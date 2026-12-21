/* ============================================================================
   把排版稿存成图片
   ----------------------------------------------------------------------------
   PDF 是投递用的，PNG 是发出去看的——微信里发一张图对方不用下载就能读，
   这是中文求职里真实存在的一步。超级简历的下载菜单里也只有 PDF 和 PNG 两项。

   为什么敢用 html-to-image：它把 DOM 塞进 SVG 的 foreignObject 再画到 canvas，
   中文 webfont 要内联进去才不会缺字。我们的思源宋体是 101 个按字符区间切开的
   woff2 分片，这一步是真有可能出洞的，所以先验过才落地：794×1123 的一页，
   pixelRatio 2 下 284 毫秒、227 KB，汉字一个不缺，字体解析到 Noto Serif SC。

   一页一张。多页简历发出去本来就是几张图，拼成一张长图既不像纸也不好读。

   缩放要按掉：屏幕上那张纸是 transform: scale() 缩过的，直接抓会连缩放一起抓下来。
   传 width/height 用元素自己的布局尺寸（未缩放的 794×1123），再把 transform 覆盖掉。
   ============================================================================ */

/** 每一页的选择器。分页结构见 components/ResumeSheet.tsx */
const PAGE = ".sheet.is-page";

export type PngError = "empty" | "render";

export class SheetPngError extends Error {
  constructor(public kind: PngError) {
    super(kind);
  }
}

function saveBlob(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name.replace(/[/\\:*?"<>|]/g, "-");
  a.click();
  /* 立刻撤销会让 Safari 拿不到内容，下一帧再撤 */
  requestAnimationFrame(() => URL.revokeObjectURL(url));
}

/**
 * 一页画成一张图。
 *
 * 单独导出是为了让验收脚本能直接量这一步的产物（墨迹像素够不够，说明汉字有没有
 * 画出来）——中文分片字体这一关必须每次构建都验，不能靠上一次跑通了就算数。
 */
export async function renderPageBlob(el: HTMLElement, pixelRatio = 2): Promise<Blob> {
  /* 字体没加载完就画，画出来是回退字体 */
  await document.fonts?.ready;
  const { toBlob, toPng } = await import("html-to-image");
  const options = {
    width: el.offsetWidth,
    height: el.offsetHeight,
    pixelRatio,
    backgroundColor: "#ffffff",
    style: { transform: "none", margin: "0", boxShadow: "none" },
  };
  const blob = await toBlob(el, options);
  if (blob) return blob;

  /* Chromium 在较大的 foreignObject + 分片中文字体组合下，偶尔会让
     canvas.toBlob 回调拿到 null；同一张画布的 data URL 路径仍可正常生成。
     导出不能因此变成一次无提示的空操作，所以用 PNG data URL 做等价兜底。 */
  const dataUrl = await toPng(el, options);
  const fallback = await (await fetch(dataUrl)).blob();
  if (!fallback.size) throw new SheetPngError("render");
  return fallback;
}

/**
 * 同一页画成 SVG。只给验收脚本用：中文分片字体有没有被内联进去，查这一份最直接，
 * 不必从像素反推。产物很大（101 片字体全内联，约 8 MB），不走用户路径。
 */
export async function renderPageSvg(el: HTMLElement): Promise<string> {
  await document.fonts?.ready;
  const { toSvg } = await import("html-to-image");
  const url = await toSvg(el, { width: el.offsetWidth, height: el.offsetHeight, style: { transform: "none" } });
  return decodeURIComponent(url.slice(url.indexOf(",") + 1));
}

/**
 * 把 root 里的每一页存成一张 PNG。
 *
 * @param root 装着若干 `.sheet.is-page` 的容器
 * @param base 文件名前缀，多页时后面接页码
 * @returns 存了几张
 */
export async function downloadSheetPng(root: ParentNode, base: string): Promise<number> {
  /* 分页依赖真实字体尺寸。先等字体，再给 ResizeObserver / React 两帧把最终页数落到
     DOM；否则首次进入工作室立刻导出时，可能只收走字体稳定前的临时分页。 */
  await document.fonts?.ready;
  await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  /* 打印用的那一份挂在 body 上、屏幕上是 display:none（见 sheet.css 的 .print-root），
     它的每一页量出来都是 0×0，画出来是一张空白。所以只收屏幕上真的排出来的那几页。 */
  const pages = [...root.querySelectorAll<HTMLElement>(PAGE)].filter((el) => el.offsetWidth > 0);
  if (!pages.length) throw new SheetPngError("empty");
  let n = 0;
  for (const [i, el] of pages.entries()) {
    const blob = await renderPageBlob(el);
    saveBlob(pages.length > 1 ? `${base}-${i + 1}.png` : `${base}.png`, blob);
    n++;
  }
  return n;
}
