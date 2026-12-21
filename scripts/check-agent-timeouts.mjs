#!/usr/bin/env node
/* 生产流协议的三段网络超时必须保留不同原因；工具与整轮超时也使用同一稳定标签。 */
import { createRequire } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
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
  user: { id: "11111111-2222-3333-4444-555555555555", email: "timeouts@test.invalid" },
}));

const temp = mkdtempSync(join(tmpdir(), "gr-agent-timeouts-"));
const bundle = join(temp, "timeouts.mjs");
await esbuild.build({
  stdin: {
    resolveDir: join(ROOT, "app-v2", "src"),
    sourcefile: "agent-timeouts-check.ts",
    loader: "ts",
    contents: [
      'export { agentRound } from "./lib/gen";',
      'export { ApiError } from "./lib/api";',
      'export { errTag } from "./lib/err-text";',
      'export { ask, retryTurn, __abortTurnForTimeout } from "./lib/agent";',
      'export { newThread, beginTurn, getChat } from "./data/chat";',
      'export { readImage } from "./lib/vision";',
      'export { startRun, cancelRun, retryRun, getRun } from "./lib/runs";',
      'export { startParse, parseKey } from "./lib/parse-run";',
      'export { jdSpec } from "./lib/assistant";',
      'export { getWorkspace } from "./data/store";',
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
    "import.meta.env.VITE_SUPABASE_URL": '""',
    "import.meta.env.VITE_SUPABASE_ANON_KEY": '""',
    "import.meta.env.VITE_GOOGLE_CLIENT_ID": '""',
    "process.env.NODE_ENV": '"production"',
  },
});

const client = await import(pathToFileURL(bundle).href);
const failures = [];
const ok = (condition, label) => {
  console.log(`  ${condition ? "✓" : "✗"} ${label}`);
  if (!condition) failures.push(label);
};

const enc = new TextEncoder();
async function observe(mode) {
  globalThis.fetch = async (input, init = {}) => {
    const path = new URL(String(input)).pathname;
    if (path === "/api/operations/cancel") {
      return Response.json({ ok: true, state: "failed", billing_pending: false });
    }
    if (path === "/api/credits") return Response.json({ balance: 10 });
    if (path !== "/api/agent") throw new Error(`unexpected request: ${path}`);
    if (mode === "connect") {
      return await new Promise((_, reject) => {
        const abort = () => reject(init.signal?.reason ?? new DOMException("aborted", "AbortError"));
        if (init.signal?.aborted) abort();
        else init.signal?.addEventListener("abort", abort, { once: true });
      });
    }
    return new Response(new ReadableStream({
      start(controller) {
        if (mode === "body") controller.enqueue(enc.encode('data: {"delta":"已收到"}\n\n'));
      },
    }), { status: 200, headers: { "content-type": "text/event-stream" } });
  };
  try {
    await client.agentRound([], [], {
      operationId: `timeout-${mode}`,
      userOperationId: `timeout-${mode}`,
      timeoutMs: 30,
      input: {},
    });
    return null;
  } catch (error) {
    return { kind: error.kind, phase: error.timeoutPhase, tag: client.errTag(error) };
  }
}

for (const phase of ["connect", "first-byte", "body"]) {
  const result = await observe(phase);
  ok(
    result?.kind === "timeout" && result.phase === phase && result.tag === `gr-err:timeout:${phase}`,
    `${phase} 超时保留独立、可持久化的原因`,
  );
}
for (const phase of ["tool", "turn"]) {
  const error = new client.ApiError("timeout", "timeout", undefined, phase);
  ok(client.errTag(error) === `gr-err:timeout:${phase}`, `${phase} 超时使用稳定存档标签`);
}

/* 上面的断言核对传输层归因；下面再走真实 ask/retryTurn，让归因穿过生产 catch、
   持久取消和聊天投影，避免底层分得清、最终消息却一律被写成 turn。 */
let activePhase = "connect";
let requestPaths = [];
globalThis.fetch = async (input, init = {}) => {
  const path = new URL(String(input)).pathname;
  requestPaths.push(path);
  if (path === "/api/operations/begin") {
    return Response.json({ ok: true, state: "running", billing_state: "reserved", billing_pending: true });
  }
  if (path === "/api/operations/cancel") {
    return Response.json({ ok: true, state: "canceled", billing_state: "released", billing_pending: false });
  }
  if (path === "/api/credits") return Response.json({ balance: 10 });
  if (path !== "/api/agent") throw new Error(`unexpected request: ${path}`);
  if (activePhase === "connect") throw new DOMException("connect deadline", "TimeoutError");
  let emitted = false;
  return new Response(new ReadableStream({
    pull(controller) {
      if (activePhase === "body" && !emitted) {
        emitted = true;
        controller.enqueue(enc.encode('data: {"delta":"已收到"}\n\n'));
        return;
      }
      controller.error(new client.ApiError("timeout", `${activePhase} deadline`, undefined, activePhase));
    },
  }), { status: 200, headers: { "content-type": "text/event-stream" } });
};

const tr = (key) => key;
const turnMessage = (threadId) => client.getChat().threads.find((thread) => thread.id === threadId)?.msgs
  .filter((message) => message.role === "assistant").at(-1);
const waitForSettled = async (threadId) => {
  for (let attempt = 0; attempt < 100; attempt++) {
    const message = turnMessage(threadId);
    if (message?.state === "failed" && message.cancelIntent?.state === "confirmed") return message;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  return turnMessage(threadId);
};

for (const phase of ["tool", "turn"]) {
  const threadId = client.newThread();
  const { turnId } = client.beginTurn({ threadId, text: `验证 ${phase} 超时存档` });
  client.__abortTurnForTimeout(threadId, turnId, new AbortController(), `${phase} deadline`, phase);
  const message = await waitForSettled(threadId);
  ok(
    message?.state === "failed"
      && message.cancelIntent?.state === "confirmed"
      && message.error === `gr-err:timeout:${phase}`,
    `${phase} 超时通过生产持久化入口写入最终消息`,
  );
}

const persisted = {};
for (const phase of ["connect", "first-byte", "body"]) {
  activePhase = phase;
  requestPaths = [];
  const threadId = client.newThread();
  await client.ask({ threadId, question: `验证 ${phase} 超时`, t: tr, lang: "zh" });
  const message = await waitForSettled(threadId);
  persisted[phase] = { threadId, turnId: message?.turnId };
  if (message?.error !== `gr-err:timeout:${phase}`) console.error(`  ${phase} ask snapshot`, { message, requestPaths });
  ok(
    message?.state === "failed"
      && message.cancelIntent?.state === "confirmed"
      && message.error === `gr-err:timeout:${phase}`,
    `真实 ask 路径把 ${phase} 超时原样持久化到最终消息`,
  );
}

activePhase = "first-byte";
const retryTarget = persisted.body;
const retried = retryTarget?.turnId
  ? await client.retryTurn(retryTarget.threadId, retryTarget.turnId, tr, "zh")
  : true;
const retryMessage = retryTarget ? await waitForSettled(retryTarget.threadId) : undefined;
if (retryMessage?.error !== "gr-err:timeout:first-byte") console.error("  retry snapshot", { retried, retryMessage });
ok(
  retried === false
    && retryMessage?.turnId === retryTarget?.turnId
    && retryMessage?.error === "gr-err:timeout:first-byte"
    && retryMessage.cancelIntent?.state === "confirmed",
  "真实 retryTurn 路径复用原 turn，并保留本次首字节超时原因",
);

/* readImage 的 60 秒边界是真实工具超时。fetchWithRetry 会先把 TimeoutError
   收成无 phase ApiError，这里直接走生产 readImage，防止 tool 标记再次变成不可达。 */
globalThis.fetch = async (input) => {
  const path = new URL(String(input)).pathname;
  if (path === "/api/vision") throw new DOMException("vision deadline", "TimeoutError");
  throw new Error(`unexpected readImage request: ${path}`);
};
let visionTimeout = null;
try {
  await client.readImage("data:image/png;base64,AA==", "读图超时回归");
} catch (error) {
  visionTimeout = { kind: error.kind, phase: error.timeoutPhase, tag: client.errTag(error) };
}
ok(
  visionTimeout?.kind === "timeout"
    && visionTimeout.phase === "tool"
    && visionTimeout.tag === "gr-err:timeout:tool",
  "真实 readImage 路径把无 phase 传输超时收成 tool，不丢稳定标签",
);

const waitUntil = async (predicate, attempts = 120) => {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const value = predicate();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  return predicate();
};

/* 同一 key 取消后立即重试，旧 job 仍可能不理 AbortSignal 并迟到返回。
   下面保留旧 ctl，主动呼叫每个可写入口，验证它们全部按捕获的 run.id 拒绝。 */
globalThis.fetch = async (input) => {
  const path = new URL(String(input)).pathname;
  if (path === "/api/operations/cancel") {
    return Response.json({ ok: true, state: "canceled", billing_state: "released", billing_pending: false });
  }
  if (path === "/api/credits") return Response.json({ balance: 10 });
  throw new Error(`unexpected run CAS request: ${path}`);
};
const casCtls = [];
const casGates = [];
let abortCleanupCount = 0;
const casSpec = {
  key: "timeout-check:run-cas",
  kind: "parse",
  title: "新一轮标题",
  steps: ["第一步", "第二步"],
  onAbort: () => { abortCleanupCount += 1; },
  job: (ctl) => new Promise((resolve) => {
    casCtls.push(ctl);
    casGates.push(resolve);
  }),
};
const oldRun = client.startRun(casSpec);
await waitUntil(() => casCtls.length === 1);
client.cancelRun(casSpec.key);
const newRun = client.retryRun(casSpec.key);
await waitUntil(() => casCtls.length === 2);
let staleCommitRejected = false;
try {
  casCtls[0].commit(() => { throw new Error("stale commit executed"); });
} catch {
  staleCommitRejected = true;
}
casCtls[0].step(1);
casCtls[0].retitle("迟到旧标题");
casCtls[0].append("迟到旧正文");
casCtls[0].link({ kind: "screen", id: "/late", label: "迟到旧入口" });
casGates[0]("迟到旧结果");
await new Promise((resolve) => setTimeout(resolve, 20));
const casCurrent = client.getRun(casSpec.key);
const casMessage = client.getChat().threads.find((thread) => thread.id === newRun?.threadId)?.msgs
  .find((message) => message.id === newRun?.msgId);
ok(
  oldRun.id !== newRun?.id
    && staleCommitRejected
    && abortCleanupCount === 1
    && casCurrent?.id === newRun?.id
    && casCurrent.phase === "running"
    && casCurrent.title === casSpec.title
    && casCurrent.steps[0]?.state === "active"
    && !casMessage?.text.includes("迟到")
    && !casMessage?.links?.some((link) => link.id === "/late"),
  "旧 attempt 的 step/retitle/append/link/commit 和最终返回都不能改写新 run.id",
);
casGates[1]("新结果");
await waitUntil(() => client.getRun(casSpec.key)?.phase === "done");
ok(client.getRun(casSpec.key)?.phase === "done", "新 attempt 仍能独立完成");

/* 挂在 Agent 回复里的 run 有独立控制器，但必须继承父 turn 的停止。父信号一断，
   onAbort 先同步收尾，旧 ctl 的提交闸门随即关闭，迟到 Promise 也不能复活。 */
const parentRunController = new AbortController();
let parentRunCtl;
let releaseParentRun;
let parentRunCleanup = 0;
let parentRunWrites = 0;
const parentRun = client.startRun({
  key: "timeout-check:parent-signal",
  kind: "parse",
  title: "父轮次委托",
  steps: ["等待父轮次"],
  parentSignal: parentRunController.signal,
  onAbort: () => { parentRunCleanup += 1; },
  job: (ctl) => new Promise((resolve) => {
    parentRunCtl = ctl;
    releaseParentRun = resolve;
  }),
});
await waitUntil(() => parentRunCtl);
const stoppedParentCtl = parentRunCtl;
parentRunController.abort(new DOMException("父轮次停止", "AbortError"));
await waitUntil(() => client.getRun(parentRun.key)?.phase === "canceled");
let parentCommitRejected = false;
try {
  parentRunCtl.commit(() => { parentRunWrites += 1; });
} catch {
  parentCommitRejected = true;
}
releaseParentRun?.("迟到父任务结果");
await new Promise((resolve) => setTimeout(resolve, 20));
ok(
  parentRunCleanup === 1
    && parentCommitRejected
    && parentRunWrites === 0
    && client.getRun(parentRun.key)?.phase === "canceled",
  "父 turn 停止会中断独立 run 控制器并封死迟到提交",
);
const independentRetry = client.retryRun(parentRun.key);
await waitUntil(() => parentRunCtl && parentRunCtl !== stoppedParentCtl);
ok(
  independentRetry?.id !== parentRun.id
    && client.getRun(parentRun.key)?.id === independentRetry?.id
    && client.getRun(parentRun.key)?.phase === "running",
  "用户重试会脱离已终止的旧父 signal，界面独立 run 不受影响",
);
releaseParentRun?.("独立重试完成");
await waitUntil(() => client.getRun(parentRun.key)?.phase === "done");

/* 真实 parse 竞态：旧 fetch 故意忽略 abort，等新 attempt 已把 generating 置回 true
   才交付抽取结果。旧 catch 若直接落盘，这一条会把新运行误写成 false。 */
const parseFixture = client.jdSpec({
  jd: "这是一份足够长的招聘信息，包含工作职责、任职要求、团队情况与岗位背景，用于验证取消后的新旧解析竞态。",
  company: "",
  role: "",
}, tr);
const parseOpp = client.getWorkspace().opportunities.find((item) => item.id === parseFixture.oppId);
let parseGenCalls = 0;
let releaseOldParse = null;
globalThis.fetch = async (input, init = {}) => {
  const path = new URL(String(input)).pathname;
  if (path === "/api/operations/cancel") {
    return Response.json({ ok: true, state: "canceled", billing_state: "released", billing_pending: false });
  }
  if (path === "/api/credits") return Response.json({ balance: 10 });
  if (path !== "/api/gen") throw new Error(`unexpected parse race request: ${path}`);
  parseGenCalls += 1;
  if (parseGenCalls === 1) {
    return await new Promise((resolve) => {
      releaseOldParse = () => resolve(Response.json({
        company: "迟到公司",
        role: "迟到岗位",
        location: "",
        remote: "",
        comp: "",
        team: "",
        tags: [],
        requirements: [],
      }));
    });
  }
  return await new Promise((_, reject) => {
    const abort = () => reject(init.signal?.reason ?? new DOMException("aborted", "AbortError"));
    if (init.signal?.aborted) abort();
    else init.signal?.addEventListener("abort", abort, { once: true });
  });
};
const parseOp = (id) => ({ operationId: id, userOperationId: id });
const firstParse = client.startParse(parseOpp, tr, undefined, undefined, parseOp("parse-race-old"));
await waitUntil(() => parseGenCalls === 1);
client.cancelRun(client.parseKey(parseFixture.oppId));
const latestOpp = client.getWorkspace().opportunities.find((item) => item.id === parseFixture.oppId);
const secondParse = client.startParse(latestOpp, tr, undefined, undefined, parseOp("parse-race-new"));
await waitUntil(() => parseGenCalls === 2);
releaseOldParse?.();
await new Promise((resolve) => setTimeout(resolve, 30));
const parseAfterLateOld = client.getWorkspace().opportunities.find((item) => item.id === parseFixture.oppId);
ok(
  firstParse?.id !== secondParse?.id
    && client.getRun(client.parseKey(parseFixture.oppId))?.id === secondParse?.id
    && client.getRun(client.parseKey(parseFixture.oppId))?.phase === "running"
    && parseAfterLateOld?.generating === true,
  "真实 parse 旧请求迟到拒绝不会覆盖新 attempt 的 generating",
);
client.cancelRun(client.parseKey(parseFixture.oppId));
await waitUntil(() => client.getRun(client.parseKey(parseFixture.oppId))?.phase === "canceled");

/* 真实 startParse 不再依赖 agent-tools 额外补一条 cancelRun 监听：父 signal 会由
   runs 转发进 generate 的真实 signal，并在同一同步取消内清掉 generating。 */
let parentParseStarted = false;
globalThis.fetch = async (input, init = {}) => {
  const path = new URL(String(input)).pathname;
  if (path === "/api/operations/cancel") {
    return Response.json({ ok: true, state: "canceled", billing_state: "released", billing_pending: false });
  }
  if (path === "/api/credits") return Response.json({ balance: 10 });
  if (path !== "/api/gen") throw new Error(`unexpected parent parse request: ${path}`);
  parentParseStarted = true;
  return await new Promise((_, reject) => {
    const abort = () => reject(init.signal?.reason ?? new DOMException("aborted", "AbortError"));
    if (init.signal?.aborted) abort();
    else init.signal?.addEventListener("abort", abort, { once: true });
  });
};
const parentParseFixture = client.jdSpec({
  jd: "这是一份用于父轮次停止回归的完整招聘信息，包含岗位职责、任职要求、团队背景与工作目标。",
  company: "父信号公司",
  role: "父信号岗位",
}, tr);
const parentParseOpp = client.getWorkspace().opportunities.find((item) => item.id === parentParseFixture.oppId);
const parentParseController = new AbortController();
const parentParseRun = client.startParse(
  parentParseOpp,
  tr,
  undefined,
  undefined,
  parseOp("parse-parent-stop"),
  parentParseController.signal,
);
await waitUntil(() => parentParseStarted);
parentParseController.abort(new DOMException("父轮次停止", "AbortError"));
await waitUntil(() => client.getRun(parentParseRun.key)?.phase === "canceled");
ok(
  client.getRun(parentParseRun.key)?.phase === "canceled"
    && client.getWorkspace().opportunities.find((item) => item.id === parentParseFixture.oppId)?.generating === false,
  "真实 startParse 继承父 turn 停止并清掉持久运行投影",
);

/* 真实 JobSpec 经 generate -> genJson -> runs 终态。只把生产中 60/90 秒定时器
   缩短，不向业务函数注入假异常；因此首字节/正文来自真正的读流路径。 */
const nativeSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms = 0, ...args) => nativeSetTimeout(
  fn,
  ms === 900_000 ? 250 : ms === 180_000 ? 60 : ms === 90_000 ? 35 : ms === 60_000 ? 12 : ms,
  ...args
);
let jobTransportPhase = "connect";
globalThis.fetch = async (input, init = {}) => {
  const path = new URL(String(input)).pathname;
  if (path === "/api/operations/cancel") {
    return Response.json({ ok: true, state: "canceled", billing_state: "released", billing_pending: false });
  }
  if (path === "/api/credits") return Response.json({ balance: 10 });
  if (path !== "/api/gen") throw new Error(`unexpected JobSpec request: ${path}`);
  if (jobTransportPhase === "connect") {
    return await new Promise((_, reject) => {
      const abort = () => reject(init.signal?.reason ?? new DOMException("aborted", "AbortError"));
      if (init.signal?.aborted) abort();
      else init.signal?.addEventListener("abort", abort, { once: true });
    });
  }
  return new Response(new ReadableStream({
    start(controller) {
      if (jobTransportPhase === "body") controller.enqueue(enc.encode('{"company":"部分'));
    },
  }), { status: 200, headers: { "content-type": "application/json" } });
};
const launchJobSpec = (spec, oppId, suffix) => client.startRun({
  key: `job-timeout:${suffix}:${oppId}`,
  kind: "parse",
  title: spec.title,
  oppId,
  steps: spec.steps,
  parentSignal: spec.parentSignal,
  onAbort: spec.onAbort,
  job: async (rctl) => {
    let streamed = "";
    const result = await spec.job({
      signal: rctl.signal,
      operation: { operationId: rctl.operationId, userOperationId: rctl.operationId },
      step: rctl.step,
      append: (text) => { streamed += text; rctl.append(text); },
      set: (patch) => rctl.retitle([spec.title, patch.target, patch.targetSub].filter(Boolean).join(" — ")),
      commit: rctl.commit,
    });
    return result?.result || streamed || undefined;
  },
});
try {
  let parentJobStarted = false;
  globalThis.fetch = async (input, init = {}) => {
    const path = new URL(String(input)).pathname;
    if (path === "/api/operations/cancel") {
      return Response.json({ ok: true, state: "canceled", billing_state: "released", billing_pending: false });
    }
    if (path === "/api/credits") return Response.json({ balance: 10 });
    if (path !== "/api/gen") throw new Error(`unexpected parent JobSpec request: ${path}`);
    parentJobStarted = true;
    return await new Promise((_, reject) => {
      const abort = () => reject(init.signal?.reason ?? new DOMException("aborted", "AbortError"));
      if (init.signal?.aborted) abort();
      else init.signal?.addEventListener("abort", abort, { once: true });
    });
  };
  const parentJobController = new AbortController();
  const parentJobFixture = client.jdSpec({
    jd: "这是一份用于 JobSpec 父轮次停止回归的完整招聘信息，包含职责、要求、背景、团队与岗位目标。",
    company: "委托公司",
    role: "委托岗位",
  }, tr, parentJobController.signal);
  const parentJobRun = launchJobSpec(parentJobFixture.spec, parentJobFixture.oppId, "parent-stop");
  await waitUntil(() => parentJobStarted);
  parentJobController.abort(new DOMException("父轮次停止", "AbortError"));
  await waitUntil(() => client.getRun(parentJobRun.key)?.phase === "canceled");
  ok(
    client.getRun(parentJobRun.key)?.phase === "canceled"
      && client.getWorkspace().opportunities.find((item) => item.id === parentJobFixture.oppId)?.generating === false,
    "真实 JD JobSpec 继承父 turn 停止并清掉持久运行投影",
  );

  globalThis.fetch = async (input, init = {}) => {
    const path = new URL(String(input)).pathname;
    if (path === "/api/operations/cancel") {
      return Response.json({ ok: true, state: "canceled", billing_state: "released", billing_pending: false });
    }
    if (path === "/api/credits") return Response.json({ balance: 10 });
    if (path !== "/api/gen") throw new Error(`unexpected JobSpec request: ${path}`);
    if (jobTransportPhase === "connect") {
      return await new Promise((_, reject) => {
        const abort = () => reject(init.signal?.reason ?? new DOMException("aborted", "AbortError"));
        if (init.signal?.aborted) abort();
        else init.signal?.addEventListener("abort", abort, { once: true });
      });
    }
    return new Response(new ReadableStream({
      start(controller) {
        if (jobTransportPhase === "body") controller.enqueue(enc.encode('{"company":"部分'));
      },
    }), { status: 200, headers: { "content-type": "application/json" } });
  };
  for (const phase of ["connect", "first-byte", "body"]) {
    jobTransportPhase = phase;
    const fixture = client.jdSpec({
      jd: `这是 ${phase} 超时的足够长招聘信息，包含职责、要求、背景、团队与岗位目标，长度足以进入真实生成路径。`,
      company: "",
      role: "",
    }, tr);
    const run = launchJobSpec(fixture.spec, fixture.oppId, phase);
    await waitUntil(() => client.getRun(run.key)?.phase === "failed", 200);
    const message = await waitForSettled(run.threadId);
    const opportunity = client.getWorkspace().opportunities.find((item) => item.id === fixture.oppId);
    ok(
      client.getRun(run.key)?.phase === "failed"
        && message?.error === `gr-err:timeout:${phase}`
        && opportunity?.generating === false,
      `真实 JobSpec 把 ${phase} 传输超时原样穿过 runs 并清理运行投影`,
    );
  }
} finally {
  globalThis.setTimeout = nativeSetTimeout;
}

rmSync(temp, { recursive: true, force: true });
if (failures.length) {
  console.error(`\n超时归因回归失败：${failures.length} 条。`);
  process.exit(1);
}
console.log("\n超时归因回归通过：连接、首字节、正文、工具与整轮原因不会在刷新后混成用户取消。");
