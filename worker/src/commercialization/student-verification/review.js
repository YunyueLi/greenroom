import {
  CHSI_URL, ACCEPTED_EVIDENCE, addDaysIso, eligibility, normalizeText, verifiedExpiry, studentState, audit,
  studentVerificationNoticeStatement, decryptSecret,
} from "./shared.js";

export async function studentReviewContext(env, userId) {
  const student = await env.DB.prepare("SELECT * FROM student_status WHERE user_id=?").bind(userId).first();
  if (!student) return null;
  const rows = await env.DB.prepare(
    "SELECT id,kind,content_type,size_bytes,sha256,secret_cipher,created_at,reviewed_at,delete_after,deleted_at " +
    "FROM student_evidence WHERE user_id=? AND submission_id=? ORDER BY created_at",
  ).bind(userId, student.submission_id).all();
  const job = student.submission_id ? await env.DB.prepare(
    "SELECT status,attempts,outcome_code,review_deadline,admin_notified_at,overdue_notified_at," +
    "created_at,updated_at,completed_at FROM student_verification_job WHERE submission_id=?",
  ).bind(student.submission_id).first() : null;
  const evidence = [];
  for (const row of rows.results || []) {
    let officialUrl = null;
    if (row.kind === "chsi_code" && row.secret_cipher && !row.deleted_at) {
      const code = await decryptSecret(env, row.secret_cipher);
      if (/^[A-Z0-9]{16}$/.test(code)) officialUrl = `${CHSI_URL}${encodeURIComponent(code)}`;
    }
    evidence.push({
      id: row.id,
      kind: row.kind,
      content_type: row.content_type,
      size_bytes: Number(row.size_bytes) || 0,
      sha256: row.sha256 || null,
      created_at: row.created_at,
      delete_after: row.delete_after,
      deleted: !!row.deleted_at,
      official_url: officialUrl,
    });
  }
  return {
    student: {
      user_id: student.user_id,
      submission_id: student.submission_id,
      status: student.status,
      account_email: student.account_email,
      basis: student.basis,
      applicant_type: student.applicant_type,
      institution: student.institution,
      institution_source: student.institution_source,
      institution_id: student.institution_id,
      institution_country: student.institution_country,
      institution_locality: student.institution_locality,
      enrollment_start_month: student.enrollment_start_month,
      expected_graduation_month: student.expected_graduation_month,
      graduation_month: student.graduation_month,
      verification_method: student.verification_method,
      verification_step: student.verification_step,
      school_email_masked: student.school_email_masked,
      school_email_verified_at: student.school_email_verified_at,
      evidence_count: Number(student.evidence_count) || 0,
      submitted_at: student.submitted_at,
      verified_at: student.verified_at,
      expires_at: student.expires_at,
      reviewed_by: student.reviewed_by,
      review_note: student.review_note,
    },
    evidence,
    automation: job ? {
      status: job.status,
      attempts: Number(job.attempts) || 0,
      outcome_code: job.outcome_code || null,
      review_deadline: job.review_deadline || null,
      admin_notified_at: job.admin_notified_at || null,
      overdue_notified_at: job.overdue_notified_at || null,
      created_at: job.created_at,
      updated_at: job.updated_at,
      completed_at: job.completed_at || null,
    } : null,
  };
}

export async function studentEvidenceObject(env, userId, evidenceId) {
  const row = await env.DB.prepare(
    "SELECT evidence.object_key,evidence.content_type,evidence.deleted_at FROM student_evidence evidence " +
    "JOIN student_status student ON student.user_id=evidence.user_id " +
    "AND student.submission_id=evidence.submission_id " +
    "WHERE evidence.id=? AND evidence.user_id=? AND evidence.kind='document'",
  ).bind(evidenceId, userId).first();
  if (!row || row.deleted_at || !row.object_key || !env.STUDENT_EVIDENCE) return null;
  const object = await env.STUDENT_EVIDENCE.get(row.object_key);
  if (!object?.body) return null;
  return { body: object.body, contentType: row.content_type || "application/octet-stream" };
}

export async function reviewStudentApplication(env, admin, input, options = {}) {
  const userId = String(input.user_id || "");
  const decision = String(input.decision || "");
  /* 浏览器辅助核验也复用同一套开通、材料删除、通知和审计事务。调用方只能从
     Worker 内部传入 options；公开审核接口始终只使用用户提交的 input。 */
  const reviewNote = normalizeText(options.note ?? input.note).slice(0, 500);
  if (!userId || !new Set(["verified", "rejected"]).has(decision)) {
    return { ok: false, error: "bad-review" };
  }
  if (decision === "rejected" && reviewNote.length < 4) return { ok: false, error: "review-note-required" };
  const current = await env.DB.prepare("SELECT * FROM student_status WHERE user_id=?").bind(userId).first();
  if (!current || current.status !== "pending" || !current.submission_id) {
    return { ok: false, error: "not-pending" };
  }
  const currentEvidence = await env.DB.prepare(
    "SELECT 1 AS found FROM student_evidence WHERE user_id=? AND submission_id=? AND deleted_at IS NULL " +
    "AND ((kind='chsi_code' AND secret_cipher IS NOT NULL) " +
    "OR (kind='document' AND object_key IS NOT NULL) OR kind='provider_result') LIMIT 1",
  ).bind(userId, current.submission_id).first();
  if (!currentEvidence) return { ok: false, error: "not-pending" };
  const eligible = eligibility({
    applicant_type: current.applicant_type,
    enrollment_start_month: current.enrollment_start_month,
    expected_graduation_month: current.expected_graduation_month,
    graduation_month: current.graduation_month,
  });
  if (decision === "verified" && !eligible.ok) return { ok: false, error: eligible.error || "not-eligible" };
  const now = new Date().toISOString();
  const expiresAt = decision === "verified" ? verifiedExpiry(current) : null;
  const basis = decision === "verified"
    ? (current.verification_method === "chsi" ? "verified-chsi-report" : "verified-current-document")
    : "manual-rejected";
  const results = await env.DB.batch([
    env.DB.prepare(
      "UPDATE student_status SET status=?,basis=?,verification_step=?,verified_at=?,expires_at=?," +
      "reviewed_by=?,review_note=? WHERE user_id=? AND submission_id=? AND status='pending'",
    ).bind(
      decision,
      basis,
      decision === "verified" ? "complete" : "rejected",
      decision === "verified" ? now : null,
      expiresAt,
      admin.email || admin.userId,
      reviewNote || null,
      userId,
      current.submission_id,
    ),
    env.DB.prepare(
      "UPDATE student_evidence SET reviewed_at=?,delete_after=? " +
      "WHERE user_id=? AND submission_id=? AND deleted_at IS NULL",
    ).bind(now, addDaysIso(now, 7), userId, current.submission_id),
    env.DB.prepare(
      "UPDATE student_verification_job SET status='complete',outcome_code=?,lease_until=NULL," +
      "next_attempt_at=NULL,completed_at=?,updated_at=? WHERE submission_id=?",
    ).bind(
      decision === "verified"
        ? String(options.outcomeCode || "manual-approved")
        : "manual-rejected",
      now,
      now,
      current.submission_id,
    ),
    studentVerificationNoticeStatement(env, {
      submissionId: current.submission_id,
      userId,
      kind: decision === "verified" ? "application_verified" : "application_rejected",
      now,
    }),
  ]);
  if (results[0]?.meta && results[0].meta.changes !== 1) return { ok: false, error: "not-pending" };
  await audit(
    env,
    userId,
    decision === "verified" ? String(options.auditEvent || "application-approved") : "application-rejected",
    admin.email || admin.userId,
    { basis, ...(options.auditDetails || {}) },
  );
  return { ok: true, student: await studentState(env, userId) };
}


export async function cleanupStudentVerification(env, now = new Date().toISOString(), limit = 100) {
  if (!env.DB) return { evidence_deleted: 0, challenges_deleted: 0 };
  const due = await env.DB.prepare(
    "SELECT id,user_id,submission_id,object_key FROM student_evidence " +
    "WHERE delete_after IS NOT NULL AND delete_after<=? " +
    "AND (object_key IS NOT NULL OR secret_cipher IS NOT NULL) ORDER BY delete_after LIMIT ?",
  ).bind(now, limit).all();
  let evidenceDeleted = 0;
  const affected = new Set();
  for (const item of due.results || []) {
    if (item.object_key && env.STUDENT_EVIDENCE) {
      try { await env.STUDENT_EVIDENCE.delete(item.object_key); } catch { continue; }
    }
    await env.DB.prepare(
      "UPDATE student_evidence SET object_key=NULL,secret_cipher=NULL,deleted_at=COALESCE(deleted_at,?) " +
      "WHERE id=? AND (object_key IS NOT NULL OR secret_cipher IS NOT NULL)",
    ).bind(now, item.id).run();
    affected.add(`${item.user_id}\n${item.submission_id || ""}`);
    evidenceDeleted += 1;
  }
  for (const key of affected) {
    const [userId, submissionId] = key.split("\n");
    await env.DB.prepare(
      "UPDATE student_status SET evidence_count=(SELECT COUNT(*) FROM student_evidence " +
      "WHERE user_id=? AND submission_id=? AND deleted_at IS NULL) " +
      "WHERE user_id=? AND submission_id=?",
    ).bind(userId, submissionId, userId, submissionId).run();
  }
  const challenges = await env.DB.prepare(
    "DELETE FROM student_email_challenge WHERE expires_at<? RETURNING id",
  ).bind(addDaysIso(now, -1)).all();
  return { evidence_deleted: evidenceDeleted, challenges_deleted: (challenges.results || []).length };
}

