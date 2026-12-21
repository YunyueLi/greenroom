import { sameSecret as constantTimeEqual, toHex as hex, bytesToBase64Url, base64UrlToBytes } from "../../../../shared/runtime.js";
import { sendTransactionalEmail, authoritativeAccountEmail, emailParts, classifyResendEmailResponse, transientDeliveryFailure } from "../../mail/resend.js";
import { addDaysIso } from "../operations.js";
import DOMAIN_DENYLIST from "../data/academic-domain-denylist.json" with { type: "json" };

export function sendStudentTransactionalEmail(env, message) {
  return sendTransactionalEmail(env, { idempotencyPrefix: "greenroom-student", ...message });
}
export { authoritativeAccountEmail, emailParts, classifyResendEmailResponse, transientDeliveryFailure, constantTimeEqual, hex, bytesToBase64Url, base64UrlToBytes, addDaysIso };

const ENC = new TextEncoder();
const DEC = new TextDecoder();
const CHSI_URL = "https://www.chsi.com.cn/xlcx/bg.do?vcode=";
const ROR_URL = "https://api.ror.org/v2/organizations";
const MAX_ROR_BYTES = 768 * 1024;
const MAX_EVIDENCE_BYTES = 5 * 1024 * 1024;
const ACCEPTED_EVIDENCE = new Map([
  ["application/pdf", { extension: "pdf", signature: [0x25, 0x50, 0x44, 0x46, 0x2d] }],
  ["image/png", { extension: "png", signature: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] }],
  ["image/jpeg", { extension: "jpg", signature: [0xff, 0xd8, 0xff] }],
]);
const DENIED_DOMAINS = new Set([
  ...(DOMAIN_DENYLIST.abused || []),
  ...(DOMAIN_DENYLIST.stoplist || []),
]);

function secret(env) {
  const value = String(env.STUDENT_VERIFICATION_SECRET || "");
  return ENC.encode(value.length >= 32 ? value : "");
}

async function hmac(env, purpose, value) {
  const raw = secret(env);
  if (!raw.length) return "";
  const key = await crypto.subtle.importKey(
    "raw",
    raw,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", key, ENC.encode(`${purpose}:${value}`)));
}

async function aesKey(env) {
  const raw = secret(env);
  if (!raw.length) return null;
  const digest = await crypto.subtle.digest("SHA-256", ENC.encode(`greenroom-student-aes-v1:${DEC.decode(raw)}`));
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

async function encryptSecret(env, value) {
  const key = await aesKey(env);
  if (!key) return "";
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, ENC.encode(String(value)));
  return `v1.${bytesToBase64Url(iv)}.${bytesToBase64Url(new Uint8Array(cipher))}`;
}

async function decryptSecret(env, value) {
  const [version, iv, cipher, extra] = String(value || "").split(".");
  if (version !== "v1" || !iv || !cipher || extra) return "";
  const key = await aesKey(env);
  if (!key) return "";
  try {
    const clear = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64UrlToBytes(iv) },
      key,
      base64UrlToBytes(cipher),
    );
    return DEC.decode(clear);
  } catch {
    return "";
  }
}

/* Only the queue worker imports this helper. The clear value must stay in the
   current isolate and must never be returned, logged, or persisted elsewhere. */
export async function decryptStudentEvidenceSecret(env, value) {
  return decryptSecret(env, value);
}

function normalizeText(value) {
  return String(value || "").normalize("NFKC").trim().replace(/\s+/g, " ");
}

function normalizeForMatch(value) {
  return normalizeText(value).toLocaleLowerCase().replace(/[\s·・.,，。()（）'’\-]/g, "");
}

function normalizeDomain(value) {
  const domain = String(value || "").trim().toLowerCase().replace(/^\.+|\.+$/g, "");
  return /^[a-z0-9.-]{3,253}$/.test(domain) && !domain.includes("..") ? domain : "";
}

function maskedEmail(parts) {
  const local = parts.local.length <= 2
    ? `${parts.local[0] || "*"}*`
    : `${parts.local.slice(0, 2)}${"*".repeat(Math.min(6, parts.local.length - 2))}`;
  return `${local}@${parts.domain}`;
}

function domainWithin(domain, parent) {
  return domain === parent || domain.endsWith(`.${parent}`);
}

function deniedDomain(domain) {
  for (const blocked of DENIED_DOMAINS) {
    if (domainWithin(domain, blocked)) return true;
  }
  return false;
}

function acceptedSchoolDomain(domain, domains) {
  return !deniedDomain(domain) && (domains || []).some((item) => domainWithin(domain, normalizeDomain(item)));
}

function validMonth(value) {
  const text = String(value || "");
  if (!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(text)) return "";
  const year = Number(text.slice(0, 4));
  return year >= 1990 && year <= 2200 ? text : "";
}

function monthIndex(value) {
  return Number(value.slice(0, 4)) * 12 + Number(value.slice(5, 7)) - 1;
}

function currentMonth(at = new Date()) {
  return `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, "0")}`;
}

function endOfMonthIso(month) {
  const year = Number(month.slice(0, 4));
  const index = Number(month.slice(5, 7));
  return new Date(Date.UTC(year, index, 0, 23, 59, 59)).toISOString();
}

function eligibility(input, at = new Date()) {
  const nowMonth = currentMonth(at);
  const nowIndex = monthIndex(nowMonth);
  const start = validMonth(input.enrollment_start_month);
  const submittedGraduation = String(input.graduation_month || "");
  const legacyExpectedGraduation = String(input.expected_graduation_month || "");
  if (submittedGraduation && legacyExpectedGraduation && submittedGraduation !== legacyExpectedGraduation) {
    return { ok: false, error: "bad-study-dates" };
  }
  const graduation = validMonth(submittedGraduation || legacyExpectedGraduation);
  if (!start || !graduation) return { ok: false, error: "bad-study-dates" };

  const startIndex = monthIndex(start);
  const graduationIndex = monthIndex(graduation);
  if (startIndex > nowIndex || startIndex < nowIndex - 120 || graduationIndex > nowIndex + 96 ||
      graduationIndex < startIndex) {
    return { ok: false, error: "bad-study-dates" };
  }
  if (graduationIndex < nowIndex - 12) return { ok: false, error: "not-eligible" };

  // The client never decides the eligibility category. Derive it from the
  // submitted month so tampered or stale clients cannot create a mismatch.
  const applicantType = graduationIndex >= nowIndex ? "current" : "recent_graduate";
  return {
    ok: true,
    applicantType,
    enrollmentStartMonth: start,
    expectedGraduationMonth: applicantType === "current" ? graduation : null,
    graduationMonth: applicantType === "recent_graduate" ? graduation : null,
  };
}

export function evaluateStudentEligibility(input, at = new Date()) {
  return eligibility(input, at);
}

function verifiedExpiry(row, at = new Date()) {
  const annual = addDaysIso(at.toISOString(), 365);
  if (row.applicant_type === "current" && validMonth(row.expected_graduation_month)) {
    const academicEnd = addDaysIso(endOfMonthIso(row.expected_graduation_month), 31);
    return (academicEnd < annual ? academicEnd : annual).slice(0, 10);
  }
  if (row.applicant_type === "recent_graduate" && validMonth(row.graduation_month)) {
    return addDaysIso(endOfMonthIso(row.graduation_month), 365).slice(0, 10);
  }
  return annual.slice(0, 10);
}

export function studentVerifiedExpiry(row, at = new Date()) {
  return verifiedExpiry(row, at);
}


function publicStudent(row) {
  if (!row) return { status: "none", verified: false };
  let institutionDomains = [];
  try { institutionDomains = JSON.parse(row.institution_domains || "[]"); } catch {}
  return {
    status: row.status,
    verified: row.status === "verified",
    applicant_type: row.applicant_type || null,
    institution: row.institution || null,
    institution_country: row.institution_country || null,
    enrollment_start_month: row.enrollment_start_month || null,
    expected_graduation_month: row.expected_graduation_month || null,
    graduation_month: row.graduation_month || null,
    verification_method: row.verification_method || null,
    verification_step: row.verification_step || null,
    school_email_masked: row.school_email_masked || null,
    school_email_verified: !!row.school_email_verified_at,
    school_email_supported: institutionDomains.some((domain) => !deniedDomain(normalizeDomain(domain))),
    evidence_count: Number(row.evidence_count) || 0,
    submitted_at: row.submitted_at || null,
    expires_at: row.expires_at || null,
    automation_status: row.automation_status || null,
    automation_outcome: row.automation_outcome || null,
    review_deadline: row.review_deadline || null,
  };
}

export async function studentState(env, userId) {
  const row = await env.DB.prepare(
    "SELECT student.*,job.status AS automation_status,job.outcome_code AS automation_outcome," +
    "job.review_deadline FROM student_status student LEFT JOIN student_verification_job job " +
    "ON job.submission_id=student.submission_id WHERE student.user_id=?",
  ).bind(userId).first();
  if (!row) return publicStudent(null);
  const today = new Date().toISOString().slice(0, 10);
  if (row.status === "verified" && row.expires_at && row.expires_at < today) {
    await env.DB.prepare(
      "UPDATE student_status SET status='expired',verification_step='expired' WHERE user_id=? AND status='verified'",
    ).bind(userId).run();
    return publicStudent({ ...row, status: "expired", verification_step: "expired" });
  }
  return publicStudent(row);
}

async function audit(env, userId, event, actor, detail = null) {
  await env.DB.prepare(
    "INSERT INTO student_verification_audit (user_id,event,actor,detail,at) VALUES (?,?,?,?,?)",
  ).bind(userId, event, actor || null, detail ? JSON.stringify(detail) : null, new Date().toISOString()).run();
}

export async function auditStudentVerification(env, userId, event, actor, detail = null) {
  return audit(env, userId, event, actor, detail);
}

const STUDENT_NOTICE_KINDS = new Set([
  "application_submitted",
  "application_verified",
  "application_rejected",
]);

/**
 * Build one outbox insert so the public status transition and its email are
 * committed in the same D1 batch. The unique submission/kind pair makes
 * repeated uploads, webhook retries and overlapping review actions harmless.
 */
export function studentVerificationNoticeStatement(env, {
  submissionId,
  userId,
  kind,
  now = new Date().toISOString(),
}) {
  if (!env.DB || !submissionId || !userId || !STUDENT_NOTICE_KINDS.has(kind)) {
    throw new Error("invalid-student-verification-notice");
  }
  const id = `svn_${crypto.randomUUID().replaceAll("-", "")}`;
  return env.DB.prepare(
    "INSERT OR IGNORE INTO student_verification_notice " +
    "(id,submission_id,user_id,kind,status,attempts,created_at,updated_at) " +
    "VALUES (?,?,?,?,'pending',0,?,?)",
  ).bind(id, submissionId, userId, kind, now, now);
}


export {
  ENC, DEC, CHSI_URL, ROR_URL, MAX_ROR_BYTES, MAX_EVIDENCE_BYTES, ACCEPTED_EVIDENCE, DENIED_DOMAINS,
  secret, hmac, aesKey, encryptSecret, decryptSecret,
  normalizeText, normalizeForMatch, normalizeDomain, maskedEmail, domainWithin, deniedDomain,
  acceptedSchoolDomain, validMonth, monthIndex, currentMonth, endOfMonthIso, eligibility,
  verifiedExpiry, publicStudent, audit, STUDENT_NOTICE_KINDS,
};
