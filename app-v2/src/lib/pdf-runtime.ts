/* pdf.js 的 Worker 资源只能由 Vite 在构建时解析成稳定 URL。
   动态 import("...?url") 在符号链接或隔离 worktree 下可能绕过 ?url 转换，
   最终把模块对象传给 workerSrc，所有 PDF 都会报 Invalid workerSrc type。
   统一从这里加载，文字层解析和扫描件渲染不再各自维护一套运行时。 */
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

export async function loadPdfJs() {
  if (typeof pdfWorkerUrl !== "string" || !pdfWorkerUrl) {
    throw new Error("PDF worker asset is unavailable");
  }
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  return pdfjs;
}
