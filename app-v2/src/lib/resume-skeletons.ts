import { kindOf } from "./resume-modules";
import { normalizeResumeCharacters } from "./resume-text";
import { parseResume, type DocSection, type ResumeDoc } from "./resume-doc";

export type ResumeSkeletonId = "student" | "professional" | "technical" | "research";
export type ResumeSkeletonLanguage = "zh" | "en";

export interface ResumeSkeleton {
  id: ResumeSkeletonId;
  sections: Record<ResumeSkeletonLanguage, readonly string[]>;
}

/**
 * 空白新建只放模块标题。姓名、公司、日期、数字和示例要点都不属于骨架。
 *
 * 中英文标题放在同一处，避免设置卡、初始稿和保存后的恢复各抄一份顺序。
 */
export const RESUME_SKELETONS: readonly ResumeSkeleton[] = [
  {
    id: "student",
    sections: {
      zh: ["个人总结", "教育经历", "项目经历", "校园经历", "技能及其他"],
      en: ["Summary", "Education", "Project Experience", "Campus Experience", "Skills & Other"],
    },
  },
  {
    id: "professional",
    sections: {
      zh: ["工作经历", "项目经历", "教育经历", "技能及其他"],
      en: ["Work Experience", "Project Experience", "Education", "Skills & Other"],
    },
  },
  {
    id: "technical",
    sections: {
      zh: ["专业技能", "工作经历", "开源项目／作品", "教育经历"],
      en: ["Technical Skills", "Work Experience", "Open Source & Portfolio", "Education"],
    },
  },
  {
    id: "research",
    sections: {
      zh: ["教育经历", "荣誉奖项", "研究经历", "项目经历", "活动经历", "语言及其他"],
      en: ["Education", "Honors & Awards", "Research Experience", "Project Experience", "Activities", "Languages & Other"],
    },
  },
] as const;

function emptySection(title: string): DocSection {
  return { title, entries: [], loose: [] };
}

/** 仅导入时补一个空项目模块，保留原始正文；编辑、重开和复制不重新加默认项。 */
export function prepareResumeImport(text: string, language: ResumeSkeletonLanguage): string {
  if (!text.trim() || parseResume(text).sections.some((section) => kindOf(section.title) === "project")) return text;
  return `${text.trimEnd()}\n\n${language === "en" ? "Project Experience" : "项目经历"}\n`;
}

export function createResumeSkeleton(id: ResumeSkeletonId, language: ResumeSkeletonLanguage): ResumeDoc {
  const skeleton = RESUME_SKELETONS.find((item) => item.id === id) ?? RESUME_SKELETONS[0];
  return {
    name: "",
    contacts: [],
    sections: skeleton.sections[language].map(emptySection),
  };
}

/**
 * 只识别“尚未填写”的完整空骨架。导入的英文简历或已经写过内容的草稿不能因为
 * 界面语言变化而被擅自改标题；只有这个安全子集可以跟随当前创建语言纠正。
 */
export function matchEmptyResumeSkeleton(
  doc: ResumeDoc
): { id: ResumeSkeletonId; language: ResumeSkeletonLanguage } | null {
  if (doc.name.trim() || doc.contacts.some((item) => item.trim())) return null;
  if (doc.sections.some((section) => section.entries.length || section.loose.some((item) => item.trim()))) return null;
  const titles = doc.sections.map((section) => section.title.trim());
  for (const skeleton of RESUME_SKELETONS) {
    for (const language of ["zh", "en"] as const) {
      const expected = skeleton.sections[language];
      if (titles.length === expected.length && titles.every((title, index) => title === expected[index])) {
        return { id: skeleton.id, language };
      }
    }
  }
  return null;
}

/** 空骨架的模块标题不能被工作区当成人名。 */
export function isResumeSkeletonTitle(value: string): boolean {
  const title = value.trim();
  return RESUME_SKELETONS.some((skeleton) =>
    (["zh", "en"] as const).some((language) => skeleton.sections[language].includes(title))
  );
}

/**
 * 主档是纯文本，骨架还包含词表之外的模块标题。这里按已存在的骨架标题接管：
 * 以骨架标题切段，再让原解析器处理每段里的真实内容。这样不用往主档塞隐藏标记，
 * 也不改 resume-doc.ts 的通用导入规则。
 */
export function parseResumeWithSkeleton(text: string): ResumeDoc {
  text = normalizeResumeCharacters(text);
  const lines = text.split(/\r?\n/);
  const at = (title: string) => lines.findIndex((line) => line.trim() === title);
  const matches = RESUME_SKELETONS.flatMap((skeleton) =>
    (["zh", "en"] as const).map((language) => {
      /* 项目模块允许删除，也兼容尚未默认带项目的旧骨架；只解析正文里存在的标题。 */
      const titles = skeleton.sections[language].filter((title) => kindOf(title) !== "project" || at(title) >= 0);
      const indices = titles.map(at);
      return { titles, indices, complete: indices.every((i) => i >= 0) };
    })
  )
    .filter((match) => match.complete)
    .sort((a, b) => b.titles.length - a.titles.length);

  const match = matches[0];
  if (!match) return parseResume(text);

  const cuts = match.titles
    .map((title, i) => ({ title, at: match.indices[i] }))
    .sort((a, b) => a.at - b.at);
  const preamble = parseResume(lines.slice(0, cuts[0].at).join("\n"));
  const sections: DocSection[] = [...preamble.sections];

  cuts.forEach((cut, i) => {
    const end = cuts[i + 1]?.at ?? lines.length;
    const body = lines.slice(cut.at + 1, end);
    /* 借已知标题拆条目，但仅项目类使用无日期项目恢复；不能把技能、总结等
       所有骨架模块都伪装成 PROJECTS。收尾仍还原用户自己的模块标题。 */
    const parsingTitle = kindOf(cut.title) === "project" ? "PROJECTS" : "EXPERIENCE";
    const parsed = parseResume([parsingTitle, ...body].join("\n"));
    const first = parsed.sections[0];
    sections.push(first ? { ...first, title: cut.title } : emptySection(cut.title));
    /* 用户在两块骨架之间另加了普通模块时，原解析器认出的后续小节照原顺序保留。 */
    if (parsed.sections.length > 1) sections.push(...parsed.sections.slice(1));
  });

  return { name: preamble.name, contacts: preamble.contacts, sections };
}
