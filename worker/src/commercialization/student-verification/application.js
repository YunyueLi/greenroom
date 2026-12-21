import {
  CHSI_URL, MAX_EVIDENCE_BYTES, ACCEPTED_EVIDENCE, constantTimeEqual, hex, addDaysIso,
  hmac, encryptSecret, normalizeText, normalizeDomain, maskedEmail, emailParts,
  deniedDomain, acceptedSchoolDomain, validMonth, eligibility, verifiedExpiry,
  publicStudent, studentState, audit, studentVerificationNoticeStatement,
  sendStudentTransactionalEmail, transientDeliveryFailure,
} from "./shared.js";
import { verifiedInstitutionToken } from "./institutions.js";

export async function submitStudentApplication(env, user, input) {
  const institution = await verifiedInstitutionToken(env, input.institution_token);
  if (!institution) return { ok: false, error: "bad-institution" };
  const eligible = eligibility(input);
  if (!eligible.ok) return eligible;
  const method = String(input.verification_method || "");
  const schoolEmailSupported = (institution.domains || []).some((domain) => !deniedDomain(normalizeDomain(domain)));
  if (!new Set(["chsi", "document", "provider"]).has(method)) {
    return { ok: false, error: "bad-verification-method" };
  }
  if (institution.country === "CN" && method === "provider") return { ok: false, error: "bad-verification-method" };
  if (institution.country !== "CN" && method === "chsi") return { ok: false, error: "bad-verification-method" };
  if (method === "provider" && !schoolEmailSupported) return { ok: false, error: "bad-verification-method" };
  const now = new Date().toISOString();
  let evidence = null;
  if (method === "chsi") {
    if (institution.country !== "CN") return { ok: false, error: "bad-verification-method" };
    const code = String(input.chsi_code || "").replace(/[\s-]/g, "").toUpperCase();
    if (!/^[A-Z0-9]{16}$/.test(code)) return { ok: false, error: "bad-chsi-code" };
    evidence = {
      id: `sev_${crypto.randomUUID().replaceAll("-", "")}`,
      code,
      cipher: await encryptSecret(env, code),
      hash: await hmac(env, "chsi-code-v1", code),
    };
    if (!evidence.cipher || !evidence.hash) return { ok: false, error: "verification-unavailable" };
    const used = await env.DB.prepare(
      "SELECT user_id FROM student_evidence WHERE secret_hash=? AND user_id<>? LIMIT 1",
    ).bind(evidence.hash, user.userId).first();
    if (used) return { ok: false, error: "evidence-already-used" };
  }
  const basis = method === "chsi" ? "chsi-auto-pending"
    : method === "provider" ? "school-email-required" : "document-required";
  const step = method === "chsi" ? "auto-checking"
    : method === "provider" ? "email-required" : "evidence-required";
  const submissionId = `sas_${crypto.randomUUID().replaceAll("-", "")}`;
  const graduationDate = eligible.expectedGraduationMonth
    ? `${eligible.expectedGraduationMonth}-01`
    : eligible.graduationMonth ? `${eligible.graduationMonth}-01` : null;
  const statements = [
    env.DB.prepare(
      "INSERT INTO student_status " +
      "(user_id,submission_id,status,account_email,institution,graduation_date,basis,submitted_at,applicant_type," +
      "institution_source,institution_id,institution_country,institution_locality,institution_domains," +
      "enrollment_start_month,expected_graduation_month,graduation_month,verification_method," +
      "verification_step,evidence_count) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0) " +
      "ON CONFLICT(user_id) DO UPDATE SET submission_id=excluded.submission_id,status='pending'," +
      "account_email=NULL,institution=excluded.institution," +
      "graduation_date=excluded.graduation_date,basis=excluded.basis," +
      "submitted_at=excluded.submitted_at,verified_at=NULL,expires_at=NULL,reviewed_by=NULL,review_note=NULL," +
      "applicant_type=excluded.applicant_type,institution_source=excluded.institution_source," +
      "institution_id=excluded.institution_id,institution_country=excluded.institution_country," +
      "institution_locality=excluded.institution_locality,institution_domains=excluded.institution_domains," +
      "enrollment_start_month=excluded.enrollment_start_month," +
      "expected_graduation_month=excluded.expected_graduation_month,graduation_month=excluded.graduation_month," +
      "verification_method=excluded.verification_method,verification_step=excluded.verification_step," +
      "school_email=NULL,school_email_hash=NULL,school_email_domain=NULL,school_email_masked=NULL," +
      "school_email_verified_at=NULL,evidence_count=0",
    ).bind(
      user.userId,
      submissionId,
      "pending",
      null,
      institution.name,
      graduationDate,
      basis,
      now,
      eligible.applicantType,
      institution.source,
      institution.id,
      institution.country,
      institution.locality || null,
      JSON.stringify(institution.domains || []),
      eligible.enrollmentStartMonth,
      eligible.expectedGraduationMonth,
      eligible.graduationMonth,
      method,
      step,
    ),
    env.DB.prepare(
      "UPDATE student_evidence SET deleted_at=COALESCE(deleted_at,?),delete_after=? " +
      "WHERE user_id=? AND (submission_id IS NULL OR submission_id<>?) AND deleted_at IS NULL",
    ).bind(now, now, user.userId, submissionId),
    env.DB.prepare(
      "UPDATE student_verification_job SET status='canceled',outcome_code='superseded'," +
      "lease_until=NULL,next_attempt_at=NULL,completed_at=?,updated_at=? " +
      "WHERE user_id=? AND submission_id<>? AND status<>'complete' AND status<>'canceled'",
    ).bind(now, now, user.userId, submissionId),
    env.DB.prepare(
      "INSERT INTO student_verification_job " +
      "(submission_id,user_id,method,status,attempts,next_attempt_at,created_at,updated_at) " +
      "VALUES (?,?,?,?,0,?,?,?)",
    ).bind(
      submissionId,
      user.userId,
      method,
      method === "chsi" ? "pending" : method === "provider" ? "awaiting_email" : "awaiting_evidence",
      method === "chsi" ? now : null,
      now,
      now,
    ),
  ];
  if (evidence) {
    statements.push(env.DB.prepare(
      "INSERT INTO student_evidence " +
      "(id,user_id,submission_id,kind,secret_cipher,secret_hash,created_at,delete_after) " +
      "VALUES (?,?,?,?,?,?,?,?)",
    ).bind(
      evidence.id,
      user.userId,
      submissionId,
      "chsi_code",
      evidence.cipher,
      evidence.hash,
      now,
      addDaysIso(now, 30),
    ));
  }
  if (method === "chsi") {
    statements.push(studentVerificationNoticeStatement(env, {
      submissionId,
      userId: user.userId,
      kind: "application_submitted",
      now,
    }));
  }
  statements.push(env.DB.prepare(
    "UPDATE student_status SET evidence_count=(SELECT COUNT(*) FROM student_evidence " +
    "WHERE user_id=? AND submission_id=? AND deleted_at IS NULL) " +
    "WHERE user_id=? AND submission_id=? AND status='pending'",
  ).bind(user.userId, submissionId, user.userId, submissionId));
  try {
    await env.DB.batch(statements);
  } catch (error) {
    if (/unique|student_evidence\.(secret_hash|sha256)/i.test(String(error?.message || error))) {
      return { ok: false, error: "evidence-already-used" };
    }
    throw error;
  }
  await audit(env, user.userId, "application-submitted", user.userId, {
    submission_id: submissionId,
    institution_source: institution.source,
    institution_id: institution.id,
    applicant_type: eligible.applicantType,
    method,
  });
  return { ok: true, student: await studentState(env, user.userId) };
}

function randomCode() {
  const ceiling = Math.floor(0x1_0000_0000 / 1_000_000) * 1_000_000;
  const value = new Uint32Array(1);
  do crypto.getRandomValues(value); while (value[0] >= ceiling);
  return String(value[0] % 1_000_000).padStart(6, "0");
}

function studentEmailMessage(code, zh) {
  const subject = zh ? "Greenroom 学校邮箱验证码" : "Your Greenroom school email verification code";
  const text = zh
    ? `你的验证码是 ${code}。验证码 10 分钟内有效。\n\n验证码用于确认你可以访问与所选院校匹配的学校邮箱；符合条件的境外院校申请将在验证成功后自动开通学生优惠。若非本人操作，请忽略本邮件。`
    : `Your verification code is ${code}. It expires in 10 minutes.\n\nThe code confirms access to an institutional email matching the selected institution. Eligible applications outside mainland China are approved automatically after successful verification. Ignore this email if you did not request it.`;
  const heading = zh ? "验证学校邮箱" : "Verify your school email";
  const expiry = zh ? "验证码将在 10 分钟后失效。" : "This code expires in 10 minutes.";
  const boundary = zh
    ? "学校邮箱域名必须与所选院校匹配；符合条件的境外院校申请将在验证成功后自动开通。"
    : "The email domain must match the selected institution. Eligible applications outside mainland China are approved automatically.";
  const ignore = zh ? "若非本人操作，请忽略本邮件。" : "If you did not request this, you can safely ignore this email.";
  const html = `<!doctype html><html lang="${zh ? "zh-CN" : "en"}"><body style="margin:0;background:#f3f5f2;color:#17201b;font-family:Arial,'PingFang SC','Microsoft YaHei',sans-serif"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f5f2"><tr><td align="center" style="padding:32px 16px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #dfe5e0;border-radius:14px"><tr><td style="padding:32px"><div style="font-size:18px;font-weight:700;color:#0f3f2f">greenroom</div><h1 style="margin:30px 0 10px;font-size:24px;line-height:1.35">${heading}</h1><p style="margin:0;color:#5c6761;font-size:15px;line-height:1.7">${expiry}</p><div style="margin:26px 0;padding:18px 20px;background:#f0f5f1;border-radius:10px;font-size:30px;font-weight:700;letter-spacing:8px;text-align:center;font-variant-numeric:tabular-nums">${code}</div><p style="margin:0;color:#5c6761;font-size:14px;line-height:1.75">${boundary}</p><p style="margin:12px 0 0;color:#7a847e;font-size:13px;line-height:1.7">${ignore}</p></td></tr></table></td></tr></table></body></html>`;
  return { subject, text, html };
}

export async function startStudentEmailVerification(env, user, input) {
  const row = await env.DB.prepare("SELECT * FROM student_status WHERE user_id=?").bind(user.userId).first();
  if (!row || row.status !== "pending" || !row.submission_id) {
    return { ok: false, error: "no-pending-application" };
  }
  const parts = emailParts(input.school_email);
  if (!parts) return { ok: false, error: "bad-school-email" };
  let domains = [];
  try { domains = JSON.parse(row.institution_domains || "[]"); } catch {}
  if (!acceptedSchoolDomain(parts.domain, domains)) {
    return { ok: false, error: deniedDomain(parts.domain) ? "school-email-not-eligible" : "school-email-domain-mismatch" };
  }
  const emailHash = await hmac(env, "school-email-v1", parts.email);
  if (!emailHash) return { ok: false, error: "verification-unavailable" };
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const rate = await env.DB.prepare(
    "SELECT COUNT(*) AS count,MAX(created_at) AS latest FROM student_email_challenge " +
    "WHERE (user_id=? OR email_hash=?) AND created_at>=?",
  ).bind(user.userId, emailHash, since).first();
  if (Number(rate?.count) >= 3) return { ok: false, error: "rate-limited" };
  if (rate?.latest && Date.now() - new Date(rate.latest).getTime() < 60_000) {
    return { ok: false, error: "rate-limited" };
  }
  if ((!env.STUDENT_EMAIL || typeof env.STUDENT_EMAIL.send !== "function") && !String(env.RESEND_API_KEY || "").trim()) {
    return { ok: false, error: "email-unavailable" };
  }
  const from = emailParts(env.STUDENT_EMAIL_FROM);
  if (!from) return { ok: false, error: "email-unavailable" };
  const id = `sec_${crypto.randomUUID().replaceAll("-", "")}`;
  const code = randomCode();
  const codeHash = await hmac(env, "school-email-code-v1", `${id}:${code}`);
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
  try {
    await env.DB.prepare(
      "INSERT INTO student_email_challenge " +
      "(id,user_id,submission_id,email_hash,email_domain,email_masked,code_hash,created_at,expires_at,attempts) " +
      "VALUES (?,?,?,?,?,?,?,?,?,0)",
    ).bind(
      id,
      user.userId,
      row.submission_id,
      emailHash,
      parts.domain,
      maskedEmail(parts),
      codeHash,
      now,
      expiresAt,
    ).run();
  } catch (error) {
    const message = String(error?.message || error);
    if (/student-email-rate-limit/i.test(message)) {
      return { ok: false, error: "rate-limited" };
    }
    if (/student-email-stale-submission/i.test(message)) {
      return { ok: false, error: "no-pending-application" };
    }
    throw error;
  }
  const zh = String(input.lang || "zh").toLowerCase() !== "en";
  const content = studentEmailMessage(code, zh);
  try {
    const sent = await sendStudentTransactionalEmail(env, {
      id,
      from,
      to: parts.email,
      ...content,
    });
    if (!sent) throw new Error("student-email-delivery-failed");
  } catch {
    await env.DB.prepare("DELETE FROM student_email_challenge WHERE id=?").bind(id).run();
    return { ok: false, error: "email-unavailable" };
  }
  await env.DB.prepare("UPDATE student_email_challenge SET sent_at=? WHERE id=?").bind(now, id).run();
  await audit(env, user.userId, "school-email-code-sent", user.userId, { domain: parts.domain });
  return { ok: true, challenge_id: id, email_masked: maskedEmail(parts), expires_at: expiresAt };
}

export async function verifyStudentEmail(env, user, input) {
  const id = String(input.challenge_id || "");
  const code = String(input.code || "").replace(/\s/g, "");
  if (!/^sec_[a-f0-9]{32}$/.test(id) || !/^\d{6}$/.test(code)) return { ok: false, error: "bad-code" };
  const now = new Date().toISOString();
  const row = await env.DB.prepare(
    "UPDATE student_email_challenge SET attempts=attempts+1 " +
    "WHERE id=? AND user_id=? AND sent_at IS NOT NULL AND consumed_at IS NULL " +
    "AND expires_at>? AND attempts<5 AND EXISTS (SELECT 1 FROM student_status " +
    "WHERE user_id=? AND submission_id=student_email_challenge.submission_id AND status='pending') RETURNING *",
  ).bind(id, user.userId, now, user.userId).first();
  if (!row) {
    return { ok: false, error: "code-expired" };
  }
  const wanted = await hmac(env, "school-email-code-v1", `${id}:${code}`);
  if (!wanted || !constantTimeEqual(wanted, row.code_hash)) {
    return { ok: false, error: "bad-code" };
  }
  const application = await env.DB.prepare(
    "SELECT * FROM student_status WHERE user_id=? AND submission_id=? AND status='pending'",
  ).bind(user.userId, row.submission_id).first();
  if (!application) return { ok: false, error: "no-pending-application" };
  const autoApprove = application.verification_method === "provider" && application.institution_country !== "CN";
  let autoExpiry = null;
  if (autoApprove) {
    const eligible = eligibility({
      enrollment_start_month: application.enrollment_start_month,
      expected_graduation_month: application.expected_graduation_month,
      graduation_month: application.graduation_month,
    });
    if (!eligible.ok) return { ok: false, error: eligible.error || "not-eligible" };
    autoExpiry = verifiedExpiry(application);
  }
  const consumeToken = `consume:${crypto.randomUUID()}`;
  const statements = [
    env.DB.prepare(
      "UPDATE student_email_challenge SET consumed_at=?,consume_token=? " +
      "WHERE id=? AND user_id=? AND consumed_at IS NULL AND attempts<=5 " +
      "AND EXISTS (SELECT 1 FROM student_status WHERE user_id=? " +
      "AND submission_id=student_email_challenge.submission_id AND status='pending')",
    ).bind(now, consumeToken, id, user.userId, user.userId),
    autoApprove
      ? env.DB.prepare(
        "UPDATE student_status SET school_email=NULL,school_email_hash=?,school_email_domain=?," +
        "school_email_masked=?,school_email_verified_at=?,status='verified',basis='verified-school-email'," +
        "verification_step='complete',verified_at=?,expires_at=?,reviewed_by='automatic:school-email',review_note=NULL " +
        "WHERE user_id=? AND submission_id=? AND status='pending' " +
        "AND EXISTS (SELECT 1 FROM student_email_challenge WHERE id=? AND user_id=? AND consume_token=?)",
      ).bind(
        row.email_hash,
        row.email_domain,
        row.email_masked,
        now,
        now,
        autoExpiry,
        user.userId,
        row.submission_id,
        id,
        user.userId,
        consumeToken,
      )
      : env.DB.prepare(
        "UPDATE student_status SET school_email=NULL,school_email_hash=?,school_email_domain=?," +
        "school_email_masked=?,school_email_verified_at=? WHERE user_id=? AND submission_id=? AND status='pending' " +
        "AND EXISTS (SELECT 1 FROM student_email_challenge WHERE id=? AND user_id=? AND consume_token=?)",
      ).bind(
        row.email_hash,
        row.email_domain,
        row.email_masked,
        now,
        user.userId,
        row.submission_id,
        id,
        user.userId,
        consumeToken,
      ),
  ];
  if (autoApprove) {
    statements.push(env.DB.prepare(
      "UPDATE student_evidence SET reviewed_at=?,delete_after=? " +
      "WHERE user_id=? AND submission_id=? AND deleted_at IS NULL",
    ).bind(now, addDaysIso(now, 7), user.userId, row.submission_id));
    statements.push(env.DB.prepare(
      "UPDATE student_verification_job SET status='complete',outcome_code='school-email-match'," +
      "lease_until=NULL,next_attempt_at=NULL,completed_at=?,updated_at=? WHERE submission_id=?",
    ).bind(now, now, row.submission_id));
    statements.push(studentVerificationNoticeStatement(env, {
      submissionId: row.submission_id,
      userId: user.userId,
      kind: "application_verified",
      now,
    }));
  }
  const results = await env.DB.batch(statements);
  if (results[0]?.meta && results[0].meta.changes !== 1) return { ok: false, error: "code-expired" };
  if (results[1]?.meta && results[1].meta.changes !== 1) {
    return { ok: false, error: "no-pending-application" };
  }
  await audit(env, user.userId, autoApprove ? "school-email-auto-approved" : "school-email-verified", user.userId, {
    domain: row.email_domain,
    expires_at: autoExpiry,
  });
  return { ok: true, student: await studentState(env, user.userId) };
}

async function readRequestBytes(request, limit) {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > limit) return { error: "too-big" };
  if (!request.body) return { error: "empty-file" };
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel();
        return { error: "too-big" };
      }
      chunks.push(value);
    }
  } catch {
    return { error: "bad-file" };
  }
  if (!total) return { error: "empty-file" };
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { bytes };
}

function validFileSignature(bytes, type) {
  const wanted = ACCEPTED_EVIDENCE.get(type)?.signature || [];
  return wanted.length && wanted.every((byte, index) => bytes[index] === byte);
}

export async function uploadStudentEvidence(env, user, request) {
  const application = await env.DB.prepare(
    "SELECT status,verification_step,submission_id FROM student_status WHERE user_id=?",
  ).bind(user.userId).first();
  if (!application || application.status !== "pending" || !application.submission_id) {
    return { ok: false, error: "no-pending-application" };
  }
  if (!env.STUDENT_EVIDENCE || typeof env.STUDENT_EVIDENCE.put !== "function") {
    return { ok: false, error: "evidence-upload-unavailable" };
  }
  const contentType = String(request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  const format = ACCEPTED_EVIDENCE.get(contentType);
  if (!format) return { ok: false, error: "bad-file-type" };
  const count = await env.DB.prepare(
    "SELECT COUNT(*) AS count FROM student_evidence " +
    "WHERE user_id=? AND submission_id=? AND kind='document' AND deleted_at IS NULL",
  ).bind(user.userId, application.submission_id).first();
  if (Number(count?.count) >= 3) return { ok: false, error: "too-many-files" };
  const read = await readRequestBytes(request, MAX_EVIDENCE_BYTES);
  if (read.error) return { ok: false, error: read.error };
  if (!validFileSignature(read.bytes, contentType)) return { ok: false, error: "bad-file-signature" };
  const digest = hex(await crypto.subtle.digest("SHA-256", read.bytes));
  /* 指纹保留为反复用凭据；即便旧申请的原文件已经按保留期删除，同一份材料也不能
     换一个账号再次提交。同一账号重新申请可以沿用自己的材料，但审核只读取当前
     submission，历史材料不会自动变成新的审核依据。数据库唯一索引继续处理并发写入。 */
  const reused = await env.DB.prepare(
    "SELECT user_id FROM student_evidence WHERE sha256=? AND user_id<>? LIMIT 1",
  ).bind(digest, user.userId).first();
  if (reused) return { ok: false, error: "evidence-already-used" };
  const id = `sev_${crypto.randomUUID().replaceAll("-", "")}`;
  const key = `student-evidence/v1/${user.userId}/${id}.${format.extension}`;
  const now = new Date().toISOString();
  try {
    await env.STUDENT_EVIDENCE.put(key, read.bytes, {
      httpMetadata: { contentType },
      customMetadata: { evidenceId: id, submissionId: application.submission_id, createdAt: now },
    });
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO student_evidence " +
        "(id,user_id,submission_id,kind,object_key,content_type,size_bytes,sha256,created_at,delete_after) " +
        "VALUES (?,?,?,?,?,?,?,?,?,?)",
      ).bind(
        id,
        user.userId,
        application.submission_id,
        "document",
        key,
        contentType,
        read.bytes.byteLength,
        digest,
        now,
        addDaysIso(now, 30),
      ),
      env.DB.prepare(
        "UPDATE student_status SET verification_step='manual-review',basis='document-review'," +
        "evidence_count=(SELECT COUNT(*) FROM student_evidence WHERE user_id=? AND submission_id=? " +
        "AND deleted_at IS NULL) WHERE user_id=? AND submission_id=? AND status='pending'",
      ).bind(
        user.userId,
        application.submission_id,
        user.userId,
        application.submission_id,
      ),
      env.DB.prepare(
        "UPDATE student_verification_job SET status='manual',outcome_code='document-review'," +
        "lease_until=NULL,next_attempt_at=NULL,updated_at=? WHERE submission_id=? " +
        "AND status NOT IN ('complete','canceled')",
      ).bind(now, application.submission_id),
      studentVerificationNoticeStatement(env, {
        submissionId: application.submission_id,
        userId: user.userId,
        kind: "application_submitted",
        now,
      }),
    ]);
  } catch (error) {
    try { await env.STUDENT_EVIDENCE.delete(key); } catch {}
    const message = String(error?.message || error);
    if (/student-evidence-limit/i.test(message)) return { ok: false, error: "too-many-files" };
    if (/unique|student_evidence\.sha256/i.test(message)) return { ok: false, error: "evidence-already-used" };
    if (/student-evidence-stale-submission/i.test(message)) {
      return { ok: false, error: "no-pending-application" };
    }
    return { ok: false, error: "evidence-upload-failed" };
  }
  await audit(env, user.userId, "evidence-uploaded", user.userId, {
    evidence_id: id,
    content_type: contentType,
    size: read.bytes.byteLength,
  });
  return { ok: true, evidence_id: id, student: await studentState(env, user.userId) };
}

