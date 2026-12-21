#!/usr/bin/env node
// 离线变异回归：临时树运行生产 syncUITokens；不访问网络、安装扩展或调用授权流程。
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { generateUITokens, OUTPUTS, PAGES, SOURCE, syncUITokens } from "./sync-ui-tokens.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(ROOT, "app-v2/package.json"));
const postcss = require("postcss");
const TEMP = mkdtempSync(join(ROOT, ".ui-tokens-fixtures-"));
const inputs = [SOURCE, "release/artifact-manifest.json", ...PAGES.flatMap((page) => [`extension/${page}.css`, `extension/${page}.html`])];
let count = 0;
const read = (root, path) => readFileSync(join(root, path), "utf8");
const change = (root, path, transform) => writeFileSync(join(root, path), transform(read(root, path)));
const check = (root) => syncUITokens({ root, check: true });
const snapshot = (root) => OUTPUTS.map((path) => ({ content: read(root, path), mtime: statSync(join(root, path)).mtimeMs }));

function scenario(label, run) {
  const root = join(TEMP, String(++count));
  for (const path of inputs) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    copyFileSync(join(ROOT, path), join(root, path));
  }
  syncUITokens({ root });
  run(root);
  console.log(`  ok ${label}`);
}

function rejectMutation(label, path, transform, expected) {
  scenario(label, (root) => {
    change(root, path, transform);
    const before = snapshot(root);
    assert.throws(() => check(root), expected);
    assert.deepEqual(snapshot(root), before, "--check 失败也不能写入或自愈产物");
  });
}

try {
  // 当前真实产物也必须过关，fixture 不能掩盖仓库产物未同步。
  check(ROOT);
  scenario("生产生成函数确定性、幂等性与 --check 只读", (root) => {
    const before = snapshot(root);
    assert.deepEqual(syncUITokens({ root }).updated, []);
    check(root);
    assert.deepEqual(snapshot(root), before);
    const direct = generateUITokens({ source: read(root, SOURCE), styles: Object.fromEntries(PAGES.map((page) => [`extension/${page}.css`, read(root, `extension/${page}.css`)])) });
    for (const path of OUTPUTS) assert.equal(direct[path], read(root, path));
  });

  scenario("真实浅色、暗色、字体和字号的源值变化更新两个产物", (root) => {
    const before = snapshot(root);
    change(root, SOURCE, (source) => {
      const tree = postcss.parse(source);
      tree.walkRules((rule) => {
        if (rule.selector === ":root") {
          rule.append({ prop: "--signal", value: "#123456" });
          rule.append({ prop: "--font-sans", value: '"Fixture Sans", system-ui' });
          rule.append({ prop: "--t-xs", value: "0.9rem" });
        }
        if (rule.selector === ':root[data-theme="dark"]') rule.append({ prop: "--signal-ink", value: "#010203" });
      });
      return tree.toString();
    });
    assert.throws(() => check(root), /产物缺失或已过期/);
    assert.deepEqual(snapshot(root), before);
    assert.deepEqual(syncUITokens({ root }).updated, OUTPUTS);
    for (const path of OUTPUTS) {
      const output = read(root, path);
      for (const value of ["#123456", "#010203", '"Fixture Sans", system-ui', "0.9rem"]) assert.ok(output.includes(value), `${path} 缺少源值 ${value}`);
    }
    check(root);
  });

  scenario("PostCSS 忽略注释伪作用域并保留重复声明优先级", (root) => {
    change(root, SOURCE, (source) => source + '\n/* :root { --signal: fake; } */\n:root { --signal: #112233 !important; --signal: #445566; }\n:root [data-theme="dark"] { --signal: #778899; }\n');
    syncUITokens({ root });
    const css = read(root, OUTPUTS[0]);
    assert.ok(css.includes("--signal: #112233 !important;"));
    assert.ok(!css.includes("#445566") && !css.includes("#778899") && !css.includes("fake"));
    check(root);
  });

  scenario("递归裁剪两种主题依赖，兼容单引号与选择器列表", (root) => {
    change(root, SOURCE, (source) => source + '\n:root { --fixture-ink: #123456; --signal-text: var(--fixture-ink); }\n:root[data-theme=\'dark\'], .fixture-theme { --fixture-ink: #abcdef; --fixture-ring: var(--signal); --ring-focus: 0 0 0 4px var(--fixture-ring); }\n');
    syncUITokens({ root });
    const css = read(root, OUTPUTS[0]);
    assert.ok(css.includes("--fixture-ink: #123456;") && css.includes("--fixture-ink: #abcdef;"));
    assert.ok(css.includes("--fixture-ring: var(--signal);"));
    assert.ok(!css.includes("--rail-w:") && !css.includes("--live-bg:") && !css.includes("--font-mono:"));
    assert.ok(css.includes("--danger-text: var(--red-text);"));
    check(root);
  });

  scenario("文档记录 warm / live 实际值，但扩展不导入这些作用域", (root) => {
    change(root, SOURCE, (source) => source + '\n:root[data-paper="warm"] { --fixture-paper: #123abc; }\n[data-surface="live"] { --fixture-live: #456def; }\n');
    syncUITokens({ root });
    const css = read(root, OUTPUTS[0]);
    const doc = read(root, OUTPUTS[1]);
    for (const value of ["--fixture-paper", "--fixture-live", "#123abc", "#456def"]) {
      assert.ok(doc.includes(value));
      assert.ok(!css.includes(value));
    }
    check(root);
  });

  for (const path of OUTPUTS) {
    scenario(`缺少 ${path} 时 --check 失败且不补写`, (root) => {
      rmSync(join(root, path));
      assert.throws(() => check(root), /产物缺失或已过期/);
      assert.throws(() => read(root, path), { code: "ENOENT" });
    });
    rejectMutation(`手改 ${path} 时 --check 失败`, path, (text) => text + "\nmanual drift\n", /产物缺失或已过期/);
  }
  for (const page of PAGES) {
    rejectMutation(`${page} 不得重新定义浅色、暗色或局部 token`, `extension/${page}.css`, (css) => css + '\n:root { --bg: #111; }\n@media (prefers-color-scheme: dark) { .btn { --signal-ink: white; } }\n', /禁止独立重新定义/);
    rejectMutation(`${page} 必须实际加载生成 CSS`, `extension/${page}.html`, (html) => html.replace('    <link rel="stylesheet" href="tokens.generated.css" />', '<!-- <link rel="stylesheet" href="tokens.generated.css" /> -->'), /必须依次且无条件加载/);
  }
  rejectMutation("局部暗色声明不能绕过检查", "extension/popup.css", (css) => css + '\n@media (prefers-color-scheme: dark) { .btn { --signal-ink: white; } }\n', /禁止独立重新定义/);
  rejectMutation("主按钮不得回退为硬编码白字", "extension/grant.css", (css) => css.replace("color: var(--signal-ink)", "color: white"), /必须使用共享语义 token/);
  rejectMutation("不得另写字号或字体表", "extension/welcome.css", (css) => css + '\n.btn { font: 15px/1.6 Arial, sans-serif; }\n', /font 必须使用共享/);
  rejectMutation("不得从额外样式表重新导入配色", "extension/popup.css", (css) => '@import "palette.css";\n' + css, /不能另行导入或定义/);
  rejectMutation("HTML 内联 token 不能绕过检查", "extension/grant.html", (html) => html.replace("<body>", '<body style="--bg: red">'), /不允许内联样式/);
  rejectMutation("生成 CSS 不能只在某个主题加载", "extension/welcome.html", (html) => html.replace('href="tokens.generated.css"', 'href="tokens.generated.css" media="(prefers-color-scheme: light)"'), /必须依次且无条件加载/);
  rejectMutation("未知 token 引用明确失败", "extension/grant.css", (css) => css.replace("var(--signal-ink)", "var(--missing-token)"), /--missing-token.*不存在/);
  rejectMutation("缺少暗色源作用域明确失败", SOURCE, (source) => source.replace(':root[data-theme="dark"] {', '.not-a-root-theme {'), /缺少真实的/);
  rejectMutation("新增条件作用域不能静默丢弃", SOURCE, (source) => source + "\n@media (min-width: 1px) { :root { --signal: #123456; } }\n", /不能静默忽略条件/);
  rejectMutation("递归 token 循环明确失败", SOURCE, (source) => source + "\n:root { --signal: var(--fixture-cycle); --fixture-cycle: var(--signal); }\n", /token 循环引用/);
  rejectMutation("精确清单漏掉生成 CSS 时失败", "release/artifact-manifest.json", (text) => {
    const manifest = JSON.parse(text);
    manifest.extension.files = manifest.extension.files.filter((file) => file !== "tokens.generated.css");
    return JSON.stringify(manifest);
  }, /必须且只能列出一次/);
  rejectMutation("精确清单重复生成 CSS 时失败", "release/artifact-manifest.json", (text) => {
    const manifest = JSON.parse(text);
    manifest.extension.files.push("tokens.generated.css");
    return JSON.stringify(manifest);
  }, /必须且只能列出一次/);
  console.log(`UI token 离线回归通过：${count} 个临时 fixture 场景。`);
} finally {
  rmSync(TEMP, { recursive: true, force: true });
}
