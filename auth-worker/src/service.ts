import { createAuth } from "./auth.ts";
import { deleteRecord, InputError, MAX_DOCUMENT_BYTES, pullRecords, putRecord, recordId, manifestRecords, readRecord, exportRecords } from "./store.ts";

async function readJson(request: Request, limit: number): Promise<unknown> {
  if (!request.headers.get("content-type")?.startsWith("application/json")) throw new InputError("JSON content type required", 415);
  const reader = request.body?.getReader();
  if (!reader) throw new InputError("Body required");
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > limit) { await reader.cancel(); throw new InputError("Request too large", 413); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  try { return JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes)); }
  catch (error) {
    if (error instanceof SyntaxError || error instanceof TypeError) throw new InputError("Invalid JSON");
    throw error;
  }
}

function json(value: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(value, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

async function signedBearer(token: string, secret: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(token)));
  // Match Better Call's signed cookie exactly. The bearer plugin first verifies
  // the HMAC, then the cookie layer expects standard base64 (including padding).
  return encodeURIComponent(token + "." + btoa(String.fromCharCode(...signature)));
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    try {
      const auth = createAuth(env);
      if (url.pathname.startsWith("/api/auth/")) {
        const current = await auth.api.getSession({ headers: request.headers });
        if (current?.user.disabled && !url.pathname.endsWith("/sign-out")) return json({ error: "Account unavailable" }, 403);
        const allowedBeforeMfa = new Set(["/api/auth/get-session", "/api/auth/factors", "/api/auth/sign-out", "/api/auth/two-factor/verify-totp", "/api/auth/two-factor/verify-backup-code"]);
        if (current?.user.twoFactorEnabled && !current.session.mfaVerified && !allowedBeforeMfa.has(url.pathname)) return json({ error: "Two-factor verification required" }, 403);
        if (current && request.method === "POST" && ["/api/auth/two-factor/verify-totp", "/api/auth/two-factor/verify-backup-code"].includes(url.pathname)) {
          const count = await env.DB.prepare("INSERT INTO auth_attempt(user_id,minute,attempts) VALUES(?,?,1) ON CONFLICT(user_id) DO UPDATE SET minute=excluded.minute,attempts=CASE WHEN auth_attempt.minute=excluded.minute THEN auth_attempt.attempts+1 ELSE 1 END RETURNING attempts")
            .bind(current.user.id,Math.floor(Date.now()/60_000)).first<{attempts:number}>();
          if (!count || count.attempts>5) return json({error:"Too many verification attempts"},429,{"Retry-After":"60"});
        }
        if (url.pathname === "/api/auth/get-session" && request.method === "GET") {
          return json(current, 200, current ? { "set-auth-token": await signedBearer(current.session.token, env.BETTER_AUTH_SECRET), "Access-Control-Expose-Headers": "set-auth-token" } : {});
        }
        if (url.pathname === "/api/auth/factors" && request.method === "GET") {
          if (!current) return json({ error: "Login required" },401);
          const factors=await env.DB.prepare('SELECT id,verified FROM "twoFactor" WHERE userId=?').bind(current.user.id).all<{id:string;verified:number}>();
          // Match Better Auth's allowPasswordless policy without exposing credentials.
          const credential = await env.DB.prepare('SELECT id FROM "account" WHERE userId=? AND providerId=? AND password IS NOT NULL AND password!=? LIMIT 1')
            .bind(current.user.id, "credential", "").first();
          return json({ userId:current.user.id, passwordRequired:!!credential, factors:factors.results.map(row=>({id:row.id,friendlyName:"Authenticator app",factorType:"totp",status:row.verified?"verified":"unverified",createdAt:""})) });
        }
        if (request.method === "POST") {
          const body = await readJson(request, 16 * 1024);
          if (env.AUTH_MODE === "verified-email" && ["/api/auth/sign-in/email", "/api/auth/sign-up/email", "/api/auth/sign-in/magic-link", "/api/auth/request-password-reset"].includes(url.pathname)) {
            const token = (body as { captchaToken?: unknown }).captchaToken;
            if (typeof token !== "string" || !token || !env.TURNSTILE_SECRET_KEY || !env.APP_ORIGIN) return json({ error: "Security verification required" },403);
            const check = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
              method:"POST", headers:{"Content-Type":"application/json"}, signal:AbortSignal.timeout(10_000),
              body:JSON.stringify({secret:env.TURNSTILE_SECRET_KEY,response:token,remoteip:request.headers.get("CF-Connecting-IP") || undefined}),
            });
            const verified = await check.json() as {success?:boolean;hostname?:string};
            if (!check.ok || !verified.success || verified.hostname !== new URL(env.APP_ORIGIN).hostname) return json({error:"Security verification failed"},403);
          }
          const headers = new Headers(request.headers);
          headers.delete("Content-Length");
          request = new Request(request.url, { method: "POST", headers, body: JSON.stringify(body) });
        }
        return auth.handler(request);
      }
      const session = await auth.api.getSession({ headers: request.headers });
      if (!session) return json({ error: "Login required" }, 401);
      if (session.user.disabled || (env.AUTH_MODE === "verified-email" && !session.user.emailVerified)) return json({ error: "Verified account required" }, 403);
      if (session.user.twoFactorEnabled && !session.session.mfaVerified) return json({ error: "Two-factor verification required" }, 403);
      const userId = session.user.id;
      if (url.pathname === "/api/workspace/identity" && request.method === "GET") {
        return json({ userId, email: session.user.email, aal: session.session.mfaVerified ? "aal2" : "aal1", sessionId: session.session.id, expiresAt: session.session.expiresAt });
      }
      if (request.method === "POST" && request.headers.get("origin") !== env.AUTH_BASE_URL) {
        if (!env.APP_ORIGIN || request.headers.get("origin") !== env.APP_ORIGIN) return json({ error: "Origin rejected" }, 403);
      }
      if (url.pathname === "/api/workspace/manifest" && request.method === "GET") return json(await manifestRecords(env.DB,userId));
      if (url.pathname === "/api/workspace/read" && request.method === "POST") {
        const body=await readJson(request,4096);
        const id=recordId(body);
        const {revision}=body as {revision?:unknown};
        if(typeof revision!=="string" || !revision) throw new InputError("Revision required");
        return json(await readRecord(env.DB,userId,id,revision));
      }
      if (url.pathname === "/api/workspace/pull" && request.method === "POST") {
        return json(await pullRecords(env.DB, userId, await readJson(request, 256 * 1024)));
      }
      if (url.pathname === "/api/workspace/save" && request.method === "POST") {
        const body = await readJson(request, MAX_DOCUMENT_BYTES + 16 * 1024);
        const id = recordId(body);
        const { data, expectedRevision } = body as { data?: unknown; expectedRevision?: unknown };
        if (data === undefined || !(expectedRevision === null || typeof expectedRevision === "string")) throw new InputError("Data and expected revision required");
        return json(await putRecord(env.DB, userId, id, data, expectedRevision));
      }
      if (url.pathname === "/api/workspace/delete" && request.method === "POST") {
        const body = await readJson(request, 4096);
        const id = recordId(body);
        const { expectedRevision } = body as { expectedRevision?: unknown };
        if (typeof expectedRevision !== "string" || !expectedRevision) throw new InputError("Expected revision required");
        return json(await deleteRecord(env.DB, userId, id, expectedRevision));
      }
      if (url.pathname === "/api/workspace/export" && request.method === "GET") {
        return new Response(await exportRecords(env.DB, userId), { headers: {
          "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store",
          "Content-Disposition": 'attachment; filename="greenroom-workspace.json"',
          "X-Content-Type-Options": "nosniff",
        } });
      }
      return json({ error: "Not found" }, 404);
    } catch (error) {
      if (error instanceof InputError) return json({ error: error.message }, error.status);
      // Unexpected errors stay visible to the test runner, never as a success.
      throw error;
    }
  },
} satisfies ExportedHandler<Env>;
