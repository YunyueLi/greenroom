/* ============================================================================
   简历正文的行内格式
   ----------------------------------------------------------------------------
   主档仍然只存人和模型都读得懂的 Markdown：`**粗体**`、`*斜体*`、
   `[文字](地址)`。这里是唯一的解析与编辑语义；排版稿、PDF/PNG/分享页和 DOCX
   都读同一组 token，避免屏幕上看见了、导出后却丢格式。

   不引一棵 HTML 树：简历正文还要被岗位匹配、改写和翻译复用。编辑器只负责对
   textarea 的选区做可逆的 Markdown 包裹，保存契约仍然是一份纯文本。
   ============================================================================ */

import { findLinks, normalizeHttpUrl } from "./linkify";

export type InlineTok =
  | { t: "text"; s: string; bold?: boolean; italic?: boolean; from: number; to: number }
  | { t: "link"; s: string; href: string; bold?: boolean; italic?: boolean; from: number; to: number };

type Marks = { bold: boolean; italic: boolean };

function sameToken(a: InlineTok, b: InlineTok): boolean {
  return (
    a.t === b.t &&
    a.bold === b.bold &&
    a.italic === b.italic &&
    (a.t !== "link" || (b.t === "link" && a.href === b.href)) &&
    a.to === b.from
  );
}

function append(
  out: InlineTok[],
  text: string,
  from: number,
  to: number,
  marks: Marks,
  href?: string
) {
  if (!text) return;
  const token: InlineTok = href
    ? { t: "link", s: text, href, bold: marks.bold || undefined, italic: marks.italic || undefined, from, to }
    : { t: "text", s: text, bold: marks.bold || undefined, italic: marks.italic || undefined, from, to };
  const previous = out[out.length - 1];
  if (previous && sameToken(previous, token)) {
    previous.s += token.s;
    previous.to = token.to;
  } else {
    out.push(token);
  }
}

/** 扫一段不含链接语法的文字。是否闭合由调用方在完整语法边界上判断。 */
function scanMarks(
  input: string,
  start: number,
  end: number,
  marks: Marks,
  out: InlineTok[],
  href: string | undefined,
  enabled: boolean
): boolean {
  let valid = true;
  let i = start;
  while (i < end) {
    /* `\*` 是字面星号。反斜线不印出来，但 source range 仍覆盖两个字符，选区不会漂。 */
    if (input[i] === "\\" && input[i + 1] === "*") {
      append(out, "*", i, i + 2, marks, href);
      i += 2;
      continue;
    }
    if (enabled && input[i] === "*") {
      let n = 1;
      while (i + n < end && input[i + n] === "*") n += 1;
      if (n <= 3) {
        if (n === 3) {
          /* 三星只表示粗斜体同时开或同时关。只开着一种时是交叉标记，宁可原样显示。 */
          if (marks.bold === marks.italic) {
            marks.bold = !marks.bold;
            marks.italic = !marks.italic;
          } else {
            valid = false;
            append(out, "***", i, i + 3, marks, href);
          }
        } else if (n === 2) {
          marks.bold = !marks.bold;
        } else {
          marks.italic = !marks.italic;
        }
        i += n;
        continue;
      }
    }
    append(out, input[i], i, i + 1, marks, href);
    i += 1;
  }
  return valid;
}

function tokenize(input: string, marksEnabled: boolean): InlineTok[] | null {
  const out: InlineTok[] = [];
  const marks: Marks = { bold: false, italic: false };
  const links = findLinks(input);
  let cursor = 0;
  let valid = true;

  for (const link of links) {
    valid = scanMarks(input, cursor, link.start, marks, out, undefined, marksEnabled) && valid;
    const raw = input.slice(link.start, link.end);
    if (raw.startsWith("[")) {
      const split = raw.lastIndexOf("](");
      const labelStart = link.start + 1;
      const labelEnd = split >= 0 ? link.start + split : link.end;
      const labelMarks = { ...marks };
      const labelBase = { ...marks };
      const labelOut: InlineTok[] = [];
      const labelValid =
        scanMarks(input, labelStart, labelEnd, labelMarks, labelOut, link.href, marksEnabled) &&
        labelMarks.bold === labelBase.bold &&
        labelMarks.italic === labelBase.italic;
      if (labelValid) out.push(...labelOut);
      else append(out, input.slice(labelStart, labelEnd), labelStart, labelEnd, marks, link.href);
    } else {
      /* 裸地址在纸上必须保留完整原文，不能换成对话芯片用的短主机名。 */
      append(out, raw, link.start, link.end, marks, link.href);
    }
    cursor = link.end;
  }
  valid = scanMarks(input, cursor, input.length, marks, out, undefined, marksEnabled) && valid;
  if (marks.bold || marks.italic) valid = false;
  return valid ? out : null;
}

/** 把一行正文切成普通文字或链接，并在 token 上携带粗体/斜体。 */
export function inlineTokens(input: string): InlineTok[] {
  const source = normalizeInlineSource(input);
  const marked = tokenize(source, true);
  if (marked) return marked.length ? marked : [{ t: "text", s: "", from: 0, to: 0 }];
  /* 标记没有闭合时不吞字、不让半行意外倾斜；链接仍然保持可点。 */
  const literal = tokenize(source, false);
  return literal?.length ? literal : [{ t: "text", s: source, from: 0, to: source.length }];
}

/**
 * contenteditable 在“选中整段 → 开关粗体/斜体 → 删除正文”的组合操作下，个别
 * 浏览器会留下空的格式节点。旧编辑器把这些节点序列化成一串 `*`，下一次打开时
 * 又把它们当普通文字显示。只有格式符、没有任何可见内容的行不是用户内容，直接
 * 归一为空；包含文字的星号和单个字面星号仍原样保留。
 */
export function normalizeInlineSource(input: string): string {
  /* 两次空选区“加粗”会留下 `****`；它紧贴链接时没有任何可见语义，却会让整行
     Markdown 失配并把四颗星按字面打印。只清理链接前这一种确定的编辑器残留，
     普通正文里的星号、评分符号以及成对的 `**粗体**` 都原样保留。 */
  const withoutEmptyLinkMarks = input.replace(
    /(^|[\s:：|｜])(?:\\?\*){4}(?=(?:https?:\/\/|www\.|\[[^\]\n]+\]\())/giu,
    "$1",
  );
  /* 空 bold 节点落在单词中间时会序列化成 `word****word`。这是零宽格式边界，
     没有可见语义；真实键入或粘贴的星号都会先被 escapeRichLiteral 写成 `\*`，
     因而不会命中这条仅清理“未转义、恰好四颗、两侧都是字母/数字”的规则。 */
  const withoutInlineEmptyBold = withoutEmptyLinkMarks.replace(
    /([\p{L}\p{N}])\*{4}(?=[\p{L}\p{N}])/gu,
    "$1",
  );
  const compact = withoutInlineEmptyBold.trim().replace(/\s+/g, "");
  return /^(?:\\?\*){2,}$/.test(compact) ? "" : withoutInlineEmptyBold;
}

export type InlineMark = "bold" | "italic";
export interface InlineEdit {
  text: string;
  start: number;
  end: number;
}

function clampSelection(text: string, start: number, end: number): [number, number] {
  const a = Math.max(0, Math.min(text.length, Math.min(start, end)));
  const b = Math.max(a, Math.min(text.length, Math.max(start, end)));
  return [a, b];
}

/** 当前光标或选区是否完整落在某种行内格式里，供工具栏 active 状态使用。 */
export function selectionHasInlineMark(text: string, start: number, end: number, mark: InlineMark): boolean {
  const [a, b] = clampSelection(text, start, end);
  const tokens = inlineTokens(text);
  const relevant = tokens.filter((token) =>
    a === b ? token.from <= a && token.to >= a && token.from !== token.to : token.to > a && token.from < b
  );
  return relevant.length > 0 && relevant.every((token) => Boolean(token[mark]));
}

/** 对可见选区开关粗体或斜体；折叠光标没有正文可格式化，必须保持原文不变。 */
export function toggleInlineMark(
  text: string,
  start: number,
  end: number,
  mark: InlineMark
): InlineEdit {
  const [a, b] = clampSelection(text, start, end);
  const marker = mark === "bold" ? "**" : "*";
  const n = marker.length;
  const selected = text.slice(a, b);

  /* 任何调用入口都不得用零宽 Markdown 标记模拟“待输入格式”。这类 `****` / `**`
     会在光标移动、保存或跨浏览器恢复时变成可见正文；待输入格式若以后实现，必须
     作为独立编辑状态保存，不能污染简历 source。 */
  if (a === b) return { text, start: a, end: a };

  if (selected.startsWith(marker) && selected.endsWith(marker) && selected.length >= n * 2) {
    const inner = selected.slice(n, -n);
    return { text: text.slice(0, a) + inner + text.slice(b), start: a, end: a + inner.length };
  }
  if (text.slice(Math.max(0, a - n), a) === marker && text.slice(b, b + n) === marker) {
    return {
      text: text.slice(0, a - n) + selected + text.slice(b + n),
      start: a - n,
      end: b - n,
    };
  }
  return {
    text: text.slice(0, a) + marker + selected + marker + text.slice(b),
    start: a + n,
    end: b + n,
  };
}

/**
 * 把一段可见选区明确设为某种格式。选区可以同时跨过普通文本和 Markdown
 * 链接；每个 token 在自己的合法语法边界内开关标记，不会生成
 * `**普通文本[链**接](url)` 这种交叉 Markdown。
 */
export function setInlineMarkRange(
  text: string,
  start: number,
  end: number,
  mark: InlineMark,
  enabled: boolean
): string {
  const [a, b] = clampSelection(text, start, end);
  if (a === b) return text;
  const spans = inlineTokens(text)
    .map((token) => ({ token, start: Math.max(a, token.from), end: Math.min(b, token.to) }))
    .filter((span) => span.end > span.start);
  let next = text;
  for (let index = spans.length - 1; index >= 0; index -= 1) {
    const span = spans[index];
    if (Boolean(span.token[mark]) === enabled) continue;
    next = toggleInlineMark(next, span.start, span.end, mark).text;
  }
  return next;
}

/** 清除一行的全部行内格式：链接只留下显示文字，转义星号留下星号本身。 */
export function stripInlineFormatting(text: string): string {
  return inlineTokens(text).map((token) => token.s).join("");
}

export interface EditableLink {
  from: number;
  to: number;
  label: string;
  href: string;
  markdown: boolean;
}

/** 找光标/选区所在的链接；选区跨出链接边界时不擅自改整段。 */
export function editableLinkAt(text: string, start: number, end: number): EditableLink | null {
  const [a, b] = clampSelection(text, start, end);
  const link = findLinks(text).find((item) => a >= item.start && b <= item.end);
  if (!link) return null;
  const raw = text.slice(link.start, link.end);
  const markdown = raw.startsWith("[");
  const split = markdown ? raw.lastIndexOf("](") : -1;
  return {
    from: link.start,
    to: link.end,
    label: split >= 0 ? raw.slice(1, split) : raw,
    href: link.href,
    markdown,
  };
}

/** 编辑器允许网页和邮箱；javascript/data/file 等协议永远进不了正文链接。 */
export function normalizeResumeHref(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  if (/^mailto:/i.test(value)) {
    const address = value.slice(7).trim();
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) ? `mailto:${address}` : null;
  }
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return `mailto:${value}`;
  return normalizeHttpUrl(value);
}

export function linkLabelIsValid(label: string): boolean {
  return Boolean(label.trim()) && !/[\]\n\r]/.test(label);
}

/** 新建或编辑 Markdown 链接。括号编码后再入正文，避免地址被语法提前截断。 */
export function upsertInlineLink(
  text: string,
  start: number,
  end: number,
  label: string,
  rawHref: string
): InlineEdit | null {
  const href = normalizeResumeHref(rawHref);
  const shown = label.trim();
  if (!href || !linkLabelIsValid(shown)) return null;
  const current = editableLinkAt(text, start, end);
  const [a, b] = current ? [current.from, current.to] : clampSelection(text, start, end);
  const safeHref = href.replace(/\(/g, "%28").replace(/\)/g, "%29");
  const markdown = `[${shown}](${safeHref})`;
  return {
    text: text.slice(0, a) + markdown + text.slice(b),
    start: a + 1,
    end: a + 1 + shown.length,
  };
}

export function removeInlineLink(text: string, start: number, end: number): InlineEdit | null {
  const current = editableLinkAt(text, start, end);
  if (!current?.markdown) return null;
  return {
    text: text.slice(0, current.from) + current.label + text.slice(current.to),
    start: current.from,
    end: current.from + current.label.length,
  };
}
