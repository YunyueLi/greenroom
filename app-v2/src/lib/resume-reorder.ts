/* ============================================================================
   简历智能排序：按目标岗位重排，一个字都不改
   ----------------------------------------------------------------------------
   超级简历工具条上有一颗「智能排序」，点下去直接把他的模块重排了，没有预览也没有
   撤销（他们整个编辑器就没有文档级撤销）。逆向拆解那份文档里已经写定我们怎么做：
   **给建议，他一键采纳，能撤回。不替他决定经历该按什么顺序讲。**

   ## 「不许改事实」是靠结构挡的，不是靠提示词自觉

   这一条如果只写在提示词里，迟早会被越过——模型顺手把一条要点润色一下，谁也不会
   发现，而他会把那句话拿去面试。所以这里三道都是结构性的：

   1. **没有模型。** 整个文件是纯函数，一次调用都不发。排序要的是「哪一段跟这个
      岗位更沾边」，那是词面匹配算得出来的，不需要模型，也就不存在被改写的机会。
   2. **计划里装不下文字。** `ReorderPlan` 只有下标数组和条目指纹，**没有任何一个
      能放替换文本的字段**。就算有人给 `applyReorder` 传一份恶意的计划，它能做的
      最坏的事也只是把顺序排乱。
   3. **应用完再验一遍。** `applyReorder` 只搬运原对象里的字符串引用，搬完用
      `sameFacts()` 把改前改后的全部文字取出来排序对照，有一个字不一样就整个退回
      原稿。这一层是防我自己写错，不是防外面。

   改写是「定制简历」那条线的事（`lib/tailor.ts`，逐条 diff、逐条采纳、每条带
   「为什么这么改」）。两条线不许合并。

   ## 不做模块级重排

   「哪一段经历往前提」说的是条目，不是模块。模块的先后（教育放前面还是工作放前面）
   是简历惯例的决定——应届生把教育放最前是对的，工作八年的人把教育放最前是错的，
   而这跟岗位描述里写了什么没有关系。按岗位相关度去排模块，很容易把「兴趣爱好」
   排到第一屏。试过给模块打分再加一个「原位优先」的系数压住它，那个系数取多少全凭
   手感，取小了乱排、取大了等于没排——那说明这件事本来就不该由相关度决定。

   所以这里只动三样：模块内的**条目顺序**、条目内的**要点顺序**、以及**这一版收起
   哪几段**。收起来用的是已有的机制（`hiddenEntries`，主档正文一个字不动）。

   ## 条目顺序：相关度只决定档位，档内交给时间

   中文简历的经历是倒序写的，招聘方就照这个顺序读。纯按相关度排，一段 2019 年的实习
   会因为多命中两个词被提到 2021 年的正职前面——那不是「重点突出」，那是把时间线
   打乱了。所以相关度只把条目分成「跟这个岗位相关」和「其余」两档，档内仍是时间倒序。
   细则和阈值为什么取相对值，写在 `planReorder` 里那一段。

   ## 理由为什么是结构化的

   `ReorderNote` 给的是「命中了哪几个词」和「从第几位挪到第几位」，不是一句写好的
   中文。界面文案必须中英双份，一句在这里拼好的中文到了英文界面就露馅了。句子由
   组件按 i18n 模板渲染，这里只出事实。
   ============================================================================ */

import { entryKey, type DocEntry, type ResumeDoc } from "./resume-doc";

export interface ReorderTarget {
  role: string;
  company?: string;
  jd?: string;
  /** 已经逐条判过的岗位要求。有就用它——比招聘正文准，权重也是现成的 */
  requirements?: { requirement: string; weight?: string }[];
}

/** 一段经历挪到哪儿、为什么 */
export interface ReorderNote {
  /** 条目指纹（lib/resume-doc 的 entryKey） */
  key: string;
  /** 显示用的条目头。只读不写 */
  head: string;
  /** 命中的关键词，按权重排。空数组 = 这一段跟岗位对不上 */
  hits: string[];
  /** 在本模块内原来第几位 / 现在第几位，从 0 起 */
  from: number;
  to: number;
  /** 建议这一版收起来 */
  hidden: boolean;
}

/**
 * 重排计划。**只有下标和指纹，没有任何文本字段**——见文件头第 2 条。
 *
 * `entries[s]` 是第 s 个模块内条目的新顺序，值是原下标；`bullets[s][e]` 同理，
 * 下标按**原**顺序对齐，不是按新顺序，否则应用和撤回两边对不上。
 */
export interface ReorderPlan {
  entries: number[][];
  bullets: number[][][];
  /** 建议这一版收起来的条目指纹 */
  hide: string[];
  notes: ReorderNote[];
  /** 顺序有没有真的变。没变时界面不该给「采纳」按钮 */
  changed: boolean;
  /** 挪动了几段经历 / 建议收起几段。界面上一句话概括用 */
  moved: number;
}

/* ---- 一、词面匹配：目标词表 ---------------------------------------------------- */

/* 拉丁停用词。只挡最常见的那些——挡多了会把 lead、data 这种真关键词误伤 */
const STOP = new Set([
  "the", "and", "for", "with", "you", "our", "your", "are", "will", "have", "has", "not", "但", "而",
  "this", "that", "from", "about", "into", "than", "then", "who", "what", "how", "all", "any", "can",
  "work", "team", "role", "job", "years", "year", "experience", "ability", "strong", "good", "plus",
]);
/* 中文里出现频率极高、单独出现说明不了任何事的双字组合。挡掉它们，命中列表才有意义 */
const STOP_CJK = new Set([
  "以上", "相关", "能力", "经验", "工作", "岗位", "优先", "熟悉", "了解", "具备", "负责", "以及",
  "或者", "并且", "我们", "你的", "以下", "其他", "包括", "进行", "提供", "支持", "完成", "参与",
]);

const LATIN = /[a-z][a-z0-9+#.]{1,19}/g;
const HAN_RUN = /[一-龥]{2,}/g;

/**
 * 把一段文字拆成可比对的词。
 *
 * 拉丁按整词（子串比对的坑在 `job-sources.ts` 那边踩过：搜 civil engineer 命中
 * 「Federal Civilian Sales」）；中文没有词边界，按二字组切——粗，但简历和 JD 里
 * 的专业词大多是二到四字，二字组能覆盖住，再配停用表挡掉「以上」「相关」这类。
 */
function terms(text: string): Set<string> {
  const out = new Set<string>();
  const low = text.toLowerCase();
  for (const m of low.matchAll(LATIN)) {
    const w = m[0].replace(/\.$/, "");
    if (w.length >= 2 && !STOP.has(w)) out.add(w);
  }
  for (const m of text.matchAll(HAN_RUN)) {
    const run = m[0];
    for (let i = 0; i + 2 <= run.length; i++) {
      const g = run.slice(i, i + 2);
      if (!STOP_CJK.has(g)) out.add(g);
    }
  }
  return out;
}

interface Target {
  /** 词 → 权重 */
  w: Map<string, number>;
  /** 目标那一侧的全部文字。只用来把命中的二字组还原成看得懂的词，不参与打分 */
  text: string;
}

/** 目标词表：词 → 权重。岗位名和 must 要求最重，招聘正文里的散词最轻 */
function targetTerms(t: ReorderTarget): Target {
  const w = new Map<string, number>();
  const parts: string[] = [];
  const add = (text: string, weight: number) => {
    parts.push(text);
    for (const term of terms(text)) w.set(term, Math.max(w.get(term) ?? 0, weight));
  };
  add(t.role, 4);
  for (const r of t.requirements ?? []) {
    add(r.requirement, r.weight === "must" ? 4 : r.weight === "nice" ? 1 : 3);
  }
  /* 已经有逐条要求时，招聘正文只当补充（权重 1）；没有要求时它是唯一的依据，
     所以给 2——不然一份只有正文的岗位，全部词都只值 1，排出来的差别太小。 */
  if (t.jd) add(t.jd.slice(0, 6000), t.requirements?.length ? 1 : 2);
  return { w, text: parts.join("\n") };
}

/**
 * 把命中的二字组拼回看得懂的词。
 *
 * 打分按二字组算是对的（中文没有词边界），但**拿二字组给人看不行**：「产品经理」
 * 会拆成「产品」「品经」「经理」三个，界面上写「命中：产品、品经、经理」，
 * 「品经」不是一个词，他会以为这东西坏了。
 *
 * 做法是把首尾重合一个字的两组接起来（产品 + 品经 → 产品经），接完的那个词必须在
 * 两边原文里都真的出现过才算数——这一条挡住了「凭空拼出一个双方都没说过的词」。
 * 反复接到不能再接，最后把被别人包住的短词去掉。
 */
function mergeGrams(grams: string[], a: string, b: string): string[] {
  let cur = [...new Set(grams)];
  for (let round = 0; round < 6; round++) {
    let grew = false;
    const next = new Set(cur);
    for (const x of cur) {
      for (const y of cur) {
        if (x === y || x.slice(1) !== y.slice(0, y.length - 1)) continue;
        const joined = x + y.slice(-1);
        if (!a.includes(joined) || !b.includes(joined)) continue;
        next.add(joined);
        next.delete(x);
        next.delete(y);
        grew = true;
      }
    }
    cur = [...next];
    if (!grew) break;
  }
  /* 接出来的词两头可能挂着虚字：「系统」和「统的」接成「系统的」，它在两边原文里
     确实都出现过，但那不是一个词。两头的虚字剃掉。 */
  const TRIM = "的了和与及或在是并对为把被上下中一个些其他它";
  cur = cur
    .map((x) => {
      let s = x;
      while (s.length > 2 && TRIM.includes(s[0])) s = s.slice(1);
      while (s.length > 2 && TRIM.includes(s[s.length - 1])) s = s.slice(0, -1);
      return s;
    })
    .filter((x) => x.length >= 2);
  cur = [...new Set(cur)];
  /* 被别人包住的短词去掉：留着「产品」和「产品经理」两条，读起来像命中了两件事 */
  return cur.filter((x) => !cur.some((y) => y !== x && y.includes(x)));
}

/** 一段文字对上了哪些目标词，按权重从重到轻。取前六个——列表里再多就没人读了 */
function hitsOf(text: string, target: Target): { hits: string[]; score: number } {
  const own = terms(text);
  const found: [string, number][] = [];
  for (const [term, w] of target.w) if (own.has(term)) found.push([term, w]);
  const score = found.reduce((s, x) => s + x[1], 0);
  if (!found.length) return { hits: [], score };

  const weightOf = new Map(found);
  const cjk = found.filter(([term]) => /^[一-龥]+$/.test(term)).map(([term]) => term);
  const latin = found.filter(([term]) => !/^[一-龥]+$/.test(term)).map(([term]) => term);
  const merged = mergeGrams(cjk, text, target.text);
  /* 拉丁词打分时统一小写了，摆给人看时按简历里原本的写法还原——他写的是 AI，
     界面上给他一个 ai，看着就像我们又处理了一道 */
  const cased = latin.map((w) => {
    const at = text.toLowerCase().indexOf(w);
    return at >= 0 ? text.slice(at, at + w.length) : w;
  });
  /* 拼出来的长词按它包住的那几个二字组里最重的那个算权重 */
  const rank = (s: string) => {
    /* 按小写比：还原大小写之后的「AI」不能因为大写就在权重表里找不到自己 */
    const low = s.toLowerCase();
    let best = 0;
    for (const [term, w] of weightOf) if (low.includes(term)) best = Math.max(best, w);
    return best;
  };
  const all = [...merged, ...cased].sort((x, y) => rank(y) - rank(x) || y.length - x.length || x.localeCompare(y));
  return { hits: all.slice(0, 6), score };
}

/** 条目里最晚的那个年份。同分时新的排前面——简历本来就是倒序讲的 */
function latestYear(e: DocEntry): number {
  const ys = [...`${e.head} ${e.meta}`.matchAll(/(19|20)\d{2}/g)].map((m) => Number(m[0]));
  /* 「至今」没有年份，但它一定是最新的那一段 */
  if (/至今|现在|present|now/i.test(e.meta)) return 9999;
  return ys.length ? Math.max(...ys) : 0;
}

/* 这些模块不参与重排：里面的顺序本来就有别的规矩（时间倒序、熟练度、重要性），
   按岗位相关度去动它们只会添乱 */
const FROZEN = /个人信息|基本信息|求职意向|自我评价|个人总结|技能|语言|兴趣|证书|荣誉|奖项|summary|profile|objective|skills?|languages?|interests?|awards?|honors?|certifications?/i;

/* ---- 二、排计划 ---------------------------------------------------------------- */

/** 什么都不动的计划。「撤回」和「没什么可排」两处都用它 */
export function identityPlan(doc: ResumeDoc): ReorderPlan {
  return {
    entries: doc.sections.map((s) => s.entries.map((_, i) => i)),
    bullets: doc.sections.map((s) => s.entries.map((e) => e.bullets.map((_, i) => i))),
    hide: [],
    notes: [],
    changed: false,
    moved: 0,
  };
}

export interface ReorderOpts {
  /** 已经收起来的条目。它们不重复出现在建议里 */
  alreadyHidden?: ReadonlySet<string>;
  /** 最多建议收起总条目数的几分之几。默认三分之一——再多就不是「排序」了 */
  hideRatio?: number;
}

/**
 * 按目标岗位排一份计划。**纯函数，不发任何请求，也不产生任何新文本。**
 *
 * 条目分两档（相关 / 其余），档内按时间倒序，理由见下面那一段。子条目跟着父条目
 * 走，不单独排——一段任职下面的两个子项互换位置，读起来就断了。
 */
export function planReorder(doc: ResumeDoc, target: ReorderTarget, opts: ReorderOpts = {}): ReorderPlan {
  const tt = targetTerms(target);
  const plan = identityPlan(doc);
  if (!tt.w.size) return plan;

  const hide: string[] = [];
  const notes: ReorderNote[] = [];
  let moved = 0;
  /* 全篇一共多少条可动的经历，用来算「最多建议收起几段」 */
  const movableTotal = doc.sections
    .filter((s) => !FROZEN.test(s.title))
    .reduce((n, s) => n + s.entries.filter((e) => !e.sub).length, 0);
  const hideCap = Math.floor(movableTotal * (opts.hideRatio ?? 1 / 3));

  doc.sections.forEach((sec, si) => {
    /* 条目内的要点顺序在冻结模块里也不动：技能那一段的要点是并列的，
       重排等于把他排好的分类打乱 */
    if (FROZEN.test(sec.title)) return;

    /* 一、把「父条目 + 它的子条目」打成一组，整组一起挪 */
    const groups: { at: number; idx: number[] }[] = [];
    sec.entries.forEach((e, i) => {
      if (e.sub && groups.length) groups[groups.length - 1].idx.push(i);
      else groups.push({ at: i, idx: [i] });
    });

    const rank = groups.map((g, gi) => {
      /* 整组的文字一起算分：子条目里的关键词也算这一段经历的 */
      const text = g.idx.map((i) => [sec.entries[i].head, sec.entries[i].role ?? "", sec.entries[i].bullets.join("\n")].join("\n")).join("\n");
      const { hits, score } = hitsOf(text, tt);
      return { gi, hits, score, year: latestYear(sec.entries[g.at]), tier: 0 };
    });

    /* 分两档，档内保持时间倒序。
       ----------------------------------------------------------------------
       为什么不按分数直接排：**中文简历的经历是倒序写的**，招聘方就是照这个顺序读。
       纯按相关度排，一段 2019 年的实习会因为多命中两个词被提到一段 2021 年的正职
       前面——那不是「重点突出」，那是把时间线打乱了，读的人第一反应是这份简历有问题。
       所以相关度只决定「分到哪一档」，档内的先后仍然交给时间。

       阈值取「最相关那一段的一半」，是个相对值。绝对阈值不行：命中分是把命中的词的
       权重加起来，岗位描述写得长、要求列得多，全篇的分就整体抬高，同一个绝对阈值
       在长 JD 上放行一切、在短 JD 上一个都不放行。相对阈值不受这个影响。
       一个词都没命中的永远在下一档，不参与这个比较。 */
    const top = Math.max(...rank.map((r) => r.score), 0);
    for (const r of rank) r.tier = r.score > 0 && top > 0 && r.score * 2 >= top ? 1 : 0;

    /* sort 在 JS 里是稳定的：档位和年份都一样时保持原顺序，不做无意义的搬动 */
    const order = [...rank].sort((a, b) => b.tier - a.tier || b.year - a.year);
    const newEntryOrder: number[] = [];
    order.forEach((r, newPos) => {
      const g = groups[r.gi];
      newEntryOrder.push(...g.idx);
      const head = sec.entries[g.at];
      const key = entryKey(head);
      /* rank 是按原顺序生成的，所以 r.gi 就是这一组原来排第几 */
      const oldPos = r.gi;
      if (newPos !== oldPos) moved++;
      /* 建议收起：一个目标词都没命中、这个模块里还有别的条目、自己没带子条目、
         而且还没超过上限。命中为零说明这一段跟这个岗位完全对不上——留着它占的
         是第一页的位置。带子条目的不建议收：收掉父条目会连着把子条目一起收走
         （visibleDoc 就是这么做的），那是个他看不见的连带后果。 */
      const wantHide =
        r.hits.length === 0 &&
        groups.length > 1 &&
        g.idx.length === 1 &&
        hide.length < hideCap &&
        !opts.alreadyHidden?.has(key);
      if (wantHide) hide.push(key);
      notes.push({ key, head: head.head, hits: r.hits, from: oldPos, to: newPos, hidden: wantHide });
    });
    plan.entries[si] = newEntryOrder;

    /* 二、条目内的要点：命中多的往上。同样是稳定排序，没命中的保持原来的先后 */
    sec.entries.forEach((e, ei) => {
      const scored = e.bullets.map((b, i) => ({ i, score: hitsOf(b, tt).score }));
      const sorted = [...scored].sort((a, b) => b.score - a.score);
      plan.bullets[si][ei] = sorted.map((x) => x.i);
    });
  });

  plan.hide = hide;
  plan.notes = notes;
  plan.moved = moved;
  /* 冻结模块的两个数组本来就是恒等的（上面 return 掉了），所以这里直接查
     「有没有哪一位不等于自己的下标」就够，不必再排除一次 */
  const shuffled = (row: number[]) => row.some((v, i) => v !== i);
  plan.changed = hide.length > 0 || plan.entries.some(shuffled) || plan.bullets.some((sec) => sec.some(shuffled));
  return plan;
}

/* ---- 三、应用与撤回 ------------------------------------------------------------ */

/** 一份稿子里的全部文字，摊平成一个数组。用来验「一个字都没变」 */
function allText(doc: ResumeDoc): string[] {
  const out = [doc.name, ...doc.contacts];
  for (const s of doc.sections) {
    out.push(s.title, ...s.loose);
    for (const e of s.entries) out.push(e.head, e.role ?? "", e.dept ?? "", e.city ?? "", e.meta, ...e.bullets);
  }
  return out;
}

/**
 * 改前改后的文字一模一样（顺序可以不同，内容不许不同）。
 *
 * 这是「排序不许改事实」的最后一道。它防的是我自己写错——比如把 `bullets` 的下标
 * 数组用错了长度，漏掉最后一条要点。漏掉一条要点在纸上不会报错，他可能直接导出去了。
 */
export function sameFacts(a: ResumeDoc, b: ResumeDoc): boolean {
  const x = allText(a).slice().sort();
  const y = allText(b).slice().sort();
  return x.length === y.length && x.every((v, i) => v === y[i]);
}

/** 下标数组是不是 0..n-1 的一个排列。不是就说明这份计划配不上这份稿子 */
function isPerm(order: number[] | undefined, n: number): boolean {
  if (!order || order.length !== n) return false;
  const seen = new Set(order);
  return seen.size === n && order.every((v) => Number.isInteger(v) && v >= 0 && v < n);
}

function permute(doc: ResumeDoc, entries: number[][], bullets: number[][][]): ResumeDoc | null {
  if (entries.length !== doc.sections.length) return null;
  const sections: ResumeDoc["sections"] = [];
  for (let si = 0; si < doc.sections.length; si++) {
    const s = doc.sections[si];
    const eo = entries[si];
    if (!isPerm(eo, s.entries.length)) return null;
    const es: DocEntry[] = [];
    for (const oi of eo) {
      const e = s.entries[oi];
      const bo = bullets[si]?.[oi];
      if (!isPerm(bo, e.bullets.length)) return null;
      /* 只搬运原来那些字符串，一个新字符串都不造。这是「不许改事实」在代码里的样子 */
      es.push({ ...e, bullets: bo.map((bi) => e.bullets[bi]) });
    }
    sections.push({ ...s, entries: es });
  }
  return { ...doc, sections };
}

/**
 * 把计划应用到稿子上。
 *
 * 计划配不上这份稿子（他在生成计划之后又编辑过），或者搬完发现文字对不上，
 * **原样返回原稿**。这两种情况都不抛异常：排序是个锦上添花的动作，为它把界面
 * 打断不值得，而悄悄改坏他的简历更不值得。
 */
export function applyReorder(doc: ResumeDoc, plan: ReorderPlan): ResumeDoc {
  const next = permute(doc, plan.entries, plan.bullets);
  if (!next) return doc;
  return sameFacts(doc, next) ? next : doc;
}

/** 把一个排列求逆：`inv[order[i]] = i` */
const invert = (order: number[]) => {
  const inv = new Array<number>(order.length);
  order.forEach((from, to) => (inv[from] = to));
  return inv;
};

/**
 * 撤回：把 `applyReorder` 的结果还原成原样。
 *
 * 界面上「撤回」其实可以直接拿改前那份稿子顶回去（组件就是这么做的，最省事也最
 * 稳）。这个函数是给只拿到改后稿子的调用方留的——比如从别处读回一份已经排过的
 * 稿子，还想退回去。求逆之后 `undoReorder(applyReorder(doc, p), p)` 必须等于 doc，
 * `scripts/check-fit.mjs` 里有这条断言。
 */
export function undoReorder(doc: ResumeDoc, plan: ReorderPlan): ResumeDoc {
  const entries = plan.entries.map(invert);
  /* bullets 的下标是按**原**顺序对齐的，而现在这份稿子里条目已经是新顺序了，
     所以先按新顺序把每条对应的要点排列取出来，再各自求逆。 */
  const bullets = plan.bullets.map((sec, si) => (plan.entries[si] ?? []).map((oi) => invert(sec[oi] ?? [])));
  const next = permute(doc, entries, bullets);
  if (!next) return doc;
  return sameFacts(doc, next) ? next : doc;
}
