#!/usr/bin/env node
/* ============================================================================
   官网字体子集
   ----------------------------------------------------------------------------
   起因（2026-08-21 实测线上首页）：官网正文用两支下载字体，中文那支思源宋体被
   @fontsource 按字符区间切成 101 片。浏览器按页面上出现的汉字去取，首页要取 22 片、
   共 1.65 MB；而这些请求要等主程序那一串包加载完才发得出去 —— 第 2.48 秒才开始要，
   第 4.45 秒才收完。在那之前屏幕上是系统宋体，收完一换，就是肉眼看到的那一下跳字。

   官网真正会出现的汉字是可以数清的：界面词条、岗位目录、手册与法务全文加起来
   一千三百多个。所以这里把两支字按这份语料切成专用的一支，结果是 275 KB 一个文件，
   请求从 22 个降到 1 个，再由 index.html 的开机脚本提前预取 —— 字体在首屏画出来
   之前就位，那一下跳字就没有了。

   三个产物（都进仓库，因为发布流水线不联网）：
     serif-sc-400.woff2      正文那一档，全语料
     serif-sc-600.woff2      只给 .lg-doc strong 那一处加粗，语料只有文档里的
                             **强调** 片段；带 unicode-range，漏掉的字会落回同一支
                             字体的 400 档（font-synthesis 关着，最坏是不加粗，
                             不会换成另一副字面）
     eb-garamond-latin.woff2 西文那支原样复制 @fontsource 的 latin 片 —— 它已经是
                             Google 切好的子集，44 KB，再切一遍反而更大（EB Garamond
                             的花体替换字太多，harfbuzz 的 layout closure 会把它们
                             全带上，实测 94 KB）

   语料变了要重跑：`node scripts/build-fonts.mjs`（需要联网取一次源字体，之后有缓存）。
   带 --check 只核对不落盘，挂在 app-v2 的 prebuild 上：新加的中文文案只要有一个字
   不在语料里，构建就失败，并告诉你重跑哪一行。这条和 gen-catalog-facts.mjs 是同一
   种做法。
   ============================================================================ */

import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync, statSync } from "node:fs";
import { readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "app-v2/public/fonts");
const CACHE = join(ROOT, ".cache/fonts");
const CSS_OUT = join(ROOT, "app-v2/src/styles/site-fonts.generated.css");
const MANIFEST = join(OUT, "manifest.json");
const CHECK = process.argv.includes("--check");

/* 源字体：Google Fonts 那份可变字重的 TTF。只在重新生成时下载，产物进仓库，
   所以发布流水线不需要网络也不需要这 24 MB。 */
const SRC_URL = "https://raw.githubusercontent.com/google/fonts/main/ofl/notoserifsc/NotoSerifSC%5Bwght%5D.ttf";
const SRC_FILE = join(CACHE, "NotoSerifSC-wght.ttf");
const LICENSE_URL = "https://raw.githubusercontent.com/google/fonts/main/ofl/notoserifsc/OFL.txt";
const LICENSE_FILE = join(CACHE, "NotoSerifSC-OFL.txt");

const GARAMOND_PKG = join(ROOT, "app-v2/node_modules/@fontsource-variable/eb-garamond");
const GARAMOND_SLICE = "eb-garamond-latin-wght-normal.woff2";

/* ------------------------------------------------------------------ 语料 ---- */
/* 只收会在衬线版面里出现的文本。衬线版面就三处：落地页与订阅页（.lp 那一套纸面
   配色）、开通页、以及静态渲染的法务页与使用手册。

   代码文件先剥注释再取字 —— 本仓库的注释是大段中文，它们一个字也不会被渲染，
   带进语料要多出近一千个汉字（实测 1330 → 2336），白涨两百 KB。 */
const CORPUS_FILES = [
  /* 界面词条全表：官网与应用共用这一份，落地页、订阅页、页脚、顶栏的字都在里面 */
  "app-v2/src/i18n.tsx",
  /* 落地页那几屏行业与岗位卡片的文字 */
  "app-v2/src/data/catalog-facts.generated.ts",
  /* 落地页自己那一层，含产品演示那一段 */
  "app-v2/src/screens/Landing.tsx",
  "app-v2/src/screens/Pricing.tsx",
  "app-v2/src/screens/Activate.tsx",
  "app-v2/src/components/SiteNav.tsx",
  "app-v2/src/components/SiteFoot.tsx",
  "app-v2/src/components/Brand.tsx",
  "app-v2/src/lib/pay.ts",
  "app-v2/src/lib/commerce-presentation.ts",
  "app-v2/src/lib/commercialization-copy.ts",
  "app-v2/src/lib/use-plan-purchase.ts",
  "app-v2/src/lib/commercialization-plans.ts",
  /* 静态页的顶栏、页脚、目录分组那些字写在渲染脚本自己里 */
  "scripts/build-legal.mjs",
];
const CORPUS_DIRS = [
  ["app-v2/src/screens/landing", /\.tsx?$/],
  ["app-v2/src/components/commerce", /\.tsx?$/],
  ["docs/legal", /\.md$/],
  ["docs/manual", /\.md$/],
];

const stripComments = (s) =>
  s.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

function corpusFileList() {
  const out = CORPUS_FILES.map((f) => join(ROOT, f));
  for (const [dir, re] of CORPUS_DIRS) {
    const abs = join(ROOT, dir);
    for (const name of readdirSync(abs).sort()) if (re.test(name)) out.push(join(abs, name));
  }
  return out;
}

/** 全语料与加粗语料。加粗只出现在文档正文的 **强调** 里（.lg-doc strong）。 */
function buildCorpus() {
  const all = new Set();
  const bold = new Set();
  /* 拉丁基本区整段收下，不按出现的字挑：数字、标点、以及日后随手写进界面的英文
     单词都在这一段里，为它重跑一次不值得。这一段在思源宋体里只有几十个字形。 */
  for (let c = 0x20; c < 0x7f; c++) {
    all.add(String.fromCharCode(c));
    bold.add(String.fromCharCode(c));
  }
  for (const file of corpusFileList()) {
    const raw = readFileSync(file, "utf8");
    const text = /\.(tsx?|mjs)$/.test(file) ? stripComments(raw) : raw;
    for (const ch of text) if (ch.codePointAt(0) > 0x1f) all.add(ch);
    /* 加粗语料只从文档里取。渲染脚本自己那份 UI 文案不走 strong。 */
    if (file.endsWith(".md")) {
      for (const m of raw.matchAll(/\*\*(.+?)\*\*/g)) {
        for (const ch of m[1]) if (ch.codePointAt(0) > 0x1f) bold.add(ch);
      }
    }
  }
  return { all, bold };
}

const sortChars = (set) => [...set].sort((a, b) => a.codePointAt(0) - b.codePointAt(0));
const hanCount = (set) => [...set].filter((c) => c >= "一" && c <= "鿿").length;

/** 码位压成 unicode-range 的连续区间写法。 */
function unicodeRange(set) {
  const cps = sortChars(set).map((c) => c.codePointAt(0));
  const parts = [];
  let lo = cps[0];
  let hi = cps[0];
  for (const cp of cps.slice(1)) {
    if (cp === hi + 1) {
      hi = cp;
      continue;
    }
    parts.push([lo, hi]);
    lo = hi = cp;
  }
  parts.push([lo, hi]);
  const hex = (n) => n.toString(16).toUpperCase().padStart(4, "0");
  return parts.map(([a, b]) => (a === b ? `U+${hex(a)}` : `U+${hex(a)}-${hex(b)}`)).join(",");
}

const sha = (buf) => createHash("sha256").update(buf).digest("hex").slice(0, 16);

/* ------------------------------------------------------------------ 核对 ---- */
if (CHECK) {
  if (!existsSync(MANIFEST)) {
    console.error("字体子集还没生成过：先跑 node scripts/build-fonts.mjs");
    process.exit(1);
  }
  const man = JSON.parse(readFileSync(MANIFEST, "utf8"));
  const { all, bold } = buildCorpus();
  const have = new Set(man.corpus);
  const haveBold = new Set(man.boldCorpus);
  const miss = sortChars(all).filter((c) => !have.has(c));
  const missBold = sortChars(bold).filter((c) => !haveBold.has(c));
  for (const f of [...man.files.map((x) => x.name), "manifest.json", "LICENSE.txt"]) {
    if (!existsSync(join(OUT, f))) {
      console.error(`字体产物缺文件：app-v2/public/fonts/${f}`);
      process.exit(1);
    }
  }
  const license = readFileSync(join(OUT, "LICENSE.txt"), "utf8");
  for (const marker of [
    "SIL OPEN FONT LICENSE Version 1.1",
    "Noto Serif SC",
    "Noto Sans SC",
    "EB Garamond",
    "Geist Mono",
    "LXGW WenKai",
    "Zhuque Fangsong",
  ]) {
    if (!license.includes(marker)) {
      console.error(`字体许可声明不完整：app-v2/public/fonts/LICENSE.txt 缺少 ${marker}`);
      process.exit(1);
    }
  }
  const declared = new Set(man.files.map((x) => x.name));
  const undeclared = readdirSync(OUT).filter((name) => /\.(?:woff2?|ttf|otf)$/i.test(name) && !declared.has(name));
  if (undeclared.length) {
    console.error(`发现未登记许可来源的字体文件：${undeclared.join(", ")}`);
    process.exit(1);
  }
  for (const pkg of ["noto-serif-sc", "noto-sans-sc", "eb-garamond", "geist-mono"]) {
    const meta = JSON.parse(readFileSync(join(ROOT, "app-v2/node_modules/@fontsource-variable", pkg, "package.json"), "utf8"));
    if (meta.license !== "OFL-1.1") {
      console.error(`字体依赖 @fontsource-variable/${pkg} 不是 OFL-1.1，禁止进入发布产物`);
      process.exit(1);
    }
  }
  for (const pkg of ["lxgw-wenkai", "zhuque-fangsong"]) {
    const meta = JSON.parse(readFileSync(join(ROOT, "app-v2/node_modules/@free-fonts", pkg, "package.json"), "utf8"));
    if (!meta.license?.includes("OFL-1.1")) {
      console.error(`字体依赖 @free-fonts/${pkg} 不含 OFL-1.1，禁止进入发布产物`);
      process.exit(1);
    }
  }
  if (miss.length || missBold.length) {
    console.error("官网新增的中文有字不在字体子集里，页面上这些字会落回系统宋体：");
    if (miss.length) console.error(`  正文缺 ${miss.length} 个：${miss.join("")}`);
    if (missBold.length) console.error(`  加粗缺 ${missBold.length} 个：${missBold.join("")}`);
    console.error("重新生成：node scripts/build-fonts.mjs（需要联网取一次源字体）");
    process.exit(1);
  }
  console.log(`字体与许可核对通过：正文 ${have.size} 字（汉字 ${hanCount(have)}），加粗 ${haveBold.size} 字；分发字体均为 OFL-1.1`);
  process.exit(0);
}

/* ------------------------------------------------------------------ 生成 ---- */
async function fetchTo(url, file, label) {
  if (existsSync(file) && statSync(file).size > 1024) return readFileSync(file);
  mkdirSync(CACHE, { recursive: true });
  process.stdout.write(`取${label}…`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`下载${label}失败：HTTP ${res.status} ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  writeFileSync(file, buf);
  console.log(` ${(buf.length / 1048576).toFixed(1)} MB`);
  return buf;
}

const { default: subsetFont } = await import(
  new URL("../app-v2/node_modules/subset-font/index.js", import.meta.url).href
);

const { all, bold } = buildCorpus();
console.log(`语料：正文 ${all.size} 字（汉字 ${hanCount(all)}），加粗 ${bold.size} 字（汉字 ${hanCount(bold)}）`);

const src = await fetchTo(SRC_URL, SRC_FILE, "源字体");
const licenseText = await fetchTo(LICENSE_URL, LICENSE_FILE, "字体许可");

mkdirSync(OUT, { recursive: true });
const files = [];

/* 可变字重整根轴带过来是 528 KB，钉死一个字重是 275 KB。官网除了文档里的 strong
   之外通篇只有 400 一档（landing.css 七处 font-weight 全是 400），所以钉死两档、
   各出一支，比留着一根用不上的轴省一半。 */
for (const [weight, set] of [
  [400, all],
  [600, bold],
]) {
  const buf = await subsetFont(src, sortChars(set).join(""), {
    targetFormat: "woff2",
    variationAxes: { wght: weight },
  });
  const name = `serif-sc-${weight}.woff2`;
  writeFileSync(join(OUT, name), buf);
  files.push({ name, weight, bytes: buf.length, sha: sha(buf) });
  console.log(`  ${name}  ${(buf.length / 1024).toFixed(0)} KB`);
}

/* 西文那支原样搬过来。名字去掉 @fontsource 的后缀，因为它进 public/ 之后不参与
   打包、不会带哈希，地址要稳定到能写进 index.html 的预取里。 */
const garSrc = join(GARAMOND_PKG, "files", GARAMOND_SLICE);
if (!existsSync(garSrc)) throw new Error(`缺少 @fontsource-variable/eb-garamond：先在 app-v2 里 npm ci`);
copyFileSync(garSrc, join(OUT, "eb-garamond-latin.woff2"));
const garBuf = readFileSync(garSrc);
files.push({ name: "eb-garamond-latin.woff2", weight: "400 800", bytes: garBuf.length, sha: sha(garBuf) });
console.log(`  eb-garamond-latin.woff2  ${(garBuf.length / 1024).toFixed(0)} KB（原样复制）`);

/* 许可：两支字都是 SIL Open Font License 1.1，改过的（子集）与原样搬的都得随货带上。 */
writeFileSync(
  join(OUT, "LICENSE.txt"),
  [
    "本目录下的字体文件及其许可",
    "",
    "serif-sc-400.woff2 / serif-sc-600.woff2",
    "  由 Noto Serif SC（Google Fonts，ofl/notoserifsc）取子集并固定字重生成，",
    "  生成脚本见 scripts/build-fonts.mjs。",
    "",
    "eb-garamond-latin.woff2",
    "  原样取自 npm 包 @fontsource-variable/eb-garamond 的 latin 切片，未作修改。",
    "  Copyright 2017 The EB Garamond Project Authors (https://github.com/octaviopardo/EBGaramond12)",
    "",
    "Geist Mono（应用界面的等宽数字与元信息）",
    "  原样取自 npm 包 @fontsource-variable/geist-mono，由 Vite 随应用产物分发。",
    "  Copyright 2024 The Geist Project Authors (https://github.com/vercel/geist-font.git)",
    "",
    "Noto Sans SC（简历黑体）",
    "  原样取自 npm 包 @fontsource-variable/noto-sans-sc，由 Vite 按字区切片分发。",
    "",
    "LXGW WenKai（霞鹜文楷，简历楷体）",
    "  字体来自 lxgw/LxgwWenKai v1.522，由 @free-fonts/lxgw-wenkai 按字区切片分发。",
    "  Copyright 2021-2026 LXGW；Copyright 2020 The Klee Project Authors。",
    "",
    "Zhuque Fangsong（朱雀仿宋，简历仿宋）",
    "  字体来自 TrionesType/zhuque v0.212，由 @free-fonts/zhuque-fangsong 按字区切片分发。",
    "  Copyright 2023 Zhejiang JadeFoci Techonology Co. LTD。",
    "",
    "上述字体文件均依 SIL Open Font License 1.1 授权，全文如下。",
    "",
    "-".repeat(76),
    "",
    licenseText.toString("utf8").trimEnd(),
    "",
  ].join("\n")
);

/* 西文那片的 unicode-range 照抄 @fontsource 自己的声明，不自己编 —— 它是 Google
   切片时定的，抄错会让本该用它的字符落到中文那支上。 */
const garCss = readFileSync(join(GARAMOND_PKG, "index.css"), "utf8");
const garBlock = [...garCss.matchAll(/@font-face\s*{([^}]*)}/g)]
  .map((m) => m[1])
  .find((b) => b.includes(GARAMOND_SLICE));
if (!garBlock) throw new Error("在 @fontsource-variable/eb-garamond 的 index.css 里找不到 latin 那一片的声明");
const garRange = garBlock.match(/unicode-range:\s*([^;]+);/)?.[1]?.trim();
const garWeight = garBlock.match(/font-weight:\s*([^;]+);/)?.[1]?.trim();
if (!garRange || !garWeight) throw new Error("EB Garamond 的 latin 声明里没读到字重或 unicode-range");

const css = `/* 由 scripts/build-fonts.mjs 生成，不要手改。改中文文案之后重跑那个脚本。
   ----------------------------------------------------------------------------
   这三支只服务官网那几页（落地页、订阅页、开通页，以及静态渲染的法务页与使用手册）。
   应用内的材料工作室要排任意用户文本，仍旧引 @fontsource 的整套切片，不走这里。

   地址是 /fonts/… 的绝对路径：同一份声明既被打包进应用的样式，也被
   scripts/build-legal.mjs 内联进静态页，两处都从站点根取同一个文件。 */

@font-face {
  font-family: "EB Garamond Variable";
  font-style: normal;
  font-display: swap;
  font-weight: ${garWeight};
  src: url("/fonts/eb-garamond-latin.woff2") format("woff2-variations");
  unicode-range: ${garRange};
}

@font-face {
  font-family: "Site Serif SC";
  font-style: normal;
  font-display: swap;
  font-weight: 400;
  src: url("/fonts/serif-sc-400.woff2") format("woff2");
}

/* 加粗只有文档正文的 **强调** 用得到，所以这一支的语料只有那些片段，并把覆盖范围
   写在 unicode-range 里。万一有字漏在外面，浏览器会退到上面那支 400 —— 同一副字面，
   最坏是不加粗（font-synthesis 关着，不会画假粗），不会换成系统宋体。 */
@font-face {
  font-family: "Site Serif SC";
  font-style: normal;
  font-display: swap;
  font-weight: 600;
  src: url("/fonts/serif-sc-600.woff2") format("woff2");
  unicode-range: ${unicodeRange(bold)};
}
`;
writeFileSync(CSS_OUT, css);

writeFileSync(
  MANIFEST,
  JSON.stringify(
    {
      note: "由 scripts/build-fonts.mjs 生成。corpus 是官网衬线版面会出现的全部字符，prebuild 用它核对新文案有没有超出子集。",
      source: { url: SRC_URL, sha: sha(src) },
      license: "OFL-1.1",
      files,
      corpus: sortChars(all),
      boldCorpus: sortChars(bold),
    },
    null,
    1
  ) + "\n"
);

const total = files.reduce((s, f) => s + f.bytes, 0);
console.log(`共 ${files.length} 个文件 ${(total / 1024).toFixed(0)} KB；样式写到 app-v2/src/styles/site-fonts.generated.css`);
