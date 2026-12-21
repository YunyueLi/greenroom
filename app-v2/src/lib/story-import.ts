import type { StoryImportDraft } from "../data/types";
import {
  getWorkspace,
  currentResumeArtifact,
  resolveResumeArtifact,
  saveStoryImport,
  patchStoryImport,
  finishStoryImport,
} from "../data/store";
import { getSession } from "./auth";
import { ApiError, type HostedOperationRef } from "./api";
import { extractStoryCandidates } from "./stories";
import { storyFingerprint } from "./story-reconcile";
import { getChat, patchMsg, patchStep, addLink } from "../data/chat";

type T = (key: string, vars?: Record<string, string | number>) => string;
export function storyImportSource(documentId?: string): StoryImportDraft["source"] | null {
  const w = getWorkspace();
  const artifact = documentId ? resolveResumeArtifact(w, { documentId }) : currentResumeArtifact(w);
  if (!artifact?.text.trim()) return null;
  return {
    artifactId: artifact.artifactId,
    documentId: artifact.documentId,
    revision: artifact.revision,
    label: w.resumeSets?.find((s) => s.id === artifact.documentId)?.name || artifact.documentId,
    excerpts: [],
    text: artifact.text,
  };
}
export function reusableStoryImport(artifactId: string): StoryImportDraft | undefined {
  return getWorkspace().storyImports?.find(
    (d) =>
      d.source.artifactId === artifactId &&
      ((d.status === "review" && d.candidates.length > 0) || d.status === "running"),
  );
}
export async function prepareStoryImport(options: {
  source: StoryImportDraft["source"];
  operation: HostedOperationRef;
  signal: AbortSignal;
  commit: <R>(effect: () => R) => R;
  conversation?: StoryImportDraft["conversation"];
}): Promise<StoryImportDraft> {
  const { source, operation, signal, commit, conversation } = options;
  const owner = getSession()?.user_id;
  if (!owner) throw new ApiError("login", "请先登录");
  const id = "story-import-" + storyFingerprint([source.artifactId, operation.operationId]);
  const reusable = reusableStoryImport(source.artifactId);
  if (reusable?.status === "review") return reusable;
  if (reusable?.status === "running" && reusable.id !== id)
    throw new ApiError("operation-running", "已有提取任务正在运行");
  const draft: StoryImportDraft = {
    id,
    operationId: operation.operationId,
    source,
    candidates: [],
    choices: {},
    rejected: 0,
    updatedAt: new Date().toISOString(),
    status: "running",
    conversation,
  };
  commit(() => saveStoryImport(draft));
  try {
    const result = await extractStoryCandidates(source, getWorkspace().stories, signal, operation);
    if (getSession()?.user_id !== owner) throw new ApiError("login", "账号已变更");
    commit(() => finishStoryImport(id, result.stories, result.rejected));
    return getWorkspace().storyImports!.find((d) => d.id === id)!;
  } catch (error) {
    if (getSession()?.user_id === owner) {
      // This is the terminal state of the existing draft, not an allowed new business write.
      const current = getWorkspace().storyImports?.find((d) => d.id === id);
      if (current?.status === "running")
        patchStoryImport(id, {
          status: signal.aborted ? "canceled" : "failed",
          error: error instanceof ApiError ? error.kind : "generation",
        });
    }
    throw error;
  }
}
export function storyImportSummary(draft: StoryImportDraft, t: T): string {
  const receipt = draft.receipt;
  if (receipt?.undone) return t("story_import_undone");
  if (draft.status === "applied" && receipt)
    return t("story_import_applied", { n: receipt.created.length, u: receipt.updated.length, s: receipt.skipped });
  return t("story_import_ready", { n: draft.candidates.length, name: draft.source.label });
}
export function publishStoryImportReceipt(draft: StoryImportDraft, t: T): void {
  if (!draft.conversation) return;
  const summary = storyImportSummary(draft, t);
  const { threadId, msgId, callId } = draft.conversation;
  if (callId) {
    // A tool shares its parent reply with other work. Never replace that reply's text.
    const msg = getChat()
      .threads.find((thread) => thread.id === threadId)
      ?.msgs.find((item) => item.id === msgId);
    const index = msg?.steps?.findIndex((step) => step.callId === callId) ?? -1;
    if (index >= 0) patchStep(threadId, msgId, index, { detail: summary });
  } else patchMsg(threadId, msgId, { text: summary });
  addLink(draft.conversation.threadId, draft.conversation.msgId, {
    kind: "screen",
    id: `/app/stories?import=${encodeURIComponent(draft.id)}`,
    label: t("story_import_view"),
    sub: summary,
  });
}
