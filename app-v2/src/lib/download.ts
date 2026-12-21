/* ============================================================================
   存成文件
   ----------------------------------------------------------------------------
   浏览器里「下载一个文件」这套动作（Blob → objectURL → 造个 a 点一下 → 撤销 URL）
   写第三遍就该收拢了。文件名里的路径符号一并挡掉，公司名带斜杠会把下载搞坏。
   ============================================================================ */

export function downloadFile(name: string, text: string, mime: string) {
  const safe = name.replace(/[/\\:*?"<>|]/g, "-");
  const url = URL.createObjectURL(new Blob([text], { type: `${mime};charset=utf-8` }));
  const a = document.createElement("a");
  a.href = url;
  a.download = safe;
  a.click();
  /* Safari may read the object URL after click() returns. Revoke it on the next frame. */
  const release = () => URL.revokeObjectURL(url);
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(release);
  else setTimeout(release, 0);
  return safe;
}

/** 本地日期，用来给导出文件命名。toISOString 会先转成 UTC，晚上导出会写成前一天。 */
export function fileStamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
