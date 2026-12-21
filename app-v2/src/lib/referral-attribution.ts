import { useEffect } from "react";
import { getSession, subscribe } from "./auth";
import { acceptReferralCode } from "./pay";

const KEY = "gr_referral_attribution_v1";
const MAX_AGE = 30 * 24 * 60 * 60 * 1000;
const TERMINAL = new Set(["bad-code", "self-referral", "too-late", "already-attributed"]);

interface StoredReferral {
  code: string;
  capturedAt: number;
}

function read(): StoredReferral | null {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) || "null") as StoredReferral | null;
    if (!value || !/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{9}$/.test(value.code)) return null;
    if (Date.now() - value.capturedAt > MAX_AGE) {
      localStorage.removeItem(KEY);
      return null;
    }
    return value;
  } catch {
    return null;
  }
}

function capture(): void {
  const url = new URL(location.href);
  const raw = (url.searchParams.get("ref") || "").trim().toUpperCase();
  if (!raw) return;
  if (/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{9}$/.test(raw)) {
    try {
      localStorage.setItem(KEY, JSON.stringify({ code: raw, capturedAt: Date.now() } satisfies StoredReferral));
    } catch {
      /* 禁写存储时不阻断正常访问。 */
    }
  }
  /* 邀请码已归因到本机，不再让它跟着地址被复制、截图或发给第三方。 */
  url.searchParams.delete("ref");
  history.replaceState(history.state, "", url.pathname + (url.search ? url.search : "") + url.hash);
}

let pending: Promise<void> | null = null;

function settle(): Promise<void> {
  if (pending) return pending;
  const stored = read();
  if (!stored || !getSession()) return Promise.resolve();
  pending = acceptReferralCode(stored.code)
    .then((result) => {
      if (result.ok || (result.error && TERMINAL.has(result.error))) localStorage.removeItem(KEY);
    })
    .catch(() => {})
    .finally(() => {
      pending = null;
    });
  return pending;
}

/** 捕获公开邀请链接，并在账号登录后由服务端完成一次性归因。 */
export function useReferralAttribution(): void {
  useEffect(() => {
    capture();
    void settle();
    return subscribe(() => {
      void settle();
    });
  }, []);
}
