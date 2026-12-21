import "../styles/live.css";
import { writeAccountCache } from "../lib/local-owner";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Sparkles,
  ChevronDown,
  Maximize2,
  Minimize2,
  EyeOff,
  Smartphone,
  GripVertical,
  Columns2,
  Rows2,
  X,
  RefreshCw,
  Scissors,
  ShieldCheck,
  CornerDownLeft,
  PictureInPicture2,
  Pencil,
} from "lucide-react";
import { useApp } from "../components/shell/app-context";
import { useWorkspace } from "../data/demo-i18n";
import { currentResumeArtifact, currentResumeText, getWorkspace, useProfile, useResumeText } from "../data/store";
import type { Opportunity, Story } from "../data/types";
import { useLang } from "../i18n";
import { Kbd, SourceChip, Button, Segmented, SampleTag } from "../components/primitives";
import { eventMatches, chordTokens } from "../lib/keys";
import {
  ask,
  parseAnswer,
  boldParts,
  SHORTCUTS,
  type Turn,
  type LiveCtx,
} from "../lib/live-session";
import {
  ApiError,
  beginHostedUserOperation,
  childHostedOperation,
  completeHostedUserOperation,
  createHostedOperation,
} from "../lib/api";
import { errText } from "../lib/err-text";
import { getSession } from "../lib/auth";
import { usePopOut, PromptPortal, canPopOut } from "./PromptWindow";
import {
  useLive,
  getLive,
  setLive as setLiveSnap,
  pushQuestion,
  replaceQuestion,
  pushHeard,
  addPending,
  setPending,
  clearPending,
  setInterim,
  setMerge,
  setEngine,
  setLevel,
  setListening,
  startNextQuestion,
  updateAnswer,
  updateExtra,
  finishAnswer,
  failAnswer,
  startSession,
  endSession,
  serveSecondScreen,
  stamp,
  newLiveExchangeId,
} from "./session-store";
import {
  startListening,
  probeEngine,
  isNoise,
  MERGE_WINDOW_MS,
  type Listener,
} from "./listen";
import {
  effectiveTriggerMode,
  isMixedSource,
  routeTranscript,
  wakePhrases,
  type TriggerMode,
} from "./turn-control";
import { buildAsrHints, type AsrHintPack } from "./asr-context";

/* 原来这四根柱子是纯 CSS 动画，不管有没有在听都一直跳。现在跟着真实音量：
   level 是 0..1 的实时音量（见 live/listen.ts），没在听就是静的。 */

/* 这次提词真正发出去的那几样，和 lib/live-session.ts 的 wsOf 一一对应。
   字段名写成 keyof LiveCtx：那边加减一样，这边编译就会红，不会又变成一份过期的说明。 */
const SENT_FIELDS: { k: "resume" | "stories" | "jd" | "intel" | "transcript"; label: string; note: string }[] = [
  { k: "resume", label: "src_this_resume", note: "src_this_resume_note" },
  { k: "stories", label: "src_this_stories", note: "src_this_stories_note" },
  { k: "jd", label: "src_this_jd", note: "src_this_jd_note" },
  { k: "intel", label: "src_this_intel", note: "src_this_intel_note" },
  { k: "transcript", label: "src_this_transcript", note: "src_this_transcript_note" },
];

const LIVE_GLASS_MIN = 0.55;
const LIVE_GLASS_DEFAULT = 0.72;
const LIVE_GLASS_MAX = 0.92;

function Equalizer({ on, level = 0 }: { on: boolean; level?: number }) {
  // 四根柱子给不同倍率，看着像波形；倍率固定，跳的幅度全来自真实音量
  const bar = (k: number) =>
    ({ "--eq": (0.18 + Math.min(1, level * k) * 0.82).toFixed(2) }) as React.CSSProperties;
  return (
    <span className={`eq ${on ? "is-on" : ""}`} aria-hidden>
      <i style={bar(1.0)} />
      <i style={bar(1.5)} />
      <i style={bar(0.7)} />
      <i style={bar(1.2)} />
    </span>
  );
}

/* 原来驾驶舱从 12 秒开始数、第二块屏从 44 秒开始数，两个假起点各跑各的。
   现在三处共用会话真实的开始时刻。 */
function Timer() {
  const { startedAt } = useLive();
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((v) => v + 1), 1000);
    return () => clearInterval(t);
  }, []);
  return <span className="num tnum">{stamp(startedAt)}</span>;
}

/* ============================================================================
   听 → 攒 → 出提词
   ----------------------------------------------------------------------------
   V1 的听写链路仍然沿用，但触发规则按音源拆开：

   • 引擎先探 FunASR，扑空按每 3 秒一次重试，最多十次；期间先用浏览器转写，
     探到了自动切过去（见 live/listen.ts 的 probeEngine）。
   • 转写分三层：committed 已经问过的、pending 攒着还没问的、interim 还没定下来的。
   • 外放混入双方声音，默认说口令，也可手动；生成后锁定为回答阶段。
   • 隔离音源可自动触发，静音阈值是 1.0 / 1.6 / 2.2 秒三档。
   • 出了提词后十二秒内又听到话只提示「并进上一问」，任何模式都不擅自重跑。
   • 单字和「嗯、啊、哦、呃、谢谢、你好、喂」不往待问里攒。
   ============================================================================ */
function useListening(
  live: string,
  ask: (q: string, replace?: boolean) => void,
  onCandidate: (text: string) => void,
  hints: AsrHintPack,
) {
  const { lang } = useLang();
  const { liveSource, liveDevice, liveMode, livePause } = useApp();
  const { engine, pending, merge, turnPhase, busy } = useLive();
  const askRef = useRef(ask);
  askRef.current = ask;
  const candidateRef = useRef(onCandidate);
  candidateRef.current = onCandidate;
  const canAnswer = !!getSession();
  const autoTimer = useRef(0);
  const lastGen = useRef(0);
  const lastQ = useRef("");
  const modeRef = useRef<TriggerMode>(effectiveTriggerMode(liveSource, liveMode));
  modeRef.current = effectiveTriggerMode(liveSource, liveMode);
  const pauseRef = useRef(livePause);
  pauseRef.current = livePause;
  const mixed = isMixedSource(liveSource);

  /* 引擎探测：进这一屏就开始探，跟听不听无关——标签要先亮出来 */
  useEffect(() => probeEngine(setEngine), []);

  /** 把攒着的这段问出去。手动按键、自动静音、并进上一问都走这里。 */
  const fire = (text?: string) => {
    /* 生成提词和开始下一问是两个动作。旧实现把同一个快捷键在锁定时偷偷解释成
       “开始下一问”，一次误按就会把候选人的回答重新开放成问题。锁定时这里只拒绝。 */
    if (mixed && getLive().turnPhase === "answering") return;
    const q = (text ?? getLive().pending).trim();
    if (!q) return;
    const wasBusy = getLive().busy;
    if (!wasBusy) {
      lastQ.current = q;
      lastGen.current = Date.now();
    }
    askRef.current(q);
    /* 排队的问题尚未成为当前 exchange，不能让后续补句误去“纠正”上一轮。 */
    if (wasBusy) clearPending();
  };

  const nextQuestion = () => {
    if (!startNextQuestion()) return;
    window.clearTimeout(autoTimer.current);
    lastGen.current = 0;
    lastQ.current = "";
  };

  /* 攒到的转写：按当前模式决定自动出、还是等人按 */
  const onText = (text: string, incremental: boolean) => {
    const t = text.trim();
    if (!t) return;
    // 噪声只筛浏览器转写给的整句。FunASR 是逐字增量，一两个字是正常的，
    // 按整句的标准去筛会把内容筛掉——V1 也只筛前者。
    if (!incremental && isNoise(t)) return;

    const route = routeTranscript({
      source: liveSource,
      phase: getLive().turnPhase,
      mode: modeRef.current,
      pending: getLive().pending,
      text: t,
      incremental,
      lang,
    });

    /* 这不是声纹猜测，而是由用户刚刚明确触发生成这一事实划出的轮次边界。 */
    if (route.kind === "candidate") {
      pushHeard(route.text, "you");
      candidateRef.current(route.text);
      return;
    }

    const mode = modeRef.current;
    if (route.kind === "wake") {
      /* FunASR 的 final 可能逐字增量；routeTranscript 已在完整缓冲上找到并剥掉口令。 */
      setPending(route.question);
      const q = route.question.trim();
      if (q) fire(q);
      return;
    }

    addPending(route.text, incremental);
    const inMergeWindow = lastQ.current && Date.now() - lastGen.current < MERGE_WINDOW_MS;
    /* 已经生成后又听到内容，只提示是否并入；自动模式也不再擅自中断当前答案重跑。 */
    if (inMergeWindow) {
      setMerge(getLive().pending.trim());
    } else if (mode === "auto") {
      armAuto();
    }
  };

  /* 自动触发的排定收口在这一个函数：onText 排，onInterim 也排（重排而不是只撤，
     否则「半句撤下 → 整句是语气词被噪声过滤提前返回」会让待问内容永远发不出去）。 */
  const armAuto = () => {
    window.clearTimeout(autoTimer.current);
    autoTimer.current = window.setTimeout(() => {
        const p = getLive().pending.trim();
        if (!p) return;
        if (lastQ.current && Date.now() - lastGen.current < MERGE_WINDOW_MS) {
          setMerge(p);
          return;
        }
        fire(p);
    }, engine === "hosted" ? Math.max(0, pauseRef.current - 700) : pauseRef.current);
  };

  /* 换声源只废弃旧声源留下的半句话，不得改变轮次。旧实现顺手写回 collecting，
     采集器上线/掉线或声源重挂时会把正在回答的锁直接冲掉。 */
  useEffect(() => {
    window.clearTimeout(autoTimer.current);
    lastQ.current = "";
    lastGen.current = 0;
    clearPending();
  }, [liveSource]);

  /* 只认「在不在场上」，不认它是胶囊还是驾驶舱。
     ------------------------------------------------------------------------
     依赖里放整个 live，胶囊 / 答案卡 / 驾驶舱之间切一次形态就会把聆听掐断重起：
     WebSocket 重连、音频流重抓。而 ⌘↵ 恰好同时做了展开和出提词——也就是在面试官
     刚问完的那一刻把听掐了。共享标签页与系统声音那两路走的是 getDisplayMedia，
     重起会当场再弹一次共享选择框，面试进行中弹这个是事故。 */
  const onAir = live !== "off";
  useEffect(() => {
    if (!onAir) return;
    // 无会话时不请求麦克风，避免在无法提供回答时显示正在收音。
    if (!canAnswer) {
      setListening("off");
      return;
    }
    if (engine === "none") {
      setListening("unsupported");
      return;
    }
    let stopped = false;
    const l: Listener = startListening(
      { engine, source: liveSource, deviceId: liveDevice, lang, hints },
      {
        onInterim: (text) => {
          if (stopped) return;
          if (mixed && getLive().turnPhase === "answering") {
            setInterim("");
            return;
          }
          setInterim(text);
          // 半句还在变说明对面没说完：自动模式重排触发（不能只撤——整句若是语气词
          // 会被噪声过滤提前返回，撤了没人再排，待问内容就卡住了）
          if (text.trim() && modeRef.current === "auto") armAuto();
        },
        onText: (text) => {
          if (!stopped) onText(text, engine === "funasr");
        },
        onLevel: (v) => {
          if (!stopped) setLevel(v);
        },
        onState: (st, detail) => {
          if (!stopped) setListening(st, detail ?? null);
        },
      }
    );
    return () => {
      stopped = true;
      window.clearTimeout(autoTimer.current);
      l.stop();
    };
    // onText 只读 ref，不进依赖；换引擎、换来源、换设备都要重起一次
  }, [onAir, engine, liveSource, liveDevice, lang, canAnswer, mixed, hints]);

  return {
    /** 手动触发：把攒着的那段问出去 */
    fire,
    /** 并进上一问 */
    mergeNow: () => {
      const add = getLive().merge.trim();
      setMerge("");
      if (add) {
        const q = lastQ.current ? lastQ.current + "，" + add : add;
        lastQ.current = q;
        lastGen.current = Date.now();
        askRef.current(q, true);
      }
    },
    dismissMerge: () => {
      clearPending();
      lastGen.current = 0;
    },
    nextQuestion,
    hasPending: !!pending.trim(),
    merge,
    mixed,
    mode: effectiveTriggerMode(liveSource, liveMode),
    awaitingNext: mixed && turnPhase === "answering",
    canStartNext: !busy,
    phrase: wakePhrases(lang)[0],
  };
}

/* 「在听 / 没在听」这一处。原来三处都写死成「聆听中」加一段动画，不管有没有真的在
   听。现在按真实状态显示，听不成的时候明说原因，不留一个装作在听的绿点。 */
function ListenBadge({ sm }: { sm?: boolean }) {
  const { listening, level, listenErr } = useLive();
  const { t } = useLang();
  const on = listening === "on";
  /* 这里显示的每一句都要带下一步。原来没在听时写的是「没在听」——用户看了只会更急，
     它既没说为什么，也没说该怎么办。 */
  const why = (() => {
    if (listening === "denied") {
      if (listenErr === "no-audio-track") return t("listen_no_audio");
      return t("listen_denied");
    }
    if (listening === "unsupported") return t("listen_unsupported");
    if (listening === "needs-transcriber") return t("listen_needs_key");
    if (listening === "error") {
      if (listenErr?.startsWith("asr-quota")) return t("listen_asr_quota");
      if (listenErr?.startsWith("asr-auth")) return t("listen_asr_auth");
      if (listenErr?.startsWith("asr-config")) return t("listen_asr_config");
      return t("listen_error");
    }
    if (listening === "starting") return t("listen_starting");
    return t("listen_paused");
  })();
  return (
    <span className={`live-listen${sm ? " sm" : ""}${on ? "" : " is-mute"}`} title={on ? t("listening") : why}>
      <span className="live-listen-dot" />
      <Equalizer on={on} level={level} />
      {!on && <span className="live-listen-why">{why}</span>}
    </span>
  );
}

export function LiveOverlay() {
  const { live, setLive, keymap, liveOppId, liveSource } = useApp();
  const { opportunities } = useWorkspace();
  const { t } = useLang();
  /* 透明度只控制玻璃背景。旧实现把 opacity 挂在整棵 live-root 上，连文字、按钮和
     边框一起压灰；降到 55% 时整张卡像失焦。72% 是已确认的早期玻璃材质。 */
  const [opacity, setOpacity] = useState(LIVE_GLASS_DEFAULT);
  /* 根节点不监听拖动，避免滑杆、按钮、正文选择和滚动带着浮层走；三种形态各自把
     标题栏的非操作区域接到 startOverlayDrag 上。纯 Pointer Events 拖动替代重型
     动画库依赖，拖动入口足够大，控件又保持完全独立。 */
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const dragOffsetRef = useRef(dragOffset);
  dragOffsetRef.current = dragOffset;
  const startOverlayDrag = useCallback((event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const startX = event.clientX;
    const startY = event.clientY;
    const base = dragOffsetRef.current;
    const onMove = (moveEvent: PointerEvent) => {
      setDragOffset({
        x: base.x + (moveEvent.clientX - startX),
        y: base.y + (moveEvent.clientY - startY),
      });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }, []);
  /* 提词上下文取设置屏上选定的那条机会；直接用快捷键起飞、没经过设置屏时，
     退回「在面试中」的第一条 */
  const oppId = liveOppId ?? opportunities.find((o) => o.stage === "interviewing")?.id ?? null;
  const liveOpp = oppId ? opportunities.find((o) => o.id === oppId) ?? null : null;
  // 胶囊与卡片头显示的是正在面的公司；原来读示例配置里那个字段，选了别家也不变
  /* 认不出机会时不冒充一家公司。
     liveConfig.role 在工作台为空时取的是示例机会的公司名（一家真实大厂），而这条路
     走得到：LiveSetup 在一条机会都没有时 oppId 是空串，照样把它交出来。那时胶囊、
     驾驶舱、第二块屏会一起打出一家他根本没在面的公司，同一时刻发给模型的上下文里
     opp 却是 null——界面显示的和提词依据不是一回事。宁可只写「面试中」。 */
  const liveRole = liveOpp?.company || t("live_untitled");
  const realLive = !!getSession();
  // 钩子不能放在下面 live === "off" 的提前 return 之后
  /* 投屏时一把藏掉。和 collapsed 是两回事：collapsed 缩成胶囊，胶囊照旧在屏幕上；
     这个是整块不画。只活在这一场里，所以是组件状态，不进偏好。 */
  const [hidden, setHidden] = useState(false);
  const session = useLiveAsk(oppId, live);
  const pop = usePopOut();
  // 听、攒、出提词。手动按键和自动静音走的都是这一条，和手打进去也是同一条
  const listen = useListening(
    live,
    (q, replace) => void (replace ? session.correct(q) : session.send(q)),
    session.recordCandidate,
    session.asrHints,
  );

  /* 起飞时把「在面哪家」和计时起点定住，收起时清干净。第二块屏可能中途才打开，
     所以主窗口一直挂着应答，收到问询就把当前状态补过去。 */
  useEffect(() => {
    if (live === "off") {
      setHidden(false);
      endSession();
      pop.close();
      return;
    }
    startSession(liveRole);
    return serveSecondScreen();
  }, [live, liveRole, pop.close]);

  // Live hotkeys read the (customizable) keymap — same source as Settings.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (eventMatches(e, keymap.live_assist)) {
        e.preventDefault();
        setLive("answer");
        // V1 里这个键就是「面试官问完了，出提词」，不只是展开
        listen.fire();
      } else if (eventMatches(e, keymap.live_hide)) {
        e.preventDefault();
        /* 同一个键管进和出：藏起来之后屏幕上一个可点的东西都没有，不让它把自己
           叫回来的话，这一场就再也调不出提词了。 */
        setHidden((v) => !v);
      } else if (eventMatches(e, keymap.live_opacity_up)) {
        e.preventDefault();
        setOpacity((v) => Math.min(LIVE_GLASS_MAX, v + 0.05));
      } else if (eventMatches(e, keymap.live_opacity_down)) {
        e.preventDefault();
        setOpacity((v) => Math.max(LIVE_GLASS_MIN, v - 0.05));
      } else if (eventMatches(e, keymap.live_second)) {
        e.preventDefault();
        window.open("/second-device", "_blank");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setLive, keymap, listen]);

  if (live === "off") return null;
  /* 藏起来时只是不显示，组件和会话都不卸载：快捷键、聆听与转写继续工作。
     置顶提词窗打开时也遵守同一条原则——主页面浮层隐藏，但传送进独立窗口的内容
     继续渲染；关掉独立窗口后，主页面浮层原位恢复，不出现两套提词同时占屏。 */
  const inlineHidden = hidden || pop.isOpen;

  // No AnimatePresence here: an exit-blocked pill once wedged the whole
  // overlay (state said `answer`, DOM kept the pill). One state → one child,
  // mount animations only — snappier under panic-hide anyway.
  return (
    <div
      className={`live-root live-${live}`}
      data-surface="live"
      data-prompter-detached={pop.isOpen ? "1" : undefined}
      hidden={inlineHidden}
      aria-hidden={inlineHidden}
      style={{
        "--live-glass": `rgba(20, 24, 22, ${opacity.toFixed(2)})`,
        "--live-glass-2": `rgba(30, 35, 32, ${Math.max(0.47, opacity - 0.08).toFixed(2)})`,
        transform: dragOffset.x || dragOffset.y ? `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0)` : undefined,
      } as React.CSSProperties}
    >
      {live === "collapsed" && (
        <div key="collapsed" className="live-pill live-surface-enter">
          <div className="live-pill-main live-drag-surface" onPointerDown={startOverlayDrag}>
            <button
              type="button"
              className="live-grip live-pill-grip"
              aria-label={t("live_move")}
            >
              <GripVertical size={14} />
            </button>
            <ListenBadge />
            <span className="live-pill-role truncate">{liveRole}</span>
            <span className="live-pill-sep" />
          </div>
          {/* 展开之后还要真的把攒下来的转写发出去要提词。这颗按钮里印着
              live_assist 那个快捷键，等于宣称两者等价，那就必须做同样两件事——
              少了 fire()，用鼠标点的人在真面试里得到的是一张空卡。 */}
          <button
            className="live-assist"
            onClick={() => {
              setLive("answer");
              listen.fire();
            }}
          >
            <Sparkles size={13} /> {t("live_assist")} <Kbd>{chordTokens(keymap.live_assist).join("")}</Kbd>
          </button>
          <span className="live-pill-time">
            <Timer />
          </span>
          <button className="live-x" aria-label={t("live_expand")} onClick={() => setLive("answer")}>
            <ChevronDown size={14} style={{ transform: "rotate(180deg)" }} />
          </button>
        </div>
      )}

      {live === "answer" && (
        <div key="answer" className="live-card live-surface-enter">
          <LiveHeader
            onCockpit={() => setLive("cockpit")}
            onCollapse={() => setLive("collapsed")}
            onHide={() => setHidden(true)}
            role={liveRole}
            popped={pop.isOpen}
            onPop={pop.toggle}
            onMoveStart={startOverlayDrag}
          />
          {/* 账户内会话展示托管提词，展示态保留示例答案卡。 */}
          {realLive ? <RealAnswer s={session} /> : <AnswerBody />}
          <LiveControls
            opacity={opacity}
            setOpacity={setOpacity}
            s={realLive ? session : undefined}
            answerLocked={listen.awaitingNext}
            canStartNext={listen.canStartNext}
            onNext={listen.nextQuestion}
          />
        </div>
      )}

      {live === "cockpit" && (
        <div key="cockpit" className="cockpit live-surface-enter">
          <Cockpit
            onMin={() => setLive("answer")}
            onEnd={() => setLive("off")}
            opacity={opacity}
            setOpacity={setOpacity}
            popped={pop.isOpen}
            onPop={pop.toggle}
            session={session}
            listen={listen}
            onMoveStart={startOverlayDrag}
          />
        </div>
      )}

      {/* 页面里的浮层拖不出浏览器，而面试时提词必须浮在会议软件上面。
          画中画窗口是唯一能越过这条边界的办法：独立小窗、默认置顶、可拖到任意位置。 */}
      <PromptPortal host={pop.host}>
        <PoppedPrompt
          session={session}
          listen={listen}
          real={realLive}
          /* 620 / 360 是版式的分界：再窄两栏一行放不下几个字，再矮头部就该压薄 */
          wide={(pop.size?.w ?? 0) >= 620}
          short={(pop.size?.h ?? 999) <= 360}
          onPop={pop.toggle}
        />
      </PromptPortal>
    </div>
  );
}

/* 弹出小窗里就是浮层那张答案卡本身：同一个渲染分支、同一批类名、同一个头部组件、
   同一条控件条。展示态也显示那张示例卡（连示例标注条一起），因为浮层
   就是这样——小窗另说一套话，两处就长得不一样了。

   卡片铺满整扇窗，四周不留边：留边的话，那圈底色在深色主题下就是一道黑框，窗子越小
   越显眼。窗口本身是方的（圆角由系统画），所以卡片在这里也不倒圆角——倒了就会在四角
   露出底色，又是一圈框。

   单栏两栏可以手动切：版式默认跟着窗口尺寸走，但拖多宽算宽是我们定的，不该由我们说
   了算——头部左边那个位置（页面上是拖拽把手，小窗靠系统标题栏拖、用不上）换成这个
   开关。 */
function PoppedPrompt({
  session,
  listen,
  real,
  wide,
  short,
  onPop,
}: {
  session: LiveAsk;
  listen: ReturnType<typeof useListening>;
  real: boolean;
  /** 小窗当前够不够宽走两栏。由 usePopOut 实测窗口尺寸得出 */
  wide: boolean;
  short: boolean;
  /** 收掉小窗自己。和页面那张卡上同一个按钮同一件事 */
  onPop: () => void;
}) {
  const { role } = useLive();
  const { setLive } = useApp();
  /* null = 跟着窗口尺寸；"one" / "two" = 用户按过开关，以他的为准 */
  const [pick, setPick] = useState<"one" | "two" | null>(null);
  const [split, setSplit] = useState(loadSplit);
  const two = pick ? pick === "two" : wide;
  const setAndKeep = (v: number) => {
    setSplit(v);
    saveSplit(v);
  };
  return (
    <div
      className="live-card"
      data-surface="live"
      data-layout={two ? "two" : "one"}
      data-short={short ? "1" : undefined}
      style={{ "--split-a": `${(split * 100).toFixed(1)}%` } as React.CSSProperties}
    >
      <LiveHeader
        role={role}
        popped
        onPop={onPop}
        onCockpit={() => setLive("cockpit")}
        onCollapse={() => setLive("collapsed")}
        inPopout
        two={two}
        onToggleLayout={() => setPick(two ? "one" : "two")}
      />
      {/* 两栏之间那条线就是可拖的分隔条：左右各要多少宽由他定，我们不替他猜。
          单栏时它自己隐掉（CSS 里 display: none），不占格子。 */}
      {real ? (
        <RealAnswer s={session} slot={<SplitHandle value={split} onChange={setAndKeep} />} />
      ) : (
        <AnswerBody slot={<SplitHandle value={split} onChange={setAndKeep} />} />
      )}
      <LiveControls
        opacity={1}
        setOpacity={() => {}}
        s={real ? session : undefined}
        noOpacity
        answerLocked={listen.awaitingNext}
        canStartNext={listen.canStartNext}
        onNext={listen.nextQuestion}
      />
    </div>
  );
}

/* 两栏比例记在本地。面试时不会想每次开窗都重新拖一遍。 */
const SPLIT_KEY = "gr_pip_split";
const SPLIT_MIN = 0.28;
const SPLIT_MAX = 0.72;
const clampSplit = (v: number) => Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, v));
function loadSplit(): number {
  try {
    const n = Number(localStorage.getItem(SPLIT_KEY));
    return Number.isFinite(n) && n > 0 ? clampSplit(n) : 0.5;
  } catch {
    return 0.5;
  }
}
function saveSplit(v: number) {
  try {
    writeAccountCache(SPLIT_KEY, String(v));
  } catch {
    /* 隐私模式禁写：本轮仍然跟手，只是关掉窗口不记住 */
  }
}

/**
 * 两栏之间的分隔条。
 * 事件用原生监听而不是 React 的合成事件：这一份渲染在画中画窗口那个独立文档里，
 * 指针捕获要落在元素自己身上才收得全（拖到窗外也不断），这条最稳。
 */
function SplitHandle({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const { t } = useLang();
  const ref = useRef<HTMLDivElement | null>(null);
  // 拖动过程里不想因为 onChange 变化重挂监听，用 ref 转一手
  const cb = useRef(onChange);
  cb.current = onChange;

  useEffect(() => {
    const el = ref.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;
    let dragging = false;
    const at = (x: number) => {
      const r = parent.getBoundingClientRect();
      return r.width ? clampSplit((x - r.left) / r.width) : 0.5;
    };
    const down = (e: PointerEvent) => {
      dragging = true;
      try {
        // 捕获住指针，拖出这条线甚至拖出窗口也不断
        el.setPointerCapture(e.pointerId);
      } catch {
        /* 没有活跃指针（合成事件）时拿不到捕获，拖动照旧走下面的 move */
      }
      el.classList.add("is-drag");
      e.preventDefault();
    };
    const move = (e: PointerEvent) => {
      if (dragging) cb.current(at(e.clientX));
    };
    const up = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      try {
        el.releasePointerCapture(e.pointerId);
      } catch {
        /* 指针已经没了 */
      }
      el.classList.remove("is-drag");
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
    };
  }, []);

  return (
    <div
      ref={ref}
      className="live-split"
      role="separator"
      aria-orientation="vertical"
      aria-label={t("pip_split")}
      aria-valuenow={Math.round(value * 100)}
      aria-valuemin={Math.round(SPLIT_MIN * 100)}
      aria-valuemax={Math.round(SPLIT_MAX * 100)}
      tabIndex={0}
      title={t("pip_split_hint")}
      /* 键盘也能调，双击回到对半——拖到一半反悔时不用再对着像素找中间 */
      onKeyDown={(e) => {
        const step = e.shiftKey ? 0.08 : 0.02;
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          onChange(clampSplit(value - step));
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          onChange(clampSplit(value + step));
        } else if (e.key === "Home" || e.key === "Enter") {
          e.preventDefault();
          onChange(0.5);
        }
      }}
      onDoubleClick={() => onChange(0.5)}
    >
      <span className="live-split-grip" aria-hidden />
    </div>
  );
}

function LiveHeader({
  onCockpit,
  onCollapse,
  onHide,
  role,
  popped,
  onPop,
  inPopout = false,
  two = false,
  onToggleLayout,
  onMoveStart,
}: {
  onCockpit: () => void;
  onCollapse: () => void;
  /** 投屏时整块藏掉。弹出小窗那一份不传：它是独立一扇窗，关窗即可 */
  onHide?: () => void;
  role: string;
  popped: boolean;
  onPop: () => void;
  /** 这一排渲染在弹出小窗里 */
  inPopout?: boolean;
  two?: boolean;
  onToggleLayout?: () => void;
  /** 主窗口浮层的专用拖动入口；弹出窗由系统标题栏移动，不传此项。 */
  onMoveStart?: (event: React.PointerEvent<HTMLElement>) => void;
}) {
  const { setLive } = useApp();
  const { t } = useLang();
  return (
    <div className="live-head">
      <div
        className={inPopout ? "live-head-main" : "live-head-main live-drag-surface"}
        onPointerDown={inPopout ? undefined : onMoveStart}
      >
        {inPopout ? (
          /* 拖拽把手换成版式开关：小窗靠系统标题栏拖，把手在这儿没用，而单栏两栏
             本来就是这扇窗自己的事。 */
          <button
            className="live-hbtn"
            aria-label={t(two ? "pip_one_col" : "pip_two_col")}
            title={t(two ? "pip_one_col" : "pip_two_col")}
            onClick={onToggleLayout}
          >
            {two ? <Rows2 size={14} /> : <Columns2 size={14} />}
          </button>
        ) : (
          <button type="button" className="live-grip" aria-label={t("live_move")}>
            <GripVertical size={14} />
          </button>
        )}
        <ListenBadge sm />
        <span className="live-head-role truncate">{role}</span>
      </div>
      {/* 右边这一排在小窗里不摆。第二块屏、驾驶舱、收成小条、一键隐藏改的都是主窗口
          的状态，在小窗里按了看不见效果；「弹出小窗」在小窗里点亮着自己；那个 × 是
          结束实时，和系统标题栏上一步之遥的关窗 × 挨在一起，同形不同义。小窗里留下
          的只有对这扇窗本身有效的东西：版式开关和计时。 */}
      {inPopout ? (
        <span className="live-pill-time">
          <Timer />
        </span>
      ) : (
        <>
          <button
            className="live-hbtn"
            aria-label={t("hk_second")}
            onClick={() => window.open("/second-device", "_blank")}
          >
            <Smartphone size={14} />
          </button>
          {canPopOut() && (
            <button
              className={`live-hbtn${popped ? " is-on" : ""}`}
              aria-label={t("pip_pop")}
              aria-pressed={popped}
              title={t("pip_pop_hint")}
              onClick={onPop}
            >
              <PictureInPicture2 size={15} />
            </button>
          )}
          <button className="live-hbtn" aria-label={t("live_open_panel")} onClick={onCockpit}>
            <Maximize2 size={14} />
          </button>
          <button className="live-hbtn" aria-label={t("live_collapse")} onClick={onCollapse}>
            <Minimize2 size={14} />
          </button>
          {/* 「隐藏」不是「收起」。收起是缩成胶囊，胶囊照旧带着聆听绿点、公司名和
              计时留在屏幕上；投屏时要的是整块不见。两颗按钮挨着，做同一件事的话
              右边这颗就是个摆设，而设置里的快捷键表把它列为「一键隐藏」。 */}
          {onHide && (
            <button className="live-hbtn" aria-label={t("hk_hide")} onClick={onHide}>
              <EyeOff size={14} />
            </button>
          )}
          <button className="live-hbtn live-hbtn-end" aria-label={t("end_live")} onClick={() => setLive("off")}>
            <X size={14} />
          </button>
        </>
      )}
    </div>
  );
}

/* 分点里的 **加粗** 是提示词要求的：让人扫一眼就能跳读关键词。 */
function Bold({ s }: { s: string }) {
  return (
    <>
      {boldParts(s).map((p, i) => (p.bold ? <strong key={i}>{p.text}</strong> : <span key={i}>{p.text}</span>))}
    </>
  );
}

/* ---- 真实提词 ---------------------------------------------------------------
   转写还没做（那要音频采集，属于后面一步），所以问题先由人打进来或粘贴进来——
   这也是那个自建提词器本来的用法：面试官问完，你把话敲给它。
   「追问再说」「反问回去」在后端就是打「追问」「怎么接」再要一次，所以是按钮
   而不是静态段落。置信度后端不产出，不编，那一处留空。 */
/* 交给模型的是能读懂的说法，不是 r2 这种界面代号 */
const ROUND_LABEL: Record<string, string> = {
  recruiter: "HR 初筛",
  r1: "第一轮技术面",
  r2: "第二轮深聊",
  panel: "多对一 / 终面",
};

type LiveAsk = ReturnType<typeof useLiveAsk>;

/* ============================================================================
   提词的事实来源
   ----------------------------------------------------------------------------
   这一段是整个实时助手里最要紧的几十行：模型手里有什么材料，直接决定它是在复述
   他真实的经历，还是在编一个人。

   出过一次事故：这里只传了 opp.jd，而服务端把那个槽位标成「逐字稿知识库（你回答
   的唯一事实来源）」。模型于是把招聘要求逐条改写成他的履历——「我带 UA 团队时把
   AI 引入投放决策」这种话，一个字都不是真的。同时 candidateName 写死成空串，它连
   他叫什么都不知道。

   现在按 docs/realtime-bridge.md 的契约把工作台里真实存在的材料全部装上，每份各归
   各位：逐字稿是逐字稿，简历是简历，岗位描述明确标成对方的要求。
   ============================================================================ */

/** 逐字稿：这条机会下 kind==="prep" 的轮次正文，按时间顺序拼成一份 */
function scriptOf(opp: Opportunity | null): string {
  if (!opp) return "";
  return opp.rounds
    .filter((r) => r.kind === "prep")
    .map((r) => [`## ${r.round}｜${r.title}`, r.summary, ...(r.body ?? [])].filter(Boolean).join("\n"))
    .join("\n\n")
    .trim();
}

/** 经历库：只给能当场说出口的部分。数字带出处——反编造红线就靠它 */
function storiesOf(stories: Story[]): string {
  return stories
    .filter((st) => !st.sample)
    .map((st) => {
      const lines = [`## ${st.title}（${st.org}，${st.period}）`];
      if (st.facts.length) lines.push(st.facts.map((f) => `- ${f}`).join("\n"));
      if (st.metrics.length) {
        lines.push(
          "数字（只有这些能说出口）：" +
            st.metrics.map((m) => `${m.label} ${m.value}${m.source ? `（出处：${m.source}）` : ""}`).join("；")
        );
      }
      if (st.tellAs) lines.push(`这么讲：${st.tellAs}`);
      if (st.avoid) lines.push(`别说：${st.avoid}`);
      if (st.traps.length) lines.push(`会被追问：${st.traps.join("；")}`);
      return lines.join("\n");
    })
    .join("\n\n")
    .trim();
}

/**
 * 简历全文，后面接上针对这条机会改写过的说法。
 *
 * 岗位版本有自己的完整正文，再附上他明确采纳的改写建议。它不再借基础版实时拼接，
 * 否则基础版后来一改，已经用于这场面试的岗位稿也会被悄悄改掉。
 */
function resumeWith(resume: string): string {
  /* 这一层不能再 parse→serialize：实时助手、工作室和浏览器代填必须拿到同一个
     已采纳成品字符串，哪怕只是空格归一化也会让审计 hash 与用户正在看的稿子分叉。 */
  return resume;
}

/** 实时会话启动时冻结唯一正文源；空正文保持为空，经历库继续走独立的 stories 字段。 */
export function captureLiveResume(workspace: ReturnType<typeof getWorkspace> = getWorkspace()): {
  text: string;
  artifactId: string;
} {
  const artifact = currentResumeArtifact(workspace);
  return {
    text: currentResumeText(workspace),
    artifactId: artifact?.artifactId ?? "no-resume",
  };
}

/** 岗位调研与预测问题。契约里写明它是第二段事实来源 */
function intelOf(opp: Opportunity | null): string {
  if (!opp) return "";
  const parts: string[] = [];
  const research = opp.research.map((r) => `## ${r.title}\n${r.body}`);
  if (research.length) parts.push(research.join("\n\n"));
  if (opp.questions.length) {
    parts.push("## 预判会问\n" + opp.questions.map((q) => `- ${q.q}（${q.why}）`).join("\n"));
  }
  return parts.join("\n\n").trim();
}

function useLiveAsk(oppId: string | null, liveState: string) {
  const { t } = useLang();
  const { liveRound, liveSource } = useApp();
  const { opportunities, stories } = useWorkspace();
  const me = useProfile();
  const resumeText = useResumeText();
  const opp = oppId ? opportunities.find((o) => o.id === oppId) ?? null : null;
  const frozenResume = useRef<{ text: string; artifactId: string } | null>(null);
  /* 一场实时面试从开启到关闭只使用启动那一版。工作台中途切换简历可以为下一场做
     准备，但不能让这一场已经建立的回答上下文突然换人、换经历。 */
  if (liveState === "off") frozenResume.current = null;
  else if (!frozenResume.current) {
    frozenResume.current = captureLiveResume();
  }
  const sessionResumeText = frozenResume.current?.text ?? resumeText;

  const [asked, setAsked] = useState("");
  const [out, setOut] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [extra, setExtra] = useState<{ label: string; text: string }[]>([]);
  const history = useRef<Turn[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const busyRef = useRef(false);
  const requestSeq = useRef(0);
  const queuedQuestion = useRef<string | null>(null);
  const spokenRef = useRef("");
  const historyAnswerIndex = useRef<number | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);

  /* 材料整份带过去，不截断：提词的价值全在细节，而这一整段在服务端是固定前缀，
     多轮之间靠上游的前缀缓存摊薄，截断省下的钱远不值那点质量损失。 */
  const ctx: LiveCtx = useMemo(
    () => ({
      opp,
      candidateName: me.name || "",
      transcript: scriptOf(opp),
      resume: resumeWith(sessionResumeText),
      stories: storiesOf(stories),
      jd: opp?.jd || "",
      intel: intelOf(opp),
      round: ROUND_LABEL[liveRound],
    }),
    [opp, me.name, sessionResumeText, stories, liveRound]
  );
  const asrHints = useMemo(
    () => buildAsrHints([
      ctx.candidateName,
      ctx.opp?.company,
      ctx.opp?.role,
      ctx.round,
      ctx.transcript,
      ctx.resume,
      ctx.stories,
      ctx.jd,
      ctx.intel,
    ]),
    [ctx],
  );

  const updateHistoryAnswer = (content: string) => {
    const index = historyAnswerIndex.current;
    if (index == null || history.current[index]?.role !== "assistant") return;
    history.current[index] = { role: "assistant", content };
  };

  /** 候选人真实说出口的内容优先于 AI 建议，供下一道追问理解上下文。 */
  const recordCandidate = (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    spokenRef.current = [spokenRef.current, clean].filter(Boolean).join(" ");
    updateHistoryAnswer(spokenRef.current);
  };

  const fail = (e: unknown, seq: number) => {
    if (seq !== requestSeq.current || (e instanceof ApiError && e.kind === "aborted")) return;
    const msg = errText(e, t);
    setErr(msg);
    failAnswer(msg);
  };

  async function run(question: string, kind: "question" | "replace" | "shortcut") {
    const seq = ++requestSeq.current;
    const ac = new AbortController();
    abortRef.current = ac;
    busyRef.current = true;
    setErr(null);
    setBusy(true);
    let requestHistory = history.current.slice(-24);
    const currentExchange = getLive().exchanges.at(-1);
    const exchangeId = kind === "question" ? newLiveExchangeId() : currentExchange?.id || newLiveExchangeId();
    /* 每次回答（新问题、替换、快捷回答）都是一个独立计费动作；exchangeId 只负责
       界面归组，不能兼任计费父身份。否则同一 exchange 的第二次回答会被服务器当成
       越界步骤，或把多次回答混成一笔无法准确终结的预留。 */
    const operationParent = createHostedOperation(`live-${kind}`);
    const operation = childHostedOperation(operationParent, "answer");
    if (kind !== "shortcut") {
      setAsked(question);
      setOut("");
      setExtra([]);
      /* 历史留着，不清。一场面试里后面的问题常常接着前面——「你刚说的那个项目」
         「再展开讲讲」——清空之后模型每一问都像刚进屋，还会把上一问讲过的话再讲
         一遍。服务端本来就只取最后 12 条，这里按 24 条裁一次即可。 */
      history.current = history.current.slice(-22);
      requestHistory = [...history.current];
      spokenRef.current = "";
      history.current.push({ role: "user", content: question }, { role: "assistant", content: "" });
      historyAnswerIndex.current = history.current.length - 1;
      // 同一份状态要供驾驶舱的对白流、弹出小窗和第二块屏一起读
      if (kind === "replace") replaceQuestion(question, operation.operationId);
      else pushQuestion(question, isMixedSource(liveSource), { exchangeId, operationId: operation.operationId });
    }
    let acc = "";
    try {
      await beginHostedUserOperation(operationParent, "live", undefined, ac.signal);
      const full = await ask(question, ctx, requestHistory, (d) => {
          if (seq !== requestSeq.current) return;
          acc += d;
          if (kind === "shortcut") {
            setExtra((xs) => {
              const next = xs.map((x, i) => (i === xs.length - 1 ? { ...x, text: acc } : x));
              updateExtra(next);
              return next;
            });
          } else {
            setOut(acc);
            updateAnswer(acc);
            if (!spokenRef.current) updateHistoryAnswer(acc);
          }
        }, ac.signal, "brief", operation);
      /* 子请求交付完整答案后，再把同一用户动作的父生命周期收口。父级结算失败时不把
         界面伪装成 ready；服务端保留 operation 事实供恢复器继续处理。 */
      await completeHostedUserOperation(operationParent, ac.signal);
      if (seq !== requestSeq.current) return;
      if (kind === "shortcut") setLiveSnap({ busy: false });
      else {
        updateHistoryAnswer(spokenRef.current || full);
        finishAnswer(full);
      }
    } catch (e) {
      fail(e, seq);
    } finally {
      if (seq !== requestSeq.current) return;
      busyRef.current = false;
      setBusy(false);
      const next = queuedQuestion.current;
      queuedQuestion.current = null;
      if (next) window.setTimeout(() => void run(next, "question"), 0);
    }
  }

  /**
   * 普通新问题在上一份答案仍生成时只排队，不中断、不清空。外放的回答锁通常会挡住
   * 这条路；隔离音源里连续两问也因此能按顺序落到问答列表。
   */
  function send(question: string, isShortcut = false): Promise<void> {
    const q = question.trim();
    if (!q) return Promise.resolve();
    if (busyRef.current) {
      if (!isShortcut) queuedQuestion.current = q;
      return Promise.resolve();
    }
    return run(q, isShortcut ? "shortcut" : "question");
  }

  /** 用户明确纠正/重答才允许终止当前请求；转写事件没有这项权限。 */
  function correct(question: string): Promise<void> {
    const q = question.trim();
    if (!q) return Promise.resolve();
    queuedQuestion.current = null;
    requestSeq.current += 1;
    abortRef.current?.abort();
    /* 删掉错误问题及其后的模型指令，避免纠正后的请求把错误答案当作事实继续引用。 */
    for (let i = history.current.length - 1; i >= 0; i--) {
      if (history.current[i].role === "user" && history.current[i].content === asked) {
        history.current = history.current.slice(0, i);
        break;
      }
    }
    busyRef.current = false;
    return run(q, "replace");
  }

  /** 追问 / 怎么接 / 深 / 短：后端对上一条回答再加工，结果作为新一段追加 */
  const shortcut = (label: string, cmd: string) => {
    if (busy || !out) return;
    setExtra((xs) => {
      const next = [...xs, { label, text: "" }];
      updateExtra(next);
      return next;
    });
    void send(cmd, true);
  };

  return { asked, out, busy, err, extra, send, correct, shortcut, recordCandidate, hasAnswer: !!out, ctx, asrHints };
}

function RealAnswer({ s, slot }: { s: LiveAsk; slot?: React.ReactNode }) {
  const { t } = useLang();
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState(false);
  const input = useRef<HTMLInputElement | null>(null);
  const { asked, out, busy, err, extra } = s;

  const submit = () => {
    const v = q.trim();
    if (!v || busy) return;
    void (editing ? s.correct(v) : s.send(v));
    setQ("");
    setEditing(false);
  };

  const editQuestion = () => {
    if (!asked || busy) return;
    setEditing(true);
    setQ(asked);
    window.setTimeout(() => input.current?.select(), 0);
  };

  return (
    <div className="live-body">
      {(!asked || editing) && <div className="live-askbar">
        <input
          ref={input}
          className="live-askbar-in"
          placeholder={editing ? t("live_correct_placeholder") : t("live_paste_q")}
          aria-label={t("live_question_input")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <Button variant="primary" size="sm" onClick={submit} disabled={!q.trim() || busy}>
          {t(editing ? "live_correct_go" : "live_ask")}
        </Button>
        {editing && (
          <Button variant="secondary" size="sm" onClick={() => { setEditing(false); setQ(""); }}>
            {t("cancel")}
          </Button>
        )}
      </div>}

      <AnswerContent
        asked={asked}
        out={out}
        busy={busy}
        err={err}
        extra={extra}
        slot={slot}
        onCorrect={editQuestion}
        onGenerate={asked ? () => void s.correct(asked) : undefined}
        onRetry={asked ? () => void s.correct(asked) : undefined}
      />
      <AnswerHistory />
    </div>
  );
}

/** 旧问答只追加不覆盖。外层默认收起；展开后每一轮也只露问题摘要，避免旧长答案
 *  一次性铺满提词窗。需要回看哪轮，再单独展开哪轮。 */
function AnswerHistory() {
  const { exchanges } = useLive();
  const { t } = useLang();
  const previous = exchanges.slice(0, -1).reverse();
  if (!previous.length) return null;
  return (
    <details className="live-history">
      <summary>
        <ChevronDown size={13} aria-hidden />
        <span>{t("live_history", { n: previous.length })}</span>
      </summary>
      <div className="live-history-list">
        {previous.map((x) => {
          const parsed = parseAnswer(x.answer);
          const hasAnswer = !!parsed.opener || parsed.points.length > 0;
          return (
            <details className="live-history-item" key={x.id}>
              <summary>
                <span className="live-history-q">{x.question}</span>
                <span className="live-history-time num">{x.t}</span>
                <ChevronDown size={12} aria-hidden />
              </summary>
              <div className="live-history-answer">
                {parsed.opener && <p className="live-history-a">{parsed.opener}</p>}
                {parsed.points.length > 0 && (
                  <ul>
                    {parsed.points.map((p, i) => <li key={i}><Bold s={p} /></li>)}
                  </ul>
                )}
                {!hasAnswer && <p className="live-history-a">{x.err || t("live_history_no_answer")}</p>}
              </div>
            </details>
          );
        })}
      </div>
    </details>
  );
}

/* 答案卡的正文。浮层里的答案卡、驾驶舱的答案列、弹出小窗三处共用这一份——
   它们显示的是同一段内容，就不该有三套长得不一样的渲染。 */
function AnswerContent({
  asked,
  out,
  busy,
  err,
  extra,
  slot,
  onCorrect,
  onGenerate,
  onRetry,
}: {
  asked: string;
  out: string;
  busy: boolean;
  err: string | null;
  extra: { label: string; text: string }[];
  /** 两栏之间那条可拖的分隔条；只有弹出小窗会给，页面卡片和驾驶舱不给 */
  slot?: React.ReactNode;
  onCorrect?: () => void;
  onGenerate?: () => void;
  onRetry?: () => void;
}) {
  const { t } = useLang();
  const [glance, setGlance] = useState(false);
  const parsed = parseAnswer(out);
  const glancePoints = useMemo(() => {
    if (!parsed.points.length) return [];
    // Prioritize concrete facts with numbers, percentages, or bold anchors for 3-second eye scanning.
    const ranked = [...parsed.points].sort((a, b) => {
      const score = (s: string) => (/\d|%|倍|万|亿|\*\*/.test(s) ? 2 : 0) + (s.length <= 64 ? 1 : 0);
      return score(b) - score(a);
    });
    return ranked.slice(0, 2);
  }, [parsed.points]);
  return (
    <>
      <div className="live-col live-col-a">
        {asked && (
          <div className="live-q">
            <div className="live-q-head">
              <span className="live-q-tag">
                <span className="live-q-dot" /> {t("question_detected")}
              </span>
              <span className="live-q-actions">
                {onGenerate && (
                  <button className="live-q-generate" onClick={onGenerate} disabled={busy}>
                    <RefreshCw size={11} className={busy ? "is-spin" : undefined} />
                    {t(busy ? "live_generating" : out ? "live_regenerate" : "live_generate")}
                  </button>
                )}
                {onCorrect && (
                  <button className="live-q-edit" onClick={onCorrect} disabled={busy}>
                    <Pencil size={11} /> {t("live_correct")}
                  </button>
                )}
              </span>
            </div>
            <p className="live-q-text">“{asked}”</p>
          </div>
        )}

        {err && (
          <div className="live-err">
            <span>{err}</span>
            {onRetry && <button onClick={onRetry}>{t("retry")}</button>}
          </div>
        )}

        {parsed.listening ? (
          <div className="live-oneliner is-listening">{parsed.raw}</div>
        ) : (
          (parsed.opener || busy) && (
            <div className={`live-oneliner${busy && !parsed.opener ? " is-preparing" : ""}${glance ? " is-glance" : ""}`}>
              {parsed.opener || t("live_preparing")}
              {busy && !parsed.points.length && <span className="mir-caret" aria-hidden />}
            </div>
          )
        )}
      </div>

      {slot}

      <div className="live-col live-col-b">
        {!parsed.listening && parsed.points.length > 0 && (
          <div className="live-sec">
            <div className="live-sec-h">
              <span className="eyebrow">{t("say_now")}</span>
              <button
                type="button"
                className={`live-glance-toggle${glance ? " is-on" : ""}`}
                onClick={() => setGlance((v) => !v)}
              >
                {glance ? t("live_full") : t("live_glance")}
              </button>
            </div>
            {glance ? (
              <div className="live-glance-chips">
                {glancePoints.map((p, i) => (
                  <div className="live-glance-chip" key={i}>
                    <span className="live-point-n num">{i + 1}</span>
                    <span><Bold s={p} /></span>
                  </div>
                ))}
              </div>
            ) : (
              <ul className="live-points">
                {parsed.points.map((p, i) => (
                  <li key={i}>
                    <span className="live-point-n num">{i + 1}</span>
                    <span>
                      <Bold s={p} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {extra.map((x, i) => (
        <div className="live-sec" key={i}>
          <div className="live-sec-h">
            <span className="eyebrow">{x.label}</span>
          </div>
          <ul className="live-points live-points-dim">
            {parseAnswer(x.text).points.map((p, j) => (
              <li key={j}>
                <span className="live-point-b" />
                <span>
                  <Bold s={p} />
                </span>
              </li>
            ))}
            {!parseAnswer(x.text).points.length && (
              <li>
                <span className="live-point-b" />
                <span>
                  {parseAnswer(x.text).opener}
                  {busy && i === extra.length - 1 && <span className="mir-caret" aria-hidden />}
                </span>
              </li>
            )}
          </ul>
        </div>
        ))}
      </div>
    </>
  );
}

/* 没填模型密钥时那张示例卡的标头。不标出来，用户会以为提词已经在工作了。
   答案卡和驾驶舱都用这一份——原来只有答案卡标，驾驶舱不标。 */
function SampleBar() {
  const { t } = useLang();
  const { openSettings } = useApp();
  return (
    <div className="live-samplebar">
      <SampleTag />
      <span className="grow">{t("live_sample_note")}</span>
      {/* 这张卡也渲染在弹出小窗里，而设置浮层开在主窗口上。从小窗按这个按钮，
          得把主窗口拉到前面来，不然设置开在他看不见的地方，按了像没反应。
          在主窗口里按时 focus() 是空操作。 */}
      <button
        className="live-samplebar-go"
        onClick={() => {
          openSettings("appearance");
          window.focus();
        }}
      >
        {t("go_settings")}
      </button>
    </div>
  );
}

function AnswerBody({ slot }: { slot?: React.ReactNode }) {
  const { liveAnswer: a } = useWorkspace();
  const { t } = useLang();
  const { openSettings } = useApp();
  return (
    <div className="live-body">
      <SampleBar />
      {/* 分组和真提词那张卡一致：小窗拖宽时左边问题、右边要点。平时这两层不存在。 */}
      <div className="live-col live-col-a">
        <div className="live-q">
          <span className="live-q-tag">
            <span className="live-q-dot" /> {t("question_detected")}
          </span>
          <p className="live-q-text">“{a.question}”</p>
        </div>

        <div className="live-oneliner">{a.oneLiner}</div>
      </div>

      {slot}

      <div className="live-col live-col-b">
        <div className="live-sec">
          <div className="live-sec-h">
            <span className="eyebrow">{t("say_now")}</span>
            <span className="live-conf num">
              <ShieldCheck size={11} /> {t("grounded_pct", { n: a.confidence })}
            </span>
          </div>
          <ul className="live-points">
            {a.sayNow.map((p, i) => (
              <li key={i}>
                <span className="live-point-n num">{i + 1}</span>
                <span>{p}</span>
              </li>
            ))}
          </ul>
        </div>

        <details className="live-pushed">
          <summary>
            {t("if_pushed")} <ChevronDown size={13} />
          </summary>
          <ul className="live-points live-points-dim">
            {a.ifPushed.map((p, i) => (
              <li key={i}>
                <span className="live-point-b" />
                <span>{p}</span>
              </li>
            ))}
          </ul>
          <div className="live-askback">
            <CornerDownLeft size={12} /> {t("ask_back")}: <span>{a.askBack}</span>
          </div>
        </details>
      </div>

      <div className="live-sources">
        {a.sources.map((s, i) => (
          <SourceChip key={i} kind={s.kind} label={s.label} date={s.date} confidence={s.confidence} />
        ))}
      </div>
    </div>
  );
}

/* 这三个 chip 原来是空的（没有 onClick）。后端本来就支持这几个指令——打「追问」
   「怎么接」「短」「深」对上一条回答再加工——所以接的是它们，而不是另起一排按钮。
   「更强证据」改叫「怎么接」：后端没有「给更强证据」这个指令，硬映射会名不副实。 */
function LiveControls({
  opacity,
  setOpacity,
  s,
  noOpacity = false,
  answerLocked = false,
  canStartNext = true,
  onNext,
}: {
  opacity: number;
  setOpacity: (n: number) => void;
  s?: LiveAsk;
  /** 弹出小窗里用：画中画窗口的透明度不受这个滑杆控制，摆着就是个没用的控件 */
  noOpacity?: boolean;
  answerLocked?: boolean;
  canStartNext?: boolean;
  onNext?: () => void;
}) {
  const { t } = useLang();
  const off = !s || !s.hasAnswer || s.busy;
  return (
    <div className="live-ctl">
      {answerLocked && (
        <button className="live-chip is-next" onClick={onNext} disabled={!canStartNext}>
          <Sparkles size={12} /> {t("trig_next")}
        </button>
      )}
      <button className="live-chip" disabled={off} onClick={() => s?.shortcut(t("if_pushed"), SHORTCUTS.pushed)}>
        <RefreshCw size={12} /> {t("follow_up")}
      </button>
      <button className="live-chip" disabled={off} onClick={() => s?.shortcut(t("shorter"), SHORTCUTS.shorter)}>
        <Scissors size={12} /> {t("shorter_action")}
      </button>
      <button className="live-chip" disabled={off} onClick={() => s?.shortcut(t("ask_back"), SHORTCUTS.askBack)}>
        {t("ask_back_action")}
      </button>
      {!noOpacity && (
      <label className="live-opacity" title={t("hk_opacity")}>
        <EyeOff size={12} />
        <input
          type="range"
          min={Math.round(LIVE_GLASS_MIN * 100)}
          max={Math.round(LIVE_GLASS_MAX * 100)}
          value={Math.round(opacity * 100)}
          aria-label={t("hk_opacity")}
          onChange={(e) => setOpacity(Number(e.target.value) / 100)}
        />
      </label>
      )}
    </div>
  );
}

function Cockpit({
  onMin,
  onEnd,
  opacity,
  setOpacity,
  popped,
  onPop,
  session,
  listen,
  onMoveStart,
}: {
  onMin: () => void;
  onEnd: () => void;
  opacity: number;
  setOpacity: (n: number) => void;
  popped: boolean;
  onPop: () => void;
  session: LiveAsk;
  listen: ReturnType<typeof useListening>;
  onMoveStart: (event: React.PointerEvent<HTMLElement>) => void;
}) {
  const { liveAnswer: a } = useWorkspace();
  const { t } = useLang();
  const { setLiveMode, livePause, setLivePause } = useApp();
  const { turns, role, pending, interim, listening } = useLive();
  const real = !!getSession();
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const sourceCount = real
    ? 1 + SENT_FIELDS.filter(({ k }) => !!session.ctx[k]).length
    : a.sources.length;
  return (
    <>
      <div className="cockpit-head">
        <div className="cockpit-head-main live-drag-surface" onPointerDown={onMoveStart}>
          <button type="button" className="live-grip" aria-label={t("live_move")}>
            <GripVertical size={15} />
          </button>
          <ListenBadge sm />
          <span className="cockpit-title">{t("live_panel")}</span>
          <span className="cockpit-role num">{role}</span>
          <span className="cockpit-time num">
            <Timer />
          </span>
        </div>
        {canPopOut() && (
          <button
            className={`live-hbtn${popped ? " is-on" : ""}`}
            aria-label={t("pip_pop")}
            aria-pressed={popped}
            title={t("pip_pop_hint")}
            onClick={onPop}
          >
            <PictureInPicture2 size={15} />
          </button>
        )}
        <button className="live-hbtn" aria-label={t("hk_second")} onClick={() => window.open("/second-device", "_blank")}>
          <Smartphone size={15} />
        </button>
        <button className="live-hbtn" aria-label={t("live_collapse")} onClick={onMin}>
          <Minimize2 size={15} />
        </button>
        <button className="live-hbtn live-hbtn-end" aria-label={t("end_live")} onClick={onEnd}>
          <X size={15} />
        </button>
      </div>

      <div className={`cockpit-grid${sourcesOpen ? " is-sources-open" : ""}`}>
        <section className="cockpit-col cockpit-transcript">
          {/* 这里原来挂着一个「FunASR·高精度 / 浏览器转写」的标签。那是给开发看的，
              用户读不懂也不需要知道——用哪一挡由程序自己定。 */}
          <div className="cockpit-col-h eyebrow">{t("transcript")}</div>
          {/* 真实对白，不再是示例。还没问过就明说，别摆一段虚构对话充数 */}
          <div className="cockpit-turns">
            {turns.length === 0 && !pending && !interim && (
              <p className="cockpit-turns-empty">{t("transcript_empty")}</p>
            )}
            {turns.map((turn, i) => (
              <div key={i} className={`turn turn-${turn.speaker}${turn.kind === "q" ? " is-q" : ""}`}>
                <span className="turn-who num">{turn.speaker === "them" ? t("interviewer") : t("you")}</span>
                <p>{turn.text}</p>
                <span className="turn-t num">{turn.t}</span>
              </div>
            ))}
            {/* 攒着还没问的那段，加上识别还没定下来的半句。按一下「出提词」它就成为一问 */}
            {(pending || interim) && (
              <div className="turn turn-them is-partial">
                <span className="turn-who num">{t("interviewer")}</span>
                <p>
                  {pending}
                  {interim && <span className="turn-interim"> {interim}</span>}
                </p>
                <span className="turn-t num">…</span>
              </div>
            )}
            {/* 这一行原来只看有没有密钥就一直挂着「聆听中…」。现在只有真在听才挂 */}
            {listening === "on" && (
              <div className="turn-live">
                <span className="live-listen-dot" /> {t("listening_dots")}
              </div>
            )}
          </div>
          {/* 触发方式与手动出提词。原来这两件事界面上根本没有，只能靠快捷键 */}
          <div className="cockpit-trigger">
            <Segmented ariaLabel={t("ui_trigger_mode")}
              size="sm"
              value={listen.mode}
              onChange={(v: string) => setLiveMode(v as TriggerMode)}
              options={listen.mixed
                ? [
                    { value: "phrase", label: t("trig_phrase") },
                    { value: "manual", label: t("trig_manual") },
                  ]
                : [
                    { value: "auto", label: t("trig_auto") },
                    { value: "manual", label: t("trig_manual") },
                  ]}
            />
            {listen.mode === "auto" && !listen.mixed && (
              <Segmented ariaLabel={t("ui_pause_length")}
                size="sm"
                value={String(livePause)}
                onChange={(v: string) => setLivePause(Number(v) as 1000 | 1600 | 2200)}
                options={[
                  { value: "1000", label: t("pause_short") },
                  { value: "1600", label: t("pause_medium") },
                  { value: "2200", label: t("pause_long") },
                ]}
              />
            )}
            <Button
              variant="primary"
              size="sm"
              onClick={() => listen.awaitingNext ? listen.nextQuestion() : listen.fire()}
              disabled={listen.awaitingNext ? !listen.canStartNext : !listen.hasPending}
            >
              {t(listen.awaitingNext ? "trig_next" : "trig_now")}
            </Button>
          </div>
          {listen.mixed && (
            <p className={`cockpit-turn-note${listen.awaitingNext ? " is-locked" : ""}`}>
              {listen.awaitingNext
                ? t("speaker_answer_locked")
                : listen.mode === "phrase"
                  ? t("speaker_phrase_hint", { phrase: listen.phrase })
                  : t("speaker_manual_hint")}
            </p>
          )}
          {/* 误触发补救：出了提词之后十二秒内又听到话，多半是对方还没问完 */}
          {listen.merge && (
            <div className="cockpit-merge">
              <span className="grow truncate">{t("merge_pre")}…{listen.merge.slice(-40)}</span>
              <button className="cockpit-merge-go" onClick={listen.mergeNow}>
                {t("merge_go")}
              </button>
              <button className="cockpit-merge-x" onClick={listen.dismissMerge} aria-label={t("cancel")}>
                <X size={12} />
              </button>
            </div>
          )}
        </section>

        <section className="cockpit-col cockpit-answer">
          <div className="cockpit-col-h">
            <span className="eyebrow">{t("suggested_answer")}</span>
            {/* 「88% 有据」是示例数据里的数字，后端从不产出置信度。真提词时不摆它 */}
            {!real && (
              <span className="live-conf num">
                <ShieldCheck size={11} /> {a.confidence}%
              </span>
            )}
            <button
              type="button"
              className="cockpit-sources-toggle"
              aria-expanded={sourcesOpen}
              aria-controls="cockpit-answer-sources"
              onClick={() => setSourcesOpen((open) => !open)}
            >
              <span>{t(sourcesOpen ? "memory_sources_hide" : "memory_sources_show", { n: sourceCount })}</span>
              <ChevronDown size={13} aria-hidden />
            </button>
          </div>
          {/* 这一栏原来不管有没有密钥都渲染示例答案，还不标示例——驾驶舱看着最像在
              工作，其实是最假的一屏。现在有密钥就显示真流回来的那份（和答案卡、
              弹出小窗共用同一个渲染），没有才显示示例，且明说是示例。 */}
          {real ? (
            <div className="cockpit-answer-scroll">
              <AnswerContent
                asked={session.asked}
                out={session.out}
                busy={session.busy}
                err={session.err}
                extra={session.extra}
                onGenerate={session.asked ? () => void session.correct(session.asked) : undefined}
                onRetry={session.asked ? () => void session.correct(session.asked) : undefined}
              />
              <AnswerHistory />
              {!session.asked && !session.busy && <p className="cockpit-turns-empty">{t("cockpit_wait")}</p>}
            </div>
          ) : (
          <div className="cockpit-answer-scroll">
            <SampleBar />
            <div className="live-oneliner">{a.oneLiner}</div>
            <div className="live-sec">
              <div className="eyebrow" style={{ marginBottom: 8 }}>{t("say_now")}</div>
              <ul className="live-points">
                {a.sayNow.map((p, i) => (
                  <li key={i}>
                    <span className="live-point-n num">{i + 1}</span>
                    <span>{p}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="live-sec">
              <div className="eyebrow" style={{ marginBottom: 8 }}>{t("if_pushed")}</div>
              <ul className="live-points live-points-dim">
                {a.ifPushed.map((p, i) => (
                  <li key={i}>
                    <span className="live-point-b" />
                    <span>{p}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="live-askback">
              <CornerDownLeft size={12} /> {t("ask_back")}: <span>{a.askBack}</span>
            </div>
          </div>
          )}
          {/* 这三个原来是写死的死按钮（而且「更强证据」这个指令后端根本没有）。
              答案卡那边早就换成接真的控件了，驾驶舱漏了——同一个组件，两处一致。 */}
          <LiveControls
            opacity={opacity}
            setOpacity={setOpacity}
            s={real ? session : undefined}
            answerLocked={listen.awaitingNext}
            canStartNext={listen.canStartNext}
            onNext={listen.nextQuestion}
          />
        </section>

        {sourcesOpen && <section id="cockpit-answer-sources" className="cockpit-col cockpit-memory">
          <div className="cockpit-col-h eyebrow">{t("memory_sources")}</div>
          {/* 这一栏是他判断「我的哪些材料被送出去了」的唯一地方，所以只能照着真正
              发出去的那份列（lib/live-session.ts 的 wsOf）。它带的是简历、经历库、
              岗位描述、公司情报和已有转写，一条都不能漏报。
              这里一度只列两条，其中一条还判着转写却标成「岗位描述」，转写为空时更是
              直说「这次只带了公司、岗位和轮次」——而他的简历和整个经历库其实已经
              发出去了。在一个专讲隐私边界的面板里说这句话，比不说还糟。 */}
          {real ? (
            <div className="cockpit-mem">
              <div className="mem-item">
                <SourceChip label={t("src_this_role")} included />
                <p className="mem-note faint">{session.ctx.opp ? `${session.ctx.opp.company} — ${session.ctx.opp.role}` : t("src_no_opp")}</p>
              </div>
              {SENT_FIELDS.filter(({ k }) => !!session.ctx[k]).map(({ k, label, note }) => (
                <div key={k} className="mem-item">
                  <SourceChip label={t(label)} included />
                  <p className="mem-note faint">{t(note)}</p>
                </div>
              ))}
              {!SENT_FIELDS.some(({ k }) => !!session.ctx[k]) && (
                <p className="cockpit-turns-empty">{t("src_nothing_else")}</p>
              )}
            </div>
          ) : (
          <div className="cockpit-mem">
            <SampleBar />
            {a.sources.map((s, i) => (
              <div key={i} className="mem-item">
                <SourceChip label={s.label} confidence={s.confidence} />
                <p className="mem-note faint">
                  {s.kind === "script" ? t("src_note_script") : s.kind === "story" ? t("src_note_story") : t("src_note_atlas")}
                </p>
              </div>
            ))}
            <div className="cockpit-guard">
              <ShieldCheck size={13} />
              <span>{t("grounded_guard")}</span>
            </div>
          </div>
          )}
        </section>}
      </div>
    </>
  );
}
