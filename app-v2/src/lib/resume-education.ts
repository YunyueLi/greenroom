import type { ResumeDoc } from "./resume-doc";

type ResumeEntry = ResumeDoc["sections"][number]["entries"][number];

const DEGREE_PREFIX = /^(Ph\.?D\.?|D\.?Phil\.?|M\.?B\.?A\.?|M\.?A\.?|M\.?S\.?|MSc|MPhil|MEng|MPA|MPP|LL\.?M\.?|B\.?A\.?|B\.?S\.?|BSc|BEng|BBA|LL\.?B\.?)(?=$|[\s,(/-])/i;
const compact = (value: string) => value.toLowerCase().replace(/[.\s]/g, "");

/** 只重排已有教育字段，不猜测或改写用户的学位。 */
export function educationDegreeFirstParts(entry: ResumeEntry): { degree: string; detail: string } {
  const degreeField = (entry.dept ?? "").trim();
  const majorField = (entry.role ?? "").trim();
  const inferredDegree = majorField.match(DEGREE_PREFIX)?.[1] ?? "";
  const degree = degreeField || inferredDegree;

  let detail = majorField || degreeField;
  if (degreeField && majorField && !compact(majorField).startsWith(compact(degreeField))) {
    detail = `${degreeField} in ${majorField}`;
  }
  const city = (entry.city ?? "").trim();
  if (city) detail = detail ? `${detail} / ${city}` : city;

  return { degree, detail };
}
