/* ============================================================================
   实时会话状态
   ----------------------------------------------------------------------------
   一场面试进行时有三处要看同一份东西：浮层上的答案卡、展开后的驾驶舱、以及架在
   旁边那台手机（第二块屏）。前两处在同一个页面里，第三处是另开的标签页。

   在这之前只有答案卡是真的：驾驶舱的对白流和第二块屏读的都是示例——真开会时把
   手机架起来，上面显示的是一段虚构对话。这个文件把三处并到同一份状态上。

   跨标签页只用浏览器内存里的广播通道，不落盘。面试内容是这个产品里最敏感的东西，
   宁可在不支持广播通道的浏览器上让第二块屏明说「用不了」，也不把它写进磁盘换兼容性。

   计时也统一：原来驾驶舱从 12 秒开始数、第二块屏从 44 秒开始数，两个假起点各跑各的。
   现在共用一个真实开始时刻。
   ============================================================================ */

import { useSyncExternalStore } from "react";
import { secureRandomUuid } from "../lib/secure-id";
import type { Engine, ListenSource, ListenState } from "./listen";
import { canStartNextTurn } from "./turn-control";

export interface LiveTurn {
  speaker: "them" | "you";
  /** q = 判定成在问你、已经去要提词的那句；heard = 只是听到，没去要 */
  kind: "q" | "heard";
  text: string;
  /** 相对会话开始的时刻，mm:ss */
  t: string;
}

export type LiveTurnPhase = "collecting" | "answering";

export interface LiveExchange {
  id: string;
  /** 这一轮当前模型尝试的稳定身份；跨窗投影只展示同一事实，不另造一份任务。 */
  operationId: string;
  question: string;
  answer: string;
  extra: { label: string; text: string }[];
  err: string | null;
  status: "generating" | "ready" | "failed";
  t: string;
}

export interface LiveSnapshot {
  /** 正在面的是哪家 */
  role: string;
  /** 面试官刚问出口的那句 */
  question: string;
  /** 流式回来的回答原文 */
  answer: string;
  /** 追问、怎么接这类追加段 */
  extra: { label: string; text: string }[];
  /** 对白记录，驾驶舱用 */
  turns: LiveTurn[];
  /** 问答按轮次追加；旧答案不会因为下一段声音或下一问被覆盖。 */
  exchanges: LiveExchange[];
  /** 外放时生成答案后进入 answering，明确开始下一问前不再把候选人话语当问题。 */
  turnPhase: LiveTurnPhase;
  busy: boolean;
  err: string | null;
  /** 会话开始的时刻（毫秒）。三处计时共用这一个起点 */
  startedAt: number | null;
  /** 在不在听。原来胶囊上的「聆听中」和波形是纯装饰，现在跟着这个走 */
  listening: ListenState;
  /** 听不成时的原因，界面照实显示 */
  listenErr: string | null;
  /** 哪一挡转写引擎在用 */
  engine: Engine;
  /** 听哪一路：外放 / 系统音频 / 共享标签页 */
  source: ListenSource;
  /**
   * 转写分三层，和 V1 一致：committed 已经问过的、pending 攒着还没问的、
   * interim 识别还没定下来的那半句。三处界面显示同一份。
   */
  committed: string;
  pending: string;
  interim: string;
  /** 出了提词之后又听到话：这是待并进上一问的那段，非空时界面出「并进上一问」条 */
  merge: string;
  /** 0..1 的实时音量，波形跟着它跳 */
  level: number;
}

const EMPTY: LiveSnapshot = {
  role: "",
  question: "",
  answer: "",
  extra: [],
  turns: [],
  exchanges: [],
  turnPhase: "collecting",
  busy: false,
  err: null,
  startedAt: null,
  listening: "off",
  listenErr: null,
  engine: "none",
  source: "speaker",
  committed: "",
  pending: "",
  interim: "",
  merge: "",
  level: 0,
};

let snap: LiveSnapshot = EMPTY;
let version = 0;
const subs = new Set<() => void>();

/* ---- 跨标签页广播 ------------------------------------------------------------ */

const CHANNEL = "gr_live";
export const canBroadcast = typeof BroadcastChannel !== "undefined";

/* 主窗口发、第二块屏收。两边都建同一个通道；广播不会回传给自己，所以不会打环。 */
let bc: BroadcastChannel | null = null;
function channel(): BroadcastChannel | null {
  if (!canBroadcast) return null;
  if (!bc) bc = new BroadcastChannel(CHANNEL);
  return bc;
}

function notify() {
  version++;
  subs.forEach((f) => f());
}

/** 主窗口用：改状态并广播出去。 */
export function setLive(patch: Partial<LiveSnapshot>) {
  snap = { ...snap, ...patch };
  notify();
  channel()?.postMessage(snap);
}

/** 第二块屏用：收到什么显示什么，自己不改、不回发。 */
export function receiveLive(next: LiveSnapshot) {
  /* 同一浏览器里可能还开着升级前的第二块屏。新增字段给默认值，避免旧标签广播一帧
     就把新标签页打崩。 */
  snap = {
    ...EMPTY,
    ...next,
    exchanges: next.exchanges ?? [],
    turnPhase: next.turnPhase ?? "collecting",
  };
  notify();
}

/**
 * 只改本地、不广播。
 * 落地页里嵌的那块演示要让这一屏真的动起来，但它不能占用真会话的通道 ——
 * 万一有人正在另一个标签页面试，落地页一广播就把他的提词冲掉了。
 */
export function setLocalLive(patch: Partial<LiveSnapshot>) {
  snap = { ...snap, ...patch };
  notify();
}

/** 演示回放结束后把状态清干净，同样不广播。 */
export function resetLocalLive() {
  snap = EMPTY;
  notify();
}

/**
 * 第二块屏挂上监听。
 * 一上来先喊一声，让主窗口把当前状态补发过来——否则中途打开第二块屏会一直空着，
 * 直到下一次提问才有内容。
 */
export function listenAsSecondScreen(): () => void {
  const ch = channel();
  if (!ch) return () => {};
  const onMsg = (e: MessageEvent) => {
    if (e.data === "?") return; // 那是别人在要状态，不是状态本身
    receiveLive(e.data as LiveSnapshot);
  };
  ch.addEventListener("message", onMsg);
  ch.postMessage("?");
  return () => ch.removeEventListener("message", onMsg);
}

/** 主窗口挂上应答：第二块屏中途打开时把当前状态补给它。 */
export function serveSecondScreen(): () => void {
  const ch = channel();
  if (!ch) return () => {};
  const onMsg = (e: MessageEvent) => {
    if (e.data === "?") ch.postMessage(snap);
  };
  ch.addEventListener("message", onMsg);
  return () => ch.removeEventListener("message", onMsg);
}

/* ---- 读 --------------------------------------------------------------------- */

export function getLive(): LiveSnapshot {
  return snap;
}

export function useLive(): LiveSnapshot {
  useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => version,
    () => version
  );
  return snap;
}

/* ---- 会话动作 ---------------------------------------------------------------- */

/** mm:ss，相对会话开始。 */
export function stamp(startedAt: number | null): string {
  const ms = startedAt ? Date.now() - startedAt : 0;
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/** 起飞：记下正在面哪家、把计时起点定住。已经在跑就不重置，免得中途改了机会把计时清零。 */
export function startSession(role: string) {
  setLive({ role, startedAt: snap.startedAt ?? Date.now() });
}

export function endSession() {
  snap = EMPTY;
  notify();
  channel()?.postMessage(snap);
}

/** 听的状态变了。 */
export function setListening(listening: ListenState, listenErr: string | null = null) {
  setLive({ listening, listenErr });
}

/** 识别还没定下来的那半句，边说边更新。 */
export function setInterim(interim: string) {
  if (snap.interim !== interim) setLive({ interim });
}

/** 攒一段定下来的转写。FunASR 给的是增量，浏览器转写给的是整句。 */
export function addPending(text: string, incremental: boolean) {
  const sep = !incremental && snap.pending ? " " : "";
  setLive({ pending: snap.pending + sep + text, interim: "" });
}

export function setPending(pending: string) {
  setLive({ pending });
}

/** 放弃当前未确认的转写。手动取消必须把三层缓冲一起清掉，不能污染下一问。 */
export function clearPending() {
  setLive({ pending: "", interim: "", merge: "" });
}

export function setMerge(merge: string) {
  if (snap.merge !== merge) setLive({ merge });
}

export function setEngine(engine: Engine) {
  if (snap.engine !== engine) setLive({ engine });
}

/** 实时音量。这个刷得快，只有变化到肉眼可见才推给界面。 */
export function setLevel(level: number) {
  if (snap.level !== level) setLive({ level });
}

/** 听到一句，但没去要提词（自动模式判成噪声、或手动模式还没按）：只记进对白。 */
export function pushHeard(text: string, speaker: "them" | "you" = "them") {
  const startedAt = snap.startedAt ?? Date.now();
  setLive({
    startedAt,
    turns: [...snap.turns, { speaker, kind: "heard", text, t: stamp(startedAt) }],
  });
}

export function newLiveExchangeId(): string {
  return `live-exchange:${secureRandomUuid()}`;
}

function updateLastExchange(patch: Partial<LiveExchange>): LiveExchange[] {
  if (!snap.exchanges.length) return snap.exchanges;
  return snap.exchanges.map((x, i) => (i === snap.exchanges.length - 1 ? { ...x, ...patch } : x));
}

/**
 * 面试官问了一句：追加新轮次；上一轮完整保留在 exchanges 中。
 * 外放模式把“问题入队”和“锁到候选人回答阶段”放在同一次状态提交里。旧实现分两次写，
 * 任何组件重挂、声源 effect 或跨窗快照夹在中间都可能把锁冲回 collecting。
 */
export function pushQuestion(
  text: string,
  lockCandidate = false,
  identity: { exchangeId: string; operationId: string },
) {
  const startedAt = snap.startedAt ?? Date.now();
  const t = stamp(startedAt);
  const exchange: LiveExchange = {
    id: identity.exchangeId,
    operationId: identity.operationId,
    question: text,
    answer: "",
    extra: [],
    err: null,
    status: "generating",
    t,
  };
  setLive({
    startedAt,
    question: text,
    answer: "",
    extra: [],
    err: null,
    busy: true,
    ...(lockCandidate ? { turnPhase: "answering" as const } : {}),
    // 问出去的那段从「攒着」挪到「已问过」
    committed: (snap.committed ? snap.committed + " " : "") + snap.pending,
    pending: "",
    interim: "",
    merge: "",
    turns: [...snap.turns, { speaker: "them", kind: "q", text, t }],
    exchanges: [...snap.exchanges, exchange].slice(-30),
  });
}

/**
 * 只有明确的“开始听下一问”且当前生成已经收尾，才能重新接收外放问题。
 * 返回 false 时调用方必须保持原锁；不能因为用户着急连点或快捷键重复触发而解锁。
 */
export function startNextQuestion(): boolean {
  const current = snap.exchanges[snap.exchanges.length - 1];
  if (!canStartNextTurn({ phase: snap.turnPhase, busy: snap.busy, answerStatus: current?.status })) return false;
  setLive({ turnPhase: "collecting", pending: "", interim: "", merge: "" });
  return true;
}

/** 用户明确纠正当前问题时原位重做，不制造一条重复历史。 */
export function replaceQuestion(text: string, operationId: string) {
  const startedAt = snap.startedAt ?? Date.now();
  const turns = [...snap.turns];
  let lastQ = -1;
  for (let i = turns.length - 1; i >= 0; i--) {
    if (turns[i].kind === "q") {
      lastQ = i;
      break;
    }
  }
  if (lastQ >= 0) turns[lastQ] = { ...turns[lastQ], text };
  setLive({
    startedAt,
    question: text,
    answer: "",
    extra: [],
    err: null,
    busy: true,
    pending: "",
    interim: "",
    merge: "",
    turns,
    exchanges: updateLastExchange({
      question: text,
      operationId,
      answer: "",
      extra: [],
      err: null,
      status: "generating",
    }),
  });
}

export function updateAnswer(answer: string) {
  setLive({ answer, exchanges: updateLastExchange({ answer, status: "generating" }) });
}

export function updateExtra(extra: { label: string; text: string }[]) {
  setLive({ extra, exchanges: updateLastExchange({ extra }) });
}

export function finishAnswer(answer: string) {
  setLive({ busy: false, answer, exchanges: updateLastExchange({ answer, status: "ready", err: null }) });
}

export function failAnswer(err: string) {
  setLive({ busy: false, err, exchanges: updateLastExchange({ err, status: "failed" }) });
}
