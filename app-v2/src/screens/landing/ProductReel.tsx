import { useEffect, useRef, useState } from "react";
import { useLang } from "../../i18n";

/* ============================================================================
   产品展示台 —— 一块底图上叠着两个真窗口
   ----------------------------------------------------------------------------
   形态照 cursor.com/home 实测的做法：首屏一整块展示台，压暗的底图上浮着带
   macOS 窗饰的产品窗口，主窗口大、旁边一个小窗口压在角上，叠出纵深。

   窗口里不是截图也不是手搓的示意图，是这个应用自己的界面（同源 iframe）：
   主窗口是工作台，小窗口是产品真有的第二块屏（/second-device，面试时当提词器）。
   保真度由构造保证 —— 它就是产品。

   窗口是真能用的：里头照常点、照常悬停。滚轮由脚本转交外层页面，所以鼠标停在
   窗口上时整页照常滚。首屏默认自动走几屏；人一按下就永久停掉巡览，不再抢他的手。

   缩放的算法要点：每个窗口自己量自己那块取景框的宽度，算出 `--k` 写在取景框上。
   之前把窗口宽度写成 `1180px * var(--k)`，而 --k 又来自窗口宽度 —— 循环依赖，
   整块直接塌成一小条。取景框宽度恒为 100%，只有高度跟着 --k 走，就不会绕回去。
   ============================================================================ */

export const SCENES = ["command", "pipeline", "discover", "studio", "atlas", "live"] as const;
export type Scene = (typeof SCENES)[number];

const ROUTE: Record<Scene, string> = {
  command: "/app",
  pipeline: "/app/pipeline",
  discover: "/app/discover",
  studio: "/app/studio",
  atlas: "/app/atlas",
  live: "/app/live",
};
export const TAB_LABEL: Record<Scene, string> = {
  command: "nav_command",
  pipeline: "nav_pipeline",
  discover: "nav_discover",
  studio: "nav_studio",
  atlas: "nav_atlas",
  live: "nav_live",
};

/** 产品的桌面尺寸 */
const W = 1360;
const H = 860;
/** 第二块屏的尺寸 */
const SW = 430;
const SH = 620;

/** 滚到跟前才挂载：不为首屏多下一份应用 */
function useNear(ref: React.RefObject<HTMLElement>) {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && setNear(true)), {
      rootMargin: "500px 0px",
    });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
  return near;
}

/**
 * 展示页切换必须保留 embed，否则普通产品链接会把示例送进登录页。
 * 显式重载同源展示地址，让认证、存储与同步在新页面仍从同一个隔离标记启动。
 */
export function navInside(el: HTMLIFrameElement | null, to: string): void {
  if (!el) return;
  const target = new URL(to, window.location.href);
  if (target.origin !== window.location.origin) throw new Error("Product demo navigation must stay on the same origin.");
  target.searchParams.set("embed", "1");
  el.contentWindow?.location.replace(target.href);
}

/**
 * 让页面照常滚，同时窗口里照常能点。
 * 嵌进来的应用自己有一堆可滚的列表：鼠标停在窗口上滚，滚动会被里面吃掉，
 * 外面这一页就像卡住了。同源能拿到里头的 document，所以把滚轮拦下来、
 * 按原样转交给外层窗口 —— 点击、悬停、键盘都不受影响。
 *
 * 顺带在第一次真交互（按下指针）时把自动巡览停掉：人已经自己在看了，
 * 这时候还按秒表把他切走是最烦人的。
 */
function letPageScroll(el: HTMLIFrameElement | null, onTouch: () => void): () => void {
  if (!el) return () => {};
  let doc: Document | null = null;
  const onWheel = (event: WheelEvent) => {
    event.preventDefault();
    window.scrollBy({ top: event.deltaY, left: 0, behavior: "auto" });
  };
  const onDown = () => onTouch();
  const attach = () => {
    doc = el.contentDocument ?? null;
    if (!doc) return;
    doc.addEventListener("wheel", onWheel, { passive: false });
    doc.addEventListener("pointerdown", onDown);
  };
  attach();
  el.addEventListener("load", attach);
  return () => {
    el.removeEventListener("load", attach);
    doc?.removeEventListener("wheel", onWheel);
    doc?.removeEventListener("pointerdown", onDown);
  };
}

/**
 * 拖窗口：按住窗饰那条横杠拖。
 * 画成一扇独立的窗，就该能像窗一样挪 —— 不然那条窗饰只是画上去的装饰。
 * 位移写在 CSS 变量上（--dx/--dy），不动布局，所以拖它不会牵动整页版式。
 * 指针事件用 setPointerCapture，鼠标拖到 iframe 上面也不会丢。
 */
function useDragBar(node: React.RefObject<HTMLElement | null>) {
  return (event: React.PointerEvent<HTMLElement>) => {
    const el = node.current;
    if (!el || event.button !== 0) return;
    const bar = event.currentTarget;
    const style = getComputedStyle(el);
    const x0 = parseFloat(style.getPropertyValue("--dx")) || 0;
    const y0 = parseFloat(style.getPropertyValue("--dy")) || 0;
    const px = event.clientX;
    const py = event.clientY;
    bar.setPointerCapture(event.pointerId);
    el.dataset.dragging = "1";
    const onMove = (move: PointerEvent) => {
      el.style.setProperty("--dx", `${x0 + move.clientX - px}px`);
      el.style.setProperty("--dy", `${y0 + move.clientY - py}px`);
    };
    const done = () => {
      bar.removeEventListener("pointermove", onMove);
      bar.removeEventListener("pointerup", done);
      bar.removeEventListener("pointercancel", done);
      delete el.dataset.dragging;
    };
    bar.addEventListener("pointermove", onMove);
    bar.addEventListener("pointerup", done);
    bar.addEventListener("pointercancel", done);
  };
}

/** 一扇窗：窗饰 + 取景框 + 里头真跑着的产品 */
function Win({
  title,
  route,
  w,
  h,
  frameRef,
  drag,
  fill,
}: {
  title: string;
  route: string;
  w: number;
  h: number;
  frameRef?: React.RefObject<HTMLIFrameElement>;
  /** 这扇窗能不能拖。只给压在角上那扇小窗开。 */
  drag?: boolean;
  /** 定高裁切：窗高由外面定，应用按窗宽缩放后超出部分裁掉（首屏主窗口） */
  fill?: boolean;
}) {
  const { t } = useLang();
  const view = useRef<HTMLDivElement>(null!);
  const shell = useRef<HTMLDivElement>(null);
  const near = useNear(view);
  const onDragStart = useDragBar(shell);

  /* `scale()` 只吃无单位数，所以量一次取景框宽度自己算 */
  useEffect(() => {
    const el = view.current;
    if (!el) return;
    let width = el.clientWidth;
    let frame = 0;
    el.style.setProperty("--k", String(width / w));
    const ro = new ResizeObserver(() => {
      const next = el.clientWidth;
      if (next === width) return;
      width = next;
      // --k also changes this observed frame's height. Apply it after delivery so
      // resizing the demo cannot re-enter ResizeObserver in the same frame.
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => el.style.setProperty("--k", String(width / w)));
    });
    ro.observe(el);
    return () => { ro.disconnect(); cancelAnimationFrame(frame); };
  }, [w]);

  return (
    <div className={`lp-win${drag ? " can-drag" : ""}${fill ? " is-fill" : ""}`} ref={shell}>
      <div className="lp-win-bar" onPointerDown={drag ? onDragStart : undefined}>
        <span className="lp-win-dots" aria-hidden>
          <i />
          <i />
          <i />
        </span>
        <span className="lp-win-title">{title}</span>
      </div>
      <div className="lp-win-view" ref={view} style={{ ["--h" as string]: `${h}px`, ["--w" as string]: `${w}px` }}>
        {near ? (
          <iframe
            ref={frameRef}
            className="lp-win-app"
            src={`${route}${route.includes("?") ? "&" : "?"}embed=1`}
            title={t("rl_frame_title")}
          />
        ) : (
          <div className="lp-win-hold" aria-hidden />
        )}
      </div>
    </div>
  );
}

/** 首屏展示台自己会走的那几幕。停留时间给够，让人看清一屏再换。 */
const TOUR: { scene: Scene; hold: number }[] = [
  { scene: "command", hold: 6200 },
  { scene: "pipeline", hold: 5600 },
  { scene: "studio", hold: 5600 },
  { scene: "atlas", hold: 5200 },
];

/** 首屏那块展示台 */
export function ProductStage() {
  const { t } = useLang();
  const frame = useRef<HTMLIFrameElement>(null!);
  const side = useRef<HTMLIFrameElement>(null!);
  const [step, setStep] = useState(0);
  /* 人一动手就停巡览：他已经在自己看了，这时候按秒表把他切走最烦人 */
  const [held, setHeld] = useState(false);

  /* 首屏不能是一张定格。这里让主窗口按节奏走过工作台的几屏 —— 换屏用的是应用
     自己的路由，所以看到的每一帧都是真界面，不是另做的一段动画。
     参照站首屏也是这样：窗口里的内容一直在动，页面才不像贴了张图。 */
  useEffect(() => {
    if (held) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = window.setTimeout(() => setStep((s) => (s + 1) % TOUR.length), TOUR[step].hold);
    return () => window.clearTimeout(id);
  }, [step, held]);

  useEffect(() => {
    if (step === 0) return; // 首屏就是 /app，不用再导航
    return navInside(frame.current, ROUTE[TOUR[step].scene]);
  }, [step]);

  /* 两扇窗都能点；滚轮转交给外层页面，别让应用里的列表把页面滚动吃掉。
     依赖 step 是为了等 iframe 真挂上来再接监听 —— 窗口是滚到跟前才挂载的，
     只在首次渲染挂一次的话 frame.current 还是空，「点一下就停」永远不生效。 */
  useEffect(() => letPageScroll(frame.current, () => setHeld(true)), [step]);
  useEffect(() => letPageScroll(side.current, () => setHeld(true)), [step]);

  return (
    /* 台面上任何一次按下都算「他自己来」：点窗饰、点小窗、点边上都算。
       自动巡览到此为止，之后不再抢他的手。 */
    <div className="lp-stage" onPointerDownCapture={() => setHeld(true)}>
      <div className="lp-stage-art" aria-hidden />
      <div className="lp-stage-main">
        <Win title={t("st_main")} route="/app" w={W} h={H} frameRef={frame} fill />
      </div>
      {/* 第二块屏带 ?demo=1：里头放一段写定的面试，实时提词在页面上真的在走。
          没有这个参数它会一直显示「等待连接」—— 嵌在首屏上就是一块黑的死屏。 */}
      <div className="lp-stage-side">
        <Win title={t("st_side")} route="/second-device?demo=1" w={SW} h={SH} frameRef={side} drag />
      </div>
    </div>
  );
}

/** 功能区：页签选功能，窗口跟着切 */
export function ProductReel({ scene = "command" }: { scene?: Scene }) {
  const { t } = useLang();
  const frame = useRef<HTMLIFrameElement>(null!);

  /* 展示页签只导航同源示例地址，不改变真实工作区的导航或认证行为。 */
  useEffect(() => navInside(frame.current, ROUTE[scene]), [scene]);
  useEffect(() => letPageScroll(frame.current, () => {}), []);

  return (
    <div className="lp-reel">
      <Win title={`Greenroom — ${t(TAB_LABEL[scene])}`} route="/app" w={W} h={H} frameRef={frame} />
      <div className="lp-reel-foot">
        <p className="lp-reel-note">{t("rl_live_note")}</p>
        <a className="lp-reel-open" href="/app">
          {t("rl_open_product")}
        </a>
      </div>
    </div>
  );
}
