/* ============================================================================
   简历小节标题
   ----------------------------------------------------------------------------
   解析器要靠标题切段，编辑器又要靠同一个标题推导表单类型。标题别名若分散维护，
   很容易出现「能切段却推错表单」或「表单认识但解析器没切开」的半套状态。

   这里仅保存标题文本及精确匹配规则，不保存任何简历数据，也不产生持久化类型。
   允许的宽松度只有三项：忽略大小写、合并连续空格、忽略末尾冒号。词内不做包含
   匹配，所以「其他经历」不会命中「其他」，「语言能力要求」也不会命中「语言能力」。
   ============================================================================ */

/** 紧凑小节的标题别名。每个小节仍在主档里独占一行标题，彼此不会合并。 */
export const COMPACT_HEADING_ALIASES = [
  "其他",
  "技能/证书及其他",
  "技能／证书及其他",
  "技能、证书及其他",
  "技能证书",
  "证书/执照",
  "证书／执照",
  "证书与执照",
  "活动项目",
  "语言能力",
  "兴趣爱好",
  "技能",
  "证书",
  "语言",
  "兴趣",
  "miscellaneous",
  "skills, certifications & others",
  "skills, certifications and others",
  "skills & certifications",
  "skills and certifications",
  "languages",
  "language skills",
  "interests",
  "hobbies",
  "hobbies & interests",
  "certifications",
  "certificates",
  "certifications & licenses",
  "certifications and licenses",
  "licenses & certifications",
  "activities",
  "additional information",
  "other",
  "other information",
] as const;

/** 其余常见标题。紧凑标题在下面合并进完整白名单。 */
const STANDARD_HEADING_ALIASES = [
  "个人信息",
  "基本信息",
  "自我评价",
  "个人总结",
  "求职意向",
  "专业技能",
  "技术栈",
  "工作经历",
  "工作经验",
  "过往经验",
  "实习经历",
  "实习经验",
  "校园经历",
  "校园经验",
  "项目经历",
  "项目经验",
  "主要项目",
  "项目总览",
  "项目成就",
  "教育经历",
  "教育背景",
  "教育",
  "学历",
  "荣誉",
  "奖项",
  "出版",
  "職務要約",
  "職務経歴",
  "これまでの経験",
  "学歴",
  "免許・資格・語学",
  "研究テーマ・得意な学科など",
  "活かせる経験・知識・能力",
  "自己pr",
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
  "skills",
  "technical skills",
  "core skills",
  "key skills",
  "experience",
  "work experience",
  "professional experience",
  "entrepreneurial experience",
  "leadership experience",
  "additional experience",
  "volunteer experience",
  "research experience",
  "extracurricular experience",
  "employment history",
  "work history",
  "employment",
  "internship",
  "internships",
  "internship experience",
  "campus experience",
  "projects",
  "selected project",
  "selected projects",
  "project experience",
  "project achievements",
  "project achievement",
  "education",
  "educational background",
  "academic background",
  "awards",
  "honors",
  "recognition & languages",
  "recognition and languages",
  "publications",
] as const;

export const RESUME_HEADING_ALIASES = [...STANDARD_HEADING_ALIASES, ...COMPACT_HEADING_ALIASES] as const;

/** 标题比较用的唯一归一化规则。末尾冒号是标题排版，不属于标题本身。 */
export function normalizeResumeHeading(input: string): string {
  return input.trim().replace(/[:：]\s*$/, "").replace(/\s+/g, " ").toLowerCase();
}

const ALL = new Set<string>(RESUME_HEADING_ALIASES.map(normalizeResumeHeading));
const COMPACT = new Set<string>(COMPACT_HEADING_ALIASES.map(normalizeResumeHeading));

/**
 * 中英对照稿会写成「语言能力 / Languages」。只在斜线两侧都有空格、且两边分别
 * 精确命中时才接受；「证书/执照」这类固定标题由别名表自身匹配。
 */
function exactOrBilingual(input: string, aliases: ReadonlySet<string>): boolean {
  const s = normalizeResumeHeading(input);
  if (aliases.has(s)) return true;
  const parts = s.split(/\s+\/\s+/);
  return parts.length === 2 && parts.every((part) => aliases.has(part));
}

export function isKnownResumeHeading(input: string): boolean {
  return exactOrBilingual(input, ALL);
}

export function isCompactResumeHeading(input: string): boolean {
  return exactOrBilingual(input, COMPACT);
}
