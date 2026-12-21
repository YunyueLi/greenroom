#!/usr/bin/env node
/* 真实 Chrome 双标签、双生产者：共享 localStorage 的停止意图必须中断原生产页。 */
import { createServer } from "node:http";
import { chromePath } from "./lib/chrome-path.mjs";
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const require_ = createRequire(join(ROOT, "app-v2", "package.json"));
const esbuild = require_("esbuild");
const puppeteer = (await import(pathToFileURL(require_.resolve("puppeteer-core")).href)).default;
// These predicates observe persisted cross-tab state, not rendered frames.
// A hidden producer can already be canceled/confirmed while its rAF is paused.
// Keep the original timeout and assertions; poll state independently of painting.
const statePolling = { polling: 50 };
const temp = mkdtempSync(join(tmpdir(), "gr-agent-tabs-"));
const bundle = join(temp, "client.mjs");

await esbuild.build({
  stdin: {
    resolveDir: join(ROOT, "app-v2", "src"),
    sourcefile: "agent-cross-tab-check.ts",
    loader: "ts",
    contents: [
      'export { registerTurn, stopTurn, installPendingCancellationRecovery, __runOne } from "./lib/agent";',
      'export { saveTurnAttachments, saveTurnAttachmentRead, recoverTurnAttachments, loadTurnAttachmentReads } from "./lib/attachment-vault";',
      'export { newThread, openThread, beginTurn, recordTurnOperation, recordTurnParentOperation, addTurnStep, getChat } from "./data/chat";',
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

const moduleBody = readFileSync(bundle);
const server = createServer((request, response) => {
  if (request.url === "/client.mjs") {
    response.writeHead(200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" });
    response.end(moduleBody);
    return;
  }
  if (request.url === "/cancel-recovery") {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    response.end(`<!doctype html><title>Greenroom cancellation recovery</title><script type="module">
      window.__client = await import("/client.mjs");
      window.__cancelRecoveryCleanup = window.__client.installPendingCancellationRecovery();
      window.__recoveryReady = true;
    </script>`);
    return;
  }
  response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  response.end("<!doctype html><title>Greenroom cross-tab lifecycle</title>");
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const address = server.address();
const origin = `http://127.0.0.1:${address.port}`;
const executablePath = chromePath();
if (!executablePath) throw new Error("Chrome or Chromium is required for the cross-tab lifecycle check.");
const browser = await puppeteer.launch({ executablePath, headless: "new", args: ["--no-sandbox", "--disable-setuid-sandbox"] });
const failures = [];
const ok = (condition, label) => {
  console.log(`  ${condition ? "✓" : "✗"} ${label}`);
  if (!condition) failures.push(label);
};

try {
  const [producerPage, peerPage] = await Promise.all([browser.newPage(), browser.newPage()]);
  await Promise.all([producerPage.goto(origin), peerPage.goto(origin)]);
  const session = {
    access_token: `x.${Buffer.from(JSON.stringify({
      sub: "11111111-2222-3333-4444-555555555555",
      exp: Math.floor(Date.now() / 1000) + 3600,
    })).toString("base64url")}.x`,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { id: "11111111-2222-3333-4444-555555555555", email: "tabs@test.invalid" },
  };
  await producerPage.evaluate((value) => localStorage.setItem("gr_session", JSON.stringify(value)), session);
  await Promise.all([producerPage, peerPage].map((page) => page.evaluate(async () => {
    window.__cancelBodies = [];
    window.__receiptRequests = 0;
    window.fetch = async (input, init = {}) => {
      const path = new URL(String(input)).pathname;
      if (path === "/api/operations/cancel") {
        const body = JSON.parse(String(init.body || "{}"));
        window.__cancelBodies.push(body);
        return Response.json({ ok: true, state: "canceled", billing_state: "released", billing_pending: false });
      }
      if (path.startsWith("/api/tool-receipts/")) {
        window.__receiptRequests += 1;
        throw new Error("canceled turn attempted a receipt request");
      }
      if (path === "/api/credits") return Response.json({ balance: 10 });
      throw new Error(`unexpected request: ${path}`);
    };
    window.__client = await import("/client.mjs");
  })));

  const originalImage = `data:image/png;base64,${"A".repeat(24_000)}`;
  await producerPage.evaluate(async (image) => {
    await window.__client.saveTurnAttachments("vault-reload-turn", [{
      name: "offer.png",
      text: "",
      image,
      preview: "data:image/png;base64,thumb",
    }]);
    await window.__client.saveTurnAttachmentRead("vault-reload-turn", "offer.png", "完整图片识别结果");
  }, originalImage);
  await producerPage.reload({ waitUntil: "load" });
  const vaultAfterReload = await producerPage.evaluate(async () => {
    const client = await import("/client.mjs");
    const files = await client.recoverTurnAttachments("vault-reload-turn", [{
      name: "offer.png",
      thumbnail: "data:image/png;base64,thumb",
    }]);
    return {
      image: files[0]?.image,
      reads: await client.loadTurnAttachmentReads("vault-reload-turn"),
    };
  });
  ok(
    vaultAfterReload.image === originalImage && vaultAfterReload.reads["offer.png"] === "完整图片识别结果",
    "图片原件与完整识别结果经真实 IndexedDB 跨刷新恢复，不把缩略图当原图",
  );
  await producerPage.evaluate(async () => {
    window.__cancelBodies = [];
    window.__receiptRequests = 0;
    window.fetch = async (input, init = {}) => {
      const path = new URL(String(input)).pathname;
      if (path === "/api/operations/cancel") {
        const body = JSON.parse(String(init.body || "{}"));
        window.__cancelBodies.push(body);
        return Response.json({ ok: true, state: "canceled", billing_state: "released", billing_pending: false });
      }
      if (path.startsWith("/api/tool-receipts/")) {
        window.__receiptRequests += 1;
        throw new Error("canceled turn attempted a receipt request");
      }
      if (path === "/api/credits") return Response.json({ balance: 10 });
      throw new Error(`unexpected request: ${path}`);
    };
    window.__client = await import("/client.mjs");
  });

  const first = await producerPage.evaluate(() => {
    const client = window.__client;
    const threadId = client.newThread();
    const turn = client.beginTurn({ threadId, text: "A 页生产者" });
    client.recordTurnOperation(threadId, turn.turnId, `${turn.turnId}:agent:1`);
    const controller = new AbortController();
    window.__producerA = { threadId, turnId: turn.turnId, controller };
    window.__producerAStopped = false;
    controller.signal.addEventListener("abort", () => { window.__producerAStopped = true; }, { once: true });
    window.__unregisterA = client.registerTurn({ threadId, turnId: turn.turnId, msgId: turn.msgId }, controller);
    return { threadId, turnId: turn.turnId, msgId: turn.msgId };
  });
  await peerPage.waitForFunction(
    ({ threadId, turnId }) => window.__client.getChat().threads
      .find((thread) => thread.id === threadId)?.msgs.some((msg) => msg.turnId === turnId && msg.state === "running"),
    statePolling,
    first,
  );

  const second = await peerPage.evaluate((threadId) => {
    const client = window.__client;
    const turn = client.beginTurn({ threadId, text: "B 页生产者" });
    client.recordTurnOperation(threadId, turn.turnId, `${turn.turnId}:agent:1`);
    const controller = new AbortController();
    window.__producerB = { threadId, turnId: turn.turnId, controller };
    window.__producerBStopped = false;
    controller.signal.addEventListener("abort", () => { window.__producerBStopped = true; }, { once: true });
    window.__unregisterB = client.registerTurn({ threadId, turnId: turn.turnId, msgId: turn.msgId }, controller);
    return { turnId: turn.turnId };
  }, first.threadId);
  await producerPage.waitForFunction(
    ({ threadId, turnId }) => window.__client.getChat().threads
      .find((thread) => thread.id === threadId)?.msgs.some((msg) => msg.turnId === turnId && msg.state === "running"),
    statePolling,
    { threadId: first.threadId, turnId: second.turnId },
  );

  await peerPage.evaluate(({ threadId, turnId }) => {
    const fetchBeforeGate = window.fetch;
    const responseGate = new Promise((resolve) => { window.__releaseCancelResponse = resolve; });
    window.fetch = async (input, init) => {
      if (new URL(String(input)).pathname === "/api/operations/cancel") await responseGate;
      return fetchBeforeGate(input, init);
    };
    window.__stopPromise = window.__client.stopTurn(threadId, turnId);
  }, first);
  await producerPage.waitForFunction(() => window.__producerAStopped === true, statePolling);
  const beforeConfirmation = await producerPage.evaluate(({ threadId, turnId }) => {
    const msg = window.__client.getChat().threads.find((thread) => thread.id === threadId)?.msgs
      .find((item) => item.role === "assistant" && item.turnId === turnId);
    return { state: msg?.state, cancelState: msg?.cancelIntent?.state };
  }, first);
  ok(beforeConfirmation.state === "canceling" && beforeConfirmation.cancelState === "pending",
    `服务端确认返回前已停止本地执行，保留待确认状态：${JSON.stringify(beforeConfirmation)}`);
  await peerPage.evaluate(async () => {
    window.__releaseCancelResponse();
    await window.__stopPromise;
  });
  // Abort follows the persisted pending intent immediately. The server's
  // confirmation reaches this other page in a later storage event; observe both
  // boundaries rather than assuming the abort also means billing has settled.
  await producerPage.waitForFunction(({ threadId, turnId }) => {
    const msg = window.__client.getChat().threads.find((thread) => thread.id === threadId)?.msgs
      .find((item) => item.role === "assistant" && item.turnId === turnId);
    return msg?.state === "canceled" && msg.cancelIntent?.state === "confirmed";
  }, statePolling, first);
  const result = await Promise.all([
    producerPage.evaluate(async ({ threadId, turnId, msgId }) => {
      const client = window.__client;
      const msg = client.getChat().threads.find((thread) => thread.id === threadId)?.msgs
        .find((item) => item.role === "assistant" && item.turnId === turnId);
      const lateStep = client.addTurnStep(threadId, turnId, {
        tool: "update_opportunity", label: "晚到写入", state: "running",
      });
      let executed = false;
      let rejected = false;
      try {
        await client.__runOne(
          threadId,
          turnId,
          msgId,
          {
            def: { name: "update_opportunity" },
            writes: true,
            effect: "write",
            label: () => "更新机会",
            run: async () => {
              executed = true;
              return { content: "should never execute" };
            },
          },
          { id: "late-provider-call", name: "update_opportunity", args: "{}" },
          "update_opportunity|{}",
          {},
          new Map(),
          new Map(),
          new AbortController().signal,
          (key) => key,
          turnId,
        );
      } catch {
        rejected = true;
      }
      return {
        stopped: window.__producerA.controller.signal.aborted,
        reason: window.__producerA.controller.signal.reason?.name,
        state: msg?.state,
        cancelState: msg?.cancelIntent?.state,
        lateStep,
        rejected,
        executed,
        receiptRequests: window.__receiptRequests,
        cancelCalls: window.__cancelBodies.length,
      };
    }, first),
    peerPage.evaluate(() => ({
      producerBStopped: window.__producerBStopped,
      cancelCalls: window.__cancelBodies.length,
      cancelBody: window.__cancelBodies[0],
    })),
  ]);
  const [producer, peer] = result;
  ok(
    producer.stopped && producer.reason === "ReconcileStop" && producer.state === "canceled",
    `另一真实标签页停止后，原生产页 AbortSignal 立即中断并收口${producer.stopped && producer.reason === "ReconcileStop" && producer.state === "canceled" ? "" : `：${JSON.stringify(producer)}`}`,
  );
  ok(
    producer.lateStep === -1 && producer.rejected && !producer.executed && producer.receiptRequests === 0,
    "addTurnStep 失败会终止真实执行器，不创建/领取收据也不执行写工具",
  );
  ok(!peer.producerBStopped, "同一会话的第二个真实生产者不被错误中断");
  ok(
    peer.cancelCalls === 1 && producer.cancelCalls === 0
      && peer.cancelBody?.user_operation_id === first.turnId
      && peer.cancelBody?.turn_id === first.turnId,
    "同标签停止只由意图发起页产生一次语义取消，生产页不重复补发",
  );

  const gated = await producerPage.evaluate((threadId) => {
    const client = window.__client;
    window.__businessWrites = 0;
    window.__lateWriteReady = false;
    window.fetch = async (input, init = {}) => {
      const path = new URL(String(input)).pathname;
      const body = JSON.parse(String(init.body || "{}"));
      if (path === "/api/tool-receipts/claim") {
        return Response.json({
          state: "claimed",
          call_id: body.call_id,
          attempt: 1,
          lease_expires_at: new Date(Date.now() + 60_000).toISOString(),
        });
      }
      if (path === "/api/tool-receipts/prepare") return Response.json({
        state: "prepared",
        attempt: 1,
        lease_expires_at: new Date(Date.now() + 60_000).toISOString(),
      });
      if (path === "/api/tool-receipts/complete") return Response.json({ state: body.state, attempt: 1 });
      if (path === "/api/credits") return Response.json({ balance: 10 });
      throw new Error(`unexpected request: ${path}`);
    };
    const turn = client.beginTurn({ threadId, text: "等待后再写入" });
    client.recordTurnOperation(threadId, turn.turnId, `${turn.turnId}:agent:1`);
    const controller = new AbortController();
    client.registerTurn({ threadId, turnId: turn.turnId, msgId: turn.msgId }, controller);
    const task = client.__runOne(
      threadId,
      turn.turnId,
      turn.msgId,
      {
        def: { name: "delayed_write" },
        writes: true,
        effect: "write",
        label: () => "延迟写入",
        run: async (_args, ctx) => {
          window.__lateWriteReady = true;
          await new Promise((resolve) => setTimeout(resolve, 120));
          ctx.commit(() => { window.__businessWrites += 1; });
          return { content: "written" };
        },
      },
      { id: "delayed-write", name: "delayed_write", args: "{}" },
      "delayed_write|{}",
      {},
      new Map(),
      new Map(),
      controller.signal,
      (key) => key,
      turn.turnId,
    ).then(() => false, () => true);
    window.__lateWriteTask = task;
    return { threadId, turnId: turn.turnId };
  }, first.threadId);
  await producerPage.waitForFunction(() => window.__lateWriteReady === true, statePolling);
  await peerPage.waitForFunction(
    ({ threadId, turnId }) => window.__client.getChat().threads
      .find((thread) => thread.id === threadId)?.msgs.some((msg) => msg.turnId === turnId && msg.state === "running"),
    statePolling,
    gated,
  );
  await peerPage.evaluate(({ threadId, turnId }) => window.__client.stopTurn(threadId, turnId), gated);
  const gatedResult = await producerPage.evaluate(async () => ({
    rejected: await window.__lateWriteTask,
    writes: window.__businessWrites,
  }));
  ok(
    gatedResult.rejected && gatedResult.writes === 0,
    "异步写工具等待期间被另一标签页停止后，提交闸门拒绝迟到业务写入",
  );

  /* 标签页真正冻结后，setInterval 不会替工具续租。恢复时 Promise continuation
     可能先于下一次定时器运行，因此业务写入本身必须同步核对服务端给出的期限。 */
  const frozenLease = await producerPage.evaluate((threadId) => {
    const client = window.__client;
    window.__frozenLeaseWrites = 0;
    window.__frozenLeaseReady = false;
    window.__releaseFrozenLease = null;
    const expiresAt = new Date(Date.now() + 250).toISOString();
    window.fetch = async (input, init = {}) => {
      const path = new URL(String(input)).pathname;
      const body = JSON.parse(String(init.body || "{}"));
      if (path === "/api/tool-receipts/claim") {
        return Response.json({
          state: body.renew ? "prepared" : "claimed",
          call_id: body.call_id,
          attempt: 1,
          lease_expires_at: expiresAt,
        });
      }
      if (path === "/api/tool-receipts/prepare") {
        return Response.json({ state: "prepared", attempt: 1, lease_expires_at: expiresAt });
      }
      if (path === "/api/tool-receipts/complete") {
        return Response.json({ state: body.state, attempt: 1, lease_expires_at: expiresAt });
      }
      if (path === "/api/tool-receipts/status") return Response.json({ receipts: [] });
      if (path === "/api/operations/cancel") {
        return Response.json({ ok: true, state: "canceled", billing_state: "released", billing_pending: false });
      }
      if (path === "/api/credits") return Response.json({ balance: 10 });
      throw new Error(`unexpected request: ${path}`);
    };
    const turn = client.beginTurn({ threadId, text: "冻结恢复后写入" });
    client.recordTurnOperation(threadId, turn.turnId, `${turn.turnId}:agent:1`);
    const controller = new AbortController();
    client.registerTurn({ threadId, turnId: turn.turnId, msgId: turn.msgId }, controller);
    window.__frozenLeaseTask = client.__runOne(
      threadId,
      turn.turnId,
      turn.msgId,
      {
        def: { name: "frozen_write" },
        writes: true,
        effect: "write",
        label: () => "冻结写入",
        run: async (_args, ctx) => {
          window.__frozenLeaseReady = true;
          await new Promise((resolve) => { window.__releaseFrozenLease = resolve; });
          ctx.commit(() => { window.__frozenLeaseWrites += 1; });
          return { content: "written" };
        },
      },
      { id: "frozen-write", name: "frozen_write", args: "{}" },
      "frozen_write|{}",
      {},
      new Map(),
      new Map(),
      controller.signal,
      (key) => key,
      turn.turnId,
    ).then(() => false, () => true);
    return { threadId, turnId: turn.turnId };
  }, first.threadId);
  await producerPage.waitForFunction(() => window.__frozenLeaseReady === true, statePolling);
  const frozenSession = await producerPage.createCDPSession();
  await frozenSession.send("Page.setWebLifecycleState", { state: "frozen" });
  await new Promise((resolve) => setTimeout(resolve, 500));
  await frozenSession.send("Page.setWebLifecycleState", { state: "active" });
  await producerPage.evaluate(() => window.__releaseFrozenLease?.());
  const frozenLeaseResult = await producerPage.evaluate(async () => ({
    rejected: await window.__frozenLeaseTask,
    writes: window.__frozenLeaseWrites,
  }));
  await frozenSession.detach();
  ok(
    frozenLeaseResult.rejected && frozenLeaseResult.writes === 0,
    "真实冻结超过租约后，旧 continuation 在同步提交闸门前停止，业务写入保持为零",
  );
  await producerPage.evaluate(({ threadId, turnId }) => window.__client.stopTurn(threadId, turnId), frozenLease);

  const staleAttempt = await producerPage.evaluate((threadId) => {
    const client = window.__client;
    window.__staleAttemptProjected = false;
    window.fetch = async (input, init = {}) => {
      const path = new URL(String(input)).pathname;
      const body = JSON.parse(String(init.body || "{}"));
      if (path === "/api/tool-receipts/claim") {
        window.__staleAttemptCallId = body.call_id;
        return Response.json({
          state: "claimed",
          call_id: body.call_id,
          attempt: 1,
          lease_expires_at: new Date(Date.now() + 60_000).toISOString(),
        });
      }
      if (path === "/api/tool-receipts/complete") {
        return Response.json({ state: body.state, attempt: 2 });
      }
      if (path === "/api/tool-receipts/status") return Response.json({ receipts: [{
        call_id: window.__staleAttemptCallId,
        tool_name: "stale_read",
        state: "completed",
        attempt: 2,
      }] });
      if (path === "/api/operations/cancel") {
        return Response.json({ ok: true, state: "canceled", billing_state: "released", billing_pending: false });
      }
      if (path === "/api/credits") return Response.json({ balance: 10 });
      throw new Error(`unexpected request: ${path}`);
    };
    const turn = client.beginTurn({ threadId, text: "旧 attempt 不能借用新终态" });
    client.recordTurnOperation(threadId, turn.turnId, `${turn.turnId}:agent:1`);
    const controller = new AbortController();
    client.registerTurn({ threadId, turnId: turn.turnId, msgId: turn.msgId }, controller);
    return client.__runOne(
      threadId,
      turn.turnId,
      turn.msgId,
      {
        def: { name: "stale_read" },
        effect: "read",
        label: () => "旧读取",
        run: async () => ({ content: "stale output" }),
      },
      { id: "stale-attempt", name: "stale_read", args: "{}" },
      "stale_read|{}",
      {},
      new Map(),
      new Map(),
      controller.signal,
      (key) => key,
      turn.turnId,
    ).then(
      () => ({ rejected: false, threadId, turnId: turn.turnId }),
      () => ({ rejected: true, threadId, turnId: turn.turnId }),
    );
  }, first.threadId);
  ok(staleAttempt.rejected, "旧 attempt 不会把新 attempt 的完成终态冒认为自己的成功");
  await producerPage.evaluate(({ threadId, turnId }) => window.__client.stopTurn(threadId, turnId), staleAttempt);

  await peerPage.evaluate(({ threadId, turnId }) => window.__client.stopTurn(threadId, turnId), {
    threadId: first.threadId,
    turnId: second.turnId,
  });

  /* 应用级恢复不能只盯当前打开的会话。关闭两个生产标签，建立 A 会话的 pending
     取消后切到 B，并在服务端第一次只回 202 时真实刷新；新页面必须仍扫描到 A，
     复用完全相同的父操作身份继续对账，直到 Worker 给出账务终态。 */
  await Promise.all([producerPage.close(), peerPage.close()]);
  // This scenario starts with its own account-bound storage; cancellation intents
  // from prior producer tests must not be claimed by this recovery instance.
  const recoveryContext = await browser.createBrowserContext();
  const recoveryPage = await recoveryContext.newPage();
  await recoveryPage.evaluateOnNewDocument((sessionValue) => {
    localStorage.setItem("gr_session", JSON.stringify(sessionValue));
    const pageLoad = Number(localStorage.getItem("gr_cancel_recovery_page_load") || "0") + 1;
    localStorage.setItem("gr_cancel_recovery_page_load", String(pageLoad));
    window.fetch = async (input, init = {}) => {
      const path = new URL(String(input)).pathname;
      if (path === "/api/operations/cancel") {
        const body = JSON.parse(String(init.body || "{}"));
        const attempts = Number(localStorage.getItem("gr_cancel_recovery_attempts") || "0") + 1;
        const bodies = JSON.parse(localStorage.getItem("gr_cancel_recovery_bodies") || "[]");
        bodies.push({ ...body, pageLoad });
        localStorage.setItem("gr_cancel_recovery_attempts", String(attempts));
        localStorage.setItem("gr_cancel_recovery_bodies", JSON.stringify(bodies));
        return pageLoad === 1
          ? Response.json({ ok: true, state: "running", billing_state: "reserved", billing_pending: true }, { status: 202 })
          : Response.json({ ok: true, state: "canceled", billing_state: "released", billing_pending: false });
      }
      if (path === "/api/credits") return Response.json({ balance: 10 });
      throw new Error(`unexpected request: ${path}`);
    };
  }, session);
  await recoveryPage.goto(`${origin}/cancel-recovery`, { waitUntil: "load" });
  await recoveryPage.waitForFunction(() => window.__recoveryReady === true, statePolling);
  const recovery = await recoveryPage.evaluate(() => {
    localStorage.removeItem("gr_cancel_recovery_attempts");
    localStorage.removeItem("gr_cancel_recovery_bodies");
    const client = window.__client;
    const threadA = client.newThread();
    const turn = client.beginTurn({ threadId: threadA, text: "停止后切走并刷新" });
    const operationId = `${turn.turnId}:agent:1`;
    client.recordTurnParentOperation(threadA, turn.turnId, turn.turnId, "agent");
    client.recordTurnOperation(threadA, turn.turnId, operationId);
    client.stopTurn(threadA, turn.turnId);
    const threadB = client.newThread();
    client.openThread(threadB);
    return { threadA, threadB, turnId: turn.turnId, operationId };
  });
  // Exercise an actual retry before reloading. The control request may repeat;
  // the invariant is its stable operation identity, not exactly two HTTP requests.
  await recoveryPage.waitForFunction(() => Number(localStorage.getItem("gr_cancel_recovery_attempts") || "0") >= 2, statePolling);
  await recoveryPage.waitForFunction((threadB) => {
    const raw = localStorage.getItem("gr_chat");
    return raw ? JSON.parse(raw).cur === threadB : false;
  }, statePolling, recovery.threadB);
  await recoveryPage.reload({ waitUntil: "load" });
  await recoveryPage.waitForFunction(() => window.__recoveryReady === true, statePolling);
  await recoveryPage.waitForFunction(({ threadA, turnId }) => {
    const msg = window.__client.getChat().threads.find((thread) => thread.id === threadA)?.msgs
      .find((item) => item.role === "assistant" && item.turnId === turnId);
    return msg?.state === "canceled" && msg.cancelIntent?.state === "confirmed"
      && Number(localStorage.getItem("gr_cancel_recovery_attempts") || "0") >= 2;
  }, statePolling, recovery);
  const recovered = await recoveryPage.evaluate(({ threadA, threadB, turnId }) => {
    const chat = window.__client.getChat();
    const msg = chat.threads.find((thread) => thread.id === threadA)?.msgs
      .find((item) => item.role === "assistant" && item.turnId === turnId);
    return {
      currentThread: chat.cur,
      expectedThread: threadB,
      state: msg?.state,
      cancelState: msg?.cancelIntent?.state,
      bodies: JSON.parse(localStorage.getItem("gr_cancel_recovery_bodies") || "[]"),
    };
  }, recovery);
  if (!recovered.bodies.every((body) => body.turn_id === recovery.turnId
      && body.user_operation_id === recovery.turnId && body.operation_id === recovery.operationId)) {
    console.error("  cancellation recovery request identities", recovered.bodies);
  }
  if (recovered.currentThread !== recovered.expectedThread
      || recovered.state !== "canceled"
      || recovered.cancelState !== "confirmed") {
    console.error("  cancellation recovery snapshot", recovered);
  }
  ok(
    recovered.currentThread === recovered.expectedThread
      && recovered.state === "canceled"
      && recovered.cancelState === "confirmed",
    "切到 B 会话并真实刷新后，应用级恢复器仍把 A 会话的 pending 取消收成终态",
  );
  ok(
    recovered.bodies.length >= 3
      && recovered.bodies.some((body) => body.pageLoad === 1)
      && recovered.bodies.some((body) => body.pageLoad === 2)
      && recovered.bodies.every((body) => body.turn_id === recovery.turnId
        && body.user_operation_id === recovery.turnId
        && body.operation_id === recovery.operationId),
    "202 后跨刷新重试复用同一 turn、父操作与子操作身份，不重复建立计费操作",
  );
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
  rmSync(temp, { recursive: true, force: true });
}

if (failures.length) {
  console.error(`\n双标签 Agent 生命周期回归失败：${failures.length} 条。`);
  process.exit(1);
}
console.log("\n双标签 Agent 生命周期回归通过：两个真实生产者、持久取消、精确中断和单次取消均成立。");
