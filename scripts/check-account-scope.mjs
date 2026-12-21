#!/usr/bin/env node
/* ============================================================================
   同一台浏览器换账号，数据不许串
   ----------------------------------------------------------------------------
   2026-08-21 试用当场出的事：账号 A 用过之后，账号 B 在同一个 Chrome 里登录，
   看到的是 A 的简历和工作区。换 Safari 单独登录 B 才是对的，所以问题在本机这一侧。

   比显示串号更重的是后果：本机留着 A 的东西，B 一登录，同步层走的是合并，A 的机会、
   经历、简历会被推进 B 的云端行里。用的是 B 自己的令牌，服务端的行级安全挡不住。

   这里验的是 lib/local-owner.ts 那条归属判定加 lib/auth.ts 的清理，走的是 A → B → A
   这条真实顺序。不真去登录（登录要密码，只有本人能输）：会话由 captureRedirect 收下，
   那正是魔法链接与第三方登录回跳走的那条路，令牌在地址栏 hash 里；本测试拦截权威身份校验，所有账号均为虚构夹具。

   跑法：先起开发服务器（localhost:5347），再 node scripts/check-account-scope.mjs
   别人的开发服务器不是你的：换端口用 GR_BASE=http://127.0.0.1:5462 node scripts/check-account-scope.mjs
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

// 账号切换测试仅使用自己启动的隔离浏览器，不连接或关闭用户标签页。
const browser = await puppeteer.launch({
  executablePath: process.env.GR_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: "new",
  args: process.env.CI ? ["--no-sandbox"] : [],
});
const page = await browser.newPage();
await page.setRequestInterception(true);
page.on("request", request => {
  const url = new URL(request.url());
  if (!/^\/(auth|rest)\/v1\//.test(url.pathname)) { void request.continue(); return; }
  const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,OPTIONS" };
  if (request.method() === "OPTIONS") { void request.respond({ status: 204, headers }); return; }
  if (url.pathname === "/auth/v1/user") {
    const raw = request.headers().authorization?.replace(/^Bearer /, "") ?? "";
    const payload = JSON.parse(Buffer.from(raw.split(".")[1] || "", "base64url").toString() || "{}");
    void request.respond({ status: 200, headers, contentType: "application/json", body: JSON.stringify({ id: payload.sub, email: payload.email, factors: [] }) });
  } else if (url.pathname === "/auth/v1/logout") {
    void request.respond({ status: 204, headers });
  } else void request.respond({ status: 404, headers, body: "{}" });
});
const fails = [];
const ok = (cond, msg, extra = "") => {
  console.log((cond ? "  ✓ " : "  ✗ ") + msg + (extra ? `　${extra}` : ""));
  if (!cond) fails.push(msg);
};

/* ---- 第一部分：源码层面的两处对齐（不需要浏览器） -------------------------- */

console.log("源码对齐");

const owner = readFileSync(join(ROOT, "app-v2/src/lib/local-owner.ts"), "utf8");
const authSrc = readFileSync(join(ROOT, "app-v2/src/lib/auth.ts"), "utf8");
const modulesSrc = readFileSync(join(ROOT, "app-v2/src/lib/modules.ts"), "utf8");
const prefsSrc = readFileSync(join(ROOT, "app-v2/src/lib/account-prefs.ts"), "utf8");
const syncSrc = readFileSync(join(ROOT, "app-v2/src/lib/sync.ts"), "utf8");
const storeSrc = readFileSync(join(ROOT, "app-v2/src/data/store.ts"), "utf8");

/* 模块那两个名字定在 local-owner.ts，由 modules.ts 引过去用。写死在两边的话，
   哪天 modules.ts 换个库名，换账号时清的就是一张不存在的表，而这件事没有任何症状。 */
ok(
  /import \{[^}]*MODULE_DB[^}]*MODULE_ON_KEY[^}]*\} from "\.\/local-owner"/.test(modulesSrc),
  "modules.ts 的库名与启用清单键名取自 local-owner.ts，不各写一份"
);
ok(
  /const DB = MODULE_DB;/.test(modulesSrc) && /const ON_KEY = MODULE_ON_KEY;/.test(modulesSrc),
  "modules.ts 内部真的用的是引过来的那两个常量"
);

/* 换账号要清的那几样，逐个盯住。少清一样就是一条泄漏通道，而通道多了会看不出来。 */
for (const [fn, what] of [
  ["resetWorkspace", "工作台"],
  ["clearChat", "对话记录"],
  ["clearAccountPrefs", "账号级偏好"],
  ["clearBackend", "模型设置与服务商密钥"],
  ["clearLogoCache", "公司图标缓存"],
  ["clearSiteIconCache", "站点图标缓存"],
  ["wipeModuleStore", "浏览器助手的模块数据"],
  ["wipeCreditsSeen", "计价提示的已读记号"],
]) {
  const body = authSrc.slice(authSrc.indexOf("export function wipeLocalUserData"));
  ok(new RegExp(`\\b${fn}\\(\\)`).test(body.slice(0, body.indexOf("\n}"))), `换账号清掉${what}（${fn}）`);
}

/* 设备本身的设置不许跟着清掉：那是按这块屏幕调的，换个人不该重置。 */
const deviceKeys = ["gr_rail", "gr_rr", "gr_railw", "gr_rightw", "gr_aiw", "gr_ai", "gr_lv_device", "gr_live_asr"];
for (const k of deviceKeys) {
  ok(!new RegExp(`"${k}"`).test(prefsSrc.slice(prefsSrc.indexOf("const SYNCED_KEYS"), prefsSrc.indexOf("] as const"))),
    `${k} 不在跟着账号走的那一包里（它是设备设置）`);
}

/* 认领必须发生在收下会话之前。倒过来的话，同步层已经拿着新会话开工，上一个账号的
   东西就已经推上去了。 */
const setSessionBody = authSrc.slice(authSrc.indexOf("function setSession"), authSrc.indexOf("function claimLocal"));
ok(
  setSessionBody.indexOf("claimLocal(") < setSessionBody.indexOf("write(SESSION_KEY"),
  "认领本机数据排在写入会话之前"
);

/* 同步是异步的：拉取要几秒，这几秒里人可能换了账号。拉完之后、每次往云端写之前，
   都要再核一次还是不是同一个人。少一处就是一条能把新账号云端写坏的路。 */
const doSyncBody = syncSrc.slice(syncSrc.indexOf("async function doSync"));
const syncBody = doSyncBody.slice(0, doSyncBody.indexOf("\n/** 云端两张表在不在"));
/* 判据要连着写出来。只查「有没有 sameUser 这个名字」是不够的：把它改成
   `() => true` 照样通得过，而那正是这道防线失效的样子（变异测试第一版就漏了这一种）。
   这一条只能静态查——真要动态验，得让一轮同步飞在半空时换掉会话，那需要把网络那
   一层换成假的，代价远大于这道防线本身。 */
ok(/const sameUser = \(\) => ownsLocalCache\(uid\) && getSession\(\)\?\.user_id === uid && generation === snapshotGeneration;/.test(syncBody),
  "同步开头记下这一轮属于谁，判据是会话里的 user_id");
ok((syncBody.match(/sameUser\(\)/g) ?? []).length >= 6, "拉完与每一处推送之前都核对身份",
  `${(syncBody.match(/sameUser\(\)/g) ?? []).length} 处`);
for (const [table, why] of [["gr_jobs", "机会"], ["gr_docs", "对话与定制稿"], ["gr_profile", "简历与经历"]]) {
  const at = syncBody.indexOf(table === "gr_profile" ? 'rest("rpc/gr_profile_cas"' : `rest("${table}?on_conflict`);
  // Profile writes now branch between Cloudflare and Supabase after the same guard.
  // Check that guard in the profile block, rather than a fixed 400-character window.
  const before = syncBody.slice(table === "gr_profile" ? syncBody.indexOf("const profile: ProfileData") : 0, at)
    .replace(/\/\*[\s\S]*?\*\//g, "");
  const guarded = table === "gr_profile"
    ? /if \(!sameUser\(\)\) \{\s*setStatus\(\{ state: "off" \}\);\s*return status;\s*\}/.test(before)
    : before.slice(-400).includes("sameUser()");
  ok(at > 0 && guarded, `推 ${table}（${why}）之前核对过身份`);
}

/* 删除云端数据不能只指望 RLS。请求自身也要带当前会话的 user_id；否则某次策略
   误配置会把一条「删自己的」请求放大成整表删除。 */
const deleteBody = syncSrc.slice(
  syncSrc.indexOf("export async function deleteCloudData"),
  syncSrc.indexOf("export function startAutoSync")
);
ok(/const uid = getSession\(\)\?\.user_id;/.test(deleteBody), "删除前读取当前会话的 user_id");
ok(/if \(!uid \|\| !ownsLocalCache\(uid\)\) throw new SyncError\("no-session"/.test(deleteBody), "没有会话时拒绝删除");
ok(/const ownRows = `user_id=eq\.\$\{encodeURIComponent\(uid\)\}`;/.test(deleteBody),
  "删除谓词固定为当前账号的 user_id");
for (const table of ["gr_jobs", "gr_profile", "gr_docs"]) {
  ok(new RegExp(`rest\\(\\\`${table}\\?\\$\\{ownRows\\}\\\``).test(deleteBody),
    `删除 ${table} 时显式带账号谓词`);
}
ok(!/not\.is\.null/.test(deleteBody), "删除路径不再发送无归属的全表条件");

/* 撤示例不算用户改动。打上「动过」的记号，同步层那句 fresh 就永远算不出 true，
   「本地没动过就整份采用云端」这条安全阀在真实路径上等于不存在。 */
const dropBody = storeSrc.slice(storeSrc.indexOf("export function dropSamples"));
ok(/commit\(\{ \.\.\.ws, opportunities: opps, stories \}, false\)/.test(dropBody.slice(0, 400)),
  "撤示例不打「动过」的记号，同步的整份采用那条路才走得通");

/* 另一个标签页换了人，这一页要重载。工作台与对话的状态是模块级变量，不重载的话
   那个标签页下一次落盘会把上一个账号的数据原样写回去。 */
ok(/addEventListener\("storage"/.test(owner) && /location\.reload\(\)/.test(owner),
  "别的标签页换了账号，这一页整页重载");

/* ---- 第二部分：真的走一遍 A → B → A ---------------------------------------- */

console.log("\n同一台浏览器换账号");

/* 落在 /login 而不是 /app。/app 会挂上应用壳，壳里的自动同步一登录就开工：它拉一次
   云端（这里用的是伪造令牌，必然失败），失败之后照样把「拉过了」记上，于是加载态那
   两条断言变成看运气。/login 不挂壳，同一批模块照样加载，判定这件事就是确定的。 */
await page.goto(BASE + "/login", { waitUntil: "networkidle2" });
await sleep(1200);

const wired = await page.evaluate(async () => {
  try {
    /* 路径一律带 .ts。开发服务器把源码里的相对引用改写成带扩展名的绝对路径
       （拉一下 /src/lib/auth.ts 就能看见它写的是 "/src/data/store.ts"），所以应用
       真正在用的那一份就住在带扩展名的地址上。写成 /src/data/store 会拿到第二份
       实例，各有一份自己的内存状态：清理发生在应用那一份上，断言读的是这一份，
       于是全部转红而代码其实是对的。 */
    const [auth, ownerMod, store, chat, api] = await Promise.all([
      import("/src/lib/auth.ts"),
      import("/src/lib/local-owner.ts"),
      import("/src/data/store.ts"),
      import("/src/data/chat.ts"),
      import("/src/lib/api.ts"),
    ]);
    window.__a = { auth, owner: ownerMod, store, chat, api };
    return { ok: typeof auth.captureRedirect === "function" && typeof ownerMod.classifyClaim === "function" };
  } catch (e) {
    return { error: String(e) };
  }
});
if (!wired.ok) {
  console.error("拿不到登录相关模块：" + (wired.error ?? "captureRedirect 不在"));
  process.exit(1);
}

/** 造一份能被 jwtPayload 解开的令牌。本机代码只 base64 解，不验签——这一步测的是
    换账号之后本机怎么处置，不是签名校验（那件事在 Supabase 那头）。 */
const token = (sub, email) =>
  page.evaluate(
    (s, e) => {
      const b64 = (o) =>
        btoa(JSON.stringify(o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      const exp = Math.floor(Date.now() / 1000) + 3600;
      return `${b64({ alg: "none", typ: "JWT" })}.${b64({ sub: s, email: e, exp })}.x`;
    },
    sub,
    email
  );

/** 按魔法链接回跳那条路收下一个账号的会话。 */
const signInAs = async (sub, email) => {
  const t = await token(sub, email);
  return page.evaluate(
    async (tok) => {
      const nonce = "a".repeat(64);
      localStorage.setItem("gr_auth_intents", JSON.stringify([{ nonce, kind: "session", next: "/app", createdAt: Date.now() }]));
      history.replaceState(null, "", location.pathname + "?gr_auth=" + nonce + "#access_token=" + tok);
      const result = await window.__a.auth.captureRedirect();
      return { took: result.kind, owner: JSON.parse(localStorage.getItem("gr_owner") || "null") };
    },
    t
  );
};

/** 摆一份「这个人自己的东西」进本机：一条机会、一段简历、一条对话、一份模型设置。 */
const seedOwnData = (tag) =>
  page.evaluate((mark) => {
    const { store, chat, api } = window.__a;
    store.addOpportunity(store.newOpportunity({ company: mark + "科技", role: "算法工程师", jd: "岗位要求：" + mark }));
    store.setResumeText("我是" + mark + "，做过检索与排序。");
    const tid = chat.newThread();
    chat.addMsg(tid, { role: "user", text: mark + " 你好" });
    api.writeBackendRaw({ byProvider: { openrouter: { key: "sk-" + mark } } });
    localStorage.setItem("gr_lang", mark === "A" ? "en" : "zh");
    localStorage.setItem("gr_assistant_memory", JSON.stringify({text: mark + " 的明确记忆", at: new Date().toISOString()}));
    localStorage.setItem("gr_modules_on", JSON.stringify([mark + "-site"]));
    localStorage.setItem("greenroom.credits.seen", JSON.stringify([mark + "-setup"]));
    // 设备设置：换人之后要留着
    localStorage.setItem("gr_railw", "300");
    store.flushSave();
  }, tag);

/**
 * 现在本机存着什么。
 *
 * 一律读 localStorage，不读模块里的内存状态。开发服务器一旦在启动之后改过源码，
 * 它给改过的模块加 `?t=` 版本号，页面里就同时活着两份实例——动作发生在一份上、
 * 断言读的是另一份，全部转红而代码是对的（排查过一轮）。落盘那一份只有一个，
 * 而且它正是「关掉页面再打开，他还看得见什么」的真正答案。
 */
const snapshot = () =>
  page.evaluate(() => {
    const read = (k) => localStorage.getItem(k);
    const ws = JSON.parse(read("gr_workspace") || "null");
    const chat = JSON.parse(read("gr_chat") || "null");
    const own = JSON.parse(read("gr_owner") || 'null') ?? { uid: "" };
    return {
      realOpps: (ws?.opportunities ?? []).filter((o) => !o.sample).map((o) => o.company),
      resume: ws?.resumeSets?.find(item => item.id === ws.activeSetId)?.text ?? ws?.resumeText ?? "",
      threads: (chat?.threads ?? []).filter((t) => t.msgs?.length).length,
      backend: read("gr_backend") ?? "null",
      lang: read("gr_lang"),
      memory: read("gr_assistant_memory"),
      modulesOn: read("gr_modules_on"),
      creditsSeen: read("greenroom.credits.seen"),
      railw: read("gr_railw"),
      owner: own,
      hydratingA: own.uid === "uid-a" && own.hydrated !== true,
      hydratingB: own.uid === "uid-b" && own.hydrated !== true,
    };
  });

/** 攒着的那一次落盘先写掉，再读。清空之后 store 会重新排一次写入（300 毫秒防抖）。 */
const settle = async () => {
  await page.evaluate(() => window.__a.store.flushSave());
  await sleep(450);
};

/**
 * 整页重开，再把模块接回来。
 *
 * 布好数据之后必须重开一次：开发服务器给启动后改过的模块加 `?t=` 版本号，页面里
 * 会同时活着两份实例，被测代码读的那一份和这里写的那一份可能不是同一个。重开之后
 * 所有实例都从落盘那一份重新读，判断的依据就只有一个了。
 */
const remount = async () => {
  await page.goto(BASE + "/login", { waitUntil: "networkidle2" });
  await page.evaluate(async () => {
    const [auth, ownerMod, store, chat, api] = await Promise.all([
      import("/src/lib/auth.ts"),
      import("/src/lib/local-owner.ts"),
      import("/src/data/store.ts"),
      import("/src/data/chat.ts"),
      import("/src/lib/api.ts"),
    ]);
    window.__a = { auth, owner: ownerMod, store, chat, api };
  });
  await sleep(300);
};

/* 一、干净的浏览器里，遗留无归属资料，再登录 A —— 旧资料隔离保留，不自动并入账号 */
await page.evaluate(() => localStorage.clear());
await page.goto(BASE + "/login", { waitUntil: "networkidle2" });
await sleep(1500);
await page.evaluate(async () => {
  const [auth, ownerMod, store, chat, api] = await Promise.all([
    import("/src/lib/auth.ts"),
    import("/src/lib/local-owner.ts"),
    import("/src/data/store.ts"),
    import("/src/data/chat.ts"),
    import("/src/lib/api.ts"),
  ]);
  window.__a = { auth, owner: ownerMod, store, chat, api };
});
await seedOwnData("A");
await settle();
await remount();
const r1 = await signInAs("uid-a", "a@example.com");
await settle();
let s = await snapshot();
ok(r1.took === "session", "回跳带着令牌进来，会话收下了", String(r1.took));
ok(s.owner.uid === "uid-a", "本机这份数据记在 A 名下", s.owner.uid);
ok(!s.realOpps.includes("A科技"), "无归属旧机会不会自动并入 A");
ok(!s.resume.includes("我是A"), "无归属旧简历不会自动并入 A");
ok(await page.evaluate(() => localStorage.getItem("gr_unclaimed_cache_v1")?.includes("我是A")), "旧资料保留为本机恢复副本");
ok(r1.owner.hydrated !== true, "首次登录等待本人云端资料");
await seedOwnData("A");
await settle();

/* 二、换成 B —— 这一步必须清干净 */
const r2 = await signInAs("uid-b", "b@example.com");
await settle();
s = await snapshot();
ok(r2.took === "session", "B 的会话收下了", String(r2.took));
ok(s.owner.uid === "uid-b", "归属改成了 B", s.owner.uid);
ok(!s.realOpps.includes("A科技"), "A 的机会不在了", s.realOpps.join("/") || "（只剩示例）");
ok(!s.resume.includes("我是A"), "A 的简历不在了");
ok(s.threads === 0, "A 的对话记录不在了", String(s.threads));
ok(!s.backend.includes("sk-A"), "A 的服务商密钥不在了", s.backend.slice(0, 40));
ok(s.modulesOn === null, "A 启用过的模块清单不在了");
ok(s.creditsSeen === null, "计价提示的已读记号归零，B 第一次做每种动作都会看到标价");
ok(s.memory === null, "换账号会清除上一个账号的长期记忆");
ok(s.lang === null, "跟着账号走的界面语言归零，等 B 的那份从云端下来");
ok(s.railw === "300", "侧栏宽度这类设备设置留着", s.railw ?? "（丢了）");
ok(r2.owner.uid === "uid-b" && r2.owner.hydrated !== true, "B 刚认领时先显示加载态，不能沿用 A 的已加载状态");

/* 三、B 也建点东西，再切回 A —— B 的东西不许留给 A */
await seedOwnData("B");
await settle();
await remount();
const r3 = await signInAs("uid-a", "a@example.com");
await settle();
s = await snapshot();
ok(r3.took === "session", "切回 A 的会话收下了", String(r3.took));
ok(s.owner.uid === "uid-a", "归属回到 A", s.owner.uid);
ok(!s.realOpps.includes("B科技"), "B 的机会没留给 A", s.realOpps.join("/") || "（只剩示例）");
ok(!s.resume.includes("我是B"), "B 的简历没留给 A");
ok(!s.backend.includes("sk-B"), "B 的密钥没留给 A");
ok(r3.owner.uid === "uid-a" && r3.owner.hydrated !== true, "切回 A 刚认领时也先显示加载态");

/* 四、同一个人再登录一次，不许把他的东西清掉 */
await seedOwnData("A");
await settle();
await remount();
await signInAs("uid-a", "a@example.com");
await settle();
s = await snapshot();
ok(s.realOpps.includes("A科技"), "同一个账号重复登录不清数据");
ok(s.owner.uid === "uid-a", "归属没变");

/* 五、退出登录：清干净，并且归属回到「还没登录过」 */
await page.evaluate(() => window.__a.auth.logOut());
await settle();
s = await snapshot();
ok(s.owner.uid === "", "退出之后本机这份不属于任何账号", `"${s.owner.uid}"`);
ok(!s.realOpps.includes("A科技"), "退出之后 A 的机会不在了");
ok(!s.backend.includes("sk-A"), "退出之后密钥不在了");
ok(s.railw === "300", "退出之后设备设置照旧留着");

/* 六、一轮同步收尾会把加载态放行 */
const released = await page.evaluate(() => {
  const { owner } = window.__a;
  const hydrating = () => JSON.parse(localStorage.getItem("gr_owner") || "null")?.hydrated !== true;
  owner.setLocalOwner("uid-c");
  const before = hydrating();
  owner.markHydrated("uid-c");
  return { before, after: hydrating() };
});
ok(released.before === true && released.after === false, "同步跑完一轮，加载态自己让开");

await page.close();
await browser.close();

console.log("");
if (fails.length) {
  console.error(`✗ 换账号隔离有 ${fails.length} 条失败：`);
  for (const f of fails) console.error("  - " + f);
  process.exit(1);
}
console.log("✓ 换账号隔离：A → B → A 全程不串号，设备设置不受影响。");
process.exit(0);
