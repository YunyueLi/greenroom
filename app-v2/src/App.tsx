import { Routes, Route, Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import { Suspense, lazy, useEffect, useState } from "react";
import {
  captureRedirect,
  getCloud,
  refresh,
  enforceLocalOwner,
  getMfaAssurance,
  getSessionAal,
  useAccount,
  prepareAuthenticatedEntry,
} from "./lib/auth";
import { SCREEN, warmAllRoutes, warmRoute } from "./lib/route-load";
import { NotFound } from "./screens/NotFound";
import { useReferralAttribution } from "./lib/referral-attribution";
import { isTrustedEmbeddedDemo } from "./lib/embed";

const AppShell = lazy(() => import("./components/shell/AppShell").then((m) => ({ default: m.AppShell })));
const SettingsPage = lazy(() => import("./components/shell/Settings").then((m) => ({ default: m.SettingsPage })));
const CommandHome = lazy(() => import("./screens/CommandHome").then((m) => ({ default: m.CommandHome })));

/* Route-level code splitting via lib/route-load.ts; CommandHome and AppShell stay in entry. */
const {
  landing: Landing,
  login: Login,
  pricing: Pricing,
  activate: Activate,
  adminCommercialization: AdminCommercialization,
  pipeline: Pipeline,
  stories: StoryMemory,
  mockSetup: MockSetup,
  liveSetup: LiveSetup,
  opportunity: OpportunityRoom,
  atlas: Atlas,
  mock: MockRoom,
  studio: ResumeStudio,
  discover: Discover,
  secondDevice: SecondDevice,
} = SCREEN;

/* Verify local cache ownership on boot before rendering any workspace view. */
enforceLocalOwner();

/* Redirect legacy /app/interview URLs while preserving query params and navigation state. */
function LegacyInterview({ to, liveTo }: { to: string; liveTo?: string }) {
  const loc = useLocation();
  const q = new URLSearchParams(loc.search);
  /* mode=live 只有那个合并入口认。房间那条地址上出现它没有意义，摘掉就是了，
     不要顺着它把人送去实时助手——他要的是模拟间。 */
  const dest = liveTo && q.get("mode") === "live" ? liveTo : to;
  q.delete("mode");
  const rest = q.toString();
  return <Navigate to={dest + (rest ? `?${rest}` : "")} replace state={loc.state} />;
}

/**
 * 托管产品的硬边界：应用、入职引导和第二屏都属于账号内产品，不存在匿名工作区。
 * `next` 保留整条站内路径，让登录完成后回到用户原本要做的那一步。
 */
function RequireAuth({ pending }: { pending: boolean }) {
  const account = useAccount();
  const loc = useLocation();
  const aal = getSessionAal();
  const [mfaGate, setMfaGate] = useState<"checking" | "clear" | "required">("checking");

  useEffect(() => {
    let active = true;
    if (!account || aal === "aal2") {
      setMfaGate("clear");
      return () => {
        active = false;
      };
    }
    setMfaGate("checking");
    void getMfaAssurance()
      .then((status) => {
        if (!active) return;
        setMfaGate(status.nextLevel === "aal2" && status.currentLevel !== "aal2" ? "required" : "clear");
      })
      /* 认证服务暂时不可达时也不能把工作区先露出来；转入同一挑战页，由那里给出
         可重试的明确状态，而不是把网络故障误判成「此账号没有 MFA」。 */
      .catch(() => {
        if (active) setMfaGate("required");
      });
    return () => {
      active = false;
    };
  }, [aal, account?.userId]);

  /* 官网产品展示台只读随版本发布的示例数据，不是匿名工作区；必须是同源 iframe。 */
  if (isTrustedEmbeddedDemo()) return <Outlet />;
  if (pending) return <div className="route-wait" aria-busy="true" />;
  const next = loc.pathname + loc.search;
  if (account) {
    if (aal === "aal2" || mfaGate === "clear") return <Outlet />;
    if (mfaGate === "checking") return <div className="route-wait" aria-busy="true" />;
    return <Navigate to={`/login?mfa=1&next=${encodeURIComponent(next)}`} replace />;
  }
  return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />;
}

export function App() {
  const nav = useNavigate();
  const locationState = useLocation();
  useReferralAttribution();
  const [authPending, setAuthPending] = useState(true);
  const [authDestination, setAuthDestination] = useState<string | null>(null);
  /* 保留启动时的回跳判定；StrictMode 重放 effect 时，第一次处理可能已清理地址栏。 */
  const [authCallback] = useState(() => new URLSearchParams(location.search).has("gr_auth"));
  /* 登录页按需加载时，旧受保护路由仍可能渲染。到达回跳目标后再放开守卫，避免它
     抢先覆盖错误提示或密码重置地址。 */
  useEffect(() => {
    if (authDestination !== null && locationState.pathname + locationState.search + locationState.hash === authDestination) {
      setAuthPending(false);
      setAuthDestination(null);
    }
  }, [authDestination, locationState.pathname, locationState.search, locationState.hash]);
  /* 回跳必须先与本机发起的 nonce 对上，再由当前认证服务核验；验证完成前不采纳
     会话，也不会触发本地数据认领或同步。 */
  useEffect(() => {
    let active = true;
    void (async () => {
      if (authCallback) {
        const result = await captureRedirect();
        if (!active) return;
        let destination: string;
        if (result.kind === "recovery") {
          const next = result.next ? `&next=${encodeURIComponent(result.next)}` : "";
          destination = `/login?reset=1${next}`;
        } else if (result.kind === "session") {
          destination = prepareAuthenticatedEntry(result.next);
        } else {
          destination = "/login?auth_error=link";
        }
        setAuthDestination(destination);
        nav(destination, { replace: true });
        return;
      } else {
        /* 先尝试续期，再让受保护路由作判断。否则有效的刷新令牌还没来得及换新，
           路由守卫就会把用户误送回登录页。 */
        await refresh();
      }
      if (active) setAuthPending(false);
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* 空闲预热名单与用户意图预热都在 route-load 里。这里用事件代理补上落地页和订阅页
     的普通链接；应用壳自己的导航仍保留就近调用，preload 本身会去重。 */
  useEffect(() => {
    warmAllRoutes();

    const warmLink = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const href = target.closest<HTMLAnchorElement>("a[href]")?.href;
      if (!href) return;
      const url = new URL(href, location.href);
      if (url.origin === location.origin) warmRoute(url.pathname);
    };
    document.addEventListener("pointerover", warmLink, { passive: true });
    document.addEventListener("pointerdown", warmLink, { passive: true });
    document.addEventListener("focusin", warmLink);
    return () => {
      document.removeEventListener("pointerover", warmLink);
      document.removeEventListener("pointerdown", warmLink);
      document.removeEventListener("focusin", warmLink);
    };
  }, []);

  return (
    /* 这层等待占位服务应用壳外的按需页面；壳里各屏的占位在 AppShell 里，只换内容区。 */
    <Suspense fallback={<div className="route-wait" aria-busy="true" />}>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/login" element={<Login />} />
        <Route path="/signup" element={<Login />} />
        <Route element={<RequireAuth pending={authPending} />}>
          {/* 旧书签仍经过账户边界，但登录后不再进入另一套教程。首次任务提示已经
              收在应用首屏，避免用户先填一轮表单、进应用后又重新开始。 */}
          <Route path="/onboarding" element={<Navigate to="/app" replace />} />
          <Route path="/app" element={<AppShell />}>
            <Route index element={<CommandHome />} />
            <Route path="pipeline" element={<Pipeline />} />
            <Route path="discover" element={<Discover />} />
            <Route path="opportunity/:id" element={<OpportunityRoom />} />
            <Route path="studio" element={<ResumeStudio />} />
            <Route path="stories" element={<StoryMemory />} />
            <Route path="atlas" element={<Atlas />} />
            {/* 模拟练习和实时助手是两屏两个入口，不是一屏两档：练习是有空的时候
                安排的，实时助手是真面试开始前几分钟才打开的，后者最经不起多一步。 */}
            <Route path="mock" element={<MockSetup />} />
            <Route path="mock/room" element={<MockRoom />} />
            <Route path="live" element={<LiveSetup />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="settings/:section" element={<SettingsPage />} />
            <Route path="settings/:section/:detail" element={<SettingsPage />} />
            {/* 旧地址的书签与外链：收件箱并进了管线（更新进度），面试间拆回了两屏 */}
            <Route path="inbox" element={<Navigate to="/app/pipeline?update=mail" replace />} />
            <Route path="interview" element={<LegacyInterview to="/app/mock" liveTo="/app/live" />} />
            <Route path="interview/room" element={<LegacyInterview to="/app/mock/room" />} />
            {/* 应用里走岔的地址留在壳里，不要把已经登录的人扔回营销首页 */}
            <Route path="*" element={<NotFound />} />
          </Route>
          <Route path="/second-device" element={<SecondDevice />} />
          {/* 统一运营控制台在独立分包中，但仍属于账号边界。服务端管理员校验是最终授权，
              路由守卫负责避免匿名访问先加载并短暂呈现上一账号留下的页面状态。
              旧商业化后台只保留站内兼容跳转，静态 admin.html 由 Pages 永久重定向。 */}
          <Route path="/admin/commercialization" element={<Navigate to="/admin" replace />} />
          <Route path="/admin" element={<AdminCommercialization />} />
          <Route path="/admin/:section" element={<AdminCommercialization />} />
        </Route>
        <Route path="/pricing" element={<Pricing />} />
        {/* 付款回来的落点，也是「我付过款了」的入口。它必须在应用壳外面：从渠道
            结算页跳回来的那一刻，人可能还没登录。 */}
        <Route path="/activate" element={<Activate />} />
        <Route path="/pay" element={<Navigate to="/pricing" replace />} />
        {/* /legal/terms 和 /legal/privacy 不在这儿：那两页是从 docs/legal/*.md
            渲染出来的静态页（scripts/build-legal.mjs），线上由 Pages 直接返回。
            在这里再定义一遍等于两份内容，而法律文件是最不该有两份的东西。 */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
