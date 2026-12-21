/** 一张图最大多少字节（编码后）。界面截图几百 KB，两兆以上不是截图 */
export const IMAGE_MAX_BYTES = 6 * 1024 * 1024;

/** 这个文件是图吗。粘贴与选文件两条路共用一个判断 */
export function isImage(f: File): boolean {
  return /^image\/(png|jpeg|webp|gif)$/.test(f.type);
}

/** 读成 data URL。图不落盘，只在内存里传给服务端 */
export function toDataUrl(f: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result ?? ""));
    fr.onerror = () => reject(new Error("read failed"));
    fr.readAsDataURL(f);
  });
}

