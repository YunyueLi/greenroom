import type { Session } from "./auth";

export type CloudAuthReply = { data: Record<string, unknown>; token: string };
export class CloudAuthError extends Error {
  constructor(public status: number, message: string, public code = "") { super(message); }
}
export async function cloudAuthCall(url: string, path: string, body?: unknown, token?: string): Promise<CloudAuthReply> {
  const response = await fetch(`${url}/api/auth/${path}`, {
    method: body === undefined ? "GET" : "POST", credentials: "include",
    headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(20_000),
  });
  let parsed = true;
  const data = await response.json().catch(() => { parsed = false; return null; }) as Record<string, unknown> | null;
  if (!response.ok) throw new CloudAuthError(response.status, String(data?.message || data?.error || "认证服务暂时不可用"), typeof data?.code === "string" ? data.code : "");
  if (!parsed || (data === null && path !== "get-session") || (data !== null && (typeof data !== "object" || Array.isArray(data)))) throw new CloudAuthError(502, "认证服务返回了无效响应");
  return { data: data ?? {}, token: response.headers.get("set-auth-token") || token || "" };
}
export function cloudSession(reply: CloudAuthReply): Session | null {
  const user = reply.data.user as { id?: string; email?: string; name?: string } | undefined;
  const session = reply.data.session as { expiresAt?: string; mfaVerified?: boolean } | undefined;
  if (!user?.id || !reply.token || !session?.expiresAt) return null;
  const expiresAt = Date.parse(session.expiresAt);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return null;
  return { provider: "cloudflare", access_token: reply.token, user_id: user.id, email: user.email, display_name: user.name, expires_at: Math.floor(expiresAt / 1000), aal: session.mfaVerified ? "aal2" : "aal1" };
}
export async function fetchCloudSession(url: string, token?: string) {
  return cloudSession(await cloudAuthCall(url, "get-session", undefined, token));
}
