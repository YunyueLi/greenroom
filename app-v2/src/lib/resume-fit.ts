/* ============================================================================
   职位匹配度：一个说得出理由、而且不会自己乱跳的百分比
   ----------------------------------------------------------------------------
   这一件与仓库里已有的两处**不是同一件事**，先说清边界，免得下次有人合并它们：

   · `job-match.ts` 的 `scoreHits()` 是**搜索结果初判**：一批八条，喂进去的是标题、
     公司、七百字摘要，出来一个数加两句话。它要的是快和便宜，判的是「这一条要不要
     再看一眼」。
   · `generate.ts` 走 `jd.judge` 时，模型除了逐条判断，还**顺手给了一个 fit 总分**。
     那个数是模型自己写的，同一份材料两次能差十几分，而且它跟下面那份逐条判断没有
     任何算术关系——逐条判断说三条 must 全命中，总分却可能给 62。
   · 这里做的是第三件：**拿着已经逐条判过的结果，把总分算出来**。

   ## 怎么压住抖动

   一个会自己变的百分比比没有百分比更糟：他第二天再打开看到 58，会以为自己的简历
   变差了。四道措施，从根上到表面：

   1. **数值一律由规则算，模型一个数字都不给。** 模型只回答每条要求是 strong /
      partial / gap 三选一，加一句依据。总分是 `Σ(权重×档位) / Σ(权重)` 算出来的。
      分类比打分稳得多——模型对「这条算不算命中」的看法相当一致，对「这值 73 还是
      68」则基本是掷骰子。
   2. **要求清单由规则切，不让模型自己抽。** 让模型顺手抽要求，等于每次跑的分母都
      不一样：这次切出 9 条、下次 12 条，分数必然跟着动。`splitRequirements()` 从
      招聘正文里按行切，同一段文字永远切出同一份清单。
   3. **算出来的数落到五分一档。** 一条 nice 要求从 partial 翻成 strong，原始分只动
      不到两个百分点，落档之后显示的数一模一样；而一条 must 翻档会动九个点，那是真
      分歧，该让他看见。档位吃掉噪声，留下信号。
   4. **同一对输入算过一次就存住。** 同一份简历、同一个岗位再问一次，直接返回上次
      那个结果——抖动连发生的机会都没有。缓存只在这一次会话里，不落盘：简历改了
      指纹就变，自然重算。

   还有一条没有默认打开：**多路取中位**（`passes` 参数）。跑三遍取每条要求的多数
   票，确实更稳，但它把一次调用变成三次，而产出只是一个数——不值这个价。留着口子，
   需要时调，默认一遍。

   ## 为什么要可解释

   一个光秃秃的 73% 没有用：他不知道该补什么，也没法判断这个数可不可信。所以
   `FitResult` 里数字和依据是同一份数据的两面——`hits` 是对上的那几条，`gaps` 第一
   条就是最大的缺口，`basis` 把算式的分子分母摆出来。界面不许只渲染 `score`。

   判不出来的时候 `score` 是 null，界面显示「未知」。超级简历给四条薪资差五倍的岗位
   一律 98%，那个数是装饰不是判断——宁可承认判不出来。
   ============================================================================ */

import { genJson } from "./gen";
import { ApiError } from "./api";
import type { RequirementMatch } from "../data/types";

export type FitStatus = "strong" | "partial" | "gap";
export type FitWeight = "must" | "strong" | "nice";

/** 逐条要求的判断。与 data/types 的 RequirementMatch 同形，这里不依赖它的可选字段 */
export interface FitLine {
  requirement: string;
  weight: FitWeight;
  status: FitStatus;
  /** 拿什么对上的；判 gap 时写缺在哪 */
  evidence: string;
}

/**
 * 硬门槛：规则判得准的那几样。
 *
 * 只收「判错了代价可以接受」的项。年限和学历在招聘正文里写法固定，正则认得住；
 * 地点只出 pass / unknown，永远不出 fail——「简历里没写这座城市」不等于他不能去，
 * 而一条误判的 fail 会把总分压到 45 以下，等于替他把这个岗位划掉。
 */
export interface FitGate {
  kind: "years" | "degree" | "location";
  /** 岗位要求的那一项，原文截出来 */
  need: string;
  /** 简历里对上的那一项，没有就空 */
  have: string;
  state: "pass" | "fail" | "unknown";
}

export interface FitBasis {
  /** 加权命中（分子） */
  covered: number;
  /** 权重总和（分母） */
  total: number;
  n: number;
  nStrong: number;
  nPartial: number;
  nGap: number;
  /** 触发过的封顶。界面把它说出来，否则「三条命中却只有 45 分」看着像 bug */
  cap?: "must-gap" | "gate";
}

export interface FitResult {
  /** 0–100，落在五分一档上。判不出来时是 null，界面显示「未知」 */
  score: number | null;
  band: "strong" | "fair" | "weak" | "unknown";
  /** 逐条判断，按权重从重到轻排 */
  lines: FitLine[];
  /** 对上的（strong） */
  hits: FitLine[];
  /** 沾边和缺的（partial / gap），第一条就是最大的缺口 */
  gaps: FitLine[];
  gates: FitGate[];
  basis: FitBasis;
  /** reuse = 用生成这条机会时判过的结果，没花调用；model = 这一次问的 */
  from: "reuse" | "model";
}

/** 要判的那个岗位。`Opportunity` 天然满足这个形状，搜出来的岗位补个 jd 也满足 */
export interface FitJob {
  company: string;
  role: string;
  location?: string;
  jd?: string;
  /** 生成这条机会时已经逐条判过的结果。有它就不再问模型 */
  requirements?: RequirementMatch[];
}

/* ---- 一、权重与档位：数值这一层的全部算术 -------------------------------------- */

/**
 * 权重。must 是门槛、nice 是加分，两者差五倍——一条「加分项：懂点 SQL」和一条
 * 「必须五年以上带团队经验」在总分里占同样的份量，算出来的数就没法看了。
 */
const W: Record<FitWeight, number> = { must: 5, strong: 3, nice: 1 };
/** 档位。partial 给一半：沾边确实值一点分，但把它当命中就是在骗自己 */
const V: Record<FitStatus, number> = { strong: 1, partial: 0.5, gap: 0 };

/** 五分一档。理由见文件头第 3 条 */
const STEP = 5;

/**
 * 三档的分界与 Discover 那一屏、与 job.score 的打分标准共用同一套数（70 / 45）。
 * 同一个人在两屏看到同一个岗位，一边写「值得投」一边写「观望」，比数字不准更伤。
 */
export function fitBand(score: number | null): FitResult["band"] {
  if (score === null) return "unknown";
  return score >= 70 ? "strong" : score >= 45 ? "fair" : "weak";
}

/**
 * 逐条判断 + 硬门槛 → 一个分数。**纯函数，同样的输入永远同样的输出。**
 *
 * 两道封顶是有意与 `jd.judge`、`job.score` 里写的标准对齐的：
 * · must 里有 gap 的不超过 70——必须项缺一条还给「值得投」，是在替他冒险；
 * · 硬门槛判定失败的不超过 45——学历年限对不上，其余再好也过不了初筛。
 */
export function scoreFit(lines: FitLine[], gates: FitGate[] = []): { score: number | null; basis: FitBasis } {
  const n = lines.length;
  const nStrong = lines.filter((l) => l.status === "strong").length;
  const nPartial = lines.filter((l) => l.status === "partial").length;
  const nGap = lines.filter((l) => l.status === "gap").length;
  const total = lines.reduce((s, l) => s + W[l.weight], 0);
  const covered = lines.reduce((s, l) => s + W[l.weight] * V[l.status], 0);
  const basis: FitBasis = { covered, total, n, nStrong, nPartial, nGap };
  /* 一条要求都切不出来（招聘正文只有一段公司介绍）——这时候没有任何依据，
     不给数。编一个 60 出来，他会拿它做决定。 */
  if (!n || total <= 0) return { score: null, basis };

  let raw = (covered / total) * 100;
  if (lines.some((l) => l.weight === "must" && l.status === "gap") && raw > 70) {
    raw = 70;
    basis.cap = "must-gap";
  }
  if (gates.some((g) => g.state === "fail") && raw > 45) {
    raw = 45;
    basis.cap = "gate";
  }
  const score = Math.max(0, Math.min(100, Math.round(raw / STEP) * STEP));
  return { score, basis };
}

/* ---- 二、要求清单：从招聘正文里按行切 ------------------------------------------ */

/** 「以下是要求」的信号。命中之后的行才收，之前的（公司介绍、职责描述）不收 */
const REQ_HEAD =
  /(任职|岗位|职位)?\s*(要求|资格|条件)|任职资格|我们(希望|期待)你|你需要具备|requirements?|qualifications?|what\s+(you|we)('|’)?ll?\s+(need|look)|about\s+you|who\s+you\s+are/i;
/** 「以下是职责」的信号。命中之后回到不收的状态 */
const DUTY_HEAD =
  /(工作|岗位|主要)?\s*职责|你将(负责|要做)|岗位描述|职位描述|responsibilities|what\s+you('|’)?ll?\s+do|the\s+role/i;
/** 行首的记号：项目符号或编号 */
const MARK = /^\s*(?:[-•·*▪‣◦]|\d+[.、)）]|[（(]\d+[)）])\s*/;
/** 加分项 */
const NICE = /加分|优先|更好|bonus|preferred|nice\s*to\s*have|a\s+plus/i;
/** 必须项 */
const MUST = /必须|必备|需具备|至少|不低于|硬性|required|must\s+have|minimum|at\s+least/i;

/**
 * 把招聘正文切成要求清单。**纯函数**，同一段文字永远切出同一份清单——分母稳了，
 * 分数才可能稳（文件头第 2 条）。
 *
 * 试过让模型抽（`jd.extract` 就是这么做的，那里有它的道理：要顺带把公司、地点、
 * 薪资一起抽出来）。用在这里不行：同一份 JD 两次抽出 9 条和 12 条，分母一变，
 * 分数必跟着变，而变化的原因跟这个人的简历毫无关系。
 */
export function splitRequirements(jd: string): { requirement: string; weight: FitWeight }[] {
  const lines = jd.split(/\r?\n/);
  const picked: { requirement: string; weight: FitWeight }[] = [];
  const seen = new Set<string>();
  let inReq = false;
  /* 一遍扫下来，先只收「要求」区里的行；这一区一条都没有再退回全文收带记号的行。
     很多岗位正文根本不分区，只有一串项目符号——那种情况全收才是对的。 */
  const collect = (raw: string) => {
    const body = raw.replace(MARK, "").trim();
    if (body.length < 4 || body.length > 200) return;
    const k = body.replace(/\s+/g, "").toLowerCase();
    if (seen.has(k)) return;
    seen.add(k);
    picked.push({ requirement: body, weight: NICE.test(body) ? "nice" : MUST.test(body) ? "must" : "strong" });
  };
  for (const raw of lines) {
    const s = raw.trim();
    if (!s) continue;
    /* 区段标题本身不当要求收进来。短行才算标题——一整句里提到「要求」两个字的
       不算，否则「我们对代码质量要求很高」会把后面整段职责拉进要求区。 */
    if (s.length <= 30 && REQ_HEAD.test(s)) {
      inReq = true;
      continue;
    }
    if (s.length <= 30 && DUTY_HEAD.test(s)) {
      inReq = false;
      continue;
    }
    if (inReq) collect(s);
  }
  if (!picked.length) {
    for (const raw of lines) if (MARK.test(raw)) collect(raw);
  }
  /* 十四条封顶。再多，逐条判断的输出会被长度截断，整次调用白跑（job-match.ts
     里那批「六十条里四十八条没分」就是被截断截出来的）。按权重留重的。 */
  const order: FitWeight[] = ["must", "strong", "nice"];
  return picked.length <= 14
    ? picked
    : [...picked].sort((a, b) => order.indexOf(a.weight) - order.indexOf(b.weight)).slice(0, 14);
}

/* ---- 三、硬门槛：规则判得准的那三样 -------------------------------------------- */

const YEARS_JD = /(\d{1,2})\s*年(?:以上|及以上)?(?:的)?(?:相关)?(?:工作)?经[验历]|(\d{1,2})\s*\+?\s*years?/i;
const DEG_ORDER = ["大专", "本科", "硕士", "博士"] as const;
const DEG_PAT: [(typeof DEG_ORDER)[number], RegExp][] = [
  ["大专", /大专|专科|associate/i],
  ["本科", /本科|学士|bachelor|b\.?s\.?c?\b|undergraduate/i],
  ["硕士", /硕士|研究生|master|m\.?s\.?c?\b|mba/i],
  ["博士", /博士|ph\.?\s?d|doctora/i],
];

/** 一段文字里要求的最高学历档。没提到就是 null */
function degreeOf(text: string): (typeof DEG_ORDER)[number] | null {
  let best: (typeof DEG_ORDER)[number] | null = null;
  for (const [name, re] of DEG_PAT) {
    if (re.test(text) && (!best || DEG_ORDER.indexOf(name) > DEG_ORDER.indexOf(best))) best = name;
  }
  return best;
}

/**
 * 简历里的工作年限，按最早和最晚的年份估。
 *
 * 这是估，不是算：教育经历的年份也会被算进去，中间的空档也算在里面。所以它只用来
 * 判「明显不够」——要求八年而全部年份跨度只有两年，那是真的不够；差一年半年的
 * 一律不判 fail（见 `gatesFor` 里的两年余量）。
 */
function resumeYears(resume: string): number | null {
  const ys = [...resume.matchAll(/(19|20)\d{2}/g)].map((m) => Number(m[0])).filter((y) => y >= 1960 && y <= 2100);
  if (ys.length < 2) return null;
  return Math.max(...ys) - Math.min(...ys);
}

/** 硬门槛。判不出来一律 unknown，不猜 */
export function gatesFor(job: FitJob, resume: string): FitGate[] {
  const jd = [job.jd ?? "", ...(job.requirements ?? []).map((r) => r.requirement)].join("\n");
  const out: FitGate[] = [];

  const my = YEARS_JD.exec(jd);
  if (my) {
    const need = Number(my[1] ?? my[2]);
    const have = resumeYears(resume);
    /* 两年余量：这个 have 是按年份跨度估的，本来就偏松也偏糙。差在余量里的
       一律不判 fail——一条误判的硬门槛会把总分直接压到 45 以下。 */
    out.push({
      kind: "years",
      need: my[0].trim(),
      have: have === null ? "" : String(have),
      state: have === null ? "unknown" : have + 2 >= need ? "pass" : "fail",
    });
  }

  const needDeg = degreeOf(jd);
  if (needDeg) {
    const haveDeg = degreeOf(resume);
    out.push({
      kind: "degree",
      need: needDeg,
      have: haveDeg ?? "",
      state: !haveDeg ? "unknown" : DEG_ORDER.indexOf(haveDeg) >= DEG_ORDER.indexOf(needDeg) ? "pass" : "fail",
    });
  }

  /* 地点只出 pass / unknown。「简历里没写北京」不等于他不去北京——很多人简历上
     根本不写城市，或者写的是现居地而不是意向地。这一项判 fail 的代价（把岗位划掉）
     远大于收益（提醒一句），所以不判。 */
  const city = (job.location ?? "").split(/[,，、/·]/)[0].trim();
  if (city && city.length <= 12) {
    out.push({ kind: "location", need: city, have: resume.includes(city) ? city : "", state: resume.includes(city) ? "pass" : "unknown" });
  }
  return out;
}

/* ---- 四、逐条判断：模型只回三选一 ---------------------------------------------- */

interface Vote {
  i?: number;
  status?: string;
  evidence?: string;
}

const STATUSES: FitStatus[] = ["strong", "partial", "gap"];
const asStatus = (v: unknown): FitStatus => (STATUSES.includes(String(v) as FitStatus) ? (String(v) as FitStatus) : "gap");

/**
 * 多路取中位：同一批要求判 N 遍，每条取多数票。平票取更保守的那一档。
 *
 * 默认不开（`passes` 默认 1）。它确实更稳，但把一次调用变成三次，而产出只是一个
 * 数——不值这个价。留在这里是因为「这条要求到底算不算命中」偶尔真的会翻档，将来
 * 如果把匹配度摆到更要紧的位置（比如自动决定投不投），再打开它。
 */
export function mergeVotes(rounds: FitStatus[][]): FitStatus[] {
  if (!rounds.length) return [];
  const n = Math.max(...rounds.map((r) => r.length));
  const out: FitStatus[] = [];
  for (let i = 0; i < n; i++) {
    const tally = new Map<FitStatus, number>();
    for (const r of rounds) {
      const s = r[i];
      if (s) tally.set(s, (tally.get(s) ?? 0) + 1);
    }
    let best: FitStatus = "gap";
    let bestN = -1;
    /* 按 strong → partial → gap 的顺序比，`>` 而不是 `>=`，所以平票时留在
       更保守的那一档（后来的不顶掉前面的，而循环是从保守往激进走的反向）。 */
    for (const s of ["gap", "partial", "strong"] as FitStatus[]) {
      const c = tally.get(s) ?? 0;
      if (c > bestN) {
        bestN = c;
        best = s;
      }
    }
    out.push(best);
  }
  return out;
}

/** 同一对输入算过就存住（文件头第 4 条）。只在这一次会话里，不落盘 */
const CACHE = new Map<string, FitResult>();

function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

const WEIGHT_ORDER: FitWeight[] = ["must", "strong", "nice"];
const byWeight = (a: FitLine, b: FitLine) => WEIGHT_ORDER.indexOf(a.weight) - WEIGHT_ORDER.indexOf(b.weight);

function assemble(lines: FitLine[], gates: FitGate[], from: FitResult["from"]): FitResult {
  const sorted = [...lines].sort(byWeight);
  const { score, basis } = scoreFit(sorted, gates);
  return {
    score,
    band: fitBand(score),
    lines: sorted,
    hits: sorted.filter((l) => l.status === "strong"),
    /* 缺口在前、沾边在后，再按权重——第一条就是「最大的缺口」，界面直接取 [0] */
    gaps: sorted
      .filter((l) => l.status !== "strong")
      .sort((a, b) => (a.status === b.status ? byWeight(a, b) : a.status === "gap" ? -1 : 1)),
    gates,
    basis,
    from,
  };
}

export interface FitOpts {
  signal?: AbortSignal;
  /** 判几遍取多数票。默认 1，理由见 mergeVotes 上面那段 */
  passes?: number;
  /** 绕开缓存重算一遍。给界面上的「重新判一次」用 */
  fresh?: boolean;
}

/**
 * 算一个岗位的匹配度。
 *
 * 两条路：
 * · 这条机会生成时已经逐条判过（`job.requirements` 非空）——直接拿来算，
 *   **不花任何调用，而且同一份数据永远算出同一个数**。这是最稳的一条路，
 *   所以放在最前面。
 * · 只有招聘正文——规则切要求清单，模型逐条判三选一，再算。
 */
export async function assessFit(job: FitJob, resume: string, opts: FitOpts = {}): Promise<FitResult> {
  if (!resume.trim()) throw new ApiError("no-resume", "no resume");
  const gates = gatesFor(job, resume);

  const judged = (job.requirements ?? []).filter((r) => r?.requirement && r?.status);
  if (judged.length) {
    return assemble(
      judged.map((r) => ({
        requirement: r.requirement,
        weight: (r.weight ?? "strong") as FitWeight,
        status: r.status as FitStatus,
        evidence: r.evidence ?? "",
      })),
      gates,
      "reuse"
    );
  }

  const reqs = splitRequirements(job.jd ?? "");
  if (!reqs.length) return assemble([], gates, "model");

  const key = hash([job.company, job.role, JSON.stringify(reqs), resume].join(" "));
  if (!opts.fresh) {
    const hit = CACHE.get(key);
    if (hit) return hit;
  }

  const brief = [
    `# 目标岗位\n${job.company} — ${job.role}${job.location ? `（${job.location}）` : ""}`,
    `\n# 这个岗位的要求（编号固定，照编号回）\n` + reqs.map((r, i) => `${i + 1}. [${r.weight}] ${r.requirement}`).join("\n"),
    `\n# 候选人的简历\n${resume.slice(0, 8000)}`,
  ].join("\n");

  const passes = Math.max(1, Math.min(5, opts.passes ?? 1));
  const rounds = await Promise.all(
    Array.from({ length: passes }, async () => {
      const r = await genJson<{ items?: Vote[] }>("resume.fit", { brief }, { signal: opts.signal, timeoutMs: 120_000 });
      const byIndex = new Map<number, Vote>();
      for (const v of r.items ?? []) if (Number.isFinite(Number(v?.i))) byIndex.set(Number(v.i), v);
      return byIndex;
    })
  );

  const merged = mergeVotes(rounds.map((m) => reqs.map((_, i) => asStatus(m.get(i + 1)?.status))));
  const lines: FitLine[] = reqs.map((r, i) => ({
    requirement: r.requirement,
    weight: r.weight,
    status: merged[i] ?? "gap",
    /* 依据取第一遍那一句。多路只用来定档位，句子不合并——两句话拼在一起读着像
       两个人在说话。 */
    evidence: String(rounds[0].get(i + 1)?.evidence ?? "").trim(),
  }));

  const out = assemble(lines, gates, "model");
  CACHE.set(key, out);
  return out;
}

/** 测试与「重新判一次」用。生产路径不该调它 */
export function clearFitCache() {
  CACHE.clear();
}
