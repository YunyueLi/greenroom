#!/usr/bin/env node
/* 真实客户端模块的付费操作契约：不是手工拼 Worker headers 的假覆盖。 */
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
globalThis.document = { addEventListener() {}, removeEventListener() {}, createElement: () => ({}) };
globalThis.addEventListener = () => {};

const payload = Buffer.from(JSON.stringify({
  sub: "11111111-2222-3333-4444-555555555555",
  exp: Math.floor(Date.now() / 1000) + 3600,
})).toString("base64url");
storage.set("gr_session", JSON.stringify({
  access_token: `x.${payload}.x`,
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  user: { id: "11111111-2222-3333-4444-555555555555", email: "client@test.invalid" },
}));

const temp = mkdtempSync(join(tmpdir(), "gr-paid-client-"));
const bundle = join(temp, "client.mjs");
await esbuild.build({
  stdin: {
    resolveDir: join(ROOT, "app-v2", "src"),
    sourcefile: "paid-client-check.ts",
    loader: "ts",
    contents: [
      'export { answerStream, mockStream, runSetup, beginHostedUserOperation, completeHostedUserOperation, childHostedOperation, createHostedOperation } from "./lib/api";',
      'export { operationStatuses, genJson } from "./lib/gen";',
      'export { scoreHits } from "./lib/job-match";',
      'export { readImage } from "./lib/vision";',
      'export { recognizeResumeBatch } from "./lib/resume-vision";',
    ].join("\n"),
  },
  bundle: true,
  format: "esm",
  platform: "browser",
  outfile: bundle,
  loader: { ".css": "empty", ".json": "json" },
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
const API = "https://greenroom-api.ungetsu.net";
const DONE = "\n\u001eGR_OPERATION_DONE\n";
const requests = [];
let mockAttempts = 0;
let incompleteAnswer = false;
let statusRequests = 0;
let pendingCompletionAttempts = 0;
globalThis.fetch = async (input, init = {}) => {
  const url = String(input);
  if (!url.startsWith(API)) throw new Error(`unexpected network call: ${url}`);
  const path = new URL(url).pathname;
  if (path === "/api/credits") return Response.json({ balance: 100 });
  if (path === "/api/operations/cancel") {
    return Response.json({ ok: true, state: "canceled", billing_state: "released", billing_pending: false });
  }
  requests.push({ path, headers: new Headers(init.headers), body: String(init.body || "") });
  if (path === "/api/operations/begin") return Response.json({ ok: true, state: "running" });
  if (path === "/api/operations/complete") {
    const body = JSON.parse(String(init.body || "{}"));
    if (body.user_operation_id === "slow-complete-operation") {
      pendingCompletionAttempts++;
      if (pendingCompletionAttempts === 1) throw new TypeError("response lost after send");
      if (pendingCompletionAttempts === 2) {
        return Response.json(
          { ok: true, state: "running", billing_state: "reserved", billing_pending: true },
          { status: 202, headers: { "Retry-After": "0" } },
        );
      }
      if (pendingCompletionAttempts === 3) {
        return Response.json({ error: "operation-running" }, { status: 409, headers: { "Retry-After": "0" } });
      }
    }
    return Response.json({ ok: true, state: "completed", billing_state: "settled", billing_pending: false });
  }
  if (path === "/api/operations/status") {
    statusRequests++;
    const body = JSON.parse(String(init.body || "{}"));
    return Response.json({ operations: body.operation_ids.map((operation_id) => ({ operation_id, state: "completed" })) });
  }
  if (path === "/api/answer") {
    return new Response(incompleteAnswer ? "partial" : `answer${DONE}`);
  }
  if (path === "/api/mock") {
    mockAttempts++;
    if (mockAttempts === 1) return Response.json({ error: "overloaded" }, { status: 503 });
    return new Response(`question${DONE}`);
  }
  if (path === "/api/setup") {
    return new Response(`##STEP preparing\n##OK ${JSON.stringify({ ok: true, name: "A · B", slug: "a-b", files: {} })}\n${DONE}`);
  }
  if (path === "/api/vision") return Response.json({ text: "image text", model: "vision-test" });
  if (path === "/api/resume-vision") return Response.json({ text: "resume text" });
  throw new Error(`unhandled client route: ${path}`);
};

const failures = [];
const ok = (condition, label) => {
  console.log(`  ${condition ? "✓" : "✗"} ${label}`);
  if (!condition) failures.push(label);
};
const collect = async (stream) => {
  let out = "";
  for await (const chunk of stream) out += chunk;
  return out;
};
const validHeaders = (entry) => {
  if (entry.path.startsWith("/api/operations/")) return true;
  const operation = entry.headers.get("X-Greenroom-Operation-Id") || "";
  const parent = entry.headers.get("X-Greenroom-User-Operation-Id") || "";
  return /^[A-Za-z0-9][A-Za-z0-9:._-]+$/.test(operation) && !!parent;
};

ok(await collect(client.answerStream({ question: "hello" })) === "answer", "answer 客户端要求并剥离完整结束标记");
const retryParent = { operationId: "retry-parent", userOperationId: "retry-parent" };
await client.beginHostedUserOperation(retryParent, "agent", undefined, undefined, true);
const retryBegin = requests.find((entry) => entry.path === "/api/operations/begin" && entry.body.includes("retry-parent"));
ok(
  retryBegin && JSON.parse(retryBegin.body).retry === true
    && JSON.parse(retryBegin.body).user_operation_id === retryParent.userOperationId,
  "补额后的显式重试复用原父操作身份并发送 retry 标记",
);
const liveParent = client.createHostedOperation("live-client-check");
const liveAnswer = client.childHostedOperation(liveParent, "answer");
await client.beginHostedUserOperation(liveParent, "live");
ok(await collect(client.answerStream({ question: "live answer" }, undefined, liveAnswer)) === "answer", "实时回答先 claim 独立父操作再使用唯一子操作");
ok(await collect(client.mockStream({ stage: "interview" })) === "question", "mock 自动重试后交付完整结果");
const mockRequests = requests.filter((entry) => entry.path === "/api/mock");
ok(mockRequests.length === 2 &&
  mockRequests[0].headers.get("X-Greenroom-Operation-Id") === mockRequests[1].headers.get("X-Greenroom-Operation-Id"),
"mock HTTP 重试复用同一个稳定操作号");
ok((await client.runSetup({ company: "A", role: "B", jd: "long enough" }, () => {})).slug === "a-b", "setup 走同一完整流协议");
ok((await client.readImage("data:image/png;base64,YQ==", "read")).text === "image text", "vision 使用统一操作头");
const resumeFlowStart = requests.length;
const resumeParent = client.createHostedOperation("resume-vision-client-check");
await client.beginHostedUserOperation(resumeParent, "resume_vision", 2);
ok(await client.recognizeResumeBatch(
  [{ page: 1, image: "data:image/jpeg;base64,YQ==" }],
  `${resumeParent.operationId}:batch:1`,
  resumeParent.userOperationId,
) === "resume text", "resume-vision 使用显式子操作与父操作");
ok(await client.recognizeResumeBatch(
  [{ page: 5, image: "data:image/jpeg;base64,YQ==" }],
  `${resumeParent.operationId}:batch:2`,
  resumeParent.userOperationId,
) === "resume text", "超过四页的第二批继续复用父操作");
await client.completeHostedUserOperation(resumeParent);
const parentFlow = requests.slice(resumeFlowStart).filter((entry) =>
  entry.path === "/api/operations/begin" || entry.path === "/api/resume-vision" || entry.path === "/api/operations/complete"
).map((entry) => entry.path);
ok(parentFlow.join("→") === [
  "/api/operations/begin",
  "/api/resume-vision",
  "/api/resume-vision",
  "/api/operations/complete",
].join("→"), "复合客户端严格按 begin→子批次→complete 收口");
ok(requests.every(validHeaders), "所有真实收费客户端请求都发送 operation 与 user-operation 身份");
ok(requests.filter((entry) => !entry.path.startsWith("/api/operations/"))
  .every((entry) => entry.headers.get("X-Greenroom-Lifecycle-Version") === "2"),
"所有收费子请求声明父生命周期协议版本");

const manyOperationIds = Array.from({ length: 73 }, (_, index) => `status-page:${index + 1}`);
const statusResults = await client.operationStatuses([...manyOperationIds, manyOperationIds[0]]);
ok(
  statusResults.length === manyOperationIds.length && statusRequests === 2,
  "刷新对账去重并分页读取全部操作，不会永久漏掉第 21 条以后状态",
);
await client.completeHostedUserOperation(
  { operationId: "slow-complete-operation", userOperationId: "slow-complete-operation" },
  new AbortController().signal,
);
ok(
  pendingCompletionAttempts === 4,
  "complete 经过网络未送达、202/billing_pending 与短暂 409 后仍用同一父身份到达终态",
);

const answerIds = requests.filter((entry) => entry.path === "/api/answer")
  .map((entry) => entry.headers.get("X-Greenroom-Operation-Id"));
incompleteAnswer = true;
let incompleteKind = "";
try { await collect(client.answerStream({ question: "truncated" })); } catch (error) { incompleteKind = error?.kind || ""; }
ok(incompleteKind === "bad-reply", "clean EOF 没有完成证据时不会标成 ready");
incompleteAnswer = false;
await collect(client.answerStream({ question: "new action" }));
const allAnswerIds = requests.filter((entry) => entry.path === "/api/answer")
  .map((entry) => entry.headers.get("X-Greenroom-Operation-Id"));
ok(new Set([...answerIds, ...allAnswerIds]).size === allAnswerIds.length, "新的用户操作生成新的操作号");

// Production reproduction: Discover's scoreHits passes a signal without a parent
// operation. Stopping transport must also finish the standalone paid operation.
for (const mode of ["connect", "header-gap", "first-byte", "body", "timeout", "owned", "score", "cancel-pending"]) {
  const abort = new AbortController();
  const generated = [];
  const cancellations = [];
  let started;
  const ready = new Promise((resolve) => { started = resolve; });
  globalThis.fetch = async (input, init = {}) => {
    const path = new URL(String(input)).pathname;
    if (path === "/api/credits") return Response.json({ balance: 100 });
    if (path === "/api/operations/cancel") {
      cancellations.push(JSON.parse(init.body));
      if (mode === "cancel-pending") return Response.json({ ok: true, state: "running", billing_state: "reserved", billing_pending: true }, { status: 202 });
      return Response.json({ ok: true, state: "canceled", billing_state: "released", billing_pending: false });
    }
    if (path !== "/api/gen") throw new Error(`unexpected scoring route: ${path}`);
    generated.push(new Headers(init.headers).get("X-Greenroom-Operation-Id"));
    started();
    if (mode === "header-gap") abort.abort(new DOMException("user stop after headers", "AbortError"));
    if (mode === "connect") return await new Promise((_, reject) => {
      init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true });
    });
    return new Response(new ReadableStream({
      start(controller) {
        if (mode === "body") controller.enqueue(new TextEncoder().encode('{"items":['));
      },
    }));
  };
  const pending = (mode === "score"
    ? client.scoreHits("虚构候选人", [{ id: "score-cancel-fixture", title: "产品经理", company: "虚构公司", url: "https://example.test/jobs/1" }], undefined, abort.signal)
    : client.genJson("job.score", { brief: "虚构评分输入" }, {
      signal: abort.signal,
      ...(mode === "timeout" ? { timeoutMs: 30 } : {}),
      ...(mode === "owned" ? { userOperationId: "parent-score-cancellation" } : {}),
    })).then(() => "success", (error) => error?.kind || error?.name);
  await ready;
  // Let the real post/readAlive microtasks install their stream listeners.
  await new Promise(setImmediate);
  if (mode !== "timeout") abort.abort(new DOMException("user stop", "AbortError"));
  const kind = await pending;
  ok(kind === (mode === "cancel-pending" ? "operation-running" : mode === "timeout" ? "timeout" : "aborted"), `${mode}: 评分停止保留正确失败原因`);
  ok(generated.length === 1, `${mode}: 停止后不重试或启动下一批`);
  ok(cancellations.length === (mode === "owned" ? 0 : 1), `${mode}: 独立评分只取消一次，显式父工作流继续拥有取消`);
  if (cancellations.length) ok(
    cancellations[0].operation_id === generated[0]
      && cancellations[0].user_operation_id === generated[0]
      && cancellations[0].reason === (mode === "timeout" ? "timeout" : "user"),
    `${mode}: 远端取消命中原评分身份与原因`,
  );
}

let preflightCalls = 0;
globalThis.fetch = async () => { preflightCalls++; throw new Error("pre-aborted request must not be sent"); };
const stopped = new AbortController();
stopped.abort();
const stoppedKind = await client.genJson("job.score", { brief: "虚构输入" }, { signal: stopped.signal })
  .then(() => "success", (error) => error?.kind);
ok(stoppedKind === "aborted" && preflightCalls === 0, "已停止的搜索不再启动评分或创建取消记录");

rmSync(temp, { recursive: true, force: true });
if (failures.length) {
  console.error(`\n付费客户端契约失败：${failures.length} 条。`);
  process.exit(1);
}
console.log("\n付费客户端契约通过：稳定身份、重试复用、完整结束证据与所有真实调用模块均已覆盖。");
