/**
 * 生成可跨刷新、重试和多标签页使用的安全 UUID。
 *
 * `crypto.randomUUID` 在较老的 Safari / WebView 中不存在，但它们通常已经支持
 * `crypto.getRandomValues`。这里用同一份密码学随机源补出 RFC 4122 v4 格式；如果
 * 连安全随机字节也不可用，就明确失败，不能退化到时间戳或 Math.random 后冒重复
 * 操作、重复写入和重复扣费的风险。
 */
export interface SecureRandomSource {
  randomUUID?: () => string;
  getRandomValues?: <T extends ArrayBufferView>(array: T) => T;
}

export function secureRandomUuid(
  source: SecureRandomSource | undefined = typeof globalThis === "undefined" ? undefined : globalThis.crypto,
): string {
  if (typeof source?.randomUUID === "function") return source.randomUUID();
  if (typeof source?.getRandomValues !== "function") {
    throw new Error("secure random identity unavailable");
  }

  const bytes = new Uint8Array(16);
  source.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
