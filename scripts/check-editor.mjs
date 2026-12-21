#!/usr/bin/env node
/* ============================================================================
   简历编辑器的交互与信息架构卡口
   ----------------------------------------------------------------------------
   起因是用户指出的那件事：编辑器把所有模块坍缩成一种通用条目、而且全部展开——
   一份六个模块的简历在表单栏里摊开近两千像素，教育经历还问「所在部门」。
   重做之后这一份脚本把新结构焊死，每一条断言下面都写清它防的是什么。

   十二组断言：
     1. 进来一张条目卡都不是展开态          —— 防回退成「全部展开」
     2. 收起卡的摘要行 = 名称 + 专业／职位 ｜ 时间区间，附带成绩和排名不混进来
     3. 教育经历有「专业」「学位」，没有「所在部门」
     4. 工作经历有「所在部门」，没有「学位」
     5. 荣誉奖项只有三格
     6. 技能证书、自我评价不出「添加一段」，也不出条目区
     7. 展开／收起跨刷新还在
     8. 拖动之后那一条仍然展开        —— 防用下标当身份
     9. 同一份主档，走一遍编辑器再存回来，解析结果与正文逐字不差
    10. 词表外的模块名仍然出条目、五格齐全 —— 防通用兜底被类型表挤掉
    11. 富文本工具条四组按钮还在，且按下有状态
    12. 时间只走年月选择，支持至今、单月、校验与旧文本无损

   跑法：先起开发服务器（localhost:5347），再 node scripts/check-editor.mjs
   复用常驻的无头浏览器（127.0.0.1:9222），自己开一份隔离上下文——仓库里同时有
   好几条线在跑卡口脚本，共用默认上下文时别人清一次 localStorage 就能把夹具抹掉。
   ============================================================================ */

import { createRequire } from "node:module";
import { pathToFileURL, fileURLToPath } from "node:url";
import { join, dirname } from "node:path";
import { mkdir, readFile } from "node:fs/promises";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const req = createRequire(join(ROOT, "app-v2", "package.json"));
const puppeteer = (await import(pathToFileURL(req.resolve("puppeteer-core")).href)).default;

const argv = process.argv.slice(2);
const arg = (k) => {
  const i = argv.indexOf(k);
  return i >= 0 ? argv[i + 1] : null;
};
const BASE = arg("--base") ?? process.env.GR_BASE ?? "http://localhost:5347";
const SHOTS = arg("--shots");
const primaryModifier = process.platform === "darwin" ? "Meta" : "Control";

const fails = [];
const ok = (cond, msg, extra = "") => {
  console.log((cond ? "  ✓ " : "  ✗ ") + msg + (extra ? `　${extra}` : ""));
  if (!cond) fails.push(msg);
};
const at = (s) => console.log("\n" + s);

/* ---------------------------------------------------------------- 夹具 --- */
/* 九种类型各一段，外加一个词表外的模块名（「开源与社区」走通用兜底）。
   人物一律用 examples/demo-workspace 里的虚构世界（林一帆 / 星澜科技 / 远屿资本）——
   这个仓库要往公开仓同步，真人的字一个都不许进来。 */
const FIXTURE = [
  "林一帆",
  "产品经理　上海　linyifan@example.com　13800000000",
  "",
  "基本信息",
  "性别：男",
  "出生年月：March 1998",
  "政治面貌：中共党员",
  "",
  "求职意向",
  "意向岗位：高级产品经理",
  "",
  "教育经历",
  "清华大学｜经济学｜硕士｜上海｜2018.09 - 2021.06",
  "- 专业排名前一成，两年拿到学业奖学金。",
  "",
  "工作经历",
  "星澜科技｜高级产品经理｜平台组｜上海｜2023.04 - 至今",
  "- 负责用户增长方向的产品规划，新用户次日留存从三成一做到四成二。",
  "- 主导数据看板重构，覆盖八条业务线。",
  "",
  "实习经历",
  "远屿资本｜投资分析实习生｜一级市场｜上海｜2020.07 - 2020.12",
  "- 覆盖企业服务方向，独立完成三份行业研究报告。",
  "",
  "项目经历",
  "增长实验平台｜项目负责人｜平台组｜上海｜2024.03 - 2024.09",
  "- 把一次实验从提出到出结论的周期从两周缩到四天。",
  "",
  "校园经历",
  "学生创业协会｜副会长｜外联部｜上海｜2019.09 - 2020.06",
  "- 办过四场行业分享，累计到场三百余人。",
  "",
  "荣誉奖项",
  "校级优秀毕业生｜远屿大学｜2020.09 - 2021.06",
  "",
  "专业技能",
  "数据分析：SQL、Python、A/B 实验设计",
  "产品：需求拆解、增长模型、看板搭建",
  "",
  "自我评价",
  "习惯把一个问题拆成几步能验证的小事，再逐条给结论。",
  "",
  "开源与社区",
  "星澜工具箱｜维护者｜社区组｜上海｜2022.01 - 2023.03",
  "- 维护一套数据校验脚本，被三个团队接进各自的流水线。",
].join("\n");
/* 仓库自己的虚构插画，只拿来验文件选择与裁剪；不把任何个人照片放进夹具。 */
const PHOTO = join(ROOT, "app-v2", "public", "art", "art-greenroom-door.png");

/* 账户门槛要说任务能力和下一步，不得把模型调用、密钥等内部实现暴露在简历工作室。 */
const studioSource = await readFile(join(ROOT, "app-v2", "src", "screens", "ResumeStudio.tsx"), "utf8");
ok(!studioSource.includes('t("feat_no_key")'), "登录提示不复用暴露模型实现的全局文案");

/* ------------------------------------------------------------ 浏览器 --- */
const browser = await puppeteer.connect({ browserURL: process.env.GR_CDP ?? "http://127.0.0.1:9222", defaultViewport: null });
const ctx = (await browser.createBrowserContext?.()) ?? null;
const page = await (ctx ?? browser).newPage();
await page.setViewport({ width: 1440, height: 960 });
page.on("pageerror", (e) => fails.push("页面报错：" + e.message));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const primaryShortcut = async (key, { shift = false } = {}) => {
  await page.keyboard.down(primaryModifier);
  if (shift) await page.keyboard.down("Shift");
  await page.keyboard.press(key);
  if (shift) await page.keyboard.up("Shift");
  await page.keyboard.up(primaryModifier);
};

/** 用实际字宽验年月控件；菜单能打开、能选中不代表年份没有被挤成竖排。 */
const checkDateGeometry = async (lang) => {
  for (const width of [1440, 521, 390, 320]) {
    await page.setViewport({ width, height: 960 });
    await page.evaluate(() => document.querySelector('.red-date-trigger[data-state="open"]')?.scrollIntoView({ block: "center" }));
    await page.waitForFunction(() => {
      const pop = document.querySelector('.red-date-pop')?.getBoundingClientRect();
      return pop && pop.left >= -1 && pop.right <= innerWidth + 1 && pop.top >= -1 && pop.bottom <= innerHeight + 1;
    });
    const triggers = await page.evaluate(() => [...document.querySelectorAll('.red-date-pop .sel-l')]
      .map(el => ({ text: el.textContent, width: el.clientWidth, overflow: el.scrollWidth - el.clientWidth })));
    ok(triggers.length > 0 && triggers.every(el => el.width > 0 && el.overflow <= 1),
      `${lang} / ${width}px 年月按钮完整显示当前值`, JSON.stringify(triggers));
    for (const column of [1, 2]) {
      await page.click(`.red-date-pop [data-date-part="start"] button.sel:nth-of-type(${column})`);
      await page.waitForSelector('.red-date-select-menu [role="menuitemradio"]');
      await page.$eval('.red-date-select-menu', async menu => {
        await Promise.all(menu.getAnimations().map(animation => animation.finished));
      });
      const geometry = await page.evaluate(() => {
        const menu = document.querySelector('.red-date-select-menu');
        const rect = menu.getBoundingClientRect();
        const labels = [...menu.querySelectorAll('.menu-item > .grow')].map(el => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return { text: el.textContent, lines: range.getClientRects().length, overflow: el.scrollWidth - el.clientWidth };
        });
        return { width: rect.width, inside: rect.left >= -1 && rect.right <= innerWidth + 1, labels };
      });
      ok(geometry.inside && geometry.labels.length > 0
        && geometry.labels.every(el => el.lines === 1 && el.overflow <= 1),
      `${lang} / ${width}px ${column === 1 ? "年份" : "月份"}菜单单行且不超出屏幕`, JSON.stringify({ width: geometry.width, inside: geometry.inside, options: geometry.labels.length, invalid: geometry.labels.filter(el => el.lines !== 1 || el.overflow > 1) }));
      await page.click('.red-date-select-menu [role="menuitemradio"][data-state="checked"]');
      await page.waitForFunction(() => !document.querySelector('.red-date-select-menu'));
    }
  }
  await page.setViewport({ width: 1440, height: 960 });
};

/**
 * 逐个量最终纸面里的院校标签。不能只认第一枚或某个固定文案；学校层级规则将来增删
 * 标签时，同一套几何卡口仍要覆盖桌面、窄屏和打印媒体下的全部结果。
 */
const schoolTagGeometry = () =>
  page.evaluate(() =>
    [...document.querySelectorAll(".sheet-school-tag")]
      .filter((tag) => {
        const rect = tag.getBoundingClientRect();
        return tag.getClientRects().length > 0 && rect.width > 0 && rect.height > 0;
      })
      .map((tag) => {
      const outer = tag.getBoundingClientRect();
      const textRange = document.createRange();
      textRange.selectNodeContents(tag);
      const text = textRange.getBoundingClientRect();
      const css = getComputedStyle(tag);
      return {
        label: tag.textContent?.trim() ?? "",
        width: outer.width,
        height: outer.height,
        left: text.left - outer.left,
        right: outer.right - text.right,
        radius: Number.parseFloat(css.borderRadius),
        overflowX: tag.scrollWidth - tag.clientWidth,
        overflowY: tag.scrollHeight - tag.clientHeight,
        insideParent: (() => {
          const parent = tag.parentElement?.getBoundingClientRect();
          return !!parent && outer.left >= parent.left - 0.75 && outer.right <= parent.right + 0.75;
        })(),
        };
      })
  );

const schoolTagGeometryOk = (tags) =>
  tags.length > 0
  && tags.every(
    (tag) => Math.abs(tag.left - tag.right) <= 0.75
      && tag.radius >= tag.height / 2
      && tag.overflowX <= 1
      && tag.overflowY <= 1
      && tag.insideParent
  );

/**
 * 进一次编辑屏。keepOpen=true 时保留 gr_editor_open（验「刷新还在」那两条），
 * 其余情况把 gr_ 开头的键全清掉，从零开始。
 */
async function boot({ keepOpen = false, lang = "zh" } = {}) {
  /* 先离开工作台，避免旧页面的草稿自动保存把刚铺的夹具覆盖回去。 */
  await page.goto(BASE + "/icon.svg", { waitUntil: "load" });
  await page.evaluate(
    (a) => {
      for (const k of Object.keys(localStorage)) {
        if (!k.startsWith("gr_")) continue;
        if (a.keepOpen && k === "gr_editor_open") continue;
        localStorage.removeItem(k);
      }
      localStorage.setItem("gr_lang", a.lang);
      localStorage.setItem("gr_studio_view", "edit");
      /* 产品路由只对已登录账户开放。这里只是浏览器验收的已登录夹具，
         不运行后端请求，也不是匿名产品入口。 */
      const uid = "editor-check-user";
      const exp = Math.floor(Date.now() / 1000) + 3600;
      const payload = btoa(JSON.stringify({ sub: uid, email: "editor-check@example.test", exp, aal: "aal2" }))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/g, "");
      localStorage.setItem(
        "gr_session",
        JSON.stringify({ access_token: `e30.${payload}.test`, user_id: uid, email: "editor-check@example.test", expires_at: exp })
      );
      localStorage.setItem("gr_owner", JSON.stringify({ uid, hydrated: true }));
      const at = new Date().toISOString();
      localStorage.setItem(
        "gr_workspace",
        JSON.stringify({ v: 2, savedAt: at, opportunities: [], stories: [], bullets: {}, resumeText: a.text })
      );
      /* 工作室现在先落简历资产首页；可恢复草稿是进入真实编辑器的产品契约。 */
      localStorage.setItem("gr_resume_studio_draft_v1", JSON.stringify({ text: a.text, at, blank: false }));
    },
    { text: FIXTURE, keepOpen, lang }
  );
  await page.goto(BASE + "/app/studio", { waitUntil: "networkidle2" });
  await page.waitForSelector(".studio-home, .red .red-sec", { timeout: 15000 });
  if (await page.$(".studio-home")) {
    const open = await page.$(".rshome-card.is-base .rshome-card-open");
    if (!open) throw new Error("简历首页没有可进入的基础版");
    await open.click();
  }
  await page.waitForSelector(".red .red-sec", { timeout: 15000 });
  await sleep(150);
}

/** 在页内跑一段，模块由 Vite 现编（不另做一套编译） */
const run = (fn, arg) =>
  page.evaluate(
    async (a) => {
      const doc = await import("/src/lib/resume-doc.ts");
      const ser = await import("/src/lib/resume-serialize.ts");
      const mods = await import("/src/lib/resume-modules.ts");
      const date = await import("/src/lib/resume-date.ts");
      const store = await import("/src/data/store.ts");
      // eslint-disable-next-line no-eval
      return (0, eval)("(" + a.src + ")")({ doc, ser, mods, date, store }, a.arg);
    },
    { src: fn.toString(), arg }
  );

/** 某个模块里的条目卡（按模块标题找，不按下标——基本信息那两节不在这个列表里） */
const cards = (title) =>
  page.evaluate((t) => {
    const mod = document.querySelector(`[data-mod-title="${t}"]`);
    if (!mod) return null;
    return [...mod.querySelectorAll(".red-entry")].map((el) => ({
      open: el.dataset.open === "1",
      name: el.querySelector(".red-sum-n")?.textContent ?? "",
      sum: el.querySelector(".red-sum-m")?.textContent ?? "",
      labels: [...el.querySelectorAll(".red-cl")].map((x) => x.textContent),
      cells: [...el.querySelectorAll("[data-cell]")].map((x) => x.dataset.cell.split(":")[2]),
    }));
  }, title);

/** 点某个模块里第 n 张卡的展开箭头 */
const toggleCard = (title, n = 0) =>
  page.evaluate(
    (a) => {
      const mod = document.querySelector(`[data-mod-title="${a.t}"]`);
      mod.querySelectorAll(".red-entry")[a.n].querySelector("[data-enttoggle]").click();
    },
    { t: title, n }
  );

await mkdirSafe(SHOTS);
async function mkdirSafe(d) {
  if (d) await mkdir(d, { recursive: true });
}
const shot = async (name) => {
  if (SHOTS) await page.screenshot({ path: join(SHOTS, name + ".png"), fullPage: false });
};

try {
  /* ======================================================================
     零、空白骨架跟随创建语言
     防的是中文界面恢复出一份旧的英文空骨架；只纠正完全空白的系统结构，
     已填写或用户主动选择的英文简历不属于这条自动修复的范围。
     ====================================================================== */
  at("零、空白骨架跟随创建语言");
  await page.goto(BASE + "/icon.svg", { waitUntil: "load" });
  await page.evaluate((text) => {
    for (const k of Object.keys(localStorage)) if (k.startsWith("gr_")) localStorage.removeItem(k);
    const uid = "editor-language-check-user";
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const payload = btoa(JSON.stringify({ sub: uid, email: "editor-language@example.test", exp, aal: "aal2" }))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");
    const at = new Date().toISOString();
    localStorage.setItem("gr_lang", "zh");
    localStorage.setItem("gr_studio_view", "edit");
    localStorage.setItem("gr_ai", "0");
    localStorage.setItem(
      "gr_session",
      JSON.stringify({ access_token: `e30.${payload}.test`, user_id: uid, email: "editor-language@example.test", expires_at: exp })
    );
    localStorage.setItem("gr_owner", JSON.stringify({ uid, hydrated: true }));
    localStorage.setItem(
      "gr_workspace",
      JSON.stringify({ v: 2, savedAt: at, opportunities: [], stories: [], bullets: {}, resumeText: "" })
    );
    localStorage.setItem("gr_resume_studio_draft_v1", JSON.stringify({ text, at, blank: true }));
  }, ["Summary", "Education", "Project Experience", "Campus Experience", "Skills & Other"].join("\n\n"));
  await page.goto(BASE + "/app/studio", { waitUntil: "networkidle2" });
  await page.waitForSelector('[data-mod-title="项目经历"]', { timeout: 15000 });
  const skeletonTitles = await page.evaluate(() =>
    [...document.querySelectorAll("[data-mod-title]")].map((node) => node.getAttribute("data-mod-title"))
  );
  ok(
    ["个人总结", "教育经历", "项目经历", "校园经历", "技能及其他"].every((title) => skeletonTitles.includes(title)),
    "中文偏好会纠正尚未填写的英文空骨架",
    skeletonTitles.join("／")
  );
  ok(!skeletonTitles.includes("Project Experience"), "中文空白简历不再残留英文模块标题");

  /* ======================================================================
     一、默认收起
     防的是：回退成「全部展开」。用户这次指出的就是这件事——五条经历摊开近两千
     像素，模块之间没有分界，翻半天找不到自己要改的那一段。
     ====================================================================== */
  at("一、默认收起");
  await boot();
  /* 文档名触发器只切换版本。新建、导入、复制和空白开始都属于
     「全部简历」的开始方式，不得再混回版本菜单。 */
  await page.click(".studio-switch");
  await page.waitForSelector(".studio-switch-menu", { visible: true });
  const versionMenu = await page.$eval(".studio-switch-menu", (menu) => menu.innerText);
  ok(versionMenu.includes("基础简历"), "版本菜单保留当前基础简历");
  ok(
    !["新建简历", "复制当前简历", "导入文件", "空白简历", "新建定制版本", "导入我的简历"].some((label) => versionMenu.includes(label)),
    "版本菜单不再混入创建或导入动作"
  );
  await page.keyboard.press("Escape");
  const first = await page.evaluate(() => ({
    ents: document.querySelectorAll(".red-entry").length,
    open: document.querySelectorAll('.red-entry[data-open="1"]').length,
    bodies: document.querySelectorAll(".red-entry-b").length,
    mods: [...document.querySelectorAll("[data-mod-title]")].map((m) => m.dataset.modTitle),
    kinds: [...document.querySelectorAll("[data-mod-title]")].map((m) => m.dataset.kind),
    formH: Math.round(document.querySelector(".red").getBoundingClientRect().height),
  }));
  ok(first.ents >= 7, `九个模块的条目卡都渲染出来了（${first.ents} 张）`);
  ok(first.open === 0, "一进来一张卡都不是展开态");
  ok(first.bodies === 0, "一张卡的字段表单都没有挂在 DOM 上（收起就是真不渲染）");
  ok(
    first.kinds.join(",") === "edu,work,intern,project,campus,award,skill,summary,generic",
    "九个模块各自推出了对的类型",
    first.kinds.join(" ")
  );
  const schoolTagBalance = await schoolTagGeometry();
  ok(
    schoolTagGeometryOk(schoolTagBalance),
    `桌面端全部院校标签按文字收紧、留白对称且没有溢出（${schoolTagBalance.length} 枚）`,
    JSON.stringify(schoolTagBalance)
  );
  await page.emulateMediaType("print");
  const schoolTagsPrint = await schoolTagGeometry();
  ok(
    schoolTagGeometryOk(schoolTagsPrint),
    `打印媒体下全部院校标签仍完整且留白对称（${schoolTagsPrint.length} 枚）`,
    JSON.stringify(schoolTagsPrint)
  );
  await page.emulateMediaType("screen");
  await page.setViewport({ width: 390, height: 844 });
  await page.locator(".rs-modebar button:nth-child(3)").click();
  await page.waitForSelector('.studio[data-studio-mode="preview"]', { timeout: 10000 });
  await sleep(300);
  const schoolTagsMobile = await schoolTagGeometry();
  const mobileSchoolDebug = await page.evaluate(() => ({
    studio: document.querySelector(".studio")?.className ?? "",
    doc: document.querySelector(".studio-doc-mine")?.className ?? "",
    sheets: document.querySelectorAll(".studio-doc-mine .sheet").length,
    tags: [...document.querySelectorAll(".studio-doc-mine .sheet-school-tag")].map((tag) => ({
      label: tag.textContent?.trim() ?? "",
      display: getComputedStyle(tag).display,
      width: tag.getBoundingClientRect().width,
    })),
  }));
  ok(
    schoolTagGeometryOk(schoolTagsMobile),
    `390px 预览中的全部院校标签仍完整且留白对称（${schoolTagsMobile.length} 枚）`,
    JSON.stringify({ geometry: schoolTagsMobile, debug: mobileSchoolDebug })
  );
  const longSchoolTag = await page.evaluate(() => {
    const tag = [...document.querySelectorAll(".studio-doc-mine .sheet-school-tag")]
      .find((candidate) => candidate.getClientRects().length > 0);
    if (!tag) return null;
    /* 390px 的预览会把整张纸等比缩放，纸面本身仍可能给标签留下六百多像素；
       单纯塞长字并不一定真的进入换行分支。这里把所属信息槽缩到窄栏宽度，明确
       验 max-inline-size + overflow-wrap 的产品行为，而不是把“必须两行”碰运气。 */
    if (tag.parentElement instanceof HTMLElement) {
      tag.parentElement.style.inlineSize = "180px";
      tag.parentElement.style.maxInlineSize = "180px";
    }
    tag.textContent = "全球跨学科人工智能与公共政策联合培养示范院校特别长标签及国际协同创新中心认证与未来教育研究联盟成员院校特别说明及跨区域产学研共同体连续认证特别备注";
    const outer = tag.getBoundingClientRect();
    const parent = tag.parentElement?.getBoundingClientRect();
    return {
      lines: Math.round(tag.scrollHeight / Number.parseFloat(getComputedStyle(tag).lineHeight)),
      overflowX: tag.scrollWidth - tag.clientWidth,
      overflowY: tag.scrollHeight - tag.clientHeight,
      insideParent: !!parent && outer.left >= parent.left - 0.75 && outer.right <= parent.right + 0.75,
      width: outer.width,
      parentWidth: parent?.width ?? 0,
    };
  });
  ok(
    !!longSchoolTag
      && longSchoolTag.lines >= 2
      && longSchoolTag.overflowX <= 1
      && longSchoolTag.overflowY <= 1
      && longSchoolTag.insideParent
      && longSchoolTag.width <= longSchoolTag.parentWidth + 0.75,
    "390px 下极长院校标签会在胶囊内换行，不会冲出学校信息栏",
    JSON.stringify(longSchoolTag)
  );
  /* 上一条只改了浏览器里的测试节点；重新铺夹具，避免虚构长标签进入后面的产品断言。 */
  await page.setViewport({ width: 1440, height: 960 });
  await boot();
  {
    const basics = await page.evaluate(() => ({
      groups: [...document.querySelectorAll("[data-field-group]")].map((x) => x.dataset.fieldGroup),
      hasOldMenu: [...document.querySelectorAll("button")].some((x) => x.innerText.trim() === "加一格"),
      phone: document.querySelector('[data-contact="phone"]')?.value ?? "",
      email: document.querySelector('[data-contact="email"]')?.value ?? "",
      city: document.querySelector('[data-contact="city"]')?.value ?? "",
      site: document.querySelector('[data-contact="site"]')?.value ?? "",
      other: document.querySelector('[data-contact="other"]')?.value ?? "",
    }));
    ok(basics.groups.join(",") === "identity,social,other", "基本信息按身份、社交、其他三组拆分", basics.groups.join(" "));
    ok(!basics.hasOldMenu, "旧的「加一格」菜单入口已经撤掉");
    ok(
      basics.phone === "13800000000" && basics.email === "linyifan@example.com" && basics.city === "上海",
      "旧联系方式进入电话、邮箱、城市固定格",
      `${basics.phone}／${basics.email}／${basics.city}`
    );
    /* 联系方式输入副本只用来保留正在输入的半成品。真实账号曾出现纸面
       已有邮箱，空闲编辑框却仍读到旧空值：失去焦点后必须立即回到 doc 真值。
       用尾部空格制造“输入副本与序列化值不同”，同时确认聚焦期间仍不会吃字。 */
    await page.focus('[data-contact="phone"]');
    await page.keyboard.press("End");
    await page.keyboard.type(" ");
    const phoneWhileFocused = await page.$eval('[data-contact="phone"]', (node) => node.value);
    await page.focus('[data-contact="email"]');
    await sleep(30);
    const phoneAfterGroupTab = await page.$eval('[data-contact="phone"]', (node) => node.value);
    const emailAfterGroupTab = await page.$eval('[data-contact="email"]', (node) => node.value);
    await page.focus(".red-namefield input");
    await sleep(80);
    const phoneAfterBlur = await page.$eval('[data-contact="phone"]', (node) => node.value);
    ok(
      phoneWhileFocused === "13800000000 "
        && phoneAfterGroupTab === "13800000000 "
        && emailAfterGroupTab === "linyifan@example.com"
        && phoneAfterBlur === "13800000000",
      "组内换焦点不丢半成品，离组后邮箱等固定格立即与预览真值对齐",
      JSON.stringify({ phoneWhileFocused, phoneAfterGroupTab, emailAfterGroupTab, phoneAfterBlur })
    );
    ok(basics.site === "" && basics.other === "产品经理", "无法归类的抬头内容进入一项兜底", basics.other);

    const addAge = await page.evaluate(() => {
      const group = document.querySelector('[data-field-group="other"]');
      const button = [...group.querySelectorAll("button")].find((x) => x.innerText.includes("添加其他信息"));
      button?.click();
      return !!button;
    });
    await page.waitForSelector(".red-field-add-menu", { visible: true, timeout: 10000 });
    await page.evaluate(() =>
      [...document.querySelectorAll(".red-field-add-menu .menu-item")].find((x) => x.innerText.trim() === "年龄")?.click()
    );
    await sleep(120);
    const afterAdd = await page.evaluate(() => ({
      input: !!document.querySelector("#resume-field-age"),
      menuOpen: !!document.querySelector('.red-field-add-menu[data-state="open"]'),
      /* 下拉框的 option 也是 label 的后代，读整段 innerText 会把所有候选值混进字段名。
         顺序卡口只比较真正的可见字段标签。 */
      order: [...document.querySelectorAll(".red-fields .red-fieldrow .red-fl")].map((x) => x.textContent.trim()),
    }));
    ok(addAge && afterAdd.input && !afterAdd.menuOpen, "从添加菜单选择后字段立即出现，菜单同时关闭");
    ok(
      afterAdd.order.slice(0, 4).join(",") === "性别,年龄,出生年月,政治面貌",
      "新增字段按定义顺序插入",
      afterAdd.order.join("／")
    );

    await page.evaluate(() => document.querySelector("#resume-field-age")?.closest(".red-fieldrow")?.querySelector("button")?.click());
    await sleep(120);
    const clearedAge = await page.evaluate(() => {
      const missing = !document.querySelector("#resume-field-age");
      const group = document.querySelector('[data-field-group="other"]');
      [...group.querySelectorAll("button")].find((x) => x.innerText.includes("添加其他信息"))?.click();
      return missing;
    });
    await page.waitForSelector(".red-field-add-menu", { visible: true, timeout: 10000 });
    const ageReturned = await page.evaluate(() =>
      [...document.querySelectorAll(".red-field-add-menu .menu-item")].some((x) => x.innerText.trim() === "年龄")
    );
    ok(clearedAge && ageReturned, "清除字段后输入立即移除，选项回到添加菜单");
    await page.keyboard.press("Escape");

    /* 选图之后只开裁剪器，完成之前不写工作区；取消一次，再走完一次。 */
    const photoInput = await page.$('input[data-avatar-input]');
    await photoInput.uploadFile(PHOTO);
    await page.waitForSelector(".avatar-crop", { visible: true, timeout: 10000 });
    await page.waitForSelector(".avatar-crop-grid", { visible: true, timeout: 10000 });
    const cropOpen = await page.evaluate(() => {
      const canvas = document.querySelector(".avatar-crop-canvas");
      const ws = JSON.parse(localStorage.getItem("gr_workspace") || "{}");
      return {
        title: document.querySelector(".avatar-crop .dlg-title")?.textContent ?? "",
        ratio: canvas ? canvas.width / canvas.height : 0,
        saved: !!ws.avatar,
      };
    });
    ok(cropOpen.title === "裁剪照片", "选图后先打开裁剪界面", cropOpen.title);
    ok(Math.abs(cropOpen.ratio - 5 / 6) < 0.0001, "裁剪框固定为 5:6", String(cropOpen.ratio));
    ok(!!(await page.$(".avatar-crop-safe.is-square")), "默认方形头像在 5:6 原图上明确标出最终可见区域");
    ok(!cropOpen.saved, "裁剪完成前没有改工作区里的照片");
    await shot("02-photo-crop-wide");
    await page.evaluate(() =>
      [...document.querySelectorAll(".avatar-crop-actions button")].find((x) => x.textContent?.trim() === "取消")?.click()
    );
    await sleep(120);
    ok(
      await page.evaluate(() => {
        const ws = JSON.parse(localStorage.getItem("gr_workspace") || "{}");
        return !ws.avatar && !document.querySelector(".red-photo-img") && !document.querySelector(".avatar-crop");
      }),
      "取消裁剪后草稿和界面都没有照片"
    );

    await photoInput.uploadFile(PHOTO);
    await page.waitForSelector(".avatar-crop", { visible: true, timeout: 10000 });
    await page.waitForSelector(".avatar-crop-grid", { visible: true, timeout: 10000 });
    await page.waitForSelector(".avatar-crop-actions .btn-primary:not([disabled])", { visible: true, timeout: 10000 });
    await page.click(".avatar-crop-actions .btn-primary");
    await page.waitForSelector(".avatar-crop", { hidden: true, timeout: 10000 });
    /* 工作区把连续操作合并后延迟 300ms 落盘；这里验的是落盘结果，等它真正写完。 */
    await sleep(420);
    const cropped = await page.evaluate(async () => {
      const ws = JSON.parse(localStorage.getItem("gr_workspace") || "{}");
      const src = ws.avatar?.src ?? "";
      const img = new Image();
      if (src) {
        img.src = src;
        await img.decode();
      }
      return {
        saved: !!ws.avatar,
        width: img.naturalWidth,
        height: img.naturalHeight,
        editorShape: document.querySelectorAll(".red-photo-shape").length,
      };
    });
    ok(cropped.saved && cropped.width === 250 && cropped.height === 300, "完成后只存一张 250×300 的 5:6 照片", `${cropped.width}×${cropped.height}`);
    ok(cropped.editorShape === 0, "基本信息区没有照片形状控件");

    /* 模拟旧工作区：照片记录里是圆角，版式还没有 avatarShape。刷新后纸面必须照旧；
       随后从「版式」面板改成方形，新值写进当前版本的 SheetStyle。 */
    await page.evaluate(() => {
      const ws = JSON.parse(localStorage.getItem("gr_workspace") || "{}");
      if (ws.avatar) ws.avatar.shape = "rounded";
      delete ws.sheetStyles;
      localStorage.setItem("gr_workspace", JSON.stringify(ws));
    });
    await page.reload({ waitUntil: "networkidle2" });
    await page.waitForSelector(".sheet-photo.is-rounded", { timeout: 10000 });
    ok(!!(await page.$(".sheet-photo.is-rounded")), "旧头像的圆角值仍按原样渲染");
    ok(!(await page.$(".red-photo-shape")), "刷新后形状控件仍没有回到基本信息区");
    /* 版式工具现在属于四步流程里的“预览”，编辑态只保留内容操作。 */
    await page.click(".rs-modebar button:nth-child(3)");
    await page.waitForSelector('button[aria-label="版式"]', { visible: true, timeout: 10000 });
    /* 宽屏进入预览后版式侧栏默认展开；窄屏才需要点工具按钮打开。 */
    if (!(await page.$('button[aria-label="照片形状"]'))) {
      await page.click('button[aria-label="版式"]');
    }
    await page.waitForSelector(".sheet-menu-tabs", { visible: true, timeout: 10000 });
    await page.evaluate(() =>
      [...document.querySelectorAll(".sheet-menu-tabs button")].find((x) => x.textContent?.trim() === "版式")?.click()
    );
    await page.waitForSelector('button[aria-label="照片形状"]', { visible: true, timeout: 10000 });
    ok(!!(await page.$('button[aria-label="照片形状"]')), "照片形状只在版式面板出现");
    await page.click('button[aria-label="照片形状"]');
    await sleep(80);
    await page.evaluate(() =>
      [...document.querySelectorAll(".menu-item")].find((x) => x.textContent?.trim() === "方形")?.click()
    );
    await sleep(420);
    const square = await page.evaluate(async () => {
      const store = await import("/src/data/store.ts");
      const ws = JSON.parse(localStorage.getItem("gr_workspace") || "{}");
      const active = store.activeResumeSet(ws);
      const styleKey = store.resumeDocumentSheetKey(active?.id);
      return {
        stored: ws.sheetStyles?.[styleKey]?.avatarShape ?? "",
        rendered: !!document.querySelector(".sheet-photo.is-square"),
        square: (() => {
          const photo = document.querySelector(".sheet-photo.is-square");
          if (!(photo instanceof HTMLElement)) return false;
          const rect = photo.getBoundingClientRect();
          return Math.abs(rect.width - rect.height) <= 1;
        })(),
      };
    });
    ok(square.stored === "square" && square.rendered && square.square, "版式面板改为方形后，纸面立即使用真正的方形头像", JSON.stringify(square));
    await shot("03-photo-shape-wide");
    await page.keyboard.press("Escape");
    await sleep(80);
    await page.click(".rs-modebar button:nth-child(1)");
    await page.waitForSelector(".red-photo-action", { visible: true, timeout: 10000 });

    /* 删除不是“把 img 暂时藏起来”，而是一笔要参与跨设备同步的更新。既要验当前
       编辑器和纸面立即撤掉，也要验刷新后仍然没有，并且删除时间戳留在存档里。 */
    await page.click(".red-photo-action");
    await sleep(420);
    const removed = await page.evaluate(() => {
      const ws = JSON.parse(localStorage.getItem("gr_workspace") || "{}");
      return {
        avatar: ws.avatar ?? null,
        at: ws.avatarUpdatedAt ?? "",
        editor: !!document.querySelector(".red-photo-img"),
        sheet: !!document.querySelector(".sheet-photo"),
        add: !!document.querySelector(".red-photo-add"),
      };
    });
    ok(
      !removed.avatar && Date.parse(removed.at) > 0 && !removed.editor && !removed.sheet && removed.add,
      "删除头像后存档、编辑器和实时纸面同时撤掉，并记录删除时间",
      JSON.stringify(removed)
    );
    await page.reload({ waitUntil: "networkidle2" });
    await page.waitForSelector(".red-photo-add", { visible: true, timeout: 10000 });
    const removedAfterReload = await page.evaluate((at) => {
      const ws = JSON.parse(localStorage.getItem("gr_workspace") || "{}");
      return {
        gone: !ws.avatar && !document.querySelector(".red-photo-img") && !document.querySelector(".sheet-photo"),
        sameTombstone: ws.avatarUpdatedAt === at,
      };
    }, removed.at);
    ok(removedAfterReload.gone && removedAfterReload.sameTombstone, "刷新后头像仍未复活，删除记录没有丢");

    await page.setViewport({ width: 375, height: 812 });
    await sleep(220);
    await page.evaluate(() => window.scrollTo(0, 0));
    const mobile = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      scroll: document.documentElement.scrollWidth,
      groups: document.querySelectorAll("[data-field-group]").length,
      addMenus: [...document.querySelectorAll(".red-field-add")].filter((x) => x.getBoundingClientRect().width > 0).length,
      overflowTags: [...document.querySelectorAll(".red-field-tags")].some((x) => x.scrollWidth > x.clientWidth + 1),
    }));
    ok(mobile.viewport === 375 && mobile.scroll === 375, "375 宽没有页面横向溢出", JSON.stringify(mobile));
    ok(mobile.groups === 3 && mobile.addMenus === 2 && !mobile.overflowTags, "375 宽三组信息和两个添加菜单都完整显示");
    await page.evaluate(() => document.querySelector("[data-field-group]")?.scrollIntoView({ block: "center" }));
    await sleep(120);
    await shot("04-basics-375");
    await page.setViewport({ width: 1440, height: 960 });
    await sleep(180);
  }
  await shot("01-collapsed");

  /* ======================================================================
     二、摘要行
     防的是：把部门、城市、学位和时间格里的成绩排名全塞进一行，最后只能拿省略号
     截断。期望值在页内用 parseResume 现算，不在这里抄一份——抄一份就只能证明
     两份抄的一样。
     ====================================================================== */
  at("二、收起态的摘要行");
  const want = await run(({ doc, mods }, { text }) => {
    const d = doc.parseResume(text);
    const out = {};
    for (const s of d.sections) {
      if (!s.entries.length) continue;
      out[s.title] = s.entries.map((e) => ({ name: e.head, sum: mods.summaryOf(e) }));
    }
    return out;
  }, { text: FIXTURE });

  for (const [title, list] of Object.entries(want)) {
    const got = await cards(title);
    const same = got && got.length === list.length && got.every((g, i) => g.name === list[i].name && g.sum === list[i].sum);
    ok(same, `「${title}」的收起卡文字对得上`, got ? got.map((g) => `${g.name}／${g.sum}`).join("｜") : "没找到这个模块");
  }
  {
    const concise = await run(({ mods }) =>
      mods.summaryOf({
        role: "语言学/商业分析",
        dept: "本科",
        city: "云州",
        meta: "2020.08 - 2024.05 GPA：87.25/100，专业排名 7/80",
      })
    );
    ok(
      concise === "语言学/商业分析 ｜ 2020.08 - 2024.05",
      "摘要只保留专业／职位与时间区间，成绩、排名、学位和城市不混进来",
      concise
    );
  }
  {
    /* 荣誉那一条的第二格是颁发方，它就是这一类型的角色格；后面只接时间区间。 */
    const honor = (await cards("荣誉奖项"))[0];
    ok(honor.sum === "远屿大学 ｜ 2020.09 - 2021.06", "空的格子跳过，分隔符不重复", honor.sum);
  }
  {
    await page.setViewport({ width: 375, height: 812 });
    await sleep(150);
    const narrow = await page.evaluate(() => {
      const el = document.querySelector('[data-mod-title="教育经历"] .red-sum-m');
      const css = getComputedStyle(el);
      const lineHeight = Number.parseFloat(css.lineHeight);
      const rect = el.getBoundingClientRect();
      return {
        lines: Math.round(rect.height / lineHeight),
        available: el.clientWidth,
        content: el.scrollWidth,
        overflow: css.textOverflow,
        whiteSpace: css.whiteSpace,
      };
    });
    ok(
      narrow.lines <= 2 && narrow.content <= narrow.available + 1,
      "375 宽时摘要最多两行，内容没有横向溢出",
      JSON.stringify(narrow)
    );
    ok(narrow.overflow !== "ellipsis" && narrow.whiteSpace === "normal", "窄屏摘要不再使用省略号", JSON.stringify(narrow));
    await page.setViewport({ width: 1440, height: 960 });
    await sleep(150);
  }

  /* ======================================================================
     三、按类型分的字段集
     防的是：字段集回到「一种通用条目」——教育经历问「所在部门」、工作经历问
     「学位」。位序不变、只换标签这件事由第九组（一字不差）把关。
     ====================================================================== */
  at("三、九种类型各露各的格子");
  const labelsOf = async (title) => {
    await toggleCard(title, 0);
    await sleep(120);
    const c = (await cards(title))[0];
    return c;
  };
  {
    const edu = await labelsOf("教育经历");
    ok(edu.open, "点一下就展开了");
    ok(edu.labels.includes("专业") && edu.labels.includes("学位"), "教育经历露的是「专业」「学位」", edu.labels.join("／"));
    ok(!edu.labels.includes("所在部门"), "教育经历不问「所在部门」");
    ok(edu.cells.join(",") === "head,role,dept,city,meta", "五格位序仍然是名称｜角色｜部门｜城市｜时间", edu.cells.join(","));
    await shot("02-expanded-edu");
    await toggleCard("教育经历", 0);
  }
  {
    const work = await labelsOf("工作经历");
    ok(work.labels.includes("所在部门") && !work.labels.includes("学位"), "工作经历有「所在部门」、没有「学位」", work.labels.join("／"));
    ok(work.labels.includes("职位名称"), "第二格叫「职位名称」");
    await toggleCard("工作经历", 0);
  }
  {
    const it = await labelsOf("实习经历");
    ok(it.labels.includes("实习职位"), "实习经历是独立一类，第二格叫「实习职位」", it.labels.join("／"));
    await toggleCard("实习经历", 0);
  }
  {
    const pj = await labelsOf("项目经历");
    ok(pj.labels.includes("项目名称") && pj.labels.includes("所属团队"), "项目经历的标签", pj.labels.join("／"));
    await toggleCard("项目经历", 0);
  }
  {
    const cp = await labelsOf("校园经历");
    ok(cp.labels.includes("组织或活动名称"), "校园经历的标签", cp.labels.join("／"));
    await toggleCard("校园经历", 0);
  }
  {
    const aw = await labelsOf("荣誉奖项");
    ok(aw.cells.join(",") === "head,role,meta", "荣誉奖项只露三格（名称、颁发方、时间）", aw.cells.join(","));
    ok(aw.labels.includes("颁发方") && !aw.labels.includes("所在城市"), "第二格叫「颁发方」，城市不出现", aw.labels.join("／"));
    await toggleCard("荣誉奖项", 0);
  }

  /* ======================================================================
     四、通用兜底
     防的是：为了让分类看着整齐，把「标题不在词表里」的那条路砍掉。用户自己起的
     模块名（「开源与社区」）是我们比超级简历强的地方，它必须五格齐全。
     ====================================================================== */
  at("四、词表外的模块名仍然五格齐全");
  {
    const g = await labelsOf("开源与社区");
    ok(g.cells.join(",") === "head,role,dept,city,meta", "通用类型五格齐全", g.cells.join(","));
    ok(
      ["名称", "你的角色", "所在部门", "所在城市", "时间"].every((x) => g.labels.includes(x)),
      "通用类型的标签是那五个",
      g.labels.join("／")
    );
    await shot("03-expanded-generic");
    await toggleCard("开源与社区", 0);
  }

  /* ======================================================================
     五、没有条目的那两类
     防的是：给没有条目的模块画一个空的条目位，再配一颗「添加一段」——技能和
     自我评价在主档里本来就是一块散行（DocSection.loose）。
     ====================================================================== */
  at("五、技能证书与自我评价没有条目");
  {
    const noEnt = await page.evaluate(() =>
      ["专业技能", "自我评价"].map((t) => {
        const m = document.querySelector(`[data-mod-title="${t}"]`);
        return {
          t,
          add: !!m.querySelector("[data-add]"),
          ents: m.querySelectorAll(".red-entry").length,
          loose: !!m.querySelector(".red-lines"),
        };
      })
    );
    for (const x of noEnt) {
      ok(!x.add, `「${x.t}」不出「添加一段」按钮`);
      ok(x.ents === 0, `「${x.t}」不画空的条目区`);
      ok(x.loose, `「${x.t}」的正文框还在（这一块的内容全在散行里）`);
    }
    const withAdd = await page.evaluate(
      () => document.querySelector('[data-mod-title="工作经历"] [data-add]').innerText.trim()
    );
    ok(withAdd === "添加一段工作经历", "有条目的类型，添加按钮的文案跟类型走", withAdd);
  }

  /* ======================================================================
     六、富文本工具条
     防的是：这一排（编号列表、缩进、对齐、清除格式）是上一轮刚做好的，
     重构信息架构时最容易顺手弄丢。
     ====================================================================== */
  at("六、要点框上那排格式按钮还在");
  {
    /* 已经用过旧版的人，本机会保存 sidebar=mod+b。只改默认值救不了这批用户；
       用真实刷新验证读档迁移，确保 ⌘B 回到编辑器、侧栏改用 ⌘\\。 */
    await page.evaluate(() =>
      localStorage.setItem("gr_keys", JSON.stringify({ sidebar: "mod+b", palette: "mod+k" }))
    );
    await page.reload({ waitUntil: "networkidle2" });
    await page.waitForSelector(".red .red-sec", { timeout: 15000 });
    const migratedSidebar = await page.evaluate(() => JSON.parse(localStorage.getItem("gr_keys") ?? "{}").sidebar);
    ok(migratedSidebar === "mod+\\", "旧版侧栏 ⌘B 配置会自动迁移到 ⌘\\", migratedSidebar);
    await boot();
    await toggleCard("工作经历", 0);
    await sleep(150);
    const tb = await page.evaluate(() => {
      const bar = document.querySelector('[data-mod-title="工作经历"] .red-lt');
      if (!bar) return null;
      return [...bar.querySelectorAll(".red-ltb")].map((b) => b.getAttribute("aria-label"));
    });
    ok(!!tb && tb.length === 11, `十一颗按钮都在（${tb ? tb.length : 0}）`, tb ? tb.join("／") : "");
    ok(tb?.includes("粗体"), "「粗体」还在");
    ok(tb?.includes("斜体"), "「斜体」还在");
    ok(tb?.includes("添加或编辑链接"), "「添加或编辑链接」还在");
    for (const x of ["编号列表", "增加缩进", "居中", "清除格式"]) ok(!!tb && tb.includes(x), `「${x}」还在`);
    /* 按下有状态：点一下编号列表，那颗按钮要进 is-on。
       按下态是跟着光标走的（选区盖到的那几行都已经是这个格式，按钮才算按下），
       所以要先把选区放好，再等一帧让 React 重画。 */
    /* 放选区和按按钮要分两步：按钮的作用范围是「选区盖到的那几行」，那份状态得先
       让 React 收到。挤在同一个任务里点下去，按钮按的是旧选区、判断用的是新选区，
       验出来的假象是「按了没反应」。 */
    await page.evaluate(() => {
      const editor = document.querySelector('[data-mod-title="工作经历"] [data-line-input]');
      editor.focus();
      const range = document.createRange();
      range.selectNodeContents(editor);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      document.dispatchEvent(new Event("selectionchange", { bubbles: true }));
    });
    await sleep(150);
    await page.evaluate(() => {
      [...document.querySelectorAll('[data-mod-title="工作经历"] .red-lt .red-ltb')]
        .find((x) => x.getAttribute("aria-label") === "编号列表")
        .click();
    });
    await sleep(250);
    const pressed = await page.evaluate(() => {
      const b = [...document.querySelectorAll('[data-mod-title="工作经历"] .red-lt .red-ltb')].find(
        (x) => x.getAttribute("aria-label") === "编号列表"
      );
      return { on: b.classList.contains("is-on"), pressed: b.getAttribute("aria-pressed") };
    });
    ok(pressed.on && pressed.pressed === "true", "点了编号列表，按钮进按下态", JSON.stringify(pressed));

    /* 不能只数按钮。真实选区必须能写回主档，并由纸面渲染成语义化节点。 */
    await boot();
    await toggleCard("工作经历", 0);
    await sleep(150);
    const selectNeedle = async (row, needle) => {
      const found = await page.evaluate(
        ({ row, needle }) => {
          const editor = document.querySelectorAll('[data-mod-title="工作经历"] [data-line-input]')[row];
          const text = editor.textContent ?? "";
          const start = text.indexOf(needle);
          if (start < 0) return false;
          editor.focus();
          const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
          let left = start;
          let node = walker.nextNode();
          while (node && left > (node.textContent?.length ?? 0)) {
            left -= node.textContent?.length ?? 0;
            node = walker.nextNode();
          }
          if (!node) return false;
          const range = document.createRange();
          range.setStart(node, left);
          range.collapse(true);
          const selection = window.getSelection();
          selection.removeAllRanges();
          selection.addRange(range);
          return true;
        },
        { row, needle }
      );
      if (!found) return false;
      /* 真实键盘选区会触发 React 的 selectionchange 链；只在 evaluate 里改 DOM
         selectionStart 会绕过这条链，验不到用户真实点击后的状态。 */
      await page.keyboard.down("Shift");
      for (let i = 0; i < needle.length; i += 1) await page.keyboard.press("ArrowRight");
      await page.keyboard.up("Shift");
      return true;
    };
    const clickFormat = (label) =>
      page.evaluate((label) => {
        const button = [...document.querySelectorAll('[data-mod-title="工作经历"] .red-lt .red-ltb')].find(
          (x) => x.getAttribute("aria-label") === label
        );
        button?.click();
        return Boolean(button);
      }, label);

    ok(await selectNeedle(0, "用户增长"), "加粗前能锁定真实文本选区");
    await sleep(80);
    const railBeforeBold = await page.$eval(".rail", (rail) => rail.className);
    await primaryShortcut("b");
    const railAfterBold = await page.$eval(".rail", (rail) => rail.className);
    ok(railAfterBold === railBeforeBold, "编辑器内 ⌘B 不再折叠左侧栏", `${railBeforeBold} → ${railAfterBold}`);
    ok(await page.$('[data-mod-title="工作经历"] [data-line-input] strong'), "⌘B 直接在编辑区显示粗体");
    await sleep(160);
    ok(await selectNeedle(0, "产品规划"), "斜体前能锁定真实文本选区");
    await sleep(80);
    ok(await clickFormat("斜体"), "斜体按钮可操作");
    await sleep(160);
    ok(await selectNeedle(1, "数据看板"), "链接前能锁定真实文本选区");
    await sleep(80);
    ok(await clickFormat("添加或编辑链接"), "链接编辑器可打开");
    await page.waitForSelector(".red-link-pop", { timeout: 3000 });
    const linkPopover = await page.evaluate(() => {
      const pop = document.querySelector(".red-link-pop");
      return {
        radius: parseFloat(getComputedStyle(pop).borderRadius),
        strayShortcut: pop.textContent.includes("⌘K"),
      };
    });
    ok(linkPopover.radius === 16, "链接浮层使用面板级圆角", `${linkPopover.radius}px`);
    ok(!linkPopover.strayShortcut, "链接浮层不重复显示难以理解的快捷键字样");
    await page.type('.red-link-pop input[inputmode="url"]', "https://example.com/case");
    await page.click(".red-link-pop .red-link-apply");
    await sleep(220);
    const rich = await page.evaluate(() => ({
      rows: [...document.querySelectorAll('[data-mod-title="工作经历"] [data-line-input]')].map(
        (x) => x.dataset.markdownSource ?? ""
      ),
      editorText: document.querySelector('[data-mod-title="工作经历"] [data-line-input]')?.textContent ?? "",
      editorStrong: document.querySelector('[data-mod-title="工作经历"] [data-line-input] strong')?.textContent ?? "",
      editorEm: document.querySelector('[data-mod-title="工作经历"] [data-line-input] em')?.textContent ?? "",
      editorStrongWeight: (() => {
        const node = document.querySelector('[data-mod-title="工作经历"] [data-line-input] strong');
        return node ? Number.parseInt(getComputedStyle(node).fontWeight, 10) : 0;
      })(),
      editorEmStyle: (() => {
        const node = document.querySelector('[data-mod-title="工作经历"] [data-line-input] em');
        return node ? getComputedStyle(node).fontStyle : "";
      })(),
      strong: document.querySelector(".sheet-bullets strong")?.textContent ?? "",
      em: document.querySelector(".sheet-bullets em")?.textContent ?? "",
      linkText: document.querySelector('.sheet-bullets a[href="https://example.com/case"]')?.textContent ?? "",
      linkStyle: (() => {
        const link = document.querySelector('.sheet-bullets a[href="https://example.com/case"]');
        const sheet = link?.closest(".sheet");
        if (!link || !sheet) return null;
        const css = getComputedStyle(link);
        return {
          color: css.color,
          sheetColor: getComputedStyle(sheet).color,
          decoration: css.textDecorationLine,
          underlineColor: css.textDecorationColor,
        };
      })(),
    }));
    ok(rich.rows[0]?.includes("**用户增长**"), "粗体标记写回正文", rich.rows[0]);
    ok(rich.rows[0]?.includes("*产品规划*"), "斜体标记写回正文", rich.rows[0]);
    ok(rich.rows[1]?.includes("[数据看板](https://example.com/case)"), "超链接写回正文", rich.rows[1]);
    ok(!rich.editorText.includes("**"), "编辑区不再暴露 Markdown 星号", rich.editorText);
    ok(rich.editorStrong === "用户增长", "编辑区直接预览粗体", rich.editorStrong);
    ok(rich.editorEm === "产品规划", "编辑区直接预览斜体", rich.editorEm);
    ok(rich.editorStrongWeight >= 600, "编辑区粗体的最终计算字重确实变粗", String(rich.editorStrongWeight));
    ok(rich.editorEmStyle === "italic", "编辑区斜体的最终计算字形确实倾斜", rich.editorEmStyle);
    ok(rich.strong === "用户增长", "纸面用 strong 渲染粗体", rich.strong);
    ok(rich.em === "产品规划", "纸面用 em 渲染斜体", rich.em);
    ok(rich.linkText === "数据看板", "纸面生成可点击链接", rich.linkText);
    ok(rich.linkStyle?.color !== rich.linkStyle?.sheetColor, "纸面链接与普通正文有克制的色彩差异", rich.linkStyle?.color);
    ok(rich.linkStyle?.decoration.includes("underline"), "纸面链接保留细下划线，黑白输出仍可辨识");
    ok(rich.linkStyle?.underlineColor !== rich.linkStyle?.sheetColor, "链接下划线使用独立的低饱和色", rich.linkStyle?.underlineColor);

    /* 坐标只在页内计算，选区本身必须由真鼠标按下、拖动、松开产生。直接塞 Range
       会绕过 pointer/selectionchange 链，无法证明用户实际拖得过段落边界。 */
    await page.evaluate(() =>
      document.querySelector('[data-mod-title="工作经历"] [data-rich-document]')?.scrollIntoView({ block: "center" })
    );
    await sleep(100);
    const crossDrag = await page.evaluate(() => {
      const lines = [...document.querySelectorAll('[data-mod-title="工作经历"] [data-line-input]')];
      const clientPoint = (root, offset, edge) => {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let left = offset;
        let node = walker.nextNode();
        while (node && left > (node.textContent?.length ?? 0)) {
          left -= node.textContent?.length ?? 0;
          node = walker.nextNode();
        }
        if (!node) return null;
        const range = document.createRange();
        const start = Math.min(left, Math.max(0, node.textContent.length - 1));
        const end = Math.min(node.textContent.length, start + 1);
        range.setStart(node, start);
        range.setEnd(node, end);
        const rect = range.getBoundingClientRect();
        return { x: edge === "end" ? rect.right - 1 : rect.left + 1, y: rect.top + rect.height / 2 };
      };
      const first = lines[0];
      const second = lines[1];
      if (!first || !second) return null;
      return {
        start: clientPoint(first, Math.max(0, first.textContent.length - 5), "start"),
        end: clientPoint(second, Math.min(4, second.textContent.length), "end"),
      };
    });
    if (crossDrag?.start && crossDrag?.end) {
      await page.mouse.move(crossDrag.start.x, crossDrag.start.y);
      await page.mouse.down();
      await page.mouse.move(crossDrag.end.x, crossDrag.end.y, { steps: 18 });
      await page.mouse.up();
      await sleep(120);
    }
    const crossSelection = await page.evaluate(() => {
      const selection = window.getSelection();
      const rowOf = (node) => (node instanceof Element ? node : node?.parentElement)?.closest("[data-line-input]")?.dataset.lineInput;
      return {
        text: selection?.toString() ?? "",
        anchor: rowOf(selection?.anchorNode),
        focus: rowOf(selection?.focusNode),
      };
    });
    ok(
      crossSelection?.anchor === "0" && crossSelection?.focus === "1" && crossSelection.text.length >= 8,
      "鼠标选区可以连续跨过两个段落",
      JSON.stringify(crossSelection)
    );
    await primaryShortcut("b");
    await sleep(180);
    const crossBold = await page.evaluate(() => {
      const lines = document.querySelectorAll('[data-mod-title="工作经历"] [data-line-input]');
      return {
        first: [...lines[0].querySelectorAll("strong")].at(-1)?.textContent ?? "",
        second: [...lines[1].querySelectorAll("strong")].map((node) => node.textContent ?? "").join(""),
      };
    });
    ok(
      crossBold.first.includes("四成二") && crossBold.second.includes("主导数据"),
      "跨段落选区可以一次应用粗体，两段都立即所见即所得",
      JSON.stringify(crossBold)
    );
    await primaryShortcut("b");
    await sleep(180);
    const crossUnbold = await page.evaluate(() => {
      const lines = document.querySelectorAll('[data-mod-title="工作经历"] [data-line-input]');
      return {
        first: lines[0].dataset.markdownSource ?? "",
        second: lines[1].dataset.markdownSource ?? "",
      };
    });
    ok(
      !crossUnbold.first.includes("**四成二。**")
        && !crossUnbold.second.includes("**主导**")
        && !crossUnbold.second.includes("[**数据**"),
      "同一个跨段落选区再按一次粗体可以完整撤掉，不破坏链接",
      JSON.stringify(crossUnbold)
    );

    await page.evaluate(() => {
      const line = document.querySelector('[data-mod-title="工作经历"] [data-line-input="0"]');
      const host = line?.closest('[data-rich-document]');
      const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode();
      let last = node;
      while (node) {
        last = node;
        node = walker.nextNode();
      }
      if (!host || !last) return;
      host.focus();
      const range = document.createRange();
      range.setStart(last, last.textContent.length);
      range.collapse(true);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    });
    await page.keyboard.press("ArrowRight");
    const caretRow = await page.evaluate(() => {
      const node = window.getSelection()?.focusNode;
      return (node instanceof Element ? node : node?.parentElement)?.closest("[data-line-input]")?.dataset.lineInput ?? "";
    });
    ok(caretRow === "1", "光标按右方向键可以从上一段进入下一段", caretRow);

    await page.keyboard.press("ArrowLeft");
    const caretBackRow = await page.evaluate(() => {
      const node = window.getSelection()?.focusNode;
      return (node instanceof Element ? node : node?.parentElement)?.closest("[data-line-input]")?.dataset.lineInput ?? "";
    });
    ok(caretBackRow === "0", "光标按左方向键可以从下一段回到上一段", caretBackRow);

    await page.evaluate(() => {
      const link = document.querySelector('[data-mod-title="工作经历"] [data-line-input="1"] .red-inline-link');
      const host = link?.closest('[data-rich-document]');
      const node = link?.lastChild;
      if (!host || !node) return;
      host.focus();
      const range = document.createRange();
      range.setStart(node, node.textContent.length);
      range.collapse(true);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    });
    await page.keyboard.press("Space");
    await sleep(100);
    await page.keyboard.type("后续");
    await sleep(180);
    const linkExit = await page.evaluate(() => {
      const row = document.querySelector('[data-mod-title="工作经历"] [data-line-input="1"]');
      return {
        source: row?.dataset.markdownSource ?? "",
        link: row?.querySelector(".red-inline-link")?.textContent ?? "",
        text: row?.textContent ?? "",
      };
    });
    ok(
      linkExit.source.includes("](https://example.com/case) 后续")
        && linkExit.link === "数据看板"
        && linkExit.text.includes("数据看板 后续"),
      "链接末尾输入空格会退出链接，后续文字恢复普通样式",
      JSON.stringify(linkExit)
    );

    const placeCaretAtLineEnd = (row = "0") =>
      page.evaluate((row) => {
        const line = document.querySelector(`[data-mod-title="工作经历"] [data-line-input="${row}"]`);
        const host = line?.closest('[data-rich-document]');
        if (!line || !host) return false;
        const range = document.createRange();
        range.selectNodeContents(line);
        range.collapse(false);
        const selection = window.getSelection();
        host.focus();
        selection.removeAllRanges();
        selection.addRange(range);
        return true;
      }, row);
    const workLineSource = () =>
      page.$eval('[data-mod-title="工作经历"] [data-line-input="0"]', (line) => line.dataset.markdownSource ?? "");

    /* contenteditable 的浏览器历史和工作室 50 步历史只能有一个所有者。停够 700ms
       制造独立快照，再用真实快捷键证明一次按键只退一步、重做也只进一步。 */
    await sleep(760);
    ok(await placeCaretAtLineEnd(), "单一撤销栈测试能把光标放到正文末尾");
    const undoBefore = await workLineSource();
    const undoToken = "单栈撤销验证";
    await page.keyboard.type(undoToken);
    await sleep(180);
    const undoEdited = await workLineSource();
    ok(undoEdited === undoBefore + undoToken, "真实键盘输入形成一份工作室历史快照");
    await primaryShortcut("z");
    await sleep(220);
    const undoneOnce = await workLineSource();
    ok(undoneOnce === undoBefore, "Cmd/Ctrl+Z 恰好撤销一次，没有与浏览器原生历史叠加", undoneOnce);
    await primaryShortcut("z", { shift: true });
    await sleep(220);
    const redoneOnce = await workLineSource();
    ok(redoneOnce === undoEdited, "Cmd/Ctrl+Shift+Z 恰好重做一次", redoneOnce);
    await primaryShortcut("z");
    await sleep(220);
    const historyBeforeInput = await page.evaluate(() => {
      const host = document.querySelector('[data-mod-title="工作经历"] [data-rich-document]');
      if (!host) return null;
      const undo = new InputEvent("beforeinput", { bubbles: true, cancelable: true, inputType: "historyUndo" });
      const redo = new InputEvent("beforeinput", { bubbles: true, cancelable: true, inputType: "historyRedo" });
      return { undoAllowed: host.dispatchEvent(undo), redoAllowed: host.dispatchEvent(redo) };
    });
    ok(
      historyBeforeInput?.undoAllowed === false && historyBeforeInput?.redoAllowed === false,
      "contenteditable 的 historyUndo/historyRedo 都被显式阻断，历史只归工作室",
      JSON.stringify(historyBeforeInput)
    );
    ok((await workLineSource()) === undoBefore, "阻断原生历史事件不会额外改动正文");

    /* 走 Chromium 的 IME 协议生成真实 composition 生命周期。候选期间 data source 必须
       保持不动，提交后只写入一次；否则中文输入会跳字、回行首或写进 Markdown 标记。 */
    await sleep(760);
    ok(await placeCaretAtLineEnd(), "IME 测试能把光标放到正文末尾");
    const imeBefore = await workLineSource();
    const imeToken = "候选提交验证";
    const cdp = await page.createCDPSession();
    await cdp.send("Input.imeSetComposition", {
      text: imeToken,
      selectionStart: imeToken.length,
      selectionEnd: imeToken.length,
    });
    await sleep(120);
    const imeDuring = await page.$eval('[data-mod-title="工作经历"] [data-line-input="0"]', (line) => ({
      source: line.dataset.markdownSource ?? "",
      text: line.textContent ?? "",
    }));
    ok(
      imeDuring.source === imeBefore && imeDuring.text.includes(imeToken),
      "中文候选阶段只保留浏览器临时组合态，不提前写回 Markdown",
      JSON.stringify(imeDuring)
    );
    await cdp.send("Input.insertText", { text: imeToken });
    await cdp.detach();
    await sleep(240);
    const imeAfter = await workLineSource();
    ok(
      imeAfter === imeBefore + imeToken && imeAfter.split(imeToken).length === 2,
      "中文 IME 提交后只写入一次且不破坏既有 Markdown",
      imeAfter
    );
    await primaryShortcut("z");
    await sleep(220);
    ok((await workLineSource()) === imeBefore, "IME 提交进入同一工作室历史并可一步撤销");

    /* 浏览器曾在“格式化后清空正文”时留下空 strong/em，序列化成一串星号。直接
       制造同样的 input 事件：编辑器应当把格式符垃圾修复为空，而不是展示 Markdown。 */
    const summarySelector = '[data-mod-title="自我评价"] [data-line-input]';
    const summaryBefore = await page.$eval(summarySelector, (node) => node.textContent ?? "");
    const summarySourceBefore = await page.$eval(summarySelector, (node) => node.dataset.markdownSource ?? "");
    const summaryHtmlBefore = await page.$eval(summarySelector, (node) => node.innerHTML);

    /* 用户截图里的 `Produ****ct` / `Eng****lish` 来自折叠光标上的 B/I。这里必须走
       真实点击和真实快捷键，而不是直接注入坏 source：在三个光标位置乱点八次，
       原 DOM、主档 source 与纸面都必须一字不动，按钮也不能伪装成待输入格式。 */
    const placeSummaryCaret = async (offset) => {
      await page.click(summarySelector);
      await page.keyboard.press("Home");
      for (let i = 0; i < offset; i += 1) await page.keyboard.press("ArrowRight");
    };
    const clickSummaryFormat = async (label) => {
      const selector = await page.evaluate((label) => {
        const buttons = [...document.querySelectorAll('[data-mod-title="自我评价"] .red-lt .red-ltb')];
        const index = buttons.findIndex((button) => button.getAttribute("aria-label") === label);
        return index;
      }, label);
      if (selector < 0) return false;
      const buttons = await page.$$('[data-mod-title="自我评价"] .red-lt .red-ltb');
      await buttons[selector].click();
      return true;
    };
    ok(await placeSummaryCaret(5).then(() => true), "空选区格式回归能把光标放进正文");
    for (const label of ["粗体", "斜体", "粗体", "斜体"]) {
      ok(await clickSummaryFormat(label), `折叠光标可真实点击${label}按钮`);
    }
    await placeSummaryCaret(14);
    await primaryShortcut("b");
    await primaryShortcut("i");
    await primaryShortcut("b");
    await primaryShortcut("i");
    await placeSummaryCaret(Math.max(0, summaryBefore.length - 2));
    ok(await clickSummaryFormat("粗体"), "换到第三个光标位置仍可点击粗体按钮");
    ok(await clickSummaryFormat("斜体"), "换到第三个光标位置仍可点击斜体按钮");
    /* 再各点一次归零：上面的目标是验证任意位置反复切换不污染 source，后面的断言
       则明确从没有待输入格式的基线开始。 */
    ok(await clickSummaryFormat("粗体"), "第三个光标位置可关闭待输入粗体");
    ok(await clickSummaryFormat("斜体"), "第三个光标位置可关闭待输入斜体");
    await placeSummaryCaret(1);
    await sleep(180);
    const collapsedMarks = await page.evaluate((selector) => {
      const line = document.querySelector(selector);
      const section = line?.closest("[data-mod-title]");
      const sheetSection = [...document.querySelectorAll(".sheet-sec")].find(
        (node) => node.querySelector(".sheet-sec-title-text")?.textContent?.trim() === "自我评价"
      );
      const buttons = [...(section?.querySelectorAll(".red-lt .red-ltb") ?? [])]
        .filter((button) => ["粗体", "斜体"].includes(button.getAttribute("aria-label") ?? ""));
      return {
        text: line?.textContent ?? "",
        source: line?.getAttribute("data-markdown-source") ?? "",
        html: line?.innerHTML ?? "",
        pressed: buttons.map((button) => button.getAttribute("aria-pressed")),
        paperText: sheetSection?.textContent ?? "",
        paperMarks: sheetSection?.querySelectorAll("strong, em").length ?? -1,
      };
    }, summarySelector);
    ok(collapsedMarks.text === summaryBefore, "空选区乱点 B/I 后编辑框正文一字不变", collapsedMarks.text);
    ok(collapsedMarks.source === summarySourceBefore, "空选区乱点 B/I 不写入任何 Markdown 星号", collapsedMarks.source);
    ok(collapsedMarks.html === summaryHtmlBefore, "空选区乱点 B/I 不制造空 strong/em DOM", collapsedMarks.html);
    ok(collapsedMarks.pressed.every((state) => state === "false"), "空选区按钮不伪装成待输入格式", JSON.stringify(collapsedMarks.pressed));
    ok(!collapsedMarks.paperText.includes("*") && collapsedMarks.paperMarks === 0, "纸面没有星号或错误粗斜体", collapsedMarks.paperText);

    /* 折叠光标仍然要支持常规富文本语义：B 只设置待输入状态，不动正文；真正输入
       X 后才写成 **X**。再次关闭 B 后输入 Y，Y 必须回到普通正文。 */
    await placeSummaryCaret(5);
    await sleep(100);
    ok(await clickSummaryFormat("粗体"), "折叠光标可以打开待输入粗体");
    await sleep(100);
    const pendingBold = await page.evaluate((selector) => {
      const line = document.querySelector(selector);
      const button = [...document.querySelectorAll('[data-mod-title="自我评价"] .red-lt .red-ltb')]
        .find((item) => item.getAttribute("aria-label") === "粗体");
      return {
        source: line?.getAttribute("data-markdown-source") ?? "",
        html: line?.innerHTML ?? "",
        pressed: button?.getAttribute("aria-pressed") ?? "missing",
      };
    }, summarySelector);
    ok(
      pendingBold.source === summarySourceBefore
        && pendingBold.html === summaryHtmlBefore
        && pendingBold.pressed === "true",
      "待输入粗体只存在编辑状态，不提前写入空节点或星号",
      JSON.stringify(pendingBold)
    );
    await page.keyboard.type("X");
    await sleep(180);
    ok(await clickSummaryFormat("粗体"), "输入粗体字符后可以关闭待输入粗体");
    await page.keyboard.type("Y");
    await sleep(180);
    const typedMarks = await page.evaluate((selector) => {
      const line = document.querySelector(selector);
      const sheetSection = [...document.querySelectorAll(".sheet-sec")].find(
        (node) => node.querySelector(".sheet-sec-title-text")?.textContent?.trim() === "自我评价"
      );
      return {
        text: line?.textContent ?? "",
        source: line?.getAttribute("data-markdown-source") ?? "",
        paperText: sheetSection?.textContent ?? "",
        strongText: [...(sheetSection?.querySelectorAll("strong") ?? [])].map((node) => node.textContent).join(""),
      };
    }, summarySelector);
    ok(typedMarks.text === `${summaryBefore.slice(0, 5)}XY${summaryBefore.slice(5)}`, "折叠光标输入不会丢字或挪位", typedMarks.text);
    ok(
      typedMarks.source === `${summarySourceBefore.slice(0, 5)}**X**Y${summarySourceBefore.slice(5)}`
        && !typedMarks.source.includes("****"),
      "只有真实输入的 X 被加粗，Y 恢复普通且 source 没有空标记",
      typedMarks.source
    );
    ok(typedMarks.paperText.includes("XY") && typedMarks.strongText === "X", "纸面只加粗 X，不暴露 Markdown 标记", JSON.stringify(typedMarks));

    await page.$eval(summarySelector, (node) => {
      node.replaceChildren(document.createTextNode("*******"));
      node.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: "*******" }));
    });
    await sleep(180);
    const orphan = await page.$eval(summarySelector, (node) => ({
      text: node.textContent ?? "",
      source: node.getAttribute("data-markdown-source") ?? "",
    }));
    ok(orphan.text === "" && orphan.source === "", "孤立格式星号会立即清空并修正正文", JSON.stringify(orphan));
    const portfolioLine = "个人博客： ****http://ungetsu.net/";
    await page.$eval(summarySelector, (node, value) => {
      node.replaceChildren(document.createTextNode(value));
      node.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: value }));
    }, portfolioLine);
    await sleep(180);
    const emptyBoldBeforeLink = await page.$eval(summarySelector, (node) => ({
      text: node.textContent ?? "",
      source: node.getAttribute("data-markdown-source") ?? "",
      href: document.querySelector('.sheet a[href="http://ungetsu.net/"]')?.getAttribute("href") ?? "",
    }));
    ok(
      emptyBoldBeforeLink.text === "个人博客： http://ungetsu.net/"
        && emptyBoldBeforeLink.source === "个人博客： http://ungetsu.net/"
        && emptyBoldBeforeLink.href === "http://ungetsu.net/",
      "链接前的四个空加粗星号会立即清理，编辑器与纸面均保留真实链接",
      JSON.stringify(emptyBoldBeforeLink)
    );
    await page.$eval(summarySelector, (node, value) => {
      node.replaceChildren(document.createTextNode(value));
      node.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: value }));
    }, summaryBefore);
    await sleep(120);
    await shot("07-richtext-wysiwyg");
  }

  /* ======================================================================
     七、展开状态跨刷新
     防的是：展开状态只活在组件状态里——改到一半刷新一下，十几张卡全合上，
     还得从头找一遍自己刚才改到哪。
     ====================================================================== */
  at("单行全选后输入、删除与列表切换保持正文宽度");
  await boot();
  await toggleCard("项目经历", 0);
  {
    const rootSelector = '[data-mod-title="项目经历"] [data-line-input="0"]';
    const inspectLine = () => page.$eval(rootSelector, root => {
      const row = root.parentElement;
      const marker = getComputedStyle(row, "::before");
      return { text: root.textContent, width: root.getBoundingClientRect().width,
        rowWidth: row.getBoundingClientRect().width, marker: marker.display !== "none" && marker.content !== "none",
        number: row.dataset.lineMarker, className: row.className };
    });
    for (const nativeSelection of [false, true]) {
      await page.click(rootSelector);
      if (nativeSelection) {
        // 菜单“全选”可以包含整个编辑宿主；只设选区，节点删除由真实键盘输入完成。
        await page.$eval(rootSelector, root => {
          const range = document.createRange();
          range.selectNodeContents(root.closest('[data-rich-document]'));
          getSelection().removeAllRanges();
          getSelection().addRange(range);
        });
      } else {
        await primaryShortcut("a");
      }
      const text = nativeSelection ? "面向团队的产品实验平台，支持完整编辑。" : "A fictional product experiment platform.";
      await page.keyboard.type(text);
      await page.waitForFunction((selector, text) => document.querySelector(selector)?.textContent === text, {}, rootSelector, text);
      const state = await inspectLine();
      ok(state.width > state.rowWidth - 50 && state.marker,
        `${nativeSelection ? "原生宿主" : "键盘单行"}全选替换后正文保持整行宽度和列表标记`, JSON.stringify(state));
    }
    await primaryShortcut("a");
    await page.keyboard.press("Backspace");
    await page.keyboard.type("重新输入后仍然占用正常行宽。");
    for (const [label, expected] of [["编号列表", "ol"], ["项目符号", "ul"], ["项目符号", "none"], ["居中", "mid"], ["右对齐", "end"]]) {
      await page.click(`[data-mod-title="项目经历"] .red-ltb[aria-label="${label}"]`);
      const state = await inspectLine();
      ok(state.width > state.rowWidth - 50 && state.className.includes(`rl-${expected}`)
        && state.marker === ["ol", "ul"].includes(expected)
        && (expected !== "ol" || state.number === "1."),
        `全选删除再输入后${label}保持行宽和格式`, JSON.stringify(state));
    }
  }

  at("联系方式标签由用户填写，识别不删改成品文字");
  await boot();
  {
    const typeContact = async (selector, text) => {
      await page.focus(selector);
      await page.$eval(selector, input => input.select());
      await page.keyboard.type(text);
      await page.focus('[data-contact="phone"]');
    };
    const website = "https://portfolio.example.com/lin";
    await typeContact('[data-contact="other"]', `个人网站：${website}\nGithub: https://github.com/example`);
    for (const value of [`个人网站：${website}`, website, `Portfolio: ${website}`]) {
      if (value !== `个人网站：${website}`) await typeContact('[data-contact="site"]', value);
      await page.waitForFunction(value => document.querySelector('[data-contact="site"]')?.value === value, {}, value);
      for (const width of [1440, 390]) {
        await page.setViewport({ width, height: 960 });
        const state = await page.evaluate(website => {
          const contact = [...document.querySelectorAll('.sheet-contacts.is-secondary > span')]
            .find(el => el.querySelector('a')?.getAttribute('href') === website);
          return { text: contact?.textContent, href: contact?.querySelector('a')?.getAttribute('href') };
        }, website);
        ok(state.text === value && state.href === website,
          `${width}px 下网站标签按用户原文显示且链接不变`, JSON.stringify(state));
      }
    }
    await page.setViewport({ width: 1440, height: 960 });
    await shot("contact-label-user-choice");
  }

  at("七、展开与收起都记得住");
  await boot();
  await toggleCard("工作经历", 0);
  await sleep(200);
  await boot({ keepOpen: true });
  ok((await cards("工作经历"))[0].open, "展开一条、刷新，那一条仍然展开");
  ok(!(await cards("教育经历"))[0].open, "没动过的那些仍然收着");
  await toggleCard("工作经历", 0);
  await sleep(200);
  await boot({ keepOpen: true });
  ok(!(await cards("工作经历"))[0].open, "再点一下收起、刷新，仍然收着");
  {
    /* 模块整区也能收，同样记得住。身份用模块标题。 */
    await page.evaluate(() => document.querySelector('[data-mod-title="项目经历"] [data-modtoggle]').click());
    await sleep(200);
    const gone = await page.evaluate(
      () => document.querySelectorAll('[data-mod-title="项目经历"] .red-entry').length
    );
    ok(gone === 0, "收起整区之后，这一区的条目不再渲染");
    await boot({ keepOpen: true });
    const still = await page.evaluate(
      () => document.querySelectorAll('[data-mod-title="项目经历"] .red-entry').length
    );
    ok(still === 0, "刷新之后这一区仍然收着");
    await page.evaluate(() => document.querySelector('[data-mod-title="项目经历"] [data-modtoggle]').click());
    await sleep(150);
  }

  /* ======================================================================
     八、拖动之后仍然展开
     防的是：拿下标当身份。拖一条经历换个位置，展开状态就跟到别人身上去了——
     所以身份用 entryKey（内容指纹）。
     ====================================================================== */
  at("八、拖动不改变展开状态");
  await boot();
  await toggleCard("工作经历", 0);
  await sleep(150);
  {
    /* 基本信息现在会把常用联系方式和两组候选标签直接铺开，下面的模块不再保证一进屏
       就落在首个视口里。先把真实拖动区域滚进来，再取坐标；否则鼠标会被送到视口外，
       测到的是脚本没有碰到抓手。 */
    await page.evaluate(() =>
      document.querySelector('[data-mod-title="教育经历"]')?.scrollIntoView({ block: "center" })
    );
    await sleep(150);
    /* 工作经历那一段拖到教育经历里去。走真鼠标：抓手听的是指针事件。 */
    const box = await page.evaluate(() => {
      const g = document.querySelector('[data-mod-title="工作经历"] .red-entry .red-grip');
      const r = g.getBoundingClientRect();
      const tgt = document.querySelector('[data-mod-title="教育经历"] .red-entry').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, ty: tgt.top + 4 };
    });
    await page.mouse.move(box.x, box.y);
    await page.mouse.down();
    await page.mouse.move(box.x, box.ty, { steps: 12 });
    await page.mouse.up();
    await sleep(250);
    const edu = await cards("教育经历");
    const moved = edu.find((c) => c.name.includes("星澜科技"));
    ok(!!moved, "那一条真的挪到了另一个模块里", edu.map((c) => c.name).join("｜"));
    ok(!!moved && moved.open, "挪完之后它仍然是展开的");
  }

  /* ======================================================================
     九、一个字都不许丢
     这一条是硬要求：重构的是界面，不是文本。走一遍编辑器（全部展开、收起再展开
     一个模块）再按工作室那颗保存存回去，存出来的正文必须与「解析再序列化」逐字
     相等，解析出来的结构也必须与原来完全一致。
     ====================================================================== */
  at("九、同一份主档，走一遍编辑器再存回来，一个字不差");
  await boot();
  /* 一口气把所有卡都点开。这一下顺带验了另一件事：同一个任务里连点几个开关会被
     React 批到一起，改法不给函数的话最后只剩一个生效——那种实现下面这条会挂。 */
  await page.evaluate(() => {
    for (const b of document.querySelectorAll("[data-enttoggle]")) b.click();
  });
  await sleep(400);
  {
    const n = await page.evaluate(() => ({
      all: document.querySelectorAll(".red-entry").length,
      open: document.querySelectorAll('.red-entry[data-open="1"]').length,
    }));
    ok(n.open === n.all && n.all > 0, "连点一排开关，每一张都开了（不互相覆盖）", `${n.open}/${n.all}`);
  }
  await page.evaluate(() => {
    const m = document.querySelector('[data-mod-title="校园经历"] [data-modtoggle]');
    m.click();
    m.click();
  });
  await sleep(200);
  await shot("04-expanded-all");
  /* 事务边界只在工作室顶栏那一层（保存 + 版本历史 + 取消）。条目卡上再加一颗保存，
     就是同一件事有两个提交点，而两颗按钮的语义还不一样——超级简历那套「每条一颗
     保存 + 换卡自动存 + 离开被拦」是他们直改服务端文档的代价，不是它的优点。
     这一条要在点保存**之前**验：保存完视图会切到排版稿，编辑器就不在页面上了。 */
  ok(
    await page.evaluate(() => {
      const btns = [...document.querySelectorAll(".red-entry button")];
      return btns.length > 0 && !btns.some((b) => b.innerText.trim() === "保存");
    }),
    "条目卡上没有第二颗保存按钮（事务边界只有工作室那一层）"
  );
  /* 只展开/收起卡片不会修改简历正文，保存按钮理应保持隐藏。输入一个字符再删掉，
     最终正文仍与夹具相同，但编辑器确实经历了一次真实修改，可以检验完整保存链路。 */
  const roundTripInput = await page.$('[data-cell$=":head"]');
  if (roundTripInput) {
    await roundTripInput.click();
    await page.keyboard.press("End");
    await page.keyboard.type("临");
    await page.keyboard.press("Backspace");
    await sleep(120);
  }
  const saveClicked = await page.evaluate(() => {
    const b = [...document.querySelectorAll(".studio-bar button, .doc-head-acts button, button")].find(
      (x) => x.innerText.trim() === "保存"
    );
    if (!b) return false;
    b.click();
    return true;
  });
  ok(saveClicked, "工作室顶栏那颗保存点得到");
  await sleep(500);
  const same = await run(({ doc, ser, store }, { text }) => {
    const raw = localStorage.getItem("gr_workspace");
    const saved = store.currentResumeText(JSON.parse(raw));
    const want = ser.serializeResume(doc.parseResume(text));
    const a = doc.parseResume(text);
    const b = doc.parseResume(saved);
    return { bytes: saved === want, deep: JSON.stringify(a) === JSON.stringify(b), savedLen: saved.length, wantLen: want.length };
  }, { text: FIXTURE });
  ok(same.bytes, "存回去的正文与「解析再序列化」逐字节相等", `${same.savedLen} / ${same.wantLen}`);
  ok(same.deep, "改前改后 parseResume 出来的结构完全一致（模块、条目四格、要点、行格式）");

  /* ======================================================================
     十、加一条
     防两件：新加的那条不自动展开（加完一片空白，人不知道该点哪儿）；
     以及新加的那条把已经展开的别人挤掉（我们不做全局单开手风琴）。
     ====================================================================== */
  at("十、加一条经历");
  await boot();
  await toggleCard("教育经历", 0);
  await sleep(150);
  await page.evaluate(() => document.querySelector('[data-mod-title="工作经历"] [data-add]').click());
  await sleep(250);
  {
    const work = await cards("工作经历");
    const fresh = work[work.length - 1];
    ok(work.length === 2 && fresh.open, "新加的那一条自动展开");
    ok(fresh.name === "未命名的一段经历", "名称空着时给的是灰的占位，不是一张空卡", fresh.name);
    const focused = await page.evaluate(() => document.activeElement?.dataset?.cell?.split(":")[2] ?? "");
    ok(focused === "head", "光标落在第一格里", focused);
    ok((await cards("教育经历"))[0].open, "别的模块那张展开的卡没有被挤掉（不做全局单开手风琴）");
  }

  /* ======================================================================
     十一、模块名：默认是文本，点了才变输入框
     防的是：回到「一列六个裸输入框」——那看着像一张表单，不像一份简历的骨架。
     顺带验改名之后收起状态跟着换钥匙（不然改一个字这一区自己弹开）。
     ====================================================================== */
  at("十一、模块名点了才变输入框");
  await boot();
  {
    const before = await page.evaluate(() => ({
      text: !!document.querySelector('[data-mod-title="项目经历"] .red-mod-t'),
      input: !!document.querySelector('[data-mod-title="项目经历"] .red-in-title'),
    }));
    ok(before.text && !before.input, "默认是文本，不是输入框");
    await page.evaluate(() => document.querySelector('[data-mod-title="项目经历"] [data-modtoggle]').click());
    await sleep(150);
    await page.evaluate(() => document.querySelector('[data-mod-title="项目经历"] .red-mod-t').click());
    await sleep(150);
    ok(
      await page.evaluate(() => !!document.querySelector('[data-mod-title="项目经历"] .red-in-title')),
      "点了名字就变成输入框"
    );
    await page.type('[data-mod-title="项目经历"] .red-in-title', "与作品");
    await sleep(200);
    const after = await page.evaluate(() => {
      const m = document.querySelector('[data-mod-title="项目经历与作品"]');
      return { renamed: !!m, ents: m ? m.querySelectorAll(".red-entry").length : -1 };
    });
    ok(after.renamed, "改的字落进了主档（模块标题就是它的身份）");
    ok(after.ents === 0, "改名之后这一区仍然收着（收起状态跟着换钥匙）", String(after.ents));
  }

  /* ======================================================================
     十二、时间只走年月选择
     防的是：时间格退回任意字符串输入；或者换了控件却吞掉旧格式、旧附注、至今状态，
     以及英文界面露中文。奖项的新条目是单月，既有奖项区间仍按区间打开。
     ====================================================================== */
  at("十二、时间只走年月选择");
  await boot();
  {
    const birth = await page.evaluate(() => ({
      tag: document.querySelector('[data-cell="birth"]')?.tagName ?? "",
      text: document.querySelector('[data-cell="birth"]')?.textContent?.trim() ?? "",
      nativeMonth: !!document.querySelector('#resume-field-birth[type="month"]'),
    }));
    ok(birth.tag === "BUTTON" && !birth.nativeMonth, "出生年月也使用统一控件，不再交给 Safari 原生 month 输入", JSON.stringify(birth));
    ok(birth.text.includes("Mar 1998"), "导入的英文出生年月保留规范空格", birth.text);
  }
  await page.click('[data-cell="birth"]');
  await sleep(100);
  {
    const birthPop = await page.evaluate(() => ({
      start: document.querySelector('.red-date-pop [data-date-part="start"]')?.dataset.dateValue ?? "",
      selectors: document.querySelectorAll(".red-date-pop .red-month-selects .sel").length,
      nativeMonths: document.querySelectorAll('.red-date-pop input[type="month"]').length,
    }));
    ok(
      birthPop.start === "1998-03" && birthPop.selectors === 2 && birthPop.nativeMonths === 0,
      "出生年月在 Safari 路径按年份和月份稳定还原",
      JSON.stringify(birthPop),
    );
  }
  await page.keyboard.press("Escape");
  await toggleCard("教育经历", 0);
  await sleep(150);
  {
    const base = await page.evaluate(() => {
      const mod = document.querySelector('[data-mod-title="教育经历"]');
      const meta = mod?.querySelector('[data-cell$=":meta"]');
      return {
        tag: meta?.tagName ?? "",
        type: meta?.getAttribute("type") ?? "",
        text: meta?.textContent?.trim() ?? "",
        freeInput: !!mod?.querySelector('input[data-cell$=":meta"]'),
      };
    });
    ok(base.tag === "BUTTON" && base.type === "button", "时间格是选择按钮，不是文本框", JSON.stringify(base));
    ok(!base.freeInput, "时间不能再手动输入格式字符串");
    ok(base.text.includes("2018.09") && base.text.includes("2021.06"), "旧区间原样显示", base.text);
  }
  await page.click('[data-mod-title="教育经历"] [data-cell$=":meta"]');
  await sleep(100);
  {
    const pop = await page.evaluate(() => ({
      nativeMonths: document.querySelectorAll('.red-date-pop input[type="month"]').length,
      selectors: document.querySelectorAll(".red-date-pop .red-month-selects .sel").length,
      icons: document.querySelectorAll(".red-date-pop .red-month-selects > svg").length,
      start: document.querySelector('.red-date-pop [data-date-part="start"]')?.dataset.dateValue ?? "",
      end: document.querySelector('.red-date-pop [data-date-part="end"]')?.dataset.dateValue ?? "",
      present: !!document.querySelector('.red-date-pop .sw'),
    }));
    ok(pop.nativeMonths === 0, "年月选择不依赖 Safari/Chrome 各自的原生月份控件", JSON.stringify(pop));
    ok(pop.selectors === 4 && pop.icons === 2 && pop.present, "区间弹层有完整的年月选择、统一图标和「至今」", JSON.stringify(pop));
    ok(pop.start === "2018-09" && pop.end === "2021-06", "旧文本正确还原为结构化年月", JSON.stringify(pop));
  }
  await checkDateGeometry("zh");
  await shot("05-date-popover-desktop");
  const chooseDateOption = async (part, column, label) => {
    await page.click(`.red-date-pop [data-date-part="${part}"] button.sel:nth-of-type(${column})`);
    await page.waitForSelector('.red-date-select-menu [role="menuitemradio"]');
    const found = await page.evaluate((wanted) => {
      const option = [...document.querySelectorAll('.red-date-select-menu [role="menuitemradio"]')]
        .find((item) => item.textContent?.trim() === wanted);
      option?.click();
      return !!option;
    }, label);
    ok(found, `年月菜单包含「${label}」`);
    await sleep(60);
  };
  const setMonth = async (part, value) => {
    const [year, month] = value.split("-");
    await chooseDateOption(part, 1, `${year} 年`);
    await chooseDateOption(part, 2, `${Number(month)} 月`);
  };
  await setMonth("start", "2023-07");
  await setMonth("end", "2024-08");
  await sleep(100);
  await page.evaluate(() => [...document.querySelectorAll(".red-date-pop button")].find((b) => b.innerText.trim() === "应用")?.click());
  await sleep(120);
  ok(
    await page.evaluate(() => document.querySelector('[data-mod-title="教育经历"] [data-cell$=":meta"]')?.innerText.trim() === "2023.07 – 2024.08"),
    "选中的年月按当前简历格式写回"
  );
  await page.click('[data-mod-title="教育经历"] [data-cell$=":meta"]');
  await page.click(".red-date-pop .sw");
  await sleep(80);
  {
    const state = await page.evaluate(() => ({
      disabled: [...document.querySelectorAll('.red-date-pop [data-date-part="end"] .sel')]
        .every((item) => item.disabled),
      checked: document.querySelector(".red-date-pop .sw")?.dataset.state ?? "",
    }));
    ok(state.disabled && state.checked === "checked", "选择「至今」后结束年月停用", JSON.stringify(state));
  }
  await page.evaluate(() => [...document.querySelectorAll(".red-date-pop button")].find((b) => b.innerText.trim() === "应用")?.click());
  await sleep(100);
  ok(
    await page.evaluate(() => document.querySelector('[data-mod-title="教育经历"] [data-cell$=":meta"]')?.innerText.trim() === "2023.07 – 至今"),
    "「至今」按简历正文语言写回"
  );
  await page.click('[data-mod-title="教育经历"] [data-cell$=":meta"]');
  await page.click(".red-date-pop .sw");
  await setMonth("start", "2025-02");
  await setMonth("end", "2024-01");
  await sleep(100);
  {
    const invalid = await page.evaluate(() => ({
      error: document.querySelector(".red-date-pop [role=alert]")?.textContent?.trim() ?? "",
      applyDisabled: [...document.querySelectorAll(".red-date-pop button")].find((b) => b.innerText.trim() === "应用")?.disabled ?? false,
    }));
    ok(invalid.error === "结束年月不能早于开始年月。", "结束年月早于开始年月时给出明确提示", invalid.error);
    ok(invalid.applyDisabled, "错误区间不能应用");
  }
  await page.keyboard.press("Escape");

  /* 新奖项默认单月；旧奖项若原本是区间，上面的解析器仍会保留区间形态。 */
  await page.evaluate(() => document.querySelector('[data-mod-title="荣誉奖项"] [data-add]')?.click());
  await sleep(150);
  await page.evaluate(() => {
    const items = document.querySelectorAll('[data-mod-title="荣誉奖项"] [data-cell$=":meta"]');
    items[items.length - 1]?.click();
  });
  await sleep(100);
  {
    const award = await page.evaluate(() => ({
      nativeMonths: document.querySelectorAll('.red-date-pop input[type="month"]').length,
      selectors: document.querySelectorAll(".red-date-pop .red-month-selects .sel").length,
      label: document.querySelector(".red-date-pop .red-date-part-label")?.textContent?.trim() ?? "",
      present: !!document.querySelector(".red-date-pop .sw"),
    }));
    ok(award.nativeMonths === 0 && award.selectors === 2 && !award.present, "新奖项只选择一个统一年月", JSON.stringify(award));
    ok(award.label === "获得年月", "奖项单月标签准确", award.label);
  }
  await page.keyboard.press("Escape");

  const pure = await run(({ date }) => {
    const old = "2023年4月 至今 · GPA 3.86/4.0";
    const parsed = date.parseResumePeriod(old);
    const changed = date.replaceResumePeriod(old, "2024年1月 – 至今");
    const cleared = date.replaceResumePeriod(old, "");
    const en = date.parseResumePeriod("Apr 2023 - Present");
    const safari = date.parseResumePeriod("2022/9/1 – 2026/7/1");
    const malformed = "2024.02 – 2024.060";
    const malformedParsed = date.parseResumePeriod(malformed);
    const normalizedMalformed = date.replaceResumePeriod(
      malformed,
      date.formatResumePeriod(malformedParsed, "2023.04", "zh", true),
    );
    const october = date.parseResumePeriod("2024.02 – 2024.10");
    const malformedOctober = date.parseResumePeriod("2024.02 – 2024.100");
    return {
      parsed,
      changed,
      cleared,
      en,
      safari,
      malformedParsed,
      normalizedMalformed,
      october,
      malformedOctober,
    };
  });
  ok(pure.parsed.start === "2023-04" && pure.parsed.present, "中文旧日期能还原", JSON.stringify(pure.parsed));
  ok(pure.changed === "2024年1月 – 至今 · GPA 3.86/4.0", "改时间不吞掉旧附注", pure.changed);
  ok(pure.cleared === "GPA 3.86/4.0", "移除时间只移除日期，附注仍在", pure.cleared);
  ok(pure.en.start === "2023-04" && pure.en.present, "英文月份与 Present 能还原", JSON.stringify(pure.en));
  ok(
    pure.safari.start === "2022-09" && pure.safari.end === "2026-07" && pure.safari.after === "",
    "Safari 留下的带日期文本会完整收敛为年月，不残留 /1",
    JSON.stringify(pure.safari),
  );
  ok(
    pure.malformedParsed.end === "2024-06"
      && pure.malformedParsed.after === ""
      && pure.normalizedMalformed === "2024.02 – 2024.06",
    "Safari 旧控件留下的 060 会归一为 06，不把尾零当补充说明",
    JSON.stringify({ parsed: pure.malformedParsed, normalized: pure.normalizedMalformed }),
  );
  ok(
    pure.october.end === "2024-10" && pure.malformedOctober.end === "2024-10",
    "正常 10 月与旧控件留下的 100 都解析为 10 月",
    JSON.stringify({ october: pure.october, malformedOctober: pure.malformedOctober }),
  );

  await boot({ lang: "en" });
  await toggleCard("教育经历", 0);
  await sleep(100);
  await page.click('[data-mod-title="教育经历"] [data-cell$=":meta"]');
  await checkDateGeometry("en");
  await sleep(100);
  {
    const en = await page.evaluate(() => ({
      parts: [...document.querySelectorAll(".red-date-pop .red-date-part-label")].map((x) => x.textContent?.trim()),
      present: document.querySelector(".red-date-pop .red-date-present > span")?.textContent ?? "",
      actions: [...document.querySelectorAll(".red-date-pop button")].map((x) => x.innerText.trim()).filter(Boolean),
    }));
    ok(en.parts.join(",") === "Start month,End month", "英文年月标签完整", en.parts.join(" / "));
    ok(en.present === "Ongoing", "英文「至今」不是中文直译残留", en.present);
    ok(en.actions.includes("Cancel") && en.actions.includes("Apply"), "英文操作文案完整", en.actions.join(" / "));
  }

  at("十三、第一次模块拖拽与后续拖动使用同一落点");
  for (const width of [1440, 390]) {
    for (const anchor of [0.9, 0.1]) {
      await boot();
      await page.setViewport({ width, height: 960 });
      await page.$$eval('[data-modtoggle][aria-expanded="true"]', buttons => buttons.forEach(button => button.click()));
      await page.waitForFunction(() => !document.querySelector('[data-modtoggle][aria-expanded="true"]'));
      const order = () => page.$$eval('[data-mod-title]', nodes => nodes.map(node => node.getAttribute('data-mod-title')));
      const before = await order();
      const source = `[data-mod-title="${before[0]}"] [data-grip^="m:"]`;
      const target = `[data-mod-title="${before[1]}"]`;
      const handle = await page.$(source);
      const start = await handle.boundingBox();
      const end = await page.$eval(target, el => el.getBoundingClientRect().bottom + 2);
      await page.mouse.move(start.x + start.width / 2, start.y + start.height * anchor);
      await page.mouse.down();
      await page.mouse.move(start.x + start.width / 2, end, { steps: 12 });
      await page.mouse.up();
      const expected = [before[1], before[0], ...before.slice(2)];
      await page.waitForFunction(wanted => [...document.querySelectorAll('[data-mod-title]')].map(el => el.getAttribute('data-mod-title')).join('|') === wanted, { timeout: 3000 }, expected.join('|'));
      ok((await order()).join('|') === expected.join('|'), `${width}px 抓手${anchor > 0.5 ? "下" : "上"}半部第一次向下拖即到达落点`);
      const moved = await (await page.$(source)).boundingBox();
      const back = await page.$eval(target, el => el.getBoundingClientRect().top + 2);
      await page.mouse.move(moved.x + moved.width / 2, moved.y + moved.height * anchor);
      await page.mouse.down();
      await page.mouse.move(moved.x + moved.width / 2, back, { steps: 12 });
      await page.mouse.up();
      await page.waitForFunction(wanted => [...document.querySelectorAll('[data-mod-title]')].map(el => el.getAttribute('data-mod-title')).join('|') === wanted, { timeout: 3000 }, before.join('|'));
      ok((await order()).join('|') === before.join('|'), `${width}px 后续向上拖恢复原顺序，无残留拖动状态`);
      ok(await page.$('.red.is-dragging') === null, "松手后结束拖动");
    }
  }

  if (fails.length) {
    console.log(`\n不合格 ${fails.length} 条：`);
    for (const f of fails) console.log("  · " + f);
  } else {
    console.log("\n全部通过。");
  }
} finally {
  await page.close();
  if (ctx) await ctx.close();
  browser.disconnect();
}
process.exit(fails.length ? 1 : 0);
