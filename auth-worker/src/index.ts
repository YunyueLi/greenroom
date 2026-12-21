import { DurableObject, WorkerEntrypoint } from "cloudflare:workers";
import service from "./service.ts";

function denied(status = 403) {
  return Response.json({ error: "Validation access denied" }, { status, headers: { "Cache-Control": "no-store" } });
}

async function sameSecret(left: string, right: string): Promise<boolean> {
  if (right.length < 32 || left.length > 256) return false;
  const encode = new TextEncoder();
  const [a, b] = await Promise.all([left, right].map((value) => crypto.subtle.digest("SHA-256", encode.encode(value))));
  return crypto.subtle.timingSafeEqual(a, b);
}

// A coordination object per opaque client session (source IP before login).
// Routing grants no access: Auth still verifies every session. Password and
// content work runs under DO limits; ingress only checks the lab access gate
// and forwards the request stream.
export class ClientSession extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS auth_window (id INTEGER PRIMARY KEY, start INTEGER NOT NULL, attempts INTEGER NOT NULL)");
  }

  async handle(request: Request): Promise<Response> {
    if (request.method === "POST" && new URL(request.url).pathname.startsWith("/api/auth/")) {
      const minute = Math.floor(Date.now() / 60_000);
      const row = this.ctx.storage.sql.exec<{ attempts: number }>(
        "INSERT INTO auth_window(id,start,attempts) VALUES(1,?,1) ON CONFLICT(id) DO UPDATE SET start=excluded.start, attempts=CASE WHEN auth_window.start=excluded.start THEN auth_window.attempts+1 ELSE 1 END RETURNING attempts",
        minute,
      ).one();
      if (row.attempts > 20) return Response.json({ error: "Too many authentication attempts" }, { status: 429, headers: { "Retry-After": "60" } });
    }
    return service.fetch(request, this.env);
  }
}

const gateway = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.origin !== env.AUTH_BASE_URL) return denied();
    if (env.LAB_MODE === "local-only") {
      if (!["127.0.0.1", "localhost"].includes(url.hostname)) return denied();
    } else if (env.LAB_MODE === "isolated-cloud") {
      const expires = Date.parse(env.LAB_EXPIRES_AT);
      if (url.protocol !== "https:" || !Number.isFinite(expires) || Date.now() >= expires ||
          !await sameSecret(request.headers.get("X-Greenroom-Lab-Key") ?? "", env.LAB_ACCESS_KEY)) return denied();
    } else return denied();
    return routeToSession(request, env);
  },
} satisfies ExportedHandler<Env>;

async function routeToSession(request: Request, env: Env) {
    const url = new URL(request.url);
    if (url.origin !== env.AUTH_BASE_URL) return denied();
    const cookie = request.headers.get("Cookie") ?? request.headers.get("Authorization") ?? "";
    if (cookie.length > 8192) return denied(431);
    const ip = request.headers.get("CF-Connecting-IP") || "local-client";
    const identity = url.pathname.startsWith("/api/auth/") ? `auth-ip:${ip}` : `session:${cookie || ip}`;
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(identity));
    const key = [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    return env.CLIENT_SESSIONS.getByName(key).handle(request);
}

export default class AuthService extends WorkerEntrypoint<Env> {
  fetch(request: Request) { return gateway.fetch(request, this.env); }
  // RPC is accessible only through an explicitly configured Worker binding.
  // Public fetch remains closed in service-only mode.
  handleRequest(request: Request) {
    if (this.env.LAB_MODE !== "service-only") return gateway.fetch(request, this.env);
    if (this.env.AUTH_MODE !== "verified-email" || !this.env.AUTH_BASE_URL.startsWith("https://") ||
      !this.env.APP_ORIGIN.startsWith("https://") || !this.env.AUTH_MAILER || !this.env.TURNSTILE_SECRET_KEY ||
      !this.env.GOOGLE_CLIENT_ID || !this.env.GOOGLE_CLIENT_SECRET || !this.env.GITHUB_CLIENT_ID || !this.env.GITHUB_CLIENT_SECRET) return Promise.resolve(denied(503));
    return routeToSession(request, this.env);
  }
  async identity(token: string) {
    if (typeof token !== "string" || token.length > 8192) return null;
    const response = await this.handleRequest(new Request(this.env.AUTH_BASE_URL + "/api/workspace/identity", { headers: { Authorization: "Bearer " + token } }));
    return response.ok ? response.json() : null;
  }
  async userEmail(userId: string) {
    if (!/^[a-f0-9-]{36}$/i.test(userId)) return null;
    const user = await this.env.DB.prepare('SELECT email,emailVerified,disabled FROM "user" WHERE id=?').bind(userId).first<{ email:string;emailVerified:number;disabled:number }>();
    return user?.emailVerified && !user.disabled ? user.email : null;
  }
}
