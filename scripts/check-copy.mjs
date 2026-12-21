#!/usr/bin/env node
/* 中文文案硬卡口（构建前置，app-v2 的 prebuild 会跑它）。
 *
 * 只检查「机器判得准」的那几类毛病：禁用词、中文夹半角标点、三个点当省略号。
 * 判不准的（翻译腔、电报体、模板句式）靠人审，规则见 docs/rules/ui-copy.md。
 * 检查对象是字符串字面量里的中文——代码注释不管，英文不管。
 * 极少数确属合法的命中，在同一行加 copy-ok 注释可以放行，例如：
 *   label: "含一站式的岗位别名", // copy-ok 行业招聘原词
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const SRC = join(ROOT, "app-v2", "src");
/* 逐行当文本查的那几份。除了首页模板，还有隐私政策与服务条款 —— 那两页的正文
   是用户读得到的中文，一样受这几条约束，之前却没人查（它们不在 app-v2/src 下）。
   scripts/build-legal.mjs 把它们渲染成静态页随站发布。 */
const EXTRA_FILES = [
  join(ROOT, "app-v2", "index.html"),
  join(ROOT, "docs", "legal", "privacy.md"),
  join(ROOT, "docs", "legal", "terms.md"),
  join(ROOT, "docs", "manual", "quickstart.md"),
  join(ROOT, "docs", "manual", "pipeline.md"),
  join(ROOT, "docs", "manual", "materials.md"),
  join(ROOT, "docs", "manual", "rehearsal.md"),
  join(ROOT, "docs", "manual", "live.md"),
  join(ROOT, "docs", "manual", "extension.md"),
  join(ROOT, "docs", "manual", "credits.md"),
  join(ROOT, "docs", "manual", "troubleshooting.md"),
  join(ROOT, "docs", "manual", "boundaries.md"),
];

/* 界面文案不止在 app-v2 里。浏览器助手的弹窗与授权页也需要按纯文本逐行检查。 */
const EXTRA_DIRS = [
  { dir: join(ROOT, "extension"), ext: /\.(js|html)$/ },
];

const HAN = "\\p{Script=Han}";
const RULES = [
  {
    name: "禁用词（AI 黑话/模板腔）",
    re: new RegExp("这正是|值得一提|总而言之|综上所述|不难发现|众所周知|抓手|颗粒度|降本增效|底层逻辑|一站式", "u"),
  },
  {
    name: "中文之间夹半角标点",
    re: new RegExp(`${HAN}[,;!?]${HAN}`, "u"),
  },
  {
    name: "中文句子用三个点当省略号（应为……）",
    re: new RegExp(`${HAN}\\s*\\.\\.\\.|\\.\\.\\.\\s*${HAN}`, "u"),
  },
  {
    name: "中文句末用半角句号/问号/叹号",
    re: new RegExp(`${HAN}[.?!](?=["'\`\\s）」』]|$)`, "u"),
  },
  /* 「A · B · C」这种把几件事用中点串起来的写法，2026.07.09 起就是全站禁令，
     但一直只靠人记——所以它每隔一阵就冒出来一次。改成卡口：每个事实给自己的
     视觉槽（换行、发丝分隔线、不同深浅的两段字），而不是用一个点把它们排成一串。
     splitDot 那类「点只作不可见分隔符、渲染时拆开」的用法不受影响：那种串在
     数据里，不是写在文案里。确属专有名词（歌名、书名）的中点，同行加 copy-ok。 */
  {
    name: "中点串（A · B）——每个事实给独立视觉槽，别用点排成一串",
    re: new RegExp(`\\s[·・]\\s|${HAN}[·・]${HAN}`, "u"),
    allLanguages: true,
    /* 只查会原样显示出去的地方。data/ 下那些「上海 · 徐汇」是给 splitDot 用的：
       它按 " · " 拆成两段分别渲染，点本身根本不显示，拦了是误伤。
       lib/ 里是给模型看的提示词，同理。 */
    only: /(^|\/)(i18n\.tsx|components\/|screens\/)|^(extension|desktop)\//,
  },
  /* 语体：界面文案是产品的一部分，不是聊天。2026.08.14 起焊死，起因是支付那一批
     写成了「付完回来填一次就开通」「不用你再做什么」「结算页没开起来」这种随口的话，
     摆在要人掏钱的页面上。规范的说法一样短，只是把「一下 / 就行 / 连不上」换成
     「请 / 即可 / 无法」。
     只拦口语标记，不拦语气——产品该说人话，人话和随口不是一回事。
     示例句例外：斜杠命令那几条是「用户自己会打进去的那句话」，必须口语，同行
     copy-ok 放行。

     凡是被人挑出来的毛病都往这张表里加：靠人记记不住，构建拦得住。 */
  {
    name: "口语随口话（界面文案用书面语：请 / 即可 / 无法）",
    /* 2026-08-21 补的那一批：扩展的首屏和弹窗一度写成「它现在还读不了网页，代填和读
       邮箱都动不了」「顺手收东西用的」「第一次用的时候就不会卡住」。这些字一个都不在
       原来的名单上，所以卡口全放过了——名单只拦了语气词和「连不上」那一类。
       「动不了 / 读不了 / 用不了」跟「连不上」是同一种说法，「卡住 / 顺手」同理。
       同日另一批来自多份简历的文案：口语动词「再建」（写「新建」）、生造词「自述」
       （写「简历」）、量词误用「一版简历」（简历的量词是份；「这一版」指代某个版本
       仍然合法，不在此列）。 */
    re: new RegExp(
      "一下[，。！？]?$|一下[，、]|就行|就好|而已|呗[，。]|啦[，。]|哦[，。]|嘛[，。]|咯|" +
        "连不上|开不起来|走不通|翻到|搞定|弄好|动不了|读不了|用不了|填不了|卡住|顺手|" +
        "再建|自述|一版简历",
      "u"
    ),
    only: /(^|\/)(i18n\.tsx|components\/|screens\/|legal\/)|^(extension|desktop)\//,
  },
  /* 批量替换留下的杂字。起因是一次「逐条采用审查建议」用批量替换落地，把分隔用的
     斜杠带进了替换串：线上读到的是「重新提问 /」「实习职位 /」，一共 19 处词条。
     那种字肉眼扫一遍很难发现（它长得像排版的一部分），但机器判得准，所以焊住。
     只拦中文文案结尾那个孤零零的斜杠；「和 / 或」这种句中用法不受影响。 */
  {
    name: "文案结尾多一个斜杠（批量替换留下的分隔符）",
    re: new RegExp(`${HAN}\\s+\\/$`, "u"),
    only: /(^|\/)(i18n\.tsx|components\/|screens\/|legal\/)|^(extension|desktop)\//,
  },
];

/* 从 ts/tsx 源码里抠出所有字符串字面量（含模板串，模板里的 ${…} 表达式替换成
   占位符再检查）。状态机按字符走，跳过行注释、块注释；正则字面量不专门识别，
   误入字符串态的概率极低，真撞上了用 copy-ok 放行。 */
function extractStrings(code) {
  const out = [];
  let i = 0;
  let line = 1;
  const n = code.length;
  while (i < n) {
    const c = code[i];
    if (c === "\n") { line++; i++; continue; }
    if (c === "/" && code[i + 1] === "/") {
      while (i < n && code[i] !== "\n") i++;
      continue;
    }
    if (c === "/" && code[i + 1] === "*") {
      i += 2;
      while (i < n && !(code[i] === "*" && code[i + 1] === "/")) {
        if (code[i] === "\n") line++;
        i++;
      }
      i += 2;
      continue;
    }
    if (c === '"' || c === "'") {
      const startLine = line;
      i++;
      let buf = "";
      while (i < n && code[i] !== c) {
        if (code[i] === "\\") { buf += code[i] + (code[i + 1] ?? ""); i += 2; continue; }
        if (code[i] === "\n") break; // 未闭合就断行，当它到此为止
        buf += code[i];
        i++;
      }
      i++;
      out.push({ text: buf, line: startLine });
      continue;
    }
    if (c === "`") {
      const startLine = line;
      i++;
      let buf = "";
      while (i < n && code[i] !== "`") {
        if (code[i] === "\\") { buf += code[i] + (code[i + 1] ?? ""); i += 2; continue; }
        if (code[i] === "$" && code[i + 1] === "{") {
          // 表达式整段吞掉，換成占位符；表达式里再嵌模板串也一并数括号
          buf += "⟦x⟧";
          i += 2;
          let depth = 1;
          while (i < n && depth > 0) {
            if (code[i] === "{") depth++;
            else if (code[i] === "}") depth--;
            else if (code[i] === "\n") line++;
            i++;
          }
          continue;
        }
        if (code[i] === "\n") { line++; buf += "\n"; i++; continue; }
        buf += code[i];
        i++;
      }
      i++;
      out.push({ text: buf, line: startLine });
      continue;
    }
    i++;
  }
  return out;
}

/* 收哪些文件由调用方给：app-v2 下是 ts/tsx，助手和 Mac 程序下是 js/html。
   原来这个后缀写死在里面，新加的目录就一个文件都收不到——而且不报错，
   只是安静地什么都没查。 */
function* walk(dir, ext = /\.(ts|tsx)$/) {
  for (const name of readdirSync(dir)) {
    if (name.startsWith(".") || name === "node_modules") continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) yield* walk(p, ext);
    else if (ext.test(name)) yield p;
  }
}

const violations = [];
let filesScanned = 0;
let stringsChecked = 0;

function checkText(file, text, line, srcLines) {
  const hasHan = /\p{Script=Han}/u.test(text);
  if (!hasHan && !RULES.some((rule) => rule.allLanguages && rule.re.test(text))) return;
  stringsChecked++;
  for (const rule of RULES) {
    if (!hasHan && !rule.allLanguages) continue;
    if (rule.only && !rule.only.test(String(file).replace(/\\/g, "/"))) continue;
    // 逐行定位：多行模板串按行拆，行号跟着走
    const parts = text.split("\n");
    for (let k = 0; k < parts.length; k++) {
      const m = parts[k].match(rule.re);
      if (!m) continue;
      const atLine = line + k;
      const srcLine = srcLines[atLine - 1] ?? "";
      if (srcLine.includes("copy-ok")) continue;
      violations.push({ file, line: atLine, rule: rule.name, hit: m[0], excerpt: parts[k].trim().slice(0, 60) });
    }
  }
}

for (const file of walk(SRC)) {
  const code = readFileSync(file, "utf8");
  if (!/\p{Script=Han}/u.test(code)) { filesScanned++; continue; }
  const srcLines = code.split("\n");
  for (const s of extractStrings(code)) checkText(relative(ROOT, file), s.text, s.line, srcLines);
  filesScanned++;
}

for (const file of EXTRA_FILES) {
  let html;
  try { html = readFileSync(file, "utf8"); } catch { continue; }
  const noComment = html.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, " "));
  const srcLines = html.split("\n");
  const lines = noComment.split("\n");
  for (let k = 0; k < lines.length; k++) checkText(relative(ROOT, file), lines[k], k + 1, srcLines);
  filesScanned++;
}

/* 助手与 Mac 程序：用户读到的中文一样多，之前完全没查。
   .js 走跟 ts 一样的抠字符串（规则里有好几条是按「整句结尾」判的，
   拿整行去比会漏——行尾是引号和分号，不是句号）；.html 逐行剥掉标签只留正文。 */
for (const { dir, ext } of EXTRA_DIRS) {
  /* walk 是生成器，得先摊成数组才能筛——写成 walk(dir).filter(...) 会抛错，
     抛错一旦被吞掉，这一整段就悄悄不查了，卡口看着通过，其实什么都没扫。 */
  const files = [...walk(dir, ext)];
  for (const file of files) {
    const code = readFileSync(file, "utf8");
    filesScanned++;
    if (!/\p{Script=Han}/u.test(code)) continue;
    const srcLines = code.split("\n");
    const where = relative(ROOT, file);
    if (/\.js$/.test(file)) {
      for (const str of extractStrings(code)) checkText(where, str.text, str.line, srcLines);
      continue;
    }
    /* HTML：注释抹成空格保住行号，再把标签换成空白，剩下的就是用户读到的那句话 */
    const bare = code
      .replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, " "))
      .replace(/<[^>]*>/g, " ");
    const lines = bare.split("\n");
    for (let k = 0; k < lines.length; k++) {
      const text = lines[k].trim();
      if (text) checkText(where, text, k + 1, srcLines);
    }
  }
}

if (violations.length) {
  console.error(`\n中文文案卡口：${violations.length} 处不合规，构建停止。\n`);
  for (const v of violations) {
    console.error(`  ${v.file}:${v.line}  [${v.rule}]  命中「${v.hit}」`);
    console.error(`    ……${v.excerpt}……`);
  }
  console.error(`\n改法：修正文案本身；确属合法用词（如行业招聘原词）就在同一行加 copy-ok 注释放行。`);
  console.error(`规则说明见 docs/rules/ui-copy.md。\n`);
  process.exit(1);
}
console.log(`文案卡口通过：扫 ${filesScanned} 个文件，查 ${stringsChecked} 条中文串，零违规。`);
