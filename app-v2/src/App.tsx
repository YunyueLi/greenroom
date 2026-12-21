import { Routes, Route, Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import { Suspense, useEffect, useState } from "react";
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
import { AppShell } from "./components/shell/AppShell";
import { SettingsPage } from "./components/shell/Settings";
import { CommandHome } from "./screens/CommandHome";
import { useReferralAttribution } from "./lib/referral-attribution";
import { isTrustedEmbeddedDemo } from "./lib/embed";

/* ============================================================================
   按屏切包
   ----------------------------------------------------------------------------
   上线前查出来的第二件事：整个应用打成一个包，压缩后接近一兆，首屏要把它全下完
   才出画面——手机和弱网上这是几秒的白屏。而其中最大的几块，多数人第一屏根本用不到：
   岗位地图带着流程图引擎和九十多张运转图的数据、模拟房带着面试引擎、材料工作室
   带着 PDF 排版、副屏是另一台设备才打开的。

   这些屏改成进到相应路由时再下载。指挥台和应用壳仍在入口包里，打开 /app 不多走
   一次路由请求；其余页面靠导航预热和内容区等待态衔接。

   加载、预热和「已经在内存里就同步渲染」这三件事都在 lib/route-load.ts，那里也写着
   为什么不用 React.lazy。
   ============================================================================ */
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

/* 本机这份数据归谁，开机核一遍。上面那一句和后面每一次登录都会自己认领，核不到的
   只有「会话早就存在存储里」这一种：另一个标签页登录成了别人、或者存储被外部改过，
   这个标签页刷新进来时不经过任何登录代码。判据见 lib/local-owner.ts。 */
enforceLocalOwner();

/* 面试间那个合并入口的旧地址。模拟练习和实时助手曾经并成一屏 /app/interview，
   靠一个 ?mode=live 开关切换；拆回两屏之后这些地址还留在别人的收藏夹、对话记录
   和外链里，不能让它们变成死链。

   为什么不能直接用 <Navigate to="…" />：
   1. 查询串要带过去。助手在对话里配好一场再把人送过来，面哪一家、第几轮全写在
      地址栏上（?opp=…&round=…），静态的 Navigate 会把它们整串丢掉，人落到那一屏
      发现什么都没选上。mode 是这个合并入口自己的开关，它随入口一起作废，要摘掉。
   2. 路由状态也要带过去。作战室和模拟间是用 state 传 oppId 的（不写进地址栏，
      因为它是一次跳转的上下文，不是一个能收藏的地址），静态的 Navigate 同样丢。 */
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
