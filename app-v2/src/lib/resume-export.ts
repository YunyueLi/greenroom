import {
  currentResumeArtifact,
  masterSheetKey,
  resolveResumeArtifact,
  resumeDocumentSheetKey,
  type ResumeArtifact,
  type ResumeArtifactRef,
  type Workspace,
} from "../data/store";
import type { ResumeLanguage, SheetStyle } from "../data/types";
import { parseResume, type ResumeDoc } from "./resume-doc";

export interface ResumeExportDraft {
  artifact: ResumeArtifact;
  doc: ResumeDoc;
  style: SheetStyle;
  hidden: Set<string>;
  hiddenSchoolTags: Set<string>;
  avatar: Workspace["avatar"] | null;
  language: ResumeLanguage;
}

const DEFAULT_STYLE: SheetStyle = { font: "serif", size: 10, lh: 1.38, pad: 16 };

/**
 * Return the exact document currently shown in the studio. Pending or rejected
 * suggestions never enter the exported file.
 */
export function buildResumeExport(
  workspace: Workspace,
  opportunityId: string | undefined,
  ref?: ResumeArtifactRef
): ResumeExportDraft | null {
  const artifact = ref ? resolveResumeArtifact(workspace, ref) : currentResumeArtifact(workspace);
  const resume = artifact?.text ?? "";
  if (!resume.trim()) return null;

  const current = (workspace.resumeSets ?? []).find((item) => item.id === artifact!.documentId);
  const doc = parseResume(resume);

  const key = resumeDocumentSheetKey(current?.id);
  const legacyKey = opportunityId ?? masterSheetKey(current?.id);
  return {
    artifact: artifact!,
    doc,
    style: workspace.sheetStyles?.[key] ?? workspace.sheetStyles?.[legacyKey] ?? workspace.sheetStyles?.master ?? DEFAULT_STYLE,
    hidden: new Set(workspace.hiddenEntries?.[key] ?? workspace.hiddenEntries?.[legacyKey] ?? workspace.hiddenEntries?.master ?? []),
    hiddenSchoolTags: new Set(workspace.hiddenSchoolTags?.[key] ?? workspace.hiddenSchoolTags?.[legacyKey] ?? workspace.hiddenSchoolTags?.master ?? []),
    avatar: workspace.avatar ?? null,
    language: artifact!.language,
  };
}
