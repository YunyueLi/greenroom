/**
 * Local cache ownership & cross-account isolation (`gr_owner`).
 *
 * Tracks the active account `user_id` that owns browser-cached workspace data:
 * - Same account: keep cache across refresh, token renewal, and tabs.
 * - Different account or logout: synchronously wipe account-scoped keys before
 *   loading the new account's cloud workspace (prevents cross-account merges).
 * - `hydrated` gates UI rendering until the initial cloud sync completes.
 */

import { useSyncExternalStore } from "react";

const OWNER_KEY = "gr_owner";

export interface LocalOwner {
  /** 稳定的账号 user_id。空串只用于尚未迁移的旧版本缓存 */
  uid: string;
  /** 这个账号在这台机器上完成过一次同步没有 */
  hydrated?: boolean;
}

const ANON: LocalOwner = { uid: "" };

/* ---- 存取 ------------------------------------------------------------------ */

function read(): LocalOwner {
  try {
    const raw = localStorage.getItem(OWNER_KEY);
    if (!raw) return ANON;
    const p = JSON.parse(raw) as Partial<LocalOwner>;
    return { uid: typeof p.uid === "string" ? p.uid : "", hydrated: p.hydrated === true };
  } catch {
    return ANON;
  }
}

function write(o: LocalOwner): void {
  try {
    localStorage.setItem(OWNER_KEY, JSON.stringify(o));
  } catch {
    /* 无痕模式或配额满：这一轮内存里的判断照旧准确，重开会当成第一次 */
  }
  notify();
}

let owner: LocalOwner = typeof localStorage === "undefined" ? ANON : read();

const subs = new Set<() => void>();
let version = 0;
function notify() {
  owner = typeof localStorage === "undefined" ? owner : read();
  version++;
  subs.forEach((f) => f());
}

export function subscribe(f: () => void): () => void {
  subs.add(f);
  return () => subs.delete(f);
}

export function getLocalOwner(): LocalOwner {
  return owner;
}

/** This page's in-memory data must still belong to the identity on disk. Read
 * storage now: another tab can switch accounts before its events are delivered. */
export function isLocalCacheCurrent(): boolean {
  return typeof localStorage === "undefined" || owner.uid === read().uid;
}

/** Shared sink for account-scoped preferences, including delayed UI callbacks. */
export function writeAccountCache(key: string, value: string): void {
  if (!isLocalCacheCurrent()) return;
  localStorage.setItem(key, value);
}

export function ownsLocalCache(uid: string): boolean {
  return !!uid && owner.uid === uid && isLocalCacheCurrent();
}

export function useLocalOwner(): LocalOwner {
  useSyncExternalStore(subscribe, () => version, () => version);
  return owner;
}

/* ---- 浏览器助手的模块数据 ----------------------------------------------------
   键名放在这一层，是因为清理它的人（lib/auth.ts）和使用它的人（lib/modules.ts）
   是两拨，而 lib/modules.ts 有自己的一整套依赖：从 auth.ts 引它，会把那一整块从
   按需加载的分包拉进入口包（实测多 4.8 KB，而入口包距离 500 KB 的上限只剩 1.5 KB）。
   所以名字定在这个没有任何依赖的文件里，两边都从这儿取。 */

/** IndexedDB 库名。lib/modules.ts 的适配数据表就在里面 */
export const MODULE_DB = "gr_modules";
/** 启用了哪几个模块。这一项跟着账号同步，见 lib/account-prefs.ts */
export const MODULE_ON_KEY = "gr_modules_on";

/**
 * 把这台机器上的模块数据整份删掉：启用清单加 IndexedDB 里那张表。
 *
 * 启用清单是他的选择，留着就等于把上一个人的选择交给下一个人。表里的适配数据虽然
 * 是站上公开发布的，但只有启用过的模块才会下下来，连起来说明的是他在哪几个网站上
 * 投过简历。
 */
export function wipeModuleStore(): void {
  try {
    localStorage.removeItem(MODULE_ON_KEY);
  } catch {
    /* 无痕模式禁写：读的那一侧每次现读，这一轮已经不认它了 */
  }
  try {
    indexedDB.deleteDatabase(MODULE_DB);
  } catch {
    /* 删不掉不影响本轮：启用清单已经空了，执行器不会再去取任何一张表 */
  }
}

/* ---- 额度提示的已读记号 -------------------------------------------------------
   同样只是把键名放在这一层：清它的人在 lib/auth.ts，用它的人在 lib/credits.ts，
   而 credits.ts 反过来引 auth.ts（要令牌），从 auth.ts 引它就成了真的循环引用。 */

/** 「这一步大概花多少」那句提示，哪几种动作已经看过了 */
export const CREDITS_SEEN_KEY = "greenroom.credits.seen";

/** 清掉已读记号。换个人进来，那句计价提示该重新出现一次。 */
export function wipeCreditsSeen(): void {
  try {
    localStorage.removeItem(CREDITS_SEEN_KEY);
  } catch {
    /* 无痕模式禁写：读的那一侧每次现读，这一轮已经不认它了 */
  }
}

/* ---- 换人判定 --------------------------------------------------------------- */

/** 一次登录相对本机现有数据是什么情形 */
export type Claim =
  /** 同一个人，什么都不用做 */
  | "same"
  /** 本机缓存归属不明，先隔离旧资料，再载入当前账号云端资料 */
  | "adopt"
  /** 换人了，本机那份得先清空 */
  | "switch";

/**
 * 判定这次登录属于哪一种，不做任何清理。
 *
 * 清理动作留在 lib/auth.ts：那里已经把要清的几样都引进来了，判定和执行分开也让
 * 这一层能单独被验收脚本调用。
 */
export function classifyClaim(uid: string): Claim {
  if (!uid) return "same";
  const cur = getLocalOwner();
  if (!cur.uid) return "adopt";
  return cur.uid === uid ? "same" : "switch";
}

/** 记下本机这份数据现在属于谁。换人时同时把 hydrated 归零，等新账号拉过一次再置。 */
export function setLocalOwner(uid: string, hydrated = false): void {
  write({ uid, ...(hydrated ? { hydrated: true } : {}) });
}

/** 这个账号在这台机器上拉过一次了。同步层收尾时调，成功和失败都调。 */
export function markHydrated(uid: string): void {
  const cur = getLocalOwner();
  if (!ownsLocalCache(uid) || cur.hydrated) return;
  write({ uid, hydrated: true });
}

/**
 * 现在该不该显示加载态：登录着、而这个账号在这台机器上还没拉过一次。
 *
 * 调用方要自己带上「登录了没有」——这一层不认识会话，免得和 lib/auth.ts 互相引用。
 */
export function isHydrating(uid: string | undefined): boolean {
  if (!uid) return false;
  const cur = getLocalOwner();
  return cur.uid === uid && !cur.hydrated;
}

/* ---- 别的标签页换了人 --------------------------------------------------------
   工作台和对话的状态是模块级变量，另一个标签页里上一个账号的那份内存副本不会因为
   这个标签页清了 localStorage 就消失——它下一次落盘会把上一个账号的数据原样写回去，
   等于刚清完又回来了。

   所以听一声 gr_owner 的变化，整页重载。重载而不是逐屏重置状态：这一层不认识任何
   一屏，而重载之后 store 与 chat 会照新的归属重新读一次，一处都不会漏。

   只在归属真的换人时重载。同一个人重复登录、只是把 hydrated 记上，都不动它——
   那种情况下重载会把他正在填的东西冲掉。 */
if (typeof window !== "undefined") {
  window.addEventListener("pageshow", () => {
    if (!isLocalCacheCurrent()) location.reload();
  });
  window.addEventListener("storage", (e) => {
    if (e.key !== OWNER_KEY) return;
    let next = "";
    try {
      next = (JSON.parse(e.newValue || "null")?.uid as string) ?? "";
    } catch {
      next = "";
    }
    if (!isLocalCacheCurrent()) { location.reload(); return; }
    if (next === owner.uid) {
      notify();
      return;
    }
    location.reload();
  });
}
