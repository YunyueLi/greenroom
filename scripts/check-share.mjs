#!/usr/bin/env node
/* ============================================================================
   简历只读分享验收
   ----------------------------------------------------------------------------
   这条路的特别之处是：链接发出去之后就不归我们管了。对方在自己的手机上打开，
   打不开、打歪了、或者打开了本不该给他看的东西，我们都收不到任何反馈——他只会
   觉得这个人发了个坏链接。所以验的不是「接口回了 200」，是「别人手里那一份是不是
   还成立」。

   跑法：先起开发服务器（localhost:5347），再 node scripts/check-share.mjs
   ----------------------------------------------------------------------------
   worker 用 esbuild 打成一份包直接导进来（它 import 了 JSON，光 import 源码不行），
   D1 用 node:sqlite 顶上——真 SQL、真主键冲突、真 changes 计数，不写假 mock：
   这里要验的恰恰是「撤回之后那一行到底变成什么样」，用假的存储等于什么都没验。
   测试使用 staging、真 ES256 JWT 和完整假身份；不连接真实账号，也没有免登录旁路。
   ============================================================================ */

import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { createServer } from "node:http";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const require_ = createRequire(join(ROOT, "app-v2", "package.json"));
const workerRequire = createRequire(join(ROOT, "worker", "package.json"));
const { isShareSnapshotCurrent, shareMatchesArtifact } = await import(pathToFileURL(join(
  ROOT,
  "app-v2",
  "src",
  "lib",
  "resume-delivery-policy.mjs",
)).href);
const { createTestHarness } = await import(pathToFileURL(workerRequire.resolve("wrangler")).href);
const BASE = process.env.GR_BASE || "http://localhost:5347";
const HOSTED_API = "https://greenroom-api.ungetsu.net";
const LOCAL_DEV_API = "http://127.0.0.1:8789";

const fails = [];
const ok = (cond, msg, extra = "") => {
  console.log((cond ? "  ✓ " : "  ✗ ") + msg + (extra ? `　${extra}` : ""));
  if (!cond) fails.push(msg);
};
const head = (s) => console.log("\n" + s);

function sqlStatements(sql) {
  const clean = sql.split("\n").map((line) => line.replace(/--.*$/, "")).join("\n");
  const out = [];
  let buf = "", trigger = false;
  for (const line of clean.split("\n")) {
    if (!buf.trim() && /^\s*CREATE\s+TRIGGER\b/i.test(line)) trigger = true;
    buf += line + "\n";
    if (trigger) {
      if (/^\s*END\s*;\s*$/i.test(line)) {
        out.push(buf.trim().replace(/;\s*$/, ""));
        buf = "";
        trigger = false;
      }
      continue;
    }
    let at;
    while ((at = buf.indexOf(";")) >= 0) {
      const statement = buf.slice(0, at).trim();
      if (statement) out.push(statement);
      buf = buf.slice(at + 1);
    }
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}

/* ---- 1. 把 worker 装起来 -------------------------------------------------- */

/* 一张只在本进程存在的 Supabase 风格身份。worker 会从假 JWKS 取公钥并真的验签。 */
const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const publicJwk = { ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid: "check-share", alg: "ES256" };
const b64url = (value) => Buffer.from(value).toString("base64url");
const networkFetch = globalThis.fetch;

/* SHARE_HOST 用线上那个真值：下面要量链接有多长，量的必须是别人手里真的那一串 */
const SHARE_HOST = "s.ungetsu.net";
/* 假身份端点与 Worker 分开起。Worker 仍会通过 HTTP 取 JWKS 并验签，但分享 API
   本身由 Wrangler 的 workerd 测试服务器承载，因此 HTMLRewriter 与 D1 都是真运行时。 */
const authServer = createServer((req, res) => {
  if (req.url === "/auth/v1/.well-known/jwks.json") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ keys: [publicJwk] }));
    return;
  }
  if (req.url === "/auth/v1/user") {
    const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    try {
      const payload = JSON.parse(Buffer.from(token.split(".")[1] || "", "base64url").toString("utf8"));
      if (!payload.sub) throw new Error("missing sub");
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ id: payload.sub, email: payload.email || "", factors: [] }));
      return;
    } catch {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ message: "invalid token" }));
      return;
    }
  }
  res.writeHead(404);
  res.end();
});
await new Promise((r) => authServer.listen(0, "127.0.0.1", r));
const SUPABASE = `http://127.0.0.1:${authServer.address().port}`;
const jwtHead = b64url(JSON.stringify({ alg: "ES256", kid: "check-share", typ: "JWT" }));
const jwtBody = b64url(JSON.stringify({
  sub: "11111111-2222-3333-4444-555555555555",
  email: "check-share@example.com",
  iss: SUPABASE + "/auth/v1",
  aud: "authenticated",
  exp: Math.floor(Date.now() / 1000) + 3600,
  iat: Math.floor(Date.now() / 1000),
  role: "authenticated",
  /* 分享链路本身不是 MFA 验收。签成高保证级别，让浏览器只验证当前受保护路由，
     不再依赖开发服务器是否注入了某个 Supabase 项目；MFA 降级与挑战另有安全测试。 */
  aal: "aal2",
  session_id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
  phone: "",
  is_anonymous: false,
}));
const jwtSig = await crypto.subtle.sign(
  { name: "ECDSA", hash: "SHA-256" }, pair.privateKey, new TextEncoder().encode(jwtHead + "." + jwtBody)
);
const AUTH = `Bearer ${jwtHead}.${jwtBody}.${b64url(jwtSig)}`;
const harness = createTestHarness({
  root: ROOT,
  workers: [{
    configPath: "worker/wrangler.jsonc",
    vars: {
      APP_MODE: "staging",
      APP_ORIGINS: new URL(BASE).origin,
      API_VERSION: "1",
      SUPABASE_URL: SUPABASE,
      SHARE_ENABLED: "1",
      SHARE_HOST,
    },
    secrets: { SUPABASE_ANON_KEY: "test-anon-key" },
  }],
});
const { url: harnessUrl } = await harness.listen();
const LOCAL = harnessUrl.origin;
const worker = harness.getWorker();
const testEnv = await worker.getEnv();
const db = testEnv.SHARE;
const meter = testEnv.DB;
const shareSchema = sqlStatements(readFileSync(join(ROOT, "worker", "share-schema.sql"), "utf8"));
const meterSchema = sqlStatements(readFileSync(join(ROOT, "worker", "schema.sql"), "utf8"));
await db.batch(shareSchema.map((sql) => db.prepare(sql)));
/* 打开真实工作台时会读取账号、Credits 与学生资格。这里把同一份可重复执行的生产
   schema 装进隔离 D1，避免新增账号状态后测试页面因缺表而提前崩掉。 */
await meter.batch(meterSchema.map((sql) => meter.prepare(sql)));

const post = (path, body) =>
  fetch(LOCAL + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: AUTH },
    body: JSON.stringify(body),
  });
const clearShares = () => db.exec("DELETE FROM gr_shares");

/* ---- 2. 短码不可预测 ------------------------------------------------------ */
/* 防的是自增和时间戳。地址本身就是凭证——只读页不要登录，谁拿到地址谁就看得见——
   所以短码一旦可推，隔壁那个号一试就是别人的简历。 */
head("短码");
const codes = [];
for (let i = 0; i < 20; i++) {
  const r = await post("/api/share", { body: "<p>纸</p>", css: "", title: "甲", lang: "zh" });
  const j = await r.json();
  if (j.code) codes.push(j.code);
}
ok(codes.length === 20, "连开二十条都建成了", `${codes.length}/20`);
ok(new Set(codes).size === 20, "二十条互不重复");

const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const toNum = (c) => [...c].reduce((a, ch) => a * BigInt(ALPHABET.length) + BigInt(ALPHABET.indexOf(ch)), 0n);
const nums = codes.map(toNum).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
let minGap = null;
for (let i = 1; i < nums.length; i++) {
  const g = nums[i] - nums[i - 1];
  if (minGap === null || g < minGap) minGap = g;
}
/* 自增或按秒的时间戳，排序之后相邻两个只差个位数。真随机的二十个点撒在 9.7×10^13
   里，最近的两个也该隔着十亿以上。 */
ok(minGap !== null && minGap > 1_000_000_000n, "排序后相邻两码离得足够远（不是自增、不是时间戳）", `最近 ${minGap}`);
/* 计数器方案会把高位固定住，前四位全一样 */
ok(new Set(codes.map((c) => c.slice(0, 4))).size === 20, "前四位没有一条撞上（高位不是固定的）");
ok(new Set([...codes.join("")]).size >= 25, "一百六十个字符里用到的字符够杂");
ok(
  codes.every((c) => c.length === 8 && [...c].every((ch) => ALPHABET.includes(ch))),
  "都是八位、都在那五十六个字符里"
);

/* ---- 3. 有效链接有上限 ---------------------------------------------------- */
/* 分享不计费（见 worker 里那段注释），所以拦住无节制生成的是条数，不是价钱。
   这条要是失效了，一个账号能把库灌满，而没有任何一处会报警。 */
head("上限");
const over = await post("/api/share", { body: "<p>第二十一份</p>", css: "" });
ok(over.status === 429, "第二十一条被挡住", `HTTP ${over.status}`);
ok((await over.json()).error === "limit", "回的是 limit，界面据此说「先让几个旧的失效」");
await clearShares();

/* ---- 4. 到期回 410 -------------------------------------------------------- */
/* 「这个链接过期了」和「没这个链接」对扫码的人是两句不同的话：前者说明东西曾经在、
   现在收了，后者会让他以为自己扫错了。所以到期必须是 410，不能是 404，也不能悄悄
   把老稿子继续端出来。 */
head("有效期");
const mk = async (body, extra = {}) => (await post("/api/share", { body, css: "", lang: "zh", ...extra })).json();
const alive = await mk("<p>还在有效期里</p>");
const r1 = await fetch(`${LOCAL}/${alive.code}`);
ok(r1.status === 200, "有效期内打得开", `HTTP ${r1.status}`);
ok(
  Math.abs(Date.parse(alive.expires) - Date.now() - 7 * 86400000) < 60000,
  "默认七天，不是永久"
);

/* 把这一行的到期时间改到昨天，等于让时间过去。验的是读的那一头，不是时钟。 */
await db.prepare("UPDATE gr_shares SET expires_at=? WHERE code=?")
  .bind(new Date(Date.now() - 86400000).toISOString(), alive.code).run();
const r2 = await fetch(`${LOCAL}/${alive.code}`);
const goneHtml = await r2.text();
ok(r2.status === 410, "过期之后回 410", `HTTP ${r2.status}`);
ok(/链接已经失效/.test(goneHtml), "墓碑页写的是人话，不是一句英文错误码");
ok(!/还在有效期里/.test(goneHtml), "过期之后端出来的页面里没有原稿一个字");

/* ---- 5. 立刻失效 ---------------------------------------------------------- */
/* 撤回不是加一个标记：简历是最敏感的个人材料，他按下这一颗的意思是「那份东西别再
   存着了」。所以库里那一列必须真的空掉。 */
head("立刻失效");
const kill = await mk("<p>这一份要被撤回</p>");
const kr = await post("/api/share/revoke", { code: kill.code });
ok(kr.status === 200, "撤回接口回 200", `HTTP ${kr.status}`);
const after = await fetch(`${LOCAL}/${kill.code}`);
ok(after.status === 410, "撤回之后再取拿不到", `HTTP ${after.status}`);
const row = await db.prepare("SELECT html,revoked_at FROM gr_shares WHERE code=?").bind(kill.code).first();
ok(row && row.html === "", "库里那份稿子真的清空了，不是只加了个标记");
ok(!!(row && row.revoked_at), "留下了撤回时刻，好让老链接回 410 而不是 404");
const again = await post("/api/share/revoke", { code: kill.code });
ok(again.status === 200, "再点一次不报错");
const nobody = await post("/api/share/revoke", { code: "ZZZZZZZZ" });
ok(nobody.status === 404, "撤回别人的／不存在的码一律 404，不当探针使");

/* ---- 6. 只读页上跑不了东西 ------------------------------------------------ */
/* 稿子是客户端交上来的 HTML，而这一页从我们自己的域名发出去。有人绕过界面直接调
   接口，不该让他把可执行的东西挂在我们域名下——那是拿我们的域名去钓鱼。 */
head("只读页的边界");
const evil = await mk(
  '<div class="sheet is-page">正文<script>alert(1)</script><img src=x onerror="alert(2)"><a href="javascript:alert(3)">点</a></div>'
);
const er = await fetch(`${LOCAL}/${evil.code}`);
const eh = await er.text();
ok(!/<script>alert/.test(eh), "提交进来的 script 标签没进产物");
ok(!/onerror\s*=/i.test(eh), "on* 事件属性被摘掉了");
ok(!/javascript:/i.test(eh), "javascript: 这类地址被摘掉了");
const csp = er.headers.get("content-security-policy") || "";
ok(/default-src 'none'/.test(csp), "CSP 里 default-src 是 none：这一页不许连任何外部地址");
ok(/script-src 'sha256-/.test(csp), "脚本按哈希放行，混进来的内联脚本跑不了");
ok(/frame-ancestors 'none'/.test(csp), "不许被别人套进 iframe");
ok(/font-src 'self'/.test(csp), "字体只许同源，不会偷偷去外面取");

/* ---- 7. 搜索引擎收不进去 -------------------------------------------------- */
/* 一份被搜出来的简历，等于他自己都不知道的公开。这条要在响应头上，不能只写在
   <meta> 里——很多抓取器只看头。 */
head("noindex");
ok(/noindex/.test(er.headers.get("x-robots-tag") || ""), "只读页的响应头上有 noindex");
ok(/noindex/.test(r2.headers.get("x-robots-tag") || ""), "墓碑页的响应头上也有 noindex");
ok(/no-store/.test(er.headers.get("cache-control") || ""), "不许被中间层缓存：撤回要立刻生效");
ok((er.headers.get("referrer-policy") || "") === "no-referrer", "跳走时不把这个地址带给别人");

/* ---- 8. 字体是我们自己存的，地址由内容说了算 ------------------------------ */
/* 只读页要显示中文宋体。三条路里两条走不通：Google Fonts 大陆打不开，而收到二维码
   的人基本都在大陆；从站点按需取则会在下一次发版时改名，老链接某天就退回系统字体。
   所以字体按内容哈希存在服务端，地址只跟字节有关。
   服务端必须自己算哈希：照抄客户端报上来的 id，就等于允许任何人把自己的字节停在
   别人分享已经指着的那个地址上，把别人的简历换成另一副字形。 */
head("字体");
const FONT_DIR = join(ROOT, "app-v2", "node_modules", "@fontsource-variable", "noto-serif-sc", "files");
const oneFont = readFileSync(join(FONT_DIR, readdirSync(FONT_DIR).find((f) => f.endsWith(".woff2"))));
const realId = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", oneFont)))
  .map((b) => b.toString(16).padStart(2, "0"))
  .join("")
  .slice(0, 24);
const b64 = oneFont.toString("base64");
const wrongId = "0".repeat(24);
ok((await post("/api/share/fonts", { items: [{ id: wrongId, b64 }] })).status === 400, "id 和内容对不上就拒收");
ok(
  (await post("/api/share/fonts", { items: [{ id: realId, b64: Buffer.from("这不是字体").toString("base64") }] }))
    .status === 400,
  "不是 woff2 就拒收（/s/f/ 是公开可读的，不能变成通用文件柜）"
);
ok((await post("/api/share/fonts", { items: [{ id: realId, b64 }] })).status === 200, "对得上就收下");
const fr = await fetch(`${LOCAL}/s/f/${realId}.woff2`);
ok(fr.status === 200 && fr.headers.get("content-type") === "font/woff2", "取回来是 woff2");
ok(/immutable/.test(fr.headers.get("cache-control") || ""), "地址就是内容的哈希，所以能永久缓存");
ok(Buffer.from(await fr.arrayBuffer()).equals(oneFont), "取回来的字节和存进去的一模一样");
/* 字体没登记就不该发链接：链接已经能打开、字体还没到的话，头几秒扫码的人看到的是
   系统字体那一版，而他不会知道，也没法重发。 */
const lack = await post("/api/share", { body: "<p>纸</p>", css: "", fonts: ["a".repeat(24)] });
ok(lack.status === 409, "缺字体时不发链接", `HTTP ${lack.status}`);
await clearShares();

/* ---- 9. 走一遍真的：浏览器里排出来的纸 ------------------------------------ */
head("真建一条、真取一次");
const puppeteer = (await import(pathToFileURL(require_.resolve("puppeteer-core")).href)).default;
let browser;
try {
  browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9222", defaultViewport: null });
} catch (e) {
  console.error("\n连不上常驻的无头浏览器（127.0.0.1:9222）。这几条验不了。");
  server.close();
  process.exit(1);
}
/* 开一份隔离的浏览上下文。下面 seed() 要往 localhost:5347 的 localStorage 写夹具，
   而这台无头浏览器同时有好几条检查线在用——写进默认上下文的话，两边会互相抹掉对方
   的夹具，跑出来的红叉还都指着不相干的地方。用完 close() 掉，存储跟着一起没。 */
const bctx = await browser.createBrowserContext();
const page = await bctx.newPage();
await page.setViewport({ width: 1440, height: 950 });
const apiTrace = [];
page.on("response", (response) => {
  const url = new URL(response.url());
  if ([HOSTED_API, LOCAL_DEV_API].some((origin) => response.url().startsWith(origin + "/"))) {
    apiTrace.push(`${response.request().method()} ${url.pathname} -> ${response.status()}`);
  }
});
page.on("requestfailed", (request) => {
  const url = new URL(request.url());
  if ([HOSTED_API, LOCAL_DEV_API].some((origin) => request.url().startsWith(origin + "/"))) {
    apiTrace.push(`${request.method()} ${url.pathname} -> ${request.failure()?.errorText || "failed"}`);
  }
});
/* 托管客户端不再接受 gr_backend 覆盖。浏览器验收必须在网络层把前端固定的 API
   （开发态 127.0.0.1:8789、发布态正式域名）精确转到本进程的假 Worker；否则测试稿
   可能落到错误环境。除此之外不拦截，也不把真实凭据带进测试。 */
await page.setRequestInterception(true);
page.on("request", async (request) => {
  const apiOrigin = [HOSTED_API, LOCAL_DEV_API].find((origin) => request.url().startsWith(origin + "/"));
  if (!apiOrigin) {
    await request.continue();
    return;
  }
  try {
    const target = LOCAL + request.url().slice(apiOrigin.length);
    const headers = { ...request.headers() };
    for (const name of ["host", "content-length", "accept-encoding", "connection"]) delete headers[name];
    if (!headers.authorization) headers.authorization = AUTH;
    const method = request.method();
    const response = await networkFetch(target, {
      method,
      headers,
      body: method === "GET" || method === "HEAD" ? undefined : request.postData(),
    });
    await request.respond({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: Buffer.from(await response.arrayBuffer()),
    });
  } catch (error) {
    await request.abort("failed");
    console.error("本地分享 API 转发失败：", error);
  }
});

const RESUME_A = `林一帆
产品经理　杭州　yifan@example.com　138-0000-0000

工作经历
星澜科技｜产品经理｜增长组｜杭州｜2021.03 至今
- 带过一条推荐策略线，把首页点击率做上去了 12%
- 上线过两个系统，覆盖三千万日活

教育经历
远屿大学｜｜｜杭州｜2014—2018
- 计算机科学与技术　GPA 3.8/4.0
`;
const RESUME_B = RESUME_A.replace("林一帆", "周砚舟").replace("三千万日活", "五千万日活");

async function seed(text) {
  await page.goto(`${BASE}/app/studio`, { waitUntil: "domcontentloaded" });
  await page.evaluate(
    ({ t, token }) => {
      /* /app 是收费产品边界，分享验收也必须带一份通过同一套签名校验生成的
         测试会话；不能靠路由旁路回到历史匿名模式。 */
      localStorage.setItem(
        "gr_session",
        JSON.stringify({
          access_token: token,
          user_id: "11111111-2222-3333-4444-555555555555",
          email: "check-share@example.com",
          expires_at: Math.floor(Date.now() / 1000) + 3600,
        })
      );
      /* 这份本地夹具已经完整写入，归属也明确；分享验收不再等待一轮无关的云端同步。 */
      localStorage.setItem(
        "gr_owner",
        JSON.stringify({ uid: "11111111-2222-3333-4444-555555555555", hydrated: true })
      );
      localStorage.setItem(
        "gr_workspace",
        JSON.stringify({
          v: 2,
          savedAt: new Date().toISOString(),
          opportunities: [],
          stories: [],
          bullets: {},
          resumeText: t,
          touched: true,
        })
      );
      /* 工作室现在从账号隔离的草稿恢复编辑态；只写历史 workspace 会停在资产首页，
         量不到真实 A4，也就无法验证浏览器中的分享链路。 */
      localStorage.setItem(
        "gr_resume_studio_draft_v1:11111111-2222-3333-4444-555555555555",
        JSON.stringify({ text: t, at: new Date().toISOString(), blank: false })
      );
      localStorage.setItem("gr_studio_view", "edit");
      localStorage.setItem("gr_lang", "zh");
      localStorage.removeItem("gr_backend");
    },
    { t: text, token: AUTH.slice("Bearer ".length) }
  );
  await page.goto(`${BASE}/app/studio`, { waitUntil: "networkidle2" });
  try {
    await page.waitForSelector(".sheet.is-page", { timeout: 20000 });
  } catch (error) {
    const state = await page.evaluate(() => ({
      path: location.pathname,
      title: document.title,
      text: (document.body?.innerText || "").slice(0, 1600),
      storageKeys: Object.keys(localStorage).filter((key) => !/session|token|secret/i.test(key)).sort(),
    }));
    console.error("材料工作室没有渲染 A4：", state);
    throw error;
  }
  await page.evaluate(() => document.fonts?.ready);
  await new Promise((r) => setTimeout(r, 600));
}

/** 同一份正文分别改变四种真实纸面状态；它们都必须得到不同的 buildSnapshot hash。 */
const paperIdentityHashes = () => page.evaluate(async () => {
  const { buildSnapshot } = await import("/src/lib/resume-share.ts");
  const root = document.querySelector(".studio-doc-wrap");
  if (!root) throw new Error("missing visible resume surface");
  const capture = async () => (await buildSnapshot({ root })).hash;
  const base = await capture();
  const pages = [...root.querySelectorAll(".sheet.is-page")];
  if (!pages.length) throw new Error("missing visible resume pages");

  /* SheetStyle 的最终值就在每张纸的内联 CSS 变量上；正文不变，只改字号变量。 */
  const priorSizes = pages.map((paper) => ({
    value: paper.style.getPropertyValue("--sh-size"),
    priority: paper.style.getPropertyPriority("--sh-size"),
  }));
  pages.forEach((paper) => paper.style.setProperty("--sh-size", "11.25pt"));
  const style = await capture();
  pages.forEach((paper, index) => {
    const prior = priorSizes[index];
    if (prior.value) paper.style.setProperty("--sh-size", prior.value, prior.priority);
    else paper.style.removeProperty("--sh-size");
  });

  /* hiddenEntries 的纸面结果是对应条目从所有分页副本中消失。 */
  const entries = [...root.querySelectorAll(".sheet.is-page .sheet-entry")];
  if (!entries.length) throw new Error("missing resume entry fixture");
  const entrySlots = entries.map((entry) => ({ entry, parent: entry.parentNode, next: entry.nextSibling }));
  entries.forEach((entry) => entry.remove());
  const hidden = await capture();
  [...entrySlots].reverse().forEach(({ entry, parent, next }) => parent?.insertBefore(entry, next));

  /* hiddenSchoolTags 的最终纸面差异是事实标签存在或不存在。夹具学校未必命中目录，
     因此没有真实标签时就在同一生产 DOM 槽位放一枚，再验证隐藏后的快照不同。 */
  const existingTags = [...root.querySelectorAll(".sheet.is-page .sheet-school-tag")];
  let schoolTags;
  if (existingTags.length) {
    const tagSlots = existingTags.map((tag) => ({ tag, parent: tag.parentNode, next: tag.nextSibling }));
    existingTags.forEach((tag) => tag.remove());
    schoolTags = await capture();
    [...tagSlots].reverse().forEach(({ tag, parent, next }) => parent?.insertBefore(tag, next));
  } else {
    const identities = [...root.querySelectorAll(".sheet.is-page .sheet-entry-identity")];
    const added = identities.map((identity) => {
      const tag = document.createElement("span");
      tag.className = "sheet-school-tag";
      tag.textContent = "TEST SCHOOL TAG";
      identity.appendChild(tag);
      return tag;
    });
    schoolTags = await capture();
    added.forEach((tag) => tag.remove());
  }

  /* 免费水印属于可见交付身份；有水印的环境测“去掉”，无水印的环境测“加上”。 */
  const existingWatermarks = [...root.querySelectorAll(".sheet.is-page [data-watermark]")];
  let watermark;
  if (existingWatermarks.length) {
    const watermarkSlots = existingWatermarks.map((mark) => ({ mark, parent: mark.parentNode, next: mark.nextSibling }));
    existingWatermarks.forEach((mark) => mark.remove());
    watermark = await capture();
    [...watermarkSlots].reverse().forEach(({ mark, parent, next }) => parent?.insertBefore(mark, next));
  } else {
    const added = pages.map((paper) => {
      const mark = document.createElement("div");
      mark.className = "sheet-watermark";
      mark.dataset.watermark = "";
      mark.textContent = "GREENROOM FREE PREVIEW";
      paper.appendChild(mark);
      return mark;
    });
    watermark = await capture();
    added.forEach((mark) => mark.remove());
  }

  return { base, style, hidden, schoolTags, watermark, restored: await capture() };
});

/** 在页面里走 lib/resume-share.ts 那条真路：冻稿、挑字体、登记、换短码 */
const makeShare = () =>
  page.evaluate(async () => {
    const m = await import("/src/lib/resume-share.ts");
    const snap = await m.buildSnapshot();
    const link = await m.createShare(snap);
    const sheet = document.querySelector(".sheet");
    const family = sheet ? getComputedStyle(sheet).fontFamily.trim() : "";
    return {
      link,
      fonts: snap.fonts.length,
      css: snap.css.length,
      body: snap.body.length,
      systemOriginal: /^(?:SimSun|"Songti SC"|STSong|宋体)/.test(family),
    };
  });

await seed(RESUME_A);
head("分享快照当前性");
const paperHashes = await paperIdentityHashes();
ok(paperHashes.restored === paperHashes.base, "纸面状态还原后得到同一枚快照指纹");
for (const [field, label] of [
  ["hidden", "隐藏经历"],
  ["schoolTags", "院校标签显隐"],
  ["style", "版式"],
  ["watermark", "水印"],
]) {
  ok(paperHashes[field] !== paperHashes.base, `${label}变化会改变最终纸面指纹`);
}
const shareArtifact = {
  resumeFileId: "file-check-share",
  documentId: "base-check-share",
  revision: 1,
  textHash: "same-resume-body",
  language: "zh",
};
const savedPaperLink = {
  code: "PAPERHASH",
  url: "https://s.ungetsu.net/PAPERHASH",
  hash: paperHashes.base,
  resumeFileId: shareArtifact.resumeFileId,
  documentId: shareArtifact.documentId,
  revision: shareArtifact.revision,
  contentHash: shareArtifact.textHash,
  language: shareArtifact.language,
};
ok(isShareSnapshotCurrent(savedPaperLink, shareArtifact, paperHashes.base), "正文与纸面均相同时可复用旧链接");
ok(shareMatchesArtifact(savedPaperLink, shareArtifact), "打开分享面板时可先恢复同一成品身份的候选链接");
ok(!shareMatchesArtifact({ ...savedPaperLink, documentId: "other-document" }, shareArtifact), "不同简历的链接不会在校验期间短暂显示");
ok(
  [paperHashes.hidden, paperHashes.schoolTags, paperHashes.style, paperHashes.watermark]
    .every((hash) => !isShareSnapshotCurrent(savedPaperLink, shareArtifact, hash)),
  "正文相同但任一纸面身份变化时不复用旧链接",
);
let shareA;
try {
  shareA = await makeShare();
} catch (error) {
  console.error("分享 API 请求轨迹：", apiTrace);
  throw error;
}
ok(!!shareA.link.code, "从屏幕上那几张纸真的换回了一个短码", shareA.link.code);
ok(
  shareA.fonts > 0 || shareA.systemOriginal,
  "需要兜底时挑出字体分片；命中系统原版时不重复打包",
  shareA.fonts ? `${shareA.fonts} 片` : "系统原版命中",
);
ok(shareA.fonts < 101, "只带用得到的那几片，不是把 101 片全搬走", `${shareA.fonts} 片`);

/* ---- 10. 链接短到能扫 ----------------------------------------------------- */
/* 链接每长一截，二维码就多一档密度；密度上去了，隔着手机屏幕的反光就容易扫不出来，
   而扫不出来这件事我们永远收不到反馈。 */
ok(
  shareA.link.url === `https://${SHARE_HOST}/${shareA.link.code}`,
  "短链挂在短域名的根路径上",
  shareA.link.url
);
ok(shareA.link.url.length <= 30, "整条链接不超过三十个字符", `${shareA.link.url.length} 个`);

/* ---- 11. 只读页打开是宋体的中文 ------------------------------------------- */
head("只读页");
const view = await bctx.newPage();
await view.setViewport({ width: 390, height: 844 });
const fontHits = [];
view.on("response", (r) => {
  if (/\/s\/f\/[0-9a-f]{24}\.woff2$/.test(r.url())) fontHits.push(r.status());
});
await view.goto(`${LOCAL}/${shareA.link.code}`, { waitUntil: "networkidle2" });
await view.evaluate(() => document.fonts.ready);
await new Promise((r) => setTimeout(r, 400));

const typo = await view.evaluate(() => {
  const sheet = document.querySelector(".sheet");
  const fam = sheet ? getComputedStyle(sheet).fontFamily : "";
  /* check() 只有在字体真的可用于这段文字时才回 true——退回系统字体时它是 false */
  const loaded = document.fonts.check('12px "Noto Serif SC Variable"', "林一帆产品经理");
  const faces = [];
  document.fonts.forEach((f) => faces.push(f.family + ":" + f.status));
  const sheetEl = document.querySelector(".sheet");
  return {
    fam,
    loaded,
    originalFirst: /^(?:SimSun|"Songti SC"|STSong|宋体)/.test(fam.trim()),
    fallbackDeclared: /Noto Serif SC/.test(fam),
    faces,
    text: document.body.innerText.slice(0, 400),
    w: sheetEl ? sheetEl.getBoundingClientRect().width : 0,
    docW: document.documentElement.scrollWidth,
    winW: window.innerWidth,
    anchors: [...document.querySelectorAll("a")].map((a) => a.getAttribute("href") || ""),
    controls: document.querySelectorAll("script[src],iframe,form,input,button,textarea,select").length,
  };
});
/* 产品现在优先使用设备上的原版宋体，缺少时才加载可分发的思源宋体。测试机有
   Songti SC，因此浏览器不会请求 /s/f/；这不是加载失败。字体上传/读取本身已在上面
   用真实 Worker 路径验证，这里只要求“原版优先 + 自托管 fallback 声明完整”。 */
ok(typo.originalFirst && typo.fallbackDeclared, "纸上优先使用系统原版宋体，并保留思源宋体兜底", typo.fam.slice(0, 80));
ok(typo.originalFirst || typo.loaded, "系统原版或自托管兜底至少有一条真实可用字体路径");
ok(
  (fontHits.length === 0 && typo.originalFirst) || (fontHits.length > 0 && fontHits.every((s) => s === 200)),
  "有系统原版时不重复下载；需要兜底时每个字体分片都从自己的 /s/f/ 成功取得",
  fontHits.length ? `${fontHits.length} 片` : "系统原版命中"
);
ok(
  typo.originalFirst || typo.faces.some((f) => /Noto Serif SC.*loaded/.test(f)),
  "系统原版已命中，或自托管兜底字体状态为 loaded",
);
ok(/林一帆/.test(typo.text), "简历正文真的在页面上");

/* 收到二维码的人在手机上打开。纸是固定宽度的，缩不下来就得左右拖着看 */
ok(typo.docW <= typo.winW + 2, "在 390 宽的手机上不横向溢出", `文档 ${typo.docW} / 视口 ${typo.winW}`);

/* ---- 12. 页面上没有任何能连回账号的东西 ----------------------------------- */
/* 简历上的姓名电话是他自己要发出去的内容；账号是另一件事。收到链接的人不该顺着它
   摸到「这个人在用什么产品、账号是哪个、还有哪些别的简历」。 */
const pageSrc = await (await fetch(`${LOCAL}/${shareA.link.code}`)).text();
const leaks = ["supabase", "user_id", "Authorization", "greenroom", "ungetsu", "gr_workspace", "登录", "Sign in"];
const found = leaks.filter((s) => pageSrc.includes(s));
ok(found.length === 0, "页面里没有产品、账号、登录这些词", found.join(" "));
const owner = (await db.prepare("SELECT user_id FROM gr_shares WHERE code=?").bind(shareA.link.code).first()).user_id;
ok(!pageSrc.includes(owner), "行上存的那个账号标识没有出现在页面上");
ok(typo.controls === 0, "页面上没有任何能点、能填、能跑的控件");
/* 唯一允许的链接是简历自己写着的联系方式 */
ok(
  typo.anchors.every((h) => /^(mailto:|tel:)/i.test(h) || RESUME_A.includes(h.replace(/^https?:\/\//, ""))),
  "页面上没有一条通向我们的链接",
  typo.anchors.join(" ")
);

/* ---- 13. 改了主档，老链接看到的还是当时那一份 ----------------------------- */
/* 这是整件事的地基：投出去的东西不该在背后被改。存引用而不是存快照，就会出现
   「他周三改了一句话，周一发出去的那个二维码跟着变了」——而两边都不会知道。 */
head("快照");
await seed(RESUME_B);
const shareB = await makeShare();
ok(shareB.link.code !== shareA.link.code, "改完再发是另一个短码");

const oldPage = await (await fetch(`${LOCAL}/${shareA.link.code}`)).text();
const newPage = await (await fetch(`${LOCAL}/${shareB.link.code}`)).text();
ok(oldPage.includes("林一帆") && !oldPage.includes("周砚舟"), "老链接看到的还是改之前那一份");
ok(oldPage.includes("三千万日活") && !oldPage.includes("五千万日活"), "改过的那句话没有渗进老链接");
ok(newPage.includes("周砚舟"), "新链接看到的是现在这一份");

/* ---- 14. 线上那一条（给了地址才验） --------------------------------------- */
/* 上面十三节全在本地跑，而线上多了一层本地永远看不见的东西：Cloudflare 的边缘会往
   text/html 响应里插一段 Web Analytics 的 beacon（`<script src=…cloudflareinsights…>`）。
   两个坑叠在一起，所以这一条必须单独验：
   · 它只在请求头声明 Accept: text/html 时才插——curl 默认那个通配的 Accept 量不出
     来，拿它去逐字节比对本地和线上，还会得到「完全一致」这个错结论；
   · 响应头上那条 CSP 会拦住它执行，所以肉眼看页面也没有异常，只有控制台里一行报错。
   拦住了不等于没事：这一页的合同是「不连任何外部地址」，简历页上出现一个指向第三方
   的 script 标签就已经破约了——今天靠 CSP 兜住，哪天 CSP 松一格，简历的访问就开始
   报给第三方，而我们收不到任何反馈。这一条只在给了真实短链时跑：
     GR_LIVE=https://s.ungetsu.net/xxxxxxxx node scripts/check-share.mjs */
if (process.env.GR_LIVE) {
  head("线上");
  const LIVE = process.env.GR_LIVE;
  /* 照浏览器那套请求头发，否则边缘不插，这一条就等于没验 */
  const lr = await fetch(LIVE, {
    headers: {
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
    },
  });
  const lh = await lr.text();
  ok(lr.status === 200, "线上短链打得开", `HTTP ${lr.status}`);
  ok(/noindex/.test(lr.headers.get("x-robots-tag") || ""), "线上响应头上有 noindex");
  ok(/default-src 'none'/.test(lr.headers.get("content-security-policy") || ""), "线上带着那条 CSP");
  ok(!/<script[^>]+src=/i.test(lh), "线上端出来的页面里没有外部 script 标签（边缘没往简历里插东西）");
  ok(!/cloudflareinsights|beacon\.min\.js/i.test(lh), "没有统计 beacon 被插进来");
}

/* ---- 收尾 ---------------------------------------------------------------- */
await view.close();
await page.close();
/* 关掉隔离上下文，写进去的夹具跟着一起没，别人下一轮看到的是干净的存储 */
await bctx.close();
browser.disconnect();
await harness.close();
authServer.close();

console.log("");
if (fails.length) {
  console.error(`不合格 ${fails.length} 条：`);
  for (const f of fails) console.error("  · " + f);
  process.exit(1);
}
console.log("简历只读分享：全部通过");
