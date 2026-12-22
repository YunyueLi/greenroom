import { jobPostingText } from "./job-text";
import { fnv1aBase36 } from "./hash";
/* ============================================================================
   一轮对话怎么跑
   ----------------------------------------------------------------------------
   循环很短：问模型 → 它要么说话，要么先调几件工具再说话 → 工具结果塞回去再问一遍，
   直到它不再要工具。正文边出边落在那条助手消息上，工具调用逐条落成步骤行。

   几处是踩过的：

   · 上下文是整条线程，不是这一句。「那第二个呢」「再短一点」能接上，靠的就是这个。
     太长的线程整理成持久检查点与近期完整消息，原始记录独立保存。
   · 托管 Agent 只有这一套带工具的生产生命周期。供应商能力不匹配必须明确失败并由
     服务端路由修复，不能静默切到另一条缺少工具事实、收据和副作用约束的兼容路径。
   · 一轮最多改工作台三次、最多来回六轮。模型跑偏时这是止损线。
   · 用户按停止 = abort。中断不算失败，不写错误，把已经出来的半段留着。
   ============================================================================ */

import { conversationHistory, prepareConversationContext, contextDigest } from "./conversation-context";
import { readAssistantMemory } from "./assistant-memory";
import { stringifyCloudJson } from "./cloud-json";
import { ApiError, beginHostedUserOperation, completeHostedUserOperation, sleep, type TimeoutPhase } from "./api";
import { errText, errTag, errRoute } from "./err-text";
import {
  agentRound,
  cancelRemoteOperation,
  operationStatuses,
  type AgentCall,
  type AgentMsg,
} from "./gen";
import { screenList, personaList, focusList, roundList } from "./agent-tools";
import { toolByName, toolset, undoStep, type Tool, type ToolResult } from "./agent-tools";
import { getWorkspace, getUserVersion, flushSave, resumeDigest } from "../data/store";
import { getCloud } from "./auth";
import { syncLatest } from "./sync";
import { readPref } from "../components/shell/app-context";
import {
  beginTurn,
  saveContextCheckpoint,
  addTurnStep,
  addLink,
  setAsk,
  setPlan,
  appendTurnText,
  finishTurn,
  patchTurnStep,
  reconcileTurnStepReceipt,
  patchRunningTurn,
  reconcileInterruptedTurn,
  markTurnRecoveryUnavailable,
  reconcileRunningTurn,
  resumeInterruptedTurn,
  retryFailedTurn,
  recordTurnOperation,
  recordTurnParentOperation,
  requestTurnCancellation,
  settleTurnCancellation,
  pendingTurnCancellations,
  turnCanExecute,
  assistantTurn,
  removeThread as removeThreadState,
  truncateFrom as truncateFromState,
  subscribe as subscribeChat,
  getChat,
  newThread,
  newTurnId,
  type ChatMsg,
  type ChatFile,
  type ChatThread,
  type ChatWorkflowId,
  chatFileName,
} from "../data/chat";
import { rememberFiles, rememberThreadFiles, recentFiles, type Attachment } from "./attach";
import {
  loadTurnAttachmentReads,
  recoverTurnAttachments,
  saveTurnAttachmentRead,
  saveTurnAttachments,
} from "./attachment-vault";
import { redactToolNames, toolNameStreamRedactor } from "./tool-name-redact";
import { findLinks } from "./linkify";
import { resolveAgentWorkflow, restoreAgentWorkflow, runAgentWorkflow, type WorkflowToolCall, type AgentWorkflowPlan } from "./agent-workflows";
import {
  claimToolExecution,
  finishToolExecution,
  prepareToolExecution,
  renewToolExecution,
  toolReceiptStatuses,
  type ToolExecutionLease,
  type ToolReceiptStatus,
} from "./tool-receipts";
import { runToolEffectSchedule } from "./tool-scheduler";
import type { JobHit } from "./job-sources";

type T = (key: string, vars?: Record<string, string | number>) => string;

/** 一轮里最多来回几次。到顶了就让它用现有材料把话说完 */
const MAX_ROUNDS = 6;
/** 一轮里最多改工作台几次 */
const MAX_WRITES = 3;
/** 一条用户操作从读附件到最后一次工具/模型往返的绝对上限。子请求自己的 idle
 * 超时只负责发现卡死；这里负责保证整条任务不会靠多轮调用无限续命。 */
const TURN_DEADLINE_MS = 900_000;

/* 提示词与工具说明都搬去了 prompts/tasks.json，由服务端渲染（见 lib/gen.ts 的
   agentRound、docs/prompt-registry.md）。这里只留循环、上下文取舍和工具的执行。 */

/** 一句话说清他现在有什么，让模型知道该不该去读。细节它自己调工具要 */
function situation(): string {
  const w = getWorkspace();
  const opps = w.opportunities.filter((o) => !o.sample);
  const stories = w.stories.filter((s) => !s.sample);
  const hasResume = !!resumeDigest().trim();
  const live = opps.filter((o) => o.stage !== "closed");
  return [
    `他现在的工作台：简历${hasResume ? "有" : "没有"}，机会 ${opps.length} 条`,
    live.length && live.length !== opps.length ? `（在跟进 ${live.length} 条）` : "",
    `，经历 ${stories.length} 条。`,
    opps.length ? `机会有：${opps.slice(0, 12).map((o) => [o.company, o.role].filter(Boolean).join(" / ")).join("、")}。` : "",
  ]
    .filter(Boolean)
    .join("");
}

/* ---- 上下文 ------------------------------------------------------------------ */

/** Shared context projection is also exposed to lifecycle regression tests. */
export const __history = (msgs: ChatMsg[], skipId: string) => conversationHistory(msgs, skipId).map(item => item.message);

async function turnHistory(threadId: string, turnId: string, msgId: string, signal: AbortSignal, userOperationId = turnId, requestBudget = MAX_ROUNDS - 2) {
  let requests = 0;
  const thread = getChat().threads.find(item => item.id === threadId);
  if (!thread) throw new ApiError("bad-reply", "Conversation no longer exists");
  const messages = await prepareConversationContext(thread, msgId, {
    signal,
    compact: async (input, digest) => {
      if (++requests > requestBudget) throw new ApiError("bad-reply", "Conversation compaction budget exhausted");
      const operationId = `${userOperationId}:compact:${(await contextDigest({ digest, input })).slice(0, 24)}`;
      recordTurnOperation(threadId, turnId, operationId);
      const result = await agentRound([{ role: "user", content: JSON.stringify(input) }], [], {
        agent: "compact", signal, operationId, userOperationId,
      });
      return result.text;
    },
    save: async (checkpoint) => {
      signal.throwIfAborted();
      if (!turnCanExecute(threadId, turnId)) throw new DOMException("Stopped", "AbortError");
      const current = getChat().threads.find(item => item.id === threadId);
      const rows = conversationHistory(current?.msgs ?? [], msgId);
      const end = rows.findIndex(item => item.id === checkpoint.throughId);
      if (end < 0 || await contextDigest(rows.slice(0, end + 1)) !== checkpoint.digest) {
        throw new ApiError("bad-reply", "Conversation changed during compaction");
      }
      signal.throwIfAborted();
      const latest = getChat().threads.find(item => item.id === threadId);
      if (!turnCanExecute(threadId, turnId) || stringifyCloudJson(conversationHistory(latest?.msgs ?? [], msgId).slice(0, end + 1))
        !== stringifyCloudJson(rows.slice(0, end + 1))) throw new ApiError("bad-reply", "Conversation changed during compaction");
      saveContextCheckpoint(threadId, checkpoint);
    },
  });
  const memory = readAssistantMemory();
  return { messages: [{ role: "user" as const, content: JSON.stringify({ saved_user_memory: memory }) }, ...messages], requests };
}

/** 只恢复可持久的文本附件；原图从未写入对话存档。 */
export function recoverTextAttachments(files: ChatMsg["files"]): Attachment[] {
  return (files ?? []).flatMap((file) => {
    if (typeof file === "string" || file.text == null) return [];
    return [{ name: file.name, text: file.text, ...(file.thumbnail ? { preview: file.thumbnail } : {}) }];
  });
}

/* ---- 跑一轮 ------------------------------------------------------------------ */

interface ActiveTurn {
  threadId: string;
  turnId: string;
  msgId: string;
  controller: AbortController;
  /** 页面按钮任务的计费父身份可能不同于 turnId；停止必须取消真实父操作。 */
  operationId?: string;
}

/** 执行身份按 turnId 保存；threadId 只负责找到“当前这一轮”，绝不能直接清理控制器。 */
const runningByTurn = new Map<string, ActiveTurn>();
const activeByThread = new Map<string, string>();
const cancelingOperations = new Map<string, Promise<boolean>>();

function waitForCancellationTask(task: Promise<boolean>, signal?: AbortSignal): Promise<boolean> {
  if (!signal) return task;
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<boolean>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    void task.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

interface ModelRetryCheckpoint {
  operationId: string;
  userOperationId: string;
  messages: AgentMsg[];
  tools: string[];
  input: Record<string, string>;
  disabled?: string[];
}

/** Exact failed model request lives only in this page's memory; it is never synced or written to D1. */
const retryByTurn = new Map<string, ModelRetryCheckpoint>();

function modelRoundForParent(operationId: string, parentId: string): number {
  const prefix = `${parentId}:agent:`;
  if (!operationId.startsWith(prefix)) return 0;
  const suffix = operationId.slice(prefix.length);
  return /^\d+$/.test(suffix) ? Number(suffix) : 0;
}

function recoveryParentForOperation(turnId: string, operationId: string): string | undefined {
  const prefix = `${turnId}:delivery:`;
  if (!operationId.startsWith(prefix)) return undefined;
  const remainder = operationId.slice(prefix.length);
  const separator = remainder.indexOf(":agent:");
  const generation = separator < 0 ? remainder : remainder.slice(0, separator);
  return /^\d+$/.test(generation) ? `${prefix}${generation}` : undefined;
}

/**
 * 有精确请求 checkpoint 时复用失败父操作；刷新丢失 checkpoint 或正文交付丢失后，
 * 恢复计算必须使用新的隐藏父身份。服务端 request hash 不能因为客户端重构了上下文
 * 而被放宽。可见 user/assistant/turn 与工具 receipt 始终不变。
 */
export function deriveRetryExecutionIdentity(opts: {
  turnId: string;
  operationIds?: string[];
  error?: string;
  checkpointOperationId?: string;
  checkpointUserOperationId?: string;
  persistedUserOperationId?: string;
  /** false 表示页面已丢失精确请求，不得把重构后的上下文冒充原计算。 */
  requestCheckpointAvailable: boolean;
}): { userOperationId: string; operationId: string; modelRound: number; deliveryRecovery: boolean } {
  const ids = opts.operationIds ?? [];
  const deliveryRecovery = opts.error === "gr-err:private-recovery:"
    || (opts.requestCheckpointAvailable === false && ids.some((id) => /:agent:\d+$/.test(id)));
  if (deliveryRecovery) {
    const generations = [
      ...ids.map((id) => recoveryParentForOperation(opts.turnId, id)),
      opts.checkpointUserOperationId,
      opts.persistedUserOperationId,
    ].flatMap((parent) => {
      const prefix = `${opts.turnId}:delivery:`;
      const generation = parent?.startsWith(prefix) ? parent.slice(prefix.length) : "";
      return /^\d+$/.test(generation) ? [Number(generation)] : [];
    });
    const generation = Math.max(0, ...generations) + 1;
    const userOperationId = `${opts.turnId}:delivery:${generation}`;
    return {
      userOperationId,
      operationId: `${userOperationId}:agent:1`,
      modelRound: 1,
      deliveryRecovery: true,
    };
  }

  const lastOperationId = ids.at(-1);
  const inferredRecoveryParent = lastOperationId
    ? recoveryParentForOperation(opts.turnId, lastOperationId)
    : undefined;
  const userOperationId = opts.checkpointUserOperationId || opts.persistedUserOperationId || inferredRecoveryParent || opts.turnId;
  const rounds = ids.map((id) => modelRoundForParent(id, userOperationId));
  const maxRound = Math.max(0, ...rounds);
  /* 精确请求仍在时先用最后一个同父模型操作，是否允许重开由 Worker 的 failed CAS
     决定。无精确请求的刷新恢复已经在上方派生新的 delivery，不冒充同父下一轮。 */
  const reusable = [...ids].reverse().find((id) => modelRoundForParent(id, userOperationId) > 0);
  const operationId = opts.checkpointOperationId || reusable || `${userOperationId}:agent:${maxRound + 1}`;
  return {
    userOperationId,
    operationId,
    modelRound: Math.max(maxRound, modelRoundForParent(operationId, userOperationId)),
    deliveryRecovery: false,
  };
}

function activateTurn(active: ActiveTurn): () => void {
  const previousId = activeByThread.get(active.threadId);
  if (previousId && previousId !== active.turnId) {
    /* stopTurn 在返回前先完成本地终态并释放当前槽位，新问题不等待网络取消。 */
    stopTurn(active.threadId, previousId);
  }
  runningByTurn.set(active.turnId, active);
  activeByThread.set(active.threadId, active.turnId);
  /* storage 合并与本页更新都走 chat 订阅。因此另一标签页持久化停止意图后，
     真正持有请求的生产页会立即中断，不再只是两页的气泡看起来一样。 */
  const stopFromSharedState = () => {
    const msg = assistantTurn(active.threadId, active.turnId);
    if (msg?.cancelIntent?.state !== "pending" || active.controller.signal.aborted) return;
    const reason = msg.cancelIntent.reason === "timeout"
      ? new DOMException("assistant turn deadline exceeded", "TimeoutError")
      : new DOMException("reconciling persisted stop", "ReconcileStop");
    active.controller.abort(reason);
  };
  const unsubscribe = subscribeChat(stopFromSharedState);
  stopFromSharedState();
  return () => {
    unsubscribe();
    if (runningByTurn.get(active.turnId)?.controller === active.controller) runningByTurn.delete(active.turnId);
    if (activeByThread.get(active.threadId) === active.turnId) activeByThread.delete(active.threadId);
  };
}

/** 工作流也只能经过注册工具执行器，和模型发出的调用共享同一套步骤、撤销与错误口径。 */
async function dispatchWorkflowTool(
  threadId: string,
  turnId: string,
  msgId: string,
  call: WorkflowToolCall,
  signal: AbortSignal,
  t: T,
  userOperationId = turnId,
): Promise<ToolResult> {
  const tool = toolByName(call.name);
  if (!tool) return { content: t("agent_internal_action"), missed: true };
  const executed = await runOne(
    threadId,
    turnId,
    msgId,
    tool,
    { id: `${turnId}:workflow:${call.id}`, name: call.name, args: JSON.stringify(call.args) },
    callSig(call.name, call.args),
    call.args,
    new Map(),
    new Map(),
    signal,
    t,
    userOperationId,
  );
  return executed.result;
}

async function selectTurnWorkflow(
  threadId: string, turnId: string, question: string, messages: ChatMsg[],
  signal: AbortSignal, userOperationId = turnId,
): Promise<{ plan: AgentWorkflowPlan | null; intentRead: boolean }> {
  // A URL-only plan cannot carry the conversation's files or earlier document.
  // Keep these requests in the full context/tool loop, even if a URL is repeated.
  if (messages.some(item => item.role === "user" && (
    item.files?.length || (item.turnId !== turnId && !jobPostingText(question) && jobPostingText(item.text))
  ))) return { plan: null, intentRead: false };
  const request = (text: string) => ({
    question: text,
    urls: findLinks(text).filter((link) => link.kind === "url")
      .map((link) => ({ href: link.href, start: link.start })),
  });
  let intentRead = false;
  const plan = await resolveAgentWorkflow({
    ...request(question),
    previous: messages.filter((item) => item.role === "user" && item.turnId !== turnId)
      .slice(-6).map((item) => request(item.text)),
  }, async (input) => {
    intentRead = true;
    const operationId = `${userOperationId}:workflow-intent`;
    recordTurnOperation(threadId, turnId, operationId);
    const decision = await agentRound([{ role: "user", content: JSON.stringify(input) }], [], {
      agent: "workflow_intent", signal, operationId, userOperationId,
    });
    try { return JSON.parse(decision.text); }
    catch { throw new ApiError("bad-reply", "Invalid workflow intent"); }
  });
  return { plan, intentRead };
}

async function executeTurnWorkflow(
  plan: AgentWorkflowPlan, threadId: string, turnId: string, msgId: string,
  signal: AbortSignal, t: T, userOperationId = turnId,
): Promise<void> {
  patchRunningTurn(threadId, turnId, {
    workflowId: plan.id, workflowUrls: plan.calls.map((call) => String(call.args.url)),
    workflowJd: typeof plan.calls[0]?.args.jd === "string" ? plan.calls[0].args.jd : undefined,
  }, true);
  await runAgentWorkflow(plan, {
    signal,
    execute: (call) => dispatchWorkflowTool(threadId, turnId, msgId, call, signal, t, userOperationId),
  });
  patchRunningTurn(threadId, turnId, { text: "" });
  appendReceiptCheck(threadId, turnId, t);
  await completeHostedUserOperation({ operationId: userOperationId, userOperationId }, signal);
}

function turnOperationIdentity(threadId: string, turnId: string): {
  operationId: string;
  userOperationId: string;
  reason: "user" | "timeout";
} | null {
  const msg = assistantTurn(threadId, turnId);
  if (msg?.cancelIntent?.state !== "pending") return null;
  const active = runningByTurn.get(turnId);
  const operationId = msg.operationIds?.at(-1) || active?.operationId || msg.userOperationId || turnId;
  const userOperationId = msg.userOperationId
    || active?.operationId
    || recoveryParentForOperation(turnId, operationId)
    || (modelRoundForParent(operationId, turnId) > 0 ? turnId : operationId);
  return { operationId, userOperationId, reason: msg.cancelIntent.reason };
}

/**
 * 取消是一个可恢复工作流，不是 keepalive 的一次尽力而为。网络丢失、202 或短暂故障只会
 * 保留 pending 并重试；只有 Worker 回传父操作已终止且账务不再 pending 才确认。
 */
export function reconcilePendingTurnCancellation(
  threadId: string,
  turnId: string,
  signal?: AbortSignal,
): Promise<boolean> {
  const identity = turnOperationIdentity(threadId, turnId);
  if (!identity) return Promise.resolve(true);
  const key = `${threadId}:${turnId}:${identity.userOperationId}`;
  const existing = cancelingOperations.get(key);
  if (existing) return waitForCancellationTask(existing, signal);
  const task = (async () => {
    /* stopTurn 的同步栈只负责持久化终态和中断生产者。远端鉴权、序列化与 fetch 全部
       让到下一微任务，避免测试桩或浏览器实现里的同步准备工作拖慢“停止”按钮返回；
       也保证 single-flight 先入表，再有机会完成并由 finally 正确删除。 */
    await Promise.resolve();
    let attempt = 0;
    for (;;) {
      if (signal?.aborted) throw signal.reason;
      try {
        const result = await cancelRemoteOperation(
          identity.operationId,
          identity.userOperationId,
          turnId,
          signal,
          identity.reason,
        );
        if (result.ok && result.state !== "running" && !result.billing_pending) {
          settleTurnCancellation(threadId, turnId, result.state);
          return true;
        }
      } catch (error) {
        if (signal?.aborted) throw signal.reason;
        if (error instanceof ApiError && !new Set(["offline", "overloaded", "operation-running"]).has(error.kind)) {
          /* 登录过期等需要外部状态的问题保留 pending；下次登录/聚焦后会重进。 */
          return false;
        }
      }
      attempt += 1;
      await sleep(Math.min(30_000, 400 * 2 ** Math.min(attempt, 6)), signal);
    }
  })().finally(() => {
    if (cancelingOperations.get(key) === task) cancelingOperations.delete(key);
  });
  cancelingOperations.set(key, task);
  return waitForCancellationTask(task, signal);
}

export async function settlePendingTurnCancellations(signal?: AbortSignal, threadId?: string): Promise<boolean> {
  for (const pending of pendingTurnCancellations(threadId)) {
    if (!await reconcilePendingTurnCancellation(pending.threadId, pending.turnId, signal)) return false;
  }
  return true;
}

/**
 * 应用级取消恢复器。它不依赖当前打开哪条会话：启动、跨标签同步、恢复联网和重新聚焦
 * 都会扫描全部 pending 取消，页面卸载则中断本页的对账。这样 A 会话停止后即使用户
 * 切到 B 再刷新，A 的服务端预留也仍会继续收口。
 */
export function installPendingCancellationRecovery(): () => void {
  const controller = new AbortController();
  let scheduled = false;
  let running = false;
  let rerun = false;

  const reconcile = () => {
    if (controller.signal.aborted) return;
    if (running) {
      rerun = true;
      return;
    }
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (controller.signal.aborted) return;
      running = true;
      void settlePendingTurnCancellations(controller.signal)
        .catch(() => {
          /* 持久 pending 仍是权威事实；联网或聚焦后会再次进入同一恢复器。 */
        })
        .finally(() => {
          running = false;
          if (rerun) {
            rerun = false;
            reconcile();
          }
        });
    });
  };

  const unsubscribe = subscribeChat(reconcile);
  const visible = () => {
    if (typeof document === "undefined" || document.visibilityState === "visible") reconcile();
  };
  if (typeof window !== "undefined") {
    window.addEventListener("online", reconcile);
    window.addEventListener("focus", reconcile);
  }
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", visible);
  reconcile();

  return () => {
    unsubscribe();
    controller.abort(new DOMException("application cancellation recovery stopped", "AbortError"));
    if (typeof window !== "undefined") {
      window.removeEventListener("online", reconcile);
      window.removeEventListener("focus", reconcile);
    }
    if (typeof document !== "undefined") document.removeEventListener("visibilitychange", visible);
  };
}

export function stopTurn(threadId: string, turnId?: string): void {
  const id = turnId || activeByThread.get(threadId);
  if (!id) return;
  const active = runningByTurn.get(id);
  const message = getChat().threads
    .find((thread) => thread.id === threadId)?.msgs
    .find((msg) => msg.role === "assistant" && msg.turnId === id);
  /* 同步而来的运行中轮次没有本标签页的 AbortController，但它仍然必须能停止。只有
     turn/thread 不匹配或本地也没有可取消的运行中投影时才拒绝；否则使用消息里已经
     持久化的稳定操作身份完成同一套本地终态与服务端取消。 */
  if (active && active.threadId !== threadId) return;
  if (!active && message?.state !== "running") return;
  /* 停止是本地用户意图：先把唯一可见投影原子收成 canceled，再断开生产者。后续
     append/step/finish 都受 running CAS 保护，因此远端晚到正文不会污染已停止的轮次。 */
  requestTurnCancellation(threadId, id, "user");
  retryByTurn.delete(id);
  if (active && runningByTurn.get(id)?.controller === active.controller) runningByTurn.delete(id);
  if (activeByThread.get(threadId) === id) activeByThread.delete(threadId);
  active?.controller.abort(new DOMException("reconciling server stop", "ReconcileStop"));
  void reconcilePendingTurnCancellation(threadId, id);
}

/**
 * 删除会话、修改提问和重新回答都会移除本地唯一的执行身份。历史记录只能在所涉及的
 * 运行中操作已停止且服务端账务终态确认后再改；否则删掉气泡反而会让隐藏请求失去恢复
 * 入口，继续执行工具或占用额度。
 */
async function settleTurnsBeforeHistoryMutation(threadId: string, turnIds: string[]): Promise<boolean> {
  const ids = [...new Set(turnIds.filter(Boolean))];
  for (const turnId of ids) {
    const message = assistantTurn(threadId, turnId);
    if (!message || message.cancelIntent?.state === "pending") continue;
    if (message.state === "running") {
      stopTurn(threadId, turnId);
    } else if (message.state === "interrupted") {
      requestTurnCancellation(threadId, turnId, "user");
      const active = runningByTurn.get(turnId);
      if (activeByThread.get(threadId) === turnId) activeByThread.delete(threadId);
      if (active) runningByTurn.delete(turnId);
      active?.controller.abort(new DOMException("reconciling server stop", "ReconcileStop"));
      void reconcilePendingTurnCancellation(threadId, turnId);
    }
  }
  for (const turnId of ids) {
    const message = assistantTurn(threadId, turnId);
    if (message?.cancelIntent?.state === "pending") {
      if (!await reconcilePendingTurnCancellation(threadId, turnId)) return false;
    }
    const settled = assistantTurn(threadId, turnId);
    if (settled?.state === "running" || settled?.state === "canceling" || settled?.cancelIntent?.state === "pending") {
      return false;
    }
  }
  return true;
}

/** 截断前先收口被移除的所有执行身份；失败时保留原历史，供联网或登录后继续恢复。 */
export async function truncateFromSafely(threadId: string, msgId: string): Promise<boolean> {
  const thread = getChat().threads.find((item) => item.id === threadId);
  const index = thread?.msgs.findIndex((message) => message.id === msgId) ?? -1;
  if (!thread || index < 0) return false;
  const turnIds = thread.msgs.slice(index)
    .map((message) => message.turnId)
    .filter((turnId): turnId is string => !!turnId);
  if (!await settleTurnsBeforeHistoryMutation(threadId, turnIds)) return false;
  const latest = getChat().threads.find((item) => item.id === threadId);
  if (!latest?.msgs.some((message) => message.id === msgId)) return false;
  truncateFromState(threadId, msgId);
  return true;
}

/** 会话删除同样先完成停止与账务对账，不能把仍在运行的 turn 变成不可见孤儿。 */
export async function removeThreadSafely(threadId: string): Promise<boolean> {
  const thread = getChat().threads.find((item) => item.id === threadId);
  if (!thread) return false;
  const turnIds = thread.msgs
    .map((message) => message.turnId)
    .filter((turnId): turnId is string => !!turnId);
  if (!await settleTurnsBeforeHistoryMutation(threadId, turnIds)) return false;
  if (!getChat().threads.some((item) => item.id === threadId)) return false;
  removeThreadState(threadId);
  return true;
}

export function timeoutTurn(threadId: string, turnId: string, phase: TimeoutPhase = "turn"): void {
  const active = runningByTurn.get(turnId);
  requestTurnCancellation(
    threadId,
    turnId,
    "timeout",
    errTag(new ApiError("timeout", "assistant turn deadline exceeded", undefined, phase)),
  );
  active?.controller.abort(new DOMException("assistant turn deadline exceeded", "TimeoutError"));
  void reconcilePendingTurnCancellation(threadId, turnId);
}

function abortTurnForTimeout(
  threadId: string,
  turnId: string,
  controller: AbortController,
  message: string,
  phase: TimeoutPhase = "turn",
): void {
  timeoutTurn(threadId, turnId, phase);
  /* retry 在清理旧 cancel intent 之前尚未登记为 active。定时器仍必须中断它自己的
     控制器，不能依赖 runningByTurn 恰好已经装好。 */
  if (!controller.signal.aborted) controller.abort(new DOMException(message, "TimeoutError"));
}

function isTimeoutFailure(error: unknown, signal: AbortSignal): boolean {
  return (signal.reason instanceof Error && signal.reason.name === "TimeoutError")
    || (error instanceof ApiError && error.kind === "timeout")
    || (error instanceof Error && error.name === "TimeoutError");
}

function timeoutPhase(error: unknown): TimeoutPhase {
  return error instanceof ApiError && error.kind === "timeout" && error.timeoutPhase
    ? error.timeoutPhase
    : "turn";
}

/**
 * 唯一的远端轮次恢复入口。运行中请求丢失、页面刷新和多标签页接管都读取同一批服务端
 * operation / receipt 事实；固定等待时长、当前连接异常和本地缓存都不能创造终态。
 */
export async function reconcileRemoteTurn(
  thread: ChatThread,
  msg: ChatMsg,
  t: T,
  lang: "zh" | "en",
): Promise<"completed" | "terminal" | "pending"> {
  if (!msg.turnId) return "pending";
  if (!msg.operationIds?.length && msg.workflowId) {
    return resumeInterruptedWorkflowTurn(thread.id, msg.turnId, msg.workflowId, t, lang);
  }
  if (!msg.operationIds?.length && !msg.userOperationId) return "pending";
  const statusIds = [...new Set([...(msg.operationIds ?? []), ...(msg.userOperationId ? [msg.userOperationId] : [])])];
  const statuses = await operationStatuses(statusIds);
  const byId = new Map(statuses.map((status) => [status.operation_id, status]));
  let parent = msg.userOperationId ? byId.get(msg.userOperationId) : undefined;
  if (parent?.endpoint === "parent") {
    if (parent.state === "running" && new Set(["jd", "resume_vision", "job"]).has(parent.parent_kind || "")) {
      try {
        await completeHostedUserOperation(
          { operationId: msg.userOperationId!, userOperationId: msg.userOperationId! },
        );
        parent = (await operationStatuses([msg.userOperationId!]))[0];
      } catch (error) {
        if (error instanceof ApiError && error.kind === "operation-running") return "pending";
        throw error;
      }
    }
    if (parent?.state === "running") {
      return msg.workflowId
        ? resumeInterruptedWorkflowTurn(thread.id, msg.turnId, msg.workflowId, t, lang)
        : "pending";
    }
    if (parent?.state === "canceled") {
      if (parent.billing_pending) return "pending";
      reconcileInterruptedTurn(thread.id, msg.turnId, "canceled");
      return "terminal";
    }
    if (parent?.state === "failed") {
      if (parent.billing_pending) return "pending";
      reconcileInterruptedTurn(thread.id, msg.turnId, "failed");
      return "terminal";
    }
    if (parent?.state === "completed") {
      if (parent.billing_state !== "settled" && parent.billing_state !== "exempt") return "pending";
      const deliveredPlan = msg.workflowUrls ? restoreAgentWorkflow(msg.workflowUrls, msg.workflowJd) : null;
      if (msg.workflowId && deliveredPlan && msg.text && deliveredPlan.calls.every((call) =>
        msg.steps?.some((step) => step.callId === `${msg.turnId}:workflow:${call.id}`
          && (step.state === "done" || step.state === "missed" || step.state === "canceled")))) {
        reconcileInterruptedTurn(thread.id, msg.turnId, "completed");
        return "completed";
      }
      /* 计费终态只证明模型完成。JD、写作或视觉任务同样可能在 complete 与本地成品
         保存之间刷新，不能从父状态推导业务已交付。没有成品证据时原位明确恢复失败。 */
      reconcileInterruptedTurn(thread.id, msg.turnId, "failed", "", "gr-err:private-recovery:");
      return "terminal";
    }
  } else if (!msg.operationIds?.length && parent?.state === "not-found") {
    reconcileInterruptedTurn(thread.id, msg.turnId, "failed");
    return "terminal";
  }
  const ordered = (msg.operationIds ?? []).map((id) => byId.get(id)).filter((status) => status?.endpoint !== "parent");
  if (!ordered.length || ordered.some((status) => status?.state === "running" || status?.state === "settling")) {
    return "pending";
  }
  const latest = ordered[ordered.length - 1];
  if (latest?.state === "not-found") {
    reconcileInterruptedTurn(thread.id, msg.turnId, "failed");
    return "terminal";
  }
  if (latest?.state === "canceled") {
    if (latest.billing_pending) return "pending";
    reconcileInterruptedTurn(thread.id, msg.turnId, "canceled");
    return "terminal";
  }
  if (latest?.state === "failed") {
    if (latest.billing_pending) return "pending";
    reconcileInterruptedTurn(thread.id, msg.turnId, "failed");
    return "terminal";
  }
  if (latest?.state !== "completed") {
    reconcileInterruptedTurn(thread.id, msg.turnId, "failed");
    return "terminal";
  }
  if (latest.billing_state !== "settled" && latest.billing_state !== "exempt") return "pending";
  /* 哈希和字符数只能证明服务端曾产生某段内容，不能证明当前浏览器拿到的是同一段完整
     正文。Interrupted 说明本地没有收到完整结束证据，因此任何元数据都不得猜成成功。 */
  reconcileInterruptedTurn(thread.id, msg.turnId, "failed", "", "gr-err:private-recovery:");
  return "terminal";
}

/**
 * “重新回答”和“修改提问”必须在删除旧 turn 前取回本机私密附件。返回 null 表示原
 * 消息里有图片、但完整原件已经不可恢复；调用方此时必须保留原历史，不能只拿缩略图
 * 或纯文字悄悄重跑。
 */
export async function recoverTurnReplayInput(
  turnId: string,
  files: ChatMsg["files"],
): Promise<{ attachments: Attachment[]; attachmentReads: Record<string, string> } | null> {
  const [attachments, attachmentReads] = await Promise.all([
    recoverTurnAttachments(turnId, files),
    loadTurnAttachmentReads(turnId),
  ]);
  const recoveredImages = new Set(attachments.filter((file) => !!file.image).map((file) => file.name));
  const missingImage = (files ?? []).some((file) =>
    typeof file !== "string" && file.text == null && !recoveredImages.has(file.name)
  );
  return missingImage ? null : { attachments, attachmentReads };
}

/**
 * 失败提示上的“重试”始终继续原可见 turn。精确 checkpoint 尚在的补额场景复用失败
 * 父操作与 operationId；刷新丢失请求或已完成但正文未送达，则在原 turn 下建立新
 * delivery 父操作重新计算。已有工具结果由 receipt 证明终态，并由 tool+args hash
 * 阻止模型换 callId 后重复副作用。
 */
export async function retryTurn(
  threadId: string,
  turnId: string,
  t: T,
  lang: "zh" | "en",
): Promise<boolean> {
  const before = getChat().threads.find((thread) => thread.id === threadId);
  const assistant = before?.msgs.find((msg) => msg.role === "assistant" && msg.turnId === turnId);
  const user = before?.msgs.find((msg) => msg.role === "user" && msg.turnId === turnId);
  if (!before || !assistant || !user || (assistant.state !== "failed" && assistant.state !== "interrupted")) return false;

  const ac = new AbortController();
  const deadline = setTimeout(
    () => abortTurnForTimeout(threadId, turnId, ac, "assistant retry deadline exceeded"),
    TURN_DEADLINE_MS,
  );
  if (assistant.cancelIntent?.state === "pending") {
    try {
      if (!await reconcilePendingTurnCancellation(threadId, turnId, ac.signal)) {
        clearTimeout(deadline);
        return false;
      }
    } catch {
      clearTimeout(deadline);
      return false;
    }
  }

  let receipts: ToolReceiptStatus[] = [];
  const completedSteps = (assistant.steps ?? []).filter((step) => step.state === "done");
  if (completedSteps.length) {
    try {
      receipts = await toolReceiptStatuses(turnId);
    } catch {
      clearTimeout(deadline);
      return false;
    }
    if (completedSteps.some((step) => !receipts.some((receipt) =>
      receipt.call_id === step.callId && receipt.state === "completed"
    ))) {
      clearTimeout(deadline);
      return false;
    }
  }

  const [restoredFiles, restoredImageReads] = await Promise.all([
    recoverTurnAttachments(turnId, user.files),
    loadTurnAttachmentReads(turnId),
  ]);
  const restoredImageNames = new Set(restoredFiles.filter((file) => file.image).map((file) => file.name));
  const missingPersistedImage = (user.files ?? []).some((file) =>
    typeof file !== "string" && file.text == null && !restoredImageNames.has(file.name)
  );
  if (missingPersistedImage) {
    /* 图片原件只保存在当前账号的本机私密附件仓。仓库不可用或已清除时，不能拿聊天
       缩略图冒充原图继续收费重试，也不能悄悄丢掉图片只重跑文字问题。 */
    markTurnRecoveryUnavailable(threadId, turnId);
    clearTimeout(deadline);
    return false;
  }

  const cachedCheckpoint = retryByTurn.get(turnId);
  // A user memory edit invalidates an exact request too. Existing delivery recovery creates
  // a fresh request identity; never resend deleted memory under the old request hash.
  const savedMemoryMessage = cachedCheckpoint?.messages.find(item => item.content.startsWith('{"saved_user_memory":'));
  const checkpoint = savedMemoryMessage && savedMemoryMessage.content !== JSON.stringify({ saved_user_memory: readAssistantMemory() })
    ? undefined : cachedCheckpoint;
  const restoredImages = restoredFiles.filter((file) => !!file.image);
  const completedImageResultMissing = !checkpoint
    && restoredImages.some((file) => !restoredImageReads[file.name])
    && completedSteps.some((step) => step.tool === "read_image");
  if (completedImageResultMissing) {
    /* 服务端 receipt 只证明 OCR 副作用已经完成，不含可重新交给模型的私密正文。先在
       本地失败关闭，绝不能重开父操作后才发现结果不可恢复。 */
    markTurnRecoveryUnavailable(threadId, turnId);
    clearTimeout(deadline);
    return false;
  }
  const identity = deriveRetryExecutionIdentity({
    turnId,
    operationIds: assistant.operationIds,
    error: assistant.error,
    checkpointOperationId: checkpoint?.operationId,
    checkpointUserOperationId: checkpoint?.userOperationId,
    persistedUserOperationId: assistant.userOperationId,
    requestCheckpointAvailable: !!checkpoint,
  });
  if (identity.deliveryRecovery) {
    /* 新计算不能和失联的旧计算并行。只有原父操作与账务已收口，才允许在原可见 turn
       下开始恢复计算；未完成的旧预留继续由既有恢复/取消工作流处理。 */
    try {
      const oldParentId = assistant.userOperationId || checkpoint?.userOperationId || turnId;
      const [oldParent] = await operationStatuses([oldParentId]);
      if (!oldParent || oldParent.state === "running" || oldParent.state === "settling" || oldParent.billing_pending) {
        clearTimeout(deadline);
        return false;
      }
    } catch {
      clearTimeout(deadline);
      return false;
    }
  }
  const resumed = retryFailedTurn(threadId, turnId);
  if (!resumed) {
    clearTimeout(deadline);
    return false;
  }
  recordTurnParentOperation(threadId, turnId, identity.userOperationId, "agent");
  const unregister = activateTurn({
    threadId,
    turnId,
    msgId: resumed.msgId,
    controller: ac,
    operationId: identity.userOperationId,
  });
  let modelRound = identity.modelRound;
  let retryIntentRead = false;
  const nextModelOperationId = () => `${identity.userOperationId}:agent:${++modelRound}`;
  const completedNote = completedSteps.length
    ? `\n本轮先前已完成且不得重复执行的步骤：\n${completedSteps.map((step) =>
        `- ${step.label}${step.detail ? `：${step.detail}` : ""}`
      ).join("\n")}\n只继续尚未完成且可安全执行的部分。`
    : "";
  const langLine = lang === "en"
    ? "界面语言是英文。他这条消息看不出语言时用英文答。"
    : "界面语言是中文。他这条消息看不出语言时用中文答。";
  rememberFiles(threadId, restoredFiles);
  const filesLine = recentFiles(threadId).length
    ? `他在这条对话里之前附过：${recentFiles(threadId).map((file) => file.name).join("、")}。`
    : "";
  const context = `（下面这段是系统附上的现状，不是他打的字）\n${langLine}\n${situation()}${filesLine}${completedNote}`;

  try {
    await beginHostedUserOperation(
      { operationId: identity.userOperationId, userOperationId: identity.userOperationId },
      "agent",
      undefined,
      ac.signal,
      true,
    );
    const missingImages = restoredFiles.filter((file) => file.image && !restoredImageReads[file.name]);
    if (!checkpoint && missingImages.length) {
      const imageTool = toolByName("read_image");
      if (!imageTool) throw new ApiError("private-recovery", "image reader unavailable");
      const imageAttempts = new Map<string, { index: number; attempt: number }>();
      for (const [imageIndex, file] of restoredFiles.filter((item) => !!item.image).entries()) {
        if (restoredImageReads[file.name]) continue;
        const args = { file: file.name, question: user.text };
        const call: AgentCall = {
          id: `${turnId}:image:${imageIndex + 1}`,
          name: imageTool.def.name,
          args: JSON.stringify(args),
        };
        recordTurnOperation(threadId, turnId, call.id);
        const executed = await runOne(
          threadId,
          turnId,
          resumed.msgId,
          imageTool,
          call,
          callSig(call.name, args),
          args,
          new Map(),
          imageAttempts,
          ac.signal,
          t,
          identity.userOperationId,
        );
        const text = executed.result.missed
          ? "系统没有读到这张图的内容。不得猜测图中信息。"
          : `系统已读取这张图，以下是识别结果：\n${executed.result.content}`;
        restoredImageReads[file.name] = text;
        await saveTurnAttachmentRead(turnId, file.name, text);
      }
    }
    if (assistant.workflowId || assistant.operationIds?.at(-1)?.endsWith(":workflow-intent")) {
      retryIntentRead = !assistant.workflowId;
      const plan = assistant.workflowId
        ? restoreAgentWorkflow(assistant.workflowUrls ?? findLinks(user.text)
          .filter((link) => link.kind === "url").map((link) => link.href), assistant.workflowJd ?? jobPostingText(user.text) ?? undefined)
        : (await selectTurnWorkflow(threadId, turnId, user.text, before.msgs, ac.signal, identity.userOperationId)).plan;
      if (plan) {
        await executeTurnWorkflow(plan, threadId, turnId, resumed.msgId, ac.signal, t, identity.userOperationId);
        finishTurn(threadId, turnId, "completed");
        return true;
      }
    }
    const restoredAttachmentText = restoredFiles
      .map((file) => file.image
        ? `# 他贴了一张图：${file.name}\n${restoredImageReads[file.name] || "这张图没有读取结果，不得猜测图中信息。"}`
        : `# 他附上的文件：${file.name}\n${file.text.slice(0, 4000)}`)
      .join("\n\n");
    const prepared = checkpoint ? null : await turnHistory(threadId, turnId, assistant.id, ac.signal, identity.userOperationId);
    const messages = checkpoint?.messages ?? [
      ...prepared!.messages,
      { role: "user" as const, content: `${[restoredAttachmentText, user.text].filter(Boolean).join("\n\n")}\n\n---\n${context}` },
    ];
    const tools = checkpoint?.tools ?? toolset().map((tool) => tool.def.name);
    const input = checkpoint?.input ?? agentToolInput();
    const disabled = checkpoint?.disabled ? new Set(checkpoint.disabled) : undefined;
    const activeCheckpoint: ModelRetryCheckpoint = {
      operationId: identity.operationId,
      userOperationId: identity.userOperationId,
      messages: structuredClone(messages),
      tools: [...tools],
      input: { ...input },
      ...(disabled?.size ? { disabled: [...disabled] } : {}),
    };
    retryByTurn.set(turnId, activeCheckpoint);
    if (!assistant.operationIds?.includes(identity.operationId)) {
      recordTurnOperation(threadId, turnId, identity.operationId);
    }
    if (assistant.text.trim()) appendTurnText(threadId, turnId, "\n\n");
    const allNames = toolset().map((tool) => tool.def.name);
    const redactor = streamOn()
      ? toolNameStreamRedactor(allNames, t("agent_internal_action"), (piece) => appendTurnText(threadId, turnId, piece))
      : undefined;
    let recovered;
    try {
      recovered = await agentRound(messages, tools, {
        signal: ac.signal,
        operationId: identity.operationId,
        userOperationId: identity.userOperationId,
        input,
        onDelta: redactor ? (piece) => redactor.push(piece) : undefined,
      });
      if (retryByTurn.get(turnId) === activeCheckpoint) retryByTurn.delete(turnId);
    } finally {
      redactor?.flush();
    }
    if (!streamOn() && recovered.text) {
      appendTurnText(threadId, turnId, redactToolNames(recovered.text, allNames, t("agent_internal_action")));
    }
    await toolRun(
      threadId,
      turnId,
      resumed.msgId,
      messages,
      ac.signal,
      t,
      nextModelOperationId,
      disabled,
      recovered,
      identity.userOperationId,
      MAX_ROUNDS - Number(retryIntentRead) - (prepared?.requests ?? 0),
    );
    finishTurn(threadId, turnId, "completed");
    retryByTurn.delete(turnId);
    return true;
  } catch (error) {
    if (isTimeoutFailure(error, ac.signal)) {
      abortTurnForTimeout(threadId, turnId, ac, "assistant retry deadline exceeded", timeoutPhase(error));
    } else if (!ac.signal.aborted) {
      finishTurn(threadId, turnId, "failed", { error: errTag(error) });
    }
    return false;
  } finally {
    clearTimeout(deadline);
    unregister();
  }
}

/**
 * 界面上按钮发起的长活也登记进来，这样对话里那颗「停下」对它同样有效。
 *
 * 一件事只该有一个停止入口。按钮发起的活如果自带一套取消，用户就要记住「从哪儿
 * 发起的就得回哪儿停」——而它此刻正显示在对话里，他会去按那一颗。
 */
export function registerTurn(active: Omit<ActiveTurn, "controller">, controller: AbortController): () => void {
  return activateTurn({ ...active, controller });
}

export type { Attachment } from "./attach";

/**
 * 发一句话，答一段话。用户轮和助手轮都由这里落进线程，界面只管画。
 * 返回这一轮结束（成功、失败、被中断都算结束）。
 */
export async function ask(opts: {
  threadId: string;
  question: string;
  attachments?: Attachment[];
  t: T;
  /** 界面语言。他那条消息看不出语言时（「ok」「?」这种）按它来答 */
  lang?: "zh" | "en";
  /** 重答用：复用的用户消息身份。 */
  userMsgId?: string;
  /** 重答从本机附件仓恢复的既有读图正文；有结果的图片不重复收费识别。 */
  attachmentReads?: Record<string, string>;
}): Promise<void> {
  const { threadId, question, t } = opts;
  const files = opts.attachments ?? [];

  const persistedFiles: ChatFile[] = files.map((f) => ({
    name: f.name,
    ...(!f.image ? { text: f.text } : {}),
    ...(f.preview ? { thumbnail: f.preview } : {}),
  }));
  const turnId = newTurnId();
  /* 先启动本机原件保存，但同步落下用户消息与助手占位；即使 IndexedDB 被浏览器阻塞，
     用户发送后立即刷新也能看到同一轮，而不会因为等待本机缓存而整轮消失。 */
  const attachmentSave = saveTurnAttachments(turnId, files).then(async () => {
    for (const [name, text] of Object.entries(opts.attachmentReads ?? {})) {
      if (files.some((file) => file.image && file.name === name)) {
        await saveTurnAttachmentRead(turnId, name, text);
      }
    }
  });
  const { msgId } = beginTurn({
    threadId,
    text: question,
    turnId,
    ...(persistedFiles.length ? { files: persistedFiles } : {}),
    ...(opts.userMsgId ? { existingUserMsgId: opts.userMsgId } : {}),
  });
  await attachmentSave;
  const t0 = Date.now();

  const ac = new AbortController();
  const unregister = activateTurn({ threadId, turnId, msgId, controller: ac });
  const deadline = setTimeout(
    () => abortTurnForTimeout(threadId, turnId, ac, "assistant turn deadline exceeded"),
    TURN_DEADLINE_MS,
  );
  const signal = ac.signal;

  try {
    /* 上一轮的取消必须先在 Worker 收口。新问题已经立即出现在界面，但不会在旧预留
       仍占用最后一次 Credits 时去创建新的付费子操作。 */
    if (!await settlePendingTurnCancellations(signal)) {
      throw new ApiError("operation-running", "上一轮取消尚未确认");
    }
    await beginHostedUserOperation({ operationId: turnId, userOperationId: turnId }, "agent", undefined, signal);
  } catch (error) {
    if (isTimeoutFailure(error, signal)) {
      abortTurnForTimeout(threadId, turnId, ac, "assistant turn deadline exceeded", timeoutPhase(error));
    } else {
      finishTurn(threadId, turnId, "failed", { error: errTag(error), ms: Date.now() - t0 });
    }
    clearTimeout(deadline);
    unregister();
    return;
  }

  const thread = getChat().threads.find((x) => x.id === threadId);
  if (thread) rememberThreadFiles(thread);
  rememberFiles(threadId, files);

  /* 新附上的图先确定性读完，再让主模型回答。原来只是把 read_image 交给文本模型
     “自己决定调不调”，它不调时用户看到的就是一个只能上传、不能识别的假入口。
     步骤行仍用同一件读图工具，识别结果也继续摆出来给用户核对。 */
  const imageReads = new Map<string, string>(
    Object.entries(opts.attachmentReads ?? {}).filter(([name]) => files.some((file) => file.image && file.name === name)),
  );
  const imageTool = files.some((f) => !!f.image && !imageReads.has(f.name)) ? toolByName("read_image") : undefined;
  if (imageTool) {
    const imageAttempts = new Map<string, { index: number; attempt: number }>();
    const images = files.filter((item) => !!item.image);
    for (const [imageIndex, f] of images.entries()) {
      if (imageReads.has(f.name)) continue;
      const args = { file: f.name, question };
      const call: AgentCall = {
        id: `${turnId}:image:${imageIndex + 1}`,
        name: imageTool.def.name,
        args: JSON.stringify(args),
      };
      try {
        /* 图像付费请求发生在首个 Agent round 之前，也必须先进入 turn 的持久身份集合；
           否则恰好在 OCR 完成后刷新，页面没有任何服务端线索可恢复这轮。 */
        recordTurnOperation(threadId, turnId, call.id);
        const executed = await runOne(
          threadId,
          turnId,
          msgId,
          imageTool,
          call,
          callSig(call.name, args),
          args,
          new Map(),
          imageAttempts,
          signal,
          t,
        );
        const out = executed.result;
        imageReads.set(
          f.name,
          out.missed
            ? "系统没有读到这张图的内容。不得猜测图中信息。"
            : `系统已读取这张图，以下是识别结果：\n${out.content}`,
        );
        await saveTurnAttachmentRead(turnId, f.name, imageReads.get(f.name)!);
      } catch (e) {
        if (signal.aborted) break;
        imageReads.set(f.name, "系统未能读取这张图。不得猜测图中信息，只能如实说明未读取成功。");
      }
    }
  }

  /* 图像本身不进主模型上下文，只放读图步骤换回的文字。 */
  const attachText = files
    .map((f) =>
      f.image
        ? `# 他贴了一张图：${f.name}\n${imageReads.get(f.name) || "这张图没有读取结果，不得猜测图中信息。"}`
        : `# 他附上的文件：${f.name}\n${f.text}`
    )
    .join("\n\n");
  const question2 = [attachText, question].filter(Boolean).join("\n\n");

  const langLine =
    opts.lang === "en"
      ? "界面语言是英文。他这条消息看不出语言时用英文答。"
      : "界面语言是中文。他这条消息看不出语言时用中文答。";
  /* 系统提示必须逐字节恒定，会变的东西一律往下挪。
     DeepSeek 按前缀自动缓存，命中的输入按 2% 计价。而缓存要的是「开头完全一样」——
     原来这里把 situation() 拼进系统提示，工作台一变（多一条机会、多一条经历）整段
     前缀就作废，连同后面 3,686 个 token 的工具定义一起按未命中重算。单轮对话
     ¥0.0072 里有约七成是这么白付的。
     语言那句同理：它跟着界面语言变，留在上面等于每个换过语言的人都拿不到缓存。

     位置也讲究：现状必须垫在他那句话**后面**。第一版放在前面，实测两次
     check-agent 都挂——他说「陪我练三道压力面」，模型读到的是一段工作台叙述
     后面跟着一句话，于是当成背景聊了四百字，没有去调 start_mock。
     他的话得站在最前面，那才是这一轮要办的事。 */
  /* 文件工具索引由原会话恢复；正文已进入统一历史上下文，现状只列可用文件名。 */
  const older = recentFiles(threadId).filter((f) => !files.some((x) => x.name === f.name));
  const filesLine = older.length ? `他在这条对话里之前附过：${older.map((f) => f.name).join("、")}。` : "";
  const context = `（下面这段是系统附上的现状，不是他打的字）\n${langLine}\n${situation()}${filesLine}`;
  /* 系统提示词不在这里了（服务端按注册表渲染），所以这条数组从他的第一句话开始 */
  let modelRound = 0;
  const nextModelOperationId = () => `${turnId}:agent:${++modelRound}`;

  try {
    const { plan: workflowPlan, intentRead } = await selectTurnWorkflow(
      threadId, turnId, question, thread?.msgs ?? [], signal,
    );
    if (workflowPlan) {
      await executeTurnWorkflow(workflowPlan, threadId, turnId, msgId, signal, t);
      finishTurn(threadId, turnId, "completed", { ms: Date.now() - t0 });
      return;
    }
    const prepared = await turnHistory(threadId, turnId, msgId, signal);
    const msgs: AgentMsg[] = [
      ...prepared.messages,
      { role: "user", content: `${question2}\n\n---\n${context}` },
    ];
    await toolRun(
      threadId,
      turnId,
      msgId,
      msgs,
      signal,
      t,
      nextModelOperationId,
      imageReads.size ? new Set(["read_image"]) : undefined,
      undefined,
      turnId,
      MAX_ROUNDS - Number(intentRead) - prepared.requests,
    );
    finishTurn(threadId, turnId, "completed", { ms: Date.now() - t0 });
  } catch (e) {
    if (signal.aborted) {
      if (signal.reason instanceof Error && signal.reason.name === "ReconcileStop") {
        /* stopTurn 已经原子写入本地 canceled；旧执行不得再投影任何结果。 */
      } else if (isTimeoutFailure(e, signal)) {
        abortTurnForTimeout(threadId, turnId, ac, "assistant turn deadline exceeded", timeoutPhase(e));
      } else {
        /* 其他 Abort 只能来自用户操作，同样经过持久取消工作流。 */
        stopTurn(threadId, turnId);
      }
    } else if (isTimeoutFailure(e, signal)) {
      abortTurnForTimeout(threadId, turnId, ac, "assistant turn deadline exceeded", timeoutPhase(e));
    } else {
      /* 存的是带 kind 的标签，不是 e.message。
         原来这里写 e.message，类型就死在这一行：显示层只剩一句写给日志看的中文，
         英文界面照样贴中文，字典里那四条报错文案全成了死代码（见 err-text.ts 开头）。 */
      const currentThread = getChat().threads.find((item) => item.id === threadId);
      const currentMessage = currentThread?.msgs.find(
        (item) => item.role === "assistant" && item.turnId === turnId,
      );
      if (currentThread && currentMessage && (currentMessage.operationIds?.length || currentMessage.workflowId)) {
        reconcileRunningTurn(threadId, turnId, "interrupted");
        try {
          await reconcileRemoteTurn(currentThread, { ...currentMessage, state: "interrupted" }, t, opts.lang ?? "zh");
        } catch {
          /* 网络本身不确定时保留 interrupted；Conversation 的同一恢复循环会继续读取。 */
        }
      } else {
        /* 尚未建立任何远端执行身份，本地准备失败就是可证明的终态。 */
        finishTurn(threadId, turnId, "failed", { error: errTag(e), ms: Date.now() - t0 });
      }
      /* 「你得先登录」这一种得给个真能往下走的地方。
         红条里只有「再试一次」，而没登录按一百次也还是 401——那不是出路。
         走 links 而不是另造一块界面：对话里的产物卡本来就是「一个可点的去处」，
         显示层已经会把它画成带箭头的按钮并且点了就跳（components/Conversation.tsx）。 */
      const route = errRoute(e);
      if (route) addLink(threadId, msgId, {
        kind: "screen",
        id: route,
        label: t(route === "/pricing" ? "err_credits_go" : route === "/app/settings/model" ? "set_model_service" : "err_login_go"),
      });
    }
  } finally {
    clearTimeout(deadline);
    unregister();
  }
}

/* ---- 说了到底有没有做 --------------------------------------------------------
   这一轮一件写入工具都没跑成，而正文里却说改好了——必须拦住。真实会话里，模型连着
   四轮回「已修改完成，毕业时间恢复为2026年」，步骤区一片空白，用户三次质问之后它
   才承认「我嘴上说改了但实际没调工具」。

   判断只在两个硬条件之后才被问到（没有任何工具调用、且本轮没有写入成功），所以纯
   聊天的轮次几乎不会走到这里。允许判宽一点：判宽的代价是多跑一次模型，判窄的代价是
   用户被骗四轮然后骂人。
   ---------------------------------------------------------------------------- */

/** 动作词与它们的宾语。中文两种语序都要认：「把毕业时间改回2026」「毕业时间已恢复为2026年」 */
const ACT = "建|创建|新建|加|添加|录入|补|改|修改|更新|调整|纠正|恢复|订正|存|保存|写|记|删|移";
/* 宾语要带上指代词和阶段名：他说话时很少重复实体名，「把腾讯那条改成面试中」
   里没有一个实体词，靠的是「那条」和阶段名本身。 */
const OBJ =
  "机会|岗位|职位|管线|经历|故事|简历|毕业时间|时间|日期|阶段|资料|作战室|经历库|工作台|逐字稿|复盘|定制版" +
  "|那条|那一条|这条|这一条|那家|这家|那段|这段|那版|那一版|这版|这一版" +
  "|面试中|已投递|初筛|已关闭|已匹配";
const NEAR = new RegExp(`(${ACT})[^，。；]{0,8}(${OBJ})|(${OBJ})[^，。；]{0,8}(${ACT})`);
/** 完成的口气 */
const DONE_TONE = /已经|已|都帮你|帮你|给你|好了|完成|搞定|做完|进去了|建进来|恢复(为|成|到)/;
/** 这一句在问、在提议、在讲他该做什么，不是在报完成 */
const HEDGE = /要不要|需不需要|需要我|我可以|我来|建议你|你可以|你需要|你自己|是否|吗[？?]|接下来|下一步|如果|稍后|请你|麻烦你/;

/**
 * 这段正文里有没有「我已经动过他的工作台」这种话。
 * 逐句判，三个条件必须落在同一句里——整段凑关键词几乎必然误伤。
 */
export function claimsWrite(text: string): boolean {
  return text
    .split(/[。！!?？\n；;]/)
    .some((line) => line.length <= 120 && DONE_TONE.test(line) && NEAR.test(line) && !HEDGE.test(line));
}

/** 追问那一句。给它两条出路：真去做，或者改口说实话 */
const NUDGE =
  "（这段是系统核对，不是他打的字）你刚才那段话说你已经改了他的工作台，" +
  "但这一轮你一件写入工具都没调成，他那边什么都没发生，步骤区是空的。" +
  "现在选一条：真该改，就调对应的工具把它做掉；本来就不该改，就把那段话重说一遍，" +
  "去掉「已经改好了」这种说法，直接讲你实际做了什么、下一步打算怎么办。" +
  "不许再说一次「已经改好了」。";

/** 一次调用的指纹：工具名 + 排好序的参数。同一指纹只真跑一次。 */
function callSig(name: string, args: Record<string, unknown>): string {
  try {
    return name + "|" + JSON.stringify(args, Object.keys(args).sort());
  } catch {
    return name + "|?";
  }
}


/* 设置里那个「流式输出」开关。关掉就不逐字上屏：整段答完一次落下（appendText 只在
   收尾那一次调用）。它一度是个空开关——偏好写进了存档，而这里无条件传 onDelta。 */
function streamOn(): boolean {
  return readPref("stream") !== false;
}

/** 最终执行陈述从 typed receipts 派生；模型正文仍可解释，但不能成为“做没做”的权威。 */
function appendReceiptCheck(threadId: string, turnId: string, t: T) {
  const msg = getChat().threads.find((thread) => thread.id === threadId)?.msgs
    .find((item) => item.role === "assistant" && item.turnId === turnId);
  const heading = t("chat_receipt_check");
  if (!msg || msg.text.includes(`**${heading}**`)) return;
  const terminal = (msg.steps ?? []).filter((step) => step.state !== "pending" && step.state !== "running");
  if (!terminal.length) return;
  const lines = terminal.map((step) => {
    const state = step.state === "done"
      ? t("chat_receipt_done")
      : step.state === "canceled"
        ? t("chat_receipt_canceled")
        : t("chat_receipt_failed");
    return `- ${state}：${step.label}${step.detail ? `（${step.detail}）` : ""}`;
  });
  appendTurnText(threadId, turnId, `\n\n**${heading}**\n${lines.join("\n")}`);
}

function agentToolInput(): Record<string, string> {
  return {
    screens: screenList(" / "),
    screens_cn: screenList("、"),
    personas: personaList(),
    foci: focusList(),
    rounds: roundList(),
  };
}

/** 工具循环 */
async function toolRun(
  threadId: string,
  turnId: string,
  msgId: string,
  msgs: AgentMsg[],
  signal: AbortSignal,
  t: T,
  nextModelOperationId: () => string,
  disabled?: Set<string>,
  recoveredRound?: { text: string; calls: AgentCall[] },
  billingUserOperationId = turnId,
  roundLimit = MAX_ROUNDS,
) {
  const tools = toolset();
  /* 只报名字：工具怎么说、参数长什么样都在注册表里，由服务端注入 */
  const names = tools.map((x) => x.def.name).filter((name) => !disabled?.has(name));
  const allNames = tools.map((x) => x.def.name);
  const internalAction = t("agent_internal_action");
  /* 工具说明里那几处清单（有哪几屏、面试官有哪几种风格）是界面上就看得见的东西，
     不是话术，所以留在客户端，每轮随请求交上去填进说明的占位。 */
  const lists = agentToolInput();
  let writes = 0;
  /* 真正写成功的次数。writes 连失败也算（它管的是止损上限），核账要的是「成没成」 */
  let wrote = 0;
  /* 这一轮已经追问过一次。上限锁在一次，避免来回拉扯 */
  let nudged = false;
  /* 这一轮里已经跑过的调用：指纹 → 上次的结果。
     模型卡住时会把同一个调用原样再发一遍——实测「帮我找阿里的 AI 产品岗」那次，
     「搜 AI产品」连着发了两次一模一样的，用户看到一串重复的步骤行，白等几十秒。
     命中就把上次的结果原样还回去，并明说别再重复。Codex 的工具循环也是这么挡的。 */
  const done = new Map<string, string>();
  const callIds = new Map<string, { signature: string; result: string }>();
  const attempts = new Map<string, { index: number; attempt: number }>();
  const jobHits = new Map<string, JobHit>();
  /* 连着几次读回来都是空。空转到第三次还不换路子，就直接告诉它别再搜了——
     它自己意识不到「再搜一次也是这个结果」。 */
  let dry = 0;

  turnLoop: for (let round = 0; round < roundLimit; round++) {
    // 最后一轮不再给工具：到顶了就得用手上的材料把话说完
    const last = round === roundLimit - 1;
    /* 计价按「这一轮有没有带着工具结果再跑一趟」算，由服务端从报文里自己看出来——
       客户端说了不算（说了就等于能自己挑便宜的价）。 */
    const replayingRecoveredRound = round === 0 && !!recoveredRound;
    const stream = streamOn();
    const redactor = stream
      ? toolNameStreamRedactor(allNames, internalAction, (piece) => appendTurnText(threadId, turnId, piece))
      : undefined;
    let r;
    if (replayingRecoveredRound) {
      r = recoveredRound;
    } else {
      const operationId = nextModelOperationId();
      recordTurnOperation(threadId, turnId, operationId);
      const checkpoint: ModelRetryCheckpoint = {
        operationId,
        userOperationId: billingUserOperationId,
        messages: structuredClone(msgs),
        tools: last ? [] : names,
        input: { ...lists },
        ...(disabled?.size ? { disabled: [...disabled] } : {}),
      };
      retryByTurn.set(turnId, checkpoint);
      try {
        r = await agentRound(msgs, last ? [] : names, {
          signal,
          operationId,
          userOperationId: billingUserOperationId,
          input: lists,
          onDelta: redactor ? (piece) => redactor.push(piece) : undefined,
        });
        if (retryByTurn.get(turnId) === checkpoint) retryByTurn.delete(turnId);
      } finally {
        redactor?.flush();
      }
    }
    const safeText = redactToolNames(r.text, allNames, internalAction);
    /* 不逐字上屏的那一档，正文要在这里整段落下——onDelta 是它唯一的落地口，
       不补这一下，关掉开关之后气泡会一直是空的。 */
    if (!stream && safeText && !replayingRecoveredRound) appendTurnText(threadId, turnId, safeText);
    if (!r.calls.length) {
      /* 出口若只看有没有工具调用、不看正文说了什么，「说了没做」就是结构性的。
         先核一次账：正文承诺改过工作台，而这一轮一次都没写成，就追问一轮。 */
      if (!wrote && claimsWrite(safeText) && !nudged) {
        nudged = true;
        /* 已发布正文不回滚。把系统核对作为后续模型上下文，最终事实由步骤和
           noWrite 明示，避免靠删掉用户已经看见的内容制造“正确历史”。 */
        // 它说过的话要留在上下文里，否则它会一字不差再说一遍
        msgs.push({ role: "assistant", content: safeText });
        msgs.push({ role: "user", content: NUDGE });
        continue;
      }
      /* 追问过一次还是不动手：正文留着，但在界面上标出来，别让他以为改了 */
      if (!wrote && nudged && claimsWrite(safeText)) patchRunningTurn(threadId, turnId, { noWrite: true });
      appendReceiptCheck(threadId, turnId, t);
      break;
    }

    msgs.push({ role: "assistant", content: safeText, calls: r.calls });
    type Scheduled = {
      call: AgentCall;
      tool?: Tool;
      args?: Record<string, unknown>;
      sig?: string;
      aliasOf?: number;
      content?: string;
    };
    const scheduled: Scheduled[] = [];
    const firstCall = new Map<string, { index: number; sig: string }>();
    const firstSignature = new Map<string, number>();
    for (const call of r.calls) {
      if (signal.aborted) throw new ApiError("aborted", "已取消");
      const tool = tools.find((x) => x.def.name === call.name);
      if (!tool) {
        scheduled.push({ call, content: `没有 ${call.name} 这件工具。` });
        continue;
      }
      const args = parseArgs(call);
      if (args === null) {
        scheduled.push({ call, tool, content: "参数不是合法 JSON，重新给一次。" });
        continue;
      }
      const sig = callSig(call.name, args);
      const priorCall = callIds.get(call.id);
      if (priorCall) {
        const content = priorCall.signature === sig
          ? priorCall.result
          : "同一个调用身份出现了不同参数，本次没有再次执行。请重新发起一项明确的操作。";
        scheduled.push({ call, tool, args, sig, content });
        continue;
      }
      const prev = done.get(sig);
      if (prev !== undefined) {
        callIds.set(call.id, { signature: sig, result: prev });
        scheduled.push({ call, tool, args, sig, content: `这个调用刚跑过，结果一样：\n${prev}\n\n别再用同样的参数重复调用。要么换条件，要么用手上的结果把话说完。` });
        continue;
      }
      const duplicateCall = firstCall.get(call.id);
      if (duplicateCall) {
        scheduled.push(duplicateCall.sig === sig
          ? { call, tool, args, sig, aliasOf: duplicateCall.index }
          : { call, tool, args, sig, content: "同一个调用身份出现了不同参数，本次没有再次执行。请重新发起一项明确的操作。" });
        continue;
      }
      const duplicateSignature = firstSignature.get(sig);
      if (duplicateSignature != null) {
        scheduled.push({ call, tool, args, sig, aliasOf: duplicateSignature });
        firstCall.set(call.id, { index: duplicateSignature, sig });
        continue;
      }
      const index = scheduled.length;
      scheduled.push({ call, tool, args, sig });
      firstCall.set(call.id, { index, sig });
      firstSignature.set(sig, index);
    }

    type RunOutput = Awaited<ReturnType<typeof runOne>>;
    const outputs: (RunOutput | undefined)[] = new Array(scheduled.length);
    const staticOutput = (content: string): RunOutput => ({
      content,
      empty: false,
      ok: false,
      awaitingInput: false,
      result: { content, missed: true },
    });
    const executeAt = async (index: number) => {
      const item = scheduled[index];
      if (item.content != null || item.aliasOf != null || !item.tool || !item.args || !item.sig) return;
      if (item.tool.writes && writes >= MAX_WRITES) {
        outputs[index] = staticOutput(
          `这一轮已经改了 ${MAX_WRITES} 处工作台内容，不再继续改。` +
          "把已经做完的说清楚，然后问他要不要接着做剩下的——别说「达到上限」这种话。",
        );
        return;
      }
      const out = await runOne(
        threadId,
        turnId,
        msgId,
        item.tool,
        item.call,
        item.sig,
        item.args,
        jobHits,
        attempts,
        signal,
        t,
        billingUserOperationId,
      );
      outputs[index] = out;
      if (item.tool.writes && out.ok) {
        writes++;
        wrote++;
      }
    };
    const executable = scheduled.flatMap((item, index) =>
      item.content != null || item.aliasOf != null || !item.tool || !item.args || !item.sig
        ? []
        : [{
            effect: item.tool.effect || (item.tool.writes ? "write" as const : "read" as const),
            conflictKey: item.tool.conflictKey?.(item.args) || `${item.tool.def.name}:*`,
            barrier: item.call.name === "ask_user",
            run: async () => {
              await executeAt(index);
              return outputs[index];
            },
          }],
    );
    await runToolEffectSchedule(executable, {
      readConcurrency: 3,
      shouldStop: (output) => !!output?.awaitingInput,
    });

    for (let index = 0; index < scheduled.length; index++) {
      const item = scheduled[index];
      const out = item.aliasOf != null
        ? outputs[item.aliasOf] ?? staticOutput("同一操作仍在执行，未重复发起。")
        : outputs[index] ?? staticOutput(item.content || "本次没有执行。 ");
      msgs.push({ role: "tool", callId: item.call.id, content: out.content });
      if (!item.tool || !item.sig) continue;
      callIds.set(item.call.id, { signature: item.sig, result: out.content.slice(0, 600) });
      /* 普通失败不进重表，模型仍可调整后重试；但 prepared 后结果不确定的副作用
         必须按逻辑签名封住。即使模型换了 provider call id，同一轮也只能复用这份
         待核对结果，不能按相同参数再执行一次。 */
      if (out.ok || out.result.uncertain) done.set(item.sig, out.content.slice(0, 600));
      /* 改动额度是止损线，失败不该占名额：连着两次没认出机会就把三格用掉两格，
         剩下的正事反而做不成。 */
      /* ask_user 不是普通的只读步骤，而是一道执行边界。选项一旦摆出来，这一轮立即
         结束：同一批里排在它后面的调用不能继续跑，也不再向模型补发一轮让它写
         “请点击上方”。只有用户作出选择后，下一条用户消息才会开启新一轮。 */
      if (out.awaitingInput) break turnLoop;
      if (!item.tool.writes) {
        dry = out.empty ? dry + 1 : 0;
        if (dry >= 2) {
          msgs.push({
            role: "tool",
            callId: item.call.id,
            content:
              "连着几次都没读回东西了。别再换词重搜——换词解决不了「源里没有」。" +
              "直接告诉他为什么空，以及能走的那条路（把招聘信息原文或链接贴过来，直接建进工作台）。",
          });
          dry = 0;
        }
      }
    }
    // 工具做完了，正文要另起一段，不然会接在上一轮的话尾上
    if (safeText.trim()) appendTurnText(threadId, turnId, "\n\n");
  }
  /* 模型停止不等于应用终轮：虚假完成还需核对，ask_user 则由工具边界结束。两条出口
     都经同一父操作 complete 收口，Worker 依据持久子操作/收据核验并只结算一次。 */
  await completeHostedUserOperation({
    operationId: billingUserOperationId,
    userOperationId: billingUserOperationId,
  }, signal);
}

/**
 * 在线执行与终态对账共用同一投影函数。服务端 receipt 已完成后即使浏览器在本地 patch
 * 前崩溃，对账也只更新同一 callId 的现有步骤，不会重跑副作用或从 D1 取回正文。
 */
export function projectToolResult(
  threadId: string,
  turnId: string,
  msgId: string,
  callId: string,
  out: ToolResult,
  receiptAttempt?: number,
): boolean {
  const msg = getChat().threads.find((thread) => thread.id === threadId)?.msgs
    .find((item) => item.role === "assistant" && item.turnId === turnId);
  const index = msg?.steps?.findIndex((step) => step.callId === callId) ?? -1;
  if (index < 0) return false;
  const patch = {
    state: out.missed ? "missed" : "done",
    detail: out.detail,
    ...(out.diff ? { diff: out.diff } : {}),
    ...(out.why ? { why: out.why } : {}),
    ...(out.undo ? { undo: out.undo } : {}),
  } as const;
  const recorded = receiptAttempt == null
    ? patchTurnStep(threadId, turnId, index, patch)
    : reconcileTurnStepReceipt(threadId, turnId, callId, receiptAttempt, patch);
  if (recorded && out.link) addLink(threadId, msgId, out.link);
  if (recorded && out.ask) setAsk(threadId, msgId, out.ask);
  if (recorded && out.plan) setPlan(threadId, msgId, out.plan);
  return recorded;
}

function receiptResult(out: ToolResult | null | undefined, t: T): ToolResult | undefined {
  if (!out) return undefined;
  if (!out.uncertain) return out;
  return {
    ...out,
    content: t("agent_effect_uncertain"),
    detail: t("agent_effect_uncertain"),
    missed: true,
  };
}

/**
 * D1 的工具收据只证明终态，不保存结果正文。重试时把当前账号聊天记录里已经存在的
 * 步骤摘要作为模型上下文；找不到摘要也只能返回固定动作名，绝不重新执行已完成副作用。
 */
function localReceiptResult(
  threadId: string,
  turnId: string,
  signature: string,
  receipt: {
    state: "prepared" | "completed" | "failed" | "canceled";
    callId: string;
    resultSummary?: ToolReceiptStatus["result_summary"];
  },
  t: T,
): ToolResult {
  const step = getChat().threads.find((thread) => thread.id === threadId)?.msgs
    .find((msg) => msg.role === "assistant" && msg.turnId === turnId)?.steps
    ?.find((item) => item.callId === receipt.callId || item.signature === stableCallHash(signature));
  const uncertain = receipt.state === "prepared" || receipt.resultSummary?.outcome === "uncertain";
  if (uncertain) {
    return {
      content: t("agent_effect_uncertain"),
      detail: t("agent_effect_uncertain"),
      missed: true,
      uncertain: true,
    };
  }
  if (receipt.state === "canceled") return { content: t("chat_canceled"), missed: true };
  const missed = receipt.state !== "completed" || receipt.resultSummary?.missed === true;
  const content = [step?.label, step?.detail].filter(Boolean).join("：") || t("agent_internal_action");
  return {
    content,
    ...(step?.detail ? { detail: step.detail } : {}),
    ...(step?.diff ? { diff: step.diff } : {}),
    missed,
  };
}

function rememberResultJobs(target: Map<string, JobHit>, out: ToolResult | undefined) {
  for (const hit of out?.jobHits ?? []) {
    target.set(hit.id, hit);
    if (hit.url) target.set(`url:${hit.url}`, hit);
  }
}

function stableCallHash(value: string): string {
  return fnv1aBase36(value);
}

/** Provider call.id 只在一次模型响应内唯一；持久身份必须再带稳定 turn 作用域。 */
function scopedToolCallId(turnId: string, providerCallId: string): string {
  if (providerCallId.startsWith(`${turnId}:`)) return providerCallId;
  const safe = providerCallId.replace(/[^A-Za-z0-9._:-]/g, "-");
  const suffix = `${safe.slice(-72)}:${stableCallHash(providerCallId)}`;
  return `${turnId}:call:${suffix}`.slice(0, 160);
}

/**
 * 工作流使用持久化的选定链接恢复，不重跑意图识别，也不从旧助手回复推断执行结果。
 * 刷新后重建同一组稳定调用，
 * runOne 会复用已完成 receipt、等待活跃租约，且只接管已经过期的读执行。
 */
export async function resumeInterruptedWorkflowTurn(
  threadId: string,
  turnId: string,
  workflowId: ChatWorkflowId,
  t: T,
  _lang: "zh" | "en",
): Promise<"completed" | "terminal" | "pending"> {
  const thread = getChat().threads.find((item) => item.id === threadId);
  const msg = thread?.msgs.find((item) => item.role === "assistant" && item.turnId === turnId);
  const user = thread?.msgs.find((item) => item.role === "user" && item.turnId === turnId);
  if (!thread || !msg || !user) return "terminal";
  // Pre-intent versions selected every URL in that user message; preserve that stored contract.
  const plan = restoreAgentWorkflow(msg.workflowUrls ?? findLinks(user.text)
    .filter((link) => link.kind === "url").map((link) => link.href), msg.workflowJd);
  if (!plan || plan.id !== workflowId) {
    reconcileInterruptedTurn(threadId, turnId, "failed");
    return "terminal";
  }
  if (!resumeInterruptedTurn(threadId, turnId)) return "pending";

  const ac = new AbortController();
  const unregister = activateTurn({ threadId, turnId, msgId: msg.id, controller: ac });
  const deadline = setTimeout(
    () => abortTurnForTimeout(threadId, turnId, ac, "assistant workflow recovery deadline exceeded"),
    TURN_DEADLINE_MS,
  );
  const startedAt = Date.now();
  try {
    await beginHostedUserOperation({ operationId: msg.userOperationId || turnId, userOperationId: msg.userOperationId || turnId }, "agent", undefined, ac.signal);
    await executeTurnWorkflow(plan, threadId, turnId, msg.id, ac.signal, t, msg.userOperationId || turnId);
    finishTurn(threadId, turnId, "completed", { workflowId: undefined, ms: Date.now() - startedAt });
    return "completed";
  } catch (error) {
    if (isTimeoutFailure(error, ac.signal)) {
      abortTurnForTimeout(threadId, turnId, ac, "assistant workflow recovery deadline exceeded", timeoutPhase(error));
      return "terminal";
    }
    if (ac.signal.aborted) {
      /* stopTurn 或另一标签页已经发布了用户取消终态；恢复器不得再把它盖回 interrupted。 */
      return "terminal";
    }
    reconcileRunningTurn(threadId, turnId, "interrupted");
    return "pending";
  } finally {
    clearTimeout(deadline);
    unregister();
  }
}

function parseArgs(call: AgentCall): Record<string, unknown> | null {
  try {
    return call.args ? (JSON.parse(call.args) as Record<string, unknown>) : {};
  } catch {
    // 参数被截断或者根本不是 JSON。别猜，让它下一轮自己重来
    return null;
  }
}

/**
 * 工具终态先写服务端 receipt，再投影页面。若 complete 响应在提交后丢失，读取同一
 * call/attempt 的持久事实；只有服务端已经接受终态才允许本地显示完成或失败。
 */
async function persistToolTerminal(
  lease: ToolExecutionLease,
  state: "completed" | "failed" | "canceled",
  result?: ToolResult,
): Promise<ToolReceiptStatus & { result?: ToolResult }> {
  try {
    await finishToolExecution({ lease, state, result });
    return {
      call_id: lease.callId,
      tool_name: lease.toolName,
      state,
      ...(result ? { result } : {}),
      attempt: lease.attempt,
      lease_expires_at: lease.leaseExpiresAt,
    };
  } catch (error) {
    const receipt = (await toolReceiptStatuses(lease.turnId))
      .find((item) => item.call_id === lease.callId && item.attempt === lease.attempt);
    if (receipt && (receipt.state === "completed" || receipt.state === "failed" || receipt.state === "canceled")) {
      return receipt;
    }
    throw error;
  }
}

/** 跑一件工具，落一条步骤行 */
async function runOne(
  threadId: string,
  turnId: string,
  msgId: string,
  tool: Tool,
  call: AgentCall,
  signature: string,
  args: Record<string, unknown>,
  jobHits: Map<string, JobHit>,
  attempts: Map<string, { index: number; attempt: number }>,
  signal: AbortSignal,
  t: T,
  billingUserOperationId = turnId,
): Promise<{ content: string; empty: boolean; ok: boolean; awaitingInput: boolean; result: ToolResult }> {
  const receiptCallId = scopedToolCallId(turnId, call.id);
  /* 重试只复用同一逻辑调用（工具名 + 规范参数）的步骤，绝不再按工具名误合并。 */
  const prior = attempts.get(signature);
  const attempt = (prior?.attempt ?? 0) + 1;
  const logicalStepId = `${turnId}:tool-effect:${stableCallHash(signature)}`;
  const idx = addTurnStep(threadId, turnId, {
    id: logicalStepId,
    callId: receiptCallId,
    signature: stableCallHash(signature),
    attempt,
    tool: tool.def.name,
    label: tool.label(args, t),
    state: "running",
  });
  if (idx < 0) {
    /* addTurnStep 是运行权的本地 CAS。它失败说明本轮已被取消/收口；继续 claim
       会把“页面没画出步骤”变成真实副作用。 */
    throw new ApiError("aborted", "tool step registration rejected");
  }
  attempts.set(signature, { index: idx, attempt });
  let projectionCallId = receiptCallId;
  const project = (out: ToolResult, receiptAttempt?: number) =>
    projectToolResult(threadId, turnId, msgId, projectionCallId, out, receiptAttempt);
  let lease: ToolExecutionLease | null = null;
  let leaseTimer: ReturnType<typeof setInterval> | null = null;
  let effectPrepared = false;
  let renewing = false;
  const toolController = new AbortController();
  const relayAbort = () => toolController.abort(signal.reason);
  if (signal.aborted) relayAbort();
  else signal.addEventListener("abort", relayAbort, { once: true });
  const assertExecutable = () => {
    if (signal.aborted) throw signal.reason;
    if (toolController.signal.aborted) throw toolController.signal.reason;
    if (!turnCanExecute(threadId, turnId)) {
      const reason = new DOMException("turn is no longer executable", "ReconcileStop");
      toolController.abort(reason);
      throw reason;
    }
  };
  const assertLeaseExecutable = () => {
    assertExecutable();
    const expiresAt = Date.parse(lease?.leaseExpiresAt || "");
    if (!lease || !Number.isFinite(expiresAt) || Date.now() >= expiresAt) {
      const reason = new DOMException("tool execution lease expired", "AbortError");
      toolController.abort(reason);
      throw reason;
    }
  };
  try {
    assertExecutable();
    const receipt = await claimToolExecution({
      turnId,
      userOperationId: billingUserOperationId,
      callId: receiptCallId,
      toolName: tool.def.name,
      args,
      signal,
    });
    if (!receipt.execute) {
      assertExecutable();
      projectionCallId = receipt.callId;
      if (projectionCallId !== receiptCallId) {
        /* Provider 重试可能换 call.id；服务端按 tool+args 返回原规范身份，本地也必须
           把刚建立的占位步骤归并到它，不能留下第二条永远转圈的执行记录。 */
        patchTurnStep(threadId, turnId, idx, { callId: projectionCallId });
      }
      if (receipt.state === "prepared") {
        const uncertain: ToolResult = {
          content: t("agent_effect_uncertain"),
          detail: t("agent_effect_uncertain"),
          missed: true,
          uncertain: true,
        };
        projectToolResult(threadId, turnId, msgId, projectionCallId, uncertain, receipt.attempt);
        return { content: uncertain.content, empty: true, ok: false, awaitingInput: false, result: uncertain };
      }
      const replayed = localReceiptResult(threadId, turnId, signature, receipt, t);
      rememberResultJobs(jobHits, replayed);
      projectToolResult(threadId, turnId, msgId, projectionCallId, replayed, receipt.attempt);
      return {
        content: replayed.content,
        empty: !!replayed.empty,
        ok: !replayed.missed,
        awaitingInput: !!replayed.ask,
        result: replayed,
      };
    }
    lease = receipt.lease;
    assertExecutable();
    projectionCallId = lease.callId;
    reconcileTurnStepReceipt(threadId, turnId, projectionCallId, lease.attempt, {
      id: logicalStepId,
      state: "running",
      attempt: lease.attempt,
      endedAt: undefined,
    });
    if (lease.attempt !== attempt) {
      patchTurnStep(threadId, turnId, idx, {
        id: logicalStepId,
        attempt: lease.attempt,
      });
    }
    leaseTimer = setInterval(() => {
      if (!lease || renewing || toolController.signal.aborted) return;
      renewing = true;
      void renewToolExecution(lease, toolController.signal).catch(() => {
        if (Date.now() >= Date.parse(lease?.leaseExpiresAt || "")) {
          toolController.abort(new DOMException("tool execution lease lost", "AbortError"));
        }
      }).finally(() => { renewing = false; });
    }, 5_000);
    assertLeaseExecutable();
    const workspaceVersion = getUserVersion();
    const out = await tool.run(args, {
      signal: toolController.signal,
      t,
      threadId,
      msgId,
      executionId: receiptCallId,
      attempt: lease.attempt,
      userOperationId: billingUserOperationId,
      prepareWrite: async () => {
        assertLeaseExecutable();
        if (!(tool.effect === "write" || tool.writes) || effectPrepared) return;
        await prepareToolExecution(lease!, toolController.signal);
        effectPrepared = true;
        assertLeaseExecutable();
      },
      commit: (effect) => {
        /* 业务写与执行权校验必须处在同一个同步调用栈。标签页休眠后，过期的
           continuation 可能先于续租定时器恢复；只做事后 complete 无法撤销写入。 */
        assertLeaseExecutable();
        if ((tool.effect === "write" || tool.writes) && !effectPrepared) {
          throw new Error("write preparation required");
        }
        return effect();
      },
      jobHit: (id, url) => jobHits.get(id) || (url ? jobHits.get(`url:${url}`) : undefined),
    });
    assertLeaseExecutable();
    // A tool receipt is not the workspace write. Confirm the changed workspace
    // before publishing success, including edits made by a background job.
    if (effectPrepared && getUserVersion() !== workspaceVersion) {
      flushSave();
      if (getCloud()) {
        const saved = await syncLatest();
        if (saved.state !== "ok") throw new Error(saved.detail || "Workspace save was not confirmed");
        assertLeaseExecutable();
      }
    }
    const terminal = await persistToolTerminal(lease, "completed", out);
    assertExecutable();
    if (terminal.state !== "completed") {
      const rejected = receiptResult(terminal.result, t) ?? {
        content: terminal.state === "canceled" ? t("chat_canceled") : t("agent_internal_action"),
        missed: true,
      };
      project(rejected, terminal.attempt);
      return {
        content: rejected.content,
        empty: !!rejected.empty,
        ok: false,
        awaitingInput: !!rejected.ask,
        result: rejected,
      };
    }
    const committed = receiptResult(terminal.result, t) ?? out;
    rememberResultJobs(jobHits, committed);
    /* 跑通了但什么都没做，不能打勾：那条机会就在管线里摆着，一个勾配一句
       「未找到匹配的机会」等于界面自己打自己的脸。 */
    project(committed, terminal.attempt);
    return {
      content: committed.content,
      empty: !!committed.empty,
      ok: !committed.missed,
      awaitingInput: !!committed.ask,
      result: committed,
    };
  } catch (e) {
    if (signal.aborted || toolController.signal.aborted) {
      if (lease) {
        if (effectPrepared) {
          const uncertain: ToolResult = {
            content: t("agent_effect_uncertain"),
            detail: t("agent_effect_uncertain"),
            missed: true,
            uncertain: true,
          };
          await persistToolTerminal(lease, "failed", uncertain);
        } else {
          await persistToolTerminal(lease, "canceled");
        }
      }
      throw e;
    }
    const why = errTag(e);
    const detail = effectPrepared ? t("agent_effect_uncertain") : errText(e, t).slice(0, 120);
    /* 失败原因交给模型，它能改个参数重试或者跟用户说清楚。但**必须同时告诉它
       别把这句原话转给用户**——不然「Failed to fetch」就直接出现在中文界面上，
       走查里那条僵尸行报的就是这个。 */
    const msg = effectPrepared
      ? t("agent_effect_uncertain")
      : `工具执行失败：${detail}（诊断码：${why}）。以这个失败原因为准，不要推断发生了写入或要求用户补充已有材料；不要复述诊断码。`;
    const failed: ToolResult = {
      content: msg,
      detail,
      missed: true,
      ...(effectPrepared ? { uncertain: true as const } : {}),
    };
    /* claim 自身失败时没有可证明的执行权，不能凭本地异常伪造服务端失败；让整轮进入
       interrupted，刷新后按可能已经建立的 receipt 恢复。 */
    if (!lease) throw e;
    const terminal = await persistToolTerminal(lease, "failed", failed);
    const committed = receiptResult(terminal.result, t) ?? failed;
    project(committed, terminal.attempt);
    if (terminal.state === "completed") rememberResultJobs(jobHits, committed);
    return {
      content: committed.content,
      empty: terminal.state === "completed" ? !!committed.empty : true,
      ok: terminal.state === "completed" && !committed.missed,
      awaitingInput: terminal.state === "completed" && !!committed.ask,
      result: committed,
    };
  } finally {
    if (leaseTimer) clearInterval(leaseTimer);
    signal.removeEventListener("abort", relayAbort);
  }
}

export { undoStep, runOne as __runOne, abortTurnForTimeout as __abortTurnForTimeout };

/* 给 scripts/check-agent.mjs 用的口子。验收脚本必须和这里走同一份 chat 模块实例：
   开发服务器会给 HMR 加时间戳查询串，脚本自己再 import 一次 chat.ts 会拿到第二份，
   ask() 写进去的消息在那一份里根本看不见（第一次跑就是这么错的，线程在、消息是空的）。 */
export { getChat as __chat, newThread as __newThread };
