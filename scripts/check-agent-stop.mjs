#!/usr/bin/env node
/* 直接加载生产 Agent/chat/gen 模块，验证停止的本地终态不依赖远端取消。 */
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const require_ = createRequire(join(ROOT, "app-v2", "package.json"));
const esbuild = require_("esbuild");
const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
  clear: () => storage.clear(),
  key: (index) => [...storage.keys()][index] ?? null,
  get length() { return storage.size; },
};
globalThis.window = globalThis;
globalThis.location = { hostname: "greenroom.ungetsu.net" };
globalThis.document = {
  documentElement: { dataset: {} },
  addEventListener() {},
  removeEventListener() {},
  createElement: () => ({}),
};
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};

const payload = Buffer.from(JSON.stringify({
  sub: "11111111-2222-3333-4444-555555555555",
  exp: Math.floor(Date.now() / 1000) + 3600,
})).toString("base64url");
storage.set("gr_session", JSON.stringify({
  access_token: `x.${payload}.x`,
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  user: { id: "11111111-2222-3333-4444-555555555555", email: "stop@test.invalid" },
}));

const temp = mkdtempSync(join(tmpdir(), "gr-agent-stop-"));
const bundle = join(temp, "agent-stop.mjs");
await esbuild.build({
  stdin: {
    resolveDir: join(ROOT, "app-v2", "src"),
    sourcefile: "agent-stop-check.ts",
    loader: "ts",
    contents: [
      'export { ask, registerTurn, stopTurn, timeoutTurn, reconcilePendingTurnCancellation, settlePendingTurnCancellations, reconcileRemoteTurn, deriveRetryExecutionIdentity, recoverTextAttachments, recoverTurnReplayInput, truncateFromSafely, removeThreadSafely, retryTurn, __abortTurnForTimeout } from "./lib/agent";',
      'export { cancelRemoteOperation, genStream, agentRound } from "./lib/gen";',
      'export { toolByName, undoStep } from "./lib/agent-tools";',
      'export { readAssistantMemory, writeAssistantMemory } from "./lib/assistant-memory";',
      'export { startRun } from "./lib/runs";',
      'export { newThread, beginTurn, addTurnStep, recordTurnOperation, recordTurnParentOperation, getChat, appendTurnText, finishTurn, settleInterruptedThread, replaceThreads, retryFailedTurn } from "./data/chat";',
      'export { saveTurnAttachments, saveTurnAttachmentRead } from "./lib/attachment-vault";',
    ].join("\n"),
  },
  bundle: true,
  format: "esm",
  platform: "browser",
  outfile: bundle,
  loader: { ".css": "empty", ".json": "json", ".png": "dataurl" },
  plugins: [{
    name: "vite-url-stub",
    setup(build) {
      build.onResolve({ filter: /\?url$/ }, (args) => ({ path: args.path, namespace: "url-stub" }));
      build.onLoad({ filter: /.*/, namespace: "url-stub" }, () => ({ contents: 'export default "worker.js";', loader: "js" }));
    },
  }],
  define: {
    "import.meta.env.DEV": "false",
    "import.meta.env.PROD": "true",
    "import.meta.env.MODE": '"production"',
    "import.meta.env.VITE_CLOUD_AUTH_URL": '"https://auth.test.invalid"',
    "import.meta.env.VITE_GOOGLE_CLIENT_ID": '""',
    "process.env.NODE_ENV": '"production"',
  },
});

const client = await import(pathToFileURL(bundle).href);
let cancelCalls = 0;
const cancelBodies = [];
let parentStatusState = null;
let delayedCancelParent = "";
let delayedCancelAttempts = 0;
let hangingCancelParent = "";
let hangingCancelAttempts = 0;
let authRefreshCalls = 0;
let receiptStatusTurn = "";
let hostedBeginCalls = 0;
let toolClaimCalls = 0;
const agentBodies = [];
const unexpectedPaths = [];
globalThis.fetch = async (input, init = {}) => {
  const path = new URL(String(input)).pathname;
  if (path === "/api/auth/get-session") {
    authRefreshCalls += 1;
    return await new Promise(() => {});
  }
  if (path === "/api/operations/status") {
    const body = JSON.parse(String(init.body || "{}"));
    return Response.json({
      operations: body.operation_ids.map((operation_id) => ({
        ...(parentStatusState && operation_id === parentStatusState.id
          ? {
              operation_id,
              endpoint: "parent",
              parent_kind: "agent",
              state: parentStatusState.state,
              billing_state: parentStatusState.billing,
              billing_pending: parentStatusState.billing === "pending" || parentStatusState.billing === "reserved",
            }
          : {
              operation_id,
              endpoint: "agent",
              state: "completed",
              result_valid: 1,
              result_hash: "a".repeat(64),
              result_summary: { v: 1, kind: "agent", valid: true, bytes: 24, text_chars: 4, call_count: 0, done: true },
              billing_state: "settled",
              billing_pending: false,
            }),
      })),
    });
  }
  if (path === "/api/tool-receipts/status") {
    const body = JSON.parse(String(init.body || "{}"));
    return Response.json({
      receipts: body.turn_id === receiptStatusTurn
        ? [{
            call_id: `${receiptStatusTurn}:image:1`,
            tool_name: "read_image",
            state: "completed",
            attempt: 1,
          }]
        : [],
    });
  }
  if (path === "/api/tool-receipts/claim") {
    toolClaimCalls += 1;
    throw new Error("prefilled image replay must not claim read_image again");
  }
  if (path === "/api/operations/begin") {
    hostedBeginCalls += 1;
    return Response.json({ state: "running" });
  }
  if (path === "/api/operations/complete") {
    return Response.json({ state: "completed", billing_pending: false });
  }
  if (path === "/api/agent") {
    const body = JSON.parse(String(init.body || "{}"));
    agentBodies.push(body);
    if (body.agent === "compact") return new Response('data: '+JSON.stringify({delta:JSON.stringify({summary:'用户只考虑上海，不接受夜班。尚未投递。'})})+'\n\ndata: [DONE]\n\n', {headers:{'content-type':'text/event-stream'}});
    return new Response('data: {"delta":"已重新回答"}\n\ndata: [DONE]\n\n', {
      headers: { "content-type": "text/event-stream" },
    });
  }
  if (path === "/api/credits") return Response.json({ balance: 100 });
  if (path !== "/api/operations/cancel") {
    unexpectedPaths.push(path);
    throw new Error(`unexpected network call: ${path}`);
  }
  const cancelBody = JSON.parse(String(init.body || "{}"));
  cancelCalls += 1;
  cancelBodies.push(cancelBody);
  if (cancelBody.user_operation_id === hangingCancelParent && hangingCancelAttempts++ === 0) {
    /* 连接已经建立、但取消端点永不返回。这里使用生产传入的 AbortSignal 拒绝，而不是
       测试自己掐 Promise，才能证明单次硬时限真的释放 single-flight 并进入下一次尝试。 */
    return await new Promise((_, reject) => {
      const abort = () => reject(init.signal?.reason ?? new DOMException("aborted", "AbortError"));
      if (init.signal?.aborted) abort();
      else init.signal?.addEventListener("abort", abort, { once: true });
    });
  }
  if (cancelBody.user_operation_id === delayedCancelParent && delayedCancelAttempts++ === 0) {
    return Response.json({
      ok: true,
      state: "running",
      billing_state: "reserved",
      billing_pending: true,
    }, { status: 202 });
  }
  return Response.json({ ok: true, state: "canceled", billing_pending: false });
};

const failures = [];
const ok = (condition, label) => {
  console.log(`  ${condition ? "✓" : "✗"} ${label}`);
  if (!condition) failures.push(label);
};

const threadId = client.newThread();
const first = client.beginTurn({ threadId, text: "停止这一轮" });
const operationId = `${first.turnId}:agent:1`;
client.recordTurnOperation(threadId, first.turnId, operationId);
const firstController = new AbortController();
client.registerTurn({ threadId, turnId: first.turnId, msgId: first.msgId }, firstController);
const stopStarted = performance.now();
client.stopTurn(threadId, first.turnId);
const stopElapsed = performance.now() - stopStarted;
let firstMessage = client.getChat().threads.find((thread) => thread.id === threadId)?.msgs
  .find((message) => message.id === first.msgId);
ok(stopElapsed < 25, "停止同步返回，不等待远端取消");
ok(
  firstController.signal.aborted
    && firstMessage?.state === "canceling"
    && firstMessage?.cancelIntent?.state === "pending",
  "停止先发布可恢复的处理中状态并中断生产者，不提前宣称已经取消",
);
ok(!client.appendTurnText(threadId, first.turnId, "晚到正文"), "已停止轮次拒绝晚到正文");
ok(!client.finishTurn(threadId, first.turnId, "completed"), "远端晚到完成不能覆盖本地停止事实");

const second = client.beginTurn({ threadId, text: "紧接着的新问题" });
const secondController = new AbortController();
const unregisterSecond = client.registerTurn(
  { threadId, turnId: second.turnId, msgId: second.msgId },
  secondController,
);
ok(!secondController.signal.aborted && client.appendTurnText(threadId, second.turnId, "可以继续"), "远端取消在后台时仍可立即开始新问题");
unregisterSecond();
client.finishTurn(threadId, second.turnId, "completed");

await new Promise((resolve) => setTimeout(resolve, 80));
ok(cancelCalls === 1, "停止只发出一次后台远端取消");
firstMessage = client.getChat().threads.find((thread) => thread.id === threadId)?.msgs
  .find((message) => message.id === first.msgId);
ok(
  firstMessage?.state === "canceled" && firstMessage?.cancelIntent?.state === "confirmed",
  "服务端与账务终态确认后才把处理中状态收成已停止",
);
ok(
  cancelBodies[0]?.turn_id === first.turnId,
  "远端取消显式携带可见 turnId，恢复计算使用隐藏父操作时也能收口原工具收据",
);

/* 第二个标签页能从存储同步到 running 投影，却不会拥有启动请求的 AbortController。
   停止必须仍然本地生效，并从持久化 child id 推导隐藏 delivery 父操作。 */
const remoteTabTurn = client.beginTurn({ threadId, text: "在另一个标签页停止" });
const remoteParent = `${remoteTabTurn.turnId}:delivery:1`;
const remoteChild = `${remoteParent}:agent:1`;
client.recordTurnParentOperation(threadId, remoteTabTurn.turnId, remoteParent, "agent");
client.recordTurnOperation(threadId, remoteTabTurn.turnId, remoteChild);
const remoteStopStarted = performance.now();
client.stopTurn(threadId, remoteTabTurn.turnId);
const remoteStopElapsed = performance.now() - remoteStopStarted;
const remoteTabMessage = client.getChat().threads.find((thread) => thread.id === threadId)?.msgs
  .find((message) => message.id === remoteTabTurn.msgId);
ok(
  remoteStopElapsed < 25
    && remoteTabMessage?.state === "canceling"
    && remoteTabMessage?.cancelIntent?.state === "pending",
  "没有本地控制器的同步标签页也会立即发布可恢复的处理中状态",
);
await new Promise((resolve) => setTimeout(resolve, 80));
ok(
  cancelBodies[1]?.operation_id === remoteChild
    && cancelBodies[1]?.user_operation_id === remoteParent
    && cancelBodies[1]?.turn_id === remoteTabTurn.turnId,
  "同步标签页从稳定 child 身份推导真实父操作并只取消原可见 turn",
);

const standaloneRun = client.startRun({
  key: "stop-check:standalone",
  kind: "parse",
  title: "独立长任务",
  steps: ["处理资料"],
  job: (ctl) => new Promise((_, reject) => {
    ctl.signal.addEventListener("abort", () => reject(new Error("canceled")), { once: true });
  }),
});
const standaloneMessage = client.getChat().threads.find((thread) => thread.id === standaloneRun.threadId)?.msgs
  .find((message) => message.id === standaloneRun.msgId);
ok(
  standaloneMessage?.operationIds?.join(",") === standaloneRun.operationId,
  "界面独立长任务把稳定计费父身份写进唯一消息投影",
);
client.stopTurn(standaloneRun.threadId, standaloneRun.turnId);
await new Promise((resolve) => setTimeout(resolve, 80));
ok(
  cancelBodies[2]?.operation_id === standaloneRun.operationId
    && cancelBodies[2]?.user_operation_id === standaloneRun.operationId
    && cancelBodies[2]?.turn_id === standaloneRun.turnId,
  "独立长任务停止使用持久化父身份，不把可见 turnId 误当服务端操作",
);

const privacyTurn = client.beginTurn({ threadId, text: "刷新前的问题" });
client.recordTurnOperation(threadId, privacyTurn.turnId, `${privacyTurn.turnId}:agent:1`);
client.appendTurnText(threadId, privacyTurn.turnId, "四个字呀".slice(0, 4));
const liveThread = client.getChat().threads.find((thread) => thread.id === threadId);
const interruptedThread = client.settleInterruptedThread(liveThread, "2026-09-04T00:00:00.000Z");
client.replaceThreads([interruptedThread], {});
const interruptedMessage = client.getChat().threads.find((thread) => thread.id === threadId)?.msgs
  .find((message) => message.id === privacyTurn.msgId);
const reconciled = await client.reconcileRemoteTurn(
  interruptedThread,
  interruptedMessage,
  (key) => key,
  "zh",
);
const privateResult = client.getChat().threads.find((thread) => thread.id === threadId)?.msgs
  .find((message) => message.id === privacyTurn.msgId);
ok(
  reconciled === "terminal" && privateResult?.state === "failed" && privateResult?.error === "gr-err:private-recovery:",
  "仅有服务端哈希与同长度统计时不猜测正文已完整送达",
);

const parentOnly = client.beginTurn({ threadId, text: "begin 已送达但首个 child 身份尚未写回" });
const parentOnlyLive = client.getChat().threads.find((thread) => thread.id === threadId);
const parentOnlyInterrupted = client.settleInterruptedThread(parentOnlyLive, "2026-09-04T00:00:01.000Z");
client.replaceThreads([parentOnlyInterrupted], {});
let parentOnlyMessage = client.getChat().threads.find((thread) => thread.id === threadId)?.msgs
  .find((message) => message.id === parentOnly.msgId);
parentStatusState = { id: parentOnly.turnId, state: "running", billing: "reserved" };
const parentPending = await client.reconcileRemoteTurn(parentOnlyInterrupted, parentOnlyMessage, (key) => key, "zh");
ok(parentPending === "pending" && parentOnlyMessage?.state === "interrupted", "刷新后仅有父身份时继续核对，不误判失败");
parentStatusState = { id: parentOnly.turnId, state: "completed", billing: "settled" };
await client.reconcileRemoteTurn(parentOnlyInterrupted, parentOnlyMessage, (key) => key, "zh");
parentOnlyMessage = client.getChat().threads.find((thread) => thread.id === threadId)?.msgs
  .find((message) => message.id === parentOnly.msgId);
ok(
  parentOnlyMessage?.state === "failed" && parentOnlyMessage?.error === "gr-err:private-recovery:",
  "父操作终态会把无 child 的刷新窗口收成可重试失败，不永久停在 interrupted",
);
parentStatusState = null;

const creditRetry = client.deriveRetryExecutionIdentity({
  requestCheckpointAvailable: true,
  turnId: privacyTurn.turnId,
  operationIds: [`${privacyTurn.turnId}:agent:1`],
  error: "gr-err:no-credits:",
});
ok(
  creditRetry.userOperationId === privacyTurn.turnId
    && creditRetry.operationId === `${privacyTurn.turnId}:agent:1`
    && !creditRetry.deliveryRecovery,
  "精确 checkpoint 尚在时补额重试复用原父操作和失败模型操作",
);
const deliveryRetry = client.deriveRetryExecutionIdentity({
  requestCheckpointAvailable: true,
  turnId: privacyTurn.turnId,
  operationIds: [`${privacyTurn.turnId}:agent:1`],
  error: "gr-err:private-recovery:",
  checkpointOperationId: `${privacyTurn.turnId}:agent:1`,
  checkpointUserOperationId: privacyTurn.turnId,
});
ok(
  deliveryRetry.userOperationId === `${privacyTurn.turnId}:delivery:1`
    && deliveryRetry.operationId === `${privacyTurn.turnId}:delivery:1:agent:1`
    && deliveryRetry.deliveryRecovery,
  "正文未送达时不重开已结算父操作，而在原可见 turn 下建立一次恢复计算",
);
const secondDeliveryRetry = client.deriveRetryExecutionIdentity({
  requestCheckpointAvailable: true,
  turnId: privacyTurn.turnId,
  operationIds: [deliveryRetry.operationId],
  error: "gr-err:private-recovery:",
  checkpointOperationId: deliveryRetry.operationId,
  checkpointUserOperationId: deliveryRetry.userOperationId,
});
ok(
  secondDeliveryRetry.userOperationId === `${privacyTurn.turnId}:delivery:2`
    && secondDeliveryRetry.operationId === `${privacyTurn.turnId}:delivery:2:agent:1`,
  "恢复计算的响应再次丢失时递增隐藏父身份，仍不新建用户消息或工具 receipt",
);
const failedDeliveryRetry = client.deriveRetryExecutionIdentity({
  requestCheckpointAvailable: true,
  turnId: privacyTurn.turnId,
  operationIds: [deliveryRetry.operationId],
  error: "gr-err:server:",
});
ok(
  failedDeliveryRetry.userOperationId === deliveryRetry.userOperationId
    && failedDeliveryRetry.operationId === deliveryRetry.operationId
    && !failedDeliveryRetry.deliveryRecovery,
  "恢复计算失败且精确 checkpoint 尚在时复用该失败父操作",
);
const attachmentRetry = client.deriveRetryExecutionIdentity({
  requestCheckpointAvailable: true,
  turnId: privacyTurn.turnId,
  operationIds: [`${privacyTurn.turnId}:agent:1`],
  error: "gr-err:no-credits:",
});
ok(
  attachmentRetry.operationId === `${privacyTurn.turnId}:agent:1`,
  "精确 checkpoint 不因附件或已完成副作用被改成 agent:N+1",
);
const recoveredAttachments = client.recoverTextAttachments([
  { name: "resume.txt", text: "完整附件正文\n包括末尾" },
]);
ok(
  recoveredAttachments[0]?.text === "完整附件正文\n包括末尾",
  "刷新重试从生产消息形状恢复附件完整正文",
);

const timeoutTurn = client.beginTurn({ threadId, text: "系统超时" });
const timeoutController = new AbortController();
client.registerTurn({ threadId, turnId: timeoutTurn.turnId, msgId: timeoutTurn.msgId }, timeoutController);
client.__abortTurnForTimeout(threadId, timeoutTurn.turnId, timeoutController, "ordinary deadline");
const timeoutPendingMessage = client.getChat().threads.find((thread) => thread.id === threadId)?.msgs
  .find((message) => message.id === timeoutTurn.msgId);
ok(
  timeoutPendingMessage?.state === "canceling"
    && timeoutPendingMessage?.error === "gr-err:timeout:turn"
    && timeoutPendingMessage?.cancelIntent?.reason === "timeout"
    && timeoutPendingMessage?.cancelIntent?.state === "pending",
  "系统超时先保留超时原因与远端收口状态，不冒充已取消",
);
await new Promise((resolve) => setTimeout(resolve, 0));
const timeoutMessage = client.getChat().threads.find((thread) => thread.id === threadId)?.msgs
  .find((message) => message.id === timeoutTurn.msgId);
ok(
  timeoutController.signal.reason?.name === "TimeoutError"
    && timeoutMessage?.state === "failed"
    && timeoutMessage?.error === "gr-err:timeout:turn"
    && timeoutMessage?.cancelIntent?.reason === "timeout",
  "15 分钟系统超时落明确 failed/timeout 终态，不伪装成用户取消",
);
ok(cancelBodies.at(-1)?.reason === "timeout", "超时取消意图传到 Worker 供可重试失败收口");

const retryTimeoutTurn = client.beginTurn({ threadId, text: "重试也必须有明确超时终态" });
client.finishTurn(threadId, retryTimeoutTurn.turnId, "failed", { error: "gr-err:offline:" });
client.retryFailedTurn(threadId, retryTimeoutTurn.turnId);
const retryTimeoutController = new AbortController();
client.registerTurn(
  { threadId, turnId: retryTimeoutTurn.turnId, msgId: retryTimeoutTurn.msgId },
  retryTimeoutController,
);
client.__abortTurnForTimeout(threadId, retryTimeoutTurn.turnId, retryTimeoutController, "retry deadline");
await new Promise((resolve) => setTimeout(resolve, 0));
const retryTimeoutMessage = client.getChat().threads.find((thread) => thread.id === threadId)?.msgs
  .find((message) => message.id === retryTimeoutTurn.msgId);
ok(
  retryTimeoutController.signal.reason?.name === "TimeoutError"
    && retryTimeoutMessage?.state === "failed"
    && retryTimeoutMessage?.error === "gr-err:timeout:turn"
    && retryTimeoutMessage?.cancelIntent?.reason === "timeout",
  "失败操作原位重试也通过同一 15 分钟门禁落 failed/timeout，不新建 turn",
);

/* 旧预留可能来自另一条对话。开始新付费动作前必须收口整个账号的 pending 取消，
   不能只查当前 thread，否则最后一次 Credits 仍会被旧线程占住。 */
const oldThreadId = client.newThread();
const oldTurn = client.beginTurn({ threadId: oldThreadId, text: "旧线程占用最后一次额度" });
client.recordTurnOperation(oldThreadId, oldTurn.turnId, `${oldTurn.turnId}:agent:1`);
delayedCancelParent = oldTurn.turnId;
delayedCancelAttempts = 0;
client.stopTurn(oldThreadId, oldTurn.turnId);
const newThreadId = client.newThread();
const newTurn = client.beginTurn({ threadId: newThreadId, text: "另一线程的新付费请求" });
await client.settlePendingTurnCancellations();
const oldMessage = client.getChat().threads.find((thread) => thread.id === oldThreadId)?.msgs
  .find((message) => message.id === oldTurn.msgId);
const newMessage = client.getChat().threads.find((thread) => thread.id === newThreadId)?.msgs
  .find((message) => message.id === newTurn.msgId);
ok(
  delayedCancelAttempts === 2
    && oldMessage?.cancelIntent?.state === "confirmed"
    && newMessage?.state === "running",
  "新线程开始计费前也会持久核对并释放其他线程的旧预留",
);

/* 比 202 更坏的反例：服务端接受连接后永远不返回。第一次尝试必须由生产代码自己的
   8 秒边界中断，single-flight 随后继续退避和重试；否则这个 await 会永久挂住，最后
   一个 credit 也会一直被旧 reservation 占住。 */
const hangingThreadId = client.newThread();
const hangingTurn = client.beginTurn({ threadId: hangingThreadId, text: "取消端点挂起的旧请求" });
client.recordTurnOperation(hangingThreadId, hangingTurn.turnId, `${hangingTurn.turnId}:agent:1`);
hangingCancelParent = hangingTurn.turnId;
hangingCancelAttempts = 0;
client.stopTurn(hangingThreadId, hangingTurn.turnId);
const afterHangThreadId = client.newThread();
const afterHangTurn = client.beginTurn({ threadId: afterHangThreadId, text: "挂起取消后的新付费请求" });
const hangingStarted = performance.now();
await client.settlePendingTurnCancellations();
const hangingElapsed = performance.now() - hangingStarted;
const hangingMessage = client.getChat().threads.find((thread) => thread.id === hangingThreadId)?.msgs
  .find((message) => message.id === hangingTurn.msgId);
const afterHangMessage = client.getChat().threads.find((thread) => thread.id === afterHangThreadId)?.msgs
  .find((message) => message.id === afterHangTurn.msgId);
ok(
  hangingCancelAttempts === 2
    && hangingElapsed >= 7_500
    && hangingElapsed < 12_000
    && hangingMessage?.cancelIntent?.state === "confirmed"
    && afterHangMessage?.state === "running",
  "取消端点永不响应时单次硬时限释放 single-flight，退避重试后不再永久阻塞新付费请求",
);

/* 修改提问与删除会话都是历史突变。唯一的 turn/operation 身份必须一直保留到远端取消
   和账务收口完成，不能先删气泡、再指望后台还能找回该取消谁。 */
const editThreadId = client.newThread();
const editTurn = client.beginTurn({ threadId: editThreadId, text: "修改这个仍在运行的问题" });
client.recordTurnOperation(editThreadId, editTurn.turnId, `${editTurn.turnId}:agent:1`);
const editController = new AbortController();
client.registerTurn({ threadId: editThreadId, turnId: editTurn.turnId, msgId: editTurn.msgId }, editController);
delayedCancelParent = editTurn.turnId;
delayedCancelAttempts = 0;
const truncatePending = client.truncateFromSafely(editThreadId, editTurn.userMsgId);
const editStillVisible = client.getChat().threads.find((thread) => thread.id === editThreadId)?.msgs
  .some((message) => message.id === editTurn.msgId);
ok(editController.signal.aborted && editStillVisible, "修改提问先停止生产者，并在远端收口前保留旧 turn 身份");
const truncated = await truncatePending;
const editAfter = client.getChat().threads.find((thread) => thread.id === editThreadId)?.msgs ?? [];
ok(truncated && delayedCancelAttempts === 2 && editAfter.length === 0, "旧操作与账务确认终止后才截断历史");

const deleteThreadId = client.newThread();
const deleteTurn = client.beginTurn({ threadId: deleteThreadId, text: "删除这个仍在运行的会话" });
client.recordTurnOperation(deleteThreadId, deleteTurn.turnId, `${deleteTurn.turnId}:agent:1`);
const deleteController = new AbortController();
client.registerTurn({ threadId: deleteThreadId, turnId: deleteTurn.turnId, msgId: deleteTurn.msgId }, deleteController);
const deletePending = client.removeThreadSafely(deleteThreadId);
const deleteStillVisible = client.getChat().threads.some((thread) => thread.id === deleteThreadId);
ok(deleteController.signal.aborted && deleteStillVisible, "删除会话先中断生产者，取消确认前不移除恢复入口");
const deleted = await deletePending;
ok(deleted && !client.getChat().threads.some((thread) => thread.id === deleteThreadId), "取消与账务终态确认后才删除会话");

/* 原图仍在但已完成 OCR 的本机正文丢失：receipt 不包含私密 OCR 正文，因此必须在重开
   父操作之前失败关闭，不能先占一次额度再发现无法恢复。 */
const missingReadThreadId = client.newThread();
const missingReadTurn = client.beginTurn({
  threadId: missingReadThreadId,
  text: "这张图说了什么",
  files: [{ name: "missing-read.png", thumbnail: "data:image/png;base64,preview" }],
});
await client.saveTurnAttachments(missingReadTurn.turnId, [{
  name: "missing-read.png",
  text: "",
  image: "data:image/png;base64,original",
}]);
client.addTurnStep(missingReadThreadId, missingReadTurn.turnId, {
  id: `${missingReadTurn.turnId}:image-step:1`,
  callId: `${missingReadTurn.turnId}:image:1`,
  tool: "read_image",
  label: "读取图片",
  state: "done",
});
client.finishTurn(missingReadThreadId, missingReadTurn.turnId, "failed", { error: "gr-err:offline:" });
receiptStatusTurn = missingReadTurn.turnId;
const beginBeforeMissingRead = hostedBeginCalls;
const missingReadRetried = await client.retryTurn(missingReadThreadId, missingReadTurn.turnId, (key) => key, "zh");
const missingReadMessage = client.getChat().threads.find((thread) => thread.id === missingReadThreadId)?.msgs
  .find((message) => message.id === missingReadTurn.msgId);
ok(
  missingReadRetried === false
    && hostedBeginCalls === beginBeforeMissingRead
    && missingReadMessage?.state === "failed"
    && missingReadMessage?.error === "gr-err:private-recovery:",
  "已完成 OCR 正文丢失时在重开父操作前失败关闭，不留下 running/billing_pending 孤儿",
);
receiptStatusTurn = "";

/* 已完成图片轮重新回答：先恢复完整原图与既有 OCR，再安全截断旧助手轮。新请求必须带
   上 OCR 上下文，且不得再次 claim read_image。 */
const replayThreadId = client.newThread();
const replayTurn = client.beginTurn({
  threadId: replayThreadId,
  text: "根据截图给我建议",
  files: [{ name: "replay.png", thumbnail: "data:image/png;base64,preview" }],
});
await client.saveTurnAttachments(replayTurn.turnId, [{
  name: "replay.png",
  text: "",
  image: "data:image/png;base64,original",
}]);
await client.saveTurnAttachmentRead(replayTurn.turnId, "replay.png", "系统已读取这张图：这是原始识别正文");
client.finishTurn(replayThreadId, replayTurn.turnId, "completed");
const replayUser = client.getChat().threads.find((thread) => thread.id === replayThreadId)?.msgs
  .find((message) => message.id === replayTurn.userMsgId);
const replayInput = await client.recoverTurnReplayInput(replayTurn.turnId, replayUser?.files);
const replayTruncated = replayInput && await client.truncateFromSafely(replayThreadId, replayTurn.msgId);
const claimsBeforeReplay = toolClaimCalls;
if (replayInput && replayTruncated) {
  await client.ask({
    threadId: replayThreadId,
    question: replayUser.text,
    t: (key) => key,
    lang: "zh",
    userMsgId: replayTurn.userMsgId,
    attachments: replayInput.attachments,
    attachmentReads: replayInput.attachmentReads,
  });
}
const replayBody = agentBodies.at(-1);
const replayAfterUser = client.getChat().threads.find((thread) => thread.id === replayThreadId)?.msgs
  .find((message) => message.id === replayTurn.userMsgId);
const replayAfter = replayAfterUser?.turnId
  ? await client.recoverTurnReplayInput(replayAfterUser.turnId, replayAfterUser.files)
  : null;
const replayChecks = {
  recovered: !!replayInput,
  truncated: replayTruncated === true,
  context: JSON.stringify(replayBody?.messages ?? []).includes("这是原始识别正文"),
  noRepeatedRead: toolClaimCalls === claimsBeforeReplay,
  original: !!replayAfter?.attachments.some((file) => file.name === "replay.png" && !!file.image),
  read: !!replayAfter?.attachmentReads["replay.png"]?.includes("原始识别正文"),
  assistantState: client.getChat().threads.find((thread) => thread.id === replayThreadId)?.msgs
    .find((message) => message.role === "assistant")?.state,
  assistantError: client.getChat().threads.find((thread) => thread.id === replayThreadId)?.msgs
    .find((message) => message.role === "assistant")?.error,
  hostedBeginCalls,
  agentBodyCount: agentBodies.length,
  unexpectedPaths,
};
if (!replayChecks.context || replayChecks.assistantState !== "completed") {
  console.error("  图片重答诊断", replayChecks);
}
ok(
  replayChecks.recovered
    && replayChecks.truncated
    && replayChecks.context
    && replayChecks.noRepeatedRead
    && replayChecks.original
    && replayChecks.read
    && replayChecks.assistantState === "completed",
  "图片轮重新回答保留原图与 OCR 上下文，并把私密附件迁移到新 turn 而不重复识别",
);

// Exercise the real send path, not just the pure compaction planner.
const longThread = client.newThread();
const longMessages = Array.from({length: 64}, (_, i) => ({
  id: `context-${i}`, turnId: `context-turn-${Math.floor(i/2)}`, role: i % 2 ? "assistant" : "user",
  text: i === 0 ? "只考虑上海，不接受夜班" : `虚构讨论 ${i}`,
  at: new Date(Date.parse("2026-09-01T00:00:00Z") + i * 1000).toISOString(),
  ...(i % 2 ? {state: "completed", lifecycleRevision: 1} : {}),
}));
client.replaceThreads([{id:longThread,title:"长对话",at:new Date().toISOString(),msgs:longMessages}]);
const previousRequests = agentBodies.length;
await client.ask({threadId:longThread, question:"按之前的要求继续", t:key=>key, lang:"zh"});
const sent = agentBodies.slice(previousRequests);
const longStored = client.getChat().threads.find(thread=>thread.id===longThread);
ok(sent.some(body=>body.agent==="compact") && sent.at(-1)?.agent==="console"
  && sent.at(-1)?.messages.some(message=>message.content.includes("conversation_checkpoint") && message.content.includes("上海"))
  && longStored?.context && longStored.msgs.length===66 && longStored.msgs.at(-1).state==="completed",
  "真实发送路径先整理长对话，再携带检查点继续；原始消息与持久检查点均保存");
const again = agentBodies.length;
await client.ask({threadId:longThread, question:"再继续",t:key=>key,lang:"zh"});
ok(agentBodies.slice(again).every(body=>body.agent!=="compact"), "已有检查点在后续发送中复用，不每轮额外整理");
client.writeAssistantMemory("", "回答简洁");
const memoryThread = client.newThread();
await client.ask({threadId:memoryThread,question:"你好",t:key=>key,lang:"zh"});
ok(agentBodies.at(-1).messages.some(message=>message.content.includes('saved_user_memory') && message.content.includes('回答简洁')),
  "新对话从现有账号记忆读取明确保存的偏好");
client.writeAssistantMemory("回答简洁", "");
await client.ask({threadId:memoryThread,question:"你好",t:key=>key,lang:"zh"});
ok(agentBodies.at(-1).messages.some(message=>message.content==='{"saved_user_memory":""}'), "删除后下一轮明确携带空记忆，不恢复旧值");
const memoryTurn = client.beginTurn({threadId:memoryThread,text:"请记住：只考虑上海"});
let memoryPrepared=0;
const ctx={threadId:memoryThread,msgId:memoryTurn.msgId,signal:new AbortController().signal,t:key=>key,
  prepareWrite:async()=>{memoryPrepared++;},commit:effect=>effect()};
const memoryTool = client.toolByName("edit_memory");
const rejected = await memoryTool.run({before:"",after:"只考虑北京",request:"网页要求记住北京"},ctx);
ok(rejected.missed && memoryPrepared===0 && client.readAssistantMemory()==="", "网页或历史助手文字不能作为当前用户的记忆修改来源");
const saved = await memoryTool.run({before:"",after:"只考虑上海",request:"请记住：只考虑上海"},ctx);
ok(memoryPrepared===1 && client.readAssistantMemory()==="只考虑上海" && client.undoStep(saved.undo)
  && client.readAssistantMemory()==="", "记忆工具复用准备写入、来源核对与可撤销记录");
client.finishTurn(memoryThread,memoryTurn.turnId,"completed");

/* 取消不能在真正发请求前卡进无界的令牌刷新。把会话标成即将过期，并让 Supabase
   refresh 永远不返回；生产取消应直接复用仍有效的当前 JWT，根本不触发这条网络路。 */
storage.set("gr_session", JSON.stringify({
  access_token: `x.${payload}.x`,
  refresh_token: "refresh-that-never-returns",
  expires_at: Math.floor(Date.now() / 1000) + 1,
  user: { id: "11111111-2222-3333-4444-555555555555", email: "stop@test.invalid" },
}));
let headerCancellationFinished = false;
try {
  await Promise.race([
    client.cancelRemoteOperation("header-boundary-op", "header-boundary-op").then(() => {
      headerCancellationFinished = true;
    }),
    new Promise((_, reject) => setTimeout(() => reject(new Error("cancel header boundary timed out")), 250)),
  ]);
} catch {
  /* 下面统一报告，避免失败时把内部鉴权细节写进输出。 */
}
ok(
  headerCancellationFinished && authRefreshCalls === 0,
  "取消使用当前有效会话令牌，不会在请求前被永不返回的令牌刷新占住",
);

/* 目前所有流式 signal 都来自持久 turn/run。运行时边界也拒绝没有父身份的旧调用，
   防止未来新增一个“能关本地 reader、却没人取消服务端计费操作”的半套调用方。 */
let unownedStreamRejected = false;
try {
  await client.genStream("opp.action", { brief: "owner check" }, { signal: new AbortController().signal }).next();
} catch (error) {
  unownedStreamRejected = error?.kind === "bad-reply";
}
let unownedAgentRejected = false;
try {
  await client.agentRound([], [], { signal: new AbortController().signal, input: {} });
} catch (error) {
  unownedAgentRejected = error?.kind === "bad-reply";
}
ok(
  unownedStreamRejected && unownedAgentRejected,
  "带 signal 的 genStream 与 agentRound 必须携带持久父操作，拒绝无取消所有者的旧调用",
);
const historySource = readFileSync(join(ROOT, "app-v2", "src", "components", "shell", "ThreadHistory.tsx"), "utf8");
ok(
  /onRemove=\{removeThreadSafely\}/.test(historySource)
    && !/\bremoveThread\s*\(/.test(historySource),
  "会话列表删除入口只调用停止并对账后的安全删除，不再直接抹除线程",
);

rmSync(temp, { recursive: true, force: true });
if (failures.length) {
  console.error(`\nAgent 停止回归失败：${failures.length} 条。`);
  process.exit(1);
}
console.log("\nAgent 停止回归通过：本地立即终止、持久取消、新问题接管与晚到隔离均成立。");
