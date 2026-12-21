import { prepareResumeFontAccess, type LocalFont } from "./resume-font-access";
import { create, type Font } from "fontkit";

interface FontSource {
  family: string;
  weight: number[];
  italic: boolean;
  range: string;
  adjust: number;
  url?: string;
  local?: LocalFont;
  syntheticBold?: boolean;
}
export interface PdfFontAsset {
  id: string;
  font: Font;
  italic: boolean;
  syntheticBold: boolean;
  adjust: number;
}
export function renderedPdfText(value: string, style: CSSStyleDeclaration): string {
  return style.textTransform === "uppercase" ? value.toUpperCase() : value;
}

export type PdfFontResolver = (codePoint: number, family: string, weight: number, italic: boolean) => PdfFontAsset;

const clean = (s: string) => s.trim().replace(/^["']|["']$/g, "");
const key = (cp: number, family: string, weight: number, italic: boolean) => `${family}|${weight}|${italic}|${cp}`;
const inRange = (cp: number, range: string) => !range || range.split(",").some(part => {
  const [start, end = start] = part.trim().replace(/^U\+/i, "").split("-");
  return cp >= parseInt(start.replace(/\?/g, "0"), 16) && cp <= parseInt(end.replace(/\?/g, "F"), 16);
});
function weightOf(style: string): number {
  if (/extra.?light|ultra.?light/i.test(style)) return 200;
  if (/thin|hairline/i.test(style)) return 100;
  if (/semi.?bold|demi/i.test(style)) return 600;
  if (/extra.?bold|ultra.?bold/i.test(style)) return 800;
  if (/black|heavy/i.test(style)) return 900;
  if (/bold/i.test(style)) return 700;
  if (/medium/i.test(style)) return 500;
  if (/light/i.test(style)) return 300;
  return 400;
}
function weightDistance(weights: number[], wanted: number): number {
  const min = weights[0], max = weights[1] ?? min;
  if (wanted >= min && wanted <= max) return 0;
  // CSS prefers 500 over 300 for 400, and 400 over 600 for 500.
  if (wanted >= 400 && wanted <= 500) {
    if (min >= wanted && min <= 500) return min - wanted;
    return max < wanted ? wanted - max + 100 : min - wanted + 500;
  }
  return Math.min(...weights.map(w => Math.abs(w - wanted) + ((wanted < 400 ? w > wanted : w < wanted) ? 1000 : 0)));
}

/** Read the same @font-face URLs, ranges and variable axes that the preview uses. */
function webSources(local: LocalFont[]): FontSource[] {
  const out: FontSource[] = [];
  const visit = (rules: CSSRuleList, base: string) => {
    for (const rule of rules) {
      if (rule instanceof CSSFontFaceRule) {
        const s = rule.style;
        let selected: Pick<FontSource, "url" | "local"> | undefined;
        for (const match of s.getPropertyValue("src").matchAll(/(url|local)\(["']?([^"')]+)["']?\)/g)) {
          if (match[1] === "url") { selected = { url: new URL(match[2], base).href }; break; }
          const name = match[2].toLowerCase();
          const installed = local.find(f => f.fullName.toLowerCase() === name || f.postscriptName.toLowerCase() === name);
          if (installed) { selected = { local: installed }; break; }
        }
        if (selected) out.push({ family: clean(s.getPropertyValue("font-family")).toLowerCase(),
          weight: (s.getPropertyValue("font-weight") || "400").split(/\s+/).map(v => v === "normal" ? 400 : v === "bold" ? 700 : Number(v)),
          italic: /italic|oblique/.test(s.getPropertyValue("font-style")),
          range: s.getPropertyValue("unicode-range"), adjust: (parseFloat(s.getPropertyValue("size-adjust")) || 100) / 100,
          ...selected });
      } else if ("cssRules" in rule) visit((rule as CSSGroupingRule).cssRules, base);
    }
  };
  for (const sheet of document.styleSheets) {
    try { visit(sheet.cssRules, sheet.href || document.baseURI); }
    catch (error) { if (!(error instanceof DOMException && error.name === "SecurityError")) throw error; }
  }
  return out.reverse();
}

/** System font data stays in this browser and only used glyphs enter the PDF. */
export async function preparePdfFonts(pages: HTMLElement[]): Promise<PdfFontResolver> {
  const local = await prepareResumeFontAccess();
  const web = webSources(local);
  const native: FontSource[] = local.map(font => ({ family: font.family.toLowerCase(),
    weight: [weightOf(font.style)], italic: /italic|oblique/i.test(font.style), range: "", adjust: 1, local: font }));
  const loaded = new Map<string, Promise<Font>>();
  const assets = new Map<string, PdfFontAsset>();
  const resolved = new Map<string, PdfFontAsset>();
  const canvas = document.createElement("canvas");
  canvas.width = 160; canvas.height = 112;
  const previewLanguage = pages[0]?.closest<HTMLElement>("[lang]")?.lang || document.documentElement.lang || "und";
  // OpenType uses language-system tags rather than BCP 47. The product has
  // Chinese and English documents; language can change digits as well as Han.
  const layoutLanguage = /^zh/i.test(previewLanguage) ? "ZHS" : /^en/i.test(previewLanguage) ? "ENG" : undefined;
  const localizedFonts = new WeakSet<Font>();
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("font canvas unavailable");
  const fingerprint = (text: string, family: string, weight: number, italic: boolean, sourceFace = false) => {
    context.clearRect(0, 0, canvas.width, canvas.height);
    // Browser locale substitution can make distinct regional faces look alike.
    // PDFKit uses the font's default language, so probe source faces that way.
    canvas.lang = sourceFace ? "und" : previewLanguage;
    context.font = `${italic ? "italic" : "normal"} ${weight} 48px ${family}`;
    context.fillText(text, 16, 76);
    return context.getImageData(0, 0, canvas.width, canvas.height).data;
  };
  const read = (source: FontSource): Promise<Font> => {
    const id = source.url || source.local!.postscriptName;
    let pending = loaded.get(id);
    if (!pending) {
      pending = (async () => {
        const blob = source.local ? await source.local.blob() : await fetch(source.url!).then(r => {
          if (!r.ok) throw new Error(`font ${r.status}`);
          return r.blob();
        });
        // fontkit accepts Uint8Array in both browser and Node; its older types use Buffer.
        let bytes: Uint8Array = new Uint8Array(await blob.arrayBuffer());
        if (String.fromCharCode(...bytes.subarray(0, 4)) === "wOF2") {
          // Decode WOFF2 to SFNT before instantiating variable axes. fontkit's
          // getVariation creates a TTFFont and cannot reuse a WOFF2 directory.
          const { woff2Decode } = await import("woff-lib/woff2/decode");
          bytes = await woff2Decode(bytes);
        }
        const parsed = create(bytes as Parameters<typeof create>[0]);
        const font = ("layout" in parsed ? parsed : parsed.getFont(source.local!.postscriptName)) as Font;
        if (!font.layout) throw new Error("font collection needs a face");
        return font;
      })();
      loaded.set(id, pending);
    }
    return pending;
  };
  const choose = async (sources: FontSource[], cp: number, weight: number, italic: boolean): Promise<PdfFontAsset | null> => {
    const candidates = sources.filter(s => inRange(cp, s.range)).sort((a, b) =>
      Number(b.italic === italic) - Number(a.italic === italic) || weightDistance(a.weight, weight) - weightDistance(b.weight, weight));
    for (const source of candidates) {
      const id = `${source.url || source.local!.postscriptName}:${weight}:${source.adjust}`;
      let asset = assets.get(id);
      if (!asset) {
        let font = await read(source);
        if (!font.postscriptName) Object.defineProperty(font, "postscriptName", {
          value: (font.familyName || source.family).replace(/[^A-Za-z0-9.-]/g, "") || "ResumeFont",
        });
        const axis = font.variationAxes.wght;
        if (axis) {
          font = font.getVariation({ wght: Math.max(axis.min, Math.min(axis.max, weight)) });
          // PDFKit deduplicates by PostScript name: distinct axis instances need distinct names.
          Object.defineProperty(font, "postscriptName", { value: `${font.postscriptName}-w${weight}` });
        }
        if (!localizedFonts.has(font)) {
          const layout = font.layout.bind(font);
          font.layout = (text, features, script, language, direction) => {
            const selected = Array.isArray(features) ? Object.fromEntries(features.map(feature => [feature, true])) : features;
            // ResumeSheet uses horizontal writing. Some AAT fonts enable
            // vertical punctuation by default unless it is explicitly disabled.
            return layout(text, { ...selected, vert: false, vrt2: false }, script, language || layoutLanguage, direction);
          };
          localizedFonts.add(font);
        }
        asset = { id, font, italic: source.italic, adjust: source.adjust,
          syntheticBold: source.syntheticBold ?? (weight >= 600 && (source.weight[1] ?? source.weight[0]) < 600) };
        assets.set(id, asset);
      }
      if (asset.font.hasGlyphForCodePoint(cp)) return asset;
    }
    return null;
  };
  const nativeFaces = new Map<string, Promise<FontSource[]>>();
  const nativeFace = (family: string, weight: number, italic: boolean): Promise<FontSource[]> => {
    const id = `${family}:${weight}:${italic}`;
    let pending = nativeFaces.get(id);
    if (!pending) {
      pending = (async () => {
        const sources = native.filter(s => s.family === family || s.local?.fullName.toLowerCase() === family || s.local?.postscriptName.toLowerCase() === family);
        if (!sources.length) return [];
        const target = fingerprint("Hamburgefontsiv 0123", JSON.stringify(family), weight, italic);
        for (const source of sources.sort((a,b) => Number(b.italic === italic) - Number(a.italic === italic) || weightDistance(a.weight, weight) - weightDistance(b.weight, weight))) {
          const alias = `gr-export-${nativeFaces.size}-${native.indexOf(source)}`;
          const face = new FontFace(alias, `local(${JSON.stringify(source.local!.postscriptName)})`);
          await face.load(); document.fonts.add(face);
          try {
            for (const bold of weight >= 600 ? [false, true] : [false]) {
              for (const slant of italic && !source.italic ? [false, true] : [false]) {
                const rendered = fingerprint("Hamburgefontsiv 0123", JSON.stringify(alias), bold ? 700 : 400, slant);
                if (target.every((value,i) => value === rendered[i])) return [{ ...source, syntheticBold: bold }];
              }
            }
          } finally { document.fonts.delete(face); }
        }
        // A CSS face can shadow an installed family with the same name. It is
        // not a native match; continue identifying the actual fallback glyph.
        return [];
      })();
      nativeFaces.set(id, pending);
    }
    return pending;
  };
  const genericFamilies = new Map<string, string[]>();
  const resolve = async (cp: number, family: string, weight: number, italic: boolean): Promise<PdfFontAsset> => {
    for (const name of family.split(",").map(s => clean(s).toLowerCase())) {
      if (/^(serif|sans-serif|monospace|system-ui)$/.test(name)) break;
      const webFamily = web.filter(s => s.family === name);
      const found = await choose(webFamily.length ? webFamily : await nativeFace(name, weight, italic), cp, weight, italic);
      if (found) return found;
    }
    // A generic CSS fallback has no public family name. Compare the browser's glyph
    // with installed families, then verify cmap coverage before embedding that face.
    const character = String.fromCodePoint(cp);
    // Shared Han glyphs can look identical across regional font families. A
    // script probe distinguishes their regional forms before choosing a face.
    const text = /\p{Script=Han}/u.test(character) ? `${character}骨直` : /\s/.test(character) ? "Hg" : character;
    const target = fingerprint(text, family, weight, italic);
    const fallbackKey = `${family}:${weight}:${italic}`;
    const families = genericFamilies.get(fallbackKey) ?? [...new Set(native.map(s => s.family))];
    // Prefer default outlines to distinguish regional faces. If no default
    // glyph matches, also allow the same language substitution used by preview
    // and by fontkit above (for example, language-specific numeral forms).
    for (const sourceNeutral of [true, false]) {
      for (const candidate of families) {
        const sources = native.filter(source => source.family === candidate).sort((a,b) =>
          Number(b.italic === italic) - Number(a.italic === italic) || weightDistance(a.weight, weight) - weightDistance(b.weight, weight));
        for (const source of sources) {
          // Probe an exact local face: family matching can itself invoke platform
          // substitution and hide the face that actually supplied the glyph.
          const alias = `gr-fallback-${native.indexOf(source)}`;
          const face = new FontFace(alias, `local(${JSON.stringify(source.local!.postscriptName)})`);
          await face.load(); document.fonts.add(face);
          try {
            for (const bold of weight >= 600 ? [false, true] : [false]) {
              for (const slant of italic && !source.italic ? [false, true] : [false]) {
                const actual = fingerprint(text, JSON.stringify(alias), bold ? 700 : 400, slant, sourceNeutral);
                if (!target.every((value, i) => value === actual[i])) continue;
                const found = await choose([{ ...source, syntheticBold: bold }], cp, weight, italic);
                if (found) {
                  genericFamilies.set(fallbackKey, [candidate, ...families.filter(f => f !== candidate)]);
                  return found;
                }
              }
            }
          } finally { document.fonts.delete(face); }
        }
      }
    }
    throw new Error(`Preview font is unavailable for U+${cp.toString(16)} in ${family} ${weight} ${italic}; language=${previewLanguage}`);
  };
  const prepareText = async (text: string, cs: CSSStyleDeclaration) => {
    const weight = Number(cs.fontWeight) || 400;
    const italic = /italic|oblique/.test(cs.fontStyle);
    for (const ch of renderedPdfText(text.replace(/\u00a0/g, " "), cs)) {
      if (/^[\n\r\t]$/.test(ch)) continue;
      const cp = ch.codePointAt(0)!;
      const id = key(cp, cs.fontFamily, weight, italic);
      if (!resolved.has(id)) resolved.set(id, await resolve(cp, cs.fontFamily, weight, italic));
    }
  };
  for (const page of pages) {
    const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (!parent || parent.closest("[data-watermark]")) continue;
      const cs = getComputedStyle(parent);
      if (cs.display === "none" || cs.visibility === "hidden") continue;
      await prepareText(node.textContent || "", cs);
    }
    for (const el of page.querySelectorAll<HTMLElement>(".rl-ol[data-no], .sheet-attrs.is-dot .sheet-attr")) {
      await prepareText(el.dataset.no ?? "·", getComputedStyle(el, "::before"));
    }
  }
  return (cp, family, weight, italic) => {
    const asset = resolved.get(key(cp, family, weight, italic));
    if (!asset) throw new Error("Unprepared preview font");
    return asset;
  };
}
