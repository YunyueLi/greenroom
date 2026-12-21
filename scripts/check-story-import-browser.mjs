#!/usr/bin/env node
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromePath } from "./lib/chrome-path.mjs";
import { unusedLoopbackPort } from "./lib/loopback-port.mjs";
const root = resolve(dirname(fileURLToPath(import.meta.url)), ".."),
  app = resolve(root, "app-v2");
const req = createRequire(resolve(app, "package.json"));
const puppeteer = (await import(pathToFileURL(req.resolve("puppeteer-core")).href)).default;
const { createServer } = await import(pathToFileURL(req.resolve("vite")).href);
const temp = await mkdtemp(resolve(tmpdir(), "greenroom-story-browser-"));
const out = resolve(root, "reports/story-import");
await mkdir(out, { recursive: true });
const port = await unusedLoopbackPort();
const base = `http://127.0.0.1:${port}`;
const server = await createServer({
  root: app,
  cacheDir: resolve(temp, "vite"),
  define: {
    "import.meta.env.VITE_CLOUD_AUTH_URL": JSON.stringify("https://auth.story-test.invalid"),
  },
  server: {
    host: "127.0.0.1",
    port,
    strictPort: true,
    fs: { allow: [root, await realpath(resolve(app, "node_modules"))] },
  },
});
let browser, page;
const results = [],
  errors = [],
  generation = [],
  held = [],
  replies = [];
const fact = "优化了推荐策略，实验指标提升35%。",
  second = "建立新的需求复核流程，并记录交付验收结果。";
const source = `星澜科技（Xinglan）\n2025.08 - 2026.04\n推荐策略\n${fact}\n需求复核\n${second}`;
const story = (patch = {}) => ({
  id: "existing",
  title: "推荐策略",
  org: "星澜科技",
  period: "2025.08 - 2026.04",
  facts: [fact],
  metrics: [{ value: "35%", label: "实验指标" }],
  bestFor: [],
  tellAs: "",
  avoid: "",
  traps: [],
  ...patch,
});
const check = async (name, fn) => {
  await fn();
  results.push(name);
  console.log("PASS", name);
};
const click = async (text, selector = "button") => {
  const h = await page.evaluateHandle(
    (text, selector) => [...document.querySelectorAll(selector)].find((e) => e.textContent.trim() === text),
    text,
    selector,
  );
  const e = h.asElement();
  assert.ok(e, `Missing button ${text}`);
  await e.click();
  await h.dispose();
};
try {
  await server.listen();
  browser = await puppeteer.launch({ executablePath: chromePath(), headless: true });
  page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1000 });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.setRequestInterception(true);
  const corsFor = (r) => ({
    "Access-Control-Allow-Origin": base,
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Headers": r.headers()["access-control-request-headers"] || "authorization, content-type, x-greenroom-operation-id, x-greenroom-user-operation-id, x-greenroom-parent-operation-id, x-greenroom-parent-kind, x-greenroom-task, x-greenroom-client-ver",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  });
  page.on("request", async (r) => {
    try {
      const headers = corsFor(r);
      const u = new URL(r.url());
      if (u.origin === base || ["data:", "blob:"].includes(u.protocol)) {
        await r.continue();
        return;
      }
      if (r.method() === "OPTIONS") {
        await r.respond({ status: 204, headers });
        return;
      }
      if (u.hostname === "auth.story-test.invalid") {
        if (u.pathname === "/api/auth/factors") {
          await r.respond({
            status: 200,
            headers,
            contentType: "application/json",
            body: JSON.stringify({ userId: "story-browser-user", factors: [], passwordRequired: true }),
          });
          return;
        }
        const sessionReq = u.pathname === "/api/auth/get-session";
        await r.respond({
          status: sessionReq ? 200 : 503,
          headers,
          contentType: "application/json",
          body: JSON.stringify(
            sessionReq
              ? {
                  user: { id: "story-browser-user", email: "story@invalid.example", twoFactorEnabled: false },
                  session: { token: "story-token", expiresAt: new Date(Date.now() + 3600_000).toISOString() },
                }
              : { error: "workspace_unavailable", message: "No remote persistence in this isolated fixture" },
          ),
        });
        return;
      }
      if (u.pathname === "/api/gen") {
        generation.push({ headers: r.headers(), body: r.postData() });
        if (replies.length)
          await r.respond({ status: 200, headers, contentType: "text/plain", body: JSON.stringify(replies.shift()) });
        else held.push(r);
        return;
      }
      if (u.pathname === "/api/operations/cancel") {
        await r.respond({
          status: 200,
          headers,
          contentType: "application/json",
          body: JSON.stringify({
            ok: true,
            state: "canceled",
            billing_state: "released",
            billing_pending: false,
            operation_id: JSON.parse(r.postData()).operation_id,
          }),
        });
        return;
      }
      if (u.pathname === "/api/operations/status") {
        await r.respond({
          status: 200,
          headers,
          contentType: "application/json",
          body: JSON.stringify({ operations: [] }),
        });
        return;
      }
      await r.abort("blockedbyclient");
    } catch (e) {
      errors.push("interception: " + e.message);
    }
  });
  await page.goto(base + "/login", { waitUntil: "networkidle2" });
  await page.evaluate(() => {
    localStorage.setItem(
      "gr_session",
      JSON.stringify({
        access_token: "isolated-token",
        user_id: "story-browser-user",
        email: "story@invalid.example",
        expires_at: Math.floor(Date.now() / 1000) + 3600,
      }),
    );
    localStorage.setItem("gr_owner", JSON.stringify({ uid: "story-browser-user", hydrated: true }));
    localStorage.setItem("gr_lang", "zh");
  });
  await page.goto(base + "/app/stories", { waitUntil: "networkidle2" });
  await page.evaluate(
    async ({ source, story }) => {
      const m = await import("/src/data/store.ts");
      m.replaceWorkspace({
        ...m.getWorkspace(),
        stories: [story],
        storyImports: [],
        resumeSets: [],
        resumeVersions: [],
        activeSetId: undefined,
        touched: true,
      });
      m.initializeBaseResume(source, { name: "虚构审阅简历" });
    },
    { source, story: story() },
  );
  await page.waitForSelector(".storymem");
  await check("真实页面提取：别名归一、同批去重、候选与来源可核对", async () => {
    replies.push({
      stories: [
        story({ org: "星澜科技（Xinglan）" }),
        story({ id: "raw-new", title: "需求复核", facts: [second], metrics: [] }),
        story({ id: "duplicate", title: "需求复核", facts: [second], metrics: [] }),
      ],
    });
    await click("新增经历");
    await page.waitForSelector(".story-import-dialog");
    await click("开始提取", ".story-import-dialog button");
    await page.waitForSelector(".story-candidate");
    assert.equal((await page.$$(".story-candidate")).length, 2);
    assert.equal(
      (await page.$$(".story-import-dialog input:not([type=checkbox]),.story-import-dialog textarea")).length,
      0,
      "Review starts as reading, not an editing form",
    );
    assert.equal(await page.$$eval(".story-candidate input:checked", (e) => e.length), 1);
    const identity = await page.evaluate(
      async () => (await import("/src/lib/runs.ts")).getRun("extract-stories").operationId,
    );
    assert.equal(generation[0].headers["x-greenroom-operation-id"], identity);
    assert.equal(generation[0].headers["x-greenroom-user-operation-id"], identity);
  });
  await check("关闭和刷新恢复同一批候选，不重复模型调用", async () => {
    await click("稍后处理", ".story-import-dialog button");
    await click("新增经历");
    await page.waitForSelector(".story-candidate");
    await page.reload({ waitUntil: "networkidle2" });
    await click("新增经历");
    await page.waitForSelector(".story-candidate");
    assert.equal(generation.length, 1);
  });
  await check("桌面与候选界面自动可访问性", async () => {
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.allSettled(
        document
          .querySelector("[role=dialog]")
          .getAnimations({ subtree: true })
          .map((a) => a.finished),
      );
    });
    await page.addScriptTag({ path: req.resolve("axe-core") });
    const issues = await page.evaluate(async () => {
      const r = await axe.run(document.querySelector("[role=dialog]"), {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa"] },
      });
      return r.violations.map((v) => ({
        id: v.id,
        nodes: v.nodes.map((n) => ({ target: n.target, summary: n.failureSummary })),
      }));
    });
    await writeFile(resolve(out, "axe.json"), JSON.stringify(issues, null, 2));
    assert.deepEqual(issues, []);
    await page.screenshot({ path: resolve(out, "desktop.png") });
    assert.ok(
      await page.$eval(
        "[role=dialog]",
        (e) => e.getBoundingClientRect().width >= 700 && e.getBoundingClientRect().width <= 800,
      ),
    );
  });
  await check("390px 窄屏、详情返回与矮屏动作可达", async () => {
    await page.setViewport({ width: 390, height: 844 });
    await page.screenshot({ path: resolve(out, "mobile-list.png") });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await page.$eval(".story-candidate-open", (e) => e.click());
    await page.waitForSelector(".story-candidate-detail");
    await page.screenshot({ path: resolve(out, "mobile-detail.png") });
    await click("编辑内容");
    await page.waitForSelector(".story-edit-dialog");
    assert.ok((await page.$$(".story-edit-dialog textarea")).length > 0);
    await click("取消", ".story-edit-dialog button");
    await page.waitForSelector(".story-edit-dialog", { hidden: true });
    await page.$eval(".story-candidate-open[aria-expanded=true]", (e) => e.click());
    await page.setViewport({ width: 844, height: 390 });
    const box = await page.$eval(".story-import-dialog .dlg-foot", (e) => e.getBoundingClientRect().toJSON());
    assert.ok(box.bottom <= 390 && box.top >= 0);
    await page.screenshot({ path: resolve(out, "short.png") });
    await page.setViewport({ width: 1440, height: 1000 });
    await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
    await page.screenshot({ path: resolve(out, "dark.png") });
    await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
  });
  await check("确认一次写入、原任务回执与撤销，再次提交不造重复", async () => {
    await click("确认保存 1 条", ".story-import-dialog button");
    await page.waitForFunction(() =>
      document.querySelector(".story-import-empty")?.textContent.includes("已新增 1 条"),
    );
    const rows = await page.evaluate(async () => (await import("/src/data/store.ts")).getWorkspace().stories);
    assert.equal(rows.length, 2);
    assert.equal(new Set(rows.map((r) => r.id)).size, 2);
    assert.ok(
      await page.evaluate(async () => {
        const c = (await import("/src/data/chat.ts")).getChat();
        return c.threads.some((t) => t.msgs.some((m) => m.text?.includes("已新增 1 条、补充 0 条")));
      }),
    );
    await click("撤销", ".story-import-dialog button");
    assert.equal(
      await page.evaluate(async () => (await import("/src/data/store.ts")).getWorkspace().stories.length),
      1,
    );
  });
  await check("确认回执不覆盖同一助手回复中的其他任务", async () => {
    const preserved = await page.evaluate(async () => {
      const chat = await import("/src/data/chat.ts");
      const store = await import("/src/data/store.ts");
      const service = await import("/src/lib/story-import.ts");
      const draft = store.getWorkspace().storyImports[0];
      const threadId = draft.conversation.threadId;
      const msgId = chat.addMsg(threadId, {
        role: "assistant",
        text: "另一项任务的结果必须保留。",
        steps: [
          {
            id: "fixture-step",
            callId: "fixture-call",
            attempt: 1,
            startedAt: new Date().toISOString(),
            tool: "extract_stories",
            label: "整理经历",
            state: "done",
          },
        ],
      });
      service.publishStoryImportReceipt(
        { ...draft, conversation: { threadId, msgId, callId: "fixture-call" } },
        () => "这批经历的回执",
      );
      const msg = chat
        .getChat()
        .threads.find((t) => t.id === threadId)
        .msgs.find((m) => m.id === msgId);
      return { text: msg.text, detail: msg.steps[0].detail, sub: msg.links[0].sub };
    });
    assert.equal(preserved.text, "另一项任务的结果必须保留。");
    assert.equal(preserved.detail, "这批经历的回执");
    assert.equal(preserved.sub, "这批经历的回执");
  });
  await check("运行中关闭可继续，停止提取则终止请求且不接收迟到结果", async () => {
    await click("再次整理", ".story-import-dialog button");
    const pending = page.waitForRequest((r) => new URL(r.url()).pathname === "/api/gen" && r.method() === "POST");
    await click("开始提取", ".story-import-dialog button");
    await pending;
    await click("关闭，后台继续", ".story-import-dialog button");
    assert.equal(
      await page.evaluate(async () => (await import("/src/lib/runs.ts")).getRun("extract-stories").phase),
      "running",
    );
    await click("新增经历");
    await click("停止提取", ".story-import-dialog button");
    await page.waitForFunction(
      async () => (await import("/src/lib/runs.ts")).getRun("extract-stories").phase !== "running",
    );
    assert.equal(
      await page.evaluate(async () => (await import("/src/data/store.ts")).getWorkspace().stories.length),
      1,
    );
    for (const r of held.splice(0)) {
      try {
        await r.respond({
          status: 200,
          headers,
          contentType: "text/plain",
          body: JSON.stringify({ stories: [story({ title: "迟到内容" })] }),
        });
      } catch {}
    }
  });
  await check("收起的经历不再含有可聚焦的隐藏操作", async () => {
    await page.keyboard.press("Escape");
    await page.waitForSelector(".story-import-dialog", { hidden: true });
    await page.evaluate(() => document.querySelectorAll(".sitem-head[aria-expanded=true]").forEach((e) => e.click()));
    await page.focus(".sitem-head");
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => !!document.activeElement.closest("[aria-hidden=true]")), false);
    await page.addScriptTag({ path: req.resolve("axe-core") });
    const issues = await page.evaluate(async () => {
      const r = await axe.run(document.querySelector(".storymem"), {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa"] },
      });
      return r.violations.map((v) => v.id);
    });
    assert.deepEqual(issues, []);
  });
  await check("六条真实结构候选的阅读版式与共享状态组件", async () => {
    const extras = [
      story({
        title: "海外内容测试流程",
        org: "北辰游戏（Northern Game）国际化项目部",
        period: "2024.08 - 2025.07",
        facts: ["建立内容风险复核流程，统一海外版本验收标准。"],
        metrics: [],
      }),
      story({
        title: "预测产品从零到一",
        org: "远屿科技",
        period: "2026.04 - 至今",
        facts: ["参与产品方向制定，完成需求研究与首版产品验收。"],
        metrics: [],
      }),
      story({ title: "长尾资产专项改造", facts: ["重新梳理存量内容，明确实验指标与上线验收口径。"], metrics: [] }),
      story({
        title: "战略研究与数字化规划",
        org: "观澜咨询公司（Guanlan）东京办公室",
        period: "2022.03 - 2022.07",
        facts: ["协助梳理业务数据，完成数字化转型项目的分析材料。"],
        metrics: [],
      }),
    ];
    const material =
      source +
      "\n" +
      extras.map((s) => s.org + "\n" + s.period + "\n" + s.title + "\n" + s.facts.join("\n")).join("\n");
    await page.evaluate(async (text) => (await import("/src/data/store.ts")).setResumeText(text), material);
    replies.push({ stories: [story(), story({ title: "需求复核", facts: [second], metrics: [] }), ...extras] });
    await click("新增经历");
    await click("开始提取", ".story-import-dialog button");
    await page.waitForFunction(() => document.querySelectorAll(".story-candidate").length === 6);
    await page.setViewport({ width: 1440, height: 1000 });
    await page.screenshot({ path: resolve(out, "desktop.png") });
    await page.setViewport({ width: 390, height: 844 });
    await page.screenshot({ path: resolve(out, "mobile-list.png") });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  });
  assert.deepEqual(errors, []);
  await writeFile(
    resolve(out, "results.json"),
    JSON.stringify({ groups: results, generationCalls: generation.length, errors }, null, 2),
  );
  console.log(`Story browser: ${results.length} groups passed. All hosted traffic intercepted.`);
} catch (e) {
  if (page) {
    await page.screenshot({ path: resolve(out, "failure.png") });
    await writeFile(resolve(out, "failure.txt"), e.stack + "\n" + (await page.$eval("body", (e) => e.innerText)));
  }
  throw e;
} finally {
  await browser?.close();
  await server.close();
  await rm(temp, { recursive: true, force: true });
}
