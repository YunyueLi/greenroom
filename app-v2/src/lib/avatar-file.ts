/* ============================================================================
   读一张简历照片：缩到能用的尺寸，超了就说出来
   ----------------------------------------------------------------------------
   照片跟着 profile 走云同步，和简历原文同一行。塞一张手机原图进去，同步会被
   一张照片拖垮，而用户完全不知道发生了什么。所以入库前统一裁成 250×300（5:6），
   再转 WebP。300 像素的长边足够覆盖简历照片的打印尺寸。

   超过上限**报错，不静默压**。静默压到能塞下，得到的是一张糊照片和一个不知情的
   用户；报错他至少知道换一张。上限留得比缩完的实际大小宽得多，正常照片碰不到它，
   碰到了就说明那张图确实不对劲（比如一张扫描的整页 PDF 截图）。
   ============================================================================ */
import type { ResumeAvatar } from "../data/types";

/** 入库尺寸固定为 5:6；裁剪器的预览可以更大，落盘时再缩到这一档 */
const OUT_W = 250;
const OUT_H = 300;
/** 缩完之后还超过这个大小就不收。data: URI 的字符数，不是原图大小 */
const MAX_BYTES = 80 * 1024;

export type AvatarError = "type" | "decode" | "too-big";

export class AvatarReadError extends Error {
  constructor(public kind: AvatarError) {
    super(kind);
  }
}

/** 缩图用哪种编码：能出 WebP 就 WebP，出不来退回 JPEG（都比 PNG 小得多） */
function pickType(canvas: HTMLCanvasElement): string {
  const webp = canvas.toDataURL("image/webp", 0.5);
  return webp.startsWith("data:image/webp") ? "image/webp" : "image/jpeg";
}

/** 只收 image/*；解码时同时处理手机照片的 EXIF 方向。 */
export async function decodeAvatarFile(file: File): Promise<ImageBitmap> {
  if (!file.type.startsWith("image/")) throw new AvatarReadError("type");
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new AvatarReadError("decode");
  }
}

/** 把裁剪器当前那张 5:6 画布缩好、编码，并做同步体积上限检查。 */
export function avatarFromCropCanvas(canvas: HTMLCanvasElement, shape: ResumeAvatar["shape"]): ResumeAvatar {
  if (!canvas.width || !canvas.height || Math.abs(canvas.width / canvas.height - 5 / 6) > 0.001) {
    throw new AvatarReadError("decode");
  }
  const out = document.createElement("canvas");
  out.width = OUT_W;
  out.height = OUT_H;
  const ctx = out.getContext("2d");
  if (!ctx) throw new AvatarReadError("decode");
  ctx.drawImage(canvas, 0, 0, OUT_W, OUT_H);
  const type = pickType(out);
  const src = out.toDataURL(type, 0.85);
  if (src.length > MAX_BYTES) throw new AvatarReadError("too-big");
  return { src, shape };
}

/**
 * 无界面调用时使用的居中裁剪。编辑器会先开裁剪器，再调用 avatarFromCropCanvas；
 * 这个入口保留给其它调用方，输出契约同样是 5:6。
 */
export async function readAvatarFile(file: File, shape: ResumeAvatar["shape"] = "circle"): Promise<ResumeAvatar> {
  const bmp = await decodeAvatarFile(file);
  const canvas = document.createElement("canvas");
  canvas.width = OUT_W;
  canvas.height = OUT_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bmp.close?.();
    throw new AvatarReadError("decode");
  }
  const scale = Math.max(OUT_W / bmp.width, OUT_H / bmp.height);
  const w = bmp.width * scale;
  const h = bmp.height * scale;
  ctx.drawImage(bmp, (OUT_W - w) / 2, (OUT_H - h) / 2, w, h);
  bmp.close?.();
  return avatarFromCropCanvas(canvas, shape);
}

/** 界面上显示的上限，和 MAX_BYTES 同一个源头，不另写一个数 */
export const AVATAR_MAX_KB = Math.round(MAX_BYTES / 1024);

/* ---------------------------------------------------------------------------
   自己的头像：方的，而且小。
   简历照片那份是 5:6、250×300，因为它要印在纸上；账号头像最大只显示到 52 像素，
   存 128×128 够了（二倍屏也清楚），一张不到 10 KB，塞在偏好里不会把同步拖垮。 */
const ME_SIZE = 128;
const ME_MAX_BYTES = 24 * 1024;

/** 读一张图当自己的头像：居中裁成方形、缩到 128、编码，超上限就报错 */
export async function readSquareAvatar(file: File): Promise<string> {
  const bmp = await decodeAvatarFile(file);
  const canvas = document.createElement("canvas");
  canvas.width = ME_SIZE;
  canvas.height = ME_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bmp.close?.();
    throw new AvatarReadError("decode");
  }
  const side = Math.min(bmp.width, bmp.height);
  ctx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, ME_SIZE, ME_SIZE);
  bmp.close?.();
  const type = pickType(canvas);
  const src = canvas.toDataURL(type, 0.82);
  if (src.length > ME_MAX_BYTES) throw new AvatarReadError("too-big");
  return src;
}

export const ME_AVATAR_MAX_KB = Math.round(ME_MAX_BYTES / 1024);
