// @types/pdfkit 还没有跟上 0.20 的浏览器命名导出。
// @ts-expect-error -- runtime named export is declared in pdfkit/package.json.
import PDFDocument, { registerStdFonts } from "pdfkit";
// @ts-expect-error -- bundled AFM data has no standalone declaration yet.
import Helvetica from "pdfkit/standard-fonts/Helvetica";
// PDFKit 发布了浏览器输出模块，但暂未随包发布 TypeScript 声明。
// @ts-expect-error -- runtime export is declared in pdfkit/package.json.
import { toBlob } from "pdfkit/output";
import type { ResumeOutputLanguage } from "./resume-fonts";
import type { PdfFontAsset } from "./resume-pdf-fonts";
import { PDF_PT, type CssColor, type ImagePaint, type PageSnapshot, type RectPaint } from "./resume-pdf-dom";

type PdfTextOptions = PDFKit.Mixins.TextOptions;

registerStdFonts(Helvetica);

function pdfColor(color: CssColor): [number, number, number] {
  return [Math.round(color.r * 255), Math.round(color.g * 255), Math.round(color.b * 255)];
}

async function elementPng(paint: ImagePaint): Promise<string> {
  if (paint.text) {
    const scale = 4;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.ceil(paint.width * scale));
    canvas.height = Math.max(1, Math.ceil(paint.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas");
    const { value, family, size, weight, letterSpacing, color } = paint.text;
    ctx.font = `${weight} ${size * scale}px ${family}`;
    ctx.textBaseline = "middle";
    ctx.fillStyle = `rgba(${Math.round(color.r * 255)},${Math.round(color.g * 255)},${Math.round(color.b * 255)},${color.a})`;
    const spacing = letterSpacing * scale;
    const glyphs = [...value];
    const width = glyphs.reduce((sum, glyph, i) => sum + ctx.measureText(glyph).width + (i ? spacing : 0), 0);
    let x = (canvas.width - width) / 2;
    for (const glyph of glyphs) {
      ctx.fillText(glyph, x, canvas.height / 2);
      x += ctx.measureText(glyph).width + spacing;
    }
    return canvas.toDataURL("image/png");
  }
  let image = paint.element;
  if (!image) {
    image = new Image();
    image.crossOrigin = "anonymous";
    image.src = paint.src ?? "";
    await image.decode();
  } else {
    await image.decode().catch(() => undefined);
  }
  const naturalW = Math.max(1, image.naturalWidth || Math.round(paint.width * 3));
  const naturalH = Math.max(1, image.naturalHeight || Math.round(paint.height * 3));
  const scale = Math.max(1, Math.min(3, 3000 / Math.max(paint.width, paint.height)));
  const cw = Math.max(1, Math.round(paint.width * scale));
  const ch = Math.max(1, Math.round(paint.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  const radius = Math.min(paint.radius * scale, cw / 2, ch / 2);
  if (radius > 0) {
    ctx.beginPath();
    ctx.roundRect(0, 0, cw, ch, radius);
    ctx.clip();
  }
  let sx = 0;
  let sy = 0;
  let sw = naturalW;
  let sh = naturalH;
  if (paint.fit === "cover") {
    const sourceRatio = naturalW / naturalH;
    const targetRatio = cw / ch;
    if (sourceRatio > targetRatio) {
      sw = naturalH * targetRatio;
      sx = (naturalW - sw) / 2;
    } else {
      sh = naturalW / targetRatio;
      sy = (naturalH - sh) / 2;
    }
  }
  if (paint.fit === "contain") {
    const ratio = Math.min(cw / naturalW, ch / naturalH);
    const dw = naturalW * ratio;
    const dh = naturalH * ratio;
    ctx.drawImage(image, 0, 0, naturalW, naturalH, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
  } else {
    ctx.drawImage(image, sx, sy, sw, sh, 0, 0, cw, ch);
  }
  return canvas.toDataURL("image/png");
}

function drawRect(doc: PDFKit.PDFDocument, rect: RectPaint): void {
  const x = rect.x * PDF_PT;
  const y = rect.y * PDF_PT;
  const width = rect.width * PDF_PT;
  const height = rect.height * PDF_PT;
  const radius = Math.max(0, Math.min(rect.radius * PDF_PT, width / 2, height / 2));
  if (rect.fill || rect.border) {
    doc.save();
    if (rect.fill) doc.fillColor(pdfColor(rect.fill)).fillOpacity(rect.opacity * rect.fill.a);
    if (rect.border && rect.borderWidth > 0) {
      doc.strokeColor(pdfColor(rect.border)).strokeOpacity(rect.opacity * rect.border.a).lineWidth(rect.borderWidth * PDF_PT);
    }
    const path = radius > 0.01 ? doc.roundedRect(x, y, width, height, radius) : doc.rect(x, y, width, height);
    if (rect.fill && rect.border && rect.borderWidth > 0) path.fillAndStroke();
    else if (rect.fill) path.fill();
    else path.stroke();
    doc.restore();
  }
  if (!rect.sides) return;
  for (const [side, item] of Object.entries(rect.sides)) {
    if (!item) continue;
    // CSS borders fill the inside edge of the border box. A PDF stroke centred
    // on that edge shifts half the border outside and invokes viewer-specific
    // thin-line enhancement. Paint the actual border area instead.
    const thickness = item.width * PDF_PT;
    const bounds = side === "top" ? [x, y, width, thickness]
      : side === "bottom" ? [x, y + height - thickness, width, thickness]
      : side === "left" ? [x, y, thickness, height]
      : [x + width - thickness, y, thickness, height];
    doc.save().fillColor(pdfColor(item.color)).fillOpacity(rect.opacity * item.color.a)
      .rect(bounds[0], bounds[1], bounds[2], bounds[3]).fill().restore();
  }
}

function asciiUri(href: string): string {
  let out = "";
  for (const ch of href) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp > 0x20 && cp < 0x7f) out += ch;
    else for (const byte of new TextEncoder().encode(ch)) out += `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
  }
  return out;
}

async function finishBlob(doc: PDFKit.PDFDocument): Promise<Blob> {
  const done = toBlob(doc) as Promise<Blob>;
  doc.end();
  return done;
}

export async function renderVectorPdf(
  snapshots: PageSnapshot[],
  title: string,
  language: ResumeOutputLanguage,
): Promise<Blob> {
  const doc = new PDFDocument({
    autoFirstPage: false,
    bufferPages: true,
    compress: true,
    margin: 0,
    lang: language === "zh" ? "zh-CN" : language === "en" ? "en-US" : "mul",
    info: { Title: title, Creator: "Greenroom", Producer: "Greenroom Vector Resume" },
  });
  const fonts = new Map<string, string>();
  const images = new Map<string, string>();

  const fontFor = async (asset: PdfFontAsset): Promise<string> => {
    const cached = fonts.get(asset.id);
    if (cached) return cached;
    // PDFKit 0.20 accepts fontkit Font objects, including instantiated variable fonts.
    doc.registerFont(asset.id, asset.font as unknown as ArrayBuffer);
    fonts.set(asset.id, asset.id);
    return asset.id;
  };
  const imageFor = async (paint: ImagePaint): Promise<string> => {
    const key = `${paint.element?.currentSrc || paint.element?.src || paint.src || JSON.stringify(paint.text)}|${paint.width}|${paint.height}|${paint.radius}|${paint.fit}`;
    const cached = images.get(key);
    if (cached) return cached;
    const png = await elementPng(paint);
    images.set(key, png);
    return png;
  };

  for (const snap of snapshots) {
    doc.addPage({ size: [snap.ptW, snap.ptH], margin: 0 });
    const drawImages = async (layer: ImagePaint["layer"]) => {
      for (const paint of snap.images.filter((image) => image.layer === layer)) {
        doc.save().opacity(paint.opacity).image(await imageFor(paint), paint.x * PDF_PT, paint.y * PDF_PT, {
          width: paint.width * PDF_PT,
          height: paint.height * PDF_PT,
        }).restore();
      }
    };
    for (const rect of snap.rects.filter((item) => item.layer === "background")) drawRect(doc, rect);
    await drawImages("background");
    await drawImages("watermark");
    for (const rect of snap.rects.filter((item) => item.layer !== "background")) drawRect(doc, rect);
    for (const ellipse of snap.ellipses) {
      doc.save()
        .fillColor(pdfColor(ellipse.fill))
        .fillOpacity(ellipse.opacity * ellipse.fill.a)
        .ellipse(
          (ellipse.x + ellipse.width / 2) * PDF_PT,
          (ellipse.y + ellipse.height / 2) * PDF_PT,
          (ellipse.width / 2) * PDF_PT,
          (ellipse.height / 2) * PDF_PT,
        )
        .fill()
        .restore();
    }
    await drawImages("content");
    for (const run of snap.runs) {
      const font = await fontFor(run.asset);
      const size = run.size * run.asset.adjust * PDF_PT;
      doc.font(font).fontSize(size);
      const natural = doc.widthOfString(run.text, { lineBreak: false });
      if (!(natural > 0) || !(run.width > 0)) continue;
      const options: PdfTextOptions = {
        baseline: "alphabetic",
        lineBreak: false,
        fill: true,
        stroke: run.asset.syntheticBold,
        characterSpacing: run.letterSpacing * PDF_PT,
        features: run.features.length ? run.features as PDFKit.Mixins.TextOptions["features"] : undefined,
        oblique: run.italic && !run.asset.italic,
      };
      doc.save()
        .strokeColor(pdfColor(run.color))
        .lineWidth(size / 40)
        .fillColor(pdfColor(run.color))
        .fillOpacity(run.opacity * run.color.a)
        .text(run.text, run.x * PDF_PT, run.baseline * PDF_PT, options)
        .restore();
      if (run.underline) {
        const y = run.baseline * PDF_PT + size * 0.13;
        doc.save()
          .strokeColor(pdfColor(run.color))
          .strokeOpacity(Math.min(0.72, run.opacity * run.color.a))
          .lineWidth(Math.max(0.35, size * 0.045))
          .moveTo(run.x * PDF_PT, y)
          .lineTo((run.x + run.width) * PDF_PT, y)
          .stroke()
          .restore();
      }
    }
    for (const link of snap.links) {
      doc.link(
        link.left * PDF_PT,
        link.top * PDF_PT,
        (link.right - link.left) * PDF_PT,
        (link.bottom - link.top) * PDF_PT,
        asciiUri(link.href),
        { Border: [0, 0, 0] },
      );
    }
  }
  return finishBlob(doc);
}
