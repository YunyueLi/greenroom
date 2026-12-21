import { WorkerEntrypoint } from "cloudflare:workers";
import { sha256Hex } from "../../shared/runtime.js";
import { renderAuthEmail, SUPPORTED_AUTH_PURPOSES } from "./mail/auth-templates.js";
import { sendTransactionalEmail } from "./mail/resend.js";

const ALLOWED_PURPOSES = new Set(SUPPORTED_AUTH_PURPOSES);

/** Private named service entrypoint; the public Worker router never exposes it.
 * Reuses the existing transactional-mail credential without creating another
 * API key or giving the auth service access to other production secrets. */
export class AuthMailer extends WorkerEntrypoint {
  async fetch(request) {
    if (request.method !== "POST" || request.url !== "https://auth-mail.internal/send") {
      return new Response(null, { status: 404 });
    }
    const fromEmail = String(this.env.AUTH_EMAIL_FROM || this.env.STUDENT_EMAIL_FROM || "").trim();
    if (!this.env.AUTH_BASE_URL || !this.env.RESEND_API_KEY || !fromEmail) {
      return new Response(null, { status: 503 });
    }
    const text = await request.text();
    if (text.length > 8192) return new Response(null, { status: 413 });
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      return new Response(null, { status: 400 });
    }
    if (
      typeof body.email !== "string" ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email) ||
      !ALLOWED_PURPOSES.has(body.purpose)
    ) {
      return new Response(null, { status: 400 });
    }
    let url;
    try {
      url = new URL(body.url);
    } catch {
      return new Response(null, { status: 400 });
    }
    if (url.origin !== this.env.AUTH_BASE_URL || !url.pathname.startsWith("/api/auth/")) {
      return new Response(null, { status: 403 });
    }
    const id = await sha256Hex(`${body.email}\n${body.url}\n${body.purpose}`);
    const rendered = renderAuthEmail({
      purpose: body.purpose,
      url: url.toString(),
      locale: body.locale,
      siteOrigin: this.env.SITE_ORIGIN || "https://greenroom.ungetsu.net",
    });
    const sent = await sendTransactionalEmail(this.env, {
      id,
      idempotencyPrefix: "greenroom-auth",
      from: { email: fromEmail },
      to: body.email,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
    });
    return Response.json({ sent }, { status: sent ? 200 : 502 });
  }
}
