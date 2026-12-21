/* ============================================================================
   院校事实标签
   ----------------------------------------------------------------------------
   这不是一份让用户手挑“985 / QS Top 20”的枚举。学校名只做规范别名的精确命中，
   命中后从这份带版本的数据派生事实；未知或有歧义时保持安静，不猜。

   数据版本（2026-08-30 核验）：
   · QS World University Rankings 2027，2026-06-18 发布：
     https://www.topuniversities.com/qs-top-uni-wur
   · 教育部“985工程”学校名单：
     https://www.moe.gov.cn/srcsite/A22/s7065/200612/t20061206_128833.html
   · 教育部“211工程”学校名单：
     https://www.moe.gov.cn/srcsite/A22/s7065/200512/t20051223_82762.html
   · 教育部第二轮“双一流”建设高校及建设学科名单（2022）：
     https://www.moe.gov.cn/srcsite/A22/s7065/202202/t20220211_598710.html

   名单是事实，不把整份 ROR 或教育部院校库塞进首屏 bundle。这里仅保留会产生标签
   的学校与常用别名；用户原文永远不被改写，registry 升版也不会改简历正文。
   ============================================================================ */

import type { ResumeLanguage } from "../data/types";

export const SCHOOL_TAG_REGISTRY = {
  version: "2026-08-30.1",
  qsEdition: 2027,
  qsPublishedAt: "2026-06-18",
  doubleFirstClassEdition: 2022,
} as const;

export type SchoolFact = "qs-2027-top-20" | "ivy" | "g5" | "c9" | "985" | "211" | "double-first-class";

export interface SchoolTag {
  key: SchoolFact;
  label: string;
  title: string;
}

export interface SchoolTagMatch {
  /** registry 内的稳定身份；显隐按它存，不按会变化的条目下标存。 */
  schoolId: string;
  canonicalName: string;
  tags: SchoolTag[];
}

type SchoolRecord = {
  id: string;
  canonicalName: string;
  aliases: Set<string>;
  facts: Set<SchoolFact>;
};

/** 归一化只去排版噪音，不做子串、拼音或编辑距离猜测。 */
export function normalizeSchoolName(value: string): string {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[\s\-—–_·・.,，。'"‘’“”]/g, "")
    .trim();
}

const CHINA_985 = [
  "北京大学", "中国人民大学", "清华大学", "北京航空航天大学", "北京理工大学", "中国农业大学", "北京师范大学", "中央民族大学",
  "南开大学", "天津大学", "大连理工大学", "东北大学", "吉林大学", "哈尔滨工业大学", "复旦大学", "同济大学", "上海交通大学",
  "华东师范大学", "南京大学", "东南大学", "浙江大学", "中国科学技术大学", "厦门大学", "山东大学", "中国海洋大学", "武汉大学",
  "华中科技大学", "湖南大学", "中南大学", "国防科学技术大学", "中山大学", "华南理工大学", "四川大学", "电子科技大学", "重庆大学",
  "西安交通大学", "西北工业大学", "西北农林科技大学", "兰州大学",
] as const;

const CHINA_211 = [
  "北京大学", "中国人民大学", "清华大学", "北京交通大学", "北京工业大学", "北京航空航天大学", "北京理工大学", "北京科技大学",
  "北京化工大学", "北京邮电大学", "中国农业大学", "北京林业大学", "北京中医药大学", "北京师范大学", "北京外国语大学", "中国传媒大学",
  "中央财经大学", "对外经济贸易大学", "北京体育大学", "中央音乐学院", "中央民族大学", "中国政法大学", "华北电力大学", "南开大学",
  "天津大学", "天津医科大学", "河北工业大学", "太原理工大学", "内蒙古大学", "辽宁大学", "大连理工大学", "东北大学", "大连海事大学",
  "吉林大学", "延边大学", "东北师范大学", "哈尔滨工业大学", "哈尔滨工程大学", "东北农业大学", "东北林业大学", "复旦大学", "同济大学",
  "上海交通大学", "华东理工大学", "东华大学", "华东师范大学", "上海外国语大学", "上海财经大学", "上海大学", "第二军医大学", "南京大学",
  "苏州大学", "东南大学", "南京航空航天大学", "南京理工大学", "中国矿业大学", "河海大学", "江南大学", "南京农业大学", "中国药科大学",
  "南京师范大学", "浙江大学", "安徽大学", "中国科学技术大学", "合肥工业大学", "厦门大学", "福州大学", "南昌大学", "山东大学",
  "中国海洋大学", "中国石油大学", "郑州大学", "武汉大学", "华中科技大学", "中国地质大学", "武汉理工大学", "华中农业大学", "华中师范大学",
  "中南财经政法大学", "湖南大学", "中南大学", "湖南师范大学", "国防科学技术大学", "中山大学", "暨南大学", "华南理工大学", "华南师范大学",
  "广西大学", "海南大学", "四川大学", "西南交通大学", "电子科技大学", "四川农业大学", "西南财经大学", "重庆大学", "西南大学", "贵州大学",
  "云南大学", "西藏大学", "西北大学", "西安交通大学", "西北工业大学", "西安电子科技大学", "长安大学", "西北农林科技大学", "陕西师范大学",
  "第四军医大学", "兰州大学", "青海大学", "宁夏大学", "新疆大学", "石河子大学",
  /* 历史名单按大学总名列出，现行简历通常写具体校区；两种都应命中同一事实。 */
  "中国矿业大学（北京）", "中国石油大学（北京）", "中国石油大学（华东）", "中国地质大学（北京）", "中国地质大学（武汉）",
  "国防科技大学", "海军军医大学", "空军军医大学",
] as const;

const DOUBLE_FIRST_CLASS_2022 = [
  "北京大学", "中国人民大学", "清华大学", "北京交通大学", "北京工业大学", "北京航空航天大学", "北京理工大学", "北京科技大学",
  "北京化工大学", "北京邮电大学", "中国农业大学", "北京林业大学", "北京协和医学院", "北京中医药大学", "北京师范大学", "首都师范大学",
  "北京外国语大学", "中国传媒大学", "中央财经大学", "对外经济贸易大学", "外交学院", "中国人民公安大学", "北京体育大学", "中央音乐学院",
  "中国音乐学院", "中央美术学院", "中央戏剧学院", "中央民族大学", "中国政法大学", "南开大学", "天津大学", "天津工业大学", "天津医科大学",
  "天津中医药大学", "华北电力大学", "河北工业大学", "山西大学", "太原理工大学", "内蒙古大学", "辽宁大学", "大连理工大学", "东北大学",
  "大连海事大学", "吉林大学", "延边大学", "东北师范大学", "哈尔滨工业大学", "哈尔滨工程大学", "东北农业大学", "东北林业大学", "复旦大学",
  "同济大学", "上海交通大学", "华东理工大学", "东华大学", "上海海洋大学", "上海中医药大学", "华东师范大学", "上海外国语大学",
  "上海财经大学", "上海体育学院", "上海音乐学院", "上海大学", "南京大学", "苏州大学", "东南大学", "南京航空航天大学", "南京理工大学",
  "中国矿业大学", "南京邮电大学", "河海大学", "江南大学", "南京林业大学", "南京信息工程大学", "南京农业大学", "南京医科大学",
  "南京中医药大学", "中国药科大学", "南京师范大学", "浙江大学", "中国美术学院", "安徽大学", "中国科学技术大学", "合肥工业大学",
  "厦门大学", "福州大学", "南昌大学", "山东大学", "中国海洋大学", "中国石油大学（华东）", "郑州大学", "河南大学", "武汉大学",
  "华中科技大学", "中国地质大学（武汉）", "武汉理工大学", "华中农业大学", "华中师范大学", "中南财经政法大学", "湘潭大学", "湖南大学",
  "中南大学", "湖南师范大学", "中山大学", "暨南大学", "华南理工大学", "华南农业大学", "广州医科大学", "广州中医药大学", "华南师范大学",
  "海南大学", "广西大学", "四川大学", "重庆大学", "西南交通大学", "电子科技大学", "西南石油大学", "成都理工大学", "四川农业大学",
  "成都中医药大学", "西南大学", "西南财经大学", "贵州大学", "云南大学", "西藏大学", "西北大学", "西安交通大学", "西北工业大学",
  "西安电子科技大学", "长安大学", "西北农林科技大学", "陕西师范大学", "兰州大学", "青海大学", "宁夏大学", "新疆大学", "石河子大学",
  "中国矿业大学（北京）", "中国石油大学（北京）", "中国地质大学（北京）", "宁波大学", "南方科技大学", "上海科技大学", "中国科学院大学",
  "国防科技大学", "海军军医大学", "空军军医大学",
] as const;

const C9 = ["北京大学", "清华大学", "复旦大学", "上海交通大学", "南京大学", "浙江大学", "中国科学技术大学", "哈尔滨工业大学", "西安交通大学"] as const;

const records = new Map<string, SchoolRecord>();
const aliasIndex = new Map<string, string>();

function idOf(name: string): string {
  return "school:" + normalizeSchoolName(name);
}

function ensure(name: string): SchoolRecord {
  const id = idOf(name);
  const existing = records.get(id);
  if (existing) return existing;
  const made: SchoolRecord = { id, canonicalName: name, aliases: new Set([name]), facts: new Set() };
  records.set(id, made);
  aliasIndex.set(normalizeSchoolName(name), id);
  return made;
}

function addFact(names: readonly string[], fact: SchoolFact) {
  for (const name of names) ensure(name).facts.add(fact);
}

function addAliases(canonical: string, aliases: readonly string[]) {
  const record = ensure(canonical);
  for (const alias of aliases) {
    const normalized = normalizeSchoolName(alias);
    const existingId = aliasIndex.get(normalized);
    if (existingId && existingId !== record.id) {
      /* 改名前后的正式名称可能已分别从两份官方名单建过记录。合并事实与全部别名，
         避免“国防科技大学”只拿到双一流、“国防科学技术大学”只拿到 985。 */
      const existing = records.get(existingId);
      if (existing) {
        existing.facts.forEach((fact) => record.facts.add(fact));
        existing.aliases.forEach((value) => {
          record.aliases.add(value);
          aliasIndex.set(normalizeSchoolName(value), record.id);
        });
        records.delete(existingId);
      }
    }
    record.aliases.add(alias);
    aliasIndex.set(normalized, record.id);
  }
}

addFact(CHINA_985, "985");
addFact(CHINA_211, "211");
addFact(DOUBLE_FIRST_CLASS_2022, "double-first-class");
addFact(C9, "c9");

/* 改名前后的正式名称与最常见简称。简称只收无歧义的，不收“人大”“华科”这类
   在不同地区可能指向不同学校的口语写法。 */
addAliases("中国科学技术大学", ["中国科技大学", "中科大", "University of Science and Technology of China", "USTC"]);
addAliases("国防科学技术大学", ["国防科技大学", "National University of Defense Technology", "NUDT"]);
addAliases("第二军医大学", ["海军军医大学", "Naval Medical University"]);
addAliases("第四军医大学", ["空军军医大学", "Air Force Medical University"]);

const IVY: ReadonlyArray<readonly [string, readonly string[]]> = [
  ["Harvard University", ["哈佛大学", "Harvard"]],
  ["Yale University", ["耶鲁大学", "Yale"]],
  ["Princeton University", ["普林斯顿大学", "Princeton"]],
  ["Columbia University", ["哥伦比亚大学", "Columbia"]],
  ["University of Pennsylvania", ["宾夕法尼亚大学", "Penn", "UPenn"]],
  ["Brown University", ["布朗大学", "Brown"]],
  ["Dartmouth College", ["达特茅斯学院", "Dartmouth"]],
  ["Cornell University", ["康奈尔大学", "Cornell"]],
];
for (const [name, aliases] of IVY) {
  ensure(name).facts.add("ivy");
  addAliases(name, aliases);
}

const G5: ReadonlyArray<readonly [string, readonly string[]]> = [
  ["University of Oxford", ["牛津大学", "Oxford University", "Oxford"]],
  ["University of Cambridge", ["剑桥大学", "Cambridge University", "Cambridge"]],
  ["Imperial College London", ["帝国理工学院", "Imperial College", "Imperial"]],
  ["University College London", ["伦敦大学学院", "UCL"]],
  ["London School of Economics and Political Science", ["伦敦政治经济学院", "London School of Economics", "LSE"]],
];
for (const [name, aliases] of G5) {
  ensure(name).facts.add("g5");
  addAliases(name, aliases);
}

/* QS 2027 的 Top 20 因并列实际有 21 所。排名事实只存这一届，文案必须带 2027，
   registry 升版时旧标签不会被误读成“永远 Top 20”。 */
const QS_TOP_20_2027: ReadonlyArray<readonly [string, readonly string[]]> = [
  ["Massachusetts Institute of Technology", ["Massachusetts Institute of Technology (MIT)", "MIT", "麻省理工学院"]],
  ["Imperial College London", []],
  ["Stanford University", ["Stanford", "斯坦福大学"]],
  ["University of Oxford", []],
  ["Harvard University", []],
  ["University of Cambridge", []],
  ["California Institute of Technology", ["California Institute of Technology (Caltech)", "Caltech", "加州理工学院"]],
  ["ETH Zurich", ["ETH Zürich", "Swiss Federal Institute of Technology Zurich", "苏黎世联邦理工学院"]],
  ["University College London", []],
  ["National University of Singapore", ["National University of Singapore (NUS)", "NUS", "新加坡国立大学"]],
  ["The University of Hong Kong", ["University of Hong Kong", "HKU", "香港大学"]],
  ["Nanyang Technological University, Singapore", ["Nanyang Technological University", "NTU Singapore", "NTU", "南洋理工大学", "新加坡南洋理工大学"]],
  ["北京大学", ["Peking University", "PKU"]],
  ["清华大学", ["Tsinghua University", "Tsinghua"]],
  ["University of Pennsylvania", []],
  ["Cornell University", []],
  ["Yale University", []],
  ["The Chinese University of Hong Kong", ["Chinese University of Hong Kong", "CUHK", "香港中文大学"]],
  ["UNSW Sydney", ["University of New South Wales", "The University of New South Wales", "UNSW", "新南威尔士大学"]],
  ["Johns Hopkins University", ["Johns Hopkins", "JHU", "约翰斯·霍普金斯大学", "约翰霍普金斯大学"]],
  ["University of California, Berkeley", ["UC Berkeley", "University of California Berkeley", "加州大学伯克利分校"]],
];
for (const [name, aliases] of QS_TOP_20_2027) {
  ensure(name).facts.add("qs-2027-top-20");
  addAliases(name, aliases);
}

const LABELS: Record<SchoolFact, { zh: string; en: string; titleZh: string; titleEn: string }> = {
  "qs-2027-top-20": {
    zh: "QS 2027 Top 20",
    en: "QS 2027 Top 20",
    titleZh: "QS 世界大学排名 2027 前 20",
    titleEn: "QS World University Rankings 2027 Top 20",
  },
  ivy: { zh: "常春藤", en: "Ivy League", titleZh: "常春藤盟校", titleEn: "Ivy League" },
  g5: { zh: "G5", en: "G5", titleZh: "英国 G5 高校", titleEn: "UK G5" },
  c9: { zh: "C9", en: "C9", titleZh: "九校联盟（C9）", titleEn: "C9 League" },
  "985": { zh: "985", en: "Project 985", titleZh: "教育部“985工程”学校名单", titleEn: "Project 985" },
  "211": { zh: "211", en: "Project 211", titleZh: "教育部“211工程”学校名单", titleEn: "Project 211" },
  "double-first-class": {
    zh: "双一流",
    en: "Double First-Class",
    titleZh: "第二轮“双一流”建设高校（2022）",
    titleEn: "Second-round Double First-Class university (2022)",
  },
};

/** 越靠前越值得占用纸面。最终最多两枚，不把一行学校名变成标签墙。 */
const PRIORITY: SchoolFact[] = ["qs-2027-top-20", "ivy", "g5", "c9", "985", "211", "double-first-class"];

function recommendedFacts(all: ReadonlySet<SchoolFact>): SchoolFact[] {
  const facts = new Set(all);
  /* 更具体的国内事实出现后，不重复印它蕴含的宽泛名单。C9 保留 985 候选：没有 QS
     时“C9 + 985”兼顾辨识度与招聘语境；有 QS 时两枚上限会自然留下 QS + C9。 */
  if (facts.has("985")) {
    facts.delete("211");
    facts.delete("double-first-class");
  } else if (facts.has("211")) {
    facts.delete("double-first-class");
  }
  return PRIORITY.filter((fact) => facts.has(fact)).slice(0, 2);
}

export function matchSchoolTags(name: string, language: ResumeLanguage = "zh"): SchoolTagMatch | null {
  const id = aliasIndex.get(normalizeSchoolName(name));
  if (!id) return null;
  const record = records.get(id);
  if (!record) return null;
  const tags = recommendedFacts(record.facts).map((key) => {
    const copy = LABELS[key];
    return {
      key,
      label: language === "en" ? copy.en : copy.zh,
      title: language === "en" ? copy.titleEn : copy.titleZh,
    };
  });
  return tags.length ? { schoolId: id, canonicalName: record.canonicalName, tags } : null;
}
