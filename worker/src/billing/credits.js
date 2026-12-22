// D1 metering, credit cost table, spend tracking, and credit reservation ledger.
import { dayKey, monthKey } from "../auth.js";
import { DEFAULT_BASE } from "../ai/config.js";
import {
  expireCreditLots, grantCreditLot, processDueCreditSchedules, settleReferralExperience,
} from "../commercialization/operations.js";

const asrModel = (env) => (env.ASR_MODEL || "").trim() || "qwen-audio-3.0-asr-flash-streaming";
const asrCnyPerSec = (env) => +(env.ASR_CNY_PER_SEC || 0.00033);
async function readOperation(env, userId, operationId) {
  if (!env.DB || !userId || !operationId) return null;
  return await env.DB.prepare(
    "SELECT * FROM ai_operation WHERE user_id=? AND operation_id=?",
  ).bind(userId, operationId).first();
}

async function incCall(env, userId, ep) {
  if (!env.DB) return;
  try {
    await env.DB.prepare(
      "INSERT INTO usage (user_id,day,endpoint,calls,tok_in,tok_out) VALUES (?,?,?,1,0,0) " +
      "ON CONFLICT(user_id,day,endpoint) DO UPDATE SET calls=calls+1"
    ).bind(userId, dayKey(), ep).run();
  } catch (e) {}
}
async function addTokens(env, userId, ep, tin, tout) {
  if (!env.DB || (!tin && !tout)) return;
  try {
    await env.DB.prepare(
      "INSERT INTO usage (user_id,day,endpoint,calls,tok_in,tok_out) VALUES (?,?,?,0,?,?) " +
      "ON CONFLICT(user_id,day,endpoint) DO UPDATE SET tok_in=tok_in+excluded.tok_in, tok_out=tok_out+excluded.tok_out"
    ).bind(userId, dayKey(), ep, tin | 0, tout | 0).run();
  } catch (e) {}
}

/* ===========================================================================
   全站花费封顶
   ---------------------------------------------------------------------------
   免费额度按账号发，一个账号大约值一块钱模型费。单价不高，但**没有上限**——
   一千个账号就是一千块，被脚本刷号就没有底。一人公司背不起一笔没有上限的支出。

   所以这里按月累计真实花费（按 token 单价折人民币，不是按 credits 的名义价值），
   过了 FREE_BUDGET_CNY 就：免费额度停发、免费用户暂停；已经付过钱的通行证和月度
   照常跑——他们的钱已经收了，凭什么停。

   最坏情况因此变成「每月一条固定支出」，金额由 FREE_BUDGET_CNY 定。想试水就设小，
   跑两周看真实消耗再往上调；封顶存在的意义就是让人敢开门。
   =========================================================================== */

const monthBudget = (env) => +(env.FREE_BUDGET_CNY || 50);

function modelService(base) {
  let host = "";
  try { host = new URL(base || DEFAULT_BASE).hostname.toLowerCase(); } catch (e) {}
  if (host === "openrouter.ai" || host.endsWith(".openrouter.ai")) return "openrouter";
  if (host.includes("anthropic")) return "anthropic";
  if (host.includes("deepseek")) return "deepseek";
  if (host.includes("openai")) return "openai";
  return host || "model";
}

/**
 * 记一条可拆分的上游成本。
 *
 * 粒度刻意停在 day × service × provider × model × endpoint：这已经能
 * 回答「钱花在哪」，又不需要在成本看板里多存一份用户身份或请求内容。
 */
async function addCostDaily(env, row) {
  if (!env.DB || !row || !(row.calls > 0)) return;
  try {
    await env.DB.prepare(
      "INSERT INTO upstream_cost_daily " +
      "(day,service,provider,model,endpoint,basis,unit,currency,calls,quantity,cost_native,cny) " +
      "VALUES (?,?,?,?,?,?,?,?,?,?,?,?) " +
      "ON CONFLICT(day,service,provider,model,endpoint,basis,unit,currency) DO UPDATE SET " +
      "calls=calls+excluded.calls, quantity=quantity+excluded.quantity, " +
      "cost_native=cost_native+excluded.cost_native, cny=cny+excluded.cny"
    ).bind(
      row.day || dayKey(),
      String(row.service || "unknown").slice(0, 40),
      String(row.provider || row.service || "unknown").slice(0, 80),
      String(row.model || "unknown").slice(0, 120),
      String(row.endpoint || "unknown").slice(0, 40),
      row.basis === "reported" ? "reported" : "estimated",
      String(row.unit || "request").slice(0, 24),
      row.currency === "USD" ? "USD" : "CNY",
      row.calls | 0,
      Number(row.quantity) || 0,
      Number(row.costNative) || 0,
      Number(row.cny) || 0,
    ).run();
  } catch (e) {}
}

async function addCostAttribution(env, row) {
  if (!env.DB || !row || !row.userId || !(row.calls > 0)) return;
  try {
    await env.DB.prepare(
      "INSERT INTO upstream_cost_attribution_daily " +
      "(day,user_id,endpoint,action,service,calls,credits,cny) VALUES (?,?,?,?,?,?,?,?) " +
      "ON CONFLICT(day,user_id,endpoint,action,service) DO UPDATE SET " +
      "calls=calls+excluded.calls,credits=credits+excluded.credits,cny=cny+excluded.cny",
    ).bind(
      row.day || dayKey(),
      row.userId,
      String(row.endpoint || "unknown").slice(0, 40),
      String(row.action || "unknown").slice(0, 40),
      String(row.service || "unknown").slice(0, 40),
      row.calls | 0,
      row.credits | 0,
      Number(row.cny) || 0,
    ).run();
  } catch (e) {}
}

/** 累计这一次的真实花费。每一次计量调用都记，不分档位——花的是真钱。 */
async function addSpend(env, u, endpoint, userId = "", action = "unknown", credits = 0) {
  const cny = usageCNY(u);
  const reported = typeof u.cost === "number" && u.cost >= 0;
  const service = modelService(u.base);
  const quantity = (u.prompt_tokens || 0) + (u.completion_tokens || 0);
  await Promise.all([
    cny > 0 ? addSpendCny(env, cny) : Promise.resolve(),
    addCostDaily(env, {
      service,
      provider: u.provider || service,
      model: u.model || "unknown",
      endpoint,
      basis: reported ? "reported" : "estimated",
      unit: "token",
      currency: reported ? "USD" : "CNY",
      calls: 1,
      quantity,
      costNative: reported ? u.cost : cny,
      cny,
    }),
    addCostAttribution(env, {
      userId,
      endpoint,
      action,
      service,
      calls: 1,
      credits,
      cny,
    }),
  ]);
}
/** 非 token 计价的真实支出（如按秒计费的转写）也要进同一本月度总账。 */
async function addSpendCny(env, cny) {
  if (!env.DB || !(cny > 0)) return;
  const month = monthKey();
  try {
    await env.DB.prepare(
      "INSERT INTO spend_month (month,cny,calls) VALUES (?,?,1) " +
      "ON CONFLICT(month) DO UPDATE SET cny=cny+excluded.cny, calls=calls+1"
    ).bind(month, cny).run();
    /* 自己刚花的钱立刻算进本 isolate 的缓存里。不然缓存里那份旧数会让封顶一直不生效
       ——同一个 isolate 连着服务的那些请求，读到的都是「还没花过钱」。 */
    if (spendCache.month === month) spendCache.cny += cny;
  } catch (e) {}
}

/** ASR 上游不回返逐请求账单，按实际送出的 60 秒音频与当前牌价记估算数。 */
async function addAsrMinuteSpend(env, userId = "", credits = 0) {
  const cny = 60 * asrCnyPerSec(env);
  await Promise.all([
    addSpendCny(env, cny),
    addCostDaily(env, {
      service: "dashscope",
      provider: "Alibaba Cloud",
      model: asrModel(env),
      endpoint: "listen",
      basis: "estimated",
      unit: "second",
      currency: "CNY",
      calls: 1,
      quantity: 60,
      costNative: cny,
      cny,
    }),
    addCostAttribution(env, {
      userId,
      endpoint: "listen",
      action: "listen_min",
      service: "dashscope",
      calls: 1,
      credits,
      cny,
    }),
  ]);
}

/* 每个 isolate 缓存一小会儿，只为省掉每个请求一次库读。自己花的钱是即时累进去的
   （见 addSpend），所以这个 TTL 只影响「别的 isolate 花的钱」什么时候被看见：
   最坏晚十秒。封顶是粗判断，十秒的漂移换掉每请求一次读，值。 */
let spendCache = { month: "", cny: 0, at: 0 };
const SPEND_TTL = 10_000;

async function monthSpend(env) {
  if (!env.DB) return 0;
  const month = monthKey();
  const now = Date.now();
  if (spendCache.month === month && now - spendCache.at < SPEND_TTL) return spendCache.cny;
  try {
    const row = await env.DB.prepare("SELECT cny FROM spend_month WHERE month=?").bind(month).first();
    spendCache = { month, cny: (row && row.cny) || 0, at: now };
  } catch (e) {
    /* 读不到就当没超——宁可多花一点，也不要因为一次数据库抖动把所有人挡在门外 */
    return spendCache.month === month ? spendCache.cny : 0;
  }
  return spendCache.cny;
}

/** 这个月的免费额度是不是已经烧完了 */
async function budgetGone(env) {
  const cap = monthBudget(env);
  if (!(cap > 0)) return false; // 设成 0 或负数 = 不封顶；正式环境不应这样配置
  return (await monthSpend(env)) >= cap;
}

/**
 * 这个账号买过东西没有。
 *
 * 免费封顶管的是「我们替免费用户垫了多少钱」，他自己付过的那部分不在里面，所以
 * 付过钱的人不该被封顶冻住。光看 tier 认不出来：加油包只加余额、不写档位（credits
 * 不过期，写一个带到期日的 pass 是假的），于是买过加油包的人 tier 仍然是 free，
 * 撞上封顶就会拿到 503——他付了钱、余额里有额度，却用不了。
 *
 * 只在真的撞上封顶时才查这一条，平时不走这支；payment 表上有 (user_id, id) 索引。
 */
async function hasPaid(env, userId) {
  if (!env.DB || !userId) return false;
  try {
    const row = await env.DB.prepare(
      "SELECT 1 AS ok FROM payment WHERE user_id=? AND status='claimed' LIMIT 1"
    ).bind(userId).first();
    return !!row;
  } catch (e) {
    return false; // 查不到就按没买过算，宁可少放行，不要在封顶上放水
  }
}

async function reserveCredits(env, userId, action, requestId, ref, operation) {
  const amount = Math.max(1, CREDIT_COST[action] || 1);
  if (!env.DB || !userId || !requestId) return { ok: false, error: "store", amount, balance: 0 };
  const now = new Date().toISOString();
  try {
    const billingOperationId = operation ? operation.billingOperationId : null;
    let billingAttempt = operation ? 1 : 1;
    let active = null;
    if (operation) {
      active = await env.DB.prepare(
        "SELECT request_id,state,reason,action,amount,attempt FROM credit_reservation " +
        "WHERE user_id=? AND operation_id=? ORDER BY attempt DESC LIMIT 1"
      ).bind(userId, billingOperationId).first();
      if (active?.state === "reserved") {
        /* 余额不足只拒绝当次 attempt，不能永久占住这个逻辑子步骤。用户补充额度后，
           同一 operation_id 会先由 claimOperation CAS 到更高 attempt；此处只清掉更早
           attempt 的 declined 占位，再让同一触发器重新做原子余额检查。并发的同 attempt
           仍由主键收敛为一条，已经 reserved 的组件绝不会被删，也就不会重复扣款。 */
        await env.DB.prepare(
          "DELETE FROM credit_reservation_component WHERE request_id=? AND operation_id=? " +
          "AND state='declined' AND operation_attempt<? AND EXISTS (SELECT 1 FROM ai_operation " +
          "WHERE user_id=? AND operation_id=? AND state='running' AND attempt=?)"
        ).bind(
          active.request_id, operation.operationId, operation.attempt,
          userId, operation.operationId, operation.attempt,
        ).run();
        const component = await env.DB.prepare(
          "INSERT OR IGNORE INTO credit_reservation_component " +
          "(request_id,operation_id,operation_attempt,action,amount,state,at) " +
          "SELECT ?,?,?,?,?,'pending',? WHERE EXISTS (SELECT 1 FROM ai_operation " +
          "WHERE user_id=? AND operation_id=? AND state='running' AND attempt=?) RETURNING operation_id"
        ).bind(
          active.request_id, operation.operationId, operation.attempt, action, amount, now,
          userId, operation.operationId, operation.attempt,
        ).first();
        const componentState = await env.DB.prepare(
          "SELECT state,reason FROM credit_reservation_component WHERE request_id=? " +
          "AND operation_id=?"
        ).bind(active.request_id, operation.operationId).first();
        if (!component && !componentState) return { ok: false, error: "store", amount, balance: 0 };
        if (componentState?.state !== "reserved") {
          const balanceRow = await env.DB.prepare("SELECT balance FROM credit_balance WHERE user_id=?").bind(userId).first();
          return {
            ok: false,
            error: componentState?.reason === "refund-pending" ? "refund-pending" : "credits",
            amount,
            balance: (balanceRow?.balance || 0) | 0,
          };
        }
        const topped = await env.DB.prepare(
          "SELECT amount FROM credit_reservation WHERE request_id=? AND state='reserved'"
        ).bind(active.request_id).first();
        const bound = await env.DB.prepare(
          "UPDATE ai_operation SET reservation_id=?,updated=? " +
          "WHERE user_id=? AND operation_id=? AND state='running' AND attempt=?"
        ).bind(active.request_id, now, userId, operation.operationId, operation.attempt).run();
        if (!bound.meta || bound.meta.changes !== 1) return { ok: false, error: "store", amount, balance: 0 };
        const balanceRow = await env.DB.prepare("SELECT balance FROM credit_balance WHERE user_id=?").bind(userId).first();
        return {
          ok: true,
          requestId: active.request_id,
          userId,
          action: active.action || action,
          amount: topped?.amount || ((active.amount || 0) + amount),
          balance: (balanceRow?.balance || 0) | 0,
          shared: true,
        };
      }
      if (active?.state === "settled") return { ok: false, error: "already-settled", amount, balance: 0 };
      billingAttempt = Math.max(1, (active?.attempt | 0) + 1);
    }
    const insert = operation
      ? env.DB.prepare(
          "INSERT OR IGNORE INTO credit_reservation " +
          "(request_id,user_id,action,amount,state,at,updated,reason,ref,operation_id,attempt,billing_version) " +
          "SELECT ?,?,?,?,'pending',?,?,NULL,?,?,?,2 WHERE EXISTS (SELECT 1 FROM ai_operation " +
          "WHERE user_id=? AND operation_id=? AND state='running' AND attempt=?) RETURNING request_id"
        ).bind(
          requestId, userId, action, amount, now, now, String(ref || "").slice(0, 72),
          billingOperationId, billingAttempt,
          userId, operation.operationId, operation.attempt,
        )
      : env.DB.prepare(
          "INSERT OR IGNORE INTO credit_reservation " +
          "(request_id,user_id,action,amount,state,at,updated,reason,ref,operation_id,attempt,billing_version) " +
          "VALUES (?,?,?,?,'pending',?,?,NULL,?,?,?,2) RETURNING request_id"
        ).bind(
          requestId, userId, action, amount, now, now, String(ref || "").slice(0, 72),
          billingOperationId, 1,
        );
    let inserted;
    if (operation) {
      /* D1 batch is transactional: a crash cannot leave a debited reservation
         without its owning operation. The tuple lookup also repairs an older
         unbound row without creating another reservation. */
      const bind = env.DB.prepare(
        "UPDATE ai_operation SET reservation_id=(" +
        "SELECT request_id FROM credit_reservation WHERE user_id=? AND operation_id=? AND attempt=?" +
        "),updated=? WHERE user_id=? AND operation_id=? AND state='running' AND attempt=? " +
        "AND EXISTS (SELECT 1 FROM credit_reservation WHERE user_id=? AND operation_id=? AND attempt=?)"
      ).bind(
        userId, billingOperationId, billingAttempt,
        now, userId, operation.operationId, operation.attempt,
        userId, billingOperationId, billingAttempt,
      );
      await env.DB.batch([insert, bind]);
      inserted = await env.DB.prepare(
        "SELECT request_id FROM credit_reservation WHERE user_id=? AND operation_id=? AND attempt=?"
      ).bind(userId, billingOperationId, billingAttempt).first();
      const owner = await readOperation(env, userId, operation.operationId);
      if (!inserted || !owner || owner.reservation_id !== inserted.request_id) {
        return { ok: false, error: "store", amount, balance: 0 };
      }
    } else {
      inserted = await insert.first();
      if (!inserted) return { ok: false, error: "duplicate", amount, balance: 0 };
    }
    requestId = inserted.request_id;
    /* A visible retry reopens the same parent after the prior reservation was released. Valid
       completed model children and browser receipts are not rerun; reserve their server-owned
       published prices on the replacement reservation before allowing the new model call. */
    if (operation?.parentKind && active && active.state !== "reserved") {
      const completed = await env.DB.prepare(
        "SELECT operation_id,attempt,action FROM ai_operation " +
        "WHERE user_id=? AND billing_operation_id=? AND operation_id<>? " +
        "AND state='completed' AND result_valid=1 AND billing_action='hold' ORDER BY created,operation_id"
      ).bind(userId, billingOperationId, operation.operationId).all();
      const prior = (completed.results || []).flatMap((row) => {
        const priorAmount = Math.max(1, CREDIT_COST[row.action] || 1);
        return [{ ...row, amount: priorAmount }];
      });
      if (prior.length) {
        await env.DB.batch(prior.map((row) => env.DB.prepare(
          "INSERT OR IGNORE INTO credit_reservation_component " +
          "(request_id,operation_id,operation_attempt,action,amount,state,at) " +
          "VALUES (?,?,?,?,?,'pending',?)"
        ).bind(requestId, row.operation_id, row.attempt, row.action, row.amount, now)));
        const declined = await env.DB.prepare(
          "SELECT COUNT(*) AS n FROM credit_reservation_component WHERE request_id=? AND state='declined'"
        ).bind(requestId).first();
        if ((declined?.n | 0) > 0) {
          await releaseReservation(env, { requestId, userId }, "retry-insufficient");
          const balanceRow = await env.DB.prepare("SELECT balance FROM credit_balance WHERE user_id=?").bind(userId).first();
          return {
            ok: false,
            error: "credits",
            amount: amount + prior.reduce((sum, row) => sum + row.amount, 0),
            balance: (balanceRow?.balance || 0) | 0,
          };
        }
      }
    }
    const row = await env.DB.prepare(
      "SELECT r.state,r.reason,b.balance FROM credit_reservation r " +
      "LEFT JOIN credit_balance b ON b.user_id=r.user_id WHERE r.request_id=?"
    ).bind(requestId).first();
    const balance = (row && row.balance) | 0;
    if (!row || row.state !== "reserved") {
      return row && row.state === "declined"
        ? { ok: false, error: row.reason === "refund-pending" ? "refund-pending" : "credits", amount, balance }
        : { ok: false, error: "store", amount, balance };
    }
    return { ok: true, requestId, userId, action, amount, balance };
  } catch (e) {
    return { ok: false, error: "store", amount, balance: 0 };
  }
}

async function reservationSummaryAction(env, requestId) {
  const summary = await env.DB.prepare(
    "SELECT r.action,r.operation_id,p.kind FROM credit_reservation r " +
    "LEFT JOIN ai_user_operation p ON p.user_id=r.user_id AND p.user_operation_id=r.operation_id " +
    "WHERE r.request_id=?"
  ).bind(requestId).first();
  const components = await env.DB.prepare(
    "SELECT action FROM credit_reservation_component WHERE request_id=? AND state='reserved' " +
    "ORDER BY at,operation_id,operation_attempt"
  ).bind(requestId).all();
  const componentActions = (components.results || []).map((row) => row.action);
  let summaryAction = summary?.action || "chat";
  if (summary?.kind === "jd") summaryAction = "setup";
  else if (summary?.kind === "resume_vision") summaryAction = "resume_vision";
  else if (summary?.kind === "live") summaryAction = "live_turn";
  else if (summary?.kind === "agent") {
    summaryAction = componentActions.includes("read_image")
      ? "image"
      : componentActions.includes("chat_tools") || componentActions.length > 1
        ? "chat_tools"
        : componentActions[0] || "chat";
  } else if (summary?.kind === "job" && componentActions.length) {
    summaryAction = componentActions.at(-1);
  }
  return summaryAction;
}

async function settleReservation(env, reservation, reason) {
  if (!env.DB || !reservation || !reservation.requestId) return false;
  const now = new Date().toISOString();
  const summaryAction = await reservationSummaryAction(env, reservation.requestId);
  const settled = await env.DB.prepare(
    "UPDATE credit_reservation SET state='settled',action=?,updated=?,reason=? WHERE request_id=? AND state='reserved'"
  ).bind(summaryAction, now, String(reason || "success").slice(0, 80), reservation.requestId).run();
  const state = await env.DB.prepare("SELECT state FROM credit_reservation WHERE request_id=?")
    .bind(reservation.requestId).first();
  if (!state || state.state !== "settled") throw new Error("credit settlement did not reach settled");
  if (settled.meta && settled.meta.changes === 1 && reservation.userId) {
    await settleReferralExperience(env, reservation.userId, now);
  }
  return true;
}

/** 只有还没向用户交付任何内容的失败才返还；状态抢占让重复异常回调最多返一次。 */
async function releaseReservation(env, reservation, reason) {
  if (!env.DB || !reservation || !reservation.requestId) return false;
  const now = new Date().toISOString();
  await env.DB.prepare(
    "UPDATE credit_reservation SET state=\'released\',updated=?,reason=? " +
    "WHERE request_id=? AND state=\'reserved\'"
  ).bind(now, String(reason || "failed").slice(0, 80), reservation.requestId).run();
  const state = await env.DB.prepare("SELECT state FROM credit_reservation WHERE request_id=?")
    .bind(reservation.requestId).first();
  if (!state || (state.state !== "released" && state.state !== "declined")) {
    throw new Error("credit release did not reach released");
  }
  return true;
}

/**
 * WebSocket 升级请求的来源校验。
 *
 * 普通 CORS 管不到 WebSocket：浏览器对 WebSocket 不做预检，也不看
 * Access-Control-Allow-Origin，所以 withCors 那一层对 101 响应直接放过。
 * 意思是恶意网页可以直接 new WebSocket("wss://greenroom-api.../api/transcribe")，
 * 连接会建起来，然后走首帧鉴权。首帧要 token 挡住了越权，但连接本身、
 * WebSocketPair、以及首帧之前的一切都已经发生了。
 *
 * 所以托管形态在建 WebSocketPair 与任何 ASR 外呼之前先认 Origin：
 * 必须在白名单里。缺 Origin 也拒——浏览器发起的 WebSocket 一定带 Origin，
 * 不带的只可能是非浏览器客户端，而这条通道只服务浏览器。
 *
 * production 与 staging 使用同一条规则，不存在测试或本机来源特例。
 */

/* ===========================================================================
   credits
   ---------------------------------------------------------------------------
   The price of every action lives here, on the server. Routes and registered
   tasks choose the action; client-supplied action labels never set the price.

   Three rules from the pricing plan, implemented rather than documented:
   · only a contract-valid terminal result settles; partial or failed delivery releases
   · repeated identical calls cost nothing — the agent loop short-circuits
     them client-side before they become a request
   · unlimited entitlements still record usage, but do not deduct credits
   =========================================================================== */

/*
 * Server-owned base prices for individual model steps. A registered composite
 * operation reserves each allowed step against one server-side parent and settles
 * the accumulated amount once all expected steps have produced valid results.
 * Standalone operations settle their own step. The client never supplies a price.
 */
const CREDIT_COST = {
  chat: 1,          // one conversation turn, no tools
  read_image: 1,    // reading one pasted screenshot (the cheap part; the turn itself still pays chat_tools)
  chat_tools: 5,    // one further round, i.e. the model came back for tool results
  score: 2,         // one batch of job-match scoring
  mail: 5,          // one batch of interview-mail reading
  stories: 5,       // pulling story cards out of a resume
  diagnose: 5,      // resume check
  live_turn: 3,     // one live prompt (a 45-minute interview runs ~90 of these)
  listen_min: 4,    // one started minute of live transcription audio (hosted ASR)
  mock_turn: 8,     // one mock interview question
  setup: 10,        // build / re-assess one opportunity
  prep: 5,          // 预测题与调研：点开那两块时才跑，不点不扣
  apply_step: 4,    // one pass of the auto-apply loop (read the page, decide the next moves)
  translate: 15,    // whole-document zh↔en
  mock_report: 20,  // the coach report that closes a mock
  tailor: 25,       // one tailored resume
};
// One credit is worth this much model spend (CNY). Used only for the anti-gaming
// floor below, never shown to the user.
const CREDIT_CNY = 0.004;
/*
 * How far a call may run past its listed price before the floor bites.
 *
 * This slack is not generosity, it is what keeps the published price table true.
 * Chat is deliberately priced under cost — "聊天要便宜到无感" — so a perfectly
 * ordinary turn (about 5,900 in / 600 out) already costs ~1.8 credits' worth of
 * tokens. Without slack the floor would quietly charge 2 for the action the
 * pricing page advertises at 1, and the one thing this whole design is selling
 * is that the number on the page is the number you pay.
 *
 * At 4×, a normal turn charges the listed 1, while a call that claims to be
 * `chat` and then burns a hundred thousand tokens still gets billed for what it
 * actually was. Catching abuse and honouring the price list are both satisfied;
 * only the narrow band between them is given away, and that band is cheap.
 */
const FLOOR_SLACK = 4;
/* 模型牌价（DeepSeek 官方 V4.1 Flash 高峰牌价折成 CNY/token）。
   上游实报 usage.cost 时优先采用实报值，否则按以下牌价结合缓存命中折算；
   同时也是 check-credits.mjs 校验「下限不盖标价」的依据。Keep in step with the pricing plan. */
const FX_CNY_PER_USD = 7.2;
/* DeepSeek 官方 deepseek-flash 高峰牌价：输入缓存未命中 $0.30/1M，缓存命中 $0.006/1M，
   输出 $1.20/1M；按高峰价保守估算（闲时为高峰价的 50%）。
   旧 Pro 价格仅保留供显式覆盖到 Pro 模型时兜底。 */
const TOK_IN_CNY = 0.3 * FX_CNY_PER_USD / 1e6;       // deepseek-flash cache miss
const TOK_IN_CACHE_HIT_CNY = 0.006 * FX_CNY_PER_USD / 1e6; // deepseek-flash cache hit
const TOK_OUT_CNY = 1.2 * FX_CNY_PER_USD / 1e6;
const TOK_IN_CNY_PRO = 1.32 * FX_CNY_PER_USD / 1e6;  // legacy explicit Pro override
const TOK_OUT_CNY_PRO = 3.96 * FX_CNY_PER_USD / 1e6;

/* 这一次调用花了多少钱（CNY）。上游直接实报 cost（USD）时优先采用实报值；
   DeepSeek 官方直连按 prompt_cache_hit_tokens / 缓存未命中与输出 token 折算，
   认不出档位按 flash 兜底。 */
function usageCNY(u) {
  if (!u) return 0;
  /* cost=0 也是上游实报（例如命中免费响应缓存），不能再用 token 牌价重算成付费。 */
  if (typeof u.cost === "number" && u.cost >= 0) return u.cost * FX_CNY_PER_USD;
  const pro = /pro/.test(String(u.model || ""));
  const promptTokens = Math.max(0, Number(u.prompt_tokens) || 0);
  const completionTokens = Math.max(0, Number(u.completion_tokens) || 0);
  if (pro) return promptTokens * TOK_IN_CNY_PRO + completionTokens * TOK_OUT_CNY_PRO;
  const rawHit = u.prompt_cache_hit_tokens ?? u.prompt_tokens_details?.cached_tokens;
  const cacheHit = Math.min(promptTokens, Math.max(0, Number(rawHit) || 0));
  const cacheMiss = Math.max(0, promptTokens - cacheHit);
  return cacheMiss * TOK_IN_CNY + cacheHit * TOK_IN_CACHE_HIT_CNY + completionTokens * TOK_OUT_CNY;
}

/* The free allowance is deliberately in vars, not in code: the numbers below are
   reverse-engineered from "enough to walk the whole product once", and the real
   ones can only come from a week of actual usage. Retuning them should not need
   a deploy. */
const grantNew = (env) => +(env.TRIAL_CREDITS || env.FREE_GRANT_NEW || 300);
const grantMonth = (env) => +(env.FREE_GRANT_MONTH || 0);
const trialDays = (env) => Math.max(1, Math.min(30, +(env.TRIAL_DAYS || 14) || 14));

/**
 * Read the balance, applying the free grant the first time we see this user and
 * the monthly top-up the first time we see them in a new month. Both writes are
 * idempotent via `granted` (YYYY-MM), so concurrent requests cannot double-grant.
 */
/**
 * 免费额度发不发。
 *
 * 要求邀请码时（INVITE_REQUIRED），没兑过码的账号照样能注册、能登录、能看示例，
 * 只是不发额度。挡的是刷号——注册再容易，拿不到额度就没有可刷的东西。
 * 默认不要求，所以这一句在常态下不查库。
 */
async function mayGrant(env, userId) {
  if (!/^(1|true|yes|on)$/i.test(String(env.INVITE_REQUIRED || ""))) return true;
  if (!env.DB) return false;
  try {
    const row = await env.DB.prepare("SELECT user_id FROM invited WHERE user_id=?").bind(userId).first();
    return !!row;
  } catch (e) {
    return false; // 查不到就不发。宁可少发一笔，不要在封顶这件事上放水
  }
}

async function creditState(env, userId, opts = {}) {
  if (!env.DB) return null;
  const now = new Date().toISOString();
  try {
    await expireCreditLots(env, userId, now);
    let row = await env.DB.prepare("SELECT balance,granted FROM credit_balance WHERE user_id=?")
      .bind(userId).first();
    if (!row) {
      await env.DB.prepare(
        "INSERT OR IGNORE INTO credit_balance (user_id,balance,granted,updated) VALUES (?,0,NULL,?)",
      ).bind(userId, now).run();
      row = await env.DB.prepare("SELECT balance,granted FROM credit_balance WHERE user_id=?")
        .bind(userId).first();
    }
    /* 欢迎体验只发一次、有效 14 天。额度批次的唯一 source_ref 承担并发幂等；
       credit_balance.granted 只保留“是否处理过”的兼容标记，不再代表每月补额。 */
    if (row && row.granted == null && !opts.frozen && grantNew(env) > 0 && (await mayGrant(env, userId))) {
      await grantCreditLot(env, {
        userId,
        source: "trial",
        sourceRef: "welcome:v1",
        credits: grantNew(env),
        ttlDays: trialDays(env),
        at: now,
      });
      await env.DB.prepare(
        "UPDATE credit_balance SET granted='welcome-v1',updated=? WHERE user_id=? AND granted IS NULL",
      ).bind(now, userId).run();
    }
    /* V1 不再给所有免费账号永久月补；变量只为旧部署兼容，必须显式设为正数才启用。 */
    if (grantMonth(env) > 0) {
      const month = monthKey();
      await grantCreditLot(env, {
        userId,
        source: "legacy-monthly",
        sourceRef: `legacy-monthly:${month}`,
        credits: grantMonth(env),
        ttlDays: 31,
        at: now,
      });
    }
    const fresh = await env.DB.prepare("SELECT balance,granted FROM credit_balance WHERE user_id=?")
      .bind(userId).first();
    const expiry = await env.DB.prepare(
      "SELECT MIN(expires_at) AS next_expiry FROM credit_lot " +
      "WHERE user_id=? AND remaining>0 AND expires_at IS NOT NULL",
    ).bind(userId).first();
    return {
      balance: (fresh && fresh.balance) | 0,
      granted: fresh && fresh.granted,
      nextExpiry: (expiry && expiry.next_expiry) || null,
    };
  } catch (e) { return null; }
}

/** Route-owned prices for endpoints that do not carry a registered task. */
const EP_ACTION = { answer: "live_turn", mock: "mock_turn", setup: "setup" };

/** 计价动作只由服务端路由/任务决定；客户端头不再参与定价。 */
function reqAction(req, ep) {
  void req;
  return EP_ACTION[ep] || "chat";
}


export {
  CREDIT_COST, CREDIT_CNY, FLOOR_SLACK, FX_CNY_PER_USD,
  TOK_IN_CNY, TOK_OUT_CNY, TOK_IN_CNY_PRO, TOK_OUT_CNY_PRO,
  EP_ACTION, reqAction, usageCNY, mayGrant, creditState, hasPaid,
  grantNew, trialDays, monthBudget, asrModel, asrCnyPerSec,
  incCall, addTokens, modelService, addCostDaily, addCostAttribution,
  addSpend, addSpendCny, addAsrMinuteSpend, monthSpend, budgetGone,
  reserveCredits, reservationSummaryAction, settleReservation, releaseReservation,
};
