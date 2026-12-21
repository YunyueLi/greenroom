import type { Opportunity, Stage, Risk } from "../data/types";
import type { Lang } from "../i18n";

export type OppX = Opportunity;

/* ---------------------------------------------------------------- 阶段次序 --
   阶段是有序流程，不是普通单选：排序按离 Offer 还有几步排，不按字母。
   已关闭是终点，排在最后（负值）。 */
export const STAGE_RANK: Record<Stage, number> = {
  offer: 6,
  interviewing: 5,
  screening: 4,
  applied: 3,
  tailored: 2,
  matched: 1,
  sourced: 0,
  closed: -1,
};
export const ALL_STAGES: Stage[] = [
  "sourced",
  "matched",
  "tailored",
  "applied",
  "screening",
  "interviewing",
  "offer",
  "closed",
];
export const RISK_RANK: Record<Risk, number> = { low: 0, medium: 1, high: 2 };
export const ALL_RISKS: Risk[] = ["high", "medium", "low"];

/* ============================================================ 薪资折算 ==== */
/* 汇率表：只用来把不同币种的薪资折成一个能比大小的数。
   写死一份中间价、并在悬停时说明按哪个月折的，是有意的：这里要的是「谁给得多」
   的相对次序，不是报价。去拉实时汇率意味着这一屏要联网、要缓存、还要应付拉不到
   的情况，而百分之几的误差不会改变次序。 */
export const FX_AT = "2026-08";
const FX: Record<string, number> = {
  CNY: 1,
  USD: 7.2,
  SGD: 5.4,
  HKD: 0.92,
  EUR: 7.8,
  GBP: 9.2,
  JPY: 0.048,
  AUD: 4.7,
  CAD: 5.3,
  TWD: 0.22,
  KRW: 0.0053,
};

/** 一条薪资的可比值。折算完统一是「人民币年薪」，只用于排序与筛选。 */
export interface CompValue {
  currency: string;
  /** 原币种的年薪（区间取中值） */
  amount: number;
  /** 折成人民币之后的年薪 */
  cny: number;
}

/**
 * 把一句人写的薪资读成一个能比大小的数。
 *
 * 数据里这一列是自由文本，而且中英两版长得不一样：`S$180–220k + equity` 与
 * `S$18–22万 + 期权` 是同一条。所以四件事分开做——先切掉加号后面的附加项
 * （期权、carry、百分比），再认币种，再认数字和量词（k / M / 万 / 亿），
 * 区间取中值。中英两版必须折出同一个数，这一条在 check-pipeline 里有断言。
 *
 * 认不出来就返回 null，不猜。「未披露」「Base + carry」「—」都属于这一类，
 * 排序时统一排在最后，而不是当成 0——0 和「没说」是两回事。
 */
export function parseComp(raw: string): CompValue | null {
  const s = (raw ?? "").trim();
  if (!s || /^[—–-]+$/.test(s)) return null;
  /* 加号后面是附加项（期权、carry、0.4%），不是薪资本身；百分比单独再抹一次，
     免得写成「210k, 0.4%」时把 0.4 也读进来 */
  const head = s.split("+")[0].replace(/\d+(?:\.\d+)?\s*%/g, " ");

  /* 顺序是有讲究的：`US$` 里含着 `S$`，先试新元就会把美元读成新元
     （check-pipeline 第一条断言就是抓这个的）。所以长的、更具体的写法排在前面。 */
  const currency = /US\$|USD|美元/i.test(head)
    ? "USD"
    : /HK\$|HKD|港[元币]/i.test(head)
      ? "HKD"
      : /S\$|SGD|新元/i.test(head)
        ? "SGD"
        : /[¥￥]|CNY|RMB|人民币/i.test(head)
          ? "CNY"
          : /€|EUR|欧元/i.test(head)
            ? "EUR"
            : /£|GBP|英镑/i.test(head)
              ? "GBP"
              : /A\$|AUD/i.test(head)
                ? "AUD"
                : /C\$|CAD/i.test(head)
                  ? "CAD"
                  : /NT\$|TWD/i.test(head)
                    ? "TWD"
                    : /[¥￥]|JPY|日元/i.test(head)
                      ? "JPY"
                      : /₩|KRW|韩元/i.test(head)
                        ? "KRW"
                        : /\$/.test(head)
                          ? "USD"
                          : "CNY"; // 只写数字不写币种，按本地币算

  const UNIT: Record<string, number> = { k: 1e3, m: 1e6, 万: 1e4, 亿: 1e8 };
  const hits: { n: number; u?: number }[] = [];
  for (const m of head.matchAll(/(\d+(?:\.\d+)?)\s*([kKmM万亿])?/g)) {
    const n = parseFloat(m[1]);
    if (!Number.isFinite(n)) continue;
    const u = m[2] ? UNIT[m[2].toLowerCase() === "k" ? "k" : m[2].toLowerCase() === "m" ? "m" : m[2]] : undefined;
    hits.push({ n, u });
  }
  if (!hits.length) return null;
  /* 「180–220k」只有后一个数带 k，两个数用同一个量词；「900k–1.1M」各带各的。
     所以缺量词的取全串里最后出现的那个。 */
  const lastUnit = [...hits].reverse().find((h) => h.u)?.u ?? 1;
  const vals = hits.map((h) => h.n * (h.u ?? lastUnit));
  const amount = vals.reduce((a, b) => a + b, 0) / vals.length; // 区间取中值
  if (!(amount > 0)) return null;
  return { currency, amount, cny: amount * (FX[currency] ?? 1) };
}

/** 折算结果写成人话，供悬停说明用 */
export function compHint(v: CompValue, lang: Lang): string {
  return lang === "zh" ? `¥${(v.cny / 1e4).toFixed(0)} 万` : `CN¥${Math.round(v.cny).toLocaleString("en-US")}`;
}

/* ============================================================ 截止日 ====== */
const EN_MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** 一条待办的截止时间。hasTime 决定「过没过期」是按时刻算还是按整天算。 */
export interface DueAt {
  ms: number;
  hasTime: boolean;
}

/**
 * 把「下一步」上的截止时间读成时间戳。
 *
 * nextAction.due 一直只是给人看的字符串（`Today 18:00`、`今天 18:00`、`Jul 12`、
 * `7月12日`），比不了先后，所以以前「按截止排」这件事根本做不了，逾期也看不出来。
 * 这里做两手：新写入的走 dueAt（ISO，行内改日期时一并写），老数据尽力认——认得出
 * 就能排能标逾期，认不出就老实空着，不编一个日期出来。
 *
 * 只写月日不写年时按最近的那一年算：往前超过半年的，更可能是明年的日子。
 */
export function parseDue(raw?: string, iso?: string, now = Date.now()): DueAt | null {
  if (iso) {
    const t = Date.parse(iso);
    if (Number.isFinite(t)) return { ms: t, hasTime: /[T ]\d{2}:/.test(iso) };
  }
  const s = (raw ?? "").trim();
  if (!s) return null;
  const low = s.toLowerCase();
  const time = s.match(/(\d{1,2}):(\d{2})/);
  const hasTime = !!time;
  const withTime = (d: Date) => {
    if (time) d.setHours(parseInt(time[1], 10), parseInt(time[2], 10), 0, 0);
    else d.setHours(23, 59, 59, 0);
    return { ms: d.getTime(), hasTime };
  };

  const isoHit = low.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoHit) {
    return withTime(new Date(+isoHit[1], +isoHit[2] - 1, +isoHit[3]));
  }
  if (/今天|today/.test(low)) return withTime(new Date(now));
  if (/明天|tomorrow/.test(low)) {
    const d = new Date(now);
    d.setDate(d.getDate() + 1);
    return withTime(d);
  }

  let month = -1;
  let day = -1;
  let year = -1;
  const zh = s.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?/);
  if (zh) {
    month = +zh[1] - 1;
    day = +zh[2];
    const y = s.match(/(\d{4})\s*年/);
    if (y) year = +y[1];
  } else {
    const en = low.match(/\b([a-z]{3})[a-z]*\.?\s+(\d{1,2})\b/);
    if (en && EN_MONTHS.includes(en[1])) {
      month = EN_MONTHS.indexOf(en[1]);
      day = +en[2];
      const y = s.match(/\b(20\d{2})\b/);
      if (y) year = +y[1];
    }
  }
  if (month < 0 || day < 1) return null;
  const base = new Date(now);
  const d = new Date(year > 0 ? year : base.getFullYear(), month, day);
  // 没写年份时：往前超过半年的按明年算（截止日通常不会是半年前的事）
  if (year < 0 && d.getTime() < now - 183 * 864e5) d.setFullYear(d.getFullYear() + 1);
  return withTime(d);
}

/** 今天零点。逾期是按「整天」判的：只写了日期没写时刻的那些，当天不算过期。 */
export function startOfToday(now = Date.now()): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function isOverdue(due: DueAt | null, now = Date.now()): boolean {
  if (!due) return false;
  return due.hasTime ? due.ms < now : due.ms < startOfToday(now);
}

export function fmtDate(ms: number, lang: Lang): string {
  const d = new Date(ms);
  return lang === "zh"
    ? `${d.getMonth() + 1}月${d.getDate()}日`
    : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** <input type="date"> 认的写法 */
export function toDateInput(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/* ============================================================ 匹配度解释 == */
/**
 * 匹配分背后的依据。
 *
 * 这是留给「带解释的分数」那条线的取数口：现在从机会自带的 fitFactors 和
 * requirements 现算——对上的挑权重最高的几条，缺口挑「必须有却没有」的第一条。
 * 真正的解释接口做好之后，只换这一个函数的实现，表格里的调用处不用动。
 */
export interface FitExplain {
  matched: string[];
  gap?: string;
  factors: { label: string; score: number }[];
}
export function explainFit(o: Opportunity, currentFit: number | null): FitExplain | null {
  if (currentFit === null) return null;
  const W = { must: 0, strong: 1, nice: 2 } as const;
  const matched = o.requirements
    .filter((r) => r.status === "strong")
    .sort((a, b) => W[a.weight] - W[b.weight])
    .slice(0, 3)
    .map((r) => r.requirement);
  const gap =
    o.requirements.filter((r) => r.status === "gap").sort((a, b) => W[a.weight] - W[b.weight])[0]?.requirement ??
    o.requirements.filter((r) => r.status === "partial").sort((a, b) => W[a.weight] - W[b.weight])[0]?.requirement;
  return {
    matched,
    gap,
    factors: o.fitFactors.slice(0, 4).map((f) => ({ label: f.label, score: f.score })),
  };
}

/* ============================================================ 列 ========= */
export type ColId =
  | "company"
  | "role"
  | "stage"
  | "fit"
  | "next"
  | "due"
  | "comp"
  | "risk"
  | "city"
  | "source"
  | "applied"
  | "updated"
  | "tags"
  | "note";

export interface ColDef {
  id: ColId;
  /** 词典键 */
  k: string;
  w: number;
  /** 拖到最窄不能再窄 */
  min: number;
  /** 身份列：永远第一、不能隐藏、不能拖走 */
  fixed?: boolean;
  /** 数字列：值右对齐，列头也跟着右对齐（两边不齐会看着像错行） */
  num?: boolean;
}

/* 默认宽度是量出来的，不是拍的：默认露出来的那八列加起来，要在 14 寸笔电
   （内容区约 1152）里放得下，让「下一步」那一列还剩得下两百来像素——它是这一屏
   的主角，缩到一百五就只能读半句。 */
export const COLS: ColDef[] = [
  { id: "company", k: "col_company", w: 180, min: 130, fixed: true },
  { id: "role", k: "col_role", w: 150, min: 100 },
  { id: "stage", k: "col_stage", w: 148, min: 144 },
  { id: "fit", k: "col_fit", w: 68, min: 60, num: true },
  { id: "next", k: "col_next", w: 220, min: 140 },
  /* 116 而不是 100：英文的「Jul 12 overdue」比中文的「7月12日 逾期」长一截，
     按中文量出来的宽度会把 overdue 切掉半个词 */
  { id: "due", k: "pt_col_due", w: 116, min: 88 },
  { id: "comp", k: "pt_col_comp", w: 128, min: 96 },
  { id: "risk", k: "col_risk", w: 150, min: 96 },
  { id: "city", k: "pt_col_city", w: 116, min: 80 },
  { id: "source", k: "pt_col_source", w: 140, min: 90 },
  { id: "applied", k: "pt_col_applied", w: 104, min: 84, num: true },
  { id: "updated", k: "col_updated", w: 96, min: 80, num: true },
  { id: "tags", k: "pt_col_tags", w: 170, min: 100 },
  { id: "note", k: "pt_col_note", w: 200, min: 120 },
];
export const COL_BY_ID = new Map(COLS.map((c) => [c.id, c]));
export const DEFAULT_ORDER: ColId[] = COLS.map((c) => c.id);
/* 默认露出来的八列，是「他每天真的要看的」那几样。其余的在列面板里随时打开——
   一上来铺十四列，第一眼就要横滑，那不是台账，是数据库导出。 */
export const DEFAULT_HIDDEN: ColId[] = ["risk", "city", "source", "applied", "tags", "note"];

/* ============================================================ 筛选 ======= */
export type FieldId = "stage" | "risk" | "fit" | "comp" | "due" | "company" | "role" | "city" | "source" | "tag" | "origin";
export type OpId = "in" | "notin" | "gte" | "lte" | "unset" | "has" | "hasnot" | "within" | "overdue" | "is";
export type FieldKind = "enum" | "num" | "text" | "date" | "origin";

export interface Cond {
  id: string;
  field: FieldId;
  op: OpId;
  /** 枚举存多选，其余存一个串（数字也存串，编辑时才是输入框） */
  v: string[];
}

export const FIELD_KIND: Record<FieldId, FieldKind> = {
  stage: "enum",
  risk: "enum",
  fit: "num",
  comp: "num",
  due: "date",
  company: "text",
  role: "text",
  city: "text",
  source: "text",
  tag: "text",
  origin: "origin",
};
export const FIELD_KEY: Record<FieldId, string> = {
  stage: "col_stage",
  risk: "col_risk",
  fit: "col_fit",
  comp: "pt_col_comp",
  due: "pt_col_due",
  company: "col_company",
  role: "col_role",
  city: "pt_col_city",
  source: "pt_col_source",
  tag: "pt_col_tags",
  origin: "pt_f_origin",
};
export const OPS_BY_KIND: Record<FieldKind, OpId[]> = {
  enum: ["in", "notin"],
  num: ["gte", "lte", "unset"],
  text: ["has", "hasnot"],
  date: ["within", "overdue", "unset"],
  origin: ["is"],
};
export const OP_KEY: Record<OpId, string> = {
  in: "pt_op_in",
  notin: "pt_op_notin",
  gte: "pt_op_gte",
  lte: "pt_op_lte",
  unset: "pt_op_unset",
  has: "pt_op_has",
  hasnot: "pt_op_hasnot",
  within: "pt_op_within",
  overdue: "pt_op_overdue",
  is: "pt_op_is",
};

/** 一条条件命中与否。看不懂的条件一律放行——筛选不该把人锁在空列表里。 */
export function condPass(o: OppX, c: Cond, now: number, resolveFit: PipelineTableRuntime["currentFit"]): boolean {
  const txt = (s: string | undefined, q: string) => (s ?? "").toLowerCase().includes(q.toLowerCase());
  const q = c.v[0] ?? "";
  switch (c.field) {
    case "stage":
      return c.op === "notin" ? !c.v.includes(o.stage) : c.v.length === 0 || c.v.includes(o.stage);
    case "risk":
      return c.op === "notin" ? !c.v.includes(o.risk.level) : c.v.length === 0 || c.v.includes(o.risk.level);
    case "fit": {
      const currentFit = resolveFit(o);
      const scored = currentFit !== null;
      if (c.op === "unset") return !scored;
      if (!q) return true;
      if (!scored) return false;
      return c.op === "gte" ? currentFit! >= +q : currentFit! <= +q;
    }
    case "comp": {
      const v = parseComp(o.comp);
      if (c.op === "unset") return !v;
      if (!q) return true;
      if (!v) return false;
      // 输入按「万元人民币」填，比让人敲一串零好记
      return c.op === "gte" ? v.cny >= +q * 1e4 : v.cny <= +q * 1e4;
    }
    case "due": {
      const d = parseDue(o.nextAction.due, o.dueAt, now);
      if (c.op === "unset") return !d;
      if (c.op === "overdue") return isOverdue(d, now);
      if (!d) return false;
      const days = q ? +q : 7;
      return d.ms <= now + days * 864e5;
    }
    case "company":
      return c.op === "hasnot" ? !txt(o.company, q) : !q || txt(o.company, q);
    case "role":
      return c.op === "hasnot" ? !txt(o.role, q) : !q || txt(o.role, q);
    case "city":
      return c.op === "hasnot" ? !txt(o.location, q) : !q || txt(o.location, q);
    case "source":
      return c.op === "hasnot" ? !txt(o.source, q) : !q || txt(o.source, q);
    case "tag": {
      const hit = o.tags.some((tg) => txt(tg, q));
      return c.op === "hasnot" ? !hit : !q || hit;
    }
    case "origin":
      return q === "sample" ? !!o.sample : !o.sample;
    default:
      return true;
  }
}

/* ============================================================ 分组 ======= */
export type GroupBy = "none" | "stage" | "company" | "city" | "fitband";
export const FIT_BANDS: { id: string; k: string; min: number }[] = [
  { id: "b85", k: "pt_band_high", min: 85 },
  { id: "b75", k: "pt_band_good", min: 75 },
  { id: "b65", k: "pt_band_mid", min: 65 },
  { id: "b0", k: "pt_band_low", min: 0 },
];
export function fitBand(o: Opportunity, resolveFit: PipelineTableRuntime["currentFit"]): string {
  const currentFit = resolveFit(o);
  if (currentFit === null) return "none";
  return FIT_BANDS.find((b) => currentFit >= b.min)?.id ?? "b0";
}

/* ============================================================ 存下来的状态 = */
/* 存法沿用 shell 那套界面偏好的通路（localStorage 里一个 gr_ 开头的键，读的时候
   校验、坏了就回默认），不另起一套。为什么不进工作区（data/store）：列宽、列序、
   显隐这些是「这台设备上这个人怎么看」，不是他的求职资料；工作区那份要跟着云同步
   走，塞进去等于让每台设备互相改对方的列宽。存下来的视图将来若要跨设备，再整体
   搬进工作区，那时是加一层，不是推倒重来。 */
const PREF_KEY = "gr_pipe_table";
const VIEWS_KEY = "gr_pipe_views";
const PREF_V = 1;

export interface TableState {
  sort: { key: ColId; dir: "asc" | "desc" } | null;
  group: GroupBy;
  hidden: ColId[];
  order: ColId[];
  widths: Partial<Record<ColId, number>>;
  conds: Cond[];
  collapsed: string[];
}
export interface SavedView {
  id: string;
  name: string;
  state: TableState;
}

export const DEFAULT_STATE: TableState = {
  sort: { key: "fit", dir: "desc" },
  group: "none",
  hidden: DEFAULT_HIDDEN,
  order: DEFAULT_ORDER,
  widths: {},
  conds: [],
  collapsed: [],
};

/** 存下来的东西不能假定合法：任何一处读不动就整份回到默认，不留半截状态。 */
function sane(x: unknown): TableState {
  const s = x as Partial<TableState> | null;
  if (!s || typeof s !== "object") return DEFAULT_STATE;
  const known = (id: unknown): id is ColId => typeof id === "string" && COL_BY_ID.has(id as ColId);
  const order = Array.isArray(s.order) ? s.order.filter(known) : [];
  // 版本更新加了新列时，存档里没有的补到末尾，不让新列凭空消失
  for (const c of DEFAULT_ORDER) if (!order.includes(c)) order.push(c);
  return {
    sort:
      s.sort && known(s.sort.key) && (s.sort.dir === "asc" || s.sort.dir === "desc")
        ? { key: s.sort.key, dir: s.sort.dir }
        : null,
    group: (["none", "stage", "company", "city", "fitband"] as GroupBy[]).includes(s.group as GroupBy)
      ? (s.group as GroupBy)
      : "none",
    hidden: Array.isArray(s.hidden) ? s.hidden.filter(known).filter((c) => !COL_BY_ID.get(c)?.fixed) : [],
    order,
    widths: s.widths && typeof s.widths === "object" ? (s.widths as Partial<Record<ColId, number>>) : {},
    conds: Array.isArray(s.conds)
      ? (s.conds as Cond[]).filter((c) => c && FIELD_KIND[c.field] && Array.isArray(c.v))
      : [],
    collapsed: Array.isArray(s.collapsed) ? (s.collapsed as string[]).filter((c) => typeof c === "string") : [],
  };
}

export function loadState(preferences: PipelineTableRuntime["preferences"]): TableState {
  try {
    const raw = preferences.getItem(PREF_KEY);
    if (!raw) return DEFAULT_STATE;
    const parsed = JSON.parse(raw) as { v?: number; state?: unknown };
    if (parsed?.v !== PREF_V) return DEFAULT_STATE;
    return sane(parsed.state);
  } catch {
    return DEFAULT_STATE;
  }
}
export function saveState(s: TableState, preferences: PipelineTableRuntime["preferences"]) {
  try {
    preferences.setItem(PREF_KEY, JSON.stringify({ v: PREF_V, state: s }));
  } catch {
    /* 配额满或隐私模式禁写：这一轮改动仍在内存里，只是关掉页面会丢 */
  }
}
export function loadViews(preferences: PipelineTableRuntime["preferences"]): SavedView[] {
  try {
    const raw = preferences.getItem(VIEWS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { v?: number; views?: unknown };
    if (parsed?.v !== PREF_V || !Array.isArray(parsed.views)) return [];
    return (parsed.views as SavedView[])
      .filter((v) => v && typeof v.id === "string" && typeof v.name === "string")
      .map((v) => ({ id: v.id, name: v.name, state: sane(v.state) }));
  } catch {
    return [];
  }
}
export function saveViews(list: SavedView[], preferences: PipelineTableRuntime["preferences"]) {
  try {
    preferences.setItem(VIEWS_KEY, JSON.stringify({ v: PREF_V, views: list }));
  } catch {
    /* 同上 */
  }
}

/** 两套设置是不是同一套（判断「视图有改动没存」） */
export function sameState(a: TableState, b: TableState): boolean {
  const norm = (s: TableState) =>
    JSON.stringify({
      sort: s.sort,
      group: s.group,
      hidden: [...s.hidden].sort(),
      order: s.order,
      widths: s.widths,
      conds: s.conds.map((c) => ({ f: c.field, o: c.op, v: [...c.v].sort() })),
    });
  return norm(a) === norm(b);
}

/** Host-owned effects; the table owns only interaction state and rendering. */
export interface PipelineTableRuntime {
  currentFit: (opportunity: Opportunity) => number | null;
  update: (id: string, patch: Partial<Opportunity>) => void;
  remove: (id: string) => void;
  changeStage: (opportunity: Opportunity, to: Stage) => boolean;
  openOpportunity: (id: string) => void;
  prepareInterview: (opportunity: Opportunity) => void;
  warmOpportunity: () => void;
  toast: (message: string, options: { tone: "success" }) => void;
  preferences: Pick<Storage, "getItem" | "setItem">;
}

export function moveCol(order: ColId[], hidden: ColId[], from: number, to: number): ColId[] {
  const vis = order.filter((id) => !hidden.includes(id));
  if (from === to || from < 0 || to < 0 || from >= vis.length || to >= vis.length) return order;
  const moved = vis[from];
  const rest = vis.filter((_, i) => i !== from);
  rest.splice(to, 0, moved);
  // 隐藏的那些按原相对次序补回去，免得一显示回来就跑到最后
  const out: ColId[] = [];
  let vi = 0;
  for (const id of order) {
    if (hidden.includes(id)) out.push(id);
    else out.push(rest[vi++]);
  }
  return out;
}

/* 第一下点列头按这一列「最有用的方向」排：分高的在前、A→Z、离 Offer 近的在前、
   风险大的在前、快到期的在前、给得多的在前、动得最近的在前。再点一下翻过来。 */
export const SORT_DEFAULT_DIR: Partial<Record<ColId, "asc" | "desc">> = {
  company: "asc",
  role: "asc",
  stage: "desc",
  fit: "desc",
  next: "asc",
  due: "asc",
  comp: "desc",
  risk: "desc",
  city: "asc",
  source: "asc",
  applied: "desc",
  updated: "desc",
  tags: "asc",
  note: "asc",
};


export function appliedMs(o: OppX): number | null {
  if (o.appliedAt) {
    const t = Date.parse(o.appliedAt);
    if (Number.isFinite(t)) return t;
  }
  return null;
}

