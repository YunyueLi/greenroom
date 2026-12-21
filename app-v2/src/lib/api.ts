/* ============================================================================
   后端客户端
   ----------------------------------------------------------------------------
   线上 greenroom-api.ungetsu.net 对应仓库里的 worker/src/index.js。
   托管客户端只调用这一个固定后端，不接受运行时覆盖。

   2026.08.13 起托管站的模型一律由我们出：密钥在服务端，请求只带登录态
   （Authorization），不再有「用户填自己的模型 key、随请求带出去」那条路。
   /api/setup 等产品能力由经过认证的线上 Worker 提供。
   ============================================================================ */

import { freshToken } from "./auth";
import { secureRandomUuid } from "./secure-id";
import { isEmbedded } from "./embed";
import { rememberCreditShortfall } from "./credit-shortfall";

const PRODUCTION_HOSTED = "https://greenroom-api.ungetsu.net";
/* 本地界面不能带着真实登录态跨源请求生产 Worker：生产 CORS 只信正式站，而且本地
   验收若直接落生产账本，也会把测试 Credits、邀请关系与学生申请写进真实用户数据。
   Vite 的 DEV 常量在正式构建时会被替换为 false；再叠加本机主机名约束，发布产物
   始终只认 PRODUCTION_HOSTED，不存在可由用户或 URL 改写的后端入口。 */
const LOCAL_DEV_HOSTED = "http://127.0.0.1:8789";
const isLocalVite = import.meta.env.DEV && typeof window !== "undefined" &&
  (window.location.hostname === "127.0.0.1" || window.location.hostname === "localhost");
const HOSTED = isLocalVite ? LOCAL_DEV_HOSTED : PRODUCTION_HOSTED;
const CFG_KEY = "gr_backend";

/* API 端点由构建期配置固定，启动时清除历史本地覆盖键。 */
(() => {
  if (typeof localStorage === "undefined" || isEmbedded()) return;
  try {
    localStorage.removeItem(CFG_KEY);
  } catch {
    /* ignore storage restrictions */
  }
})();

export interface BackendCfg {
  /** 托管后端地址 */
  base: string;
}

const EMPTY: BackendCfg = { base: HOSTED };

export function getBackend(): BackendCfg {
  return { ...EMPTY };
}

/** 统一拼接托管 API 地址，避免各业务模块重复去除尾部斜杠。 */
export function apiUrl(path = ""): string {
  const base = getBackend().base.replace(/\/+$/, "");
  if (!path) return base;
  return path.startsWith("/") ? `${base}${path}` : `${base}/${path}`;
}

/** 清理历史残留的本地模型配置键（换账号和退出登录时调用）。 */
export function clearBackend(): void {
  try {
    localStorage.removeItem(CFG_KEY);
  } catch {
    /* ignore storage restrictions */
  }
}

export const BACKEND_PRESETS = { hosted: HOSTED };

/**
 * 请求头：内容类型加登录态。
 *
 * 模型由我们出钱，后端要认得出他是谁才肯办事、才扣得到账上。所以这几条流式接口
 * 只认登录态，不再带任何用户自己的密钥或服务商地址。
 */
async function authHeaders(): Promise<Record<string, string>> {
  const h: Record<string, string> = { "Content-Type": "application/json" };
  const token = await freshToken().catch(() => null);
  if (token) h.Authorization = "Bearer " + token;
  return h;
}

export interface HostedOperationRef {
  operationId: string;
  userOperationId: string;
}

/**
 * 为一次真实用户操作建立稳定身份。这里故意不提供时间戳或随机数降级：没有可靠 UUID
 * 的运行时不能安全地区分重试与新操作，宁可明确失败，也不能冒重复扣费的风险。
 */
export function createHostedOperation(scope: string, supplied?: Partial<HostedOperationRef>): HostedOperationRef {
  const operationId = supplied?.operationId || (() => {
    try {
      return `${scope}:${secureRandomUuid()}`;
    } catch {
      throw new ApiError("unconfigured", "当前浏览器不能建立可靠的操作身份");
    }
  })();
  return {
    operationId,
    userOperationId: supplied?.userOperationId || operationId,
  };
}

/**
 * 同一用户动作里的模型子步骤使用不同 operation_id，但必须继承同一个计费父身份。
 * Worker 对身份字段有长度上限；长工具调用身份保留首尾（尾部通常含稳定 call id），
 * 再追加短后缀，避免简单截头把真正区分调用的部分丢掉。
 */
export function childHostedOperation(parent: HostedOperationRef, suffix: string): HostedOperationRef {
  const tail = suffix.replace(/[^A-Za-z0-9._:-]/g, "-").slice(0, 40) || "step";
  const room = 160 - tail.length - 1;
  const source = parent.operationId;
  const prefixLength = Math.floor((room - 1) / 2);
  const suffixLength = room - 1 - prefixLength;
  const operationId = source.length <= room
    ? `${source}:${tail}`
    : `${source.slice(0, prefixLength)}:${source.slice(-suffixLength)}:${tail}`;
  return { operationId, userOperationId: parent.userOperationId };
}

/** 所有收费模型客户端共用的请求头契约；HTTP 自动重试必须复用同一个 ref。 */
export async function paidOperationHeaders(ref: HostedOperationRef): Promise<Record<string, string>> {
  const headers = await authHeaders();
  if (!headers.Authorization) throw new ApiError("login", "要登录才能用模型");
  headers["X-Greenroom-Operation-Id"] = ref.operationId;
  headers["X-Greenroom-User-Operation-Id"] = ref.userOperationId;
  headers["X-Greenroom-Lifecycle-Version"] = "2";
  return headers;
}

export async function beginHostedUserOperation(
  ref: HostedOperationRef,
  kind: "agent" | "jd" | "resume_vision" | "job" | "live",
  expectedSteps?: number,
  signal?: AbortSignal,
  retry = false,
): Promise<void> {
  const response = await fetchWithRetry(
    apiUrl("/api/operations/begin"),
    {
      method: "POST",
      headers: await authHeaders(),
      body: JSON.stringify({
        user_operation_id: ref.userOperationId,
        kind,
        ...(retry ? { retry: true } : {}),
        ...(expectedSteps == null ? {} : { expected_steps: expectedSteps }),
      }),
      signal,
    },
    { signal },
  );
  const body = await response.json().catch(() => ({})) as { state?: string };
  if (body.state !== "running" && body.state !== "completed") {
    throw new ApiError(
      body.state === "canceled" ? "aborted" : "operation-running",
      `operation ${body.state || "unavailable"}`,
    );
  }
}

export async function completeHostedUserOperation(ref: HostedOperationRef, signal?: AbortSignal): Promise<void> {
  let settlementAttempt = 0;
  for (;;) {
    let response: Response;
    try {
      response = await fetchWithRetry(
        apiUrl("/api/operations/complete"),
        {
          method: "POST",
          headers: await authHeaders(),
          body: JSON.stringify({ user_operation_id: ref.userOperationId }),
          signal,
        },
        { signal },
      );
    } catch (error) {
      /* 响应可能丢在 Worker 提交终态之后。只要所属用户动作仍活着，就以同一父
         身份重放 complete 对账；无 signal 的刷新探测只做一次，由持久恢复循环下次继续。 */
      if (!signal || !(error instanceof ApiError) || !retryable(error.kind)) throw error;
      settlementAttempt += 1;
      await sleep(Math.min(30_000, RETRY_BASE_MS * 2 ** Math.min(settlementAttempt, 6)), signal);
      continue;
    }
    const body = await response.json().catch(() => null) as {
      state?: string;
      billing_state?: string;
      billing_pending?: boolean;
      error?: string;
    } | null;
    if (!body || !new Set(["running", "completed", "failed", "canceled"]).has(body.state || "") ||
        typeof body.billing_pending !== "boolean") {
      throw new ApiError("bad-reply", "父操作结算结果不完整", response.status);
    }
    if (body.state === "completed" && !body.billing_pending) return;
    if (body.state === "failed" || body.state === "canceled") {
      throw new ApiError(body.state === "canceled" ? "aborted" : "server", body.error || `operation ${body.state}`);
    }
    if (!signal) {
      throw new ApiError("operation-running", body.error || "父操作尚未完成", response.status);
    }
    settlementAttempt += 1;
    await sleep(retryAfterMs(response) ?? Math.min(30_000, RETRY_BASE_MS * 2 ** Math.min(settlementAttempt, 6)), signal);
  }
}

async function cancelHostedOperation(ref: HostedOperationRef): Promise<void> {
  const headers = await authHeaders();
  if (!headers.Authorization) throw new ApiError("login", "要登录才能取消模型操作");
  const response = await fetchWithRetry(
    apiUrl("/api/operations/cancel"),
    {
      method: "POST",
      headers,
      body: JSON.stringify({
        operation_id: ref.operationId,
        user_operation_id: ref.userOperationId,
      }),
      keepalive: true,
    },
  );
  const body = await response.json().catch(() => null) as {
    ok?: boolean;
    state?: string;
    billing_pending?: boolean;
  } | null;
  if (!body || body.ok !== true ||
      !new Set(["running", "completed", "failed", "canceled"]).has(body.state || "") ||
      typeof body.billing_pending !== "boolean") {
    throw new ApiError("bad-reply", "取消结果不完整", response.status);
  }
  if (body.state === "running" || body.billing_pending) {
    throw new ApiError("operation-running", "取消仍在服务端对账", response.status);
  }
}

/**
 * 界面要按原因分别说话：没填 key、连不上、后端报错，是不同的处置。
 *
 * kind 才是给界面看的，message 是给日志看的。凡是我们自己判定的失败，文案都在字典里、
 * 跟着语言走（见 err-text.ts）；`server` 是唯一会把 message 显示出来的一种——那句话
 * 是后端自己说的，属于外部信息，翻不了也不该编。`bad-reply` 与它分开：后端说了话但
 * 我们读不懂，不是「后端报错」，也没有原文可展示。
 */
export type ApiFailure =
  | "no-key"
  | "no-credits"
  /* 退款等待供应商确认时，服务端冻结新的额度预留，避免退款与已交付用量失配 */
  | "refund-pending"
  /* 我们这一侧的模型预算到顶了，不是他的余额问题 */
  | "budget"
  | "offline"
  | "timeout"
  | "server"
  | "bad-reply"
  | "private-recovery"
  | "no-resume"
  | "aborted"
  /* 要登录才能办：提示词和模型都在服务端，得先认得出是谁 */
  | "login"
  /* 后端还没更新到带这个任务的版本。发布顺序的问题，说得能照着办 */
  | "stale-backend"
  /* 粘进来的招聘信息短到看不出岗位要求。这一档单列出来是为了让界面按字典说话——
     原来它借 server 那一档走，而 server 显示的是 message 原文，只有中文 */
  | "jd-too-short"
  /* 招聘信息已经读过，但公司或岗位名仍然无法可靠确定。残缺机会不能直接落库，
     要回到输入处让用户确认这两个身份字段。 */
  | "jd-identity-missing"
  /* 上游把我们限流了（429）。等一会儿就好，所以它可重试；文案也不能是上游那段英文 */
  | "rate-limit"
  /* 岗位网页搜索使用独立的分钟级限流，不能沿用“模型排队”的提示。 */
  | "job-search-rate-limit"
  /* 模型那一端过载或者临时故障（5xx、engine_overloaded）。同样等一会儿再来 */
  | "overloaded"
  /* 服务端配置不完整（503 service-unconfigured）。重试没有意义——缺的是配置，
     不是容量。单列出来的另一个原因是它以前落在 overloaded 那一档，而 overloaded
     是可重试的：一次请求会变四次，打的正是那个已经在报错的后端 */
  | "unconfigured"
  /* 额度暂时读不到（503 credits-unavailable）。存储抖动，等一下确实可能好，
     但不能自动重试：重试会加重那个库的负担，让它更难恢复 */
  | "credits-unreadable"
  /* 同一稳定操作已在另一连接执行；服务端会等待并回放，超出等待窗时才让客户端续等。 */
  | "operation-running"
  /* 这个部署没开这项能力（503 feature-unavailable / channel-unavailable）。
     重试永远不会好 */
  | "feature-off"
  | "byok-access"
  | "byok-connection"
  | "model-connection-changed";
export type TimeoutPhase = "connect" | "first-byte" | "body" | "tool" | "turn";
export class ApiError extends Error {
  constructor(
    public kind: ApiFailure,
    message: string,
    public status?: number,
    public timeoutPhase?: TimeoutPhase,
  ) {
    super(message);
  }
}

/* ---- 失败归类与重试 ------------------------------------------------------------
   两条纪律照 Codex 搬（openai/codex：codex-rs/codex-client/src/retry.rs 的
   RetryPolicy/run_with_retry，codex-rs/protocol/src/error.rs 的错误枚举）：

   · 429、5xx、连不上这三类是「等一会儿会好」，客户端自己退避重试。上游报文里就写着
     Please retry shortly，没有人去 retry 的话，用户等上几分钟只能等到一段报文。
   · 每一种失败都得有一句我们自己写的话。Codex 的枚举里每个变体都挂着 #[error("…")]。
     报文只用来认种类，不作为文案——它一旦成为文案，服务商名字、模型名和一个跟用户
     无关的链接就都进了界面。
   -------------------------------------------------------------------------- */

/** 最多再试几次。三次退避加起来不到三秒，比让他重问一遍便宜得多 */
const RETRY_ATTEMPTS = 3;
const RETRY_BASE_MS = 400;

/** 指数退避 + 抖动。抖动是为了别让同时撞上限流的人下一秒又一起回来 */
export function backoffMs(attempt: number): number {
  const raw = RETRY_BASE_MS * Math.pow(2, Math.max(0, attempt - 1));
  return Math.round(raw * (0.9 + Math.random() * 0.2));
}

/** 这一种失败，等一会儿再来有没有意义 */
export function retryable(kind: ApiFailure): boolean {
  return kind === "rate-limit" || kind === "overloaded" || kind === "offline" || kind === "operation-running";
}

/** 上游说了多久之后再来就听它的，别自作主张。封顶 30 秒，再久不如让他自己决定 */
export function retryAfterMs(r: Response): number | null {
  const h = r.headers.get("retry-after");
  if (!h) return null;
  const secs = Number(h.trim());
  if (Number.isFinite(secs) && secs >= 0) return Math.min(secs * 1000, 30_000);
  const at = Date.parse(h);
  return Number.isFinite(at) ? Math.min(Math.max(0, at - Date.now()), 30_000) : null;
}

/**
 * 中断是用户按的停止，还是超时到了？两者的出路不一样：前者不该报错，后者必须报。
 * gen.ts 的 withTimeout 是把超时当成一次 abort 发出来的（reason 是 TimeoutError），
 * 所以光看 signal.aborted 会把「等太久」说成「他自己停的」，界面上什么都不显示。
 */
export function abortError(signal?: AbortSignal, e?: unknown): ApiError {
  const isTimeout = (x: unknown) => x instanceof Error && x.name === "TimeoutError";
  if (isTimeout(signal?.reason) || isTimeout(e)) return new ApiError("timeout", "模型响应超时");
  return new ApiError("aborted", "已取消");
}

/** 能被中断的等待。用户按停止时不该还在这儿睡着 */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((res, rej) => {
    if (signal?.aborted) return rej(abortError(signal));
    const onAbort = () => {
      clearTimeout(id);
      rej(abortError(signal));
    };
    const id = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      res();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * 一个 HTTP 失败该算哪一种。三处请求（streamText、genJson、agentRound）共用这一份，
 * 各写各的就会各漏各的：只认 `j.error` 是字符串的写法，碰上
 * `{"error":{"message":…,"code":429}}` 这种 error 是对象的报文一条都命中不了，
 * 整段报文就原样成了给用户看的话。
 */
export function classifyHttp(status: number, raw: string, requestUserId = ""): ApiError {
  const body = (raw || "").slice(0, 2000);
  /* 我们自己的后端回的是短标识（{"error":"credits"}），认它 */
  let tag = "";
  let authored = "";
  let shortfall: { token: string; action: string; need: number; balance: number; shortfall: number } | null = null;
  try {
    const j = JSON.parse(body) as {
      error?: unknown;
      message?: unknown;
      shortfall_token?: unknown;
      action?: unknown;
      need?: unknown;
      balance?: unknown;
      shortfall?: unknown;
    };
    if (typeof j.error === "string") tag = j.error;
    else if (j.error && typeof j.error === "object" && "code" in j.error && typeof j.error.code === "string") tag = j.error.code;
    if (typeof j.message === "string") authored = j.message;
    if (typeof j.shortfall_token === "string" && j.shortfall_token) {
      shortfall = {
        token: j.shortfall_token,
        action: typeof j.action === "string" ? j.action : "unknown",
        need: Number(j.need) || 0,
        balance: Math.max(0, Number(j.balance) || 0),
        shortfall: Math.max(0, Number(j.shortfall) || 0),
      };
    }
  } catch {
    /* 不是 JSON。可能是后端写给人看的一句话，也可能是上游的一坨，下面按状态码分 */
  }
  if (tag === "byok-access-required") return new ApiError("byok-access", body, status);
  if (tag === "model-connection-changed" || tag === "byok-connection-changed") return new ApiError("model-connection-changed", body, status);
  if (tag.startsWith("byok-")) return new ApiError("byok-connection", body, status);
  if (tag === "credits") {
    if (shortfall) rememberCreditShortfall(shortfall, requestUserId);
    return new ApiError("no-credits", body, 402);
  }
  if (tag === "refund-pending") return new ApiError("refund-pending", body, status);
  if (tag === "budget") return new ApiError("budget", body, status);
  if (tag === "login") return new ApiError("login", body, status);
  if (tag === "no-key") return new ApiError("no-key", body, status);
  if (tag === "unknown-task") return new ApiError("stale-backend", body, status);
  /* 这三档要排在下面 `status >= 500 → overloaded` 之前：它们都是 503，
     而 overloaded 是可重试的，落错档就会在后端已经报错的时候再打三次。 */
  if (tag === "service-unconfigured") return new ApiError("unconfigured", body, status);
  if (tag === "credits-unavailable") return new ApiError("credits-unreadable", body, status);
  if (tag === "operation-running") return new ApiError("operation-running", body, status);
  if (tag === "feature-unavailable" || tag === "channel-unavailable") {
    return new ApiError("feature-off", body, status);
  }
  if (tag === "job-search-rate-limit") return new ApiError("job-search-rate-limit", body, status);
  if (status === 402 || /"error"\s*:\s*"credits"/.test(body)) return new ApiError("no-credits", body, 402);
  if (/"error"\s*:\s*"budget"/.test(body)) return new ApiError("budget", body, status);

  /* 放在 401 判断之前：上游限流的报文里也常带 key 字样，先判限流才不会把它错当成
     「你没登录」，让用户白跑一趟登录页。 */
  if (status === 429 || /\brate[-_ ]?limit|too many requests/i.test(body)) {
    return new ApiError("rate-limit", body, status);
  }
  if (/engine_overloaded|overloaded|at capacity|temporarily unavailable/i.test(body)) {
    return new ApiError("overloaded", body, status);
  }

  /* 401/403 才按认证问题判。400/404/422 一律留在 server 并保住原文——
     agent.ts 的 looksLikeToolRefusal 要靠那段原文认出「这家不支持工具调用」。 */
  const authish = /authentication|api\s?key|unauthorized/i.test(body);
  if (status === 401 || ((status === 403 || status === 0) && authish)) {
    return new ApiError("no-key", body, status);
  }
  if (status >= 500) return new ApiError("overloaded", body, status);
  return new ApiError("server", authored || body, status);
}

function bearerUserId(headers: HeadersInit | undefined): string {
  try {
    const authorization = new Headers(headers).get("Authorization") || "";
    const token = authorization.replace(/^Bearer\s+/i, "");
    const encoded = token.split(".")[1] || "";
    const base64 = encoded.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(encoded.length / 4) * 4, "=");
    const payload = JSON.parse(atob(base64)) as { sub?: unknown };
    return typeof payload.sub === "string" ? payload.sub : "";
  } catch {
    return "";
  }
}

/**
 * 发一个请求，遇上「等一下就好」的失败自己退避重试，其余立刻抛。
 * 相当于 Codex 的 run_with_retry。返回的一定是 r.ok 的响应。
 */
export async function fetchWithRetry(
  url: string,
  init: RequestInit,
  opts: { signal?: AbortSignal; attempts?: number; onRetry?: (attempt: number, waitMs: number) => void } = {}
): Promise<Response> {
  const max = opts.attempts ?? RETRY_ATTEMPTS;
  /* 余额不足上下文必须绑定这一次请求实际携带的 JWT，而不是响应回来那一刻浏览器
     恰好登录的账号；跨标签页换号可能正发生在两者之间。 */
  const requestUserId = bearerUserId(init.headers);
  for (let attempt = 0; ; attempt++) {
    if (opts.signal?.aborted) throw abortError(opts.signal);
    let r: Response;
    try {
      r = await fetch(url, init);
    } catch (e) {
      /* 中断和超时都不重试：前者是他不想要了，后者是他已经等够久了，
         再来一轮只会让他多等一倍。 */
      if (opts.signal?.aborted || (e instanceof Error && e.name === "TimeoutError")) {
        throw abortError(opts.signal, e);
      }
      const err = new ApiError("offline", e instanceof Error ? e.message : String(e));
      if (attempt >= max) throw err;
      const wait = backoffMs(attempt + 1);
      opts.onRetry?.(attempt + 1, wait);
      await sleep(wait, opts.signal);
      continue;
    }
    if (r.ok) return r;
    const err = classifyHttp(r.status, await r.text().catch(() => ""), requestUserId);
    /* operation-running 不是失败，只说明另一连接仍持有同一稳定操作。只要所属用户动作
       的总 signal 还活着就继续读取；三次退避这种传输参数不能决定业务终态。 */
    const awaitingOwnedOperation = err.kind === "operation-running" && !!opts.signal;
    if (!retryable(err.kind) || (!awaitingOwnedOperation && attempt >= max)) throw err;
    const wait = retryAfterMs(r) ?? backoffMs(attempt + 1);
    opts.onRetry?.(attempt + 1, wait);
    await sleep(wait, opts.signal);
  }
}

/**
 * 调用 Greenroom 自有后端并读取 JSON。
 *
 * 岗位来源也必须走这里：国内企业接口和实时官方岗位搜索都要求登录。过去它们直接
 * `fetch`，请求里没有 Authorization，线上得到 401 后又被来源层误记成“没有结果”。
 * 认证、错误分类和中断语义集中在这一处，调用方只负责校验自己的响应结构。
 */
export async function hostedJson<T>(
  path: string,
  options: {
    method?: "GET" | "POST";
    body?: unknown;
    signal?: AbortSignal;
    /** 有成本或副作用的请求由服务端自己保证幂等；客户端不得擅自重放。 */
    attempts?: number;
  } = {},
): Promise<{ data: T; fetchedAt: string }> {
  const cfg = getBackend();
  const headers = await authHeaders();
  if (!headers.Authorization) throw new ApiError("login", "请登录后继续");
  const method = options.method ?? (options.body === undefined ? "GET" : "POST");
  const response = await fetchWithRetry(
    cfg.base.replace(/\/+$/, "") + path,
    {
      method,
      headers,
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      signal: options.signal,
    },
    { signal: options.signal, attempts: options.attempts },
  );
  const fetchedAt = new Date().toISOString();
  try {
    return { data: await response.json() as T, fetchedAt };
  } catch {
    throw new ApiError("bad-reply", "服务返回了无法识别的数据", response.status);
  }
}

/* ---- 流式纯文本 ------------------------------------------------------------- */

async function* streamText(
  path: string,
  body: unknown,
  signal?: AbortSignal,
  operation?: Partial<HostedOperationRef>,
): AsyncGenerator<string, void, unknown> {
  const cfg = getBackend();
  const ref = createHostedOperation(path.replace(/^\/api\//, ""), operation);
  const head = await paidOperationHeaders(ref);
  /* 归类和重试都在 fetchWithRetry / classifyHttp 里（见上面那段注释）。
     原来这里自己判一遍余额、预算、认证，429 和 5xx 一个都没认，落进 server 就把
     上游报文甩到了用户脸上。 */
  const r = await fetchWithRetry(
    cfg.base + path,
    { method: "POST", headers: head, body: JSON.stringify(body), signal },
    { signal }
  );
  if (!r.body) throw new ApiError("bad-reply", "empty body");
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  const doneMarker = "\n\u001eGR_OPERATION_DONE\n";
  let pending = "";
  let cancellation: Promise<void> | null = null;
  let readerCancellation: Promise<void> | null = null;
  const onAbort = () => {
    /* 事件回调本身不能 await；Promise 保留到 finally，由生成器把取消失败交还调用方，
       而不是把网络/202 错误丢进无人观察的后台任务。 */
    cancellation ??= cancelHostedOperation(ref);
    readerCancellation ??= reader.cancel(signal?.reason);
  };
  if (signal?.aborted) onAbort();
  else signal?.addEventListener("abort", onAbort, { once: true });
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      // stream: true —— 半个多字节字符会跨块，必须让解码器接着上一块
      pending += dec.decode(value, { stream: true });
      const safe = Math.max(0, pending.length - doneMarker.length);
      if (safe) {
        yield pending.slice(0, safe);
        pending = pending.slice(safe);
      }
    }
    pending += dec.decode();
    if (!pending.endsWith(doneMarker)) {
      throw new ApiError("bad-reply", "模型响应未能完整结束");
    }
    const tail = pending.slice(0, -doneMarker.length);
    if (tail) yield tail;
  } catch (e) {
    if (signal?.aborted) throw new ApiError("aborted", "aborted");
    if (e instanceof ApiError) throw e;
    throw new ApiError("offline", e instanceof Error ? e.message : String(e));
  } finally {
    signal?.removeEventListener("abort", onAbort);
    if (readerCancellation) await readerCancellation;
    if (cancellation) await cancellation;
    reader.releaseLock();
  }
}

/** 面试实时提词。ws 是随请求带上的上下文（逐字稿、岗位、候选人名）。 */
export interface AnswerInput {
  question: string;
  /** brief = 能直接念的短版，deep = 完整版 */
  detail?: "brief" | "deep";
  history?: { role: "user" | "assistant"; content: string }[];
  /**
   * 提词的事实来源。字段名沿用 docs/realtime-bridge.md 的契约（resume / transcript /
   * jd / intel），另加经历库——工作台里唯一带「数字＋出处」的结构化材料，反编造
   * 红线最需要它。
   */
  ws?: {
    candidateName?: string;
    personaName?: string;
    transcript?: string;
    resume?: string;
    stories?: string;
    jd?: string;
    intel?: string;
  };
}
export function answerStream(input: AnswerInput, signal?: AbortSignal, operation?: Partial<HostedOperationRef>) {
  return streamText("/api/answer", { detail: "brief", ...input }, signal, operation);
}

/** 模拟面试。stage=interview 出题与追问，stage=report 出面后报告。 */
export interface MockInput {
  stage: "interview" | "report";
  history?: { role: "user" | "assistant"; content: string }[];
  /** 行为面 / 技术面 / 压力面 / 案例面。与模拟间展示的选择一致。 */
  persona?: string;
  /** 本场重点，最多两项。 */
  focus?: string[];
  lang?: "zh" | "en";
  minutes?: number;
  ws?: { candidateName?: string; personaName?: string; resume?: string; jd?: string; intel?: string };
}
export function mockStream(input: MockInput, signal?: AbortSignal, operation?: Partial<HostedOperationRef>) {
  return streamText("/api/mock", input, signal, operation);
}

/* ---- 生成整套岗位档案 -------------------------------------------------------- */

export interface SetupInput {
  company: string;
  role: string;
  jd: string;
  notes?: string;
  resume_text?: string;
  attachments?: { name: string; text: string }[];
}
export interface SetupResult {
  ok: true;
  name: string;
  slug: string;
  /** 相对路径 → Markdown 正文，如 jobs/<slug>/job.md */
  files: Record<string, string>;
}

/**
 * 这个接口按行返回控制行：`##STEP 文案`（进度，逐条喂给运行卡）、
 * `##OK {json}`（成品）、`##ERR 文案`（失败）。非控制行忽略。
 */
export async function runSetup(
  input: SetupInput,
  onStep: (label: string) => void,
  signal?: AbortSignal,
  operation?: Partial<HostedOperationRef>,
): Promise<SetupResult> {
  let buf = "";
  let result: SetupResult | null = null;
  for await (const chunk of streamText("/api/setup", input, signal, operation)) {
    buf += chunk;
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line.startsWith("##STEP ")) onStep(line.slice(7).trim());
      else if (line.startsWith("##ERR ")) throw new ApiError("server", line.slice(6).trim());
      else if (line.startsWith("##OK ")) {
        try {
          result = JSON.parse(line.slice(5)) as SetupResult;
        } catch {
          throw new ApiError("bad-reply", "unparseable result");
        }
      }
    }
  }
  if (!result) throw new ApiError("bad-reply", "no result in stream");
  return result;
}
