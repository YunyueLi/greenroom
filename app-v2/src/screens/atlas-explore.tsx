import { writeAccountCache } from "../lib/local-owner";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Search,
  X,
  Sparkles,
  Layers,
  Table2,
  Network,
  Maximize2,
} from "lucide-react";
import { useLang } from "../i18n";
import { Button, Segmented } from "../components/primitives";

import { IndustryIcon, iconIdFor } from "../lib/industry-icon";
import { RoleAvatar } from "../lib/role-avatar";
import { useApp, useRightRail } from "../components/shell/app-context";
import { runInChat } from "../lib/run-in-chat";
import { FlowLens, hasFlow, AtlasRoleRail, RoleBadge, RoleMark } from "./atlas-flow";
import { INDUSTRY_BY_ID, type Industry, type AtlasRole, type BL } from "../data/atlas";
import {
  CATALOG_INDUSTRIES,
  CAT_INDUSTRY_BY_ID,
  CAT_ROLE_BY_ID,
  searchRoles,
  type CatIndustry,
  type CatRole,
  type FlatCatRole,
} from "../data/roles";
import {
  LEVELS_BY_TRACK,
  IC_LEVELS,
  COMPANIES,
  COMPANY_LEVELS_BY_STD,
  TRACK_FORK,
  TECH_FAMILIES,
  type Track,
} from "../data/levels";
import { levelNote } from "../data/role-levels";
import { slotForRole, MAP_ROSTER, SEAT_CAT } from "../data/atlas-crosswalk";
import { useWorkspace } from "../data/demo-i18n";
import { updateOpportunity } from "../data/store";

/* ============================================================================
   Atlas · 岗位职级图谱 (Explore)
   ----------------------------------------------------------------------------
   一套数据、两个视图：目录（有哪些岗位）与运转图（这些岗位怎么运转）。
   · 行业导航是顶部两级选择器（大类 → 行业 chip），内容区拿回整幅宽度。
   · 点任一视图里的岗位 → 右栏工卡 peek → 「查看完整详情」全屏。两个视图共享
     同一套工卡外壳与「peek → 全屏」交互（范式：Notion peek→full / Linear peek）。
   ============================================================================ */

/* 大行业徽标数 = 自身目录 + 折叠进来的子行业目录（消费/零售是 零售+贸易+酒店 的总和，
   不是总览那 6 个） */
function umbrellaCount(ind: CatIndustry): number {
  return (
    ind.roles.length +
    CATALOG_INDUSTRIES.filter((c) => c.foldedInto === ind.id).reduce((n, c) => n + c.roles.length, 0)
  );
}

const TRACK_LABEL: Record<Track, { zh: string; en: string }> = {
  ic: { zh: "专业", en: "IC" },
  mgmt: { zh: "管理", en: "Manager" },
  finance: { zh: "投行 / 投资", en: "Banking & Investing" },
  consult: { zh: "咨询", en: "Consulting" },
  audit: { zh: "事务所", en: "Practice" },
  fininst: { zh: "金融机构", en: "Financial institution" },
  civil: { zh: "公职", en: "Public" },
  title: { zh: "专业技术", en: "Technical" },
  health: { zh: "医护", en: "Clinical" },
  edu: { zh: "教师", en: "Faculty" },
  legal: { zh: "法律", en: "Legal" },
  ops: { zh: "综合", en: "Professional" },
};

/* 用得上"大厂职级对标"的场景：科技行业的 IC，或金融里的技术/量化岗（TECH_FAMILIES
   来自 levels.ts，与 levelTrackFor 的口径同源，避免漂移） */
function usesTechLeveling(role: CatRole, ind: CatIndustry): boolean {
  return role.track === "ic" && (ind.sector === "tech" || TECH_FAMILIES.has(role.familyId));
}

/* a GR-XXX-nn credential code for the 工卡, shared by both views */
function catBadgeCode(role: FlatCatRole): string {
  const ind = CAT_INDUSTRY_BY_ID[role.industryId];
  const n = ind ? Math.max(0, ind.roles.findIndex((r) => r.id === role.id)) + 1 : 1;
  const base = (ind?.mapId ?? role.industryId).slice(0, 3).toUpperCase();
  return `GR-${base}-${String(n).padStart(2, "0")}`;
}

/* explicit crosswalk between the two datasets (see atlas-crosswalk.ts). Every
   catalog role declares its home stage in the operating map, so 运转图 can list a
   stage's full roster of roles, and 目录 can jump a role to its seat — no guessing.
   rosterForSlot: all catalog roles that live at an operating-map stage.
   seatForCat:    the representative seat a catalog role maps onto. */
function rosterForSlot(catInd: CatIndustry, slot: string): FlatCatRole[] {
  return catInd.roles
    .filter((r) => slotForRole(r.id, r.familyId, catInd.id) === slot)
    .map((r) => CAT_ROLE_BY_ID[r.id])
    .filter((r): r is FlatCatRole => !!r);
}
/** Which stage of `mapId` a catalog role actually sits at. The explicit roster is
    the source of truth — slotForRole is the family-level fallback and can disagree
    with it (采购 lands in 供应链族→履约, but the 电商自营 roster puts it at 选品). */
function slotOnMap(mapId: string | undefined, role: FlatCatRole): string | null {
  const roster = mapId ? MAP_ROSTER[mapId] : null;
  if (roster) {
    for (const [slot, ids] of Object.entries(roster)) if (ids.includes(role.id)) return slot;
  }
  return slotForRole(role.id, role.familyId, role.industryId) ?? null;
}

/** 同环节岗位列出的上限，超了在文案里说明总数（见渲染处）。 */
const MATES_MAX = 12;

/** 同一环节上的其他岗位。
    人工名册（MAP_ROSTER）优先，它是人挑过的、顺序也讲究；名册没覆盖到的（新补的
    行业与新加的岗位族）按「同行业里落在同一环节」现算补上——原来只读名册，导致
    五百多个岗位的详情卡上这一块整段不显示。两边合并去重，热门岗排前面。 */
function stageMatesFor(role: FlatCatRole): FlatCatRole[] {
  const ind = CAT_INDUSTRY_BY_ID[role.industryId];
  const mapId = ind?.mapId;
  if (!hasFlow(mapId)) return [];
  const slot = slotOnMap(mapId, role);
  if (!slot) return [];
  const ids = new Set(MAP_ROSTER[mapId]?.[slot] ?? []);
  for (const r of ind?.roles ?? []) {
    if (slotForRole(r.id, r.familyId, ind!.id) === slot) ids.add(r.id);
  }
  ids.delete(role.id);
  return [...ids]
    .map((id) => CAT_ROLE_BY_ID[id])
    .filter((r): r is FlatCatRole => !!r)
    .sort((a, b) => Number(!!b.hot) - Number(!!a.hot));
}

/** 「常见叫法」只列名字上看不到的叫法。岗位名带括号写了缩写（大客户经理（KA））时，
    再列一遍 ka 是废话——别名字段是给搜索用的，展示时得先减掉已经露在名字里的。 */
function otherNames(role: FlatCatRole, limit: number): string[] {
  const shown = (role.name.zh + "|" + role.name.en).toLowerCase().replace(/\s+/g, "");
  return role.aliases.filter((a) => !shown.includes(a.toLowerCase().replace(/\s+/g, ""))).slice(0, limit);
}

function seatForCat(role: FlatCatRole, atlasInd?: Industry | null): AtlasRole | null {
  if (!atlasInd) return null;
  // an explicit seat link wins over any slot-level guess
  const direct = Object.entries(SEAT_CAT[atlasInd.id] ?? {}).find(([, cid]) => cid === role.id)?.[0];
  if (direct) {
    const hit = atlasInd.roles.find((r) => r.id === direct);
    if (hit) return hit;
  }
  const slot = slotOnMap(atlasInd.id, role);
  if (!slot) return null;
  const seats = atlasInd.roles.filter((s) => s.slot === slot);
  return seats.find((s) => !s.support) ?? seats[0] ?? null;
}

export function AtlasExplore({
  initialRoleId,
  initialOnMap,
  initialQuery,
  opportunityId,
  onConsumeInitial,
  onConsumeQuery,
}: {
  initialRoleId?: string | null;
  /** true = 落在运转图上并选中这个岗位的席位；false = 打开它的职级详情 */
  initialOnMap?: boolean;
  /** 带过来的招聘标题：落在这个名字的搜索结果上 */
  initialQuery?: string | null;
  /** 从作战室进入时的机会 id；确认岗位后写回并返回原机会。 */
  opportunityId?: string | null;
  onConsumeInitial?: () => void;
  onConsumeQuery?: () => void;
}) {
  const { lang, t } = useLang();
  const { rrCollapsed, setRrCollapsed, setRrDrawer } = useApp();
  const nav = useNavigate();
  const { opportunities } = useWorkspace();
  const opportunity = opportunityId ? opportunities.find((o) => o.id === opportunityId) ?? null : null;

  const [indId, setIndId] = useState<string>(
    () => localStorage.getItem("gr_atlas_ind2") || CATALOG_INDUSTRIES[0].id
  );
  const [view, setView] = useState<"catalog" | "flow">("catalog");
  // which business flywheel the flow view shows, for umbrella industries (互联网)
  // that fan into several. Index into the industry's flowTracks. Reset per industry.
  const [trackIdx, setTrackIdx] = useState(0);
  // unified detail: a peeked catalog role OR a peeked operating-map seat, and
  // whether that peek is expanded to the full-screen detail.
  const [peekRole, setPeekRole] = useState<string | null>(null);
  const [seatSel, setSeatSel] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  /* 带着一个招聘标题进来时（作战室还没认定岗位那一支）目录先按它筛一遍。
     这不是新加一层界面：筛出来的还是目录里那些岗位卡，只是把九百多个收成几个候选，
     行业分组那一层暂时让位给一组搜索结果。选哪一个仍然是他点的——见
     lib/atlas-link.ts 开头那条「不替用户认定岗位」。 */
  const [query, setQuery] = useState<string | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  const industry = CAT_INDUSTRY_BY_ID[indId] ?? CATALOG_INDUSTRIES[0];
  // business-track switcher: an umbrella industry declares several flywheels; the
  // rest fall back to their single mapId. The track is a lateral switch on the FLOW
  // view only — it never changes the role catalog (the shared functional axis).
  const flowTracks =
    industry.flowTracks ??
    (industry.mapId ? [{ id: industry.mapId, label: industry.name, mapId: industry.mapId }] : []);
  const activeTrack = flowTracks.length ? flowTracks[Math.min(trackIdx, flowTracks.length - 1)] : null;
  /* 子行业自己声明了图就用它的；没声明（catId 那种，即还没画运转图的子行业）就没有图，
     不许回落到大行业那张——否则选了「民航」却看着物流那张运转图。 */
  const activeMapId = activeTrack ? activeTrack.mapId : industry.mapId;
  const flowAvail = hasFlow(activeMapId);
  const showFlow = view === "flow" && flowAvail;
  const atlasInd = flowAvail ? INDUSTRY_BY_ID[activeMapId!] : null;
  // the catalog industry that OWNS the displayed map — roster + honest role count
  // follow it, so each business flywheel shows its own backing roles (电商→消费/零售,
  // SaaS→企业服务…). The two new maps have no catalog owner yet, so their roster stays
  // empty and the map's own grounded seats carry the view.
  // catId 显式指定 owner：还没画运转图的子行业靠它连岗位库（老的那批靠 mapId 反查）。
  const flowOwner = activeTrack?.catId
    ? CAT_INDUSTRY_BY_ID[activeTrack.catId] ?? null
    : activeMapId
      ? CATALOG_INDUSTRIES.find((i) => i.mapId === activeMapId) ?? null
      : null;

  // 子行业驱动「两个视图」。总览赛道 → 大行业自己的完整岗位库；某个子行业 → 它的 owner
  // 岗位库（电商→消费、SaaS→企业服务、游戏/AI/云→各自），或无 owner 的业务赛道
  // （社交/本地生活）→ 该图 MAP_ROSTER 挑出的互联网岗位。目录与运转图都跟着它切。
  const isOverview = !activeTrack || (!activeTrack.catId && activeTrack.mapId === industry.mapId);
  const catSource =
    isOverview
      ? industry
      : flowOwner ??
        (activeMapId
          ? {
              gist: industry.gist,
              families: industry.families,
              roles: [...new Set(Object.values(MAP_ROSTER[activeMapId] ?? {}).flat())]
                .map((id) => CAT_ROLE_BY_ID[id])
                .filter((r): r is FlatCatRole => !!r),
            }
          : industry);

  const peekedCat = peekRole ? CAT_ROLE_BY_ID[peekRole] ?? null : null;
  const peekedSeat =
    seatSel && atlasInd ? atlasInd.roles.find((r) => r.id === seatSel) ?? null : null;
  const selectedCatalogRole = peekedCat ?? (() => {
    if (!peekedSeat || !atlasInd) return null;
    const id = SEAT_CAT[atlasInd.id]?.[peekedSeat.id];
    return id ? CAT_ROLE_BY_ID[id] ?? null : null;
  })();
  const returnToOpportunity = () => opportunity && nav(`/app/opportunity/${opportunity.id}`);
  const confirmForOpportunity = () => {
    if (!opportunity || !selectedCatalogRole) return;
    updateOpportunity(opportunity.id, { atlasRoleId: selectedCatalogRole.id });
    nav(`/app/opportunity/${opportunity.id}`);
  };

  // deep-link from ⌘K: open a specific role's full detail. A role in a FOLDED
  // industry lands on its parent chip (so the industry bar shows a selection)
  // with the sub-industry row switched to the folded industry's own track.
  /* on=map 那一支（作战室的「打开这张运转图」）落在运转图上，并把这个岗位对应的
     席位在图上选中——他已经认定了岗位，跳过来第一眼就该看到它在图上的位置。
     席位解析不出来时不落图，改成打开这个岗位的职级详情：宁可落在岗位上，
     也不要把人丢在一张没有任何选中项的整图首页上（那正是修之前的样子）。 */
  useEffect(() => {
    if (!initialRoleId) return;
    const r = CAT_ROLE_BY_ID[initialRoleId];
    if (r && initialOnMap) {
      const catInd = CAT_INDUSTRY_BY_ID[r.industryId];
      const ai = hasFlow(catInd?.mapId) ? INDUSTRY_BY_ID[catInd!.mapId!] : null;
      if (seatForCat(r, ai)) {
        setQuery(null);
        seeFlow(r);
        onConsumeInitial?.();
        return;
      }
    }
    if (r) {
      setQuery(null);
      const owner = CAT_INDUSTRY_BY_ID[r.industryId];
      const chipId = owner?.foldedInto ?? r.industryId;
      setIndId(chipId);
      const parent = CAT_INDUSTRY_BY_ID[chipId];
      const ti = owner?.foldedInto
        ? (parent?.flowTracks ?? []).findIndex(
            (tk) => (tk.catId ? tk.catId === owner.id : !!owner.mapId && tk.mapId === owner.mapId)
          )
        : -1;
      setTrackIdx(ti >= 0 ? ti : 0);
      setView("catalog");
      setSeatSel(null);
      setPeekRole(r.id);
      setFull(true);
    }
    onConsumeInitial?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialRoleId]);

  /* ?q=<招聘标题>：落在这个名字搜出来的几条上。作战室里还没认定岗位时走这条——
     他手上有一个标题，目录里有九百多个岗位，让他从头翻是把活推回给他。 */
  useEffect(() => {
    const q = initialQuery?.trim();
    if (!q) return;
    setQuery(q);
    setView("catalog");
    setPeekRole(null);
    setSeatSel(null);
    setFull(false);
    onConsumeQuery?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery]);

  /* 搜索结果跨行业：他要找的岗位不一定在当前这个大行业里，按行业先筛一遍等于
     让他先猜对行业。卡片上带出行业与岗位族（RoleCard 的 showIndustry），
     所以跨行业混排不会认不出哪个是哪个。 */
  const hits = query ? searchRoles(query, 24) : [];

  /* 目录是自己的滚动区域。切换行业、赛道、视图或搜索条件后必须回到结果开头；
     否则用户在长目录中滚到中段再换行业，会直接落在新目录的中段，看起来像前半页
     丢失。移动端首屏尤其容易把这个状态误判成加载故障。 */
  useEffect(() => {
    if (contentRef.current) contentRef.current.scrollTop = 0;
  }, [indId, trackIdx, view, query]);

  const pickIndustry = (id: string) => {
    /* 选行业就是「我自己翻」，搜索结果这时候让位——留着它会出现「行业选了消费，
       屏幕上还是上一个标题搜出来的那几条」这种自相矛盾的画面。 */
    setQuery(null);
    setIndId(id);
    writeAccountCache("gr_atlas_ind2", id);
    setPeekRole(null);
    setSeatSel(null);
    setFull(false);
    setTrackIdx(0);
    // every industry has both views now; keep whichever the user is in.
  };

  // open a catalog role as a peek (from grid) or straight to full (siblings/deep-link)
  const openPeek = (id: string) => {
    setSeatSel(null);
    setPeekRole(id);
    setFull(false);
  };
  const openFullRole = (id: string) => {
    setSeatSel(null);
    setPeekRole(id);
    setFull(true);
  };
  // toggle a seat peek in the operating map
  const onSeatSelect = (id: string | null) => {
    setPeekRole(null);
    setSeatSel((prev) => (id && prev === id ? null : id));
  };

  // cross-view: a catalog role → its seat in the operating map. Folded
  // industries resolve to the PARENT chip + their own sub-track, so the top
  // industry bar always shows a live selection.
  const seeFlow = (r: FlatCatRole) => {
    const catInd = CAT_INDUSTRY_BY_ID[r.industryId];
    const chipId = catInd?.foldedInto ?? r.industryId;
    setIndId(chipId);
    writeAccountCache("gr_atlas_ind2", chipId);
    setView("flow");
    setFull(false);
    setPeekRole(null);
    // land on the track whose map natively resolves this role's seat (its own
    // mapId — for 互联网 that's the 全职能 overview, where the crosswalk maps it).
    const parent = CAT_INDUSTRY_BY_ID[chipId];
    const tracks =
      parent?.flowTracks ?? (parent?.mapId ? [{ id: parent.mapId, label: parent.name, mapId: parent.mapId }] : []);
    const nativeIdx = tracks.findIndex((tk) => tk.mapId === catInd?.mapId);
    setTrackIdx(nativeIdx >= 0 ? nativeIdx : 0);
    const ai = hasFlow(catInd?.mapId) ? INDUSTRY_BY_ID[catInd!.mapId!] : null;
    setSeatSel(seatForCat(r, ai)?.id ?? null);
  };
  // cross-view: an operating-map seat → the catalog role's 职级 detail (full)
  const seatToCat = (catRoleId: string) => {
    setView("catalog");
    setSeatSel(null);
    setPeekRole(catRoleId);
    setFull(true);
  };

  // roster for the selected seat's stage: business-track maps without a catalog
  // owner (社交内容 / 本地生活) use an explicit MAP_ROSTER of the shared internet
  // roles relevant to that stage; everyone else resolves through the crosswalk.
  const seatRoster = peekedSeat
    ? (MAP_ROSTER[activeMapId ?? ""]?.[peekedSeat.slot]
        ?.map((id) => CAT_ROLE_BY_ID[id])
        .filter((r): r is FlatCatRole => !!r) ?? rosterForSlot(flowOwner ?? industry, peekedSeat.slot))
    : [];

  // one right rail for BOTH views — the shared 工卡 peek. Null while full-screen.
  const rail =
    full
      ? null
      : showFlow && peekedSeat && atlasInd
        ? (
          <AtlasRoleRail
            industry={atlasInd}
            role={peekedSeat}
            onSelect={(id) => onSeatSelect(id)}
            onFull={() => setFull(true)}
            roster={seatRoster}
            onOpenCat={seatToCat}
          />
        )
        : !showFlow && peekedCat
          ? (
            <CatPeek
              role={peekedCat}
              flowAvail={flowAvail}
              onFull={() => setFull(true)}
              onSeeFlow={seeFlow}
            />
          )
          : null;
  useRightRail(rail, [full, view, peekRole, seatSel, indId, lang]);

  // opening a peek surfaces the rail: un-collapse the wide column, or slide the
  // drawer open on narrow screens (Linear/Notion peek behavior).
  const hasPeek = !full && (showFlow ? !!seatSel : !!peekRole);
  useEffect(() => {
    if (!hasPeek) return;
    if (window.matchMedia("(min-width:1180px)").matches) {
      if (rrCollapsed) setRrCollapsed(false);
    } else {
      setRrDrawer(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peekRole, seatSel, full]);

  const renderContextControls = (placement: "top" | "bottom") => (
    <div
      className={`axp-context-controls is-${placement}${flowTracks.length > 1 ? " has-sub" : ""}${flowAvail ? " has-view" : ""}`}
      aria-label={t("axp_context_controls")}
    >
      <IndustryPicker currentId={indId} onPick={pickIndustry} />
      {flowTracks.length > 1 && (
        <SubIndustryPicker
          tracks={flowTracks}
          activeIdx={trackIdx}
          onPick={(i) => {
            setTrackIdx(i);
            setPeekRole(null);
            setSeatSel(null);
          }}
        />
      )}
      {flowAvail && (
        <div className="axp-viewtoggle">
          <Segmented ariaLabel={t("ui_display_mode")}
            size="sm"
            options={[
              { value: "catalog", label: t("axp_seg_catalog"), icon: <Table2 size={14} /> },
              { value: "flow", label: t("axp_seg_flow"), icon: <Network size={14} /> },
            ]}
            value={showFlow ? "flow" : "catalog"}
            onChange={(v) => {
              setView(v === "flow" ? "flow" : "catalog");
              setPeekRole(null);
              setSeatSel(null);
            }}
          />
        </div>
      )}
    </div>
  );

  // ---- full-screen detail takes over the atlas region --------------------
  if (full && peekedCat) {
    return (
      <div className="axp axp-is-full">
        <RoleDetail
          role={peekedCat}
          onBack={() => setFull(false)}
          onOpenRole={openFullRole}
          onSeeFlow={seeFlow}
        />
      </div>
    );
  }
  /* One detail page for both entries. A seat with an explicit catalog link opens
     the SAME page the catalog opens, scrolled to the map section — the two used to
     land on structurally different screens behind an identically-labelled button.
     Seats with no catalog counterpart (数控机床操作员 / 挂号接待员 / 副总裁 这类,
     748 席里 399 个) keep the stage view; there is no role page to send them to. */
  if (full && peekedSeat && atlasInd) {
    const linked = SEAT_CAT[atlasInd.id]?.[peekedSeat.id];
    const linkedRole = linked ? CAT_ROLE_BY_ID[linked] : null;
    if (linkedRole) {
      return (
        <div className="axp axp-is-full">
          <RoleDetail
            role={linkedRole}
            focusMap
            onBack={() => setFull(false)}
            onOpenRole={openFullRole}
            onSeeFlow={seeFlow}
          />
        </div>
      );
    }
    return (
      <div className="axp axp-is-full">
        <AtlasRoleRail
          variant="full"
          industry={atlasInd}
          role={peekedSeat}
          onSelect={(id) => onSeatSelect(id)}
          onBack={() => setFull(false)}
          roster={seatRoster}
          onOpenCat={seatToCat}
        />
      </div>
    );
  }

  return (
    <div className={`axp${showFlow ? " is-flow" : ""}`}>
      {opportunity && (
        <div className="atlas-opp-context">
          <span className="atlas-opp-context-copy">
            <span className="eyebrow">{t("atlas_link_for_opp")}</span>
            <strong>{opportunity.company} — {opportunity.role}</strong>
            <span className="faint">
              {selectedCatalogRole
                ? t("atlas_link_selected", { role: selectedCatalogRole.name[lang] })
                : t("atlas_link_pick_hint")}
            </span>
          </span>
          <span className="atlas-opp-context-actions">
            <Button variant="secondary" size="sm" onClick={returnToOpportunity}>{t("back")}</Button>
            <Button variant="primary" size="sm" onClick={confirmForOpportunity} disabled={!selectedCatalogRole}>
              {t("atlas_link_confirm")}
            </Button>
          </span>
        </div>
      )}
      {/* Desktop keeps search and map context in one top row. On phones the
          duplicated context controls below become one compact thumb-reach row;
          the top copy is display:none, so focus and screen readers see only the
          control set appropriate to the current device. */}
      <div className="axp-topbar">
        <div className="axp-search" role="search">
          <Search size={16} aria-hidden />
          <span className="sr-only">{t("axp_search_label")}</span>
          <input
            type="search"
            value={query ?? ""}
            placeholder={t("axp_search_placeholder")}
            aria-label={t("axp_search_label")}
            onChange={(e) => {
              const next = e.target.value;
              setQuery(next.trim() ? next : null);
              setView("catalog");
              setPeekRole(null);
              setSeatSel(null);
            }}
          />
          {query && (
            <button type="button" className="axp-search-clear" onClick={() => setQuery(null)} aria-label={t("axp_search_clear")}>
              <X size={14} aria-hidden />
            </button>
          )}
        </div>
        {renderContextControls("top")}
      </div>

      <div ref={contentRef} className={`axp-content${showFlow ? " is-flow" : ""}`}>
        {showFlow ? (
          <FlowLens
            key={activeMapId}
            mapId={activeMapId!}
            selId={seatSel}
            onSelect={onSeatSelect}
            // 子行业选择器已提到页面级第二行(驱动两个视图);这里只出图,计数由
            // FlowLens 按图自身的环节/席位数报(目录岗位数与席位数是两个口径)。
          />
        ) : query ? (
          /* 一个标题搜出来的候选。用的还是目录那套卡片和网格，只是行业分组这一层
             换成一行说明 + 一颗「看全部岗位」——搜索结果本来就不该按行业再分一次。 */
          <>
            <div className="axp-qline">
              {/* 一条都没搜到时这行就得改口。写死「找到这些岗位」再配一片空白，
                  比说一句「没找到」更让人以为是界面坏了。 */}
              <span className="axp-qline-t">{t(hits.length ? "axp_q_h" : "axp_q_none", { q: query })}</span>
              <button type="button" className="axp-qline-clear" onClick={() => setQuery(null)}>
                {t("axp_q_clear")}
              </button>
            </div>
            {!!hits.length && (
              <section className="axp-fam">
                <div className="axp-rolegrid">
                  {hits.map((r) => (
                    <RoleCard key={r.id} role={r} onOpen={openPeek} showIndustry active={r.id === peekRole} />
                  ))}
                </div>
              </section>
            )}
          </>
        ) : (
          <>
            <p className="axp-gistline">{catSource.gist[lang]}</p>
            {catSource.families.map((fam) => {
              const rows = catSource.roles.filter((r) => r.familyId === fam.id);
              if (!rows.length) return null;
              return (
                <section className="axp-fam" key={fam.id}>
                  <div className="axp-fam-h">
                    <span className="axp-fam-n">{fam.name[lang]}</span>
                    <span className="axp-fam-g">{fam.gist[lang]}</span>
                    {fam.group && <span className="axp-fam-grp">{fam.group[lang]}</span>}
                  </div>
                  <div className="axp-rolegrid">
                    {rows.map((r) => (
                      <RoleCard
                        key={r.id}
                        role={CAT_ROLE_BY_ID[r.id]!}
                        onOpen={openPeek}
                        active={r.id === peekRole}
                      />
                    ))}
                  </div>
                </section>
              );
            })}
          </>
        )}
      </div>
      {renderContextControls("bottom")}
    </div>
  );
}

/* ---- 大行业选择器：紧凑触发钮 + 全景面板 -------------------------------------
   14 个大行业一屏全见(两列、带图标与岗位总数),点选即切;Esc / 点外面关闭。
   取代横向滚动 chip 条——那个交互一半行业藏在屏幕外,末位还被视图切换裁断。 */
function IndustryPicker({ currentId, onPick }: { currentId: string; onPick: (id: string) => void }) {
  const { lang, t } = useLang();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const industries = CATALOG_INDUSTRIES.filter((i) => !i.foldedInto);
  const current = CAT_INDUSTRY_BY_ID[currentId] ?? industries[0];

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        btnRef.current?.focus();
      }
    };
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="axp-indpick-root" ref={rootRef}>
      <button
        ref={btnRef}
        type="button"
        className={`axp-indpick ${open ? "is-open" : ""}`}
        data-current-industry-id={current.id}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="axp-indpick-ico">
          <IndustryIcon id={iconIdFor(current.id)} />
        </span>
        <span className="axp-indpick-n">{current.name[lang]}</span>
        <span className="axp-indpick-c num">{umbrellaCount(current)}</span>
        <ChevronDown size={14} className="axp-indpick-chev" aria-hidden />
      </button>
      {open && (
        <div className="axp-indpanel" role="listbox" aria-label={t("axp_pick_industry")}>
          {industries.map((ind) => {
            const on = ind.id === currentId;
            return (
              <button
                key={ind.id}
                type="button"
                role="option"
                data-industry-id={ind.id}
                aria-selected={on}
                className={`axp-indopt ${on ? "is-on" : ""}`}
                onClick={() => {
                  onPick(ind.id);
                  setOpen(false);
                  btnRef.current?.focus();
                }}
              >
                <span className="axp-indopt-ico">
                  <IndustryIcon id={iconIdFor(ind.id)} />
                </span>
                <span className="axp-indopt-n">{ind.name[lang]}</span>
                <span className="axp-indopt-c num">{umbrellaCount(ind)}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ---- 子行业选择器：大行业选择器的孪生下拉 -----------------------------------
   子行业最多 11 个（互联网），横排一行「不折行 + 不滚动 + 全可见」几何上做不到，
   所以和大行业一样收成紧凑下拉：筛选区永远是「大行业 + 子行业」两个下拉一行，
   任意数量都不乱；点开是一屏全景小面板。取代会折成多行的就地 chip 条。 */
function SubIndustryPicker({
  tracks,
  activeIdx,
  onPick,
}: {
  tracks: { id: string; label: BL; mapId?: string }[];
  activeIdx: number;
  onPick: (i: number) => void;
}) {
  const { lang, t } = useLang();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const current = tracks[Math.min(activeIdx, tracks.length - 1)] ?? tracks[0];

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        btnRef.current?.focus();
      }
    };
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="axp-indpick-root" ref={rootRef}>
      <button
        ref={btnRef}
        type="button"
        className={`axp-indpick axp-subpick ${open ? "is-open" : ""}`}
        data-current-track-id={current.id}
        data-current-map-id={current.mapId ?? ""}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="axp-subpick-ico">
          <Layers size={14} aria-hidden />
        </span>
        <span className="axp-indpick-n">{current.label[lang]}</span>
        <ChevronDown size={14} className="axp-indpick-chev" aria-hidden />
      </button>
      {open && (
        <div
          className="axp-indpanel axp-subpanel"
          role="listbox"
          aria-label={t("axp_pick_sub")}
        >
          {tracks.map((tk, i) => {
            const on = i === activeIdx;
            return (
              <button
                key={tk.id}
                type="button"
                role="option"
                data-track-id={tk.id}
                data-map-id={tk.mapId ?? ""}
                aria-selected={on}
                className={`axp-indopt ${on ? "is-on" : ""}`}
                onClick={() => {
                  onPick(i);
                  setOpen(false);
                  btnRef.current?.focus();
                }}
              >
                <span className="axp-indopt-n">{tk.label[lang]}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ---- role card ------------------------------------------------------------- */
function RoleCard({
  role,
  onOpen,
  showIndustry,
  active,
}: {
  role: FlatCatRole;
  onOpen: (id: string) => void;
  showIndustry?: boolean;
  active?: boolean;
}) {
  const { lang, t } = useLang();
  return (
    <button className={`axp-rc ${active ? "is-on" : ""}`} onClick={() => onOpen(role.id)}>
      <RoleAvatar seed={role.name.en || role.name.zh} size={30} className="axp-rc-av" />
      <span className="axp-rc-main">
        <span className="axp-rc-l1">
          <span className="axp-rc-name">{role.name[lang]}</span>
          {role.hot && <RoleMark kind="hot" />}
          {role.emerging && <RoleMark kind="emerging" />}
        </span>
        <span className="axp-rc-gist">{role.gist[lang]}</span>
        {showIndustry && (
          <span className="axp-rc-ctx num">
            {role.industryName[lang]}，{role.familyName[lang]}
          </span>
        )}
      </span>
      <ChevronRight size={15} className="axp-rc-go" />
    </button>
  );
}

/* ---- catalog role peek (right rail): 工卡 + quick facts + expand to full ---- */
function CatPeek({
  role,
  flowAvail,
  onFull,
  onSeeFlow,
}: {
  role: FlatCatRole;
  flowAvail: boolean;
  onFull: () => void;
  onSeeFlow: (r: FlatCatRole) => void;
}) {
  const { lang, t } = useLang();
  const ladder = LEVELS_BY_TRACK[role.track];
  const termIdx = Math.max(0, ladder.findIndex((l) => l.terminal));
  const term = ladder[termIdx] ?? ladder[ladder.length - 1];
  const note = levelNote(role, term.id);

  return (
    <div className="rr axp-peek">
      <div className="axp-peek-top">
        <button className="axp-peek-expand" onClick={onFull}>
          <Maximize2 size={13} /> {t("atlas_full_detail")}
        </button>
      </div>

      <RoleBadge
        name={role.name[lang]}
        sub={role.name.en}
        seed={role.name.en || role.name.zh}
        code={catBadgeCode(role)}
        dept={role.familyName[lang]}
        soc={role.soc}
        note={role.soc ? undefined : role.emerging ? t("axp_emerging_role") : TRACK_LABEL[role.track][lang]}
      />

      <p className="axp-peek-gist">{role.gist[lang]}</p>

      {otherNames(role, 5).length > 0 && (
        <div className="axp-peek-aka">
          <span className="axp-peek-aka-l eyebrow">{t("atlas_aka")}</span>
          {otherNames(role, 5).map((a) => (
            <span className="axp-alias" key={a}>{a}</span>
          ))}
        </div>
      )}

      <div className="axp-peek-ladder">
        <span className="eyebrow">{t("axp_seniority")}</span>
        <span className="axp-peek-ladder-t">
          {ladder[0].name[lang]} → {term.name[lang]}
          <span className="axp-peek-ladder-n num">{t("axp_lv_n", { n: ladder.length })}</span>
        </span>
      </div>

      {note && (
        <div className="rr-sec axp-peek-focus">
          <div className="rr-h eyebrow">
            <Sparkles size={13} />{" "}
            {t("axp_screened_on_term", { name: term.name[lang] })}
          </div>
          <p className="axp-focus-t">{note.focus[lang]}</p>
        </div>
      )}

      <div className="axp-peek-cta">
        {flowAvail && (
          <button className="axp-seeflow" onClick={() => onSeeFlow(role)}>
            <Network size={14} />
            {t("axp_see_in_map")}
            <ChevronRight size={14} className="axp-seeflow-go" />
          </button>
        )}
      </div>
    </div>
  );
}

/* ---- role detail: level ladder × cross-company mapping (full-screen) -------- */
function RoleDetail({
  role,
  onBack,
  onOpenRole,
  onSeeFlow,
  focusMap,
}: {
  role: FlatCatRole;
  onBack: () => void;
  onOpenRole: (id: string) => void;
  onSeeFlow: (r: FlatCatRole) => void;
  /** entered from an operating-map seat — land on the map section, not the top */
  focusMap?: boolean;
}) {
  const { lang, t } = useLang();
  const { setAiOpen } = useApp();
  const industry = CAT_INDUSTRY_BY_ID[role.industryId];
  const ladder = LEVELS_BY_TRACK[role.track];
  // 「两条路」分叉按职级轨定制（见 levels.ts TRACK_FORK）：有 specialistLevelId
  // 的轨（ic/职称/医护/教育/法律/中性）专业路线可点击跳到峰级；公务员轨两条都是说明。
  const fork = TRACK_FORK[role.track];
  const forkSpecIdx = fork?.specialistLevelId ? ladder.findIndex((l) => l.id === fork.specialistLevelId) : -1;
  const stem = forkSpecIdx > 0 ? ladder.slice(0, forkSpecIdx) : ladder;

  const defaultIdx = Math.max(0, ladder.findIndex((l) => l.terminal));
  const [idx, setIdx] = useState(defaultIdx >= 0 ? defaultIdx : Math.floor(ladder.length / 2));
  const [matrix, setMatrix] = useState(false);
  useEffect(() => {
    setIdx(defaultIdx >= 0 ? defaultIdx : Math.floor(ladder.length / 2));
    setMatrix(false);
  }, [role.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!focusMap) return;
    document.getElementById("axp-place")?.scrollIntoView({ block: "start", behavior: "auto" });
  }, [focusMap, role.id]);

  const lvl = ladder[idx];
  const note = levelNote(role, lvl.id);
  const showTech = usesTechLeveling(role, industry);
  const compAtLevel = showTech ? COMPANY_LEVELS_BY_STD[lvl.id] ?? [] : [];
  const cnComp = compAtLevel.filter((c) => COMPANIES.find((x) => x.id === c.company)?.region === "cn");
  const usComp = compAtLevel.filter((c) => COMPANIES.find((x) => x.id === c.company)?.region === "us");

  const dims: { k: string; label: string; v: string }[] = [
    { k: "scope", label: t("axp_scope"), v: lvl.scope[lang] },
    { k: "autonomy", label: t("axp_autonomy"), v: lvl.autonomy[lang] },
    { k: "ambiguity", label: t("axp_ambiguity"), v: lvl.ambiguity[lang] },
    { k: "impact", label: t("axp_impact"), v: lvl.impact[lang] },
  ];

  const mateIds = new Set(stageMatesFor(role).map((m) => m.id));
  const siblings = industry.roles
    .filter((r) => r.familyId === role.familyId && r.id !== role.id && !mateIds.has(r.id))
    .slice(0, 6);

  return (
    <div className="axp-detail">
      <div className="axp-crumb">
        <button className="axp-back" onClick={onBack}>
          <ArrowLeft size={15} /> {t("back")}
        </button>
        <span className="axp-crumb-sep">/</span>
        <span className="axp-crumb-i">{role.industryName[lang]}</span>
        <ChevronRight size={12} className="axp-crumb-chev" />
        <span className="axp-crumb-f">{role.familyName[lang]}</span>
      </div>

      <header className="axp-rd-head">
        <RoleAvatar seed={role.name.en || role.name.zh} size={52} className="axp-rd-av" />
        <div className="axp-rd-htxt">
          <h1 className="axp-rd-name">
            {role.name[lang]}
            {role.hot && <RoleMark kind="hot" />}
          </h1>
          <div className="axp-rd-sub num">{role.name.en}</div>
          <p className="axp-rd-gist">{role.gist[lang]}</p>
        </div>
        <span className={`axp-track axp-track-${role.track}`}>{TRACK_LABEL[role.track][lang]}</span>
      </header>

      {otherNames(role, 8).length > 0 && (
        <div className="axp-aliases">
          <span className="axp-aliases-l eyebrow">{t("atlas_aka")}</span>
          {otherNames(role, 8).map((a) => (
            <span className="axp-alias" key={a}>{a}</span>
          ))}
        </div>
      )}

      {/* ---- level ladder ---- */}
      <div className="axp-ladder-wrap">
        <div className="axp-sec-h">
          <Layers size={14} />
          <span className="eyebrow">{t("axp_ladder")}</span>
          <span className="axp-sec-note">{t("axp_ladder_note")}</span>
        </div>
        <div className="axp-ladder" role="tablist">
          {stem.map((l, i) => (
            <button
              key={l.id}
              role="tab"
              aria-selected={i === idx}
              className={`axp-step ${i === idx ? "is-on" : ""} ${l.terminal ? "is-terminal" : ""}`}
              onClick={() => setIdx(i)}
            >
              <span className="axp-step-n">{l.name[lang]}</span>
              <span className="axp-step-y num">{l.yoe}</span>
              {l.terminal && <span className="axp-step-flag">{t("axp_terminal")}</span>}
            </button>
          ))}
        </div>
      </div>

      {/* ---- 过了中坚级的「两条路」——按职级轨定制，公务员走职级/职务、职称走专业/技术管理…… ---- */}
      {fork && (
        <div className="axp-fork">
          <p className="axp-fork-intro">{fork.intro[lang]}</p>
          <div className="axp-fork-lanes">
            {forkSpecIdx >= 0 ? (
              <button
                type="button"
                className={`axp-lane axp-lane-ic ${idx === forkSpecIdx ? "is-on" : ""}`}
                onClick={() => setIdx(forkSpecIdx)}
              >
                <span className="axp-lane-h">{fork.specialist.label[lang]}</span>
                <span className="axp-lane-dest">{fork.specialist.dest[lang]}</span>
                <span className="axp-lane-desc">{fork.specialist.desc[lang]}</span>
              </button>
            ) : (
              <div className="axp-lane axp-lane-ic">
                <span className="axp-lane-h">{fork.specialist.label[lang]}</span>
                <span className="axp-lane-dest">{fork.specialist.dest[lang]}</span>
                <span className="axp-lane-desc">{fork.specialist.desc[lang]}</span>
              </div>
            )}
            <div className="axp-lane axp-lane-mgmt">
              <span className="axp-lane-h">{fork.manager.label[lang]}</span>
              <span className="axp-lane-dest">{fork.manager.dest[lang]}</span>
              <span className="axp-lane-desc">{fork.manager.desc[lang]}</span>
            </div>
          </div>
        </div>
      )}

      {/* ---- selected level ---- */}
      <div className="axp-lvl">
        <div className="axp-lvl-head">
          <div className="axp-lvl-title">
            <span className="axp-lvl-name">
              {lvl.name[lang]}
              <span className="axp-lvl-role">{role.name[lang]}</span>
            </span>
            <span className="axp-lvl-yoe num">{t("axp_yoe")} {lvl.yoe}</span>
          </div>
          {lvl.rarity && <p className="axp-lvl-rarity">{lvl.rarity[lang]}</p>}
        </div>

        <div className="axp-dims">
          {dims.map((d) => (
            <div className="axp-dim" key={d.k}>
              <span className="axp-dim-l">{d.label}</span>
              <span className="axp-dim-v">{d.v}</span>
            </div>
          ))}
        </div>

        {note && (
          <div className="axp-focus">
            <div className="axp-focus-h">
              <Sparkles size={13} /> {t("axp_level_screen")}
            </div>
            <p className="axp-focus-t">{note.focus[lang]}</p>
            {note.leap && (
              <p className="axp-leap">
                <span className="axp-leap-l">{t("axp_leap")}</span>
                {note.leap[lang]}
              </p>
            )}
          </div>
        )}

        {/* ---- cross-company mapping at this level ---- */}
        {showTech && compAtLevel.length > 0 && (
          <div className="axp-comp">
            <div className="axp-comp-h">
              <span className="eyebrow">{t("axp_across_co")}</span>
              <span className="axp-comp-dis">{t("axp_across_co_note")}</span>
            </div>
            <div className="axp-comp-rows">
              <div className="axp-comp-region">
                <span className="axp-comp-flag">{t("axp_cn")}</span>
                <div className="axp-comp-chips">
                  {cnComp.map((c) => (
                    <span className="axp-chip" key={c.company}>
                      <span className="axp-chip-co">{COMPANIES.find((x) => x.id === c.company)?.name[lang]}</span>
                      <span className="axp-chip-code num">{c.code}</span>
                      {c.legacy && <span className="axp-chip-legacy num">{c.legacy}</span>}
                    </span>
                  ))}
                </div>
              </div>
              <div className="axp-comp-region">
                <span className="axp-comp-flag">{t("axp_intl")}</span>
                <div className="axp-comp-chips">
                  {usComp.map((c) => (
                    <span className="axp-chip" key={c.company}>
                      <span className="axp-chip-co">{COMPANIES.find((x) => x.id === c.company)?.name[lang]}</span>
                      <span className="axp-chip-code num">{c.code}</span>
                    </span>
                  ))}
                </div>
              </div>
            </div>
            <button className="axp-matrix-toggle" onClick={() => setMatrix((m) => !m)}>
              <Table2 size={13} /> {matrix ? t("axp_matrix_hide") : t("axp_matrix_show")}
            </button>
            {matrix && <LevelMatrix activeStd={lvl.id} onPick={(sid) => setIdx(ladder.findIndex((l) => l.id === sid))} />}
          </div>
        )}
      </div>

      {/* ---- 下半段：它在运转图里的位置 ----
           目录与运转图两条路以前进的是两张结构完全不同的页，按钮却同名。现在是
           一页两段：上段讲这个岗位本身，下段讲它在价值链上的位置。从席位进来时
           直接滚到这一段。 */}
      <MapPlacement role={role} onOpenRole={onOpenRole} onSeeFlow={onSeeFlow} />

      {/* ---- CTA + siblings ---- */}
      {/* 整张职级详情页唯一的行动号召，原来没有 onClick：文案带着当前选中的职级名，
          看起来是一次真正的生成，点下去什么都不发生。同页其他按钮都接了函数。 */}
      <div className="axp-rd-foot">
        <Button
          variant="primary"
          size="md"
          icon={<Sparkles size={15} />}
          onClick={() =>
            runInChat(t("atlas_prep_level_ask", { role: role.name[lang], name: lvl.name[lang] }), {
              t,
              lang,
              openPanel: setAiOpen,
            })
          }
        >
          {t("axp_prep_level", { name: lvl.name[lang] })}
        </Button>
      </div>

      {siblings.length > 0 && (
        <div className="axp-siblings">
          <div className="axp-sec-h">
            <span className="eyebrow">{t("axp_family_more")}</span>
          </div>
          <div className="axp-sib-row">
            {siblings.map((s) => (
              <button key={s.id} className="axp-sib" onClick={() => onOpenRole(s.id)}>
                {s.name[lang]}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ---- 详情页下半段：这个岗位在运转图上的位置 --------------------------------
   所在环节 / 上游交给它什么 / 它交给下游什么 / 同环节还有谁。数据全部来自显式
   对照（MAP_ROSTER + SEAT_CAT），对不上就整段不渲染，不留空壳。 ------------- */
function MapPlacement({
  role,
  onOpenRole,
  onSeeFlow,
}: {
  role: FlatCatRole;
  onOpenRole: (id: string) => void;
  onSeeFlow: (r: FlatCatRole) => void;
}) {
  const { lang, t } = useLang();
  const catInd = CAT_INDUSTRY_BY_ID[role.industryId];
  const mapId = catInd?.mapId;
  const atlasInd = hasFlow(mapId) ? INDUSTRY_BY_ID[mapId] : null;
  if (!atlasInd) return null;
  const slot = slotOnMap(mapId, role);
  const stage = slot ? atlasInd.slots.find((s) => s.id === slot) : null;
  if (!stage) return null;

  // the seat this role sits in (explicit link first, then the stage's lead seat)
  const seatId = Object.entries(SEAT_CAT[atlasInd.id] ?? {}).find(([, cid]) => cid === role.id)?.[0];
  const seat =
    (seatId && atlasInd.roles.find((r) => r.id === seatId)) ||
    atlasInd.roles.filter((r) => r.slot === slot).find((r) => !r.support) ||
    atlasInd.roles.find((r) => r.slot === slot) ||
    null;
  const nameOf = (id: string) => atlasInd.roles.find((r) => r.id === id)?.name[lang] ?? null;
  const up = seat ? atlasInd.handoffs.filter((h) => h.to === seat.id && h.from !== "OUT") : [];
  const down = seat ? atlasInd.handoffs.filter((h) => h.from === seat.id && h.to !== "OUT") : [];
  const mates = stageMatesFor(role);

  return (
    <section className="axp-place" id="axp-place">
      <div className="axp-sec-h">
        <span className="eyebrow">{t("axp_where_in_map")}</span>
      </div>
      <div className="axp-place-stage">
        <span className="axp-place-mapname">{atlasInd.name[lang]}</span>
        <ChevronRight size={13} className="axp-place-chev" />
        <span className="axp-place-slot">{stage.label[lang]}</span>
        {stage.note && <span className="axp-place-note">{stage.note[lang]}</span>}
      </div>

      {(up.length > 0 || down.length > 0) && (
        <div className="axp-place-flow">
          {up.length > 0 && (
            <div className="axp-place-side">
              <span className="axp-place-dir">{t("atlas_upstream")}</span>
              {up.slice(0, 4).map((h, i) => (
                <span key={i} className="axp-place-edge">
                  <span className="axp-place-who">{nameOf(h.from) ?? h.from}</span>
                  <span className="axp-place-gives">{h.gives[lang]}</span>
                </span>
              ))}
            </div>
          )}
          {down.length > 0 && (
            <div className="axp-place-side">
              <span className="axp-place-dir">{t("atlas_downstream")}</span>
              {down.slice(0, 4).map((h, i) => (
                <span key={i} className="axp-place-edge">
                  <span className="axp-place-who">{nameOf(h.to) ?? h.to}</span>
                  <span className="axp-place-gives">{h.gives[lang]}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {mates.length > 0 && (
        /* 同环节最多能有四十多个岗位，全铺出来是一墙按钮。列前十二个（热门在前），
           截断时把总数和列出的数量都说清楚，不做无声截断。 */
        <div className="axp-place-mates">
          <span className="axp-place-dir">
            {mates.length > MATES_MAX
              ? t("axp_mates_cut", { n: mates.length, k: MATES_MAX })
              : t("axp_mates_n", { n: mates.length })}
          </span>
          <div className="axp-sib-row">
            {mates.slice(0, MATES_MAX).map((m) => (
              <button key={m.id} className="axp-sib" onClick={() => onOpenRole(m.id)}>
                {m.name[lang]}
              </button>
            ))}
          </div>
        </div>
      )}

      <button className="axp-seeflow" onClick={() => onSeeFlow(role)}>
        <Network size={14} />
        {t("atlas_open_map")}
        <ChevronRight size={14} className="axp-seeflow-go" />
      </button>
    </section>
  );
}

/* ---- full IC level × company matrix (Levels.fyi-style) --------------------- */
function LevelMatrix({ activeStd, onPick }: { activeStd: string; onPick: (stdId: string) => void }) {
  const { lang, t } = useLang();
  return (
    <div className="axp-matrix-scroll">
      <table className="axp-matrix">
        <thead>
          <tr>
            <th className="axp-mx-lvl">{t("axp_mx_level")}</th>
            {COMPANIES.map((c) => (
              <th key={c.id} className={`axp-mx-co axp-mx-${c.region}`} title={c.note?.[lang]}>
                {c.name[lang]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {IC_LEVELS.map((l) => (
            <tr key={l.id} className={l.id === activeStd ? "is-on" : ""} onClick={() => onPick(l.id)}>
              <td className="axp-mx-lvl">
                <span className="axp-mx-lname">{l.name[lang]}</span>
                {l.terminal && <span className="axp-mx-term">{t("axp_mx_term")}</span>}
              </td>
              {COMPANIES.map((c) => {
                const cell = (COMPANY_LEVELS_BY_STD[l.id] ?? []).find((x) => x.company === c.id);
                return (
                  <td key={c.id} className="axp-mx-cell num">
                    {cell ? cell.code : <span className="axp-mx-none">—</span>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
