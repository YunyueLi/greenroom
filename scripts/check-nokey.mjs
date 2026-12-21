#!/usr/bin/env node
/* ============================================================================
   产物里不许有密钥
   ----------------------------------------------------------------------------
   本机开发可以从 app-v2/.env.development.local 读一份默认密钥（省得每次重填），
   而这个仓库是公开的、产物是要发到公网的。中间只隔着两条约定——文件名带
   development、代码里包在 import.meta.env.DEV 里——约定靠人记不住，所以在这里
   变成一道卡口：构建完扫一遍产物，出现密钥形状的串就直接失败。

   顺带也拦别的：把真 key 硬写进源码、把 .env 打进产物，都会在这儿被抓住。

   跑法：node scripts/check-nokey.mjs [目录]　默认扫 app-v2/dist
   ============================================================================ */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = process.argv[2] ? join(process.cwd(), process.argv[2]) : join(ROOT, "app-v2", "dist");

/* 各家密钥的形状。宁可多抓：抓错了在这里加一条豁免，比漏一条泄漏出去便宜得多。 */
const SHAPES = [
  { name: "OpenAI 系（含 DeepSeek、月之暗面等照抄这个前缀的）", re: /\bsk-[A-Za-z0-9_-]{20,}\b/g },
  { name: "Anthropic", re: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g },
  { name: "Google", re: /\bAIza[A-Za-z0-9_-]{30,}\b/g },
  { name: "智谱", re: /\b[a-f0-9]{32}\.[A-Za-z0-9]{16}\b/g },
  { name: "我们自己的开发变量漏进产物", re: /VITE_DEV_MODEL_KEY/g },
];

/* 名册里那些示例串不算。它们是给用户看「长这样」的占位，本来就该出现。 */
const ALLOW = [/sk-xxxxxxxx/i, /sk-your/i, /sk-\.{3}/, /sk-（/];

const files = [];
(function walk(d) {
  let entries;
  try {
    entries = readdirSync(d);
  } catch {
    return;
  }
  for (const e of entries) {
    const p = join(d, e);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(js|css|html|json|map|txt)$/.test(e)) files.push(p);
  }
})(DIR);

if (!files.length) {
  console.error(`没找到产物：${DIR}\n先构建，或把目录当参数传进来。`);
  process.exit(2);
}

const hits = [];
for (const f of files) {
  const text = readFileSync(f, "utf8");
  for (const s of SHAPES) {
    for (const m of text.matchAll(s.re)) {
      if (ALLOW.some((a) => a.test(m[0]))) continue;
      hits.push({ file: relative(ROOT, f), shape: s.name, sample: m[0].slice(0, 8) + "…（后面不打印）" });
    }
  }
}

if (hits.length) {
  console.error(`产物里有 ${hits.length} 处像密钥的串，不许发布：`);
  for (const h of hits) console.error(`  - ${h.file}：${h.shape}　${h.sample}`);
  process.exit(1);
}
console.log(`产物无密钥：扫 ${files.length} 个文件，${SHAPES.length} 种形状，零命中。`);
