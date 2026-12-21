import { escapeHtml } from "../../../shared/runtime.js";
import { SKU } from "./catalog.js";
import {
  authoritativeAccountEmail,
  sendTransactionalEmail,
} from "../mail/resend.js";

const PLAN_NAMES = Object.freeze({
  byok_lifetime: ["Greenroom BYOK 永久授权", "Greenroom BYOK Lifetime"],
  month: ["Greenroom 连续包月", "Greenroom Monthly"],
  month_student: ["Greenroom 学生连续包月", "Greenroom Student Monthly"],
  annual: ["Greenroom 连续包年", "Greenroom Annual"],
  annual_student: ["Greenroom 学生连续包年", "Greenroom Student Annual"],
  pass: ["Greenroom 90 天校招季通行证", "Greenroom Graduate Recruitment Season Pass"],
  pass_student: ["Greenroom 学生 90 天校招季通行证", "Greenroom Graduate Recruitment Season Pass — Student"],
  topup_1k: ["Greenroom 1,000 Credits 加油包", "Greenroom 1,000 Credits Top-Up"],
  topup_3k: ["Greenroom 3,000 Credits 加油包", "Greenroom 3,000 Credits Top-Up"],
  topup_5k: ["Greenroom 5,000 Credits 加油包", "Greenroom 5,000 Credits Top-Up"],
  refill_300: ["Greenroom 300 Credits 应急补充", "Greenroom Emergency 300 Credits"],
  pass_upgrade: ["Greenroom 校招季通行证升级", "Greenroom Graduate Recruitment Season Pass Upgrade"],
  pass_upgrade_student: ["Greenroom 学生校招季通行证升级", "Greenroom Graduate Recruitment Season Pass Upgrade — Student"],
});

const ART_FAMILY = Object.freeze({
  byok_lifetime: "byok",
  month: "monthly",
  month_student: "monthly",
  annual: "annual",
  annual_student: "annual",
  pass: "pass",
  pass_student: "pass",
  topup_1k: "topup",
  topup_3k: "topup",
  topup_5k: "topup",
  refill_300: "topup",
  pass_upgrade: "pass",
  pass_upgrade_student: "pass",
});

function fromAddress(env) {
  const email = String(env.COMMERCE_EMAIL_FROM || env.STUDENT_EMAIL_FROM || "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+$/.test(email) ? { email } : null;
}

function siteOrigin(env) {
  try {
    const url = new URL(env.SITE_ORIGIN || "https://greenroom.ungetsu.net");
    return url.protocol === "https:" ? url.origin : "https://greenroom.ungetsu.net";
  } catch {
    return "https://greenroom.ungetsu.net";
  }
}

function billingCopy(sku, spec) {
  if (sku === "month" || sku === "month_student") {
    return ["按月自动续费，可随时管理或取消", "Renews monthly until canceled"];
  }
  if (sku === "annual" || sku === "annual_student") {
    return ["按年自动续费，可随时管理或取消", "Renews annually until canceled"];
  }
  if (sku === "pass_upgrade" || sku === "pass_upgrade_student") {
    return ["一次购买，原月度方案停止后续续费", "One-time purchase; monthly renewal stops"];
  }
  return ["一次购买，不自动续费", "One-time purchase; no renewal"];
}

export function commerceActivationMessage(env, row) {
  const spec = SKU[row.sku];
  const names = PLAN_NAMES[row.sku];
  if (!spec || !names) return null;
  const origin = siteOrigin(env);
  const license = spec.kind === "license";
  const appUrl = `${origin}${license ? "/app/settings/model" : "/app"}`;
  const planUrl = `${origin}/app/settings/plan`;
  const artUrl = `${origin}/art/commerce/${ART_FAMILY[row.sku]}.jpg`;
  const credits = Number(spec.grantCredits || 0).toLocaleString("en-US");
  const grantZh = license ? "BYOK 永久授权已开通，模型费用向服务商支付" : `${credits} Credits`;
  const grantEn = license ? "Lifetime BYOK access; model usage billed by your provider" : `${credits} Credits issued`;
  const introZh = license ? "BYOK 永久授权已开通。请连接自己的模型服务；托管模型、转写等平台服务另行计费。" : "方案权益与 Credits 已发放至当前账户。接下来，继续完成你最重要的求职准备。";
  const billing = billingCopy(row.sku, spec);
  const subject = `Greenroom 已开通：${names[0]} / Your Greenroom access is ready`;
  const text = [
    "你的 Greenroom 已就位。",
    `方案：${names[0]}`,
    `本次开通：${grantZh}`,
    `购买方式：${billing[0]}`,
    "",
    "进入 Greenroom，继续完成简历优化、岗位匹配、模拟面试与实时辅助：",
    appUrl,
    "",
    "查看订阅、Credits 有效期、续费与退款：",
    planUrl,
    "",
    "Your Greenroom is ready.",
    `Plan: ${names[1]}`,
    `Access: ${grantEn}`,
    `Billing: ${billing[1]}`,
    "",
    `Open Greenroom: ${appUrl}`,
    `Manage subscription and Credits: ${planUrl}`,
  ].join("\n");
  const zhName = escapeHtml(names[0]);
  const enName = escapeHtml(names[1]);
  const safeGrantZh = escapeHtml(grantZh);
  const safeGrantEn = escapeHtml(grantEn);
  const safeBillingZh = escapeHtml(billing[0]);
  const safeBillingEn = escapeHtml(billing[1]);
  const html = `<!doctype html><html lang="zh-CN"><body style="margin:0;background:#f3efe8;color:#1b1b19;font-family:Arial,'PingFang SC','Microsoft YaHei',sans-serif"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3efe8"><tr><td align="center" style="padding:28px 14px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:620px;background:#1b1b19;border-radius:18px;overflow:hidden"><tr><td style="padding:28px 30px 16px;color:#f6efe3"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="font-size:17px;font-weight:700">greenroom</td><td align="right" style="font-size:11px;color:#a9a39a">MEMBERSHIP CONFIRMED</td></tr></table></td></tr><tr><td style="padding:12px 30px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eee4d4;border:1px solid #5a554e"><tr><td style="padding:9px"><img src="${escapeHtml(artUrl)}" alt="" width="542" style="display:block;width:100%;height:auto;border:0"></td></tr></table></td></tr><tr><td style="padding:30px;color:#f6efe3"><div style="font-size:11px;letter-spacing:1.1px;color:#b6afa5">付款已确认</div><h1 style="margin:10px 0 8px;font-family:Georgia,'Noto Serif SC',serif;font-size:34px;line-height:1.22;font-weight:400">你的 Greenroom 已就位</h1><p style="margin:0;color:#bdb6ac;font-size:14px;line-height:1.75">${escapeHtml(introZh)}</p><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:24px;border-collapse:separate;border-spacing:8px 0"><tr><td width="50%" style="padding:14px;background:#292825;border-radius:8px;color:#a9a39a;font-size:10px">当前方案<br><strong style="display:block;margin-top:7px;color:#f6efe3;font-size:13px;line-height:1.5">${zhName}</strong></td><td width="50%" style="padding:14px;background:#292825;border-radius:8px;color:#a9a39a;font-size:10px">本次发放<br><strong style="display:block;margin-top:7px;color:#f6efe3;font-size:13px">${safeGrantZh}</strong></td></tr></table><p style="margin:18px 0 0;color:#a9a39a;font-size:12px;line-height:1.65">${safeBillingZh}</p><p style="margin:24px 0"><a href="${escapeHtml(appUrl)}" style="display:inline-block;padding:12px 20px;border-radius:999px;background:#b33a28;color:#fff;text-decoration:none;font-size:14px;font-weight:700">进入 Greenroom</a>&nbsp;&nbsp;<a href="${escapeHtml(planUrl)}" style="color:#f6efe3;font-size:13px;text-underline-offset:3px">查看订阅与 Credits</a></p><div style="height:1px;background:#3a3834;margin:28px 0"></div><div style="font-size:11px;letter-spacing:1.1px;color:#b6afa5">PAYMENT CONFIRMED</div><h2 style="margin:10px 0 8px;font-family:Georgia,serif;font-size:25px;line-height:1.3;font-weight:400">Your Greenroom is ready</h2><p style="margin:0;color:#bdb6ac;font-size:13px;line-height:1.75"><strong style="color:#f6efe3">${enName}</strong><br>${safeGrantEn}. ${safeBillingEn}.</p><p style="margin:24px 0 0;color:#837d74;font-size:11px;line-height:1.65">This service email confirms your Greenroom purchase. Your payment provider sends the legal receipt separately.</p></td></tr></table></td></tr></table></body></html>`;
  return { subject, text, html };
}

export async function processCommerceNotifications(
  env,
  now = new Date().toISOString(),
  options = {},
) {
  if (!env.DB) return { scanned: 0, sent: 0, failed: 0, unavailable: true };
  const from = fromAddress(env);
  const production = String(env.APP_MODE || "").trim().toLowerCase() === "production";
  const transportReady = (!production && env.STUDENT_EMAIL && typeof env.STUDENT_EMAIL.send === "function") ||
    !!String(env.RESEND_API_KEY || "").trim();
  if (!from || !transportReady) return { scanned: 0, sent: 0, failed: 0, unavailable: true };
  const normalized = typeof options === "number" ? { limit: options } : (options || {});
  const safeLimit = Math.max(1, Math.min(100, Math.trunc(Number(normalized.limit) || 50)));
  const userId = typeof normalized.userId === "string" && normalized.userId.trim()
    ? normalized.userId.trim()
    : null;
  const paymentId = Number.isInteger(Number(normalized.paymentId)) && Number(normalized.paymentId) > 0
    ? Number(normalized.paymentId)
    : null;
  const rows = await env.DB.prepare(
    "SELECT n.*,p.sku,p.channel,p.claimed_at,p.period_end FROM commerce_notification n " +
    "JOIN payment p ON p.id=n.payment_id WHERE n.kind='membership_activated' " +
    "AND n.attempts<4 AND (n.status='pending' OR (n.status='sending' AND n.lease_until<=?)) " +
    "AND (n.next_attempt_at IS NULL OR n.next_attempt_at<=?) " +
    "AND (? IS NULL OR n.user_id=?) AND (? IS NULL OR n.payment_id=?) " +
    "ORDER BY n.created_at,n.id LIMIT ?",
  ).bind(now, now, userId, userId, paymentId, paymentId, safeLimit).all();
  let sent = 0;
  let failed = 0;
  for (const row of rows.results || []) {
    const leaseUntil = new Date(Date.parse(now) + 5 * 60_000).toISOString();
    const claimed = await env.DB.prepare(
      "UPDATE commerce_notification SET status='sending',attempts=attempts+1,lease_until=?,updated_at=? " +
      "WHERE id=? AND attempts<4 AND (status='pending' OR (status='sending' AND lease_until<=?)) " +
      "AND (next_attempt_at IS NULL OR next_attempt_at<=?) RETURNING *",
    ).bind(leaseUntil, now, row.id, now, now).first();
    if (!claimed) continue;
    const recipient = await authoritativeAccountEmail(env, row.user_id);
    const content = commerceActivationMessage(env, row);
    const delivered = !!recipient && !!content && await sendTransactionalEmail(env, {
      id: row.id,
      idempotencyPrefix: "greenroom-commerce",
      from,
      to: recipient.email,
      ...content,
    });
    if (delivered) {
      await env.DB.prepare(
        "UPDATE commerce_notification SET status='sent',lease_until=NULL,next_attempt_at=NULL," +
        "sent_at=?,last_error=NULL,updated_at=? " +
        "WHERE id=? AND status='sending'",
      ).bind(now, now, row.id).run();
      sent += 1;
      continue;
    }
    const retryMinutes = Number(claimed.attempts) <= 1 ? 5 : Number(claimed.attempts) === 2 ? 15 : 60;
    const retryAt = Number(claimed.attempts) >= 4
      ? null
      : new Date(Date.parse(now) + retryMinutes * 60_000).toISOString();
    await env.DB.prepare(
      "UPDATE commerce_notification SET status=CASE WHEN attempts>=4 THEN 'failed' ELSE 'pending' END," +
      "lease_until=NULL,next_attempt_at=?,last_error=?,updated_at=? WHERE id=? AND status='sending'",
    ).bind(retryAt, recipient && content ? "delivery-failed" : "recipient-unavailable", now, row.id).run();
    failed += 1;
  }
  return { scanned: (rows.results || []).length, sent, failed };
}
