/* ============================================================================
   舞台：让用户一眼看出「这一页正被 Greenroom 操作」
   ----------------------------------------------------------------------------
   代填跑在他自己那个浏览器里。这件事最要紧的分寸是：**不抢他的电脑**。
   所以两条同时成立——

   · 标签页归到一个自己的分组里（背景那边做，见 background.js 的 groupTab）。
     Claude in Chrome 的做法就是这个：把自己开的标签页归进一个换了颜色的分组，
     用户一眼分得清哪些是它在用、哪些是自己在浏览（2026.08.18 读它的权限说明页，
     tabGroups 那一条原文就是这么写的）。
   · 被操作的那一页四周罩一圈绿光，角上挂一枚说明当前在做什么的标牌，
     填到哪一格就有一个信封样的指针滑过去、点一下带一圈涟漪。

   两条硬约束，写在这里免得后人改坏：
   1. **整套东西不吃任何鼠标事件**（pointer-events: none）。它是给人看的，不是给人点的；
      挡住用户点自己的页面，就从「陪着他」变成了「挡着他」。
   2. **不进 DOM 主干**。所有节点挂在一个 shadow root 里，样式不外泄、也不被网站的
      样式污染；网站自己的脚本读 document 时也不会读到我们这几个节点。
   ============================================================================ */

/**
 * 装上舞台，并在页面上留一个 `window.__grStage`——填值、选下拉那几段注进来的代码
 * 用可选链调它（`window.__grStage?.focus(n)`），没装就什么都不发生。
 *
 * @param {{ label?: string, off?: boolean }} opt
 */
export function pageStage(opt = {}) {
  /* 信封（offer 的样子）。必须在注入函数体内：executeScript 只复制这个函数，拿不到
     模块作用域。曾经放在文件顶部时，本地 bundle 测试正常，真 Chrome 报
     CURSOR_SVG is not defined，舞台只留下一个半挂载的空壳。 */
  const cursorSvg = `
  <svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true">
    <defs>
      <linearGradient id="gr-env" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#ffffff"/>
        <stop offset="1" stop-color="#eef3ef"/>
      </linearGradient>
    </defs>
    <g transform="rotate(-12 16 16)">
      <rect x="5" y="9" width="22" height="15" rx="2.5" fill="url(#gr-env)" stroke="#0c8459" stroke-width="1.4"/>
      <path d="M5.6 10.4 16 18.2l10.4-7.8" fill="none" stroke="#0c8459" stroke-width="1.4" stroke-linejoin="round"/>
      <circle cx="16" cy="21.4" r="2.6" fill="#0c8459"/>
      <path d="M14.9 21.4l0.9 0.9 1.9-2" fill="none" stroke="#fff" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/>
    </g>
  </svg>`;
  const ID = "gr-stage-root";
  const old = document.getElementById(ID);
  if (opt.off) {
    old?.remove();
    delete window.__grStage;
    delete window.__grStagePlace;
    return { ok: true, off: true };
  }

  const host = old || document.createElement("div");
  if (!old) {
    host.id = ID;
    /* 固定在视口上，压在最上层，但不吃任何鼠标事件 */
    host.style.cssText =
      "position:fixed;inset:0;z-index:2147483646;pointer-events:none;contain:layout style size";
    (document.body || document.documentElement).append(host);
  }
  /* 上一版可能已经创建 host、却在写 shadow DOM 前因闭包丢失而中断。重新注入时要能
     原位修复这个半挂载节点，不能因为 old 存在就永远跳过初始化。 */
  if (!host.shadowRoot) host.attachShadow({ mode: "open" });
  const root = host.shadowRoot;

  if (!root.querySelector(".say")) {
    root.innerHTML = `
      <style>
        :host { all: initial; }
        .glow {
          position: fixed; inset: 0; pointer-events: none;
          box-shadow: inset 0 0 0 2px rgba(12,132,89,.55), inset 0 0 26px 6px rgba(14,169,114,.22);
          transition: opacity .35s ease;
        }
        .chip {
          position: fixed; left: 50%; bottom: 22px; transform: translateX(-50%);
          display: flex; align-items: center; gap: 9px;
          padding: 8px 14px; border-radius: 999px;
          background: rgba(20,23,26,.92); color: #fff;
          font: 500 13px/1.4 -apple-system, system-ui, "PingFang SC", sans-serif;
          box-shadow: 0 8px 24px rgba(0,0,0,.22), 0 0 0 1px rgba(255,255,255,.06);
          white-space: nowrap;
        }
        .chip i { width: 7px; height: 7px; border-radius: 50%; background: #16bd85; animation: beat 1.6s ease-in-out infinite; }
        .cursor { position: fixed; left: 0; top: 0; width: 30px; height: 30px; transform: translate(-8px,-6px);
          filter: drop-shadow(0 2px 6px rgba(0,0,0,.25)) drop-shadow(0 0 10px rgba(14,169,114,.55));
          transition: transform .42s cubic-bezier(.22,.61,.36,1); opacity: 0; }
        .cursor.on { opacity: 1; }
        .ring { position: fixed; left: 0; top: 0; width: 22px; height: 22px; margin: -11px 0 0 -11px;
          border-radius: 50%; border: 2px solid rgba(14,169,114,.8); opacity: 0; }
        .ring.go { animation: ripple .6s ease-out; }
        .halo { position: fixed; border-radius: 8px; pointer-events: none; opacity: 0;
          box-shadow: 0 0 0 2px rgba(14,169,114,.6), 0 0 16px 2px rgba(14,169,114,.35);
          transition: all .32s cubic-bezier(.22,.61,.36,1); }
        .halo.on { opacity: 1; }
        @keyframes beat { 0%,100% { opacity: 1 } 50% { opacity: .35 } }
        @keyframes ripple { 0% { opacity: .9; transform: scale(.5) } 100% { opacity: 0; transform: scale(2.4) } }
        @media (prefers-reduced-motion: reduce) {
          .chip i, .ring.go { animation: none }
          .cursor, .halo { transition: none }
        }
      </style>
      <div class="glow"></div>
      <div class="halo"></div>
      <div class="ring"></div>
      <div class="cursor">${cursorSvg}</div>
      <div class="chip"><i></i><span class="say"></span></div>`;
  }

  /* 嵌在 iframe 里的那一份只出指针，不画绿光和标牌。
     申请表装在 iframe 里是常态（公司官网套一层 Greenhouse），而填值、选下拉那几段
     代码跑在表单自己那一帧，够不到主帧的 window.__grStage——每一帧都装，指针才动得了。
     绿光和标牌是整页一份的东西，每帧都画会叠出好几圈光、好几枚标牌。 */
  if (window.top !== window) {
    for (const sel of [".glow", ".chip"]) {
      const el = root.querySelector(sel);
      if (el) el.style.display = "none";
    }
  }

  /* 当前盯着哪一格。页面滚动、窗口改大小、网站自己重排之后都要重新贴上去——
     不跟着走的话，用户一滚页面，绿框和指针就留在原地，看着像卡住了。 */
  let watching = null;

  const say = root.querySelector(".say");
  const cursor = root.querySelector(".cursor");
  const ring = root.querySelector(".ring");
  const halo = root.querySelector(".halo");
  if (opt.label) say.textContent = opt.label;

  /* 页面里那几段注进来的代码通过它跟舞台说话。留在 window 上、用可选链调，
     所以「没装舞台」和「装了」两种情况下，填值那段代码是同一份。 */
  window.__grStage = {
    say(text) {
      say.textContent = text;
    },
    /**
     * 指针滑到这一格上，并把它框起来。
     *
     * 先把这一格滚到视野中间再定位：一张申请表往往比一屏长得多，不滚的话指针会停在
     * 视口外面，用户看到的是「绿光亮着但什么都没发生」。滚完等一帧再量位置——
     * 滚动改变的是同一套视口坐标，量早了会把指针放到旧位置上。
     */
    focus(n) {
      /* 每次都按编号重新查，不把节点存下来：申请表填一格就重画一次是常事，
         存下来的那个节点会连同它的旧位置一起留在手上，指针于是贴到一个早已不在
         那儿的框上。 */
      /* 跟扫描那边一样穿透影子根：Web Component 搭的表单，格子住在自己的影子里 */
      const find = () => {
        const escaped = CSS.escape(String(n));
        const sel = `[data-gr-obs="${escaped}"], [data-gr-apply="${escaped}"]`;
        const dig = (root, seen = new Set()) => {
          if (seen.has(root)) return null;
          seen.add(root);
          const hit = root.querySelector(sel);
          if (hit) return hit;
          for (const el of root.querySelectorAll("*")) {
            if (el.shadowRoot) {
              const deep = dig(el.shadowRoot, seen);
              if (deep) return deep;
            }
          }
          return null;
        };
        return dig(document);
      };
      const el = find();
      if (!el) return;
      const box = el.getBoundingClientRect();
      const off = box.top < 80 || box.bottom > innerHeight - 80;
      /* 用瞬时滚动，不用平滑：平滑要跑好几百毫秒，滚完之前量到的都是旧位置，指针会
         停在半路。页面瞬间到位、指针再用自己的过渡滑过去，看着反而更稳。 */
      if (off) el.scrollIntoView({ block: "center", behavior: "auto" });
      watching = n;
      const place = () => {
        if (watching !== n) return;
        const now = find();
        if (!now) return;
        const r = now.getBoundingClientRect();
        if (r.width < 1 && r.height < 1) return;
        /* 万一还是落在视口外（页面不让滚、或者在一个自己滚的容器里），把指针夹回来，
           宁可指得不那么准，也别让它消失在屏幕外面 */
        const x = Math.max(12, Math.min(innerWidth - 40, r.left + Math.min(r.width - 8, 26)));
        const y = Math.max(12, Math.min(innerHeight - 40, r.top + r.height / 2));
        cursor.classList.add("on");
        cursor.style.transform = `translate(${x}px, ${y}px)`;
        halo.classList.add("on");
        halo.style.left = `${r.left - 4}px`;
        halo.style.top = `${r.top - 4}px`;
        halo.style.width = `${r.width + 8}px`;
        halo.style.height = `${r.height + 8}px`;
      };
      /* 滚动与改大小的监听器调的就是这一个。它是 focus 的局部函数，只能这样递出去；
         不递的话监听器手上永远是 undefined，用户一滚页面绿框就留在原地。 */
      window.__grStagePlace = place;
      place();
      /* 平滑滚动要跑几百毫秒，滚完之前量到的还是旧位置。补几次，滚到哪儿指针跟到哪儿；
         浏览器支持 scrollend 的话再补一次收尾。一次定死会把指针留在半路上。 */
      /* 有些站点自己还会再滚一下（把标签滚进视野、粘顶栏让位），补两次收尾 */
      if (off) for (const ms of [120, 400]) setTimeout(place, ms);
    },
    /** 点了一下：在指针处打一圈涟漪 */
    pulse() {
      const m = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)/.exec(cursor.style.transform || "");
      if (!m) return;
      ring.style.left = `${Number(m[1])}px`;
      ring.style.top = `${Number(m[2])}px`;
      ring.classList.remove("go");
      void ring.offsetWidth; // 重新触发动画
      ring.classList.add("go");
    },
    done(text) {
      say.textContent = text || say.textContent;
      watching = null;
      /* 跟随一起停掉：不停的话收摊之后用户一滚页面，绿框和指针会自己贴回来 */
      delete window.__grStagePlace;
      halo.classList.remove("on");
      cursor.classList.remove("on");
    },
  };

  if (!old) {
    /* 只挂一次。被动监听，不拦任何滚动 */
    const follow = () => window.__grStagePlace?.();
    addEventListener("scroll", follow, { passive: true, capture: true });
    addEventListener("resize", follow, { passive: true });
  }

  return { ok: true, label: say.textContent };
}
