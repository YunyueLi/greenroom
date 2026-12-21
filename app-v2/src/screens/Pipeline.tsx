import { DialogContent } from "../components/ui/Dialog";
import { Field, Input, Textarea } from "../components/ui/Field";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { SCREEN, openWithTransition, warmRoute } from "../lib/route-load";
import * as Dialog from "@radix-ui/react-dialog";
import {
  Plus,
  Table2,
  Columns3,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  ArrowRight,
  Sparkles,
  ChevronRight,
  ChevronDown,
  Check,
  Minus,
  CircleAlert,
  X,
  Mail,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { useWorkspace } from "../data/demo-i18n";
import { opportunityCurrentFit, removeOpportunity, updateOpportunity } from "../data/store";
import { MailUpdateDialog } from "../components/MailUpdate";
import { AddOpportunityDialog } from "../components/AddOpportunityDialog";
import { StageMenu } from "../components/StageMenu";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { getSession } from "../lib/auth";
import { startParse } from "../lib/parse-run";
import { runInChat } from "../lib/run-in-chat";
import { readJobPostingUrl, jobReadErrorMessage } from "../lib/job-import";
import { useLang, splitDot } from "../i18n";
import type { Opportunity, RequirementMatch, Stage, Risk } from "../data/types";
import { FitScore, StageBadge, RiskTag, Segmented, Select, SourceChip, ScoreRow, GenStatus, stageTone } from "../components/primitives";
import { Button } from "../components/ui/Button";
import { EmptyState } from "../components/ui/feedback";
import { PipelineTable } from "../components/PipelineTable";
import { OpportunityIdentity } from "../components/OpportunityIdentity";
import { useApp } from "../components/shell/app-context";
import { useExt, extHello, extPopQueue } from "../lib/ext";
import { jdSpec } from "../lib/assistant";
import { errText } from "../lib/err-text";
import { COMPANY_MARK_SIZE } from "../lib/tiers";

type Filter = "active" | "all" | "interviewing" | "offer" | "closed";
/* 「已定制」原来不在看板上，而改阶段的菜单里有它（StageMenu 列的是全部八个阶段）：
   在看板上把一条机会改成「已定制」，卡片当场消失，不给任何提示，跟被删掉没有区别，
   要切回表格才确认得了它还在。补上这一列。
   「已关闭」仍然不摆——那是归档，摆在流程带上会把看板越堆越长；改成已关闭时由
   BoardCard 给一句提示说明它去哪儿了。 */
const BOARD_STAGES: Stage[] = ["sourced", "matched", "tailored", "applied", "screening", "interviewing", "offer"];
/* 「已关闭」这个页签下看板要有一列收得下它，否则筛完是一张空看板——那排页签在
   看板下本来就一张卡也筛不动（传的是全量），补上筛选之后这一列也得跟着补。 */
const CLOSED_STAGES: Stage[] = ["closed"];

/* ---- column sorting (Company / Fit / Stage / Risk; `updated` is a relative
   string with no timestamp, so it stays unsortable) ---- */
type SortKey = "company" | "fit" | "stage" | "risk";
type SortState = { key: SortKey; dir: "asc" | "desc" } | null;
// Stage ranked by funnel progress toward the offer; closed is terminal → lowest.
const STAGE_RANK: Record<Stage, number> = {
  offer: 6, interviewing: 5, screening: 4, applied: 3, tailored: 2, matched: 1, sourced: 0, closed: -1,
};
const RISK_RANK: Record<Risk, number> = { low: 0, medium: 1, high: 2 };
// First click on a column sorts by its most-useful direction (best fit first,
// A→Z companies, furthest-along stage first, riskiest first); re-click flips it.
const SORT_DEFAULT_DIR: Record<SortKey, "asc" | "desc"> = { company: "asc", fit: "desc", stage: "desc", risk: "desc" };
/* 点进作战室：先把作战室那一包确认在内存里，再发起视图过渡，让两屏上同名的公司标记
   接着移过去。顺序反了就是对着一块还没渲染出来的空白做过渡。 */
function useOpenRoom() {
  const nav = useNavigate();
  return (id: string) =>
    openWithTransition(SCREEN.opportunity, () => nav(`/app/opportunity/${id}`));
}

function sortCmp(a: Opportunity, b: Opportunity, key: SortKey): number {
  switch (key) {
    case "company":
      return a.company.localeCompare(b.company, "zh-Hans-CN");
    case "fit":
      return (opportunityCurrentFit(a) ?? -1) - (opportunityCurrentFit(b) ?? -1);
    case "stage":
      return STAGE_RANK[a.stage] - STAGE_RANK[b.stage];
    case "risk":
      return RISK_RANK[a.risk.level] - RISK_RANK[b.risk.level];
  }
}

export function Pipeline() {
  const { t } = useLang();
  const { toast } = useApp();
  const { opportunities } = useWorkspace();
  const [filter, setFilter] = useState<Filter>("active");
  /* 漏斗带上的细粒度阶段筛选：点一段只看那一段。换页签自动清掉。 */
  const [stageFilter, setStageFilter] = useState<Stage | null>(null);
  /* 视图与「更新进度」都能从地址进来（?view=board / ?update=mail）：
     待跟进角标、⌘K、旧收件箱地址的重定向都指到这里 */
  const [params, setParams] = useSearchParams();
  const [view, setViewState] = useState<"table" | "board">(() => (params.get("view") === "board" ? "board" : "table"));
  const setView = (v: "table" | "board") => {
    setViewState(v);
    const next = new URLSearchParams(params);
    if (v === "board") next.set("view", "board");
    else next.delete("view");
    setParams(next, { replace: true });
  };
  /* 新表格（components/PipelineTable.tsx）是这一屏的默认画法。旧的那套「按阶段
     堆成几段的列表」暂时留在代码里，只为在效果稿签认之前还能两边对照，入口是地址
     上加 ?table=legacy——**不给它加界面入口**：用户不该看见一个「换一种表格」的开关，
     那是我们内部的过渡状态。签认之后连同 FunnelStrip / PipeTable 一起删掉。 */
  const legacyTable = params.get("table") === "legacy";
  const [mailOpen, setMailOpenState] = useState(() => params.get("update") === "mail");
  const setMailOpen = (b: boolean) => {
    setMailOpenState(b);
    if (!b && params.get("update")) {
      const next = new URLSearchParams(params);
      next.delete("update");
      setParams(next, { replace: true });
    }
  };
  /* 同一会话内再点一次「待跟进」（已在本页，只换查询串）也要能拉开对话框 */
  useEffect(() => {
    if (params.get("update") === "mail") setMailOpenState(true);
  }, [params]);
  // ⌘K 里的「贴一段招聘信息」会带着这个状态跳过来，落地直接开对话框
  const loc = useLocation();
  const [addOpen, setAddOpen] = useState(
    () => !!(loc.state as { addOpen?: boolean } | null)?.addOpen || params.get("add") === "1",
  );
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const addReturnFocusRef = useRef<HTMLElement | null>(null);
  const openAddDialog: React.MouseEventHandler<HTMLButtonElement> = (event) => {
    addReturnFocusRef.current = event.currentTarget;
    setAddOpen(true);
  };
  const editId = params.get("edit");
  const editing = editId ? opportunities.find((opportunity) => opportunity.id === editId) ?? null : null;
  useEffect(() => {
    if (params.get("add") === "1") setAddOpen(true);
  }, [params]);
  const setOpportunityDialogOpen = (open: boolean) => {
    setAddOpen(open);
    if (!open && (params.has("edit") || params.has("add"))) {
      const next = new URLSearchParams(params);
      next.delete("edit");
      next.delete("add");
      setParams(next, { replace: true });
    }
  };
  const [openId, setOpenId] = useState<string | null>(null);
  /* 删除要过一道确认：没有回收站，删了就没了 */
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const deleting = deleteId ? opportunities.find((o) => o.id === deleteId) ?? null : null;
  /* 默认按契合度从高到低。原来不排序时是数据数组的原始顺序（92、88、87、84、83、
     79、81……），既不是分数也不是阶段，读表的人没法预测下一行是什么。 */
  const [sort, setSort] = useState<SortState>({ key: "fit", dir: "desc" });

  /* 计数长在「在投」页签里，不再另挂一枚长得像按钮的胶囊。 */
  const activeN = opportunities.filter((o) => o.stage !== "closed").length;
  const FILTERS = [
    { value: "active" as const, label: `${t("f_active")} ${activeN}` },
    { value: "interviewing" as const, label: t("f_interviewing") },
    { value: "offer" as const, label: t("f_offers") },
    { value: "all" as const, label: t("f_all") },
    { value: "closed" as const, label: t("f_closed") },
  ];
  /* 原来的意思是：全是示例时在工具条打一枚总标记，不在每一行重复十枚。
     但那枚总标记从没实现，`allSample` 只被拿去**关掉**行级标记——于是越是
     全假的时候越没有任何标记，等你自己建了第一条真的，行级「示例」才出现，
     完全反了。新用户第一眼看到一条自己从没投过的 Offer，之后每个数字都会打折。
     现在补上那枚总标记，行级标记也照旧留着。 */
  const allSample = opportunities.length > 0 && opportunities.every((o) => o.sample);

  /* 页签先筛一遍（漏斗带按这个集合计数），阶段筛选再收一遍，最后排序 */
  const tabRows = useMemo(() => {
    let r = opportunities;
    if (filter === "active") r = r.filter((o) => o.stage !== "closed");
    else if (filter === "interviewing") r = r.filter((o) => o.stage === "interviewing" || o.stage === "screening");
    else if (filter === "offer") r = r.filter((o) => o.stage === "offer");
    else if (filter === "closed") r = r.filter((o) => o.stage === "closed");
    return r;
  }, [filter, opportunities]);
  const rows = useMemo(() => {
    let r = stageFilter ? tabRows.filter((o) => o.stage === stageFilter) : tabRows;
    if (sort) {
      const dir = sort.dir === "asc" ? 1 : -1;
      r = [...r].sort((a, b) => dir * sortCmp(a, b, sort.key));
    }
    return r;
  }, [tabRows, stageFilter, sort]);

  const toggle = (id: string) => setOpenId((cur) => (cur === id ? null : id));

  return (
    <div className="page pipe">
      {/* 页名由顶栏面包屑承担；这一屏第一行就是工具条，动作靠右。 */}
      <div className="page-head pipe-head">
        <div className="page-head-l">
          <Segmented ariaLabel={t("ui_opportunity_filter")}
            options={FILTERS}
            value={filter}
            onChange={(v) => {
              setFilter(v);
              setStageFilter(null);
            }}
            size="sm"
          />
          {/* 全是示例时明说一句。他第一眼看到的十条岗位一条都不是自己的，
              不说清楚，后面每个数字他都会打折。 */}
          {allSample && <span className="pipe-allsample">{t("pipe_all_sample")}</span>}
        </div>
        <div className="page-head-r pipe-head-actions">
          {/* 新表格的排序在列头和它自己那条工具条上，页头不再重复摆一个。
              这里只剩旧表格用（?table=legacy），控件换成自家的 Select——
              原来是浏览器原生 select，展开的是系统菜单，和旁边的段控不是一套。 */}
          {view === "table" && legacyTable && (
            <Select
              size="sm"
              ariaLabel={t("pipe_sort")}
              value={sort ? `${sort.key}:${sort.dir}` : "fit:desc"}
              onChange={(v) => {
                const [key, dir] = v.split(":") as [SortKey, "asc" | "desc"];
                setSort({ key, dir });
              }}
              options={[
                { value: "fit:desc", label: t("pipe_sort_fit") },
                { value: "stage:desc", label: t("pipe_sort_stage") },
                { value: "risk:desc", label: t("pipe_sort_risk") },
                { value: "company:asc", label: t("pipe_sort_company") },
              ]}
            />
          )}
          <div className="pipe-view-switch">
            <Segmented ariaLabel={t("ui_display_mode")}
              size="sm"
              options={[
                { value: "table", label: t("view_table"), icon: <Table2 size={14} /> },
                { value: "board", label: t("view_board"), icon: <Columns3 size={14} /> },
              ]}
              value={view}
              onChange={setView}
            />
          </div>
          <Button className="pipe-mail-action" variant="secondary" size="md" icon={<Mail size={15} />} onClick={() => setMailOpen(true)}>
            {t("update_from_mail")}
          </Button>
          <Button className="pipe-add-action" ref={addButtonRef} variant="primary" size="md" icon={<Plus size={15} />} onClick={openAddDialog}>
            {t("add_role")}
          </Button>
        </div>
      </div>

      {view === "board" ? (
        /* 喂筛过的那一份，不是全量。原来这里传的是 opportunities：页头那排「在投 /
           面试中 / Offer / 全部 / 已关闭」在看板下照常渲染、照常高亮，却一张卡都不动。 */
        <PipeBoard opportunities={tabRows} stages={filter === "closed" ? CLOSED_STAGES : BOARD_STAGES} rowTags />
      ) : legacyTable ? (
        <>
          {/* 漏斗带独立一行贴在表格上方：塞进工具条会把那一行挤爆 */}
          <FunnelStrip rows={tabRows} active={stageFilter} onPick={setStageFilter} solo />
          {/* Table when the CONTENT box is wide enough; below that a fixed-layout
              table crushes the role column to a single glyph while the expanded
              detail keeps its full width (the misalignment). Swap to the card list
              via a container query on the page's OWN width — a dragged-wide AI
              panel narrows the workspace far below the viewport. */}
          <div className="pipe-view pipe-view-wide">
            <PipeTable rows={rows} openId={openId} toggle={toggle} sort={sort} onSort={setSort} rowTags onDelete={setDeleteId} onAdd={openAddDialog} />
          </div>
          <div className="pipe-view pipe-view-narrow">
            <PipeCards rows={rows} openId={openId} toggle={toggle} rowTags onDelete={setDeleteId} onAdd={openAddDialog} />
          </div>
        </>
      ) : (
        /* 真表格。阶段漏斗带在这一档不再出现——阶段现在是一列，能排能筛能分组，
           顶上再摆一条只筛阶段的带子就是同一件事说两遍。窄屏排不下表时改画卡片，
           卡片由这一屏提供（它带着展开的匹配速览和删除入口），表格那边只管把筛好
           排好的行交过来。 */
        <PipelineTable
          rows={tabRows}
          onAdd={openAddDialog}
          renderNarrow={(shown) => (
            <PipeCards rows={shown} openId={openId} toggle={toggle} rowTags onDelete={setDeleteId} onAdd={openAddDialog} />
          )}
        />
      )}

      <AddOpportunityDialog open={addOpen && !editing} onOpenChange={setOpportunityDialogOpen} returnFocusRef={!addReturnFocusRef.current ? addButtonRef : addReturnFocusRef} queuedImport={<ExtQueueStrip onDone={() => setOpportunityDialogOpen(false)} />} />
      <EditOppDialog open={!!editing} edit={editing} onOpenChange={setOpportunityDialogOpen} returnFocusRef={addButtonRef} />
      <MailUpdateDialog open={mailOpen} onOpenChange={setMailOpen} />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(b) => !b && setDeleteId(null)}
        title={t("opp_delete_title")}
        body={deleting ? t("opp_delete_body", { co: deleting.company, role: deleting.role }) : ""}
        confirmLabel={t("opp_delete")}
        onConfirm={() => {
          if (!deleting) return;
          removeOpportunity(deleting.id);
          setDeleteId(null);
          toast(t("opp_deleted", { co: deleting.company }), { tone: "success" });
        }}
      />
    </div>
  );
}

/* ---- 阶段漏斗带：文字化的漏斗（点 › 点 › 点），不糊色块 -----------------------
   每一段 = 阶段点 + 名称 + 计数，按推进方向从左到右。点一段只看那一段，再点还原。
   只有一段时不显示——一段的「分布」没有信息量。 */
const FUNNEL_ORDER: Stage[] = ["sourced", "matched", "tailored", "applied", "screening", "interviewing", "offer", "closed"];
function FunnelStrip({
  rows,
  active,
  onPick,
  solo,
}: {
  rows: Opportunity[];
  active: Stage | null;
  onPick: (s: Stage | null) => void;
  /** 独立成行（表格上方）时带自己的下边距 */
  solo?: boolean;
}) {
  const { t } = useLang();
  const counts = FUNNEL_ORDER.map((s) => [s, rows.filter((o) => o.stage === s).length] as const).filter(
    ([, n]) => n > 0
  );
  if (counts.length < 2) return null;
  return (
    <div className={`pfunnel ${solo ? "pfunnel-solo" : ""}`} role="group" aria-label={t("pf_label")}>
      {counts.map(([s, n], i) => (
        <Fragment key={s}>
          {i > 0 && <ChevronRight size={13} className="pfunnel-sep" aria-hidden />}
          <button
            type="button"
            className={`pfunnel-item ${active === s ? "is-on" : ""}`}
            aria-pressed={active === s}
            onClick={() => onPick(active === s ? null : s)}
          >
            <i className={`pfunnel-dot stage-${stageTone(s)}`} aria-hidden />
            {t("stage_" + s)}
            <span className="pfunnel-n num tnum">{n}</span>
          </button>
        </Fragment>
      ))}
    </div>
  );
}

/* ---- table view (≥861): rows expand in place to a Fit peek ---- */
function PipeEmpty({ onAdd }: { onAdd?: React.MouseEventHandler<HTMLButtonElement> }) {
  const { t } = useLang();
  return (
    <EmptyState
      art="/art/empty-pipeline.png"
      artWebp="/art/empty-pipeline.webp"
      title={t("pipe_empty_h")}
      sub={t("pipe_empty_sub")}
      action={
        onAdd && (
          <Button size="md" variant="secondary" onClick={onAdd}>
            {t("add_role")}
          </Button>
        )
      }
    />
  );
}

function PipeTable({
  rows,
  openId,
  toggle,
  sort,
  onSort,
  rowTags,
  onDelete,
  onAdd,
}: {
  rows: Opportunity[];
  openId: string | null;
  toggle: (id: string) => void;
  sort: SortState;
  onSort: (s: SortState) => void;
  rowTags: boolean;
  onDelete: (id: string) => void;
  onAdd?: React.MouseEventHandler<HTMLButtonElement>;
}) {
  const { t, lang } = useLang();
  const { setAiOpen } = useApp();
  if (rows.length === 0) return <PipeEmpty onAdd={onAdd} />;
  return (
    <div className="plist">
      {(() => {
        /* 按阶段分组（Linear 分组列表那套）。按公司名这类排序时分组没有意义，
           退回平铺；只有一个阶段时也不分组——一组的「分组」是噪音。 */
        const grouped = !sort || sort.key === "fit" || sort.key === "stage";
        const stages = [...new Set(rows.map((o) => o.stage))];
        if (!grouped || stages.length < 2) return rows.map((o) => renderRow(o));
        /* 热的在上（Offer → 面试中 → …），和 Linear 的「活跃组在顶」同一取向；
           显式按阶段升序排时才把方向倒过来 */
        const dir = sort?.key === "stage" && sort.dir === "asc" ? -1 : 1;
        stages.sort((a, b) => dir * (STAGE_RANK[b] - STAGE_RANK[a]));
        return stages.map((st) => (
          <section key={st} className="pgroup">
            <h3 className="pgroup-h">
              <i className={`pfunnel-dot stage-${stageTone(st)}`} aria-hidden />
              {t("stage_" + st)}
              <span className="pgroup-n num tnum">{rows.filter((o) => o.stage === st).length}</span>
            </h3>
            {rows.filter((o) => o.stage === st).map((o) => renderRow(o))}
          </section>
        ));
      })()}
    </div>
  );

  function renderRow(o: Opportunity) {
    const isOpen = openId === o.id;
    const [city, mode] = splitDot(o.location);
    return (
      <article key={o.id} className={`prow ${isOpen ? "is-open" : ""}`}>
        <div className="prow-head">
          <button
            type="button"
            className="prow-open"
            onClick={() => toggle(o.id)}
            /* 展开后面板里就有「打开作战室」，鼠标一搭上这行就去下那一包 */
            onPointerEnter={() => warmRoute("/app/opportunity")}
            aria-expanded={isOpen}
            aria-label={`${o.company} ${o.role}`}
          >
          {/* 一、这是谁。公司和岗位是一件事，堆成一摞；地点和薪资退到第三行的弱色 */}
          <div className="prow-id">
            {/* 跳作战室时这块标记与页头那块配对，做元素接续（视图过渡）。
                名字按机会 id 唯一，两屏同名才配得上。 */}
            <OpportunityIdentity
              company={o.company}
              role={o.role}
              companyShort={o.companyShort}
              markHue={o.markHue}
              url={o.url}
              sample={rowTags && o.sample}
              markSize={COMPANY_MARK_SIZE.row}
              transitionName={`opp-${o.id}`}
              titleMeta={<GenStatus o={o} />}
              secondary={<span className="prow-sub">
                {city && <span className="truncate">{city}</span>}
                {mode && <span className="prow-mode">{mode}</span>}
                {o.comp && <span className="prow-comp truncate">{o.comp}</span>}
              </span>}
            />
          </div>

          {/* 二、现在该干什么。这一屏的存在理由，所以给它最大的一块 */}
          <div className="prow-next">
            <span className="prow-next-t">{o.nextAction.label}</span>
            {/* 风险原来是一列里一个光秃秃的彩点，非悬停不知道它在说什么。
                挪到这里写成一句话——它本来就是「做这件事之前要知道的」。 */}
            {o.risk.label && (
              <span className={`prow-risk is-${o.risk.level}`} title={o.risk.label}>
                <TriangleAlert size={12} />
                <span className="truncate">{o.risk.label}</span>
              </span>
            )}
          </div>

          {/* 三、值不值、多久没动。数字不再配一条几十像素的进度条——
              那条子既读不出刻度，也和右边的时间抢注意力。 */}
          <div className="prow-meta">
            <FitScore value={opportunityCurrentFit(o) ?? 0} bar={false} unknown={opportunityCurrentFit(o) === null} />
            <span className="prow-upd">{o.updated}</span>
          </div>
          </button>

          {/* 能交给 Greenroom 干的那一步，做成真按钮摆在行尾；纯人肉动作
              （决策、排期、查看）不摆——写出来只是把上一句换个说法再念一遍 */}
          <div className="prow-act">
            {o.nextAction.agentic && o.nextAction.verb ? (
              <Button
                size="sm"
                variant="secondary"
                icon={<Sparkles size={13} />}
                /* 交给对话去做，不是把这一行展开。展开是行本身的事（点行就行），
                   这颗按钮上写着一个动词，点了只把行撑开等于什么都没做。 */
                onClick={() =>
                  runInChat(t("opp_next_ask", { co: o.company, role: o.role, what: o.nextAction.label }), {
                    t,
                    lang,
                    openPanel: setAiOpen,
                  })
                }
              >
                {o.nextAction.verb}
              </Button>
            ) : null}
            {/* 阶段在它长的地方直接改，不必去别的屏贴邮件。收在行尾，
                因为分组标题已经说了这一组是什么阶段。 */}
            <StageMenu o={o} />
            <ChevronRight className="prow-go" size={15} />
          </div>
        </div>

        {isOpen && <FitPanel o={o} onDelete={onDelete} />}
      </article>
    );
  }
}

/* ---- mobile card list (≤860): replaces the horizontal-scroll table ---- */
function PipeCards({ rows, openId, toggle, rowTags, onDelete, onAdd }: { rows: Opportunity[]; openId: string | null; toggle: (id: string) => void; rowTags: boolean; onDelete: (id: string) => void; onAdd?: React.MouseEventHandler<HTMLButtonElement> }) {
  if (rows.length === 0) return <PipeEmpty onAdd={onAdd} />;
  return (
    <div className="pcards">
      {rows.map((o) => (
        <PipeCard key={o.id} o={o} isOpen={openId === o.id} toggle={toggle} rowTags={rowTags} onDelete={onDelete} />
      ))}
    </div>
  );
}

function PipeCard({ o, isOpen, toggle, rowTags, onDelete }: { o: Opportunity; isOpen: boolean; toggle: (id: string) => void; rowTags: boolean; onDelete: (id: string) => void }) {
  // The detail stays mounted for the grid-rows collapse animation, so mark it
  // `inert` when closed — otherwise the FitPanel's buttons stay keyboard-tabbable
  // and screen-reader-visible behind a visually-collapsed card.
  const detailRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (detailRef.current) detailRef.current.inert = !isOpen;
  }, [isOpen]);
  return (
    <div className={`pcard-wrap ${isOpen ? "is-open" : ""}`}>
      <button type="button" className="pcard" onClick={() => toggle(o.id)} aria-expanded={isOpen} aria-controls={`pcard-${o.id}`} aria-label={`${o.company} ${o.role}`}>
        <div className="pcard-head">
          <OpportunityIdentity
            company={o.company}
            role={o.role}
            companyShort={o.companyShort}
            markHue={o.markHue}
            url={o.url}
            sample={rowTags && o.sample}
            markSize={COMPANY_MARK_SIZE.card}
            titleMeta={<GenStatus o={o} />}
            trailing={<FitScore value={opportunityCurrentFit(o) ?? 0} bar={false} unknown={opportunityCurrentFit(o) === null} />}
          />
          <ChevronDown size={16} className="pcard-chev" />
        </div>
        <div className="pcard-meta">
          <StageBadge stage={o.stage} />
          <RiskTag level={o.risk.level} label={o.risk.label} />
        </div>
        {/* 下一步 is the product's soul field — the card fallback must never
            silently drop what the table's 下一步 column carries. */}
        <div className={`pcard-next${o.nextAction.verb ? "" : " no-verb"}`}>
          {o.nextAction.verb && <span className={`td-next-verb ${o.nextAction.agentic ? "is-agentic" : ""}`}>
            {o.nextAction.agentic && <Sparkles size={11} />}
            {o.nextAction.verb}
          </span>}
          <span className="pcard-next-t">{o.nextAction.label}</span>
        </div>
      </button>
      <div className="pcard-detail-wrap" id={`pcard-${o.id}`} ref={detailRef} aria-hidden={!isOpen}>
        <div className="pcard-detail">
          <FitPanel o={o} onDelete={onDelete} />
        </div>
      </div>
    </div>
  );
}

/* ---- board (lane) view — unchanged, kanban scrolls horizontally on phones ---- */
function PipeBoard({
  opportunities,
  stages = BOARD_STAGES,
  rowTags,
}: {
  opportunities: Opportunity[];
  stages?: Stage[];
  rowTags: boolean;
}) {
  const openRoom = useOpenRoom();
  return (
    <div className="board rise-list">
      {stages.map((st) => {
        const items = opportunities.filter((o) => o.stage === st);
        return (
          <div key={st} className="board-col">
            <div className="board-col-h">
              <StageBadge stage={st} />
              <span className="board-col-n num">{items.length}</span>
            </div>
            <div className="board-col-body">
              {items.map((o) => (
                <BoardCard key={o.id} o={o} rowTags={rowTags} onClick={() => openRoom(o.id)} />
              ))}
              {items.length === 0 && <div className="board-empty">—</div>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ---- shared Fit peek: factor bars + JD×evidence + hand-to-AI / open room ---- */
function FitPanel({ o, onDelete }: { o: Opportunity; onDelete?: (id: string) => void }) {
  const { t, lang } = useLang();
  const openRoom = useOpenRoom();
  const { setAiOpen } = useApp();
  const counts = {
    strong: o.requirements.filter((r) => r.status === "strong").length,
    partial: o.requirements.filter((r) => r.status === "partial").length,
    gap: o.requirements.filter((r) => r.status === "gap").length,
  };
  /* 速览只给最要紧的三条：缺口在前、部分匹配次之、强项殿后——展开是为了决定
     下一步干什么，不是为了把作战室匹配页整个搬过来。原来六条全铺，展开比一屏
     还高，其余行全被推出视野，「速览」名不副实。 */
  const RANK = { gap: 0, partial: 1, strong: 2 } as const;
  const peek = [...o.requirements].sort((a, b) => RANK[a.status] - RANK[b.status]).slice(0, 3);
  const reviewedChoices = Object.keys(o.jobReview?.fieldChoices ?? {}).length
    + Object.keys(o.jobReview?.duplicateChoices ?? {}).length;
  const sourceRefs = [...new Map((o.jobSourceRefs ?? []).map((source) => [`${source.id}|${source.url}`, source])).values()];
  const sourceLabels = [...new Set(sourceRefs.map((source) => source.sourceLabel).filter(Boolean))];
  const deadline = o.jobDeadlineAt ? new Date(o.jobDeadlineAt) : null;
  /* 走对话：模型自己决定读哪些材料、调哪几件工具，逐步留痕、写回工作台、可撤销。
     原来这里起一张侧线任务卡，只出一段文字，对话里什么都没有。 */
  const handToAi = () =>
    runInChat(t("opp_next_ask", { co: o.company, role: o.role, what: o.nextAction.label }), {
      t,
      lang,
      openPanel: setAiOpen,
    });
  return (
    <div className="pfit">
      {/* summary strip: the four fit factors + tally, read straight across the
          top. Replaces the old short left column that stranded a tall void
          beside the (much longer) evidence list. */}
      {/* 还没判过就整块不画。手建的和生成失败的机会 fitFactors 恒为空，而这一条带着
          下边框和内边距，空数组照样撑出一条可见的空横条，看着像加载失败。 */}
      {opportunityCurrentFit(o) !== null && (
        <div className="pfit-top">
          <div className="pfit-factors">
            {o.fitFactors.slice(0, 4).map((f) => (
              <ScoreRow key={f.label} label={f.label} value={f.score} />
            ))}
          </div>
        </div>
      )}

      {(o.jobDeadlineAt || o.jobEmploymentType || sourceLabels.length || o.jobReview) && (
        <dl className="pfit-job-facts">
          {deadline && Number.isFinite(deadline.getTime()) && <div><dt>{t("pipe_job_deadline")}</dt><dd>{deadline.toLocaleDateString(lang === "zh" ? "zh-CN" : "en-US")}</dd></div>}
          {o.jobEmploymentType && <div><dt>{t("pipe_job_employment")}</dt><dd>{o.jobEmploymentType}</dd></div>}
          {!!sourceRefs.length && (
            <div>
              <dt>{t("pipe_job_sources")}</dt>
              <dd className="pfit-job-sources">
                <span>{t("pipe_job_source_count", { n: sourceRefs.length })}</span>
                {sourceRefs.map((source) => (
                  <a key={`${source.id}|${source.url}`} href={source.url} target="_blank" rel="noreferrer">
                    {source.sourceLabel}
                  </a>
                ))}
              </dd>
            </div>
          )}
          {o.jobReview && <div><dt>{t("pipe_job_review")}</dt><dd>{t("pipe_job_review_count", { n: reviewedChoices })}</dd></div>}
        </dl>
      )}

      <section className="pfit-reqs">
        <div className="pfit-reqs-h">
          <span className="pfit-h eyebrow">{t("pipe_jd_match")}</span>
          <div className="fit-legend">
            <span className="fit-leg">
              <i className="fit-leg-dot is-strong" />
              {counts.strong} {t("n_strong")}
            </span>
            <span className="fit-leg">
              <i className="fit-leg-dot is-partial" />
              {counts.partial} {t("n_partial")}
            </span>
            <span className="fit-leg">
              <i className="fit-leg-dot is-gap" />
              {counts.gap} {t("n_gap")}
            </span>
          </div>
        </div>
        <div className="pfit-reqlist">
          {peek.map((r, i) => (
            <ReqRow key={i} r={r} />
          ))}
        </div>
        {o.requirements.length > peek.length && (
          <button className="pfit-more" onClick={() => openRoom(o.id)}>
            {t("pipe_see_all_reqs", { n: o.requirements.length })} <ArrowRight size={12} />
          </button>
        )}
      </section>

      <div className="pfit-foot">
        <div className="pfit-next">
          <span className="pfit-next-l faint">{t("next_step")}</span>
          <span className="pfit-next-t">{o.nextAction.label}</span>
        </div>
        <div className="pfit-actions">
          {/* 删除全站原来没有任何入口。放在展开面板里而不是每行常驻：低频且不可逆 */}
          {onDelete && (
            <Button size="sm" variant="ghost" icon={<Trash2 size={13} />} onClick={() => onDelete(o.id)}>
              {t("opp_delete")}
            </Button>
          )}
          {o.nextAction.agentic && (
            <Button size="sm" variant="secondary" icon={<Sparkles size={13} />} onClick={handToAi}>
              {t("pipe_hand_ai")}
            </Button>
          )}
          <Button size="sm" variant="primary" onClick={() => openRoom(o.id)}>
            {t("pipe_open_room")} <ArrowRight size={13} />
          </Button>
        </div>
      </div>
    </div>
  );
}

function ReqRow({ r }: { r: RequirementMatch }) {
  const { t } = useLang();
  const { stories } = useWorkspace();
  const icon = r.status === "strong" ? <Check size={14} /> : r.status === "partial" ? <Minus size={14} /> : <CircleAlert size={14} />;
  /* 经历 chip 显示经历的名字，不显示内部代号——「agent-harness」是给代码看的 */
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

/* 贴一段招聘信息，跑生成，落成一条铺满的机会。
   没填模型 key 时不把入口藏起来——照常能建，只是这条机会的要求、契合度、预测问题
   先空着，界面如实说明为什么。假装算过比空着糟得多。 */
/* 浏览器助手在岗位页上点过「先收下这一页」的，收在扩展自己的队列里。
   这条能力一直有，但入口只在「更新进度」那个对话框里——那是查投递进展的地方，
   想加岗位的人不会去点它。所以这里再放一个：他打开「新建机会」时就看得到，
   而这正是他手上正拿着一个岗位的时刻。 */
function ExtQueueStrip({ onDone }: { onDone: () => void }) {
  const { t } = useLang();
  const { toast, startJob } = useApp();
  const ext = useExt();
  const [n, setN] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!ext) return;
    let live = true;
    void extHello()
      .then((r) => live && setN(r.queued || 0))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [ext]);

  if (!ext || n === 0) return null;

  const take = () => {
    setBusy(true);
    void (async () => {
      try {
        const items = await extPopQueue();
        setN(0);
        /* 只收招聘站那一类，而且要有正文。收下的邮箱页归「更新进度」处理，
           不在这儿建成机会——那会凭空冒出一堆莫名其妙的岗位。 */
        const jobs = items.filter((x) => x.kind === "ats" && x.text.trim().length > 120);
        for (const p of jobs) startJob(jdSpec(p.text, t).spec);
        toast(jobs.length ? t("ext_queue_started", { n: jobs.length }) : t("ext_queue_none"), {
          tone: jobs.length ? "success" : "default",
        });
        if (jobs.length) onDone();
      } catch (e) {
        toast(errText(e, t), { tone: "error" });
      } finally {
        setBusy(false);
      }
    })();
  };

  return (
    <div className="gen-extq">
      <span className="grow">{t("ext_queue_n", { n })}</span>
      <Button size="sm" variant="secondary" onClick={take} disabled={busy}>
        {busy ? t("ext_queue_doing") : t("ext_queue_do")}
      </Button>
    </div>
  );
}

function EditOppDialog({
  open,
  edit,
  onOpenChange,
  returnFocusRef,
}: {
  open: boolean;
  edit?: Opportunity | null;
  onOpenChange: (b: boolean) => void;
  returnFocusRef: React.RefObject<HTMLElement>;
}) {
  const { t } = useLang();
  const { toast } = useApp();
  const [mode, setMode] = useState<"paste" | "link">("paste");
  const jdInputRef = useRef<HTMLTextAreaElement>(null);
  const urlInputRef = useRef<HTMLInputElement>(null);
  const [company, setCompany] = useState("");
  const [role, setRole] = useState("");
  const [jd, setJd] = useState("");
  const [url, setUrl] = useState("");
  const [notes, setNotes] = useState("");
  const [hint, setHint] = useState("");
  const [pulling, setPulling] = useState(false);
  const readRequest = useRef<AbortController | null>(null);
  useEffect(() => () => readRequest.current?.abort(), []);
  const [err, setErr] = useState("");
  const hasSession = !!getSession();

  useEffect(() => {
    if (!open || !edit) return;
    setMode("paste");
    setCompany(edit.company);
    setRole(edit.role);
    setJd(edit.jd);
    setUrl(edit.url ?? "");
    setNotes(edit.note ?? "");
    setHint("");
    setErr("");
  }, [open, edit?.id]);

  const reset = () => {
    setCompany(""); setRole(""); setJd(""); setUrl(""); setNotes("");
    setHint(""); setErr("");
  };
  const close = () => {
    readRequest.current?.abort();
    readRequest.current = null;
    setPulling(false);
    reset();
    onOpenChange(false);
  };

  /* 与聊天共用岗位读取管线，再交给既有岗位解析。 */
  const pullLink = async () => {
    if (readRequest.current) return;
    const controller = new AbortController();
    readRequest.current = controller;
    setPulling(true);
    setErr("");
    setHint("");
    try {
      const got = await readJobPostingUrl(url.trim(), controller.signal);
      if (controller.signal.aborted) return;
      if (!got) {
        setErr(t("gen_link_unknown"));
        return;
      }
      setCompany(got.company);
      setRole(got.role);
      setJd(got.jd);
      setHint(t("gen_link_ok", { n: got.jd.length }));
      setMode("paste");
    } catch (error) {
      if (!controller.signal.aborted) setErr(jobReadErrorMessage(error, t) || t("gen_link_failed"));
    } finally {
      if (readRequest.current === controller) { readRequest.current = null; setPulling(false); }
    }
  };

  const saveExisting = (analyze: boolean) => {
    if (!edit || !company.trim() || !role.trim()) {
      setErr(t("gen_identity_required"));
      return;
    }
    const patch: Partial<Opportunity> = {
      company: company.trim(),
      role: role.trim(),
      jd: jd.trim(),
      url: url.trim() || undefined,
      note: notes.trim() || undefined,
    };
    updateOpportunity(edit.id, patch);
    if (analyze) startParse({ ...edit, ...patch } as Opportunity, t);
    toast(t(analyze ? "material_saved_analyzing" : "material_saved"), { tone: "success" });
    close();
  };

  const enoughJd = jd.trim().length >= 40;
  const identityReady = company.trim().length > 0 && role.trim().length > 0;

  return (
    <Dialog.Root open={open} onOpenChange={(b) => (b ? onOpenChange(true) : close())}>
      <DialogContent className="dlg-gen" title={t("material_edit_title")} closeLabel={t("cancel")} initialFocusRef={mode === "link" ? urlInputRef : jdInputRef} returnFocusRef={returnFocusRef} footer={<>

            <Button variant="ghost" size="md" onClick={close}>
              {t("cancel")}
            </Button>
            <Button variant="secondary" size="md" onClick={() => saveExisting(false)} disabled={!identityReady}>
              {t("save")}
            </Button>
            <Button variant="primary" size="md" icon={<Sparkles size={15} />} onClick={() => saveExisting(true)} disabled={!hasSession || !enoughJd || !identityReady}>
              {t("material_save_analyze")}
            </Button>
      </>}>

            <Segmented ariaLabel={t("ui_material_source")}
              value={mode}
              onChange={setMode}
              size="sm"
              options={[
                { value: "paste" as const, label: t("gen_tab_paste") },
                { value: "link" as const, label: t("gen_tab_link") },
              ]}
            />

            {mode === "link" ? (
              <div className="gen-linkrow">
                <input
                  className="dlg-input"
                  value={url}
                  aria-label={t("gen_tab_link")}
                  placeholder={t("gen_link_ph")}
                  onChange={(e) => {
                    readRequest.current?.abort();
                    readRequest.current = null;
                    setPulling(false);
                    setUrl(e.target.value);
                  }}
                  ref={urlInputRef}
                />
                <Button size="md" variant="secondary" onClick={() => void pullLink()} disabled={pulling || !url.trim()}>
                  {t(pulling ? "loading" : "gen_link_fetch")}
                </Button>
              </div>
            ) : (
              <Field label={t("add_role_jd")}>
<Textarea

                  rows={7}
                  value={jd}
                  placeholder={t("gen_jd_ph")}
                  onChange={(e) => setJd(e.target.value)}
                  ref={jdInputRef}
                />
</Field>
            )}

            <div className="gen-two">
              <Field label={t("add_role_company")}>
<Input  value={company} onChange={(e) => setCompany(e.target.value)} />
</Field>
              <Field label={t("add_role_role")}>
<Input  value={role} onChange={(e) => setRole(e.target.value)} />
</Field>
            </div>

            <Field label={t("gen_notes")}>
<Input  value={notes} placeholder={t("gen_notes_ph")} onChange={(e) => setNotes(e.target.value)} />
</Field>

            {hint && <p className="gen-hint">{hint}</p>}
            {enoughJd && !identityReady && <p className="gen-hint">{t("gen_identity_required")}</p>}
            {err && <p className="gen-err">{err}</p>}
            {!hasSession && (
              <p className="gen-hint">{t("gen_no_key")}</p>
            )}
      </DialogContent>
    </Dialog.Root>
  );
}

function BoardCard({ o, rowTags, onClick }: { o: Opportunity; rowTags: boolean; onClick: () => void }) {
  const { t } = useLang();
  const { toast } = useApp();
  /* 主内容使用真实按钮，阶段菜单留在按钮外；不再让带嵌套控件的 div 冒充按钮。 */
  return (
    <article
      className="bcard"
      /* 作战室那一包连着整份岗位目录，不在开机预热之列——鼠标搭上卡片就开始下，
         等真的点下去时通常已经到了 */
      onPointerEnter={() => warmRoute("/app/opportunity")}
    >
      <button type="button" className="bcard-main" onClick={onClick} onFocus={() => warmRoute("/app/opportunity")} aria-label={`${o.company} ${o.role}`}>
        <OpportunityIdentity
          company={o.company}
          role={o.role}
          companyShort={o.companyShort}
          markHue={o.markHue}
          url={o.url}
          sample={rowTags && o.sample}
          markSize={COMPANY_MARK_SIZE.compact}
          titleMeta={<GenStatus o={o} />}
          trailing={<FitScore value={opportunityCurrentFit(o) ?? 0} bar={false} unknown={opportunityCurrentFit(o) === null} />}
          secondary={<span className="bcard-next truncate">{o.nextAction.label}</span>}
        />
      </button>
      <div className="bcard-foot">
        <RiskTag level={o.risk.level} />
        <span className="grow" />
        {/* 看板不支持拖拽（诚实起见也不假装支持），换列走这个菜单。
            改成「已关闭」时这张卡会从看板上消失——那一列是有意不摆的（归档不该
            占着流程带）。消失得说一声，否则跟被删掉没有区别。 */}
        <span className="bcard-move" title={t("stage_edit")}>
          <StageMenu o={o} onChange={(to) => to === "closed" && toast(t("board_moved_closed"), { tone: "success" })} />
        </span>
      </div>
    </article>
  );
}

/* 右栏整列已收归作战室一处：这里原有的阶段分布（看板视图本身就是分布）、
   找岗位推广卡（入口全站收敛到侧栏一处）随之撤掉。 */
