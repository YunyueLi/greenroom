/* ============================================================================
   把一份简历正文拆成有结构的稿子
   ----------------------------------------------------------------------------
   材料工作室原来只能导出 Markdown，注释里我自己写着「真要 PDF，浏览器的打印另存
   一步就够」。那句话是错的——同一类错误已经在「PDF 读不了就让他复制粘贴」上犯过
   一次。简历工具的产出就是一份能直接投出去的稿子：A4、栏宽、分页不裂、字号层级
   分明。给一段 Markdown 等于把最后一公里丢回给用户。

   要排版就得先有结构。简历正文是纯文本，这里按几条稳的信号拆：

   · 第一行是姓名（短、不带句号）。紧跟着那几行里带 @、电话、城市的是联系方式。
   · 小标题：命中常见词表（工作经历 / 教育 / 项目 / 技能…，中英文都认），
     或者「很短、后面还有内容、本身不像条目」。
   · 条目头：带年份区间的行（2023.04 至今 / 2016—2020 / Jan 2023 - Present）。
   · 其余行归到当前条目下面。行首有 -、•、·、* 的去掉记号。

   拆不准也不会丢东西：认不出小标题的段落进「其它」，认不出条目头的行直接挂在
   小节下面。宁可版式朴素一点，也不能把他简历里的句子吃掉。
   ============================================================================ */

import { normalizeResumeCharacters } from "./resume-text";
import { isKnownResumeHeading, normalizeResumeHeading } from "./resume-headings";
import { kindOf } from "./resume-modules";
import { inlineTokens } from "./resume-inline";
export { inlineTokens } from "./resume-inline";
export type { InlineTok } from "./resume-inline";
import { looksLikeContactCity } from "./resume-fields";

/* ---- 行格式 -----------------------------------------------------------------
   超级简历的要点框是一个 TinyMCE，工具条 13 项（源码取值：undo redo bold italic
   alignleft alignright alignjustify bullist numlist outdent indent link
   removeformat）。我们这边不引富文本框架：要点是主档纯文本里的一行，编辑器是
   表单，那条路已经把「找岗位、判匹配、抽经历、模拟面试读的是同一份文本」这件事
   焊死了，换成一棵 HTML 树等于把这条契约拆掉。

   所以行格式做成「一行一个记号」，记号写在主档正文里，写法沿用大家本来就在写的
   Markdown：缩进两个空格一级、`- ` 项目符号、`1. ` 编号。这三样人读得懂，模型
   读得懂，别的功能读到它们也不会更糊涂。

   只有对齐没有现成写法，那就给它一个两字符的行首标签，`[c]` 居中、`[r]` 右对齐
   （左对齐是默认，不写）。另有 `[+]` 表示这一行不带记号——条目要点默认是项目
   符号，中英对照稿的译文行要跟在中文行下面而不再点一个圆点，靠的就是它。
   标签用字母不用汉字：英文简历里也要能写，写死中文就分家了。

   为什么不像超级简历那样存成 HTML：他们的 `format_info` 是 29 个标量，内容在
   另外的表里，两层分得干净；我们只有一份纯文本，格式要么进文本要么另开一份
   结构化存储。另开一份就得给每一行发明一个 id，而行是会被改写、被翻译、被
   重新解析的——id 挂不住。记号进文本，改写和翻译顺手就把它带走了。

   与「行内链接」那一节的分工：那一节管一行里面的片段（`[名字](网址)`），
   这一节管一整行的形态。两者互不重叠，同一行可以既有链接又有对齐。 */

export interface LineFmt {
  /**
   * 列表记号。**默认值随场合不同**：条目要点默认 `ul`（项目符号），
   * 小节散行默认 `none`（不带记号）——纸上本来就是这两种样子，
   * 所以「跟默认一样」的行不存这个字段，主档也就一个字都不多。
   */
  list?: "ul" | "ol" | "none";
  /** 缩进级数。0 或不写 = 不缩进；主档里一级两个空格 */
  ind?: number;
  /** 对齐。左对齐是默认，不写 */
  align?: "center" | "right";
}

/** 缩进最深几级。再深下去 A4 上正文宽度就不够了 */
export const MAX_INDENT = 4;

/** 有序列表记号：`1. ` `2、` `3)`。四位数不算，「2023.04」不是编号 */
const OL_MARK = /^(\d{1,2})\s*[.、)]\s+/;
/** 行首标签：`[c]` 居中、`[r]` 右对齐、`[+]` 这一行不带记号 */
const LINE_TAG = /^\[([cr+])\]\s*/;

/** 行首的缩进有几级。制表符按两个空格算，全角空格算一级 */
function indentOf(raw: string): { ind: number; rest: string } {
  const m = /^[ \t　]+/.exec(raw);
  if (!m) return { ind: 0, rest: raw };
  const w = m[0].replace(/\t/g, "  ");
  const wide = (w.match(/　/g) ?? []).length;
  return { ind: Math.min(MAX_INDENT, wide + Math.floor((w.length - wide) / 2)), rest: raw.slice(m[0].length) };
}

export interface ReadLine {
  /** 剥掉记号之后的正文。别的功能拿到的永远是这一份，记号不进它们的视野 */
  text: string;
  fmt: LineFmt;
  /**
   * 这一行带着列表记号或行首标签吗。
   * 解析器用它挡两件事：带记号的行不是小节标题，也不是条目头——
   * 少了这一挡，`  - 2021 年上线了 x` 这种缩进的要点会被当成一段子经历，
   * 存一次读一次就多分裂一段出来。
   */
  marked: boolean;
}

/** 从一行原文里剥出行格式。认不出记号就整行当正文，不吃字 */
export function readLineFmt(raw: string): ReadLine {
  const { ind, rest } = indentOf(raw);
  let s = rest;
  let list: LineFmt["list"];
  let align: LineFmt["align"];
  let marked = false;
  const b = BULLET_MARK.exec(s);
  if (b) {
    list = "ul";
    s = s.slice(b[0].length);
    marked = true;
  } else {
    const o = OL_MARK.exec(s);
    if (o) {
      list = "ol";
      s = s.slice(o[0].length);
      marked = true;
    }
  }
  /* 标签可以叠：`[+][c] 译文` 是「不带记号且居中」 */
  for (let t = LINE_TAG.exec(s); t; t = LINE_TAG.exec(s)) {
    if (t[1] === "c") align = "center";
    else if (t[1] === "r") align = "right";
    else list = "none";
    s = s.slice(t[0].length);
    marked = true;
  }
  const fmt: LineFmt = {};
  if (list) fmt.list = list;
  if (ind) fmt.ind = ind;
  if (align) fmt.align = align;
  return { text: s.trim(), fmt, marked };
}

/** 这一行在纸上是什么形态。条目要点和散行的默认值不同，判断只写这一处 */
export function listOf(fmt: LineFmt | undefined, kind: "bullet" | "loose"): NonNullable<LineFmt["list"]> {
  return fmt?.list ?? (kind === "bullet" ? "ul" : "none");
}

/**
 * 每一行的编号。连着的、缩进级数相同的有序行算一串，从 1 数起；
 * 中间插进别的形态或者换了缩进，下一串重新从 1 开始——编辑器里删掉中间一条，
 * 序号自己就接上了，不必让用户回去手改。
 */
export function olNumbers(lines: string[], fmt: LineFmt[] | undefined, kind: "bullet" | "loose"): number[] {
  const out: number[] = [];
  let run = 0;
  let at = -1;
  for (let i = 0; i < lines.length; i++) {
    const f = fmt?.[i];
    const ind = f?.ind ?? 0;
    if (listOf(f, kind) !== "ol") {
      run = 0;
      at = -1;
      out.push(0);
      continue;
    }
    run = at === ind ? run + 1 : 1;
    at = ind;
    out.push(run);
  }
  return out;
}

/** 把一行正文连同它的格式写回主档的一行。写法与 readLineFmt 严格互逆 */
export function writeLineFmt(text: string, fmt: LineFmt | undefined, kind: "bullet" | "loose", no = 1): string {
  const list = listOf(fmt, kind);
  const pad = "  ".repeat(Math.max(0, Math.min(MAX_INDENT, fmt?.ind ?? 0)));
  const mark = list === "ul" ? "- " : list === "ol" ? `${no}. ` : "";
  /* 「不带记号」在条目要点里必须显式写出来：那里的默认是项目符号，
     不写标签读回来就又长出一个圆点。散行的默认本来就是不带记号，不用写。 */
  const tag =
    (kind === "bullet" && list === "none" ? "[+] " : "") +
    (fmt?.align === "center" ? "[c] " : fmt?.align === "right" ? "[r] " : "");
  return pad + mark + tag + text.trim();
}

/** 全默认的格式不存：`{}` 和 undefined 在纸上一模一样，存了只是给往返添麻烦 */
export function tidyFmt(fmt: (LineFmt | undefined)[] | undefined): LineFmt[] | undefined {
  if (!fmt) return undefined;
  const out = fmt.map((f) => (f && (f.list || f.ind || f.align) ? f : {}));
  while (out.length && !Object.keys(out[out.length - 1]).length) out.pop();
  return out.length ? (out as LineFmt[]) : undefined;
}

/**
 * 正文行数变了，把格式挪到对得上的位置。
 *
 * 要点框是一个 textarea，人在里面回车、删行、整段粘贴，格式数组要跟着走。
 * 按「前面一样的留在前面、后面一样的留在后面」对齐（公共前缀 + 公共后缀），
 * 中间新出来的几行沿用**改动点上面那一行**的格式——这正好是编辑器里的常识：
 * 在一条编号项末尾按回车，新的一行还是编号项；在一段缩进的要点中间粘一段进来，
 * 粘进来的跟着上面那一条缩进，而不是跟着下面那一条。
 * （第一版取的是改动点**下面**那一行，三条要点碰巧格式相同时测不出来，
 *   粘贴那一条才露出来：新行跟着后面那条走，看着像跳了一格。）
 */
export function remapFmt(prev: string[], next: string[], fmt: LineFmt[] | undefined): LineFmt[] | undefined {
  if (!fmt?.length) return undefined;
  if (prev.length === next.length) return fmt;
  let p = 0;
  while (p < prev.length && p < next.length && prev[p] === next[p]) p++;
  let s = 0;
  while (s < prev.length - p && s < next.length - p && prev[prev.length - 1 - s] === next[next.length - 1 - s]) s++;
  const keep = fmt[p - 1] ?? fmt[p] ?? {};
  const mid = Array.from({ length: Math.max(0, next.length - p - s) }, () => ({ ...keep }));
  return tidyFmt([...fmt.slice(0, p), ...mid, ...fmt.slice(prev.length - s)]);
}

/**
 * 纸上那一行要挂的类名和序号。
 *
 * 排版稿（components/ResumeSheet.tsx）把这个对象铺到 `<li>` / `<p>` 上就够了，
 * 纸上的样式在 styles/sheet.css 的「行格式」一段，编辑器上那排按钮在
 * styles/editor.css，两边共用这一套类名。
 * 这里只出类名不出行内样式：打印时行内样式盖不掉打印样式表，类名可以。
 */
export function lineProps(
  fmt: LineFmt[] | undefined,
  i: number,
  kind: "bullet" | "loose",
  no = 0
): { className: string; "data-no"?: string } {
  const f = fmt?.[i];
  const list = listOf(f, kind);
  const cls = [`rl-${list}`];
  if (f?.ind) cls.push(`rl-in${Math.min(MAX_INDENT, f.ind)}`);
  if (f?.align === "center") cls.push("rl-mid");
  if (f?.align === "right") cls.push("rl-end");
  return { className: cls.join(" "), ...(list === "ol" && no > 0 ? { "data-no": `${no}.` } : {}) };
}

export interface DocEntry {
  /** 条目头：公司 / 学校 / 项目名那一行 */
  head: string;
  /**
   * 名称右边那三格：你的角色、所在部门、所在城市。
   *
   * 主档里写成「阿里巴巴｜产品经理｜增长组｜杭州｜2023.04 至今」，位序固定。
   * 中间某一格空着就留一个空段（阿里巴巴｜｜｜杭州）——空段是位序本身，
   * 少了它下一次就分不清那一格是角色还是城市。纸上渲染时空格跳过，印出来是
   * 「阿里巴巴 · 杭州」。
   */
  role?: string;
  dept?: string;
  city?: string;
  /** 头右边那截：时间、地点。从头一行里切出来的 */
  meta: string;
  /**
   * 这一条是上一条的子条目。同一家公司里两段任职、一个项目下若干子项，纸上缩进一级。
   * 主档里就是行首缩进两格——人读得懂，也不必为它发明一个记号。
   */
  sub?: boolean;
  bullets: string[];
  /**
   * 与 bullets 一一对应的行格式（编号、缩进、对齐）。
   * 全是默认样子的稿子里根本没有这个字段——加能力不许让老简历多出东西来。
   */
  fmt?: LineFmt[];
}

export interface DocSection {
  title: string;
  entries: DocEntry[];
  /** 不属于任何条目的散行（技能、自述这类） */
  loose: string[];
  /** 与 loose 一一对应的行格式 */
  looseFmt?: LineFmt[];
  /**
   * 由“添加模块”明确创建的普通富文本模块。不能只靠标题反推：自定义模块可能叫
   * “我的项目”，而新增奖项也不等于旧稿里已经结构化好的奖项条目。
   * 序列化时用标准 Markdown 二级标题保存这个边界，正文和预览都不会露内部记号。
   */
  richText?: true;
}

export interface ResumeDoc {
  name: string;
  contacts: string[];
  sections: DocSection[];
}

/**
 * 年份区间：这一行大概是条目头。
 *
 * 两种都要认：「2016—2020」这种年到年，和「2023.04 至今」这种年到现在。
 * 第一版写成「年 + 分隔 + 年」一条式，「2023.04 至今」就漏了——至今被当成分隔符
 * 吃掉，后面再要一个年份就没了，于是第一段工作经历整段没认出来。
 *
 * 2026.08.11 又补一处：「一个年月」原来写成 `年?` 加两位数字，没给结尾的「月」
 * 留位置，于是「2023年4月 — 2024年5月」整类写法全不认——那一段经历在排版稿上
 * 会塌成散行，姓名下面直接是一堆没有条目头的句子。而「2023年4月」恰恰是中文
 * 简历里最常见的两种写法之一。
 *
 * 2026.08.12 再补一处，是做「合并中英文」时撞出来的：英文简历写「Apr 2023 -
 * Present」，区间从**年份**开始认，于是月份名被留在了左边——四格拆下来
 * 「Stellar Tech｜Product Manager｜Growth｜Hangzhou｜Apr」是五段，超过四段就不拆，
 * 整条塞回名称格，中英对照稿里那一行于是印成一长串竖线。月份名要算进区间的开头。
 */
const MON = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?\\s+"; // copy-ok 正则片段
const YM = "(?:" + MON + ")?(?:19|20)\\d{2}\\s*[.\\-/年]?\\s*\\d{0,2}\\s*月?"; // copy-ok 正则片段，不是文案
const DATE_RANGE = new RegExp(
  YM + "\\s*(?:" + "(?:[—–~\\-－]|至|到|to)\\s*(?:" + YM + "|至今|现在|present|now)" + "|至今|现在|present|now" + ")",
  "i"
);
/** 抬头行里日期最远出现在第几个字。再往后就不像抬头了，交给长度那道兜底判。 */
const HEAD_DATE_AT = 40;

/** 单个年份也算（「2024」这种） */
const YEAR = /(19|20)\d{2}/;
/* 姓名为空时，序列化后的第一行可能就是联系方式。旧判断只认邮箱、电话和网址，
   会把「上海市」或「现居城市：杭州」晋升成姓名；保存一次后字段便串位。显式
   联系方式标签和常见城市必须在认姓名之前拦住，也要由下面的联系方式扫描接住。 */
const CONTACT =
  /[@＠]|(\+?\d[\d\s\-()]{6,})|微信|wechat|linkedin|github|https?:\/\/|(?:电话|手机|联系电话|邮箱|电子邮箱|电子邮件|现居城市|所在城市|城市|所在地|地址|location|city|address|个人网站|网站|主页|作品集|website|site|portfolio|homepage)\s*[：:]/i;
const contactSignal = (line: string) => CONTACT.test(line.trim()) || looksLikeContactCity(line);
const BULLET_MARK = /^\s*[-•·*▪‣o]\s+/;

const clean = (s: string) => s.replace(BULLET_MARK, "").replace(/\s+$/, "").trim();

function isHeadWord(s: string): boolean {
  if (!s) return false;
  /* 精确白名单先判，长英文标题也能进来；14 字限制只约束下面那条通用短标题规则。 */
  if (isKnownResumeHeading(s)) return true;
  if (s.length > 14) return false;
  /* 全大写的英文短行也是小标题写法（EXPERIENCE、EDUCATION） */
  return /^[A-Z][A-Z\s&]{2,20}$/.test(s);
}

/**
 * 中英对照稿里一行是两种语言：「工作经历 / Experience」。
 * 恰好切成两段时两段各判一次，切不成两段的原样一段判——
 * 少了这一条，合并中英文出来的稿子存一次就散架：模块标题二十来个字符，
 * 「短行才是小标题」那条判据一律不认，整份塌成一堆没有模块的散行。
 */
function biParts(s: string): string[] {
  const p = s.split(/\s+\/\s+/);
  return p.length === 2 ? [p[0].trim(), p[1].trim()] : [s];
}

/** 「短」在对照稿里按两边各自的长度算，不按合起来那一整行 */
function headLen(s: string): number {
  const p = biParts(s);
  return p.length === 2 ? Math.max(p[0].length, p[1].length) : s.length;
}

function isHead(line: string): boolean {
  const s = clean(line).replace(/[:：]$/, "");
  const p = biParts(s);
  return p.length === 2 ? p.every(isHeadWord) : isHeadWord(s);
}

/**
 * 从条目头里把时间那截切出来。
 * 简历里这一行通常是「公司　职位　2023.04 至今」，中间用空格、竖线或制表符分开。
 */
/**
 * 把竖线分出来的几段按位序装进四格：名称、角色、部门、城市。
 *
 * 超过四段的不硬拆，全塞回名称里——导入来的简历那一行可能是别的写法，
 * 宁可少认一格，也不能把他的字挪到错的格子里。
 */
function slots(parts: string[]): Pick<DocEntry, "head" | "role" | "dept" | "city"> {
  const p = parts.map((x) => x.trim());
  if (p.length > 4) return { head: p.join("｜") };
  return { head: p[0] ?? "", role: p[1] || undefined, dept: p[2] || undefined, city: p[3] || undefined };
}

/** 编辑器写回的五格条目头。空字段仍占一格，不能再靠日期猜条目边界。 */
function storedEntryHead(line: string): Pick<DocEntry, "head" | "role" | "dept" | "city" | "meta"> | null {
  const parts = line.trim().split("｜");
  if (parts.length !== 5) return null;
  return { ...slots(parts.slice(0, 4)), meta: parts[4].trim() };
}

/* 抬头行里日期后面还跟着正文时，把正文单独拿出来当第一条要点。
   12 字以下的（「北京」「远程」「全职」这类）留在时间格里，切出去反而多一条没用的
   要点。原来 meta 是 s.slice(m.index)，日期后面跟着的整段正文都塞进了时间格——
   纸上就是一行「2023.09 - 2026.06主修课程：跨文化传播…」。 */
const HEAD_REST_MIN = 12;

function splitHead(line: string): Pick<DocEntry, "head" | "role" | "dept" | "city" | "meta"> & { rest?: string } {
  const s = clean(line);
  const m = s.match(DATE_RANGE);
  if (m && m.index !== undefined && m.index > 0) {
    const left = s.slice(0, m.index).replace(/[,，、\s]+$/, "").replace(/[|｜]\s*$/, "").trim();
    const head = slots(left.split(/\s*[｜|]\s*/));
    /* 中英对照稿的时间格是「2023.04 至今 / Apr 2023 - Present」。DATE_RANGE
       会先命中左半段；若直接把右半段当正文，保存一次就会把英文日期移到要点甚至
       丢掉。只在带空格的斜杠后紧跟另一段完整日期时扩成双语时间，日期里的 2023/04
       不会被误判。 */
    const tail = s.slice(m.index + m[0].length);
    const bilingual = tail.match(new RegExp("^\\s+/\\s+(" + DATE_RANGE.source + ")", "i"));
    const meta = bilingual ? `${m[0].trim()} / ${bilingual[1].trim()}` : m[0].trim();
    const afterSource = bilingual ? tail.slice(bilingual[0].length) : tail;
    const after = afterSource.replace(/^[\s,，、|｜:：\-—–]+/, "").trim();
    if (after.length >= HEAD_REST_MIN) return { ...head, meta, rest: after };
    return { ...head, meta: [meta, after].filter(Boolean).join(" ") };
  }
  /* 没有区间就看竖线：最后一段像时间就当时间 */
  const parts = s.split(/\s*[｜|]\s*/);
  if (parts.length > 1 && YEAR.test(parts[parts.length - 1])) {
    return { ...slots(parts.slice(0, -1)), meta: parts[parts.length - 1].trim() };
  }
  return { ...slots(parts), meta: "" };
}

/* ---- 硬换行接回去 ------------------------------------------------------------
   2026.08.12。用户投出去的排版稿上一个词被劈成两条要点：

     …通过提取现实世界的种子信息（如突发新闻、政
     策草案、金融信号），自动构建出高保真的平行数字世界…

   「政策草案」成了「政」和「策草案」。另一处「碎片行为」劈成「碎片行」和「为压缩」。
   原文是一整句，是导出的 PDF／Word 在句子中间留了硬换行，而这里把每一个**物理行**
   都当成一条新要点。这不是折行没折好，是解析读错了：纸上真的把词劈成两半。

   难的地方在于「换行」和「另起一条」在纯文本里长得一模一样，而两种误判的代价都高：
   接不上是劈开一个词，乱接是把他本来分开的两条粘成一条。所以这里不靠单一信号，
   先用几条硬否决把明显不该接的挡掉，剩下的必须命中一条**强信号**才接。

   硬否决（任一成立就不接）：
     · 中间隔过空行——空行是他自己划的段落边界
     · 下一行带列表记号或行首标签（`- `、`1. `、`[c]`）——那是新的一条
     · 上一行或下一行是小节标题、是条目头
     · 上一行结尾已经收尾了（句读、右括号、右引号）
     · 下一行行首是大写字母或数字——英文新句、编号项
     · 上一行里有「：」——那是「性别：男」这类一格一格的内容，不是散文

   强信号（命中一条才接）：
     · 上一行有没闭合的括号、书名号、引号  ← 病灶一就是这个
     · 同一段里别的行带列表记号，这一行偏偏没有——它是掉了记号的续行
     · 上一行结尾是收不住的虚词（的、和、将、把、被……）
     · 上一行「排满了」而且这一段里**有**正常收尾的行  ← 病灶二靠这个
       最后这条的要害是那个「有」：一整段全都不收尾时，「不收尾」这件事不携带任何
       信息（很多简历所有要点都不写句号），这时候一律不接；只有当同一段里既有
       收尾的行、又有排满了还不收尾的行，后者才是被劈开的那些。

   接的时候中文之间不插空格，两边都是拉丁字母或数字才插一个——中文插了空格
   就是在词里插空格，比劈开还难看。 */

/** 这一行到这里就该结束了：句读、右括号、右引号。整个字符类要锚在行尾 */
const ENDS_CLOSED = /[。．.；;！!？?，,、…‥）)】］」』》〉”’"']$/;
/** 收不住的虚词：一行以它结尾，几乎一定是被劈开的 */
/* 收不住的虚词：一行以它结尾，说明句子被截断了。
   补进「以按据靠凭借依沿朝往至含」这一批——用户实测撞上的第二处正是「……的局限，以」
   被切开，原表里没有「以」，所以那一处一直接不回来。
   有意不收的：「等」「则」「如」「比」。中文简历里「覆盖 A、B 等」是完整的收尾，
   把它算成截断会把他本来分开的两条要点粘起来。 */
const DANGLING_ZH = /[的和与及或在将把对而被由从并且向给使让其该所之因若但也就还又再更最很都只是有把以按据靠凭借依沿朝往至含]$/;
/* 两半都已经带记号时要更保守：`数据` 末尾也是「据」，`包含` 末尾也是「含」，
   不能只看最后一个字就把两条真实要点粘起来。只保留可独立成虚词的单字，以及
   「根据／依据／凭借」这类完整介词。未带记号的物理续行仍沿用上面的宽表。 */
const DANGLING_MARKED_ZH = /(?:的|和|与|及|或|在|将|把|对|而|被|由|从|并且|向|给|使|让|其|该|所|之|因|若|但|也|就|还|又|再|更|最|很|都|只是|以|按|根据|依据|靠|凭借|沿|朝|往|至)$/;
const DANGLING_EN = /\b(of|the|a|an|and|or|to|in|for|with|by|on|at|from|as|that|which|into|over|under)$/i;
/** 成对的括号引号。直角双引号两边同形，数不出深浅，不参与 */
const PAIRS: [string, string][] = [
  ["（", "）"],
  ["(", ")"],
  ["《", "》"],
  ["〈", "〉"],
  ["【", "】"],
  ["[", "]"],
  ["「", "」"],
  ["『", "』"],
  ["“", "”"],
];

/** 有没有开了没关的括号引号 */
function hasOpenPair(s: string): boolean {
  for (const [o, c] of PAIRS) {
    const n = s.split(o).length - 1;
    const m = s.split(c).length - 1;
    if (n > m) return true;
  }
  return false;
}

const CJK_END = /[㐀-鿿豈-﫿]$/;
const CJK_START = /^[㐀-鿿豈-﫿]/;
const LATIN_END = /[a-z0-9]$/i;
/** 续行是从这些字符续起的：中文、小写拉丁字母、数字、括号引号 */
const CONT_START = /^[\u3400-\u9fff\uf900-\ufaffa-z0-9+＋（(《〈【[「『“）)》〉】\]」』”]/i;
/* 只列真实线上坏稿已经出现过的双字词断点。迁移不能依赖 Intl.Segmenter：旧 WebView、
   Safari 与 Node/ICU 版本会给同一份简历不同分词结果，跨设备打开后要点数就不同。
   这张小表刻意不扩成通用词典；新增词必须带一条真实坏稿和一条不误合并反例。 */
const SAVED_BROKEN_BIGRAMS = new Set(["政策", "行为", "标签", "调研", "复购", "环节"]);

/* 同一份线上历史稿还留下了三个不在双字词中间的固定断点。它们的上半句已经
   被旧版本写成独立要点，丢掉了 PDF 里“这是物理换行”的信号。不用长度猜句：长要点后面
   本来就可能跟一条短要点。只认下面经真实账号确认的尾部／头部组合，且上半句仍须是长正文。 */
const SAVED_BROKEN_BOUNDARIES: ReadonlyArray<readonly [string, string]> = [
  ["管理产品", "与设计团队"],
  ["版本", "日本区域"],
  ["流量", "+金融"],
];

/**
 * 早期版本已经把一次物理换行保存成两条带圆点的要点时，括号和虚词并不总能留下
 * 证据，最难的一类是正好从一个双字词中间劈开：`政｜策`、`行｜为`、`标｜签`。
 *
 * 这里只认上面经真实坏稿确认的「一个汉字 + 一个汉字」断点，且上一半必须是一条
 * 足够长的正文。`数据｜分析`、`工作｜经验` 这类本来就可能是两条独立要点的多字词
 * 边界不会命中；短标题也不会被吸进上一条。这是确定性的一次迁移，不是普遍猜句。
 */
function savedSplitEvidence(previous: string, current: string): boolean {
  if (previous.length < 12) return false;
  if (SAVED_BROKEN_BIGRAMS.has(previous.slice(-1) + current.slice(0, 1))) return true;
  return SAVED_BROKEN_BOUNDARIES.some(([tail, head]) => previous.endsWith(tail) && current.startsWith(head));
}

/**
 * 接上之后中间放什么。
 *
 * 中文接中文不放：那是在一个词中间插空格，比劈开还难看（「碎片行 为压缩」）。
 * 拉丁接拉丁放一个空格。中文与拉丁字母或数字相接也放一个——中西文混排本来就
 * 该留一个空隙（「做上去了 12%」），这一条和全站中文写作的行规一致。
 *
 * 上一行以连字符结尾的原样接上、连字符留着：简历里 co-founder、end-to-end
 * 这种真连字符远比换行连字符多，删掉它的代价更大。
 */
function joiner(prev: string, cur: string): string {
  if (/-$/.test(prev)) return "";
  const pLatin = /[a-z0-9]$/i.test(prev);
  const cLatin = /^[a-z0-9]/i.test(cur);
  const pCjk = CJK_END.test(prev);
  const cCjk = CJK_START.test(cur);
  if (pCjk && cCjk) return "";
  return (pLatin && cLatin) || (pCjk && cLatin) || (pLatin && cCjk) ? " " : "";
}

interface WrapLine {
  raw: string;
  text: string;
  gap: boolean;
  marked: boolean;
  listMark: boolean;
  head: boolean;
}

/**
 * 把被硬换行劈开的物理行接回一条逻辑行。
 *
 * 进来是原始行（还带着缩进和记号），出去还是原始行，只是少了几行、有几行变长了。
 * 放在解析的最前面，所以粘贴进来的和导入进来的走的是同一条路——用户可能直接
 * 从 PDF 里复制粘贴，那条路不经过导入解析。
 */
/**
 * 这一行像不像基本信息里那种一格一格的内容（「性别：男」「Tele: 178-…」）。
 *
 * 三个条件同时成立才算：标签短、整行短、冒号后面那截也短且不带句读。三条缺一不可——
 * 只要有一条放宽，「产品简介：对标『个人级 Palantir』，形态为……」这种长要点就会被
 * 判成一格，接着它被硬换行劈开的下半句就再也接不回来。
 */
function looksLikeField(s: string): boolean {
  const m = s.match(/^\s*[^:：\s]{1,8}\s*[:：](.*)$/);
  if (!m) return false;
  const tail = m[1].trim();
  return visibleLen(s) <= 24 && visibleLen(tail) <= 16 && !/[。；;，,、]/.test(tail);
}

interface RejoinedLines {
  lines: string[];
  gapBefore: boolean[];
}

function rejoinWrapped(kept: string[], gapBefore: boolean[]): RejoinedLines {
  const L: WrapLine[] = kept.map((raw, i) => {
    const f = readLineFmt(raw);
    const bare = clean(raw);
    return {
      raw,
      text: f.text,
      gap: !!gapBefore[i],
      marked: f.marked,
      listMark: f.fmt.list === "ul" || f.fmt.list === "ol",
      /* 小节标题和条目头都不参与接续：它们本来就是独立一行 */
      head: isHead(bare) || DATE_RANGE.test(bare) || !!storedEntryHead(bare),
    };
  });

  /* 分段：连续的正文行算一段，小节标题、条目头、空行都断段。标题和条目头自己
     不属于任何段（记 -1）。「排满了」和「这一段里有收尾的行」两个统计量按段算——
     跨段比长度没有意义，一段技能列表和一段散文的行长本来就不是一个量级。 */
  const seg: number[] = new Array(L.length).fill(-1);
  let s = 0;
  for (let i = 0; i < L.length; i++) {
    if (L[i].head) {
      s++;
      continue;
    }
    if (L[i].gap) s++;
    seg[i] = s;
  }
  const stat = new Map<number, { wrap: number; closed: number; open: number; list: boolean }>();
  for (let i = 0; i < L.length; i++) {
    if (seg[i] < 0) continue;
    const k = seg[i];
    const st = stat.get(k) ?? { wrap: 0, closed: 0, open: 0, list: false };
    st.wrap = Math.max(st.wrap, L[i].text.length);
    if (ENDS_CLOSED.test(L[i].text)) st.closed++;
    else st.open++;
    if (L[i].listMark) st.list = true;
    stat.set(k, st);
  }

  const out: string[] = [];
  /* 接行以后，逻辑行仍要记住它第一段物理行前有没有空行。解析抬头时这个边界用来
     区分「姓名下面的职位标签」和「联系方式之后真正开始的正文」。早先这里只返回
     文本，序列化写出的空行在下一次解析时被丢掉，于是正文第一行会漂进 contacts。 */
  const outGapBefore: boolean[] = [];
  /* 上一行在 out 里的下标；-1 表示上一行不接受接续 */
  let at = -1;
  let prev: WrapLine | null = null;
  for (let i = 0; i < L.length; i++) {
    const cur = L[i];
    const join = (() => {
      if (!prev || at < 0) return false;
      /* ---- 硬否决 ---- */
      if (cur.gap) return false;
      if (cur.head) return false;
      /*
       * 下一行带列表记号时，通常就是他自己写的另一条要点，不接。
       *
       * 但有一种情形必须接：**这份稿子已经被我们自己存坏过一次。** 早期的解析把一条
       * 被硬换行劈开的要点认成了两条，编辑器一存，两半各自被写上「- 」，成了两条
       * 独立要点——从此再怎么修解析层都救不回来，因为它俩现在长得就像两条要点。
       * 用户手上那份稿子正是这个状态：纸上「（如突发新闻、政」和「策草案、金融信号）」
       * 各带一个圆点。
       *
       * 所以带记号的行也给一次机会，但**只认那两种不可能是真结尾的证据**（下面那两条
       * 强信号里的前两条）：上一行有括号书名号引号开了没关，或者上一行结尾是收不住的
       * 虚词。一条写完的要点不会停在「（」或者「以」上。剩下那两条较软的信号
       * （同段有别的行带记号、上一行排满了）对带记号的行一律不算——那两条在这里会把
       * 他本来分开的要点粘起来。
       */
      const 下一行自带记号 = cur.marked;
      if (prev.head) return false;
      if (seg[i] < 0 || seg[i] !== seg[i - 1]) return false;
      const p = out[at].replace(/\s+$/, "");
      const ptext = readLineFmt(p).text;
      if (!ptext || ENDS_CLOSED.test(ptext)) return false;
      /* 「性别：男」这类一格一格的内容不是散文，不接也不被接。
         判据不能只看「有没有冒号」——中文简历的要点大量写成「产品简介：……」
         「AI+游戏商业化：……」，一票否决之后，正是这种要点被硬换行劈开时永远接不
         回来。用户实测撞上的两处都栽在这一条：「（如突发新闻、政」「策草案、金融
         信号）」和「以 LLM 能力将玩家碎片行」「为压缩为意图标签」，两条的上一行
         都恰好带一个冒号。所以要真的长得像一格才否决，见 looksLikeField。 */
      if (looksLikeField(ptext) || looksLikeField(cur.text)) return false;
      /* 续行是从这几类字符续起的：中文、小写拉丁字母、数字、括号引号。
         数字开头不算「新编号项」——真的编号项写成 `1. `，readLineFmt 已经把它
         认成记号挡在上面了；这里再拦一道，「…做上去了」接「12%，并沉淀成…」
         这种被劈开的数字就永远接不回去。 */
      if (!CONT_START.test(cur.text)) return false;
      if (!CJK_END.test(ptext) && !LATIN_END.test(ptext)) return false;
      /* ---- 强信号，命中一条就接 ---- */
      /* 一、括号书名号引号开了没关。病灶一（「（如突发新闻、政」）就是这个 */
      /* 三、上一行结尾是收不住的虚词。这两条比「大写字母开头」硬，先判：
         英文里「…with the help of」接「Stellar Tech」，下一行确实是大写开头。 */
      if (hasOpenPair(ptext)) return true;
      if (
        (下一行自带记号 ? DANGLING_MARKED_ZH : DANGLING_ZH).test(ptext)
        || DANGLING_EN.test(ptext)
      ) return true;
      if (下一行自带记号 && savedSplitEvidence(ptext, cur.text)) return true;
      /* 到这里还没返回、而下一行自带记号的，就是他自己写的另一条要点：下面那两条较软的
         信号不适用于带记号的行（会把本来分开的要点粘起来）。 */
      if (下一行自带记号) return false;
      /* 大写字母开头的是新句子，除非上面那两条已经说了它是续行 */
      if (/^[A-Z]/.test(cur.text)) return false;
      const st = stat.get(seg[i]);
      /* 二、同一段里别的行带列表记号，这一行偏偏没有——它是掉了记号的续行 */
      if (st?.list) return true;
      /* 四、上一行排满了，而且这一段里**有**正常收尾的行。
         那个「有」是这一条的全部要害：整段都不收尾时（很多简历所有要点都不写句号）
         「不收尾」不携带任何信息，这时一律不接，否则会把他本来分开的要点粘成一条。 */
      if (st && st.closed > 0 && st.wrap >= 12 && ptext.length >= st.wrap - 2) return true;
      return false;
    })();

    if (join) {
      const p = out[at].replace(/\s+$/, "");
      out[at] = p + joiner(readLineFmt(p).text, cur.text) + cur.text;
      /* prev 不动：接上之后仍然由同一行继续往后接（三行劈成的也能接回一条） */
      continue;
    }
    out.push(cur.raw);
    outGapBefore.push(cur.gap);
    at = out.length - 1;
    prev = cur;
  }
  return { lines: out, gapBefore: outGapBefore };
}

export function parseResume(text: string): ResumeDoc {
  text = normalizeResumeCharacters(text);
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\t/g, "  "));
  /* 空行在下面就被丢掉了，但「这一行前面隔过空行」是接续判断里最硬的一条否决
     （空行是他自己划的段落边界），所以丢之前先把它记下来。 */
  const raw: string[] = [];
  const gapBefore: boolean[] = [];
  let blank = false;
  for (const l of lines) {
    const cleaned = clean(l);
    if (!cleaned) {
      blank = true;
      continue;
    }
    /* PDF 页眉偶尔会把装饰圆点单独抽成一行。它没有任何简历语义，却会因为“很短”
       被抬头扫描当成联系方式，保存后又从正文移到抬头。只丢单字符装饰点；带正文的
       项目符号和真正的分隔线仍按原文进入解析。 */
    if (/^[.·•]$/u.test(cleaned)) continue;
    raw.push(l);
    gapBefore.push(blank);
    blank = false;
  }
  /* 被硬换行劈开的物理行先接回去，再谈拆结构——顺序反了的话，半句话会先被
     当成一条要点定下来，后面就没机会补救了。 */
  const { lines: kept, gapBefore: keptGapBefore } = rejoinWrapped(raw, gapBefore);
  /* 新增的普通富文本模块用标准 Markdown 二级标题记录明确段落边界。只认二级及以下：
     `# NAME` 仍可作为导入稿姓名；`## My projects` 则无论下一行有没有日期，都稳定
     还原为一个 richText 小节。尾部可选的 `##` 是合法 Markdown 闭合写法。 */
  const explicitSectionTitles = kept.map((line) => {
    /* `\##` 是普通富文本正文里以井号开头的一行，不是新模块。闭合井号只有前面
       真有空格时才剥；否则 `## C#` 会被错误解析成标题 `C`。 */
    if (/^\s{0,3}\\#{2,6}\s+/.test(line)) return null;
    const match = /^\s{0,3}#{2,6}\s+(.+?)\s*$/.exec(line);
    const title = match?.[1].replace(/\s+#+\s*$/, "").trim();
    return title?.replace(/[:：]$/, "") || null;
  });
  /* 记住每一行原本带不带项目符号。clean() 会把「- 」剥掉，而「这行是不是要点」
     恰恰是判小节标题时最要紧的一条信息——剥完就分不出来了。 */
  const nonEmpty = kept.map(clean);
  const wasBullet = kept.map((l) => BULLET_MARK.test(l));
  /* 行首缩进的条目头是子条目。clean() 会把缩进剥掉，所以在剥之前先记下来 */
  const wasIndent = kept.map((l) => /^(?:\s{2,}|　)/.test(l));
  /* 行格式（编号、缩进、对齐）也在剥之前读一遍。text 是剥干净的正文，
     进 bullets / loose 的就是它——记号只活在 fmt 里，不进别人的视野。 */
  const fmts = kept.map(readLineFmt);
  /* 带列表记号或行首标签的行是正文，不是小节标题，也不是条目头。
     缩进的项目符号尤其要挡住：`  - 2021 年上线了 x` 带着年份区间，
     不挡就会被认成一段缩进的子经历，存一次读一次就多分裂一段。 */
  const bodyMark = fmts.map((f) => f.marked);
  if (!nonEmpty.length) return { name: "", contacts: [], sections: [] };

  /* 姓名：第一行，且看着不像一整句话。

     英文简历常把姓名排成全大写。通用标题规则也会把全大写短行当标题，因此旧实现
     会把 `NICHOLAS CHANG` 这类姓名拒掉。不能简单取消大写标题规则，否则
     `EXPERIENCE` 会被提成姓名；只在姓名后紧邻真实联系方式、且首行不是已知模块名
     或 `CV / RESUME` 这类文档标签时放行。 */
  let i = 0;
  let name = "";
  const first = nonEmpty[0];
  const contactBelowName = nonEmpty.slice(1, 4).some(contactSignal);
  const upperNameWithContact =
    contactBelowName &&
    first.length <= 40 &&
    /^[\p{L}\p{M}][\p{L}\p{M} .'-]*$/u.test(first) &&
    !isKnownResumeHeading(first) &&
    !/^(?:cv|resume|curriculum\s+vitae|履歴書|職務経歴書)$/i.test(first.trim());
  if (
    first.length <= (upperNameWithContact ? 40 : 24) &&
    !/[。；;]/.test(first) &&
    !explicitSectionTitles[0] &&
    (!isHead(first) || upperNameWithContact) &&
    !contactSignal(first) && !storedEntryHead(first)
  ) {
    name = first;
    i = 1;
  }
  /* 联系方式：姓名后面连着的几行里带联系信息的。
     一行里通常是「岗位　城市　邮箱　电话」，用全角空格或两个以上半角空格隔开——
     拆成几段各占一格，排出来才是「岗位 | 城市 | 邮箱」那种一条线，不是一长串。 */
  const contacts: string[] = [];
  /* 中文简历常把性别和联系方式排在同一行。性别不是联系方式，不能因为没认出来就
     倒进“其他联系方式”；先从抬头摘出来，稍后放进真正的“基本信息”小节。 */
  const headerBasic: string[] = [];
  /* 判据原来是「带联系信号 **或者** 短于 40 字」。于是一份没有小标题的简历里，
     「带过一条推荐策略线，把点击率做上去了 12%」这种一句话的成绩也被当成联系方式
     塞进抬头——实测一份 51 字的简历，四行正文全进了联系方式，正文一行不剩。
     现在：带联系信号的照收；不带信号的只有紧跟姓名的头两行、且短、且不像一句话
     （没有逗号句号）时才收，那两行通常是「产品经理」「阿里巴巴」这种抬头。 */
  for (let n = 0; i < nonEmpty.length && !isHead(nonEmpty[i]) && !explicitSectionTitles[i]; n++) {
    const line = nonEmpty[i];
    if (storedEntryHead(line)) break;
    const signal = contactSignal(line);
    const tagline =
      n <= 1 &&
      line.length <= 24 &&
      /[\p{L}\p{N}]/u.test(line) &&
      !/[。！？；，,.]/.test(line);
    /* 序列化器会在抬头与正文之间写一个空行。联系方式已经出现后，越过这个空行的
       无标签短句属于正文，而不是第二条职位标签；不拦住它，保存一次就会把正文第一
       行抬进 contacts，再保存又继续漂移。真实联系信号仍允许跨空行读取。 */
    if (!signal && tagline && keptGapBefore[i] && contacts.length > 0) break;
    if (!signal && !tagline) break;
    /* 短而不带联系信号、且下一行就是条目头的行，多半是词表外的模块名
       （「创业与项目」这类）——停手交给正文解析，别吞成联系方式 */
    if (!signal && (DATE_RANGE.test(nonEmpty[i + 1] ?? "") || storedEntryHead(nonEmpty[i + 1] ?? ""))) break;
    for (const part of line.split(/[　]+|\s{2,}|\s*[｜|]\s*|\s*·\s*/)) {
      const s = part.trim();
      if (!s) continue;
      const gender = s.match(/^(?:(?:性别|gender|sex)\s*[：:]\s*)?(男|女|男性|女性|其他|不公开)$/iu);
      if (gender) {
        headerBasic.push(`性别：${gender[1]}`);
        continue;
      }
      contacts.push(s);
    }
    i++;
  }

  const sections: DocSection[] = [];
  if (headerBasic.length) sections.push({ title: "基本信息", entries: [], loose: headerBasic });
  const ensure = (title: string, richText = false) => {
    const s: DocSection = { title, entries: [], loose: [], ...(richText ? { richText: true as const } : {}) };
    sections.push(s);
    return s;
  };
  /* 记号是稀客：一整份简历里多半一个都没有。所以格式数组先攒着，
     收尾时全默认的整个丢掉——老简历解析出来要和加这套之前一模一样。 */
  const looseFmts = new Map<DocSection, LineFmt[]>();
  const entryFmts = new Map<DocEntry, LineFmt[]>();
  const pushLine = (
    bucket: string[],
    store: LineFmt[],
    i: number,
    kind: "bullet" | "loose",
    text = fmts[i].text,
  ) => {
    const f = { ...fmts[i].fmt };
    /* 跟这个位置的默认样子一样就不记：条目要点写 `- ` 本来就是默认，
       记下来老简历就凭空多出一个 fmt 数组，往下每一步都要多带一份没用的东西。 */
    if (f.list && f.list === listOf({}, kind)) delete f.list;
    bucket.push(text);
    store.push(f);
  };

  for (; i < nonEmpty.length; i++) {
    const line = nonEmpty[i];
    const explicitTitle = explicitSectionTitles[i];
    if (explicitTitle) {
      /* 只有五类经历模块进入结构化表单。技能、荣誉、总结、语言、作品集和自定义
         标题即使属于已知标题，也必须保留完整富文本编辑器。 */
      const explicitKind = kindOf(explicitTitle);
      const structured = isKnownResumeHeading(explicitTitle) && (
        explicitKind === "work" || explicitKind === "edu" || explicitKind === "intern"
        || explicitKind === "project" || explicitKind === "campus"
      );
      ensure(explicitTitle, !structured);
      continue;
    }
    /* 词表命中，或「很短、自己不带年份也不像句子、下一行就是条目头」——
       后者接住词表外的模块名（创业与项目、开源与社区这类）。 */
    /* 要点永远不是小节标题。少了这一条，「- 上线过两个系统」这种短要点只要后面
       紧跟着下一段经历的条目头，就会被当成小节标题，把那一段整个切出去——
       而「要点后面接下一段经历」是简历里最常见的排法。 */
    /* 句中带冒号的行也不是小节标题：「性别：男」「政治面貌：中共党员」这类是
       基本信息那一格一格的内容（见 lib/resume-fields.ts）。行尾的冒号要先摘掉
       再判——「创业与项目：」这种带冒号的标题写法仍然要认得出来。 */
    const storedHead = !bodyMark[i] ? storedEntryHead(line) : null;
    /* 旧版保存的无日期项目只有“短名称 + 列表描述”。仅在标准项目模块的首条、
       明确空行或加粗名称处恢复；普通正文、列表项和自定义富文本不猜成项目。 */
    const previousSection = sections[sections.length - 1];
    const projectName = fmts[i].text.replace(/^\*\*(.+)\*\*$/, "$1").trim();
    const nextIsList = fmts[i + 1]?.fmt.list === "ul" || fmts[i + 1]?.fmt.list === "ol";
    const legacyProject = previousSection && !previousSection.richText
      && isKnownResumeHeading(previousSection.title) && kindOf(previousSection.title) === "project"
      && !isKnownResumeHeading(projectName) && !storedHead && !DATE_RANGE.test(line)
      && fmts[i].fmt.list !== "ul" && fmts[i].fmt.list !== "ol"
      && !fmts[i].fmt.ind && !fmts[i].fmt.align && nextIsList
      && projectName.length > 0 && projectName.length <= 80 && !/[。；;，,:：！？!?]/.test(projectName)
      && ((!previousSection.entries.length && !previousSection.loose.length)
        || keptGapBefore[i] || /^\*\*.+\*\*$/.test(fmts[i].text));
    const bare = line.replace(/[:：]\s*$/, "");
    if (!storedHead && !legacyProject && (
      isHead(line) ||
      (!bodyMark[i] &&
        headLen(bare) <= 14 &&
        !DATE_RANGE.test(line) &&
        !/[。，,;；@＠：:]/.test(bare) &&
        (DATE_RANGE.test(nonEmpty[i + 1] ?? "") || !!storedEntryHead(nonEmpty[i + 1] ?? "")))
    )) {
      ensure(clean(line).replace(/[:：]$/, ""));
      continue;
    }
    const cur = sections[sections.length - 1] ?? ensure("");
    /* 明确创建的普通富文本模块里，日期就是正文，不得再被标题词表或时间正则拆成
       entry。否则用户写一行“获奖时间 2023 - 2024”，保存后编辑器会突然变形。 */
    if (cur.richText) {
      let lf = looseFmts.get(cur);
      if (!lf) looseFmts.set(cur, (lf = []));
      pushLine(cur.loose, lf, i, "loose", fmts[i].text.replace(/^\\(?=#{2,6}\s+)/, ""));
      continue;
    }
    /* 带年份区间的行开一个新条目；「技能」这类小节里不开条目，全当散行。
       80 字符那道闸是为了挡住「句子里恰好有个年份」的长要点。中英对照稿的条目头
       天然是它的两倍（每一格两种语言），所以带竖线的放宽到 160——竖线是我们自己
       写出来的分格记号，成段的正文里基本不会出现，用它当第二道判据比单看长度稳。 */
    /* 判据从「整行多长」换成「日期出现在第几个字」。日期前面那截不超过 40 字，
       这一行就是抬头，后面拖多长都不影响判断——被焊接过的行、中英对照的双语行都能
       过。原来那两档长度留着兜底：日期出现在行尾很靠后时仍按长度判。 */
    const dm = bodyMark[i] ? null : line.match(DATE_RANGE);
    const headByDate = !!dm && dm.index !== undefined && dm.index <= HEAD_DATE_AT;
    /* 日期贴在行尾、后面没有正文时，抬头再长也是抬头。中英对照的抬头动辄上百字，
       又没有竖线可依（竖线是我们自己写出来的记号，导进来的 PDF 里不会有），只看
       长度会把整段教育经历打成散行。行内出现句末标点的排除掉——那是正文，不是抬头。 */
    const tail = dm && dm.index !== undefined ? line.slice(dm.index + dm[0].length).trim() : "";
    const headByTail = !!dm && tail.length < HEAD_REST_MIN && !/[。！？]/.test(line);
    const headByLen =
      !bodyMark[i] && DATE_RANGE.test(line) && (line.length <= 80 || (/[｜|]/.test(line) && line.length <= 160));
    if (storedHead || legacyProject || headByDate || headByTail || headByLen) {
      /* 缩进的条目头挂在上一条下面。前面没有条目时不算子条目——
         没有父的子条目在纸上就是一段莫名其妙的缩进 */
      const sub = wasIndent[i] && cur.entries.length > 0;
      const { rest, ...head } = storedHead
        ? { ...storedHead, rest: undefined }
        : legacyProject ? { head: projectName, meta: "", rest: undefined } : splitHead(line);
      const ent: DocEntry = { ...head, ...(sub ? { sub: true } : {}), bullets: [] };
      cur.entries.push(ent);
      const ef: LineFmt[] = [];
      entryFmts.set(ent, ef);
      /* 日期后面拖着的那段正文降级成第一条要点。样式跟着这一行，但不留列表记号——
         它本来不是写成要点的。 */
      if (rest) {
        const f = { ...fmts[i].fmt };
        delete f.list;
        ent.bullets.push(rest);
        ef.push(f);
      }
      continue;
    }
    const last = cur.entries[cur.entries.length - 1];
    if (last) {
      let ef = entryFmts.get(last);
      if (!ef) entryFmts.set(last, (ef = []));
      pushLine(last.bullets, ef, i, "bullet");
    } else {
      let lf = looseFmts.get(cur);
      if (!lf) looseFmts.set(cur, (lf = []));
      pushLine(cur.loose, lf, i, "loose");
    }
  }

  /* 收尾：只有真带了记号的才挂 fmt。老简历一个字段都不多出来 */
  for (const s of sections) {
    const lf = tidyFmt(looseFmts.get(s));
    if (lf) s.looseFmt = lf;
    for (const e of s.entries) {
      const ef = tidyFmt(entryFmts.get(e));
      if (ef) e.fmt = ef;
    }
  }

  /* 明确的小节即使尚未填写也属于编辑稿；纸面是否显示交给 visibleDoc。
     否则用户添加的项目经历或普通模块一经保存、重开就会消失。 */
  return { name, contacts, sections };
}

/**
 * 把采纳过的改写替换进稿子里。
 *
 * 匹配的是原句：改写记着 from（简历里的原句），在稿子里逐条找到它换成 to。
 * from 为空的是「建议新增」，追加到第一个有条目的小节的第一条下面——它们通常是
 * 补缺口的话，跟在最近一段经历后面读起来最顺。
 */
export function applyTailored(
  doc: ResumeDoc,
  accepted: { from: string; to: string }[]
): ResumeDoc {
  if (!accepted.length) return doc;
  const adds = accepted.filter((b) => !b.from.trim()).map((b) => b.to);
  const subs = accepted.filter((b) => b.from.trim());
  const norm = (s: string) => s.replace(/\s+/g, "");
  const swap = (s: string) => {
    const hit = subs.find((b) => norm(s).includes(norm(b.from)) || norm(b.from).includes(norm(s)));
    return hit ? hit.to : s;
  };
  const sections = doc.sections.map((sc) => ({
    ...sc,
    loose: sc.loose.map(swap),
    entries: sc.entries.map((e) => ({ ...e, bullets: e.bullets.map(swap) })),
  }));
  if (adds.length) {
    const target = sections.find((s) => s.entries.length);
    if (target) target.entries[0].bullets.push(...adds);
    else if (sections[0]) sections[0].loose.push(...adds);
    else sections.push({ title: "", entries: [], loose: adds });
  }
  return { ...doc, sections };
}

export interface TailoredDocumentResolution {
  summary?: string;
  decisions: Record<string, boolean>;
  bullets: Array<{ id?: string; from: string; to: string }>;
  /** 岗位版首次生成时的完整正文。用于撤销已落入正文的 AI 摘要，同时保护后续手改。 */
  generatedSnapshotText?: string;
}

const SUMMARY_HEADINGS = new Set([
  "自我评价",
  "个人总结",
  "summary",
  "professional summary",
  "personal summary",
  "career summary",
  "profile",
  "personal profile",
  "self-assessment",
  "self assessment",
  "objective",
  "career objective",
].map(normalizeResumeHeading));

function isSummarySection(section: Pick<DocSection, "title">): boolean {
  return SUMMARY_HEADINGS.has(normalizeResumeHeading(section.title));
}

function summarySectionPayload(section: DocSection | undefined): string {
  if (!section) return "";
  return JSON.stringify({ loose: section.loose, entries: section.entries });
}

/**
 * 预览、编辑、导出、邮件和分享共用的岗位版最终正文。只有明确采纳的建议进入稿件；
 * 待定与拒绝项会恢复原句，新增建议则移除。函数可重复调用，已经落进正文的改写或摘要
 * 不会再次追加，因此结构化编辑保存后不会出现双份 Summary。
 */
export function resolveTailoredDocument(
  base: ResumeDoc,
  tailored: TailoredDocumentResolution,
  summaryHeading: string
): ResumeDoc {
  const norm = (value: string) => value.replace(/\s+/g, "").trim();
  const summary = tailored.summary?.trim() ?? "";
  const decisions = tailored.decisions;
  const rules = tailored.bullets.map((bullet, index) => ({
    ...bullet,
    decision: decisions[bullet.id ?? String(index)],
  }));
  const transform = (line: string): string | null => {
    const key = norm(line);
    for (const rule of rules) {
      if (key !== norm(rule.to)) continue;
      if (rule.decision === true) return rule.to;
      return rule.from.trim() ? rule.from : null;
    }
    for (const rule of rules) {
      if (rule.decision !== true || !rule.from.trim()) continue;
      const from = norm(rule.from);
      if (key === from || key.includes(from) || from.includes(key)) return rule.to;
    }
    return line;
  };
  const sections = base.sections.map((section) => {
      const loosePairs = section.loose.map((line, index) => ({ line: transform(line), fmt: section.looseFmt?.[index] }))
        .filter((item): item is { line: string; fmt: LineFmt | undefined } => item.line !== null);
      return {
        ...section,
        loose: loosePairs.map((item) => item.line),
        ...(section.looseFmt ? { looseFmt: tidyFmt(loosePairs.map((item) => item.fmt)) } : {}),
        entries: section.entries.map((entry) => {
          const pairs = entry.bullets.map((line, index) => ({ line: transform(line), fmt: entry.fmt?.[index] }))
            .filter((item): item is { line: string; fmt: LineFmt | undefined } => item.line !== null);
          return {
            ...entry,
            bullets: pairs.map((item) => item.line),
            ...(entry.fmt ? { fmt: tidyFmt(pairs.map((item) => item.fmt)) } : {}),
          };
        }),
      };
    });
  const acceptedAdds = rules
    .filter((rule) => rule.decision === true && !rule.from.trim())
    .map((rule) => rule.to)
    .filter((line) => !sections.some((section) => section.loose.some((value) => norm(value) === norm(line))
      || section.entries.some((entry) => entry.bullets.some((value) => norm(value) === norm(line)))));
  if (acceptedAdds.length) {
    const target = sections.find((section) => section.entries.length);
    if (target) target.entries[0].bullets.push(...acceptedAdds);
    else if (sections[0]) sections[0].loose.push(...acceptedAdds);
    else sections.push({ title: "", entries: [], loose: acceptedAdds });
  }
  if (summary) {
    const currentSummaryIndexes = sections
      .map((section, index) => isSummarySection(section) ? index : -1)
      .filter((index) => index >= 0);
    const snapshot = tailored.generatedSnapshotText?.trim()
      ? parseResume(tailored.generatedSnapshotText)
      : null;
    const snapshotSummary = snapshot?.sections.find(isSummarySection);
    const snapshotPayload = summarySectionPayload(snapshotSummary);
    const aiSummary = sections.find((section) => isSummarySection(section)
      && section.entries.length === 0
      && section.loose.length === 1
      && norm(section.loose[0]) === norm(summary));
    /* 只有和“生成时原摘要”及“当前 AI 摘要”都不同的内容才算用户手改。没有旧快照的
       迁移数据不冒险猜手改，直接把第一段摘要视为原摘要。 */
    const manualSummary = snapshotSummary
      ? sections.find((section) => isSummarySection(section)
        && summarySectionPayload(section) !== snapshotPayload
        && section !== aiSummary)
      : undefined;
    const fallbackSummary = snapshotSummary
      ?? sections.find((section) => isSummarySection(section) && section !== aiSummary);
    let resolvedSummary: DocSection | undefined;
    if (manualSummary) {
      resolvedSummary = manualSummary;
    } else if (decisions.summary === true) {
      resolvedSummary = {
        ...(fallbackSummary ?? aiSummary ?? { title: summaryHeading, entries: [], loose: [] }),
        title: fallbackSummary?.title || summaryHeading,
        entries: [],
        loose: [summary],
        looseFmt: undefined,
      };
    } else {
      resolvedSummary = fallbackSummary;
    }
    if (currentSummaryIndexes.length) {
      const insertAt = currentSummaryIndexes[0];
      for (let index = currentSummaryIndexes.length - 1; index >= 0; index--) {
        sections.splice(currentSummaryIndexes[index], 1);
      }
      if (resolvedSummary) sections.splice(insertAt, 0, resolvedSummary);
    } else if (resolvedSummary) {
      sections.unshift(resolvedSummary);
    }
  }
  return { ...base, sections };
}

/* ---- 条目的身份 -------------------------------------------------------------
   「这一版不投这一段」需要指得住某一条经历。主档是纯文本，条目没有 id，也不该
   为此往正文里塞记号——那份文本要被找岗位、判匹配、抽经历、模拟面试读，多一个
   记号就是多一处噪音。

   所以身份由内容算出来：条目头加时间那一格，去掉空白与标点后取指纹。
   拖动排序、改要点都不影响它；改了公司名或时间会换一个指纹，那一条就回到显示
   状态——这是有意的，改名之后它已经不是原来那一段了，默认露出来比默认藏起来安全。 */

/** 条目指纹。同一条经历在任何时候算出来都一样，与它排在第几位无关 */
export function entryKey(
  e: Pick<DocEntry, "head" | "meta"> & Partial<Pick<DocEntry, "role" | "dept" | "city">>
): string {
  const s = [e.head, e.role ?? "", e.dept ?? "", e.city ?? "", e.meta].join("|").replace(/[\s　]+/g, "").toLowerCase();
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/**
 * 去掉这一版不显示的条目。
 *
 * 整块模块的条目都被藏起来、并且没有散行时，模块标题也一起不出现——纸上留一个
 * 光秃秃的「工作经历」下面什么都没有，比藏错了还难看。
 */
export function visibleDoc(doc: ResumeDoc, hidden?: ReadonlySet<string>): ResumeDoc {
  const sections = doc.sections
    .map((s) => {
      /* 父条目藏了，挂在它下面的子条目一起藏——留下无主的缩进比藏错还难看 */
      let parentGone = false;
      return {
        ...s,
        entries: s.entries.filter((e) => {
          if (e.sub) return !parentGone;
          parentGone = hidden?.has(entryKey(e)) ?? false;
          return !parentGone;
        }),
      };
    })
    .filter((s) => s.entries.length || s.loose.length);
  return { ...doc, sections };
}

export function visibleLen(s: string): number {
  return inlineTokens(s).reduce((n, tk) => n + tk.s.length, 0);
}

/* ---- 时间写法 ---------------------------------------------------------------
   同一份简历里既写「2023年4月」又写「2024.05」，在纸上一眼就看得出没收拾过。
   诊断早就能查出来（resume-check 的 e-date），但只会抱怨、改不了——这里把它补成
   一个动作。

   只动条目的 meta（时间与地点那一格），不动要点正文：正文里的数字可能是营收、
   版本号、占比，认成日期改掉就是篡改他的事实。 */

const MON_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** 五种写法各拿一个样例当家族名，界面上直接显示这个样例 */
export const DATE_FAMILIES = ["2023年4月", "2023.04", "2023-04", "2023/04", "Apr 2023"] as const;

/** meta 里的时间写法归一成家族，混用超过一种就该统一 */
export function dateFamily(meta: string): string | null {
  if (/\d{4}年\d{1,2}月/.test(meta)) return "2023年4月";
  if (/\d{4}\.\d{1,2}/.test(meta)) return "2023.04";
  if (/\d{4}-\d{1,2}/.test(meta)) return "2023-04";
  if (/\d{4}\/\d{1,2}/.test(meta)) return "2023/04";
  if (/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{4}/i.test(meta)) return "Apr 2023";
  return null;
}

/** 每种写法各出现在多少个条目里。按第一次出现的顺序排，用来挑「多数派」 */
export function dateFamilyCounts(doc: ResumeDoc): Map<string, number> {
  const m = new Map<string, number>();
  for (const s of doc.sections)
    for (const e of s.entries) {
      const f = dateFamily(e.meta);
      if (f) m.set(f, (m.get(f) ?? 0) + 1);
    }
  return m;
}

/**
 * 该统一成哪一种：用得最多的那种。一样多就用简历里先出现的那种——
 * 他从上面那段开始写的时候选了什么，就跟着它。
 */
export function majorityDateFamily(doc: ResumeDoc): string | null {
  const counts = [...dateFamilyCounts(doc).entries()];
  if (!counts.length) return null;
  /* sort 在 JS 里是稳定的，所以并列时保留插入顺序（= 简历里出现的顺序） */
  return counts.sort((a, b) => b[1] - a[1])[0][0];
}

function fmtDate(y: number, m: number, to: string): string {
  const p = String(m).padStart(2, "0");
  if (to === "2023年4月") return `${y}年${m}月`;
  if (to === "2023-04") return `${y}-${p}`;
  if (to === "2023/04") return `${y}/${p}`;
  if (to === "Apr 2023") return `${MON_EN[m - 1]} ${y}`;
  return `${y}.${p}`;
}

/* 年份后面跟月份才算日期。`(?!\d)` 是为了别把「2016-2020」的后半截当成第 20 个月：
   贪婪匹配先吃到「20」，被这个否定预查挡掉，回退成「2」又被挡掉，于是整段不动。
   月份还要落在 1–12 之内，双重保险。 */
const D_CJK = /(\d{4})\s*年\s*(\d{1,2})\s*月/g;
const D_NUM = /(\d{4})([.\-/])(\d{1,2})(?!\d)/g;
const D_MON = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(\d{4})\b/gi;

/** 把一段文字里的年月统一成 to 那种写法。「至今 / present」这类不带月份的原样不动 */
export function unifyDateText(s: string, to: string): string {
  const num = (y: string, mm: string, whole: string) => {
    const m = Number(mm);
    return m >= 1 && m <= 12 ? fmtDate(Number(y), m, to) : whole;
  };
  let out = s.replace(D_CJK, (w, y, mm) => num(y, mm, w));
  out = out.replace(D_NUM, (w, y, _sep, mm) => num(y, mm, w));
  out = out.replace(D_MON, (w, mon, y) => {
    const i = MON_EN.findIndex((x) => x.toLowerCase() === String(mon).slice(0, 3).toLowerCase());
    return i >= 0 ? fmtDate(Number(y), i + 1, to) : w;
  });
  return out;
}

/** 整份统一时间写法。只改 meta，正文一个字不碰 */
export function unifyDates(doc: ResumeDoc, to: string): ResumeDoc {
  return {
    ...doc,
    sections: doc.sections.map((s) => ({
      ...s,
      entries: s.entries.map((e) => (e.meta ? { ...e, meta: unifyDateText(e.meta, to) } : e)),
    })),
  };
}
