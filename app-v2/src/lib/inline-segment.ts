/* ============================================================================
   行内记号分词
   ----------------------------------------------------------------------------
   把一行正文切成 纯文字 / 加粗 / 行内代码 / 链接 四种片段。Markdown 与 Prose 都用
   这一份，两处的加粗规则与链接规则不该有两种。

   不放在组件里的原因：这是全仓最容易出边界错的一段（网址吃标点、代码里的网址被
   当链接、加粗里的网址认不出来），必须能单测。组件一旦引进 React，验收就要靠起
   浏览器，而这些边界用不着浏览器。scripts/check-linkify.mjs 直接打包这个文件。

   谁先谁后由「谁在更前面」决定，不额外排优先级：反引号在网址之前打开，所以
   `https://example.com` 整段落进代码，网址那一支根本轮不到它。这是自然结果，
   不是特例。
   ============================================================================ */

import { findLinks, type Link } from "./linkify";

export type Seg =
  | { t: "text"; s: string }
  | { t: "code"; s: string }
  /** 加粗内部还要再分一次（**https://x.com** 里的网址也该是链接） */
  | { t: "bold"; kids: Seg[] }
  | { t: "link"; link: Link };

/** 加粗套加粗的深度上限。正文里不会有第三层，给个数字是为了不让畸形输入把栈打穿。 */
const MAX_DEPTH = 3;

/* 每次调用现建一个，不共用模块级常量。带 g 的正则把 lastIndex 存在自己身上，而这个
   函数会递归（加粗内部再分一次）——共用一个的话内层跑完把 lastIndex 归零，外层下一轮
   又从头匹配同一处加粗，死循环把内存撑爆。 */
const markRe = () => /\*\*(.+?)\*\*|`([^`]+?)`/g;

/**
 * 切一行。
 *
 * incomplete 为真时贴着文末的那一处网址不算链接——流式输出时最后几个字符还在长，
 * 「https://exa」会先闪成链接再变成别的。
 */
export function segment(text: string, incomplete = false, depth = 0): Seg[] {
  const out: Seg[] = [];
  const mark = markRe();
  let last = 0;
  let m: RegExpExecArray | null;

  const plain = (s: string, tailIncomplete: boolean) => {
    if (!s) return;
    let at = 0;
    for (const link of findLinks(s, tailIncomplete)) {
      if (link.start > at) out.push({ t: "text", s: s.slice(at, link.start) });
      out.push({ t: "link", link });
      at = link.end;
    }
    if (at < s.length) out.push({ t: "text", s: s.slice(at) });
  };

  while ((m = mark.exec(text))) {
    plain(text.slice(last, m.index), false);
    if (m[1] !== undefined) {
      out.push({
        t: "bold",
        kids: depth < MAX_DEPTH ? segment(m[1], false, depth + 1) : [{ t: "text", s: m[1] }],
      });
    } else {
      out.push({ t: "code", s: m[2] });
    }
    last = m.index + m[0].length;
  }
  /* 只有整行最后那一段才可能贴着文末 */
  plain(text.slice(last), incomplete);
  return out;
}
