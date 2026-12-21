import { validStoryCandidate, validStoryExtractionResult } from "../../../shared/story-extraction";
import { genJson } from "./gen";
import { ApiError, createHostedOperation, type HostedOperationRef } from "./api";
import type { Story, StoryImportDraft } from "../data/types";
import { secureRandomUuid } from "./secure-id";
import { planStory, storyFingerprint, storySource } from "./story-reconcile";
export { knownStory } from "./story-reconcile";

function normalize(raw: unknown): Story | null {
  if (!validStoryCandidate(raw)) return null;
  const x = raw;
  const arr = (key: string) => [...new Set(((x[key] ?? []) as string[]).map((v) => v.trim()).filter(Boolean))];
  if (arr("facts").some((f) => f.length > 4000) || arr("facts").length > 60) return null;
  const facts = arr("facts");
  if (!facts.length) return null;
  return {
    id: "story-" + storyFingerprint([x.title, x.org, x.period, [...facts].sort()]),
    title: (x.title as string).trim(),
    org: String(x.org ?? "").trim(),
    period: String(x.period ?? "").trim(),
    facts,
    metrics: (x.metrics ?? []) as Story["metrics"],
    bestFor: arr("bestFor"),
    tellAs: String(x.tellAs ?? "").trim(),
    avoid: String(x.avoid ?? "").trim(),
    traps: arr("traps"),
    risk: String(x.risk ?? "").trim() || undefined,
  };
}
export async function extractStoryCandidates(
  source: StoryImportDraft["source"],
  existing: Story[],
  signal?: AbortSignal,
  operation?: HostedOperationRef,
): Promise<{ stories: Story[]; rejected: number }> {
  if (source.text.length > 64_000) throw new ApiError("bad-reply", "这份材料过长，请先选择不超过 64000 字符的简历");
  const parts = [source.text];
  const ref = operation ?? createHostedOperation("stories-import");
  let rejected = 0;
  const stories: Story[] = [];
  for (let i = 0; i < parts.length; i++) {
    const op = ref;
    const response = await genJson<{ stories: unknown[] }>(
      "stories.extract",
      { brief: `简历材料（第 ${i + 1}/${parts.length} 段）：\n\n${parts[i]}` },
      {
        signal,
        timeoutMs: 120_000,
        operationId: op.operationId,
        userOperationId: ref.userOperationId,
        validate: validStoryExtractionResult,
      },
    );
    if (signal?.aborted) throw signal.reason;
    for (const raw of response.stories) {
      const s = normalize(raw);
      if (!s) {
        rejected++;
        continue;
      }
      s.sources = [storySource(source, s.facts)];
      // Dedupe within this response too. Preserve additional evidence for review, not a second record.
      const plan = planStory(s, stories);
      if (plan.kind === "existing") continue;
      if (plan.kind === "update") {
        const found = stories.find((v) => v.id === plan.targetId)!;
        found.facts = [...new Set([...found.facts, ...s.facts])];
        found.metrics = [...new Map([...found.metrics, ...s.metrics].map((m) => [m.value + m.label, m])).values()];
        found.sources = [storySource(source, found.facts)];
      } else if (!stories.some((v) => v.id === s.id)) stories.push(s);
    }
  }
  void existing; // Matching is repeated against the current library by both review and commit.
  return { stories, rejected };
}
/** Compatibility entry for existing tools/tests; new imports carry a fixed artifact identity. */
export async function extractStories(
  resume: string,
  existing: Story[],
  signal?: AbortSignal,
  operation?: HostedOperationRef,
): Promise<Story[]> {
  const source = {
    artifactId: `text:${storyFingerprint(resume)}`,
    documentId: "",
    revision: 0,
    label: "",
    excerpts: [],
    text: resume,
  };
  return (await extractStoryCandidates(source, existing, signal, operation)).stories;
}
export function blankStory(
  input: { title: string; org: string; period: string; facts: string[] },
  _existing: Story[],
): Story {
  return {
    id: "story-" + secureRandomUuid(),
    title: input.title.trim(),
    org: input.org.trim(),
    period: input.period.trim(),
    bestFor: [],
    facts: input.facts.map((f) => f.trim()).filter(Boolean),
    metrics: [],
    tellAs: "",
    avoid: "",
    traps: [],
  };
}
