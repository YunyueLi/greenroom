#!/usr/bin/env node
/** Isolated mock interview acceptance. Real route/state/composer/listener; fictional HTTP/WS and silent audio only. */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { dirname, resolve, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mkdir } from "node:fs/promises";
import { resumeFixture } from "./lib/layout-fixtures.mjs";
import { unusedLoopbackPort } from "./lib/loopback-port.mjs";
import { chromePath } from "./lib/chrome-path.mjs";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const requireApp = createRequire(join(root, "app-v2/package.json"));
const { chromium, expect } = requireApp("@playwright/test");
let server;
let base = process.env.GR_BASE;
if (!base) {
  const { createServer } = await import(pathToFileURL(requireApp.resolve("vite")).href);
  const { default: react } = await import(pathToFileURL(requireApp.resolve("@vitejs/plugin-react")).href);
  server = await createServer({
    root: join(root, "app-v2"),
    configFile: false,
    envFile: false,
    plugins: [react()],
    server: {
      host: "127.0.0.1",
      port: await unusedLoopbackPort(),
      strictPort: true,
      hmr: false,
      open: false,
      watch: null,
    },
    logLevel: "error",
  });
  await server.listen();
  base = `http://127.0.0.1:${server.httpServer.address().port}`;
}
const browser = await chromium.launch({
  executablePath: chromePath(),
  headless: true,
  args: ["--autoplay-policy=no-user-gesture-required", ...(process.env.CI ? ["--no-sandbox"] : [])],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: "block" });
const ws = JSON.parse(resumeFixture());
ws.opportunities[0].questions = [1, 2, 3].map((n) => ({
  q: `虚构问题 ${n}`,
  why: "验证完整问答路径",
  depth: "core",
  ready: false,
}));
ws.opportunities = Array.from({ length: 17 }, (_, n) => ({
  ...ws.opportunities[0],
  id: n ? `opp-example-${n}` : "opp-xinglan",
  company: n ? `示例公司 ${n}` : "星澜科技",
}));
const requests = [],
  sockets = [],
  external = [],
  errors = [];
let failNext = false;
let holdNextQuestion = false,
  holdNextReport = false;
let releaseQuestion, releaseReport;
let checks = 0;
function pass(label) {
  checks++;
  console.log(`PASS ${label}`);
}
try {
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === "/api/mock") {
      const headers = {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "POST, OPTIONS",
        "access-control-allow-headers": request.headers()["access-control-request-headers"] || "*",
      };
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      const input = request.postDataJSON();
      requests.push(input);
      if (input.stage === "interview" && holdNextQuestion) {
        holdNextQuestion = false;
        await new Promise((resolve) => {
          releaseQuestion = resolve;
        });
        // The browser cancelled this request when End started a report.
        return route.abort().catch(() => {});
      }
      if (input.stage === "report" && holdNextReport) {
        holdNextReport = false;
        await new Promise((resolve) => {
          releaseReport = resolve;
        });
      }
      if (failNext) {
        failNext = false;
        return route.fulfill({
          status: 400,
          headers,
          contentType: "application/json",
          body: JSON.stringify({ error: "invalid_request" }),
        });
      }
      const question = `问题 ${1 + input.history.filter((m) => m.role === "user").length}：请说明你负责的决策、评测过程和可以验证的结果。`;
      const report =
        "## 总评\n你说明了自己的决策和验证结果。\n\n## 评分\n| 维度 | 分数 | 依据 |\n| --- | --- | --- |\n| 结构化表达 | 4 | 过程清楚 |\n| 事实与细节 | 4 | 提供指标 |\n| 岗位相关性 | 4 | 有产品职责 |\n| 临场表达与追问应对 | 4 | 回答明确 |\n\n## 最该修的三个点\n- 补充对照方案。\n- 解释统计口径。\n- 说明观察周期。";
      return route.fulfill({
        status: 200,
        headers,
        contentType: "text/plain; charset=utf-8",
        body: (input.stage === "report" ? report : question) + "\n\u001eGR_OPERATION_DONE\n",
      });
    }
    if (url.pathname === "/__mock_fixture__.html")
      return route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Isolated mock fixture</title>" });
    if (url.origin === new URL(base).origin) return route.continue();
    external.push(url.pathname);
    return route.abort();
  });
  await context.routeWebSocket(/\/api\/transcribe/, (socket) => {
    sockets.push(socket);
    socket.onMessage((message) => {
      if (typeof message !== "string") return;
      const input = JSON.parse(message);
      if (input.type === "start") socket.send(JSON.stringify({ type: "ready" }));
    });
  });
  // Browser input device is a silent generated stream. No microphone permission or ambient audio.
  await context.addInitScript(() => {
    window.__mockTracks = [];
    navigator.mediaDevices.getUserMedia = async () => {
      if (window.__denyMic) throw new DOMException("Permission denied", "NotAllowedError");
      const audio = new AudioContext();
      const target = audio.createMediaStreamDestination();
      window.__mockTracks.push(...target.stream.getTracks());
      return target.stream;
    };
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(`${base}/__mock_fixture__.html`);
  await page.evaluate((workspace) => {
    const uid = "mock-interaction-user",
      exp = Math.floor(Date.now() / 1000) + 3600;
    const payload = btoa(JSON.stringify({ sub: uid, email: "mock@example.test", exp, aal: "aal2" }))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, "");
    localStorage.setItem(
      "gr_session",
      JSON.stringify({
        access_token: `e30.${payload}.test`,
        user_id: uid,
        email: "mock@example.test",
        expires_at: exp,
      }),
    );
    localStorage.setItem("gr_owner", JSON.stringify({ uid, hydrated: true }));
    localStorage.setItem("gr_workspace", JSON.stringify(workspace));
    localStorage.setItem("gr_ai", "1");
    localStorage.setItem("gr_rail", "1");
    localStorage.setItem("gr_lang", "zh");
  }, ws);
  await page.goto(
    `${base}/app/mock/room?opp=opp-xinglan&persona=technical&mode=voice&count=3&focus=structure,specifics`,
  );
  await expect(page.locator(".mw-config")).toBeVisible();
  await expect(
    page.locator(".mw-set").filter({ hasText: "面试官风格" }).getByRole("radio", { name: "技术面试" }),
  ).toBeChecked();
  assert.equal(requests.length, 0);
  await expect(page.locator(".mw-pick .ls-opp")).toHaveCount(17);
  pass("deep link prefills one setup page with the same opportunity cards as Live, without generating");
  await mkdir(join(root, "reports/mock-interaction"), { recursive: true });
  await page.screenshot({ animations: "disabled", path: join(root, "reports/mock-interaction/setup-1440.png") });
  await page.locator(".mw-launch .btn-primary").click();
  await expect(page.locator('[data-msg="mock-current-question"]')).toContainText("问题 1");
  await expect(page.locator(".aip")).toHaveCount(0);
  assert.equal(requests.length, 1, "StrictMode must issue exactly one initial question");
  await expect(page.getByRole("button", { name: "语音输入", exact: true })).toBeFocused();
  pass("one click starts one request, focuses preferred voice input and hides general assistant");
  const input = page.getByRole("textbox", { name: "回答", exact: true });
  const send = page.getByRole("button", { name: "发送回答", exact: true });
  await input.fill("当时目标是减少等待，我负责设计评测，最终转化率提高 18%。");
  await send.click();
  await expect(page.locator('[data-msg="mock-current-question"]')).toContainText("问题 2");
  await expect(page.locator(".chat-turn.is-me")).toContainText("转化率提高 18%");
  assert.equal(requests[1].history.at(-1).content, "当时目标是减少等待，我负责设计评测，最终转化率提高 18%。");
  pass("shared composer sends answer and retains both roles in conversation history");
  await page.getByRole("button", { name: "语音输入", exact: true }).click();
  await expect(page.getByRole("button", { name: "结束听写", exact: true })).toBeVisible();
  await expect(page.locator(".mir-voice-status")).toContainText("正在听写");
  const socket = sockets.at(-1);
  socket.send(JSON.stringify({ type: "partial", text: "我先建立评测集" }));
  await expect(page.locator(".mir-interim")).toHaveText("我先建立评测集");
  await expect(send).toBeDisabled();
  socket.send(JSON.stringify({ type: "final", text: "我先建立 1200 条评测集。" }));
  await expect(input).toHaveValue("我先建立 1200 条评测集。");
  socket.send(JSON.stringify({ type: "partial", text: "之后灰度发布" }));
  await expect(page.locator(".mir-interim")).toHaveText("之后灰度发布");
  await page.getByRole("button", { name: "结束听写", exact: true }).click();
  await expect(input).toHaveValue("我先建立 1200 条评测集。 之后灰度发布");
  assert.ok(await page.evaluate(() => window.__mockTracks.every((track) => track.readyState === "ended")));
  pass("real listener handles partial/final text, commits unfinished tail on stop and releases audio");
  await input.fill((await input.inputValue()) + "，观察两周。");
  await send.click();
  await expect(page.locator('[data-msg="mock-current-question"]')).toContainText("问题 3");
  await page.evaluate(() => {
    window.__denyMic = true;
  });
  await page.getByRole("button", { name: "语音输入", exact: true }).click();
  await expect(page.locator(".mir-micbad")).toBeVisible();
  await expect(page.getByRole("button", { name: "语音输入", exact: true })).toBeEnabled();
  await page.evaluate(() => {
    window.__denyMic = false;
  });
  await page.getByRole("button", { name: "语音输入", exact: true }).click();
  await expect(page.locator(".mir-voice-status")).toContainText("正在听写");
  sockets.at(-1).send(JSON.stringify({ type: "partial", text: "这段未定稿的回答也要保留" }));
  await expect(page.locator(".mir-interim")).toHaveText("这段未定稿的回答也要保留");
  await page.getByRole("button", { name: "结束", exact: true }).click();
  await expect(page.locator('.mock-room[data-phase="debrief"]')).toBeVisible();
  await expect(page.getByText("报告与逐字记录已自动存入该岗位的复盘。")).toBeVisible();
  assert.ok(requests.at(-1).history.at(-1).content.includes("这段未定稿的回答也要保留"));
  assert.equal(requests.at(-1).stage, "report");
  pass("denied microphone can retry; ending interview preserves pending speech in report input");
  await expect
    .poll(async () =>
      page.evaluate(() => JSON.parse(localStorage.getItem("gr_workspace")).opportunities[0].rounds.length),
    )
    .toBe(1);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("gr_workspace")).opportunities[0].rounds[0]);
  assert.ok(JSON.stringify(saved.body).includes("观察两周"));
  assert.ok(JSON.stringify(saved.body).includes("这段未定稿"));
  const beforeReload = requests.length;
  await page.reload();
  await expect(page.locator(".mw-config")).toBeVisible();
  assert.equal(requests.length, beforeReload);
  await expect(page.getByText("已返回本场设置。已保存的复盘仍可查看，未完成的问答暂时无法恢复。")).toBeVisible();
  await expect(page.locator(".mw-last-report")).toBeVisible();
  await expect(page.locator(".aip")).toBeVisible();
  pass("full transcript is saved once; refresh returns to settings without generating and restores assistant");
  failNext = true;
  await page.locator(".mw-launch .btn-primary").click();
  await expect(page.locator(".chat-err")).toBeVisible();
  await page.getByRole("button", { name: "再试一次", exact: true }).click();
  await expect(page.locator('[data-msg="mock-current-question"]')).toContainText("问题 1");
  await page.getByRole("button", { name: "跳过", exact: true }).click();
  await expect(page.locator('[data-msg="mock-current-question"]')).toContainText("问题 2");
  await expect(page.locator(".chat-turn.is-me")).toContainText("跳过");
  pass("failed first question offers retry and skip remains an explicit recorded action");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ animations: "disabled", path: join(root, "reports/mock-interaction/conversation-390.png") });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ animations: "disabled", path: join(root, "reports/mock-interaction/conversation-1440.png") });
  holdNextQuestion = true;
  await input.fill("我负责建立对照组，最终响应耗时下降 20%。");
  await send.click();
  await expect.poll(() => typeof releaseQuestion).toBe("function");
  holdNextReport = true;
  await page.getByRole("button", { name: "结束", exact: true }).click();
  await expect.poll(() => typeof releaseReport).toBe("function");
  releaseQuestion();
  await expect(page.locator(".mir-coachrep .mir-caret")).toBeVisible();
  await expect(page.getByText("报告与逐字记录已自动存入该岗位的复盘。")).toHaveCount(0);
  releaseReport();
  await expect(page.getByText("报告与逐字记录已自动存入该岗位的复盘。")).toBeVisible();
  pass("ending during a pending question keeps the replacement report busy until its own response settles");
  assert.deepEqual(errors, []);
  console.log(
    `PASS ${checks} interaction groups; ${requests.length} fictional model requests; all other external HTTP blocked (${external.length})`,
  );
} finally {
  await browser.close();
  await server?.close();
}
