import "../../styles/commercialization.css";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Clock3,
  FileCheck2,
  GraduationCap,
  MailCheck,
  RefreshCw,
  Search,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { useLang } from "../../i18n";
import { useAccount } from "../../lib/auth";
import { countryOptions, initialCountryCode } from "../../data/countries";
import { SearchSelect, Select } from "../primitives";
import {
  confirmStudentEmailVerification,
  getStudentStatus,
  resumeStudentSubscription,
  searchStudentInstitutions,
  startStudentEmailVerification,
  submitStudentApplication,
  uploadStudentEvidence,
  usePayConfig,
  type StudentInstitution,
  type StudentStatus,
} from "../../lib/pay";
import { commerceCopy } from "../../lib/commercialization-copy";

interface Props {
  compact?: boolean;
  next?: string;
  onStatus?: (status: StudentStatus | null) => void;
  hideHeading?: boolean;
  portalContainer?: HTMLElement | null;
}

type VerificationMethod = "chsi" | "document" | "provider";

function monthValue(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function shiftMonth(offset: number): string {
  const date = new Date();
  date.setDate(1);
  date.setMonth(date.getMonth() + offset);
  return monthValue(date);
}

function StudyMonthField({
  label,
  value,
  min,
  max,
  hint,
  lang,
  onChange,
  portalContainer,
}: {
  label: string;
  value: string;
  min: string;
  max: string;
  hint?: string;
  lang: "zh" | "en";
  onChange: (value: string) => void;
  portalContainer?: HTMLElement | null;
}) {
  const selectedYear = value.slice(0, 4);
  const selectedMonth = value.slice(5, 7);
  const minYear = Number(min.slice(0, 4));
  const maxYear = Number(max.slice(0, 4));
  const yearOptions = useMemo(() => Array.from(
    { length: maxYear - minYear + 1 },
    (_, index) => String(maxYear - index),
  ).map((year) => ({ value: year, label: lang === "zh" ? `${year} 年` : year })), [lang, maxYear, minYear]);
  const monthOptions = useMemo(() => Array.from({ length: 12 }, (_, index) => {
    const month = String(index + 1).padStart(2, "0");
    return {
      value: month,
      label: new Intl.DateTimeFormat(lang === "zh" ? "zh-CN" : "en-US", { month: "long", timeZone: "UTC" })
        .format(new Date(Date.UTC(2024, index, 1))),
    };
  }).filter(({ value: month }) => {
    const candidate = `${selectedYear}-${month}`;
    return candidate >= min && candidate <= max;
  }), [lang, max, min, selectedYear]);

  const setYear = (year: string) => {
    const wanted = `${year}-${selectedMonth}`;
    if (wanted < min) onChange(min);
    else if (wanted > max) onChange(max);
    else onChange(wanted);
  };

  return (
    <div className="cm-month-field">
      <span>{label}</span>
      <div className="cm-month-selects">
        <Select
          ariaLabel={lang === "zh" ? `${label}：年份` : `${label}: year`}
          value={selectedYear}
          onChange={setYear}
          options={yearOptions}
          matchTriggerWidth
          portalContainer={portalContainer}
        />
        <Select
          ariaLabel={lang === "zh" ? `${label}：月份` : `${label}: month`}
          value={selectedMonth}
          onChange={(month) => onChange(`${selectedYear}-${month}`)}
          options={monthOptions}
          matchTriggerWidth
          portalContainer={portalContainer}
        />
      </div>
      {hint && <small>{hint}</small>}
    </div>
  );
}

function errorMessage(code: string, lang: "zh" | "en", fallback: string): string {
  const zh = lang === "zh";
  const messages: Record<string, [string, string]> = {
    "bad-institution": ["请从检索结果中选择学校。", "Choose an institution from the search results."],
    "bad-study-dates": ["请检查入学与毕业月份。", "Check the enrollment and graduation months."],
    "bad-verification-method": ["请选择当前可用的验证方式。", "Choose an available verification method."],
    "not-eligible": ["毕业已超过 12 个月，当前不符合学生优惠条件。", "Graduation was more than 12 months ago, so this application is not eligible."],
    "bad-chsi-code": ["请输入 16 位学信网在线验证码。", "Enter the 16-character CHSI online verification code."],
    "evidence-already-used": ["该验证材料已用于其他账号，请联系支持。", "This evidence is already associated with another account. Contact support."],
    "school-email-not-eligible": ["该邮箱域名不能用于学生验证。", "This email domain is not eligible for student verification."],
    "school-email-domain-mismatch": ["该邮箱域名与所选学校不一致。", "This email domain does not match the selected institution."],
    "bad-school-email": ["请输入有效的学校邮箱。", "Enter a valid school email address."],
    "rate-limited": ["请求过于频繁，请稍后再试。", "Too many requests. Try again later."],
    "email-unavailable": ["学校邮箱验证暂时不可用，请改用在读材料。", "School email verification is temporarily unavailable. Use enrollment evidence instead."],
    "bad-code": ["验证码不正确，请核对后重试。", "The verification code is incorrect."],
    "code-expired": ["验证码已失效，请重新发送。", "The verification code has expired. Request a new one."],
    "not-pending": ["当前申请状态已更新，请刷新后查看最新结果。", "This application has changed. Refresh to view its latest status."],
    "no-pending-application": ["当前申请已变更，请刷新后重新操作。", "This application has changed. Refresh before continuing."],
    "bad-file-type": ["仅支持 PDF、PNG 或 JPEG 文件。", "Upload a PDF, PNG, or JPEG file."],
    "bad-file-signature": ["文件内容与格式不一致，请重新导出后上传。", "The file content does not match its format. Export it again and retry."],
    "bad-file": ["无法读取该文件，请重新选择。", "This file could not be read. Choose it again."],
    "empty-file": ["文件内容为空，请重新选择。", "This file is empty. Choose another file."],
    "too-big": ["单个文件不得超过 5 MB。", "Each file must be no larger than 5 MB."],
    "too-many-files": ["最多可提交 3 份材料。", "You can submit up to three files."],
    "verification-unavailable": ["学生资格验证暂时不可用，请稍后重试。", "Student verification is temporarily unavailable. Try again later."],
    "evidence-upload-unavailable": ["材料上传暂时不可用，请稍后重试。", "Evidence upload is temporarily unavailable. Try again later."],
    "evidence-upload-failed": ["材料未能安全保存，请重新上传。", "The evidence could not be stored securely. Upload it again."],
    "school-source-unavailable": ["学校名录服务暂时不可用，请稍后重试。", "The institution registry is temporarily unavailable. Try again later."],
    "offline": ["无法连接服务器，请检查网络后重试。", "Cannot reach the server. Check your connection and try again."],
    "student-renewal-not-resumable": ["当前订阅无法恢复，请刷新后查看最新状态。", "This subscription cannot be resumed. Refresh to view its latest status."],
    "student-renewal-ended": ["当前付费周期已结束，请重新订阅学生方案。", "The current paid period has ended. Resubscribe to a student plan."],
    "student-reverification-required": ["请先重新完成学生资格认证。", "Reverify your student eligibility before resuming renewal."],
    "student-renewal-state-changed": ["订阅状态已更新，请刷新后重试。", "The subscription changed. Refresh and try again."],
    "student-renewal-provider-unavailable": ["续费服务暂时不可用，请稍后重试。", "Renewal service is temporarily unavailable. Try again later."],
  };
  const message = messages[code];
  return message ? message[zh ? 0 : 1] : fallback;
}

function localStudentStatus(): StudentStatus {
  const params = new URLSearchParams(window.location.search);
  const preview = params.get("__student_status") || (params.get("student") === "verified" ? "verified" : "none");
  const institution = "Test University Singapore";
  const base: StudentStatus = {
    status: "none",
    verified: false,
    institution,
    institution_country: "SG",
    enrollment_start_month: shiftMonth(-30),
    graduation_month: shiftMonth(18),
  };
  if (preview === "email") return {
    ...base,
    status: "pending",
    verification_method: "provider",
    verification_step: "email-required",
    school_email_supported: true,
    evidence_count: 0,
  };
  if (preview === "evidence") return {
    ...base,
    status: "pending",
    verification_method: "document",
    verification_step: "evidence-required",
    school_email_supported: false,
    evidence_count: 0,
  };
  if (preview === "pending") return {
    ...base,
    status: "pending",
    verification_method: "document",
    verification_step: "manual-review",
    evidence_count: 1,
  };
  if (preview === "verified") return {
    ...base,
    status: "verified",
    verified: true,
    verification_method: "provider",
    verification_step: "complete",
    school_email_verified: true,
    school_email_masked: "te****@test.edu.sg",
    expires_at: `${shiftMonth(9)}-28`,
  };
  if (preview === "rejected") return { ...base, status: "rejected", verification_step: "rejected" };
  if (preview === "expired") return { ...base, status: "expired", verification_step: "expired" };
  return base;
}

export function StudentVerification({
  compact = false,
  next = "/pricing?student=1",
  onStatus,
  hideHeading = false,
  portalContainer,
}: Props) {
  const { lang } = useLang();
  const c = commerceCopy(lang);
  const account = useAccount();
  const payConfig = usePayConfig();
  const localReview =
    import.meta.env.DEV &&
    typeof window !== "undefined" &&
    /^(?:localhost|127\.0\.0\.1)$/.test(window.location.hostname) &&
    (() => {
      const params = new URLSearchParams(window.location.search);
      return params.get("embed") === "1" || params.get("__student_preview") === "1";
    })();
  const accountId = account?.userId || (localReview ? "local-plan-review" : "");
  const accountIdRef = useRef(accountId);
  accountIdRef.current = accountId;
  const sectionRef = useRef<HTMLElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const schoolListboxId = useId();
  const countryTouched = useRef(false);
  const institutionCache = useRef(new Map<string, {
    expires: number;
    institutions: StudentInstitution[];
    sourceAvailable: boolean;
  }>());
  const countries = useMemo(() => countryOptions(lang), [lang]);
  const [status, setStatus] = useState<StudentStatus | null>(null);
  const [loading, setLoading] = useState(!!accountId && !localReview);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [countryCode, setCountryCode] = useState(() => initialCountryCode(lang));
  const [enrollmentStart, setEnrollmentStart] = useState(shiftMonth(-36));
  const [graduationMonth, setGraduationMonth] = useState(shiftMonth(12));
  const [schoolQuery, setSchoolQuery] = useState("");
  const [institutions, setInstitutions] = useState<StudentInstitution[]>([]);
  const [selectedInstitution, setSelectedInstitution] = useState<StudentInstitution | null>(null);
  const [activeInstitutionIndex, setActiveInstitutionIndex] = useState(-1);
  const [searching, setSearching] = useState(false);
  const [sourceAvailable, setSourceAvailable] = useState(true);
  const [verificationMethod, setVerificationMethod] = useState<VerificationMethod>("chsi");
  const [chsiCode, setChsiCode] = useState("");
  const [schoolEmail, setSchoolEmail] = useState("");
  const [challengeId, setChallengeId] = useState("");
  const [emailCode, setEmailCode] = useState("");
  const [challengeMask, setChallengeMask] = useState("");
  const [editingVerification, setEditingVerification] = useState(false);
  const [statusUnavailable, setStatusUnavailable] = useState(false);
  const [statusReload, setStatusReload] = useState(0);

  const dateBounds = useMemo(() => ({
    current: monthValue(),
    earliestStart: shiftMonth(-120),
    latestGraduation: shiftMonth(96),
    earliestRecentGraduate: shiftMonth(-12),
  }), []);
  const market = countryCode === "CN" ? "cn" : "intl";
  const countryLabel = countries.find((country) => country.value === countryCode)?.label || countryCode;

  const updateStatus = (value: StudentStatus | null) => {
    setStatus(value);
    onStatus?.(value);
  };

  useEffect(() => {
    let active = true;
    updateStatus(null);
    setBusy("");
    setError("");
    setNotice("");
    countryTouched.current = false;
    setCountryCode(initialCountryCode(lang, payConfig?.country));
    setEnrollmentStart(shiftMonth(-36));
    setGraduationMonth(shiftMonth(12));
    setSchoolQuery("");
    setInstitutions([]);
    setSelectedInstitution(null);
    setActiveInstitutionIndex(-1);
    setSearching(false);
    setSourceAvailable(true);
    setVerificationMethod(initialCountryCode(lang, payConfig?.country) === "CN" ? "chsi" : "provider");
    setChsiCode("");
    setSchoolEmail("");
    setChallengeId("");
    setEmailCode("");
    setChallengeMask("");
    setEditingVerification(false);
    setStatusUnavailable(false);
    if (fileRef.current) fileRef.current.value = "";
    if (!accountId) {
      setLoading(false);
      return;
    }
    if (localReview) {
      updateStatus(localStudentStatus());
      setLoading(false);
      return;
    }
    setLoading(true);
    void getStudentStatus().then((value) => {
      if (!active) return;
      if (value) updateStatus(value);
      else setStatusUnavailable(true);
      setLoading(false);
    });
    return () => { active = false; };
    // onStatus may be recreated by the parent; account identity is the actual reload boundary.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId, localReview, lang, statusReload]);

  /* Verification continues on the server after submission. Keep the website and
     in-app surface in sync without making the user repeatedly press Refresh. */
  useEffect(() => {
    if (localReview || !accountId || status?.status !== "pending") return;
    const step = status.verification_step;
    if (!new Set(["auto-checking", "manual-review", "review-overdue", "pending-review"]).has(String(step))) return;
    const interval = step === "auto-checking" ? 10_000 : 60_000;
    let active = true;
    const timer = window.setInterval(() => {
      const requestAccountId = accountId;
      void getStudentStatus().then((value) => {
        if (active && value && requestAccountId === accountIdRef.current) updateStatus(value);
      });
    }, interval);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [accountId, localReview, status?.status, status?.verification_step]);

  useEffect(() => {
    if (countryTouched.current) return;
    const nextCountry = initialCountryCode(lang, payConfig?.country);
    setCountryCode(nextCountry);
    setVerificationMethod(nextCountry === "CN" ? "chsi" : "provider");
  }, [lang, payConfig?.country]);

  useEffect(() => {
    if (!localReview || new URLSearchParams(window.location.search).get("focus") !== "student") return;
    const frame = window.requestAnimationFrame(() => sectionRef.current?.scrollIntoView({ block: "start" }));
    return () => window.cancelAnimationFrame(frame);
  }, [localReview]);

  useEffect(() => {
    if (!accountId || selectedInstitution || schoolQuery.trim().length < 2) {
      setInstitutions([]);
      setActiveInstitutionIndex(-1);
      setSearching(false);
      return;
    }
    const cacheKey = `${countryCode}:${schoolQuery.normalize("NFKC").trim().toLocaleLowerCase()}`;
    const cached = institutionCache.current.get(cacheKey);
    if (cached && cached.expires > Date.now()) {
      setInstitutions(cached.institutions);
      setActiveInstitutionIndex(cached.institutions.length ? 0 : -1);
      setSourceAvailable(cached.sourceAvailable);
      setSearching(false);
      return;
    }
    const controller = new AbortController();
    const requestAccountId = accountId;
    const timer = window.setTimeout(() => {
      setSearching(true);
      setError("");
      const request = localReview
        ? fetch(`/__local/student/institutions?q=${encodeURIComponent(schoolQuery.trim())}&country=${countryCode}`, { signal: controller.signal })
            .then(async (response) => {
              const body = await response.json().catch(() => ({}));
              if (!response.ok || !body?.ok) return { ok: false as const, error: String(body?.error || `HTTP ${response.status}`) };
              return {
                ok: true as const,
                institutions: Array.isArray(body.institutions) ? body.institutions as StudentInstitution[] : [],
                sourceAvailable: body.source_available !== false,
              };
            })
            .catch(() => ({ ok: false as const, error: controller.signal.aborted ? "aborted" : "offline" }))
        : searchStudentInstitutions(schoolQuery, countryCode, controller.signal);
      void request.then((result) => {
        if (controller.signal.aborted || requestAccountId !== accountIdRef.current) return;
        setSearching(false);
        if (!result.ok) {
          if (result.error !== "aborted") setError(errorMessage(result.error, lang, c.payError));
          return;
        }
        const localizedInstitutions = result.institutions.map((institution) => ({
          ...institution,
          country_name: institution.country === countryCode ? countryLabel : institution.country_name,
        }));
        institutionCache.current.set(cacheKey, {
          expires: Date.now() + 10 * 60_000,
          institutions: localizedInstitutions,
          sourceAvailable: result.sourceAvailable,
        });
        setInstitutions(localizedInstitutions);
        setActiveInstitutionIndex(result.institutions.length ? 0 : -1);
        setSourceAvailable(result.sourceAvailable);
      });
    }, 220);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [accountId, localReview, countryCode, countryLabel, schoolQuery, selectedInstitution, lang, c.payError]);

  const selectCountry = (value: string) => {
    countryTouched.current = true;
    setCountryCode(value);
    setSchoolQuery("");
    setSelectedInstitution(null);
    setInstitutions([]);
    setActiveInstitutionIndex(-1);
    setVerificationMethod(value === "CN" ? "chsi" : "provider");
    setError("");
  };

  const chooseInstitution = (institution: StudentInstitution) => {
    setSelectedInstitution(institution);
    setSchoolQuery(institution.name);
    setInstitutions([]);
    setActiveInstitutionIndex(-1);
    setVerificationMethod(institution.country === "CN"
      ? "chsi"
      : institution.school_email_supported ? "provider" : "document");
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!accountId) return;
    if (!selectedInstitution) {
      setError(errorMessage("bad-institution", lang, c.payError));
      return;
    }
    setBusy("application");
    const method = selectedInstitution.country === "CN" ? verificationMethod : verificationMethod;
    if (localReview) {
      setBusy("");
      setNotice(lang === "zh" ? "本地评审不会提交真实申请。" : "Local review does not submit a real application.");
      return;
    }
    const requestAccountId = accountId;
    setError("");
    setNotice("");
    const result = await submitStudentApplication({
      institution_token: selectedInstitution.institution_token,
      enrollment_start_month: enrollmentStart,
      graduation_month: graduationMonth,
      verification_method: method,
      chsi_code: method === "chsi" ? chsiCode : undefined,
    });
    if (requestAccountId !== accountIdRef.current) return;
    setBusy("");
    if (!result.ok) {
      setError(errorMessage(result.error, lang, c.payError));
      return;
    }
    updateStatus(result.student);
    if (method === "provider") {
      const emailResult = await startStudentEmailVerification(schoolEmail, lang);
      if (requestAccountId !== accountIdRef.current) return;
      if (!emailResult.ok) {
        setError(errorMessage(emailResult.error, lang, c.payError));
        setNotice(c.studentEmailRequiredNote);
        return;
      }
      setChallengeId(emailResult.challengeId);
      setChallengeMask(emailResult.emailMasked);
      setNotice(c.studentEmailSent.replace("{email}", emailResult.emailMasked));
      return;
    }
    setNotice(method === "document" ? c.studentEvidenceNext : c.studentReviewSubmitted);
  };

  const uploadEvidence = async (file: File | undefined) => {
    if (!file || !accountId) return;
    if (file.size > 5 * 1024 * 1024) {
      setError(errorMessage("too-big", lang, c.payError));
      return;
    }
    setBusy("upload");
    const requestAccountId = accountId;
    setError("");
    setNotice("");
    const result = await uploadStudentEvidence(file);
    if (requestAccountId !== accountIdRef.current) return;
    setBusy("");
    if (!result.ok) {
      setError(errorMessage(result.error, lang, c.payError));
      return;
    }
    updateStatus(result.student);
    setNotice(c.studentEvidenceReceived);
    if (fileRef.current) fileRef.current.value = "";
  };

  const sendEmailCode = async () => {
    if (!accountId) return;
    const requestAccountId = accountId;
    setBusy("email-send");
    setError("");
    setNotice("");
    const result = await startStudentEmailVerification(schoolEmail, lang);
    if (requestAccountId !== accountIdRef.current) return;
    setBusy("");
    if (!result.ok) {
      setError(errorMessage(result.error, lang, c.payError));
      return;
    }
    setChallengeId(result.challengeId);
    setChallengeMask(result.emailMasked);
    setNotice(c.studentEmailSent.replace("{email}", result.emailMasked));
  };

  const confirmEmailCode = async () => {
    if (!accountId) return;
    const requestAccountId = accountId;
    setBusy("email-confirm");
    setError("");
    setNotice("");
    const result = await confirmStudentEmailVerification(challengeId, emailCode);
    if (requestAccountId !== accountIdRef.current) return;
    setBusy("");
    if (!result.ok) {
      setError(errorMessage(result.error, lang, c.payError));
      return;
    }
    updateStatus(result.student);
    setChallengeId("");
    setEmailCode("");
    setNotice(c.studentEmailConfirmed);
  };

  const resumeRenewal = async () => {
    if (!accountId) return;
    const requestAccountId = accountId;
    setBusy("renewal-resume");
    setError("");
    setNotice("");
    const result = await resumeStudentSubscription();
    if (requestAccountId !== accountIdRef.current) return;
    setBusy("");
    if (!result.ok) {
      setError(errorMessage(result.error, lang, c.payError));
      return;
    }
    updateStatus(result.student);
    setNotice(c.studentRenewalRestored);
  };

  const stateLabel = status?.status === "verified" ? c.studentVerified
    : status?.status === "pending" ? c.studentPending
      : status?.status === "rejected" ? c.studentRejected
        : status?.status === "expired" ? c.studentExpired
          : "";
  const isPending = status?.status === "pending";
  const needsEvidence = isPending && status?.verification_step === "evidence-required";
  const needsSchoolEmail = isPending && status?.verification_step === "email-required";
  const isAutoChecking = isPending && status?.verification_step === "auto-checking";
  const isReviewOverdue = isPending && status?.verification_step === "review-overdue";
  const isManualReview = isPending && (status?.verification_step === "manual-review" || status?.verification_step === "pending-review");
  const canUseSchoolEmail = !!status?.school_email_supported && status?.verification_method === "provider";

  return (
    <section
      ref={sectionRef}
      className={`cm-student${compact ? " is-compact" : ""}`}
      aria-labelledby="cm-student-title"
    >
      {hideHeading ? <h3 id="cm-student-title" className="sr-only">{c.studentTitle}</h3> : (
        <div className="cm-section-head">
          <div>
            <h3 id="cm-student-title">{c.studentTitle}</h3>
            {!compact && <p>{c.studentIntro}</p>}
          </div>
          <ShieldCheck size={22} aria-hidden="true" />
        </div>
      )}

      {!accountId ? (
        <div className="cm-inline-action">
          <p>{c.studentLogin}</p>
          <Link className="cm-text-link" to={`/login?next=${encodeURIComponent(next)}`}>
            {lang === "zh" ? "登录" : "Log in"} <ArrowRight size={14} />
          </Link>
        </div>
      ) : loading ? (
        <p className="cm-muted" aria-busy="true">{c.studentLoading}</p>
      ) : statusUnavailable ? (
        <div className="cm-inline-action" role="alert">
          <p>{errorMessage("verification-unavailable", lang, c.payError)}</p>
          <button className="cm-button" type="button" onClick={() => setStatusReload((value) => value + 1)}>
            <RefreshCw size={15} /> {c.studentRefreshStatus}
          </button>
        </div>
      ) : status?.status === "verified" && !editingVerification ? (
        <div className="cm-student-complete">
          <div className="cm-status is-verified">
            <Check size={17} />
            <div>
              <strong>{stateLabel}</strong>
              <span>{status.institution}</span>
              {status.expires_at && <span>{c.studentUntil} {status.expires_at}</span>}
            </div>
          </div>
          <p>{c.studentVerifiedNote}</p>
          {status.renewal && (
            <div className={`cm-student-renewal is-${status.renewal.action}`}>
              <div>
                <strong>{status.renewal.cancel_at_period_end ? c.autoRenewOff : c.autoRenewOn}</strong>
                {status.renewal.period_end && (
                  <span>
                    {status.renewal.cancel_at_period_end ? c.renewalStops : c.nextRenewal} {status.renewal.period_end.slice(0, 10)}
                  </span>
                )}
                <p>
                  {status.renewal.action === "reverify" ? c.studentRenewalRisk
                    : status.renewal.action === "resume" || status.renewal.action === "restoring" ? c.studentRenewalReady
                      : status.renewal.action === "resubscribe" ? c.studentRenewalExternalCancel
                        : c.studentRenewalContinuing}
                </p>
              </div>
              {status.renewal.action === "reverify" && (
                <button className="cm-button" type="button" onClick={() => setEditingVerification(true)}>
                  <RefreshCw size={15} /> {c.reverifyForRenewal}
                </button>
              )}
              {(status.renewal.action === "resume" || status.renewal.action === "restoring") && (
                <button
                  className="cm-button is-primary"
                  type="button"
                  onClick={() => void resumeRenewal()}
                  disabled={busy === "renewal-resume" || status.renewal.action === "restoring"}
                >
                  <RefreshCw size={15} />
                  {busy === "renewal-resume" || status.renewal.action === "restoring"
                    ? c.resumingStudentRenewal
                    : c.resumeStudentRenewal}
                </button>
              )}
              {status.renewal.action === "resubscribe" && (
                <Link className="cm-button is-primary" to={compact ? "/app/settings/plan?student=1" : next}>
                  {c.resubscribeStudent}
                </Link>
              )}
            </div>
          )}
        </div>
      ) : isPending ? (
        <div className="cm-student-pending">
          <div className={`cm-status ${needsEvidence || needsSchoolEmail ? "is-action" : "is-pending"}`}>
            {needsSchoolEmail ? <MailCheck size={17} /> : needsEvidence ? <Upload size={17} /> : isReviewOverdue ? <AlertTriangle size={17} /> : <Clock3 size={17} />}
            <div>
              <strong>{needsSchoolEmail ? c.studentEmailRequired
                : needsEvidence ? c.studentEvidenceRequired
                  : isAutoChecking ? c.studentAutoChecking
                    : isReviewOverdue ? c.studentReviewOverdue
                      : isManualReview ? c.studentManualReview : stateLabel}</strong>
              <span>{status.institution}</span>
              <span>{needsSchoolEmail ? c.studentEmailRequiredNote
                : needsEvidence ? c.studentEvidenceRequiredNote
                  : isAutoChecking ? c.studentAutoCheckingNote
                    : isReviewOverdue ? c.studentReviewOverdueNote
                      : isManualReview ? c.studentManualReviewNote : c.studentReviewNote}</span>
            </div>
          </div>

          {!needsEvidence && !needsSchoolEmail && (
            <div className="cm-student-pending-actions">
              <button className="cm-button" type="button" onClick={() => setStatusReload((value) => value + 1)}>
                <RefreshCw size={15} /> {c.studentRefreshStatus}
              </button>
            </div>
          )}

          <div className="cm-verification-grid">
            {canUseSchoolEmail && <section className="cm-verification-action is-primary-method">
              <div className="cm-action-title"><MailCheck size={17} /><strong>{c.studentEmailTitle}</strong></div>
              <p>{status.school_email_verified ? c.studentEmailConfirmed : c.studentEmailHint}</p>
              {status.school_email_verified ? (
                <span className="cm-verified-detail"><Check size={14} />{status.school_email_masked}</span>
              ) : challengeId ? (
                <div className="cm-email-code">
                  <label>
                    <span>{c.studentEmailCode}</span>
                    <input value={emailCode} onChange={(event) => setEmailCode(event.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="000000" />
                  </label>
                  <button className="cm-button" type="button" onClick={() => void confirmEmailCode()} disabled={busy === "email-confirm" || emailCode.length !== 6}>
                    {busy === "email-confirm" ? c.studentConfirming : c.studentConfirmEmail}
                  </button>
                  <small>{challengeMask}</small>
                </div>
              ) : (
                <div className="cm-email-start">
                  <input type="email" value={schoolEmail} onChange={(event) => setSchoolEmail(event.target.value)} placeholder="name@university.edu" autoComplete="email" />
                  <button className="cm-button" type="button" onClick={() => void sendEmailCode()} disabled={busy === "email-send" || !schoolEmail.includes("@")}>
                    {busy === "email-send" ? c.studentSending : c.studentSendCode}
                  </button>
                </div>
              )}
            </section>}

            <section className="cm-verification-action">
              <div className="cm-action-title"><FileCheck2 size={17} /><strong>{c.studentEvidenceTitle}</strong></div>
              <p>{c.studentEvidenceHint}</p>
              <input
                ref={fileRef}
                className="cm-file-input"
                type="file"
                accept="application/pdf,image/png,image/jpeg"
                onChange={(event) => void uploadEvidence(event.target.files?.[0])}
                disabled={busy === "upload" || (status.evidence_count || 0) >= 3}
              />
              <button className="cm-button" type="button" onClick={() => fileRef.current?.click()} disabled={busy === "upload" || (status.evidence_count || 0) >= 3}>
                <Upload size={15} /> {busy === "upload" ? c.studentUploading : c.studentChooseFile}
              </button>
              <small>{c.studentEvidenceRetention}；{c.studentEvidenceCount.replace("{count}", String(status.evidence_count || 0))}</small>
            </section>
          </div>
        </div>
      ) : (
        <form className="cm-student-form" onSubmit={submit}>
          {stateLabel && <p className="cm-form-note">{stateLabel}</p>}

          <div className="cm-region-field">
            <span>{c.studentRegion}</span>
            <SearchSelect<string>
              ariaLabel={lang === "zh" ? `${c.studentRegion}：${countryLabel}` : `${c.studentRegion}: ${countryLabel}`}
              value={countryCode}
              onChange={selectCountry}
              options={countries}
              searchPlaceholder={c.studentCountrySearch}
              emptyLabel={c.studentCountryEmpty}
              portalContainer={portalContainer}
            />
          </div>

          <div className="cm-study-dates">
            <StudyMonthField
              label={c.studentEnrollmentMonth}
              value={enrollmentStart}
              min={dateBounds.earliestStart}
              max={dateBounds.current}
              lang={lang}
              onChange={setEnrollmentStart}
              portalContainer={portalContainer}
            />
            <StudyMonthField
              label={c.studentGraduationMonth}
              value={graduationMonth}
              min={dateBounds.earliestRecentGraduate}
              max={dateBounds.latestGraduation}
              hint={c.studentGraduationHint}
              lang={lang}
              onChange={setGraduationMonth}
              portalContainer={portalContainer}
            />
          </div>

          <label className="cm-school-search">
            <span>{c.institution}</span>
            <div className="cm-input-icon">
              <Search size={16} aria-hidden="true" />
              <input
                value={schoolQuery}
                onChange={(event) => {
                  setSchoolQuery(event.target.value);
                  setSelectedInstitution(null);
                }}
                onKeyDown={(event) => {
                  if (!institutions.length) return;
                  if (event.key === "ArrowDown") {
                    event.preventDefault();
                    setActiveInstitutionIndex((index) => (index + 1) % institutions.length);
                  } else if (event.key === "ArrowUp") {
                    event.preventDefault();
                    setActiveInstitutionIndex((index) => (index <= 0 ? institutions.length - 1 : index - 1));
                  } else if (event.key === "Enter" && activeInstitutionIndex >= 0) {
                    event.preventDefault();
                    chooseInstitution(institutions[activeInstitutionIndex]);
                  } else if (event.key === "Escape") {
                    setInstitutions([]);
                    setActiveInstitutionIndex(-1);
                  }
                }}
                placeholder={market === "cn" ? c.studentSchoolPlaceholderCn : c.studentSchoolPlaceholderIntl}
                autoComplete="off"
                role="combobox"
                aria-autocomplete="list"
                aria-expanded={institutions.length > 0}
                aria-controls={schoolListboxId}
                aria-activedescendant={activeInstitutionIndex >= 0 ? `${schoolListboxId}-option-${activeInstitutionIndex}` : undefined}
                required={!selectedInstitution}
              />
            </div>
            <small>{market === "cn" ? c.studentSchoolSourceCn : c.studentSchoolSourceIntl}</small>
          </label>
          {searching && <p className="cm-search-state" aria-live="polite">{c.studentSearching}</p>}
          {!searching && schoolQuery.trim().length >= 2 && !selectedInstitution && institutions.length === 0 && (
            <p className="cm-search-state">{sourceAvailable ? c.studentNoSchool : c.studentSchoolUnavailable}</p>
          )}
          {institutions.length > 0 && !selectedInstitution && (
            <div id={schoolListboxId} className="cm-school-results" role="listbox" aria-label={c.studentSchoolResults}>
              {institutions.map((institution, index) => (
                <button
                  key={`${institution.source}:${institution.id}`}
                  id={`${schoolListboxId}-option-${index}`}
                  type="button"
                  role="option"
                  aria-selected={index === activeInstitutionIndex}
                  className={index === activeInstitutionIndex ? "is-active" : ""}
                  onMouseEnter={() => setActiveInstitutionIndex(index)}
                  onClick={() => chooseInstitution(institution)}
                >
                  <strong>{institution.name}</strong>
                  <span>{[institution.locality, institution.country_name].filter(Boolean).join(lang === "zh" ? "，" : ", ")}</span>
                </button>
              ))}
            </div>
          )}
          {selectedInstitution && (
            <div className="cm-school-selected">
              <GraduationCap size={18} />
              <div><strong>{selectedInstitution.name}</strong><span>{selectedInstitution.source === "moe-cn-2026" ? c.studentSchoolVerifiedMoe : c.studentSchoolVerifiedRor}</span></div>
              <button type="button" onClick={() => { setSelectedInstitution(null); setSchoolQuery(""); }}>{c.change}</button>
            </div>
          )}

          {selectedInstitution && selectedInstitution.country === "CN" ? (
            <fieldset className="cm-fieldset cm-methods">
              <legend>{c.studentVerificationMethod}</legend>
              <label className={verificationMethod === "chsi" ? "is-on" : ""}>
                <input type="radio" name="student-method" value="chsi" checked={verificationMethod === "chsi"} onChange={() => setVerificationMethod("chsi")} />
                <span><strong>{c.studentChsi}</strong><small>{c.studentChsiHint}</small></span>
              </label>
              <label className={verificationMethod === "document" ? "is-on" : ""}>
                <input type="radio" name="student-method" value="document" checked={verificationMethod === "document"} onChange={() => setVerificationMethod("document")} />
                <span><strong>{c.studentDocument}</strong><small>{c.studentDocumentHint}</small></span>
              </label>
            </fieldset>
          ) : selectedInstitution ? (
            <fieldset className="cm-fieldset cm-methods">
              <legend>{c.studentVerificationMethod}</legend>
              {selectedInstitution.school_email_supported && (
                <label className={verificationMethod === "provider" ? "is-on" : ""}>
                  <input type="radio" name="student-method" value="provider" checked={verificationMethod === "provider"} onChange={() => setVerificationMethod("provider")} />
                  <span>
                    <strong>{c.studentSchoolEmailMethod}</strong>
                    <small>{c.studentSchoolEmailMethodHint}</small>
                  </span>
                </label>
              )}
              <label className={verificationMethod === "document" ? "is-on" : ""}>
                <input type="radio" name="student-method" value="document" checked={verificationMethod === "document"} onChange={() => setVerificationMethod("document")} />
                <span><strong>{c.studentDocument}</strong><small>{c.studentIntlEvidence}</small></span>
              </label>
            </fieldset>
          ) : null}

          {selectedInstitution?.country !== "CN" && verificationMethod === "provider" && (
            <label className="cm-school-email-field">
              <span>{c.studentEmailTitle}</span>
              <input
                type="email"
                value={schoolEmail}
                onChange={(event) => setSchoolEmail(event.target.value)}
                placeholder={`name@${selectedInstitution?.school_email_domains?.[0] || "university.edu"}`}
                autoComplete="email"
                required
              />
              {!!selectedInstitution?.school_email_domains?.length && (
                <small>{c.studentEmailDomains.replace("{domains}", selectedInstitution.school_email_domains.map((domain) => `@${domain}`).join("、"))}</small>
              )}
            </label>
          )}

          {selectedInstitution?.country === "CN" && verificationMethod === "chsi" && (
            <label className="cm-chsi-code">
              <span>{c.studentChsiCode}</span>
              <input value={chsiCode} onChange={(event) => setChsiCode(event.target.value.replace(/[\s-]/g, "").toUpperCase().slice(0, 16))} minLength={16} maxLength={16} autoComplete="off" required />
              <small>{c.studentChsiPrivacy}</small>
            </label>
          )}

          <div className="cm-form-foot">
            <span>{c.studentPrivacy}</span>
            <button className="cm-button is-primary" type="submit" disabled={busy === "application" || !selectedInstitution || (verificationMethod === "chsi" && selectedInstitution.country === "CN" && chsiCode.length !== 16) || (verificationMethod === "provider" && !schoolEmail.includes("@"))}>
              {busy === "application" ? c.studentSubmitting : c.submitStudent}
            </button>
          </div>
        </form>
      )}

      {notice && <p className="cm-notice" role="status">{notice}</p>}
      {error && <p className="cm-error" role="alert">{error}</p>}
    </section>
  );
}
