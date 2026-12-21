#!/usr/bin/env node
/* ============================================================================
   壳与全站层的卡口
   ----------------------------------------------------------------------------
   2026.08.12 全站逐屏走查在壳这一层挖出六件硬伤。它们的共同点是：每一件都不在
   某一屏里，而在所有屏共用的那一层，所以谁改自己那一屏都碰不到，也就一直留着。
   这个脚本把六件各自焊死。

   一、指挥台说第一句话就撞死（走查 1.1）。没登录时后端回 401，界面把后端那句中文
       原样贴到屏上，英文界面也是中文；唯一的按钮是「再试一次」，按了还是 401。
       根因是 lib/agent.ts 落盘前把 ApiError 拍成了 e.message，类型死在那一步，
       字典里 err_login_needed / err_no_key / err_offline / cr_out 四条全成死代码。
   二、落地页 / 登录 / 注册 / 定价 / 入职引导五屏不认深色（走查 8.1）。
   三、十七条路由的 <title> 一字不差（走查 8.3）。
   四、法务页只有中文一份，且锁死浅色（走查 8.4）。
   五、服务商名字和说明是写死的中文（走查 8.6）。
   六、示例人物用了仓库主人本人的英文名（走查 1.2）——这一条是公开仓的泄漏边界。

   跑法：先起开发服务器（localhost:5347），再 node scripts/check-shell.mjs
   浏览器：连常驻的 127.0.0.1:9222；连不上自己起一个。
   自己开一个独立的浏览器上下文（不共用 localStorage）——那台无头浏览器同时有十条
   线在用，别人的脚本会往 gr_lang / gr_prefs 里写，而 i18n 的 LangProvider 听
   storage 事件实时换语言。第一版没隔离，断言红一半而代码是好的。
   ============================================================================ */

import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const req = createRequire(join(ROOT, "app-v2", "package.json"));
const puppeteer = (await import(pathToFileURL(req.resolve("puppeteer-core")).href)).default;
const BASE = process.env.GR_BASE || "http://localhost:5347";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const fails = [];
let count = 0;
const ok = (cond, msg, extra = "") => {
  count++;
  console.log((cond ? "  ✓ " : "  ✗ ") + msg + (extra ? `　${extra}` : ""));
  if (!cond) fails.push(msg);
};
const head = (s) => console.log("\n" + s);

/* ==========================================================================
   静态部分：不需要浏览器
   ========================================================================== */

head("五、托管产品不保留用户服务商名册（走查 8.6）");
{
  /* 旧版允许用户选择模型服务商、填写 BYOK，甚至连接 Ollama / LM Studio。本产品现在
     是统一计费的托管 SaaS；保留一份未引用名册会让旧设置被重新接回而不触发评审。 */
  const providers = join(ROOT, "app-v2/src/lib/providers.ts");
  ok(!existsSync(providers), "旧模型服务商名册已经删除");
  const api = readFileSync(join(ROOT, "app-v2/src/lib/api.ts"), "utf8");
  ok(/const HOSTED = "https:\/\/greenroom-api\.ungetsu\.net"/.test(api), "客户端只认官方托管后端");
  ok(/export function setBackend[\s\S]*?clearBackend\(\)/.test(api), "历史后端写入调用只能触发清理");

  const dict = readFileSync(join(ROOT, "app-v2/src/i18n.tsx"), "utf8");
  ok(!/prov_(?:name|note|group)_(?:ollama|lmstudio|local)/.test(dict), "界面字典不再保留本机模型叙述");
}

head("六、全仓不许出现真人信息（AGENTS.md 硬约束）");
{
  /* 防的是：示例数据里用真人。原来 data/demo.ts 的示例人物用的是作者本人的英文名和邮箱，
     用的是仓库主人自己的名字和邮箱前缀，而这个仓库要往公开仓同步。
     示例只用 examples/demo-workspace/ 那套虚构人物（林一帆 / 星澜科技 / 远屿资本）。

     只扫会随产物或公开仓走出去的目录。README / LICENSE 里的作者署名是他自己的
     公开身份，不在这条约束里，所以不扫仓库根的说明文件。 */
  /* 名字本身不写在这个文件里，用码位拼出来：不然这个脚本自己就是一处命中，
     而且它会随仓库一起公开。 */
  const chars = (...cp) => String.fromCodePoint(...cp);
  const REAL = [
    { name: "真实中文姓名", re: new RegExp(chars(0x5389, 0x4e91, 0x8d8a), "g") },
    { name: "作者本人的英文名（示例人物不许用）", re: /\bCa\u0073pian\b/gi },
    { name: "作者本人的邮箱前缀", re: /\bxuanl\u0079y\b/gi },
  ];
  /* 原来这里有一张「已知的注释里还留着真人名」的明账，四个文件。2026.08.13 全部清完，
     按当时写下的话把表删掉——豁免表留着就会变成永久豁免。现在这条断言零容忍。 */
  const KNOWN = new Set();
  const DIRS = ["app-v2/src", "app-v2/public/legal", "worker/src", "scripts", "docs", "examples", "prompts"];
  const SKIP = /node_modules|\.git|dist|\.venv/;
  const files = [];
  for (const d of DIRS) {
    const abs = join(ROOT, d);
    if (!existsSync(abs)) continue;
    (function walk(p) {
      if (SKIP.test(p)) return;
      const st = statSync(p);
      if (st.isDirectory()) {
        for (const e of readdirSync(p)) walk(join(p, e));
        return;
      }
      if (/\.(ts|tsx|js|mjs|jsx|json|md|html|css|py)$/.test(p)) files.push(p);
    })(abs);
  }
  const hits = [];
  const known = [];
  for (const f of files) {
    const text = readFileSync(f, "utf8");
    const rel = relative(ROOT, f);
    for (const r of REAL) {
      if (!r.re.test(text)) continue;
      r.re.lastIndex = 0;
      (KNOWN.has(rel) ? known : hits).push(`${rel}：${r.name}`);
    }
  }
  ok(files.length > 200, "扫到了足够多的文件（别因为路径写错而空跑通过）", `${files.length} 个`);
  ok(hits.length === 0, "示例数据与界面里没有真实姓名、真人英文名、真人邮箱", [...new Set(hits)].slice(0, 6).join("；"));
  /* 防的是明账越挂越长：清一处就从 KNOWN 里删一行，不许往里加。 */
  ok(known.length <= KNOWN.size, "注释里的历史记述没有多出新的一处", known.join("；"));

  /* 防的是：换名字时只换了一半，示例人物的名字和邮箱前缀对不上（走查 1.2 的老毛病，
     ResumeStudio 的注释里记着「写死过 alex@，改名之后简历上就成了新名字配 alex@」）。 */
  const demo = readFileSync(join(ROOT, "app-v2/src/data/demo.ts"), "utf8");
  const me = demo.match(/export const me = \{[\s\S]*?\n\};/);
  ok(!!me && /name: "林一帆"/.test(me[0]), "示例人物就是虚构世界里那一个（林一帆）");
  ok(!!me && /handle: "linyifan"/.test(me[0]), "邮箱前缀跟名字对得上（简历样张上要拼成一个人）");

  /* 防的是：真实邮箱域名混进示例。允许 example.com / example.invalid（保留域名）、
     greenroom.dev（占位）、以及运营者对外公开的 ungetsu.net。 */
  const OK_DOMAIN = /^(example\.(com|invalid|org|net)|greenroom\.(dev|app)|ungetsu\.net|greenroom\.ungetsu\.net)$/;
  const mails = new Set();
  for (const f of files) {
    if (!/app-v2\/src|examples|prompts/.test(f)) continue;
    for (const m of readFileSync(f, "utf8").matchAll(/[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g)) {
      if (!OK_DOMAIN.test(m[1])) mails.add(`${relative(ROOT, f)}：${m[0]}`);
    }
  }
  ok(mails.size === 0, "示例与界面里的邮箱都落在保留域名上", [...mails].slice(0, 4).join("；"));
}

head("四、法务页中英各一份，且跟着主题走（走查 8.4）");
{
  /* 防的是：只出中文一份。英文界面点页脚的 Privacy 进的是 lang="zh-CN" 的中文页。 */
  const dir = join(ROOT, "app-v2/public/legal");
  const want = ["privacy.html", "privacy.en.html", "terms.html", "terms.en.html"];
  const have = existsSync(dir) ? readdirSync(dir) : [];
  ok(
    want.every((f) => have.includes(f)),
    "四份产物都生成了（中英各两页）",
    want.filter((f) => !have.includes(f)).join(" ")
  );
  if (want.every((f) => have.includes(f))) {
    const en = readFileSync(join(dir, "privacy.en.html"), "utf8");
    const zh = readFileSync(join(dir, "privacy.html"), "utf8");
    ok(/<html lang="en"/.test(en), "英文那份的 html lang 是 en");
    ok(/<html lang="zh-CN"/.test(zh), "中文那份的 html lang 是 zh-CN");
    /* 防的是：文件名对、内容还是中文（复制文件时最容易犯的错） */
    /* 正文才算。<script> 里是注释，顶栏那颗语言按钮上写着「中文」是它本来就该写的字
       （按钮上写目标语言，不写当前语言），两处都不是正文。 */
    const body = en
      .replace(/<script[\s\S]*?<\/script>/g, "")
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<nav class="top"[\s\S]*?<\/nav>/g, "");
    ok(!HAN.test(body), "英文那份的正文里没有中文", (body.match(/[一-鿿]{2,}/) ?? [""])[0]);
    ok(/Privacy Policy/.test(en) && /隐私政策/.test(zh), "两份各是各的标题");
    /* 防的是：写死 color-scheme: light，深色偏好下点进来是一整张白页。 */
    ok(/\[data-theme="dark"\]/.test(en) && /\[data-theme="dark"\]/.test(zh), "两份都带深色一套色值");
    ok(/gr_prefs/.test(en) && /gr_prefs/.test(zh), "两份都在开机时按偏好挂 data-theme");
    /* 防的是：语言对不上时没有出路。这两页是静态 HTML，不经过前端路由，
       链接过来的地方（定价页页脚）给的是中文那份的地址，所以页面自己要兜住。 */
    ok(/gr_lang/.test(zh) && /privacy\.en\.html/.test(zh), "中文那份会按界面语言换到英文那份");
    ok(/gr_lang/.test(en) && /privacy\.html/.test(en), "英文那份会按界面语言换回中文那份");
  }
}

/* ==========================================================================
   浏览器部分
   ========================================================================== */

let browser;
let ownBrowser = false;
for (let i = 0; i < 10; i++) {
  try {
    browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9222", defaultViewport: null });
    break;
  } catch {
    /* 常驻那台正被别的脚本抢着连，等一下重试；一直连不上就自己起一个 */
    if (i < 9) {
      await sleep(1200);
      continue;
    }
    const shell = process.env.GR_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
    browser = await puppeteer.launch({ executablePath: shell, headless: "new" });
    ownBrowser = true;
  }
}

/* 独立上下文：localStorage 不和别的脚本共用（见文件开头） */
const ctx = await browser.createBrowserContext();
const page = await ctx.newPage();
await page.setViewport({ width: 1440, height: 900 });

/** 把本机状态压成已知的样子。每次导航前都压——同一个上下文里前一段测试也会写。 */
async function seed({ lang = "en", theme = "dark" } = {}) {
  await page.goto(BASE + "/app", { waitUntil: "domcontentloaded" });
  await page.evaluate(
    (lang, theme) => {
      localStorage.clear();
      localStorage.setItem("gr_lang", lang);
      localStorage.setItem(
        "gr_prefs",
        JSON.stringify({ theme, paper: "cool", showTrace: true, stream: true, avatarStyle: "pixelArt", meAvatar: "initials", v: 2 })
      );
      localStorage.setItem("gr_ai", "0");
    },
    lang,
    theme
  );
}

/* ---- 一、401 与四条错误分支 ------------------------------------------------- */

/** 让 /api/agent 按指定方式失败。null = 直接断掉连接（连不上那一路）。 */
async function fakeAgent(reply) {
  await page.setRequestInterception(true);
  page.removeAllListeners("request");
  /* 托管后端在另一个域（lib/api.ts 的 HOSTED），所以假响应必须自带跨域头，
     预检那一发 OPTIONS 也得自己应。第一版没给，浏览器把假响应整个挡掉，
     fetch 抛错，四条分支全落成「连不上」——测的东西全对，结论全错。 */
  const CORS = {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "*",
    "access-control-allow-methods": "POST, OPTIONS",
  };
  page.on("request", (r) => {
    if (!/\/api\/(agent|gen)\b/.test(r.url())) return void r.continue().catch(() => {});
    if (r.method() === "OPTIONS") return void r.respond({ status: 204, headers: CORS }).catch(() => {});
    if (reply === null) return void r.abort("failed").catch(() => {});
    r.respond({
      status: reply.status,
      contentType: reply.type ?? "application/json",
      headers: CORS,
      body: reply.body,
    }).catch(() => {});
  });
}

/** 在指挥台说一句话，回来的是屏上那条红条和它旁边的可点去处。 */
async function sayHello() {
  await page.goto(BASE + "/app", { waitUntil: "networkidle2" });
  await sleep(1400);
  const box = await page.$(".chat-composer .hc-input");
  if (!box) return { err: null, links: [] };
  await box.type("hello");
  await sleep(150);
  const run = await page.$(".chat-composer-row .hc-run");
  if (run) await run.click();
  await sleep(2600);
  return page.evaluate(() => {
    const e = document.querySelector(".chat-err");
    return {
      err: e ? e.textContent.trim() : null,
      links: [...document.querySelectorAll(".chat-link")].map((x) => x.textContent.trim()),
    };
  });
}

head("一、没登录时指挥台给的是英文提示和一个真能走的去处（走查 1.1）");
{
  await seed({ lang: "en", theme: "light" });
  await fakeAgent({ status: 401, body: JSON.stringify({ error: "login", message: "请登录后使用托管服务" }) });
  const r = await sayHello();
  /* 防的是：把后端那句中文原样贴到屏上。这是走查里最刺眼的一条——英文界面报中文。 */
  ok(r.err !== null, "屏上确实出现了那条红条", r.err ?? "没有");
  ok(r.err !== null && !HAN.test(r.err), "英文界面下红条里没有一个汉字", r.err ?? "");
  /* 防的是：类型在 lib/agent.ts 那一行被拍成字符串之后，字典里那句正确的说法走不到。 */
  ok(!!r.err && /signed in/i.test(r.err), "说的是字典里那句 err_login_needed", r.err ?? "");
  ok(!!r.err && !/托管服务/.test(r.err), "后端原话没有漏出来");
  /* 防的是：唯一的按钮是「再试一次」——没登录按一百次都还是 401，那不是出路。 */
  ok(r.links.some((x) => /^Log in$/i.test(x)), "红条旁边有一个「去登录」，且英文界面下写的是英文", r.links.join(" / "));
  /* 防的是：给了个按钮但点了不去登录页 */
  if (r.links.some((x) => /^Log in$/i.test(x))) {
    await page.evaluate(() => {
      const b = [...document.querySelectorAll(".chat-link")].find((x) => /Log in/i.test(x.textContent));
      b?.click();
    });
    await sleep(1200);
    const at = await page.evaluate(() => location.pathname);
    ok(at === "/login", "点它真的到了登录页", at);
  }
}

head("一（续）、另外三条错误分支各说各的话，不再是死代码");
{
  const cases = [
    /* 401 但不是 login：这一路走 no-key。密钥由我们出、用户没有可填的东西之后，
       它和 login 说的是同一句（都是「要登录」），所以这里认的也是那一句。 */
    { name: "认证没过（no-key）", reply: { status: 401, type: "text/plain", body: "unauthorized" }, want: /signed in|sign in|log in/i },
    /* 402 + credits：支付还没接上，所以这一句必须给出路，不能只说一堵墙 */
    { name: "credits 用完（cr_out）", reply: { status: 402, body: JSON.stringify({ error: "credits" }) }, want: /out of credits/i },
    /* 连不上：请求直接断掉 */
    { name: "连不上（err_offline）", reply: null, want: /can't reach|cant reach/i },
  ];
  for (const c of cases) {
    await seed({ lang: "en", theme: "light" });
    await fakeAgent(c.reply);
    const r = await sayHello();
    ok(!!r.err && !HAN.test(r.err), `${c.name}：英文界面下没有汉字`, r.err ?? "没有红条");
    ok(!!r.err && c.want.test(r.err), `${c.name}：说的是这一种失败自己的那句话`, r.err ?? "");
  }
  /* 防的是：把「去登录」这个去处发给了所有失败——连不上的时候让人去登录是误导 */
  await seed({ lang: "en", theme: "light" });
  await fakeAgent(null);
  const r = await sayHello();
  ok(!r.links.some((x) => /log in/i.test(x)), "连不上时不会冒出「去登录」", r.links.join(" / "));
}

/* 后面几段不再需要拦请求 */
await page.setRequestInterception(false);
page.removeAllListeners("request");

/* ---- 二、深色 ---------------------------------------------------------------- */

head("二、壳外那几屏认深色，长相固定的那两屏明确固定（走查 8.1）");
{
  /* 防的是：给 <html> 挂 data-theme 的代码只在应用壳里，壳外五屏拿到的永远是 null，
     深色偏好和系统深色都被忽略。 */
  const FOLLOWS = ["/login", "/signup", "/onboarding", "/app"];
  for (const p of FOLLOWS) {
    await seed({ lang: "zh", theme: "dark" });
    await page.goto(BASE + p, { waitUntil: "networkidle2" });
    await sleep(700);
    const r = await page.evaluate(() => ({
      dt: document.documentElement.getAttribute("data-theme"),
      bg: getComputedStyle(document.body).backgroundColor,
      tc: document.querySelector('meta[name="theme-color"]')?.content ?? "",
    }));
    ok(r.dt === "dark", `${p} 深色偏好下 data-theme 是 dark`, String(r.dt));
    ok(r.bg === "rgb(12, 15, 14)", `${p} 页面底色真的是深的（不是只挂了个属性）`, r.bg);
    /* 防的是：地址栏跟系统走、页面跟偏好走，两边不一致时地址栏是深的、页面是亮的 */
    ok(r.tc.toLowerCase() === "#0c0f0e", `${p} 地址栏颜色跟着页面`, r.tc);
  }

  /* 落地页和定价页是另一件事：styles/landing.css 里 .lp 自带一套米白纸底的品牌配色，
     深色下没有对应的一套。所以要的不是「跟着深色」，而是「明确固定成浅色」——
     防的是有人下次把它当漏配的 Provider 顺手改成跟主题走，那会得到一张纸白页里
     镶一块黑窗（页面用 .lp 的变量，里面嵌的产品演示窗口用全局令牌）。 */
  for (const p of ["/", "/pricing"]) {
    await seed({ lang: "zh", theme: "dark" });
    await page.goto(BASE + p, { waitUntil: "networkidle2" });
    await sleep(900);
    const r = await page.evaluate(() => ({
      dt: document.documentElement.getAttribute("data-theme"),
      tc: document.querySelector('meta[name="theme-color"]')?.content ?? "",
      lpBg: document.querySelector(".lp") ? getComputedStyle(document.querySelector(".lp")).backgroundColor : "",
    }));
    ok(r.dt === "light", `${p} 深色偏好下也定死浅色（这一屏的长相是刻意固定的）`, String(r.dt));
    ok(r.tc.toLowerCase() === "#f6f7f6", `${p} 地址栏跟着这个固定的长相`, r.tc);
    ok(r.lpBg === "rgb(246, 244, 239)", `${p} 纸底还是那张纸`, r.lpBg);
  }
}

/* ---- 三、标题 ---------------------------------------------------------------- */

head("三、每条路由自己的标题，跟着界面语言走（走查 8.3）");
{
  const ROUTES = [
    "/",
    "/login",
    "/signup",
    "/pricing",
    "/onboarding",
    "/second-device",
    "/app",
    "/app/pipeline",
    "/app/discover",
    "/app/atlas",
    "/app/studio",
    "/app/stories",
    "/app/mock",
    "/app/live",
    "/app/opportunity/databricks-mosaic-pm",
    "/app/zzz",
  ];
  const seen = {};
  for (const lang of ["zh", "en"]) {
    const titles = {};
    for (const p of ROUTES) {
      await seed({ lang, theme: "light" });
      await page.goto(BASE + p, { waitUntil: "networkidle2" });
      await sleep(500);
      titles[p] = await page.title();
    }
    seen[lang] = titles;
    const uniq = new Set(Object.values(titles));
    /* 防的是：十七条路由共用 index.html 里那一句写死的标题，收藏夹里分不出哪个是哪个 */
    ok(uniq.size === ROUTES.length, `${lang}：${ROUTES.length} 条路由的标题互不相同`, `${uniq.size} 种`);
    /* 防的是：只改了标题、没接语言，或者反过来 */
    ok(
      Object.values(titles).every((x) => /greenroom/i.test(x)),
      `${lang}：每条标题都带得出品牌`
    );
  }
  /* 防的是：英文界面下标签页还是中文（走查里 html lang 已经切成 en 了，标题没跟上） */
  const enZh = Object.entries(seen.en).filter(([, v]) => HAN.test(v));
  ok(enZh.length === 0, "英文界面下没有一条标题带汉字", enZh.map(([k, v]) => `${k}→${v}`).slice(0, 3).join("；"));
  const zhHan = Object.entries(seen.zh).filter(([k, v]) => !HAN.test(v) && k !== "/app/atlas" && k !== "/app/studio");
  ok(zhHan.length <= 2, "中文界面下标题基本是中文（Atlas 这类品牌词除外）", zhHan.map(([k, v]) => `${k}→${v}`).slice(0, 3).join("；"));
  /* 防的是：切一次语言之后标题不再跟着换（effect 依赖漏了 lang） */
  ok(seen.zh["/app/pipeline"] !== seen.en["/app/pipeline"], "同一条路由换语言就换标题", `${seen.zh["/app/pipeline"]} / ${seen.en["/app/pipeline"]}`);
  /* 防的是：标题按地址栏上「输进去的那一串」算，而不是按真正落在哪一屏算。
     /app/mock/room 没有排好的场次时会跳回 /app/mock，标题得跟着落地的那一屏。 */
  await seed({ lang: "zh", theme: "light" });
  await page.goto(BASE + "/app/mock/room", { waitUntil: "networkidle2" });
  await sleep(900);
  const landed = await page.evaluate(() => location.pathname);
  const landedTitle = await page.title();
  ok(
    landedTitle === seen.zh["/app" + landed.slice(4)] || landedTitle === seen.zh[landed],
    "跳转之后标题跟着落地的那一屏，不跟着输进去的地址",
    `${landed} → ${landedTitle}`
  );

  /* 防的是：客户端换页（不重新加载）时标题不跟着走——这才是单页应用里最常漏的一半 */
  await seed({ lang: "en", theme: "light" });
  await page.goto(BASE + "/app", { waitUntil: "networkidle2" });
  await sleep(800);
  const before = await page.title();
  await page.evaluate(() => {
    const a = [...document.querySelectorAll('a[href="/app/pipeline"], a[href^="/app/pipeline"]')][0];
    if (a) a.click();
    else history.pushState({}, "", "/app/pipeline");
  });
  await sleep(1000);
  const after = await page.title();
  ok(before !== after && /Pipeline/i.test(after), "客户端换页时标题跟着换", `${before} → ${after}`);
}

/* ---- 五、设置里的服务商（真跑一遍界面） ---------------------------------------- */

head("五（续）、英文界面的设置页里没有中文服务商名（走查 8.6）");
{
  await seed({ lang: "en", theme: "light" });
  await page.goto(BASE + "/app", { waitUntil: "networkidle2" });
  await sleep(1200);
  /* 直接开到那一节：侧栏头像 → 菜单 → 设置这条路会因为登录态不同而变，
     而这一条测的是文案不是导航。 */
  const opened = await page.evaluate(() => {
    const btn = [...document.querySelectorAll("button")].find((b) => /account|settings/i.test(b.getAttribute("aria-label") ?? b.textContent ?? ""));
    btn?.click();
    return !!btn;
  });
  await sleep(700);
  let cn = [];
  const found = await page.$(".set-provgrid");
  if (!found) {
    /* 打不开就用键盘那条路：设置是全局浮层，命令面板里有它 */
    await page.keyboard.down("Meta");
    await page.keyboard.press("KeyK");
    await page.keyboard.up("Meta");
    await sleep(500);
    await page.keyboard.type("settings");
    await sleep(400);
    await page.keyboard.press("Enter");
    await sleep(800);
  }
  const has = await page.$(".set-provgrid, .set-pane");
  if (has) {
    await page.evaluate(() => {
      const nav = [...document.querySelectorAll("button, a")].find((b) => /ai assistant/i.test(b.textContent ?? ""));
      nav?.click();
    });
    await sleep(600);
    cn = await page.evaluate(() => {
      const out = [];
      const root = document.querySelector(".set-provgrid")?.closest(".set-pane") ?? document.querySelector(".set-pane");
      if (!root) return out;
      const walk = (n) => {
        if (n.nodeType === 3) {
          if (/[一-鿿]/.test(n.nodeValue)) out.push(n.nodeValue.trim());
          return;
        }
        if (n.nodeName === "SCRIPT" || n.nodeName === "STYLE") return;
        n.childNodes.forEach(walk);
      };
      walk(root);
      return out;
    });
    ok(cn.length === 0, "英文界面的「AI 助手」那一节里没有中文文本", cn.slice(0, 5).join(" / "));
  } else {
    /* 打不开设置浮层不该让这一条静默通过——上面的源码断言已经把纪律焊住了，
       但界面这一层要如实报「没验到」。 */
    ok(false, "英文界面的「AI 助手」那一节里没有中文文本", "设置浮层没打开，这一条没验到");
  }
  ok(opened || !!has, "设置浮层能打开", opened ? "" : "两条路都没打开");
}

await page.close();
await ctx.close();
if (ownBrowser) await browser.close();
else browser.disconnect();

console.log(`\n共 ${count} 条断言，${fails.length} 条没过。`);
if (fails.length) {
  for (const f of fails) console.error("  ✗ " + f);
  process.exit(1);
}
console.log("壳与全站层卡口全绿。");
