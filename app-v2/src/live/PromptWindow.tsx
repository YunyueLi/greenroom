/* ============================================================================
   提词小窗（可以拖出浏览器、盖在会议软件上面）
   ----------------------------------------------------------------------------
   页面里的浮层再怎么拖也出不了浏览器窗口，而面试时提词必须浮在腾讯会议、Zoom 这类
   窗口上面——这是浏览器的硬边界，只有画中画窗口能越过去：它是浏览器开出来的独立
   小窗，默认永远置顶，可以拖到屏幕任何角落，包括摄像头正下方。

   这里使用 React 传送门把同一组件渲染进独立窗口，状态更新自动跟随，避免主窗口
   与提词窗维护两份容易走样的渲染代码。

   一个必须遵守的时序：requestWindow 要求「用户刚刚点过」，而且这个许可只维持很短
   一段时间。所以开窗必须在点击回调里同步发起，不能放进副作用里等下一次渲染——
   实测放在副作用里会拿到 NotAllowedError: requires user activation。
   ============================================================================ */

import { useCallback, useEffect, useRef, useState } from "react";
import { useLang } from "../i18n";
import { useApp } from "../components/shell/app-context";
import { createPortal } from "react-dom";

/* 这几个类型浏览器有、TypeScript 的标准库还没有，按用到的部分声明 */
interface DocumentPiP {
  requestWindow: (o?: { width?: number; height?: number }) => Promise<Window>;
  window: Window | null;
}
declare global {
  interface Window {
    documentPictureInPicture?: DocumentPiP;
  }
}

export function canPopOut(): boolean {
  return typeof window !== "undefined" && "documentPictureInPicture" in window;
}

/**
 * 把主页面的样式搬进小窗。
 * 同源的样式表能读到规则，整段抄过去；跨域的读不到（浏览器不允许），就把链接原样
 * 挂过去让小窗自己加载。
 */
function copyStyles(win: Window) {
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      const css = Array.from(sheet.cssRules).map((r) => r.cssText).join("\n");
      const el = win.document.createElement("style");
      el.textContent = css;
      win.document.head.appendChild(el);
    } catch {
      if (sheet.href) {
        const link = win.document.createElement("link");
        link.rel = "stylesheet";
        link.href = sheet.href;
        win.document.head.appendChild(link);
      }
    }
  }
  const theme = document.documentElement.getAttribute("data-theme");
  if (theme) win.document.documentElement.setAttribute("data-theme", theme);
  win.document.documentElement.lang = document.documentElement.lang;
}

export interface PopOut {
  isOpen: boolean;
  /** 必须直接挂在 onClick 上——中间隔一层副作用就会丢掉用户手势许可 */
  toggle: () => void;
  /** 显式收掉小窗。由「结束实时」那条路调，不挂在组件卸载上（见下面注释）。 */
  close: () => void;
  /** 渲染节点，配合 <PromptPortal> 用 */
  host: HTMLElement | null;
  /** 小窗当前尺寸，用户拖一下就更新。版式按它来切单栏/两栏 */
  size: { w: number; h: number } | null;
}

export function usePopOut(): PopOut {
  const { toast } = useApp();
  const { t } = useLang();
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const winRef = useRef<Window | null>(null);

  const close = useCallback(() => {
    if (winRef.current && !winRef.current.closed) winRef.current.close();
    winRef.current = null;
    setHost(null);
    setSize(null);
  }, []);

  const toggle = useCallback(() => {
    /* 必须查 closed：窗口被外部关掉时不一定触发 pagehide，那样 winRef 就成了指向
       已关闭窗口的悬空引用，toggle 从此永远走关闭分支——按钮看着在、点了没反应。 */
    if (winRef.current && !winRef.current.closed) {
      close();
      return;
    }
    winRef.current = null;
    const pip = window.documentPictureInPicture;
    /* 这个浏览器就没有这条能力。canPopOut() 平时会把按钮藏掉，走到这里说明是边界
       情况，照实说一声，别让按钮看着能点、点了没动静。 */
    if (!pip) {
      toast(t("pip_unavailable"), { tone: "error" });
      return;
    }
    // 同步发起，不 await 到别的地方去——手势许可等不了
    pip
      .requestWindow({ width: 440, height: 560 })
      .then((win) => {
        winRef.current = win;
        copyStyles(win);
        const root = win.document.createElement("div");
        root.className = "pipw";
        win.document.body.appendChild(root);
        /* 版式跟着窗口尺寸走，所以要盯着它变。不用媒体查询而是实测尺寸，是为了让
           头部那个单栏/两栏开关能压过自动判断——媒体查询压不过 React 的状态。 */
        const measure = () => setSize({ w: win.innerWidth, h: win.innerHeight });
        measure();
        win.addEventListener("resize", measure);
        // 用户直接关掉小窗时，主窗口的按钮状态要跟上
        win.addEventListener("pagehide", () => {
          winRef.current = null;
          setHost(null);
          setSize(null);
        });
        setHost(root);
      })
      .catch(() => {
        /* canPopOut() 只查了这条 API 在不在，而 requestWindow 仍会因为手势许可过期、
           已经开着一个画中画窗口、或者策略禁用而抛错。这颗按钮是把提词浮到会议软件
           上面的唯一办法，失败又发生在真面试开始那一刻——不给原因等于让他在最要紧的
           时候对着一颗没反应的按钮。 */
        winRef.current = null;
        setHost(null);
        setSize(null);
        toast(t("pip_failed"), { tone: "error" });
      });
  }, [close]);

  /* 不在组件卸载时关窗。两个原因：
     一是 React 严格模式下副作用的清理会在挂载后立刻跑一次，那一下就把刚开的窗关了；
     二是开发时热更新会让组件重挂载，用户正开着的小窗不该因此消失。
     真正该关窗的时机只有一个——实时助手结束，由调用方显式调 close()。 */
  useEffect(() => {
    const w = winRef;
    return () => {
      // 整个页面卸载（关标签页）时才收，此时 window 也快没了，留个孤窗没意义
      if (typeof document !== "undefined" && document.visibilityState === "hidden") w.current?.close();
    };
  }, []);

  return { isOpen: !!host, toggle, close, host, size };
}

/** 把内容送进小窗。host 为空（没开窗）时什么都不渲染。 */
export function PromptPortal({ host, children }: { host: HTMLElement | null; children: React.ReactNode }) {
  if (!host) return null;
  return createPortal(children, host);
}
