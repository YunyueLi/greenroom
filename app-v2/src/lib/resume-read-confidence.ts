/* ============================================================================
   简历文件读取置信度
   ----------------------------------------------------------------------------
   “PDF 有文字层”不等于“结构可用”。表格履历、双栏、错乱的阅读顺序都可能抽出几千字，
   但姓名、经历和日期关系已经散掉。这里在本地只看结构信号，决定是否需要视觉解析；
   不上传文件，也不根据文件名猜内容。
   ============================================================================ */

import { parseResume } from "./resume-doc";
import { isResumeImage, isResumePdf, type ResumeRead } from "./resume-file";

export type ResumeReadIssue =
  | "image"
  | "unreadable"
  | "too-little-text"
  | "broken-glyphs"
  | "missing-header"
  | "lost-structure"
  | "loose-layout";

export interface ResumeReadAssessment {
  needsVision: boolean;
  confidence: "high" | "low";
  issues: ResumeReadIssue[];
}

export function assessResumeRead(file: File, read: ResumeRead): ResumeReadAssessment {
  if (isResumeImage(file)) return { needsVision: true, confidence: "low", issues: ["image"] };
  if (!isResumePdf(file)) return { needsVision: false, confidence: "high", issues: [] };
  if (!read.ok) {
    const needsVision = read.reason === "empty" || read.reason === "failed";
    return {
      needsVision,
      confidence: needsVision ? "low" : "high",
      issues: needsVision ? ["unreadable"] : [],
    };
  }

  const text = read.text.trim();
  const issues: ResumeReadIssue[] = [];
  if (text.length < 80) issues.push("too-little-text");
  const broken = (text.match(/[�\uFFFD]|[⺀-⿟]/g) ?? []).length;
  if (broken / Math.max(text.length, 1) > 0.015) issues.push("broken-glyphs");

  /* 长文字层仍可能只是表格单元格按错误顺序摊平。日期很多却没有经历，是最硬的
     结构失败信号；有联系方式和履历日期却没有姓名，也需要视觉页眉来恢复。 */
  const doc = parseResume(text);
  const entries = doc.sections.reduce((sum, section) => sum + section.entries.length, 0);
  const loose = doc.sections.reduce((sum, section) => sum + section.loose.length, 0);
  const lineCount = text.split(/\r?\n/).filter((line) => line.trim()).length;
  const dateHits = (text.match(/(?:19|20)\d{2}/g) ?? []).length;
  if (dateHits >= 3 && entries === 0) issues.push("lost-structure");
  if (!doc.name.trim() && dateHits >= 2 && (doc.contacts.length > 0 || lineCount >= 10)) {
    issues.push("missing-header");
  }
  if (dateHits >= 4 && loose >= 12 && loose > Math.max(8, entries * 4)) issues.push("loose-layout");

  const unique = [...new Set(issues)];
  return {
    needsVision: unique.length > 0,
    confidence: unique.length > 0 ? "low" : "high",
    issues: unique,
  };
}

export function needsResumeVision(file: File, read: ResumeRead): boolean {
  return assessResumeRead(file, read).needsVision;
}
