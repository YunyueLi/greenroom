#!/usr/bin/env node
/* 界面文案词条缺失检查。
 *
 * 为什么需要它：tr() 找不到词条时的兜底是「把 key 本身当文案返回」，于是删掉一条词条、
 * 却漏改一处引用，用户会在界面上看到 pl_not_yet_h 这样一串字符。这件事没有任何东西会拦：
 * TypeScript 不管（t() 收 string）、check-copy 扫的是中文串的禁用写法（key 是 ASCII）、
 * 构建也不会失败。只能靠这一道。
 *
 * 做法：把源码里所有 t("…") / tr(lang, "…") 的字面 key 收上来，跟 i18n.tsx 的词条表比。
 * 拼出来的 key（t(`plan_${id}_price`)）没法静态确定，单独列出来让人看一眼，不判失败。
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

/* 用 fileURLToPath 而不是 .pathname：URL 的 pathname 是百分号编码的，仓库路径里只要有
   一个中文字符或空格，读文件就会 ENOENT。 */
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(ROOT, "app-v2/src");
const I18N = join(SRC, "i18n.tsx");

/* 词条表：i18n.tsx 里形如 `  key: { zh: "…", en: "…" },` 的那一层。缩进两格是表内条目，
   更深的缩进是嵌套对象的内层，不算顶层词条。 */
const i18nSrc = readFileSync(I18N, "utf8");
const defined = new Set();
for (const m of i18nSrc.matchAll(/^ {2}([A-Za-z_][A-Za-z0-9_]*)\s*:\s*\{/gm)) defined.add(m[1]);
if (defined.size < 200) {
  console.error(`词条表只解出 ${defined.size} 条，明显偏少——i18n.tsx 的写法可能变了，先修这个脚本。`);
  process.exit(2);
}

const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(tsx?|ts)$/.test(p) && p !== I18N) files.push(p);
  }
})(SRC);

const missing = [];   // 引用了但词条表里没有
const dynamic = [];   // 拼出来的，静态判不了

for (const file of files) {
  const src = readFileSync(file, "utf8");
  const lines = src.split("\n");
  lines.forEach((line, i) => {
    /* t("key") / t('key') / tr(lang, "key")：只认第一个参数是纯字面量的写法 */
    for (const m of line.matchAll(/\bt\(\s*["']([A-Za-z_][A-Za-z0-9_]*)["']\s*[),]/g)) {
      if (!defined.has(m[1])) missing.push({ file, line: i + 1, key: m[1], text: line.trim() });
    }
    for (const m of line.matchAll(/\btr\(\s*[A-Za-z_$][A-Za-z0-9_$.]*\s*,\s*["']([A-Za-z_][A-Za-z0-9_]*)["']/g)) {
      if (!defined.has(m[1])) missing.push({ file, line: i + 1, key: m[1], text: line.trim() });
    }
    /* 拼 key：t(`…${…}…`) 或 t(x) */
    for (const m of line.matchAll(/\bt\(\s*`([^`]*\$\{[^`]*)`/g)) {
      dynamic.push({ file, line: i + 1, key: "`" + m[1] + "`" });
    }
  });
}

const rel = (p) => relative(ROOT, p);

if (dynamic.length) {
  console.log(`拼出来的 key ${dynamic.length} 处（静态判不了，人工确认词条齐全）：`);
  for (const d of dynamic) console.log(`  ${rel(d.file)}:${d.line}  ${d.key}`);
  console.log("");
}

/* ── 术语：同一样东西全站只能有一个名字 ────────────────────────────────────
   Greenroom 将 Credits 作为高级 AI 功能的品牌计量单位。中文界面、帮助文档和法律文本
   均保留这一名称，避免与套餐权益、上游用量限额或金融语境中的授信概念混淆。这一条只查
   zh 那一侧，所以放在这里而不是 check-copy：那个脚本通扫字符串字面量，分不出中英两侧。
   要加新词就往 BANNED_ZH 里加一行，键是不该出现的写法，值是该用的那个。 */
const BANNED_ZH = new Map([
  ["额度", "Credits"],
]);
const badTerm = [];
for (const m of i18nSrc.matchAll(/^ {2}([A-Za-z_][A-Za-z0-9_]*): \{(?:[^{}]|\{[^{}]*\})*?\},/gms)) {
  const zh = /zh:\s*"((?:[^"\\]|\\.)*)"/.exec(m[0]);
  if (!zh) continue;
  for (const [bad, good] of BANNED_ZH) {
    if (zh[1].includes(bad)) {
      badTerm.push({ key: m[1], bad, good, text: zh[1] });
      break;
    }
  }
}
if (badTerm.length) {
  console.error(`中文词条存在未统一的产品术语 ${badTerm.length} 处 —— 全站对同一样东西只能有一个名字：`);
  for (const b of badTerm) console.error(`  ${b.key}  「${b.bad}」应为「${b.good}」\n      ${b.text}`);
  process.exit(1);
}

if (missing.length) {
  console.error(`词条缺失 ${missing.length} 处 —— 这些位置会把 key 本身显示给用户：`);
  for (const m of missing) console.error(`  ${rel(m.file)}:${m.line}  ${m.key}\n      ${m.text}`);
  process.exit(1);
}

console.log(`词条检查通过：${defined.size} 条词条，${files.length} 个源文件，字面引用全部命中。`);
