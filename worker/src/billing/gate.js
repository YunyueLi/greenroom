// Auth + credit quota gate, usage recorder, and paid operation orchestration.
import { jsonResp } from "../http.js";
import { dayKey, verifyUser } from "../auth.js";
import { capabilityBlock, loadConfig } from "../config/load.js";
import { configErrorBody } from "../config/errors.js";
import { resolveByokConnection } from "../byok.js";
import { bindModelOperation } from "../model-operation.js";
import { createShortfallToken, settleReferralExperience } from "../commercialization/operations.js";
import {
  CREDIT_COST, reqAction, creditState, budgetGone, hasPaid,
  incCall, addTokens, addSpend, reserveCredits, settleReservation, releaseReservation,
} from "./credits.js";
import {
  OPERATION_ID_RE, claimOperation, abandonOperation, finalizeOperation,
  registerOperationAbort, authoritativeBillingMode,
} from "../operations/index.js";

// One round-trip auth + quota check. Returns {resp} to short-circuit, or a metered user.
/**
 * 登录、额度、计费三件事的入口。
 *
 * `forcedAct` 是服务端自己定的计价动作，给 /api/gen、/api/mock 这类「服务端知道
 * 这一次在做什么」的路用。不传时也只按服务端路由表定价；客户端声明不参与计费，
 * 否则它可以挑一个便宜动作少付额度。
 */
async function gate(req, env, ep, ctx, forcedAct, reqId) {
  const user = await verifyUser(req, env);
  if (!user) return { resp: jsonResp({ error: "login", message: "请登录后使用托管服务" }, 401) };
  return await gateUser(user, env, ep, ctx, forcedAct || reqAction(req, ep), reqId);
}


async function gateUser(user, env, ep, ctx, act, reqId, operation, connection = null) {
  /* 托管形态缺 DB 属于配置错误。此时放行等于免费送模型调用。 */
  if (!env.DB) {
    return { resp: jsonResp({ error: "service-unconfigured", message: "服务端存储未就绪" }, 503), err: "no-store" };
  }
  if (connection) {
    if (operation && operation.billingOperationId !== operation.operationId) {
      await env.DB.prepare(
        "UPDATE ai_user_operation SET billing_exempt=1,updated=? " +
        "WHERE user_id=? AND user_operation_id=? AND state='running'",
      ).bind(new Date().toISOString(), user.userId, operation.billingOperationId).run();
    }
    ctx.waitUntil(incCall(env, user.userId, ep));
    return { user, meter: true, charge: false, byok: true, act, operation };
  }
  const day = dayKey();
  let tier = "free";
  try {
    const rows = await env.DB.prepare("SELECT tier,expires FROM entitlement WHERE user_id=? OR user_id=?")
      .bind(user.userId, user.email || "").all();
    // entitlement may be keyed by user_id (uuid) OR by email — the latter lets you grant a tier
    // before a user's first login (email comes from the signature-verified JWT, so it can't be forged).
    const _erows = (rows.results || []).filter((r) => !r.expires || r.expires >= day);
    if (_erows.some((r) => r.tier === "unlimited")) tier = "unlimited";      // owner / comp — never charged
    else if (_erows.some((r) => r.tier === "annual")) tier = "annual";
    else if (_erows.some((r) => r.tier === "pass")) tier = "pass";
    else if (_erows.some((r) => r.tier === "month")) tier = "month";
  } catch (e) {}
  ctx.waitUntil(incCall(env, user.userId, ep));
  if (tier === "unlimited") {
    if (operation && operation.billingOperationId !== operation.operationId) {
      await env.DB.prepare(
        "UPDATE ai_user_operation SET billing_exempt=1,updated=? " +
        "WHERE user_id=? AND user_operation_id=? AND state='running'"
      ).bind(new Date().toISOString(), user.userId, operation.billingOperationId).run();
    }
    return { user, tier, meter: true, charge: false };
  }

  /* Credits replaced the old per-endpoint call caps. The caps counted calls, which
     could not express that one tailored resume is worth twenty-five chat turns —
     and a user who had spent their `mock` allowance still had a full `answer`
     allowance sitting there unusable. One balance, one number to explain. */
  /* 免费这一档的成本封顶。烧完了就停发新额度、也不再接免费用户的活。
     通行证和月度在上面按 tier 走掉了；加油包不写档位（credits 不过期，写一个带
     到期日的 pass 是假的），所以买过加油包的人 tier 还是 free——必须另外认一下他
     付过钱，否则他会拿着买来的额度被封顶挡在外面。 */
  const frozen = tier === "free" && (await budgetGone(env)) && !(await hasPaid(env, user.userId));
  const st = await creditState(env, user.userId, { frozen });
  const bal = st ? st.balance : 0;
  /* 到顶就停，手上还有余额也停。这一条是关于**我们这个月掏多少钱**的，不是关于他
     的余额——余额一个都不清，下个月照样能用。要是「有余额就还能烧」，那已经发出去
     的额度加起来就是这个月真实的上限，封顶等于没封。 */
  if (frozen) {
    return { resp: jsonResp({ error: "budget", tier, balance: bal }, 503), err: "budget" };
  }
  /* 读不到余额就不放行。
     creditState 在 D1 报错时返回 null（它的 catch 吞掉一切），而这里原本写的是
     `if (st && bal <= 0)`——st 为 null 时整段判断被跳过，请求照样进模型。也就是说
     云数据库抖一下，那个窗口里所有账号都是免费的，包括余额为零的账号。这条不需要
     攻击者，正常的服务波动就会触发。宁可这一次报错，不要静默免费。 */
  if (!st) {
    return { resp: jsonResp({ error: "credits-unavailable", message: "Credits 余额暂时无法读取，请稍后重试" }, 503), err: "no-credit-state" };
  }
  if (bal <= 0) {
    const need = CREDIT_COST[act] || 1;
    const shortfallToken = await createShortfallToken(env, { userId: user.userId, action: act, need, balance: bal });
    return {
      resp: jsonResp({
        error: "credits",
        action: act,
        need,
        balance: bal,
        shortfall: Math.max(0, need - bal),
        shortfall_token: shortfallToken,
        tier,
      }, 402),
      err: "no-credits",
    };
  }
  const reservation = await reserveCredits(env, user.userId, act, reqId, ep, operation);
  if (!reservation.ok) {
    if (reservation.error === "refund-pending") {
      return {
        resp: jsonResp({
          error: "refund-pending",
          message: "退款处理期间，相关 Credits 已暂时锁定；退款结果确认后将自动恢复或完成撤销。",
          balance: reservation.balance,
          tier,
        }, 409),
        err: "refund-pending",
      };
    }
    if (reservation.error === "credits") {
      const shortfallToken = await createShortfallToken(env, {
        userId: user.userId,
        action: act,
        need: reservation.amount,
        balance: reservation.balance,
      });
      return {
        resp: jsonResp({
          error: "credits",
          action: act,
          need: reservation.amount,
          balance: reservation.balance,
          shortfall: Math.max(0, reservation.amount - reservation.balance),
          shortfall_token: shortfallToken,
          tier,
        }, 402),
        err: "no-credits",
      };
    }
    if (reservation.error === "duplicate") {
      return { resp: jsonResp({ error: "duplicate-request", requestId: reqId }, 409), err: "duplicate-request" };
    }
    return {
      resp: jsonResp({ error: "credits-unavailable", message: "Credits 暂时无法预留，请稍后重试" }, 503),
      err: "no-credit-state",
    };
  }
  return { user, tier, meter: true, charge: true, act, balance: reservation.balance, reservation, operation };
}
/*
 * Wrap a gate result into a per-call usage recorder (or null when not metering).
 * The fixed server-owned price has already been reserved before this exists.
 * Only a contract-valid terminal response settles it. Usage frames and partial
 * delivery are evidence of cost, not evidence that the user received a valid result.
 */
function usageRecorder(g, env, ep, ctx) {
  if (!g.meter || !g.user) return null;
  let finalized = false;
  let recorded = false;
  let usage = null;
  let billingWork = Promise.resolve();
  let telemetryWork = Promise.resolve();
  let finishLifecycle = null;
  let lifecycleClosed = false;
  const lifecycle = new Promise((resolve) => { finishLifecycle = resolve; });

  /* 流式响应返回 headers 后，pull/cancel 才会继续跑。那时再第一次调用 waitUntil 已经
     过了请求事件的登记窗口，生产上会出现「答案空了，预留却永远停在 reserved」。
     生命周期必须在 handler 返回 Response 之前登记；后续数据库动作全部串到这根已
     登记的 Promise 上。 */
  if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(lifecycle);
  const observe = (work, lane) => {
    void work.catch((e) => {
      console.log(JSON.stringify({
        event: "usage_finalize_error",
        endpoint: ep,
        lane,
        reason: String((e && e.message) || e).slice(0, 160),
      }));
    });
  };
  const bill = (job) => {
    billingWork = billingWork.then(job);
    observe(billingWork, "billing");
    return billingWork;
  };
  const telemetry = (job) => {
    telemetryWork = telemetryWork.then(job);
    observe(telemetryWork, "telemetry");
    return telemetryWork;
  };
  const closeLifecycle = () => {
    if (lifecycleClosed) return;
    lifecycleClosed = true;
    Promise.allSettled([billingWork, telemetryWork]).then(() => finishLifecycle && finishLifecycle());
  };
  const record = (u) => {
    if (!u) return;
    /* Anthropic 直连会先上报输入 token、收尾再上报输出。先合并，收尾时只落一笔，
       避免把同一请求的花费与调用数重复记账。 */
    usage = {
      ...(usage || {}),
      ...u,
      prompt_tokens: Math.max((usage && usage.prompt_tokens) || 0, u.prompt_tokens || 0),
      completion_tokens: Math.max((usage && usage.completion_tokens) || 0, u.completion_tokens || 0),
    };
  };
  const flush = () => {
    if (recorded || !usage) return;
    recorded = true;
    telemetry(() => addTokens(env, g.user.userId, ep, usage.prompt_tokens || 0, usage.completion_tokens || 0));
    // Provider charges made with a user's key do not belong in platform spend.
    if (!g.byok) telemetry(() => addSpend(
      env,
      usage,
      ep,
      g.user.userId,
      g.act || ep,
      (g.reservation && g.reservation.amount) || 0,
    ));
  };
  record.success = (reason = "success") => {
    flush();
    if (!finalized && g.reservation) {
      finalized = true;
      bill(() => settleReservation(env, g.reservation, reason));
    }
    closeLifecycle();
    return billingWork;
  };
  record.failure = (reason = "upstream-failed") => {
    flush();
    if (!finalized && g.reservation) {
      finalized = true;
      bill(() => releaseReservation(env, g.reservation, reason));
    }
    closeLifecycle();
    return billingWork;
  };
  record.intermediate = () => {
    flush();
    closeLifecycle();
    return telemetryWork;
  };
  record.abandoned = () => {
    flush();
    closeLifecycle();
    return telemetryWork;
  };
  return record;
}

/** 所有会真实调用收费模型的 HTTP 入口都先经过这一条。路由只负责校验自己的输入，
 * 操作抢占、父操作预留、取消信号、结果持久化和结算顺序不得再各写一份。 */
function modelConnectionError(error, requestId) {
  if (error && typeof error.code === "string" && Number.isInteger(error.status)) {
    return jsonResp({ error: error.code, message: error.message }, error.status);
  }
  console.log(JSON.stringify({ event: "model_connection_unavailable", requestId }));
  return jsonResp({ error: "byok-unavailable", message: "模型连接暂时无法读取，请稍后重试。" }, 503);
}

const MODEL_ENDPOINTS = new Set(["ping", "model", "gen", "agent", "vision", "resume-vision", "answer", "mock", "setup"]);

async function startPaidOperationForUser(request, env, body, ctx, endpoint, action, requestId, user) {
  let connection = null;
  if (MODEL_ENDPOINTS.has(endpoint)) {
    try {
      connection = await resolveByokConnection(env, user.userId);
      if (!connection && capabilityBlock(loadConfig(env), "model")) {
        return { resp: jsonResp(configErrorBody(requestId), 503) };
      }
      const operationId = String(request.headers.get("X-Greenroom-Operation-Id") || "").trim();
      const billingId = String(request.headers.get("X-Greenroom-User-Operation-Id") || operationId).trim();
      if (OPERATION_ID_RE.test(operationId) && OPERATION_ID_RE.test(billingId)) {
        await bindModelOperation(env, user.userId, billingId, connection);
      }
    } catch (error) {
      return { resp: modelConnectionError(error, requestId) };
    }
  }
  const operation = await claimOperation(request, env, user, endpoint, action, body);
  if (operation.resp) return operation;
  const gated = await gateUser(user, env, endpoint, ctx, action, requestId, operation, connection);
  if (gated.resp) {
    await abandonOperation(env, user.userId, operation, "gate-rejected");
    return { resp: gated.resp };
  }
  const runtime = registerOperationAbort(env, user.userId, operation.operationId);
  const meter = usageRecorder(gated, env, endpoint, ctx);
  let closed = false;
  const finalize = async (result, valid, contentType, reason, billingMode) => {
    try {
      const requestedMode = billingMode || (valid ? "settle" : "release");
      const ownedMode = await authoritativeBillingMode(
        env,
        user.userId,
        operation,
        endpoint,
        action,
        body,
        requestedMode,
      );
      const finalized = await finalizeOperation(
        env,
        user.userId,
        operation,
        result,
        valid,
        contentType,
        meter,
        gated.reservation || null,
        reason,
        ownedMode,
      );
      return finalized;
    } catch (error) {
      /* finalizeOperation 可能已把结果推进 settling，随后在账务 batch 失败。usageRecorder
         的生命周期必须无论如何收口，否则 waitUntil 会永久悬挂并让整个请求被运行时判定
         为 hung；账务事实由 settling + 恢复器继续处理，不能在这里补做第二次上游调用。 */
      if (meter?.abandoned) {
        try {
          await meter.abandoned();
        } catch (meterError) {
          console.log(JSON.stringify({
            event: "usage_lifecycle_close_error",
            endpoint,
            reason: String((meterError && meterError.message) || meterError).slice(0, 160),
          }));
        }
      }
      throw error;
    } finally {
      if (!closed) {
        closed = true;
        runtime.done();
      }
    }
  };
  return { user, operation, gated, runtime, meter, finalize, connection };
}

async function startPaidOperation(request, env, body, ctx, endpoint, action, requestId) {
  const user = await verifyUser(request, env);
  if (!user) return { resp: jsonResp({ error: "login", message: "请登录后使用托管服务" }, 401) };
  return await startPaidOperationForUser(request, env, body, ctx, endpoint, action, requestId, user);
}


export {
  MODEL_ENDPOINTS, gate, gateUser, usageRecorder, modelConnectionError,
  startPaidOperationForUser, startPaidOperation,
};
