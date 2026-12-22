import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  ArrowDown,
  ArrowUp,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Columns3,
  Filter as FilterIcon,
  Group,
  Layers,
  Mic,
  MoreHorizontal,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  X,
} from "lucide-react";
import type { Opportunity, Stage, Risk } from "../data/types";
import { ConfirmDialog } from "./ConfirmDialog";
import { StageMenuControl } from "./StageMenuControl";
import { useLang, splitDot, type Lang } from "../i18n";
import { COMPANY_MARK_SIZE } from "../lib/tiers";
import { OpportunityIdentity } from "./OpportunityIdentity";
import {
  Button,
  EmptyState,
  FitScore,
  GenStatus,
  Hint,
  IconButton,
  RiskTag,
  Select,
  StageBadge,
  Tag,
  stageTone,
} from "./primitives";
import "../styles/pipeline.css";

/**
 * Opportunity pipeline ledger table (sortable, filterable, groupable, inline-editable,
 * resizable columns, saved views, bulk actions). Narrow viewports delegate to `renderNarrow`.
 */


import {
  FX_AT, STAGE_RANK, ALL_STAGES, RISK_RANK, ALL_RISKS,
  parseComp, compHint, parseDue, isOverdue, startOfToday, fmtDate, toDateInput, explainFit,
  COLS, COL_BY_ID, DEFAULT_ORDER, DEFAULT_HIDDEN,
  FIELD_KIND, FIELD_KEY, OPS_BY_KIND, OP_KEY, condPass, FIT_BANDS, fitBand,
  DEFAULT_STATE, loadState, saveState, loadViews, saveViews, sameState,
  moveCol, SORT_DEFAULT_DIR, appliedMs,
  type OppX, type CompValue, type DueAt, type FitExplain, type ColId, type ColDef,
  type FieldId, type OpId, type FieldKind, type Cond, type GroupBy, type TableState, type SavedView, type PipelineTableRuntime,
} from "../lib/pipeline-table-model";
export {
  FX_AT, parseComp, parseDue, isOverdue, explainFit,
  type CompValue, type DueAt, type FitExplain, type ColId, type GroupBy, type TableState, type SavedView, type PipelineTableRuntime,
};

const TableRuntime = createContext<PipelineTableRuntime | null>(null);
function useTableRuntime() {
  const runtime = useContext(TableRuntime);
  if (!runtime) throw new Error("PipelineTableView requires a runtime");
  return runtime;
}
export interface PipelineTableProps {
  rows: Opportunity[];
  renderNarrow: (rows: Opportunity[]) => React.ReactNode;
  onAdd?: React.MouseEventHandler<HTMLButtonElement>;
}
export function PipelineTableView({ runtime, ...props }: PipelineTableProps & { runtime: PipelineTableRuntime }) {
  return (
    <TableRuntime.Provider value={runtime}>
      <TableContent {...props} />
    </TableRuntime.Provider>
  );
}

/* ============================================================ 主体 ======= */
function TableContent({
  rows,
  renderNarrow,
  onAdd,
}: {
  /** 工具条上那几个快捷入口筛过之后的集合 */
  rows: Opportunity[];
  /** 窄屏改用的画法（卡片列表在管线屏那边） */
  renderNarrow: (rows: Opportunity[]) => React.ReactNode;
  onAdd?: React.MouseEventHandler<HTMLButtonElement>;
}) {
  const { t, lang } = useLang();
  const runtime = useTableRuntime();
  const { toast, currentFit: resolveFit, preferences } = runtime;
  const [st, setStRaw] = useState<TableState>(() => loadState(preferences));
  const [views, setViews] = useState<SavedView[]>(() => loadViews(preferences));
  const [curView, setCurView] = useState<string>("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  /* 待确认删除的那几条。单行菜单删一条，批量条删一批，共用同一个确认框。 */
  const [confirmDel, setConfirmDel] = useState<string[] | null>(null);
  /* 拖列宽的过程中不落盘：一次拖动会派上百次事件，每次都写等于按住鼠标磨磁盘。
     松手时那一次 setSt 会把最终宽度存下来。 */
  const [dragW, setDragW] = useState<{ id: ColId; w: number } | null>(null);
  const now = Date.now();

  const setSt = (patch: Partial<TableState> | ((s: TableState) => Partial<TableState>)) => {
    setStRaw((cur) => {
      const next = {
        ...cur,
        ...(typeof patch === "function" ? patch(cur) : patch),
      };
      saveState(next, preferences);
      return next;
    });
  };

  const visible = useMemo(
    () => st.order.filter((id) => !st.hidden.includes(id)).map((id) => COL_BY_ID.get(id)!),
    [st.order, st.hidden],
  );
  const widthOf = (id: ColId) => (dragW?.id === id ? dragW.w : st.widths[id]) ?? COL_BY_ID.get(id)?.w ?? 120;
  /* 有富余宽度时交给某一列去撑，不留一条空带。挑第一个在场的「能撑」的列。 */
  const flexId = ["next", "role", "note", "company"].find((c) => visible.some((v) => v.id === c)) as ColId | undefined;

  /* ---- 筛 → 排 → 分组 ---- */
  const filtered = useMemo(() => {
    if (!st.conds.length) return rows;
    return rows.filter((o) => st.conds.every((c) => condPass(o as OppX, c, now, resolveFit)));
    // now 每次渲染都会变，故意不进依赖：它只影响「今天」这一档的边界，秒级精度没有意义
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, st.conds, resolveFit]);

  const cmp = useMemo(() => {
    const key = st.sort?.key;
    if (!key) return null;
    const dir = st.sort!.dir === "asc" ? 1 : -1;
    /* 「没有值」永远沉底，不随升降序翻上来：把空值排到第一屏，等于让最没信息的
       那几行占住最贵的位置。 */
    const nullsLast = (a: number | null, b: number | null) => {
      if (a === null && b === null) return 0;
      if (a === null) return 1 * dir;
      if (b === null) return -1 * dir;
      return 0;
    };
    const num = (get: (o: OppX) => number | null) => (a: OppX, b: OppX) => {
      const x = get(a);
      const y = get(b);
      if (x === null || y === null) return nullsLast(x, y);
      return x - y;
    };
    const str = (get: (o: OppX) => string) => (a: OppX, b: OppX) =>
      get(a).localeCompare(get(b), lang === "zh" ? "zh-Hans-CN" : "en");
    const byId: Partial<Record<ColId, (a: OppX, b: OppX) => number>> = {
      company: str((o) => o.company),
      role: str((o) => o.role),
      // 阶段按流程先后，不按字母——这是这一列和普通单选的区别
      stage: num((o) => STAGE_RANK[o.stage]),
      fit: num((o) => resolveFit(o)),
      next: str((o) => o.nextAction.label),
      due: num((o) => parseDue(o.nextAction.due, o.dueAt, now)?.ms ?? null),
      // 跨币种折成人民币再比，认不出的沉底
      comp: num((o) => parseComp(o.comp)?.cny ?? null),
      risk: num((o) => (o.risk.label ? RISK_RANK[o.risk.level] : null)),
      city: str((o) => splitDot(o.location)[0]),
      source: str((o) => o.source),
      applied: num((o) => appliedMs(o)),
      /* 「更新」原来被判为不可排：那时只有「18 分钟前」这种字符串。其实数据里另有
         一个真时间戳 updatedAt，只是没人拿它排过。示例条目没有这个字段（它们不是
         谁改出来的），沉底。 */
      updated: num((o) => (o.updatedAt ? Date.parse(o.updatedAt) : null)),
      tags: str((o) => o.tags.join(" ")),
      note: str((o) => o.note ?? ""),
    };
    const f = byId[key];
    return f ? (a: OppX, b: OppX) => dir * f(a, b) : null;
  }, [st.sort, lang, now, resolveFit]);

  const sorted = useMemo(() => {
    if (!cmp) return filtered;
    return [...(filtered as OppX[])].sort(cmp);
  }, [filtered, cmp]);

  /* 分组：一段一个标题行，可以收起来。不分组就是一整段，标题行不出现。 */
  const groups = useMemo(() => {
    const list = sorted as OppX[];
    if (st.group === "none") return [{ id: "", label: "", tone: "", items: list }];
    const keyOf = (o: OppX): { id: string; label: string; tone?: string } => {
      switch (st.group) {
        case "stage":
          return {
            id: o.stage,
            label: t("stage_" + o.stage),
            tone: stageTone(o.stage),
          };
        case "company":
          return {
            id: o.company || "?",
            label: o.company || t("pt_group_empty"),
          };
        case "city": {
          const c = splitDot(o.location)[0];
          return { id: c || "?", label: c || t("pt_group_empty") };
        }
        default: {
          const b = fitBand(o, resolveFit);
          const meta = FIT_BANDS.find((x) => x.id === b);
          return { id: b, label: meta ? t(meta.k) : t("pt_band_none") };
        }
      }
    };
    const map = new Map<string, { id: string; label: string; tone: string; items: OppX[] }>();
    for (const o of list) {
      const k = keyOf(o);
      if (!map.has(k.id))
        map.set(k.id, {
          id: k.id,
          label: k.label,
          tone: k.tone ?? "",
          items: [],
        });
      map.get(k.id)!.items.push(o);
    }
    const out = [...map.values()];
    if (st.group === "stage") out.sort((a, b) => STAGE_RANK[b.id as Stage] - STAGE_RANK[a.id as Stage]);
    else if (st.group === "fitband")
      out.sort((a, b) => {
        const rank = (id: string) => (id === "none" ? -1 : (FIT_BANDS.find((x) => x.id === id)?.min ?? 0));
        return rank(b.id) - rank(a.id);
      });
    else out.sort((a, b) => a.label.localeCompare(b.label, lang === "zh" ? "zh-Hans-CN" : "en"));
    return out;
  }, [sorted, st.group, t, lang, resolveFit]);

  const shown = useMemo(() => sorted as OppX[], [sorted]);
  /* 真正摆在眼前的那些行：收起来的分组不算。全选、批量操作都只认这一份——
     照 shown 来的话，收起一个分组之后「全选」会连着看不见的那几条一起选上，
     接着的批量改阶段就打在了他根本没看见的行上。 */
  const inSight = useMemo(
    () => groups.filter((g) => !(g.id && st.collapsed.includes(st.group + ":" + g.id))).flatMap((g) => g.items),
    [groups, st.collapsed, st.group],
  );

  /* 选中的行跟着眼前这一份走：筛掉或收起之后还留着选中记号，批量操作会打到
     看不见的行上 */
  useEffect(() => {
    setPicked((cur) => {
      if (!cur.size) return cur;
      const live = new Set(inSight.map((o) => o.id));
      const next = new Set([...cur].filter((id) => live.has(id)));
      return next.size === cur.size ? cur : next;
    });
  }, [inSight]);

  const dirty = curView ? !sameState(st, views.find((v) => v.id === curView)?.state ?? DEFAULT_STATE) : false;

  /* 表格现在到底有没有横着溢出。用来决定粘住的两列画不画分隔线：
     纯 CSS 判不出「内容比容器宽」，而没溢出时画那两条竖线，看着像多出两列。 */
  const scrollRef = useRef<HTMLDivElement>(null);
  const [xscroll, setXscroll] = useState(false);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => setXscroll(el.scrollWidth > el.clientWidth + 2);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    // 表本身变宽变窄（改列宽、显隐列）时容器尺寸不一定动，所以也盯着表
    const tbl = el.firstElementChild;
    if (tbl) ro.observe(tbl);
    return () => ro.disconnect();
  }, [visible, st.widths, shown.length]);

  /* ---- 动作 ---- */
  const openRoom = runtime.openOpportunity;
  const prepInterview = runtime.prepareInterview;

  const toggleSort = (id: ColId) => {
    setSt((cur) => {
      const first = SORT_DEFAULT_DIR[id] ?? "asc";
      if (cur.sort?.key !== id) return { sort: { key: id, dir: first } };
      if (cur.sort.dir === first) return { sort: { key: id, dir: first === "asc" ? "desc" : "asc" } };
      return { sort: null }; // 第三下取消排序，回到原始顺序
    });
  };

  const bulkStage = (to: Stage) => {
    const list = inSight.filter((o) => picked.has(o.id));
    for (const o of list) runtime.changeStage(o, to);
    setPicked(new Set());
    toast(t("pt_bulk_staged", { n: list.length, s: t("stage_" + to) }), {
      tone: "success",
    });
  };
  const bulkArchive = () => {
    const list = inSight.filter((o) => picked.has(o.id) && o.stage !== "closed");
    for (const o of list) runtime.changeStage(o, "closed");
    setPicked(new Set());
    toast(t("pt_bulk_archived", { n: list.length }), { tone: "success" });
  };
  /* 删除没有回收站，所以先问一句再动手；问的时候把条数说清楚。 */
  const doDelete = () => {
    const ids = confirmDel ?? [];
    for (const id of ids) runtime.remove(id);
    setConfirmDel(null);
    setPicked((cur) => {
      const next = new Set(cur);
      for (const id of ids) next.delete(id);
      return next;
    });
    toast(t("pt_bulk_deleted", { n: ids.length }), { tone: "success" });
  };

  /* 表格的最小宽度。会撑的那一列只按它的下限计入——不然默认那八列在 14 寸笔电上
     刚好差几十像素放不下，一进来就得横滑，而右边其实还空着一截。让它撑，宽屏
     多出来的地方被「下一步」吃掉，窄屏它缩回下限，横滑只在真放不下时才出现。 */
  const totalW = visible.reduce((n, c) => n + (c.id === flexId ? c.min : widthOf(c.id)), 0) + SELECT_W + ACT_W;

  const isFreshEmpty = rows.length === 0 && st.conds.length === 0;

  return (
    <div className="ptbl">
      {!isFreshEmpty && (
        <TableBar
          st={st}
          setSt={setSt}
          views={views}
          setViews={setViews}
          curView={curView}
          setCurView={setCurView}
          dirty={dirty}
          picked={picked}
          clearPicked={() => setPicked(new Set())}
          onBulkStage={bulkStage}
          onBulkArchive={bulkArchive}
          onBulkDelete={() => setConfirmDel(inSight.filter((o) => picked.has(o.id)).map((o) => o.id))}
          rows={rows}
          n={shown.length}
        />
      )}
      <ConfirmDialog
        open={!!confirmDel?.length}
        onOpenChange={(b) => !b && setConfirmDel(null)}
        title={t("pt_bulk_delete_title")}
        body={t("pt_bulk_delete_body", { n: confirmDel?.length ?? 0 })}
        confirmLabel={t("pt_bulk_delete")}
        onConfirm={doDelete}
      />

      {shown.length === 0 ? (
        <EmptyState
          art="/art/empty-pipeline.png"
          artWebp="/art/empty-pipeline.webp"
          title={t(isFreshEmpty ? "pipe_empty_fresh_h" : "pipe_empty_h")}
          sub={st.conds.length ? t("pt_empty_filtered") : t(isFreshEmpty ? "pipe_empty_fresh_sub" : "pipe_empty_sub")}
          action={
            st.conds.length ? (
              <Button size="md" variant="secondary" onClick={() => setSt({ conds: [] })}>
                {t("pt_cond_clear")}
              </Button>
            ) : (
              onAdd && (
                <Button size="md" variant="primary" onClick={onAdd}>
                  {t("add_role")}
                </Button>
              )
            )
          }
        />
      ) : (
        <>
          {/* 宽到排得下才画表。窄屏交回卡片列表——一张十列的表在手机上不是「小一点的
              表」，是没法用的表。筛选、排序、分组照样生效。 */}
          <div className="ptbl-wide">
            {/* is-track 是给 check-layout 看的记号：这一条是有意做成可横滑的轨道。
                is-xscroll 是真的横滑起来了才加，粘住的两列到那时才画分隔线——
                没滑动时画一条竖线，看着像表里凭空多出一列。 */}
            <div ref={scrollRef} className={`ptbl-scroll is-track ${xscroll ? "is-xscroll" : ""}`}>
              <table className="ptbl-t" style={{ minWidth: totalW }}>
                <colgroup>
                  <col style={{ width: SELECT_W }} />
                  {visible.map((c) => (
                    <col key={c.id} style={c.id === flexId ? undefined : { width: widthOf(c.id) }} />
                  ))}
                  <col style={{ width: ACT_W }} />
                </colgroup>
                <thead>
                  <tr>
                    <th className="ptbl-cell-sel ptbl-stick-l">
                      <input
                        type="checkbox"
                        className="ptbl-check"
                        aria-label={t("pt_sel_all")}
                        checked={picked.size > 0 && picked.size === inSight.length}
                        ref={(el) => {
                          if (el) el.indeterminate = picked.size > 0 && picked.size < inSight.length;
                        }}
                        onChange={(e) => setPicked(e.target.checked ? new Set(inSight.map((o) => o.id)) : new Set())}
                      />
                    </th>
                    {visible.map((c, i) => (
                      <HeadCell
                        key={c.id}
                        col={c}
                        idx={i}
                        sort={st.sort}
                        onSort={() => toggleSort(c.id)}
                        onResize={(w) => setDragW({ id: c.id, w })}
                        onResizeEnd={(w) => {
                          setDragW(null);
                          setSt((cur) => ({
                            widths: { ...cur.widths, [c.id]: w },
                          }));
                        }}
                        width={widthOf(c.id)}
                        onMove={(from, to) =>
                          setSt((cur) => ({
                            order: moveCol(cur.order, cur.hidden, from, to),
                          }))
                        }
                      />
                    ))}
                    <th className="ptbl-cell-act ptbl-stick-r">
                      <span className="ptbl-sr">{t("pt_col_actions")}</span>
                    </th>
                  </tr>
                </thead>
                {groups.map((g) => {
                  const folded = !!g.id && st.collapsed.includes(st.group + ":" + g.id);
                  return (
                    <tbody key={g.id || "all"}>
                      {!!g.id && (
                        <tr className="ptbl-grouprow">
                          <td colSpan={visible.length + 2}>
                            <button
                              type="button"
                              className="ptbl-group"
                              aria-expanded={!folded}
                              onClick={() =>
                                setSt((cur) => {
                                  const k = cur.group + ":" + g.id;
                                  return {
                                    collapsed: cur.collapsed.includes(k)
                                      ? cur.collapsed.filter((x) => x !== k)
                                      : [...cur.collapsed, k],
                                  };
                                })
                              }
                            >
                              {folded ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                              {g.tone && <i className={`pfunnel-dot stage-${g.tone}`} aria-hidden />}
                              <span className="ptbl-group-l">{g.label}</span>
                              <span className="ptbl-group-n num tnum">{g.items.length}</span>
                            </button>
                          </td>
                        </tr>
                      )}
                      {!folded &&
                        g.items.map((o) => (
                          <Row
                            key={o.id}
                            o={o}
                            cols={visible}
                            picked={picked.has(o.id)}
                            onPick={(on) =>
                              setPicked((cur) => {
                                const next = new Set(cur);
                                if (on) next.add(o.id);
                                else next.delete(o.id);
                                return next;
                              })
                            }
                            onOpen={() => openRoom(o.id)}
                            onPrep={() => prepInterview(o)}
                            onDelete={() => setConfirmDel([o.id])}
                            now={now}
                          />
                        ))}
                    </tbody>
                  );
                })}
              </table>
            </div>
          </div>
          <div className="ptbl-narrow">{renderNarrow(shown)}</div>
        </>
      )}
    </div>
  );
}

/** 一列拖到新位置。隐藏的列不参与可见次序，所以要落回整份 order 上再算 */

const SELECT_W = 36;
const ACT_W = 84;

/* ============================================================ 列头 ======= */
function HeadCell({
  col,
  idx,
  sort,
  onSort,
  onResize,
  onResizeEnd,
  width,
  onMove,
}: {
  col: ColDef;
  idx: number;
  sort: TableState["sort"];
  onSort: () => void;
  onResize: (w: number) => void;
  onResizeEnd: (w: number) => void;
  width: number;
  onMove: (from: number, to: number) => void;
}) {
  const { t } = useLang();
  const on = sort?.key === col.id;
  /* 拖列宽和拖列序共用同一个格子，得让它们分得开：按在把手上时立个记号，
     dragstart 撞见记号就取消——否则一拖宽度，浏览器同时开始拖动整列。 */
  const resizing = useRef(false);
  const [over, setOver] = useState(false);

  const startResize = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    resizing.current = true;
    const x0 = e.clientX;
    const w0 = width;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => onResize(Math.max(col.min, Math.round(w0 + ev.clientX - x0)));
    const up = (ev: PointerEvent) => {
      el.releasePointerCapture(ev.pointerId);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      onResizeEnd(Math.max(col.min, Math.round(w0 + ev.clientX - x0)));
      // 松手之后才允许再拖列序，否则这一下的 click 会被当成排序
      setTimeout(() => (resizing.current = false), 0);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  };

  return (
    <th
      className={`ptbl-th ${on ? "is-sorted" : ""} ${over ? "is-over" : ""} ${col.fixed ? "ptbl-stick-l" : ""} ${col.num ? "ptbl-th-num" : ""}`}
      scope="col"
      aria-sort={on ? (sort!.dir === "asc" ? "ascending" : "descending") : "none"}
      draggable={!col.fixed}
      onDragStart={(e) => {
        if (resizing.current) {
          e.preventDefault();
          return;
        }
        e.dataTransfer.setData("text/plain", String(idx));
        e.dataTransfer.effectAllowed = "move";
      }}
      onDragOver={(e) => {
        if (col.fixed) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const from = parseInt(e.dataTransfer.getData("text/plain"), 10);
        if (Number.isFinite(from)) onMove(from, idx);
      }}
    >
      <button
        type="button"
        className="ptbl-th-btn"
        onClick={() => !resizing.current && onSort()}
        title={t("pt_sort_by", { col: t(col.k) })}
      >
        <span className="truncate">{t(col.k)}</span>
        {on ? (
          sort!.dir === "asc" ? (
            <ArrowUp size={12} className="ptbl-th-i" />
          ) : (
            <ArrowDown size={12} className="ptbl-th-i" />
          )
        ) : null}
      </button>
      <span
        className="ptbl-grip"
        role="separator"
        aria-orientation="vertical"
        aria-label={`${t("pt_resize")} — ${t(col.k)}`}
        tabIndex={0}
        aria-valuemin={col.min}
        aria-valuenow={width}
        onKeyDown={(event) => {
          if (!["ArrowLeft", "ArrowRight", "Home"].includes(event.key)) return;
          event.preventDefault();
          event.stopPropagation();
          const next =
            event.key === "Home" ? col.min : Math.max(col.min, width + (event.key === "ArrowRight" ? 16 : -16));
          onResize(next);
          onResizeEnd(next);
        }}
        onPointerDown={startResize}
        onClick={(e) => e.stopPropagation()}
      />
    </th>
  );
}

/* ============================================================ 行 ========= */
function Row({
  o,
  cols,
  picked,
  onPick,
  onOpen,
  onPrep,
  onDelete,
  now,
}: {
  o: OppX;
  cols: ColDef[];
  picked: boolean;
  onPick: (on: boolean) => void;
  onOpen: () => void;
  onPrep: () => void;
  onDelete: () => void;
  now: number;
}) {
  const { t } = useLang();
  const runtime = useTableRuntime();
  /* 右键也开这个菜单。多维表格那边就是右键删一行，人是照着那个习惯来的；
     只给一个「⋯」按钮，等于让他先找到它。 */
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <tr
      className={`ptbl-tr ${picked ? "is-picked" : ""}`}
      data-opportunity-id={o.id}
      onPointerEnter={runtime.warmOpportunity}
      onContextMenu={(e) => {
        e.preventDefault();
        setMenuOpen(true);
      }}
    >
      <td className="ptbl-cell-sel ptbl-stick-l">
        <input
          type="checkbox"
          className="ptbl-check"
          aria-label={t("pt_row_select")}
          checked={picked}
          onChange={(e) => onPick(e.target.checked)}
        />
      </td>
      {cols.map((c) => (
        <Cell key={c.id} col={c} o={o} now={now} onOpen={onOpen} />
      ))}
      <td className="ptbl-cell-act ptbl-stick-r">
        <div className="ptbl-acts">
          <Hint label={t("pt_prep")}>
            <IconButton label={t("pt_prep")} onClick={onPrep}>
              <Mic size={14} />
            </IconButton>
          </Hint>
          <Hint label={t("pipe_open_room")}>
            <IconButton label={t("pipe_open_room")} onClick={onOpen}>
              <ArrowRight size={14} />
            </IconButton>
          </Hint>
          <DropdownMenu.Root open={menuOpen} onOpenChange={setMenuOpen}>
            <DropdownMenu.Trigger asChild>
              <IconButton label={t("pt_row_more")}>
                <MoreHorizontal size={14} />
              </IconButton>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content className="menu" align="end" sideOffset={6}>
                <DropdownMenu.Item className="menu-item" onSelect={onOpen}>
                  <ArrowRight size={14} /> <span className="grow">{t("pipe_open_room")}</span>
                </DropdownMenu.Item>
                <DropdownMenu.Item className="menu-item" onSelect={onPrep}>
                  <Mic size={14} /> <span className="grow">{t("pt_prep")}</span>
                </DropdownMenu.Item>
                <DropdownMenu.Separator className="menu-sep" />
                <DropdownMenu.Item className="menu-item menu-item-danger" onSelect={onDelete}>
                  <Trash2 size={14} /> <span className="grow">{t("pt_row_delete")}</span>
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>
      </td>
    </tr>
  );
}

/** 这条机会的投递日（毫秒）。没投过就是 null，排序时沉底。 */

function Cell({ col, o, now, onOpen }: { col: ColDef; o: OppX; now: number; onOpen: () => void }) {
  const runtime = useTableRuntime();
  const { t, lang } = useLang();
  switch (col.id) {
    case "company":
      return (
        <td className="ptbl-td ptbl-stick-l">
          <button
            type="button"
            className="ptbl-co"
            onClick={onOpen}
            title={o.companySourceName ? `${o.company} (${o.companySourceName})` : o.company}
          >
            <OpportunityIdentity
              company={o.company}
              companyShort={o.companyShort}
              markHue={o.markHue}
              url={o.url}
              sample={o.sample}
              markSize={COMPANY_MARK_SIZE.compact}
              transitionName={`opp-${o.id}`}
              titleMeta={<GenStatus o={o} />}
            />
          </button>
        </td>
      );
    case "role":
      return (
        <td className="ptbl-td" title={o.role}>
          <span className="truncate">{o.role}</span>
        </td>
      );
    case "stage":
      // 阶段在它长的地方直接改，走全站唯一那个写入口（会补时间线、拨回更新时间）
      return (
        <td className="ptbl-td ptbl-td-tight">
          <StageMenuControl o={o} onChange={(to) => runtime.changeStage(o, to)} />
        </td>
      );
    case "fit":
      return (
        <td className="ptbl-td ptbl-td-num">
          <FitCell o={o} />
        </td>
      );
    case "next":
      return (
        <td className="ptbl-td">
          <InlineText
            value={o.nextAction.label}
            placeholder={t("pt_next_ph")}
            onCommit={(v) =>
              runtime.update(o.id, {
                nextAction: { ...o.nextAction, label: v },
              })
            }
          />
        </td>
      );
    case "due":
      return (
        <td className="ptbl-td ptbl-td-tight">
          <DueCell o={o} now={now} />
        </td>
      );
    case "comp": {
      const v = parseComp(o.comp);
      const cell = (
        <InlineText
          value={o.comp}
          placeholder={t("pt_comp_ph")}
          onCommit={(next) => runtime.update(o.id, { comp: next })}
        />
      );
      return (
        <td className="ptbl-td">
          {v ? (
            /* 悬停的把手要能接住 ref，所以外面套一层 span——直接把函数组件交给
               Tooltip.Trigger asChild，React 会警告拿不到 ref，提示也就贴不上 */
            <Hint label={t("pt_comp_approx", { v: compHint(v, lang), d: FX_AT })}>
              <span className="ptbl-hintwrap">{cell}</span>
            </Hint>
          ) : (
            cell
          )}
        </td>
      );
    }
    case "risk":
      return (
        <td className="ptbl-td" title={o.risk.label}>
          {o.risk.label ? <RiskTag level={o.risk.level} label={o.risk.label} /> : <span className="ptbl-none">—</span>}
        </td>
      );
    case "city": {
      const [city, mode] = splitDot(o.location);
      return (
        <td className="ptbl-td" title={o.location}>
          <span className="truncate">{city || "—"}</span>
          {mode && <span className="ptbl-sub">{mode}</span>}
        </td>
      );
    }
    case "source": {
      const [kind, name] = splitDot(o.source);
      return (
        <td className="ptbl-td" title={name ? `${kind}: ${name}` : kind}>
          <span className="truncate faint">{kind || "—"}</span>
          {name && <span className="ptbl-sub">{name}</span>}
        </td>
      );
    }
    case "applied": {
      const ms = appliedMs(o);
      return (
        <td className="ptbl-td ptbl-td-num">
          <span className="num tnum faint">{ms ? fmtDate(ms, lang) : "—"}</span>
        </td>
      );
    }
    case "updated":
      return (
        <td className="ptbl-td ptbl-td-num" title={o.updatedAt ? new Date(o.updatedAt).toLocaleString() : undefined}>
          <span className="faint">{o.updated}</span>
        </td>
      );
    case "tags":
      return (
        <td className="ptbl-td" title={o.tags.join("、")}>
          <div className="ptbl-tags">
            {o.tags.slice(0, 3).map((tg) => (
              <Tag key={tg}>{tg}</Tag>
            ))}
            {!o.tags.length && <span className="ptbl-none">—</span>}
          </div>
        </td>
      );
    case "note":
      return (
        <td className="ptbl-td">
          <InlineText
            value={o.note ?? ""}
            placeholder={t("pt_note_ph")}
            onCommit={(v) => runtime.update(o.id, { note: v } as Partial<Opportunity>)}
          />
        </td>
      );
    default:
      return <td className="ptbl-td" />;
  }
}

/* ---- 匹配度：带解释的分数 ----------------------------------------------------
   悬停给出对上了哪几条、最大的缺口是什么。取数走 explainFit，真正的解释接口接上
   之后只换那一个函数。没算过匹配的行显示一道短横，不显示 0——0 和「没算过」是两
   回事，摆在一起读起来像「算过了只有 0 分」。 */
function FitCell({ o }: { o: Opportunity }) {
  const { currentFit: resolveFit } = useTableRuntime();
  const { t, lang } = useLang();
  const currentFit = resolveFit(o);
  const ex = explainFit(o, currentFit);
  if (currentFit === null) return <FitScore value={0} bar={false} unknown />;
  if (!ex) return <FitScore value={currentFit} bar={false} />;
  const reviewedChoices =
    Object.keys(o.jobReview?.fieldChoices ?? {}).length + Object.keys(o.jobReview?.duplicateChoices ?? {}).length;
  const sourceLabels = [...new Set((o.jobSourceRefs ?? []).map((source) => source.sourceLabel).filter(Boolean))];
  const deadline = o.jobDeadlineAt ? new Date(o.jobDeadlineAt) : null;
  return (
    <Hint
      side="left"
      label={
        <div className="ptbl-fittip">
          {ex.matched.length > 0 && (
            <>
              <div className="ptbl-fittip-h">{t("pt_fit_matched")}</div>
              <ul className="ptbl-fittip-l">
                {ex.matched.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </>
          )}
          {ex.gap && (
            <>
              <div className="ptbl-fittip-h">{t("pt_fit_gap")}</div>
              <div className="ptbl-fittip-gap">{ex.gap}</div>
            </>
          )}
          {(o.jobDeadlineAt || o.jobEmploymentType || sourceLabels.length || o.jobReview) && (
            <div className="ptbl-fittip-facts">
              <div className="ptbl-fittip-h">{t("pipe_job_facts")}</div>
              {deadline && Number.isFinite(deadline.getTime()) && (
                <div>
                  <span>{t("pipe_job_deadline")}</span>
                  <strong>{deadline.toLocaleDateString(lang === "zh" ? "zh-CN" : "en-US")}</strong>
                </div>
              )}
              {o.jobEmploymentType && (
                <div>
                  <span>{t("pipe_job_employment")}</span>
                  <strong>{o.jobEmploymentType}</strong>
                </div>
              )}
              {!!sourceLabels.length && (
                <div>
                  <span>{t("pipe_job_sources")}</span>
                  <strong>
                    {t("pipe_job_source_count", { n: sourceLabels.length })}
                    {lang === "zh" ? "（" : " ("}
                    {sourceLabels.join(lang === "zh" ? "、" : ", ")}
                    {lang === "zh" ? "）" : ")"}
                  </strong>
                </div>
              )}
              {o.jobReview && (
                <div>
                  <span>{t("pipe_job_review")}</span>
                  <strong>{t("pipe_job_review_count", { n: reviewedChoices })}</strong>
                </div>
              )}
            </div>
          )}
          {/* 色档说明照旧带着：FitScore 自己那条提示在这里被让位（见下），
              不能因为换了个说法就把「为什么 84 是蓝的」弄丢 */}
          <div className="ptbl-fittip-band">{t("fit_bands")}</div>
        </div>
      }
    >
      {/* FitScore 自带一条讲色档的提示。同一个目标上挂两条提示会同时弹出来、还互相
         叠住，所以这里让分数块本身不接鼠标（CSS 里 .ptbl-fitwrap .fit 那条），
         由外面这层接住悬停，色档说明并进上面那段。
         更干净的做法是给 FitScore 加一个「自带提示让位」的开关，那要动
         primitives.tsx——不是这一摊的文件，已写进交付说明请主会话定。 */}
      <span className="ptbl-fitwrap">
        <FitScore value={currentFit} bar={false} />
      </span>
    </Hint>
  );
}

/* ---- 截止日：带日期的待办 ---------------------------------------------------
   逾期红、三天内琥珀、其余素色。点开就是一个日期输入，改完同时写两处：dueAt 是
   给机器比大小的，due 是别的屏在读的那句人话。只写一处的话，要么这里排不了序，
   要么指挥台上的那一行变空。 */
function DueCell({ o, now }: { o: OppX; now: number }) {
  const runtime = useTableRuntime();
  const { t, lang } = useLang();
  const [open, setOpen] = useState(false);
  const due = parseDue(o.nextAction.due, o.dueAt, now);
  const late = isOverdue(due, now);
  const soon = !!due && !late && due.ms < now + 3 * 864e5;

  const write = (iso: string) => {
    if (!iso) {
      runtime.update(o.id, {
        dueAt: undefined,
        nextAction: { ...o.nextAction, due: undefined },
      } as Partial<Opportunity>);
    } else {
      const ms = Date.parse(iso + "T23:59:00");
      runtime.update(o.id, {
        dueAt: new Date(ms).toISOString(),
        nextAction: { ...o.nextAction, due: fmtDate(ms, lang) },
      } as Partial<Opportunity>);
    }
    setOpen(false);
  };

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          className={`ptbl-due ${late ? "is-late" : soon ? "is-soon" : ""} ${due ? "" : "is-empty"}`}
          aria-label={due ? `${fmtDate(due.ms, lang)}，${t("pt_due_set")}` : t("pt_due_set")}
        >
          {due ? (
            <>
              <span className="num tnum">{fmtDate(due.ms, lang)}</span>
              {late && <span className="ptbl-due-tag">{t("pt_overdue")}</span>}
            </>
          ) : (
            <span className="ptbl-none">—</span>
          )}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="menu ptbl-pop ptbl-pop-date" align="start" sideOffset={6}>
          <div className="menu-label">{t("pt_due_set")}</div>
          <input
            type="date"
            className="ptbl-dateinput"
            defaultValue={due ? toDateInput(due.ms) : ""}
            onChange={(e) => write(e.target.value)}
          />
          <div className="ptbl-pop-row">
            <Button size="sm" variant="ghost" onClick={() => write(toDateInput(now))}>
              {t("pt_due_today")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => write(toDateInput(now + 864e5))}>
              {t("pt_due_tomorrow")}
            </Button>
            {due && (
              <Button size="sm" variant="ghost" onClick={() => write("")}>
                {t("pt_due_clear")}
              </Button>
            )}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/* ---- 行内文本：点一下就改，回车或失焦落盘，Esc 取消 --------------------------
   没改过就不写：值没变还照写一遍，会把「更新于」拨到刚刚，等于每次点一下都算他
   动过这条机会。 */
function InlineText({
  value,
  placeholder,
  onCommit,
}: {
  value: string;
  placeholder: string;
  onCommit: (v: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const { t } = useLang();

  const commit = () => {
    setEditing(false);
    const next = draft.trim();
    if (next !== value.trim()) onCommit(next);
  };

  if (!editing)
    return (
      <button
        type="button"
        className={`ptbl-inline ${value ? "" : "is-empty"}`}
        title={value || placeholder}
        onClick={() => {
          setDraft(value);
          setEditing(true);
        }}
      >
        <span className="truncate">{value || placeholder}</span>
      </button>
    );
  return (
    <input
      className="ptbl-input"
      autoFocus
      value={draft}
      aria-label={t("pt_edit_cell")}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commit();
        } else if (e.key === "Escape") {
          e.preventDefault();
          setDraft(value);
          setEditing(false);
        }
      }}
    />
  );
}

/* ============================================================ 工具条 ===== */
function TableBar({
  st,
  setSt,
  views,
  setViews,
  curView,
  setCurView,
  dirty,
  picked,
  clearPicked,
  onBulkStage,
  onBulkArchive,
  onBulkDelete,
  rows,
  n,
}: {
  st: TableState;
  setSt: (p: Partial<TableState> | ((s: TableState) => Partial<TableState>)) => void;
  views: SavedView[];
  setViews: (v: SavedView[]) => void;
  curView: string;
  setCurView: (id: string) => void;
  dirty: boolean;
  picked: Set<string>;
  clearPicked: () => void;
  onBulkStage: (s: Stage) => void;
  onBulkArchive: () => void;
  onBulkDelete: () => void;
  rows: Opportunity[];
  n: number;
}) {
  const { t } = useLang();
  const { toast, preferences } = useTableRuntime();
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");

  /* 选中了行就把工具条整条换成批量操作，不再往屏上叠一层浮条：那一层要么盖住内容，
     要么把表往下推。选完清空就换回来。 */
  if (picked.size > 0) {
    return (
      <div className="ptbl-bar is-bulk">
        <div className="ptbl-bar-l">
          <span className="ptbl-bulk-n">{t("pt_sel_n", { n: picked.size })}</span>
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <Button size="sm" variant="secondary" icon={<Layers size={14} />}>
                {t("pt_bulk_stage")}
              </Button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content className="menu" align="start" sideOffset={6}>
                {ALL_STAGES.map((s) => (
                  <DropdownMenu.Item key={s} className="menu-item" onSelect={() => onBulkStage(s)}>
                    <span className="menu-item-check" />
                    <StageBadge stage={s} />
                  </DropdownMenu.Item>
                ))}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
          <Button size="sm" variant="secondary" onClick={onBulkArchive}>
            {t("pt_bulk_archive")}
          </Button>
          <Button size="sm" variant="danger" icon={<Trash2 size={13} />} onClick={onBulkDelete}>
            {t("pt_bulk_delete")}
          </Button>
        </div>
        <div className="ptbl-bar-r is-track">
          <Button size="sm" variant="ghost" icon={<X size={14} />} onClick={clearPicked}>
            {t("pt_sel_clear")}
          </Button>
        </div>
      </div>
    );
  }

  const applyView = (id: string) => {
    setCurView(id);
    if (!id) {
      setSt(DEFAULT_STATE);
      return;
    }
    const v = views.find((x) => x.id === id);
    if (v) setSt(v.state);
  };

  const saveAs = () => {
    const nm = name.trim();
    if (!nm) return;
    const v: SavedView = {
      id: "v" + Date.now().toString(36),
      name: nm,
      state: st,
    };
    const next = [...views, v];
    setViews(next);
    saveViews(next, preferences);
    setCurView(v.id);
    setNaming(false);
    setName("");
    toast(t("pt_view_saved"), { tone: "success" });
  };
  const updateView = () => {
    const next = views.map((v) => (v.id === curView ? { ...v, state: st } : v));
    setViews(next);
    saveViews(next, preferences);
    toast(t("pt_view_saved"), { tone: "success" });
  };
  const deleteView = () => {
    const next = views.filter((v) => v.id !== curView);
    setViews(next);
    saveViews(next, preferences);
    setCurView("");
    toast(t("pt_view_deleted"), { tone: "success" });
  };

  return (
    <div className="ptbl-bar is-track">
      <div className="ptbl-bar-l">
        <Select
          size="sm"
          ariaLabel={t("pt_views")}
          value={curView}
          onChange={applyView}
          options={[{ value: "", label: t("pt_view_default") }, ...views.map((v) => ({ value: v.id, label: v.name }))]}
        />
        {naming ? (
          <span className="ptbl-name">
            <input
              className="ptbl-input ptbl-name-i"
              autoFocus
              value={name}
              placeholder={t("pt_view_name_ph")}
              aria-label={t("pt_view_save_h")}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") saveAs();
                if (e.key === "Escape") {
                  setNaming(false);
                  setName("");
                }
              }}
            />
            <Button size="sm" variant="primary" onClick={saveAs} disabled={!name.trim()}>
              {t("save")}
            </Button>
          </span>
        ) : (
          <>
            {curView && dirty && (
              <Button
                className="ptbl-view-admin"
                size="sm"
                variant="secondary"
                icon={<Save size={13} />}
                onClick={updateView}
              >
                {t("pt_view_update")}
              </Button>
            )}
            {!curView && (
              <Button
                className="ptbl-view-admin"
                size="sm"
                variant="ghost"
                icon={<Save size={13} />}
                onClick={() => setNaming(true)}
              >
                {t("pt_view_save")}
              </Button>
            )}
            {curView && (
              <Hint label={t("pt_view_delete")}>
                <IconButton className="ptbl-view-admin" label={t("pt_view_delete")} onClick={deleteView}>
                  <Trash2 size={14} />
                </IconButton>
              </Hint>
            )}
          </>
        )}
      </div>

      <div className="ptbl-bar-r is-track">
        <Select
          size="sm"
          ariaLabel={t("pt_group")}
          value={st.group}
          onChange={(g: GroupBy) => setSt({ group: g })}
          options={[
            {
              value: "none" as const,
              label: t("pt_group_none"),
              icon: <Group size={13} />,
            },
            {
              value: "stage" as const,
              label: t("pt_group_stage"),
              icon: <Group size={13} />,
            },
            {
              value: "company" as const,
              label: t("pt_group_company"),
              icon: <Group size={13} />,
            },
            {
              value: "city" as const,
              label: t("pt_group_city"),
              icon: <Group size={13} />,
            },
            {
              value: "fitband" as const,
              label: t("pt_group_fit"),
              icon: <Group size={13} />,
            },
          ]}
        />
        <FilterPop st={st} setSt={setSt} rows={rows} n={n} />
        <ColumnsPop st={st} setSt={setSt} />
        {/* 排序也留一个下拉：分组和窄屏卡片列表上没有列头可点，那时它是唯一的入口 */}
        <Select
          size="sm"
          align="end"
          ariaLabel={t("pipe_sort")}
          value={st.sort ? `${st.sort.key}:${st.sort.dir}` : "none"}
          onChange={(v) => {
            if (v === "none") setSt({ sort: null });
            else {
              const [key, dir] = v.split(":") as [ColId, "asc" | "desc"];
              setSt({ sort: { key, dir } });
            }
          }}
          options={[
            { value: "none", label: t("pt_sort_none") },
            ...COLS.map((c) => ({
              value: `${c.id}:${SORT_DEFAULT_DIR[c.id] ?? "asc"}`,
              label: t("pt_sort_by", { col: t(c.k) }),
            })),
          ]}
        />
      </div>
    </div>
  );
}

/* ---- 筛选面板 ---------------------------------------------------------------
   一条条件 = 字段 + 条件 + 值。字段类型决定有哪些条件、值怎么填，所以枚举给多选、
   数字给数字框、日期给天数——不做成「什么字段都能填任意字符串」的通用筛选器。 */
function FilterPop({
  st,
  setSt,
  rows,
  n,
}: {
  st: TableState;
  setSt: (p: Partial<TableState> | ((s: TableState) => Partial<TableState>)) => void;
  rows: Opportunity[];
  n: number;
}) {
  const { t } = useLang();
  const add = () =>
    setSt((cur) => ({
      conds: [...cur.conds, { id: "c" + Date.now().toString(36), field: "stage", op: "in", v: [] }],
    }));
  const patch = (id: string, p: Partial<Cond>) =>
    setSt((cur) => ({
      conds: cur.conds.map((c) => (c.id === id ? { ...c, ...p } : c)),
    }));
  const drop = (id: string) => setSt((cur) => ({ conds: cur.conds.filter((c) => c.id !== id) }));

  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button size="sm" variant={st.conds.length ? "secondary" : "ghost"} icon={<FilterIcon size={13} />}>
          {st.conds.length ? t("pt_filter_n", { n: st.conds.length }) : t("pt_filter")}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="menu ptbl-pop ptbl-pop-filter" align="end" sideOffset={6}>
          <div className="menu-label">{t("pt_filter")}</div>
          {st.conds.length === 0 && <p className="ptbl-pop-empty">{t("pt_cond_none")}</p>}
          {st.conds.map((c) => (
            <CondRow key={c.id} c={c} rows={rows} onPatch={(p) => patch(c.id, p)} onDrop={() => drop(c.id)} />
          ))}
          <div className="ptbl-pop-foot">
            <Button size="sm" variant="ghost" icon={<Plus size={13} />} onClick={add}>
              {t("pt_cond_add")}
            </Button>
            <span className="grow" />
            <span className="ptbl-pop-n">{t("pt_match_n", { n })}</span>
            {st.conds.length > 0 && (
              <Button size="sm" variant="ghost" onClick={() => setSt({ conds: [] })}>
                {t("pt_cond_clear")}
              </Button>
            )}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function CondRow({
  c,
  rows,
  onPatch,
  onDrop,
}: {
  c: Cond;
  rows: Opportunity[];
  onPatch: (p: Partial<Cond>) => void;
  onDrop: () => void;
}) {
  const { t } = useLang();
  const kind = FIELD_KIND[c.field];
  const ops = OPS_BY_KIND[kind];

  const enumOptions =
    c.field === "stage"
      ? ALL_STAGES.map((s) => ({ value: s as string, label: t("stage_" + s) }))
      : ALL_RISKS.map((r) => ({ value: r as string, label: t("risk_" + r) }));

  return (
    <div className="ptbl-cond">
      <Select
        size="sm"
        ariaLabel={t("pt_op_field")}
        value={c.field}
        onChange={(f: FieldId) => {
          const k = FIELD_KIND[f];
          onPatch({
            field: f,
            op: OPS_BY_KIND[k][0],
            v: k === "origin" ? ["mine"] : [],
          });
        }}
        options={(Object.keys(FIELD_KIND) as FieldId[]).map((f) => ({
          value: f,
          label: t(FIELD_KEY[f]),
        }))}
      />
      <Select
        size="sm"
        ariaLabel={t("pt_op_op")}
        value={c.op}
        onChange={(op: OpId) => onPatch({ op })}
        options={ops.map((op) => ({ value: op, label: t(OP_KEY[op]) }))}
      />
      {kind === "enum" && (
        <div className="ptbl-cond-vals">
          {enumOptions.map((op) => {
            const on = c.v.includes(op.value);
            return (
              <button
                key={op.value}
                type="button"
                className={`ptbl-vchip ${on ? "is-on" : ""}`}
                aria-pressed={on}
                onClick={() =>
                  onPatch({
                    v: on ? c.v.filter((x) => x !== op.value) : [...c.v, op.value],
                  })
                }
              >
                {on && <Check size={11} />}
                {op.label}
              </button>
            );
          })}
        </div>
      )}
      {kind === "num" && c.op !== "unset" && (
        <input
          className="ptbl-input ptbl-cond-i"
          type="number"
          inputMode="numeric"
          aria-label={t("pt_op_val")}
          placeholder={c.field === "comp" ? t("pt_val_wan") : "70"}
          value={c.v[0] ?? ""}
          onChange={(e) => onPatch({ v: [e.target.value] })}
        />
      )}
      {kind === "text" && (
        <input
          className="ptbl-input ptbl-cond-i"
          aria-label={t("pt_op_val")}
          list={c.field === "company" ? "ptbl-companies" : undefined}
          value={c.v[0] ?? ""}
          onChange={(e) => onPatch({ v: [e.target.value] })}
        />
      )}
      {kind === "date" && c.op === "within" && (
        <span className="ptbl-cond-days">
          <input
            className="ptbl-input ptbl-cond-i"
            type="number"
            inputMode="numeric"
            aria-label={t("pt_op_val")}
            placeholder="7"
            value={c.v[0] ?? ""}
            onChange={(e) => onPatch({ v: [e.target.value] })}
          />
          <span className="ptbl-cond-unit">{t("pt_days")}</span>
        </span>
      )}
      {kind === "origin" && (
        <Select
          size="sm"
          ariaLabel={t("pt_op_val")}
          value={c.v[0] ?? "mine"}
          onChange={(v: string) => onPatch({ v: [v] })}
          options={[
            { value: "mine", label: t("pt_origin_mine") },
            { value: "sample", label: t("pt_origin_sample") },
          ]}
        />
      )}
      {/* 删除钮钉在这一条的右上角（绝对定位）。原来靠一个 grow 占位把它顶到最右，
          条件值一多就换行，占位跟着换行，删除钮被挤到第三行下方、留出一大块空白。 */}
      <IconButton className="ptbl-cond-x" label={t("pt_cond_drop")} onClick={onDrop}>
        <X size={13} />
      </IconButton>
      {/* 公司名给个补全表：这一列的值全在数据里，让人一个字一个字敲没有道理 */}
      {c.field === "company" && (
        <datalist id="ptbl-companies">
          {[...new Set(rows.map((o) => o.company))].map((co) => (
            <option key={co} value={co} />
          ))}
        </datalist>
      )}
    </div>
  );
}

/* ---- 列显隐 ------------------------------------------------------------------
   身份列（公司）不出现在这里：它是每一行的身份，藏了这张表就没法读了。 */
function ColumnsPop({
  st,
  setSt,
}: {
  st: TableState;
  setSt: (p: Partial<TableState> | ((s: TableState) => Partial<TableState>)) => void;
}) {
  const { t } = useLang();
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button size="sm" variant="ghost" icon={<Columns3 size={13} />}>
          {t("pt_cols")}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="menu ptbl-pop ptbl-pop-cols" align="end" sideOffset={6}>
          <div className="menu-label">{t("pt_cols_h")}</div>
          {st.order.map((id) => {
            const c = COL_BY_ID.get(id)!;
            const on = !st.hidden.includes(id);
            return (
              <label key={id} className={`ptbl-colrow ${c.fixed ? "is-fixed" : ""}`}>
                <input
                  type="checkbox"
                  className="ptbl-check"
                  checked={on}
                  disabled={c.fixed}
                  onChange={() =>
                    setSt((cur) => ({
                      hidden: on ? [...cur.hidden, id] : cur.hidden.filter((x) => x !== id),
                    }))
                  }
                />
                <span className="grow">{t(c.k)}</span>
              </label>
            );
          })}
          <div className="ptbl-pop-foot">
            <Button
              size="sm"
              variant="ghost"
              icon={<RotateCcw size={13} />}
              onClick={() =>
                setSt({
                  hidden: DEFAULT_HIDDEN,
                  order: DEFAULT_ORDER,
                  widths: {},
                })
              }
            >
              {t("pt_cols_reset")}
            </Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

