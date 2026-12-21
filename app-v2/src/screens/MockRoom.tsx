import "../styles/interview-setup.css";
import { writeAccountCache } from "../lib/local-owner";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Mic,
  Square,
  ArrowDown,
  ArrowRight,
  SkipForward,
  X,
  RotateCcw,
  Download,
  ChevronDown,
  Sparkles,
} from "lucide-react";
import { probeEngine, startListening, type Engine, type ListenState, type Listener } from "../live/listen";
import { useWorkspace } from "../data/demo-i18n";
import { useApp } from "../components/shell/app-context";
import { useLang } from "../i18n";
import { addRound } from "../data/store";
import { Mark, Button, FitRing, ScoreRow, AiWorking } from "../components/primitives";
import {
  nextQuestion,
  finalReport,
  captureMockResume,
  parseReport,
  type Turn,
  type ParsedReport,
  type SessionCfg,
} from "../lib/mock-session";
import { ApiError } from "../lib/api";
import { errText } from "../lib/err-text";
import { getSession } from "../lib/auth";
import { downloadFile, fileStamp } from "../lib/download";
import { COMPANY_MARK_SIZE } from "../lib/tiers";
import { ComposerView } from "../components/ComposerView";
import { ConversationLayout, ConversationMessage } from "../components/ConversationView";
import { Prose } from "../components/Prose";
import type { PredictedQuestion } from "../data/types";

type Cfg = { oppId: string; persona: string; mode: string; count: number; focus?: string[] };
type Phase = "live" | "debrief";
type Dims = { structure: number; specifics: number; relevance: number; delivery: number };
type Answered = { q: PredictedQuestion; answer: string; dims: Dims };
type TFn = (key: string, vars?: Record<string, string | number>) => string;

/* ---- Answer heuristics -----------------------------------------------------
   No backend in the demo, so coaching + scoring are derived from what the
   candidate actually writes. Deterministic (no randomness) and bilingual —
   the signals feel responsive without pretending to be a real model. */

/* ---- 作答麦克风 --------------------------------------------------------------
   「语音作答」这一档原来是空的：那颗按钮只翻转一个本地布尔值、画五根波形条，全文件
   没有任何采集或识别。用户对着屏幕说完一整段，按「下一题」，advance() 只读作答框里的
   文字——那段话凭空消失，复盘里还判他「跳过了」。

   实时助手那一侧早就有一套真的听写（live/listen.ts：本机 FunASR、托管流式、浏览器
   自带识别三档，按可用性挑）。这里复用它，源固定为麦克风：模拟练习听的是他自己说话，
   不是系统声音，也不需要共享标签页。

   定稿的每一段直接并进作答框，而不是攒在别处：作答框是 advance() 唯一读的地方，也是
   他能动手改一个字的地方。 */
const MIC_BAD: ListenState[] = ["denied", "unsupported", "needs-transcriber", "error"];
const MIC_BAD_KEY: Partial<Record<ListenState, string>> = {
  denied: "mock_mic_denied",
  unsupported: "mock_mic_unsupported",
  "needs-transcriber": "mock_mic_needs",
  error: "mock_mic_err",
};

function useAnswerMic(onChunk: (text: string) => void) {
  const { lang } = useLang();
  const [state, setState] = useState<ListenState>("off");
  const [interim, setInterim] = useState("");
  const [level, setLevel] = useState(0);
  const pending = useRef("");
  const generation = useRef(0);
  const listener = useRef<Listener | null>(null);
  const engine = useRef<Engine>("none");
  const sink = useRef(onChunk);
  sink.current = onChunk;
  useEffect(
    () =>
      probeEngine((e) => {
        engine.current = e;
      }),
    [],
  );
  useEffect(
    () => () => {
      generation.current++;
      listener.current?.stop();
    },
    [],
  );

  const stop = (commit = true) => {
    const tail = pending.current.trim();
    generation.current++;
    listener.current?.stop();
    listener.current = null;
    pending.current = "";
    setInterim("");
    setLevel(0);
    setState("off");
    if (commit && tail) sink.current(tail);
    return tail;
  };
  const start = () => {
    const turn = ++generation.current;
    let failed = false;
    setState("starting");
    setInterim("");
    pending.current = "";
    const next = startListening(
      { engine: engine.current, source: "speaker", deviceId: "", lang },
      {
        onInterim: (text) => {
          if (turn !== generation.current) return;
          pending.current = text;
          setInterim(text);
        },
        onText: (text) => {
          if (turn !== generation.current) return;
          pending.current = "";
          setInterim("");
          if (text.trim()) sink.current(text.trim());
        },
        onLevel: (value) => {
          if (turn === generation.current) setLevel(Math.max(0, Math.min(1, value)));
        },
        onState: (nextState) => {
          if (turn !== generation.current) return;
          setState(nextState);
          if (MIC_BAD.includes(nextState) || nextState === "off") {
            failed = true;
            generation.current++;
            listener.current?.stop();
            listener.current = null;
            if (pending.current.trim()) sink.current(pending.current.trim());
            pending.current = "";
            setInterim("");
            setLevel(0);
          }
        },
      },
    );
    if (failed) next.stop();
    else listener.current = next;
  };
  return {
    state,
    interim,
    level,
    stop,
    cancel: () => stop(false),
    toggle: () => (listener.current ? stop() : start()),
  };
}

function analyze(ans: string) {
  const s = ans.trim();
  const chars = s.length;
  /* 中文数字也算数。原来只认半角阿拉伯数字，答「从四十七天降到二十九天」
     被判成「缺量化」，改成「47 天」同一句立刻变「有数据」——中文口语本来就说
     中文数字，语音转写出来的更是，这条会系统性误判。 */
  const hasNum =
    /[\d０-９]/.test(s) ||
    /[二三四五六七八九十百千万亿两][十百千万亿]?\s*[个天次人年月周%％倍分点]/.test(s) ||
    /百分之[一二三四五六七八九十百]/.test(s) ||
    /一[十百千万亿]/.test(s); // 「一个小组」不算量化，「一百」「一万」算
  const starSignals = [
    /情况|背景|当时|context|situation|when i/i,
    /任务|目标|需要|挑战|task|goal|challenge|needed/i,
    /我|负责|做了|带|推动|action|i (led|built|drove|shipped|did|owned)|my role/i,
    /结果|因此|最终|增长|下降|result|outcome|so that|which (led|drove)|impact/i,
  ];
  const starHit = starSignals.filter((re) => re.test(s)).length;
  const filler = (s.match(/(嗯+|呃+|那个|就是说|其实吧|反正|um+|uh+|like,| you know)/gi) || []).length;
  return { chars, hasNum, starHit, filler };
}
function scoreOf(ans: string, depth: string): Dims {
  const a = analyze(ans);
  if (!a.chars) return { structure: 0, specifics: 0, relevance: 0, delivery: 0 };
  const clamp = (n: number) => Math.max(35, Math.min(97, Math.round(n)));
  const lenOk = a.chars >= 60 && a.chars <= 520;
  return {
    structure: clamp(48 + a.starHit * 12 + (lenOk ? 4 : 0)),
    specifics: clamp((a.hasNum ? 82 : 56) + (a.chars > 120 ? 8 : 0)),
    relevance: clamp(66 + (a.chars > 50 ? 12 : -6) + (depth === "senior" ? -4 : 4)),
    delivery: clamp(90 - a.filler * 11 - (a.chars < 40 ? 18 : 0)),
  };
}
const overallOf = (d: Dims) =>
  Math.round(d.structure * 0.32 + d.specifics * 0.26 + d.relevance * 0.22 + d.delivery * 0.2);

function pointers(d: Answered, t: TFn): { tone: "ok" | "warn"; text: string }[] {
  if (!d.answer) return [{ tone: "warn", text: t("p_skipped") }];
  const a = analyze(d.answer);
  const out: { tone: "ok" | "warn"; text: string }[] = [];
  out.push(a.starHit >= 3 ? { tone: "ok", text: t("p_struct_ok") } : { tone: "warn", text: t("p_struct_gap") });
  out.push(a.hasNum ? { tone: "ok", text: t("p_num_ok") } : { tone: "warn", text: t("p_num_gap") });
  if (a.filler > 0) out.push({ tone: "warn", text: t("p_filler") });
  else if (a.chars < 46) out.push({ tone: "warn", text: t("p_short") });
  else out.push({ tone: "ok", text: t("p_good") });
  return out;
}

function transcriptLines(done: Answered[], t: TFn): string[] {
  return done.flatMap((d, i) => [
    `### ${t("mock_question_n", { n: i + 1 })}`,
    d.q.q,
    "",
    `**${t("mock_answer_label")}**`,
    d.answer || t("mock_skipped_label"),
    "",
  ]);
}

function reportLines(done: Answered[], report: ParsedReport | null, t: TFn): string[] {
  const scored = done.filter((d) => d.answer.length > 0);
  const body: string[] = [`## ${t("mock_report_detail")}`];
  if (report?.verdict) body.push("", report.verdict);
  if (report?.fixes.length) {
    body.push("", `### ${t("mock_report_fixes")}`, ...report.fixes.map((fix) => `- ${fix}`));
  }
  if (!report?.verdict && !report?.fixes.length) {
    const average = scored.length
      ? Math.round(scored.reduce((sum, item) => sum + overallOf(item.dims), 0) / scored.length)
      : 0;
    body.push("", t("mock_report_local", { n: average }));
  }
  body.push("", `## ${t("mock_transcript")}`, "", ...transcriptLines(done, t));
  return body;
}

/* 这一场的配置从两处来：绿房间里点「开始」走 router state；助手在对话里排的一场
   走地址栏——对话里那个按钮只带得动一个地址，带不了 state。两条路进来是同一份配置。 */
function readCfg(state: unknown, search: string): Cfg | null {
  const st = state as Cfg | null;
  if (st?.oppId) return st;
  const q = new URLSearchParams(search);
  const oppId = q.get("opp");
  if (!oppId) return null;
  const count = parseInt(q.get("count") ?? "", 10);
  return {
    oppId,
    persona: q.get("persona") || "behavioral",
    mode: q.get("mode") === "voice" ? "voice" : "text",
    count: Number.isFinite(count) && count > 0 ? count : 5,
    focus: (q.get("focus") ?? "").split(",").filter(Boolean),
  };
}

export function MockRoom() {
  const nav = useNavigate();
  const loc = useLocation();
  const { t, lang } = useLang();
  const { opportunities } = useWorkspace();
  const cfg = useMemo(() => readCfg(loc.state, loc.search), [loc.state, loc.search]);
  const opp = cfg ? opportunities.find((o) => o.id === cfg.oppId) : undefined;

  const questions = useMemo(
    () => (opp && cfg ? opp.questions.slice(0, cfg.count || opp.questions.length) : []),
    [opp, cfg],
  );

  const [phase, setPhase] = useState<Phase>("live");
  const [idx, setIdx] = useState(0);
  const [ans, setAns] = useState("");
  const [probed, setProbed] = useState(false);
  const [followUp, setFollowUp] = useState<string | null>(null);
  const mic = useAnswerMic((chunk) => {
    /* 转写落进作答框本身，不落进一个只有这颗按钮看得见的地方——它必须能被
       advance() 读到，也必须能让他自己改一个字。 */
    setAns((a) => (a.trim() ? a.trimEnd() + " " : "") + chunk);
  });
  const recording = mic.state === "on" || mic.state === "starting";
  const [done, setDone] = useState<Answered[]>([]);
  const [sec, setSec] = useState(0);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const micRef = useRef<HTMLButtonElement>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const [atBottom, setAtBottom] = useState(true);
  const launchRequested = useRef((loc.state as { startNow?: boolean } | null)?.startNow === true);
  const launched = useRef(false);
  const focusRequested = useRef(false);

  /* 展示态使用固定预测题和本地教练提示；账户内会话调用托管模型。 */
  const real = !!getSession();
  const [history, setHistory] = useState<Turn[]>([]);
  const [askLive, setAskLive] = useState(""); // 面试官这一轮，边收边显示
  const [busy, setBusy] = useState(false);
  const [apiErr, setApiErr] = useState<string | null>(null);
  const [report, setReport] = useState<ParsedReport | null>(null);
  const [saved, setSaved] = useState(false); // 存入复盘只该存一次
  const autoSavedRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const sessionRef = useRef<SessionCfg | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);

  // No config (e.g. hard refresh) → bounce back to the green room.
  useEffect(() => {
    if (!cfg || !opp || !launchRequested.current) {
      nav("/app/mock", { replace: true, state: { ...cfg, mockIssue: !cfg || !opp ? "missing-session" : (loc.state as { startNow?: boolean } | null)?.startNow === false ? "return-to-setup" : undefined } });
      return;
    }
    // The navigation carries an explicit Start click. Consume it without a new
    // navigation/remount, so refresh/back never silently starts another paid run.
    // Deferring to the microtask boundary lets StrictMode cancel its probe mount.
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled || launched.current) return;
      launched.current = true;
      const routeState = window.history.state;
      window.history.replaceState({ ...routeState, usr: { ...routeState?.usr, startNow: false } }, "");
      begin();
    });
    return () => {
      cancelled = true;
    };
  }, [cfg, opp, nav]);

  useLayoutEffect(() => {
    const view = viewRef.current;
    if (view && atBottom) view.scrollTop = view.scrollHeight;
  }, [askLive, done.length, followUp, atBottom]);

  useLayoutEffect(() => {
    if (!focusRequested.current || busy || phase !== "live") return;
    focusRequested.current = false;
    if (!apiErr) (cfg?.mode === "voice" ? micRef.current : taRef.current)?.focus({ preventScroll: true });
  }, [busy, phase, apiErr, cfg?.mode]);

  // Elapsed-time counter, only while the session is live.
  useEffect(() => {
    if (phase !== "live") return;
    const id = window.setInterval(() => setSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [phase]);

  /* 报告一落地就自动存完整问答。原来必须再点一次「存入复盘」，离开页面前漏点一下，
     所有回答就随组件卸载消失；而且手动保存也只存了总评，没有逐字记录。 */
  useEffect(() => {
    if (phase !== "debrief" || !opp || !cfg || busy || !done.length || autoSavedRef.current) return;
    const scored = done.filter((d) => d.answer.length > 0);
    const aggregate = (key: keyof Dims) =>
      scored.length ? Math.round(scored.reduce((sum, item) => sum + item.dims[key], 0) / scored.length) : 0;
    const fallbackDims: Dims = {
      structure: aggregate("structure"),
      specifics: aggregate("specifics"),
      relevance: aggregate("relevance"),
      delivery: aggregate("delivery"),
    };
    const finalDims = real && report?.dims ? report.dims : fallbackDims;
    const score =
      real && report?.dims
        ? Math.round((finalDims.structure + finalDims.specifics + finalDims.relevance + finalDims.delivery) / 4)
        : scored.length
          ? Math.round(scored.reduce((sum, item) => sum + overallOf(item.dims), 0) / scored.length)
          : 0;
    autoSavedRef.current = true;
    addRound(opp.id, {
      id: `mock-${Date.now()}`,
      kind: "mock",
      round: t("persona_" + cfg.persona),
      title: t("mock_round_title", { n: score }),
      date: new Date().toISOString(),
      when: t("just_now"),
      summary:
        report?.verdict ||
        t("mock_round_sum", {
          n: scored.length,
          a: finalDims.structure,
          b: finalDims.specifics,
          c: finalDims.relevance,
          d: finalDims.delivery,
        }),
      body: reportLines(done, report, t),
    });
    setSaved(true);
  }, [busy, cfg, done, opp, phase, real, report, t]);

  // Record the run when the debrief lands, so the green-room setup can lead with
  // your progress next time (practice is a loop you come back to).
  useEffect(() => {
    if (phase !== "debrief") return;
    try {
      const scored = done.filter((d) => d.answer.length > 0);
      if (!scored.length) return;
      const ov = Math.round(scored.reduce((s, d) => s + overallOf(d.dims), 0) / scored.length);
      const runs = (parseInt(localStorage.getItem("gr_mock_runs") ?? "0", 10) || 0) + 1;
      writeAccountCache("gr_mock_runs", String(runs));
      writeAccountCache("gr_mock_last", String(ov));
    } catch {
      /* non-critical */
    }
  }, [phase]);

  if (!opp || !cfg || !launchRequested.current) return null;

  const q = questions[idx];
  const live = analyze(ans);
  const personaLabel = t("persona_" + cfg.persona);
  /* 真面试官模式下题目数由设置里的题量定——机会本身可能一道预测题都没有
     （刚贴进来的岗位），不能再拿 questions.length 当总数 */
  const total = real ? cfg.count || 5 : questions.length;
  const isLast = idx + 1 >= total;
  const askText = real ? askLive : (q?.q ?? "");
  const askWhy = real ? "" : (q?.why ?? "");
  const focusTA = () => (cfg.mode === "voice" ? micRef.current : taRef.current)?.focus({ preventScroll: true });
  const toBottom = () => {
    const view = viewRef.current;
    if (view) view.scrollTop = view.scrollHeight;
    setAtBottom(true);
  };
  const makeSession = (): SessionCfg => ({
    opp,
    candidateName: "",
    persona: cfg.persona,
    focus: cfg.focus ?? [],
    lang,
    minutes: Math.max(6, (cfg.count || 5) * 3),
    resume: captureMockResume(),
  });

  function fail(e: unknown) {
    setBusy(false);
    // 原始报文对用户没用（一整串 JSON），按原因给能照着做的一句话；取消不算错
    if (e instanceof ApiError && e.kind === "aborted") return;
    setApiErr(errText(e, t));
  }

  /** 让面试官出下一轮，逐字显示 */
  async function pull(h: Turn[]) {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setApiErr(null);
    setAskLive("");
    focusRequested.current = true;
    setBusy(true);
    focusTA();
    try {
      const session = sessionRef.current ?? (sessionRef.current = makeSession());
      await nextQuestion(
        session,
        h,
        (d) => {
          if (abortRef.current === ac) setAskLive((s) => s + d);
        },
        ac.signal,
      );
      if (abortRef.current !== ac) return;
      setBusy(false);
      focusTA();
    } catch (e) {
      if (abortRef.current !== ac) return;
      fail(e);
      focusTA();
    }
  }

  async function pullReport(h: Turn[]) {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setApiErr(null);
    setBusy(true);
    let acc = "";
    try {
      const session = sessionRef.current ?? (sessionRef.current = makeSession());
      await finalReport(
        session,
        h,
        (d) => {
          if (abortRef.current !== ac) return;
          acc += d;
          setReport(parseReport(acc));
        },
        ac.signal,
      );
      if (abortRef.current !== ac) return;
      setReport(parseReport(acc));
      setBusy(false);
    } catch (e) {
      if (abortRef.current !== ac) return;
      fail(e);
    }
  }

  function begin() {
    sessionRef.current = makeSession();
    setPhase("live");
    setSec(0);
    focusTA();
    if (real) void pull([]);
    else focusTA();
  }
  function record(cur: PredictedQuestion, answer: string) {
    setDone((d) => [...d, { q: cur, answer: answer.trim(), dims: scoreOf(answer, cur.depth) }]);
  }
  function reset() {
    setFollowUp(null);
    setProbed(false);
    setAns("");
    mic.cancel();
  }
  /* 真面试官模式：把这一轮问答记进对话，再让它出下一轮；到题量就要报告。
     追问不用本地那套「答案太短就塞一句模板」——模型自己会追。 */
  function advanceReal(answer: string) {
    const h: Turn[] = [...history, { role: "assistant", content: askLive }];
    /* 跳过的题也要留一条明确的记号。原来跳过时这一轮什么都不推，交给教练的记录里
       就是「问题、问题、问题」——它看不出中间那几道没答，于是自己脑补候选人说了
       什么，复盘里给出一段带引号的伪造原话还照着打分。那是这个产品赌注最高的一份
       输出，人会照着它改自己的表达。 */
    h.push({ role: "user", content: answer.trim() || "（这道题跳过了，没有作答）" });
    setHistory(h);
    recordReal(askLive, answer);
    reset();
    if (isLast) {
      setPhase("debrief");
      void pullReport(h);
    } else {
      setIdx((i) => i + 1);
      void pull(h);
    }
  }
  function recordReal(question: string, answer: string) {
    setDone((d) => [
      ...d,
      {
        q: { q: question, why: "", depth: "core", ready: false },
        answer: answer.trim(),
        dims: scoreOf(answer, "core"),
      },
    ]);
  }

  function advance() {
    if (real) {
      if (busy) return;
      advanceReal(ans);
      return;
    }
    // One dynamic probe when the answer is thin — the interviewer digs in once.
    if (live.chars > 0 && live.chars < 46 && !probed) {
      const probes = [t("probe_1"), t("probe_2"), t("probe_3")];
      setFollowUp(probes[idx % probes.length]);
      setProbed(true);
      focusTA();
      return;
    }
    record(q, ans);
    reset();
    if (isLast) setPhase("debrief");
    else {
      setIdx((i) => i + 1);
      focusTA();
    }
  }
  function skip() {
    if (real) {
      if (busy) return;
      advanceReal("");
      return;
    }
    record(q, "");
    reset();
    if (isLast) setPhase("debrief");
    else setIdx((i) => i + 1);
  }
  function endNow() {
    const tail = mic.stop();
    const answer = [ans.trim(), tail].filter(Boolean).join(" ");
    if (real) {
      const h: Turn[] = [...history, { role: "assistant", content: askLive }];
      if (answer) h.push({ role: "user", content: answer });
      if (answer) recordReal(askLive, answer);
      setPhase("debrief");
      void pullReport(h);
      return;
    }
    if (answer) record(q, answer);
    setPhase("debrief");
  }
  function restart() {
    abortRef.current?.abort();
    mic.cancel();
    nav("/app/mock", { state: { ...cfg } });
  }

  const mmss = `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;

  /* ---------- Live ---------- */
  if (phase === "live") {
    const interviewer = (
      <>
        <Mark
          short={opp.companyShort}
          hue={opp.markHue}
          company={opp.company}
          url={opp.url}
          size={COMPANY_MARK_SIZE.micro}
        />
        <span className="chat-who-t">{t("mock_interviewer")}</span>
      </>
    );
    return (
      <div className="page mock-room" data-phase="live">
        <div className="mir-live">
          <header className="mir-top">
            <div className="mir-session-context">
              <strong>{opp.company}</strong>
              <span>{opp.role}</span>
            </div>
            <div className="mir-top-r">
              <span className="mir-prog-n">{t("mock_qcount", { i: idx + 1, n: total })}</span>
              <span className="mir-timer num tnum">{mmss}</span>
              <Button variant="ghost" size="sm" icon={<X size={14} />} onClick={endNow}>
                {t("mock_end")}
              </Button>
            </div>
          </header>
          <ConversationLayout
            className="mir-conversation"
            viewRef={viewRef}
            onScroll={() => {
              const view = viewRef.current;
              if (view) setAtBottom(view.scrollHeight - view.scrollTop - view.clientHeight < 80);
            }}
            scrollControl={
              !atBottom && (
                <button className="chat-tobottom" aria-label={t("chat_to_bottom")} onClick={toBottom}>
                  <ArrowDown size={14} />
                </button>
              )
            }
            dock={
              <>
                {mic.interim && (
                  <p className="mir-interim" role="status">
                    {mic.interim}
                  </p>
                )}
                <ComposerView
                  variant="dock"
                  autoFocus={cfg.mode !== "voice"}
                  inputRef={taRef}
                  minRows={3}
                  hideAttachments
                  inputLabel={t("mock_answer_label")}
                  sendLabel={t("mock_send_answer")}
                  placeholder={t("mock_answer_any_mode")}
                  sendDisabled={busy || recording || !askText.trim()}
                  controller={{
                    val: ans,
                    setVal: setAns,
                    attachments: [],
                    fileRef,
                    removeAttachment: () => {},
                    onFiles: () => {},
                    onPaste: () => {},
                    submit: () => {
                      advance();
                      toBottom();
                    },
                  }}
                  onGrow={() => {
                    if (atBottom) toBottom();
                  }}
                  leadingAction={
                    <Button
                      ref={micRef}
                      autoFocus={cfg.mode === "voice"}
                      variant={recording ? "subtle" : "ghost"}
                      size="sm"
                      className="composer-leading mir-mic"
                      icon={recording ? <Square size={14} /> : <Mic size={16} />}
                      onClick={() => mic.toggle()}
                      disabled={busy}
                      aria-pressed={recording}
                    >
                      {t(
                        mic.state === "starting"
                          ? "mock_voice_starting"
                          : recording
                            ? "mock_voice_stop"
                            : "mock_voice_start",
                      )}
                    </Button>
                  }
                />
                <div className="mir-answer-tools">
                  {recording ? (
                    <span className="mir-voice-status" role="status">
                      <meter min={0} max={1} value={mic.level} aria-label={t("mock_voice_level")} />
                      {t(mic.state === "on" ? "mock_voice_listening" : "mock_voice_starting")}
                    </span>
                  ) : (
                    <span className="faint">{t("mock_answer_editable")}</span>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={<SkipForward size={14} />}
                    onClick={skip}
                    disabled={busy || recording}
                  >
                    {t("mock_skip")}
                  </Button>
                </div>
                {MIC_BAD.includes(mic.state) && (
                  <p className="mir-micbad" role="alert">
                    {t(MIC_BAD_KEY[mic.state] ?? "mock_mic_err")}
                  </p>
                )}
                {!!ans.trim() && (
                  <details className="mir-coach-inline">
                    <summary>
                      {t("mock_coach")}
                      <span className="faint">
                        {live.chars} {t("mock_chars")}
                      </span>
                    </summary>
                    <div>
                      <span>
                        {t("coach_structure")} {live.starHit}/4
                      </span>
                      <span>{live.hasNum ? t("coach_spec_yes") : t("coach_spec_no")}</span>
                      <span>{live.filler ? t("coach_words_filler", { n: live.filler }) : t("coach_words_clean")}</span>
                    </div>
                  </details>
                )}
              </>
            }
          >
            {done.map((turn, index) => (
              <div className="mir-exchange" key={index}>
                <ConversationMessage role="assistant" author={interviewer}>
                  <Prose text={turn.q.q} />
                </ConversationMessage>
                <ConversationMessage role="user">
                  <div className="chat-me-content">
                    <div className="chat-me-body">
                      <Prose
                        text={turn.answer || t("mock_skipped_label")}
                        className="chat-me-text"
                        lineClass="chat-line"
                      />
                    </div>
                  </div>
                </ConversationMessage>
              </div>
            ))}
            <ConversationMessage role="assistant" author={interviewer} messageId="mock-current-question">
              {askText ? (
                <Prose text={askText} streaming={busy} />
              ) : busy ? (
                <AiWorking label={t("mock_question_loading")} />
              ) : null}
              {askWhy && <p className="faint">{askWhy}</p>}
              {apiErr && (
                <div className="chat-err" role="alert">
                  <span>{apiErr}</span>
                  <Button variant="ghost" size="sm" onClick={() => void pull(history)}>
                    {t("retry")}
                  </Button>
                </div>
              )}
            </ConversationMessage>
            {followUp && (
              <ConversationMessage role="assistant" author={interviewer}>
                <Prose text={followUp} />
              </ConversationMessage>
            )}
          </ConversationLayout>
        </div>
      </div>
    );
  }

  /* ---------- Debrief ---------- */
  const scored = done.filter((d) => d.answer.length > 0);
  const agg = (k: keyof Dims) =>
    scored.length ? Math.round(scored.reduce((s, d) => s + d.dims[k], 0) / scored.length) : 0;
  const dims: Dims = {
    structure: agg("structure"),
    specifics: agg("specifics"),
    relevance: agg("relevance"),
    delivery: agg("delivery"),
  };
  const localOverall = scored.length
    ? Math.round(scored.reduce((s, d) => s + overallOf(d.dims), 0) / scored.length)
    : 0;
  /* 教练给了四维度分就用它的——那是读了完整问答记录判的，比本地按文本特征
     推出来的准。没解析出结构（模型没按格式给）就退回本地那套。 */
  const useReport = real && report?.dims;
  const shown: Dims = useReport ? report!.dims! : dims;
  const overall = useReport
    ? Math.round((shown.structure + shown.specifics + shown.relevance + shown.delivery) / 4)
    : localOverall;
  const transcript = () =>
    downloadFile(
      `${opp.company}-${t("mock_transcript")}-${fileStamp()}.md`,
      [`# ${opp.company} — ${opp.role}`, "", `## ${t("mock_transcript")}`, "", ...transcriptLines(done, t)].join("\n"),
      "text/markdown",
    );
  const exportReport = () =>
    downloadFile(
      `${opp.company}-${t("mock_report_detail")}-${fileStamp()}.md`,
      [`# ${opp.company} — ${opp.role}`, "", ...reportLines(done, report, t)].join("\n"),
      "text/markdown",
    );
  const { setAiOpen, setAskSeed } = useApp();
  const applyCoachingToMaterials = () => {
    const fixLines = report?.fixes?.length
      ? report.fixes.map((f, idx) => `${idx + 1}. ${f}`).join("\n")
      : done
          .filter((d) => d.answer)
          .sort((a, b) => overallOf(a.dims) - overallOf(b.dims))
          .slice(0, 3)
          .map((d, idx) => `${idx + 1}. ${d.q.q}`)
          .join("\n");
    const prompt =
      lang === "zh"
        ? `基于刚刚「${opp.company}（${opp.role}）」的模拟面试复盘（综合得分 ${overall}），请帮我针对以下薄弱点，给出可落地的简历条目改写建议与经历库补充方向：\n\n${fixLines}`
        : `Based on my mock interview debrief for ${opp.company} (${opp.role}, overall ${overall}), please suggest targeted resume bullet improvements and experience bank updates for these weak spots:\n\n${fixLines}`;
    setAskSeed(prompt);
    setAiOpen(true);
    nav("/app/studio");
  };

  return (
    <div className="page mock-room" data-phase="debrief">
      <div className="mir-debrief">
        {/* 原来这里是一个 20px 的 h1「复盘 / 行为面 / 某公司」。页名由顶栏面包屑唯一承担，
            屏内不再重复一遍——这条是仓库的版式硬标准，管线、找岗位、材料工作室、经历库
            早就照它删过一轮页头，复盘屏是漏网的一屏。
            「复盘」两个字整个去掉（面包屑上就有）；剩下的「行为面 · 某公司」是这一场的
            上下文，不是页名，和答题数合成一行小字。 */}
        <div className="mir-db-head">
          <div className="mir-db-meta faint">
            <span>{personaLabel}</span>
            <span>{opp.company}</span>
            {/* 提前结束的场次别装满分席：如实写答了几题、一共几题 */}
            <span>{t("mock_db_count", { a: scored.length, b: total })}</span>
          </div>
        </div>

        <div className="mir-db-grid">
          <div className="mir-db-main">
            <div className="mir-score card">
              <div className="mir-score-ring">
                <FitRing value={overall} size={92} />
              </div>
              <div className="mir-score-side">
                <div className="mir-score-l eyebrow">{t("mock_overall")}</div>
                <div className="mir-dims">
                  {(
                    [
                      ["structure", shown.structure],
                      ["specifics", shown.specifics],
                      ["relevance", shown.relevance],
                      ["delivery", shown.delivery],
                    ] as const
                  ).map(([k, v]) => (
                    <ScoreRow key={k} label={t("dim_" + k)} value={v} />
                  ))}
                </div>
              </div>
            </div>

            {/* 教练的复盘：总评、最该修的三点。报告还在流的时候先显示已收到的部分。 */}
            {real && (busy || report) && (
              <div className="mir-coachrep card">
                <div className="mir-coachrep-h eyebrow">
                  <Sparkles size={13} style={{ marginRight: 6, verticalAlign: -2 }} />
                  {t("mock_coach_report")}
                  {busy && <span className="mir-caret" aria-hidden />}
                </div>
                {report?.verdict && <p className="mir-coachrep-verdict">{report.verdict}</p>}
                {report && report.fixes.length > 0 && (
                  <ol className="mir-fixes">
                    {report.fixes.map((f, i) => (
                      <li key={i}>{f}</li>
                    ))}
                  </ol>
                )}
                {/* 模型没按格式给：原文照登，别把它的判断吞掉。
                    过 Prose 渲染——直接塞进段落的话，人看到的是「## 复盘报告」
                    「**表达清晰度：5**」这种没渲染的源码，最终交付物看着像坏了。
                    对话那边一直是这么渲染的，这里之前漏了。 */}
                {report && !report.verdict && report.fixes.length === 0 && !report.dims && (
                  <Prose text={report.raw} className="mir-coachrep-raw" />
                )}
              </div>
            )}
            {apiErr && <div className="mir-ask-err">{apiErr}</div>}

            <div className="mir-reviews">
              {done.map((d, i) => (
                <ReviewCard key={i} n={i + 1} d={d} t={t} />
              ))}
            </div>
          </div>
        </div>

        <div className="ls-launch mir-db-launch">
          <div className="ls-launch-status">
            <span className="faint">{saved ? t("mock_auto_saved") : t("mock_saved_hint")}</span>
          </div>
          <div className="mir-db-actions">
            <Button variant="secondary" icon={<Download size={15} />} onClick={transcript} disabled={!done.length}>
              {t("mock_export_transcript")}
            </Button>
            <Button
              variant="secondary"
              icon={<Download size={15} />}
              onClick={exportReport}
              disabled={!done.length || busy}
            >
              {t("mock_export_report")}
            </Button>
            <Button
              variant="secondary"
              icon={<Sparkles size={15} />}
              onClick={applyCoachingToMaterials}
              disabled={!done.length || busy}
            >
              {t("mock_apply_fixes")}
            </Button>
            <Button variant="secondary" icon={<RotateCcw size={15} />} onClick={restart}>
              {t("mock_again")}
            </Button>
            <Button variant="primary" icon={<ArrowRight size={15} />} onClick={() => nav(`/app/opportunity/${opp.id}`)}>
              {t("mock_to_opp")}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function ReviewCard({ n, d, t }: { n: number; d: Answered; t: TFn }) {
  const [open, setOpen] = useState(false);
  const ov = d.answer ? overallOf(d.dims) : 0;
  return (
    <div className="mir-rev card">
      <div className="mir-rev-top">
        <span className={`q-depth q-${d.q.depth}`}>{t("depth_" + d.q.depth.replace("-", "_"))}</span>
        <span className="mir-rev-q grow">
          {n}. {d.q.q}
        </span>
        <span className={`mir-rev-score num tnum ${ov >= 80 ? "good" : ov >= 62 ? "mid" : "low"}`}>
          {d.answer ? ov : "—"}
        </span>
      </div>
      <div className="mir-rev-pts">
        {pointers(d, t).map((p, i) => (
          <span key={i} className={`mir-pt mir-pt-${p.tone}`}>
            {p.text}
          </span>
        ))}
      </div>
      {d.answer && (
        <>
          <button className="mir-rev-toggle" onClick={() => setOpen((o) => !o)}>
            <ChevronDown size={13} style={{ transform: open ? "rotate(180deg)" : "none" }} /> {t("mock_your_answer")}
          </button>
          {open && <p className="mir-rev-ans">{d.answer}</p>}
        </>
      )}
    </div>
  );
}
