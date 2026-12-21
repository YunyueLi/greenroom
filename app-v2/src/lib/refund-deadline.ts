import type { PayOrder } from "./pay";

/** Display only. Eligibility and refund execution remain server-authoritative. */
export function refundDeadline(order: Pick<PayOrder, "status" | "claimed_at" | "at">): string | null {
  if (order.status === "paid") return null;
  const start = Date.parse(order.claimed_at || order.at || "");
  if (!Number.isFinite(start)) return null;
  const end = new Date(start + 7 * 86_400_000);
  return Number.isFinite(end.getTime()) ? end.toISOString() : null;
}
