import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ArrowUpRight, ArrowLeft, ChevronRight, Maximize2, Sparkles, Flame } from "lucide-react";
import { useLang, type Lang } from "../i18n";
import { fnv1a32 } from "../lib/hash";
import {
  INDUSTRY_BY_ID,
  ARCHETYPE_META,
  FRAME_LABEL,
  type Industry,
  type Archetype,
  type AtlasRole,
  type AtlasHandoff,
  type Conf,
} from "../data/atlas";
import { roleInterview } from "../data/atlas-interview";
import { Button, Hint } from "../components/primitives";
import { useApp } from "../components/shell/app-context";
import { runInChat } from "../lib/run-in-chat";
import { OperatingMap } from "./atlas-map";
import { RoleAvatar } from "../lib/role-avatar";
import type { FlatCatRole } from "../data/roles";

/* ============================================================================
   Atlas · 运转图透视镜 (Flow lens)
   ----------------------------------------------------------------------------
   同一份岗位图谱的另一种看法：一个行业「怎么运转」。它不是独立的一屏 —— 它嵌在
   岗位图谱 (atlas-explore) 的内容区里，跟着当前行业走（catalog 行业 → mapId →
   atlas.ts 运转图）。「目录」看有哪些岗位，「运转图」看这些岗位怎么把活儿交给
   彼此。两个视图共享同一个行业上下文与同一套「工卡 peek → 全屏」详情交互。
   选中的席位由父级 (atlas-explore) 托管 —— 它统一出右栏，两个视图共用一个 peek。
   （RoleBadge / AtlasRoleRail / FlowLens 均由 atlas-explore 消费。）
   ============================================================================ */

/* whether a catalog industry has an operating map to flip to */
export function hasFlow(mapId?: string): mapId is string {
  return !!mapId && !!INDUSTRY_BY_ID[mapId];
}

/* ---- archetype glyph — a tiny shape motif, so the structure reads without a
   confusing number. One per value-configuration. ------------------------------ */
export function ArchetypeGlyph({ archetype, className }: { archetype: Archetype; className?: string }) {
  const p = { className, width: 20, height: 20, viewBox: "0 0 20 20", fill: "none", "aria-hidden": true } as const;
  const s = { stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, fill: "none" };
  switch (archetype) {
    case "chain":
      return (<svg {...p}><path d="M2 10h13" {...s} /><path d="M12 6l4 4-4 4" {...s} /></svg>);
    case "pipeline":
      return (<svg {...p}><path d="M2 4h6M2 10h6M2 16h6" {...s} /><path d="M8 4c5 0 3 6 8 6-5 0-3 6-8 6" {...s} /></svg>);
    case "stack":
      return (<svg {...p}><rect x="3" y="4" width="14" height="3.2" rx="1" {...s} /><rect x="3" y="8.4" width="14" height="3.2" rx="1" {...s} /><rect x="3" y="12.8" width="14" height="3.2" rx="1" {...s} /></svg>);
    case "funnel":
      return (<svg {...p}><path d="M3 4h14l-5 6v6l-4-2v-4L3 4z" {...s} /></svg>);
    case "hub":
      return (<svg {...p}><circle cx="10" cy="10" r="2.4" {...s} /><path d="M10 7.6V3M10 12.4V17M12.4 10H17M7.6 10H3" {...s} /></svg>);
    case "flywheel":
      return (<svg {...p}><path d="M15.5 7A6 6 0 1 0 16 12" {...s} /><path d="M16 4v3.4h-3.4" {...s} /></svg>);
    case "platform":
      return (<svg {...p}><circle cx="4.2" cy="10" r="2.4" {...s} /><circle cx="15.8" cy="10" r="2.4" {...s} /><rect x="7.8" y="6.6" width="4.4" height="6.8" rx="1.2" {...s} /></svg>);
  }
}

/* 岗位上的两个标记。原来是写着「热门」「新兴」两个字的文字胶囊：字挤在岗位名旁边，名字
   长一点的卡会把胶囊挤到第二行，那张卡就比同行的其他卡高出一截，整片网格看着参差。

   换成两枚十二像素的线性图标，不带边框不带底色，占的宽度只有原来三分之一，标题行不会
   再换行。含义没丢：鼠标停上去有提示，读屏软件读得到藏在里面的那两个字。 */
export function RoleMark({ kind }: { kind: "hot" | "emerging" }) {
  const { t } = useLang();
  const label = t(kind === "hot" ? "atlas_hot" : "atlas_new");
  return (
    <Hint label={label}>
      <span className="axp-rc-mk">
        {kind === "hot" ? <Flame size={12} /> : <Sparkles size={12} />}
        <span className="sr-only">{label}</span>
      </span>
    </Hint>
  );
}

/* ---- the flow lens itself: ribbon + operating map for the current industry.
   Controlled: the selected seat lives in the parent (atlas-explore), which owns
   the shared right-rail peek. ------------------------------------------------- */
export function FlowLens({
  mapId,
  selId,
  onSelect,
}: {
  mapId: string;
  selId: string | null;
  onSelect: (id: string | null) => void;
}) {
  const { t, lang } = useLang();
  const industry = INDUSTRY_BY_ID[mapId];
  const [hoverId, setHoverId] = useState<string | null>(null);

  useEffect(() => {
    setHoverId(null);
  }, [mapId]);

  if (!industry) return null;
  const meta = ARCHETYPE_META[industry.archetype];

  return (
    <div className="axp-flow">
      {/* honest coverage header — the flow is a curated value chain; every role
          still lives here, grouped by stage (click a seat to see its stage roster) */}
      <div className="axp-flow-head">
        <span className="axp-flow-arc"><ArchetypeGlyph archetype={industry.archetype} /> {(industry.archetypeLabel ?? meta.label)[lang]}</span>
        {industry.scope && <ScopeChip scope={industry.scope} lang={lang} />}
        <span className="axp-flow-tag">{industry.tagline[lang]}</span>
        {/* count what the BOARD shows (its seats), not the catalog's role count —
            the two differ and "6 个岗位" over a 13-card map read as a bug */}
        <span className="axp-flow-count num">
          {t("axf_count", { stages: industry.slots.length, seats: industry.roles.length })}
        </span>
      </div>
      <div className="axp-flow-surface">
        <OperatingMap industry={industry} selId={selId} hoverId={hoverId} onSelect={onSelect} onHover={setHoverId} />
      </div>
      {/* archetype + edge legend as a quiet footer UNDER the map — a reading aid,
          never a band on top that covers the diagram */}
      <div className="axp-flow-legend" aria-hidden>
        <span className="al2"><span className="al2-line" /> {t("atlas_lg_solid")}</span>
        <span className="al2"><span className="al2-line is-dash" /> {t("atlas_lg_dashed")}</span>
        <span className="al2"><span className="al2-line is-thin" /><span className="al2-line is-thick" /> {t("atlas_lg_weight")}</span>
        <span className="al2"><span className="al2-dot" /> {t("atlas_lg_emerging")}</span>
        <span className="al2 al2-hint">{t("axf_lg_hint")}</span>
      </div>
      {/* 转岗通道 — 职业发展是另一条轴，按需求口径独立成栏，绝不混进运转交接 */}
      {(industry.mobility ?? []).length > 0 && (
        <div className="axp-mob-lane">
          <span className="axp-mob-lane-h">
            {t("axf_mob_lane")}
            <span className="axp-mob-lane-note">
              {t("axf_mob_note")}
            </span>
          </span>
          <div className="axp-mob-lane-items">
            {(industry.mobility ?? []).map((m, i) => {
              const f = industry.roles.find((r) => r.id === m.from);
              const g = industry.roles.find((r) => r.id === m.to);
              if (!f || !g) return null;
              return (
                <button key={i} className="axp-mob-chip" onClick={() => onSelect(m.from)} title={m.note[lang]}>
                  <span className="axp-mob-chip-f">{f.name[lang]}</span>
                  <ArrowUpRight size={12} aria-hidden />
                  <span className="axp-mob-chip-t">{g.name[lang]}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/* ---- 口径徽章：这张图画的是行业全景还是一家公司的范式 ---- */
function ScopeChip({ scope, lang }: { scope: NonNullable<Industry["scope"]>; lang: Lang }) {
  const { t } = useLang();
  const label =
    scope.kind === "industry"
      ? t("axf_scope_industry")
      : scope.kind === "company"
        ? t("axf_scope_company")
        : t("axf_scope_hybrid");
  return (
    <span className={`axp-scope is-${scope.kind}`} title={scope.note[lang]}>
      {label}
    </span>
  );
}

/* ---- confidence dot -------------------------------------------------------- */
function ConfDot({ conf }: { conf: Conf }) {
  return <span className={`mv-conf mv-conf-${conf}`} />;
}

/* ---- the 工牌 badge — a laminate credential, clip fastened over the card top.
   Normalized props so BOTH views (catalog role & operating-map seat) render the
   exact same 工卡. ------------------------------------------------------------ */
export function RoleBadge({
  name,
  sub,
  seed,
  code,
  dept,
  soc,
  note,
}: {
  name: string;
  sub: string;
  seed: string;
  code: string;
  dept: string;
  /** 标准职业分类码（O*NET-SOC）。有码就带标签显示，光一串数字读者不知道是什么 */
  soc?: string;
  /** 没有职业码时的替代说明（新兴岗位 / 职级轨），是句话不是码，所以不走 mono */
  note?: string;
}) {
  const { t } = useLang();
  const h = fnv1a32(code);
  const bar = (i: number) => (((h >>> (i % 24)) ^ (i * 2654435761)) % 10) / 13 + 0.2;
  // TCG-style tilt: the laminate leans toward the cursor (subtle), with a glare
  // that tracks the pointer. Resets on leave. Honoured only for fine pointers +
  // no reduced-motion (guarded in CSS via the hover-capable media query).
  const cardRef = useRef<HTMLDivElement>(null);
  const onTilt = (e: ReactPointerEvent<HTMLDivElement>) => {
    const el = cardRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty("--rx", `${(-py * 9).toFixed(2)}deg`);
    el.style.setProperty("--ry", `${(px * 11).toFixed(2)}deg`);
    el.style.setProperty("--gx", `${((px + 0.5) * 100).toFixed(1)}%`);
    el.style.setProperty("--gy", `${((py + 0.5) * 100).toFixed(1)}%`);
    el.style.setProperty("--tilt", "1");
  };
  const resetTilt = () => {
    const el = cardRef.current;
    if (!el) return;
    el.style.setProperty("--rx", "0deg");
    el.style.setProperty("--ry", "0deg");
    el.style.setProperty("--tilt", "0");
  };
  return (
    <div className="rb">
      <span className="rb-loop" aria-hidden />
      <span className="rb-clip" aria-hidden>
        <span className="rb-clip-jaw" />
      </span>
      <div className="rb-card" ref={cardRef} onPointerMove={onTilt} onPointerLeave={resetTilt}>
        <span className="rb-slot" aria-hidden />
        <span className="rb-sheen" aria-hidden />
        <div className="rb-top">
          <span className="rb-brand num">GREENROOM</span>
          <span className="rb-code num">{code}</span>
        </div>
        <div className="rb-photo">
          <RoleAvatar seed={seed} size={72} className="rb-av" />
        </div>
        <div className="rb-name">{name}</div>
        {sub && <div className="rb-title num">{sub}</div>}
        <div className="rb-metaline">
          <span className="rb-dept">{dept}</span>
          {soc ? (
            <span className="rb-soc" title={t("soc_full")}>
              <span className="rb-soc-l">{t("atlas_soc")}</span>
              <span className="num tnum">{soc}</span>
            </span>
          ) : note ? (
            <span className="rb-emg">{note}</span>
          ) : null}
        </div>
        <div className="rb-barcode" aria-hidden>
          {Array.from({ length: 30 }).map((_, i) => (
            <span key={i} style={{ opacity: bar(i) }} />
          ))}
        </div>
      </div>
    </div>
  );
}

/* ---- operating-map seat detail: peek (right rail) or full (full-screen) -----
   Same content, two layouts. The peek carries an "expand to full" affordance;
   the full view is a roomy two-column takeover with a breadcrumb back. --------- */
export function AtlasRoleRail({
  industry,
  role,
  onSelect,
  onFull,
  onBack,
  variant = "rail",
  roster,
  onOpenCat,
}: {
  industry: Industry;
  role: AtlasRole;
  onSelect: (id: string) => void;
  onFull?: () => void;
  onBack?: () => void;
  variant?: "rail" | "full";
  /** every catalog role that lives at this seat's stage — the full roster, so a
      curated seat never hides the rest of the roles that work at this station */
  roster?: FlatCatRole[];
  onOpenCat?: (catRoleId: string) => void;
}) {
  const { t, lang } = useLang();
  const { setAiOpen } = useApp();
  const roleById = (id: string) => industry.roles.find((r) => r.id === id) ?? null;

  const incoming = industry.handoffs.filter((e) => e.to === role.id);
  const outgoing = industry.handoffs.filter((e) => e.from === role.id);
  const mob = (industry.mobility ?? []).filter((m) => m.from === role.id || m.to === role.id);
  const iv = roleInterview(role);

  const dept = industry.slots.find((s) => s.id === role.slot)?.label[lang] ?? "";
  const num = String(industry.roles.indexOf(role) + 1).padStart(2, "0");
  const code = `GR-${industry.id.slice(0, 3).toUpperCase()}-${num}`;

  const HandoffRow = ({ e, dir }: { e: AtlasHandoff; dir: "in" | "out" }) => {
    const otherId = dir === "in" ? e.from : e.to;
    const other = otherId === "OUT" ? null : roleById(otherId);
    return (
      <button className="atlas-ho" onClick={() => other && onSelect(other.id)} disabled={!other}>
        <span className="atlas-ho-top">
          <span className="atlas-ho-name">{other ? other.name[lang] : t("atlas_external")}</span>
          {e.loop && <span className="atlas-ho-loop">{t("atlas_loop")}</span>}
        </span>
        <span className="atlas-ho-gives">{e.gives[lang]}</span>
        <span className="atlas-ho-src">
          <ConfDot conf={e.conf} />
          <span className="atlas-ho-frame num">{(FRAME_LABEL[e.src] ?? { zh: e.src, en: e.src })[lang]}</span>
        </span>
      </button>
    );
  };

  const badge = (
    <RoleBadge
      name={role.name[lang]}
      sub={role.title}
      seed={role.title || role.name[lang]}
      code={code}
      dept={dept}
      soc={role.soc}
      note={role.soc ? undefined : t("atlas_no_soc")}
    />
  );
  const turns = <p className="atlas-rr-turns">{role.turns[lang]}</p>;
  const ivBlock = iv ? (
    <div className="rr-sec atlas-iv">
      <div className="rr-h eyebrow">{t("atlas_iv_screens")}</div>
      <p className="atlas-iv-screens">{iv.screens[lang]}</p>
      {iv.asks.length > 0 && (
        <>
          <div className="rr-h eyebrow atlas-iv-h2">{t("atlas_iv_asks")}</div>
          <ul className="atlas-iv-asks">
            {iv.asks.map((a, i) => (
              <li key={i}>{a[lang]}</li>
            ))}
          </ul>
        </>
      )}
      <div className="atlas-iv-insider">
        <span className="atlas-iv-tag">{t("atlas_iv_insider")}</span>
        <span className="atlas-iv-insider-t">{iv.insider[lang]}</span>
      </div>
      {iv.followups && iv.followups.length > 0 && (
        <>
          <div className="rr-h eyebrow atlas-iv-h2">{t("atlas_iv_followups")}</div>
          <ul className="atlas-iv-asks is-follow">
            {iv.followups.map((f, i) => (
              <li key={i}>{f[lang]}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  ) : null;
  const upstream = incoming.length > 0 ? (
    <div className="rr-sec">
      <div className="rr-h eyebrow">{t("atlas_upstream")}</div>
      <div className="atlas-ho-list">
        {incoming.map((e, i) => (
          <HandoffRow key={i} e={e} dir="in" />
        ))}
      </div>
    </div>
  ) : null;
  const downstream = outgoing.length > 0 ? (
    <div className="rr-sec">
      <div className="rr-h eyebrow">{t("atlas_downstream")}</div>
      <div className="atlas-ho-list">
        {outgoing.map((e, i) => (
          <HandoffRow key={i} e={e} dir="out" />
        ))}
      </div>
    </div>
  ) : null;
  const mobility = mob.length > 0 ? (
    <div className="rr-sec">
      <div className="rr-h eyebrow">{t("atlas_mobility")}</div>
      <p className="atlas-mob-note">{t("atlas_mobility_note")}</p>
      <div className="atlas-mob-list">
        {mob.map((m, i) => {
          const otherId = m.from === role.id ? m.to : m.from;
          const other = roleById(otherId);
          const forward = m.from === role.id;
          return (
            <button key={i} className="atlas-mob" onClick={() => other && onSelect(other.id)} disabled={!other}>
              <ArrowUpRight size={13} className={forward ? "" : "is-back"} />
              <span className="atlas-mob-name">{other ? other.name[lang] : ""}</span>
              <span className="atlas-mob-note-t">{m.note[lang]}</span>
            </button>
          );
        })}
      </div>
    </div>
  ) : null;
  const rosterBlock = roster && roster.length > 0 ? (
    <div className="rr-sec atlas-roster">
      <div className="rr-h eyebrow">
        {t("axf_stage_n", { n: roster.length })}
      </div>
      <div className="atlas-roster-list">
        {roster.map((cr) => (
          <button key={cr.id} className="atlas-roster-item" onClick={() => onOpenCat?.(cr.id)}>
            <RoleAvatar seed={cr.name.en || cr.name.zh} size={22} className="atlas-roster-av" />
            <span className="atlas-roster-txt">
              <span className="atlas-roster-n">
                {cr.name[lang]}
                {cr.hot && <RoleMark kind="hot" />}
                {cr.emerging && <RoleMark kind="emerging" />}
              </span>
              <span className="atlas-roster-g">{cr.gist[lang]}</span>
            </span>
            <ChevronRight size={13} className="atlas-roster-go" />
          </button>
        ))}
      </div>
    </div>
  ) : null;
  /* 这一颗原来没有 onClick，是整个席位详情里唯一的主行动，点下去什么都不发生。
     备战计划是一件多步的活（读经历、对考法、找缺口、排顺序），所以交给对话去做：
     那条路本来就有工具循环、逐步留痕和撤销，不需要在这里另起一条。 */
  const generate = (
    <div className="rr-sec rr-confirm">
      <div className="rr-confirm-t">
        <Sparkles size={14} /> {t("turn_prep_plan")}
      </div>
      <Button
        variant="primary"
        size="sm"
        full
        onClick={() => runInChat(t("atlas_prep_ask", { role: role.name[lang] }), { t, lang, openPanel: setAiOpen })}
      >
        {t("generate_prep")}
      </Button>
    </div>
  );

  if (variant === "full") {
    return (
      <div className="axp-detail axp-seatfull">
        <div className="axp-crumb">
          <button className="axp-back" onClick={onBack}>
            <ArrowLeft size={15} /> {t("back")}
          </button>
          <span className="axp-crumb-sep">/</span>
          <span className="axp-crumb-i">{industry.name[lang]}</span>
          <ChevronRight size={12} className="axp-crumb-chev" />
          <span className="axp-crumb-f">{dept}</span>
        </div>
        <div className="axp-seatfull-grid">
          <div className="axp-seatfull-col axp-seatfull-lead">
            {badge}
            {turns}
            {generate}
          </div>
          <div className="axp-seatfull-col">
            {rosterBlock}
            {ivBlock}
            {upstream}
            {downstream}
            {mobility}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="rr atlas-rail">
      {onFull && (
        <div className="axp-peek-top">
          <button className="axp-peek-expand" onClick={onFull}>
            <Maximize2 size={13} /> {t("atlas_full_detail")}
          </button>
        </div>
      )}
      {badge}
      {turns}
      {rosterBlock}
      {ivBlock}
      {upstream}
      {downstream}
      {mobility}
      {generate}
    </div>
  );
}
