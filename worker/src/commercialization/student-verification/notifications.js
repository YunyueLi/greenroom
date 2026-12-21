import { escapeHtml } from "../../../../shared/runtime.js";
import {
  ENC, hex, addDaysIso, hmac, normalizeText, emailParts, authoritativeAccountEmail,
  sendStudentTransactionalEmail, transientDeliveryFailure,
} from "./shared.js";

const STUDENT_NOTICE_CONTENT = Object.freeze({
  application_submitted: {
    subject: "Greenroom 学生资格申请已收到 / Student application received",
    art: "student-review-submitted-v1.jpg",
    eyebrowZh: "申请已收到",
    eyebrowEn: "APPLICATION RECEIVED",
    titleZh: "学生资格审核已开始",
    titleEn: "Student eligibility review has started",
    bodyZh: "我们已收到你的学生资格申请，正在核验学校与就读信息。审核结果会同步到 Greenroom，并发送到当前账号邮箱。",
    bodyEn: "We received your student eligibility application and are checking the institution and study details. The result will appear in Greenroom and be sent to your current account email.",
    actionZh: "查看审核进度",
    actionEn: "View review status",
  },
  application_verified: {
    subject: "Greenroom 学生资格审核已通过 / Student eligibility confirmed",
    art: "student-review-approved-v1.jpg",
    eyebrowZh: "审核已通过",
    eyebrowEn: "ELIGIBILITY CONFIRMED",
    titleZh: "学生优惠已为你开启",
    titleEn: "Your student eligibility is confirmed",
    bodyZh: "你的学生资格已通过审核，学生价方案现已可用。资格有效期内，你可以按学生价购买适用方案。",
    bodyEn: "Your student eligibility has been confirmed. Eligible plans are now available at student pricing for the duration of your verification.",
    actionZh: "查看学生价方案",
    actionEn: "View student plans",
  },
  application_rejected: {
    subject: "Greenroom 学生资格申请需更新 / Student application update needed",
    art: "student-review-update-v1.jpg",
    eyebrowZh: "审核结果已更新",
    eyebrowEn: "UPDATE NEEDED",
    titleZh: "请更新学生资格材料",
    titleEn: "Please update your eligibility information",
    bodyZh: "我们暂时无法根据本次提交确认学生资格。请查看审核说明，更新信息或材料后重新提交。",
    bodyEn: "We could not confirm student eligibility from this submission. Review the note, update your information or evidence, and submit again.",
    actionZh: "更新资格材料",
    actionEn: "Update eligibility information",
  },
});

function studentVerificationActionUrl(env) {
  try {
    return new URL(
      "/app/settings/plan?focus=student",
      env.SITE_ORIGIN || "https://greenroom.ungetsu.net",
    ).toString();
  } catch {
    return "https://greenroom.ungetsu.net/app/settings/plan?focus=student";
  }
}

function studentVerificationMethod(method) {
  if (method === "chsi") return ["学信网在线验证报告", "CHSI online verification report"];
  if (method === "provider") return ["学校邮箱", "Institutional email"];
  return ["学生资格材料", "Eligibility documents"];
}

export function studentVerificationNoticeMessage(env, row) {
  const content = STUDENT_NOTICE_CONTENT[row?.kind];
  if (!content) return null;
  const actionUrl = studentVerificationActionUrl(env);
  const origin = new URL(actionUrl).origin;
  const artUrl = `${origin}/email-art/${content.art}`;
  const institution = normalizeText(row.institution).slice(0, 160) || "—";
  const method = studentVerificationMethod(row.verification_method);
  const expiry = String(row.expires_at || "").slice(0, 10) || "—";
  const note = normalizeText(row.review_note).slice(0, 240) || "请核对学校、就读时间和资格材料后重新提交。";
  const secondZh = row.kind === "application_submitted"
    ? method[0]
    : row.kind === "application_verified" ? expiry : note;
  const secondEn = row.kind === "application_submitted"
    ? method[1]
    : row.kind === "application_verified" ? expiry : note;
  const secondLabelZh = row.kind === "application_submitted"
    ? "核验方式"
    : row.kind === "application_verified" ? "资格有效期" : "审核说明";
  const secondLabelEn = row.kind === "application_submitted"
    ? "Verification method"
    : row.kind === "application_verified" ? "Valid until" : "Review note";
  const text = [
    content.titleZh,
    content.bodyZh,
    `学校：${institution}`,
    `${secondLabelZh}：${secondZh}`,
    `查看：${actionUrl}`,
    "",
    content.titleEn,
    content.bodyEn,
    `Institution: ${institution}`,
    `${secondLabelEn}: ${secondEn}`,
    `Open Greenroom: ${actionUrl}`,
  ].join("\n");
  const safe = {
    actionUrl: escapeHtml(actionUrl),
    artUrl: escapeHtml(artUrl),
    institution: escapeHtml(institution),
    secondZh: escapeHtml(secondZh),
    secondEn: escapeHtml(secondEn),
  };
  const html = `<!doctype html><html lang="zh-CN"><body style="margin:0;background:#f3efe8;color:#1b1b19;font-family:Arial,'PingFang SC','Microsoft YaHei',sans-serif"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3efe8"><tr><td align="center" style="padding:28px 14px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:620px;background:#1b1b19;border-radius:18px;overflow:hidden"><tr><td style="padding:28px 30px 16px;color:#f6efe3"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="font-size:17px;font-weight:700">greenroom</td><td align="right" style="font-size:11px;color:#a9a39a">${content.eyebrowEn}</td></tr></table></td></tr><tr><td style="padding:12px 30px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eee4d4;border:1px solid #5a554e"><tr><td style="padding:9px"><img src="${safe.artUrl}" alt="" width="542" height="271" style="display:block;width:100%;height:auto;border:0"></td></tr></table></td></tr><tr><td style="padding:30px;color:#f6efe3"><div style="font-size:11px;letter-spacing:1.1px;color:#b6afa5">${content.eyebrowZh}</div><h1 style="margin:10px 0 8px;font-family:Georgia,'Noto Serif SC',serif;font-size:34px;line-height:1.22;font-weight:400">${content.titleZh}</h1><p style="margin:0;color:#bdb6ac;font-size:14px;line-height:1.75">${content.bodyZh}</p><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:24px;border-collapse:separate;border-spacing:8px 0"><tr><td width="50%" style="padding:14px;background:#292825;border-radius:8px;color:#a9a39a;font-size:10px;vertical-align:top">学校<br><strong style="display:block;margin-top:7px;color:#f6efe3;font-size:13px;line-height:1.5">${safe.institution}</strong></td><td width="50%" style="padding:14px;background:#292825;border-radius:8px;color:#a9a39a;font-size:10px;vertical-align:top">${secondLabelZh}<br><strong style="display:block;margin-top:7px;color:#f6efe3;font-size:13px;line-height:1.5">${safe.secondZh}</strong></td></tr></table><p style="margin:24px 0"><a href="${safe.actionUrl}" style="display:inline-block;padding:12px 20px;border-radius:999px;background:#b33a28;color:#fff;text-decoration:none;font-size:14px;font-weight:700">${content.actionZh}</a></p><div style="height:1px;background:#3a3834;margin:28px 0"></div><div style="font-size:11px;letter-spacing:1.1px;color:#b6afa5">${content.eyebrowEn}</div><h2 style="margin:10px 0 8px;font-family:Georgia,serif;font-size:25px;line-height:1.3;font-weight:400">${content.titleEn}</h2><p style="margin:0;color:#bdb6ac;font-size:13px;line-height:1.75">${content.bodyEn}</p><p style="margin:15px 0 0;color:#a9a39a;font-size:12px;line-height:1.7"><strong style="color:#f6efe3">Institution</strong><br>${safe.institution}<br><br><strong style="color:#f6efe3">${secondLabelEn}</strong><br>${safe.secondEn}</p><p style="margin:22px 0 0"><a href="${safe.actionUrl}" style="color:#f6efe3;font-size:13px;text-underline-offset:3px">${content.actionEn}</a></p><p style="margin:24px 0 0;color:#837d74;font-size:11px;line-height:1.65">This transactional email records a change to your Greenroom student eligibility application.</p></td></tr></table></td></tr></table></body></html>`;
  return { subject: content.subject, text, html };
}

export async function processStudentVerificationNotices(
  env,
  now = new Date().toISOString(),
  options = {},
) {
  if (!env.DB) return { scanned: 0, sent: 0, failed: 0, canceled: 0, unavailable: true };
  const from = emailParts(env.STUDENT_EMAIL_FROM);
  const production = String(env.APP_MODE || "").trim().toLowerCase() === "production";
  const transportReady = (!production && env.STUDENT_EMAIL && typeof env.STUDENT_EMAIL.send === "function") ||
    !!String(env.RESEND_API_KEY || "").trim();
  if (!from || !transportReady) {
    return { scanned: 0, sent: 0, failed: 0, canceled: 0, unavailable: true };
  }
  const safeLimit = Math.max(1, Math.min(100, Math.trunc(Number(options.limit) || 50)));
  const userId = typeof options.userId === "string" && options.userId.trim()
    ? options.userId.trim()
    : null;
  const stale = await env.DB.prepare(
    "UPDATE student_verification_notice SET status='canceled',lease_until=NULL,next_attempt_at=NULL," +
    "last_error='application-superseded',updated_at=? WHERE status='pending' " +
    "AND (? IS NULL OR user_id=?) AND NOT EXISTS (SELECT 1 FROM student_status student " +
    "WHERE student.user_id=student_verification_notice.user_id " +
    "AND student.submission_id=student_verification_notice.submission_id " +
    "AND ((student_verification_notice.kind='application_submitted' AND student.status='pending') " +
    "OR (student_verification_notice.kind='application_verified' AND student.status='verified') " +
    "OR (student_verification_notice.kind='application_rejected' AND student.status='rejected')))",
  ).bind(now, userId, userId).run();
  const rows = await env.DB.prepare(
    "SELECT notice.*,student.institution,student.verification_method,student.expires_at,student.review_note " +
    "FROM student_verification_notice notice JOIN student_status student " +
    "ON student.user_id=notice.user_id AND student.submission_id=notice.submission_id " +
    "WHERE notice.attempts<4 AND (notice.status='pending' OR " +
    "(notice.status='sending' AND notice.lease_until<=?)) " +
    "AND (notice.next_attempt_at IS NULL OR notice.next_attempt_at<=?) " +
    "AND (? IS NULL OR notice.user_id=?) " +
    "AND ((notice.kind='application_submitted' AND student.status='pending') " +
    "OR (notice.kind='application_verified' AND student.status='verified') " +
    "OR (notice.kind='application_rejected' AND student.status='rejected')) " +
    "ORDER BY notice.created_at,notice.id LIMIT ?",
  ).bind(now, now, userId, userId, safeLimit).all();
  let sent = 0;
  let failed = 0;
  for (const row of rows.results || []) {
    const leaseUntil = new Date(Date.parse(now) + 5 * 60_000).toISOString();
    const claimed = await env.DB.prepare(
      "UPDATE student_verification_notice SET status='sending',attempts=attempts+1,lease_until=?,updated_at=? " +
      "WHERE id=? AND attempts<4 AND (status='pending' OR (status='sending' AND lease_until<=?)) " +
      "AND (next_attempt_at IS NULL OR next_attempt_at<=?) RETURNING *",
    ).bind(leaseUntil, now, row.id, now, now).first();
    if (!claimed) continue;
    const recipient = await authoritativeAccountEmail(env, row.user_id);
    const content = studentVerificationNoticeMessage(env, row);
    const delivered = !!recipient && !!content && await sendStudentTransactionalEmail(env, {
      id: row.id,
      idempotencyPrefix: "greenroom-student-status",
      from,
      to: recipient.email,
      ...content,
    });
    if (delivered) {
      await env.DB.prepare(
        "UPDATE student_verification_notice SET status='sent',lease_until=NULL,next_attempt_at=NULL," +
        "sent_at=?,last_error=NULL,updated_at=? WHERE id=? AND status='sending'",
      ).bind(now, now, row.id).run();
      sent += 1;
      continue;
    }
    const retryMinutes = Number(claimed.attempts) <= 1 ? 5 : Number(claimed.attempts) === 2 ? 15 : 60;
    const retryAt = Number(claimed.attempts) >= 4
      ? null
      : new Date(Date.parse(now) + retryMinutes * 60_000).toISOString();
    await env.DB.prepare(
      "UPDATE student_verification_notice SET status=CASE WHEN attempts>=4 THEN 'failed' ELSE 'pending' END," +
      "lease_until=NULL,next_attempt_at=?,last_error=?,updated_at=? WHERE id=? AND status='sending'",
    ).bind(retryAt, recipient && content ? "delivery-failed" : "recipient-unavailable", now, row.id).run();
    failed += 1;
  }
  return {
    scanned: (rows.results || []).length,
    sent,
    failed,
    canceled: Number(stale?.meta?.changes || 0),
  };
}

function renewalNoticeKind(periodEnd, now) {
  const remaining = new Date(periodEnd).getTime() - new Date(now).getTime();
  if (!Number.isFinite(remaining) || remaining <= 0) return null;
  const days = Math.ceil(remaining / 86_400_000);
  if (days <= 1) return { kind: "eligibility_1d", days: 1 };
  if (days <= 7) return { kind: "eligibility_7d", days };
  if (days <= 30) return { kind: "eligibility_30d", days };
  return null;
}

async function renewalNoticeId(row, kind) {
  const value = `${row.channel}\n${row.subscription_id}\n${row.period_end}\n${kind}`;
  const digest = await crypto.subtle.digest("SHA-256", ENC.encode(value));
  return `srn_${hex(digest).slice(0, 32)}`;
}

function studentRenewalMessage(row, notice, siteOrigin) {
  let actionUrl;
  try {
    actionUrl = new URL("/app/settings/plan?focus=student", siteOrigin || "https://greenroom.ungetsu.net").toString();
  } catch {
    actionUrl = "https://greenroom.ungetsu.net/app/settings/plan?focus=student";
  }
  const renewalDate = String(row.period_end || "").slice(0, 10);
  const subject = "Greenroom 学生优惠续费需重新验证 / Student renewal verification required";
  const text = [
    `你的下一次学生优惠续费日期为 ${renewalDate}。当前学生资格无法覆盖该续费日期，请在续费前重新验证。`,
    "若不处理，Greenroom 将在当前已付费周期结束时停止续费，不会自动按标准价格扣款。若你正在继续深造或就读于新的学校，可以提交当前学段信息重新申请。",
    "",
    `Your next student-plan renewal is scheduled for ${renewalDate}. Your current verification does not cover that date, so please reverify before renewal.`,
    "If you take no action, Greenroom will stop renewal at the end of the current paid period. We will not switch you to standard pricing automatically. If you are continuing your studies or attending a new institution, submit your current program for review.",
    "",
    actionUrl,
  ].join("\n");
  const date = escapeHtml(renewalDate);
  const url = escapeHtml(actionUrl);
  const html = `<!doctype html><html lang="zh-CN"><body style="margin:0;background:#f3f5f2;color:#17201b;font-family:Arial,'PingFang SC','Microsoft YaHei',sans-serif"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f5f2"><tr><td align="center" style="padding:32px 16px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border:1px solid #dfe5e0;border-radius:14px"><tr><td style="padding:32px"><div style="font-size:18px;font-weight:700;color:#0f3f2f">greenroom</div><h1 style="margin:30px 0 12px;font-size:24px;line-height:1.35">学生优惠续费需重新验证</h1><p style="margin:0;color:#5c6761;font-size:15px;line-height:1.75">你的下一次续费日期为 <strong style="color:#17201b">${date}</strong>。当前学生资格无法覆盖该日期，请在续费前重新验证。</p><p style="margin:14px 0 0;color:#5c6761;font-size:14px;line-height:1.75">若不处理，我们将在当前已付费周期结束时停止续费，不会自动按标准价格扣款。继续深造或就读于新学校时，可提交当前学段信息重新申请。</p><p style="margin:24px 0"><a href="${url}" style="display:inline-block;padding:12px 20px;border-radius:999px;background:#143e31;color:#ffffff;text-decoration:none;font-size:14px;font-weight:700">重新验证学生资格</a></p><div style="height:1px;background:#e3e8e4;margin:28px 0"></div><h2 style="margin:0 0 10px;font-size:18px;line-height:1.4">Student renewal verification required</h2><p style="margin:0;color:#5c6761;font-size:14px;line-height:1.75">Your next student-plan renewal is scheduled for <strong style="color:#17201b">${date}</strong>. Your current verification does not cover that date, so please reverify before renewal.</p><p style="margin:12px 0 0;color:#5c6761;font-size:14px;line-height:1.75">If you take no action, Greenroom will stop renewal at the end of the current paid period. We will not switch you to standard pricing automatically.</p><p style="margin:20px 0 0;color:#7a847e;font-size:12px;line-height:1.7">This is a transactional notice about your Greenroom subscription. Reminder window: ${notice.days} day${notice.days === 1 ? "" : "s"}.</p></td></tr></table></td></tr></table></body></html>`;
  return { subject, text, html };
}

/**
 * Send transactional reminders before a student-priced subscription reaches a
 * renewal boundary that the current verification does not cover. D1 owns the
 * delivery state and Resend receives a stable idempotency key, so overlapping
 * cron executions cannot generate duplicate customer emails.
 */
export async function processStudentRenewalReminders(
  env,
  now = new Date().toISOString(),
  limit = 100,
) {
  if (!env.DB) return { scanned: 0, queued: 0, sent: 0, failed: 0, skipped: 0 };
  const from = emailParts(env.STUDENT_EMAIL_FROM);
  const transportReady = (env.STUDENT_EMAIL && typeof env.STUDENT_EMAIL.send === "function") ||
    !!String(env.RESEND_API_KEY || "").trim();
  if (!from || !transportReady) {
    return { scanned: 0, queued: 0, sent: 0, failed: 0, skipped: 0, unavailable: true };
  }
  const safeLimit = Math.max(1, Math.min(200, Math.trunc(Number(limit) || 100)));
  const rows = await env.DB.prepare(
    "SELECT subscription.channel,subscription.subscription_id,subscription.user_id," +
    "subscription.sku,subscription.period_end " +
    "FROM provider_subscription subscription " +
    "JOIN student_status student ON student.user_id=subscription.user_id " +
    "WHERE subscription.sku IN ('month_student','annual_student') " +
    "AND subscription.status IN ('active','past_due','paused','cancel_pending','scheduled_cancel') " +
    "AND subscription.period_end IS NOT NULL " +
    "AND datetime(subscription.period_end)>datetime(?) " +
    "AND datetime(subscription.period_end)<=datetime(?) " +
    "AND (student.status<>'verified' OR student.expires_at IS NULL " +
    "OR date(student.expires_at)<=date(subscription.period_end)) " +
    "ORDER BY datetime(subscription.period_end),subscription.channel,subscription.subscription_id LIMIT ?",
  ).bind(now, addDaysIso(now, 30), safeLimit).all();
  let queued = 0;
  let sent = 0;
  let failed = 0;
  let skipped = 0;
  for (const row of rows.results || []) {
    const notice = renewalNoticeKind(row.period_end, now);
    if (!notice) {
      skipped += 1;
      continue;
    }
    const recipient = await authoritativeAccountEmail(env, row.user_id);
    if (!recipient) {
      skipped += 1;
      continue;
    }
    const id = await renewalNoticeId(row, notice.kind);
    const inserted = await env.DB.prepare(
      "INSERT OR IGNORE INTO student_renewal_notice " +
      "(id,channel,subscription_id,user_id,period_end,kind,status,attempts,created_at,updated_at) " +
      "VALUES (?,?,?,?,?,?,'pending',0,?,?)",
    ).bind(
      id,
      row.channel,
      row.subscription_id,
      row.user_id,
      row.period_end,
      notice.kind,
      now,
      now,
    ).run();
    queued += Number(inserted?.meta?.changes || 0);
    const leaseUntil = new Date(new Date(now).getTime() + 5 * 60_000).toISOString();
    const claimed = await env.DB.prepare(
      "UPDATE student_renewal_notice SET status='sending',attempts=attempts+1,lease_until=?,updated_at=? " +
      "WHERE id=? AND attempts<3 AND (status='pending' OR (status='sending' AND lease_until<=?)) RETURNING *",
    ).bind(leaseUntil, now, id, now).first();
    if (!claimed) continue;
    const content = studentRenewalMessage(row, notice, env.SITE_ORIGIN);
    const delivered = await sendStudentTransactionalEmail(env, {
      id,
      from,
      to: recipient.email,
      ...content,
    });
    if (delivered) {
      await env.DB.prepare(
        "UPDATE student_renewal_notice SET status='sent',lease_until=NULL,sent_at=?,last_error=NULL,updated_at=? " +
        "WHERE id=? AND status='sending'",
      ).bind(now, now, id).run();
      sent += 1;
      continue;
    }
    await env.DB.prepare(
      "UPDATE student_renewal_notice SET status=CASE WHEN attempts>=3 THEN 'failed' ELSE 'pending' END," +
      "lease_until=NULL,last_error='delivery-failed',updated_at=? WHERE id=? AND status='sending'",
    ).bind(now, id).run();
    failed += 1;
  }
  return { scanned: (rows.results || []).length, queued, sent, failed, skipped };
}

