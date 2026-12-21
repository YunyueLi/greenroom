#!/usr/bin/env node
// Web 是唯一数值源。扩展只导出实际使用的 token 及其依赖，不引入 Web 布局或字体资源。
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(ROOT, "app-v2/package.json"));
const postcss = require("postcss");
export const SOURCE = "app-v2/src/styles/tokens.css";
export const PAGES = ["popup", "grant", "welcome"];
export const OUTPUTS = ["extension/tokens.generated.css", "docs/generated/design-tokens.md"];
const ALIASES = new Map([["--danger-text", "--red-text"]]);
const refs = (value) => [...value.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1]);
const darkSelector = (selector) => /^:root\[\s*data-theme\s*=\s*(?:"dark"|'dark'|dark)\s*\]$/.test(selector);

function sourceScopes(source) {
  const tree = postcss.parse(source, { from: SOURCE });
  const light = new Map();
  const dark = new Map();
  const scopes = [];
  tree.walkRules((rule) => {
    const declarations = rule.nodes.filter((node) => node.type === "decl" && (node.prop.startsWith("--") || node.prop === "color-scheme"));
    if (!declarations.length) return;
    const parents = [];
    for (let parent = rule.parent; parent?.type !== "root"; parent = parent.parent) {
      parents.unshift(parent.type === "atrule" ? `@${parent.name} ${parent.params}` : parent.selector);
    }
    scopes.push({ label: [...parents, rule.selector].join(" → "), declarations });
    const targets = [];
    if (rule.selectors.includes(":root")) targets.push(light);
    if (rule.selectors.some(darkSelector)) targets.push(dark);
    if (targets.length && parents.length) throw new Error(`${SOURCE}:${rule.source.start.line}：扩展源作用域必须是顶层 :root / :root[data-theme="dark"]，不能静默忽略条件。`);
    for (const target of targets) {
      for (const decl of declarations) {
        // 同作用域多条声明按 CSS 的 !important 与源码顺序取最终值。
        if (!target.get(decl.prop)?.important || decl.important) target.set(decl.prop, decl);
      }
    }
  });
  if (!light.size || !dark.size) throw new Error(`${SOURCE} 缺少真实的 :root 或 :root[data-theme="dark"] token 作用域。`);
  for (const [name, scope] of [["light", light], ["dark", dark]]) {
    if (scope.get("color-scheme")?.value !== name) throw new Error(`${SOURCE} 的 ${name} 作用域需要 color-scheme: ${name}。`);
  }
  for (const alias of ALIASES.keys()) {
    if (light.has(alias) || dark.has(alias)) throw new Error(`${alias} 已进入 Web 源，请移除生成器中的兼容别名。`);
  }
  return { light, dark, scopes };
}

function inspectStyles(css, file, used) {
  const tree = postcss.parse(css, { from: file });
  const reject = (node, reason) => { throw new Error(`${file}:${node.source.start.line}：${reason}`); };
  tree.walkAtRules((node) => {
    if (["import", "font-face", "property"].includes(node.name.toLowerCase())) reject(node, "扩展页不能另行导入或定义 token / 字体；请使用共享生成文件。");
  });
  tree.walkDecls((decl) => {
    const { prop, value } = decl;
    if (prop.startsWith("--") || prop === "color-scheme") reject(decl, `禁止独立重新定义 ${prop}，请修改 ${SOURCE}。`);
    refs(value).forEach((name) => used.add(name));
    // 不能用硬编码颜色或备用字体表绕过同源约束；透明、继承、currentColor 是绘制语义。
    if (/#(?:[\da-f]{3,8})\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/i.test(value)) reject(decl, `${prop} 包含独立颜色数值，请引用语义 token。`);
    if (/^(?:color|background(?:-color)?|(?:border(?:-(?:top|right|bottom|left))?|outline|text-decoration)-color|fill|stroke)$/.test(prop)) {
      const rest = value.replace(/var\(\s*--[\w-]+\s*\)/g, "").replace(/\b(?:transparent|currentColor|inherit|none)\b/gi, "").trim();
      if (rest) reject(decl, `${prop} 必须使用共享语义 token。`);
    }
    const families = { "font-size": "t-", "font-family": "font-", "font-weight": "w-", "line-height": "lh-", "letter-spacing": "tr-", "border-radius": "r-" };
    if (families[prop] && value !== "inherit" && !new RegExp(`^var\\(--${families[prop]}[\\w-]+\\)$`).test(value)) reject(decl, `${prop} 必须引用共享档位。`);
    if (prop === "font" && value !== "inherit" && !/^(?:var\(--w-[\w-]+\)\s+)?var\(--t-[\w-]+\)\s*\/\s*var\(--lh-[\w-]+\)\s+var\(--font-[\w-]+\)$/.test(value)) reject(decl, "font 必须使用共享字号、行高与字体栈。");
  });
}

// HTML 只审计本任务的静态样式入口；实际渲染另用无脚本、无网络的浏览器验证。
function attributes(tag) {
  return new Map([...tag.matchAll(/([^\s=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)].map((m) => [m[1].toLowerCase(), m[2] ?? m[3] ?? m[4] ?? ""]));
}

function inspectPage(html, page) {
  const file = `extension/${page}.html`;
  const clean = html.replace(/<!--[\s\S]*?-->/g, "");
  const links = [...clean.matchAll(/<link\b([^>]*)>/gi)].map((m) => attributes(m[1])).filter((attrs) => /\bstylesheet\b/i.test(attrs.get("rel") ?? ""));
  if (links.length !== 2 || links[0].get("href") !== "tokens.generated.css" || links[1].get("href") !== `${page}.css` || links.some((attrs) => attrs.has("disabled") || attrs.has("media") || /alternate/i.test(attrs.get("rel")))) {
    throw new Error(`${file} 必须依次且无条件加载 tokens.generated.css、${page}.css。`);
  }
  if (/<style\b/i.test(clean) || [...clean.matchAll(/<[a-z][\w:-]*\b([^>]*)>/gi)].some((m) => attributes(m[1]).has("style"))) {
    throw new Error(`${file} 不允许内联样式；请将样式放在受检查的 ${page}.css 中。`);
  }
}

const displayValue = (decl) => `${decl.value.replace(/\s*\n\s*/g, " ")}${decl.important ? " !important" : ""}`;
const code = (value) => `<code>${value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll("|", "&#124;")}</code>`;

/** 生产生成函数；fixture 直接调用，不复制解析、裁剪或渲染逻辑。 */
export function generateUITokens({ source, styles }) {
  const { light, dark, scopes } = sourceScopes(source);
  const used = new Set();
  for (const [file, css] of Object.entries(styles)) inspectStyles(css, file, used);
  if (!used.size) throw new Error("扩展样式没有引用任何共享 token。");
  // 两种主题的 var() 都参与依赖闭包；未用到的 Web 布局、Live、阴影、字体不会导出。
  const selected = new Set();
  const visited = { light: new Set(), dark: new Set() };
  const visit = (name, theme, chain = []) => {
    if (chain.includes(name)) throw new Error(`token 循环引用：${[...chain, name].join(" → ")}`);
    if (visited[theme].has(name)) return;
    const target = ALIASES.get(name);
    if (target) visit(target, theme, [...chain, name]);
    else {
      const base = light.get(name);
      const override = theme === "dark" ? dark.get(name) : undefined;
      const decl = override && (!base?.important || override.important) ? override : base;
      if (!decl) throw new Error(`扩展引用的 ${name} 在 ${SOURCE} 的 ${theme} 作用域中不存在。`);
      for (const dependency of refs(decl.value)) visit(dependency, theme, [...chain, name]);
    }
    visited[theme].add(name);
    selected.add(name);
  };
  for (const name of used) {
    visit(name, "light");
    visit(name, "dark");
  }
  const hash = createHash("sha256").update(source).digest("hex");
  const declarations = (scope, indent) => [...scope.values()].filter((decl) => decl.prop === "color-scheme" || selected.has(decl.prop)).map((decl) => `${indent}${decl.prop}: ${displayValue(decl)};`).join("\n");
  const aliases = [...ALIASES].filter(([alias]) => selected.has(alias)).map(([alias, target]) => `  ${alias}: var(${target});`).join("\n");
  const css = `/* Generated by node scripts/sync-ui-tokens.mjs. Do not edit.\n * Source: ${SOURCE}\n * SHA-256: ${hash}\n * Only used tokens and their dependencies; no Web layout or font downloads.\n */\n:root {\n${declarations(light, "  ")}${aliases ? `\n${aliases}` : ""}\n}\n\n@media (prefers-color-scheme: dark) {\n  :root {\n${declarations(dark, "    ")}\n  }\n}\n`;
  const scopeDocs = scopes.map(({ label, declarations: entries }) => `## ${code(label)}\n\n| Token / 属性 | 源码值 |\n| --- | --- |\n${entries.map((decl) => `| ${code(decl.prop)} | ${code(displayValue(decl))} |`).join("\n")}`).join("\n\n");
  const subsetDocs = [...selected].sort().map((name) => {
    const target = ALIASES.get(name);
    const base = target ? `var(${target})` : light.has(name) ? displayValue(light.get(name)) : "仅暗色依赖";
    const override = target ? `var(${target})` : dark.has(name) ? displayValue(dark.get(name)) : "继承 :root";
    return `| ${code(name)} | ${code(base)} | ${code(override)} |`;
  }).join("\n");
  const docs = `# Greenroom 设计 token（自动生成）\n\n唯一数值源：[${SOURCE}](../../${SOURCE})。由 PostCSS 解析实际声明；禁止手工维护第二套数值。\n\n源文件 SHA-256：${code(hash)}。\n\n更新：\`node scripts/sync-ui-tokens.mjs\`。只读检查：\`node scripts/sync-ui-tokens.mjs --check\`。离线临时 fixture 回归：\`node scripts/check-ui-tokens.mjs\`。\n\n## 扩展共享子集\n\n[生成 CSS](../../extension/tokens.generated.css) 由 popup、grant、welcome 三页在各自 CSS 之前加载。浅色取顶层 \`:root\`，系统暗色把顶层 \`:root[data-theme="dark"]\` 映射到 \`@media (prefers-color-scheme: dark)\` 下的 \`:root\`；未覆盖的值继续继承浅色。Web 的 warm / live 作用域只在下方记录，不导入扩展。\n\n子集来自三页 CSS 的实际引用并递归包含两种主题的依赖。\`--danger-text\` 仅为 \`var(--red-text)\` 的兼容别名，主按钮前景引用 \`--signal-ink\`，焦点使用 \`--ring-focus\` 及可见 outline。字体仅复用栈，不下载 Web 字体资源；未生成额外类型档位。\n\n检查会拒绝缺失或过期产物、独立 token / 配色 / 字体 / 字号 / 圆角定义、未定义引用、循环引用、内联样式、缺失或有条件的 HTML 加载，以及缺失或重复的精确产物清单项。源作用域如改为条件嵌套，生成器会明确失败，避免悄悄丢掉主题。\n\n| 扩展 token | 浅色 :root | 系统暗色覆盖 |\n| --- | --- | --- |\n${subsetDocs}\n\n## 保留的页面几何例外\n\n这些值定义浏览器宿主与内容布局，不另建一套设计 token。宽度、间距、网格、按钮最小高度和交互结构继续由各页 CSS 负责；字号、字重、字距、行高与圆角归入 Web 已有档位。\n\n- popup：保留 300px 宿主宽、20px 图标、21px 状态标记高度、32px 按钮最小高度，以及可换行的双按钮布局。\n- grant：保留 560px 内容上限、32px 卡片内边距，以及按钮按下时 1px 的位移。\n- welcome：保留 620px 内容上限、62ch 阅读宽、34px 编号列、20px 图标及三步引导布局。\n- 三页：原有 margin / padding / gap、1px 分隔线保持局部几何；焦点 outline 的 2px 宽度与 2px 间距用于保证键盘可见性，不作为颜色或字号例外。\n\n## 源文件全部实际作用域\n\n以下按源码顺序记录实际声明值（保留 var() 引用及 !important），不是手抄的说明值或强行求值后的颜色表。后续作用域只列自身声明，其他值沿 CSS 继承与层叠规则生效。\n\n${scopeDocs}\n`;
  return { [OUTPUTS[0]]: css, [OUTPUTS[1]]: docs };
}

export function syncUITokens({ root = ROOT, check = false } = {}) {
  const read = (path) => readFileSync(join(root, path), "utf8");
  const styles = Object.fromEntries(PAGES.map((page) => [`extension/${page}.css`, read(`extension/${page}.css`)]));
  for (const page of PAGES) inspectPage(read(`extension/${page}.html`), page);
  const files = JSON.parse(read("release/artifact-manifest.json")).extension?.files;
  if (!Array.isArray(files) || files.filter((file) => file === "tokens.generated.css").length !== 1) throw new Error("release/artifact-manifest.json 必须且只能列出一次 tokens.generated.css。");
  const outputs = generateUITokens({ source: read(SOURCE), styles });
  const stale = Object.entries(outputs).filter(([path, content]) => !existsSync(join(root, path)) || read(path) !== content);
  if (check && stale.length) throw new Error(`UI token 产物缺失或已过期：${stale.map(([path]) => path).join("、")}；请运行 node scripts/sync-ui-tokens.mjs。`);
  if (!check) {
    for (const [path, content] of stale) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), content);
    }
  }
  return { files: Object.keys(outputs), updated: check ? [] : stale.map(([path]) => path) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    if (args.some((arg) => arg !== "--check")) throw new Error("用法：node scripts/sync-ui-tokens.mjs [--check]");
    const result = syncUITokens({ check: args.includes("--check") });
    console.log(args.includes("--check") ? "UI token 同源检查通过。" : `UI token 生成完成：更新 ${result.updated.length} 个文件。`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
