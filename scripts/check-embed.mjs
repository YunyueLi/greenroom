#!/usr/bin/env node
/* ============================================================================
   落地页展示台里不许出现访客自己的东西
   ----------------------------------------------------------------------------
   落地页把真产品嵌在展示台里跑（`/app?embed=1`）。访客多半是登录着的，而嵌进去的
   那份应用照常读本机存档、照常拉云端——于是他的真名、真简历、真机会、真对话记录
   全出现在官网首页上。他自己吓一跳；截图或投屏演示时，私人材料就真的带出去了。

   守法收在 `lib/embed.ts` 的一个判断上，工作台、对话记录、密钥配置、云同步四处
   各挡一道。这个脚本把「他的东西」种进浏览器，再打开嵌入态那一份，逐样确认看不见，
   并且确认**不在嵌入态时照常看得见**——只挡门面，不许把产品本身弄坏。

   跑法：先起开发服务器（localhost:5347），再 node scripts/check-embed.mjs
   ============================================================================ */

import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const req = createRequire(join(ROOT, "app-v2", "package.json"));
const puppeteer = (await import(pathToFileURL(req.resolve("puppeteer-core")).href)).default;
const BASE = process.env.GR_BASE || "http://localhost:5347";

let browser;
let ownBrowser = false;
try {
  browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9222", defaultViewport: null });
} catch {
  const shell = process.env.GR_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = await puppeteer.launch({ executablePath: shell, headless: "new" });
  ownBrowser = true;
}

const fails = [];
const ok = (c, m, x = "") => {
  console.log((c ? "  ✓ " : "  ✗ ") + m + (x ? `　${x}` : ""));
  if (!c) fails.push(m);
};

/* 种进去的「他的东西」。挑成一眼认得出、绝不会和示例撞的串。 */
const MINE = {
  name: "顾清源",
  email: "guqingyuan@example.invalid",
  company: "鸣潮资本",
  key: "sk-thisisapretendkeydonotuse123456",
  chat: "我昨天面完鸣潮资本了",
};
const sessionExp = Math.floor(Date.now() / 1000) + 3600;
const sessionPayload = Buffer.from(JSON.stringify({ sub: "u1", email: MINE.email, exp: sessionExp, aal: "aal2" }))
  .toString("base64url");
const TEST_SESSION = {
  access_token: `e30.${sessionPayload}.test`,
  email: MINE.email,
  user_id: "u1",
  expires_at: sessionExp,
};

const page = await browser.newPage();
await page.goto(BASE + "/icon.svg", { waitUntil: "load" });

/* 先把他原来的存档收好，跑完原样放回去 */
const backup = await page.evaluate(() => {
  const keys = ["gr_workspace", "gr_workspace_local_preview", "gr_chat", "gr_backend", "gr_session"];
  return keys.map((k) => [k, localStorage.getItem(k)]);
});
const restore = async () => {
  await page.evaluate((rows) => {
    for (const [k, v] of rows) {
      if (v === null) localStorage.removeItem(k);
      else localStorage.setItem(k, v);
    }
  }, backup);
};

/* 取示例时不能先进入普通工作区：浏览器里可能已有空账号存档，store 模块一旦加载
   就会固定读到那一份。先清空隔离沙盒，再用嵌入态加载随版本种子。真实工作区的备份
   此时仍原封不动，后面再单独种测试资料。 */
await page.evaluate(() => localStorage.removeItem("gr_workspace_local_preview"));
await page.goto(BASE + "/app/pipeline?embed=1", { waitUntil: "networkidle2" });

/* 「他的机会」拿示例里的一条改名而来：手写一个对象总会漏字段，那一屏就会白屏，
   于是这条检查看起来「他的数据没显示」，其实是崩了——两种失败长得一模一样。

   示例只活在内存里（store 只在有改动时才落盘），所以直接问运行中的模块要一份。 */
const demoWs = await page.evaluate(async () => {
  const store = await import("/src/data/store.ts");
  return JSON.parse(JSON.stringify(store.getWorkspace()));
});
if (!demoWs?.opportunities?.length) {
  console.error("示例工作台没读到，检查种子数据");
  process.exit(1);
}
await page.evaluate(
  (mine, ws, session) => {
    const one = ws.opportunities[0];
    ws.touched = true;
    ws.profile = { name: mine.name, title: "投资经理" };
    ws.resumeText = `${mine.name}\n${mine.email}\n在${mine.company}做投资`;
    ws.opportunities = [{ ...one, id: "mine-1", company: mine.company, role: "投资经理", sample: false }];
    localStorage.setItem("gr_workspace", JSON.stringify(ws));
    localStorage.setItem(
      "gr_chat",
      JSON.stringify({
        v: 1,
        threads: [{ id: "t1", title: mine.chat, at: Date.now(), msgs: [{ id: "m1", role: "user", text: mine.chat }] }],
        current: "t1",
      })
    );
    localStorage.setItem("gr_backend", JSON.stringify({ base: "", key: mine.key, model: "", provider: "deepseek" }));
    localStorage.setItem("gr_session", JSON.stringify(session));
  },
  MINE,
  demoWs,
  TEST_SESSION
);

/* ---- 一、嵌入态：他的东西一样都不许露 ---- */
console.log("\n落地页展示台里那一份（?embed=1）");
await new Promise((r) => setTimeout(r, 1200));

const leaked = await page.evaluate((mine) => {
  const text = document.body.innerText || "";
  return Object.entries(mine)
    .filter(([, v]) => text.includes(v))
    .map(([k]) => k);
}, MINE);
ok(leaked.length === 0, "他的姓名、邮箱、公司、密钥、对话标题都没出现", leaked.join("、"));

const shown = await page.evaluate(() => ({
  /* 示例公司中英各一套（见 app-v2/src/data/demo-i18n.ts），默认语言是中文，两边都认 */
  hasDemo: ["腾讯", "中金公司", "Databricks", "Goldman Sachs"].some((n) => (document.body.innerText || "").includes(n)),
  crashed: (document.body.innerText || "").includes("这一屏出错了"),
  chars: (document.body.innerText || "").length,
}));
ok(shown.chars > 200 && !shown.crashed, "界面不是空白也没崩，示例数据照常渲染", `${shown.chars} 字`);
ok(shown.hasDemo, "显示的是随版本带的示例数据");

/* 在嵌入的那一份里点几下，确认绝不改真实工作区。本地开发验收另用隔离沙盒，
   这样才能回归“改版式—刷新—仍保留”，同时不碰访客自己的 gr_workspace。 */
const before = await page.evaluate(() => localStorage.getItem("gr_workspace"));
await page.evaluate(async () => {
  const store = await import("/src/data/store.ts");
  store.setProfile({ name: "嵌入态改的名字" });
});
await new Promise((r) => setTimeout(r, 800));
const after = await page.evaluate(() => localStorage.getItem("gr_workspace"));
ok(before === after, "在展示台里点两下不会动到他真正的存档");
const localPreview = await page.evaluate(() => localStorage.getItem("gr_workspace_local_preview"));
ok(!!localPreview, "本地嵌入验收只写隔离沙盒，不伪报已保存");

/* ---- 二、不在嵌入态时，产品照常是他自己的 ---- */
console.log("\n真正在用的那一份（/app/pipeline）");
await page.goto(BASE + "/app/pipeline", { waitUntil: "networkidle2" });
await new Promise((r) => setTimeout(r, 1200));
const real = await page.evaluate((mine) => {
  const text = document.body.innerText || "";
  return { mine: text.includes(mine.company), crashed: text.includes("这一屏出错了") };
}, MINE);
ok(!real.crashed, "这一屏没崩");
ok(real.mine, "他自己的机会照常显示——只挡门面，没把产品弄坏");

/* ---- 三、展示台里那份产品要跟着落地页换语言 ---- */
console.log("\n落地页换语言，展示台里跟不跟");
await page.goto(BASE + "/", { waitUntil: "networkidle2" });
await new Promise((r) => setTimeout(r, 2000));
const frameText = async () => {
  for (const f of page.frames()) {
    if (f.url().includes("/app")) {
      try {
        return await f.evaluate(() => document.body.innerText || "");
      } catch {
        return "";
      }
    }
  }
  return "";
};
const zhFirst = (await frameText()).includes("机会管线");
ok(zhFirst, "先是中文");
await page.evaluate(() => document.querySelector(".lp-langtrigger")?.click());
await new Promise((r) => setTimeout(r, 400));
await page.evaluate(() => {
  const b = [...document.querySelectorAll(".lp-langmenu button")].find((x) => /English/i.test(x.textContent || ""));
  b?.click();
});
await new Promise((r) => setTimeout(r, 1500));
const afterSwitch = await frameText();
/* iframe 是另一个文档，只在挂载那一刻读过一次语言。靠 storage 事件跨文档同步
   （见 i18n.tsx），没有它就是外面整页英文、窗口里还是中文。 */
ok(afterSwitch.includes("Pipeline") && !afterSwitch.includes("机会管线"), "换成英文后，窗口里也跟着变英文");

await restore();
await page.close();
if (ownBrowser) await browser.close();
else browser.disconnect();

console.log(fails.length ? `\n不通过，${fails.length} 条：\n` + fails.map((f) => "  - " + f).join("\n") : "\n嵌入态验收通过。");
process.exit(fails.length ? 1 : 0);
