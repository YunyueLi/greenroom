/* 把 docs/legal 的两份文档（各中英一份）渲染成静态页，随站点一起发布。
   不引 markdown 库：这几份文档只用到标题、列表、粗体、引用和段落，
   五十行的转换器足够，也省掉一个依赖和它的供应链风险。

   ============================================================================
   这两页属于官网，不属于产品
   ----------------------------------------------------------------------------
   2026.08.13 重做。之前这两页是自己长一副样子的：系统无衬线字、产品那套近白配色、
   跟着深色偏好翻、没有顶栏也没有页脚，而「返回」指的是 /app —— 人在官网页脚点
   《隐私政策》，读完想回官网，一按返回却掉进了产品里。

   现在它们跟落地页、定价页同属一套：`.lp` 那套纸面语言（米白纸底、深墨字、朱红、
   EB Garamond + 思源宋体、家具圆角 2px），顶栏是官网顶栏，页脚是官网页脚，
   返回回官网首页。三条硬约束：

   1. **版式与配色的真源在 app-v2/src/styles/landing.css**。下面 CSS 里每一个数值
      都是从那份里取的，不新造。改了那边，这边跟着改；scripts/check-legal.mjs 会
      比对两边的色值、字体栈与栏高，漂了就报。
   2. **不引产品的样式表**。它一整套令牌和字体是给应用用的，为了两页法务文档拖进来
      不值得，何况这两页在应用还没加载时也要能单独打开（不跑 JS 也能读完）。
   3. **字体是真的那两支，不是系统衬线**。用的是官网那份专用子集
      （app-v2/public/fonts，生成见 scripts/build-fonts.mjs），声明原样内联进每页，
      文件在 head 里预取。三个文件 403 KB，与官网 React 那几页共用同一批缓存。

   语言：中英各一份，源文件是 docs/legal/*.md 与 *.en.md。页面自己那几句
   （返回、顶栏、页脚、语言）在下面的 UI 表里中英并列写着，改一处就是改两种语言。

   主题：这两页定死浅色纸面，跟落地页和定价页一样（那两屏是 usePinnedTheme("light")）。
   官网只有纸白这一副长相，深色下没有对应的一套；从产品里点过来看到纸白，
   看到的正是官网该有的样子。 */
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync } from "node:fs";
import { join, dirname, basename } from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
/* 两处都要有：发布产物给线上，app-v2/public 给开发服务器。
   少了后者，开发时点注册页底下那两个链接会掉进前端路由的未匹配分支、
   被重定向回首页——看着像页面不存在，其实只是本地没生成过。
   一份内容（docs/legal/*.md）渲染两遍，不是两份内容。 */
const OUT_ROOTS = [join(ROOT, "dist/pages"), join(ROOT, "app-v2/public")];
/* 法务页的地址不能动（外链与收藏夹里已经有它们）。手册是同一副长相的第二个族，
   另起一个目录。字体不再往这两个目录里复制，两族都从站点根的 /fonts/ 取。 */
const OUTS = OUT_ROOTS.map((r) => join(r, "legal"));
const MANUAL_OUTS = OUT_ROOTS.map((r) => join(r, "manual"));
OUTS.forEach((d) => mkdirSync(d, { recursive: true }));
MANUAL_OUTS.forEach((d) => mkdirSync(d, { recursive: true }));

// Production CSP allows same-origin scripts, not arbitrary inline scripts.
function writePage(dir, file, html) {
  const external = html.replace(/<script>([\s\S]*?)<\/script>/g, (_, source) => {
    const name = `doc-${createHash("sha256").update(source).digest("hex").slice(0, 16)}.js`;
    writeFileSync(join(dir, name), source);
    return `<script src="/${basename(dir)}/${name}"></script>`;
  });
  writeFileSync(join(dir, file), external);
}


/* 品牌资产：顶栏那枚方标和字标。发布时 build-pages.sh 会把 brand/ 铺到站点根，
   开发服务器要自己有一份，否则顶栏是两个破图。 */
const BRAND = ["icon-square.svg", "wordmark-ai.png"];
const brandOut = join(ROOT, "app-v2/public/brand");
mkdirSync(brandOut, { recursive: true });
BRAND.forEach((f) => copyFileSync(join(ROOT, "brand", f), join(brandOut, f)));

/* 方标直接内联，不走 <img>：门要能动，CSS 就得够得着 SVG 里那组门板路径
   （.gr-door）和那道光（.gr-light）。落地页那边是同一个做法
   （components/Brand.tsx 的 GreenroomDoor）。顺带省一次请求。
   去掉 <title>：内联之后它会成为整页的第一个可读标题，读屏软件会把它当页面标题念。 */
const MARK_SVG = readFileSync(join(ROOT, "brand/icon-square.svg"), "utf8")
  .replace(/<title>[\s\S]*?<\/title>/, "")
  .replace(/\s+role="img"|\s+aria-label="[^"]*"/g, "")
  .trim();

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/* 文档里的邮箱和站内地址写成可点的。法务页最常被点的就是那个邮箱，
   之前是一串不能点的纯文本。只认这两种，多余的猜测不做：
   带路径的本站地址（greenroom.ungetsu.net/pricing）接到站内路由，光秃秃的域名
   只是在陈述部署在哪，不必变成链接。 */
const link = (s) =>
  s
    /* 域名各段都不许以点收尾，否则句末那个句号会被吞进链接里
       （「contact privacy@ungetsu.net.」整串带着句号变成了可点的地址）。 */
    .replace(/([\w.+-]+@[\w-]+(?:\.[\w-]+)+)/g, '<a href="mailto:$1">$1</a>')
    .replace(/(?<!\/)\bgreenroom\.ungetsu\.net(\/[\w-]+(?:\/[\w-]+)*)/g, '<a href="$1">greenroom.ungetsu.net$1</a>');

/* 显式链接 [文字](地址)。只放行站内相对地址与 https，不接受别的协议——
   这些文件是手写的，但渲染器是公用的，别给它留一个能写 javascript: 的口子。 */
const mdLink = (s) =>
  s.replace(/\[([^\]]+)\]\((#[\w-]+|\/[\w./#-]*|https:\/\/[^\s)]+)\)/g, (m, text, href) =>
    `<a href="${href}"${href.startsWith("http") ? ' target="_blank" rel="noreferrer"' : ""}>${text}</a>`
  );

const inline = (s) =>
  mdLink(link(esc(s)))
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/`(.+?)`/g, "<code>$1</code>");

/** `**标签**：值` 这样的一行 —— 文档开头那几行运营信息 */
const metaLine = (line) => line.match(/^\*\*(.+?)\*\*[:：]\s*(.*)$/);

/* 源文件按 80 列手工折行，一段话在文件里是好几行。这几行必须先接成一整段再排版，
   否则会踩两个坑（两个都踩过）：一是每一行各自成了一个 <p>，段间距挂在每一行
   之间，英文那两页整篇看着行距特别松；二是跨行的 `**加粗**` 两半分在不同段里，
   星号原样印在页面上（「It is **a tool that assists you**.」）。

   接的时候中英规矩不同：英文按空格接，中文不能凭空多一个空格。判据只看断点
   两侧那一个字符 —— 全角标点旁边不加空格（它自己带着边距），两边都是汉字不加，
   汉字与拉丁之间加一个（「存到 Supabase 托管的」那种，中文排版的惯例）。 */
const FULLWIDTH = /[　-〿＀-￯]/u;
const HAN = /\p{Script=Han}/u;

function joinWrapped(lines) {
  return lines.reduce((acc, line) => {
    if (!acc) return line;
    const a = acc[acc.length - 1];
    const b = line[0];
    const glue = FULLWIDTH.test(a) || FULLWIDTH.test(b) || (HAN.test(a) && HAN.test(b)) ? "" : " ";
    return acc + glue + line;
  }, "");
}

/** 渲染成三块交出去：大标题、运营信息表、正文。页面要把它们摆到不同的位置，
    所以不能像原来那样揉成一坨 HTML —— 标题在内容带左边，信息表贴内容带右边。 */
/* markdown 里的 HTML 注释不上页面。它有一个正经用途：给 check-copy.mjs 留放行标记
   （`copy-ok`）。那个卡口按整行原文找放行标记，但检查内容时会把注释挖空，所以
   标记写在注释里两边都成立 —— 词照旧被认出来、放行照旧生效，而读者看不到它。 */
const dropComments = (md) => md.replace(/<!--[\s\S]*?-->/g, "");

function render(md) {
  const out = [];
  const head = { title: "", lede: "", meta: [], sections: [] };
  let para = [];      // 正在攒的一段话（可能横跨源文件好几行）
  let item = [];      // 正在攒的一个列表项
  let list = false;
  let quote = [];
  let meta = false;
  let section = 0;
  let olist = false;   // 有序列表（手册里的操作步骤）
  let table = null;    // 表格：{ head: [...], rows: [[...]] }

  /* 第一个 ## 之前的那一段是这一页的导语（手册用它做标题下面那句大字）。法务页那两份
     开头只有信息表、没有这样一段，所以 lede 为空，页面照旧。 */
  const flushPara = () => {
    if (!para.length) return;
    const html = inline(joinWrapped(para));
    para = [];
    if (section === 0 && !head.lede) { head.lede = html; return; }
    out.push(`<p>${html}</p>`);
  };
  const flushItem = () => { if (item.length) { out.push(`<li>${inline(joinWrapped(item))}</li>`); item = []; } };
  const flushQuote = () => { if (quote.length) { out.push(`<blockquote><p>${inline(joinWrapped(quote))}</p></blockquote>`); quote = []; } };
  const closeList = () => {
    flushItem();
    if (list) { out.push("</ul>"); list = false; }
    if (olist) { out.push("</ol>"); olist = false; }
  };
  /* 表格整段收完再吐。手册里的表格是「一件事对一个值」，都不宽，不做对齐声明——
     数字列由 CSS 统一走等宽数字。 */
  const closeTable = () => {
    if (!table) return;
    const th = table.head.map((c) => `<th>${inline(c)}</th>`).join("");
    const rows = table.rows
      .map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`)
      .join("\n");
    const wide = table.head.length > 2;
    const hint = HAN.test(head.title) ? "表格可横向滚动，查看其余列。" : "Scroll the table horizontally to view all columns.";
    out.push(`${wide ? `<p class="lg-table-hint">${hint}</p>` : ""}<div class="lg-tw${wide ? " is-wide" : ""}" tabindex="0" role="region" aria-label="${hint}"><table>\n<thead><tr>${th}</tr></thead>\n<tbody>\n${rows}\n</tbody>\n</table></div>`);
    table = null;
  };
  const closeMeta = () => { meta = false; };
  const closeAll = () => { flushPara(); closeList(); flushQuote(); closeMeta(); closeTable(); };

  for (const raw of dropComments(md).split("\n")) {
    const line = raw.trim();
    if (!line) { closeAll(); continue; }
    let m;

    if ((m = line.match(/^(#{1,4})\s+(.*)$/))) {
      closeAll();
      const n = m[1].length;
      /* 一级标题是文档名，交给页面单独摆（内容带左边那一栏） */
      if (n === 1) { head.title = inline(m[2]); continue; }
      /* 二级标题给个稳定的锚点，条款才引得动（「见服务条款第五条」这类）。
         按出现次序编号，中英两份的次序一致，所以同一个锚点两边都对得上。 */
      const explicit = m[2].match(/\s+\{#([a-z][a-z0-9-]*)\}$/);
      const title = explicit ? m[2].slice(0, explicit.index) : m[2];
      const anchor = n === 2 ? `sec-${++section}` : explicit?.[1];
      const id = anchor ? ` id="${anchor}"` : "";
      /* Explicit subsection anchors keep refund and cancellation links stable. */
      if (n === 2) head.sections.push({ id: anchor, text: inline(title) });
      out.push(`<h${n}${id}>${inline(title)}</h${n}>`);
      continue;
    }

    /* 开头那几行运营信息（运营者 / 联系方式 / 生效日期）是一张信息表，不是三段话。
       只认第一个 ## 之前的那几行：正文里以 `**某项**：` 开头的句子（条款里不少）
       照旧当段落，不然会被误收进那张表。 */
    if (section === 0 && !list && !quote.length && !para.length && (m = metaLine(line))) {
      head.meta.push([inline(m[1]), inline(m[2])]);
      meta = true;
      continue;
    }

    if ((m = line.match(/^>\s?(.*)$/))) { flushPara(); closeList(); closeMeta(); quote.push(m[1]); continue; }

    /* 表格：|---| 那一行只是分隔，不进正文；其余 | 行按竖线切格。 */
    if (line.startsWith("|") && line.endsWith("|")) {
      flushPara(); closeList(); flushQuote(); closeMeta();
      const cells = line.slice(1, -1).split("|").map((c) => c.trim());
      if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue;
      if (!table) table = { head: cells, rows: [] };
      else table.rows.push(cells);
      continue;
    }
    closeTable();

    /* 有序列表：手册里的操作步骤是有先后的，无序列表表达不了。 */
    if ((m = line.match(/^\d+[.)]\s+(.*)$/))) {
      flushPara(); flushQuote(); closeMeta();
      flushItem();
      if (list) { out.push("</ul>"); list = false; }
      if (!olist) { out.push('<ol class="lg-steps">'); olist = true; }
      item.push(m[1]);
      continue;
    }

    if ((m = line.match(/^[-*]\s+(.*)$/))) {
      flushPara(); flushQuote(); closeMeta();
      flushItem();
      if (olist) { out.push("</ol>"); olist = false; }
      if (!list) { out.push("<ul>"); list = true; }
      item.push(m[1]);
      continue;
    }

    /* 续行归属看「哪个块还开着」：这几份文档里每个块都以空行收尾，
       空行已经在上面把块关掉了，所以还开着的那个就是它的续行。 */
    if (item.length) { item.push(line); continue; }
    if (quote.length) { quote.push(line); continue; }
    closeMeta();
    para.push(line);
  }
  closeAll();
  return {
    title: head.title,
    lede: head.lede,
    sections: head.sections,
    meta: head.meta.length
      ? `<dl class="lg-meta">\n${head.meta.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("\n")}\n</dl>`
      : "",
    body: out.join("\n"),
  };
}

/* ---------------------------------------------------------------- 页面文案 ---- */
/* Static legal page chrome strings; must match app-v2/src/i18n.tsx and SiteFoot.tsx (verified by check-legal.mjs). */
const UI = {
  zh: {
    htmlLang: "zh-CN",
    back: "返回官网首页",
    navMain: "主导航",
    product: "功能介绍",
    plans: "价格",
    openApp: "进入工作台",
    footNav: "页脚导航",
    footCopy: "© Greenroom",
    github: "GitHub",
    other: "English",
    otherLabel: "Switch to English",
    privacy: "隐私政策",
    terms: "服务条款",
    refund: "退款与取消政策",
    colProduct: "产品",
    colResources: "资源",
    colLegal: "法律信息",
    opensource: "开源仓库",
    colContact: "联系我们",
    features: "功能介绍",
    manual: "使用手册",
    manualNav: "手册目录",
    find: "搜索手册",
    findNone: "没有匹配的条目。",
    onThisPage: "本页",
    prev: "上一页",
    next: "下一页",
    turnNav: "翻页",
    manualGroups: [
      { title: "开始", items: ["quickstart"] },
      { title: "日常使用", items: ["pipeline", "materials", "rehearsal", "live", "extension"] },
      { title: "规则与边界", items: ["credits", "troubleshooting", "boundaries"] },
    ],
  },
  en: {
    htmlLang: "en",
    back: "Back to the homepage",
    navMain: "Main navigation",
    product: "Features",
    plans: "Pricing",
    openApp: "Open workspace",
    footNav: "Footer navigation",
    footCopy: "© Greenroom",
    github: "GitHub",
    other: "中文",
    otherLabel: "切换到中文",
    privacy: "Privacy Policy",
    terms: "Terms of Service",
    refund: "Refund & Cancellation Policy",
    colProduct: "Product",
    colResources: "Resources",
    colLegal: "Legal information",
    opensource: "Source repository",
    colContact: "Contact us",
    features: "Features",
    manual: "Manual",
    manualNav: "Manual contents",
    find: "Search the manual",
    findNone: "Nothing matches.",
    onThisPage: "On this page",
    prev: "Previous",
    next: "Next",
    turnNav: "Page navigation",
    manualGroups: [
      { title: "Getting started", items: ["quickstart"] },
      { title: "Everyday use", items: ["pipeline", "materials", "rehearsal", "live", "extension"] },
      { title: "Rules and limits", items: ["credits", "troubleshooting", "boundaries"] },
    ],
  },
};

/* 落地页顶栏那只猫和页脚那颗地球用的是 lucide 的图标。这两页取不到打包后的组件，
   把用到的两个图形按原样描下来（lucide 的线宽统一 2，24 网格）。 */
const ICON = {
  back: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>',
  globe: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/></svg>',
  github:
    '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 2-2.64-.5-5.36-.5-8 0-2-2-3-2-3-2-.3 1.15-.3 2.35 0 3.5A5.4 5.4 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4"/><path d="M9 18c-4.51 2-5-2-7-2"/></svg>',
};

/* ------------------------------------------------------------------ 字体 ---- */
/* 两支字都取自官网那份专用子集：app-v2/public/fonts 下三个文件，声明写在
   app-v2/src/styles/site-fonts.generated.css，由 scripts/build-fonts.mjs 生成。
   这里把那份声明原样内联进每页的 <style>，再在 head 里写死预取。

   原来是另一条路：@fontsource 把思源宋体按字符区间切成 101 片，这个脚本挑出文档
   用得到的那些片复制到 legal/fonts 与 manual/fonts。挑得再准也是十二个文件 863 KB，
   而且两处各存一份。换成子集之后是三个文件 403 KB，与官网 React 那几页共用同一批
   文件、同一份缓存。

   地址用 /fonts/… 的绝对路径。这两族页面线上会从 /legal/privacy.html 被 308 到
   /legal/privacy，相对地址在两种情形下指向不同的目录，绝对地址两种都对。 */
const FONT_CSS = join(ROOT, "app-v2/src/styles/site-fonts.generated.css");
if (!existsSync(FONT_CSS)) {
  throw new Error("缺少 app-v2/src/styles/site-fonts.generated.css：先跑 node scripts/build-fonts.mjs");
}
const fontCss = () => stripComments(readFileSync(FONT_CSS, "utf8"));

/* 文档正文的 **强调** 走 600 那一支，而且第一屏就有，所以三支全预取。 */
const FONT_PRELOAD = ["serif-sc-400", "serif-sc-600", "eb-garamond-latin"]
  .map((n) => `<link rel="preload" href="/fonts/${n}.woff2" as="font" type="font/woff2" crossorigin />`)
  .join("\n");

/* ------------------------------------------------------------------ 样式 ---- */
/* 数值全部取自 app-v2/src/styles/landing.css：色值那六个、圆角 2、边距 --edge、
   内容宽 1300、栏高 52、发丝线两档、字体栈、缓动曲线。 */
const CSS = `
  :root {
    color-scheme: light;
    --paper: #f6f4ef;
    --paper-2: #edeae1;
    --ink: #1c1c1c;
    --text: #2d2d2d;
    --muted: #777570;
    --red: #b13a25;
    --radius: 2px;
    --edge: clamp(20px, 4.4vw, 63px);
    --wide: 1300px;
    --nav-h: 56px;
    --hairline-soft: rgba(28, 28, 28, 0.09);
    --ease: cubic-bezier(0.16, 1, 0.3, 1);
    --serif: "EB Garamond Variable", "Site Serif SC", serif;
    /* 正文行长：拉丁按字符数，中文按 em —— ch 是「0」的宽度、约半个汉字，
       用它量中文会短掉一半。落地页标题那两条也是这么分的。
       挡位是照着别人的法务页量出来的（都在 1440 宽下量的）：
       Anthropic 正文栏 640 居中、17px/1.55；Manus 768 居中、16px/1.5；
       OpenAI 669、17px/1.65，左边另挂一条固定目录。三家都居中，没有一家把正文
       贴在页面左边。这里取 66ch（约 507px，一行中位 69 个字符）与 38em（608px，
       一行 38 个汉字）：比那三家略窄，是为了守住一行 65-75 个字符这一档。 */
    --measure: 66ch;
  }

  :root:lang(zh) { --measure: 37em; }

  *, *::before, *::after { box-sizing: border-box; }

  /* 竖着三段：顶栏、正文、页脚。正文占满剩下的高度，页脚才落在窗口底边 ——
     不然文档短、屏幕高的时候，深墨色的页脚会停在半空，底下露出一条纸白。
     用 dvh 不用 vh：手机地址栏收起展开时 vh 会跳。 */
  body {
    display: flex;
    flex-direction: column;
    min-height: 100dvh;
    margin: 0;
    background: var(--paper);
    color: var(--text);
    font-family: var(--serif);
    font-size: 16px;
    font-weight: 400;
    line-height: 1.6;
    -webkit-font-smoothing: antialiased;
  }

  a { color: inherit; -webkit-tap-highlight-color: transparent; }
  a:focus-visible, button:focus-visible { outline: 2px solid var(--red); outline-offset: 3px; }

  /* ---------------------------------------------------------------- 顶栏 ---- */
  /* 官网顶栏：三分栏，字标靠左、导航居中、行动靠右，栏高 52，内容宽 1300。
     落地页那条发丝线是滚过 56px 才出现的；文档页第一屏就在滚，索引性地常挂着
     —— 不跑 JS 也是这个样子。 */
  .lg-nav {
    position: fixed;
    z-index: 30;
    inset: 0 0 auto;
    height: var(--nav-h);
    padding: 0 var(--edge);
    border-bottom: 1px solid var(--hairline-soft);
    background: color-mix(in srgb, var(--paper) 78%, transparent);
    -webkit-backdrop-filter: blur(8px);
    backdrop-filter: blur(8px);
    color: var(--ink);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif;
  }

  .lg-nav-in {
    display: grid;
    height: 100%;
    width: min(100%, var(--wide));
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    margin: 0 auto;
  }

  .lg-mark {
    display: inline-flex;
    align-items: center;
    gap: 9px;
    color: var(--ink);
    text-decoration: none;
    justify-self: start;
  }

  /* 门会开：鼠标移到字标上，门朝里开一点，那道暖光顺势亮起来。
     跟落地页同一套（landing.css 的 .gr-door-mark 那一段）：门是 SVG 里的一组路径，
     绕左边门轴（x=548，画布 1024 里门扇的左边缘）按门轴收窄 —— 出来的就是门扇的
     透视缩短，比在 SVG 里铺 3D perspective 省得多。 */
  .lg-door {
    display: inline-block;
    overflow: hidden;
    width: 22px;
    height: 22px;
    border-radius: 27.5%;
    box-shadow: 0 8px 18px rgba(11, 42, 29, 0.16), 0 0 0 1px rgba(255, 255, 255, 0.22) inset;
  }

  .lg-door svg { display: block; width: 100%; height: 100%; }

  .lg-door .gr-door {
    transform-box: view-box;
    transform-origin: 548px 492px;
    transition: transform 420ms var(--ease);
  }

  .lg-door .gr-light { transition: opacity 420ms var(--ease); }
  .lg-mark:hover .gr-door, .lg-mark:focus-visible .gr-door { transform: scaleX(0.58); }
  .lg-mark:hover .gr-light, .lg-mark:focus-visible .gr-light { opacity: 0.82; }

  /* 字标是一张黑底透明的 PNG，用遮罩上色，所以它跟着 currentColor 走。
     宽 104、比例 1920/332 都是那张图的原始数，跟应用里同一套。 */
  .lg-wordmark {
    display: block;
    width: 104px;
    aspect-ratio: 1920 / 332;
    transform: translateY(1.5px);
    background: var(--ink);
    -webkit-mask: url("/brand/wordmark-ai.png") left center / contain no-repeat;
    mask: url("/brand/wordmark-ai.png") left center / contain no-repeat;
  }

  .lg-nav-mid { display: flex; align-items: center; justify-content: center; min-width: 0; }

  .lg-nav-link {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    padding: 6px 14px;
    color: color-mix(in srgb, var(--ink) 70%, var(--paper));
    /* 14 是落地页顶栏那一档（landing.css 里量的 cursor 值）。这里原来写 16，
       正是那份注释里说「比它大一档、顶栏显得重」被否掉的那个数。 */
    font-size: 14px;
    font-weight: 500;
    text-decoration: none;
    white-space: nowrap;
    transition: color 160ms ease;
  }

  .lg-nav-link:hover { color: var(--ink); }
  /* 当前所在的那一栏用墨色标出。手册九页共用顶栏这一条，所以标的是「你在手册里」，
     不是「你在第几页」——页内定位由左栏那份目录负责。 */
  .lg-nav-link[aria-current="page"] { color: var(--ink); text-decoration: underline; text-underline-offset: 8px; text-decoration-thickness: 1px; }
  .lg-nav-link.is-icon { padding: 6px 10px; color: var(--muted); }
  .lg-nav-actions { display: flex; align-items: center; justify-self: end; gap: 10px; }

  /* 胶囊按钮：小号高 28、14px 字，跟落地页顶栏那颗一样 */
  .lg-pill {
    display: inline-flex;
    height: 36px;
    align-items: center;
    justify-content: center;
    padding: 0 16px;
    border: 1px solid transparent;
    border-radius: 999px;
    background: var(--ink);
    color: var(--paper);
    font-family: inherit;
    font-size: 14px;
    font-weight: 500;
    text-decoration: none;
    white-space: nowrap;
    transition: background 200ms ease, color 200ms ease, transform 200ms ease;
  }

  .lg-pill:hover { transform: translateY(-1px); background: var(--red); }
  .lg-pill:active { transform: translateY(0); }

  .lg-nav-mobile { display: none; position: relative; }
  .lg-nav-mobile > summary { display: flex; align-items: center; justify-content: center; width: 40px; height: 40px; list-style: none; cursor: pointer; }
  .lg-nav-mobile > summary::-webkit-details-marker { display: none; }
  .lg-nav-menu { position: absolute; top: calc(100% + 12px); right: 0; min-width: 220px; padding: 6px; border: 1px solid var(--hairline-soft); border-radius: 10px; background: var(--paper); box-shadow: 0 12px 32px rgb(28 28 28 / .1); }
  .lg-nav-menu > a { display: flex; align-items: center; min-height: 42px; padding: 10px 12px; border-radius: 6px; font-size: 14px; text-decoration: none; }
  .lg-nav-menu > a:hover { background: var(--paper-2); }
  @media (max-width: 900px) {
    .lg-nav-in { grid-template-columns: minmax(0, 1fr) auto; gap: 12px; }
    .lg-nav-mid { display: none; }
    .lg-nav-mobile { display: block; }
    .lg-nav-actions > .lg-nav-link.is-icon { display: none; }
  }
  @supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
    .lg-nav { background: var(--paper); }
  }
  @media (prefers-reduced-transparency: reduce) {
    .lg-nav { background: var(--paper); -webkit-backdrop-filter: none; backdrop-filter: none; }
  }

  /* ---------------------------------------------------------------- 正文 ---- */
  .lg-main { position: relative; flex: 1; padding: calc(var(--nav-h) + 46px) var(--edge) 104px; }

  /* 纸面的颗粒。落地页每一段都压着这一层，法务页也该有，否则纸看着是塑料的。 */
  .lg-grain {
    position: absolute;
    z-index: 0;
    inset: 0;
    pointer-events: none;
    opacity: 0.09;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='150' height='150'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.78' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='.7'/%3E%3C/svg%3E");
    mix-blend-mode: multiply;
  }

  /* 文档栏：一栏，居中。顶栏和页脚照旧走官网那条 1300 的带（左边缘跟落地页
     一模一样），文档本身居中 —— 这是量了三家之后的定法，Anthropic 的顶栏 logo
     贴在 1300 带的左边缘、正文却是 640 居中，跟这里同一个结构。
     上一版把正文贴着带的左边缘排，右边空出七百多像素，标题和信息表一个在左上角
     一个在右上角，中间是一大片空白 —— 那样不好看，也不是任何一家的做法。 */
  .lg-col { position: relative; z-index: 1; width: min(100%, var(--measure)); margin-inline: auto; }

  /* 文档抬头：标题居中（三家都居中），底下一组小字说清是谁在运营、什么时候生效，
     再压一条发丝线收住。没有灰盒子 —— 那种填色卡片三家都没有，飘在角上像个
     忘了收走的挂件。 */
  .lg-head {
    margin-bottom: 44px;
    padding-bottom: 26px;
    border-bottom: 1px solid var(--hairline-soft);
  }

  .lg-back {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    margin-bottom: 30px;
    color: var(--muted);
    font-size: 14px;
    text-decoration: none;
    transition: color 160ms ease;
  }

  .lg-back:hover { color: var(--red); }
  .lg-back svg { flex: none; }

  /* 文档名用站里最大那一档（分节大标那一级，上限 36）。三家的法务页标题是 64、
     64、40，但官网自己早就把巨标拆掉了（落地页首屏只有 30），这里跟着站走，
     取站内最大的一档，不另造字号。 */
  .lg-head h1 {
    margin: 0 0 18px;
    color: var(--ink);
    font-size: clamp(27px, 2.7vw, 36px);
    font-weight: 400;
    font-variation-settings: "opsz" 34;
    line-height: 1.2;
    letter-spacing: -0.015em;
    text-align: center;
    text-wrap: balance;
  }

  :root:lang(zh) .lg-head h1 { line-height: 1.32; letter-spacing: 0; }

  /* 运营信息：三行小字，标签浅、值深。不填色、不描边 —— 它是抬头的一部分，
     不是一张需要框起来的表。 */
  .lg-meta {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 6px 14px;
    margin: 0;
    font-size: 15px;
  }

  .lg-meta dt { color: var(--muted); white-space: nowrap; }
  .lg-meta dd { margin: 0; color: var(--text); text-wrap: pretty; }

  .lg-doc h2 {
    margin: 52px 0 14px;
    color: var(--ink);
    font-size: clamp(19px, 1.6vw, 22px);
    font-weight: 400;
    font-variation-settings: "opsz" 34;
    line-height: 1.3;
    letter-spacing: -0.005em;
  }

  :root:lang(zh) .lg-doc h2 { line-height: 1.45; letter-spacing: 0; }

  .lg-doc h2:first-child { margin-top: 0; }

  /* 表格：只留横线，数字走等宽 */
  .lg-tw { overflow-x: auto; margin: 26px 0; }
  .lg-tw:focus-visible { outline: 2px solid var(--red); outline-offset: 4px; }
  .lg-doc .lg-table-hint { display: none; }
  .lg-doc table { width: 100%; border-collapse: collapse; font-size: 16px; }
  .lg-doc th { text-align: left; font-weight: 400; color: var(--muted); padding: 0 20px 8px 0;
    border-bottom: 1px solid var(--hairline); }
  .lg-doc td { padding: 11px 20px 11px 0; border-bottom: 1px solid var(--hairline-soft);
    vertical-align: top; font-variant-numeric: tabular-nums; }
  .lg-doc tr > *:last-child { padding-right: 0; }

  .lg-doc :is(h2, h3, h4)[id] { scroll-margin-top: calc(var(--nav-h) + 28px); }
  .lg-doc h3 {
    margin: 28px 0 8px;
    color: var(--ink);
    font-size: 18px;
    font-weight: 400;
    line-height: 1.4;
  }

  /* 法务正文比落地页的段落再松一档（1.6 → 1.78）：那边是一句一屏的短句，
     这边是连着读几百字的条款。 */
  .lg-doc p, .lg-doc li { margin: 0; line-height: 1.78; text-wrap: pretty; }
  .lg-doc p { margin: 12px 0; }
  .lg-doc ul { margin: 12px 0; padding-left: 22px; }
  .lg-doc li { margin: 7px 0; }
  .lg-doc li::marker { color: var(--muted); }

  /* 加粗：官网正文字重全是 400，但条款里的「**不**收集」这类否定必须看得见，
     所以这一处提到 600，并且换成墨色。这是整页唯一一处非 400。 */
  .lg-doc strong { color: var(--ink); font-weight: 600; }

  .lg-doc a { color: var(--red); text-decoration: underline; text-underline-offset: 2px; }
  .lg-doc a:hover { text-decoration-thickness: 2px; }

  .lg-doc blockquote {
    margin: 18px 0;
    padding: 14px 16px;
    border: 1px solid var(--hairline-soft);
    border-radius: var(--radius);
    background: var(--paper-2);
    color: var(--muted);
    font-size: 15px;
  }

  .lg-doc blockquote p { margin: 0; }
  .lg-doc code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 14px; }

  /* ---------------------------------------------------------------- 页脚 ---- */
  /* 官网页脚，跟落地页、定价页是同一份（真源见 app-v2/src/components/SiteFoot.tsx
     与 landing.css 的 .lp-foot*）。这两页是独立 HTML，取不到那个组件，所以照同样的
     结构和数值再写一遍，check-legal.mjs 逐条比对两边的栏目与链接。
     结构与尺寸出自 cursor.com（1440 宽实测）：内边距 67 / 边距 / 30；分栏每栏 252、
     栏距 10、行距 45；栏头 14px 浅色，链接 14px、每行高 30；最底一行左边版权、
     右边语言。底色跟它反过来是墨色：它整页收尾是浅的，页脚同底才不出现孤立色带；
     我们落地页收尾是深色那一块，页脚接着深下去，法务页则是纸白正文加一条墨色收口。 */
  .lg-foot {
    padding: clamp(44px, 5vw, 67px) var(--edge) 30px;
    border-top: 1px solid rgba(246, 244, 239, 0.16);
    background: var(--ink);
    color: rgba(246, 244, 239, 0.64);
    font-size: 14px;
  }

  .lg-foot-in { width: min(100%, var(--wide)); margin: 0 auto; }

  .lg-foot-cols {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 252px));
    column-gap: 10px;
    row-gap: 45px;
    margin-bottom: 45px;
  }

  .lg-foot-cols > div { display: flex; min-width: 0; flex-direction: column; }

  .lg-foot-cols h2 {
    margin: 0 0 4px;
    color: rgba(246, 244, 239, 0.5);
    font-size: 14px;
    font-weight: 400;
    letter-spacing: 0.01em;
  }

  .lg-foot a {
    display: inline-flex;
    min-height: 30px;
    width: fit-content;
    max-width: 100%;
    align-items: center;
    color: rgba(246, 244, 239, 0.82);
    text-decoration: none;
    transition: color 160ms ease;
  }

  .lg-foot a:hover { color: var(--paper); }
  /* 当前正在读的那一份：提亮到纸色，再加一条下划线 */
  .lg-foot a[aria-current="page"] { color: var(--paper); text-decoration: underline; text-underline-offset: 3px; }

  .lg-foot-bar { display: flex; align-items: center; flex-wrap: wrap; gap: 16px; color: rgba(246, 244, 239, 0.5); }

  /* 语言：落地页页脚那颗软底胶囊。这里只有两种语言，所以它是一个直接换过去的
     链接，不是一张要点开的菜单 —— 形状照抄，行为按两项的情形简化。 */
  .lg-lang {
    display: inline-flex;
    height: 34px;
    align-items: center;
    gap: 7px;
    margin-left: auto;
    padding: 0 13px;
    border-radius: 999px;
    background: rgba(246, 244, 239, 0.1);
    color: rgba(246, 244, 239, 0.86);
    font-size: 14px;
    text-decoration: none;
    transition: background 160ms ease, color 160ms ease;
  }

  .lg-foot .lg-lang:hover { background: rgba(246, 244, 239, 0.16); color: var(--paper); }
  .lg-lang svg { flex: none; opacity: 0.75; }

  /* ---------------------------------------------------------------- 窄屏 ---- */
  /* 内容带装不下「正文那么宽的标题 + 右边那张表」时（约 1050 起），抬头收成一列，
     表落到标题下面，两者都收在正文那一栏里，左边缘照旧对齐。 */
  @media (max-width: 700px) {
    .lg-tw.is-wide table { min-width: 610px; }
    .lg-tw.is-wide td:first-child { min-width: 130px; }
    .lg-doc .lg-table-hint { display: block; color: var(--muted); font-size: 14px; margin-bottom: -12px; }
    .lg-main { padding-top: calc(var(--nav-h) + 30px); padding-bottom: 72px; }
    .lg-doc h2 { margin-top: 36px; }
  }

  @media (max-width: 560px) {
    /* 顶栏这一档与落地页逐值对齐（landing.css 的同一条媒体查询）：栏高降到 50，
       中间那几条链接让位——375 的屏放不下「字标 + 几条链接 + 胶囊」，页脚里同样有。
       断点原来写 700，比落地页早一档，同一个站的顶栏在 560 到 700 之间长得不一样。 */
    :root { --nav-h: 56px; }
    .lg-nav-actions { gap: 6px; }
    .lg-pill { padding-inline: 12px; font-size: 13px; }
    .lg-nav-mid { display: none; }
    .lg-foot nav { margin-left: 0; }
    .lg-foot-cols { grid-template-columns: repeat(2, minmax(0, 1fr)); row-gap: 24px; }
    .lg-meta { grid-template-columns: minmax(0, 1fr); gap: 0; }
    .lg-meta dt { margin-top: 12px; }
    .lg-meta dt:first-of-type { margin-top: 0; }
    .lg-meta dt:not(:first-of-type) + dd { margin-top: 2px; }
  }

  @media (prefers-reduced-motion: reduce) {
    * { transition-duration: 0.01ms !important; }
    /* 门不开：这一档下不做位移 */
    .lg-mark:hover .gr-door { transform: none !important; }
  }

  /* ---- 手册目录 -------------------------------------------------------------
     手册是同一副长相的第二个族。法务页只有两份、互不引用，所以没有目录；手册有九页，
     读者需要在页与页之间走动。这里不另起一栏侧边目录——那会在 /manual 下开出第二套
     版面，跟「留白全站只有一处定义」那条硬标准打架。改成正文之上的一条横排目录，
     当前那一份用墨色标出，其余是正文色。 */
  .lg-toc { margin: 0 0 34px; padding-top: 14px; border-top: 1px solid var(--hairline-soft); }
  .lg-toc h2 { margin: 0 0 6px; font-size: 13px; font-weight: 400; letter-spacing: 0.06em;
    text-transform: uppercase; color: var(--muted); }
  .lg-toc ol { margin: 0; padding: 0; list-style: none; display: flex; flex-wrap: wrap; gap: 0 20px; }
  .lg-toc a { display: inline-flex; align-items: baseline; gap: 7px; text-decoration: none;
    color: var(--text); font-size: 15px; line-height: 1.95; }
  .lg-toc a:hover { color: var(--red); }
  .lg-toc a[aria-current="page"] { color: var(--ink); }
  .lg-toc .n { color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
`;

/* 上面那些说明是给改代码的人看的，不必发到浏览器里去（站里其他样式表经 Vite
   压缩，注释本来也不上线）。留一行空行，源码看着还是分段的。 */
const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\n{3,}/g, "\n\n");

/* 开机脚本只剩一件事：语言对不上就换到另一份。这两页是静态 HTML，不经过前端路由，
   而链接过来的地方（页脚、登录页、设置里）不一定知道该给哪一份地址 —— 所以这里
   自己兜住：用 replace 跳，后退键不会卡在中间那一步。
   主题不再判：这两页跟落地页一样定死纸白（见文件头）。 */
const boot = (lang, otherHref) => `
(function () {
  try {
    var want = localStorage.getItem("gr_lang") === "en" ? "en" : "zh";
    if (want !== ${JSON.stringify(lang)}) location.replace(${JSON.stringify(otherHref)} + location.hash);
  } catch (e) {
    /* 无痕模式读不到 localStorage：留中文，页面本身照旧能读 */
  }
})();
`;

/* 语言按钮不只是跳转：它要把选择写回 gr_lang，否则跳过去马上被上面那段兜回来。
   写回之后，同一个域名下开着的应用标签页会收到 storage 事件跟着换，
   跟在应用里点语言是同一个效果。 */
const swap = (otherLang, otherHref) => `
(function () {
  var menu = document.querySelector(".lg-nav-mobile");
  if (menu) {
    document.addEventListener("pointerdown", function (event) { if (!menu.contains(event.target)) menu.removeAttribute("open"); });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && menu.open) { menu.removeAttribute("open"); menu.querySelector("summary").focus({preventScroll:true}); }
    });
  }
  var a = document.getElementById("langswap");
  if (!a) return;
  a.addEventListener("click", function (e) {
    e.preventDefault();
    try { localStorage.setItem("gr_lang", ${JSON.stringify(otherLang)}); } catch (err) { /* 无痕模式 */ }
    location.href = ${JSON.stringify(otherHref)} + location.hash;
  });
})();
`;

/* 顶栏与页脚：法务页与手册共用这一份标记。抽出来是因为 check-legal 第 10 节会拿
   React 那份页脚逐项比对，两处各写一份必然漂。 */
const NAV = (ui, current) => `<header class="lg-nav">
  <div class="lg-nav-in">
    <a class="lg-mark" href="/" aria-label="greenroom">
      <span class="lg-door" aria-hidden="true">${MARK_SVG}</span>
      <span class="lg-wordmark" role="img" aria-label="greenroom"></span>
    </a>
    <nav class="lg-nav-mid" aria-label="${ui.navMain}">
      <a class="lg-nav-link" href="/#work">${ui.product}</a>
      <a class="lg-nav-link" href="/pricing">${ui.plans}</a>
      <a class="lg-nav-link" href="/manual/quickstart.html"${current === "manual" ? ' aria-current="page"' : ""}>${ui.manual}</a>
    </nav>
    <div class="lg-nav-actions">
      <a class="lg-nav-link is-icon" href="https://github.com/YunyueLi/greenroom" target="_blank" rel="noreferrer" aria-label="${ui.opensource}" title="${ui.opensource}">${ICON.github}</a>
      <a class="lg-pill" href="/app">${ui.openApp}</a>
      <details class="lg-nav-mobile"><summary aria-label="${ui.navMain}"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg></summary><nav class="lg-nav-menu" aria-label="${ui.navMain}"><a href="/#work">${ui.product}</a><a href="/pricing">${ui.plans}</a><a href="/manual/quickstart.html">${ui.manual}</a><a href="https://github.com/YunyueLi/greenroom" target="_blank" rel="noreferrer">GitHub</a></nav></details>
    </div>
  </div>
</header>`;

const FOOT = (ui, lang, suffix, doc, otherLang, otherHref) => {
  /* 页脚法务链接指向同语言的政策；退款与取消入口直达服务条款付款章节，避免复制一份会漂移的规则。 */
  const legal = [
    { key: "privacy", href: `/legal/privacy${suffix}`, text: ui.privacy },
    { key: "terms", href: `/legal/terms${suffix}`, text: ui.terms },
    { key: "refund", href: `/legal/terms${suffix}#refunds`, text: ui.refund },
  ];
  return `<footer class="lg-foot">
  <div class="lg-foot-in">
    <nav class="lg-foot-cols" aria-label="${ui.footNav}">
      <div>
        <h2>${ui.colProduct}</h2>
        <a href="/#work">${ui.features}</a>
        <a href="/pricing">${ui.plans}</a>
        <a href="/app">${ui.openApp}</a>
      </div>
      <div>
        <h2>${ui.colResources}</h2>
        <a href="/manual/quickstart${suffix}">${ui.manual}</a>
        <a href="https://github.com/YunyueLi/greenroom" target="_blank" rel="noreferrer">${ui.github}</a>
      </div>
      <div>
        <h2>${ui.colLegal}</h2>
${legal
  .map((l) => `        <a href="${l.href}"${l.key === doc ? ' aria-current="page"' : ""}>${l.text}</a>`)
  .join("\n")}
      </div>
      <div>
        <h2>${ui.colContact}</h2>
        <a href="mailto:privacy@ungetsu.net">privacy@ungetsu.net</a>
      </div>
    </nav>
    <div class="lg-foot-bar">
      <span>${ui.footCopy}</span>
      <a class="lg-lang" id="langswap" href="${otherHref}" hreflang="${UI[otherLang].htmlLang}" aria-label="${ui.otherLabel}">${ICON.globe}${ui.other}</a>
    </div>
  </div>
</footer>`;
};

function page({ lang, title, desc, docTitle, docMeta, body, doc, otherLang, otherHref, toc = "" }) {
  const ui = UI[lang];
  const suffix = lang === "zh" ? ".html" : ".en.html";
  return `<!doctype html>
<html lang="${ui.htmlLang}"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title} · greenroom</title>
<meta name="description" content="${esc(desc)}" />
<link rel="icon" type="image/svg+xml" href="/icon.svg" />
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png" />
<link rel="alternate" hreflang="${UI[otherLang].htmlLang}" href="${otherHref}" />
${FONT_PRELOAD}
<style>
${fontCss()}
${stripComments(CSS)}</style>
<script>${boot(lang, otherHref)}</script></head>
<body>
${NAV(ui, null)}
<main class="lg-main">
  <span class="lg-grain" aria-hidden="true"></span>
  <div class="lg-col">
    <a class="lg-back" href="/">${ICON.back}${ui.back}</a>
${toc}
    <header class="lg-head">
      <h1>${docTitle}</h1>
      ${docMeta}
    </header>
    <article class="lg-doc">
${body}
    </article>
  </div>
</main>
${FOOT(ui, lang, suffix, doc, otherLang, otherHref)}
<script>${swap(otherLang, otherHref)}</script></body></html>`;
}

/* 一件文档 = 两份产物。中文那份保持原来的文件名（外链和收藏夹里已经有它了），
   英文那份加 .en。 */
const DOCS = [
  {
    out: "privacy",
    zh: {
      src: "docs/legal/privacy.md",
      title: "隐私政策",
      desc: "Greenroom 处理哪些信息、这些信息存放在哪里、什么情况下会发送给第三方，以及你如何导出或删除它们。",
    },
    en: {
      src: "docs/legal/privacy.en.md",
      title: "Privacy Policy",
      desc: "What information Greenroom handles, where it is stored, when it is sent to a third party, and how to export or delete it.",
    },
  },
  {
    out: "terms",
    zh: {
      src: "docs/legal/terms.md",
      title: "服务条款",
      desc: "Greenroom 提供什么服务、你的内容归谁所有、AI 生成内容由谁负责、费用与退款如何处理，以及适用法律。",
    },
    en: {
      src: "docs/legal/terms.en.md",
      title: "Terms of Service",
      desc: "What Greenroom provides, who owns your content, who is responsible for AI output, how costs and refunds work, and the governing law.",
    },
  },
];


/* ---------------------------------------------------------------- 手册外壳 ----
   法务页是单栏长文，两份互不引用，所以没有导航。手册是九页互相引用的读物，需要
   常驻目录、本页小节、上下页和搜索。这一套版面只在 /manual 下生效，法务页不动。

   视觉全部沿用官网的纸面语言：暖纸底、墨字、朱红只出现在「当前在这里」这一处、
   发丝线分栏、2px 直角。层级靠字号与留白撑，不套卡片（产品设计原则第一条）。
   序号留着，因为这九页真的有先后——按一次求职从头到尾排；它只出现在目录里做
   定位，不摆到正文标题上面去。
   ---------------------------------------------------------------------------- */
const MANUAL_CSS = `
  .mn-wrap { width: min(100%, var(--wide)); margin: 0 auto; padding: 0 var(--edge);
    display: grid; grid-template-columns: 236px minmax(0, 1fr) 176px; align-items: start; }

  /* 目录 */
  .mn-side { position: sticky; top: var(--nav-h); align-self: start;
    max-height: calc(100vh - var(--nav-h)); overflow-y: auto; overscroll-behavior: contain;
    padding: 40px 28px 56px 0; border-right: 1px solid var(--hairline-soft); }
  .mn-find { position: relative; margin-bottom: 26px; }
  .mn-find input { width: 100%; padding: 6px 0 7px 22px; border: 0; border-radius: 0;
    border-bottom: 1px solid var(--hairline); background: transparent; color: var(--ink);
    font: inherit; font-size: 15px; }
  .mn-find input::placeholder { color: var(--muted); }
  .mn-find input:focus { outline: none; border-bottom-color: var(--ink); }
  .mn-find svg { position: absolute; left: 0; top: 9px; width: 14px; height: 14px;
    stroke: var(--muted); fill: none; stroke-width: 2; }
  .mn-group { margin-bottom: 22px; }
  .mn-group > p { margin: 0 0 6px; font-size: 14px; color: var(--muted); }
  .mn-group ol { margin: 0; padding: 0; list-style: none; }
  .mn-group li { position: relative; }
  .mn-group a { display: grid; grid-template-columns: 22px minmax(0, 1fr); gap: 8px;
    padding: 5px 0 5px 10px; margin-left: -11px; text-decoration: none; color: var(--text);
    font-size: 15px; line-height: 1.45; border-left: 1px solid transparent; }
  .mn-group a:hover { color: var(--ink); }
  .mn-group a .i { color: var(--muted); font-size: 13px; font-variant-numeric: tabular-nums;
    padding-top: 2px; }
  .mn-group a[aria-current="page"] { color: var(--ink); border-left-color: var(--red); }
  .mn-group a[aria-current="page"] .i { color: var(--red); }
  .mn-none { display: none; margin: 0; font-size: 14px; color: var(--muted); }
  .mn-side.is-empty .mn-none { display: block; }
  .mn-side.is-empty .mn-group { display: none; }

  /* 正文 */
  .mn-body { padding: 40px 56px 96px; min-width: 0; }
  .mn-body > .lg-doc { max-width: var(--measure); }
  .mn-head { max-width: var(--measure); margin-bottom: 34px; }
  .mn-head h1 { margin: 0 0 10px; font-size: 40px; line-height: 1.14; letter-spacing: -0.015em;
    font-weight: 400; color: var(--ink); }
  .mn-head .mn-lede { margin: 0; font-size: 19px; line-height: 1.65; color: var(--text); }
  .mn-head .lg-meta { margin: 22px 0 0; padding-top: 16px; border-top: 1px solid var(--hairline-soft); }

  /* 本页 */
  .mn-toc { position: sticky; top: var(--nav-h); align-self: start;
    max-height: calc(100vh - var(--nav-h)); overflow-y: auto;
    padding: 46px 0 56px 20px; border-left: 1px solid var(--hairline-soft); }
  .mn-toc p { margin: 0 0 8px; font-size: 14px; color: var(--muted); }
  .mn-toc a { display: block; padding: 4px 0; font-size: 14px; line-height: 1.45;
    color: var(--muted); text-decoration: none; }
  .mn-toc a:hover { color: var(--ink); }
  .mn-toc a.is-here { color: var(--ink); }

  /* 上下页 */
  .mn-turn { display: grid; grid-template-columns: 1fr 1fr; gap: 0;
    max-width: var(--measure); margin-top: 64px; border-top: 1px solid var(--hairline); }
  .mn-turn a { padding: 20px 0; text-decoration: none; color: var(--ink); }
  .mn-turn a + a { padding-left: 24px; border-left: 1px solid var(--hairline-soft); }
  .mn-turn a:only-child, .mn-turn a.is-next:first-child { grid-column: 2; text-align: right; }
  .mn-turn span { display: block; font-size: 14px; color: var(--muted); margin-bottom: 3px; }
  .mn-turn strong { font-weight: 400; font-size: 18px; }
  .mn-turn a:hover strong { color: var(--red); }

  /* 有序步骤：序号退到页边，正文自己成段 */
  .lg-doc ol.lg-steps { counter-reset: st; list-style: none; margin: 20px 0 26px; padding: 0; }
  .lg-doc ol.lg-steps > li { counter-increment: st; position: relative; padding-left: 34px;
    margin-bottom: 14px; }
  .lg-doc ol.lg-steps > li::before { content: counter(st); position: absolute; left: 0; top: 1px;
    color: var(--muted); font-variant-numeric: tabular-nums; }

  @media (max-width: 1160px) {
    .mn-wrap { grid-template-columns: 220px minmax(0, 1fr); }
    .mn-toc { display: none; }
    .mn-body { padding-right: 0; }
  }
  @media (max-width: 860px) {
    .mn-wrap { grid-template-columns: minmax(0, 1fr); }
    .mn-side { position: static; max-height: none; overflow: visible; border-right: 0;
      border-bottom: 1px solid var(--hairline-soft); padding: 26px 0 22px; }
    .mn-group ol { columns: 2; column-gap: 24px; }
    .mn-body { padding: 30px 0 72px; }
    .mn-head h1 { font-size: 31px; }
    .mn-head .mn-lede { font-size: 17px; }
  }
  @media (max-width: 560px) {
    .mn-group ol { columns: 1; }
    .mn-turn { grid-template-columns: minmax(0, 1fr); }
    .mn-turn a + a { padding-left: 0; border-left: 0; border-top: 1px solid var(--hairline-soft); }
    .mn-turn a:only-child, .mn-turn a.is-next:first-child { grid-column: 1; text-align: left; }
  }
`;

/* 目录里的搜索与右栏的滚动跟随。两件都退得干净：脚本不跑，目录照旧是一列可点的
   链接，正文一个字不少（法务页那条「不跑 JS 也读得完」的承诺对手册同样成立）。 */
const manualJs = (index) => `
(function(){
  var q=document.getElementById("mn-q"), side=document.querySelector(".mn-side");
  var IDX=${JSON.stringify(index)};
  if(q&&side){
    var items=[].slice.call(side.querySelectorAll(".mn-group li"));
    q.addEventListener("input",function(){
      var v=q.value.trim().toLowerCase(), hit=0;
      items.forEach(function(li){
        var k=(li.getAttribute("data-k")||"").toLowerCase();
        var on=!v||k.indexOf(v)>=0;
        li.style.display=on?"":"none";
        if(on)hit++;
      });
      side.classList.toggle("is-empty",v&&!hit);
      [].slice.call(side.querySelectorAll(".mn-group")).forEach(function(g){
        var any=[].slice.call(g.querySelectorAll("li")).some(function(li){return li.style.display!=="none"});
        g.style.display=any?"":"none";
      });
    });
    q.addEventListener("keydown",function(e){ if(e.key==="Escape"){q.value="";q.dispatchEvent(new Event("input"));} });
  }
  var links=[].slice.call(document.querySelectorAll(".mn-toc a"));
  var heads=links.map(function(a){return document.getElementById(a.getAttribute("href").slice(1))}).filter(Boolean);
  if(!heads.length)return;
  function mark(){
    var y=window.scrollY+140, at=0;
    heads.forEach(function(h,i){ if(h.offsetTop<=y)at=i; });
    links.forEach(function(a,i){ a.classList.toggle("is-here",i===at); });
  }
  var t=null;
  addEventListener("scroll",function(){ if(t)return; t=requestAnimationFrame(function(){t=null;mark();}); },{passive:true});
  mark();
})();
`;

const SEARCH_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';

/* 手册的一页。顶栏与页脚跟法务页共用同一份标记，改一处两边都跟着变。 */
function manualPage({ lang, title, desc, docTitle, docMeta, lede, body, sections, out, otherLang, otherHref, index }) {
  const ui = UI[lang];
  const suffix = lang === "zh" ? ".html" : ".en.html";
  const at = MANUAL.findIndex((d) => d.out === out);
  const prev = MANUAL[at - 1];
  const next = MANUAL[at + 1];
  const GROUPS = ui.manualGroups;

  const side = GROUPS.map((g) => {
    const items = g.items
      .map((slug) => {
        const i = MANUAL.findIndex((d) => d.out === slug);
        const d = MANUAL[i];
        const here = d.out === out ? ' aria-current="page"' : "";
        return `          <li data-k="${esc(d[lang].title + " " + d[lang].keys)}"><a href="/manual/${d.out}${suffix}"${here}><span class="i">${String(i + 1).padStart(2, "0")}</span><span>${d[lang].title}</span></a></li>`;
      })
      .join("\n");
    return `      <nav class="mn-group" aria-label="${g.title}">\n        <p>${g.title}</p>\n        <ol>\n${items}\n        </ol>\n      </nav>`;
  }).join("\n");

  const toc = sections.length
    ? `    <aside class="mn-toc" aria-label="${ui.onThisPage}">\n      <p>${ui.onThisPage}</p>\n${sections
        .map((s) => `      <a href="#${s.id}">${s.text}</a>`)
        .join("\n")}\n    </aside>`
    : `    <aside class="mn-toc" aria-hidden="true"></aside>`;

  const turn = [
    prev ? `      <a href="/manual/${prev.out}${suffix}"><span>${ui.prev}</span><strong>${prev[lang].title}</strong></a>` : "",
    next ? `      <a class="is-next" href="/manual/${next.out}${suffix}"><span>${ui.next}</span><strong>${next[lang].title}</strong></a>` : "",
  ].filter(Boolean).join("\n");

  return `<!doctype html>
<html lang="${ui.htmlLang}"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title} · greenroom</title>
<meta name="description" content="${esc(desc)}" />
<link rel="icon" type="image/svg+xml" href="/icon.svg" />
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png" />
<link rel="alternate" hreflang="${UI[otherLang].htmlLang}" href="${otherHref}" />
${FONT_PRELOAD}
<style>
${fontCss()}
${stripComments(CSS)}
${stripComments(MANUAL_CSS)}</style>
<script>${boot(lang, otherHref)}</script></head>
<body>
${NAV(ui, "manual")}
<main class="lg-main">
  <span class="lg-grain" aria-hidden="true"></span>
  <div class="mn-wrap">
    <div class="mn-side">
      <div class="mn-find">
        ${SEARCH_ICON}
        <input id="mn-q" type="search" autocomplete="off" placeholder="${ui.find}" aria-label="${ui.find}" />
      </div>
      <p class="mn-none">${ui.findNone}</p>
${side}
    </div>
    <div class="mn-body">
      <header class="mn-head">
        <h1>${docTitle}</h1>
        ${lede ? `<p class="mn-lede">${lede}</p>` : ""}
        ${docMeta}
      </header>
      <article class="lg-doc">
${body}
      </article>
${turn ? `      <nav class="mn-turn" aria-label="${ui.turnNav}">\n${turn}\n      </nav>` : ""}
    </div>
${toc}
  </div>
</main>
${FOOT(ui, lang, suffix, null, otherLang, otherHref)}
<script>${swap(otherLang, otherHref)}</script>
<script>${manualJs(index)}</script></body></html>`;
}

/* ---------------------------------------------------------------- 使用手册 ---- */
/* 手册跟法务页共用顶栏、页脚、纸面配色和同一批字体切片，只有两处不同：地址在
   /manual 下；正文之上多一条横排目录，因为手册是多页互相引用的，法务那两页不是。
   次序按一次求职的先后排，不按内部模块排。 */
const MANUAL = [
  {
    out: "quickstart",
    zh: { src: "docs/manual/quickstart.md", title: "快速上手", keys: "入门 开始 第一次 注册 简历 招聘信息",
      desc: "第一次使用 Greenroom：放入简历、建立一条机会、准备材料、练一遍，以及左栏八个入口各自什么时候用。" },
    en: { src: "docs/manual/quickstart.en.md", title: "Quick start", keys: "getting started first resume posting",
      desc: "Your first session: bring in a resume, create an opportunity, prepare its materials, rehearse, and when to use each of the eight entries." },
  },
  {
    out: "pipeline",
    zh: { src: "docs/manual/pipeline.md", title: "机会与管线", keys: "机会 管线 阶段 匹配分 更新进度 看板 列",
      desc: "建立机会、推进阶段、读回投递进展，以及匹配分与匹配报告怎么看。" },
    en: { src: "docs/manual/pipeline.en.md", title: "Opportunities and pipeline", keys: "opportunity pipeline stage fit score progress board columns",
      desc: "Creating opportunities, moving stages, reading progress back in, and how to read the fit score and report." },
  },
  {
    out: "materials",
    zh: { src: "docs/manual/materials.md", title: "材料准备", keys: "定制简历 匹配报告 公司调研 面试逐字稿 经历库 出处 分享",
      desc: "导入、保存、语言与岗位版本、事实核对、导出、邮件草稿与只读分享。" },
    en: { src: "docs/manual/materials.en.md", title: "Preparing materials", keys: "tailored resume fit report research script story bank sources sharing",
      desc: "Importing, saving, language and role variants, fact checking, exports, email drafts, and read-only sharing." },
  },
  {
    out: "rehearsal",
    zh: { src: "docs/manual/rehearsal.md", title: "模拟面试与复盘", keys: "模拟 练习 复盘 轮次 口径",
      desc: "怎么排一场模拟面试、复盘看什么，以及先练口径再练流利度的理由。" },
    en: { src: "docs/manual/rehearsal.en.md", title: "Rehearsal and debrief", keys: "rehearsal mock debrief rounds",
      desc: "Running a rehearsal, what the debrief gives you, and why to settle the facts before the delivery." },
  },
  {
    out: "live",
    zh: { src: "docs/manual/live.md", title: "实时助手", keys: "实时 提词 收音 虚拟声卡 耳机 共享音频 第二块屏 快捷键 转写",
      desc: "三种收音方式怎么选、开始之前要确认的四项、第二块屏的限制，以及转写在服务端进行这件事。" },
    en: { src: "docs/manual/live.en.md", title: "Live assistant", keys: "live prompts audio capture virtual device headphones share second screen shortcuts transcription",
      desc: "Choosing among three capture routes, four things to confirm before you start, the second screen's limits, and where transcription runs." },
  },
  {
    out: "extension",
    zh: { src: "docs/manual/extension.md", title: "浏览器扩展", keys: "扩展 插件 安装 授权 代填 申请表",
      desc: "扩展怎么安装、怎么授权、读取什么，以及代填申请表的边界。" },
    en: { src: "docs/manual/extension.en.md", title: "Browser extension", keys: "extension install grant access autofill application",
      desc: "Installing and updating the extension, granting access, understanding page access, and reviewing assisted form filling." },
  },
  {
    out: "credits",
    zh: { src: "docs/manual/credits.md", title: "Credits 与计价", keys: "Credits 计价 价格 档位 通行证 加油包 退款 流水 发票",
      desc: "主要方案、每项任务大约消耗多少 Credits，以及失败是否计费、Credits 用尽后如何处理。" },
    en: { src: "docs/manual/credits.en.md", title: "Credits and pricing", keys: "credits pricing plans pass top-up refund ledger",
      desc: "Plans, estimated action costs, billing and recovery, cancellation, and refunds." },
  },
  {
    out: "troubleshooting",
    zh: { src: "docs/manual/troubleshooting.md", title: "常见问题", keys: "问题 排错 报错 登录 收音 扩展 生成 联系",
      desc: "按位置分组的常见问题：登录、实时助手、浏览器扩展、材料与生成，每条给出下一步。" },
    en: { src: "docs/manual/troubleshooting.en.md", title: "Troubleshooting", keys: "problems errors sign-in audio extension generation contact",
      desc: "Problems grouped by where they show up — signing in, live assistant, extension, material — each with a next step." },
  },
  {
    out: "boundaries",
    zh: { src: "docs/manual/boundaries.md", title: "使用边界与数据", keys: "边界 不做什么 隐私 数据 合规 检测 模型出错 保证",
      desc: "产品做什么、不做什么，数据在哪里，使用前需要自行确认的规则，以及必须人工核对的几项。" },
    en: { src: "docs/manual/boundaries.en.md", title: "Boundaries and data", keys: "boundaries privacy data compliance detection model errors promises",
      desc: "What the product does and does not do, where your data lives, what to confirm yourself, and what to check by hand." },
  },
];


/* 目录是每一页都要印一份的，当前那一份用 aria-current 标出来。序号写在链接里，
   读者能判断自己在第几页；这一族只有一页时目录照样出，加页只需往上面的数组里加。 */
const manualToc = (lang, current) => {
  const ui = UI[lang];
  const suffix = lang === "zh" ? ".html" : ".en.html";
  const items = MANUAL.map((d, i) => {
    const n = String(i + 1).padStart(2, "0");
    const here = d.out === current ? ' aria-current="page"' : "";
    return `        <li><a href="/manual/${d.out}${suffix}"${here}><span class="n">${n}</span>${d[lang].title}</a></li>`;
  }).join("\n");
  return `    <nav class="lg-toc" aria-label="${ui.manualNav}">\n      <h2>${ui.manual}</h2>\n      <ol>\n${items}\n      </ol>\n    </nav>`;
};

for (const d of DOCS) {
  const variants = [
    { lang: "zh", ...d.zh, file: `${d.out}.html`, otherLang: "en", otherHref: `/legal/${d.out}.en.html` },
    { lang: "en", ...d.en, file: `${d.out}.en.html`, otherLang: "zh", otherHref: `/legal/${d.out}.html` },
  ];
  for (const v of variants) {
    const md = readFileSync(join(ROOT, v.src), "utf8");
    const parts = render(md);
    const html = page({ ...v, docTitle: parts.title, docMeta: parts.meta, body: parts.body, doc: d.out });
    OUTS.forEach((dir) => writePage(dir, v.file, html));
    console.log("渲染", v.file);
  }
}

/* 手册各页。索引给目录里的搜索用：页名加关键词，中英各一份。 */

for (const d of MANUAL) {
  const variants = [
    { lang: "zh", ...d.zh, file: `${d.out}.html`, otherLang: "en", otherHref: `/manual/${d.out}.en.html` },
    { lang: "en", ...d.en, file: `${d.out}.en.html`, otherLang: "zh", otherHref: `/manual/${d.out}.html` },
  ];
  for (const v of variants) {
    const parts = render(readFileSync(join(ROOT, v.src), "utf8"));
    const index = MANUAL.map((m) => ({ t: m[v.lang].title, k: m[v.lang].keys, u: `/manual/${m.out}${v.lang === "zh" ? ".html" : ".en.html"}` }));
    const html = manualPage({
      ...v,
      docTitle: parts.title,
      docMeta: parts.meta,
      lede: parts.lede,
      body: parts.body,
      sections: parts.sections,
      out: d.out,
      index,
    });
    MANUAL_OUTS.forEach((dir) => writePage(dir, v.file, html));
    console.log("渲染 manual/" + v.file);
  }
}
