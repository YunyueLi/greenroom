/*
 * ResumeSheet 是预览与 PDF 的唯一排版真源。保留用户选择的字体及其换行/分页，
 * resume-pdf-dom 收集最终几何，resume-pdf-render 嵌入相同字体，保持字形的原始比例。
 * 导出期间换字体会重新分页，也会让后续挂载的纸张与已有纸张使用不同的排版。
 */
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import type { ResumeAvatar, SheetStyle } from "../data/types";
import type { ResumeDoc } from "./resume-doc";
import { ResumeFontAccessError } from "./resume-font-access";
import { preparePdfFonts } from "./resume-pdf-fonts";
import { snapshotPage } from "./resume-pdf-dom";
import { renderVectorPdf } from "./resume-pdf-render";
import { detectLang } from "./resume-translate";
import type { ResumeOutputLanguage } from "./resume-fonts";
import { alignResumeTypography } from "./resume-typography";

export interface ResumePdfOptions {
  doc: ResumeDoc;
  style: SheetStyle;
  hidden?: ReadonlySet<string>;
  hiddenSchoolTags?: ReadonlySet<string>;
  avatar?: ResumeAvatar | null;
  language?: ResumeOutputLanguage;
  watermark?: boolean;
}

export type PdfError = "empty" | "render" | "font-access";

export class ResumePdfError extends Error {
  constructor(public kind: PdfError, detail?: string) {
    super(detail ? `${kind}: ${detail}` : kind);
  }
}

const PAGE = ".sheet.is-page";

function frame(): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    const fire = () => {
      if (done) return;
      done = true;
      resolve();
    };
    requestAnimationFrame(fire);
    setTimeout(fire, 50);
  });
}

async function settle(host: HTMLElement): Promise<HTMLElement[]> {
  const read = () => [...host.querySelectorAll<HTMLElement>(PAGE)].filter((el) => el.offsetWidth > 0 && el.offsetHeight > 0);
  await frame();
  await document.fonts.ready;
  await Promise.all([...host.querySelectorAll("img")].map((img) => img.decode().catch(() => undefined)));
  let last = -1;
  let same = 0;
  for (let i = 0; i < 180; i++) {
    await frame();
    const n = read().length;
    same = n > 0 && n === last ? same + 1 : 0;
    last = n;
    if (same >= 3) break;
  }
  return read();
}

async function renderPagesPdf(
  pages: HTMLElement[],
  title: string,
  language?: ResumeOutputLanguage,
): Promise<Blob> {
  const live = pages.filter((el) => el.offsetWidth > 0 && el.offsetHeight > 0);
  if (!live.length) throw new ResumePdfError("empty");
  try {
    const resolvedLanguage = language ?? detectLang(live.map((el) => el.innerText).join("\n"));
    const resolveFont = await preparePdfFonts(live);
    live.forEach(alignResumeTypography);
    return await renderVectorPdf(live.map(page => snapshotPage(page, resolveFont)), title, resolvedLanguage);
  } catch (error) {
    if (error instanceof ResumePdfError) throw error;
    if (error instanceof ResumeFontAccessError) throw new ResumePdfError("font-access");
    console.error("vector resume PDF failed", error);
    throw new ResumePdfError("render", error instanceof Error ? error.message : String(error));
  }
}

/** 从材料工作室当前已经排好的纸张生成矢量 PDF。 */
export async function createPdfFromPages(
  pages: HTMLElement[],
  title = "简历",
  language?: ResumeOutputLanguage,
): Promise<Blob> {
  await document.fonts.ready;
  return renderPagesPdf(pages, title, language);
}

/** 不依赖当前页面，供自动投递和其他工作流直接取得 PDF Blob。 */
export async function createResumePdfBlob({
  doc,
  style,
  hidden,
  hiddenSchoolTags,
  avatar,
  language,
  watermark,
}: ResumePdfOptions): Promise<Blob> {
  const [sheet] = await Promise.all([import("../components/ResumeSheet"), import("../styles/sheet.css")]);
  const paper = sheet.paperPx(style.paperSize);
  const host = document.createElement("div");
  host.className = "resume-pdf-host";
  host.setAttribute("aria-hidden", "true");
  host.style.cssText =
    `position:fixed;top:0;left:-20000px;width:${paper.w}px;` +
    "background:#ffffff;z-index:-1;pointer-events:none;";
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    root.render(
      createElement(sheet.ResumeSheet, {
        doc,
        style,
        avatar: avatar ?? null,
        hidden,
        hiddenSchoolTags,
        scale: 1,
        language: language === "mul" ? undefined : language,
        watermark,
      }),
    );
    const pages = await settle(host);
    return await renderPagesPdf(pages, doc.name ? `${doc.name}简历` : "简历", language);
  } finally {
    root.unmount();
    host.remove();
  }
}

function safeName(name: string): string {
  const clean = name.replace(/[/\\:*?"<>|]/g, "-").trim() || "简历";
  return clean.toLowerCase().endsWith(".pdf") ? clean : `${clean}.pdf`;
}

export async function downloadResumePdf(
  options: ResumePdfOptions,
  filename: string,
  beforeDownload?: () => void,
): Promise<string> {
  const name = safeName(filename);
  const blob = await createResumePdfBlob(options);
  beforeDownload?.();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  const release = () => URL.revokeObjectURL(url);
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(release);
  else setTimeout(release, 0);
  return name;
}
