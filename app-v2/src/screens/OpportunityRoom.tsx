import "../styles/interview-setup.css";
import "../styles/opportunity-room.css";
import { useState, useEffect, useRef } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  Drama,
  MoreHorizontal,
  Check,
  CircleAlert,
  Minus,
  RotateCcw,
  FileText,
  Sparkles,
  Circle,
  CircleDot,
  ArrowRight,
  Archive,
  Link2,
  Trash2,
  MapPin,
  UserRound,
  Clock,
  PanelRightClose,
  PanelRightOpen,
  FilePenLine,
  ExternalLink,
  Copy,
  Save,
} from "lucide-react";
import { useWorkspace } from "../data/demo-i18n";
import { opportunityCurrentFit, updateOpportunity, removeOpportunity, useTailored, getWorkspace } from "../data/store";
import { linkForRoleId, guessRoles, hasIntel, atlasHref, atlasSearchHref } from "../lib/atlas-link";
import { startParse, parseKey, isParsing } from "../lib/parse-run";
import { startPrep, prepKey } from "../lib/prep-run";
import { useRun } from "../lib/runs";
import { runInChat } from "../lib/run-in-chat";
import { useLang, splitDot } from "../i18n";
import type { Opportunity, RequirementMatch, RoundEntry } from "../data/types";
import { Mark, FitRing, RiskTag, Button, IconButton, Pill, SourceChip, ScoreRow, SampleTag, GenStatus, Hint, EmptyState } from "../components/primitives";
import { Markdown, inline } from "../components/Markdown";
import { formatJobPosting } from "../lib/job-posting";
import { StageMenu } from "../components/StageMenu";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { useRightRail, useApp, useMediaMinWidth } from "../components/shell/app-context";
import { ROOM_TABS, roomTabFrom, roomTabParam, type RoomTab } from "../lib/room-nav";
import { RR_WIDE } from "../components/shell/AppShell";
import { canHydrateOpportunityJd, hydrateOpportunityJd } from "../lib/jd-page";
import { jobReadErrorMessage } from "../lib/job-import";
import { useExt } from "../lib/ext";
import { COMPANY_MARK_SIZE } from "../lib/tiers";

/* 分区清单挪进 lib/room-nav.ts：左栏进作战室后要换成这条机会自己的分区，两处共用一份。
   页签不再存本地状态，改由地址唯一决定——否则左栏改了地址，这一屏不跟着动。 */
type Tab = RoomTab;

type T = (key: string, vars?: Record<string, string | number>) => string;

/* 材料的单一事实源。示例机会的材料就是它带的演示清单；真机会不再依赖那份
   写死的清单，四类标准材料按工作区里的真实状态现算——改写过简历就是就绪，
   没改过就是缺，两套数据打架的问题（卡片说就绪、工作室说没有）从根上消掉。 */
function materialsFor(o: Opportunity, hasTailored: boolean, t: T): Opportunity["artifacts"] {
  if (o.sample) return o.artifacts;
  return [
    { label: t("mat_resume"), kind: "resume", status: hasTailored ? "ready" : "missing" },
    { label: t("mat_report"), kind: "report", status: o.requirements.length ? "ready" : "missing" },
    { label: t("mat_research"), kind: "research", status: o.research.length ? "ready" : "missing" },
    { label: t("mat_script"), kind: "script", status: o.rounds.some((r) => r.kind === "prep") ? "ready" : "missing" },
  ];
}

/* 还没解析：招聘信息在手上，但要求、调研、预测题都还没跑出来。
   自己贴进来的、从找岗位收进来的、从邮件建出来的，一开始全在这个状态。
   这个状态原来没人管：主按钮的动词是空串（画出来是个空白方块，点了跑一段
   通用差事），五个页签各摆一张「还没有」的空图，右栏的计划看着像清单却点不动。
   人建完一条机会进来，看到的就是一屋子死东西。 */
function isUnparsed(o: Opportunity): boolean {
  /* 只看要求这一项。预测题从 2026-08-21 起不在解析里一起出（点开「面试」那一栏
     时才跑），所以「没有预测题」不再说明这条机会没解析过——照旧算进来的话，
     解析完的机会会被判成还没解析，整屋子按钮又变回请他点一遍。 */
  return !o.sample && o.requirements.length === 0;
}

/* 正在解析。判据有两个，因为发起处有两种：活动层里那一次（界面按钮、对话工具都
   登记在这里），和机会自己带的记号（贴一段招聘信息建机会那条路是后台跑的，跑的时候
   页面可能根本没打开，回来只看得到这个记号）。
   这个状态必须排在「还没解析」前面：跑着的时候界面要说在跑，而不是再请他点一遍。 */
function isParsingNow(o: Opportunity): boolean {
  return isParsing(o.id) || !!o.generating;
}

/**
 * 解析这条招聘信息：抽要求、逐条比简历、出调研和预测题，全部落回这条机会。
 * 和「重新评估」是同一件事、同一段代码——区别只是一个是第一次跑，一个是再跑一次。
 *
 * 进行中的状态不再是这里的一个 useState。
 * ----------------------------------------------------------------------------
 * 原来是：`const [busy, setBusy] = useState(false)`，而这个 Hook 挂在 OverviewTab 上，
 * 页签一切（room-body 上挂着 `key={tab}`，整块重挂）组件就没了，busy 归零，按钮变回
 * 可点，而那个请求还在后台跑着——实测切到「匹配」再点一次，两个 jd.extract 同时在飞，
 * 各扣一次额度，最后谁后回来谁覆盖。刷新页面则连痕迹都不剩。
 * 现在状态活在 lib/runs.ts 里，键是这条机会，全站共用：哪一屏、哪个页签、对话里
 * 发起的那一次，看到的都是同一个。
 */
function useAnalyze(o: Opportunity) {
  const { t } = useLang();
  const { toast, setAiOpen } = useApp();
  const run = useRun(parseKey(o.id));
  /* 两个来源都要算：活动层里这一次，以及机会自己带的记号——「贴一段招聘信息建机会」
     那条路在后台跑，跑的时候页面可能还没打开，回来只看得到那个记号。 */
  const busy = run?.phase === "running" || !!o.generating;
  const start = () => {
    if (busy) return;
    if (!o.jd.trim()) {
      toast(t("fit_no_jd"), { tone: "error" });
      return;
    }
    startParse(o, t, setAiOpen);
  };
  return { run: start, busy };
}

/**
 * 出预测题和调研。
 *
 * 这两块从 2026-08-21 起不在解析里一起出：它们占掉判断那一步一半的输出量，而多数人
 * 建完机会先看的是匹配情况——等于人人都在为可能不看的两块多等二十秒。改成点开那一栏
 * 时才跑，一次出齐两块。
 *
 * 进行中的状态和解析一样活在 lib/runs.ts 里，键是这条机会，两个页签看到的是同一个。
 */
function usePrep(o: Opportunity) {
  const { t } = useLang();
  const { toast, setAiOpen } = useApp();
  const run = useRun(prepKey(o.id));
  const busy = run?.phase === "running";
  const start = () => {
    if (busy) return;
    if (!o.jd.trim()) {
      toast(t("fit_no_jd"), { tone: "error" });
      return;
    }
    startPrep(o, t, setAiOpen);
  };
  return { run: start, busy };
}

/** 解析过了，但预测题和调研还没出。和「还没解析」是两回事，说的话也不一样：
    那边缺的是招聘信息读没读过，这边只是这两块还没跑，一颗按钮就地跑掉。 */
function NeedPrep({ o, title, sub }: { o: Opportunity; title: string; sub: string }) {
  const { t } = useLang();
  const { run, busy } = usePrep(o);
  return (
    <EmptyState
      art="/art/empty-research.png"
      artWebp="/art/empty-research.webp"
      title={busy ? t("room_prep_h") : title}
      sub={busy ? t("room_prep_sub") : sub}
      action={
        <Button variant="primary" size="md" icon={<Sparkles size={15} />} onClick={() => run()} disabled={busy}>
          {busy ? t("room_prepping") : t("room_prep_now")}
        </Button>
      }
    />
  );
}

/** 还没解析时各页签共用的空态：一句话说清现在缺什么，一颗按钮就地把它做掉。
    几个页签用同一张画：它们缺的是同一件事，画不同的反而像是四件不同的事。

    正在跑的时候这一屏要说「正在跑」，不能再摆一颗可点的按钮。原来它摆的是——
    因为进行中的状态存在别的组件里，这一屏根本不知道。 */
function NeedParse({ o, title, readingJd = false }: { o: Opportunity; title: string; readingJd?: boolean }) {
  const { t } = useLang();
  const { run, busy } = useAnalyze(o);
  const hasJd = !!o.jd.trim();
  return (
    <EmptyState
      art="/art/empty-research.png"
      artWebp="/art/empty-research.webp"
      title={busy ? t("room_parsing_h") : readingJd ? t("room_jd_reading_h") : title}
      sub={busy ? t("room_parsing_sub") : readingJd ? t("room_jd_reading_sub") : hasJd ? t("room_unparsed_sub") : t("room_no_jd_sub")}
      action={
        hasJd && !readingJd ? (
          <Button variant="primary" size="md" icon={<Sparkles size={15} />} onClick={() => run()} disabled={busy}>
            {busy ? t("room_parsing") : t("room_parse_now")}
          </Button>
        ) : undefined
      }
    />
  );
}

/* 地址里那个机会 id 认不出来时，说不认得。
   ----------------------------------------------------------------------------
   原来这里写的是 `opportunities.find(...) ?? heroOpp`：随便敲一个
   /app/opportunity/xxxx，整间作战室会照常渲染出示例里的头一条——岗位要求、
   契合度、面试轮次全是别人的，而地址栏还挂着那个错 id。人没法看出自己看的不是
   自己那条机会，这比一句「没有这条机会」危险得多。
   分成两层是为了守住 Hook 规则：外层只做查找，查不到就出空态；查到了才挂载
   Room，里面那十几个 Hook 顺序永远一致。 */
export function OpportunityRoom() {
  const { id } = useParams();
  const nav = useNavigate();
  const { t } = useLang();
  const { opportunities } = useWorkspace();
  const o = opportunities.find((x) => x.id === id);
  if (!o) {
    return (
      <div className="page">
        <EmptyState
          art="/art/empty-steps.png"
          artWebp="/art/empty-steps.webp"
          title={t("room_gone_h")}
          sub={t("room_gone_sub")}
          action={
            <Button variant="secondary" size="md" onClick={() => nav("/app/pipeline")}>
              {t("room_gone_go")}
            </Button>
          }
        />
      </div>
    );
  }
  return <Room o={o} />;
}

function Room({ o }: { o: Opportunity }) {
  const nav = useNavigate();
  const { t } = useLang();
  const { setAiOpen, openApply, toast } = useApp();
  const extVersion = useExt();
  const [readingJd, setReadingJd] = useState(false);
  useEffect(() => {
    if (!canHydrateOpportunityJd(o)) {
      if (o.jd.trim()) setReadingJd(false);
      return;
    }
    let alive = true;
    setReadingJd(true);
    void hydrateOpportunityJd(o).catch((error) => {
      if (alive) toast(jobReadErrorMessage(error, t) || t("gen_link_failed"));
    }).finally(() => {
      if (alive) setReadingJd(false);
    });
    return () => {
      alive = false;
    };
  }, [o.id, o.url, o.jd, extVersion]);
  const unparsedHead = isUnparsed(o);
  const currentFit = opportunityCurrentFit(o);
  const tailoredAll = useTailored();
  const mats = materialsFor(o, !!tailoredAll[o.id], t);
  const matsReady = mats.filter((a) => a.status !== "missing").length;
  /* 页签可以从地址进来（?tab=materials）：材料卡、⌘K、外部链接都能直落对应页签 */
  const [params, setParams] = useSearchParams();
  const tab = roomTabFrom(params.get("tab"));
  const activeTabRef = useRef<HTMLButtonElement | null>(null);
  const setTab = (tb: Tab) => {
    const next = new URLSearchParams(params);
    const v = roomTabParam(tb);
    if (v) next.set("tab", v);
    else next.delete("tab");
    setParams(next, { replace: true });
  };
  /* 七个页签在手机上需要横滑。深链或左栏切到靠后的分区时，把当前项带进可视区，
     不让地址已经是「复盘」、页签轨道却还停在「总览」。 */
  useEffect(() => {
    activeTabRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [tab]);


  /* 指挥台「下一步」的动词按钮跳过来时带 ?nudge=1：落地后让下一步卡呼吸两下，
     告诉人「你要按的就是这一颗」。用完即从地址里擦掉，刷新不再闪。 */
  const [nudged, setNudged] = useState(false);
  useEffect(() => {
    if (params.get("nudge") !== "1") return;
    setNudged(true);
    const next = new URLSearchParams(params);
    next.delete("nudge");
    setParams(next, { replace: true });
    // 定时摘除放在下一个 effect：擦参数会立刻重跑本 effect，放这里定时器会被清理函数提前掐掉
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);
  useEffect(() => {
    if (!nudged) return;
    const tm = window.setTimeout(() => setNudged(false), 2000);
    return () => window.clearTimeout(tm);
  }, [nudged]);

  /* 依赖只写 o.id 的话，机会内容改了但 id 没变，右栏就不重渲染——点了岗位候选会
     像没反应。把右栏真正读到的那几样都列进来。 */
  useRightRail(<RoomRail o={o} />, [
    o.id,
    o.jd,
    o.jdUpdatedAt,
    o.atlasRoleId,
    o.requirements.length,
    currentFit,
    o.research.length,
    o.questions.length,
    o.rounds.length,
    readingJd,
  ]);

  return (
    <div className="page room">
      <div className="room-head">
        <div className="room-head-top">
          {/* 与管线行里那块同名：从列表点进来时两块标记接续，不是各自淡入 */}
          <span className="vt" style={{ ["--vt" as string]: `opp-${o.id}` }}>
            <Mark short={o.companyShort} hue={o.markHue} company={o.company} url={o.url} size={COMPANY_MARK_SIZE.header} />
          </span>
          <div className="room-head-id">
            <div className="room-head-role">
              <h1>{o.role}</h1>
              {o.sample && <SampleTag />}
              {/* 生成中/失败要在这条机会自己的页面上说清楚，并且失败能就地重试——
                  不然用户面对的就是一整页空结构，不知道是没生成还是生成砸了 */}
              {/* 重试走和「解析」同一个入口。原来这里另调 generateInto——那条路不进
                  活动层，于是同一条机会上「按钮点的那次」和「重试的那次」可以同时在跑。 */}
              <GenStatus o={o} onRetry={o.genError && o.jd ? () => startParse(o, t, setAiOpen) : undefined} />
            </div>
            <div className="room-head-meta">
              <span className="room-co" title={o.companySourceName ? `${o.company} (${o.companySourceName})` : o.company}>
                {o.company}
              </span>
              <StageMenu o={o} />
              {(() => {
                const [city, mode] = splitDot(o.location);
                const [srcKind, srcName] = splitDot(o.source);
                return (
                  <>
                    <span className="rhm-item">
                      <MapPin size={13} />
                      {city}
                      {mode && <span className="rhm-tag">{mode}</span>}
                    </span>
                    <span className="rhm-item">
                      <UserRound size={13} />
                      {srcName ? (
                        <>
                          <span className="rhm-kind">{srcKind}</span>
                          {srcName}
                        </>
                      ) : (
                        srcKind
                      )}
                    </span>
                    <span className="rhm-item">
                      <Clock size={13} />
                      {o.updated}
                    </span>
                    {/* 岗位原帖。这一屏是一条机会的家，而原帖地址此前只用来取公司图标和
                        重新生成，整屏没有一处打得开它——人要回去核对 JD 只能自己翻记录。
                        投完之后的「我的申请」页（portalUrl）同理。 */}
                    {!!o.url && (
                      <a className="rhm-item rhm-link" href={o.url} target="_blank" rel="noreferrer noopener">
                        <ExternalLink size={13} />
                        {t("room_open_post")}
                      </a>
                    )}
                    {!!o.portalUrl && (
                      <a className="rhm-item rhm-link" href={o.portalUrl} target="_blank" rel="noreferrer noopener">
                        <ExternalLink size={13} />
                        {t("room_open_portal")}
                      </a>
                    )}
                  </>
                );
              })()}
            </div>
          </div>
          <div className="room-head-tools">
            {/* 圆环不再裸奔——旁边什么字都没有的 92 谁也猜不出是什么分 */}
            {/* 还没解析时这个数不是契合度。
                ------------------------------------------------------------------
                从「找岗位」收进来的机会带着搜索阶段的粗筛分（Discover.tsx 里
                `fit: Math.max(0, h.score)`，那边的注释也写明「不是完整契合度」），
                而这里照原样按契合度显示，旁边写「匹配」——下面那块真正的「匹配概览」
                还是空的。一个没比过简历的数摆在最显眼处，和空白的概览自相矛盾。
                解析之前如实说它是粗筛；连粗筛都没有（自己贴的、邮件建的）就不摆。 */}
            {currentFit !== null && (
              <div className="room-fit" title={unparsedHead ? t("room_fit_rough_hint") : undefined}>
                <FitRing value={currentFit} size={44} />
                <span className="room-fit-l faint">{unparsedHead ? t("room_fit_rough") : t("col_fit")}</span>
              </div>
            )}
            {/* 页头原来还有一颗「开启实时」，和顶栏那颗一模一样、相距不到三百像素。
                全局动作只留全局那一颗。 */}
            <div className="room-head-actions">
              {/* 申请表填好了、他还没说投没投。这一档是 2026-08-21 补的：原来「打开申请页」
                  就直接记成已投递，现在分成了两件事，所以这里要有地方看得见自己停在哪一步。
                  点它回到代填那一屏，那上面正问着「投了没有」。 */}
              {!!o.handedAt && o.stage !== "applied" && (
                <button className="room-handed" onClick={() => openApply(o.id)}>
                  {t("opp_handed_badge")}
                </button>
              )}
              {/* 代填只在有招聘页地址、而且还没投出去的时候摆出来。已经投过的机会再摆
                  一颗「代我填」，是在请人投第二遍。 */}
              {!!o.url && !o.sample && o.stage !== "applied" && !o.handedAt && <AutoApplyButton o={o} />}
              <RoomRailToggle />
              <RoomMoreMenu o={o} />
            </div>
          </div>
        </div>

        <nav className="room-tabs is-track">
          {ROOM_TABS.map((tb) => (
            <button
              key={tb}
              ref={tb === tab ? activeTabRef : undefined}
              className={`room-tab ${tb === tab ? "is-on" : ""}`}
              onClick={() => setTab(tb)}
            >
              {t("tab_" + tb.toLowerCase())}
              {tb === "Interview" && <span className="room-tab-c">{o.questions.length}</span>}
              {/* 计的是拿得出手的材料数，缺的不算 */}
              {tb === "Materials" && <span className="room-tab-c">{matsReady}</span>}
            </button>
          ))}
        </nav>
      </div>

      {/* key 挂在页签值上：切页签整块重挂，走一次 fade-swap 的淡入上移 */}
      <div className="room-body fade-swap" key={tab}>
        {tab === "Overview" && <OverviewTab nudged={nudged} o={o} mats={mats} onTab={setTab} readingJd={readingJd} />}
        {tab === "Job" && <JobTab o={o} />}
        {tab === "Fit" && <FitTab o={o} readingJd={readingJd} />}
        {tab === "Materials" && <MaterialsTab o={o} mats={mats} onNav={() => nav(`/app/studio?opp=${o.id}`)} onTab={setTab} />}
        {tab === "Research" && <ResearchTab o={o} readingJd={readingJd} />}
        {tab === "Interview" && <InterviewTab o={o} readingJd={readingJd} />}
        {tab === "Debrief" && <DebriefTab o={o} />}
      </div>
    </div>
  );
}

/* 「代我填这一份」。对话框整块是按需加载的：多数人不会点它，那几百行不该躺在
   首屏的包里。 */
function AutoApplyButton({ o }: { o: Opportunity }) {
  const { t } = useLang();
  const { openApply } = useApp();
  /* 那一屏挂在外壳上（AppShell 的 AutoApplyHost），不再由这颗按钮自己持有。
     发起它的不止这一处：活动条上的「查看」、对话里的 apply_to_job 都要能打开同
     一屏，而后两者发生时作战室可能根本没打开。 */
  return (
    <Button size="sm" variant="secondary" icon={<FilePenLine size={14} />} onClick={() => openApply(o.id)}>
      {t("ap_start")}
    </Button>
  );
}

/* 右栏开合钮。原来在顶栏——右栏收归作战室后，它在别的屏只剩一块隐形占位，
   把顶栏整组控件顶得贴不到右缘。挪进作战室页头：控件长在它管的东西旁边，
   顶栏从此全站恒定。宽屏收合常驻列，窄屏开合抽屉，逻辑照旧。 */
function RoomRailToggle() {
  const { rrCollapsed, setRrCollapsed, rrDrawer, setRrDrawer } = useApp();
  const { t } = useLang();
  const wide = useMediaMinWidth(RR_WIDE);
  const shown = wide ? !rrCollapsed : rrDrawer;
  return (
    <Hint label={t(shown ? "rr_hide" : "rr_show")} side="bottom">
      <IconButton
        label={t(shown ? "rr_hide" : "rr_show")}
        onClick={() => (wide ? setRrCollapsed(!rrCollapsed) : setRrDrawer(!rrDrawer))}
      >
        {shown ? <PanelRightClose size={17} /> : <PanelRightOpen size={17} />}
      </IconButton>
    </Hint>
  );
}

/* 全是真动作：复制真写剪贴板，归档真改阶段（能撤销、能取消归档），删除有确认；
   「分享给导师」没有任何分享后端，做不出真的就不摆。 */
function RoomMoreMenu({ o }: { o: Opportunity }) {
  const { t } = useLang();
  const { toast } = useApp();
  const nav = useNavigate();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${location.origin}/app/opportunity/${o.id}`);
      toast(t("copied_link"), { tone: "success" });
    } catch {
      toast(t("copy_failed"), { tone: "error" });
    }
  };
  const archive = () => {
    if (o.stage === "closed") {
      updateOpportunity(o.id, { stage: o.prevStage ?? "sourced", prevStage: undefined });
      return;
    }
    updateOpportunity(o.id, { stage: "closed", prevStage: o.stage });
    toast(t("archived"), {
      action: { label: t("unarchive"), onClick: () => updateOpportunity(o.id, { stage: o.stage, prevStage: undefined }) },
    });
  };
  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <IconButton label={t("more")}>
            <MoreHorizontal size={18} />
          </IconButton>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content className="menu" align="end" sideOffset={8}>
            <DropdownMenu.Item className="menu-item" onSelect={() => void copyLink()}>
              <Link2 size={15} /> <span className="grow">{t("room_copylink")}</span>
            </DropdownMenu.Item>
            <DropdownMenu.Item className="menu-item" onSelect={archive}>
              <Archive size={15} /> <span className="grow">{o.stage === "closed" ? t("unarchive") : t("room_archive")}</span>
            </DropdownMenu.Item>
            <DropdownMenu.Separator className="menu-sep" />
            <DropdownMenu.Item className="menu-item menu-item-danger" onSelect={() => setConfirmOpen(true)}>
              <Trash2 size={15} /> <span className="grow">{t("opp_delete")}</span>
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={t("opp_delete_title")}
        body={t("opp_delete_body", { co: o.company, role: o.role })}
        confirmLabel={t("opp_delete")}
        onConfirm={() => {
          removeOpportunity(o.id);
          toast(t("opp_deleted", { co: o.company }), { tone: "success" });
          nav("/app/pipeline");
        }}
      />
    </>
  );
}

/* 状态点 + 素色文字，跟阶段标记同一套语言——四行材料四个彩色胶囊太吵 */
function ArtStatus({ status }: { status: string }) {
  const { t } = useLang();
  const map: Record<string, string> = { ready: "signal", draft: "amber", stale: "amber", missing: "muted" };
  return <span className={`stage stage-${map[status]}`}>{t("st_" + status)}</span>;
}

function OverviewTab({ o, mats, onTab, nudged, readingJd = false }: { o: Opportunity; mats: Opportunity["artifacts"]; onTab: (t: Tab) => void; nudged?: boolean; readingJd?: boolean }) {
  const { t, lang } = useLang();
  const { toast, startJob, setAiOpen } = useApp();
  const { run: analyze, busy: analyzing } = useAnalyze(o);
  const parsing = isParsingNow(o);
  const unparsed = isUnparsed(o);
  const currentFit = opportunityCurrentFit(o);
  const hasJd = !!o.jd.trim();
  return (
    <div className="room-grid rise-seq">
      <div className={`card room-next ${nudged ? "is-nudge" : ""}`}>
        <div className="room-next-eyebrow eyebrow">{t("next_step")}</div>
        <div className="room-next-row">
          <div className="grow">
            {/* 三种状态，按优先级排：正在解析 > 还没解析 > 已经解析完，下一步是别的。
                「正在解析」必须排最前——跑着的时候这里说「执行下一步」，等于请他再点
                一遍一件已经在跑的事。 */}
            <div className="room-next-t">
              {parsing ? t("room_parsing_h") : readingJd ? t("room_jd_reading_h") : unparsed ? t(hasJd ? "room_unparsed_t" : "room_no_jd_t") : o.nextAction.label}
            </div>
            {parsing ? (
              <div className="room-next-due faint">{t("room_parsing_sub")}</div>
            ) : readingJd ? (
              <div className="room-next-due faint">{t("room_jd_reading_sub")}</div>
            ) : unparsed ? (
              <div className="room-next-due faint">{t(hasJd ? "room_unparsed_sub" : "room_no_jd_sub")}</div>
            ) : (
              (o.dueAt || o.nextAction.due) && (
                <div className="room-next-due faint">
                  {t("due")} {o.dueAt
                    ? new Date(o.dueAt).toLocaleDateString(lang === "zh" ? "zh-CN" : "en-US", { month: "short", day: "numeric" })
                    : o.nextAction.due}
                </div>
              )
            )}
          </div>
          {unparsed && !hasJd && !readingJd && !parsing && (
            <Button variant="primary" size="sm" onClick={() => onTab("Job")}>
              {t("room_jd_add")}
            </Button>
          )}
          {(!unparsed || hasJd) && !readingJd && (
            <Button
              variant="primary"
              size="sm"
              icon={unparsed || o.nextAction.agentic ? <Sparkles size={13} /> : undefined}
              disabled={analyzing || parsing}
              onClick={() => {
                if (unparsed) {
                  analyze();
                  return;
                }
                /* 交给对话去做：读材料、调工具、写回这条机会、每一步可撤销，
                   全在他眼前那条对话里。原来起一张侧线任务卡，只出一段文字。 */
                runInChat(t("opp_next_ask", { co: o.company, role: o.role, what: o.nextAction.label }), {
                  t,
                  lang,
                  openPanel: setAiOpen,
                });
              }}
            >
              {/* 动词兜底：邮件建出来的机会也可能没有动词，那时按钮同样是个空白方块 */}
              {parsing ? t("room_parsing") : unparsed ? t("room_parse_now") : o.nextAction.verb || t("run_action_title")}
            </Button>
          )}
        </div>
      </div>

      {/* 手动建的机会没有时间线。没内容就连标题一起不出——空标题下面留一片白，
          看着像加载失败 */}
      {o.timeline.length > 0 && (
      <section className="room-block">
        <h3 className="room-block-h">{t("stage_timeline")}</h3>
        <div className="timeline">
          {o.timeline.map((tl, i) => (
            <div key={i} className={`tl-node ${i === o.timeline.length - 1 ? "is-cur" : "is-done"}`}>
              <span className="tl-dot" />
              <span className="tl-date num">{tl.date}</span>
              <span className="tl-event">{tl.event}</span>
            </div>
          ))}
        </div>
      </section>
      )}

      {/* 这两块都做了「空了就不出标题」：一个只剩标题和空框的区块，看着像加载失败。
          同一屏的时间线和调研速读本来就是这么做的，这两块原来漏了——新建的机会
          fitFactors 恒为空，所以第一次进来必然看到那条空白横条。 */}
      <div className="room-cols">
        {currentFit !== null && (
        <section className="room-block grow">
          <div className="room-block-hr">
            <h3 className="room-block-h">{t("fit_summary")}</h3>
            <button className="room-block-link" onClick={() => onTab("Fit")}>
              {t("full_breakdown")} <ArrowRight size={12} />
            </button>
          </div>
          <div className="card room-fitcard">
            {o.fitFactors.slice(0, 4).map((f) => (
              <ScoreRow key={f.label} label={f.label} value={f.score} />
            ))}
          </div>
        </section>
        )}

        {mats.length > 0 && (
        <section className="room-block grow">
          <div className="room-block-hr">
            <h3 className="room-block-h">{t("prepared_materials")}</h3>
            <button className="room-block-link" onClick={() => onTab("Materials")}>
              {t("all")} <ArrowRight size={12} />
            </button>
          </div>
          <div className="card artlist">
            {mats.slice(0, 4).map((a) => (
              <div key={a.label} className="art">
                <FileText size={15} className="art-ico" />
                <span className="grow truncate">{a.label}</span>
                <ArtStatus status={a.status} />
              </div>
            ))}
          </div>
        </section>
        )}
      </div>

      {/* 总览下半原来空 30–50%：调研和预测题各露头两条，扫一眼就知道这条机会
          备到什么程度，点进对应页签看全部 */}
      {(o.research.length > 0 || o.questions.length > 0) && (
        <div className="room-cols">
          {o.research.length > 0 && (
            <section className="room-block grow">
              <div className="room-block-hr">
                <h3 className="room-block-h">{t("room_peek_research")}</h3>
                <button className="room-block-link" onClick={() => onTab("Research")}>
                  {t("all")} <ArrowRight size={12} />
                </button>
              </div>
              <div className="card room-peek">
                {o.research.slice(0, 2).map((r, i) => (
                  <div key={i} className="room-peek-row">
                    <span className="room-peek-t">{r.title}</span>
                    <span className="room-peek-m faint">{r.body}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
          {o.questions.length > 0 && (
            <section className="room-block grow">
              <div className="room-block-hr">
                <h3 className="room-block-h">{t("room_peek_questions")}</h3>
                <button className="room-block-link" onClick={() => onTab("Interview")}>
                  {t("all")} <ArrowRight size={12} />
                </button>
              </div>
              <div className="card room-peek">
                {o.questions.slice(0, 2).map((q, i) => (
                  <div key={i} className="room-peek-row">
                    <span className="room-peek-t">{q.q}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}

/** 阅读排版只用于展示；复制、编辑和后续匹配始终使用保存的原文。 */
function JobPosting({ text }: { text: string }) {
  const { blocks } = formatJobPosting(text);
  return <article className="room-job-body">
    {blocks.map((block, index) => {
      if (block.kind === "heading") return <h3 key={index}>{inline(block.text, `jh-${index}`)}</h3>;
      if (block.kind === "paragraph") return <p key={index}>{inline(block.text, `jp-${index}`)}</p>;
      const ordered = block.items.every((item) => /^\d/.test(item.marker));
      const List = ordered ? "ol" : "ul";
      return <List className="room-job-list" role="list" key={index}>
        {block.items.map((item, i) => <li key={i} value={ordered ? parseInt(item.marker, 10) : undefined}>
          <span className="room-job-marker" aria-hidden="true">{item.marker}</span>
          <span>{inline(item.text, `jl-${index}-${i}`)}</span>
        </li>)}
      </List>;
    })}
  </article>;
}

function JobTab({ o }: { o: Opportunity }) {
  const { t } = useLang();
  const { toast, setAiOpen } = useApp();
  const { run: analyze, busy } = useAnalyze(o);
  const hasJd = !!o.jd.trim();
  const [editing, setEditing] = useState(!hasJd);
  const [draft, setDraft] = useState(o.jd);

  useEffect(() => {
    setDraft(o.jd);
    if (!o.jd.trim()) setEditing(true);
  }, [o.id, o.jd]);

  const clean = draft.trim();
  const changed = clean !== o.jd.trim();
  const hasDerived = o.requirements.length > 0 || o.research.length > 0 || o.questions.length > 0 || o.fitFactors.length > 0;
  const jdStale = !!o.jdUpdatedAt && (o.matchedAt ? o.jdUpdatedAt > o.matchedAt : hasDerived);

  const copyJd = async () => {
    try {
      await navigator.clipboard.writeText(o.jd.trim());
      toast(t("copied"), { tone: "success" });
    } catch {
      toast(t("copy_failed"), { tone: "error" });
    }
  };

  const saveJd = () => {
    if (clean.length < 40) {
      toast(t("room_jd_too_short"), { tone: "error" });
      return;
    }
    updateOpportunity(o.id, { jd: clean, jdUpdatedAt: new Date().toISOString() });
    setEditing(false);
    toast(t("room_jd_saved"), { tone: "success" });
  };

  return (
    <div className="room-job room-grid">
      <section className="room-job-doc">
        <header className="room-job-head">
          <div className="room-job-heading">
            <h2>{t("room_jd_title")}</h2>
          </div>
          <div className="room-job-actions">
            {!editing && hasJd && (
              <>
                <Button variant="secondary" size="sm" icon={<Copy size={14} />} onClick={() => void copyJd()}>
                  {t("room_jd_copy")}
                </Button>
                <Button variant="secondary" size="sm" icon={<FilePenLine size={14} />} onClick={() => setEditing(true)}>
                  {t("room_jd_edit")}
                </Button>
              </>
            )}
          </div>
        </header>

        {editing ? (
          <div className="room-job-editor-wrap">
            <textarea
              className="room-job-editor"
              aria-label={t("room_jd_title")}
              value={draft}
              placeholder={t("room_jd_placeholder")}
              onChange={(e) => setDraft(e.target.value)}
              autoFocus={!hasJd}
            />
            <div className="room-job-editor-foot">
              <span className={`room-job-editor-count num ${clean.length > 0 && clean.length < 40 ? "is-bad" : ""}`}>
                {t("room_jd_chars", { n: clean.length })}
              </span>
              {hasJd && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setDraft(o.jd);
                    setEditing(false);
                  }}
                >
                  {t("cancel")}
                </Button>
              )}
              <Button variant="primary" size="sm" icon={<Save size={14} />} onClick={saveJd} disabled={!changed || clean.length < 40}>
                {t("room_jd_save")}
              </Button>
            </div>
          </div>
        ) : (
          <JobPosting text={o.jd} />
        )}
      </section>

      {jdStale && !editing && (
        <div className="room-job-stale" role="status">
          <span>{t("room_jd_changed")}</span>
          <Button
            variant="primary"
            size="sm"
            icon={<Sparkles size={14} />}
            onClick={() => {
              analyze();
              setAiOpen(true);
            }}
            disabled={busy}
          >
            {busy ? t("room_parsing") : t("room_jd_reparse")}
          </Button>
        </div>
      )}
    </div>
  );
}

function FitTab({ o, readingJd = false }: { o: Opportunity; readingJd?: boolean }) {
  const { t } = useLang();
  const { run: rematch, busy } = useAnalyze(o);
  const reqIcon = (s: string) => (s === "strong" ? <Check size={14} /> : s === "partial" ? <Minus size={14} /> : <CircleAlert size={14} />);

  /* 这个分是不是旧的：判过之后简历又换过版本，或者经历库又添过东西。
     产品当着人的面说过「材料进来会重判」，不兑现比一开始就不说更伤。 */
  const w = getWorkspace();
  const currentFit = opportunityCurrentFit(o, w);
  /* 经历没有单独的时间戳，所以只看简历版本——简历是判断的主要依据，够用了。 */
  const newest = (w.resumeVersions ?? []).map((v) => v.at).sort().pop();
  const resumeStale = currentFit === null || (!!o.matchedAt && !!newest && newest > o.matchedAt);
  const jdStale = !!o.jdUpdatedAt && (o.matchedAt ? o.jdUpdatedAt > o.matchedAt : o.requirements.length > 0);
  const stale = resumeStale || jdStale;

  if (isUnparsed(o) || currentFit === null) return <NeedParse o={o} title={t("no_fit")} readingJd={readingJd} />;

  return (
    <div className="room-grid">
      {/* 页头的圆环就在这块上方五十像素处，这里不再画第二个 92——一屏一个头条分。 */}
      <div className="fit-summary card">
        <div className="grow">
          <div className="fit-summary-t">{currentFit >= 85 ? t("fit_strong") : currentFit >= 75 ? t("fit_good") : t("fit_stretch")}</div>
          <div className="fit-legend">
            <span className="fit-leg">
              <i className="fit-leg-dot is-strong" />
              {o.requirements.filter((r) => r.status === "strong").length} {t("n_strong")}
            </span>
            <span className="fit-leg">
              <i className="fit-leg-dot is-partial" />
              {o.requirements.filter((r) => r.status === "partial").length} {t("n_partial")}
            </span>
            <span className="fit-leg">
              <i className="fit-leg-dot is-gap" />
              {o.requirements.filter((r) => r.status === "gap").length} {t("n_gap")}
            </span>
          </div>
          {/* 材料后来变过就明说这个分是旧的。不说的话，人补完简历回来看到同一个
              分数、同样八条「材料里没有」，只会认为这个判断是坏的。 */}
          {stale && <div className="fit-stale">{t(jdStale ? "fit_stale_jd" : "fit_stale")}</div>}
        </div>
        <Button variant={stale ? "primary" : "secondary"} size="sm" icon={<RotateCcw size={14} />} onClick={() => void rematch()} disabled={busy}>
          {busy ? t("fit_rematching") : t("fit_rematch")}
        </Button>
      </div>
      <div className="reqlist">
        {o.requirements.map((r, i) => (
          <ReqRow key={i} r={r} icon={reqIcon(r.status)} />
        ))}
      </div>
    </div>
  );
}
function ReqRow({ r, icon }: { r: RequirementMatch; icon: React.ReactNode }) {
  const { t } = useLang();
  const { stories } = useWorkspace();
  /* chip 上写经历的名字——「agent-harness」这类内部代号不该出现在界面上 */
  const storyTitle = r.storyId ? stories.find((s) => s.id === r.storyId)?.title ?? r.storyId : "";
  return (
    <div className={`req req-${r.status}`}>
      <span className="req-ico">{icon}</span>
      <div className="req-main">
        <div className="req-top">
          <span className="req-t">{r.requirement}</span>
          <span className={`req-weight req-${r.weight}`}>{t("w_" + r.weight)}</span>
        </div>
        {r.evidence && <div className="req-ev">{r.evidence}</div>}
      </div>
      {r.storyId && <SourceChip kind="story" label={storyTitle} confidence="high" />}
    </div>
  );
}

/* 材料这一屏原来那张卡写着「生成求职信」，按下去只是跳到材料工作室，而工作室里没有
   写求职信这件事——一张许诺了不存在功能的卡。这里换成产品真有的那件事：针对这个岗位
   改写简历。跳过去也带着这条机会（?opp=），不是把人丢在工作室里自己再找一遍。 */
/* 落点按材料类型走：简历去工作室，匹配报告就是本页的「匹配」，调研去「调研」，
   逐字稿去「面试」。原来五张卡不分青红皂白全跳工作室——点「公司调研」落进改简历的
   页面，这不是跳转是迷路。没有落点的（offer 信这类文档）就不装成可点的样子。 */
function MaterialsTab({ o, mats, onNav, onTab }: { o: Opportunity; mats: Opportunity["artifacts"]; onNav: () => void; onTab: (t: Tab) => void }) {
  const { t } = useLang();
  const tailored = useTailored();
  const done = !!tailored[o.id];
  const destFor = (kind: string): (() => void) | undefined => {
    if (kind === "resume") return onNav;
    if (kind === "report") return () => onTab("Fit");
    if (kind === "research") return () => onTab("Research");
    if (kind === "script") return () => onTab("Interview");
    return undefined;
  };
  const meta = (a: Opportunity["artifacts"][number]) => a.updated ?? (a.status === "missing" ? t("not_created") : "");
  return (
    <div className="room-grid">
      <div className="matgrid">
        {mats.map((a) => {
          const go = destFor(a.kind);
          return go ? (
            <button key={a.label} className="matcard" onClick={go}>
              <div className="matcard-top">
                <FileText size={16} />
                <ArtStatus status={a.status} />
              </div>
              <div className="matcard-t">{a.label}</div>
              {meta(a) && <div className="matcard-m faint">{meta(a)}</div>}
            </button>
          ) : (
            <div key={a.label} className="matcard matcard-flat">
              <div className="matcard-top">
                <FileText size={16} />
                <ArtStatus status={a.status} />
              </div>
              <div className="matcard-t">{a.label}</div>
              {meta(a) && <div className="matcard-m faint">{meta(a)}</div>}
            </div>
          );
        })}
        <button className="matcard matcard-new" onClick={onNav}>
          <Sparkles size={17} />
          <div className="matcard-t">{t(done ? "mat_tailor_open" : "mat_tailor_do")}</div>
          <div className="matcard-m faint">{t("mat_tailor_sub")}</div>
        </button>
      </div>
    </div>
  );
}

function ResearchTab({ o, readingJd = false }: { o: Opportunity; readingJd?: boolean }) {
  const { t } = useLang();
  if (o.research.length === 0)
    return isUnparsed(o) || isParsingNow(o) ? (
      <NeedParse o={o} title={t("no_research")} readingJd={readingJd} />
    ) : (
      <NeedPrep o={o} title={t("no_research")} sub={t("no_research_sub")} />
    );
  return (
    <div className="room-grid">
      <div className="researchlist">
        {o.research.map((r, i) => (
          <div key={i} className="research card">
            <div className="research-h">
              <h4>{r.title}</h4>
              <SourceChip kind={r.source.kind} label={r.source.label} date={r.source.date} confidence={r.source.confidence} />
            </div>
            <p className="research-b">{r.body}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function InterviewTab({ o, readingJd = false }: { o: Opportunity; readingJd?: boolean }) {
  const { t } = useLang();
  const nav = useNavigate();
  if (o.questions.length === 0)
    return isUnparsed(o) || isParsingNow(o) ? (
      <NeedParse o={o} title={t("no_questions")} readingJd={readingJd} />
    ) : (
      <NeedPrep o={o} title={t("no_questions")} sub={t("no_questions_sub")} />
    );
  return (
    <div className="room-grid">
      <section className="room-block">
        <div className="room-ivh">
          <h3 className="room-block-h">{t("predicted_questions")}</h3>
          <Button
            variant="primary"
            size="sm"
            icon={<Drama size={15} />}
            onClick={() => nav("/app/mock", { state: { oppId: o.id } })}
          >
            {t("mock_start")}
          </Button>
        </div>
        <div className="qlist">
          {o.questions.map((q, i) => (
            <div key={i} className="qrow">
              <span className={`q-depth q-${q.depth}`}>{t("depth_" + q.depth.replace("-", "_"))}</span>
              <div className="grow">
                <div className="q-t">{q.q}</div>
                <div className="q-why">
                  {(() => {
                    const [who, kind] = splitDot(q.why);
                    return (
                      <>
                        <span className="q-who">{who}</span>
                        {kind && <span className="q-kind">{kind}</span>}
                      </>
                    );
                  })()}
                </div>
              </div>
              <span className={`q-ready ${q.ready ? "is-ready" : ""}`}>
                {q.ready ? (
                  <>
                    <Check size={12} /> {t("q_ready")}
                  </>
                ) : (
                  t("q_prep")
                )}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function DebriefTab({ o }: { o: Opportunity }) {
  const { t } = useLang();
  /* 复盘是面完才有的东西，解析跑不出来它——所以这里不劝人去解析，
     只说清它什么时候会有。空态说错下一步比不说更误事。 */
  if (o.rounds.length === 0)
    return (
      <EmptyState
        art="/art/empty-debrief.png"
        artWebp="/art/empty-debrief.webp"
        title={t("no_rounds")}
        sub={t("no_rounds_sub")}
      />
    );
  return (
    <div className="room-grid">
      <div className="roundtl">
        {o.rounds.map((r) => (
          <RoundCard key={r.id} r={r} />
        ))}
      </div>
    </div>
  );
}

function RoundCard({ r }: { r: RoundEntry }) {
  const tone = r.kind === "debrief" ? "signal" : r.kind === "prep" ? "amber" : "neutral";
  /* 从 V1 迁进来的复盘，摘要取的就是正文里的第一句——两处都排出来是同一句念两遍。
     模型写的那种摘要是另写的一句，不在正文里，照常显示。 */
  const lead = r.summary && !(r.body ?? []).includes(r.summary) ? r.summary : "";
  return (
    <div className={`roundc roundc-${tone}`}>
      <div className="roundc-rail">
        <span className="roundc-dot" />
      </div>
      <div className="roundc-body card">
        <div className="roundc-h">
          <Pill tone={tone as any}>{r.round}</Pill>
          <span className="roundc-t grow">{r.title}</span>
          <span className="faint">{r.when}</span>
        </div>
        {lead && <p className="roundc-sum">{inline(lead, r.id)}</p>}
        {/* 正文按 markdown 排：从 V1 迁进来的复盘本来就是一份份 markdown 文档，
            照抄成纯文本的话满屏都是 ## 和 |---|（见 components/Markdown.tsx）。 */}
        {r.body && r.body.length > 0 && <Markdown text={r.body.join("\n")} />}
      </div>
    </div>
  );
}

function Empty({ label }: { label: string }) {
  return <div className="room-empty">{label}</div>;
}

/* 右栏原来整个是写死的：计划五步固定「前两步已完成」、缺失证据固定列两条、
   建议卡固定问「要起草 R2 逐字稿吗」。机会一变成真数据这就露馅了——刚贴进来的
   岗位什么都没生成，界面却说 JD 已经解析完、还列着另一家公司的证据缺口。
   现在每一段都按这条机会自己的状态算，没有的就整段不出。 */
/* 岗位地图那一块内容资产（九十多张运转图、七百多个席位、每个席位写了面试官在筛什么）
   一直和「我在投什么」零连接。这里接上：让用户从候选里点一下认定他投的是目录里哪个
   岗位，之后就能看到这个位置在流程里的上下游，以及这一环面试通常考什么。
   不替他猜——认错岗位会把不相干的面试情报摆在他面前。 */
function AtlasBlock({ o }: { o: Opportunity }) {
  const { t } = useLang();
  const nav = useNavigate();
  const link = o.atlasRoleId ? linkForRoleId(o.atlasRoleId) : null;
  const guesses = link ? [] : guessRoles(o.role, 4);

  if (!link) {
    return (
      <div className="rr-sec">
        <div className="rr-h eyebrow">{t("atlas_link_h")}</div>
        {guesses.length ? (
          <>
            <p className="rr-note">{t("atlas_link_ask")}</p>
            <div className="atlas-guess">
              {guesses.map((g) => (
                <button
                  key={g.role.id}
                  className="atlas-guess-row"
                  onClick={() => updateOpportunity(o.id, { atlasRoleId: g.role.id })}
                >
                  <span className="grow">
                    <span className="atlas-guess-t">{g.role.name.zh}</span>
                    <span className="atlas-guess-m faint">{g.role.industryName.zh}</span>
                  </span>
                  {hasIntel(g.role.id) && <span className="atlas-guess-intel">{t("atlas_has_intel")}</span>}
                </button>
              ))}
            </div>
            {/* 「去岗位地图里找」要带着这条机会的岗位名过去，落在那个名字搜出来的
                几条上。原来是光跳 /app/atlas：他手上有一个标题，目录里九百多个岗位，
                从头翻是把活推回给他。带上名字仍然不是替他认定——那边给的是一列候选。 */}
            <button className="inbox-plain" onClick={() => nav(atlasSearchHref(o.role, o.id))}>
              {t("atlas_link_browse")}
            </button>
          </>
        ) : (
          <>
            <p className="rr-note">{t("atlas_link_none")}</p>
            <button className="inbox-plain" onClick={() => nav(atlasSearchHref(o.role, o.id))}>
              {t("atlas_link_browse")}
            </button>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="rr-sec">
      <div className="rr-h eyebrow rr-h-row">
        <span>{t("atlas_link_h")}</span>
        <button className="rr-h-act" onClick={() => updateOpportunity(o.id, { atlasRoleId: undefined })}>
          {t("atlas_link_change")}
        </button>
      </div>

      <div className="atlas-where">
        <span className="atlas-where-role">{link.role.name.zh}</span>
        <span className="atlas-where-m faint">
          {link.industry.name.zh}
          {link.slot && <span className="atlas-where-slot">{link.slot.label.zh}</span>}
        </span>
        {link.slot?.note && <p className="atlas-where-note">{link.slot.note.zh}</p>}
      </div>

      {/* 上下游：这一环从谁手里接活、交给谁。面试里「你怎么和上下游协作」是常问题 */}
      {(!!link.upstream.length || !!link.downstream.length) && (
        <div className="atlas-flowbox">
          {link.upstream.map((u, i) => (
            <div key={"u" + i} className="atlas-flow">
              <span className="atlas-flow-dir">{t("atlas_from")}</span>
              <span className="atlas-flow-who">{u.from.zh}</span>
              <span className="atlas-flow-what">{u.gives.zh}</span>
            </div>
          ))}
          {link.downstream.map((d, i) => (
            <div key={"d" + i} className="atlas-flow">
              <span className="atlas-flow-dir">{t("atlas_to")}</span>
              <span className="atlas-flow-who">{d.to.zh}</span>
              <span className="atlas-flow-what">{d.gives.zh}</span>
            </div>
          ))}
        </div>
      )}

      {link.interview ? (
        <div className="atlas-intel">
          <div className="atlas-intel-h">{t("atlas_screens")}</div>
          <p className="atlas-intel-p">{link.interview.screens.zh}</p>
          <div className="atlas-intel-h">{t("atlas_asks")}</div>
          <ul className="atlas-intel-asks">
            {link.interview.asks.map((a, i) => (
              <li key={i}>{a.zh}</li>
            ))}
          </ul>
          <div className="atlas-intel-h">{t("atlas_insider")}</div>
          <p className="atlas-intel-p">{link.interview.insider.zh}</p>
        </div>
      ) : (
        <p className="rr-note">{t("atlas_no_intel")}</p>
      )}

      <button className="inbox-plain" onClick={() => nav(atlasHref(link, o.id))}>
        {t("atlas_open_map")}
      </button>
    </div>
  );
}

function RoomRail({ o }: { o: Opportunity }) {
  const { t, lang } = useLang();
  const nav = useNavigate();
  const { toast, startJob, setAiOpen } = useApp();
  const { run: analyze, busy: analyzing } = useAnalyze(o);
  const { run: prep } = usePrep(o);
  /* 按了「稍后」就收起这张确认卡。记的是「哪条机会上按过」而不是一个开关——
     切到另一条机会时这一栏不重挂载，只记开关的话会把别人家的卡也一起藏了。 */
  const [laterFor, setLaterFor] = useState("");

  /* 走到这一步该去哪儿。原来这五行只是画着圈和勾的文字，看着像清单其实点不动——
     人对着「解析职位描述」点了半天没反应。现在没做完的那几步各自带上真动作，
     做完的点过去看结果，做不了的（没有招聘信息原文）就明确不可点。 */
  const goTab = (tb: Tab) => nav(`/app/opportunity/${o.id}?tab=${roomTabParam(tb) ?? ""}`, { replace: true });
  const hasJd = !!o.jd.trim();
  const currentFit = opportunityCurrentFit(o);
  const plan: { label: string; src?: string; done: boolean; go?: () => void }[] = [
    { label: t("plan_parse"), done: o.requirements.length > 0, go: hasJd ? () => analyze() : () => goTab("Job") },
    /* 「对照岗位地图」以是否真的认领了目录岗位为准。原来拿 fitFactors 当依据，
       上面一块刚说「没找到对得上的岗位」，这里就打了勾——同一栏自己打自己。 */
    /* 认过岗位的直接跳到它在图上的位置，没认过的带着岗位名去搜——两条都不落在
       地图首页上。这一步的意思是「对照岗位地图」，落地页面上什么都没选中就等于没跳。 */
    {
      label: t("plan_match"),
      src: t("plan_match_src"),
      done: !!o.atlasRoleId,
      go: () => {
        const lk = o.atlasRoleId ? linkForRoleId(o.atlasRoleId) : null;
        nav(lk ? atlasHref(lk, o.id) : atlasSearchHref(o.role, o.id));
      },
    },
    /* 调研这一行的动作分三档：已经有了 → 过去看；解析过但还没出 → 就地出题；
       连解析都没跑 → 先解析。原来只有「有」和「解析」两档，于是解析完的机会
       点这一行会再解析一遍，而它要的东西压根不在解析里了。 */
    {
      label: t("plan_search"),
      done: o.research.length > 0,
      go: o.research.length
        ? () => goTab("Research")
        : isUnparsed(o)
          ? hasJd
            ? () => analyze()
            : () => goTab("Job")
          : () => prep(),
    },
    { label: t("plan_fit"), done: currentFit !== null, go: currentFit !== null ? () => goTab("Fit") : hasJd ? () => analyze() : () => goTab("Job") },
    {
      label: t("plan_script"),
      done: o.rounds.some((r) => r.kind === "prep"),
      /* 逐字稿要照着预测题写，没有题就先出题。原来这里是 undefined——点不动，
         而人看不出为什么点不动。 */
      go: o.questions.length
        ? () => {
            runInChat(t("opp_script_ask", { co: o.company, role: o.role }), { t, lang, openPanel: setAiOpen });
          }
        : isUnparsed(o)
          ? hasJd
            ? () => analyze()
            : undefined
          : () => prep(),
    },
  ];
  // 第一个没做完的算「正在做」，其后为待做
  const activeIdx = plan.findIndex((p) => !p.done);
  const gaps = o.requirements.filter((r) => r.status === "gap");
  // 逐字稿还没起草、且已经知道要考哪一轮，才有得建议
  const nextRound = o.questions.length > 0 && !o.rounds.some((r) => r.kind === "prep");

  return (
    <div className="rr">
      <AtlasBlock o={o} />
      <div className="rr-sec">
        <div className="rr-h eyebrow">{t("agent_plan")}</div>
        <ol className="plan">
          {plan.map((p, i) => {
            const state = p.done ? "done" : i === activeIdx ? "active" : "todo";
            const mark = state === "done" ? <Check size={13} /> : state === "active" ? <CircleDot size={13} /> : <Circle size={11} />;
            return (
              <li key={p.label} className={`plan-step ${state}${p.go ? " is-go" : ""}`}>
                {p.go ? (
                  <button className="plan-hit" onClick={p.go} disabled={analyzing}>
                    {mark}
                    <span className="grow">{p.label}</span>
                    {p.src && p.done && <span className="plan-src">{p.src}</span>}
                    <ArrowRight className="plan-arrow" size={12} />
                  </button>
                ) : (
                  <>
                    {mark}
                    {p.label}
                    {p.src && p.done && <span className="plan-src">{p.src}</span>}
                  </>
                )}
              </li>
            );
          })}
        </ol>
      </div>

      <div className="rr-sec">
        <div className="rr-h eyebrow">{t("sources")}</div>
        {/* 五条调研都标着「生成 · 基于招聘信息」时，摆五个一模一样的标签没有信息量。
            按「种类 + 名字」去重，重复的合成一个，后面缀上条数。 */}
        <div className="rr-sources">
          {o.jd.trim() && <SourceChip label={t("tab_job")} />}
          {(() => {
            const seen = new Map<string, { r: (typeof o.research)[number]; n: number }>();
            for (const r of o.research) {
              const k = r.source.kind + "｜" + r.source.label;
              const cur = seen.get(k);
              if (cur) cur.n += 1;
              else seen.set(k, { r, n: 1 });
            }
            return [...seen.values()].map(({ r, n }, i) => (
              <SourceChip
                key={i}
                kind={r.source.kind}
                label={n > 1 ? `${r.source.label}（${n}）` : r.source.label}
                date={r.source.date}
                confidence={r.source.confidence}
              />
            ));
          })()}
          {!o.jd.trim() && o.research.length === 0 && <span className="faint">{t("rr_no_sources")}</span>}
        </div>
      </div>

      {gaps.length > 0 && (
        <div className="rr-sec">
          <div className="rr-h eyebrow">{t("missing_evidence")}</div>
          <ul className="rr-missing">
            {gaps.map((g, i) => (
              <li key={i}>
                <CircleAlert size={13} /> {g.requirement}
              </li>
            ))}
          </ul>
        </div>
      )}

      {nextRound && laterFor !== o.id && (
        <div className="rr-sec rr-confirm">
          <div className="rr-confirm-t">
            <Sparkles size={14} /> {t("ready_draft_script")}
          </div>
          <div className="rr-confirm-row">
            {/* 「稍后」原来只弹一句「好的，稍后再说」，卡片纹丝不动——按了没反应，
                比没这个按钮更糟。现在真收起来。 */}
            <Button variant="ghost" size="sm" onClick={() => setLaterFor(o.id)}>
              {t("later")}
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                runInChat(t("opp_script_ask", { co: o.company, role: o.role }), { t, lang, openPanel: setAiOpen });
              }}
            >
              {t("draft_it")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
