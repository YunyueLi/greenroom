/* ============================================================================
   模板：一套模板就是版式取值表的一行
   ----------------------------------------------------------------------------
   超级简历那 60 套模板背后是 2900 条手写 CSS 规则：51 种模块样式、16 种抬头布局、
   6 种基本信息布局、5 种纸张风格，靠人力乘出来。加第 52 种就得再写一套。
   （逆向拆解第十一之三、第十五节。）

   我们不走那条路。模板在这里是**纯数据**——`SheetStyle` 的一组取值，没有一行
   新 CSS。加一套模板是加一个对象，不是加一份样式表。缩略图也由同一套组件渲染，
   不必为每张模板维护一张图。

   扩档也照这条走。2026.08.12 这一轮把模块标题从 5 档扩到 28 档，走的是把「族」
   和「收边」拆成两个键再相乘（7 × 6 减 14 个无效组合），CSS 只多了族和收边各自
   的那几条；纸面同理，五档纸色 × 九档纹理是 45 种纸，而资源只有八张图。
   要多档就把维度拆细再乘，不去写第 52 套样式表。

   因此我们能把做得好的免费给出去：他们的成本在人力写规则，我们的成本接近零。
   他们 60 套一个免费的都没有。

   命名用「看得出差别」的平实词，不用「商务 / 沉稳 / 前卫」这种说不清的形容词——
   用户挑模板时想知道的是「它长什么样」，不是它自称什么气质。
   ============================================================================ */
import type { SheetStyle } from "../data/types";
import { SHEET_DEFAULT } from "../components/ResumeSheet";

export interface ResumeTemplate {
  id: string;
  /** 界面上的名字。中英各一份，跟着界面语言走 */
  zh: string;
  en: string;
  /** 一句话说清它和别的差在哪。挑模板时这句比名字有用 */
  zhNote: string;
  enNote: string;
  style: SheetStyle;
}

/* ---------------------------------------------------------------- 取值表 --- */

/** 模块标题的族。顺序就是界面上的顺序 */
export const TITLE_FACES = ["plain", "bold", "wide", "caps", "center", "fill", "tint"] as const;
/** 模块标题的收边 */
export const TITLE_EDGES = ["none", "under", "short", "left", "frame", "sides"] as const;

/**
 * 族 × 收边里配不出好看结果的那 14 组，界面上直接禁掉。
 *
 * 键是族，值是这个族不能用的收边。留着让用户点出一个丑的，比少几档更糟——
 * 他不会怪自己挑得不好，他会觉得这个产品做出来的简历难看。
 *
 * · fill（反白）配任何收边：底已经是整条实色块了，再加线、加框、加竖条，
 *   线要么被色块吃掉，要么变成给黑块描一圈黑边。
 * · tint（浅底）配 under / short / frame / sides：浅底本身就是一个边界，
 *   再画一条线就是同一件事说两遍，而且线会贴着浅底的边缘，看起来像没对齐。
 *   left 是例外——竖条贴在浅底左侧是常见做法，两者分工清楚。
 * · 非居中族配 sides（两侧线）：两条线要把标题夹在中间才成立，
 *   字靠左时右边那条线会一路拉到页边，成了一条没有理由的横线。
 * · center（居中）配 left（左竖条）：字在中间、条在最左，两个重心各拉一边。
 */
export const TITLE_INVALID: Record<string, readonly string[]> = {
  fill: ["under", "short", "left", "frame", "sides"],
  tint: ["under", "short", "frame", "sides"],
  plain: ["sides"],
  bold: ["sides"],
  wide: ["sides"],
  caps: ["sides"],
  center: ["left"],
};

/** 这一组族 + 收边能不能选 */
export function titleComboOk(face: string, edge: string): boolean {
  return !(TITLE_INVALID[face] ?? []).includes(edge);
}

/** 有效组合一共几档。界面上不显示这个数，写在这儿是给验收脚本对的 */
export function titleComboCount(): number {
  return TITLE_FACES.reduce(
    (n, f) => n + TITLE_EDGES.filter((e) => titleComboOk(f, e)).length,
    0
  );
}

/* ---------------------------------------------------------------- 模板表 --- */

export const TEMPLATES: ResumeTemplate[] = [
  {
    id: "plain",
    zh: "通用",
    en: "Standard",
    zhNote: "细线标题，抬头居左。不会出错的那一种",
    enNote: "Ruled headings, left-aligned header. The safe one",
    style: { ...SHEET_DEFAULT },
  },
  {
    id: "bar",
    zh: "竖条",
    en: "Side bar",
    zhNote: "标题左边一根竖条，经历标题分两行，技能排成标签",
    enNote: "A bar beside each heading, two-line entries, skills as chips",
    style: {
      ...SHEET_DEFAULT,
      accent: "indigo",
      titleFace: "plain",
      titleEdge: "left",
      entryLayout: "two",
      skillStyle: "tag",
      attrLabel: "plain",
    },
  },
  {
    id: "center",
    zh: "居中",
    en: "Centred",
    zhNote: "抬头和模块标题都居中，基本信息加细框",
    enNote: "Centred header and headings, outlined personal details",
    style: {
      ...SHEET_DEFAULT,
      accent: "plum",
      titleFace: "center",
      titleEdge: "sides",
      headAlign: "center",
      attrLabel: "box",
    },
  },
  {
    id: "tight",
    zh: "紧凑",
    en: "Compact",
    zhNote: "黑体、字号行距都收一档，同样的内容少占地方",
    enNote: "Sans-serif, tighter type. Same content, less paper",
    style: {
      font: "sans",
      size: 9.5,
      lh: 1.3,
      pad: 13,
      titleFace: "plain",
      titleEdge: "none",
      attrLabel: "plain",
      skillStyle: "tag",
    },
  },
  {
    id: "block",
    zh: "色块",
    en: "Blocks",
    zhNote: "模块标题是整条色块，分段最清楚",
    enNote: "Solid heading bars — the clearest section breaks",
    style: {
      ...SHEET_DEFAULT,
      accent: "pine",
      titleFace: "fill",
      titleEdge: "none",
      attrLabel: "dot",
    },
  },
  {
    id: "quiet",
    zh: "素净",
    en: "Quiet",
    zhNote: "不画线，只靠字号和留白分段",
    enNote: "No rules at all — hierarchy from type and space alone",
    style: {
      ...SHEET_DEFAULT,
      accent: "crimson",
      titleFace: "plain",
      titleEdge: "none",
      lh: 1.45,
      attrLabel: "plain",
    },
  },
  /* 下面六套用的是 2026.08.12 这一轮新拆出来的几个维度（族、收边、纸色、
     纹理、纸张尺寸、技能分栏）。它们同样只是取值，没有新增一行 CSS。 */
  {
    id: "wide",
    zh: "疏排",
    en: "Airy",
    zhNote: "标题字距拉开、只在字下画一小段短线",
    enNote: "Letter-spaced headings with a short rule beneath",
    style: {
      ...SHEET_DEFAULT,
      titleFace: "wide",
      titleEdge: "short",
      lh: 1.42,
      attrLabel: "plain",
    },
  },
  {
    id: "frame",
    zh: "描框",
    en: "Framed",
    zhNote: "模块标题四周一圈细框，基本信息也用线框",
    enNote: "Hairline box around each heading, outlined details",
    style: {
      ...SHEET_DEFAULT,
      accent: "indigo",
      titleFace: "plain",
      titleEdge: "frame",
      attrLabel: "box",
      entryLayout: "two",
    },
  },
  {
    id: "tint",
    zh: "浅底",
    en: "Tinted",
    zhNote: "标题压在一条浅底上，比色块轻，比细线重",
    enNote: "Headings on a light tint — softer than a bar, firmer than a rule",
    style: {
      ...SHEET_DEFAULT,
      accent: "pine",
      titleFace: "tint",
      titleEdge: "none",
      skillStyle: "tag",
      attrLabel: "plain",
    },
  },
  {
    id: "paperwarm",
    zh: "米色纸",
    en: "Warm stock",
    zhNote: "米白纸配纸浆颗粒，屏幕上看像一张真的纸",
    enNote: "Ivory stock with paper grain — reads like real paper on screen",
    style: {
      ...SHEET_DEFAULT,
      accent: "clay",
      titleFace: "bold",
      titleEdge: "under",
      paperTint: "ivory",
      texture: "fiber",
      attrLabel: "plain",
    },
  },
  {
    id: "letter",
    zh: "英文商务",
    en: "Business Letter",
    zhNote: "居中通栏线、紧凑层级和自然分页；英文版保留当前字体",
    enNote: "Centred rules, compact hierarchy and natural page breaks; keeps the English version’s font",
    style: {
      font: "en-charter",
      size: 9.5,
      lh: 1.35,
      pad: 14.8,
      layoutProfile: "en-business",
      paperSize: "letter",
      titleFace: "center",
      titleEdge: "sides",
      headAlign: "center",
      entryLayout: "one",
      entryRolePosition: "after-company",
      educationLayout: "degree-first",
      attrLabel: "plain",
      skillStyle: "text",
    },
  },
  {
    id: "twocol",
    zh: "技能分栏",
    en: "Split skills",
    zhNote: "技能分两栏点列，标题加粗。技能十几项时用它",
    enNote: "Skills in two bulleted columns, bolder headings. For long skill lists",
    style: {
      ...SHEET_DEFAULT,
      titleFace: "bold",
      titleEdge: "under",
      skillStyle: "column",
      attrLabel: "dot",
    },
  },
];

/** 新建／首次生成英文版的唯一默认入口。调用方取副本，避免运行时误改模板表。 */
export const ENGLISH_DEFAULT_STYLE: SheetStyle = {
  ...TEMPLATES.find((template) => template.id === "letter")!.style,
};

/** 已有英文稿主动应用推荐排版时，保留独立选择的字体。 */
export function applyEnglishBusinessLayout(current: SheetStyle): SheetStyle {
  return { ...ENGLISH_DEFAULT_STYLE, font: current.font };
}

/** 2026.08.31 之前自动保存过的英文默认值。精确命中才迁移；任何一处用户修改都保留。 */
const LEGACY_ENGLISH_DEFAULT_STYLE: SheetStyle = {
  font: "en-times",
  size: 10.5,
  lh: 1.3,
  pad: 15,
  paperSize: "letter",
  titleFace: "center",
  titleEdge: "sides",
  headAlign: "center",
  entryLayout: "one",
  entryRolePosition: "after-company",
  attrLabel: "plain",
  skillStyle: "text",
};

export function defaultSheetStyleForLanguage(language: "zh" | "en"): SheetStyle {
  return language === "en" ? { ...ENGLISH_DEFAULT_STYLE } : { ...SHEET_DEFAULT };
}

export function resolveEnglishDefaultStyle(saved?: SheetStyle | null): SheetStyle {
  if (!saved || matchTemplateValue(saved, LEGACY_ENGLISH_DEFAULT_STYLE)) return { ...ENGLISH_DEFAULT_STYLE };
  return saved;
}

function matchTemplateValue(a: SheetStyle, b: SheetStyle): boolean {
  return (Object.keys({ ...a, ...b }) as (keyof SheetStyle)[]).every((key) => (a[key] ?? null) === (b[key] ?? null));
}

/** 当前这一版的取值和哪一套模板完全相同。都不同就返回 null（他自己调过） */
export function matchTemplate(style: SheetStyle): string | null {
  return TEMPLATES.find((t) => matchTemplateValue(t.style,
    t.id === "letter" ? { ...style, font: t.style.font } : style,
  ))?.id ?? null;
}
