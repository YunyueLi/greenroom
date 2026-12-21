#!/usr/bin/env node
/* ============================================================================
   简历文件导入回归
   ----------------------------------------------------------------------------
   跑法：保持 localhost:5347 和 127.0.0.1:9222 常驻，再执行
   node scripts/check-import.mjs

   文件在真实浏览器里交给 readResumeFile()，随后再走 parseResume()。PDF worker、浏览器
   DecompressionStream 和 Vite 的按需模块都与产品路径一致，脚本不另写一套解析器。
   ============================================================================ */

import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const FIXTURES = join(ROOT, "examples", "demo-workspace", "resume-import-fixtures");
const BASE = process.env.GR_BASE || "http://localhost:5347";
/* 只加载一个同源源码响应，不挂载 React App。受保护的 /app/studio 在未登录回归浏览器里
   会进入登录边界；开发态登录页又有商业化预览跳转，拿它当解析沙箱会把测试页面改成
   ?embed=1，随后 auth.ts 按产品规则拒绝会话。导入器仍是通过 Vite 加载的真实源码。 */
const HARNESS_URL = `${BASE}/src/lib/resume-file.ts`;
const BROWSER = process.env.GR_BROWSER_URL || "http://127.0.0.1:9222";
const req = createRequire(join(ROOT, "app-v2", "package.json"));
const puppeteer = (await import(pathToFileURL(req.resolve("puppeteer-core")).href)).default;

const FILES = [
  ["01-two-column-zh-1p.pdf", "application/pdf"],
  ["02-table-mixed-2p.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  ["03-english-3p.pdf", "application/pdf"],
  ["04-manual-bullets-zh-1p.pdf", "application/pdf"],
  ["05-scanned-image-zh-1p.pdf", "application/pdf"],
  ["06-right-aligned-dates-zh-1p.pdf", "application/pdf"],
];

const failures = [];
function check(condition, label, detail = "") {
  console.log(`${condition ? "  ✓" : "  ✗"} ${label}${detail ? `　${detail}` : ""}`);
  if (!condition) failures.push(label);
}

function textLines(result) {
  return result?.read?.ok ? result.read.text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean) : [];
}

function docEntries(result) {
  return result?.doc?.sections?.flatMap((section) => section.entries) ?? [];
}

let browser;
try {
  browser = await puppeteer.connect({ browserURL: BROWSER, defaultViewport: null });
} catch (error) {
  console.error(`连不上常驻无头浏览器 ${BROWSER}：${error instanceof Error ? error.message : String(error)}`);
  console.error("请先确认 127.0.0.1:9222 已在运行；此脚本不会另起 Chrome。");
  process.exit(1);
}

const page = await browser.newPage();
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error.message));

const evaluateFixture = (payload) => page.evaluate(async ({ data, name, type }) => {
  const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
  const file = new File([bytes], name, { type });
  const resumeFile = await import("/src/lib/resume-file.ts");
  const resumeDoc = await import("/src/lib/resume-doc.ts");
  let pageCount = null;
  if (type === "application/pdf") {
    const { loadPdfJs } = await import("/src/lib/pdf-runtime.ts");
    const pdfjs = await loadPdfJs();
    const loading = pdfjs.getDocument({ data: bytes.slice() });
    const pdf = await loading.promise;
    pageCount = pdf.numPages;
    await pdf.cleanup();
    await loading.destroy();
  }
  const read = await resumeFile.readResumeFile(file);
  let visual = null;
  const scanCandidate = resumeFile.isResumeImage(file) || (resumeFile.isResumePdf(file) && (!read.ok || read.text.trim().length < 80));
  if (scanCandidate) {
    const payloadPart = btoa(JSON.stringify({ sub: "00000000-0000-4000-8000-000000000001", exp: 4102444800 }))
      .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const previousSession = localStorage.getItem("gr_session");
    localStorage.setItem("gr_session", JSON.stringify({
      access_token: `e30.${payloadPart}.sig`,
      user_id: "00000000-0000-4000-8000-000000000001",
      expires_at: 4102444800,
    }));
    /* 先放测试会话再加载视觉模块。真实 App 在受保护路由里本来就先完成认证；
       这个顺序也避免登录页已经加载过 auth.ts 时把回归夹具误判成匿名访问。 */
    const auth = await import("/src/lib/auth.ts");
    if (!auth.getSession()) {
      throw new Error(`视觉回归夹具未建立登录态：${location.href} / ${localStorage.getItem("gr_session") ? "stored" : "missing"}`);
    }
    const resumeVision = await import("/src/lib/resume-vision.ts");
    const rendered = await resumeVision.renderResumePages(file);
    const calls = [];
    const originalFetch = window.fetch;
    window.fetch = async (input, init) => {
      const url = String(input);
      if (url.includes("/api/operations/begin")) return Response.json({ state: "running" });
      if (url.includes("/api/operations/complete")) return Response.json({ state: "completed", billing_pending: false });
      if (url.includes("/api/resume-vision")) {
        const body = JSON.parse(String(init?.body || "{}"));
        calls.push({
          pages: body.pages?.length || 0,
          pageNumbers: body.pages?.map((item) => item.page) || [],
          allDataUrls: body.pages?.every((item) => /^data:image\/jpeg;base64,/.test(item.image)) || false,
        });
        return new Response(JSON.stringify({
          text: "林一帆\n产品经理\n13800000000\n工作经历\n星澜科技 2023.06-至今\n• 负责产品规划与交付",
          pages: body.pages?.length || 0,
          reviewRequired: true,
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (url.includes("/api/credits")) {
        return new Response(JSON.stringify({ balance: 10 }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (new URL(url, location.href).pathname.startsWith("/api/")) throw new Error(`Unmocked import API: ${new URL(url, location.href).pathname}`);
      return originalFetch(input, init);
    };
    try {
      const recognized = await resumeVision.readResumeVisually(file);
      visual = {
        renderedPages: rendered.length,
        renderedTypes: rendered.map((item) => item.image.slice(0, 23)),
        recognized,
        calls,
      };
    } finally {
      window.fetch = originalFetch;
      if (previousSession === null) localStorage.removeItem("gr_session");
      else localStorage.setItem("gr_session", previousSession);
    }
  }
  return { read, pageCount, visual, doc: read.ok ? resumeDoc.parseResume(read.text) : null };
}, payload);

/* 并行开发时 Vite 会整页重载，正在跑的 evaluate 就会以「执行上下文已销毁」告终。
   夹具那条路本来就有重试，上限那一块也走同一个包装，不然它会偶发地假红。 */
async function inPage(run) {
  let last;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await run();
    } catch (error) {
      last = error;
      const reset = /Execution context was destroyed|Cannot find context with specified id/i.test(
        error instanceof Error ? error.message : String(error)
      );
      if (!reset || attempt === 2) throw error;
      await new Promise((resolve) => setTimeout(resolve, 400));
      await page.goto(HARNESS_URL, { waitUntil: "networkidle2" });
    }
  }
  throw last;
}

async function runFixture(payload) {
  let last;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await evaluateFixture(payload);
    } catch (error) {
      last = error;
      const reset = /Execution context was destroyed|Cannot find context with specified id/i.test(
        error instanceof Error ? error.message : String(error)
      );
      if (!reset || attempt === 2) throw error;
      /* 并行开发触发 Vite 整页重载时，等页面稳定后重跑当前文件，不从头再开浏览器。 */
      await new Promise((resolve) => setTimeout(resolve, 250));
      await page.goto(HARNESS_URL, { waitUntil: "networkidle2" });
    }
  }
  throw last;
}

/* 环境不对时必须以非零码退出。这个脚本挂在 prebuild 上，之前连不上浏览器或开发
   服务器时它抛出异常却仍然返回 0，CI 会把它当成通过放行——等于没有这道卡口。 */
for (const evt of ["unhandledRejection", "uncaughtException"]) {
  process.on(evt, (error) => {
    console.error(`\n导入回归中断：${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}

/* 开发服务器没起时，页面加载会失败在 evaluate 里，报错难读。先探一次，直接说清。 */
const alive = await fetch(`${BASE}/app/studio`, { redirect: "manual" }).catch(() => null);
if (!alive) {
  console.error(`连不上开发服务器 ${BASE}。请先在 app-v2 下起 npm run dev；此脚本不会替你起。`);
  process.exit(1);
}

/** 现造一份 n 页的最小 PDF，每页一行字。够 pdf.js 打开、数页数，不必进仓库 */
function makePdf(pages, linesPerPage = 1) {
  const objs = [];
  const kids = [];
  for (let i = 0; i < pages; i++) {
    const contentId = 4 + i * 2;
    const pageId = contentId + 1;
    /* linesPerPage 大于 1 时每页铺满文字。时限那一条要靠「逐页取文字层」占住大头才测得出
       是当场停下还是读完再报——每页只有一行字的话，整份的耗时几乎都在加载 pdf.js 上。 */
    const rows = [];
    for (let k = 0; k < linesPerPage; k++) {
      rows.push(`BT /F1 9 Tf 40 ${800 - k * 9} Td (row ${k + 1} of page ${i + 1} lorem ipsum dolor sit amet) Tj ET`);
    }
    const stream = rows.join(" ");
    objs.push(`${contentId} 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`);
    objs.push(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] ` +
        `/Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`
    );
    kids.push(`${pageId} 0 R`);
  }
  const head = [
    `1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`,
    `2 0 obj\n<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${pages} >>\nendobj\n`,
    `3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`,
  ];
  let body = "%PDF-1.4\n";
  const offsets = [];
  for (const o of [...head, ...objs]) {
    offsets.push(body.length);
    body += o;
  }
  const xrefAt = body.length;
  let xref = `xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) xref += `${String(off).padStart(10, "0")} 00000 n \n`;
  body += xref + `trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  return Buffer.from(body, "latin1").toString("base64");
}

const results = new Map();
try {
  await page.goto(HARNESS_URL, { waitUntil: "networkidle2" });
  for (const [name, type] of FILES) {
    try {
      const data = (await readFile(join(FIXTURES, name))).toString("base64");
      const result = await runFixture({ data, name, type });
      results.set(name, result);
    } catch (error) {
      results.set(name, { error: error instanceof Error ? error.message : String(error) });
    }
  }
  try {
    const nulText = await inPage(() =>
      page.evaluate(async () => {
        const m = await import("/src/lib/resume-file.ts");
        const nul = String.fromCharCode(0);
        return m.readResumeFile(new File([`林一帆${nul}\n产品经理`], "带空字符.txt", { type: "text/plain" }));
      })
    );
    results.set("__nul_text", nulText);
  } catch (error) {
    results.set("__nul_text", { error: error instanceof Error ? error.message : String(error) });
  }
  try {
    const confidence = await inPage(() =>
      page.evaluate(async () => {
        const m = await import("/src/lib/resume-read-confidence.ts");
        const file = new File(["pdf"], "resume.pdf", { type: "application/pdf" });
        const structured = m.assessResumeRead(file, {
          ok: true,
          name: "resume.pdf",
          text: "林一帆\nlin@example.com\n\n工作经历\n星澜科技｜2022.04 至今\n- 负责产品规划与交付，协调研发、设计和运营完成版本上线\n- 建立质量复盘机制并持续追踪用户反馈\n",
        });
        const tableLike = m.assessResumeRead(file, {
          ok: true,
          name: "resume.pdf",
          text: "履歴書\n氏名\n学歴\n2014 年 9 月 入学\n2017 年 6 月 卒業\n2021 年 6 月 卒業\n職歴\n2022 年 8 月 入社\n2024 年 4 月 入社\n免許・資格・語学\n2018 年 6 月 取得\n",
        });
        const noHeader = m.assessResumeRead(file, {
          ok: true,
          name: "resume.pdf",
          text: "lin@example.com\n13800000000\n\n工作经历\n星澜科技｜2022.04 至今\n- 负责产品规划与交付\n远屿资本｜2020.01 - 2022.03\n- 完成行业研究\n",
        });
        return { structured, tableLike, noHeader };
      })
    );
    results.set("__confidence", confidence);
  } catch (error) {
    results.set("__confidence", { error: error instanceof Error ? error.message : String(error) });
  }
  /* 上限那三条不用夹具，现造：一个假报 size 的对象、一份 31 页的 PDF、一份 2 页的。
     必须在关页面之前跑完——这个脚本先把所有取数做完再关页面，断言在后面。 */
  try {
    const caps = await inPage(() =>
    page.evaluate(
    async ({ tooManyPages, okPages, maxPages }) => {
      const m = await import("/src/lib/resume-file.ts");
      const file = (data, name, type) =>
        new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name, { type });
      const b64 = (s) => btoa(s);
      /* 体积：不真造二十兆，用一个假报 size 的对象——闸门看的就是 file.size，
         真造二十兆只是让这条断言慢十秒。 */
      const fat = file(b64("hello"), "厚.pdf", "application/pdf");
      Object.defineProperty(fat, "size", { value: (m.MAX_MB + 1) * 1024 * 1024 });
      const t0 = Date.now();
      const big = await m.readResumeFile(fat);
      const bigMs = Date.now() - t0;
      const many = await m.readResumeFile(file(tooManyPages, "合订本.pdf", "application/pdf"));
      const fine = await m.readResumeFile(file(okPages, "两页.pdf", "application/pdf"));
      const slow = await m.readResumeFile(file(okPages, "两页.pdf", "application/pdf"), { budgetMs: 0 });
      /* 时限那一条要能测出「真的停下了」，不只是「返回值写着停下了」：读完再报超时和
         读到一半就停，返回值一模一样，而他等的时间差着几十倍。所以拿一份满页数的
         PDF 各读一次，比两次耗时。 */
      const t1 = Date.now();
      const full = await m.readResumeFile(file(maxPages, "满页.pdf", "application/pdf"));
      const fullMs = Date.now() - t1;
      const t2 = Date.now();
      const cut = await m.readResumeFile(file(maxPages, "满页.pdf", "application/pdf"), { budgetMs: 0 });
      const cutMs = Date.now() - t2;
      return {
        caps: { mb: m.MAX_MB, pages: m.MAX_PAGES, secs: m.READ_SECS },
        big: big.reason ?? "ok",
        bigMs,
        many: many.reason ?? "ok",
        fine: fine.ok === true,
        fineReason: fine.reason ?? "",
        slow: slow.reason ?? "ok",
      full: full.ok === true,
      fullMs,
      cut: cut.reason ?? "ok",
      cutMs,
        keys: {
          big: m.readFailKey("too-big", "screen"),
          slow: m.readFailKey("too-slow", "screen"),
          bigChat: m.readFailKey("too-big", "chat"),
          empty: m.readFailKey("empty", "screen"),
        },
        vars: m.readFailVars,
      };
    },
      { tooManyPages: makePdf(31), okPages: makePdf(2), maxPages: makePdf(25, 300) }
    )
  );
    results.set("__caps", caps);
  } catch (error) {
    results.set("__caps", { error: error instanceof Error ? error.message : String(error) });
  }
} finally {
  await page.close();
  browser.disconnect();
}

console.log("\n零、外部文本里的数据库禁用字符");
const nulText = results.get("__nul_text");
check(nulText?.ok === true && nulText.text === "林一帆\n产品经理", "TXT 里的 NUL 在进入本地存档前清掉");

console.log("\n零点五、文字层结构置信度决定是否启用多模态");
const confidence = results.get("__confidence");
check(confidence?.structured?.needsVision === false, "结构完整的文字 PDF 继续走本地确定性解析");
check(
  confidence?.tableLike?.needsVision === true && confidence.tableLike.issues.includes("lost-structure"),
  "表格文字虽然很多、但年份无法形成经历时自动启用多模态",
  confidence?.tableLike?.issues?.join(" / ") || confidence?.error || ""
);
check(
  confidence?.noHeader?.needsVision === true && confidence.noHeader.issues.includes("missing-header"),
  "有联系方式和履历但缺姓名抬头时自动启用多模态",
  confidence?.noHeader?.issues?.join(" / ") || confidence?.error || ""
);

console.log("\n一、一页中文两栏 PDF");
const two = results.get("01-two-column-zh-1p.pdf");
const twoLines = textLines(two);
const twoEntries = docEntries(two);
const twoHeads = [
  "星澜科技｜产品经理｜增长组｜杭州｜2023.06-2025.03",
  "远屿资本｜产品实习生｜研究组｜上海｜2023/6 – 至今",
  "星澜科技｜项目负责人｜平台组｜杭州｜2022.01-2023.05",
];
const twoBullets = [
  "负责简历导入流程，梳理 PDF 与 Word 的兼容边界，并把异常文件逐份归档到可重复运行的回归清单。",
  "组织 18 次质量复核，把异常样例沉淀为回归清单。",
  "整理岗位材料与访谈记录，统一字段和时间口径。",
  "完成 12 份行业简报，支持产品团队调整筛选规则。",
  "搭建虚构简历样例库，覆盖双栏、表格和分页排版。",
  "把每周人工检查时间从 6 小时缩短到 2 小时。",
];
/* 防 PDF worker、文件读取或模块加载失败后只留下一个笼统异常。 */
check(two?.read?.ok === true, "两栏 PDF 能读出文字", two?.error || two?.read?.reason || "");
/* 防姓名抬头被左栏正文吞掉，结构化稿失去姓名。 */
check(two?.doc?.name === "林一帆" && twoLines[0] === "林一帆", "两栏 PDF 取到姓名林一帆");
/* 防左右两栏按同一 y 坐标交叉读取，导致经历头残缺或合并。 */
check(twoHeads.filter((line) => twoLines.includes(line)).length === 3, "两栏 PDF 保留 3 段经历头");
/* 防句点、斜杠和中文“至今”在 PDF 取字时被改写或丢失。 */
check(["2023.06-2025.03", "2023/6 – 至今", "2022.01-2023.05"].every((date) => twoLines.some((line) => line.includes(date))), "两栏 PDF 的 3 个时间区间原样保留");
/* 防列表标记不在文字层时连要点正文也一起漏掉。 */
check(twoBullets.filter((line) => twoLines.includes(line)).length === 6, "两栏 PDF 保留 6 条要点");
/* 防视觉折行直接变成两个逻辑要点，长句末尾只剩孤立的“单。”。 */
check(twoLines.includes(twoBullets[0]) && !twoLines.includes("单。"), "两栏 PDF 的视觉折行接回一条完整要点");
/* 防抬头与正文隔着大留白仍被 reflow 粘成“产品经理基本信息”。 */
check(!twoLines.some((line) => /产品经理基本信息|0000工作经历|基本信息.*工作经历/.test(line)), "两栏 PDF 没有跨栏或跨区串行");
/* 防取文本看似完整，进入 resume-doc 后却少经历或少要点。 */
check(twoEntries.length === 3 && twoEntries.reduce((n, entry) => n + entry.bullets.length, 0) === 6, "两栏 PDF 结构化为 3 段经历、6 条要点");
/* 防标成一页的基准文件被生成器意外多打一张空白页。 */
check(two?.pageCount === 1, "两栏 PDF 确实是 1 页", String(two?.pageCount ?? "未知"));

console.log("\n二、两页中英混排大表格 DOCX");
const table = results.get("02-table-mixed-2p.docx");
const tableLines = textLines(table);
const tableEntries = docEntries(table);
const tableHeads = [
  "星澜科技｜AI Product Manager｜平台组｜杭州｜2023 年 6 月至今",
  "远屿资本｜Product Analyst｜研究组｜上海｜2021.07-2023.05",
  "星澜科技｜Import Quality Lead｜平台组｜杭州｜2020/6 – 2021/6",
  "远屿资本｜Research Assistant｜研究组｜上海｜2019.09-2020.05",
  "星澜科技｜Data Product Owner｜评测组｜杭州｜2018.06-2019.08",
  "远屿资本｜Operations Intern｜研究组｜上海｜2017.09-2018.05",
  "远屿学院｜Information Systems｜2016-2020",
];
const tableDates = [
  "2023 年 6 月至今", "2021.07-2023.05", "2020/6 – 2021/6", "2019.09-2020.05",
  "2018.06-2019.08", "2017.09-2018.05", "2016-2020",
];
/* 防中央目录或 deflate 解压失败，把正常 DOCX 误报为空。 */
check(table?.read?.ok === true, "表格 DOCX 能读出文字", table?.error || table?.read?.reason || "");
/* 防表格首行的姓名因合并单元格而丢失。 */
check(table?.doc?.name === "林一帆" && tableLines[0] === "林一帆", "表格 DOCX 取到姓名林一帆");
/* 防按列整列读取表格，造成左侧模块名与右侧经历顺序错位。 */
check(tableHeads.filter((line) => tableLines.includes(line)).length === 7, "表格 DOCX 保留 7 段经历头");
/* 防中文年月、斜杠和短横线混用时某一类时间被吃掉。 */
check(tableDates.every((date) => tableLines.some((line) => line.includes(date))), "表格 DOCX 的 7 个时间区间原样保留");
/* 防 Word 真列表只剩正文，短要点随后被当成新的小节标题。 */
check(tableLines.filter((line) => line.startsWith("• ")).length === 19, "表格 DOCX 恢复 19 个 Word 真列表标记");
/* 防样式继承的列表项漏标；这三条都只靠 List Bullet 样式，没有逐段 numPr。 */
check(["• 完成 24 场访谈", "• 完成样例归档", "• 维护版本记录"].every((line) => tableLines.includes(line)), "样式继承的短要点仍是列表项");
/* 防真实列表丢标后，结构化稿被切出“完成 24 场访谈”等假小节。 */
check(tableEntries.length === 7 && tableEntries.reduce((n, entry) => n + entry.bullets.length, 0) === 19, "表格 DOCX 结构化为 7 段经历、19 条要点");
/* 防表格单元格边界被直接去标签，模块名和经历头挤到同一行。 */
check(!tableLines.some((line) => /工作经历星澜科技|项目经历星澜科技|教育经历远屿学院/.test(line)), "表格 DOCX 的单元格之间保留换行");

console.log("\n三、三页纯英文 PDF");
const english = results.get("03-english-3p.pdf");
const englishLines = textLines(english);
const englishHeads = [
  "Xinglan Tech | Senior Product Manager | Jun 2023 - Present",
  "Yuanyu Capital | Product Analyst | Jun 2021 - May 2023",
  "Xinglan Tech | Import Quality Lead | Jan 2020 - May 2021",
  "Yuanyu Capital | Research Assistant | Jun 2019 - Dec 2019",
  "Xinglan Tech | Workshop Host | Jan 2019 - May 2019",
  "Yuanyu College | Information Systems | Sep 2016 - Jun 2020",
];
/* 防多页 PDF 只读第一页，后两页静默消失。 */
check(english?.read?.ok === true && english?.pageCount === 3, "英文 PDF 读满 3 页", String(english?.pageCount ?? "未知"));
/* 防英文姓名在联系信息前被拼成一长行。 */
check(english?.doc?.name === "Lin Yifan" && englishLines[0] === "Lin Yifan", "英文 PDF 取到姓名 Lin Yifan");
/* 防跨页时上一页尾和下一页首相接，漏掉项目或教育经历。 */
check(englishHeads.filter((line) => englishLines.includes(line)).length === 6, "英文 PDF 保留 6 段经历头");
/* 防英文月份被 PDF 文字层拆散，Jun 2023 - Present 等区间无法复核。 */
check(["Jun 2023 - Present", "Jun 2021 - May 2023", "Jan 2020 - May 2021", "Sep 2016 - Jun 2020"].every((date) => englishLines.some((line) => line.includes(date))), "英文 PDF 的月份时间区间原样保留");
/* 防手打的短横线、圆点和中点在取文本时丢失或粘住正文。 */
check(englishLines.filter((line) => /^(?:-|•|·)\s/.test(line)).length === 10, "英文 PDF 保留 10 条手打要点");
/* 防加过字距的标题残留为 E X P E R I E N C E，影响标题词表命中。 */
check(["EXPERIENCE", "PROJECTS", "COMMUNITY", "EDUCATION", "SKILLS"].every((head) => englishLines.includes(head)), "英文大写标题去掉人工字距");
/* 防第二、三页的姓名页眉挂到上一条经历的要点末尾。 */
check(!englishLines.some((line) => /^L I N Y I F A N/.test(line)), "英文 PDF 去掉后续页重复页眉");

console.log("\n四、一页中文手打符号 PDF");
const manual = results.get("04-manual-bullets-zh-1p.pdf");
const manualLines = textLines(manual);
const manualEntries = docEntries(manual);
const manualHeads = [
  "星澜科技｜产品经理｜2023 年 6 月至今",
  "远屿资本｜产品分析师｜2021.03-2023.05",
  "远屿学院｜信息系统｜2017.09-2021.06",
];
/* 防一页单栏 PDF 因 reflow 调整而出现读取回归。 */
check(manual?.read?.ok === true && manual?.pageCount === 1, "手打符号 PDF 能读且只有 1 页", manual?.error || manual?.read?.reason || "");
/* 防姓名和联系方式所在的两行被接到工作经历标题上。 */
check(manual?.doc?.name === "林一帆" && manualLines[0] === "林一帆", "手打符号 PDF 取到姓名林一帆");
/* 防单栏中的连续经历头被误接为正文。 */
check(manualHeads.filter((line) => manualLines.includes(line)).length === 3, "手打符号 PDF 保留 3 段经历头");
/* 防带空格的中文年月和数字年月在同一份文件里互相干扰。 */
check(["2023 年 6 月至今", "2021.03-2023.05", "2017.09-2021.06"].every((date) => manualLines.some((line) => line.includes(date))), "手打符号 PDF 的 3 个时间区间原样保留");
/* 防只支持一种项目符号，导致“·”“•”或“-”其中一类要点漏掉。 */
check(manualLines.filter((line) => /^(?:-|•|·)\s/.test(line)).length === 6 && ["·", "•", "-"].every((mark) => manualLines.some((line) => line.startsWith(`${mark} `))), "三种手打符号共 6 条要点全部保留");
/* 防手打符号留在文本里后，结构化层仍少算经历或要点。 */
check(manualEntries.length === 3 && manualEntries.reduce((n, entry) => n + entry.bullets.length, 0) === 6, "手打符号 PDF 结构化为 3 段经历、6 条要点");
/* 防抬头与模块标题隔着大留白仍粘成一行。 */
check(!manualLines.some((line) => /0000工作经历|产品经理.*工作经历/.test(line)), "手打符号 PDF 的抬头与正文分行");

console.log("\n五、一页图片型扫描 PDF");
const scan = results.get("05-scanned-image-zh-1p.pdf");
/* 防扫描样例生成时误带文字层，使空文本路径没有真的被覆盖。 */
check(scan?.pageCount === 1 && scan?.read?.ok === false && scan?.read?.reason === "empty", "扫描 PDF 如实进入视觉回退，而不是静默空成功", scan?.error || scan?.read?.reason || "");
check(scan?.visual?.renderedPages === 1, "扫描 PDF 在浏览器中完整渲染为 1 页图像", String(scan?.visual?.renderedPages ?? "未知"));
check(scan?.visual?.renderedTypes?.every((type) => type === "data:image/jpeg;base64,"), "扫描页只以受限 JPEG data URL 发送，不抓取外部网址");
check(scan?.visual?.calls?.length === 1 && scan?.visual?.calls?.[0]?.allDataUrls, "扫描件调用简历专用多模态入口一次");
check(scan?.visual?.recognized?.text?.includes("星澜科技") && scan?.visual?.recognized?.reviewRequired === true, "识别结果回到可编辑复核态，不直接静默入库");

/* 防浏览器里的未捕获异常被断言结果掩盖。 */
check(pageErrors.length === 0, "运行期间没有页面异常", pageErrors.join(" / "));

const englishEntries = docEntries(english);
const englishPointCount = englishEntries.reduce((n, entry) => n + entry.bullets.length, 0);
console.log(
  englishEntries.length === 6 && englishPointCount === 10
    ? "\n说明：英文原文的 6 段经历、10 条要点已逐行断言，当前结构化层也能完整接住。"
    : `\n说明：英文原文的 6 段经历、10 条要点已逐行断言；当前结构化层得到 ${englishEntries.length} 段、${englishPointCount} 条，需在 resume-doc.ts 协调。`
);

console.log("\n六、一页中文右对齐日期 PDF");
/* 这一份专门盯 reflow 的接行判据。接的条件是「上一行排到了本组最右」，而日期右对齐的
   条目头天然顶到右边缘，于是下一行正文被当成折行焊上来，读出来是
   「…2023.09 - 2026.06主修课程：…」。

   两处容易做成假绿，都踩过：
   一、样例若用 flex 两端对齐，正文段落同样顶到右边界，条目头就不是唯一最右的行，
       压根走不进接行分支。这一份用绝对定位把日期贴到右边距、正文各行都短于它，
       条目头是唯一最右的行。样例由 scripts/make-import-fixture-06.mjs 生成。
   二、断言只看结构化结果测不出来。实测把 DATE_TAIL 与 twoColumnHead 两道否决摘掉，
       结构化结果与修好之后完全一致（同样 4 条、时间格同样只有日期），差别只在提取
       出来的那段文本里。而那段文本才是交给模型、以及 save_resume 落盘的东西。
       所以下面的断言落在提取文本上。 */
const dates = results.get("06-right-aligned-dates-zh-1p.pdf");
const dateLines = textLines(dates);
const dateEntries = docEntries(dates);
const dateHeads = [
  "北京外国语大学 国际新闻与传播 硕士 2023.09 - 2026.06",
  "北京外国语大学 西班牙语 学士 2019.09 - 2023.06",
  "腾讯 互动娱乐事业群 电竞赛事运营实习 2025.03 - 2025.09",
  "字节跳动 商业化产品部 产品运营实习 2024.06 - 2024.12",
];
const dateBodies = [
  "主修课程：跨文化传播、国际舆情分析、数据新闻",
  "在校期间获校级学业奖学金两次",
  "负责赛事赞助权益落地，覆盖十二场线下活动",
  "梳理广告主投放链路，产出四份流程文档",
];
check(dates?.read?.ok === true, "右对齐日期 PDF 能读出文字", dates?.error || dates?.read?.reason || "");
/* 这一条是这份样例的立身之本：日期与紧跟的正文之间必须是换行，不能粘。 */
check(
  !/(?:(?:19|20)\d{2}[.\-\/年]\d{1,2}月?|至今)[一-龥]/.test(dates?.read?.text ?? ""),
  "日期后面没有焊上正文"
);
check(dateHeads.filter((line) => dateLines.includes(line)).length === 4, "4 段条目头各自独立成行");
check(dateBodies.filter((line) => dateLines.includes(line)).length === 4, "4 段正文各自独立成行");
/* 时间格只装时间：日期之后的正文要降级成要点，不能并进时间字段。 */
check(
  dateEntries.length === 4 && dateEntries.every((e) => /^\d{4}\.\d{2} - \d{4}\.\d{2}$/.test(e.meta ?? "")),
  "4 个条目的时间格里只有日期",
  dateEntries.map((e) => e.meta ?? "").join(" / ")
);
check(dateEntries.every((e) => e.bullets.length === 1), "日期后的正文进了要点，不在时间格里");
check(dateEntries.every((e) => (e.head ?? "").length > 8), "条目头保住了学校名与公司名");

/* ---- 三道上限 ----------------------------------------------------------------
   原来一道都没有：二十兆的作品集 PDF、两百页的合订本，逐页取文字层全在他那台机器上
   跑，界面除了转圈什么都不说。他反馈的「做什么都极慢」里有这一种，而这一种不是慢，
   是不会结束。三条各自单测，页数那份 PDF 现造，不进夹具目录。 */
console.log("\n三道上限");
const caps = results.get("__caps") ?? {};
check(!caps.error, "上限那一组跑起来了", caps.error || "");
check(caps.big === "too-big", "超过体积上限的当场拦住", `${caps.caps?.mb} MB 上限，返回 ${caps.big}`);
check(caps.bigMs < 300, "体积这一关不先把文件读进内存", `${caps.bigMs} 毫秒`);
check(caps.many === "too-big", "超过页数上限的拦住", `31 页 / 上限 ${caps.caps?.pages} 页，返回 ${caps.many}`);
check(caps.fine === true, "页数在上限内的照常读", caps.fineReason);
check(caps.slow === "too-slow", "读到时限没读完就停下，并说是「读得太久」", `返回 ${caps.slow}`);
check(caps.full === true, "满页数（25 页、每页 300 行）在时限内读得完", `${caps.fullMs} 毫秒`);
check(caps.cut === "too-slow", "预算见底时也报「读得太久」", `返回 ${caps.cut}`);
/* 这一条盯的是「真的没往下读」：预算见底时连文件都不该开始解析。撤掉入口那道检查，
   这份 25 页的 PDF 会整份读完再报超时，耗时差着一个数量级。
   注：逐页那道检查（页循环里那个）没有单独隔离它的断言。现造的 PDF 里取文字层只占
   一成耗时，加载 pdf.js 占九成，时间上分不开；而页数上限已经把最坏情况框在 30 页。 */
check(
  caps.cutMs * 4 < caps.fullMs,
  "预算见底时当场停下，不开始解析",
  `停下用 ${caps.cutMs} 毫秒，整份读完要 ${caps.fullMs} 毫秒`
);
check(caps.keys?.big === "ob_r_too_big" && caps.keys?.slow === "ob_r_too_slow", "两种新失败原因在界面上各有一句话");
check(caps.keys?.bigChat === "attach_too_big", "对话里附件那条路用的是自己那句");
check(caps.keys?.empty === "ob_r_empty", "原有的失败原因没被改掉");
check(
  caps.vars?.mb === caps.caps?.mb && caps.vars?.pages === caps.caps?.pages && caps.vars?.secs === caps.caps?.secs,
  "文案里插的数就是代码里的上限，不会各说一套"
);

if (failures.length) {
  console.error(`\n导入回归失败：${failures.length} 条。`);
  process.exit(1);
}
console.log("\n导入回归通过：6 份样例、扫描件多模态回退与三道上限全部符合预期。");
