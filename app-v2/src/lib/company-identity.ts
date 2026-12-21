/* ============================================================================
   公司身份归一
   ----------------------------------------------------------------------------
   公司名、品牌名、母公司和图标域名是四件事。以前 company-logo.ts 把它们压成一张
   「名字 -> 域名」表，所以只能解决取图，解决不了「微信其实属于腾讯」这类组织关系。

   这一层只做有证据的确定性归一：
   1. 产品／品牌别名按 PARENT_BY_NAME 归到规范雇主；
   2. 法务后缀、空格、大小写只作为同一名字的宽松匹配；
   3. 官方招聘网址能补足公司身份，招聘平台网址绝不能冒充雇主；
   4. 没有把握就保留原名、不给假 Logo。

   它是纯函数模块，数据层、搜岗、Logo 和回归脚本共用，不能再各写一套。
   ============================================================================ */

import { BY_NAME, PARENT_BY_NAME } from "./company-domains";

/** 招聘页地址里那些和公司无关的前缀，剥掉才是主域名。 */
const SUBS = /^(careers?|jobs?|hr|talent|zhaopin|recruit|apply|boards|job|www|m|about|campus|joinus)\./i;

/** 招聘系统、招聘板和聚合站。它们是信息来源，不是招聘方。 */
const NOT_A_COMPANY = new Set([
  "greenhouse.io", "lever.co", "ashbyhq.com", "smartrecruiters.com", "recruitee.com",
  "workday.com", "myworkdayjobs.com", "taleo.net", "icims.com", "jobvite.com",
  "bamboohr.com", "workable.com", "breezy.hr", "personio.de", "teamtailor.com",
  "linkedin.com", "indeed.com", "glassdoor.com", "monster.com", "ziprecruiter.com",
  "remotive.com", "jobicy.com", "remoteok.com", "themuse.com", "arbeitnow.com",
  "weworkremotely.com", "ycombinator.com", "wellfound.com", "angel.co",
  "zhipin.com", "lagou.com", "liepin.com", "zhaopin.com", "51job.com", "job5156.com",
  "dajie.com", "jobcn.com", "chinahr.com",
  "mokahr.com", "feishu.cn", "larksuite.com", "zhiye.com", "dayee.com", "beisen.com", "nowcoder.com", "shixiseng.com",
]);

/** 二级公共后缀，剥主域名时不能只留最后两段。 */
const PUBLIC_2 = /\.(com|net|org|gov|edu|co)\.[a-z]{2}$/i;

export function mainCompanyDomain(host: string): string {
  const h = host.toLowerCase().replace(/^https?:\/\//, "").split("/")[0].replace(/:\d+$/, "");
  const bare = h.replace(SUBS, "");
  const parts = bare.split(".");
  const keep = PUBLIC_2.test(bare) ? 3 : 2;
  return parts.length <= keep ? bare : parts.slice(-keep).join(".");
}

const HAN = /[㐀-鿿]/u;

// 地区是名称结构数据，不是公司别名；仅在完整法务名称中识别。
const REGIONS = "北京 上海 天津 重庆 香港 澳门 广州 深圳 杭州 南京 苏州 成都 武汉 西安 长沙 郑州 青岛 厦门 福州 济南 合肥 昆明 贵阳 南宁 海口 三亚 沈阳 大连 长春 哈尔滨 石家庄 太原 呼和浩特 兰州 西宁 银川 乌鲁木齐 宁波 无锡 佛山 东莞 珠海 温州 嘉兴 绍兴 常州 南昌 泉州 烟台 威海 徐州 南通 惠州 中山 拉萨 河北 山西 辽宁 吉林 黑龙江 江苏 浙江 安徽 福建 江西 山东 河南 湖北 湖南 广东 海南 四川 贵州 云南 陕西 甘肃 青海 台湾 内蒙古 广西 宁夏 新疆 西藏".split(" ");
const REGION = new RegExp(`^(?:${REGIONS.sort((a, b) => b.length - a.length).join("|")})(?:省|市|壮族自治区|回族自治区|维吾尔自治区|自治区|特别行政区)?`);
const ZH_LEGAL = /(股份有限公司|有限责任公司|有限公司|公司)$/u;
const ZH_QUALIFIER = /(信息技术|网络技术|人工智能|计算机|科技|技术|网络|控股|集团|系统|研究|基础)$/u;
const EN_LEGAL = /(?:^|[\s,.]+)(?:incorporated|corporation|limited|holdings|technologies|technology|group|corp|inc|ltd|llc|plc|gmbh|co)\.?$/i;
const compact = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[\s.,·・&'’"“”()（）\-_/]+/g, "");

/** 比对用结构键：法务后缀与地区可剥离，品牌内部的字和英文词尾不能截断。 */
export function normalizeCompanyKey(source: string): string {
  let name = source.normalize("NFKC").trim();
  const legal = ZH_LEGAL.test(name);
  name = name.replace(ZH_LEGAL, "");
  // 「品牌（地区）有限公司」与「地区品牌有限公司」使用同一种地区语法。
  if (legal) {
    name = name.replace(/\(([^()]+)\)/g, (whole, region: string) =>
      region.replace(REGION, "") === "" ? "" : whole);
  }
  for (;;) {
    const next = name.replace(ZH_LEGAL, "").replace(ZH_QUALIFIER, "").replace(EN_LEGAL, "").trim();
    if (!next || next === name) break;
    name = next;
  }
  return compact(name);
}

function domainFromUrl(url?: string): string {
  if (!url) return "";
  try {
    const domain = mainCompanyDomain(new URL(url).hostname);
    return domain && !NOT_A_COMPANY.has(domain) ? domain : "";
  } catch {
    return "";
  }
}

/** 官方域名可作为第二条身份依据；中英文按原输入保持一致。 */
const PARENT_BY_DOMAIN: Record<string, { zh: string; en: string }> = {
  "tencent.com": { zh: "腾讯", en: "Tencent" },
  "alibaba.com": { zh: "阿里巴巴", en: "Alibaba" },
  "bytedance.com": { zh: "字节跳动", en: "ByteDance" },
  "baidu.com": { zh: "百度", en: "Baidu" },
  "163.com": { zh: "网易", en: "NetEase" },
  "meituan.com": { zh: "美团", en: "Meituan" },
  "jd.com": { zh: "京东", en: "JD.com" },
  "pinduoduo.com": { zh: "拼多多", en: "PDD" },
  "mi.com": { zh: "小米", en: "Xiaomi" },
  "huawei.com": { zh: "华为", en: "Huawei" },
  "kuaishou.com": { zh: "快手", en: "Kuaishou" },
  "antgroup.com": { zh: "蚂蚁集团", en: "Ant Group" },
  "ctrip.com": { zh: "携程", en: "Ctrip" },
  "wps.cn": { zh: "金山办公", en: "Kingsoft Office" },
  "moonshot.cn": { zh: "月之暗面", en: "Moonshot AI" },
  "zhipuai.cn": { zh: "智谱", en: "Zhipu AI" },
  "deepseek.com": { zh: "深度求索", en: "DeepSeek" },
  "minimax.io": { zh: "MiniMax", en: "MiniMax" },
  "openai.com": { zh: "OpenAI", en: "OpenAI" },
  "anthropic.com": { zh: "Anthropic", en: "Anthropic" },
  "google.com": { zh: "Google", en: "Google" },
  "amazon.com": { zh: "Amazon", en: "Amazon" },
  "meta.com": { zh: "Meta", en: "Meta" },
  "microsoft.com": { zh: "Microsoft", en: "Microsoft" },
};

type NamedIdentity = { name: string; domain: string };
const EXACT = new Map<string, NamedIdentity>();
for (const [alias, domain] of Object.entries(BY_NAME)) {
  const official = PARENT_BY_DOMAIN[domain];
  const canonical = official && (HAN.test(alias) ? official.zh : official.en);
  const name = PARENT_BY_NAME[alias] ||
    (canonical && normalizeCompanyKey(alias) === normalizeCompanyKey(canonical) ? canonical : alias);
  EXACT.set(alias, { name, domain: BY_NAME[name] || domain });
}
for (const [alias, name] of Object.entries(PARENT_BY_NAME)) {
  EXACT.set(alias, { name, domain: BY_NAME[name] || "" });
}

// 冲突不能由表中顺序决定：异域名保留歧义；同域名异名称只确认图标，不强行合并名称。
const NORMALIZED = new Map<string, NamedIdentity | null>();
for (const [alias, identity] of EXACT) {
  const key = normalizeCompanyKey(alias);
  if (!NORMALIZED.has(key)) NORMALIZED.set(key, identity);
  else {
    const previous = NORMALIZED.get(key);
    if (!previous || previous.domain !== identity.domain) NORMALIZED.set(key, null);
    else if (previous.name !== identity.name) NORMALIZED.set(key, { name: "", domain: identity.domain });
  }
}

function identityByName(name: string): NamedIdentity | null | undefined {
  // 已知名称保持原展示语言与独立主体；结构变体使用索引中的规范名。
  if (EXACT.has(name)) return { name: PARENT_BY_NAME[name] || name, domain: EXACT.get(name)!.domain };
  let key = normalizeCompanyKey(name);
  for (;;) {
    if (NORMALIZED.has(key)) return NORMALIZED.get(key);
    if (!ZH_LEGAL.test(name.trim())) return undefined;
    const next = key.replace(REGION, "");
    if (next === key) return undefined;
    key = next;
  }
}

/** 名称与图标共用一次身份判定，调用方不能再另加前缀猜测。 */
export function canonicalCompanyName(company: string, url?: string): string {
  return identifyCompany(company, url).name;
}

export function domainOf(company: string, url?: string): string {
  return identifyCompany(company, url).domain;
}

export interface CompanyIdentity {
  /** 用户／来源原样给出的名字。 */
  sourceName: string;
  /** 用于列表、分组、去重与调研的规范公司名。 */
  name: string;
  /** 用于官方图标的域名；未知时为空。 */
  domain: string;
  /** 是否发生了品牌／母公司归一。 */
  resolved: boolean;
}

export function identifyCompany(company: string, url?: string): CompanyIdentity {
  const sourceName = company.trim();
  const known = identityByName(sourceName);
  let name = known?.name || sourceName;
  let domain = known?.domain || "";
  if (known === undefined) {
    domain = domainFromUrl(url);
    const official = PARENT_BY_DOMAIN[domain];
    if (official) name = HAN.test(sourceName) ? official.zh : official.en;
    if (!domain && /^[a-z0-9-]+\.[a-z.]{2,}$/i.test(sourceName)) {
      domain = domainFromUrl(`https://${sourceName}`);
    }
  }
  return { sourceName, name, domain, resolved: !!sourceName && name !== sourceName };
}
