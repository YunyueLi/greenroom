#!/usr/bin/env node
/* ============================================================================
   产物里不许有提示词
   ----------------------------------------------------------------------------
   仓库是私有的，**构建出来的前端包却是公开可读的**——它就挂在公网上，任何人开一次
   devtools 就能把话术整段抄走。怎么问、问什么、判什么，是这个产品真正值钱的那部分。

   所以提示词只住在 prompts/tasks.json，由托管 Worker 的 /api/gen 渲染；仓库不提供
   第二套可运行后端。这道卡口验两件事：

   1. 注册表里的每一句都不该出现在产物里——出现了就是有人又在浏览器里拼提示词了；
   2. 前端调用的任务名都得在注册表里——名字打错的话，用户点下去只会撞上一句
      「后端不认识这件事」，而这种错在构建时就该被抓住。

   搜之前先把 \\uXXXX 解回真字符：打包器默认会把非 ASCII 转义，直接搜中文一个都搜不到，
   那样这道卡口会永远「通过」。

   跑法：node scripts/check-prompts.mjs [产物目录]　默认扫 app-v2/dist
   ============================================================================ */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = process.argv[2] ? join(process.cwd(), process.argv[2]) : join(ROOT, "app-v2", "dist");
const SRC = join(ROOT, "app-v2", "src");

const REG = JSON.parse(readFileSync(join(ROOT, "prompts", "tasks.json"), "utf8"));

/* 每个任务挑一句最长的当指纹：够长就不会撞上界面文案，够独特就漏不掉。 */
function fingerprints() {
  const out = [];
  const pick = (label, text) => {
    const line = String(text || "")
      .split("\n")
      .map((s) => s.trim())
      .filter((s) => s.length >= 10 && !s.includes("{{"))
      .sort((a, b) => b.length - a.length)[0];
    if (line) out.push({ label, line });
  };
  for (const [k, v] of Object.entries(REG.frag || {})) pick(`frag.${k}`, v);
  for (const [k, v] of Object.entries(REG.tasks || {})) pick(k, v.system);
  for (const [k, v] of Object.entries(REG.agents || {})) pick(`agents.${k}`, v.system);
  /* 工具说明是这几样里最长的一份（二十几条、九千多字），漏了它等于这道卡口白设 */
  for (const [k, v] of Object.entries(REG.tools || {})) pick(`tools.${k}`, v.description);
  return out;
}

function walk(dir, exts) {
  const files = [];
  (function go(d) {
    let entries;
    try {
      entries = readdirSync(d);
    } catch {
      return;
    }
    for (const e of entries) {
      const p = join(d, e);
      if (statSync(p).isDirectory()) go(p);
      else if (exts.test(e)) files.push(p);
    }
  })(dir);
  return files;
}

/** 打包器默认把非 ASCII 写成 \uXXXX，解回来再搜 */
const deEscape = (s) => s.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));

let bad = 0;

/* ---- 一、产物里不许有提示词 ---- */
const built = walk(DIR, /\.(js|css|html|json|map|txt)$/);
if (!built.length) {
  console.error(`没找到产物：${DIR}\n先构建，或把目录当参数传进来。`);
  process.exit(2);
}
const marks = fingerprints();
for (const f of built) {
  const text = deEscape(readFileSync(f, "utf8"));
  for (const m of marks) {
    if (text.includes(m.line)) {
      console.error(`提示词漏进产物：${relative(ROOT, f)}　来自 ${m.label}`);
      console.error(`  「${m.line.slice(0, 40)}…」`);
      bad++;
    }
  }
}

/* ---- 二、调用的任务名都要在注册表里 ---- */
const known = new Set(Object.keys(REG.tasks || {}));
const used = new Map();
for (const f of walk(SRC, /\.tsx?$/)) {
  const text = readFileSync(f, "utf8");
  /* 泛型参数可能带尖括号、参数可能换行，所以先把调用头找出来，再取紧跟其后的
     第一个字符串字面量。第一版的正则只认单行写法，十三个调用点只认出五个，
     这道检查等于没跑。 */
  for (const m of text.matchAll(/\bgen(?:Json|Stream|Text)\s*(?:<[\s\S]*?>)?\s*\(\s*"([^"]+)"/g)) {
    used.set(m[1], relative(ROOT, f));
  }
}
for (const [task, where] of used) {
  if (!known.has(task)) {
    console.error(`调用了注册表里没有的任务：${task}　（${where}）`);
    bad++;
  }
}

/* ---- 三、工具名两边对得上 ----
   说明在注册表、执行在前端，两边靠名字对。注册表里少一条，模型就不知道有这件工具
   （工具在，却永远不会被调用，界面上一点异常都看不出来）；多一条，就是前端删了
   工具而注册表没跟着删。两个方向都查。 */
const toolSrc = readFileSync(join(SRC, "lib", "agent-tools.ts"), "utf8");
const inCode = new Set([...toolSrc.matchAll(/\bdef: \{ name: "([^"]+)" \}/g)].map((m) => m[1]));
const inReg = new Set(Object.keys(REG.tools || {}));
for (const n of inCode) {
  if (!inReg.has(n)) {
    console.error(`工具 ${n} 在前端有，注册表里没有说明——模型不会知道它的存在`);
    bad++;
  }
}
for (const n of inReg) {
  if (!inCode.has(n)) {
    console.error(`工具 ${n} 只在注册表里，前端没有对应的执行`);
    bad++;
  }
}

if (bad) {
  console.error(`\n${bad} 处不对。提示词要写进 prompts/tasks.json，由后端渲染——见 docs/prompt-registry.md。`);
  process.exit(1);
}
console.log(
  `提示词没漏出去：扫 ${built.length} 个产物文件、${marks.length} 句指纹，零命中；` +
    `前端用到的 ${used.size} 个任务、${inCode.size} 件工具都在注册表里。`
);
