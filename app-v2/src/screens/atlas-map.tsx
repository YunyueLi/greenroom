import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Minus, Plus, Maximize2, Minimize2, ArrowLeft, Move, RotateCcw, Scan } from "lucide-react";
import { FRAME_LABEL, type Industry, type AtlasRole, type AtlasHandoff, type Conf } from "../data/atlas";
import { tr, useLang, type Lang } from "../i18n";
import { RoleAvatar } from "../lib/role-avatar";
import { useMediaMinWidth } from "../components/shell/app-context";
import {
  bl, NW, NH, MIN_ZOOM, MAX_ZOOM, clampZoom, CONF_STROKE, curve, layoutFor, edgeGeo, isDerived, lineageOf,
  type XY, type Layout,
} from "../lib/atlas-layout";

function usePhonePortrait(): boolean {
  const query = "(max-width: 700px) and (orientation: portrait)";
  const [match, setMatch] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia(query).matches : false
  );
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatch(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return match;
}

function usePhoneLandscape(): boolean {
  const query = "(pointer: coarse) and (max-width: 940px) and (max-height: 500px)";
  const [match, setMatch] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia(query).matches : false
  );
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatch(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return match;
}


const RoleCard = memo(function RoleCard({
  role,
  center,
  state,
  onSelect,
  onHover,
  lang,
  width,
  height,
}: {
  role: AtlasRole;
  center: XY;
  state: "" | "sel" | "dim";
  onSelect: (id: string) => void;
  onHover: (id: string | null) => void;
  lang: Lang;
  width: number;
  height: number;
}) {
  return (
    <button
      className={`mv-node ${state ? `is-${state}` : ""} ${role.support ? "is-support" : ""}`}
      lang={lang === "zh" ? "zh-CN" : "en"}
      style={{ left: center.x, top: center.y, width, height }}
      onClick={(e) => {
        e.stopPropagation(); // don't let the click bubble to the pane-deselect
        onSelect(role.id);
      }}
      onMouseEnter={() => onHover(role.id)}
      onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(role.id)}
      onBlur={() => onHover(null)}
    >
      <RoleAvatar seed={role.title || bl(role.name, lang)} size={20} className="mv-node-av" />
      <span className="mv-node-txt">
        {/* map face shows the role name only — the English O*NET title lives in the
            seat's peek/full detail; on a 150px card it just truncated to "…" */}
        <span className="mv-node-name">{bl(role.name, lang)}</span>
      </span>
      {role.emerging && (
        <span
          className="mv-node-emg"
          title={tr(lang, "axm_no_soc_role")}
        />
      )}
    </button>
  );
});

/* ----------------------------------------------------------------------------
   Edge routing (2026.07 重画). 旧版从卡片中心拉斜直线（纵差大才略弯），线从卡面
   任意角度冒出、长线横穿泳道，全图读成毛线团。新规矩：
   • 锚在卡片边缘：横向流右出左入，纵向流下出上入 —— 线永远水平/垂直地离开和
     进入卡片，不穿卡面。
   • 路径是切线对齐的三次贝塞尔 S 曲线（react-flow 同款），不再任意角度斜拉。
   • 回流边（loop）拱到两卡上方的外围通道，不挤在卡片带里。
   ---------------------------------------------------------------------------- */

function Edge({ a, z, conf, dashed, loop, grade, on, faint, hot, trace, traceDelay, nodeW, nodeH, onHover, onPick }: {
  a: XY;
  z: XY;
  conf: Conf;
  dashed?: boolean;
  loop?: boolean;
  grade?: "main" | "cross";
  on?: boolean;
  faint?: boolean;
  hot?: boolean;
  /** 选中追光：在这条聚焦边上叠一道沿 a→z(源→目标)爬行的流光。 */
  trace?: boolean;
  /** 追光起跑延迟(秒)——入边先跑、出边后跑，演出"活儿流入再流出"。 */
  traceDelay?: number;
  nodeW?: number;
  nodeH?: number;
  onHover?: (v: boolean) => void;
  onPick?: (at: XY) => void;
}) {
  const s = CONF_STROKE[conf];
  const { d, mid } = edgeGeo(a, z, loop, nodeW, nodeH);
  const lit = on || hot;
  const dim = loop ? 0.85 : grade === "cross" ? 0.3 : faint ? 0.62 : 1;
  return (
    // opacity lives on the GROUP: SVG markers don't inherit the path's own
    // opacity, so a dimmed line used to keep a full-strength arrowhead
    <g style={{ opacity: lit ? 1 : s.o * dim }}>
      <path
        className={`mv-edge ${lit ? "is-on" : ""} ${dashed ? "is-dashed" : ""}`}
        d={d}
        strokeWidth={lit ? 2 : s.w}
        style={{ stroke: loop && !lit ? "var(--signal)" : undefined }}
        markerEnd={lit ? "url(#mv-arrow-on)" : loop ? "url(#mv-arrow-loop)" : "url(#mv-arrow)"}
      />
      {lit && trace && (
        <path className="mv-edge-trace" d={d} style={{ animationDelay: `${traceDelay ?? 0}s` }} />
      )}
      {onPick && (
        <path
          className="mv-edgehit"
          d={d}
          onMouseEnter={() => onHover?.(true)}
          onMouseLeave={() => onHover?.(false)}
          onClick={(e) => {
            e.stopPropagation();
            onPick(mid);
          }}
        />
      )}
    </g>
  );
}

/* dashed = derived from a reference framework or by hand (SCOR/APQC/SIPOC/
   manual); solid = a concrete source describes the handoff (O*NET/BLS/JD). */

export function OperatingMap({
  industry,
  selId,
  hoverId,
  onSelect,
  onHover,
}: {
  industry: Industry;
  selId: string | null;
  hoverId: string | null;
  onSelect: (id: string | null) => void;
  onHover: (id: string | null) => void;
}) {
  const { lang, t } = useLang();
  const phonePortrait = usePhonePortrait();
  const phoneLandscape = usePhoneLandscape();
  const atLeast341 = useMediaMinWidth(341);
  const narrowPortrait = phonePortrait && !atLeast341;
  const L = useMemo(
    () => layoutFor(industry, lang, phonePortrait, narrowPortrait),
    [industry, lang, narrowPortrait, phonePortrait],
  );
  const wide = useMediaMinWidth(720) && !phoneLandscape;
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [cw, setCw] = useState(0);
  const [ch, setCh] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [fs, setFs] = useState(false);
  const [hasInteracted, setHasInteracted] = useState(false);
  const [viewport, setViewport] = useState({ left: 0, top: 0 });
  const anchorRef = useRef<{ contentX: number; contentY: number; cvx: number; cvy: number; ratio: number } | null>(null);
  const dragRef = useRef<{ x: number; y: number; sl: number; st: number } | null>(null);
  const touchRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<{ distance: number } | null>(null);
  const viewRequestRef = useRef<"initial" | "center" | null>("initial");
  const scrollFrameRef = useRef<number | null>(null);
  const movedRef = useRef(false);
  // edge interrogation: hovered edge lights up; clicked edge pins an evidence
  // popover at the line's midpoint (每条边的 {出处, 置信度} 点得开)
  const [hotEdge, setHotEdge] = useState<number | null>(null);
  const [edgePick, setEdgePick] = useState<{ e: AtlasHandoff; at: XY } | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => {
      setCw(el.clientWidth);
      setCh(el.clientHeight);
      setViewport({ left: el.scrollLeft, top: el.scrollTop });
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => {
      ro.disconnect();
      if (scrollFrameRef.current != null) cancelAnimationFrame(scrollFrameRef.current);
    };
  }, []);

  // reset zoom + edge state when the industry or breakpoint changes
  useEffect(() => {
    viewRequestRef.current = "initial";
    setZoom(1);
    setHasInteracted(false);
    setHotEdge(null);
    setEdgePick(null);
  }, [industry.id, narrowPortrait, phonePortrait, wide]);

  // Escape: first close the edge-evidence popover, then return to the full
  // panorama (the canvas-deselect convention — Figma/React Flow/tldraw).
  useEffect(() => {
    if (!selId && !edgePick) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (edgePick) setEdgePick(null);
      else if (selId) onSelect(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selId, edgePick, onSelect]);

  // Escape exits fullscreen
  useEffect(() => {
    if (!fs) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFs(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fs]);

  // trackpad pinch (= ctrl+wheel) zooms toward the cursor, BOTH ways — pinch
  // out drops zoom below 1 (down to 0.4) so a clipped tall map can be shrunk
  // until the whole thing is on screen. Plain two-finger scroll still pans via
  // the container overflow (telos / React Flow model).
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const cvx = e.clientX - rect.left;
      const cvy = e.clientY - rect.top;
      const contentX = el.scrollLeft + cvx;
      const contentY = el.scrollTop + cvy;
      setZoom((z) => {
        const nz = clampZoom(z * Math.exp(-e.deltaY * 0.0016));
        anchorRef.current = { contentX, contentY, cvx, cvy, ratio: nz / z };
        setHasInteracted(true);
        return nz;
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // keep the point under the cursor fixed while pinch-zooming
  useLayoutEffect(() => {
    const a = anchorRef.current;
    const el = scrollRef.current;
    if (!a || !el) return;
    el.scrollLeft = a.contentX * a.ratio - a.cvx;
    el.scrollTop = a.contentY * a.ratio - a.cvy;
    anchorRef.current = null;
  }, [zoom]);

  const capturePointer = (el: HTMLElement, pointerId: number) => {
    try {
      el.setPointerCapture(pointerId);
    } catch {
      // Synthetic test events and a pointer ending between frames may not be capturable.
    }
  };
  const releasePointer = (el: HTMLElement, pointerId: number) => {
    try {
      if (el.hasPointerCapture(pointerId)) el.releasePointerCapture(pointerId);
    } catch {
      // The browser may already have released it after pointercancel.
    }
  };

  // The map is a real touch canvas, not a desktop diagram rendered smaller.
  // One finger pans; two fingers zoom around their midpoint. Pointer events keep
  // the same implementation working on iOS/Android browsers, pens and mice.
  const onPanDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest(".mv-node, .mv-zbtn, .mv-back, .mv-edgehit, .mv-pop")) return;
    const el = scrollRef.current;
    if (!el) return;
    if (e.pointerType === "touch") {
      e.preventDefault();
      touchRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      capturePointer(el, e.pointerId);
      setHasInteracted(true);
      movedRef.current = false;
      if (touchRef.current.size === 1) {
        dragRef.current = { x: e.clientX, y: e.clientY, sl: el.scrollLeft, st: el.scrollTop };
        pinchRef.current = null;
      } else {
        const [a, b] = [...touchRef.current.values()];
        pinchRef.current = { distance: Math.hypot(b.x - a.x, b.y - a.y) };
        dragRef.current = null;
      }
      return;
    }
    if (e.pointerType !== "mouse") return;
    dragRef.current = { x: e.clientX, y: e.clientY, sl: el.scrollLeft, st: el.scrollTop };
    movedRef.current = false;
  };
  const onPanMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const el = scrollRef.current;
    if (!el) return;
    if (e.pointerType === "touch" && touchRef.current.has(e.pointerId)) {
      e.preventDefault();
      touchRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const points = [...touchRef.current.values()];
      if (points.length >= 2) {
        const [a, b] = points;
        const distance = Math.hypot(b.x - a.x, b.y - a.y);
        const previous = pinchRef.current?.distance ?? distance;
        if (previous > 0 && distance > 0) {
          const rect = el.getBoundingClientRect();
          const cvx = (a.x + b.x) / 2 - rect.left;
          const cvy = (a.y + b.y) / 2 - rect.top;
          const contentX = el.scrollLeft + cvx;
          const contentY = el.scrollTop + cvy;
          setZoom((z) => {
            const nz = clampZoom(z * (distance / previous));
            anchorRef.current = { contentX, contentY, cvx, cvy, ratio: nz / z };
            return nz;
          });
        }
        pinchRef.current = { distance };
        movedRef.current = true;
        return;
      }
    }
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) {
      movedRef.current = true;
      capturePointer(el, e.pointerId);
      setHasInteracted(true);
    }
    el.scrollLeft = d.sl - dx;
    el.scrollTop = d.st - dy;
  };
  const onPanUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const el = scrollRef.current;
    if (!el) return;
    if (e.pointerType === "touch") {
      touchRef.current.delete(e.pointerId);
      releasePointer(el, e.pointerId);
      const remaining = [...touchRef.current.values()];
      if (remaining.length === 1) {
        const p = remaining[0];
        dragRef.current = { x: p.x, y: p.y, sl: el.scrollLeft, st: el.scrollTop };
      } else {
        dragRef.current = null;
      }
      pinchRef.current = null;
      return;
    }
    dragRef.current = null;
    releasePointer(el, e.pointerId);
  };
  const syncViewport = () => {
    if (scrollFrameRef.current != null) return;
    scrollFrameRef.current = requestAnimationFrame(() => {
      scrollFrameRef.current = null;
      const el = scrollRef.current;
      if (el) setViewport({ left: el.scrollLeft, top: el.scrollTop });
    });
  };
  const onPaneClick = () => {
    if (movedRef.current) {
      movedRef.current = false;
      return; // this was a pan, not a click — don't deselect
    }
    if (edgePick) {
      setEdgePick(null); // first click puts the popover away
      return;
    }
    if (selId) onSelect(null);
  };

  // Desktop contain-fits both axes. Phone starts at a readable working scale,
  // deliberately larger than the viewport, because the map is the product idea:
  // flattening a 1,300px topology into 350px would turn every role into dust.
  // The minimap + fit control preserve overview; pan and pinch preserve detail.
  const coverW = cw ? cw / L.w : 1;
  const coverH = ch ? ch / L.h : 1;
  /* Camera composition and portrait fit both follow the visible role mass, not
     the SVG's technical bounding box. Decorative arrows and asymmetric labels
     legitimately expand that box, but using it for fit or centring shifted and
     cropped the opening phone camera. */
  const roleVisualGeometry = useMemo(() => {
    const points = Object.values(L.pos);
    if (!points.length) return { x: L.w / 2, y: L.h / 2, width: L.w, height: L.h };
    const halfW = (L.nodeW ?? NW) / 2;
    const halfH = (L.nodeH ?? NH) / 2;
    const left = Math.min(...points.map((point) => point.x - halfW));
    const right = Math.max(...points.map((point) => point.x + halfW));
    const top = Math.min(...points.map((point) => point.y - halfH));
    const bottom = Math.max(...points.map((point) => point.y + halfH));
    return {
      x: (left + right) / 2,
      y: (top + bottom) / 2,
      width: right - left,
      height: bottom - top,
    };
  }, [L]);
  const roleFitW = cw ? Math.max(0, cw - 2) / roleVisualGeometry.width : 1;
  const roleFitH = ch ? Math.max(0, ch - 2) / roleVisualGeometry.height : 1;
  const minTouchScale = 44 / (L.nodeH ?? NH);
  const portraitFlywheel = phonePortrait && industry.archetype === "flywheel";
  const portraitStructured = phonePortrait && industry.archetype !== "flywheel";
  const fitScale = wide
    ? Math.max(0.68, Math.min(0.82, Math.min(coverW, coverH)))
    : portraitFlywheel
      ? industry.roles.length > 9
        ? Math.max(minTouchScale, Math.min(0.84, roleFitW, roleFitH))
        /* Leave one physical pixel on each side while preserving the 44px
           authored touch floor. This gives every 320–430px portrait phone an
           exact opening composition without hiding a role behind the edge. */
        : Math.max(minTouchScale, Math.min(0.86, roleFitW, roleFitH))
    : portraitStructured
      /* Portrait layouts are authored at a phone-native 340px board width.
         Fit the complete structure horizontally, keep every card above the
         44px touch floor, and let long maps scroll only in reading direction. */
      ? Math.max(minTouchScale, Math.min(0.96, coverW))
    /* A landscape flywheel's authored board carries asymmetric annotation
       space, so fitting the technical board edge-to-edge still leaves the
       visible role mass slightly left of centre on the widest phones. A small
       optical overscan gives the camera enough scale to centre the roles while
       keeping every card inside the opening viewport. */
    : Math.max(0.88, Math.min(0.945, coverW * 1.04));
  const scale = fitScale * zoom;
  const boardW = L.w * scale;
  const boardH = L.h * scale;
  const roleVisualCentre = roleVisualGeometry;
  const wholeScale = cw && ch
    ? Math.min((cw - 20) / L.w, (ch - 20) / L.h)
    : fitScale;
  const wholeZoom = clampZoom(wholeScale / fitScale);
  const wholeActive = !wide && Math.abs(zoom - wholeZoom) < 0.035;

  // Enter each map at the part that best communicates its shape: cyclic/hub
  // maps start centred; sequential maps start at their first stage. Fullscreen
  // and fit-view recenter without forgetting the user's later manual position.
  useLayoutEffect(() => {
    const request = viewRequestRef.current;
    const el = scrollRef.current;
    if (!request || !el || !cw || !ch) return;
    const maxLeft = Math.max(0, boardW - cw);
    const maxTop = Math.max(0, boardH - ch);
    const startsAtOrigin = industry.archetype === "chain" || industry.archetype === "pipeline";
    const centreLeft = Math.max(0, Math.min(maxLeft, roleVisualCentre.x * scale - cw / 2));
    const left = request === "center" || !startsAtOrigin ? centreLeft : 0;
    /* Cyclic and radial maps open on their visual centre on every device. On a
       short phone the portrait wheel is taller than its viewport; starting at
       y=0 made the default camera look accidentally cropped toward the first
       two roles. Sequential maps still begin at their authored first stage. */
    const centerVertical = request === "center"
      || industry.archetype === "flywheel"
      || (!phonePortrait && (industry.archetype === "hub" || industry.archetype === "platform"));
    const centreTop = Math.max(0, Math.min(maxTop, roleVisualCentre.y * scale - ch / 2));
    const top = centerVertical ? centreTop : 0;
    el.scrollLeft = left;
    el.scrollTop = top;
    setViewport({ left: el.scrollLeft, top: el.scrollTop });
    viewRequestRef.current = null;
  }, [boardH, boardW, ch, cw, industry.archetype, industry.id, portraitFlywheel, roleVisualCentre, scale]);

  const focus = hoverId ?? selId;
  const lin = useMemo(() => lineageOf(industry, focus), [industry, focus]);
  const focusEdges = focus ? industry.handoffs.filter((e) => e.from === focus || e.to === focus) : [];
  // overview web, decluttered: support-loop and hub-coordinator edges stay
  // hidden until a seat is focused — they were the hairball. The main-path web
  // remains, so the legend's solid/dashed/weight language is still observable.
  /* 主径 vs 跨线：按环节（slot）序距分级。相邻环节的顺流交接是骨架；隔着几个
     环节的协作长线是"跨线"。platform 的跨边撮合本身就是主叙事、pipeline 的泳道
     彼此无先后 —— 各自特判。build/qa（汇聚与打回闸口）参与的边永远算主径。 */
  const edgeGrade = useMemo(() => {
    const slotIdx = new Map(industry.slots.map((s, i) => [s.id, i]));
    const roleSlot = new Map(industry.roles.map((r) => [r.id, r.slot]));
    return (e: AtlasHandoff): "main" | "cross" => {
      if (industry.archetype === "platform" || e.loop) return "main";
      const sa = roleSlot.get(e.from);
      const sb = roleSlot.get(e.to);
      if (!sa || !sb) return "main";
      if (sa === "build" || sb === "build" || sa === "qa" || sb === "qa") return "main";
      const ia = slotIdx.get(sa);
      const ib = slotIdx.get(sb);
      if (ia == null || ib == null) return "main";
      let dist = Math.abs(ia - ib);
      if (industry.archetype === "flywheel") dist = Math.min(dist, industry.slots.length - dist);
      const gate = industry.archetype === "pipeline" ? 0 : 1;
      return dist <= gate ? "main" : "cross";
    };
  }, [industry]);
  const overviewEdges = useMemo(() => {
    const support = new Set(industry.roles.filter((r) => r.support).map((r) => r.id));
    // 总览网只画骨架，把"零交叉"当硬性质：骨架（相邻环节的顺流交接）沿原型拓扑
    // 走本就是平面的；交叉全部来自把次级边硬画进总览 —— 所以角色级回流边（原型
    // 装饰层已有回流叙事）、跨环节协作长线（grade=cross）、支撑边、枢纽放射边
    // 一律不进总览，聚焦席位时才满强度亮出来（聚焦边共享同一端点，天然不交叉）。
    return industry.handoffs.filter(
      (e) =>
        !e.loop &&
        !support.has(e.from) &&
        !support.has(e.to) &&
        e.from !== industry.hub &&
        e.to !== industry.hub &&
        edgeGrade(e) !== "cross"
    );
  }, [industry, edgeGrade]);
  const anchor = (id: string): XY | null => (id === "OUT" ? null : L.pos[id] ?? null);
  const setZ = (delta: number) => {
    const el = scrollRef.current;
    if (!el) return;
    const cvx = el.clientWidth / 2;
    const cvy = el.clientHeight / 2;
    const contentX = el.scrollLeft + cvx;
    const contentY = el.scrollTop + cvy;
    setHasInteracted(true);
    setZoom((z) => {
      const nz = clampZoom(z + delta);
      anchorRef.current = { contentX, contentY, cvx, cvy, ratio: nz / z };
      return nz;
    });
  };
  const toggleWholeMap = () => {
    viewRequestRef.current = wholeActive ? "initial" : "center";
    setHasInteracted(true);
    setZoom(wholeActive ? 1 : wholeZoom);
  };
  const toggleFullscreen = () => {
    viewRequestRef.current = "center";
    setHasInteracted(true);
    setFs((value) => !value);
  };
  // selecting a seat puts the edge popover away (one focus at a time)
  const pickSeat = (id: string | null) => {
    setHasInteracted(true);
    setEdgePick(null);
    onSelect(id);
  };
  const edgeIdx = (e: AtlasHandoff) => industry.handoffs.indexOf(e);
  const miniVisibleW = Math.min(L.w, cw / Math.max(scale, 0.001));
  const miniVisibleH = Math.min(L.h, ch / Math.max(scale, 0.001));
  const miniViewport = {
    x: Math.max(0, Math.min(L.w - miniVisibleW, viewport.left / Math.max(scale, 0.001))),
    y: Math.max(0, Math.min(L.h - miniVisibleH, viewport.top / Math.max(scale, 0.001))),
    w: miniVisibleW,
    h: miniVisibleH,
  };

  return (
    <div
      className={`mv-outer ${fs ? "is-fs" : ""}`}
      data-map-id={industry.id}
      data-archetype={industry.archetype}
      data-layout-orientation={phonePortrait ? "portrait" : "landscape"}
      data-role-count={industry.roles.length}
    >
      {fs && (
        <div className="mv-fsbar">
          <span className="mv-fsbar-title">
            <strong>{bl(industry.name, lang)}</strong>
            <span>{t("axp_seg_flow")}</span>
          </span>
          <button className="mv-fs-exit" onClick={toggleFullscreen}>
            <Minimize2 size={16} />
            {t("axm_exit_fs")}
          </button>
        </div>
      )}
      {selId && (
        <button className="mv-back" onClick={() => pickSeat(null)}>
          <ArrowLeft size={14} />
          {t("axm_back_map")}
        </button>
      )}
      {!wide && !hasInteracted && (
        <div className="mv-touch-hint" aria-hidden>
          <Move size={14} />
          {t("axm_touch_hint")}
        </div>
      )}
      {/* click empty canvas → deselect (cards stopPropagation) */}
      <div
        className="mv-scroll is-track"
        ref={scrollRef}
        role="region"
        aria-label={t("axm_canvas")}
        onPointerDown={onPanDown}
        onPointerMove={onPanMove}
        onPointerUp={onPanUp}
        onPointerCancel={onPanUp}
        onScroll={syncViewport}
        onClick={onPaneClick}
      >
        <div className="mv-sizer" style={{ width: boardW, height: boardH }}>
          <div
            className={`mv-board${industry.roles.length > 9 ? " is-dense" : ""}`}
            style={{ width: L.w, height: L.h, transform: `scale(${scale})`, transformOrigin: "top left" }}
          >
        <svg className="mv-svg" viewBox={`0 0 ${L.w} ${L.h}`} width={L.w} height={L.h} aria-hidden>
          <defs>
            <marker id="mv-arrow" markerWidth="9" markerHeight="9" refX="7" refY="4.5" orient="auto" markerUnits="userSpaceOnUse">
              <path d="M0,1 L8,4.5 L0,8" className="mv-arrowhead" />
            </marker>
            <marker id="mv-arrow-on" markerWidth="10" markerHeight="10" refX="7" refY="5" orient="auto" markerUnits="userSpaceOnUse">
              <path d="M0,1 L9,5 L0,9" className="mv-arrowhead-on" />
            </marker>
            <marker id="mv-arrow-accent" markerWidth="10" markerHeight="10" refX="7" refY="5" orient="auto" markerUnits="userSpaceOnUse">
              <path d="M0,1 L9,5 L0,9" className="mv-arrowhead-accent" />
            </marker>
            <marker id="mv-arrow-loop" markerWidth="10" markerHeight="10" refX="7" refY="5" orient="auto" markerUnits="userSpaceOnUse">
              <path d="M0,1 L9,5 L0,9" className="mv-arrowhead-loop" />
            </marker>
          </defs>

          {/* archetype signature + primary flow */}
          <L.Deco focus={focus} />

          {/* overview: the main-path handoff web (support/hub edges wait for
              focus) — quiet by default, articulate on hover, evidence on click */}
          {!focus &&
            overviewEdges.map((e) => {
              const a = anchor(e.from);
              const z = anchor(e.to);
              if (!a || !z) return null;
              const gi = edgeIdx(e);
              return (
                <Edge
                  key={`ov-${gi}`}
                  a={a}
                  z={z}
                  conf={e.conf}
                  dashed={isDerived(e.src)}
                  loop={e.loop}
                  grade={edgeGrade(e)}
                  faint
                  nodeW={L.nodeW ?? NW}
                  nodeH={L.nodeH ?? NH}
                  hot={hotEdge === gi}
                  onHover={(v) => setHotEdge(v ? gi : null)}
                  onPick={(at) => setEdgePick({ e, at })}
                />
              );
            })}

          {/* focused role's exact handoffs — details on demand, full strength */}
          {focusEdges.map((e) => {
            const a = anchor(e.from);
            const z = anchor(e.to);
            if (!a || !z) return null;
            const gi = edgeIdx(e);
            return (
              <Edge
                key={gi}
                a={a}
                z={z}
                conf={e.conf}
                dashed={isDerived(e.src)}
                loop={e.loop}
                on
                trace
                nodeW={L.nodeW ?? NW}
                nodeH={L.nodeH ?? NH}
                traceDelay={e.to === focus ? 0 : 0.45}
                onPick={(at) => setEdgePick({ e, at })}
              />
            );
          })}
        </svg>

        {/* slot labels (crisp HTML) */}
        {L.labels.map((s) => (
          <div
            key={s.id}
            className={`mv-slot ${s.align === "start" ? "is-start" : ""} ${s.muted ? "is-muted" : ""}`}
            style={{ left: s.x, top: s.y }}
          >
            {s.num && <span className="mv-slot-num num">{s.num}</span>}
            <span className="mv-slot-l">{s.label}</span>
            {s.note && <span className="mv-slot-note">{s.note}</span>}
          </div>
        ))}

        {/* role cards */}
        {industry.roles.map((r) => {
          const p = L.pos[r.id];
          if (!p) return null;
          const state = r.id === selId ? "sel" : focus && !lin.has(r.id) ? "dim" : "";
          return (
            <RoleCard
              key={r.id}
              role={r}
              center={p}
              state={state as "" | "sel" | "dim"}
              onSelect={pickSeat}
              onHover={onHover}
              lang={lang}
              width={L.nodeW ?? NW}
              height={L.nodeH ?? NH}
            />
          );
        })}

        {/* edge evidence popover — 这条线凭什么画：交付物 + 出处 + 置信度 */}
        {edgePick && (() => {
          const e = edgePick.e;
          const nameOf = (id: string) =>
            id === "OUT"
              ? t("atlas_external")
              : bl(industry.roles.find((r) => r.id === id)?.name ?? { zh: id, en: id }, lang);
          const fl = FRAME_LABEL[e.src] ?? { zh: e.src, en: e.src };
          const derived = isDerived(e.src);
          return (
            <div className="mv-pop" style={{ left: edgePick.at.x, top: edgePick.at.y }} role="dialog">
              <div className="mv-pop-route">
                <span className="mv-pop-name">{nameOf(e.from)}</span>
                <span className="mv-pop-arrow">→</span>
                <span className="mv-pop-name">{nameOf(e.to)}</span>
                {e.loop && <span className="mv-pop-loop">{t("atlas_loop")}</span>}
              </div>
              <div className="mv-pop-gives">{bl(e.gives, lang)}</div>
              <div className="mv-pop-meta">
                <span className={`mv-conf mv-conf-${e.conf}`} aria-hidden />
                <span className="mv-pop-src num">{bl(fl, lang)}</span>
                <span className="mv-pop-kind">
                  {derived
                    ? t("axm_dashed_note")
                    : t("axm_solid_note")}
                </span>
              </div>
            </div>
          );
        })()}
          </div>
        </div>
      </div>
      {!wide && cw > 0 && ch > 0 && (
        <div className="mv-minimap" aria-hidden>
          <svg viewBox={`0 0 ${L.w} ${L.h}`} preserveAspectRatio="xMidYMid meet">
            {overviewEdges.map((edge) => {
              const a = anchor(edge.from);
              const z = anchor(edge.to);
              if (!a || !z) return null;
              return <path key={`${edge.from}-${edge.to}`} className="mv-minimap-edge" d={curve(a, z, edge.loop ? -44 : 0)} />;
            })}
            {industry.roles.map((role) => {
              const point = L.pos[role.id];
              if (!point) return null;
              return (
                <rect
                  key={role.id}
                  className={`mv-minimap-node${role.id === selId ? " is-on" : ""}`}
                  x={point.x - (L.nodeW ?? NW) / 2}
                  y={point.y - (L.nodeH ?? NH) / 2}
                  width={L.nodeW ?? NW}
                  height={L.nodeH ?? NH}
                  rx={8}
                />
              );
            })}
            <rect
              className="mv-minimap-window"
              x={miniViewport.x}
              y={miniViewport.y}
              width={miniViewport.w}
              height={miniViewport.h}
              rx={8}
            />
          </svg>
        </div>
      )}
      <div className="mv-zoom" role="group" aria-label={t("axm_zoom")}>
        <button className="mv-zbtn" onClick={() => setZ(0.3)} aria-label={t("axm_zoom_in")}>
          <Plus size={15} />
        </button>
        <button className="mv-zbtn" onClick={() => setZ(-0.3)} aria-label={t("axm_zoom_out")}>
          <Minus size={15} />
        </button>
        {!wide && (
          <button className="mv-zbtn" onClick={toggleWholeMap} aria-label={t(wholeActive ? "axm_reset" : "axm_fit")}>
            {wholeActive ? <RotateCcw size={15} /> : <Scan size={15} />}
          </button>
        )}
        {!fs && (
          <button className="mv-zbtn" onClick={toggleFullscreen} aria-label={t("axm_fs")}>
            <Maximize2 size={14} />
          </button>
        )}
      </div>
    </div>
  );
}

export type { AtlasHandoff };

