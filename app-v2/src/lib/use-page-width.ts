/* ============================================================================
   「这一屏实际拿到多少宽度」
   ----------------------------------------------------------------------------
   响应式判断一律对着这个数，不许对着视口宽度。理由是右边那条助手栏：它一开，
   1600 的屏上内容区只剩八百多，照视口判就还按 1600 排——工具条挤不下就折三行，
   表格挤不下就散成卡片，用户看到的就是「打开侧栏左边崩了」。

   CSS 那一半本来就该由 `.page` 的容器查询承担（screens.css 里 container-type:
   inline-size）。这个钩子补的是必须由 JS 决定的那一半：**渲染哪一套**。
   例如工具条上次要动作要不要收进「更多」菜单——CSS 只能把按钮藏掉，藏掉那些
   动作就没有第二个入口了，所以这个决定只能在 JS 里做。

   量的是 `.page` 自己的内容框，和容器查询量的是同一个盒子，所以两边的阈值可以
   直接对照着写（都不含 .page 的左右留白）。
   ============================================================================ */
import { useEffect, useState } from "react";

/** `.page` 的内容框宽度（不含留白）。还没量到时给一个按视口估的数，见下面注释。 */
export function usePageWidth(): number {
  const [w, setW] = useState(() => estimate());
  useEffect(() => {
    /* 工作室会在同一个 React 组件里把“简历列表”和“编辑器”两棵 `.page` DOM
       互换，hook 本身不会卸载。只在首次挂载时抓一次元素会继续观察已经被移除的
       列表页，手机进入编辑器后仍沿用旧宽度，JS 与容器查询就会分裂成两套断点。 */
    let current: Element | null = null;
    const ro = new ResizeObserver(() => {
      if (current) setW(Math.round(current.clientWidth - pad(current)));
    });
    const bind = () => {
      const next = document.querySelector(".page");
      if (next === current) return;
      ro.disconnect();
      current = next;
      if (!current) return;
      setW(Math.round(current.clientWidth - pad(current)));
      ro.observe(current);
    };
    bind();
    const mo = new MutationObserver(bind);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      mo.disconnect();
      ro.disconnect();
    };
  }, []);
  return w;
}

/** 内容区至少这么宽。等价于 `@container (min-width: px)`，给 JS 用。 */
export function usePageMinWidth(px: number): boolean {
  return usePageWidth() >= px;
}

function pad(el: Element): number {
  const cs = getComputedStyle(el);
  return parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
}

/* 第一帧还没量到时的退路。直接用视口宽会让宽屏第一帧按「很宽」排、量到之后再跳一下，
   所以先按壳的固定开销扣掉：左栏一档（232）+ .page 的左右留白（56）。
   开着助手栏的情形扣不出来（那一栏宽度是用户拖的），但 ResizeObserver 在第一次布局
   之后立刻就到，差一帧不会被看见。 */
function estimate(): number {
  if (typeof window === "undefined") return 1024;
  return Math.max(320, window.innerWidth - 232 - 56);
}
