/* ============================================================================
   Greenroom 助手 · 网页与扩展之间的桥
   ----------------------------------------------------------------------------
   只注入到 Greenroom 自己的页面上（域名写在 manifest 的 content_scripts 里）。
   做两件事：告诉页面「扩展装了、版本是几」，以及把页面的请求转给后台、把结果送回去。

   为什么不用「页面直接给扩展发消息」那种写法：那要求页面里写死扩展 ID，而 ID 是打包
   时生成的，自己装一份、改一版都会变，写死等于第二天就失效。这里反过来——扩展主动
   在页面上留一个记号（html 上的 data-gr-ext）和一个消息通道，页面不需要知道扩展 ID。

   通道上收紧三处：
   · 只认自己这一层窗口发来的消息（event.source === window），别的框架发的不理。
   · 只认带 __grext: "req" 记号的消息，且命令名必须是后台白名单里的。
   · 结果只回给同一个页面，不广播、不转发到别处。
   ============================================================================ */

(() => {
  const MARK = "grExt";
  const version = chrome.runtime.getManifest().version;

  /* 留记号：页面据此知道扩展在。document_start 就跑，页面脚本一起来就能读到 */
  const mark = () => {
    const el = document.documentElement;
    if (el && el.dataset[MARK] !== version) {
      el.dataset[MARK] = version;
      window.dispatchEvent(new CustomEvent("gr-ext-ready", { detail: { version } }));
    }
  };
  mark();
  document.addEventListener("DOMContentLoaded", mark, { once: true });

  window.addEventListener("message", (e) => {
    if (e.source !== window) return;
    const m = e.data;
    if (!m || m.__grext !== "req" || typeof m.cmd !== "string" || !m.id) return;

    chrome.runtime.sendMessage({ cmd: m.cmd, args: m.args || {} }, (res) => {
      const err = chrome.runtime.lastError;
      window.postMessage(
        {
          __grext: "res",
          id: m.id,
          ok: !err && res?.ok === true,
          data: res?.data,
          error: err ? err.message : res?.error || "",
        },
        window.location.origin
      );
    });
  });
})();
