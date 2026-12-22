import "../styles/live.css";
import "../styles/interview-setup.css";
import { useState, useEffect, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  Radio, MicOff, Volume2, Headphones, Globe, MonitorSmartphone, ArrowUpRight, ShieldCheck,
  Command as CommandIcon, Check,
} from "lucide-react";
import { useWorkspace } from "../data/demo-i18n";
import { useResumeText, useTailored } from "../data/store";
import { useLang } from "../i18n";
import { Button, Segmented, Select, Kbd } from "../components/primitives";
import { WebpImage } from "../components/WebpImage";
import {
  InterviewOpportunityPicker,
  OpportunityReadinessPanel,
  type OpportunityReadinessActions,
} from "../components/InterviewOpportunityPicker";
import {
  firstReadyOpportunity,
  opportunityPool,
  opportunityReadiness,
  type OpportunityReadiness,
} from "../lib/opportunity-readiness";
import { startParse } from "../lib/parse-run";
import { getSession } from "../lib/auth";
import {
  speechSupported,
  probeEngine,
  listInputs,
  type AudioDevice,
  type Engine,
  type ListenSource,
} from "../live/listen";
import { useApp } from "../components/shell/app-context";
import { chordTokens, type ActionId } from "../lib/keys";
import { useCredits, LIVE_SESSION_EST } from "../lib/credits";
import type { Opportunity } from "../data/types";

/* 扫码缩略图。原来是 6×6 网格按 i*7%3 点亮,而 7 除 3 余 1,画出来就是两道竖条,
   看着像张坏图。这里按真二维码的骨架画:三个定位角 + 分隔白边 + 时序行列 +
   确定性数据点,44px 下一眼认得出是二维码。纯装饰,扫不出东西,故 aria-hidden。 */
const QR_N = 21; // version 1,这个尺寸没有对齐图案,不补
const QR_RECTS = (() => {
  const m: boolean[][] = Array.from({ length: QR_N }, () => Array(QR_N).fill(false));
  const finder = (r0: number, c0: number) => {
    for (let r = 0; r < 7; r++)
      for (let c = 0; c < 7; c++)
        m[r0 + r][c0 + c] = r === 0 || r === 6 || c === 0 || c === 6 || (r > 1 && r < 5 && c > 1 && c < 5);
  };
  finder(0, 0);
  finder(0, QR_N - 7);
  finder(QR_N - 7, 0);
  for (let i = 8; i < QR_N - 8; i++) m[6][i] = m[i][6] = i % 2 === 0;
  // 定位角连同分隔白边(8×8)与时序行列保持原样,其余按 FNV 散列点亮,约一半密度
  const fixed = (r: number, c: number) =>
    r === 6 || c === 6 || (r < 8 && (c < 8 || c >= QR_N - 8)) || (r >= QR_N - 8 && c < 8);
  let h = 0x811c9dc5;
  for (let r = 0; r < QR_N; r++)
    for (let c = 0; c < QR_N; c++) {
      h = Math.imul(h ^ (r * 31 + c), 16777619);
      if (!fixed(r, c)) m[r][c] = ((h >>> 17) & 1) === 1;
    }
  // 同一行相邻的点合成一条,少画三分之二的节点
  const out: { x: number; y: number; w: number }[] = [];
  for (let r = 0; r < QR_N; r++)
    for (let c = 0; c < QR_N; ) {
      if (!m[r][c]) { c++; continue; }
      let e = c;
      while (e < QR_N && m[r][e]) e++;
      out.push({ x: c, y: r, w: e - c });
      c = e;
    }
  return out;
})();


type MicState = "idle" | "granted" | "denied" | "unsupported";
type Round = "recruiter" | "r1" | "r2" | "panel";

/* ============================================================================
   实时助手：真面试开始前几分钟才打开的那一屏。
   ----------------------------------------------------------------------------
   这一屏和模拟练习（MockSetup）合并过一次，现在拆回来了，别再并回去。
   合并的理由是「两屏是同构的两张配置壳，合成一个入口，进来只回答练习还是上场」。
   那个理由只看了版式，没看处境：这一屏是真面试开始前几分钟才打开的，合并之后进来
   先落在「练习」上，还得先切一下开关才到得了这里——在最不该添麻烦的时刻添了一道
   麻烦。练习可以等，上场等不了，所以这两件事各有各的地址、各有各的侧栏入口。

   目标只有一个：**立刻就绪**。那种时候任何「请先配置」都是错的，进来就该是
   「你要面的是这一场，麦克风好了，点这里开始」，其余全收起来。

   §不主动弹权限，但能不问就知道
   ------------------------------
   麦克风能不能用，用 Permissions 先查一次，一个弹窗都不出：查到被拒才出那条红条，
   一切正常时这一屏压根不提麦克风。进来就不用做动作，这是「立刻就绪」的一半。
   ============================================================================ */

interface Ready {
  listed: Opportunity[];
  picked: Opportunity | null;
  oppId: string;
  pickOpp: (id: string) => void;
  readiness: OpportunityReadiness | null;
  readinessFor: (opportunity: Opportunity) => OpportunityReadiness;
  readinessActions: OpportunityReadinessActions;
  round: Round;
  setRound: (r: string) => void;
  audio: ListenSource;
  pickSource: (v: ListenSource) => void;
  devices: AudioDevice[];
  liveDevice: string;
  setLiveDevice: (id: string) => void;
  loopback: AudioDevice | null;
  canTranscribe: boolean;
  micState: MicState;
  testMic: () => void;
  problem: string;
  /** 离线时「开始聆听」按不动：提词要联网，开了也只是当场失败 */
  online: boolean;
  /** 见底才非空：余额不够一场实时（LIVE_SESSION_EST）时给数 */
  lowCredits: { n: number; est: number } | null;
  live: string;
  startLive: () => void;
  endLive: () => void;
  openSecond: () => void;
  rehearse: () => void;
  addRole: () => void;
}

export function LiveSetup() {
  const {
    live, setLive, setLiveOppId,
    liveSource, setLiveSource, liveRound, setLiveRound,
    liveDevice, setLiveDevice,
    toast, setAiOpen,
  } = useApp();
  const nav = useNavigate();
  const { t } = useLang();
  const { opportunities } = useWorkspace();
  const resumeText = useResumeText();
  const tailored = useTailored();
  const materials = { resumeText, tailored };
  /* 机会来源与模拟面试、简历工作室保持一致：所有未关闭机会都可见。阶段只描述
     求职进展，不再决定一条机会能不能使用实战助手。 */
  const listed = opportunityPool(opportunities);
  /* 助手在对话里配好一场再把人带过来时，面哪一家、第几轮写在地址栏——对话里那个
     按钮只带得动一个地址。进来就按它选好，他不用再挑一遍。 */
  const [params] = useSearchParams();
  const wantOpp = params.get("opp");
  const wantRound = params.get("round");
  const wantSource = params.get("source");
  /* 最后那个 ?. 不能省。工作台可以是空的——登录之后示例会被清掉（store 的
     dropSamples），他自己一条还没建的那一刻就是零条。原来这里写的是
     opportunities[0].id，零条时整屏当场崩成白屏。 */
  const first =
    (wantOpp && listed.find((o) => o.id === wantOpp)) || firstReadyOpportunity(opportunities, materials, "live");
  const [oppId, setOppId] = useState(first?.id ?? "");
  /* 上面那个 useState 只在第一次渲染时算一次。工作台平时是同步就位的（store 在模块
     加载时就读完本机存档），所以多数情况下那一次就够。但有一种情形会错过：地址栏里
     写着 opp=…，而这条机会还在云同步的路上——在另一台设备上打开助手给的那个链接就是
     这样。错过之后不会重试，人点着「去为某一家上场」进来，选中的是别家，而他多半
     不会去核对，直接就开始聆听了。所以补一个 effect，等它出现在工作台里就挪过去。
     只认一次，而且他自己动过手就不再插手——中途把选择从他脚下换掉更糟。 */
  const snapped = useRef(false);
  const sourceSnapped = useRef(false);
  useEffect(() => {
    if (snapped.current || !wantOpp) return;
    if (!listed.some((o) => o.id === wantOpp)) return;
    snapped.current = true;
    setOppId(wantOpp);
  }, [wantOpp, listed]);
  useEffect(() => {
    if (wantRound && ["recruiter", "r1", "r2", "panel"].includes(wantRound)) setLiveRound(wantRound);
  }, [wantRound, setLiveRound]);
  const picked = opportunities.find((o) => o.id === oppId) ?? null;
  const readinessFor = (opportunity: Opportunity) => opportunityReadiness(opportunity, materials, "live");
  const readiness = picked ? readinessFor(picked) : null;
  /* 原来这两个是这一屏自己的状态，选完谁也不用：起飞时只把机会交出去，
     「系统声音 / 麦克风」和轮次都留在这一屏里烂掉。现在直接读写会话状态。 */
  const round = liveRound as Round;
  const audio = liveSource;

  const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
  const [micState, setMicState] = useState<MicState>("idle");
  const streamRef = useRef<MediaStream | null>(null);

  /* 转写走哪一挡、系统里有哪些输入设备，都是真查，用户看不到这些名字 */
  const [engine, setEngine] = useState<Engine>("none");
  const [devices, setDevices] = useState<AudioDevice[]>([]);
  const speechOk = speechSupported();
  const loopback = devices.find((d) => d.loopback) ?? null;
  /* 听共享标签页那一路，要么本机起了转写服务，要么用户填的密钥那家能转写 */
  /* 共享标签页与整屏共享这两路，要么本机起了 FunASR，要么登录用托管转写 */
  const canTranscribe = engine === "funasr" || engine === "hosted";
  useEffect(() => probeEngine(setEngine), []);
  useEffect(() => {
    let alive = true;
    const load = () => {
      void listInputs().then((ds) => {
        if (alive) setDevices(ds);
      });
    };
    load();
    navigator.mediaDevices?.addEventListener?.("devicechange", load);
    return () => {
      alive = false;
      navigator.mediaDevices?.removeEventListener?.("devicechange", load);
    };
  }, []);
  /* 网络断了要立刻反映——这一屏可能在这儿开着好几分钟才点开始。旧版只在首次渲染
     读了一次 navigator.onLine，之后断网一个字都不说。 */
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    addEventListener("online", on);
    addEventListener("offline", off);
    return () => {
      removeEventListener("online", on);
      removeEventListener("offline", off);
    };
  }, []);
  /* 见文件头 §不主动弹权限。Permissions 里 microphone 这一项 Safari 没有，
     query 会抛——抛了就当不知道，回到「点一下检查」那条路。 */
  useEffect(() => {
    let alive = true;
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicState("unsupported");
      return;
    }
    void navigator.permissions
      ?.query({ name: "microphone" as PermissionName })
      .then((st) => {
        if (!alive) return;
        if (st.state === "granted") setMicState("granted");
        else if (st.state === "denied") setMicState("denied");
      })
      .catch(() => {
        /* 查不到就查不到，不猜 */
      });
    return () => {
      alive = false;
    };
  }, []);

  /* 换收音方式：选「最干净」那一档就把声音转接工具自动选上，换回外放就取消掉。
     选系统声音时才升级要一次麦克风权限（要拿到设备名才认得出虚拟声卡）——
     此刻用户刚点了这个选项，弹授权框有来由。 */
  const pickSource = (v: ListenSource) => {
    setLiveSource(v);
    if (v === "system") {
      void listInputs(true).then((ds) => {
        setDevices(ds);
        const lb = ds.find((d) => d.loopback) ?? null;
        if (lb) {
          setLiveDevice(lb.id);
          toast(t("src_switched_sys", { name: lb.label }));
        } else {
          toast(t("src_no_loopback"));
        }
      });
    } else if (v === "speaker") {
      /* 换回外放时取消虚拟声卡，免得之后切回整屏共享时还显示一项不生效的设备。 */
      const cur = devices.find((d) => d.id === liveDevice);
      if (cur?.loopback) setLiveDevice("");
    }
  };
  /* 对话助手已经确认过收音方式时，进入实战助手后直接选中同一项。 */
  useEffect(() => {
    if (sourceSnapped.current || !wantSource) return;
    if (!(["speaker", "tab", "system"] as string[]).includes(wantSource)) return;
    sourceSnapped.current = true;
    /* 这里只恢复已确认的选择，不调用 pickSource：system 分支会主动探测输入设备并可能
       触发麦克风权限请求，页面刚打开时不应自行弹出权限对话框。 */
    setLiveSource(wantSource as ListenSource);
  }, [wantSource, setLiveSource]);
  /* 只有真出了问题才说话：没网、麦克风被拒、这个浏览器听不了。
     其余情况一个字都不出——不摆「一切正常」的清单。 */
  const problem = !online
    ? t("prob_offline")
    : micState === "denied"
      ? t("prob_mic_denied")
      : micState === "unsupported" || (!speechOk && engine !== "funasr")
        ? t("prob_browser")
        : "";

  /* 麦克风在这一屏只有一个用途：知道有没有被拒。原来还挂了一整套电平条和分析器，
     那是「先自检再上场」的思路；浮层上的波形本来就跟着真实音量跳，这里不必再来一遍。 */
  const stopMic = () => {
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
  };
  useEffect(() => stopMic, []);

  const testMic = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicState("unsupported");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      setMicState("granted");
      // 拿到权限后设备名才有，重新列一次，虚拟声卡才认得出来
      void listInputs(true).then(setDevices);
      stopMic();
    } catch {
      setMicState("denied");
    }
  };

  /* 见底才说话（口径同 Settings 的余额卡）：useCredits 在自带密钥或未登录时
     本来就是 null，这里不用再判计量。 */
  const credits = useCredits();
  const lowCredits =
    credits && credits.tier !== "unlimited" && credits.balance < LIVE_SESSION_EST
      ? { n: credits.balance, est: LIVE_SESSION_EST }
      : null;

  const ready: Ready = {
    listed,
    picked,
    oppId,
    readiness,
    readinessFor,
    readinessActions: {
      resume: () => nav("/app/studio"),
      jd: () => picked && nav(`/app/pipeline?edit=${encodeURIComponent(picked.id)}`),
      analysis: () => { if (picked) startParse(picked, t, setAiOpen); },
    },
    pickOpp: (id) => {
      snapped.current = true;
      setOppId(id);
    },
    round,
    setRound: setLiveRound,
    audio,
    pickSource,
    devices,
    liveDevice,
    setLiveDevice,
    loopback,
    canTranscribe,
    micState,
    testMic: () => void testMic(),
    problem,
    online,
    lowCredits,
    live,
    startLive: () => {
      if (!picked || !readiness?.canStart) return;
      /* 路由守卫已经要求登录；这里仍保留能力层校验，防止会话在页面停留期间失效后
         还能把「实时已开启」点亮，直到真正要转写才发现用不了。 */
      if (!getSession()) {
        toast(t("err_login_needed"), {
          tone: "error",
          action: { label: t("auth_login_cta"), onClick: () => nav("/login") },
        });
        return;
      }
      // 把这里选的机会交给浮层，提词才知道在面哪一家
      setLiveOppId(oppId);
      setLive("collapsed");
    },
    endLive: () => setLive("off"),
    openSecond: () => {
      const opened = window.open("/second-device", "_blank");
      toast(t(opened ? "second_device_hint" : "second_device_failed"), opened ? undefined : { tone: "error" });
    },
    // 带着选中的机会去模拟练习：MockSetup 认 location.state 里的 oppId
    rehearse: () => nav("/app/mock", { state: { oppId } }),
    addRole: () => nav("/app/pipeline", { state: { addOpen: true } }),
  };

  return <Legacy r={ready} />;
}

/* 键位可改（lib/keys.ts 的 DEFAULT_KEYS 只是默认值，设置里能改，app-context 从本机
   读回来）。所以这张表得按他此刻真正的键位画，不能印一份写死的默认值——上场前几分钟
   照着按不会有反应是最糟的一种错。浮层胶囊那边本来就是这么渲染的。
   透明度那一行是一对键（上调 / 下调），显示成「⌘⇧↑↓」这样合并的一条。 */
const HOTKEY_ROWS: { id: ActionId; pair?: ActionId; label: string }[] = [
  { id: "live_assist", label: "hk_assist" },
  { id: "live_hide", label: "hk_hide" },
  { id: "live_opacity_up", pair: "live_opacity_down", label: "hk_opacity" },
  { id: "live_second", label: "hk_second" },
];

/** 一行显示成什么。成对的那一行把两个键的差异部分并起来（⌘⇧↑↓）。 */
function hotkeyGlyph(keymap: Record<ActionId, string>, row: { id: ActionId; pair?: ActionId }): string {
  const a = chordTokens(keymap[row.id]);
  if (!row.pair) return a.join("");
  const b = chordTokens(keymap[row.pair]);
  /* 前缀相同（都是 ⌘⇧）就只把最后那一位并起来；他把两个键改成毫不相干的组合时
     退回「A / B」，不硬拼一个看不懂的东西。 */
  const sameHead = a.length === b.length && a.slice(0, -1).join("") === b.slice(0, -1).join("");
  return sameHead ? a.join("") + b[b.length - 1] : `${a.join("")} / ${b.join("")}`;
}

/** 开始 / 结束共用一个键：正在听就是「结束」，否则是「开始聆听」。
    离线时禁用：提词要联网，按下去也只是当场失败。麦克风被拒不拦——共享标签页
    那一路不走麦克风，拦了反而误伤。 */
function GoButton({ r, full }: { r: Ready; full?: boolean }) {
  const { t } = useLang();
  if (r.live !== "off")
    return (
      <Button variant="secondary" size="lg" full={full} icon={<Radio size={17} />} onClick={r.endLive}>
        {t("end_live")}
      </Button>
    );
  return (
    <Button
      variant="primary"
      size="lg"
      full={full}
      icon={<Radio size={17} />}
      onClick={r.startLive}
      disabled={!r.readiness?.canStart || !r.online}
    >
      {t("start_listening")}
    </Button>
  );
}

/* ============================================================================
   /app/live 的渲染。改版的三个方向都被否决了（比这一版更差），原型已删，这一版留下。
   这一轮修掉的：顶部「候场中」横幅（与底栏「已就位」同义重复）撤了，状态只归底栏，
   静默探测没过时降为琥珀色「还没就绪」；选中态挪到行首圆点，行尾不再吊对勾；离线
   时「开始聆听」禁用；余额不够一场时底栏见底才说话；加了一句去彩排的引导，把浮层
   的第一次使用从真实面试挪进彩排。
   已知毛病，将来要修的话从这里接：进来要读一张机会列表才知道选中的是谁；快捷键
   参考表占着右栏最好的位置，且印的是写死的默认键位，改过键位的人看到的是错的。
   ========================================================================== */
function Legacy({ r }: { r: Ready }) {
  const { t } = useLang();
  const { keymap } = useApp();
  const HOTKEYS = HOTKEY_ROWS.map((h) => ({ k: hotkeyGlyph(keymap, h), label: t(h.label) }));
  return (
    <div className="page live-setup live-onair">
      <div className="ls-wrap">
        {/* 这里原来有一条「候场中」横幅——和底栏「已就位」是同一件事的两种说法，
            撤了。状态归底栏，隐私句并进右栏「只在你的屏幕上」面板。 */}
        <div className="ls-grid">
          <div className="ls-main">
            <section className="ls-block">
              <h2 className="mw-h">{t("which_interview")}</h2>
              {!r.listed.length ? (
                <div className="ls-opps-empty">
                  <p className="ls-opps-none">{t("ls_no_opp")}</p>
                  <Button variant="secondary" size="sm" onClick={r.addRole}>
                    {t("add_role")}
                  </Button>
                </div>
              ) : (
                <InterviewOpportunityPicker
                  opportunities={r.listed}
                  value={r.oppId}
                  onChange={r.pickOpp}
                  ariaLabel={t("which_interview")}
                  readiness={r.readinessFor}
                />
              )}
              {r.readiness && <OpportunityReadinessPanel readiness={r.readiness} actions={r.readinessActions} />}
            </section>

            {r.problem && (
              <div className="ls-problem">
                <span className="ls-problem-ico"><MicOff size={16} /></span>
                <span className="grow">{r.problem}</span>
                {r.micState === "denied" && (
                  <button className="pf-btn" onClick={r.testMic}>
                    {t("retry")}
                  </button>
                )}
              </div>
            )}

            <section className="ls-block">
              <h2 className="mw-h">{t("how_hear_h")}</h2>
              <div className="ls-audio">
                <button
                  type="button"
                  className={`ls-audio-opt ${r.audio === "speaker" ? "is-on" : ""}`}
                  aria-pressed={r.audio === "speaker"}
                  onClick={() => r.pickSource("speaker")}
                >
                  <span className="ls-audio-ico"><Volume2 size={16} /></span>
                  <span className="ls-audio-copy">
                    <span className="ls-audio-t">{t("case_speaker")}</span>
                    <span className="ls-audio-m">{t("case_speaker_m")}</span>
                  </span>
                  <span className="ls-audio-pick" aria-hidden="true">
                    {r.audio === "speaker" && <Check size={12} strokeWidth={3} />}
                  </span>
                </button>
                <button
                  type="button"
                  className={`ls-audio-opt ${r.audio === "tab" ? "is-on" : ""}`}
                  aria-pressed={r.audio === "tab"}
                  onClick={() => r.pickSource("tab")}
                >
                  <span className="ls-audio-ico"><Globe size={16} /></span>
                  <span className="ls-audio-copy">
                    <span className="ls-audio-t">{t("case_tab")}</span>
                    <span className="ls-audio-m">{t("case_tab_m")}</span>
                  </span>
                  <span className="ls-audio-pick" aria-hidden="true">
                    {r.audio === "tab" && <Check size={12} strokeWidth={3} />}
                  </span>
                </button>
                <button
                  type="button"
                  className={`ls-audio-opt ${r.audio === "system" ? "is-on" : ""}`}
                  aria-pressed={r.audio === "system"}
                  onClick={() => r.pickSource("system")}
                >
                  <span className="ls-audio-ico"><Headphones size={16} /></span>
                  <span className="ls-audio-copy">
                    <span className="ls-audio-t">{t("case_system")}</span>
                    <span className="ls-audio-m">{t("case_system_m")}</span>
                  </span>
                  <span className="ls-audio-pick" aria-hidden="true">
                    {r.audio === "system" && <Check size={12} strokeWidth={3} />}
                  </span>
                </button>
              </div>
              {r.audio === "speaker" && (
                <p className="ls-srchint">{t("case_speaker_how")}</p>
              )}
              {r.audio === "tab" && (
                <p className={`ls-srchint ${r.canTranscribe ? "" : "is-warn"}`}>
                  {/* 正式产品的转写由服务端提供，缺的是登录；内部本机开发可用 FunASR。 */}
                  {r.canTranscribe ? t("case_tab_how") : t("tab_needs_login")}
                </p>
              )}
              {r.audio === "system" && (
                <>
                  <p className={`ls-srchint ${r.loopback || r.canTranscribe ? "" : "is-warn"}`}>
                    {r.loopback
                      ? t("loopback_ok", { name: r.loopback.label })
                      : r.canTranscribe
                        ? t("system_share_how")
                        : t("tab_needs_login")}
                  </p>
                  <div className="ls-devrow">
                    <span className="ls-devrow-l faint">{t("input_device")}</span>
                    <Select
                      value={r.liveDevice}
                      onChange={r.setLiveDevice}
                      ariaLabel={t("input_device")}
                      align="end"
                      options={[
                        { value: "", label: t("device_default") },
                        ...r.devices.map((d) => ({ value: d.id, label: d.label })),
                      ]}
                    />
                  </div>
                </>
              )}
            </section>

            <section className="ls-block">
              <h2 className="mw-h">{t("round_style")}</h2>
              <div className="ls-round-options">
                <Segmented ariaLabel={t("round_style")}
                  size="sm"
                  value={r.round}
                  onChange={r.setRound}
                  options={[
                    { value: "recruiter", label: t("round_recruiter") },
                    { value: "r1", label: "R1" },
                    { value: "r2", label: "R2" },
                    { value: "panel", label: t("round_panel") },
                  ]}
                />
              </div>
            </section>

            {/* 浮层的第一次使用不该发生在真实面试里。一句安静的引导，通向模拟练习。 */}
            <p className="ls-rehearse">
              <span className="faint">{t("live_rehearse")}</span>
              <button className="pf-btn" onClick={r.rehearse}>
                {t("live_rehearse_go")}
              </button>
            </p>
          </div>

          <aside className="ls-side">
            <div className="ls-safety lo-private">
              <div className="ls-safety-h">
                <ShieldCheck size={16} /> {t("lo_private_h")}
              </div>
              <p>{t("lo_private_body")}</p>
              <WebpImage
                className="ls-second-art"
                webp="/art/v2-second-device-guide.webp"
                fallback="/art/v2-second-device-guide.png"
                alt=""
                aria-hidden="true"
                draggable={false}
              />
              {/* 不摆二维码，也不写「扫码连接」：第二块屏的同步只走 BroadcastChannel
                  （live/session-store.ts），那是同一浏览器标签页之间的通道，手机扫进来
                  只会永远停在「等待连接」。这颗按钮真正做的是在另一个标签页打开提词屏。 */}
              <button className="ls-second" onClick={r.openSecond}>
                <MonitorSmartphone size={18} />
                <div className="grow">
                  <div className="ls-second-t">{t("use_phone")}</div>
                  <div className="ls-second-m faint">{t("scan_second")}</div>
                </div>
                <ArrowUpRight size={16} className="faint" />
              </button>
            </div>

            <div className="ls-hotkeys">
              <div className="rr-h eyebrow">
                <CommandIcon size={12} style={{ marginRight: 6, verticalAlign: -2 }} />
                {t("hotkeys")}
              </div>
              <ul>
                {HOTKEYS.map((h) => (
                  <li key={h.k}>
                    <Kbd>{h.k}</Kbd>
                    <span>{h.label}</span>
                  </li>
                ))}
              </ul>
            </div>
          </aside>
        </div>

        <div className="ls-launch lo-launch">
          <div className="ls-launch-status">
            {/* 唯一的状态出口。绿色的「已就位」要配得上这个词：静默探测（网络、
                麦克风权限、浏览器能力）有一条没过，就降为琥珀色「还没就绪」——
                问题本身在主栏的问题条里给动作，这里不重复病情。 */}
            {r.live !== "off" ? (
              <span className="lo-armed is-listening">
                <span className="lo-armed-dot" aria-hidden /> {t("live_on_word")}
              </span>
            ) : r.problem || !r.readiness?.canStart ? (
              <span className="lo-armed is-wait">
                <span className="lo-armed-dot" aria-hidden /> {t("live_not_ready")}
              </span>
            ) : (
              <span className="lo-armed">
                <span className="lo-armed-dot" aria-hidden /> {t("lo_armed")}
              </span>
            )}
            {r.lowCredits ? (
              <span className="ls-launch-warn">
                {t("live_low_credits", { n: String(r.lowCredits.n), est: String(r.lowCredits.est) })}
              </span>
            ) : (
              <span className="faint">
                {r.picked &&
                  (r.picked.jd
                    ? t("grounded_in_jd", { company: r.picked.company })
                    : t("grounded_thin", { company: r.picked.company }))}
              </span>
            )}
          </div>
          <GoButton r={r} />
        </div>
      </div>
    </div>
  );
}
