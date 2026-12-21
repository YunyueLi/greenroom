// Creem payment channel, webhook ingestion, entitlement/credit granting, refunds, and student renewal policy.
import { sameSecret, toHex as hex } from "../../../shared/runtime.js";
import { ENC, txt } from "../http.js";
import { dayKey, monthKey } from "../auth.js";
import { capabilityBlock, loadConfig } from "../config/load.js";
import { byokAccess, byokAvailable } from "../byok.js";
import { LEGACY_SKUS, PAID_SKUS, SKU, expectedPaymentMinor } from "../commercialization/catalog.js";
import {
  addDaysIso, addMonthsIso, createCommerceIntent, grantCreditLot,
  queueReferralPurchaseReward, scheduleAnnualCredits, verifyShortfallToken, verifiedCommerceIntent,
} from "../commercialization/operations.js";
import { processCommerceNotifications } from "../commercialization/commerce-notifications.js";
import { processStudentVerificationNotices, studentState } from "../commercialization/student-verification.js";
import { processStudentVerificationQueue } from "../commercialization/student-verification-automation.js";
import { creditState } from "../billing/credits.js";

// ---------------- 支付渠道 ----------------


/*
 * 这一档买到什么。credits 给多少、算不算通行证、管几天，只在这里定义一次。
 *
 * 标价不在这里——标价是文案，住在 app-v2 的 i18n 里。两处必须对得上，
 * scripts/check-pay.mjs 拿词条来比，对不上就构建失败。
 */
/* units 同时决定发放和退款，必须只有一个、无损的解释。曾经写入端不设上限、发放端
   静默截到 24、退款端又用原值，导致同一订单能“发 24 份、退 100 份”。这里拒绝
   浮点、字符串拼接和溢出整数；历史坏行也失败关闭，不能靠截断猜它原本的意思。 */
const MAX_PAYMENT_UNITS = 1;
function paymentUnits(value) {
  let n;
  if (value == null) n = 1;
  else if (typeof value === "number") n = value;
  else if (typeof value === "string" && /^[1-9]\d*$/.test(value.trim())) n = Number(value.trim());
  else return null;
  return Number.isSafeInteger(n) && n >= 1 && n <= MAX_PAYMENT_UNITS ? n : null;
}
function paymentMinor(value) {
  const n = typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value.trim()) : value;
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}
function normalizedEmail(value) {
  const s = String(value || "").trim().toLowerCase();
  return /^[^\s<>@]+@[^\s<>@.]+\.[^\s<>@]+$/.test(s) ? s : "";
}
const ACCOUNT_ID_RE = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
function isAccountId(value) {
  return ACCOUNT_ID_RE.test(String(value || ""));
}
/* 这些结果都表示“验签通过，但这次事件没有安全地落到账上”。支付渠道会重投 5xx，
   而 2xx 会永久确认；不相关事件和业务上明确跳过的事件不在这里。 */
function paymentHookNeedsRetry(out) {
  return !!(out && out.ok === false &&
    /^(unknown-(product|price)|no-order|no-tx|no-event-id|invalid-(units|amount|currency|quantity|account|refund-amount|tax-mode)|economic-mismatch)$/.test(String(out.error || "")));
}

function providerCatalog(env, channel) {
  const raw = channel === "creem" ? env.CREEM_CATALOG_JSON : "{}";
  let parsed = {};
  try {
    parsed = JSON.parse(String(raw || "{}"));
  } catch (e) {
    parsed = {};
  }
  const out = {};
  for (const sku of PAID_SKUS) {
    const value = parsed && parsed[sku];
    if (typeof value === "string" && value.trim()) out[sku] = value.trim();
  }
  return out;
}

function creemLegacyCatalog(env) {
  let parsed = {};
  try { parsed = JSON.parse(String(env.CREEM_LEGACY_CATALOG_JSON || "{}")); } catch (error) { parsed = {}; }
  parsed = {
    legacy_topup_v0: env.CREEM_PRODUCT_TOPUP || parsed.legacy_topup_v0 || "",
    legacy_pass_v0: env.CREEM_PRODUCT_PASS || parsed.legacy_pass_v0 || "",
    legacy_month_v0: env.CREEM_PRODUCT_MONTH || parsed.legacy_month_v0 || "",
  };
  return Object.fromEntries(LEGACY_SKUS.flatMap((sku) => {
    const value = parsed && parsed[sku];
    return typeof value === "string" && value.trim() ? [[sku, value.trim()]] : [];
  }));
}

function catalogComplete(catalog) {
  return PAID_SKUS.every((sku) => !!catalog[sku]);
}


function payChannels(env) {
  const cfg = loadConfig(env);
  const product = providerCatalog(env, "creem");
  const ready = ["payCreemCheckout", "payCreemWebhook", "payCreemPaymentMapping"]
    .every((name) => capabilityBlock(cfg, name) === null);
  return { creem: { live: ready && catalogComplete(product), currency: "USD", product } };
}

async function activePaidEntitlement(env, userId) {
  const today = dayKey();
  return await env.DB.prepare(
    "SELECT e.*,p.id AS payment_id,p.sku AS payment_sku,p.claimed_at AS payment_claimed_at " +
    "FROM entitlement e LEFT JOIN payment p ON p.id=(" +
      "SELECT p2.id FROM payment p2 WHERE p2.user_id=e.user_id AND p2.status='claimed' " +
      "AND p2.period_end IS NOT NULL AND substr(p2.period_end,1,10)>=? ORDER BY p2.period_end DESC,p2.id DESC LIMIT 1" +
    ") WHERE e.user_id=? AND p.id IS NOT NULL AND e.tier IN ('month','annual','pass') " +
    "AND (e.expires IS NULL OR e.expires>=?) LIMIT 1",
  ).bind(today, userId, today).first();
}

async function checkoutEligibility(env, user, sku, input = {}) {
  const spec = SKU[sku];
  if (!spec) return { ok: false, error: "bad-sku", status: 400 };
  const now = new Date().toISOString();
  if (spec.kind === "license") {
    if (!byokAvailable(env)) return { ok: false, error: "byok-unavailable", status: 503 };
    const current = await byokAccess(env, user.userId);
    if (current.source === "lifetime") return { ok: false, error: "byok-already-owned", status: 409 };
    await env.DB.prepare("DELETE FROM commerce_intent WHERE limit_key=? AND consumed_at IS NULL AND expires_at<=?")
      .bind(`byok-license:${user.userId}`, now).run();
    return { ok: true, context: null, limitKeys: [`byok-license:${user.userId}`] };
  }
  const active = await activePaidEntitlement(env, user.userId);
  const student = await studentState(env, user.userId);

  if (spec.studentOnly && !student.verified) {
    return { ok: false, error: "student-verification-required", status: 403, student };
  }

  if (spec.kind === "upgrade") {
    const parentSku = spec.upgradeFrom;
    const cutoff = addDaysIso(now, -spec.upgradeWindowDays);
    const parent = await env.DB.prepare(
      "SELECT * FROM payment WHERE user_id=? AND sku=? AND status='claimed' AND claimed_at>=? " +
      "AND parent_payment_id IS NULL ORDER BY claimed_at DESC,id DESC LIMIT 1",
    ).bind(user.userId, parentSku, cutoff).first();
    if (!parent) return { ok: false, error: "upgrade-window-closed", status: 409 };
    const limitKey = `pass-upgrade:${parent.id}`;
    const reserved = await env.DB.prepare(
      "SELECT id,expires_at,consumed_at FROM commerce_intent WHERE limit_key=? LIMIT 1",
    ).bind(limitKey).first();
    if (reserved && (!reserved.expires_at || reserved.expires_at > now || reserved.consumed_at)) {
      return { ok: false, error: "upgrade-already-started", status: 409 };
    }
    if (reserved && !reserved.consumed_at) {
      await env.DB.prepare("DELETE FROM commerce_intent WHERE id=? AND consumed_at IS NULL").bind(reserved.id).run();
    }
    return {
      ok: true,
      active,
      student,
      context: {
        parent_payment_id: parent.id,
        pass_end: addDaysIso(parent.claimed_at || parent.at || now, 90),
      },
      limitKeys: [limitKey],
    };
  }

  /* 月度用户购买年度方案不是第二份并行权益，而是一次明确的方案升级：年度方案
     仍按目录中的完整年度价格结算并完整发放，原月度订阅只在新订单确认后停止续费。
     这样两个支付渠道都能先展示确定金额，失败或放弃结算也不会误停原订阅。 */
  if (spec.family === "annual" && active && active.tier === "month") {
    const parent = await env.DB.prepare(
      "SELECT * FROM payment WHERE id=? AND user_id=? AND status='claimed' " +
      "AND sku IN ('month','month_student') AND subscription_id IS NOT NULL LIMIT 1",
    ).bind(active.payment_id, user.userId).first();
    if (!parent) return { ok: false, error: "upgrade-source-unavailable", status: 409 };
    const limitKey = `annual-upgrade:${parent.id}`;
    const reserved = await env.DB.prepare(
      "SELECT id,expires_at,consumed_at FROM commerce_intent WHERE limit_key=? LIMIT 1",
    ).bind(limitKey).first();
    if (reserved && (!reserved.expires_at || reserved.expires_at > now || reserved.consumed_at)) {
      return { ok: false, error: "upgrade-already-started", status: 409 };
    }
    if (reserved && !reserved.consumed_at) {
      await env.DB.prepare("DELETE FROM commerce_intent WHERE id=? AND consumed_at IS NULL").bind(reserved.id).run();
    }
    return {
      ok: true,
      active,
      student,
      context: {
        parent_payment_id: parent.id,
        transition: "month-to-annual",
      },
      limitKeys: [limitKey],
    };
  }

  if (spec.requiresEntitlement && !active) {
    const lifetime = byokAvailable(env) && (await byokAccess(env, user.userId)).source === "lifetime";
    if (!lifetime) return { ok: false, error: "active-membership-required", status: 403 };
  }

  if (spec.kind === "refill") {
    const shortfall = await verifyShortfallToken(env, input.shortfall_token, user.userId);
    if (!shortfall) return { ok: false, error: "shortfall-proof-required", status: 403 };
    const prefix = `refill:${user.userId}:${now.slice(0, 7)}:`;
    await env.DB.prepare(
      "DELETE FROM commerce_intent WHERE limit_key LIKE ? AND consumed_at IS NULL AND expires_at<=?",
    ).bind(`${prefix}%`, now).run();
    return {
      ok: true,
      active,
      student,
      context: { shortfall },
      limitKeys: [1, 2].map((slot) => `${prefix}${slot}`),
    };
  }

  if (sku === "pass_student") {
    const limitKey = `student-pass:${user.userId}`;
    const cutoff = addDaysIso(now, -365);
    await env.DB.prepare(
      "UPDATE commerce_intent SET limit_key=NULL WHERE limit_key=? AND consumed_at IS NOT NULL AND consumed_at<?",
    ).bind(limitKey, cutoff).run();
    await env.DB.prepare(
      "DELETE FROM commerce_intent WHERE limit_key=? AND consumed_at IS NULL AND expires_at<=?",
    ).bind(limitKey, now).run();
    const prior = await env.DB.prepare(
      "SELECT 1 AS found FROM payment WHERE user_id=? AND sku='pass_student' AND status='claimed' " +
      "AND claimed_at>=? LIMIT 1",
    ).bind(user.userId, cutoff).first();
    if (prior) return { ok: false, error: "student-pass-limit", status: 409 };
    return { ok: true, active, student, context: null, limitKeys: [limitKey] };
  }

  if (spec.visibility === "primary" || spec.visibility === "student") {
    if (active) {
      return {
        ok: false,
        error: "active-plan-exists",
        status: 409,
        entitlement: { tier: active.tier, plan: active.plan, expires: active.expires },
      };
    }
  }

  return { ok: true, active, student, context: null, limitKeys: [null] };
}

async function createEligibleCommerceIntent(env, user, sku, channel, input) {
  const eligibility = await checkoutEligibility(env, user, sku, input);
  if (!eligibility.ok) return eligibility;
  const returnPath = ["/app/settings/plan", "/app/settings/model"].includes(input.return_path)
    ? input.return_path : null;
  const intentContext = {
    ...(eligibility.context || {}),
    ...(returnPath ? { return_path: returnPath } : {}),
  };
  let conflict = null;
  for (const limitKey of eligibility.limitKeys || [null]) {
    try {
      const intent = await createCommerceIntent(env, {
        userId: user.userId,
        sku,
        channel,
        context: Object.keys(intentContext).length ? intentContext : null,
        limitKey,
      });
      return { ok: true, intent };
    } catch (error) {
      if (/unique|constraint/i.test(String(error && error.message))) {
        conflict = error;
        continue;
      }
      throw error;
    }
  }
  if (SKU[sku].kind === "license") {
    const existing = await env.DB.prepare(
      "SELECT id,signature,context,provider_ref FROM commerce_intent WHERE user_id=? AND sku=? AND channel=? " +
      "AND consumed_at IS NULL AND expires_at>? AND provider_ref IS NOT NULL LIMIT 1",
    ).bind(user.userId, sku, channel, new Date().toISOString()).first();
    if (existing && /^ch_[A-Za-z0-9]+$/.test(existing.provider_ref)) return {
      ok: true,
      intent: { id: existing.id, signature: existing.signature, providerRef: existing.provider_ref,
        context: existing.context ? JSON.parse(existing.context) : null },
    };
  }
  return {
    ok: false,
    error: SKU[sku].kind === "refill" ? "refill-monthly-limit" : "purchase-already-started",
    status: 409,
    detail: conflict ? "limit-reserved" : undefined,
  };
}

function entitlementTierForSpec(spec) {
  if (!spec) return "free";
  if (spec.family === "pass_upgrade" || spec.family === "legacy_pass") return "pass";
  if (spec.family === "legacy_month") return "month";
  return spec.family;
}

/**
 * 构造一笔认领的履约语句。
 *
 * 每条写入都由 payment.status 中本次请求独有的临时 token 保护。它们和「抢订单」及
 * 最终置 claimed 一起进入同一个 D1 batch；第一条没抢到时，后续语句全部是 no-op，
 * 任一语句失败时整批回滚。因此不会再出现订单已 claimed、额度或权益却没发完的状态。
 */
function grantPaymentStatements(env, row, userId, token, now, n) {
  const spec = SKU[row.sku];
  if (!spec) throw new Error("unknown payment sku: " + row.sku);
  if (paymentUnits(n) !== n) throw new Error("invalid payment units");
  const credits = spec.grantCredits;
  const ref = (row.channel + ":" + row.ext_id).slice(0, 80);
  const guard = "EXISTS (SELECT 1 FROM payment WHERE channel=? AND ext_id=? AND status=?)";
  const expiresAt = new Set(["pass", "upgrade"]).has(spec.kind) && row.period_end
    ? String(row.period_end)
    : spec.creditTtlDays > 0 ? addDaysIso(now, spec.creditTtlDays) : null;
  const stmts = credits > 0 ? [
    env.DB.prepare(
      `INSERT OR IGNORE INTO credit_lot ` +
      `(user_id,source,source_ref,payment_channel,payment_ext_id,grant_index,granted,remaining,expires_at,created_at) ` +
      `SELECT ?,?,?,?,?,0,?,?,?,? WHERE ${guard}`
    ).bind(
      userId,
      spec.family,
      `${ref}:grant:0`,
      row.channel,
      row.ext_id,
      credits,
      credits,
      expiresAt,
      now,
      row.channel,
      row.ext_id,
      token,
    ),
  ] : [];

  if (spec.kind === "license") {
    stmts.push(env.DB.prepare(
      "INSERT OR IGNORE INTO byok_license " +
      "(user_id,source_type,source_ref,granted_by,granted_at,payment_channel,payment_ext_id) " +
      `SELECT ?,'purchase',?,'payment',?,?,? WHERE ${guard}`,
    ).bind(userId, row.channel + ":" + row.ext_id, now, row.channel, row.ext_id, row.channel, row.ext_id, token));
  }

  if (spec.entitlementDays > 0) {
    const tier = entitlementTierForSpec(spec);
    const expires = String(row.period_end || addDaysIso(now, spec.entitlementDays)).slice(0, 10);
    stmts.push(
      env.DB.prepare(
        `UPDATE entitlement SET tier=CASE WHEN tier='unlimited' THEN tier ELSE ? END, ` +
        `expires=CASE WHEN tier='unlimited' THEN expires WHEN expires IS NULL OR expires<? THEN ? ELSE expires END, ` +
        `note=?,plan=?,provider=?,subscription_id=COALESCE(?,subscription_id),cancel_at_period_end=0,updated=? ` +
        `WHERE user_id=? AND ${guard}`
      ).bind(
        tier,
        expires,
        expires,
        ref,
        row.sku,
        row.channel,
        row.subscription_id || null,
        now,
        userId,
        row.channel,
        row.ext_id,
        token,
      ),
      env.DB.prepare(
        `INSERT OR IGNORE INTO entitlement ` +
        `(user_id,tier,expires,note,plan,provider,subscription_id,cancel_at_period_end,updated) ` +
        `SELECT ?,?,?,?,?,?,?,0,? WHERE ${guard}`
      ).bind(
        userId,
        tier,
        expires,
        ref,
        row.sku,
        row.channel,
        row.subscription_id || null,
        now,
        row.channel,
        row.ext_id,
        token,
      ),
    );
  }
  for (let index = 1; index <= spec.scheduleGrants; index += 1) {
    stmts.push(env.DB.prepare(
      `INSERT OR IGNORE INTO credit_schedule ` +
      `(user_id,payment_channel,payment_ext_id,grant_index,due_at,credits,ttl_days,status) ` +
      `SELECT ?,?,?,?,?,?,?,'pending' WHERE ${guard}`
    ).bind(
      userId,
      row.channel,
      row.ext_id,
      index,
      addMonthsIso(now, index),
      spec.grantCredits,
      spec.creditTtlDays,
      row.channel,
      row.ext_id,
      token,
    ));
  }
  return { stmts, credits, n };
}

/** 记一笔核验过的付款。返回这一行现在的样子。重复投递落不进去，也就不会重复开通。 */
async function recordPayment(env, p) {
  const units = paymentUnits(p.units);
  if (units == null) throw new Error("invalid payment units");
  const now = new Date().toISOString();
  const grossMinor = p.grossMinor == null
    ? Math.round(Number(p.amount || 0) * 100)
    : paymentMinor(p.grossMinor);
  if (!Number.isSafeInteger(grossMinor) || grossMinor < 0 || (p.channel !== "manual" && grossMinor === 0)) {
    throw new Error("invalid payment amount");
  }
  await env.DB.prepare(
    "INSERT OR IGNORE INTO payment " +
    "(channel,ext_id,sku,units,amount,currency,email,user_id,status,raw,at," +
    "customer_id,subscription_id,period_start,period_end,intent_id,parent_payment_id," +
    "gross_minor,tax_minor,fee_minor,fee_basis,country) " +
    "VALUES (?,?,?,?,?,?,?,NULL,'paid',?,?,?,?,?,?,?,?,?,?,?,?,?)"
  ).bind(
    p.channel, p.extId, p.sku, units,
    p.amount == null ? null : +p.amount, p.currency || null,
    (p.email || "").slice(0, 200) || null,
    JSON.stringify(p.raw || null).slice(0, 12000), now,
    p.customerId || null,
    p.subscriptionId || null,
    p.periodStart || null,
    p.periodEnd || null,
    p.intentId || null,
    p.parentPaymentId || null,
    grossMinor,
    p.taxMinor == null ? null : Math.max(0, Number(p.taxMinor) | 0),
    p.feeMinor == null ? null : Math.max(0, Number(p.feeMinor) | 0),
    p.feeBasis || (p.feeMinor == null ? "estimated" : "reported"),
    String(p.country || "").slice(0, 2).toUpperCase() || null,
  ).run();
  const row = await env.DB.prepare("SELECT * FROM payment WHERE channel=? AND ext_id=?").bind(p.channel, p.extId).first();
  if (!row || row.sku !== p.sku || paymentUnits(row.units) !== units ||
      String(row.currency || "") !== String(p.currency || "") ||
      Number(row.gross_minor || 0) !== grossMinor ||
      String(row.intent_id || "") !== String(p.intentId || "")) {
    throw new Error("payment identity conflict");
  }
  return row;
}

/**
 * 把一笔订单兑给一个账号。
 *
 * `WHERE status='paid' AND user_id IS NULL` 是那道锁：两个请求同时来，只有一个
 * 能把这一行从 paid 改成 claimed，另一个 changes=0，于是不会发第二份额度。
 */
function dispatchCommerceNotification(env, ctx, row, userId, now = new Date().toISOString()) {
  if (!ctx || typeof ctx.waitUntil !== "function" || !row?.id || !PAID_SKUS.includes(row.sku)) return;
  ctx.waitUntil(processCommerceNotifications(env, now, {
    limit: 1,
    userId,
    paymentId: Number(row.id),
  }).catch((error) => {
    /* 发信失败不回滚已经确认的付款与权益：outbox 仍保持 pending，定时任务只负责重试。
       这里主动吞掉发送异常，避免第三方邮件服务抖动把合法支付 webhook 变成 5xx。 */
    console.log(JSON.stringify({
      event: "commerce_notification_dispatch_error",
      paymentId: Number(row.id),
      userId,
      reason: String(error?.message || error).slice(0, 160),
    }));
  }));
}

function dispatchStudentVerificationWorkflow(env, ctx, userId, { runVerification = false } = {}) {
  if (!ctx || typeof ctx.waitUntil !== "function" || !userId) return;
  ctx.waitUntil((async () => {
    /* First send the accepted-submission message, then run automatic checks,
       and finally send any result created by that check. D1 and Resend keep
       every state transition idempotent if this task or Cron overlaps. */
    await processStudentVerificationNotices(env, new Date().toISOString(), { userId, limit: 5 });
    if (runVerification) {
      await processStudentVerificationQueue(env, { userId, limit: 1 });
      await processStudentVerificationNotices(env, new Date().toISOString(), { userId, limit: 5 });
    }
  })().catch((error) => {
    console.log(JSON.stringify({
      event: "student_verification_notification_dispatch_error",
      reason: String(error?.message || error).slice(0, 160),
    }));
  }));
}

async function claimPayment(env, channel, extId, userId, ctx = null) {
  const now = new Date().toISOString();
  const row = await env.DB.prepare("SELECT * FROM payment WHERE channel=? AND ext_id=?").bind(channel, extId).first();
  if (!row) return { ok: false, error: "no-order" };
  if (row.status === "refunded") return { ok: false, error: "refunded" };
  if (row.status === "partial_refund") return { ok: false, error: "partially-refunded" };
  if (row.status === "claimed") {
    if (row.user_id !== userId) return { ok: false, error: "taken" };
    dispatchCommerceNotification(env, ctx, row, userId, now);
    return { ok: true, already: true, sku: row.sku };
  }
  const units = paymentUnits(row.units);
  if (units == null) return { ok: false, error: "invalid-units" };
  const token = "claiming:" + crypto.randomUUID();
  const grant = grantPaymentStatements(env, row, userId, token, now, units);
  const notificationId = `cn_${crypto.randomUUID().replaceAll("-", "")}`;
  const notificationStatements = PAID_SKUS.includes(row.sku) ? [
    env.DB.prepare(
      "INSERT OR IGNORE INTO commerce_notification " +
      "(id,payment_id,user_id,kind,status,attempts,created_at,updated_at) " +
      "SELECT ?,id,user_id,'membership_activated','pending',0,?,? FROM payment " +
      "WHERE channel=? AND ext_id=? AND status='claimed' AND user_id=?",
    ).bind(notificationId, now, now, channel, extId, userId),
  ] : [];
  const finalizeIndex = 1 + grant.stmts.length;
  const results = await env.DB.batch([
    env.DB.prepare(
      "UPDATE payment SET user_id=?, status=? WHERE channel=? AND ext_id=? AND status='paid' AND user_id IS NULL"
    ).bind(userId, token, channel, extId),
    ...grant.stmts,
    env.DB.prepare(
      "UPDATE payment SET status='claimed', claimed_at=? WHERE channel=? AND ext_id=? AND status=? AND user_id=?"
    ).bind(now, channel, extId, token, userId),
    ...notificationStatements,
  ]);
  const won = !results[0].meta || results[0].meta.changes === 1;
  if (!won) {
    const fresh = await env.DB.prepare("SELECT user_id,status,sku FROM payment WHERE channel=? AND ext_id=?")
      .bind(channel, extId).first();
    if (fresh && fresh.status === "refunded") return { ok: false, error: "refunded" };
    if (fresh && fresh.status === "claimed" && fresh.user_id === userId) {
      return { ok: true, already: true, sku: fresh.sku };
    }
    return { ok: false, error: "taken" };
  }
  const finished = results[finalizeIndex];
  if (finished.meta && finished.meta.changes !== 1) throw new Error("payment claim did not finalize");
  const claimed = { ...row, user_id: userId, status: "claimed", claimed_at: now };
  await queueReferralPurchaseReward(env, claimed, SKU[row.sku], now);
  if (row.parent_payment_id && (SKU[row.sku].kind === "upgrade" || SKU[row.sku].family === "annual")) {
    const parent = await env.DB.prepare("SELECT channel,subscription_id FROM payment WHERE id=? AND user_id=?")
      .bind(row.parent_payment_id, userId).first();
    if (parent && parent.subscription_id) {
      await env.DB.prepare(
        "UPDATE provider_subscription SET status='cancel_pending',policy_cancel_reason='upgrade'," +
        "policy_cancel_requested_at=?,updated_at=? WHERE channel=? AND subscription_id=?",
      ).bind(now, now, parent.channel, parent.subscription_id).run();
      const canceled = await cancelProviderSubscription(env, parent.channel, parent.subscription_id);
      await env.DB.prepare(
        "UPDATE provider_subscription SET status=?,updated_at=? WHERE channel=? AND subscription_id=?",
      ).bind(canceled ? "scheduled_cancel" : "cancel_pending", new Date().toISOString(), parent.channel, parent.subscription_id).run();
      if (canceled) {
        await env.DB.prepare(
          "UPDATE entitlement SET cancel_at_period_end=1,updated=? WHERE user_id=? AND provider=? AND subscription_id=?",
        ).bind(new Date().toISOString(), userId, parent.channel, parent.subscription_id).run();
      }
    }
  }
  dispatchCommerceNotification(env, ctx, row, userId, now);
  return { ok: true, sku: row.sku, units: grant.n, credits: grant.credits };
}

/**
 * A month-to-pass or month-to-annual purchase schedules the old monthly
 * subscription to stop only after the replacement order is confirmed. If the
 * replacement is then refunded inside the refund window, the customer must not
 * silently lose the monthly renewal they returned to. Restore only a
 * Greenroom-managed upgrade cancellation; never override a customer/provider
 * cancellation. Student subscriptions are resumed only while the current
 * verification still covers the next renewal boundary.
 */
async function restoreParentSubscriptionAfterUpgradeRefund(env, child) {
  const spec = child && SKU[child.sku];
  if (!child?.user_id || !child.parent_payment_id || !spec ||
      !(spec.kind === "upgrade" || spec.family === "annual")) {
    return { applies: false };
  }
  const parent = await env.DB.prepare(
    "SELECT p.id,p.user_id,p.channel,p.subscription_id,p.sku,p.period_end," +
    "ps.status,ps.policy_cancel_reason FROM payment p JOIN provider_subscription ps " +
    "ON ps.channel=p.channel AND ps.subscription_id=p.subscription_id " +
    "WHERE p.id=? AND p.user_id=? AND p.status='claimed' AND p.subscription_id IS NOT NULL " +
    "AND p.period_end IS NOT NULL AND substr(p.period_end,1,10)>=? LIMIT 1",
  ).bind(child.parent_payment_id, child.user_id, dayKey()).first();
  if (!parent) return { applies: true, restored: false, reason: "parent-unavailable" };
  if (parent.status === "active" && !parent.policy_cancel_reason) {
    return { applies: true, restored: true, already: true };
  }
  if (parent.policy_cancel_reason !== "upgrade") {
    await env.DB.prepare(
      "UPDATE entitlement SET cancel_at_period_end=1,updated=? " +
      "WHERE user_id=? AND provider=? AND subscription_id=?",
    ).bind(new Date().toISOString(), parent.user_id, parent.channel, parent.subscription_id).run();
    return { applies: true, restored: false, reason: "externally-canceled" };
  }

  const policy = await studentSubscriptionPolicy(env, parent.user_id, parent.sku, parent.period_end);
  if (policy.applies && policy.mustCancel) {
    const now = new Date().toISOString();
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE provider_subscription SET policy_cancel_reason='student_eligibility'," +
        "policy_cancel_requested_at=COALESCE(policy_cancel_requested_at,?),updated_at=? " +
        "WHERE channel=? AND subscription_id=? AND user_id=? " +
        "AND policy_cancel_reason='upgrade'",
      ).bind(now, now, parent.channel, parent.subscription_id, parent.user_id),
      env.DB.prepare(
        "UPDATE entitlement SET cancel_at_period_end=1,updated=? " +
        "WHERE user_id=? AND provider=? AND subscription_id=?",
      ).bind(now, parent.user_id, parent.channel, parent.subscription_id),
    ]);
    return { applies: true, restored: false, reason: "student-reverification-required" };
  }

  const now = new Date().toISOString();
  if (parent.status === "cancel_pending") {
    const completed = await env.DB.batch([
      env.DB.prepare(
        "UPDATE provider_subscription SET status='active',policy_cancel_reason=NULL," +
        "policy_cancel_requested_at=NULL,policy_resume_requested_at=NULL,updated_at=? " +
        "WHERE channel=? AND subscription_id=? AND user_id=? AND status='cancel_pending' " +
        "AND policy_cancel_reason='upgrade'",
      ).bind(now, parent.channel, parent.subscription_id, parent.user_id),
      env.DB.prepare(
        "UPDATE entitlement SET cancel_at_period_end=0,updated=? " +
        "WHERE user_id=? AND provider=? AND subscription_id=?",
      ).bind(now, parent.user_id, parent.channel, parent.subscription_id),
    ]);
    return { applies: true, restored: !completed[0]?.meta || completed[0].meta.changes === 1 };
  }
  if (!new Set(["scheduled_cancel", "resume_pending"]).has(parent.status)) {
    await env.DB.prepare(
      "UPDATE entitlement SET cancel_at_period_end=1,updated=? " +
      "WHERE user_id=? AND provider=? AND subscription_id=?",
    ).bind(now, parent.user_id, parent.channel, parent.subscription_id).run();
    return { applies: true, restored: false, reason: "subscription-ended" };
  }
  if (parent.status === "scheduled_cancel") {
    const claimed = await env.DB.prepare(
      "UPDATE provider_subscription SET status='resume_pending'," +
      "policy_resume_requested_at=?,updated_at=? WHERE channel=? AND subscription_id=? AND user_id=? " +
      "AND status='scheduled_cancel' AND policy_cancel_reason='upgrade' RETURNING subscription_id",
    ).bind(now, now, parent.channel, parent.subscription_id, parent.user_id).first();
    if (!claimed) return { applies: true, restored: false, pending: true };
  } else {
    await env.DB.prepare(
      "UPDATE provider_subscription SET policy_resume_requested_at=COALESCE(policy_resume_requested_at,?),updated_at=? " +
      "WHERE channel=? AND subscription_id=? AND user_id=? AND status='resume_pending'",
    ).bind(now, now, parent.channel, parent.subscription_id, parent.user_id).run();
  }

  const resumed = await resumeProviderSubscription(env, parent.channel, parent.subscription_id);
  if (!resumed) {
    await env.DB.prepare(
      "UPDATE entitlement SET cancel_at_period_end=1,updated=? " +
      "WHERE user_id=? AND provider=? AND subscription_id=?",
    ).bind(new Date().toISOString(), parent.user_id, parent.channel, parent.subscription_id).run();
    return { applies: true, restored: false, pending: true };
  }
  const finished = new Date().toISOString();
  const completed = await env.DB.batch([
    env.DB.prepare(
      "UPDATE provider_subscription SET status='active',policy_cancel_reason=NULL," +
      "policy_cancel_requested_at=NULL,policy_resume_requested_at=NULL,updated_at=? " +
      "WHERE channel=? AND subscription_id=? AND user_id=? AND status='resume_pending' " +
      "AND policy_cancel_reason='upgrade'",
    ).bind(finished, parent.channel, parent.subscription_id, parent.user_id),
    env.DB.prepare(
      "UPDATE entitlement SET cancel_at_period_end=0,updated=? " +
      "WHERE user_id=? AND provider=? AND subscription_id=? " +
      "AND EXISTS (SELECT 1 FROM provider_subscription WHERE channel=? AND subscription_id=? " +
      "AND user_id=? AND status='active' AND policy_cancel_reason IS NULL)",
    ).bind(
      finished,
      parent.user_id,
      parent.channel,
      parent.subscription_id,
      parent.channel,
      parent.subscription_id,
      parent.user_id,
    ),
  ]);
  return { applies: true, restored: !completed[0]?.meta || completed[0].meta.changes === 1 };
}

/** Revoke only the unused lots issued by this order, then derive entitlement from
 * the user's remaining paid orders. The lock, lot revocation, schedule/reward
 * cancellation, entitlement recomputation and final status all share one D1
 * batch, so a failed statement cannot leave a half-refunded order. */
async function revokePayment(env, channel, extIds, why) {
  const candidates = (Array.isArray(extIds) ? extIds : [extIds]).filter(Boolean);
  let row = null;
  for (const candidate of candidates) {
    row = await env.DB.prepare("SELECT * FROM payment WHERE channel=? AND ext_id=?")
      .bind(channel, candidate).first();
    if (row) break;
  }
  if (!row) return { ok: false, error: "no-order", tried: candidates };
  if (row.status === "refunded") return { ok: true, already: true };
  if (!new Set(["paid", "claimed", "partial_refund"]).has(row.status)) {
    throw new Error("payment is not refundable: " + row.status);
  }
  if (paymentUnits(row.units) == null) return { ok: false, error: "invalid-units" };
  const token = "refunding:" + crypto.randomUUID();
  const now = new Date().toISOString();
  const reason = String(why || "provider-refund").slice(0, 80);
  const refundNote = String(why || "provider-refund").slice(0, 160);
  const guard = "EXISTS (SELECT 1 FROM payment WHERE id=? AND status=?)";
  const revokePrefix = `revoke:${channel}:${row.ext_id}:`;
  const entitlementSkus = Object.entries(SKU)
    .filter(([, spec]) => spec.entitlementDays > 0)
    .map(([sku, spec]) => [sku, entitlementTierForSpec(spec)]);
  const entitlementCase = entitlementSkus.map(() => "WHEN ? THEN ?").join(" ");
  const entitlementIds = entitlementSkus.map(([sku]) => sku);
  const entitlementBinds = entitlementSkus.flatMap(([sku, tier]) => [sku, tier]);
  const statements = [
    env.DB.prepare("UPDATE payment SET status=? WHERE id=? AND status=?")
      .bind(token, row.id, row.status),
  ];
  if (SKU[row.sku]?.kind === "license") {
    statements.push(env.DB.prepare(
      `UPDATE commerce_intent SET limit_key=NULL WHERE id=? AND ${guard}`,
    ).bind(row.intent_id, row.id, token));
  }
  if (row.user_id) {
    statements.push(
      env.DB.prepare(
        "INSERT OR IGNORE INTO credit_lot_revoke " +
        "(request_id,user_id,payment_channel,payment_ext_id,at,reason) " +
        `SELECT ?,?,?,?,?,? WHERE ${guard}`,
      ).bind(revokePrefix + row.user_id, row.user_id, channel, row.ext_id, now, reason, row.id, token),
      env.DB.prepare(
        "INSERT OR IGNORE INTO credit_lot_revoke " +
        "(request_id,user_id,payment_channel,payment_ext_id,at,reason) " +
        `SELECT ? || inviter_user_id,inviter_user_id,?,?,?,? FROM referral_reward ` +
        `WHERE payment_channel=? AND payment_ext_id=? AND ${guard}`,
      ).bind(revokePrefix, channel, row.ext_id, now, reason, channel, row.ext_id, row.id, token),
      env.DB.prepare(
        "INSERT OR IGNORE INTO credit_lot_revoke " +
        "(request_id,user_id,payment_channel,payment_ext_id,at,reason) " +
        `SELECT ? || invitee_user_id,invitee_user_id,?,?,?,? FROM referral_reward ` +
        `WHERE payment_channel=? AND payment_ext_id=? AND ${guard}`,
      ).bind(revokePrefix, channel, row.ext_id, now, reason, channel, row.ext_id, row.id, token),
      env.DB.prepare(
        "UPDATE referral_reward SET status='canceled',settled_at=? " +
        `WHERE payment_channel=? AND payment_ext_id=? AND status<>'canceled' AND ${guard}`,
      ).bind(now, channel, row.ext_id, row.id, token),
      env.DB.prepare(
        "DELETE FROM referral_reward_slot WHERE reward_id IN (" +
        "SELECT id FROM referral_reward WHERE payment_channel=? AND payment_ext_id=? AND status='canceled'" +
        `) AND ${guard}`,
      ).bind(channel, row.ext_id, row.id, token),
      env.DB.prepare(
        "UPDATE credit_schedule SET status='canceled' WHERE payment_channel=? AND payment_ext_id=? " +
        `AND status IN ('pending','granting') AND ${guard}`,
      ).bind(channel, row.ext_id, row.id, token),
      ...(SKU[row.sku]?.kind === "license" ? [] : [
      env.DB.prepare(
        "INSERT INTO entitlement " +
        "(user_id,tier,expires,note,plan,provider,subscription_id,cancel_at_period_end,updated) " +
        `SELECT ?,'free',NULL,'no-active-purchase',NULL,NULL,NULL,0,? WHERE ${guard} ` +
        "ON CONFLICT(user_id) DO UPDATE SET tier=excluded.tier,expires=excluded.expires," +
        "note=excluded.note,plan=excluded.plan,provider=excluded.provider," +
        "subscription_id=excluded.subscription_id,cancel_at_period_end=0,updated=excluded.updated " +
        "WHERE entitlement.tier<>'unlimited'",
      ).bind(row.user_id, now, row.id, token),
      env.DB.prepare(
        "INSERT INTO entitlement " +
        "(user_id,tier,expires,note,plan,provider,subscription_id,cancel_at_period_end,updated) " +
        `SELECT p.user_id,CASE p.sku ${entitlementCase} ELSE 'free' END,` +
        "substr(p.period_end,1,10),'recomputed-after-adjustment',p.sku,p.channel,p.subscription_id,0,? " +
        "FROM payment p WHERE p.user_id=? AND p.status='claimed' AND p.period_end IS NOT NULL " +
        `AND substr(p.period_end,1,10)>=? AND p.sku IN (${entitlementIds.map(() => "?").join(",")}) ` +
        `AND ${guard} ORDER BY p.period_end DESC,p.id DESC LIMIT 1 ` +
        "ON CONFLICT(user_id) DO UPDATE SET tier=excluded.tier,expires=excluded.expires," +
        "note=excluded.note,plan=excluded.plan,provider=excluded.provider," +
        "subscription_id=excluded.subscription_id,cancel_at_period_end=0,updated=excluded.updated " +
        "WHERE entitlement.tier<>'unlimited'",
      ).bind(
        ...entitlementBinds,
        now,
        row.user_id,
        dayKey(),
        ...entitlementIds,
        row.id,
        token,
      ),
      ]),
    );
  }
  statements.push(
    env.DB.prepare(
      "UPDATE refund_request SET status='approved',resolved_at=?,resolution_note=? " +
      `WHERE payment_id=? AND status IN ('needs_review','submitting','submitted') AND ${guard}`,
    ).bind(now, refundNote, row.id, row.id, token),
    env.DB.prepare("UPDATE payment SET status='refunded' WHERE id=? AND status=?")
      .bind(row.id, token),
  );
  const results = await env.DB.batch(statements);
  const lockResult = results[0];
  if (!lockResult || !lockResult.meta || lockResult.meta.changes !== 1) {
    const fresh = await env.DB.prepare("SELECT status FROM payment WHERE id=?").bind(row.id).first();
    return fresh && fresh.status === "refunded"
      ? { ok: true, already: true }
      : { ok: false, error: "refund-race" };
  }
  const revoked = await env.DB.prepare(
    "SELECT COALESCE(SUM(taken),0) AS taken FROM credit_lot_revoke " +
    "WHERE payment_channel=? AND payment_ext_id=?",
  ).bind(channel, row.ext_id).first();
  const took = Number(revoked && revoked.taken) || 0;
  if (row.subscription_id && SKU[row.sku] && SKU[row.sku].recurring) {
    const canceled = await cancelProviderSubscription(env, row.channel, row.subscription_id, true);
    const canceledAt = new Date().toISOString();
    await env.DB.prepare(
      "UPDATE provider_subscription SET status=?,policy_cancel_reason='refund'," +
      "policy_cancel_requested_at=COALESCE(policy_cancel_requested_at,?),updated_at=? " +
      "WHERE channel=? AND subscription_id=?",
    ).bind(
      canceled ? "canceled" : "cancel_immediate_pending",
      canceledAt,
      canceledAt,
      row.channel,
      row.subscription_id,
    ).run();
  }
  const parentRestore = await restoreParentSubscriptionAfterUpgradeRefund(env, row);
  return { ok: true, took, parentRestore };
}

async function refundEligibility(env, userId, paymentId) {
  const row = await env.DB.prepare(
    "SELECT * FROM payment WHERE id=? AND user_id=?",
  ).bind(paymentId, userId).first();
  if (!row) return { ok: false, error: "no-order", status: 404 };
  if (row.status === "refunded") return { ok: false, error: "already-refunded", status: 409, payment: row };
  if (row.status !== "claimed") return { ok: false, error: "order-not-refundable", status: 409, payment: row };
  const claimedAt = Date.parse(row.claimed_at || row.at || "");
  if (!Number.isFinite(claimedAt) || claimedAt + 7 * 86400000 < Date.now()) {
    return { ok: false, error: "refund-window-closed", status: 409, payment: row };
  }
  const usage = await env.DB.prepare(
    "SELECT COALESCE(SUM(granted),0) AS issued,COALESCE(SUM(remaining),0) AS remaining " +
    "FROM credit_lot WHERE payment_channel=? AND payment_ext_id=? AND source<>'referral'",
  ).bind(row.channel, row.ext_id).first();
  const issued = Number(usage && usage.issued) || 0;
  const remaining = Number(usage && usage.remaining) || 0;
  const consumed = Math.max(0, issued - remaining);
  const licensePurchase = SKU[row.sku]?.kind === "license";
  if (issued <= 0 && !licensePurchase) return { ok: false, error: "refund-usage-unavailable", status: 503, payment: row };
  if (consumed / issued > 0.2) {
    return {
      ok: false,
      error: "refund-usage-exceeded",
      status: 409,
      payment: row,
      issued,
      consumed,
      maxConsumed: Math.floor(issued * 0.2),
    };
  }
  const existing = await env.DB.prepare("SELECT * FROM refund_request WHERE payment_id=?")
    .bind(row.id).first();
  return { ok: true, payment: row, issued, consumed, existing: existing || null };
}

/** Creem's checkout payment row is keyed by the order, while its refund API
 * requires the underlying transaction id. Recover that id only from the signed
 * webhook payload stored with the payment; never accept one from the client. */
function creemRefundTransactionId(row) {
  const extId = String(row && row.ext_id || "");
  if (extId.startsWith("tx:") && extId.length > 3) return extId.slice(3);
  let event = {};
  try { event = JSON.parse(String(row && row.raw || "{}")) || {}; } catch (error) { event = {}; }
  const obj = event.object || (event.data && (event.data.object || event.data)) || event;
  let candidate = creemPick(
    obj,
    "transaction.id",
    "last_transaction.id",
    "last_transaction_id",
    "order.transaction.id",
    "order.transaction",
    "checkout.order.transaction.id",
    "checkout.order.transaction",
  );
  if (candidate && typeof candidate === "object") {
    candidate = creemPick(candidate, "id", "transaction_id");
  }
  if (typeof candidate !== "string" && typeof candidate !== "number") return "";
  const id = String(candidate).trim();
  return id.startsWith("tx:") ? id.slice(3) : id;
}

async function submitRefundRequest(env, userId, paymentId, reason) {
  const eligibility = await refundEligibility(env, userId, paymentId);
  if (!eligibility.ok) return eligibility;
  if (eligibility.existing) {
    return { ok: true, already: true, refund: eligibility.existing };
  }
  const row = eligibility.payment;
  const now = new Date().toISOString();
  const id = `rr_${crypto.randomUUID().replaceAll("-", "")}`;
  const creemTransactionId = row.channel === "creem" ? creemRefundTransactionId(row) : "";
  const automatic = Boolean(
    (row.channel === "creem" && env.CREEM_API_KEY && creemTransactionId),
  );
  const initialStatus = automatic ? "submitting" : "needs_review";
  const won = await env.DB.prepare(
    "WITH usage AS (" +
      "SELECT COALESCE(SUM(granted),0) AS issued,COALESCE(SUM(remaining),0) AS remaining " +
      "FROM credit_lot WHERE payment_channel=? AND payment_ext_id=? AND source<>'referral'" +
    ") INSERT OR IGNORE INTO refund_request " +
    "(id,payment_id,user_id,requested_at,reason,issued_credits,consumed_credits,status,provider_ref) " +
    "SELECT ?,?,?,?,?,issued,issued-remaining,?,NULL FROM usage " +
    "WHERE (?=1 OR (issued>0 AND (issued-remaining)*5<=issued)) RETURNING id",
  ).bind(
    row.channel,
    row.ext_id,
    id,
    row.id,
    userId,
    now,
    String(reason || "").trim().slice(0, 500) || null,
    initialStatus,
    SKU[row.sku]?.kind === "license" ? 1 : 0,
  ).first();
  if (!won) {
    const existing = await env.DB.prepare("SELECT * FROM refund_request WHERE payment_id=?").bind(row.id).first();
    if (existing) return { ok: true, already: true, refund: existing };
    const fresh = await refundEligibility(env, userId, paymentId);
    return fresh.ok ? { ok: false, error: "refund-state-changed", status: 409 } : fresh;
  }
  if (automatic) {
    try {
      const response = await fetch(`${creemBase(env)}/refunds`, {
          method: "POST",
          headers: { "x-api-key": env.CREEM_API_KEY, "Content-Type": "application/json" },
          body: JSON.stringify({ transaction_id: creemTransactionId }),
        });
      const payload = await response.json().catch(() => ({}));
      const creemStatus = String(creemPick(payload, "status", "refund.status") || "")
        .replace(/[^a-z]/gi, "")
        .toLowerCase();
      const providerAccepted = new Set(["succeeded", "pending", "requiresaction"]).has(creemStatus);
      if (response.ok && providerAccepted) {
        const providerRef = String(creemPick(payload, "data.id", "refund.id", "id") || "") ||
          (row.channel === "creem" ? `creem:${creemTransactionId}` : null);
        await env.DB.prepare(
          "UPDATE refund_request SET status='submitted',provider_ref=COALESCE(?,provider_ref) " +
          "WHERE id=? AND status='submitting'",
        ).bind(providerRef, id).run();
      } else if (!response.ok || new Set(["failed", "canceled"]).has(creemStatus)) {
        await env.DB.prepare(
          "UPDATE refund_request SET status='needs_review',resolution_note=? " +
          "WHERE id=? AND status='submitting'",
        ).bind(
          response.ok ? `creem-${creemStatus || "failed"}` : `${row.channel}-http-${response.status}`,
          id,
        ).run();
      } else {
        /* A successful but unrecognized Creem response is still ambiguous. The
           provider may already have created the refund, so keep Credits frozen
           until an operator or the signed refund.created webhook resolves it. */
        await env.DB.prepare(
          "UPDATE refund_request SET resolution_note=? WHERE id=? AND status='submitting'",
        ).bind("creem-response-unknown", id).run();
      }
    } catch (error) {
      /* Neither provider offers a safe client-generated idempotency key for this
         create-refund call. A network error may happen after the provider has
         accepted it, so keep submitting and freeze Credits instead of retrying. */
      await env.DB.prepare(
        "UPDATE refund_request SET resolution_note=? WHERE id=? AND status='submitting'",
      ).bind(`${row.channel}-response-unknown`, id).run();
    }
  }
  const refund = await env.DB.prepare("SELECT * FROM refund_request WHERE id=?").bind(id).first();
  return {
    ok: true,
    refund: refund || { id, payment_id: row.id, status: initialStatus, requested_at: now, provider_ref: null },
  };
}

/** Record each signed provider adjustment once. Partial refunds are visible but
 * do not revoke the whole entitlement; only cumulative full refund triggers the
 * existing atomic revoke path. */
async function adjustPayment(env, channel, extIds, eventId, amountMinor, why) {
  const ids = (Array.isArray(extIds) ? extIds : [extIds]).filter(Boolean);
  if (!eventId) return { ok: false, error: "no-event-id" };
  if (paymentMinor(amountMinor) == null) return { ok: false, error: "invalid-refund-amount" };
  let row = null;
  for (const id of ids) {
    row = await env.DB.prepare("SELECT * FROM payment WHERE channel=? AND ext_id=?").bind(channel, id).first();
    if (row) break;
  }
  if (!row) return { ok: false, error: "no-order", tried: ids };
  const paidMinor = Math.round(Number(row.amount || 0) * 100);
  if (!Number.isSafeInteger(paidMinor) || paidMinor <= 0) return { ok: false, error: "invalid-amount" };
  const now = new Date().toISOString();
  const inserted = await env.DB.prepare(
    "INSERT INTO payment_adjustment (channel,event_id,payment_ext_id,amount_minor,kind,at) " +
    "SELECT ?,?,?,?,?,? WHERE NOT EXISTS " +
    "(SELECT 1 FROM payment_adjustment WHERE channel=? AND event_id=?) " +
    "AND COALESCE((SELECT SUM(amount_minor) FROM payment_adjustment WHERE channel=? AND payment_ext_id=?),0)+?<=? " +
    "RETURNING event_id"
  ).bind(
    channel, String(eventId).slice(0, 160), row.ext_id, amountMinor, String(why || "refund").slice(0, 80), now,
    channel, String(eventId).slice(0, 160), channel, row.ext_id, amountMinor, paidMinor
  ).first();
  if (!inserted) {
    const prior = await env.DB.prepare(
      "SELECT payment_ext_id FROM payment_adjustment WHERE channel=? AND event_id=?"
    ).bind(channel, String(eventId).slice(0, 160)).first();
    if (!prior || prior.payment_ext_id !== row.ext_id) return { ok: false, error: "invalid-refund-amount" };
  }
  const totalRow = await env.DB.prepare(
    "SELECT COALESCE(SUM(amount_minor),0) AS n FROM payment_adjustment WHERE channel=? AND payment_ext_id=?"
  ).bind(channel, row.ext_id).first();
  const total = (totalRow && totalRow.n) | 0;
  if (total < paidMinor) {
    await env.DB.prepare(
      "UPDATE payment SET status='partial_refund' WHERE channel=? AND ext_id=? AND status IN ('paid','claimed','partial_refund')"
    ).bind(channel, row.ext_id).run();
    return { ok: true, partial: true, refundedMinor: total, paidMinor };
  }
  return await revokePayment(env, channel, [row.ext_id], why);
}


/* ---- Creem（海外：卡 / PayPal，Merchant of Record） ---- */
function creemBase(env) {
  return /^(1|true|yes|on)$/i.test(String(env.CREEM_TEST || ""))
    ? "https://test-api.creem.io/v1"
    : "https://api.creem.io/v1";
}
async function creemVerify(env, raw, sig) {
  const secret = env.CREEM_WEBHOOK_SECRET;
  if (!secret || !sig) return false;
  const key = await crypto.subtle.importKey("raw", ENC.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, ENC.encode(raw));
  return sameSecret(hex(mac), String(sig).trim().toLowerCase());
}
function creemHostedCheckoutUrl(env, productId, checkoutId) {
  if (!/^ch_[A-Za-z0-9]+$/.test(checkoutId) || !/^prod_[A-Za-z0-9_]+$/.test(productId)) return null;
  const testPrefix = creemBase(env).startsWith("https://test-api.") ? "/test" : "";
  const url = new URL(`https://www.creem.io${testPrefix}/checkout/${productId}/${checkoutId}`);
  url.searchParams.set("theme", "dark");
  return url.toString();
}
/** 开一次结算会话。account 跟着 metadata 走，所以回调回来不必猜是谁付的。 */
async function creemCheckout(env, sku, user, intent) {
  const ch = payChannels(env).creem;
  const pid = ch.product[sku];
  if (!ch.live || !pid) return null;
  if (intent.providerRef) return creemHostedCheckoutUrl(env, pid, intent.providerRef);
  try {
    const returnPath = ["/app/settings/plan", "/app/settings/model"].includes(intent?.context?.return_path)
      ? intent.context.return_path : "/activate";
    const successUrl = new URL("/activate", env.SITE_ORIGIN || "https://greenroom.ungetsu.net");
    successUrl.searchParams.set("paid", "1");
    successUrl.searchParams.set("intent", intent.id);
    if (returnPath !== "/activate") successUrl.searchParams.set("next", returnPath);
    const resp = await fetch(creemBase(env) + "/checkouts", {
      method: "POST",
      headers: { "x-api-key": env.CREEM_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        product_id: pid,
        request_id: intent.id,
        units: 1,
        success_url: successUrl.toString(),
        customer: user.email ? { email: user.email } : undefined,
        metadata: {
          intent_id: intent.id,
          claim_sig: intent.signature,
          user_id: user.userId,
          sku,
          email: user.email || "",
        },
      }),
    });
    const j = await resp.json();
    const checkoutId = String((j && j.id) || "");
    const responseProductId = String((j && j.product_id) || "");
    if (
      !resp.ok ||
      !/^ch_[A-Za-z0-9]+$/.test(checkoutId) ||
      !/^prod_[A-Za-z0-9_]+$/.test(pid) ||
      (responseProductId && responseProductId !== pid)
    ) return null;

    /* Creem's checkout_url host is not a stable contract: the documented
       checkout.creem.io host is NXDOMAIN, while its live renderer uses this
       product-scoped www.creem.io route. Bind the route to our configured
       product id and Creem's provider-issued session id instead of trusting a
       mutable upstream redirect or requiring optional response fields. */
    const checkoutUrl = creemHostedCheckoutUrl(env, pid, checkoutId);
    if (SKU[sku].kind === "license") await env.DB.prepare(
      "UPDATE commerce_intent SET provider_ref=? WHERE id=? AND user_id=? AND consumed_at IS NULL",
    ).bind(checkoutId, intent.id, user.userId).run();
    return checkoutUrl;
  } catch (e) { return null; }
}

/**
 * 客户门户链接（退订、看订单、换卡都在这里）。
 *
 * 为什么必须有这一条：订阅能买就必须能退，而 Creem 的门户没有公开登录页——链接得
 * 商家拿 API 生成，一次一个人。所以退订入口只能由我们这边开出来。这也是 Creem 审核
 * 清单上的一项：订阅要么能在产品内取消，要么能在客户门户取消。
 *
 * customerId 来自那笔订单的回调原文，不是客户端传进来的——否则任何登录用户都能
 * 拿别人的 customer id 换一个能改他订阅的链接。
 */
async function creemPortal(env, customerId) {
  /* 只问门户自己那项能力，不看新销售是否开着。停售、产品 id 缺失、webhook 密钥
     异常都不该拦住老用户进来退订——那是最不该拦的一类人。 */
  if (capabilityBlock(loadConfig(env), "payCreemPortal") || !customerId) return null;
  try {
    const resp = await fetch(creemBase(env) + "/customers/billing", {
      method: "POST",
      headers: { "x-api-key": env.CREEM_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ customer_id: customerId }),
    });
    const j = await resp.json();
    return (j && (j.customer_portal_link || j.url)) || null;
  } catch (e) { return null; }
}
/*
 * 一笔付款一个幂等键，订阅每一期都要各自算一次。
 *
 * 字段名两套写法都收：这份回调的形状只有等真单子进来才能确认，而写死一套名字
 * 猜错的代价是钱到了却不开通。宁可多认几个名字。
 */
function creemPick(obj, ...names) {
  for (const n of names) {
    const v = n.split(".").reduce((o, k) => (o == null ? o : o[k]), obj);
    if (v != null && v !== "") return v;
  }
  return null;
}
function creemExtId(evt, o) {
  if (evt === "checkout.completed") {
    return "ord:" + (creemPick(o, "order.id", "order.transaction", "id") || "?");
  }
  const tx = creemPick(o, "last_transaction.id", "last_transaction_id", "transaction.id", "order.id");
  if (tx) return "tx:" + tx;
  /* 期次认不出来就退回按月：一个月订阅一个月发一次，这样最坏情况也只是发得准，
     绝不会同一期发两次。 */
  return "sub:" + (creemPick(o, "subscription.id", "id") || "?") + ":" + monthKey();
}
function creemSku(env, o) {
  const ch = payChannels(env).creem;
  const products = { ...creemLegacyCatalog(env), ...ch.product };
  const pid = String(creemPick(o, "product.id", "order.product_id", "product_id", "subscription.product.id") || "");
  for (const sku of Object.keys(SKU)) if (pid && products[sku] === pid) return sku;
  return null;
}

function subscriptionDay(value) {
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(String(value || ""));
  return match ? match[1] : null;
}

/**
 * Student pricing is valid only while the underlying verification is current.
 * A paid period is always honoured; when eligibility cannot cover the next
 * renewal boundary, the provider subscription is scheduled to end at that
 * boundary instead of silently renewing at the discounted price forever.
 */
async function studentSubscriptionPolicy(env, userId, sku, periodEnd) {
  const spec = SKU[sku];
  if (!spec || !spec.recurring || !spec.studentOnly) {
    return { applies: false, eligibilityExpiresAt: null, mustCancel: false };
  }
  const student = await studentState(env, userId);
  const today = dayKey();
  const eligibilityExpiresAt = subscriptionDay(student.expires_at);
  const renewalBoundary = subscriptionDay(periodEnd);
  const mustCancel = !student.verified || !eligibilityExpiresAt || eligibilityExpiresAt < today ||
    !!(renewalBoundary && eligibilityExpiresAt <= renewalBoundary);
  return { applies: true, eligibilityExpiresAt, mustCancel, renewalBoundary };
}

async function upsertProviderSubscription(env, input) {
  const current = await env.DB.prepare(
    "SELECT user_id,sku FROM provider_subscription WHERE channel=? AND subscription_id=?",
  ).bind(input.channel, input.subscriptionId).first();
  if (current && (current.user_id !== input.userId || current.sku !== input.sku)) {
    throw new Error("subscription identity conflict");
  }
  const policy = await studentSubscriptionPolicy(env, input.userId, input.sku, input.periodEnd);
  const initialStatus = policy.mustCancel ? "cancel_pending" : "active";
  const now = new Date().toISOString();
  await env.DB.prepare(
    "INSERT INTO provider_subscription " +
    "(channel,subscription_id,user_id,sku,customer_id,status,period_end,eligibility_expires_at," +
    "policy_cancel_reason,policy_cancel_requested_at,updated_at) " +
    "VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(channel,subscription_id) DO UPDATE SET " +
    "customer_id=COALESCE(provider_subscription.customer_id,excluded.customer_id)," +
    "status=CASE WHEN provider_subscription.status IN " +
      "('cancel_pending','cancel_immediate_pending','scheduled_cancel','resume_pending','canceled','expired') " +
      "THEN provider_subscription.status ELSE excluded.status END," +
    "period_end=excluded.period_end,eligibility_expires_at=excluded.eligibility_expires_at," +
    "policy_cancel_reason=COALESCE(provider_subscription.policy_cancel_reason,excluded.policy_cancel_reason)," +
    "policy_cancel_requested_at=COALESCE(provider_subscription.policy_cancel_requested_at,excluded.policy_cancel_requested_at)," +
    "updated_at=excluded.updated_at",
  ).bind(
    input.channel,
    input.subscriptionId,
    input.userId,
    input.sku,
    input.customerId || null,
    initialStatus,
    input.periodEnd || null,
    policy.eligibilityExpiresAt,
    policy.mustCancel ? "student_eligibility" : null,
    policy.mustCancel ? now : null,
    now,
  ).run();
  const mapped = await env.DB.prepare(
    "SELECT user_id,sku FROM provider_subscription WHERE channel=? AND subscription_id=?",
  ).bind(input.channel, input.subscriptionId).first();
  if (!mapped || mapped.user_id !== input.userId || mapped.sku !== input.sku) {
    throw new Error("subscription identity conflict");
  }
  return policy;
}

async function enforceStudentSubscriptionPolicy(env, input, options = {}) {
  const policy = options.policy || await studentSubscriptionPolicy(
    env,
    input.userId,
    input.sku,
    input.periodEnd,
  );
  if (!policy.applies) return policy;
  const now = new Date().toISOString();
  if (!policy.mustCancel) {
    await env.DB.prepare(
      "UPDATE provider_subscription SET eligibility_expires_at=?,updated_at=? " +
      "WHERE channel=? AND subscription_id=? AND user_id=? AND sku=?",
    ).bind(
      policy.eligibilityExpiresAt,
      now,
      input.channel,
      input.subscriptionId,
      input.userId,
      input.sku,
    ).run();
    return policy;
  }

  await env.DB.batch([
    env.DB.prepare(
      "UPDATE provider_subscription SET eligibility_expires_at=?," +
      "policy_cancel_reason=CASE WHEN status IN " +
      "('cancel_immediate_pending','scheduled_cancel','resume_pending','canceled','expired') " +
      "THEN policy_cancel_reason ELSE 'student_eligibility' END," +
      "policy_cancel_requested_at=CASE WHEN status IN " +
      "('cancel_immediate_pending','scheduled_cancel','resume_pending','canceled','expired') " +
      "THEN policy_cancel_requested_at ELSE COALESCE(policy_cancel_requested_at,?) END," +
      "status=CASE WHEN status IN " +
      "('cancel_immediate_pending','scheduled_cancel','resume_pending','canceled','expired') " +
      "THEN status ELSE 'cancel_pending' END,updated_at=? " +
      "WHERE channel=? AND subscription_id=? AND user_id=? AND sku=?",
    ).bind(
      policy.eligibilityExpiresAt,
      now,
      now,
      input.channel,
      input.subscriptionId,
      input.userId,
      input.sku,
    ),
    env.DB.prepare(
      "UPDATE entitlement SET cancel_at_period_end=1,updated=? " +
      "WHERE user_id=? AND provider=? AND subscription_id=?",
    ).bind(now, input.userId, input.channel, input.subscriptionId),
  ]);
  if (options.attemptCancel === false) return { ...policy, pending: true };

  const row = await env.DB.prepare(
    "SELECT status FROM provider_subscription WHERE channel=? AND subscription_id=?",
  ).bind(input.channel, input.subscriptionId).first();
  if (!row || row.status !== "cancel_pending") {
    return { ...policy, scheduled: !!row && row.status === "scheduled_cancel" };
  }
  const canceled = await cancelProviderSubscription(env, input.channel, input.subscriptionId);
  if (!canceled) return { ...policy, pending: true };
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE provider_subscription SET status='scheduled_cancel'," +
      "policy_cancel_reason=COALESCE(policy_cancel_reason,'student_eligibility')," +
      "policy_cancel_requested_at=COALESCE(policy_cancel_requested_at,?),updated_at=? " +
      "WHERE channel=? AND subscription_id=? AND status='cancel_pending'",
    ).bind(new Date().toISOString(), new Date().toISOString(), input.channel, input.subscriptionId),
    env.DB.prepare(
      "UPDATE entitlement SET cancel_at_period_end=1,updated=? " +
      "WHERE user_id=? AND provider=? AND subscription_id=?",
    ).bind(new Date().toISOString(), input.userId, input.channel, input.subscriptionId),
  ]);
  return { ...policy, scheduled: true };
}

function studentRenewalPublic(row, policy) {
  if (!row) return null;
  const cancelAtPeriodEnd = new Set([
    "cancel_pending",
    "scheduled_cancel",
    "resume_pending",
    "canceled",
    "expired",
  ]).has(row.status);
  const policyManaged = row.policy_cancel_reason === "student_eligibility";
  const paidPeriodOpen = !row.period_end || subscriptionDay(row.period_end) >= dayKey();
  const resumableStatus = new Set(["cancel_pending", "scheduled_cancel", "resume_pending"]).has(row.status);
  const canResume = !!(
    policyManaged &&
    paidPeriodOpen &&
    resumableStatus &&
    policy &&
    !policy.mustCancel
  );
  let action = "none";
  if (new Set(["canceled", "expired"]).has(row.status) || (!paidPeriodOpen && cancelAtPeriodEnd)) {
    action = "resubscribe";
  } else if (canResume) {
    action = row.status === "resume_pending" ? "restoring" : "resume";
  } else if (policyManaged && cancelAtPeriodEnd) {
    action = "reverify";
  } else if (cancelAtPeriodEnd) {
    action = "resubscribe";
  } else if (policy?.mustCancel) {
    action = "reverify";
  }
  return {
    channel: row.channel,
    sku: row.sku,
    status: row.status,
    period_end: row.period_end || null,
    eligibility_expires_at: row.eligibility_expires_at || null,
    cancel_at_period_end: cancelAtPeriodEnd,
    cancel_source: policyManaged ? "student_eligibility" : cancelAtPeriodEnd ? "customer_or_provider" : null,
    can_resume: canResume,
    action,
  };
}

async function studentAccountState(env, userId) {
  const student = await studentState(env, userId);
  const row = await env.DB.prepare(
    "SELECT channel,subscription_id,sku,status,period_end,eligibility_expires_at," +
    "policy_cancel_reason,policy_cancel_requested_at,policy_resume_requested_at " +
    "FROM provider_subscription WHERE user_id=? AND sku IN ('month_student','annual_student') " +
    "ORDER BY CASE WHEN status IN ('active','past_due','paused','cancel_pending','scheduled_cancel','resume_pending') " +
    "THEN 0 ELSE 1 END,updated_at DESC LIMIT 1",
  ).bind(userId).first();
  if (!row) return { ...student, renewal: null };
  const policy = await studentSubscriptionPolicy(env, userId, row.sku, row.period_end);
  return { ...student, renewal: studentRenewalPublic(row, policy) };
}

async function resumeStudentSubscription(env, userId) {
  const row = await env.DB.prepare(
    "SELECT * FROM provider_subscription WHERE user_id=? " +
    "AND sku IN ('month_student','annual_student') " +
    "AND policy_cancel_reason='student_eligibility' " +
    "AND status IN ('cancel_pending','scheduled_cancel','resume_pending') " +
    "ORDER BY updated_at DESC LIMIT 1",
  ).bind(userId).first();
  if (!row) return { ok: false, error: "student-renewal-not-resumable", status: 409 };
  if (row.period_end && subscriptionDay(row.period_end) < dayKey()) {
    return { ok: false, error: "student-renewal-ended", status: 409 };
  }
  const policy = await studentSubscriptionPolicy(env, userId, row.sku, row.period_end);
  if (policy.mustCancel) {
    return {
      ok: false,
      error: "student-reverification-required",
      status: 409,
      student: await studentAccountState(env, userId),
    };
  }
  const now = new Date().toISOString();
  if (row.status === "cancel_pending") {
    const updated = await env.DB.batch([
      env.DB.prepare(
        "UPDATE provider_subscription SET status='active',eligibility_expires_at=?," +
        "policy_cancel_reason=NULL,policy_cancel_requested_at=NULL,policy_resume_requested_at=?,updated_at=? " +
        "WHERE channel=? AND subscription_id=? AND user_id=? " +
        "AND status='cancel_pending' AND policy_cancel_reason='student_eligibility'",
      ).bind(policy.eligibilityExpiresAt, now, now, row.channel, row.subscription_id, userId),
      env.DB.prepare(
        "UPDATE entitlement SET cancel_at_period_end=0,updated=? " +
        "WHERE user_id=? AND provider=? AND subscription_id=? " +
        "AND EXISTS (SELECT 1 FROM provider_subscription " +
        "WHERE channel=? AND subscription_id=? AND user_id=? " +
        "AND status='active' AND policy_cancel_reason IS NULL)",
      ).bind(
        now,
        userId,
        row.channel,
        row.subscription_id,
        row.channel,
        row.subscription_id,
        userId,
      ),
    ]);
    if (updated[0]?.meta && updated[0].meta.changes !== 1) {
      return { ok: false, error: "student-renewal-state-changed", status: 409 };
    }
    return { ok: true, student: await studentAccountState(env, userId) };
  }
  let claimed = null;
  if (row.status === "resume_pending") {
    /* A Worker can stop after the provider accepts resume but before D1 is
       finalized. A recent request remains pending; a stale one is claimed by
       exactly one retry and replays the provider's idempotent resume action. */
    const staleBefore = new Date(Date.now() - 2 * 60_000).toISOString();
    claimed = await env.DB.prepare(
      "UPDATE provider_subscription SET policy_resume_requested_at=?,updated_at=? " +
      "WHERE channel=? AND subscription_id=? AND user_id=? " +
      "AND status='resume_pending' AND policy_cancel_reason='student_eligibility' " +
      "AND datetime(updated_at)<=datetime(?) RETURNING subscription_id",
    ).bind(now, now, row.channel, row.subscription_id, userId, staleBefore).first();
    if (!claimed) {
      return { ok: true, pending: true, student: await studentAccountState(env, userId) };
    }
  } else {
    claimed = await env.DB.prepare(
      "UPDATE provider_subscription SET status='resume_pending',policy_resume_requested_at=?,updated_at=? " +
      "WHERE channel=? AND subscription_id=? AND user_id=? " +
      "AND status='scheduled_cancel' AND policy_cancel_reason='student_eligibility' RETURNING subscription_id",
    ).bind(now, now, row.channel, row.subscription_id, userId).first();
  }
  if (!claimed) return { ok: false, error: "student-renewal-state-changed", status: 409 };
  const resumed = await resumeProviderSubscription(env, row.channel, row.subscription_id);
  if (!resumed) {
    await env.DB.prepare(
      "UPDATE provider_subscription SET status='scheduled_cancel',updated_at=? " +
      "WHERE channel=? AND subscription_id=? AND user_id=? AND status='resume_pending'",
    ).bind(new Date().toISOString(), row.channel, row.subscription_id, userId).run();
    return { ok: false, error: "student-renewal-provider-unavailable", status: 503 };
  }
  const finished = new Date().toISOString();
  const completed = await env.DB.batch([
    env.DB.prepare(
      "UPDATE provider_subscription SET status='active',eligibility_expires_at=?," +
      "policy_cancel_reason=NULL,policy_cancel_requested_at=NULL,policy_resume_requested_at=NULL,updated_at=? " +
      "WHERE channel=? AND subscription_id=? AND user_id=? AND status='resume_pending'",
    ).bind(policy.eligibilityExpiresAt, finished, row.channel, row.subscription_id, userId),
    env.DB.prepare(
      "UPDATE entitlement SET cancel_at_period_end=0,updated=? " +
      "WHERE user_id=? AND provider=? AND subscription_id=? " +
      "AND EXISTS (SELECT 1 FROM provider_subscription " +
      "WHERE channel=? AND subscription_id=? AND user_id=? " +
      "AND status='active' AND policy_cancel_reason IS NULL)",
    ).bind(
      finished,
      userId,
      row.channel,
      row.subscription_id,
      row.channel,
      row.subscription_id,
      userId,
    ),
  ]);
  if (completed[0]?.meta && completed[0].meta.changes !== 1) {
    const fresh = await env.DB.prepare(
      "SELECT status,policy_cancel_reason FROM provider_subscription " +
      "WHERE channel=? AND subscription_id=? AND user_id=?",
    ).bind(row.channel, row.subscription_id, userId).first();
    if (!fresh || fresh.status !== "active" || fresh.policy_cancel_reason) {
      return { ok: true, pending: true, student: await studentAccountState(env, userId) };
    }
    await env.DB.prepare(
      "UPDATE entitlement SET cancel_at_period_end=0,updated=? " +
      "WHERE user_id=? AND provider=? AND subscription_id=?",
    ).bind(finished, userId, row.channel, row.subscription_id).run();
  }
  return { ok: true, student: await studentAccountState(env, userId) };
}

/**
 * 一次结算会话或者一期订阅收款落地。
 *
 * 一次性的两档（加油包、通行证）认 checkout.completed，订阅那一档认
 * subscription.paid / subscription.active。两组事件管的档位不重叠，所以首期
 * 不会因为两条回调都到而发两份。
 */
async function creemIngest(env, evt, o, raw, ctx = null) {
  const sku = creemSku(env, o);
  if (!sku) return { ok: false, error: "unknown-product" };
  const wantSub = SKU[sku].recurring;
  const isSubEvt = evt === "subscription.paid";
  if (wantSub !== isSubEvt) return { ok: false, error: "skip" };
  /* V1 目录价格是买家看到并支付的含税总额。exclusive 会让买家实际支付额高于
     目录值，也会使含税退款金额大于原 payment 金额，破坏经济校验与撤销对账。
     旧商品保持兼容；新商品只要渠道明确回传了 tax_mode，就必须是 inclusive。 */
  const taxMode = String(creemPick(o, "product.tax_mode", "order.product.tax_mode", "subscription.product.tax_mode") || "").toLowerCase();
  if (SKU[sku].visibility !== "legacy" && taxMode && taxMode !== "inclusive") {
    return { ok: false, error: "invalid-tax-mode" };
  }
  const quantity = paymentUnits(creemPick(o, "order.units", "order.quantity", "units", "quantity") ?? 1);
  if (quantity !== 1) return { ok: false, error: "invalid-quantity" };
  const currency = String(creemPick(o, "order.currency", "currency") || "").toUpperCase();
  if (currency !== "USD") return { ok: false, error: "invalid-currency" };
  const minor = paymentMinor(creemPick(o, "order.amount", "amount", "product.price"));
  if (minor !== expectedPaymentMinor(sku, currency, 1)) return { ok: false, error: "economic-mismatch" };
  const status = String(creemPick(o, "order.status", "status") || "").toLowerCase();
  if (status && !/^(paid|completed|active)$/.test(status)) return { ok: false, error: "unpaid" };
  const extId = creemExtId(evt, o);
  if (!extId || extId.endsWith(":?")) return { ok: false, error: "no-tx" };
  const subscriptionId = String(creemPick(o, "subscription.id", "subscription", "id") || "");
  const customerId = String(creemPick(o, "customer.id", "customer") || "");
  const intentId = String(creemPick(o, "metadata.intent_id", "metadata.intentId", "request_id") || "");
  const claimSig = String(creemPick(o, "metadata.claim_sig", "metadata.claimSig") || "");
  let intent = null;
  let userId = "";
  if (wantSub && subscriptionId) {
    const mapped = await env.DB.prepare(
      "SELECT user_id,sku FROM provider_subscription WHERE channel='creem' AND subscription_id=?",
    ).bind(subscriptionId).first();
    if (mapped && mapped.sku === sku) userId = mapped.user_id;
  }
  if (!userId && intentId && claimSig) {
    intent = await verifiedCommerceIntent(env, {
      id: intentId,
      signature: claimSig,
      sku,
      channel: "creem",
      extId,
      allowConsumed: true,
    });
    if (intent) userId = intent.user_id;
  }
  let context = {};
  try { context = intent && intent.context ? JSON.parse(intent.context) : {}; } catch (e) { context = {}; }
  const periodStart = String(creemPick(o, "current_period_start_date", "period_start") || "") || null;
  let periodEnd = String(creemPick(o, "current_period_end_date", "period_end") || "") || null;
  if (!periodEnd && SKU[sku].entitlementDays > 0) {
    periodEnd = context.pass_end || addDaysIso(new Date().toISOString(), SKU[sku].entitlementDays);
  }
  const email = normalizedEmail(creemPick(o, "customer.email", "metadata.email", "order.customer.email"));
  const row = await recordPayment(env, {
    channel: "creem", extId, sku, units: 1,
    amount: minor / 100,
    currency,
    email,
    raw,
    customerId: customerId || null,
    subscriptionId: wantSub ? subscriptionId || null : null,
    periodStart,
    periodEnd,
    intentId: intentId || null,
    parentPaymentId: context.parent_payment_id || null,
    grossMinor: minor,
    taxMinor: paymentMinor(creemPick(o, "order.tax_amount", "tax_amount")) || 0,
    feeMinor: null,
    feeBasis: "estimated",
    country: creemPick(o, "customer.country", "order.tax_country") || "",
  });
  if (userId && wantSub && subscriptionId) {
    await upsertProviderSubscription(env, {
      channel: "creem", subscriptionId, userId, sku, customerId, periodEnd,
    });
  }
  let claim = null;
  if (userId && row && row.status === "paid") {
    claim = await claimPayment(env, "creem", extId, userId, ctx);
  }
  if (userId && wantSub && subscriptionId) {
    await enforceStudentSubscriptionPolicy(env, {
      channel: "creem", subscriptionId, userId, sku, periodEnd,
    });
  }
  if (claim) return { ok: true, ...claim };
  return { ok: true, pending: true, sku, extId };
}

async function cancelProviderSubscription(env, channel, subscriptionId, immediately = false) {
  if (!subscriptionId) return false;
  try {
    if (channel === "creem") {
      const response = await fetch(
        `${creemBase(env)}/subscriptions/${encodeURIComponent(subscriptionId)}/cancel`,
        {
          method: "POST",
          headers: { "x-api-key": env.CREEM_API_KEY },
          signal: AbortSignal.timeout(8_000),
        },
      );
      return response.ok;
    }
  } catch (e) {}
  return false;
}


async function resumeProviderSubscription(env, channel, subscriptionId) {
  if (!subscriptionId) return false;
  try {
    if (channel === "creem") {
      const response = await fetch(
        `${creemBase(env)}/subscriptions/${encodeURIComponent(subscriptionId)}/resume`,
        {
          method: "POST",
          headers: { "x-api-key": env.CREEM_API_KEY },
          signal: AbortSignal.timeout(8_000),
        },
      );
      return response.ok;
    }
  } catch (e) {}
  return false;
}

async function syncProviderSubscription(env, channel, kind, object) {
  const subscriptionId = String(creemPick(object, "subscription.id", "id", "subscription") || "");
  if (!subscriptionId || subscriptionId.includes("[object")) {
    return { ok: true, skipped: `${kind}:no-subscription` };
  }
  const mapped = await env.DB.prepare(
    "SELECT * FROM provider_subscription WHERE channel=? AND subscription_id=?",
  ).bind(channel, subscriptionId).first();
  if (!mapped) return { ok: true, skipped: `${kind}:unmapped-subscription` };

  const rawStatus = String(creemPick(object, "status", "subscription.status") || "").toLowerCase();
  let status = rawStatus || "active";
  if (/scheduled_cancel/.test(kind) || creemPick(object, "scheduled_change.action") === "cancel") {
    status = "scheduled_cancel";
  } else if (/canceled|cancelled/.test(kind)) {
    status = "canceled";
  } else if (/expired/.test(kind)) {
    status = "expired";
  } else if (/past_due/.test(kind)) {
    status = "past_due";
  } else if (/unpaid/.test(kind)) {
    status = "unpaid";
  } else if (/paused/.test(kind)) {
    status = "paused";
  } else if (/resumed|activated|active/.test(kind) && !/scheduled_cancel/.test(kind)) {
    status = "active";
  }
  const periodEnd = String(creemPick(
    object,
    "current_period_end_date",
    "period_end",
    "billing_period.ends_at",
    "next_billed_at",
  ) || mapped.period_end || "") || null;
  const policy = await studentSubscriptionPolicy(env, mapped.user_id, mapped.sku, periodEnd);
  if (policy.mustCancel && !new Set(["scheduled_cancel", "canceled", "expired"]).has(status)) {
    status = "cancel_pending";
  }
  const cancelAtPeriodEnd = new Set(["cancel_pending", "scheduled_cancel", "resume_pending", "canceled", "expired"]).has(status) ? 1 : 0;
  const now = new Date().toISOString();
  const policyCancelReason = status === "active"
    ? null
    : policy.mustCancel && status === "cancel_pending"
      ? "student_eligibility"
      : mapped.policy_cancel_reason || null;
  const policyCancelRequestedAt = status === "active"
    ? null
    : policyCancelReason === "student_eligibility"
      ? mapped.policy_cancel_requested_at || now
      : mapped.policy_cancel_requested_at || null;
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE provider_subscription SET status=?,period_end=?,eligibility_expires_at=?," +
      "policy_cancel_reason=?,policy_cancel_requested_at=?,updated_at=? " +
      "WHERE channel=? AND subscription_id=?",
    ).bind(
      status,
      periodEnd,
      policy.eligibilityExpiresAt,
      policyCancelReason,
      policyCancelRequestedAt,
      now,
      channel,
      subscriptionId,
    ),
    /* Lifecycle events describe subscription state, not successful payment. Only
       checkout/subscription.paid or transaction.completed may extend paid access. */
    env.DB.prepare(
      "UPDATE entitlement SET cancel_at_period_end=?,updated=? " +
      "WHERE user_id=? AND provider=? AND subscription_id=? AND tier<>'unlimited'",
    ).bind(cancelAtPeriodEnd, now, mapped.user_id, channel, subscriptionId),
  ]);
  if (policy.mustCancel && status === "cancel_pending") {
    await enforceStudentSubscriptionPolicy(env, {
      channel,
      subscriptionId,
      userId: mapped.user_id,
      sku: mapped.sku,
      periodEnd,
    }, { policy });
    const refreshed = await env.DB.prepare(
      "SELECT status FROM provider_subscription WHERE channel=? AND subscription_id=?",
    ).bind(channel, subscriptionId).first();
    status = refreshed ? refreshed.status : status;
  }
  return {
    ok: true,
    subscriptionId,
    status,
    cancelAtPeriodEnd: new Set(["cancel_pending", "scheduled_cancel", "resume_pending", "canceled", "expired"]).has(status),
  };
}


/**
 * 用当前推理 key 读 OpenRouter 的只读用量摘要。
 *
 * 这不能代替本地的按功能账本，但它能把已取消流、上游最终结算等本地可能没收到
 * usage 尾帧的花费算进来。管理页把两者并排，差额就是对账信号。
 */

async function retryPendingSubscriptionCancellations(env) {
  if (!env.DB) return { attempted: 0, canceled: 0, resumeAttempted: 0, resumed: 0 };
  const studentRows = await env.DB.prepare(
    "SELECT channel,subscription_id,user_id,sku,period_end FROM provider_subscription " +
    "WHERE sku IN ('month_student','annual_student') " +
    "AND status IN ('active','past_due','paused') ORDER BY updated_at LIMIT 100",
  ).all();
  let studentFlagged = 0;
  for (const row of studentRows.results || []) {
    const policy = await enforceStudentSubscriptionPolicy(env, {
      channel: row.channel,
      subscriptionId: row.subscription_id,
      userId: row.user_id,
      sku: row.sku,
      periodEnd: row.period_end,
    }, { attemptCancel: false });
    if (policy.mustCancel) studentFlagged += 1;
  }
  const rows = await env.DB.prepare(
    "SELECT channel,subscription_id,user_id FROM provider_subscription " +
    "WHERE status IN ('cancel_pending','cancel_immediate_pending') ORDER BY updated_at LIMIT 25",
  ).all();
  let canceled = 0;
  for (const row of rows.results || []) {
    const state = await env.DB.prepare(
      "SELECT status FROM provider_subscription WHERE channel=? AND subscription_id=?",
    ).bind(row.channel, row.subscription_id).first();
    const immediately = state && state.status === "cancel_immediate_pending";
    if (!(await cancelProviderSubscription(env, row.channel, row.subscription_id, immediately))) continue;
    const now = new Date().toISOString();
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE provider_subscription SET status=?,updated_at=? " +
        "WHERE channel=? AND subscription_id=? AND status IN ('cancel_pending','cancel_immediate_pending')",
      ).bind(immediately ? "canceled" : "scheduled_cancel", now, row.channel, row.subscription_id),
      env.DB.prepare(
        "UPDATE entitlement SET cancel_at_period_end=1,updated=? " +
        "WHERE user_id=? AND provider=? AND subscription_id=?",
      ).bind(now, row.user_id, row.channel, row.subscription_id),
    ]);
    canceled += 1;
  }
  const resumeRows = await env.DB.prepare(
    "SELECT child.* FROM payment child JOIN payment parent ON parent.id=child.parent_payment_id " +
    "JOIN provider_subscription ps ON ps.channel=parent.channel AND ps.subscription_id=parent.subscription_id " +
    "WHERE child.status='refunded' AND parent.status='claimed' " +
    "AND parent.period_end IS NOT NULL AND substr(parent.period_end,1,10)>=? " +
    "AND ps.status='resume_pending' AND ps.policy_cancel_reason='upgrade' " +
    "ORDER BY ps.updated_at LIMIT 25",
  ).bind(dayKey()).all();
  let resumed = 0;
  for (const child of resumeRows.results || []) {
    const restored = await restoreParentSubscriptionAfterUpgradeRefund(env, child);
    if (restored.restored) resumed += 1;
  }
  return {
    studentChecked: (studentRows.results || []).length,
    studentFlagged,
    attempted: (rows.results || []).length,
    canceled,
    resumeAttempted: (resumeRows.results || []).length,
    resumed,
  };
}


export {
  MAX_PAYMENT_UNITS, paymentUnits, paymentMinor, normalizedEmail, isAccountId,
  paymentHookNeedsRetry, providerCatalog, creemLegacyCatalog, catalogComplete, payChannels,
  activePaidEntitlement, checkoutEligibility, createEligibleCommerceIntent,
  entitlementTierForSpec, grantPaymentStatements, recordPayment,
  dispatchCommerceNotification, dispatchStudentVerificationWorkflow,
  claimPayment, restoreParentSubscriptionAfterUpgradeRefund, revokePayment,
  refundEligibility, creemRefundTransactionId, submitRefundRequest, adjustPayment,
  creemBase, creemVerify, creemHostedCheckoutUrl, creemCheckout, creemPortal,
  creemPick, creemExtId, creemSku, subscriptionDay, studentSubscriptionPolicy,
  upsertProviderSubscription, enforceStudentSubscriptionPolicy, studentRenewalPublic,
  studentAccountState, resumeStudentSubscription, creemIngest,
  cancelProviderSubscription, resumeProviderSubscription, syncProviderSubscription,
  retryPendingSubscriptionCancellations,
};
