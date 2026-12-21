// Shared HTML cleaning, JD quality classification, and description formatter for CN job endpoints.
export const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";

function cleanJobText(v) {
  return String(v || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|li|div|h\d)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

/* 请求成功不等于岗位材料完整。这里把响应形状与正文质量拆开记录：无效字段绝不
   穿透到客户端；只有同时包含职责和要求、且长度足够的正文才算 complete。 */
function cnJobQuality(value) {
  const text = cleanJobText(value).replace(/\s+/g, " ").trim();
  if (!text) return "missing";
  const responsibilities = /岗位职责|工作职责|职位描述|工作内容|你将|responsibilit|what you(?:'|’)ll do|the role/i.test(text);
  const requirements = /任职要求|岗位要求|职位要求|资格要求|我们希望|requirement|qualification|what you bring|what we(?:'|’)re looking for/i.test(text);
  return text.length >= 180 && responsibilities && requirements ? "complete" : "partial";
}

function validCnJob(job) {
  if (!job || typeof job !== "object") return false;
  if (![job.id, job.company, job.role, job.url].every((value) => typeof value === "string" && value.trim())) return false;
  try {
    const url = new URL(job.url);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

function jobDesc(responsibilities, requirements) {
  const duty = cleanJobText(responsibilities);
  const requirement = cleanJobText(requirements);
  return [
    duty ? `岗位职责\n${duty}` : "",
    requirement ? `任职要求\n${requirement}` : "",
  ].filter(Boolean).join("\n\n");
}


class CnSourceError extends Error {
  constructor(status, detail = "") {
    super(detail || status);
    this.name = "CnSourceError";
    this.status = status;
    this.detail = detail;
  }
}

async function cnJson(url, init) {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 15_000);
  try {
    const r = await fetch(url, { ...(init || {}), signal: controller.signal });
    if (!r.ok) throw new CnSourceError("http-error", `HTTP ${r.status}`);
    try {
      return await r.json();
    } catch {
      throw new CnSourceError("parse-error", "invalid JSON");
    }
  } catch (error) {
    if (error instanceof CnSourceError) throw error;
    if (timedOut || error?.name === "AbortError") throw new CnSourceError("timeout");
    throw new CnSourceError("network-error");
  } finally {
    clearTimeout(timer);
  }
}

export { cleanJobText, cnJobQuality, validCnJob, jobDesc, CnSourceError, cnJson };
