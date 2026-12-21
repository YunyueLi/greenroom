// AI operation lifecycle, idempotency replay, cancellation, tool receipt leases, and recovery.
import { toHex as hex } from "../../../shared/runtime.js";
import { ENC, jsonResp } from "../http.js";
import { resolveByokConnection } from "../byok.js";
import { bindModelOperation } from "../model-operation.js";
import { settleReferralExperience } from "../commercialization/operations.js";
import { settleReservation, releaseReservation, reservationSummaryAction } from "../billing/credits.js";

const OPERATION_ID_RE = /^[A-Za-z0-9][A-Za-z0-9:._-]{0,159}$/;
const OPERATION_REPLAY_MS = 24 * 60 * 60 * 1000;
const OPERATION_RECORD_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const TOOL_RECEIPT_LEASE_MS = 15_000;
const TEXT_OPERATION_DONE = "\n\u001eGR_OPERATION_DONE\n";
const UNCERTAIN_TOOL_SUMMARY = JSON.stringify({ v: 1, outcome: "uncertain", missed: true });

function registerOperationAbort(env, userId, operationId) {
  const controller = new AbortController();
  let closed = false;
  /* Workers 不能从另一个请求事件直接操作本请求的 fetch signal。取消端点只做
     D1 CAS；原请求在自己的事件上下文里短轮询该持久事实并中止上游。250ms 只决定
     多快停，不参与终态正确性，后者完全由 D1 状态条件保证。 */
  void (async () => {
    while (!closed && !controller.signal.aborted) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      if (closed) return;
      let row;
      try {
        row = await readOperation(env, userId, operationId);
      } catch (error) {
        console.log(JSON.stringify({
          event: "operation_cancel_poll_pending",
          operation: operationId,
          reason: String((error && error.message) || error).slice(0, 120),
        }));
        continue;
      }
      if (row?.state === "canceled") {
        controller.abort(new DOMException("canceled", "AbortError"));
        return;
      }
      if (!row) continue;
      if (row.state === "completed" || row.state === "failed") return;
    }
  })();
  return {
    signal: controller.signal,
    done() {
      closed = true;
    },
  };
}

async function requestHash(endpoint, action, body) {
  const bytes = new TextEncoder().encode(JSON.stringify({ endpoint, action, body }));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((v) => v.toString(16).padStart(2, "0")).join("");
}

async function contentHash(value) {
  if (value == null || value === "") return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(value)));
  return [...new Uint8Array(digest)].map((v) => v.toString(16).padStart(2, "0")).join("");
}

/** Fixed-shape metadata only. Never place model text, tool names, arguments or file names here. */
async function operationResultSummary(endpoint, result, valid) {
  const summary = { v: 1, kind: "opaque", valid: !!valid, bytes: new TextEncoder().encode(String(result || "")).length };
  if (endpoint !== "agent") return JSON.stringify(summary);
  let textChars = 0;
  let callCount = 0;
  let done = false;
  const choiceHashes = new Set();
  for (const line of String(result || "").split("\n")) {
    if (!line.startsWith("data:")) continue;
    const payload = line.slice(5).trim();
    if (payload === "[DONE]") {
      done = true;
      continue;
    }
    try {
      const frame = JSON.parse(payload);
      if (typeof frame.delta === "string") textChars += frame.delta.length;
      if (Array.isArray(frame.calls)) {
        callCount += frame.calls.length;
        for (const call of frame.calls) {
          if (call.name !== "ask_user") continue;
          try {
            const args = call.args ? JSON.parse(call.args) : {};
            if (args && typeof args === "object" && !Array.isArray(args)) {
              choiceHashes.add(await requestHash("tool", "ask_user", args));
            }
          } catch (_) {}
        }
      }
    } catch (_) {}
  }
  return JSON.stringify({
    ...summary, kind: "agent", text_chars: textChars, call_count: callCount, done,
    choice_hashes: [...choiceHashes],
  });
}

function parseResultSummary(value) {
  try { return value ? JSON.parse(value) : null; } catch (_) { return null; }
}

function replayOperation(row) {
  if (row.state === "completed") {
    /* Durable execution rows prove completion and prevent a second side effect, but they are
       deliberately not a shadow store for the user's model output. */
    return jsonResp({
      error: "operation-result-not-retained",
      operation_id: row.operation_id,
      state: "completed",
      result_hash: row.result_hash || null,
      result_summary: parseResultSummary(row.result_summary),
    }, 409, { "X-Greenroom-Operation-Replayed": "metadata-only" });
  }
  if (row.state === "canceled") {
    return jsonResp({ error: "operation-canceled", operation_id: row.operation_id }, 409);
  }
  return null;
}

/** 结果已经算出，但取消/结算 CAS 尚未确认由本请求胜出。此时只能让同一稳定身份继续
 * 读取服务端事实，绝不能把尚未持久化的正文当成功交给客户端。 */
function operationPendingResponse(operationId = "") {
  return jsonResp(
    { error: "operation-running", ...(operationId ? { operation_id: operationId } : {}) },
    409,
    { "Retry-After": "1" },
  );
}

async function readOperation(env, userId, operationId) {
  return await env.DB.prepare(
    "SELECT * FROM ai_operation WHERE user_id=? AND operation_id=?"
  ).bind(userId, operationId).first();
}

async function validateParentStep(env, userId, parent, operationId, endpoint, body) {
  const existing = await readOperation(env, userId, operationId);
  if (existing) return null;
  const rows = await env.DB.prepare(
    "SELECT endpoint,state FROM ai_operation WHERE user_id=? AND billing_operation_id=? ORDER BY created,operation_id"
  ).bind(userId, parent.user_operation_id).all();
  const operations = rows.results || [];
  const count = (name) => operations.filter((row) => row.endpoint === name).length;
  if (parent.kind === "agent") {
    const limits = { agent: 6, gen: 12, vision: 5, "resume-vision": 2 };
    if (!limits[endpoint] || count(endpoint) >= limits[endpoint]) return "parent-step-not-allowed";
    if (endpoint === "gen") {
      const tasks = new Set(["jd.extract", "jd.judge", "jd.prep", "opp.action", "interview.script", "story.sharpen", "stories.extract"]);
      if (!tasks.has(String(body?.task || ""))) return "parent-step-not-allowed";
    }
    return null;
  }
  if (parent.kind === "jd") {
    if (endpoint !== "gen") return "parent-step-not-allowed";
    if (body?.task === "jd.extract" && operations.length === 0) return null;
    if (body?.task === "jd.judge" && operations.length === 1 &&
        operations[0].endpoint === "gen" && operations[0].state === "completed") return null;
    return "parent-step-not-allowed";
  }
  if (parent.kind === "resume_vision") {
    return endpoint === "resume-vision" && operations.length < Number(parent.expected_steps)
      ? null
      : "parent-step-not-allowed";
  }
  if (parent.kind === "job") {
    const tasks = new Set(["opp.action", "interview.script", "story.sharpen"]);
    return endpoint === "gen" && operations.length === 0 && tasks.has(String(body?.task || ""))
      ? null
      : "parent-step-not-allowed";
  }
  if (parent.kind === "live") {
    return endpoint === "answer" && operations.length === 0 ? null : "parent-step-not-allowed";
  }
  return "parent-step-not-allowed";
}

async function waitOperation(env, userId, operationId, maxMs = 20_000) {
  const until = Date.now() + maxMs;
  let row = await readOperation(env, userId, operationId);
  while (row && (row.state === "running" || row.state === "settling") && Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    row = await readOperation(env, userId, operationId);
  }
  return row;
}

/** HTTP 重试、刷新重连和结果重试都先在这一条持久操作上抢占。 */
async function claimOperation(request, env, user, endpoint, action, body) {
  const supplied = String(request.headers.get("X-Greenroom-Operation-Id") || "").trim();
  if (!OPERATION_ID_RE.test(supplied)) {
    // A page left open across the lifecycle rollout has no stable operation header.
    // Reject before claiming/charging, with authored copy understood by the old client.
    return { resp: jsonResp({
      error: "invalid-operation-id",
      message: "页面已更新，请刷新后再试。本次操作未执行，也未扣费。",
    }, 400) };
  }
  const billingOperationId = String(request.headers.get("X-Greenroom-User-Operation-Id") || supplied).trim();
  if (!OPERATION_ID_RE.test(billingOperationId)) {
    return { resp: jsonResp({ error: "invalid-user-operation-id" }, 400) };
  }
  let parent = null;
  if (billingOperationId !== supplied) {
    const existing = await readOperation(env, user.userId, supplied);
    parent = await env.DB.prepare(
      "SELECT user_operation_id,kind,state,expected_steps,expires_at,billing_exempt FROM ai_user_operation WHERE user_id=? AND user_operation_id=?"
    ).bind(user.userId, billingOperationId).first();
    /* 已完成父操作只允许重放已经存在且身份完全相同的子步骤。这样 complete 响应丢失后，
       客户端用同一稳定父身份重进能够读回原结果；任何新子步骤仍失败关闭。 */
    const replayingCompletedParent = parent?.state === "completed" && !!existing;
    if (!parent || (!replayingCompletedParent && parent.state !== "running") ||
        parent.expires_at <= new Date().toISOString()) {
      return { resp: jsonResp({ error: "parent-operation-required" }, 409) };
    }
    if (!replayingCompletedParent) {
      const blocked = await validateParentStep(env, user.userId, parent, supplied, endpoint, body);
      if (blocked) return { resp: jsonResp({ error: blocked }, 409) };
    }
  }
  const hash = await requestHash(endpoint, action, body);
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + OPERATION_REPLAY_MS).toISOString();
  const inserted = await env.DB.prepare(
    "INSERT OR IGNORE INTO ai_operation " +
    "(user_id,operation_id,billing_operation_id,endpoint,action,request_hash,state,attempt,created,updated,expires_at) " +
    "VALUES (?,?,?,?,?,?,'running',1,?,?,?) RETURNING operation_id"
  ).bind(user.userId, supplied, billingOperationId, endpoint, action, hash, now, now, expiresAt).first();
  if (inserted) {
    if (parent) {
      await env.DB.prepare(
        "UPDATE ai_user_operation SET updated=?,expires_at=? WHERE user_id=? AND user_operation_id=? AND state='running'"
      ).bind(now, expiresAt, user.userId, billingOperationId).run();
    }
    return { operationId: supplied, billingOperationId, parentKind: parent?.kind || null, endpoint, attempt: 1, requestHash: hash };
  }

  let row = await readOperation(env, user.userId, supplied);
  if (!row || row.endpoint !== endpoint || row.action !== action || row.request_hash !== hash || row.billing_operation_id !== billingOperationId) {
    return { resp: jsonResp({ error: "operation-conflict" }, 409) };
  }
  if (row.state === "running" || row.state === "settling") row = await waitOperation(env, user.userId, supplied);
  const replay = row && replayOperation(row);
  const invalidRetry = request.headers.get("X-Greenroom-Retry-Reason") === "invalid-result";
  if (replay && !(invalidRetry && row.state === "failed" && row.result_valid === 0)) return { resp: replay };
  if (row && (row.state === "failed" || (invalidRetry && row.result_valid === 0))) {
    const nextAttempt = (row.attempt | 0) + 1;
    const restarted = await env.DB.prepare(
      "UPDATE ai_operation SET state='running',attempt=?,result_hash=NULL,result_summary=NULL,result_valid=NULL,billing_action=NULL,content_type=NULL," +
      "error=NULL,reservation_id=NULL,updated=?,expires_at=? " +
      "WHERE user_id=? AND operation_id=? AND state='failed' AND attempt=?"
    ).bind(nextAttempt, now, expiresAt, user.userId, supplied, row.attempt).run();
    if (restarted.meta && restarted.meta.changes === 1) {
      if (parent) {
        await env.DB.prepare(
          "UPDATE ai_user_operation SET updated=?,expires_at=? WHERE user_id=? AND user_operation_id=? AND state='running'"
        ).bind(now, expiresAt, user.userId, billingOperationId).run();
      }
      return { operationId: supplied, billingOperationId, parentKind: parent?.kind || null, endpoint, attempt: nextAttempt, requestHash: hash };
    }
    row = await waitOperation(env, user.userId, supplied);
    const afterRace = row && replayOperation(row);
    if (afterRace) return { resp: afterRace };
  }
  return {
    resp: jsonResp({ error: "operation-running", operation_id: supplied }, 409, { "Retry-After": "1" }),
  };
}

async function beginUserOperation(env, userId, body) {
  const userOperationId = String(body.user_operation_id || "").trim();
  const kind = String(body.kind || "").trim();
  const suppliedExpectedSteps = body.expected_steps == null ? null : Number(body.expected_steps);
  const expectedSteps = kind === "jd" ? 2 : kind === "job" ? 1 : suppliedExpectedSteps;
  const validExpectedSteps = kind === "resume_vision"
    ? Number.isSafeInteger(expectedSteps) && expectedSteps >= 1 && expectedSteps <= 2
    : suppliedExpectedSteps == null;
  if (!OPERATION_ID_RE.test(userOperationId) ||
      !new Set(["agent", "jd", "resume_vision", "job", "live"]).has(kind) ||
      !validExpectedSteps) {
    return { ok: false, error: "bad-parent-operation", status: 400 };
  }
  try {
    const connection = await resolveByokConnection(env, userId);
    await bindModelOperation(env, userId, userOperationId, connection);
  } catch (error) {
    if (error && typeof error.code === "string" && Number.isInteger(error.status)) {
      return { ok: false, error: error.code, message: error.message, status: error.status };
    }
    return { ok: false, error: "byok-unavailable", status: 503 };
  }
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + OPERATION_REPLAY_MS).toISOString();
  await env.DB.prepare(
    "INSERT OR IGNORE INTO ai_user_operation " +
    "(user_id,user_operation_id,kind,state,expected_steps,created,updated,expires_at) " +
    "SELECT ?,?,?,CASE WHEN EXISTS (SELECT 1 FROM ai_operation_cancel_intent " +
    "WHERE user_id=? AND user_operation_id=? AND expires_at>?) THEN 'canceled' ELSE 'running' END,?,?,?,?"
  ).bind(
    userId, userOperationId, kind,
    userId, userOperationId, now,
    expectedSteps, now, now, expiresAt,
  ).run();
  let row = await env.DB.prepare(
    "SELECT kind,state,terminal_operation_id,expected_steps,expires_at FROM ai_user_operation " +
    "WHERE user_id=? AND user_operation_id=?"
  ).bind(userId, userOperationId).first();
  if (!row || row.kind !== kind || Number(row.expected_steps) !== Number(expectedSteps)) {
    return { ok: false, error: "parent-operation-conflict", status: 409 };
  }
  /* A visible user retry may reopen the same failed parent after its reservation has been
     released. Existing child attempts and tool receipts remain intact; canceled/completed
     parents never reopen. */
  if (body.retry === true && row.state === "failed") {
    /* 系统超时会用取消意图截住新副作用，但它仍是可重试的 failed 父操作。
       重试在同一 D1 batch 中清理该意图并重开父操作；用户取消是 canceled，不会进入此路。 */
    await env.DB.batch([
      env.DB.prepare(
        "DELETE FROM ai_operation_cancel_intent WHERE user_id=? AND user_operation_id=? AND EXISTS (" +
        "SELECT 1 FROM ai_user_operation WHERE user_id=? AND user_operation_id=? AND kind=? AND state='failed')"
      ).bind(userId, userOperationId, userId, userOperationId, kind),
      env.DB.prepare(
        "UPDATE ai_user_operation SET state='running',terminal_operation_id=NULL,updated=?,expires_at=? " +
        "WHERE user_id=? AND user_operation_id=? AND kind=? AND state='failed'"
      ).bind(now, expiresAt, userId, userOperationId, kind),
    ]);
    row = await env.DB.prepare(
      "SELECT kind,state,terminal_operation_id,expected_steps,expires_at FROM ai_user_operation " +
      "WHERE user_id=? AND user_operation_id=?"
    ).bind(userId, userOperationId).first();
  }
  return { ok: true, user_operation_id: userOperationId, ...row };
}

async function completeUserOperation(env, userId, userOperationId) {
  if (!OPERATION_ID_RE.test(userOperationId)) return { ok: false, error: "bad-parent-operation", status: 400 };
  const parent = await env.DB.prepare(
    "SELECT kind,state,expected_steps,billing_exempt FROM ai_user_operation WHERE user_id=? AND user_operation_id=?"
  ).bind(userId, userOperationId).first();
  if (!parent) return { ok: false, error: "parent-operation-required", status: 409 };
  if (parent.state === "completed") return { ok: true, state: "completed", billing_pending: false };
  if (!new Set(["agent", "jd", "resume_vision", "job"]).has(parent.kind) || parent.state !== "running") {
    return { ok: false, error: "parent-operation-not-completable", status: 409 };
  }
  const operations = await env.DB.prepare(
    "SELECT operation_id,endpoint,state,attempt,result_valid,result_summary FROM ai_operation " +
    "WHERE user_id=? AND billing_operation_id=? ORDER BY created,operation_id"
  ).bind(userId, userOperationId).all();
  const rows = operations.results || [];
  const agent = parent.kind === "agent";
  const expected = agent ? rows.length : Number(parent.expected_steps);
  const terminal = agent ? rows.filter((row) => row.endpoint === "agent").at(-1) : rows.at(-1);
  const unfinishedChild = agent
    ? "state IN ('running','settling')"
    : "(state!='completed' OR result_valid!=1)";
  if (!Number.isSafeInteger(expected) || expected < 1 || !rows.length || rows.length !== expected ||
      rows.some((row) => agent
        ? row.state === "running" || row.state === "settling"
        : row.state !== "completed" || row.result_valid !== 1) ||
      !terminal || terminal.state !== "completed" || terminal.result_valid !== 1) {
    return { ok: false, error: "parent-operation-incomplete", state: "running", billing_pending: true, status: 409 };
  }
  /* Agent's terminal boundary belongs to the application workflow: a no-tool reply can
     still need a receipt check, while ask_user finishes without another model round.
     Reuse this existing transaction; never let model finish_reason publish a second
     parent terminal. Codex ac192cd7937b0d73edc6dffe009940ae53782dd4 registry.rs:759-767
     likewise gives one runtime publisher ownership of terminal_outcome_reached. */
  const receiptTurnId = userOperationId.replace(/:delivery:\d+$/, "");
  let terminalChoiceSql = "";
  const terminalChoiceBindings = [];
  if (agent) {
    const summary = parseResultSummary(terminal.result_summary);
    if (!summary?.done) {
      return { ok: false, error: "parent-operation-incomplete", state: "running", billing_pending: true, status: 409 };
    }
    if (summary.call_count !== 0) {
      /* Match the latest model's choice fingerprint, including a legitimate immutable
         receipt from an earlier delivery. Any old choice in this turn is insufficient.
         Repeat this guard in the settlement transaction so checks cannot race writes. */
      terminalChoiceSql = " AND EXISTS (SELECT 1 FROM assistant_tool_receipt WHERE user_id=? AND turn_id=? " +
        "AND tool_name='ask_user' AND state='completed' AND json_extract(result_summary,'$.has_ask')=1 " +
        "AND args_hash IN (SELECT value FROM json_each(?)))";
      terminalChoiceBindings.push(userId, receiptTurnId, JSON.stringify(summary.choice_hashes || []));
    }
  }
  const reservation = await env.DB.prepare(
    "SELECT request_id,user_id,state FROM credit_reservation WHERE user_id=? AND operation_id=? ORDER BY attempt DESC LIMIT 1"
  ).bind(userId, userOperationId).first();
  if (!reservation && parent.billing_exempt !== 1) {
    return { ok: false, error: "parent-operation-unbilled", status: 409 };
  }
  const now = new Date().toISOString();
  const childrenReadySql =
    `(SELECT COUNT(*) FROM ai_operation WHERE user_id=? AND billing_operation_id=?) = ${expected} ` +
    "AND NOT EXISTS (SELECT 1 FROM ai_operation WHERE user_id=? AND billing_operation_id=? " +
    `AND (${unfinishedChild})) ` +
    "AND EXISTS (SELECT 1 FROM ai_operation WHERE user_id=? AND operation_id=? AND state='completed' AND attempt=? AND result_valid=1) " +
    "AND NOT EXISTS (SELECT 1 FROM assistant_tool_receipt WHERE user_id=? AND user_operation_id=? AND state IN ('running','prepared')) " +
    "AND NOT EXISTS (SELECT 1 FROM ai_operation_cancel_intent WHERE user_id=? AND user_operation_id=? AND expires_at>?)" +
    terminalChoiceSql;
  const childrenReadyBindings = [
    userId, userOperationId, userId, userOperationId,
    userId, terminal.operation_id, terminal.attempt,
    userId, userOperationId, userId, userOperationId, now,
    ...terminalChoiceBindings,
  ];
  const eligible = await env.DB.prepare(`SELECT (${childrenReadySql}) AS ready`).bind(...childrenReadyBindings).first();
  if (!eligible?.ready) {
    return { ok: false, error: "parent-operation-incomplete", state: "running", billing_pending: true, status: 409 };
  }
  if (!reservation) {
    const completed = await env.DB.prepare(
      "UPDATE ai_user_operation SET state='completed',terminal_operation_id=?,updated=? " +
      "WHERE user_id=? AND user_operation_id=? AND state='running' AND billing_exempt=1 AND " +
      childrenReadySql
    ).bind(
      terminal.operation_id, now, userId, userOperationId, ...childrenReadyBindings,
    ).run();
    if (completed.meta?.changes !== 1) {
      const current = await env.DB.prepare(
        "SELECT state FROM ai_user_operation WHERE user_id=? AND user_operation_id=?"
      ).bind(userId, userOperationId).first();
      return current?.state === "completed"
        ? { ok: true, state: "completed", billing_state: "exempt", billing_pending: false }
        : { ok: false, error: "parent-operation-incomplete", state: current?.state || "running", status: 409 };
    }
    return { ok: true, state: "completed", billing_state: "exempt", billing_pending: false };
  }
  const summaryAction = await reservationSummaryAction(env, reservation.request_id);
  const results = await env.DB.batch([
    env.DB.prepare(
      "UPDATE credit_reservation SET state='settled',action=?,updated=?,reason='composite-completed' " +
      "WHERE request_id=? AND state='reserved' AND EXISTS (SELECT 1 FROM ai_user_operation " +
      "WHERE user_id=? AND user_operation_id=? AND state='running') AND " + childrenReadySql
    ).bind(
      summaryAction, now, reservation.request_id, userId, userOperationId, ...childrenReadyBindings,
    ),
    env.DB.prepare(
      "UPDATE ai_user_operation SET state='completed',terminal_operation_id=?,updated=? " +
      "WHERE user_id=? AND user_operation_id=? AND state='running' AND EXISTS (" +
      "SELECT 1 FROM credit_reservation WHERE request_id=? AND state='settled') AND " + childrenReadySql
    ).bind(
      terminal.operation_id, now, userId, userOperationId, reservation.request_id,
      ...childrenReadyBindings,
    ),
  ]);
  const after = await env.DB.prepare("SELECT state FROM credit_reservation WHERE request_id=?")
    .bind(reservation.request_id).first();
  const current = await env.DB.prepare(
    "SELECT state FROM ai_user_operation WHERE user_id=? AND user_operation_id=?"
  ).bind(userId, userOperationId).first();
  if (after?.state !== "settled" || current?.state !== "completed") {
    return { ok: true, state: current?.state || "running", billing_state: after?.state || null, billing_pending: true };
  }
  if (results[0]?.meta?.changes === 1 && reservation.user_id) {
    await settleReferralExperience(env, reservation.user_id, now);
  }
  return { ok: true, state: "completed", billing_state: "settled", billing_pending: false };
}

async function abandonOperation(env, userId, operation, reason) {
  const now = new Date().toISOString();
  const statements = [];
  if (new Set(["agent", "live"]).has(operation.parentKind)) {
    /* A later Agent round may discover insufficient credits while an earlier round still owns
       the parent reservation. Fail and release that parent in the same D1 transaction so the
       user never waits for the stale-operation sweep to get usable credits back. */
    statements.push(env.DB.prepare(
      "UPDATE credit_reservation SET state='released',updated=?,reason=? " +
      "WHERE user_id=? AND operation_id=? AND state='reserved'"
    ).bind(now, String(reason || "not-started").slice(0, 80), userId, operation.billingOperationId));
  }
  statements.push(env.DB.prepare(
    "UPDATE ai_operation SET state='failed',result_hash=NULL,result_summary=?,result_valid=0," +
    "billing_action='release',error=?,updated=? WHERE user_id=? AND operation_id=? AND state='running' AND attempt=?"
  ).bind(
    await operationResultSummary(operation.endpoint || "opaque", "", false),
    String(reason || "not-started").slice(0, 80),
    now,
    userId,
    operation.operationId,
    operation.attempt,
  ));
  if (new Set(["agent", "live"]).has(operation.parentKind)) {
    statements.push(env.DB.prepare(
      "UPDATE ai_user_operation SET state='failed',terminal_operation_id=?,updated=? " +
      "WHERE user_id=? AND user_operation_id=? AND state='running'"
    ).bind(operation.operationId, now, userId, operation.billingOperationId));
  }
  await env.DB.batch(statements);
}

async function finalizeOperation(
  env,
  userId,
  operation,
  result,
  valid,
  contentType,
  meter,
  reservation,
  reason,
  billingMode = valid ? "settle" : "release",
) {
  const now = new Date().toISOString();
  /* Full output stays in this request only. D1 has no result body column; it receives only
     a digest plus fixed-shape statistics needed for idempotency, billing and diagnostics. */
  const resultHash = await contentHash(result);
  const resultSummary = await operationResultSummary(operation.endpoint || "opaque", result, valid);
  const finalBillingAction = billingMode === "hold" ? "hold" : valid ? "settle" : "release";
  const needsBillingTransition = Boolean(reservation) && (billingMode === "settle" || billingMode === "release");
  const ownedState = needsBillingTransition ? "settling" : "running";
  const cancelGuard = " AND NOT EXISTS (SELECT 1 FROM ai_operation_cancel_intent " +
    "WHERE user_id=? AND user_operation_id=? AND expires_at>?)";
  if (needsBillingTransition) {
    /* 先持久化可恢复的终态元数据，再把账务与最终业务状态在同一 batch 中提交。若 D1
       在第二阶段失败，恢复器凭 valid/hash/summary 结算，绝不能重新调用已经成功的上游。 */
    const staged = await env.DB.prepare(
      "UPDATE ai_operation SET state='settling',result_hash=?,result_summary=?,result_valid=?,billing_action=?,content_type=?,error=?,updated=? " +
      "WHERE user_id=? AND operation_id=? AND state='running' AND attempt=?" + cancelGuard
    ).bind(
      resultHash,
      resultSummary,
      valid ? 1 : 0,
      finalBillingAction,
      contentType,
      valid ? null : String(reason || "invalid-result").slice(0, 80),
      now,
      userId,
      operation.operationId,
      operation.attempt,
      userId,
      operation.billingOperationId,
      now,
    ).run();
    if (staged.meta?.changes !== 1) return false;
  }
  const statements = [];
  let billingStatementIndex = -1;
  if (reservation && billingMode === "settle") {
    const summaryAction = await reservationSummaryAction(env, reservation.requestId);
    billingStatementIndex = statements.length;
    statements.push(env.DB.prepare(
      "UPDATE credit_reservation SET state='settled',action=?,updated=?,reason=? " +
      "WHERE request_id=? AND state='reserved' AND EXISTS (SELECT 1 FROM ai_operation " +
      "WHERE user_id=? AND operation_id=? AND state=? AND attempt=?)" + cancelGuard
    ).bind(
      summaryAction,
      now,
      String(reason || "valid-result").slice(0, 80),
      reservation.requestId,
      userId,
      operation.operationId,
      ownedState,
      operation.attempt,
      userId,
      operation.billingOperationId,
      now,
    ));
  } else if (reservation && billingMode === "release") {
    billingStatementIndex = statements.length;
    statements.push(env.DB.prepare(
      "UPDATE credit_reservation SET state='released',updated=?,reason=? " +
      "WHERE request_id=? AND state='reserved' AND EXISTS (SELECT 1 FROM ai_operation " +
      "WHERE user_id=? AND operation_id=? AND state=? AND attempt=?)" + cancelGuard
    ).bind(
      now,
      String(reason || "invalid-result").slice(0, 80),
      reservation.requestId,
      userId,
      operation.operationId,
      ownedState,
      operation.attempt,
      userId,
      operation.billingOperationId,
      now,
    ));
  }
  const operationStatementIndex = statements.length;
  const billingGuard = reservation && billingMode === "settle"
    ? " AND EXISTS (SELECT 1 FROM credit_reservation WHERE request_id=? AND state='settled')"
    : reservation && billingMode === "release"
      ? " AND EXISTS (SELECT 1 FROM credit_reservation WHERE request_id=? AND state IN ('released','declined'))"
      : "";
  const operationStatement = env.DB.prepare(
    "UPDATE ai_operation SET state=?,result_hash=?,result_summary=?,result_valid=?,billing_action=?,content_type=?,error=?,updated=? " +
    "WHERE user_id=? AND operation_id=? AND state=? AND attempt=?" + billingGuard + cancelGuard
  );
  const operationBindings = [
    valid ? "completed" : "failed",
    resultHash,
    resultSummary,
    valid ? 1 : 0,
    finalBillingAction,
    contentType,
    valid ? null : String(reason || "invalid-result").slice(0, 80),
    now,
    userId,
    operation.operationId,
    ownedState,
    operation.attempt,
    ...(billingGuard ? [reservation.requestId] : []),
    userId,
    operation.billingOperationId,
    now,
  ];
  statements.push(operationStatement.bind(...operationBindings));
  if (valid && billingMode === "settle" && new Set(["agent", "live"]).has(operation.parentKind)) {
    statements.push(env.DB.prepare(
      "UPDATE ai_user_operation SET state='completed',terminal_operation_id=?,updated=? " +
      "WHERE user_id=? AND user_operation_id=? AND state='running' AND EXISTS (SELECT 1 FROM ai_operation " +
      "WHERE user_id=? AND operation_id=? AND state='completed' AND attempt=?)"
    ).bind(
      operation.operationId,
      now,
      userId,
      operation.billingOperationId,
      userId,
      operation.operationId,
      operation.attempt,
    ));
  }
  if (!valid && billingMode === "release" && new Set(["agent", "live"]).has(operation.parentKind)) {
    statements.push(env.DB.prepare(
      "UPDATE ai_user_operation SET state='failed',terminal_operation_id=?,updated=? " +
      "WHERE user_id=? AND user_operation_id=? AND state='running' AND EXISTS (SELECT 1 FROM ai_operation " +
      "WHERE user_id=? AND operation_id=? AND state='failed' AND attempt=?)"
    ).bind(
      operation.operationId,
      now,
      userId,
      operation.billingOperationId,
      userId,
      operation.operationId,
      operation.attempt,
    ));
  }
  const results = await env.DB.batch(statements);
  if (meter?.abandoned) await meter.abandoned();
  const operationStored = results[operationStatementIndex]?.meta?.changes === 1;
  if (!operationStored) return false;
  if (billingStatementIndex >= 0 && billingMode === "settle" &&
      results[billingStatementIndex]?.meta?.changes === 1 && reservation?.userId) {
    await settleReferralExperience(env, reservation.userId, now);
  }
  return true;
}

/**
 * Agent 与复合工作流的所有付费子步骤只记 attempt/固定结果元数据并 hold，不能抢先
 * settle 父预留。/api/operations/complete 依据持久子操作与终轮收据统一 settle，
 * 客户端无权用 header 选择；live 保留其 answer 终轮边界。
 */
async function authoritativeBillingMode(_env, _userId, operation, endpoint, _action, _body, requested) {
  /* 复合操作的子步骤失败只终止该 attempt，不能释放整个父预留；否则“第一步成功、
     第二步失败后重试”会把第一步已经产生的成本一并退掉。父取消、过期恢复或完整
     失败才有权释放整项累计预留。 */
  if (requested === "release") {
    if (operation.parentKind === "agent" && endpoint === "agent") return "release";
    if (operation.parentKind === "live" && endpoint === "answer") return "release";
    return operation.parentKind ? "hold" : "release";
  }
  if (requested === "hold") return "hold";
  if (new Set(["agent", "jd", "resume_vision", "job"]).has(operation.parentKind)) return "hold";
  if (operation.parentKind === "live") return endpoint === "answer" ? requested : "hold";
  return "settle";
}

async function cancelAiOperation(env, userId, operationId, reason = "client-canceled") {
  if (!env.DB || !OPERATION_ID_RE.test(operationId)) return { ok: false, error: "bad-operation" };
  const now = new Date().toISOString();
  const row = await env.DB.prepare(
    "SELECT o.*,r.request_id,r.user_id AS reservation_user_id,r.state AS reservation_state " +
    "FROM ai_operation o LEFT JOIN credit_reservation r ON " +
    "(r.request_id=o.reservation_id OR (r.user_id=o.user_id AND r.operation_id=o.billing_operation_id)) " +
    "WHERE o.user_id=? AND o.operation_id=? ORDER BY r.attempt DESC LIMIT 1"
  ).bind(userId, operationId).first();
  if (!row) return { ok: false, error: "not-found" };

  /* 释放预留与写 canceled 必须在同一个 D1 batch 里提交。先写 canceled 再 release 会留下
     “业务已取消、额度仍 reserved”的崩溃窗口；结算若先赢，release CAS 不命中，第二条
     也不会把已经交付并结算的结果伪装成取消。 */
  if (row.state === "running" || row.state === "settling") {
    if (row.request_id) {
      await env.DB.batch([
        env.DB.prepare(
          "UPDATE credit_reservation SET state='released',updated=?,reason=? " +
          "WHERE request_id=? AND state='reserved'"
        ).bind(now, String(reason).slice(0, 80), row.request_id),
        env.DB.prepare(
          "UPDATE ai_operation SET state='canceled',result_hash=NULL,result_summary=?,result_valid=0,billing_action='release',error=?,updated=? " +
          "WHERE user_id=? AND operation_id=? AND state IN ('running','settling') AND EXISTS (" +
          "SELECT 1 FROM credit_reservation WHERE request_id=? AND state IN ('released','declined'))"
        ).bind(await operationResultSummary(row.endpoint || "opaque", "", false), String(reason).slice(0, 80), now, userId, operationId, row.request_id),
      ]);
    } else {
      await env.DB.prepare(
        "UPDATE ai_operation SET state='canceled',result_hash=NULL,result_summary=?,result_valid=0,billing_action='release',error=?,updated=? " +
        "WHERE user_id=? AND operation_id=? AND state IN ('running','settling') AND NOT EXISTS (" +
        "SELECT 1 FROM credit_reservation WHERE user_id=? AND operation_id=ai_operation.billing_operation_id " +
        "AND state IN ('pending','reserved','settled'))"
      ).bind(await operationResultSummary(row.endpoint || "opaque", "", false), String(reason).slice(0, 80), now, userId, operationId, userId).run();
    }
  }
  const current = await env.DB.prepare(
    "SELECT o.state,(SELECT r.state FROM credit_reservation r WHERE r.request_id=o.reservation_id " +
    "OR (r.user_id=o.user_id AND r.operation_id=o.billing_operation_id) ORDER BY r.attempt DESC LIMIT 1) AS billing_state " +
    "FROM ai_operation o WHERE o.user_id=? AND o.operation_id=?"
  ).bind(userId, operationId).first();
  const billingPending = current?.billing_state === "pending" || current?.billing_state === "reserved";
  return current ? {
    ok: current.state === "canceled" || current.state === "completed",
    state: current.state,
    billing_state: current.billing_state || null,
    billing_pending: billingPending,
  } : { ok: false, error: "not-found" };
}

async function operationStatus(env, userId, ids) {
  const operationIds = [...new Set((Array.isArray(ids) ? ids : []).map((id) => String(id || "").trim()))]
    .filter((id) => OPERATION_ID_RE.test(id))
    .slice(0, 100);
  if (!operationIds.length) return [];
  const marks = operationIds.map(() => "?").join(",");
  const rows = await env.DB.prepare(
    `SELECT o.operation_id,o.billing_operation_id,o.endpoint,o.action,o.state,o.attempt,o.result_hash,o.result_summary,o.result_valid,o.billing_action,` +
    `o.content_type,o.error,o.updated,o.expires_at,COALESCE((SELECT r.state FROM credit_reservation r ` +
    `WHERE r.request_id=o.reservation_id OR (r.user_id=o.user_id AND r.operation_id=o.billing_operation_id) ` +
    `ORDER BY r.attempt DESC LIMIT 1),(SELECT CASE WHEN p.billing_exempt=1 THEN 'exempt' END ` +
    `FROM ai_user_operation p WHERE p.user_id=o.user_id AND p.user_operation_id=o.billing_operation_id)) AS billing_state FROM ai_operation o ` +
    `WHERE o.user_id=? AND o.operation_id IN (${marks})`
  ).bind(userId, ...operationIds).all();
  const byId = new Map((rows.results || []).map((row) => [row.operation_id, row]));
  const missingIds = operationIds.filter((id) => !byId.has(id));
  const parentsById = new Map();
  if (missingIds.length) {
    const parentMarks = missingIds.map(() => "?").join(",");
    const parents = await env.DB.prepare(
      `SELECT p.user_operation_id,p.kind,p.state,p.terminal_operation_id,p.expected_steps,p.updated,p.expires_at,` +
      `COALESCE((SELECT r.state FROM credit_reservation r WHERE r.user_id=p.user_id ` +
      `AND r.operation_id=p.user_operation_id ORDER BY r.attempt DESC LIMIT 1),` +
      `CASE WHEN p.billing_exempt=1 THEN 'exempt' END) AS billing_state FROM ai_user_operation p ` +
      `WHERE p.user_id=? AND p.user_operation_id IN (${parentMarks})`
    ).bind(userId, ...missingIds).all();
    for (const parent of parents.results || []) parentsById.set(parent.user_operation_id, parent);
  }
  return operationIds.map((id) => {
    const row = byId.get(id);
    if (!row) {
      const parent = parentsById.get(id);
      if (!parent) return { operation_id: id, state: "not-found" };
      return {
        operation_id: id,
        endpoint: "parent",
        parent_kind: parent.kind,
        state: parent.state,
        terminal_operation_id: parent.terminal_operation_id || null,
        expected_steps: parent.expected_steps,
        billing_state: parent.billing_state || null,
        billing_pending: parent.billing_state === "pending" || parent.billing_state === "reserved",
        updated: parent.updated,
        expires_at: parent.expires_at,
        replayable: false,
      };
    }
    return {
      ...row,
      result_summary: parseResultSummary(row.result_summary),
      replayable: false,
      billing_pending: row.billing_state === "pending" || row.billing_state === "reserved",
    };
  });
}

async function cancelUserOperation(
  env,
  userId,
  billingOperationId,
  reason = "client-canceled",
  requestedReceiptTurnId = null,
) {
  const inferredReceiptTurnId = billingOperationId.replace(/:delivery:\d+$/, "");
  const receiptTurnId = requestedReceiptTurnId || inferredReceiptTurnId;
  const recoveryPrefix = `${receiptTurnId}:delivery:`;
  const recoveryGeneration = billingOperationId.startsWith(recoveryPrefix)
    ? billingOperationId.slice(recoveryPrefix.length)
    : "";
  const receiptScopeMatches = receiptTurnId === billingOperationId || billingOperationId === `run:${receiptTurnId}` ||
    /^\d+$/.test(recoveryGeneration);
  if (!OPERATION_ID_RE.test(billingOperationId) || !OPERATION_ID_RE.test(receiptTurnId) || !receiptScopeMatches) {
    return { ok: false, error: "bad-operation" };
  }
  const cancelNow = new Date();
  await env.DB.prepare(
    "INSERT INTO ai_operation_cancel_intent (user_id,user_operation_id,created,expires_at) VALUES (?,?,?,?) " +
    "ON CONFLICT(user_id,user_operation_id) DO UPDATE SET expires_at=excluded.expires_at"
  ).bind(
    userId,
    billingOperationId,
    cancelNow.toISOString(),
    new Date(cancelNow.getTime() + OPERATION_REPLAY_MS).toISOString(),
  ).run();
  const rows = await env.DB.prepare(
    "SELECT operation_id FROM ai_operation WHERE user_id=? AND billing_operation_id=? " +
    "AND state IN ('running','settling') ORDER BY created,operation_id"
  ).bind(userId, billingOperationId).all();
  let childCancelPending = false;
  for (const row of rows.results || []) {
    try {
      await cancelAiOperation(env, userId, row.operation_id, reason);
    } catch (error) {
      /* D1 batch 保证单个子操作的“释放 + canceled”一起成功或一起回滚。这里继续读取
         持久事实并返回 billing_pending，而不是让请求 Promise 逃逸、页面误以为已经取消。 */
      childCancelPending = true;
      console.log(JSON.stringify({
        event: "operation_cancel_pending",
        operation: row.operation_id,
        reason: String((error && error.message) || error).slice(0, 160),
      }));
    }
  }
  await env.DB.prepare(
    "UPDATE assistant_tool_receipt SET " +
    "state=CASE WHEN state='prepared' THEN 'failed' ELSE 'canceled' END," +
    "result_summary=CASE WHEN state='prepared' THEN ? ELSE result_summary END,updated=? " +
    "WHERE user_id=? AND turn_id=? AND state IN ('running','prepared')"
  ).bind(UNCERTAIN_TOOL_SUMMARY, new Date().toISOString(), userId, receiptTurnId).run();
  const operationsBeforeBilling = await env.DB.prepare(
    "SELECT operation_id,state,result_valid,billing_action FROM ai_operation " +
    "WHERE user_id=? AND billing_operation_id=? ORDER BY created,operation_id"
  ).bind(userId, billingOperationId).all();
  const reservation = await env.DB.prepare(
    "SELECT request_id,user_id,state FROM credit_reservation WHERE user_id=? AND operation_id=? " +
    "ORDER BY attempt DESC LIMIT 1"
  ).bind(userId, billingOperationId).first();
  if (reservation?.state === "reserved") {
    /* 兼容崩溃窗口里已经是 canceled/failed、却仍未释放的父预留。失败必须留成
       billing_pending 给客户端和恢复器继续处理，不能吞掉后回一个虚假的已取消。 */
    try {
      const completedTerminal = (operationsBeforeBilling.results || []).some((row) =>
        row.state === "completed" && row.result_valid === 1 &&
        (row.billing_action === "settle" || row.billing_action == null)
      );
      if (completedTerminal) {
        await settleReservation(env, { requestId: reservation.request_id, userId: reservation.user_id }, "completed-before-cancel");
      } else {
        await releaseReservation(env, { requestId: reservation.request_id, userId: reservation.user_id }, reason);
      }
    } catch (error) {
      console.log(JSON.stringify({
        event: "operation_billing_pending",
        operation: billingOperationId,
        action: "release",
        reason: String((error && error.message) || error).slice(0, 160),
      }));
    }
  }
  const finalReservation = await env.DB.prepare(
    "SELECT state FROM credit_reservation WHERE user_id=? AND operation_id=? ORDER BY attempt DESC LIMIT 1"
  ).bind(userId, billingOperationId).first();
  const finalOperations = await env.DB.prepare(
    "SELECT operation_id,state,result_valid,billing_action FROM ai_operation WHERE user_id=? AND billing_operation_id=? " +
    "ORDER BY created,operation_id"
  ).bind(userId, billingOperationId).all();
  const operations = finalOperations.results || [];
  const state = finalReservation?.state === "settled"
    ? "completed"
    : operations.some((row) => row.state === "running" || row.state === "settling")
      ? "running"
      : operations.some((row) => row.state === "failed") && !operations.some((row) => row.state === "canceled")
        ? "failed"
        : "canceled";
  const parent = await env.DB.prepare(
    "SELECT billing_exempt FROM ai_user_operation WHERE user_id=? AND user_operation_id=?"
  ).bind(userId, billingOperationId).first();
  const billingState = finalReservation?.state || (parent?.billing_exempt === 1 ? "exempt" : null);
  const parentState = billingState === "settled"
    ? "completed"
    : reason === "system-timeout"
      ? "failed"
    : state === "canceled" || state === "failed"
      ? state
      : null;
  if (parentState) {
    await env.DB.prepare(
      "UPDATE ai_user_operation SET state=?,updated=? WHERE user_id=? AND user_operation_id=? AND state='running'"
    ).bind(parentState, new Date().toISOString(), userId, billingOperationId).run();
  }
  return {
    ok: true,
    state: parentState || state,
    billing_state: billingState,
    billing_pending: childCancelPending || billingState === "pending" || billingState === "reserved",
    operations: operations.map((row) => row.operation_id),
  };
}

async function cleanupAiOperationContent(env, userId = null) {
  if (!env.DB) return { cleared: 0, deleted_operations: 0, deleted_receipts: 0, deleted_parents: 0 };
  const now = new Date();
  const nowIso = now.toISOString();
  const query = userId
    ? "UPDATE ai_operation SET result_hash=NULL,content_type=NULL WHERE user_id=? " +
      "AND (result_hash IS NOT NULL OR content_type IS NOT NULL)"
    : "UPDATE ai_operation SET result_hash=NULL,content_type=NULL WHERE expires_at<=? " +
      "AND (result_hash IS NOT NULL OR content_type IS NOT NULL) " +
      "AND state IN ('completed','failed','canceled') AND NOT EXISTS (SELECT 1 FROM credit_reservation r " +
      "WHERE (r.request_id=ai_operation.reservation_id OR (r.user_id=ai_operation.user_id " +
      "AND r.operation_id=ai_operation.billing_operation_id)) AND r.state IN ('pending','reserved'))";
  const result = userId
    ? await env.DB.prepare(query).bind(userId).run()
    : await env.DB.prepare(query).bind(nowIso).run();
  let deletedOperations = 0;
  let deletedReceipts = 0;
  let deletedParents = 0;
  if (userId) {
    await env.DB.prepare(
      "UPDATE assistant_tool_receipt SET result_hash=NULL WHERE user_id=? AND result_hash IS NOT NULL"
    )
      .bind(userId).run();
  } else {
    await env.DB.prepare(
      "UPDATE assistant_tool_receipt SET result_hash=NULL WHERE expires_at<=? AND result_hash IS NOT NULL"
    )
      .bind(nowIso).run();
    await env.DB.prepare("DELETE FROM ai_operation_cancel_intent WHERE expires_at<=?")
      .bind(nowIso).run();
    const recordCutoff = new Date(now.getTime() - OPERATION_RECORD_RETENTION_MS).toISOString();
    /* 90 天审计期满后删除完整的终态行，而不只是清空哈希。进行中、结算中或仍有
       pending/reserved 账务的行必须留给恢复器；否则清理会制造无法对账的额度。 */
    const receipts = await env.DB.prepare(
      "DELETE FROM assistant_tool_receipt WHERE updated<=? AND state IN ('completed','failed','canceled')"
    ).bind(recordCutoff).run();
    deletedReceipts = (receipts.meta && receipts.meta.changes) || 0;
    const operations = await env.DB.prepare(
      "DELETE FROM ai_operation WHERE updated<=? AND state IN ('completed','failed','canceled') " +
      "AND NOT EXISTS (SELECT 1 FROM credit_reservation r WHERE " +
      "(r.request_id=ai_operation.reservation_id OR (r.user_id=ai_operation.user_id " +
      "AND r.operation_id=ai_operation.billing_operation_id)) AND r.state IN ('pending','reserved'))"
    ).bind(recordCutoff).run();
    deletedOperations = (operations.meta && operations.meta.changes) || 0;
    const parents = await env.DB.prepare(
      "DELETE FROM ai_user_operation WHERE updated<=? AND state IN ('completed','failed','canceled') " +
      "AND NOT EXISTS (SELECT 1 FROM ai_operation child WHERE child.user_id=ai_user_operation.user_id " +
      "AND child.billing_operation_id=ai_user_operation.user_operation_id)"
    ).bind(recordCutoff).run();
    deletedParents = (parents.meta && parents.meta.changes) || 0;
    await env.DB.prepare(
      "DELETE FROM model_operation_route WHERE created<=? " +
      "AND NOT EXISTS (SELECT 1 FROM ai_operation child WHERE child.user_id=model_operation_route.user_id " +
      "AND child.billing_operation_id=model_operation_route.operation_id) " +
      "AND NOT EXISTS (SELECT 1 FROM ai_user_operation parent WHERE parent.user_id=model_operation_route.user_id " +
      "AND parent.user_operation_id=model_operation_route.operation_id)",
    ).bind(recordCutoff).run();
  }
  return {
    cleared: (result.meta && result.meta.changes) || 0,
    deleted_operations: deletedOperations,
    deleted_receipts: deletedReceipts,
    deleted_parents: deletedParents,
  };
}

function receiptParentMatchesTurn(turnId, userOperationId) {
  if (userOperationId === turnId || userOperationId === `run:${turnId}`) return true;
  const prefix = `${turnId}:delivery:`;
  return userOperationId.startsWith(prefix) && /^\d+$/.test(userOperationId.slice(prefix.length));
}

async function toolReceiptExecutionBlocked(env, userId, userOperationId, now) {
  const blocked = await env.DB.prepare(
    "SELECT CASE " +
    "WHEN EXISTS (SELECT 1 FROM ai_operation_cancel_intent WHERE user_id=? AND user_operation_id=? AND expires_at>?) THEN 'canceled' " +
    "WHEN NOT EXISTS (SELECT 1 FROM ai_user_operation WHERE user_id=? AND user_operation_id=? AND state='running') THEN 'parent-unavailable' " +
    "ELSE NULL END AS reason"
  ).bind(userId, userOperationId, now, userId, userOperationId).first();
  return blocked?.reason || null;
}

async function claimToolReceipt(env, userId, body) {
  const turnId = String(body.turn_id || "");
  const userOperationId = String(body.user_operation_id || turnId);
  const callId = String(body.call_id || "");
  const toolName = String(body.tool_name || "");
  const leaseOwner = String(body.lease_owner || "");
  const renew = body.renew === true;
  const renewAttempt = Number(body.attempt);
  if (!OPERATION_ID_RE.test(turnId) || !OPERATION_ID_RE.test(userOperationId) ||
      !receiptParentMatchesTurn(turnId, userOperationId) || !OPERATION_ID_RE.test(callId) ||
      !OPERATION_ID_RE.test(leaseOwner) || !/^[a-z][a-z0-9_]{0,79}$/.test(toolName) ||
      (renew && (!Number.isSafeInteger(renewAttempt) || renewAttempt < 1))) {
    return { error: "bad-receipt", status: 400 };
  }
  const argsHash = await requestHash("tool", toolName, body.args && typeof body.args === "object" ? body.args : {});
  const now = new Date().toISOString();
  const blocked = await toolReceiptExecutionBlocked(env, userId, userOperationId, now);
  if (blocked) {
    return blocked === "canceled"
      ? { error: "operation-canceled", state: "canceled", status: 409 }
      : { error: "operation-unavailable", state: "failed", status: 409 };
  }
  const leaseExpiresAt = new Date(Date.now() + TOOL_RECEIPT_LEASE_MS).toISOString();
  const expiresAt = new Date(Date.now() + OPERATION_REPLAY_MS).toISOString();
  const inserted = renew
    ? null
    : await env.DB.prepare(
      "INSERT OR IGNORE INTO assistant_tool_receipt " +
      "(user_id,turn_id,user_operation_id,call_id,tool_name,args_hash,state,attempt,lease_owner,lease_expires_at,created,updated,expires_at) " +
      "SELECT ?,?,?,?,?,?,'running',1,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM ai_operation_cancel_intent " +
      "WHERE user_id=? AND user_operation_id=? AND expires_at>?) AND EXISTS (SELECT 1 FROM ai_user_operation " +
      "WHERE user_id=? AND user_operation_id=? AND state='running') RETURNING call_id"
    ).bind(
      userId, turnId, userOperationId, callId, toolName, argsHash,
      leaseOwner, leaseExpiresAt, now, now, expiresAt,
      userId, userOperationId, now, userId, userOperationId,
    ).first();
  if (inserted) return { state: "claimed", call_id: callId, attempt: 1, lease_expires_at: leaseExpiresAt };
  let row = await env.DB.prepare(
    "SELECT call_id,user_operation_id,tool_name,args_hash,state,result_hash,result_summary,attempt,lease_owner,lease_expires_at " +
    "FROM assistant_tool_receipt WHERE user_id=? AND turn_id=? AND call_id=?"
  ).bind(userId, turnId, callId).first();
  if (row && (row.tool_name !== toolName || row.args_hash !== argsHash)) {
    return { error: "receipt-conflict", status: 409 };
  }
  if (!row) {
    /* A retried model round may mint a new provider call id. Reuse the existing logical
       receipt by tool + argument hash so a completed side effect cannot run again. */
    row = await env.DB.prepare(
      "SELECT call_id,user_operation_id,tool_name,args_hash,state,result_hash,result_summary,attempt,lease_owner,lease_expires_at " +
      "FROM assistant_tool_receipt WHERE user_id=? AND turn_id=? AND tool_name=? AND args_hash=?"
    ).bind(userId, turnId, toolName, argsHash).first();
  }
  if (!row) {
    if (renew) return { error: "lease-lost", status: 409 };
    const blockedAfterInsert = await toolReceiptExecutionBlocked(env, userId, userOperationId, now);
    return blockedAfterInsert
      ? blockedAfterInsert === "canceled"
        ? { error: "operation-canceled", state: "canceled", status: 409 }
        : { error: "operation-unavailable", state: "failed", status: 409 }
      : { error: "receipt-conflict", status: 409 };
  }
  const receiptCallId = row.call_id;
  if (row.state === "prepared" && row.lease_expires_at <= now) {
    /* prepared means a write may already have happened. Once its lease expires it is
       permanently uncertain: neither the old executor nor a new claim may revive it. */
    await env.DB.prepare(
      "UPDATE assistant_tool_receipt SET state='failed',result_summary=?,updated=? " +
      "WHERE user_id=? AND turn_id=? AND call_id=? AND state='prepared' AND lease_expires_at<=?"
    ).bind(UNCERTAIN_TOOL_SUMMARY, now, userId, turnId, receiptCallId, now).run();
    row = await env.DB.prepare(
      "SELECT call_id,user_operation_id,tool_name,args_hash,state,result_hash,result_summary,attempt,lease_owner,lease_expires_at " +
      "FROM assistant_tool_receipt WHERE user_id=? AND turn_id=? AND call_id=?"
    ).bind(userId, turnId, receiptCallId).first();
  }
  if (row.user_operation_id !== userOperationId) {
    if (renew) return { error: "lease-lost", status: 409 };
    const summary = parseResultSummary(row.result_summary);
    const immutableReplay = row.state === "completed" || row.state === "prepared" ||
      (row.state === "failed" && summary?.outcome === "uncertain");
    if (immutableReplay) return {
      state: row.state,
      call_id: row.call_id,
      result_hash: row.result_hash || null,
      result_summary: summary,
      attempt: Number(row.attempt || 1),
      lease_expires_at: row.lease_expires_at || null,
    };
    /* A cold recovery has a new calculation parent. Only the existing failed-attempt
       CAS below may transfer a known pre-effect failure after the old parent/billing
       closed. Completed/prepared/uncertain effects stay immutable across parents. */
    if (row.state !== "failed") return { error: "receipt-conflict", status: 409 };
  }
  if (renew) {
    if (row.lease_owner !== leaseOwner || Number(row.attempt) !== renewAttempt) {
      return { error: "lease-lost", status: 409 };
    }
    const renewed = await env.DB.prepare(
      "UPDATE assistant_tool_receipt SET lease_expires_at=?,updated=? " +
      "WHERE user_id=? AND turn_id=? AND user_operation_id=? AND call_id=? AND state IN ('running','prepared') " +
      "AND lease_owner=? AND attempt=? AND lease_expires_at>? " +
      "AND NOT EXISTS (SELECT 1 FROM ai_operation_cancel_intent WHERE user_id=? AND user_operation_id=? AND expires_at>?) " +
      "AND EXISTS (SELECT 1 FROM ai_user_operation WHERE user_id=? AND user_operation_id=? AND state='running')"
    ).bind(
      leaseExpiresAt, now, userId, turnId, userOperationId, receiptCallId, leaseOwner, renewAttempt, now,
      userId, userOperationId, now, userId, userOperationId,
    ).run();
    if (renewed.meta?.changes === 1) {
      return { state: row.state, call_id: receiptCallId, attempt: renewAttempt, lease_expires_at: leaseExpiresAt };
    }
    row = await env.DB.prepare(
      "SELECT call_id,user_operation_id,tool_name,args_hash,state,result_hash,result_summary,attempt,lease_owner,lease_expires_at " +
      "FROM assistant_tool_receipt WHERE user_id=? AND turn_id=? AND call_id=?"
    ).bind(userId, turnId, receiptCallId).first();
    return {
      error: "lease-lost",
      status: 409,
      state: row?.state,
      call_id: receiptCallId,
      result_hash: row?.result_hash || null,
      result_summary: parseResultSummary(row?.result_summary),
      attempt: Number(row?.attempt || renewAttempt),
      lease_expires_at: row?.lease_expires_at || null,
    };
  }
  const failedSummary = row.state === "failed" ? parseResultSummary(row.result_summary) : null;
  if (row.state === "failed" && failedSummary?.outcome !== "uncertain") {
    /* 已确认在副作用前失败的调用可以原身份重试；prepared 后失联会被标为 uncertain，
       永远不会进入这里。条件更新保证多个标签页中只有一个拿到下一 attempt。 */
    const retried = await env.DB.prepare(
      "UPDATE assistant_tool_receipt SET state='running',attempt=attempt+1,user_operation_id=?,lease_owner=?,lease_expires_at=?," +
      "result_hash=NULL,result_summary=NULL,updated=?,expires_at=? WHERE user_id=? AND turn_id=? AND call_id=? " +
      "AND state='failed' AND attempt=? AND user_operation_id=? " +
      "AND (user_operation_id=? OR (EXISTS (SELECT 1 FROM ai_user_operation previous " +
      "WHERE previous.user_id=assistant_tool_receipt.user_id AND previous.user_operation_id=assistant_tool_receipt.user_operation_id " +
      "AND previous.state IN ('completed','failed','canceled')) AND NOT EXISTS (SELECT 1 FROM credit_reservation previous_bill " +
      "WHERE previous_bill.user_id=assistant_tool_receipt.user_id AND previous_bill.operation_id=assistant_tool_receipt.user_operation_id " +
      "AND previous_bill.state IN ('pending','reserved')))) " +
      "AND NOT EXISTS (SELECT 1 FROM ai_operation_cancel_intent " +
      "WHERE user_id=? AND user_operation_id=? AND expires_at>?) AND EXISTS (SELECT 1 FROM ai_user_operation " +
      "WHERE user_id=? AND user_operation_id=? AND state='running') RETURNING attempt"
    ).bind(
      userOperationId, leaseOwner, leaseExpiresAt, now, expiresAt,
      userId, turnId, receiptCallId, Number(row.attempt), row.user_operation_id, userOperationId,
      userId, userOperationId, now, userId, userOperationId,
    ).first();
    if (retried) {
      return {
        state: "claimed",
        call_id: receiptCallId,
        attempt: Number(retried.attempt),
        lease_expires_at: leaseExpiresAt,
        retry: true,
      };
    }
    row = await env.DB.prepare(
      "SELECT call_id,user_operation_id,tool_name,args_hash,state,result_hash,result_summary,attempt,lease_owner,lease_expires_at " +
      "FROM assistant_tool_receipt WHERE user_id=? AND turn_id=? AND call_id=?"
    ).bind(userId, turnId, receiptCallId).first();
    if (row.user_operation_id !== userOperationId) return { error: "receipt-conflict", status: 409 };
  }
  if (row.state === "running" && row.lease_owner === leaseOwner && row.lease_expires_at > now) {
    /* 同一 owner 的普通 claim 也不能再次拿到执行权。否则同一页面里的两个重入调用
       会同时收到 claimed，并发执行相同副作用。只有明确的 renew 可以延长现有租约；
       普通重复请求只读取当前 running 状态，等原执行者发布终态。 */
    return {
      state: row.state,
      call_id: receiptCallId,
      attempt: Number(row.attempt),
      lease_expires_at: row.lease_expires_at,
    };
  }
  if (row.state === "running" && row.lease_expires_at <= now) {
    const taken = await env.DB.prepare(
      "UPDATE assistant_tool_receipt SET attempt=attempt+1,lease_owner=?,lease_expires_at=?,updated=? " +
      "WHERE user_id=? AND turn_id=? AND call_id=? AND state='running' AND lease_expires_at<=? " +
      "AND user_operation_id=? AND NOT EXISTS (SELECT 1 FROM ai_operation_cancel_intent " +
      "WHERE user_id=? AND user_operation_id=? AND expires_at>?) AND EXISTS (SELECT 1 FROM ai_user_operation " +
      "WHERE user_id=? AND user_operation_id=? AND state='running') RETURNING attempt"
    ).bind(
      leaseOwner, leaseExpiresAt, now, userId, turnId, receiptCallId, now,
      userOperationId, userId, userOperationId, now,
      userId, userOperationId,
    ).first();
    if (taken) {
      console.log(JSON.stringify({ event: "tool_receipt_lease_takeover", turnId, callId: receiptCallId, attempt: taken.attempt }));
      return { state: "claimed", call_id: receiptCallId, attempt: Number(taken.attempt), lease_expires_at: leaseExpiresAt, takeover: true };
    }
    row = await env.DB.prepare(
      "SELECT call_id,state,result_hash,result_summary,attempt,lease_owner,lease_expires_at FROM assistant_tool_receipt " +
      "WHERE user_id=? AND turn_id=? AND call_id=?"
    ).bind(userId, turnId, receiptCallId).first();
  }
  return {
    state: row.state,
    call_id: receiptCallId,
    result_hash: row.result_hash || null,
    result_summary: parseResultSummary(row.result_summary),
    attempt: Number(row.attempt || 1),
    lease_expires_at: row.lease_expires_at || null,
  };
}

/**
 * 写工具在真正触发副作用前先把服务端 receipt 推进 prepared。prepared 是一道
 * at-most-once 栅栏：浏览器若在副作用后、发布 completed 前崩溃，刷新只能展示
 * “结果待确认”，不能接管后再次执行。读工具没有副作用，仍可依租约安全接管。
 */
async function prepareToolReceipt(env, userId, body) {
  const turnId = String(body.turn_id || "");
  const userOperationId = String(body.user_operation_id || turnId);
  const callId = String(body.call_id || "");
  const leaseOwner = String(body.lease_owner || "");
  const attempt = Number(body.attempt);
  if (!OPERATION_ID_RE.test(turnId) || !OPERATION_ID_RE.test(userOperationId) ||
      !receiptParentMatchesTurn(turnId, userOperationId) || !OPERATION_ID_RE.test(callId) || !OPERATION_ID_RE.test(leaseOwner) ||
      !Number.isSafeInteger(attempt) || attempt < 1) {
    return { error: "bad-receipt", status: 400 };
  }
  const now = new Date().toISOString();
  await env.DB.prepare(
    "UPDATE assistant_tool_receipt SET state='failed',result_summary=?,updated=? " +
    "WHERE user_id=? AND turn_id=? AND call_id=? AND state='prepared' AND lease_expires_at<=?"
  ).bind(UNCERTAIN_TOOL_SUMMARY, now, userId, turnId, callId, now).run();
  await env.DB.prepare(
    "UPDATE assistant_tool_receipt SET state='prepared',updated=? " +
    "WHERE user_id=? AND turn_id=? AND user_operation_id=? AND call_id=? AND state='running' AND lease_owner=? AND attempt=? " +
    "AND lease_expires_at>? " +
    "AND NOT EXISTS (SELECT 1 FROM ai_operation_cancel_intent WHERE user_id=? AND user_operation_id=? AND expires_at>?) " +
    "AND EXISTS (SELECT 1 FROM ai_user_operation WHERE user_id=? AND user_operation_id=? AND state='running')"
  ).bind(
    now, userId, turnId, userOperationId, callId, leaseOwner, attempt, now,
    userId, userOperationId, now, userId, userOperationId,
  ).run();
  const row = await env.DB.prepare(
    "SELECT user_operation_id,state,result_hash,result_summary,attempt,lease_owner,lease_expires_at FROM assistant_tool_receipt " +
    "WHERE user_id=? AND turn_id=? AND call_id=?"
  ).bind(userId, turnId, callId).first();
  if (!row) {
    if (await toolReceiptExecutionBlocked(env, userId, userOperationId, now)) {
      return { error: "operation-canceled", status: 409 };
    }
    return { error: "not-found", status: 404 };
  }
  if (row.user_operation_id !== userOperationId || row.state !== "prepared" ||
      row.lease_owner !== leaseOwner || Number(row.attempt) !== attempt || row.lease_expires_at <= now) {
    return { error: "lease-lost", status: 409 };
  }
  return { state: "prepared", attempt: Number(row.attempt), lease_expires_at: row.lease_expires_at };
}

async function toolReceiptStatus(env, userId, body) {
  const turnId = String(body.turn_id || "");
  if (!OPERATION_ID_RE.test(turnId)) return { error: "bad-receipt", status: 400 };
  const now = new Date().toISOString();
  await env.DB.prepare(
    "UPDATE assistant_tool_receipt SET state='failed',result_summary=?,updated=? " +
    "WHERE user_id=? AND turn_id=? AND state='prepared' AND lease_expires_at<=?"
  ).bind(UNCERTAIN_TOOL_SUMMARY, now, userId, turnId, now).run();
  const rows = await env.DB.prepare(
    "SELECT call_id,tool_name,state,result_hash,result_summary,attempt,lease_expires_at,updated FROM assistant_tool_receipt " +
    "WHERE user_id=? AND turn_id=? ORDER BY created,call_id"
  ).bind(userId, turnId).all();
  return {
    receipts: (rows.results || []).map((row) => ({
      ...row,
      result_summary: parseResultSummary(row.result_summary),
    })),
  };
}

async function completeToolReceipt(env, userId, body) {
  const turnId = String(body.turn_id || "");
  const userOperationId = String(body.user_operation_id || turnId);
  const callId = String(body.call_id || "");
  const state = String(body.state || "");
  const leaseOwner = String(body.lease_owner || "");
  const attempt = Number(body.attempt);
  if (!OPERATION_ID_RE.test(turnId) || !OPERATION_ID_RE.test(userOperationId) ||
      !receiptParentMatchesTurn(turnId, userOperationId) || !OPERATION_ID_RE.test(callId) || !OPERATION_ID_RE.test(leaseOwner) ||
      !Number.isSafeInteger(attempt) || attempt < 1 || !new Set(["completed", "failed", "canceled"]).has(state)) {
    return { error: "bad-receipt", status: 400 };
  }
  const serialized = body.result == null ? null : JSON.stringify(body.result);
  if (serialized && serialized.length > 256 * 1024) return { error: "receipt-too-big", status: 413 };
  const resultHash = await contentHash(serialized);
  const resultSummary = JSON.stringify({
    v: 1,
    outcome: body.result?.uncertain === true ? "uncertain" : state,
    missed: body.result?.missed === true,
    has_link: !!body.result?.link,
    has_ask: !!body.result?.ask,
    has_plan: !!body.result?.plan,
    has_diff: !!body.result?.diff,
  });
  const now = new Date().toISOString();
  await env.DB.prepare(
    "UPDATE assistant_tool_receipt SET state='failed',result_summary=?,updated=? " +
    "WHERE user_id=? AND turn_id=? AND call_id=? AND state='prepared' AND lease_expires_at<=?"
  ).bind(UNCERTAIN_TOOL_SUMMARY, now, userId, turnId, callId, now).run();
  const completionGuard = state === "completed"
    ? " AND lease_expires_at>?" +
      " AND NOT EXISTS (SELECT 1 FROM ai_operation_cancel_intent WHERE user_id=? AND user_operation_id=? AND expires_at>?)" +
      " AND EXISTS (SELECT 1 FROM ai_user_operation WHERE user_id=? AND user_operation_id=? AND state='running')"
    : "";
  const uncertainPreparedClosure = state === "completed" ? 0 : 1;
  const updated = await env.DB.prepare(
    "UPDATE assistant_tool_receipt SET state=?," +
    "result_hash=CASE WHEN state='prepared' AND ?=1 THEN NULL ELSE ? END," +
    "result_summary=CASE WHEN state='prepared' AND ?=1 THEN ? ELSE ? END,updated=? " +
    "WHERE user_id=? AND turn_id=? AND user_operation_id=? AND call_id=? " +
    "AND state IN ('running','prepared') AND lease_owner=? AND attempt=?" + completionGuard
  ).bind(
    state, uncertainPreparedClosure, resultHash,
    uncertainPreparedClosure, UNCERTAIN_TOOL_SUMMARY, resultSummary, now,
    userId, turnId, userOperationId, callId, leaseOwner, attempt,
    ...(completionGuard ? [now, userId, userOperationId, now, userId, userOperationId] : []),
  ).run();
  const row = await env.DB.prepare(
    "SELECT user_operation_id,state,result_hash,result_summary,attempt,lease_owner,lease_expires_at FROM assistant_tool_receipt " +
    "WHERE user_id=? AND turn_id=? AND call_id=?"
  ).bind(userId, turnId, callId).first();
  if (!row) {
    if (await toolReceiptExecutionBlocked(env, userId, userOperationId, now)) {
      return { error: "operation-canceled", status: 409 };
    }
    return { error: "not-found", status: 404 };
  }
  if (row.user_operation_id !== userOperationId) return { error: "receipt-conflict", status: 409 };
  const current = {
    state: row.state,
    result_hash: row.result_hash || null,
    result_summary: parseResultSummary(row.result_summary),
    attempt: Number(row.attempt),
    lease_expires_at: row.lease_expires_at,
  };
  /* Identity is checked after every CAS even when another request already reached a
     terminal state. Otherwise attempt 1 could receive attempt 2's completed response
     and falsely report that its stale result was accepted. */
  if (row.lease_owner !== leaseOwner || Number(row.attempt) !== attempt) {
    return { error: "lease-lost", status: 409, ...current };
  }
  if (updated.meta?.changes !== 1 && row.state !== state) {
    return { error: "lease-lost", status: 409, ...current };
  }
  return {
    ...current,
    /* Return the caller's in-memory result only when this request won the terminal CAS.
       A later replay receives metadata, never a D1-restored content body. */
    ...(updated.meta?.changes === 1 && body.result != null && current.result_summary?.outcome !== "uncertain"
      ? { result: body.result }
      : {}),
  };
}
/** gate 的后半段：登录态已经验好，额度与计费照旧。err 给 WebSocket 这类
 *  发不了 HTTP 状态码的通道辨因用。 */

async function recoverAiOperations(env) {
  if (!env.DB) return { settling: 0, failed: 0, released: 0, held: 0, batches: 0 };
  const now = new Date();
  const nowIso = now.toISOString();
  const settlingBefore = new Date(now.getTime() - 60_000).toISOString();
  const runningBefore = new Date(now.getTime() - 20 * 60_000).toISOString();
  let settling = 0;
  let failed = 0;
  let released = 0;
  let held = 0;
  let batches = 0;
  let pending = 0;
  const uncertainReceipts = await env.DB.prepare(
    "UPDATE assistant_tool_receipt SET state='failed',result_summary=?,updated=? " +
    "WHERE state='prepared' AND lease_expires_at<=?"
  ).bind(UNCERTAIN_TOOL_SUMMARY, nowIso, nowIso).run();
  /* 一次 cron 最多排空 1000 条。每批成功后其 reservation/state 会退出查询；若底层
     持续失败则在十批后有界退出，下一次 cron 继续，不会让一个坏行饿死整队。 */
  for (let batchIndex = 0; batchIndex < 10; batchIndex += 1) {
    batches += 1;
    const rows = await env.DB.prepare(
      "SELECT o.user_id,o.operation_id,o.billing_operation_id,o.state,o.attempt,o.result_valid,o.billing_action,o.reservation_id," +
      "r.request_id,r.user_id AS reservation_user_id,r.state AS reservation_state " +
      "FROM ai_operation o LEFT JOIN credit_reservation r ON " +
      "(r.request_id=o.reservation_id OR (r.user_id=o.user_id AND r.operation_id=o.billing_operation_id)) " +
      "WHERE (o.state='settling' AND o.updated<?) OR (o.state='running' AND o.updated<?) " +
      "OR (o.state IN ('failed','canceled') AND r.state='reserved' AND (o.billing_action IS NULL " +
      "OR o.billing_action<>'hold' OR NOT EXISTS (SELECT 1 FROM ai_user_operation parent " +
      "WHERE parent.user_id=o.user_id AND parent.user_operation_id=o.billing_operation_id AND parent.state='running'))) " +
      "OR (o.state='completed' AND r.state='reserved' AND (o.billing_action IS NULL OR o.billing_action<>'hold' " +
      "OR (o.updated<? AND NOT EXISTS (SELECT 1 FROM ai_operation active WHERE active.user_id=o.user_id " +
      "AND active.billing_operation_id=o.billing_operation_id AND active.state IN ('running','settling')) " +
      "AND NOT EXISTS (SELECT 1 FROM assistant_tool_receipt receipt WHERE receipt.user_id=o.user_id " +
      "AND receipt.turn_id=o.billing_operation_id AND receipt.state IN ('running','prepared') " +
      "AND receipt.lease_expires_at>?)))) " +
      "ORDER BY CASE o.state WHEN 'settling' THEN 0 WHEN 'failed' THEN 1 WHEN 'canceled' THEN 1 " +
      "WHEN 'running' THEN 2 ELSE 3 END,o.updated,o.operation_id LIMIT 100"
    ).bind(settlingBefore, runningBefore, runningBefore, nowIso).all();
    const batchRows = rows.results || [];
    if (!batchRows.length) break;
    let progressed = false;
    for (const row of batchRows) {
      try {
      const reservation = row.request_id
        ? { requestId: row.request_id, userId: row.reservation_user_id || row.user_id }
        : null;
      const shouldSettle = (row.state === "settling" || row.state === "completed") &&
        row.result_valid === 1 && (row.billing_action === "settle" || row.billing_action == null);
      if (shouldSettle) {
        const recoveredAt = new Date().toISOString();
        const recoveredStatements = [];
        let settlementIndex = -1;
        if (reservation) {
          settlementIndex = recoveredStatements.length;
          recoveredStatements.push(env.DB.prepare(
            "UPDATE credit_reservation SET state='settled',action=?,updated=?,reason='recovered-valid-result' " +
            "WHERE request_id=? AND state='reserved'"
          ).bind(await reservationSummaryAction(env, reservation.requestId), recoveredAt, reservation.requestId));
        }
        recoveredStatements.push(env.DB.prepare(
          "UPDATE ai_operation SET state='completed',reservation_id=COALESCE(reservation_id,?),updated=? " +
          "WHERE user_id=? AND operation_id=? AND state IN ('settling','completed') AND attempt=? " +
          (reservation ? "AND EXISTS (SELECT 1 FROM credit_reservation WHERE request_id=? AND state='settled')" : "")
        ).bind(
          row.request_id || null, recoveredAt, row.user_id, row.operation_id, row.attempt,
          ...(reservation ? [reservation.requestId] : []),
        ));
        recoveredStatements.push(env.DB.prepare(
          "UPDATE ai_user_operation SET state='completed',terminal_operation_id=?,updated=? " +
          "WHERE user_id=? AND user_operation_id=? AND state='running' AND kind IN ('agent','live') " +
          "AND EXISTS (SELECT 1 FROM ai_operation WHERE user_id=? AND operation_id=? " +
          "AND state='completed' AND result_valid=1)"
        ).bind(
          row.operation_id, recoveredAt, row.user_id, row.billing_operation_id,
          row.user_id, row.operation_id,
        ));
        const recoveredResults = await env.DB.batch(recoveredStatements);
        if (settlementIndex >= 0 && recoveredResults[settlementIndex]?.meta?.changes === 1) {
          await settleReferralExperience(env, reservation.userId, recoveredAt);
        }
        settling += 1;
        progressed = true;
        continue;
      }
      if (row.state === "completed" && row.billing_action === "hold") {
        /* 复合工作流的子步骤已经全部完成、只是客户端在调用 /complete 前失联时，
           这些 hold 不是应退款的孤儿。先让服务端用完整子操作事实完成父操作；只有
           子步骤确实不完整时，后面的失联分支才释放预留。否则两个成功步骤会先被
           本循环退款，随后父操作又因“无可结算预留”被标成取消。 */
        const parent = await env.DB.prepare(
          "SELECT kind,state FROM ai_user_operation WHERE user_id=? AND user_operation_id=?"
        ).bind(row.user_id, row.billing_operation_id).first();
        if (parent && new Set(["jd", "resume_vision", "job"]).has(parent.kind)) {
          if (parent.state === "running") {
            const completedParent = await completeUserOperation(env, row.user_id, row.billing_operation_id);
            if (completedParent.ok && completedParent.state === "completed") {
              progressed = true;
              continue;
            }
            if (completedParent.billing_pending) {
              pending += 1;
              continue;
            }
          } else if (parent.state === "completed" && reservation?.requestId) {
            await settleReservation(env, reservation, "recovered-completed-parent");
            progressed = true;
            continue;
          }
        }
        /* 中间模型轮本来就要继续占着父预留。只有整个父操作已失联、也没有活动工具
           lease 时才释放；正常的多轮 Agent 不会被定时器提前结算。 */
        const active = await env.DB.prepare(
          "SELECT 1 AS active WHERE EXISTS (SELECT 1 FROM ai_operation WHERE user_id=? " +
          "AND billing_operation_id=? AND state IN ('running','settling')) OR EXISTS (" +
          "SELECT 1 FROM assistant_tool_receipt WHERE user_id=? AND turn_id=? AND state='running' " +
          "AND lease_expires_at>?)"
        ).bind(row.user_id, row.billing_operation_id, row.user_id, row.billing_operation_id, new Date().toISOString()).first();
        if (active?.active) {
          held += 1;
          continue;
        }
      }
      const failedAt = new Date().toISOString();
      const failedStatements = [];
      if (reservation) failedStatements.push(env.DB.prepare(
        "UPDATE credit_reservation SET state='released',updated=?,reason='recovered-without-valid-result' " +
        "WHERE request_id=? AND state='reserved'"
      ).bind(failedAt, reservation.requestId));
      if (row.state === "running" || row.state === "settling") {
        failedStatements.push(env.DB.prepare(
          "UPDATE ai_operation SET state='failed',result_hash=NULL,result_summary=?,result_valid=0,billing_action='release',error='stale-without-valid-result'," +
          "reservation_id=COALESCE(reservation_id,?),updated=? " +
          "WHERE user_id=? AND operation_id=? AND state IN ('running','settling') AND attempt=? " +
          (reservation ? "AND EXISTS (SELECT 1 FROM credit_reservation WHERE request_id=? AND state IN ('released','declined'))" : "")
        ).bind(
          await operationResultSummary("opaque", "", false), row.request_id || null, failedAt, row.user_id, row.operation_id, row.attempt,
          ...(reservation ? [reservation.requestId] : []),
        ));
      }
      if (failedStatements.length) await env.DB.batch(failedStatements);
      if (row.state === "running" || row.state === "settling") {
        failed += 1;
      } else {
        released += 1;
      }
      progressed = true;
      } catch (error) {
        pending += 1;
        console.log(JSON.stringify({
          event: "ai_operation_recovery_pending",
          operation: row.operation_id,
          reason: String((error && error.message) || error).slice(0, 160),
        }));
      }
    }
    if (batchRows.length < 100 || !progressed) break;
  }
  /* 子操作和账务恢复必须先于父操作超时判断。否则一个已交付、仅结算写入暂时失败的
     operation 会被年龄规则误判为取消，并把真实成本退回。 */
  const staleParents = await env.DB.prepare(
    "SELECT p.user_id,p.user_operation_id,p.kind FROM ai_user_operation p " +
    "WHERE p.state='running' AND p.updated<? AND NOT EXISTS (SELECT 1 FROM ai_operation o " +
    "WHERE o.user_id=p.user_id AND o.billing_operation_id=p.user_operation_id AND o.state='settling') " +
    "AND NOT EXISTS (SELECT 1 FROM ai_operation o WHERE o.user_id=p.user_id " +
    "AND o.billing_operation_id=p.user_operation_id AND o.state='running' AND o.updated>=?) " +
    "AND NOT EXISTS (SELECT 1 FROM assistant_tool_receipt receipt WHERE receipt.user_id=p.user_id " +
    "AND receipt.turn_id=p.user_operation_id AND receipt.state IN ('running','prepared') AND receipt.lease_expires_at>?) " +
    "ORDER BY p.updated,p.user_operation_id LIMIT 100"
  ).bind(runningBefore, runningBefore, nowIso).all();
  for (const parent of staleParents.results || []) {
    try {
      if (new Set(["jd", "resume_vision", "job"]).has(parent.kind)) {
        const completed = await completeUserOperation(env, parent.user_id, parent.user_operation_id);
        if (completed.ok && completed.state === "completed") continue;
      }
      if (new Set(["agent", "live"]).has(parent.kind)) {
        const terminal = await env.DB.prepare(
          "SELECT o.operation_id FROM ai_operation o JOIN credit_reservation r ON r.request_id=o.reservation_id " +
          "WHERE o.user_id=? AND o.billing_operation_id=? AND o.state='completed' AND o.result_valid=1 " +
          "AND o.billing_action='settle' AND r.state='settled' ORDER BY o.updated DESC LIMIT 1"
        ).bind(parent.user_id, parent.user_operation_id).first();
        if (terminal) {
          await env.DB.prepare(
            "UPDATE ai_user_operation SET state='completed',terminal_operation_id=?,updated=? " +
            "WHERE user_id=? AND user_operation_id=? AND state='running'"
          ).bind(terminal.operation_id, nowIso, parent.user_id, parent.user_operation_id).run();
          continue;
        }
      }
      await cancelUserOperation(env, parent.user_id, parent.user_operation_id, "stale-parent-operation");
    } catch (error) {
      pending += 1;
      console.log(JSON.stringify({
        event: "parent_operation_recovery_pending",
        operation: parent.user_operation_id,
        reason: String((error && error.message) || error).slice(0, 160),
      }));
    }
  }
  return {
    settling,
    failed,
    released,
    held,
    pending,
    uncertain: (uncertainReceipts.meta && uncertainReceipts.meta.changes) || 0,
    batches,
  };
}


export {
  OPERATION_ID_RE, OPERATION_REPLAY_MS, OPERATION_RECORD_RETENTION_MS,
  TOOL_RECEIPT_LEASE_MS, TEXT_OPERATION_DONE, UNCERTAIN_TOOL_SUMMARY,
  registerOperationAbort, requestHash, contentHash, operationResultSummary,
  parseResultSummary, replayOperation, operationPendingResponse, readOperation,
  validateParentStep, waitOperation, claimOperation, beginUserOperation,
  completeUserOperation, abandonOperation, finalizeOperation, authoritativeBillingMode,
  cancelAiOperation, operationStatus, cancelUserOperation, cleanupAiOperationContent,
  claimToolReceipt, prepareToolReceipt, toolReceiptStatus, completeToolReceipt,
  recoverAiOperations,
};
