import { FRAME_LABEL, type Industry, type AtlasRole, type Conf } from "../data/atlas";
import { tr, type Lang } from "../i18n";

export type XY = { x: number; y: number };
export const bl = (b: { zh: string; en: string }, lang: Lang) => b[lang];
export const NW = 150;
export const NH = 56;
export const VPITCH = 78;
export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 3.5;

export function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, +value.toFixed(3)));
}

export const CONF_STROKE: Record<Conf, { w: number; o: number }> = {
  high: { w: 1.5, o: 0.9 },
  medium: { w: 1.25, o: 0.6 },
  low: { w: 1, o: 0.4 },
};

/* ============================================================================
   Layout descriptor
   ============================================================================ */
export interface SlotLabel {
  id: string;
  x: number;
  y: number;
  align: "start" | "middle";
  num?: string;
  label: string;
  note?: string;
  muted?: boolean;
}
export interface Layout {
  w: number;
  h: number;
  pos: Record<string, XY>;
  labels: SlotLabel[];
  nodeW?: number;
  nodeH?: number;
  /** the SVG signature + primary flow (drawn under the cards) */
  Deco: (props: { focus: string | null }) => JSX.Element;
}

/* ---- geometry helpers ------------------------------------------------------ */
export function curve(a: XY, b: XY, bow = 0): string {
  if (!bow) return `M${a.x},${a.y} L${b.x},${b.y}`;
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  return `M${a.x},${a.y} Q${mx + nx * bow},${my + ny * bow} ${b.x},${b.y}`;
}
/* stack n role ids vertically, centered on cy, return their centers at column x */
function stackY(cy: number, n: number, pitch = VPITCH): number[] {
  const start = cy - ((n - 1) * pitch) / 2;
  return Array.from({ length: n }, (_, i) => start + i * pitch);
}

/* SAFETY NET — guarantee no two cards ever overlap, whatever the archetype math
   produced. Keeps x fixed (columns stay aligned) and only pushes the lower card
   DOWN by the minimum needed. A few settling passes resolve chains. This makes
   overlaps structurally impossible, not just unlikely. */
function resolveOverlaps(pos: Record<string, XY>, gapX = 14, gapY = 16): void {
  const ids = Object.keys(pos);
  const minDX = NW + gapX;
  const minDY = NH + gapY;
  for (let iter = 0; iter < 5; iter++) {
    let moved = false;
    const order = ids.slice().sort((a, b) => pos[a].y - pos[b].y || pos[a].x - pos[b].x);
    for (let i = 0; i < order.length; i++) {
      for (let j = 0; j < i; j++) {
        const a = pos[order[j]];
        const b = pos[order[i]];
        if (Math.abs(a.x - b.x) < minDX && b.y - a.y < minDY) {
          b.y = a.y + minDY;
          moved = true;
        }
      }
    }
    if (!moved) break;
  }
}
/* pack ids into ONE non-overlapping row near their desired x (push-right).
   Used for the "free" bands (hub branches / back-office / funnel support) where
   two stages' cards would otherwise collide — the healthcare overlap bug. */
function packRow(items: { id: string; x: number }[], width = NW, gap = 16): Record<string, number> {
  const sorted = [...items].sort((a, b) => a.x - b.x);
  const out: Record<string, number> = {};
  let cursor = -Infinity;
  for (const it of sorted) {
    const x = Math.max(it.x, cursor + width + gap);
    out[it.id] = x;
    cursor = x;
  }
  return out;
}

/* Keep the flywheel's core outcome inside its axle without abbreviating or
   clipping product language. Chinese uses its authored middle-dot groups as
   semantic lines; English wraps on words. This is geometry, not copy editing:
   the full value remains available and legible at every scale. */
function wrapFlywheelOutcome(value: string, lang: Lang): string[] {
  if (!value) return [];
  if (lang === "en") {
    const words = value.trim().split(/\s+/);
    const lines: string[] = [];
    let line = "";
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (line && next.length > 20) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    if (line) lines.push(line);
    return lines;
  }

  const parts = value.split(/\s*([·×/])\s*/).filter(Boolean);
  const lines: string[] = [];
  let pending = "";
  for (const part of parts) {
    if (/^[·×/]$/.test(part)) {
      pending = part === "·" ? "" : `${part} `;
      continue;
    }
    const text = `${pending}${part}`;
    pending = "";
    const chars = Array.from(text);
    for (let i = 0; i < chars.length; i += 7) lines.push(chars.slice(i, i + 7).join(""));
  }
  return lines;
}
/* grow a layout's w/h so no card is ever clipped, whatever the data density.
   The extra corner margin keeps the floating zoom controls off the bottom-right
   card at fit-scale (the film map's 内容技审 used to sit under the buttons). */
function bboxExpand(L: Layout): Layout {
  const nodeW = L.nodeW ?? NW;
  const nodeH = L.nodeH ?? NH;
  let w = L.w;
  let h = L.h;
  for (const id in L.pos) {
    const p = L.pos[id];
    w = Math.max(w, p.x + nodeW / 2 + 26);
    h = Math.max(h, p.y + nodeH / 2 + 36);
  }
  return { ...L, w: w + 34, h: h + 16 };
}

/* ============================================================================
   ① CHAIN — 一条左→右单轨，逐站加值，几乎无回流
   ============================================================================ */
function layoutChain(ind: Industry, lang: Lang): Layout {
  const PAD = 30;
  const TOP = ind.loop ? PAD + 44 : PAD; // headroom for the return arc over the top
  const COLW = 150;
  const GAP = 34; // room for the chevron between columns
  const COLPITCH = COLW + GAP;
  const LABELH = 60; // num + name + a TWO-line 12px note must clear the band top
  const stages = ind.slots;
  const byStage = (id: string, support: boolean) =>
    ind.roles.filter((r) => r.slot === id && !!r.support === support);
  const maxN = Math.max(...stages.map((s) => byStage(s.id, false).length));
  const cardsTop = TOP + LABELH + 14;
  const rowsH = maxN * 74;
  const spineY = cardsTop + rowsH / 2;
  const w = PAD * 2 + stages.length * COLW + (stages.length - 1) * GAP;

  const pos: Record<string, XY> = {};
  const labels: SlotLabel[] = [];
  const colX: number[] = [];
  stages.forEach((s, i) => {
    const cx = PAD + i * COLPITCH + COLW / 2;
    colX.push(cx);
    labels.push({ id: s.id, x: cx, y: TOP, align: "middle", num: String(i + 1).padStart(2, "0"), label: bl(s.label, lang), note: s.note ? bl(s.note, lang) : undefined });
    const rs = byStage(s.id, false);
    stackY(spineY, rs.length).forEach((y, j) => (pos[rs[j].id] = { x: cx, y }));
  });
  // support roles hang below their stage column, STACKED per column when a stage
  // has several (biopharma stacks two) — so the value bar below clears them all.
  const supportY = cardsTop + rowsH + 54;
  const maxSupportRows = Math.max(0, ...stages.map((s) => byStage(s.id, true).length));
  stages.forEach((s, si) => {
    byStage(s.id, true).forEach((r, k) => {
      pos[r.id] = { x: colX[si] ?? PAD, y: supportY + k * VPITCH };
    });
  });
  const hasSupport = maxSupportRows > 0;
  const supportBottomY = supportY + Math.max(0, maxSupportRows - 1) * VPITCH; // lowest support-row center
  // cumulative-value bar + caption sit BELOW everything (incl. every hanging
  // support row) so the bars/caption never collide with a support card.
  const vbMaxStep = 6 + stages.length * 4;
  const vbY = (hasSupport ? supportBottomY + NH / 2 : spineY + rowsH / 2 + 6) + 20 + vbMaxStep;
  const h = vbY + 16 + PAD + 6;

  const Deco = ({ focus }: { focus: string | null }) => {
    void focus;
    const beamTop = spineY - rowsH / 2 - 6;
    const beamBot = spineY + rowsH / 2 + 6;
    return (
      <g>
        {/* chevron ribbon per stage — one-way, interlocking; the seam IS the arrow */}
        {stages.map((s, i) => {
          const x0 = PAD + i * COLPITCH;
          const x1 = x0 + COLW;
          const notch = 16;
          const d =
            i === 0
              ? `M${x0},${beamTop} L${x1},${beamTop} L${x1 + notch},${spineY} L${x1},${beamBot} L${x0},${beamBot} Z`
              : `M${x0},${beamTop} L${x1},${beamTop} L${x1 + notch},${spineY} L${x1},${beamBot} L${x0},${beamBot} L${x0 + notch},${spineY} Z`;
          return <path key={s.id} className="mv-chev" d={d} />;
        })}
        {/* support roles hang below the spine — a thin tie so they read as
           attached support (e.g. maintenance servicing a stage), not orphaned */}
        {ind.roles
          .filter((r) => r.support)
          .map((r) => {
            const si = stages.findIndex((s) => s.id === r.slot);
            if (si < 0) return null;
            const x = colX[si];
            return <line key={`sl-${r.id}`} className="mv-support-tie" x1={x} y1={beamBot} x2={x} y2={supportY - NH / 2} />;
          })}
        {/* bottom micro bars — per stage. accumulate: value rises station by
            station. attrition (biopharma): the candidate pool shrinks, bars fall. */}
        {stages.map((s, i) => {
          const x0 = PAD + i * COLPITCH + 10;
          const bw = COLW - 20;
          const step = ind.chainMode === "attrition" ? 6 + (stages.length - i) * 4 : 6 + (i + 1) * 4;
          return <rect key={s.id} className="mv-vbar" x={x0} y={vbY - step} width={bw} height={step} rx={2} />;
        })}
        {/* centered under the bars — clear of the bottom-left zoom controls */}
        <text className="mv-vbar-cap" x={w / 2} y={vbY + 16} textAnchor="middle">
          {ind.chainMode === "attrition"
            ? tr(lang, "axm_attrition")
            : tr(lang, "axm_accumulate")}
        </text>
        {/* return edge (e.g. retail 数据回流选品 / insurance 损失数据回流定价),
            arcing over the top of the chain */}
        {ind.loop && (() => {
          const fi = stages.findIndex((s) => s.id === ind.loop!.from);
          const ti = stages.findIndex((s) => s.id === ind.loop!.to);
          if (fi < 0 || ti < 0) return null;
          const y0 = TOP - 10;
          return (
            <>
              <path className="mv-loop" markerEnd="url(#mv-arrow-loop)" d={curve({ x: colX[fi], y: y0 }, { x: colX[ti], y: y0 }, -30)} />
              <text className="mv-loop-cap" x={(colX[fi] + colX[ti]) / 2} y={y0 - 22} textAnchor="middle">
                {bl(ind.loop.label, lang)}
              </text>
            </>
          );
        })()}
      </g>
    );
  };
  return { w, h, pos, labels, Deco };
}

/* ============================================================================
   ⑤ HUB — 病人主脊柱 + 侧挂支路 + 协调枢纽辐射 + 随访回环
   ============================================================================ */
function layoutHub(ind: Industry, lang: Lang): Layout {
  const PAD = 30;
  const COLW = 150;
  const GAP = 40;
  const PITCH = COLW + GAP;
  const spine = ind.slots; // waypoints
  const w = PAD * 2 + spine.length * COLW + (spine.length - 1) * GAP;
  const pos: Record<string, XY> = {};
  const labels: SlotLabel[] = [];
  const colX: Record<string, number> = {};
  const hubId = ind.hub;

  spine.forEach((s, i) => {
    const cx = PAD + i * PITCH + COLW / 2;
    colX[s.id] = cx;
    labels.push({ id: s.id, x: cx, y: PAD + 4, align: "middle", label: bl(s.label, lang), note: s.note ? bl(s.note, lang) : undefined });
  });

  // Stack-aware headroom: build the band above the spine from the top down —
  // slot labels, the packed side-branch row, then the return-loop band — so the
  // loop caption + arc ALWAYS clear the tallest main stack (healthcare stacks 4
  // deep, which used to swallow the caption). spineY is derived, not fixed at 300.
  const isBranch = (r: AtlasRole) => r.support && r.band !== "back" && r.id !== hubId;
  const mainCount = (sid: string) => ind.roles.filter((r) => r.slot === sid && !r.support && r.id !== hubId).length;
  const maxMainStack = Math.max(1, ...spine.map((s) => mainCount(s.id)));
  const stackHalf = ((maxMainStack - 1) / 2) * VPITCH + NH / 2;
  const hasBranch = ind.roles.some(isBranch);
  const hasLoop = !!(ind.loop && colX[ind.loop.from] != null && colX[ind.loop.to] != null);
  const branchY = hasBranch ? PAD + 4 + 32 + 14 + NH / 2 : PAD + 4 + 32; // packed branch-row center
  const branchBot = hasBranch ? branchY + NH / 2 : PAD + 4 + 32;
  const loopCapY = branchBot + 22; // caption baseline, in the clear band
  const loopArcY = loopCapY + 14; // arc endpoints, just below the caption
  const spineY = (hasLoop ? loopArcY : branchBot) + 14 + stackHalf;

  // main-path roles: non-support, non-hub — stacked on the spine per waypoint
  spine.forEach((s) => {
    const main = ind.roles.filter((r) => r.slot === s.id && !r.support && r.id !== hubId);
    stackY(spineY, main.length).forEach((y, j) => (pos[main[j].id] = { x: colX[s.id], y }));
  });
  // side branches (support, band !== "back") — ONE packed row above the spine
  const branches = ind.roles.filter(isBranch);
  const branchX = packRow(branches.map((r) => ({ id: r.id, x: colX[r.slot] ?? PAD })));
  branches.forEach((r) => (pos[r.id] = { x: branchX[r.id], y: branchY }));
  // back-office support (band === "back") — ONE packed lane below the spine
  const isBack = (r: AtlasRole) => r.support && r.band === "back";
  const backY = spineY + 138;
  const backs = ind.roles.filter(isBack);
  const backX = packRow(backs.map((r) => ({ id: r.id, x: colX[r.slot] ?? PAD })));
  backs.forEach((r) => (pos[r.id] = { x: backX[r.id], y: backY }));
  // hub coordinator — centered, clear below the back lane, radiates up to the spine
  const hubY = (backs.length ? backY : spineY) + 116;
  if (hubId) pos[hubId] = { x: (colX[spine[0].id] + colX[spine[spine.length - 1].id]) / 2, y: hubY };
  const h = hubY + 86;
  const loopFrom = ind.loop ? colX[ind.loop.from] : undefined;
  const loopTo = ind.loop ? colX[ind.loop.to] : undefined;

  const Deco = ({ focus }: { focus: string | null }) => {
    void focus;
    const first = colX[spine[0].id];
    const last = colX[spine[spine.length - 1].id];
    return (
      <g>
        {/* the spine — one bold path the patient always travels */}
        <line className="mv-spine" x1={first - 8} y1={spineY} x2={last + 8} y2={spineY} />
        {spine.slice(0, -1).map((s, i) => {
          const x1 = colX[s.id] + COLW / 2 - 6;
          const x2 = colX[spine[i + 1].id] - COLW / 2 + 6;
          return <path key={s.id} className="mv-flow" markerEnd="url(#mv-arrow)" d={`M${x1},${spineY} L${x2},${spineY}`} />;
        })}
        {/* side-hung branches: order goes down the stem, result comes back.
            The stem is an ORTHOGONAL pipe (drop → corridor → drop onto the
            slot's spine column) — packRow shifts the cards sideways, and a
            straight card-to-column line used to cut a long diagonal across
            the field for every shifted technician. */}
        {ind.roles.filter((r) => isBranch(r) && pos[r.id]).map((r) => {
          const p = pos[r.id];
          const sx = colX[r.slot] ?? p.x;
          const by = p.y + 28;
          const railY = spineY - 26;
          if (Math.abs(p.x - sx) < 8)
            return <path key={r.id} className="mv-branch" d={`M${p.x},${by} L${p.x},${railY}`} />;
          const dirx = sx >= p.x ? 1 : -1;
          // corridor hugs the branch row (above the return-arc's apex at
          // branchBot+18); spineY-16 would cut through stacked spine cards
          const corrY = by + 12;
          const rr = Math.min(10, Math.abs(sx - p.x) / 2);
          const d =
            `M${p.x},${by} L${p.x},${corrY - rr}` +
            ` Q${p.x},${corrY} ${p.x + dirx * rr},${corrY}` +
            ` L${sx - dirx * rr},${corrY}` +
            ` Q${sx},${corrY} ${sx},${corrY + rr}` +
            ` L${sx},${railY}`;
          return <path key={r.id} className="mv-branch" d={d} />;
        })}
        {/* the primary throughput loop (data-driven: ind.loop), above the spine */}
        {ind.loop && loopFrom != null && loopTo != null && (
          <>
            <path
              className="mv-loop"
              markerEnd="url(#mv-arrow-loop)"
              d={curve({ x: loopFrom, y: loopArcY }, { x: loopTo, y: loopArcY }, -18)}
            />
            <text className="mv-loop-cap" x={(loopFrom + loopTo) / 2} y={loopCapY} textAnchor="middle">
              {bl(ind.loop.label, lang)}
            </text>
          </>
        )}
        {/* hub radial spokes — the quietest lines, only in the lower band */}
        {hubId && pos[hubId] &&
          (ind.spokes ?? []).map((sid) => {
            const tx = colX[sid];
            if (tx == null) return null;
            return <path key={sid} className="mv-spoke" d={`M${pos[hubId].x},${pos[hubId].y - 8} L${tx},${spineY + 34}`} />;
          })}
      </g>
    );
  };
  return { w, h, pos, labels, Deco };
}

/* ============================================================================
   ④ FUNNEL — 交易漏斗（逐级收窄）叠杠杆金字塔（职级纵向），退出回流
   ============================================================================ */
function layoutFunnel(ind: Industry, lang: Lang): Layout {
  const PAD = 34;
  const COLW = 138;
  // pitch must clear resolveOverlaps' min horizontal distance (NW+14=164),
  // otherwise same-tier cards in adjacent columns get stair-stepped downward
  const GAP = 28;
  const PITCH = COLW + GAP;
  const stages = ind.slots;
  // when the industry has a return loop, reserve a TOP CORRIDOR for the arc —
  // it used to arc at the same height as the stage titles and overprint them
  const arcBand = ind.loop ? 64 : 0;
  const topY = 92 + arcBand; // funnel top edge at the widest
  const funnelH = 300;
  const tiers: Record<string, number> = { senior: 0, mid: 1, junior: 2 };
  const tierY = [topY + 46, topY + 140, topY + 234]; // senior high, junior low
  const w = PAD * 2 + stages.length * COLW + (stages.length - 1) * PITCH * 0 + (stages.length - 1) * GAP;
  const colX: Record<string, number> = {};
  const labels: SlotLabel[] = [];
  stages.forEach((s, i) => {
    const cx = PAD + i * PITCH + COLW / 2;
    colX[s.id] = cx;
    labels.push({ id: s.id, x: cx, y: arcBand + PAD - 6, align: "middle", num: String(i + 1).padStart(2, "0"), label: bl(s.label, lang), note: s.note ? bl(s.note, lang) : undefined });
  });
  const pos: Record<string, XY> = {};
  // main pyramid roles (tiered), grouped by stage; support roles go to a bottom lane
  const supportLaneY = topY + funnelH + 70;
  stages.forEach((s) => {
    const main = ind.roles.filter((r) => r.slot === s.id && !r.support);
    // place each by its tier; if two share a tier, nudge
    const byTier: Record<number, AtlasRole[]> = {};
    main.forEach((r) => {
      const ti = tiers[r.tier ?? "mid"];
      (byTier[ti] ??= []).push(r);
    });
    Object.entries(byTier).forEach(([ti, rs]) => {
      rs.forEach((r, j) => {
        pos[r.id] = { x: colX[s.id] + (j - (rs.length - 1) / 2) * 16, y: tierY[Number(ti)] + (j - (rs.length - 1) / 2) * 30 };
      });
    });
  });
  // support / external advisors — a bottom lane, placed under their stage
  const support = ind.roles.filter((r) => r.support);
  const supX = packRow(support.map((r) => ({ id: r.id, x: colX[r.slot] ?? PAD })), NW, 16);
  support.forEach((r) => (pos[r.id] = { x: supX[r.id], y: supportLaneY }));
  const h = supportLaneY + 64;

  const Deco = ({ focus }: { focus: string | null }) => {
    void focus;
    const x0 = PAD - 8;
    const x1 = w - PAD + 8;
    const topL = topY - 8;
    const halfL = funnelH / 2 + 6;
    const halfR = funnelH / 6; // narrows to ~1/3 height on the right
    const midY = topY + funnelH / 2;
    return (
      <g>
        {/* funnel silhouette — a flat trapezoid narrowing left→right */}
        <path
          className="mv-funnel"
          d={`M${x0},${midY - halfL} L${x1},${midY - halfR} L${x1},${midY + halfR} L${x0},${midY + halfL} Z`}
        />
        {/* stage gridlines binding funnel + pyramid */}
        {stages.slice(1).map((s, i) => {
          const gx = PAD + (i + 1) * PITCH - GAP / 2;
          return <line key={s.id} className="mv-grid" x1={gx} y1={topL} x2={gx} y2={h - 20} />;
        })}
        {/* leverage axis on the RIGHT RIM (stack-style vertical arrow) — the old
            corner-to-corner diagonal cut across the wedge, the cards and every
            handoff edge on its way */}
        <path className="mv-axis-up" markerEnd="url(#mv-arrow-accent)" d={`M${w - 16},${tierY[2] + 34} L${w - 16},${tierY[0] - 20}`} />
        <text className="mv-axis-cap mv-axis-cap-up" x={w - 4} y={tierY[0] + 6} transform={`rotate(90 ${w - 4},${tierY[0] + 6})`}>
          {ind.leverNote ? bl(ind.leverNote, lang) : tr(lang, "axm_lever_default")}
        </text>
        {/* tier guides on the far left — start-anchored at the board edge so the
            first character never clips off the canvas */}
        {(["senior", "mid", "junior"] as const).map((tk, i) => (
          <text key={tk} className="mv-tier-cap" x={4} y={tierY[i] + 4} textAnchor="start">
            {tr(lang, `axm_band_${tk}`)}
          </text>
        ))}
        {/* the return loop (data-driven: ind.loop) rides the reserved TOP
            CORRIDOR — caption above, arc below it, both clear of the stage
            titles that now start at arcBand */}
        {ind.loop && colX[ind.loop.from] != null && colX[ind.loop.to] != null && (
          <>
            <path
              className="mv-loop"
              markerEnd="url(#mv-arrow-loop)"
              d={curve({ x: colX[ind.loop.from], y: 52 }, { x: colX[ind.loop.to], y: 52 }, -26)}
            />
            <text className="mv-loop-cap" x={(colX[ind.loop.from] + colX[ind.loop.to]) / 2} y={18} textAnchor="middle">
              {bl(ind.loop.label, lang)}
            </text>
          </>
        )}
        <text className="mv-lane-cap" x={4} y={supportLaneY + 4} textAnchor="start">
          {tr(lang, "axm_support_lane")}
        </text>
      </g>
    );
  };
  return { w, h, pos, labels, Deco };
}

/* ============================================================================
   ② PIPELINE — 多条并行泳道向右汇聚成一个 build + 制作人横杆 + QA 回环
   ============================================================================ */
function layoutPipeline(ind: Industry, lang: Lang): Layout {
  const PAD = 30;
  const hubId = ind.hub;
  const laneRoles = (sid: string) => ind.roles.filter((r) => r.slot === sid && r.id !== hubId);
  // lanes = every slot except the convergence ("build") and QA loop, and only
  // those that actually hold cards (the hub's own slot can otherwise be empty)
  const lanes = ind.slots.filter((s) => s.id !== "build" && s.id !== "qa" && laneRoles(s.id).length > 0);
  const laneH = 100;
  // Headroom above lane 1 for BOTH the conductor bar (y=78) and a clear band for
  // the QA-loop caption below it — 116 crammed the caption onto the first card.
  const laneTop = 150;
  const laneLabelW = 134; // must clear the left lane label (.mv-slot.is-start is 132 wide)
  const cardGapX = 28;
  const maxLaneLen = Math.max(...lanes.map((l) => laneRoles(l.id).length));
  const laneX0 = PAD + laneLabelW + 14;
  const laneEnd = laneX0 + maxLaneLen * (NW + cardGapX);
  const buildX = laneEnd + 118;
  const w = buildX + 96;
  const midY = laneTop + (lanes.length * laneH) / 2 - laneH / 2;
  const BUILD_W = 118;
  const BUILD_H = 60;

  const pos: Record<string, XY> = {};
  const labels: SlotLabel[] = [];
  lanes.forEach((l, li) => {
    const laneY = laneTop + li * laneH;
    labels.push({ id: l.id, x: PAD, y: laneY - 14, align: "start", label: bl(l.label, lang), muted: true });
    laneRoles(l.id).forEach((r, ci) => {
      pos[r.id] = { x: laneX0 + ci * (NW + cardGapX) + NW / 2, y: laneY };
    });
  });
  // producer / hub sits ABOVE the conductor bar (the bar used to cut through the
  // card's bottom edge at y=78). The bar + drop lines hang off conductorY, a clean
  // ~10px below the card, with the QA caption in the band beneath it.
  const conductorY = 90;
  if (hubId) pos[hubId] = { x: (laneX0 + buildX) / 2, y: 52 };
  // build-slot roles that aren't the hub (e.g. a traffic manager who assembles
  // the lines) sit at the convergence, stacked just above the keystone
  const buildRoles = ind.roles.filter((r) => r.slot === "build" && r.id !== hubId);
  buildRoles.forEach((r, i) => (pos[r.id] = { x: buildX, y: midY - (BUILD_H / 2 + 46) - i * 68 }));
  // QA — bottom, below the build, loops back into the lanes
  const qa = ind.roles.find((r) => r.slot === "qa");
  const qaSlot = ind.slots.find((s) => s.id === "qa"); // names the loop per industry
  const qaY = laneTop + lanes.length * laneH - laneH / 2 + 8;
  if (qa) pos[qa.id] = { x: buildX, y: qaY };
  const h = Math.max(qaY, midY) + NH + PAD + 8;

  const Deco = ({ focus }: { focus: string | null }) => {
    void focus;
    const qaPos = qa ? pos[qa.id] : { x: buildX, y: qaY };
    return (
      <g>
        {/* conductor bar (producer / hub) spanning the lanes */}
        <line className="mv-conductor" x1={laneX0 - 12} y1={conductorY} x2={buildX + 12} y2={conductorY} />
        {lanes.map((l, li) => (
          <path key={l.id} className="mv-drop" d={`M${laneX0 + 34},${conductorY} L${laneX0 + 34},${laneTop + li * laneH - 26}`} />
        ))}
        {/* fan-in: each lane's tail merges into the build keystone */}
        {lanes.map((l, li) => {
          const laneY = laneTop + li * laneH;
          const n = laneRoles(l.id).length;
          const tailX = laneX0 + Math.max(0, n - 1) * (NW + cardGapX) + NW + 8;
          const bx = buildX - BUILD_W / 2;
          const cxm = (tailX + bx) / 2;
          return (
            <path
              key={l.id}
              className="mv-merge"
              d={`M${tailX},${laneY} C${cxm},${laneY} ${cxm},${midY} ${bx},${midY}`}
            />
          );
        })}
        {/* the build (convergence keystone) */}
        <rect className="mv-keystone" x={buildX - BUILD_W / 2} y={midY - BUILD_H / 2} width={BUILD_W} height={BUILD_H} rx={12} />
        <text className="mv-build-cap" x={buildX} y={midY + 4} textAnchor="middle">
          {ind.keystone ? bl(ind.keystone, lang) : ""}
        </text>
        {/* the review→rework reflux: build → QA, then QA loops back into the lanes.
           Only when the industry actually has a QA/review stage. The caption sits
           in the band between the conductor bar (y=78) and lane 1 — clear of both,
           never crammed onto the first card — and is NAMED from the qa stage so it
           fits each industry (QA / 审片 / 审稿把关), not hard-coded as "QA 缺陷". */}
        {qa && (() => {
          // rework loop rides the OUTER rim — along the bottom corridor, up the
          // gap between the lane labels and the first card column, then turns
          // right into the lane heads. It used to cut a diagonal arc across the
          // field and cross every fan-in merge; on the rim it crosses nothing,
          // and the caption sits on the corridor's horizontal run.
          const a = { x: qaPos.x - NW / 2, y: qaPos.y };
          const upX = laneX0 - 8;
          const headY = laneTop - 4;
          const r = 12;
          const d =
            `M${a.x},${a.y} L${upX + r},${a.y}` +
            ` Q${upX},${a.y} ${upX},${a.y - r}` +
            ` L${upX},${headY + r}` +
            ` Q${upX},${headY} ${upX + r},${headY}` +
            ` L${laneX0 + 20},${headY}`;
          return (
            <>
              <path className="mv-flow" markerEnd="url(#mv-arrow)" d={`M${buildX},${midY + BUILD_H / 2} L${buildX},${qaPos.y - 30}`} />
              <path className="mv-loop" markerEnd="url(#mv-arrow-loop)" d={d} />
              <text className="mv-loop-cap" x={(a.x + upX) / 2} y={a.y - 8} textAnchor="middle">
                {qaSlot ? bl(qaSlot.label, lang) : "QA"}
                {tr(lang, "axm_rework")}
              </text>
            </>
          );
        })()}
      </g>
    );
  };
  return { w, h, pos, labels, Deco };
}

/* ============================================================================
   ③ STACK — 满宽横带自下而上层叠；能力向上、需求向下（边缘箭头）
   ============================================================================ */
function layoutStack(ind: Industry, lang: Lang): Layout {
  const PAD = 28;
  const capW = 150; // left cap: layer name + note
  const bandH = 88;
  const layers = [...ind.slots].reverse(); // render top→bottom, but slot order is bottom→top
  const marginR = 54; // right margin for the up arrow
  const marginL = 54; // left margin for the down arrow
  const rowX0 = PAD + marginL + capW + 20;
  const roleGapX = 16;
  const maxRow = Math.max(...ind.slots.map((s) => ind.roles.filter((r) => r.slot === s.id).length));
  const w = rowX0 + maxRow * (NW + roleGapX) + marginR + PAD;
  const top = 24;
  const pos: Record<string, XY> = {};
  const labels: SlotLabel[] = [];
  layers.forEach((s, li) => {
    const bandY = top + li * bandH;
    const cy = bandY + bandH / 2;
    labels.push({ id: s.id, x: PAD + marginL + 8, y: cy - 16, align: "start", label: bl(s.label, lang), note: s.note ? bl(s.note, lang) : undefined });
    const rs = ind.roles.filter((r) => r.slot === s.id);
    rs.forEach((r, ci) => (pos[r.id] = { x: rowX0 + ci * (NW + roleGapX) + NW / 2, y: cy }));
  });
  const h = top + layers.length * bandH + 20;

  const Deco = ({ focus }: { focus: string | null }) => {
    void focus;
    return (
      <g>
        {layers.map((s, li) => {
          const bandY = top + li * bandH;
          return <rect key={s.id} className={`mv-band mv-band-${li % 2}`} x={PAD + marginL} y={bandY} width={w - PAD * 2 - marginL - marginR} height={bandH - 8} rx={10} />;
        })}
        {/* value up (right margin, accent) — caption overridable per industry
            (金融的分层不是技术栈，轴标也跟着换) */}
        <path className="mv-axis-up" markerEnd="url(#mv-arrow-accent)" d={`M${w - PAD - 20},${h - 24} L${w - PAD - 20},${top + 14}`} />
        <text className="mv-axis-cap mv-axis-cap-up" x={w - PAD - 8} y={top + 40} transform={`rotate(90 ${w - PAD - 8},${top + 40})`}>
          {ind.stackAxes ? bl(ind.stackAxes.up, lang) : tr(lang, "axm_stack_up")}
        </text>
        {/* demand down (left margin, muted) */}
        <path className="mv-axis-down" markerEnd="url(#mv-arrow)" d={`M${PAD + 20},${top + 14} L${PAD + 20},${h - 24}`} />
        <text className="mv-axis-cap" x={PAD + 8} y={h - 30} transform={`rotate(-90 ${PAD + 8},${h - 30})`}>
          {ind.stackAxes ? bl(ind.stackAxes.down, lang) : tr(lang, "axm_stack_down")}
        </text>
      </g>
    );
  };
  return { w, h, pos, labels, Deco };
}

/* ============================================================================
   ⑥ FLYWHEEL — 闭合圆环，节点沿环，箭头同向绕圈，输出回流成输入
   ============================================================================ */
function layoutFlywheel(ind: Industry, lang: Lang, portrait = false, narrowPortrait = false): Layout {
  // Seats sit EVENLY around one wheel (a clock face) in stage order — not fanned
  // per station (which piled the busy stages into a lopsided cluster and left the
  // opposite rim empty). When a wheel is crowded (>9 seats) the cards alternate
  // between an inner and an outer card-ring so neighbours never collide while the
  // ring itself stays compact. Each card gets a thin spoke back to the rim, and
  // each stage's label sits at the mean angle of its own seats.
  const slots = ind.slots;
  const roles = ind.roles; // authored in stage order
  const N = Math.max(1, roles.length);
  const densePortrait = portrait && N > 9;
  const cardW = densePortrait ? 140 : NW;
  /* A taller portrait card keeps the transformed touch target at or above
     44px even when a 320px phone needs the opening camera tightened enough to
     keep the full role mass horizontally composed. */
  const cardH = portrait ? (densePortrait ? 72 : 73) : NH;
  const D2R = Math.PI / 180;
  let cx = 0;
  let cy = 0; // provisional center; recentered into a tight board below
  // ring grows with the seat count so cards sit on ONE clean rim (no zig-zag):
  // circumference must give each card ~1.3×NW of arc. Only very crowded wheels
  // (>16 seats) fall back to a second tier. This kills the lopsided in/out scatter.
  const twoTier = N > 16;
  const authoredRing = Math.min(300, Math.max(150, Math.round((N * cardW * 1.3) / (2 * Math.PI))));
  /* Dense phone flywheels are laid out in two side columns plus two cap rows,
     so their readable card spacing no longer depends on a 300px orbit. A
     device-aware ring keeps the complete 12–13 seat system inside the opening
     camera while preserving the tall circular composition. */
  const Rring = densePortrait ? (narrowPortrait ? 190 : 230) : authoredRing;
  // Desktop and phone landscape use a wide wheel. Phone portrait keeps the
  // exact same clockwise topology but changes the spatial axis: a tall wheel
  // follows the natural reading/scroll direction instead of showing only a
  // narrow crop of a desktop ellipse. Cards and text remain upright.
  const AXIS_X = portrait ? (densePortrait ? 0.5 : 0.48) : 1;
  /* 320px phones have only ~344px of map height after safe chrome and the
     bottom controls. Compress the spatial axis—not the cards—so the complete
     topology remains visible without sacrificing the 44px targets or labels. */
  /* Seven-seat wheels need the full vertical axis on 320px phones: compressing
     that exact orbit brought the two lower cards into the same hit area. Eight-
     seat wheels retain the shorter opening composition that already clears. */
  const AXIS_Y = portrait ? (narrowPortrait && !densePortrait && N !== 7 ? 0.8 : 1) : 0.62;
  const halfW = cardW / 2;
  const halfH = cardH / 2;
  const Rclear = Rring + 22; // every card's INNER edge sits just outside the rim
  // start half a step past 12 o'clock so no card sits dead-top over the axle cap
  const cardAng = (k: number) => (-90 + ((k + 0.5) * 360) / N) * D2R;
  const pos: Record<string, XY> = {};
  const spokes: { rx: number; ry: number; cx: number; cy: number }[] = [];
  let denseCapDistance = Rring + halfH + 12;
  roles.forEach((r, k) => {
    const a = cardAng(k);
    // radius per card so its inner edge clears the ring uniformly: a wide card at
    // a shallow angle sits further out (otherwise it pokes inside and covers the
    // stage label). Crowded wheels alternate a second, further tier so neighbours
    // never touch. This also makes the wheel wider-than-tall, filling the short-
    // and-wide map area better than a strict circle.
    const inset = halfW * Math.abs(Math.cos(a)) + halfH * Math.abs(Math.sin(a));
    const tier = twoTier && k % 2 === 1 ? 84 : 0;
    const rad = Rclear + inset + tier;
    // Compressing the wheel horizontally brings the two cards nearest twelve
    // and six o'clock close together. Fan just those neighbours symmetrically
    // outward; their angle/order and spoke remain unchanged.
    const absCos = Math.abs(Math.cos(a));
    const portraitSpread = portrait && absCos >= 0.08
      ? Math.sign(Math.cos(a)) * 38 * Math.pow(Math.abs(Math.sin(a)), 2)
      : 0;
    const x = cx + Math.cos(a) * rad * AXIS_X + portraitSpread;
    const y = cy + Math.sin(a) * rad * AXIS_Y;
    pos[r.id] = { x, y };
    spokes.push({ rx: cx + Math.cos(a) * Rring * AXIS_X, ry: cy + Math.sin(a) * Rring * AXIS_Y, cx: x, cy: y });
  });
  // Dense portrait wheels cannot keep twelve or thirteen readable role cards
  // on a single narrow rim. Preserve every role's authored angle and split the
  // orbit into four spatial zones: top cap, left arc, bottom cap and right arc.
  // The cap cards stop the mobile composition reading as two mechanical lists;
  // side cards stay evenly spaced, while every spoke still meets the exact ring
  // point associated with its authored angle.
  if (densePortrait) {
    const CARD_PITCH = cardH + (narrowPortrait ? 4 : 16);
    const COLUMN_X = halfW + 70;
    const orbit = roles.map((role, k) => ({ role, k, a: cardAng(k) }));
    const top = orbit.filter(({ a }) => Math.sin(a) < -0.92);
    const bottom = orbit.filter(({ a }) => Math.sin(a) > 0.92);
    const cap = new Set([...top, ...bottom].map(({ role }) => role.id));
    const sides = [
      orbit.filter(({ role, a }) => !cap.has(role.id) && Math.cos(a) < 0),
      orbit.filter(({ role, a }) => !cap.has(role.id) && Math.cos(a) >= 0),
    ];
    const maxSideRows = Math.max(1, ...sides.map((items) => items.length));
    const sideExtent = ((maxSideRows - 1) * CARD_PITCH) / 2;
    denseCapDistance = Math.max(
      denseCapDistance,
      sideExtent + cardH + (narrowPortrait ? 18 : 12),
    );
    sides.forEach((items, sideIndex) => {
      const sign = sideIndex === 0 ? -1 : 1;
      const ordered = [...items].sort((a, b) => pos[a.role.id].y - pos[b.role.id].y);
      const start = cy - ((ordered.length - 1) * CARD_PITCH) / 2;
      ordered.forEach(({ role, k }, row) => {
        const point = pos[role.id];
        point.x = cx + sign * COLUMN_X;
        point.y = start + row * CARD_PITCH;
        spokes[k].cx = point.x;
        spokes[k].cy = point.y;
      });
    });
    const settleCap = (items: typeof orbit, sign: -1 | 1) => {
      const ordered = [...items].sort((a, b) => pos[a.role.id].x - pos[b.role.id].x);
      const xPitch = cardW + 12;
      const start = cx - ((ordered.length - 1) * xPitch) / 2;
      ordered.forEach(({ role, k }, column) => {
        const point = pos[role.id];
        point.x = start + column * xPitch;
        point.y = cy + sign * denseCapDistance;
        spokes[k].cx = point.x;
        spokes[k].cy = point.y;
      });
    };
    settleCap(top, -1);
    settleCap(bottom, 1);
  }
  // stage marker + label at the mean card-angle of that stage's seats — pulled
  // further inside the rim so the label never sits on the ring line itself
  const labels: SlotLabel[] = [];
  const stageAng: Record<string, number> = {};
  slots.forEach((s, i) => {
    const ks: number[] = [];
    roles.forEach((r, k) => {
      if (r.slot === s.id) ks.push(k);
    });
    if (!ks.length) return;
    const a = cardAng(ks.reduce((p, q) => p + q, 0) / ks.length);
    stageAng[s.id] = a;
    /* Step inward from the RIM by a fixed number of screen pixels, along the
       inward normal. Insetting the radius instead (Rring - 46) then squashing Y
       left only 46*SQUASH ≈ 28px of vertical clearance, which is less than the
       label is tall — so bottom/top stage labels sat across the ring stroke.
       Stepping in post-squash space keeps the gap even the whole way round. */
    const ex = Math.cos(a) * Rring * AXIS_X;
    const ey = Math.sin(a) * Rring * AXIS_Y;
    const len = Math.hypot(ex, ey) || 1;
    const IN = portrait ? 52 : 46;
    let labelX = cx + ex - (ex / len) * IN;
    let labelY = cy + ey - (ey / len) * IN - 8;
    if (densePortrait) {
      /* Dense phone wheels use three deliberate label zones. Stage names sit
         on an inner track, never between a role card and the rim: paired cap
         labels spread left/right; side labels stay close to the centreline but
         outside the axle. This preserves the circular story while preventing
         labels from crossing cards or one another. */
      const sx = Math.cos(a);
      const sy = Math.sin(a);
      if (Math.abs(sy) > 0.72) {
        labelX = cx + (sx < 0 ? -50 : 50);
        labelY = sy < 0
          ? cy - denseCapDistance + halfH + 2
          : cy + denseCapDistance - halfH - 18;
      } else {
        const yTrack = Math.max(92, Math.abs(sy * Rring * 0.74));
        labelX = cx;
        labelY = cy + (sy < 0 ? -yTrack : yTrack) - 8 + (sx < 0 ? 18 : 0);
      }
    }
    labels.push({
      id: s.id,
      x: labelX,
      y: labelY,
      align: "middle",
      // no stage number on a wheel: a cycle has no stage 01, and the digits made
      // the label block tall enough to reach the rim
      label: bl(s.label, lang),
    });
  });
  if (portrait && !densePortrait) {
    const textWidth = (value: string) => Math.min(
      146,
      Math.max(20, Array.from(value).reduce((width, char) => (
        width + (/\p{Script=Han}/u.test(char) ? 13 : /[A-Za-z0-9]/.test(char) ? 7 : 4)
      ), 0)),
    );
    const rectArea = (
      a: { left: number; right: number; top: number; bottom: number },
      b: { left: number; right: number; top: number; bottom: number },
    ) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left))
      * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    const roleRects = Object.values(pos).map((point) => ({
      left: point.x - halfW - 3,
      right: point.x + halfW + 3,
      top: point.y - halfH - 3,
      bottom: point.y + halfH + 3,
    }));
    const previewOutcome = ind.keystone ? bl(ind.keystone, lang) : "";
    const previewLines = wrapFlywheelOutcome(previewOutcome, lang);
    const previewStep = lang === "zh" ? 14 : 13;
    const previewTop = cy + 8 - ((previewLines.length - 1) * previewStep) / 2;
    const previewWidth = Math.max(44, ...previewLines.map(textWidth));
    const axleTextRect = {
      left: cx - previewWidth / 2 - 5,
      right: cx + previewWidth / 2 + 5,
      top: previewTop - 31,
      bottom: previewTop + Math.max(1, previewLines.length) * previewStep + 5,
    };
    const settled: { left: number; right: number; top: number; bottom: number }[] = [];
    for (const label of labels) {
      const angle = stageAng[label.id];
      if (angle == null) continue;
      const ex = Math.cos(angle) * Rring * AXIS_X;
      const ey = Math.sin(angle) * Rring * AXIS_Y;
      const normalLength = Math.hypot(ex, ey) || 1;
      const tx0 = -Math.sin(angle) * AXIS_X;
      const ty0 = Math.cos(angle) * AXIS_Y;
      const tangentLength = Math.hypot(tx0, ty0) || 1;
      const tx = tx0 / tangentLength;
      const ty = ty0 / tangentLength;
      const width = textWidth(label.label);
      const lines = Math.max(1, Math.ceil(
        Array.from(label.label).reduce((sum, char) => (
          sum + (/\p{Script=Han}/u.test(char) ? 13 : /[A-Za-z0-9]/.test(char) ? 7 : 4)
        ), 0) / 146,
      ));
      const height = lines * 16;
      const candidates: { x: number; y: number; rect: { left: number; right: number; top: number; bottom: number }; score: number }[] = [];
      for (const inset of [52, 64, 40, 76, 28]) {
        for (const tangent of [0, 26, -26, 46, -46, 66, -66]) {
          const x = cx + ex - (ex / normalLength) * inset + tx * tangent;
          const y = cy + ey - (ey / normalLength) * inset - 8 + ty * tangent;
          const rect = { left: x - width / 2, right: x + width / 2, top: y, bottom: y + height };
          const collision = [...roleRects, axleTextRect, ...settled]
            .reduce((sum, obstacle) => sum + rectArea(rect, obstacle), 0);
          candidates.push({
            x,
            y,
            rect,
            score: collision * 1000 + Math.abs(inset - 52) + Math.abs(tangent) * 0.1,
          });
        }
      }
      const best = candidates.sort((a, b) => a.score - b.score)[0];
      label.x = best.x;
      label.y = best.y;
      settled.push(best.rect);
    }
  }
  if (densePortrait) {
    const sharedAnchors = new Map<string, SlotLabel[]>();
    for (const label of labels) {
      const key = `${Math.round(label.x)}:${Math.round(label.y)}`;
      sharedAnchors.set(key, [...(sharedAnchors.get(key) ?? []), label]);
    }
    for (const group of sharedAnchors.values()) {
      if (group.length < 2) continue;
      group.forEach((label, index) => {
        label.x = cx + (index - (group.length - 1) / 2) * 80;
      });
    }
  }
  // recenter into a tightly-sized board so the wheel sits dead-center
  const PAD = portrait ? 24 : 44;
  let minX = cx - Rring * AXIS_X;
  let minY = cy - Rring * AXIS_Y;
  let maxX = cx + Rring * AXIS_X;
  let maxY = cy + Rring * AXIS_Y;
  for (const id in pos) {
    minX = Math.min(minX, pos[id].x - cardW / 2);
    maxX = Math.max(maxX, pos[id].x + cardW / 2);
    minY = Math.min(minY, pos[id].y - cardH / 2);
    maxY = Math.max(maxY, pos[id].y + cardH / 2);
  }
  const dx = PAD - minX;
  const dy = PAD - minY;
  cx += dx;
  cy += dy;
  for (const id in pos) {
    pos[id].x += dx;
    pos[id].y += dy;
  }
  for (const sp of spokes) {
    sp.rx += dx;
    sp.ry += dy;
    sp.cx += dx;
    sp.cy += dy;
  }
  labels.forEach((l) => {
    l.x += dx;
    l.y += dy;
  });
  const w = maxX - minX + PAD * 2;
  const h = maxY - minY + PAD * 2;

  const Deco = ({ focus }: { focus: string | null }) => {
    void focus;
    const pt = (a: number, r: number): XY => ({ x: cx + Math.cos(a) * r * AXIS_X, y: cy + Math.sin(a) * r * AXIS_Y });
    const ordered = slots.filter((s) => stageAng[s.id] != null);
    const outcome = ind.keystone ? bl(ind.keystone, lang) : "";
    const outcomeLines = wrapFlywheelOutcome(outcome, lang);
    const axleR = Math.max(54, Math.min(74, 50 + Math.max(0, outcomeLines.length - 1) * 8));
    const outcomeStep = lang === "zh" ? 14 : 13;
    const outcomeTop = cy + 8 - ((outcomeLines.length - 1) * outcomeStep) / 2;
    return (
      <g>
        {/* spokes: each seat tied back to the rim so the wheel reads as one piece */}
        {spokes.map((sp, i) => (
          <line key={`sp-${i}`} className="mv-spoke2" x1={sp.rx} y1={sp.ry} x2={sp.cx} y2={sp.cy} />
        ))}
        {/* the ring */}
        <ellipse className="mv-ring" cx={cx} cy={cy} rx={Rring * AXIS_X} ry={Rring * AXIS_Y} />
        {/* clockwise flow arcs between consecutive stage markers */}
        {ordered.map((s, i) => {
          const a = pt(stageAng[s.id], Rring);
          const b = pt(stageAng[ordered[(i + 1) % ordered.length].id], Rring);
          return (
            <path
              key={s.id}
              className="mv-arc"
              markerEnd="url(#mv-arrow-accent)"
              d={`M${a.x},${a.y} A${Rring * AXIS_X},${Rring * AXIS_Y} 0 0 1 ${b.x},${b.y}`}
            />
          );
        })}
        {/* stage dots */}
        {ordered.map((s) => {
          const p = pt(stageAng[s.id], Rring);
          return <circle key={s.id} className="mv-ringdot" cx={p.x} cy={p.y} r={4} />;
        })}
        {/* the axle — what the flywheel spins up */}
        <circle className="mv-axle" cx={cx} cy={cy} r={axleR} />
        <text className="mv-axle-cap" x={cx} y={outcomeTop - 17} textAnchor="middle">
          {tr(lang, "axm_flywheel")}
        </text>
        <text className="mv-axle-t" x={cx} y={outcomeTop} textAnchor="middle">
          {outcomeLines.map((line, index) => (
            <tspan key={`${line}-${index}`} x={cx} y={outcomeTop + index * outcomeStep}>{line}</tspan>
          ))}
        </text>
      </g>
    );
  };
  return { w, h, pos, labels, nodeW: cardW, nodeH: cardH, Deco };
}

/* ============================================================================
   ⑦ PLATFORM — 双边市场：平台居中撮合，两侧是外部人群，跨边网络效应环
   ============================================================================ */
function layoutPlatform(ind: Industry, lang: Lang): Layout {
  const PAD = 36;
  const demandSlots = ind.slots.filter((s) => s.side === "demand");
  const supplySlots = ind.slots.filter((s) => s.side === "supply");
  const coreSlots = ind.slots.filter((s) => (s.side ?? "platform") === "platform");
  const rolesAt = (sid: string) => ind.roles.filter((r) => r.slot === sid);

  // center band: one row per platform slot (label inside-left, seats to the right)
  const CORE_LABELW = 132;
  const maxCoreRow = Math.max(1, ...coreSlots.map((s) => rolesAt(s.id).length));
  const bandW = CORE_LABELW + 18 + maxCoreRow * (NW + 16) + 8;
  const rowH = 86;
  const coreTop = 170; // headroom for the crowd chips + the top network arc
  const bandH = coreSlots.length * rowH + 20;

  const sideW = NW + 44;
  const demandX = PAD + sideW / 2;
  const bandX0 = PAD + sideW + 58;
  const supplyX = bandX0 + bandW + 58 + sideW / 2;
  const w = supplyX + sideW / 2 + PAD;
  const coreX0 = bandX0 + CORE_LABELW + 18;
  const entY = coreTop - 58; // crowd chip center

  const pos: Record<string, XY> = {};
  const labels: SlotLabel[] = [];

  // side columns: slot label, then that slot's seats stacked beneath
  const layColumn = (slotList: typeof ind.slots, colX: number): number => {
    let yCur = coreTop + 8;
    for (const s of slotList) {
      labels.push({ id: s.id, x: colX, y: yCur, align: "middle", label: bl(s.label, lang) });
      const rs = rolesAt(s.id);
      rs.forEach((r, k) => (pos[r.id] = { x: colX, y: yCur + 44 + k * VPITCH }));
      yCur += 44 + Math.max(1, rs.length) * VPITCH + 6;
    }
    return yCur;
  };
  const demandBot = layColumn(demandSlots, demandX);
  const supplyBot = layColumn(supplySlots, supplyX);

  // platform rows
  const rowY = (i: number) => coreTop + 16 + i * rowH + NH / 2 + 4;
  coreSlots.forEach((s, i) => {
    labels.push({ id: s.id, x: bandX0 + 12, y: rowY(i) - 15, align: "start", label: bl(s.label, lang) });
    rolesAt(s.id).forEach((r, k) => (pos[r.id] = { x: coreX0 + k * (NW + 16) + NW / 2, y: rowY(i) }));
  });

  const coreBot = coreTop + bandH;
  const bottomY = Math.max(demandBot, supplyBot, coreBot) + 8;
  const h = bottomY + 96; // room for the bottom network arc + caption

  const demand = ind.sidesMeta?.demand;
  const supply = ind.sidesMeta?.supply;
  const fulfillIdx = Math.max(0, coreSlots.findIndex((s) => s.id.includes("fulfill")));

  const Deco = ({ focus }: { focus: string | null }) => {
    void focus;
    const chipW = 150;
    const chipH = 44;
    return (
      <g>
        {/* the platform band — the thing in the middle both sides pass through */}
        <rect className="mv-zone" x={bandX0 - 8} y={coreTop} width={bandW + 16} height={bandH} rx={14} />
        <text className="mv-zone-cap" x={bandX0 + (bandW + 16) / 2 - 8} y={coreTop - 10} textAnchor="middle">
          {tr(lang, "axm_platform")}
          {ind.keystone ? lang === "zh" ? `（${bl(ind.keystone, lang)}）` : ` (${bl(ind.keystone, lang)})` : ""}
        </text>
        {/* the two external crowds — not employees, the people being matched */}
        {[
          { x: demandX, t: demand ? bl(demand, lang) : tr(lang, "axm_demand_side") },
          { x: supplyX, t: supply ? bl(supply, lang) : tr(lang, "axm_supply_side") },
        ].map((c, i) => (
          <g key={i}>
            <rect className="mv-entity" x={c.x - chipW / 2} y={entY - chipH / 2} width={chipW} height={chipH} rx={22} />
            <text className="mv-entity-t" x={c.x} y={entY + 4} textAnchor="middle">{c.t}</text>
          </g>
        ))}
        {/* order in / supply in / delivery back out */}
        <path className="mv-flow" markerEnd="url(#mv-arrow)" d={`M${demandX + sideW / 2 - 24},${rowY(0)} L${bandX0 - 12},${rowY(0)}`} />
        <text className="mv-axis-cap" x={(demandX + sideW / 2 + bandX0) / 2 - 16} y={rowY(0) - 8} textAnchor="middle">
          {tr(lang, "axm_orders")}
        </text>
        <path className="mv-flow" markerEnd="url(#mv-arrow)" d={`M${supplyX - sideW / 2 + 24},${rowY(0)} L${bandX0 + bandW + 12},${rowY(0)}`} />
        <text className="mv-axis-cap" x={(supplyX - sideW / 2 + bandX0 + bandW) / 2 + 16} y={rowY(0) - 8} textAnchor="middle">
          {tr(lang, "axm_supply_list")}
        </text>
        <path className="mv-flow" markerEnd="url(#mv-arrow)" d={`M${bandX0 - 12},${rowY(fulfillIdx)} L${demandX + sideW / 2 - 24},${rowY(fulfillIdx)}`} />
        <text className="mv-axis-cap" x={(demandX + sideW / 2 + bandX0) / 2 - 16} y={rowY(fulfillIdx) - 8} textAnchor="middle">
          {tr(lang, "axm_delivered")}
        </text>
        {/* cross-side network effects — the signature of a two-sided market */}
        <path className="mv-loop" markerEnd="url(#mv-arrow-loop)" d={curve({ x: supplyX, y: entY - chipH / 2 - 6 }, { x: demandX, y: entY - chipH / 2 - 6 }, -52)} />
        <text className="mv-loop-cap" x={(demandX + supplyX) / 2} y={entY - chipH / 2 - 64} textAnchor="middle">
          {tr(lang, "axm_loop_supply")}
        </text>
        <path className="mv-loop" markerEnd="url(#mv-arrow-loop)" d={curve({ x: demandX, y: bottomY + 10 }, { x: supplyX, y: bottomY + 10 }, -52)} />
        <text className="mv-loop-cap" x={(demandX + supplyX) / 2} y={bottomY + 84} textAnchor="middle">
          {tr(lang, "axm_loop_orders")}
        </text>
      </g>
    );
  };
  return { w, h, pos, labels, Deco };
}

/* ============================================================================
   PHONE PORTRAIT — the topology is re-composed, never merely scaled down.

   Every mobile board uses the same readable two-column rhythm, then preserves
   the industry's own structural signature: a vertical value chain, converging
   production lanes, stacked layers, a narrowing funnel, a service spine, a
   flywheel, or a two-sided platform. Long maps scroll in the reading direction;
   short maps open as a complete composition.
   ============================================================================ */
const PM_W = 340;
const PM_PAD = 14;
/* The mobile board is a real 4pt/8pt composition, not a scaled desktop grid.
   Every two-column role row keeps 12px against its structural plane and 8px
   between sibling cards. The previous 150px cards mathematically extended 2px
   beyond a 312px stage plane, which is why the sports map visibly touched and
   crossed the right border even though node-to-node overlap tests passed. */
const PM_FRAME_INSET = 12;
const PM_NODE_W = 140;
const PM_NODE_H = 64;
const PM_ROW = 76;
const PM_FRAME_X = PM_PAD;
const PM_FRAME_W = PM_W - PM_PAD * 2;
const PM_COL_X = [
  PM_FRAME_X + PM_FRAME_INSET + PM_NODE_W / 2,
  PM_W - PM_FRAME_X - PM_FRAME_INSET - PM_NODE_W / 2,
] as const;

interface PortraitSection {
  id: string;
  top: number;
  bottom: number;
  mid: number;
}

function placePortraitGrid(roles: AtlasRole[], top: number, pos: Record<string, XY>): number {
  if (!roles.length) return top;
  const rows = Math.ceil(roles.length / 2);
  roles.forEach((role, index) => {
    const row = Math.floor(index / 2);
    const alone = index === roles.length - 1 && roles.length % 2 === 1;
    pos[role.id] = {
      x: alone ? PM_W / 2 : PM_COL_X[index % 2],
      y: top + PM_NODE_H / 2 + row * PM_ROW,
    };
  });
  return top + PM_NODE_H + (rows - 1) * PM_ROW;
}

function portraitLoop(
  ind: Industry,
  sectionById: Record<string, PortraitSection>,
  lang: Lang,
): JSX.Element | null {
  if (!ind.loop) return null;
  const from = sectionById[ind.loop.from];
  const to = sectionById[ind.loop.to];
  if (!from || !to) return null;
  const startY = from.mid;
  const endY = to.mid;
  const x = 9;
  const hook = 18;
  const d = `M${hook},${startY} C${x},${startY} ${x},${endY} ${hook},${endY}`;
  const cy = (startY + endY) / 2;
  return (
    <>
      <path className="mv-loop" markerEnd="url(#mv-arrow-loop)" d={d} />
      <text className="mv-loop-cap" x={x + 2} y={cy} textAnchor="middle" transform={`rotate(-90 ${x + 2},${cy})`}>
        {bl(ind.loop.label, lang)}
      </text>
    </>
  );
}

function layoutChainPortrait(ind: Industry, lang: Lang): Layout {
  const pos: Record<string, XY> = {};
  const labels: SlotLabel[] = [];
  const sections: PortraitSection[] = [];
  let y = 18;

  ind.slots.forEach((slot, index) => {
    const top = y;
    const roles = ind.roles.filter((role) => role.slot === slot.id && !role.support);
    const support = ind.roles.filter((role) => role.slot === slot.id && role.support);
    const stageRoles = [...roles, ...support];
    const compact = stageRoles.length === 1;
    labels.push({
      id: slot.id,
      x: 28,
      y: top + (compact ? 25 : 4),
      align: "start",
      num: String(index + 1).padStart(2, "0"),
      label: bl(slot.label, lang),
    });
    let bottom: number;
    if (compact) {
      pos[stageRoles[0].id] = { x: PM_COL_X[1], y: top + 42 };
      bottom = top + 84;
    } else {
      let cursor = placePortraitGrid(roles, top + 44, pos);
      if (support.length) cursor = placePortraitGrid(support, cursor + 8, pos);
      bottom = Math.max(top + 104, cursor + 10);
    }
    sections.push({ id: slot.id, top, bottom, mid: (top + bottom) / 2 });
    y = bottom + 16;
  });

  const sectionById = Object.fromEntries(sections.map((section) => [section.id, section]));
  const h = y + 18;
  const Deco = ({ focus }: { focus: string | null }) => {
    void focus;
    return (
      <g>
        {sections.map((section, index) => (
          <g key={section.id}>
            <rect
              className={`mv-mobile-section mv-mobile-section-${index % 2}`}
              x={PM_FRAME_X}
              y={section.top}
              width={PM_FRAME_W}
              height={section.bottom - section.top}
              rx={14}
            />
            <rect
              className="mv-vbar"
              x={PM_W - 25 - (ind.chainMode === "attrition" ? ind.slots.length - index : index + 1) * 3}
              y={section.top + 16}
              width={(ind.chainMode === "attrition" ? ind.slots.length - index : index + 1) * 3}
              height={4}
              rx={2}
            />
            {index < sections.length - 1 && (
              <path
                className="mv-flow"
                markerEnd="url(#mv-arrow)"
                d={`M${PM_W / 2},${section.bottom + 3} L${PM_W / 2},${sections[index + 1].top - 5}`}
              />
            )}
          </g>
        ))}
        {portraitLoop(ind, sectionById, lang)}
      </g>
    );
  };
  return { w: PM_W, h, pos, labels, nodeW: PM_NODE_W, nodeH: PM_NODE_H, Deco };
}

function layoutHubPortrait(ind: Industry, lang: Lang): Layout {
  const pos: Record<string, XY> = {};
  const labels: SlotLabel[] = [];
  const sections: PortraitSection[] = [];
  const hubId = ind.hub;
  const isBack = (role: AtlasRole) => role.support && role.band === "back" && role.id !== hubId;
  const backRoles = ind.roles.filter(isBack);
  let y = 18;

  ind.slots.forEach((slot) => {
    const top = y;
    const main = ind.roles.filter(
      (role) => role.slot === slot.id && role.id !== hubId && !role.support,
    );
    const branches = ind.roles.filter(
      (role) => role.slot === slot.id && role.id !== hubId && role.support && role.band !== "back",
    );
    labels.push({ id: slot.id, x: 34, y: top + 5, align: "start", label: bl(slot.label, lang) });
    let cursor = placePortraitGrid(main, top + 44, pos);
    if (branches.length) cursor = placePortraitGrid(branches, cursor + 8, pos);
    const bottom = Math.max(top + 112, cursor + 10);
    sections.push({ id: slot.id, top, bottom, mid: (top + bottom) / 2 });
    y = bottom + 18;
  });

  let backTop: number | null = null;
  if (backRoles.length) {
    backTop = y;
    labels.push({ id: "portrait-back", x: 34, y: y + 4, align: "start", label: tr(lang, "axm_support_lane"), muted: true });
    y = placePortraitGrid(backRoles, y + 42, pos) + 16;
  }
  const hubRole = hubId ? ind.roles.find((role) => role.id === hubId) : undefined;
  const hubY = hubRole ? y + PM_NODE_H / 2 + 8 : y;
  if (hubRole) {
    pos[hubRole.id] = { x: PM_W / 2, y: hubY };
    y = hubY + PM_NODE_H / 2 + 20;
  }

  const sectionById = Object.fromEntries(sections.map((section) => [section.id, section]));
  const Deco = ({ focus }: { focus: string | null }) => {
    void focus;
    const spineX = 21;
    return (
      <g>
        {sections.length > 0 && (
          <path
            className="mv-spine"
            markerEnd="url(#mv-arrow)"
            d={`M${spineX},${sections[0].mid} L${spineX},${sections[sections.length - 1].mid}`}
          />
        )}
        {sections.map((section, index) => (
          <g key={section.id}>
            <rect
              className={`mv-mobile-section mv-mobile-section-${index % 2}`}
              x={PM_FRAME_X}
              y={section.top}
              width={PM_FRAME_W}
              height={section.bottom - section.top}
              rx={14}
            />
            <circle className="mv-ringdot" cx={spineX} cy={section.mid} r={4} />
            <line className="mv-branch" x1={spineX + 4} y1={section.mid} x2={42} y2={section.mid} />
          </g>
        ))}
        {backTop != null && (
          <rect className="mv-mobile-support-zone" x={PM_FRAME_X} y={backTop} width={PM_FRAME_W} height={Math.max(78, (hubY || y) - backTop - 4)} rx={14} />
        )}
        {hubRole && sections.length > 0 && (
          <path className="mv-spoke" d={`M${PM_W / 2},${hubY - PM_NODE_H / 2 - 4} L${spineX},${sections[sections.length - 1].mid + 4}`} />
        )}
        {portraitLoop(ind, sectionById, lang)}
      </g>
    );
  };
  return { w: PM_W, h: y + 12, pos, labels, nodeW: PM_NODE_W, nodeH: PM_NODE_H, Deco };
}

function layoutFunnelPortrait(ind: Industry, lang: Lang): Layout {
  const pos: Record<string, XY> = {};
  const labels: SlotLabel[] = [];
  const sections: PortraitSection[] = [];
  const tierOrder: Record<string, number> = { senior: 0, mid: 1, junior: 2 };
  let y = 22;

  ind.slots.forEach((slot, index) => {
    const top = y;
    const roles = ind.roles
      .filter((role) => role.slot === slot.id && !role.support)
      .sort((a, b) => (tierOrder[a.tier ?? "mid"] ?? 1) - (tierOrder[b.tier ?? "mid"] ?? 1));
    labels.push({
      id: slot.id,
      x: 30,
      y: top + 4,
      align: "start",
      num: String(index + 1).padStart(2, "0"),
      label: bl(slot.label, lang),
    });
    const cursor = placePortraitGrid(roles, top + 46, pos);
    const bottom = Math.max(top + 112, cursor + 10);
    sections.push({ id: slot.id, top, bottom, mid: (top + bottom) / 2 });
    y = bottom + 12;
  });

  const mainBottom = y - 12;
  const support = ind.roles.filter((role) => role.support);
  let supportTop: number | null = null;
  if (support.length) {
    supportTop = y + 8;
    labels.push({ id: "portrait-support", x: 30, y: supportTop + 4, align: "start", label: tr(lang, "axm_support_lane"), muted: true });
    y = placePortraitGrid(support, supportTop + 42, pos) + 16;
  }
  const h = y + 22;
  const sectionById = Object.fromEntries(sections.map((section) => [section.id, section]));
  const Deco = ({ focus }: { focus: string | null }) => {
    void focus;
    const topY = sections[0]?.top ?? 20;
    return (
      <g>
        <path
          className="mv-funnel"
          d={`M${PM_PAD},${topY} L${PM_W - PM_PAD},${topY} L${PM_W - 54},${mainBottom} L54,${mainBottom} Z`}
        />
        {sections.slice(1).map((section) => (
          <line key={section.id} className="mv-grid" x1={30} y1={section.top - 6} x2={PM_W - 30} y2={section.top - 6} />
        ))}
        <path className="mv-axis-up" markerEnd="url(#mv-arrow-accent)" d={`M${PM_W - 10},${mainBottom - 12} L${PM_W - 10},${topY + 18}`} />
        <text className="mv-axis-cap mv-axis-cap-up" x={PM_W - 2} y={(topY + mainBottom) / 2} transform={`rotate(90 ${PM_W - 2},${(topY + mainBottom) / 2})`}>
          {ind.leverNote ? bl(ind.leverNote, lang) : tr(lang, "axm_lever_default")}
        </text>
        {supportTop != null && (
          <rect className="mv-mobile-support-zone" x={PM_FRAME_X} y={supportTop} width={PM_FRAME_W} height={h - supportTop - 12} rx={14} />
        )}
        {portraitLoop(ind, sectionById, lang)}
      </g>
    );
  };
  return { w: PM_W, h, pos, labels, nodeW: PM_NODE_W, nodeH: PM_NODE_H, Deco };
}

function layoutPipelinePortrait(ind: Industry, lang: Lang): Layout {
  const pos: Record<string, XY> = {};
  const labels: SlotLabel[] = [];
  const hubId = ind.hub;
  const hubRole = hubId ? ind.roles.find((role) => role.id === hubId) : undefined;
  const rolesAt = (slotId: string) => ind.roles.filter((role) => role.slot === slotId && role.id !== hubId);
  const lanes = ind.slots.filter((slot) => slot.id !== "build" && slot.id !== "qa" && rolesAt(slot.id).length > 0);
  const sections: PortraitSection[] = [];
  let y = 18;
  if (hubRole) {
    pos[hubRole.id] = { x: PM_W / 2, y: y + PM_NODE_H / 2 };
    y += PM_NODE_H + 30;
  }

  lanes.forEach((slot) => {
    const top = y;
    labels.push({ id: slot.id, x: 30, y: top + 4, align: "start", label: bl(slot.label, lang), muted: true });
    const cursor = placePortraitGrid(rolesAt(slot.id), top + 42, pos);
    const bottom = Math.max(top + 110, cursor + 10);
    sections.push({ id: slot.id, top, bottom, mid: (top + bottom) / 2 });
    y = bottom + 16;
  });

  const buildSlot = ind.slots.find((slot) => slot.id === "build");
  const buildRoles = rolesAt("build");
  const buildTop = y + 4;
  if (buildSlot) labels.push({ id: buildSlot.id, x: 30, y: buildTop + 4, align: "start", label: bl(buildSlot.label, lang) });
  y = placePortraitGrid(buildRoles, buildTop + 42, pos);
  const keystoneY = y + 30;
  y = keystoneY + 42;

  const qaSlot = ind.slots.find((slot) => slot.id === "qa");
  const qaRoles = rolesAt("qa");
  let qaTop: number | null = null;
  if (qaRoles.length) {
    qaTop = y + 8;
    if (qaSlot) labels.push({ id: qaSlot.id, x: 30, y: qaTop + 4, align: "start", label: bl(qaSlot.label, lang) });
    y = placePortraitGrid(qaRoles, qaTop + 42, pos) + 18;
  }

  const h = y + 20;
  const Deco = ({ focus }: { focus: string | null }) => {
    void focus;
    const mergeRailX = PM_W - 14;
    return (
      <g>
        {hubRole && sections.length > 0 && (
          <path className="mv-conductor" d={`M${PM_W / 2},${18 + PM_NODE_H + 4} L${PM_W / 2},${sections[0].top - 5}`} />
        )}
        {sections.map((section, index) => (
          <g key={section.id}>
            <rect className={`mv-mobile-lane mv-mobile-section-${index % 2}`} x={PM_FRAME_X} y={section.top} width={PM_FRAME_W} height={section.bottom - section.top} rx={14} />
            <path className="mv-merge" d={`M${PM_W - 38},${section.mid} L${mergeRailX},${section.mid} L${mergeRailX},${keystoneY}`} />
          </g>
        ))}
        <path className="mv-flow" markerEnd="url(#mv-arrow)" d={`M${mergeRailX},${keystoneY} L${PM_W / 2 + 68},${keystoneY}`} />
        <rect className="mv-keystone" x={PM_W / 2 - 66} y={keystoneY - 26} width={132} height={52} rx={14} />
        <text className="mv-build-cap" x={PM_W / 2} y={keystoneY + 4} textAnchor="middle">
          {ind.keystone ? bl(ind.keystone, lang) : buildSlot ? bl(buildSlot.label, lang) : ""}
        </text>
        {qaTop != null && (
          <>
            <path className="mv-flow" markerEnd="url(#mv-arrow)" d={`M${PM_W / 2},${keystoneY + 28} L${PM_W / 2},${qaTop + 28}`} />
            <path
              className="mv-loop"
              markerEnd="url(#mv-arrow-loop)"
              d={`M${PM_PAD + 8},${qaTop + 52} C2,${qaTop + 52} 2,${sections[0]?.mid ?? qaTop} ${PM_PAD + 8},${sections[0]?.mid ?? qaTop}`}
            />
            <text className="mv-loop-cap" x={10} y={(qaTop + (sections[0]?.mid ?? qaTop)) / 2} transform={`rotate(-90 10,${(qaTop + (sections[0]?.mid ?? qaTop)) / 2})`} textAnchor="middle">
              {qaSlot ? `${bl(qaSlot.label, lang)}${tr(lang, "axm_rework")}` : tr(lang, "axm_rework")}
            </text>
          </>
        )}
      </g>
    );
  };
  return { w: PM_W, h, pos, labels, nodeW: PM_NODE_W, nodeH: PM_NODE_H, Deco };
}

function layoutStackPortrait(ind: Industry, lang: Lang): Layout {
  const pos: Record<string, XY> = {};
  const labels: SlotLabel[] = [];
  const sections: PortraitSection[] = [];
  const layers = [...ind.slots].reverse();
  let y = 18;
  layers.forEach((slot) => {
    const top = y;
    labels.push({ id: slot.id, x: 32, y: top + 5, align: "start", label: bl(slot.label, lang) });
    const cursor = placePortraitGrid(ind.roles.filter((role) => role.slot === slot.id), top + 44, pos);
    const bottom = Math.max(top + 112, cursor + 10);
    sections.push({ id: slot.id, top, bottom, mid: (top + bottom) / 2 });
    y = bottom + 10;
  });
  const h = y + 18;
  const Deco = ({ focus }: { focus: string | null }) => {
    void focus;
    return (
      <g>
        {sections.map((section, index) => (
          <rect
            key={section.id}
            className={`mv-band mv-band-${index % 2}`}
            x={PM_FRAME_X}
            y={section.top}
            width={PM_FRAME_W}
            height={section.bottom - section.top}
            rx={14}
          />
        ))}
        <path className="mv-axis-up" markerEnd="url(#mv-arrow-accent)" d={`M${PM_W - 8},${h - 24} L${PM_W - 8},${30}`} />
        <path className="mv-axis-down" markerEnd="url(#mv-arrow)" d={`M8,${30} L8,${h - 24}`} />
      </g>
    );
  };
  return { w: PM_W, h, pos, labels, nodeW: PM_NODE_W, nodeH: PM_NODE_H, Deco };
}

function layoutPlatformPortrait(ind: Industry, lang: Lang): Layout {
  const pos: Record<string, XY> = {};
  const labels: SlotLabel[] = [];
  const demandSlots = ind.slots.filter((slot) => slot.side === "demand");
  const supplySlots = ind.slots.filter((slot) => slot.side === "supply");
  const coreSlots = ind.slots.filter((slot) => (slot.side ?? "platform") === "platform");
  const rolesAt = (slotId: string) => ind.roles.filter((role) => role.slot === slotId);
  const entityY = 40;
  let y = 84;
  const sideSections = Math.max(demandSlots.length, supplySlots.length);

  for (let index = 0; index < sideSections; index++) {
    const demand = demandSlots[index];
    const supply = supplySlots[index];
    const dRoles = demand ? rolesAt(demand.id) : [];
    const sRoles = supply ? rolesAt(supply.id) : [];
    const top = y;
    if (demand) labels.push({ id: demand.id, x: PM_COL_X[0], y: top, align: "middle", label: bl(demand.label, lang), muted: true });
    if (supply) labels.push({ id: supply.id, x: PM_COL_X[1], y: top, align: "middle", label: bl(supply.label, lang), muted: true });
    const rows = Math.max(dRoles.length, sRoles.length, 1);
    dRoles.forEach((role, row) => (pos[role.id] = { x: PM_COL_X[0], y: top + 42 + PM_NODE_H / 2 + row * PM_ROW }));
    sRoles.forEach((role, row) => (pos[role.id] = { x: PM_COL_X[1], y: top + 42 + PM_NODE_H / 2 + row * PM_ROW }));
    y = top + 42 + rows * PM_ROW + 12;
  }

  const coreTop = y + 8;
  coreSlots.forEach((slot) => {
    const top = y;
    labels.push({ id: slot.id, x: 34, y: top + 5, align: "start", label: bl(slot.label, lang) });
    y = placePortraitGrid(rolesAt(slot.id), top + 44, pos) + 10;
  });
  const coreBottom = y + 6;
  const h = coreBottom + 36;
  const demand = ind.sidesMeta?.demand;
  const supply = ind.sidesMeta?.supply;
  const Deco = ({ focus }: { focus: string | null }) => {
    void focus;
    const chipW = 144;
    return (
      <g>
        <path className="mv-loop" markerEnd="url(#mv-arrow-loop)" d={curve({ x: PM_COL_X[1], y: entityY - 24 }, { x: PM_COL_X[0], y: entityY - 24 }, -26)} />
        {[
          { x: PM_COL_X[0], text: demand ? bl(demand, lang) : tr(lang, "axm_demand_side") },
          { x: PM_COL_X[1], text: supply ? bl(supply, lang) : tr(lang, "axm_supply_side") },
        ].map((entity, index) => (
          <g key={index}>
            <rect className="mv-entity" x={entity.x - chipW / 2} y={entityY - 22} width={chipW} height={44} rx={22} />
            <text className="mv-entity-t" x={entity.x} y={entityY + 4} textAnchor="middle">{entity.text}</text>
          </g>
        ))}
        <path className="mv-flow" markerEnd="url(#mv-arrow)" d={`M${PM_COL_X[0]},${entityY + 24} L${PM_COL_X[0]},${coreTop - 8}`} />
        <path className="mv-flow" markerEnd="url(#mv-arrow)" d={`M${PM_COL_X[1]},${entityY + 24} L${PM_COL_X[1]},${coreTop - 8}`} />
        <rect className="mv-zone" x={PM_FRAME_X} y={coreTop} width={PM_FRAME_W} height={coreBottom - coreTop} rx={16} />
        <text className="mv-zone-cap" x={PM_W / 2} y={coreTop - 10} textAnchor="middle">
          {tr(lang, "axm_platform")}{ind.keystone ? `：${bl(ind.keystone, lang)}` : ""}
        </text>
        <path className="mv-loop" markerEnd="url(#mv-arrow-loop)" d={curve({ x: PM_COL_X[0], y: coreBottom + 12 }, { x: PM_COL_X[1], y: coreBottom + 12 }, -24)} />
      </g>
    );
  };
  return { w: PM_W, h, pos, labels, nodeW: PM_NODE_W, nodeH: PM_NODE_H, Deco };
}

/* A stage whose only occupants are marked `support` would render with an empty
   main slot — a hollow chevron / blank layer / gap on the spine (the accounting
   chain's 复核审定 was the tell). Promote those sole-occupant support roles to
   the main spine so no stage sits hollow. build/qa are pipeline-special and left
   alone. This is layout-only; edge/overview filtering still reads the original. */
function fillHollowStages(ind: Industry): Industry {
  const bySlot: Record<string, AtlasRole[]> = {};
  for (const r of ind.roles) (bySlot[r.slot] ??= []).push(r);
  let changed = false;
  const roles = ind.roles.map((r) => {
    if (!r.support || r.slot === "build" || r.slot === "qa") return r;
    if (bySlot[r.slot].every((s) => s.support)) { changed = true; return { ...r, support: false }; }
    return r;
  });
  return changed ? { ...ind, roles } : ind;
}

export function layoutFor(ind0: Industry, lang: Lang, phonePortrait = false, narrowPortrait = false): Layout {
  const ind = fillHollowStages(ind0);
  let L: Layout;
  if (phonePortrait && ind.archetype !== "flywheel") {
    switch (ind.archetype) {
      case "chain": L = layoutChainPortrait(ind, lang); break;
      case "hub": L = layoutHubPortrait(ind, lang); break;
      case "funnel": L = layoutFunnelPortrait(ind, lang); break;
      case "pipeline": L = layoutPipelinePortrait(ind, lang); break;
      case "stack": L = layoutStackPortrait(ind, lang); break;
      case "platform": L = layoutPlatformPortrait(ind, lang); break;
      default: L = layoutChainPortrait(ind, lang);
    }
  } else {
    switch (ind.archetype) {
      case "chain": L = layoutChain(ind, lang); break;
      case "hub": L = layoutHub(ind, lang); break;
      case "funnel": L = layoutFunnel(ind, lang); break;
      case "pipeline": L = layoutPipeline(ind, lang); break;
      case "stack": L = layoutStack(ind, lang); break;
      case "flywheel": L = layoutFlywheel(ind, lang, phonePortrait, narrowPortrait); break;
      case "platform": L = layoutPlatform(ind, lang); break;
      default: L = layoutChain(ind, lang);
    }
  }
  /* Desktop layouts still need the legacy safety net for irregular source
     data. Phone portrait layouts do not: each archetype already owns an exact
     row/column rhythm. Running the desktop resolver afterwards used NW/NH and
     pushed alternating phone columns downward, while the stage planes stayed
     fixed — the visible cross-frame staircase reported on production maps. */
  if (!phonePortrait && ind.archetype !== "flywheel") resolveOverlaps(L.pos);
  /* The flywheel already derives a tight, symmetric board from every role-card
     edge plus authored padding. Running the generic one-sided expansion again
     added invisible space only to the right and bottom, which moved the default
     optical centre on viewports where the whole board fit without scrolling. */
  return phonePortrait || ind.archetype === "flywheel" ? L : bboxExpand(L);
}

/* ============================================================================
   Shared atoms
   ============================================================================ */

function cubicAt(t: number, p0: XY, p1: XY, p2: XY, p3: XY): XY {
  const u = 1 - t;
  const w0 = u * u * u, w1 = 3 * u * u * t, w2 = 3 * u * t * t, w3 = t * t * t;
  return {
    x: w0 * p0.x + w1 * p1.x + w2 * p2.x + w3 * p3.x,
    y: w0 * p0.y + w1 * p1.y + w2 * p2.y + w3 * p3.y,
  };
}
/* card-edge anchors: leave/enter horizontally when the hop is横向, else vertically */
function edgeAnchors(a: XY, z: XY, nodeW = NW, nodeH = NH): { s: XY; t: XY; axis: "h" | "v" } {
  const dx = z.x - a.x;
  const dy = z.y - a.y;
  if (Math.abs(dx) >= Math.abs(dy) || Math.abs(dx) > nodeW * 0.75) {
    const dir = dx >= 0 ? 1 : -1;
    return {
      s: { x: a.x + dir * (nodeW / 2), y: a.y },
      t: { x: z.x - dir * (nodeW / 2 + 4), y: z.y },
      axis: "h",
    };
  }
  const dir = dy >= 0 ? 1 : -1;
  return {
    s: { x: a.x, y: a.y + dir * (nodeH / 2) },
    t: { x: z.x, y: z.y - dir * (nodeH / 2 + 4) },
    axis: "v",
  };
}
/* full geometry for one handoff: path d + the point where the evidence popover sits */
export function edgeGeo(a: XY, z: XY, loop?: boolean, nodeW = NW, nodeH = NH): { d: string; mid: XY } {
  if (loop) {
    if (Math.abs(z.y - a.y) > Math.abs(z.x - a.x)) {
      const dir = z.y >= a.y ? 1 : -1;
      const s = { x: a.x - nodeW / 2, y: a.y + dir * 4 };
      const t = { x: z.x - nodeW / 2 - 4, y: z.y - dir * 4 };
      const reach = Math.min(110, 58 + Math.abs(t.y - s.y) * 0.08);
      const rimX = Math.min(s.x, t.x) - reach;
      const c1 = { x: rimX, y: s.y + dir * Math.max(32, Math.abs(t.y - s.y) * 0.2) };
      const c2 = { x: rimX, y: t.y - dir * Math.max(32, Math.abs(t.y - s.y) * 0.2) };
      return { d: `M${s.x},${s.y} C${c1.x},${c1.y} ${c2.x},${c2.y} ${t.x},${t.y}`, mid: cubicAt(0.5, s, c1, c2, t) };
    }
    // return edges arc OVER the crowd through a clear corridor, shoulder to shoulder
    const dir = z.x < a.x ? -1 : 1;
    const s = { x: a.x, y: a.y - nodeH / 2 };
    const t = { x: z.x, y: z.y - nodeH / 2 - 4 };
    const span = Math.abs(t.x - s.x);
    const rise = Math.min(220, 90 + span * 0.14);
    const apexY = Math.min(s.y, t.y) - rise;
    const c1 = { x: s.x + dir * Math.max(40, span * 0.18), y: apexY };
    const c2 = { x: t.x - dir * Math.max(40, span * 0.18), y: apexY };
    return { d: `M${s.x},${s.y} C${c1.x},${c1.y} ${c2.x},${c2.y} ${t.x},${t.y}`, mid: cubicAt(0.5, s, c1, c2, t) };
  }
  const dxRaw = z.x - a.x;
  const dyRaw = z.y - a.y;
  // both spans large → an S-curve would cut a long diagonal across the field.
  // Route it as an ORTHOGONAL elbow instead: leave horizontally, run the
  // corridor, round the corner, drop vertically into the target's top/bottom
  // edge. (医疗这类"主通路 ↔ 悬挂带"的邻段交接就该这么走。)
  if (Math.abs(dxRaw) > nodeW * 0.9 && Math.abs(dyRaw) > nodeH * 2) {
    const dirx = dxRaw >= 0 ? 1 : -1;
    const diry = dyRaw >= 0 ? 1 : -1;
    const s = { x: a.x + dirx * (nodeW / 2), y: a.y };
    const t = { x: z.x, y: z.y - diry * (nodeH / 2 + 4) };
    const r = Math.min(16, Math.abs(t.x - s.x) / 2, Math.abs(t.y - s.y) / 2);
    const d =
      `M${s.x},${s.y} L${t.x - dirx * r},${s.y}` +
      ` Q${t.x},${s.y} ${t.x},${s.y + diry * r}` +
      ` L${t.x},${t.y}`;
    return { d, mid: { x: (s.x + t.x - dirx * r) / 2, y: s.y } };
  }
  const { s, t, axis } = edgeAnchors(a, z, nodeW, nodeH);
  if (axis === "h") {
    const dir = t.x >= s.x ? 1 : -1;
    const k = Math.max(26, Math.min(88, Math.abs(t.x - s.x) * 0.45));
    const c1 = { x: s.x + dir * k, y: s.y };
    const c2 = { x: t.x - dir * k, y: t.y };
    return { d: `M${s.x},${s.y} C${c1.x},${c1.y} ${c2.x},${c2.y} ${t.x},${t.y}`, mid: cubicAt(0.5, s, c1, c2, t) };
  }
  const dir = t.y >= s.y ? 1 : -1;
  const k = Math.max(22, Math.min(70, Math.abs(t.y - s.y) * 0.45));
  const c1 = { x: s.x, y: s.y + dir * k };
  const c2 = { x: t.x, y: t.y - dir * k };
  return { d: `M${s.x},${s.y} C${c1.x},${c1.y} ${c2.x},${c2.y} ${t.x},${t.y}`, mid: cubicAt(0.5, s, c1, c2, t) };
}

/* every visible edge carries a fat invisible hit path: hover lights the line,
   click opens the evidence popover (需求基线：每条边存出处、点得开看依据)
   grade: "main" = 主径（相邻环节的顺流交接），"cross" = 跨线协作 —— 默认压得
   更淡，悬停/选中才满强度，总览一眼先读出骨架。loop 边用信号绿走外围高拱。 */

export function isDerived(src: string): boolean {
  return src === "SCOR" || src === "APQC" || src === "SIPOC" || src === "manual";
}

/* who is lit when a role is focused: itself + direct handoff neighbours */
export function lineageOf(ind: Industry, id: string | null): Set<string> {
  const set = new Set<string>();
  if (!id) return set;
  set.add(id);
  for (const e of ind.handoffs) {
    if (e.from === id) set.add(e.to);
    if (e.to === id) set.add(e.from);
  }
  return set;
}

/* ============================================================================
   OperatingMap — fit-to-width host that composes the layout
   ============================================================================ */
