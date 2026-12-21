import { useEffect, useState } from "react";

const KEY = "gr_credit_shortfall_v1";

export interface CreditShortfall {
  userId: string;
  token: string;
  action: string;
  need: number;
  balance: number;
  shortfall: number;
  capturedAt: number;
}

function read(userId: string | null | undefined): CreditShortfall | null {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) || "null") as CreditShortfall | null;
    if (!userId || !value?.token || value.userId !== userId || Date.now() - value.capturedAt > 30 * 60 * 1000) return null;
    return value;
  } catch {
    return null;
  }
}

export function rememberCreditShortfall(
  value: Omit<CreditShortfall, "capturedAt" | "userId">,
  userId: string,
): void {
  if (!userId) return;
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...value, userId, capturedAt: Date.now() }));
    window.dispatchEvent(new Event("greenroom:credit-shortfall"));
  } catch {
    /* 无痕模式禁写时，正常的加油包和订阅仍可用；只少这一条上下文补额捷径。 */
  }
}

export function clearCreditShortfall(userId?: string): void {
  try {
    if (userId) {
      const stored = JSON.parse(localStorage.getItem(KEY) || "null") as CreditShortfall | null;
      if (stored?.userId && stored.userId !== userId) return;
    }
    localStorage.removeItem(KEY);
    window.dispatchEvent(new Event("greenroom:credit-shortfall"));
  } catch {
    /* 同上。 */
  }
}

export function useCreditShortfall(userId: string | null | undefined): CreditShortfall | null {
  const [value, setValue] = useState<CreditShortfall | null>(() => read(userId));
  useEffect(() => {
    const update = () => setValue(read(userId));
    update();
    window.addEventListener("greenroom:credit-shortfall", update);
    window.addEventListener("storage", update);
    return () => {
      window.removeEventListener("greenroom:credit-shortfall", update);
      window.removeEventListener("storage", update);
    };
  }, [userId]);
  return value;
}
