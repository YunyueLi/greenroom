import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ChevronRight, Copy, Loader2, Plus, ShieldCheck, Smartphone } from "lucide-react";
import { useApp } from "../shell/app-context";
import { useLang } from "../../i18n";
import { Button } from "../primitives";
import { ConfirmDialog } from "../ConfirmDialog";
import { DialogContent } from "../ui/Dialog";
import { Field, Input } from "../ui/Field";
import { Row } from "./shared";
import { copyText } from "../../lib/clipboard";
import {
  enrollTotp, getMfaSettings, mfaErrorKey, unenrollMfaFactor, verifyTotp,
  type MfaFactor, type TotpEnrollment,
} from "../../lib/auth";

function totpQrSrc(svg: string): string {
  if (/^data:image\/svg\+xml[,;]/i.test(svg)) return svg;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function securityReviewQr(): string {
  const size = 25;
  const cells: string[] = [];
  const inFinder = (x: number, y: number) =>
    (x < 8 && y < 8) || (x > 16 && y < 8) || (x < 8 && y > 16);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!inFinder(x, y) && ((x * 17 + y * 31 + x * y * 7 + (x ^ y) * 5) % 11) < 5) {
        cells.push(`<rect x="${x}" y="${y}" width="1" height="1"/>`);
      }
    }
  }
  const finder = (x: number, y: number) =>
    `<path d="M${x} ${y}h7v7h-7zM${x + 1} ${y + 1}v5h5v-5zM${x + 2} ${y + 2}h3v3h-3z" fill-rule="evenodd"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 29 29"><rect x="-2" y="-2" width="29" height="29" fill="white"/><g fill="#101512">${cells.join("")}${finder(0, 0)}${finder(18, 0)}${finder(0, 18)}</g></svg>`;
}

const SECURITY_REVIEW_ENROLLMENT: TotpEnrollment = {
  factorId: "local-security-review",
  qrCode: securityReviewQr(),
  secret: "JBSW Y3DP EHPK 3PXP",
};

export function MfaSettings({ userId, review = false }: { userId: string; review?: boolean }) {
  const { lang, t } = useLang();
  const { toast } = useApp();
  const [factors, setFactors] = useState<MfaFactor[]>([]);
  const [enrollment, setEnrollment] = useState<TotpEnrollment | null>(review ? SECURITY_REVIEW_ENROLLMENT : null);
  const [code, setCode] = useState(review ? "384219" : "");
  const [loading, setLoading] = useState(!review);
  const [working, setWorking] = useState<"add" | "verify" | "cancel" | "remove" | null>(null);
  const [error, setError] = useState("");
  const [action, setAction] = useState<"add" | MfaFactor | null>(null);
  const [actionError, setActionError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [loaded, setLoaded] = useState(review);
  const [passwordRequired, setPasswordRequired] = useState(false);
  const passwordInput = useRef<HTMLInputElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState("");
  const cloudAuth = true;

  const load = async () => {
    setLoading(true);
    setLoadError("");
    try {
      const settings = await getMfaSettings();
      setPasswordRequired(settings.passwordRequired);
      setFactors(settings.factors.filter((factor) => factor.status === "verified" && factor.factorType === "totp"));
      setLoaded(true);
    } catch (error) {
      setLoaded(false);
      setLoadError(t(mfaErrorKey(error, "mfa_load_error")));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (review) return;
    void load();
    // The authenticated user ID is the lifecycle boundary for account security state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [review, userId]);

  const add = async () => {
    if (working) return;
    setWorking("add");
    setActionError("");
    setError("");
    try {
      setEnrollment(await enrollTotp(t("mfa_factor_default"), password || undefined));
      setCode("");
      setAction(null);
    } catch (error) {
      setActionError(t(mfaErrorKey(error)));
    } finally {
      setWorking(null);
    }
  };

  const verify = async () => {
    if (!enrollment || !/^\d{6,10}$/.test(code)) return setError(t("mfa_error_code"));
    if (review) return toast(t("mfa_enabled"), { tone: "success" });
    setWorking("verify");
    setError("");
    try {
      await verifyTotp(enrollment.factorId, code);
      setPassword("");
      setEnrollment(null);
      setCode("");
      await load();
      toast(t("mfa_enabled"), { tone: "success" });
    } catch (error) {
      setCode("");
      setError(t(mfaErrorKey(error)));
    } finally {
      setWorking(null);
    }
  };

  const cancelEnrollment = async () => {
    if (!enrollment) return;
    if (review) {
      setEnrollment(SECURITY_REVIEW_ENROLLMENT);
      setCode("384219");
      return;
    }
    setWorking("cancel");
    setError("");
    try {
      await unenrollMfaFactor(enrollment.factorId, password || undefined);
      setPassword("");
      setEnrollment(null);
      setCode("");
      await load();
    } catch (error) {
      setError(t(mfaErrorKey(error)));
    } finally {
      setWorking(null);
    }
  };

  const remove = async (factorId: string) => {
    if (working) return;
    setWorking("remove");
    setActionError("");
    try {
      await unenrollMfaFactor(factorId, password || undefined);
      setAction(null);
      setPassword("");
      await load();
      toast(t("mfa_removed"), { tone: "success" });
    } catch (error) {
      setActionError(t(mfaErrorKey(error)));
    } finally {
      setWorking(null);
    }
  };

  const date = (value: string) => {
    if (!value) return "";
    const parsed = new Date(value);
    if (!Number.isFinite(parsed.getTime())) return "";
    return new Intl.DateTimeFormat(lang === "zh" ? "zh-CN" : "en", {
      year: "numeric",
      month: "short",
      day: "numeric",
    }).format(parsed);
  };

  const enabled = factors.length > 0;
  /* 默认态与其它设置项一样保持「说明在左、操作在右」。只有二维码绑定流程、
     已绑定设备列表或错误恢复确实需要横向空间时，才展开为整行内容。 */
  const compact = !enrollment && factors.length === 0 && !loadError && !error;
  return (
    <Row label={t("mfa_title")} hint={t(!loaded ? "mfa_hint_unknown" : enrollment ? "mfa_hint_pending" : enabled ? "mfa_hint_on" : "mfa_hint_off")} stacked={!compact}>
      <div className={`set-mfa ${compact ? "is-compact" : ""}`}>
        {loading ? (
          <div className="set-mfa-state" aria-busy="true"><Loader2 className="auth-spin" size={16} /> {t("mfa_loading")}</div>
        ) : loadError && !enrollment ? (
          <div className="set-mfa-error" role="alert">
            <span>{loadError}</span>
            <Button variant="secondary" size="sm" onClick={() => void load()}>{t("mfa_refresh")}</Button>
          </div>
        ) : enrollment ? (
          <section className="set-mfa-enroll" aria-labelledby="mfa-enroll-title">
            <div className="set-mfa-setup">
              <div className="set-mfa-scan">
                <div className="set-mfa-qr-frame">
                  <img className="set-mfa-qr" src={totpQrSrc(enrollment.qrCode)} alt={t("mfa_qr_alt")} />
                </div>
              </div>
              <div className="set-mfa-details">
                <header className="set-mfa-enroll-head">
                  <h3 id="mfa-enroll-title">{t("mfa_scan_h")}</h3>
                  <p>{t("mfa_scan_b")}</p>
                </header>
                <div className="set-mfa-code">
                  <label className="set-mfa-code-label" htmlFor="mfa-enrollment-code">{t("auth_mfa_code")}</label>
                  <div className="set-mfa-code-row">
                    <input
                      ref={codeInput}
                      id="mfa-enrollment-code"
                      className="dlg-input auth-code-input"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={10}
                      value={code}
                      disabled={!!working}
                      onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 10))}
                    />
                    <div className="set-mfa-actions">
                      <Button
                        variant="primary"
                        size="md"
                        disabled={!!working || !/^\d{6,10}$/.test(code)}
                        icon={working === "verify" ? <Loader2 className="auth-spin" size={14} /> : <ShieldCheck size={14} />}
                        onClick={() => void verify()}
                      >
                        {t(working === "verify" ? "mfa_enabling" : "mfa_enable")}
                      </Button>
                      <Button variant="ghost" size="md" disabled={!!working} onClick={() => void cancelEnrollment()}>
                        {t("mfa_cancel")}
                      </Button>
                    </div>
                  </div>
                </div>
                {error && <div className="set-mfa-error-text" role="alert">{error}</div>}
                <details className="set-mfa-manual">
                  <summary>
                    <span>{t("mfa_manual")}</span>
                    <ChevronRight size={14} aria-hidden="true" />
                  </summary>
                  <div className="set-mfa-secret">
                    <code>{enrollment.secret}</code>
                    <Button
                      variant="secondary"
                      size="sm"
                      className="set-mfa-copy"
                      icon={<Copy size={14} />}
                      onClick={() => {
                        void navigator.clipboard.writeText(enrollment.secret)
                          .then(() => toast(t("mfa_copied"), { tone: "success" }))
                          .catch(() => setError(t("mfa_copy_error")));
                      }}
                    >
                      {t("mfa_copy")}
                    </Button>
                  </div>
                </details>
              </div>
            </div>
          </section>
        ) : (
          <>
            {!!factors.length && (
              <div className="set-mfa-list">
                {factors.map((factor) => (
                  <div className="set-mfa-factor" key={factor.id}>
                    <span className="set-mfa-factor-icon"><Smartphone size={17} /></span>
                    <span className="set-mfa-factor-copy">
                      <strong>{factor.friendlyName || t("mfa_factor_default")}</strong>
                      {date(factor.createdAt) && <span>{t("mfa_added_on", { date: date(factor.createdAt) })}</span>}
                    </span>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={!!working}
                      onClick={() => { setPassword(""); setActionError(""); setAction(factor); }}
                    >
                      {t("mfa_remove")}
                    </Button>
                  </div>
                ))}
              </div>
            )}
            {(!cloudAuth || !enabled) && <Button
              ref={addButton}
              variant="secondary"
              size="sm"
              disabled={!!working}
              icon={working === "add" ? <Loader2 className="auth-spin" size={14} /> : <Plus size={14} />}
              onClick={() => { setPassword(""); setActionError(""); setAction("add"); }}
            >
              {t(working === "add" ? "mfa_adding" : "mfa_add")}
            </Button>}
          </>
        )}
        <Dialog.Root open={!!action} onOpenChange={(open) => {
          if (!open && !working) { setAction(null); setActionError(""); setPassword(""); }
        }}>
          <DialogContent
            className="set-mfa-confirm"
            title={t(action === "add" ? "mfa_add" : "mfa_remove_title")}
            description={action === "add" ? t("mfa_setup_hint") : t("mfa_remove_body", { name: action?.friendlyName || t("mfa_factor_default") })}
            closeLabel={t("cancel")}
            initialFocusRef={passwordRequired ? passwordInput : undefined}
            onCloseAutoFocus={(event) => {
              const target = enrollment ? codeInput.current : !enabled ? addButton.current : null;
              if (target) { event.preventDefault(); target.focus(); }
            }}
          >
            <form onSubmit={(event) => {
              event.preventDefault();
              if (working || !action || (passwordRequired && !password)) return;
              if (action === "add") void add();
              else void remove(action.id);
            }}>
              {passwordRequired && (
                <Field label={t("mfa_password")} hint={t("mfa_password_hint")} required error={actionError || undefined}>
                  <Input ref={passwordInput} type="password" autoComplete="current-password" value={password}
                    onChange={(event) => { setPassword(event.target.value); setActionError(""); }} disabled={!!working} />
                </Field>
              )}
              {!passwordRequired && actionError && <p className="set-mfa-error-text" role="alert">{actionError}</p>}
              <div className="set-mfa-actions">
                <Button type="submit" variant={action === "add" ? "primary" : "danger"} size="md"
                  loading={!!working} disabled={passwordRequired && !password}>
                  {t(action === "add" ? "mfa_continue" : "mfa_remove")}
                </Button>
                <Button variant="ghost" size="md" disabled={!!working} onClick={() => { setAction(null); setPassword(""); setActionError(""); }}>
                  {t("cancel")}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog.Root>
      </div>
    </Row>
  );
}

