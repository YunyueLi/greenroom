#!/usr/bin/env node
/* 助手轮、工具步骤与晚到事件必须只服从同一份持久状态。 */
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(ROOT, "app-v2", "src");
const require_ = createRequire(join(ROOT, "app-v2", "package.json"));
const esbuild = require_("esbuild");
const mem = new Map();
globalThis.localStorage = {
  getItem: (key) => mem.get(key) ?? null,
  setItem: (key, value) => mem.set(key, String(value)),
  removeItem: (key) => mem.delete(key),
};
const windowListeners = new Map();
globalThis.window = {
  addEventListener(type, listener) {
    windowListeners.set(type, listener);
  },
};

const built = esbuild.buildSync({
  stdin: {
    contents: `export * from "./data/chat"; export { secureRandomUuid } from "./lib/secure-id";`,
    resolveDir: SRC,
    sourcefile: "assistant-lifecycle-check.ts",
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  write: false,
  platform: "browser",
  logLevel: "silent",
  define: { "import.meta.env.DEV": "false" },
});
const chat = await import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].text).toString("base64"));
const failures = [];
const ok = (condition, label) => {
  console.log(`  ${condition ? "✓" : "✗"} ${label}`);
  if (!condition) failures.push(label);
};

const compatUuid = chat.secureRandomUuid({
  getRandomValues(bytes) {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = i;
    return bytes;
  },
});
ok(compatUuid === "00010203-0405-4607-8809-0a0b0c0d0e0f", "旧浏览器用安全随机字节生成规范 UUID v4");
let unsafeFallbackRejected = false;
try {
  chat.secureRandomUuid({});
} catch {
  unsafeFallbackRejected = true;
}
ok(unsafeFallbackRejected, "没有密码学随机源时明确失败，不退化成时间戳或 Math.random");

const threadId = chat.newThread();
const first = chat.beginTurn({ threadId, text: "第一轮" });
let state = chat.getChat().threads.find((thread) => thread.id === threadId);
ok(state.msgs.length === 2 && state.msgs.every((msg) => msg.turnId === first.turnId), "用户输入与助手回答原子绑定同一 turnId");
ok(state.msgs[1].state === "running", "运行态只落在助手轮的权威 state");
let stored = JSON.parse(mem.get("gr_chat"));
ok(stored.threads.find((thread) => thread.id === threadId)?.msgs.length === 2, "轮次开始在异步请求前同步落盘，立即刷新也不丢提问");

const step = chat.addTurnStep(threadId, first.turnId, {
  id: `${first.turnId}:tool:call-1`, callId: "call-1", attempt: 1,
  tool: "write", label: "更新资料", state: "running",
});
ok(step === 0, "工具执行以稳定 callId 建立唯一步骤");
chat.recordTurnOperation(threadId, first.turnId, `${first.turnId}:agent:1`);
stored = JSON.parse(mem.get("gr_chat"));
ok(
  stored.threads.find((thread) => thread.id === threadId)?.msgs[1].operationIds?.[0] === `${first.turnId}:agent:1`,
  "首个远端 operationId 同步落盘，刷新后仍有唯一恢复入口",
);
ok(chat.appendTurnText(threadId, first.turnId, "已开始"), "所属轮次运行时可以追加正文");
ok(chat.patchTurnStep(threadId, first.turnId, step, { state: "done" }), "所属轮次运行时可以完成步骤");
ok(chat.finishTurn(threadId, first.turnId, "completed", { ms: 12 }), "正常完成只转移一次终态");
stored = JSON.parse(mem.get("gr_chat"));
ok(stored.threads.find((thread) => thread.id === threadId)?.msgs[1].state === "completed", "终态 CAS 同步落盘，刷新不会重新显示运行中");
ok(!chat.finishTurn(threadId, first.turnId, "failed"), "两个终态竞争时先到终态胜出");
ok(!chat.appendTurnText(threadId, first.turnId, "晚到内容"), "终态后的晚到正文不能改写历史");
ok(!chat.patchTurnStep(threadId, first.turnId, step, { state: "failed" }), "终态后的晚到工具回调不能改写执行事实");
const repeatedTerminalResults = Array.from(
  { length: 100 },
  (_, i) => chat.finishTurn(threadId, first.turnId, i % 2 ? "failed" : "canceled"),
);
ok(repeatedTerminalResults.every((changed) => !changed), "终态后的 100 次重复收口均不改写事实");

const fullAttachment = "这是刷新后仍必须可恢复的附件完整正文。";
const second = chat.beginTurn({
  threadId,
  text: "第二轮",
  files: [{ name: "resume.txt", text: fullAttachment }],
});
stored = JSON.parse(mem.get("gr_chat"));
ok(
  stored.threads.find((thread) => thread.id === threadId)?.msgs
    .find((msg) => msg.turnId === second.turnId && msg.role === "user")?.files?.[0]?.text === fullAttachment,
  "附件完整正文跟随已登录对话持久化，刷新重试不只剩文件名",
);
ok(!chat.appendTurnText(threadId, first.turnId, "串到第二轮"), "跨轮回调按 turnId 隔离");
ok(chat.appendTurnText(threadId, second.turnId, "第二轮正文"), "当前轮仍可正常发布");
ok(chat.requestTurnCancellation(threadId, second.turnId, "user"), "停止意图进入待确认状态");
stored = JSON.parse(mem.get("gr_chat"));
const pendingCancelMsg = stored.threads.find((thread) => thread.id === threadId)?.msgs
  .find((msg) => msg.turnId === second.turnId && msg.role === "assistant");
ok(pendingCancelMsg?.state === "canceling", "Worker 确认前不得提前显示已停止");
ok(
  pendingCancelMsg?.cancelIntent?.state === "pending",
  "Worker 确认前保留 pending 取消意图",
);
ok(chat.addTurnStep(threadId, second.turnId, {
  tool: "write", label: "不得领取", state: "running",
}) === -1, "addTurnStep 在取消后返回失败，执行器必须终止");
ok(chat.confirmTurnCancellation(threadId, second.turnId), "Worker 终态对账后原位确认取消");
ok(!chat.finishTurn(threadId, second.turnId, "completed"), "重复清理不能把 canceled 改成 completed");

const lostImage = chat.beginTurn({
  threadId,
  text: "图片补额后重试",
  files: [{ name: "evidence.png", thumbnail: "data:image/png;base64,thumb" }],
});
chat.finishTurn(threadId, lostImage.turnId, "failed", { error: "gr-err:no-credits:" });
const beforePrivateFailure = chat.getChat().threads.find((thread) => thread.id === threadId)?.msgs
  .find((msg) => msg.id === lostImage.msgId);
ok(chat.markTurnRecoveryUnavailable(threadId, lostImage.turnId), "本机原图缺失时原位标记恢复失败");
const privateFailure = chat.getChat().threads.find((thread) => thread.id === threadId)?.msgs
  .find((msg) => msg.id === lostImage.msgId);
ok(
  privateFailure?.state === "failed"
    && privateFailure?.error === "gr-err:private-recovery:"
    && privateFailure.lifecycleRevision === (beforePrivateFailure?.lifecycleRevision ?? 0) + 1,
  "原图缺失错误提升生命周期版本，旧标签页不能覆盖",
);

const third = chat.beginTurn({ threadId, text: "刷新前仍在跑" });
chat.appendTurnText(threadId, third.turnId, "已经显示的半段");
chat.addTurnStep(threadId, third.turnId, { tool: "read", label: "读取材料", state: "pending" });
state = chat.getChat().threads.find((thread) => thread.id === threadId);
const recovered = chat.settleInterruptedThread(state, "2026-09-02T00:00:00.000Z");
const recoveredMsg = recovered.msgs.find((msg) => msg.turnId === third.turnId && msg.role === "assistant");
ok(recoveredMsg.state === "interrupted", "刷新或进程退出把无主运行收成 interrupted");
ok(
  recoveredMsg.steps[0].state === "pending",
  "已持久化父操作身份的步骤保留恢复入口，不在刷新时伪造 canceled",
);
chat.replaceThreads([recovered], {});
ok(chat.reconcileInterruptedTurn(threadId, third.turnId, "completed", "半段后续"), "权威终态对账只收口同一 interrupted turn");
state = chat.getChat().threads.find((thread) => thread.id === threadId);
const reconciled = state.msgs.find((msg) => msg.turnId === third.turnId && msg.role === "assistant");
ok(reconciled.state === "completed" && reconciled.text === "已经显示的半段后续", "刷新对账去重重叠片段，不覆盖已发布内容");

const receiptTurn = chat.beginTurn({ threadId, text: "带持久收据的工具" });
chat.recordTurnOperation(threadId, receiptTurn.turnId, `${receiptTurn.turnId}:agent:1`);
const receiptStep = chat.addTurnStep(threadId, receiptTurn.turnId, {
  id: `${receiptTurn.turnId}:tool:call-recover:attempt:1`,
  callId: "call-recover",
  attempt: 1,
  tool: "write",
  label: "写入机会",
  state: "running",
});
state = chat.getChat().threads.find((thread) => thread.id === threadId);
const receiptRecovered = chat.settleInterruptedThread(state, "2026-09-02T00:01:00.000Z");
const receiptMsg = receiptRecovered.msgs.find((msg) => msg.turnId === receiptTurn.turnId && msg.role === "assistant");
ok(receiptMsg.state === "interrupted" && receiptMsg.steps[receiptStep].state === "running", "有服务端身份的工具刷新后保留 receipt 恢复入口");
chat.replaceThreads([receiptRecovered], {});
ok(chat.resumeInterruptedTurn(threadId, receiptTurn.turnId), "同一 interrupted turn 可 CAS 回 running 继续执行");
ok(chat.addTurnStep(threadId, receiptTurn.turnId, {
  id: `${receiptTurn.turnId}:tool:call-recover:attempt:1`, callId: "call-recover", attempt: 1,
  tool: "write", label: "写入机会", state: "running",
}) === receiptStep, "恢复 claim 复用同一 callId 步骤而不追加副本");
ok(chat.patchTurnStep(threadId, receiptTurn.turnId, receiptStep, { state: "canceled" }), "模拟旧客户端把本地步骤过早写成 canceled");
ok(chat.reconcileTurnStepReceipt(
  threadId,
  receiptTurn.turnId,
  "call-recover",
  2,
  { state: "done", detail: "服务端已完成" },
), "更新 attempt 的服务端 receipt 可原位纠正旧本地终态");
state = chat.getChat().threads.find((thread) => thread.id === threadId);
const authoritativeStep = state.msgs.find((msg) => msg.turnId === receiptTurn.turnId && msg.role === "assistant").steps[receiptStep];
ok(authoritativeStep.state === "done" && authoritativeStep.attempt === 2, "服务端权威终态不会被旧 canceled 遮住");

const workflowTurn = chat.beginTurn({ threadId, text: "把这个岗位链接加进管线" });
chat.patchRunningTurn(threadId, workflowTurn.turnId, { workflowId: "job-link-import-v1" });
const workflowStep = chat.addTurnStep(threadId, workflowTurn.turnId, {
  id: `${workflowTurn.turnId}:tool:workflow-import:attempt:1`,
  callId: `${workflowTurn.turnId}:workflow:job-link-import-v1:url:test:1`,
  attempt: 1,
  tool: "create_opportunity",
  label: "导入岗位链接",
  state: "running",
});
state = chat.getChat().threads.find((thread) => thread.id === threadId);
const workflowRecovered = chat.settleInterruptedThread(state, "2026-09-02T00:02:00.000Z");
const workflowMsg = workflowRecovered.msgs.find((msg) => msg.turnId === workflowTurn.turnId && msg.role === "assistant");
ok(
  workflowMsg.state === "interrupted" && workflowMsg.steps[workflowStep].state === "running",
  "首次模型请求前的确定性工作流保留稳定身份与 receipt 恢复入口",
);
chat.replaceThreads([workflowRecovered], {});
chat.reconcileInterruptedTurn(threadId, workflowTurn.turnId, "canceled");

const fourth = chat.beginTurn({ threadId, text: "启动独立后台任务" });
const child = chat.addTurnStep(threadId, fourth.turnId, {
  tool: "background", label: "后台分析", state: "running", runKey: "run-1",
});
ok(chat.finishTurn(threadId, fourth.turnId, "completed"), "父助手轮可在独立后台任务仍运行时完成");
ok(chat.patchTurnStep(threadId, fourth.turnId, child, { state: "done", detail: "后台完成" }), "带 runKey 的子任务终态可在父轮完成后原位归档");
ok(!chat.patchTurnStep(threadId, fourth.turnId, child, { state: "failed" }), "后台子任务也只接受一个终态");

const legacy = {
  id: "legacy-thread",
  title: "旧对话",
  at: "2026-09-01T00:00:00.000Z",
  msgs: [
    { id: "legacy-user", role: "user", text: "旧问题", at: "2026-09-01T00:00:00.000Z" },
    {
      id: "legacy-assistant", role: "assistant", text: "旧回答", at: "2026-09-01T00:00:01.000Z",
      steps: [{ tool: "read", label: "读取", state: "done" }],
    },
  ],
};
chat.replaceThreads([legacy], {});
const normalizedOnce = structuredClone(chat.getChat().threads[0]);
chat.replaceThreads([normalizedOnce], {});
const normalizedTwice = chat.getChat().threads[0];
ok(JSON.stringify(normalizedTwice) === JSON.stringify(normalizedOnce), "旧记录归一化第二遍严格幂等");
ok(
  normalizedTwice.msgs[0].turnId === normalizedTwice.msgs[1].turnId
    && normalizedTwice.msgs[1].steps[0].id
    && normalizedTwice.msgs[1].steps[0].callId
    && normalizedTwice.msgs[1].steps[0].attempt === 1,
  "旧记录只迁移到稳定 turn/message/tool 身份，不引入随机漂移",
);

const beforeCrossTab = structuredClone(chat.getChat());
const crossTabThread = {
  id: "cross-tab-thread",
  title: "另一个标签页的新问题",
  at: "2026-09-03T12:00:00.000Z",
  msgs: [
    { id: "cross-user", role: "user", text: "新问题", at: "2026-09-03T12:00:00.000Z", turnId: "cross-turn" },
    { id: "cross-answer", role: "assistant", text: "", at: "2026-09-03T12:00:00.000Z", turnId: "cross-turn", state: "running" },
  ],
};
windowListeners.get("storage")?.({
  key: "gr_chat",
  newValue: JSON.stringify({ v: 1, cur: crossTabThread.id, threads: [crossTabThread], removed: {} }),
});
state = chat.getChat();
ok(
  state.threads.some((thread) => thread.id === beforeCrossTab.threads[0].id)
    && state.threads.some((thread) => thread.id === crossTabThread.id),
  "跨标签 storage 更新按稳定线程 ID 合并，不用旧快照覆盖另一页的新线程",
);
const terminalThread = {
  ...crossTabThread,
  msgs: crossTabThread.msgs.map((msg) => msg.role === "assistant" ? { ...msg, state: "completed", text: "已完成" } : msg),
};
windowListeners.get("storage")?.({
  key: "gr_chat",
  newValue: JSON.stringify({ v: 1, cur: crossTabThread.id, threads: [terminalThread], removed: {} }),
});
state = chat.getChat();
ok(
  state.threads.find((thread) => thread.id === crossTabThread.id)?.msgs.at(-1)?.state === "completed",
  "同一毫秒的跨标签竞争优先保留终态，不让旧 running 快照复活",
);

const stoppedThread = {
  ...terminalThread,
  at: "2026-09-03T12:00:02.000Z",
  msgs: terminalThread.msgs.map((msg) => msg.role === "assistant" ? {
    ...msg,
    text: "停止前收到的部分",
    state: "canceled",
    operationIds: ["cross-turn:agent:1"],
    steps: [{
      id: "cross-turn:step:1", callId: "cross-call-1", attempt: 1,
      tool: "read", label: "读取资料", state: "canceled", startedAt: msg.at, endedAt: "2026-09-03T12:00:02.000Z",
    }],
  } : msg),
};
const lateCompletedThread = {
  ...terminalThread,
  at: "2026-09-03T12:00:03.000Z",
  msgs: terminalThread.msgs.map((msg) => msg.role === "assistant" ? {
    ...msg,
    text: "停止前收到的部分，以及停止后才到达的完整正文",
    state: "completed",
    operationIds: ["cross-turn:agent:1", "cross-turn:agent:2"],
    steps: [{
      id: "cross-turn:step:1", callId: "cross-call-1", attempt: 1,
      tool: "read", label: "读取资料", state: "done", startedAt: msg.at, endedAt: "2026-09-03T12:00:03.000Z",
    }, {
      id: "cross-turn:step:2", callId: "cross-call-2", attempt: 1,
      tool: "write", label: "晚到步骤", state: "done", startedAt: msg.at, endedAt: "2026-09-03T12:00:03.000Z",
    }],
    links: [{ kind: "screen", id: "/late", label: "晚到结果" }],
  } : msg),
};
const pendingStoppedThread = {
  ...stoppedThread,
  msgs: stoppedThread.msgs.map((msg) => msg.role === "assistant" ? {
    ...msg,
    state: "canceling",
    lifecycleRevision: 2,
    cancelIntent: {
      reason: "user",
      state: "pending",
      requestedAt: "2026-09-03T12:00:02.000Z",
      updatedAt: "2026-09-03T12:00:02.000Z",
    },
  } : msg),
};
const concurrentCompletedThread = {
  ...lateCompletedThread,
  msgs: lateCompletedThread.msgs.map((msg) => msg.role === "assistant" ? {
    ...msg,
    lifecycleRevision: 2,
  } : msg),
};
for (const merged of [
  chat.mergeChatThreads(pendingStoppedThread, concurrentCompletedThread),
  chat.mergeChatThreads(concurrentCompletedThread, pendingStoppedThread),
]) {
  const pending = merged.msgs.find((msg) => msg.role === "assistant");
  ok(
    pending?.state === "canceling"
      && pending.cancelIntent?.state === "pending"
      && pending.text === "停止前收到的部分"
      && !pending.links?.length,
    "同版本的跨标签晚到 completed 不能覆盖待确认停止",
  );
}
for (const merged of [
  chat.mergeChatThreads(stoppedThread, lateCompletedThread),
  chat.mergeChatThreads(lateCompletedThread, stoppedThread),
]) {
  const stopped = merged.msgs.find((msg) => msg.role === "assistant");
  ok(
    stopped?.state === "canceled"
      && stopped.text === "停止前收到的部分"
      && stopped.steps?.length === 1
      && stopped.steps[0].state === "canceled"
      && !stopped.links?.length
      && stopped.operationIds?.join(",") === "cross-turn:agent:1,cross-turn:agent:2",
    "跨标签停止冻结可见结果，但保留服务端清理所需的 operationId 并集",
  );
}

const sharedPrefix = [
  { id: "shared-u0", role: "user", text: "共同前缀", at: "2026-09-03T12:10:00.000Z", turnId: "shared-turn-0" },
  { id: "shared-a0", role: "assistant", text: "共同回答", at: "2026-09-03T12:10:01.000Z", turnId: "shared-turn-0", state: "completed" },
];
const tabAThread = {
  id: "same-thread-two-tabs",
  title: "共同前缀",
  at: "2026-09-03T12:12:00.000Z",
  msgs: [
    ...sharedPrefix,
    { id: "tab-a-u", role: "user", text: "A 页问题", at: "2026-09-03T12:11:00.000Z", turnId: "tab-a-turn" },
    { id: "tab-a-a", role: "assistant", text: "A 页完整回答", at: "2026-09-03T12:11:01.000Z", turnId: "tab-a-turn", state: "completed" },
  ],
};
const tabBThread = {
  id: "same-thread-two-tabs",
  title: "共同前缀",
  at: "2026-09-03T12:13:00.000Z",
  msgs: [
    ...sharedPrefix,
    { id: "tab-b-u", role: "user", text: "B 页问题", at: "2026-09-03T12:11:30.000Z", turnId: "tab-b-turn" },
    { id: "tab-b-a", role: "assistant", text: "B 页完整回答", at: "2026-09-03T12:11:31.000Z", turnId: "tab-b-turn", state: "completed" },
  ],
};
const stateA = { v: 1, cur: tabAThread.id, threads: [tabAThread], removed: {} };
const stateB = { v: 1, cur: tabBThread.id, threads: [tabBThread], removed: {} };
const mergedAB = chat.mergeChatSnapshots(stateA, stateB);
const mergedBA = chat.mergeChatSnapshots(stateB, stateA);
ok(
  mergedAB.threads[0].msgs.map((msg) => msg.turnId).filter((id, i, ids) => ids.indexOf(id) === i).join(",")
    === "shared-turn-0,tab-a-turn,tab-b-turn",
  "同一会话两个标签页并发新增不同完整问答时按 turnId 保留两轮",
);
ok(JSON.stringify(mergedAB.threads) === JSON.stringify(mergedBA.threads), "轮次级合并与输入方向无关并可确定收敛");

chat.replaceThreads([tabAThread], {});
windowListeners.get("storage")?.({ key: "gr_chat", newValue: JSON.stringify(stateB) });
const persistedUnion = JSON.parse(mem.get("gr_chat"));
ok(
  persistedUnion.threads[0].msgs.some((msg) => msg.id === "tab-a-a")
    && persistedUnion.threads[0].msgs.some((msg) => msg.id === "tab-b-a"),
  "跨标签轮次并集写回共享存储，刷新不会退回最后写入的单一分支",
);

const tombstoned = {
  ...tabAThread,
  at: "2026-09-03T12:14:00.000Z",
  msgs: sharedPrefix,
  removedMsgs: { "tab-a-u": "2026-09-03T12:14:00.000Z", "tab-a-a": "2026-09-03T12:14:00.000Z" },
};
const noResurrection = chat.mergeChatThreads(tombstoned, tabAThread);
ok(
  !noResurrection.msgs.some((msg) => msg.turnId === "tab-a-turn"),
  "显式截断的消息墓碑阻止旧标签页复活已删除回答",
);

const retryThread = chat.newThread();
const retryOriginal = chat.beginTurn({ threadId: retryThread, text: "补充额度后继续" });
chat.recordTurnOperation(retryThread, retryOriginal.turnId, `${retryOriginal.turnId}:agent:2`);
const retryStep = chat.addTurnStep(retryThread, retryOriginal.turnId, {
  id: `${retryOriginal.turnId}:tool-effect:stable`,
  callId: `${retryOriginal.turnId}:call:stable`,
  signature: "stable",
  attempt: 1,
  tool: "create_opportunity",
  label: "加入机会管线",
  state: "running",
});
chat.patchTurnStep(retryThread, retryOriginal.turnId, retryStep, { state: "done", detail: "已保存" });
chat.finishTurn(retryThread, retryOriginal.turnId, "failed", { error: "gr-err:no-credits:" });
const beforeRetry = structuredClone(chat.getChat().threads.find((thread) => thread.id === retryThread));
const resumedRetry = chat.retryFailedTurn(retryThread, retryOriginal.turnId);
const afterRetry = chat.getChat().threads.find((thread) => thread.id === retryThread);
const retryAssistant = afterRetry.msgs.find((msg) => msg.id === retryOriginal.msgId);
ok(
  resumedRetry?.msgId === retryOriginal.msgId
    && resumedRetry?.userMsgId === retryOriginal.userMsgId
    && afterRetry.msgs.length === beforeRetry.msgs.length
    && retryAssistant?.turnId === retryOriginal.turnId
    && retryAssistant?.state === "running",
  "失败重试原位复用 user/assistant/turn 身份，不截断后另开一轮",
);
ok(
  retryAssistant?.operationIds?.at(-1) === `${retryOriginal.turnId}:agent:2`
    && retryAssistant?.steps?.[0]?.state === "done"
    && retryAssistant?.steps?.[0]?.callId === `${retryOriginal.turnId}:call:stable`,
  "失败重试保留原 operation 与已完成工具收据，不把成功步骤重新排队",
);

const timeoutRetryThread = chat.newThread();
const timeoutRetry = chat.beginTurn({ threadId: timeoutRetryThread, text: "超时后原位重试" });
chat.addTurnStep(timeoutRetryThread, timeoutRetry.turnId, {
  id: `${timeoutRetry.turnId}:tool:retry-stable`,
  callId: "retry-stable",
  attempt: 1,
  tool: "write",
  label: "保存机会",
  state: "running",
});
chat.requestTurnCancellation(timeoutRetryThread, timeoutRetry.turnId, "timeout", "gr-err:timeout:");
chat.confirmTurnCancellation(timeoutRetryThread, timeoutRetry.turnId);
const staleCanceledThread = structuredClone(
  chat.getChat().threads.find((thread) => thread.id === timeoutRetryThread),
);
chat.retryFailedTurn(timeoutRetryThread, timeoutRetry.turnId);
chat.reconcileTurnStepReceipt(
  timeoutRetryThread,
  timeoutRetry.turnId,
  "retry-stable",
  2,
  { state: "done", detail: "服务端第二次尝试已完成" },
);
const resumedTimeoutThread = structuredClone(
  chat.getChat().threads.find((thread) => thread.id === timeoutRetryThread),
);
for (const merged of [
  chat.mergeChatThreads(staleCanceledThread, resumedTimeoutThread),
  chat.mergeChatThreads(resumedTimeoutThread, staleCanceledThread),
]) {
  const assistant = merged.msgs.find((msg) => msg.id === timeoutRetry.msgId);
  ok(
    assistant?.state === "running"
      && assistant.cancelIntent?.state === "cleared"
      && assistant.steps?.[0]?.state === "done"
      && assistant.steps?.[0]?.attempt === 2
      && assistant.lifecycleRevision > staleCanceledThread.msgs.find((msg) => msg.id === timeoutRetry.msgId).lifecycleRevision,
    "重试的生命周期版本、cleared 墓碑与 receipt attempt 阻止旧标签页复活取消终态",
  );
}

if (failures.length) {
  console.error(`\n助手生命周期回归失败：${failures.length} 条。`);
  process.exit(1);
}
console.log("\n助手生命周期回归通过：归属、100 次终态竞争、后台子任务、取消、恢复与旧记录迁移均只有一份事实。");
