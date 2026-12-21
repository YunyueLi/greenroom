/* ============================================================================
   模块类型：从标题推导，只管界面，不进解析层
   ----------------------------------------------------------------------------
   这份表回答的是「这一段经历该问哪几格」。起因是编辑器把所有模块坍缩成一种通用
   条目，于是教育经历也问「所在部门」，一份六个模块的简历在表单栏里摊开近两千像素。

   三条设计约束，改这份表之前先看清：

   1. **类型不进解析层。** 主档是纯文本，模块的身份就是它标题那一行；类型在这里
      查表推出来。两边解耦：`lib/resume-doc.ts` 不知道有类型这回事，这份表换一套
      也影响不到找岗位、抽经历、模拟面试读到的东西。

   2. **位序永远不变。** 主档里条目头永远是「名称｜角色｜部门｜城市｜时间」
      （`resume-doc.ts` 的 `slots()` 定的位序）。各类型的差别只有两样：那一格叫
      什么、露不露。教育经历把第二格叫「专业」、第三格叫「学位」；工作经历叫
      「职位名称」「所在部门」。**改的是界面，不是文本**——这是重构前后
      `parseResume` 一字不差的根据。

   3. **通用兜底永远留着，而且是默认。** 用户自己起的模块名（「开源与社区」）落到
      `generic`，五格齐全。超级简历的类型注册在服务端数据里，认不出的就没有字段；
      我们靠标题推导，所以随手起一个模块名也有完整的编辑能力。这一格不许为了让
      分类看着整齐而砍掉。

   实习经历单独一类，不并进工作经历：中文简历里应届生的实习是主体、工作那一栏是
   空的，并成一类会让人以为自己填错了地方（超级简历的预设名就叫「实习/工作经历」，
   那是他们把两件事挤进一个格子）。
   ============================================================================ */

import type { DocEntry, DocSection } from "./resume-doc";
import { isCompactResumeHeading, normalizeResumeHeading } from "./resume-headings";

export const MOD_KINDS = [
  "edu",
  "work",
  "intern",
  "project",
  "campus",
  "award",
  "extras",
  "compact",
  "skill",
  "summary",
  "generic",
] as const;
export type ModKind = (typeof MOD_KINDS)[number];

/** 条目的五格，位序就是这个顺序，任何类型都不许改动它 */
export const CELLS = ["head", "role", "dept", "city", "meta"] as const;
export type CellId = (typeof CELLS)[number];

export interface ModSpec {
  kind: ModKind;
  /**
   * 每一格的标签（i18n 键）。`null` = 这一类不露这一格。
   * 不露不等于不存在：主档里那一段仍然占着位序，导入来的简历如果那一格有字，
   * 编辑器照样把它显示出来（见 ResumeEditor 里那一处判断），只是标签用通用的。
   */
  labels: Record<CellId, string | null>;
  /** 这一类有没有「一段一段」的条目。技能和自我评价没有，整块就是散行 */
  entries: boolean;
  /** 底部那颗按钮的文案键。跟类型走，不拼模块名——界面是双语的，模块名是简历内容 */
  addKey: string;
}

/**
 * 「其他」容器内的五个标准子项。顺序不是随手排的：竞品没有保存 extras_position
 * 时就是语言 → 证书 → 活动 → 兴趣 → 技能。标签写进主档，所以跟简历语种走；
 * placeholderKey 只管编辑器界面，仍由 i18n 决定显示哪种语言。
 */
export const EXTRA_PRESETS = [
  {
    id: "language",
    label: { zh: "语言能力", en: "Language skills" },
    placeholderKey: "ed_extra_ph_language",
  },
  {
    id: "certificate",
    label: { zh: "证书/执照", en: "Certifications & licenses" },
    placeholderKey: "ed_extra_ph_certificate",
  },
  {
    id: "activity",
    label: { zh: "活动项目", en: "Activities" },
    placeholderKey: "ed_extra_ph_activity",
  },
  {
    id: "interest",
    label: { zh: "兴趣爱好", en: "Interests" },
    placeholderKey: "ed_extra_ph_interest",
  },
  {
    id: "skill",
    label: { zh: "技能", en: "Skills" },
    placeholderKey: "ed_extra_ph_skill",
  },
] as const;

export type ExtraPreset = (typeof EXTRA_PRESETS)[number];

/* 只有这些标题表示五子项容器。「技能证书」「语言能力」等仍是独立紧凑小节；
   不能用包含匹配，否则「其他经历」会被误判成这个字段集。 */
const EXTRA_MODULE_HEADINGS = new Set(
  [
    "其他",
    "技能/证书及其他",
    "技能／证书及其他",
    "技能、证书及其他",
    "miscellaneous",
    "skills, certifications & others",
    "skills, certifications and others",
  ].map(normalizeResumeHeading)
);

export function isExtrasModuleTitle(title: string): boolean {
  const s = normalizeResumeHeading(title);
  if (EXTRA_MODULE_HEADINGS.has(s)) return true;
  const parts = s.split(/\s+\/\s+/);
  return parts.length === 2 && parts.every((part) => EXTRA_MODULE_HEADINGS.has(part));
}

/** 一行「标签：描述」拆成两格。分隔符也留下，没改的旧稿不会把半角冒号换成全角。 */
export interface ExtraLine {
  label: string;
  description: string;
  divider: "" | ":" | "：";
}

export function splitExtraLine(line: string): ExtraLine {
  const full = line.indexOf("：");
  const ascii = line.indexOf(":");
  const at = full < 0 ? ascii : ascii < 0 ? full : Math.min(full, ascii);
  if (at < 0) return { label: "", description: line, divider: "" };
  return {
    label: line.slice(0, at),
    description: line.slice(at + 1),
    divider: line[at] as ":" | "：",
  };
}

/**
 * 两格写回主档。旧行沿用自己的冒号；原来没有冒号、后来补了标签时才使用中文全角
 * 冒号。标签清空时旧冒号仍保留，用户没有删掉的字符不替他删。
 */
export function serializeExtraLine(line: ExtraLine): string {
  const divider = line.divider || (line.label ? "：" : "");
  return line.label + divider + line.description;
}

/** 只用来挑描述框的提示，不会改写标签。自定义的「自媒体」始终还是「自媒体」。 */
export function extraPresetOf(label: string): ExtraPreset | undefined {
  const s = label.trim().toLowerCase();
  return EXTRA_PRESETS.find((preset) => preset.label.zh === label.trim() || preset.label.en.toLowerCase() === s);
}

/** 通用那五格的标签，也是「这一类不露这一格、可它偏偏有字」时的退路 */
export const GENERIC_LABELS: Record<CellId, string> = {
  head: "ed_f_name",
  role: "ed_cell_role",
  dept: "ed_cell_dept",
  city: "ed_cell_city",
  meta: "ed_f_when",
};

export const MOD_SPECS: Record<ModKind, ModSpec> = {
  edu: {
    kind: "edu",
    labels: { head: "ed_f_school", role: "ed_f_major", dept: "ed_f_degree", city: GENERIC_LABELS.city, meta: "ed_f_when_edu" },
    entries: true,
    addKey: "ed_add_edu",
  },
  work: {
    kind: "work",
    labels: { head: "ed_f_company", role: "ed_f_title", dept: GENERIC_LABELS.dept, city: GENERIC_LABELS.city, meta: "ed_f_when_work" },
    entries: true,
    addKey: "ed_add_work",
  },
  intern: {
    kind: "intern",
    labels: { head: "ed_f_company", role: "ed_f_intern", dept: GENERIC_LABELS.dept, city: GENERIC_LABELS.city, meta: "ed_f_when_intern" },
    entries: true,
    addKey: "ed_add_intern",
  },
  project: {
    kind: "project",
    labels: { head: "ed_f_project", role: GENERIC_LABELS.role, dept: "ed_f_team", city: GENERIC_LABELS.city, meta: "ed_f_when_project" },
    entries: true,
    addKey: "ed_add_project",
  },
  campus: {
    kind: "campus",
    labels: { head: "ed_f_campus", role: GENERIC_LABELS.role, dept: GENERIC_LABELS.dept, city: GENERIC_LABELS.city, meta: "ed_f_when_range" },
    entries: true,
    addKey: "ed_add_campus",
  },
  /* 荣誉奖项只有三格。部门和城市不露：一个奖项没有部门，硬留两个空框是在问
     没有答案的问题。它们在主档里仍然是空段，序列化时本来就不留痕。 */
  award: {
    kind: "award",
    labels: { head: "ed_f_award", role: "ed_f_award_by", dept: null, city: null, meta: "ed_f_when_award" },
    entries: true,
    addKey: "ed_add_award",
  },
  /* 顶层「其他」容器：正文一行就是一个「标签：描述」子项，没有经历条目。 */
  extras: { kind: "extras", labels: { ...GENERIC_LABELS }, entries: false, addKey: "ed_extra_add" },
  /* 叫 compact，是因为这些内容在主档里仍是彼此独立的小节。它只有标题和描述，
     没有经历条目；与上面的「其他」容器分开，旧稿不会被悄悄合并。 */
  compact: { kind: "compact", labels: { ...GENERIC_LABELS }, entries: false, addKey: "ed_entry_add" },
  /* 技能证书、自我评价：没有条目，整块就是散行（DocSection.loose）。
     这两类不出「添加一段」，也不画空的条目位。 */
  skill: { kind: "skill", labels: { ...GENERIC_LABELS }, entries: false, addKey: "ed_entry_add" },
  summary: { kind: "summary", labels: { ...GENERIC_LABELS }, entries: false, addKey: "ed_entry_add" },
  generic: { kind: "generic", labels: { ...GENERIC_LABELS }, entries: true, addKey: "ed_entry_add" },
};

/**
 * 判据词表。命中即可，中英文都认。
 *
 * 顺序有意义，从上往下试第一个命中的：
 * · 实习要在工作前面——「实习经历」不含「工作」，但「实习与工作经历」两个都含；
 * · 校园要在工作前面——「学生工作」含「工作」，它是校园经历不是工作经历；
 * · 荣誉要在技能前面——「荣誉证书」两个都含，它是奖项。
 * 英文一律小写后比对，词里带空格的（work experience）不许把空格去掉再比。
 */
const RULES: { kind: ModKind; words: string[] }[] = [
  { kind: "intern", words: ["实习", "internship", "intern experience"] },
  { kind: "campus", words: ["校园", "社团", "学生工作", "学生组织", "组织经历", "campus", "leadership", "extracurricular"] },
  { kind: "project", words: ["项目", "project"] },
  { kind: "edu", words: ["教育", "学历", "education"] },
  { kind: "award", words: ["荣誉", "奖项", "获奖", "award", "honor", "honour"] },
  { kind: "skill", words: ["专业技能", "技能", "技术栈", "证书", "skill", "certification", "certificate"] },
  { kind: "summary", words: ["自我评价", "个人总结", "个人评价", "自述", "summary", "profile"] },
  { kind: "work", words: ["工作", "任职", "work experience", "employment", "professional experience"] },
];

/** 标题推类型。都不命中就是 `generic`——这是默认，不是失败 */
export function kindOf(title: string): ModKind {
  const s = title.trim().toLowerCase().replace(/\s+/g, " ");
  if (!s) return "generic";
  /* 紧凑标题只走精确或双语锚定匹配。必须放在包含匹配前面：「活动项目」含「项目」、
     「技能证书」含「技能」，若顺序反过来会重新落回经历或技能表单。 */
  if (isExtrasModuleTitle(s)) return "extras";
  if (isCompactResumeHeading(s)) return "compact";
  for (const r of RULES) for (const w of r.words) if (s.includes(w)) return r.kind;
  return "generic";
}

export function specOf(title: string): ModSpec {
  return MOD_SPECS[kindOf(title)];
}

/**
 * 紧凑小节的可见正文。正常解析结果都在 loose；若旧稿里某行带日期而被拆成 entry，
 * 这里也把原字完整摊回描述，表单和纸面不会露出学校、角色、时间或要点样式。
 */
export function compactLinesOf(section: Pick<DocSection, "loose" | "entries">): string[] {
  const out = section.loose.filter((line) => line.trim());
  for (const entry of section.entries) {
    const cells = [entry.head, entry.role ?? "", entry.dept ?? "", entry.city ?? ""].map((cell) => cell.trim());
    while (cells.length > 1 && !cells[cells.length - 1]) cells.pop();
    const head = cells.join("｜");
    const meta = entry.meta.trim();
    const line = meta ? `${head}｜${meta}` : head;
    if (line.trim()) out.push(line);
    out.push(...entry.bullets.filter((bullet) => bullet.trim()));
  }
  return out;
}

/* 收起态只要日期本身，不要把同一格后面的 GPA、排名、地点说明一起带进去。
   这份写法与 resume-doc 的日期识别口径一致：中英文月份、年月区间、至今，以及
   只有一个年份的奖项都能取到；原文里的连接号和空格照原样保留。 */
const SUMMARY_MONTH = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?";
const SUMMARY_DATE =
  "(?:(?:" + SUMMARY_MONTH + ")\\s+(?:19|20)\\d{2}|(?:19|20)\\d{2}(?:\\s*(?:[./\\-]\\s*\\d{1,2}|年\\s*\\d{1,2}\\s*月))?)";
const SUMMARY_RANGE = new RegExp(
  SUMMARY_DATE +
    "\\s*(?:(?:[—–~\\-－]|至|到|to)\\s*(?:" +
    SUMMARY_DATE +
    "|至今|现在|present|now)|(?:至今|现在|present|now))",
  "i"
);
const SUMMARY_SINGLE_DATE = new RegExp(SUMMARY_DATE, "i");

function summaryDateOf(meta: string): string {
  const text = meta.trim();
  return (text.match(SUMMARY_RANGE) ?? text.match(SUMMARY_SINGLE_DATE))?.[0].trim() ?? "";
}

/**
 * 收起态的身份只有三格：第一行已经显示学校／公司／项目名，第二行只补专业／职位
 * 与时间区间。部门、学位、城市不是跨类型都稳定的识别项；时间格后面混进来的成绩、
 * 排名或说明也不属于摘要。分隔符在这里显式给，界面和卡口脚本都能直接读到。
 */
export function summaryOf(e: Pick<DocEntry, "role" | "meta">): string {
  const role = (e.role ?? "").trim();
  const when = summaryDateOf(e.meta ?? "");
  if (role && when) return role + " ｜ " + when;
  return role || when;
}
