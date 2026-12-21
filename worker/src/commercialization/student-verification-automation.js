/**
 * Durable automatic verification for mainland-China student applications.
 *
 * Security boundary:
 * - the only navigable URL is the hard-coded CHSI report endpoint;
 * - the decrypted online code exists only for the duration of one browser call;
 * - rendered HTML is classified in memory and is never logged or persisted;
 * - any ambiguity falls back to a human reviewer and never rejects a user.
 */
import {
  auditStudentVerification,
  decryptStudentEvidenceSecret,
  evaluateStudentEligibility,
  reviewStudentApplication,
  sendStudentTransactionalEmail,
  studentVerificationNoticeStatement,
  studentVerifiedExpiry,
} from "./student-verification.js";
import { addDaysIso } from "./operations.js";

const CHSI_REPORT_BASE = "https://www.chsi.com.cn/xlcx/bg.do?vcode=";
const MAX_BROWSER_RESPONSE_BYTES = 1024 * 1024;
const MAX_REPORT_HTML_CHARS = 768 * 1024;
const MAX_ATTEMPTS = 3;
const MANUAL_CODES = new Set([
  "automation-disabled",
  "automation-unavailable",
  "browser-request-rejected",
  "browser-challenge",
  "origin-http-status",
  "captcha-required",
  "invalid-or-expired",
  "unexpected-page",
  "institution-mismatch",
  "study-dates-mismatch",
  "study-status-mismatch",
  "unsupported-report",
  "response-too-large",
  "retry-exhausted",
  "evidence-unavailable",
]);

function enabled(value) {
  return /^(1|true|yes|on)$/i.test(String(value || ""));
}

function normalizeText(value) {
  return String(value || "").normalize("NFKC").replace(/\s+/g, " ").trim();
}

function normalizeForMatch(value) {
  return normalizeText(value).toLocaleLowerCase().replace(/[\s·・.,，。:：()（）'’\-_/]/g, "");
}

function decodeEntities(value) {
  const named = new Map([
    ["amp", "&"], ["lt", "<"], ["gt", ">"], ["quot", "\""], ["apos", "'"], ["nbsp", " "],
  ]);
  return String(value || "")
    .replace(/&#(\d{1,7});/g, (_, raw) => {
      const point = Number(raw);
      return Number.isInteger(point) && point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : " ";
    })
    .replace(/&#x([0-9a-f]{1,6});/gi, (_, raw) => {
      const point = Number.parseInt(raw, 16);
      return Number.isInteger(point) && point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : " ";
    })
    .replace(/&([a-z]+);/gi, (_, name) => named.get(String(name).toLowerCase()) || " ");
}

function reportText(html) {
  return normalizeText(decodeEntities(String(html || "")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--([\s\S]*?)-->/g, " ")
    .replace(/<br\s*\/?\s*>|<\/p\s*>|<\/div\s*>|<\/tr\s*>|<\/li\s*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")));
}

/* Official CHSI reports present their facts as labelled table cells. Automatic
   approval reads the cell next to a known label and compares the whole value;
   a school name merely appearing elsewhere on the page is not evidence. */
function tableFieldValue(html, labels) {
  const wanted = new Set(labels.map(normalizeForMatch));
  for (const row of String(html || "").matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...row[1].matchAll(/<(th|td)\b[^>]*>([\s\S]*?)<\/\1>/gi)]
      .map((cell) => reportText(cell[2]))
      .filter(Boolean);
    for (let index = 0; index + 1 < cells.length; index += 1) {
      if (wanted.has(normalizeForMatch(cells[index]))) return cells[index + 1];
    }
  }
  return "";
}

/* 2025-03-27 起的新版学籍在线验证报告不再使用表格，而是把每个字段渲染成
   `.report-info-item > .label + .value`。旧表格仍在部分报告和历史链接中存在，
   因此两种结构必须同时支持。这里只读取白名单标签旁边的完整值；姓名、证件号、
   照片等身份信息既不读取，也不会进入审核结果或日志。 */
function modernFieldValue(html, labels) {
  const wanted = new Set(labels.map(normalizeForMatch));
  const pairs = /<([a-z][\w:-]*)\b[^>]*class\s*=\s*(["'])[^"']*\blabel\b[^"']*\2[^>]*>([\s\S]*?)<\/\1>\s*<([a-z][\w:-]*)\b[^>]*class\s*=\s*(["'])[^"']*\bvalue\b[^"']*\5[^>]*>([\s\S]*?)<\/\4>/gi;
  for (const pair of String(html || "").matchAll(pairs)) {
    const label = reportText(pair[3]);
    if (wanted.has(normalizeForMatch(label))) return reportText(pair[6]);
  }
  return "";
}

function fieldValue(html, labels) {
  return modernFieldValue(html, labels) || tableFieldValue(html, labels);
}

function monthFromValue(value) {
  const match = /(20\d{2})[年\-/.](1[0-2]|0?[1-9])(?!\d)/.exec(String(value || ""));
  return match ? `${match[1]}-${String(Number(match[2])).padStart(2, "0")}` : null;
}

function monthNear(text, labels) {
  for (const label of labels) {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = new RegExp(`${escaped}[\\s：:]{0,8}(?:[^年月\\d]{0,24})?(20\\d{2})[年\\-/.](1[0-2]|0?[1-9])(?!\\d)`, "i").exec(text);
    if (match) return `${match[1]}-${String(Number(match[2])).padStart(2, "0")}`;
  }
  return null;
}

function hasAny(text, values) {
  return values.some((value) => text.includes(value));
}

/** Pure, fixture-testable classifier. It returns bounded reason codes only. */
export function classifyChsiReportFields(fields, application) {
  const reportType = String(fields?.reportType || "");
  const enrollmentReport = reportType === "enrollment";
  const qualificationReport = reportType === "qualification";
  if (!enrollmentReport && !qualificationReport) return { kind: "manual", code: "unsupported-report" };
  const institution = normalizeForMatch(application?.institution);
  const reportedInstitution = normalizeForMatch(fields?.institution);
  if (!institution || !reportedInstitution || reportedInstitution !== institution) {
    return { kind: "manual", code: "institution-mismatch" };
  }
  const start = String(fields?.enrollmentMonth || "");
  const graduation = String(fields?.graduationMonth || "");
  const wantedStart = String(application?.enrollment_start_month || "");
  const wantedGraduation = String(
    application?.expected_graduation_month || application?.graduation_month || "",
  );
  if (!start || start !== wantedStart) return { kind: "manual", code: "study-dates-mismatch" };
  if (application?.applicant_type === "current") {
    if (!enrollmentReport || !graduation || graduation !== wantedGraduation) {
      return { kind: "manual", code: "study-dates-mismatch" };
    }
    const status = normalizeForMatch(fields?.status);
    if (!status || !hasAny(status, ["在籍", "在读", "注册学籍", "在校"])) {
      return { kind: "manual", code: "study-status-mismatch" };
    }
    return { kind: "verified", code: "automatic-match", reportType: "enrollment" };
  }
  if (application?.applicant_type !== "recent_graduate") {
    return { kind: "manual", code: "study-status-mismatch" };
  }
  if (!graduation || graduation !== wantedGraduation) {
    return { kind: "manual", code: "study-dates-mismatch" };
  }
  /* 新版学籍在线验证报告会继续展示已经毕业的学籍，并以“离校日期 + 学籍状态：毕业”
     表达结果；不能再强制要求用户另交学历备案表。两类官方报告都允许，但状态必须明确
     为“毕业”，结业、肄业和模糊状态都不自动通过。 */
  const status = normalizeForMatch(fields?.status);
  if (!status || !hasAny(status, ["毕业"])) {
    return { kind: "manual", code: "study-status-mismatch" };
  }
  return {
    kind: "verified",
    code: "automatic-match",
    reportType: qualificationReport ? "qualification" : "enrollment",
  };
}

export function classifyChsiReport(input, application) {
  const meta = input?.meta || {};
  let final;
  try { final = new URL(String(meta.finalUrl || CHSI_REPORT_BASE)); } catch { final = null; }
  if (!final || final.protocol !== "https:" || !(final.hostname === "chsi.com.cn" || final.hostname.endsWith(".chsi.com.cn"))) {
    return { kind: "manual", code: "unexpected-page" };
  }
  const html = String(input?.html || "");
  if (!html || html.length > MAX_REPORT_HTML_CHARS) {
    return { kind: "manual", code: html ? "response-too-large" : "unexpected-page" };
  }
  /* CHSI currently returns an Alibaba anti-automation shell with HTTP 412 to
     Cloudflare Browser Run. Distinguish that official-site challenge from a
     rejected Browser Run request and from an arbitrary origin status. This
     keeps the manual-review reason truthful without persisting page content. */
  if (Number(meta.status) === 412 && (
    html.includes("$_ts") || html.includes("_$_W()") ||
    /<meta\b[^>]+id=["']A2Kal8hczzgd["']/i.test(html)
  )) {
    return { kind: "manual", code: "browser-challenge" };
  }
  if (Number(meta.status) !== 200) return { kind: "manual", code: "origin-http-status" };
  const text = reportText(html);
  const compact = normalizeForMatch(text);
  if (hasAny(text, ["请输入验证码", "图形验证码", "滑动验证", "安全验证", "访问过于频繁", "验证后继续"]) ||
      hasAny(compact, ["captcha", "verifyyouarehuman"])) {
    return { kind: "manual", code: "captcha-required" };
  }
  if (hasAny(text, ["在线验证码不正确", "报告已过期", "报告已失效", "未查询到", "报告不存在", "验证码错误"])) {
    return { kind: "manual", code: "invalid-or-expired" };
  }
  const reportType = text.includes("教育部学籍在线验证报告")
    ? "enrollment"
    : text.includes("教育部学历证书电子注册备案表") ? "qualification" : "";
  const enrollmentMonth = monthFromValue(fieldValue(html, ["入学日期", "入学时间"])) ||
    monthNear(text, ["入学日期", "入学时间"]);
  const graduationMonth = monthFromValue(fieldValue(html, [
    "预计毕业日期", "预计毕业时间", "毕业日期", "毕业时间", "离校日期", "离校时间",
  ])) || monthNear(text, [
    "预计毕业日期", "预计毕业时间", "毕业日期", "毕业时间", "离校日期", "离校时间",
  ]);
  const status = fieldValue(html, [
    "学籍状态", "在籍状态", "毕（结）业结论", "毕结业结论", "学历状态",
  ]);
  return classifyChsiReportFields({
    reportType,
    institution: fieldValue(html, ["院校", "院校名称", "学校名称", "毕业院校"]),
    enrollmentMonth,
    graduationMonth,
    status,
  }, application);
}

function boundedBrowserField(value, max = 160) {
  return normalizeText(value).slice(0, max);
}

/**
 * 管理员明确点击后，浏览器扩展只把报告中的五个白名单字段交给 Worker。
 * Worker 重新按申请资料逐项比对；前端不能直接声明“已通过”。
 */
export async function reviewStudentBrowserReport(env, admin, input) {
  const userId = String(input?.user_id || "");
  if (!userId) return { ok: false, error: "bad-review" };
  const application = await env.DB.prepare(
    "SELECT * FROM student_status WHERE user_id=? AND status='pending'",
  ).bind(userId).first();
  if (!application || application.verification_method !== "chsi" || !application.submission_id) {
    return { ok: false, error: "not-pending" };
  }
  const raw = input?.report_fields || {};
  const fields = {
    reportType: new Set(["enrollment", "qualification"]).has(String(raw.report_type))
      ? String(raw.report_type)
      : "",
    institution: boundedBrowserField(raw.institution),
    enrollmentMonth: /^20\d{2}-(0[1-9]|1[0-2])$/.test(String(raw.enrollment_month || ""))
      ? String(raw.enrollment_month)
      : "",
    graduationMonth: /^20\d{2}-(0[1-9]|1[0-2])$/.test(String(raw.graduation_month || ""))
      ? String(raw.graduation_month)
      : "",
    status: boundedBrowserField(raw.status, 48),
  };
  const classified = classifyChsiReportFields(fields, application);
  if (classified.kind !== "verified") {
    return { ok: false, error: "browser-report-mismatch", reason: classified.code };
  }
  return reviewStudentApplication(env, admin, {
    user_id: userId,
    decision: "verified",
    note: "",
  }, {
    outcomeCode: "browser-assisted-match",
    auditEvent: "chsi-browser-assisted-approved",
    auditDetails: {
      report_type: classified.reportType,
      institution_match: true,
      study_dates_match: true,
      initiated_by_admin: true,
    },
    note: "学信网在线验证报告自动核验通过：学校、就读时间及学籍状态与申请信息一致。",
  });
}

async function readBoundedText(response, limit = MAX_BROWSER_RESPONSE_BYTES) {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > limit) return null;
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

async function renderChsiReport(env, code) {
  if (!enabled(env.STUDENT_CHSI_AUTOMATION_ENABLED)) {
    return { kind: "manual", code: "automation-disabled" };
  }
  if (!env.CHSI_BROWSER || typeof env.CHSI_BROWSER.quickAction !== "function") {
    return { kind: "manual", code: "automation-unavailable" };
  }
  let response;
  try {
    response = await env.CHSI_BROWSER.quickAction("content", {
      url: `${CHSI_REPORT_BASE}${encodeURIComponent(code)}`,
      cacheTTL: 0,
      gotoOptions: { timeout: 25_000, waitUntil: "domcontentloaded" },
      actionTimeout: 30_000,
      waitForTimeout: 750,
      bestAttempt: true,
      allowRequestPattern: ["^https://(?:[a-z0-9-]+\\.)*chsi\\.com\\.cn(?::443)?/"],
      rejectResourceTypes: ["image", "media", "font", "websocket"],
      setExtraHTTPHeaders: { "Accept-Language": "zh-CN,zh;q=0.9" },
      viewport: { width: 1280, height: 900 },
    });
  } catch {
    return { kind: "retry", code: "browser-network" };
  }
  if (!response?.ok) {
    const status = Number(response?.status) || 0;
    return status === 429 || status >= 500
      ? { kind: "retry", code: "browser-transient" }
      : { kind: "manual", code: "browser-request-rejected" };
  }
  const body = await readBoundedText(response);
  if (body == null) return { kind: "manual", code: "response-too-large" };
  let payload;
  try { payload = JSON.parse(body); } catch { return { kind: "retry", code: "browser-invalid-response" }; }
  if (!payload?.success || typeof payload.result !== "string") {
    return { kind: "manual", code: "browser-request-rejected" };
  }
  return { kind: "rendered", html: payload.result, meta: payload.meta || {} };
}

function reviewDeadlineIso(value) {
  const source = new Date(value || Date.now());
  const safe = Number.isFinite(source.getTime()) ? source : new Date();
  const china = new Date(safe.getTime() + 8 * 60 * 60_000);
  china.setUTCDate(china.getUTCDate() + 1);
  while (china.getUTCDay() === 0 || china.getUTCDay() === 6) china.setUTCDate(china.getUTCDate() + 1);
  return new Date(Date.UTC(
    china.getUTCFullYear(), china.getUTCMonth(), china.getUTCDate(), 10, 0, 0,
  )).toISOString();
}

async function reconcileJobs(env, now, userId = null) {
  const filter = userId ? " AND student.user_id=?" : "";
  const statement = env.DB.prepare(
    "INSERT OR IGNORE INTO student_verification_job " +
    "(submission_id,user_id,method,status,attempts,next_attempt_at,outcome_code,created_at,updated_at) " +
    "SELECT student.submission_id,student.user_id,student.verification_method," +
    "CASE WHEN student.verification_method='chsi' THEN 'pending' " +
    "WHEN student.verification_method='document' AND student.evidence_count>0 THEN 'manual' " +
    "WHEN student.verification_method='document' THEN 'awaiting_evidence' ELSE 'awaiting_email' END," +
    "0,CASE WHEN student.verification_method='chsi' THEN ? ELSE NULL END," +
    "CASE WHEN student.verification_method='document' AND student.evidence_count>0 " +
    "THEN 'document-review' ELSE NULL END,student.submitted_at,? FROM student_status student " +
    "WHERE student.status='pending' AND student.submission_id IS NOT NULL " +
    "AND student.verification_method IN ('chsi','document','provider')" + filter,
  );
  await (userId ? statement.bind(now, now, userId) : statement.bind(now, now)).run();

  const manual = await env.DB.prepare(
    "SELECT job.submission_id,student.submitted_at FROM student_verification_job job " +
    "JOIN student_status student ON student.submission_id=job.submission_id " +
    "WHERE job.status='manual' AND job.review_deadline IS NULL" + (userId ? " AND job.user_id=?" : "") +
    " ORDER BY student.submitted_at LIMIT 200",
  );
  const rows = await (userId ? manual.bind(userId) : manual).all();
  for (const row of rows.results || []) {
    await env.DB.prepare(
      "UPDATE student_verification_job SET review_deadline=?,updated_at=? " +
      "WHERE submission_id=? AND status='manual' AND review_deadline IS NULL",
    ).bind(reviewDeadlineIso(row.submitted_at), now, row.submission_id).run();
  }

  await env.DB.prepare(
    "UPDATE student_verification_job SET status='canceled',outcome_code='application-superseded'," +
    "lease_until=NULL,next_attempt_at=NULL,completed_at=?,updated_at=? WHERE status NOT IN ('complete','canceled') " +
    "AND NOT EXISTS (SELECT 1 FROM student_status student WHERE student.submission_id=student_verification_job.submission_id " +
    "AND student.user_id=student_verification_job.user_id AND student.status='pending')",
  ).bind(now, now).run();
}

async function automaticApprove(env, application, report, now) {
  const eligible = evaluateStudentEligibility({
    enrollment_start_month: application.enrollment_start_month,
    expected_graduation_month: application.expected_graduation_month,
    graduation_month: application.graduation_month,
  }, new Date(now));
  if (!eligible.ok) return false;
  const expiresAt = studentVerifiedExpiry(application, new Date(now));
  const results = await env.DB.batch([
    env.DB.prepare(
      "UPDATE student_status SET status='verified',basis='verified-chsi-report',verification_step='complete'," +
      "verified_at=?,expires_at=?,reviewed_by='automatic:chsi',review_note=NULL " +
      "WHERE user_id=? AND submission_id=? AND status='pending'",
    ).bind(now, expiresAt, application.user_id, application.submission_id),
    env.DB.prepare(
      "UPDATE student_evidence SET reviewed_at=?,delete_after=? " +
      "WHERE user_id=? AND submission_id=? AND deleted_at IS NULL",
    ).bind(now, addDaysIso(now, 7), application.user_id, application.submission_id),
    env.DB.prepare(
      "UPDATE student_verification_job SET status='complete',outcome_code='automatic-match'," +
      "lease_until=NULL,next_attempt_at=NULL,completed_at=?,updated_at=? " +
      "WHERE submission_id=? AND status='processing'",
    ).bind(now, now, application.submission_id),
    studentVerificationNoticeStatement(env, {
      submissionId: application.submission_id,
      userId: application.user_id,
      kind: "application_verified",
      now,
    }),
  ]);
  if (results[0]?.meta && results[0].meta.changes !== 1) return false;
  await auditStudentVerification(env, application.user_id, "chsi-auto-approved", "automatic:chsi", {
    report_type: report.reportType,
    institution_match: true,
    study_dates_match: true,
  });
  return true;
}

async function moveToManual(env, application, job, reason, now) {
  const code = MANUAL_CODES.has(reason) ? reason : "unexpected-page";
  const deadline = reviewDeadlineIso(application.submitted_at || now);
  const overdue = deadline <= now;
  const moved = await env.DB.prepare(
    "UPDATE student_verification_job SET status='manual',outcome_code=?,lease_until=NULL,next_attempt_at=NULL," +
    "review_deadline=?,updated_at=? WHERE submission_id=? AND status='processing' RETURNING submission_id",
  ).bind(code, deadline, now, application.submission_id).first();
  if (!moved) return false;
  await env.DB.prepare(
    "UPDATE student_status SET basis='chsi-manual-review',verification_step=? " +
    "WHERE user_id=? AND submission_id=? AND status='pending'",
  ).bind(overdue ? "review-overdue" : "manual-review", application.user_id, application.submission_id).run();
  await auditStudentVerification(env, application.user_id, "chsi-auto-fallback", "automatic:chsi", {
    reason: code,
    attempts: Number(job.attempts) || 0,
  });
  return true;
}

async function processClaim(env, job, now) {
  const application = await env.DB.prepare(
    "SELECT * FROM student_status WHERE user_id=? AND submission_id=? AND status='pending'",
  ).bind(job.user_id, job.submission_id).first();
  if (!application || application.verification_method !== "chsi") {
    await env.DB.prepare(
      "UPDATE student_verification_job SET status='canceled',outcome_code='application-superseded'," +
      "lease_until=NULL,next_attempt_at=NULL,completed_at=?,updated_at=? WHERE submission_id=?",
    ).bind(now, now, job.submission_id).run();
    return "canceled";
  }
  const evidence = await env.DB.prepare(
    "SELECT secret_cipher FROM student_evidence WHERE user_id=? AND submission_id=? " +
    "AND kind='chsi_code' AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1",
  ).bind(job.user_id, job.submission_id).first();
  const code = evidence?.secret_cipher ? await decryptStudentEvidenceSecret(env, evidence.secret_cipher) : "";
  if (!/^[A-Z0-9]{16}$/.test(code)) {
    await moveToManual(env, application, job, "evidence-unavailable", now);
    return "manual";
  }
  const rendered = await renderChsiReport(env, code);
  if (rendered.kind === "retry") {
    if (Number(job.attempts) < MAX_ATTEMPTS) {
      const delayMinutes = Number(job.attempts) <= 1 ? 15 : Number(job.attempts) === 2 ? 60 : 360;
      const next = new Date(new Date(now).getTime() + delayMinutes * 60_000).toISOString();
      await env.DB.prepare(
        "UPDATE student_verification_job SET status='pending',outcome_code=?,lease_until=NULL," +
        "next_attempt_at=?,updated_at=? WHERE submission_id=? AND status='processing'",
      ).bind(rendered.code, next, now, job.submission_id).run();
      return "retry";
    }
    await moveToManual(env, application, job, "retry-exhausted", now);
    return "manual";
  }
  if (rendered.kind === "manual") {
    await moveToManual(env, application, job, rendered.code, now);
    return "manual";
  }
  const classified = classifyChsiReport(rendered, application);
  if (classified.kind !== "verified") {
    await moveToManual(env, application, job, classified.code, now);
    return "manual";
  }
  return await automaticApprove(env, application, classified, now) ? "verified" : "canceled";
}

function adminRecipients(env) {
  return [...new Set(String(env.ADMIN_EMAILS || "").split(",")
    .map((value) => value.trim().toLowerCase())
    .filter((value) => /^[^\s@]+@[^\s@]+$/.test(value)))];
}

async function shortHash(value) {
  const bytes = new TextEncoder().encode(String(value));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest.slice(0, 8)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function adminReviewMessage(kind, deadline, siteOrigin) {
  let url;
  try { url = new URL("/admin/review", siteOrigin).toString(); }
  catch { url = "https://greenroom.ungetsu.net/admin/review"; }
  const overdue = kind === "overdue";
  const subject = overdue ? "Greenroom 学生资格审核已超时" : "Greenroom 有新的学生资格待复核";
  const text = overdue
    ? `有一项学生资格人工复核已超过处理时限（${deadline.slice(0, 10)}）。请前往管理台处理：\n${url}`
    : `自动核验遇到需要人工确认的情况。请在 ${deadline.slice(0, 10)} 前前往管理台处理：\n${url}`;
  const html = `<!doctype html><html lang="zh-CN"><body style="margin:0;background:#f3f5f2;color:#17201b;font-family:Arial,'PingFang SC','Microsoft YaHei',sans-serif"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border:1px solid #dfe5e0;border-radius:14px"><tr><td style="padding:32px"><div style="font-size:18px;font-weight:700;color:#0f3f2f">greenroom</div><h1 style="margin:28px 0 12px;font-size:24px">${subject.replace("Greenroom ", "")}</h1><p style="color:#5c6761;line-height:1.75">${overdue ? "一项人工复核已超过处理时限，请尽快处理。" : "自动核验遇到需要人工确认的情况，请按时完成复核。"}</p><p style="margin:24px 0"><a href="${url}" style="display:inline-block;padding:12px 20px;border-radius:999px;background:#143e31;color:#fff;text-decoration:none;font-weight:700">打开审核工作台</a></p><p style="color:#7a847e;font-size:12px">本邮件不包含申请人的身份或证明材料。</p></td></tr></table></td></tr></table></body></html>`;
  return { subject, text, html };
}

export async function processStudentVerificationAlerts(env, now = new Date().toISOString(), limit = 100) {
  const fromRaw = String(env.STUDENT_EMAIL_FROM || "").trim().toLowerCase();
  const recipients = adminRecipients(env);
  if (!recipients.length || !/^[^\s@]+@[^\s@]+$/.test(fromRaw)) {
    return { scanned: 0, sent: 0, overdue: 0, unavailable: true };
  }
  const rows = await env.DB.prepare(
    "SELECT submission_id,user_id,review_deadline,admin_notified_at,overdue_notified_at " +
    "FROM student_verification_job WHERE status='manual' AND review_deadline IS NOT NULL " +
    "AND (admin_notified_at IS NULL OR (review_deadline<=? AND overdue_notified_at IS NULL)) " +
    "ORDER BY review_deadline LIMIT ?",
  ).bind(now, Math.max(1, Math.min(200, Number(limit) || 100))).all();
  let sent = 0;
  let overdueCount = 0;
  for (const row of rows.results || []) {
    const overdue = row.review_deadline <= now;
    const kind = overdue ? "overdue" : "manual";
    if (overdue) {
      overdueCount += 1;
      await env.DB.prepare(
        "UPDATE student_status SET verification_step='review-overdue' " +
        "WHERE user_id=? AND submission_id=? AND status='pending'",
      ).bind(row.user_id, row.submission_id).run();
    }
    const content = adminReviewMessage(kind, row.review_deadline, env.SITE_ORIGIN || "https://greenroom.ungetsu.net");
    let delivered = true;
    for (const recipient of recipients) {
      const recipientKey = await shortHash(recipient);
      const ok = await sendStudentTransactionalEmail(env, {
        id: `${row.submission_id}-${kind}-${recipientKey}`,
        idempotencyPrefix: "greenroom-student-review",
        from: { email: fromRaw },
        to: recipient,
        ...content,
      });
      delivered = delivered && ok;
    }
    if (!delivered) continue;
    const field = overdue ? "overdue_notified_at" : "admin_notified_at";
    const alsoInitial = overdue && !row.admin_notified_at ? ",admin_notified_at=COALESCE(admin_notified_at,?)" : "";
    const values = overdue && !row.admin_notified_at
      ? [now, now, now, row.submission_id]
      : [now, now, row.submission_id];
    await env.DB.prepare(
      `UPDATE student_verification_job SET ${field}=?${alsoInitial},updated_at=? WHERE submission_id=? AND status='manual'`,
    ).bind(...values).run();
    sent += 1;
  }
  return { scanned: (rows.results || []).length, sent, overdue: overdueCount };
}

export async function processStudentVerificationQueue(env, options = {}) {
  if (!env.DB) return { reconciled: 0, claimed: 0, verified: 0, manual: 0, retried: 0, canceled: 0 };
  const now = String(options.now || new Date().toISOString());
  const userId = options.userId ? String(options.userId) : null;
  const limit = Math.max(1, Math.min(20, Number(options.limit) || 5));
  await reconcileJobs(env, now, userId);
  const due = env.DB.prepare(
    "SELECT submission_id FROM student_verification_job WHERE method='chsi' AND attempts<? " +
    "AND ((status='pending' AND (next_attempt_at IS NULL OR next_attempt_at<=?)) " +
    "OR (status='processing' AND lease_until<=?))" + (userId ? " AND user_id=?" : "") +
    " ORDER BY created_at LIMIT ?",
  );
  const dueRows = await (userId ? due.bind(MAX_ATTEMPTS, now, now, userId, limit) : due.bind(MAX_ATTEMPTS, now, now, limit)).all();
  const stats = { reconciled: 1, claimed: 0, verified: 0, manual: 0, retried: 0, canceled: 0 };
  for (const row of dueRows.results || []) {
    const lease = new Date(new Date(now).getTime() + 3 * 60_000).toISOString();
    const claimed = await env.DB.prepare(
      "UPDATE student_verification_job SET status='processing',attempts=attempts+1,lease_until=?,updated_at=? " +
      "WHERE submission_id=? AND attempts<? AND ((status='pending' AND (next_attempt_at IS NULL OR next_attempt_at<=?)) " +
      "OR (status='processing' AND lease_until<=?)) RETURNING *",
    ).bind(lease, now, row.submission_id, MAX_ATTEMPTS, now, now).first();
    if (!claimed) continue;
    stats.claimed += 1;
    const result = await processClaim(env, claimed, now);
    if (result === "verified") stats.verified += 1;
    else if (result === "manual") stats.manual += 1;
    else if (result === "retry") stats.retried += 1;
    else stats.canceled += 1;
  }
  const alerts = await processStudentVerificationAlerts(env, now, 100);
  return { ...stats, alerts };
}
