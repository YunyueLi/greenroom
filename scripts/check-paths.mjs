#!/usr/bin/env node
/* ============================================================================
   仓库路径里有中文或空格也要能跑
   ----------------------------------------------------------------------------
   仓库有可能放在名字含中文的目录里（换一台机器、或者上级目录改名都会发生）。
   这时用 `new URL("..", import.meta.url).pathname` 取仓库根会拿到百分号编码的
   路径——`21_开源Greenroom` 变成 `21_%E5%BC%80%E6%BA%90Greenroom`，交给 fs 就是
   一个不存在的目录名，构建停在 ENOENT。

   这一类错只在路径含非 ASCII 字符或空格时才发作，而开发机的路径通常是纯 ASCII，
   所以它能在仓库里躺很久，直到有人把目录改名、或者换一台电脑。静态判得准，
   就不该等到下一次换机器。

   规则两条，都是零误报的字面写法：
     一、`new URL(…, import.meta.url).pathname` 当路径用 —— 应改 fileURLToPath()
     二、`import.meta.url.replace("file://", "")` 一类的手工剥前缀 —— 同上

   跑法：node scripts/check-paths.mjs
   ============================================================================ */

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, extname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

const SKIP_DIRS = new Set([
  "node_modules", ".git", "dist", "build", ".vite", "coverage",
  "shots", "licenses", "brand", ".claude",
]);
const EXTS = new Set([".mjs", ".js", ".cjs", ".ts", ".tsx"]);

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) yield* walk(p);
    else if (EXTS.has(extname(name))) yield p;
  }
}

/* 一、URL.pathname 当文件路径用。只认「同一行里既有 import.meta.url 又以 .pathname 收尾」，
      不去猜别的 URL 对象——那些多半是网址，不是路径。 */
const PATHNAME = /new URL\([^)]*import\.meta\.url[^)]*\)\s*\.pathname/;

/* 二、手工剥 file:// 前缀。百分号编码同样留在里面。 */
const STRIP = /import\.meta\.url\s*\.\s*(replace|slice|substring|substr)\s*\(/;

/* 注释要先去掉，否则这个脚本自己的文件头（里面写着要禁的两种写法）会被自己判违规。
   逐行走一个小状态机：块注释跨行，行注释只在引号外才算注释——`"http://x"` 里的两道斜杠
   不是注释，粗暴地从第一个 `//` 截断会把同一行后面真正的违规写法一起丢掉。
   行数保持不变，报错时才指得准。 */
function stripComments(src) {
  let inBlock = false;
  return src.split("\n").map((line) => {
    let out = "";
    let quote = null;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      const next = line[i + 1];
      if (inBlock) {
        if (c === "*" && next === "/") { inBlock = false; i++; }
        continue;
      }
      if (quote) {
        out += c;
        if (c === "\\") { out += next ?? ""; i++; continue; }
        if (c === quote) quote = null;
        continue;
      }
      if (c === '"' || c === "'" || c === "`") { quote = c; out += c; continue; }
      if (c === "/" && next === "*") { inBlock = true; i++; continue; }
      if (c === "/" && next === "/") break;
      out += c;
    }
    return out;
  });
}

const hits = [];
let scanned = 0;

for (const file of walk(ROOT)) {
  scanned++;
  const src = readFileSync(file, "utf8");
  if (!src.includes("import.meta.url")) continue;
  stripComments(src).forEach((line, i) => {
    if (PATHNAME.test(line)) {
      hits.push({ file, line: i + 1, text: line.trim(), why: "URL 的 pathname 是百分号编码的，路径含中文或空格就读不到" });
    } else if (STRIP.test(line)) {
      hits.push({ file, line: i + 1, text: line.trim(), why: "手工剥 file:// 前缀不解码，路径含中文或空格就读不到" });
    }
  });
}

if (hits.length) {
  console.error(`路径写法检查未通过：${hits.length} 处会在含中文或空格的仓库路径下失效。\n`);
  for (const h of hits) {
    console.error(`  ${relative(ROOT, h.file)}:${h.line}`);
    console.error(`    ${h.text}`);
    console.error(`    ${h.why}`);
    console.error(`    改法：import { fileURLToPath } from "node:url"; const ROOT = fileURLToPath(new URL("..", import.meta.url));\n`);
  }
  process.exit(1);
}

console.log(`路径写法检查通过：扫 ${scanned} 个文件，两条规则零命中（仓库放在含中文或空格的目录下也能跑）。`);
