export interface ChsiBrowserReportFields {
  report_type: "enrollment" | "qualification";
  institution: string;
  enrollment_month: string;
  graduation_month: string;
  status: string;
}

export type ChsiBrowserReportResult =
  | { ok: true; fields: ChsiBrowserReportFields }
  | { ok: false; reason: "challenge" | "invalid-page" | "unsupported-report" | "incomplete-report" };

interface BrowserPageText {
  url?: string;
  finalUrl?: string;
  text?: string;
  error?: string;
}

const ALL_LABELS = new Set([
  "学校名称", "院校名称", "院校", "毕业院校",
  "入学日期", "入学时间",
  "预计毕业日期", "预计毕业时间", "毕业日期", "毕业时间", "离校日期", "离校时间",
  "学籍状态", "在籍状态", "毕（结）业结论", "毕结业结论", "学历状态",
]);

function normalize(value: unknown): string {
  return String(value || "").normalize("NFKC").replace(/[\t\u00a0 ]+/g, " ").trim();
}

function labelKey(value: string): string {
  return normalize(value).replace(/[：:]$/, "").replace(/\s+/g, "");
}

function readField(lines: string[], labels: string[]): string {
  const wanted = new Set(labels.map(labelKey));
  for (let index = 0; index < lines.length; index += 1) {
    const line = normalize(lines[index]);
    const key = labelKey(line);
    if (wanted.has(key)) {
      for (let next = index + 1; next < Math.min(lines.length, index + 4); next += 1) {
        const value = normalize(lines[next]);
        if (!value) continue;
        if (ALL_LABELS.has(labelKey(value))) break;
        return value;
      }
    }
    for (const label of labels) {
      const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const match = new RegExp(`^${escaped}[\\s：:]+(.+)$`).exec(line);
      if (match?.[1]) return normalize(match[1]);
    }
  }
  return "";
}

function month(value: string): string {
  const match = /(20\d{2})[年\-/.](0?[1-9]|1[0-2])/.exec(value);
  return match ? `${match[1]}-${String(Number(match[2])).padStart(2, "0")}` : "";
}

function officialReportUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "www.chsi.com.cn" && url.pathname === "/xlcx/bg.do";
  } catch {
    return false;
  }
}

/**
 * 报告全文只在当前浏览器页面内短暂存在。本函数仅返回核验所需的五个字段；姓名、
 * 身份证号、照片、在线验证码和报告全文都不会发往 Greenroom 后台。
 */
export function parseChsiBrowserReport(page: BrowserPageText): ChsiBrowserReportResult {
  if (page.error || !officialReportUrl(String(page.finalUrl || page.url || ""))) {
    return { ok: false, reason: "invalid-page" };
  }
  const text = normalize(page.text);
  if (/安全验证|请输入验证码|滑动验证|访问过于频繁|verify you are human|captcha/i.test(text)) {
    return { ok: false, reason: "challenge" };
  }
  const reportType = text.includes("教育部学籍在线验证报告")
    ? "enrollment"
    : text.includes("教育部学历证书电子注册备案表") ? "qualification" : "";
  if (!reportType) return { ok: false, reason: "unsupported-report" };
  const lines = String(page.text || "").split(/\r?\n/).map(normalize).filter(Boolean);
  const institution = readField(lines, ["学校名称", "院校名称", "院校", "毕业院校"]);
  const enrollmentMonth = month(readField(lines, ["入学日期", "入学时间"]));
  const graduationMonth = month(readField(lines, [
    "预计毕业日期", "预计毕业时间", "毕业日期", "毕业时间", "离校日期", "离校时间",
  ]));
  const status = readField(lines, ["学籍状态", "在籍状态", "毕（结）业结论", "毕结业结论", "学历状态"]);
  if (!institution || !enrollmentMonth || !graduationMonth || !status) {
    return { ok: false, reason: "incomplete-report" };
  }
  return {
    ok: true,
    fields: {
      report_type: reportType,
      institution: institution.slice(0, 160),
      enrollment_month: enrollmentMonth,
      graduation_month: graduationMonth,
      status: status.slice(0, 48),
    },
  };
}
