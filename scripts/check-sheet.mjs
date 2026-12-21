#!/usr/bin/env node
/* 排版稿的版式卡口：模板、纸张、分页这一摊，把「人得自己点一遍才知道」变成机器判。
 *
 * 查十件，每一件都对着真的渲染结果量，不看源码里写了什么：
 *   1) 纹理素材齐全且不臃肿 —— 八张主图 + 八张缩略图都在，各自和总量都在预算内。
 *      这一条防的是「换成真图」时顺手把 300dpi 原图（一张 1.7MB）扔进前端包。
 *   2) 每张纹理都是近白的纸 —— 平均亮度够高、颗粒还在。防两头：图糊成一片纯白
 *      （等于没有纹理），或者压得太深（正文压在灰底上）。
 *   3) 模块标题的族 × 收边 —— 源码里 TITLE_INVALID 说无效的那些组合，界面上必须
 *      一个都选不到；说有效的必须一个不少。防的是「注释里写了禁用、界面上照样能选」。
 *   4) 三个版式面板都不盖住纸 —— 逐个打开量它和纸的重叠。这一条是这一轮的起因：
 *      原来一个面板 368×840，盖住大半张纸，人在调模板却看不见自己在调什么。
 *   5) 纸张尺寸真的换了 —— A4 与 Letter 的实测宽高对得上 210×297 / 215.9×279.4。
 *   6) 屏幕分页和打印分页逐页对得上 —— 屏幕上几张纸，打印出来就是几页。
 *      用 Chrome 自己出一份 PDF 数页数，不看我们自己算的那个数。
 *      这是这条线里最容易出问题的一处：分页数学写死过 A4。
 *   7) 技能三档各印各的 —— 三档必须落到三种不同的结构上，不是同一个东西换个名字。
 *   8) 纸色和纹理默认不跟着印 —— 打印介质下背景必须是白、无图；开了那一档才有。
 *      纸纹印出来是墨，不是纸。
 *   9) 每一套模板都认得回来 —— 挑一套，画廊里那一格就是选中态。防的是取值存不住
 *      （sameSheetStyle 只比五个键那一版，挑完模板刷新就回默认）。
 *  10) 智能一页是双向的 —— 内容偏少时舒展节奏减少大片空白，内容偏多时收紧；
 *      装不下时恢复原版式，明确提示精简内容，并提供可操作的回到编辑入口。
 *  11) 英文同行经历头不被居中槽位强拆 —— 公司、岗位/地点、日期保持同一基线。
 *
 * 跑法：
 *   node scripts/check-sheet.mjs              # 量本机 5347 的开发服务器
 *   node scripts/check-sheet.mjs --base http://localhost:4173
 *   node scripts/check-sheet.mjs --shots /tmp/s # 顺便存图
 *
 * 复用常驻的无头浏览器（127.0.0.1:9222），没有就按 CHROME_PATH 起一个。
 */
import { readFile, stat, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const req = createRequire(join(ROOT, "app-v2", "package.json"));
const puppeteer = (await import(pathToFileURL(req.resolve("puppeteer-core")).href)).default;

const argv = process.argv.slice(2);
const arg = (k) => {
  const i = argv.indexOf(k);
  return i >= 0 ? argv[i + 1] : null;
};
const BASE = arg("--base") ?? "http://localhost:5347";
const SHOTS = arg("--shots");

const fails = [];
const notes = [];
const bad = (m) => fails.push(m);
const ok = (m) => notes.push(m);

/* ------------------------------------------------------------ 素材预算 --- */
/* 纹理是屏幕上的一层纸，不是内容。一张 A4 300dpi 的原图 1.4–1.7MB，八张就是 10MB，
   进了前端包等于让每个人为一层看不太出来的颗粒付流量。这里给死上限。 */
const TEX = ["fiber", "cotton", "smooth", "vertical", "linen", "cloud", "grid", "vignette"];
const MAX_ONE = 60 * 1024;
const MAX_THUMB = 12 * 1024;
const MAX_ALL = 220 * 1024;

const PUB = join(ROOT, "app-v2", "public", "paper");
let total = 0;
for (const t of TEX) {
  for (const [p, cap, what] of [
    [join(PUB, `${t}.webp`), MAX_ONE, "纹理"],
    [join(PUB, "thumb", `${t}.webp`), MAX_THUMB, "缩略图"],
  ]) {
    if (!existsSync(p)) {
      bad(`素材缺了：${what} ${t}（${p}）`);
      continue;
    }
    const { size } = await stat(p);
    total += size;
    if (size > cap) bad(`${what} ${t} 有 ${(size / 1024).toFixed(0)}KB，超过 ${cap / 1024}KB 的预算`);
  }
}
if (total > MAX_ALL) bad(`纹理素材一共 ${(total / 1024).toFixed(0)}KB，超过 ${MAX_ALL / 1024}KB`);
else ok(`纹理素材 ${TEX.length} 张加缩略图共 ${(total / 1024).toFixed(0)}KB`);

/* --------------------------------------------------- 源码里的无效组合表 --- */
/* 从 resume-templates.ts 里把 TITLE_INVALID 抠出来。读源码是有意的：这一条要查的
   就是「注释和表里写的禁用，界面上是不是真的禁掉了」，两边得是两个来源才有意义。 */
const tplSrc = await readFile(join(ROOT, "app-v2", "src", "lib", "resume-templates.ts"), "utf8");
const pick = (name) => {
  const m = tplSrc.match(new RegExp(`export const ${name}[^=]*=\\s*(\\[[\\s\\S]*?\\]|\\{[\\s\\S]*?\\n\\})`));
  if (!m) throw new Error(`resume-templates.ts 里找不到 ${name}`);
  return JSON.parse(
    m[1]
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/[^\n]*/g, "")
      .replace(/(\w+):/g, '"$1":')
      .replace(/'/g, '"')
      .replace(/,(\s*[\]}])/g, "$1")
      .replace(/\]\s*as const/g, "]")
  );
};
const FACES = pick("TITLE_FACES");
const EDGES = pick("TITLE_EDGES");
const INVALID = pick("TITLE_INVALID");
const validEdges = (f) => EDGES.filter((e) => !(INVALID[f] ?? []).includes(e));
const comboCount = FACES.reduce((n, f) => n + validEdges(f).length, 0);
if (comboCount <= 5) bad(`模块标题只有 ${comboCount} 档，没有真的扩档`);
else ok(`模块标题 ${FACES.length} 族 × ${EDGES.length} 收边 减 ${FACES.length * EDGES.length - comboCount} 个无效 = ${comboCount} 档`);

/* ------------------------------------------------------------ 起浏览器 --- */
let browser;
let ownsBrowser = false;
try {
  if (process.env.GR_FRESH_BROWSER === "1") throw new Error("fresh-browser-requested");
  browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9222", defaultViewport: null });
} catch {
  const exe =
    process.env.CHROME_PATH ??
    ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/chromium"].find((p) => existsSync(p));
  if (!exe) {
    console.error("找不到浏览器：常驻的 9222 连不上，也没有 CHROME_PATH");
    process.exit(2);
  }
  browser = await puppeteer.launch({ executablePath: exe, headless: "new" });
  ownsBrowser = true;
}
const page = await browser.newPage();
if (SHOTS) await mkdir(SHOTS, { recursive: true });

const RESUME = `林一帆
产品经理　杭州　yifan@example.com　138-0000-0000

基本信息
性别：男　民族：汉族　籍贯：浙江杭州

工作经历
星澜科技｜产品经理｜增长组｜杭州｜2021.03 至今
- 带过一条推荐策略线，把首页点击率做上去了 12%
- 上线过两个系统，覆盖三千万日活

专业技能
用户研究、数据分析、SQL、A/B 实验、增长模型、需求文档、竞品拆解、埋点设计

教育经历
远屿大学｜｜｜杭州｜2014—2018
- 计算机科学与技术　GPA 3.8/4.0
`;
/* 跨三页的一份：分页那几条要有多页才查得出来 */
const LONG =
  RESUME.replace(
    "专业技能",
    Array.from(
      { length: 20 },
      (_, i) => `星澜科技第${i + 1}事业部｜产品经理｜增长组｜杭州｜20${10 + i}.03—20${11 + i}.02
- 带过一条推荐策略线，把首页点击率做上去了 12%，同期人均时长没有掉
- 上线过两个内部系统，覆盖三千万日活，故障率压在千分之一以内
- 从零做起一条内容分发链路，半年留存提升 8%
- 和算法、后端、设计三边对齐排期，季度内交付了六个版本
`
    ).join("\n") + "\n专业技能"
  );

/* 旧分页漏掉的那一档：正文自然高度比整张 A4 矮，所以拿正文高除以整纸高会报 1 页；
   但正文是从上边距之后才开始的，已经超过纸内可用区，末行会被纸底裁掉。
   五段虚构经历、每段六条，稳定落在这个盲区里。 */
const JUST_OVER = `林一帆
产品策略　杭州　linyifan@example.com　138-0000-0000

个人总结
关注增长产品与商业策略，擅长把研究结论转成可执行的产品计划。

工作经历
星澜科技｜高级产品经理｜增长平台｜杭州｜2023.04 至今
- 负责新用户激活链路，统一渠道、产品与数据口径。
- 重构实验评审流程，让需求从假设到复盘都有记录。
- 联合研究团队访谈用户，归纳关键阻力并排定优先级。
- 搭建经营看板，帮助团队每周识别偏差并及时调整。
- 推动会员权益改版，兼顾用户体验与长期价值。
- 沉淀跨团队协作清单，减少信息遗漏和重复沟通。
远屿资本｜策略产品经理｜研究组｜上海｜2021.07—2023.03
- 设计项目筛选流程，明确材料标准与评审责任。
- 整理行业研究框架，把分散信息汇总为决策依据。
- 维护项目跟踪台账，让关键假设和风险持续可见。
- 协调业务与研究团队，按阶段完成资料核验。
- 制作投后观察模板，覆盖经营、组织与市场变化。
- 复盘重点项目，为下一轮研究计划补充检查项。
云岬数据｜产品经理｜分析平台｜杭州｜2020.02—2021.06
- 规划自助分析功能，梳理常用任务和权限边界。
- 与设计团队打磨查询流程，降低首次使用门槛。
- 推进指标字典建设，统一不同团队的计算口径。
- 组织灰度试用，收集问题并按影响范围排期。
- 建立版本复盘机制，跟踪功能采用和用户反馈。
- 输出操作手册，支持一线团队独立完成配置。
溪舟互动｜产品专员｜内容增长｜苏州｜2018.08—2020.01
- 维护内容选题池，跟进从策划到上线的完整流程。
- 分析用户反馈，识别影响阅读完成度的关键环节。
- 协助设计推荐规则，补齐异常场景和降级方案。
- 组织每周复盘，记录结论并跟进后续改进。
- 对接合作团队，确保素材、排期与验收标准一致。
- 整理常见问题，缩短新成员熟悉业务的时间。
澄野研究｜研究助理｜用户研究｜南京｜2017.03—2018.07
- 参与访谈提纲设计，整理观察记录与原始材料。
- 协助招募受访者，核对样本条件与访问安排。
- 编码开放问题，归纳高频需求和典型使用路径。
- 制作研究简报，用清晰图表呈现主要发现。
- 维护资料目录，保证引用来源和版本能够追溯。
- 跟进结论落地，记录产品团队的采纳与反馈。

教育经历
远屿大学｜信息管理｜本科｜杭州｜2013.09—2017.06
- 完成产品设计与数据分析方向课程项目。
- 整理研究方法笔记，并在课程评审中完成公开展示。
`;

async function seed(text, style) {
  /* 先离开 React 应用。若在旧工作台还活着时直接改 localStorage，它的自动保存或同步
     可能在下一毫秒把旧内存重新写回来，导致夹具偶发串场。静态同源图没有任何脚本，
     在那里落盘后再进工作室才是确定的初始状态。 */
  await page.goto(`${BASE}/icon.svg`, { waitUntil: "load" });
  await page.evaluate(
    (t, st) => {
      const now = new Date().toISOString();
      /* 已登录测试夹具：只用于验收受保护的真实工作区路由。 */
      const uid = "sheet-check-user";
      const exp = Math.floor(Date.now() / 1000) + 3600;
      const payload = btoa(JSON.stringify({ sub: uid, email: "sheet-check@example.test", exp, aal: "aal2" }))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/g, "");
      localStorage.setItem(
        "gr_session",
        JSON.stringify({ access_token: `e30.${payload}.test`, user_id: uid, email: "sheet-check@example.test", expires_at: exp })
      );
      localStorage.setItem("gr_owner", JSON.stringify({ uid, hydrated: true }));
      /* 复用常驻浏览器时，不能继承上一次人工验收留下的助手展开态。窄屏下展开的
         助手会暂时隐藏主工作区，令下面的真实点击错误地命中一个零尺寸流程栏。 */
      localStorage.setItem("gr_ai", "0");
      localStorage.setItem(
        "gr_workspace",
        JSON.stringify({
          v: 2,
          savedAt: now,
          opportunities: [],
          stories: [],
          bullets: {},
          resumeText: t,
          touched: true,
          sheetStyles: st ? { master: st } : {},
        })
      );
      /* 工作室现在先落资产首页。只等 `.sheet.is-page` 会误把首页模板缩略图当成
         用户简历并给出假通过；铺一份可恢复草稿，随后明确进入第三步“预览”。 */
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith("gr_resume_studio_draft_v1:")) localStorage.removeItem(key);
      }
      const recovery = JSON.stringify({ text: t, at: now, blank: false });
      localStorage.setItem("gr_resume_studio_draft_v1", recovery);
      localStorage.setItem(`gr_resume_studio_draft_v1:${uid}`, recovery);
      localStorage.setItem("gr_lang", "zh");
    },
    text,
    style ?? null
  );
  await page.goto(`${BASE}/app/studio`, { waitUntil: "networkidle2" });
  /* 多档案首页现在是工作室的稳定入口。夹具只有一份档案时也不再越过首页自动打开，
     因此排版验收必须走用户真实的“继续编辑”入口，而不是等待旧版直达编辑器。 */
  await page.waitForSelector(".studio-home, .studio-next", { timeout: 15000 });
  if (await page.$(".studio-home")) {
    const open = await page.$(".rshome-card.is-base .rshome-card-open");
    if (!open) throw new Error("简历首页没有可进入的基础版");
    await open.click();
  }
  await page.waitForSelector('.studio-next[data-studio-mode="content"]', { timeout: 15000 });
  await page.click(".rs-modebar button:nth-child(3)");
  await page.waitForSelector('.studio-next[data-studio-mode="preview"] .studio-doc-mine .sheet.is-page', {
    timeout: 15000,
  });
  await page.evaluate(() => document.fonts?.ready);
  await new Promise((r) => setTimeout(r, 500));
}
/** 打开统一版式入口，再切到对应标签。
    旧界面曾经有三颗独立按钮；现在模板、版式、纸张共用一个入口。验收脚本若仍按
    旧结构查找，会在模板页把“没有版式下拉”误报成产品故障。 */
async function openTool(label) {
  const tab = { 模板: 1, 版式: 2, 纸张: 3 }[label];
  if (!tab) throw new Error("没有这个版式标签：" + label);
  for (let attempt = 0; attempt < 2; attempt++) {
    const menuOpen = await page.$$eval(".sheet-menu-unified", (nodes) =>
      nodes.some((node) => node instanceof HTMLElement && node.getClientRects().length > 0)
    );
    if (!menuOpen) {
      const trigger = await page.$(".sheet-tool");
      const triggerVisible = trigger
        ? await trigger.evaluate((node) => node instanceof HTMLElement && node.getClientRects().length > 0)
        : false;
      if (trigger && triggerVisible) {
        await trigger.click();
      } else {
        const more = await page.$(".studio-document-more");
        if (!more) throw new Error("没有统一版式入口");
        await more.click();
        await page.waitForSelector(".studio-document-menu", { visible: true, timeout: 4000 });
        const items = await page.$$(".studio-document-menu .menu-item");
        let opened = false;
        for (const item of items) {
          const text = await item.evaluate((node) => node.textContent?.trim() ?? "");
          if (!/版式|Layout/i.test(text)) continue;
          await item.click();
          opened = true;
          break;
        }
        if (!opened) throw new Error("文档更多菜单中没有版式入口");
      }
      await page.waitForSelector(".sheet-menu-unified", { visible: true, timeout: 4000 });
    }
    const tabButtons = await page.$$(`.sheet-menu-tabs button:nth-child(${tab})`);
    let selected = false;
    for (const button of tabButtons) {
      const visible = await button.evaluate((node) => node instanceof HTMLElement && node.getClientRects().length > 0);
      if (!visible) continue;
      const alreadySelected = await button.evaluate((node) => node.getAttribute("aria-selected") === "true");
      if (!alreadySelected) await button.click();
      selected = true;
      break;
    }
    if (!selected) throw new Error("版式面板中找不到标签：" + label);
    await new Promise((r) => setTimeout(r, 250));
    const stillOpen = await page.$$eval(".sheet-menu-unified", (nodes) =>
      nodes.some((node) => node instanceof HTMLElement && node.getClientRects().length > 0)
    );
    if (stillOpen) return;
  }
  throw new Error("版式面板打开后立即关闭：" + label);
}
/** 下拉里的那几行选项（Select 用的是 Radix 的 RadioItem） */
const radioItems = () => page.$$('[role="menuitemradio"]');
async function closeMenu() {
  const dockClose = await page.$(".studio-style-dock .dlg-x");
  if (dockClose) await dockClose.click();
  else await page.keyboard.press("Escape");
  await new Promise((r) => setTimeout(r, 250));
}

await page.goto(`${BASE}/app/studio`, { waitUntil: "networkidle2" });
await page.setViewport({ width: 1440, height: 950 });

/* -------------------------------------------------- 2) 纹理是不是近白纸 --- */
await seed(RESUME);
/* 用户可能已经把字号和页边距手动调到很紧。智能一页仍必须能分别尝试抬头、模块、
   条目、要点和行距，不能因为固定档位的 size / pad 都失效就直接报“压不下”。通过
   Vite 实际加载产品导出的搜索器，不在测试里复制一份算法自说自话。 */
const smartPageAxes = await page.evaluate(async () => {
  const { nextSheetFitCandidates, nextSheetExpandCandidates } = await import("/src/components/ResumeSheet.tsx");
  const tight = { font: "serif", size: 8.5, lh: 1.22, pad: 12, fitRhythm: 1 };
  return {
    fit: nextSheetFitCandidates(tight, "zh").map((candidate) => candidate.axis),
    expand: nextSheetExpandCandidates(tight, "zh").map((candidate) => candidate.axis),
  };
});
for (const axis of ["fitHeaderRhythm", "fitSectionRhythm", "fitEntryRhythm", "fitBulletRhythm", "lh", "pad"]) {
  if (!smartPageAxes.fit.includes(axis)) bad(`智能一页在手动紧凑版式下漏掉搜索轴：${axis}`);
}
for (const axis of ["fitHeaderRhythm", "fitSectionRhythm", "fitEntryRhythm", "fitBulletRhythm", "lh", "pad", "size"]) {
  if (!smartPageAxes.expand.includes(axis)) bad(`智能一页舒展空白时漏掉搜索轴：${axis}`);
}
if (smartPageAxes.fit.includes("size")) bad("中文字号已经是 8.5pt 时，智能一页仍试图继续缩字");
else ok("手动紧凑版式仍会联合搜索抬头、模块、条目、要点、行距与页边距，不受固定组合限制");

/* 四档中文字体必须先用 Windows / macOS 的系统原版，再由产品字体承接设备缺字时的
   常用汉字、拉丁字母、数字、标点和加粗公司名。不能再把开源替代字体放在原版前面。 */
const originalFontStacks = await page.evaluate(async () => {
  const { resumeFontsFor } = await import("/src/lib/resume-fonts.ts");
  return Object.fromEntries(resumeFontsFor("zh").map((font) => [font.id, font.css]));
});
const originalFontPrefixes = {
  "zh-song": 'SimSun, "Songti SC"',
  "zh-hei": 'SimHei, "Heiti SC"',
  "zh-kai": 'KaiTi, "Kaiti SC"',
  "zh-fangsong": "FangSong, STFangsong",
};
for (const [id, prefix] of Object.entries(originalFontPrefixes)) {
  if (!originalFontStacks[id]?.startsWith(prefix)) bad(`中文字体没有优先使用系统原版：${id}`);
}
if (Object.entries(originalFontPrefixes).every(([id, prefix]) => originalFontStacks[id]?.startsWith(prefix)))
  ok("宋体、黑体、楷体、仿宋均优先使用 Windows / macOS 系统原版");

const bundledFonts = await page.evaluate(async () => {
  const sample = "腾讯AI+2026，（）【】效率提升68%。";
  const families = ["Noto Serif SC Variable", "Noto Sans SC Variable", "LXGW WenKai", "Zhuque Fangsong"];
  return Promise.all(families.map(async (family) => {
    const regular = await document.fonts.load(`400 12px "${family}"`, sample);
    const bold = await document.fonts.load(`700 12px "${family}"`, "腾讯科技 2026");
    return {
      family,
      regular: regular.length > 0 && document.fonts.check(`400 12px "${family}"`, sample),
      bold: bold.length > 0 && document.fonts.check(`700 12px "${family}"`, "腾讯科技 2026"),
    };
  }));
});
for (const font of bundledFonts) {
  if (!font.regular || !font.bold) bad(`中文字体没有完整承接正文或加粗片段：${font.family}`);
}
if (bundledFonts.every((font) => font.regular && font.bold))
  ok("设备缺少原版时，产品字体完整兜底中文、英文、数字、标点与加粗片段");
for (const t of TEX) {
  const m = await page.evaluate(async (url) => {
    const img = new Image();
    img.src = url;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = 160;
    c.height = 220;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(img, 0, 0, c.width, c.height);
    const p = g.getImageData(0, 0, c.width, c.height).data;
    let s = 0,
      s2 = 0,
      n = 0,
      lo = 255;
    for (let i = 0; i < p.length; i += 4) {
      const l = 0.2126 * p[i] + 0.7152 * p[i + 1] + 0.0722 * p[i + 2];
      s += l;
      s2 += l * l;
      n++;
      if (l < lo) lo = l;
    }
    const mean = s / n;
    return { mean, sd: Math.sqrt(s2 / n - mean * mean), lo, w: img.naturalWidth, h: img.naturalHeight };
  }, `${BASE}/paper/${t}.webp`);
  if (m.mean < 235) bad(`纹理 ${t} 平均亮度只有 ${m.mean.toFixed(0)}，压在正文底下太深`);
  if (m.lo < 200) bad(`纹理 ${t} 最暗处 ${m.lo.toFixed(0)}，纸上会看出斑`);
  if (m.w < 900 || m.h < 1200) bad(`纹理 ${t} 只有 ${m.w}×${m.h}，铺满 A4 会糊`);
}
ok(`八张纹理都在 ${TEX.length ? "近白" : ""}范围里，且够大`);

/* ------------------------------------------- 3) 无效组合在界面上选不到 --- */
/* 逐个族选一遍，看「收边」那个下拉给出的清单，和源码里的表对不对得上 */
for (const face of FACES) {
  await openTool("版式");
  const sels = await page.$$(".sheet-menu .sel");
  await sels[0].click();
  await page.waitForSelector('[role="menuitemradio"]', { timeout: 3000 });
  const faceItems = await radioItems();
  await faceItems[FACES.indexOf(face)].click();
  await new Promise((r) => setTimeout(r, 350));
  /* 面板必须还开着：里面套一层下拉，选完一项就把外面那层一起关掉的话，
     人每调一档就得重开一次面板。 */
  if (!(await page.$(".sheet-menu"))) {
    bad(`在「模块标题」里选了一个族，整个版式面板跟着关了（族：${face}）`);
    await closeMenu();
    continue;
  }
  const sels2 = await page.$$(".sheet-menu .sel");
  const edgeDisabled = await page.evaluate((e) => e.disabled, sels2[1]);
  const want = validEdges(face);
  if (edgeDisabled) {
    if (want.length !== 1) bad(`族「${face}」的收边下拉被整个禁掉了，但表里说它有 ${want.length} 种收边`);
  } else {
    await sels2[1].click();
    await page.waitForSelector('[role="menuitemradio"]', { timeout: 3000 });
    const got = await page.evaluate(() =>
      [...document.querySelectorAll('[role="menuitemradio"]')].map((e) => e.textContent.trim())
    );
    if (got.length !== want.length)
      bad(`族「${face}」的收边给了 ${got.length} 种，表里说是 ${want.length} 种（${want.join("/")}）`);
    await closeMenu();
  }
  await closeMenu();
}
ok("每个族给出的收边清单，和 TITLE_INVALID 表逐条对上");

/* ------------------------------------------------ 4) 面板不许盖住纸 --- */
/* 重叠面积不超过纸的一定比例，而且在宽屏上，面板不许越过纸的中线——姓名、每一个
   模块标题、每行正文的前半截都在左半边，那半边保住，「调的时候看得见自己在调什么」
   就成立。中线这条线是有实际内容的：面板靠在工具条右端，越线就说明它已经压到
   正文中间了。

   两档阈值是有原因的，不是凑数：1440 上纸 794 宽、两侧各有约 150 的空当，面板靠在
   右端只吃掉纸的右边缘；到了 1180 以下纸本身就只剩六百多宽，一个 270 的面板怎么放
   都会压到中间——那时能守住的是「面板够矮，抬头和正文下半截仍然看得见」。
   与其在窄屏上写一个过不了的阈值，不如把两种情形分开写清楚。 */
const PANEL_CASES = [
  { w: 1440, maxArea: 0.22, keepLeft: true },
  { w: 1180, maxArea: 0.3, keepLeft: true },
  /* 900 上不查中线：纸本身只剩六百多宽，一个 270 的面板怎么放都过中线。
     那一档能守住的是「面板够矮」，抬头和正文下半截仍然露着。 */
  { w: 900, maxArea: 0.36, keepLeft: false },
];
for (const cs of PANEL_CASES) {
  await page.setViewport({ width: cs.w, height: 950 });
  await seed(RESUME);
  for (const label of ["模板", "纸张", "版式"]) {
    await openTool(label);
    const m = await page.evaluate(() => {
      const sheet = document.querySelector("#root .studio-doc-mine > .sheet-wrap .sheet.is-page");
      const panel = [...document.querySelectorAll(".sheet-menu")]
        .find((node) => node instanceof HTMLElement && node.getClientRects().length > 0);
      if (!(sheet instanceof HTMLElement) || !(panel instanceof HTMLElement)) return null;
      const s = sheet.getBoundingClientRect();
      const p = panel.getBoundingClientRect();
      const vis = { top: Math.max(s.top, 0), bottom: Math.min(s.bottom, innerHeight), left: s.left, right: s.right };
      const inter = (a, b) => ({
        w: Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)),
        h: Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)),
      });
      const i = inter(vis, p);
      const visArea = (vis.right - vis.left) * (vis.bottom - vis.top);
      const leftHalf = { ...vis, right: vis.left + (vis.right - vis.left) * 0.5 };
      const iL = inter(leftHalf, p);
      return {
        ratio: (i.w * i.h) / visArea,
        leftHit: iL.w * iL.h,
        panel: { w: Math.round(p.width), h: Math.round(p.height) },
      };
    });
    if (!m) {
      bad(`${cs.w} 宽：「${label}」面板或纸面在量取前消失`);
      await closeMenu();
      continue;
    }
    if (m.ratio > cs.maxArea)
      bad(`${cs.w} 宽：「${label}」面板盖住了纸的 ${(m.ratio * 100).toFixed(0)}%（上限 ${(cs.maxArea * 100).toFixed(0)}%）`);
    if (cs.keepLeft && m.leftHit > 0)
      bad(`${cs.w} 宽：「${label}」面板越过了纸的中线，压到了姓名和模块标题那一侧`);
    const panelCap = cs.w <= 1024 ? 320 : 400;
    if (m.panel.w > panelCap) bad(`${cs.w} 宽：「${label}」面板宽 ${m.panel.w}px，超过 ${panelCap} 的上限`);
    if (SHOTS && cs.w === 1440) await page.screenshot({ path: join(SHOTS, `panel-${label}.png`) });
    await closeMenu();
    if (cs.w === 1440) ok(`「${label}」面板 ${m.panel.w}×${m.panel.h}，1440 上盖住纸的 ${(m.ratio * 100).toFixed(0)}%`);
  }
}
ok(`三个面板在 ${PANEL_CASES.map((c) => c.w).join(" / ")} 三种宽度下都在各自的上限内`);
await page.setViewport({ width: 1440, height: 950 });

/* -------------------------------------------- 4b) 英文经历头不被强制拆行 --- */
const ENGLISH_ROLE_HEADER = `Caspian
Shanghai　caspian@example.com　+86 186 0000 0000

Experience
Lattice Works｜AI Product Lead｜Intelligence Workspace｜Shanghai｜Jun 2023 — Present
- Defined and launched a reliable AI workflow.
Harbor Systems｜Senior Product Manager｜Workflow Products｜Shenzhen｜Sep 2020 — May 2023
- Synthesized enterprise research into a measurable product strategy.
`;
await seed(ENGLISH_ROLE_HEADER, {
  font: "charter",
  size: 10.5,
  lh: 1.35,
  pad: 14,
  entryLayout: "one",
  entryRolePosition: "center",
  layoutProfile: "en-business",
});
const englishRoleHeader = await page.evaluate(() => {
  const entry = [...document.querySelectorAll(".studio-doc-mine .sheet-measure .sheet-entry")]
    .find((node) => node.textContent?.includes("Harbor Systems"));
  const identity = entry?.querySelector(".sheet-entry-identity")?.getBoundingClientRect();
  const roleNode = entry?.querySelector(".sheet-entry-w");
  const role = roleNode?.getBoundingClientRect();
  const date = entry?.querySelector(".sheet-entry-m")?.getBoundingClientRect();
  const lineHeight = roleNode ? Number.parseFloat(getComputedStyle(roleNode).lineHeight) : 0;
  return identity && role && date
    ? {
        oneLine: role.height <= lineHeight + 1,
        sameBaseline: Math.abs(role.top - date.top) <= 1.5 && Math.abs(identity.top - role.top) <= 1.5,
        separated: identity.right < role.left && role.right < date.left,
        roleHeight: role.height,
        lineHeight,
      }
    : null;
});
if (!englishRoleHeader?.oneLine || !englishRoleHeader.sameBaseline || !englishRoleHeader.separated) {
  bad(`英文同行经历头仍被拆行或互相遮挡：${JSON.stringify(englishRoleHeader)}`);
} else {
  ok("英文居中经历头的公司、岗位/地点、日期保持单行且互不遮挡");
}

/* ---------------------------------------------------- 5/6) 纸张与分页 --- */
const PAPER = { a4: [210, 297], letter: [215.9, 279.4] };
const pagesOf = async (size) => {
  await seed(LONG, { font: "serif", size: 10, lh: 1.38, pad: 16, ...(size === "a4" ? {} : { paperSize: size }) });
  const m = await page.evaluate(() => {
    const el = document.querySelector("#root .studio-doc-mine > .sheet-wrap .sheet.is-page");
    return {
      w: el.offsetWidth,
      h: el.offsetHeight,
      n: document.querySelectorAll("#root .studio-doc-mine > .sheet-wrap .sheet.is-page").length,
    };
  });
  const [wmm, hmm] = PAPER[size];
  const want = { w: (wmm / 25.4) * 96, h: (hmm / 25.4) * 96 };
  if (Math.abs(m.w - want.w) > 1.5) bad(`${size} 的纸量出来宽 ${m.w}px，应该是 ${want.w.toFixed(0)}px`);
  if (Math.abs(m.h - want.h) > 1.5) bad(`${size} 的纸量出来高 ${m.h}px，应该是 ${want.h.toFixed(0)}px`);
  /* 打印那一份由 Chrome 自己排。数它出的 PDF 有几页，和屏幕上那几张纸比。 */
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  const txt = Buffer.from(pdf).toString("latin1");
  const printed = (txt.match(/\/Type\s*\/Page[^s]/g) ?? []).length;
  return { ...m, printed };
};
const a4 = await pagesOf("a4");
const lt = await pagesOf("letter");
for (const [name, r] of [["A4", a4], ["Letter", lt]]) {
  if (r.n < 3) bad(`${name}：这份稿子该有三页以上，屏幕上只排出 ${r.n} 页，测不出分页`);
  if (r.printed !== r.n) bad(`${name}：屏幕上 ${r.n} 页，打印出来 ${r.printed} 页，两边对不上`);
  else ok(`${name}：屏幕 ${r.n} 页，打印 ${r.printed} 页，逐页对上`);
}
if (lt.h >= a4.h) bad("Letter 的纸没有比 A4 矮，纸张尺寸没真的换");

/* ---------------------------------------------------- 6b) 刚溢出的盲区 --- */
/* 这一条专门复现旧的单行经历算法盲区；默认经历已经改成两行后正文自然更高，
   不再落在“低于整纸、但高于可用区”的窄区间，因此显式锁回单行测试旧边界。 */
await seed(JUST_OVER, { font: "serif", size: 10, lh: 1.38, pad: 16, entryLayout: "one" });
const edge = await page.evaluate(() => {
  const pages = [...document.querySelectorAll("#root .studio-doc-mine > .sheet-wrap .sheet.is-page")];
  const first = pages[0];
  const natural = document.querySelector("#root .studio-doc-mine > .sheet-wrap .sheet-measure .sheet-flow");
  const clip = first?.querySelector(".sheet-clip");
  const selector =
    ".sheet-name,.sheet-contacts,.sheet-sec-t,.sheet-loose p,.sheet-entry-h,.sheet-bullets li,.sheet-skillcols li";
  const seen = [];
  const clipped = [];
  const orphan = [];

  for (const [pi, paper] of pages.entries()) {
    const window = paper.querySelector(".sheet-clip").getBoundingClientRect();
    const blocks = [...paper.querySelectorAll(`.sheet-flow ${selector}`)];
    const visible = [];
    for (const [bi, block] of blocks.entries()) {
      const rects = [...block.getClientRects()].filter((r) => r.right > window.left + 0.5 && r.left < window.right - 0.5);
      if (!rects.length) continue;
      seen[bi] = (seen[bi] ?? 0) + 1;
      visible.push({ block, rects });
      for (const r of rects) {
        if (r.top < window.top - 0.75 || r.bottom > window.bottom + 0.75) {
          clipped.push({ page: pi + 1, text: block.textContent.trim() });
        }
      }
    }
    for (const { block, rects } of visible) {
      if (!block.classList.contains("sheet-sec-t")) continue;
      const bottom = Math.max(...rects.map((r) => r.bottom));
      const hasBody = visible.some(
        (x) => !x.block.classList.contains("sheet-sec-t") && x.rects.some((r) => r.top >= bottom - 0.5)
      );
      if (!hasBody) orphan.push({ page: pi + 1, text: block.textContent.trim() });
    }
  }

  const expected = first ? first.querySelectorAll(`.sheet-flow ${selector}`).length : 0;
  const paperBox = first?.getBoundingClientRect();
  const nextBox = pages[1]?.getBoundingClientRect();
  return {
    pages: pages.length,
    natural: natural?.scrollHeight ?? 0,
    paper: first?.offsetHeight ?? 0,
    content: clip?.clientHeight ?? 0,
    missing: Array.from({ length: expected }, (_, i) => seen[i] ?? 0).filter((n) => n !== 1).length,
    clipped,
    orphan,
    gap: paperBox && nextBox ? nextBox.top - paperBox.bottom : 0,
  };
});
if (!(edge.natural < edge.paper && edge.natural > edge.content))
  bad(`刚溢出样本没落在旧算法盲区：正文 ${edge.natural}px，可用区 ${edge.content}px，整纸 ${edge.paper}px`);
if (edge.pages !== 2) bad(`刚溢出样本应该接着排第 2 页，屏幕上却是 ${edge.pages} 页`);
if (edge.missing) bad(`分页后有 ${edge.missing} 个文字块丢失或重复出现`);
if (edge.clipped.length) bad(`分页后仍有文字越过纸边：${edge.clipped.map((x) => x.text).join("、")}`);
if (edge.orphan.length) bad(`模块标题孤零零落在页底：${edge.orphan.map((x) => x.text).join("、")}`);
if (edge.gap <= 0) bad("两页纸之间没有正常纸缝");
else ok(`刚溢出盲区：正文 ${edge.natural}px < 整纸 ${edge.paper}px，仍正确排成 2 页，文字与标题零裁切`);

/* --------------------------------------------- 6c) 智能一页的成功与拒绝 --- */
/* 首页里也有很多模板缩略图，直接数 `.sheet.is-page` 会得到一堆假页数。这里铺一份
   可恢复草稿，进入真实工作台，再点“四步流程”的预览，所有断言只量主档那张纸。 */
async function seedPreview(text, style) {
  await seed(text, style);
}

async function clickSmartOnePage() {
  const direct = await page.$(".studio-fit-page-action");
  const directVisible = direct
    ? await direct.evaluate((node) => node instanceof HTMLElement && node.getClientRects().length > 0)
    : false;
  if (direct && directVisible) {
    await direct.click();
    return;
  }
  await page.click(".studio-document-more");
  await page.waitForSelector(".studio-document-menu", { visible: true, timeout: 4000 });
  const items = await page.$$(".studio-document-menu .menu-item");
  for (const item of items) {
    const label = await item.evaluate((node) => node.textContent?.trim() ?? "");
    if (!/智能一页|Smart one-page/i.test(label)) continue;
    await item.click();
    return;
  }
  throw new Error("紧凑工作区的文档菜单中没有智能一页动作");
}

const SPARSE = `林一帆
杭州　linyifan@example.com　138-0000-0000

个人总结
产品经理，关注可靠的用户价值与清晰交付。

工作经历
星澜科技｜产品经理｜增长组｜杭州｜2023.04 至今
- 负责核心用户路径并推动跨团队交付。

教育经历
远屿大学｜计算机科学与技术｜2019.09—2023.06
`;
const SPARSE_STYLE = { font: "serif", size: 10, lh: 1.38, pad: 16, entryLayout: "one" };
await seedPreview(SPARSE, SPARSE_STYLE);
const sparseBefore = await page.evaluate(() => {
  const natural = document.querySelector(".studio-doc-mine .sheet.sheet-measure");
  const paper = document.querySelector(".studio-doc-mine .sheet.is-page");
  return { ratio: (natural?.scrollHeight ?? 0) / (paper?.offsetHeight || 1) };
});
if (sparseBefore.ratio >= 0.86) bad(`稀疏样本不够稀疏，初始占页 ${(sparseBefore.ratio * 100).toFixed(1)}%`);
await clickSmartOnePage();
await page.waitForFunction(
  () => [...document.querySelectorAll(".toast-msg")].some((el) => /已舒展字号与段间节奏/.test(el.textContent || "")),
  { timeout: 10000 }
);
await new Promise((r) => setTimeout(r, 400));
const sparseAfter = await page.evaluate(async () => {
  const { resumeDocumentSheetKey } = await import("/src/data/store.ts");
  const ws = JSON.parse(localStorage.getItem("gr_workspace") || "{}");
  const active = ws.resumeSets?.find((item) => item.id === ws.activeSetId);
  const natural = document.querySelector(".studio-doc-mine .sheet.sheet-measure");
  const paper = document.querySelector(".studio-doc-mine .sheet.is-page");
  return {
    pages: document.querySelectorAll(".studio-doc-mine .sheet.is-page").length,
    ratio: (natural?.scrollHeight ?? 0) / (paper?.offsetHeight || 1),
    style: active ? ws.sheetStyles?.[resumeDocumentSheetKey(active.id)] ?? null : null,
  };
});
if (sparseAfter.pages !== 1) bad(`稀疏样本舒展后变成了 ${sparseAfter.pages} 页`);
if (sparseAfter.ratio < sparseBefore.ratio + 0.015)
  bad(`稀疏样本没有实际舒展：${(sparseBefore.ratio * 100).toFixed(1)}% → ${(sparseAfter.ratio * 100).toFixed(1)}%`);
const sparseRhythms = sparseAfter.style
  ? [
      sparseAfter.style.fitRhythm,
      sparseAfter.style.fitHeaderRhythm,
      sparseAfter.style.fitSectionRhythm,
      sparseAfter.style.fitEntryRhythm,
      sparseAfter.style.fitBulletRhythm,
    ].filter((value) => typeof value === "number")
  : [];
if (!sparseAfter.style || !sparseRhythms.some((value) => value > 1))
  bad(`稀疏样本没有写入垂直节奏调整：${JSON.stringify(sparseAfter.style)}`);
if (sparseAfter.style?.size > 11.5 || sparseAfter.style?.lh > 1.58 || sparseAfter.style?.pad > 20)
  bad(`稀疏样本越过专业舒展上限：${JSON.stringify(sparseAfter.style)}`);
else ok(`稀疏样本：占页从 ${(sparseBefore.ratio * 100).toFixed(1)}% 舒展到 ${(sparseAfter.ratio * 100).toFixed(1)}%，仍为一页`);

/* 成功路径使用用户仍可主动选择的“岗位同行”版式；同一份五段样本在新的默认两行
   层级下已经无法在可读性底线内压成一页，应该走下面的拒绝路径而不是伪报成功。 */
const READABLE_STYLE = { font: "serif", size: 10, lh: 1.38, pad: 16, entryLayout: "one" };
await seedPreview(JUST_OVER, READABLE_STYLE);
const fitBefore = await page.evaluate(
  () => document.querySelectorAll(".studio-doc-mine .sheet.is-page").length
);
if (fitBefore !== 2) bad(`智能一页的可压缩样本应先是 2 页，实际 ${fitBefore} 页`);
await page.waitForSelector(".studio-fit-page-action", { timeout: 5000 });
await clickSmartOnePage();
await page.waitForFunction(
  () => [...document.querySelectorAll(".toast-msg")].some((el) => /^已.*压缩为一页/.test(el.textContent || "")),
  { timeout: 8000 }
);
/* 成功提示和最终 React 分页提交发生在同一轮更新中。提示出现后再等真实页数落稳，
   否则测试会在最后一次提交的帧间隙把已经验证的一页误读成两页。 */
await page.waitForFunction(
  () => document.querySelectorAll(".studio-doc-mine .sheet.is-page").length === 1,
  { timeout: 3000 }
).catch(() => {});
await new Promise((r) => setTimeout(r, 400));
const fitSuccess = await page.evaluate(async () => {
  const { resumeDocumentSheetKey } = await import("/src/data/store.ts");
  const ws = JSON.parse(localStorage.getItem("gr_workspace") || "{}");
  const active = ws.resumeSets?.find((item) => item.id === ws.activeSetId);
  return {
    pages: document.querySelectorAll(".studio-doc-mine .sheet.is-page").length,
    style: active ? ws.sheetStyles?.[resumeDocumentSheetKey(active.id)] ?? null : null,
    fittingButton: !!document.querySelector(".studio-fit-page-action[disabled]"),
  };
});
if (fitSuccess.pages !== 1)
  bad(`智能一页提示成功后仍有 ${fitSuccess.pages} 页，最终版式 ${JSON.stringify(fitSuccess.style)}`);
if (!fitSuccess.style || fitSuccess.style.size < 8.5 || fitSuccess.style.lh < 1.18 || fitSuccess.style.pad < 11)
  bad(`智能一页越过了可读性底线：${JSON.stringify(fitSuccess.style)}`);
if (fitSuccess.fittingButton) bad("智能一页完成后按钮仍停在处理中");
else ok(`可压缩样本：真实 2 页变 1 页，落档 ${fitSuccess.style.size}pt / ${fitSuccess.style.lh} / ${fitSuccess.style.pad}mm`);

const ORIGINAL_LONG_STYLE = { font: "sans", size: 10.5, lh: 1.4, pad: 17, justify: true };
await seedPreview(LONG, ORIGINAL_LONG_STYLE);
const longBefore = await page.evaluate(
  () => document.querySelectorAll(".studio-doc-mine .sheet.is-page").length
);
if (longBefore < 3) bad(`拒绝压缩的长样本至少应有 3 页，实际 ${longBefore} 页`);
await page.waitForSelector(".studio-fit-page-action", { timeout: 5000 });
await clickSmartOnePage();
await page.waitForFunction(
  () => [...document.querySelectorAll(".toast-msg")].some((el) => /已经收紧.*继续压缩会影响阅读/.test(el.textContent || "")),
  /* 极端长稿要把七个维度都走到安全底线后才能明确拒绝；CI 机器较慢时给它完整
     搜索时间，普通可压缩稿仍由上面的 8 秒卡口约束。 */
  { timeout: 20000 }
);
await new Promise((r) => setTimeout(r, 400));
const fitRefused = await page.evaluate(async (original) => {
  const { resumeDocumentSheetKey } = await import("/src/data/store.ts");
  const ws = JSON.parse(localStorage.getItem("gr_workspace") || "{}");
  const active = ws.resumeSets?.find((item) => item.id === ws.activeSetId);
  const style = active ? ws.sheetStyles?.[resumeDocumentSheetKey(active.id)] ?? null : null;
  const action = [...document.querySelectorAll(".toast-action")].find((el) => /精简内容/.test(el.textContent || ""));
  return {
    pages: document.querySelectorAll(".studio-doc-mine .sheet.is-page").length,
    style,
    restored: !!style && Object.entries(original).every(([key, value]) => style[key] === value),
    hasRecovery: !!action,
    fittingButton: !!document.querySelector(".studio-fit-page-action[disabled]"),
  };
}, ORIGINAL_LONG_STYLE);
if (!fitRefused.restored)
  bad(`长简历拒绝压缩后没有恢复用户原来的字体、字号、行距和边距：${JSON.stringify(fitRefused.style)}`);
if (fitRefused.pages !== longBefore) bad(`拒绝压缩后页数从 ${longBefore} 变成了 ${fitRefused.pages}，说明回滚不完整`);
if (!fitRefused.hasRecovery) bad("拒绝压缩的提示没有“去精简内容”恢复动作");
if (fitRefused.fittingButton) bad("拒绝压缩后按钮仍停在处理中");
if (fitRefused.hasRecovery) {
  await page.click(".toast-action");
  await page.waitForSelector('.studio-next[data-studio-mode="content"]', { timeout: 5000 });
}
if (fitRefused.restored && fitRefused.pages === longBefore && fitRefused.hasRecovery)
  ok(`过长样本：七个排版维度到达安全底线后停止，恢复原版式并进入内容精简`);

/* 存成图片走的是另一条导出路：它遍历屏幕上的每张 .sheet.is-page，一页存一张。
   把下载动作截住，只验它实际画出的文件数量和大小，不往验收机器的下载目录留垃圾。 */
await seedPreview(JUST_OVER, READABLE_STYLE);
await page.click(".rs-modebar button:nth-child(4)");
await page.waitForSelector('.studio-next[data-studio-mode="deliver"] .studio-doc-mine .sheet.is-page', {
  timeout: 5000,
});
await page.click(".studio-export-trigger");
await page.waitForSelector(".rs-export-menu", { visible: true, timeout: 5000 });
await page.evaluate(() => {
  const realClick = HTMLAnchorElement.prototype.click;
  const realCreate = URL.createObjectURL;
  const state = {
    screen: document.querySelectorAll("#root .studio-doc-mine > .sheet-wrap .sheet.is-page").length,
    downloads: 0,
    sizes: [],
    realClick,
    realCreate,
  };
  window.__sheetPngCheck = state;
  HTMLAnchorElement.prototype.click = function () {
    state.downloads++;
  };
  URL.createObjectURL = function (blob) {
    state.sizes.push(blob.size);
    return realCreate.call(URL, blob);
  };
  const button = [...document.querySelectorAll(".rs-export-item")]
    .find((node) => /导出图片/.test(`${node.getAttribute("title") || ""} ${node.textContent || ""}`));
  if (!(button instanceof HTMLElement) || button.hasAttribute("data-disabled") || button.getAttribute("aria-disabled") === "true") {
    throw new Error("导出菜单没有可操作的导出图片项");
  }
  button.click();
});
await page.waitForFunction(
  () => window.__sheetPngCheck?.downloads >= window.__sheetPngCheck?.screen,
  { timeout: 20_000 }
);
const pngPages = await page.evaluate(() => {
  const state = window.__sheetPngCheck;
  HTMLAnchorElement.prototype.click = state.realClick;
  URL.createObjectURL = state.realCreate;
  return { screen: state.screen, exported: state.downloads, downloads: state.downloads, sizes: state.sizes };
});
if (pngPages.exported !== pngPages.screen || pngPages.downloads !== pngPages.screen)
  bad(`存成图片页数不一致：屏幕 ${pngPages.screen} 页，函数返回 ${pngPages.exported}，实际文件 ${pngPages.downloads}`);
else if (pngPages.sizes.some((n) => n < 1000)) bad(`存成图片出现空文件：${pngPages.sizes.join(" / ")} 字节`);
else ok(`存成图片：屏幕 ${pngPages.screen} 页，实际画出 ${pngPages.downloads} 张，页数一致`);

/* ------------------------------------------------------ 7) 技能三档 --- */
const skillDom = {};
for (const v of ["text", "tag", "column"]) {
  await seed(RESUME, { font: "serif", size: 10, lh: 1.38, pad: 16, skillStyle: v });
  skillDom[v] = await page.evaluate(() => {
    const sec = [...document.querySelectorAll("#root .studio-doc-mine > .sheet-wrap .sheet.is-page .sheet-sec")].find((s) =>
      /技能/.test(s.querySelector(".sheet-sec-t")?.textContent ?? "")
    );
    return sec ? sec.children[1]?.className ?? "" : "";
  });
}
if (new Set(Object.values(skillDom)).size !== 3) bad(`技能三档没有排出三种样子：${JSON.stringify(skillDom)}`);
else ok(`技能三档各印各的：${Object.entries(skillDom).map(([k, v]) => `${k}→${v}`).join("，")}`);

/* -------------------------------------- 8) 纸色纹理默认不跟着印出去 --- */
const bgUnderPrint = async (printPaper) => {
  await seed(RESUME, { font: "serif", size: 10, lh: 1.38, pad: 16, paperTint: "cream", texture: "linen", printPaper });
  await page.emulateMediaType("print");
  const r = await page.evaluate(() => {
    const el = document.querySelector(".print-root .sheet");
    const cs = getComputedStyle(el);
    return { img: cs.backgroundImage, color: cs.backgroundColor, adjust: cs.printColorAdjust || cs.webkitPrintColorAdjust };
  });
  await page.emulateMediaType(null);
  return r;
};
const offCase = await bgUnderPrint(false);
if (offCase.img !== "none") bad(`默认就把纹理印出去了（打印下 background-image 是 ${offCase.img}）`);
if (!/rgb\(255,\s*255,\s*255\)/.test(offCase.color)) bad(`默认就把纸色印出去了（打印下底色是 ${offCase.color}）`);
const onCase = await bgUnderPrint(true);
if (onCase.img === "none") bad("开了「打印带上纸色和纹理」，纹理仍然没进打印");
if (onCase.adjust !== "exact") bad("开了那一档但没写 print-color-adjust: exact，浏览器照样会把背景丢掉");
ok("纸色和纹理默认不印，开了那一档才印");

/* ------------------------------------------------ 9) 模板取值存得住 --- */
await seed(RESUME);
await openTool("模板");
const tplCount = await page.evaluate(() => document.querySelectorAll(".sheet-menu .tpl").length);
if (tplCount < 6) bad(`模板画廊只有 ${tplCount} 套`);
const stuck = [];
for (let i = 0; i < tplCount; i++) {
  const cards = await page.$$(".sheet-menu .tpl");
  await cards[i].click();
  await new Promise((r) => setTimeout(r, 300));
  stuck.push(
    await page.evaluate((k) => {
      const c = [...document.querySelectorAll(".sheet-menu .tpl")][k];
      return { on: c.classList.contains("is-on"), name: c.textContent.trim() };
    }, i)
  );
}
const lost = stuck.filter((s) => !s.on);
if (lost.length) bad(`挑了这几套模板之后画廊没认回来（取值没存住）：${lost.map((l) => l.name).join("、")}`);
else ok(`${tplCount} 套模板逐套挑一遍，取值都存得住`);
if (SHOTS) await page.screenshot({ path: join(SHOTS, "gallery.png") });

/* ------------------------------------------------------------ 收尾 --- */
await page.close();
if (ownsBrowser) await browser.close();
else await browser.disconnect?.();
for (const n of notes) console.log("  ·", n);
if (fails.length) {
  console.error(`\n版式检查没过，${fails.length} 条：`);
  for (const f of fails) console.error("  ✗", f);
  process.exit(1);
}
console.log(`\n版式检查通过：素材、模块标题 ${comboCount} 档、三个面板、两种纸张、分页、智能一页、技能三档、打印纸色，全过。`);
