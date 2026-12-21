import { useEffect, useState } from "react";
import { useNavigate, useLocation, Link, Navigate } from "react-router-dom";
import { Eye, EyeOff, Loader2, Github, ArrowLeft, MailCheck } from "lucide-react";
import { GreenroomMark, Wordmark, LangToggle } from "../components/Brand";
import { Turnstile } from "../components/Turnstile";
import { WebpImage } from "../components/WebpImage";
import { useLang } from "../i18n";
import {
  signIn,
  signUp,
  sendMagicLink,
  sendReset,
  setPassword,
  signInWith,
  useCloudReady,
  useAccount,
  authNext,
  prepareAuthenticatedEntry,
  needsLegacyMigrationConfirmation,
  listMfaFactors,
  verifyTotp,
  logOut,
  type MfaFactor,
  signOut,
  AuthError,
} from "../lib/auth";

/* Auth shell. Research-backed layout: centered single column, email-first +
   password-primary, Google/GitHub secondary under an "or" divider, bottom
   text-link toggle between log in / create account. One green CTA per view;
   hairlines, no shadow; light surface.
   四条路都是真的（见 lib/auth.ts）：邮箱密码、魔法链接、Google、GitHub。
   第三方提供商是否开放由 Greenroom 自己的 Supabase 项目配置决定。 */

/* 四档，各有自己的标题、自己的按钮、自己的忙碌态。
   原来只有两档，「忘记密码」是密码框旁边一颗小字按钮：点下去立刻发信，而屏幕上唯一的
   反馈是那颗绿色大按钮变成「登录中…」——它和登录共用同一个忙碌态。紧接着整屏换成
   「重置链接已发送」。试用当场的原话是「什么叫重置链接已发送啊？」

   reset 这一档是重置链接回来之后设新密码那一步，mfa 是常规登录后的验证器挑战。
   reset 以前不存在：全仓没有一处能改密码，
   那封信点开只是把人登进来，旧密码原样留着。 */
type Mode = "login" | "signup" | "forgot" | "reset" | "mfa";
type Busy = null | "email" | "magic" | "reset" | "google" | "github" | "mfa-load" | "mfa-verify";
type Sent = null | "magic" | "reset" | "confirm" | "done";

const MIN_PASSWORD_LENGTH = 12;
const emailOk = (s: string) => /.+@.+\..+/.test(s.trim());

function GoogleG({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" aria-hidden="true">
      <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62Z" />
      <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18Z" />
      <path fill="#FBBC05" d="M3.97 10.72a5.4 5.4 0 0 1 0-3.44V4.95H.96a9 9 0 0 0 0 8.1l3.01-2.33Z" />
      <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.46 3.44 1.35l2.58-2.58C13.47.9 11.43 0 9 0A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58Z" />
    </svg>
  );
}

export function Login() {
  const { lang, t } = useLang();
  const nav = useNavigate();
  const loc = useLocation();
  /* ?reset=1 是重置链接回跳之后 App.tsx 把人送过来时带的（那条链接只能配一个回跳
     地址，分流在 App.tsx）。落到这一屏时会话已经在了，只差设一个新密码。 */
  const params = new URLSearchParams(loc.search);
  const wantsReset = params.get("reset") === "1";
  const wantsForgot = params.get("forgot") === "1";
  const wantsMfa = params.get("mfa") === "1";
  const authError = params.get("auth_error");
  const [mode, setMode] = useState<Mode>(
    wantsMfa ? "mfa" : wantsReset ? "reset" : wantsForgot ? "forgot" : loc.pathname === "/signup" ? "signup" : "login"
  );
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [sent, setSent] = useState<Sent>(null);
  const [err, setErr] = useState(authError === "link" ? t("auth_err_link") : "");
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaKey, setCaptchaKey] = useState(0);
  const [mfaFactors, setMfaFactors] = useState<MfaFactor[]>([]);
  const [mfaFactorId, setMfaFactorId] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [mfaLoadKey, setMfaLoadKey] = useState(0);
  /* 发信之后的冷却秒数。原来那两颗按钮都没有 disabled，忙碌态一过就能再点一次，
     连点几下就是连发几封信。真正的频率限制在 Supabase 那一侧，这里只是别替用户
     制造那几封。 */
  const [cool, setCool] = useState(0);
  useEffect(() => {
    if (cool <= 0) return;
    const id = setTimeout(() => setCool((n) => n - 1), 1000);
    return () => clearTimeout(id);
  }, [cool]);
  useEffect(() => {
    if (wantsMfa) setMode("mfa");
    else if (wantsReset) setMode("reset");
    else if (wantsForgot) setMode("forgot");
    else setMode(loc.pathname === "/signup" ? "signup" : "login");
    setSent(null);
    setErr(authError === "link" ? t("auth_err_link") : "");
  }, [authError, loc.pathname, t, wantsForgot, wantsMfa, wantsReset]);
  useEffect(() => {
    setCaptchaToken(null);
    setCaptchaKey((n) => n + 1);
  }, [lang, mode]);

  /* 登录完回哪儿。默认直接进应用；带了 next 就回他原来那一步——
     从订阅页点「用银行卡付」过来的人，登录完应该落回订阅页继续付，而不是被丢进
     指挥台自己再找一遍。
     只认本站的相对路径：`//evil.com` 和 `https://…` 一律不接，否则这就是一个开放
     重定向，登录页正是钓鱼最想借的那一页。 */
  const next = loc.search ? new URLSearchParams(loc.search).get("next") : null;
  const safeNext = authNext(next);
  const dest = safeNext ?? "/app";
  const cloudReady = useCloudReady();
  const account = useAccount();

  useEffect(() => {
    let active = true;
    if (mode !== "mfa" || !account) return () => {
      active = false;
    };
    setBusy("mfa-load");
    setErr("");
    void listMfaFactors()
      .then((all) => {
        if (!active) return;
        const verified = all.filter((factor) => factor.status === "verified");
        const totp = verified.filter((factor) => factor.factorType === "totp");
        setMfaFactors(totp);
        setMfaFactorId(totp[0]?.id ?? "");
        setBusy(null);
        if (!verified.length) nav(prepareAuthenticatedEntry(dest), { replace: true });
        else if (!totp.length) setErr(t("auth_mfa_no_totp"));
      })
      .catch(() => {
        if (!active) return;
        setBusy(null);
        setErr(t("auth_mfa_load_error"));
      });
    return () => {
      active = false;
    };
  }, [account?.userId, dest, mfaLoadKey, mode, nav, t]);
  /* 之前这两屏是纯界面：填什么都等 650 毫秒然后跳进应用。现在真调 Supabase。
     没配认证服务时不允许进入应用，也不展示一个会失败的假登录。 */
  const fail = (e: unknown) => {
    setBusy(null);
    if (e instanceof AuthError) {
      setErr(
        e.kind === "no-cloud"
          ? t("auth_err_nocloud")
          : e.kind === "exists"
            ? t("auth_err_exists")
            : e.kind === "weak"
              ? t("auth_err_weak")
              : e.kind === "needs-confirm"
                ? t("auth_err_confirm")
                : e.kind === "bad-credentials"
                  ? t("auth_err_bad")
                  : e.kind === "offline"
                    ? t("auth_err_offline")
                    : t("auth_err_unknown")
      );
    } else setErr(t("auth_err_unknown"));
  };
  const confirmLegacyMigration = () =>
    !needsLegacyMigrationConfirmation() || window.confirm(t("auth_legacy_migration_confirm"));
  const resetCaptcha = () => {
    setCaptchaToken(null);
    setCaptchaKey((n) => n + 1);
  };
  const requireCaptcha = (): string | null => {
    if (captchaToken) return captchaToken;
    setErr(t("auth_captcha_required"));
    return null;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cloudReady) return setErr(t("auth_err_nocloud"));

    if (mode === "mfa") {
      if (!account) return nav(`/login${safeNext ? `?next=${encodeURIComponent(safeNext)}` : ""}`, { replace: true });
      if (!mfaFactorId || !/^\d{6,10}$/.test(mfaCode)) return setErr(t("auth_mfa_code_error"));
      setBusy("mfa-verify");
      setErr("");
      try {
        await verifyTotp(mfaFactorId, mfaCode);
        nav(prepareAuthenticatedEntry(dest), { replace: true });
      } catch {
        setBusy(null);
        setMfaCode("");
        setErr(t("auth_mfa_verify_error"));
      }
      return;
    }

    /* 设新密码那一档不要邮箱，只要新密码。会话是重置链接带回来的那一条。 */
    if (mode === "reset") {
      if (pw.length < MIN_PASSWORD_LENGTH) return setErr(t("auth_err_pw_short"));
      setErr("");
      setBusy("reset");
      try {
        await setPassword(pw);
        setBusy(null);
        setSent("done");
      } catch (e) {
        fail(e);
      }
      return;
    }

    /* 忘记密码那一档只要邮箱。它有自己的标题、自己的按钮、自己的忙碌态——原来它和
       登录共用一个，点「忘记密码」屏幕上写的是「登录中…」。 */
    if (mode === "forgot") {
      await linkFlow("reset");
      return;
    }

    if (!emailOk(email)) return setErr(t("auth_err_email"));
    if (!pw) return setErr(t("auth_err_pw"));
    if (mode === "signup" && pw.length < MIN_PASSWORD_LENGTH) return setErr(t("auth_err_pw_short"));
    const challenge = requireCaptcha();
    if (!challenge) return;
    if (!confirmLegacyMigration()) return;
    setErr("");
    setBusy("email");
    try {
      if (mode === "signup") {
        const signedIn = await signUp(email, pw, dest, lang, challenge);
        // 开了邮件确认时注册不会直接给会话，得先去邮箱点链接
        if (!signedIn) {
          setBusy(null);
          setSent("confirm");
          return;
        }
      } else {
        await signIn(email, pw, challenge);
      }
      nav(prepareAuthenticatedEntry(dest));
    } catch (e) {
      fail(e);
    } finally {
      resetCaptcha();
    }
  };
  const linkFlow = async (kind: "magic" | "reset") => {
    if (!emailOk(email)) return setErr(t("auth_err_email"));
    if (!cloudReady) return setErr(t("auth_err_nocloud"));
    if (cool > 0) return;
    const challenge = requireCaptcha();
    if (!challenge) return;
    if (!confirmLegacyMigration()) return;
    setErr("");
    // 各用自己那一档，界面上转圈的才是他真按下去的那颗
    setBusy(kind);
    try {
      if (kind === "magic") await sendMagicLink(email, dest, mode === "signup", lang, challenge);
      else await sendReset(email, safeNext ?? "/app", lang, challenge);
      setBusy(null);
      setCool(60);
      setSent(kind);
    } catch (e) {
      fail(e);
    } finally {
      resetCaptcha();
    }
  };
  /** 第三方登录会离开本页，所以只在出错时才把忙碌态收回来 */
  const oauth = async (p: "google" | "github") => {
    if (!cloudReady) return setErr(t("auth_err_nocloud"));
    if (!confirmLegacyMigration()) return;
    setErr("");
    setBusy(p);
    try {
      await signInWith(p, dest);
    } catch (e) {
      setBusy(null);
      fail(e);
    }
  };
  const toggle = () => {
    const path = mode === "signup" ? "/login" : "/signup";
    const query = safeNext ? `?next=${encodeURIComponent(safeNext)}` : "";
    nav(path + query);
  };
  const forgot = () => {
    const nextQuery = safeNext ? `&next=${encodeURIComponent(safeNext)}` : "";
    nav(`/login?forgot=1${nextQuery}`);
  };
  const backToLogin = () => {
    /* recovery 链接带来的是一条真实会话；用户放弃设新密码时先清掉，不能借“返回登录”
       无提示地穿过守卫进入工作区。 */
    if (mode === "reset") signOut();
    const query = safeNext ? `?next=${encodeURIComponent(safeNext)}` : "";
    nav(`/login${query}`);
  };

  /* 已有会话不再展示登录/注册表单；重置密码是唯一例外，因为 recovery 会话正是
     为完成这一屏而创建的。 */
  if (account && mode !== "reset" && mode !== "mfa") return <Navigate to={safeNext ?? "/app"} replace />;
  if (!account && mode === "mfa") {
    const query = safeNext ? `?next=${encodeURIComponent(safeNext)}` : "";
    return <Navigate to={`/login${query}`} replace />;
  }

  return (
    <div className="auth">
      {/* 品牌分屏：一扇虚掩的后台门（greenroom 的本义），纸色与插画同底无缝。
          窄屏整块让位，表单回到单列居中。 */}
      <aside className="auth-art" aria-hidden>
        <WebpImage webp="/art/art-greenroom-door.webp" fallback="/art/art-greenroom-door.png" alt="" />
      </aside>
      <div className="auth-body">
      <div className="auth-top">
        <Link to="/" className="auth-home" aria-label="Greenroom">
          <GreenroomMark size={28} />
          <Wordmark />
        </Link>
        <LangToggle className="auth-lang" />
      </div>

      <main className="auth-main">
        {sent ? (
          <div className="auth-col auth-sent">
            <span className="auth-sent-ico">
              <MailCheck size={26} />
            </span>
            <h1 className="auth-h">
              {sent === "done"
                ? t("auth_pw_done_h")
                : sent === "reset"
                  ? t("auth_reset_sent_h")
                  : sent === "confirm"
                    ? t("auth_confirm_sent_h")
                    : t("auth_magic_sent_h")}
            </h1>
            {/* 「新密码设好了」这一屏不该再写「信发到了某个邮箱」——那件事已经过去了 */}
            <p className="auth-sub">
              {sent === "done" ? (
                t("auth_pw_done_b")
              ) : (
                <>
                  {t("auth_sent_b")} <b className="auth-sent-email">{email}</b>
                </>
              )}
            </p>
            {sent === "done" ? (
              <button className="auth-cta" onClick={() => nav(safeNext ?? "/app")}>
                {t("auth_pw_done_go")}
              </button>
            ) : (
              <button className="auth-link-c" onClick={() => setSent(null)}>
                <ArrowLeft size={14} /> {t("auth_back")}
              </button>
            )}
          </div>
        ) : (
          <div className="auth-col">
            <div className="auth-head">
              <h1 className="auth-h">
                {mode === "signup"
                  ? t("auth_signup_h")
                  : mode === "forgot"
                    ? t("auth_forgot_h")
                    : mode === "reset"
                      ? t("auth_setpw_h")
                      : mode === "mfa"
                        ? t("auth_mfa_h")
                      : t("auth_login_h")}
              </h1>
              <p className="auth-sub">
                {mode === "forgot"
                  ? t("auth_forgot_sub")
                  : mode === "reset"
                    ? t("auth_setpw_sub")
                    : mode === "mfa"
                      ? t("auth_mfa_sub")
                      : t("auth_sub")}
              </p>
            </div>

            <form className="auth-form" onSubmit={submit} noValidate>
              {mode !== "reset" && mode !== "mfa" && (
                <label className="auth-field">
                  <span className="auth-label">{t("auth_email")}</span>
                  <input
                    className="auth-input"
                    type="email"
                    autoFocus
                    autoComplete="username"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </label>
              )}

              {mode !== "forgot" && mode !== "mfa" && (
              <div className="auth-field">
                <span className="auth-labelrow">
                  <label className="auth-label" htmlFor="auth-password">
                    {mode === "reset" ? t("auth_pw_new") : t("auth_pw")}
                  </label>
                  {mode === "login" && (
                    /* 点它是换一屏，不是当场发信。原来是当场发：屏幕上唯一的反馈是登录
                       那颗按钮转起圈写着「登录中…」，紧接着整屏变成「重置链接已发送」，
                       人完全不知道自己按了什么。 */
                    <button type="button" className="auth-link-sm" onClick={forgot}>
                      {t("auth_forgot")}
                    </button>
                  )}
                </span>
                <span className="auth-pwwrap">
                  <input
                    id="auth-password"
                    className="auth-input"
                    type={showPw ? "text" : "password"}
                    autoFocus={mode === "reset"}
                    autoComplete={mode === "signup" || mode === "reset" ? "new-password" : "current-password"}
                    minLength={mode === "signup" || mode === "reset" ? MIN_PASSWORD_LENGTH : undefined}
                    /* 圆点占位看着像已经填了一段密码——密码框留空才像空 */
                    value={pw}
                    onChange={(e) => setPw(e.target.value)}
                  />
                  <button
                    type="button"
                    className="auth-eye"
                    aria-label={showPw ? t("auth_hide") : t("auth_show")}
                    onClick={() => setShowPw((v) => !v)}
                  >
                    {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </span>
                {(mode === "signup" || mode === "reset") && <span className="auth-hint">{t("auth_pw_rule")}</span>}
              </div>
              )}

              {mode === "mfa" && (
                <>
                  {mfaFactors.length > 1 && (
                    <label className="auth-field">
                      <span className="auth-label">{t("auth_mfa_factor")}</span>
                      <select className="auth-input" value={mfaFactorId} onChange={(e) => setMfaFactorId(e.target.value)}>
                        {mfaFactors.map((factor, index) => (
                          <option value={factor.id} key={factor.id}>
                            {factor.friendlyName || t("auth_mfa_factor_n", { n: index + 1 })}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {!!mfaFactors.length && (
                    <label className="auth-field">
                      <span className="auth-label">{t("auth_mfa_code")}</span>
                      <input
                        className="auth-input auth-code-input"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        autoFocus
                        maxLength={10}
                        value={mfaCode}
                        onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, "").slice(0, 10))}
                      />
                      <span className="auth-hint">{t("auth_mfa_code_hint")}</span>
                    </label>
                  )}
                </>
              )}

              {mode !== "reset" && mode !== "mfa" && (
                <Turnstile
                  lang={lang}
                  resetKey={captchaKey}
                  onToken={setCaptchaToken}
                  onError={() => setErr(t("auth_captcha_error"))}
                />
              )}

              {err && (
                <div className="auth-err" role="alert">
                  {err}
                </div>
              )}

              {mode === "mfa" && !busy && !mfaFactors.length && (
                <button type="button" className="auth-oauth-btn" onClick={() => setMfaLoadKey((n) => n + 1)}>
                  {t("auth_mfa_retry")}
                </button>
              )}

              {(mode !== "mfa" || !!busy || !!mfaFactors.length) && <button
                type="submit"
                className="auth-cta"
                disabled={
                  !!busy ||
                  (mode !== "reset" && mode !== "mfa" && !captchaToken) ||
                  (mode === "forgot" && cool > 0) ||
                  (mode === "mfa" && (!mfaFactorId || !/^\d{6,10}$/.test(mfaCode)))
                }
              >
                {busy ? (
                  <>
                    <Loader2 size={16} className="auth-spin" />
                    {mode === "mfa"
                      ? t(busy === "mfa-load" ? "auth_mfa_loading" : "auth_mfa_verifying")
                      : mode === "signup"
                      ? t("auth_creating")
                      : mode === "forgot"
                        ? t("auth_sending")
                        : mode === "reset"
                          ? t("auth_setting_pw")
                          : t("auth_loggingin")}
                  </>
                ) : mode === "signup" ? (
                  t("auth_signup_cta")
                ) : mode === "forgot" ? (
                  cool > 0 ? t("auth_resend_in", { n: cool }) : t("auth_forgot_cta")
                ) : mode === "reset" ? (
                  t("auth_setpw_cta")
                ) : mode === "mfa" ? (
                  t("auth_mfa_cta")
                ) : (
                  t("auth_login_cta")
                )}
              </button>}

              {/* 忘记密码与设新密码都是单一任务，不再混入另一封登录信。 */}
              {(mode === "login" || mode === "signup") && (
                <button
                  type="button"
                  className="auth-link-c"
                  disabled={!!busy || !captchaToken || cool > 0}
                  onClick={() => linkFlow("magic")}
                >
                  {cool > 0
                    ? t("auth_resend_in", { n: cool })
                    : t(mode === "signup" ? "auth_magic_signup" : "auth_magic")}
                </button>
              )}
            </form>

            {(mode === "login" || mode === "signup") && (
            <div className="auth-or">
              <span>{t("auth_or")}</span>
            </div>
            )}

            {(mode === "login" || mode === "signup") && (
            <div className="auth-oauth">
              <button type="button" className="auth-oauth-btn" onClick={() => oauth("google")} disabled={!!busy}>
                {busy === "google" ? <Loader2 size={16} className="auth-spin" /> : <GoogleG />} {t("auth_google")}
              </button>
              <button type="button" className="auth-oauth-btn" onClick={() => oauth("github")} disabled={!!busy}>
                {busy === "github" ? <Loader2 size={16} className="auth-spin" /> : <Github size={16} />} {t("auth_github")}
              </button>
            </div>
            )}

            {mode === "signup" && (
              <p className="auth-terms">
                {t("auth_terms_pre")}
                <a href="/legal/terms.html" target="_blank" rel="noreferrer">{t("legal_terms")}</a>
                {t("auth_terms_mid")}
                <a href="/legal/privacy.html" target="_blank" rel="noreferrer">{t("legal_privacy")}</a>
                {t("auth_terms_end")}
              </p>
            )}

            {mode === "mfa" ? (
              <p className="auth-toggle auth-mfa-switch">
                <button
                  type="button"
                  onClick={() => {
                    void logOut().finally(() => {
                      const query = safeNext ? `?next=${encodeURIComponent(safeNext)}` : "";
                      nav(`/login${query}`, { replace: true });
                    });
                  }}
                >
                  <ArrowLeft size={13} /> {t("auth_mfa_other_account")}
                </button>
                <span>{t("auth_mfa_recovery_hint")}</span>
              </p>
            ) : mode === "forgot" || mode === "reset" ? (
              <p className="auth-toggle">
                <button type="button" onClick={backToLogin}>
                  <ArrowLeft size={13} /> {t("auth_back_login")}
                </button>
              </p>
            ) : (
              <p className="auth-toggle">
                {mode === "login" ? t("auth_toggle_signup_q") : t("auth_toggle_login_q")}{" "}
                <button type="button" onClick={toggle}>
                  {mode === "login" ? t("auth_signup_cta") : t("auth_login_cta")}
                </button>
              </p>
            )}
          </div>
        )}
      </main>
      </div>
    </div>
  );
}
