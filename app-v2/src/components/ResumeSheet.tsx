/* ============================================================================
   排版稿
   ----------------------------------------------------------------------------
   一份 A4 的简历，屏幕上按纸的比例显示，打印/另存 PDF 时就是它本身——同一份 DOM
   两种介质，不做第二套模板。

   为什么用浏览器的打印引擎出 PDF，而不是拖一个 PDF 库进来：中文简历要嵌中文字体，
   随便一款思源黑就是好几 MB，还得自己做分页和断行。浏览器的打印引擎这些全有，
   而且用的是本机字体，中文的字距和标点位置比库里排出来的准。代价是最后一步由
   系统的打印对话框完成——那一步本来就是「另存为 PDF」，用户认得。

   分页交给 CSS：条目整块不许被切开（break-inside: avoid），小标题不许留在页底
   （break-after: avoid）。这两条是简历排版最容易出丑的地方。
   ============================================================================ */

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { inlineTokens, lineProps, olNumbers, visibleDoc, type LineFmt, type ResumeDoc } from "../lib/resume-doc";
import { serializeResume } from "../lib/resume-serialize";
import { displayContactGroups, parseFieldLines, isFieldGroupTitle, FIELD_DEFS } from "../lib/resume-fields";
import { resumeFontCss } from "../lib/resume-fonts";
import { resolveTitle, type TitleEdge, type TitleFace } from "../lib/resume-style";
import { detectResumeLanguage as detectLang } from "../lib/resume-fonts";
import { kindOf } from "../lib/resume-modules";
import { matchSchoolTags } from "../lib/resume-school-tags";
import { educationDegreeFirstParts } from "../lib/resume-education";
import type { SheetStyle, ResumeAvatar, AvatarShape, ResumeLanguage } from "../data/types";
import watermarkPatternUrl from "../assets/resume-watermark/free-preview-cotton-pattern.png";
import { alignResumeTypography } from "../lib/resume-typography";

export type { SheetStyle };

/**
 * 强调色的取值表。都是印在白纸上不发飘、复印成黑白也还分得清的深色。
 * 不做取色器：简历上一个鲜亮的自选色，比没有颜色更伤。
 */
export const ACCENTS: Record<string, string> = {
  ink: "#16181a",
  crimson: "#8c2f2a",
  indigo: "#2f3f7a",
  pine: "#245c46",
  plum: "#5c2f5e",
  clay: "#7a4a24",
};

/** 技能那一段。技能样式只作用在它身上，别的模块不受影响 */
const SKILL_TITLE = /技能|特长|技术栈|skill|expertise|technolog/i;

/**
 * 纸张尺寸表。
 *
 * A4 是中文简历的默认，Letter 是北美投递的默认，两者差 5.9mm 宽、17.6mm 高——
 * 换过去每页少装一行，分页位置会挪。所以尺寸不能只改一个 CSS 数：屏幕上的
 * 裁剪分页、外层容器高度、打印的 @page size 三处必须读同一张表。
 *
 * `css` 那一列给打印用。@page 的 size 不认 CSS 变量，只认关键字，
 * 所以 ResumeStudio 在打印那一份旁边现写一条 @page 规则（见那边的注释）。
 */
export const PAPERS = {
  a4: { wmm: 210, hmm: 297, css: "A4" },
  letter: { wmm: 215.9, hmm: 279.4, css: "letter" },
} as const;
export type PaperSize = keyof typeof PAPERS;

const mmPx = (mm: number) => (mm / 25.4) * 96;

/** 这张纸按 96dpi 折成多少像素。缩放、分页、量高全走它，不再各写各的 */
export function paperPx(size?: PaperSize): { w: number; h: number } {
  const p = PAPERS[size ?? "a4"];
  return { w: mmPx(p.wmm), h: mmPx(p.hmm) };
}

/** 屏幕上页与页之间的缝，让人一眼看出这是两张纸 */
const PAGE_GAP = 18;

/**
 * 纸色的取值表。五档都是近白：纸就该是纸的颜色，颜色一重就压住正文。
 * 白之外那四档是给「导出 PDF 发给对方在屏幕上看」的，纸在托盘里时它们不出现。
 */
export const PAPER_TINTS: Record<string, string> = {
  white: "#ffffff",
  ivory: "#fbf7ef",
  cream: "#f9f2e2",
  cool: "#f6fafc",
  gray: "#f5f6f6",
};

/**
 * 背景纹理。八张 2480×3508 的 A4 纸面，转成 webp 放在 public/paper 下。
 *
 * 为什么用 multiply 压在纸色上，而不是各带各的底色：纹理图本身是近白的
 * （全图亮度极差不超过 10），正片叠底之后留下的只有颗粒，颜色仍然由纸色决定。
 * 这样五档纸色 × 九档纹理是 45 种纸面，而资源只有八张图。
 */
export const TEXTURES = [
  "none",
  "fiber",
  "cotton",
  "smooth",
  "vertical",
  "linen",
  "cloud",
  "grid",
  "vignette",
] as const;
export type TextureId = (typeof TEXTURES)[number];
/** 纹理图的地址。`none` 没有图 */
export function textureUrl(id?: string): string | null {
  return !id || id === "none" ? null : `/paper/${id}.webp`;
}
/** 选择器上那一格的缩略图。原图一张几百 KB，九格全铺开就是几 MB */
export function textureThumbUrl(id: string): string | null {
  return id === "none" ? null : `/paper/thumb/${id}.webp`;
}

/**
 * 模块标题：把已经存下来的旧五档换算成「族 + 收边」。
 *
 * 旧值只在两个新键都缺席时才读。用户一动模块标题，ResumeStudio 就把 titleStyle
 * 摘掉、写新键，所以不会出现「旧值和新值同时在、谁说了算靠猜」的局面。
 */
export { resolveTitle, type TitleEdge, type TitleFace } from "../lib/resume-style";

/** 新值按版本读版式；没有新值的旧工作区继续读头像记录里的 shape。 */
export function resolveAvatarShape(style: SheetStyle, avatar?: ResumeAvatar | null): AvatarShape {
  return style.avatarShape ?? avatar?.shape ?? "square";
}

/**
 * 版式档位的默认值。
 *
 * 这几档不是随手定的：2026.09.01 在用户已登录的超级简历（WonderCV）真实编辑器
 * 量到正文为思源宋体 12px、行高 16（行距 1.33），公司行 700、模块标题 14px/600；
 * 它的工具栏把字号、行距、模块间距、页边距四项与「智能一页」并列。中文简历的成熟
 * 做法就是统一字体层级并联合计算这些全局参数，而不是给某个局部硬塞一个特殊样式。
 *
 * 类型本身在 data/types.ts：它现在要落盘（按版本各存一份），不再只是组件状态。
 */
export const SHEET_DEFAULT: SheetStyle = {
  font: "serif",
  size: 10,
  lh: 1.38,
  pad: 16,
  /* 默认使用招聘方最熟悉的一行经历头：公司后接岗位与地点，日期独立贴最右。 */
  entryLayout: "one",
  entryRolePosition: "after-company",
};

export type SheetFitAxis =
  | "fitBulletRhythm"
  | "fitEntryRhythm"
  | "fitSectionRhythm"
  | "fitHeaderRhythm"
  | "lh"
  | "pad"
  | "size";

export interface SheetFitCandidate {
  style: SheetStyle;
  axis: SheetFitAxis;
  /** 数值越高越应该晚动：字号比要点间距更伤可读性。 */
  cost: number;
}

/**
 * 智能一页不再沿一条固定的“四档路线”走。每一轮从当前稿分别试抬头、模块、条目、
 * 要点、行距、页边距和字号的下一级，由真实分页结果决定下一步走哪一轴。这样用户
 * 已经手动设到 8.5pt / 12mm 时，其余五个维度仍全部可用；也不会为了压页偷偷换字体、
 * 模板、模块顺序或条目结构。
 *
 * 这里列的是专业可读范围，不是组合上限。搜索会逐轴继续，直到压成一页或所有轴都
 * 到达安全底线。中文最低 8.5pt；英文最低 9.5pt / 12.7mm。
 */
const FIT_TARGETS: Record<SheetFitAxis, readonly number[]> = {
  fitBulletRhythm: [0.94, 0.88, 0.82, 0.76, 0.7, 0.66],
  fitEntryRhythm: [0.96, 0.9, 0.84, 0.78, 0.72, 0.68],
  fitSectionRhythm: [0.96, 0.9, 0.84, 0.78, 0.72, 0.68],
  fitHeaderRhythm: [0.96, 0.9, 0.84, 0.78, 0.72],
  lh: [1.34, 1.3, 1.26, 1.22, 1.2, 1.18],
  pad: [15.5, 15, 14, 13, 12.7, 12, 11.5, 11],
  size: [10, 9.75, 9.5, 9.25, 9, 8.75, 8.5],
};

const FIT_COST: Record<SheetFitAxis, number> = {
  fitBulletRhythm: 1,
  fitEntryRhythm: 1.08,
  fitSectionRhythm: 1.12,
  fitHeaderRhythm: 1.2,
  lh: 1.8,
  pad: 2.2,
  size: 4,
};

const FIT_AXES = Object.keys(FIT_TARGETS) as SheetFitAxis[];

function currentFitValue(style: SheetStyle, axis: SheetFitAxis): number {
  if (axis === "size" || axis === "lh" || axis === "pad") return style[axis];
  return style[axis] ?? style.fitRhythm ?? 1;
}

export function nextSheetFitCandidates(style: SheetStyle, language: ResumeLanguage): SheetFitCandidate[] {
  return FIT_AXES.flatMap((axis) => {
    const current = currentFitValue(style, axis);
    const floor = axis === "size" ? (language === "en" ? 9.5 : 8.5) : axis === "pad" ? (language === "en" ? 12.7 : 11) : -Infinity;
    const next = FIT_TARGETS[axis].find((value) => value >= floor && value < current - 0.0001);
    if (next == null) return [];
    return [{ style: { ...style, [axis]: next }, axis, cost: FIT_COST[axis] }];
  });
}

/**
 * 一页内容明显偏少时也走逐轴联合搜索，不再套五个等比例放大的固定档。先让模块、
 * 条目和要点恢复呼吸感，再允许行距、页边距与字号小幅增长；上层仍用真实分页决定
 * 是否接受每一步，所以不会为了铺满把一页顶成两页。
 */
const EXPAND_TARGETS: Record<SheetFitAxis, readonly number[]> = {
  fitBulletRhythm: [0.72, 0.78, 0.84, 0.9, 0.96, 1, 1.08, 1.16, 1.25, 1.35, 1.45, 1.5],
  fitEntryRhythm: [0.72, 0.78, 0.84, 0.9, 0.96, 1, 1.08, 1.16, 1.25, 1.35, 1.45, 1.5],
  fitSectionRhythm: [0.72, 0.78, 0.84, 0.9, 0.96, 1, 1.08, 1.16, 1.25, 1.35, 1.45, 1.5],
  fitHeaderRhythm: [0.72, 0.78, 0.84, 0.9, 0.96, 1, 1.08, 1.16, 1.25, 1.35, 1.45, 1.5],
  lh: [1.2, 1.22, 1.26, 1.3, 1.34, 1.38, 1.42, 1.46, 1.5, 1.55, 1.58],
  pad: [11, 11.5, 12, 12.7, 13, 14, 15, 16, 17, 18, 19, 20],
  size: [8.5, 8.75, 9, 9.25, 9.5, 9.75, 10, 10.25, 10.5, 10.75, 11, 11.25, 11.5],
};

export function nextSheetExpandCandidates(style: SheetStyle, language: ResumeLanguage): SheetFitCandidate[] {
  return FIT_AXES.flatMap((axis) => {
    const current = currentFitValue(style, axis);
    const ceiling = axis === "size" ? (language === "en" ? 11 : 11.5) : axis === "pad" ? (language === "en" ? 19 : 20) : axis === "lh" ? (language === "en" ? 1.55 : 1.58) : 1.5;
    const next = EXPAND_TARGETS[axis].find((value) => value <= ceiling && value > current + 0.0001);
    if (next == null) return [];
    return [{ style: { ...style, [axis]: next }, axis, cost: FIT_COST[axis] }];
  });
}

export const SHEET_FILL_FLOOR = 0.86;
/* 给字体回退、PDF 子集字体与浏览器打印的微小度量差留约 8% 安全带。 */
export const SHEET_FILL_TARGET = 0.92;

/**
 * 按值比，不按引用比。「还原版式」那颗按钮要判「现在是不是就是默认」。
 *
 * 逐键比全部键，不是只比字体字号行距边距那五个。原来只比五个，后果不是少判一点：
 * ResumeStudio 拿这个函数决定「和默认一样就存 null」，于是只改了强调色或只挑了
 * 一套模板的人，改动会被当成「没改」丢掉——挑完模板刷新一下就回到默认。
 * 判空之外没有别的用途，所以这里宁可多比几个键。
 */
export function sameSheetStyle(a: SheetStyle, b: SheetStyle): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof SheetStyle>;
  for (const k of keys) {
    /* undefined 和没这个键是一回事；false 和没设过也是一回事（justify、printPaper） */
    const x = a[k] ?? null;
    const y = b[k] ?? null;
    if (x !== y && !(x === false && y === null) && !(y === false && x === null)) return false;
  }
  return true;
}

function SheetText({ value }: { value: string }) {
  return <>{value.split(/([\p{Script=Latin}\p{M}\p{N}\x20-\x7e\u2010-\u2015\u2018\u2019\u201c\u201d]+)/u).map((part, i) =>
    /[\p{Script=Latin}\p{N}]/u.test(part) ? <span className="sheet-latin" key={i}>{part}</span> : part
  )}</>;
}

/** 要点和散行里的链接：主档是纯文本，`[名字](网址)` 和裸网址在纸上渲染成链接 */
function Inline({ s, interactiveLinks = true }: { s: string; interactiveLinks?: boolean }) {
  const toks = inlineTokens(s);
  const marked = (tk: (typeof toks)[number]) => {
    let node: ReactNode = <SheetText value={tk.s} />;
    if (tk.italic) node = <em>{node}</em>;
    if (tk.bold) node = <strong>{node}</strong>;
    return node;
  };
  return (
    <>
      {toks.map((tk, i) =>
        tk.t === "link" && interactiveLinks ? (
          <a key={i} className="sheet-link" href={tk.href} target="_blank" rel="noreferrer noopener">
            {marked(tk)}
          </a>
        ) : (
          <span key={i} className={tk.t === "link" ? "sheet-link" : undefined}>{marked(tk)}</span>
        )
      )}
    </>
  );
}

/* ---- 行格式落到纸上 ----------------------------------------------------------
   编号列表、缩进、对齐由 lib/resume-doc 的 lineProps() 出类名，样式在 sheet.css
   的「行格式」一段。这里只负责把类名和序号铺到行上，不自己判任何一档——
   编辑器上那排按钮、主档里的记号、纸上的样子，三处读的是同一个函数。

   序号先整段算一次（olNumbers），不在渲染里逐行数：屏幕上一份内容要渲染 N 页，
   逐行数的话每一页都从头数一遍，第二页的序号就会从 1 重新开始。 */
function Bullets({ lines, fmt, interactiveLinks }: { lines: string[]; fmt?: LineFmt[]; interactiveLinks?: boolean }) {
  const nos = olNumbers(lines, fmt, "bullet");
  return (
    <ul className="sheet-bullets">
      {lines.map((b, i) => (
        <li key={i} {...lineProps(fmt, i, "bullet", nos[i])}>
          <Inline s={b} interactiveLinks={interactiveLinks} />
        </li>
      ))}
    </ul>
  );
}

function Loose({ lines, fmt, interactiveLinks }: { lines: string[]; fmt?: LineFmt[]; interactiveLinks?: boolean }) {
  const nos = olNumbers(lines, fmt, "loose");
  return (
    <div className="sheet-loose">
      {lines.map((l, i) => (
        <p key={i} {...lineProps(fmt, i, "loose", nos[i])}>
          <Inline s={l} interactiveLinks={interactiveLinks} />
        </p>
      ))}
    </div>
  );
}

/** 技能那一段怎么断成一项一项：一行一条，或者一行里用顿号逗号分开 */
function splitSkills(lines: string[]): string[] {
  return lines
    .flatMap((l) => l.split(/[、,，;；]\s*|\s{2,}|　+/))
    .map((x) => x.trim())
    .filter(Boolean);
}

/**
 * 基本信息那几格换一种印法。
 *
 * 主档里存的永远是「性别：男」，标签是内容的一部分（中文简历就是这么印的）。
 * 这里只管「这一版要不要把标签印出来、以什么形态印」——认不出的行原样留着，
 * 不认识就不动它，这条规矩和 lib/resume-fields 的拆装一致。
 */
function Attrs({ lines, mode, interactiveLinks }: { lines: string[]; mode: NonNullable<SheetStyle["attrLabel"]>; interactiveLinks?: boolean }) {
  const { fields, rest } = parseFieldLines(lines);
  const shown = FIELD_DEFS.filter((d) => fields[d.key]?.value?.trim());
  return (
    <div className="sheet-loose">
      {shown.length > 0 && (
        <p className={`sheet-attrs is-${mode}`}>
          {shown.map((d) => (
            <span key={d.key} className="sheet-attr">
              {mode === "text" && <em className="sheet-attr-l">{fields[d.key].label || d.zh}：</em>}
              {fields[d.key].value}
            </span>
          ))}
        </p>
      )}
      {rest.map((l, i) => (
        <p key={i}>
          <Inline s={l} interactiveLinks={interactiveLinks} />
        </p>
      ))}
    </div>
  );
}

export function ResumeSheet({
  doc,
  aiming,
  scale = 1,
  style = SHEET_DEFAULT,
  avatar,
  hidden,
  hiddenSchoolTags,
  onHeight,
  onPages,
  fixedPages,
  interactiveLinks = true,
  language,
  watermark = false,
  thumbnail = false,
}: {
  doc: ResumeDoc;
  /** 这一版是冲着哪个岗位改的。只在屏幕上显示，打印时不出现 */
  aiming?: string;
  /** 屏幕上最大缩放到多少。实际缩放取「容器装得下」和这个值里小的那个 */
  scale?: number;
  style?: SheetStyle;
  /** 简历照片。没有就不占位，抬头照旧是姓名加联系方式一行 */
  avatar?: ResumeAvatar | null;
  /** 这一版不显示的条目指纹（lib/resume-doc 的 entryKey）。整块都藏了连模块标题一起不出现 */
  hidden?: ReadonlySet<string>;
  /** 当前版本不印院校事实标签的学校 id。 */
  hiddenSchoolTags?: ReadonlySet<string>;
  /** 排完之后这张纸有多高（像素，未缩放）。「压进一页」靠它判断 */
  onHeight?: (h: number) => void;
  /** CSS 真正分完页之后有几页。工具条、屏幕预览和导出共用这个数 */
  onPages?: (n: number) => void;
  /** 隐藏的打印稿量不到宽度，由屏幕预览把已经量准的页数传给它 */
  fixedPages?: number;
  /** 缩略图本身是选择控件时只保留链接视觉，不在按钮里嵌套可聚焦链接。 */
  interactiveLinks?: boolean;
  /** 当前版本的显式内容语言；旧工作区缺失时才回退到正文检测。 */
  language?: ResumeLanguage;
  /** 免费态视觉成品水印。只存在于纸面渲染层，不进入正文或同步数据。 */
  watermark?: boolean;
  /** 列表只展示第一页，不需要编辑器的自然高度量稿和页数回报。 */
  thumbnail?: boolean;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLElement>(null);
  const [fit, setFit] = useState(scale);
  const [measuredPages, setMeasuredPages] = useState(1);
  /* 这一版用的是哪张纸。A4 和 Letter 的宽高都不同，下面的缩放、分页、外层高度
     三处必须同时读它——只改一处就会出现「屏幕上三页、打印出来两页」。 */
  const paper = paperPx(style.paperSize);
  const englishBusiness = style.layoutProfile === "en-business";
  /* 英文商务默认稿按参考成品使用约 42pt 左右边距、33pt 顶边距和 38pt 底边距。
     用户调“页边距”时仍只调一个数；这里保留的是三边之间的专业比例，不是锁死值。 */
  const horizontalPadMm = Math.max(0, englishBusiness ? style.pad : style.pad - 2);
  const topPadMm = Math.max(0, englishBusiness ? style.pad - 3.2 : style.pad);
  const bottomPadMm = Math.max(0, englishBusiness ? style.pad - 1.5 : style.pad);
  /* 页边距只有 .sheet 这一处。这里把它换成像素，只为了给分栏引擎一个和纸内
     内容框完全相同的宽高；没有在页面内部再套第二层横向留白。 */
  const contentW = paper.w - mmPx(horizontalPadMm) * 2;
  const contentH = paper.h - mmPx(topPadMm + bottomPadMm);

  const measure = useCallback(() => {
    const wrap = wrapRef.current;
    const flow = sheetRef.current;
    if (!wrap || !flow) return;
    alignResumeTypography(wrap);

    const host = wrap.parentElement;
    let w = host?.clientWidth ?? wrap.clientWidth;
    /* clientWidth 包含容器内边距，但纸张真正可以使用的是 content box。
       原来把左右 padding 也当成纸宽，390px 下 A4 从左内边距开始、
       一直画到容器右边之外，看起来就是预览永远偏右且被裁。 */
    if (host) {
      const hostStyle = window.getComputedStyle(host);
      const inset = (Number.parseFloat(hostStyle.paddingLeft) || 0) + (Number.parseFloat(hostStyle.paddingRight) || 0);
      w = Math.max(0, w - inset);
    }
    const next = Math.min(scale, w > 0 ? w / paper.w : scale);
    setFit(next > 0 ? next : scale);

    /* .sheet-flow 是一栏一页的横向分栏盒。scrollWidth 是所有栏的总宽，
       clientWidth 是一栏宽；两者相除就是浏览器实际排出的页数。用 round 吃掉
       亚像素取整，不用正文高度去猜——条目为避开页底而主动换栏时，高度除法会少算。 */
    if (!thumbnail && flow.clientWidth > 0) {
      const n = Math.max(1, Math.round(flow.scrollWidth / flow.clientWidth));
      setMeasuredPages(n);
      onPages?.(n);
    }

    /* 工具条还要显示“超出多少毫米”，所以另放一份不可见的自然高度稿。
       它只负责量高，不参与分页，也不占页面布局。 */
    const naturalH = measureRef.current?.scrollHeight ?? 0;
    if (naturalH > 0) onHeight?.(naturalH);
  }, [onHeight, onPages, paper.w, scale, thumbnail]);

  /* 纸的排版宽度必须是真的 210mm，否则字号和行数就不是纸上那一份了。
     屏幕上靠 transform 缩到容器里——但被 transform 缩过的元素不再贡献布局高度，
     外层会塌成一条。所以这里量两样：容器有多宽（定缩放）、纸有多高（定外层高度）。
     纯 CSS 做不到这两件，它算不出「容器现在几百像素」。 */
  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    const flow = sheetRef.current;
    const natural = measureRef.current;
    if (!wrap || !flow) return;
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    if (wrap.parentElement) ro.observe(wrap.parentElement);
    ro.observe(flow);
    if (natural) ro.observe(natural);
    return () => ro.disconnect();
  }, [avatar, doc, hidden, measure, style]);

  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const align = () => alignResumeTypography(wrap);
    align();
    window.addEventListener("beforeprint", align);
    document.fonts?.addEventListener("loadingdone", align);
    return () => {
      window.removeEventListener("beforeprint", align);
      document.fonts?.removeEventListener("loadingdone", align);
    };
  }, [doc, fit, fixedPages, measuredPages, style]);

  /* 字体晚一步加载完，行数会变，高度得重量一次 */
  useEffect(() => {
    if (!document.fonts?.ready) return;
    let alive = true;
    void document.fonts.ready.then(() => {
      if (alive) measure();
    });
    return () => {
      alive = false;
    };
  }, [avatar, doc, hidden, measure, style]);

  const alignRulesToDevicePixels = useCallback((rules: SVGSVGElement[]) => {
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    rules.forEach((rule) => rule.style.setProperty("--sh-rule-pixel-shift", "0px"));
    // 每轮先读取全部几何，再统一写入；保留四轮像素收敛但不逐条强制重排。
    for (let pass = 0; pass < 4; pass += 1) {
      const shifts = rules.map((rule) => {
        const rect = rule.getBoundingClientRect();
        if (rect.width <= 0) return null;
        const line = rule.querySelector<SVGLineElement>("line");
        const strokeCssPx = line ? Number.parseFloat(getComputedStyle(line).strokeWidth) || 1 : 1;
        const edge = rect.top + rect.height / 2 - strokeCssPx / 2;
        const correctionOnScreen = Math.round(edge * dpr) / dpr - edge;
        const currentShift = Number.parseFloat(rule.style.getPropertyValue("--sh-rule-pixel-shift")) || 0;
        const layoutWidth = Number.parseFloat(getComputedStyle(rule).width);
        const scaleToScreen = layoutWidth > 0 ? rect.width / layoutWidth : 1;
        return currentShift + correctionOnScreen / Math.max(scaleToScreen, 0.01);
      });
      rules.forEach((rule, index) => {
        if (shifts[index] !== null) rule.style.setProperty("--sh-rule-pixel-shift", `${shifts[index]}px`);
      });
    }
  }, []);

  /* 两侧通栏线必须落在同一组设备像素上。
     整张纸用 transform 缩放时，各模块标题的纵坐标会落到不同的半像素位置；即便 SVG
     描边都写成 1px，也会分别被栅格成一条深线或两条浅线。这里按当前缩放比和屏幕 DPR
     给每条线一个不参与布局的微小位移，把 1px 描边的上下边缘对齐到物理像素边界。
     位移只在 screen 媒体生效，打印和 PDF 继续保留原始矢量坐标。 */
  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap || fit == null || fit <= 0) return;
    let frame = 0;
    let alive = true;
    let framesLeft = 0;
    const align = () => {
      const rules = [...wrap.querySelectorAll<SVGSVGElement>(".sheet-stack .sheet-sec-rule")];
      if (rules.length === 0) return;
      /* SVG/CSS transform 最终还会经过浏览器内部的布局量化。逐条读取真实描边边缘并
         收敛，保证 0.6pt 与英文商务稿 1px 两种线宽都得到一致覆盖率。 */
      alignRulesToDevicePixels(rules);
    };
    const tick = () => {
      frame = 0;
      align();
      framesLeft -= 1;
      if (framesLeft > 0) frame = window.requestAnimationFrame(tick);
    };
    const schedule = (count = 2) => {
      if (!alive) return;
      framesLeft = Math.max(framesLeft, count);
      if (!frame) frame = window.requestAnimationFrame(tick);
    };
    align();
    /* 打开编辑器、字体替换和工具栏保存状态都会让纸面在最初几帧发生轻微位移。
       像素校准依赖最终的视口坐标，因此在收敛期连续跟随，而不是只校准首帧。 */
    schedule(16);
    const resolution = window.matchMedia?.(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    const realign = () => schedule(4);
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(realign);
    ro?.observe(wrap);
    if (wrap.parentElement) ro?.observe(wrap.parentElement);
    window.addEventListener("resize", realign);
    window.addEventListener("scroll", realign, true);
    resolution?.addEventListener?.("change", realign);
    void document.fonts?.ready.then(() => schedule(16));
    return () => {
      alive = false;
      window.cancelAnimationFrame(frame);
      ro?.disconnect();
      window.removeEventListener("resize", realign);
      window.removeEventListener("scroll", realign, true);
      resolution?.removeEventListener?.("change", realign);
    };
  }, [alignRulesToDevicePixels, doc, fit, fixedPages, hidden, measuredPages, style]);

  /* 打印稿在屏幕介质下 display:none，自己量不到栏宽；它用屏幕稿已经量准的数。
     其余场景一律信 CSS 分栏的实测结果。 */
  const pageCount = Math.max(1, fixedPages ?? measuredPages);

  /* 藏起来的条目在这里就摘掉了，下面所有量高、分页、导出都基于「看得见的这一份」 */
  const shown = visibleDoc(doc, hidden);
  const contacts = displayContactGroups(shown.contacts);
  const skillMode = style.skillStyle ?? "text";
  const avatarShape = resolveAvatarShape(style, avatar);
  const resumeLanguage = language ?? detectLang(serializeResume(doc));

  const body = (
    <>
      {aiming && <div className="sheet-aim"><SheetText value={aiming} /></div>}
        {/* 有照片时抬头变成两栏，没有照片时这一层结构和以前一模一样——
            不填不占位这条对版式同样成立，没上传照片的人看不到任何空框。 */}
        <header className={`sheet-head ${avatar ? "has-photo" : ""}`}>
          <div className="sheet-head-id">
            {doc.name && <h1 className="sheet-name"><SheetText value={doc.name} /></h1>}
            {contacts.primary.length > 0 && (
              <p className="sheet-contacts is-primary">
                {contacts.primary.map((c, i) => (
                  <span key={i}>
                    {i > 0 && <span className="sheet-contact-divider" aria-hidden="true">|</span>}
                    <Inline s={c} interactiveLinks={interactiveLinks} />
                  </span>
                ))}
              </p>
            )}
            {contacts.secondary.length > 0 && (
              <p className="sheet-contacts is-secondary">
                {contacts.secondary.map((c, i) => (
                  <span key={i}>
                    {i > 0 && <span className="sheet-contact-divider" aria-hidden="true">|</span>}
                    <Inline s={c} interactiveLinks={interactiveLinks} />
                  </span>
                ))}
              </p>
            )}
          </div>
          {avatar && <img className={`sheet-photo is-${avatarShape}`} src={avatar.src} alt="" />}
        </header>

        {shown.sections.map((sc, si) => (
          <section key={si} className={`sheet-sec${resumeLanguage === "en" && kindOf(sc.title) === "edu" && style.educationLayout === "degree-first" ? " is-degree-first" : ""}`}>
            {sc.title && (
              <h2 className="sheet-sec-t">
                <svg className="sheet-sec-rule" viewBox="0 0 100 1" preserveAspectRatio="none" aria-hidden="true" focusable="false">
                  <line x1="0" y1="0.5" x2="100" y2="0.5" vectorEffect="non-scaling-stroke" shapeRendering="crispEdges" />
                </svg>
                <span className="sheet-sec-title-text"><SheetText value={sc.title} /></span>
                <svg className="sheet-sec-rule" viewBox="0 0 100 1" preserveAspectRatio="none" aria-hidden="true" focusable="false">
                  <line x1="0" y1="0.5" x2="100" y2="0.5" vectorEffect="non-scaling-stroke" shapeRendering="crispEdges" />
                </svg>
              </h2>
            )}
            {sc.loose.length > 0 &&
              (isFieldGroupTitle(sc.title) && (style.attrLabel ?? "text") !== "text" ? (
                <Attrs lines={sc.loose} mode={style.attrLabel ?? "text"} interactiveLinks={interactiveLinks} />
              ) : skillMode !== "text" && SKILL_TITLE.test(sc.title) ? (
                /* 技能一行一条、或者一行里用顿号逗号分开的，都拆成一项一项。
                   拆法两档共用：标签块和分栏差的只是排法，不是怎么断句。 */
                skillMode === "tag" ? (
                  <p className="sheet-attrs is-tag">
                    {splitSkills(sc.loose).map((x, i) => (
                      <span key={i} className="sheet-attr">
                        <SheetText value={x} />
                      </span>
                    ))}
                  </p>
                ) : (
                  <ul className="sheet-skillcols">
                    {splitSkills(sc.loose).map((x, i) => (
                      <li key={i}><SheetText value={x} /></li>
                    ))}
                  </ul>
                )
              ) : (
                /* 行格式（编号、缩进、对齐）铺在这一层。上面那两条分支不铺：
                   基本信息那几格由 Attrs 按字段重排，技能那两档把行拆成一项一项，
                   两处的「第几行」都和 looseFmt 的下标对不上了，硬铺就是错位。 */
                <Loose lines={sc.loose} fmt={sc.looseFmt} interactiveLinks={interactiveLinks} />
              ))}
            {sc.entries.map((e, ei) => {
              const sectionKind = kindOf(sc.title);
              const oneLine = (style.entryLayout ?? "one") === "one";
              const degreeFirstEducation = resumeLanguage === "en"
                && sectionKind === "edu"
                && (style.educationLayout ?? "standard") === "degree-first";
              const educationParts = degreeFirstEducation ? educationDegreeFirstParts(e) : null;
              const roleText = degreeFirstEducation
                ? educationParts?.detail ?? ""
                : [e.role, e.dept, oneLine ? e.city : undefined].filter(Boolean).join(" / ");
              /* 同行条目的尾部把“部门 + 地点”作为一个语义组。地点单独掉到下一行既
                 难扫读也像排版错误；空间不足时整组换行，至少不会只剩一个 Shenzhen。 */
              const roleLead = !degreeFirstEducation && oneLine ? e.role : "";
              const roleTail = !degreeFirstEducation && oneLine ? [e.dept, e.city].filter(Boolean).join(" / ") : "";
              const inlineRolePrefix = degreeFirstEducation
                ? ", "
                : style.layoutProfile === "en-business"
                  && oneLine
                  && (style.entryRolePosition ?? "after-company") === "after-company"
                  ? " — "
                  : "";
              const schoolMatch = sectionKind === "edu" ? matchSchoolTags(e.head, resumeLanguage) : null;
              const schoolTags = schoolMatch && !hiddenSchoolTags?.has(schoolMatch.schoolId) ? schoolMatch.tags : [];
              return (
                <div key={ei} className={`sheet-entry ${e.sub ? "is-sub" : ""} ${degreeFirstEducation ? "is-degree-first" : ""}`}>
                  <div className="sheet-entry-h">
                    {degreeFirstEducation && <span className="sheet-entry-degree"><SheetText value={educationParts?.degree ?? ""} /></span>}
                    <span className="sheet-entry-main">
                      <span className="sheet-entry-identity">
                        <span className="sheet-entry-n"><SheetText value={e.head} /></span>
                        {schoolTags.map((tag) => (
                          <span key={tag.key} className="sheet-school-tag" title={tag.title}>
                            {tag.label}
                          </span>
                        ))}
                      </span>
                      {/* 同行时角色、部门、城市占一个可配置槽位；换行时 Base 地点是第二行
                          的右侧元信息，不能再混进左侧岗位主体。 */}
                      {roleText && (
                        <span className="sheet-entry-w">
                          {degreeFirstEducation || !oneLine ? (
                            <SheetText value={`${inlineRolePrefix}${roleText}`} />
                          ) : (
                            <>
                              {inlineRolePrefix}{roleLead && <span className="sheet-entry-role-lead"><SheetText value={`${roleLead}${roleTail ? " / " : ""}`} /></span>}
                              {roleTail && <span className="sheet-entry-role-tail"><SheetText value={roleTail} /></span>}
                            </>
                          )}
                        </span>
                      )}
                      {!degreeFirstEducation && !oneLine && e.city && <span className="sheet-entry-loc"><SheetText value={e.city} /></span>}
                    </span>
                    {e.meta && <span className="sheet-entry-m"><SheetText value={e.meta} /></span>}
                  </div>
                  {e.bullets.length > 0 && <Bullets lines={e.bullets} fmt={e.fmt} interactiveLinks={interactiveLinks} />}
                </div>
              );
            })}
          </section>
        ))}
    </>
  );

  const title = resolveTitle(style);
  const tex = textureUrl(style.texture);
  const fitRhythm = Math.max(0.66, Math.min(1.55, style.fitRhythm ?? 1));
  const fitPart = (value: number | undefined, floor = 0.66) => Math.max(floor, Math.min(1.55, value ?? fitRhythm));
  const headerRhythm = fitPart(style.fitHeaderRhythm, 0.72);
  const sectionRhythm = fitPart(style.fitSectionRhythm, 0.68);
  const entryRhythm = fitPart(style.fitEntryRhythm, 0.68);
  const bulletRhythm = fitPart(style.fitBulletRhythm, 0.66);
  const rhythmMm = (normal: number, business: number, rhythm = fitRhythm) => `${(englishBusiness ? business : normal) * rhythm}mm`;
  const watermarkLabel = resumeLanguage === "zh" ? "GREENROOM 免费预览" : "GREENROOM FREE PREVIEW";
  const sheetCls = [
    "sheet",
    style.justify ? "is-justify" : "",
    `tf-${title.face}`,
    `te-${title.edge}`,
    `h-${style.headAlign ?? "left"}`,
    `e-${style.entryLayout ?? "one"}`,
    `rp-${style.entryRolePosition ?? "after-company"}`,
    `edu-${style.educationLayout ?? "standard"}`,
    style.layoutProfile ? `lp-${style.layoutProfile}` : "",
    /* 纸色和纹理默认只活在屏幕上。要它们跟着印出去，得他自己开这一档——
       理由写在 data/types.ts 的 printPaper 上：纸纹印出来是墨，不是纸。 */
    style.printPaper ? "is-print-paper" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const sheetVars = {
    ["--sh-size" as string]: `${style.size}pt`,
    ["--sh-lh" as string]: String(style.lh),
    ["--sh-pad" as string]: `${style.pad}mm`,
    ["--sh-pad-x" as string]: `${horizontalPadMm}mm`,
    ["--sh-pad-top" as string]: `${topPadMm}mm`,
    ["--sh-pad-bottom" as string]: `${bottomPadMm}mm`,
    ["--sh-font" as string]: resumeFontCss(style.font, resumeLanguage),
    /* 强调色写死成具体色值，不挂 --signal：那个会跟着深色主题翻，而这张纸是要印出来的 */
    ["--sh-accent" as string]: ACCENTS[style.accent ?? "ink"] ?? ACCENTS.ink,
    ["--sh-paper" as string]: PAPER_TINTS[style.paperTint ?? "white"] ?? PAPER_TINTS.white,
    ["--sh-tex" as string]: tex ? `url("${tex}")` : "none",
    ["--sh-content-w" as string]: `${contentW}px`,
    ["--sh-content-h" as string]: `${contentH}px`,
    ["--sh-head-gap" as string]: rhythmMm(6, 2.2, headerRhythm),
    ["--sh-sec-gap" as string]: rhythmMm(5, 2.9, sectionRhythm),
    ["--sh-sec-title-gap" as string]: rhythmMm(2, 1.15, sectionRhythm),
    ["--sh-loose-gap" as string]: rhythmMm(1, 0.55, bulletRhythm),
    ["--sh-entry-gap" as string]: rhythmMm(2.2, 1.25, entryRhythm),
    ["--sh-entry-next-gap" as string]: rhythmMm(2.2, 1.8, entryRhythm),
    ["--sh-bullets-gap" as string]: rhythmMm(1, 0.45, bulletRhythm),
    ["--sh-bullet-item-gap" as string]: rhythmMm(0.8, 0.22, bulletRhythm),
  };

  return (
    <div
      className="sheet-wrap"
      ref={wrapRef}
      style={{
        ["--sheet-scale" as string]: String(fit),
        ["--sh-w" as string]: `${paper.w}px`,
        ["--sh-h" as string]: `${paper.h}px`,
        ["--sheet-h" as string]: `${paper.h * pageCount + PAGE_GAP * (pageCount - 1)}px`,
      }}
    >
      {/* 自然高度量稿固定在视口外，不占工作室的纵横空间。旧算法只量这份高度再除以
          整纸高度，正是漏掉页边距和主动换页的根因；现在它只保留“超出多少毫米”的用途。 */}
      {!thumbnail && <article className={`${sheetCls} sheet-measure`} style={sheetVars} ref={measureRef} lang={resumeLanguage === "zh" ? "zh-CN" : "en-US"} aria-hidden="true">
        <div className="sheet-flow">{body}</div>
      </article>}

      {/* 所有纸放在同一个缩放层里，页高和纸间距一起缩放。旧写法逐张纸 transform，
          第二页的布局起点却没缩，缩小预览时两张纸之间会凭空多出几百像素。 */}
      <div className="sheet-stack">
        {/* 一份正文由 CSS 按可用内容区横向分栏，一栏就是一页。每张纸只露出对应栏；
            分栏本身会执行 break-inside / break-after，所以不会在固定坐标上劈开一行字。 */}
        {Array.from({ length: pageCount }, (_, i) => (
          <article
            key={i}
            className={`${sheetCls} is-page`}
            lang={resumeLanguage === "zh" ? "zh-CN" : "en-US"}
            style={{ ...sheetVars, marginTop: i ? PAGE_GAP : undefined }}
          >
            <div className="sheet-clip">
              <div
                className="sheet-flow"
                style={{ transform: `translateX(${-i * contentW}px)` }}
                ref={i === 0 ? sheetRef : undefined}
                aria-hidden={i > 0 ? "true" : undefined}
              >
                {body}
              </div>
            </div>
            {watermark && (
              <div className="sheet-watermark" data-watermark aria-hidden="true">
                <img className="sheet-watermark-art" src={watermarkPatternUrl} alt="" />
                <span className="sheet-watermark-status">{watermarkLabel}</span>
              </div>
            )}
            {pageCount > 1 && <span className="sheet-pageno">{i + 1}</span>}
          </article>
        ))}
      </div>
    </div>
  );
}
