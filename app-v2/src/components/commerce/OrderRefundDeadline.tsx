import type { PayOrder } from "../../lib/pay";
import { refundDeadline } from "../../lib/refund-deadline";

export function OrderRefundDeadline({ order, lang }: { order: Pick<PayOrder, "status" | "claimed_at" | "at">; lang: "zh" | "en" }) {
  const deadline = refundDeadline(order);
  if (!deadline) return null;
  const label = new Intl.DateTimeFormat(lang === "zh" ? "zh-CN" : "en-GB", {
    year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZoneName: "short",
  }).format(new Date(deadline));
  return <span className="cm-order-refund-note">
    {lang === "zh" ? "自助退款截止：" : "Self-service refund deadline: "}
    <time dateTime={deadline}>{label}</time>
  </span>;
}
