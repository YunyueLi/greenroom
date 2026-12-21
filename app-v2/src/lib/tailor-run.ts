import type { Opportunity } from "../data/types";
import {
  getTailored,
  getWorkspace,
  resolveTailorBaseArtifact,
  setTailored,
  type ResumeIdentity,
} from "../data/store";
import { openChatPanel } from "./run-in-chat";
import { getRun, startRun, type Run } from "./runs";
import { tailorLooksSane, tailorResume, type Tailored } from "./tailor";

type T = (key: string, vars?: Record<string, string | number>) => string;

export function tailorKey(oppId: string, sourceSetId?: string): string {
  return sourceSetId ? `tailor:${encodeURIComponent(sourceSetId)}:${oppId}` : `tailor:${oppId}`;
}

export interface TailorRunOptions {
  openPanel?: (open: boolean) => void;
  onSuccess?: (result: Tailored) => void;
  onError?: (error: unknown) => void;
  /** 调用瞬间的源文档身份；未传时在函数入口捕获一次。 */
  source?: ResumeIdentity | null;
  /** 调用瞬间的既有岗位版本号；null 表示当时还没有岗位版本。 */
  targetRevision?: number | null;
}

/** Run resume tailoring through the shared activity queue used by both UI and chat. */
export function startTailor(
  opportunity: Opportunity,
  _resume: string,
  t: T,
  options: TailorRunOptions = {}
): Run {
  const artifact = resolveTailorBaseArtifact(getWorkspace(), options.source?.id);
  const source = artifact ? { id: artifact.documentId, revision: artifact.revision } : null;
  const resume = artifact?.text ?? "";
  const key = tailorKey(opportunity.id, source?.id);
  const existing = getRun(key);
  if (existing?.phase === "running") return existing;

  if (options.openPanel) openChatPanel(options.openPanel);
  const targetRevision = options.targetRevision !== undefined
    ? options.targetRevision
    : getTailored(opportunity.id, undefined, source?.id)?.revision ?? null;
  const who = [opportunity.company, opportunity.role].filter(Boolean).join(" — ") || t("nav_opportunity");

  return startRun({
    key,
    kind: "tailor",
    title: t("run_tailor_title", { who }),
    oppId: opportunity.id,
    steps: [t("run_tailor_s1")],
    link: { kind: "studio", id: opportunity.id, label: who },
    job: async (ctl) => {
      try {
        if (!source || !resume.trim()) throw new Error(t("tool_tailor_no_resume"));
        const result = await tailorResume(opportunity, resume, ctl.signal);
        if (!tailorLooksSane(result, resume)) throw new Error(t("studio_tailor_thin"));
        if (!ctl.commit(() => setTailored(opportunity.id, result, source, resume, targetRevision))) {
          throw new Error(t("studio_source_changed_during_generation"));
        }
        ctl.commit(() => options.onSuccess?.(result));
        return t("run_tailor_done", { n: result.bullets.length });
      } catch (error) {
        if (!ctl.signal.aborted) options.onError?.(error);
        throw error;
      }
    },
  });
}
