#!/usr/bin/env node
/* Load the production client twice to model a full page restart. Network fixtures contain
   synthetic data only; operation identity is checked against the exact original body. */
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const require_ = createRequire(join(ROOT, "app-v2/package.json"));
const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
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
const userId = "11111111-2222-3333-4444-555555555555";
const expires = Math.floor(Date.now() / 1000) + 3600;
// The fixture represents an authenticated account, not an unclaimed legacy cache.
storage.set("gr_owner", JSON.stringify({ uid: userId, hydrated: true }));
const payload = Buffer.from(JSON.stringify({ sub: userId, exp: expires })).toString("base64url");
storage.set("gr_session", JSON.stringify({
  access_token: `x.${payload}.x`, expires_at: expires, user_id: userId,
  user: { id: userId, email: "recovery@fixture.invalid" },
}));
const buildOptions = {
  stdin: {
    resolveDir: join(ROOT, "app-v2/src"), loader: "ts",
    contents: 'export * from "./data/chat"; export { ask, retryTurn, reconcileRemoteTurn } from "./lib/agent"; export { getWorkspace, newOpportunity } from "./data/store"; export { merge } from "./lib/sync"; export { bindJobStarter } from "./lib/job-starter"; export { startRun } from "./lib/runs"; export { pickFile } from "./lib/attach";',
  },
  bundle: true, format: "esm", platform: "browser", write: false,
  loader: { ".css": "empty", ".json": "json", ".png": "dataurl" },
  plugins: [{ name: "vite-url", setup(build) {
    build.onResolve({ filter: /\?url$/ }, (args) => ({ path: args.path, namespace: "url" }));
    build.onLoad({ filter: /.*/, namespace: "url" }, () => ({ contents: 'export default "worker.js";', loader: "js" }));
  } }],
  define: {
    "import.meta.env.DEV": "false", "import.meta.env.PROD": "true",
    "import.meta.env.MODE": '"production"', "import.meta.env.VITE_SUPABASE_URL": '""',
    "import.meta.env.VITE_SUPABASE_ANON_KEY": '""', "import.meta.env.VITE_GOOGLE_CLIENT_ID": '""',
    "process.env.NODE_ENV": '"production"',
  },
};
const built = await require_("esbuild").build(buildOptions);
let instance = 0;
const load = () => import("data:text/javascript;base64," + Buffer.from(
  built.outputFiles[0].text + `\n// fresh page ${++instance}`,
).toString("base64"));
const failures = [];
const ok = (condition, label) => {
  console.log(`  ${condition ? "✓" : "✗"} ${label}`);
  if (!condition) failures.push(label);
};
const t = (key) => key;
const message = (client, threadId) => client.getChat().threads.find((item) => item.id === threadId)
  .msgs.find((item) => item.role === "assistant");
const stream = (text, calls = []) => new Response([
  `data: ${JSON.stringify({ delta: text })}`, `data: ${JSON.stringify({ calls })}`, "data: [DONE]", "",
].join("\n\n"), { headers: { "Content-Type": "text/event-stream" } });

for (const cold of [false, true]) {
  const first = await load();
  const requests = [];
  const exactRequests = new Map();
  let paid = false;
  let parentStatus = { state: "failed", billing_state: "released", billing_pending: false };
  let begins = 0;
  globalThis.fetch = async (input, init = {}) => {
    const path = new URL(String(input)).pathname;
    const body = init.body ? JSON.parse(init.body) : {};
    if (path === "/api/operations/begin") {
      begins += 1;
      return Response.json({ state: "running" });
    }
    if (path === "/api/operations/complete") return Response.json({ state: "completed", billing_pending: false });
    if (path === "/api/credits") return Response.json({ balance: 10 });
    if (path === "/api/operations/status") return Response.json({ operations: body.operation_ids.map((id) => ({
      operation_id: id, endpoint: id.includes(":agent:") ? "agent" : "parent", parent_kind: "agent",
      ...parentStatus,
    })) });
    if (path === "/api/agent") {
      const id = new Headers(init.headers).get("X-Greenroom-Operation-Id");
      requests.push({ id, body: init.body });
      const prior = exactRequests.get(id);
      if (prior && prior !== init.body) return Response.json({ error: "operation-conflict" }, { status: 409 });
      exactRequests.set(id, init.body);
      return paid ? stream("资料已读完。") : Response.json({ error: "credits" }, { status: 402 });
    }
    throw new Error(`unexpected request ${path}`);
  };
  const threadId = first.newThread();
  await first.ask({ threadId, question: "概括这份资料", attachments: [{ name: "notes.txt", text: "合成回归资料" }], t, lang: "zh" });
  const before = message(first, threadId);
  paid = true;
  const next = cold ? await load() : first;
  if (cold) {
    for (const state of ["running", "failed"]) {
      parentStatus = { state, billing_state: "reserved", billing_pending: state === "failed" };
      const beforeBegins = begins;
      const beforeModels = requests.length;
      const blocked = await next.retryTurn(threadId, before.turnId, t, "zh");
      ok(!blocked && begins === beforeBegins && requests.length === beforeModels && message(next, threadId).state === "failed",
        `${state === "running" ? "原计算仍在运行" : "原账务仍待确认"}时刷新重试不创建第二次收费计算`);
    }
    parentStatus = { state: "failed", billing_state: "released", billing_pending: false };
  }
  const retried = await next.retryTurn(threadId, before.turnId, t, "zh");
  const after = message(next, threadId);
  ok(retried && after.state === "completed", `${cold ? "刷新" : "同页"}补额重试可完成，不遭原请求 hash 冲突`);
  ok(after.turnId === before.turnId && after.id === before.id, "恢复沿用原可见轮次与消息");
  ok(cold ? requests[0].id !== requests[1].id : requests[0].id === requests[1].id && requests[0].body === requests[1].body,
    cold ? "缺失精确 checkpoint 的新计算使用新身份" : "精确 checkpoint 仍复用原计算身份与字节");
}

const client = await load();
for (const kind of ["jd", "job", "resume_vision"]) {
  const threadId = client.newThread();
  const turn = client.beginTurn({ threadId, text: "尚未交付的成品" });
  const parent = `run:${turn.turnId}`;
  client.recordTurnParentOperation(threadId, turn.turnId, parent, kind);
  client.recordTurnOperation(threadId, turn.turnId, parent);
  client.reconcileRunningTurn(threadId, turn.turnId, "interrupted");
  globalThis.fetch = async (_input, init) => Response.json({ operations: JSON.parse(init.body).operation_ids.map((id) => ({
    operation_id: id, endpoint: "parent", parent_kind: kind, state: "completed", billing_state: "settled", billing_pending: false,
  })) });
  const thread = client.getChat().threads.find((item) => item.id === threadId);
  await client.reconcileRemoteTurn(thread, message(client, threadId), t, "zh");
  ok(message(client, threadId).state === "failed", `${kind} 计费完成不冒充本地成品已保存`);
}

for (const mode of ["nudge", "ask"]) {
  let models = 0;
  let completed = 0;
  globalThis.fetch = async (input, init = {}) => {
    const path = new URL(String(input)).pathname;
    const body = init.body ? JSON.parse(init.body) : {};
    if (path === "/api/operations/begin") return Response.json({ state: "running" });
    if (path === "/api/credits") return Response.json({ balance: 10 });
    if (path === "/api/operations/complete") {
      completed += 1;
      return Response.json({ state: "completed", billing_pending: false });
    }
    if (path === "/api/agent") {
      models += 1;
      return mode === "nudge"
        ? stream(models === 1 ? "已经修改简历好了" : "这次未修改任何资料。")
        : stream("", [{ id: "choice", name: "ask_user", args: JSON.stringify({ question: "选择分析方向", options: ["技术", "产品"] }) }]);
    }
    if (path === "/api/tool-receipts/claim") return Response.json({
      state: "claimed", attempt: 1, call_id: body.call_id, lease_expires_at: new Date(Date.now() + 15_000).toISOString(),
    });
    if (path === "/api/tool-receipts/complete") return Response.json({ state: body.state, attempt: body.attempt });
    throw new Error(`unexpected request ${path}`);
  };
  const threadId = client.newThread();
  await client.ask({ threadId, question: "给一个分析方向", t, lang: "zh" });
  ok(message(client, threadId).state === "completed" && completed === 1,
    `${mode === "nudge" ? "虚假完成核对" : "用户选择边界"}结束后明确收口唯一计费父操作`);
  ok(models === (mode === "nudge" ? 2 : 1), mode === "nudge" ? "保留必要核对模型轮" : "用户选择不额外调用模型");
}
// A read failure inside a write tool is not evidence that a write was submitted.
// Exercise the real workflow, executor, receipt client and URL reader together.
for (const mode of ["unreadable", "empty"]) {
  const reads = [];
  const prepared = [];
  const terminals = [];
  globalThis.fetch = async (input, init = {}) => {
    const path = new URL(String(input)).pathname;
    const body = init.body ? JSON.parse(init.body) : {};
    if (path === "/api/operations/begin") return Response.json({ state: "running" });
    if (path === "/api/operations/complete") return Response.json({ state: "completed", billing_pending: false });
    if (path === "/api/credits") return Response.json({ balance: 10 });
    if (path === "/api/agent") {
      if (body.agent !== "workflow_intent") throw new Error("workflow must not ask model to narrate receipts");
      const request = JSON.parse(body.messages[0].content);
      ok(!JSON.stringify(request).includes("旧失败"), "请求识别不读取历史助手失败叙述");
      const selected = request.candidates.filter(item => request.question.includes(item.url)).map(item => item.id);
      return stream(JSON.stringify({ intent: "import", selected }));
    }
    if (path === "/api/tool-receipts/claim") return Response.json({
      state: body.renew ? "running" : "claimed", attempt: 1,
      call_id: body.call_id, lease_expires_at: new Date(Date.now() + 30_000).toISOString(),
    });
    if (path === "/api/tool-receipts/prepare") {
      prepared.push(body.call_id);
      return Response.json({ state: "prepared", attempt: 1, lease_expires_at: new Date(Date.now() + 30_000).toISOString() });
    }
    if (path === "/api/job-link") {
      reads.push(new URL(String(input)).searchParams.get("url"));
      return mode === "unreadable"
        ? Response.json({ error: "page-unreadable" }, { status: 422 })
        : Response.json({ jd: "首页 登录", role: "招聘" });
    }
    if (path === "/api/tool-receipts/complete") {
      terminals.push(body);
      return Response.json({ state: body.state, attempt: body.attempt });
    }
    throw new Error(`unexpected import request ${path}`);
  };
  const threadId = client.newThread();
  const urls = ["https://app.mokahr.com/apply/fixture/123#/job/11111111-1111-4111-8111-111111111111", "https://app.mokahr.com/apply/fixture/123#/job/22222222-2222-4222-8222-222222222222"];
  const old = client.beginTurn({ threadId, text: "之前的导入请求" });
  client.appendTurnText(threadId, old.turnId, "旧失败：我不会再重试，请给岗位名。");
  client.finishTurn(threadId, old.turnId, "completed");
  await client.ask({ threadId, question: `请把这两个岗位导入机会管线，按完整链接核对已有记录，避免重复创建：\n${urls.join("\n")}`, t, lang: "zh" });
  ok(reads.join() === urls.join(), `${mode}: 多链接各执行一次读取，前一条失败不丢弃后一条`);
  ok(prepared.length === 0, `${mode}: 读取失败或正文为空时没有准备任何写入`);
  ok(terminals.length === 2 && terminals.every(item => item.result?.missed && !item.result?.uncertain),
    `${mode}: 持久结果是确定的读取失败，不伪造提交中断`);
  await client.ask({ threadId, question: `把这个岗位加进管线\n${urls[0]}`, t, lang: "zh" });
  ok(reads.length === 3 && reads[2] === urls[0] && prepared.length === 0,
    `${mode}: 用户重试同一链接会重新读取，不受虚假的不确定写入阻塞`);
}

// A page restart restores the exact selected URL, even though the user message has two.
{
  const original = await load();
  const threadId = original.newThread();
  const urls = ["https://app.mokahr.com/apply/fixture/123#/job/11111111-1111-4111-8111-111111111111", "https://app.mokahr.com/apply/fixture/123#/job/22222222-2222-4222-8222-222222222222"];
  const turn = original.beginTurn({ threadId, text: `只保存第二个：${urls.join("\n")}` });
  original.patchRunningTurn(threadId, turn.turnId, { workflowId: "job-link-import-v1", workflowUrls: [urls[1]] }, true);
  original.recordTurnOperation(threadId, turn.turnId, `${turn.turnId}:workflow-intent`);
  original.reconcileRunningTurn(threadId, turn.turnId, "interrupted");
  const restored = await load();
  const reads = [];
  globalThis.fetch = async (input, init = {}) => {
    const path = new URL(String(input)).pathname;
    const body = init.body ? JSON.parse(init.body) : {};
    if (path === "/api/operations/status") return Response.json({ operations: body.operation_ids.map(id => ({
      operation_id: id, endpoint: id === turn.turnId ? "parent" : "agent", parent_kind: "agent", state: "running",
    })) });
    if (path === "/api/operations/begin") return Response.json({ state: "running" });
    if (path === "/api/operations/complete") return Response.json({ state: "completed", billing_pending: false });
    if (path === "/api/tool-receipts/claim") return Response.json({ state: "claimed", attempt: 1,
      call_id: body.call_id, lease_expires_at: new Date(Date.now() + 30_000).toISOString() });
    if (path === "/api/job-link") {
      reads.push(new URL(String(input)).searchParams.get("url"));
      return Response.json({ jd: "", role: "" });
    }
    if (path === "/api/tool-receipts/complete") return Response.json({ state: body.state, attempt: body.attempt });
    throw new Error(`Unexpected recovery request: ${path}`);
  };
  const thread = restored.getChat().threads.find(item => item.id === threadId);
  const state = await restored.reconcileRemoteTurn(thread, message(restored, threadId), t, "zh");
  ok(state === "completed" && reads.join() === urls[1], "刷新只恢复已选链接，不重做请求识别，不导入未选链接");
  const delivered = message(restored, threadId);
  // Simulate refresh after server completion but before local finish, keeping the real receipts/text.
  for (const remote of ["completed", "failed", "canceled"]) {
    const snapshot = { ...delivered, state: "interrupted", workflowId: "job-link-import-v1" };
    globalThis.fetch = async (input, init = {}) => {
      if (new URL(String(input)).pathname !== "/api/operations/status") throw new Error("closed parent must not execute");
      return Response.json({ operations: JSON.parse(init.body).operation_ids.map(id => ({ operation_id: id,
        endpoint: id === turn.turnId ? "parent" : "agent", parent_kind: "agent", state: remote,
        billing_state: "settled", billing_pending: false })) });
    };
    const outcome = await restored.reconcileRemoteTurn(thread, snapshot, t, "zh");
    ok(outcome === (remote === "completed" ? "completed" : "terminal"), `${remote}: 父操作已收口时只恢复结果，不重新领取执行`);
  }

}

// User-clicked retry resumes the workflow phase, including a new billing parent after reload.
for (const selectedAlready of [false, true]) {
  const first = await load();
  const threadId = first.newThread();
  const url = "https://app.mokahr.com/apply/fixture/123#/job/11111111-1111-4111-8111-111111111111";
  const turn = first.beginTurn({ threadId, text: `把这个导入机会管线：${url}` });
  first.recordTurnOperation(threadId, turn.turnId, `${turn.turnId}:workflow-intent`);
  if (selectedAlready) {
    first.patchRunningTurn(threadId, turn.turnId, { workflowId: "job-link-import-v1", workflowUrls: [url] }, true);
    first.appendTurnText(threadId, turn.turnId, "**chat_receipt_check**\n旧结果，不得继续复述");
  }
  first.finishTurn(threadId, turn.turnId, "failed", { error: "gr-err:server:" });
  const next = await load();
  let intents = 0, reads = 0;
  const parents = [];
  globalThis.fetch = async (input, init = {}) => {
    const path = new URL(String(input)).pathname;
    const body = init.body ? JSON.parse(init.body) : {};
    if (path === "/api/operations/status") return Response.json({ operations: body.operation_ids.map(id => ({
      operation_id: id, endpoint: id.includes("workflow-intent") ? "agent" : "parent", parent_kind: "agent",
      state: "failed", billing_state: "released", billing_pending: false,
    })) });
    if (path === "/api/operations/begin") { parents.push(body.user_operation_id); return Response.json({ state: "running" }); }
    if (path === "/api/operations/complete") return Response.json({ state: "completed", billing_pending: false });
    if (path === "/api/credits") return Response.json({ balance: 10 });
    if (path === "/api/agent") {
      if (body.agent !== "workflow_intent") throw new Error("Retry fell back to historical chat");
      intents++;
      return stream('{"intent":"import","selected":[0]}');
    }
    if (path === "/api/tool-receipts/claim") {
      ok(body.user_operation_id === parents.at(-1), "重试执行器沿用本次计费父身份");
      return Response.json({ state: "claimed", attempt: 2, call_id: body.call_id,
        lease_expires_at: new Date(Date.now() + 30_000).toISOString() });
    }
    if (path === "/api/job-link") { reads++; return Response.json({ jd: "", role: "" }); }
    if (path === "/api/tool-receipts/complete") return Response.json({ state: body.state, attempt: body.attempt });
    throw new Error(`Unexpected retry request ${path}`);
  };
  const retried = await next.retryTurn(threadId, turn.turnId, t, "zh");
  ok(retried && reads === 1 && intents === Number(!selectedAlready),
    selectedAlready ? "已选计划点击重试直接执行，不再次识别或转回旧对话" : "识别阶段失败点击重试仍走请求识别和统一执行器");
  ok(!message(next, threadId).text.includes("旧结果"), "重试结果由当前收据重新投影，不保留旧失败断言");
}

// Actual continuation and cold recovery use the supplied document with no extension or page read.
for (const cold of [false, true, "retry", "followup"]) {
  const first = await load();
  const threadId = first.newThread();
  const url = "https://talent.quark.cn/off-campus/position-detail?lang=zh&positionId=100010200012#" + String(cold);
  const jd = "复制过来了：\n" + readFileSync(join(ROOT, "scripts/fixtures/job-reading/quark-public.txt"), "utf8").trim() + "\n是这个应该";
  const old = first.beginTurn({ threadId, text: `加下这个？${url}` });
  first.appendTurnText(threadId, old.turnId, "读取失败，未保存");
  first.finishTurn(threadId, old.turnId, "completed");
  let turn;
  if (cold) {
    turn = first.beginTurn({ threadId, text: jd });
    first.patchRunningTurn(threadId, turn.turnId, { workflowId: "job-link-import-v1", workflowUrls: [url], ...(cold === "retry" ? {} : { workflowJd: jd }) }, true);
    first.recordTurnOperation(threadId, turn.turnId, `${turn.turnId}:workflow-intent`);
    if (cold === "followup") first.finishTurn(threadId, turn.turnId, "completed");
    else if (cold === "retry") first.finishTurn(threadId, turn.turnId, "failed", { error: "gr-err:server:" });
    else first.reconcileRunningTurn(threadId, turn.turnId, "interrupted");
  }
  const current = cold ? await load() : first;
  // Mount the UI job-starter boundary on the actual production run engine and JD job.
  current.bindJobStarter((spec, placement) => current.startRun({
    key: `parse:${spec.oppId}`, kind: "parse", title: spec.title, oppId: spec.oppId,
    steps: spec.steps, placement, operationId: spec.operation?.userOperationId,
    operationKind: spec.workflowKind, parentSignal: spec.parentSignal, onAbort: spec.onAbort,
    job: async ctl => { await spec.job({ ...ctl, operation: spec.operation, set() {} }); },
  }).key);
  const terminals = [];
  let intents = 0, reads = 0, conversationRounds = 0;
  globalThis.fetch = async (input, init = {}) => {
    const path = new URL(String(input)).pathname;
    const body = init.body ? JSON.parse(init.body) : {};
    if (path === "/api/operations/status") return Response.json({ operations: body.operation_ids.map(id => ({
      operation_id: id, endpoint: id.endsWith(":workflow-intent") ? "agent" : "parent", parent_kind: "agent", state: cold === "retry" ? "failed" : "running", billing_state: "released", billing_pending: false,
    })) });
    if (path === "/api/operations/begin") return Response.json({ state: "running" });
    if (path === "/api/operations/complete") return Response.json({ state: "completed", billing_pending: false });
    if (path === "/api/credits") return Response.json({ balance: 100 });
    if (path === "/api/agent") {
      if (cold === "followup") {
        if (body.agent === "workflow_intent") throw new Error("Follow-up must retain full context");
        conversationRounds++;
        if (conversationRounds === 1) {
          if (!body.messages.some(row => row.content.includes(jd)) || !body.messages.some(row => row.content.includes(url))) {
            throw new Error("Follow-up model request lost the original document or URL");
          }
          return stream("", [{ id: "save-prior", name: "create_opportunity", args: JSON.stringify({ url, jd }) }]);
        }
        return stream("已保存这条岗位。");
      }
      intents++;
      if (body.agent !== "workflow_intent") throw new Error("Unexpected conversation request");
      return stream('{"intent":"import","selected":[0]}');
    }
    if (path === "/api/tool-receipts/claim") return Response.json({ state: "claimed", attempt: 1,
      call_id: body.call_id, lease_expires_at: new Date(Date.now() + 30_000).toISOString() });
    if (path === "/api/tool-receipts/prepare") return Response.json({ state: "prepared", attempt: 1,
      lease_expires_at: new Date(Date.now() + 30_000).toISOString() });
    if (path === "/api/tool-receipts/complete") {
      terminals.push(body); return Response.json({ state: body.state, attempt: body.attempt });
    }
    if (path === "/api/job-link") { reads++; throw new Error("Pasted document must not fetch its URL"); }
    if (path === "/api/gen") return Response.json(body.task === "jd.extract"
      ? { company: "测试公司", role: "产品经理", location: "杭州", tags: [], requirements: [] }
      : { fit: 70, requirements: [], risk: { level: "medium", label: "测试" }, nextAction: { label: "完善材料", verb: "完善" } });
    throw new Error(`Unexpected pasted import request: ${path}`);
  };
  if (cold === "followup") await current.ask({ threadId, question: `请完成刚才那条岗位的保存，沿用我已提供的正文，原链接 ${url}`, t, lang: "zh" });
  else if (cold === "retry") await current.retryTurn(threadId, turn.turnId, t, "zh");
  else if (cold) {
    const thread = current.getChat().threads.find(item => item.id === threadId);
    const msg = thread.msgs.find(item => item.turnId === turn.turnId && item.role === "assistant");
    await current.reconcileRemoteTurn(thread, msg, t, "zh");
  } else await current.ask({ threadId, question: jd, t, lang: "zh" });
  const saved = current.getWorkspace().opportunities.find(item => item.url === url && item.jd === jd);
  if (!saved || saved.genError || !terminals.some(item => item.result?.link)) console.log(JSON.stringify({savedError:saved?.genError,terminals}));
  ok(!!saved && saved.generating === false && !saved.genError, `${cold === "retry" ? "旧版失败重试" : cold ? "刷新恢复" : "连续会话"}: 原文与原链接实际保存并完成分析`);
  ok(reads === 0 && intents === Number(!cold), `${cold === "retry" ? "旧版失败重试" : cold ? "刷新恢复" : "连续会话"}: 不重读链接、不依赖扩展，恢复时不再识别意图`);
  ok(terminals.some(item => item.result?.link?.kind === "opp" && !item.result.missed), "正文导入产生真实机会成功收据");
  if (cold === "followup") ok(conversationRounds === 2, "刷新后只发继续保存：完整上下文进入模型，注册工具保存原正文，再携执行结果回到同一对话");
}

// Two tabs create from the same stale workspace before either sees the other write.
{
  const a = await load(), b = await load();
  const input = { company: "", role: "", jd: "待解析的岗位正文", justNow: "刚刚", sourceLabel: "自己添加", stageLabel: "待解析" };
  const left = a.newOpportunity(input, { url: "https://fixture.invalid/jobs/one" });
  const right = b.newOpportunity(input, { url: "https://fixture.invalid/jobs/two" });
  ok(left.id !== right.id, "两个尚未同步的标签页新增空身份岗位时不会撞号");
  const merged = a.merge({ ...a.getWorkspace(), opportunities: [left] }, {
    profile: null, jobs: [{ slug: right.id, data: right, updated_at: right.updatedAt }], docs: [],
  });
  ok(merged.merged.opportunities.length === 2 && new Set(merged.merged.opportunities.map(item => item.url)).size === 2,
    "并发新增经过生产同步合并后保留两条岗位，不以时间戳互相覆盖");
}

// Verify the actual model request and tool file index, not just a context helper.
{
  const first = await load();
  const threadId = first.newThread();
  const material = '合成连续会话材料。'.repeat(700) + '最后一条：英语能力为优先项。';
  const priorUrl = "https://fixture.invalid/jobs/contextual-follow-up";
  const prior = first.beginTurn({ threadId, text: `请添加这条岗位 ${priorUrl}` });
  first.appendTurnText(threadId, prior.turnId, "读取失败，尚未保存。");
  first.finishTurn(threadId, prior.turnId, "completed");
  const requests = [];
  globalThis.fetch = async (input, init = {}) => {
    const path = new URL(String(input)).pathname;
    const body = init.body ? JSON.parse(init.body) : {};
    if (path === "/api/operations/begin") return Response.json({ state: "running" });
    if (path === "/api/operations/complete") return Response.json({ state: "completed", billing_pending: false });
    if (path === "/api/credits") return Response.json({ balance: 100 });
    if (path === "/api/agent") {
      if (body.agent === "workflow_intent") throw new Error("Contextual follow-up lost full conversation to URL-only planning");
      requests.push(body); return stream("已读取合成材料。");
    }
    throw new Error(`Unexpected material follow-up request: ${path}`);
  };
  await first.ask({ threadId, question: "阅读我附上的材料", attachments: [{ name: "材料.txt", text: material }], t, lang: "zh" });
  const restored = await load();
  await restored.ask({ threadId, question: `接着刚才的材料，英语要求是什么？原链接是 ${priorUrl}`, t, lang: "zh" });
  ok(requests.length === 2 && requests.every(request => request.messages.some(row => row.content.includes(material))),
    "真实模型请求在首次阅读与刷新后的连续追问中都保留附件全文");
  ok(restored.pickFile(threadId, "材料.txt")?.text === material,
    "刷新后的下一轮工具可直接读取原附件，无需用户再次上传");
  ok(requests.length === 2 && requests.every(request => request.messages.some(row => row.content.includes(priorUrl))),
    "带旧岗位链接的连续追问仍携带完整材料与原链接，不被旧链接导入捷径截走");
}

// A cloud-backed write cannot publish a completed receipt while its data is only
// in memory. Exercise the production executor, sync merge and cloud hash receipt.
{
  const cloudBundle = await require_("esbuild").build({
    ...buildOptions,
    stdin: { ...buildOptions.stdin, contents: 'export { __runOne } from "./lib/agent"; export { newThread, beginTurn } from "./data/chat"; export { getWorkspace, replaceWorkspace, newOpportunity, addOpportunity } from "./data/store";' },
    define: { ...buildOptions.define, "import.meta.env.VITE_CLOUD_AUTH_URL": '"https://cloud.fixture.invalid"' },
  });
  for (const failSave of [false, true]) {
    storage.set("gr_session", JSON.stringify({ provider: "cloudflare", access_token: `x.${payload}.x`, expires_at: expires, user_id: userId }));
    const cloudClient = await import("data:text/javascript;base64," + Buffer.from(cloudBundle.outputFiles[0].text + `\n// cloud ${failSave}`).toString("base64"));
    cloudClient.replaceWorkspace({ ...cloudClient.getWorkspace(), opportunities: [], stories: [], touched: true });
    let releaseSave, enteredSave;
    const blockedSave = new Promise(resolve => { releaseSave = resolve; });
    const saveStarted = new Promise(resolve => { enteredSave = resolve; });
    const terminals = [], durableJobs = new Map();
    const canonical = value => Array.isArray(value) ? value.map(canonical)
      : value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
    globalThis.fetch = async (input, init = {}) => {
      const path = new URL(String(input)).pathname;
      const body = init.body ? JSON.parse(init.body) : {};
      if (path === "/api/tool-receipts/claim" || path === "/api/tool-receipts/prepare") return Response.json({
        state: path.endsWith("prepare") ? "prepared" : "claimed", attempt: 1, call_id: body.call_id,
        lease_expires_at: new Date(Date.now() + 60_000).toISOString(),
      });
      if (path === "/api/tool-receipts/complete") {
        terminals.push(body); return Response.json({ state: body.state, attempt: body.attempt });
      }
      if (path === "/api/workspace/manifest") return Response.json({ version: 1, rows: [] });
      if (path === "/api/workspace/save") {
        if (body.kind === "job") {
          enteredSave(); await blockedSave;
          if (failSave) return Response.json({ error: "fixture unavailable" }, { status: 503 });
          durableJobs.set(body.key, body.data);
        }
        const hash = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(canonical(body.data))))).toString("hex");
        return Response.json({ revision: "fixture-revision", hash, changed: true });
      }
      throw new Error(`Unexpected durable write request: ${path}`);
    };
    const threadId = cloudClient.newThread();
    const turn = cloudClient.beginTurn({ threadId, text: "保存合成测试岗位" });
    const tool = {
      def: { name: "create_opportunity" }, effect: "write", label: () => "保存岗位",
      run: async (_args, ctx) => {
        await ctx.prepareWrite();
        const job = cloudClient.newOpportunity({ company: "合成公司", role: "合成岗位", jd: "合成职位正文", justNow: "刚刚", sourceLabel: "测试", stageLabel: "测试" });
        ctx.commit(() => cloudClient.addOpportunity(job));
        return { content: "保存完成", link: { kind: "opp", id: job.id, label: job.role } };
      },
    };
    const pending = cloudClient.__runOne(threadId, turn.turnId, turn.msgId, tool,
      { id: "save", name: tool.def.name, args: "{}" }, "fixture-save", {}, new Map(), new Map(), new AbortController().signal, t);
    await saveStarted;
    ok(terminals.length === 0, "云端保存未确认时，不提前写成功收据");
    releaseSave();
    const result = await pending;
    ok(failSave
      ? !result.ok && result.content === "agent_effect_uncertain" && terminals.every(item => item.state !== "completed")
      : result.ok && durableJobs.has(result.result.link.id) && terminals.some(item => item.state === "completed"),
      failSave ? "云端写入失败不能报告完成" : "云端实际保存之后才确认工具完成");
  }
}

if (failures.length) {
  console.error(`助手恢复边界回归失败：${failures.length} 条。`);
  process.exit(1);
}
console.log("助手恢复边界回归通过。");
process.exit(0);
