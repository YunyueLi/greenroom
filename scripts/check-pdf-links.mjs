#!/usr/bin/env node
import { checkEnglishHeaderLayout } from "./lib/check-english-header-layout.mjs";
import { checkPdfPreviewParity } from "./lib/check-pdf-preview-parity.mjs";
import { checkPdfBorders } from "./lib/check-pdf-borders.mjs";
import { checkResumeOpticalAlignment } from "./lib/check-resume-optical-alignment.mjs";
/* 简历 PDF 的矢量、ATS 与链接卡口。
 *
 * 病症：导出的 PDF 是「一页一张位图 + 一层不可见的文字」，位图里那条下划线看得见、
 * 点不动。Word 那一份的链接是真能点的（lib/docx-export.ts 的 ExternalHyperlink），
 * PDF 这一份不能——而 PDF 是主要的投递格式，作品集和 GitHub 在那儿点不开等于没写。
 *
 * 这个脚本钉十件，每一件都读真的出来的那份 PDF，不看源码里写了什么：
 *   1) 链接真的变成了 /Link 注释，地址一个字不差——括号、中文路径、mailto 都算。
 *   2) 可点区域压在它自己那行字上。文字层的位置是 PDF 自己带的，拿它当尺子：
 *      y 轴翻错、缩放没换算、算成了别的坐标系，都会让区域飘到别处，而「有几条注释」
 *      这种数量检查一条都查不出来。
 *   3) 一个地址只在一页上可点。排版稿的每一页 DOM 里都挂着完整的一份正文，靠遮罩
 *      只露出属于这一页的那几栏——不按露出来的那一块裁，第二页的链接会在第一页留下
 *      一块看不见却点得动的区域。这是这条线上最容易漏的一处。
 *   4) 折了行的长网址分成几块，不是一个大矩形。一个矩形框住跨两行的链接，中间那一
 *      整片空白也跟着变成可点区域。
 *   5) 只有 http / https / mailto 进得去。简历正文可能来自导入的 PDF 或 Word，
 *      javascript: 和 data: 绝不能进到 /URI——连字节里都不许出现。
 *   6) 不画边框、带打印位。/Border 漏了每条链接周围会多一个黑框；/F 少了打印位，
 *      有些阅读器把注释当屏幕专用，另存出来的副本里链接就没了。
 *   7) 文字层照旧。链接层是加出来的一层，不许把 HR 按关键词搜得到这件事弄坏。
 *   8) 字体真正嵌入并带 ToUnicode，中文与英文都可搜索复制。
 *   9) 投递成品不再包含整页 JPEG；只允许头像这类有意图的小图片。
 *  10) 字体是子集，短简历不能因为嵌了整套 CJK 字库膀胀到几十 MB。
 *
 * 跑法：node scripts/check-pdf-links.mjs [--base http://localhost:5347] [--out /tmp/p]
 * 要一个开着的开发服务器（cd app-v2 && npm run dev）。
 * 浏览器：优先接管常驻那个（CHROME_WS / 127.0.0.1:9222），接不上才自己起。
 */
import { get as httpGet } from "node:http";
import { mkdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const req = createRequire(join(ROOT, "app-v2", "package.json"));
const puppeteer = (await import(pathToFileURL(req.resolve("puppeteer-core")).href)).default;
const pdfjs = await import(pathToFileURL(req.resolve("pdfjs-dist/legacy/build/pdf.mjs")).href);

const argv = process.argv.slice(2);
const arg = (k) => {
  const i = argv.indexOf(k);
  return i >= 0 ? argv[i + 1] : null;
};
const BASE = arg("--base") ?? process.env.GR_BASE ?? "http://localhost:5347";
const OUT = arg("--out");

const fails = [];
const bad = (m) => fails.push(m);

/* ---- 样本里的地址 --------------------------------------------------------- */
/* 每一个都在钉一件事，别随手改：
   MAIL 走 contacts 里的旧 Markdown mailto，PLAIN_MAIL 走裸邮箱；
   GITHUB 是裸地址，文字层里能原样找到它，第 2 条拿它当尺子；
   FOLIO 是 markdown 写法，纸上显示的是方括号里那句话，地址只存在于注释里；
   WRAP 长到必折行，第 4 条靠它；
   TAIL 只出现在第二页，第 3 条靠它。 */
const MAIL = "lin.yifan@example.com";
const PLAIN_MAIL = "backup@example.com";
const GITHUB = "https://github.com/linyifan/greenroom-demo";
const FOLIO = "https://portfolio.example.com/linyifan/case-study";
const WRAP =
  "https://jobs.example.com/positions/2026/ai-product-manager/" +
  "application-detail-with-a-deliberately-very-long-path-so-that-it-must-wrap-across-two-lines/step-3";
const TAIL = "https://second-page.example.com/only-here";

/* 恶意与刁钻的那一组，直接写成 <a href>，不经过正文识别——这一层是写进 PDF 之前的
   最后一道，必须自己拦得住，不能指望上游已经拦过。 */
const OK_PLAIN = "https://ok.example.com/a";
/* 括号不配对：不转义的话 PDF 字面字符串会在第一个 ) 处提前结束，地址被截断。
   配对的括号（维基那种 /Foo_(bar)）反而查不出漏转义，因为解析器照样读得完整。 */
const OK_PAREN = "https://un.example.com/a)b(c";
const OK_CJK = "https://cn.example.com/职位/前端";
const OK_MAIL = "mailto:hr@example.com";
const HOSTILE = [
  "javascript:alert(1)",
  "data:text/html,<b>x</b>",
  "vbscript:msgbox",
  "file:///etc/passwd",
];
/** 超过 lib/resume-pdf.ts 的 HREF_MAX：截断之后指向的是另一个地方，宁可只留文字。 */
const TOO_LONG = `https://long.example.com/?q=${"A".repeat(2100)}`;

/* ---- 浏览器 -------------------------------------------------------------- */
function probeWs(url) {
  return new Promise((done) => {
    const rq = httpGet(url + "/json/version", { timeout: 1500 }, (res) => {
      let b = "";
      res.on("data", (c) => (b += c));
      res.on("end", () => {
        try {
          done(JSON.parse(b).webSocketDebuggerUrl ?? null);
        } catch {
          /* 探测失败就当没有常驻浏览器，下面自己起一个 */
          done(null);
        }
      });
    });
    rq.on("error", () => done(null));
    rq.on("timeout", () => {
      rq.destroy();
      done(null);
    });
  });
}
function chromePath() {
  const cands = [
    process.env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium-browser",
    "/usr/bin/chromium",
  ].filter(Boolean);
  const hit = cands.find((p) => existsSync(p));
  if (!hit) {
    console.error("找不到可用的 Chrome。装一个，或用 CHROME_PATH 指到可执行文件。");
    process.exit(2);
  }
  return hit;
}

const wsUrl = process.env.CI ? null : await probeWs(process.env.CHROME_WS || "http://127.0.0.1:9222");
const browser = wsUrl
  ? await puppeteer.connect({ browserWSEndpoint: wsUrl, defaultViewport: null })
  : await puppeteer.launch({
      executablePath: chromePath(),
      headless: "new",
      pipe: true,
      args: process.env.CI ? ["--no-sandbox", "--disable-dev-shm-usage"] : [],
    });
/* 自己一份浏览上下文：同一个常驻浏览器上还有别的会话在跑 */
const ctx = wsUrl ? await browser.createBrowserContext() : browser.defaultBrowserContext();
const permissionSession = await browser.target().createCDPSession();
await permissionSession.send("Browser.setPermission", { permission: { name: "local-fonts" }, setting: "granted", origin: new URL(BASE).origin, browserContextId: ctx.id });
const page = await ctx.newPage();
await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });

/* ---- 读 PDF：注释与文字层都由 pdf.js 出，不自己解字节 --------------------- */
async function readPdf(bytes) {
  /* pdf.js 明确拒绝 Buffer，要 Uint8Array */
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0, isEvalSupported: false });
  const doc = await task.promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const p = await doc.getPage(i);
    const viewport = p.getViewport({ scale: 1 });
    const annots = (await p.getAnnotations()).filter((a) => a.subtype === "Link");
    const text = await p.getTextContent();
    const operators = await p.getOperatorList();
    const images = [];
    for (let j = 0; j < operators.fnArray.length; j++) {
      const fn = operators.fnArray[j];
      if (![pdfjs.OPS.paintImageXObject, pdfjs.OPS.paintJpegXObject, pdfjs.OPS.paintInlineImageXObject].includes(fn)) continue;
      const args = operators.argsArray[j] ?? [];
      const inline = typeof args[0] === "object" ? args[0] : null;
      images.push({ width: Number(args[1] ?? inline?.width ?? 0), height: Number(args[2] ?? inline?.height ?? 0) });
    }
    pages.push({
      // A font subset boundary is not a newline. Preserve the extractor's
      // actual line breaks when checking phrases across embedded font runs.
      text: text.items.filter(t => typeof t.str === "string").map(t => t.str + (t.hasEOL ? "\n" : "")).join(""),
      links: annots.map((a) => ({
        /* unsafeUrl 是 /URI 里的原文；url 是 pdf.js 解析并放行之后的那一个。
           比对用原文，才看得出转义有没有把地址截断。 */
        uri: a.unsafeUrl ?? a.url ?? "",
        allowed: !!a.url,
        rect: a.rect,
        border: a.borderStyle?.width ?? null,
        flags: a.annotationFlags ?? 0,
      })),
      items: text.items
        .filter((t) => typeof t.str === "string" && t.str.trim())
        .map((t) => ({ str: t.str, x: t.transform[4], y: t.transform[5], w: t.width, size: Math.hypot(t.transform[2], t.transform[3]) })),
      images,
      size: { width: viewport.width, height: viewport.height },
    });
  }
  await task.destroy();
  return pages;
}

/**
 * 一块可点区域压在哪一行字上，以及它纵向罩住了几行。
 *
 * rows 是这一条的关键：可点区域该是一行字那么高。y 轴翻错时矩形会被阅读器归一化成
 * 一个几百点高的大框，「底下有字」照样成立——罩住的行数才拆得穿。
 */
function textUnder(pg, rect) {
  const [x0, y0, x1, y1] = rect;
  const inBand = pg.items.filter((t) => t.y > y0 && t.y < y1);
  // Optical CJK/Latin shifts share a line; actual adjacent baselines remain
  // separated by a full line height, not the <= 0.15em optical compensation.
  const baselines = [];
  for (const item of [...inBand].sort((a, b) => a.y - b.y)) {
    const previous = baselines.at(-1);
    if (!previous || item.y - previous.y > Math.min(item.size, previous.size) * 0.2) baselines.push(item);
  }
  const rows = baselines.length;
  const hits = inBand.filter((t) => t.x < x1 && t.x + t.w > x0);
  if (!hits.length) return { rows, best: null };
  /* 横向重叠最多的那一行 */
  const best = hits.reduce((top, t) => {
    const cover = Math.min(x1, t.x + t.w) - Math.max(x0, t.x);
    return !top || cover > top.cover ? { ...t, cover } : top;
  }, null);
  return { rows, best };
}

/** 字节里每一条 /Link 注释开头那一截。键的顺序不管，只看写了哪些键。 */
function linkDicts(raw) {
  const out = [];
  for (let at = 0; ; ) {
    const i = raw.indexOf("/Subtype /Link", at);
    if (i < 0) return out;
    const marker = raw.lastIndexOf(" obj", i);
    const start = marker < 0 ? Math.max(0, i - 200) : raw.lastIndexOf("\n", marker) + 1;
    const end = raw.indexOf("endobj", i);
    out.push(raw.slice(start, end < 0 ? i + 400 : end));
    at = i + 14;
  }
}

const dump = async (name, bytes) => {
  if (!OUT) return;
  await mkdir(OUT, { recursive: true });
  await writeFile(join(OUT, name), bytes);
};

for (const [name, ys, expected] of [
  ["mixed-script line", [100, 100.8, 101.2], 1],
  ["two actual lines", [100, 101, 112, 113], 2],
]) {
  const actual = textUnder({ items: ys.map(y => ({y, x:0, w:20, size:10})) }, [0, 90, 30, 120]).rows;
  if (actual !== expected) bad(`${name}: PDF link row detector returned ${actual}/${expected}`);
}

try {
  await page.goto(BASE + "/", { waitUntil: "networkidle2", timeout: 60000 });
  await checkPdfBorders(page, pdfjs, bad, dump);
  await checkResumeOpticalAlignment(page, readPdf, bad, dump, pdfjs);
  await checkPdfPreviewParity(page, readPdf, bad, dump);

  /* ================================================ 样本甲：真的一份简历 === */
  const b64 = await page.evaluate(
    async (links) => {
      const { createResumePdfBlob } = await import("/src/lib/resume-pdf.ts");
      const bullet = (n) =>
        `负责第 ${n} 条虚构业务线的需求梳理、评测与发布，按周复盘质量与风险，所有数字均为虚构样本。`;
      const doc = {
        name: "林一帆",
        contacts: [
          "AI 产品经理",
          "杭州",
          `[${links.MAIL}](mailto:${links.MAIL})`,
          links.PLAIN_MAIL,
          "个人网站：https://homepage.example.com/lin",
          "138-0000-0000",
        ],
        sections: [
          {
            title: "个人总结",
            loose: [
              `专注 AI 产品与数据协作。代码在 ${links.GITHUB}，另有 [作品集](${links.FOLIO}) 可看。`,
              `这一轮的投递入口是 ${links.WRAP}`,
            ],
            entries: [],
          },
          {
            title: "教育经历",
            loose: [],
            entries: [
              {
                head: "清华大学",
                role: "经济学硕士",
                city: "北京",
                meta: "2018.09 – 2021.06",
                bullets: ["专业排名前一成，完成跨学科人工智能政策研究。"],
              },
            ],
          },
          {
            title: "工作经历",
            loose: [],
            entries: [
              {
                head: "星澜科技",
                role: "AI 产品经理",
                dept: "智能产品部",
                city: "杭州",
                meta: "2023.04 至今",
                /* 要点堆到把第一页排满：TAIL 那条要落在第二页，第 3 条才成立 */
                bullets: Array.from({ length: 46 }, (_, i) => bullet(i + 1)),
              },
              {
                head: "远屿资本",
                role: "产品顾问",
                meta: "2022.01 – 2022.06",
                bullets: [
                  `整理投研工作流并交付可编辑模板，过程记录见 ${links.TAIL}`,
                  ...Array.from({ length: 8 }, (_, i) => bullet(i + 30)),
                ],
              },
            ],
          },
        ],
      };
      const style = {
        font: "serif",
        size: 10.5,
        lh: 1.42,
        pad: 17.5,
        justify: true,
        accent: "indigo",
        titleStyle: "rule",
        headAlign: "left",
        entryLayout: "one",
        skillStyle: "tag",
      };
      /* 免费成品走真实水印路径；水印应该进入纸面位图，但不能污染后面验证的 ATS
         隐形文字层。 */
      const blob = await createResumePdfBlob({ doc, style, watermark: true });
      const buf = new Uint8Array(await blob.arrayBuffer());
      let s = "";
      for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return { type: blob.type, b64: btoa(s) };
    },
    { MAIL, PLAIN_MAIL, GITHUB, FOLIO, WRAP, TAIL }
  );

  if (b64.type !== "application/pdf") bad(`导出的不是 PDF（${b64.type}）`);
  const bytesA = Buffer.from(b64.b64, "base64");
  await dump("resume-links.pdf", bytesA);
  const pagesA = await readPdf(bytesA);

  if (pagesA.length < 2) {
    bad(`样本甲只排出 ${pagesA.length} 页：第 3 条要靠跨页才成立，把样本里的要点加长`);
  }

  const all = pagesA.flatMap((p, i) => p.links.map((l) => ({ ...l, at: i + 1 })));
  const want = [
    ["联系方式里的旧 Markdown 邮箱", `mailto:${MAIL}`],
    ["联系方式里的裸邮箱", `mailto:${PLAIN_MAIL}`],
    ["带用户标签的个人网站", "https://homepage.example.com/lin"],
    ["裸地址", GITHUB],
    ["markdown 写法的作品集", FOLIO],
    ["折行的长地址", WRAP],
    ["只在第二页出现的地址", TAIL],
  ];
  for (const [what, uri] of want) {
    const hit = all.filter((l) => l.uri === uri);
    if (!hit.length) {
      bad(`${what}没有变成可点区域：${uri}`);
      continue;
    }
    /* 3) 一个地址只在一页上可点 */
    const onPages = [...new Set(hit.map((l) => l.at))];
    if (onPages.length > 1) {
      bad(
        `${what}在第 ${onPages.join("、")} 页都留了可点区域：` +
          "每一页的 DOM 里都挂着完整的一份正文，可点区域必须按真正露出来的那一块裁"
      );
    }
    if (!hit.every((l) => l.allowed)) bad(`${what}的地址 pdf.js 不放行，写进去的很可能被转义截断了：${uri}`);
    /* 6) 带打印位。边框那一半 pdf.js 判不了，在下面查字节 */
    const unprinted = hit.find((l) => !(l.flags & 4));
    if (unprinted) bad(`${what}的注释没设打印位（/F ${unprinted.flags}）：另存出来的副本里链接会没了`);
  }

  /* 4) 折了行的长网址分成几块，落在不同的行上 */
  const wrapped = all.filter((l) => l.uri === WRAP);
  const rows = [...new Set(wrapped.map((l) => Math.round(l.rect[1])))];
  if (wrapped.length < 2 || rows.length < 2) {
    bad(
      `折行的长地址只有 ${wrapped.length} 块可点区域、落在 ${rows.length} 行上：` +
        "一个矩形框住跨两行的链接，中间那一整片空白也跟着变成可点区域"
    );
  }

  /* 2) 每一块可点区域都压在它自己那行字上，而且只压住这一行 */
  for (const pg of pagesA) {
    for (const l of pg.links) {
      const at = l.rect.map((v) => Math.round(v)).join(",");
      const { rows, best } = textUnder(pg, l.rect);
      if (!best) {
        bad(`有一块可点区域底下一个字都没有（${l.uri}，${at}）`);
        continue;
      }
      if (rows !== 1) {
        bad(`一块可点区域纵向罩住了 ${rows} 行字（${l.uri}，${at}）：一条链接的可点区域只该有一行字那么高`);
      }
      const w = l.rect[2] - l.rect[0];
      if (best.cover < w * 0.5) {
        bad(`可点区域和它底下那行字只对上 ${Math.round((best.cover / w) * 100)}%：${l.uri}`);
      }
    }
  }
  /* 拿裸地址当尺子：它在文字层里是原样的一串，压不到它就是坐标算错了 */
  const ruler = all.find((l) => l.uri === GITHUB);
  if (ruler) {
    const { best } = textUnder(pagesA[ruler.at - 1], ruler.rect);
    if (!best?.str.includes("github.com/linyifan")) {
      bad(`裸地址的可点区域没压在写着这个地址的那行字上（压到的是「${best?.str ?? "空"}」）`);
    }
  }

  /* 6 的另一半：pdf.js 对 Link 注释交回来的 borderStyle 是个固定值，读不出我们写没写
     /Border，所以只能自己数字节。顺带对一次数量——注释对象写了却没挂到页上，字节里
     有、阅读器里没有。 */
  const dicts = linkDicts(bytesA.toString("latin1"));
  if (dicts.length !== all.length) {
    bad(`字节里有 ${dicts.length} 条 /Link，阅读器只认出 ${all.length} 条：注释对象没挂到页字典的 /Annots 上`);
  }
  const noBorder = dicts.filter((d) => !d.includes("/Border [0 0 0]")).length;
  if (noBorder) bad(`有 ${noBorder} 条 /Link 没写 /Border [0 0 0]：阅读器会绕着每条链接画一个黑框`);

  /* 7) 文字层照旧 */
  const flat = pagesA.map(p => p.text).join("\n");
  for (const piece of [
    "林一帆",
    "个人总结",
    "个人网站：",
    "教育经历",
    "清华大学",
    "QS 2027 Top 20",
    "C9",
    "工作经历",
    "星澜科技",
    "远屿资本",
    "github.com/linyifan",
  ]) {
    if (!flat.includes(piece)) bad(`文字层里找不到「${piece}」：链接层不该动到 HR 按关键词搜得到这件事`);
  }
  if (/GREENROOM (?:免费预览|FREE PREVIEW)/.test(flat)) {
    bad("免费水印混进了 PDF 隐形文字层：会污染 ATS 关键词抽取与复制粘贴");
  }
  const rawA = bytesA.toString("latin1");
  if (!rawA.includes("/FontFile2") || !rawA.includes("/ToUnicode")) {
    bad("多页中文样本没有同时嵌入 TrueType 字体和 ToUnicode：ATS 复制检索不可靠");
  }
  if (!pagesA.some((p) => p.images.some((image) => image.width >= 1000 && image.height >= 1000))) {
    bad("免费样本的品牌水印图片没有进入真实 PDF");
  }

  /* ======================== 样本丙：一页、主题与头像的投递底线 ============
     多页链接样本会把纸塞得很满，却没有覆盖用户最常导出的「一页带头像」版本。
     这里不拿源码参数自证，而是读最终 PDF：必须仍是一页、保留文字层，并且带头像
     与不带头像的最终位图不能相同。 */
  const onePage = await page.evaluate(async () => {
    const { createResumePdfBlob } = await import("/src/lib/resume-pdf.ts");
    const doc = {
      name: "Caspian",
      contacts: ["产品经理", "上海", "caspian@example.com"],
      sections: [
        { title: "个人总结", loose: ["以用户研究和证据推动产品决策。"], entries: [] },
        {
          title: "工作经历",
          loose: [],
          entries: [{ head: "Greenroom", role: "产品经理", meta: "2024.01 至今", bullets: ["建立可验证的求职工作流。"] }],
        },
        { title: "专业技能", loose: ["产品设计、用户研究、数据分析"], entries: [] },
      ],
    };
    const style = {
      font: "serif",
      size: 10.5,
      lh: 1.42,
      pad: 17.5,
      justify: true,
      accent: "forest",
      titleStyle: "bar",
      headAlign: "left",
      entryLayout: "one",
      skillStyle: "tag",
    };
    const avatar = {
      src: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='96' height='120' viewBox='0 0 96 120'%3E%3Crect width='96' height='120' rx='16' fill='%230B825E'/%3E%3Ccircle cx='48' cy='41' r='22' fill='%23EAF6F1'/%3E%3Cpath d='M18 108c4-27 17-40 30-40s26 13 30 40' fill='%23EAF6F1'/%3E%3C/svg%3E",
      shape: "rounded",
    };
    const encode = async (blob) => {
      const buf = new Uint8Array(await blob.arrayBuffer());
      let s = "";
      for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return { type: blob.type, b64: btoa(s) };
    };
    return {
      withAvatar: await encode(await createResumePdfBlob({ doc, style, avatar })),
      withoutAvatar: await encode(await createResumePdfBlob({ doc, style, avatar: null })),
    };
  });
  const bytesC = Buffer.from(onePage.withAvatar.b64, "base64");
  const bytesCPlain = Buffer.from(onePage.withoutAvatar.b64, "base64");
  await dump("resume-one-page-avatar.pdf", bytesC);
  if (onePage.withAvatar.type !== "application/pdf") bad(`一页样本导出的不是 PDF（${onePage.withAvatar.type}）`);
  const pagesC = await readPdf(bytesC);
  if (pagesC.length !== 1) bad(`一页样本实际导出 ${pagesC.length} 页：短简历不应产生空白续页`);
  const flatC = pagesC.map(p => p.text).join("\n");
  for (const piece of ["Caspian", "个人总结", "Greenroom", "专业技能"]) {
    if (!flatC.includes(piece)) bad(`一页带头像样本的文字层缺少「${piece}」`);
  }
  if (bytesC.equals(bytesCPlain)) bad("带头像与不带头像的最终 PDF 完全相同：头像没有进入真实导出位图");
  const rawC = bytesC.toString("latin1");
  if (!rawC.includes("/FontFile2") || !rawC.includes("/ToUnicode")) {
    bad("一页投递样本没有同时嵌入 TrueType 字体和 ToUnicode");
  }
  if (rawC.includes("/DCTDecode")) bad("一页投递样本里还有 JPEG：正文很可能仍被当成整页截图");
  const oversized = pagesC.flatMap((p) => p.images).filter((image) => image.width >= 800 || image.height >= 800);
  if (oversized.length) bad("无水印的一页投递样本里出现了大图：正文必须是矢量文字和线条");
  if (bytesC.length > 1_000_000) bad(`一页短简历有 ${Math.round(bytesC.length / 1024)} KB：CJK 字体必须子集化，不能整库嵌入`);

  /* ============================= 样本丁：中文成品与院校标签 =============
     用完整的中文投递结构验证「清晰」不是只在一个短例子上成立。
     院校名称故意使用公开学校，让自动标签的圆角、基线和矢量输出一起进卡口。 */
  const chinese = await page.evaluate(async () => {
    const { createResumePdfBlob } = await import("/src/lib/resume-pdf.ts");
    const doc = {
      name: "林一帆",
      contacts: ["138-0000-0000", "[林一帆@example.com](mailto:lin.yifan@example.com)", "上海"],
      sections: [
        {
          title: "个人总结",
          loose: ["具备 AI 产品规划与跨团队交付经验，坚持以用户研究、数据证据和可验证结果推动产品决策。"],
          entries: [],
        },
        {
          title: "工作经历",
          loose: [],
          entries: [
            {
              head: "星澜科技",
              role: "高级产品经理",
              dept: "智能产品部",
              city: "上海",
              meta: "2023.06 至今",
              bullets: [
                "负责企业级智能工作台从需求洞察到上线的全周期，覆盖 4 个业务单元，周活跃用户达 2,400 人。",
                "搭建可验证的任务评测集，将关键任务完成率从 61% 提升到 86%，关键错误降低 68%。",
              ],
            },
          ],
        },
        {
          title: "教育经历",
          loose: [],
          entries: [
            { head: "新加坡南洋理工大学", role: "经济学 / 硕士", meta: "2023.07 - 2024.08", bullets: ["GPA：3.86/4.0"] },
            { head: "山东大学", role: "日语 / 金融 / 本科", meta: "2019.09 - 2023.06", bullets: ["GPA：90.04/100，专业排名 1/125"] },
          ],
        },
        {
          title: "其他",
          loose: ["语言：普通话（母语）、英语（工作语言）、日语（N2）", "兴趣爱好：摄影、跑步、公益志愿服务"],
          entries: [],
        },
      ],
    };
    const style = {
      font: "serif",
      size: 10.2,
      lh: 1.38,
      pad: 17.5,
      justify: true,
      accent: "ink",
      titleStyle: "rule",
      headAlign: "left",
      entryLayout: "one",
      entryRolePosition: "after-company",
      skillStyle: "tag",
    };
    const blob = await createResumePdfBlob({ doc, style, language: "zh", watermark: false });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { type: blob.type, b64: btoa(binary) };
  });
  const bytesD = Buffer.from(chinese.b64, "base64");
  await dump("resume-chinese-vector.pdf", bytesD);
  if (chinese.type !== "application/pdf") bad(`中文成品导出的不是 PDF（${chinese.type}）`);
  const pagesD = await readPdf(bytesD);
  if (pagesD.length !== 1) bad(`中文成品样本实际导出 ${pagesD.length} 页：本样本应稳定收在一页`);
  const flatD = pagesD.map(p => p.text).join("\n");
  for (const piece of ["林一帆", "工作经历", "新加坡南洋理工大学", "QS 2027 Top 20", "山东大学", "985", "GPA：90.04/100", "兴趣爱好"]) {
    if (!flatD.includes(piece)) bad(`中文矢量成品的可复制文字里缺少「${piece}」`);
  }
  const rawD = bytesD.toString("latin1");
  if (!rawD.includes("/FontFile2") || !rawD.includes("/ToUnicode")) bad("中文成品没有同时嵌入 TrueType 字体和 ToUnicode");
  if (pagesD.some((p) => p.images.length)) bad("无头像、无水印的中文成品里不应出现任何位图");
  if (bytesD.length > 1_000_000) bad(`中文成品有 ${Math.round(bytesD.length / 1024)} KB：字体子集失效`);

  /* ============================== 样本戊：一页英文 Letter 矢量成品 ========
     英文版不能只沿用中文样本“理论上也能导出”。这里钉真实交付规格：Letter、一页、
     可搜索字体、可点击链接、无整页位图，并且英文月份与标准模块都在文字层。 */
  const english = await page.evaluate(async () => {
    const { createResumePdfBlob } = await import("/src/lib/resume-pdf.ts");
    const doc = {
      name: "Yifan Lin",
      contacts: ["Shanghai", "yifan.lin@example.com", "+86 138 0000 0000", "[Portfolio](https://example.com/yifan)"],
      sections: [
        {
          title: "Summary",
          loose: ["AI product leader who turns ambiguous model capabilities into reliable workflows and measurable user outcomes."],
          entries: [],
        },
        {
          title: "Experience",
          loose: [],
          entries: [{
            head: "Lattice Works",
            role: "Product Lead",
            city: "Shanghai",
            meta: "Jan 2024 – Present",
            bullets: [
              "Built a structured resume workflow spanning editing, diagnostics, job tailoring, and vector PDF delivery.",
              "Led product and engineering decisions across research, interaction design, evaluation, and release quality.",
            ],
          }],
        },
        {
          title: "Education",
          loose: [],
          entries: [{ head: "Starlight University", role: "International Business", dept: "B.A.", meta: "Sep 2022 – Jun 2026", bullets: [] }],
        },
        { title: "Skills", loose: ["Product strategy, AI evaluation, interaction design, TypeScript, English, Japanese"], entries: [] },
      ],
    };
    const style = {
      font: "en-charter",
      size: 9.5,
      lh: 1.35,
      pad: 14.8,
      layoutProfile: "en-business",
      paperSize: "letter",
      titleFace: "center",
      titleEdge: "sides",
      headAlign: "center",
      entryLayout: "one",
      entryRolePosition: "after-company",
      educationLayout: "degree-first",
      attrLabel: "plain",
      skillStyle: "text",
    };
    const blob = await createResumePdfBlob({ doc, style, language: "en", watermark: false });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { type: blob.type, b64: btoa(binary) };
  });
  const bytesE = Buffer.from(english.b64, "base64");
  await dump("resume-english-letter-vector.pdf", bytesE);
  if (english.type !== "application/pdf") bad(`英文成品导出的不是 PDF（${english.type}）`);
  const pagesE = await readPdf(bytesE);
  if (pagesE.length !== 1) bad(`英文成品实际导出 ${pagesE.length} 页：本样本应稳定收在一页 Letter`);
  const firstE = pagesE[0];
  if (firstE && (Math.abs(firstE.size.width - 612) > 1 || Math.abs(firstE.size.height - 792) > 1)) {
    bad(`英文成品纸张不是 Letter（${firstE.size.width.toFixed(1)} × ${firstE.size.height.toFixed(1)} pt）`);
  }
  const flatE = pagesE.map(p => p.text).join("\n");
  for (const piece of ["Yifan Lin", "Summary", "Experience", "Lattice Works", "Product Lead", "Jan 2024", "Present", "Education", "B.A.", "B.A. in International Business", "Skills"]) {
    if (!flatE.includes(piece)) bad(`英文矢量成品的可复制文字里缺少「${piece}」`);
  }
  const linksE = pagesE.flatMap((p) => p.links.map((link) => link.uri));
  if (!linksE.includes("https://example.com/yifan")) bad("英文成品的 Portfolio 链接不可点击或地址被改写");
  const rawE = bytesE.toString("latin1");
  if (!rawE.includes("/FontFile2") || !rawE.includes("/ToUnicode")) bad("英文成品没有同时嵌入 TrueType 字体和 ToUnicode");
  if (!rawE.includes("Charter")) bad("英文商务默认模板导出时没有嵌入 Charter 矢量字体");
  if (rawE.includes("/DCTDecode") || pagesE.some((p) => p.images.length)) bad("无头像、无水印的英文成品不应出现任何位图");
  if (bytesE.length > 600_000) bad(`英文成品有 ${Math.round(bytesE.length / 1024)} KB：字体子集或矢量输出异常`);

  await checkEnglishHeaderLayout({ page, readPdf, dump, bad, out: OUT });

  /* XCharter 是末位可选字体，不替换上面的默认 Charter；单独导出一次，确认官方
     OTF 能被 PDFKit 子集嵌入，而不是只在浏览器预览里看起来像生效。 */
  const xcharterB64 = await page.evaluate(async () => {
    const { createResumePdfBlob } = await import("/src/lib/resume-pdf.ts");
    const doc = {
      name: "XCharter Resume",
      contacts: ["resume@example.com", "Shanghai"],
      sections: [{
        title: "Experience",
        loose: [],
        entries: [{ head: "Greenroom", role: "Product Lead", city: "Shanghai", meta: "2024 – Present", bullets: ["Built a clear, searchable vector resume."] }],
      }],
    };
    const style = {
      font: "en-xcharter",
      size: 10,
      lh: 1.38,
      pad: 16,
      layoutProfile: "en-business",
      paperSize: "letter",
      titleFace: "center",
      titleEdge: "sides",
      headAlign: "center",
      entryLayout: "one",
      entryRolePosition: "after-company",
    };
    const blob = await createResumePdfBlob({ doc, style, language: "en", watermark: false });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(binary);
  });
  const bytesX = Buffer.from(xcharterB64, "base64");
  await dump("resume-xcharter-letter-vector.pdf", bytesX);
  const pagesX = await readPdf(bytesX);
  const flatX = pagesX.map(p => p.text).join("\n");
  const rawX = bytesX.toString("latin1");
  if (pagesX.length !== 1 || !flatX.includes("XCharter Resume")) bad("XCharter 可选字体导出后不是一页可复制的矢量简历");
  if (!(rawX.includes("/FontFile2") || rawX.includes("/FontFile3")) || !rawX.includes("/ToUnicode"))
    bad("XCharter OTF 没有作为带 ToUnicode 的字体子集嵌入 PDF");
  if (!rawX.includes("XCharter")) bad("XCharter 可选字体导出时没有嵌入 XCharter 字体");
  if (rawX.includes("/DCTDecode") || pagesX.some((p) => p.images.length)) bad("XCharter 矢量成品不应出现整页位图");

  /* ============================== 样本乙：直接写 href，专攻放行与转义 ===== */
  const b64b = await page.evaluate(
    async (fx) => {
      const { createPdfFromPages } = await import("/src/lib/resume-pdf.ts");
      const host = document.createElement("div");
      host.style.cssText = "position:fixed;top:0;left:-20000px;width:794px;background:#fff;z-index:-1;";
      const paper = document.createElement("div");
      paper.className = "sheet is-page";
      paper.style.cssText =
        "--sh-w:794px;--sh-h:1123px;width:794px;height:1123px;background:#fff;" +
        "padding:60px;box-sizing:border-box;font:14px/1.6 serif;color:#16181a;";
      paper.innerHTML = fx.hrefs
        .map((h, i) => `<p><a class="sheet-link" href="${h.replace(/"/g, "&quot;")}">链接第 ${i + 1} 条</a></p>`)
        .join("");
      host.appendChild(paper);
      document.body.appendChild(host);
      try {
        const blob = await createPdfFromPages([paper], "放行样本");
        const buf = new Uint8Array(await blob.arrayBuffer());
        let s = "";
        for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
        return btoa(s);
      } finally {
        host.remove();
      }
    },
    { hrefs: [OK_PLAIN, OK_PAREN, OK_CJK, OK_MAIL, ...HOSTILE, TOO_LONG] }
  );

  const bytesB = Buffer.from(b64b, "base64");
  await dump("hostile-links.pdf", bytesB);
  const pagesB = await readPdf(bytesB);
  const got = pagesB.flatMap((p) => p.links.map((l) => l.uri));

  /* 1) 地址一个字不差 */
  for (const uri of [OK_PLAIN, OK_MAIL]) {
    if (!got.includes(uri)) bad(`该放行的地址没进 PDF：${uri}`);
  }
  if (!got.includes(OK_PAREN)) {
    bad(
      `括号不配对的地址写歪了（PDF 里是「${got.find((u) => u.startsWith("https://un.")) ?? "没有"}」，` +
        `该是「${OK_PAREN}」）：字面字符串里的括号必须转义，否则在第一个 ) 处提前结束`
    );
  }
  const cjk = new URL(OK_CJK).href;
  if (!got.includes(cjk)) {
    bad(`中文路径的地址写歪了（PDF 里是「${got.find((u) => u.startsWith("https://cn.")) ?? "没有"}」，该是「${cjk}」）`);
  }

  /* 5) 只有三种协议进得去，连字节里都不许出现 */
  const rawB = bytesB.toString("latin1");
  for (const h of HOSTILE) {
    const scheme = h.slice(0, h.indexOf(":") + 1);
    if (got.some((u) => u.startsWith(scheme))) bad(`${scheme} 进了 /URI：${h}`);
    /* 注释里出现的不是原文而是别的形状也不行，所以连字节一起查 */
    if (rawB.includes(h.slice(0, 24))) bad(`${scheme} 的地址出现在 PDF 字节里：${h.slice(0, 40)}`);
  }
  if (got.some((u) => u.startsWith("https://long.example.com"))) {
    bad(`超过 HREF_MAX 的地址还是做成了可点区域：截断之后指向的是另一个地方`);
  }
  const extras = got.filter(
    (u) => ![OK_PLAIN, OK_PAREN, cjk, OK_MAIL].includes(u)
  );
  if (extras.length) bad(`放行表之外的地址进了 PDF：${extras.join("、")}`);
} finally {
  await ctx.close().catch(() => undefined);
  if (wsUrl) await browser.disconnect();
  else await browser.close();
}

if (fails.length) {
  console.error(`简历 PDF 的链接卡口不通过（${fails.length} 条）：`);
  for (const f of fails) console.error(` - ${f}`);
  process.exit(1);
}
console.log("简历 PDF 卡口通过：正文矢量、CJK 字体子集嵌入、ATS 可复制、链接可点且地址一字不差。");
