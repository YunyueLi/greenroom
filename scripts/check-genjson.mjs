#!/usr/bin/env node
/* ============================================================================
   半截的 JSON 要自己再跑一次
   ----------------------------------------------------------------------------
   来自真实现场：2026-08-21 连着打十八次 /api/gen，其中两次上游在流到一半时断掉，
   回的是 200，正文停在 `"role": "高级产品经` 这种地方。托管方那边的事，我们这侧
   看不出预兆。用户看到的是「解析失败」，再点一次就好了——那一次不该由他来点。

   这里把 lib/gen.ts 单独打成一份包，用假的 fetch 喂各种断法，验四件事：
     1. 半截的 JSON 会自己再跑一次，第二次成了就当成了；
     2. 只对「拿到东西但不成形」这一种重来——登录、额度、上游明确报错都不重来
        （那些重来一次结果一样，白花一次钱）；
     3. 只重来一次，第二次还是半截就如实报错；
     4. 他按了停就不重来。

   跑法：node scripts/check-genjson.mjs
   ============================================================================ */

import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const require_ = createRequire(join(ROOT, "app-v2", "package.json"));
const esbuild = require_("esbuild");

/* gen.ts 顺着 credits.ts 会把 React 一起拽进来，所以这份包只在 node 里加载、不渲染。
   浏览器那几样按最小可用补上，缺一个就在导入时炸。 */
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
  key: (i) => [...store.keys()][i],
  get length() { return store.size; },
};
globalThis.window = globalThis;
globalThis.document = { addEventListener() {}, removeEventListener() {}, createElement: () => ({}) };
globalThis.addEventListener = () => {};

const dir = mkdtempSync(join(tmpdir(), "gr-genjson-"));
const bundle = join(dir, "gen.mjs");
await esbuild.build({
  entryPoints: [join(ROOT, "app-v2", "src", "lib", "gen.ts")],
  bundle: true,
  format: "esm",
  platform: "browser",
  outfile: bundle,
  loader: { ".json": "json", ".css": "empty" },
  define: {
    "import.meta.env.DEV": "false",
    "import.meta.env.PROD": "true",
    "import.meta.env.MODE": '"production"',
    "import.meta.env.VITE_SUPABASE_URL": '""',
    "import.meta.env.VITE_SUPABASE_ANON_KEY": '""',
    "import.meta.env.VITE_GOOGLE_CLIENT_ID": '""',
    "process.env.NODE_ENV": '"production"',
  },
});
/* 登录态要在导入之前放好：模块加载时就会读一遍。
   后端地址不改——api.ts 有意不认存储里的 base（线上一律官方域名，见那边的注释），
   所以这里就让它照常指着线上域名，由假的 fetch 把这个域名拦下来。这样测的是真实
   路径，不是一个被改过地址的分支。 */
store.set(
  "gr_session",
  JSON.stringify({ access_token: "t", expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: "u", email: "u@test" } })
);

const { genJson } = await import(pathToFileURL(bundle).href);

/** genJson 会发往这里。假 fetch 把它整条拦下来，一个字节都不出机器。 */
const API = "https://greenroom-api.ungetsu.net";

let bad = 0;
const ok = (cond, what, extra = "") => {
  if (cond) console.log(`  ok   ${what}`);
  else { console.error(`  FAIL ${what}${extra ? "　" + extra : ""}`); bad++; }
};

const body = (s, status = 200) =>
  new Response(new Blob([s]).stream(), { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });

/** 记下 /api/gen 发了几次，按 replies 顺序回。
    只数这一条路：post 每次还会顺手刷一下余额（/api/me），那一趟不算生成。 */
function stub(replies) {
  const calls = { n: 0, headers: [], cancellations: [] };
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (!u.startsWith(API)) throw new Error("跑到别处去了：" + u);
    if (new URL(u).pathname === "/api/operations/cancel") {
      calls.cancellations.push(JSON.parse(init.body));
      return Response.json({ ok: true, state: "canceled", billing_state: "released", billing_pending: false });
    }
    if (!u.includes("/api/gen")) return body("{}", 200);
    calls.headers.push(new Headers(init.headers));
    const r = replies[Math.min(calls.n, replies.length - 1)];
    calls.n += 1;
    return r();
  };
  return calls;
}

const WHOLE = '{"company":"星海科技","role":"高级产品经理"}';
const HALF = '{"company":"星海科技","role":"高级产品经';

console.log("半截的 JSON 自己再跑一次");
{
  const calls = stub([() => body(HALF), () => body(WHOLE)]);
  let got = null, err = null;
  try { got = await genJson("jd.extract", { jd: "x" }); } catch (e) { err = e; }
  ok(calls.n === 2, "第一次半截，自己又发了一次", `实际 ${calls.n} 次`);
  ok(
    calls.headers[0]?.get("X-Greenroom-Operation-Id") === calls.headers[1]?.get("X-Greenroom-Operation-Id"),
    "结果重试复用同一个稳定操作号",
  );
  ok(calls.headers[1]?.get("X-Greenroom-Retry-Reason") === "invalid-result", "第二次明确声明只因旧结果无效而重试");
  ok(!err && got?.company === "星海科技", "第二次的结果照常交出去", err ? String(err.message) : "");
}

console.log("只重来一次");
{
  const calls = stub([() => body(HALF)]);
  let err = null;
  try { await genJson("jd.extract", { jd: "x" }); } catch (e) { err = e; }
  ok(calls.n === 2, "两次都半截就不再发第三次", `实际 ${calls.n} 次`);
  ok(!!err && err.kind === "bad-reply", "如实报错，不把半截的东西当结果交出去", err ? err.kind : "没报错");
  ok(!!err && /截断/.test(err.message), "报错说的是被截断，不是一句看不懂的格式不对", err ? err.message : "");
}

console.log("这几种不重来");
{
  /* 登录过期：重来一次还是同样的结果，白花一次 */
  const a = stub([() => body(JSON.stringify({ error: "login", message: "请登录" }), 401)]);
  let err = null;
  try { await genJson("jd.extract", { jd: "x" }); } catch (e) { err = e; }
  ok(a.n === 1, "登录过期只发一次", `实际 ${a.n} 次`);
  ok(!!err && err.kind !== "bad-reply", "报的是登录问题，不是格式问题", err ? err.kind : "没报错");

  /* 额度不够：同上 */
  const b = stub([() => body(JSON.stringify({ error: "credits", need: 10, balance: 0 }), 402)]);
  err = null;
  try { await genJson("jd.extract", { jd: "x" }); } catch (e) { err = e; }
  ok(b.n === 1, "额度不够只发一次", `实际 ${b.n} 次`);

  /* 上游明确说不行：它说了不行，重来一次它还是说不行 */
  const c = stub([() => body("\n[上游报错 400] provider refused", 200)]);
  err = null;
  try { await genJson("jd.extract", { jd: "x" }); } catch (e) { err = e; }
  ok(c.n === 2, "上游那一段报错本身也不成形，照半截处理再试一次", `实际 ${c.n} 次`);
  ok(!!err && err.kind === "bad-reply", "两次都不成形就如实报错", err ? err.kind : "没报错");
}

console.log("他按了停");
{
  const ac = new AbortController();
  const calls = stub([
    () => { ac.abort(); return body(HALF); },
    () => body(WHOLE),
  ]);
  let err = null;
  try { await genJson("jd.extract", { jd: "x" }, { signal: ac.signal }); } catch (e) { err = e; }
  ok(calls.n === 1, "取消之后不再往上游发第二次", `实际 ${calls.n} 次`);
  ok(calls.cancellations.length === 1
    && calls.cancellations[0].operation_id === calls.headers[0].get("X-Greenroom-Operation-Id"),
  "取消复用同一生成身份收口服务端操作");
  /* 说给他听的必须是「已取消」。他自己按的停，报一句像是出了故障的话是在骗人。 */
  ok(!!err && err.kind === "aborted", "报的是已取消，不是结果被截断", err ? `${err.kind}／${err.message}` : "没报错");
}

rmSync(dir, { recursive: true, force: true });
if (bad) {
  console.error(`\n${bad} 条没过。`);
  process.exit(1);
}
console.log("\n半截的 JSON 有救：会自己再跑一次，而且只对这一种重来。");
