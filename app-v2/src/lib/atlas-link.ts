/* ============================================================================
   把一条机会接到岗位地图上
   ----------------------------------------------------------------------------
   岗位地图是这个产品里最大的一块内容资产：九百多个岗位、九十多张行业运转图、
   七百多个席位，每个席位都写了这个位置在流程里干什么、上游给它什么、交给谁、
   面试官在筛什么。但它和「我在投什么」之间一直零连接——用户在作战室里准备一个岗位，
   隔壁那张图明明写着这类岗位通常考什么，他看不到。

   这里做那一步连接。有一条纪律先写在最前面：

   **不替用户认定岗位。**
   第一版我试过按岗位名自动匹配，结果是「算法工程师」被认成金融科技岗、「结构工程师」
   落到了电信运营商那张图。认错岗位比认不出更糟——会把一个不相干岗位的面试情报摆在
   他面前，而他正拿着这些去准备面试。所以这里只给候选（guessRoles），由他点一下确认；
   确认结果存进那条机会（atlasRoleId），以后都对，不用每次重猜。

   目录行业和运转图的 id 只有 21 个能直接对上，其余 8 个换了名字，靠 MAP_FOR_CAT
   显式对齐——不写死这张表就会静默落到错误的图上（那正是第一版的第二个 bug）。
   ============================================================================ */

import { searchRolesScored, normalizeTitle, CAT_ROLE_BY_ID, type FlatCatRole } from "../data/roles";
import { slotForRole } from "../data/atlas-crosswalk";
import { INDUSTRIES, type Industry, type AtlasSlot, type AtlasRole, type AtlasInterview, type BL } from "../data/atlas";
import { ATLAS_INTERVIEW } from "../data/atlas-interview";

/**
 * 目录行业 → 运转图。
 * 29 个目录行业里 21 个和图 id 同名，剩下这 8 个在图里换了叫法。缺一个就会落到
 * 错误的图上，而且没有任何报错——所以显式写全，不靠 id 巧合。
 */
const MAP_FOR_CAT: Record<string, string> = {
  game: "gamedev",
  enterprise: "saas",
  "prof-services": "consulting",
  adtech: "agency",
  "media-cat": "media-overview",
  "consumer-cat": "consumer",
  "pharma-cat": "pharma-overview",
  "education-cat": "edu-k12",
};

export interface AtlasLink {
  role: FlatCatRole;
  /** 它落在哪张运转图 */
  industry: Industry;
  /** 落在图上的哪个环节；crosswalk 里没挂的岗位为 null */
  slot: AtlasSlot | null;
  /** 上游把什么交给这个环节 */
  upstream: { from: BL; gives: BL }[];
  /** 这个环节把什么交给下游 */
  downstream: { to: BL; gives: BL }[];
  /** 这个环节上的席位 */
  seats: AtlasRole[];
  /** 这个位置的面试情报 */
  interview: AtlasInterview | null;
}

export interface RoleGuess {
  role: FlatCatRole;
  /** name = 岗位名整词对上；alias = 某个别名对上；fuzzy = 只是子串命中 */
  how: "name" | "alias" | "fuzzy";
}

/** 这个岗位挂得上运转图、且那一环有面试情报吗。候选列表据此排序并标注。 */
export function hasIntel(roleId: string): boolean {
  return !!linkForRoleId(roleId)?.interview;
}

const squash = (s: string) => s.toLowerCase().replace(/\s+/g, "");

/**
 * 按岗位名给几个候选，让用户挑。
 * 真实招聘标题带职级前缀和方向后缀（「高级前端开发工程师（React）」「资深 PM - 平台」），
 * 所以整串先搜一轮，再用削回规范名的那一版搜一轮，两轮结果按搜索分合并。
 * 怎么命中的要标出来：别名命中和名字整词命中不是一回事——「算法工程师」是某个
 * 金融科技岗的别名，但它显然不该排在真正的算法岗前面。
 */
export function guessRoles(roleName: string, limit = 5): RoleGuess[] {
  const name = roleName.trim();
  if (name.length < 2) return [];
  /* 招聘标题削回规范岗位名的那套规则跟搜索共用一份（normalizeTitle）：
     「高级前端开发工程师（React）」和「前端开发」要判成同一个岗位，两处的判断
     必须一致，否则搜得到的岗位在这里认不出来。 */
  const semantic: string[] = [];
  /* 招聘市场里的 Agent/智能体通常挂在大模型或机器学习岗位族下。目录未必把
     “智能体算法工程师”写成字面别名，但不能因此说没有邻近岗位。这里只扩搜索词，
     最终仍由用户从候选里确认，不自动写回。 */
  if (/(?:智能体|\bagent\b)/iu.test(name)) {
    if (/算法|engineer|工程师/iu.test(name)) semantic.push("大模型算法工程师", "机器学习工程师", "AI算法工程师");
    if (/产品|product|pm\b/iu.test(name)) semantic.push("AI产品经理", "大模型产品经理");
  }
  const variants = [...new Set([name, normalizeTitle(name), ...semantic])];
  const seen = new Set<string>();
  const out: (RoleGuess & { score: number })[] = [];
  for (const q of variants) {
    if (q.length < 2) continue;
    for (const { role: r, score } of searchRolesScored(q, limit * 3)) {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      const nameHit = [r.name.zh, r.name.en].some((f) => squash(f) === squash(q));
      const aliasHit = r.aliases.some((f) => squash(f) === squash(q));
      out.push({ role: r, how: nameHit ? "name" : aliasHit ? "alias" : "fuzzy", score });
    }
  }
  /* 主序是搜索分——它已经把「整词命中 / 岗位名落在标题里 / 只是字面像」分好档了。
     同分时再看这个候选拿不拿得出面试情报：「AI 产品经理」在互联网图和人工智能图下
     各有一个同名岗，能说出「这一环面试考什么」的那个对用户有用得多。
     还同分就挑名字短的：「平台 PM」这种标题会同时命中「B 端产品经理」和
     「智能家居产品经理」，后者多出来的限定词标题里根本没提——凭空多一个限定，
     猜错的可能就多一分。 */
  /* 候选名字里多出来的限定词要降权。「高级产品经理（AI Agent 方向）」削回
     「产品经理」之后，模糊匹配会把金融产品经理、医药产品经理、物流产品经理
     一起捞回来——那几个行业标题里一个字都没提，凭空多一个行业限定，
     猜错的可能就多一分。多出来的字越多，越往后排。 */
  const qs = variants.map(squash).filter(Boolean);
  /* 多出来多少字。两个方向要分开看：
     · 候选是查询的一部分（「前端开发」⊂「前端开发工程师」）——这是好匹配，算 0；
     · 候选比查询多出一截（「金融产品经理」⊃「产品经理」）——多出来的就是凭空
       加上去的限定，多几个字算几个；
     · 两边都不包含——只是字面沾一点，算很远。 */
  const extra = (zh: string) => {
    const c = squash(zh);
    return Math.min(
      ...qs.map((q) => {
        if (!q || !c) return 99;
        if (q.includes(c)) return 0;
        if (c.includes(q)) return c.length - q.length;
        return 99;
      })
    );
  };
  /* 同名的只留一个：互联网图和人工智能图下各有一个「AI 产品经理」，
     摆两条一模一样的名字对用户没有任何意义，优先留拿得出面试情报的那个。 */
  const byName = new Map<string, (typeof out)[number]>();
  for (const g of out) {
    const k = g.role.name.zh;
    const cur = byName.get(k);
    if (!cur || (!linkForRoleId(cur.role.id)?.interview && linkForRoleId(g.role.id)?.interview)) byName.set(k, g);
  }
  /* 只是字面像、而且比查询词多出一串限定词的，一个都不给。
     「高级产品经理（AI Agent 方向）」削回「产品经理」之后，目录里没有一个真正
     对得上的候选，模糊匹配只能捞出金融、医药、物流三个行业变体——那三个行业
     标题里一个字都没提。给四个明显错的，比说一句「没找到」更伤：
     人会照着那几个错的去看面试情报。 */
  const strong = [...byName.values()]
    .map((g) => ({ g, intel: linkForRoleId(g.role.id)?.interview ? 0 : 1, ex: extra(g.role.name.zh) }))
    /* 模糊匹配只留「候选名整个落在标题里」那一档。多一个字的限定（云产品经理、
       金融产品经理）都不给——宁可一条都不给，也不给一条会误导他去看错情报的。 */
    .filter((x) => x.g.how !== "fuzzy" || x.ex === 0);
  return strong
    .sort(
      (a, b) =>
        b.g.score - a.g.score ||
        a.ex - b.ex ||
        a.intel - b.intel ||
        a.g.role.name.zh.length - b.g.role.name.zh.length
    )
    .map((x) => ({ role: x.g.role, how: x.g.how }))
    .slice(0, limit);
}

/** 拿一个明确的目录岗位 id 取情报。不做任何猜测。 */
export function linkForRoleId(roleId: string): AtlasLink | null {
  const role = CAT_ROLE_BY_ID[roleId];
  if (!role) return null;
  const mapId = MAP_FOR_CAT[role.industryId] ?? role.industryId;
  const industry = INDUSTRIES.find((i) => i.id === mapId);
  if (!industry) return null;

  const slotId = slotForRole(role.id, role.familyId, role.industryId);
  const slot = slotId ? industry.slots.find((s) => s.id === slotId) ?? null : null;

  /* 上下游按环节算，不按单个席位：同环节的席位共享上下游，而用户想知道的是
     「我这一环从谁手里接活、交给谁」。 */
  const seats = slot ? industry.roles.filter((r) => r.slot === slot.id) : [];
  const seatIds = new Set(seats.map((r) => r.id));
  const nameOf = (id: string): BL =>
    id === "OUT"
      ? { zh: "外部（客户等）", en: "External (customer)" }
      : industry.roles.find((r) => r.id === id)?.name ?? { zh: id, en: id };

  const upstream = industry.handoffs
    .filter((h) => seatIds.has(h.to) && !seatIds.has(h.from) && !h.loop)
    .map((h) => ({ from: nameOf(h.from), gives: h.gives }));
  const downstream = industry.handoffs
    .filter((h) => seatIds.has(h.from) && !seatIds.has(h.to) && !h.loop)
    .map((h) => ({ to: nameOf(h.to), gives: h.gives }));

  /* 面试情报挂在席位上。一环通常有好几个席位，取第一个有情报的——同环节的席位
     考点高度重叠，给一份比给三份重复的有用。 */
  const withIntel = seats.find((r) => r.interview ?? ATLAS_INTERVIEW[r.id]);
  const interview = withIntel ? withIntel.interview ?? ATLAS_INTERVIEW[withIntel.id] ?? null : null;

  return {
    role,
    industry,
    slot,
    // 同一对上下游可能有多条交接，去重后留前三条——再多就成了整张图的抄写
    upstream: dedupe(upstream, (x) => x.from.zh + x.gives.zh).slice(0, 3),
    downstream: dedupe(downstream, (x) => x.to.zh + x.gives.zh).slice(0, 3),
    seats,
    interview,
  };
}

function dedupe<T>(list: T[], key: (x: T) => string): T[] {
  const seen = new Set<string>();
  return list.filter((x) => {
    const k = key(x);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * 跳到岗位地图，并且**落在这个岗位上**。
 *
 * 原来这里发的是 `?ind=<图 id>&slot=<环节 id>`，而 Atlas.tsx 只认 `?role=`，
 * 拿到 ind 的唯一动作是把它从地址栏里擦掉——所以点「打开这张运转图」的人一直是
 * 落在整张图的首页上，什么都没定位。用户点名过这一条。
 *
 * 现在发目录岗位 id（Atlas 认的那个）外加 `on=map`：`on=map` 让它落在运转图那一面，
 * 并把这个岗位对应的席位在图上选中亮出来。没有 `on=map` 时（⌘K 那条路）仍然是
 * 打开这个岗位的职级详情，行为不变。
 *
 * 这里只对**用户自己确认过**的那条机会岗位用（atlasRoleId 已经存下来了），
 * 不参与任何猜测——猜出来的候选照旧要他点一下，见本文件开头那条纪律。
 */
export function atlasHref(link: AtlasLink, oppId?: string): string {
  const opp = oppId ? `&opp=${encodeURIComponent(oppId)}` : "";
  return `/app/atlas?role=${encodeURIComponent(link.role.id)}&on=map${opp}`;
}

/**
 * 还没认定岗位时跳过去：带着招聘标题，落在搜索结果上。
 *
 * 「至少别把人丢在地图首页」——他手上有一个岗位名，图里有九百多个岗位，让他自己
 * 从头翻是把活推回给他。带上 q 之后落地就是这个名字搜出来的几条，他点一下认领。
 * 注意这仍然不是替他认定：给的是一列候选，选择权在他手上。
 */
export function atlasSearchHref(roleName: string, oppId?: string): string {
  const q = roleName.trim();
  const opp = oppId ? `${q ? "&" : "?"}opp=${encodeURIComponent(oppId)}` : "";
  return q ? `/app/atlas?q=${encodeURIComponent(q)}${opp}` : `/app/atlas${opp}`;
}
