import { useLayoutEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

type Point = { x: number; y: number };
const STORAGE_KEY = "gr_public_scroll_v1";
const PUBLIC_PATHS = new Set(["/", "/pricing", "/activate", "/login", "/signup", "/pay"]);
const entryKey = (route: {key:string; pathname:string; hash:string}) =>
  `${route.key}:${route.pathname}:${/^#[\w-]+$/.test(route.hash) ? route.hash : ""}`;

function readPositions(): Map<string, Point> {
  try {
    const rows: unknown = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || "[]");
    if (!Array.isArray(rows)) return new Map();
    return new Map(rows.filter((row): row is [string, Point] =>
      Array.isArray(row) && typeof row[0] === "string" &&
      Number.isFinite(row[1]?.x) && Number.isFinite(row[1]?.y),
    ));
  } catch { return new Map(); }
}

/** Public pages own document scroll; the workspace keeps its own surface scroller. */
export function RouteScrollRestoration() {
  const route = useLocation();
  const navigation = useNavigationType();
  const positions = useRef<Map<string, Point> | null>(null);
  if (!positions.current) {
    positions.current = readPositions();
    const navigationEntry = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    if (navigationEntry?.type === "navigate") positions.current.delete(entryKey(route));
  }
  const active = useRef(entryKey(route));

  useLayoutEffect(() => {
    if (window.self !== window.top) return;
    const previous = history.scrollRestoration;
    history.scrollRestoration = "manual";
    const remember = () => {
      positions.current!.set(active.current, {x: window.scrollX, y: window.scrollY});
      while (positions.current!.size > 100) positions.current!.delete(positions.current!.keys().next().value!);
    };
    const persist = () => {
      remember();
      try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify([...positions.current!])); } catch { /* Storage can be disabled. */ }
    };
    window.addEventListener("scroll", remember, {passive:true});
    document.addEventListener("click", remember, true);
    window.addEventListener("pagehide", persist);
    return () => {
      history.scrollRestoration = previous;
      window.removeEventListener("scroll", remember);
      document.removeEventListener("click", remember, true);
      window.removeEventListener("pagehide", persist);
    };
  }, []);

  useLayoutEffect(() => {
    active.current = entryKey(route);
    if (window.self !== window.top) return;
    const publicPage = PUBLIC_PATHS.has(route.pathname);
    history.scrollRestoration = publicPage ? "manual" : "auto";
    if (!publicPage) return;
    const saved = navigation === "POP" ? positions.current!.get(entryKey(route)) : undefined;
    let anchor = "";
    try { anchor = decodeURIComponent(route.hash.slice(1)); } catch { /* Malformed fragments fall back to the page start. */ }
    let frame = 0;
    let stopped = false;
    let lastY: number | undefined;
    const root = document.getElementById("root");
    const stop = () => {
      stopped = true;
      cancelAnimationFrame(frame);
      mutations.disconnect();
      resize.disconnect();
      window.removeEventListener("wheel", stop);
      window.removeEventListener("touchstart", stop);
      window.removeEventListener("pointerdown", stop);
      window.removeEventListener("keydown", stop);
    };
    const schedule = () => {
      if (stopped) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(restore);
    };
    const restore = () => {
      if (stopped || document.querySelector(".route-wait")) return;
      const target = !saved && anchor ? document.getElementById(anchor) : null;
      if (!saved && anchor && !target) return;
      const y = saved?.y ?? (target ? window.scrollY + target.getBoundingClientRect().top - (parseFloat(getComputedStyle(target).scrollMarginTop) || 0) : 0);
      const maximum = Math.max(0, document.documentElement.scrollHeight - innerHeight);
      const destination = Math.max(0, Math.min(y, maximum));
      window.scrollTo({left:saved?.x ?? 0, top:destination, behavior:"instant"});
      if (!saved && !anchor) { stop(); return; }
      // Account offers and other deferred content can arrive after the route has
      // painted. Keep observing until the user takes over; never use a timeout
      // as a signal that the page's final height has been reached.
      if (lastY !== undefined && Math.abs(lastY - destination) < 1 && document.fonts.status === "loaded") return;
      lastY = destination;
      schedule();
    };
    // Lazy route chunks, font metrics and reserved image sizes must be ready before
    // restoring an anchor or a history entry. User input cancels the pending restore.
    const mutations = new MutationObserver(schedule);
    const resize = new ResizeObserver(schedule);
    if (root) { mutations.observe(root, {childList:true, subtree:true}); resize.observe(root); }
    window.addEventListener("wheel", stop, {passive:true});
    window.addEventListener("touchstart", stop, {passive:true});
    window.addEventListener("pointerdown", stop, {passive:true});
    window.addEventListener("keydown", stop);
    void document.fonts.ready.then(schedule);
    if (!saved) window.scrollTo({left:0,top:0,behavior:"instant"});
    restore();
    return stop;
  }, [route.key, route.pathname, route.hash, navigation]);

  return null;
}
