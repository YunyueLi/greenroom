#!/usr/bin/env node
/* ============================================================================
   Partial / malformed workspace data regression check
   ----------------------------------------------------------------------------
   Verifies that store.ts safely normalizes incomplete or malformed records
   from both localStorage and cloud sync (replaceWorkspace) without throwing,
   dropping valid records, or mutating normalized state on repeated loads.

   Run: node scripts/check-partial-data.mjs
   ============================================================================ */

import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const require_ = createRequire(join(ROOT, "app-v2", "package.json"));
const esbuild = require_("esbuild");

const fails = [];
const ok = (cond, msg, extra = "") => {
  console.log((cond ? "  ✓ " : "  ✗ ") + msg + (extra ? `　${extra}` : ""));
  if (!cond) fails.push(msg);
};

const DIRTY = {
  v: 2,
  bullets: {},
  stories: [
    { id: "s1", title: "半截经历" },
    { id: "s2", title: null, org: 42, period: null, facts: null, metrics: [null, "x"], bestFor: undefined },
  ],
  opportunities: [
    // Product brand alias ("微信") should canonicalize to "腾讯" while keeping source name.
    { id: "o1", company: "微信", stage: "applied" },
    // Missing array and nested object fields.
    { id: "o2", company: "远屿资本", role: "分析师", nextAction: null, risk: undefined },
    // Wrong scalar types.
    { id: "o3", company: "某公司", fit: "80", jd: null, comp: 123, updated: null, stage: "unknown-stage" },
    // Malformed record missing id: store must synthesize a stable non-empty id.
    { company: "星澜科技", role: "AI 产品经理", stage: "interviewing" },
  ],
  jobSearch: {
    at: null,
    terms: ["产品经理", null],
    hits: [{ id: "h1" }, {}, null, "not-an-object", { id: "h2", company: null, role: undefined }],
    taken: null,
  },
};

const store = join(ROOT, "app-v2", "src", "data", "store.ts");
const built = esbuild.buildSync({
  entryPoints: [store],
  bundle: true,
  format: "esm",
  write: false,
  platform: "browser",
  logLevel: "silent",
});
const code = built.outputFiles[0].text;

const mem = new Map([["gr_workspace", JSON.stringify(DIRTY)]]);
globalThis.localStorage = {
  getItem: (k) => mem.get(k) ?? null,
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
};
globalThis.window = { addEventListener() {} };

console.log("\n一、脏存档读得下去（本机存档入口）");
let mod;
try {
  mod = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
  ok(true, "load() 没有抛");
} catch (e) {
  ok(false, "load() 没有抛", String(e).slice(0, 160));
  console.log("\n半截数据验收未通过：store 在加载脏存档时就崩了");
  process.exit(1);
}

const w = mod.getWorkspace();
console.log("\n二、机会条目字段规整");
const opps = w.opportunities;
ok(opps.length === 4, "四条机会都还在（不丢用户数据）", `实际 ${opps.length}`);
ok(
  opps.every((o) => typeof o.id === "string" && o.id.length > 0),
  "每条都带着非空 id（缺 id 的残缺记录自动补齐稳定 id）"
);
ok(
  opps.every((o) => typeof o.nextAction?.label === "string"),
  "nextAction.label 一律是字符串"
);
ok(
  opps.every((o) => typeof o.risk?.label === "string" && typeof o.risk?.level === "string"),
  "risk.level / risk.label 一律是字符串"
);
for (const f of ["fitFactors", "tags", "requirements", "research", "questions", "rounds", "artifacts", "timeline"]) {
  ok(opps.every((o) => Array.isArray(o[f])), `${f} 一律是数组`);
}
ok(
  opps.every((o) => typeof o.fit === "number" && typeof o.jd === "string" && typeof o.comp === "string"),
  "fit / jd / comp 类型正确"
);
ok(
  opps.every((o) => typeof o.role === "string" && typeof o.company === "string"),
  "company / role 一律是字符串"
);
ok(
  opps.find((o) => o.id === "o3")?.stage === "sourced",
  "未知 stage 安全回退为 sourced"
);
const wechat = opps.find((o) => o.id === "o1");
ok(wechat?.company === "腾讯", "「微信」读回时归一为「腾讯」");
ok(wechat?.companySourceName === "微信", "归一后仍保留来源产品名");
ok(wechat?.companyShort === "腾讯", "公司短标同步更新");

console.log("\n三、经历库字段规整");
const st = w.stories;
ok(st.length === 2, "两条经历都还在", `实际 ${st.length}`);
ok(
  st.every((s) => typeof s.title === "string" && typeof s.org === "string" && typeof s.period === "string"),
  "title / org / period 一律是字符串"
);
ok(
  st.every((s) => Array.isArray(s.facts) && Array.isArray(s.bestFor) && Array.isArray(s.traps)),
  "facts / bestFor / traps 一律是数组"
);
ok(
  st.every((s) => Array.isArray(s.metrics) && s.metrics.every((m) => m && typeof m === "object")),
  "metrics 里没有非对象的行"
);

console.log("\n四、搜岗结果字段规整");
const js = w.jobSearch;
ok(Array.isArray(js.hits), "hits 是数组");
ok(js.hits.every((h) => h && typeof h === "object"), "非对象的行已剔除", `剩 ${js.hits.length} 条`);
ok(
  js.hits.every((h) => typeof h.company === "string" && typeof h.role === "string"),
  "每行的 company / role 都是字符串"
);
ok(
  js.hits.every((h) => typeof (String(h.company) + String(h.role)).toLowerCase() === "string"),
  "(company + role).toLowerCase() 可安全执行"
);
ok(js.taken && typeof js.taken === "object", "taken 是对象");
ok(Array.isArray(js.terms) && js.terms.every((x) => typeof x === "string"), "terms 全是字符串");

console.log("\n五、幂等性与云端写入入口");
try {
  const once = mod.getWorkspace();
  mod.replaceWorkspace(JSON.parse(JSON.stringify(once)));
  const twice = mod.getWorkspace();
  ok(
    JSON.stringify(once.opportunities) === JSON.stringify(twice.opportunities),
    "反复 replaceWorkspace 规整结果完全幂等"
  );

  mod.replaceWorkspace(JSON.parse(JSON.stringify(DIRTY)));
  const w2 = mod.getWorkspace();
  ok(
    w2.opportunities.every((o) => typeof o.id === "string" && o.id.length > 0 && typeof o.nextAction?.label === "string") &&
      w2.jobSearch.hits.every((h) => typeof h.company === "string"),
    "云端拉回的残缺数据经 replaceWorkspace 后同样规整"
  );
} catch (e) {
  ok(false, "replaceWorkspace 没有抛", String(e).slice(0, 160));
}

console.log(
  fails.length
    ? `\n半截数据验收未通过：${fails.length} 条\n` + fails.map((f) => "  · " + f).join("\n")
    : "\n半截数据验收通过：脏存档读得进来、字段形状齐整、两个入口都设了防。"
);
process.exit(fails.length ? 1 : 0);
