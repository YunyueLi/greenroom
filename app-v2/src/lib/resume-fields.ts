/* ============================================================================
   基本信息与求职意向：结构化的格子，落盘还是那份纯文本
   ----------------------------------------------------------------------------
   政治面貌、民族、籍贯、婚姻状况这些字段，第一轮被我当成「与胜任力无关的歧视
   入口」拒掉了。那是拿美国的合规框架套中文产品。事实是：政治面貌在国企、央企、
   公务员和事业单位的申请里是必填项，民族和籍贯是中国各类正式表格的标准字段。
   需求在岗位那一侧，不在我们的表单里；不给字段，他就得换一个工具做简历。

   关键判断：这些不是元数据，是简历正文。中文简历会把「政治面貌：中共党员」原样
   印在纸上。所以它们该待在主档纯文本里，而不是另开一份结构化存储——
   找岗位、判匹配、抽经历、模拟面试读的还是同一份文本，期望薪资和意向城市这些
   真信号顺带就被它们读到了。

   写进主档长这样（求职意向、基本信息两个标题都在 parseResume 的词表里，
   下面的行不带年份区间，落进 section.loose）：

       基本信息
       性别：男　民族：汉族　籍贯：浙江杭州
       政治面貌：中共党员　婚姻状况：未婚

       求职意向
       期望职位：产品经理　期望城市：杭州　期望薪资：25-35K

   拆装规则要确定性，否则往返一次就变形：

   · 一行按全角空格切成若干段。**每一段**都能认出「已知标签＋冒号」才按多格拆；
     否则看整行是不是一格；再否则整行原样留着不动（导入来的简历里什么都可能有，
     宁可不认，不能吃掉半行）。
   · 写回时值里的全角空格换成半角——它是分隔符，留在值里下一次就拆错位置。
     这是一次性归一，不会反复变化，验收里的幂等断言守着这一点。
   · 空值不写。一个格没填，纸上不占位、诊断里不提醒、主档里连那一行都没有。
   · 标签认中英两套，写回时用**读进来的那一个**，不替他改写已有的写法。
   ============================================================================ */
import type { ResumeDoc, DocSection } from "./resume-doc";
import { findLinks, mailtoAddress } from "./linkify";

export type FieldGroup = "basic" | "intent";

export interface FieldDef {
  key: string;
  group: FieldGroup;
  /** 写回主档时用的标签，中英各一。读的时候 alias 里那些也认 */
  zh: string;
  en: string;
  /** 别的常见写法，导入来的简历靠它认出来 */
  alias?: string[];
}

/**
 * 顺序就是界面上「加一格」那排的顺序，也是写回纸上的顺序。
 *
 * 年龄和出生年月分成两格而不是合成一格：合成一格的话标签只能取一个，
 * 填了生日的人纸上会印出「年龄：1998.03」。两格都默认不显示，多一格不占地方。
 */
export const FIELD_DEFS: FieldDef[] = [
  { key: "gender", group: "basic", zh: "性别", en: "Gender", alias: ["Sex"] },
  { key: "age", group: "basic", zh: "年龄", en: "Age" },
  { key: "birth", group: "basic", zh: "出生年月", en: "Date of birth", alias: ["出生日期", "生日", "Birthday", "DOB"] },
  { key: "political", group: "basic", zh: "政治面貌", en: "Political status", alias: ["Political affiliation"] },
  { key: "ethnicity", group: "basic", zh: "民族", en: "Ethnicity" },
  { key: "origin", group: "basic", zh: "籍贯", en: "Hometown", alias: ["户籍", "家乡", "Place of origin"] },
  { key: "marital", group: "basic", zh: "婚姻状况", en: "Marital status", alias: ["婚姻"] },
  { key: "height", group: "basic", zh: "身高", en: "Height" },
  { key: "weight", group: "basic", zh: "体重", en: "Weight" },
  { key: "zodiac", group: "basic", zh: "星座", en: "Zodiac", alias: ["Star sign"] },
  { key: "mbti", group: "basic", zh: "MBTI", en: "MBTI", alias: ["性格类型"] },
  { key: "role", group: "intent", zh: "期望职位", en: "Target role", alias: ["意向职位", "期望岗位", "目标岗位", "Desired position"] },
  { key: "city", group: "intent", zh: "期望城市", en: "Preferred city", alias: ["意向城市", "期望地点"] },
  { key: "salary", group: "intent", zh: "期望薪资", en: "Expected salary", alias: ["薪资要求", "期望薪酬", "Salary"] },
  { key: "status", group: "intent", zh: "当前状态", en: "Status", alias: ["求职状态", "目前状态", "Availability"] },
];

/** 两个小节的标题。写回时只用 zh / en 这两个，它们都在 parseResume 的词表里 */
export const GROUP_TITLES: Record<FieldGroup, { zh: string; en: string; alias: string[] }> = {
  basic: { zh: "基本信息", en: "Personal details", alias: ["个人信息", "个人资料", "其他信息", "Basics", "Personal information"] },
  intent: { zh: "求职意向", en: "Job target", alias: ["求职目标", "意向岗位", "Objective", "Career objective"] },
};

/** 一格的值加上它在主档里用的那个标签。标签留着，是为了不去改写他已有的写法 */
export interface FieldVal {
  value: string;
  /** 从主档里读到的标签原文。新加的格没有，写回时用当前语言的标准标签 */
  label?: string;
}

export type FieldMap = Record<string, FieldVal>;

/* ---- 抬头里的联系方式 --------------------------------------------------------
   主档仍然沿用 ResumeDoc.contacts:string[]。这一层只负责把常用项映成固定输入格，
   不改存储格式：旧稿没有动过时，原顺序、原标签和原字符都会照原样写回。

   每类只占一个固定格。同类出现第二项时不能覆盖第一项，也不能丢掉，所以和无法识别
   的内容一起进入「其他联系方式」。 */
export type ContactKey = "phone" | "email" | "city" | "site";

export interface ContactFields {
  phone: string;
  email: string;
  city: string;
  site: string;
  other: string[];
}

/** 成品抬头的两层联系方式。核心三项用于第一眼联系与定位；其余链接与
 *  导入稿中的自定义项降一层，不再和电话／邮箱／城市抢同一行。 */
export interface DisplayContactGroups {
  primary: string[];
  secondary: string[];
}

type ContactRecord = {
  kind: ContactKey | "other";
  raw: string;
  /** 去掉「电话：」这类显式标签后，固定输入格里显示的值 */
  value: string;
};

const CONTACT_KEYS: ContactKey[] = ["phone", "email", "city", "site"];
const CONTACT_LABEL: Record<ContactKey, RegExp> = {
  /* 导入稿里 `Tele:` 与 `Mail:` 很常见。旧规则只认 Tel/Telephone 和 E-mail，
     用户即使把两项移进固定输入框并成功保存，下一次解析也会把它们重新判回
     “其他联系方式”，看起来就像保存回退。这里把常见英文短写一次认全。 */
  phone: /^(?:电话|手机|联系电话|移动电话|tel(?:e|ephone)?\.?|phone|mobile(?:\s+phone)?|cell(?:phone)?)\s*[：:]\s*/i,
  email: /^(?:邮箱|电子邮箱|电子邮件|e-?mail|mail)\s*[：:]\s*/i,
  city: /^(?:现居城市|所在城市|城市|所在地|地址|location|city|address)\s*[：:]\s*/i,
  site: /^(?:个人网站|网站|主页|作品集|website|site|portfolio|homepage)\s*[：:]\s*/i,
};

const CONTACT_WRITE_LABEL: Record<ContactKey, string> = {
  phone: "电话",
  email: "邮箱",
  city: "现居城市",
  site: "个人网站",
};

/* 无标签的城市只能谨慎识别。简历抬头里常见的直辖市、省会和主要就业城市列在这里；
   带「市／地区／自治州」后缀的中文地名也认。职位、公司和一句自述都会留给兜底。 */
const CITY_NAMES = new Set(
  [
    "北京", "上海", "天津", "重庆", "香港", "澳门", "广州", "深圳", "杭州", "南京", "苏州", "成都",
    "武汉", "西安", "长沙", "郑州", "青岛", "厦门", "福州", "济南", "合肥", "昆明", "贵阳", "南宁",
    "海口", "三亚", "沈阳", "大连", "长春", "哈尔滨", "石家庄", "太原", "呼和浩特", "兰州", "西宁",
    "银川", "乌鲁木齐", "宁波", "无锡", "佛山", "东莞", "珠海", "温州", "嘉兴", "绍兴", "常州",
    "南昌", "泉州", "烟台", "威海", "徐州", "南通", "惠州", "中山", "shanghai", "beijing", "tianjin",
    "chongqing", "hong kong", "macau", "guangzhou", "shenzhen", "hangzhou", "nanjing", "suzhou", "chengdu",
    "wuhan", "xi'an", "xian", "changsha", "zhengzhou", "qingdao", "xiamen", "fuzhou", "jinan", "hefei", "remote",
    "kunming", "guiyang", "nanning", "haikou", "shenyang", "dalian", "changchun", "harbin", "ningbo",
  ].map((x) => x.toLowerCase())
);

function labelled(raw: string): { kind: ContactKey; value: string } | null {
  const s = raw.trim();
  for (const kind of CONTACT_KEYS) {
    const m = s.match(CONTACT_LABEL[kind]);
    if (m) return { kind, value: s.slice(m[0].length).trim() };
  }
  return null;
}

function looksLikeEmail(s: string): boolean {
  /* 联系方式字段只接收一整个邮箱地址。旧的宽松表达式会把
     `[邮箱](mailto:a@b.com)（仅工作日）` 从第一个 `[` 到最后一个 `）` 全吞成邮箱，
     造成预览能点、编辑框却装着一段 Markdown。域名按标签校验，说明文字留给兜底。 */
  return /^[^\s@()[\]<>，。；：！？]+@(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?\.)+[\p{L}]{2,63}$/u.test(s);
}

function looksLikePhone(s: string): boolean {
  const digits = s.match(/\d/g)?.length ?? 0;
  return digits >= 7 && digits <= 18 && /^[+\d\s()（）.\-—–]+(?:\s*(?:转|ext\.?)\s*\d+)?$/iu.test(s);
}

function looksLikeSite(s: string): boolean {
  return /^(?:https?:\/\/|www\.)\S+$/iu.test(s) || /^(?:[a-z0-9-]+\.)+[a-z]{2,}(?:[/:?#]\S*)?$/iu.test(s);
}

function markdownMailAddress(raw: string): string | null {
  const value = raw.trim();
  const links = findLinks(value);
  if (links.length !== 1 || links[0].start !== 0 || links[0].end !== value.length) return null;
  const href = links[0].href;
  if (!/^mailto:/i.test(href)) return null;
  const address = mailtoAddress(href);
  return address && looksLikeEmail(address) ? address : null;
}

/** 联系方式里的裸城市识别只有这一份取值表。主档解析姓名时也复用它，避免一边已
 *  认出 Remote／上海市，另一边仍把同一行当成姓名。 */
export function looksLikeContactCity(s: string): boolean {
  const low = s.trim().toLowerCase();
  if (!low) return false;
  if (/^[\p{Script=Han}]{2,8}(?:市|地区|盟|自治州)$/u.test(low)) return true;
  const parts = low.split(/[\s,，、·/]+/u).filter(Boolean);
  return parts.some((x) => CITY_NAMES.has(x)) || CITY_NAMES.has(low);
}

function contactKind(raw: string): { kind: ContactKey; value: string } | null {
  const withLabel = labelled(raw);
  if (withLabel) {
    if (!withLabel.value) return null;
    if (withLabel.kind === "email") {
      const address = markdownMailAddress(withLabel.value);
      if (address) return { kind: "email", value: address };
    }
    return withLabel;
  }
  const s = raw.trim();
  const markdownMail = markdownMailAddress(s);
  if (markdownMail) return { kind: "email", value: markdownMail };
  if (looksLikeEmail(s)) return { kind: "email", value: s };
  if (looksLikePhone(s)) return { kind: "phone", value: s };
  if (looksLikeSite(s)) return { kind: "site", value: s };
  if (looksLikeContactCity(s)) return { kind: "city", value: s };
  return null;
}

function contactRecords(contacts: string[]): ContactRecord[] {
  const seen = new Set<ContactKey>();
  return contacts.map((raw) => {
    const hit = contactKind(raw);
    if (!hit || seen.has(hit.kind)) return { kind: "other", raw, value: raw };
    seen.add(hit.kind);
    return { kind: hit.kind, raw, value: hit.value };
  });
}

/** 旧的自由联系方式映到四个常用格；其余内容逐项原样放进兜底。 */
export function readContactFields(contacts: string[]): ContactFields {
  const out: ContactFields = { phone: "", email: "", city: "", site: "", other: [] };
  for (const rec of contactRecords(contacts)) {
    if (rec.kind === "other") out.other.push(rec.raw);
    // 网站是可自由描述的链接；标签也是用户可编辑的正文，不能在输入框里藏掉。
    else out[rec.kind] = rec.kind === "site" ? rec.raw : rec.value;
  }
  return out;
}

/**
 * 成品抬头使用字段语义决定顺序，而不是 contacts 数组的写入顺序。
 *
 * 识别只决定分组，不决定标签是否显示。正文里写了“个人网站：”就保留，
 * 只写网址就只显示网址；A4、PDF 和 Word 共用这份原文，不能把用户文字当成表单说明删掉。
 * 自定义联系方式放在常用字段之后，并保持它们彼此的原顺序。
 */
export function displayContactGroups(contacts: string[]): DisplayContactGroups {
  const records = contactRecords(contacts);
  const typed = new Map<ContactKey, string>();
  const other: string[] = [];
  for (const rec of records) {
    if (rec.kind === "other") other.push(rec.raw.trim());
    else typed.set(rec.kind, rec.raw.trim());
  }
  return {
    primary: ["phone", "email", "city"].map((kind) => typed.get(kind as ContactKey) ?? "").filter(Boolean),
    secondary: [typed.get("site") ?? "", ...other].filter(Boolean),
  };
}

/** 保留原来的扁平读取接口，供纯文本与旧调用方使用；视觉渲染应读上面的分组。 */
export function displayContacts(contacts: string[]): string[] {
  const grouped = displayContactGroups(contacts);
  return [...grouped.primary, ...grouped.secondary];
}

const sameStrings = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * 固定联系方式允许用户输入词表之外的真实值，但写回后必须仍能确定性地回到原字段。
 * 例如用户把「上海」改成导入器不认识的新地名，直接写成裸文本会在下一次解析时
 * 掉进“其他联系方式”，表现为城市输入框回退。优先保留原标签；没有标签且裸值无法
 * 确定识别时，补一个规范标签。标签属于简历正文，不是隐藏元数据。
 */
function writeContactValue(kind: ContactKey, rawValue: string, originalRaw = ""): string {
  const value = rawValue.trim();
  const explicitlyLabelled = labelled(value);
  if (explicitlyLabelled?.kind === kind) return value;
  // 网站输入框展示原文，用户删掉标签后不能再从旧稿补回来。
  if (kind === "site" && contactKind(value)?.kind === "site") return value;
  const prefix = originalRaw.match(CONTACT_LABEL[kind])?.[0];
  if (prefix) return `${prefix}${value}`;
  if (contactKind(value)?.kind === kind) return value;
  return `${CONTACT_WRITE_LABEL[kind]}：${value}`;
}

/**
 * 把结构化输入写回现有 contacts 数组。
 *
 * 未改的固定格沿用原始字符串，所以「电话：…」这类旧标签不会凭空消失；未改的兜底
 * 也留在原位置。用户真正改过某一格时，只替换那一项。
 */
export function writeContactFields(source: string[], next: ContactFields): string[] {
  const prev = readContactFields(source);
  if (
    CONTACT_KEYS.every((k) => prev[k] === next[k]) &&
    sameStrings(prev.other, next.other)
  ) {
    return source;
  }

  const records = contactRecords(source);
  const otherSame = sameStrings(prev.other, next.other);
  const present = new Set<ContactKey>();
  const out: string[] = [];
  let otherInserted = false;

  for (const rec of records) {
    if (rec.kind === "other") {
      if (otherSame) out.push(rec.raw);
      else if (!otherInserted) {
        out.push(...next.other.map((x) => x.trim()).filter(Boolean));
        otherInserted = true;
      }
      continue;
    }
    present.add(rec.kind);
    const value = next[rec.kind].trim();
    if (!value) continue;
    out.push(value === prev[rec.kind] ? rec.raw : writeContactValue(rec.kind, value, rec.raw));
  }

  if (!otherSame && !otherInserted) out.push(...next.other.map((x) => x.trim()).filter(Boolean));
  for (const kind of CONTACT_KEYS) {
    const value = next[kind].trim();
    if (value && !present.has(kind)) out.push(writeContactValue(kind, value));
  }
  return out;
}

const IDEO_SPACE = "　";
const COLON = /[：:]/;

/** 认标签：中、英、别名都认，英文不分大小写，前后空白不算 */
function matchLabel(raw: string): FieldDef | null {
  const s = raw.trim();
  if (!s) return null;
  const low = s.toLowerCase();
  for (const d of FIELD_DEFS) {
    if (s === d.zh || low === d.en.toLowerCase()) return d;
    if (d.alias?.some((a) => s === a || low === a.toLowerCase())) return d;
  }
  return null;
}

/** 「标签：值」切一刀，认不出标签就返回 null */
function splitPair(seg: string): { def: FieldDef; label: string; value: string } | null {
  const at = seg.search(COLON);
  if (at <= 0) return null;
  const label = seg.slice(0, at);
  const def = matchLabel(label);
  if (!def) return null;
  return { def, label: label.trim(), value: seg.slice(at + 1).trim() };
}

/**
 * 一个小节的散行拆成「认出来的格」和「原样留着的行」。
 *
 * 三级判定，宁可不认也不吃掉半行：整行每一段都认得出才按多格拆，
 * 否则看整行是不是一格，再否则原样留着。
 */
export function parseFieldLines(loose: string[]): { fields: FieldMap; rest: string[] } {
  const fields: FieldMap = {};
  const rest: string[] = [];
  for (const line of loose) {
    const s = line.trim();
    if (!s) continue;
    const segs = s.split(IDEO_SPACE).filter((x) => x.trim());
    const pairs = segs.length > 1 ? segs.map(splitPair) : [];
    if (segs.length > 1 && pairs.every((p) => p !== null)) {
      for (const p of pairs) if (p && !fields[p.def.key]) fields[p.def.key] = { value: p.value, label: p.label };
      continue;
    }
    const one = splitPair(s);
    if (one && !fields[one.def.key]) {
      fields[one.def.key] = { value: one.value, label: one.label };
      continue;
    }
    rest.push(line);
  }
  return { fields, rest };
}

/** 一行最多几格。再多纸上那一行就顶到边了 */
const PER_LINE = 3;

/**
 * 格子写回散行。空值整格不写，一格都没有就返回空数组（调用方据此把小节删掉）。
 *
 * 值里的全角空格换成半角：它是格与格之间的分隔符，留在值里下一次就拆错位置。
 */
export function serializeFieldLines(fields: FieldMap, group: FieldGroup, lang: "zh" | "en"): string[] {
  const parts: string[] = [];
  for (const d of FIELD_DEFS) {
    if (d.group !== group) continue;
    const f = fields[d.key];
    const v = f?.value?.trim().split(IDEO_SPACE).join(" ").trim();
    if (!v) continue;
    parts.push(`${f?.label?.trim() || (lang === "zh" ? d.zh : d.en)}：${v}`);
  }
  const lines: string[] = [];
  for (let i = 0; i < parts.length; i += PER_LINE) lines.push(parts.slice(i, i + PER_LINE).join(IDEO_SPACE));
  return lines;
}

/** 这个小节归基本信息那一套管吗。排版稿据此决定要不要换一种印法 */
export function isFieldGroupTitle(title: string): boolean {
  return groupOf(title) !== null;
}

/** 这个小节是不是那两个里的一个 */
function groupOf(title: string): FieldGroup | null {
  const s = title.trim();
  if (!s) return null;
  const low = s.toLowerCase();
  for (const g of ["basic", "intent"] as FieldGroup[]) {
    const t = GROUP_TITLES[g];
    if (s === t.zh || low === t.en.toLowerCase()) return g;
    if (t.alias.some((a) => s === a || low === a.toLowerCase())) return g;
  }
  return null;
}

/** 主档是中文还是英文。姓名和小节标题里有汉字就算中文 */
export function docLang(doc: ResumeDoc): "zh" | "en" {
  const probe = doc.name + doc.sections.map((s) => s.title).join("");
  return /\p{Script=Han}/u.test(probe) ? "zh" : "en";
}

/**
 * 从主档里读出所有格子。
 *
 * 只读那两个小节，不去别的小节里翻——在别处认出「性别：男」再把它搬到基本信息，
 * 等于替他重排稿子。认不出的小节里那几行仍然是可编辑的散行，一个字没丢。
 */
export function readFields(doc: ResumeDoc): FieldMap {
  const out: FieldMap = {};
  for (const sec of doc.sections) {
    if (!groupOf(sec.title)) continue;
    const { fields } = parseFieldLines(sec.loose);
    for (const [k, v] of Object.entries(fields)) if (!out[k]) out[k] = v;
  }
  return out;
}

/** 新建的小节插在哪：基本信息紧跟抬头，求职意向排它后面 */
const GROUP_ORDER: FieldGroup[] = ["basic", "intent"];

/**
 * 把格子写回主档。
 *
 * 小节已经在就原地改（保留它的条目和认不出的散行）；一格都没填就把小节整个拿掉，
 * 免得纸上留一个空标题。都没有就按 GROUP_ORDER 插到最前面。
 */
export function writeFields(doc: ResumeDoc, fields: FieldMap, lang?: "zh" | "en"): ResumeDoc {
  const lg = lang ?? docLang(doc);
  let sections = doc.sections;
  for (const g of GROUP_ORDER) {
    const lines = serializeFieldLines(fields, g, lg);
    const at = sections.findIndex((s) => groupOf(s.title) === g);
    if (at < 0) {
      if (!lines.length) continue;
      /* 插在前面已有的那个组之后，两个组都没有就插到最顶上 */
      const before = GROUP_ORDER.slice(0, GROUP_ORDER.indexOf(g));
      let pos = 0;
      for (const b of before) {
        const bi = sections.findIndex((s) => groupOf(s.title) === b);
        if (bi >= 0) pos = Math.max(pos, bi + 1);
      }
      const sec: DocSection = { title: lg === "zh" ? GROUP_TITLES[g].zh : GROUP_TITLES[g].en, entries: [], loose: lines };
      sections = [...sections.slice(0, pos), sec, ...sections.slice(pos)];
      continue;
    }
    const cur = sections[at];
    const { rest } = parseFieldLines(cur.loose);
    if (!lines.length && !rest.length && !cur.entries.length) {
      sections = sections.filter((_, i) => i !== at);
      continue;
    }
    sections = sections.map((s, i) => (i === at ? { ...s, loose: [...lines, ...rest] } : s));
  }
  return sections === doc.sections ? doc : { ...doc, sections };
}
