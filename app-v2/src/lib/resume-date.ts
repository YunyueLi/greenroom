/* ============================================================================
   简历年月区间
   ----------------------------------------------------------------------------
   主档仍然是纯文本，所以时间选择器不能把数据另存成一份对象；它只负责从 meta 中
   找出日期片段、交给结构化控件编辑，再按原简历的日期家族写回。日期前后的旧说明
   原样保留，无法识别的旧内容也不会因为选了时间而丢失。
   ============================================================================ */

export type ResumeDateFamily = "2023年4月" | "2023.04" | "2023-04" | "2023/04" | "Apr 2023";

export interface ResumePeriod {
  start: string;
  end: string;
  present: boolean;
  dateText: string;
  hasDate: boolean;
  isRange: boolean;
  before: string;
  after: string;
  matchStart: number;
  matchEnd: number;
}

const YEAR = "(?:19|20)\\d{2}";
/* 两位月份必须先匹配；否则 10 会被拆成 1 + 旧 Safari 尾零。 */
const MONTH_NUM = "(?:1[0-2]|0?[1-9])";
/* 旧的 Safari 月份控件曾把六月写成 060；只吞掉合法两位月份后的单个尾零。 */
const MONTH_WITH_LEGACY_ZERO = `${MONTH_NUM}(?:0(?!\\d))?`;
const DAY_NUM = "(?:0?[1-9]|[12]\\d|3[01])";
const MONTH_WORD = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?";
const DATE = `(?:${MONTH_WORD}\\s+${YEAR}|${YEAR}(?:\\s*(?:[./\\-]\\s*${MONTH_WITH_LEGACY_ZERO}(?:\\s*[./\\-]\\s*${DAY_NUM})?|年\\s*${MONTH_NUM}\\s*月(?:\\s*${DAY_NUM}\\s*日)?))?)`;
const PRESENT = "(?:至今|现在|present|now)";
const RANGE_RE = new RegExp(
  `(${DATE})\\s*(?:(?:[—–~\\-－]|至|到|to)\\s*(${DATE}|${PRESENT})|(${PRESENT}))`,
  "i"
);
const SINGLE_RE = new RegExp(DATE, "i");
const EN_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function inputMonth(raw: string): string {
  const s = raw.trim();
  const en = s.match(/^([a-z]{3})[a-z]*\.?\s+((?:19|20)\d{2})$/i);
  if (en) {
    const month = EN_MONTHS.findIndex((x) => x.toLowerCase() === en[1].toLowerCase());
    return month < 0 ? "" : `${en[2]}-${String(month + 1).padStart(2, "0")}`;
  }
  const cjk = s.match(/^((?:19|20)\d{2})\s*年\s*(\d{1,2})\s*月(?:\s*\d{1,2}\s*日)?$/);
  if (cjk) return `${cjk[1]}-${String(Number(cjk[2])).padStart(2, "0")}`;
  const num = s.match(/^((?:19|20)\d{2})\s*[./\-]\s*(1[0-2]|0?[1-9])(?:0)?(?:\s*[./\-]\s*\d{1,2})?$/);
  if (num) return `${num[1]}-${String(Number(num[2])).padStart(2, "0")}`;
  /* 只有年份时不擅自补一月。弹层仍显示原文，用户真正选过月份后才会写回。 */
  return "";
}

export function parseResumePeriod(meta: string): ResumePeriod {
  const range = meta.match(RANGE_RE);
  const single = range ?? meta.match(SINGLE_RE);
  if (!single || single.index === undefined) {
    return {
      start: "",
      end: "",
      present: false,
      dateText: "",
      hasDate: false,
      isRange: false,
      before: "",
      after: meta,
      matchStart: -1,
      matchEnd: -1,
    };
  }
  const isRange = !!range;
  const second = isRange ? range?.[2] ?? range?.[3] ?? "" : "";
  const present = /^(至今|现在|present|now)$/i.test(second.trim());
  const startAt = single.index;
  const endAt = startAt + single[0].length;
  return {
    start: inputMonth(isRange ? range?.[1] ?? "" : single[0]),
    end: present ? "" : inputMonth(second),
    present,
    dateText: single[0].trim(),
    hasDate: true,
    isRange,
    before: meta.slice(0, startAt),
    after: meta.slice(endAt),
    matchStart: startAt,
    matchEnd: endAt,
  };
}

export function formatResumeMonth(value: string, family: ResumeDateFamily): string {
  const hit = value.match(/^((?:19|20)\d{2})-(0[1-9]|1[0-2])$/);
  if (!hit) return "";
  const year = hit[1];
  const month = Number(hit[2]);
  const padded = hit[2];
  if (family === "2023年4月") return `${year}年${month}月`;
  if (family === "2023-04") return `${year}-${padded}`;
  if (family === "2023/04") return `${year}/${padded}`;
  if (family === "Apr 2023") return `${EN_MONTHS[month - 1]} ${year}`;
  return `${year}.${padded}`;
}

export function formatResumePeriod(
  value: Pick<ResumePeriod, "start" | "end" | "present">,
  family: ResumeDateFamily,
  resumeLang: "zh" | "en",
  range: boolean
): string {
  const start = formatResumeMonth(value.start, family);
  if (!start) return "";
  if (!range) return start;
  const end = value.present ? (resumeLang === "en" ? "Present" : "至今") : formatResumeMonth(value.end, family);
  return end ? `${start} – ${end}` : "";
}

function trimOrphanedDivider(value: string): string {
  return value
    .replace(/^[\s,，、|｜:：·\-－—–]+/, "")
    .replace(/[\s,，、|｜:：·\-－—–]+$/, "")
    .trim();
}

/** 只替换日期命中的那一段；日期之外的旧文字一个字不删。 */
export function replaceResumePeriod(meta: string, dateText: string): string {
  const parsed = parseResumePeriod(meta);
  if (parsed.hasDate) {
    const joined = meta.slice(0, parsed.matchStart) + dateText + meta.slice(parsed.matchEnd);
    return dateText ? joined.trim() : trimOrphanedDivider(joined);
  }
  if (!dateText) return meta;
  const note = meta.trim();
  return note ? `${dateText}（${note}）` : dateText;
}

export function validResumePeriod(start: string, end: string, present: boolean, range: boolean): boolean {
  if (!/^\d{4}-\d{2}$/.test(start)) return false;
  if (!range) return true;
  if (present) return true;
  return /^\d{4}-\d{2}$/.test(end) && end >= start;
}
