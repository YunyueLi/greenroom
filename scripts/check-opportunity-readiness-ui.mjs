#!/usr/bin/env node
/* 机会材料门槛的真实界面卡口。
 *
 * 管线、简历工作室、模拟面试和实战助手必须认同同一批未关闭机会；后两者不能把
 * 材料不足的机会静默藏掉，也不能让人带着不完整材料开始。这里用一个已登录的隔离
 * 工作区同时铺出“可开始 / 缺面试题 / 缺招聘信息”三种状态，逐屏验证真实 DOM 与跳转。
 */
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const req = createRequire(join(ROOT, "app-v2", "package.json"));
const puppeteer = (await import(pathToFileURL(req.resolve("puppeteer-core")).href)).default;
const argv = process.argv.slice(2);
const arg = (key) => {
  const index = argv.indexOf(key);
  return index >= 0 ? argv[index + 1] : null;
};
const BASE = arg("--base") ?? process.env.GR_BASE ?? "http://127.0.0.1:5347";
const ANSWER_SCREENSHOT = arg("--answer-screenshot");
const PANEL_SCREENSHOT = arg("--panel-screenshot");

const failures = [];
let checks = 0;
function ok(value, message, detail = "") {
  checks += 1;
  console.log(`${value ? "  ✓" : "  ✗"} ${message}${detail ? `　${detail}` : ""}`);
  if (!value) failures.push(message);
}

const browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9222", defaultViewport: null });
const context = (await browser.createBrowserContext?.()) ?? null;
const page = await (context ?? browser).newPage();
await page.setViewport({ width: 1280, height: 900 });
let answerRequests = 0;
await page.setRequestInterception(true);
page.on("request", (request) => {
  const pathname = new URL(request.url()).pathname;
  if (request.method() === "OPTIONS" && pathname === "/api/answer") {
    void request.respond({
      status: 204,
      headers: {
        "access-control-allow-origin": new URL(BASE).origin,
        "access-control-allow-methods": "POST, OPTIONS",
        "access-control-allow-headers": "authorization, content-type",
      },
    });
    return;
  }
  if (request.method() === "POST" && pathname === "/api/answer") {
    answerRequests += 1;
    void request.respond({
      status: 200,
      contentType: "text/plain; charset=utf-8",
      headers: { "access-control-allow-origin": new URL(BASE).origin },
      body: "【这么起】我先用一个真实项目说明。\n- 我先明确目标与约束。\n- 再用数据验证方案，并推动跨团队落地。",
    });
    return;
  }
  void request.continue();
});
page.on("pageerror", (error) => {
  console.error(`  ! 页面报错：${error.stack ?? error.message}`);
  failures.push(`页面报错：${error.message}`);
});

async function seed() {
  await page.goto(`${BASE}/icon.svg`, { waitUntil: "load", timeout: 45000 });
  await page.evaluate(async () => {
    const uid = "opportunity-readiness-check";
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const payload = btoa(JSON.stringify({ sub: uid, email: "readiness@example.test", exp, aal: "aal2" }))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");
    const session = { access_token: `e30.${payload}.test`, user_id: uid, email: "readiness@example.test", expires_at: exp };
    const demo = await import("/src/data/demo.ts");
    const source = demo.opportunities;
    const requirement = source.find((item) => item.requirements?.length)?.requirements ?? [
      { requirement: "能够独立负责产品规划", weight: "must", status: "match", evidence: "有完整项目经验" },
    ];
    const question = source.find((item) => item.questions?.length)?.questions ?? [
      { question: "请介绍一次复杂项目决策。", why: "验证结构化判断", answer: "" },
    ];
    const jd = "负责产品规划、用户研究、需求分析与跨团队协作，持续跟踪关键指标并推动产品迭代，对业务结果负责。";
    const base = (index, patch) => ({
      ...source[index % source.length],
      sample: false,
      stage: "matched",
      jd,
      requirements: requirement,
      questions: question,
      ...patch,
    });
    const opportunities = [
      base(0, { id: "ready", company: "星澜科技", role: "高级产品经理" }),
      base(1, { id: "needs-questions", company: "远屿资本", role: "平台产品经理", questions: [] }),
      base(2, { id: "needs-jd", company: "云汀智能", role: "AI 产品经理", jd: "", requirements: [], questions: [] }),
      base(3, { id: "closed", company: "已关闭机会", role: "不应出现在准备列表", stage: "closed" }),
    ];
    localStorage.clear();
    localStorage.setItem("gr_lang", "zh");
    localStorage.setItem("gr_ai", "0");
    localStorage.setItem("gr_session", JSON.stringify(session));
    localStorage.setItem("gr_owner", JSON.stringify({ uid, hydrated: true }));
    localStorage.setItem(
      "gr_workspace",
      JSON.stringify({
        v: 2,
        savedAt: new Date().toISOString(),
        opportunities,
        stories: [],
        bullets: {},
        resumeText:
          "林一帆\n产品经理　上海　linyifan@example.com\n\n工作经历\n星澜科技｜高级产品经理｜平台组｜上海｜2023.04 - 至今\n- 负责产品规划与跨团队交付，推动核心流程效率提升。",
        touched: true,
      }),
    );
  });
}

async function open(path) {
  await page.goto(BASE + path, { waitUntil: "networkidle2", timeout: 45000 });
  await page.waitForSelector(".shell", { timeout: 15000 });
}

async function pickerState() {
  return page.$$eval(".ls-opp", (nodes) =>
    nodes.map((node) => ({
      text: (node.textContent ?? "").replace(/\s+/g, " ").trim(),
      pressed: node.getAttribute("aria-pressed"),
      label: node.getAttribute("aria-label"),
    })),
  );
}

async function clickOpportunity(company) {
  const buttons = await page.$$(".ls-opp");
  for (const button of buttons) {
    const text = await button.evaluate((node) => node.textContent ?? "");
    if (text.includes(company)) {
      await button.click();
      return true;
    }
  }
  return false;
}

async function clickButton(label) {
  const buttons = await page.$$("button");
  for (const button of buttons) {
    const text = await button.evaluate((node) => (node.textContent ?? "").replace(/\s+/g, " ").trim());
    if (text === label) {
      await button.click();
      return true;
    }
  }
  return false;
}

try {
  await seed();

  console.log("\n一、模拟面试不隐藏材料不足的机会");
  await open("/app/mock");
  let opportunities = await pickerState();
  ok(opportunities.length === 3, "模拟面试列出全部三条未关闭机会", String(opportunities.length));
  ok(opportunities.every((item) => !item.text.includes("已关闭机会")), "关闭机会不会混入准备列表");
  ok(await clickOpportunity("远屿资本"), "可选择缺少面试题的机会");
  await page.waitForFunction(() => document.querySelector(".opp-readiness")?.textContent?.includes("需要准备面试问题"));
  const mockGap = await page.$eval(".opp-readiness", (node) => node.textContent ?? "");
  ok(mockGap.includes("需要准备面试问题"), "缺口使用专业、明确的材料文案");
  const mockStartDisabled = await page.$eval(".mw-launch .btn-primary", (button) => button.hasAttribute("disabled"));
  ok(mockStartDisabled, "材料不足时不能开始模拟面试");

  console.log("\n二、实时助手使用同一机会池，但不强制要求面试题");
  await open("/app/live");
  opportunities = await pickerState();
  ok(opportunities.length === 3, "实时助手列出同一批三条未关闭机会", String(opportunities.length));
  ok(await clickOpportunity("远屿资本"), "实时助手可选择同一条机会");
  await page.waitForFunction(() => document.querySelector(".opp-readiness")?.textContent?.includes("面试材料已就绪"));
  const liveReady = await page.$eval(".opp-readiness", (node) => node.textContent ?? "");
  ok(liveReady.includes("面试材料已就绪"), "实时助手不把面试题误设为硬门槛");
  const readyStatus = await page.$eval(".lo-launch .lo-armed", (node) => node.textContent ?? "");
  ok(readyStatus.includes("准备就绪"), "底部状态只在必需材料齐全时显示准备就绪");

  console.log("\n三、标题栏可拖动浮层，透明度滑杆只调整玻璃背景");
  ok(await clickButton("启动实时助手"), "可从材料就绪的机会启动实时助手");
  await page.waitForSelector(".live-root.live-collapsed", { timeout: 10000 });
  await page.click(".live-root .live-x");
  await page.waitForSelector(".live-root.live-answer", { timeout: 10000 });
  // 等展开动效落定后再取坐标，避免把正常的入场位移误判为滑杆拖动。
  await new Promise((resolve) => setTimeout(resolve, 400));
  await page.type(".live-askbar-in", "请介绍一次你负责的复杂项目。");
  ok(await clickButton("生成建议回答"), "手动问题旁始终有明确的生成建议回答入口");
  await page.waitForSelector(".live-q-generate:not(:disabled)", { timeout: 10000 });
  const generatedAnswer = await page.evaluate(() => ({
    question: document.querySelector(".live-q-text")?.textContent ?? "",
    action: document.querySelector(".live-q-generate")?.textContent?.replace(/\s+/g, " ").trim() ?? "",
    manualBar: !!document.querySelector(".live-askbar"),
  }));
  ok(
    generatedAnswer.question.includes("复杂项目") && generatedAnswer.action === "重新生成" && !generatedAnswer.manualBar,
    "生成后主操作原位变为重新生成，空输入栏不再占据提词空间",
    JSON.stringify(generatedAnswer),
  );
  await page.click(".live-q-generate");
  await page.waitForSelector(".live-q-generate:not(:disabled)", { timeout: 10000 });
  ok(answerRequests === 2, "重新生成会真实发起当前问题的新请求", String(answerRequests));
  if (ANSWER_SCREENSHOT) await page.screenshot({ path: ANSWER_SCREENSHOT });

  const canDetachPrompter = await page.evaluate(() => "documentPictureInPicture" in window);
  if (canDetachPrompter) {
    await page.click('button[aria-label="打开置顶提词窗"]');
    await page.waitForFunction(() => {
      const root = document.querySelector(".live-root");
      return root?.hasAttribute("hidden") && root.getAttribute("data-prompter-detached") === "1";
    });
    ok(
      await page.$eval(".live-root", (node) => node.hasAttribute("hidden")),
      "置顶提词窗打开后，应用内浮层自动隐藏",
    );
    await page.evaluate(() => window.documentPictureInPicture?.window?.close());
    await page.waitForFunction(() => {
      const root = document.querySelector(".live-root");
      return root && !root.hasAttribute("hidden") && !root.hasAttribute("data-prompter-detached");
    });
    ok(true, "关闭置顶提词窗后，应用内浮层原位恢复");
  }

  const slider = await page.$('.live-opacity input[type="range"]');
  const sliderBox = await slider?.boundingBox();
  const overlayBefore = await page.$eval(".live-root", (node) => {
    const rect = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    return { x: rect.x, y: rect.y, glass: style.getPropertyValue("--live-glass").trim(), opacity: style.opacity };
  });
  if (slider && sliderBox) {
    await page.mouse.move(sliderBox.x + sliderBox.width * 0.82, sliderBox.y + sliderBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(sliderBox.x + sliderBox.width * 0.28, sliderBox.y + sliderBox.height / 2, { steps: 8 });
    await page.mouse.up();
  }
  const sliderResult = await page.evaluate(() => {
    const root = document.querySelector(".live-root");
    const range = document.querySelector('.live-opacity input[type="range"]');
    const rect = root?.getBoundingClientRect();
    const style = root ? getComputedStyle(root) : null;
    return {
      value: range instanceof HTMLInputElement ? Number(range.value) : null,
      x: rect?.x ?? null,
      y: rect?.y ?? null,
      glass: style?.getPropertyValue("--live-glass").trim() ?? "",
      opacity: style?.opacity ?? "",
    };
  });
  ok(
    (sliderResult.value ?? 100) < 72 && sliderResult.glass !== overlayBefore.glass && sliderResult.opacity === "1",
    "拖动滑杆只改变玻璃背景，文字与控件保持完整不透明度",
    JSON.stringify({ before: overlayBefore, after: sliderResult }),
  );
  ok(
    sliderResult.x !== null &&
      sliderResult.y !== null &&
      Math.abs(sliderResult.x - overlayBefore.x) < 1 &&
      Math.abs(sliderResult.y - overlayBefore.y) < 1,
    "拖动滑杆不会改变浮层位置",
    JSON.stringify({ before: overlayBefore, after: sliderResult }),
  );
  await page.$eval('.live-opacity input[type="range"]', (range) => {
    if (!(range instanceof HTMLInputElement)) return;
    range.value = "72";
    range.dispatchEvent(new Event("input", { bubbles: true }));
    range.dispatchEvent(new Event("change", { bubbles: true }));
  });

  const answerDrag = await page.$(".live-head-main.live-drag-surface");
  const answerDragBox = await answerDrag?.boundingBox();
  const answerBefore = { x: sliderResult.x, y: sliderResult.y };
  if (answerDragBox) {
    await page.mouse.move(answerDragBox.x + answerDragBox.width * 0.45, answerDragBox.y + answerDragBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(answerDragBox.x + answerDragBox.width * 0.45 - 110, answerDragBox.y + answerDragBox.height / 2 - 70, { steps: 10 });
    await page.mouse.up();
  }
  const answerAfter = await page.$eval(".live-root", (node) => {
    const rect = node.getBoundingClientRect();
    return { x: rect.x, y: rect.y };
  });
  ok(
    answerBefore.x !== null &&
      answerBefore.y !== null &&
      Math.hypot(answerAfter.x - answerBefore.x, answerAfter.y - answerBefore.y) > 80,
    "拖动回答卡标题栏空白区域会移动浮层",
    JSON.stringify({ before: answerBefore, after: answerAfter }),
  );

  await page.click('button[aria-label="展开实时面板"]');
  await page.waitForSelector(".live-root.live-cockpit", { timeout: 10000 });
  await new Promise((resolve) => setTimeout(resolve, 400));
  const sourcesDefault = await page.evaluate(() => {
    const grid = document.querySelector(".cockpit-grid");
    const toggle = document.querySelector(".cockpit-sources-toggle");
    return {
      columns: grid ? getComputedStyle(grid).gridTemplateColumns.split(" ").filter(Boolean).length : 0,
      rail: !!document.querySelector(".cockpit-memory"),
      expanded: toggle?.getAttribute("aria-expanded"),
      label: toggle?.textContent?.replace(/\s+/g, " ").trim() ?? "",
    };
  });
  ok(
    sourcesDefault.columns === 2 && !sourcesDefault.rail && sourcesDefault.expanded === "false",
    "实时面板默认只保留转写与建议回答两栏",
    JSON.stringify(sourcesDefault),
  );
  ok(sourcesDefault.label.includes("回答依据"), "回答依据保留为清晰的按需展开入口", sourcesDefault.label);
  if (PANEL_SCREENSHOT) await page.screenshot({ path: PANEL_SCREENSHOT });
  await page.click(".cockpit-sources-toggle");
  await page.waitForSelector(".cockpit-memory", { timeout: 10000 });
  const sourcesOpen = await page.evaluate(() => {
    const grid = document.querySelector(".cockpit-grid");
    return {
      columns: grid ? getComputedStyle(grid).gridTemplateColumns.split(" ").filter(Boolean).length : 0,
      expanded: document.querySelector(".cockpit-sources-toggle")?.getAttribute("aria-expanded"),
    };
  });
  ok(sourcesOpen.columns === 3 && sourcesOpen.expanded === "true", "需要时可展开完整回答依据", JSON.stringify(sourcesOpen));
  await page.click(".cockpit-sources-toggle");
  await page.waitForSelector(".cockpit-memory", { hidden: true, timeout: 10000 });

  await page.evaluate(async () => {
    const live = await import("/src/live/session-store.ts");
    live.pushQuestion("你如何推动跨团队协作？", false);
    live.finishAnswer("【这么起】我会先对齐共同目标。\n- 明确责任边界。\n- 用固定节奏同步风险。");
    live.pushQuestion("最终结果如何？", false);
    live.finishAnswer("【这么起】结果按计划交付。\n- 核心流程效率得到提升。");
  });
  await page.waitForSelector(".cockpit-answer .live-history");
  const historyClosed = await page.$eval(".cockpit-answer .live-history", (node) => ({
    open: node.hasAttribute("open"),
    label: node.querySelector(":scope > summary")?.textContent?.replace(/\s+/g, " ").trim() ?? "",
  }));
  ok(!historyClosed.open && historyClosed.label.includes("2 轮问答"), "历史问答默认收起并显示轮数", JSON.stringify(historyClosed));
  await page.click(".cockpit-answer .live-history > summary");
  const historyRows = await page.$$eval(".cockpit-answer .live-history-item", (nodes) => nodes.map((node) => ({
    open: node.hasAttribute("open"),
    answerVisible: !!node.querySelector(".live-history-answer")?.getClientRects().length,
  })));
  ok(historyRows.length === 2 && historyRows.every((row) => !row.open && !row.answerVisible), "展开历史后仍只显示每轮问题摘要", JSON.stringify(historyRows));
  await page.click(".cockpit-answer .live-history-item > summary");
  const firstHistoryOpen = await page.$eval(".cockpit-answer .live-history-item", (node) => ({
    open: node.hasAttribute("open"),
    answerVisible: !!node.querySelector(".live-history-answer")?.getClientRects().length,
  }));
  ok(firstHistoryOpen.open && firstHistoryOpen.answerVisible, "只展开用户选中的一轮回答", JSON.stringify(firstHistoryOpen));

  const cockpitBefore = await page.$eval(".live-root", (node) => {
    const rect = node.getBoundingClientRect();
    return { x: rect.x, y: rect.y };
  });
  const cockpitDrag = await page.$(".cockpit-head-main.live-drag-surface");
  const cockpitDragBox = await cockpitDrag?.boundingBox();
  if (cockpitDragBox) {
    await page.mouse.move(cockpitDragBox.x + cockpitDragBox.width * 0.5, cockpitDragBox.y + cockpitDragBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(cockpitDragBox.x + cockpitDragBox.width * 0.5 + 100, cockpitDragBox.y + cockpitDragBox.height / 2 + 60, { steps: 10 });
    await page.mouse.up();
  }
  const cockpitAfter = await page.$eval(".live-root", (node) => {
    const rect = node.getBoundingClientRect();
    return { x: rect.x, y: rect.y };
  });
  ok(
    Math.hypot(cockpitAfter.x - cockpitBefore.x, cockpitAfter.y - cockpitBefore.y) > 70,
    "拖动实时面板标题栏空白区域会移动整个面板",
    JSON.stringify({ before: cockpitBefore, after: cockpitAfter }),
  );

  await page.click(".live-hbtn-end");
  await page.waitForSelector(".live-root", { hidden: true, timeout: 10000 });

  console.log("\n四、缺口直接回到同一条机会补充材料");
  ok(await clickOpportunity("云汀智能"), "可选择招聘信息不完整的机会");
  await page.waitForFunction(() => document.querySelector(".opp-readiness")?.textContent?.includes("需要完整的职位描述"));
  const liveGap = await page.$eval(".opp-readiness", (node) => node.textContent ?? "");
  ok(liveGap.includes("需要完整的职位描述") && liveGap.includes("需要完成岗位要求分析"), "一次说明全部真实缺口");
  const blockedStatus = await page.$eval(".lo-launch .lo-armed", (node) => node.textContent ?? "");
  ok(blockedStatus.includes("暂未就绪"), "材料不完整时底部明确显示暂未就绪");
  ok(await clickButton("补充职位描述"), "提供就近的补全入口");
  await page.waitForSelector(".dlg-gen", { timeout: 10000 });
  const editState = await page.evaluate(() => ({
    path: location.pathname,
    edit: new URLSearchParams(location.search).get("edit"),
    values: Array.from(document.querySelectorAll(".dlg-gen input")).map((input) => input.value),
    title: document.querySelector(".dlg-title")?.textContent ?? "",
  }));
  ok(editState.path === "/app/pipeline" && editState.edit === "needs-jd", "补全入口保持机会身份，不新建重复机会");
  ok(editState.values.includes("云汀智能") && editState.values.includes("AI 产品经理"), "编辑页预填原公司的机会信息");
  ok(editState.title.includes("补充机会材料"), "编辑标题说明当前任务，而非暴露实现");

  console.log("\n五、移动端仍以完整列表与上下文状态呈现");
  await page.setViewport({ width: 390, height: 844 });
  await open("/app/mock");
  const mobile = await page.evaluate(() => ({
    width: innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    count: document.querySelectorAll(".ls-opp").length,
    rows: Array.from(document.querySelectorAll(".ls-opp")).map((node) => Math.round(node.getBoundingClientRect().width)),
  }));
  ok(mobile.width === mobile.scrollWidth, "390 像素宽没有页面横向溢出", JSON.stringify(mobile));
  ok(mobile.count === 3 && mobile.rows.every((width) => width > 300), "移动端机会纵向占满可用宽度");
} finally {
  await page.close();
  await context?.close?.();
}

if (failures.length) {
  console.error(`\n机会材料界面：${failures.length} 处不对（共 ${checks} 条断言）`);
  for (const failure of failures) console.error(`  · ${failure}`);
  await browser.disconnect();
  process.exit(1);
}
console.log(`\n机会材料界面检查通过：${checks} 条断言。`);
await browser.disconnect();
