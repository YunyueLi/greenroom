/* ============================================================================
   读一张图
   ----------------------------------------------------------------------------
   只做一件事：把用户贴来的截图交给能读图的模型，换回一段文字。

   为什么是独立一步，而不是「带图的那一轮整轮换模型」：

   · 缓存按模型算。整轮换过去，那一轮的提示词前缀换了主人，必然不命中——系统提示
     加三十件工具的说明约七千 token 要按新模型的价重付一遍。做成独立一步之后，主
     模型的前缀一个字不动，缓存照旧命中，图只以「读到的文字」这种形态进上下文。
   · 发出去的东西最少。读图那一家只收到这张图和一句话，简历正文与整段对话都不出去。
   · 这一步不调工具，所以「带图时工具调用会不会退化」这条风险在这条路上不存在。

   原图不落盘：截图里常有别人的姓名与邮箱，而工作台那份才是需要长期留存的东西。
   对话记录只保存一张压缩预览，供用户辨认自己发过哪张图；读图仍只使用当前会话中的
   原图。规矩与实现见 lib/attach.ts 和下面的 toImagePreview。
   ============================================================================ */

import {
  ApiError,
  createHostedOperation,
  fetchWithRetry,
  getBackend,
  paidOperationHeaders,
  type HostedOperationRef,
  apiUrl,
} from "./api";
import { withTimeout } from "./gen";
import { freshToken } from "./auth";
import { refreshCredits } from "./credits";

export { IMAGE_MAX_BYTES, isImage, toDataUrl } from "./image-input";

export interface ImageRead {
  text: string;
  model: string;
}

/**
 * 把一张图读成文字。
 *
 * dataUrl 必须是 `data:image/...;base64,` 形式——服务端只认这一种，不去取任意网址，
 * 那会给出一个能让服务端访问内网地址的口子。
 */
export async function readImage(
  dataUrl: string,
  question: string,
  signal?: AbortSignal,
  operation?: Partial<HostedOperationRef>,
): Promise<ImageRead> {
  const token = await freshToken().catch(() => null);
  if (!token) throw new ApiError("login", "要登录才能读图");
  const base = apiUrl();
  const t = withTimeout(signal, 60_000);
  const ref = createHostedOperation("vision", operation);
  try {
    const r = await fetchWithRetry(
      base + "/api/vision",
      {
        method: "POST",
        headers: await paidOperationHeaders(ref),
        body: JSON.stringify({ image: dataUrl, question: question.slice(0, 500) }),
        signal: t.signal,
      },
      { signal: t.signal }
    );
    void refreshCredits();
    const obj = (await r.json()) as { text?: string; model?: string };
    const text = (obj.text ?? "").trim();
    if (!text) throw new ApiError("server", "读图没有返回内容");
    return { text, model: obj.model ?? "" };
  } catch (e) {
    if (signal?.aborted) throw new ApiError("aborted", "已取消");
    /* fetchWithRetry 会把合成 signal 的 TimeoutError 先收成无 phase 的
       ApiError(timeout)。先直接重抛会让下面的 tool 归因永远不可达，刷新后只剩
       一个无法还原的空超时。已经有 connect/first-byte/body 的更细传输原因
       原样保留；读图自己的 60 秒边界则属于 tool。 */
    if (e instanceof ApiError) {
      if (e.kind === "timeout" && !e.timeoutPhase) {
        throw new ApiError("timeout", e.message || "读图超时", e.status, "tool");
      }
      throw e;
    }
    if (t.signal.aborted || (e instanceof Error && e.name === "TimeoutError")) {
      throw new ApiError("timeout", "读图超时", undefined, "tool");
    }
    throw new ApiError("offline", e instanceof Error ? e.message : String(e));
  } finally {
    t.done();
  }
}

/**
 * 给对话记录留一张轻量预览。
 *
 * 原图仍只活在当前会话内，交给读图工具；对话里保存的是缩到 640px 以内的 WebP，
 * 足够辨认和点开核对，又不会让一条带截图的消息把本地存储与云同步撑爆。
 */
export function toImagePreview(dataUrl: string, maxEdge = 640): Promise<string> {
  if (typeof document === "undefined" || typeof Image === "undefined") return Promise.resolve("");
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      if (!w || !h) return resolve("");
      const scale = Math.min(1, maxEdge / Math.max(w, h));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve("");
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      /* Safari 旧版不支持 WebP 时会回 PNG；两种都是安全的 data:image URL。 */
      const webp = canvas.toDataURL("image/webp", 0.72);
      resolve(webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/jpeg", 0.76));
    };
    img.onerror = () => resolve("");
    img.src = dataUrl;
  });
}
