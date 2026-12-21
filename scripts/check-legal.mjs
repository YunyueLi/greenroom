#!/usr/bin/env node
/* 法务页卡口：把「隐私政策和服务条款是不是官网的一部分」变成机器能判的事。
 *
 * 2026.08.13 立这道闸的由来：这两页带着三处毛病在线上挂了六天 ——
 * 生效日期写着「[填写上线日期]」、给维护者看的那段说明当正文印出去了、
 * 「返回」指向 /app（人在官网点进来，读完一按返回掉进了产品里）。三处都不是
 * 想不到，是**没人查**：这两页由 scripts/build-legal.mjs 单独生成，不在 app-v2
 * 的构建里，前端那一整套卡口一条都管不到它。
 *
 * 查十件事：
 *   1) 源文档里没有占位符、没有留给维护者的说明（这两类会原样印到公开页上）
 *   2) 四份文档都有一个能解析的生效日期
 *   3) 返回与字标指向官网首页，整页不出现指向 /app 的链接
 *   4) 纸面语言跟 app-v2/src/styles/landing.css 对得上（色值、字体栈、栏高、边距）
 *   5) 官网顶栏与页脚齐全，页脚标出当前这一份
 *   6) 中英两份结构对等（段数、条目数、小节数一致）
 *   7) 产物里没有漏排版的 markdown 记号
 *   8) CSS 里声明的每一支字体，磁盘上都真有那个文件，而且都写了预取
 *   9) 标签页标题照站里的格式：「屏名 · greenroom」
 *  10) 正文左边缘落在官网那条内容带上（不居中成一根窄条）
 *
 * 跑法：node scripts/check-legal.mjs（先跑 build-legal.mjs 生成产物）。
 * 挂在 app-v2 的 predev 和 scripts/build-pages.sh 上。
 */
import { runInNewContext } from "node:vm";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "app-v2/public/legal");
const DIST = join(ROOT, "dist/pages/legal");
const PAGES = ["privacy.html", "privacy.en.html", "terms.html", "terms.en.html"];
const SRCS = ["privacy.md", "privacy.en.md", "terms.md", "terms.en.md"];

const bad = [];
const fail = (where, what, how) => bad.push({ where, what, how });

if (!existsSync(join(OUT, PAGES[0]))) {
  console.error("法务页还没生成：先跑 node scripts/build-legal.mjs");
  process.exit(1);
}

const html = Object.fromEntries(PAGES.map((f) => [f, readFileSync(join(OUT, f), "utf8")]));
const md = Object.fromEntries(SRCS.map((f) => [f, readFileSync(join(ROOT, "docs/legal", f), "utf8")]));

/* ---- 1. 源文档里不许有占位符或留给维护者的话 ------------------------------- */
/* 方括号占位（[填写上线日期] / [fill in at launch]）和「按下述事实填写」这类
   写给维护者的交代，都会原样渲染到公开页面上。 */
const LEAKS = [
  { re: /\[[^\]]*(填写|待补|TODO|TBD|fill in|placeholder)[^\]]*\]/i, name: "方括号占位符" },
  { re: /^>?\s*.{0,40}(改这两行|改这几行|按下述事实填写|这两行是什么|what to edit)/im, name: "写给维护者的交代" },
  { re: /(XXX|待定|待确认)/, name: "未定内容" },
];
for (const [file, text] of Object.entries(md)) {
  for (const rule of LEAKS) {
    const m = text.match(rule.re);
    if (m) fail(`docs/legal/${file}`, `${rule.name}：「${m[0].trim().slice(0, 40)}」`, "把它替换成真内容；给维护者的说明写进 git 提交或本脚本的注释里，别留在文档正文");
  }
}

/* ---- 2. 四份都要有能解析的生效日期 ----------------------------------------- */
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const pad = (n) => String(n).padStart(2, "0");

/** 两种写法都归成 YYYY-MM-DD 一个字符串再比。别拿 Date.parse 的时间戳比：
    「2026-08-07」按 UTC 零点算，「August 7, 2026」按本地零点算，同一天也不相等。 */
function effectiveDate(text, zh) {
  if (zh) {
    const m = text.match(/生效日期\**[:：]\s*(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
    return m ? { raw: m[0], iso: `${m[1]}-${pad(m[2])}-${pad(m[3])}` } : null;
  }
  const m = text.match(/Effective date\**[:：]\s*(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/);
  if (!m) return null;
  const month = MONTHS.indexOf(m[2].toLowerCase());
  return { raw: m[0], iso: month < 0 ? null : `${m[3]}-${pad(month + 1)}-${pad(m[1])}` };
}

const dates = {};
for (const [file, text] of Object.entries(md)) {
  const zh = !file.includes(".en.");
  const hit = effectiveDate(text, zh);
  if (!hit) {
    fail(`docs/legal/${file}`, "没有生效日期，或格式不对", zh ? "写成「**生效日期**：2026 年 8 月 7 日」" : 'write it as "**Effective date**: 7 August 2026"');
    continue;
  }
  if (!hit.iso || Number.isNaN(Date.parse(hit.iso))) {
    fail(`docs/legal/${file}`, `生效日期解析不了：「${hit.raw}」`, "写一个真日期");
    continue;
  }
  dates[file] = hit.iso;
}
/* 中英两份说的必须是同一天 —— 一边改了另一边没改，等于两份文件生效日期不一致。 */
for (const [zhFile, enFile] of [["privacy.md", "privacy.en.md"], ["terms.md", "terms.en.md"]]) {
  if (!dates[zhFile] || !dates[enFile]) continue;
  if (dates[zhFile] !== dates[enFile]) {
    fail(`docs/legal/${zhFile} + ${enFile}`, `生效日期不是同一天（中文 ${dates[zhFile]}，英文 ${dates[enFile]}）`, "改一份就改两份");
  }
}

/* ---- 3. 文档归官网；产品入口统一交给路由守卫 -------------------------------- */
for (const [file, page] of Object.entries(html)) {
  const back = page.match(/<a class="lg-back" href="([^"]+)"/)?.[1];
  if (back !== "/") fail(`legal/${file}`, `返回链接指向 ${back ?? "（找不到）"}`, '这两页属于官网，返回必须是 "/"（官网首页），不是 /app');
  const mark = page.match(/<a class="lg-mark" href="([^"]+)"/)?.[1];
  if (mark !== "/") fail(`legal/${file}`, `字标链接指向 ${mark ?? "（找不到）"}`, '字标一律回官网首页 "/"');
  if (!/class="lg-pill" href="\/app"/.test(page)) fail(`legal/${file}`, "顶栏产品入口没有指向 /app", "登录态与回跳统一交给产品路由守卫");
}

/* ---- 4. 纸面语言不许跟落地页漂 --------------------------------------------- */
/* 真源是 landing.css 里 .lp 那一段的自定义属性。这两页自己写一份同样的值，
   所以每次都要对一遍：那边改了色号或字体栈，这边必须跟着改。 */
const landing = readFileSync(join(ROOT, "app-v2/src/styles/landing.css"), "utf8");
const lpBlock = landing.match(/^\.lp\s*{([\s\S]*?)^}/m)?.[1];
if (!lpBlock) {
  fail("app-v2/src/styles/landing.css", "找不到 .lp 那一段", "选择器改名了？把本脚本里的正则跟着改");
} else {
  const tokensOf = (css) =>
    Object.fromEntries(
      [...css.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, k, v]) => [k, v.replace(/\s+/g, " ").trim()])
    );
  const want = tokensOf(lpBlock);
  const page = html["privacy.html"];
  const rootBlock = page.match(/:root\s*{([\s\S]*?)}/)?.[1] ?? "";
  const got = tokensOf(rootBlock);
  /* 必须齐的那几个：少一个就说明这页开始自己长样子了 */
  const CORE = ["--paper", "--ink", "--text", "--muted", "--red", "--serif", "--nav-h", "--edge", "--radius"];
  for (const key of CORE) {
    if (!(key in got)) fail("legal 页面样式", `没有声明 ${key}`, "官网那套令牌要齐，别只挑一部分");
  }
  for (const [key, value] of Object.entries(got)) {
    if (!(key in want)) continue; // --measure 这类只有法务页有，不参与比对
    if (want[key] !== value) {
      fail("legal 页面样式", `${key} 跟落地页不一样：法务页 ${value}，landing.css 是 ${want[key]}`, "以 landing.css 为准，把 scripts/build-legal.mjs 里的 CSS 改过来");
    }
  }
  /* 版面两层，各有各的宽度，别混：
     · 顶栏和页脚走官网那条 1300 的内容带，左边缘跟落地页一模一样；
     · 文档本身是一栏、居中，宽度由 --measure 收。
     这是量了三家法务页之后的定法（1440 宽实测）：Anthropic 正文 640 居中、
     Manus 768 居中、OpenAI 669 居中另挂左侧目录 —— 没有一家把正文贴在页面左边。
     而 Anthropic 的顶栏 logo 照旧贴在内容带左边缘，跟这里同一个结构。 */
  const navRule = page.match(/\.lg-nav-in\s*{[^}]*}/)?.[0] ?? "";
  if (!/width:\s*min\(100%,\s*var\(--wide\)\)/.test(navRule)) {
    fail("legal 页面样式", "顶栏没有用官网那条内容带", "顶栏宽度要跟落地页同一条：min(100%, var(--wide))");
  }
  const colRule = page.match(/\.lg-col\s*{[^}]*}/)?.[0] ?? "";
  if (!/width:\s*min\(100%,\s*var\(--measure\)\)/.test(colRule) || !/margin-inline:\s*auto/.test(colRule)) {
    fail("legal 页面样式", "文档那一栏不是「按 --measure 收宽、居中」", "长文一栏居中，别贴着页面左边排（贴左会在右边空出七百多像素）");
  }
  /* 定死浅色纸面，跟落地页和定价页一样；不许再长回跟着深色偏好翻的样子 */
  if (!/color-scheme:\s*light/.test(page)) fail("legal 页面样式", "没有写 color-scheme: light", "官网只有纸白一副长相，滚动条和表单控件也要跟着浅色");
  if (/data-theme/.test(page)) fail("legal 页面样式", "还留着 data-theme 那套深色判断", "这两页跟落地页一样定死浅色");
}

/* ---- 5. 顶栏与页脚齐全 ------------------------------------------------------ */
for (const [file, page] of Object.entries(html)) {
  const doc = file.startsWith("privacy") ? "隐私政策|Privacy Policy" : "服务条款|Terms of Service";
  const need = [
    [/<header class="lg-nav">/, "官网顶栏"],
    [/lg-wordmark/, "字标"],
    [/class="lg-pill" href="\/app"/, "顶栏那颗「打开应用」"],
    [/<footer class="lg-foot">/, "官网页脚"],
    [/href="\/legal\/privacy(\.en)?\.html"/, "页脚里的隐私政策"],
    [/href="\/legal\/terms(\.en)?\.html"/, "页脚里的服务条款"],
    [/href="\/legal\/terms(\.en)?\.html#refunds"/, "页脚里的退款与取消政策"],
    [/id="langswap"/, "页脚的语言切换"],
    [new RegExp(`aria-current="page">(${doc})<`), "页脚标出当前这一份"],
  ];
  for (const [re, what] of need) {
    if (!re.test(page)) fail(`legal/${file}`, `缺${what}`, "这两页要跟落地页、定价页同一套顶栏和页脚");
  }
}

/* ---- 6. 中英结构对等 -------------------------------------------------------- */
/* 这一条抓过真问题：源文件按 80 列折行，渲染器早先把每一行各自当成一段，
   英文那两页于是段数是中文的三四倍，跨行的加粗还漏出了星号。 */
const count = (page, tag) => (page.match(new RegExp(`<${tag}[ >]`, "g")) ?? []).length;
for (const [zhFile, enFile] of [["privacy.html", "privacy.en.html"], ["terms.html", "terms.en.html"]]) {
  for (const tag of ["h2", "h3", "p", "li", "dt"]) {
    const a = count(html[zhFile], tag);
    const b = count(html[enFile], tag);
    if (a !== b) fail(`legal/${zhFile} + ${enFile}`, `<${tag}> 数量不等（中文 ${a}，英文 ${b}）`, "两份文档的结构应当一样：要么源文件真的少了一节，要么折行没接好（见 build-legal.mjs 的 joinWrapped）");
  }
}

/* ---- 7. 产物里没有漏排版的 markdown 记号 ------------------------------------ */
for (const [file, page] of Object.entries(html)) {
  const body = page.replace(/<style>[\s\S]*?<\/style>/g, "").replace(/<script>[\s\S]*?<\/script>/g, "");
  for (const [re, what] of [
    [/\*\*/, "没排出来的加粗记号 **"],
    [/^\s*#{1,4}\s/m, "没排出来的标题记号 #"],
    [/\]\([^)]*\)/, "没排出来的链接记号"],
  ]) {
    const m = body.match(re);
    if (m) fail(`legal/${file}`, `${what}：「${m[0].trim().slice(0, 30)}」`, "渲染器没认出这段 markdown，补上对应的分支");
  }
}

/* ---- 8. 声明的字体，磁盘上真有，而且都预取了 -------------------------------- */
/* 字体不再往 legal/fonts 复制，两族页面和官网 React 那几页共用站点根的 /fonts/。
   所以这里查三件：声明里指的文件在不在、有没有一支都没声明、声明了却没预取。
   漏预取不会白屏也不报错，只是退回原来那条慢路（等主程序跑完才发请求），
   静默降级正是最该被卡住的那种。 */
const FONTS_DIR = join(ROOT, "app-v2/public/fonts");
const declared = [...new Set(
  [...html["privacy.html"].matchAll(/url\("\/fonts\/([\w.-]+\.woff2)"\)/g)].map((m) => m[1])
)];
if (!declared.length) fail("legal 页面样式", "没有声明任何字体", "官网的字是 EB Garamond + 思源宋体子集，法务页不许退回系统衬线");
for (const f of declared) {
  if (!existsSync(join(FONTS_DIR, f))) {
    fail(`app-v2/public/fonts/${f}`, "CSS 里声明了这支字体，文件却不在", "跑 node scripts/build-fonts.mjs 生成子集");
  }
}
const preloaded = [...html["privacy.html"].matchAll(/rel="preload" href="\/fonts\/([\w.-]+\.woff2)"/g)].map((m) => m[1]);
for (const f of declared) {
  if (!preloaded.includes(f)) {
    fail("legal 页面样式", `${f} 声明了却没预取`, "预取标签在 build-legal.mjs 的 FONT_PRELOAD 里，三支都要写上");
  }
}

/* ---- 9. 标签页标题照站里的格式 ---------------------------------------------- */
for (const [file, page] of Object.entries(html)) {
  const title = page.match(/<title>([^<]*)<\/title>/)?.[1] ?? "";
  if (!/ · greenroom$/.test(title)) {
    fail(`legal/${file}`, `标题「${title}」`, "站里的格式是「屏名 · greenroom」，品牌小写（见 i18n.tsx 的 docTitle）");
  }
}

/* ---- 10. Verify static legal footer stays aligned with React i18n + SiteFoot ---- */
const I18N_SRC = "app-v2/src/i18n.tsx";
const FOOT_SRC = "app-v2/src/components/SiteFoot.tsx";
/* 字典是 TS 源码，脚本跑不动 TS，也拿不到构建产物，所以按键名正则取那一条。
   第 10 节与第 12 节都要用，提到外层。 */
const dictOf = (key, lang) => {
  const src = readFileSync(join(ROOT, I18N_SRC), "utf8");
  const entry = src.match(new RegExp(`^[ \\t]*${key}:\\s*\\{([\\s\\S]*?)\\}`, "m"));
  if (!entry) return null;
  const hit = entry[1].match(new RegExp(`\\b${lang}:\\s*"((?:[^"\\\\]|\\\\.)*)"`));
  return hit ? hit[1].replace(/\\(.)/g, "$1") : null;
};
{
  /* 字典是 TS 源码，这个脚本跑不动 TS，也拿不到构建产物，所以按键名正则取那一条。
     一条可能写成一行，也可能拆成多行，值里还可能有转义引号，正则按这三样放宽。 */
  const i18nSrc = readFileSync(join(ROOT, I18N_SRC), "utf8");
  const dict = (key, lang) => {
    const entry = i18nSrc.match(new RegExp(`^[ \\t]*${key}:\\s*\\{([\\s\\S]*?)\\}`, "m"));
    if (!entry) return null;
    const hit = entry[1].match(new RegExp(`\\b${lang}:\\s*"((?:[^"\\\\]|\\\\.)*)"`));
    return hit ? hit[1].replace(/\\(.)/g, "$1") : null;
  };

  /* 组件同理按正则读。先把两种注释去掉：注释里也写着链接地址和旧文案，留着会被当成真数据。 */
  const footSrc = readFileSync(join(ROOT, FOOT_SRC), "utf8")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "");
  /* GitHub 那条的地址提在常量里（href={OSS_REPO}），要先把常量表读出来才解得开。 */
  const consts = Object.fromEntries(
    [...footSrc.matchAll(/^const\s+([A-Z][A-Z0-9_]*)\s*=\s*"([^"]+)";/gm)].map((m) => [m[1], m[2]])
  );
  const cols = footSrc.match(/<nav className="lp-foot-cols"[\s\S]*?<\/nav>/)?.[0];

  if (!cols) {
    fail(FOOT_SRC, '找不到 <nav className="lp-foot-cols">', "页脚组件换结构了？把本脚本第 10 节的正则跟着改，别让这道闸空转");
  } else {
    /* 栏头一律是 <h3>{t("键")}</h3>；链接要么 <a href=…> 要么 <Link to=…>，
       文字要么是 {t("键")}，要么写死（联系那栏的邮箱就是写死的）。 */
    const headKeys = [...cols.matchAll(/<h3>\{t\("([^"]+)"\)\}<\/h3>/g)].map((m) => m[1]);
    const reactLinks = [...cols.matchAll(/<(a|Link)\s([^>]*?)>([\s\S]*?)<\/\1>/g)].map(([, , attrs, inner]) => ({
      href: attrs.match(/(?:href|to)="([^"]+)"/)?.[1] ?? consts[attrs.match(/href=\{(\w+)\}/)?.[1]] ?? null,
      key: inner.match(/\{t\("([^"]+)"\)\}/)?.[1] ?? null,
      literal: inner.trim(),
    }));

    /* 一条都没解析出来 = 这道闸不再检查任何东西。宁可在这里报错，也不要静悄悄地全都通过。 */
    if (headKeys.length < 2 || reactLinks.length < 4) {
      fail(FOOT_SRC, `页脚只解析出 ${headKeys.length} 个栏头、${reactLinks.length} 条链接`, "组件的写法变了，本脚本第 10 节的正则要跟着改");
    }
    for (const l of reactLinks) {
      if (!l.href) fail(FOOT_SRC, `有一条链接读不出去处：「${l.literal.slice(0, 30)}」`, "地址如果是算出来的，把它写成常量，本脚本才解得开");
    }
    /* 键名在字典里找不到，多半是 i18n.tsx 改过键名，比对随之落空，先报出来。 */
    for (const key of ["lp_foot_copy", ...headKeys, ...reactLinks.map((l) => l.key).filter(Boolean)]) {
      for (const lang of ["zh", "en"]) {
        if (dict(key, lang) === null) fail(I18N_SRC, `字典里没有 ${key} 的 ${lang}`, "SiteFoot.tsx 用到了这条键；键名改过就把两边一起改");
      }
    }

    const want = (lang) => ({
      copy: dict("lp_foot_copy", lang),
      heads: headKeys.map((k) => dict(k, lang)),
      links: reactLinks.map((l) => ({ href: l.href, text: l.key ? dict(l.key, lang) : l.literal })),
    });
    /* 英文页的法务链接指向英文那一份（privacy.en.html），React 那边写的是默认那一份 ——
       这是有意为之，不是漂移，比之前先归一。 */
    /* 中英文法务链接文件名有意不同；其他链接（包括「打开应用」）必须逐字一致。 */
    const hrefKey = (href) => {
      return (href ?? "").replace(/\.en\.html(?=#|$)/, ".html");
    };

    for (const [file, page] of Object.entries(html)) {
      const lang = file.includes(".en.") ? "en" : "zh";
      const w = want(lang);
      const where = `legal/${file}`;
      const foot = page.match(/<footer class="lg-foot">[\s\S]*?<\/footer>/)?.[0] ?? "";
      const cell = foot.match(/<nav class="lg-foot-cols"[\s\S]*?<\/nav>/)?.[0] ?? "";
      const gotCopy = foot.match(/<div class="lg-foot-bar">\s*<span>([^<]*)<\/span>/)?.[1] ?? null;
      const gotHeads = [...cell.matchAll(/<h2>([^<]*)<\/h2>/g)].map((m) => m[1]);
      const gotLinks = [...cell.matchAll(/<a\s([^>]*?)>([\s\S]*?)<\/a>/g)].map(([, attrs, inner]) => ({
        href: attrs.match(/href="([^"]+)"/)?.[1] ?? null,
        text: inner.trim(),
      }));

      if (w.copy && gotCopy !== w.copy) {
        fail(where, `页脚版权行是「${gotCopy ?? "（找不到）"}」，React 那份是「${w.copy}」`, `以 i18n.tsx 的 lp_foot_copy 为准，改 scripts/build-legal.mjs 里 UI.${lang}.footCopy`);
      }
      if (gotHeads.join(" / ") !== w.heads.join(" / ")) {
        fail(where, `页脚栏头对不上：静态页「${gotHeads.join(" / ") || "（一个都没有）"}」，React 那份「${w.heads.join(" / ")}」`, "栏目要一样多、一样的名字、一样的次序，真源见 SiteFoot.tsx");
      }

      /* 链接按去处配对再比：位置和写法可以不同（一个是 <Link>，一个是 <a>），
         但「能去哪儿」和「那条写着什么」两边必须一致。 */
      const wantMap = new Map(w.links.map((l) => [hrefKey(l.href), l.text]));
      const gotMap = new Map(gotLinks.map((l) => [hrefKey(l.href), l.text]));
      for (const href of wantMap.keys()) {
        if (!gotMap.has(href)) fail(where, `页脚少了一条链接：${href}`, "React 页脚有这个去处，静态页也要有；GitHub 那条尤其别删，开源仓是对外露出的资产");
      }
      for (const href of gotMap.keys()) {
        if (!wantMap.has(href)) fail(where, `页脚多了一条链接：${href}`, "React 页脚没有这个去处；要加就先加进 SiteFoot.tsx，两边一起动");
      }
      for (const [href, text] of wantMap) {
        if (gotMap.has(href) && gotMap.get(href) !== text) {
          fail(where, `${href} 这条的文字对不上：静态页「${gotMap.get(href)}」，React 那份「${text}」`, "文案以 i18n.tsx 为准，改 build-legal.mjs 的 UI 表");
        }
      }
    }
  }
}

/* ---- 12. 顶栏跟 React 那份说同样的话 ---------------------------------------- */
/* 立这条的由来：顶栏原先有三份各写各的（落地页三条、订阅页一条、静态页又一套），
   使用手册做出来之后四处没有一处指向它。页脚早有第 10 节看着，顶栏一直没有，
   于是「新增页面进不了导航」这件事没有任何东西会发现。
   真源是 app-v2/src/components/SiteNav.tsx；这里只比会漂的那一样——导航里露出来的
   那几条文案与次序。地址不比：React 那份在落地页上用页内锚点、别的页用绝对地址，
   两种都对，比了反而要为一个合法差异开例外。 */
const NAV_SRC = "app-v2/src/components/SiteNav.tsx";
/* 静态页那份样式写在 build-legal.mjs 的模板串里，脚本跑不动它，按文本读。 */
const CSS_TEXT = readFileSync(join(ROOT, "scripts/build-legal.mjs"), "utf8");
{
  const navSrc = readFileSync(join(ROOT, NAV_SRC), "utf8")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "");
  const mid = navSrc.match(/<nav className="lp-nav-mid"[\s\S]*?<\/nav>/)?.[0];
  if (!mid) {
    fail(NAV_SRC, '找不到 <nav className="lp-nav-mid">', "顶栏组件换结构了？把本脚本第 12 节的正则跟着改，别让这道闸空转");
  } else {
    /* 文字链取 {t("键")}；图标链没有文字，取 aria-label 上那一条。 */
    /* 只在 <a> 里取，每条只取一个名字：有文字取文字，图标链取 aria-label。
       nav 元素自己的 aria-label 不算导航条目。 */
    /* 站内有独立页面的那几条走 <Link>（不整页重载），页内锚点与外链走 <a> —— 两种都要认。 */
    const tools = navSrc.match(/<div className="lp-nav-actions">([\s\S]*?)<div className="lp-nav-mobile">/)?.[1] || "";
    const keys = [...(mid + tools).matchAll(/<(a|Link)\s([\s\S]*?)>([\s\S]*?)<\/\1>/g)].filter(([, , attrs]) => attrs.includes('lp-nav-link')).map(([, , attrs, inner]) => {
      const text = inner.match(/\{t\("([^"]+)"\)\}/)?.[1];
      return text ?? attrs.match(/aria-label=\{t\("([^"]+)"\)\}/)?.[1] ?? "";
    });
    if (keys.length < 4) {
      fail(NAV_SRC, `顶栏只解析出 ${keys.length} 条`, "组件的写法变了，本脚本第 12 节的正则要跟着改");
    }
    for (const key of keys) {
      for (const lang of ["zh", "en"]) {
        if (dictOf(key, lang) === null) fail(I18N_SRC, `字典里没有 ${key} 的 ${lang}`, "SiteNav.tsx 用到了这条键；键名改过就把两边一起改");
      }
    }
    for (const [file, page] of Object.entries(html)) {
      const lang = file.includes(".en.") ? "en" : "zh";
      const nav = page.match(/<header class="lg-nav"[\s\S]*?<\/header>/)?.[0] ?? "";
      const got = [...nav.matchAll(/<a\s([^>]*?)>([\s\S]*?)<\/a>/g)].filter(([,attrs])=>attrs.includes('lg-nav-link')).map(([, attrs, inner]) => {
        const label = attrs.match(/aria-label="([^"]+)"/)?.[1];
        const text = inner.replace(/<[^>]*>/g, "").trim();
        return text || label || "";
      });
      const want = keys.map((k) => dictOf(k, lang));
      if (got.join(" / ") !== want.join(" / ")) {
        fail(`legal/${file}`, `顶栏对不上：静态页「${got.join(" / ") || "（一条都没有）"}」，React 那份「${want.join(" / ")}」`, "条目要一样多、一样的名字、一样的次序，真源见 SiteNav.tsx；改 scripts/build-legal.mjs 的 NAV()");
      }
    }
  }
}

/* ---- 13. 顶栏的尺寸跟落地页逐值对齐 ---------------------------------------- */
/* 立这条的由来：第 12 节只比顶栏「写着什么」，比不出「长什么样」。实测两边差三处
   ——链接字号 16 对 14（静态页留着的正是 landing.css 注释里说「比它大一档、顶栏
   显得重」被否掉的那个数）、中间那几条让位的断点 700 对 560、窄屏顶栏高静态页
   少了 50 那一档。同一个站的顶栏在两种页面上字号不同，是 owner 一眼就看出来的事。

   真源是 app-v2/src/styles/landing.css。这里只比顶栏这几个数，不比整套版面：
   法务页与手册的正文本来就该有自己的排布。 */
{
  const lp = readFileSync(join(ROOT, "app-v2/src/styles/landing.css"), "utf8");
  const lg = CSS_TEXT;
  const grab = (src, re, what, where) => {
    const m = src.match(re);
    if (!m) {
      fail(where, `读不出${what}`, "这几条样式的写法变了，把本脚本第 13 节的正则跟着改，别让这道闸空转");
      return null;
    }
    return m[1].trim();
  };
  const pairs = [
    ["顶栏高", /--nav-h:\s*([^;]+);/, /--nav-h:\s*([^;]+);/],
    ["顶栏链接字号", /\.lp-nav-link\s*\{[\s\S]*?font-size:\s*([^;]+);/, /\.lg-nav-link\s*\{[\s\S]*?font-size:\s*([^;]+);/],
    ["顶栏链接内距", /\.lp-nav-link\s*\{[\s\S]*?padding:\s*([^;]+);/, /\.lg-nav-link\s*\{[\s\S]*?padding:\s*([^;]+);/],
    ["窄屏顶栏高", /@media \(max-width: 560px\)[\s\S]*?--nav-h:\s*([^;]+);/, /@media \(max-width: 560px\)[\s\S]*?--nav-h:\s*([^;]+);/],
  ];
  for (const [what, reL, reG] of pairs) {
    const a = grab(lp, reL, what, "app-v2/src/styles/landing.css");
    const b = grab(lg, reG, what, "scripts/build-legal.mjs");
    if (a && b && a !== b) {
      fail("scripts/build-legal.mjs", `${what}对不上：落地页 ${a}，静态页 ${b}`, "以 landing.css 为准，改 build-legal.mjs 里 CSS 那一段");
    }
  }
  /* 中间那几条链接让位的断点，两边必须是同一档。 */
  const bpL = lp.match(/@media \(max-width: (\d+)px\)\s*\{\s*\.lp-nav-in[\s\S]*?\.lp-nav-mid\s*\{\s*display:\s*none/)?.[1];
  const bpG = lg.match(/@media \(max-width: (\d+)px\)\s*\{\s*\.lg-nav-in[\s\S]*?\.lg-nav-mid\s*\{\s*display:\s*none/)?.[1];
  if (!bpL || !bpG || bpL !== bpG) {
    fail("scripts/build-legal.mjs", `顶栏链接让位的断点对不上：落地页 ${bpL}，静态页 ${bpG}`, "两边使用相同断点与移动导航，改 build-legal.mjs 的媒体查询");
  }
}

/* ---- 14. 挂 .lp 的屏都要跟着加载那份纸面样式 -------------------------------- */
/* 起因：支付跳转页外层挂着 `lp pl-page act-page`，可它的路由加载器里没有
   loadPublicStyle —— landing.css 从来没被下载过。那一页于是整页没有样式：字标挤在
   左上角、页脚是一列裸链接、通篇黑体白底，顶栏也不是站里那条顶栏。

   这种漏法不报错、不白屏，页面照样渲染，只是长相退回浏览器默认值，所以线上挂了
   多久都没人发现。上面那十三节比的是「两处顶栏是否一致」，管不到「样式表压根没
   加载」。这一节补上：谁的根元素挂 .lp，谁的加载器就必须带上那份样式。 */
const SCREENS = join(ROOT, "app-v2/src/screens");
const routeLoad = readFileSync(join(ROOT, "app-v2/src/lib/route-load.ts"), "utf8");
const lpScreens = readdirSync(SCREENS)
  .filter((f) => f.endsWith(".tsx"))
  .filter((f) => /className=(?:"|\{`)lp[\s"`]/.test(readFileSync(join(SCREENS, f), "utf8")))
  .map((f) => f.replace(/\.tsx$/, ""));
if (!lpScreens.length) {
  fail("app-v2/src/screens", "一个挂 .lp 的屏都没找到", "根元素的写法改过？把本脚本里的正则跟着改");
}
for (const name of lpScreens) {
  /* SCREEN 表里引这个屏的那一条：要么就地 import，要么走上面定义的 loadXxx。 */
  const line = routeLoad.split("\n").find((l) => new RegExp(`split\\((?:\\(\\) => )?import\\("\\.\\./screens/${name}"\\)`).test(l) || new RegExp(`^\\s*\\w+: split\\(load${name},`).test(l));
  if (!line) {
    fail(`app-v2/src/screens/${name}.tsx`, "挂了 .lp，但 route-load 的 SCREEN 表里找不到它", "新屏要进那张表，否则按需加载走不到它");
    continue;
  }
  /* 加载器要么就地写着 loadPublicStyle，要么是上面定义的 loadXxx —— 那就去看那个函数体。 */
  let text = line;
  const named = line.match(/split\((load\w+),/);
  if (named) {
    const body = routeLoad.match(new RegExp(`const ${named[1]} = [\\s\\S]*?;`));
    text = body ? body[0] : line;
  }
  if (!/loadPublicStyle/.test(text)) {
    fail(
      `app-v2/src/lib/route-load.ts`,
      `${name} 的根元素挂着 .lp，加载器里却没有 loadPublicStyle`,
      "那一屏的纸面配色、衬线和顶栏全在 landing.css 里，不加载就整页没样式；照 loadPricing 的写法把它并进 Promise.all"
    );
  }
}

/* ---- 15. 顶栏与页脚里同一个词，必须指同一处 ---------------------------------- */
/* 起因：「价格」这一条，顶栏指落地页的 #plans（四档摘要），页脚指 /pricing（真正
   能下单的那一页）—— 两处用的还是同一个词条键。同一个词在站里指两个去处，从手册或
   法务页点顶栏那一条，会先被甩回落地页、滚到摘要，真页面还在下一跳。

   第 12 节故意不比地址（落地页上是页内锚点、别页是绝对地址，两种都对），于是这一类
   错法没有任何东西看着。这一节比的是另一件事：顶栏与页脚共用的词条，落点是否一致。 */
{
  const readJsx = (rel) =>
    readFileSync(join(ROOT, rel), "utf8")
      .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
      .replace(/\/\*[\s\S]*?\*\//g, "");
  /* 组件里地址常写成局部常量（const work = home ? "#work" : "/#work"）。
     只认字面量与三元里的绝对分支，认不出的记账，多到一定程度就报错，不让这道闸空转。 */
  const resolveConsts = (src) => {
    const map = {};
    for (const [, name, val] of src.matchAll(/const\s+(\w+)\s*=\s*"([^"]+)";/g)) map[name] = val;
    for (const [, name, a, b] of src.matchAll(/const\s+(\w+)\s*=\s*\w+\s*\?\s*"([^"]+)"\s*:\s*"([^"]+)";/g)) {
      map[name] = a.startsWith("/") ? a : b;
    }
    return map;
  };
  /* 一个 <a> / <Link> 里的（词条键 → 落点）。词条键取 {t("键")}，落点取 href / to。 */
  const pairs = (rel) => {
    const src = readJsx(rel);
    const consts = resolveConsts(src);
    const out = [];
    let unresolved = 0;
    for (const [, tag, attrs, inner] of src.matchAll(/<(a|Link)\s([\s\S]*?)>([\s\S]*?)<\/\1>/g)) {
      const key = inner.match(/\{t\("([^"]+)"\)\}/)?.[1];
      if (!key) continue;
      let href = attrs.match(/(?:href|to)="([^"]+)"/)?.[1];
      if (!href) {
        const v = attrs.match(/(?:href|to)=\{(\w+)\}/)?.[1];
        href = v && consts[v];
      }
      if (!href) { unresolved += 1; continue; }
      out.push([key, href]);
    }
    return { out, unresolved };
  };
  const nav = pairs("app-v2/src/components/SiteNav.tsx");
  const foot = pairs("app-v2/src/components/SiteFoot.tsx");
  if (nav.out.length < 3 || foot.out.length < 4) {
    fail("app-v2/src/components", `顶栏解出 ${nav.out.length} 条、页脚解出 ${foot.out.length} 条，明显偏少`, "两个组件的写法变了？把本脚本第 15 节的正则跟着改，别让这道闸空转");
  }
  if (nav.unresolved + foot.unresolved > 2) {
    fail("app-v2/src/components", `有 ${nav.unresolved + foot.unresolved} 条链接的落点认不出来`, "地址别绕太多层，或把第 15 节的解析跟着补");
  }
  const footMap = new Map(foot.out);
  for (const [key, href] of nav.out) {
    const other = footMap.get(key);
    if (!other) continue;
    /* 落地页上的页内锚点与绝对写法算同一处。 */
    const norm = (h) => (h.startsWith("#") ? `/${h}` : h);
    if (norm(href) !== norm(other)) {
      fail("app-v2/src/components/SiteNav.tsx", `词条 ${key} 顶栏指 ${href}，页脚指 ${other}`, "同一个词在站里只能有一个去处；两边挑定一处改齐");
    }
  }
}

/* ---- Public manual coverage and stable bilingual deep links ----------------- */
const allPages = new Map();
for (const family of ["legal", "manual"]) {
  for (const file of readdirSync(join(ROOT, "docs", family)).filter(f => f.endsWith(".md"))) {
    const source = readFileSync(join(ROOT, "docs", family, file), "utf8");
    const route = `/${family}/${file.replace(/\.md$/, ".html")}`;
    const output = join(ROOT, "app-v2/public", route);
    if (!existsSync(output)) { fail(route, "缺少文档页面", "重新生成公开文档"); continue; }
    if (/Paddle|Afdian|爱发电/.test(source)) fail(route, "公开文档包含已停用的新购渠道", "当前新购仅使用 Creem 美元结算；渠道恢复时先核验线上配置并同步修订文档");
    const page = readFileSync(output, "utf8");
    allPages.set(route, page);
    for (const rule of LEAKS) if (rule.re.test(source)) fail(route, rule.name, "公开文档不能包含维护占位内容");
    const datesText = source.replace("最后更新", "生效日期").replace("Last updated", "Effective date");
    const date = effectiveDate(datesText, !file.includes(".en."));
    if (!date?.iso || Number.isNaN(Date.parse(date.iso))) fail(route, "缺少有效更新日期", "补充正确日期");
    if (!file.includes(".en.")) {
      const en = readFileSync(join(ROOT, "docs", family, file.replace(/\.md$/, ".en.md")), "utf8");
      const otherDate = effectiveDate(en.replace("Last updated", "Effective date"), false);
      if (date?.iso !== otherDate?.iso) fail(route, "中英文更新日期不同", "同步更新两种语言");
      const structure = text => (text.match(/^#{1,4} /gm) || []).join("|");
      if (structure(source) !== structure(en)) fail(route, "中英文标题结构不一致", "逐节核对翻译完整性");
    }
    const ids = [...page.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
    if (new Set(ids).size !== ids.length) fail(route, "存在重复锚点", "为章节使用唯一标识");
    if (/<script>([\s\S]*?)<\/script>/.test(page)) fail(route, "存在被生产 CSP 阻止的内联脚本", "使用同源脚本文件，不放宽安全策略");
    const scripts = [...page.matchAll(/<script src="(\/(?:legal|manual)\/doc-[a-f0-9]+\.js)"><\/script>/g)]
      .map(m => readFileSync(join(ROOT, "dist/pages", m[1]), "utf8"));
    const start = scripts.find(s => s.includes("location.replace"));
    const swapScript = scripts.find(s => s.includes('getElementById("langswap")'));
    const opposite = file.includes(".en.") ? "zh" : "en";
    const otherRoute = file.includes(".en.") ? route.replace(".en.html", ".html") : route.replace(".html", ".en.html");
    for (const fragment of ["", "#refunds", "#cancellation", "#sec-2"]) {
      let redirected, click;
      const location = { hash: fragment, replace: value => { redirected = value; } };
      const sandbox = { location, localStorage: { getItem: () => opposite, setItem() {} }, document: { querySelector: () => null, getElementById: () => ({ addEventListener: (_, fn) => { click = fn; } }) } };
      if (!start || !swapScript) { fail(route, "语言导航脚本缺失", "恢复语言导航"); break; }
      runInNewContext(start, sandbox);
      runInNewContext(swapScript, sandbox);
      click?.({ preventDefault() {} });
      if (redirected !== otherRoute + fragment || location.href !== otherRoute + fragment) fail(route, "语言切换丢失章节锚点", "自动跳转与手动切换均保留 hash");
    }
  }
}
if (allPages.size !== 22) fail("公开文档", `发现 ${allPages.size} 页，预期 22 页`, "核对法务及九章双语手册");
for (const [route, page] of allPages) {
  for (const [, href] of page.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)) {
    if (!href.startsWith("#") && !/^\/(legal|manual)\//.test(href)) continue;
    const [path, fragment] = href.split("#");
    const target = allPages.get(path || route);
    if (!target || (fragment && !target.includes(`id="${fragment}"`))) fail(route, `无效文档链接 ${href}`, "修正目标页面或章节标识");
  }
}
for (const route of ["/legal/terms.html", "/legal/terms.en.html"]) {
  for (const anchor of ["refunds", "cancellation"]) {
    if (!allPages.get(route)?.includes(`<h3 id="${anchor}">`)) fail(route, `缺少 ${anchor} 条款锚点`, "在相应三级标题中声明稳定锚点");
  }
}

/* ---- 报账 ------------------------------------------------------------------- */
if (bad.length) {
  console.error(`\n法务页卡口：${bad.length} 处不合规。\n`);
  for (const b of bad) {
    console.error(`  ${b.where}`);
    console.error(`    ${b.what}`);
    console.error(`    改法：${b.how}`);
  }
  console.error("");
  process.exit(1);
}
console.log(`公开文档检查通过：${allPages.size} 页，含双语日期、结构、链接与章节导航；${PAGES.length} 份法务页专项检查，字体 ${declared.length} 支都在且都预取，挂 .lp 的 ${lpScreens.length} 屏都带着纸面样式，顶栏与页脚同名条目同一去处。`);
