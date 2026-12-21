/* ============================================================================
   网申里的简历事实
   ----------------------------------------------------------------------------
   网申最容易“看起来填了，实际填错”的地方，是重复经历。六段经历都叫公司名称、
   职位名称、开始时间；只把整份简历和整张表交给模型，它可能漏一段，也可能把第二段
   公司的职位写进第一段。

   这一层只做确定性工作：
   · 复用简历工作室已经使用的解析器，把工作、实习、项目、教育逐条拆成事实；
   · 按网页里的经历分组与字段顺序，把同一段的公司、岗位、时间、描述绑在一起；
   · 只有简历中确实存在的值才返回。缺失事实不猜，交给上层明确留给用户确认。

   它不点击网页、不提交申请，也不保存第三方页面内容。
   ============================================================================ */

import { parseResume } from "./resume-doc";
import { parseResumePeriod } from "./resume-date";
import { kindOf, type ModKind } from "./resume-modules";

export type ApplicationExperienceKind = "work" | "intern" | "project" | "education" | "campus" | "award" | "generic";

export interface ApplicationResumeFact {
  id: string;
  kind: ApplicationExperienceKind;
  section: string;
  order: number;
  organization: string;
  role: string;
  department: string;
  city: string;
  period: string;
  start: string;
  end: string;
  present: boolean;
  description: string;
}

export interface ApplicationFieldLike {
  n: number;
  role: string;
  name: string;
  group?: string;
  context?: string;
  inputType?: string;
  autocomplete?: string;
  value?: string;
  options?: string[];
  disabled?: boolean;
  readonly?: boolean;
  risk?: string;
}

export interface ApplicationFactAction {
  n: number;
  do: "fill" | "choose" | "check";
  value: string;
  on?: boolean;
  why: string;
  factId: string;
}

const KIND_MAP: Record<ModKind, ApplicationExperienceKind> = {
  work: "work",
  intern: "intern",
  project: "project",
  edu: "education",
  campus: "campus",
  award: "award",
  generic: "generic",
  extras: "generic",
  compact: "generic",
  skill: "generic",
  summary: "generic",
};

/** 直接从当前主档解析。条目顺序就是用户简历上的顺序，不按日期擅自重排。 */
export function applicationResumeFacts(text: string): ApplicationResumeFact[] {
  if (!text.trim()) return [];
  const doc = parseResume(text);
  const out: ApplicationResumeFact[] = [];
  let order = 0;
  for (let s = 0; s < doc.sections.length; s++) {
    const section = doc.sections[s];
    const kind = KIND_MAP[kindOf(section.title)];
    /* 技能、自述等散行不是经历，不能被“描述”输入框误吃。generic 只有真的解析出
       条目才保留，用户自定义的“开源与社区”之类仍可用于网申。 */
    if (["extras", "compact", "skill", "summary"].includes(kindOf(section.title))) continue;
    for (let e = 0; e < section.entries.length; e++) {
      const entry = section.entries[e];
      const period = parseResumePeriod(entry.meta || "");
      const description = entry.bullets.map((line) => line.trim()).filter(Boolean).join("\n");
      if (![entry.head, entry.role, entry.dept, entry.city, entry.meta, description].some((value) => String(value || "").trim())) continue;
      out.push({
        id: `${kind}:${s}:${e}`,
        kind,
        section: section.title.trim(),
        order: order++,
        organization: (entry.head || "").trim(),
        role: (entry.role || "").trim(),
        department: (entry.dept || "").trim(),
        city: (entry.city || "").trim(),
        period: (period.dateText || entry.meta || "").trim(),
        start: period.start,
        end: period.end,
        present: period.present,
        description,
      });
    }
  }
  return out;
}

/** 给模型看的也是结构化事实，不再让它从几千字正文里自己猜第几段对应第几组。 */
export function applicationResumeFactsBrief(facts: ApplicationResumeFact[]): string {
  return facts
    .map((fact, i) => {
      const lines = [
        `[经历 ${i + 1}｜${fact.kind}｜${fact.section}]`,
        fact.organization && `名称/公司/学校：${fact.organization}`,
        fact.role && `岗位/专业：${fact.role}`,
        fact.department && `部门/学位/团队：${fact.department}`,
        fact.city && `地点：${fact.city}`,
        fact.period && `时间：${fact.period}`,
        fact.description && `描述：\n${fact.description}`,
      ].filter(Boolean);
      return lines.join("\n");
    })
    .join("\n\n");
}

type FieldSlot =
  | "organization"
  | "role"
  | "department"
  | "city"
  | "period"
  | "start"
  | "startYear"
  | "startMonth"
  | "end"
  | "endYear"
  | "endMonth"
  | "present"
  | "employmentType"
  | "description";

type FieldMeaning = { slot: FieldSlot; kind?: ApplicationExperienceKind; primary?: boolean };

const clean = (value: unknown) => String(value ?? "").replace(/[*＊:：?？·・.,，、_\/\s()（）-]/g, "").toLowerCase();
const textOf = (field: ApplicationFieldLike) => clean(`${field.name} ${field.group || ""} ${field.context || ""} ${field.autocomplete || ""}`);
const contextOf = (field: ApplicationFieldLike) => clean(`${field.group || ""} ${field.context || ""}`);

function contextKind(field: ApplicationFieldLike): ApplicationExperienceKind | undefined {
  const text = contextOf(field);
  if (/实习|intern/.test(text)) return "intern";
  if (/教育|学历|学校|education|academic/.test(text)) return "education";
  if (/项目|project/.test(text)) return "project";
  if (/校园|社团|学生工作|leadership|extracurricular/.test(text)) return "campus";
  if (/获奖|奖项|荣誉|award|honou?r/.test(text)) return "award";
  if (/工作|任职|职业|employment|workexperience|professionalexperience/.test(text)) return "work";
  return undefined;
}

function fieldMeaning(field: ApplicationFieldLike): FieldMeaning | null {
  const text = textOf(field);
  const ctx = contextKind(field);
  /* 先认最窄的日期字段，再认宽泛的“时间”。 */
  const start = /开始|起始|入职|start|from/.test(text);
  const end = /结束|离职|截止|end|to/.test(text);
  const year = /年份|年度|year/.test(text);
  const month = /月份|month/.test(text);

  const compound = text.match(/(?:起止时间|日期范围|daterange|period).*?第?([1-4])(?:项|of)?4/);
  if (compound) {
    const slot = (["startYear", "startMonth", "endYear", "endMonth"] as const)[Number(compound[1]) - 1];
    return { slot, kind: ctx };
  }

  if (/公司名称|单位名称|雇主|工作单位|employer|companyname|organizationname|organisationname/.test(text)) {
    return { slot: "organization", kind: ctx === "intern" ? "intern" : ctx === "work" ? "work" : undefined, primary: true };
  }
  if (/学校名称|院校名称|毕业院校|schoolname|university|college|institution/.test(text)) {
    return { slot: "organization", kind: "education", primary: true };
  }
  if (/项目名称|projectname/.test(text)) return { slot: "organization", kind: "project", primary: true };
  if (/社团名称|组织名称|activityname/.test(text)) return { slot: "organization", kind: "campus", primary: true };
  if (/奖项名称|荣誉名称|awardname|honou?rname/.test(text)) return { slot: "organization", kind: "award", primary: true };

  if (/是否.*(至今|在职|当前)|目前.*(在职|就职)|current.*(role|job|position)|still.*(work|employ)|present/.test(text)) {
    return { slot: "present", kind: ctx };
  }
  if (/工作性质|任职性质|职位类型|用工类型|经历类型|employmenttype|jobtype|positiontype/.test(text)) {
    return { slot: "employmentType", kind: ctx };
  }
  if (start && year) return { slot: "startYear", kind: ctx };
  if (start && month) return { slot: "startMonth", kind: ctx };
  if (end && year) return { slot: "endYear", kind: ctx };
  if (end && month) return { slot: "endMonth", kind: ctx };
  if (start && /(日期|时间|年月|date|period)/.test(text)) return { slot: "start", kind: ctx };
  if (end && /(日期|时间|年月|date|period)/.test(text)) return { slot: "end", kind: ctx };
  if (/任职时间|工作时间|实习时间|项目时间|教育时间|在校时间|日期范围|daterange|employmentperiod|period/.test(text)) {
    return { slot: "period", kind: ctx };
  }

  if (/职位名称|岗位名称|职务名称|担任职位|任职岗位|jobtitle|positiontitle|roletitle|title/.test(text)) return { slot: "role", kind: ctx };
  if (/专业名称|所学专业|主修专业|major|fieldofstudy|discipline/.test(text)) return { slot: "role", kind: "education" };
  if (/学历|学位|degree|qualification/.test(text)) return { slot: "department", kind: "education" };
  if (/部门|事业部|团队|department|businessunit|team/.test(text)) return { slot: "department", kind: ctx };
  if (/工作地点|公司地点|项目地点|学校地点|所在城市|城市|地点|location|city/.test(text)) return { slot: "city", kind: ctx };
  if (/工作内容|工作描述|岗位职责|实习内容|项目描述|项目职责|项目成果|经历描述|主要职责|职责描述|成就|业绩|description|responsibilit|achievement|duties|summary/.test(text)) {
    return { slot: "description", kind: ctx };
  }
  return null;
}

function factsFor(kind: ApplicationExperienceKind | undefined, facts: ApplicationResumeFact[], hasSeparateIntern: boolean): ApplicationResumeFact[] {
  if (kind === "work") return hasSeparateIntern ? facts.filter((fact) => fact.kind === "work") : facts.filter((fact) => fact.kind === "work" || fact.kind === "intern");
  if (kind) return facts.filter((fact) => fact.kind === kind);
  return facts.filter((fact) => fact.kind === "work" || fact.kind === "intern");
}

function part(value: string, which: "year" | "month"): string {
  const hit = /^(\d{4})-(\d{2})$/.exec(value);
  return hit ? (which === "year" ? hit[1] : hit[2]) : "";
}

function rawValue(fact: ApplicationResumeFact, slot: FieldSlot): string | boolean {
  if (slot === "organization") return fact.organization;
  if (slot === "role") return fact.role;
  if (slot === "department") return fact.department;
  if (slot === "city") return fact.city;
  if (slot === "period") return fact.period;
  if (slot === "start") return fact.start;
  if (slot === "startYear") return part(fact.start, "year");
  if (slot === "startMonth") return part(fact.start, "month");
  if (slot === "end") return fact.end;
  if (slot === "endYear") return part(fact.end, "year");
  if (slot === "endMonth") return part(fact.end, "month");
  if (slot === "present") return fact.present;
  if (slot === "employmentType") return fact.kind === "intern" ? "实习" : "全职";
  return fact.description;
}

function degreeRank(value: string): number {
  const text = clean(value);
  if (/博士|phd|doctor/.test(text)) return 5;
  if (/硕士|master|msc|mba/.test(text)) return 4;
  if (/学士|本科|bachelor|bsc/.test(text)) return 3;
  if (/大专|专科|associate/.test(text)) return 2;
  if (/高中|highschool/.test(text)) return 1;
  return 0;
}

const MONTHS = [
  ["01", "1", "一月", "jan", "january"], ["02", "2", "二月", "feb", "february"],
  ["03", "3", "三月", "mar", "march"], ["04", "4", "四月", "apr", "april"],
  ["05", "5", "五月", "may"], ["06", "6", "六月", "jun", "june"],
  ["07", "7", "七月", "jul", "july"], ["08", "8", "八月", "aug", "august"],
  ["09", "9", "九月", "sep", "sept", "september"], ["10", "十月", "oct", "october"],
  ["11", "十一月", "nov", "november"], ["12", "十二月", "dec", "december"],
];

function optionValue(value: string, slot: FieldSlot, options: string[]): string {
  if (!options.length) return value;
  const exact = options.find((option) => clean(option) === clean(value));
  if (exact) return exact;
  if (slot === "startMonth" || slot === "endMonth") {
    const aliases = MONTHS[Number(value) - 1] ?? [];
    const month = options.find((option) => aliases.some((alias) => clean(option) === clean(alias) || clean(option).startsWith(clean(alias))));
    if (month) return month;
  }
  if (slot === "employmentType") {
    const aliases = value === "实习" ? ["实习", "intern", "internship"] : ["全职", "正式", "fulltime", "permanent"];
    const type = options.find((option) => aliases.some((alias) => clean(option) === clean(alias) || clean(option).includes(clean(alias))));
    if (type) return type;
  }
  if (slot === "department") {
    const degrees: Record<string, string[]> = {
      博士: ["博士", "phd", "doctor", "doctorate"],
      硕士: ["硕士", "master", "msc", "ma", "mba"],
      学士: ["学士", "本科", "bachelor", "bsc", "ba"],
      大专: ["大专", "专科", "associate"],
    };
    const aliases = degrees[value];
    const degree = aliases && options.find((option) => aliases.some((alias) => clean(option) === clean(alias) || clean(option).includes(clean(alias))));
    if (degree) return degree;
  }
  const contained = options.find((option) => clean(option).includes(clean(value)) || clean(value).includes(clean(option)));
  return contained || "";
}

/**
 * 把网页字段映到简历事实。主字段（公司/学校/项目名）给每一组定锚，后续岗位、时间、
 * 描述都沿用最近的同组锚点，因此六段同名经历不会互相串位。
 */
export function applicationFactActions(items: ApplicationFieldLike[], facts: ApplicationResumeFact[]): ApplicationFactAction[] {
  if (!facts.length) return [];
  const meanings = items.map((field) => fieldMeaning(field));
  const hasSeparateIntern = items.some((field) => contextKind(field) === "intern");
  const anchorNo = new Map<number, { kind?: ApplicationExperienceKind; index: number }>();
  const counts = new Map<string, number>();

  for (let i = 0; i < items.length; i++) {
    const meaning = meanings[i];
    if (!meaning?.primary) continue;
    const key = meaning.kind || "employment";
    const index = counts.get(key) ?? 0;
    counts.set(key, index + 1);
    anchorNo.set(i, { kind: meaning.kind, index });
  }

  const out: ApplicationFactAction[] = [];
  for (let i = 0; i < items.length; i++) {
    const field = items[i];
    const meaning = meanings[i];
    if (!meaning || field.value?.trim() || field.disabled || field.readonly || field.risk) continue;

    let anchor = anchorNo.get(i);
    if (!anchor) {
      /* 优先用前面的同组主字段；没有（少数表单把日期摆在公司前面）再用后面的。 */
      for (let p = i - 1; p >= 0; p--) {
        const hit = anchorNo.get(p);
        if (!hit) continue;
        /* 明确的教育/项目上下文不能借用工作经历锚点。 */
        if (meaning.kind && hit.kind && meaning.kind !== hit.kind) continue;
        anchor = hit;
        break;
      }
      if (!anchor) {
        for (let n = i + 1; n < items.length; n++) {
          const hit = anchorNo.get(n);
          if (!hit) continue;
          if (meaning.kind && hit.kind && meaning.kind !== hit.kind) continue;
          anchor = hit;
          break;
        }
      }
    }

    const kind = meaning.kind ?? anchor?.kind;
    const list = factsFor(kind, facts, hasSeparateIntern);
    /* 没有主字段时，同类字段按出现顺序对应经历；有主字段时整组共用它的序号。 */
    let index = anchor?.index;
    if (index === undefined) {
      const key = `${kind || "employment"}:${meaning.slot}`;
      index = counts.get(key) ?? 0;
      counts.set(key, index + 1);
    }
    let fact = list[index];
    /* “最高学历/最高学位”不是“简历第一段教育”的同义词，按学位等级取最高一段，
       避免用户把教育经历按时间正序排列时误填成学士。 */
    if (kind === "education" && /最高|highest/.test(textOf(field)) && list.length) {
      fact = [...list].sort((a, b) => degreeRank(b.department) - degreeRank(a.department) || a.order - b.order)[0];
      index = list.indexOf(fact);
    }
    if (!fact) continue;
    const raw = rawValue(fact, meaning.slot);
    if (typeof raw === "boolean") {
      if (!['check', 'radio', 'combo'].includes(field.role)) continue;
      const aliases = raw ? ["是", "yes", "true", "在职", "present"] : ["否", "no", "false", "离职", "ended"];
      const option = field.options?.find((candidate) => aliases.some((alias) => clean(candidate) === clean(alias) || clean(candidate).includes(clean(alias))));
      const value = option || (/^[\x00-\x7f\s]+$/.test(field.name) ? (raw ? "Yes" : "No") : raw ? "是" : "否");
      out.push({ n: field.n, do: field.role === "check" ? "check" : "choose", value, on: raw, why: `简历「${fact.section}」第 ${index + 1} 段`, factId: fact.id });
      continue;
    }
    let value = raw.trim();
    if (!value) continue;
    /* date 输入要求机器格式；只有年月时不能编造具体某一天。 */
    if (field.inputType === "date" && /^(start|end)$/.test(meaning.slot)) continue;
    if (field.inputType === "month" && /^(start|end)$/.test(meaning.slot)) value = raw;
    if ((field.role === "combo" || field.role === "radio") && field.options?.length) value = optionValue(value, meaning.slot, field.options);
    if (!value) continue;
    out.push({
      n: field.n,
      do: field.role === "combo" || field.role === "radio" ? "choose" : field.role === "check" ? "check" : "fill",
      value,
      why: `简历「${fact.section}」第 ${index + 1} 段`,
      factId: fact.id,
    });
  }
  return out;
}

function buttonKind(field: ApplicationFieldLike): ApplicationExperienceKind | undefined {
  const text = textOf(field);
  if (!/(添加|新增|继续添加|再加|add|another|new)/.test(text)) return undefined;
  if (/实习|intern/.test(text)) return "intern";
  if (/教育|学历|学校|education|school/.test(text)) return "education";
  if (/项目|project/.test(text)) return "project";
  if (/工作|任职|经历|employment|experience|employer/.test(text)) return "work";
  return undefined;
}

/** 页面只给一组经历、简历有多组时，确定性点击一次“新增经历”，下一轮重新观察。 */
export function applicationAddAction(items: ApplicationFieldLike[], facts: ApplicationResumeFact[]): { n: number; why: string } | null {
  const hasSeparateIntern = items.some((field) => contextKind(field) === "intern" || buttonKind(field) === "intern");
  for (const field of items) {
    if (!['button', 'link'].includes(field.role) || field.disabled || field.risk) continue;
    const kind = buttonKind(field);
    if (!kind) continue;
    const targets = factsFor(kind, facts, hasSeparateIntern);
    if (!targets.length) continue;
    const visible = items.filter((item) => {
      const meaning = fieldMeaning(item);
      if (!meaning?.primary) return false;
      if (kind === "work") return meaning.kind === "work" || (!meaning.kind && !hasSeparateIntern);
      return meaning.kind === kind;
    }).length;
    if (visible < targets.length) return { n: field.n, why: `简历有 ${targets.length} 段，页面目前只有 ${visible} 组` };
  }
  return null;
}
