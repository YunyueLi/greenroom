#!/usr/bin/env node
/* ============================================================================
   匹配度与智能排序的验收
   ----------------------------------------------------------------------------
   这两件各有一种「不报错也不会被发现」的坏法，验收就是照着这两种坏法写的：

   · **匹配度会自己变。** 模型直接给分数时，同一份简历同一个岗位这次 73、下次 58。
     他不会怀疑工具，他会怀疑自己的简历。所以这里逐条验「数值这一层完全由规则算」：
     同样的判断永远同样的分，一条加分项翻档不许动显示的数，一条必须项翻档必须动。
   · **排序会偷偷改字。** 顺序换了，中间少了一条要点、或者一句话被润色过——纸上
     看不出来，他可能直接导出去投了。所以每一次重排之后都把改前改后的全部文字取出来
     对照，一个字不一样就算不通过；连「计划里带了一个重复的下标」这种会复制一条、
     丢掉另一条的写法也要被挡住。

   跑法：先起开发服务器（localhost:5347），再 node scripts/check-fit.mjs
   加 --live 会真调一次模型判档（慢、要联网、消耗 credits），默认不跑。

   浏览器复用常驻的那一个（127.0.0.1:9222），不自己启：反复拉起系统 Chrome 会把
   他正在用的窗口搅乱，而且每次都要重新等一遍首屏。
   ============================================================================ */

import { createRequire } from "node:module";
import { pathToFileURL, fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const req = createRequire(join(ROOT, "app-v2", "package.json"));
const puppeteer = (await import(pathToFileURL(req.resolve("puppeteer-core")).href)).default;
const BASE = process.env.GR_BASE || "http://localhost:5347";
const LIVE = process.argv.includes("--live");

const fails = [];
const ok = (cond, msg, extra = "") => {
  console.log((cond ? "  ✓ " : "  ✗ ") + msg + (extra ? `　${extra}` : ""));
  if (!cond) fails.push(msg);
};

/* 简历取示例工作区那一份（虚构人物林一帆）。不在这里另抄一份：抄一份就会跟示例
   数据慢慢走散，而走散之后这份验收测的就不是产品里跑的那份文本了。
   md 的记号剥掉——主档在产品里本来就是纯文本。 */
const RESUME = readFileSync(join(ROOT, "examples", "demo-workspace", "resume.md"), "utf8")
  .replace(/^---[\s\S]*?\n---\n/, "")
  .replace(/^#{1,6}\s*/gm, "")
  .trim();

/* 示例简历本身已经是倒序、而且最相关的那段就在最前面——重排在它上面几乎不动，
   那样「排完了吗」这条断言就等于没验。所以再接一段项目经历，故意排得不合适：
   最贴这个岗位的那个项目写在最后。人物与项目同属示例世界观，都是虚构的。 */
const RESUME_PLUS =
  RESUME +
  [
    "",
    "项目经历",
    "",
    "出行客服知识库重构｜负责人｜2025.03 – 2025.08",
    "- 把三套散落的话术库合成一套，检索命中率从 62% 提到 84%",
    "社区活动小程序｜产品｜2022.05 – 2022.11",
    "- 校友会活动报名工具，累计报名 3,000 人次",
    "对话评测平台｜产品负责人｜2023.01 – 2023.09",
    "- 搭大模型对话评测平台，支持 agent 多轮评测与灰度放量对比",
  ].join("\n");

/* 目标岗位：星澜科技的 AI 产品岗。要求清单里有能对上青柠出行那段的（大模型、评测、
   灰度），也有简历里完全没有的（多模态、出海）——两种都得有，否则验不出「缺口
   排在最前」和「必须项缺一条要封顶」。 */
const JD = [
  "星澜科技 · AI 产品经理（对话产品方向）",
  "",
  "岗位职责",
  "- 负责对话式 AI 产品从需求到上线的全流程",
  "- 与算法团队协作定义评测口径",
  "",
  "任职要求",
  "- 必须具备 3 年以上产品经理经验，其中至少 1 年大模型相关产品经验",
  "- 有 agent 或对话系统的落地经验，能独立搭建评测集并推动灰度放量",
  "- 熟悉增长实验体系，能用数据说明产品改动的效果",
  "- 本科及以上学历",
  "- 有多模态产品经验者优先",
  "- 有出海产品经验加分",
].join("\n");

let browser;
try {
  browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9222", defaultViewport: null });
} catch {
  console.error("连不上常驻的无头浏览器（127.0.0.1:9222）。先把它起起来，不要另启一个系统 Chrome。");
  process.exit(2);
}
const page = await browser.newPage();
page.setDefaultTimeout(180_000);
await page.goto(BASE + "/app", { waitUntil: "networkidle2" });

const run = (fn, arg) => page.evaluate(fn, arg);

/* ---------------------------------------------------------------------------
   一、要求清单：同一段招聘正文永远切出同一份
--------------------------------------------------------------------------- */
console.log("\n一、要求清单是规则切的，分母不会漂");
{
  const r = await run(async (jd) => {
    const m = await import("/src/lib/resume-fit.ts");
    const a = m.splitRequirements(jd);
    const b = m.splitRequirements(jd);
    return { a, b, same: JSON.stringify(a) === JSON.stringify(b) };
  }, JD);
  /* 防的是「让模型顺手抽要求」那条路：这次抽 9 条、下次 12 条，分母一变分数必跟着
     变，而变化的原因跟这个人的简历毫无关系。 */
  ok(r.same, "同一段正文切两次，清单一模一样", `${r.a.length} 条`);
  ok(r.a.length >= 4, "切得出要求，不是空清单", `${r.a.length} 条`);
  /* 防的是把职责当成要求收进来：职责是公司要做的事，不是对人的要求，混进来会把
     分母撑大、把分数压低。 */
  ok(
    !r.a.some((x) => x.requirement.includes("全流程")),
    "「岗位职责」那一段没有被当成要求收进来"
  );
  ok(
    r.a.some((x) => x.weight === "must") && r.a.some((x) => x.weight === "nice"),
    "必须项和加分项分得开",
    r.a.map((x) => x.weight).join(",")
  );
}

/* ---------------------------------------------------------------------------
   二、分数完全由规则算：同样的判断永远同样的数
--------------------------------------------------------------------------- */
console.log("\n二、分数是算出来的，不是模型给的");
{
  const r = await run(async () => {
    const m = await import("/src/lib/resume-fit.ts");
    const lines = [
      { requirement: "3 年以上产品经验", weight: "must", status: "strong", evidence: "" },
      { requirement: "大模型产品经验", weight: "must", status: "strong", evidence: "" },
      { requirement: "增长实验体系", weight: "strong", status: "strong", evidence: "" },
      { requirement: "评测与灰度", weight: "strong", status: "partial", evidence: "" },
      { requirement: "多模态经验", weight: "nice", status: "gap", evidence: "" },
      { requirement: "出海经验", weight: "nice", status: "gap", evidence: "" },
    ];
    const base = m.scoreFit(lines).score;
    const again = m.scoreFit(lines).score;
    /* 一条加分项从 gap 翻成 strong：原始分只动不到两个百分点 */
    const niceFlip = m.scoreFit(lines.map((l, i) => (i === 5 ? { ...l, status: "strong" } : l))).score;
    /* 一条必须项从 strong 翻成 gap：那是真分歧 */
    const mustFlip = m.scoreFit(lines.map((l, i) => (i === 1 ? { ...l, status: "gap" } : l))).score;
    const empty = m.scoreFit([]);
    const gateFail = m.scoreFit(lines, [{ kind: "degree", need: "硕士", have: "本科", state: "fail" }]);
    return { base, again, niceFlip, mustFlip, empty, gateFail };
  });
  /* 这一条是整件事的地基：同一份逐条判断算两次必须一模一样。它一旦不成立，
     后面所有压抖动的措施都是白搭。 */
  ok(r.base === r.again, "同一份判断算两次，分毫不差", `${r.base} / ${r.again}`);
  /* 防的是「分档没起作用」：加分项翻一档就让他看到一个不一样的数，等于告诉他
     简历变了，而其实什么都没变。 */
  ok(Math.abs(r.niceFlip - r.base) <= 5, "一条加分项翻档，显示的数最多动一档", `${r.base} → ${r.niceFlip}`);
  /* 反过来防「分档压过头」：必须项缺一条是真分歧，压平了他就看不见风险。 */
  ok(r.mustFlip < r.base - 5, "一条必须项缺掉，分数必须真的掉下来", `${r.base} → ${r.mustFlip}`);
  ok(r.mustFlip <= 70, "必须项有缺口时按 70 封顶", String(r.mustFlip));
  ok(r.gateFail.score <= 45 && r.gateFail.basis.cap === "gate", "硬门槛没过时按 45 封顶，并说明是封顶来的", String(r.gateFail.score));
  /* 防的是「没有依据也编一个数」——超级简历给四条薪资差五倍的岗位一律 98%，
     就是这么来的。 */
  ok(r.empty.score === null, "一条要求都没有时不给数，返回 null");
  ok(r.base % 5 === 0, "算出来的数落在五分一档上", String(r.base));
}

/* ---------------------------------------------------------------------------
   三、端到端：同一对输入跑两次
--------------------------------------------------------------------------- */
console.log("\n三、同一份简历同一个岗位，跑两次");
{
  const r = await run(async ({ resume, jd }) => {
    const m = await import("/src/lib/resume-fit.ts");
    /* 复用路径：这条机会生成时已经逐条判过。不发请求，所以离线也能跑，
       而它恰恰是产品里最常走的一条 */
    const job = {
      company: "星澜科技",
      role: "AI 产品经理",
      location: "杭州",
      jd,
      requirements: [
        { requirement: "3 年以上产品经验", weight: "must", status: "strong", evidence: "青柠出行至今" },
        { requirement: "大模型相关产品经验", weight: "must", status: "strong", evidence: "客服 agent 化改造" },
        { requirement: "评测集与灰度放量", weight: "strong", status: "strong", evidence: "1,200 条评测集" },
        { requirement: "增长实验体系", weight: "strong", status: "partial", evidence: "鲸跃科技做过实验体系" },
        { requirement: "多模态产品经验", weight: "nice", status: "gap", evidence: "简历里没有" },
      ],
    };
    const a = await m.assessFit(job, resume);
    const b = await m.assessFit(job, resume);
    return {
      a: a.score,
      b: b.score,
      from: a.from,
      hits: a.hits.length,
      gaps: a.gaps.map((g) => `${g.weight}/${g.status}`),
      topGap: a.gaps[0]?.requirement ?? "",
      gates: a.gates.map((g) => `${g.kind}:${g.state}`),
      basis: a.basis,
    };
  }, { resume: RESUME, jd: JD });
  /* 任务书里点名的那一条：同一对输入两次跑分差不超过阈值。这里阈值是 0——
     复用路径上根本没有随机源，差一分都说明有人往里塞了不该有的东西。 */
  ok(r.a === r.b, "同一对输入跑两次，分数完全一致", `${r.a} / ${r.b}`);
  ok(r.from === "reuse", "已经逐条判过的机会不再花一次调用", r.from);
  /* 防「一个光秃秃的百分比」：有数字的地方必须同时拿得出对上的和缺的。 */
  ok(r.hits > 0 && r.gaps.length > 0, "给了数字，也给得出对上哪几条、缺哪几条", `对上 ${r.hits}｜缺口 ${r.gaps.length}`);
  ok(r.topGap.length > 0, "最大的缺口排在第一位，界面直接取得到", r.topGap);
  ok(r.basis.n === 5 && r.basis.nStrong === 3, "算式的分子分母摆得出来", JSON.stringify(r.basis));
  ok(r.gates.some((g) => g.startsWith("degree")), "学历这道硬门槛判出来了", r.gates.join(" "));
  /* 地点永远不判 fail：简历里没写这座城市不等于他不去，误判一次就把岗位划掉了 */
  ok(!r.gates.includes("location:fail"), "地点这一项不会判成对不上");
}

/* ---------------------------------------------------------------------------
   四、多路取中位（默认不开，但合并逻辑要对）
--------------------------------------------------------------------------- */
console.log("\n四、多路取中位的合并");
{
  const r = await run(async () => {
    const m = await import("/src/lib/resume-fit.ts");
    return {
      major: m.mergeVotes([["strong", "gap"], ["strong", "partial"], ["partial", "gap"]]),
      tie: m.mergeVotes([["strong"], ["gap"]]),
      one: m.mergeVotes([["partial", "strong", "gap"]]),
    };
  });
  ok(r.major.join(",") === "strong,gap", "三票取多数", r.major.join(","));
  /* 平票取保守的那一档：拿不准的时候把分打高，等于替他把风险藏起来 */
  ok(r.tie.join(",") === "gap", "平票时留在更保守的一档", r.tie.join(","));
  ok(r.one.join(",") === "partial,strong,gap", "只跑一遍时原样返回", r.one.join(","));
}

/* ---------------------------------------------------------------------------
   五、排序：一个字都不许改
--------------------------------------------------------------------------- */
console.log("\n五、重排之后事实一字未改");
{
  const r = await run(async ({ resume, jd }) => {
    const doc = (await import("/src/lib/resume-doc.ts")).parseResume(resume);
    const { entryKey } = await import("/src/lib/resume-doc.ts");
    const m = await import("/src/lib/resume-reorder.ts");
    const target = { role: "AI 产品经理", company: "星澜科技", jd };
    const plan = m.planReorder(doc, target);
    const next = m.applyReorder(doc, plan);
    const back = m.undoReorder(next, plan);

    /* 把每一条要点挂回它所属的经历，用条目指纹当键。只比「全篇文字的集合」不够：
       要点从 A 段搬到 B 段，集合还是一样的，而那已经是在改事实了。 */
    /* 按指纹排序再序列化。不排的话，条目顺序一变，对象的键顺序就跟着变，
       JSON.stringify 出来两串不一样的字——那验的是顺序，不是归属。 */
    const byEntry = (d) => {
      const rows = [];
      for (const s of d.sections) for (const e of s.entries) rows.push([entryKey(e), [...e.bullets].sort()]);
      rows.sort((a, b) => (a[0] < b[0] ? -1 : 1));
      return rows;
    };
    /* 顺序也要留痕：`sameFacts` 只管内容，这里另取一份「谁排在谁前面」用来
       验「确实动过」和「撤回之后一模一样」。 */
    const shape = (d) => d.sections.map((s) => ({ t: s.title, e: s.entries.map((x) => entryKey(x)), b: s.entries.map((x) => x.bullets) }));

    return {
      sameFacts: m.sameFacts(doc, next),
      beforeEntry: byEntry(doc),
      afterEntry: byEntry(next),
      beforeShape: JSON.stringify(shape(doc)),
      afterShape: JSON.stringify(shape(next)),
      backShape: JSON.stringify(shape(back)),
      changed: plan.changed,
      moved: plan.moved,
      hide: plan.hide,
      notes: plan.notes.map((n) => ({ head: n.head, from: n.from, to: n.to, hits: n.hits, hidden: n.hidden })),
      entryCount: doc.sections.reduce((n, s) => n + s.entries.length, 0),
      /* 计划里装不装得下文字：整个计划序列化之后，除了 notes（纯粹给界面看的）
         之外应该只有数字和条目指纹 */
      planKeys: Object.keys(plan),
      coreJson: JSON.stringify({ entries: plan.entries, bullets: plan.bullets, hide: plan.hide }),
    };
  }, { resume: RESUME_PLUS, jd: JD });

  /* 这一条是整件事的底线。它守的是「重排的时候顺手润色了一句」和「搬运下标写错，
     漏掉最后一条要点」——两种都不报错，两种都会被他直接导出去投。 */
  ok(r.sameFacts, "改前改后的全部文字逐字相同");
  ok(r.changed && r.moved > 0, "确实排了，不是原样返回", `挪了 ${r.moved} 段`);
  ok(r.beforeShape !== r.afterShape, "顺序真的变了");
  /* 防的是「要点跨经历搬家」：全篇文字集合不变，但某一条战功挂到了别人名下 */
  ok(
    JSON.stringify(r.beforeEntry) === JSON.stringify(r.afterEntry),
    "每一段经历下面还是原来那几条要点，没有跨段搬家"
  );
  /* 任务书里点名的那一条：撤回之后顺序完全还原 */
  ok(r.backShape === r.beforeShape, "撤回之后顺序与改前逐字相同");
  /* 计划里不许有能装替换文本的字段。这是「不许改事实」的结构性那一半：
     就算有人递进来一份恶意的计划，它能做的最坏的事也只是把顺序排乱。 */
  ok(
    !/[一-龥]{2,}/.test(r.coreJson.replace(/"[0-9a-z]{1,8}"/g, "")),
    "计划的核心部分只有下标和条目指纹，装不下一句中文"
  );
  ok(
    r.notes.some((n) => n.hits.length > 0),
    "挪动给得出理由（命中了哪几个词）",
    r.notes.find((n) => n.hits.length)?.hits.join("、") ?? ""
  );
  /* 打分按二字组算，但摆给人看的必须是词。防的是界面上写出「命中：产品、品经、经理」
     这种——「品经」不是一个词，他会以为这东西坏了。 */
  ok(
    r.notes.every((n) => !n.hits.some((a) => n.hits.some((b) => a !== b && b.includes(a)))),
    "理由里没有被别人包住的碎片（产品／品经／经理 这种）"
  );
  /* 拼词那一步有可能拼出双方都没说过的东西，那就成了「我们替他编了一条命中」。
     拼出来的每个词都要在简历原文里真的出现过（拉丁词打分时统一小写了，这里
     照小写比）。 */
  const low = RESUME_PLUS.toLowerCase();
  ok(
    r.notes.every((n) => n.hits.every((h) => low.includes(h.toLowerCase()))),
    "理由里每个词都在简历原文里真的出现过"
  );
  ok(r.hide.length <= Math.ceil(r.entryCount / 3), "建议收起的段数不超过三分之一", `${r.hide.length}/${r.entryCount}`);
}

/* ---------------------------------------------------------------------------
   五之二、同一档内仍然是时间倒序
--------------------------------------------------------------------------- */
console.log("\n五之二、相关度只决定分到哪一档，档内交给时间");
{
  const r = await run(async () => {
    const { parseResume } = await import("/src/lib/resume-doc.ts");
    const m = await import("/src/lib/resume-reorder.ts");
    /* 两段都跟目标岗位不沾边，而且故意按正序写（旧的在前）。相关度分不出高下时，
       排出来必须是时间倒序——中文简历就是这么读的。 */
    const doc = parseResume(
      [
        "林一帆",
        "",
        "工作经历",
        "",
        "白桦市集｜运营实习生｜2018.12 – 2019.05",
        "- 社区团购小程序的商家侧运营",
        "青柠出行｜AI 产品经理｜2024.03 – 至今",
        "- 客服系统的 agent 化改造，搭评测集、推灰度放量",
        "巷口｜产品助理｜2020.06 – 2021.06",
        "- 门店运营工具从 0 到 1",
      ].join("\n")
    );
    const plan = m.planReorder(doc, { role: "AI 产品经理", jd: "需要 agent 与评测集经验" });
    const next = m.applyReorder(doc, plan);
    const twice = m.planReorder(doc, { role: "AI 产品经理", jd: "需要 agent 与评测集经验" });
    return {
      heads: next.sections[0].entries.map((e) => e.head),
      stable: JSON.stringify(plan.entries) === JSON.stringify(twice.entries),
    };
  });
  /* 防的是「纯按分数排」：那样一段 2019 年的实习会因为多命中两个词跳到 2021 年的
     正职前面，读的人第一反应是这份简历有问题。 */
  ok(r.heads[0] === "青柠出行", "最相关的那一段提到最前", r.heads.join(" > "));
  ok(r.heads[1] === "巷口" && r.heads[2] === "白桦市集", "剩下的按时间倒序，不按命中数", r.heads.join(" > "));
  /* 同一份输入排两次必须给出同一个计划：排序里但凡有一处依赖遍历顺序或者
     Set 的枚举顺序，他每打开一次面板就会看到一份不一样的建议。 */
  ok(r.stable, "同一份输入排两次，计划一模一样");
}

/* ---------------------------------------------------------------------------
   六、坏计划要挡住
--------------------------------------------------------------------------- */
console.log("\n六、配不上的计划一律退回原稿");
{
  const r = await run(async ({ resume, jd }) => {
    const { parseResume } = await import("/src/lib/resume-doc.ts");
    const m = await import("/src/lib/resume-reorder.ts");
    const doc = parseResume(resume);
    const good = m.planReorder(doc, { role: "AI 产品经理", jd });
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

    /* 一、下标重复：会把一条要点复制一份、把另一条丢掉——那是在改事实 */
    const dup = JSON.parse(JSON.stringify(good));
    const si = dup.bullets.findIndex((sec) => sec.some((row) => row.length >= 2));
    const ei = si >= 0 ? dup.bullets[si].findIndex((row) => row.length >= 2) : -1;
    if (ei >= 0) dup.bullets[si][ei] = dup.bullets[si][ei].map(() => 0);

    /* 二、长度对不上：他在生成计划之后又编辑过简历 */
    const short = JSON.parse(JSON.stringify(good));
    short.entries[0] = short.entries[0].slice(1);

    /* 三、越界下标 */
    const oob = JSON.parse(JSON.stringify(good));
    oob.entries[0] = oob.entries[0].map((v, i) => (i === 0 ? 999 : v));

    return {
      dupBlocked: same(m.applyReorder(doc, dup), doc),
      shortBlocked: same(m.applyReorder(doc, short), doc),
      oobBlocked: same(m.applyReorder(doc, oob), doc),
      hadDup: ei >= 0,
    };
  }, { resume: RESUME_PLUS, jd: JD });
  ok(r.hadDup, "造得出一份「下标重复」的坏计划（否则下一条等于没验）");
  /* 三条防的是同一件事：宁可什么都不做，也不能悄悄把他的简历改坏。排序是锦上添花的
     动作，为它把内容弄丢，代价完全不成比例。 */
  ok(r.dupBlocked, "下标重复的计划被挡住，原稿退回");
  ok(r.shortBlocked, "长度对不上的计划被挡住，原稿退回");
  ok(r.oobBlocked, "越界下标的计划被挡住，原稿退回");
}

/* ---------------------------------------------------------------------------
   七、真调一次模型（可选）
--------------------------------------------------------------------------- */
if (LIVE) {
  console.log("\n七、真判一次（--live）");
  const r = await run(async ({ resume, jd }) => {
    const m = await import("/src/lib/resume-fit.ts");
    const job = { company: "星澜科技", role: "AI 产品经理", location: "杭州", jd };
    try {
      const a = await m.assessFit(job, resume);
      /* 第二次走缓存，正是「同一对输入不会给出两个数」那条保证本身 */
      const b = await m.assessFit(job, resume);
      return { a: a.score, b: b.score, n: a.lines.length, from: a.from, top: a.gaps[0]?.requirement ?? "" };
    } catch (e) {
      return { error: String(e?.message || e) };
    }
  }, { resume: RESUME, jd: JD });
  if (r.error) {
    console.log(`  · 没调成（${r.error}）——没配模型时这一节跳过，不算失败`);
  } else {
    ok(r.a === r.b, "真调之后再问一次，返回同一个数", `${r.a} / ${r.b}`);
    ok(typeof r.a === "number" && r.a >= 0 && r.a <= 100, "分数在 0–100 之间", String(r.a));
    console.log(`  · ${r.n} 条要求，最大缺口：${r.top}`);
  }
}

await page.close();
console.log(fails.length ? `\n匹配度与排序验收不通过，${fails.length} 条：\n  - ${fails.join("\n  - ")}` : "\n匹配度与排序验收通过。");
process.exit(fails.length ? 1 : 0);
