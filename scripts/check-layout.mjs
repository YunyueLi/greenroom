#!/usr/bin/env node
/* 版式硬卡口：把「各屏幕宽高下页面是否还站得住」变成机器能判的事。
 *
 * 每条路由 × 每个视口都查一遍：
 *   1) 页面留白单一权威 —— 左右留白只能由 .page 决定（宽屏 28、窄屏 16），
 *      正文第一行必须正好贴着这个留白。谁在里面又自设一层，这里就红。
 *   2) 没有横向溢出 —— 页面和内部滚动容器都不许横着长出去。
 *   3) 内容不被切掉 —— 任何 overflow 藏起来的盒子，都不许把带字的内容留在
 *      可视区外面（矮屏幕上的定高驾驶舱最容易犯）。
 *   4) 主行动够得着 —— 每屏那个最关键的按钮，滚过去之后必须真的在视口里。
 *   5) 滚轮真的能滚 —— 内容超出一屏时，把滚轮放在正文中间必须能滚动。
 *      这一条是踩出来的：面试间两栏带着 overscroll-behavior: contain，自己
 *      又没有可滚内容，滚轮被拦住不往外层传，整页一动不动。前四条全过。
 *   6) 输入框随字数长高，且没有字被闷在框里。
 *   7) 表格每行等高。
 *
 * 2026.08.12 补上最要紧的一半：**助手栏开着再量一遍**。
 *   在这之前每一屏都是助手栏关着量的，于是「开栏 → 内容区少掉六七百像素 → 整屏
 *   掉进手机档」这一整类问题一路没人拦：用户在 1440 的笔电上开栏，表格散成一堆
 *   卡片、工具条折三行，看着就是崩了。开着栏那一遍除了上面七条，另加三条：
 *   8) 内容区宽度下限 —— 助手栏无论怎么开、怎么拖，内容区不许被压到
 *      LAYOUT.contentMin（560）以下。这条是壳的承诺，屏自己管不着。
 *   9) 不许掉进不该掉的那一档 —— 路由自己申报 keepWide：「内容区还有 N 像素时，
 *      这个元素必须还显示着」。同一台屏关着栏是表格、开着栏变卡片，就在这里报。
 *  10) 工具条不许折到三行 —— 内容区还有 560 以上时，.page-head 最多两行。
 *
 * 2026.08.12 再补三条，把「不等宽」和「按视口判档」这两类从根上焊死：
 *  11) 跨屏等宽 —— 同一个视口、同一个助手栏状态下，每一屏内容带的左边缘和宽度
 *      必须完全相等。用户点名过两次：模拟练习那一屏在 .page 的留白里又套了一层
 *      居中的 46rem，1440 上左边缘比别的屏往里 208px。
 *  12) 屏内不许再套一层横向留白 —— 竖着摆的那种容器里，每个子块都得贴着父级的
 *      内容左边缘。第 1 条只查 .page 的头一个孩子，套在第二层往下的（.ls-wrap
 *      里那个居中的 46rem、驾驶舱里 .mir-db-* 那三条 max-width:860 + margin:auto）
 *      它一条都看不见。
 *  13) 屏内的响应式不许按视口判 —— .page 里面的东西一律用容器查询。这是「助手栏
 *      一开左边就崩」那一整类的病根：阈值照整屏宽度定，开栏后内容区少掉六七百像素，
 *      而视口没变，于是屏还按「很宽」排。自动放过三种：规则打在 .page 元素自己
 *      身上的（元素查不到自己的容器）、条件里带 height 的（容器查询只有 inline-size，
 *      高度表达不了）、以及命中的元素根本不在 .page 里的（壳层、弹层、对外页面）。
 *      剩下确实要按视口判的写进 VIEWPORT_OK，一条一个理由。
 *  14) 这一屏必须真的渲染出内容 —— 路由自己申报 must（「这几个元素必得在」）。
 *      材料工作室量了几十轮都是绿的，因为工作区是空的：编辑视图和那张纸根本没
 *      渲染，前十三条量的是一屏空白。夹具一失效就在这里报，而不是继续报绿。
 *
 * 跑法：
 *   node scripts/check-layout.mjs                     # 量本机 5347 的开发服务器
 *   node scripts/check-layout.mjs --serve app-v2/dist # 量构建产物（流水线用这个）
 *   node scripts/check-layout.mjs --shots /tmp/shots  # 顺便存图给人看
 *   node scripts/check-layout.mjs --only pipeline,studio  # 只跑这几条路由
 *   node scripts/check-layout.mjs --own-browser       # 自己起浏览器，别碰 9222 上那个
 *   本地跑一律建议带 --own-browser：9222 上蹲着的多半是用户自己在用的 Chrome，
 *   接管它既会在他脸上开关几百个页面，量到的也是他的缩放与滚动条样式，不是干净环境。
 *   加 --quick 只跑六个代表性视口；--no-ai 跳过助手栏开着那一半（不建议）；
 *   --ai 只跑开着那一半。
 *
 * 浏览器：优先接管常驻的那一个（CHROME_WS / 127.0.0.1:9222），接不上才自己起。
 *   多条会话同时改这个仓库，一人一个 Chrome 会把机器压垮、共用一个又会互相把
 *   页面和执行上下文踩掉，所以整轮跑之前先抢一把文件锁，抢不到就排队等。
 *   --no-lock 可以关掉（流水线里只有一个跑法，不需要排队）。
 */
import { resumeFixture } from "./lib/layout-fixtures.mjs";
import { createServer, get as httpGet } from "node:http";
import { readFile, stat, mkdir, unlink } from "node:fs/promises";
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { open } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, extname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..");
// puppeteer-core 装在 app-v2 里（这仓库的依赖都在那边），从那儿解析
const req = createRequire(join(ROOT, "app-v2", "package.json"));
const puppeteer = (await import(pathToFileURL(req.resolve("puppeteer-core")).href)).default;

/* ---------------------------------------------------------------- 参数 --- */
const argv = process.argv.slice(2);
const arg = (k) => {
  const i = argv.indexOf(k);
  return i >= 0 ? argv[i + 1] : null;
};
const QUICK = argv.includes("--quick");
const SHOTS = arg("--shots");
const SERVE = arg("--serve");
/* --only 收逗号分隔的多条，按路径或中文名匹配任意一段。别的会话只想量自己那一屏
   时用它，整轮跑一遍要几分钟，九条线轮着排队等不起。 */
const ONLY = (arg("--only") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const NO_LOCK = argv.includes("--no-lock");
/* 自己起浏览器，不接管 9222 上那个（多半是用户在用的）。见 getBrowser。 */
const OWN_BROWSER = argv.includes("--own-browser");
const NO_AI = argv.includes("--no-ai");
const AI_ONLY = argv.includes("--ai");
/* --jobs N 把视口表分成 N 份，起 N 个自己跑自己那一份，最后并结果。
   --shard k/N 是分出来的那一份，由 --jobs 自己传，手工不必写。

   为什么按视口分而不是按路由：每换一个视口都要把整套夹具重新压一遍、页面重开，
   那是这轮里最贵的一步；按视口切，每一份内部还是原来那条串行路径，一行判断逻辑
   都不用改——并行化最容易引入的正是「换了写法之后量出来的结果不一样了」。 */
const JOBS = Math.max(1, Number(arg("--jobs") ?? 1) || 1);
const SHARD = (() => {
  const s = arg("--shard");
  if (!s) return null;
  const [k, n] = s.split("/").map(Number);
  return Number.isFinite(k) && Number.isFinite(n) && n > 0 ? { k, n } : null;
})();
/* 默认量的是 5347 上那个开发服务器。多工作树并行时这是个坑：那个端口上跑的可能是
   别人分支的代码，于是你新加的路由落到兜底路由、显示成首页，报出来是「主行动缺」，
   看着像自己的版式坏了。量自己这一份就带上 --serve app-v2/dist（先 npm run build），
   它会自己起一个静态服务，谁也不干扰。 */
let BASE = arg("--base") ?? "http://localhost:5347";

/* 内容区宽度下限，与 app-context 的 LAYOUT.contentMin 是同一个数：两根侧栏拖到
   最宽也不许把干活的那一列压到这个数以下。改那边必须改这里。 */
const CONTENT_MIN = 560;
/* 助手打开时左栏收成 56px；达到这个宽度才与页面并排，更窄时接管主工作区。 */
const AI_WIDE = 1080;

/* ------------------------------------------- 第 13 条的例外表（按视口判的白名单） --- */
/* 键是 CSS 选择器原文（去掉两头空白，逗号分组的按整组写），值是**为什么这一条
   非按视口判不可**。写不出理由的就不是例外，是缺陷。
   注意：三种情况脚本会自动放过，不用写进来——
     · 规则打在 .page 元素自己身上（`.page`、`.page.studio`、`.live-setup` 这些）：
       元素查不到自己所在的容器，容器查询对它永远不生效；
     · 媒体条件里带 height：容器查询只有 inline-size，高度根本表达不了；
     · 选择器命中的元素一个都不在 .page 里：壳层、弹层、对外页面本来就没有容器。 */
const VIEWPORT_OK = {
  ".ls-wrap": "满高驾驶舱的退路，同一条规则里还判着 max-height，height 容器查询表达不了",
  ".ls-grid": "同上（.live-setup 那对互补规则）",
  ".ls-main,.ls-side": "同上",
  ".ls-launch": "同上，而且吸底是相对视口吸的",
  ".ls-hotkeys": "同上",
  ".room-tabs":
    "作战室的章节页签只在右栏变成盖上来的抽屉时才出现，而右栏是一栏还是抽屉由视口决定（shell.css 的 max-width: 1179px），所以这一条跟的就是视口",
  ".axp-flow-tag":
    "长在运转图那块画布的表头上。画布这一支不能有查询容器：全屏用 position: fixed，而 container-type 会顺带打开 contain: layout 把它困住；拟合缩放还要靠量 .mv-scroll 的 clientWidth。同一条理由写在 screens.css 的 .axp-topbar 那段",
};

/* --------------------------------------------------- 简历夹具（材料工作室） --- */
/* 这一份是**所有人以后要用的夹具**，怎么用、为什么这么写，都在这段注释里。
 *
 * 为什么非要有它：材料工作室最要紧的那一屏（编辑视图 = 左表单 + 右边整张 A4）
 * 只有在「用户有自己的简历」时才渲染。工作区空着的时候那一屏是一段导入引导，
 * 于是这个脚本量了几十轮，`.studio-edit` 和 `.sheet` 一次都没量到过——用户截图里
 * 「工具条最右那颗导出被切掉一半、右边那张纸也切掉一块」，脚本全程报绿。
 *
 * 怎么喂进去（两条路都试过，只有这一条走得通）：
 *   · ✗ 从页内调 store 的 setResumeText —— 那是模块作用域里的函数，页面上下文
 *     拿不到，`window` 上也没有挂出来。
 *   · ✗ 直接 localStorage.setItem("gr_workspace", '{"resumeText":"…"}') ——
 *     写得进去，但 store 的 isWorkspace() 校验会整份拒收，然后**静默**回到示例：
 *     它要求 v 恰好等于 SCHEMA_VERSION、opportunities 与 stories 是数组、
 *     bullets 是对象、每条机会都带字符串 id 和 company。少一样都白写，而且没有
 *     任何报错——量出来就是 `.studio-edit` 无、`.sheet` 无。
 *   · ✓ 写一份**结构完整**的工作区（下面这个），而且必须在 page.goto 之前写：
 *     store.ts 里 `let ws = load()` 是模块加载时就跑的，页面起来之后再写要等
 *     下一次导航才生效。所以顺序是「先进一次页面 → 清 gr_ → 写夹具 → 再进一次」，
 *     和种对话线程（gr_chat）那条路一模一样。
 *
 * 结构版本号（store.ts 的 SCHEMA_VERSION）改了这里也要改，否则又变成静默失效。
 * 第 14 条 must 就是为这件事留的警报器：夹具没生效，材料工作室直接红。
 *
 * 人物只能用 examples/demo-workspace/ 那套虚构世界（林一帆 / 星澜科技 / 远屿资本），
 * 真人数据一个字都不许进——这个仓库要往公开仓同步。 */
// Complete fictional data is shared with the mock interaction checks.

/* -------------------------------------------------------------- 视口表 --- */
/* 宽和高都要覆盖：大屏、常规笔电、矮笔电、平板横竖、手机、以及被拖矮的窗口。 */
const VIEWPORTS = [
  /* 2026.08.05 补齐比例极端的那几种。原来只有 13 种，缺的正是最容易破的：
     手机横置只有 390 高、超宽屏一行能排下六列、窗口被拖到 500 高、320 的老手机。
     「各种宽高比例都要对」这件事，不把这些量进来就是空话。 */
  { w: 3440, h: 1440, tag: "超宽大" },
  { w: 2560, h: 1080, tag: "超宽" },
  { w: 1920, h: 1200, tag: "桌面 16:10" },
  { w: 1920, h: 1080, tag: "桌面大" },
  /* 用户报错时的原始宽度：助手栏开着后内容区会从 1368 收到约 918。
     只量相邻的 1512/1440 会漏掉恰好卡在某个内容断点上的回归。 */
  { w: 1600, h: 900, tag: "助手栏复现" },
  { w: 1512, h: 982, tag: "笔电 16" },
  { w: 1440, h: 900, tag: "笔电 14" },
  /* 用户截图来自 Retina 录屏，换算后的 CSS 视口约为 1323×654。它恰好会让
     助手与工作区并排，又把简历四步顶栏压到最容易换行、撞角标的一档。 */
  { w: 1323, h: 654, tag: "助手并排临界" },
  { w: 1366, h: 768, tag: "矮笔电" },
  { w: 1280, h: 800, tag: "小笔电" },
  { w: 1440, h: 700, tag: "拖矮窗口" },
  { w: 1180, h: 820, tag: "平板横" },
  { w: 1024, h: 1366, tag: "平板竖大" },
  { w: 834, h: 1112, tag: "平板竖" },
  { w: 768, h: 1024, tag: "小平板" },
  { w: 430, h: 932, tag: "手机大" },
  { w: 390, h: 844, tag: "手机" },
  { w: 375, h: 667, tag: "手机小" },
  { w: 320, h: 568, tag: "最小手机" },
  { w: 390, h: 1180, tag: "窄而高" },
  { w: 900, h: 900, tag: "方屏" },
  { w: 1280, h: 600, tag: "拖到很矮" },
  { w: 1024, h: 500, tag: "极矮" },
  { w: 932, h: 430, tag: "大手机横置" },
  { w: 844, h: 390, tag: "手机横置" },
];
const QUICK_SET = new Set(["笔电 14", "矮笔电", "拖矮窗口", "平板竖", "手机", "手机小"]);
const ALL_VPS = QUICK ? VIEWPORTS.filter((v) => QUICK_SET.has(v.tag)) : VIEWPORTS;
/* 隔一个取一个，不是切成连续的几段：视口表是从大到小排的，切段会让第一份全是
   超宽屏、最后一份全是手机，各份耗时差出好几倍，整轮还是得等最慢那一份。 */
const VPS = SHARD ? ALL_VPS.filter((_, i) => i % SHARD.n === SHARD.k) : ALL_VPS;

/* -------------------------------------------------------------- 路由表 --- */
/* cta = 这一屏最关键的那个按钮，必须够得着。gutters=false 表示这页不走
   .page 那套留白（落地页和指挥台是各自的版式），只查溢出与裁切。
   noAi=true 表示这一页不出助手栏（对外页面，以及指挥台——那一屏整屏就是这条
   对话，右边不再画第二份），不必量开着栏的那一半。
   keepWide = 「内容区还有 N 像素宽的时候，这个元素必须还显示着」，见文件头第 9 条。 */
const ROUTES = [
  { path: "/", name: "落地页", gutters: false, noAi: true, cta: ".lp-hero a.lp-pill, .lp-cta-row a" },
  /* 订阅页跟落地页同一套版式（.lp），也是对外的一页，一样要逐屏量。
     主行动位于免费体验区；登录、币种和支付渠道状态不会改变这个稳定入口。 */
  { path: "/pricing", name: "订阅页", gutters: false, noAi: true, cta: ".cm-trial .lp-pill.is-primary" },
  /* 开通页同一套版式。没登录时这一屏只有一张卡加一颗「去登录」，那颗就是主行动
     ——从渠道结算页跳回来的人第一眼看的是它，被裁掉等于付了钱进不来。 */
  { path: "/activate", name: "开通页", gutters: false, noAi: true, cta: ".act-card .lp-pill" },
  /* 旧结账地址应安全回到定价页。 */
  { path: "/pay", name: "旧结账安全回跳", gutters: false, noAi: true, cta: ".cm-trial .lp-pill.is-primary" },
  // 指挥台一屏两态：没开口时是招呼页，开了对话整屏交给那条线程。两态都要量，
  // 否则对话页永远没人管——它才是这个产品的主入口。
  /* 指挥台整屏就是那条对话（2026.08.09 改）：进来第一眼是输入框，说一句话就能
     把整条求职链路调起来。主行动是那个发送钮；一句都没说时它和招呼一起竖着居中。 */
  {
    path: "/app",
    name: "指挥台",
    gutters: false,
    noAi: true,
    cta: ".chat-composer-row .hc-run",
    grow: ".chat-composer .hc-input",
  },
  {
    path: "/app/pipeline",
    name: "助手对话",
    gutters: false,
    noAi: true, // 这一条本身就是开着栏量的（下面 aiOpen），不用再叠一遍
    /* 桌面在管线旁打开助手栏；手机没有侧栏，直接进入 /app 的完整助手页。
       同一条种子对话在两种自适应形态下都要量，不再把手机当成缩窄的桌面。 */
    aiOpen: true,
    cta: ".aip .chat-composer-row .hc-run",
    grow: ".aip .chat-composer .hc-input",
    mobilePath: "/app",
    mobileCta: ".chat-composer-row .hc-run",
    mobileGrow: ".chat-composer .hc-input",
    // 种一条有工具步骤、有产物卡、有长英文串的线程，不依赖模型
    seed: {
      v: 1,
      cur: "th-check",
      threads: [
        {
          id: "th-check",
          title: "明天面星澜科技，今晚先准备哪一块",
          at: "2026-08-05T00:00:00.000Z",
          msgs: [
            { id: "u1", role: "user", at: "2026-08-05T00:00:00.000Z", text: "明天面星澜科技，今晚先准备哪一块？我手上还有两个机会在等回复。" },
            {
              id: "a1",
              role: "assistant",
              at: "2026-08-05T00:00:01.000Z",
              text: "先备**评测体系**那一块，它是这场面试唯一会被问穿的地方。\n- 你的材料里没有直接对得上的经历，招聘要求把它列成重点。\n- 今晚只做一件事：把去年那个上线前的抽检流程写成一段六十秒能讲完的话。\n- 另外两个机会都在等对方回复，今晚不用动。",
              steps: [
                { tool: "look_workspace", label: "看了你的工作台", detail: "简历、3 条机会、8 条经历", state: "done" },
                { tool: "read_opportunity", label: "读了「星澜科技」", detail: "AI 产品经理，契合 72，评测那条是缺口", state: "done" },
                { tool: "save_to_opportunity", label: "存进了「星澜科技」", detail: "星澜科技 · AI 产品经理｜今晚要背的那段", state: "done", undo: { kind: "opp-patch", oppId: "opp-1", before: {} } },
              ],
              links: [{ kind: "opp", id: "opp-1", label: "星澜科技", sub: "AI 产品经理" }],
            },
            { id: "u2", role: "user", at: "2026-08-05T00:00:02.000Z", text: "再短一点，我只有二十分钟" },
            {
              id: "a2",
              role: "assistant",
              at: "2026-08-05T00:00:03.000Z",
              text: "二十分钟就只背这一句开头，剩下的临场讲：\n- 「去年那版上线前，我们没有评测集，我拉了三个人做了两百条人工抽检，把明显错的那类先挡住。」\n- 追问一定是「为什么不做自动评测」，答：当时没有标注预算，先用人工换时间。\n- 长串示例 systemuserassistantusertoolsystemuserassistant 用来验证窄屏不破版。",
            },
          ],
        },
      ],
    },
  },
  {
    path: "/app/pipeline",
    name: "机会管线",
    cta: ".page-head-r .btn-primary",
    workspace: true,
    /* 一张十列的表在 640 以下确实该交回卡片列表，但 640 以上必须还是表——排不下就
       让表自己横滑（.is-track），不是散成一堆卡片。用户看到的「崩了」就是这一条：
       1440 的笔电开了助手栏，内容区还有七百，表却已经掉进手机档。 */
    keepWide: [{ sel: ".ptbl-wide", min: 640, what: "机会表格" }],
  },
  { path: "/app/discover", name: "找岗位", cta: null },
  /* 登录态不再保留示例机会，因此作战室必须指向上面非示例工作区夹具中的真实 id。
     must 同时钉住“已存在机会渲染完整作战室”，下一条再单独验证不存在 id 的空态。 */
  {
    path: "/app/opportunity/opp-xinglan",
    name: "作战室",
    cta: null,
    workspace: true,
    must: [{ sel: ".page.room .room-head", what: "作战室的抬头" }],
  },
  /* 地址里那个机会不存在时的空态。以前这里会静默退回示例那一条，整间作战室照常
     渲染出别人的岗位要求和面试轮次，地址栏还挂着那个错 id。留一条路由钉住它。 */
  { path: "/app/opportunity/no-such-opp", name: "作战室空态", cta: ".gr-empty-act button", workspace: true },
  /* 材料工作室要先喂一份简历，不然量的是导入引导那一屏，编辑视图和那张纸都不在。
     resume: true 就是喂夹具（见上面 resumeFixture 那段），must 是夹具的警报器。
     gr_studio_view 一并写成 edit：那一档是这一屏的默认值，也是用户撞见问题的那一档，
     但它是记在本机的偏好，上一轮别人切到「原文」就会留在浏览器里，不写就量错屏。 */
  {
    path: "/app/studio",
    name: "简历工作室起始态",
    emptyWorkspace: true,
    cta: ".rshome-start-paths > button:first-child",
    must: [
      { sel: ".studio-home .rshome-start-paths", what: "三条创建路径" },
      { sel: ".studio-home .rshome-template-grid", what: "专业模板列表" },
    ],
  },
  {
    path: "/app/studio",
    name: "简历工作室",
    cta: null,
    resume: true,
    must: [
      { sel: ".studio-edit", what: "编辑视图那两栏" },
      { sel: ".studio-edit-form .red", what: "编辑器表单" },
      /* 单面板切换由 .page 的实际内容宽度决定，不是视口宽度。右侧助手
         打开后，1280px 视口也可能只剩下 780px 内容带；此时 A4 应只在
         「预览」任务中渲染，不能要求内容面板机械并排。 */
      { sel: ".studio-edit-prev .sheet", what: "桌面编辑区右侧的 A4", minContainerW: 781 },
    ],
  },
  {
    path: "/app/studio",
    name: "简历工作室岗位适配",
    cta: null,
    resume: true,
    studioMode: "fit",
    must: [
      { sel: ".rs-target-list .mark-chip", what: "目标岗位的公司标识" },
      { sel: ".rs-target-list .rs-target-copy", what: "公司与岗位信息块" },
      { sel: ".rs-target-list .rs-target-meta", what: "契合度与进入动作" },
    ],
  },
  { path: "/app/stories", name: "经历库", cta: ".page-head-r button" },
  /* 宽而高的屏上开始键在右栏小票卡里，窄/矮屏回到吸底启动条——两处任一可见即可达 */
  {
    path: "/app/mock",
    name: "模拟面试",
    cta: ".mw-launch .btn-primary",
    workspace: true,
    must: [
      { sel: ".mw-pick .ls-opps .ls-opp", what: "与实时助手共用的岗位选择卡" },
      { sel: ".mw-pick .opp-readiness", what: "所选岗位材料状态" },
      { sel: ".mw-config .mw-settings", what: "直接可见的练习设置" },
    ],
  },
  {
    path: "/app/mock/room?opp=opp-xinglan&persona=behavioral&mode=text&count=5",
    name: "模拟面试链接返回设置",
    workspace: true,
    cta: ".mw-launch .btn-primary",
    must: [{ sel: ".mw-config", what: "链接预填后的统一设置页" }],
  },
  {
    path: "/app/mock/room?opp=opp-xinglan&persona=technical&mode=voice&count=5&focus=structure,specifics",
    name: "英文模拟面试",
    lang: "en",
    workspace: true,
    gutters: false,
    mockPhase: "live",
    cta: ".mir-conversation .hc-run",
    must: [{ sel: ".mir-mic", what: "English voice input" }],
  },
  /* mockPhase 从唯一设置页点击开始，再测真实会话或复盘。会话复用聊天的内容带，
     复盘仍按 .page 留白验证；等宽比较按实际助手可见状态分组。 */
  {
    path: "/app/mock/room?opp=opp-xinglan&persona=behavioral&mode=text&count=1",
    name: "面试间",
    workspace: true,
    gutters: false,
    mockPhase: "live",
    cta: ".mir-conversation .hc-run",
    grow: ".mir-conversation textarea",
    must: [{ sel: '.mock-room[data-phase="live"] .mir-live', what: "正在进行的面试间" }],
  },
  {
    path: "/app/mock/room?opp=opp-xinglan&persona=behavioral&mode=text&count=1",
    name: "复盘屏",
    workspace: true,
    mockPhase: "debrief",
    cta: ".mir-db-actions .btn-primary",
    must: [
      { sel: '.mock-room[data-phase="debrief"] .mir-db-main', what: "复盘正文" },
      { sel: ".mir-reviews .mir-rev", what: "复盘题卡" },
    ],
  },
  {
    path: "/app/live",
    name: "实战助手",
    cta: ".ls-launch button",
    workspace: true,
    must: [
      { sel: ".ls-opps .mark-chip", what: "实战助手岗位 Logo" },
      { sel: ".ls-opps .ls-opp-copy", what: "实战助手岗位信息块" },
      { sel: ".ls-opps .ls-opp-meta", what: "实战助手契合度与选中态" },
    ],
  },
  { path: "/app/atlas", name: "岗位地图", cta: null },
  /* 目录页本身看不到运转图节点，英文长岗位名和拟合缩放过去一直没人量。
     这一条把语言切到英文并真点进运转图；measure 会逐节点检查三行有没有被裁，
     还会把 transform 后的视觉字号守在 8px 以上。 */
  {
    path: "/app/atlas",
    name: "岗位运转图（英文）",
    cta: null,
    lang: "en",
    /* Use the exact dense pipeline reported on desktop, not the smaller default
       flywheel. This keeps the regression tied to the real 16-seat map whose
       footer previously crossed the canvas border. */
    atlasIndustry: "game",
    atlasFlow: true,
    must: [{ sel: ".axp-flow-surface", what: "岗位运转视图" }],
  },
];
const ROUTE_SET = ONLY.length
  ? ROUTES.filter((r) => ONLY.some((o) => r.path.includes(o) || r.name.includes(o)))
  : ROUTES;
if (!ROUTE_SET.length) {
  console.error(`--only ${ONLY.join(",")} 一条路由都没匹配上。可选：${ROUTES.map((r) => r.name).join("、")}`);
  process.exit(2);
}

/* 这一屏这个视口要量哪几遍：关着助手栏一遍，够宽的话开着再一遍。
   窄屏不叠开栏那一遍——那个宽度下助手栏是盖上来的一层，内容区一像素都不少，
   而助手对话本身的版式由「助手对话」那条路由在全部 23 个视口里量过了：
   桌面量侧栏，手机量完整页面。 */
function passesFor(r, vp) {
  const both = !r.noAi && !NO_AI && vp.w >= AI_WIDE;
  if (!both) return AI_ONLY && !r.aiOpen ? [] : [{ ai: !!r.aiOpen, tag: "" }];
  if (AI_ONLY) return [{ ai: true, tag: "开着助手栏" }];
  return [
    { ai: false, tag: "" },
    { ai: true, tag: "开着助手栏" },
  ];
}

/* ------------------------------------------------------------ 静态服务 --- */
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
};
async function serveDir(dir) {
  const root = resolve(ROOT, dir);
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    let file = join(root, decodeURIComponent(url.pathname));
    try {
      const s = await stat(file);
      if (s.isDirectory()) file = join(file, "index.html");
    } catch {
      /* 下面统一回落 */
    }
    let body = null;
    try {
      body = await readFile(file);
    } catch {
      // 前端路由回落到首页，线上 Pages 也是这么处理应用内路径的。
      file = join(root, "index.html");
      try {
        body = await readFile(file);
      } catch {
        res.writeHead(404).end("not found");
        return;
      }
    }
    res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" });
    res.end(body);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

/* 某些受限流水线连 127.0.0.1 都不许 bind/connect。CI 下用 Puppeteer 的请求
   拦截直接回放 dist 文件：地址和 BrowserRouter 路径仍是 http URL，量到的页面与
   静态服务一致，但整个过程不占端口。 */
// Layout evidence uses a fictional model response through the production HTTP
// contract. It never calls the paid model, and must wait for the visible question.
async function layoutFixtureResponse(request) {
  const path = new URL(request.url()).pathname;
  // Seed storage on an inert same-origin document. A mounted protected route can
  // observe the new session before the workspace is installed and redirect away.
  if (path === "/__layout_seed__.html") {
    await request.respond({ status: 200, contentType: "text/html", body: "<!doctype html><title>Layout fixture</title>" });
    return true;
  }
  if (path !== "/api/mock") return false;
  const headers = {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": request.headers()["access-control-request-headers"] || "*",
  };
  if (request.method() === "OPTIONS") {
    await request.respond({ status: 204, headers });
    return true;
  }
  const input = JSON.parse(request.postData() || "{}");
  const question = input.lang === "en"
    ? "Tell me about a time you evaluated an AI product. How did you define success, choose a trade-off, and measure the outcome?"
    : "请讲一次你评估 AI 产品的经历。你如何定义成功、做出取舍，并验证最终的结果？";
  const report = "## 总评\n你交代了评测和灰度过程。下次请补充你负责的决策，以及上线后的指标变化。\n\n## 最该修的三个点\n- 说明你个人的职责。\n- 给出清晰的前后对比。\n- 解释为什么选择这个方案。";
  await request.respond({ status: 200, headers, contentType: "text/plain; charset=utf-8", body: (input.stage === "report" ? report : question) + "\n\u001eGR_OPERATION_DONE\n" });
  return true;
}
async function installLayoutFixtures(page) {
  await page.setRequestInterception(true);
  page.on("request", async (request) => {
    if (!(await layoutFixtureResponse(request))) await request.continue();
  });
}

async function interceptDir(page, dir) {
  const root = resolve(ROOT, dir);
  await page.setRequestInterception(true);
  page.on("request", async (request) => {
    try {
      if (await layoutFixtureResponse(request)) return;
      const url = new URL(request.url());
      let file = join(root, decodeURIComponent(url.pathname));
      try {
        const s = await stat(file);
        if (s.isDirectory()) file = join(file, "index.html");
      } catch {
        /* 下面统一回落 */
      }
      let body;
      try {
        body = await readFile(file);
      } catch {
        file = join(root, "index.html");
        body = await readFile(file);
      }
      await request.respond({ status: 200, contentType: MIME[extname(file)] ?? "application/octet-stream", body });
    } catch {
      await request.abort();
    }
  });
}

/* -------------------------------------------------------------- 浏览器 --- */
function chromePath() {
  const cands = [
    process.env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium-browser",
    "/usr/bin/chromium",
  ].filter(Boolean);
  const hit = cands.find((p) => existsSync(p));
  if (!hit) {
    console.error("找不到可用的 Chrome。装一个，或用 CHROME_PATH 指到可执行文件。");
    process.exit(2);
  }
  return hit;
}

/* --------------------------------------------------------------- 排队锁 --- */
/* 同一台机器上好几条会话都在改这个仓库，都会跑这个脚本，而它们共用一个常驻的
   无头浏览器。两个进程同时驱动同一个浏览器，症状是「页面打不开」和「执行上下文
   被销毁」——看着像页面自己崩了，其实是被隔壁那一轮换掉了标签。所以整轮跑之前
   抢一把文件锁，抢不到就排队等。
   锁文件放在系统临时目录，路径对同一个用户是固定的，几条会话看到的是同一把锁；
   要换地方就设 GR_LAYOUT_LOCK。 */
const LOCK = process.env.GR_LAYOUT_LOCK || join(tmpdir(), "greenroom-check-layout.lock");
const STALE_MS = 25 * 60 * 1000; // 一轮全量约五六分钟，二十五分钟还在就是死进程留下的
let lockHeld = false;

function pidAlive(pid) {
  try {
    process.kill(pid, 0); // 只探活，不真的发信号
    return true;
  } catch {
    return false;
  }
}

async function takeLock() {
  if (NO_LOCK) return;
  const started = Date.now();
  let said = false;
  for (;;) {
    try {
      /* wx 是原子的：文件已存在就直接失败，不会两个进程都以为自己拿到了 */
      const fh = await open(LOCK, "wx");
      await fh.writeFile(JSON.stringify({ pid: process.pid, at: Date.now(), only: ONLY }));
      await fh.close();
      lockHeld = true;
      return;
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
    }
    /* 拿不到就看看占着的那个还活着没有。崩掉的进程留下的锁必须能被接管，
       否则整个仓库的版式检查就被一个死进程永久堵死。 */
    let owner = null;
    try {
      owner = JSON.parse(readFileSync(LOCK, "utf8"));
    } catch {
      /* 写到一半被读到，当成刚立的锁，等下一轮 */
    }
    const dead = owner && (!pidAlive(owner.pid) || Date.now() - owner.at > STALE_MS);
    if (dead) {
      await unlink(LOCK).catch(() => {});
      continue;
    }
    if (!said) {
      said = true;
      console.error(`另一轮版式检查正在跑（pid ${owner?.pid ?? "?"}），排队等它。锁在 ${LOCK}`);
    }
    if (Date.now() - started > 40 * 60 * 1000) {
      console.error("等了四十分钟还没轮到，先退出。确认没有卡死的进程后重跑，或加 --no-lock。");
      process.exit(2);
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
}

async function dropLock() {
  if (!lockHeld) return;
  lockHeld = false;
  await unlink(LOCK).catch(() => {});
}
/* 被 Ctrl-C 或异常带走时也要把锁还掉，不然下一个人白等二十五分钟。
   退出钩子里只能用同步删除——事件循环已经不转了，await 不会被执行。 */
function dropLockSync() {
  if (!lockHeld) return;
  lockHeld = false;
  try {
    unlinkSync(LOCK);
  } catch {
    /* 尽力而为 */
  }
}
for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    dropLockSync();
    process.exit(130);
  });
}
process.on("exit", dropLockSync);
process.on("uncaughtException", (e) => {
  dropLockSync();
  throw e;
});

/* ---------------------------------------------------------- 拿到浏览器 --- */
/* 优先接管常驻的那一个：本机长期开着一个 chrome-headless-shell（9222），
   每条会话再各起一个 Chrome 会把机器压垮。接不上（流水线、别人的机器）才自己起。 */
function probeWs(url) {
  return new Promise((done) => {
    const rq = httpGet(url + "/json/version", { timeout: 1500 }, (res) => {
      let b = "";
      res.on("data", (c) => (b += c));
      res.on("end", () => {
        try {
          done(JSON.parse(b).webSocketDebuggerUrl ?? null);
        } catch {
          done(null);
        }
      });
    });
    rq.on("error", () => done(null));
    rq.on("timeout", () => {
      rq.destroy();
      done(null);
    });
  });
}

async function getBrowser() {
  const url = process.env.CHROME_WS || "http://127.0.0.1:9222";
  /* --own-browser：一律自己起一个，不接管 9222 上那个。
     接管是默认行为，本意是省内存，但 9222 上蹲着的往往就是**用户自己正在用的
     Chrome**——量一轮版式会在他的浏览器里开关几百个页面，而且量到的是他的窗口
     尺寸、缩放、扩展和滚动条样式，不是干净环境。2026.08.17 就这么误报过一条：
     用户的 Chrome 是经典滚动条，量出「机会管线比别的屏窄 11px」，换干净浏览器
     复现不出来。要判断版式对不对，就得在自己起的那一个里量。 */
  const ws = process.env.CI || OWN_BROWSER ? null : await probeWs(url);
  if (ws) {
    const b = await puppeteer.connect({ browserWSEndpoint: ws, defaultViewport: null });
    return { browser: b, shared: true };
  }
  const b = await puppeteer.launch({
    executablePath: chromePath(),
    headless: "new",
    /* 匿名管道不占本地调试端口。
       CI 上只关沙箱和共享内存，不再加 --single-process：单进程模式下渲染器一崩
       整个浏览器就没了，报出来是「Session closed」，看着像页面自己关了，查不到真因。
       实测就是这么挂的——本地多进程跑同一份产物 143 屏全过。 */
    pipe: true,
    args: ["--font-render-hinting=none", ...(process.env.CI ? ["--no-sandbox", "--disable-dev-shm-usage"] : [])],
  });
  return { browser: b, shared: false };
}

/* --------------------------------------------------------- 页内测量脚本 --- */
/* 在页面里跑，返回这一屏的全部量测结果。故意写成一个纯函数字符串，
   方便 evaluate 传参。 */
function measure(cfg) {
  const expectGutter = cfg.expect;
  const out = {
    gutter: null,
    overflow: [],
    clipped: [],
    notes: [],
    contentW: null,
    headRows: 0,
    tierBreak: [],
    band: null,
    inset: [],
    vpRules: [],
    missing: [],
    mapLabels: [],
    mapVisualFont: null,
    mapFlowGeometry: null,
    modebar: [],
    modebarCollisions: [],
  };
  /* 14) 这一屏必须真的渲染出内容。放在最前面：夹具没生效的话后面量的全是空屏，
     报一串「留白对、没溢出」只会让人以为这一屏没问题。 */
  for (const need of cfg.must ?? []) {
    /* 同一个任务在窄屏和宽屏可以有不同的必要内容。简历工作室的手机内容页
       按产品规则只保留编辑器，A4 由独立的「预览」任务承载；不能再拿桌面的
       双栏 must 去要求手机把纸张机械地堆在表单下面。 */
    if (need.minW && window.innerWidth < need.minW) continue;
    if (need.maxW && window.innerWidth > need.maxW) continue;
    if (need.minContainerW) {
      const host = document.querySelector(".page");
      const hcs = host ? getComputedStyle(host) : null;
      const hostContentW = host && hcs
        ? host.clientWidth - parseFloat(hcs.paddingLeft) - parseFloat(hcs.paddingRight)
        : 0;
      if (hostContentW < need.minContainerW) continue;
    }
    const el = document.querySelector(need.sel);
    const r = el?.getBoundingClientRect();
    if (!el || !r || r.width < 4 || r.height < 4) out.missing.push(need);
  }

  /* 岗位运转图是整体 transform 缩放：getComputedStyle(fontSize) 只能读到缩放前的
     12/13px，修前 375 上实际只有 5–6px却照样会报 13。把矩阵里的 scale 乘进去，
     才是人眼看到的字号；同时用 scrollHeight/clientHeight 查英文三行是否仍被裁。 */
  if (cfg.atlasFlow) {
    const board = document.querySelector(".mv-board");
    const names = [...document.querySelectorAll(".mv-node-name")];
    if (board && names.length) {
      const matrix = new DOMMatrixReadOnly(getComputedStyle(board).transform);
      const scale = matrix.a || 1;
      out.mapVisualFont = Math.min(
        ...names.map((el) => parseFloat(getComputedStyle(el).fontSize) * scale)
      );
      out.mapLabels = names
        .filter((el) => el.scrollHeight > el.clientHeight + 1)
        .map((el) => (el.textContent || "").trim());
    }

    /* Desktop used to let the map child keep a 520px min-height while its
       flex parent shrank underneath it. The legend and mobility lane were then
       laid out against the parent's fictional bottom and visibly crossed the
       map border. Horizontal/overflow scans cannot see that kind of sibling
       collision, so record the actual vertical ownership here. The header
       check also prevents the count badge from becoming a third orphan row
       after a long industry description wraps. */
    if (innerWidth > 700 && innerHeight > 500) {
      const surface = document.querySelector(".axp-flow-surface");
      const outer = surface?.querySelector(":scope > .mv-outer");
      const legend = document.querySelector(".axp-flow-legend");
      const mobility = document.querySelector(".axp-mob-lane");
      const arc = document.querySelector(".axp-flow-head .axp-flow-arc");
      const tag = document.querySelector(".axp-flow-head .axp-flow-tag");
      const count = document.querySelector(".axp-flow-head .axp-flow-count");
      const box = (el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, height: r.height };
      };
      out.mapFlowGeometry = {
        surface: box(surface),
        outer: box(outer),
        legend: box(legend),
        mobility: box(mobility),
        arc: box(arc),
        tag: box(tag),
        count: box(count),
      };
    }
  }
  const sel = (el) => {
    if (!el) return "?";
    const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/).slice(0, 2).join(".") : "";
    return el.tagName.toLowerCase() + (cls ? "." + cls : "");
  };

  /* 0) 这一屏实际拿到多少宽度。容器查询量的就是这个数，所以「掉进哪一档」
     全站只该由它决定；报缺陷时把它一起打出来，省得再去猜。 */
  const pageEl = document.querySelector(".page");
  if (pageEl) {
    const pcs = getComputedStyle(pageEl);
    out.contentW = Math.round(
      pageEl.clientWidth - parseFloat(pcs.paddingLeft) - parseFloat(pcs.paddingRight)
    );
  }

  /* 0.5) 工具条排了几行。同一屏的 .page-head 折成三行就已经不像成品了——
     控件该先自己变窄（搜索框收缩、文字标签退成图标），不是一层层往下掉。
     量法：把工具条里的叶子控件按 y 聚类，容差 6px（同一行的按钮不完全等高）。 */
  const head = document.querySelector(".page-head");
  if (head) {
    const tops = [];
    for (const el of head.querySelectorAll("button, a, input, select, .seg, .pill, .count, [role=button]")) {
      const cs2 = getComputedStyle(el);
      if (cs2.display === "none" || cs2.visibility === "hidden") continue;
      const r = el.getBoundingClientRect();
      if (r.height < 8) continue;
      if (el.closest("[data-radix-popper-content-wrapper]")) continue; // 弹出层不算
      if (!tops.some((t) => Math.abs(t - r.top) < 6)) tops.push(r.top);
    }
    out.headRows = tops.length;
  }

  /* 0.55) 简历四步流程不只要“没有横向滚动”，还必须保持可读的单行标题，
     数量角标不得压住文字，整条流程也不得盖住页名、搜索或助手按钮。 */
  const modebar = document.querySelector(".topbar > .rs-modebar");
  if (modebar) {
    const barRect = modebar.getBoundingClientRect();
    const intersects = (a, b, gap = 0) =>
      a.left < b.right + gap && a.right + gap > b.left && a.top < b.bottom && a.bottom > b.top;
    for (const button of modebar.querySelectorAll("button")) {
      const strong = button.querySelector("strong");
      const badge = button.querySelector("i");
      if (!strong) continue;
      const sr = strong.getBoundingClientRect();
      const br = badge && getComputedStyle(badge).display !== "none" ? badge.getBoundingClientRect() : null;
      const lineHeight = parseFloat(getComputedStyle(strong).lineHeight) || sr.height;
      out.modebar.push({
        text: (strong.textContent || "").trim(),
        lines: Math.max(1, Math.round(sr.height / lineHeight)),
        badgeOverlap: !!br && intersects(sr, br, 3),
      });
    }
    for (const sibling of modebar.parentElement?.children ?? []) {
      /* .grow 是顶栏的弹性占位，本来就从流程条背后经过，不是可见控件。 */
      if (sibling === modebar || sibling.matches?.(".grow") || getComputedStyle(sibling).display === "none") continue;
      const r = sibling.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) continue;
      if (intersects(barRect, r, 2)) {
        out.modebarCollisions.push({
          bar: sel(modebar),
          with: sel(sibling),
          text: (sibling.textContent || sibling.getAttribute("aria-label") || "").trim().slice(0, 20),
        });
      }
    }
  }

  /* 0.6) 不许掉进不该掉的那一档：路由申报的那几个元素，在内容区还够宽时必须还在 */
  for (const k of cfg.keepWide || []) {
    if (out.contentW == null || out.contentW < k.min) continue;
    const el = document.querySelector(k.sel);
    const shown = !!el && getComputedStyle(el).display !== "none" && el.getBoundingClientRect().height > 0;
    if (!shown) out.tierBreak.push(k);
  }

  /* 1) 留白：只认 .page 自己的 padding，且正文第一行必须贴着它 */
  const page = pageEl;
  if (page && expectGutter != null) {
    const cs = getComputedStyle(page);
    const pl = Math.round(parseFloat(cs.paddingLeft));
    const pr = Math.round(parseFloat(cs.paddingRight));
    const box = page.getBoundingClientRect();
    const first = [...page.children].find((c) => c.getBoundingClientRect().height > 0);
    const fr = first ? first.getBoundingClientRect() : null;
    // 正文第一行应当正好落在 .page 的内容框上；差值不为 0 就是里面又套了一层留白
    out.gutter = {
      padL: pl,
      padR: pr,
      expect: expectGutter,
      firstL: fr ? Math.round(fr.left - (box.left + pl)) : null,
      firstR: fr ? Math.round(box.right - pr - fr.right) : null,
      first: sel(first),
    };
  }

  /* 2) 横向溢出：整页 + 每个滚动容器 */
  const de = document.documentElement;
  if (de.scrollWidth > de.clientWidth + 1) {
    out.overflow.push({ el: "document", by: de.scrollWidth - de.clientWidth });
  }
  for (const el of document.querySelectorAll("body *")) {
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden") continue;
    const ox = cs.overflowX;
    /* 带 is-track 的是「故意做成可横滑的一条轨道」，放过。
       窄屏上六个页签排不下时，横滑是全行业通用做法（iOS 的分段控件、GitHub 的仓库
       导航都是这样），原来这条规矩写成「一律不许横向溢出」，没给这种情况留位置。
       放过的前提是显式标记——不标记的照旧报红，免得这条口子变成什么都能溢出。 */
    if (/\bis-track\b/.test(el.className || "")) continue;
    if ((ox === "auto" || ox === "scroll") && el.scrollWidth > el.clientWidth + 2) {
      out.overflow.push({ el: sel(el), by: el.scrollWidth - el.clientWidth });
    }
  }

  /* 2.5) 露在视口外的按钮和链接：横向没滚动条也照样够不着（外层 overflow 藏了） */
  for (const el of document.querySelectorAll("button, a, [role=button]")) {
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || cs.position === "fixed") continue;
    const r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8) continue;
    /* 祖先里有一条能横滑的轨道，就不算够不着——滑一下就到。
       作战室六个页签在 320 宽上排不下，改成了可横滑的一条；那不是缺陷，
       是这个宽度下唯一站得住的做法。真正的缺陷是「藏了又滑不到」。 */
    let inTrack = false;
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
      const acs = getComputedStyle(a);
      if ((acs.overflowX === "auto" || acs.overflowX === "scroll") && a.scrollWidth > a.clientWidth + 2) {
        inTrack = true;
        break;
      }
    }
    if (inTrack) continue;
    const cut = Math.round(r.right - innerWidth);
    if (cut > 4 && r.left < innerWidth) {
      out.overflow.push({ el: sel(el) + "（" + (el.innerText || "").trim().slice(0, 10) + "）", by: cut, kind: "露在视口外" });
    }
  }

  /* 3) 被切掉的内容：overflow 藏起来的盒子里，有带字的东西整体落在可视框外 */
  /* 这些盒子「切掉」是本意，不是排版事故：图（运转图 / react-flow）、头像、火花线、
     空态插画，以及落地页那面岗位名字墙 —— 1443 个岗位名不可能同屏摆完，它是一条
     缓慢横移的带子，一节一节走过去，页面上真正承担事实的是行业表里的数字。
     lp-marquee / mono-ticker 这两个名字随组件删掉了，2026.08.14 一并清掉。 */
  const CLIP_OK = /lp-wall|react-flow|atlas|avatar|spark|gr-empty-art/;
  for (const el of document.querySelectorAll("body *")) {
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden") continue;
    const hiddenY = cs.overflowY === "hidden" || cs.overflowY === "clip";
    const hiddenX = cs.overflowX === "hidden" || cs.overflowX === "clip";
    if (!hiddenY && !hiddenX) continue;
    if (CLIP_OK.test(el.className || "")) continue;
    if (cs.textOverflow === "ellipsis" || cs.webkitLineClamp !== "none") continue;
    // 折叠起来的抽屉/手风琴不算被切：它本来就该收着（高度接近 0，或已对读屏隐藏）
    if (el.clientHeight < 24 || el.closest('[aria-hidden="true"]')) continue;
    const box = el.getBoundingClientRect();
    const overY = hiddenY && el.scrollHeight > el.clientHeight + 8;
    const overX = hiddenX && el.scrollWidth > el.clientWidth + 8;
    if (!overY && !overX) continue;
    // 找出真正被挡住的那段字
    let victim = null;
    for (const d of el.querySelectorAll("*")) {
      const dcs = getComputedStyle(d);
      if (dcs.display === "none" || dcs.visibility === "hidden") continue;
      const t = (d.textContent || "").trim();
      if (t.length < 6 || d.children.length) continue;
      const r = d.getBoundingClientRect();
      if (r.height === 0) continue;
      if ((overY && r.top > box.bottom - 2) || (overX && r.left > box.right - 2)) {
        victim = t.slice(0, 24);
        break;
      }
    }
    if (victim) {
      out.clipped.push({
        el: sel(el),
        by: overY ? el.scrollHeight - el.clientHeight : el.scrollWidth - el.clientWidth,
        axis: overY ? "纵向" : "横向",
        text: victim,
      });
    }
  }

  /* 4) 内容带：这一屏的内容从哪儿开始、总共有多宽。跨屏比的就是这两个数。
     宽度要把壳层的章节栏算进来——作战室默认把右边那栏展开，它的 .page 因此比
     别的屏窄一截，但「内容带」这件事上它和别人是一样宽的：一栏内容 + 一栏章节。
     栏在窄屏上会变成盖上来的抽屉（position: fixed），那时它一像素都不占，不能算。 */
  if (pageEl) {
    const pr = pageEl.getBoundingClientRect();
    const pcs2 = getComputedStyle(pageEl);
    let railW = 0;
    const rail = document.querySelector(".rightrail");
    if (rail) {
      const rcs = getComputedStyle(rail);
      const rr = rail.getBoundingClientRect();
      if (rcs.position !== "fixed" && rcs.display !== "none" && rr.width > 2) railW = Math.round(rr.width);
    }
    out.band = {
      l: Math.round(pr.left + parseFloat(pcs2.paddingLeft)),
      w: Math.round(pr.width - parseFloat(pcs2.paddingLeft) - parseFloat(pcs2.paddingRight)) + railW,
      railW,
      assistantVisible: !!document.querySelector(".aip"),
    };
  }

  /* 5) 屏内不许再套一层横向留白。
     只看「竖着摆」的容器（block、flex column、单列 grid）：这种容器里每个子块本来
     就该铺满父级的内容宽，谁自己缩进去，就是在页面留白里又画了一层留白。
     横着摆的（flex row、多列 grid）跳过——那些是分栏，列不从最左边开始是正常的。
     父级把子块居中的（align-items: center 之类）也跳过：空态、居中的 A4 纸是刻意
     居中，不是私设留白。 */
  {
    const vertical = (el, cs) => {
      const d = cs.display;
      if (d === "block" || d === "flow-root" || d === "list-item") return true;
      if (d === "flex" || d === "inline-flex") return /column/.test(cs.flexDirection);
      if (d === "grid" || d === "inline-grid") {
        return (cs.gridTemplateColumns || "none").split(/\s+/).filter(Boolean).length <= 1;
      }
      return false;
    };
    const centers = (cs) =>
      /center|end|flex-end|right/.test(cs.alignItems) ||
      /center|end|flex-end|right/.test(cs.justifyItems) ||
      /* flex column 时是 align-items 管横向；单列 grid 时是 justify-items。
         再兜一层 place-items（用于居中空态）。 */
      /center|end/.test(cs.placeItems || "");
    const walk = (el, depth) => {
      if (depth > 6) return;
      const cs = getComputedStyle(el);
      if (!vertical(el, cs) || centers(cs)) return;
      const r = el.getBoundingClientRect();
      const boxL = Math.round(r.left + parseFloat(cs.paddingLeft));
      const boxR = Math.round(r.right - parseFloat(cs.paddingRight));
      for (const c of el.children) {
        const ccs = getComputedStyle(c);
        if (ccs.display === "none" || ccs.visibility === "hidden") continue;
        if (ccs.position === "fixed" || ccs.position === "absolute" || ccs.float !== "none") continue;
        /* 行内级的孩子由 text-align 决定落在哪，不参与这条 */
        if (/^inline/.test(ccs.display) || ccs.display === "contents") continue;
        const cr = c.getBoundingClientRect();
        if (cr.height < 4 || cr.width < 4) continue;
        const inL = Math.round(cr.left) - boxL;
        const inR = boxR - Math.round(cr.right);
        /* 两边都缩进来 = 居中的一条窄带，这才是「又套了一层留白」。
           只缩一边的是靠边摆的东西（右对齐的按钮组），不算。
           容差 2px：亚像素和滚动条留白。 */
        if (inL > 2 && inR > 2) {
          out.inset.push({
            parent: sel(el),
            el: sel(c),
            l: inL,
            r: inR,
            maxW: ccs.maxWidth === "none" ? ccs.width : ccs.maxWidth,
          });
          continue;
        }
        walk(c, depth + 1);
      }
    };
    if (pageEl) walk(pageEl, 0);
  }

  /* 6) 屏内的响应式不许按视口判：扫一遍 CSSOM 里所有带宽度条件的 @media，
     看它的选择器有没有命中 .page 里面的元素。命中了就是缺陷——那些东西该按
     .page 自己的宽度排（容器查询），不该跟着整屏走。
     这一条只在每条路由的第一遍跑（cfg.scanCss），规则是静态的，量二十三遍没有意义。 */
  if (cfg.scanCss) {
    const page = pageEl;
    const seen = new Set();
    const visit = (rules) => {
      for (const rule of rules) {
        /* CSSMediaRule = 4；里面还能再套，所以递归 */
        if (rule.media && rule.cssRules) {
          const cond = rule.conditionText || rule.media.mediaText || "";
          /* 带 height 的自动放过：容器查询只有 inline-size，高度表达不了。
             不带 width 的（print、prefers-reduced-motion、pointer、hover）与本条无关。 */
          const isWidth = /\bwidth\b/.test(cond);
          const hasHeight = /\bheight\b/.test(cond);
          if (!isWidth || hasHeight) {
            visit(rule.cssRules);
            continue;
          }
          for (const inner of rule.cssRules) {
            if (inner.cssRules) continue; // 嵌套的 at-rule 交给下面那轮
            const s = inner.selectorText;
            if (!s) continue;
            const key = cond + "||" + s;
            if (seen.has(key)) continue;
            seen.add(key);
            let hit = null;
            try {
              for (const el of document.querySelectorAll(s)) {
                /* 规则打在 .page 元素自己身上：元素查不到自己的容器，只能按视口写 */
                if (el.classList.contains("page")) continue;
                if (page && page.contains(el)) {
                  hit = el;
                  break;
                }
              }
            } catch {
              /* 选择器里有本浏览器不认的东西，跳过 */
            }
            if (hit) out.vpRules.push({ cond, sel: s, el: sel(hit) });
          }
          visit(rule.cssRules);
        } else if (rule.cssRules) {
          visit(rule.cssRules);
        }
      }
    };
    for (const sheet of document.styleSheets) {
      try {
        visit(sheet.cssRules);
      } catch {
        /* 跨源样式表读不了规则；本地开发和产物都是同源，正常不会走到 */
      }
    }
  }
  return out;
}

/* ---------------------------------------------------------------- 分工 --- */
/* --jobs N：这一份只负责把视口表分给 N 个自己，各跑各的，最后并结果。
   锁在这儿拿（整台机器同时只跑一轮版式检查），分出去的那几个带 --no-lock。 */
if (JOBS > 1 && !SHARD) {
  const { spawn } = await import("node:child_process");
  await takeLock();
  const base = argv.filter((a, i) => a !== "--jobs" && argv[i - 1] !== "--jobs");
  const started = Date.now();
  const kids = Array.from({ length: JOBS }, (_, k) => {
    const child = spawn(
      process.execPath,
      [fileURLToPath(import.meta.url), ...base, "--no-lock", "--shard", `${k}/${JOBS}`],
      { stdio: ["ignore", "pipe", "pipe"] }
    );
    let out = "";
    child.stdout.on("data", (c) => (out += c));
    child.stderr.on("data", (c) => (out += c));
    return new Promise((done) => child.on("close", (code) => done({ k, code, out })));
  });
  const done = await Promise.all(kids);
  await dropLock();
  const bad = done.filter((d) => d.code !== 0);
  /* 每一份自己会打「共 N 屏」，加起来才是这一轮真量了多少。数字对不上就是有一份
     没跑完——那种情况一定要看得见，不能只看有没有报错。 */
  const screens = done.reduce((n, d) => n + Number(d.out.match(/共 (\d+) 屏/)?.[1] ?? 0), 0);
  const mins = ((Date.now() - started) / 60000).toFixed(1);
  if (bad.length) {
    for (const d of bad) process.stderr.write(d.out);
    console.error(`\n版式检查未通过：${JOBS} 份里有 ${bad.length} 份报了问题（共 ${screens} 屏，${mins} 分钟）`);
    process.exit(1);
  }
  console.log(`版式检查通过：${ROUTE_SET.length} 条路由 × ${ALL_VPS.length} 个视口 × 开关助手栏，共 ${screens} 屏，零问题（${JOBS} 份并行，${mins} 分钟）。`);
  process.exit(0);
}

/* ------------------------------------------------------------------ 跑 --- */
let server = null;
let intercepted = false;
if (SERVE) {
  if (process.env.CI) {
    intercepted = true;
    BASE = "http://greenroom-layout.test";
  } else {
    server = await serveDir(SERVE);
    BASE = server.url;
  }
}
await takeLock();
const { browser, shared } = await getBrowser();
/* 每一轮开一份隔离上下文，localStorage 和 cookie 都只属于这一轮。
   常驻浏览器是九条会话共用的：别人往 localStorage 塞夹具、或者一次清空，
   都会把这一轮铺好的状态抹掉——一条本来绿的断言变红，而且看不出是谁动的。
   文件锁挡的是「同时驱动同一个浏览器」，隔离上下文挡的是「共用同一份存储」，
   两件事都要。 */
const ctx = (await browser.createBrowserContext?.()) ?? (await browser.createIncognitoBrowserContext?.()) ?? browser;
let page = await ctx.newPage();
if (intercepted) await interceptDir(page, SERVE);
else await installLayoutFixtures(page);
if (SHOTS) await mkdir(SHOTS, { recursive: true });

/* 页面被渲染器崩溃带走时重开一个，并把这件事记下来。
   不静悄悄重开：崩过一次就是个信号，最后要在结果里说出来。 */
const crashes = [];
async function ensurePage(label) {
  if (!page.isClosed()) return;
  crashes.push(label);
  page = await ctx.newPage();
  if (intercepted) await interceptDir(page, SERVE);
else await installLayoutFixtures(page);
}

const fails = [];
let checks = 0;
/* 第 11 条：每个「视口 × 助手栏状态」记下头一屏量到的内容带，后面的屏跟它比。
   跨屏比较必须同视口同状态，否则比的是两回事。 */
const bands = new Map();
/* 第 13 条：CSSOM 扫过的路由，每条只扫一次 */
const cssScanned = new Set();
/* 浏览器是几条会话共用的常驻那一个，localStorage 里上一轮留下什么都有可能，
   所以每一遍都先把本机状态压回已知的样子，再按这一遍要的写。
   这不是多余的谨慎：隔壁会话在同一个浏览器里登过一次账号，示例机会就被清空了
   （登录 = 这是我的工作台，示例道具退场），管线于是画的是空态——量出来是「表格
   不见了」，看着像版式塌了，其实是数据没了。查了半小时才找到，记在这儿。
   记着当前值只是为了省一次导航；真正保证正确的是「不对就重写再进一次」。 */
const BASELINE = `(() => {
  for (const k of Object.keys(localStorage)) if (k.startsWith("gr_")) localStorage.removeItem(k);
  /* 版式验收跑在已登录的隔离浏览器夹具中，不开放匿名工作区。 */
  const uid = "layout-check-user";
  const exp = Math.floor(Date.now() / 1000) + 3600;
  /* 受保护工作区在路由渲染前要求 AAL2；缺少 aal 的旧夹具会被正确地送进 MFA，
     后续所有“页面没渲染”都只是登录夹具假失败。 */
  const payload = btoa(JSON.stringify({ sub: uid, email: "layout-check@example.test", exp, aal: "aal2" }))
    .replace(/\\+/g, "-")
    .replace(/\\//g, "_")
    .replace(/=+$/g, "");
  localStorage.setItem("gr_session", JSON.stringify({
    access_token: \`e30.\${payload}.test\`,
    user_id: uid,
    email: "layout-check@example.test",
    expires_at: exp
  }));
  localStorage.setItem("gr_owner", JSON.stringify({ uid, hydrated: true }));
  /* 先从用户默认的展开侧栏进入；助手打开后是否正确自动收窄，属于壳层本身的
     响应式职责，不能靠上一轮浏览器残留的 compact 状态替它过关。 */
  localStorage.setItem("gr_rail", "1");
})()`;
let stateAi = null;
let stateSeed = null;
let stateWs = null;
let stateLang = null;
let stateAtlasIndustry = null;
/* 量一屏。返回 true 表示「这一遍没量成，值得重来」：常驻浏览器是几条会话共用的，
   而 Vite 第一次给某条路由做依赖预构建时会整页重载，正在跑的 evaluate 于是报
   「执行上下文被销毁」。那不是版式缺陷，重来一遍就好；真缺陷才进 fails。 */
const RETRIABLE = /destroyed|detached|Target closed|Session closed|Execution context/;
async function onePass(r, vp, pass, label) {
 try {
  const mobileAssistant = vp.w <= 860 && r.mobilePath;
  const routePath = mobileAssistant ? r.mobilePath : r.path;
  const growSelector = mobileAssistant ? r.mobileGrow : r.grow;
  const ctaSelector = mobileAssistant ? r.mobileCta : r.cta;
  const wantSeed = r.seed ? JSON.stringify(r.seed) : null;
  /* 登录态会移除示例机会。编辑器用 resume，管线/模拟/实战等真实数据页用
     workspace，二者都写入同一份结构完整的非示例工作区夹具。 */
  const wantWs = r.resume || r.workspace ? resumeFixture() : null;
  /* 岗位适配紧跟在普通编辑态后面，但普通编辑态会启动账号同步并正常改写本地存档；
     `stateWs` 只记得“曾经种过”，不知道页面随后把它改成了什么。岗位列表是这一屏
     的验收前提，所以每一遍岗位适配都重新压入完整夹具，不能复用上一屏的存档。 */
  const forceWorkspaceSeed = r.studioMode === "fit" && !!wantWs;
  const wantLang = r.lang ?? "zh";
  const wantAtlasIndustry = r.atlasIndustry ?? null;
  try {
    await ensurePage(label);
    await page.setViewport({ width: vp.w, height: vp.h, deviceScaleFactor: 1 });
    /* 要种数据（指挥台对话、材料工作室的简历）、要清掉上一条种下的、或者助手栏
       开合状态要换，都得先让页面落地一次才写得进 localStorage，写完再正式进一次。
       状态没变就只进一次——每条都跑两遍会把整轮时间翻倍。 */
    if (
      wantSeed !== stateSeed ||
      forceWorkspaceSeed ||
      wantWs !== stateWs ||
      pass.ai !== stateAi ||
      wantLang !== stateLang ||
      wantAtlasIndustry !== stateAtlasIndustry ||
      stateAi === null
    ) {
      await page.goto(BASE + "/__layout_seed__.html", { waitUntil: "domcontentloaded", timeout: 45000 });
      await page.evaluate(BASELINE);
      if (wantSeed) await page.evaluate((v) => localStorage.setItem("gr_chat", v), wantSeed);
      if (wantWs) {
        await page.evaluate((v) => {
          localStorage.setItem("gr_workspace", v);
          /* 草稿按账号和文档分键。正式文档同时间的旧格式草稿会被丢弃，
             不能再靠 v2 的 resumeText 或旧账号级 key 强行恢复编辑态。
             使用产品当前的 pending 草稿语义；must 仍要求编辑器和 A4 真正渲染。 */
          const ws = JSON.parse(v);
          const doc = ws.resumeSets.find((item) => item.id === ws.activeSetId);
          if (!doc?.text) throw new Error("版式夹具缺少当前简历文档");
          localStorage.setItem(
            `gr_resume_studio_draft_v1:layout-check-user:master:${doc.id}`,
            JSON.stringify({ text: doc.text, at: doc.at, blank: false, pending: true })
          );
          localStorage.setItem("gr_studio_view", "edit");
        }, wantWs);
      }
      await page.evaluate((on) => localStorage.setItem("gr_ai", on ? "1" : "0"), pass.ai);
      await page.evaluate((lang) => localStorage.setItem("gr_lang", lang), wantLang);
      if (wantAtlasIndustry) {
        await page.evaluate((id) => localStorage.setItem("gr_atlas_ind2", id), wantAtlasIndustry);
      }
      stateSeed = wantSeed;
      stateWs = wantWs;
      stateAi = pass.ai;
      stateLang = wantLang;
      stateAtlasIndustry = wantAtlasIndustry;
    }
    /* 空工作室与后面带真实简历的编辑态共用同一轮浏览器。并行低配环境里，上一屏的
       恢复稿定时器可能在 BASELINE 清理之后才落盘，让下一视口误入编辑器。先导航到
       不加载工作区的公开首页，彻底销毁上一页，再清掉工作区与所有恢复稿；这样测到
       的才始终是首次进入页，而不是跨路由残留。 */
    if (r.emptyWorkspace) {
      await page.goto(BASE + "/", { waitUntil: "domcontentloaded", timeout: 45000 });
      await page.evaluate(() => {
        localStorage.removeItem("gr_workspace");
        localStorage.removeItem("gr_studio_view");
        for (const key of Object.keys(localStorage)) {
          if (key.startsWith("gr_resume_studio_draft_v1:")) localStorage.removeItem(key);
        }
      });
      stateWs = null;
    }
    await page.goto(BASE + routePath, { waitUntil: "networkidle2", timeout: 45000 });
    if (r.studioMode === "fit") {
      await page.waitForSelector(".rs-modebar button:nth-child(2)", { visible: true, timeout: 10000 });
      /* 紧凑工作区同时保留桌面与移动两套任务导航，CSS 只显示其中一套。
         `page.click(selector)` 永远取 DOM 里的第一个，窄屏会误点隐藏的桌面按钮；
         必须沿用上一步“可见”的同一边界，点当前真正可操作的那一颗。 */
      const fitOpened = await page.$$eval(".rs-modebar button:nth-child(2)", (buttons) => {
        const button = buttons.find((node) => node instanceof HTMLElement && node.getClientRects().length > 0);
        if (!(button instanceof HTMLElement)) return false;
        button.click();
        return true;
      });
      if (!fitOpened) throw new Error("找不到可见的岗位适配入口");
      try {
        await page.waitForSelector(".rs-target-list button", { visible: true, timeout: 10000 });
      } catch (error) {
        const fitState = await page.evaluate(() => ({
          mode: document.querySelector(".studio-next")?.getAttribute("data-studio-mode") ?? null,
          visibleTasks: [...document.querySelectorAll(".rs-modebar button")]
            .filter((node) => node instanceof HTMLElement && node.getClientRects().length > 0)
            .map((node) => node.textContent?.trim() ?? ""),
          targetLists: document.querySelectorAll(".rs-target-list").length,
          storedOpportunities: (() => {
            try {
              return JSON.parse(localStorage.getItem("gr_workspace") || "null")?.opportunities?.length ?? null;
            } catch {
              return "invalid";
            }
          })(),
          text: (document.body.innerText || "").slice(0, 600),
        }));
        throw new Error(`岗位适配没有渲染：${JSON.stringify(fitState)}；${String(error).split("\n")[0]}`);
      }
    }
    if (r.atlasFlow) {
      await page.waitForFunction(() =>
        [...document.querySelectorAll(".axp-viewtoggle .seg-item")].some((el) => {
          const rect = el.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0;
        }),
      );
      await page.evaluate(() => {
        const visible = [...document.querySelectorAll(".axp-viewtoggle .seg-item")].filter((el) => {
          const rect = el.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0;
        });
        visible[1]?.click();
      });
      /* 所有尺寸都保留同一张可缩放运转图；手机只改变空间轴、相机和控制层级，不再
         降级为索引。低配并行验收里首次加载岗位图数据会更慢，等待真实画布完成。 */
      await page.waitForSelector(".axp-flow-surface", { visible: true, timeout: 20000 });
      /* ResizeObserver 要跑一轮，板面才能拿到最终拟合比例。 */
      await new Promise((res) => setTimeout(res, 180));
    }
    // Direct room links prefill the one settings page. Only its Start click launches a run.
    if (r.path.startsWith("/app/mock/room")) {
      await page.waitForSelector(".mw-config", { visible: true });
      if (r.mockPhase) {
        await page.click(".mw-launch .btn-primary");
        await page.waitForSelector('.mock-room[data-phase="live"] .mir-live', { visible: true, timeout: 10000 });
        await page.waitForFunction(() => document.querySelector('[data-msg="mock-current-question"]')?.textContent?.trim().length > 20);
        if (await page.$(".aip")) throw new Error("面试间不应显示通用助手栏");
        if (pass.ai && vp.w >= AI_WIDE) {
          await page.keyboard.down("Meta");
          await page.keyboard.press("j");
          await page.keyboard.up("Meta");
          if (await page.evaluate(() => localStorage.getItem("gr_ai")) !== "1") throw new Error("面试间不应改写助手偏好");
        }
        if (r.mockPhase === "debrief") {
          await page.evaluate(() => {
            const el = document.querySelector(".mir-conversation textarea");
            const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
            set.call(el, "我先搭了 1,200 条真实会话评测集，再让模型进场，分三档灰度放量。");
            el.dispatchEvent(new Event("input", { bubbles: true }));
          });
          await page.waitForFunction(() => document.querySelector(".mir-conversation textarea")?.value.length > 20);
          await page.click('.mock-room[data-phase="live"] .mir-top-r .btn');
          await page.waitForSelector('.mock-room[data-phase="debrief"] .mir-db-main', { visible: true, timeout: 10000 });
        }
      }
    }

  } catch (e) {
    /* 导航本身撞上整页重载也算「值得重来」，别记成缺陷 */
    if (RETRIABLE.test(String(e))) return true;
    fails.push(`${label}：页面打不开（${String(e).split("\n")[0]}）`);
    return false;
  }
  await new Promise((res) => setTimeout(res, 450));
  /* networkidle 只说明请求安静了，不保证 React 在低配并行环境里已经提交完这一屏。
     must 以前紧接着量，偶发会在工作室首页完成挂载前把整组元素都判成“没渲染”；
     同一产物单路由复测随即全绿。这里最多等 5 秒让本屏声明的必要内容获得真实尺寸，
     超时后仍照旧交给 measure 报缺失，绝不把真正的空屏吞掉。 */
  if (r.must?.length) {
    await page.waitForFunction((needs) => {
      const host = document.querySelector(".page");
      const hcs = host ? getComputedStyle(host) : null;
      const hostContentW = host && hcs
        ? host.clientWidth - parseFloat(hcs.paddingLeft) - parseFloat(hcs.paddingRight)
        : 0;
      return needs.every((need) => {
        if (need.minW && window.innerWidth < need.minW) return true;
        if (need.maxW && window.innerWidth > need.maxW) return true;
        if (need.minContainerW && hostContentW < need.minContainerW) return true;
        const el = document.querySelector(need.sel);
        const rect = el?.getBoundingClientRect();
        return !!rect && rect.width >= 4 && rect.height >= 4;
      });
    }, { timeout: 5000 }, r.must).catch(() => {});
  }
  // 宽屏 28、窄屏 16 —— 与 .page 的两档留白一致
  const expect = r.gutters === false ? null : vp.w <= 860 ? 16 : 28;
  /* CSSOM 那一遍每条路由只跑一次：规则是静态的，量二十三个视口没有意义，
     而它要对全部样式表做 querySelectorAll，跑满一轮会明显拖慢。 */
  const scanCss = !cssScanned.has(r.name);
  const m = await page.evaluate(measure, {
    expect,
    keepWide: r.keepWide ?? [],
    scanCss,
    must: r.must ?? [],
    atlasFlow: !!r.atlasFlow,
  });
  checks++;
  /* 14) 这一屏没渲染出该有的东西。夹具失效（store.ts 的 SCHEMA_VERSION 改了、
     字段改名）时报在这里；不报的话下面十三条量的是一屏空白，全绿。 */
  for (const need of m.missing) {
    fails.push(
      `${label}：${need.what}（${need.sel}）没渲染出来——` +
        `${r.resume ? "简历夹具没生效，检查 check-layout.mjs 的 resumeFixture 与 store.ts 的 SCHEMA_VERSION 是否还对得上" : "这一屏该有的内容不在"}`
    );
  }
  if (r.atlasFlow) {
    if (m.mapLabels.length) {
      fails.push(`${label}：英文岗位名仍被裁掉：${m.mapLabels.slice(0, 4).join("、")}`);
    }
    if (m.mapVisualFont != null && m.mapVisualFont < 8) {
      fails.push(`${label}：岗位名缩放后只剩 ${m.mapVisualFont.toFixed(1)}px，低于 8px 可读下限`);
    }
    const g = m.mapFlowGeometry;
    if (g?.surface && g.outer && g.outer.bottom > g.surface.bottom + 1) {
      fails.push(
        `${label}：岗位图超出自己的版面 ${Math.round(g.outer.bottom - g.surface.bottom)}px，` +
          "会与下方图例或转岗通道重叠"
      );
    }
    if (g?.surface && g.legend && g.legend.top < g.surface.bottom - 1) {
      fails.push(`${label}：岗位图例压进地图版面 ${Math.round(g.surface.bottom - g.legend.top)}px`);
    }
    if (g?.legend && g.mobility && g.mobility.top < g.legend.bottom - 1) {
      fails.push(`${label}：转岗通道压进地图图例 ${Math.round(g.legend.bottom - g.mobility.top)}px`);
    }
    if (g?.arc && g.count && Math.abs(g.arc.top - g.count.top) > 4) {
      fails.push(
        `${label}：环节统计与地图类型不在同一信息行（错开 ${Math.round(Math.abs(g.arc.top - g.count.top))}px）`
      );
    }
    if (g?.arc && g.tag && g.tag.top < g.arc.bottom + 1) {
      fails.push(`${label}：行业说明没有稳定落在地图类型下一行`);
    }
  }
  if (scanCss) {
    cssScanned.add(r.name);
    /* 13) 屏内的响应式不许按视口判 */
    for (const v of m.vpRules) {
      const key = v.sel.replace(/\s*,\s*/g, ",").trim();
      if (VIEWPORT_OK[key]) continue;
      fails.push(
        `${r.name}：@media (${v.cond}) 里的 \`${v.sel}\` 命中了 .page 里面的 ${v.el}——` +
          `屏内的响应式要按 .page 自己的宽度判（@container），不然助手栏一开就掉错档。` +
          `确实非按视口不可的写进 check-layout.mjs 的 VIEWPORT_OK，并写清理由`
      );
    }
  }

  /* 11) 跨屏等宽：同一个视口 + 同一个助手栏状态下，各屏内容带必须一样宽、
     从同一个左边缘开始。没有 .page 的几页（落地页、订阅页、指挥台、助手对话）
     各是自己的版式，不参与。
     例外表故意没有：2026.08.13 逐屏量过 1440 / 1180 / 900 三档，九屏的左边缘和
     宽度完全相同，包括岗位地图那张画布——它宽了是靠 .mv-scroll 自己横滑，不是靠
     把内容带撑宽。以后真需要例外，在路由上加一个字段并在这里写清「为什么这一屏
     非得不等宽」，不许改容差糊过去：容差一放宽，这条断言就再也拦不住第二次「又不等宽」。 */
  if (m.band && r.gutters !== false) {
    const key = `${vp.w}x${vp.h}${m.band.assistantVisible ? "-ai" : ""}`;
    const prev = bands.get(key);
    if (!prev) bands.set(key, { ...m.band, name: r.name, vp, ai: pass.ai });
    else {
      if (prev.l !== m.band.l) {
        fails.push(
          `${label}：内容左边缘 ${m.band.l}，「${prev.name}」是 ${prev.l}——同一个视口下每一屏必须对齐`
        );
      }
      if (prev.w !== m.band.w) {
        const mine = m.band.railW ? `${m.band.w - m.band.railW}＋章节栏 ${m.band.railW}` : `${m.band.w}`;
        const his = prev.railW ? `${prev.w - prev.railW}＋章节栏 ${prev.railW}` : `${prev.w}`;
        fails.push(
          `${label}：内容带宽 ${m.band.w}（${mine}），「${prev.name}」是 ${prev.w}（${his}）——同一个视口下每一屏必须等宽`
        );
      }
    }
  }

  /* 12) 屏内不许再套一层横向留白 */
  for (const i of m.inset) {
    fails.push(
      `${label}：${i.parent} 里的 ${i.el} 左右各缩进 ${i.l}/${i.r}px（宽度 ${i.maxW}）——` +
        `页面留白只由 .page 定义，屏内不许再套一层`
    );
  }

  /* 8) 助手栏开着时内容区不许被压到 CONTENT_MIN 以下。这是壳的承诺：
     拖侧栏时代码里夹着这条线，自动布局也必须守住同一条线。 */
  /* 只有助手栏与页面并排时才判这条。AI_WIDE 以下由助手接管主工作区，原页面不可见；
     在那里用不可见页面的宽度报错没有意义。 */
  if (pass.ai && vp.w >= AI_WIDE && m.contentW != null && m.contentW + 56 < CONTENT_MIN) {
    fails.push(`${label}：内容区只剩 ${m.contentW}px（含留白 ${m.contentW + 56}），低于下限 ${CONTENT_MIN}`);
  }
  /* 9) 掉进了不该掉的那一档 */
  for (const k of m.tierBreak) {
    fails.push(`${label}：内容区还有 ${m.contentW}px，${k.what}（${k.sel}）已经换成窄屏画法，应到 ${k.min} 以下再换`);
  }
  /* 10) 工具条折到三行。内容区窄到手机档（560 以下）时随它折，那是没办法的事 */
  if (m.headRows >= 3 && m.contentW != null && m.contentW >= 560) {
    fails.push(`${label}：工具条折成 ${m.headRows} 行（内容区 ${m.contentW}px），控件该先自己变窄`);
  }
  for (const item of m.modebar || []) {
    if (item.lines > 1) fails.push(`${label}：四步标题“${item.text}”折成 ${item.lines} 行`);
    if (item.badgeOverlap) fails.push(`${label}：四步标题“${item.text}”与数量角标重叠`);
  }
  for (const c of m.modebarCollisions || []) {
    fails.push(`${label}：四步流程与顶栏控件 ${c.with}${c.text ? `（${c.text}）` : ""} 重叠`);
  }

  if (m.gutter) {
    const g = m.gutter;
    if (g.padL !== g.expect || g.padR !== g.expect) {
      fails.push(`${label}：页面留白 ${g.padL}/${g.padR}，应为 ${g.expect}`);
    } else if (g.firstL !== 0 || g.firstR !== 0) {
      fails.push(`${label}：正文第一行没贴着留白（${g.first} 又自设了 ${g.firstL}/${g.firstR}）`);
    }
  }
  for (const o of m.overflow) fails.push(`${label}：${o.el} ${o.kind ?? "横向溢出"} ${o.by}px`);
  for (const c of m.clipped) fails.push(`${label}：${c.el} ${c.axis}切掉 ${c.by}px，看不到「${c.text}」`);

  /* 5) 滚轮真的能滚。前面几条只量静态几何，量不出「事件被中间某层吞掉」。
     必须用真实输入（page.mouse.wheel 走 CDP），合成的 WheelEvent 不受信任、
     浏览器不会真的滚。 */
  const pre = await page.evaluate(() => {
    /* 要挑「光标底下那个该滚的容器」，不是「文档里第一个能滚的元素」。
       按 DOM 顺序挑会挑到侧栏的对话列表——它能滚，但滚轮明明打在屏幕中央的
       正文上，当然滚不动它，于是报一条不存在的缺陷。这里从中心点往上找。 */
    const el = document.elementFromPoint(Math.round(innerWidth / 2), Math.round(innerHeight / 2));
    let sc = null;
    for (let a = el; a; a = a.parentElement) {
      const c = getComputedStyle(a);
      if ((c.overflowY === "auto" || c.overflowY === "scroll") && a.scrollHeight - a.clientHeight > 8) {
        sc = a;
        break;
      }
    }
    /* 中心点这一路没有滚动容器，就看整页能不能滚。
       整页的滚动主体不一定是 documentElement——落地页把 body 设成了滚动容器，
       盯着 documentElement 的 scrollTop 永远是 0，于是报「滚不动」。两个都试。 */
    if (!sc) {
      for (const cand of [document.scrollingElement, document.documentElement, document.body]) {
        if (cand && cand.scrollHeight - cand.clientHeight > 8) { sc = cand; break; }
      }
    }
    if (!sc) return null;
    sc.scrollTop = 0;
    sc.dataset.grScrollProbe = "1";
    return { can: sc.scrollHeight - sc.clientHeight, at: el ? el.className?.toString?.().slice(0, 30) || el.tagName : "?" };
  });
  if (pre) {
    await page.mouse.move(Math.round(vp.w / 2), Math.round(vp.h / 2));
    for (let i = 0; i < 4; i++) await page.mouse.wheel({ deltaY: 200 });
    await new Promise((res) => setTimeout(res, 160));
    const moved = await page.evaluate(() => {
      const sc = document.querySelector("[data-gr-scroll-probe]");
      if (!sc) return -1;
      /* 整页滚动要读 window.scrollY：滚动主体是 html 还是 body 各浏览器不一样，
         盯死一个元素的 scrollTop 会读到 0，报出「滚不动」这种假缺陷。 */
      const isPage = sc === document.documentElement || sc === document.body;
      const v = Math.round(isPage ? window.scrollY : sc.scrollTop);
      delete sc.dataset.grScrollProbe;
      return v;
    });
    if (moved === 0) {
      fails.push(`${label}：正文中间滚不动（外层有 ${pre.can}px 可滚，滚轮落在 ${pre.at} 上被吞掉）`);
    }
  }

  /* 6) 输入框随字数长高，且没有字被闷在框里看不见也滚不到。
     这条必须真敲键盘：静态几何量不出「框是死的」——一个不长高的输入框，
     打到第二行就把前面的字顶到可视区外面，量高度、量溢出都看不出异常。 */
  if (growSelector) {
    const before = await page.evaluate((s) => {
      const el = document.querySelector(s);
      return el ? Math.round(el.getBoundingClientRect().height) : null;
    }, growSelector);
    if (before === null) {
      fails.push(`${label}：找不到输入框 ${growSelector}`);
    } else {
      try {
        /* 内容用短 ASCII 行，避免流水线缺中文字体时换行数不稳定。
           对话框是受控 textarea，逐键批量输入会在 React 每次重绘之间丢掉后续按键；
           它继续沿用原生 value setter + input（React 认这条路）。助手与面试间都通过
           同一个受控输入框验证高度与末行可见性。 */
        const probeText = Array.from({ length: 6 }, (_, i) => `line ${i + 1}`).join("\n");
        {
          await page.evaluate((sel, value) => {
            const el = document.querySelector(sel);
            el.focus();
            const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
            set.call(el, value);
            el.dispatchEvent(new Event("input", { bubbles: true }));
            el.setSelectionRange(el.value.length, el.value.length);
            /* setter 不会像真实键盘那样自动追随光标。这里只把滚动位置放到用户可达到的
               最末端；下面仍会检查内容有没有滚动能力，以及末行能否落进可视区。 */
            el.scrollTop = el.scrollHeight;
          }, growSelector, probeText);
        }
        await new Promise((res) => setTimeout(res, 260));
        const g = await page.evaluate((s) => {
          const el = document.querySelector(s);
          const cs = getComputedStyle(el);
          const cap = parseFloat(cs.maxHeight);
          return {
            h: Math.round(el.getBoundingClientRect().height),
            content: el.scrollHeight,
            visible: el.clientHeight,
            cap: Number.isFinite(cap) ? Math.round(cap) : Infinity,
            canScroll: cs.overflowY === "auto" || cs.overflowY === "scroll",
            /* textarea 的内容盒、滚动盒与光标绘制会有 2–3px 的取整差；留 4px 只消化
               这层几何误差，不足以放过一整行被压住。 */
            caretShown: el.scrollTop + el.clientHeight >= el.scrollHeight - 4,
          };
        }, growSelector);
        if (g.h <= before) fails.push(`${label}：输入框不随内容长高（六行内容还是 ${g.h}px，之前 ${before}px）`);
        if (g.h > g.cap + 1) fails.push(`${label}：输入框长过了上限 ${g.cap}px，现在 ${g.h}px`);
        if (g.content > g.visible + 1 && !g.canScroll) {
          fails.push(`${label}：输入框里有 ${g.content - g.visible}px 的字看不到，也滚不动`);
        }
        if (!g.caretShown) fails.push(`${label}：光标那一行被压在输入框可视区外面`);
        await page.evaluate((s) => {
          const el = document.querySelector(s);
          const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
          set.call(el, "");
          el.dispatchEvent(new Event("input", { bubbles: true }));
        }, growSelector);
        await new Promise((res) => setTimeout(res, 160));
      } catch {
        fails.push(`${label}：输入框点不进去或敲不了字（${growSelector}）`);
      }
    }
  }

  /* 7) 表格每行等高。列里塞一整句话时最容易破：文字换两三行，行高就各不相同，
     一眼就看出这表没做完。等高是 Linear / Notion 那类表格的硬规矩。
     量的是数据行：展开的详情行（detail）和阶段分组色带（dgroup）是刻意矮/高的
     结构件，不参与等高——Linear 的分组列表色带本来就比数据行矮。 */
  const rows = await page.evaluate(() => {
    const out = [];
    for (const tb of document.querySelectorAll("table tbody")) {
      const hs = [...tb.querySelectorAll(":scope > tr")]
        .filter((tr) => !tr.className.includes("detail") && !tr.className.includes("dgroup") && tr.offsetHeight > 0)
        .map((tr) => Math.round(tr.getBoundingClientRect().height));
      if (hs.length >= 3) out.push({ n: hs.length, min: Math.min(...hs), max: Math.max(...hs) });
    }
    return out;
  });
  for (const t of rows) {
    if (t.max - t.min > 2) fails.push(`${label}：表格 ${t.n} 行高度不齐，${t.min}–${t.max}px`);
  }

  if (ctaSelector) {
    /* 主行动可能按屏幕形态换位置（吸底条 / 右栏卡），选择器允许列多个候选：
       任意一个可见、够大、在视口内，就算可达。 */
    const ok = await page.evaluate((s) => {
      const els = [...document.querySelectorAll(s)];
      if (!els.length) return "缺";
      let verdict = "被压没了";
      for (const el of els) {
        el.scrollIntoView({ block: "center" });
        const r2 = el.getBoundingClientRect();
        if (r2.width < 8 || r2.height < 8) continue;
        if (r2.bottom < 0 || r2.top > innerHeight || r2.right < 0 || r2.left > innerWidth) {
          verdict = "在视口外";
          continue;
        }
        return "ok";
      }
      return verdict;
    }, ctaSelector);
    if (ok !== "ok") fails.push(`${label}：主行动 ${ctaSelector} ${ok}`);
  }

  if (SHOTS) {
    const nm = `${vp.w}x${vp.h}-${r.name}${pass.ai ? "-开栏" : ""}`.replace(/[^\w一-龥-]+/g, "");
    await page.screenshot({ path: join(SHOTS, nm + ".png") });
  }
 } catch (e) {
    if (RETRIABLE.test(String(e))) return true;
    fails.push(`${label}：量的过程中出错（${String(e).split("\n")[0]}）`);
  }
  return false;
}

for (const vp of VPS) {
  await ensurePage(`${vp.w}×${vp.h} 开屏`);
  await page.setViewport({ width: vp.w, height: vp.h, deviceScaleFactor: 1 });
  for (const r of ROUTE_SET) {
    for (const pass of passesFor(r, vp)) {
      const label = `${r.name}${pass.tag ? "・" + pass.tag : ""} @ ${vp.w}×${vp.h}(${vp.tag})`;
      for (let attempt = 0; ; attempt++) {
        if (!(await onePass(r, vp, pass, label))) break;
        if (attempt >= 2) {
          fails.push(`${label}：连着三遍页面都被换掉了，这一屏没量成`);
          break;
        }
        stateAi = null; // 状态重新压一遍，别拿半截状态接着量
        stateWs = null; // 夹具也重写一遍：上一遍可能是在写工作区的半路上崩的
        stateLang = null;
        await ensurePage(label);
        await new Promise((res) => setTimeout(res, 900));
      }
    }
  }
}
/* 常驻那一个浏览器是几条会话共用的，只能关掉自己开的页、断开连接；
   真去 close() 会把别人的浏览器一起带走。 */
await page.close().catch(() => {});
/* 隔离上下文连着它里面的存储一起收掉，不给下一轮留残留 */
if (ctx !== browser) await ctx.close().catch(() => {});
if (shared) browser.disconnect();
else await browser.close();
server?.close();
await dropLock();

if (crashes.length) {
  console.error(`浏览器崩了 ${crashes.length} 次，已重开继续：${crashes.slice(0, 4).join("、")}`);
}
const uniq = [...new Set(fails)];
if (uniq.length) {
  console.error(`版式检查未通过：${ROUTE_SET.length} 条路由 × ${VPS.length} 个视口 × 开关助手栏，共 ${checks} 屏，${uniq.length} 处问题\n`);
  for (const f of uniq) console.error("  · " + f);
  console.error("\n改完再跑一遍。留白只能由 .page 定义，别在页面内部再加一层。");
  process.exit(1);
}
console.log(
  `版式检查通过：${ROUTE_SET.length} 条路由 × ${VPS.length} 个视口 × 开关助手栏，共 ${checks} 屏，零问题。`
);
/* Puppeteer 在少数本机 Chrome 版本里会在 browser.close() 后留下一个空闲管道句柄，
   结果已经输出却不退出。资源与文件锁都已在上方释放，此处显式结束，避免 CI 空等。 */
process.exit(0);
