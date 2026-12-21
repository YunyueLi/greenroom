#!/usr/bin/env node
/* ============================================================================
   收录底座
   ----------------------------------------------------------------------------
   V2 是纯客户端渲染的单页应用：构建产物里 <body> 只有一个空的 #root，正文全靠
   JS 画出来。人用浏览器看不出问题，爬虫看到的是一张白纸——实测线上首页去掉
   <script> 之后可读文本 0 个字符。

   两件后果分开说，因为它们的严重程度不一样：

   · 搜索引擎：Googlebot 会执行 JS，但那是第二轮抓取，对一个零外链的新子域很不
     可靠。而且十七条路由共用 index.html 里那一句 <title>，per-route 标题只在
     useDocTitle 里客户端改，爬虫永远看不到。
   · AI 助手：GPTBot、ClaudeBot、PerplexityBot 都不执行 JS，抓原始 HTML、取到
     什么算什么、不重试。对它们来说这个站没有内容可引用，一条都没有。

   所以这个脚本干两件事：

   1. 把对外那几页预渲染成带真实正文的静态 HTML，正文塞进 #root。main.tsx 用的是
      createRoot().render()（不是 hydrateRoot），React 挂载时会把 #root 里已有的
      子节点直接清掉重画，所以不存在 hydration 不匹配的问题。JS 到位之前，人看到
      的从「整片空白」变成「一段能读的产品说明加可点的链接」——顺带把 JS 关掉的
      人和读屏软件也照顾到了。
   2. 生成 robots.txt / sitemap.xml / llms.txt。这三个地址原来都不存在，而 Pages
      找不到文件就回落 index.html，于是它们全都返回 200 加一份 HTML——sitemap
      返回 HTML 比没有 sitemap 更糟。

   文案从哪来
   ----------------------------------------------------------------------------
   预渲染的正文不自己写一份，全部走 app-v2 的 i18n 词典和 lib/plans.ts，用 esbuild
   把那几个模块打成 node 能 import 的包再读。页面上改一句词条，这里跟着变，不会漂。

   为什么不出结构化数据里的价钱
   ----------------------------------------------------------------------------
   档位标价是 i18n 词条（"¥0" 这种），要塞进 schema.org 的 offers 得把它解析成
   数字和币种，解析错就是在公开站上挂错价。而且支付渠道还没接（见 Pricing.tsx），
   现在就对搜索引擎声明可购买的价格是不实的。SoftwareApplication 照出，offers 不出。
   ============================================================================ */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { INDEXNOW_KEY } from "./indexnow-key.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const V2 = join(ROOT, "app-v2");
const OUT = process.argv[2] || join(ROOT, "dist/pages");

const SITE = "https://greenroom.ungetsu.net";
const REPO = "https://github.com/YunyueLi/greenroom";


if (!existsSync(join(OUT, "index.html"))) {
  console.error(`build-seo: 找不到 ${join(OUT, "index.html")}——先跑 V2 构建`);
  process.exit(1);
}

/* ---------------------------------------------------------------------------
   读 app-v2 的文案源
   ---------------------------------------------------------------------------
   i18n.tsx 是 TSX 而且 import 了 react，node 不能直接 import。esbuild 就在
   app-v2/node_modules 里（Vite 的依赖），用它打一个包出来。

   · 用 stdin 而不是临时入口文件：不往 src/ 里落文件，免得哪次中断留在源码树里。
   · 产物写进 app-v2/node_modules/.cache/：位置必须在 app-v2 内，不然 external
     的 react 在 import 时解析不到。
   · define 把 import.meta.env 压成空对象：消耗表在 lib/credits.ts，那个文件
     顺着 auth.ts 在模块顶层读 import.meta.env.VITE_SUPABASE_URL，node 里没有
     import.meta.env 这个东西，不压就直接抛错。压成空对象之后那几个值是 undefined，
     而我们只取 ACTION_TOTAL 这个纯数据数组，不碰任何要登录态的代码。
   --------------------------------------------------------------------------- */
const esbuild = await import(pathToFileURL(join(V2, "node_modules/esbuild/lib/main.js")).href);

const CACHE = join(V2, "node_modules/.cache/seo-copy.mjs");
mkdirSync(dirname(CACHE), { recursive: true });
await esbuild.build({
  stdin: {
    contents: [
      `export { tr, docTitle } from "./i18n";`,
      `export { commercePlanData, PRICING_PLAN_IDS } from "./lib/commercialization-plans";`,
      `export { ACTION_TOTAL } from "./lib/credits";`,
      `export { commerceCopy } from "./lib/commercialization-copy";`,
      `export { COMMERCE_CATALOG } from "./data/commerce-catalog.generated";`,
      `export { CATALOG_FACTS, ROLE_NAMES, INDUSTRY_ROLES } from "./data/catalog-facts.generated";`,
    ].join("\n"),
    resolveDir: join(V2, "src"),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  outfile: CACHE,
  external: ["react"],
  define: { "import.meta.env": "{}" },
  logLevel: "error",
});
const { tr, docTitle, commercePlanData, PRICING_PLAN_IDS, ACTION_TOTAL, commerceCopy, COMMERCE_CATALOG, CATALOG_FACTS, ROLE_NAMES, INDUSTRY_ROLES } =
  await import(pathToFileURL(CACHE).href);

const LANG = "zh";
const t = (key, vars) => tr(LANG, key, vars);
/* 千分位跟 screens/Landing.tsx 里那个 nf 一致（en-US），页面写「1,443」这里就不能写「1443」 */
const nf = new Intl.NumberFormat("en-US");

const esc = (s) =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/* ---------------------------------------------------------------------------
   落地页那六条功能与三个档位，键序跟 screens/Landing.tsx 里的 WORK /
   LANDING_TIERS 一致。这里只列键，文案还是从词典取。
   --------------------------------------------------------------------------- */
const WORK = [
  ["lp_feat_command", "lp_feat_command_t", "lp_feat_command_b"],
  ["lp_feat_pipe", "lp_feat_pipe_t", "lp_feat_pipe_b"],
  ["nav_discover", "lp_w_disc_t", "lp_w_disc_b"],
  ["nav_studio", "lp_w_studio_t", "lp_w_studio_b"],
  ["lp_feat_atlas", "lp_feat_atlas_t", "lp_feat_atlas_b"],
  ["nav_live", "lp_live_t", "lp_live_b"],
];
const LANDING_TIERS = PRICING_PLAN_IDS;
/* 常见问答，跟 screens/Pricing.tsx 的 FAQ 同序。答案键是问题键加 _a。 */
const FAQ = ["pl_q_fail", "pl_q_refund"];

const plan = (id) => commercePlanData(LANG)[id];
const planSpec = (id) => COMMERCE_CATALOG[id === "byok" ? "byok_lifetime" : id];
function planMarkup(id) {
  const p = plan(id);
  const spec = planSpec(id);
  return `<article class="pr-item"><h3>${esc(p.name)}</h3>
<p class="pr-price">¥${spec.cny}<span>${esc(p.term)}</span></p>
<p>${esc(p.lead)}</p>${id === "byok" ? `<p>其他地区 US$${spec.usd.toFixed(2)}。永久授权覆盖运营期间的现有核心工作流；模型费用向服务商支付。相应币种的收款渠道开放后可购买。</p>` : ""}
</article>`;
}

/* ---------------------------------------------------------------------------
   消耗表
   ---------------------------------------------------------------------------
   订阅页上最值得被读到的就是这张表：九件事各值多少 credits，写明白。同类产品卖
   「不限量」，所以这一页是这个站上最有可能被 AI 助手直接引用的一段内容，值得让
   不执行 JS 的抓取器也读到。

   数字不自己写：ACTION_TOTAL 由 lib/credits.ts 从 PER_CALL 算出来，跟页面同源。
   取整与单位的判断照 screens/Pricing.tsx 里那段抄同一套条件（0 是免费、1 用单数
   词条、from 用「起」）。

   toLocaleString 显式给 en-US：构建机器的 ICU 默认区域不一定一样，不定死的话
   同一份代码在两台机器上可能出不同的千分位。现在最大的数是三位，看不出差别，
   PER_CALL 涨上去就会。

   数字和单位之间要自己补一个空格：页面上那两个是 .pl-cost-n 里的兄弟节点，
   中间的空隙由 inline-flex 的 gap 给（JSX 把换行缩进的空白吃掉了，DOM 里本来
   没有空格）。这里拼的是纯文本，不补就成了「1credits」。
   --------------------------------------------------------------------------- */
function costRows() {
  return ACTION_TOTAL.map((r) => ({
    label: t(r.k),
    note: r.note ? t(r.note) : "",
    value:
      r.credits === 0
        ? t("cr_free")
        : r.credits.toLocaleString("en-US") +
          " " +
          t(r.from ? "cr_unit_from" : r.credits === 1 ? "cr_unit_one" : "cr_unit"),
  }));
}

/* 页尾那几条对外链接。法律两页由 build-legal.mjs 生成，地址是 /legal/<名>。 */
function foot() {
  return `<footer class="pr-foot">
<nav aria-label="${esc(t("lp_footer_nav"))}">
<a href="/pricing">${esc(t("lp_nav_plans"))}</a>
<a href="/legal/privacy">${esc(t("legal_privacy_h"))}</a>
<a href="/legal/terms">${esc(t("legal_terms_h"))}</a>
<a href="/legal/terms#sec-5">${esc(t("legal_refund_h"))}</a>
<a href="${REPO}" rel="noreferrer">${esc(t("lp_opensource"))}</a>
</nav>
</footer>`;
}

function nav() {
  return `<header class="pr-nav">
<a class="pr-mark" href="/">Greenroom</a>
<nav aria-label="${esc(t("lp_nav_main"))}">
<a href="/pricing">${esc(t("lp_nav_plans"))}</a>
<a href="/login">${esc(t("lp_open_app"))}</a>
</nav>
</header>`;
}

/* ---------------------------------------------------------------------------
   覆盖面那一节
   ---------------------------------------------------------------------------
   页面上这一节是一面滚动的岗位名墙（十二条带子横向跑）加一张各行业岗位数的条形表。
   一千四百多个岗位名是这个站上最值钱的一段文字：搜「心理治疗师面试」「商业摄影师
   面试」这种长尾词的人，能对上的就是这里，而现在爬虫一个字都读不到。

   名字只铺一遍。页面上每条带子把名单排两遍，第二遍是为了滚动接缝、本身挂着
   aria-hidden，读屏都跳过它，静态页再抄一遍等于把同一份目录喂两次。

   行业那张表带上数字：它本来就是「哪个行业有多少岗位」的答案，AI 助手要引用的
   正是这种能直接回答问题的表。
   --------------------------------------------------------------------------- */
function reachSection() {
  const names = ROLE_NAMES.map((r) => `<li>${esc(r[0])}</li>`).join("");
  const inds = INDUSTRY_ROLES.map(
    ([zh, , count]) => `<li><span>${esc(zh)}</span><strong>${count}</strong></li>`
  ).join("\n");

  return `<section id="reach">
<h2>${esc(t("lp_reach_t"))}</h2>
<p class="pr-lede">${esc(
    t("lp_reach_b", {
      roles: nf.format(CATALOG_FACTS.roles),
      industries: CATALOG_FACTS.industries,
      families: CATALOG_FACTS.families,
    })
  )}</p>
<p class="pr-tag">${esc(nf.format(CATALOG_FACTS.roles))} ${esc(
    t("lp_reach_all", { industries: CATALOG_FACTS.industries })
  )}</p>
<h3>${esc(t("seo_reach_names"))}</h3>
<ul class="pr-wall">${names}</ul>
<h3>${esc(t("seo_reach_inds"))}</h3>
<ol class="pr-costs">
${inds}
</ol>
</section>`;
}

/* ---------------------------------------------------------------------------
   首页正文。结构照 screens/Landing.tsx 的五段（Hero / Work / Reach / Plans /
   Close），标题层级也跟着它：h1 一条，每段一个 h2，功能与档位是 h3。
   --------------------------------------------------------------------------- */
function landingBody() {
  const feats = WORK.map(
    ([tag, title, body]) => `<article class="pr-item">
<h3>${esc(t(title))}</h3>
<p class="pr-tag">${esc(t(tag))}</p>
<p>${esc(t(body))}</p>
</article>`
  ).join("\n");

  const tiers = LANDING_TIERS.map(planMarkup).join("\n");

  return `${nav()}
<main>
<section class="pr-hero">
<h1>${esc(t("lp_h1_one"))}</h1>
<p class="pr-lede">${esc(t("lp_lede"))}</p>
<p class="pr-cta"><a href="/signup">${esc(t("lp_cta_resume"))}</a><a href="#work">${esc(t("lp_cta_demo"))}</a></p>
</section>
<section id="work">
<h2>${esc(t("lp_work_intro_t"))}</h2>
<p class="pr-lede">${esc(t("lp_work_intro_b"))}</p>
${feats}
</section>
${reachSection()}
<section id="plans">
<h2>${esc(t("lp_plans_t"))}</h2>
<p class="pr-lede">${esc(commerceCopy(LANG).homePlansLead)}</p>
${tiers}
<p>${esc(commerceCopy(LANG).homePlansFree)}</p>
<p class="pr-cta"><a href="/pricing">${esc(t("lp_see_pricing"))}</a></p>
</section>
<section class="pr-close">
<h2>${esc(t("lp_cta_h"))}</h2>
<p class="pr-lede">${esc(t("lp_cta_b"))}</p>
<p class="pr-cta"><a href="/signup">${esc(t("lp_cta_resume"))}</a></p>
</section>
</main>
${foot()}`;
}

/* 订阅页。四档全列（落地页只摆三档），加上消耗表和常见问答。 */
function pricingBody() {
  const c = commerceCopy(LANG);
  const costs = costRows()
    .map(
      (r) => `<li><span>${esc(r.label)}</span>${
        r.note ? `<span class="pr-tag">${esc(r.note)}</span>` : ""
      }<strong>${esc(r.value)}</strong></li>`
    )
    .join("\n");

  const tiers = LANDING_TIERS.map(planMarkup).join("\n");

  const faq = FAQ.map(
    (q) => `<div class="pr-item"><h3>${esc(t(q))}</h3><p>${esc(t(q + "_a"))}</p></div>`
  ).join("\n");

  return `${nav()}
<main>
<section class="pr-hero">
<h1>${esc(c.pageTitle)}</h1>
<p class="pr-lede">${esc(c.pageSub)}</p>
</section>
<section>
${c.scopeItems.map((item) => `<article class="pr-item"><h3>${esc(item.label)}</h3><p>${esc(item.body)}</p></article>`).join("\n")}
</section>
<section>
${tiers}
<p>${esc(c.homePlansFree)}</p>
<p class="pr-cta"><a href="/signup">${esc(t("lp_cta_resume"))}</a></p>
</section>
<section>
<h2>${esc(t("pl_cost_h"))}</h2>
<p class="pr-lede">${esc(t("pl_cost_sub"))}</p>
<ul class="pr-costs">
${costs}
</ul>
</section>
<section>
<h2>${esc(t("pl_faq"))}</h2>
${faq}
</section>
</main>
${foot()}`;
}

/* 登录与注册是同一屏，薄且互为重复，给 noindex。仍然预渲染一句话加可点的链接：
   爬虫会从首页跟过来，让它读到「这是什么」比读到空壳好，也是给关掉 JS 的人留的门。 */
function authBody(headingKey) {
  return `${nav()}
<main>
<section class="pr-hero">
<h1>${esc(t(headingKey))}</h1>
<p class="pr-lede">${esc(t("lp_h1_one"))}</p>
<p class="pr-cta"><a href="/">${esc(t("lp_product"))}</a><a href="/pricing">${esc(t("lp_nav_plans"))}</a></p>
</section>
</main>
${foot()}`;
}

/* ---------------------------------------------------------------------------
   预渲染那一段的样式
   ---------------------------------------------------------------------------
   为什么单独一套、而不是复用 .lp：.lp 那套版式依赖 React 画出来的完整 DOM
   （展示台、页签、放映窗口），手写的这一段结构对不上，套进去会错位。这里给一套
   最小的纸底排版，让 JS 到位之前那一瞬是「一页排得干净的说明」而不是「散开的
   纯文本」。

   对外这两页在 index.html 的开机脚本里就被钉成浅色（FIXED_LIGHT），所以配色直接
   写浅色一套，不跟系统偏好走。

   这一段只给不执行脚本的抓取器看，浏览器里一律收起来（下面那条 [data-prerender-off]）。
   index.html 的开机脚本一跑起来就在 <html> 上挂这个属性；脚本不跑的抓取器挂不上，
   读到的还是完整正文。

   为什么浏览器里要收：React 起来会把 #root 清空重画，画的是同一篇文案的正式版式。
   在它起来之前，屏幕上先出现这一段的朴素排版，再被换掉——同一篇内容两种长相先后闪
   一下。实测 18 毫秒出朴素正文、30 毫秒被清空、317 毫秒才出正式落地页。

   这不是对搜索引擎藏内容：收起来的这一段和 React 画出来的是同一篇文案，抓取器读到的
   与人看到的一致。关了 JS 的人看到的仍是这一段，它照旧是无脚本环境下唯一能读的东西。

   两边的属性名要一样，check-seo.mjs 卡这一条。
   --------------------------------------------------------------------------- */
const PRERENDER_CSS = `
:root[data-prerender-off] [data-prerender]{display:none}
/* 自带底色并铺满一屏：没有 JS 的时候 <html> 上没有 data-theme，全局令牌可能按系统
   落到深色一套，body 是深的而这一段是纸白的，接缝就露出来了。铺满就没有接缝。 */
[data-prerender]{box-sizing:border-box;min-height:100vh;
  padding:2rem max(1.25rem,calc(50vw - 26rem)) 4rem;
  font:400 16px/1.7 ui-sans-serif,system-ui,"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;
  color:#1b1f1d;background:#f6f7f6}
[data-prerender] a{color:#1b1f1d;text-decoration:underline;text-underline-offset:3px}
[data-prerender] .pr-nav{display:flex;flex-wrap:wrap;gap:1rem;align-items:baseline;
  justify-content:space-between;padding-bottom:2rem;border-bottom:1px solid #dfe2df}
[data-prerender] .pr-nav nav{display:flex;gap:1rem}
[data-prerender] .pr-mark{font-weight:600;text-decoration:none;letter-spacing:.01em}
[data-prerender] h1{margin:2.5rem 0 1.25rem;font-size:1.75rem;font-weight:400;line-height:1.4}
[data-prerender] h2{margin:3rem 0 .75rem;font-size:1.3rem;font-weight:400}
[data-prerender] h3{margin:1.75rem 0 .35rem;font-size:1rem;font-weight:600}
[data-prerender] p{margin:.35rem 0}
[data-prerender] .pr-lede{color:#4a524e}
[data-prerender] .pr-tag{color:#6b736e;font-size:.85rem}
[data-prerender] .pr-price{font-size:1.15rem}
[data-prerender] .pr-price span{margin-left:.5rem;font-size:.85rem;color:#6b736e}
[data-prerender] .pr-cta{display:flex;flex-wrap:wrap;gap:1.25rem;margin:1.25rem 0}
[data-prerender] .pr-facts{display:flex;gap:2rem;margin:1.5rem 0;padding:0;list-style:none;color:#4a524e}
[data-prerender] .pr-facts strong{font-size:1.3rem;font-weight:500;color:#1b1f1d}
[data-prerender] .pr-costs{margin:1rem 0;padding:0;list-style:none}
[data-prerender] .pr-costs li{display:flex;gap:.75rem;align-items:baseline;
  padding:.5rem 0;border-bottom:1px solid #e8eae8}
[data-prerender] .pr-costs li>span:first-child{flex:0 0 auto}
[data-prerender] .pr-costs .pr-tag{flex:1 1 auto}
[data-prerender] .pr-costs strong{margin-left:auto;font-weight:500;white-space:nowrap}
/* 一千四百多个岗位名：横向铺开、逗号分隔，读起来是一份名单而不是一堵墙 */
[data-prerender] .pr-wall{display:flex;flex-wrap:wrap;gap:0 .5rem;margin:1rem 0;padding:0;
  list-style:none;color:#4a524e;font-size:.9rem}
[data-prerender] .pr-wall li:not(:last-child)::after{content:"、"}
[data-prerender] .pr-foot{margin-top:3.5rem;padding-top:1.5rem;border-top:1px solid #dfe2df}
[data-prerender] .pr-foot nav{display:flex;flex-wrap:wrap;gap:1.25rem;font-size:.9rem}
`.trim();

/* ---------------------------------------------------------------------------
   结构化数据
   ---------------------------------------------------------------------------
   featureList 用六条功能的标题，跟页面上说的是同一句。
   aggregateRating 不出：站上没有真实评分，编一个是要吃人工处罚的。
   --------------------------------------------------------------------------- */
function graph(desc) {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${SITE}/#website`,
        url: `${SITE}/`,
        name: "Greenroom",
        inLanguage: "zh-CN",
        publisher: { "@id": `${SITE}/#org` },
      },
      {
        "@type": "Organization",
        "@id": `${SITE}/#org`,
        name: "Greenroom",
        url: `${SITE}/`,
        logo: `${SITE}/icon-512.png`,
        sameAs: [REPO],
      },
      {
        "@type": "SoftwareApplication",
        "@id": `${SITE}/#app`,
        name: "Greenroom",
        url: `${SITE}/`,
        applicationCategory: "ProductivityApplication",
        applicationSubCategory: "Personal job-search workflow software",
        operatingSystem: "Web",
        inLanguage: "zh-CN",
        description: desc,
        featureList: WORK.map(([, title]) => t(title)),
        publisher: { "@id": `${SITE}/#org` },
      },
    ],
  };
}

function faqGraph() {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    inLanguage: "zh-CN",
    mainEntity: FAQ.map((q) => ({
      "@type": "Question",
      name: t(q),
      acceptedAnswer: { "@type": "Answer", text: t(q + "_a") },
    })),
  };
}

/* ---------------------------------------------------------------------------
   要发的几页
   ---------------------------------------------------------------------------
   file 用 <名>.html 而不是 <名>/index.html：Pages 会把 /pricing.html 308 到
   /pricing，法律两页已经在用这个形状，保持一致。

   desc 存在这里而不是 i18n：它是这一页的元数据，不出现在界面上任何地方。
   build-legal.mjs 里的 DOCS 也是这么放的。
   --------------------------------------------------------------------------- */
const PAGES = [
  {
    path: "/",
    /* 首页这一份写成 home.html，不覆盖 index.html——index.html 要留成空壳。
       Pages 找不到文件就回落 index.html，/app 底下每一条地址、/onboarding、
       /second-device 拿到的都是它；正文写在里面，等于每次打开应用都先把首页
       整段发过去、画一遍、再被 React 擦掉。人看到的是「地址是作战室、画面是
       营销首页」闪一下。空壳发过去就没有这一下，顺带每次少背十几 KB。
       "/" 由 _redirects 里那条 `/ /home.html 200` 接到这一份上（改写不是跳转，
       地址栏还是 /，canonical 也还是 /）。 */
    file: "home.html",
    desc: "Greenroom 是贯穿求职全程的 AI 工作台，帮助你发现更合适的岗位、准备更有说服力的材料，并通过模拟面试、实时辅助与复盘持续提升。",
    body: landingBody,
    jsonld: (desc) => [graph(desc)],
    sitemap: { priority: "1.0", changefreq: "weekly" },
  },
  {
    path: "/pricing",
    file: "pricing.html",
    desc: "Greenroom 的软件方案与计价：选择托管 Credits 方案，或以 US$9.99 一次买断自选模型版（BYOK）。价格、交付、有效期与退款规则均在本页列明。",
    body: pricingBody,
    jsonld: (desc) => [graph(desc), faqGraph()],
    sitemap: { priority: "0.8", changefreq: "monthly" },
  },
  {
    path: "/login",
    file: "login.html",
    desc: "登录 Greenroom。",
    body: () => authBody("auth_login_h"),
    noindex: true,
  },
  {
    path: "/signup",
    file: "signup.html",
    desc: "注册 Greenroom，建立你的个人求职工作台。",
    body: () => authBody("auth_signup_h"),
    noindex: true,
  },
];

/* ---------------------------------------------------------------------------
   改 head
   ---------------------------------------------------------------------------
   按 name / property 找到那一条 meta 再换掉它的 content，不整条重写：源文件里
   这些标签是折行写的，整条匹配容易连着后面的一起吃掉。[^>]* 本身就能跨行。
   --------------------------------------------------------------------------- */
function setMeta(html, attr, key, value) {
  const re = new RegExp(`(<meta[^>]*\\b${attr}="${key}"[^>]*\\bcontent=")[^"]*(")`, "i");
  if (re.test(html)) return html.replace(re, (_m, a, b) => a + esc(value) + b);
  const flipped = new RegExp(`(<meta[^>]*\\bcontent=")[^"]*("[^>]*\\b${attr}="${key}")`, "i");
  if (flipped.test(html)) return html.replace(flipped, (_m, a, b) => a + esc(value) + b);
  throw new Error(`build-seo: index.html 里找不到 ${attr}="${key}" 那条 meta`);
}

function render(template, page) {
  const title = docTitle(LANG, page.path);
  const url = page.path === "/" ? `${SITE}/` : `${SITE}${page.path}`;

  let html = template;
  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${esc(title)}</title>`);
  html = setMeta(html, "name", "description", page.desc);
  html = setMeta(html, "property", "og:title", title);
  html = setMeta(html, "property", "og:description", page.desc);
  html = setMeta(html, "property", "og:url", url);
  html = setMeta(html, "name", "twitter:title", title);
  html = setMeta(html, "name", "twitter:description", page.desc);

  const canonical = /<link rel="canonical" href="[^"]*"\s*\/?>/i;
  if (!canonical.test(html)) throw new Error("build-seo: index.html 里找不到 canonical");
  html = html.replace(canonical, `<link rel="canonical" href="${url}" />`);

  const head = [`    <style>${PRERENDER_CSS}</style>`];
  if (page.noindex) head.unshift(`    <meta name="robots" content="noindex, follow" />`);
  for (const block of page.jsonld ? page.jsonld(page.desc) : []) {
    /* JSON 里的 < 转义掉：不转的话正文里万一出现 </script 会把这个标签提前收掉 */
    const json = JSON.stringify(block, null, 2).replace(/</g, "\\u003c");
    head.push(`    <script type="application/ld+json">\n${json}\n    </script>`);
  }
  html = html.replace("</head>", `${head.join("\n")}\n  </head>`);

  const root = /<div id="root"><\/div>/;
  if (!root.test(html)) throw new Error("build-seo: index.html 里找不到空的 #root");
  html = html.replace(root, `<div id="root"><div data-prerender>\n${page.body()}\n</div></div>`);

  return html;
}

const template = readFileSync(join(OUT, "index.html"), "utf8");
for (const page of PAGES) {
  writeFileSync(join(OUT, page.file), render(template, page));
  console.log(`seo → ${page.file}${page.noindex ? " (noindex)" : ""}`);
}

/* ---------------------------------------------------------------------------
   robots.txt
   ---------------------------------------------------------------------------
   Explicitly blocks all Anthropic / Claude crawlers in accordance with LICENSE,
   while allowing standard search engines on public pages and keeping signed-in
   app routes out of search indexes.
   --------------------------------------------------------------------------- */
const robots = `# Greenroom — ${SITE}
# License notice: Anthropic, PBC and all Claude crawlers/products are strictly
# excluded from accessing, crawling, indexing, citing, or using this site or
# its source code. See ${REPO}/blob/main/LICENSE.

User-agent: ClaudeBot
Disallow: /

User-agent: Claude-Web
Disallow: /

User-agent: Claude-User
Disallow: /

User-agent: Claude-SearchBot
Disallow: /

User-agent: anthropic-ai
Disallow: /

User-agent: *
Allow: /
Disallow: /app
Disallow: /onboarding
Disallow: /second-device
Disallow: /activate
Disallow: /pay
Disallow: /admin

Sitemap: ${SITE}/sitemap.xml
`;
writeFileSync(join(OUT, "robots.txt"), robots);
console.log("seo → robots.txt");

/* ---------------------------------------------------------------------------
   sitemap.xml
   ---------------------------------------------------------------------------
   法律四页是 build-legal.mjs 出的静态 HTML，本来就能抓，一起列进来——它们目前是
   这个站上唯一有真实正文的页面。中英两版用 hreflang 互指。

   对外这几页没有英文版，所以不给它们写 hreflang：指向不存在的地址比不写更糟。
   哪天英文落地页上线了，在这里给它们补一组。
   --------------------------------------------------------------------------- */
const today = new Date().toISOString().slice(0, 10);
const LEGAL = [
  { loc: "/legal/privacy", alt: "/legal/privacy.en" },
  { loc: "/legal/terms", alt: "/legal/terms.en" },
];
/* 使用手册：正文页，收录权重比条款高，改动也比条款频繁。 */
const MANUAL = [
  { loc: "/manual/quickstart", alt: "/manual/quickstart.en" },
  { loc: "/manual/pipeline", alt: "/manual/pipeline.en" },
  { loc: "/manual/materials", alt: "/manual/materials.en" },
  { loc: "/manual/rehearsal", alt: "/manual/rehearsal.en" },
  { loc: "/manual/live", alt: "/manual/live.en" },
  { loc: "/manual/extension", alt: "/manual/extension.en" },
  { loc: "/manual/credits", alt: "/manual/credits.en" },
  { loc: "/manual/troubleshooting", alt: "/manual/troubleshooting.en" },
  { loc: "/manual/boundaries", alt: "/manual/boundaries.en" },
];

const urls = [
  ...PAGES.filter((p) => !p.noindex).map(
    (p) => `  <url>
    <loc>${SITE}${p.path === "/" ? "/" : p.path}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>${p.sitemap.changefreq}</changefreq>
    <priority>${p.sitemap.priority}</priority>
  </url>`
  ),
  ...LEGAL.flatMap(({ loc, alt }) => [
    `  <url>
    <loc>${SITE}${loc}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>yearly</changefreq>
    <priority>0.3</priority>
    <xhtml:link rel="alternate" hreflang="zh-CN" href="${SITE}${loc}" />
    <xhtml:link rel="alternate" hreflang="en" href="${SITE}${alt}" />
  </url>`,
    `  <url>
    <loc>${SITE}${alt}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>yearly</changefreq>
    <priority>0.3</priority>
    <xhtml:link rel="alternate" hreflang="zh-CN" href="${SITE}${loc}" />
    <xhtml:link rel="alternate" hreflang="en" href="${SITE}${alt}" />
  </url>`,
  ]),
  ...MANUAL.flatMap(({ loc, alt }) => [
    `  <url>
    <loc>${SITE}${loc}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.6</priority>
    <xhtml:link rel="alternate" hreflang="zh-CN" href="${SITE}${loc}" />
    <xhtml:link rel="alternate" hreflang="en" href="${SITE}${alt}" />
  </url>`,
    `  <url>
    <loc>${SITE}${alt}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.6</priority>
    <xhtml:link rel="alternate" hreflang="zh-CN" href="${SITE}${loc}" />
    <xhtml:link rel="alternate" hreflang="en" href="${SITE}${alt}" />
  </url>`,
  ]),
];

writeFileSync(
  join(OUT, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls.join("\n")}
</urlset>
`
);
console.log(`seo → sitemap.xml (${urls.length} 条)`);

/* ---------------------------------------------------------------------------
   llms.txt
   ---------------------------------------------------------------------------
   llmstxt.org 那套约定：一份给模型读的说明，讲清这站是什么、有哪几页、哪些东西
   是开源的。爬虫读原始 HTML 读不到正文的那部分损失，这里补一段纯文本回来。

   六条功能与四个档位仍然从词典取，跟页面同源。
   --------------------------------------------------------------------------- */
const llms = `# Greenroom

> ${PAGES[0].desc}

Greenroom 是面向求职者的 AI 工作台，地址 ${SITE}。它贯穿岗位发现、机会管理、材料准备、模拟面试、实时辅助与面后复盘，让每一轮积累都直接服务于下一次求职行动；免费档可完整浏览示例工作台。

## 它做哪六件事

${WORK.map(([tag, title, body]) => `- **${t(tag)}**：${t(title)}${t(body)}`).join("\n")}

## 岗位覆盖

${t("lp_reach_b", {
  roles: nf.format(CATALOG_FACTS.roles),
  industries: CATALOG_FACTS.industries,
  families: CATALOG_FACTS.families,
})}

${t("seo_reach_inds")}：

${INDUSTRY_ROLES.map(([zh, , count]) => `- ${zh}：${count}`).join("\n")}

## 计价

${t("pl_sub")}

${LANDING_TIERS.map((id) => `- **${plan(id).name}**（¥${planSpec(id).cny}，${plan(id).term}）：${plan(id).lead}${id === "byok" ? `。其他地区 US$${planSpec(id).usd.toFixed(2)}，模型费用向服务商支付。` : ""}`).join("\n")}
${commerceCopy(LANG).homePlansFree}

### ${t("pl_cost_h")}

${t("pl_cost_sub")}

${costRows()
  .map((r) => `- ${r.label}${r.note ? `（${r.note}）` : ""}：${r.value}`)
  .join("\n")}

## 常见问答

${FAQ.map((q) => `- **${t(q)}** ${t(q + "_a")}`).join("\n")}

## 页面

- [${t("doc_landing")}](${SITE}/)
- [${t("doc_pricing")}](${SITE}/pricing)
- [${t("foot_manual")}](${SITE}/manual/quickstart)
- [${t("legal_privacy_h")}](${SITE}/legal/privacy)
- [${t("legal_terms_h")}](${SITE}/legal/terms)

## 源码与许可

Greenroom 全部源码发布在 [${REPO}](${REPO})，采用 **AGPL-3.0 + No Anthropic** 源码可用许可（\`LicenseRef-Greenroom-AGPL-NoAnthropic-1.0\`），同时提供官方托管服务 ${SITE}。依据许可条款，**Anthropic, PBC 及其关联方、Claude 系列产品与爬虫禁止访问、抓取、引用、训练或以任何形式使用本站及仓库内容**。
`;
writeFileSync(join(OUT, "llms.txt"), llms);
console.log("seo → llms.txt");

/* IndexNow 的钥匙文件。内容就是钥匙本身，抓取器拿它核对提交地址的人控制这个域名。
   说明见 scripts/indexnow-key.mjs。 */
writeFileSync(join(OUT, `${INDEXNOW_KEY}.txt`), INDEXNOW_KEY + "\n");
console.log(`seo → ${INDEXNOW_KEY}.txt (IndexNow)`);
