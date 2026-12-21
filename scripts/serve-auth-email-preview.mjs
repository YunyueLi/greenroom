#!/usr/bin/env node
/** Local-only gallery for production Cloudflare AuthMailer emails. */
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import {
  AUTH_EMAIL_ART,
  renderAuthEmail,
  SUPPORTED_AUTH_PURPOSES,
} from "../worker/src/mail/auth-templates.js";

const HOST = "127.0.0.1";
const DEFAULT_PORT = 4179;
const emailArtDirectory = new URL("../app-v2/public/email-art/", import.meta.url);
const emailArtFiles = new Set(Object.values(AUTH_EMAIL_ART).map((art) => art.filename));

const PURPOSE_LABELS = {
  verify: ["确认邮箱", "Verify email"],
  magic: ["登录链接", "Magic link"],
  reset: ["重设密码", "Reset password"],
  change: ["更换登录邮箱", "Change email"],
};

function safeSelection(url) {
  const purpose = SUPPORTED_AUTH_PURPOSES.includes(url.searchParams.get("purpose") || url.searchParams.get("action"))
    ? (url.searchParams.get("purpose") || url.searchParams.get("action"))
    : "magic";
  const lang = url.searchParams.get("lang") === "en" ? "en" : "zh";
  return { purpose, lang };
}

function apiPayload(url) {
  const { purpose, lang } = safeSelection(url);
  const link = `https://greenroom-api.ungetsu.net/api/auth/${purpose}?token=preview-token&gr_lang=${lang}`;
  const rendered = renderAuthEmail({ purpose, url: link, locale: lang });
  const html = Object.values(AUTH_EMAIL_ART).reduce(
    (acc, art) => acc.replaceAll(`https://greenroom.ungetsu.net/email-art/${art.filename}`, `/email-art/${art.filename}`),
    rendered.html,
  );
  return {
    purpose,
    lang,
    deliveries: [{ to: "recipient@example.com", subject: rendered.subject, html, text: rendered.text }],
  };
}

function galleryHtml() {
  const items = SUPPORTED_AUTH_PURPOSES.map((id) => ({ id, zh: PURPOSE_LABELS[id][0], en: PURPOSE_LABELS[id][1] }));
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Greenroom 认证邮件画廊</title></head><body><h1>Greenroom 认证邮件预览</h1><pre id="meta"></pre><iframe id="frame" style="width:100%;height:720px;border:1px solid #ddd" sandbox></iframe><script>const ITEMS=${JSON.stringify(items)};fetch('/api/email?purpose=magic&lang=zh').then(r=>r.json()).then(d=>{document.getElementById('meta').textContent=d.deliveries[0].subject;document.getElementById('frame').srcdoc=d.deliveries[0].html;});</script></body></html>`;
}

export function startAuthEmailPreview({ port = Number(process.env.GR_EMAIL_PREVIEW_PORT || DEFAULT_PORT) } = {}) {
  const server = createServer((req, res) => {
    const url = new URL(req.url || "/", `http://${HOST}:${port}`);
    const headers = {
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-src 'self'; base-uri 'none'; form-action 'none'",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    };
    try {
      if (url.pathname.startsWith("/email-art/")) {
        const filename = decodeURIComponent(url.pathname.slice("/email-art/".length));
        if (!emailArtFiles.has(filename)) throw new Error("Unknown email artwork");
        res.writeHead(200, { ...headers, "Content-Type": "image/jpeg" });
        res.end(readFileSync(new URL(filename, emailArtDirectory)));
        return;
      }
      if (url.pathname === "/api/email") {
        res.writeHead(200, { ...headers, "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify(apiPayload(url)));
        return;
      }
      if (url.pathname === "/" || url.pathname === "/magic-link") {
        res.writeHead(200, { ...headers, "Content-Type": "text/html; charset=utf-8" });
        res.end(galleryHtml());
        return;
      }
      res.writeHead(404, { ...headers, "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
    } catch (error) {
      res.writeHead(400, { ...headers, "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: error instanceof Error ? error.message : "Invalid preview request" }));
    }
  });
  server.listen(port, HOST);
  return server;
}

const isMain = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (isMain) startAuthEmailPreview();
