#!/usr/bin/env node
/* ============================================================================
   地址盘：两屏各在各的地址上，旧地址还打得开
   ----------------------------------------------------------------------------
   模拟练习和实战助手曾经并成一屏 /app/interview，靠 ?mode=live 一个开关切档；
   拆回两屏之后 /app/mock 和 /app/live 各是各的。麻烦在于 /app/interview 那一串
   地址已经散在收藏夹、对话记录和外链里，拆分最容易留下的伤就是它们变成死链，
   或者更糟——悄悄落到另一屏上，人不知道自己站错了地方。

   这个脚本把「旧地址落到哪儿」焊死，顺带盯住两件反复出问题的事：两屏的气质别被
   拉平成一个样子，侧栏别又收回成一项。

   跑法：先起开发服务器（localhost:5347），再 node scripts/check-routes.mjs
   ============================================================================ */

import { createRequire } from "node:module";
import { pathToFileURL, fileURLToPath } from "node:url";
import { join, dirname } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const req = createRequire(join(ROOT, "app-v2", "package.json"));
const puppeteer = (await import(pathToFileURL(req.resolve("puppeteer-core")).href)).default;
const BASE = process.env.GR_BASE || "http://localhost:5347";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* 连常驻的无头浏览器；没有就自己起一个（CI 上没有常驻的） */
let browser;
let ownBrowser = false;
try {
  browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9222", defaultViewport: null });
} catch {
  const shell = process.env.GR_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = await puppeteer.launch({ executablePath: shell, headless: "new" });
  ownBrowser = true;
}

const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
const fails = [];
const ok = (cond, msg, extra = "") => {
  console.log((cond ? "  ✓ " : "  ✗ ") + msg + (extra ? `　${extra}` : ""));
  if (!cond) fails.push(msg);
};

/** 落地之后地址栏上的 路径+查询串（域名不比，本地端口会变） */
const landed = () => page.evaluate(() => location.pathname + location.search);

/* 每次导航前把本机状态压回已知的样子。
   为什么每次都压、不是开头压一次：常驻那个无头浏览器是几个脚本共用的，别人跑到
   一半会把工作台清空（登录后的 dropSamples 就会），也会把语言切成英文。压一次的话
   后半程的断言全看运气——上一轮就是这么红了四条，而代码是好的。 */
async function reset() {
  await page.evaluate(async () => {
    const uid = "route-check";
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const payload = btoa(JSON.stringify({ sub: uid, email: "route-check@example.test", exp, aal: "aal2" }))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");
    const demo = await import("/src/data/demo.ts");
    localStorage.setItem("gr_lang", "zh");
    localStorage.setItem("gr_ai", "0"); // 助手栏关着，量的是这一屏自己
    localStorage.setItem(
      "gr_session",
      JSON.stringify({ access_token: `e30.${payload}.test`, user_id: uid, email: "route-check@example.test", expires_at: exp }),
    );
    localStorage.setItem("gr_owner", JSON.stringify({ uid, hydrated: true }));
    localStorage.setItem(
      "gr_workspace",
      JSON.stringify({
        v: 2,
        savedAt: new Date().toISOString(),
        opportunities: demo.opportunities.map((opportunity) => ({ ...opportunity, sample: false })),
        stories: [],
        bullets: {},
        resumeText: "林一帆\n产品经理\n\n工作经历\n星澜科技｜高级产品经理｜2023.04 - 至今\n- 负责产品规划与跨团队交付。",
        touched: true,
      }),
    );
  });
}

async function go(path) {
  await reset();
  await page.goto(BASE + path, { waitUntil: "networkidle2" });
  /* 跳转是路由在客户端做的，要等 React 把这一轮渲染提交完 */
  await sleep(1200);
  return landed();
}

await page.goto(BASE + "/app", { waitUntil: "domcontentloaded" });
await reset();

console.log("旧地址");
/* 防的是：收藏了「面试间」的人点开变成 404 或空白。合并入口没了，
   它该落在模拟练习上——两档里默认那一档就是练习。 */
ok((await go("/app/interview")) === "/app/mock", "/app/interview 落到模拟面试", await landed());

/* 防的是：真要上场的人被送进练习场。?mode=live 是合并那阵子唯一能表达
   「我要的是实战助手」的写法，丢了它等于把最急的那个人扔错屋子。 */
ok((await go("/app/interview?mode=live")) === "/app/live", "/app/interview?mode=live 落到实战助手", await landed());

/* 防的是：模拟间的直链断掉。助手在对话里排好一场给的按钮就是这条地址，
   断了的话「陪我练一场」点下去什么都不会发生。
   这条带着配置走，落点就是模拟间本身；不带配置的那条见下面一条。 */
ok(
  (await go("/app/interview/room?opp=databricks-mosaic-pm")) === "/app/mock/room?opp=databricks-mosaic-pm",
  "/app/interview/room 落到模拟间",
  await landed()
);

/* 不带配置的那条会再走一次模拟间自己的「没配置就回配置屏」，最后停在 /app/mock。
   这里要的不是它停在哪，是它没有停在 /app/interview 上——旧地址不能自己接住自己。 */
ok(!(await go("/app/interview/room")).startsWith("/app/interview"), "没带配置的旧房间地址也不留在旧地址上", await landed());

/* 防的是：跳转把查询串整串丢掉。助手配好的那一场——面哪家、第几轮——全写在地址栏上，
   丢了参数人落到那一屏发现什么都没选，比死链更难查。mode 是开关自己的参数，
   它随合并入口一起作废，必须摘掉，不能原样带进新地址。 */
ok(
  (await go("/app/interview?mode=live&opp=databricks-mosaic-pm&round=panel")) === "/app/live?opp=databricks-mosaic-pm&round=panel",
  "跳转把 opp / round 带过去，只摘掉切档用的 mode",
  await landed()
);
ok(
  (await go("/app/interview/room?opp=databricks-mosaic-pm&persona=stress&count=3")) === "/app/mock/room?opp=databricks-mosaic-pm&persona=stress&count=3",
  "进模拟间的那串参数一个不少",
  await landed()
);

/* 防的是：跳转没写 replace，旧地址留在了历史里。那样按一次「后退」会回到
   /app/interview，它又立刻把人推回来——后退键失灵，人被卡在两屏之间。 */
await reset();
await page.goto(BASE + "/app/pipeline", { waitUntil: "networkidle2" });
await sleep(500);
await page.goto(BASE + "/app/interview", { waitUntil: "networkidle2" });
await sleep(1200);
await page.goBack({ waitUntil: "networkidle2" });
await sleep(1200);
ok((await landed()) === "/app/pipeline", "后退键退得回上一屏，不被旧地址弹回来", await landed());

console.log("两屏各在各的地址上");
/* 防的是：拆开之后两屏被拉平成一个样子。练习保留绿房间暖色（.mock-warm），
   实时助手保留上场状态条（.live-onair + 底栏那行状态），标记各自还在。
   原来这里认的是顶部「候场中」横幅（.lo-onair）。那条横幅 58b0306 就删了——
   它和底栏的「已就位」同义重复，一屏两个绿点状态，状态只该说一次。选择器留在
   这儿没跟着改，于是这条断言从那天起一直红着，而屏本身是对的。 */
const mock = await go("/app/mock");
const mockLook = await page.evaluate(() => ({
  warm: !!document.querySelector(".page.mock-warm"),
  onair: !!document.querySelector(".lo-launch"),
  seg: !!document.querySelector(".page-head .seg"),
  go: (document.querySelector(".mw-launch .btn-primary")?.textContent ?? "").trim(),
}));
ok(mock === "/app/mock", "/app/mock 就停在自己的地址上，不再往别处跳", mock);
ok(mockLook.warm, "模拟面试保留独立的绿房间视觉");
ok(!mockLook.onair, "模拟面试上没有实战那条发车条");
ok(!!mockLook.go, "开始热身那个按钮在", mockLook.go);

const live = await go("/app/live");
const liveLook = await page.evaluate(() => ({
  onair: !!document.querySelector(".page.live-onair"),
  strip: !!document.querySelector(".lo-launch .lo-armed"),
  warm: !!document.querySelector(".mock-warm"),
  seg: !!document.querySelector(".page-head .seg"),
  launch: (document.querySelector(".ls-launch button")?.textContent ?? "").trim(),
  second: !!document.querySelector(".ls-second"),
}));
ok(live === "/app/live", "/app/live 就停在自己的地址上，不再往别处跳", live);
ok(liveLook.onair && liveLook.strip, "实战助手还是红灯上场那套（底栏状态在）");
ok(!liveLook.warm, "实战助手上没有练习那条热身条");
ok(liveLook.launch.includes("启动实时助手"), "启动实时助手按钮存在且命名一致", liveLook.launch);
/* 二次设备那条路归实战助手：它是这一屏的隐私承诺（提词不出现在共享的屏幕上），
   跟着屏走丢了就等于这一屏最主要的卖点没了。 */
ok(liveLook.second, "二次设备的入口留在实战助手这一屏");

/* 防的是：那个二选一开关复活。开关一回来，「拆成两屏」就只剩地址，
   真面试前几分钟还是要多切一下。 */
ok(!mockLook.seg && !liveLook.seg, "两屏第一行都没有练习/上场那个二选一开关");

console.log("侧栏两个入口");
/* 防的是：侧栏又被收回成一项。两屏各有各的入口，是这次拆分的全部意义。 */
const rail = await page.evaluate(() =>
  [...document.querySelectorAll(".nav-item")].map((a) => ({
    href: a.getAttribute("href") ?? "",
    label: (a.querySelector(".nav-label")?.textContent ?? "").trim(),
    active: a.className.includes("is-active"),
  }))
);
const mockNav = rail.find((n) => n.href === "/app/mock");
const liveNav = rail.find((n) => n.href === "/app/live");
ok(!!mockNav && !!liveNav, "侧栏上模拟面试和实战助手各是一项", rail.map((n) => n.href).join(" "));
ok(mockNav?.label === "模拟面试" && liveNav?.label === "实时助手", "两项各叫各的名字", `${mockNav?.label} / ${liveNav?.label}`);
ok(!rail.some((n) => n.href === "/app/interview"), "侧栏上没有「面试间」那个合并入口了");
/* 防的是：两项共用一条高亮判断（startsWith 撞前缀这类），站在实战助手上练习那项也亮。 */
ok(liveNav?.active && !mockNav?.active, "人在实战助手上时只有实战助手那项亮");

const mockActive = await page.evaluate(async () => {
  document.querySelector('.nav-item[href="/app/mock"]')?.click();
  await new Promise((r) => setTimeout(r, 600));
  return {
    path: location.pathname,
    mock: document.querySelector('.nav-item[href="/app/mock"]')?.className.includes("is-active"),
    live: document.querySelector('.nav-item[href="/app/live"]')?.className.includes("is-active"),
  };
});
ok(mockActive.path === "/app/mock" && mockActive.mock && !mockActive.live, "点侧栏那一项真的到得了，且只亮它自己", mockActive.path);

/* 防的是：模拟间硬刷新之后没配置，退回到已经不存在的旧地址上。 */
const bounced = await go("/app/mock/room");
ok(bounced === "/app/mock", "模拟间没有配置时退回模拟面试，不是退回旧地址", bounced);

console.log("");
console.log(fails.length ? `✗ ${fails.length} 条没过：\n  - ${fails.join("\n  - ")}` : "✓ 全过");
await page.close();
if (ownBrowser) await browser.close();
else await browser.disconnect();
process.exit(fails.length ? 1 : 0);
