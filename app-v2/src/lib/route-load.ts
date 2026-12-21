import { splitScreen as split, type Screen } from "./split-screen";
export type { Screen } from "./split-screen";
import { flushSync } from "react-dom";

/* ============================================================================
   按屏切包：加载、预热、切页那一下的动效
   ----------------------------------------------------------------------------
   分包省下了首屏体积，代价却全落在切页那一瞬：包还没下来，React 先把等待占位提交
   上去。而占位原来挂在整棵路由树最外层，于是从管线切到岗位地图时，左栏、顶栏、内容
   一起被换成一块满屏空白——就是那一下白闪。

   三处一起改才真的不闪：

   1. 只要包已经在内存里，渲染就必须是同步的。React.lazy 做不到这件事：它在第一次
      渲染时才去问模块，哪怕模块早就下好了，也要先抛一次等待、先提交一次占位。所以
      这里自己写了一层——包到手就把组件记在模块作用域里，之后直接同步返回，不抛等待，
      占位没有机会出现。
   2. 不做全局空闲预热——那会把没点开的页面重新算回首屏。鼠标搭上导航、键盘焦点
      移入或移动端按下入口时，只预热用户已经表现出意图的那一屏。用户点到时包通常已
      在内存里，走上面那条同步路径。
   3. 真的没赶上（点得比预热快）时，等待占位只换内容区，壳不动——见 AppShell 里
      包住 Outlet 的那层。

   顺带修一件：`navigate(url, { viewTransition: true })` 只有数据路由认，我们用的
   BrowserRouter 会把它静默丢掉，所以之前那个「公司标记移过去」的接续动效一次都没跑
   起来。视图过渡改成自己发起（见 withViewTransition），发起前先确认那一屏的包已在
   内存里——对着一块还没渲染出来的空白做过渡，比不做更难看。
   ============================================================================ */

let publicStyle: Promise<unknown> | null = null;

/** 落地页与订阅页共用纸张版式；缓存这次加载，切页不会重复请求。
    这里原来还跟着三个字体包（EB Garamond、思源宋体整包、Libre Baskerville）。它们的
    @font-face 声明因此躲在按路由加载的样式块里，字体请求要等主程序那一串包跑完才发得
    出去 —— 线上实测第 2.5 秒才开始要，第 4.5 秒才收完，中间屏幕上是系统宋体。现在官网
    用一份专用子集，声明随主样式包进 index.html 的头，文件由开机脚本预取。 */
function loadPublicStyle() {
  publicStyle ??= Promise.all([import("../styles/landing.css")]).catch((error) => {
    /* 与 split 的失败重试保持一致：网络中断后再进一次，能重新请求样式。 */
    publicStyle = null;
    throw error;
  });
  return publicStyle;
}

const loadLanding = () =>
  Promise.all([import("../screens/Landing"), import("../styles/reel.css"), loadPublicStyle()]).then(
    ([screen]) => screen
  );
const loadPricing = () => Promise.all([import("../screens/Pricing"), loadPublicStyle()]).then(([screen]) => screen);
/* 开通页跟订阅页同一套纸底衬线（外层同样挂 .lp），所以也要那份公开页样式。 */
const loadActivate = () => Promise.all([import("../screens/Activate"), loadPublicStyle()]).then(([screen]) => screen);
/* 经营后台只供管理员使用，不应进入普通用户首包；它的表格样式也随页面按需加载。 */
const loadAdminCommercialization = () => Promise.all([
  import("../screens/AdminCommercialization"),
  import("../styles/admin-commercialization.css"),
]).then(([screen]) => screen);
const loadStudio = () =>
  Promise.all([
    import("../screens/ResumeStudio"),
    import("../styles/sheet.css"),
  ]).then(([screen]) => screen);

/* 指挥台和应用壳留在入口包；其余应用内页面都按路由加载。管线、经历库、模拟配置和
   实战配置原先也在入口包里，带进了表格、行业数据和会话配置等首屏用不到的代码。
   它们现在跟已有的岗位地图、材料工作室走同一条加载路径。 */
export const SCREEN = {
  landing: split(loadLanding, (m) => m.Landing),
  login: split(() => import("../screens/Login"), (m) => m.Login),
  pricing: split(loadPricing, (m) => m.Pricing),
  activate: split(loadActivate, (m) => m.Activate),
  adminCommercialization: split(loadAdminCommercialization, (m) => m.AdminCommercialization),
  pipeline: split(() => import("../screens/Pipeline"), (m) => m.Pipeline),
  stories: split(() => import("../screens/StoryMemory"), (m) => m.StoryMemory),
  mockSetup: split(() => import("../screens/MockSetup"), (m) => m.MockSetup),
  liveSetup: split(() => import("../screens/LiveSetup"), (m) => m.LiveSetup),
  /* 作战室牵着岗位地图的连接，进而牵着整份岗位目录——留在主包等于让每个人的首屏
     都下一遍目录。 */
  opportunity: split(() => import("../screens/OpportunityRoom"), (m) => m.OpportunityRoom),
  atlas: split(() => import("../screens/Atlas"), (m) => m.Atlas),
  mock: split(() => import("../screens/MockRoom"), (m) => m.MockRoom),
  studio: split(loadStudio, (m) => m.ResumeStudio),
  discover: split(() => import("../screens/Discover"), (m) => m.Discover),
  secondDevice: split(() => import("../live/SecondDevice"), (m) => m.SecondDevice),
};

/* 地址前缀到屏的对照，按 startsWith 挨条试、命中即停，所以**长的排在前面**。
   /app/mock/room 必须排在 /app/mock 前面；否则模拟间会先命中配置屏。 */
const BY_PATH: Array<[string, Screen]> = [
  ["/app/opportunity", SCREEN.opportunity],
  ["/app/mock/room", SCREEN.mock],
  ["/app/pipeline", SCREEN.pipeline],
  ["/app/atlas", SCREEN.atlas],
  ["/app/studio", SCREEN.studio],
  ["/app/stories", SCREEN.stories],
  ["/app/discover", SCREEN.discover],
  ["/app/mock", SCREEN.mockSetup],
  ["/app/live", SCREEN.liveSetup],
  ["/second-device", SCREEN.secondDevice],
  ["/login", SCREEN.login],
  ["/signup", SCREEN.login],
  ["/pricing", SCREEN.pricing],
  ["/activate", SCREEN.activate],
  ["/pay", SCREEN.pricing],
  ["/admin", SCREEN.adminCommercialization],
];

/** 鼠标移到某个入口上、或它拿到焦点时，先把那一屏的包下好。 */
export function warmRoute(path: string) {
  if (path === "/") {
    void SCREEN.landing.preload().catch(() => {});
    return;
  }
  for (const [prefix, screen] of BY_PATH) {
    if (path.startsWith(prefix)) {
      void screen.preload().catch(() => {});
      return;
    }
  }
}

type NetInfo = { saveData?: boolean; effectiveType?: string };

/* 不在首屏空闲时自动下载路由包。之前这里会把发现、模拟间和材料工作室共 138,849 B
   的脚本发给每位进入指挥台的人，首屏总量因此没有真正下降。导航项的 pointerenter、
   focus 和移动端 pointerdown 仍会调用 warmRoute；若请求来不及完成，AppShell 的
   Suspense 只保留内容区高度，左栏和顶栏不会消失。 */
const IDLE_WARM: Screen[] = [];

/** 首屏画完后的空闲预热入口。名单为空时直接返回，不安排无意义的计时器。 */
export function warmAllRoutes() {
  if (!IDLE_WARM.length) return;
  const net = (navigator as Navigator & { connection?: NetInfo }).connection;
  if (net?.saveData) return;
  if (typeof net?.effectiveType === "string" && net.effectiveType.includes("2g")) return;

  const run = () => {
    for (const screen of IDLE_WARM) void screen.preload().catch(() => {});
  };
  const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number })
    .requestIdleCallback;
  if (typeof idle === "function") idle(run, { timeout: 3000 });
  else window.setTimeout(run, 1200);
}

/** 把一次跳转放进视图过渡里；浏览器不支持、或用户关了动效，就是普通跳转。 */
export function withViewTransition(run: () => void) {
  const start = (document as Document & { startViewTransition?: (cb: () => void) => unknown })
    .startViewTransition;
  if (typeof start !== "function" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    run();
    return;
  }
  /* 回调里必须同步改完 DOM，浏览器才截得到「之后」那一帧。 */
  start.call(document, () => {
    flushSync(run);
  });
}

/**
 * 点进另一屏，并让两屏之间同名的元素接着移过去。
 * 先把目标屏的包确认在内存里，再发起过渡——否则过渡截到的是等待占位。
 */
export function openWithTransition(screen: Screen, go: () => void) {
  void screen
    .preload()
    .then(() => withViewTransition(go))
    .catch(() => go());
}
