/** Shared by the streaming result/settlement boundary and the browser parser. */
export function validStoryCandidate(raw: unknown): raw is Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const x = raw as Record<string, unknown>;
  if (typeof x.title !== "string" || !x.title.trim() || x.title.length > 240) return false;
  for (const key of ["org", "period", "tellAs", "avoid", "risk"])
    if (x[key] != null && (typeof x[key] !== "string" || (x[key] as string).length > 8000)) return false;
  for (const key of ["facts", "bestFor", "traps"])
    if (
      x[key] != null &&
      (!Array.isArray(x[key]) ||
        (x[key] as unknown[]).length > 60 ||
        (x[key] as unknown[]).some((v) => typeof v !== "string" || v.length > 4000))
    )
      return false;
  if (!Array.isArray(x.facts) || !x.facts.some((v) => typeof v === "string" && v.trim())) return false;
  if (
    x.metrics != null &&
    (!Array.isArray(x.metrics) ||
      x.metrics.length > 60 ||
      x.metrics.some(
        (m) =>
          !m ||
          typeof m !== "object" ||
          typeof m.value !== "string" ||
          typeof m.label !== "string" ||
          (m.source != null && typeof m.source !== "string"),
      ))
  )
    return false;
  return true;
}
export function validStoryExtractionResult(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const stories = (value as { stories?: unknown }).stories;
  return Array.isArray(stories) && stories.length <= 100 && (stories.length === 0 || stories.some(validStoryCandidate));
}
export function validStoryExtractionText(text: string): boolean {
  const raw = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  try {
    return validStoryExtractionResult(JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1)));
  } catch {
    return false;
  }
}
