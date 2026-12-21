/* ============================================================================
   扫描件简历的多模态读取
   ----------------------------------------------------------------------------
   文字 PDF / docx 仍优先走本机的确定性解析：更快、更便宜，也不会把本来能准确取出的
   文字交给模型重写。只有扫描 PDF、图片简历，或文字层明显损坏时才到这里。

   PDF 在浏览器里逐页渲染成受限尺寸的 JPEG；服务端只接 data URL，不抓取任意网址。
   原文件和逐页图片不落盘，返回的文字必须在导入框中由用户复核后才保存。
   ============================================================================ */

import {
  ApiError,
  beginHostedUserOperation,
  childHostedOperation,
  completeHostedUserOperation,
  createHostedOperation,
  fetchWithRetry,
  getBackend,
  paidOperationHeaders,
  type HostedOperationRef,
  apiUrl,
} from "./api";
import { freshToken } from "./auth";
import { sanitizeCloudText } from "./cloud-json";
import { refreshCredits } from "./credits";
import { isResumeImage, isResumePdf, MAX_PAGES } from "./resume-file";
import { loadPdfJs } from "./pdf-runtime";
import { needsResumeVision } from "./resume-read-confidence";

export { assessResumeRead, needsResumeVision } from "./resume-read-confidence";

export const RESUME_VISION_MAX_PAGES = 8;
export const RESUME_VISION_BATCH_PAGES = 4;
const RENDER_MAX_EDGE = 1800;
const JPEG_QUALITY = 0.82;

export type ResumeVisionPhase = "rendering" | "recognizing";
export type ResumeVisionProgress = { phase: ResumeVisionPhase; done: number; total: number };

export type ResumeVisionFailure = "unsupported" | "too-many-pages" | "empty" | "render-failed";

export class ResumeVisionError extends Error {
  constructor(public kind: ResumeVisionFailure) {
    super(kind);
  }
}

const RESUME_VISION_PENDING_PREFIX = "gr_resume_vision_pending:";

async function pendingResumeVisionOperation(file: File): Promise<{ ref: HostedOperationRef; key: string }> {
  const raw = new TextEncoder().encode(`${file.name}\u0000${file.size}\u0000${file.lastModified}\u0000${file.type}`);
  const digest = await crypto.subtle.digest("SHA-256", raw);
  const fingerprint = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const key = `${RESUME_VISION_PENDING_PREFIX}${fingerprint}`;
  let operationId = "";
  try { operationId = sessionStorage.getItem(key) || ""; } catch { /* 无持久会话时仍使用本次稳定 ref。 */ }
  const ref = createHostedOperation("resume-vision", operationId
    ? { operationId, userOperationId: operationId }
    : undefined);
  try { sessionStorage.setItem(key, ref.userOperationId); } catch { /* 浏览器禁用存储不影响本次请求内重试。 */ }
  return { ref, key };
}

type PageImage = { page: number; image: string };

function aborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new ApiError("aborted", "已取消");
}

function canvasJpeg(canvas: HTMLCanvasElement): string {
  const out = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
  if (!out.startsWith("data:image/jpeg;base64,")) throw new ResumeVisionError("render-failed");
  return out;
}

async function imageElement(dataUrl: string): Promise<HTMLImageElement> {
  return await new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new ResumeVisionError("render-failed"));
    image.src = dataUrl;
  });
}

async function fileDataUrl(file: File): Promise<string> {
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new ResumeVisionError("render-failed"));
    reader.readAsDataURL(file);
  });
}

async function imagePage(file: File, signal?: AbortSignal): Promise<PageImage[]> {
  aborted(signal);
  const src = await fileDataUrl(file);
  const image = await imageElement(src);
  aborted(signal);
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  if (!width || !height) throw new ResumeVisionError("render-failed");
  const scale = Math.min(1, RENDER_MAX_EDGE / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new ResumeVisionError("render-failed");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return [{ page: 1, image: canvasJpeg(canvas) }];
}

/** 只负责把文件变成受限的逐页图；导入回归会直接测这层，不需要真实消耗模型额度。 */
export async function renderResumePages(
  file: File,
  signal?: AbortSignal,
  onProgress?: (progress: ResumeVisionProgress) => void,
): Promise<PageImage[]> {
  if (isResumeImage(file)) {
    onProgress?.({ phase: "rendering", done: 0, total: 1 });
    const pages = await imagePage(file, signal);
    onProgress?.({ phase: "rendering", done: 1, total: 1 });
    return pages;
  }
  if (!isResumePdf(file)) throw new ResumeVisionError("unsupported");

  aborted(signal);
  const pdfjs = await loadPdfJs();
  const loading = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc = await loading.promise;
  try {
    if (doc.numPages > MAX_PAGES || doc.numPages > RESUME_VISION_MAX_PAGES) {
      throw new ResumeVisionError("too-many-pages");
    }
    const pages: PageImage[] = [];
    onProgress?.({ phase: "rendering", done: 0, total: doc.numPages });
    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
      aborted(signal);
      const page = await doc.getPage(pageNumber);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(2.2, RENDER_MAX_EDGE / Math.max(base.width, base.height));
      const viewport = page.getViewport({ scale: Math.max(1, scale) });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      const ctx = canvas.getContext("2d", { alpha: false });
      if (!ctx) throw new ResumeVisionError("render-failed");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      pages.push({ page: pageNumber, image: canvasJpeg(canvas) });
      page.cleanup();
      onProgress?.({ phase: "rendering", done: pageNumber, total: doc.numPages });
    }
    return pages;
  } finally {
    await doc.cleanup();
    await loading.destroy();
  }
}

export async function recognizeResumeBatch(
  pages: PageImage[],
  operationId: string,
  userOperationId: string,
  signal?: AbortSignal,
): Promise<string> {
  const response = await fetchWithRetry(
    apiUrl("/api/resume-vision"),
    {
      method: "POST",
      headers: await paidOperationHeaders({ operationId, userOperationId }),
      /* 文件名常含姓名、学校或岗位，视觉模型不需要它也能读页面。只发送页图，遵守
         最小披露。 */
      body: JSON.stringify({ pages }),
      signal,
    },
    { signal },
  );
  void refreshCredits();
  const body = (await response.json()) as { text?: string };
  const text = sanitizeCloudText(body.text ?? "").trim();
  if (!text) throw new ResumeVisionError("empty");
  return text;
}

export async function readResumeVisually(
  file: File,
  opts: { signal?: AbortSignal; onProgress?: (progress: ResumeVisionProgress) => void } = {},
): Promise<{ text: string; pages: number; reviewRequired: true }> {
  const token = await freshToken().catch(() => null);
  if (!token) throw new ApiError("login", "要登录才能识别扫描件");
  const pendingOperation = await pendingResumeVisionOperation(file);
  const userOperation = pendingOperation.ref;
  const pages = await renderResumePages(file, opts.signal, opts.onProgress);
  const expectedBatches = Math.ceil(pages.length / RESUME_VISION_BATCH_PAGES);
  await beginHostedUserOperation(userOperation, "resume_vision", expectedBatches, opts.signal);
  const texts: string[] = [];
  for (let start = 0; start < pages.length; start += RESUME_VISION_BATCH_PAGES) {
    aborted(opts.signal);
    const batch = pages.slice(start, start + RESUME_VISION_BATCH_PAGES);
    opts.onProgress?.({ phase: "recognizing", done: start, total: pages.length });
    const batchOperation = childHostedOperation(userOperation, `batch:${Math.floor(start / RESUME_VISION_BATCH_PAGES) + 1}`);
    texts.push(await recognizeResumeBatch(batch, batchOperation.operationId, batchOperation.userOperationId, opts.signal));
    opts.onProgress?.({ phase: "recognizing", done: start + batch.length, total: pages.length });
  }
  const text = sanitizeCloudText(texts.join("\n\n")).trim();
  if (!text) throw new ResumeVisionError("empty");
  await completeHostedUserOperation(userOperation, opts.signal);
  try { sessionStorage.removeItem(pendingOperation.key); } catch { /* 已完成事实已在服务端。 */ }
  return { text, pages: pages.length, reviewRequired: true };
}
