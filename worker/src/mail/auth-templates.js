import { escapeHtml } from "../../../shared/runtime.js";

/* ============================================================================
   Greenroom 认证邮件模板（Cloudflare AuthMailer 生产唯一源）
   ----------------------------------------------------------------------------
   保留品牌暖纸底（#f6f4ef）、衬线排版与四张专属插画，覆盖 verify / reset /
   magic / change 四类账号任务，同时输出 HTML 与纯文本双格式。
   ============================================================================ */

export const AUTH_EMAIL_ART = Object.freeze({
  access: {
    filename: "auth-email-access-v1.jpg",
    alt: { zh: "绿色帷幕开启，通往 Greenroom", en: "Green curtains opening into Greenroom" },
  },
  recovery: {
    filename: "auth-email-recovery-v1.jpg",
    alt: { zh: "罗盘指向返回 Greenroom 的路径", en: "A compass pointing along the path back to Greenroom" },
  },
  account: {
    filename: "auth-email-account-v1.jpg",
    alt: { zh: "黄铜钥匙与 Greenroom 账号凭证", en: "A brass key beside a Greenroom account credential" },
  },
  security: {
    filename: "auth-email-security-v1.jpg",
    alt: { zh: "两盏灯照亮关闭的绿色门", en: "Two lights illuminating a closed green door" },
  },
});

export const SUPPORTED_AUTH_PURPOSES = Object.freeze(["verify", "reset", "magic", "change"]);

const EMAIL_SERIF =
  "'Iowan Old Style','Palatino Linotype','Book Antiqua','Noto Serif SC','Source Han Serif SC','Songti SC','STSong',Georgia,'Times New Roman',serif";

const PURPOSE_ART = Object.freeze({
  verify: "access",
  magic: "access",
  reset: "recovery",
  change: "account",
});

const COPY = Object.freeze({
  verify: {
    zh: {
      subject: "确认你的 Greenroom 邮箱",
      preheader: "确认邮箱，完成 Greenroom 账号创建。",
      title: "确认邮箱",
      body: "确认这个邮箱地址，完成 Greenroom 账号创建。",
      button: "确认邮箱",
      safety: "如果不是你本人创建的账号，可以直接忽略这封邮件。",
      fallback: "按钮无法打开时，请使用下方安全链接：",
    },
    en: {
      subject: "Confirm your Greenroom email",
      preheader: "Confirm your email to finish creating your Greenroom account.",
      title: "Confirm your email",
      body: "Confirm this email address to finish creating your Greenroom account.",
      button: "Confirm email",
      safety: "If you did not create this account, you can safely ignore this email.",
      fallback: "If the button does not open, use the secure link below:",
    },
  },
  magic: {
    zh: {
      subject: "你的 Greenroom 登录链接",
      preheader: "一次性安全链接，用于登录 Greenroom。",
      title: "登录 Greenroom",
      body: "使用下方一次性链接进入你的求职工作区。",
      button: "登录 Greenroom",
      safety: "如果不是你本人发起的登录，请忽略这封邮件；链接不会在未点击时生效。",
      fallback: "按钮无法打开时，请使用下方安全链接：",
    },
    en: {
      subject: "Your Greenroom sign-in link",
      preheader: "A one-time secure link to sign in to Greenroom.",
      title: "Sign in to Greenroom",
      body: "Use the one-time link below to open your job-search workspace.",
      button: "Sign in to Greenroom",
      safety: "If you did not request this sign-in link, ignore this email; nothing changes unless it is opened.",
      fallback: "If the button does not open, use the secure link below:",
    },
  },
  reset: {
    zh: {
      subject: "重设你的 Greenroom 密码",
      preheader: "使用此安全链接为你的 Greenroom 账号设置新密码。",
      title: "重设密码",
      body: "我们收到了你的密码重设请求。打开下方链接，为 Greenroom 设置新密码。",
      button: "设置新密码",
      safety: "如果不是你本人申请的重设，请忽略这封邮件，你的原密码仍有效。",
      fallback: "按钮无法打开时，请使用下方安全链接：",
    },
    en: {
      subject: "Reset your Greenroom password",
      preheader: "Use this secure link to set a new password for your Greenroom account.",
      title: "Reset your password",
      body: "We received a request to reset your password. Open the link below to choose a new password for Greenroom.",
      button: "Set a new password",
      safety: "If you did not request a password reset, ignore this email; your current password remains unchanged.",
      fallback: "If the button does not open, use the secure link below:",
    },
  },
  change: {
    zh: {
      subject: "确认更换你的 Greenroom 登录邮箱",
      preheader: "确认将此邮箱设为你的 Greenroom 登录邮箱。",
      title: "确认更换登录邮箱",
      body: "打开下方链接，确认将 Greenroom 账号的登录邮箱更改为这个地址。",
      button: "确认新邮箱",
      safety: "如果不是你本人发起的邮箱变更，请忽略这封邮件，并检查账号安全。",
      fallback: "按钮无法打开时，请使用下方安全链接：",
    },
    en: {
      subject: "Confirm your new Greenroom email",
      preheader: "Confirm this address as your new Greenroom sign-in email.",
      title: "Confirm email change",
      body: "Open the link below to confirm updating your Greenroom sign-in email address.",
      button: "Confirm new email",
      safety: "If you did not request an email change, ignore this email and check your account security.",
      fallback: "If the button does not open, use the secure link below:",
    },
  },
});

export function detectAuthEmailLocale(urlString, explicitLocale) {
  if (explicitLocale === "en" || explicitLocale === "zh") return explicitLocale;
  try {
    const outer = new URL(urlString);
    const direct = outer.searchParams.get("gr_lang");
    if (direct === "en" || direct === "zh") return direct;
    const callback = outer.searchParams.get("callbackURL") || outer.searchParams.get("redirectTo") || "";
    if (callback) {
      const inner = new URL(callback, "https://greenroom.ungetsu.net");
      const nested = inner.searchParams.get("gr_lang");
      if (nested === "en" || nested === "zh") return nested;
    }
  } catch {
    /* ignore malformed callback */
  }
  return "zh";
}

export function renderAuthEmail({ purpose, url, locale, siteOrigin = "https://greenroom.ungetsu.net" }) {
  if (!Object.hasOwn(COPY, purpose)) {
    throw new Error(`Unsupported auth email purpose: ${purpose}`);
  }
  const lang = detectAuthEmailLocale(url, locale);
  const copy = COPY[purpose][lang];
  const artKey = PURPOSE_ART[purpose];
  const art = AUTH_EMAIL_ART[artKey];
  const safeOrigin = String(siteOrigin || "https://greenroom.ungetsu.net").replace(/\/+$/, "");
  const artUrl = `${safeOrigin}/email-art/${art.filename}`;
  const safeLink = escapeHtml(url);
  const headingTypography =
    lang === "zh"
      ? "font-size:29px;line-height:41px;letter-spacing:0;"
      : "font-size:30px;line-height:38px;letter-spacing:-0.3px;";

  const html = `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${escapeHtml(copy.subject)}</title></head>
<body style="margin:0;background:#f6f4ef;color:#1c1c1c;font-family:${EMAIL_SERIF};font-weight:400;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(copy.preheader)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;background:#f6f4ef;"><tr><td align="center" style="padding:48px 24px 36px;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:500px;">
<tr><td style="padding:0 0 30px;color:#1c1c1c;font-size:20px;font-weight:600;line-height:25px;letter-spacing:-0.2px;">greenroom</td></tr>
<tr><td style="padding:0 0 34px;"><img src="${artUrl}" width="500" height="250" alt="${escapeHtml(art.alt[lang])}" style="display:block;width:100%;max-width:500px;height:auto;border:0;border-radius:2px;background:#edeae1;color:#777570;font-family:${EMAIL_SERIF};font-size:13px;line-height:20px;"></td></tr>
<tr><td><h1 style="margin:0 0 16px;color:#1c1c1c;font-family:${EMAIL_SERIF};${headingTypography}font-weight:400;">${escapeHtml(copy.title)}</h1>
<p style="margin:0 0 28px;color:#2d2d2d;font-size:16px;line-height:26px;">${escapeHtml(copy.body)}</p>
<table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td bgcolor="#1c1c1c" style="border-radius:999px;"><a href="${safeLink}" style="display:inline-block;padding:11px 21px;color:#f6f4ef;font-family:${EMAIL_SERIF};font-size:16px;font-weight:400;line-height:21px;text-decoration:none;">${escapeHtml(copy.button)}</a></td></tr></table>
<p style="margin:24px 0 0;color:#777570;font-size:14px;line-height:22px;">${escapeHtml(copy.safety)}</p></td></tr>
<tr><td style="padding-top:44px;"><div style="height:1px;background:#d9d4c8;font-size:0;line-height:0;">&nbsp;</div>
<p style="margin:20px 0 0;color:#777570;font-size:13px;line-height:20px;">${escapeHtml(copy.fallback)} <a href="${safeLink}" style="color:#2d2d2d;font-weight:400;text-decoration:underline;">${escapeHtml(copy.button)}</a></p>
<p style="margin:28px 0 0;color:#777570;font-size:13px;line-height:20px;"><a href="${safeOrigin}" style="color:#777570;text-decoration:none;">greenroom.ungetsu.net</a></p></td></tr>
</table></td></tr></table></body></html>`;

  const text = [copy.title, "", copy.body, `${copy.button}: ${url}`, "", copy.safety].join("\n");
  return { subject: copy.subject, html, text, locale: lang, artKey };
}
