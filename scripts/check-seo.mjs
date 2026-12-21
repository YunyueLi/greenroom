#!/usr/bin/env node
/* ============================================================================
   收录底座的卡口
   ----------------------------------------------------------------------------
   scripts/build-seo.mjs 把对外几页预渲染成静态正文。文案本身不会漂——它是从
   i18n 词典和 lib/plans.ts 实取的。会漂的是**清单**：哪六条功能、落地页摆哪三档、
   订阅页列哪几条问答，这三份键序在页面组件里各有一份，预渲染脚本里又抄了一份。

   这不是假想的风险。2026.08.14 一个小时之内，订阅页的问答数组改了两次（先加了
   「能怎么付」「能开发票吗」，又撤掉），而预渲染脚本里那一份不会跟着动。真漂了
   之后果是：

   · FAQPage 结构化数据会向 Google 声明页面上并不存在的问答。结构化数据与可见内容
     不一致是要吃人工处罚的，比不出这段标记更糟。
   · 预渲染正文里少一条功能或多一档价钱，爬虫读到的产品跟人看到的不是同一个。

   所以这里对齐三处清单，不一致就让构建失败。修法很简单：把 build-seo.mjs 里
   对应的那份数组改成跟页面一致。

   为什么用卡口而不是抽成共享模块：WORK 那一列还带着放映幕名（SceneName，类型来自
   screens/landing/ProductReel），抽到 lib/ 会让 lib 反过来依赖 screens，或者把键序
   和幕名拆成两处按下标对——两种都比现在这份「各自写、机器对」更容易出错。
   ============================================================================ */

import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");

const fails = [];

/**
 * 取出 `const <名> = [ ... ]` 那一段里所有双引号字符串，按出现顺序。
 *
 * 括号按层数扫到配对那一个，不用正则截：这几份数组一份是单行（LANDING_TIERS、FAQ）、
 * 一份是多行且套着一层（WORK），单条正则两种都吃不下。
 */
function arrayStrings(src, name, file) {
  const head = new RegExp(`const ${name}\\s*(?::[^=]+)?=\\s*\\[`).exec(src);
  if (!head) {
    fails.push(`${file} 里找不到 const ${name} = [...]（改名了？卡口要跟着改）`);
    return null;
  }
  const open = head.index + head[0].length - 1;
  let depth = 0;
  let close = -1;
  for (let i = open; i < src.length; i++) {
    if (src[i] === "[") depth++;
    else if (src[i] === "]" && --depth === 0) {
      close = i;
      break;
    }
  }
  if (close < 0) {
    fails.push(`${file} 里 const ${name} 的中括号没配上`);
    return null;
  }
  return src.slice(open + 1, close).match(/"([^"]*)"/g)?.map((s) => s.slice(1, -1)) ?? [];
}

const seo = read("scripts/build-seo.mjs");
const landing = read("app-v2/src/screens/Landing.tsx");
const pricing = read("app-v2/src/screens/Pricing.tsx");

/* 落地页六条功能。页面那一份每条末尾多一个放映幕名，比预渲染那份多一列，
   所以按「预渲染的每一项都要在页面那一项里、且顺序一致」来比。 */
const pageWork = arrayStrings(landing, "WORK", "Landing.tsx");
const seoWork = arrayStrings(seo, "WORK", "build-seo.mjs");
if (pageWork && seoWork) {
  /* 页面那份是 6 组 × 4 个字符串，预渲染那份是 6 组 × 3 个 */
  const pageKeys = [];
  for (let i = 0; i < pageWork.length; i += 4) pageKeys.push(pageWork.slice(i, i + 3));
  const seoKeys = [];
  for (let i = 0; i < seoWork.length; i += 3) seoKeys.push(seoWork.slice(i, i + 3));
  const a = JSON.stringify(pageKeys);
  const b = JSON.stringify(seoKeys);
  if (a !== b) {
    fails.push(
      `落地页六条功能的键序对不上。\n    Landing.tsx:    ${a}\n    build-seo.mjs:  ${b}`
    );
  }
}

/* 首页和价目页现在使用同一个 PlanSelection，预渲染直接读取同一计划定义。
   FAQ 仍由价目页管理，核对其扁平键序。 */
for (const [name, pageSrc, pageFile] of [
  ["FAQ", pricing, "Pricing.tsx"],
]) {
  const page = arrayStrings(pageSrc, name, pageFile);
  const mine = arrayStrings(seo, name, "build-seo.mjs");
  if (page && mine && JSON.stringify(page) !== JSON.stringify(mine)) {
    fails.push(
      `${name} 对不上。\n    ${pageFile}:     ${JSON.stringify(page)}\n    build-seo.mjs:  ${JSON.stringify(mine)}`
    );
  }
}

/* ---------------------------------------------------------------------------
   「这段预渲染不该显示」的旗子，两头名字要一样
   ---------------------------------------------------------------------------
   index.html 的开机脚本在 <html> 上挂一个属性（当前地址跟这份文档的 canonical 对
   不上，或者自己被嵌在 iframe 里），build-seo.mjs 注入的 CSS 按这个属性把预渲染
   那一段收起来。一头改名另一头没跟上，构建照样成功、落地页照样对，坏掉的只是应用内
   地址硬加载的那一瞬：先整屏闪一下首页正文，再被 React 换掉。构建日志里看不见。
   --------------------------------------------------------------------------- */
const boot = read("app-v2/index.html");

/* 首页元数据有两份源：Vite 的兜底壳与 SEO 预渲染页。build-seo 会在发布时覆盖
   home.html 的三种 description，过去因此把已经更新的首页文案换回旧定位，所有
   构建和线上存活检查仍然报绿。这里要求四处同源，并把旧定位与小写品牌名焊死。 */
const seoHomeDesc = seo.match(/path: "\/"[\s\S]*?\bdesc: "([^"]+)"/)?.[1] ?? "";
const shellDescriptions = [
  boot.match(/<meta\s+name="description"\s+content="([^"]+)"/)?.[1] ?? "",
  boot.match(/<meta\s+property="og:description"\s+content="([^"]+)"/)?.[1] ?? "",
  boot.match(/<meta\s+name="twitter:description"\s+content="([^"]+)"/)?.[1] ?? "",
];
if (!seoHomeDesc || shellDescriptions.some((value) => value !== seoHomeDesc)) {
  fails.push(
    `首页 description 没有统一。\n` +
      `    build-seo.mjs: ${JSON.stringify(seoHomeDesc)}\n` +
      `    app-v2/index.html: ${JSON.stringify(shellDescriptions)}`
  );
}
for (const [label, re] of [
  ["旧的面试准备工作台定位", /面试准备工作台/u],
  ["结构化数据里的小写品牌名", /name: "greenroom"/u],
  ["预渲染导航里的小写品牌名", />greenroom<\/a>/u],
  ["抓取器文本里的小写品牌名", /# greenroom\b/u],
]) {
  if (re.test(seo)) fails.push(`build-seo.mjs 仍含${label}`);
}
const flags = [...boot.matchAll(/setAttribute\("(data-[a-z-]+)",\s*"1"\)/g)].map((m) => m[1]);
const flag = [...new Set(flags)];
if (flag.length !== 1) {
  fails.push(
    `index.html 的开机脚本里「藏预渲染」的旗子不止一种或一种都没有：${JSON.stringify(flag)}\n` +
      `    这个卡口按 setAttribute("data-…", "1") 认它，写法变了就要跟着改`
  );
} else if (!seo.includes(`:root[${flag[0]}] [data-prerender]`)) {
  fails.push(
    `index.html 挂的是 ${flag[0]}，build-seo.mjs 的 PRERENDER_CSS 里没有对应规则。\n` +
      `    两头名字要一样，否则应用内地址硬加载时会先闪一段落地页正文`
  );
}

/* ---------------------------------------------------------------------------
   壳外的路由必须有个交代
   ---------------------------------------------------------------------------
   这是三类漂移里唯一会**悄悄**坏的一类，所以单独卡。

   新加一条公开路由，不动 build-seo.mjs 也不动 robots，会发生什么：Pages 找不到
   那个文件就回落 index.html，于是那条地址返回 200，正文是**首页那一份**，标题也是
   首页的。构建成功、页面能打开、人点进去看到的是对的（前端路由接手了），只有爬虫
   拿到一份张冠李戴的内容。没人会发现。

   2026.08.14 就真的发生了一次：支付那条改动加了 /activate，它既没被预渲染也没被
   robots 拦住，线上那条地址当时返回的是首页那一万一千字。canonical 指回 / 挡住了
   重复收录，所以那次没造成损失——但换成一个**本该被搜到**的新页面，它就会以同一种
   方式静默地不存在。

   所以规则是：App.tsx 里每一条壳外路由，要么在 build-seo.mjs 的 PAGES 里被预渲染，
   要么在 robots 里被拦住。两样都没有就让构建失败，让加路由的人自己选一个。
   --------------------------------------------------------------------------- */
const app = read("app-v2/src/App.tsx");

/* 只要壳外那几条：带前导斜杠的是顶层路由，壳内的子路由写的是相对路径（"pipeline"
   这种）。catch-all 那条不是地址。 */
const routes = [...app.matchAll(/<Route\s+path="(\/[^"]*)"/g)]
  .map((m) => m[1])
  .filter((p) => p !== "*");
if (!routes.length) fails.push("App.tsx 里一条顶层路由都没匹配到（写法变了？卡口要跟着改）");

const prerendered = [...seo.matchAll(/^\s+path: "([^"]+)"/gm)].map((m) => m[1]);
const disallowed = [...seo.matchAll(/^Disallow: (\S+)$/gm)].map((m) => m[1]);
if (!disallowed.length) fails.push("build-seo.mjs 里没匹配到 Disallow 行（robots 那段改了？）");

for (const route of routes) {
  if (prerendered.includes(route)) continue;
  /* robots 是前缀匹配 */
  if (disallowed.some((d) => route === d || route.startsWith(d))) continue;
  fails.push(
    `路由 ${route} 没有交代：既没在 build-seo.mjs 的 PAGES 里预渲染，也没在 robots 里拦住。\n` +
      `    爬虫抓它会拿到首页那份正文。二选一：\n` +
      `      · 该被搜到 → 加进 PAGES（要索引就配 desc 与 jsonld，不要索引就 noindex: true）\n` +
      `      · 不该被搜到 → 在 robots 那段加一条 Disallow: ${route}`
  );
}

/* ---------------------------------------------------------------------------
   落地页新增的一节不能在静态页上漏掉
   ---------------------------------------------------------------------------
   落地页每一节都挂着 id（#work / #reach / #plans），静态页照它的结构铺，那几个 id
   于是也会出现在产物里。落地页加了一节而 build-seo.mjs 没跟上，这里就对不上。

   今天上午真差点漏掉一次：主干上早已加了 <Reach /> 那一节（一千四百多个岗位名，
   全站最值钱的一段文字），而按旧版文件写的预渲染里没有它——不是被卡口挡住的，是
   合并时逐行读了一遍才发现。这条把那次的运气换成机器检查。
   --------------------------------------------------------------------------- */
if (process.argv[2]) {
  const landing = read("app-v2/src/screens/Landing.tsx");
  const ids = [...landing.matchAll(/<section[^>]*\sid="([^"]+)"/g)].map((m) => m[1]);
  let home = "";
  try {
    home = readFileSync(join(process.argv[2], "home.html"), "utf8");
  } catch {
    /* 下面那段产物自检会报「产物里没有 home.html」，不在这儿重复一遍 */
  }
  for (const id of ids) {
    if (home && !home.includes(`id="${id}"`)) {
      fails.push(
        `落地页有 <section id="${id}">，静态页里没有这一节——` +
          `build-seo.mjs 的 landingBody() 要补上它，否则爬虫读不到这一段`
      );
    }
  }
}

/* ---------------------------------------------------------------------------
   产物自检
   ---------------------------------------------------------------------------
   给了产物目录就顺手量一遍预渲染到底有没有生效。这一整个功能的意义就是「爬虫
   读得到正文」，而它坏掉的样子恰好是静默的：构建照样成功、页面照样能打开、人
   照样看不出区别，只有爬虫读到空壳。所以这里按字数卡一道。
   --------------------------------------------------------------------------- */
const out = process.argv[2];

/* ---------------------------------------------------------------------------
   兜底文件必须是空壳
   ---------------------------------------------------------------------------
   Pages 找不到文件就回落 index.html：/app 底下每一条地址、/onboarding、
   /second-device 拿到的都是它。正文一旦写进去，每次打开应用都会先把首页整段
   发过来画一遍，再被 React 擦掉——地址是作战室、画面是营销首页，闪一下。
   首页那一份改成发布 home.html（"/" 由 _redirects 改写过去），这里守住这条线：
   谁把 PAGES 里那一项的 file 改回 index.html，构建就停。
   --------------------------------------------------------------------------- */
if (out) {
  let shell = "";
  try {
    shell = readFileSync(join(out, "index.html"), "utf8");
  } catch {
    fails.push("产物里没有 index.html——Pages 的兜底页就是它，没有它应用内地址全是 404");
  }
  /* 认 `<div data-prerender>` 那个容器本身，不认 "data-prerender" 这串字：
     开机脚本里的 data-prerender-off 也含着它，按子串找会永远为真 */
  if (/<div\s+data-prerender>/.test(shell)) {
    fails.push(
      "产物里的 index.html 带上了预渲染正文。它是 Pages 的兜底页，应用内每条地址都拿它，\n" +
        "    正文写在里面等于每次打开应用先闪一屏首页。首页那一份要发布成 home.html。"
    );
  }
  if (!/<div id="root"><\/div>/.test(shell)) {
    fails.push('产物里的 index.html 里找不到空的 #root（兜底页应当是空壳）');
  }

  /* 源码卡口之外，再按真正要发布的 home.html 复算一次。Vite 或预渲染脚本只要改变
     script 文本里的一个换行，CSP 就会拦掉它；被拦的正是 data-prerender-off 开机
     脚本，于是抓取器正文会在 React 启动前作为无样式页面闪给用户。 */
  let home = "";
  try {
    home = readFileSync(join(out, "home.html"), "utf8");
  } catch {
    /* 下面的产物清单会报告缺文件。 */
  }
  const inlineScript = home.match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? "";
  const headers = read("config/pages/_headers");
  const inlineHash = inlineScript
    ? `sha256-${createHash("sha256").update(inlineScript).digest("base64")}`
    : "";
  if (!inlineScript || !inlineScript.includes('setAttribute("data-prerender-off", "1")')) {
    fails.push("home.html 里找不到负责隐藏预渲染正文的内联开机脚本");
  } else if (!headers.includes(`'${inlineHash}'`)) {
    fails.push(
      `发布响应头没有放行 home.html 的完整内联脚本哈希 ${inlineHash}。\n` +
        "    浏览器会拦掉开机脚本，先闪出无样式的 SEO 预渲染正文"
    );
  }
}

if (out) {
  const want = [
    ["home.html", 4000],
    ["pricing.html", 400],
    ["robots.txt", 100],
    ["sitemap.xml", 300],
    ["llms.txt", 800],
  ];
  for (const [file, min] of want) {
    let src;
    try {
      src = readFileSync(join(out, file), "utf8");
    } catch {
      fails.push(`产物里没有 ${file}`);
      continue;
    }
    if (!file.endsWith(".html")) {
      if (src.length < min) fails.push(`${file} 只有 ${src.length} 字符，短得不像正常产物`);
      if (file === "robots.txt") {
        for (const bot of ["ClaudeBot", "Claude-Web", "Claude-User", "Claude-SearchBot", "anthropic-ai"]) {
          if (!src.includes(`User-agent: ${bot}\nDisallow: /`)) {
            fails.push(`robots.txt 缺少对 ${bot} 的禁止抓取规则`);
          }
        }
      }
      continue;
    }
    /* 去掉 <script> 之后还剩多少可读文本——这就是不执行 JS 的抓取器看到的东西 */
    const body = src.match(/<body[\s\S]*?<\/body>/i)?.[0] ?? "";
    const text = body
      .replace(/<script[\s\S]*?<\/script>/gi, "")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (text.length < min) {
      fails.push(
        `${file} 去掉脚本后只剩 ${text.length} 字符（要 ${min} 以上）：预渲染没生效，爬虫读到的还是空壳`
      );
    }
  }
}

if (fails.length) {
  console.error(`\n收录底座卡口没过：\n`);
  for (const f of fails) console.error(`  · ${f}`);
  console.error(`\n说明见 scripts/check-seo.mjs 文件头。\n`);
  process.exit(1);
}
console.log("收录底座对齐：三处清单一致" + (out ? "，产物预渲染正文到位。" : "。"));
