import {
  type PdfFontResolver,
  renderedPdfText,
  type PdfFontAsset,
} from "./resume-pdf-fonts";

export const PDF_PT = 72 / 96;
const MM = 96 / 25.4;
const LINK_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);
const HREF_MAX = 2000;

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface CssColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface TextRun {
  text: string;
  x: number;
  baseline: number;
  width: number;
  size: number;
  color: CssColor;
  opacity: number;
  fontWeight: number;
  features: string[];
  letterSpacing: number;
  italic: boolean;
  underline: boolean;
  asset: PdfFontAsset;
}

export interface LinkArea {
  href: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface RectPaint {
  layer?: "background" | "content";
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
  fill?: CssColor;
  border?: CssColor;
  borderWidth: number;
  opacity: number;
  sides?: {
    top?: { color: CssColor; width: number };
    right?: { color: CssColor; width: number };
    bottom?: { color: CssColor; width: number };
    left?: { color: CssColor; width: number };
  };
}

export interface EllipsePaint {
  x: number;
  y: number;
  width: number;
  height: number;
  fill: CssColor;
  opacity: number;
}

export interface ImagePaint {
  element?: HTMLImageElement;
  src?: string;
  text?: {
    value: string;
    family: string;
    size: number;
    weight: number;
    letterSpacing: number;
    color: CssColor;
  };
  layer: "background" | "watermark" | "content";
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
  opacity: number;
  fit: "fill" | "cover" | "contain";
}

export interface PageSnapshot {
  ptW: number;
  ptH: number;
  runs: TextRun[];
  links: LinkArea[];
  rects: RectPaint[];
  ellipses: EllipsePaint[];
  images: ImagePaint[];
}

function toBox(rect: DOMRect): Box {
  return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
}

export function paperBox(el: HTMLElement): { w: number; h: number } {
  const cs = getComputedStyle(el);
  const w = parseFloat(cs.getPropertyValue("--sh-w"));
  const h = parseFloat(cs.getPropertyValue("--sh-h"));
  return { w: w > 0 ? w : el.offsetWidth, h: h > 0 ? h : el.offsetHeight };
}

function pageFrame(page: HTMLElement, paper: { w: number; h: number }): { box: Box; k: number } | null {
  const rect = page.getBoundingClientRect();
  const k = paper.w > 0 ? rect.width / paper.w : 1;
  return k > 0 ? { box: toBox(rect), k } : null;
}

function clipBox(el: Element, page: HTMLElement, pageBox: Box, cache: Map<Element, Box>): Box {
  const cached = cache.get(el);
  if (cached) return cached;
  const parent = el === page ? null : el.parentElement;
  let box = parent && page.contains(parent) ? clipBox(parent, page, pageBox, cache) : pageBox;
  const cs = getComputedStyle(el);
  if (cs.overflowX !== "visible" || cs.overflowY !== "visible") {
    const r = el.getBoundingClientRect();
    box = {
      left: Math.max(box.left, r.left),
      right: Math.min(box.right, r.right),
      top: Math.max(box.top, r.top),
      bottom: Math.min(box.bottom, r.bottom),
    };
  }
  cache.set(el, box);
  return box;
}

function visibleStyle(cs: CSSStyleDeclaration): boolean {
  return cs.display !== "none" && cs.visibility === "visible" && Number(cs.opacity || 1) > 0;
}

function opacityOf(el: Element, page: HTMLElement): number {
  let value = 1;
  for (let cur: Element | null = el; cur; cur = cur === page ? null : cur.parentElement) {
    const n = Number(getComputedStyle(cur).opacity || 1);
    if (Number.isFinite(n)) value *= n;
  }
  return Math.max(0, Math.min(1, value));
}

export function parseCssColor(value: string): CssColor | null {
  const v = value.trim().toLowerCase();
  if (!v || v === "transparent") return null;
  const rgbMatch = v.match(/^rgba?\((.+)\)$/);
  if (rgbMatch) {
    const body = rgbMatch[1].replace(/,/g, " ").replace(/\//g, " ").split(/\s+/).filter(Boolean);
    if (body.length >= 3) {
      const channel = (raw: string) => (raw.endsWith("%") ? (parseFloat(raw) / 100) * 255 : parseFloat(raw));
      const alpha = body[3] ? (body[3].endsWith("%") ? parseFloat(body[3]) / 100 : parseFloat(body[3])) : 1;
      return {
        r: Math.max(0, Math.min(255, channel(body[0]))) / 255,
        g: Math.max(0, Math.min(255, channel(body[1]))) / 255,
        b: Math.max(0, Math.min(255, channel(body[2]))) / 255,
        a: Math.max(0, Math.min(1, Number.isFinite(alpha) ? alpha : 1)),
      };
    }
  }
  const colorMatch = v.match(/^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\)$/);
  if (colorMatch) {
    return { r: Number(colorMatch[1]), g: Number(colorMatch[2]), b: Number(colorMatch[3]), a: colorMatch[4] ? Number(colorMatch[4]) : 1 };
  }
  const hex = v.match(/^#([0-9a-f]{3,8})$/i)?.[1];
  if (!hex) return null;
  const full = hex.length <= 4 ? [...hex].map((x) => x + x).join("") : hex;
  return {
    r: parseInt(full.slice(0, 2), 16) / 255,
    g: parseInt(full.slice(2, 4), 16) / 255,
    b: parseInt(full.slice(4, 6), 16) / 255,
    a: full.length >= 8 ? parseInt(full.slice(6, 8), 16) / 255 : 1,
  };
}

function weightOf(cs: CSSStyleDeclaration): number {
  const n = Number.parseInt(cs.fontWeight, 10);
  return Number.isFinite(n) ? n : cs.fontWeight === "bold" ? 700 : 400;
}

function inside(rect: DOMRect, visible: Box): boolean {
  const cx = (rect.left + rect.right) / 2;
  const cy = (rect.top + rect.bottom) / 2;
  return cx >= visible.left && cx <= visible.right && cy >= visible.top && cy <= visible.bottom;
}

/** Generated list numbers and attribute dots share the first text line's baseline. */
function collectGeneratedText(page: HTMLElement, paper: { w: number; h: number }, resolvePdfFontAsset: PdfFontResolver): TextRun[] {
  const frame = pageFrame(page, paper);
  if (!frame) return [];
  const { box, k } = frame;
  const canvas = document.createElement("canvas");
  canvas.lang = page.closest<HTMLElement>("[lang]")?.lang || document.documentElement.lang || "und";
  const metrics = canvas.getContext("2d");
  if (!metrics) throw new Error("font metrics unavailable");
  const out: TextRun[] = [];
  for (const el of page.querySelectorAll<HTMLElement>(".rl-ol[data-no], .sheet-attrs.is-dot .sheet-attr")) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let first: Text | null = null;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.textContent?.trim()) { first = node as Text; break; }
    }
    if (!first || !first.parentElement) continue;
    const range = document.createRange();
    const start = first.data.search(/\S/);
    range.setStart(first, start); range.setEnd(first, start + 1);
    const textRect = range.getBoundingClientRect();
    if (!inside(textRect, box)) continue;
    const textStyle = getComputedStyle(first.parentElement);
    metrics.font = `${textStyle.fontStyle} ${weightOf(textStyle)} ${textStyle.fontSize} ${textStyle.fontFamily}`;
    const firstShift = parseFloat(first.parentElement.closest<HTMLElement>(".sheet-latin")?.style.getPropertyValue("--sh-latin-shift") ?? "") || 0;
    const numberShift = el.classList.contains("rl-ol") ? parseFloat(getComputedStyle(el).getPropertyValue("--sh-number-shift")) || 0 : 0;
    const baseline = (textRect.bottom - box.top) / k - metrics.measureText("Hg").fontBoundingBoxDescent - firstShift + numberShift;
    const cs = getComputedStyle(el, "::before");
    const text = el.dataset.no ?? "·";
    const weight = weightOf(cs);
    const italic = /italic|oblique/.test(cs.fontStyle);
    const asset = resolvePdfFontAsset(text.codePointAt(0)!, cs.fontFamily, weight, italic);
    const color = parseCssColor(cs.color);
    if (!color) continue;
    const size = parseFloat(cs.fontSize);
    const features = cs.fontVariantNumeric.includes("tabular-nums") ? ["tnum"] : [];
    const letterSpacing = parseFloat(cs.letterSpacing) || 0;
    const width = asset.font.layout(text, features).advanceWidth / asset.font.unitsPerEm * size * asset.adjust + [...text].length * letterSpacing;
    const r = el.getBoundingClientRect();
    let x = (r.left - box.left) / k;
    if (cs.position === "absolute") x += parseFloat(cs.left) || 0;
    const available = parseFloat(cs.width) || width;
    if (cs.textAlign === "right") x += available - width;
    else if (cs.textAlign === "center") x += (available - width) / 2;
    out.push({ text, x, baseline, width, size, color, opacity: opacityOf(el, page), fontWeight: weight,
      features, letterSpacing, italic, underline: false, asset });
  }
  return out;
}

function collectText(page: HTMLElement, paper: { w: number; h: number }, resolvePdfFontAsset: PdfFontResolver): TextRun[] {
  const frame = pageFrame(page, paper);
  if (!frame) return [];
  const { box, k } = frame;
  const clips = new Map<Element, Box>();
  const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  const canvas = document.createElement("canvas");
  canvas.lang = page.closest<HTMLElement>("[lang]")?.lang || document.documentElement.lang || "und";
  const metrics = canvas.getContext("2d");
  if (!metrics) throw new Error("font metrics unavailable");
  const descents = new Map<string, number>();
  const out: TextRun[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    const value = text.nodeValue ?? "";
    if (!value || !value.trim()) continue;
    const parent = text.parentElement;
    if (!parent || parent.closest("[data-watermark]")) continue;
    const cs = getComputedStyle(parent);
    if (!visibleStyle(cs)) continue;
    const size = parseFloat(cs.fontSize);
    const color = parseCssColor(cs.color);
    if (!(size > 0) || !color || color.a <= 0) continue;
    const visible = clipBox(parent, page, box, clips);
    const weight = weightOf(cs);
    const italic = /italic|oblique/.test(cs.fontStyle);
    // Text decorations propagate through inline descendants without being inherited.
    let underline = false;
    for (let el: HTMLElement | null = parent; el && page.contains(el); el = el.parentElement) {
      const style = getComputedStyle(el);
      if (style.textDecorationLine.includes("underline")) { underline = true; break; }
    }
    const fontKey = `${cs.fontStyle} ${weight} ${size}px ${cs.fontFamily}`;
    let descent = descents.get(fontKey);
    if (descent === undefined) {
      metrics.font = fontKey;
      descent = metrics.measureText("Hg").fontBoundingBoxDescent;
      descents.set(fontKey, descent);
    }
    const opacity = opacityOf(parent, page);
    metrics.font = fontKey;
    const letterSpacing = parseFloat(cs.letterSpacing) || 0;
    const features = cs.fontVariantNumeric.includes("tabular-nums") ? ["tnum"] : [];
    let current: TextRun | null = null;
    let lastSpaceRight = -Infinity;
    for (let i = 0; i < value.length; ) {
      const cp = value.codePointAt(i) ?? 0;
      const step = cp > 0xffff ? 2 : 1;
      const raw = value.slice(i, i + step);
      range.setStart(text, i);
      range.setEnd(text, i + step);
      i += step;
      const rect = range.getBoundingClientRect();
      if (!(rect.width > 0) || !(rect.height > 0) || !inside(rect, visible)) continue;
      const ch = renderedPdfText(raw === "\u00a0" ? " " : raw, cs);
      if (/\s/.test(ch) && rect.right <= lastSpaceRight + 0.1) continue;
      if (/\s/.test(ch)) lastSpaceRight = rect.right;
      const asset = resolvePdfFontAsset(ch.codePointAt(0)!, cs.fontFamily, weight, italic);
      if (!asset) continue;
      const x = (rect.left - box.left) / k;
      const right = (rect.right - box.left) / k;
      const baseline = (rect.bottom - box.top) / k - descent;
      // Keep ligatures/kerning within naturally spaced runs. Justified gaps are
      // represented by separate DOM positions, never by stretching glyphs.
      const candidate = current ? current.text + ch : ch;
      const naturalWidth = (features.length
        ? asset.font.layout(candidate, features).advanceWidth / asset.font.unitsPerEm * size * asset.adjust
        : metrics.measureText(candidate).width) + [...candidate].length * letterSpacing;
      const compatible = current && current.asset.id === asset.id && Math.abs(current.baseline - baseline) < 0.8 && Math.abs(current.x + current.width - x) < 1.6
        && Math.abs(right - current.x - naturalWidth) < 0.5;
      if (compatible && current) {
        current.text += ch;
        current.width = Math.max(current.width, right - current.x);
      } else {
        if (current) out.push(current);
        current = { text: ch, x, baseline, width: right - x, size, color, opacity, fontWeight: weight, features, letterSpacing: parseFloat(cs.letterSpacing) || 0, italic, underline, asset };
      }
    }
    if (current) out.push(current);
  }
  out.push(...collectGeneratedText(page, paper, resolvePdfFontAsset));
  out.sort((a, b) => (Math.abs(a.baseline - b.baseline) > Math.min(a.size, b.size) * 0.4 ? a.baseline - b.baseline : a.x - b.x));
  return out;
}

function collectLinks(page: HTMLElement, paper: { w: number; h: number }): LinkArea[] {
  const frame = pageFrame(page, paper);
  if (!frame) return [];
  const { box, k } = frame;
  const out: LinkArea[] = [];
  const clips = new Map<Element, Box>();
  for (const el of page.querySelectorAll<HTMLAnchorElement>("a[href]")) {
    if (!LINK_PROTOCOLS.has(el.protocol) || !el.href || el.href.length > HREF_MAX) continue;
    if (!visibleStyle(getComputedStyle(el))) continue;
    const visible = clipBox(el, page, box, clips);
    for (const rect of el.getClientRects()) {
      const left = Math.max(rect.left, visible.left);
      const right = Math.min(rect.right, visible.right);
      const top = Math.max(rect.top, visible.top);
      const bottom = Math.min(rect.bottom, visible.bottom);
      if (right - left < 0.5 || bottom - top < 0.5) continue;
      out.push({ href: el.href, left: (left - box.left) / k, top: (top - box.top) / k, right: (right - box.left) / k, bottom: Math.min((bottom - box.top) / k + 1, paper.h) });
    }
  }
  return out;
}

function borderSide(cs: CSSStyleDeclaration, side: "Top" | "Right" | "Bottom" | "Left") {
  const width = parseFloat(cs[`border${side}Width` as keyof CSSStyleDeclaration] as string);
  const style = cs[`border${side}Style` as keyof CSSStyleDeclaration] as string;
  const color = parseCssColor(cs[`border${side}Color` as keyof CSSStyleDeclaration] as string);
  return width > 0 && style !== "none" && color && color.a > 0 ? { width, color } : undefined;
}

function collectPaint(page: HTMLElement, paper: { w: number; h: number }) {
  const frame = pageFrame(page, paper);
  if (!frame) return { rects: [] as RectPaint[], ellipses: [] as EllipsePaint[], images: [] as ImagePaint[] };
  const { box, k } = frame;
  const rects: RectPaint[] = [];
  const ellipses: EllipsePaint[] = [];
  const images: ImagePaint[] = [];
  for (const el of [page, ...page.querySelectorAll<HTMLElement>("*")]) {
    const cs = getComputedStyle(el);
    if (!visibleStyle(cs)) continue;
    const r = el.getBoundingClientRect();
    if (!(r.width > 0) || !(r.height > 0) || !inside(r, box)) continue;
    const x = (r.left - box.left) / k;
    const y = (r.top - box.top) / k;
    const width = r.width / k;
    const height = r.height / k;
    const radius = Math.max(0, Math.min(parseFloat(cs.borderTopLeftRadius) || 0, width / 2, height / 2));
    const opacity = opacityOf(el, page);
    if (el instanceof HTMLImageElement) {
      images.push({
        element: el,
        layer: el.closest("[data-watermark]") ? "watermark" : "content",
        x,
        y,
        width,
        height,
        radius,
        opacity,
        fit: cs.objectFit === "cover" ? "cover" : cs.objectFit === "contain" ? "contain" : "fill",
      });
      continue;
    }
    if (el.classList.contains("sheet-watermark-status")) {
      const color = parseCssColor(cs.color);
      const value = el.textContent ?? "";
      if (color) {
        images.push({
          text: {
            value,
            family: cs.fontFamily,
            size: parseFloat(cs.fontSize),
            weight: weightOf(cs),
            letterSpacing: parseFloat(cs.letterSpacing) || 0,
            color,
          },
          layer: "watermark",
          x,
          y,
          width,
          height,
          radius: 0,
          opacity,
          fit: "fill",
        });
      }
      continue;
    }
    const fill = parseCssColor(cs.backgroundColor) ?? undefined;
    const top = borderSide(cs, "Top");
    const right = borderSide(cs, "Right");
    const bottom = borderSide(cs, "Bottom");
    const left = borderSide(cs, "Left");
    const same = top && right && bottom && left && [right, bottom, left].every((s) => Math.abs(s.width - top.width) < 0.05 && s.color.r === top.color.r && s.color.g === top.color.g && s.color.b === top.color.b);
    if ((fill && fill.a > 0) || top || right || bottom || left) {
      rects.push({ layer: el === page ? "background" : "content", x, y, width, height, radius, fill: fill?.a ? fill : undefined, border: same ? top.color : undefined, borderWidth: same ? top.width : 0, opacity, sides: same ? undefined : { top, right, bottom, left } });
    }
    if (el === page) {
      const match = cs.backgroundImage.match(/url\(["']?([^"')]+)["']?\)/);
      if (match?.[1]) images.push({ src: match[1], layer: "background", x: 0, y: 0, width: paper.w, height: paper.h, radius: 0, opacity, fit: "fill" });
    }
  }
  const bullets = [".sheet-bullets li:not(.rl-none):not(.rl-ol):not(.rl-mid):not(.rl-end)", ".sheet-loose p.rl-ul", ".sheet-skillcols li"].join(",");
  for (const el of page.querySelectorAll<HTMLElement>(bullets)) {
    const r = el.getBoundingClientRect();
    if (!inside(r, box)) continue;
    // 标点尺寸和缩进沿用当前模板，英文商务的小圆点不能退回通用模板的大圆点。
    const marker = getComputedStyle(el, "::before");
    const width = parseFloat(marker.width) || 1.1 * MM;
    const height = parseFloat(marker.height) || width;
    const x = (r.left - box.left) / k + (parseFloat(marker.left) || 0);
    const y = (r.top - box.top) / k + (parseFloat(marker.top) || 0);
    const fill = parseCssColor(marker.backgroundColor) ?? parseCssColor("#6b7280");
    if (fill) ellipses.push({ x, y, width, height, fill, opacity: opacityOf(el, page) });
  }
  for (const title of page.querySelectorAll<HTMLElement>(".te-short .sheet-sec-t")) {
    const r = title.getBoundingClientRect();
    const fill = parseCssColor(getComputedStyle(title).color) ?? parseCssColor("#16181a");
    if (!fill || !inside(r, box)) continue;
    const centered = title.closest(".tf-center") !== null;
    rects.push({ x: (r.left - box.left) / k + (centered ? (r.width / k - 8 * MM) / 2 : 0), y: (r.bottom - box.top) / k - 0.8, width: 8 * MM, height: (0.8 * 96) / 72, radius: 0, fill, borderWidth: 0, opacity: opacityOf(title, page) });
  }
  for (const title of page.querySelectorAll<HTMLElement>(".te-sides .sheet-sec-t")) {
    const outer = title.getBoundingClientRect();
    if (!inside(outer, box)) continue;
    const textNode = title.querySelector<HTMLElement>(".sheet-sec-title-text");
    const text = textNode?.getBoundingClientRect();
    const rules = [...title.querySelectorAll<SVGElement>(".sheet-sec-rule")];
    const rule = rules[0];
    const ruleLine = rule?.querySelector<SVGLineElement>("line");
    const ruleStyle = rule ? getComputedStyle(rule) : null;
    const lineStyle = ruleLine ? getComputedStyle(ruleLine) : null;
    const fill = parseCssColor(ruleStyle?.color ?? "") ?? parseCssColor(getComputedStyle(title).color) ?? parseCssColor("#16181a");
    if (!fill || !text || !(text.width > 0)) continue;
    /* 预览用标题左右两段 SVG 线。这里直接沿用两段 SVG 的颜色、描边与实际边界，
       避免手算标题间距，也避免浏览器预览与矢量 PDF 分叉。 */
    const lineHeight = Math.max(0.5, parseFloat(lineStyle?.strokeWidth ?? "") || (0.6 * 96) / 72);
    for (const ruleNode of rules) {
      const rr = ruleNode.getBoundingClientRect();
      if (!inside(rr, box) || !(rr.width > 0)) continue;
      const lineY = (rr.top + rr.height / 2 - box.top) / k - lineHeight / 2;
      rects.push({
        x: (rr.left - box.left) / k,
        y: lineY,
        width: rr.width / k,
        height: lineHeight,
        radius: 0,
        fill,
        borderWidth: 0,
        opacity: opacityOf(title, page),
      });
    }
  }
  return { rects, ellipses, images };
}

export function snapshotPage(page: HTMLElement, resolvePdfFontAsset: PdfFontResolver): PageSnapshot {
  const paper = paperBox(page);
  return { ptW: paper.w * PDF_PT, ptH: paper.h * PDF_PT, runs: collectText(page, paper, resolvePdfFontAsset), links: collectLinks(page, paper), ...collectPaint(page, paper) };
}
