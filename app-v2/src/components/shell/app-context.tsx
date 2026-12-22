import { writeAccountCache } from "../../lib/local-owner";
import { allowsAssistantPanel } from "../../lib/assistant-route";
import React, { createContext, useContext, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import type { ListenSource } from "../../live/listen";
import { isPausePreset, type PausePreset, type TriggerMode } from "../../live/turn-control";
import { Check, Info, AlertTriangle, X } from "lucide-react";
import type { JobSpec } from "../../data/types";
import { DEFAULT_KEYS, eventMatches, type ActionId } from "../../lib/keys";
import { startRun, type RunPlacement } from "../../lib/runs";
import { onAccountPrefsChange, touchAccountPrefs } from "../../lib/account-prefs";
import { bindJobStarter } from "../../lib/job-starter";
import { beginHostedUserOperation, completeHostedUserOperation, createHostedOperation } from "../../lib/api";
import { secureRandomUuid } from "../../lib/secure-id";

export type LiveState = "off" | "collapsed" | "answer" | "cockpit";

/* Resizable-shell geometry. Widths are user-draggable within these bounds and
   persisted; the rail snaps to its icon-only state if pulled below railCollapseAt
   (Notion/VS Code behaviour). rightMax is additionally capped at 42vw at drag
   time so a narrow "wide" screen never loses its content column. */
export const LAYOUT = {
  railMin: 208,
  railMax: 336,
  railCompact: 56, // --rail-w-compact
  railDefault: 232,
  railCollapseAt: 176,
  rightMin: 300,
  rightMaxPx: 560,
  rightDefault: 336,
  /* 助手栏：默认 450 是照 Cloudflare 的 Ask AI 量出来的一档（他们在 1384 宽的窗口里
     就是 450，占三分之一弱）。上下限留得比屏幕栏宽一点，长答案时能拉开。 */
  aiMin: 380,
  aiMaxPx: 640,
  aiDefault: 450,
  // A dragged panel can't crush the work area below this (VS Code/Linear rule):
  // both rails cap their drag so content width never drops under it. Chosen so
  // the content-box (≈ this − .page padding) stays above the toolbar/table reflow
  // points, i.e. everything degrades to a clean stacked/card state, never clips.
  contentMin: 560,
} as const;

/**
 * Adaptive shell breakpoints.
 *
 * Phones expose the same task-domain hierarchy in a full-height navigation
 * drawer. From 701px upward, navigation returns to the left edge as a compact
 * rail; the user-controlled expanded rail remains a desktop affordance from
 * 861px.
 */
export const PHONE_MAX = 700;
export const PHONE_RAIL_MIN = PHONE_MAX + 1;
/* Modern phones exceed 700 CSS px in landscape. Width alone therefore turns an
   iPhone Pro/Max sideways into a tablet with a desktop rail. Keep narrow screens
   as phones, and also recognise short coarse-pointer landscape viewports up to
   940px; portrait tablets remain tablets. */
export const PHONE_QUERY = `(max-width: ${PHONE_MAX}px), (pointer: coarse) and (max-width: 940px) and (max-height: 500px)`;

export function isPhoneViewport(): boolean {
  return typeof window !== "undefined" && window.matchMedia(PHONE_QUERY).matches;
}
export const DESKTOP_RAIL_MIN = 861;

function initW(key: string, def: number, min: number, max: number): number {
  const v = parseInt(localStorage.getItem(key) ?? "", 10);
  return Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : def;
}

type ToastTone = "default" | "success" | "error";
interface ToastItem {
  id: number;
  msg: string;
  tone: ToastTone;
  action?: { label: string; onClick: () => void };
}
interface ToastOpts {
  tone?: ToastTone;
  action?: { label: string; onClick: () => void };
  duration?: number;
}

export interface Prefs {
  theme: "system" | "light" | "dark";
  /** 纸面色温。2026.08.06 用户签认效果稿后改回：冷调中性底为全站默认（Linear/ChatGPT
      一路的近白底 + 纯白表面），暖纸米白保留为设置里的选项。 */
  paper: "cool" | "warm";
  showTrace: boolean;
  stream: boolean;
  /** which DiceBear style role portraits use (设置 → 外观) */
  avatarStyle: string;
  /**
   * 用户自己的头像：空值与旧 `initials` 由 meAvatarStyle 解析为当前默认风格。
   * 主动选择时保存 AVATAR_STYLES 里的风格 id；上传图片保存为 `photo`。
   */
  meAvatar: string;
  /** 自己上传的那张头像（data URI）。meAvatar 为 "photo" 时用它 */
  mePhoto: string;
  /** 生成式头像的种子。空 = 用名字；点「换一个」会写一个随机值进来 */
  meSeed: string;
  /** 偏好结构版本。见 loadPrefs 的一次性迁移 */
  v?: number;
}
const PREFS_V = 2;
const DEFAULT_PREFS: Prefs = {
  theme: "system",
  paper: "cool",
  showTrace: true,
  stream: true,
  avatarStyle: "pixelArt",
  meAvatar: "",
  mePhoto: "",
  meSeed: "",
  v: PREFS_V,
};
/**
 * 不经 React 读一项偏好。给 lib 层用（lib/agent.ts 要知道该不该逐字上屏），
 * 它进不了 Provider，而存储键只能有一处定义——两处各写一份，改了一处另一处
 * 就开始骗人。
 */
export function readPref<K extends keyof Prefs>(key: K): Prefs[K] {
  return loadPrefs()[key];
}

function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem("gr_prefs");
    if (!raw) return DEFAULT_PREFS;
    const stored = JSON.parse(raw) as Partial<Prefs>;
    /* v1 → v2 一次性迁移：旧默认是暖纸，老会话的存档里普遍带着 paper:"warm"，
       只改默认值他们永远切不过来。签认的新默认是冷调，所以迁移时统一置成 cool；
       之后在设置里改回暖纸的，会带着 v:2 存档，不再被动。 */
    if ((stored.v ?? 1) < PREFS_V) {
      const migrated = { ...DEFAULT_PREFS, ...stored, paper: "cool" as const, v: PREFS_V };
      writeAccountCache("gr_prefs", JSON.stringify(migrated));
      return migrated;
    }
    return { ...DEFAULT_PREFS, ...stored };
  } catch {
    return DEFAULT_PREFS;
  }
}

/* ============================================================================
   主题落地：只有这一处定义
   ----------------------------------------------------------------------------
   2026.08.12 之前，给 <html> 挂 data-theme 的代码只在下面 AppProvider 的一条
   effect 里，而这个 Provider 只包着应用壳。落地页、登录、注册、定价、入职引导
   五屏都在壳外面，于是它们拿到的 data-theme 永远是 null：偏好设成深色不认，系统
   深色也不认。更难看的是 index.html 里那两条 theme-color 是跟着系统深浅走的，
   系统深色下浏览器地址栏是深的、页面是亮的。

   现在分三处，各自只做一件事：

   1. index.html 的开机脚本：首屏画之前就把 data-theme 定下来（在这个模块加载之前
      就跑完，所以没有先亮一下再变深的闪跳）。它和这里的 resolveTheme 是同一套判断，
      改了必须两边一起改——那六行没法共用，因为它必须先于任何打包代码执行。
   2. applyTheme：data-theme 和 theme-color 一起写。地址栏颜色也归它管，
      不再让浏览器自己按系统深浅去猜。
   3. usePinnedTheme：给长相固定的那几屏（落地页、定价页）用。它们不是「忘了跟主题」，
      是 styles/landing.css 里 .lp 自带一套米白纸底的品牌配色，跟母站走，本来就
      只有一种长相；不写死的话页面停在纸白、里面嵌的产品演示窗口却翻成深色。
   ============================================================================ */

/** 偏好里的 theme 加上系统偏好，算出真正要用哪一套。 */
export function resolveTheme(theme: Prefs["theme"]): "light" | "dark" {
  if (theme === "dark") return "dark";
  if (theme === "light") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/** 这两个色值必须和 tokens.css 里 --bg 的两档对得上，否则地址栏和页面差一号色。 */
const THEME_COLOR = { light: "#f6f7f6", dark: "#0c0f0e" } as const;

export function applyTheme(mode: "light" | "dark") {
  document.documentElement.setAttribute("data-theme", mode);
  /* 开机脚本已经建好这个标签（并把 index.html 里那两条按系统走的删掉了）。
     没有就补一个：这条路只在开机脚本被别的构建方式漏掉时才走到。 */
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "theme-color";
    document.head.appendChild(meta);
  }
  meta.content = THEME_COLOR[mode];
}

/**
 * 这一屏的长相是定死的，不跟偏好走。离开时交还给偏好。
 *
 * 只给壳外那几屏用。壳内不需要——AppProvider 自己就在按偏好刷。
 */
export function usePinnedTheme(mode: "light" | "dark") {
  useEffect(() => {
    applyTheme(mode);
    return () => applyTheme(resolveTheme(loadPrefs().theme));
  }, [mode]);
}

interface AppCtx {
  live: LiveState;
  setLive: (s: LiveState) => void;
  /** 正在面的那条机会。实时助手的提词上下文取它——不能让浮层自己猜，
      设置屏上用户明明选过一条。 */
  liveOppId: string | null;
  setLiveOppId: (id: string | null) => void;
  /** 听哪一路：外放 / 系统音频 / 共享标签页。设置屏上选的，浮层照着听 */
  liveSource: ListenSource;
  setLiveSource: (s: ListenSource) => void;
  /** 选定的输入设备（虚拟声卡就是在这儿选中的） */
  liveDevice: string;
  setLiveDevice: (id: string) => void;
  /** 手动、口令或静音自动触发；外放时 auto 会安全降级为口令。 */
  liveMode: TriggerMode;
  setLiveMode: (m: TriggerMode) => void;
  /** 隔离音源的自动静音阈值，可在面试中随时调。 */
  livePause: PausePreset;
  setLivePause: (ms: PausePreset) => void;
  /** 这一轮是哪种面试（初筛 / R1 / R2 / 多对一）。随提词请求一起交给模型 */
  liveRound: string;
  setLiveRound: (s: string) => void;
  cmdOpen: boolean;
  setCmdOpen: (b: boolean) => void;
  /* Ask-AI panel (⌘J). State lives here, not in AskDock, so the command
     palette can open it too — the panel is the only floating entry left. */
  askOpen: boolean;
  /* 助手栏：跟着页面的一栏，不是一个要去的页面。见 AiPanel.tsx */
  aiOpen: boolean;
  setAiOpen: (v: boolean | ((p: boolean) => boolean)) => void;
  aiW: number;
  setAiW: (n: number) => void;
  setAskOpen: React.Dispatch<React.SetStateAction<boolean>>;
  /* Text handed to whichever composer is on screen — the ⌘K fallback row
     ("问 Greenroom：…") used to just close the palette and drop the query.
     Whoever consumes a seed clears it, so it never re-applies. */
  askSeed: string;
  setAskSeed: (s: string) => void;
  rightRail: React.ReactNode | null;
  setRightRail: (n: React.ReactNode | null) => void;
  railExpanded: boolean;
  setRailExpanded: (b: boolean) => void;
  // draggable column widths (px), clamped + persisted (see LAYOUT)
  railW: number;
  setRailW: (n: number) => void;
  rightW: number;
  setRightW: (n: number) => void;
  // right rail (AI panel): collapsed on wide screens, drawer on narrow ones
  rrCollapsed: boolean;
  setRrCollapsed: (b: boolean) => void;
  rrDrawer: boolean;
  setRrDrawer: (b: boolean) => void;
  // feedback: toasts (state lives in ToastCtx so toast updates never re-render useApp() consumers)
  toast: (msg: string, opts?: ToastOpts) => void;
  dismissToast: (id: number) => void;
  // 一次性交出去的真任务。工具触发时 placement 把步骤挂回当前助手回复。
  startJob: (spec: JobSpec, placement?: RunPlacement) => string;
  /* 代填那一屏。挂在外壳上而不是作战室里，因为发起它的不止一处：作战室那颗按钮、
     活动条上的「查看」、以及对话里的 apply_to_job——从对话发起时作战室可能根本
     没打开，那一屏总得有个地方能挂。null 表示没开。 */
  applyOppId: string | null;
  openApply: (oppId: string) => void;
  closeApply: () => void;
  // settings modal
  settingsOpen: boolean;
  settingsSection: string;
  openSettings: (section?: string) => void;
  setSettingsOpen: (b: boolean) => void;
  setSettingsSection: (s: string) => void;
  /* 导入简历。和设置一样是全局浮层，哪一屏要简历就在那一屏就地打开，不把人赶去材料
     工作室再让他自己走回来——那条路会丢掉他手上正在做的事（搜到的岗位、填了一半的
     经历）。简历本身仍然只有一份（store 里的 resumeText），这里打开的是同一个入口。 */
  resumeOpen: boolean;
  resumeCreate: boolean;
  openResume: () => void;
  openResumeCreate: () => void;
  setResumeOpen: (b: boolean) => void;
  // persisted preferences
  prefs: Prefs;
  setPref: <K extends keyof Prefs>(key: K, value: Prefs[K]) => void;
  // customizable shortcuts
  keymap: Record<string, string>;
  setBinding: (id: ActionId, chord: string) => void;
  resetKeys: () => void;
}

function loadKeys(): Record<string, string> {
  try {
    const raw = localStorage.getItem("gr_keys");
    if (!raw) return { ...DEFAULT_KEYS };
    const saved = JSON.parse(raw) as Record<string, string>;
    /* 旧默认值把编辑器的 ⌘B 抢成侧栏开关。它不是可保留的个人偏好，读档时一次迁移
       到新的 ⌘\\；即便用户以后主动改回，下面的 editable guard 仍不会干扰输入。 */
    if (saved.sidebar === "mod+b") {
      saved.sidebar = DEFAULT_KEYS.sidebar;
      writeAccountCache("gr_keys", JSON.stringify(saved));
    }
    return { ...DEFAULT_KEYS, ...saved };
  } catch {
    return { ...DEFAULT_KEYS };
  }
}

const Ctx = createContext<AppCtx | null>(null);
const ToastCtx = createContext<ToastItem[]>([]);

export function AppProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    let stop: (() => void) | undefined;
    let disposed = false;
    void import("../../lib/agent").then(({ installPendingCancellationRecovery }) => {
      if (disposed) return;
      stop = installPendingCancellationRecovery();
    });
    return () => {
      disposed = true;
      stop?.();
    };
  }, []);
  const nav = useNavigate();
  const { pathname } = useLocation();
  const [live, setLive] = useState<LiveState>("off");
  const [liveOppId, setLiveOppId] = useState<string | null>(null);
  const [liveSource, setLiveSource] = useState<ListenSource>("speaker");
  const [liveRound, setLiveRound] = useState("r2");
  /* 设备和触发方式记在本机：换一次会议不用重新选 */
  const [liveDevice, setLiveDevice] = useState(() => {
    try {
      return localStorage.getItem("gr_lv_device") ?? "";
    } catch {
      return "";
    }
  });
  const [liveMode, setLiveMode] = useState<TriggerMode>(() => {
    try {
      const saved = localStorage.getItem("gr_lv_mode");
      return saved === "manual" || saved === "phrase" || saved === "auto" ? saved : "phrase";
    } catch {
      return "phrase";
    }
  });
  const [livePause, setLivePause] = useState<PausePreset>(() => {
    try {
      const saved = Number(localStorage.getItem("gr_lv_pause"));
      return isPausePreset(saved) ? saved : 1600;
    } catch {
      return 1600;
    }
  });
  const [cmdOpen, setCmdOpen] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(() => localStorage.getItem("gr_ai") === "1");
  const [askSeed, setAskSeed] = useState("");
  const [rightRail, setRightRail] = useState<React.ReactNode | null>(null);
  const [railExpanded, setRailExpanded] = useState(() => localStorage.getItem("gr_rail") !== "0");
  const [rrCollapsed, setRrCollapsed] = useState(() => localStorage.getItem("gr_rr") === "0");
  const [rrDrawer, setRrDrawer] = useState(false);
  const [railW, setRailWState] = useState(() => initW("gr_railw", LAYOUT.railDefault, LAYOUT.railMin, LAYOUT.railMax));
  const [rightW, setRightWState] = useState(() => initW("gr_rightw", LAYOUT.rightDefault, LAYOUT.rightMin, LAYOUT.rightMaxPx));
  const [aiW, setAiWState] = useState(() => initW("gr_aiw", LAYOUT.aiDefault, LAYOUT.aiMin, LAYOUT.aiMaxPx));
  const setRailW = useCallback((n: number) => {
    const c = Math.max(LAYOUT.railMin, Math.min(LAYOUT.railMax, Math.round(n)));
    setRailWState(c);
    try { localStorage.setItem("gr_railw", String(c)); } catch { /* ignore */ }
  }, []);
  const setRightW = useCallback((n: number) => {
    const c = Math.max(LAYOUT.rightMin, Math.min(LAYOUT.rightMaxPx, Math.round(n)));
    setRightWState(c);
    try { localStorage.setItem("gr_rightw", String(c)); } catch { /* ignore */ }
  }, []);
  const setAiW = useCallback((n: number) => {
    const c = Math.max(LAYOUT.aiMin, Math.min(LAYOUT.aiMaxPx, Math.round(n)));
    setAiWState(c);
    try { localStorage.setItem("gr_aiw", String(c)); } catch { /* ignore */ }
  }, []);


  useEffect(() => {
    localStorage.setItem("gr_rail", railExpanded ? "1" : "0");
  }, [railExpanded]);
  useEffect(() => {
    localStorage.setItem("gr_rr", rrCollapsed ? "0" : "1");
  }, [rrCollapsed]);
  useEffect(() => {
    try { localStorage.setItem("gr_ai", aiOpen ? "1" : "0"); } catch { /* ignore */ }
  }, [aiOpen]);
  // close the drawer on route change is handled by screens remounting the rail;
  // also close it whenever the page grows wide enough for the persistent column.

  /* ---- toasts ---- */
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastId = useRef(0);
  const dismissToast = useCallback((id: number) => {
    setToasts((ts) => ts.filter((x) => x.id !== id));
  }, []);
  const toast = useCallback((msg: string, opts: ToastOpts = {}) => {
    const id = ++toastId.current;
    // research: 4s default; actionable toasts linger (~6s) so the Undo/View is reachable
    const dur = opts.duration ?? (opts.action ? 6000 : 4000);
    setToasts((ts) => [...ts, { id, msg, tone: opts.tone ?? "default", action: opts.action }].slice(-3));
    window.setTimeout(() => dismissToast(id), dur);
  }, [dismissToast]);

  /* ---- 一次性交出去的真任务 ----------------------------------------------
     运行生命周期只有 lib/runs.ts 一份。旧实现还在这里维护 AgentRun[]，同时又把同一
     JobSpec 镜像到 runs.ts：结果是顶部卡、第二条助手消息、原回复步骤三份。现在
     AppProvider 只负责把旧的 JobSpec 适配到统一运行时，不再持有第二份状态。 */
  const startJob = useCallback((spec: JobSpec, placement?: RunPlacement) => {
    /* 招聘导入本身就是这条机会的首次解析，和作战室的“重新解析”共用稳定键。
       用户在后台分析没结束时点进机会再按一次，只会拿到同一运行。 */
    const key = spec.oppId
      ? `parse:${spec.oppId}`
      : `job:${secureRandomUuid()}`;
    let target = spec.target;
    let targetSub = spec.targetSub;
    let streamed = "";
    const run = startRun({
      key,
      kind: "mail",
      title: [spec.title, target, targetSub].filter(Boolean).join(" — "),
      oppId: spec.oppId,
      steps: spec.steps,
      placement,
      operationId: spec.operation?.userOperationId,
      operationKind: spec.workflowKind || "job",
      parentSignal: spec.parentSignal,
      onAbort: spec.onAbort,
      job: async (rctl) => {
        /* 首次真正开跑才创建界面动作身份；响应丢失或失败重试复用它，服务端已确认
           canceled 后的再次点击才由 runs.ts 建立新动作。Agent 工具传入的身份原样
           保留，让工具、JD 子步骤和父回复共用一个计费边界。 */
        const operation = spec.operation ?? createHostedOperation(`job:${key}`, {
          operationId: rctl.operationId,
          userOperationId: rctl.operationId,
        });
        if (!spec.operation) await beginHostedUserOperation(operation, spec.workflowKind || "job", undefined, rctl.signal);
        const out = (await spec.job({
          signal: rctl.signal,
          operation,
          step: rctl.step,
          append: (text) => {
            streamed += text;
            rctl.append(text);
          },
          set: (update) => {
            if (typeof update.target === "string") target = update.target;
            if (typeof update.targetSub === "string") targetSub = update.targetSub;
            rctl.retitle([spec.title, target, targetSub].filter(Boolean).join(" — "));
          },
          commit: rctl.commit,
        })) ?? {};
        if (!spec.operation) await completeHostedUserOperation(operation, rctl.signal);
        const oppId = out.oppId ?? spec.oppId;
        if (oppId) {
          rctl.link({ kind: "opp", id: oppId, label: target || targetSub || spec.title, sub: target ? targetSub : undefined });
        }
        return out.result?.trim() || streamed.trim() || undefined;
      },
    });
    return run.key;
  }, []);
  /* 对话里的“把这个岗位建进来”和管线按钮复用同一执行器；placement 决定是否挂回
     当前回复，但状态、取消、去重、失败与重试始终只有 runs.ts 一份。 */
  useEffect(() => bindJobStarter(startJob), [startJob]);

  /* ---- 代填那一屏 ---- */
  const [applyOppId, setApplyOppId] = useState<string | null>(null);
  const openApply = useCallback((oppId: string) => setApplyOppId(oppId), []);
  const closeApply = useCallback(() => setApplyOppId(null), []);

  /* ---- settings modal + persisted preferences ---- */
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState("account");
  const openSettings = useCallback((section?: string) => {
    /* 手机设置是页面式层级导航，系统返回键和浏览器返回都应当可用；桌面则保留
       不打断当前任务的双栏浮层。没有指定分区时，手机先到设置首页，桌面先到账号。 */
    if (isPhoneViewport()) {
      nav(section ? `/app/settings/${section}` : "/app/settings");
      return;
    }
    setSettingsSection(section ?? "account");
    setSettingsOpen(true);
  }, [nav]);
  const [resumeOpen, setResumeOpenState] = useState(false);
  const [resumeCreate, setResumeCreate] = useState(false);
  const setResumeOpen = useCallback((open: boolean) => {
    setResumeOpenState(open);
    if (!open) {
      setResumeCreate(false);
    }
  }, []);
  const openResume = useCallback(() => {
    setResumeCreate(false);
    setResumeOpenState(true);
  }, []);
  /* “更新当前简历”和“导入为一份新简历”不能共用同一段初始状态。后者直到用户
     确认保存才真正创建主档，取消导入不会留下空的“简历 2”，也不会把上一份正文
     预填进来诱导误覆盖。创建动作由发起页面提供，导入浮层只负责读取与复核文件。 */
  const openResumeCreate = useCallback(() => {
    setResumeCreate(true);
    setResumeOpenState(true);
  }, []);
  const [prefs, setPrefsState] = useState<Prefs>(loadPrefs);
  const setPref = useCallback(<K extends keyof Prefs>(key: K, value: Prefs[K]) => {
    setPrefsState((p) => {
      const next = { ...p, [key]: value };
      try {
        writeAccountCache("gr_prefs", JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
    /* 这一包要跟着账号走（见 lib/account-prefs.ts）。叫一声让自动同步早点开工——
       他刚换的头像不该等到五分钟后那次定时拉取才上去。 */
    touchAccountPrefs();
  }, []);

  /* 另一台设备上改过外观或头像：同步层把 gr_prefs 整包换掉之后叫这一声，
     这里重新读一遍。没有这条订阅，拉下来的偏好要等下次刷新才生效——人会以为
     没同步成功。比对再落，免得 setState 和广播互相触发。 */
  useEffect(
    () =>
      onAccountPrefsChange(() => {
        const next = loadPrefs();
        setPrefsState((p) => (JSON.stringify(p) === JSON.stringify(next) ? p : next));
      }),
    []
  );

  /* ---- customizable shortcuts ---- */
  const [keymap, setKeymap] = useState<Record<string, string>>(loadKeys);
  const persistKeys = (m: Record<string, string>) => {
    try {
      writeAccountCache("gr_keys", JSON.stringify(m));
    } catch {
      /* ignore */
    }
  };
  const setBinding = useCallback((id: ActionId, chord: string) => {
    setKeymap((m) => {
      const next = { ...m, [id]: chord };
      persistKeys(next);
      return next;
    });
  }, []);
  const resetKeys = useCallback(() => {
    const next = { ...DEFAULT_KEYS };
    persistKeys(next);
    setKeymap(next);
  }, []);

  /* apply the theme preference to <html data-theme>; "system" follows the OS.
     判断和地址栏颜色都在上面的 resolveTheme / applyTheme 里——落地页那几屏也用同一套。 */
  useEffect(() => {
    const apply = () => applyTheme(resolveTheme(prefs.theme));
    apply();
    if (prefs.theme === "system") {
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      mq.addEventListener("change", apply);
      return () => mq.removeEventListener("change", apply);
    }
  }, [prefs.theme]);

  /* 纸面色温效果稿：挂 <html data-paper>。深色主题下纸面令牌整套被覆盖，
     这个属性没有作用，但保持挂着，切回浅色立即生效。 */
  useEffect(() => {
    document.documentElement.setAttribute("data-paper", prefs.paper);
  }, [prefs.paper]);

  // Global shortcuts, driven by the (customizable) keymap. Live hotkeys live in
  // LiveOverlay, the ask chord in AskDock — both read the same keymap.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]')) return;
      if (eventMatches(e, keymap.palette)) {
        e.preventDefault();
        setCmdOpen((v) => !v);
      } else if (eventMatches(e, keymap.sidebar)) {
        e.preventDefault();
        setRailExpanded((v) => !v);
      } else if (eventMatches(e, keymap.ask)) {
        /* ⌘J 原来开的是一个悬浮的快问框，它只能把话转交给指挥台、自己接不住回答。
           现在开的是右边那条助手栏，问和答都在同一处。 */
        e.preventDefault();
        if (allowsAssistantPanel(pathname)) setAiOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [keymap, pathname]);

  const updateLiveDevice = useCallback((id: string) => {
    setLiveDevice(id);
    try {
      localStorage.setItem("gr_lv_device", id);
    } catch {
      /* private mode */
    }
  }, []);
  const updateLiveMode = useCallback((m: TriggerMode) => {
    setLiveMode(m);
    try {
      writeAccountCache("gr_lv_mode", m);
    } catch {
      /* private mode */
    }
  }, []);
  const updateLivePause = useCallback((ms: PausePreset) => {
    setLivePause(ms);
    try {
      localStorage.setItem("gr_lv_pause", String(ms));
    } catch {
      /* private mode */
    }
  }, []);

  const ctxValue = useMemo<AppCtx>(
    () => ({
      live,
      setLive,
      liveOppId,
      setLiveOppId,
      liveSource,
      setLiveSource,
      liveDevice,
      setLiveDevice: updateLiveDevice,
      liveMode,
      setLiveMode: updateLiveMode,
      livePause,
      setLivePause: updateLivePause,
      liveRound,
      setLiveRound,
      cmdOpen,
      setCmdOpen,
      askOpen,
      aiOpen,
      setAiOpen,
      aiW,
      setAiW,
      setAskOpen,
      askSeed,
      setAskSeed,
      rightRail,
      setRightRail,
      railExpanded,
      setRailExpanded,
      railW,
      setRailW,
      rightW,
      setRightW,
      rrCollapsed,
      setRrCollapsed,
      rrDrawer,
      setRrDrawer,
      toast,
      dismissToast,
      startJob,
      applyOppId,
      openApply,
      closeApply,
      settingsOpen,
      settingsSection,
      openSettings,
      setSettingsOpen,
      setSettingsSection,
      resumeOpen,
      resumeCreate,
      openResume,
      openResumeCreate,
      setResumeOpen,
      prefs,
      setPref,
      keymap,
      setBinding,
      resetKeys,
    }),
    [
      live,
      liveOppId,
      liveSource,
      liveDevice,
      updateLiveDevice,
      liveMode,
      updateLiveMode,
      livePause,
      updateLivePause,
      liveRound,
      cmdOpen,
      askOpen,
      aiOpen,
      aiW,
      askSeed,
      rightRail,
      railExpanded,
      railW,
      rightW,
      rrCollapsed,
      rrDrawer,
      toast,
      dismissToast,
      startJob,
      applyOppId,
      openApply,
      closeApply,
      settingsOpen,
      settingsSection,
      openSettings,
      resumeOpen,
      resumeCreate,
      openResume,
      openResumeCreate,
      prefs,
      setPref,
      keymap,
      setBinding,
      resetKeys,
    ]
  );

  return (
    <Ctx.Provider value={ctxValue}>
      <ToastCtx.Provider value={toasts}>{children}</ToastCtx.Provider>
    </Ctx.Provider>
  );
}

export function useApp() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useApp outside provider");
  return c;
}

/** Screens call this to fill the right rail; cleared on unmount. */
export function useRightRail(node: React.ReactNode, deps: unknown[] = []) {
  const { setRightRail } = useApp();
  useEffect(() => {
    setRightRail(node);
    return () => setRightRail(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/** Live `(min-width: px)` match — the shared source of truth for "is this a
    wide enough screen to keep the AI panel beside the content?" */
export function useMediaMinWidth(px: number): boolean {
  const [match, setMatch] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia(`(min-width:${px}px)`).matches : true
  );
  useEffect(() => {
    const mq = window.matchMedia(`(min-width:${px}px)`);
    const on = () => setMatch(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [px]);
  return match;
}

/** Phone task model across portrait and real 844–932px landscape viewports. */
export function usePhoneViewport(): boolean {
  const [match, setMatch] = useState(() => isPhoneViewport());
  useEffect(() => {
    const mq = window.matchMedia(PHONE_QUERY);
    const on = () => setMatch(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return match;
}

/* ---- Toast viewport: bottom-right stack, newest at the bottom ---- */
const TOAST_ICON = { default: Info, success: Check, error: AlertTriangle } as const;
export function ToastViewport() {
  const toasts = useContext(ToastCtx);
  const { dismissToast } = useApp();
  return (
    <div className="toastvp" role="region" aria-live="polite" aria-label="Notifications">
      {toasts.map((tst) => {
        const Ico = TOAST_ICON[tst.tone];
        return (
          <div key={tst.id} className={`toast toast-${tst.tone}`}>
            <span className="toast-ico">
              <Ico size={15} />
            </span>
            <span className="toast-msg">{tst.msg}</span>
            {tst.action && (
              <button
                className="toast-action"
                onClick={() => {
                  tst.action!.onClick();
                  dismissToast(tst.id);
                }}
              >
                {tst.action.label}
              </button>
            )}
            <button className="toast-x" aria-label="Dismiss" onClick={() => dismissToast(tst.id)}>
              <X size={13} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
