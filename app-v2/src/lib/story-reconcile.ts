import type { Story, StoryImportDraft, StoryImportPlan, StorySource } from "../data/types";

const text = (value: string) =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
export function storyFingerprint(value: unknown): string {
  const source = JSON.stringify(value) ?? "undefined";
  let a = 0x811c9dc5,
    b = 0x9e3779b9;
  for (let i = 0; i < source.length; i++) {
    a = Math.imul(a ^ source.charCodeAt(i), 0x01000193);
    b = Math.imul(b ^ source.charCodeAt(i), 0x85ebca6b);
  }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}
export function storyOrg(value: string): string {
  // Preserve the full display name. Parenthetical aliases and team metadata are not employer identity.
  return text(value.split(/[|｜]/)[0].replace(/\([^)]*\)|（[^）]*）/g, ""));
}
export function storyDates(value: string): { key: string; start: number; end: number; ongoing: boolean } {
  const parts = [...value.matchAll(/(19\d{2}|20\d{2})(?:[./年-](\d{1,2}))?/g)].map(
    (m) => Number(m[1]) * 12 + (Number(m[2]) || 1),
  );
  const ongoing = /至今|现在|present|current|ongoing/i.test(value);
  return {
    key: parts.length ? parts.join(":") + (ongoing ? ":ongoing" : "") : text(value),
    start: parts[0] || 0,
    end: ongoing ? Infinity : parts.at(-1) || 0,
    ongoing,
  };
}
export function storyOrder(a: Story, b: Story): number {
  const x = storyDates(a.period),
    y = storyDates(b.period);
  return (
    Number(y.ongoing) - Number(x.ongoing) ||
    (Number.isFinite(y.end) ? y.end : y.start) - (Number.isFinite(x.end) ? x.end : x.start) ||
    y.start - x.start ||
    a.title.localeCompare(b.title)
  );
}
const unique = <T>(items: T[], key: (item: T) => string): T[] => [
  ...new Map(items.map((item) => [key(item), item])).values(),
];
const metricKey = (m: Story["metrics"][number]) => text(m.value + " " + m.label);
export function mergeStoryEvidence(existing: Story, candidate: Story): Story {
  return {
    ...existing,
    facts: unique([...existing.facts, ...candidate.facts], text),
    metrics: unique([...existing.metrics, ...candidate.metrics], metricKey),
    sources: unique(
      [...(existing.sources ?? []), ...(candidate.sources ?? [])],
      (s) => s.artifactId + storyFingerprint(s.excerpts),
    ),
    // Advice is not personal evidence. Never replace an existing user's interpretation during import.
    bestFor: existing.bestFor.length ? existing.bestFor : candidate.bestFor,
    tellAs: existing.tellAs || candidate.tellAs,
    avoid: existing.avoid || candidate.avoid,
    traps: existing.traps.length ? existing.traps : candidate.traps,
  };
}
export function planStory(candidate: Story, existing: Story[]): StoryImportPlan {
  const title = text(candidate.title),
    org = storyOrg(candidate.org),
    dates = storyDates(candidate.period);
  const facts = new Set(candidate.facts.map(text));
  let uncertain: Story | undefined;
  const matches: Story[] = [];
  for (const item of existing.filter((s) => !s.sample)) {
    const otherOrg = storyOrg(item.org),
      otherDates = storyDates(item.period);
    if (org && otherOrg && org !== otherOrg) continue;
    if (dates.start && otherDates.start && (dates.end < otherDates.start || otherDates.end < dates.start)) continue;
    const samePeriod = dates.key === otherDates.key;
    const sameTitle = title === text(item.title);
    const overlap = item.facts.filter((f) => text(f).length >= 16 && facts.has(text(f))).length;
    const strongEvidence =
      overlap > 0 && overlap / Math.max(1, Math.min(item.facts.length, candidate.facts.length)) >= 0.6;
    if ((sameTitle || strongEvidence) && samePeriod && (org === otherOrg || (!org && !otherOrg))) matches.push(item);
    else if (
      (sameTitle ||
        (org && org === otherOrg && (title.includes(text(item.title)) || text(item.title).includes(title))) ||
        strongEvidence) &&
      title &&
      text(item.title)
    )
      uncertain = item;
  }
  if (matches.length > 1)
    return { kind: "conflict", targetId: matches[0].id, signature: storyFingerprint(matches), reason: "ambiguous" };
  const match = matches[0];
  if (match) {
    const merged = mergeStoryEvidence(match, candidate);
    const changed = merged.facts.length !== match.facts.length || merged.metrics.length !== match.metrics.length;
    const conflictingMetric = candidate.metrics.some((m) =>
      match.metrics.some((e) => text(e.label) === text(m.label) && text(e.value) !== text(m.value)),
    );
    return {
      kind: conflictingMetric ? "conflict" : changed ? "update" : "existing",
      targetId: match.id,
      signature: storyFingerprint(match),
      reason: conflictingMetric ? "metrics" : undefined,
    };
  }
  if (uncertain)
    return { kind: "conflict", targetId: uncertain.id, signature: storyFingerprint(uncertain), reason: "identity" };
  return { kind: "new", signature: "new" };
}
export function knownStory(candidate: Story, existing: Story[]): boolean {
  return ["existing", "update"].includes(planStory(candidate, existing).kind);
}
export function sourceContains(source: string, value: string): boolean {
  // Evidence matching preserves signs, units and decimals; -35% must never match +35%.
  const compact = (s: string) => s.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
  const needle = compact(value);
  return needle.length > 0 && compact(source).includes(needle);
}
export function storyNeedsReview(story: Story, source: string): boolean {
  return (
    !story.facts.filter((f) => f.trim()).length ||
    story.facts.some((f) => !sourceContains(source, f)) ||
    story.metrics.some(
      (m) =>
        !sourceContains(source, m.value) ||
        !story.facts.some((f) => sourceContains(f, m.value) && sourceContains(f, m.label)) ||
        (!!m.source && !sourceContains(source, m.source)),
    ) ||
    !sourceContains(source, story.org) ||
    (!!story.period && !sourceContains(source, story.period))
  );
}
export function mergeStoryImports(local: StoryImportDraft[] = [], remote: StoryImportDraft[] = []): StoryImportDraft[] {
  const byId = new Map<string, StoryImportDraft>();
  for (const item of [...remote, ...local]) {
    if (
      !item ||
      typeof item.id !== "string" ||
      typeof item.updatedAt !== "string" ||
      typeof item.operationId !== "string" ||
      !item.source ||
      typeof item.source.text !== "string" ||
      !Array.isArray(item.candidates) ||
      !item.choices ||
      typeof item.choices !== "object"
    )
      continue;
    const prev = byId.get(item.id);
    if (!prev || item.updatedAt >= prev.updatedAt) byId.set(item.id, item);
  }
  return [...byId.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
export function storySource(source: StoryImportDraft["source"], facts: string[]): StorySource {
  return {
    artifactId: source.artifactId,
    documentId: source.documentId,
    revision: source.revision,
    label: source.label,
    excerpts: facts.filter((f) => sourceContains(source.text, f)),
  };
}
