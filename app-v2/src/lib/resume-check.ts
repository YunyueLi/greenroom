/* ============================================================================
   简历诊断：全部本地判，免费，可复查
   ----------------------------------------------------------------------------
   超级简历的「智能检查」每按一次扣一次 AI 次数，给的是通用建议加一个编出来的
   「优化后可提升至 97.3%」。我们反着做：

   · 规则全部确定性——同一份简历怎么查都是同一个结果，不烧钱也不编统计数字。
   · 两条它给不了的线：对照这条岗位已判过的要求缺口（哪条要求简历没接住、
     经历库里哪段素材能补上），和对照经历库（库里有硬数字、简历一个字没提）。
     这两条用的是产品里已经存在的数据，不是泛泛的「建议增加量化指标」。

   每条结论都带定位和依据，能被用户当场证伪——查出来的东西必须敢被检查。
   ============================================================================ */
import { dateFamily, majorityDateFamily, visibleLen, type ResumeDoc } from "./resume-doc";
import { detectResumeLanguage } from "./resume-fonts";
import type { Opportunity, Story } from "../data/types";
export { isDeliveryBlocker } from "./resume-delivery-policy.mjs";

export type DiagGroup = "hard" | "express" | "jd" | "story";
export type DiagSev = "red" | "amber" | "note";

export interface DiagItem {
  id: string;
  group: DiagGroup;
  sev: DiagSev;
  /** 一句话结论 */
  title: string;
  /** 依据或改法，一两句 */
  detail?: string;
  /**
   * 界面上可跳转的定位：小节标题，或两个特殊位——`__basic` 基本信息、
   * `__add` 添加模块（缺整块模块时，要改的动作就是添一个）。
   * 诊断面板据此给「去改」，编辑器据此滚过去并亮一下（components/ResumeEditor.tsx）。
   */
  target?: string;
  /**
   * 这一条能当场修好。有 fix 的条目，面板上给的是「统一为 2023.04」这种直接动作，
   * 而不是把人送去编辑器自己一段段改。现在有两种：时间写法、繁体换简体。
   * 按钮上写的永远是「这一下会发生什么」，不写「一键修复」——他得知道改成什么样
   * 再决定要不要按。
   */
  fix?: DiagFix;
}

/**
 * 能一键执行的修法。
 * · dates：统一时间写法，`to` 是目标写法的样例（见 resume-doc 的 DATE_FAMILIES）
 * · hant：把混进简体正文里的那几个繁体字换成简体，`chars` 是查出来的那几个
 */
export type DiagFix = { kind: "dates"; to: string } | { kind: "hant"; chars: string[] };

/* ---- 简体正文里混进的繁体字 --------------------------------------------------
   起因：用户的排版稿上「用戶」「客戶」的「戶」混在满篇简体里，是从别处导出的文件带
   进来的。这一条**只查、不自动改**——解析的时候动用户的字就是篡改。

   判据必须窄，宽了就会误伤：
   · 通篇繁体是港澳台用户的正常写法，一个字都不该报。所以只在正文以简体为主
     （繁体字占比很低）时才报。
   · 简历里的繁体常常是专有名词——公司名、学校名、人名（「臺灣」「國立」）。所以
     一键改完必须能撤回，而且默认不动。
   · 对照表只收简历里真会出现的常用字。收一张几千条的全表没有意义：查得再全，
     误伤专有名词的风险也跟着涨，而这一条的用处只是「提醒他这里不一致」。 */
const HANT_TO_HANS: Record<string, string> = {
  戶: "户", 產: "产", 業: "业", 電: "电", 數: "数", 據: "据", 開: "开", 發: "发",
  團: "团", 隊: "队", 學: "学", 專: "专", 實: "实", 現: "现", 認: "认", 為: "为",
  與: "与", 個: "个", 們: "们", 這: "这", 對: "对", 進: "进", 過: "过", 說: "说",
  時: "时", 間: "间", 銷: "销", 營: "营", 運: "运", 資: "资", 訊: "讯", 網: "网",
  絡: "络", 統: "统", 計: "计", 劃: "划", 標: "标", 準: "准", 質: "质", 體: "体",
  總: "总", 級: "级", 織: "织", 構: "构", 態: "态", 導: "导", 應: "应", 該: "该",
  機: "机", 內: "内", 從: "从", 眾: "众", 億: "亿", 萬: "万", 幣: "币", 價: "价",
  錢: "钱", 買: "买", 賣: "卖", 貨: "货", 費: "费", 補: "补", 償: "偿", 獲: "获",
  選: "选", 擇: "择", 優: "优", 勢: "势", 轉: "转", 換: "换", 變: "变", 試: "试",
  驗: "验", 測: "测", 評: "评", 審: "审", 議: "议", 論: "论", 報: "报", 錄: "录",
  檔: "档", 檢: "检", 監: "监", 護: "护", 環: "环", 節: "节", 歷: "历", 經: "经",
  職: "职", 責: "责", 務: "务", 項: "项", 設: "设", 圖: "图", 樣: "样", 線: "线",
  廠: "厂", 倉: "仓", 儲: "储", 輸: "输", 調: "调", 週: "周", 舉: "举", 辦: "办",
  達: "达", 額: "额", 賬: "账", 損: "损", 類: "类", 別: "别", 區: "区", 塊: "块",
  鏈: "链", 頁: "页", 戰: "战", 決: "决", 執: "执", 領: "领", 溝: "沟", 協: "协",
  談: "谈", 簽: "签", 約: "约", 獎: "奖", 勵: "励", 榮: "荣", 譽: "誉", 證: "证",
  書: "书", 碩: "硕", 讀: "读", 寫: "写", 語: "语", 譯: "译", 際: "际", 華: "华",
  長: "长", 東: "东", 車: "车", 場: "场", 頭: "头", 點: "点", 種: "种", 積: "积",
  極: "极", 練: "练", 習: "习", 續: "续", 綜: "综", 績: "绩", 讓: "让", 觀: "观",
  覺: "觉", 視: "视", 訪: "访", 詳: "详", 記: "记", 講: "讲", 識: "识", 顯: "显",
  幾: "几", 麼: "么", 風: "风", 飛: "飞", 馬: "马", 龍: "龙", 處: "处", 號: "号",
  術: "术", 衝: "冲", 製: "制", 複: "复", 親: "亲", 觸: "触", 誠: "诚", 諮: "咨",
  謹: "谨", 豐: "丰", 財: "财", 貢: "贡", 貼: "贴", 購: "购", 趨: "趋", 軟: "软",
  較: "较", 載: "载", 輔: "辅", 輕: "轻", 輪: "轮", 農: "农", 遞: "递", 適: "适",
  遺: "遗", 邊: "边", 醫: "医", 鍵: "键", 鋼: "钢", 錯: "错", 鐘: "钟", 鐵: "铁",
  鑑: "鉴", 閉: "闭", 關: "关", 閱: "阅", 陣: "阵", 隨: "随", 險: "险", 難: "难",
  韓: "韩", 題: "题", 顧: "顾", 養: "养", 餘: "余", 館: "馆", 驅: "驱", 髮: "发",
  鮮: "鲜", 麗: "丽", 齊: "齐", 齡: "龄", 藥: "药", 衛: "卫", 稱: "称", 穩: "稳",
  築: "筑", 簡: "简", 緊: "紧", 綠: "绿", 維: "维", 縮: "缩", 繪: "绘", 舊: "旧",
  藝: "艺", 蘭: "兰", 銀: "银", 錦: "锦", 鎮: "镇", 願: "愿", 顆: "颗", 龔: "龚",
};

/** 正文里的繁体字，去重、按第一次出现的顺序。只挑对照表里有的 */
function hantStrays(text: string): string[] {
  const seen = new Set<string>();
  for (const ch of text) if (HANT_TO_HANS[ch] && !seen.has(ch)) seen.add(ch);
  return [...seen];
}

/** 把这几个繁体字换成简体。只换点名的那几个，别的字一律不碰 */
export function toHans(text: string, chars: readonly string[]): string {
  const pick = new Set(chars.filter((c) => HANT_TO_HANS[c]));
  if (!pick.size) return text;
  let out = "";
  for (const ch of text) out += pick.has(ch) ? HANT_TO_HANS[ch] : ch;
  return out;
}

const norm = (s: string) => s.replace(/[\s,，%％]/g, "").toLowerCase();

/** 数字出现过吗（40k、63%、1.2 亿这类都算） */
const hasDigit = (s: string) => /\d/.test(s);

/** 弱动词开头：读起来是「在场」，不是「做成」 */
const WEAK_LEAD = /^(负责|参与|协助|支持|配合|跟进|helped\b|assisted\b|participated\b|supported\b|worked on\b|responsible for)/i;

/* 常见的邮箱域名手滑。少一个字母、多一个字母、字母顺序颠倒——这类错误发出去的信
   直接消失，而他只会以为对方没理他。 */
const TYPO_DOMAIN: Record<string, string> = {
  "gmial.com": "gmail.com", "gmai.com": "gmail.com", "gmail.co": "gmail.com", "gamil.com": "gmail.com",
  "gnail.com": "gmail.com", "gmail.cm": "gmail.com", "hotmial.com": "hotmail.com", "hotmai.com": "hotmail.com",
  "outlok.com": "outlook.com", "outllok.com": "outlook.com", "qq.con": "qq.com", "163.con": "163.com",
  "126.con": "126.com", "foxmial.com": "foxmail.com", "yaho.com": "yahoo.com", "yahooo.com": "yahoo.com",
};

const EDU_TITLE = /教育|学历|education/i;
const WORK_TITLE = /工作|实习|经历|经验|experience|employment|internship/i;
const EN_OBJECTIVE_TITLE = /^(?:career objective|objective|self[- ](?:evaluation|assessment))$/i;
const EN_HEADING_SUGGESTIONS: Record<string, string> = {
  "selected project": "Projects",
  "recognition & languages": "Additional Information",
  "recognition and languages": "Additional Information",
};

/** 页数是编辑建议；完整、可读的多页简历可以交付。 */
export function diagnoseResumePagination(
  language: "zh" | "en",
  pages: number,
  t: (k: string, vars?: Record<string, string | number>) => string,
): DiagItem[] {
  return language === "en" && pages > 1 ? [{
    id: "e-en-pages",
    group: "express",
    sev: "note",
    title: t("dg_en_pages", { n: pages }),
    detail: t("dg_en_pages_d"),
  }] : [];
}

export function diagnoseResume(
  doc: ResumeDoc,
  fullText: string,
  opts: {
    opp?: Opportunity | null;
    stories?: Story[];
    t: (k: string, vars?: Record<string, string | number>) => string;
  }
): DiagItem[] {
  const { opp, stories = [], t } = opts;
  const out: DiagItem[] = [];
  const textN = norm(fullText);
  const documentLanguage = detectResumeLanguage(fullText);
  const empty = !doc.name && !doc.sections.length;
  if (empty) return [];

  /* ---- 硬伤 ---------------------------------------------------------------- */
  if (!doc.name.trim()) {
    out.push({ id: "h-name", group: "hard", sev: "red", title: t("dg_no_name"), detail: t("dg_no_name_d"), target: "__basic" });
  } else if (documentLanguage === "en" && /[\u3400-\u9fff]/u.test(doc.name)) {
    out.push({ id: "h-en-name", group: "hard", sev: "red", title: t("dg_en_name"), detail: t("dg_en_name_d"), target: "__basic" });
  }
  const contactLine = doc.contacts.join(" ");
  if (!/[@＠]/.test(contactLine)) {
    out.push({ id: "h-mail", group: "hard", sev: "red", title: t("dg_no_mail"), detail: t("dg_no_mail_d"), target: "__basic" });
  }
  if (!/\d[\d\s\-()]{6,}/.test(contactLine)) {
    out.push({ id: "h-tel", group: "hard", sev: "red", title: t("dg_no_tel"), detail: t("dg_no_tel_d"), target: "__basic" });
  }
  const hasEntries = doc.sections.some((s) => s.entries.length);
  if (hasEntries && !doc.sections.some((s) => EDU_TITLE.test(s.title))) {
    out.push({ id: "h-edu", group: "hard", sev: "amber", title: t("dg_no_edu"), detail: t("dg_no_edu_d"), target: "__add" });
  }
  if (hasEntries && !doc.sections.some((s) => WORK_TITLE.test(s.title))) {
    out.push({ id: "h-work", group: "hard", sev: "amber", title: t("dg_no_work"), detail: t("dg_no_work_d"), target: "__add" });
  }
  if (documentLanguage === "en") {
    for (const section of doc.sections) {
      const normalizedTitle = section.title.trim().toLowerCase().replace(/\s+/g, " ");
      const suggested = EN_HEADING_SUGGESTIONS[normalizedTitle];
      if (suggested) {
        out.push({
          id: `e-en-heading-${normalizedTitle}`,
          group: "express",
          sev: "note",
          title: t("dg_en_heading", { from: section.title, to: suggested }),
          detail: t("dg_en_heading_d"),
          target: section.title,
        });
      }
      if (EN_OBJECTIVE_TITLE.test(normalizedTitle)) {
        out.push({
          id: `e-en-objective-${normalizedTitle}`,
          group: "express",
          sev: "amber",
          title: t("dg_en_objective", { s: section.title }),
          detail: t("dg_en_objective_d"),
          target: section.title,
        });
      }
    }
  }

  /* ---- 表达 ---------------------------------------------------------------- */
  // 整段没有一个数字的经历（至少两条要点才算得上「段」）
  let noNumListed = 0;
  for (const sec of doc.sections) {
    for (const e of sec.entries) {
      if (e.bullets.length >= 2 && !e.bullets.some(hasDigit) && noNumListed < 3) {
        noNumListed++;
        out.push({
          id: `e-num-${sec.title}-${e.head}`,
          group: "express",
          sev: "amber",
          title: t("dg_no_metric", { e: e.head.slice(0, 18) }),
          detail: t("dg_no_metric_d"),
          target: sec.title,
        });
      }
    }
  }
  // 弱动词开头
  const weak: string[] = [];
  /* 第一条弱动词在哪个模块——「去改」跳过去先改那一处 */
  let weakAt = "";
  for (const sec of doc.sections)
    for (const e of sec.entries)
      for (const b of e.bullets)
        if (WEAK_LEAD.test(b.trim())) {
          weak.push(b.trim());
          if (!weakAt) weakAt = sec.title;
        }
  if (weak.length >= (documentLanguage === "en" ? 1 : 3)) {
    out.push({
      id: "e-weak",
      group: "express",
      sev: "amber",
      title: t("dg_weak_lead", { n: weak.length }),
      detail: t("dg_weak_lead_d", { ex: weak[0].slice(0, 24) }),
      target: weakAt || undefined,
    });
  }
  if (documentLanguage === "en") {
    const pronounBullets: Array<{ text: string; section: string }> = [];
    const verbs = new Map<string, { count: number; section: string }>();
    for (const section of doc.sections) {
      for (const entry of section.entries) {
        for (const bullet of entry.bullets) {
          const clean = bullet.trim();
          if (/\b(?:I|me|my|mine|we|us|our|ours)\b/i.test(clean)) pronounBullets.push({ text: clean, section: section.title });
          const first = clean.match(/^[A-Za-z][A-Za-z'-]*/)?.[0]?.toLowerCase();
          if (first) {
            const row = verbs.get(first) ?? { count: 0, section: section.title };
            row.count += 1;
            verbs.set(first, row);
          }
        }
      }
    }
    if (pronounBullets.length) {
      out.push({
        id: "e-en-pronoun",
        group: "express",
        sev: "amber",
        title: t("dg_en_pronoun", { n: pronounBullets.length }),
        detail: t("dg_en_pronoun_d", { ex: pronounBullets[0].text.slice(0, 28) }),
        target: pronounBullets[0].section,
      });
    }
    const repeated = [...verbs.entries()].filter(([, row]) => row.count >= 3).sort((a, b) => b[1].count - a[1].count)[0];
    if (repeated) {
      out.push({
        id: `e-en-repeat-${repeated[0]}`,
        group: "express",
        sev: "note",
        title: t("dg_en_repeat", { verb: repeated[0], n: repeated[1].count }),
        detail: t("dg_en_repeat_d"),
        target: repeated[1].section,
      });
    }
  }
  // 一口气超长的句子
  let longListed = 0;
  for (const sec of doc.sections)
    for (const e of sec.entries)
      for (const b of e.bullets) {
        /* 按纸上看得见的长度算：一条要点挂了个八十字符的作品链接，
           不该因此被判成「句子太长」——读的人看到的是链接的名字。 */
        const len = visibleLen(b);
        const words = b.trim().split(/\s+/).filter(Boolean).length;
        const tooLong = documentLanguage === "en" ? words > 36 : len > 64;
        const hasBreak = documentLanguage === "en" ? /[.;:]/.test(b.slice(0, Math.max(0, b.length - 18))) : /[。；;]/.test(b.slice(0, 56));
        if (tooLong && !hasBreak && longListed < 2) {
          longListed++;
          out.push({
            id: `e-long-${b.slice(0, 12)}`,
            group: "express",
            sev: "note",
            title: t("dg_long_bullet", { ex: b.slice(0, 20) }),
            detail: t(documentLanguage === "en" ? "dg_long_bullet_en_d" : "dg_long_bullet_d", { n: documentLanguage === "en" ? words : len }),
            target: sec.title,
          });
        }
      }
  // 时间写法混用
  const fams = new Set<string>();
  /* 第一个跟前面写法不一样的条目在哪个模块——那一处就是要统一的地方 */
  let famAt = "";
  for (const sec of doc.sections)
    for (const e of sec.entries) {
      const f = dateFamily(e.meta);
      if (!f) continue;
      if (fams.size && !fams.has(f) && !famAt) famAt = sec.title;
      fams.add(f);
    }
  if (fams.size > 1) {
    /* 这一条能直接修：统一成用得最多的那种写法。只给结论不给动作，
       他还得自己一段一段回去改——查得出来就该改得动。 */
    const to = majorityDateFamily(doc);
    out.push({
      id: "e-date",
      group: "express",
      sev: "note",
      title: t("dg_date_mix"),
      detail: t("dg_date_mix_d", { a: [...fams][0], b: [...fams][1] }),
      target: famAt || undefined,
      ...(to ? { fix: { kind: "dates" as const, to } } : {}),
    });
  }
  /* 简体正文里混进繁体字。判据见 HANT_TO_HANS 上面那段注释：只在正文以简体为主、
     繁体只有零星几个时才报，通篇繁体是港澳台用户的正常写法，一个字都不该报。
     一成这条线是拍的：真混进来的一般就几个字（用户那份是一个「戶」），
     而港台稿子里繁体字占比远在一成以上，两种情形离得很开。 */
  const cjkAll = fullText.match(/[一-鿿]/g)?.length ?? 0;
  const strays = hantStrays(fullText);
  if (documentLanguage === "zh" && strays.length && cjkAll >= 80) {
    const hantCount = [...fullText].filter((c) => HANT_TO_HANS[c]).length;
    if (hantCount / cjkAll < 0.1) {
      out.push({
        id: "e-hant",
        group: "express",
        sev: "note",
        title: t("dg_hant", { n: strays.length }),
        /* 把查出来的字直接摆出来，他一眼能判断是不是专有名词里的——
           「臺灣」「國立」这种他自己会跳过，我们不该替他决定。 */
        detail: t("dg_hant_d", { chars: strays.join("、") }),
        fix: { kind: "hant" as const, chars: strays },
      });
    }
  }

  // 一段经历里要点太多
  for (const sec of doc.sections)
    for (const e of sec.entries)
      if (e.bullets.length > 7) {
        out.push({
          id: `e-many-${e.head}`,
          group: "express",
          sev: "note",
          title: t("dg_too_many", { e: e.head.slice(0, 18), n: e.bullets.length }),
          detail: t("dg_too_many_d"),
          target: sec.title,
        });
      }

  /* ---- 对照岗位 ------------------------------------------------------------ */
  if (opp?.requirements?.length) {
    for (const r of opp.requirements) {
      if (r.status === "strong") continue;
      // 防误报：要求的关键词其实已经写进简历了，就不喊「没接住」
      const key = norm(r.requirement).slice(0, 12);
      if (key && textN.includes(key)) continue;
      // 经历库里有没有能接这条的素材（标题或适用标签沾边）
      const helper = stories.find(
        (s) =>
          s.bestFor.some((b) => r.requirement.includes(b) || b.includes(r.requirement.slice(0, 6))) ||
          r.requirement.includes(s.title.slice(0, 6))
      );
      out.push({
        id: `j-${r.requirement.slice(0, 16)}`,
        group: "jd",
        sev: r.status === "gap" ? "red" : "amber",
        title: t(r.status === "gap" ? "dg_jd_gap" : "dg_jd_partial", { r: r.requirement }),
        detail: helper ? t("dg_jd_helper", { s: helper.title }) : r.evidence || undefined,
      });
    }
  }

  /* ---- 投出去之前会致命的几件 ---------------------------------------------- */
  /* 上面几条查的是「缺什么」。这几条查的是「有，但会坏事」——邮箱域名打错一个字母，
     他会以为对方没回，其实信根本没到；日期不倒序，读简历的人第一眼看到的是最老的
     那段经历。这类错误的共同点是：他自己看一百遍也看不出来。 */
  const mailAt = contactLine.match(/[\w.+-]+@([\w-]+\.[\w.-]+)/);
  if (mailAt) {
    const domain = mailAt[1].toLowerCase();
    const typo = TYPO_DOMAIN[domain];
    if (typo) {
      out.push({
        id: "h-mailtypo",
        group: "hard",
        sev: "red",
        title: t("dg_mail_typo", { bad: domain, good: typo }),
        detail: t("dg_mail_typo_d"),
        target: "__basic",
      });
    }
  }

  /* 日期顺序：读简历的人默认最近的在最上面。倒着放，他第一眼看到的是你最老的经历 */
  for (const sec of doc.sections) {
    if (!WORK_TITLE.test(sec.title) || sec.entries.length < 2) continue;
    const years = sec.entries.map((e) => {
      const m = e.meta.match(/(19|20)\d{2}/);
      return m ? Number(m[0]) : null;
    });
    const known = years.filter((y): y is number => y !== null);
    if (known.length < 2) continue;
    const descending = known.every((y, i) => i === 0 || known[i - 1] >= y);
    if (!descending) {
      out.push({
        id: `h-order-${sec.title}`,
        group: "hard",
        sev: "amber",
        title: t("dg_order", { s: sec.title }),
        detail: t("dg_order_d"),
        target: sec.title,
      });
    }
  }

  /* ---- 对照经历库 ---------------------------------------------------------- */
  let storyListed = 0;
  for (const s of stories) {
    if (storyListed >= 3) break;
    // 整段经历完全没进简历
    const mentioned = textN.includes(norm(s.title).slice(0, 8)) || s.facts.some((f) => textN.includes(norm(f).slice(0, 14)));
    const missingMetrics = s.metrics.filter((m) => m.value && !textN.includes(norm(m.value)));
    if (!mentioned && s.facts.length) {
      storyListed++;
      out.push({
        id: `s-all-${s.id}`,
        group: "story",
        sev: "note",
        title: t("dg_story_absent", { s: s.title }),
        detail: t("dg_story_absent_d"),
      });
    } else if (missingMetrics.length) {
      storyListed++;
      out.push({
        id: `s-m-${s.id}`,
        group: "story",
        sev: "note",
        title: t("dg_story_metric", { v: `${missingMetrics[0].value} ${missingMetrics[0].label}`, s: s.title }),
        detail: t("dg_story_metric_d"),
      });
    }
  }

  /* 硬伤排最前：错的邮箱、倒序的日期这类，改起来最快、不改损失最大。
     之后才是对着岗位挑、表达、经历库还有什么没用上。 */
  const rank: Record<DiagGroup, number> = { hard: 0, jd: 1, express: 2, story: 3 };
  return out.sort((a, b) => rank[a.group] - rank[b.group]);
}
