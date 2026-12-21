import { REFERRAL_REWARDS, SKU } from "./catalog.js";

const ENC = new TextEncoder();
const REF_CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

export function addDaysIso(value, days) {
  const date = new Date(value || Date.now());
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString();
}

export function addMonthsIso(value, months) {
  const date = new Date(value || Date.now());
  const wantedDay = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(wantedDay, last));
  return date.toISOString();
}

function hex(buffer) {
  return [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function constantTimeEqual(left, right) {
  const a = String(left || "");
  const b = String(right || "");
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function sign(env, value) {
  const secret = String(env.COMMERCE_SIGNING_SECRET || "");
  if (!secret) return "";
  const key = await crypto.subtle.importKey(
    "raw",
    ENC.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", key, ENC.encode(value)));
}

function base64UrlEncode(value) {
  const bytes = ENC.encode(value);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function base64UrlDecode(value) {
  const input = String(value || "");
  const padded = input.replaceAll("-", "+").replaceAll("_", "/")
    .padEnd(Math.ceil(input.length / 4) * 4, "=");
  const binary = atob(padded);
  return new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
}

/** A refill link is available only after the server observed a real shortfall. */
export async function createShortfallToken(env, { userId, action, need, balance }) {
  const normalizedNeed = Number(need) | 0;
  const normalizedBalance = Math.max(0, Number(balance) | 0);
  const shortfall = normalizedNeed - normalizedBalance;
  if (!userId || normalizedNeed <= 0 || shortfall <= 0) return null;
  const payload = {
    v: 1,
    userId,
    action: String(action || "unknown").slice(0, 40),
    need: normalizedNeed,
    balance: normalizedBalance,
    shortfall,
    exp: Date.now() + 30 * 60 * 1000,
    nonce: crypto.randomUUID(),
  };
  const encoded = base64UrlEncode(JSON.stringify(payload));
  const signature = await sign(env, `greenroom-shortfall-v1:${encoded}`);
  return signature ? `${encoded}.${signature}` : null;
}

export async function verifyShortfallToken(env, token, userId) {
  const [encoded, supplied, extra] = String(token || "").split(".");
  if (!encoded || !supplied || extra) return null;
  const wanted = await sign(env, `greenroom-shortfall-v1:${encoded}`);
  if (!wanted || !constantTimeEqual(wanted, supplied)) return null;
  try {
    const payload = JSON.parse(base64UrlDecode(encoded));
    if (payload.v !== 1 || payload.userId !== userId || !Number.isSafeInteger(payload.exp) || payload.exp < Date.now()) {
      return null;
    }
    if (!Number.isInteger(payload.need) || !Number.isInteger(payload.balance) ||
        !Number.isInteger(payload.shortfall) || payload.need <= 0 || payload.shortfall <= 0 ||
        payload.need - payload.balance !== payload.shortfall) return null;
    return payload;
  } catch (error) {
    return null;
  }
}

export async function expireCreditLots(env, userId, at = new Date().toISOString()) {
  if (!env.DB || !userId) return;
  await env.DB.prepare(
    "INSERT OR IGNORE INTO credit_expiry_sweep (request_id,user_id,at) " +
    "SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM credit_lot WHERE user_id=? AND remaining>0 " +
    "AND expires_at IS NOT NULL AND expires_at<=?)",
  ).bind(`sweep:${userId}:${crypto.randomUUID()}`, userId, at, userId, at).run();
}

export async function grantCreditLot(env, {
  userId,
  source,
  sourceRef,
  credits,
  ttlDays = 0,
  expiresAt = null,
  paymentChannel = null,
  paymentExtId = null,
  grantIndex = 0,
  at = new Date().toISOString(),
}) {
  if (!env.DB || !userId || !source || !sourceRef || !Number.isSafeInteger(credits) || credits <= 0) {
    throw new Error("invalid credit lot");
  }
  const expiry = expiresAt || (ttlDays > 0 ? addDaysIso(at, ttlDays) : null);
  const row = await env.DB.prepare(
    "INSERT OR IGNORE INTO credit_lot " +
    "(user_id,source,source_ref,payment_channel,payment_ext_id,grant_index,granted,remaining,expires_at,created_at) " +
    "VALUES (?,?,?,?,?,?,?,?,?,?) RETURNING id,remaining,expires_at",
  ).bind(
    userId,
    String(source).slice(0, 40),
    String(sourceRef).slice(0, 160),
    paymentChannel,
    paymentExtId,
    grantIndex | 0,
    credits,
    credits,
    expiry,
    at,
  ).first();
  if (row) return { granted: true, id: row.id, credits, expiresAt: row.expires_at };
  const existing = await env.DB.prepare(
    "SELECT id,granted,remaining,expires_at FROM credit_lot WHERE user_id=? AND source=? AND source_ref=?",
  ).bind(userId, String(source).slice(0, 40), String(sourceRef).slice(0, 160)).first();
  if (!existing || Number(existing.granted) !== credits) throw new Error("credit lot identity conflict");
  return { granted: false, id: existing.id, credits, expiresAt: existing.expires_at };
}

export async function scheduleAnnualCredits(env, payment, spec, at = new Date().toISOString()) {
  if (!spec.scheduleGrants) return;
  const statements = [];
  for (let index = 1; index <= spec.scheduleGrants; index += 1) {
    statements.push(env.DB.prepare(
      "INSERT OR IGNORE INTO credit_schedule " +
      "(user_id,payment_channel,payment_ext_id,grant_index,due_at,credits,ttl_days,status) " +
      "VALUES (?,?,?,?,?,?,?,'pending')",
    ).bind(
      payment.user_id,
      payment.channel,
      payment.ext_id,
      index,
      addMonthsIso(at, index),
      spec.grantCredits,
      spec.creditTtlDays,
    ));
  }
  if (statements.length) await env.DB.batch(statements);
}

export async function processDueCreditSchedules(env, now = new Date().toISOString(), limit = 50) {
  if (!env.DB) return { granted: 0, canceled: 0 };
  const due = await env.DB.prepare(
    "SELECT * FROM credit_schedule WHERE status IN ('pending','granting') AND due_at<=? ORDER BY due_at,id LIMIT ?",
  ).bind(now, limit).all();
  let granted = 0;
  let canceled = 0;
  for (const schedule of due.results || []) {
    if (schedule.status === "pending") {
      const won = await env.DB.prepare(
        "UPDATE credit_schedule SET status='granting' WHERE id=? AND status='pending' RETURNING id",
      ).bind(schedule.id).first();
      if (!won) continue;
    }
    const sourceRef = `${schedule.payment_channel}:${schedule.payment_ext_id}:month:${schedule.grant_index}`;
    const expiresAt = addDaysIso(now, Number(schedule.ttl_days));
    const results = await env.DB.batch([
      env.DB.prepare(
        "INSERT OR IGNORE INTO credit_lot " +
        "(user_id,source,source_ref,payment_channel,payment_ext_id,grant_index,granted,remaining,expires_at,created_at) " +
        "SELECT s.user_id,'annual',?,s.payment_channel,s.payment_ext_id,s.grant_index," +
        "s.credits,s.credits,?,? FROM credit_schedule s " +
        "JOIN payment p ON p.channel=s.payment_channel AND p.ext_id=s.payment_ext_id AND p.user_id=s.user_id " +
        "WHERE s.id=? AND s.status='granting' AND p.status='claimed' " +
        "AND NOT EXISTS (SELECT 1 FROM credit_lot_revoke r " +
        "WHERE r.payment_channel=s.payment_channel AND r.payment_ext_id=s.payment_ext_id)",
      ).bind(sourceRef, expiresAt, now, schedule.id),
      env.DB.prepare(
        "UPDATE credit_schedule SET status=CASE WHEN EXISTS (" +
        "SELECT 1 FROM credit_lot l JOIN payment p " +
        "ON p.channel=credit_schedule.payment_channel AND p.ext_id=credit_schedule.payment_ext_id " +
        "WHERE l.user_id=credit_schedule.user_id AND l.source='annual' AND l.source_ref=? " +
        "AND p.user_id=credit_schedule.user_id AND p.status='claimed' " +
        "AND NOT EXISTS (SELECT 1 FROM credit_lot_revoke r " +
        "WHERE r.payment_channel=credit_schedule.payment_channel " +
        "AND r.payment_ext_id=credit_schedule.payment_ext_id)) " +
        "THEN 'granted' ELSE 'canceled' END WHERE id=? AND status='granting'",
      ).bind(sourceRef, schedule.id),
      env.DB.prepare(
        "UPDATE credit_schedule SET granted_at=? WHERE id=? AND status='granted' AND granted_at IS NULL",
      ).bind(now, schedule.id),
    ]);
    if (results[1]?.meta && results[1].meta.changes !== 1) continue;
    const settled = await env.DB.prepare("SELECT status FROM credit_schedule WHERE id=?")
      .bind(schedule.id).first();
    if (settled?.status === "granted") granted += 1;
    else if (settled?.status === "canceled") canceled += 1;
  }
  return { granted, canceled };
}

export async function createCommerceIntent(env, { userId, sku, channel, context = null, limitKey = null }) {
  if (!SKU[sku] || !userId || !channel) throw new Error("invalid checkout intent");
  const id = `ci_${crypto.randomUUID().replaceAll("-", "")}`;
  const createdAt = new Date().toISOString();
  const expiresAt = addDaysIso(createdAt, 1);
  const message = `greenroom-commerce-v1:${JSON.stringify([id, userId, sku, channel, expiresAt])}`;
  const signature = await sign(env, message);
  if (!signature) throw new Error("commerce signing unavailable");
  await env.DB.prepare(
    "INSERT INTO commerce_intent (id,user_id,sku,channel,signature,context,limit_key,created_at,expires_at) " +
    "VALUES (?,?,?,?,?,?,?,?,?)",
  ).bind(
    id,
    userId,
    sku,
    channel,
    signature,
    context ? JSON.stringify(context) : null,
    limitKey || null,
    createdAt,
    expiresAt,
  ).run();
  return { id, userId, sku, channel, signature, expiresAt, context, limitKey };
}

export async function verifiedCommerceIntent(env, {
  id,
  signature,
  sku,
  channel,
  extId,
  allowConsumed = false,
}) {
  if (!id || !signature) return null;
  const row = await env.DB.prepare("SELECT * FROM commerce_intent WHERE id=?").bind(String(id)).first();
  if (!row || row.sku !== sku || row.channel !== channel) return null;
  const message = `greenroom-commerce-v1:${JSON.stringify([row.id, row.user_id, row.sku, row.channel, row.expires_at])}`;
  const wanted = await sign(env, message);
  if (!wanted || !constantTimeEqual(wanted, row.signature) || !constantTimeEqual(wanted, signature)) return null;
  if (row.consumed_at) {
    return allowConsumed && row.consumed_ext_id === extId ? row : null;
  }
  if (row.expires_at <= new Date().toISOString()) return null;
  const claimed = await env.DB.prepare(
    "UPDATE commerce_intent SET consumed_at=?,consumed_ext_id=? " +
    "WHERE id=? AND consumed_at IS NULL RETURNING *",
  ).bind(new Date().toISOString(), extId, row.id).first();
  return claimed || null;
}

function referralCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  return [...bytes].map((byte) => REF_CODE_ALPHABET[byte % REF_CODE_ALPHABET.length]).join("");
}

export async function ensureReferralCode(env, userId) {
  const found = await env.DB.prepare("SELECT code FROM referral_code WHERE user_id=? AND disabled_at IS NULL")
    .bind(userId).first();
  if (found) return found.code;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const code = referralCode();
    const inserted = await env.DB.prepare(
      "INSERT OR IGNORE INTO referral_code (code,user_id,created_at) VALUES (?,?,?) RETURNING code",
    ).bind(code, userId, new Date().toISOString()).first();
    if (inserted) return inserted.code;
  }
  throw new Error("could not allocate referral code");
}

export async function acceptReferral(env, inviteeUserId, code) {
  const owner = await env.DB.prepare(
    "SELECT user_id FROM referral_code WHERE code=? AND disabled_at IS NULL",
  ).bind(String(code || "").trim().toUpperCase()).first();
  if (!owner) return { ok: false, error: "bad-code" };
  if (owner.user_id === inviteeUserId) return { ok: false, error: "self-referral" };
  const prior = await env.DB.prepare(
    "SELECT 1 AS found FROM payment WHERE user_id=? UNION ALL " +
    "SELECT 1 AS found FROM credit_reservation WHERE user_id=? AND state='settled' LIMIT 1",
  ).bind(inviteeUserId, inviteeUserId).first();
  if (prior) return { ok: false, error: "too-late" };
  const inserted = await env.DB.prepare(
    "INSERT OR IGNORE INTO referral_attribution " +
    "(invitee_user_id,inviter_user_id,code,accepted_at) VALUES (?,?,?,?) RETURNING invitee_user_id",
  ).bind(inviteeUserId, owner.user_id, String(code).trim().toUpperCase(), new Date().toISOString()).first();
  if (!inserted) return { ok: false, error: "already-attributed" };
  return { ok: true };
}

export async function settleReferralExperience(env, userId, at = new Date().toISOString()) {
  const attribution = await env.DB.prepare(
    "SELECT * FROM referral_attribution WHERE invitee_user_id=? AND experienced_at IS NULL",
  ).bind(userId).first();
  if (!attribution) return false;
  const cap = Math.max(1, Number(REFERRAL_REWARDS.experience.inviterMonthlyCap) || 10);
  const month = String(at).slice(0, 7);
  let ownsSlot = await env.DB.prepare(
    "SELECT slot FROM referral_experience_slot WHERE invitee_user_id=?",
  ).bind(userId).first();
  for (let slot = 1; !ownsSlot && slot <= cap; slot += 1) {
    ownsSlot = await env.DB.prepare(
      "INSERT OR IGNORE INTO referral_experience_slot " +
      "(inviter_user_id,month,slot,invitee_user_id,created_at) VALUES (?,?,?,?,?) RETURNING slot",
    ).bind(attribution.inviter_user_id, month, slot, userId, at).first();
    if (!ownsSlot) {
      ownsSlot = await env.DB.prepare(
        "SELECT slot FROM referral_experience_slot WHERE invitee_user_id=?",
      ).bind(userId).first();
    }
  }
  if (!ownsSlot) {
    /* 超限任务仍记为已完成，避免每次请求重复争抢；只是不再产生可套利的额度。 */
    await env.DB.prepare(
      "UPDATE referral_attribution SET experienced_at=? WHERE invitee_user_id=? AND experienced_at IS NULL",
    ).bind(at, userId).run();
    return false;
  }
  await grantCreditLot(env, {
    userId,
    source: "referral",
    sourceRef: `referral:experience:invitee:${userId}`,
    credits: REFERRAL_REWARDS.experience.invitee,
    ttlDays: 180,
    at,
  });
  await grantCreditLot(env, {
    userId: attribution.inviter_user_id,
    source: "referral",
    sourceRef: `referral:experience:inviter:${userId}`,
    credits: REFERRAL_REWARDS.experience.inviter,
    ttlDays: 180,
    at,
  });
  await env.DB.prepare(
    "UPDATE referral_attribution SET experienced_at=? WHERE invitee_user_id=? AND experienced_at IS NULL",
  ).bind(at, userId).run();
  return true;
}

export async function queueReferralPurchaseReward(env, payment, spec, at = new Date().toISOString()) {
  const reward = REFERRAL_REWARDS[spec.family];
  if (!reward) return;
  const attribution = await env.DB.prepare(
    "SELECT inviter_user_id FROM referral_attribution WHERE invitee_user_id=?",
  ).bind(payment.user_id).first();
  if (!attribution) return;
  await env.DB.prepare(
    "INSERT OR IGNORE INTO referral_reward " +
    "(invitee_user_id,inviter_user_id,payment_channel,payment_ext_id,family,invitee_credits,inviter_credits,due_at,status) " +
    "VALUES (?,?,?,?,?,?,?,?,'pending')",
  ).bind(
    payment.user_id,
    attribution.inviter_user_id,
    payment.channel,
    payment.ext_id,
    spec.family,
    reward.invitee,
    reward.inviter,
    addDaysIso(at, 7),
  ).run();
}

export async function processReferralRewards(env, now = new Date().toISOString(), limit = 50) {
  const due = await env.DB.prepare(
    "SELECT * FROM referral_reward WHERE status IN ('pending','granting') AND due_at<=? ORDER BY due_at,id LIMIT ?",
  ).bind(now, limit).all();
  let granted = 0;
  let canceled = 0;
  let capped = 0;
  for (const reward of due.results || []) {
    if (reward.status === "pending") {
      const won = await env.DB.prepare(
        "UPDATE referral_reward SET status='granting' WHERE id=? AND status='pending' RETURNING id",
      ).bind(reward.id).first();
      if (!won) continue;
    }
    const eligible = await env.DB.prepare(
      "SELECT 1 AS found FROM referral_reward r JOIN payment p " +
      "ON p.channel=r.payment_channel AND p.ext_id=r.payment_ext_id AND p.user_id=r.invitee_user_id " +
      "WHERE r.id=? AND r.status='granting' AND p.status='claimed' " +
      "AND NOT EXISTS (SELECT 1 FROM credit_lot_revoke x " +
      "WHERE x.payment_channel=r.payment_channel AND x.payment_ext_id=r.payment_ext_id)",
    ).bind(reward.id).first();
    if (!eligible) {
      const results = await env.DB.batch([
        env.DB.prepare(
          "UPDATE referral_reward SET status='canceled',settled_at=? WHERE id=? AND status='granting'",
        ).bind(now, reward.id),
        env.DB.prepare("DELETE FROM referral_reward_slot WHERE reward_id=?").bind(reward.id),
      ]);
      if (!results[0]?.meta || results[0].meta.changes === 1) canceled += 1;
      continue;
    }

    const month = now.slice(0, 7);
    let slot = await env.DB.prepare("SELECT slot FROM referral_reward_slot WHERE reward_id=?")
      .bind(reward.id).first();
    for (let number = 1; !slot && number <= 5; number += 1) {
      slot = await env.DB.prepare(
        "INSERT OR IGNORE INTO referral_reward_slot " +
        "(inviter_user_id,month,slot,reward_id,created_at) " +
        "SELECT r.inviter_user_id,?,?,r.id,? FROM referral_reward r JOIN payment p " +
        "ON p.channel=r.payment_channel AND p.ext_id=r.payment_ext_id AND p.user_id=r.invitee_user_id " +
        "WHERE r.id=? AND r.status='granting' AND p.status='claimed' " +
        "AND NOT EXISTS (SELECT 1 FROM credit_lot_revoke x " +
        "WHERE x.payment_channel=r.payment_channel AND x.payment_ext_id=r.payment_ext_id) RETURNING slot",
      ).bind(month, number, now, reward.id).first();
      if (!slot) {
        slot = await env.DB.prepare("SELECT slot FROM referral_reward_slot WHERE reward_id=?")
          .bind(reward.id).first();
      }
    }
    if (!slot) {
      const results = await env.DB.batch([
        env.DB.prepare(
          "UPDATE referral_reward SET status=CASE WHEN EXISTS (" +
          "SELECT 1 FROM payment p WHERE p.channel=referral_reward.payment_channel " +
          "AND p.ext_id=referral_reward.payment_ext_id AND p.user_id=referral_reward.invitee_user_id " +
          "AND p.status='claimed' AND NOT EXISTS (SELECT 1 FROM credit_lot_revoke x " +
          "WHERE x.payment_channel=referral_reward.payment_channel " +
          "AND x.payment_ext_id=referral_reward.payment_ext_id)) " +
          "THEN 'capped' ELSE 'canceled' END,settled_at=? WHERE id=? AND status='granting'",
        ).bind(now, reward.id),
        env.DB.prepare("DELETE FROM referral_reward_slot WHERE reward_id=? AND EXISTS (" +
          "SELECT 1 FROM referral_reward WHERE id=? AND status='canceled')")
          .bind(reward.id, reward.id),
      ]);
      if (results[0]?.meta && results[0].meta.changes !== 1) continue;
      const settled = await env.DB.prepare("SELECT status FROM referral_reward WHERE id=?").bind(reward.id).first();
      if (settled?.status === "capped") capped += 1;
      else if (settled?.status === "canceled") canceled += 1;
      continue;
    }

    const inviteeRef = `referral:purchase:invitee:${reward.id}`;
    const inviterRef = `referral:purchase:inviter:${reward.id}`;
    const expiresAt = addDaysIso(now, 180);
    const guard =
      "FROM referral_reward r JOIN payment p ON p.channel=r.payment_channel AND p.ext_id=r.payment_ext_id " +
      "AND p.user_id=r.invitee_user_id JOIN referral_reward_slot s ON s.reward_id=r.id " +
      "WHERE r.id=? AND r.status='granting' AND p.status='claimed' " +
      "AND NOT EXISTS (SELECT 1 FROM credit_lot_revoke x " +
      "WHERE x.payment_channel=r.payment_channel AND x.payment_ext_id=r.payment_ext_id)";
    const results = await env.DB.batch([
      env.DB.prepare(
        "INSERT OR IGNORE INTO credit_lot " +
        "(user_id,source,source_ref,payment_channel,payment_ext_id,grant_index,granted,remaining,expires_at,created_at) " +
        `SELECT r.invitee_user_id,'referral',?,r.payment_channel,r.payment_ext_id,0,` +
        `r.invitee_credits,r.invitee_credits,?,? ${guard}`,
      ).bind(inviteeRef, expiresAt, now, reward.id),
      env.DB.prepare(
        "INSERT OR IGNORE INTO credit_lot " +
        "(user_id,source,source_ref,payment_channel,payment_ext_id,grant_index,granted,remaining,expires_at,created_at) " +
        `SELECT r.inviter_user_id,'referral',?,r.payment_channel,r.payment_ext_id,0,` +
        `r.inviter_credits,r.inviter_credits,?,? ${guard}`,
      ).bind(inviterRef, expiresAt, now, reward.id),
      env.DB.prepare(
        "UPDATE referral_reward SET status=CASE WHEN EXISTS (" +
        "SELECT 1 FROM payment p WHERE p.channel=referral_reward.payment_channel " +
        "AND p.ext_id=referral_reward.payment_ext_id AND p.user_id=referral_reward.invitee_user_id " +
        "AND p.status='claimed' AND NOT EXISTS (SELECT 1 FROM credit_lot_revoke x " +
        "WHERE x.payment_channel=referral_reward.payment_channel " +
        "AND x.payment_ext_id=referral_reward.payment_ext_id) " +
        "AND EXISTS (SELECT 1 FROM credit_lot l WHERE l.user_id=referral_reward.invitee_user_id " +
        "AND l.source='referral' AND l.source_ref=?) " +
        "AND EXISTS (SELECT 1 FROM credit_lot l WHERE l.user_id=referral_reward.inviter_user_id " +
        "AND l.source='referral' AND l.source_ref=?)) THEN 'granted' ELSE 'canceled' END," +
        "settled_at=? WHERE id=? AND status='granting'",
      ).bind(inviteeRef, inviterRef, now, reward.id),
      env.DB.prepare(
        "DELETE FROM referral_reward_slot WHERE reward_id=? AND EXISTS (" +
        "SELECT 1 FROM referral_reward WHERE id=? AND status='canceled')",
      ).bind(reward.id, reward.id),
    ]);
    if (results[2]?.meta && results[2].meta.changes !== 1) continue;
    const settled = await env.DB.prepare("SELECT status FROM referral_reward WHERE id=?").bind(reward.id).first();
    if (settled?.status === "granted") granted += 1;
    else if (settled?.status === "canceled") canceled += 1;
  }
  return { granted, canceled, capped };
}
