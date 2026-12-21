/* ============================================================================
   简历语言版本生成
   ----------------------------------------------------------------------------
   英文版不是一段“翻译结果”，而是主档派生出来、随后可独立编辑和交付的一等文档。
   这一层只把稳定结构节点交给模型；排版、列表、粗体、斜体和链接地址仍由程序持有。
   模型漏节点、改数字、弄丢格式哨兵时整次作废，绝不保存半份简历。
   ============================================================================ */
import { genJson } from "./gen";
import { fnv1aBase36 } from "./hash";
import { entryKey, inlineTokens, parseResume, unifyDates, type DocEntry, type DocSection, type ResumeDoc } from "./resume-doc";
import { serializeResume } from "./resume-serialize";
import { detectResumeLanguage } from "./resume-fonts";
import { normalizeResumeHeading } from "./resume-headings";
import { parseResumePeriod } from "./resume-date";
import { kindOf } from "./resume-modules";

export type ResumeTranslationFailure = "service-text" | "incomplete" | "structure" | "facts" | "format" | "ambiguous";

export class ResumeTranslationError extends Error {
  constructor(public readonly kind: ResumeTranslationFailure) {
    super(kind);
    this.name = "ResumeTranslationError";
  }
}

export const detectLang = detectResumeLanguage;

export type ResumeNodeKind =
  | "name"
  | "contact"
  | "section"
  | "loose"
  | "head"
  | "role"
  | "department"
  | "city"
  | "date"
  | "bullet";

export interface ResumeTextNode {
  id: string;
  kind: ResumeNodeKind;
  text: string;
}

interface TranslationReply {
  nodes?: Array<{ id?: unknown; spans?: unknown }>;
}

interface TranslationTextReply {
  nodes?: unknown;
}

interface TranslationPartReply {
  parts?: Array<{ id?: unknown; text?: unknown }>;
}

type TranslationSpan = { type: "text"; text: string } | { type: "slot"; id: string };

interface TranslationPayloadNode extends Pick<ResumeTextNode, "id" | "kind"> {
  spans: TranslationSpan[];
}

type TranslationPayloadPart =
  | { type: "text"; id: string; text: string }
  | { type: "slot"; id: string };

interface TranslationPartsPayloadNode extends Pick<ResumeTextNode, "kind"> {
  spans: TranslationPayloadPart[];
}

export interface ResumeTranslationResult {
  doc: ResumeDoc;
  text: string;
  pendingReview: Array<"name">;
  generatedNodeHashes: Record<string, string>;
}

function hashText(value: string): string {
  return fnv1aBase36(value);
}

interface ResumeNodeBinding extends ResumeTextNode {
  write: (value: string) => void;
}

function semanticToken(value: string): string {
  return hashText(value.normalize("NFKC").replace(/[\s\p{P}\p{S}]+/gu, "").toLowerCase());
}

function uniqueSemanticId(base: string, seen: Map<string, number>): string {
  const count = (seen.get(base) ?? 0) + 1;
  seen.set(base, count);
  return count === 1 ? base : `${base}~${count}`;
}

/**
 * Node ids describe semantic content, never array positions. Reordering a
 * section, entry, contact or bullet therefore keeps its identity. Duplicate
 * content gets a deterministic occurrence suffix only within that identity.
 */
function resumeNodeBindings(doc: ResumeDoc): ResumeNodeBinding[] {
  const nodes: ResumeNodeBinding[] = [{ id: "name", kind: "name", text: doc.name, write: (value) => { doc.name = value; } }];
  const contacts = new Map<string, number>();
  doc.contacts.forEach((text, index) => {
    const id = uniqueSemanticId(`contact:${semanticToken(text)}`, contacts);
    nodes.push({ id, kind: "contact", text, write: (value) => { doc.contacts[index] = value; } });
  });
  const sections = new Map<string, number>();
  doc.sections.forEach((section) => {
    const sectionKind = kindOf(section.title);
    const anchor = sectionKind === "generic" || sectionKind === "compact"
      ? `title-${semanticToken(section.title)}`
      : `kind-${sectionKind}`;
    const sectionId = uniqueSemanticId(`section:${anchor}`, sections);
    nodes.push({ id: `${sectionId}:title`, kind: "section", text: section.title, write: (value) => { section.title = value; } });
    const looseLines = new Map<string, number>();
    section.loose.forEach((text, index) => {
      const id = uniqueSemanticId(`${sectionId}:loose:${semanticToken(text)}`, looseLines);
      nodes.push({ id, kind: "loose", text, write: (value) => { section.loose[index] = value; } });
    });
    const entries = new Map<string, number>();
    section.entries.forEach((entry) => {
      const entryId = uniqueSemanticId(`${sectionId}:entry:${entryKey(entry)}`, entries);
      nodes.push({ id: `${entryId}:head`, kind: "head", text: entry.head, write: (value) => { entry.head = value; } });
      if (entry.role) nodes.push({ id: `${entryId}:role`, kind: "role", text: entry.role, write: (value) => { entry.role = value; } });
      if (entry.dept) nodes.push({ id: `${entryId}:department`, kind: "department", text: entry.dept, write: (value) => { entry.dept = value; } });
      if (entry.city) nodes.push({ id: `${entryId}:city`, kind: "city", text: entry.city, write: (value) => { entry.city = value; } });
      if (entry.meta) nodes.push({ id: `${entryId}:date`, kind: "date", text: entry.meta, write: (value) => { entry.meta = value; } });
      const bullets = new Map<string, number>();
      entry.bullets.forEach((text, index) => {
        const id = uniqueSemanticId(`${entryId}:bullet:${semanticToken(text)}`, bullets);
        nodes.push({ id, kind: "bullet", text, write: (value) => { entry.bullets[index] = value; } });
      });
    });
  });
  return nodes;
}

export function resumeTextNodes(doc: ResumeDoc): ResumeTextNode[] {
  return resumeNodeBindings(doc).map(({ write: _write, ...node }) => node);
}

export function resumeNodeHashes(doc: ResumeDoc): Record<string, string> {
  return Object.fromEntries(resumeTextNodes(doc).map((node) => [node.id, hashText(node.text)]));
}

function cloneDoc(doc: ResumeDoc): ResumeDoc {
  return {
    ...doc,
    contacts: [...doc.contacts],
    sections: doc.sections.map((section) => ({
      ...section,
      loose: [...section.loose],
      looseFmt: section.looseFmt?.map((fmt) => ({ ...fmt })),
      entries: section.entries.map((entry) => ({
        ...entry,
        bullets: [...entry.bullets],
        fmt: entry.fmt?.map((fmt) => ({ ...fmt })),
      })),
    })),
  };
}


interface ProtectedPiece {
  token: string;
  source: string;
  href?: string;
  bold?: boolean;
  italic?: boolean;
  frozen?: boolean;
  fact?: boolean;
  wordBoundaryBefore?: boolean;
  wordBoundaryAfter?: boolean;
  ownsPercentSuffix?: boolean;
}

interface ProtectedText {
  text: string;
  pieces: ProtectedPiece[];
}

interface PreparedTranslation {
  protectedText: ProtectedText;
  spans: TranslationSpan[];
  slots: Map<string, string>;
}

function protectVisibleFacts(source: string, pieces: ProtectedPiece[], to: "en" | "zh"): string {
  return source.replace(LOCKED_FACT_PATTERN, (match, offset: number) => {
    /* 复用上游已经认识的 U 哨兵，旧 Worker 提示词也会把它当作不透明内容原样保留。
       数字不再裸露给模型，它便不能凭记忆把 47k 改回旧的 35k；目标语言的等价值
       由本地确定性恢复。 */
    const key = `U${pieces.length}`;
    const before = source.slice(0, offset);
    const after = source.slice(offset + match.length);
    pieces.push({
      token: key, source: renderLockedFact(match, to), frozen: true, fact: true,
      // 中文无需词间空格，英文需要；保留源文已有的 V5、N2、40h 等相连写法。
      wordBoundaryBefore: to === "en" && /[\s\u3400-\u9fff]$/u.test(before),
      wordBoundaryAfter: to === "en" && /^[\s\u3400-\u9fff]/u.test(after),
      ownsPercentSuffix: /[%％]$/u.test(match) && !/^\s*[%％]/u.test(after),
    });
    return `⟦${key}⟧`;
  });
}

/** URL 和数值事实不送模型；链接显示文字和格式文字则用成对哨兵包住。 */
function protectInline(source: string, to: "en" | "zh"): ProtectedText {
  const pieces: ProtectedPiece[] = [];
  let text = "";
  for (const token of inlineTokens(source)) {
    const isNakedLink = token.t === "link" && source[token.from - 1] !== "[";
    if (isNakedLink) {
      const key = `U${pieces.length}`;
      const marker = `⟦${key}⟧`;
      pieces.push({ token: key, source: token.s, href: token.href, frozen: true });
      text += marker;
      continue;
    }
    if (token.t === "link" || token.bold || token.italic) {
      const key = `F${pieces.length}`;
      pieces.push({
        token: key,
        source: token.s,
        ...(token.t === "link" ? { href: token.href } : {}),
        bold: token.bold,
        italic: token.italic,
      });
      text += `⟦${key}⟧${protectVisibleFacts(token.s, pieces, to)}⟦/${key}⟧`;
      continue;
    }
    text += protectVisibleFacts(token.s, pieces, to);
  }
  return { text, pieces };
}

function markText(text: string, piece: ProtectedPiece): string {
  let visible = text;
  if (piece.bold && piece.italic) visible = `***${visible}***`;
  else if (piece.bold) visible = `**${visible}**`;
  else if (piece.italic) visible = `*${visible}*`;
  return piece.href ? `[${visible}](${piece.href})` : visible;
}

function restoreInline(output: string, protectedText: ProtectedText): string {
  let restored = output;
  for (const piece of protectedText.pieces) {
    if (piece.frozen) {
      const marker = `⟦${piece.token}⟧`;
      if (restored.split(marker).length !== 2) throw new ResumeTranslationError(piece.fact ? "facts" : "format");
      const at = restored.indexOf(marker);
      let before = restored.slice(0, at);
      let after = restored.slice(at + marker.length);
      // 百分号已在受保护事实内，模型在相邻正文补出的同一后缀不能再次拼接。
      if (piece.ownsPercentSuffix) after = after.replace(/^\s*[%％]/u, "");
      if (piece.wordBoundaryBefore && /[A-Za-z]$/.test(before)) before += " ";
      if (piece.wordBoundaryAfter && /^[A-Za-z]/.test(after)) after = " " + after;
      restored = before + piece.source + after;
      continue;
    }
    const open = `⟦${piece.token}⟧`;
    const close = `⟦/${piece.token}⟧`;
    const start = restored.indexOf(open);
    const end = restored.indexOf(close, start + open.length);
    if (start < 0 || end < 0 || restored.indexOf(open, start + 1) >= 0 || restored.indexOf(close, end + 1) >= 0) {
      throw new ResumeTranslationError("format");
    }
    const visible = restored.slice(start + open.length, end);
    restored = restored.slice(0, start) + markText(visible, piece) + restored.slice(end + close.length);
  }
  if (/⟦\/?[FU]\d+⟧/.test(restored)) throw new ResumeTranslationError("format");
  return restored.trim();
}

/*
 * 数字、网址和格式边界不再要求模型回传。
 *
 * 只在提示词里说“请原样保留占位符”并不构成产品保证：长简历里模型偶尔会漏掉、
 * 重复或改写一个 Unicode 哨兵，应用随后只能把整份译文判废。这里把正文和占位
 * 分成 JSON span：模型能为了自然语序移动 slot，却永远看不到 slot 背后的 47k 等
 * 事实；本地最后把 slot 还原成受保护内容。相比让模型逐字抄 `⟦U0⟧`，结构化对象
 * 不会被标点规范化、Markdown 或 tokenizer 拆坏。
 */
function prepareTranslation(source: string, to: "en" | "zh"): PreparedTranslation {
  const protectedText = protectInline(source, to);
  const spans: TranslationSpan[] = [];
  const slots = new Map<string, string>();
  const sentinel = /⟦\/?[FU]\d+⟧/g;
  let cursor = 0;
  const appendText = (text: string) => {
    if (text) spans.push({ type: "text", text });
  };
  for (const match of protectedText.text.matchAll(sentinel)) {
    appendText(protectedText.text.slice(cursor, match.index));
    const raw = match[0];
    const inner = raw.slice(1, -1);
    const id = inner.startsWith("/") ? `${inner.slice(1)}_CLOSE`
      : inner.startsWith("F") ? `${inner}_OPEN` : inner;
    if (slots.has(id)) throw new ResumeTranslationError("structure");
    slots.set(id, raw);
    spans.push({ type: "slot", id });
    cursor = match.index! + match[0].length;
  }
  appendText(protectedText.text.slice(cursor));
  return { protectedText, spans, slots };
}

function stitchTranslatedSpans(prepared: PreparedTranslation, raw: unknown): string {
  if (!Array.isArray(raw)) throw new ResumeTranslationError("structure");
  const seenSlots = new Set<string>();
  const returnedSlots: string[] = [];
  let translatedText = "";
  let stitched = "";
  for (const row of raw) {
    if (!row || typeof row !== "object") throw new ResumeTranslationError("structure");
    const type = (row as { type?: unknown }).type;
    if (type === "text") {
      const text = (row as { text?: unknown }).text;
      if (typeof text !== "string") throw new ResumeTranslationError("structure");
      if (/[⟦⟧]/u.test(text)) throw new ResumeTranslationError("structure");
      translatedText += text;
      stitched += text;
      continue;
    }
    if (type === "slot") {
      const id = (row as { id?: unknown }).id;
      if (typeof id !== "string" || !prepared.slots.has(id) || seenSlots.has(id)) {
        throw new ResumeTranslationError("structure");
      }
      seenSlots.add(id);
      returnedSlots.push(id);
      stitched += prepared.slots.get(id)!;
      continue;
    }
    throw new ResumeTranslationError("structure");
  }
  if (seenSlots.size !== prepared.slots.size) {
    const missing = [...prepared.slots.keys()].filter((id) => !seenSlots.has(id));
    throw new ResumeTranslationError(missing.some((id) => id.startsWith("F")) ? "format" : "facts");
  }
  const expectedSlots = [...prepared.slots.keys()];
  const firstMoved = expectedSlots.findIndex((id, index) => returnedSlots[index] !== id);
  if (firstMoved >= 0) {
    const moved = [expectedSlots[firstMoved], returnedSlots[firstMoved]];
    throw new ResumeTranslationError(moved.some((id) => id.startsWith("F")) ? "format" : "facts");
  }
  const sourceText = prepared.spans
    .filter((span): span is Extract<TranslationSpan, { type: "text" }> => span.type === "text")
    .map((span) => span.text).join("");
  if (sourceText.trim() && !translatedText.trim()) throw new ResumeTranslationError("incomplete");
  return stitched;
}

/*
 * v3 不再让模型抄 slot 对象。
 *
 * 上游只翻译每个节点里按顺序编号的文字片段；数字、URL 和格式边界仍按源模板的
 * 固定位置由本地穿回去。这样模型既不可能漏掉一个事实，也不可能把两个指标对调。
 * Worker 还会用动态 JSON Schema 固定节点 key 和每个数组的长度；这里保留独立校验，
 * 防止非 OpenRouter 部署、错误配置或未来协议漂移把坏结果保存进简历。
 */
function stitchTranslatedTextParts(prepared: PreparedTranslation, raw: unknown): string {
  if (!Array.isArray(raw)) throw new ResumeTranslationError("structure");
  const expected = prepared.spans.filter((span) => span.type === "text");
  if (raw.length < expected.length) throw new ResumeTranslationError("incomplete");
  if (raw.length > expected.length) throw new ResumeTranslationError("structure");
  let textIndex = 0;
  let sourceText = "";
  let translatedText = "";
  let stitched = "";
  for (const span of prepared.spans) {
    if (span.type === "slot") {
      stitched += prepared.slots.get(span.id)!;
      continue;
    }
    sourceText += span.text;
    const text = raw[textIndex++];
    if (typeof text !== "string" || /[⟦⟧]/u.test(text)) {
      throw new ResumeTranslationError("structure");
    }
    translatedText += text;
    stitched += text;
  }
  if (sourceText.trim() && !translatedText.trim()) throw new ResumeTranslationError("incomplete");
  return stitched;
}

function scaledNumber(value: string, scale = 1): string {
  const clean = value.replace(/,/g, "");
  const number = Number(clean);
  if (!Number.isFinite(number)) return clean;
  const scaled = Number((number * scale).toPrecision(15));
  const prefix = clean.startsWith("+") ? "+" : "";
  return prefix + String(scaled);
}

function englishScale(unit: string): number {
  if (/^(?:k|thousand)$/i.test(unit)) return 1_000;
  if (/^(?:m|million)$/i.test(unit)) return 1_000_000;
  return 1_000_000_000;
}

function chineseScale(unit: string): number {
  return ({
    千: 1_000,
    万: 10_000,
    十万: 100_000,
    百万: 1_000_000,
    千万: 10_000_000,
    亿: 100_000_000,
    十亿: 1_000_000_000,
    百亿: 10_000_000_000,
    千亿: 100_000_000_000,
  } as Record<string, number>)[unit];
}

const ENGLISH_MONTHS = new Map([
  ["jan", "01"], ["january", "01"], ["feb", "02"], ["february", "02"],
  ["mar", "03"], ["march", "03"], ["apr", "04"], ["april", "04"],
  ["may", "05"], ["jun", "06"], ["june", "06"], ["jul", "07"], ["july", "07"],
  ["aug", "08"], ["august", "08"], ["sep", "09"], ["sept", "09"], ["september", "09"],
  ["oct", "10"], ["october", "10"], ["nov", "11"], ["november", "11"],
  ["dec", "12"], ["december", "12"],
]);

const ENGLISH_MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const ENGLISH_MONTH_PATTERN = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const CHINESE_NUMERAL_PATTERN = "[零〇一二两三四五六七八九十百千万亿]+";
const CHINESE_COUNT_UNIT_PATTERN = "(?:个|位|名|次|条|项|年|月|天|周|日|家|所|届|版|款|种|段|页|人|小时|强|大|轮|级|倍|分|点|座|篇|份|组|类|层|期|门|章|颗|台|场|赛季)";

function chineseNumeralValue(source: string): number {
  const digits: Record<string, number> = {
    零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4,
    五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
  };
  if (![...source].some((char) => "十百千万亿".includes(char))) {
    return Number([...source].map((char) => digits[char]).join(""));
  }
  const units: Record<string, number> = { 十: 10, 百: 100, 千: 1_000, 万: 10_000, 亿: 100_000_000 };
  let total = 0;
  let section = 0;
  let value = 0;
  for (const char of source) {
    if (Object.prototype.hasOwnProperty.call(digits, char)) {
      value = digits[char];
      continue;
    }
    const unit = units[char];
    if (unit < 10_000) {
      section += (value || 1) * unit;
    } else if (unit === 10_000) {
      section = (section + value || 1) * unit;
    } else {
      section += value;
      total += (section || 1) * unit;
      section = 0;
    }
    value = 0;
  }
  return total + section + value;
}

/* 长的事实必须排在裸数字前面，整段锁住后才能由本地恢复成目标语言写法。 */
const LOCKED_FACT_PATTERN = new RegExp([
  String.raw`\b${ENGLISH_MONTH_PATTERN}\.?\s+(?:\d{1,2},?\s+)?(?:19|20)\d{2}\b`,
  String.raw`\b\d{1,2}\s+${ENGLISH_MONTH_PATTERN}\.?\s+(?:19|20)\d{2}\b`,
  String.raw`\b(?:19|20)\d{2}\s*年\s*(?:1[0-2]|0?[1-9])\s*月(?:\s*(?:3[01]|[12]\d|0?[1-9])\s*日)?`,
  String.raw`\b(?:19|20)\d{2}\s*[./-]\s*(?:1[0-2]|0?[1-9])(?!\d)(?:\s*[./-]\s*(?:3[01]|[12]\d|0?[1-9])(?!\d))?`,
  String.raw`(?:(?:over|more\s+than|above)\s+)?(?:[$¥€£]\s*|(?:usd|rmb|cny)\s*)?[+-]?\d[\d,]*(?:\.\d+)?\s*(?:k|thousand|m|million|b|billion)\b(?:\s*\+)?`,
  String.raw`(?:(?:超过|超)\s*)?[+-]?\d[\d,]*(?:\.\d+)?\s*(?:千亿|百亿|十亿|千万|百万|十万|亿|万|千)(?:\s*(?:美金|美元|人民币|元))?(?:\s*\+)?`,
  String.raw`(?:千亿|百亿|十亿|千万|百万|十万)(?:量级)?(?!别|不|莫|切勿|记得|务必)`,
  String.raw`(?:tens?|hundreds?)\s+of\s+(?:thousands?|millions?|billions?)`,
  String.raw`(?:(?:over|more\s+than|above|超过|超)\s*)?[+-]?\d[\d,]*(?:\.\d+)?\s*(?:[%％]|percent(?:age\s+points?)?\b|个百分点|百分点|个点)`,
  String.raw`(?:over|more\s+than|above|超过|超)\s*[+-]?\d[\d,]*(?:\.\d+)?`,
  String.raw`[+-]?\d[\d,]*(?:\.\d+)?\s*\+`,
  /* 四条、五年、百大、八强等中文书写数量也必须隐藏。否则模型会把“百大”
     合理地译成 Top 100，却被事实校验误判为凭空新增 100；更重要的是，它也仍
     能把这些可见数量改写成别的值。只锁数字字符，量词继续交给模型处理语法。 */
  String.raw`${CHINESE_NUMERAL_PATTERN}(?=\s*${CHINESE_COUNT_UNIT_PATTERN})`,
  String.raw`\d[\d,]*(?:\.\d+)?`,
].join("|"), "gi");

function englishDate(year: string, month: string, day?: string): string {
  const label = ENGLISH_MONTH_LABELS[Number(month) - 1];
  return day ? `${label} ${Number(day)}, ${year}` : `${label} ${year}`;
}

function chineseDate(year: string, month: string, day?: string): string {
  return `${year}年${Number(month)}月${day ? `${Number(day)}日` : ""}`;
}

function readableEnglishMagnitude(value: number): string {
  const format = (amount: number) => String(Number(amount.toPrecision(15)));
  if (Math.abs(value) >= 1_000_000_000) return `${format(value / 1_000_000_000)} billion`;
  if (Math.abs(value) >= 1_000_000) return `${format(value / 1_000_000)} million`;
  if (Math.abs(value) >= 1_000) return `${format(value / 1_000)} thousand`;
  return format(value);
}

function readableChineseMagnitude(value: number): string {
  const format = (amount: number) => String(Number(amount.toPrecision(15)));
  if (Math.abs(value) >= 100_000_000) return `${format(value / 100_000_000)} 亿`;
  if (Math.abs(value) >= 10_000) return `${format(value / 10_000)} 万`;
  if (Math.abs(value) >= 1_000) return `${format(value / 1_000)} 千`;
  return format(value);
}

function renderLockedFact(source: string, to: "en" | "zh"): string {
  const value = source.normalize("NFKC").trim();
  let match = value.match(new RegExp(`^(${ENGLISH_MONTH_PATTERN})\\.?\\s+(?:(\\d{1,2}),?\\s+)?((?:19|20)\\d{2})$`, "i"));
  if (match) {
    const month = ENGLISH_MONTHS.get(match[1].toLowerCase())!;
    return to === "zh" ? chineseDate(match[3], month, match[2]) : englishDate(match[3], month, match[2]);
  }
  match = value.match(new RegExp(`^(\\d{1,2})\\s+(${ENGLISH_MONTH_PATTERN})\\.?\\s+((?:19|20)\\d{2})$`, "i"));
  if (match) {
    const month = ENGLISH_MONTHS.get(match[2].toLowerCase())!;
    return to === "zh" ? chineseDate(match[3], month, match[1]) : englishDate(match[3], month, match[1]);
  }
  match = value.match(/^((?:19|20)\d{2})\s*年\s*(1[0-2]|0?[1-9])\s*月(?:\s*(3[01]|[12]\d|0?[1-9])\s*日)?$/);
  if (match) return to === "en" ? englishDate(match[1], match[2], match[3]) : chineseDate(match[1], match[2], match[3]);
  match = value.match(/^((?:19|20)\d{2})\s*[./-]\s*(1[0-2]|0?[1-9])(?!\d)(?:\s*[./-]\s*(3[01]|[12]\d|0?[1-9])(?!\d))?$/);
  if (match) return to === "en" ? englishDate(match[1], match[2], match[3]) : chineseDate(match[1], match[2], match[3]);

  match = value.match(/^(?:(超过|超)\s*)?([+-]?\d[\d,]*(?:\.\d+)?)\s*(千亿|百亿|十亿|千万|百万|十万|亿|万|千)(?:\s*(美金|美元|人民币|元))?(\s*\+)?$/);
  if (match && to === "en") {
    const amount = Number(scaledNumber(match[2], chineseScale(match[3])));
    const sign = match[2].startsWith("+") ? "+" : "";
    const currency = /^(?:美金|美元)$/.test(match[4] ?? "") ? "USD " : /^(?:人民币|元)$/.test(match[4] ?? "") ? "RMB " : "";
    return `${match[1] ? "over " : ""}${currency}${sign}${readableEnglishMagnitude(amount)}${match[5] ? "+" : ""}`;
  }

  match = value.match(/^(?:(over|more\s+than|above)\s+)?([$¥€£]\s*|(?:usd|rmb|cny)\s*)?([+-]?\d[\d,]*(?:\.\d+)?)\s*(k|thousand|m|million|b|billion)\b(\s*\+)?$/i);
  if (match && to === "zh") {
    const amount = Number(scaledNumber(match[3], englishScale(match[4])));
    const sign = match[3].startsWith("+") ? "+" : "";
    const currencyToken = (match[2] ?? "").trim().toLowerCase();
    const currency = /^(?:\$|usd)$/.test(currencyToken) ? "美元"
      : /^(?:¥|rmb|cny)$/.test(currencyToken) ? "人民币"
        : currencyToken === "€" ? "欧元" : currencyToken === "£" ? "英镑" : "";
    return `${match[1] ? "超过" : ""}${sign}${readableChineseMagnitude(amount)}${currency}${match[5] ? "+" : ""}`;
  }

  match = value.match(/^(千亿|百亿|十亿|千万|百万|十万)(?:量级)?$/);
  if (match && to === "en") return readableEnglishMagnitude(chineseScale(match[1]));
  match = value.match(/^(tens?|hundreds?)\s+of\s+(thousands?|millions?|billions?)$/i);
  if (match && to === "zh") {
    const base = /^thousand/i.test(match[2]) ? 1_000 : /^million/i.test(match[2]) ? 1_000_000 : 1_000_000_000;
    return readableChineseMagnitude(base * (/^hundred/i.test(match[1]) ? 100 : 10));
  }

  match = value.match(/^(?:(over|more\s+than|above|超过|超)\s*)?([+-]?\d[\d,]*(?:\.\d+)?)\s*(%|percent(?:age\s+points?)?|个百分点|百分点|个点)$/i);
  if (match) {
    const more = Boolean(match[1]);
    const points = /points?|个?百分点|个点/i.test(match[3]);
    if (to === "en") return `${more ? "over " : ""}${scaledNumber(match[2])}${points ? " percentage points" : "%"}`;
    return `${more ? "超过" : ""}${scaledNumber(match[2])}${points ? "个百分点" : "%"}`;
  }
  match = value.match(/^(over|more\s+than|above|超过|超)\s*([+-]?\d[\d,]*(?:\.\d+)?)$/i);
  if (match) return `${to === "en" ? "over " : "超过"}${scaledNumber(match[2])}`;
  if (new RegExp(`^${CHINESE_NUMERAL_PATTERN}$`).test(value)) {
    return String(chineseNumeralValue(value));
  }
  return value;
}

function dateFact(year: string, month: string, day?: string): string {
  const value = `${year}-${String(Number(month)).padStart(2, "0")}`;
  return `date:${day ? `${value}-${String(Number(day)).padStart(2, "0")}` : value}`;
}

/**
 * 比较“数值事实”，而不是比较数字的表面写法。
 *
 * 线上真实简历会把 `35％` 翻成 `35%`、`1 亿美金` 翻成 `USD 100 million`。
 * 旧实现只认半角 `%`，并逐字比较 1 和 100，导致正确译文必然被拦。这里仍然严格
 * 拦截 8% → 18% 这类事实变化，但先把中英文常见量级、全半角和 K/M/B 写法归一。
 */
function numberFacts(text: string): string[] {
  let rest = text.normalize("NFKC").toLowerCase();
  const facts: string[] = [];
  const consume = (pattern: RegExp, fact: (...groups: string[]) => string) => {
    rest = rest.replace(pattern, (match, ...args: unknown[]) => {
      facts.push(fact(...(args.slice(0, -2) as string[])));
      return " ".repeat(match.length);
    });
  };

  /* 正文里的年月也要按语义比较：`2024年1月` 与 `January 2024` 是同一事实。
     日期字段本身另走 parseResumePeriod；这里覆盖 bullet、summary 等内嵌日期。 */
  consume(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(?:(\d{1,2}),?\s+)?((?:19|20)\d{2})\b/gi,
    (month, day, year) => dateFact(year, ENGLISH_MONTHS.get(month.replace(/\.$/, "").toLowerCase())!, day)
  );
  consume(
    /\b(\d{1,2})\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+((?:19|20)\d{2})\b/gi,
    (day, month, year) => dateFact(year, ENGLISH_MONTHS.get(month.replace(/\.$/, "").toLowerCase())!, day)
  );
  consume(
    /\b((?:19|20)\d{2})\s*年\s*(1[0-2]|0?[1-9])\s*月(?:\s*(3[01]|[12]\d|0?[1-9])\s*日)?/g,
    (year, month, day) => dateFact(year, month, day)
  );
  consume(
    /\b((?:19|20)\d{2})\s*[./-]\s*(1[0-2]|0?[1-9])(?!\d)(?:\s*[./-]\s*(3[01]|[12]\d|0?[1-9])(?!\d))?/g,
    (year, month, day) => dateFact(year, month, day)
  );

  /* 72k+ / over USD 100 million。先吃量级，避免后面把 72 单独再算一次。 */
  consume(
    /(?:(over|more\s+than|above)\s+)?(?:[$¥€£]\s*|(?:usd|rmb|cny)\s*)?([+-]?\d[\d,]*(?:\.\d+)?)\s*(k|thousand|m|million|b|billion)\b(\s*\+)?/gi,
    (more, value, unit, plus) => {
      return `${more || plus ? "plus" : "number"}:${scaledNumber(value, englishScale(unit))}`;
    }
  );
  /* 1 亿 / 5 千万 / 3 千；币种文字不改变其数值身份。 */
  consume(
    /(?:(超过|超)\s*)?([+-]?\d[\d,]*(?:\.\d+)?)\s*(千亿|百亿|十亿|千万|百万|十万|亿|万|千)(?:\s*(?:美金|美元|人民币|元))?(\s*\+)?/g,
    (more, value, unit, plus) => `${more || plus ? "plus" : "number"}:${scaledNumber(value, chineseScale(unit))}`
  );
  /* “百亿量级”与 “tens of billions” 属于同一个数量级。 */
  consume(/(千亿|百亿|十亿|千万|百万|十万)(?:量级)?(?!别|不|莫|切勿|记得|务必)/g, (unit) => `number:${scaledNumber("1", chineseScale(unit))}`);
  consume(
    /(tens?|hundreds?)\s+of\s+(thousands?|millions?|billions?)/gi,
    (amount, unit) => {
      const base = /^thousand/i.test(unit) ? 1_000 : /^million/i.test(unit) ? 1_000_000 : 1_000_000_000;
      return `number:${base * (/^hundred/i.test(amount) ? 100 : 10)}`;
    }
  );
  consume(
    /(?:(over|more\s+than|above|超过|超)\s*)?([+-]?\d[\d,]*(?:\.\d+)?)\s*(?:%|percent(?:age\s+points?)?\b|个百分点|百分点|个点)/g,
    (more, value) => `${more ? "plus-percent" : "percent"}:${scaledNumber(value)}`
  );
  consume(
    new RegExp(`(${CHINESE_NUMERAL_PATTERN})(?=\\s*${CHINESE_COUNT_UNIT_PATTERN})`, "g"),
    (value) => `number:${chineseNumeralValue(value)}`
  );
  consume(/(?:over|more\s+than|above|超过|超)\s*([+-]?\d[\d,]*(?:\.\d+)?)/g, (value) => `plus:${scaledNumber(value)}`);
  consume(/([+-]?\d[\d,]*(?:\.\d+)?)\s*\+/g, (value) => `plus:${scaledNumber(value)}`);
  consume(/([+-]?\d[\d,]*(?:\.\d+)?)/g, (value) => `number:${scaledNumber(value)}`);
  return facts.sort();
}

function sameFacts(source: string, translated: string): boolean {
  const before = numberFacts(source);
  const after = numberFacts(translated);
  return before.length === after.length && before.every((value, index) => value === after[index]);
}

function factFingerprint(text: string): string {
  return numberFacts(text).join("\u0000");
}

/**
 * 隐藏 slot 已经会确定性恢复事实，但模型仍可能从“B站…大UP主”“手游…强”
 * 这类上下文推断出 Top 100 / Top 8，并把同一个值又写进相邻文字 part。
 * 这里只删除与本节点受保护事实完全同值的重复数字；不同值和新增数字仍交给
 * sameNodeFacts 失败关闭，因此不会把真正的事实篡改静默吞掉。
 */
function removeProtectedFactDuplicates(text: string, protectedFacts: Set<string>): string {
  if (!protectedFacts.size) return text;
  const factPattern = new RegExp(LOCKED_FACT_PATTERN.source, LOCKED_FACT_PATTERN.flags);
  return text.replace(factPattern, (match) => {
    const fingerprint = factFingerprint(match);
    return fingerprint && protectedFacts.has(fingerprint) ? "" : match;
  }).replace(/[ \t]{2,}/g, " ");
}

function sameDateFacts(source: string, translated: string): boolean {
  const before = parseResumePeriod(source);
  const after = parseResumePeriod(translated);
  if (!before.hasDate || !after.hasDate) return !before.hasDate && !after.hasDate && sameFacts(source, translated);
  const fingerprint = (period: ReturnType<typeof parseResumePeriod>) => {
    const years = period.dateText.match(/(?:19|20)\d{2}/g) ?? [];
    return {
      start: period.start || years[0] || "",
      end: period.present ? "present" : period.end || years[1] || "",
      range: period.isRange,
    };
  };
  const beforeDate = fingerprint(before);
  const afterDate = fingerprint(after);
  return beforeDate.start === afterDate.start
    && beforeDate.end === afterDate.end
    && beforeDate.range === afterDate.range
    && sameFacts(`${before.before} ${before.after}`, `${after.before} ${after.after}`);
}

function sameNodeFacts(source: string, translated: string, kind: ResumeNodeKind): boolean {
  return kind === "date" ? sameDateFacts(source, translated) : sameFacts(source, translated);
}

/* 只标准化能确定身份的常见标题。用户自定义的「开源与社区」仍交给模型翻译，
   不为了看起来整齐把它硬塞进 Projects 或 Additional Information。 */
const CANONICAL_ENGLISH_HEADINGS = new Map<string, string>([
  ["个人总结", "Summary"],
  ["自我评价", "Summary"],
  ["个人评价", "Summary"],
  ["工作经历", "Experience"],
  ["工作经验", "Experience"],
  ["过往经验", "Experience"],
  ["创业经历", "Entrepreneurial Experience"],
  ["实习经历", "Internships"],
  ["实习经验", "Internships"],
  ["项目经历", "Projects"],
  ["项目经验", "Projects"],
  ["主要项目", "Projects"],
  ["教育经历", "Education"],
  ["教育背景", "Education"],
  ["教育", "Education"],
  ["学历", "Education"],
  ["校园经历", "Leadership & Activities"],
  ["社团经历", "Leadership & Activities"],
  ["学生工作", "Leadership & Activities"],
  ["荣誉", "Awards"],
  ["荣誉奖项", "Awards"],
  ["奖项", "Awards"],
  ["专业技能", "Skills"],
  ["技能", "Skills"],
  ["技术栈", "Skills"],
  ["其他", "Additional Information"],
  ["技能/证书及其他", "Additional Information"],
  ["技能／证书及其他", "Additional Information"],
  ["技能、证书及其他", "Additional Information"],
  ["语言", "Languages"],
  ["语言能力", "Languages"],
  ["证书", "Certifications"],
  ["证书/执照", "Certifications"],
  ["兴趣", "Interests"],
  ["兴趣爱好", "Interests"],
  ["作品集", "Portfolio"],
  ["求职意向", "Career Objective"],
]);

export function canonicalEnglishHeading(source: string, translated: string): string {
  return CANONICAL_ENGLISH_HEADINGS.get(normalizeResumeHeading(source)) ?? translated.trim();
}

function normalizeEnglishDates(doc: ResumeDoc): ResumeDoc {
  const dated = unifyDates(doc, "Apr 2023");
  return {
    ...dated,
    sections: dated.sections.map((section) => ({
      ...section,
      entries: section.entries.map((entry) => ({
        ...entry,
        meta: entry.meta
          .replace(/\s*(?:[-—–－]|至|到|to)?\s*(?:至今|现在|\bcurrent\b|\bpresent\b)/gi, " – Present")
          .replace(/\s+(?:至|到|to|[-—–－])\s+/gi, " – "),
      })),
    })),
  };
}

/** 可被回归测试直接喂模型形状：确保节点、事实和行内格式都完整后才形成文档。 */
export function applyTranslatedNodeReply(source: ResumeDoc, reply: TranslationReply, to: "en" | "zh"): ResumeDoc {
  if (!Array.isArray(reply.nodes)) throw new ResumeTranslationError("structure");
  const sourceNodes = resumeTextNodes(source);
  if (reply.nodes.length < sourceNodes.length) throw new ResumeTranslationError("incomplete");
  if (reply.nodes.length > sourceNodes.length) throw new ResumeTranslationError("structure");
  const preparedById = new Map(sourceNodes.map((node) => [node.id, prepareTranslation(node.text, to)]));
  const output = new Map<string, unknown>();
  for (const [index, row] of reply.nodes.entries()) {
    if (typeof row.id !== "string" || row.id !== sourceNodes[index]?.id || output.has(row.id)) {
      throw new ResumeTranslationError("structure");
    }
    output.set(row.id, row.spans);
  }
  const next = cloneDoc(source);
  const bindings = new Map(resumeNodeBindings(next).map((node) => [node.id, node]));
  for (const node of sourceNodes) {
    const prepared = preparedById.get(node.id)!;
    const stitched = stitchTranslatedSpans(prepared, output.get(node.id));
    let restored = restoreInline(stitched, prepared.protectedText);
    if (!sameNodeFacts(node.text, restored, node.kind)) throw new ResumeTranslationError("facts");
    if (to === "en" && node.kind === "section") restored = canonicalEnglishHeading(node.text, restored);
    const binding = bindings.get(node.id);
    if (!binding) throw new ResumeTranslationError("structure");
    binding.write(restored);
  }
  return to === "en" ? normalizeEnglishDates(next) : unifyDates(next, "2023年4月");
}

/** v3 回包：节点 id 是对象 key，value 只是各文字 span 的译文数组。 */
export function applyTranslatedTextReply(source: ResumeDoc, reply: TranslationTextReply, to: "en" | "zh"): ResumeDoc {
  if (!reply.nodes || typeof reply.nodes !== "object" || Array.isArray(reply.nodes)) {
    throw new ResumeTranslationError("structure");
  }
  const sourceNodes = resumeTextNodes(source);
  const output = reply.nodes as Record<string, unknown>;
  const missing = sourceNodes.filter((node) => !Object.prototype.hasOwnProperty.call(output, node.id));
  if (missing.length) throw new ResumeTranslationError("incomplete");
  const expectedIds = new Set(sourceNodes.map((node) => node.id));
  if (Object.keys(output).some((id) => !expectedIds.has(id))) throw new ResumeTranslationError("structure");

  const next = cloneDoc(source);
  const bindings = new Map(resumeNodeBindings(next).map((node) => [node.id, node]));
  for (const node of sourceNodes) {
    const prepared = prepareTranslation(node.text, to);
    const stitched = stitchTranslatedTextParts(prepared, output[node.id]);
    let restored = restoreInline(stitched, prepared.protectedText);
    if (!sameNodeFacts(node.text, restored, node.kind)) throw new ResumeTranslationError("facts");
    if (to === "en" && node.kind === "section") restored = canonicalEnglishHeading(node.text, restored);
    const binding = bindings.get(node.id);
    if (!binding) throw new ResumeTranslationError("structure");
    binding.write(restored);
  }
  return to === "en" ? normalizeEnglishDates(next) : unifyDates(next, "2023年4月");
}

/**
 * v4 回包只使用全局递增的短 part id。
 *
 * v3 把每个长语义节点 id 都塞进严格 schema 的 properties/required。真实长简历会
 * 生成一份很大的动态 schema，部分上游即使宣称支持 response_format，也会忽略其中
 * 的 key 约束。v4 的 schema 永远只有 id/text 两个字段；准确数量、p0..pN 顺序以及
 * 每个 part 属于哪个节点，仍由客户端依据原文逐项失败关闭。
 */
export function applyTranslatedPartReply(source: ResumeDoc, reply: TranslationPartReply, to: "en" | "zh"): ResumeDoc {
  if (!Array.isArray(reply.parts)) throw new ResumeTranslationError("structure");
  const sourceNodes = resumeTextNodes(source);
  const preparedNodes = sourceNodes.map((node) => prepareTranslation(node.text, to));
  const sourceParts = preparedNodes.flatMap((prepared, nodeIndex) => prepared.spans
    .filter((span): span is Extract<TranslationSpan, { type: "text" }> => span.type === "text")
    .map((span) => ({ span, nodeIndex })));
  const protectedFactsByNode = preparedNodes.map((prepared) => new Set(prepared.protectedText.pieces
    .filter((piece) => piece.fact)
    .map((piece) => factFingerprint(piece.source))
    .filter(Boolean)));
  const expectedPartIds = sourceParts.map((_part, index) => `p${index}`);
  if (reply.parts.length < expectedPartIds.length) throw new ResumeTranslationError("incomplete");
  if (reply.parts.length > expectedPartIds.length) throw new ResumeTranslationError("structure");

  const translated = reply.parts.map((part, index) => {
    if (!part || typeof part !== "object" || part.id !== expectedPartIds[index] || typeof part.text !== "string") {
      throw new ResumeTranslationError("structure");
    }
    if (/[⟦⟧]/u.test(part.text)) throw new ResumeTranslationError("structure");
    const sourceText = sourceParts[index].span.text;
    // 格式边界之间的分隔符没有语言内容；模型省略时保留源分隔符，不能因此丢弃整份译文。
    // 含文字或数字的片段仍须返回译文，缺失的 part 也仍由上面的结构校验拒绝。
    const partText = !part.text.trim() && !/[\p{L}\p{N}]/u.test(sourceText) ? sourceText : part.text;
    if (sourceText.trim() && !partText.trim()) throw new ResumeTranslationError("incomplete");
    const text = removeProtectedFactDuplicates(partText, protectedFactsByNode[sourceParts[index].nodeIndex]);
    if (sourceText.trim() && !text.trim()) throw new ResumeTranslationError("incomplete");
    return text;
  });

  const next = cloneDoc(source);
  const bindings = new Map(resumeNodeBindings(next).map((node) => [node.id, node]));
  let cursor = 0;
  for (const [index, node] of sourceNodes.entries()) {
    const prepared = preparedNodes[index];
    const textCount = prepared.spans.filter((span) => span.type === "text").length;
    const stitched = stitchTranslatedTextParts(prepared, translated.slice(cursor, cursor + textCount));
    cursor += textCount;
    let restored = restoreInline(stitched, prepared.protectedText);
    if (!sameNodeFacts(node.text, restored, node.kind)) throw new ResumeTranslationError("facts");
    if (to === "en" && node.kind === "section") restored = canonicalEnglishHeading(node.text, restored);
    const binding = bindings.get(node.id);
    if (!binding) throw new ResumeTranslationError("structure");
    binding.write(restored);
  }
  return to === "en" ? normalizeEnglishDates(next) : unifyDates(next, "2023年4月");
}

export function resumeTranslationPayload(doc: ResumeDoc, to: "en" | "zh" = "en"): TranslationPayloadNode[] {
  return resumeTextNodes(doc).map((node) => {
    const prepared = prepareTranslation(node.text, to);
    return { id: node.id, kind: node.kind, spans: prepared.spans };
  });
}

/** v4 输入保留节点上下文和隐藏 slot，但把每个可翻译文字片段改为短且全局唯一的 id。 */
export function resumeTranslationPartsPayload(doc: ResumeDoc, to: "en" | "zh" = "en"): TranslationPartsPayloadNode[] {
  let partIndex = 0;
  return resumeTextNodes(doc).map((node) => {
    const prepared = prepareTranslation(node.text, to);
    return {
      kind: node.kind,
      spans: prepared.spans.map((span): TranslationPayloadPart => span.type === "slot"
        ? { ...span }
        : { ...span, id: `p${partIndex++}` }),
    };
  });
}

/** 兼容旧回归：旧纯文本回包仍要经过完整度和结构检查，不能把服务报错存成英文版。 */
export function validateTranslatedResume(text: string, output: string): string {
  const clean = output.replace(/^```[a-z]*\n?/, "").replace(/\n?```\s*$/, "").trim();
  if (!clean) throw new Error("empty translation");
  if (/^(?:生成失败|请求失败|服务繁忙|抱歉[，,]|error\s*[:：]|failed\s*[:：])/iu.test(clean)) {
    throw new ResumeTranslationError("service-text");
  }
  if (text.trim().length >= 240 && clean.length < text.trim().length * 0.45) {
    throw new ResumeTranslationError("incomplete");
  }
  const before = parseResume(text);
  const after = parseResume(clean);
  const structural = before.sections.filter((section) => section.entries.length || section.loose.length).length;
  const translated = after.sections.filter((section) => section.entries.length || section.loose.length).length;
  if (!after.name.trim() || (structural >= 2 && translated < Math.min(2, structural))) {
    throw new ResumeTranslationError("structure");
  }
  return clean + "\n";
}

export async function translateResume(
  text: string,
  to: "en" | "zh",
  signal?: AbortSignal
): Promise<ResumeTranslationResult> {
  const source = parseResume(text);
  const reply = await genJson<TranslationPartReply>(
    /* 发布流水线先发 Worker、再发静态资源；旧任务仍保留给发布前已打开的
       页面，新页面使用精简 schema 的 v4 协议，并在本地校验全部 part。 */
    to === "en" ? "resume.zh2en.v4" : "resume.en2zh.v4",
    { brief: JSON.stringify({ nodes: resumeTranslationPartsPayload(source, to) }) },
    { signal, timeoutMs: 180_000 }
  );
  const doc = applyTranslatedPartReply(source, reply, to);
  return {
    doc,
    text: serializeResume(doc),
    pendingReview: to === "en" && /[\u3400-\u9fff]/u.test(source.name) ? ["name"] : [],
    generatedNodeHashes: resumeNodeHashes(doc),
  };
}

export function editedResumeNodeIds(
  doc: ResumeDoc,
  generatedHashes?: Record<string, string>,
  generatedBaseline?: ResumeDoc
): string[] {
  if (!generatedHashes) return [];
  if (generatedBaseline) {
    const baseline = resumeTextNodes(generatedBaseline);
    const current = resumeTextNodes(doc);
    const currentFacts = new Set(current.map((node) => `${node.kind}\u0000${node.text}`));
    return baseline
      .filter((node) => !currentFacts.has(`${node.kind}\u0000${node.text}`))
      .map((node) => node.id);
  }
  const current = resumeNodeHashes(doc);
  return Object.keys({ ...generatedHashes, ...current }).filter((id) => generatedHashes[id] !== current[id]);
}

function normalizedWords(value: string): Set<string> {
  const words = value.normalize("NFKC").toLowerCase().match(/[a-z\d]+|[\p{Script=Han}]/gu) ?? [];
  return new Set(words);
}

function textSimilarity(left: string, right: string): number {
  if (left === right) return 1;
  const a = normalizedWords(left);
  const b = normalizedWords(right);
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const word of a) if (b.has(word)) shared++;
  return shared / Math.max(a.size, b.size);
}

interface MatchResult {
  baseToOther: Map<number, number>;
  otherToBase: Map<number, number>;
  ambiguous: boolean;
}

/**
 * A generated node may legitimately disappear, but a node the user edited may
 * not disappear merely because the next model run worded every identity anchor
 * differently. In that case we have no evidence that an unmatched generated
 * node is the same entity; stopping for review is safer than silently dropping
 * the edit or attaching it to a different entity.
 */
function assertEditedMatchesRemain<T>(
  base: readonly T[],
  current: readonly T[],
  currentMatch: MatchResult,
  generatedMatch: MatchResult,
  equal: (left: T, right: T) => boolean
): void {
  for (const [baseIndex, currentIndex] of currentMatch.baseToOther) {
    if (generatedMatch.baseToOther.has(baseIndex)) continue;
    if (!equal(base[baseIndex], current[currentIndex])) throw new ResumeTranslationError("ambiguous");
  }
}

/**
 * Match by evidence, never by array position or a hash ordering.
 *
 * An unchanged sibling is the strongest available anchor. Resolve every
 * uniquely-identical pair first; that can make the remaining edited sibling
 * unique even when both entries share company, role and dates. Only then use
 * scored semantic evidence. Equal best candidates with different content are
 * an explicit ambiguity, not an invitation to pick whichever hash sorts first.
 */
function matchSemantic<T>(
  base: readonly T[],
  other: readonly T[],
  score: (left: T, right: T) => number,
  threshold: number,
  rejectAmbiguous = false
): MatchResult {
  const baseToOther = new Map<number, number>();
  const otherToBase = new Map<number, number>();
  const serializedBase = base.map((item) => JSON.stringify(item));
  const serializedOther = other.map((item) => JSON.stringify(item));

  /* Resolve reciprocal unique exact matches to a fixed point. A duplicate that
     is still byte-for-byte identical need not be distinguished; once one copy
     is edited, its unchanged peer becomes the anchor that identifies both. */
  let anchored = true;
  while (anchored) {
    anchored = false;
    for (let baseIndex = 0; baseIndex < base.length; baseIndex++) {
      if (baseToOther.has(baseIndex)) continue;
      const exactOthers = other
        .map((_, index) => index)
        .filter((otherIndex) => !otherToBase.has(otherIndex)
          && serializedOther[otherIndex] === serializedBase[baseIndex]);
      if (exactOthers.length !== 1) continue;
      const otherIndex = exactOthers[0];
      const exactBases = base
        .map((_, index) => index)
        .filter((candidateBase) => !baseToOther.has(candidateBase)
          && serializedBase[candidateBase] === serializedOther[otherIndex]);
      if (exactBases.length !== 1) continue;
      baseToOther.set(baseIndex, otherIndex);
      otherToBase.set(otherIndex, baseIndex);
      anchored = true;
    }
  }

  const candidates: Array<{ base: number; other: number; score: number }> = [];
  base.forEach((left, baseIndex) => other.forEach((right, otherIndex) => {
    if (baseToOther.has(baseIndex) || otherToBase.has(otherIndex)) return;
    const value = score(left, right);
    if (value >= threshold) candidates.push({ base: baseIndex, other: otherIndex, score: value });
  }));
  candidates.sort((a, b) => b.score - a.score);
  /* 同一个节点若有两个等分且内容不同的最佳候选，任何选择都可能把手改内容搬到
     另一段经历。相同内容的重复节点是不可观察的等价项，可以继续合并。 */
  let ambiguous = false;
  if (rejectAmbiguous) {
    const hasDistinctBestTie = (axis: "base" | "other") => {
      const indexes = new Set(candidates.map((candidate) => candidate[axis]));
      for (const index of indexes) {
        const group = candidates.filter((candidate) => candidate[axis] === index);
        const best = Math.max(...group.map((candidate) => candidate.score));
        const peers = group.filter((candidate) => candidate.score === best);
        const opposite = axis === "base" ? "other" : "base";
        if (new Set(peers.map((candidate) => JSON.stringify(
          opposite === "other" ? other[candidate.other] : base[candidate.base]
        ))).size > 1) return true;
      }
      return false;
    };
    ambiguous = hasDistinctBestTie("base") || hasDistinctBestTie("other");
  }
  for (const candidate of candidates) {
    if (baseToOther.has(candidate.base) || otherToBase.has(candidate.other)) continue;
    baseToOther.set(candidate.base, candidate.other);
    otherToBase.set(candidate.other, candidate.base);
  }
  return { baseToOther, otherToBase, ambiguous };
}

function lineMatches(base: readonly string[], other: readonly string[]): MatchResult {
  return matchSemantic(base, other, (left, right) => {
    if (left === right) return 10;
    const similarity = textSimilarity(left, right);
    const leftNumbers = numberFacts(left).join("|");
    const rightNumbers = numberFacts(right).join("|");
    return similarity + (leftNumbers && leftNumbers === rightNumbers ? 1 : 0);
  }, 0.38, true);
}

function mergeLines(base: readonly string[], current: readonly string[], generated: readonly string[]): string[] {
  const currentMatch = lineMatches(base, current);
  const generatedMatch = lineMatches(base, generated);
  if (currentMatch.ambiguous || generatedMatch.ambiguous) throw new ResumeTranslationError("ambiguous");
  assertEditedMatchesRemain(base, current, currentMatch, generatedMatch, (left, right) => left === right);
  const merged: string[] = [];
  generated.forEach((line, index) => {
    const baseIndex = generatedMatch.otherToBase.get(index);
    if (baseIndex === undefined) {
      merged.push(line);
      return;
    }
    const currentIndex = currentMatch.baseToOther.get(baseIndex);
    if (currentIndex === undefined) return; // user deleted this node
    merged.push(current[currentIndex] === base[baseIndex] ? line : current[currentIndex]);
  });
  current.forEach((line, index) => {
    if (!currentMatch.otherToBase.has(index)) merged.push(line); // user-added node
  });
  return merged;
}

function periodIdentity(value: string): string {
  const parsed = parseResumePeriod(value);
  return parsed.hasDate ? `${parsed.start}|${parsed.present ? "present" : parsed.end}` : "";
}

function entryScore(left: DocEntry, right: DocEntry): number {
  let score = 0;
  if (semanticToken(left.head) === semanticToken(right.head)) score += 8;
  const leftPeriod = periodIdentity(left.meta);
  const rightPeriod = periodIdentity(right.meta);
  if (leftPeriod && leftPeriod === rightPeriod) score += 5;
  if (left.role && right.role && semanticToken(left.role) === semanticToken(right.role)) score += 2;
  if (left.bullets.some((line) => right.bullets.includes(line))) score += 2;
  return score;
}

function mergeEntry(base: DocEntry, current: DocEntry, generated: DocEntry): DocEntry {
  const choose = <K extends "head" | "role" | "dept" | "city" | "meta" | "sub">(
    key: K
  ): DocEntry[K] => current[key] === base[key] ? generated[key] : current[key];
  return {
    ...generated,
    head: choose("head") ?? "",
    role: choose("role"),
    dept: choose("dept"),
    city: choose("city"),
    meta: choose("meta") ?? "",
    sub: choose("sub"),
    bullets: mergeLines(base.bullets, current.bullets, generated.bullets),
    /* Formatting belongs to the manually edited side when it diverged. */
    fmt: JSON.stringify(current.fmt ?? []) === JSON.stringify(base.fmt ?? []) ? generated.fmt : current.fmt,
  };
}

function mergeEntries(base: readonly DocEntry[], current: readonly DocEntry[], generated: readonly DocEntry[]): DocEntry[] {
  const currentMatch = matchSemantic(base, current, entryScore, 5, true);
  const generatedMatch = matchSemantic(base, generated, entryScore, 5, true);
  if (currentMatch.ambiguous || generatedMatch.ambiguous) throw new ResumeTranslationError("ambiguous");
  assertEditedMatchesRemain(
    base,
    current,
    currentMatch,
    generatedMatch,
    (left, right) => JSON.stringify(left) === JSON.stringify(right)
  );
  const merged: DocEntry[] = [];
  generated.forEach((entry, index) => {
    const baseIndex = generatedMatch.otherToBase.get(index);
    if (baseIndex === undefined) {
      merged.push(cloneDoc({ name: "", contacts: [], sections: [{ title: "", loose: [], entries: [entry] }] }).sections[0].entries[0]);
      return;
    }
    const currentIndex = currentMatch.baseToOther.get(baseIndex);
    if (currentIndex === undefined) return;
    merged.push(mergeEntry(base[baseIndex], current[currentIndex], entry));
  });
  current.forEach((entry, index) => {
    if (!currentMatch.otherToBase.has(index)) merged.push(JSON.parse(JSON.stringify(entry)) as DocEntry);
  });
  return merged;
}

function sectionScore(left: DocSection, right: DocSection): number {
  const leftKind = kindOf(left.title);
  const rightKind = kindOf(right.title);
  let score = leftKind === rightKind && leftKind !== "generic" && leftKind !== "compact" ? 8 : 0;
  if (normalizeResumeHeading(left.title) === normalizeResumeHeading(right.title)) score += 7;
  if (left.entries.some((entry) => right.entries.some((candidate) => entryScore(entry, candidate) >= 5))) score += 3;
  if (left.loose.some((line) => right.loose.includes(line))) score += 2;
  return score;
}

function mergeSection(base: DocSection, current: DocSection, generated: DocSection): DocSection {
  return {
    ...generated,
    title: current.title === base.title ? generated.title : current.title,
    loose: mergeLines(base.loose, current.loose, generated.loose),
    looseFmt: JSON.stringify(current.looseFmt ?? []) === JSON.stringify(base.looseFmt ?? [])
      ? generated.looseFmt
      : current.looseFmt,
    entries: mergeEntries(base.entries, current.entries, generated.entries),
  };
}

function mergeSections(base: readonly DocSection[], current: readonly DocSection[], generated: readonly DocSection[]): DocSection[] {
  const currentMatch = matchSemantic(base, current, sectionScore, 7, true);
  const generatedMatch = matchSemantic(base, generated, sectionScore, 7, true);
  if (currentMatch.ambiguous || generatedMatch.ambiguous) throw new ResumeTranslationError("ambiguous");
  assertEditedMatchesRemain(
    base,
    current,
    currentMatch,
    generatedMatch,
    (left, right) => JSON.stringify(left) === JSON.stringify(right)
  );
  const merged: DocSection[] = [];
  generated.forEach((section, index) => {
    const baseIndex = generatedMatch.otherToBase.get(index);
    if (baseIndex === undefined) {
      merged.push(JSON.parse(JSON.stringify(section)) as DocSection);
      return;
    }
    const currentIndex = currentMatch.baseToOther.get(baseIndex);
    if (currentIndex === undefined) return;
    merged.push(mergeSection(base[baseIndex], current[currentIndex], section));
  });
  current.forEach((section, index) => {
    if (!currentMatch.otherToBase.has(index)) merged.push(JSON.parse(JSON.stringify(section)) as DocSection);
  });
  return merged;
}

/**
 * Three-way semantic merge for regeneration. The immutable generated baseline
 * identifies user edits; current and newly generated order may both change.
 */
export function mergePreservingEditedNodes(
  current: ResumeDoc,
  generated: ResumeDoc,
  editedIds: ReadonlySet<string>,
  generatedBaseline?: ResumeDoc
): ResumeDoc {
  if (!generatedBaseline) return editedIds.size ? cloneDoc(current) : cloneDoc(generated);
  return {
    name: current.name === generatedBaseline.name ? generated.name : current.name,
    contacts: mergeLines(generatedBaseline.contacts, current.contacts, generated.contacts),
    sections: mergeSections(generatedBaseline.sections, current.sections, generated.sections),
  };
}
