#!/usr/bin/env node
/* ============================================================================
   工具循环的验收
   ----------------------------------------------------------------------------
   这几条全部来自真实的失败现场，不是设想出来的：

   · 用户问「帮我找找阿里的 ai 产品岗位加进去」。步骤行里明明写着
     「搜了 AI Product Manager，25 条结果」，回话却说「没搜到」——因为那 25 条
     被「只看阿里」这个条件全筛掉了，而工具只回了一句「没搜到」，没说是被谁筛的。
   · 同一轮里「搜了 AI产品 没有结果」出现了两次，一模一样的调用发了两遍，
     白等几十秒。
   · 工具失败时把 Failed to fetch 原样交给模型，模型原样念给中文用户听。
   · 改动到上限时回一句「这一轮改动次数到上限了」，模型照抄。

   这里不跑模型，直接对工具循环的几处约定做断言：调用指纹去重、空结果要说清
   原因、报错要带「别原样转述」的指示。要模型密钥的那两条另在 check-agent.mjs。

   跑法：先起开发服务器（localhost:5347），再 node scripts/check-agent-loop.mjs
   ============================================================================ */

import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const req = createRequire(join(ROOT, "app-v2", "package.json"));
const puppeteer = (await import(pathToFileURL(req.resolve("puppeteer-core")).href)).default;
const BASE = process.env.GR_BASE || "http://localhost:5347";

const browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9222", defaultViewport: null });
const page = await browser.newPage();
const fails = [];
const ok = (c, m, x = "") => {
  console.log((c ? "  ✓ " : "  ✗ ") + m + (x ? `　${x}` : ""));
  if (!c) fails.push(m);
};

await page.goto(BASE + "/app", { waitUntil: "networkidle2" });

console.log("搜岗位：条件把结果筛空时，要说清是被谁筛的");
const r1 = await page.evaluate(async () => {
  const m = await import("/src/lib/agent-tools.ts");
  const tool = m.toolset().find((x) => x.def.name === "search_jobs");
  const t = (k) => k;
  /* 用一个必然存在的关键词 + 一家我们接不到的公司：这正是他那次的形状 */
  const out = await tool.run({ query: "产品经理", companies: ["阿里巴巴"] }, { t });
  return { content: out.content, detail: out.detail, empty: out.empty };
});
ok(/阿里巴巴/.test(r1.content), "说出了是哪一家没有结果", r1.detail ?? "");
ok(/腾讯|网易|美团/.test(r1.content), "说清了我们接得到的是哪几家");
ok(!/^没搜到|一条都没有$/.test(r1.content.trim()), "不再是一句干巴巴的「没搜到」");
ok(/贴|原文|链接/.test(r1.content), "给了能走的那条路（把原文或链接贴过来）");
ok(r1.empty === true, "标记了这次是空的，循环据此不再让它换词空转");

console.log("\n搜岗位：真能搜到时不受影响");
const r2 = await page.evaluate(async () => {
  const m = await import("/src/lib/agent-tools.ts");
  const tool = m.toolset().find((x) => x.def.name === "search_jobs");
  const out = await tool.run({ query: "产品经理" }, { t: (k) => k });
  return { content: out.content.slice(0, 120), detail: out.detail, empty: out.empty };
});
ok(!r2.empty, "有结果时不标空", r2.detail ?? "");
ok(/搜到\s*\d+\s*条/.test(r2.content), "报了真实条数", r2.content.slice(0, 40));

console.log("\n工具循环：同一个调用不许跑两遍");
const src = await page.evaluate(async () => {
  const r = await fetch("/src/lib/agent.ts");
  return await r.text();
});
ok(/callSig\(/.test(src), "有调用指纹");
ok(/done\.set\(sig/.test(src) && /done\.get\(sig\)/.test(src), "跑过的调用记下来了");
ok(/别再用同样的参数重复调用/.test(src), "命中重复时明确告诉模型别再重复");
ok(/dry\s*>=\s*2/.test(src), "连着空转两次就叫停，不让它一直换词");
ok(/别原样转给用户/.test(src), "工具报错带了「别原样转述」的指示");
ok(!/这一轮改动次数到上限了/.test(src), "改动到上限的话术不再是工程语");
ok(/把已经做完的说清楚/.test(src), "到上限时告诉模型该怎么办");

console.log("\n同步：示例永远不进云端，也不从云端拿回来");
const sync = await page.evaluate(async () => {
  const m = await import("/src/lib/sync.ts");
  const at = new Date().toISOString();
  const opp = (id, sample) => ({
    id, company: "C" + id, role: "R", sample, stage: "sourced", fit: 0, fitFactors: [], comp: "",
    updated: "", updatedAt: at, nextAction: { label: "", verb: "" }, risk: { level: "low", label: "" },
    tags: [], jd: "", requirements: [], research: [], questions: [], rounds: [], artifacts: [], timeline: [],
    companyShort: "C", markHue: "0", location: "", source: "",
  });
  const local = {
    v: 4, savedAt: at, touched: true,
    opportunities: [opp("mine", false), opp("demo", true)],
    stories: [{ id: "s1", title: "真的", org: "", period: "", bestFor: [], facts: [], metrics: [], tellAs: "", avoid: "", traps: [] },
              { id: "s2", sample: true, title: "示例", org: "", period: "", bestFor: [], facts: [], metrics: [], tellAs: "", avoid: "", traps: [] }],
    bullets: {}, removed: {}, resumeTranslations: {}, profile: {},
  };
  const remote = { jobs: [{ slug: "demo2", data: opp("demo2", true) }], profile: { stories: [{ id: "s3", sample: true, title: "云端示例" }] } };
  const res = m.merge(local, remote);
  return {
    mergedIds: res.merged.opportunities.map((o) => o.id),
    pushIds: res.toPush.map((o) => o.id),
    delIds: res.toDelete,
    storyIds: res.merged.stories.map((s) => s.id),
  };
});
ok(!sync.pushIds.includes("demo"), "本地示例不会被推上云", sync.pushIds.join("、") || "（没有要推的）");
ok(!sync.mergedIds.includes("demo2"), "云端的示例不会被拉回来", sync.mergedIds.join("、"));
ok(sync.delIds.includes("demo2"), "云端残留的示例会被清掉", sync.delIds.join("、"));
ok(sync.mergedIds.includes("mine"), "自己的机会照常留着");
ok(!sync.storyIds.includes("s2") && !sync.storyIds.includes("s3"), "两个方向的示例经历都挡住了", sync.storyIds.join("、"));
ok(sync.storyIds.includes("s1"), "自己的经历照常留着");

await page.close();
browser.disconnect();
console.log(fails.length ? `\n工具循环验收不通过，${fails.length} 条：\n` + fails.map((f) => "  - " + f).join("\n") : "\n工具循环验收通过。");
process.exit(fails.length ? 1 : 0);
