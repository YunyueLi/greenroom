#!/usr/bin/env node
/* ============================================================================
   简历诊断的验收：简体正文里混进繁体字这一条
   ----------------------------------------------------------------------------
   起因是用户的排版稿上「用戶」「客戶」的「戶」混在满篇简体里，从别处导出的文件带
   进来的。这一条的难处不在查得出来，在**不误伤**：通篇繁体是港澳台用户的正常写法，
   一个字都不该报；简历里的繁体又常常是专有名词（公司名、学校名、「臺灣」「國立」）。
   所以这份验收里挡误报的断言比挡漏报的多。

   跑法：先起开发服务器（localhost:5347），再 node scripts/check-diag.mjs
   模块从页内 import，走 Vite 现编的那份源码，不另做一套编译。
   ============================================================================ */

import { createRequire } from "node:module";
import { pathToFileURL, fileURLToPath } from "node:url";
import { join, dirname } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const req = createRequire(join(ROOT, "app-v2", "package.json"));
const puppeteer = (await import(pathToFileURL(req.resolve("puppeteer-core")).href)).default;
const BASE = process.env.GR_BASE || "http://localhost:5347";

const fails = [];
const ok = (cond, msg, extra = "") => {
  console.log((cond ? "  ✓ " : "  ✗ ") + msg + (extra ? `　${extra}` : ""));
  if (!cond) fails.push(msg);
};

const browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9222", defaultViewport: null });
/* 自己开一份隔离的浏览上下文：仓库里同时有好几条线在跑卡口脚本、都连同一个常驻
   浏览器、都往 localStorage 塞夹具，共用默认上下文时别人的一次清空就能把这边的
   夹具抹掉，验收变成看运气。 */
const ctx = (await browser.createBrowserContext?.()) ?? null;
const page = await (ctx ?? browser).newPage();
page.on("pageerror", (e) => fails.push("页面报错：" + e.message));
await page.goto(BASE + "/app/studio", { waitUntil: "networkidle2" });

/** 在页内跑一段，模块由 Vite 现编 */
const run = (fn, arg) =>
  page.evaluate(
    async (a) => {
      const doc = await import("/src/lib/resume-doc.ts");
      const chk = await import("/src/lib/resume-check.ts");
      // eslint-disable-next-line no-eval
      return (0, eval)("(" + a.src + ")")({ doc, chk }, a.arg);
    },
    { src: fn.toString(), arg }
  );

/* 一份够长的简体简历。CJK 字数必须过 80，否则按设计不该报——太短的稿子里
   一两个繁体字说明不了「混用」。 */
const 简体正文 = [
  "林一帆",
  "linyifan@example.com · 13800000000 · 上海",
  "",
  "工作经历",
  "星澜科技 ｜ 高级产品经理 ｜ 平台组 · 上海 ｜ 2023.04 - 至今",
  "- 负责用户增长方向的产品规划，把新用户次日留存从三成一做到四成二。",
  "- 主导数据看板重构，覆盖八条业务线，团队排查问题的时间从两天缩到半天。",
  "- 与算法、后端共同确定推荐策略的取舍，上线后人均使用时长提升一成八。",
  "",
  "远屿资本 ｜ 投资分析师 ｜ 一级市场 · 上海 ｜ 2021.07 - 2023.03",
  "- 覆盖企业服务与消费两个方向，独立完成十二份行业研究报告。",
  "- 参与四个项目的尽调与交割，其中两个已完成下一轮融资。",
  "",
  "教育经历",
  "复旦大学 ｜ 经济学 ｜ 硕士 ｜ 2018.09 - 2021.06",
].join("\n");

const t = (k, v) => k + (v ? JSON.stringify(v) : "");

async function 查(text) {
  return run(({ doc, chk }, { text }) => {
    const d = doc.parseResume(text);
    const items = chk.diagnoseResume(d, text, { t: (k) => k });
    const it = items.find((x) => x.id === "e-hant") || null;
    return { 报了: !!it, chars: it?.fix?.chars ?? [], kind: it?.fix?.kind ?? "" };
  }, { text });
}

console.log("\n一、该报的要报");

/* 防的是：用户那份稿子上的「戶」印到纸上，我们一句话都不说。 */
{
  const text = 简体正文.replace("用户增长", "用戶增长");
  const r = await 查(text);
  ok(r.报了, "满篇简体里混一个「戶」，报出来了");
  ok(r.chars.join("") === "戶", "查出来的就是那一个字，没多报", `chars=${r.chars.join("、")}`);
  ok(r.kind === "hant", "给的是繁体换简体这个动作");
}

/* 防的是：混进来好几个字时只报第一个，他改完一次还剩一堆。 */
{
  const text = 简体正文.replace("用户增长", "用戶增長").replace("数据看板", "數據看板");
  const r = await 查(text);
  ok(r.报了 && r.chars.length >= 3, "混进来好几个字时全都列出来", `chars=${r.chars.join("、")}`);
}

console.log("\n二、不该报的一个字都不许报（这几条是这一项的要害）");

/* 防的是：把港澳台用户的正常简历判成有毛病。这是最容易得罪人的一种误报。 */
{
  const 繁体正文 = 简体正文
    .replace(/用户/g, "用戶").replace(/数据/g, "數據").replace(/团队/g, "團隊")
    .replace(/产品/g, "產品").replace(/负责/g, "負責").replace(/经历/g, "經歷")
    .replace(/经济学/g, "經濟學").replace(/业务线/g, "業務線").replace(/时间/g, "時間")
    .replace(/覆盖/g, "覆蓋").replace(/参与/g, "參與").replace(/报告/g, "報告")
    .replace(/资本/g, "資本").replace(/独立/g, "獨立").replace(/学/g, "學")
    .replace(/规划/g, "規劃").replace(/看板/g, "看板").replace(/确定/g, "確定");
  const r = await 查(繁体正文);
  ok(!r.报了, "通篇繁体的简历一条都不报");
}

/* 防的是：一份只有几行的稿子里出现一个繁体字就报——样本太小，判不出「混用」。 */
{
  const 短稿 = "林一帆\nlinyifan@example.com · 13800000000\n\n工作经历\n星澜科技 ｜ 产品经理 ｜ 2023.04 - 至今\n- 负责用戶增长。";
  const r = await 查(短稿);
  ok(!r.报了, "正文太短时不报");
}

/* 防的是：对照表里没有的繁体字被算进占比，或者反过来被当成没查到。
   这一条同时说明了这一项的边界：表只收简历里真会出现的常用字，不假装查得全。 */
{
  const text = 简体正文.replace("林一帆", "林一帆（曾用名 鬱）");
  const r = await 查(text);
  ok(!r.报了, "对照表里没有的繁体字（鬱）不报，也不硬凑");
}

console.log("\n三、改完之后只动那几个字");

/* 防的是：一键改完把别处也顺带改了。改的是用户的简历，多改一个字都是篡改。 */
{
  const before = 简体正文.replace("用户增长", "用戶增長");
  const after = await run(({ chk }, { text, chars }) => chk.toHans(text, chars), {
    text: before,
    chars: ["戶", "長"],
  });
  ok(after.includes("用户增长"), "点名的那两个字换成了简体");
  ok(!/[戶長]/.test(after), "原文里再也没有这两个繁体字");
  ok(after.length === before.length, "长度一字不差，说明只做了替换没有增删");
  const 只差那两处 = [...before].filter((c, i) => c !== after[i]).length === 2;
  ok(只差那两处, "逐字比对，只有那两处不同");
}

/* 防的是：把没点名的字也一起换掉。面板上摆出来的是哪几个字，改的就只能是那几个。 */
{
  const before = 简体正文.replace("用户增长", "用戶增長");
  const after = await run(({ chk }, { text, chars }) => chk.toHans(text, chars), { text: before, chars: ["戶"] });
  ok(after.includes("用户增長"), "只点名「戶」时，「長」原样留着");
}

await page.close();
if (ctx) await ctx.close();
browser.disconnect();

console.log("");
if (fails.length) {
  console.log(`简历诊断验收未通过：${fails.length} 条`);
  for (const f of fails) console.log("  · " + f);
  process.exit(1);
}
console.log("简历诊断验收通过：简繁混用这一条查得准、不误伤、改完只动点名的那几个字。");
