#!/usr/bin/env node
/* ============================================================================
   每一屏都打得开
   ----------------------------------------------------------------------------
   2026.08.16 连着两次事故，用户在所有设备上都进不去产品：一次是机会缺字段
   （读 .label 抛），一次是搜岗结果缺字段（两个空值相加再 .toLowerCase 抛）。
   两次都是同一个形状的问题——**存档里一条脏数据，某一屏读它就崩**——而且都是
   用户先撞上，我们才知道。

   check-partial-data 验的是数据层站得住，这一道验的是**屏真的打得开**：把线上
   真崩过的脏存档种进去，逐屏走一遍，任何一屏抛错、白屏或落到崩溃屏，就算不过。

   两轮都要跑：
     · 脏存档 —— 缺字段、类型错、非对象混在数组里
     · 空存档 —— 全新用户，一条数据都没有（另一半事故的温床）

   跑法：先起开发服务器（localhost:5347），再 node scripts/check-screens.mjs
        node scripts/check-screens.mjs --serve dist/pages   量真正要发布的产物（流水线用这个）
        node scripts/check-screens.mjs --only 找岗位        只跑某几屏
        node scripts/check-screens.mjs --jobs 1             一屏一屏来（排查用）

   并发：默认四屏同时跑。每一屏一个独立浏览器上下文——同一个浏览器里的普通标签页
   共享同源 localStorage，几屏并行会互相盖掉刚种下去的存档，上下文是把它们隔开的
   唯一办法。串行一轮 84 秒，占一次发布过半时长，而这 84 秒里绝大部分是在等页面。
   ============================================================================ */

import { createRequire } from "node:module";
import { pathToFileURL, fileURLToPath } from "node:url";
import { join, dirname, resolve, extname } from "node:path";
import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const req = createRequire(join(ROOT, "app-v2", "package.json"));
const puppeteer = (await import(pathToFileURL(req.resolve("puppeteer-core")).href)).default;

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : null;
};
const SERVE = arg("--serve");
const JOBS = Math.max(1, Number(arg("--jobs") ?? 4) || 4);

/* 产物模式：把要发布的那一份起在本地端口上量，和线上同一份字节。
   前端路由回落首页，跟 Cloudflare Pages 的行为一致。 */
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};
async function serveDir(dir) {
  const root = resolve(ROOT, dir);
  const server = createServer(async (rq, res) => {
    let file = join(root, decodeURIComponent(new URL(rq.url, "http://x").pathname));
    try {
      if ((await stat(file)).isDirectory()) file = join(file, "index.html");
    } catch {
      /* 下面统一回落 */
    }
    let body = null;
    try {
      body = await readFile(file);
    } catch {
      try {
        file = join(root, "index.html");
        body = await readFile(file);
      } catch {
        res.writeHead(404).end("not found");
        return;
      }
    }
    res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" });
    res.end(body);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

const server = SERVE ? await serveDir(SERVE) : null;
const BASE = server?.url ?? process.env.GR_BASE ?? "http://localhost:5347";

const fails = [];
const ok = (cond, msg, extra = "") => {
  console.log((cond ? "  ✓ " : "  ✗ ") + msg + (extra ? `　${extra}` : ""));
  if (!cond) fails.push(msg);
};

/* 每一屏。opportunity 那条要一个真实存在的 id，用脏存档里的第一条—— 它正是
   「生成被打断的空壳」，作战室读它最容易崩。 */
const SCREENS = [
  { path: "/", name: "落地页" },
  { path: "/pricing", name: "订阅页" },
  { path: "/login", name: "登录页" },
  { path: "/activate", name: "开通页" },
  { path: "/app", name: "指挥台" },
  { path: "/app/pipeline", name: "机会管线" },
  { path: "/app/discover", name: "找岗位" },
  { path: "/app/opportunity/o1", name: "作战室（空壳那条）" },
  { path: "/app/opportunity/xinglan-ai-pm", name: "作战室（V1 翻译过来那条）" },
  { path: "/app/studio", name: "材料工作室" },
  { path: "/app/stories", name: "经历库" },
  { path: "/app/atlas", name: "岗位地图" },
  { path: "/app/mock", name: "模拟面试" },
  { path: "/app/live", name: "实战助手" },
  { path: "/app/settings", name: "设置" },
  { path: "/app/nowhere", name: "应用里的死链" },
];

/* 线上真崩过的两种形状，加上同类可达的几种。改这里要连 check-partial-data 一起想：
   那一道验数据层，这一道验屏——同一批脏数据喂两处。 */
const DIRTY_WS = {
  v: 2,
  bullets: {},
  stories: [
    { id: "s1", title: "半截经历" },
    { id: "s2", title: null, org: 42, period: null, facts: null, metrics: [null, "x"], bestFor: undefined },
  ],
  opportunities: [
    { id: "o1", company: "星澜科技", stage: "applied" },
    { id: "o2", company: "远屿资本", role: "分析师", nextAction: null, risk: undefined },
    { id: "o3", company: "某公司", fit: "80", jd: null, comp: 123, updated: null },
    // V1 时代的岗位行：主键叫 slug、公司名在 meta 里，顶层没有 id 也没有 company
    {
      slug: "xinglan-ai-pm",
      meta: { company: "星澜科技", role: "AI 产品经理", status: "interviewing", updated: "2026-06-10" },
      job: { path: "jobs/xinglan-ai-pm/job.md", content: "负责 AI 产品的规划与落地。" },
      intel: { path: "jobs/xinglan-ai-pm/intel.md", content: "情报正文" },
      rounds: [
        { path: "jobs/xinglan-ai-pm/rounds/r1-debrief.md", type: "debrief", round: 1, content: "# 一面复盘\n聊了推荐策略线。" },
      ],
    },
  ],
  jobSearch: {
    at: null,
    terms: ["产品经理", null],
    hits: [{ id: "h1" }, {}, null, "not-an-object", { id: "h2", company: null, role: undefined }],
    taken: null,
  },
};

const ONLY = process.argv.includes("--only")
  ? process.argv[process.argv.indexOf("--only") + 1].split(",")
  : null;
const screens = ONLY ? SCREENS.filter((s) => ONLY.some((o) => s.name.includes(o) || s.path.includes(o))) : SCREENS;

function chromePath() {
  const mac = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  return process.env.GR_CHROME || (existsSync(mac) ? mac : "/usr/bin/google-chrome");
}

let browser;
try {
  browser = await puppeteer.launch({
    executablePath: chromePath(),
    headless: "new",
    pipe: true,
    args: process.env.CI ? ["--no-sandbox", "--disable-dev-shm-usage"] : [],
  });
} catch (e) {
  console.error("起不来浏览器：" + e.message);
  server?.close();
  process.exit(1);
}

/** 走一屏：种数据、打开、等它渲染完，回报这一屏出过什么错。 */
async function visit(path, seed, mark) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e.message || e).slice(0, 200)));
  page.on("console", (m) => {
    if (m.type() === "error") {
      const t = m.text();
      /* 网络类的报错不算这一道的事：这道验的是「渲染站不站得住」，
         而开发环境本来就没有后端在跑。 */
      if (!/Failed to load resource|net::|401|403|404|ERR_|blocked by CORS policy|Access-Control-Allow-Origin/.test(t)) {
        errors.push("[console] " + t.slice(0, 200));
      }
    }
  });
  try {
    /* 先开一个同源的空页面才能写 localStorage，再种数据、再进目标屏。 */
    await page.goto(BASE + "/login", { waitUntil: "domcontentloaded" });
    await page.evaluate(
      (s, m) => {
        localStorage.clear();
        if (s) localStorage.setItem("gr_workspace", JSON.stringify(s));
        /* 一个只属于这一次访问的记号。应用从不读写它，所以访问结束时它要么还是
           我写的那个，要么被别的屏 localStorage.clear() 掉了——后者正是并发共享
           存储的样子。用它来断言隔离，比看存档本身有用：同一轮里每屏种的存档一模
           一样，被别人盖掉也看不出来。 */
        localStorage.setItem("gr_probe", m);
      },
      seed,
      mark
    );
    await page.goto(BASE + path, { waitUntil: "networkidle2", timeout: 30000 });
    await new Promise((r) => setTimeout(r, 900));
    const state = await page.evaluate(() => ({
      crashed: !!document.querySelector(".crash"),
      /* 白屏：根节点里一个可见元素都没有 */
      empty: (document.getElementById("root")?.innerText ?? "").trim().length === 0,
      text: (document.body.innerText ?? "").slice(0, 80),
      /* 这一屏到底读到了什么存档。并发跑的前提是每屏的存储互不干扰，一旦上下文
         隔离失效，脏存档会被别的屏清掉——那时候这道检查会「全屏通过」而什么都没验，
         比失败更坏。所以把它一起带回去断言。 */
      archive: (localStorage.getItem("gr_workspace") ?? "").length,
      probe: localStorage.getItem("gr_probe") ?? "",
    }));
    return { errors, ...state };
  } catch (e) {
    return { errors: [...errors, "导航失败：" + String(e.message).slice(0, 160)], crashed: true, empty: true, archive: -1, probe: mark };
  } finally {
    await ctx.close();
  }
}

/** 把一串活儿交给 n 条并发跑完，结果按原顺序回——报告的读法不因并发而变。 */
async function pooled(items, n, run) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      for (let i = next++; i < items.length; i = next++) out[i] = await run(items[i], i);
    })
  );
  return out;
}

for (const [label, seed] of [
  ["一、脏存档（线上真崩过的那几种形状）", DIRTY_WS],
  ["二、空存档（全新用户，一条数据都没有）", null],
]) {
  console.log("\n" + label);
  const results = await pooled(screens, JOBS, (s, i) => visit(s.path, seed, `${label.slice(0, 2)}-${i}`));
  screens.forEach((s, i) => {
    const r = results[i];
    const bad = r.crashed || r.empty || r.errors.length;
    ok(
      !bad,
      `${s.name}　${s.path}`,
      bad ? (r.crashed ? "落到崩溃屏 " : r.empty ? "白屏 " : "") + (r.errors[0] ?? "") : ""
    );
  });
  /* 并发不许把这一轮跑成空转。两条一起看：存档是这一轮该有的那一份，
     且每一屏结束时读到的还是自己的记号（没被邻居的 clear 掉）。 */
  const wrongWs = results.filter((r) => (seed ? r.archive <= 0 : r.archive > 0)).length;
  const wrongMark = results.filter((r, i) => r.probe !== `${label.slice(0, 2)}-${i}`).length;
  ok(
    !wrongWs && !wrongMark,
    `每一屏各读自己的存档（并发 ${JOBS} 条互不干扰）`,
    [wrongWs ? `${wrongWs} 屏存档不对` : "", wrongMark ? `${wrongMark} 屏的记号被别的屏盖掉了` : ""].filter(Boolean).join("，")
  );
}

/* ---- 会话过期时，界面必须如实说「没登录」 ---------------------------------
   2026.08.16：会话早就失效了，侧栏还挂着他的名字和邮箱，而每个功能都回
   「请先登录」——用户对着自己的头像，不知道问题出在哪，耗了半天。所以这里
   把「过期令牌 + 界面还显示身份」焊成不许出现的组合。 */
console.log("\n三、会话过期：界面不许装作还登录着");
{
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  try {
    /* 不把这道认证回归绑在真实服务的即时响应上。故意让续期失败晚于旧脚本固定等待的
       1.2 秒：产品必须等到失败后清掉会话，验收也必须观察结果而不是猜网络时长。 */
    await page.setRequestInterception(true);
    page.on("request", (request) => {
      if (request.url().includes("/auth/v1/token?grant_type=refresh_token")) {
        setTimeout(() => {
          void request.respond({
            status: 400,
            contentType: "application/json",
            body: JSON.stringify({ error: "invalid_grant" }),
          }).catch(() => undefined);
        }, 2000);
        return;
      }
      if (request.url().includes("/api/auth/get-session")) {
        const corsHeaders = {
          "Access-Control-Allow-Origin": new URL(BASE).origin,
          "Access-Control-Allow-Credentials": "true",
          "Access-Control-Allow-Headers": "authorization, content-type",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        };
        if (request.method() === "OPTIONS") {
          void request.respond({ status: 204, headers: corsHeaders }).catch(() => undefined);
          return;
        }
        setTimeout(() => {
          void request.respond({
            status: 200,
            headers: corsHeaders,
            contentType: "application/json",
            body: JSON.stringify(null),
          }).catch(() => undefined);
        }, 250);
        return;
      }
      void request.continue().catch(() => undefined);
    });
    await page.goto(BASE + "/login", { waitUntil: "domcontentloaded" });
    /* 一份过期的令牌：结构是真的（三段、payload 可解），exp 在过去，
       refresh_token 是假的所以续不动——正是用户那天的处境。 */
    await page.evaluate(() => {
      const b64 = (o) => btoa(JSON.stringify(o)).replace(/=+$/, "");
      const payload = { sub: "u-expired", email: "expired@example.com", exp: Math.floor(Date.now() / 1000) - 3600 };
      localStorage.clear();
      localStorage.setItem(
        "gr_session",
        JSON.stringify({
          access_token: `${b64({ alg: "none" })}.${b64(payload)}.x`,
          refresh_token: "dead-refresh-token",
          email: payload.email,
          user_id: payload.sub,
          expires_at: payload.exp,
        })
      );
    });
    /* 身份显示在侧栏与账号菜单里。两个落点都看一眼：正常屏、以及走岔的地址
       （那一屏也带着应用壳，壳里就有侧栏）。 */
    for (const [index, [path, name]] of [
      ["/app", "指挥台"],
      ["/app/pipeline", "机会管线"],
    ].entries()) {
      await page.goto(BASE + path, { waitUntil: "networkidle2", timeout: 30000 });
      if (index === 0) {
        /* networkidle2 允许仍有两条连接在飞，不能证明认证续期已经结束。直接等产品
           清理会话，既容得下认证端点偶尔变慢，也不会把真正清不掉的回归放过去。 */
        await page.waitForFunction(
          () => {
            try {
              const s = JSON.parse(localStorage.getItem("gr_session") ?? "null");
              return !s?.access_token;
            } catch {
              return true;
            }
          },
          { polling: 100, timeout: 15000 }
        ).catch(() => undefined);
      }
      const shown = await page.evaluate(() => document.body.innerText);
      ok(!shown.includes("expired@example.com"), `${name}不显示过期会话的账号邮箱`);
    }
    /* 更直接的一条：应用自己认不认为「登录着」。界面上的身份全从这里来。 */
    const stillSignedIn = await page.evaluate(() => {
      try {
        const s = JSON.parse(localStorage.getItem("gr_session") ?? "null");
        return !!s?.access_token;
      } catch {
        return false;
      }
    });
    ok(!stillSignedIn, "续不动的会话已经被清掉（不留一个用不了的令牌）");
  } catch (e) {
    ok(false, "过期会话这一轮跑得完", String(e.message).slice(0, 140));
  } finally {
    await ctx.close();
  }
}

await browser.close();
server?.close();
console.log(
  fails.length
    ? `\n逐屏验收未通过：${fails.length} 屏\n` + fails.map((f) => "  · " + f).join("\n")
    : `\n逐屏验收通过：${screens.length} 屏 × 两种存档（并发 ${JOBS}），全部打得开、没有渲染期报错。`
);
process.exit(fails.length ? 1 : 0);
