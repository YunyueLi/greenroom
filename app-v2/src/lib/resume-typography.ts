const HAN_REFERENCE = "国田中";
const LATIN_REFERENCE = "H0123456789";

/** Optical offsets use one reference per font, never the bounds of each word. */
export function alignResumeTypography(root: HTMLElement): void {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) return;
  const cache = new Map<string, { descent: number; center: number; latinShift: number }>();
  const metrics = (el: Element, chinese: boolean) => {
    const cs = getComputedStyle(el);
    const font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const key = `${chinese}:${font}`;
    let result = cache.get(key);
    if (!result) {
      canvas.lang = chinese ? "zh-CN" : "en-US";
      context.font = font;
      const han = context.measureText(chinese ? HAN_REFERENCE : "Hx");
      const latin = context.measureText(LATIN_REFERENCE);
      const center = (han.actualBoundingBoxDescent - han.actualBoundingBoxAscent) / 2;
      const latinCenter = (latin.actualBoundingBoxDescent - latin.actualBoundingBoxAscent) / 2;
      const limit = parseFloat(cs.fontSize) * 0.15;
      result = { descent: context.measureText("Hg").fontBoundingBoxDescent, center,
        latinShift: chinese ? Math.max(-limit, Math.min(limit, center - latinCenter)) : 0 };
      cache.set(key, result);
    }
    return result;
  };
  const firstText = (el: Element): { node: Text; rect: DOMRect } | null => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const start = node.textContent?.search(/\S/) ?? -1;
      if (start < 0) continue;
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, start + 1);
      const rect = range.getBoundingClientRect();
      if (rect.height > 0) return { node: node as Text, rect };
    }
    return null;
  };
  const sheets = root.matches(".sheet") ? [root] : [...root.querySelectorAll<HTMLElement>(".sheet")];
  for (const sheet of sheets) {
    const chinese = sheet.lang === "zh-CN";
    const width = parseFloat(getComputedStyle(sheet).width);
    const scale = sheet.getBoundingClientRect().width / width;
    if (!(scale > 0)) continue;
    for (const span of sheet.querySelectorAll<HTMLElement>(".sheet-latin")) {
      const excluded = span.closest(".sheet-school-tag, .sheet-attrs.is-tag, .sheet-attrs.is-box");
      span.style.setProperty("--sh-latin-shift", `${excluded ? 0 : metrics(span, chinese).latinShift}px`);
    }
    for (const item of sheet.querySelectorAll<HTMLElement>(".sheet-bullets li, .sheet-loose p.rl-ul, .sheet-loose p.rl-ol, .sheet-skillcols li")) {
      const first = firstText(item);
      const parent = first?.node.parentElement;
      if (!first || !parent) continue;
      const m = metrics(parent, chinese);
      const shift = parent.closest<HTMLElement>(".sheet-latin")?.style.getPropertyValue("--sh-latin-shift");
      const baseline = (first.rect.bottom - item.getBoundingClientRect().top) / scale - m.descent - (parseFloat(shift ?? "") || 0);
      const marker = getComputedStyle(item, "::before");
      const height = parseFloat(marker.height);
      if (Number.isFinite(height)) item.style.setProperty("--sh-bullet-top", `${baseline + m.center - height / 2}px`);
      item.style.setProperty("--sh-number-shift", `${metrics(item, chinese).latinShift}px`);
    }
    for (const tag of sheet.querySelectorAll<HTMLElement>(".sheet-school-tag")) {
      tag.style.setProperty("--sh-tag-shift", "0px");
      if (!chinese) continue;
      const name = tag.parentElement?.querySelector(".sheet-entry-n");
      const first = name && firstText(name);
      if (!first?.node.parentElement) continue;
      const parent = first.node.parentElement;
      const m = metrics(parent, true);
      const shift = parent.closest<HTMLElement>(".sheet-latin")?.style.getPropertyValue("--sh-latin-shift");
      const center = first.rect.bottom / scale - m.descent - (parseFloat(shift ?? "") || 0) + m.center;
      const box = tag.getBoundingClientRect();
      const delta = center - (box.top + box.bottom) / (2 * scale);
      // A wrapped tag belongs on its own line, not back on top of the school name.
      if (Math.abs(delta) < parseFloat(getComputedStyle(name!).lineHeight) / 2) {
        tag.style.setProperty("--sh-tag-shift", `${delta}px`);
      }
    }
  }
}
