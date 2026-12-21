import { allowsAssistantPanel } from "../../lib/assistant-route";
/* ============================================================================
   Assistant panel
   ----------------------------------------------------------------------------
   助手常驻在当前工作区旁，提问不会打断正在进行的任务；它共享页面上下文，并通过
   ComposerCue 支持 @ 引用。面板采用克制的点阵背景、可调整阅读列和情境化任务建议。
   ============================================================================ */

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  SquarePen,
  X,
  PanelRightClose,
  Maximize2,
  Minimize2,
  Briefcase,
  Library,
  Speech,
  ClipboardList,
  FileText,
  Telescope,
} from "lucide-react";
import { useLocation } from "react-router-dom";
import { useApp, useMediaMinWidth, usePhoneViewport, LAYOUT } from "./app-context";
import { useLang } from "../../i18n";
import { AiMark } from "./AiMark";
import { Conversation } from "../Conversation";
import { WebpImage } from "../WebpImage";
import { ThreadTitle } from "./ThreadHistory";
import { ensureThread, newThread, openThread, useCurrentThread } from "../../data/chat";

/** 达到这个宽度时，助手与当前页面并排；更窄时由助手接管主工作区。
    打开助手后左栏会自动收成 56px 图标栏，因此并排门槛按
    56 + 450 + 560 = 1066 计算，并留出 14px 的布局余量。 */
export const AI_WIDE = 1080;

/* ---- 底纹：点阵 + 跟着指针的光斑 ------------------------------------------- */
function Texture() {
  return (
    <>
      <div className="aip-dots" aria-hidden />
      <div className="aip-glow" aria-hidden />
    </>
  );
}

/* ---- 空状态 ----------------------------------------------------------------
   顶上那个标记是一扇透着光的门，画法和为什么是门见 AiMark.tsx。它换掉的是原来那三个
   绿球——那套渐变是照别家那朵云改的颜色，跟这个产品没关系。两行招呼照旧。

   下面那几张卡原来四张固定不变，和他当前在哪一屏无关——人在材料工作室，卡上却写着
   「评估机会优先级」。现在按当前路由提供四个真实任务建议。
---------------------------------------------------------------------------- */

/** 每一屏给四个与当前任务相关的建议。 */
const SUGS = [
  { icon: Briefcase, k: "ai_sug_pipe", d: "ai_sug_pipe_d", ask: "ai_sug_pipe_q" },
  { icon: Library, k: "ai_sug_story", d: "ai_sug_story_d", ask: "ai_sug_story_q" },
  { icon: Speech, k: "ai_sug_iv", d: "ai_sug_iv_d", ask: "ai_sug_iv_q" },
  { icon: ClipboardList, k: "ai_sug_jd", d: "ai_sug_jd_d", ask: "ai_sug_jd_q" },
  { icon: FileText, k: "ai_sug_cv", d: "ai_sug_cv_d", ask: "ai_sug_cv_q" },
  { icon: Telescope, k: "ai_sug_find", d: "ai_sug_find_d", ask: "ai_sug_find_q" },
] as const;

/* 路由前缀 → 这一屏该给哪四张。命中最长的那条前缀。
   **四张，不是三张。** 少一张会让居中的那一块变矮，输入框跟着往上跑——这一栏的
   位置本来就是对的，改的只该是卡上写什么。 */
const BY_ROUTE: { path: string; keys: string[] }[] = [
  { path: "/app/studio", keys: ["ai_sug_cv", "ai_sug_story", "ai_sug_jd", "ai_sug_iv"] },
  { path: "/app/stories", keys: ["ai_sug_story", "ai_sug_iv", "ai_sug_cv", "ai_sug_jd"] },
  /* 模拟练习和实战助手各给各的四张。这两屏原来合成一屏，共用一套卡；拆开之后不能
     还共用——练习完成后可继续评估其他机会的优先级；实战助手在面试前使用，
     当下只需关注目标岗位的要求与可能问题，机会优先级
     在那个时刻是干扰。 */
  { path: "/app/mock", keys: ["ai_sug_iv", "ai_sug_story", "ai_sug_cv", "ai_sug_pipe"] },
  { path: "/app/live", keys: ["ai_sug_jd", "ai_sug_iv", "ai_sug_story", "ai_sug_cv"] },
  { path: "/app/discover", keys: ["ai_sug_find", "ai_sug_jd", "ai_sug_pipe", "ai_sug_cv"] },
  { path: "/app/opportunity", keys: ["ai_sug_jd", "ai_sug_iv", "ai_sug_cv", "ai_sug_story"] },
  { path: "/app/pipeline", keys: ["ai_sug_pipe", "ai_sug_jd", "ai_sug_find", "ai_sug_iv"] },
  { path: "/app/atlas", keys: ["ai_sug_find", "ai_sug_jd", "ai_sug_iv", "ai_sug_story"] },
];

function Empty() {
  const { t } = useLang();
  const { setAskSeed } = useApp();
  const { pathname } = useLocation();
  const [artFailed, setArtFailed] = useState(false);
  const hit = BY_ROUTE.filter((r) => pathname.startsWith(r.path)).sort((a, b) => b.path.length - a.path.length)[0];
  const keys = hit?.keys ?? ["ai_sug_pipe", "ai_sug_story", "ai_sug_iv", "ai_sug_jd"];
  const cards = keys.map((k) => SUGS.find((s) => s.k === k)!).filter(Boolean);

  const hour = new Date().getHours();
  const greet = hour < 5 ? t("ai_greet_night") : hour < 12 ? t("ai_greet_am") : hour < 18 ? t("ai_greet_pm") : t("ai_greet_eve");

  return (
    <div className="aip-empty">
      {artFailed ? (
        <AiMark />
      ) : (
        <WebpImage
          className="aip-empty-art"
          webp="/art/art-greenroom-door.webp"
          fallback="/art/art-greenroom-door.png"
          alt=""
          aria-hidden="true"
          draggable={false}
          onError={() => setArtFailed(true)}
        />
      )}
      <div className="aip-greet">{greet}</div>
      <div className="aip-greet-sub">{t("ai_greet_sub")}</div>
      <div className="aip-sugs">
        {cards.map((c) => (
          <button key={c.k} className="aip-sug" onClick={() => setAskSeed(t(c.ask))}>
            <span className="aip-sug-ico">
              <c.icon size={15} />
            </span>
            <span className="aip-sug-txt">
              <span className="aip-sug-l">{t(c.k)}</span>
              <span className="aip-sug-s">{t(c.d)}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * 助手栏此刻在右缘占了多宽（没显示就是 0）。
 *
 * 别的浮层（活动条、代填面板）贴右下角停，得知道让开多少，否则助手栏一开就压在
 * 它上面。判断条件和下面 AiPanel 自己那几行必须是同一份——各写一份，改了一处
 * 另一处就开始骗人，所以抽出来两边共用。
 */
export function useAiWidth(): number {
  const { aiOpen, aiW, live } = useApp();
  const wide = useMediaMinWidth(AI_WIDE);
  const path = useLocation().pathname;
  if (!aiOpen || !allowsAssistantPanel(path)) return 0;
  if (live !== "off") return 0;
  /* 较窄窗口由助手接管主工作区，不与页面并排，因此不占用页面右侧宽度。 */
  if (!wide) return 0;
  const room = typeof window === "undefined" ? aiW : window.innerWidth - LAYOUT.railCompact - LAYOUT.contentMin;
  return Math.min(aiW, room);
}

/* ---- 面板 ------------------------------------------------------------------ */
export function AiPanel() {
  const { aiOpen, setAiOpen, aiW, setAiW, live, railW, railExpanded, setRailExpanded } = useApp();
  const { t } = useLang();
  const wide = useMediaMinWidth(AI_WIDE);
  const phone = usePhoneViewport();
  const thread = useCurrentThread();
  const rootRef = useRef<HTMLElement>(null);
  const [dragging, setDragging] = useState(false);
  const [full, setFull] = useState(false);

  /* 全屏时中间那一整列是收掉的，左栏还在。所以从左栏点去别处，先退出全屏，
     否则跳过去只看得到助手栏，会以为点了没反应。 */
  const path = useLocation().pathname;
  const panelVisible = !phone && aiOpen && allowsAssistantPanel(path) && live === "off";
  const restoreRail = useRef(false);

  /* 助手是工作区的一栏，不是盖住内容的浮层。打开时把主导航暂时收成图标栏，给自然
     语言工作区留出稳定宽度；关闭后恢复用户原先的展开状态。sessionStorage 让刷新助手
     页面也不会丢失这次临时收起的来源。 */
  useLayoutEffect(() => {
    const restoreKey = "gr_ai_restore_rail";
    const stored = sessionStorage.getItem(restoreKey) === "1";
    if (panelVisible) {
      if (railExpanded) {
        restoreRail.current = true;
        sessionStorage.setItem(restoreKey, "1");
        setRailExpanded(false);
      } else if (stored) {
        restoreRail.current = true;
      }
      return;
    }
    if (restoreRail.current || stored) {
      restoreRail.current = false;
      sessionStorage.removeItem(restoreKey);
      setRailExpanded(true);
    }
  }, [panelVisible, railExpanded, setRailExpanded]);

  useEffect(() => {
    setFull(false);
  }, [path]);

  /* 对话组件没有线程就整个不渲染。栏一打开先备好一条空线程——空线程不进任何列表
     （列表只收有消息的），所以不会留下一堆「新对话」。 */
  useEffect(() => {
    if (panelVisible) ensureThread();
  }, [panelVisible]);

  /* 手机端的助手是 /app 这层完整页面，不再保留桌面右栏状态。跨过断点时主动收掉，
     避免一个不可见的 aiOpen 继续压住页面自己的情报栏。 */
  useEffect(() => {
    if (phone && aiOpen) setAiOpen(false);
  }, [phone, aiOpen, setAiOpen]);

  /* 指针在栏里走，光斑跟着走：把坐标写成自定义属性，交给 CSS 的渐变。
     离开就把亮度收回去（透明度 200 毫秒淡出，和他们一样）。 */
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      el.style.setProperty("--gx", `${Math.round(e.clientX - r.left)}px`);
      el.style.setProperty("--gy", `${Math.round(e.clientY - r.top)}px`);
      el.style.setProperty("--glow", "1");
    };
    const leave = () => el.style.setProperty("--glow", "0");
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    return () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
    };
  }, [aiOpen]);

  /* 拖左边缘改宽度。上下限在 app-context 的 LAYOUT 里，越界自动夹住。 */
  const onGrab = (e: React.PointerEvent) => {
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    setDragging(true);
  };
  const onDrag = (e: React.PointerEvent) => {
    if (!dragging) return;
    /* 拖宽不能把内容区压到全站下限以下——左栏和右栏是同一条规矩 */
    const left = railExpanded ? railW : LAYOUT.railCompact;
    const room = window.innerWidth - left - LAYOUT.contentMin;
    setAiW(Math.min(window.innerWidth - e.clientX, room));
  };
  const stop = () => setDragging(false);

  /* 指挥台整屏就是这条对话，右边不再画第二份。人从指挥台切到别处时，
     栏该按他之前的开合状态回来，所以这里只是不渲染，不去改那个状态。 */
  if (!panelVisible) return null;

  /* 全屏就是铺满窗口。原来只加宽到 min(920, 62% 窗宽)——在 1470 的窗上是 911，
     两边还各留着一截，点了「全屏」得到的是「宽一点」，名不符实。 */
  return (
    <aside
      ref={rootRef}
      className={`aip ${dragging ? "is-dragging" : ""} ${wide ? "" : "is-stage"} ${full ? "is-full" : ""}`}
      style={
        wide && !full
          ? { width: aiW, maxWidth: `calc(100vw - ${LAYOUT.railCompact + LAYOUT.contentMin}px)` }
          : undefined
      }
      aria-label={t("ai_panel")}
    >
      {wide && !full && (
        <div
          className="aip-grab"
          role="separator"
          aria-orientation="vertical"
          aria-label={t("ai_resize")}
          onPointerDown={onGrab}
          onPointerMove={onDrag}
          onPointerUp={stop}
          onPointerCancel={stop}
          onDoubleClick={() => setAiW(LAYOUT.aiDefault)}
        />
      )}
      <Texture />
      <header className="aip-head">
        <ThreadTitle />
        <span className="grow" />
        <button
          className="aip-hbtn"
          aria-label={t("chat_new")}
          title={t("chat_new")}
          disabled={(thread?.msgs.length ?? 0) === 0}
          onClick={() => newThread()}
        >
          <SquarePen size={15} />
        </button>
        {wide && (
          <button
            className="aip-hbtn"
            aria-label={full ? t("ai_narrow") : t("ai_wide")}
            title={full ? t("ai_narrow") : t("ai_wide")}
            onClick={() => setFull((v) => !v)}
          >
            {full ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
        )}
        <button className="aip-hbtn" aria-label={t("close")} title={t("close")} onClick={() => setAiOpen(false)}>
          {wide ? <PanelRightClose size={15} /> : <X size={15} />}
        </button>
      </header>
      <div className="aip-body">
        <Conversation emptyState={<Empty />} placeholder={t("ai_composer_ph")} />
      </div>
    </aside>
  );
}
