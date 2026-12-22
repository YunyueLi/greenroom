/**
 * Greenroom Cloud Worker — thin HTTP router & scheduled entrypoint.
 *
 * Domain subsystems live under:
 *   ./http.js, ./auth.js, ./ai/, ./billing/, ./operations/,
 *   ./payments/, ./share/, ./jobs/, ./transcribe/, ./commercialization/, ./config/, ./mail/
 */
import { fetchModel } from "./model-transport.js";
import { publicPageUrl } from "./page-reader.js";
import { byokAccess, byokAvailable, readByokState, handleByokRequest } from "./byok.js";
import { bindModelOperation } from "./model-operation.js";
import { sameSecret } from "../../shared/runtime.js";
import {
  capabilityBlock,
  platformBlock,
  diagnosticsBody,
  loadConfig,
  readinessBody,
  routeBlock,
  shareReadBlock,
} from "./config/load.js";
import { configErrorBody, featureErrorBody } from "./config/errors.js";
import { buildMockCoachPrompt, buildMockInterviewMessages, isMockInterviewUtterance } from "./mock-prompts.js";
import { PAID_SKUS, REFERRAL_REWARDS, SKU, publicCatalog } from "./commercialization/catalog.js";
import {
  acceptReferral,
  ensureReferralCode,
  expireCreditLots,
  grantCreditLot,
  processDueCreditSchedules,
  processReferralRewards,
  verifyShortfallToken,
  verifiedCommerceIntent,
} from "./commercialization/operations.js";
import {
  cleanupStudentVerification,
  processStudentVerificationNotices,
  processStudentRenewalReminders,
  reviewStudentApplication,
  searchStudentInstitutions,
  startStudentEmailVerification,
  studentEvidenceObject,
  studentReviewContext,
  studentState,
  submitStudentApplication,
  uploadStudentEvidence,
  verifyStudentEmail,
} from "./commercialization/student-verification.js";
import { processCommerceNotifications } from "./commercialization/commerce-notifications.js";
import {
  processStudentVerificationQueue,
  reviewStudentBrowserReport,
} from "./commercialization/student-verification-automation.js";
import {
  CORS,
  txt, jsonResp, readPostBody, modelPayloadError,
  upstreamErrorResponse, regionOf, marketCountry, corsOrigin, withCors,
} from "./http.js";
import { today, todayFull, dayKey, monthKey, verifyUser, isAdmin } from "./auth.js";
import { srvCfg, pickKey, pickVision, upstreamOpts, upstreamHeaders, usageWithRoute } from "./ai/config.js";
import {
  CODE_RE, handleShareFonts, handleShareCreate, handleShareRevoke, serveShare, serveFont, sweepShares,
} from "./share/index.js";
import { jobSearch, consumeJobSearchRateLimit } from "./jobs/job-search.js";
import { jobLink } from "./jobs/job-link.js";
import { cnJobs } from "./jobs/cn-sources.js";
import {
  CREDIT_COST, FX_CNY_PER_USD, creditState, budgetGone, hasPaid, grantNew, trialDays, mayGrant, monthBudget, modelService,
} from "./billing/credits.js";
import { gate, usageRecorder, startPaidOperation, startPaidOperationForUser } from "./billing/gate.js";
import {
  OPERATION_ID_RE, operationPendingResponse,
  registerOperationAbort, beginUserOperation, completeUserOperation,
  abandonOperation, finalizeOperation, cancelAiOperation, operationStatus,
  cancelUserOperation, cleanupAiOperationContent, claimToolReceipt,
  prepareToolReceipt, toolReceiptStatus, completeToolReceipt, recoverAiOperations,
} from "./operations/index.js";
import { wsOriginBlock, transcribeWS } from "./transcribe/ws-relay.js";
import {
  MAX_PAYMENT_UNITS, paymentUnits, paymentMinor, isAccountId, recordPayment,
  paymentHookNeedsRetry, payChannels, checkoutEligibility, createEligibleCommerceIntent,
  dispatchStudentVerificationWorkflow, claimPayment, revokePayment, refundEligibility,
  submitRefundRequest, adjustPayment, creemVerify, creemCheckout, creemPortal,
  creemPick, creemExtId, creemSku, studentAccountState, resumeStudentSubscription,
  creemIngest, syncProviderSubscription, retryPendingSubscriptionCancellations,
} from "./payments/index.js";
import {
  modelComplete, streamModel, proxyModel, handleGen, handleAgent,
  buildAnswerPrompt, handleSetup, deepSeekBalanceState, openRouterKeyState,
} from "./ai/index.js";

async function handleScheduled(controller, env, ctx) {
  const cfg = loadConfig(env);
  const blocked = platformBlock(cfg);
  if (blocked) {
    console.log(JSON.stringify({
      event: "scheduled_block", level: "alert", cron: controller.cron,
      mode: cfg.mode, reason: blocked,
    }));
    return;
  }
  /* The quarter-hour trigger handles the two time-sensitive student workflows:
     verification and renewal notices. Running the remaining six-hour
     maintenance tasks here would multiply unrelated work. */
  if (controller.cron === "*/15 * * * *") {
    const [verification, renewalReminders, operationRecovery, operationCleanup] = await Promise.allSettled([
      (async () => {
        const result = await processStudentVerificationQueue(env, { limit: 10 });
        const notifications = await processStudentVerificationNotices(env);
        return { ...result, notifications };
      })(),
      processStudentRenewalReminders(env),
      recoverAiOperations(env),
      cleanupAiOperationContent(env),
    ]);
    const log = (event, result) => console.log(JSON.stringify({
      event,
      cron: controller.cron,
      ...(result.status === "fulfilled"
        ? result.value
        : { ok: false, error: (result.reason && result.reason.message) || String(result.reason) }),
    }));
    log("student_verification_queue", verification);
    log("student_renewal_reminders", renewalReminders);
    log("ai_operation_recovery", operationRecovery);
    log("ai_operation_cleanup", operationCleanup);
    return;
  }
  const [shareSweep, scheduleGrants, referralRewards, expiredLots, operationRecovery, subscriptionCancellations, studentVerificationQueue, studentVerificationCleanup, studentRenewalReminders, commerceNotifications] = await Promise.allSettled([
    sweepShares(env),
    processDueCreditSchedules(env),
    processReferralRewards(env),
    (async () => {
      if (!env.DB) return { users: 0 };
      const due = await env.DB.prepare(
        "SELECT DISTINCT user_id FROM credit_lot WHERE remaining>0 AND expires_at IS NOT NULL " +
        "AND expires_at<=? LIMIT 200",
      ).bind(new Date().toISOString()).all();
      for (const row of due.results || []) await expireCreditLots(env, row.user_id);
      return { users: (due.results || []).length };
    })(),
    recoverAiOperations(env),
    retryPendingSubscriptionCancellations(env),
    (async () => {
      const result = await processStudentVerificationQueue(env, { limit: 10 });
      const notifications = await processStudentVerificationNotices(env);
      return { ...result, notifications };
    })(),
    cleanupStudentVerification(env),
    processStudentRenewalReminders(env),
    processCommerceNotifications(env),
  ]);
  const log = (event, result) => console.log(JSON.stringify({
    event,
    cron: controller.cron,
    ...(result.status === "fulfilled"
      ? result.value
      : { ok: false, error: (result.reason && result.reason.message) || String(result.reason) }),
  }));
  log("share_sweep", shareSweep);
  log("credit_schedule", scheduleGrants);
  log("referral_rewards", referralRewards);
  log("credit_expiry", expiredLots);
  log("ai_operation_recovery", operationRecovery);
  log("subscription_cancellation_retry", subscriptionCancellations);
  log("student_verification_queue", studentVerificationQueue);
  log("student_verification_cleanup", studentVerificationCleanup);
  log("student_renewal_reminders", studentRenewalReminders);
  log("commerce_notifications", commerceNotifications);
}

/* 业务分发。CORS、配置门禁、健康检查在外面那一层（见文件末尾的 fetch），
   所以这里面每一条 return 都不必再操心跨源头。 */
async function handleRequest(request, env, ctx, cfg, requestId) {
    const url = new URL(request.url);
    const route = url.pathname;
    let rawPost = null;

    /* 实时转写：WebSocket 通道，鉴权在首帧（浏览器的 WebSocket 发不了自定义头） */
    if (route === "/api/transcribe") {
      if ((request.headers.get("Upgrade") || "").toLowerCase() !== "websocket") {
        return jsonResp({ error: "websocket-only" }, 426);
      }
      return await transcribeWS(request, env, ctx, requestId);
    }

    /* 学生材料使用受限的原始字节上传，不经过下面的 JSON 文本解码。先鉴权、再按
       5 MiB 硬上限流式读取，最后写入私有 R2；缺绑定时由配置门禁失败关闭。 */
    if (route === "/api/student/evidence" && request.method === "POST") {
      const user = await verifyUser(request, env);
      if (!user) return jsonResp({ error: "login" }, 401);
      if (!env.DB) return jsonResp({ error: "no-store" }, 503);
      const result = await uploadStudentEvidence(env, user, request);
      const statusMap = {
        "no-pending-application": 409,
        "bad-file-type": 415,
        "bad-file-signature": 415,
        "empty-file": 400,
        "too-big": 413,
        "too-many-files": 409,
        "evidence-already-used": 409,
        "evidence-upload-unavailable": 503,
        "evidence-upload-failed": 503,
      };
      if (result.ok) dispatchStudentVerificationWorkflow(env, ctx, user.userId, { runVerification: true });
      if (result.ok) result.student = await studentAccountState(env, user.userId);
      return result.ok ? jsonResp(result) : jsonResp(result, statusMap[result.error] || 400);
    }

    if (request.method === "POST") {
      const read = await readPostBody(request, route);
      if (read.error === "too-big") return jsonResp({ error: "too-big", limit: read.limit }, 413);
      if (read.error) return jsonResp({ error: "bad-body" }, 400);
      rawPost = read.text;
    }

    if (route === "/api/byok") {
      if (request.method !== "GET" && request.method !== "POST") {
        return jsonResp({ error: { code: "method-not-allowed", message: "请求方法不受支持。" } }, 405);
      }
      const user = await verifyUser(request, env);
      if (!user) return jsonResp({ error: { code: "login", message: "请登录后管理模型服务。" } }, 401);
      try {
        if (request.method === "GET") return jsonResp(await readByokState(env, user.userId));
        let body;
        try { body = JSON.parse(rawPost || "{}"); } catch { return jsonResp({ error: { code: "bad-body", message: "请求内容无效。" } }, 400); }
        return jsonResp(await handleByokRequest(request, env, user.userId, body));
      } catch (error) {
        const known = typeof error?.code === "string" && Number.isInteger(error.status);
        if (!known) console.log(JSON.stringify({ event: "byok_settings_unavailable", requestId }));
        return jsonResp({ error: {
          code: known ? error.code : "byok-unavailable",
          message: known ? error.message : "模型服务设置暂时不可用，请稍后重试。",
        } }, known ? error.status : 503);
      }
    }

    if (request.method === "POST" && route.startsWith("/api/operations/")) {
      const user = await verifyUser(request, env);
      if (!user) return jsonResp({ error: "login" }, 401);
      if (!env.DB) return jsonResp({ error: "no-store" }, 503);
      let operationBody = {};
      try { operationBody = JSON.parse(rawPost || "{}") || {}; } catch (_) { return jsonResp({ error: "bad-body" }, 400); }
      if (route === "/api/operations/begin") {
        const begun = await beginUserOperation(env, user.userId, operationBody);
        const { status = begun.ok ? 200 : 409, ...payload } = begun;
        return jsonResp(payload, status);
      }
      if (route === "/api/operations/complete") {
        const completed = await completeUserOperation(
          env,
          user.userId,
          String(operationBody.user_operation_id || ""),
        );
        const { status = completed.ok ? (completed.billing_pending ? 202 : 200) : 409, ...payload } = completed;
        return jsonResp(payload, status);
      }
      if (route === "/api/operations/status") {
        return jsonResp({ operations: await operationStatus(env, user.userId, operationBody.operation_ids) });
      }
      if (route === "/api/operations/cancel") {
        const operationId = String(operationBody.operation_id || "");
        const userOperationId = String(operationBody.user_operation_id || operationId);
        const receiptTurnId = operationBody.turn_id == null ? "" : String(operationBody.turn_id);
        const cancelReason = operationBody.reason === "timeout" ? "system-timeout" : "client-canceled";
        if (!OPERATION_ID_RE.test(operationId) || !OPERATION_ID_RE.test(userOperationId) ||
            (receiptTurnId && !OPERATION_ID_RE.test(receiptTurnId))) {
          return jsonResp({ error: "bad-operation" }, 400);
        }
        const canceled = await cancelUserOperation(
          env,
          user.userId,
          userOperationId,
          cancelReason,
          receiptTurnId || null,
        );
        return jsonResp(canceled, canceled.ok ? (canceled.billing_pending ? 202 : 200) : 409);
      }
      if (route === "/api/operations/clear-content") {
        return jsonResp({ ok: true, ...(await cleanupAiOperationContent(env, user.userId)) });
      }
      return txt("not found", 404);
    }

    if (request.method === "POST" && route.startsWith("/api/tool-receipts/")) {
      const user = await verifyUser(request, env);
      if (!user) return jsonResp({ error: "login" }, 401);
      if (!env.DB) return jsonResp({ error: "no-store" }, 503);
      let receiptBody = {};
      try { receiptBody = JSON.parse(rawPost || "{}") || {}; } catch (_) { return jsonResp({ error: "bad-body" }, 400); }
      const result = route === "/api/tool-receipts/claim"
        ? await claimToolReceipt(env, user.userId, receiptBody)
        : route === "/api/tool-receipts/prepare"
          ? await prepareToolReceipt(env, user.userId, receiptBody)
        : route === "/api/tool-receipts/complete"
          ? await completeToolReceipt(env, user.userId, receiptBody)
          : route === "/api/tool-receipts/status"
            ? await toolReceiptStatus(env, user.userId, receiptBody)
          : { error: "not-found", status: 404 };
      return jsonResp(result, result.status || 200);
    }

    if (request.method === "GET") {
      /* 只读分享。放在最前面，因为短链域名上除了这几条什么都不该有；而且短码是
         八位定长的字母数字，和下面任何一条命名路由都撞不上。 */
      const fontHit = /^\/s\/f\/([0-9a-f]{24})\.woff2$/.exec(route);
      if (fontHit) return await serveFont(env, fontHit[1]);
      const shareHit = /^\/s\/([^/]+)\/?$/.exec(route);
      if (shareHit) return await serveShare(env, shareHit[1], request.headers.get("Accept-Encoding"));

      /* 长尾图标代理已退役。匿名唯一子域名能绕过缓存并放大第三方抓取；高频图标改由
         Pages 随包发布，其余由客户端画通用图标。固定 404，绝不再发起网络请求。 */
      if (route === "/api/icon") return txt("not found", 404);

      if (route === "/" || route === "/config") {
        const c = srvCfg(env);
        return jsonResp({ has_key: !!c.key, model: c.model, model_pro: c.modelPro, personas: {}, cloud: true });
      }
      /* 订阅页拿这一条决定区域价格与结算按钮。哪个渠道通了、哪个还没通由服务端说，
         客户端不许自己猜——猜错的两种下场都很糟：摆一颗点了没反应的按钮，或者渠道
         明明通了却还写着「还不能付钱」。country 只用于大陆人民币、其余地区美元的
         默认配置，不做访问拦截，也不保存来访 IP。 */
      if (route === "/api/pay/config") {
        const ch = payChannels(env);
        const campaignName = String(env.CAMPAIGN_NAME || "").trim();
        const campaignEndsAt = String(env.CAMPAIGN_END_AT || "").trim();
        return jsonResp({
          version: "commercialization-v1",
          sku: publicCatalog(),
          country: marketCountry(request, env),
          campaign: campaignName && /^\d{4}-\d{2}-\d{2}T/.test(campaignEndsAt)
            ? { name: campaignName, endsAt: campaignEndsAt }
            : null,
          channels: {
            creem: {
              live: ch.creem.live,
              currency: "USD",
              availableSkus: Object.keys(ch.creem.product).filter(sku => SKU[sku]?.kind !== "license" || byokAvailable(env)),
            },


          },
        });
      }
      if (route === "/api/cn-jobs") {
        const user = await verifyUser(request, env);
        if (!user) return jsonResp({ error: "login" }, 401);
        return await cnJobs(url);
      }
      if (route === "/api/job-link") {
        const user = await verifyUser(request, env);
        if (!user) return jsonResp({ error: "login" }, 401);
        return await jobLink(url);
      }
      /* Balance + ledger for the signed-in user. The client renders this; it never
         computes it. Returns the price table too, so the pricing page and the
         charging code can never drift apart. */
      if (route === "/api/credits") {
        const user = await verifyUser(request, env);
        if (!user) return jsonResp({ error: "login" }, 401);
        if (!env.DB) return jsonResp({ error: "no-store" }, 503);
        const day = dayKey();
        let tier = "free";
        let entitlement = null;
        try {
          const rows = await env.DB.prepare(
            "SELECT tier,expires,plan,provider,subscription_id,cancel_at_period_end,updated " +
            "FROM entitlement WHERE user_id=? OR user_id=? ORDER BY updated DESC",
          ).bind(user.userId, user.email || "").all();
          const active = (rows.results || []).filter((row) => !row.expires || row.expires >= day);
          entitlement = active.find((row) => row.tier === "unlimited") ||
            active.find((row) => new Set(["annual", "pass", "month"]).has(row.tier)) || null;
          tier = entitlement ? entitlement.tier : "free";
        } catch (e) {}
        const st = await creditState(env, user.userId);
        let ledger = [];
        let lots = [];
        let operations = [];
        let reservations = [];
        try {
          const [ledgerRows, lotRows, operationRows, reservationRows] = await Promise.all([
            env.DB.prepare(
              "SELECT at,action,amount,balance_after,ref,operation_id,attempt,reservation_id " +
              "FROM credit_ledger WHERE user_id=? ORDER BY id DESC LIMIT 60",
            ).bind(user.userId).all(),
            env.DB.prepare(
              "SELECT source,granted,remaining,expires_at,created_at FROM credit_lot " +
              "WHERE user_id=? AND remaining>0 ORDER BY (expires_at IS NULL),expires_at,id LIMIT 40",
            ).bind(user.userId).all(),
            env.DB.prepare(
              "SELECT operation_id,endpoint,action,state,attempt,result_valid,error,created,updated " +
              "FROM ai_operation WHERE user_id=? ORDER BY updated DESC LIMIT 40",
            ).bind(user.userId).all(),
            env.DB.prepare(
              "SELECT request_id,operation_id,attempt,action,amount,state,reason,at,updated " +
              "FROM credit_reservation WHERE user_id=? ORDER BY at DESC LIMIT 40",
            ).bind(user.userId).all(),
          ]);
          ledger = ledgerRows.results || [];
          lots = lotRows.results || [];
          operations = operationRows.results || [];
          reservations = reservationRows.results || [];
        } catch (e) {
          return jsonResp({ error: "credits-unavailable" }, 503);
        }
        /* frozen = 这个月的免费成本封顶已经烧完，免费这一档暂停。界面要能说清是
           「我们这个月的免费预算用完了」，不是「你的余额没了」——两件事不一样。
           invite = 现在要不要邀请码才发额度，以及这个账号有没有兑过。 */
        const frozen = tier === "free" && (await budgetGone(env)) && !(await hasPaid(env, user.userId));
        const inviteOn = /^(1|true|yes|on)$/i.test(String(env.INVITE_REQUIRED || ""));
        return jsonResp({
          balance: st ? st.balance : 0,
          tier,
          entitlement,
          byok: byokAvailable(env) ? await byokAccess(env, user.userId) : null,
          next_expiry: st ? st.nextExpiry : null,
          lots,
          cost: CREDIT_COST,
          ledger,
          operations,
          reservations,
          frozen,
          grant_new: grantNew(env),
          trial_days: trialDays(env),
          student: await studentAccountState(env, user.userId),
          invite: inviteOn ? { required: true, redeemed: await mayGrant(env, user.userId) } : { required: false },
        });
      }

      if (route === "/api/student/institutions") {
        const user = await verifyUser(request, env);
        if (!user) return jsonResp({ error: "login" }, 401);
        if (!env.DB) return jsonResp({ error: "no-store" }, 503);
        const result = await searchStudentInstitutions(env, {
          query: url.searchParams.get("q") || "",
          country: url.searchParams.get("country") || "",
          market: url.searchParams.get("market") || "",
        });
        return result.ok ? jsonResp(result) : jsonResp(
          result,
          new Set(["query-too-short", "bad-country"]).has(result.error) ? 400 : 503,
        );
      }

      if (route === "/api/student") {
        const user = await verifyUser(request, env);
        if (!user) return jsonResp({ error: "login" }, 401);
        if (!env.DB) return jsonResp({ error: "no-store" }, 503);
        if (ctx && typeof ctx.waitUntil === "function") {
          ctx.waitUntil(processStudentVerificationQueue(env, { userId: user.userId, limit: 1 }));
        }
        return jsonResp({ student: await studentAccountState(env, user.userId) });
      }

      if (route === "/admin/student/context") {
        const admin = await verifyUser(request, env);
        if (!admin) return jsonResp({ error: "login" }, 401);
        if (!isAdmin(env, admin)) return jsonResp({ error: "forbidden" }, 403);
        if (!env.DB) return jsonResp({ error: "no-store" }, 503);
        const context = await studentReviewContext(env, String(url.searchParams.get("user_id") || ""));
        return context ? jsonResp({ ok: true, ...context }) : jsonResp({ error: "not-found" }, 404);
      }

      if (route === "/admin/student/evidence") {
        const admin = await verifyUser(request, env);
        if (!admin) return jsonResp({ error: "login" }, 401);
        if (!isAdmin(env, admin)) return jsonResp({ error: "forbidden" }, 403);
        if (!env.DB) return jsonResp({ error: "no-store" }, 503);
        const evidence = await studentEvidenceObject(
          env,
          String(url.searchParams.get("user_id") || ""),
          String(url.searchParams.get("evidence_id") || ""),
        );
        if (!evidence) return jsonResp({ error: "not-found" }, 404);
        return new Response(evidence.body, {
          headers: {
            "Content-Type": evidence.contentType,
            "Content-Disposition": "inline; filename=student-evidence",
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
          },
        });
      }

      if (route === "/api/referral") {
        const user = await verifyUser(request, env);
        if (!user) return jsonResp({ error: "login" }, 401);
        if (!env.DB) return jsonResp({ error: "no-store" }, 503);
        const code = await ensureReferralCode(env, user.userId);
        const [attribution, referred, rewards, earned] = await Promise.all([
          env.DB.prepare(
            "SELECT code,inviter_user_id,accepted_at,experienced_at FROM referral_attribution WHERE invitee_user_id=?",
          ).bind(user.userId).first(),
          env.DB.prepare(
            "SELECT COUNT(*) AS accepted,SUM(CASE WHEN experienced_at IS NOT NULL THEN 1 ELSE 0 END) AS experienced " +
            "FROM referral_attribution WHERE inviter_user_id=?",
          ).bind(user.userId).first(),
          env.DB.prepare(
            "SELECT status,COUNT(*) AS count FROM referral_reward WHERE inviter_user_id=? GROUP BY status",
          ).bind(user.userId).all(),
          env.DB.prepare(
            "SELECT COALESCE(SUM(granted),0) AS credits FROM credit_lot WHERE user_id=? AND source='referral'",
          ).bind(user.userId).first(),
        ]);
        return jsonResp({
          code,
          share_url: `${String(env.SITE_ORIGIN || "https://greenroom.ungetsu.net").replace(/\/$/, "")}/?ref=${code}`,
          attribution: attribution || null,
          referred: {
            accepted: Number(referred && referred.accepted) || 0,
            experienced: Number(referred && referred.experienced) || 0,
          },
          rewards: rewards.results || [],
          earned_credits: Number(earned && earned.credits) || 0,
          rules: {
            rewards: REFERRAL_REWARDS,
            experience_referrals_per_month: REFERRAL_REWARDS.experience.inviterMonthlyCap,
            paid_referrals_per_month: 5,
            purchase_delay_days: 7,
          },
        });
      }

      /* 我买过什么。开通页要能回答「我付的那笔到哪儿了」——这是自助收单最常见的
         一次求助，能自己看到就不必来问。 */
      if (route === "/api/pay/orders") {
        const user = await verifyUser(request, env);
        if (!user) return jsonResp({ error: "login" }, 401);
        if (!env.DB) return jsonResp({ error: "no-store" }, 503);
        try {
          const r = await env.DB.prepare(
            "SELECT p.id,p.channel,p.ext_id,p.sku,p.units,p.amount,p.currency,p.status,p.at,p.claimed_at," +
            "p.period_start,p.period_end,p.subscription_id,p.gross_minor,p.tax_minor,p.fee_minor,p.fee_basis," +
            "rr.id AS refund_id,rr.status AS refund_status,rr.requested_at AS refund_requested_at," +
            "COALESCE((SELECT SUM(l.granted) FROM credit_lot l WHERE l.payment_channel=p.channel " +
              "AND l.payment_ext_id=p.ext_id AND l.source<>'referral'),0) AS issued_credits," +
            "COALESCE((SELECT SUM(l.remaining) FROM credit_lot l WHERE l.payment_channel=p.channel " +
              "AND l.payment_ext_id=p.ext_id AND l.source<>'referral'),0) AS remaining_credits " +
            "FROM payment p LEFT JOIN refund_request rr ON rr.payment_id=p.id " +
            "WHERE p.user_id=? ORDER BY p.id DESC LIMIT 40"
          ).bind(user.userId).all();
          const orders = (r.results || []).map((order) => {
            const issued = Number(order.issued_credits) || 0;
            const consumed = Math.max(0, issued - (Number(order.remaining_credits) || 0));
            const withinWindow = Number.isFinite(Date.parse(order.claimed_at || "")) &&
              Date.parse(order.claimed_at) + 7 * 86400000 >= Date.now();
            return {
              ...order,
              refund: {
                status: order.refund_status || null,
                requested_at: order.refund_requested_at || null,
                issued_credits: issued,
                consumed_credits: consumed,
                eligible: order.status === "claimed" && !order.refund_status && withinWindow && (SKU[order.sku]?.kind === "license" || (issued > 0 && consumed / issued <= 0.2)),
              },
            };
          });
          return jsonResp({ orders });
        } catch (e) {
          /* 原来回 200 空列表：付过钱的人打开订单页看到「没有订单」，会以为钱丢了。
             读不到就说读不到。 */
          console.log(JSON.stringify({ event: "orders_read_err", requestId, err: (e && e.message) || String(e) }));
          return jsonResp({ error: "store-unavailable", requestId }, 503);
        }
      }

      /* 结算完成事件只说明渠道已收款，真正的账户开通仍以签名 webhook 和 D1 记录为准。
         成功页轮询这一条，只能读取当前登录账号自己创建的 intent，不能用交易号枚举
         其他人的订单。 */
      if (route === "/api/pay/status") {
        const user = await verifyUser(request, env);
        if (!user) return jsonResp({ error: "login" }, 401);
        if (!env.DB) return jsonResp({ error: "no-store" }, 503);
        const intentValues = url.searchParams.getAll("intent");
        if (intentValues.length !== 1) return jsonResp({ error: "bad-intent" }, 400);
        const intentId = String(intentValues[0] || "");
        if (!/^ci_[a-f0-9]{32}$/i.test(intentId)) return jsonResp({ error: "bad-intent" }, 400);
        const transactionValues = url.searchParams.getAll("transaction");
        if (transactionValues.length > 1) return jsonResp({ error: "bad-transaction" }, 400);
        const transaction = String(transactionValues[0] || "");
        if (transaction && !/^txn_[a-z0-9]+$/i.test(transaction)) {
          return jsonResp({ error: "bad-transaction" }, 400);
        }
        try {
          const row = await env.DB.prepare(
            "SELECT i.id AS intent_id,i.sku,i.channel,i.provider_ref,p.id AS payment_id," +
            "p.status,p.claimed_at,p.period_end " +
            "FROM commerce_intent i LEFT JOIN payment p ON p.id=(" +
              "SELECT p2.id FROM payment p2 WHERE p2.intent_id=i.id ORDER BY p2.id DESC LIMIT 1" +
            ") WHERE i.id=? AND i.user_id=? LIMIT 1",
          ).bind(intentId, user.userId).first();
          if (!row) return jsonResp({ error: "not-found" }, 404);
          if (transaction) {
            return jsonResp({ error: "not-found" }, 404);
          }
          const state = row.status === "claimed"
            ? "ready"
            : row.status === "refunded" || row.status === "partial_refund"
              ? "refunded"
              : "processing";
          if (state === "ready" && ctx && typeof ctx.waitUntil === "function") {
            ctx.waitUntil(processCommerceNotifications(env, new Date().toISOString(), {
              limit: 1,
              userId: user.userId,
              paymentId: row.payment_id,
            }));
          }
          return jsonResp({
            intent_id: row.intent_id,
            sku: row.sku,
            channel: row.channel,
            state,
            credits: Number(SKU[row.sku]?.grantCredits || 0),
            claimedAt: row.claimed_at || null,
            periodEnd: row.period_end || null,
          });
        } catch (error) {
          console.log(JSON.stringify({
            event: "payment_status_read_error",
            requestId,
            reason: String(error?.message || error).slice(0, 160),
          }));
          return jsonResp({ error: "store-unavailable", requestId }, 503);
        }
      }

      /* 钱到了但没人来兑的那些单子。自助收单一定会有这一摊：备注填错、付完就关页面、
         换了个邮箱注册。翻这一条就能人工兑给他，不用去渠道后台一笔笔比。 */
      if (route === "/admin/payments") {
        const u = await verifyUser(request, env);
        if (!u) return jsonResp({ error: "login" }, 401);
        if (!isAdmin(env, u)) return jsonResp({ error: "forbidden" }, 403);
        if (!env.DB) return jsonResp({ error: "no-store" }, 500);
        const rows = await env.DB.prepare(
          "SELECT id,channel,ext_id,sku,units,amount,currency,email,user_id,status,at,claimed_at," +
          "customer_id,subscription_id,period_start,period_end,intent_id,parent_payment_id," +
          "gross_minor,tax_minor,fee_minor,fee_basis,country FROM payment ORDER BY id DESC LIMIT 200"
        ).all();
        return jsonResp({ payments: rows.results || [], channels: payChannels(env) });
      }

      if (route === "/admin/commercialization") {
        const admin = await verifyUser(request, env);
        if (!admin) return jsonResp({ error: "login" }, 401);
        if (!isAdmin(env, admin)) return jsonResp({ error: "forbidden" }, 403);
        if (!env.DB) return jsonResp({ error: "no-store" }, 500);
        const days = Math.min(365, Math.max(7, Number(url.searchParams.get("days")) || 30));
        const since = new Date(Date.now() - (days - 1) * 86400000).toISOString();
        const sinceDay = since.slice(0, 10);
        const [payments, providerCosts, attribution, refunds, students, liabilities] = await Promise.all([
          env.DB.prepare(
            "SELECT id,channel,sku,currency,amount,gross_minor,tax_minor,fee_minor,fee_basis,status,user_id,at,claimed_at,country," +
            "COALESCE((SELECT SUM(a.amount_minor) FROM payment_adjustment a " +
              "WHERE a.channel=payment.channel AND a.payment_ext_id=payment.ext_id),0) AS refunded_minor " +
            "FROM payment WHERE at>=? ORDER BY id DESC",
          ).bind(since).all(),
          env.DB.prepare(
            "SELECT day,service,provider,model,endpoint,basis,unit,currency,calls,quantity,cost_native,cny " +
            "FROM upstream_cost_daily WHERE day>=? ORDER BY day DESC,cny DESC",
          ).bind(sinceDay).all(),
          env.DB.prepare(
            "SELECT day,user_id,endpoint,action,service,calls,credits,cny FROM upstream_cost_attribution_daily " +
            "WHERE day>=? ORDER BY day DESC,cny DESC",
          ).bind(sinceDay).all(),
          env.DB.prepare(
            "SELECT r.*,p.channel,p.sku,p.currency,p.gross_minor FROM refund_request r " +
            "JOIN payment p ON p.id=r.payment_id ORDER BY r.requested_at DESC LIMIT 200",
          ).all(),
          env.DB.prepare(
            "SELECT student.user_id,student.status,student.account_email,student.institution,student.basis," +
            "student.submitted_at,student.verified_at,student.expires_at,student.reviewed_by,student.review_note," +
            "student.applicant_type,student.institution_source,student.institution_id,student.institution_country," +
            "student.institution_locality,student.enrollment_start_month,student.expected_graduation_month," +
            "student.graduation_month,student.verification_method,student.verification_step," +
            "student.school_email_masked,student.school_email_verified_at,student.evidence_count," +
            "job.status AS automation_status,job.attempts AS automation_attempts," +
            "job.outcome_code AS automation_outcome,job.review_deadline,job.admin_notified_at," +
            "job.overdue_notified_at FROM student_status student LEFT JOIN student_verification_job job " +
            "ON job.submission_id=student.submission_id " +
            "ORDER BY CASE WHEN student.status='pending' AND job.status='manual' THEN 0 " +
            "WHEN student.status='pending' THEN 1 ELSE 2 END,student.submitted_at DESC LIMIT 200",
          ).all(),
          env.DB.prepare(
            "SELECT source,SUM(remaining) AS credits,MIN(expires_at) AS next_expiry " +
            "FROM credit_lot WHERE remaining>0 GROUP BY source ORDER BY credits DESC",
          ).all(),
        ]);
        const validPayments = (payments.results || []).filter((row) => new Set(["paid", "claimed", "partial_refund"]).has(row.status));
        let revenueCny = 0;
        let paymentTaxCny = 0;
        let feeCny = 0;
        let reportedFeeOrders = 0;
        let estimatedFeeOrders = 0;
        const cohortMap = new Map();
        for (const payment of validPayments) {
          const grossMinor = payment.gross_minor == null
            ? Math.round((Number(payment.amount) || 0) * 100)
            : Number(payment.gross_minor) || 0;
          const refundedMinor = Math.min(grossMinor, Math.max(0, Number(payment.refunded_minor) || 0));
          const taxMinor = Math.min(grossMinor, Math.max(0, Number(payment.tax_minor) || 0));
          const retainedRatio = grossMinor > 0 ? (grossMinor - refundedMinor) / grossMinor : 0;
          const retainedTaxMinor = Math.round(taxMinor * retainedRatio);
          const netMinor = Math.max(0, grossMinor - refundedMinor - retainedTaxMinor);
          const gross = grossMinor / 100;
          const net = netMinor / 100;
          const fx = payment.currency === "USD" ? FX_CNY_PER_USD : 1;
          const grossCny = gross * fx;
          revenueCny += net * fx;
          paymentTaxCny += (retainedTaxMinor / 100) * fx;
          /* Older manual grants were stored as zero-value claimed payments without a
             currency. They are entitlement history, not revenue orders. Keeping them
             out of the revenue cohort both preserves the financial meaning of this
             table and prevents a null currency from reaching Intl.NumberFormat. */
          if (grossMinor > 0 && (payment.currency === "CNY" || payment.currency === "USD")) {
            const cohortKey = `${payment.sku}\u0000${payment.channel}\u0000${payment.currency}`;
            let cohortRow = cohortMap.get(cohortKey);
            if (!cohortRow) {
              cohortRow = {
                sku: payment.sku,
                channel: payment.channel,
                currency: payment.currency,
                orders: 0,
                buyers: new Set(),
                net_minor: 0,
              };
              cohortMap.set(cohortKey, cohortRow);
            }
            cohortRow.orders += 1;
            if (payment.user_id) cohortRow.buyers.add(payment.user_id);
            cohortRow.net_minor += netMinor;
          }
          if (payment.fee_minor != null) {
            feeCny += (Number(payment.fee_minor) / 100) * fx;
            reportedFeeOrders += 1;
          } else if (payment.channel === "creem") {
            feeCny += grossCny * 0.039 + 0.4 * FX_CNY_PER_USD;
            estimatedFeeOrders += 1;
          }
        }
        const realizedCostCny = (providerCosts.results || []).reduce((sum, row) => sum + (Number(row.cny) || 0), 0);
        const outstandingCredits = (liabilities.results || []).reduce((sum, row) => sum + (Number(row.credits) || 0), 0);
        const outstandingCostCny = outstandingCredits * 0.00422;
        const economics = Object.fromEntries(Object.entries(SKU).map(([id, spec]) => {
          const cnyCost = spec.credits * 0.00422;
          const usdCost = cnyCost / FX_CNY_PER_USD;
          return [id, {
            family: spec.family,
            visibility: spec.visibility,
            credits: spec.credits,
            cny: {
              revenue: spec.cny,
              aiCost: cnyCost,
              aiGrossMargin: spec.cny ? (spec.cny - cnyCost) / spec.cny : null,
            },
            usd: {
              revenue: spec.usd,
              aiCost: usdCost,
              aiGrossMargin: spec.usd ? (spec.usd - usdCost) / spec.usd : null,
            },
          }];
        }));
        return jsonResp({
          range: { days, since, until: new Date().toISOString() },
          assumptions: {
            fxCnyPerUsd: FX_CNY_PER_USD,
            underwrittenCostPerCreditCny: 0.00422,
            paymentFees: { reportedOrders: reportedFeeOrders, estimatedOrders: estimatedFeeOrders },
          },
          summary: {
            revenueCny,
            paymentTaxCny,
            paymentFeeCny: feeCny,
            realizedProviderCostCny: realizedCostCny,
            outstandingCredits,
            outstandingUnderwrittenCostCny: outstandingCostCny,
            aiGrossMargin: revenueCny ? (revenueCny - realizedCostCny) / revenueCny : null,
            realizedContributionMargin: revenueCny ? (revenueCny - feeCny - realizedCostCny) / revenueCny : null,
            fullyUnderwrittenContributionMargin: revenueCny
              ? (revenueCny - feeCny - realizedCostCny - outstandingCostCny) / revenueCny
              : null,
          },
          economics,
          payments: payments.results || [],
          providerCosts: providerCosts.results || [],
          attribution: attribution.results || [],
          refunds: refunds.results || [],
          students: students.results || [],
          liabilities: liabilities.results || [],
          cohort: [...cohortMap.values()].map((row) => ({
            ...row,
            buyers: row.buyers.size,
          })),
          channels: payChannels(env),
        });
      }

      // Owner cost + usage dashboard data (admin-gated).
      if (route === "/admin/usage") {
        const u = await verifyUser(request, env);
        if (!u) return jsonResp({ error: "login" }, 401);
        if (!isAdmin(env, u)) return jsonResp({ error: "forbidden" }, 403);
        if (!env.DB) return jsonResp({ error: "no-store" }, 500);
        const days = Math.min(90, Math.max(7, parseInt(url.searchParams.get("days") || "30", 10) || 30));
        const sinceDate = new Date(Date.now() - (days - 1) * 86400000).toISOString().slice(0, 10);
        const currentMonth = monthKey();
        /* 上游对账与 D1 读可以并行。先验管理员再外呼，普通用户不能拿这条路放大请求。 */
        const activeService = modelService(srvCfg(env).base);
        const providerStatus = Promise.all([
          activeService === "openrouter"
            ? openRouterKeyState(env)
            : Promise.resolve({ available: false, reason: "not-openrouter" }),
          activeService === "deepseek"
            ? deepSeekBalanceState(env)
            : Promise.resolve({ available: false, reason: "not-deepseek" }),
        ]);
        const usage = await env.DB.prepare(
          "SELECT user_id, endpoint, SUM(calls) AS calls, SUM(tok_in) AS tok_in, SUM(tok_out) AS tok_out, MAX(day) AS last_day FROM usage GROUP BY user_id, endpoint"
        ).all();
        const ent = await env.DB.prepare("SELECT user_id, tier, expires FROM entitlement").all();
        let costRows = [], months = [], trackingStart = null;
        try {
          const [cost, monthly, first] = await Promise.all([
            env.DB.prepare(
              "SELECT day,service,provider,model,endpoint,basis,unit,currency,calls,quantity,cost_native,cny " +
              "FROM upstream_cost_daily WHERE day>=? ORDER BY day,service,model,endpoint"
            ).bind(sinceDate).all(),
            env.DB.prepare("SELECT month,cny,calls FROM spend_month ORDER BY month DESC LIMIT 13").all(),
            env.DB.prepare("SELECT MIN(day) AS day FROM upstream_cost_daily").first(),
          ]);
          costRows = cost.results || [];
          months = monthly.results || [];
          trackingStart = (first && first.day) || null;
        } catch (e) {
          /* 发布代码与跑迁移之间的短窗口不应让整个旧后台白屏。没有明细时继续回总账，
             页面会把它标成「未拆分」，不伪造服务归属。 */
          try {
            const monthly = await env.DB.prepare("SELECT month,cny,calls FROM spend_month ORDER BY month DESC LIMIT 13").all();
            months = monthly.results || [];
          } catch (_) {}
        }
        const current = months.find((row) => row.month === currentMonth) || { cny: 0, calls: 0 };
        const detailedMonthCny = costRows
          .filter((row) => String(row.day || "").startsWith(currentMonth))
          .reduce((sum, row) => sum + (Number(row.cny) || 0), 0);
        const [openRouter, deepSeek] = await providerStatus;
        return jsonResp({
          usage: usage.results || [],
          entitlement: ent.results || [],
          cost: {
            days,
            since: sinceDate,
            until: dayKey(),
            month: currentMonth,
            fxCnyPerUsd: FX_CNY_PER_USD,
            budgetCny: monthBudget(env),
            monthCny: Number(current.cny) || 0,
            monthCalls: Number(current.calls) || 0,
            detailedMonthCny,
            legacyMonthCny: Math.max(0, (Number(current.cny) || 0) - detailedMonthCny),
            trackingStart,
            rows: costRows,
            months,
          },
          providers: { deepseek: deepSeek, openrouter: openRouter },
          coverage: [
            activeService === "openrouter"
              ? { id: "openrouter", status: "tracked", basis: "reported" }
              : { id: "deepseek", status: "tracked", basis: "estimated" },
            { id: "dashscope", status: "tracked", basis: "estimated" },
            { id: "cloudflare", status: "not-connected", basis: "invoice" },
            { id: "payment-fees", status: "tracked", basis: "reported-or-estimated" },
          ],
        });
      }
      /* 短链最短的那一版：根路径直接是短码。`https://s.ungetsu.net/xxxxxxxx` 三十个
         字符，二维码密度低一档，隔着屏幕反光也扫得中。放在所有命名路由之后，所以
         只有真的长得像短码的路径才落到这里。 */
      const bare = /^\/([^/]+)\/?$/.exec(route);
      if (bare && CODE_RE.test(bare[1])) return await serveShare(env, bare[1], request.headers.get("Accept-Encoding"));
      /* 未命中的 GET 回 404。原来这里回 200 加一句「greenroom cloud worker」，
         结果任何拼错的路径看起来都像服务正常，探测者也拿不到「这条路不存在」的
         信号。要探活用 /health/live。 */
      return txt("not found", 404);
    }

    if (request.method !== "POST") return txt("not found", 404);

    /* Creem。这一条是签名的，验不过就 401，不看内容。 */
    if (route === "/api/pay/hook/creem") {
      {
        /* 渠道没就绪时回 503 而不是 200。Creem 把 2xx 当成投递成功、不再重投，
           回 200 等于把一笔已经到账的付款确认收下然后丢掉，且这一步在验签之前。
           503 让它按自己的节奏重投，等配置补齐再落账。 */
        /* 形态没声明就不处理付款事件。gate:"handler" 只免掉完整的路由门禁，
           不免这一条。 */
        const noPlatform = platformBlock(cfg);
        if (noPlatform) {
          console.log(JSON.stringify({ event: "pay_hook_block", channel: "creem", reason: "platform-undeclared", requestId }));
          return jsonResp({ ok: false, error: "service-unconfigured", requestId }, 503);
        }
        const block = capabilityBlock(cfg, "payCreemWebhook");
        if (block) {
          console.log(JSON.stringify({ event: "pay_hook_block", channel: "creem", reason: block }));
          return jsonResp({ ok: false, error: "channel-unavailable", reason: block }, 503);
        }
      }
      const raw = rawPost || "";
      const sig = request.headers.get("creem-signature") || request.headers.get("Creem-Signature") || "";
      if (!(await creemVerify(env, raw, sig))) return jsonResp({ error: "bad-signature" }, 401);
      if (!env.DB) return jsonResp({ ok: true });
      let evt = {};
      try { evt = JSON.parse(raw) || {}; } catch (e) { return jsonResp({ ok: true }); }
      const kind = String(evt.eventType || evt.type || "");
      const obj = evt.object || (evt.data && (evt.data.object || evt.data)) || evt;
      try {
        let out;
        if (kind === "refund.created" || kind === "dispute.created") {
          const raws = [
            creemPick(obj, "order.id", "checkout.order.id", "order"),
            creemPick(obj, "transaction.id", "transaction"),
            creemPick(obj, "id"),
          ].filter(Boolean).map(String);
          const eventId = String(creemPick(evt, "id", "event_id") || creemPick(obj, "refund.id", "dispute.id", "id") || "");
          const amountMinor = paymentMinor(creemPick(
            obj,
            "refund_amount",
            "refund.amount",
            "dispute.amount",
            "amount",
            "amount_refunded",
          ));
          out = await adjustPayment(
            env, "creem", raws.flatMap((id) => ["ord:" + id, "tx:" + id]), eventId, amountMinor, kind
          );
        } else if (kind === "checkout.completed" || kind === "subscription.paid") {
          out = await creemIngest(env, kind, obj, evt, ctx);
        } else if (/^subscription\.(?:active|activated|update|updated|scheduled_cancel|canceled|cancelled|expired|past_due|unpaid|trialing|paused|resumed)$/.test(kind)) {
          out = await syncProviderSubscription(env, "creem", kind, obj);
        } else {
          out = { ok: true, skipped: kind };
        }
        console.log(JSON.stringify({ event: "pay_hook", channel: "creem", kind, requestId, ...out }));
        /* 验签通过却没安全落账就不能回 200：认不出档位、乱序退款找不到原单、历史
           units 异常都必须保住渠道的重投机会。否则买家事后也无法补救或对账。 */
        if (paymentHookNeedsRetry(out)) {
          console.log(JSON.stringify({
            event: "pay_hook_err", level: "alert", channel: "creem", kind, requestId,
            err: out.error, note: "验签通过但事件未安全落账；回 503 等重投，请检查订单映射与 units",
          }));
          return jsonResp({ ok: false, error: out.error, requestId }, 503);
        }
      } catch (e) {
        /* 验签过了、处理途中抛异常，回 503。原来这里只写日志然后照样回 200：
           Creem 把 2xx 当成投递成功、不再重投，于是一次 D1 抖动就永久丢掉一笔
           合法付款事件，而账上留着半截状态。503 让它重投，幂等键保证只入账一次。 */
        console.log(JSON.stringify({ event: "pay_hook_err", channel: "creem", kind, requestId, err: (e && e.message) || String(e) }));
        return jsonResp({ ok: false, error: "processing-failed", requestId }, 503);
      }
      return jsonResp({ ok: true });
    }

    let body = {};
    try { body = JSON.parse(rawPost || "{}") || {}; } catch (e) { body = {}; }

    if (route === "/api/page-read") {
      const user = await verifyUser(request, env);
      if (!user) return jsonResp({ error: "login" }, 401);
      if (!publicPageUrl(body.url)) return jsonResp({ error: "invalid-page-url" }, 400);
      const limited = await consumeJobSearchRateLimit(env.PAGE_READ_RATE_LIMITER, user.userId);
      if (limited) return limited;
      if (!env.CHSI_BROWSER || typeof env.renderJobPage !== "function") return jsonResp({ error: "service-unconfigured" }, 503);
      try {
        return jsonResp(await env.renderJobPage(env.CHSI_BROWSER, body.url, {
          locale: body.locale === "en" ? "en" : "zh", signal: request.signal,
        }), 200, { "Cache-Control": "no-store" });
      } catch (error) {
        return jsonResp({ error: error?.message === "invalid-page-url" ? "invalid-page-url" : "page-unreadable" },
          error?.message === "invalid-page-url" ? 400 : 422);
      }
    }

    if (route === "/api/job-search") {
      return await jobSearch(request, env, ctx, cfg, body, requestId);
    }

    if (route === "/api/student") {
      const user = await verifyUser(request, env);
      if (!user) return jsonResp({ error: "login" }, 401);
      if (!env.DB) return jsonResp({ error: "no-store" }, 503);
      const result = await submitStudentApplication(env, user, body);
      const statusMap = {
        "bad-institution": 400,
        "bad-applicant-type": 400,
        "bad-study-dates": 400,
        "bad-verification-method": 400,
        "bad-chsi-code": 400,
        "not-eligible": 403,
        "evidence-already-used": 409,
        "verification-unavailable": 503,
      };
      if (result.ok) dispatchStudentVerificationWorkflow(env, ctx, user.userId, { runVerification: true });
      if (result.ok) result.student = await studentAccountState(env, user.userId);
      return result.ok ? jsonResp(result) : jsonResp(result, statusMap[result.error] || 400);
    }

    if (route === "/api/student/subscription/resume") {
      const user = await verifyUser(request, env);
      if (!user) return jsonResp({ error: "login" }, 401);
      if (!env.DB) return jsonResp({ error: "no-store" }, 503);
      const result = await resumeStudentSubscription(env, user.userId);
      return result.ok ? jsonResp(result) : jsonResp(result, result.status || 400);
    }

    if (route === "/api/student/email/start") {
      const user = await verifyUser(request, env);
      if (!user) return jsonResp({ error: "login" }, 401);
      if (!env.DB) return jsonResp({ error: "no-store" }, 503);
      const result = await startStudentEmailVerification(env, user, body);
      const statusMap = {
        "no-pending-application": 409,
        "bad-school-email": 400,
        "school-email-not-eligible": 403,
        "school-email-domain-mismatch": 403,
        "rate-limited": 429,
        "email-unavailable": 503,
        "verification-unavailable": 503,
      };
      return result.ok ? jsonResp(result) : jsonResp(result, statusMap[result.error] || 400);
    }

    if (route === "/api/student/email/verify") {
      const user = await verifyUser(request, env);
      if (!user) return jsonResp({ error: "login" }, 401);
      if (!env.DB) return jsonResp({ error: "no-store" }, 503);
      const result = await verifyStudentEmail(env, user, body);
      const statusMap = {
        "bad-code": 400,
        "code-expired": 410,
        "not-eligible": 403,
        "bad-study-dates": 400,
        "no-pending-application": 409,
      };
      if (result.ok) dispatchStudentVerificationWorkflow(env, ctx, user.userId);
      if (result.ok) result.student = await studentAccountState(env, user.userId);
      return result.ok ? jsonResp(result) : jsonResp(result, statusMap[result.error] || 400);
    }

    if (route === "/api/referral/accept") {
      const user = await verifyUser(request, env);
      if (!user) return jsonResp({ error: "login" }, 401);
      if (!env.DB) return jsonResp({ error: "no-store" }, 503);
      const result = await acceptReferral(env, user.userId, body.code);
      const statusMap = { "bad-code": 404, "self-referral": 409, "too-late": 409, "already-attributed": 409 };
      return result.ok ? jsonResp(result) : jsonResp(result, statusMap[result.error] || 400);
    }

    if (route === "/api/pay/refund") {
      const user = await verifyUser(request, env);
      if (!user) return jsonResp({ error: "login" }, 401);
      if (!env.DB) return jsonResp({ error: "no-store" }, 503);
      const paymentId = Number(body.payment_id);
      if (!Number.isSafeInteger(paymentId) || paymentId <= 0) return jsonResp({ error: "bad-payment" }, 400);
      const result = await submitRefundRequest(env, user.userId, paymentId, body.reason);
      return result.ok ? jsonResp(result) : jsonResp(result, result.status || 400);
    }

    if (route === "/admin/student/review") {
      const admin = await verifyUser(request, env);
      if (!admin) return jsonResp({ error: "login" }, 401);
      if (!isAdmin(env, admin)) return jsonResp({ error: "forbidden" }, 403);
      if (!env.DB) return jsonResp({ error: "no-store" }, 503);
      const result = await reviewStudentApplication(env, admin, body);
      const statusMap = {
        "bad-review": 400,
        "review-note-required": 400,
        "not-pending": 409,
        "bad-study-dates": 409,
        "not-eligible": 409,
      };
      if (result.ok) dispatchStudentVerificationWorkflow(env, ctx, String(body.user_id || ""));
      return result.ok ? jsonResp(result) : jsonResp(result, statusMap[result.error] || 400);
    }

    if (route === "/admin/student/browser-review") {
      const admin = await verifyUser(request, env);
      if (!admin) return jsonResp({ error: "login" }, 401);
      if (!isAdmin(env, admin)) return jsonResp({ error: "forbidden" }, 403);
      if (!env.DB) return jsonResp({ error: "no-store" }, 503);
      const result = await reviewStudentBrowserReport(env, admin, body);
      const statusMap = {
        "bad-review": 400,
        "browser-report-mismatch": 409,
        "not-pending": 409,
        "bad-study-dates": 409,
        "not-eligible": 409,
      };
      if (result.ok) dispatchStudentVerificationWorkflow(env, ctx, String(body.user_id || ""));
      return result.ok ? jsonResp(result) : jsonResp(result, statusMap[result.error] || 400);
    }

    if (route === "/admin/design-partner") {
      const admin = await verifyUser(request, env);
      if (!admin) return jsonResp({ error: "login" }, 401);
      if (!isAdmin(env, admin)) return jsonResp({ error: "forbidden" }, 403);
      if (!env.DB) return jsonResp({ error: "no-store" }, 503);
      const userId = String(body.user_id || "");
      if (!isAccountId(userId)) return jsonResp({ error: "bad-account" }, 400);
      const grant = await grantCreditLot(env, {
        userId,
        source: "design-partner",
        sourceRef: "design-partner:v1",
        credits: 1_800,
        ttlDays: 14,
      });
      return jsonResp({ ok: true, grant });
    }

    if (route === "/admin/refund/resolve") {
      const admin = await verifyUser(request, env);
      if (!admin) return jsonResp({ error: "login" }, 401);
      if (!isAdmin(env, admin)) return jsonResp({ error: "forbidden" }, 403);
      if (!env.DB) return jsonResp({ error: "no-store" }, 503);
      const requestIdToResolve = String(body.request_id || "");
      const decision = String(body.decision || "");
      if (!requestIdToResolve || !new Set(["submitted", "rejected", "canceled"]).has(decision)) {
        return jsonResp({ error: "bad-resolution" }, 400);
      }
      const now = new Date().toISOString();
      const submittedUsageGuard = decision === "submitted"
        ? " AND EXISTS (" +
          "SELECT 1 FROM payment p JOIN credit_lot l " +
            "ON l.payment_channel=p.channel AND l.payment_ext_id=p.ext_id " +
          "WHERE p.id=refund_request.payment_id AND l.source<>'referral' " +
          "GROUP BY p.id HAVING SUM(l.granted)>0 AND SUM(l.granted-l.remaining)*5<=SUM(l.granted)" +
        ")"
        : "";
      const result = await env.DB.prepare(
        "UPDATE refund_request SET status=?,provider_ref=COALESCE(?,provider_ref)," +
        "resolved_at=CASE WHEN ? IN ('rejected','canceled') THEN ? ELSE resolved_at END," +
        "resolution_note=? WHERE id=? AND status IN ('needs_review','submitting')" +
        submittedUsageGuard + " RETURNING *",
      ).bind(
        decision,
        String(body.provider_ref || "").trim().slice(0, 160) || null,
        decision,
        now,
        String(body.note || "").trim().slice(0, 500) || null,
        requestIdToResolve,
      ).first();
      return result ? jsonResp({ ok: true, refund: result }) : jsonResp({ error: "not-reviewable" }, 409);
    }

    if (route === "/api/ping") {
      /* 这条会真的调一次模型。原来不校验任何身份，等于任何人都能拿我们的密钥问话——
         一次只出十几个字，钱不多，但门是开着的。只验登录仍然不够：零余额账号可以
         无限重复调用。现在和其他模型入口共用完整的身份、额度与计量门禁。 */
      const paid = await startPaidOperation(request, env, body, ctx, "ping", "chat", requestId);
      if (paid.resp) return paid.resp;
      const modelCfg = pickKey(request, env, "flash", paid.connection);
      const { key, model } = modelCfg;
      if (!key) {
        await paid.finalize("", false, "application/json; charset=utf-8", "no-key");
        return jsonResp({ ok: false, error: "未配置模型 key" });
      }
      let sample;
      try {
        sample = await modelComplete(
          modelCfg,
          [{ role: "user", content: "只回两个字：正常" }],
          { temperature: 0, max_tokens: 16, onUsage: paid.meter, signal: paid.runtime.signal },
        );
      } catch (e) {
        await paid.finalize("", false, "application/json; charset=utf-8", paid.runtime.signal.aborted ? "operation-canceled" : "upstream-failed");
        console.log(JSON.stringify({ event: "ping_error", requestId, reason: String((e && e.message) || e).slice(0, 160) }));
        return jsonResp({ ok: false, error: "temporarily-unavailable", requestId }, 503);
      }
      const payload = { ok: !!sample, model, sample: (sample || "").slice(0, 40) };
      const committed = await paid.finalize(
        JSON.stringify(payload),
        !!sample,
        "application/json; charset=utf-8",
        sample ? "complete" : "empty-result",
      );
      if (!committed) return operationPendingResponse(paid.operation.operationId);
      return jsonResp(payload, sample ? 200 : 502);
    }

    /* The managed general-purpose channel. Everything that composes its own
       prompt goes through the server-owned model configuration here. */
    if (route === "/api/model") {
      const payloadError = modelPayloadError(body);
      if (payloadError) return jsonResp({ error: payloadError }, payloadError === "empty" ? 400 : 413);
      const paid = await startPaidOperation(request, env, body, ctx, "model", "chat", requestId);
      if (paid.resp) return paid.resp;
      const modelCfg = pickKey(request, env, body.tier === "pro" ? "pro" : "flash", paid.connection);
      const { key } = modelCfg;
      if (!key) {
        await paid.finalize("", false, "application/json; charset=utf-8", "no-key");
        return jsonResp({ error: "no-key", message: "未配置模型 key" }, 401);
      }
      return proxyModel(
        { ...modelCfg, requestId, region: regionOf(request), operationId: paid.operation.operationId },
        body,
        paid.meter,
        (result, valid, reason) => paid.finalize(
          result,
          valid,
          body.stream === false ? "application/json; charset=utf-8" : "text/event-stream; charset=utf-8",
          reason,
        ),
        paid.runtime.signal,
      );
    }

    /* 兑邀请码。兑过码这个账号才发免费额度（只在 INVITE_REQUIRED 打开时才是门槛）。
       码的校验、次数、过期全在服务端——客户端能自己判就等于没有门槛。 */
    if (route === "/api/invite") {
      const user = await verifyUser(request, env);
      if (!user) return jsonResp({ error: "login" }, 401);
      if (!env.DB) return jsonResp({ error: "no-store" }, 503);
      const code = String(body.code || "").trim().toUpperCase().slice(0, 32);
      if (!code) return jsonResp({ error: "empty" }, 400);
      try {
        const had = await env.DB.prepare("SELECT code FROM invited WHERE user_id=?").bind(user.userId).first();
        if (had) return jsonResp({ ok: true, already: true });
        const row = await env.DB.prepare("SELECT code,max_uses,used,expires FROM invite_code WHERE code=?").bind(code).first();
        if (!row) return jsonResp({ error: "bad-code" }, 404);
        if (row.expires && row.expires < dayKey()) return jsonResp({ error: "expired" }, 410);
        /* 名额是在这条 UPDATE 里抢的，不是先读后写——并发下先读后写会超发。 */
        const upd = await env.DB.prepare("UPDATE invite_code SET used=used+1 WHERE code=? AND used<max_uses")
          .bind(code).run();
        if (upd.meta && upd.meta.changes === 0) return jsonResp({ error: "used-up" }, 409);
        await env.DB.prepare("INSERT OR IGNORE INTO invited (user_id,code,at) VALUES (?,?,?)")
          .bind(user.userId, code, new Date().toISOString()).run();
        /* 兑完立刻把额度发下去，别让他再等一次请求才看到余额 */
        const st = await creditState(env, user.userId);
        return jsonResp({ ok: true, balance: st ? st.balance : 0 });
      } catch (e) {
        console.log(JSON.stringify({ event: "invite_store_error", requestId, reason: String((e && e.message) || e).slice(0, 160) }));
        return jsonResp({ error: "store", requestId }, 500);
      }
    }


    if (route === "/api/pay/checkout") {
      const user = await verifyUser(request, env);
      if (!user) return jsonResp({ error: "login" }, 401);
      if (!env.DB) return jsonResp({ error: "no-store" }, 503);
      const sku = String(body.sku || "");
      if (!SKU[sku]) return jsonResp({ error: "bad-sku" }, 400);
      /* 渠道由客户端指明，但能不能开单只看服务端的配置：报上来一个没通的渠道，
         下面那两个函数都返回 null，出去的是 503，不是一个点了付不了的链接。
         没报渠道时沿用原来的行为（Creem），老客户端不必跟着改。 */
      const chName = String(body.channel || "creem");
      const channels = payChannels(env);
      if (chName !== "creem" || !channels[chName].live) {
        return jsonResp({ error: "channel-down" }, 503);
      }
      if (SKU[sku].kind === "license" && marketCountry(request, env) === "CN" && channels[chName].currency !== "CNY") {
        return jsonResp({ error: "currency-unavailable", currency: "CNY" }, 503);
      }
      let allocation;
      try {
        allocation = await createEligibleCommerceIntent(env, user, sku, chName, body);
      } catch (error) {
        console.log(JSON.stringify({ event: "checkout_intent_err", requestId, sku, channel: chName }));
        return jsonResp({ error: "checkout-unavailable", requestId }, 503);
      }
      if (!allocation.ok) {
        return jsonResp({
          error: allocation.error,
          student: allocation.student || undefined,
          entitlement: allocation.entitlement || undefined,
        }, allocation.status || 400);
      }
      const intent = allocation.intent;
      const urlOut = await creemCheckout(env, sku, user, intent);
      if (!urlOut) {
        await env.DB.prepare("DELETE FROM commerce_intent WHERE id=? AND consumed_at IS NULL").bind(intent.id).run();
        return jsonResp({ error: "channel-down" }, 503);
      }
      return jsonResp({ url: urlOut, intent_id: intent.id, sku, channel: chName });
    }

    /* 客户门户。订阅要能退，而门户链接必须由商家用 API 换，一次一个人。
       先按当前供应商订阅选渠道，再从服务端保存的订阅／订单关系取 customer id。
       不能简单取“最后一笔付款”：订阅用户后来购买另一渠道的加油包时，那会把
       “管理续费”错误地带到无关渠道。客户端始终不能传 customer id。 */
    if (route === "/api/pay/portal") {
      const user = await verifyUser(request, env);
      if (!user) return jsonResp({ error: "login" }, 401);
      if (!env.DB) return jsonResp({ error: "no-store" }, 503);
      try {
        let row = await env.DB.prepare(
          "SELECT channel,subscription_id,customer_id,status,updated_at " +
          "FROM provider_subscription WHERE user_id=? AND channel='creem' " +
          "ORDER BY CASE WHEN status IN " +
          "('active','past_due','paused','cancel_pending','scheduled_cancel','resume_pending') " +
          "THEN 0 ELSE 1 END,datetime(updated_at) DESC LIMIT 1",
        ).bind(user.userId).first();
        if (!row) {
          row = await env.DB.prepare(
            "SELECT channel,subscription_id,customer_id,status,at AS updated_at,raw " +
            "FROM payment WHERE user_id=? AND channel='creem' " +
            "AND status IN ('claimed','partial_refund') " +
            "ORDER BY CASE " +
            "WHEN (subscription_id IS NOT NULL AND trim(subscription_id)<>'') " +
            "OR sku IN ('month','annual','month_student','annual_student','legacy_month_v0') THEN 0 " +
            "WHEN sku IN ('pass','pass_student','legacy_pass_v0') THEN 1 ELSE 2 END," +
            "id DESC LIMIT 1",
          ).bind(user.userId).first();
        }
        if (!row) return jsonResp({ error: "no-order" }, 404);
        let cid = String(row.customer_id || "").trim();
        if (!cid && row.subscription_id) {
          const paymentRow = await env.DB.prepare(
            "SELECT customer_id,raw FROM payment WHERE user_id=? AND channel=? " +
            "AND subscription_id=? ORDER BY id DESC LIMIT 1",
          ).bind(user.userId, row.channel, row.subscription_id).first();
          cid = String(paymentRow?.customer_id || "").trim();
          if (!row.raw && paymentRow?.raw) row.raw = paymentRow.raw;
        }
        if (!cid && row.raw) {
          let obj = {};
          try { obj = JSON.parse(row.raw || "{}"); } catch (e) { obj = {}; }
          const o = (obj && obj.data) || (obj && obj.object) || obj;
          cid = String(
            creemPick(o, "customer.id", "customer", "customer_id", "subscription.customer.id") || "",
          ).trim();
        }
        if (!cid || cid.includes("{")) return jsonResp({ error: "no-customer" }, 409);
        const link = await creemPortal(env, cid);
        if (!link) return jsonResp({ error: "channel-down" }, 503);
        return jsonResp({ url: link, channel: row.channel });
      } catch (e) {
        console.log(JSON.stringify({ event: "portal_store_error", requestId, reason: String((e && e.message) || e).slice(0, 160) }));
        return jsonResp({ error: "store", requestId }, 500);
      }
    }

    /* 手动开通。渠道之外总有需要人来判的单子：对公转账、换渠道那几天、送人。
       走这条而不是直接往 entitlement 里插一行，是为了让它和买来的那些落在同一张表里
       ——同一个地方能看清所有开通是怎么来的。 */
    if (route === "/admin/grant") {
      const u = await verifyUser(request, env);
      if (!u) return jsonResp({ error: "login" }, 401);
      if (!isAdmin(env, u)) return jsonResp({ error: "forbidden" }, 403);
      if (!env.DB) return jsonResp({ error: "no-store" }, 503);
      const sku = String(body.sku || "");
      const target = String(body.user_id || "").trim();
      if (!SKU[sku] || !target) return jsonResp({ error: "bad-args" }, 400);
      /* 必须是标准 uuid 形状的账号 id，不能是邮箱或任意字符串。entitlement 那张表认邮箱（可以在他第一次登录前
         就把档位给出去），但 credit_balance 只认 uuid——照邮箱发额度，那笔额度会挂在
         一个谁也读不到的键上，而界面上余额还是零。宁可在这里拦住并说清楚。 */
      if (!isAccountId(target)) {
        return jsonResp({ error: "need-user-id", message: "手动开通需要有效账号 ID（UUID），不能填写邮箱或任意字符串；Credits 按 UUID 记账。" }, 400);
      }
      const note = String(body.note || "manual").slice(0, 120);
      const extId = "manual:" + note.replace(/\s+/g, "-").slice(0, 40) + ":" + Date.now();
      const units = paymentUnits(body.units == null ? 1 : body.units);
      if (units == null) {
        return jsonResp({ error: "bad-units", min: 1, max: MAX_PAYMENT_UNITS }, 400);
      }
      try {
        await recordPayment(env, { channel: "manual", extId, sku, units, amount: 0, currency: null, email: null, raw: { note, by: u.email } });
        const out = await claimPayment(env, "manual", extId, target, ctx);
        return jsonResp(out, out.ok ? 200 : 400);
      } catch (e) {
        console.log(JSON.stringify({ event: "grant_store_error", requestId, reason: String((e && e.message) || e).slice(0, 160) }));
        return jsonResp({ error: "store", requestId }, 500);
      }
    }

    /* 退款、拒付之后把额度收回来。渠道那边点了退款一般会有回调，这条是回调没来
       （或者渠道压根不回调）时的手动出口。 */
    if (route === "/admin/revoke") {
      const u = await verifyUser(request, env);
      if (!u) return jsonResp({ error: "login" }, 401);
      if (!isAdmin(env, u)) return jsonResp({ error: "forbidden" }, 403);
      if (!env.DB) return jsonResp({ error: "no-store" }, 503);
      const channel = String(body.channel || ""), extId = String(body.ext_id || "");
      if (!channel || !extId) return jsonResp({ error: "bad-args" }, 400);
      const out = await revokePayment(env, channel, [extId, "ord:" + extId, "tx:" + extId], "manual");
      return jsonResp(out, out.ok ? 200 : out.error === "invalid-units" ? 409 : 404);
    }

    /* 自己组提示词的那些事（读招聘信息、定制简历、给岗位打分、读邮件……）都走这里。
       提示词在服务端，浏览器只交材料。 */
    if (route === "/api/gen") {
      return await handleGen(request, env, body, ctx, requestId);
    }

    /* 指挥台那条对话。提示词与工具说明在服务端，工具在浏览器里跑。 */
    if (route === "/api/agent") {
      return await handleAgent(request, env, body, ctx, requestId);
    }

    /* ---- 读图（/api/vision） ------------------------------------------------
       只做一件事：把一张截图读成文字，交回给对话那一侧。

       为什么不是「带图的那一轮整轮换模型」：换模型那一轮的提示词前缀就换了主人，
       缓存必然不命中——系统提示加三十件工具说明约七千 token 要按新模型的价重付一遍。
       做成独立一步之后，主模型的前缀一个字不动，缓存照旧命中；发给读图那家的也只有
       这张图和一句话，简历正文与整段对话都不出去。

       它不需要调工具，所以「带图时工具调用会不会退化」「阿里那个端点的 Function
       Calling 在哪个地域」这两处风险在这条路上不存在。 */
    if (route === "/api/vision") {
      const image = typeof body.image === "string" ? body.image.trim() : "";
      if (!image) return jsonResp({ error: "empty" }, 400);
      /* 只收 data URL：客户端把图读成 base64 再发，服务端不去取任意网址——
         那等于给了一个可以让 worker 去访问内网地址的口子。 */
      if (!/^data:image\/(png|jpeg|webp|gif);base64,/.test(image)) return jsonResp({ error: "not-image" }, 400);
      /* 体积上限。一张界面截图几百 KB，两兆以上不是截图；base64 比原始字节大三分之一，
         这里按编码后的长度判，判的就是真正要发出去的量。 */
      if (image.length > 8 * 1024 * 1024) return jsonResp({ error: "too-big" }, 413);
      const paid = await startPaidOperation(request, env, body, ctx, "vision", "read_image", requestId);
      if (paid.resp) return paid.resp;
      const cfg = pickVision(request, env, paid.connection);
      if (!cfg.key) {
        await paid.finalize("", false, "application/json; charset=utf-8", "no-key");
        return txt("未配置模型 key", 401);
      }
      const ask = (typeof body.question === "string" ? body.question : "").trim().slice(0, 500);
      const sys =
        "你在读用户贴来的一张截图，只做一件事：把图里的内容如实转成文字，交给另一个助手继续处理。" +
        "先用一句话说清这是什么界面或什么文件，再把图里的文字按原样抄出来，保留分行与顺序。" +
        "看不清的地方写「看不清」，不要猜；图里没有的东西一个字都不要加。不要给建议，不要评价。";
      const messages = [
        { role: "system", content: sys },
        {
          role: "user",
          content: [
            { type: "text", text: ask ? "他想知道的是：" + ask : "把这张图里的内容读出来。" },
            { type: "image_url", image_url: { url: image } },
          ],
        },
      ];
      let text;
      try {
        text = await modelComplete(cfg, messages, {
          temperature: 0,
          max_tokens: 1500,
          onUsage: paid.meter,
          signal: paid.runtime.signal,
        });
      } catch (e) {
        await paid.finalize("", false, "application/json; charset=utf-8", paid.runtime.signal.aborted ? "operation-canceled" : "upstream-failed");
        /* 上游报文不回给客户端：里面可能带着我们的模型名与密钥前缀，
           而客户端那侧有一整套按 error 取话术的文案（见 lib/err-text.ts）。 */
        return jsonResp({ error: "upstream" }, 502);
      }
      if (!text.trim()) {
        await paid.finalize("", false, "application/json; charset=utf-8", "empty-read");
        return jsonResp({ error: "empty-read" }, 502);
      }
      const payload = { text, model: cfg.model };
      const committed = await paid.finalize(JSON.stringify(payload), true, "application/json; charset=utf-8", "complete");
      if (!committed) return operationPendingResponse(paid.operation.operationId);
      return jsonResp(payload);
    }

    /* ---- 扫描件简历（/api/resume-vision） -----------------------------------
       确定性 PDF / Word 解析为空或文字层损坏时才会到这里。一次最多四页，避免把整本
       作品集当简历送进模型；图片与上面的读图入口一样只接受 data URL，不抓远程网址。

       输出只允许是可复核的简历正文。任何上游错误都折成稳定错误码，供应商、模型名、
       请求体与密钥前缀不会出现在用户界面。 */
    if (route === "/api/resume-vision") {
      const rawPages = Array.isArray(body.pages) ? body.pages : [];
      if (!rawPages.length || rawPages.length > 4) return jsonResp({ error: "bad-pages" }, 400);
      const pages = [];
      let encodedBytes = 0;
      for (const raw of rawPages) {
        const page = Number(raw && raw.page);
        const image = typeof (raw && raw.image) === "string" ? raw.image.trim() : "";
        if (!Number.isSafeInteger(page) || page < 1 || page > 30) return jsonResp({ error: "bad-page" }, 400);
        if (!/^data:image\/(png|jpeg|webp);base64,/.test(image)) return jsonResp({ error: "not-image" }, 400);
        if (image.length > 6 * 1024 * 1024) return jsonResp({ error: "too-big" }, 413);
        encodedBytes += image.length;
        pages.push({ page, image });
      }
      if (encodedBytes > 14 * 1024 * 1024) return jsonResp({ error: "too-big" }, 413);
      pages.sort((a, b) => a.page - b.page);

      const paid = await startPaidOperation(request, env, body, ctx, "resume-vision", "read_image", requestId);
      if (paid.resp) return paid.resp;
      const cfg = pickVision(request, env, paid.connection);
      if (!cfg.key) {
        await paid.finalize("", false, "application/json; charset=utf-8", "no-key");
        return jsonResp({ error: "service-unconfigured" }, 503);
      }
      const fileName = typeof body.fileName === "string" ? body.fileName.trim().slice(0, 160) : "";
      const sys =
        "你在读取用户本人上传的简历扫描件。按页码顺序，把可见内容忠实转成可编辑的纯文本。" +
        "保留姓名、联系方式、公司、岗位、学校、专业、日期、数字、项目符号和小节层级；不要概括、润色、翻译或补全。" +
        "同一行左右两端的内容要放在同一行，分栏按人类阅读顺序展开。看不清的字段写[待核对]，不得猜测。" +
        "只输出简历正文，不要解释，不要使用 Markdown 代码围栏，也不要说你做了什么。";
      const content = [{ type: "text", text: fileName ? `文件名：${fileName}` : "请读取这些简历页面。" }];
      for (const page of pages) {
        content.push({ type: "text", text: `第 ${page.page} 页` });
        content.push({ type: "image_url", image_url: { url: page.image } });
      }
      let text;
      try {
        text = await modelComplete(cfg, [
          { role: "system", content: sys },
          { role: "user", content },
        ], { temperature: 0, max_tokens: 6000, onUsage: paid.meter, signal: paid.runtime.signal });
      } catch (e) {
        await paid.finalize("", false, "application/json; charset=utf-8", paid.runtime.signal.aborted ? "operation-canceled" : "upstream-failed");
        return jsonResp({ error: "upstream" }, 502);
      }
      const clean = String(text || "")
        .replace(/^```(?:text|markdown)?\s*/i, "")
        .replace(/\s*```$/, "")
        .trim();
      if (!clean) {
        await paid.finalize("", false, "application/json; charset=utf-8", "empty-read");
        return jsonResp({ error: "empty-read" }, 502);
      }
      const payload = { text: clean, pages: pages.length, reviewRequired: true };
      const committed = await paid.finalize(JSON.stringify(payload), true, "application/json; charset=utf-8", "complete");
      if (!committed) return operationPendingResponse(paid.operation.operationId);
      return jsonResp(payload);
    }

    if (route === "/api/answer") {
      const question = (body.question || "").trim();
      if (!question) return txt("empty question", 400);
      const paid = await startPaidOperation(request, env, body, ctx, "answer", "live_turn", requestId);
      if (paid.resp) return paid.resp;
      /* 实时提词先按吞吐排序。OpenRouter 的默认分流偏价格，preferred_min_throughput
         只会“偏好”快线路、不会拦住慢线路；它正是这次四十多秒空白的直接入口。
         liveProbeMs 只给隔离测试缩短时钟，生产缺省 2400ms。 */
      const modelCfg = {
        ...pickKey(request, env, "flash", paid.connection),
        reroute: true,
        liveProbeMs: env.LIVE_STREAM_PROBE_MS,
      };
      if (!modelCfg.key) {
        await paid.finalize("", false, "text/plain; charset=utf-8", "no-key");
        return txt("未配置模型 key", 401);
      }
      const messages = [{ role: "system", content: buildAnswerPrompt(body.ws || {}, body.detail || "brief") }];
      for (const h of (body.history || []).slice(-12)) {
        const c = (h && h.content || "").trim();
        if ((h.role === "user" || h.role === "assistant") && c) messages.push({ role: h.role, content: c });
      }
      messages.push({ role: "user", content: question });
      return streamModel(
        modelCfg,
        messages,
        { temperature: 0.3, max_tokens: 520 },
        paid.meter,
        (result, valid, reason) => paid.finalize(result, valid, "text/plain; charset=utf-8", reason),
        paid.runtime.signal,
      );
    }

    if (route === "/api/mock") {
      /* 出题和出报告不是一个价（8 对 20），这件事服务端自己看得见——之前一律按
         出题算，一场模拟少收了十二。 */
      const mockAction = body.stage === "report" ? "mock_report" : "mock_turn";
      const paid = await startPaidOperation(request, env, body, ctx, "mock", mockAction, requestId);
      if (paid.resp) return paid.resp;
      const modelCfg = pickKey(request, env, "pro", paid.connection);
      if (!modelCfg.key) {
        await paid.finalize("", false, "text/plain; charset=utf-8", "no-key");
        return txt("未配置模型 key", 401);
      }
      const ws = body.ws || {};
      const history = body.history || [];
      /* persona / focus 是模拟间真正展示给用户的配置。旧客户端曾把 persona 错放在
         round、把 text/voice 错放在 style；服务端的规范化函数仍兼容旧 round，
         但新契约只认 persona 与 focus。 */
      const mockConfig = {
        persona: body.persona || body.round,
        focus: body.focus,
        lang: body.lang,
        minutes: body.minutes,
      };
      let messages, max_tokens;
      if (body.stage === "report") {
        const qa = history.filter((h) => h && h.content).map((h) => (h.role === "assistant" ? "面试官：" : "候选人：") + h.content).join("\n\n");
        messages = [{ role: "system", content: buildMockCoachPrompt(ws, mockConfig) }, { role: "user", content: "完整面试记录如下，请出报告：\n\n" + qa }];
        max_tokens = 2000;
      } else {
        messages = buildMockInterviewMessages(ws, mockConfig, history);
        max_tokens = 500;
      }
      return streamModel(
        modelCfg,
        messages,
        { temperature: 0.5, max_tokens, validateOutput: body.stage === "report" ? null : isMockInterviewUtterance },
        paid.meter,
        (result, valid, reason) => paid.finalize(result, valid, "text/plain; charset=utf-8", reason),
        paid.runtime.signal,
      );
    }

    if (route === "/api/setup") {
      const company = String(body.company || "").trim();
      const role = String(body.role || "").trim();
      const jd = String(body.jd || "").trim();
      if (!company || !role || !jd) return txt("缺少 公司 / 岗位 / JD", 400);
      const paid = await startPaidOperation(request, env, body, ctx, "setup", "setup", requestId);
      if (paid.resp) return paid.resp;
      return await handleSetup(
        request,
        env,
        body,
        paid.meter,
        (result, valid, reason) => paid.finalize(result, valid, "text/plain; charset=utf-8", reason),
        paid.runtime.signal,
        paid.connection,
      );
    }

    /* 只读分享。不走 gate：这三条一次模型都不调，没有额度这件事要算，
       登录门在各自的 shareOwner 里。 */
    if (route === "/api/share") {
      return await handleShareCreate(request, env, body, url, requestId);
    }
    if (route === "/api/share/fonts") {
      return await handleShareFonts(request, env, body, requestId);
    }
    if (route === "/api/share/revoke") {
      return await handleShareRevoke(request, env, body, requestId);
    }

    return txt("not found", 404);
}


export default {
  async scheduled(controller, env, ctx) {
    return await handleScheduled(controller, env, ctx);
  },

  async fetch(request, env, ctx) {
    const cfg = loadConfig(env);
    /* 每个请求一个 id。错误响应只给这个 id，具体是哪一项能力不可用、缺哪些键
       只进日志——那是内部部署状态，把 28 条路由挨个探一遍就能重建出大半张
       诊断表，而诊断表本来是要管理员身份才看得到的。 */
    const requestId = crypto.randomUUID();
    const url = new URL(request.url);
    const route = url.pathname;
    const allow = corsOrigin(cfg, request.headers.get("Origin"));

    /* 预检也要认来源。以前这一句无条件回 204 加通配头，等于替任意来源签发了一张
       通行证，浏览器随即放行后面那一发真实请求。 */
    if (request.method === "OPTIONS") {
      if (!allow) return withCors(new Response(null, { status: 403 }), allow);
      return withCors(new Response(null, {
        status: 204,
        headers: { ...CORS, "Access-Control-Allow-Origin": allow, Vary: "Origin", "Access-Control-Max-Age": "600", ...(env.AUTH_PROVIDER === "cloudflare" ? { "Access-Control-Allow-Credentials": "true" } : {}) },
      }), allow);
    }

    if (env.AUTH_PROVIDER === "cloudflare" && (route.startsWith("/api/auth/") || route.startsWith("/api/workspace/"))) {
      if (!env.AUTH_SERVICE || !cfg.capabilities.auth.ready) return withCors(jsonResp({ error: "Authentication service unavailable" },503),allow);
      if (request.headers.has("Origin") && !allow) return withCors(jsonResp({ error: "Origin rejected" },403),allow);
      const response = await env.AUTH_SERVICE.handleRequest(request);
      const headers = new Headers(response.headers);
      if (allow) { headers.set("Access-Control-Allow-Origin",allow); headers.set("Access-Control-Allow-Credentials","true"); headers.set("Access-Control-Expose-Headers","set-auth-token, Retry-After"); }
      headers.set("Vary","Origin"); headers.set("Cache-Control","no-store");
      return withCors(new Response(response.body,{status:response.status,headers}),allow);
    }

    /* live 只回答「进程还在」，不碰任何绑定，也不校验配置——配置坏了它照样要能答，
       否则分不清「服务挂了」和「服务配错了」。 */
    if (route === "/health/live") {
      return withCors(jsonResp({ alive: true }), allow);
    }
    /* ready 校验关键绑定与配置。只回键名和布尔值，不回任何配置值：这是公开端点。 */
    if (route === "/health/ready") {
      const body = readinessBody(cfg);
      return withCors(jsonResp(body, body.ready ? 200 : 503), allow);
    }

    /* 管理员诊断。放在配置门禁**之前**：它要诊断的东西里就包括 ADMIN_EMAILS，
       漏配那一项时如果先过门禁，唯一能告诉你哪里缺什么的端点会自己 503。
       鉴权照旧，缺 ADMIN_EMAILS 时 isAdmin 恒为假，所以门是关着的。 */
    if (route === "/admin/diagnostics/config") {
      const u = await verifyUser(request, env);
      if (!u) return withCors(jsonResp({ error: "login" }, 401), allow);
      if (!isAdmin(env, u)) return withCors(jsonResp({ error: "forbidden" }, 403), allow);
      return withCors(jsonResp(diagnosticsBody(cfg)), allow);
    }

    /* 配置门禁。业务入口在花钱、写库、外呼之前先过这一关。
       按路由问它自己需要的那几项能力，不再用一个全局 cfg.ok 拦全部 /api/。
       第一版那种拦法会让模型密钥缺失把支付回调、公开岗位搜索、邀请码一起拖死——
       它们跟模型没有关系。失败范围必须是「这一项能力」。 */
    {
      const blocked = routeBlock(cfg, route);
      if (blocked && !(blocked.capability === "model" && byokAvailable(env))) {
        console.log(JSON.stringify({
          event: "config_gate_block", route, mode: cfg.mode,
          requestId, capability: blocked.capability, reason: blocked.reason, missing: blocked.missing,
        }));
        return withCors(jsonResp(configErrorBody(requestId), 503), allow);
      }
    }


    return withCors(await handleRequest(request, env, ctx, cfg, requestId), allow);
  },
};
