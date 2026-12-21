/**
 * Centralized browser storage helpers with explicit classification of
 * account-scoped keys vs device-scoped UI preference keys.
 *
 * Account-scoped data is owned by `local-owner.ts` / `account-prefs.ts` and
 * must be cleared on logout or account switch.
 */

export const ACCOUNT_STORAGE_KEYS = [
  "gr_workspace",
  "gr_chat",
  "gr_prefs",
  "gr_prefs_at",
  "gr_keys",
  "gr_keys_at",
  "gr_resume_shares_v1",
  "gr_apply_adapters_v1",
  "gr_live_cfg",
  "gr_runs",
] as const;

export const ACCOUNT_STORAGE_PREFIXES = [
  "gr_studio_draft_",
] as const;

export const DEVICE_STORAGE_KEYS = [
  "gr_lang",
  "gr_rail_w",
  "gr_rail_collapsed",
  "gr_right_w",
  "gr_ai_w",
  "gr_ai",
] as const;

export function readStorageJson<T>(key: string): T | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function writeStorageJson(key: string, value: unknown): boolean {
  if (typeof localStorage === "undefined") return false;
  try {
    if (value === null || value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function removeStorageKey(key: string): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.removeItem(key);
  } catch {
    /* ignore storage restrictions */
  }
}
