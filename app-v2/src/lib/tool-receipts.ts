import { ApiError, apiUrl } from "./api";
import { freshToken } from "./auth";
import type { ToolResult } from "./agent-tools";
import { secureRandomUuid } from "./secure-id";

type ReceiptState = "claimed" | "running" | "prepared" | "completed" | "failed" | "canceled";

interface ReceiptResponse {
  state?: ReceiptState;
  result?: ToolResult | null;
  result_hash?: string | null;
  result_summary?: ToolReceiptSummary | null;
  call_id?: string;
  attempt?: number;
  lease_expires_at?: string | null;
  error?: string;
  receipts?: ToolReceiptStatus[];
}

export interface ToolReceiptStatus {
  call_id: string;
  tool_name: string;
  state: Exclude<ReceiptState, "claimed">;
  result_hash?: string | null;
  result_summary?: ToolReceiptSummary | null;
  attempt: number;
  lease_expires_at?: string | null;
  updated?: string;
}

export interface ToolReceiptSummary {
  v: 1;
  outcome: "completed" | "failed" | "canceled" | "uncertain";
  missed?: boolean;
  has_link?: boolean;
  has_ask?: boolean;
  has_plan?: boolean;
  has_diff?: boolean;
}

function receiptOwner(): string {
  try {
    /* owner 标识一次 claim 调用，而不是整个标签页。这样同一页面因重入再次 claim
       相同 callId 时也会作为竞争者等待，不会与原执行共享身份并重复获得执行权。 */
    return `tool-owner:${secureRandomUuid()}`;
  } catch {
    throw new ApiError("unconfigured", "当前浏览器不能建立可靠的执行租约");
  }
}

export interface ToolExecutionLease {
  turnId: string;
  userOperationId: string;
  callId: string;
  toolName: string;
  args: Record<string, unknown>;
  leaseOwner: string;
  attempt: number;
  leaseExpiresAt: string;
}

async function receiptPost(path: string, body: Record<string, unknown>, signal?: AbortSignal): Promise<ReceiptResponse> {
  const token = await freshToken().catch(() => null);
  if (!token) throw new ApiError("login", "要登录才能执行助手操作");
  const response = await fetch(apiUrl(path), {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
    signal,
  });
  const result = await response.json().catch(() => ({})) as ReceiptResponse;
  if (!response.ok) throw new ApiError(response.status === 409 ? "bad-reply" : "server", result.error || `receipt ${response.status}`, response.status);
  return result;
}

/** 跨刷新/多标签 claim。同一 callId+args 只有第一个执行，其余等待并读取持久终态元数据。 */
export async function claimToolExecution(opts: {
  turnId: string;
  userOperationId: string;
  callId: string;
  toolName: string;
  args: Record<string, unknown>;
  signal: AbortSignal;
}): Promise<
  { execute: true; lease: ToolExecutionLease }
  | {
      execute: false;
      state: Exclude<ReceiptState, "claimed" | "running">;
      resultHash?: string;
      resultSummary?: ToolReceiptSummary;
      callId: string;
      attempt: number;
    }
> {
  const leaseOwner = receiptOwner();
  const body = {
    turn_id: opts.turnId,
    user_operation_id: opts.userOperationId,
    call_id: opts.callId,
    tool_name: opts.toolName,
    args: opts.args,
    lease_owner: leaseOwner,
  };
  let waitMs = 250;
  for (;;) {
    if (opts.signal.aborted) throw opts.signal.reason;
    const receipt = await receiptPost("/api/tool-receipts/claim", body, opts.signal);
    if (receipt.state === "claimed") {
      if (!Number.isSafeInteger(receipt.attempt) || !receipt.lease_expires_at) {
        throw new ApiError("bad-reply", "执行租约缺少身份");
      }
      return {
        execute: true,
        lease: {
          turnId: opts.turnId,
          userOperationId: opts.userOperationId,
          callId: receipt.call_id || opts.callId,
          toolName: opts.toolName,
          args: opts.args,
          leaseOwner,
          attempt: receipt.attempt as number,
          leaseExpiresAt: receipt.lease_expires_at,
        },
      };
    }
    if (receipt.state && receipt.state !== "running") {
      return {
        execute: false,
        state: receipt.state,
        callId: receipt.call_id || opts.callId,
        attempt: Number.isSafeInteger(receipt.attempt) ? receipt.attempt as number : 1,
        ...(receipt.result_hash ? { resultHash: receipt.result_hash } : {}),
        ...(receipt.result_summary ? { resultSummary: receipt.result_summary } : {}),
      };
    }
    /* running 不是失败，也不是让页面猜终态的倒计时。当前 owner 会续租；它若失联，
       服务端 lease 到期后本循环用同一 call 身份接管。等待只受整个 turn 的 AbortSignal
       控制，因此 20 秒、页面刷新速度或标签页数量都不会改变业务结局。 */
    await new Promise<void>((resolve, reject) => {
      const onAbort = () => {
        clearTimeout(timer);
        reject(opts.signal.reason);
      };
      const timer = setTimeout(() => {
        opts.signal.removeEventListener("abort", onAbort);
        resolve();
      }, waitMs);
      opts.signal.addEventListener("abort", onAbort, { once: true });
    });
    waitMs = Math.min(2_000, Math.round(waitMs * 1.5));
  }
}

/** 长工具定期续租。失去租约后旧执行者必须停止，不能再发布终态。 */
export async function renewToolExecution(lease: ToolExecutionLease, signal: AbortSignal): Promise<string> {
  const receipt = await receiptPost("/api/tool-receipts/claim", {
    turn_id: lease.turnId,
    user_operation_id: lease.userOperationId,
    call_id: lease.callId,
    tool_name: lease.toolName,
    args: lease.args,
    lease_owner: lease.leaseOwner,
    attempt: lease.attempt,
    renew: true,
  }, signal);
  if ((receipt.state !== "running" && receipt.state !== "prepared") ||
      receipt.attempt !== lease.attempt || !receipt.lease_expires_at ||
      Date.parse(receipt.lease_expires_at) <= Date.now()) {
    throw new ApiError("operation-running", "执行租约已由另一实例接管", 409);
  }
  lease.leaseExpiresAt = receipt.lease_expires_at;
  return receipt.lease_expires_at;
}

export async function finishToolExecution(opts: {
  lease: ToolExecutionLease;
  state: "completed" | "failed" | "canceled";
  result?: ToolResult;
}): Promise<void> {
  const receipt = await receiptPost("/api/tool-receipts/complete", {
    turn_id: opts.lease.turnId,
    user_operation_id: opts.lease.userOperationId,
    call_id: opts.lease.callId,
    lease_owner: opts.lease.leaseOwner,
    attempt: opts.lease.attempt,
    state: opts.state,
    result: opts.result,
  });
  if (receipt.state !== opts.state || receipt.attempt !== opts.lease.attempt) {
    throw new ApiError("operation-running", "执行终态未被接受", 409);
  }
}

/** 写工具的副作用栅栏。prepared 后即使页面崩溃也绝不自动重做。 */
export async function prepareToolExecution(lease: ToolExecutionLease, signal?: AbortSignal): Promise<void> {
  const receipt = await receiptPost("/api/tool-receipts/prepare", {
    turn_id: lease.turnId,
    user_operation_id: lease.userOperationId,
    call_id: lease.callId,
    lease_owner: lease.leaseOwner,
    attempt: lease.attempt,
  }, signal);
  if (receipt.state !== "prepared" || receipt.attempt !== lease.attempt ||
      !receipt.lease_expires_at || Date.parse(receipt.lease_expires_at) <= Date.now()) {
    throw new ApiError("operation-running", "执行准备态未被接受", 409);
  }
  lease.leaseExpiresAt = receipt.lease_expires_at;
}

export async function toolReceiptStatuses(turnId: string): Promise<ToolReceiptStatus[]> {
  const response = await receiptPost("/api/tool-receipts/status", { turn_id: turnId });
  return Array.isArray(response.receipts) ? response.receipts : [];
}
