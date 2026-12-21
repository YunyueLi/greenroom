#!/usr/bin/env node
/* ============================================================================
   credits 验收
   ----------------------------------------------------------------------------
   余额这层出问题的方式很特别：它不会报错，只会显示一个错的数字，而用户会照着
   那个数字做决定。所以这里验的不是「有没有渲染出来」，是「渲染出来的数对不对、
   该藏的时候藏没藏住」。

   登录要密码，只有本人能输，所以这里不真登录。两件事分别验：

   1. **算数**：消耗表里十二件事的总额是不是由每次调用的单价算出来的，而不是抄的。
      两张表一旦各写各的，订阅页上写着 60、实际扣 45 这种事就会发生，而且没人
      会发现——它不报错。
   2. **一致**：客户端的单价表和 worker 的 CREDIT_COST 逐项相等。这两处是分开的
      两个文件、两种语言，靠人记着同步是靠不住的。

   跑法：先起开发服务器（localhost:5347），再 node scripts/check-credits.mjs
   ============================================================================ */

import { createRequire } from "node:module";
import { pathToFileURL, fileURLToPath } from "node:url";
import { join, dirname } from "node:path";
import { readFileSync, readdirSync } from "node:fs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const req = createRequire(join(ROOT, "app-v2", "package.json"));
const puppeteer = (await import(pathToFileURL(req.resolve("puppeteer-core")).href)).default;
const BASE = process.env.GR_BASE || "http://localhost:5347";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const fails = [];
const ok = (cond, msg, extra = "") => {
  console.log((cond ? "  ✓ " : "  ✗ ") + msg + (extra ? `　${extra}` : ""));
  if (!cond) fails.push(msg);
};

/* ---- 1. worker 的价目表（从源码里读，不复述） ---------------------------- */
const workerSrc = [
  readFileSync(join(ROOT, "worker", "src", "index.js"), "utf8"),
  readFileSync(join(ROOT, "worker", "src", "billing", "credits.js"), "utf8"),
  readFileSync(join(ROOT, "worker", "src", "billing", "gate.js"), "utf8"),
].join("\n");
const costBlock = workerSrc.match(/const CREDIT_COST = \{([\s\S]*?)\n\};/);
if (!costBlock) {
  console.error("worker 里找不到 CREDIT_COST");
  process.exit(1);
}
const workerCost = {};
for (const m of costBlock[1].matchAll(/^\s*(\w+):\s*(\d+),/gm)) workerCost[m[1]] = +m[2];

let browser;
let own = false;
try {
  browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9222", defaultViewport: null });
} catch {
  browser = await puppeteer.launch({
    executablePath: process.env.GR_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: "new",
  });
  own = true;
}
const page = await browser.newPage();
await page.goto(BASE + "/app", { waitUntil: "networkidle2" });
await sleep(1000);

const mod = await page.evaluate(async () => {
  try {
    const c = await import("/src/lib/credits.ts");
    return {
      perCall: c.PER_CALL,
      totals: c.ACTION_TOTAL,
      low: c.LOW,
      critical: c.CRITICAL,
      metered: !!(await import("/src/lib/auth.ts")).getSession(),
      batch: (await import("/src/lib/job-match.ts")).SCORE_BATCH,
      applyRounds: (await import("/src/lib/credits.ts")).APPLY_ROUNDS_EST,
    };
  } catch (e) {
    return { error: String(e) };
  }
});
if (mod.error) {
  console.error("拿不到 credits 模块：" + mod.error);
  process.exit(1);
}

console.log("\n一、客户端与 worker 的价目表逐项对齐");
const names = new Set([...Object.keys(workerCost), ...Object.keys(mod.perCall)]);
for (const n of names) {
  ok(
    workerCost[n] === mod.perCall[n],
    `${n} 两边一致`,
    `worker=${workerCost[n] ?? "缺"} 客户端=${mod.perCall[n] ?? "缺"}`
  );
}

console.log("\n二、订阅页上的总额是算出来的，不是抄的");
const P = mod.perCall;
/* 批数从 job-match.ts 里取，不在这里另写一个数——测试自己抄一份，就验不出
   「页面上的数和真实批数对不上」这类问题了。第一版价目表正是这么错的。 */
const batch = mod.batch;
ok(typeof batch === "number" && batch > 0, "拿到了真实的打分批大小", `SCORE_BATCH=${batch}`);
/* 代填的轮次同理：一张表要看几遍页面才填完是编排层的事，价目页照它算。 */
const rounds = mod.applyRounds;
ok(typeof rounds === "number" && rounds > 0, "拿到了真实的代填轮次估值", `APPLY_ROUNDS_EST=${rounds}`);
const expect = {
  cr_a_chat: P.chat,
  cr_a_chat_tools: P.chat + P.chat_tools,
  /* 贴一张截图问一句：读图那一步，加上这一轮对话本身。只标读图那 1 个是不老实的——
     主模型拿到读图结果之后还要再跑一趟，那一趟就是 chat_tools。 */
  cr_a_image: P.chat + P.chat_tools + P.read_image,
  cr_a_diagnose: 0,
  cr_a_translate: P.translate,
  cr_a_setup: P.chat + P.setup,
  cr_a_prep: P.prep,
  cr_a_apply: P.apply_step * rounds,
  cr_a_tailor: P.tailor,
  cr_a_search: P.chat + P.score * Math.ceil(60 / batch),
  cr_a_mock: P.mock_turn * 5 + P.mock_report,
  /* 一场 45 分钟的面试：约 90 次提词，外加 45 分钟托管转写。
     转写那一半是 2026.08 实战助手托管化之后加的，这里当时没跟着补，页面早就是 450。 */
  cr_a_live: P.live_turn * 90 + P.listen_min * 45,
};
for (const row of mod.totals) {
  ok(row.credits === expect[row.k], `${row.k} 总额对得上`, `页面=${row.credits} 应为=${expect[row.k]}`);
}
ok(mod.totals.length === 12, "消耗表十二行", `实际 ${mod.totals.length}`);
ok(
  mod.totals.some((r) => r.credits === 0),
  "有一件事是免费的（简历诊断在本机跑，不该收）"
);

console.log("\n三、见底的两条线");
ok(mod.critical < mod.low, "拦下来的线比提醒的线低", `${mod.critical} < ${mod.low}`);
ok(mod.low > 0 && mod.low <= P.mock_turn * 5 + P.mock_report, "提醒线不高于一场模拟的价钱", `LOW=${mod.low}`);

/* 「模型由我们出」现在是唯一的一条路（自带密钥那一套已经整体下线），所以这里验的是
   它真的发布出去了：直接查发出去的产物里有没有这条路。 */
console.log("\n四、产物里确实带着托管那条路");
const distDir = join(ROOT, "dist", "pages", "assets");
let bundle = "";
try {
  for (const f of readdirSync(distDir)) if (f.endsWith(".js")) bundle += readFileSync(join(distDir, f), "utf8");
} catch {
  /* 没构建过就没得验 */
}
if (!bundle) {
  console.log("  – 跳过：dist/pages 还没构建，先跑 bash scripts/build-pages.sh");
} else {
  /* 提示词搬到服务端之后这两条改了形态。原来验的是「产物里有 /api/model，并且带着
     客户端声明的计费动作头」；现在计费动作由服务端按任务查表决定，客户端不再声明，
     旧断言要求的正是特意去掉的东西。改验现在的正确形态：计量调用走 /api/gen 与
     /api/agent，且产物里不应再出现客户端声明动作的那个请求头。 */
  ok(bundle.includes("/api/gen"), "产物里有服务端生成接口");
  ok(bundle.includes("/api/agent"), "产物里有服务端对话接口");
  ok(!bundle.includes("X-Greenroom-Act"), "产物里没有客户端声明的计费动作头（动作由服务端决定）");
  ok(bundle.includes("/api/credits"), "产物里会去拉余额");
  ok(!/sk-[A-Za-z0-9]{20,}/.test(bundle), "产物里没有密钥");
}

/* 防谎报的下限一旦收得太紧，就会悄悄盖过标价表——而这一页卖的就是「页面上写的数
   就是你付的数」。所以这一节验的是两件相反的事同时成立：正常动作照标价扣，
   谎报的巨型调用照实扣。第一版下限没留余量，一轮普通对话标价 1 会被扣成 2。 */
console.log("\n五、防谎报的下限没盖过标价");
const nums = (re) => {
  const m = workerSrc.match(re);
  return m ? Number(eval(m[1])) : NaN;
};
const CREDIT_CNY = nums(/const CREDIT_CNY = ([\d.]+);/);
const SLACK = nums(/const FLOOR_SLACK = ([\d.]+);/);
/* 单价常量在 worker 里用 FX_CNY_PER_USD 组装（换汇率只动一处），eval 前把它绑进来。
   flash / pro 两档分开验：模拟面试与建机会走 pro，单价约是 flash 的三倍。 */
const FX = nums(/const FX_CNY_PER_USD = ([\d.]+);/);
const tok = (re) => {
  const m = workerSrc.match(re);
  return m ? Number(eval(`(() => { const FX_CNY_PER_USD = ${FX}; return ${m[1]}; })()`)) : NaN;
};
const TIN = tok(/const TOK_IN_CNY = ([\w.*\/\s]+);/);
const TOUT = tok(/const TOK_OUT_CNY = ([\w.*\/\s]+);/);
const TIN_PRO = tok(/const TOK_IN_CNY_PRO = ([\w.*\/\s]+);/);
const TOUT_PRO = tok(/const TOK_OUT_CNY_PRO = ([\w.*\/\s]+);/);
const floorOf = (pi, po, pro = false) =>
  Math.ceil((pi * (pro ? TIN_PRO : TIN) + po * (pro ? TOUT_PRO : TOUT)) / (CREDIT_CNY * SLACK));
ok(Number.isFinite(SLACK) && SLACK >= 1, "下限留了余量", `FLOOR_SLACK=${SLACK}`);
ok(Number.isFinite(TIN_PRO) && TIN_PRO > TIN, "pro 档单价读到了且高于 flash", `flash=${TIN} pro=${TIN_PRO}`);
/* 2026.08.17 起两个档位指向同一个模型（deepseek-v4-flash），所以这里一律按 flash 折算。
   pro 那两个常数仍留在 worker 里当兜底口径，上面那条断言看着它们；哪天某一步真换回
   贵档，把对应这行的最后一位改回 true——它一改，下面这条「不许盖过标价」就会立刻
   把不划算的那一步顶出来。 */
const 常见 = [
  // 名称, 输入 token, 输出 token, 标价, 是否 pro 档
  ["普通对话一轮", 5900, 600, P.chat, false],
  ["调了工具那一轮", 19200, 1200, P.chat_tools, false],
  ["定制一版简历", 7000, 3000, P.tailor, false],
  ["模拟一道题", 6000, 500, P.mock_turn, false],
  ["模拟收尾报告", 8000, 2000, P.mock_report, false],
  ["建一条机会（单次调用）", 30000, 5000, P.setup, false],
  ["实时提词一次", 3000, 250, P.live_turn, false],
];
for (const [名, pi, po, listed, pro] of 常见) {
  const 实扣 = Math.max(listed, floorOf(pi, po, pro));
  ok(实扣 === listed, `${名} 照标价扣`, `标价 ${listed}　实扣 ${实扣}`);
}
ok(
  Math.max(P.chat, floorOf(100000, 2000)) > P.chat * 3,
  "谎报成便宜动作的巨型调用仍然照实扣",
  `实扣 ${Math.max(P.chat, floorOf(100000, 2000))}`
);

console.log("\n六、免费额度：界面上的数就是服务端发的数");
/* 「注册送 …」是对外的承诺，而真正发多少在 worker 的环境变量里。两处各写一份必然漂，
   而漂了没人会发现——用户拿到的比页面写的少，只有他自己知道。所以在这里焊死。 */
const wrangler = readFileSync(join(ROOT, "worker", "wrangler.jsonc"), "utf8");
const grantNew = +(wrangler.match(/"FREE_GRANT_NEW"\s*:\s*"(\d+)"/)?.[1] ?? -1);
const grantMonth = +(wrangler.match(/"FREE_GRANT_MONTH"\s*:\s*"(\d+)"/)?.[1] ?? -1);
const i18nSrc = readFileSync(join(ROOT, "app-v2", "src", "i18n.tsx"), "utf8");
const freePer = i18nSrc.match(/plan_free_per:\s*\{\s*zh:\s*"([^"]*)"/)?.[1] ?? "";
ok(grantNew >= 0, "wrangler.jsonc 里读到注册赠额", String(grantNew));
ok(
  grantNew > 0 ? freePer.includes(String(grantNew)) : !/\d/.test(freePer),
  grantNew > 0 ? "订阅页那句「注册送 …」和服务端发的数一致" : "不赠送额度，免费那一档就不该写任何数字",
  `页面「${freePer}」　服务端 ${grantNew}`
);
ok(
  grantMonth > 0 ? /每月|a month/.test(freePer) : !/每月/.test(freePer),
  grantMonth > 0 ? "有每月补额，文案里说了" : "没有每月补额，文案里也没提",
  `每月 ${grantMonth}`
);

console.log("\n七、成本封顶：免费这一档必须有上限");
ok(/FREE_BUDGET_CNY/.test(workerSrc), "worker 读得到封顶设置");
ok(/error: "budget"/.test(workerSrc), "超了会明确回一个 budget，而不是含糊报错");
ok(
  /tier === "free" && \(await budgetGone\(env\)\)/.test(workerSrc),
  "只冻免费这一档，付过钱的照常跑"
);
ok(
  /INSERT INTO spend_month/.test(workerSrc),
  "每次计量调用都把真实花费累加进去（不然封顶无从判断）"
);

console.log("\n八、扣费只发生在服务端");
ok(
  !/balance\s*[-+]=|balance\s*=\s*balance/.test(readFileSync(join(ROOT, "app-v2", "src", "lib", "credits.ts"), "utf8")),
  "客户端不自己算余额"
);
ok(
  /UPDATE credit_balance SET balance=balance-/.test(workerSrc),
  "扣费语句在 worker 里"
);
ok(
  /INSERT INTO credit_ledger/.test(workerSrc),
  "每一笔都写流水"
);
ok(
  /if \(!u\) return;[\s\S]{0,500}chargeCredits/.test(workerSrc),
  "没拿到用量就不扣（失败不扣是这么来的，不靠单独的退款路径）"
);

await page.close();
if (own) await browser.close();
console.log(
  fails.length
    ? `\ncredits 验收未通过：${fails.length} 条\n` + fails.map((f) => "  · " + f).join("\n")
    : `\ncredits 验收通过：${names.size} 项价目对齐，十二行消耗表由单价算出，免费额度与服务端一致，成本有封顶。`
);
process.exit(fails.length ? 1 : 0);
