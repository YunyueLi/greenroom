#!/usr/bin/env node
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { once } from "node:events";
import {
  AUTH_EMAIL_ART,
  detectAuthEmailLocale,
  renderAuthEmail,
  SUPPORTED_AUTH_PURPOSES,
} from "../worker/src/mail/auth-templates.js";
import {
  classifyResendEmailResponse,
  transientDeliveryFailure,
} from "../worker/src/mail/resend.js";
import { startAuthEmailPreview } from "./serve-auth-email-preview.mjs";

for (const art of Object.values(AUTH_EMAIL_ART)) {
  const file = new URL(`../app-v2/public/email-art/${art.filename}`, import.meta.url);
  assert.ok(existsSync(file), `missing auth email artwork: ${art.filename}`);
}

for (const purpose of SUPPORTED_AUTH_PURPOSES) {
  for (const locale of ["zh", "en"]) {
    const url = `https://greenroom-api.ungetsu.net/api/auth/${purpose}?token=synthetic-token&gr_lang=${locale}`;
    const mail = renderAuthEmail({ purpose, url, locale });
    assert.ok(mail.subject.length >= 6, `${purpose}/${locale} subject`);
    assert.ok(mail.html.includes("<!doctype html>"), `${purpose}/${locale} html`);
    assert.ok(mail.html.includes(`lang="${locale}"`), `${purpose}/${locale} html lang`);
    assert.ok(mail.html.includes("https://greenroom.ungetsu.net/email-art/"), `${purpose}/${locale} artwork`);
    assert.ok(mail.html.includes("https://greenroom-api.ungetsu.net/api/auth/"), `${purpose}/${locale} link`);
    assert.ok(mail.text.includes(url), `${purpose}/${locale} plain text fallback`);
    assert.ok(!/supabase|localhost|127\.0\.0\.1/i.test(mail.html), `${purpose}/${locale} must not leak legacy hosts`);
  }
}

assert.equal(
  detectAuthEmailLocale("https://greenroom-api.ungetsu.net/api/auth/magic?callbackURL=https%3A%2F%2Fgreenroom.ungetsu.net%2Fapp%3Fgr_lang%3Den"),
  "en",
);
assert.equal(detectAuthEmailLocale("https://greenroom-api.ungetsu.net/api/auth/verify?token=abc"), "zh");
assert.throws(() => renderAuthEmail({ purpose: "unknown", url: "https://greenroom-api.ungetsu.net/api/auth/x" }));

assert.equal(classifyResendEmailResponse(200, { id: "49a3999c-0ce1-4ea6-ab68-afcd6dc2e794" }).ok, true);
assert.equal(classifyResendEmailResponse(200, {}).ok, false);
assert.equal(classifyResendEmailResponse(429, { name: "rate_limit_exceeded" }).retryable, true);
assert.equal(classifyResendEmailResponse(503, { name: "application_error" }).retryable, true);
assert.equal(classifyResendEmailResponse(422, { name: "validation_error" }).retryable, false);
assert.equal(transientDeliveryFailure(429), true);
assert.equal(transientDeliveryFailure(503), true);
assert.equal(transientDeliveryFailure(422), false);

const mailerSrc = readFileSync(new URL("../worker/src/auth-mailer.js", import.meta.url), "utf8");
assert.ok(!mailerSrc.includes("student-verification"), "AuthMailer must not depend on student-verification module");
assert.ok(mailerSrc.includes("renderAuthEmail") && mailerSrc.includes("html: rendered.html"), "AuthMailer must send rendered HTML emails");

const preview = startAuthEmailPreview({ port: 0 });
try {
  await once(preview, "listening");
  const { port } = preview.address();
  const base = `http://127.0.0.1:${port}`;
  const res = await fetch(`${base}/api/email?purpose=reset&lang=en`);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.deliveries.length, 1);
  assert.ok(data.deliveries[0].html.includes("/email-art/auth-email-recovery-v1.jpg"));
  const artRes = await fetch(`${base}/email-art/auth-email-recovery-v1.jpg`);
  assert.equal(artRes.status, 200);
} finally {
  preview.close();
}

console.log(`认证邮件模板与传输检查通过：${SUPPORTED_AUTH_PURPOSES.length} 类生产事件 × 中英双语 HTML/纯文本均就绪。`);
