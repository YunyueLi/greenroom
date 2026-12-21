import { sameCloudJson } from "../lib/cloud-json";
import { isLocalCacheCurrent } from "../lib/local-owner";
/* ============================================================================
   对话
   ----------------------------------------------------------------------------
   指挥台那个输入框原来是个一次性派发口：发出去变成活动抽屉里的一张任务卡，答完
   就散，接不上第二句。它长着聊天框的样子，却不是聊天框。

   这里给它一条真对话。定的规矩来自几处现成的答案：

   · 一条线程 = 用户轮与助手轮交替，整条存下来，刷新和换屏都还在（assistant-ui
     的 Thread/ThreadList 就是这么分的：线程管列表与切换，消息管内容）。
   · 助手轮除了正文还带「这一轮做了什么」——工具步骤逐条留痕。读过什么、改过什么，
     事后翻得到。agent 界面研究里用户最缺的就是这个（arXiv 2509.14528）。
   · 动了工作台的步骤自带撤销数据。改之前的值一起存，所以撤销不依赖内存里的现场，
     关掉页面回来照样撤得掉。
   · 产物不留在对话里。建出来的机会、存下去的逐字稿只在这里留一张可点的卡，东西
     本身沉淀在它该在的那一屏。

   和工作台（store.ts）分开存、分行同步：对话仍绑定已登录账号写入 gr_docs，浏览器
   这一份只是工作缓存。按线程拆行并限制条数，避免长对话挤占工作区主记录。
   ============================================================================ */

import { useSyncExternalStore } from "react";
import { isEmbedded } from "../lib/embed";
import { INTERRUPTED_RUN_ERROR } from "../lib/interrupted";
import { secureRandomUuid } from "../lib/secure-id";
import { clearAttachmentVault, removeTurnAttachments } from "../lib/attachment-vault";

const KEY = "gr_chat";
const CURRENT_TAB_KEY = "gr_chat_current_tab";
const SCHEMA = 1;

/** 存多少条线程。超出时优先保留置顶，再保留最近对话；本机缓存有配额 */
const MAX_THREADS = 30;
// Model context is bounded separately; never silently discard the durable transcript.

/* ---- 形状 -------------------------------------------------------------------- */

export type ChatLinkKind = "opp" | "story" | "studio" | "screen";
export interface ChatLinkRef {
  kind: ChatLinkKind;
  id: string;
}

/** 助手这一轮动过工作台，撤销要用的原始值 */
type StepUndoData =
  | { kind: "assistant-memory"; before: string; after: string }
  | { kind: "opp-add"; oppId: string }
  | { kind: "opp-patch"; oppId: string; before: Record<string, unknown>; runKey?: string }
  /** 删除机会后保留完整记录，撤销时可以原样恢复。 */
  | { kind: "opp-del"; opportunity: Record<string, unknown> }
  /** 抽/记了几条经历，撤销就按 id 收回 */
  | { kind: "story-add"; ids: string[] }
  /** 恢复定制前的版本；null 表示原先没有定制版。 */
  | { kind: "tailor"; oppId: string; sourceSetId?: string; before: Record<string, unknown> | null }
  /** 改了简历原文：撤销绑定当时那份文档及写入后的版次，切换简历也不会串稿。 */
  | { kind: "resume-text"; before: string; setId: string; expectedRevision: number }
  /** 改了个人资料，撤销写回改前的字段。null = 本来没填（undefined 过一遍 JSON 会丢） */
  | { kind: "profile"; before: { name: string | null; title: string | null } }
  /** 往某条机会里记了一条轮次（复盘、逐字稿），撤销按 id 删掉 */
  | { kind: "round"; oppId: string; roundId: string; before?: Record<string, unknown> }
  /** 改了一条经历，撤销把改前那几个字段写回去 */
  | { kind: "story-patch"; storyId: string; before: Record<string, unknown> }
  /** 删了一条经历，撤销把整条原样加回去。存整条而不是 id：删掉之后光有 id
      在库里已经查不到东西，等于撤不回来 */
  | { kind: "story-del"; story: Record<string, unknown> };

/**
 * 某些操作撤销后，与新产物绑定的跳转也会失效。工具可以显式声明这些链接；
 * 通用的机会和经历新建则由 linksRemovedByUndo 统一推导。
 */
export type StepUndo = StepUndoData & { removeLinks?: ChatLinkRef[] };

/**
 * 一轮助手任务的权威状态。界面是否转圈、刷新后是否要收口、能不能继续追加正文，
 * 都只读这一项；不再用 `streaming + error + 有没有步骤` 三份事实互相猜。
 */
export type ChatTurnState = "running" | "canceling" | "completed" | "canceled" | "failed" | "interrupted";
/** 可从用户原话重新构造的确定性应用工作流。只存注册表身份，不把可执行参数复制进存档。 */
export type ChatWorkflowId = "job-link-import-v1";

export interface ChatStep {
  /** 一次工具执行的稳定身份；同名工具、不同参数不能再靠数组下标或工具名混在一起。 */
  id: string;
  /** 模型协议里的调用身份。重复回调只更新原执行，不再重复产生副作用。 */
  callId: string;
  /** 工具名与规范参数的本地指纹。只存哈希/规范串，不把参数另抄进聊天记录。 */
  signature?: string;
  /** 同一逻辑调用的第几次尝试，从 1 开始。 */
  attempt: number;
  startedAt: string;
  endedAt?: string;
  /** 工具的内部名，界面显示的是 label */
  tool: string;
  /** 「读了工作台」这类一句话 */
  label: string;
  /** 结果摘要，一行。挂在 label 下面那条分支上。只放事实，不放模型给的理由 */
  detail?: string;
  /* 改动前后两行原文。改简历这种「就地替换一段」的工具，光说「改了一段」等于没说：
     他要核对的恰好是被换掉的那句和换上去的那句。 */
  diff?: { before: string; after: string };
  /** 模型自己给的理由。跟 detail 分开显示——那是它的说法，不是已核实的事实 */
  why?: string;
  /* missed = 工具跑通了但什么都没做（没认出是哪一条机会、参数不全）。
     这一档不能记成 done：那条机会就在管线里摆着，一个勾配一句「未找到匹配的机会」，
     等于界面自己打自己的脸。 */
  state: "pending" | "running" | "done" | "failed" | "missed" | "canceled";
  /**
   * 后台活动的稳定键。工具触发的长任务把后续步骤挂回同一条助手回复；界面据此
   * 原位停止那一次运行，而不是再渲染一张全局任务卡或第二条助手消息。
   */
  runKey?: string;
  undo?: StepUndo;
  undone?: true;
  /** 目标被删除或后来又修改时，撤销安全拒绝并把原因留在原步骤上。 */
  undoBlocked?: true;
}

/** 这一轮的产物落在哪一屏 */
export interface ChatLink {
  /** studio = 材料工作室里那条机会的改写稿；screen = 某一屏，id 是路由 */
  kind: ChatLinkKind;
  id: string;
  label: string;
  sub?: string;
  /** 机会产物的实际所在分区；只对 opp 链接生效。 */
  tab?: "fit" | "materials" | "research" | "interview" | "debrief";
}

/** 助手反问一句，选项可点。照 Codex 的 request_user_input：要人拍板的事给结构化
    选项，而不是在正文里问一句——正文里的问句点不了，人还得自己把答案打一遍。 */
export interface ChatAsk {
  question: string;
  options: { label: string; hint?: string }[];
  /** 他已经选了哪一个。选过之后选项变成只读，留着看当时怎么定的 */
  picked?: string;
}

/** 多步任务的计划。哪几步做完了由 done 指着，界面据此打勾。 */
export interface ChatPlan {
  steps: string[];
  done: number[];
}

/**
 * 对话里附件的可持久化部分。文本正文跟随已登录账号的对话存档，供刷新、
 * 补额和失败重试原位恢复；原始图片仍不落盘，只保留轻量预览。
 */
export interface ChatFile {
  name: string;
  /** 完整文本；不是模型上下文的 4000 字截断版。 */
  text?: string;
  /** 图片的轻量预览；普通文档没有这一项。 */
  thumbnail?: string;
}

export type ChatOperationKind = "agent" | "jd" | "resume_vision" | "job" | "live";

export interface ChatCancelIntent {
  reason: "user" | "timeout";
  /** cleared 是重试对旧取消事实的持久墓碑，防止旧标签页重新合并 confirmed。 */
  state: "pending" | "confirmed" | "cleared";
  requestedAt: string;
  updatedAt: string;
}

export function chatFileName(file: string | ChatFile): string {
  return typeof file === "string" ? file : file.name;
}

export interface ChatMsg {
  id: string;
  role: "user" | "assistant";
  text: string;
  at: string;
  /** 用户消息与它所属的助手回答共享这一项；停止、晚到事件和恢复都按它核对。 */
  turnId?: string;
  /** 旧记录是文件名字符串；新文本附件保存全文，图片只保存轻量预览。 */
  files?: (string | ChatFile)[];
  steps?: ChatStep[];
  /** 失败原因的原始文本，显示时经 err-text 翻成人话 */
  error?: string;
  links?: ChatLink[];
  ask?: ChatAsk;
  plan?: ChatPlan;
  /** 这一轮从发问到收尾用了多少毫秒。跑完才有——「用了几秒」是过程条上唯一的量。
      AI 界面里最常见的一处偷懒就是只报步骤不报耗时，人看不出到底是哪一步卡住了。 */
  ms?: number;
  /** 助手轮的唯一生命周期事实；用户消息没有这一项。 */
  state?: ChatTurnState;
  /** 生命周期状态的单调版本；重试可越过旧标签页保存的失败/取消终态。 */
  lifecycleRevision?: number;
  /** 这一轮实际发出的服务端操作，供刷新恢复与账务核对使用。 */
  operationIds?: string[];
  /** 统一计费/取消边界。子 operationId 可变，父身份在整个可见 turn 内不变。 */
  userOperationId?: string;
  operationKind?: ChatOperationKind;
  /** 用户停止或系统超时的持久意图；pending 必须在网络恢复后继续向 Worker 对账。 */
  cancelIntent?: ChatCancelIntent;
  /** 已确认的确定性工作流；刷新时恢复选定链接，不重新识别意图。 */
  workflowId?: ChatWorkflowId;
  workflowUrls?: string[];
  /** 用户本轮提供的岗位正文，与选定链接共同恢复；不能丢弃后重新抓网页。 */
  workflowJd?: string;
  /* 这一轮正文里说了「已经改好了」，而实际一件写入工具都没调成，追问一次仍不动手。
     界面据此在这条回答上标一句，别让他以为改了；history() 也据此把真相带进下一轮。 */
  noWrite?: true;
}

export interface ChatContextCheckpoint {
  version: 1;
  throughId: string;
  digest: string;
  summary: string;
  at: string;
}

export interface ChatThread {
  /** Derived context; validated against source messages before every use. */
  context?: ChatContextCheckpoint;
  id: string;
  title: string;
  /** Manual metadata has independent clocks so a late reply cannot undo it. */
  titleUpdatedAt?: string;
  pinned?: boolean;
  pinnedUpdatedAt?: string;
  /** 最后动过的时间，线程列表按它排 */
  at: string;
  msgs: ChatMsg[];
  /** 显式改问/重答删掉的消息墓碑，防止其他标签页或旧设备把旧回答合并回来。 */
  removedMsgs?: Record<string, string>;
}

export interface ChatState {
  v: number;
  /** 当前打开的那条。刷新回来还在同一条对话里 */
  cur: string | null;
  threads: ChatThread[];
  /**
   * 删掉的线程：id → 删除时间（ISO）。光从列表里拿掉不够——另一台设备上那条还在，
   * 一同步就又回来了。规矩和机会那套一样（见 store.ts 的 removed）：删除时间比
   * 对方最后一次说话还晚，才是真删。
   */
  removed?: Record<string, string>;
}

/* ---- 存取 -------------------------------------------------------------------- */

function empty(): ChatState {
  return { v: SCHEMA, cur: null, threads: [] };
}

function isState(x: unknown): x is ChatState {
  if (!x || typeof x !== "object") return false;
  const s = x as Partial<ChatState>;
  return s.v === SCHEMA && Array.isArray(s.threads) && s.threads.every((t) => t && typeof t.id === "string" && Array.isArray(t.msgs));
}

type LegacyChatStep = Omit<ChatStep, "id" | "callId" | "attempt" | "startedAt"> & {
  id?: string;
  callId?: string;
  attempt?: number;
  startedAt?: string;
};
type LegacyChatMsg = Omit<ChatMsg, "steps"> & { steps?: LegacyChatStep[]; streaming?: true };
type ChatStepDraft = Omit<ChatStep, "id" | "callId" | "attempt" | "startedAt"> &
  Partial<Pick<ChatStep, "id" | "callId" | "attempt" | "startedAt">>;

/** 旧记录没有轮次与执行身份。用已有消息 id 构造稳定迁移值，不能每次读档重新随机。 */
function normalizeThread(t: ChatThread): ChatThread {
  let changed = false;
  let currentTurnId = "";
  const msgs = t.msgs.map((raw) => {
    let msgChanged = false;
    const legacy = raw as LegacyChatMsg;
    const turnId = raw.turnId || (raw.role === "user" ? `turn-${raw.id}` : currentTurnId || `turn-${raw.id}`);
    if (raw.role === "user") currentTurnId = turnId;
    const state = raw.role === "assistant"
      ? raw.state || (legacy.streaming ? "running" : raw.error ? "failed" : "completed")
      : undefined;
    const lifecycleRevision = raw.role === "assistant"
      ? Number.isSafeInteger(raw.lifecycleRevision) && Number(raw.lifecycleRevision) > 0
        ? Number(raw.lifecycleRevision)
        : 1
      : undefined;
    const steps = (raw.steps as LegacyChatStep[] | undefined)?.map((step, index) => {
      const id = step.id || `${turnId}:step:${index + 1}`;
      const next = {
        ...step,
        id,
        callId: step.callId || id,
        attempt: step.attempt || 1,
        startedAt: step.startedAt || raw.at,
        ...(
          step.endedAt || step.state === "pending" || step.state === "running"
            ? {}
            : { endedAt: raw.at }
        ),
      };
      if (next.id !== step.id || next.callId !== step.callId || next.attempt !== step.attempt || next.startedAt !== step.startedAt || next.endedAt !== step.endedAt) {
        changed = true;
        msgChanged = true;
      }
      return msgChanged ? next : step;
    });
    if (raw.turnId !== turnId || raw.state !== state || raw.lifecycleRevision !== lifecycleRevision || legacy.streaming) {
      changed = true;
      msgChanged = true;
    }
    if (!msgChanged) return raw;
    const next: LegacyChatMsg = {
      ...raw,
      turnId,
      ...(state ? { state, lifecycleRevision } : {}),
      ...(steps ? { steps } : {}),
    };
    delete next.streaming;
    return next as ChatMsg;
  });
  return changed ? { ...t, msgs } : t;
}

/** 对话里是不是还带着只能由当前执行环境支撑的状态。 */
export function threadHasLiveState(t: ChatThread): boolean {
  return t.msgs.some((m) => m.state === "running" || !!m.steps?.some((s) => s.state === "running" || s.state === "pending"));
}

/**
 * 一条对话从存档或另一台设备回来时，它当时的流式请求和工具调用已经不在了。
 * 没有服务端身份的旧步骤一起收口；有 operationIds 的新 Agent 步骤保留运行态，
 * 刷新恢复会读取持久 receipt 元数据并原位对账或接管过期的读操作。
 * 对话时间拨到本次恢复时刻，让修好的这份能覆盖 gr_docs 里的残留状态。
 */
export function settleInterruptedThread(t: ChatThread, at = new Date().toISOString()): ChatThread {
  const normalized = normalizeThread(t);
  if (!threadHasLiveState(normalized)) return normalized;
  const msgs = normalized.msgs.map((m) => {
    const live = m.state === "running" || !!m.steps?.some((s) => s.state === "running" || s.state === "pending");
    if (!live) return m;
    const recoverable = m.role === "assistant" &&
      (!!m.operationIds?.length || !!m.userOperationId || !!m.workflowId);
    const next: ChatMsg = {
      ...m,
      state: "interrupted",
      lifecycleRevision: (m.lifecycleRevision ?? 1) + 1,
      error: m.error || INTERRUPTED_RUN_ERROR,
      ...(m.steps
        ? {
            steps: m.steps.map((s) =>
              !recoverable && (s.state === "running" || s.state === "pending")
                ? { ...s, state: "canceled" as const, endedAt: s.endedAt || at }
                : s
            ),
          }
        : {}),
    };
    return next;
  });
  return { ...normalized, at, msgs };
}

function load(): ChatState {
  // 落地页展示台里的那一份从空的开始：他真实的对话记录不该出现在官网首页上
  if (isEmbedded()) return empty();
  if (typeof localStorage === "undefined") return empty();
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return empty();
    const parsed: unknown = JSON.parse(raw);
    if (!isState(parsed)) return empty();
    // Transcript data is shared, but each tab resumes its own selected thread.
    // Another tab's most recent disk write must not change this tab on reload.
    try {
      const current = sessionStorage.getItem(CURRENT_TAB_KEY);
      if (current && parsed.threads.some(thread => thread.id === current)) parsed.cur = current;
    } catch { /* Tab storage can be unavailable; the transcript still loads. */ }
    const at = new Date().toISOString();
    const threads = parsed.threads.map((t) => settleInterruptedThread(t, at));
    const same = threads.every((t, i) => t === parsed.threads[i]);
    if (same) return parsed;
    const settled = { ...parsed, threads };
    /* 不立即写回的话，下次刷新还会重放同一次「正在思考 / 正在调工具」。 */
    localStorage.setItem(KEY, JSON.stringify(settled));
    return settled;
  } catch {
    return empty();
  }
}

let st: ChatState = load();
const subs = new Set<() => void>();
let version = 0;

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let lastSave = 0;
/** 最多攒这么久。流式一秒几十次改动，光靠防抖会一直被推后，等于整段答复都没落盘 */
const SAVE_FLOOR = 1500;

function writeNow() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  if (!isLocalCacheCurrent()) return;
  lastSave = Date.now();
  if (isEmbedded()) return;
  try {
    if (st.cur) sessionStorage.setItem(CURRENT_TAB_KEY, st.cur);
    else sessionStorage.removeItem(CURRENT_TAB_KEY);
  } catch { /* Selection does not affect durable conversation contents. */ }
  try {
    localStorage.setItem(KEY, JSON.stringify(st));
  } catch {
    // 配额满或无痕模式：这一轮还在内存里，界面照常，关掉页面会丢
  }
}

function scheduleSave() {
  if (typeof localStorage === "undefined") return;
  // 流式写入一秒钟几十次，不能每一小段都碰一次磁盘……
  if (saveTimer) clearTimeout(saveTimer);
  // ……但也不能一直往后推：每来一段就重置防抖，模型不停推就永远不写，
  // 中途关掉页面，这一轮连提问一起丢。所以离上次落盘超过 SAVE_FLOOR 就立刻写。
  if (Date.now() - lastSave >= SAVE_FLOOR) {
    writeNow();
    return;
  }
  saveTimer = setTimeout(writeNow, 400);
}

/** 通知界面。流式文字走节流的那条，其余立刻通知 */
function notify() {
  version++;
  subs.forEach((f) => f());
}

function chatTimestamp(value?: string): number {
  const parsed = value ? Date.parse(value) : NaN;
  return Number.isFinite(parsed) ? parsed : 0;
}

function turnStateRank(state?: ChatTurnState): number {
  /* 用户已经按下停止后，任何标签页收到的晚到完成都不能复活正文。 */
  if (state === "canceled") return 7;
  /* 同 revision 的 late completed 只能来自尚未看到停止意图的旧标签页；取消处理中
     必须先赢得合并，随后再由 Worker 对账发布真正的 canceled/failed 终态。 */
  if (state === "canceling") return 6;
  if (state === "completed" || state === "failed") return 5;
  if (state === "interrupted") return 2;
  if (state === "running") return 1;
  return 0;
}

function preferredMessage(
  left: ChatMsg,
  right: ChatMsg,
  leftThreadAt: string,
  rightThreadAt: string,
): [ChatMsg, ChatMsg] {
  /* 同一消息被“重答”重新绑定 turnId 时，线程修改时间是唯一可用的写入版本。 */
  if (left.turnId !== right.turnId || left.role !== right.role) {
    const leftVersion = chatTimestamp(leftThreadAt);
    const rightVersion = chatTimestamp(rightThreadAt);
    if (leftVersion !== rightVersion) return leftVersion > rightVersion ? [left, right] : [right, left];
  }
  const leftRevision = left.lifecycleRevision ?? 1;
  const rightRevision = right.lifecycleRevision ?? 1;
  if (leftRevision !== rightRevision) return leftRevision > rightRevision ? [left, right] : [right, left];
  const leftRank = turnStateRank(left.state);
  const rightRank = turnStateRank(right.state);
  if (leftRank !== rightRank) return leftRank > rightRank ? [left, right] : [right, left];
  const leftTerminalSteps = left.steps?.filter((step) => !new Set(["pending", "running"]).has(step.state)).length ?? 0;
  const rightTerminalSteps = right.steps?.filter((step) => !new Set(["pending", "running"]).has(step.state)).length ?? 0;
  if (leftTerminalSteps !== rightTerminalSteps) {
    return leftTerminalSteps > rightTerminalSteps ? [left, right] : [right, left];
  }
  if ((left.operationIds?.length ?? 0) !== (right.operationIds?.length ?? 0)) {
    return (left.operationIds?.length ?? 0) > (right.operationIds?.length ?? 0) ? [left, right] : [right, left];
  }
  if (left.text.length !== right.text.length) return left.text.length > right.text.length ? [left, right] : [right, left];
  const leftVersion = chatTimestamp(leftThreadAt);
  const rightVersion = chatTimestamp(rightThreadAt);
  if (leftVersion !== rightVersion) return leftVersion > rightVersion ? [left, right] : [right, left];
  /* 所有标签页必须在完全相同的输入上得出同一赢家。 */
  return JSON.stringify(left) >= JSON.stringify(right) ? [left, right] : [right, left];
}

function stepStateRank(step: ChatStep): number {
  if (step.state === "canceled") return 5;
  if (step.state === "done" || step.state === "failed" || step.state === "missed") return 4;
  if (step.state === "running") return 2;
  return 1;
}

function mergeSteps(preferred: ChatMsg, other: ChatMsg): ChatStep[] | undefined {
  if (!preferred.steps?.length && !other.steps?.length) return undefined;
  const steps = new Map<string, ChatStep>();
  for (const step of [...(preferred.steps ?? []), ...(other.steps ?? [])]) {
    const key = step.id || step.callId;
    const current = steps.get(key);
    if (!current) {
      steps.set(key, step);
      continue;
    }
    const currentAttempt = current.attempt || 1;
    const nextAttempt = step.attempt || 1;
    const currentRank = stepStateRank(current);
    const nextRank = stepStateRank(step);
    const winner = nextAttempt > currentAttempt
      ? step
      : nextAttempt < currentAttempt
        ? current
        : nextRank > currentRank
          ? step
          : nextRank < currentRank
            ? current
            : chatTimestamp(step.endedAt || step.startedAt) > chatTimestamp(current.endedAt || current.startedAt)
              ? step
              : chatTimestamp(step.endedAt || step.startedAt) < chatTimestamp(current.endedAt || current.startedAt)
                ? current
                : JSON.stringify(step) >= JSON.stringify(current) ? step : current;
    steps.set(key, winner);
  }
  return [...steps.values()].sort((a, b) => {
    const byTime = chatTimestamp(a.startedAt) - chatTimestamp(b.startedAt);
    return byTime || a.id.localeCompare(b.id);
  });
}

function mergeLinks(preferred: ChatMsg, other: ChatMsg): ChatLink[] | undefined {
  const links = new Map<string, ChatLink>();
  for (const link of [...(preferred.links ?? []), ...(other.links ?? [])]) {
    const key = `${link.kind}:${link.id}`;
    const current = links.get(key);
    links.set(key, !current || JSON.stringify(link) >= JSON.stringify(current) ? link : current);
  }
  return links.size ? [...links.values()].sort((a, b) => `${a.kind}:${a.id}`.localeCompare(`${b.kind}:${b.id}`)) : undefined;
}

function mergeMessage(
  left: ChatMsg,
  right: ChatMsg,
  leftThreadAt: string,
  rightThreadAt: string,
): ChatMsg {
  const [preferred, other] = preferredMessage(left, right, leftThreadAt, rightThreadAt);
  if (preferred.turnId !== other.turnId || preferred.role !== other.role) return preferred;
  const operationIds = [...new Set([...(preferred.operationIds ?? []), ...(other.operationIds ?? [])])];
  const cancelIntent = (() => {
    if (!preferred.cancelIntent) return other.cancelIntent;
    if (!other.cancelIntent) return preferred.cancelIntent;
    const preferredAt = chatTimestamp(preferred.cancelIntent.updatedAt);
    const otherAt = chatTimestamp(other.cancelIntent.updatedAt);
    if (preferredAt !== otherAt) return preferredAt > otherAt ? preferred.cancelIntent : other.cancelIntent;
    if ((preferred.lifecycleRevision ?? 1) !== (other.lifecycleRevision ?? 1)) return preferred.cancelIntent;
    if (preferred.cancelIntent.state !== other.cancelIntent.state) {
      const rank = { cleared: 1, pending: 2, confirmed: 3 } as const;
      return rank[preferred.cancelIntent.state] > rank[other.cancelIntent.state]
        ? preferred.cancelIntent
        : other.cancelIntent;
    }
    return JSON.stringify(preferred.cancelIntent) >= JSON.stringify(other.cancelIntent)
      ? preferred.cancelIntent
      : other.cancelIntent;
  })();
  const userOperationId = preferred.userOperationId || other.userOperationId;
  const operationKind = preferred.operationKind || other.operationKind;
  if ((preferred.state === "canceling" || preferred.state === "canceled") &&
      other.state !== "canceling" && other.state !== "canceled") {
    /* stop-wins 不只冻结状态：另一标签页在竞态中写下的更长正文、晚到步骤或结果链接
       也不能通过合并绕过 running CAS。operationIds 仍取并集，供服务端清理与对账。 */
    return {
      ...preferred,
      ...(operationIds.length ? { operationIds } : {}),
      ...(userOperationId ? { userOperationId } : {}),
      ...(operationKind ? { operationKind } : {}),
      ...(cancelIntent ? { cancelIntent } : {}),
    };
  }
  const text = preferred.text.includes(other.text)
    ? preferred.text
    : other.text.includes(preferred.text)
      ? other.text
      : preferred.text;
  const steps = mergeSteps(preferred, other);
  const links = mergeLinks(preferred, other);
  return {
    ...other,
    ...preferred,
    text,
    ...(steps ? { steps } : {}),
    ...(links ? { links } : {}),
    ...(operationIds.length ? { operationIds } : {}),
    ...(userOperationId ? { userOperationId } : {}),
    ...(operationKind ? { operationKind } : {}),
    ...(cancelIntent ? { cancelIntent } : {}),
  };
}

function mergeRemovedMessages(left: ChatThread, right: ChatThread): Record<string, string> {
  const removed: Record<string, string> = { ...(left.removedMsgs ?? {}) };
  for (const [id, at] of Object.entries(right.removedMsgs ?? {})) {
    if (chatTimestamp(at) >= chatTimestamp(removed[id])) removed[id] = at;
  }
  return removed;
}

/**
 * 同一线程按稳定 message/turn 身份合并。线程时间只用于解决同一消息字段冲突，绝不能
 * 再把另一标签页新增的完整轮次一起覆盖掉。
 */
export function mergeChatThreads(leftRaw: ChatThread, rightRaw: ChatThread): ChatThread {
  const left = normalizeThread(leftRaw);
  const right = normalizeThread(rightRaw);
  const removedMsgs = mergeRemovedMessages(left, right);
  const messages = new Map<string, { msg: ChatMsg; sourceAt: string }>();
  for (const [thread, sourceAt] of [[left, left.at], [right, right.at]] as const) {
    for (const msg of thread.msgs) {
      if (removedMsgs[msg.id]) continue;
      const current = messages.get(msg.id);
      messages.set(msg.id, current
        ? { msg: mergeMessage(current.msg, msg, current.sourceAt, sourceAt), sourceAt: chatTimestamp(current.sourceAt) >= chatTimestamp(sourceAt) ? current.sourceAt : sourceAt }
        : { msg, sourceAt });
    }
  }

  /* 极旧客户端可能为同一 turn 生成了不同 message id；按 turnId+role 再收敛一次。 */
  const roles = new Map<string, { msg: ChatMsg; sourceAt: string }>();
  for (const entry of messages.values()) {
    const key = `${entry.msg.turnId || `turn-${entry.msg.id}`}:${entry.msg.role}`;
    const current = roles.get(key);
    roles.set(key, current
      ? { msg: mergeMessage(current.msg, entry.msg, current.sourceAt, entry.sourceAt), sourceAt: chatTimestamp(current.sourceAt) >= chatTimestamp(entry.sourceAt) ? current.sourceAt : entry.sourceAt }
      : entry);
  }
  const turns = new Map<string, ChatMsg[]>();
  for (const { msg } of roles.values()) {
    const id = msg.turnId || `turn-${msg.id}`;
    turns.set(id, [...(turns.get(id) ?? []), msg]);
  }
  const groups = [...turns.entries()].map(([turnId, msgs]) => ({
    turnId,
    msgs: msgs.sort((a, b) => (a.role === b.role ? a.id.localeCompare(b.id) : a.role === "user" ? -1 : 1)),
    at: Math.min(...msgs.map((msg) => chatTimestamp(msg.at))),
  })).sort((a, b) => a.at - b.at || a.turnId.localeCompare(b.turnId));
  const leftNewer = chatTimestamp(left.at) > chatTimestamp(right.at)
    || (chatTimestamp(left.at) === chatTimestamp(right.at) && JSON.stringify(left) >= JSON.stringify(right));
  const preferred = leftNewer ? left : right;
  const titleSource = chatTimestamp(left.titleUpdatedAt) === chatTimestamp(right.titleUpdatedAt)
    ? (left.title >= right.title ? left : right)
    : chatTimestamp(left.titleUpdatedAt) > chatTimestamp(right.titleUpdatedAt) ? left : right;
  const pinSource = chatTimestamp(left.pinnedUpdatedAt) === chatTimestamp(right.pinnedUpdatedAt)
    ? (left.pinned ? right : left)
    : chatTimestamp(left.pinnedUpdatedAt) > chatTimestamp(right.pinnedUpdatedAt) ? left : right;
  const at = chatTimestamp(left.at) >= chatTimestamp(right.at) ? left.at : right.at;
  const orderedMsgs = groups.flatMap((group) => group.msgs);
  const context = [left.context, right.context].filter((item): item is ChatContextCheckpoint => !!item && orderedMsgs.some(msg => msg.id === item.throughId))
    .sort((a, b) => b.at.localeCompare(a.at) || b.digest.localeCompare(a.digest) || b.summary.localeCompare(a.summary))[0];
  return {
    id: left.id,
    title: titleSource.titleUpdatedAt ? titleSource.title : preferred.title,
    ...(titleSource.titleUpdatedAt ? { titleUpdatedAt: titleSource.titleUpdatedAt } : {}),
    ...(pinSource.pinnedUpdatedAt ? { pinned: !!pinSource.pinned, pinnedUpdatedAt: pinSource.pinnedUpdatedAt } : {}),
    at,
    msgs: orderedMsgs,
    ...(context ? { context } : {}),
    ...(Object.keys(removedMsgs).length ? { removedMsgs } : {}),
  };
}

/**
 * 同一浏览器的标签页共享一份持久聊天，但各自有模块内存。线程与轮次都按稳定身份取
 * 并集；整线程删除继续由墓碑裁决，避免“合并”把已删记录复活。
 */
export function mergeChatSnapshots(local: ChatState, incoming: ChatState): ChatState {
  const removed: Record<string, string> = { ...(local.removed ?? {}) };
  for (const [id, at] of Object.entries(incoming.removed ?? {})) {
    if (chatTimestamp(at) >= chatTimestamp(removed[id])) removed[id] = at;
  }
  const threads = new Map<string, ChatThread>();
  for (const thread of local.threads) threads.set(thread.id, normalizeThread(thread));
  for (const raw of incoming.threads) {
    const thread = normalizeThread(raw);
    const current = threads.get(thread.id);
    threads.set(thread.id, current ? mergeChatThreads(current, thread) : thread);
  }
  for (const [id, removedAt] of Object.entries(removed)) {
    const thread = threads.get(id);
    if (thread && chatTimestamp(removedAt) >= chatTimestamp(thread.at)) threads.delete(id);
  }
  const kept = [...threads.values()].sort(retentionOrder).slice(0, MAX_THREADS);
  const ids = new Set(kept.map((thread) => thread.id));
  const cur = local.cur && ids.has(local.cur)
    ? local.cur
    : incoming.cur && ids.has(incoming.cur)
      ? incoming.cur
      : kept[0]?.id ?? null;
  return { v: SCHEMA, cur, threads: kept, removed };
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== KEY) return;
    if (!isLocalCacheCurrent()) return;
    if (event.newValue === null) {
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = null;
      st = empty();
      lastSave = 0;
      notify();
      return;
    }
    try {
      const incoming: unknown = JSON.parse(event.newValue);
      if (!isState(incoming)) return;
      const merged = mergeChatSnapshots(st, incoming);
      if (sameCloudJson(merged, st)) return;
      st = merged;
      /* 最后一次写盘可能只含另一个标签页的分支。内容并集比事件快照更多时写回一次；
         比较时忽略各页自己的 cur，避免仅因当前线程不同来回触发 storage。 */
      const mergedContent = { threads: merged.threads, removed: merged.removed ?? {} };
      const incomingCanonical = mergeChatSnapshots(empty(), incoming);
      const incomingContent = { threads: incomingCanonical.threads, removed: incomingCanonical.removed ?? {} };
      if (!sameCloudJson(mergedContent, incomingContent)) writeNow();
      else lastSave = Date.now();
      notify();
    } catch {
      /* 另一标签页写入中断或旧版本数据损坏时保留当前内存快照。 */
    }
  });
}

let throttleTimer: ReturnType<typeof setTimeout> | null = null;
function notifyThrottled() {
  if (throttleTimer) return;
  throttleTimer = setTimeout(() => {
    throttleTimer = null;
    notify();
  }, 50);
}

function commit(durable = false) {
  if (durable) writeNow();
  else scheduleSave();
  notify();
}

export function subscribe(f: () => void): () => void {
  subs.add(f);
  return () => subs.delete(f);
}
export function getChat(): ChatState {
  return st;
}
export function getVersion(): number {
  return version;
}

/**
 * 退出登录时把对话整份抹掉（lib/auth.ts 的 logOut）。
 *
 * 对话正文是这里最私密的一份东西——简历、薪资、面试细节都在里面，退出之后一句
 * 都不该留在这台设备上。连墓碑（removed）一起清：整份都没了，再记着「谁被删过」
 * 既无用，也还是这个人的痕迹。
 *
 * 先把排着队的那次落盘取消掉，否则防抖里那一发会把刚清掉的对话又写回存储。
 */
export function clearChat() {
  if (!isLocalCacheCurrent()) return;
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  st = { v: SCHEMA, cur: null, threads: [], removed: {} };
  try { sessionStorage.removeItem(CURRENT_TAB_KEY); } catch { /* No tab cache. */ }
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* 无痕/配额异常：内存里已经空了，这一轮界面上也就没有了 */
  }
  lastSave = 0;
  void clearAttachmentVault();
  notify();
}

/**
 * 同步合完之后换上新的线程列表。只有 lib/sync.ts 调。
 *
 * 当前打开的那条尽量保住：正在这台上跟它说话，同步不该把人从对话里踢出去。
 * 它要是被另一台删了，就退到保留列表的第一条。
 */
export function replaceThreads(threads: ChatThread[], removed: Record<string, string>) {
  const kept = threads.map(normalizeThread).sort(retentionOrder).slice(0, MAX_THREADS);
  const cur = st.cur && kept.some((t) => t.id === st.cur) ? st.cur : (kept[0]?.id ?? null);
  const next = { v: SCHEMA, cur, threads: kept, removed };
  if (sameCloudJson(next, st)) return;
  st = next;
  commit();
}

/* ---- 线程 -------------------------------------------------------------------- */

function uid(prefix: string): string {
  return `${prefix}-${secureRandomUuid()}`;
}

/** 对外请求也会携带这个值；旧浏览器由 secureRandomUuid 使用安全随机字节兼容。 */
export function newTurnId(): string {
  return secureRandomUuid();
}

/** 拿第一句话当标题。太长就截，换行按一行算 */
function titleOf(text: string): string {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > 26 ? one.slice(0, 26) + "…" : one || "新对话";
}

function retentionOrder(a: ChatThread, b: ChatThread) {
  return Number(!!b.pinned) - Number(!!a.pinned) || chatTimestamp(b.at) - chatTimestamp(a.at);
}

function touch(id: string, next: Partial<ChatThread> = {}) {
  st = {
    ...st,
    threads: st.threads.map((t) => (t.id === id ? { ...t, ...next, at: new Date().toISOString() } : t)),
  };
}

/** 开一条新的。返回它的 id，并切过去 */
export function newThread(): string {
  const id = uid("th");
  const t: ChatThread = { id, title: "", at: new Date().toISOString(), msgs: [] };
  st = { ...st, cur: id, threads: [t, ...[...st.threads].sort(retentionOrder)].slice(0, MAX_THREADS) };
  commit();
  return id;
}

/**
 * 认证完成后进入助手首页时，给用户一张干净的输入页，但不删历史。
 *
 * MFA 会让同一次登录先取得 aal1 会话、验证后再进产品；开发态的认证回跳也可能被
 * React 重放。两段都走同一个收口函数，所以当前已经是空线程时直接复用，避免一次
 * 登录留下两三条看不见的空记录。
 */
export function openFreshThread(): string {
  const current = st.cur ? st.threads.find((t) => t.id === st.cur) : undefined;
  if (current && current.msgs.length === 0) return current.id;
  return newThread();
}

/** 当前这条；一条都没有就现开一条 */
export function ensureThread(): string {
  const cur = st.cur && st.threads.some((t) => t.id === st.cur) ? st.cur : null;
  if (cur) return cur;
  return newThread();
}

export function openThread(id: string) {
  if (!st.threads.some((t) => t.id === id)) return;
  st = { ...st, cur: id };
  commit();
}

export function removeThread(id: string) {
  const turnIds = st.threads.find((thread) => thread.id === id)?.msgs
    .map((msg) => msg.turnId)
    .filter((turnId): turnId is string => !!turnId) ?? [];
  const rest = st.threads.filter((t) => t.id !== id);
  st = {
    ...st,
    threads: rest,
    cur: st.cur === id ? (rest[0]?.id ?? null) : st.cur,
    removed: { ...(st.removed ?? {}), [id]: new Date().toISOString() },
  };
  void removeTurnAttachments(turnIds);
  commit();
}

/** 空线程不留在列表里：点了「新对话」又什么都没问，不该多出一条空记录 */
export function dropIfEmpty(id: string) {
  const t = st.threads.find((x) => x.id === id);
  if (t && t.msgs.length === 0) removeThread(id);
}

export function renameThread(id: string, title: string) {
  const thread = st.threads.find((item) => item.id === id);
  const clean = title.replace(/\s+/g, " ").trim();
  if (!thread || !clean || clean.length > 120) return false;
  const titleUpdatedAt = new Date(Math.max(Date.now(), chatTimestamp(thread.titleUpdatedAt) + 1)).toISOString();
  touch(id, { title: clean, titleUpdatedAt });
  commit(true);
  return true;
}

export function pinThread(id: string, pinned: boolean) {
  const thread = st.threads.find((item) => item.id === id);
  if (!thread) return;
  const pinnedUpdatedAt = new Date(Math.max(Date.now(), chatTimestamp(thread.pinnedUpdatedAt) + 1)).toISOString();
  touch(id, { pinned, pinnedUpdatedAt });
  commit(true);
}

/** Checkpoint travels with the existing account-scoped chat document. */
export function saveContextCheckpoint(threadId: string, context: ChatContextCheckpoint) {
  touch(threadId, { context });
  commit(true);
}

/* ---- 消息 -------------------------------------------------------------------- */

function mapMsgs(threadId: string, f: (msgs: ChatMsg[]) => ChatMsg[]) {
  st = {
    ...st,
    threads: st.threads.map((t) => (t.id === threadId ? { ...t, msgs: f(t.msgs), at: new Date().toISOString() } : t)),
  };
}

export function addMsg(threadId: string, msg: Omit<ChatMsg, "id" | "at"> & { id?: string }): string {
  const id = msg.id ?? uid(msg.role === "user" ? "u" : "a");
  const full: ChatMsg = { ...msg, id, at: new Date().toISOString() };
  const t = st.threads.find((x) => x.id === threadId);
  const firstUser = msg.role === "user" && !t?.msgs.some((m) => m.role === "user");
  mapMsgs(threadId, (ms) => [...ms, full]);
  // 第一句话就是这条线程的标题
  if (firstUser && !t?.titleUpdatedAt) {
    const attachmentTitle = msg.files?.length ? chatFileName(msg.files[0]) : "";
    touch(threadId, { title: titleOf(msg.text || attachmentTitle) });
  }
  commit();
  return id;
}

/**
 * 原子地建立一轮：用户输入、助手回答和权威运行态一次提交。
 * `existingUserMsgId` 只用于“重新回答”，原用户消息保留但改归这次新操作。
 */
export function beginTurn(opts: {
  threadId: string;
  text: string;
  files?: (string | ChatFile)[];
  existingUserMsgId?: string;
  turnId?: string;
}): { turnId: string; userMsgId: string; msgId: string } {
  const turnId = opts.turnId || newTurnId();
  const now = new Date().toISOString();
  const userMsgId = opts.existingUserMsgId || uid("u");
  const msgId = uid("a");
  const t = st.threads.find((thread) => thread.id === opts.threadId);
  if (!t) throw new Error("chat thread not found");
  if (opts.existingUserMsgId && !t.msgs.some((msg) => msg.id === opts.existingUserMsgId && msg.role === "user")) {
    throw new Error("chat user message not found");
  }
  const firstUser = !t?.msgs.some((m) => m.role === "user");
  mapMsgs(opts.threadId, (msgs) => {
    const next = opts.existingUserMsgId
      ? msgs.map((msg) => (msg.id === opts.existingUserMsgId ? { ...msg, turnId } : msg))
      : [
          ...msgs,
          {
            id: userMsgId,
            role: "user" as const,
            text: opts.text,
            at: now,
            turnId,
            ...(opts.files?.length ? { files: opts.files } : {}),
          },
        ];
    return [
      ...next,
      {
        id: msgId,
        role: "assistant" as const,
        text: "",
        at: now,
        turnId,
        state: "running" as const,
        lifecycleRevision: 1,
        userOperationId: turnId,
        operationKind: "agent" as const,
      },
    ];
  });
  if (firstUser && !opts.existingUserMsgId && !st.threads.find((thread) => thread.id === opts.threadId)?.titleUpdatedAt) {
    const attachmentTitle = opts.files?.length ? chatFileName(opts.files[0]) : "";
    touch(opts.threadId, { title: titleOf(opts.text || attachmentTitle) });
  }
  /* 用户轮、助手轮和 running 状态是刷新恢复的最小事实，必须先落盘再开始任何异步请求。 */
  commit(true);
  return { turnId, userMsgId, msgId };
}

export function patchMsg(threadId: string, msgId: string, patch: Partial<ChatMsg>) {
  mapMsgs(threadId, (ms) => ms.map((m) => (m.id === msgId ? { ...m, ...patch } : m)));
  commit();
}

/** 只在身份与运行态都匹配时更新；旧轮次晚到的回调因此成为无操作。 */
export function patchRunningTurn(
  threadId: string,
  turnId: string,
  patch: Partial<Omit<ChatMsg, "turnId" | "state">>,
  durable = false,
): boolean {
  let changed = false;
  mapMsgs(threadId, (msgs) =>
    msgs.map((msg) => {
      if (msg.role !== "assistant" || msg.turnId !== turnId || msg.state !== "running") return msg;
      changed = true;
      return { ...msg, ...patch, turnId, state: "running" };
    })
  );
  if (changed) commit(durable);
  return changed;
}

export function recordTurnOperation(threadId: string, turnId: string, operationId: string): boolean {
  const msg = st.threads.find((thread) => thread.id === threadId)?.msgs.find((item) => item.turnId === turnId && item.role === "assistant");
  if (!msg || msg.state !== "running" || msg.operationIds?.includes(operationId)) return false;
  /* 服务端已经认识这个身份后，浏览器存档也必须立即认识；否则刷新会留下无法对账的轮次。 */
  return patchRunningTurn(threadId, turnId, { operationIds: [...(msg.operationIds ?? []), operationId] }, true);
}

/**
 * 父操作是停止、结算与刷新恢复的稳定身份。必须在异步 begin 之前持久化，否则
 * “请求已送达但响应丢失”会只剩一条无法对账的本地消息。
 */
export function recordTurnParentOperation(
  threadId: string,
  turnId: string,
  userOperationId: string,
  operationKind: ChatOperationKind,
): boolean {
  const msg = st.threads.find((thread) => thread.id === threadId)?.msgs
    .find((item) => item.turnId === turnId && item.role === "assistant");
  if (!msg || msg.state !== "running") return false;
  const belongsToVisibleTurn = (id: string) => {
    if (id === turnId || id === `run:${turnId}`) return true;
    const prefix = `${turnId}:delivery:`;
    return id.startsWith(prefix) && /^\d+$/.test(id.slice(prefix.length));
  };
  if ((msg.userOperationId && !belongsToVisibleTurn(msg.userOperationId)) || !belongsToVisibleTurn(userOperationId)) return false;
  if (msg.userOperationId === userOperationId && msg.operationKind === operationKind) return true;
  return patchRunningTurn(threadId, turnId, { userOperationId, operationKind }, true);
}

export function assistantTurn(threadId: string, turnId: string): ChatMsg | undefined {
  return st.threads.find((thread) => thread.id === threadId)?.msgs
    .find((msg) => msg.role === "assistant" && msg.turnId === turnId);
}

export function turnCanExecute(threadId: string, turnId: string): boolean {
  const msg = assistantTurn(threadId, turnId);
  return !!msg && msg.state === "running" && (!msg.cancelIntent || msg.cancelIntent.state === "cleared");
}

/**
 * 停止意图先以 canceling 持久化。用户停止最终显示 canceled；系统时限最终显示
 * failed/timeout。两者都等 Worker 取消在途副作用并收稳账务后再发布终态。
 */
export function requestTurnCancellation(
  threadId: string,
  turnId: string,
  reason: ChatCancelIntent["reason"],
  error?: string,
): boolean {
  let changed = false;
  const now = new Date().toISOString();
  mapMsgs(threadId, (msgs) => msgs.map((msg) => {
    if (msg.role !== "assistant" || msg.turnId !== turnId) return msg;
    if (msg.cancelIntent?.state === "confirmed") return msg;
    if (msg.cancelIntent?.state === "pending") return msg;
    if (msg.state !== "running" && msg.state !== "interrupted" && msg.state !== "failed" && msg.state !== "canceled") return msg;
    changed = true;
    return {
      ...msg,
      state: "canceling" as const,
      lifecycleRevision: (msg.lifecycleRevision ?? 1) + 1,
      ...(reason === "timeout" ? { error: error || "gr-err:timeout:" } : { error: undefined }),
      cancelIntent: { reason, state: "pending", requestedAt: now, updatedAt: now },
      ...(msg.steps
        ? {
            steps: msg.steps.map((step) =>
              (step.state === "running" || step.state === "pending") && !step.runKey
                ? { ...step, state: "canceled" as const, endedAt: step.endedAt || now }
                : step
            ),
          }
        : {}),
    };
  }));
  if (changed) commit(true);
  return changed;
}

export function confirmTurnCancellation(threadId: string, turnId: string): boolean {
  let changed = false;
  const now = new Date().toISOString();
  mapMsgs(threadId, (msgs) => msgs.map((msg) => {
    if (msg.role !== "assistant" || msg.turnId !== turnId || msg.cancelIntent?.state !== "pending") return msg;
    changed = true;
    return {
      ...msg,
      state: msg.cancelIntent.reason === "timeout" ? "failed" as const : "canceled" as const,
      lifecycleRevision: (msg.lifecycleRevision ?? 1) + 1,
      cancelIntent: { ...msg.cancelIntent, state: "confirmed" as const, updatedAt: now },
    };
  }));
  if (changed) commit(true);
  return changed;
}

/**
 * 取消请求与服务端完成竞争时，以服务端终态修正本地投影。服务端已完成但本页因停止
 * 丢失了完整正文时，不能继续显示“已停止”，也不能把不完整正文伪装成成功；保留原
 * turn 并进入可重试的私密恢复态。服务端失败同理按失败呈现。
 */
export function settleTurnCancellation(
  threadId: string,
  turnId: string,
  state: "completed" | "failed" | "canceled",
): boolean {
  if (state === "canceled") return confirmTurnCancellation(threadId, turnId);
  let changed = false;
  const now = new Date().toISOString();
  mapMsgs(threadId, (msgs) => msgs.map((msg) => {
    if (msg.role !== "assistant" || msg.turnId !== turnId || msg.cancelIntent?.state !== "pending") return msg;
    changed = true;
    return {
      ...msg,
      state: "failed" as const,
      lifecycleRevision: (msg.lifecycleRevision ?? 1) + 1,
      error: state === "completed"
        ? "gr-err:private-recovery:"
        : msg.cancelIntent.reason === "timeout"
          ? (msg.error || "gr-err:timeout:")
          : "gr-err:server:",
      cancelIntent: { ...msg.cancelIntent, state: "confirmed" as const, updatedAt: now },
    };
  }));
  if (changed) commit(true);
  return changed;
}

export function pendingTurnCancellations(threadId?: string): { threadId: string; turnId: string; msg: ChatMsg }[] {
  return st.threads.flatMap((thread) => {
    if (threadId && thread.id !== threadId) return [];
    return thread.msgs.flatMap((msg) =>
      msg.role === "assistant" && msg.turnId && msg.cancelIntent?.state === "pending"
        ? [{ threadId: thread.id, turnId: msg.turnId, msg }]
        : []
    );
  });
}

/** 流式追加。通知走节流那条，一秒最多重画二十次 */
/** 取某条消息当前的正文。承诺核账要按长度把已经上屏的那段截回去 */
export function msgText(threadId: string, msgId: string): string {
  return getChat().threads.find((x) => x.id === threadId)?.msgs.find((m) => m.id === msgId)?.text ?? "";
}

/**
 * 这条对话里他自己说过的话，全都连起来。
 *
 * 改简历里的数字要先在这里找到依据：首位用户遇到的就是助手把 2026 自行改成 2024，
 * 理由写「与实际一致」——他从没提过这件事。核对这件事只能来查对话，模型自觉不算数。
 */
export function userWords(threadId: string): string {
  const th = getChat().threads.find((x) => x.id === threadId);
  if (!th) return "";
  return th.msgs
    .filter((m) => m.role === "user")
    .map((m) => m.text)
    .join("\n");
}

export function appendText(threadId: string, msgId: string, piece: string) {
  mapMsgs(threadId, (ms) => ms.map((m) => (m.id === msgId ? { ...m, text: m.text + piece } : m)));
  scheduleSave();
  notifyThrottled();
}

export function appendTurnText(threadId: string, turnId: string, piece: string): boolean {
  let changed = false;
  mapMsgs(threadId, (msgs) =>
    msgs.map((msg) => {
      if (msg.role !== "assistant" || msg.turnId !== turnId || msg.state !== "running") return msg;
      changed = true;
      return { ...msg, text: msg.text + piece };
    })
  );
  if (changed) {
    scheduleSave();
    notifyThrottled();
  }
  return changed;
}

/** 助手轮的收尾：清掉转圈标记，把最后一次流式内容立刻推上屏 */
export function endMsg(threadId: string, msgId: string, patch: Partial<ChatMsg> = {}) {
  mapMsgs(threadId, (ms) =>
    ms.map((m) => {
      if (m.id !== msgId) return m;
      return {
        ...m,
        ...patch,
        ...(m.role === "assistant" && m.state === "running"
          ? { state: "completed" as const, lifecycleRevision: (m.lifecycleRevision ?? 1) + 1 }
          : {}),
      };
    })
  );
  commit();
}


/** 完成状态只能从 running 转移一次；重复回调和旧执行都不能改写最终事实。 */
export function finishTurn(
  threadId: string,
  turnId: string,
  state: Exclude<ChatTurnState, "running" | "canceling">,
  patch: Partial<ChatMsg> = {},
): boolean {
  let changed = false;
  const endedAt = new Date().toISOString();
  mapMsgs(threadId, (msgs) =>
    msgs.map((msg) => {
      if (msg.role !== "assistant" || msg.turnId !== turnId || msg.state !== "running") return msg;
      changed = true;
      return {
        ...msg,
        ...patch,
        state,
        lifecycleRevision: (msg.lifecycleRevision ?? 1) + 1,
        ...(msg.steps
          ? {
              steps: msg.steps.map((step) =>
                (step.state === "running" || step.state === "pending") && !step.runKey
                  ? { ...step, state: state === "completed" ? "missed" as const : "canceled" as const, endedAt }
                  : step
              ),
            }
          : {}),
      };
    })
  );
  if (changed) commit(true);
  return changed;
}

function appendWithoutRepeating(existing: string, recovered: string): string {
  if (!recovered || existing.endsWith(recovered)) return existing;
  const max = Math.min(existing.length, recovered.length);
  for (let overlap = max; overlap > 0; overlap--) {
    if (existing.endsWith(recovered.slice(0, overlap))) return existing + recovered.slice(overlap);
  }
  return existing + (existing.trim() ? "\n\n" : "") + recovered;
}

/** 刷新后的服务端对账只能收口同一 interrupted turn；不会建立新轮次或覆盖已显示正文。 */
export function reconcileInterruptedTurn(
  threadId: string,
  turnId: string,
  state: "completed" | "failed" | "canceled",
  recoveredText = "",
  failureError = "server",
): boolean {
  let changed = false;
  mapMsgs(threadId, (msgs) => msgs.map((msg) => {
    if (msg.role !== "assistant" || msg.turnId !== turnId || msg.state !== "interrupted") return msg;
    changed = true;
    return {
      ...msg,
      state,
      lifecycleRevision: (msg.lifecycleRevision ?? 1) + 1,
      text: appendWithoutRepeating(msg.text, recoveredText),
      error: state === "completed" || state === "canceled" ? undefined : failureError,
    };
  }));
  if (changed) commit(true);
  return changed;
}

/** 本机私密附件已经不可恢复时，原位更新失败原因并提升 revision，防止旧标签页覆盖。 */
export function markTurnRecoveryUnavailable(threadId: string, turnId: string): boolean {
  let changed = false;
  mapMsgs(threadId, (msgs) => msgs.map((msg) => {
    if (msg.role !== "assistant" || msg.turnId !== turnId || (msg.state !== "failed" && msg.state !== "interrupted")) {
      return msg;
    }
    changed = true;
    return {
      ...msg,
      state: "failed" as const,
      error: "gr-err:private-recovery:",
      lifecycleRevision: (msg.lifecycleRevision ?? 1) + 1,
    };
  }));
  if (changed) commit(true);
  return changed;
}

/** 刷新恢复要继续执行同一个 turn，而不是新建一轮。只允许 interrupted→running CAS。 */
export function resumeInterruptedTurn(threadId: string, turnId: string): boolean {
  let changed = false;
  mapMsgs(threadId, (msgs) => msgs.map((msg) => {
    if (msg.role !== "assistant" || msg.turnId !== turnId || msg.state !== "interrupted") return msg;
    changed = true;
    return {
      ...msg,
      state: "running" as const,
      error: undefined,
      lifecycleRevision: (msg.lifecycleRevision ?? 1) + 1,
    };
  }));
  if (changed) commit(true);
  return changed;
}

/**
 * 用户在失败提示上重试时复用原 turn/user/assistant 身份。已完成步骤、operationIds 与
 * 可见正文全部保留；只有助手轮本身重新进入 running，供同一服务端父操作继续。
 */
export function retryFailedTurn(
  threadId: string,
  turnId: string,
): { userMsgId: string; msgId: string } | null {
  const thread = st.threads.find((item) => item.id === threadId);
  const user = thread?.msgs.find((msg) => msg.role === "user" && msg.turnId === turnId);
  const assistant = thread?.msgs.find((msg) => msg.role === "assistant" && msg.turnId === turnId);
  if (!user || !assistant || (assistant.state !== "failed" && assistant.state !== "interrupted")) return null;
  let changed = false;
  mapMsgs(threadId, (msgs) => msgs.map((msg) => {
    if (msg.id !== assistant.id || (msg.state !== "failed" && msg.state !== "interrupted")) return msg;
    changed = true;
    const now = new Date().toISOString();
    return {
      ...msg,
      state: "running" as const,
      error: undefined,
      ms: undefined,
      lifecycleRevision: (msg.lifecycleRevision ?? 1) + 1,
      ...(msg.cancelIntent
        ? { cancelIntent: { ...msg.cancelIntent, state: "cleared" as const, updatedAt: now } }
        : {}),
    };
  }));
  if (!changed) return null;
  commit(true);
  return { userMsgId: user.id, msgId: assistant.id };
}

/** 停止按钮与服务端完成竞态时，只允许服务端事实收口仍在运行的同一轮。 */
export function reconcileRunningTurn(
  threadId: string,
  turnId: string,
  state: "completed" | "failed" | "canceled" | "interrupted",
  recoveredText = "",
): boolean {
  let changed = false;
  mapMsgs(threadId, (msgs) => msgs.map((msg) => {
    if (msg.role !== "assistant" || msg.turnId !== turnId || msg.state !== "running") return msg;
    changed = true;
    return {
      ...msg,
      state,
      lifecycleRevision: (msg.lifecycleRevision ?? 1) + 1,
      text: appendWithoutRepeating(msg.text, recoveredText),
      error: state === "failed" ? "server" : undefined,
    };
  }));
  if (changed) commit(true);
  return changed;
}

/** 这条消息以及它之后的全部丢掉（「重答」和「改问」都要先退回那个点） */
export function truncateFrom(threadId: string, msgId: string) {
  const at = new Date().toISOString();
  const threadBefore = st.threads.find((thread) => thread.id === threadId);
  const cut = threadBefore?.msgs.findIndex((msg) => msg.id === msgId) ?? -1;
  const turnIds = cut < 0
    ? []
    : (threadBefore?.msgs.slice(cut)
        .map((msg) => msg.turnId)
        .filter((turnId): turnId is string => !!turnId) ?? []);
  st = {
    ...st,
    threads: st.threads.map((thread) => {
      if (thread.id !== threadId) return thread;
      const index = thread.msgs.findIndex((msg) => msg.id === msgId);
      if (index < 0) return thread;
      const removedMsgs = { ...(thread.removedMsgs ?? {}) };
      for (const msg of thread.msgs.slice(index)) removedMsgs[msg.id] = at;
      const msgs = thread.msgs.slice(0, index);
      const context = msgs.some(msg => msg.id === thread.context?.throughId) ? thread.context : undefined;
      return { ...thread, msgs, context, removedMsgs, at };
    }),
  };
  void removeTurnAttachments(turnIds);
  commit();
}

/* ---- 工具步骤 ---------------------------------------------------------------- */

export function addStep(threadId: string, msgId: string, step: ChatStepDraft): number {
  let index = -1;
  mapMsgs(threadId, (ms) =>
    ms.map((m) => {
      if (m.id !== msgId) return m;
      const turnId = m.turnId || `turn-${m.id}`;
      const id = step.id || `${turnId}:step:${(m.steps?.length ?? 0) + 1}`;
      const steps: ChatStep[] = [
        ...(m.steps ?? []),
        {
          ...step,
          id,
          callId: step.callId || id,
          attempt: step.attempt || 1,
          startedAt: step.startedAt || new Date().toISOString(),
        },
      ];
      index = steps.length - 1;
      return { ...m, steps };
    })
  );
  commit();
  return index;
}

export function addTurnStep(threadId: string, turnId: string, step: ChatStepDraft): number {
  let index = -1;
  mapMsgs(threadId, (msgs) =>
    msgs.map((msg) => {
      if (msg.role !== "assistant" || msg.turnId !== turnId || msg.state !== "running") return msg;
      const id = step.id || `${turnId}:step:${(msg.steps?.length ?? 0) + 1}`;
      const existing = msg.steps?.findIndex((item) => item.id === id || item.callId === (step.callId || id)) ?? -1;
      if (existing >= 0) {
        index = existing;
        return msg;
      }
      const steps: ChatStep[] = [
        ...(msg.steps ?? []),
        {
          ...step,
          id,
          callId: step.callId || id,
          attempt: step.attempt || 1,
          startedAt: step.startedAt || new Date().toISOString(),
        },
      ];
      index = steps.length - 1;
      return { ...msg, steps };
    })
  );
  if (index >= 0) commit();
  return index;
}

export function patchStep(threadId: string, msgId: string, index: number, patch: Partial<ChatStep>) {
  mapMsgs(threadId, (ms) =>
    ms.map((m) => {
      if (m.id !== msgId || !m.steps?.[index]) return m;
      const steps = m.steps.map((s, i) =>
        i === index
          ? {
              ...s,
              ...patch,
              ...(patch.state && patch.state !== "running" && patch.state !== "pending" && !patch.endedAt
                ? { endedAt: new Date().toISOString() }
                : {}),
            }
          : s
      );
      return { ...m, steps };
    })
  );
  commit();
}

/** Agent 的异步回调只能更新仍属于本轮、仍在运行的执行记录。 */
export function patchTurnStep(
  threadId: string,
  turnId: string,
  index: number,
  patch: Partial<ChatStep>,
): boolean {
  let changed = false;
  mapMsgs(threadId, (msgs) =>
    msgs.map((msg) => {
      if (msg.role !== "assistant" || msg.turnId !== turnId || !msg.steps?.[index]) return msg;
      const current = msg.steps[index];
      const childMayFinish = !!current.runKey && (current.state === "pending" || current.state === "running");
      if (msg.state !== "running" && !childMayFinish) return msg;
      /* 持久终态是 CAS：迟到的进度、重复完成和失败后的成功都不能把事实改回去。 */
      if (current.state !== "pending" && current.state !== "running") return msg;
      changed = true;
      const steps = msg.steps.map((step, i) =>
        i === index
          ? {
              ...step,
              ...patch,
              ...(patch.state && patch.state !== "running" && patch.state !== "pending" && !patch.endedAt
                ? { endedAt: new Date().toISOString() }
                : {}),
            }
          : step
      );
      return { ...msg, steps };
    })
  );
  if (changed) commit();
  return changed;
}

/**
 * 刷新恢复时，服务端 receipt 是工具终态的权威所有者。旧版本可能已经把本地步骤
 * 误写成 canceled；只要 receipt attempt 不旧于本地，就允许同一 callId 原位对账，
 * 但绝不新增第二条步骤或让旧 attempt 覆盖新事实。
 */
export function reconcileTurnStepReceipt(
  threadId: string,
  turnId: string,
  callId: string,
  attempt: number,
  patch: Partial<ChatStep>,
): boolean {
  let changed = false;
  mapMsgs(threadId, (msgs) =>
    msgs.map((msg) => {
      if (msg.role !== "assistant" || msg.turnId !== turnId || !msg.steps?.length) return msg;
      const index = msg.steps.findIndex((step) => step.callId === callId);
      if (index < 0 || attempt < msg.steps[index].attempt) return msg;
      changed = true;
      const steps = msg.steps.map((step, i) => i === index
        ? {
            ...step,
            ...patch,
            attempt,
            ...(patch.state && patch.state !== "running" && patch.state !== "pending" && !patch.endedAt
              ? { endedAt: new Date().toISOString() }
              : {}),
          }
        : step);
      return { ...msg, steps };
    })
  );
  if (changed) commit();
  return changed;
}

/** 返回撤销后确定已经失效的关联链接。 */
export function linksRemovedByUndo(u: StepUndo): ChatLinkRef[] {
  const inferred: ChatLinkRef[] =
    u.kind === "opp-add"
      ? [
          { kind: "opp", id: u.oppId },
          { kind: "studio", id: u.oppId },
        ]
      : u.kind === "story-add"
        ? u.ids.map((id) => ({ kind: "story" as const, id }))
        : u.kind === "tailor" && u.before === null
          ? [{ kind: "studio", id: u.oppId }]
          : [];
  const all = [...inferred, ...(u.removeLinks ?? [])];
  return all.filter((ref, index) => all.findIndex((x) => x.kind === ref.kind && x.id === ref.id) === index);
}

/**
 * 只移除类型和资源 id 都匹配的链接。不能只按 id 删除：更新机会、记录面试轮次或
 * 恢复旧版定制稿时，机会本身仍然存在，它的入口应当保留。
 */
export function dropLinks(threadId: string, msgId: string, refs: ChatLinkRef[]) {
  if (!refs.length) return;
  mapMsgs(threadId, (ms) =>
    ms.map((m) =>
      m.id === msgId
        ? {
            ...m,
            links: (m.links ?? []).filter(
              (link) => !refs.some((ref) => ref.kind === link.kind && ref.id === link.id)
            ),
          }
        : m
    )
  );
  commit();
}

export function addLink(threadId: string, msgId: string, link: ChatLink) {
  mapMsgs(threadId, (ms) =>
    ms.map((m) => {
      if (m.id !== msgId) return m;
      const links = [...(m.links ?? []).filter((l) => !(l.kind === link.kind && l.id === link.id)), link];
      return { ...m, links };
    })
  );
  commit();
}

/** 摆一个要他拍板的问题。同一条消息上只留最后一个——连问两句谁都不知道该答哪个。 */
export function setAsk(threadId: string, msgId: string, ask: ChatAsk) {
  mapMsgs(threadId, (ms) => ms.map((m) => (m.id === msgId ? { ...m, ask } : m)));
  commit();
}

/** 他选了哪一个。选过就固定住，留着看当时怎么定的。 */
export function pickAsk(threadId: string, msgId: string, label: string) {
  mapMsgs(threadId, (ms) =>
    ms.map((m) => (m.id === msgId && m.ask ? { ...m, ask: { ...m.ask, picked: label } } : m))
  );
  commit();
}

/** 落一份计划，或者更新哪几步做完了。 */
export function setPlan(threadId: string, msgId: string, plan: ChatPlan) {
  mapMsgs(threadId, (ms) => ms.map((m) => (m.id === msgId ? { ...m, plan } : m)));
  commit();
}

/* ---- 界面订阅 ---------------------------------------------------------------- */

export function useChat(): ChatState {
  return useSyncExternalStore(subscribe, getChat, getChat);
}

export function useThreads(): ChatThread[] {
  const s = useChat();
  return s.threads;
}

export function useCurrentThread(): ChatThread | null {
  const s = useChat();
  return s.threads.find((t) => t.id === s.cur) ?? null;
}

/** 有内容的线程，新的在前。空线程不算——它是「还没开口」，不是一条对话 */
export function useRealThreads(): ChatThread[] {
  return useThreads().filter((t) => t.msgs.length > 0);
}

/**
 * 一条对话右边那个时间。
 *
 * 放在这儿而不是某个组件里：顶栏的线程列表、招呼页的最近对话、全局搜索里的结果
 * 三处都要写这个时间，各写一份必然写出三种格式。
 *
 * 今天的给到分钟——同一天里开的几条最容易撞名，这时候时刻最有用。昨天以前只给
 * 日子：一行里最贵的是标题的宽度，而「昨天 06:51」这种精度对挑哪条已经没有帮助。
 */
export function threadWhen(iso: string, lang: "zh" | "en"): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const mins = Math.floor((now.getTime() - d.getTime()) / 60000);
  const loc = lang === "zh" ? "zh-CN" : "en-US";
  if (mins < 1) return lang === "zh" ? "刚刚" : "just now";
  if (mins < 60) return lang === "zh" ? `${mins} 分钟前` : `${mins} min ago`;
  /* 英文用 numeric 时制：2-digit 会写成「06:51 AM」，英文里不这么写 */
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString(loc, { hour: lang === "zh" ? "2-digit" : "numeric", minute: "2-digit", hour12: lang === "en" });
  }
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return lang === "zh" ? "昨天" : "Yesterday";
  /* 中文不写「8/3」：斜杠日期在中文界面里容易被读成 3 月 8 日，也不是中文的写法 */
  if (lang === "zh") return `${d.getMonth() + 1}月${d.getDate()}日`;
  return d.toLocaleDateString(loc, { month: "short", day: "numeric" });
}
