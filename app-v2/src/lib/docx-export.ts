/* ============================================================================
   把排版稿导出成可编辑的 Word 文档
   ----------------------------------------------------------------------------
   选库与许可证（2026.08.12 核对）：

   · 采用 docx 9.7.1，MIT。它在浏览器里直接生成标准 WordprocessingML，段落、编号、
     表格、超链接和页设置都能落成真正的 OOXML；Packer.toBlob 也不需要服务端。
   · 没选 html-docx-js。它也是 MIT，但靠 altChunk 把 HTML 塞进 Word；项目 README
     明说 LibreOffice 不支持，而且首次打开前正文并不是可直接验收的 WordprocessingML。
   · 没选 @turbodocx/html-to-docx。它同为 MIT，但 HTML 转换层会遮住字体脚本、编号
     定义与表格宽度这些细节；这里的验收正要逐项检查这些 OOXML，直接生成更稳。

   docx 只在 createResumeDocxBlob 真正执行时动态 import。文件顶部没有 docx 运行时导入，
   所以工具条即使静态引用本模块，没点「导出 Word」的人也不会下载这个包。

   中文字体不能只写 ascii / hAnsi。每个可见文字 run 都显式带 eastAsia 和 zh-CN；
   只靠 styles.xml 的默认字体虽然看起来省事，但验收无法证明某段中文没有被西文字体
   接管，Word 与 WPS 在不同机器上的回退结果也会漂。
   ============================================================================ */

import type { FileChild, ParagraphChild } from "docx";
import type { AvatarShape, ResumeAvatar, SheetStyle, ResumeLanguage } from "../data/types";
import { displayContactGroups, FIELD_DEFS, isFieldGroupTitle, parseFieldLines } from "./resume-fields";
import { inlineTokens, visibleDoc, type ResumeDoc } from "./resume-doc";
import { detectResumeLanguage, resumeFontDefinition, type ResumeOutputLanguage } from "./resume-fonts";
import { kindOf } from "./resume-modules";
import { matchSchoolTags } from "./resume-school-tags";
import { resolveTitle } from "./resume-style";
import { educationDegreeFirstParts } from "./resume-education";
import { serializeResume } from "./resume-serialize";
import { detectLang } from "./resume-translate";
import watermarkPatternPng from "../assets/resume-watermark/free-preview-cotton-pattern.png?inline";

export interface ResumeDocxOptions {
  doc: ResumeDoc;
  style: SheetStyle;
  /** 预览里藏掉的经历，Word 也要跟着藏；不传就是整份文档。 */
  hidden?: ReadonlySet<string>;
  /** 当前版本里不印出的院校事实标签。 */
  hiddenSchoolTags?: ReadonlySet<string>;
  /** 照片仍是独立图片，正文始终是可编辑文字。 */
  avatar?: ResumeAvatar | null;
  /** 版本级内容语言；旧调用方缺失时才回退到正文检测。 */
  language?: ResumeOutputLanguage;
  /** 免费态在每页页眉保留品牌标记；无水印成品只允许有效付费权益。 */
  watermark?: boolean;
}

const MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const BULLET_REF = "greenroom-resume-bullets";
const A4_W_MM = 210;
const A4_H_MM = 297;
const LETTER_W_MM = 215.9;
const LETTER_H_MM = 279.4;
const SKILL_TITLE = /技能|特长|技术栈|skill|expertise|technolog/i;

const ACCENTS: Record<NonNullable<SheetStyle["accent"]>, string> = {
  ink: "16181A",
  crimson: "8C2F2A",
  indigo: "2F3F7A",
  pine: "245C46",
  plum: "5C2F5E",
  clay: "7A4A24",
};

type FontSet = {
  ascii: string;
  hAnsi: string;
  eastAsia: string;
  cs: string;
  hint: string;
};

function fontsFor(style: SheetStyle, language: ResumeLanguage): FontSet {
  /* Web 预览可以使用项目字体和 CSS 回退栈；Word 必须写入可被 Office/WPS 识别的
     字体家族名。这里与选择器共用同一份字体定义，且按简历内容语言选择。 */
  return resumeFontDefinition(style.font, language).word;
}

function tint(hex: string, strength = 0.12): string {
  const value = Number.parseInt(hex, 16);
  const channel = (shift: number) => Math.round(255 - (255 - ((value >> shift) & 0xff)) * strength);
  return [channel(16), channel(8), channel(0)].map((part) => part.toString(16).padStart(2, "0")).join("").toUpperCase();
}

function safeName(name: string): string {
  const clean = name.replace(/[/\\:*?"<>|]/g, "-").trim() || "简历";
  return clean.toLowerCase().endsWith(".docx") ? clean : `${clean}.docx`;
}

/**
 * 工作区照片存的是 WebP，而 docx 的图片 API 只收 jpg/png/gif/bmp。导出时在浏览器里
 * 转一张 PNG，并顺手把圆形/圆角裁切固化；原图仍是独立媒体，正文没有任何栅格化。
 */
async function avatarPng(
  avatar: ResumeAvatar,
  shape: AvatarShape
): Promise<{ data: Uint8Array; width: number; height: number } | null> {
  if (typeof document === "undefined" || typeof Image === "undefined") return null;
  const displayW = Math.round((25 / 25.4) * 96);
  const displayH = shape === "circle" ? displayW : Math.round((33 / 25.4) * 96);
  const canvas = document.createElement("canvas");
  canvas.width = 300;
  canvas.height = shape === "circle" ? 300 : 396;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const img = new Image();
  img.src = avatar.src;
  await img.decode();

  if (shape === "circle") {
    ctx.beginPath();
    ctx.arc(canvas.width / 2, canvas.height / 2, canvas.width / 2, 0, Math.PI * 2);
    ctx.clip();
  } else if (shape === "rounded") {
    const r = 20;
    ctx.beginPath();
    ctx.roundRect(0, 0, canvas.width, canvas.height, r);
    ctx.clip();
  }

  const scale = Math.max(canvas.width / img.naturalWidth, canvas.height / img.naturalHeight);
  const w = img.naturalWidth * scale;
  const h = img.naturalHeight * scale;
  ctx.drawImage(img, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) return null;
  return { data: new Uint8Array(await blob.arrayBuffer()), width: displayW, height: displayH };
}

/**
 * Word 的正文必须保持可编辑，所以免费态的品牌图形放进页眉并浮在正文后面。这里与
 * 屏幕/PDF 共用同一张 ImageGen 透明 PNG；Node 卡口、浏览器、WPS 和旧版 Word 都不必
 * 依赖 Canvas 或 SVG 图片支持。
 */
async function watermarkPng(
  paperSize: SheetStyle["paperSize"]
): Promise<{ data: Uint8Array; width: number; height: number; name: string }> {
  const paper = paperSize === "letter" ? { w: LETTER_W_MM, h: LETTER_H_MM } : { w: A4_W_MM, h: A4_H_MM };
  const width = Math.round((paper.w / 25.4) * 96);
  const height = Math.round((paper.h / 25.4) * 96);
  return {
    data: new Uint8Array(await (await fetch(watermarkPatternPng)).arrayBuffer()),
    width,
    height,
    name: "greenroom-watermark-cotton-pattern",
  };
}

/**
 * 生成一份真正的 .docx Blob。调用方可以直接上传，也可以交给 downloadResumeDocx 下载。
 * docx 的动态 import 放在第一行，保证没有导出动作时不进入首屏包。
 */
export async function createResumeDocxBlob({
  doc,
  style,
  hidden,
  hiddenSchoolTags,
  avatar,
  language,
  watermark,
}: ResumeDocxOptions): Promise<Blob> {
  const word = await import("docx");
  const {
    AlignmentType,
    BorderStyle,
    Document,
    ExternalHyperlink,
    HeadingLevel,
    Header,
    HorizontalPositionRelativeFrom,
    ImageRun,
    LevelFormat,
    LevelSuffix,
    LineRuleType,
    Packer,
    PageOrientation,
    Paragraph,
    ShadingType,
    Table,
    TableBorders,
    TableCell,
    TableLayoutType,
    TableRow,
    TextRun,
    UnderlineType,
    VerticalAlignTable,
    VerticalPositionRelativeFrom,
    WidthType,
    convertMillimetersToTwip,
  } = word;

  type RunOptions = Exclude<ConstructorParameters<typeof TextRun>[0], string>;
  type RunStyle = Partial<Omit<RunOptions, "children" | "font" | "language" | "text">>;

  const shown = visibleDoc(doc, hidden);
  const outputLanguage = language ?? detectLang(serializeResume(doc));
  const resumeLanguage: ResumeLanguage = outputLanguage === "mul" ? detectLang(serializeResume(doc)) : outputLanguage;
  const englishBusiness = resumeLanguage === "en" && style.layoutProfile === "en-business";
  const fonts = fontsFor(style, resumeLanguage);
  const bodySize = Math.max(1, Math.round(style.size * 2));
  const smallSize = Math.max(1, Math.round(style.size * 0.92 * 2));
  const line = Math.max(1, Math.round(style.lh * 240));
  const topMargin = convertMillimetersToTwip(Math.max(0, englishBusiness ? style.pad - 3.2 : style.pad));
  const bottomMargin = convertMillimetersToTwip(Math.max(0, englishBusiness ? style.pad - 1.5 : style.pad));
  const horizontalMargin = convertMillimetersToTwip(Math.max(0, englishBusiness ? style.pad : style.pad - 2));
  const pageWidth = convertMillimetersToTwip(style.paperSize === "letter" ? LETTER_W_MM : A4_W_MM);
  const pageHeight = convertMillimetersToTwip(style.paperSize === "letter" ? LETTER_H_MM : A4_H_MM);
  const contentWidth = Math.max(convertMillimetersToTwip(50), pageWidth - horizontalMargin * 2);
  const accent = ACCENTS[style.accent ?? "ink"];
  const textAlign = style.justify ? AlignmentType.JUSTIFIED : AlignmentType.LEFT;
  const headAlign =
    style.headAlign === "center" ? AlignmentType.CENTER : style.headAlign === "right" ? AlignmentType.RIGHT : AlignmentType.LEFT;
  const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" } as const;
  const cellBorders = { top: none, bottom: none, left: none, right: none };
  const baseSpacing = { line, lineRule: LineRuleType.AUTO, before: 0, after: 0 };
  const languageFor = (text: string): ResumeLanguage =>
    outputLanguage === "mul" && text.trim() ? detectResumeLanguage(text) : resumeLanguage;
  const langFor = (text: string) => languageFor(text) === "zh"
    ? { value: "zh-CN", eastAsia: "zh-CN" }
    : { value: "en-US", eastAsia: "en-US" };

  const run = (text: string, extra: RunStyle = {}) =>
    new TextRun({
      text,
      size: bodySize,
      font: fontsFor(style, languageFor(text)),
      language: langFor(text),
      color: "16181A",
      ...extra,
    });

  const inline = (text: string, extra: RunStyle = {}): ParagraphChild[] =>
    inlineTokens(text).map((token) => {
      const marked: RunStyle = {
        ...extra,
        bold: token.bold ? true : extra.bold,
        italics: token.italic ? true : extra.italics,
      };
      if (token.t === "text") return run(token.s, marked);
      return new ExternalHyperlink({
        link: token.href,
        children: [
          run(token.s, {
            ...marked,
            /* 和 A4 / PDF 同一支低饱和墨蓝：颜色只拉开半级，下划线负责在黑白打印里
               继续证明它是链接。不要用 Word 默认的高饱和网页蓝。 */
            color: "315E73",
            underline: { type: UnderlineType.SINGLE, color: "7F9BA8" },
          }),
        ],
      });
    });

  const regularParagraph = (text: string, options: { after?: number; keepNext?: boolean; indent?: number } = {}) =>
    new Paragraph({
      children: inline(text),
      alignment: textAlign,
      autoSpaceEastAsianText: false,
      keepLines: true,
      keepNext: options.keepNext,
      indent: options.indent ? { left: options.indent } : undefined,
      spacing: { ...baseSpacing, after: options.after ?? 0 },
    });

  const nameParagraph = () =>
    new Paragraph({
      children: shown.name
        ? [run(shown.name, { bold: true, size: Math.max(bodySize, Math.round(style.size * (englishBusiness ? 2.42 : 1.85) * 2)), color: englishBusiness ? "111111" : accent })]
        : [],
      heading: HeadingLevel.TITLE,
      alignment: headAlign,
      keepNext: true,
      spacing: { line: Math.round((englishBusiness ? 1.05 : 1.2) * 240), lineRule: LineRuleType.AUTO, after: convertMillimetersToTwip(englishBusiness ? 0.9 : 1.5) },
    });

  const contactGroups = displayContactGroups(shown.contacts);
  const contactsParagraph = (contacts: string[], secondary = false) => {
    const children: ParagraphChild[] = [];
    const size = englishBusiness ? smallSize : secondary ? Math.max(14, Math.round(smallSize * 0.89)) : smallSize;
    contacts.forEach((contact, index) => {
      if (index) children.push(run("  |  ", { size, color: englishBusiness ? "B9B9B9" : "D1D5DB" }));
      children.push(...inline(contact, { size, color: englishBusiness ? "111111" : secondary ? "5B6460" : "4B5563" }));
    });
    return new Paragraph({
      children,
      alignment: headAlign,
      keepNext: true,
      spacing: {
        ...baseSpacing,
        before: secondary ? convertMillimetersToTwip(englishBusiness ? 0.45 : 0.65) : 0,
        after: 0,
      },
    });
  };
  const contactParagraphs = () => [
    ...(contactGroups.primary.length ? [contactsParagraph(contactGroups.primary)] : []),
    ...(contactGroups.secondary.length ? [contactsParagraph(contactGroups.secondary, true)] : []),
  ];

  const sectionTitle = (title: string) => {
    const kind = resolveTitle(style);
    const edgeLine = { style: BorderStyle.SINGLE, color: accent, size: 5, space: 3 } as const;
    const border =
      kind.edge === "under"
        ? { bottom: edgeLine }
        : kind.edge === "left"
          ? { left: { style: BorderStyle.SINGLE, color: accent, size: 18, space: 5 } }
          : kind.edge === "frame"
            ? { top: edgeLine, right: edgeLine, bottom: edgeLine, left: edgeLine }
            : kind.edge === "sides"
              ? { left: edgeLine, right: edgeLine }
          : undefined;
    const filled = kind.face === "fill";
    const shaded = filled || kind.face === "tint";
    const titleSize = englishBusiness ? 1.085 : kind.face === "bold" ? 1.2 : 1.06;
    return new Paragraph({
      children: [
        run(title, {
          bold: true,
          size: Math.max(bodySize, Math.round(style.size * titleSize * 2)),
          color: filled ? "FFFFFF" : englishBusiness ? "111111" : "16181A",
          allCaps: kind.face === "caps",
          characterSpacing:
            kind.face === "wide" || kind.face === "caps"
              ? Math.round(style.size * (kind.face === "wide" ? 0.3 : 0.12) * 20)
              : undefined,
          underline: kind.edge === "short" ? { type: UnderlineType.SINGLE, color: accent } : undefined,
        }),
      ],
      heading: HeadingLevel.HEADING_1,
      alignment: kind.face === "center" || kind.edge === "sides" ? AlignmentType.CENTER : AlignmentType.LEFT,
      border,
      shading: shaded
        ? { type: ShadingType.CLEAR, fill: filled ? accent : tint(accent), color: "auto" }
        : undefined,
      indent:
        shaded || kind.edge === "frame"
          ? { left: convertMillimetersToTwip(2), right: convertMillimetersToTwip(2) }
          : undefined,
      keepNext: true,
      keepLines: true,
      spacing: {
        line,
        lineRule: LineRuleType.AUTO,
        before: convertMillimetersToTwip(englishBusiness ? 2.9 : 5),
        after: convertMillimetersToTwip(englishBusiness ? 1.15 : 2),
      },
    });
  };

  const tagParagraph = (values: string[], mode: NonNullable<SheetStyle["attrLabel"]>) => {
    const children: ParagraphChild[] = [];
    values.forEach((value, index) => {
      if (index) children.push(run("  "));
      const text = mode === "dot" ? `· ${value}` : mode === "box" || mode === "tag" ? ` ${value} ` : value;
      children.push(
        run(text, {
          border: mode === "box" ? { style: BorderStyle.SINGLE, color: "D1D5DB", size: 4, space: 1 } : undefined,
          shading: mode === "tag" ? { type: ShadingType.CLEAR, fill: "F3F4F6", color: "auto" } : undefined,
        })
      );
    });
    return new Paragraph({
      children,
      alignment: AlignmentType.LEFT,
      keepLines: true,
      spacing: { ...baseSpacing, after: convertMillimetersToTwip(1) },
    });
  };

  const looseParagraphs = (title: string, lines: string[]): FileChild[] => {
    if (isFieldGroupTitle(title) && (style.attrLabel ?? "text") !== "text") {
      const mode = style.attrLabel ?? "text";
      const { fields, rest } = parseFieldLines(lines);
      const values = FIELD_DEFS.map((def) => fields[def.key]?.value?.trim()).filter((value): value is string => !!value);
      return [
        ...(values.length ? [tagParagraph(values, mode)] : []),
        ...rest.map((text) => regularParagraph(text, { after: convertMillimetersToTwip(1) })),
      ];
    }
    if (style.skillStyle === "tag" && SKILL_TITLE.test(title)) {
      const values = lines
        .flatMap((text) => text.split(/[、,，;；]\s*|\s{2,}|　+/))
        .map((text) => text.trim())
        .filter(Boolean);
      return values.length ? [tagParagraph(values, "tag")] : [];
    }
    return lines.map((text) => regularParagraph(text, { after: convertMillimetersToTwip(1) }));
  };

  const entryTable = (entry: ResumeDoc["sections"][number]["entries"][number], sectionName: string) => {
    const indent = entry.sub ? convertMillimetersToTwip(5) : 0;
    const width = contentWidth - indent;
    const baseMetaWidth = Math.min(convertMillimetersToTwip(44), Math.max(convertMillimetersToTwip(30), Math.round(width * 0.3)));
    const degreeFirstEducation = resumeLanguage === "en"
      && kindOf(sectionName) === "edu"
      && (style.educationLayout ?? "standard") === "degree-first";
    const educationParts = degreeFirstEducation ? educationDegreeFirstParts(entry) : null;
    const oneLine = degreeFirstEducation || (style.entryLayout ?? "one") === "one";
    const roles = degreeFirstEducation
      ? educationParts?.detail ?? ""
      : [entry.role, entry.dept, oneLine ? entry.city : undefined].filter(Boolean).join(englishBusiness ? ", " : " / ");
    const hasSecondLine = !oneLine && Boolean(roles || entry.city);
    const rolePosition = style.entryRolePosition ?? "after-company";
    const headChildren: ParagraphChild[] = [run(entry.head, { bold: true })];
    const schoolMatch = kindOf(sectionName) === "edu" ? matchSchoolTags(entry.head, resumeLanguage) : null;
    if (schoolMatch && !hiddenSchoolTags?.has(schoolMatch.schoolId)) {
      for (const tag of schoolMatch.tags) {
        /* Word 的文字 run 没有可靠的圆角边框；硬套 border 只会退化成用户明确否定的
           直角框。这里保留 ATS 可抽取文字，用小一档、低饱和的编辑注记表达层级。 */
        headChildren.push(run(`  ${tag.label}`, {
          bold: false,
          size: Math.max(12, Math.round(smallSize * 0.68)),
          color: "4F6B61",
          characterSpacing: 10,
        }));
      }
    }
    const roleColor = resumeLanguage === "en" ? "16181A" : "4B5563";
    if (roles && oneLine && (degreeFirstEducation || rolePosition === "after-company")) {
      headChildren.push(run(degreeFirstEducation ? `, ${roles}` : englishBusiness ? `  —  ${roles}` : `    ${roles}`, { size: degreeFirstEducation || englishBusiness ? bodySize : smallSize, color: roleColor }));
    }
    const leftChildren = [
      new Paragraph({
        children: headChildren,
        keepNext: true,
        keepLines: true,
          spacing: { ...baseSpacing, before: convertMillimetersToTwip(englishBusiness ? 1.25 : 3), after: 0 },
      }),
    ];
    if (hasSecondLine) {
      leftChildren.push(
        new Paragraph({
          children: roles ? [run(roles, { size: smallSize, color: roleColor })] : [],
          keepNext: true,
          keepLines: true,
          spacing: { ...baseSpacing, after: 0 },
        })
      );
    }

    let columnWidths: number[];
    let headerCells: Array<InstanceType<typeof TableCell>>;
    const metaCell = (cellWidth: number) =>
      new TableCell({
        children: [
          new Paragraph({
            children: entry.meta ? [run(entry.meta, { size: degreeFirstEducation ? bodySize : smallSize, color: degreeFirstEducation ? "16181A" : "4B5563" })] : [],
            alignment: AlignmentType.RIGHT,
            keepNext: true,
            keepLines: true,
            spacing: { ...baseSpacing, before: convertMillimetersToTwip(englishBusiness ? 1.25 : 3), after: 0 },
          }),
          ...(hasSecondLine
            ? [
                new Paragraph({
                  children: entry.city ? [run(entry.city, { size: smallSize, color: "4B5563" })] : [],
                  alignment: AlignmentType.RIGHT,
                  keepNext: true,
                  keepLines: true,
                  spacing: { ...baseSpacing, after: 0 },
                }),
              ]
            : []),
        ],
        width: { size: cellWidth, type: WidthType.DXA },
        borders: cellBorders,
        margins: { marginUnitType: WidthType.DXA, top: 0, right: 0, bottom: 0, left: convertMillimetersToTwip(2) },
        verticalAlign: oneLine ? VerticalAlignTable.CENTER : VerticalAlignTable.TOP,
      });
    const companyCell = (cellWidth: number) =>
      new TableCell({
        children: leftChildren,
        width: { size: cellWidth, type: WidthType.DXA },
        borders: cellBorders,
        margins: { marginUnitType: WidthType.DXA, top: 0, right: 0, bottom: 0, left: 0 },
        verticalAlign: oneLine ? VerticalAlignTable.CENTER : VerticalAlignTable.TOP,
      });

    if (degreeFirstEducation) {
      const degreeLabelLength = Math.max(...shown.sections
        .filter(section => section.title === sectionName)
        .flatMap(section => section.entries.map(item => educationDegreeFirstParts(item).degree.length)), 0);
      const degreeWidth = Math.min(Math.round(width * 0.26), convertMillimetersToTwip(
        Math.max(12, degreeLabelLength * style.size * 0.25 + 1.4),
      ));
      const mainWidth = width - degreeWidth - baseMetaWidth;
      columnWidths = [degreeWidth, mainWidth, baseMetaWidth];
      headerCells = [
        new TableCell({
          children: [new Paragraph({
            children: educationParts?.degree ? [run(educationParts.degree, { bold: true })] : [],
            keepNext: true,
            keepLines: true,
            spacing: { ...baseSpacing, before: convertMillimetersToTwip(1.25), after: 0 },
          })],
          width: { size: degreeWidth, type: WidthType.DXA },
          borders: cellBorders,
          margins: { marginUnitType: WidthType.DXA, top: 0, right: convertMillimetersToTwip(1.4), bottom: 0, left: 0 },
          verticalAlign: VerticalAlignTable.CENTER,
        }),
        companyCell(mainWidth),
        metaCell(baseMetaWidth),
      ];
    } else if (roles && oneLine && rolePosition !== "after-company") {
      const roleWidth =
        rolePosition === "center"
          ? Math.min(convertMillimetersToTwip(56), Math.max(convertMillimetersToTwip(36), Math.round(width * 0.32)))
          : Math.min(convertMillimetersToTwip(52), Math.max(convertMillimetersToTwip(30), Math.round(width * 0.31)));
      const metaWidth = rolePosition === "center" ? Math.floor((width - roleWidth) / 2) : baseMetaWidth;
      const companyWidth = width - roleWidth - metaWidth;
      columnWidths = [companyWidth, roleWidth, metaWidth];
      headerCells = [
        companyCell(companyWidth),
        new TableCell({
          children: [
            new Paragraph({
              children: [run(roles, { size: smallSize, color: roleColor })],
              alignment: rolePosition === "center" ? AlignmentType.CENTER : AlignmentType.RIGHT,
              keepNext: true,
              keepLines: true,
              spacing: { ...baseSpacing, before: convertMillimetersToTwip(englishBusiness ? 1.25 : 3), after: 0 },
            }),
          ],
          width: { size: roleWidth, type: WidthType.DXA },
          borders: cellBorders,
          margins: { marginUnitType: WidthType.DXA, top: 0, right: 0, bottom: 0, left: convertMillimetersToTwip(2) },
          verticalAlign: VerticalAlignTable.CENTER,
        }),
        metaCell(metaWidth),
      ];
    } else {
      const leftWidth = width - baseMetaWidth;
      columnWidths = [leftWidth, baseMetaWidth];
      headerCells = [companyCell(leftWidth), metaCell(baseMetaWidth)];
    }

    const rows = [
      new TableRow({
        cantSplit: true,
        children: headerCells,
      }),
    ];

    if (entry.bullets.length) {
      rows.push(
        new TableRow({
          cantSplit: resumeLanguage !== "en",
          children: [
            ...(degreeFirstEducation ? [new TableCell({
              children: [new Paragraph({ children: [] })],
              width: { size: columnWidths[0], type: WidthType.DXA },
              borders: cellBorders,
              margins: { marginUnitType: WidthType.DXA, top: 0, right: 0, bottom: 0, left: 0 },
            })] : []),
            new TableCell({
              columnSpan: columnWidths.length - (degreeFirstEducation ? 1 : 0),
              width: { size: width - (degreeFirstEducation ? columnWidths[0] : 0), type: WidthType.DXA },
              borders: cellBorders,
              margins: { marginUnitType: WidthType.DXA, top: 0, right: 0, bottom: 0, left: 0 },
              children: entry.bullets.map(
                (bullet, index) =>
                  new Paragraph({
                    children: inline(bullet),
                    numbering: { reference: BULLET_REF, level: 0 },
                    alignment: textAlign,
                    autoSpaceEastAsianText: false,
                    indent: { left: convertMillimetersToTwip(englishBusiness ? 4 : 4.5), hanging: convertMillimetersToTwip(englishBusiness ? 2.9 : 3.2) },
                    keepLines: true,
                    keepNext: resumeLanguage !== "en" && index < entry.bullets.length - 1,
                    spacing: { ...baseSpacing, before: convertMillimetersToTwip(englishBusiness ? 0.22 : 0.8), after: 0 },
                  })
              ),
            }),
          ],
        })
      );
    }

    return new Table({
      rows,
      width: { size: width, type: WidthType.DXA },
      columnWidths,
      indent: indent ? { size: indent, type: WidthType.DXA } : undefined,
      layout: TableLayoutType.FIXED,
      borders: TableBorders.NONE,
      margins: { marginUnitType: WidthType.DXA, top: 0, right: 0, bottom: 0, left: 0 },
      tableLook: { firstRow: false, lastRow: false, firstColumn: false, lastColumn: false, noHBand: true, noVBand: true },
    });
  };

  const children: FileChild[] = [];
  /* 新版形状跟着这一版排版走；旧工作区没有 avatarShape 时继续读头像记录里的值。 */
  const preparedAvatar = avatar ? await avatarPng(avatar, style.avatarShape ?? avatar.shape) : null;
  const preparedWatermark = watermark ? await watermarkPng(style.paperSize) : null;
  if (preparedAvatar) {
    const photoWidth = convertMillimetersToTwip(30);
    const textWidth = contentWidth - photoWidth;
    children.push(
      new Table({
        rows: [
          new TableRow({
            cantSplit: true,
            children: [
              new TableCell({
                children: [nameParagraph(), ...contactParagraphs()],
                width: { size: textWidth, type: WidthType.DXA },
                borders: cellBorders,
                margins: { marginUnitType: WidthType.DXA, top: 0, right: convertMillimetersToTwip(5), bottom: 0, left: 0 },
                verticalAlign: VerticalAlignTable.TOP,
              }),
              new TableCell({
                children: [
                  new Paragraph({
                    children: [
                      new ImageRun({
                        type: "png",
                        data: preparedAvatar.data,
                        transformation: { width: preparedAvatar.width, height: preparedAvatar.height },
                        altText: { title: "简历照片", description: "", name: "resume-photo" },
                      }),
                    ],
                    alignment: AlignmentType.RIGHT,
                    spacing: { ...baseSpacing, after: 0 },
                  }),
                ],
                width: { size: photoWidth, type: WidthType.DXA },
                borders: cellBorders,
                margins: { marginUnitType: WidthType.DXA, top: 0, right: 0, bottom: 0, left: 0 },
                verticalAlign: VerticalAlignTable.TOP,
              }),
            ],
          }),
        ],
        width: { size: contentWidth, type: WidthType.DXA },
        columnWidths: [textWidth, photoWidth],
        layout: TableLayoutType.FIXED,
        borders: TableBorders.NONE,
        margins: { marginUnitType: WidthType.DXA, top: 0, right: 0, bottom: 0, left: 0 },
      })
    );
  } else {
    if (shown.name) children.push(nameParagraph());
    children.push(...contactParagraphs());
  }

  for (const section of shown.sections) {
    if (section.title) children.push(sectionTitle(section.title));
    children.push(...looseParagraphs(section.title, section.loose));
    for (const entry of section.entries) children.push(entryTable(entry, section.title));
  }
  if (!children.length) children.push(new Paragraph({ children: [], spacing: baseSpacing }));

  const document = new Document({
    creator: "Greenroom",
    title: shown.name ? `${shown.name}简历` : "简历",
    description: "Greenroom 导出的可编辑简历",
    styles: {
      default: {
        document: {
          run: { font: fonts, size: bodySize, language: langFor(""), color: "16181A" },
          paragraph: { spacing: baseSpacing },
        },
        title: {
          run: { font: fonts, size: Math.round(style.size * (englishBusiness ? 2.42 : 1.85) * 2), bold: true, language: langFor(""), color: englishBusiness ? "111111" : accent },
          paragraph: { spacing: { line: Math.round((englishBusiness ? 1.05 : 1.2) * 240), lineRule: LineRuleType.AUTO } },
        },
        heading1: {
          run: { font: fonts, size: Math.round(style.size * (englishBusiness ? 1.085 : 1.06) * 2), bold: true, language: langFor("") },
          paragraph: { keepNext: true, spacing: { ...baseSpacing, before: convertMillimetersToTwip(englishBusiness ? 2.9 : 5), after: convertMillimetersToTwip(englishBusiness ? 1.15 : 2) } },
        },
        listParagraph: {
          run: { font: fonts, size: bodySize, language: langFor("") },
          paragraph: { spacing: baseSpacing },
        },
      },
    },
    numbering: {
      config: [
        {
          reference: BULLET_REF,
          levels: [
            {
              level: 0,
              format: LevelFormat.BULLET,
              text: "•",
              alignment: AlignmentType.LEFT,
              suffix: LevelSuffix.SPACE,
              style: {
                run: {
                  font: fonts,
                  size: Math.max(1, Math.round(style.size * (englishBusiness ? 0.8 : 0.88) * 2)),
                  color: englishBusiness ? "111111" : "6B7280",
                  language: langFor("•"),
                },
                paragraph: { indent: { left: convertMillimetersToTwip(englishBusiness ? 4 : 4.5), hanging: convertMillimetersToTwip(englishBusiness ? 2.9 : 3.2) } },
              },
            },
          ],
        },
      ],
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: pageWidth, height: pageHeight, orientation: PageOrientation.PORTRAIT },
            margin: {
              top: topMargin,
              right: horizontalMargin,
              bottom: bottomMargin,
              left: horizontalMargin,
              header: convertMillimetersToTwip(4),
              footer: 0,
              gutter: 0,
            },
          },
        },
        ...(watermark
          ? {
              headers: {
                default: new Header({
                  children: [
                    new Paragraph({
                      alignment: AlignmentType.CENTER,
                      children: [
                        ...(preparedWatermark
                          ? [
                              new ImageRun({
                                type: "png",
                                data: preparedWatermark.data,
                                transformation: { width: preparedWatermark.width, height: preparedWatermark.height },
                                floating: {
                                  horizontalPosition: { relative: HorizontalPositionRelativeFrom.PAGE, offset: 0 },
                                  verticalPosition: { relative: VerticalPositionRelativeFrom.PAGE, offset: 0 },
                                  behindDocument: true,
                                  allowOverlap: true,
                                  lockAnchor: true,
                                },
                                altText: { title: "Greenroom 免费预览水印", description: "", name: preparedWatermark.name },
                              }),
                            ]
                          : []),
                        new TextRun({
                          text: outputLanguage === "en" ? "GREENROOM FREE PREVIEW" : "GREENROOM 免费预览",
                          font: fonts,
                          size: 16,
                          bold: true,
                          color: "C7D2CD",
                          characterSpacing: 110,
                          language: langFor("GREENROOM"),
                        }),
                      ],
                    }),
                  ],
                }),
              },
            }
          : {}),
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(document);
  return blob.type === MIME ? blob : new Blob([blob], { type: MIME });
}

/** 生成并下载 Word 文件，返回清理过且保证带 .docx 后缀的实际文件名。 */
export async function downloadResumeDocx(
  options: ResumeDocxOptions,
  filename: string,
  beforeDownload?: () => void,
): Promise<string> {
  const name = safeName(filename);
  const blob = await createResumeDocxBlob(options);
  beforeDownload?.();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  /* Safari 在 click 后仍会异步读取 object URL，下一帧再撤销才不会偶发空文件。 */
  const release = () => URL.revokeObjectURL(url);
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(release);
  else setTimeout(release, 0);
  return name;
}
