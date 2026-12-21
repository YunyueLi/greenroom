import { MemorySettings } from "./MemorySettings";
import { ByokSettings } from "./ByokSettings";
import { Field, Input } from "../ui/Field";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import * as Dialog from "@radix-ui/react-dialog";
import {
  User, CreditCard, Palette, Shield, Keyboard, Info, X, LogOut, Trash2, Download, Loader2,
  RefreshCw, ArrowLeft, ChevronRight, MessageCircle, BriefcaseBusiness, ShieldCheck, Network, ExternalLink,
} from "lucide-react";
import { useApp } from "./app-context";
import { AccountAvatar } from "../../lib/role-avatar";
import { useLang } from "../../i18n";
import { commerceCopy } from "../../lib/commercialization-copy";
import { ACCOUNT_DISPLAY_NAME_MAX, resolveAccountIdentity } from "../../lib/me";
import { getWorkspace, resetWorkspace, setProfile, useProfile } from "../../data/store";
import { getCloud, logOut, updateAccountDisplayName, useAccount } from "../../lib/auth";
import { syncNow, checkTables, deleteCloudData, useSyncStatus } from "../../lib/sync";
import { errText } from "../../lib/err-text";
import { Button } from "../primitives";
import { ConfirmDialog } from "../ConfirmDialog";
import { DialogContent } from "../ui/Dialog";
import { downloadFile, fileStamp } from "../../lib/download";
import { Row, Toggle, type PlanView } from "../settings/shared";
import { MfaSettings } from "../settings/MfaSettings";
import { AppearancePane } from "../settings/AppearancePane";
import { PlanPane } from "../settings/PlanPane";
import { ShortcutsPane } from "../settings/ShortcutsPane";

/* 「云同步」原来是独立的一屏，撤掉了：那一屏的正事是叫用户自己去开一个 Supabase
   项目、把地址和 anon key 填进来——托管站上没有一个用户该做这件事，存储归我们。
   剩下的只有一件「我的东西同步了吗」，并进了账号。 */
/** 开源那一份：技能包 + 岗位知识库 + 工作台格式。产品本身不在里面。 */
const OSS_REPO = "https://github.com/YunyueLi/greenroom";

/* 设置按用户任务分组，不按历史功能堆叠。账号、求职资料和助手回答方式各自独立；
   连接器只在真正需要它的业务流程中出现，不再占用设置一级导航。 */
const SECTIONS = [
  { id: "account", icon: User, key: "set_account", desc: "set_account_desc" },
  { id: "profile", icon: BriefcaseBusiness, key: "set_profile", desc: "set_profile_desc" },
  { id: "plan", icon: CreditCard, key: "set_plan", desc: "set_plan_desc" },
  { id: "appearance", icon: Palette, key: "set_appearance", desc: "set_appearance_desc" },
  { id: "assistant", icon: MessageCircle, key: "set_assistant", desc: "set_assistant_desc" },
  { id: "model", icon: Network, key: "set_model_service", desc: "set_model_service_desc" },
  { id: "privacy", icon: Shield, key: "set_privacy", desc: "set_privacy_desc" },
  { id: "shortcuts", icon: Keyboard, key: "set_shortcuts", desc: "set_shortcuts_desc", desktopOnly: true },
  { id: "about", icon: Info, key: "set_about", desc: "set_about_desc" },
] as const;

type SectionId = (typeof SECTIONS)[number]["id"];
type Section = (typeof SECTIONS)[number];

const SECTION_GROUPS = [
  { key: "set_group_account", ids: ["account", "profile", "plan"] },
  { key: "set_group_preferences", ids: ["appearance", "assistant", "model"] },
  { key: "set_group_privacy", ids: ["privacy", "shortcuts", "about"] },
] as const satisfies ReadonlyArray<{ key: string; ids: readonly SectionId[] }>;

const SECTION_BY_ID = new Map<SectionId, Section>(SECTIONS.map((section) => [section.id, section]));

function normalizeSection(id: string | undefined): SectionId | null {
  if (!id) return null;
  if (id === "ai" || id === "connect") return "model";
  return SECTION_BY_ID.has(id as SectionId) ? (id as SectionId) : null;
}

function normalizePlanView(id: string | undefined): PlanView | null {
  if (!id) return "overview";
  return id === "credits" || id === "student" || id === "referral" ? id : null;
}

/** 流水里的动作名。服务端记的是 chat / tailor 这些，界面要说人话。 */

export function Settings({ modelPane }: { modelPane?: (portalContainer?: HTMLElement | null) => React.ReactNode } = {}) {
  const { settingsOpen, setSettingsOpen, settingsSection, setSettingsSection } = useApp();
  const { t, lang } = useLang();
  const c = commerceCopy(lang);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [portalContainer, setPortalContainer] = useState<HTMLDivElement | null>(null);
  const bindContentRef = useCallback((node: HTMLDivElement | null) => {
    contentRef.current = node;
    setPortalContainer(node);
  }, []);
  const scrollRef = useRef<HTMLDivElement>(null);
  const planOverviewScrollRef = useRef(0);
  const [planView, setPlanView] = useState<PlanView>("overview");
  const activeSection = normalizeSection(settingsSection) ?? "account";
  const planDetailTitle = planView === "credits" ? c.creditDetailsTitle
    : planView === "student" ? c.studentOfferTitle
      : planView === "referral" ? c.referralEntryTitle
        : null;

  const changePlanView = (next: PlanView) => {
    const scroll = scrollRef.current;
    if (planView === "overview" && next !== "overview" && scroll) {
      planOverviewScrollRef.current = scroll.scrollTop;
    }
    setPlanView(next);
  };

  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll || activeSection !== "plan") return;
    const target = planView === "overview" ? planOverviewScrollRef.current : 0;
    scroll.scrollTop = target;
    const frame = window.requestAnimationFrame(() => {
      if (scrollRef.current) scrollRef.current.scrollTop = target;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeSection, planView]);

  useEffect(() => {
    if (settingsOpen && activeSection === "plan") return;
    setPlanView("overview");
    planOverviewScrollRef.current = 0;
  }, [activeSection, settingsOpen]);

  const selectSection = (section: SectionId) => {
    if (section !== "plan") {
      setPlanView("overview");
      planOverviewScrollRef.current = 0;
    }
    setSettingsSection(section);
  };

  return (
    <Dialog.Root open={settingsOpen} onOpenChange={setSettingsOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="dlg-overlay" />
        <Dialog.Content
          ref={bindContentRef}
          tabIndex={-1}
          className="set"
          aria-describedby={undefined}
          /* 打开时焦点落到面板本身，不落到左栏第一项——「账号」被自动聚焦后挂着
             一圈绿色焦点环、和真正选中的分区并排像双选中，且切分区它也不消失。 */
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            contentRef.current?.focus();
          }}
        >
          <Dialog.Title className="sr-only">{t("settings")}</Dialog.Title>
          <nav className="set-nav">
            <div className="set-nav-h eyebrow">{t("settings")}</div>
            {SECTION_GROUPS.map((group) => (
              <div className="set-nav-group" key={group.key}>
                <div className="set-nav-group-label">{t(group.key)}</div>
                {group.ids.map((id) => {
                  const section = SECTION_BY_ID.get(id)!;
                  return (
                    <button
                      key={section.id}
                      className={`set-nav-item ${activeSection === section.id ? "is-on" : ""}`}
                      onClick={() => selectSection(section.id)}
                    >
                      <section.icon size={16} />
                      <span>{t(section.key)}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
          <div className="set-main">
            {/* 页头带：照 Cloudflare 设置页的做法——标题在左、页级动作在右、下面压一条线。
                原来每个分区自己在内容里写一个 20/600 的大标题，而左栏选中项就是同一个词，
                相隔两百像素写两遍；关闭钮则绝对定位浮在右上角，没有归属。
                现在标题和关闭钮同在一条带里，各有各的位置。 */}
            <div className="set-head">
              {activeSection === "plan" && planDetailTitle && (
                <button className="set-head-back" aria-label={c.backToPlan} onClick={() => changePlanView("overview")}>
                  <ArrowLeft size={17} />
                </button>
              )}
              <span className="set-head-t">{planDetailTitle || t(SECTION_BY_ID.get(activeSection)?.key ?? "settings")}</span>
              <button className="set-x" aria-label={t("close")} onClick={() => setSettingsOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <div className="set-scroll" ref={scrollRef}>
              {activeSection === "model" && modelPane ? modelPane(portalContainer) : renderPane(activeSection, planView, changePlanView, portalContainer)}
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/**
 * Mobile settings are navigation, not a compressed desktop dialog. The root
 * shows the information architecture; each section gets its own page and the
 * browser history supplies predictable Back behaviour.
 */
export function SettingsPage({ modelPane }: { modelPane?: (portalContainer?: HTMLElement | null) => React.ReactNode } = {}) {
  const { section: sectionParam, detail: detailParam } = useParams<{ section?: string; detail?: string }>();
  const section = normalizeSection(sectionParam);
  const planView = section === "plan" ? normalizePlanView(detailParam) : null;
  const nav = useNavigate();
  const location = useLocation();
  const { t, lang } = useLang();
  const c = commerceCopy(lang);
  const acct = useAccount();
  const embedSuffix = new URLSearchParams(location.search).get("embed") === "1" ? "?embed=1" : "";

  useEffect(() => {
    if (sectionParam && !section) nav("/app/settings", { replace: true });
    else if (detailParam && (!planView || section !== "plan")) {
      nav(section ? `/app/settings/${section}` : "/app/settings", { replace: true });
    }
  }, [detailParam, nav, planView, section, sectionParam]);

  const goBack = () => {
    if (window.history.length > 1) nav(-1);
    else nav("/app", { replace: true });
  };

  if (!section) {
    return (
      <section className="set-page set-page-root" aria-labelledby="settings-page-title">
        <SettingsPageHeader title={t("settings")} onBack={goBack} />
        <div className="set-page-body">
          {SECTION_GROUPS.map((group) => {
            const sections = group.ids
              .map((id) => SECTION_BY_ID.get(id)!)
              .filter((item) => !("desktopOnly" in item && item.desktopOnly));
            return (
              <section className="set-page-group" key={group.key} aria-labelledby={`settings-group-${group.key}`}>
                <h2 id={`settings-group-${group.key}`} className="set-page-group-title">{t(group.key)}</h2>
                <div className="set-page-list">
                  {sections.map((item) => {
                    const description = item.id === "account" && !acct
                      ? t("set_account_desc_signed_out")
                      : t(item.desc);
                    return (
                      <button
                        className="set-page-item"
                        key={item.id}
                        onClick={() => nav(`/app/settings/${item.id}`)}
                      >
                        <span className="set-page-item-icon" aria-hidden="true"><item.icon size={18} /></span>
                        <span className="set-page-item-copy">
                          <span className="set-page-item-title">{t(item.key)}</span>
                          <span className="set-page-item-desc">{description}</span>
                        </span>
                        <ChevronRight className="set-page-item-go" size={18} aria-hidden="true" />
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      </section>
    );
  }

  const planDetailTitle = planView === "credits" ? c.creditDetailsTitle
    : planView === "student" ? c.studentOfferTitle
      : planView === "referral" ? c.referralEntryTitle
        : null;
  const setPlanView = (view: PlanView) => {
    if (view === "overview") {
      const state = location.state as { fromPlanOverview?: boolean } | null;
      if (planView !== "overview" && state?.fromPlanOverview) {
        nav(-1);
        return;
      }
      nav(`/app/settings/plan${embedSuffix}`);
      return;
    }
    nav(`/app/settings/plan/${view}${embedSuffix}`, {
      state: { fromPlanOverview: planView === "overview" },
    });
  };

  return (
    <section className="set-page set-page-detail" aria-labelledby="settings-page-title">
      <SettingsPageHeader
        title={planDetailTitle || t(SECTION_BY_ID.get(section)?.key ?? "settings")}
        onBack={planDetailTitle ? () => setPlanView("overview") : goBack}
      />
      <div className="set-page-body set-page-pane">{section === "model" && modelPane ? modelPane() : renderPane(section, planView || "overview", setPlanView)}</div>
    </section>
  );
}

function SettingsPageHeader({ title, onBack }: { title: string; onBack: () => void }) {
  const { t } = useLang();
  return (
    <header className="set-page-head">
      <button className="set-page-back" aria-label={t("back")} onClick={onBack}>
        <ArrowLeft size={20} />
      </button>
      <h1 id="settings-page-title" className="set-page-title">{title}</h1>
      <span className="set-page-head-space" aria-hidden="true" />
    </header>
  );
}

function renderPane(
  section: SectionId,
  planView: PlanView = "overview",
  onPlanViewChange?: (view: PlanView) => void,
  portalContainer?: HTMLElement | null,
) {
  if (section === "account") return <AccountPane />;
  if (section === "profile") return <ProfilePane />;
  if (section === "plan") return onPlanViewChange
    ? <PlanPane view={planView} onViewChange={onPlanViewChange} portalContainer={portalContainer} />
    : <PlanPane />;
  if (section === "appearance") return <AppearancePane />;
  if (section === "assistant") return <AssistantPane />;
  if (section === "model") return <ByokSettings portalContainer={portalContainer} />;
  if (section === "privacy") return <PrivacyPane />;
  if (section === "shortcuts") return <ShortcutsPane />;
  return <AboutPane />;
}

/* `stacked` puts the control on its own line under the label — a 10-swatch grid
   has no business squeezing into the right-hand control column. */

function AccountPane() {
  const { t } = useLang();
  const { toast } = useApp();
  const [confirmDel, setConfirmDel] = useState(false);
  const [wiping, setWiping] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [savingName, setSavingName] = useState(false);
  // 邮箱原来写死成 alex@greenroom.app，退出登录只弹个提示。现在都接真的。
  const acct = useAccount();
  const { prefs } = useApp();
  const securityReview =
    import.meta.env.DEV &&
    typeof window !== "undefined" &&
    /^(?:localhost|127\.0\.0\.1)$/.test(window.location.hostname) &&
    new URLSearchParams(window.location.search).get("review") === "security";
  /* 账号身份与侧栏共用同一口径；求职资料已拆成独立分区，不再混入账号。 */
  const ident = resolveAccountIdentity({
    email: acct?.email,
    displayName: acct?.displayName,
    signedInLabel: t("account_label"),
    signedOutLabel: t("auth_not_signed_in"),
    hue: "#0ea972",
    seed: prefs.meSeed,
  });
  const [accountName, setAccountName] = useState(ident.name);
  useEffect(() => {
    if (!editingName) setAccountName(ident.name);
  }, [editingName, ident.name]);

  const closeNameEditor = () => {
    setAccountName(ident.name);
    setEditingName(false);
  };
  const saveAccountName = async () => {
    if (!acct || !accountName.trim() || savingName) return;
    setSavingName(true);
    try {
      const saved = await updateAccountDisplayName(accountName);
      setAccountName(saved);
      setEditingName(false);
      toast(t("account_name_saved"), { tone: "success" });
    } catch {
      toast(t("account_name_save_error"), { tone: "error" });
    } finally {
      setSavingName(false);
    }
  };
  return (
    <div className="set-pane">
      <h2 className="sr-only">{t("set_account")}</h2>
      {!securityReview && <div className="set-ident">
        <AccountAvatar signedIn={!!acct} name={ident.name} hue={ident.hue} size={52} seed={ident.seed} />
        <div className="grow">
          <div className="set-ident-n">{ident.name}</div>
          <div className="set-ident-e">{acct?.email}</div>
        </div>
        {acct && <Button
          variant="secondary"
          size="sm"
          disabled={savingName}
          onClick={() => (editingName ? closeNameEditor() : setEditingName(true))}
        >
          {t(editingName ? "cancel" : "account_name_edit")}
        </Button>}
      </div>}

      {!securityReview && acct && editingName && (
        <form
          className="set-editid set-account-name-editor"
          onSubmit={(event) => {
            event.preventDefault();
            void saveAccountName();
          }}
        >
          <Field label={t("account_name")}>
<Input

              value={accountName}
              maxLength={ACCOUNT_DISPLAY_NAME_MAX}
              aria-describedby="account-name-hint"
              onChange={(event) => setAccountName(event.target.value)}
              autoFocus
            />
</Field>
          <p id="account-name-hint" className="set-account-name-hint">{t("account_name_hint")}</p>
          <div className="set-keyrow">
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={!accountName.trim() || savingName}
              icon={savingName ? <Loader2 className="auth-spin" size={14} /> : undefined}
            >
              {t(savingName ? "account_name_saving" : "save")}
            </Button>
          </div>
        </form>
      )}

      {/* 登录了就该看见「我的东西同步了吗」。原来这件事在「云同步」那一屏，
          和一堆要用户自己填的 Supabase 配置摆在一起——配置撤掉之后，剩的这一件
          本来就属于账号。 */}
      {!securityReview && <SyncPane />}

      {(acct || securityReview) && <div className="set-group-h eyebrow">{t("account_security")}</div>}
      {(acct || securityReview) && <MfaSettings key={acct?.userId ?? "local-security-review"} userId={acct?.userId ?? "local-security-review"} review={securityReview} />}

      {acct && <div className="set-group-h eyebrow">{t("danger_zone")}</div>}
      {acct && (
        <Row label={t("sign_out")} hint={t("sign_out_hint")}>
          <Button
            variant="secondary"
            size="sm"
            icon={<LogOut size={14} />}
            onClick={() => {
              void logOut().then((result) => {
                toast(t(result === "revoked" ? "signed_out" : "signed_out_unconfirmed"), {
                  tone: result === "revoked" ? "success" : "error",
                });
              });
            }}
          >
            {t("sign_out")}
          </Button>
        </Row>
      )}
      {/* 原来这一行叫「删除账号」、承诺永久删除，点了只弹一句「已提交（预览）」。
          浏览器里删不掉登录账号（要管理员密钥），能删的是云端那份数据——就照这个
          写、也照这个做：云端清空、本机清空、退出登录。 */}
      {acct && (
      <Row label={t("delete_cloud")} hint={t("delete_cloud_hint")}>
        <Button
          variant="danger"
          size="sm"
          icon={<Trash2 size={14} />}
          disabled={wiping}
          onClick={async () => {
            if (!confirmDel) {
              setConfirmDel(true);
              return;
            }
            setConfirmDel(false);
            setWiping(true);
            try {
              await deleteCloudData();
              const result = await logOut();
              toast(t(result === "revoked" ? "deleted_cloud" : "deleted_cloud_unconfirmed"), {
                tone: result === "revoked" ? "success" : "error",
              });
            } catch (e) {
              toast(errText(e, t), { tone: "error" });
            } finally {
              setWiping(false);
            }
          }}
        >
          {confirmDel ? t("confirm_delete") : t("delete_cloud")}
        </Button>
      </Row>
      )}
    </div>
  );
}

function ProfilePane() {
  const { t } = useLang();
  const { toast } = useApp();
  const profile = useProfile();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(profile.name ?? "");
  const [title, setTitle] = useState(profile.title ?? "");

  useEffect(() => {
    if (editing) return;
    setName(profile.name ?? "");
    setTitle(profile.title ?? "");
  }, [editing, profile.name, profile.title]);

  const closeEditor = () => {
    setName(profile.name ?? "");
    setTitle(profile.title ?? "");
    setEditing(false);
  };

  return (
    <div className="set-pane set-profile-pane">
      <h2 className="sr-only">{t("set_profile")}</h2>
      <p className="set-lede">{t("profile_scope_hint")}</p>
      <section className="set-profile" aria-label={t("profile_section")}>
        <div className="set-profile-actions">
          <Button variant="secondary" size="sm" onClick={() => (editing ? closeEditor() : setEditing(true))}>
            {editing ? t("cancel") : t("edit")}
          </Button>
        </div>
        {editing ? (
          <div className="set-editid">
            <Field label={t("profile_name")}>
<Input  value={name} onChange={(e) => setName(e.target.value)} autoFocus />
</Field>
            <Field label={t("profile_title")}>
<Input  value={title} onChange={(e) => setTitle(e.target.value)} />
</Field>
            <div className="set-keyrow">
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setProfile({ name: name.trim(), title: title.trim() });
                  setEditing(false);
                  toast(t("profile_saved"), { tone: "success" });
                }}
              >
                {t("save")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="set-profile-values">
            <div>
              <span>{t("profile_name")}</span>
              <strong className={profile.name?.trim() ? "" : "is-empty"}>
                {profile.name?.trim() || t("profile_name_empty")}
              </strong>
            </div>
            <div>
              <span>{t("profile_title")}</span>
              <strong className={profile.title?.trim() ? "" : "is-empty"}>
                {profile.title?.trim() || t("profile_title_empty")}
              </strong>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

/* 「我的东西同步了吗」。这一块现在长在账号那一屏里——它是账号的一部分，
   不值得单开一屏。表建没建是我们那头的事，出问题就如实说是我们的问题，
   不再把建表语句摆给用户叫他自己去执行。 */
function SyncPane() {
  const { t, lang } = useLang();
  const acct = useAccount();
  const st = useSyncStatus();
  const [tables, setTables] = useState<"unknown" | "ok" | "no-tables" | "no-session" | "error">("unknown");

  // 登录了才有必要探表；没登录时探不出所以然，也不该在这里刷网络请求
  useEffect(() => {
    if (!acct) {
      setTables("unknown");
      return;
    }
    let live = true;
    void checkTables().then((r) => live && setTables(r));
    return () => {
      live = false;
    };
  }, [acct?.userId]);

  if (!acct) return null;

  if (tables === "no-tables") {
    return (
      <div className="set-sync">
        <div className="set-group-h eyebrow">{t("sync_title")}</div>
        <p className="set-note">{t("sync_broken")}</p>
      </div>
    );
  }

  const label =
    st.state === "syncing" ? st.phase === "push" ? t("sync_state_saving")
      : st.total !== undefined ? t("sync_state_receiving", { done: st.completed ?? 0, total: st.total }) : t("sync_state_checking")
    : st.state === "idle" ? t("sync_state_pending")
    : st.state === "ok" ? t("sync_state_ok")
    : st.state === "error" ? t("sync_state_error")
    : t("sync_state_off");

  return (
    <div className="set-sync">
      <div className="set-group-h eyebrow">{t("sync_title")}</div>
      <div className="set-keyrow">
        <span className={`set-syncstate is-${st.state}`}>{label}</span>
        {st.at && (
          <span className="set-syncwhen">
            {t("sync_last", { t: new Date(st.at).toLocaleTimeString(lang === "zh" ? "zh-CN" : "en-US") })}
          </span>
        )}
        <Button variant="secondary" size="sm" onClick={() => void syncNow()} disabled={st.state === "syncing"}>
          <RefreshCw size={13} /> {t("sync_now")}
        </Button>
      </div>
      {/* 按失败的种类说话。原来贴的是 lib/sync.ts 里写给日志看的那句中文，
          英文界面下照样冒中文；server 那一档仍显示后端自己说的话。 */}
      {st.state === "error" && (
        <p className="set-note">
          {st.failure === "no-session"
            ? t("sync_e_nosession")
            : st.failure === "no-tables"
              ? t("sync_e_notables")
              : st.failure === "offline"
                ? t("sync_e_offline")
                : st.failure === "capacity" ? t("sync_e_capacity") : t("sync_e_server")}
        </p>
      )}
      {/* 只差 gr_docs 那张表：机会和简历照常跟着走，大件没接上。说清楚少的是哪几样，
          别让人以为「已同步」三个字管了全部。 */}
      {st.docs === "missing" && <p className="set-note">{t("sync_docs_missing")}</p>}
    </div>
  );
}

/* ============================================================================
   连接器
   ----------------------------------------------------------------------------
   一排连接器卡片，每张卡说清「它读什么、权限到哪、连没连上」，操作只有连接和断开。

   这一屏早先叫「邮箱」，正中间摆着一个「Google 客户端 ID」输入框，底下一段教人去
   Google Cloud 建 OAuth 客户端的说明——那不是产品，那是把部署方该做一次的事摊给了
   每一个用户。后来客户端 ID 挪进构建配置，2026-08-21 连整条 Google 授权取信的路
   一起撤了（原因写在 components/MailUpdate.tsx 开头），于是这里只剩浏览器助手。
   ============================================================================ */

function AssistantPane() {
  const { t } = useLang();
  const { prefs, setPref } = useApp();
  return (
    <div className="set-pane">
      <h2 className="sr-only">{t("set_assistant")}</h2>
      <p className="set-lede">{t("set_assistant_lede")}</p>
      <Row label={t("pref_show_trace")} hint={t("pref_show_trace_hint")}>
        <Toggle on={prefs.showTrace} onChange={(value) => setPref("showTrace", value)} />
      </Row>
      <Row label={t("pref_stream")} hint={t("pref_stream_hint")}>
        <Toggle on={prefs.stream} onChange={(value) => setPref("stream", value)} />
      </Row>
      <MemorySettings />
    </div>
  );
}

/* ---------------------------------------------------------------------------
   订阅
   ---------------------------------------------------------------------------
   全站只有这里和「快见底」那条提示会出现余额。不放顶栏是有意的：一个常年挂在
   眼前的数字，会让人做每一件事之前先算一次账，那正好是我们想让他不必做的事。

   自带密钥的人这一整页都不该看见余额——他的调用不经过我们，扣不到他头上。
--------------------------------------------------------------------------- */

function PrivacyPane() {
  const { t } = useLang();
  const { toast } = useApp();
  const [confirmClear, setConfirmClear] = useState(false);
  return (
    <div className="set-pane">
      <h2 className="sr-only">{t("set_privacy")}</h2>
      {/* 两份文档随站发布，这里给的是真链接。开头原来还有一段「你的数据默认存在本机，
          登录后加密同步到你的账号」——底下两行就是导出和清空，那一段只是把标题
          又说了一遍，而且「加密同步」这个说法比事实说得大。 */}
      <p className="set-lede">
        <a className="set-link" href="/legal/privacy.html" target="_blank" rel="noreferrer">
          {t("legal_privacy")}
        </a>
        {"　"}
        <a className="set-link" href="/legal/terms.html" target="_blank" rel="noreferrer">
          {t("legal_terms")}
        </a>
      </p>
      <Row label={t("export_data")} hint={t("export_data_hint")}>
        {/* 原来点了只弹一句「正在打包你的数据…」，什么都没打包。工作区本来就整份在本机，
            如实存成一个 JSON 就是了；导出的是当前这一份，示例条目的标记一并带着，
            看的人才分得清哪些是他自己的。 */}
        <Button
          variant="secondary"
          size="sm"
          icon={<Download size={14} />}
          onClick={() => {
            const name = downloadFile(
              `greenroom-${fileStamp()}.json`,
              JSON.stringify({ exportedAt: new Date().toISOString(), workspace: getWorkspace() }, null, 2),
              "application/json"
            );
            toast(t("exported_file", { name }), { tone: "success" });
          }}
        >
          {t("export_data")}
        </Button>
      </Row>
      <Row label={t("clear_cache")} hint={t("clear_cache_hint")}>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            if (!confirmClear) {
              setConfirmClear(true);
              return;
            }
            setConfirmClear(false);
            resetWorkspace();
            toast(t("cache_cleared"), { tone: "success" });
          }}
        >
          {confirmClear ? t("confirm_clear") : t("clear_cache")}
        </Button>
      </Row>
    </div>
  );
}

/* Raycast-style recorder: click a shortcut → capture the next chord → validate
   (must carry ⌘/Ctrl) → reject on conflict with a live warning → persist. */

function AboutPane() {
  const { t } = useLang();
  return (
    <div className="set-pane">
      <h2 className="sr-only">{t("set_about")}</h2>
      <p className="set-lede">{t("about_tagline")}</p>
      <Row label={t("version")}>
        <span className="set-ver">
          <span className="num">v2.0.0</span>
          <span className="set-ver-tag">preview</span>
        </span>
      </Row>
      {/* GitHub 开源仓库与 AGPL-3.0 协议入口 */}
      <Row label={t("open_source")} hint={t("open_source_hint")}>
        <a className="set-link" href={OSS_REPO} target="_blank" rel="noreferrer">
          github.com/YunyueLi/greenroom <ExternalLink size={12} />
        </a>
      </Row>
      <Row label={t("license")}>
        <span className="set-lic">
          <span className="num">AGPL-3.0</span>
          <span className="faint">{t("license_note")}</span>
        </span>
      </Row>
      <Row label={t("foot_col_contact")}>
        <a className="set-link" href="mailto:privacy@ungetsu.net">
          privacy@ungetsu.net <ExternalLink size={12} />
        </a>
      </Row>
      <Row label={t("legal_privacy_h")}>
        <span className="set-keyrow">
          <a className="set-link" href="/legal/privacy.html" target="_blank" rel="noreferrer">
            {t("legal_privacy")}
          </a>
          <a className="set-link" href="/legal/terms.html" target="_blank" rel="noreferrer">
            {t("legal_terms")}
          </a>
        </span>
      </Row>
    </div>
  );
}

