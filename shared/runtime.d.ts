export function sameSecret(a: string | null | undefined, b: string | null | undefined): boolean;
export function escapeHtml(value: unknown): string;
export function toHex(buffer: ArrayBuffer | Uint8Array): string;
export function sha256Hex(value: string | Uint8Array): Promise<string>;
export function bytesToBase64Url(bytes: Uint8Array): string;
export function base64UrlToBytes(value: string): Uint8Array;
export function readBoundedBytes(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; error: "too-large" }>;
export function readBoundedText(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
): Promise<{ ok: true; text: string } | { ok: false; error: "too-large" }>;
