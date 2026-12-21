/* ============================================================================
   服务端生成
   ----------------------------------------------------------------------------
   这个文件替掉了「在浏览器里拼提示词，再把拼好的整段发给模型」那条路。

   为什么必须换：仓库是私有的，**构建出来的前端包却是公开可读的**。它就挂在
   greenroom.ungetsu.net 上，任何人开一次 devtools 就能把话术整段抄走。怎么问、
   问什么、判什么，是这个产品真正值钱的那部分，不该随页面发出去。

   所以提示词只住在 prompts/tasks.json，由托管 Worker 的 /api/gen 渲染。这边只交
   两样东西：任务名，和这一次的材料——材料本来
   就是用户自己的简历、招聘信息、邮件正文，没有秘密。

   **没有本地兜底。** 留一条「后端没有这个接口就用本地提示词」的退路，等于提示词
   仍要打包进前端，等于没修。代价是发布必须成对：worker 要先于、或至少同批于前端
   上线，否则这几件事会整体报错。

   模型由我们出：密钥在服务端，这条路上不带任何用户自己的密钥或服务商地址。
   ============================================================================ */

import {
  ApiError,
  createHostedOperation,
  getBackend,
  fetchWithRetry,
  paidOperationHeaders,
  classifyHttp,
  apiUrl,
} from "./api";
import { freshToken, getSession } from "./auth";
import { refreshCredits } from "./credits";
import { extractJson } from "./model";

const OPERATION_ERROR_SENTINEL = "\n\u001eGR_OPERATION_ERROR:";
/* 取消是可恢复工作流，但每一次 HTTP 尝试仍必须有硬边界。否则服务端接受连接后不再
   返回时会永久占住 Agent 的 single-flight，账号级结清也就永远挡住下一次收费请求。 */
const CANCEL_REQUEST_TIMEOUT_MS = 8_000;

export interface GenOpts {
  /** Domain schemas participate in the existing bounded invalid-result retry. */
  validate?: (value: unknown) => boolean;
  signal?: AbortSignal;
  /** 超时（毫秒）。整份简历改写这类活会慢，默认给得宽 */
  timeoutMs?: number;
  /** 一次业务生成的稳定身份。HTTP 重试、终态对账和扣费都复用它。 */
  operationId?: string;
  /** 用户动作的父身份。Agent 的多次模型 round 共享这一条预留与最终结算。 */
  userOperationId?: string;
  /** 只由 genJson 在已存结果无法解析时使用；服务端核对旧结果后才允许新尝试。 */
  invalidResultRetry?: boolean;
}

interface AgentRoundOpts extends Omit<GenOpts, "signal" | "userOperationId"> {
  agent?: "console" | "workflow_intent" | "compact";
  signal: AbortSignal;
  userOperationId: string;
  input?: GenInput;
  onDelta?: (piece: string) => void;
}

function requireCancellationOwner(opts: GenOpts, endpoint: string): void {
  /* 带外部 signal 的流式请求不能处在“有人能 abort、却没人能收口远端父操作”的中间
     状态。现有 genStream 只由 JobCtl 调用，agentRound 只由 Agent turn 调用；两条类型
     路径都强制 userOperationId，这里再守住运行时/旧 bundle 的边界。 */
  if (opts.signal && !opts.userOperationId) {
    throw new ApiError("bad-reply", `${endpoint} cancellation owner missing`);
  }
}

/** 一次生成要交的材料。值都当字符串塞进提示词的占位里 */
export type GenInput = Record<string, string | number | undefined>;

/* 两个信号合成一个：调用方给的取消 + 我们自己的超时。任一触发都中断请求。
   导出是给 lib/vision.ts 用的：读图走自己的端点，但超时与取消的合成规矩得是同一份，
   各写一遍必然有一处漏掉 signal.reason，那会把超时报成用户取消（界面上什么都不显示）。 */
export function withTimeout(signal: AbortSignal | undefined, ms: number) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(new DOMException("timeout", "TimeoutError")), ms);
  const relay = () => ac.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) relay();
    else signal.addEventListener("abort", relay, { once: true });
  }
  return {
    signal: ac.signal,
    done() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", relay);
    },
  };
}

async function headersFor(): Promise<Record<string, string>> {
  /* 托管站不支持自己配模型：模型由我们选、密钥在服务端，所以这里不再往外带任何
     密钥或服务商地址的请求头。 */
  const h: Record<string, string> = { "Content-Type": "application/json" };
  const token = await freshToken().catch(() => null);
  if (!token) throw new ApiError("login", "要登录才能用模型");
  h.Authorization = "Bearer " + token;
  return h;
}

function cancelHeadersFor(): Record<string, string> {
  /* 取消用于释放已经存在的服务端操作，不能为了“更新”令牌再引入一个无界网络等待。
     直接使用当前会话令牌：令牌仍有效时 Worker 可立即清理；已过期时返回 401 并保留
     pending，等登录状态恢复后重进。这样 8 秒硬边界覆盖取消路径上的全部网络 I/O。 */
  const token = getSession()?.access_token;
  if (!token) throw new ApiError("login", "要登录才能取消操作");
  return { "Content-Type": "application/json", Authorization: "Bearer " + token };
}

function operationId(scope: string, supplied?: string): string {
  return createHostedOperation(scope, { operationId: supplied }).operationId;
}

async function post(task: string, input: GenInput, opts: GenOpts): Promise<{
  response: Response;
  timeout: ReturnType<typeof withTimeout>;
  operationId: string;
}> {
  const op = operationId(`gen:${task}`, opts.operationId);
  const head = await paidOperationHeaders(createHostedOperation(`gen:${task}`, {
    operationId: op,
    userOperationId: opts.userOperationId || op,
  }));
  if (opts.invalidResultRetry) head["X-Greenroom-Retry-Reason"] = "invalid-result";
  const base = apiUrl();
  const t = withTimeout(opts.signal, opts.timeoutMs ?? 900_000);
  try {
    /* 归类和重试统一在 api.ts（classifyHttp / fetchWithRetry），别在这里另判一遍：
       各判各的就会漏掉 error 是对象的那种报文。 */
    const r = await fetchWithRetry(
      base + "/api/gen",
      { method: "POST", headers: head, body: JSON.stringify({ task, input }), signal: t.signal },
      { signal: t.signal }
    );
    /* 这一轮花掉的 credits 是服务端扣的，界面上的余额得跟着变。不等它。 */
    void refreshCredits();
    return { response: r, timeout: t, operationId: op };
  } catch (e) {
    t.done();
    if (t.signal.aborted && !opts.userOperationId) {
      /* 显式 userOperationId 才代表上层拥有远端收口；独立 JSON 生成会在 genJson
         建立自己的所有者，不能把一个普通 AbortSignal 当作持久工作流。 */
      await cancelRemoteOperation(op, opts.userOperationId || op, undefined, undefined, "timeout");
    }
    if (e instanceof ApiError) {
      if (e.kind === "timeout" && !e.timeoutPhase) {
        throw new ApiError("timeout", e.message, e.status, "connect");
      }
      throw e;
    }
    if (opts.signal?.aborted) throw new ApiError("aborted", "已取消");
    if (t.signal.aborted || (e instanceof Error && e.name === "TimeoutError")) {
      throw new ApiError("timeout", "模型响应超时", undefined, "connect");
    }
    throw new ApiError("offline", e instanceof Error ? e.message : String(e));
  }
}

export interface OperationStatus {
  operation_id: string;
  billing_operation_id?: string;
  endpoint?: string;
  parent_kind?: "agent" | "jd" | "resume_vision" | "job" | "live";
  state: "running" | "settling" | "completed" | "failed" | "canceled" | "not-found";
  attempt?: number;
  /** 内容不进入执行记录；仅返回不可逆摘要和固定结构统计。 */
  result_hash?: string | null;
  result_summary?: {
    v: 1;
    kind: "agent" | "opaque";
    valid: boolean;
    bytes: number;
    text_chars?: number;
    call_count?: number;
    done?: boolean;
  } | null;
  result_valid?: 0 | 1 | null;
  billing_action?: "settle" | "hold" | "release" | null;
  billing_state?: "pending" | "reserved" | "settled" | "released" | "declined" | "exempt" | null;
  billing_pending?: boolean;
  content_type?: string | null;
  error?: string | null;
  replayable?: boolean;
}

export interface OperationCancelResult {
  ok: boolean;
  state: "running" | "completed" | "failed" | "canceled";
  billing_state?: "pending" | "reserved" | "settled" | "released" | "declined" | "exempt" | null;
  billing_pending?: boolean;
  operations?: string[];
}

const OPERATION_STATES = new Set<OperationStatus["state"]>([
  "running",
  "settling",
  "completed",
  "failed",
  "canceled",
  "not-found",
]);

function isOperationStatus(value: unknown): value is OperationStatus {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<OperationStatus>;
  return typeof row.operation_id === "string"
    && OPERATION_STATES.has(row.state as OperationStatus["state"])
    && (row.billing_pending === undefined || typeof row.billing_pending === "boolean");
}

function isOperationCancelResult(value: unknown): value is OperationCancelResult {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<OperationCancelResult>;
  return row.ok === true
    && new Set(["running", "completed", "failed", "canceled"]).has(String(row.state || ""))
    && typeof row.billing_pending === "boolean";
}

export function receiptTurnForOperation(userOperationId: string, explicit?: string): string {
  if (explicit) return explicit;
  const standalone = /^run:(.+)$/.exec(userOperationId);
  if (standalone?.[1]) return standalone[1];
  return userOperationId.replace(/:delivery:\d+$/, "");
}

export async function operationStatuses(operationIds: string[]): Promise<OperationStatus[]> {
  const ids = [...new Set(operationIds.filter(Boolean))];
  if (!ids.length) return [];
  const base = apiUrl();
  const headers = await headersFor();
  const statuses: OperationStatus[] = [];
  /* D1 的绑定参数有上限，所以按固定页宽取；页宽只影响一次请求大小，不影响是否继续。
     旧实现 slice(0, 20) 会永久漏掉第 21 个以后的子操作，批量任务刷新后无法收口。 */
  for (let offset = 0; offset < ids.length; offset += 50) {
    const response = await fetch(base + "/api/operations/status", {
      method: "POST",
      headers,
      body: JSON.stringify({ operation_ids: ids.slice(offset, offset + 50) }),
    });
    if (!response.ok) throw classifyHttp(response.status, await response.text().catch(() => ""));
    const body = await response.json().catch(() => null) as { operations?: unknown } | null;
    const page = body?.operations;
    const expected = ids.slice(offset, offset + 50);
    if (!Array.isArray(page) || page.length !== expected.length || !page.every(isOperationStatus) ||
        page.some((row, index) => row.operation_id !== expected[index])) {
      throw new ApiError("bad-reply", "操作状态结果不完整", response.status);
    }
    statuses.push(...page);
  }
  return statuses;
}

export async function cancelRemoteOperation(
  operationId: string,
  userOperationId = operationId,
  receiptTurnId?: string,
  signal?: AbortSignal,
  reason: "user" | "timeout" = "user",
): Promise<OperationCancelResult> {
  if (!operationId) throw new ApiError("bad-reply", "取消操作缺少身份");
  const attempt = withTimeout(signal, CANCEL_REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(apiUrl("/api/operations/cancel"), {
      method: "POST",
      headers: cancelHeadersFor(),
      body: JSON.stringify({
        operation_id: operationId,
        user_operation_id: userOperationId,
        turn_id: receiptTurnForOperation(userOperationId, receiptTurnId),
        reason,
      }),
      keepalive: true,
      signal: attempt.signal,
    });
    const raw = await response.text().catch(() => "");
    if (!response.ok) throw classifyHttp(response.status, raw);
    let result: unknown;
    try { result = JSON.parse(raw); }
    catch { throw new ApiError("bad-reply", "取消结果不完整", response.status); }
    if (!isOperationCancelResult(result)) {
      throw new ApiError("bad-reply", "取消结果不完整", response.status);
    }
    return result;
  } catch (error) {
    if (signal?.aborted) throw signal.reason ?? error;
    if (attempt.signal.aborted) throw new ApiError("offline", "取消请求超时");
    throw error;
  } finally {
    attempt.done();
  }
}

export async function clearRemoteOperationContent(): Promise<void> {
  const response = await fetch(apiUrl("/api/operations/clear-content"), {
    method: "POST",
    headers: await headersFor(),
    body: "{}",
  });
  if (!response.ok) throw new ApiError("server", `operation cleanup ${response.status}`, response.status);
}

/** 边出边显示。给「贴职位描述生成」这类要让人看见进度的地方用。 */
export async function* genStream(task: string, input: GenInput, opts: GenOpts = {}): AsyncGenerator<string, void, unknown> {
  requireCancellationOwner(opts, "stream");
  const op = operationId(`gen:${task}`, opts.operationId);
  const { response: r, timeout: t } = await post(task, input, { ...opts, operationId: op });
  if (!r.body) {
    t.done();
    throw new ApiError("bad-reply", "服务端没有返回内容");
  }
  const reader = r.body.getReader();
  /* 用户取消与总超时都要覆盖正文读取。远端父操作由上层持久 turn 生命周期收口；
     这里仅关闭响应体，避免传输层与业务层各发一次取消。 */
  let readerCancellation: Promise<void> | null = null;
  const onAbort = () => {
    readerCancellation ??= reader.cancel();
  };
  if (t.signal.aborted) onAbort();
  else t.signal.addEventListener("abort", onAbort, { once: true });
  const dec = new TextDecoder();
  let pending = "";
  let received = false;
  try {
    for (;;) {
      if (t.signal.aborted) throw t.signal.reason;
      const { done, value } = await reader.read();
      if (done) break;
      received = true;
      // stream: true —— 半个多字节字符会跨块，必须让解码器接着上一块
      pending += dec.decode(value, { stream: true });
      const errorAt = pending.indexOf(OPERATION_ERROR_SENTINEL);
      if (errorAt >= 0) {
        if (errorAt > 0) yield pending.slice(0, errorAt);
        throw new ApiError("offline", "模型响应未能完整结束");
      }
      const safe = Math.max(0, pending.length - 128);
      if (safe) {
        yield pending.slice(0, safe);
        pending = pending.slice(safe);
      }
    }
    if (t.signal.aborted) throw t.signal.reason;
    pending += dec.decode();
    const errorAt = pending.indexOf(OPERATION_ERROR_SENTINEL);
    if (errorAt >= 0) {
      if (errorAt > 0) yield pending.slice(0, errorAt);
      throw new ApiError("offline", "模型响应未能完整结束");
    }
    if (pending) yield pending;
  } catch (e) {
    if (opts.signal?.aborted) throw new ApiError("aborted", "已取消");
    if (t.signal.aborted) {
      if (!opts.signal) await cancelRemoteOperation(op, opts.userOperationId || op, undefined, undefined, "timeout");
      throw new ApiError("timeout", "模型响应超时", undefined, received ? "body" : "first-byte");
    }
    if (e instanceof ApiError) throw e;
    throw new ApiError("offline", e instanceof Error ? e.message : String(e));
  } finally {
    t.signal.removeEventListener("abort", onAbort);
    t.done();
    if (readerCancellation) await readerCancellation;
    try {
      reader.releaseLock();
    } catch {
      /* 已取消的读取器不让释放，无所谓 */
    }
  }
}

/** 要整段文本。不需要边出边显示的正文类任务用这条。 */
export async function genText(task: string, input: GenInput, opts: GenOpts = {}): Promise<string> {
  let out = "";
  for await (const piece of genStream(task, input, opts)) out += piece;
  return out;
}

/* ---- 指挥台那条对话 ---------------------------------------------------------- */

/** 模型要调一次工具。args 是它给的原始 JSON 串，可能是半截的，由调用方兜 */
export interface AgentCall {
  id: string;
  name: string;
  args: string;
}
/** 一轮里的一条消息。工具调用挂在助手轮上，工具结果是独立的一条 */
export interface AgentMsg {
  role: "user" | "assistant" | "tool";
  content: string;
  calls?: AgentCall[];
  /** 这条是哪一次调用的结果（tool 轮才有） */
  callId?: string;
}
export interface AgentRound {
  /** 这一轮说的话（可能为空——它决定先动手再说） */
  text: string;
  /** 这一轮要调的工具。空数组表示它说完了 */
  calls: AgentCall[];
}

/**
 * 一轮对话，模型可以选择调工具。
 *
 * 提示词和工具说明都在服务端（见 prompts/tasks.json 的 agents / tools），这边交的是
 * 对话本身、这一轮给它哪几件工具（只给名字）、以及几个界面上本来就看得见的清单
 * （有哪几屏、面试官有哪几种风格）——那些不是话术，但要拼进工具说明里。
 *
 * 正文照旧边出边给（onDelta），工具调用攒齐了一起回：参数不完整就没法真的去跑。
 */
export async function agentRound(
  messages: AgentMsg[],
  tools: string[],
  opts: AgentRoundOpts,
): Promise<AgentRound> {
  requireCancellationOwner(opts, "agent");
  const operation = operationId("agent", opts.operationId);
  const head = await paidOperationHeaders(createHostedOperation("agent", {
    operationId: operation,
    userOperationId: opts.userOperationId || operation,
  }));
  const base = apiUrl();
  const t = withTimeout(opts.signal, opts.timeoutMs ?? 120_000);
  let r: Response;
  try {
    /* 429／5xx／连不上会在 fetchWithRetry 里退避重试，仍然不成才抛。
       400/404/422 留在 server 并保住报文原文——agent.ts 的 looksLikeToolRefusal
       要靠那段原文认出「这家不支持工具调用」，换成字典文案它就瞎了。 */
    r = await fetchWithRetry(
      base + "/api/agent",
      {
        method: "POST",
        headers: head,
        body: JSON.stringify({ agent: opts.agent ?? "console", messages, tools, input: opts.input ?? {} }),
        signal: t.signal,
      },
      { signal: t.signal }
    );
  } catch (e) {
    t.done();
    if (t.signal.aborted && !opts.signal) {
      await cancelRemoteOperation(operation, opts.userOperationId || operation, undefined, undefined, "timeout");
    }
    if (e instanceof ApiError && e.kind === "timeout" && !e.timeoutPhase) {
      throw new ApiError("timeout", e.message, e.status, "connect");
    }
    throw e;
  }
  void refreshCredits();
  if (!r.body) {
    t.done();
    throw new ApiError("bad-reply", "服务端没有返回内容");
  }

  const reader = r.body.getReader();
  let readerCancellation: Promise<void> | null = null;
  const onAbort = () => {
    readerCancellation ??= reader.cancel();
  };
  if (t.signal.aborted) onAbort();
  else t.signal.addEventListener("abort", onAbort, { once: true });
  let text = "";
  let calls: AgentCall[] = [];
  let doneFrame = false;
  let received = false;
  const dec = new TextDecoder();
  let buf = "";
  try {
    for (;;) {
      if (t.signal.aborted) throw t.signal.reason;
      const { done, value } = await reader.read();
      if (done) break;
      received = true;
      buf += dec.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (payload === "[DONE]") {
          doneFrame = true;
          continue;
        }
        try {
          const j = JSON.parse(payload) as { delta?: string; calls?: AgentCall[]; error?: string };
          if (j.error) throw new ApiError("overloaded", "助手执行未能完整结束");
          if (j.delta) {
            text += j.delta;
            opts.onDelta?.(j.delta);
          }
          if (j.calls) calls = j.calls;
        } catch (e) {
          if (e instanceof ApiError) throw e;
          /* 只有遇到换行才会进入这里，所以这已经是一帧完整但损坏的响应，不能静默
             丢弃后把后续 DONE 当作成功；跨网络块的半帧仍留在 buf 中等待下一块。 */
          throw new ApiError("bad-reply", "助手响应格式不完整");
        }
      }
    }
    if (t.signal.aborted) throw t.signal.reason;
  } catch (e) {
    if (opts.signal?.aborted) throw new ApiError("aborted", "已取消");
    if (t.signal.aborted) {
      if (!opts.signal) {
        await cancelRemoteOperation(operation, opts.userOperationId || operation, undefined, undefined, "timeout");
      }
      throw new ApiError("timeout", "模型响应超时", undefined, received ? "body" : "first-byte");
    }
    if (e instanceof ApiError) throw e;
    throw new ApiError("offline", e instanceof Error ? e.message : String(e));
  } finally {
    t.signal.removeEventListener("abort", onAbort);
    t.done();
    if (readerCancellation) await readerCancellation;
    try {
      reader.releaseLock();
    } catch {
      /* 已取消的读取器不让释放，无所谓 */
    }
  }
  if (!doneFrame) throw new ApiError("bad-reply", "助手执行未能完整结束");
  return { text, calls };
}

/**
 * 边读边等：只要还在往外吐字节就不算超时，静默太久才断。
 *
 * 长输出不能用一条盖住整趟的总时限。判断岗位那一步输出预算五千 token，实测抽取那一步
 * （两千预算）就要四十多秒，判断这一步必然更久；一刀切成三分钟，正常跑完的一次也会被
 * 砍掉，用户看到的是「模型响应超时」，以为这个功能坏了。
 *
 * 静默多久算死由 idleMs 定。上游正常出字时两次字节之间是毫秒级，静默一分钟基本只剩
 * 连接断了或上游卡死两种可能。另留一个绝对上限兜底，防止上游一直滴字节吊着不结束。
 */
async function readAlive(r: Response, opts: GenOpts, idleMs = 60_000, capMs = 900_000): Promise<string> {
  if (!r.body) throw new ApiError("bad-reply", "服务端没有返回内容");
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let out = "";
  let idle: ReturnType<typeof setTimeout> | null = null;
  let dead = false;
  let received = false;
  const stop = () => {
    void reader.cancel().catch(() => {
      /* 已经关了就算了 */
    });
  };
  const arm = () => {
    if (idle) clearTimeout(idle);
    idle = setTimeout(() => {
      dead = true;
      stop();
    }, idleMs);
  };
  const cap = setTimeout(() => {
    dead = true;
    stop();
  }, capMs);
  const onAbort = () => stop();
  if (opts.signal?.aborted) onAbort();
  else opts.signal?.addEventListener("abort", onAbort, { once: true });
  arm();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received = true;
      arm();
      out += dec.decode(value, { stream: true });
    }
    out += dec.decode();
  } catch (e) {
    if (!dead && !opts.signal?.aborted) throw new ApiError("offline", e instanceof Error ? e.message : String(e));
  } finally {
    if (idle) clearTimeout(idle);
    clearTimeout(cap);
    opts.signal?.removeEventListener("abort", onAbort);
    try {
      reader.releaseLock();
    } catch {
      /* 已取消的读取器不让释放，无所谓 */
    }
  }
  if (opts.signal?.aborted) {
    const reason = opts.signal.reason;
    if (reason instanceof Error && reason.name === "TimeoutError") {
      throw new ApiError("timeout", "模型响应超时", undefined, received ? "body" : "first-byte");
    }
    throw new ApiError("aborted", "已取消");
  }
  if (dead) throw new ApiError("timeout", "模型响应超时", undefined, received ? "body" : "first-byte");
  return out;
}

/**
 * 要一段 JSON。
 *
 * 模型嘴上答应只输出 JSON，实际常常裹一层代码围栏、前面加句「好的，以下是」，
 * 所以这里仍按最宽的口子捞（extractJson）。「正文空了就把预算翻倍重来」那一层
 * 搬去了服务端——预算是注册表里的数，客户端不该有权改它。
 */
export async function genJson<T>(task: string, input: GenInput, opts: GenOpts = {}): Promise<T> {
  if (opts.signal?.aborted) throw new ApiError("aborted", "已取消");
  const operation = operationId(`gen:${task}`, opts.operationId);
  /* 独立生成拥有自己的服务端操作；有父身份的调用继续交给既有工作流取消。
     signal 只表达停止意图，不能证明有人会释放远端操作与预留。两个 JSON 尝试
     共用同一所有者，避免连接、正文与重试各发送一次取消。 */
  const owned = { ...opts, operationId: operation, userOperationId: opts.userOperationId || operation };
  try {
    try {
      return await genJsonOnce<T>(task, input, owned);
    } catch (e) {
      // 断流或不可解析的 JSON 只重试一次，并复用原操作；停止后不再启动新请求。
      if (opts.signal?.aborted || !(e instanceof ApiError) || (e.kind !== "bad-reply" && e.kind !== "offline")) throw e;
      return await genJsonOnce<T>(task, input, { ...owned, invalidResultRetry: true });
    }
  } catch (error) {
    if (!opts.userOperationId && (opts.signal?.aborted || (error instanceof ApiError && error.kind === "timeout"))) {
      const canceled = await cancelRemoteOperation(operation, operation, undefined, undefined, opts.signal?.aborted ? "user" : "timeout");
      if (canceled.state === "running" || canceled.billing_pending) {
        throw new ApiError("operation-running", "取消仍在服务端对账");
      }
    }
    throw error;
  }
}

async function genJsonOnce<T>(task: string, input: GenInput, opts: GenOpts): Promise<T> {
  /* 稳定操作号和总时限覆盖响应头与完整正文；正文另有空闲超时，避免半截结果挂死。 */
  const { response: r, timeout } = await post(task, input, opts);
  let text: string;
  try {
    text = await readAlive(r, { ...opts, signal: timeout.signal }, undefined, opts.timeoutMs ?? 900_000);
  } finally {
    timeout.done();
  }
  if (text.includes(OPERATION_ERROR_SENTINEL)) throw new ApiError("offline", "模型响应未能完整结束");
  const json = extractJson(text);
  /* 分清「一个字都没回」和「回了半截」。上游流到一半断掉时正文停在
     `"role": "高级产品经` 这种地方——有开头的花括号，没有收尾的，extractJson 认不出
     一个完整对象。这两种都得重来，但说给人听的话不一样。 */
  if (!json) throw new ApiError("bad-reply", text.includes("{") ? "模型返回的结果被截断了" : "模型没有返回可解析的结果");
  try {
    const value: unknown = JSON.parse(json);
    if (opts.validate && !opts.validate(value)) throw new ApiError("bad-reply", "生成结果不符合所需的数据结构");
    return value as T;
  } catch {
    throw new ApiError("bad-reply", "模型返回的结果被截断了");
  }
}
