export type PaymentChannel = "creem";
export type PaymentUrlPurpose = "checkout" | "portal";

export function trustedPaymentUrl(
  value: unknown,
  channel: PaymentChannel,
  purpose: PaymentUrlPurpose,
  ownOrigin?: string,
): string | null;
