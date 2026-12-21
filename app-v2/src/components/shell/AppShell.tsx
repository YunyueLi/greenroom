import { allowsAssistantPanel } from "../../lib/assistant-route";
import { RouteBoundary } from "../RouteBoundary";
import { Outlet, NavLink, useLocation, useNavigate, useNavigationType, useSearchParams } from "react-router-dom";
import {
  Suspense,
  lazy,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type PointerEvent as ReactPointerEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import * as Dialog from "@radix-ui/react-dialog";
import {
  House,
  Columns3,
  X,
  PenLine,
  Library,
  Compass,
  Speech,
  Drama,
  AudioLines,
  Search,
  Bell,
  Plus,
  Paperclip,
  ArrowUp,
  Radio,
  PanelLeftClose,

  Settings,
  BookOpen,
  CircleHelp,
  Keyboard,
  Shield,
  LogOut,
  Mail,
  ArrowRight,
  ArrowLeft,
  ChevronRight,
  Menu,
  MessageCircle,
  Users,
  Telescope,
  Sparkles,
  CircleAlert,
  Target,
  FileText,
  ClipboardList,
  NotebookPen,
  Cloud,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";
import {
  AppProvider,
  useApp,
  ToastViewport,
  useMediaMinWidth,
  usePhoneViewport,
  LAYOUT,
  DESKTOP_RAIL_MIN,
} from "./app-context";
import { eventMatches, chordTokens } from "../../lib/keys";
import { warmRoute } from "../../lib/route-load";
import { ROOM_TABS, roomIdFrom, roomTabFrom, roomTabKey, roomTabParam } from "../../lib/room-nav";
import { CommunityDialog, CommunityItems, type CommunityChannel } from "./Community";
import { AiPanel } from "./AiPanel";
import { ThreadHistory, ThreadHistoryDrawer, ThreadTitle, preventHistorySearchDismiss } from "./ThreadHistory";

/* Below this width the AI panel becomes a slide-over drawer instead of a
   persistent column (keeps content usable on laptops/tablets).
   导出给作战室页头的开合钮（RoomRailToggle）共用同一断点。 */
export const RR_WIDE = 1180;
import { CommandPalette } from "./CommandPalette";
import { useComposer } from "./use-composer";
import { Settings as SettingsDialog } from "./Settings";
import { ResumeImportDialog } from "./ResumeImport";
const LiveOverlay = lazy(() => import("../../live/LiveOverlay").then((m) => ({ default: m.LiveOverlay })));
import { Button, IconButton, Kbd, Hint, TooltipProvider, SampleTag } from "../primitives";
import { AccountAvatar } from "../../lib/role-avatar";
import { resolveAccountIdentity } from "../../lib/me";
import { useWorkspace } from "../../data/demo-i18n";
import { logOut, useAccount, getSession } from "../../lib/auth";
import { isHydrating, useLocalOwner } from "../../lib/local-owner";
import { useCredits, CRITICAL } from "../../lib/credits";
import { syncNow, startAutoSync, useSyncStatus } from "../../lib/sync";
import { dropSamples } from "../../data/store";
import { useLang } from "../../i18n";
import { GreenroomDoor, GreenroomMark, Wordmark } from "../Brand";

/* 全局导航保持一列连续、等距的一级入口。页面内的视图、筛选和排序仍留在
   对应工作区，不占用全局导航；移动抽屉与桌面侧栏共用同一顺序。 */
type NavItem = { to: string; end?: boolean; icon: LucideIcon; key: string };

const ASSISTANT_NAV: NavItem = { to: "/app", end: true, icon: MessageCircle, key: "nav_command" };
const NAV: readonly NavItem[] = [
  ASSISTANT_NAV,
  { to: "/app/pipeline", icon: Columns3, key: "nav_pipeline" },
  { to: "/app/discover", icon: Telescope, key: "nav_discover" },
  { to: "/app/atlas", icon: Compass, key: "nav_atlas" },
  { to: "/app/studio", icon: PenLine, key: "nav_studio" },
  { to: "/app/stories", icon: Library, key: "nav_story" },
  { to: "/app/mock", icon: Drama, key: "nav_mock" },
  { to: "/app/live", icon: AudioLines, key: "nav_live" },
] as const;

/** Wrap children in a right-side tooltip only when the rail is compact. */
function RailHint({ label, children }: { label: string; children: ReactElement }) {
  const { railExpanded } = useApp();
  const desktop = useMediaMinWidth(DESKTOP_RAIL_MIN);
  if (desktop && railExpanded) return children;
  return (
    <Hint label={label} side="right">
      {children}
    </Hint>
  );
}

/* Active state computed by hand: Radix Slot (Tooltip asChild) stringifies a
   function-form NavLink className, so we must pass a plain string. Bonus:
   /app/opportunity/* keeps Pipeline lit (it's a pipeline drill-down). */
function RailNavItem({ n, count }: { n: NavItem; count?: number }) {
  const { t } = useLang();
  const { live } = useApp();
  const loc = useLocation();
  const p = loc.pathname;
  const isActive = n.end
    ? p === n.to
    : p.startsWith(n.to) || (n.to === "/app/pipeline" && p.startsWith("/app/opportunity"));
  return (
    <RailHint label={t(n.key)}>
      <NavLink
        to={n.to}
        className={`nav-item ${isActive ? "is-active" : ""}`}
        data-nav-key={n.key}
        aria-label={t(n.key)}
        aria-current={isActive ? "page" : undefined}
        /* 鼠标搭上来、或键盘走到这一项时就把那一屏的包下好。空闲预热本来也会下，
           这一手是给「刚进来就点」的那一两秒兜底。 */
        onPointerEnter={() => warmRoute(n.to)}
        onFocus={() => warmRoute(n.to)}
      >
        <span className="nav-ico">
          <n.icon size={18} />
        </span>
        <span className="nav-label rail-fade">{t(n.key)}</span>
        {!!count && <span className="nav-count rail-fade">{count}</span>}
        {/* 绿点只在实时真的开着时亮。原来它常亮在「实时助手」上，是装饰不是状态 */}
        {n.key === "nav_live" && live !== "off" && <span className="nav-live-dot" />}
      </NavLink>
    </RailHint>
  );
}

/* 进了作战室，左栏整条换成这条机会自己的分区——照 Cloudflare 进入一个域名的做法：
   顶上一行「回到管线」，下面是这条机会的七个分区。原来进作战室左栏还是全局那套七项，
   而这条机会自己的分区挤在页头一条横向页签里，宽屏上白占一行、窄屏上要横滑。

   分区清单在 lib/room-nav.ts，和作战室共用一份；当前在哪一区由地址里的 tab 决定，
   所以左栏点一下就能驱动那一屏。 */
const ROOM_ICON = {
  Overview: House,
  Job: ClipboardList,
  Fit: Target,
  Materials: FileText,
  Research: Telescope,
  Interview: Speech,
  Debrief: NotebookPen,
} as const;

function RoomNav({ id }: { id: string }) {
  const { t } = useLang();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const cur = roomTabFrom(params.get("tab"));
  return (
    <>
      <RailHint label={t("room_back")}>
        <button className="nav-item nav-back" aria-label={t("room_back")} onClick={() => nav("/app/pipeline")}>
          <span className="nav-ico">
            <ArrowLeft size={18} />
          </span>
          <span className="nav-label rail-fade">{t("room_back")}</span>
        </button>
      </RailHint>
      <div className="rail-sep" />
      <nav className="rail-nav">
        {ROOM_TABS.map((tb) => {
          const Ico = ROOM_ICON[tb];
          const q = roomTabParam(tb);
          return (
            <RailHint key={tb} label={t(roomTabKey(tb))}>
              <button
                className={`nav-item ${tb === cur ? "is-active" : ""}`}
                aria-label={t(roomTabKey(tb))}
                aria-current={tb === cur ? "page" : undefined}
                onClick={() => nav(`/app/opportunity/${id}${q ? `?tab=${q}` : ""}`, { replace: true })}
              >
                <span className="nav-ico">
                  <Ico size={18} />
                </span>
                <span className="nav-label rail-fade">{t(roomTabKey(tb))}</span>
              </button>
            </RailHint>
          );
        })}
      </nav>
    </>
  );
}

function LeftRail() {
  const { railExpanded, setRailExpanded, railW, keymap, setCmdOpen } = useApp();
  const { t } = useLang();
  const desktop = useMediaMinWidth(DESKTOP_RAIL_MIN);
  const expanded = desktop && railExpanded;
  const loc = useLocation();
  /* 在作战室里就换成那条机会自己的分区 */
  const roomId = roomIdFrom(loc.pathname);
  const { opportunities } = useWorkspace();
  /* 真数：写了截止时间又还没走完的下一步。零就不显示这一项——
     一个恒定亮着「4」的角标，用户第一次点进去发现什么都没有，之后就再也不看角标了。 */
  const followUps = opportunities.filter(
    (o) => !o.sample && o.stage !== "closed" && !!(o.dueAt || o.nextAction.due)
  ).length;
  /* 收起 / 展开时门跟着摆一下。官网是鼠标移到字标上门朝里开，这一栏开合是同一件事的
     另一半，那一下也该看见门动。标记挂在 .rail 上而不是门本身：收起与展开渲染的是两个
     不同的元素（一个回首页的链接、一个展开的按钮），门会跟着重新挂载，挂在它身上的
     过渡跑不起来；挂在这一栏上，新挂上来的门一上来就带着动画，正好放一次。
     首次进页面不摆——那不是他点出来的。 */
  const [swing, setSwing] = useState(false);
  const railFirst = useRef(true);
  useEffect(() => {
    if (railFirst.current) {
      railFirst.current = false;
      return;
    }
    setSwing(true);
    /* 比动画（shell.css 里 200ms）留一点余量再撤类名，避免中途截断。 */
    const id = window.setTimeout(() => setSwing(false), 240);
    return () => window.clearTimeout(id);
  }, [expanded]);
  return (
    /* Width is inline only while expanded — collapsed falls back to the CSS
       --rail-w-compact so the sidebar shortcut still animates 232⇄56 cleanly. */
    <aside
      className={`rail ${expanded ? "is-open" : "is-compact"} ${desktop ? "" : "is-tablet"} ${swing ? "is-swing" : ""}`}
      style={expanded ? { width: railW } : undefined}
    >
      <div className="rail-top">
        {expanded ? (
          <>
            <NavLink to="/app" className="rail-brand" aria-label="Greenroom home">
              <span className="rail-slot">
                <GreenroomDoor size={26} />
              </span>
              <span className="rail-fade">
                <Wordmark />
              </span>
            </NavLink>
            <Hint label={t("search_cmd")} side="right">
              <IconButton className="rail-search" label={t("search_cmd")} onClick={(event) => { event.currentTarget.focus(); setCmdOpen(true); }}><Search size={18} /></IconButton>
            </Hint>
            <Hint label={<span className="tip-sc">{t("rail_collapse")}<Kbd>{chordTokens(keymap.sidebar).join("")}</Kbd></span>} side="right">
              <IconButton
                className="rail-toggle"
                label={t("rail_collapse")}
                aria-expanded="true"
                onClick={() => setRailExpanded(false)}
              >
                <PanelLeftClose size={18} />
              </IconButton>
            </Hint>
          </>
        ) : desktop ? (
          /* 收起时 logo 那一格兼任展开钮，照 ChatGPT。
             一度拆成「logo 回首页 + 单独一枚展开钮」，多出来的那一枚是冗余：
             这一栏收起时只有一列图标，顶上摆两个都是「面板」意味的东西，
             人分不清该点哪个。回首页在展开态由 logo 承担，收起态先展开再说。 */
          <Hint label={<span className="tip-sc">{t("rail_expand")}<Kbd>{chordTokens(keymap.sidebar).join("")}</Kbd></span>} side="right">
            <button
              className="rail-brand rail-brand-btn"
              aria-label={t("rail_expand")}
              aria-expanded="false"
              onClick={() => setRailExpanded(true)}
            >
              <span className="rail-slot">
                <GreenroomDoor size={26} />
              </span>
            </button>
          </Hint>
        ) : (
          <Hint label="Greenroom" side="right">
            <NavLink to="/app" className="rail-brand" aria-label="Greenroom home">
              <span className="rail-slot">
                <GreenroomDoor size={26} />
              </span>
            </NavLink>
          </Hint>
        )}
      </div>

      <div className="rail-body">
        {!expanded && <RailHint label={t("search_cmd")}><button type="button" className="nav-item rail-search-compact" aria-label={t("search_cmd")} onClick={(event) => { event.currentTarget.focus(); setCmdOpen(true); }}><span className="nav-ico"><Search size={18} /></span></button></RailHint>}
        {roomId ? (
          <RoomNav id={roomId} />
        ) : (
          <nav className="rail-nav" aria-label={t("nav_primary")}>
            {NAV.map((n) => (
              <RailNavItem
                key={n.to}
                n={n}
                count={n.key === "nav_pipeline" ? followUps : undefined}
              />
            ))}
          </nav>
        )}

        {(loc.pathname === "/app" || loc.pathname === "/app/") &&
          (expanded ? <ThreadHistory /> : <ThreadHistoryDrawer />)}
      </div>

      <div className="rail-foot">
        <ProfileMenu />
      </div>
    </aside>
  );
}

/* 帮助入口复用已有手册、设置与法律页面，并保留当前业务页面的指南。 */
const HELP_PAGES: { test: RegExp; slugs: string[] }[] = [
  { test: /^\/app\/pipeline/, slugs: ["pipeline"] },
  { test: /^\/app\/discover/, slugs: ["pipeline", "credits"] },
  { test: /^\/app\/opportunity/, slugs: ["materials", "pipeline"] },
  { test: /^\/app\/studio/, slugs: ["materials"] },
  { test: /^\/app\/stories/, slugs: ["materials"] },
  { test: /^\/app\/atlas/, slugs: ["quickstart"] },
  { test: /^\/app\/mock/, slugs: ["rehearsal"] },
  { test: /^\/app\/live/, slugs: ["live", "troubleshooting"] },
  { test: /^\/app$/, slugs: ["quickstart"] },
];

function HelpContent({ onNavigate }: { onNavigate?: () => void }) {
  const { t, lang } = useLang();
  const { openSettings } = useApp();
  const loc = useLocation();
  const suffix = lang === "zh" ? ".html" : ".en.html";
  const slugs = (HELP_PAGES.find((r) => r.test.test(loc.pathname))?.slugs ?? [])
    .filter((slug) => slug !== "quickstart");
  return <>
    <DropdownMenu.Item asChild>
      <a className="menu-item" href={`/manual/quickstart${suffix}`} target="_blank" rel="noreferrer">
        <CircleHelp /><span className="grow">{t("help_center")}</span>
      </a>
    </DropdownMenu.Item>
    {slugs.map((slug) => (
      <DropdownMenu.Item key={slug} asChild>
        <a className="menu-item" href={`/manual/${slug}${suffix}`} target="_blank" rel="noreferrer">
          <BookOpen /><span className="grow">{t(`man_${slug}`)}</span>
        </a>
      </DropdownMenu.Item>
    ))}
    <DropdownMenu.Item className="menu-item" onSelect={() => { onNavigate?.(); openSettings("shortcuts"); }}>
      <Keyboard /><span className="grow">{t("set_shortcuts")}</span>
    </DropdownMenu.Item>
    <DropdownMenu.Separator className="menu-sep" />
    <DropdownMenu.Item asChild>
      <a className="menu-item" href={`/legal/terms${suffix}`} target="_blank" rel="noreferrer">
        <FileText /><span className="grow">{t("legal_terms_h")}</span>
      </a>
    </DropdownMenu.Item>
    <DropdownMenu.Item asChild>
      <a className="menu-item" href={`/legal/privacy${suffix}`} target="_blank" rel="noreferrer">
        <Shield /><span className="grow">{t("legal_privacy_h")}</span>
      </a>
    </DropdownMenu.Item>
    <DropdownMenu.Item asChild>
      <a className="menu-item" href="mailto:privacy@ungetsu.net">
        <Mail /><span className="grow">{t("help_support")}</span>
      </a>
    </DropdownMenu.Item>
  </>;
}

function HelpMenu() {
  const { t } = useLang();
  return (
    <DropdownMenu.Sub>
      <DropdownMenu.SubTrigger className="menu-item" aria-label={t("help_open")}>
        <CircleHelp size={15} />
        <span className="grow">{t("help_open")}</span>
        <ChevronRight size={14} />
      </DropdownMenu.SubTrigger>
      <DropdownMenu.Portal>
        <DropdownMenu.SubContent className="menu menu-help" sideOffset={6} collisionPadding={8}>
          <HelpContent />
        </DropdownMenu.SubContent>
      </DropdownMenu.Portal>
    </DropdownMenu.Sub>
  );
}

/* 侧栏底部显示当前账号与同步状态。应用路由已经要求登录，这里不再承担匿名入口。 */
function ProfileMenu({ mobile = false, onNavigate }: { mobile?: boolean; onNavigate?: () => void }) {
  const { t } = useLang();
  const { toast, openSettings, prefs } = useApp();
  const acct = useAccount();
  const [menuPage, setMenuPage] = useState<"main" | "help" | "community">("main");
  const [community, setCommunity] = useState<CommunityChannel | null>(null);
  const communityPending = useRef<CommunityChannel | null>(null);
  const profileTrigger = useRef<HTMLButtonElement>(null);
  const communityTrigger = useRef<HTMLDivElement>(null);
  const helpTrigger = useRef<HTMLDivElement>(null);
  const helpBack = useRef<HTMLDivElement>(null);
  const previousPage = useRef(menuPage);
  useEffect(() => {
    if (menuPage !== "main") helpBack.current?.focus();
    else if (previousPage.current === "help") helpTrigger.current?.focus();
    else if (previousPage.current === "community") communityTrigger.current?.focus();
    previousPage.current = menuPage;
  }, [menuPage]);
  /* 同步没成功要有个去处。原来它挂在顶栏的通知铃上，那枚铃另外两条（生成失败、
     机会太久没动）在它们该在的地方本来就看得见——生成失败在那条机会上带重试，
     太久没动在管线的「更新」列里。剩这一条搬到账号这一行：同步是账号的事。 */
  const sync = useSyncStatus();
  const syncBad = sync.state === "error";

  /* 候选人姓名属于简历与面试资料，不是账号昵称。昵称从认证资料读取；老账号尚未
     设置时回退到邮箱前缀，不再从本地求职资料或示例人物借名字。 */
  const identity = resolveAccountIdentity({
    email: acct?.email,
    displayName: acct?.displayName,
    signedInLabel: t("account_label"),
    signedOutLabel: t("auth_login_cta"),
    hue: "#0ea972",
    seed: prefs.meSeed,
  });
  const { name, email } = identity;
  const second = email || t("auth_not_signed_in");
  const settings = (section?: string) => {
    onNavigate?.();
    openSettings(section);
  };

  return (
    <>
    <DropdownMenu.Root onOpenChange={(open) => { if (!open) setMenuPage("main"); }}>
      <DropdownMenu.Trigger asChild>
        <button ref={profileTrigger} type="button" className={mobile ? "mnav-account" : "rail-profile"} aria-label={name}>
          <span className="rail-slot">
            <AccountAvatar signedIn={!!acct} name={name} hue={identity.hue} size={26} seed={identity.seed} />
            {syncBad && <span className="rail-profile-warn" />}
          </span>
          {mobile ? (
            <span className="mnav-account-copy"><strong>{name}</strong><span>{second}</span></span>
          ) : <span className="grow rail-fade truncate rail-profile-n">{name}</span>}
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className={`menu menu-profile ${menuPage === "help" ? "menu-help" : menuPage === "community" ? "menu-community" : ""}`} align="start" side="top" sideOffset={10} collisionPadding={8}
          onCloseAutoFocus={(event) => { if (communityPending.current) { event.preventDefault(); setCommunity(communityPending.current); communityPending.current = null; } }}
          onEscapeKeyDown={(event) => { if (menuPage !== "main") { event.preventDefault(); setMenuPage("main"); } }}>
          {menuPage !== "main" ? <>
            <DropdownMenu.Item ref={helpBack} className="menu-item" aria-label={t("back")}
              onSelect={(event) => { event.preventDefault(); setMenuPage("main"); }}>
              <ArrowLeft size={15} /><span className="grow">{t(menuPage === "help" ? "help_open" : "community_open")}</span>
            </DropdownMenu.Item>
            <DropdownMenu.Separator className="menu-sep" />
            {menuPage === "help" ? <HelpContent onNavigate={onNavigate} /> : <CommunityItems onSelect={(channel) => { communityPending.current = channel; }} />}
          </> : <>
          <DropdownMenu.Item className="menu-item menu-profile-account" onSelect={() => settings("account")}>
            <AccountAvatar signedIn={!!acct} name={name} hue={identity.hue} size={28} seed={identity.seed} />
            <div className="grow">
              <div className="truncate menu-head-n">{name}</div>
              <div className="truncate menu-head-t">{second}</div>
            </div>
            <ChevronRight className="menu-chevron" />
          </DropdownMenu.Item>
          <DropdownMenu.Separator className="menu-sep" />
          {/* 同步状态和「立即同步」长在账户那一节的 SyncPane 里。设置面板没有 "cloud"
              这一节（SECTIONS 里也没有），传它进去只会打开一个正文空白、左侧没有任何
              一项高亮的浮层——偏偏是在他最需要看失败原因的时候。 */}
          {syncBad && (
            <DropdownMenu.Item className="menu-item menu-item-warn" onSelect={() => settings("account")}>
              <CircleAlert size={15} /> <span className="grow">{t("notif_sync_failed")}</span>
            </DropdownMenu.Item>
          )}
          <DropdownMenu.Item className="menu-item" onSelect={() => settings()}>
            <Settings size={15} /> <span className="grow">{t("menu_settings")}</span>
          </DropdownMenu.Item>
          <DropdownMenu.Separator className="menu-sep" />
          {mobile ? <DropdownMenu.Item ref={communityTrigger} className="menu-item" onSelect={(event) => { event.preventDefault(); setMenuPage("community"); }}>
            <Users size={15} /><span className="grow">{t("community_open")}</span><ChevronRight size={14} />
          </DropdownMenu.Item> : <DropdownMenu.Sub>
            <DropdownMenu.SubTrigger className="menu-item"><Users size={15} /><span className="grow">{t("community_open")}</span><ChevronRight size={14} /></DropdownMenu.SubTrigger>
            <DropdownMenu.Portal><DropdownMenu.SubContent className="menu menu-community" sideOffset={6} collisionPadding={8}>
              <CommunityItems onSelect={(channel) => { communityPending.current = channel; }} />
            </DropdownMenu.SubContent></DropdownMenu.Portal>
          </DropdownMenu.Sub>}
          {mobile ? (
            <DropdownMenu.Item ref={helpTrigger} className="menu-item" aria-label={t("help_open")}
              onSelect={(event) => { event.preventDefault(); setMenuPage("help"); }}>
              <CircleHelp size={15} /><span className="grow">{t("help_open")}</span><ChevronRight size={14} />
            </DropdownMenu.Item>
          ) : <HelpMenu />}
          <DropdownMenu.Item
            className="menu-item"
            onSelect={() => {
              void logOut().then((result) => {
                toast(t(result === "revoked" ? "signed_out" : "signed_out_unconfirmed"), {
                  tone: result === "revoked" ? "success" : "error",
                });
              });
            }}
          >
            <LogOut size={15} /> <span className="grow">{t("menu_signout")}</span>
          </DropdownMenu.Item>
          </>}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
    <CommunityDialog channel={community} onClose={() => setCommunity(null)} returnFocusRef={profileTrigger} />
    </>
  );
}

/* 右栏开合钮不在顶栏了。它原来为了防止「有右栏/无右栏的屏之间搜索组横跳」
   在没右栏的屏上留隐形占位——右栏收归作战室一处之后，等于六个屏顶着一块
   空占位、整组控件永远贴不到右缘。现在开合钮长在作战室页头（RoomRailToggle，
   见 OpportunityRoom），顶栏全站恒定、贴右缘。 */

function Topbar() {
  const { setCmdOpen, live, setLive } = useApp();
  const { t } = useLang();
  const loc = useLocation();
  const nav = useNavigate();
  const phone = usePhoneViewport();
  const crumb = crumbFor(loc.pathname, t, useCurrentOppName(loc.pathname));
  const isHome = loc.pathname === "/app" || loc.pathname === "/app/";
  const backTo = loc.pathname.startsWith("/app/opportunity/")
    ? "/app/pipeline"
    : loc.pathname === "/app/mock/room"
      ? "/app/mock"
      : "";

  if (isHome && !phone && live === "off") return null;

  return (
    <header className={`topbar ${isHome ? "is-chat" : ""}`}>
      {phone && <MobileNavMenu />}
      {phone && backTo && (
        <IconButton label={t(backTo === "/app/pipeline" ? "room_back" : "back")} className="topbar-back" onClick={() => nav(backTo)}>
          <ArrowLeft size={18} />
        </IconButton>
      )}
      {/* Conversation identity belongs to the title; other routes keep their breadcrumb. */}
      {!isHome && (
        <nav className="topbar-crumb" aria-label={t("breadcrumb_label")}>
          <ol>
            {(phone ? crumb.slice(-1) : crumb).map((c, i, visibleCrumbs) => {
              const current = i === visibleCrumbs.length - 1;
              return (
                <li key={`${c.label}:${i}`}>
                  {!current && c.to ? (
                    <NavLink className="crumb crumb-link" to={c.to} end={c.to === "/app"} aria-label={c.label}>
                      <ArrowLeft className="crumb-back-icon" size={15} aria-hidden="true" />
                      <span className="crumb-label">{c.label}</span>
                    </NavLink>
                  ) : (
                    <span className="crumb crumb-current" title={c.label} aria-current={current ? "page" : undefined}>
                      {c.label}
                    </span>
                  )}
                  {!current && <ChevronRight className="crumb-sep" size={14} aria-hidden="true" />}
                </li>
              );
            })}
          </ol>
        </nav>
      )}
      {isHome && phone && <div className="topbar-chat-title"><ThreadTitle /></div>}
      <div className="grow" />
      {!isHome && <button className="cmdk" aria-label={t("search_cmd")} title={t("search_cmd")} onClick={(event) => { event.currentTarget.focus(); setCmdOpen(true); }}>
        <Search size={14} />
        <span className="cmdk-t">{t("search_cmd")}</span>
        <Kbd>⌘K</Kbd>
      </button>}
      {/* 「开启实时」不再常驻顶栏——一屏双绿的根源，而且四个入口绕过配置屏。
          开实时去面试间；这里只在实时开着时留一颗结束的口子。 */}
      {live !== "off" && (
        <Button variant="danger" size="md" icon={<Radio size={15} />} onClick={() => setLive("off")}>
          {t("end_live")}
        </Button>
      )}
      <AiToggle />
    </header>
  );
}

/* 助手栏的开合。指挥台本身就是这条对话的全屏形态，那一屏不出这枚钮——
   出了的话，同一条线程会在中间和右边各画一遍，人不知道该看哪一份。 */
function AiToggle() {
  const { t } = useLang();
  const { aiOpen, setAiOpen, live } = useApp();
  const { pathname } = useLocation();
  const nav = useNavigate();
  const phone = usePhoneViewport();
  if (live !== "off" || !allowsAssistantPanel(pathname)) return null;
  return (
    <Hint label={<span className="tip-sc">{t("ai_panel")}<Kbd>⌘J</Kbd></span>}>
      <IconButton
        label={t("ai_panel")}
        active={!phone && aiOpen}
        onClick={() => {
          /* 手机不是缩小的三栏桌面。助手在手机上是一层一级页面：点这里回到同一条
             全屏对话，保留当前线程；平板和桌面才继续使用并排栏或抽屉。 */
          if (phone) {
            setAiOpen(false);
            nav("/app");
            return;
          }
          setAiOpen((v) => !v);
        }}
      >
        <Sparkles size={17} />
      </IconButton>
    </Hint>
  );
}

/* 运行中的任务跟人走、不跟屏走——但载体是全局 AI 活动抽屉（⌘. / 顶栏 ⚡），
   不再挤进各屏右栏：右栏只留作战室的上下文一处。 */
function RightRail() {
  const { rightRail, rrCollapsed, rrDrawer, setRrDrawer, rightW, aiOpen } = useApp();
  const { t } = useLang();
  const wide = useMediaMinWidth(RR_WIDE);
  // Navigating (e.g. tapping a bottom tab while a mobile detail page is open)
  // dismisses the drawer, so you land on the new screen — not on its rail
  // content lingering open over it. Keyed on pathname only, so selecting a role
  // (state change, same route) still opens the detail normally.
  const loc = useLocation();
  useEffect(() => {
    setRrDrawer(false);
  }, [loc.pathname, setRrDrawer]);
  if (!rightRail) return null;
  /* 助手栏开着时右边只留一栏：两栏并排会把内容区挤到没法干活（1440 宽的屏上内容
     只剩四百多）。关掉助手栏，屏幕自己的右栏就回来。 */
  if (aiOpen) return null;
  // Wide: persistent column, hidden when collapsed. Narrow: the detail becomes a
  // pushed full-screen page with a contextual back button. Global tabs step away
  // until the user returns to the master list.
  if (wide && rrCollapsed) return null;
  const drawerOpen = !wide && rrDrawer;
  return (
    <>
      {drawerOpen && <div className="rr-scrim" onClick={() => setRrDrawer(false)} />}
      {/* Inline width only on the wide persistent column; the narrow drawer /
          full-screen page keep their CSS media widths. */}
      <aside
        className={`rightrail ${drawerOpen ? "is-open" : ""}`}
        style={wide ? { width: rightW } : undefined}
        aria-hidden={!wide && !rrDrawer}
      >
        <button className="rr-back" onClick={() => setRrDrawer(false)}>
          <ArrowLeft size={16} />
          {t("back")}
        </button>
        <div className="rightrail-scroll">{rightRail}</div>
      </aside>
    </>
  );
}

/* 手机端取消固定底栏。全局入口与桌面共用同一顺序，并在左侧全高抽屉连续排列；
   页面底部因此可以完整留给助手输入、表单操作和系统安全区。 */
function MobileNavMenu() {
  const { t } = useLang();
  const { setCmdOpen } = useApp();
  const loc = useLocation();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const commandRequested = useRef(false);
  const roomId = roomIdFrom(loc.pathname);
  const go = (to: string, replace = false) => {
    nav(to, { replace });
    setOpen(false);
  };
  const active = (item: NavItem) => item.end
    ? loc.pathname === item.to || loc.pathname === `${item.to}/`
    : loc.pathname.startsWith(item.to) || (item.to === "/app/pipeline" && !!roomId);

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) NAV.forEach((item) => warmRoute(item.to));
      }}
    >
      <Dialog.Trigger asChild>
        <IconButton ref={menuButton} label={t("nav_open_menu")} className="topbar-menu" aria-expanded={open}>
          <Menu size={19} />
        </IconButton>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="mnav-scrim" />
        <Dialog.Content className="mnav" aria-describedby={undefined} onEscapeKeyDown={preventHistorySearchDismiss}
          onCloseAutoFocus={(event) => {
            if (!commandRequested.current) return;
            event.preventDefault();
            commandRequested.current = false;
            menuButton.current?.focus();
            setCmdOpen(true);
          }}>
          <header className="mnav-head">
            <Dialog.Title className="mnav-brand">
              <GreenroomMark size={27} />
              <Wordmark />
            </Dialog.Title>
            <IconButton label={t("search_cmd")} onClick={() => { commandRequested.current = true; setOpen(false); }}><Search size={18} /></IconButton>
            <Dialog.Close asChild>
              <IconButton label={t("nav_close_menu")}>
                <X size={18} />
              </IconButton>
            </Dialog.Close>
          </header>

          <div className="mnav-body">
            {roomId && (
              <nav className="mnav-context" aria-label={t("nav_current_opportunity")}>
                <p className="mnav-group-label">{t("nav_current_opportunity")}</p>
                <button className="mnav-item mnav-back" onClick={() => go("/app/pipeline")}>
                  <ArrowLeft size={18} aria-hidden />
                  <span>{t("room_back")}</span>
                </button>
                {ROOM_TABS.map((tab) => {
                  const Icon = ROOM_ICON[tab];
                  const current = roomTabFrom(new URLSearchParams(loc.search).get("tab")) === tab;
                  const query = roomTabParam(tab);
                  return (
                    <button
                      key={tab}
                      className={`mnav-item mnav-item-nested ${current ? "is-active" : ""}`}
                      aria-current={current ? "page" : undefined}
                      onClick={() => go(`/app/opportunity/${roomId}${query ? `?tab=${query}` : ""}`, true)}
                    >
                      <Icon size={18} aria-hidden />
                      <span>{t(roomTabKey(tab))}</span>
                    </button>
                  );
                })}
              </nav>
            )}

            <nav className="mnav-primary" aria-label={t("nav_primary")}>
              {NAV.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={`mnav-item ${active(item) ? "is-active" : ""}`}
                  data-nav-key={item.key}
                  aria-current={active(item) ? "page" : undefined}
                  onClick={() => setOpen(false)}
                >
                  <item.icon size={19} aria-hidden />
                  <span>{t(item.key)}</span>
                </NavLink>
              ))}
            </nav>
            {(loc.pathname === "/app" || loc.pathname === "/app/") &&
              <ThreadHistory onNavigate={() => setOpen(false)} />}
          </div>

          <footer className="mnav-foot">
            <ProfileMenu mobile onNavigate={() => setOpen(false)} />
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/* A draggable seam pinned to the shell (not the scrolling panel, so it never
   drifts). Invisible until hover/focus/drag; drag to resize, double-click to
   reset, arrows/Home/End for keyboard. Rendered only on layouts where the
   column is a persistent panel — never on the touch/drawer layouts. */
function ColResize({
  side,
  pos,
  active,
  willCollapse,
  label,
  valueNow,
  valueMin,
  valueMax,
  onPointerDown,
  onDoubleClick,
  onKeyDown,
}: {
  side: "rail" | "rr";
  pos: number;
  active: boolean;
  willCollapse?: boolean;
  label: string;
  valueNow: number;
  valueMin: number;
  valueMax: number;
  onPointerDown: (e: ReactPointerEvent) => void;
  onDoubleClick: () => void;
  onKeyDown: (e: ReactKeyboardEvent) => void;
}) {
  return (
    <div
      className={`col-resize ${side === "rail" ? "rail-resize" : "rr-resize"} ${active ? "is-active" : ""} ${
        willCollapse ? "will-collapse" : ""
      }`}
      style={side === "rail" ? { left: pos } : { right: pos }}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={Math.round(valueNow)}
      aria-valuemin={valueMin}
      aria-valuemax={valueMax}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onDoubleClick={onDoubleClick}
      onKeyDown={onKeyDown}
    />
  );
}

/* ---- 切页时的滚动位置 -------------------------------------------------------
   滚动条不在窗口上，在内容列（.shell-surface）上，而这一列属于壳、切页时不重建——
   于是上一屏滚到哪，下一屏就从那儿开始：新页短一点就被浏览器夹回去，看着像内容
   自己跳了一下。换屏回到顶部，是所有网页的默认行为，这里要自己补上。

   只认路径变化：管线上「更新进度」那类只改查询串的跳转不该把人踢回顶部。
   浏览器前进后退（POP）另算——回到上一屏时按原来的位置还原，跟浏览器一致。
   ---------------------------------------------------------------------------- */
function useSurfaceScroll(ref: React.RefObject<HTMLElement>) {
  const { pathname } = useLocation();
  const navType = useNavigationType();
  const marks = useRef(new Map<string, number>());
  /* 滚动事件是异步来的，到达时 React 可能已经换完屏了。所以「这一下滚动算在哪一屏
     头上」不能从渲染闭包里取，要从这个随切屏同步更新的 ref 取——否则复位到顶部引发
     的那次滚动事件，会把上一屏刚记下的位置覆盖成 0，后退时就回不去了。 */
  const at = useRef(pathname);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const keep = () => marks.current.set(at.current, el.scrollTop);
    el.addEventListener("scroll", keep, { passive: true });
    return () => el.removeEventListener("scroll", keep);
  }, [ref]);

  /* 在浏览器画这一帧之前就位，所以看不到从旧位置跳到新位置的过程 */
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const back = navType === "POP" ? marks.current.get(pathname) : undefined;
    at.current = pathname;
    el.scrollTop = back ?? 0;
    /* 窄屏和矮屏退回整页滚动，那时滚动条在文档上 */
    const doc = document.scrollingElement;
    if (doc && doc.scrollTop > 0) doc.scrollTop = back ?? 0;
  }, [pathname, navType, ref]);
}

/* 余额快见底的时候提前说一句，而不是等他点下一步才发现做不了。
   只说一次：说过之后哪怕余额继续往下掉也不再打扰，直到他充上重新越过这条线。 */
function useLowCreditWarning() {
  const { toast, openSettings } = useApp();
  const { t } = useLang();
  const credits = useCredits();
  const warned = useRef(false);
  const bal = credits?.balance ?? null;
  const tier = credits?.tier;
  /* 从来没开通过的人余额本来就是 0，对他弹「额度用完了」是说错话——他没用过。
     那种状态由指挥台那段演示和它下面的开通入口负责，这里不插嘴。

     判据跟着计价模型换过一次：原来是「要邀请码且还没兑换」，邀请制连同免费赠额一起
     撤掉之后，档位里的 free 就等于「没开通过」——这一档本来就不送额度，余额恒为 0。
     换判据不是为了让它编译得过，是同一句话在新模型下的说法。 */
  const neverOpened = tier === "free";
  useEffect(() => {
    if (bal === null || tier === "unlimited" || !getSession() || neverOpened) return;
    if (bal > CRITICAL) {
      warned.current = false;
      return;
    }
    if (warned.current) return;
    warned.current = true;
    toast(bal <= 0 ? t("cr_out") : t("cr_low"), {
      action: { label: t("set_plan"), onClick: () => openSettings("plan") },
      duration: 8000,
    });
  }, [bal, tier, neverOpened]);
}

function ShellInner() {
  useLowCreditWarning();
  const {
    rightRail,
    live,
    railExpanded,
    setRailExpanded,
    railW,
    setRailW,
    rightW,
    setRightW,
    rrCollapsed,
    setCmdOpen,
  } = useApp();
  const nav = useNavigate();
  const loc = useLocation();
  const { t } = useLang();
  const surfaceRef = useRef<HTMLElement>(null);
  useSurfaceScroll(surfaceRef);
  const wide = useMediaMinWidth(RR_WIDE);
  const desktop = useMediaMinWidth(DESKTOP_RAIL_MIN);
  const phone = usePhoneViewport();
  const [resizing, setResizing] = useState<null | "rail" | "rr">(null);
  const [willCollapse, setWillCollapse] = useState(false);

  const settingsPage = loc.pathname.startsWith("/app/settings");

  // A rail can't drag so wide it crushes the work area below LAYOUT.contentMin
  // (so the toolbar/table never get squeezed into an unusable/clipping state).
  // Each side subtracts the OTHER side's current on-screen footprint.
  const leftFootprint = () => (railExpanded ? railW : LAYOUT.railCompact);
  const rightFootprint = () => (!!rightRail && wide && !rrCollapsed ? rightW : 0);
  const rightMax = () =>
    Math.max(LAYOUT.rightMin, Math.min(LAYOUT.rightMaxPx, window.innerWidth - leftFootprint() - LAYOUT.contentMin));
  const railMax = () =>
    Math.max(LAYOUT.railMin, Math.min(LAYOUT.railMax, window.innerWidth - rightFootprint() - LAYOUT.contentMin));

  const startRail = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX;
    const startW = railW;
    setResizing("rail");
    document.body.classList.add("is-col-resizing");
    let raw = startW;
    const move = (ev: PointerEvent) => {
      raw = startW + (ev.clientX - startX);
      setRailW(Math.min(raw, railMax())); // clamps ≥208 + content floor; raw below-threshold snaps collapse
      setWillCollapse(raw < LAYOUT.railCollapseAt);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.classList.remove("is-col-resizing");
      setResizing(null);
      setWillCollapse(false);
      if (raw < LAYOUT.railCollapseAt) {
        setRailW(startW); // remember the pre-drag width so re-expanding restores it
        setRailExpanded(false); // Notion-style snap to icon rail
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const startRr = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX;
    const startW = rightW;
    setResizing("rr");
    document.body.classList.add("is-col-resizing");
    const move = (ev: PointerEvent) => setRightW(Math.min(startW + (startX - ev.clientX), rightMax()));
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.classList.remove("is-col-resizing");
      setResizing(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  // Arrow keys move the separator; Home/End jump to the bounds (VS Code sash).
  const railKey = (e: ReactKeyboardEvent) => {
    if (e.key === "ArrowLeft") { e.preventDefault(); setRailW(railW - 16); }
    else if (e.key === "ArrowRight") { e.preventDefault(); setRailW(Math.min(railW + 16, railMax())); }
    else if (e.key === "Home") { e.preventDefault(); setRailW(LAYOUT.railMin); }
    else if (e.key === "End") { e.preventDefault(); setRailW(railMax()); }
  };
  const rrKey = (e: ReactKeyboardEvent) => {
    if (e.key === "ArrowLeft") { e.preventDefault(); setRightW(Math.min(rightW + 16, rightMax())); }
    else if (e.key === "ArrowRight") { e.preventDefault(); setRightW(rightW - 16); }
    else if (e.key === "Home") { e.preventDefault(); setRightW(LAYOUT.rightMin); }
    else if (e.key === "End") { e.preventDefault(); setRightW(rightMax()); }
  };

  const showRailHandle = railExpanded && desktop && live === "off";
  const showRrHandle = !!rightRail && wide && !rrCollapsed && live === "off";

  return (
    <div
      className={`shell ${rightRail ? "has-rr" : ""} ${resizing === "rail" ? "is-rail-resizing" : ""} ${
        resizing === "rr" ? "is-rr-resizing" : ""
      } ${settingsPage ? "is-settings-page" : ""}`}
    >
      <a className="skip-link" href="#workspace-content" onClick={() => surfaceRef.current?.focus()}>{t("skip_to_content")}</a>
      <LeftRail />
      {/* 顶栏横贯左栏与助手栏之间，情报栏从顶栏下方开始。
          情报栏是按屏出现的（有的屏有、有的屏没有），要是顶栏只罩到它的左边缘，
          搜索框整组会在两种屏之间横跳一个情报栏的宽度——顶栏是全站的锚，不能跟着
          页面挪。助手栏不一样：它是用户自己开合的常驻一栏，开着就每屏都开着，
          所以和左栏一样通到窗口最顶，栏头正好落在顶栏那条带里，中缝是一条直线。
          这也是 Cloudflare 的做法：Ask AI 那一栏从 y=0 起，顶栏到它的左边缘为止。 */}
      <div className={`shell-east ${loc.pathname.replace(/\/$/, "") === "/app" ? "is-assistant" : ""}`}>
        {!(phone && settingsPage) && <Topbar />}
        <div className="shell-east-body">
          <div className="shell-right">
            <div className="shell-body">
              <main id="workspace-content" tabIndex={-1} className="shell-surface" ref={surfaceRef}>
                {/* 切页时要是那一屏的包还没到，只有这块内容区在等，左栏顶栏照旧站着。
                    占位不带底色也不带骨架——预热之后这一步通常一帧都不到，闪一下反而
                    比什么都不闪更显廉价。 */}
                <RouteBoundary key={loc.key}>
                  <Suspense fallback={<div className="surface-wait" role="status">{t("route_loading")}</div>}>
                    <Outlet />
                  </Suspense>
                </RouteBoundary>
                <div className="composer-spacer" />
              </main>
            </div>
          </div>
          <RightRail />
        </div>
      </div>
      <AiPanel />
      {/* 代填那一屏挂在外壳上，不挂在作战室里——对话里发起的那一次，作战室可能
          根本没打开。 */}
      <AutoApplyHost />
      {showRailHandle && (
        <ColResize
          side="rail"
          pos={railW}
          active={resizing === "rail"}
          willCollapse={willCollapse}
          label={t("resize_rail")}
          valueNow={railW}
          valueMin={LAYOUT.railMin}
          valueMax={LAYOUT.railMax}
          onPointerDown={startRail}
          onDoubleClick={() => setRailW(LAYOUT.railDefault)}
          onKeyDown={railKey}
        />
      )}
      {showRrHandle && (
        <ColResize
          side="rr"
          pos={rightW}
          active={resizing === "rr"}
          label={t("resize_rr")}
          valueNow={rightW}
          valueMin={LAYOUT.rightMin}
          valueMax={LAYOUT.rightMaxPx}
          onPointerDown={startRr}
          onDoubleClick={() => setRightW(LAYOUT.rightDefault)}
          onKeyDown={rrKey}
        />
      )}
      {live !== "off" && (
        <Suspense fallback={null}>
          <LiveOverlay />
        </Suspense>
      )}
      <CommandPalette />
      <SettingsDialog />
      {/* 缺简历就走不下去的地方不少（找岗位、经历库、改写、模拟面试）。挂在这里，
          那些地方调 openResume() 就地补一份，人不用离开正在做的事。 */}
      <ResumeImportDialog />
      <ToastViewport />
    </div>
  );
}

/* 代填那一屏的宿主。整块按需加载：多数人不会用到它，那几百行不该躺在首屏的包里
   （原来它挂在作战室的按钮上，也是这么做的）。 */
const AutoApplyDialogLazy = lazy(() =>
  import("../AutoApply").then((m) => ({ default: m.AutoApplyDialog }))
);

function AutoApplyHost() {
  const { applyOppId, closeApply } = useApp();
  const { opportunities } = useWorkspace();
  const o = applyOppId ? opportunities.find((x) => x.id === applyOppId) : undefined;
  /* 机会中途被删了就把这一屏收掉，不要对着一条不存在的机会画表 */
  useEffect(() => {
    if (applyOppId && !o) closeApply();
  }, [applyOppId, o, closeApply]);
  if (!o) return null;
  return (
    <Suspense fallback={null}>
      <AutoApplyDialogLazy o={o} open onOpenChange={(b) => !b && closeApply()} />
    </Suspense>
  );
}

export function AppShell() {
  useAutoSync();
  const hydrating = useHydrating();
  return (
    <TooltipProvider>
      <AppProvider>{hydrating ? <ShellHydrating /> : <ShellInner />}</AppProvider>
    </TooltipProvider>
  );
}

/**
 * 这个账号的东西还没从云端到位。
 *
 * 挡的是「先渲染一份不属于他的内容」：换账号那一刻本机刚被清空（见 lib/auth.ts 的
 * wipeLocalUserData），此时工作台里摆的是随版本发的示例道具，直接渲染出来，人会
 * 以为自己的机会和简历都没了。所以在第一轮同步收尾之前，整屏只说一句正在取回。
 *
 * 不会永远挡着：同步无论成败都会把 hydrated 记上（lib/sync.ts 的 finally），
 * 断网时这一屏也会放行，改由设置里那条同步状态如实说明。
 */
function useHydrating(): boolean {
  const acct = useAccount();
  // 订阅归属记录，第一轮同步一结束这一屏就自己让开
  useLocalOwner();
  return isHydrating(acct?.userId);
}

function ShellHydrating() {
  const { t } = useLang();
  /* 这里不再摆三张没有含义的骨架卡。账号切换是一次明确的数据交接：保留熟悉的产品
     壳层，用「云端 → Greenroom」这一条路径说明正在发生什么；同步完成之前不渲染
     ShellInner，也就绝不会让上一账号的工作区内容闪现出来。 */
  return (
    <div className="shell shell-hydrating" role="status" aria-live="polite" aria-busy="true">
      <aside className="hy-rail" aria-hidden>
        <div className="hy-brand">
          <span className="rail-slot"><GreenroomMark size={26} /></span>
          <Wordmark />
        </div>
        <div className="hy-nav">
          {NAV.map(({ icon: Icon, key }) => (
            <span className="hy-nav-row" key={key}>
              <span className="hy-nav-icon"><Icon size={17} /></span>
              <span>{t(key)}</span>
            </span>
          ))}
        </div>
      </aside>
      <div className="hy-east">
        <div className="hy-top">
          <span className="hy-mobile-brand" aria-hidden>
            <GreenroomMark size={24} />
            <Wordmark />
          </span>
          <span className="hy-top-state">
            <span className="hy-live-dot" aria-hidden />
            {t("hydrate_progress")}
          </span>
        </div>
        <main className="hy-body">
          <div className="hy-stage">
            <div className="hy-route" aria-hidden>
              <span className="hy-cloud"><Cloud size={21} strokeWidth={1.8} /></span>
              <span className="hy-track"><span className="hy-packet" /></span>
              <span className="hy-door"><GreenroomDoor size={48} /></span>
            </div>
            <div className="hy-copy">
              <h1 className="hy-h">{t("hydrate_h")}</h1>
              <p className="hy-sub">{t("hydrate_sub")}</p>
            </div>
            <p className="hy-privacy">
              <ShieldCheck size={15} strokeWidth={1.8} aria-hidden />
              <span>{t("hydrate_privacy")}</span>
            </p>
          </div>
        </main>
      </div>
    </div>
  );
}

/* 登录期间挂上自动同步：改完数据静置几秒推上去，另外定时拉一次看别的设备改了什么。
   退出登录就摘掉——没有会话时同步只会一遍遍撞上未授权。 */
function useAutoSync() {
  const acct = useAccount();
  useEffect(() => {
    if (!acct) return;
    /* 登录 = 这是我的工作台。示例道具在这一刻就该退场，不然人分不清哪些是
       自己的，还可能拿着示例公司去定制简历、去排一场面试。撤掉之后再同步，
       免得把示例当成「本地有内容」推上云。 */
    dropSamples();
    void syncNow();
    return startAutoSync();
  }, [acct?.userId]);
}

/* helpers */
/* 作战室的面包屑与输入框上下文原来都写死示例的头一家——不管打开的是哪条机会。
   现在从地址里取 id、回工作区查真名；查不到（比如刚删掉）就退回「机会」两个字，
   不冒充别家公司。 */
function useCurrentOppName(path: string): string | undefined {
  const { opportunities, heroOpp } = useWorkspace();
  const m = path.match(/^\/app\/opportunity\/(.+)$/);
  if (!m) return undefined;
  /* 认不出这个 id 时作战室会退到 heroOpp（旧链接照样打得开），面包屑要跟着退到
     同一条——否则屏幕上明明是某家公司，面包屑写着「机会」，等于没写。
     公司名后面带上岗位：同一家投两个岗位时，只写公司名分不清在看哪一条。 */
  const o = opportunities.find((x) => x.id === decodeURIComponent(m[1])) ?? heroOpp;
  if (!o) return undefined;
  return o.role ? `${o.company}　${o.role}` : o.company;
}

interface AppCrumb {
  label: string;
  to?: string;
}

function crumbFor(path: string, t: (k: string) => string, oppName?: string): AppCrumb[] {
  const page = (label: string): AppCrumb[] => [{ label }];
  if (path === "/app" || path === "/app/") return page(t("nav_command"));
  if (path.startsWith("/app/pipeline")) return page(t("nav_pipeline"));
  if (path.startsWith("/app/discover")) return page(t("nav_discover"));
  if (path.startsWith("/app/opportunity")) {
    return [
      { label: t("nav_pipeline"), to: "/app/pipeline" },
      { label: oppName || t("nav_opportunity") },
    ];
  }
  if (path.startsWith("/app/studio")) return page(t("nav_studio"));
  if (path.startsWith("/app/stories")) return page(t("nav_story"));
  if (path.startsWith("/app/atlas")) return page(t("nav_atlas"));
  /* 模拟间和它的配置屏共用一条面包屑。合并成面试间那阵子这里写两级（面试间 /
     模拟练习），第二级是在报「你现在切在哪一档」——那是开关的事，开关没了就不用报。
     进了模拟间，屏幕正中就写着面哪一家，面包屑再补一层是重复。 */
  if (path.startsWith("/app/mock")) return page(t("nav_mock"));
  if (path.startsWith("/app/live")) return page(t("nav_live"));
  if (path.startsWith("/app/settings")) return page(t("settings"));
  /* 走岔的地址只报当前位置，不伪造一个不存在的上级。 */
  return page(t("nf_h"));
}
