import { parseResume, type ResumeDoc } from "./resume-doc";
import { serializeResume } from "./resume-serialize";

/** 用户主动合并两份独立文档。保留各自模块及顺序，不猜测条目对应关系。 */
export function mergeBilingual(lead: ResumeDoc, follow: ResumeDoc): ResumeDoc {
  return {
    name: [...new Set([lead.name.trim(), follow.name.trim()].filter(Boolean))].join(" "),
    contacts: [...new Set([...lead.contacts, ...follow.contacts])],
    sections: [...lead.sections, ...follow.sections],
  };
}

export function mergeBilingualText(leadText: string, followText: string): string {
  return serializeResume(mergeBilingual(parseResume(leadText), parseResume(followText)));
}
