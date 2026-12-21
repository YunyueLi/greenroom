#!/usr/bin/env node
/** Local-only gallery for the production commerce activation email. */
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { PAID_SKUS } from "../worker/src/commercialization/catalog.js";
import { commerceActivationMessage } from "../worker/src/commercialization/commerce-notifications.js";

const HOST = "127.0.0.1";
const DEFAULT_PORT = 4180;
const ART_FILES = new Set(["monthly.jpg", "annual.jpg", "pass.jpg", "topup.jpg"]);
const ART_DIRECTORY = new URL("../app-v2/public/art/commerce/", import.meta.url);
const ORIGIN = "https://greenroom.ungetsu.net";

function safeSku(value) {
  return PAID_SKUS.includes(value) ? value : "month";
}

function localizeArtwork(html) {
  let output = html;
  for (const filename of ART_FILES) {
    output = output.replaceAll(`${ORIGIN}/art/commerce/${filename}`, `/art/commerce/${filename}`);
  }
  return output;
}

function messageFor(sku) {
  const content = commerceActivationMessage({ SITE_ORIGIN: ORIGIN }, { sku });
  if (!content) throw new Error("Unsupported commerce SKU");
  return { ...content, html: localizeArtwork(content.html) };
}

function jsonScript(value) {
  return JSON.stringify(value).replaceAll("<", "\\u003c");
}

function galleryHtml() {
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Greenroom 会员邮件验收</title>
<style>
:root{color-scheme:light;--paper:#f3efe8;--surface:#fff;--ink:#1b1b19;--muted:#716d66;--line:#d8d1c5;--green:#174936;--red:#b33a28;font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}*{box-sizing:border-box}html,body{margin:0;min-height:100%;background:var(--paper);color:var(--ink)}button,select{font:inherit}.shell{min-height:100vh;padding:24px}.toolbar{display:flex;align-items:flex-start;justify-content:space-between;gap:24px;max-width:1120px;margin:0 auto 18px}.wordmark{font-family:Georgia,"Times New Roman",serif;font-size:22px}.subtitle{margin:6px 0 0;color:var(--muted);font-size:13px;line-height:1.6}.controls{display:flex;align-items:center;gap:9px;flex-wrap:wrap;justify-content:flex-end}.select{min-height:38px;max-width:260px;padding:0 34px 0 12px;border:1px solid var(--line);border-radius:9px;background:#fff;color:var(--ink)}.segmented{display:inline-flex;padding:3px;border:1px solid var(--line);border-radius:10px;background:#e8e2d8}.segmented button{min-height:30px;padding:5px 10px;border:0;border-radius:7px;background:transparent;color:#5e5a54;cursor:pointer}.segmented button[aria-pressed="true"]{background:#fff;color:var(--ink);box-shadow:0 1px 3px rgba(28,25,21,.1)}button:focus-visible,select:focus-visible{outline:3px solid rgba(23,73,54,.24);outline-offset:2px}.meta{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:20px;align-items:end;max-width:1120px;margin:0 auto 14px;padding:14px 0;border-top:1px solid var(--line);border-bottom:1px solid var(--line)}.subject{font-size:15px;font-weight:700}.recipient,.status{margin-top:5px;color:var(--muted);font-size:12px}.badge{padding:6px 9px;border-radius:999px;background:#e5eee9;color:var(--green);font-size:11px;font-weight:700}.stage{display:flex;justify-content:center;max-width:1120px;min-height:760px;margin:0 auto;padding:34px;border:1px solid var(--line);border-radius:16px;background:#e5ded3;overflow:auto}.viewport{width:min(100%,760px);min-height:720px;background:#fff;box-shadow:0 20px 60px rgba(45,39,30,.14),0 2px 8px rgba(45,39,30,.07);transition:width .2s ease}.viewport.mobile{width:390px}.viewport iframe{display:block;width:100%;height:760px;border:0;background:#fff}.plain{display:none;min-height:720px;margin:0;padding:42px;white-space:pre-wrap;color:#252523;font:14px/1.75 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}.viewport[data-mode="text"] iframe{display:none}.viewport[data-mode="text"] .plain{display:block}@media(max-width:720px){.shell{padding:16px 0 26px}.toolbar,.meta{margin-left:14px;margin-right:14px}.toolbar{display:grid}.controls{justify-content:flex-start}.select{width:100%;max-width:none}.meta{grid-template-columns:1fr}.stage{min-height:650px;padding:14px 0;border-left:0;border-right:0;border-radius:0}.viewport{width:100%}.viewport.mobile{width:min(390px,100%)}.viewport iframe{height:720px}.plain{min-height:680px;padding:28px 22px}}@media(prefers-reduced-motion:reduce){.viewport{transition:none}}
</style></head><body><main class="shell"><header class="toolbar"><div><div class="wordmark">greenroom</div><p class="subtitle">会员开通邮件<br>生产投递模板的本地只读验收</p></div><div class="controls"><select class="select" id="sku" aria-label="选择方案"></select><div class="segmented" aria-label="设备视图"><button data-view="desktop" aria-pressed="true">桌面</button><button data-view="mobile" aria-pressed="false">手机</button></div><div class="segmented" aria-label="邮件格式"><button data-mode="html" aria-pressed="true">HTML</button><button data-mode="text" aria-pressed="false">纯文本</button></div></div></header><section class="meta"><div><div class="subject" id="subject">正在载入生产模板</div><div class="recipient">投递对象：当前登录账户的已验证邮箱</div></div><span class="badge">中英双语</span></section><section class="stage"><div class="viewport" id="viewport" data-mode="html"><iframe id="email" title="会员开通邮件预览" sandbox></iframe><pre class="plain" id="plain"></pre></div></section><p class="status" id="status" aria-live="polite"></p></main>
<script>const SKUS=${jsonScript(PAID_SKUS)};let state={sku:'month',view:'desktop',mode:'html'};const select=document.querySelector('#sku'),frame=document.querySelector('#email'),plain=document.querySelector('#plain'),viewport=document.querySelector('#viewport'),status=document.querySelector('#status'),subject=document.querySelector('#subject');for(const sku of SKUS){const option=document.createElement('option');option.value=sku;option.textContent=sku;select.append(option)}select.value=state.sku;function sync(){document.querySelectorAll('[data-view]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.view===state.view)));document.querySelectorAll('[data-mode]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.mode===state.mode)));viewport.classList.toggle('mobile',state.view==='mobile');viewport.dataset.mode=state.mode}async function load(){status.textContent='正在载入生产投递模板…';try{const response=await fetch('/api/email?sku='+encodeURIComponent(state.sku));if(!response.ok)throw new Error('HTTP '+response.status);const content=await response.json();subject.textContent=content.subject;frame.srcdoc=content.html;plain.textContent=content.text;status.textContent='当前方案：'+state.sku}catch(error){status.textContent='载入失败：'+error.message}}document.addEventListener('click',event=>{const button=event.target.closest('button');if(!button)return;if(button.dataset.view)state.view=button.dataset.view;if(button.dataset.mode)state.mode=button.dataset.mode;sync()});select.addEventListener('change',()=>{state.sku=select.value;load()});sync();load();</script></body></html>`;
}

export function startCommerceEmailPreview({ port = Number(process.env.GR_COMMERCE_EMAIL_PREVIEW_PORT || DEFAULT_PORT) } = {}) {
  const server = createServer((req, res) => {
    const url = new URL(req.url || "/", `http://${HOST}:${port}`);
    const headers = {
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'self'; img-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-src 'self'; base-uri 'none'; form-action 'none'",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    };
    try {
      if (url.pathname.startsWith("/art/commerce/")) {
        const filename = decodeURIComponent(url.pathname.slice("/art/commerce/".length));
        if (!ART_FILES.has(filename)) throw new Error("Unknown commerce artwork");
        res.writeHead(200, { ...headers, "Content-Type": "image/jpeg" });
        res.end(readFileSync(new URL(filename, ART_DIRECTORY)));
        return;
      }
      if (url.pathname === "/api/email") {
        res.writeHead(200, { ...headers, "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify(messageFor(safeSku(url.searchParams.get("sku")))));
        return;
      }
      if (url.pathname === "/") {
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
  server.listen(port, HOST, () => {
    const address = server.address();
    const actualPort = typeof address === "object" && address ? address.port : port;
    console.log(`Greenroom commerce email gallery: http://${HOST}:${actualPort}/`);
  });
  return server;
}

const isMain = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (isMain) startCommerceEmailPreview();
