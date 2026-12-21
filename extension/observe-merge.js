/* 把各 iframe 的 pageObserve 结果合成一份标签页观察。
 * 保持纯函数，后台只负责注入与存储；测试可以直接走与生产相同的合并逻辑。 */
export function mergeObservationFrames(input, max = 1000) {
  const frames = [...(Array.isArray(input) ? input : [])].sort(
    (a, b) =>
      (b?.result?.fillable || 0) - (a?.result?.fillable || 0) ||
      (b?.result?.items?.length || 0) - (a?.result?.items?.length || 0)
  );
  const map = [];
  const items = [];
  const notice = new Set();
  let fallbackUrl = "";
  let fallbackTitle = "";
  let fillable = 0;
  let login = false;
  let truncated = false;
  let candidates = 0;

  for (const frame of frames) {
    const result = frame?.result || {};
    for (const kind of result.notice || []) notice.add(kind);
    fillable += Number(result.fillable) || 0;
    candidates += Number(result.candidates) || Number(result.items?.length) || 0;
    truncated = truncated || result.truncated === true;
    login = login || result.login === true;
    if (!fallbackUrl && (result.fillable || result.items?.length)) {
      fallbackUrl = result.url || "";
      fallbackTitle = result.title || "";
    }
    for (const item of result.items || []) {
      if (map.length >= max) break;
      map.push({ frameId: frame.frameId, local: item.n, risk: typeof item.risk === "string" ? item.risk : "" });
      items.push({ ...item, n: map.length - 1 });
    }
  }

  const main = frames.find((frame) => frame.frameId === 0);
  const longest = frames.slice().sort((a, b) => (b?.result?.text?.length || 0) - (a?.result?.text?.length || 0))[0];
  const text = main?.result?.text || longest?.result?.text || "";
  return {
    map,
    observation: {
      /* 浏览器标签页真正导航的是顶层 frame。申请表通常在控件更多的 iframe 里，若拿
         那个 iframe 的稳定 URL 当整页 URL，顶层从岗位详情跳到 /apply 也会被误判成
         “页面没有变化”。字段仍按所有 frame 合并；只有页面身份以顶层为准。极少数
         注入拿不到 frame 0 时，再退回有交互内容的 frame。 */
      url: main?.result?.url || fallbackUrl || frames[0]?.result?.url || "",
      title: main?.result?.title || fallbackTitle || frames[0]?.result?.title || "",
      items,
      fillable,
      truncated: truncated || candidates > max,
      observed: items.length,
      candidates,
      notice: [...notice],
      login,
      text,
    },
  };
}
