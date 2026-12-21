#!/usr/bin/env node
/* ============================================================================
   对话那一屏的验收
   ----------------------------------------------------------------------------
   这一块是 2026.08.09 改动最大的地方，也已经坏过一次——「提问钉在视线上沿」
   那段把高度既放进依赖又在里面改，回复流式长出来时两边互相追，React 判定更新
   不收敛，第二轮长回复整屏掉进错误页。指挥台和右侧助手共用这个组件，所以在哪儿
   聊两轮都会崩。那种问题看代码看不出来，只有真发两轮话才撞得到。

   所以对话闭环依然走「真发话、真等它答完」；不需要模型随机性的 DOM
   顺序和几何契约，另用可控的本地对话状态验证：
   · 空屏的位置照 ChatGPT 实测的比例：招呼三成、输入框中心四成半、整块中心四成一
   · 空屏的顺序是招呼、日期、输入框、建议——建议在输入框下面
   · 聊过之后开新对话，空屏还是原样（钉住用的尾部留白要归零，不然会把空屏撑开）
   · 底纹和助手栏是同一份
   · 发出去之后自己那句钉在视线上沿，答完仍然在那儿
   · 连发两轮、第二轮要一段长回复，不许崩
   · 指挥台不同时画两份对话
   · 顶栏能换对话、能开新对话
   · 生成中的空步骤、执行记录、Plan 和正文有稳定顺序，正文增长不推动上方过程
   · 完成后过程默认收起，Plan 常驻，手动展开仍能看改动和撤销

   真发两轮消息需要已登录的托管服务会话，并显式设置 GR_LIVE_CHAT=1。
   默认只跑确定性界面回归；历史 BYOK 密钥已经退役，不再作为登录凭据。

   跑法：先起开发服务器（localhost:5347），再 node scripts/check-chat.mjs
   ============================================================================ */

import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const req = createRequire(join(ROOT, "app-v2", "package.json"));
const puppeteer = (await import(pathToFileURL(req.resolve("puppeteer-core")).href)).default;
const BASE = process.env.GR_BASE || "http://localhost:5347";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LIVE_CHAT = process.env.GR_LIVE_CHAT === "1";

let browser;
let own = false;
if (process.env.GR_ISOLATED_BROWSER !== "1") {
  try {
    browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9222", defaultViewport: null });
  } catch {
    browser = null;
  }
}
if (!browser) {
  browser = await puppeteer.launch({
    executablePath: process.env.GR_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: "new",
  });
  own = true;
}
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
/* 认证边界上线后，组件回归也必须在账号内产品里跑。这里只给隔离测试浏览器放一枚
   本地、不可用于任何服务端请求的假 JWT；它不改产品代码，也不绕过 RequireAuth。
   测试结束时和其他浏览器状态一起原样恢复。 */
await page.goto(BASE + "/login", { waitUntil: "domcontentloaded" });
const STORAGE_KEYS = ["gr_chat", "gr_ai", "gr_theme", "gr_backend", "gr_prefs", "gr_session", "gr_owner", "gr_rail"];
const BACKUP = await page.evaluate((keys) => Object.fromEntries(keys.map((key) => [key, localStorage.getItem(key)])), STORAGE_KEYS);
await page.evaluate(() => {
  const uid = "00000000-0000-4000-8000-000000000001";
  const encode = (value) => btoa(JSON.stringify(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  /* aal2 让组件回归停在产品界面里；这是假会话，不会发给服务端。少了它，MFA 路由
     守卫会按生产规则去权威端点查因子，伪令牌必然被送回挑战页，后面的 DOM 断言
     测到的就全是登录页。 */
  const token = `${encode({ alg: "none", typ: "JWT" })}.${encode({ sub: uid, email: "browser-test@invalid.local", aal: "aal2", exp: Math.floor(Date.now() / 1000) + 3600 })}.test`;
  localStorage.setItem("gr_session", JSON.stringify({ access_token: token, user_id: uid, email: "browser-test@invalid.local" }));
  localStorage.setItem("gr_owner", JSON.stringify({ uid, hydrated: true }));
  localStorage.setItem("gr_rail", "1");
});
const fails = [];
const ok = (cond, msg, extra = "") => {
  console.log((cond ? "  ✓ " : "  ✗ ") + msg + (extra ? `　${extra}` : ""));
  if (!cond) fails.push(msg);
};
/* 整屏错误页是最要紧的一条，单独盯着 */
let crashed = false;
const watchCrash = async () => {
  crashed = crashed || (await page.evaluate(() => !!document.querySelector(".crash, .crash-screen") || /这一屏出错了/.test(document.body.innerText)));
};

async function fresh(dark = false) {
  await page.goto(BASE + "/app", { waitUntil: "domcontentloaded" });
  await page.evaluate(
    (d) => {
      localStorage.removeItem("gr_chat");
      localStorage.removeItem("gr_ai");
      localStorage.removeItem("gr_theme");
      localStorage.removeItem("gr_backend");
      if (d) localStorage.setItem("gr_theme", "dark");
    },
    dark
  );
  await page.goto(BASE + "/app", { waitUntil: "networkidle2" });
  await sleep(1600);
}

/* ---- 空屏 ------------------------------------------------------------------- */
console.log("空屏");
await fresh();
/* 位置这几条是照 ChatGPT 量的（2026.08.09，视口 1336×656）：招呼顶 32%、
   输入框中心 46%、招呼顶到输入框底这一块的中心 41%、招呼底到输入框顶 19 像素。
   全部按视口算，不按内容区——人看的是它在屏幕上的位置。 */
const blank = await page.evaluate(() => {
  const hwEl = document.querySelector(".hw");
  const dockEl = document.querySelector(".chat-dock");
  if (!hwEl || !dockEl) return null;
  const hw = hwEl.getBoundingClientRect();
  const dock = dockEl.getBoundingClientRect();
  const sugs = document.querySelector(".hw-sugs")?.getBoundingClientRect();
  const vh = window.innerHeight;
  const top = hw.top + parseFloat(getComputedStyle(hwEl).paddingTop);
  return {
    blank: document.querySelector(".chat")?.classList.contains("is-blank"),
    headPct: Math.round((top / vh) * 100),
    dockPct: Math.round((((dock.top + dock.bottom) / 2) / vh) * 100),
    blockPct: Math.round((((top + dock.bottom) / 2 / vh) * 100)),
    gap: Math.round(dock.top - hw.bottom + parseFloat(getComputedStyle(hwEl).paddingBottom)),
    sugsBelow: sugs ? Math.round(sugs.top - dock.bottom) : null,
    dots: !!document.querySelector(".home .dotfield-dots"),
    dockBg: getComputedStyle(document.querySelector(".chat-dock")).backgroundColor,
    sugs: document.querySelectorAll(".hw-sug").length,
    crumb: document.querySelector(".topbar-crumb")?.textContent?.trim() ?? "",
    threadHistory: !!document.querySelector(".rail .thread-history"),
    newThread: [...document.querySelectorAll(".rail .thread-history-head button")].some((b) => b.getAttribute("aria-label") === "新对话"),
  };
});
ok(!!blank?.blank, "空屏时对话那一块认得出自己是空的");
ok(blank && blank.headPct >= 28 && blank.headPct <= 37, "招呼落在视口三成的位置（ChatGPT 是 32%）", `${blank?.headPct}%`);
ok(blank && blank.dockPct >= 42 && blank.dockPct <= 51, "输入框中心在视口四成半（ChatGPT 是 46%）", `${blank?.dockPct}%`);
ok(blank && blank.blockPct >= 38 && blank.blockPct <= 45, "招呼加输入框整块的中心比几何正中高一截（ChatGPT 是 41%）", `${blank?.blockPct}%`);
ok(blank && blank.gap >= 10 && blank.gap <= 34, "招呼和输入框贴着，中间不隔别的东西（ChatGPT 是 19 像素）", `${blank?.gap} 像素`);
ok(blank && blank.sugsBelow !== null && blank.sugsBelow >= 0, "建议在输入框下面，不在上面", `离输入框底 ${blank?.sugsBelow}`);
ok(!!blank?.dots, "底纹和助手栏是同一份");
ok(blank?.dockBg === "rgba(0, 0, 0, 0)", "空屏时输入框那一格不上底色，不然会在点阵上压出一条白带", blank?.dockBg ?? "");
ok((blank?.sugs ?? 0) >= 2, "有几条能直接说出口的建议", `${blank?.sugs ?? 0} 条`);
ok(blank?.crumb === "", "桌面助手不重复显示标题栏，当前对话由侧栏承担", blank?.crumb ?? "");
ok(!!blank?.threadHistory && !!blank?.newThread, "左侧栏能换对话、能开新对话");
ok(
  await page.evaluate(() => !document.querySelector(".aip")),
  "指挥台不同时画第二份对话（整屏已经是它了）"
);

/* ---- 登录后的默认首屏 -----------------------------------------------------
   线上真实反馈：账号里已有历史时，登录后直接把最近一条旧对话铺满首屏；用户预期的
   是空白输入页，历史仍能从切换菜单进入。这里调用认证四条路径共用的生产收口函数，
   不在测试里复制“什么算助手首页”的判断。 */
console.log("\n登录后默认新对话");
const signedInHome = await page.evaluate(async () => {
  const [auth, chat] = await Promise.all([
    import("/src/lib/auth.ts"),
    import("/src/data/chat.ts"),
  ]);
  const historyId = chat.ensureThread();
  chat.addMsg(historyId, { role: "user", text: "登录前已经存在的历史对话" });
  const dest = auth.prepareAuthenticatedEntry("/app");
  const first = chat.getChat();
  const firstCurrent = first.threads.find((thread) => thread.id === first.cur);
  const beforeReplay = first.threads.length;
  auth.prepareAuthenticatedEntry("/app");
  const afterReplay = chat.getChat();
  return {
    dest,
    historyId,
    currentId: afterReplay.cur,
    currentMessages: afterReplay.threads.find((thread) => thread.id === afterReplay.cur)?.msgs.length ?? -1,
    historyKept: afterReplay.threads.some((thread) => thread.id === historyId && thread.msgs.length === 1),
    blankCreated: !!firstCurrent && firstCurrent.id !== historyId && firstCurrent.msgs.length === 0,
    beforeReplay,
    afterReplay: afterReplay.threads.length,
  };
});
await sleep(120);
ok(signedInHome.dest === "/app", "没有深链目标的登录仍进入助手首页", signedInHome.dest);
ok(signedInHome.blankCreated && signedInHome.currentMessages === 0, "登录后默认显示空白新对话");
ok(signedInHome.historyKept, "旧对话仍保留在历史里");
ok(signedInHome.beforeReplay === signedInHome.afterReplay, "同一次登录重放不堆积空线程");
ok(await page.evaluate(() => document.querySelector(".chat")?.classList.contains("is-blank")), "用户可见首屏就是空白输入页");

const deepEntry = await page.evaluate(async (historyId) => {
  const [auth, chat] = await Promise.all([
    import("/src/lib/auth.ts"),
    import("/src/data/chat.ts"),
  ]);
  chat.openThread(historyId);
  const before = chat.getChat().threads.length;
  const dest = auth.prepareAuthenticatedEntry("/app/pipeline?update=mail");
  const after = chat.getChat();
  return { dest, current: after.cur, before, after: after.threads.length };
}, signedInHome.historyId);
ok(deepEntry.dest === "/app/pipeline?update=mail", "带 next 的登录保留原任务", deepEntry.dest);
ok(deepEntry.current === signedInHome.historyId && deepEntry.before === deepEntry.after, "深链登录不擅自切换或新建对话");

/* 后续对话验收继续从空白首屏开始。 */
await page.evaluate(async () => {
  const auth = await import("/src/lib/auth.ts");
  auth.prepareAuthenticatedEntry("/app");
});
await sleep(120);

/* ---- 后台任务只有一个原位投影 -------------------------------------------
   线上事故的原始形态：同一份岗位解析同时出现在整条线程顶部的大卡、第二条助手消息、
   以及原回复的步骤里。这里按真实持久化形状喂给 Conversation，守住位置、数量、
   运行态停止入口和完成折叠四个用户可见结果。 */
console.log("\n后台任务单一投影");
await page.evaluate(() => {
  const at = new Date().toISOString();
  localStorage.setItem("gr_chat", JSON.stringify({
    v: 1,
    cur: "task-projection",
    threads: [{
      id: "task-projection",
      title: "帮我添加这个机会",
      at,
      msgs: [
        {
          id: "u-task",
          role: "user",
          text: "帮我添加这个机会\nhttps://app.mokahr.com/apply/moonshot/148506#/job/5a9f34bc-7bad-4166-b256-b9b78cd3239e",
          at,
          turnId: "task-projection-turn",
        },
        {
          id: "a-task",
          role: "assistant",
          text: "已经建好了：月之暗面 · AI 产品经理（Kimi Web 体验方向）。",
          at,
          turnId: "task-projection-turn",
          state: "interrupted",
          ms: 4200,
          steps: [
            { tool: "create_opportunity", label: "导入了岗位链接", detail: "已读取完整职位描述", state: "done", undo: { kind: "opp-add", oppId: "visual-check" } },
          ],
          links: [{ kind: "opp", id: "visual-check", label: "月之暗面", sub: "AI 产品经理（Kimi Web 体验方向）" }],
        },
      ],
    }],
    removed: {},
  }));
  localStorage.setItem("gr_prefs", JSON.stringify({ showTrace: true }));
});
await page.reload({ waitUntil: "domcontentloaded" });
const placedRun = await page.evaluate(async () => {
  const chat = await import("/src/data/chat.ts");
  /* Vite 的 HMR 会给 React 实际加载的模块追加 ?t=。测试也必须导入同一个 URL，
     否则会得到另一份内存 Map，按钮调用的就不是启动任务的那套生产运行时。 */
  const runsUrl = performance.getEntriesByType("resource")
    .find((entry) => new URL(entry.name).pathname === "/src/lib/runs.ts")?.name;
  const runs = await import(runsUrl || "/src/lib/runs.ts");
  const threadId = "task-projection";
  const msgId = "a-task";
  if (!chat.resumeInterruptedTurn(threadId, "task-projection-turn")) {
    throw new Error("fixture turn did not resume");
  }
  runs.startRun({
    key: "visual:inline-run",
    kind: "parse",
    title: "解析这份招聘信息",
    steps: ["抽取岗位事实", "对照你的材料逐条判断"],
    placement: { threadId, msgId },
    job: () => new Promise((resolve) => {
      globalThis.__finishInlineRun = resolve;
    }),
  });
  return chat.getChat().threads.find((thread) => thread.id === threadId)?.msgs.length ?? 0;
});
await sleep(500);
const liveTask = await page.evaluate(() => {
  const assistant = document.querySelector(".chat-turn.is-gr");
  const trace = assistant?.querySelector(".chat-trace");
  return {
    turns: document.querySelectorAll(".chat-turn").length,
    assistantTurns: document.querySelectorAll(".chat-turn.is-gr").length,
    detachedCards: document.querySelectorAll(".chat-runs, .agentrun").length,
    traceInsideAnswer: !!trace,
    live: !!trace?.classList.contains("is-live"),
    open: !!trace?.classList.contains("is-open"),
    cancel: [...(trace?.querySelectorAll("button") ?? [])].some((button) => button.textContent?.includes("取消")),
  };
});
ok(placedRun === 2 && liveTask.turns === 2 && liveTask.assistantTurns === 1, "统一运行时没有创建第二条助手消息", JSON.stringify(liveTask));
ok(liveTask.detachedCards === 0 && liveTask.traceInsideAnswer, "任务紧贴触发它的回复，不漂到线程顶部");
ok(liveTask.live && liveTask.open && liveTask.cancel, "后台运行时原位展开并提供停止入口");
if (process.env.GR_CHAT_SCREENSHOT) {
  await page.screenshot({ path: process.env.GR_CHAT_SCREENSHOT, fullPage: true });
}
/* 只改 CSS 视口；切换 isMobile/hasTouch 会让 Chromium 重载页面，把本次运行的
   AbortController 和完成回调一起丢掉，测到的是刷新语义而不是响应式布局。 */
await page.setViewport({ width: 390, height: 844 });
await sleep(160);
const mobileTask = await page.evaluate(() => {
  const trace = document.querySelector(".chat-turn.is-gr .chat-trace");
  const box = trace?.getBoundingClientRect();
  return {
    assistantTurns: document.querySelectorAll(".chat-turn.is-gr").length,
    detachedCards: document.querySelectorAll(".chat-runs, .agentrun").length,
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    traceInside: !!box && box.left >= 0 && box.right <= window.innerWidth,
    stop: !!trace?.querySelector(".chat-trace-stop"),
  };
});
ok(
  mobileTask.assistantTurns === 1
    && mobileTask.detachedCards === 0
    && mobileTask.overflow <= 1
    && mobileTask.traceInside
    && mobileTask.stop,
  "手机宽度下仍是一条原位活动，不溢出也不丢停止入口",
  JSON.stringify(mobileTask),
);
if (process.env.GR_CHAT_SCREENSHOT) {
  const mobilePath = process.env.GR_CHAT_SCREENSHOT.replace(/(\.[^.]+)?$/, ".mobile$1");
  await page.screenshot({ path: mobilePath, fullPage: true });
}
await page.setViewport({ width: 1440, height: 900 });
await sleep(120);

await page.evaluate(async () => {
  const chat = await import("/src/data/chat.ts");
  /* 真实路径里主 Agent 回复会先归档，runKey 子步骤随后仍可在原位完成。 */
  chat.finishTurn("task-projection", "task-projection-turn", "completed", { ms: 4200 });
  globalThis.__finishInlineRun?.("契合度与岗位要求已经更新");
});
await sleep(450);
const finishedTask = await page.evaluate(() => ({
  assistantTurns: document.querySelectorAll(".chat-turn.is-gr").length,
  detachedCards: document.querySelectorAll(".chat-runs, .agentrun").length,
  collapsed: !!document.querySelector(".chat-turn.is-gr .chat-trace:not(.is-open)"),
  visibleSteps: document.querySelectorAll(".chat-turn.is-gr .chat-trace-step").length,
  cancel: [...document.querySelectorAll(".chat-turn.is-gr .chat-trace button")].some((button) => button.textContent?.includes("取消")),
}));
ok(finishedTask.assistantTurns === 1 && finishedTask.detachedCards === 0, "完成后仍只有原来那一条助手回复");
ok(
  finishedTask.collapsed && !finishedTask.cancel && finishedTask.visibleSteps === 1,
  "完成后后台过程自动折叠，只保留真实改动与撤销",
);

const cancelPlacement = await page.evaluate(async () => {
  const chat = await import("/src/data/chat.ts");
  const runsUrl = performance.getEntriesByType("resource")
    .find((entry) => new URL(entry.name).pathname === "/src/lib/runs.ts")?.name;
  const runs = await import(runsUrl || "/src/lib/runs.ts");
  const turn = chat.beginTurn({ threadId: "task-projection", text: "取消这次后台核对" });
  const before = chat.getChat().threads.find((thread) => thread.id === "task-projection")?.msgs.length ?? 0;
  runs.startRun({
    key: "visual:cancel-run",
    kind: "parse",
    title: "可取消的后台任务",
    steps: ["重新核对岗位事实"],
    placement: { threadId: "task-projection", msgId: turn.msgId },
    job: (ctl) => new Promise((_, reject) => {
      ctl.signal.addEventListener("abort", () => reject(new Error("canceled")), { once: true });
    }),
  });
  const after = chat.getChat().threads.find((thread) => thread.id === "task-projection")?.msgs.length ?? 0;
  return { before, after, msgId: turn.msgId };
});
await sleep(120);
ok(cancelPlacement.before === cancelPlacement.after, "停止回归的后台任务也挂在触发回复内，不创建额外消息");
/* 同一会话里前一轮也有折叠后的执行记录。停止必须命中本轮的稳定 message 身份，
   不能依赖“页面上的第一个停止按钮”碰巧属于最新轮次。 */
const cancelSelector = `.chat-turn.is-gr[data-msg=${JSON.stringify(cancelPlacement.msgId)}] .chat-trace-stop`;
await page.waitForSelector(cancelSelector, { visible: true });
await page.click(cancelSelector);
await sleep(160);
const canceledTask = await page.evaluate(async () => {
  const runsUrl = performance.getEntriesByType("resource")
    .find((entry) => new URL(entry.name).pathname === "/src/lib/runs.ts")?.name;
  const runs = await import(runsUrl || "/src/lib/runs.ts");
  return {
    phase: runs.getRun("visual:cancel-run")?.phase,
    assistantTurns: document.querySelectorAll(".chat-turn.is-gr").length,
    runningSteps: document.querySelectorAll(".chat-turn.is-gr .chat-trace-step.is-running").length,
    stop: !!document.querySelector(".chat-turn.is-gr .chat-trace-stop"),
  };
});
ok(
  canceledTask.phase === "canceled" && canceledTask.assistantTurns === 2 && canceledTask.runningSteps === 0 && !canceledTask.stop,
  "原位停止真的中断统一运行，不只把按钮藏起来",
  JSON.stringify(canceledTask),
);

/* ---- 非执行标签页也能停止 -------------------------------------------------
   发起请求的标签页才有 AbortController；已经打开的同源标签页只有同步来的 running
   投影和 operationIds。用户从后者点击停止时，必须本地立即收口，并把准确父子身份
   交给服务端取消，不能静默无效。 */
console.log("\n跨标签页停止");
const crossTabThreadId = await page.evaluate(async () => {
  const chatUrl = performance.getEntriesByType("resource")
    .find((entry) => new URL(entry.name).pathname === "/src/data/chat.ts")?.name;
  const chat = await import(chatUrl || "/src/data/chat.ts");
  return chat.ensureThread();
});
const peer = await browser.newPage();
await peer.setViewport({ width: 1100, height: 760 });
await peer.goto(BASE + "/app", { waitUntil: "networkidle2" });
/* 新开账号内 /app 会按产品规则进入空白新对话；用户从会话切换器打开原会话后才会
   看到那一轮。用生产 openThread 表达这个真实前置，不在测试里篡改 cur。 */
await peer.evaluate(async (threadId) => {
  const chatUrl = performance.getEntriesByType("resource")
    .find((entry) => new URL(entry.name).pathname === "/src/data/chat.ts")?.name;
  const chat = await import(chatUrl || "/src/data/chat.ts");
  chat.openThread(threadId);
}, crossTabThreadId);
await sleep(160);
let peerCancelBody = null;
await peer.setRequestInterception(true);
peer.on("request", async (request) => {
  if (new URL(request.url()).pathname === "/api/operations/cancel") {
    if (request.method() === "OPTIONS") {
      await request.respond({
        status: 204,
        headers: {
          "access-control-allow-origin": new URL(BASE).origin,
          "access-control-allow-methods": "POST, OPTIONS",
          "access-control-allow-headers": "authorization, content-type, x-greenroom-operation-id, x-greenroom-user-operation-id",
        },
      });
      return;
    }
    peerCancelBody = JSON.parse(request.postData() || "{}");
    await request.respond({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": new URL(BASE).origin },
      body: JSON.stringify({ ok: true, state: "canceled", billing_pending: false }),
    });
    return;
  }
  await request.continue();
});
const crossTabTurn = await page.evaluate(async (threadId) => {
  const resource = (path) => performance.getEntriesByType("resource")
    .find((entry) => new URL(entry.name).pathname === path)?.name;
  const [chat, agent] = await Promise.all([
    import(resource("/src/data/chat.ts") || "/src/data/chat.ts"),
    import(resource("/src/lib/agent.ts") || "/src/lib/agent.ts"),
  ]);
  const turn = chat.beginTurn({ threadId, text: "从另一个标签页停止这一轮" });
  const parentId = `${turn.turnId}:delivery:1`;
  const operationId = `${parentId}:agent:1`;
  chat.recordTurnParentOperation(threadId, turn.turnId, parentId, "agent");
  chat.recordTurnOperation(threadId, turn.turnId, operationId);
  const controller = new AbortController();
  globalThis.__crossTabStopController = controller;
  globalThis.__crossTabStopUnregister = agent.registerTurn(
    { threadId, turnId: turn.turnId, msgId: turn.msgId, operationId: parentId },
    controller,
  );
  return { threadId, turnId: turn.turnId, msgId: turn.msgId, parentId, operationId };
}, crossTabThreadId);
await peer.waitForSelector(".chat-dock .hc-run.is-stop", { visible: true });
const peerStopStarted = performance.now();
await peer.click(".chat-dock .hc-run.is-stop");
await peer.waitForFunction(
  (msgId) => {
    const message = JSON.parse(localStorage.getItem("gr_chat") || "{}").threads
      ?.flatMap((thread) => thread.msgs || [])
      .find((item) => item.id === msgId);
    return message?.state === "canceled" && !document.querySelector(".chat-dock .hc-run.is-stop");
  },
  {},
  crossTabTurn.msgId,
);
const peerStopElapsed = performance.now() - peerStopStarted;
for (let attempt = 0; attempt < 20 && !peerCancelBody; attempt += 1) await sleep(50);
const producerAfterPeerStop = await page.evaluate(async ({ threadId, turnId, msgId }) => {
  const chatUrl = performance.getEntriesByType("resource")
    .find((entry) => new URL(entry.name).pathname === "/src/data/chat.ts")?.name;
  const chat = await import(chatUrl || "/src/data/chat.ts");
  const message = chat.getChat().threads.find((thread) => thread.id === threadId)?.msgs
    .find((item) => item.id === msgId);
  const lateAccepted = chat.appendTurnText(threadId, turnId, "停止后晚到的正文");
  return { state: message?.state, lateAccepted };
}, crossTabTurn);
ok(
  peerStopElapsed < 500
    && producerAfterPeerStop.state === "canceled"
    && !producerAfterPeerStop.lateAccepted,
  "未持有控制器的标签页也会立即停止，发起页拒绝晚到正文",
  JSON.stringify({ peerStopElapsed: Math.round(peerStopElapsed), producerAfterPeerStop }),
);
ok(
  peerCancelBody?.operation_id === crossTabTurn.operationId
    && peerCancelBody?.user_operation_id === crossTabTurn.parentId
    && peerCancelBody?.turn_id === crossTabTurn.turnId,
  "跨标签页停止向服务端提交准确 child、父操作与可见 turn 身份",
  JSON.stringify(peerCancelBody),
);
await peer.close();
await page.evaluate(() => {
  globalThis.__crossTabStopController?.abort();
  globalThis.__crossTabStopUnregister?.();
  delete globalThis.__crossTabStopController;
  delete globalThis.__crossTabStopUnregister;
});

/* ---- 用户选择必须先于执行详情 --------------------------------------------
   这是 Issue #376 的 DOM 契约，不靠 JSX 源码顺序间接证明。桌面与窄屏都用浏览器
   实际布局核对，避免 CSS order 或响应式规则把两块再次颠倒。 */
console.log("\n选择与执行详情顺序");
await page.evaluate(() => {
  const at = new Date().toISOString();
  localStorage.setItem("gr_prefs", JSON.stringify({ showTrace: true }));
  localStorage.setItem("gr_chat", JSON.stringify({
    v: 1,
    cur: "ask-before-trace",
    threads: [{
      id: "ask-before-trace",
      title: "选择下一步",
      at,
      msgs: [
        { id: "ask-user", role: "user", text: "下一步怎么做？", at },
        {
          id: "ask-assistant",
          role: "assistant",
          text: "请选择后我再继续。",
          at,
          state: "completed",
          ask: {
            question: "先处理哪一项？",
            options: [{ label: "先核对简历" }, { label: "先核对岗位" }],
          },
          steps: [
            { tool: "read_resume", label: "读取了简历", state: "done" },
            { tool: "read_opportunity", label: "读取了岗位", state: "failed", detail: "暂时未读到" },
          ],
        },
      ],
    }],
    removed: {},
  }));
});
await page.reload({ waitUntil: "networkidle2" });
const askOrder = async () => page.evaluate(() => {
  const ask = document.querySelector(".chat-turn.is-gr .chat-ask");
  const trace = document.querySelector(".chat-turn.is-gr .chat-trace");
  const turn = document.querySelector(".chat-turn.is-gr");
  return {
    domBefore: !!ask && !!trace && !!(ask.compareDocumentPosition(trace) & Node.DOCUMENT_POSITION_FOLLOWING),
    visualBefore: !!ask && !!trace && ask.getBoundingClientRect().top < trace.getBoundingClientRect().top,
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    text: turn?.textContent ?? "",
  };
});
const askDesktop = await askOrder();
ok(askDesktop.domBefore && askDesktop.visualBefore, "桌面端问题与选项在执行详情之前", JSON.stringify(askDesktop));
ok(!/read_resume|read_opportunity|create_opportunity/.test(askDesktop.text), "执行区不泄露内部工具名");
await page.setViewport({ width: 390, height: 844 });
await sleep(160);
const askMobile = await askOrder();
ok(
  askMobile.domBefore && askMobile.visualBefore && askMobile.overflow <= 1,
  "手机宽度下问题仍先于执行详情且没有横向溢出",
  JSON.stringify(askMobile),
);
await page.setViewport({ width: 1440, height: 900 });
await sleep(120);

/* ---- 失败恢复：桌面、窄屏、输入法与辅助技术 -------------------------------
   失败不是一条日志，而是用户继续原轮次的入口。这里直接喂生产 ChatMsg 形状，核对
   Credits 补充路径、正文未送达路径、role=alert、键盘输入和 390px 布局。 */
console.log("\n失败恢复的真实界面");
await page.goto(BASE + "/icon.svg", { waitUntil: "domcontentloaded" });
await page.evaluate(() => {
  const at = new Date().toISOString();
  localStorage.setItem("gr_prefs", JSON.stringify({ showTrace: true, v: 2 }));
  localStorage.setItem("gr_chat", JSON.stringify({
    v: 1,
    cur: "failure-recovery",
    threads: [{
      id: "failure-recovery",
      title: "继续失败的任务",
      at,
      msgs: [
        { id: "failure-credit-user", role: "user", text: "补充额度后继续这一轮", at, turnId: "failure-credit-turn" },
        {
          id: "failure-credit-assistant",
          role: "assistant",
          text: "已完成的步骤和正文会保留。",
          at,
          turnId: "failure-credit-turn",
          state: "failed",
          error: "gr-err:no-credits:",
          operationIds: ["failure-credit-turn:agent:1"],
          links: [{ kind: "screen", id: "/pricing", label: "补充 Credits" }],
        },
        { id: "failure-delivery-user", role: "user", text: "恢复没有完整送达的回答", at, turnId: "failure-delivery-turn" },
        {
          id: "failure-delivery-assistant",
          role: "assistant",
          text: "已经收到的部分保留在这里。",
          at,
          turnId: "failure-delivery-turn",
          state: "failed",
          error: "gr-err:private-recovery:",
          operationIds: ["failure-delivery-turn:agent:1"],
        },
      ],
    }],
    removed: {},
  }));
});
await page.goto(BASE + "/app", { waitUntil: "networkidle2" });
await sleep(500);
const failureLayout = () => page.evaluate(() => {
  const alerts = [...document.querySelectorAll(".chat-err[role='alert']")];
  const retryButtons = alerts.flatMap((alert) => [...alert.querySelectorAll("button")]);
  const credits = [...document.querySelectorAll(".chat-link")].find((button) => button.textContent?.includes("补充 Credits"));
  const inside = (element) => {
    if (!element) return false;
    const rect = element.getBoundingClientRect();
    return rect.left >= -1 && rect.right <= window.innerWidth + 1 && rect.width > 0 && rect.height > 0;
  };
  return {
    alertCount: alerts.length,
    alertText: alerts.map((alert) => alert.textContent?.trim() ?? ""),
    retryText: retryButtons.map((button) => button.textContent?.trim() ?? ""),
    retryReady: retryButtons.every((button) => !button.disabled && button.getAttribute("aria-busy") === "false"),
    creditsText: credits?.textContent?.trim() ?? "",
    allInside: alerts.every(inside) && retryButtons.every(inside) && inside(credits),
    overflow: document.documentElement.scrollWidth - window.innerWidth,
  };
});
const failureDesktop = await failureLayout();
ok(
  failureDesktop.alertCount === 2
    && failureDesktop.alertText.some((text) => text.includes("Credits 已用尽"))
    && failureDesktop.alertText.some((text) => text.includes("服务器未保留正文")),
  "额度不足与正文未送达都以明确失败提示留在原回复内",
  JSON.stringify(failureDesktop.alertText),
);
ok(
  failureDesktop.retryText.every((text) => text.includes("重试本轮")) && failureDesktop.retryReady,
  "失败入口明确写为重试本轮，且空闲时可操作",
);
ok(failureDesktop.creditsText.includes("补充 Credits"), "额度不足提供可执行的补充 Credits 路径");
ok(failureDesktop.allInside && failureDesktop.overflow <= 1, "桌面失败态、恢复动作与补额入口均在可视区域内");

const accessibility = await page.createCDPSession();
await accessibility.send("Accessibility.enable");
const axTree = await accessibility.send("Accessibility.getFullAXTree");
await accessibility.detach();
const axNodes = axTree.nodes.filter((node) => !node.ignored);
const axNames = (role) => axNodes
  .filter((node) => node.role?.value === role)
  .map((node) => String(node.name?.value || ""));
ok(axNames("alert").length >= 2, "两类失败均进入浏览器辅助技术的 alert 语义树");
ok(
  axNames("button").some((name) => name.includes("重试本轮"))
    && axNames("button").some((name) => name.includes("补充 Credits")),
  "辅助技术可读出恢复与补额按钮的明确名称",
);

const ime = await page.evaluate(async () => {
  const input = document.querySelector(".chat-dock .hc-input");
  if (!(input instanceof HTMLTextAreaElement)) return null;
  const before = JSON.parse(localStorage.getItem("gr_chat") || "{}").threads?.[0]?.msgs?.length ?? 0;
  input.focus();
  input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "继续" }));
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  setter?.call(input, "继续刚才这一轮");
  input.dispatchEvent(new InputEvent("input", {
    bubbles: true,
    inputType: "insertCompositionText",
    data: "继续刚才这一轮",
    isComposing: true,
  }));
  input.dispatchEvent(new KeyboardEvent("keydown", {
    bubbles: true,
    cancelable: true,
    key: "Enter",
    code: "Enter",
    isComposing: true,
  }));
  input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "继续刚才这一轮" }));
  await new Promise((resolve) => setTimeout(resolve, 80));
  const after = JSON.parse(localStorage.getItem("gr_chat") || "{}").threads?.[0]?.msgs?.length ?? 0;
  const send = document.querySelector(".chat-dock .hc-run");
  return {
    before,
    after,
    value: input.value,
    sendReady: send instanceof HTMLButtonElement && !send.disabled && send.classList.contains("is-ready"),
    focused: document.activeElement === input,
  };
});
ok(
  ime?.before === ime?.after && ime?.value === "继续刚才这一轮" && ime?.sendReady && ime?.focused,
  "中文输入法选字回车不误发送，失败后仍可输入新问题",
  JSON.stringify(ime),
);
if (process.env.GR_CHAT_LIFECYCLE_SCREENSHOT) {
  await page.screenshot({ path: process.env.GR_CHAT_LIFECYCLE_SCREENSHOT, fullPage: true });
}

await page.setViewport({ width: 390, height: 844 });
await sleep(180);
const failureMobile = await failureLayout();
ok(
  failureMobile.alertCount === 2 && failureMobile.allInside && failureMobile.overflow <= 1,
  "390px 窄屏下失败文案与两类恢复动作无横向溢出或裁切",
  JSON.stringify(failureMobile),
);
if (process.env.GR_CHAT_LIFECYCLE_SCREENSHOT) {
  const mobilePath = process.env.GR_CHAT_LIFECYCLE_SCREENSHOT.replace(/(\.[^.]+)?$/, ".mobile$1");
  await page.screenshot({ path: mobilePath, fullPage: true });
}
await page.setViewport({ width: 1440, height: 900 });
await sleep(120);

/* PR #189 上线前已经落盘的旧记录不能删，但要把当时由活动桥额外生成的岗位解析消息
   合回触发它的回复。时间边界之后的独立界面任务必须仍然单独存在。 */
console.log("\n旧岗位导入记录兼容折叠");
await page.goto(BASE + "/icon.svg", { waitUntil: "domcontentloaded" });
await page.evaluate(() => {
  const oldAt = "2026-08-25T12:40:00.000Z";
  localStorage.setItem("gr_prefs", JSON.stringify({ showTrace: true }));
  localStorage.setItem("gr_chat", JSON.stringify({
    v: 1,
    cur: "legacy-run",
    threads: [{
      id: "legacy-run",
      title: "旧岗位导入",
      at: new Date().toISOString(),
      msgs: [
        { id: "legacy-u", role: "user", text: "帮我添加这个机会", at: oldAt },
        {
          id: "legacy-answer",
          role: "assistant",
          text: "已经建好了：月之暗面 · AI 产品经理。",
          at: oldAt,
          ms: 4000,
          steps: [{ tool: "create_opportunity", label: "导入了岗位链接", state: "done", undo: { kind: "opp-add", oppId: "legacy-opp" } }],
        },
        {
          id: "legacy-detached",
          role: "assistant",
          text: "解析这份招聘信息 · 识别公司与岗位…",
          at: "2026-08-25T12:40:03.000Z",
          ms: 32000,
          steps: [
            { tool: "mail", label: "抽取岗位事实", state: "done" },
            { tool: "mail", label: "对照你的材料逐条判断", state: "done" },
          ],
        },
        {
          id: "new-standalone",
          role: "assistant",
          text: "这是上线后由界面独立发起的任务。",
          at: "2026-08-25T13:00:00.000Z",
          ms: 5000,
          steps: [{ tool: "mail", label: "独立任务", state: "done" }],
        },
      ],
    }],
    removed: {},
  }));
});
await page.goto(BASE + "/app", { waitUntil: "networkidle2" });
await sleep(500);
const legacyFold = await page.evaluate(() => {
  const assistants = [...document.querySelectorAll(".chat-turn.is-gr")];
  return {
    assistantTurns: assistants.length,
    firstSummary: assistants[0]?.querySelector(".chat-trace-t")?.textContent?.trim() ?? "",
    firstVisibleSteps: assistants[0]?.querySelectorAll(".chat-trace-step").length ?? 0,
    secondText: assistants[1]?.textContent?.trim() ?? "",
  };
});
ok(
  legacyFold.assistantTurns === 2 && /3\s*个步骤|3\s*steps/i.test(legacyFold.firstSummary) && legacyFold.firstVisibleSteps === 1,
  "上线前的重复解析消息合回原回复，过程折叠且撤销仍可见",
  JSON.stringify(legacyFold),
);
ok(legacyFold.secondText.includes("上线后由界面独立发起"), "上线后的独立任务不被历史兼容逻辑误合并");

/* 后面的实聊验收从干净会话开始。 */
await fresh();

/* ---- 真发话 ----------------------------------------------------------------- */
if (!LIVE_CHAT) {
  console.log("\n未启用托管服务实聊验收，跳过钉住位置与连续两轮对话；设置 GR_LIVE_CHAT=1 后可在已登录会话中执行。");
} else {
  const say = async (text) => {
    const ta = await page.$(".chat-dock textarea, textarea");
    await ta.click();
    await ta.type(text);
    await page.keyboard.press("Enter");
  };
  const waitDone = async (max = 90) => {
    for (let i = 0; i < 30; i++) {
      await sleep(500);
      if (await page.evaluate(() => !!document.querySelector(".chat-trace, .chat-gr-text, .chat-waiting"))) break;
    }
    for (let i = 0; i < max; i++) {
      await sleep(1000);
      await watchCrash();
      if (crashed) return false;
      if (await page.evaluate(() => !document.querySelector(".chat-trace.is-live, .chat-gr-text.is-live, .chat-waiting"))) return true;
    }
    return true;
  };
  const pinGap = () =>
    page.evaluate(() => {
      const view = document.querySelector(".chat-view");
      const mes = [...document.querySelectorAll(".chat-turn.is-me")];
      const me = mes[mes.length - 1];
      if (!view || !me) return null;
      return Math.round(me.getBoundingClientRect().top - view.getBoundingClientRect().top);
    });

  console.log("\n第一轮");
  await say("看一眼我的工作台，告诉我现在最该做的一件事是什么");
  await sleep(1500);
  const g1 = await pinGap();
  ok(g1 !== null && g1 >= 0 && g1 <= 40, "发出去之后自己那句钉在视线上沿", `离顶 ${g1}`);
  const done1 = await waitDone();
  ok(done1 && !crashed, "第一轮答完了，没崩");
  const g1b = await pinGap();
  ok(g1b !== null && Math.abs(g1b - (g1 ?? 0)) <= 8, "答完之后那句话还在原地，没被后长出来的字拽走", `${g1} → ${g1b}`);

  /* 第二轮要一段长回复——上一次就是在这儿崩的 */
  console.log("\n第二轮（要一段长回复，上一次就是在这儿崩的）");
  await say("列出产品经理面试常见的十二个问题，每个都给一段两三句的回答思路，要详细");
  const done2 = await waitDone();
  await watchCrash();
  ok(!crashed, "连发两轮、第二轮长回复也没崩");
  ok(done2, "第二轮答完了");
  const two = await page.evaluate(() => ({ turns: document.querySelectorAll(".chat-turn").length }));
  ok(two.turns >= 4, "两问两答都在", `${two.turns} 条`);

  /* 「最后一行离输入框多远」只在滚到底时才有意义——内容长过一屏时正文的底部
     在视口外面，不滚就量出个负数（第一版就是这么错的）。 */
  await page.evaluate(() => {
    const v = document.querySelector(".chat-view");
    if (v) v.scrollTop = v.scrollHeight;
  });
  await sleep(500);
  const gap = await page.evaluate(() => {
    const last = [...document.querySelectorAll(".chat-turn")].pop();
    const d = document.querySelector(".chat-dock");
    return last && d ? Math.round(d.getBoundingClientRect().top - last.getBoundingClientRect().bottom) : -1;
  });
  ok(gap >= 16, "滚到底时，最后一条消息和输入框之间留得住一口气", `${gap} 像素`);

  /* 聊过之后开新对话：空屏必须和第一次进来时一模一样。坏过一次——钉住那句话
     撑出来的尾部留白没归零，留在空屏里把招呼顶到最上面、输入框压到最下面，
     中间空出一大片。 */
  console.log("\n聊过之后开新对话");
  await page.evaluate(() => {
    const b = [...document.querySelectorAll(".rail .thread-history-head button")].find((x) => x.getAttribute("aria-label") === "新对话");
    b?.click();
  });
  await sleep(1200);
  const again = await page.evaluate(() => {
    const hwEl = document.querySelector(".hw");
    const dockEl = document.querySelector(".chat-dock");
    if (!hwEl || !dockEl) return null;
    const hw = hwEl.getBoundingClientRect();
    const dock = dockEl.getBoundingClientRect();
    const vh = window.innerHeight;
    return {
      headPct: Math.round(((hw.top + parseFloat(getComputedStyle(hwEl).paddingTop)) / vh) * 100),
      dockPct: Math.round((((dock.top + dock.bottom) / 2) / vh) * 100),
      spacer: [...(document.querySelector(".chat-track")?.children ?? [])].some((c) => c.getAttribute("aria-hidden") === "true"),
    };
  });
  ok(!!again, "回到空屏了");
  ok(again && !again.spacer, "上一轮撑出来的尾部留白已经归零");
  ok(
    again && blank && Math.abs(again.headPct - blank.headPct) <= 2 && Math.abs(again.dockPct - blank.dockPct) <= 2,
    "新对话的空屏和第一次进来时一样",
    `招呼 ${blank?.headPct}%→${again?.headPct}%　输入框 ${blank?.dockPct}%→${again?.dockPct}%`
  );
}

/* ---- 过程、Plan 与正文的空间契约 ------------------------------------------
   用可控的本地对话状态复现，不等真模型：这里要验的是 DOM 顺序和几何，
   不是上游模型每次会选哪个工具。助手消息先以「有正文、无步骤」的生成态出现，
   再原位加上步骤和 Plan，最后收成完成态。 */
console.log("\n过程、Plan 与正文的空间契约");
{
  await page.goto(BASE + "/app", { waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    const at = new Date().toISOString();
    localStorage.setItem(
      "gr_prefs",
      JSON.stringify({ theme: "system", paper: "warm", showTrace: true, stream: true, avatarStyle: "pixelArt", meAvatar: "initials", v: 2 })
    );
    localStorage.setItem("gr_chat", JSON.stringify({
      v: 1,
      cur: "t-layout",
      threads: [{
        id: "t-layout",
        title: "过程区布局",
        at,
        msgs: [
          { id: "u-layout", role: "user", text: "用我的材料准备这个岗位。", at },
          { id: "a-layout", role: "assistant", text: "先说已经确定的结论。", at },
        ],
      }],
    }));
  });
  await page.goto(BASE + "/app", { waitUntil: "networkidle2" });
  await sleep(1000);

  /* 存档里的无主 running 会在恢复时被正确清理，所以运行态要在页面活着时原位切入。
     动态 import 与页面共用同一份 chat module，走的就是真正的订阅更新。 */
  await page.evaluate(async () => {
    const chat = await import("/src/data/chat.ts");
    chat.patchMsg("t-layout", "a-layout", { state: "running" });
  });
  await sleep(180);

  const emptyLive = await page.evaluate(() => {
    const turn = [...document.querySelectorAll(".chat-turn.is-gr")].pop();
    const process = turn?.querySelector(".chat-process, .chat-trace, .chat-waiting");
    const body = turn?.querySelector(".chat-gr-text");
    const seen = (el) => {
      if (!el) return false;
      const b = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return b.width > 0 && b.height > 0 && s.display !== "none" && s.visibility !== "hidden";
    };
    return {
      process: seen(process),
      body: seen(body),
      processText: process?.textContent?.trim() ?? "",
      bodyText: body?.textContent?.trim() ?? "",
    };
  });
  ok(emptyLive.process && emptyLive.body, "生成中尚无 step，过程状态与已有正文同时可见");
  ok(/\d+秒|\d+s|思考|Thinking|处理|Working/i.test(emptyLive.processText), "空步骤运行态不是一块无文字的占位", emptyLive.processText);
  ok(emptyLive.bodyText.includes("先说已经确定的结论"), "过程状态不阻断已经到达的正文", emptyLive.bodyText);

  await page.evaluate(async () => {
    const chat = await import("/src/data/chat.ts");
    chat.patchMsg("t-layout", "a-layout", {
      steps: [
        { tool: "look_workspace", label: "查看了你的工作台", detail: "已导入简历和两条机会", state: "done" },
        { tool: "read_resume", label: "读取了你的简历原文", detail: "找到五条可用经历", state: "done" },
        {
          tool: "plan",
          label: "对着岗位要求和你的经历出题",
          detail: "正在组织预测题、调研结论与回答思路，这是一条故意写长的结果摘要",
          state: "running",
        },
      ],
      plan: { steps: ["出预测面试题和投前调研", "起草面试逐字稿"], done: [0] },
    });
  });
  await sleep(220);

  const layoutBefore = await page.evaluate(() => {
    const turn = [...document.querySelectorAll(".chat-turn.is-gr")].pop();
    const who = turn?.querySelector(".chat-who");
    const process = turn?.querySelector(".chat-process, .chat-trace, .chat-waiting");
    const plan = turn?.querySelector(".chat-plan");
    const body = turn?.querySelector(".chat-gr-text");
    const before = (a, b) => !!a && !!b && !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    const top = (el) => (el ? el.getBoundingClientRect().top : -1);
    return {
      ordered: before(who, process) && before(process, plan) && before(plan, body),
      processTop: top(process),
      planTop: top(plan),
      bodyHeight: body?.getBoundingClientRect().height ?? -1,
      expanded: turn?.querySelector(".chat-trace-h")?.getAttribute("aria-expanded") === "true",
      steps: turn?.querySelectorAll(".chat-trace-step").length ?? 0,
      traceLabels: [...(turn?.querySelectorAll(".chat-trace-label") ?? [])].map((x) => x.textContent?.trim() ?? ""),
      planText: plan?.textContent?.trim() ?? "",
      metaText: `${process?.textContent ?? ""} ${plan?.textContent ?? ""}`,
    };
  });
  ok(layoutBefore.ordered, "生成中的空间顺序是 who → process → plan → 正文");
  ok(layoutBefore.expanded && layoutBefore.steps === 2, "生成中的工具过程默认展开", `${layoutBefore.steps} 步`);
  ok(!layoutBefore.traceLabels.some((label) => label.includes("对着岗位要求和你的经历出题")), "plan 工具行不在 Trace 与独立 Plan 里重复", layoutBefore.traceLabels.join(" / "));
  ok(layoutBefore.planText.includes("出预测面试题") && layoutBefore.planText.includes("起草面试逐字稿"), "Plan 两步都在正文之前常驻", layoutBefore.planText);
  ok(!layoutBefore.metaText.includes("·"), "过程与 Plan 不把信息拼成 A · B 串");

  /* 这是本次用户反馈的核心回归：只让下方正文变高，上方 process / Plan 不得跟着跳。 */
  await page.evaluate(async () => {
    const chat = await import("/src/data/chat.ts");
    chat.appendText(
      "t-layout",
      "a-layout",
      "\n\n- 这是流式追加的较长正文，用来验证上方过程区和 Plan 不会被正文增长推动。".repeat(8)
    );
  });
  await sleep(260);
  const layoutAfter = await page.evaluate(() => {
    const turn = [...document.querySelectorAll(".chat-turn.is-gr")].pop();
    const process = turn?.querySelector(".chat-process, .chat-trace, .chat-waiting");
    const plan = turn?.querySelector(".chat-plan");
    const body = turn?.querySelector(".chat-gr-text");
    return {
      processTop: process?.getBoundingClientRect().top ?? -1,
      planTop: plan?.getBoundingClientRect().top ?? -1,
      bodyHeight: body?.getBoundingClientRect().height ?? -1,
    };
  });
  ok(
    layoutAfter.bodyHeight > layoutBefore.bodyHeight,
    "回归样本里的正文确实增高",
    `${Math.round(layoutBefore.bodyHeight)} → ${Math.round(layoutAfter.bodyHeight)}`
  );
  ok(
    Math.abs(layoutAfter.processTop - layoutBefore.processTop) <= 1 && Math.abs(layoutAfter.planTop - layoutBefore.planTop) <= 1,
    "正文 delta 不再移动 process / Plan 的顶部位置",
    `process ${Math.round(layoutBefore.processTop)}→${Math.round(layoutAfter.processTop)}，Plan ${Math.round(layoutBefore.planTop)}→${Math.round(layoutAfter.planTop)}`
  );

  await page.evaluate(async () => {
    const chat = await import("/src/data/chat.ts");
    chat.endMsg("t-layout", "a-layout", { ms: 56000 });
  });
  await sleep(220);
  const completed = await page.evaluate(() => {
    const turn = [...document.querySelectorAll(".chat-turn.is-gr")].pop();
    const head = turn?.querySelector(".chat-trace-h");
    const plan = turn?.querySelector(".chat-plan");
    const body = turn?.querySelector(".chat-gr-text");
    return {
      collapsed: head?.getAttribute("aria-expanded") === "false",
      steps: turn?.querySelectorAll(".chat-trace-step").length ?? 0,
      plan: !!plan && plan.getBoundingClientRect().height > 0,
      body: !!body && body.getBoundingClientRect().height > 0,
      planBeforeBody: !!plan && !!body && plan.getBoundingClientRect().top < body.getBoundingClientRect().top,
      headText: head?.textContent?.trim() ?? "",
    };
  });
  ok(completed.collapsed && completed.steps === 0, "完成后过程详情默认收起", completed.headText);
  ok(completed.plan && completed.body && completed.planBeforeBody, "过程收起后 Plan 仍常驻在正文之前");
  await page.click(".chat-trace-h");
  await sleep(160);
  ok(
    await page.evaluate(() => document.querySelector(".chat-trace-h")?.getAttribute("aria-expanded") === "true" && document.querySelectorAll(".chat-trace-step").length === 2),
    "完成后可手动展开回看全部步骤"
  );

  await page.setViewport({ width: 390, height: 844 });
  await sleep(180);
  const mobileProcess = await page.evaluate(() => {
    const turn = [...document.querySelectorAll(".chat-turn.is-gr")].pop();
    const process = turn?.querySelector(".chat-process, .chat-trace");
    const plan = turn?.querySelector(".chat-plan");
    const body = turn?.querySelector(".chat-gr-text");
    const inside = (el) => {
      if (!el) return false;
      const b = el.getBoundingClientRect();
      return b.left >= -1 && b.right <= window.innerWidth + 1;
    };
    return {
      allInside: inside(process) && inside(plan) && inside(body),
      steps: turn?.querySelectorAll(".chat-trace-step").length ?? 0,
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  });
  ok(mobileProcess.steps === 2 && mobileProcess.allInside, "390px 下长步骤、Plan 和正文都留在可视宽度内");
  ok(!mobileProcess.overflow, "390px 展开过程没有顶出横向滚动");
  await page.setViewport({ width: 1440, height: 900 });
  await sleep(120);

  /* 过程开关只管 Trace，不能把 Plan 也藏掉。 */
  await page.evaluate(() => {
    localStorage.setItem(
      "gr_prefs",
      JSON.stringify({ theme: "system", paper: "warm", showTrace: false, stream: true, avatarStyle: "pixelArt", meAvatar: "initials", v: 2 })
    );
  });
  await page.goto(BASE + "/app", { waitUntil: "networkidle2" });
  await sleep(900);
  const traceOff = await page.evaluate(() => {
    const turn = [...document.querySelectorAll(".chat-turn.is-gr")].pop();
    const who = turn?.querySelector(".chat-who");
    const plan = turn?.querySelector(".chat-plan");
    const body = turn?.querySelector(".chat-gr-text");
    const before = (a, b) => !!a && !!b && !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    return {
      trace: !!turn?.querySelector(".chat-trace, .chat-waiting"),
      plan: !!plan && plan.getBoundingClientRect().height > 0,
      ordered: before(who, plan) && before(plan, body),
    };
  });
  ok(!traceOff.trace, "showTrace=false 时过程区不占位");
  ok(traceOff.plan && traceOff.ordered, "showTrace=false 仍保留 Plan，顺序是 who → plan → 正文");
}

/* ---- 正文里的链接 -------------------------------------------------------------
   解析规则本身由 scripts/check-linkify.mjs 单测（不起浏览器）。这里只验它到了屏幕上
   是什么：渲染成真的 <a>、带图标、随包那批不联网就有、取不到图的回落通用图形、
   伪装地址不给站点图标。种一条现成的对话，不必有模型密钥。 */
console.log("\n正文里的链接");
{
  await page.goto(BASE + "/app", { waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    const text = [
      "- 随包图标：https://www.zhipin.com/job_detail/abc.html。这条今天投。",
      "- 招聘系统：https://boards.greenhouse.io/x/jobs/4012345?gh_src=abc",
      "- 存档写法：[上一轮复盘](https://example.com/rounds/3) 要重读",
      "- 邮箱 hiring@example.com，投完跟进。",
      "- 写成 `https://example.com` 时不该变链接",
      "- 伪装地址：https://аpple.com/careers",
    ].join("\n");
    localStorage.setItem("gr_chat", JSON.stringify({
      v: 1, cur: "t1",
      threads: [{ id: "t1", title: "链接", at: new Date().toISOString(), msgs: [
        { id: "m1", role: "user", text: "顺手贴了 https://www.liepin.com/job/1234567", at: new Date().toISOString() },
        { id: "m2", role: "assistant", text, at: new Date().toISOString() },
      ] }],
    }));
  });
  await page.goto(BASE + "/app", { waitUntil: "networkidle2" });
  await sleep(1800);
  const L = await page.evaluate(() => {
    const links = [...document.querySelectorAll("a.lk")];
    const one = (sel) => links.find((a) => a.getAttribute("href")?.includes(sel));
    const zhipin = one("zhipin.com");
    const gh = one("greenhouse.io");
    const md = one("example.com/rounds/3");
    const mail = links.find((a) => a.getAttribute("href")?.startsWith("mailto:"));
    const bad = document.querySelector("a.lk.is-suspicious");
    const src = (a) => a?.querySelector("img")?.getAttribute("src") ?? "";
    return {
      count: links.length,
      /* 反引号里那个不该变链接：整篇只有这一处 example.com 出现在 <code> 里 */
      codeNotLink: [...document.querySelectorAll("code")].some((c) => c.textContent?.includes("https://example.com")),
      blank: links.filter((a) => a.target !== "_blank" && !a.getAttribute("href").startsWith("mailto:")).length,
      rel: links.every((a) => (a.getAttribute("rel") || "").includes("noopener") && (a.getAttribute("rel") || "").includes("noreferrer")),
      zhipinLocal: src(zhipin).startsWith("/logos/"),
      ghLocal: src(gh).startsWith("/logos/"),
      /* 招聘页地址那条句号不该被吃进链接 */
      zhipinHref: zhipin?.getAttribute("href") ?? "",
      /* 查询串不上屏 */
      ghText: gh?.textContent ?? "",
      mdText: md?.textContent?.trim() ?? "",
      mailIcon: !!mail?.querySelector("svg"),
      badNoImg: !!bad && !bad.querySelector("img"),
      badText: bad?.textContent?.trim() ?? "",
      broken: [...document.querySelectorAll("a.lk img")].filter((i) => i.complete && i.naturalWidth === 0).length,
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  });
  ok(L.count >= 6, "六条链接都渲染成了 <a>", `${L.count} 条`);
  ok(L.zhipinHref === "https://www.zhipin.com/job_detail/abc.html", "句号没被吃进地址", L.zhipinHref);
  ok(L.codeNotLink, "反引号里的网址仍是代码");
  ok(L.blank === 0, "外链一律新窗口打开", `${L.blank} 条没有 target`);
  ok(L.rel, "每条外链都带 noopener 与 noreferrer");
  ok(L.zhipinLocal && L.ghLocal, "招聘站与招聘系统用随包图标，不联网", `${L.zhipinLocal} / ${L.ghLocal}`);
  ok(!L.ghText.includes("gh_src"), "查询串不上屏", L.ghText);
  ok(L.mdText === "上一轮复盘", "markdown 写法显示方括号里那句话", L.mdText);
  ok(L.mailIcon, "邮箱用信封图形");
  ok(L.badNoImg, "伪装地址不给站点图标");
  ok(L.badText.startsWith("xn--"), "伪装地址显示 punycode", L.badText);
  ok(L.broken === 0, "没有加载失败的图标", `${L.broken} 张`);
  ok(!L.overflow, "长地址没有把页面顶出横向滚动");
}

/* 执行记录里的改前改后。
   首位用户那次的形状：助手改了简历里的一个年份，步骤行上只有一句「与实际一致」——
   改了哪一句、换成了什么，界面上一个字都没有，而那句「与实际一致」是它自己说的，
   摆在结果的位置上就成了产品的结论。所以两件事分开摆：原字两行，理由另起一行并署名。
   种一条现成的对话，不必有模型密钥。 */
console.log("\n执行记录：改前改后与理由");
{
  await page.goto(BASE + "/app", { waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    const at = new Date().toISOString();
    localStorage.setItem(
      "gr_prefs",
      JSON.stringify({ theme: "system", paper: "warm", showTrace: true, stream: true, avatarStyle: "pixelArt", meAvatar: "initials", v: 2 })
    );
    localStorage.setItem("gr_chat", JSON.stringify({
      v: 1, cur: "t2",
      threads: [{ id: "t2", title: "改简历", at, msgs: [
        { id: "m1", role: "user", text: "把毕业时间那行顺一下", at },
        { id: "m2", role: "assistant", text: "改好了。", at, ms: 4200, steps: [
          {
            tool: "edit_resume",
            label: "修改了简历中的一段",
            detail: "改了一段，字数 +3",
            diff: { before: "2026.06 毕业于星澜大学", after: "2024.06 毕业于星澜大学" },
            why: "与实际一致",
            state: "done",
            undo: { kind: "resume-text", before: "2026.06 毕业于星澜大学" },
          },
        ] },
      ] }],
    }));
  });
  await page.goto(BASE + "/app", { waitUntil: "networkidle2" });
  await sleep(1500);
  const writeClosed = await page.evaluate(() => {
    const head = document.querySelector(".chat-trace-h");
    return {
      exists: !!head,
      collapsed: head?.getAttribute("aria-expanded") === "false",
      enabled: head instanceof HTMLButtonElement && !head.disabled,
      steps: document.querySelectorAll(".chat-trace-step").length,
    };
  });
  ok(writeClosed.exists && writeClosed.collapsed && writeClosed.steps === 1, "带写入的完成轮默认收起，但保留真实改动与撤销");
  ok(writeClosed.enabled, "写入轮的过程摘要可展开，撤销不会被永久藏起");
  await page.click(".chat-trace-h");
  await sleep(160);
  const D = await page.evaluate(() => {
    const step = document.querySelector(".chat-trace-step");
    const rows = [...document.querySelectorAll(".chat-diff-row")];
    const txt = (sel) => document.querySelector(sel)?.textContent?.trim() ?? "";
    const before = rows.find((r) => r.classList.contains("is-before"));
    const after = rows.find((r) => r.classList.contains("is-after"));
    const why = rows.find((r) => r.classList.contains("is-why"));
    const box = step?.getBoundingClientRect();
    const detail = document.querySelector(".chat-trace-detail");
    const seen = (el) => {
      if (!el) return false;
      const b = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      return b.width > 0 && b.height > 0 && st.visibility !== "hidden" && st.display !== "none";
    };
    return {
      hasStep: !!step,
      before: before?.textContent?.trim() ?? "",
      after: after?.textContent?.trim() ?? "",
      why: why?.textContent?.trim() ?? "",
      detailText: detail?.textContent?.trim() ?? "",
      shown: seen(before) && seen(after) && seen(why),
      /* 两行是竖着排的：改前在改后上面，不是挤在同一行 */
      stacked:
        !!before && !!after && before.getBoundingClientRect().bottom <= after.getBoundingClientRect().top + 1,
      undo: txt(".chat-trace-undo"),
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      wide: box ? box.width : 0,
      view: document.documentElement.clientWidth,
    };
  });
  ok(D.hasStep, "点开摘要后，写入步骤渲染出来了");
  ok(D.shown, "改前、改后、理由三行都真的可见");
  ok(D.before.includes("2026.06") && D.after.includes("2024.06"), "换掉的那句和换上去的那句都摆出来了", `${D.before} → ${D.after}`);
  ok(D.stacked, "改前改后竖排两行，不挤在一行里");
  ok(/改前|Before/.test(D.before) && /改后|After/.test(D.after), "两行各自有标签", D.before);
  ok(/助手给的理由|stated reason/.test(D.why), "理由署了名，不冒充产品的结论", D.why);
  ok(D.why.includes("与实际一致"), "理由原文照摆");
  ok(!D.detailText.includes("与实际一致"), "理由不再混进结果那一行", D.detailText);
  ok(D.detailText.includes("改了一段"), "结果那一行只说事实", D.detailText);
  ok(!!D.undo, "这一步仍然撤得掉", D.undo);
  ok(!D.overflow, "长句子没把页面顶出横向滚动");
  ok(D.wide <= D.view, "步骤行没有超出可视宽度", `${Math.round(D.wide)} / ${D.view}`);
  await page.evaluate(() => localStorage.removeItem("gr_chat"));
}

/* 关闭执行过程后，已发生的修改仍要可见、可撤销。撤销时只清理真正失效的
   关联入口，不能因为几种撤销数据都含 oppId，就把仍然存在的机会入口一并删除。 */
console.log("\n撤销：隐藏过程时仍可恢复，关联入口按资源精确清理");
{
  /* 先离开会写 gr_chat 的 React 页面；否则上一屏尚未触发的防抖落盘可能在导航时
     把下面刚种进去的验收记录盖回空状态。 */
  await page.goto(BASE + "/icon.svg", { waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    const at = new Date().toISOString();
    localStorage.setItem("gr_ai", "1");
    localStorage.setItem("gr_prefs", JSON.stringify({ showTrace: false, v: 2 }));
    localStorage.setItem(
      "gr_chat",
      JSON.stringify({
        v: 1,
        cur: "undo-thread",
        threads: [
          {
            id: "undo-thread",
            title: "撤销验收",
            at,
            msgs: [
              { id: "undo-u", role: "user", text: "请处理这些内容", at },
              {
                id: "undo-a",
                role: "assistant",
                text: "已按要求完成修改。",
                at,
                steps: [
                  { tool: "look_workspace", label: "查看了工作台", state: "done" },
                  { tool: "create_opportunity", label: "新建机会", state: "done", undo: { kind: "opp-add", oppId: "new-opp" } },
                  { tool: "add_story", label: "新增经历", state: "done", undo: { kind: "story-add", ids: ["new-story"] } },
                  { tool: "update_opportunity", label: "更新机会", state: "done", undo: { kind: "opp-patch", oppId: "existing-opp", before: {} } },
                  { tool: "tailor_resume", label: "生成定制稿", state: "done", undo: { kind: "tailor", oppId: "tailored-opp", before: null } },
                  { tool: "log_round", label: "记录面试", state: "done", undo: { kind: "round", oppId: "existing-opp", roundId: "round-1" } },
                ],
                links: [
                  { kind: "opp", id: "new-opp", label: "新机会" },
                  { kind: "studio", id: "new-opp", label: "新机会的材料" },
                  { kind: "story", id: "new-story", label: "新经历" },
                  { kind: "opp", id: "existing-opp", label: "仍存在的机会", tab: "debrief" },
                  { kind: "studio", id: "tailored-opp", label: "刚生成的定制稿" },
                  { kind: "screen", id: "/app/pipeline?update=mail", label: "更新进度" },
                ],
              },
            ],
          },
        ],
      })
    );
  });
  await page.goto(BASE + "/app", { waitUntil: "networkidle2" });
  await sleep(1000);

  const before = await page.evaluate(() => ({
    labels: [...document.querySelectorAll(".chat-trace-label")].map((el) => el.textContent?.trim() ?? ""),
    undos: document.querySelectorAll(".chat-trace-undo").length,
    heading: document.querySelector(".chat-trace-t")?.textContent?.trim() ?? "",
  }));
  ok(!before.labels.includes("查看了工作台"), "关闭执行过程后，只隐藏读取步骤");
  ok(before.undos === 5 && before.labels.length === 5, "五项工作台修改仍全部可见、可撤销", String(before.undos));
  ok(/本轮修改\s*5\s*项|changes made:\s*5/i.test(before.heading), "摘要说明这是已发生的修改，不伪装成完整过程", before.heading);

  const undo = async (label) => {
    await page.evaluate((wanted) => {
      const row = [...document.querySelectorAll(".chat-trace-step")].find((el) =>
        el.querySelector(".chat-trace-label")?.textContent?.includes(wanted)
      );
      row?.querySelector(".chat-trace-undo")?.click();
    }, label);
    await sleep(80);
  };
  const links = () =>
    page.evaluate(() => [...document.querySelectorAll(".chat-link-main")].map((el) => el.textContent?.trim() ?? ""));

  await undo("新建机会");
  let visibleLinks = await links();
  ok(!visibleLinks.includes("新机会") && !visibleLinks.includes("新机会的材料"), "撤销新建机会后，只清理该机会及其材料入口");

  await undo("新增经历");
  visibleLinks = await links();
  ok(!visibleLinks.includes("新经历"), "撤销新增经历后，清理已删除经历的入口");

  await undo("更新机会");
  await undo("记录面试");
  visibleLinks = await links();
  ok(visibleLinks.includes("仍存在的机会"), "撤销字段更新或面试记录时，保留仍然有效的机会入口");

  await undo("生成定制稿");
  visibleLinks = await links();
  ok(!visibleLinks.includes("刚生成的定制稿"), "撤销首次定制后，清理已不存在的定制稿入口");

  await page.evaluate(() => {
    const button = [...document.querySelectorAll(".chat-link")].find((el) =>
      el.querySelector(".chat-link-main")?.textContent?.includes("仍存在的机会")
    );
    button?.click();
  });
  await sleep(180);
  ok(page.url().includes("/app/opportunity/existing-opp?tab=debrief"), "产物入口直达其实际所在分区", page.url());
  ok((await page.$$(".chat-gr-text")).length > 0, "跳转页面后对话仍保留在助手栏");

  await page.evaluate(() => {
    const button = [...document.querySelectorAll(".chat-link")].find((el) =>
      el.querySelector(".chat-link-main")?.textContent?.includes("更新进度")
    );
    button?.click();
  });
  await sleep(250);
  ok(page.url().includes("/app/pipeline?update=mail"), "更新进度入口保留查询参数", page.url());
  const mailDialog = await page.waitForSelector(".dlg-mail", { visible: true, timeout: 15_000 }).catch(() => null);
  ok(!!mailDialog, "未安装浏览器助手时，仍可打开粘贴邮件的更新界面");

  await page.evaluate(() => {
    localStorage.removeItem("gr_chat");
    localStorage.removeItem("gr_prefs");
    localStorage.removeItem("gr_ai");
  });
}

await page.goto(BASE + "/icon.svg", { waitUntil: "domcontentloaded" });
await page.evaluate((backup) => {
  for (const [key, value] of Object.entries(backup)) {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  }
}, BACKUP);
await page.close();
if (own) await browser.close();
else browser.disconnect();
console.log(fails.length ? `\n对话验收不通过，${fails.length} 条：\n` + fails.map((f) => "  - " + f).join("\n") : "\n对话验收通过。");
process.exit(fails.length ? 1 : 0);
