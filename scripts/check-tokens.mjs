#!/usr/bin/env node
/* ============================================================================
   档位检查：可识别的字号与圆角字面量必须落在 tokens.css 的档位内
   ----------------------------------------------------------------------------
   2026.08.07 起挂在 app-v2 构建的 prebuild 上。起因是实测发现：
   · 圆角八个变量名只有四个值，看名字以为有八档；
   · 档位表最小一档是 8，于是细条、键帽、图标钮全靠行内硬写，三十处 2/3/4/5/6/9；
   · 标记和头像的圆角、字号是按尺寸乘系数算出来的（size×0.3、size×0.36），
     算出过 7px 圆角和 10px 字号，两个都不在任何一档里。

   这是静态检查的子集，不负责计算样式、语义用途或全部 CSS 表达式。检查三处：
     1. 样式表里行内写的 border-radius 像素值，必须是档位表里的值；
     2. 样式表里行内写的 font-size 像素值，必须是字号档位里的值；
     3. 组件里 borderRadius / fontSize 的行内数值，同上；乘系数算的一律拦。

   放行方式：同一行写 `token-ok:` 加理由。百分比圆角（应用图标的方圆比）、
   0 和 999px 全圆本来就不在检查范围内。
   ============================================================================ */

import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, relative } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(ROOT, "app-v2", "src");
const TOKENS = join(SRC, "styles", "tokens.css");

/* 档位表是唯一的事实来源：从 tokens.css 里读，不在这里另抄一份 */
const tokenSrc = readFileSync(TOKENS, "utf8");
const readTier = (prefix) => {
  const out = new Set();
  for (const m of tokenSrc.matchAll(new RegExp(`--${prefix}[a-z0-9-]*:\\s*([0-9.]+)(px|rem)`, "g"))) {
    const v = parseFloat(m[1]) * (m[2] === "rem" ? 16 : 1);
    out.add(Math.round(v * 100) / 100);
  }
  return out;
};
const RADII = readTier("r-");
const TYPE = readTier("t-");
RADII.delete(999);

if (RADII.size < 4 || TYPE.size < 4) {
  console.error("档位卡口：没能从 tokens.css 读出档位，检查变量命名是否改过");
  process.exit(1);
}

function walk(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(css|tsx|ts)$/.test(p)) out.push(p);
  }
  return out;
}

const problems = [];
const ok = (line) => /token-ok:/.test(line);

for (const file of walk(SRC)) {
  if (file === TOKENS) continue;
  const rel = relative(ROOT, file);
  const lines = readFileSync(file, "utf8").split("\n");

  lines.forEach((line, i) => {
    if (ok(line)) return;
    const at = `${rel}:${i + 1}`;

    if (file.endsWith(".css")) {
      for (const m of line.matchAll(/border-radius:\s*([^;]+);/g)) {
        for (const tok of m[1].trim().split(/\s+/)) {
          if (!/^[0-9.]+px$/.test(tok)) continue; // var()、%、0、999px 之外的写法不管
          const v = parseFloat(tok);
          if (v === 0 || v >= 999) continue;
          if (!RADII.has(v)) problems.push(`${at}  圆角 ${tok} 不在档位表里（现有 ${[...RADII].sort((a, b) => a - b).join("/")}）`);
        }
      }
      for (const m of line.matchAll(/font-size:\s*([0-9.]+)px/g)) {
        const v = parseFloat(m[1]);
        if (!TYPE.has(v)) problems.push(`${at}  字号 ${v}px 不在档位表里（现有 ${[...TYPE].sort((a, b) => a - b).join("/")}）`);
      }
    } else {
      /* 组件里：行内数值，以及「按尺寸乘系数」这种一算就出档的写法 */
      for (const m of line.matchAll(/(borderRadius|fontSize):\s*([^,}\n]+)/g)) {
        const expr = m[2].trim();
        if (/^[0-9.]+$/.test(expr)) {
          const v = parseFloat(expr);
          const tier = m[1] === "borderRadius" ? RADII : TYPE;
          if (v !== 0 && v < 999 && !tier.has(v)) problems.push(`${at}  ${m[1]} ${v} 不在档位表里`);
        } else if (/[*/]\s*[0-9.]/.test(expr) || /[0-9.]\s*[*/]/.test(expr)) {
          problems.push(`${at}  ${m[1]} 是算出来的（${expr}）——乘系数会落到档外，改成按区间查档`);
        }
      }
    }
  });
}

if (problems.length) {
  console.error(`档位卡口不通过，${problems.length} 处：\n`);
  for (const p of problems) console.error("  " + p);
  console.error("\n只许用 tokens.css 里的档位；确有理由的在同一行写 token-ok: 加说明。");
  process.exit(1);
}
console.log(`档位检查通过：app-v2/src 中可识别的字号与圆角字面量符合档位表（圆角 ${RADII.size} 档、字号 ${TYPE.size} 档）。`);
