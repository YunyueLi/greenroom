#!/usr/bin/env node
/* 简历工作室交付闭环：只通过真实页面按钮验收诊断、文件、打印与发送入口。
 *
 * 不把 lib 函数的单测冒充产品可用：脚本进入交付任务面，点击用户看到的按钮，
 * 截住浏览器下载/打印/新窗口边界，再检查真实 Blob、文件名、门禁和修正定位。
 */
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const req = createRequire(join(ROOT, "app-v2", "package.json"));
const puppeteer = (await import(pathToFileURL(req.resolve("puppeteer-core")).href)).default;
const pdfjs = await import(pathToFileURL(req.resolve("pdfjs-dist/legacy/build/pdf.mjs")).href);
const argv = process.argv.slice(2);
const at = (key) => {
  const index = argv.indexOf(key);
  return index >= 0 ? argv[index + 1] : null;
};
const BASE = at("--base") ?? "http://127.0.0.1:5462";
const SHOT = at("--shot");
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const failures = [];
const notes = [];
const fail = (message) => failures.push(message);
const pass = (message) => notes.push(message);

const READY = `林一帆
产品经理　杭州　yifan@example.com　138-0000-0000

工作经历
星澜科技｜产品经理｜增长组｜杭州｜2021.03 至今
- 重构新用户激活链路，半年留存提升 12%
- 建立实验评审流程，覆盖三千万月活用户

专业技能
用户研究、数据分析、SQL、A/B 实验

教育经历
远屿大学｜计算机科学与技术｜本科｜杭州｜2014.09—2018.06
`;

const BLOCKED = `求职简历

工作经历
星澜科技｜产品经理｜增长组｜杭州｜2021.03 至今
- 负责新用户激活链路与实验评审流程

教育经历
远屿大学｜计算机科学与技术｜本科｜杭州｜2014.09—2018.06
`;

const ENGLISH_LONG = `Alex Chen
Product Manager  Shanghai  alex@example.com  +86 138-0000-0000

Experience
${Array.from({ length: 6 }, (_, i) => `Lattice Research ${i + 1} | Product Lead | Platform Strategy | Singapore | Jan 2020 – Dec 2022
${Array.from({ length: 5 }, (_, j) => `- Delivery${i}${j}: Designed dependable collaboration workflows, validated customer needs and coordinated delivery with research, engineering and operations teams. Improved activation by 12% through controlled experiments.`).join("\n")}`).join("\n\n")}

Education
Harbor University | Computer Science | Bachelor's | Shanghai | Sep 2014 – Jun 2018
- GPA: 3.8/4.0

Skills
Product strategy, user research, SQL, TypeScript. FinalDeliveryMarker.
`;

const MANY_ISSUES = `林一帆
产品经理　杭州　yifan@example.com　138-0000-0000

工作经历
星澜科技｜产品经理｜增长组｜杭州｜2021.03 至今
- 负责梳理新用户从注册到完成首次任务的完整链路并协调产品设计研发运营共同推进需求评审开发验收和复盘
- 参与企业客户工作台的信息架构优化以及权限体系和跨团队协作流程设计
- 协助访谈销售客户成功和一线用户并整理需求
- 支持周度实验评审与跨部门排期
- 配合产品发布前后的质量核验
- 跟进用户反馈与问题闭环
- 负责维护内部产品文档
- 参与季度规划与业务复盘

远川网络｜产品经理｜平台组｜深圳｜2020/01 - 2021/02
- 负责企业后台体验优化和流程梳理
- 参与跨部门项目推进与上线验收

青舟信息｜产品助理｜业务组｜广州｜2019年01月 - 2020年01月
- 协助需求调研和竞品分析
- 支持版本发布和用户反馈整理

教育经历
远屿大学｜计算机科学与技术｜本科｜杭州｜2014.09—2018.06
`;

let browser;
try {
  browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9222", defaultViewport: null });
} catch {
  const executablePath =
    process.env.CHROME_PATH ??
    ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/chromium"].find((path) => existsSync(path));
  if (!executablePath) {
    console.error("找不到浏览器：常驻的 9222 连不上，也没有 CHROME_PATH");
    process.exit(2);
  }
  browser = await puppeteer.launch({ executablePath, headless: "new" });
}

const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 950 });

async function seed(text) {
  await page.goto(`${BASE}/icon.svg`, { waitUntil: "load" });
  await page.evaluate((resumeText) => {
    const now = new Date().toISOString();
    const uid = "delivery-check-user";
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const payload = btoa(JSON.stringify({ sub: uid, email: "delivery-check@example.test", exp, aal: "aal2" }))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");
    localStorage.setItem(
      "gr_session",
      JSON.stringify({ access_token: `e30.${payload}.test`, user_id: uid, email: "delivery-check@example.test", expires_at: exp })
    );
    localStorage.setItem("gr_owner", JSON.stringify({ uid, hydrated: true }));
    localStorage.setItem("gr_ai", "0");
    localStorage.setItem("gr_lang", "zh");
    localStorage.setItem(
      "gr_workspace",
      JSON.stringify({
        v: 2,
        savedAt: now,
        opportunities: [],
        stories: [],
        bullets: {},
        resumeText,
        touched: true,
        sheetStyles: { master: { font: "serif", size: 10, lh: 1.38, pad: 16 } },
      })
    );
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("gr_resume_studio_draft_v1")) localStorage.removeItem(key);
    }
    const recovery = JSON.stringify({ text: resumeText, at: now, blank: false });
    localStorage.setItem("gr_resume_studio_draft_v1", recovery);
    localStorage.setItem(`gr_resume_studio_draft_v1:${uid}`, recovery);
  }, text);
  await page.goto(`${BASE}/app/studio`, { waitUntil: "networkidle2" });
  await page.waitForSelector('.studio-home, .studio-next', { timeout: 15_000 });
  if (await page.$('.studio-home')) {
    const open = await page.$('.rshome-card.is-base .rshome-card-open');
    if (!open) throw new Error('简历首页没有可进入的基础版');
    await open.click();
  }
  await page.waitForSelector('.studio-next[data-studio-mode="content"]', { timeout: 15_000 });
  await page.click(".rs-modebar button:nth-child(4)");
  await page.waitForSelector('.studio-next[data-studio-mode="deliver"] .rs-delivery-rail', { timeout: 15_000 });
  await page.evaluate(() => document.fonts?.ready);
  await delay(350);
}

async function clickButton(label, times = 1) {
  await page.evaluate(
    (text, count) => {
      const button = [...document.querySelectorAll("button")].find((node) => (node.textContent ?? "").includes(text));
      if (!(button instanceof HTMLButtonElement)) throw new Error(`找不到按钮：${text}`);
      for (let index = 0; index < count; index += 1) button.click();
    },
    label,
    times
  );
}

async function clickVisible(selector) {
  const nodes = await page.$$(selector);
  for (const node of nodes) {
    const visible = await node.evaluate((candidate) =>
      candidate instanceof HTMLElement && candidate.getClientRects().length > 0
    );
    if (!visible) continue;
    await node.click();
    return node;
  }
  throw new Error(`找不到可见控件：${selector}`);
}

async function clickExport(label, times = 1) {
  await clickVisible(".studio-export-trigger");
  await page.waitForSelector(".rs-export-menu", { visible: true, timeout: 5000 });
  await page.evaluate((text, count) => {
    const item = [...document.querySelectorAll(".rs-export-item")]
      .find((node) => (node.textContent ?? "").includes(text));
    if (!(item instanceof HTMLElement)) throw new Error(`导出菜单中找不到：${text}`);
    for (let index = 0; index < count; index += 1) item.click();
  }, label, times);
  await delay(40);
}

async function installProbe() {
  await page.evaluate(() => {
    const realCreate = URL.createObjectURL.bind(URL);
    const realClick = HTMLAnchorElement.prototype.click;
    const realPrint = window.print;
    const realOpen = window.open;
    const records = [];
    window.__deliveryProbe = {
      records,
      blobs: new Map(),
      printCalls: 0,
      openCalls: [],
      failNext: false,
      realClick,
      realCreate,
      realPrint,
      realOpen,
    };
    URL.createObjectURL = (blob) => {
      if (window.__deliveryProbe.failNext) {
        window.__deliveryProbe.failNext = false;
        throw new Error("delivery-check-forced-failure");
      }
      const url = realCreate(blob);
      window.__deliveryProbe.blobs.set(url, blob);
      records.push({ url, type: blob.type, size: blob.size, name: "", clicked: false });
      return url;
    };
    HTMLAnchorElement.prototype.click = function () {
      const record = records.find((item) => item.url === this.href);
      if (record) {
        record.name = this.download;
        record.clicked = true;
        return;
      }
      return realClick.call(this);
    };
    window.print = () => {
      window.__deliveryProbe.printCalls += 1;
    };
    window.open = (...args) => {
      window.__deliveryProbe.openCalls.push(args);
      return null;
    };
  });
}

async function clickedRecords() {
  return await page.evaluate(() => window.__deliveryProbe.records.filter((item) => item.clicked));
}

async function waitForFiles(count, timeout = 30_000) {
  await page.waitForFunction(
    (minimum) => window.__deliveryProbe?.records.filter((item) => item.clicked).length >= minimum,
    { timeout },
    count
  );
}

await seed(READY);
const initialTrigger = await clickVisible(".studio-export-trigger");
const initialExportState = await initialTrigger.evaluate((trigger) => ({
  disabled: trigger instanceof HTMLButtonElement && trigger.disabled,
  label: trigger.textContent?.trim() ?? "",
}));
if (initialExportState.disabled) {
  throw new Error(`完整简历的导出入口被禁用：${initialExportState.label}｜${await page.$eval(".rs-delivery-rail", (node) => node.textContent?.trim() ?? "")}`);
}
await page.waitForSelector(".rs-export-menu", { visible: true, timeout: 5000 });
const ready = await page.evaluate(() => ({
  heading: document.querySelector(".rs-delivery-rail header p")?.textContent ?? "",
  warnings: document.querySelector(".rs-delivery-meta")?.textContent ?? "",
  actions: [...document.querySelectorAll(".rs-export-item")].map((button) => ({
    label: button.textContent?.trim() ?? "",
    disabled: button.hasAttribute("data-disabled") || button.getAttribute("aria-disabled") === "true",
  })),
  issueCount: document.querySelectorAll(".rs-delivery-issue-list > li > button").length,
}));
await page.keyboard.press("Escape");
await delay(150);
if (!ready.heading.includes("可以交付")) fail(`完整简历没有进入可交付状态：${ready.heading}`);
if (ready.actions.some((action) => action.disabled)) fail(`只有建议项时仍锁住交付：${JSON.stringify(ready.actions)}`);
else pass(`完整简历可交付；${ready.actions.length} 个文件/发送动作均可用，建议项不阻断`);

await installProbe();

/* 失败必须保留简历并给原动作重试。 */
await page.evaluate(() => {
  window.__deliveryProbe.failNext = true;
});
await clickExport("导出文本");
await page.waitForFunction(
  () => [...document.querySelectorAll(".toast-msg")].some((node) => /生成失败/.test(node.textContent ?? "")),
  { timeout: 5000 }
);
const retry = await page.evaluate(() => {
  const action = [...document.querySelectorAll(".toast-action")].find((node) => /再试一次/.test(node.textContent ?? ""));
  return !!action;
});
if (!retry) fail("文本导出失败后没有原动作重试");
await delay(300);
await page.evaluate(() => {
  const action = [...document.querySelectorAll(".toast-action")].find((node) => /再试一次/.test(node.textContent ?? ""));
  if (!(action instanceof HTMLButtonElement)) throw new Error("没有可点击的导出重试");
  action.click();
});
await waitForFiles(1);
let records = await clickedRecords();
const markdown = records.find((item) => item.name.endsWith(".md"));
if (!markdown || !markdown.type.startsWith("text/markdown") || markdown.size < 100)
  fail(`Markdown 产物不正确：${JSON.stringify(markdown)}`);
else pass(`失败可重试；Markdown ${markdown.name} / ${markdown.type} / ${markdown.size}B`);

/* 十次连续触发只能生成一份。 */
await page.evaluate(() => {
  window.__deliveryProbe.records.length = 0;
});
await delay(300);
await clickExport("导出文本", 10);
await waitForFiles(1);
await delay(450);
records = await clickedRecords();
if (records.length !== 1) fail(`连续点击导出文本生成了 ${records.length} 份文件`);
else pass("连续触发 10 次只生成 1 份文本文件");

await page.evaluate(() => {
  window.__deliveryProbe.records.length = 0;
});
await delay(300);
await clickExport("导出 Word");
await waitForFiles(1, 30_000);
records = await clickedRecords();
const word = records.find((item) => item.name.endsWith(".docx"));
if (!word || !/officedocument/.test(word.type) || word.size < 5000)
  fail(`Word 产物不正确：${JSON.stringify(word)}`);
else pass(`Word ${word.name} / ${(word.size / 1024).toFixed(1)}KB`);

await page.evaluate(() => {
  window.__deliveryProbe.records.length = 0;
});
await delay(300);
await clickExport("导出 PDF");
await waitForFiles(1, 45_000);
records = await clickedRecords();
const pdf = records.find((item) => item.name.endsWith(".pdf"));
if (!pdf || pdf.type !== "application/pdf" || pdf.size < 5000)
  fail(`PDF 产物不正确：${JSON.stringify(pdf)}`);
else pass(`PDF ${pdf.name} / ${(pdf.size / 1024).toFixed(1)}KB`);

await page.evaluate(() => {
  window.__deliveryProbe.records.length = 0;
});
await delay(300);
const pageCount = await page.evaluate(() => document.querySelectorAll(".studio-doc-mine .sheet.is-page").length);
await clickExport("导出图片");
await waitForFiles(pageCount, 45_000);
records = await clickedRecords();
const pngs = records.filter((item) => item.type === "image/png" && item.name.endsWith(".png"));
if (pngs.length !== pageCount || pngs.some((item) => item.size < 1000))
  fail(`图片导出与纸面页数不一致：纸面 ${pageCount} 页，图片 ${pngs.length} 张`);
else pass(`图片导出 ${pngs.length} 张，与真实纸面页数一致`);

await delay(300);
await clickExport("使用系统打印");
await page.waitForFunction(() => window.__deliveryProbe.printCalls === 1, { timeout: 5000 });
const printState = await page.evaluate(() => ({
  calls: window.__deliveryProbe.printCalls,
  view: document.querySelector(".studio-doc-mine.has-sheet .sheet.is-page") !== null,
}));
if (printState.calls !== 1 || !printState.view) fail(`系统打印没有在真实纸面触发：${JSON.stringify(printState)}`);
else pass("系统打印只触发一次，并在真实纸面视图执行");

await delay(300);
await clickExport("用邮件发送");
await page.waitForSelector(".rs-mail-dialog", { timeout: 5000 });
await page.type(".rs-mail-field input", "not-an-email");
const invalidMail = await page.evaluate(() => ({
  invalid: document.querySelector(".rs-mail-field input")?.getAttribute("aria-invalid"),
  error: document.querySelector("#rs-mail-recipient-error")?.textContent ?? "",
  disabled: document.querySelector(".rs-mail-actions .btn-primary")?.disabled ?? false,
}));
if (invalidMail.invalid !== "true" || !invalidMail.error.includes("邮箱格式不正确") || !invalidMail.disabled)
  fail(`无效邮箱没有在打开外部客户端前阻止：${JSON.stringify(invalidMail)}`);
else pass("邮件收件人可留空；填写无效邮箱时就地解释并阻止打开外部客户端");
await page.click(".rs-mail-dialog .dlg-x");
await delay(150);

await clickExport("发送到微信");
await page.waitForSelector(".dlg.rsh", { timeout: 5000 });
const share = await page.evaluate(() => ({
  title: document.querySelector(".dlg.rsh .dlg-title")?.textContent ?? "",
  external: window.__deliveryProbe.openCalls.length,
}));
if (!share.title.includes("发送到微信") || share.external !== 0) fail(`分享入口打开时发生了未确认的外部动作：${JSON.stringify(share)}`);
else pass("微信分享先进入可关闭的确认面板，没有自动创建或外发");
await page.click(".dlg.rsh .dlg-x");

/* 多条长建议：侧栏只预览三条完整内容，完整诊断仍保留全部。 */
await seed(MANY_ISSUES);
const crowded = await page.evaluate(() => ({
  preview: document.querySelectorAll(".rs-delivery-issue-list > li > button").length,
  previewTitles: [...document.querySelectorAll(".rs-delivery-issue-copy strong")]
    .map((node) => node.textContent?.trim() ?? ""),
  reviewVisible: document.querySelector(".rs-delivery-review")?.getClientRects().length > 0,
  listClipped: (() => {
    const list = document.querySelector(".rs-delivery-issue-list");
    return list instanceof HTMLElement && list.scrollHeight > list.clientHeight + 1;
  })(),
  railHasInternalRules: [...document.querySelectorAll(".rs-delivery-status, .rs-delivery-meta, .rs-delivery-issues")]
    .some((node) => {
      const style = getComputedStyle(node);
      return parseFloat(style.borderTopWidth) > 0 || parseFloat(style.borderBottomWidth) > 0;
    }),
}));
if (crowded.preview !== 3 || !crowded.reviewVisible || crowded.listClipped || crowded.railHasInternalRules)
  fail(`多建议交付卡仍然拥挤或存在内部横线：${JSON.stringify(crowded)}`);
else pass("5+ 条长建议只预览三条完整内容；查看全部入口可见且内部横线为零");
if (SHOT) await page.screenshot({ path: SHOT, fullPage: true });
await page.setViewport({ width: 1024, height: 900 });
await delay(180);
const narrowRail = await page.evaluate(() => {
  const rail = document.querySelector(".rs-delivery-rail");
  const buttons = [...document.querySelectorAll(".rs-delivery-issue-list > li > button")];
  if (!(rail instanceof HTMLElement)) return null;
  const railRect = rail.getBoundingClientRect();
  const metaItems = [...document.querySelectorAll(".rs-delivery-meta > span")];
  return {
    overflow: rail.scrollWidth > rail.clientWidth + 1,
    buttonsInside: buttons.every((button) => {
      const rect = button.getBoundingClientRect();
      return rect.left >= railRect.left - 1 && rect.right <= railRect.right + 1;
    }),
    metaRows: new Set(metaItems.map((node) => Math.round(node.getBoundingClientRect().top))).size,
    metaInside: metaItems.every((node) => {
      const rect = node.getBoundingClientRect();
      return rect.left >= railRect.left - 1 && rect.right <= railRect.right + 1;
    }),
  };
});
if (!narrowRail || narrowRail.overflow || !narrowRail.buttonsInside || !narrowRail.metaInside || narrowRail.metaRows > 2)
  fail(`窄侧栏出现溢出或错位：${JSON.stringify(narrowRail)}`);
else pass("窄侧栏中元信息自然换行，建议行和箭头保持在卡片内");
if (SHOT) await page.screenshot({ path: SHOT.replace(/(\.[^.]+)$/, "-narrow$1"), fullPage: true });
await page.setViewport({ width: 1440, height: 950 });
await delay(120);
await page.click(".rs-delivery-review");
await page.waitForSelector(".dlg.diag", { timeout: 5000 });
const crowdedFull = await page.evaluate(() => ({
  count: document.querySelectorAll(".dlg.diag .diag-item").length,
  titles: [...document.querySelectorAll(".dlg.diag .diag-t")].map((node) => node.textContent?.trim() ?? ""),
}));
if (crowdedFull.count <= crowded.preview || crowded.previewTitles.some((title, index) => crowdedFull.titles[index] !== title))
  fail(`完整诊断与侧栏预览不是同源同序：${JSON.stringify({ crowded, crowdedFull })}`);
else pass(`交付卡预览 ${crowded.preview} 条，完整诊断同序保留全部 ${crowdedFull.count} 条`);
await page.click(".dlg.diag .dlg-x");

/* 真实两页英文稿从同一个交付按钮下载：页数建议不能变成硬阻断。 */
await seed(ENGLISH_LONG);
await installProbe();
const englishDelivery = await page.evaluate(() => ({
  pages: document.querySelectorAll('.studio-doc-mine .sheet.is-page').length,
  disabled: document.querySelector('.studio-export-trigger')?.disabled,
}));
if (englishDelivery.pages !== 2 || englishDelivery.disabled) {
  fail(`两页英文稿无法交付：${JSON.stringify(englishDelivery)}`);
} else {
  await clickExport("导出 PDF");
  await waitForFiles(1, 45_000);
  const data = await page.evaluate(async () => {
    const record = window.__deliveryProbe.records.find(item => item.clicked && item.type === 'application/pdf');
    const bytes = new Uint8Array(await window.__deliveryProbe.blobs.get(record.url).arrayBuffer());
    let value = '';
    for (let i = 0; i < bytes.length; i += 0x8000) value += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(value);
  });
  const task = pdfjs.getDocument({ data: new Uint8Array(Buffer.from(data, 'base64')), useSystemFonts: false });
  const output = await task.promise;
  const texts = [];
  for (let i = 1; i <= output.numPages; i++) texts.push((await (await output.getPage(i)).getTextContent()).items.map(item => item.str ?? '').join(' '));
  if (output.numPages !== 2 || !texts[1]?.includes('FinalDeliveryMarker')) fail('两页英文 PDF 页数或末页正文不完整');
  for (let i = 0; i < 6; i++) for (let j = 0; j < 5; j++) {
    if (texts.join(' ').split(`Delivery${i}${j}`).length - 1 !== 1) fail(`英文交付漏字或重复 Delivery${i}${j}`);
  }
  await task.destroy();
  pass('两页英文稿通过真实交付按钮导出，PDF 页数、末页和全部要点完整');
}

/* 缺少姓名和联系方式：所有交付动作统一锁定，诊断条目必须可直接定位。 */
await seed(BLOCKED);
const blocked = await page.evaluate(() => ({
  heading: document.querySelector(".rs-delivery-rail header p")?.textContent ?? "",
  issueCount: document.querySelectorAll(".rs-delivery-issue-list > li > button").length,
  issueTitles: [...document.querySelectorAll(".rs-delivery-issue-copy strong")]
    .map((node) => node.textContent?.trim() ?? ""),
  reviewVisible: document.querySelector(".rs-delivery-review")?.getClientRects().length > 0,
  listClipped: (() => {
    const list = document.querySelector(".rs-delivery-issue-list");
    return list instanceof HTMLElement && list.scrollHeight > list.clientHeight + 1;
  })(),
  actions: [document.querySelector(".studio-export-trigger")?.disabled ?? false],
}));
if (!/硬伤/.test(blocked.heading) || blocked.issueCount < 1) fail(`缺项简历没有列出交付阻断：${JSON.stringify(blocked)}`);
if (blocked.issueCount > 3 || blocked.listClipped) fail(`交付侧栏仍有半条裁切或预览过长：${JSON.stringify(blocked)}`);
else pass(`交付侧栏只展示 ${blocked.issueCount} 条完整预览，不再使用内层裁切滚动`);
if (blocked.actions.length !== 1 || blocked.actions.some((disabled) => !disabled))
  fail(`缺项简历仍有可用交付动作：${JSON.stringify(blocked.actions)}`);
else pass(`缺项简历列出 ${blocked.issueCount} 条诊断，唯一导出入口统一锁定全部交付动作`);

const directIssue = await page.$(".rs-delivery-issue-list > li > button.is-red");
if (!directIssue) fail("交付侧栏没有可处理的阻断项");
else {
  await directIssue.click();
  await page.waitForSelector('.studio-next[data-studio-mode="content"] .is-pulse', { timeout: 5000 });
  pass("交付阻断项可直接进入内容编辑并定位到对应字段");
}

await page.click(".rs-modebar button:nth-child(4)");
await page.waitForSelector('.studio-next[data-studio-mode="deliver"] .rs-delivery-review', { timeout: 5000 });
await page.click(".rs-delivery-review");
await page.waitForSelector(".dlg.diag", { timeout: 5000 });
const blockedFull = await page.evaluate(() => ({
  count: document.querySelectorAll(".dlg.diag .diag-item").length,
  titles: [...document.querySelectorAll(".dlg.diag .diag-t")].map((node) => node.textContent?.trim() ?? ""),
}));
if (blockedFull.count !== blocked.issueCount || blocked.issueTitles.some((title, index) => blockedFull.titles[index] !== title))
  fail(`少量建议的完整诊断不可达或与预览不同源：${JSON.stringify({ blocked, blockedFull })}`);
else pass(`只有 ${blocked.issueCount} 条建议时仍可打开完整诊断，内容同源同序`);

await page.close();
await browser.disconnect?.();
for (const note of notes) console.log("  ·", note);
if (failures.length) {
  console.error(`\n交付闭环检查失败，${failures.length} 条：`);
  for (const message of failures) console.error("  ✗", message);
  process.exit(1);
}
console.log(`\n交付闭环检查通过：诊断门禁、直接修正、PDF、Word、图片、文本、打印、邮件与分享均从真实页面完成。`);
process.exit(0);
