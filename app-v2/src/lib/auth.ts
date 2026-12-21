import { useSyncExternalStore } from "react";
import { isEmbedded } from "./embed";
import { resetWorkspace, hasRealData, getWorkspace, currentResumeArtifact } from "../data/store";
import { clearChat, openFreshThread, getChat } from "../data/chat";
import { clearAccountPrefs, clearResumeStudioDrafts, takeAccountPrefs } from "./account-prefs";
import { clearLogoCache } from "./company-logo";
import { clearSiteIconCache } from "./site-icon";
import { clearBackend } from "./api";
import { classifyClaim, getLocalOwner, setLocalOwner, wipeModuleStore, wipeCreditsSeen, isLocalCacheCurrent } from "./local-owner";
import { authNext } from "./auth-route";
import { normalizeAccountDisplayName } from "./me";
import { cloudAuthCall, CloudAuthError, fetchCloudSession } from "./cloud-auth";

export { authNext } from "./auth-route";

/**
 * 认证成功后的统一收口。
 *
 * 助手首页是一段新任务的入口：明确完成一次登录时默认打开空白对话，历史仍留在
 * 切换菜单里。带着安全 next 回岗位、订阅、设置等原任务时只恢复目标，不改对话。
 * 密码、MFA、魔法链接和 OAuth 全部调用这一处，避免四条登录路径各自猜行为。
 */
export function prepareAuthenticatedEntry(value: string | null | undefined): string {
  const dest = authNext(value) ?? "/app";
  const pathname = new URL(dest, "https://greenroom.invalid").pathname.replace(/\/+$/, "") || "/";
  if (pathname === "/app") openFreshThread();
  return dest;
}

/* ============================================================================
   账号登录
   ----------------------------------------------------------------------------
   直接调用 Greenroom 自托管 Cloudflare Auth Worker（auth-worker），认证目标只来自构建期配置。

   两件事必须说清楚：
   · **要登录才能用。** 托管产品的工作区、额度与订阅都绑定账号；浏览器只保留当前
     账号的工作缓存，不存在匿名产品模式。认证服务不可用时必须失败关闭。
   · **登录配置在构建期注入**（VITE_CLOUD_AUTH_URL，见 DEPLOYMENT.md），本应用不在
     运行时向后端拉配置。所有商业能力由私有 AUTH_SERVICE RPC 校验，数据仍由用户会话与
     服务端隔离共同保护。

   这一步只做登录；跨设备数据合并由 sync.ts 负责。
   ============================================================================ */

const CLOUD_KEY = "gr_cloud";
const SESSION_KEY = "gr_session";
const AUTH_INTENTS_KEY = "gr_auth_intents";

export interface CloudCfg {
  url: string;
  provider: "cloudflare";
}
export interface Session {
  provider?: "cloudflare";
  aal?: AuthenticatorAssuranceLevel;
  access_token: string;
  refresh_token?: string;
  user_id?: string;
  email?: string;
  /** 账号昵称；只用于展示，不参与任何授权判断。 */
  display_name?: string;
  /** 秒级时间戳 */
  expires_at?: number;
}

export interface Account {
  email: string;
  userId: string;
  /** 用户明确设置或第三方登录提供的名称；空值由界面回退到邮箱前缀。 */
  displayName: string;
}

export type AuthLocale = "zh" | "en";
export type AuthenticatorAssuranceLevel = "aal1" | "aal2";

export interface MfaFactor {
  id: string;
  friendlyName: string;
  factorType: "totp" | "phone" | "webauthn";
  status: "verified" | "unverified";
  createdAt: string;
}

export interface TotpEnrollment {
  factorId: string;
  qrCode: string;
  secret: string;
}

/* ---- 存取 ------------------------------------------------------------------ */

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
function write(key: string, v: unknown) {
  try {
    if (v === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* 隐私模式禁写：本轮内存里仍然有，重开要再登一次 */
  }
}

/* 构建时注入的官方认证服务：托管产品的认证端点不能由 localStorage 覆盖，否则历史
   gr_cloud 残留或同源脚本可把密码、OAuth 回调与会话凭据送往攻击者端点。 */
const BUILT_IN: CloudCfg | null = (() => {
  const cloudflare = import.meta.env?.VITE_CLOUD_AUTH_URL;
  return cloudflare ? { url: cloudflare.replace(/\/+$/, ""), provider: "cloudflare" } : null;
})();

export function getCloud(): CloudCfg | null {
  return BUILT_IN;
}

/* 认证端点只认构建期配置，清理历史覆盖键。 */
if (typeof localStorage !== "undefined") {
  write(CLOUD_KEY, null);
}

type UserMetadata = Record<string, unknown>;
type AuthUser = { id?: string; email?: string; user_metadata?: UserMetadata };

/**
 * user_metadata 由用户自己可写，这里只能拿来显示，绝不能拿去做角色、额度或数据权限
 * 判断。display_name 是 Greenroom 的显式昵称；后面的字段兼容 Google/GitHub 等登录源。
 */
function displayNameFromMetadata(value: unknown): string {
  if (!value || typeof value !== "object") return "";
  const metadata = value as UserMetadata;
  for (const key of ["display_name", "full_name", "name", "user_name", "preferred_username"]) {
    const name = normalizeAccountDisplayName(metadata[key]);
    if (name) return name;
  }
  return "";
}

function jwtPayload(tok: string): {
  sub?: string;
  email?: string;
  exp?: number;
  aal?: AuthenticatorAssuranceLevel;
  user_metadata?: UserMetadata;
} | null {
  try {
    const b = tok.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(b));
  } catch {
    return null;
  }
}

export function getSession(): Session | null {
  /* 落地页展示台里的那一份一律当没登录：账号邮箱、余额、云同步都挂在这个判断
     下面，认了登录态就等于把访客自己的东西摆到官网首页上。见 lib/embed.ts。 */
  if (isEmbedded() || !isLocalCacheCurrent()) return null;
  const session = read<Session>(SESSION_KEY);
  if (session?.provider && session.provider !== "cloudflare") {
    write(SESSION_KEY, null);
    return null;
  }
  return session;
}

/** 当前会话的保障等级；真实权限与数据边界仍由 auth-worker 与主 Worker 分别强制。 */
export function getSessionAal(): AuthenticatorAssuranceLevel | null {
  const session = getSession();
  if (!session?.access_token) return null;
  return session.aal ?? (jwtPayload(session.access_token)?.aal === "aal2" ? "aal2" : "aal1");
}
let sessionGeneration = 0;
function setSession(s: Session | null) {
  sessionGeneration++;
  if (s) {
    const p = jwtPayload(s.access_token);
    if (p?.sub && !s.user_id) s.user_id = p.sub;
    if (p?.email && !s.email) s.email = p.email;
    if (!s.display_name) s.display_name = displayNameFromMetadata(p?.user_metadata);
    /* 收下会话之前先认领本机那份数据。顺序不能倒：同步层一看到会话就会开工，
       晚一步清，上一个账号的东西就已经被推进这个账号的云端行里了。 */
    claimLocal(s.user_id ?? "");
  }
  write(SESSION_KEY, s);
  notify();
}

/**
 * 本机这份数据归谁：同一个人照旧用，换了人先清空。
 *
 * 每一条拿到会话的路都会走到这里（密码登录、注册、令牌续期、第三方登录、魔法链接
 * 回跳），因为它们最后都落到 setSession。判据与边界见 lib/local-owner.ts 的文件头。
 */
function claimLocal(uid: string) {
  if (!isLocalCacheCurrent()) throw new Error("账号已在其他页面切换，请刷新后重试");
  const how = classifyClaim(uid);
  if (how === "same") return;
  // A session proves who signed in, not who created an unlabelled old cache.
  // Keep a device-only recovery copy, then hydrate from this account's cloud.
  if (how === "adopt") quarantineUnclaimedCache();
  wipeLocalUserData();
  setLocalOwner(uid);
}

function quarantineUnclaimedCache() {
  if (!hasOwnWork() && !getChat().threads.some(t => t.msgs.length) && !getWorkspace().resumeVersions?.length) return;
  const key = "gr_unclaimed_cache_v1";
  const payload = JSON.stringify({ workspace: localStorage.getItem("gr_workspace"), chat: localStorage.getItem("gr_chat"), prefs: takeAccountPrefs() });
  const existing = localStorage.getItem(key);
  if (existing && existing !== payload) throw new Error("此设备已有待恢复的旧资料，请先导出备份后再登录");
  // Do not clear anything when storage cannot retain the recovery copy.
  localStorage.setItem(key, payload);
}

/** 本机这份工作台里有没有他自己的东西。简历要单独看：hasRealData 只数机会和经历，
    而「只贴了一份简历、还没建机会」是新用户最常见的状态。 */
function hasOwnWork(): boolean {
  return hasRealData() || !!currentResumeArtifact(getWorkspace())?.text.trim();
}

/**
 * 旧版本曾允许未登录写入浏览器。现在托管产品已全面要求登录；这里只为升级用户保留
 * 一次性迁移确认，防止历史缓存被误并入另一个人的账号。
 */
export function needsLegacyMigrationConfirmation(): boolean {
  return !getLocalOwner().uid && (hasOwnWork() || getChat().threads.some(t => t.msgs.length) || !!getWorkspace().resumeVersions?.length);
}

/**
 * 把这台机器上属于「某个人」的东西全部清掉，设备本身的设置留着。
 *
 * 清的：工作台（机会、经历、简历、定制稿、上一轮搜索结果）、对话记录、账号级偏好
 * （外观、头像、界面语言、各屏视图）、模型设置与其中的服务商密钥、公司图标与站点
 * 图标两份缓存（键是域名，连起来就是他在跟进哪些公司）、浏览器助手的模块数据。
 *
 * 不清的：侧栏开合与宽度、录音设备 id、本机转写服务地址这些跟着屏幕和机器走的项，
 * 判定见 lib/account-prefs.ts 文件头那张表。
 */
export function wipeLocalUserData() {
  if (!isLocalCacheCurrent()) throw new Error("账号已在其他页面切换，请刷新后重试");
  resetWorkspace();
  clearChat();
  clearAccountPrefs();
  clearResumeStudioDrafts();
  clearBackend();
  clearLogoCache();
  clearSiteIconCache();
  wipeModuleStore();
  wipeCreditsSeen();
}

/**
 * 开机时再核一遍归属。
 *
 * setSession 盖住了所有「这一轮拿到会话」的路，盖不住的是「会话早就存在存储里」：
 * 另一个标签页登录成了别人、或者存储被外部改过，这个标签页刷新进来时不会经过
 * setSession。开机核一次，判定和上面同一条。
 */
export function enforceLocalOwner() {
  if (!isLocalCacheCurrent()) {
    location.reload();
    return;
  }
  const s = getSession();
  const uid = s?.access_token ? (s.user_id ?? jwtPayload(s.access_token)?.sub ?? "") : "";
  if (!uid) return;
  const p = jwtPayload(s!.access_token);
  // 过期的会话不算登录，也不该拿它去认领或清空任何东西
  if (isExpired(p) || (s?.expires_at && s.expires_at * 1000 <= Date.now())) return;
  try {
    claimLocal(uid);
  } catch {
    // Keep the unclaimed cache intact if its recovery copy cannot be retained.
    // Returning to sign-in is safer than crashing the app or syncing it.
    signOut();
  }
}

const subs = new Set<() => void>();
let version = 0;
function notify() {
  version++;
  subs.forEach((f) => f());
}
export function subscribe(f: () => void): () => void {
  subs.add(f);
  return () => subs.delete(f);
}

/** Returns the active signed-in account, or `null` if unauthenticated or expired. */
export function currentAccount(): Account | null {
  if (!isLocalCacheCurrent()) return null;
  const s = getSession();
  if (!s?.access_token) return null;
  const p = jwtPayload(s.access_token);
  if (isExpired(p) || (s.expires_at && s.expires_at * 1000 <= Date.now())) return null;
  return {
    email: s.email ?? p?.email ?? "",
    userId: s.user_id ?? p?.sub ?? "",
    displayName: normalizeAccountDisplayName(s.display_name) || displayNameFromMetadata(p?.user_metadata),
  };
}

export function useAccount(): Account | null {
  useSyncExternalStore(subscribe, () => version, () => version);
  return currentAccount();
}

/** 令牌过没过期。留三十秒余量：正好卡在边界上时，那一次请求也已经到不了服务端。 */
function isExpired(p: { exp?: number } | null): boolean {
  return !!p?.exp && p.exp * 1000 - Date.now() < 30_000;
}

/* `storage` 只会在其他标签页触发。另一个标签页登录、退出或换号时，本页必须先执行
   同一套本地归属校验，再通知 React 重读会话；否则旧账号的订单、材料状态和工作台会
   一直留到刷新。SESSION_KEY 之外的存储变化不属于认证边界，不在这里放大成全局重渲染。 */
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== SESSION_KEY) return;
    enforceLocalOwner();
    notify();
  });
}

/** 云同步配置好了没——界面据此决定是引导配置还是显示登录表单 */
export function useCloudReady(): boolean {
  useSyncExternalStore(subscribe, () => version, () => version);
  return !!getCloud();
}

/* ---- 错误 ------------------------------------------------------------------ */

export type AuthFailure = "no-cloud" | "bad-credentials" | "needs-confirm" | "exists" | "weak" | "offline" | "other";
export class AuthError extends Error {
  constructor(public kind: AuthFailure, message: string, public code = "", public status?: number) {
    super(message);
  }
}

/** Supabase 的报错文案分几类，界面要分别说话——「邮箱或密码不对」和
    「注册成功但要先去邮箱点确认」是完全不同的处置。 */
function classify(status: number, msg: string): AuthFailure {
  const m = msg.toLowerCase();
  if (/already registered|already been registered|user already exists/.test(m)) return "exists";
  if (/password should be|at least \d+ characters|weak/.test(m)) return "weak";
  if (/email not confirmed|not confirmed|email not verified/.test(m)) return "needs-confirm";
  if (status === 400 || status === 401) return "bad-credentials";
  return "other";
}

async function cloudAction(path: string, body?: unknown, token = getSession()?.access_token) {
  const c = getCloud();
  if (!c) throw new AuthError("no-cloud", "未配置认证服务");
  try { return await cloudAuthCall(c.url, path, body, token); }
  catch (error) {
    if (error instanceof CloudAuthError) throw new AuthError(classify(error.status, error.message), error.message, error.code, error.status);
    throw new AuthError("offline", "认证服务暂时不可用");
  }
}
function cloudSessionGuard() {
  const generation = sessionGeneration, before = JSON.stringify(getSession());
  return () => generation === sessionGeneration && before === JSON.stringify(getSession());
}
async function adoptCloudSession(token?: string, stillCurrent = cloudSessionGuard()) {
  const c = getCloud();
  if (!c) return false;
  const session = await fetchCloudSession(c.url, token);
  if (!session || !stillCurrent()) return false;
  setSession(session);
  return true;
}

/* ---- 动作 ------------------------------------------------------------------ */

export async function signIn(email: string, password: string, captchaToken: string): Promise<void> {
  const stillCurrent = cloudSessionGuard();
  const result = await cloudAction("sign-in/email", { email: email.trim(), password, captchaToken }, "");
  if (!await adoptCloudSession(result.token, stillCurrent)) throw new AuthError("bad-credentials", "登录状态未确认");
}

/**
 * 更新只属于登录账号的昵称。成功后把权威响应写回当前会话，让侧栏和设置页立即重渲染；
 * 若请求期间切换了账号，旧响应不得覆盖新账号。
 */
export async function updateAccountDisplayName(value: string): Promise<string> {
  const displayName = normalizeAccountDisplayName(value);
  if (!displayName) throw new AuthError("other", "账号昵称不能为空");
  const before = currentAccount();
  if (!before?.userId) throw new AuthError("bad-credentials", "登录状态已失效");

  const stillCurrent = cloudSessionGuard();
  await cloudAction("update-user", { name: displayName });
  if (currentAccount()?.userId !== before.userId) throw new AuthError("bad-credentials", "账号已切换");
  if (!await adoptCloudSession(getSession()?.access_token, stillCurrent)) throw new AuthError("bad-credentials", "账号已切换");
  return displayName;
}

/** 返回 false 表示注册成功但需先前往邮箱确认 */
export async function signUp(
  email: string,
  password: string,
  next: string,
  locale: AuthLocale,
  captchaToken: string
): Promise<boolean> {
  const flow = beginRedirect("session", next, locale);
  try {
    const stillCurrent = cloudSessionGuard();
    const result = await cloudAction(
      "sign-up/email",
      { email: email.trim(), password, name: email.trim().split("@")[0], callbackURL: flow.url, captchaToken },
      ""
    );
    if (!result.token) return false;
    const signedIn = await adoptCloudSession(result.token, stillCurrent);
    if (signedIn) forgetIntent(flow.nonce);
    return signedIn;
  } catch (e) {
    forgetIntent(flow.nonce);
    throw e;
  }
}

export function signOut() {
  setSession(null);
}

/**
 * 用户主动退出。同步清空本机所有账号数据与草稿，并通知 Cloudflare Auth 撤销当前设备会话。
 */
export type LogoutResult = "revoked" | "unconfirmed";

export async function logOut(): Promise<LogoutResult> {
  if (!isLocalCacheCurrent()) { location.reload(); return "unconfirmed"; }
  const c = getCloud();
  const token = getSession()?.access_token;
  wipeLocalUserData();
  /* 清理后的设备不属于任何账号；下一次登录从该账号云端重新载入。 */
  setLocalOwner("");
  signOut();

  if (!c || !token) return "unconfirmed";
  try {
    const result = await cloudAuthCall(c.url, "sign-out", {}, token);
    return result ? "revoked" : "unconfirmed";
  } catch {
    return "unconfirmed";
  }
}

type RedirectIntent = { nonce: string; kind: "session" | "recovery"; next: string; createdAt: number };

function randomNonce(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return [...bytes].map((v) => v.toString(16).padStart(2, "0")).join("");
}

function readIntents(): RedirectIntent[] {
  const intents = read<RedirectIntent[]>(AUTH_INTENTS_KEY);
  if (!Array.isArray(intents)) return [];
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  return intents.flatMap((v) => {
    if (!v || typeof v.nonce !== "string" || !/^[a-f0-9]{64}$/.test(v.nonce) || v.createdAt < cutoff) {
      return [];
    }
    return [{ ...v, next: authNext(v.next) ?? "/app" }];
  });
}

/** 为每一次离站登录生成不可预测回跳标记；邮件在新标签页打开，所以用 localStorage。 */
function beginRedirect(
  kind: RedirectIntent["kind"],
  next: string,
  locale: AuthLocale = "zh"
): { nonce: string; url: string } {
  const intent = { nonce: randomNonce(), kind, next: authNext(next) ?? "/app", createdAt: Date.now() };
  write(AUTH_INTENTS_KEY, [...readIntents().slice(-4), intent]);
  const url = new URL("/app", location.origin);
  url.searchParams.set("gr_auth", intent.nonce);
  url.searchParams.set("gr_lang", locale);
  return { nonce: intent.nonce, url: url.toString() };
}

function forgetIntent(nonce: string): void {
  write(
    AUTH_INTENTS_KEY,
    readIntents().filter((v) => v.nonce !== nonce)
  );
}

function consumeIntent(nonce: string): RedirectIntent | null {
  const intents = readIntents();
  const hit = intents.find((v) => v.nonce === nonce) ?? null;
  write(
    AUTH_INTENTS_KEY,
    intents.filter((v) => v.nonce !== nonce)
  );
  return hit;
}

function findIntent(nonce: string): RedirectIntent | null {
  return readIntents().find((intent) => intent.nonce === nonce) ?? null;
}

/** 魔法链接登录（登录页不静默注册陌生邮箱，注册页才允许创建）。 */
export async function sendMagicLink(
  email: string,
  next: string,
  createUser: boolean,
  locale: AuthLocale,
  captchaToken: string
): Promise<void> {
  const flow = beginRedirect("session", next, locale);
  try {
    await cloudAction(
      "sign-in/magic-link",
      { email: email.trim(), callbackURL: flow.url, metadata: { createUser }, captchaToken },
      ""
    );
  } catch (e) {
    forgetIntent(flow.nonce);
    throw e;
  }
}

export async function sendReset(
  email: string,
  next: string,
  locale: AuthLocale,
  captchaToken: string
): Promise<void> {
  const flow = beginRedirect("recovery", next, locale);
  try {
    await cloudAction("request-password-reset", { email: email.trim(), redirectTo: flow.url, captchaToken }, "");
  } catch (e) {
    forgetIntent(flow.nonce);
    throw e;
  }
}

/** Google / GitHub 第三方登录，由服务端授权并返回受控回跳地址。 */
export async function signInWith(provider: "google" | "github", next = "/app"): Promise<void> {
  const c = getCloud();
  if (!c) throw new AuthError("no-cloud", "未配置认证服务");
  const flow = beginRedirect("session", next);
  const result = await cloudAction("sign-in/social", { provider, callbackURL: flow.url, disableRedirect: true }, "");
  if (typeof result.data.url !== "string") throw new AuthError("other", "第三方登录未配置");
  location.assign(result.data.url);
}

/** 重置密码回跳后，用一次性重置令牌设置新密码并退出旧会话。 */
export async function setPassword(password: string): Promise<void> {
  const c = getCloud();
  if (!c) throw new AuthError("no-cloud", "未配置认证服务");
  const token = sessionStorage.getItem("gr_reset_token");
  if (!token) throw new AuthError("bad-credentials", "重置链接已失效");
  await cloudAction("reset-password", { token, newPassword: password }, "");
  sessionStorage.removeItem("gr_reset_token");
  signOut();
}

/** 从认证服务读取权威 MFA 因子列表与密码确认要求。 */
export async function getMfaSettings(): Promise<{ factors: MfaFactor[]; passwordRequired: boolean }> {
  const before = getSession()?.user_id;
  const { data } = await cloudAction("factors");
  if (!before || data.userId !== before || getSession()?.user_id !== before || !Array.isArray(data.factors)) {
    throw new AuthError("bad-credentials", "无法确认当前账号");
  }
  return { factors: data.factors as MfaFactor[], passwordRequired: data.passwordRequired !== false };
}

export async function listMfaFactors(): Promise<MfaFactor[]> {
  return (await getMfaSettings()).factors;
}

/** Present known failures without exposing provider messages or blaming the network. */
export function mfaErrorKey(error: unknown, fallback: "mfa_load_error" | "mfa_error_action" = "mfa_error_action") {
  if (!(error instanceof AuthError)) return fallback;
  if (error.code === "INVALID_PASSWORD") return "mfa_error_password";
  if (["INVALID_CODE", "OTP_HAS_EXPIRED", "mfa_verification_failed", "mfa_challenge_expired"].includes(error.code)) return "mfa_error_verify";
  if (error.code === "TOTP_ALREADY_ENABLED") return "mfa_error_already_enabled";
  if (error.status === 429 || error.code === "ACCOUNT_TEMPORARILY_LOCKED") return "mfa_error_rate_limit";
  if (error.status === 401 || error.code === "SESSION_NOT_FRESH" || (error.kind === "bad-credentials" && !error.status)) return "mfa_error_session";
  if (error.status === 403) return "mfa_error_forbidden";
  if (error.kind === "offline") return "mfa_error_network";
  return fallback;
}

export async function getMfaAssurance(): Promise<{
  currentLevel: AuthenticatorAssuranceLevel;
  nextLevel: AuthenticatorAssuranceLevel;
  factors: MfaFactor[];
}> {
  const factors = await listMfaFactors();
  const currentLevel = getSessionAal() ?? "aal1";
  const nextLevel = factors.some((factor) => factor.status === "verified") ? "aal2" : "aal1";
  return { currentLevel, nextLevel, factors };
}

export async function enrollTotp(friendlyName: string, password?: string): Promise<TotpEnrollment> {
  void friendlyName;
  const { data } = await cloudAction("two-factor/enable", { ...(password ? { password } : {}), issuer: "Greenroom" });
  if (typeof data.totpURI !== "string") throw new AuthError("other", "验证器信息不完整");
  const uri = new URL(data.totpURI);
  const factor = (await listMfaFactors()).find((item) => item.status === "unverified");
  if (uri.protocol !== "otpauth:" || !factor || !uri.searchParams.get("secret")) {
    throw new AuthError("other", "验证器信息不完整");
  }
  const qr = await import("qrcode");
  return {
    factorId: factor.id,
    qrCode: await qr.toString(data.totpURI, { type: "svg", margin: 2 }),
    secret: uri.searchParams.get("secret")!,
  };
}

export async function verifyTotp(factorId: string, code: string): Promise<void> {
  void factorId;
  const stillCurrent = cloudSessionGuard();
  const { token } = await cloudAction("two-factor/verify-totp", { code });
  if (!await adoptCloudSession(token, stillCurrent) || getSessionAal() !== "aal2") {
    throw new AuthError("other", "二次验证尚未确认");
  }
}

export async function unenrollMfaFactor(factorId: string, password?: string): Promise<void> {
  void factorId;
  const stillCurrent = cloudSessionGuard();
  const { token } = await cloudAction("two-factor/disable", password ? { password } : {});
  if (!await adoptCloudSession(token, stillCurrent)) throw new AuthError("bad-credentials", "账号已切换");
}

let refreshFlight: Promise<boolean> | null = null;

export async function refresh(): Promise<boolean> {
  if (refreshFlight) return refreshFlight;
  const cloud = getCloud();
  const before = getSession();
  if (!cloud || !before) return false;
  const stillCurrent = cloudSessionGuard();
  const flight = (async () => {
    const next = await fetchCloudSession(cloud.url, before.access_token);
    if (!stillCurrent()) return false;
    if (next && next.user_id !== before.user_id) return false;
    setSession(next);
    return !!next;
  })();
  refreshFlight = flight;
  try {
    return await flight;
  } finally {
    if (refreshFlight === flight) refreshFlight = null;
  }
}

/** 令牌快过期（不足 5 分钟）就先换新的，调需要登录的接口前用 */
export async function freshToken(): Promise<string | null> {
  const s = getSession();
  if (!s?.access_token) return null;
  const exp = s.expires_at ?? 0;
  if (exp && exp * 1000 - Date.now() < 300_000) await refresh();
  const next = getSession();
  if (!isLocalCacheCurrent() || next?.user_id !== s.user_id) return null;
  return next?.expires_at && next.expires_at * 1000 <= Date.now() ? null : next?.access_token ?? null;
}

/**
 * 魔法链接与第三方登录回跳时，令牌在地址栏 hash 里（#access_token=…）。
 * 启动时先抓、存好、把 hash 清掉，免得令牌留在地址栏里被复制粘贴出去。
 */
export type RedirectKind = "none" | "session" | "recovery" | "error";
export type RedirectResult = { kind: RedirectKind; next?: string };

function clearRedirectUrl(): void {
  const q = new URLSearchParams(location.search);
  q.delete("gr_auth");
  q.delete("gr_lang");
  q.delete("token_hash");
  q.delete("token");
  q.delete("error");
  q.delete("error_description");
  q.delete("type");
  const search = q.toString();
  try {
    history.replaceState(null, "", location.pathname + (search ? `?${search}` : ""));
  } catch {
    location.hash = "";
  }
}

let redirectFlight: Promise<RedirectResult> | null = null;

/** React StrictMode 会在开发态重放启动 effect；同一条一次性回跳只能消费和验证一次。 */
export function captureRedirect(): Promise<RedirectResult> {
  if (redirectFlight) return redirectFlight;
  const flight = captureRedirectOnce();
  redirectFlight = flight;
  void flight.finally(() => {
    if (redirectFlight === flight) redirectFlight = null;
  });
  return flight;
}

async function captureRedirectOnce(): Promise<RedirectResult> {
  const q = new URLSearchParams(location.search);
  if (!q.has("gr_auth")) return { kind: "none" };
  const nonce = q.get("gr_auth") || "";
  const intent = /^[a-f0-9]{64}$/.test(nonce) ? consumeIntent(nonce) : null;
  if (!intent || q.has("error")) {
    clearRedirectUrl();
    return { kind: "error" };
  }
  const resetToken = q.get("token");
  if (intent.kind === "recovery") {
    if (!resetToken) {
      clearRedirectUrl();
      return { kind: "error" };
    }
    sessionStorage.setItem("gr_reset_token", resetToken);
    q.delete("token");
    history.replaceState(null, "", location.pathname + (q.toString() ? `?${q.toString()}` : ""));
    clearRedirectUrl();
    return { kind: "recovery", next: intent.next };
  }
  try {
    const signed = await adoptCloudSession();
    clearRedirectUrl();
    return signed ? { kind: "session", next: intent.next } : { kind: "error" };
  } catch {
    clearRedirectUrl();
    return { kind: "error" };
  }
}
