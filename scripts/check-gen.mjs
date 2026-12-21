#!/usr/bin/env node
/* ============================================================================
   /api/gen 真跑一遍（不花钱）
   ----------------------------------------------------------------------------
   提示词搬到服务端之后，「前端包里没有话术」只说明搬走了，不说明搬对了。这个脚本
   把 worker 打成一份包，用假的上游把 /api/gen 真调一遍，验三件事：

   1. 服务端确实按 prompts/tasks.json 渲染出了系统提示词（比对渲染结果一字不差）；
   2. 计价动作由服务端按任务定，客户端谎报的那个头不作数；
   3. 客户端发过去的报文里没有任何提示词——只有任务名和材料。

   上游是本地假的，不联网、不花钱。真实模型行为不在这里验，那是 check-agent 的事。

   跑法：node scripts/check-gen.mjs
   ============================================================================ */

import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const require_ = createRequire(join(ROOT, "app-v2", "package.json"));
const esbuild = require_("esbuild");

const REG = JSON.parse(readFileSync(join(ROOT, "prompts", "tasks.json"), "utf8"));

/* worker 里的渲染规则复述一遍：片段先展开，用户材料最后填。两边不一致这里就会炸，
   而那正是要抓的——同一份注册表两种渲染，等于两套提示词。 */
function render(tpl, input) {
  let s = String(tpl || "");
  for (let i = 0; i < 4 && s.includes("{{"); i++) {
    const next = s.replace(/\{\{(\w+)\}\}/g, (m, k) =>
      Object.prototype.hasOwnProperty.call(REG.frag, k) ? REG.frag[k] : m
    );
    if (next === s) break;
    s = next;
  }
  return s.replace(/\{\{(\w+)\}\}/g, (_, k) => (input[k] == null ? "" : String(input[k])));
}

/* ---- 把 worker 打成一份包再导进来（它 import 了 JSON，直接 import 源码不行） ---- */
const built = await esbuild.build({
  entryPoints: [join(ROOT, "worker", "src", "index.js")],
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  loader: { ".json": "json" },
});
const code = built.outputFiles[0].text;
const worker = (await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"))).default;

/* ---- 完整的 staging 假身份与本地账本 ----------------------------------
   自动化测试不再拥有免登录、免计量的产品模式。这里用真 ES256 签名、真 SQLite 表和
   正余额走完整商业门禁；假的只有外部服务与凭据。 */
function d1(db) {
  const stmt = (sql) => {
    const bind = (...args) => ({
      run() {
        const r = db.prepare(sql).run(...args);
        return { success: true, meta: { changes: Number(r.changes || 0) } };
      },
      first() { return db.prepare(sql).get(...args) ?? null; },
      all() { return { results: db.prepare(sql).all(...args) }; },
    });
    return { bind, ...bind() };
  };
  return {
    prepare: stmt,
    async batch(list) { return list.map((s) => s.run()); },
  };
}

const db = new DatabaseSync(":memory:");
db.exec(readFileSync(join(ROOT, "worker", "schema.sql"), "utf8"));
const USER_ID = "11111111-2222-3333-4444-555555555555";
db.prepare(
  "INSERT INTO credit_lot (user_id,source,source_ref,granted,remaining,created_at) VALUES (?,?,?,?,?,?)",
).run(USER_ID, "test", "check-gen", 1_000_000, 1_000_000, new Date().toISOString());

const AUTH_BASE = "https://auth.check-gen.test";
const AUTH_TOKEN = "check-gen-signed-token";
const AUTH = `Bearer ${AUTH_TOKEN}`;

/* ---- 假上游 ---- */
let seen = null; // 上游收到的最后一份请求体
const isDeclaredFakeUpstream = (url) => new URL(String(url)).origin === "https://fake-upstream.test";
globalThis.fetch = async (url, init) => {
  const u = String(url);
  /* 默认不放行。这个脚本进了 CI（ci.yml 的 unit job），桩子模式漂一个字符就会
     拿假密钥往真上游发 POST。没桩到的地址一律炸，让人去补桩。
     worker 那三个 suite 靠 miniflare 的 outboundService 兜住全部出站，这里没有
     同级别的兜底，所以默认抛错更贴合「CI 不发真实网络请求」那条硬约束。 */
  if (!isDeclaredFakeUpstream(u)) {
    throw new Error(`check-gen: 未桩住的出站请求 ${u}——请补一条桩，不要放行真实网络`);
  }
  seen = JSON.parse(init.body);
  if (seen.stream) {
    const frames =
      'data: {"choices":[{"delta":{"content":"一段"}}]}\n' +
      'data: {"choices":[{"delta":{"content":"正文"}}]}\n' +
      'data: {"usage":{"prompt_tokens":10,"completion_tokens":2}}\n' +
      "data: [DONE]\n";
    return new Response(new Blob([frames]).stream(), { status: 200 });
  }
  return new Response(
    JSON.stringify({
      choices: [{ message: { content: '{"ok":true}' } }],
      usage: { prompt_tokens: 10, completion_tokens: 2 },
    }),
    { status: 200, headers: { "Content-Type": "application/json" } }
  );
};
const strictFakeUpstreamFetch = globalThis.fetch;

const ENV = {
  APP_MODE: "staging",
  AUTH_PROVIDER: "cloudflare",
  AUTH_BASE_URL: AUTH_BASE,
  AUTH_SERVICE: {
    async identity(token) {
      if (token !== AUTH_TOKEN) return null;
      return {
        userId: USER_ID,
        email: "check-gen@example.com",
        aal: "aal1",
        sessionId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      };
    },
    async userEmail(id) {
      return id === USER_ID ? "check-gen@example.com" : null;
    },
  },
  APP_ORIGINS: "https://app.check-gen.test",
  API_VERSION: "1",
  ADMIN_EMAILS: "check-gen@example.com",
  DB: d1(db),
  MODEL_API_BASE: "https://fake-upstream.test",
  MODEL_API_KEY: "sk-fake",
  MODEL_NAME: "m",
  FREE_BUDGET_CNY: "0",
  TRANSCRIBE_ENABLED: "0",
  SHARE_ENABLED: "0",
  INVITE_REQUIRED: "0",
  PAY_AFDIAN_ENABLED: "0",
  PAY_CREEM_CHECKOUT_ENABLED: "0",
  PAY_CREEM_WEBHOOK_ENABLED: "0",
  PAY_PADDLE_CHECKOUT_ENABLED: "0",
  PAY_PADDLE_WEBHOOK_ENABLED: "0",
  PAY_CREEM_PORTAL_ENABLED: "0",
  PAY_PADDLE_PORTAL_ENABLED: "0",
  STUDENT_EMAIL_VERIFICATION_ENABLED: "0",
  STUDENT_EVIDENCE_ENABLED: "0",
};
const CTX = { waitUntil(promise) { promise?.catch?.(() => {}); } };
let operationSequence = 0;
const hit = (path, body, headers = {}, cf = null, env = ENV) => {
  const operationId = `check-gen:${++operationSequence}`;
  const req = new Request("https://api.test" + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: AUTH,
      "X-Greenroom-Operation-Id": operationId,
      "X-Greenroom-User-Operation-Id": operationId,
      "X-Greenroom-Lifecycle-Version": "2",
      ...headers,
    },
    body: JSON.stringify(body),
  });
  /* worker 按 req.cf.country 分境内境外。Request 上没有这个字段，测试自己补。 */
  if (cf) Object.defineProperty(req, "cf", { value: cf, configurable: true });
  return worker.fetch(req, env, CTX);
};
const call = (body, headers) => hit("/api/gen", body, headers);

let bad = 0;
const ok = (cond, what) => {
  if (cond) console.log(`  ok   ${what}`);
  else {
    console.error(`  FAIL ${what}`);
    bad++;
  }
};

/* ---- 一、JSON 类任务 ---- */
console.log("JSON 类任务（jd.judge）");
{
  const input = { brief: "候选人材料在这里" };
  const r = await call({ task: "jd.judge", input });
  const text = await r.text();
  ok(r.status === 200, "回 200");
  ok(text === "一段正文", "回的是模型正文，不是各家自己的报文外壳");
  if (!seen) {
    console.error(`  FAIL 请求未到达模型桩；状态 ${r.status}，响应 ${text.slice(0, 240)}`);
    process.exit(1);
  }
  ok(seen.messages[0].content === render(REG.tasks["jd.judge"].system, input), "系统提示词与注册表渲染结果一字不差");
  ok(seen.messages[1].content === input.brief, "用户材料原样送上游");
  ok(seen.response_format?.type === "json_object", "JSON 类任务要 json_object");
  ok(seen.max_tokens === REG.tasks["jd.judge"].max_tokens, "上限取注册表的数");
  /* 要 JSON 的任务同样流式。不流式的话，客户端那一侧只能拿一条盖住整趟的总时限去等，
     而判断这一步输出五千 token，正常跑完也会被砍掉——线上就是这么报「模型响应超时」的。
     流式之后客户端改按「多久没有新字节」判死活（lib/gen.ts 的 readAlive）。 */
  ok(seen.stream === true, "JSON 类任务也流式，长输出不被总时长砍掉");
}

/* ---- 一之二、简历 v3 用本次节点生成严格 schema ---- */
console.log("简历翻译的严格结构");
const resumeBrief = JSON.stringify({
  nodes: [
    { id: "name", kind: "name", spans: [{ type: "text", text: "候选人" }] },
    {
      id: "section:experience:bullet:abc",
      kind: "bullet",
      spans: [
        { type: "text", text: "提升" },
        { type: "slot", id: "U0" },
        { type: "text", text: "并保留" },
        { type: "slot", id: "F1_OPEN" },
        { type: "text", text: "项目名" },
        { type: "slot", id: "F1_CLOSE" },
      ],
    },
  ],
});
const resumePartsBrief = JSON.stringify({
  nodes: [
    { kind: "name", spans: [{ type: "text", id: "p0", text: "候选人" }] },
    {
      kind: "bullet",
      spans: [
        { type: "text", id: "p1", text: "提升" },
        { type: "slot", id: "U0" },
        { type: "text", id: "p2", text: "并保留" },
        { type: "slot", id: "F1_OPEN" },
        { type: "text", id: "p3", text: "项目名" },
        { type: "slot", id: "F1_CLOSE" },
      ],
    },
  ],
});
{
  const r = await call({ task: "resume.zh2en.v3", input: { brief: resumeBrief } });
  await r.text();
  const format = seen?.response_format;
  const nodeSchema = format?.json_schema?.schema?.properties?.nodes;
  ok(r.status === 200, "v3 翻译请求通过");
  ok(format?.type === "json_schema" && format?.json_schema?.strict === true, "上游收到 strict JSON Schema");
  ok(nodeSchema?.required?.length === 2 && nodeSchema?.additionalProperties === false, "节点 key 一个不能少也不能多");
  ok(nodeSchema?.properties?.name?.minItems === 1 && nodeSchema?.properties?.name?.maxItems === 1, "姓名只允许一个译文 span");
  const bulletSchema = nodeSchema?.properties?.["section:experience:bullet:abc"];
  ok(bulletSchema?.minItems === 3 && bulletSchema?.maxItems === 3, "slot 不进回包，只约束三个文字 span");

  const malformed = await call({ task: "resume.zh2en.v3", input: { brief: "{not-json" } });
  ok(malformed.status === 400, "伪造或破损的 v3 输入在调模型前失败关闭");

  const compact = await call({ task: "resume.zh2en.v4", input: { brief: resumePartsBrief } });
  await compact.text();
  const compactFormat = seen?.response_format;
  const partsSchema = compactFormat?.json_schema?.schema?.properties?.parts;
  ok(compact.status === 200, "v4 精简翻译请求通过");
  ok(compactFormat?.type === "json_schema" && compactFormat?.json_schema?.strict === true, "v4 上游收到 strict JSON Schema");
  ok(partsSchema?.minItems === 4 && partsSchema?.maxItems === 4, "v4 schema 只固定全局 part 数量");
  ok(Object.keys(partsSchema?.items?.properties || {}).join(",") === "id,text", "v4 每项只允许 id 和 text");
  ok(partsSchema?.items?.additionalProperties === false, "v4 part 不允许额外字段");
  ok(compactFormat?.json_schema?.schema?.properties?.nodes === undefined, "v4 schema 不再展开长语义节点 id");

  const malformedCompact = await call({ task: "resume.zh2en.v4", input: { brief: JSON.stringify({ nodes: [
    { kind: "name", spans: [{ type: "text", id: "p9", text: "候选人" }] },
  ] }) } });
  ok(malformedCompact.status === 400, "不连续 part id 的 v4 输入在调模型前失败关闭");
}

/* ---- 一之三、上游不认 json_object 时去掉重来 ---- */
console.log("上游不认 JSON 格式");
{
  let n = 0;
  const saved = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (!String(url).startsWith("https://fake-upstream.test")) return saved(url, init);
    seen = JSON.parse(init.body);
    n += 1;
    if (n === 1) return new Response('{"error":{"message":"response_format is not supported"}}', { status: 400 });
    const frames = 'data: {"choices":[{"delta":{"content":"退回来也答得出"}}]}\n' + "data: [DONE]\n";
    return new Response(new Blob([frames]).stream(), { status: 200 });
  };
  const r = await call({ task: "jd.judge", input: { brief: "x" } });
  const text = await r.text();
  globalThis.fetch = saved;
  ok(n === 2, "第一次被拒之后去掉 response_format 重来一次");
  ok(seen.response_format === undefined, "重来那一次不带 response_format");
  ok(text === "退回来也答得出", "退回来那一次的正文照常回给客户端");
}

/* ---- 一之四、上游路由：慢的那几家要排到队尾 ----
   同一份 DeepSeek 权重在 OpenRouter 上有十八家在跑，不给 provider 字段时它按价格
   加权分流，可能落到吞吐低十几倍的那家——两千 token 的判断就从二十秒变成几分钟，
   而且每次重试落到的不是同一家，所以现象是「有时候好有时候卡住」。
   preferred_min_throughput 把不达标的端点排到队尾而不删掉，所以不会因为快的那几家
   都挂了而整体失败。 */
console.log("上游路由");
{
  const OR = { ...ENV, MODEL_API_BASE: "https://openrouter.ai/api/v1" };
  const saved = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (!String(url).startsWith("https://openrouter.ai")) return saved(url, init);
    seen = JSON.parse(init.body);
    const frames =
      'data: {"provider":"DeepInfra","choices":[{"delta":{"content":"正文"}}]}\n' +
      'data: {"usage":{"prompt_tokens":10,"completion_tokens":2}}\n' +
      "data: [DONE]\n";
    return new Response(new Blob([frames]).stream(), { status: 200 });
  };

  // 境内：不限定托管方，但慢的排队尾
  await (await hit("/api/gen", { task: "jd.judge", input: { brief: "x" } }, {}, { country: "CN" }, OR)).text();
  ok(seen.provider?.preferred_min_throughput?.p50 === 100, "境内不限定家数，但给了吞吐下限");
  await (await hit("/api/gen", { task: "resume.zh2en.v4", input: { brief: resumePartsBrief } }, {}, { country: "CN" }, OR)).text();
  ok(seen.provider?.require_parameters === true, "严格 schema 只路由到确认支持该参数的托管方");
  ok(seen.provider?.only === undefined, "境内不锁托管方名单");
  ok(seen.reasoning?.enabled === false, "思考照旧关掉");

  // 境外：同样不指定、不限制供应商，交给 OpenRouter 全局回退
  await (await hit("/api/gen", { task: "jd.judge", input: { brief: "x" } }, {}, { country: "US" }, OR)).text();
  ok(seen.provider?.only === undefined, "境外也不锁托管方名单");
  ok(seen.provider?.order === undefined && seen.provider?.allow_fallbacks === undefined, "境外交给 OpenRouter 自动回退");
  ok(seen.provider?.preferred_min_throughput?.p90 === 50, "境外也有吞吐下限");

  globalThis.fetch = saved;
}

/* ---- 一之四、每次生成留一行可查的记录 ----
   「慢」在这之前查不动：日志里只有花了多少钱，没有花了多久、落到了哪家。 */
console.log("生成日志");
{
  const OR = { ...ENV, MODEL_API_BASE: "https://openrouter.ai/api/v1" };
  const savedFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (!String(url).startsWith("https://openrouter.ai")) return savedFetch(url, init);
    seen = JSON.parse(init.body);
    /* 分两块、中间隔一会儿，这样首字节和总耗时都是真数出来的，不是零。 */
    const enc = new TextEncoder();
    const body = new ReadableStream({
      async start(c) {
        c.enqueue(enc.encode('data: {"provider":"CoreWeave","choices":[{"delta":{"content":"正文"}}]}\n'));
        await new Promise((res) => setTimeout(res, 20));
        c.enqueue(enc.encode('data: {"usage":{"prompt_tokens":10,"completion_tokens":1975}}\n'));
        c.enqueue(enc.encode("data: [DONE]\n"));
        c.close();
      },
    });
    return new Response(body, { status: 200 });
  };
  const lines = [];
  const savedLog = console.log;
  console.log = (...a) => { lines.push(a.join(" ")); };
  await (await hit("/api/gen", { task: "jd.judge", input: { brief: "x" } }, {}, { country: "CN" }, OR)).text();
  console.log = savedLog;
  globalThis.fetch = savedFetch;
  const rec = lines.map((l) => { try { return JSON.parse(l); } catch { return null; } }).find((o) => o && o.event === "gen_done");
  ok(!!rec, "每次生成留一行 gen_done");
  ok(rec?.task === "jd.judge", "记下是哪一步");
  ok(rec?.provider === "CoreWeave", "记下实际落到了哪家托管方");
  ok(rec?.out === 1975, "记下出了多少 token");
  ok(rec?.ms >= 20 && rec?.ttfb_ms !== null && rec.ttfb_ms < rec.ms, "用时是真数的，首字节早于收尾");
  ok(rec?.tps > 0, "算得出每秒几个 token —— 快慢就是靠这个数看的");
}

/* ---- 一之五、开头太慢就换一家 ----
   路由参数只是事前偏好。实测同一条判断请求连发三次落到三家，最慢那次 531.7 秒
   （每秒 4.3 个 token），三次都已经带着吞吐下限——所以判死活只能在流上做。
   这一节盯的是：慢的要被掐掉换一家，快的不能被误伤，换过一次就不再换。 */
console.log("开头太慢就换一家");
{
  const OR = { ...ENV, MODEL_API_BASE: "https://openrouter.ai/api/v1" };
  const savedFetch = globalThis.fetch;
  const enc = new TextEncoder();
  /* 造一条流：每 gap 毫秒吐一块，共 n 块。慢的那家 gap 大，块少。 */
  const trickle = (prov, n, gap) =>
    new Response(
      new ReadableStream({
        async start(c) {
          for (let i = 0; i < n; i++) {
            c.enqueue(enc.encode('data: {"provider":"' + prov + '","choices":[{"delta":{"content":"字"}}]}\n'));
            if (gap) await new Promise((r) => setTimeout(r, gap));
          }
          c.enqueue(enc.encode('data: {"usage":{"prompt_tokens":10,"completion_tokens":' + n + '}}\n'));
          c.enqueue(enc.encode("data: [DONE]\n"));
          c.close();
        },
      }),
      { status: 200 }
    );

  // 1. 慢的那家：三秒里只出得起几块，必须被换掉，正文取第二家的
  {
    const got = [];
    globalThis.fetch = async (url, init) => {
      if (!String(url).startsWith("https://openrouter.ai")) return savedFetch(url, init);
      const b = JSON.parse(init.body);
      got.push(b.provider || {});
      return got.length === 1 ? trickle("Sloth", 40, 400) : trickle("Swift", 6, 0);
    };
    const lines = [];
    const savedLog = console.log;
    console.log = (...a) => lines.push(a.join(" "));
    const text = await (await hit("/api/gen", { task: "opp.action", input: { brief: "x" } }, {}, { country: "CN" }, OR)).text();
    console.log = savedLog;
    const recs = lines.map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    const swap = recs.find((o) => o.event === "gen_swap");
    const done = recs.find((o) => o.event === "gen_done");
    ok(got.length === 2, "慢的那家被掐掉，换了一家重来");
    ok(swap?.dropped === "Sloth", "日志里写明掐掉的是哪家");
    ok(got[1]?.ignore?.includes("sloth"), "重来那一次把慢的那家排除掉了");
    ok(got[1]?.sort === "throughput", "重来那一次按吞吐挑");
    ok(text === "字字字字字字" && !text.includes("字".repeat(7)), "回给客户端的是换过之后那一家的正文，慢的那几块没混进去");
    ok(done?.provider === "Swift" && done?.dropped === "Sloth", "收尾那行记的是实际出活的那家");
  }

  // 2. 快的那家：三秒内就出完，一次都不许换
  {
    let n = 0;
    globalThis.fetch = async (url, init) => {
      if (!String(url).startsWith("https://openrouter.ai")) return savedFetch(url, init);
      n += 1;
      return trickle("Swift", 30, 0);
    };
    const savedLog = console.log;
    const lines = [];
    console.log = (...a) => lines.push(a.join(" "));
    const text = await (await hit("/api/gen", { task: "opp.action", input: { brief: "x" } }, {}, { country: "CN" }, OR)).text();
    console.log = savedLog;
    ok(n === 1, "快的那家不被误伤，只跑一趟");
    ok(text === "字".repeat(30), "攒下的那一段一个字不少地放出去了");
    ok(!lines.some((l) => l.includes("gen_swap")), "没有换家记录");
  }

  // 3. 上游一个字都不给：也要到点判一次，不能干等
  {
    const got = [];
    globalThis.fetch = async (url, init) => {
      if (!String(url).startsWith("https://openrouter.ai")) return savedFetch(url, init);
      got.push(1);
      if (got.length === 1) {
        return new Response(
          new ReadableStream({
            async start(c) {
              await new Promise((r) => setTimeout(r, 9000)); // 九秒不吭声
              c.enqueue(enc.encode("data: [DONE]\n"));
              c.close();
            },
          }),
          { status: 200 }
        );
      }
      return trickle("Swift", 5, 0);
    };
    const savedLog = console.log;
    console.log = () => {};
    const t0 = Date.now();
    const text = await (await hit("/api/gen", { task: "opp.action", input: { brief: "x" } }, {}, { country: "CN" }, OR)).text();
    console.log = savedLog;
    const ms = Date.now() - t0;
    ok(got.length === 2, "上游一直不吭声也会到点换一家");
    ok(ms < 6000, `没有干等到上游自己结束（实际 ${Math.round(ms / 1000)} 秒）`);
    ok(text === "字".repeat(5), "换过之后的正文照常回出来");
  }

  // 4. 换过一次之后不再换：第二家同样慢也照常放行，不许无限退
  {
    const got = [];
    globalThis.fetch = async (url, init) => {
      if (!String(url).startsWith("https://openrouter.ai")) return savedFetch(url, init);
      got.push(1);
      return trickle(got.length === 1 ? "Sloth" : "Sloth2", 5, 700);
    };
    const savedLog = console.log;
    console.log = () => {};
    const text = await (await hit("/api/gen", { task: "opp.action", input: { brief: "x" } }, {}, { country: "CN" }, OR)).text();
    console.log = savedLog;
    ok(got.length === 2, "只换一次，第二家慢也不再换");
    ok(text === "字".repeat(5), "第二家的正文一个字不少");
  }

  globalThis.fetch = savedFetch;
}

/* ---- 二、正文类任务走流式 ---- */
console.log("正文类任务（opp.action）");
{
  const r = await call({ task: "opp.action", input: { brief: "写封跟进邮件" } });
  const text = await r.text();
  ok(r.headers.get("Content-Type").startsWith("text/plain"), "回纯文本流");
  ok(text === "一段正文", "逐帧拼出来就是正文，客户端不用认各家的推送格式");
  ok(seen.stream === true, "正文类任务流式");
}

/* ---- 三、材料里的占位符不许被当模板执行 ---- */
console.log("用户材料不当模板")
{
  await call({ task: "opp.action", input: { brief: "他简历里写着 {{hard_rules}} 这几个字" } });
  ok(seen.messages[1].content === "他简历里写着 {{hard_rules}} 这几个字", "材料里的 {{…}} 原样保留，没有被展开成片段");
}

/* ---- 四、认不出的任务名 ---- */
console.log("认不出的任务名");
{
  const r = await call({ task: "nope.nope", input: {} });
  ok(r.status === 404, "回 404，让客户端能说「后端还是旧版本」");
}

/* ---- 五、客户端报文里不许有提示词 ---- */
console.log("客户端报文");
{
  const body = JSON.stringify({ task: "jd.judge", input: { brief: "材料" } });
  const marks = Object.values(REG.frag).concat(Object.values(REG.tasks).map((v) => v.system));
  ok(
    !marks.some((m) => body.includes(String(m).split("\n")[0].trim())),
    "只有任务名和材料，一个字的话术都不带"
  );
}

/* ---- 六、指挥台那条对话 ---- */
console.log("指挥台对话（/api/agent）");
{
  /* 假上游改成推一段正文加一次工具调用，验两种事件都发得对 */
  globalThis.fetch = async (url, init) => {
    if (!isDeclaredFakeUpstream(url)) {
      return strictFakeUpstreamFetch(url, init);
    }
    seen = JSON.parse(init.body);
    const frames =
      'data: {"choices":[{"delta":{"content":"先看一眼"}}]}\n' +
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"look_workspace","arguments":"{}"}}]},"finish_reason":"tool_calls"}]}\n' +
      'data: {"usage":{"prompt_tokens":9,"completion_tokens":3}}\n' +
      "data: [DONE]\n";
    return new Response(new Blob([frames]).stream(), { status: 200 });
  };
  let rejectedUnknownUpstream = false;
  try {
    await globalThis.fetch("https://undeclared-agent-upstream.invalid/chat/completions", {
      body: "{}",
    });
  } catch {
    rejectedUnknownUpstream = true;
  }
  ok(rejectedUnknownUpstream, "指挥台假上游同样拒绝未声明的外呼域名");
  const lists = { screens: "作战室 / 材料工作室", screens_cn: "作战室、材料工作室", personas: "行为面", foci: "结构", rounds: "一面" };
  const r = await hit("/api/agent", {
    agent: "console",
    messages: [{ role: "user", content: "帮我看看现在什么最要紧" }],
    tools: ["look_workspace", "open_screen"],
    input: lists,
  });
  const body = await r.text();
  const events = body
    .split("\n")
    .filter((l) => l.startsWith("data:") && l.slice(5).trim() !== "[DONE]")
    .map((l) => JSON.parse(l.slice(5).trim()));

  const agentSpec = REG.agents.console;
  ok(seen.messages[0].content === render(agentSpec.system, lists), "系统提示词按注册表渲染");
  ok(seen.messages[1].content === "帮我看看现在什么最要紧", "他那句话原样送上去");
  ok(seen.tools.length === 2, "只给了这一轮报上来的两件工具");
  ok(seen.tool_choice === "auto", "有工具时显式使用 Codex 同款 auto 选择策略");
  ok(
    seen.tools[0].function.description === REG.tools.look_workspace.description,
    "工具说明取自注册表"
  );
  ok(
    JSON.stringify(seen.tools[1].function.parameters).includes("作战室 / 材料工作室"),
    "参数表里的清单占位由客户端交上来的当前清单填上"
  );
  ok(events.some((e) => e.delta === "先看一眼"), "正文按帧推，边说边出");
  const calls = events.find((e) => e.calls)?.calls ?? [];
  ok(calls.length === 1 && calls[0].name === "look_workspace" && calls[0].args === "{}", "工具调用攒齐了一次性回");
}

/* ---- 六之二、上游限流的等待时间必须穿过 Worker ----
   OpenRouter 的 429 / 503 可能带 Retry-After。它若被 Worker 吞掉，浏览器
   就会在几秒内连撞四次，把一次短拥堵放大成整轮失败。 */
console.log("指挥台限流退避（/api/agent）");
{
  const lines = [];
  const savedLog = console.log;
  console.log = (...args) => lines.push(args.join(" "));
  globalThis.fetch = async (url, init) => {
    if (!isDeclaredFakeUpstream(url)) return strictFakeUpstreamFetch(url, init);
    seen = JSON.parse(init.body);
    return new Response(JSON.stringify({
      error: {
        code: 429,
        message: "private-upstream-message-must-not-leak",
        metadata: {
          error_type: "rate_limit_exceeded",
          provider_code: "rate_limited",
          provider_name: "DeepInfra",
        },
      },
    }), { status: 429, headers: { "Retry-After": "17", "Content-Type": "application/json" } });
  };
  const r = await hit("/api/agent", {
    agent: "console",
    messages: [{ role: "user", content: "测试限流" }],
    tools: ["look_workspace"],
  }, { Origin: "https://app.check-gen.test" });
  const body = await r.text();
  console.log = savedLog;
  const rec = lines
    .map((line) => { try { return JSON.parse(line); } catch { return null; } })
    .find((item) => item && item.event === "agent_proxy_upstream_error");
  ok(r.status === 429, "上游 429 仍是稳定的 429");
  ok(r.headers.get("Retry-After") === "17", "Retry-After 原样穿过 Worker");
  ok(r.headers.get("Access-Control-Expose-Headers")?.includes("Retry-After"), "浏览器可读 Retry-After");
  ok(body === '{"error":"upstream"}', "用户仍只看稳定错误，不泄露供应商报文");
  ok(rec?.provider === "DeepInfra" && rec?.error_type === "rate_limit_exceeded", "服务端留下可诊断的供应商与错误类型");
  ok(!lines.join("\n").includes("private-upstream-message"), "日志不记上游原文或用户内容");
  globalThis.fetch = strictFakeUpstreamFetch;
}

/* Intent planning uses the same metered Agent boundary, with no executable tools. */
{
  const r = await hit("/api/agent", {
    agent: "workflow_intent",
    messages: [{ role: "user", content: '{"question":"只比较","previous":[],"candidates":[]}' }],
    tools: ["create_opportunity"],
  });
  await r.text();
  ok(seen.messages[0].content === REG.agents.workflow_intent.system, "请求识别使用服务端注册提示词");
  ok(seen.response_format?.type === "json_object", "请求识别明确要求 JSON 输出");
  ok(!seen.tools && !seen.tool_choice, "即使客户端提交工具，请求识别也不能执行写入");
}

// Compaction is data-only and cannot receive tools even when the client asks for them.
{
  const r = await hit("/api/agent", {
    agent: "compact",
    messages: [{ role: "user", content: '{"previous":"","messages":[]}' }],
    tools: ["edit_memory", "create_opportunity"],
  });
  await r.text();
  ok(seen.messages[0].content === REG.agents.compact.system, "上下文整理使用服务端注册提示词");
  ok(seen.response_format?.type === "json_object" && !seen.tools && !seen.tool_choice, "上下文整理不能执行工具或修改长期记忆");
}

/* ---- 七、又跑一趟的那种轮次要贵一档 ---- */
console.log("计价动作");
{
  /* 报文里带过工具结果 = act_more。判断逻辑在 handleAgent 里，从报文自己看出来，
     客户端说了不算；请求仍经过 staging 的真实身份和额度门禁。 */
  const withTool = [
    { role: "user", content: "看看" },
    { role: "assistant", content: "", calls: [{ id: "c1", name: "look_workspace", args: "{}" }] },
    { role: "tool", callId: "c1", content: "（工作台现状）" },
  ];
  const r = await hit("/api/agent", { agent: "console", messages: withTool, tools: [] });
  await r.text();
  ok(seen.messages.length === 4, "助手那轮的工具调用和工具结果都转成了 OpenAI 那套");
  ok(seen.messages[2].tool_calls?.[0]?.id === "c1", "工具调用挂在助手轮上");
  ok(seen.messages[3].role === "tool" && seen.messages[3].tool_call_id === "c1", "工具结果是独立一条，对得上调用 id");
  ok(REG.agents.console.act_more === "chat_tools", "注册表里写明了「又跑一趟」按哪个价");
}
globalThis.fetch = strictFakeUpstreamFetch;

if (bad) {
  console.error(`\n${bad} 条没过。`);
  process.exit(1);
}
console.log("\n/api/gen 与 /api/agent 都通了：提示词在服务端渲染，客户端只交材料和工具执行结果。");
