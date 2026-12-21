/* ============================================================================
   代我填这一份
   ----------------------------------------------------------------------------
   一条机会进去，一张填好的申请表出来，**最后那一下由他自己按**。

   界面侧只需要这四样，别的都不用管：

     const run = startAutoApply(opp);          // 开始
     run.subscribe((s) => setState(s));        // 进行到哪一步、每一格填了什么、卡在哪
     await run.handOff();                      // 把标签页切到前台交给他
     await run.cancel();                       // 中途不想投了

   `ApplyState` 是一个平的快照，直接摆到屏上就行：`stage` 是当前这一步，`cells` 是
   逐格的建议值和它成没成，`blocks` 是卡住的种类（不是一句笼统的报错），`submitLabel`
   是那张表上提交键叫什么——界面要照着它告诉他去按哪一个。

   为什么要摆一屏让他先看
   ----------------------------------------------------------------------------
   投出去是不可撤销的。所以这条流程停在「填完了，你看一眼」，不停在「投出去了」。
   这也是风险闸门：批量无人值守的自动投递违反绝大多数招聘平台的用户协议，而「工具
   帮我填表、我自己按的提交」不是。这条产品判断是硬的，不是可配置项——扩展那一侧
   的命令白名单里根本没有点击和提交，这边想按也按不了。

   谁出哪些值
   ----------------------------------------------------------------------------
   · **能从他工作台里直接取的，一律不问模型**：姓名、邮箱、电话、城市、几个链接、
     基本信息那几格。这些是死数据，问一趟模型既慢又费，还可能被改写。
   · **剩下的才交给模型**：那些一岗一个样的问题（「为什么想来我们公司」「你能否
     从伦敦办公室每周三天」）。提示词在 prompts/tasks.json 的 apply.step，由服务端
     渲染，浏览器只交结构化材料——这条是仓库的硬标准，见 docs/prompt-registry.md。
   · **敏感项一格都不填。** 性别、族裔、退伍、残障这几项是他本人才有资格勾的，
     我们认出来、标出来、空着交给他。

   卡住要说清是哪一种
   ----------------------------------------------------------------------------
   笼统抛错等于把问题原样丢回给用户。这里每一种卡住都有名字（见 ApplyBlock），
   界面据此给出不同的下一步：没装助手 → 去装；这家的适配没下载 → 去下载；
   人机验证 / 要注册账号 → 切到前台交给他自己过；自绘下拉填不了 → 告诉他还剩哪几格。

   多页表单
   ----------------------------------------------------------------------------
   国内网申大多分页：一页基本信息、一页教育经历、一页附加问题。所以这条流程是
   「填一页 → 看有没有下一步 → 翻过去接着填」，最多六页。翻页只点写着
   「下一步 / 继续 / Next」的按钮——判据是按钮上的字，也就是用户自己看得见的那个。
   这一页还剩要他动手的格子就不翻，翻过去等于把没填完的一页留在身后。
   每翻一次回头看一眼页面是不是变成了「提交成功」：万一点错，立刻停手并如实报
   （blocks 里的 sent），绝不接着往下填。

   实测记在这里，免得后人重走
   ----------------------------------------------------------------------------
   2026.08.14 在真实的 Greenhouse 和 Ashby 申请页上撞过：

   · Greenhouse 那张表**一个原生下拉都没有**，十六个选择题全是自绘控件。这类控件
     赋值之后 el.value 看着对，但对方的框架没收到，提交时是空的。所以扩展那边直接
     拒填并报 combobox，这边把它算进「还要你自己动手的格子」，不算填成了。
   · 表单元素一出现就填，一秒半之后会被页面自己擦掉。扩展那边靠「等一会儿 + 填完
     回看、没留住的补一遍」治住了，这边不用管，但要知道 `filling` 这一步会比看起来慢。
   ============================================================================ */

import type { Opportunity } from "../data/types";
import { tr, type Lang } from "../i18n";
import {
  currentResumeArtifact,
  currentResumeText,
  getWorkspace,
  updateOpportunity,
} from "../data/store";
import type { ResumeArtifact } from "../data/store";
import { getSession } from "./auth";
import { genJson } from "./gen";
import {
  hasExt,
  extHello,
  extensionVersionAtLeast,
  extApplyOpen,
  extApplyObserve,
  extApplyDo,
  extApplyFront,
  extApplyClose,
  extApplyPutAdapters,
  extApplyStage,
  ExtError,
  type ApplyFieldKind,
  type ExtObservation,
  type ExtObsItem,
  type ExtDoStep,
} from "./ext";
import { parseResume } from "./resume-doc";
import { parseFieldLines, isFieldGroupTitle } from "./resume-fields";
import { jobPostingText } from "./jd-page";
import { errTag } from "./err-text";
import { waitForBrowserActionOutcome } from "./browser-outcome";
import {
  applicationAddAction,
  applicationFactActions,
  applicationResumeFacts,
  applicationResumeFactsBrief,
  type ApplicationResumeFact,
} from "./application-resume-facts";

/* ---- 对外的形状 -------------------------------------------------------------- */

export type ApplyStage =
  /** 还没开始 */
  | "idle"
  /** 在后台打开申请页、等表单出来 */
  | "opening"
  /** 读这张表有哪些格子 */
  | "reading"
  /** 一岗一个样的问题交给模型 */
  | "thinking"
  /** 往格子里填 */
  | "filling"
  /** 传简历附件 */
  | "attaching"
  /** 填完了，等他看一眼再自己按提交 */
  | "review"
  /**
   * 已经把那一页切到他面前，还没有任何提交成功的证据。
   *
   * 这一档是 2026-08-21 补的。原来交接完这次运行就从表里删掉，产品此后对这一页
   * 一无所知，于是界面只能拿「交接」这个动作当投递——它不是。
   */
  | "handed"
  /** 那一页自己显示了「提交成功」。这是唯一可查证的投递证据 */
  | "submitted"
  /** 卡住了，blocks 里写着卡在哪 */
  | "blocked"
  /** 他自己取消的 */
  | "canceled"
  /** 出错了 */
  | "failed";

export type ApplyBlock =
  /** 没装浏览器助手 */
  | "no-extension"
  /** 助手版本太旧，没有代填那几条命令 */
  | "old-extension"
  /** 助手装了，但还没被允许访问网页 */
  | "no-permission"
  /** 这家招聘站的适配模块还没下载 */
  | "no-module"
  /** 有适配也认不出这个网址 */
  | "no-adapter"
  /** 页面上摆着一道人机验证 */
  | "captcha"
  /** 要先登录或注册账号 */
  | "account"
  /** 岗位已经不收申请了 */
  | "closed"
  /** 这一页没有申请表 */
  | "no-form"
  /** 等到超时表单也没出来 */
  | "timeout"
  /** 页面有申请入口，但所有可操作入口都没有让页面进入申请流程 */
  | "page-stalled"
  /** 工作台里还没有简历，附件没东西可传 */
  | "no-resume"
  /** 还有格子得他自己动手（自绘下拉、敏感项、读不懂的问题） */
  | "needs-you"
  /** 翻页那一下之后页面变成了「提交成功」——申请可能已经交出去了 */
  | "sent";

/**
 * 卡住的每一种各说各的话，各自给出下一步。笼统一句「失败了」他没法处置。
 *
 * 放在这里而不是那一屏里：代填有两个门面（代填对话框、对话里的 apply_to_job），
 * 两处都要把同一种卡住说成同一句话。原来对话那边另写了一套第三人称的说法
 * （「他还没装浏览器扩展」），经 detail 直接上屏。
 */
export const BLOCK_KEY: Record<string, string> = {
  "no-extension": "ap_b_noext",
  "old-extension": "ap_b_oldext",
  "no-permission": "ap_b_noperm",
  "no-module": "ap_b_nomod",
  "no-adapter": "ap_b_noada",
  captcha: "ap_b_captcha",
  account: "ap_b_account",
  closed: "ap_b_closed",
  "no-form": "ap_b_noform",
  timeout: "ap_b_timeout",
  "page-stalled": "ap_b_stalled",
  "no-resume": "ap_b_noresume",
  "needs-you": "ap_b_needsyou",
  sent: "ap_b_sent",
};

/** 一格。界面按这个画那一屏 */
export interface ApplyCell {
  n: number;
  label: string;
  hint: string;
  kind: ApplyFieldKind;
  required: boolean;
  /** 敏感项：认出来但不替他填 */
  sensitive: boolean;
  /** 自绘下拉，而且这一家的适配写了怎么展开它。填法不同：走选，不走赋值 */
  pickable: boolean;
  /** 建议填什么。空串表示没有建议 */
  value: string;
  /** 这个值哪来的：工作台里的死数据 / 模型给的 / 没有 */
  from: "workspace" | "model" | "none";
  /** 模型为什么这么填。只有 from 是 model 时才有 */
  why: string;
  state: "pending" | "filled" | "skipped" | "failed";
  /** 没填上的原因，存的是词条键（见 reasonText）。state 是 skipped / failed 时才有 */
  reason: string;
  options: { value: string; label: string }[];
}

export interface ApplyAttachment {
  /** 传到哪一格 */
  n: number;
  label: string;
  name: string;
  ok: boolean;
  /** 没传上的原因，同样是词条键 */
  reason: string;
}

export interface ApplyState {
  stage: ApplyStage;
  oppId: string;
  /** 岗位页网址 */
  url: string;
  /** 申请表网址（有的站要另跳一页） */
  formUrl: string;
  /** 这次用了哪几份适配 */
  adapters: string[];
  /** 后台那一页。handOff 用它 */
  tabId: number | null;
  cells: ApplyCell[];
  attachments: ApplyAttachment[];
  blocks: ApplyBlock[];
  /** 那张表上提交键叫什么。界面照着它说「去按 Submit application」 */
  submitLabel: string;
  /** 一共几格、填成几格、还剩几格要他自己动手 */
  counts: { total: number; filled: number; left: number };
  /** 出错时的诊断原文。给日志看的，不要直接贴给用户 */
  error: string;
  /** 本次长流程启动时冻结的简历身份；切换工作台文档不会换掉填写事实或附件。 */
  resumeArtifact: Pick<ResumeArtifact, "documentId" | "resumeFileId" | "revision" | "versionId" | "language"> & {
    contentHash: string;
  } | null;
}

export interface ApplyRun {
  state(): ApplyState;
  subscribe(fn: (s: ApplyState) => void): () => void;
  /** 把后台那一页切到前台交给人，并开始盯它有没有提交成功 */
  handOff(beforePublish?: () => void): Promise<void>;
  /** 流程卡住时只把已打开的原网页交给人，不把它记成「已填好」 */
  takeOver(): Promise<void>;
  /**
   * 登录、验证码这类只能本人完成的步骤结束后，重新读取同一个标签页。
   * 页面仍停在人工步骤时回 null；已经回到申请流程时复用原标签页继续，并返回新的运行。
   */
  resumeAfterUserStep(): Promise<ApplyRun | null>;
  /** 他回答完「投了没有」之后收尾：撤掉页面上的标牌，结束这次运行 */
  finish(): Promise<void>;
  /** 他改了某一格的值，重填一次 */
  fillOne(n: number, value: string): Promise<boolean>;
  /** 取消：停下来，把后台那一页关掉 */
  cancel(): Promise<void>;
}

/* ---- 适配数据从哪来 ----------------------------------------------------------
   各家招聘站的适配是按需下载的模块（仓库根的 modules/），下载、缓存、启用状态那一层
   不归这里管。这里只留一个口子：模块层接上之后调一次 setAdapterSource，把「按域名
   取适配数据」这件事交进来。没接上时返回空，这边报 no-module，界面提示他去下载。 */

export type AdapterSource = (host: string) => Promise<unknown[]>;

/**
 * 默认就走模块层：从站上那份索引里挑出管这个域名的适配模块，取他已经启用的那几份。
 *
 * `moduleData` 在没启用时回 null，正好对上这边的 no-module——界面据此提示他去
 * 「设置 → 连接器」把这一家启用。整条链路不需要谁在启动时调一次什么。
 */
const defaultSource: AdapterSource = async (host) => {
  const { moduleIndex, moduleData, ensureModule } = await import("./modules");
  const index = await moduleIndex();
  const hit = (index.modules ?? []).filter(
    (m) =>
      m.kind === "site-adapter" &&
      (m.matches ?? []).some((h) => host === h.toLowerCase() || host.endsWith("." + h.toLowerCase()))
  );
  const out: unknown[] = [];
  for (const m of hit) {
    /* 用到哪份就装哪份，不问。投简历是默认该有的能力，不是设置里的开关；
       而一份适配就是几 KB 的一张表，为它多一次确认纯属给流程加一道门。 */
    await ensureModule(m.name);
    const data = await moduleData(m.name).catch(() => null);
    /* 一个模块里可以装好几家招聘系统的规则。用户挑的是「投海外公司」这件事，
       不是「Ashby 适配」——招聘系统的名字他不认识，也不会按那个挑。所以模块
       按他会说的那句话切，里面装几份规则是我们的事，摊平即可。 */
    if (Array.isArray(data)) out.push(...data);
    else if (data) out.push(data);
  }
  return out;
};

let adapterSource: AdapterSource = defaultSource;

/** 换一个适配来源。验收脚本会注入固定夹具，正常产品路径不用调。 */
export function setAdapterSource(fn: AdapterSource): void {
  adapterSource = fn;
}

/* ---- 从工作台里取死数据 ------------------------------------------------------- */

/** 槽位名见 extension/adapters/generic.json，那一份就是这套词表的定义 */
type Slots = Record<string, string>;

const MAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TEL = /^[+\d][\d\s\-()]{6,}$/;

/**
 * 他的联系方式散在简历抬头那一行里（姓名下面那串「手机 · 邮箱 · 城市」），
 * 基本信息那几格在「基本信息」小节里。两处都按已有的解析器读，不另写一套。
 */
function slotsFromResume(text: string, profileName: string): Slots {
  const out: Slots = {};
  if (!text.trim()) return out;
  const doc = parseResume(text);

  const name = (profileName || doc.name || "").trim();
  if (name) {
    out["name.full"] = name;
    /* 拉丁名字才拆姓名两格。中文名拆成「姓 / 名」填进 First / Last 是错的——
       那两格要的是拼音，怎么拼是他自己的习惯（Yifan Lin 还是 Lin Yifan），
       我们不替他定，交给模型按简历里已有的英文写法来。 */
    const words = name.split(/\s+/).filter(Boolean);
    if (words.length >= 2 && !/\p{Script=Han}/u.test(name)) {
      out["name.first"] = words[0];
      out["name.last"] = words[words.length - 1];
    }
  }

  for (const c of doc.contacts) {
    const s = c.trim();
    if (!s) continue;
    if (!out.email && MAIL.test(s)) out.email = s;
    else if (!out.phone && TEL.test(s)) out.phone = s.replace(/\s+/g, " ");
    else if (/linkedin\.com/i.test(s)) out["link.linkedin"] = url(s);
    else if (/github\.com|gitlab\.com/i.test(s)) out["link.github"] = url(s);
    else if (/^https?:\/\/|^www\./i.test(s)) out["link.portfolio"] = url(s);
  }
  if (!out.email) {
    const mail = getSession()?.email?.trim();
    if (mail) out.email = mail;
  }

  /* 基本信息那几格。「期望城市」当作所在城市的兜底——大多数申请表问的是
     「你现在在哪」，而中文简历里写的常常只有期望城市这一项。 */
  for (const sec of doc.sections) {
    if (!isFieldGroupTitle(sec.title)) continue;
    const { fields } = parseFieldLines(sec.loose);
    const get = (k: string) => (fields[k]?.value ?? "").trim();
    if (get("city")) out["location.city"] = get("city");
    if (get("salary")) out["salary.expect"] = get("salary");
    if (get("status")) out["start.date"] = get("status");
  }
  return out;
}

function url(s: string): string {
  return /^https?:\/\//i.test(s) ? s : "https://" + s.replace(/^\/+/, "");
}

/* ---- 没有站点适配时，按标签认格子 ---------------------------------------------
   适配数据能告诉我们「这一格要手机号」，但绝大多数网申页并没有适配。这几格
   （姓名、手机、邮箱、城市、几个链接）在所有申请表上问法就那么几种，直接按标签
   认出来即可——认得出就用工作台里的现成值，一格都不必问模型。

   为什么值得单写一套：这是最常见的十来格。全交给模型意味着每投一家都要多等一趟
   模型、多花一次钱，而且模型偶尔会把「手机」答成座机。认得出的就地填，认不出的
   才往上交，这也是「填得快」和「填得慢」的分界。 */

const LABEL_SLOTS: [RegExp, string][] = [
  [/^(姓名|真实姓名|中文姓名|申请人姓名|fullname|name|yourname|legalname)$/i, "name.full"],
  [/^(姓|姓氏|lastname|familyname|surname)$/i, "name.last"],
  [/^(名|名字|firstname|givenname)$/i, "name.first"],
  [/^(手机|手机号|手机号码|电话|联系电话|联系方式|移动电话|phone|phonenumber|mobile|mobilephone|telephone|contactnumber)$/i, "phone"],
  [/^(邮箱|电子邮箱|邮件|电子邮件|常用邮箱|email|emailaddress|mail)$/i, "email"],
  [/^(城市|所在城市|所在地|现居城市|居住城市|city|location|currentcity|currentlocation)$/i, "location.city"],
  [/^(linkedin|linkedinurl|linkedinprofile|领英)$/i, "link.linkedin"],
  [/^(github|githuburl|gitee)$/i, "link.github"],
  [/^(个人主页|个人网站|作品集|portfolio|website|personalwebsite|portfoliourl)$/i, "link.portfolio"],
  [/^(期望薪资|薪资要求|期望月薪|expectedsalary|salaryexpectation)$/i, "salary.expect"],
];

/**
 * 工作台已有的确定事实不允许模型改写，也不允许模型漏掉。
 *
 * 之前虽然维护了 LABEL_SLOTS 和 facts，却只把它们塞进提示词；模型如果少返回一格，
 * 姓名、邮箱这类最确定的内容照样会空着。现在把这些值变成确定动作，再与模型动作合并。
 */
function workspaceStep(it: ExtObsItem, facts: Slots): StepAction | null {
  if (
    it.value?.trim() ||
    it.disabled === true ||
    it.readonly === true ||
    ["button", "link", "tab", "file", "check"].includes(it.role) ||
    ["password", "captcha", "consent", "sensitive", "submit", "maybe-submit"].includes(it.risk ?? "")
  ) {
    return null;
  }
  const labels = [slimLabel(it.name), slimLabel(it.group ?? "")].filter(Boolean);
  const hit = LABEL_SLOTS.find(([re]) => labels.some((label) => re.test(label)));
  const value = hit ? (facts[hit[1]] ?? "").trim() : "";
  if (!value) return null;
  return {
    n: it.n,
    do: it.role === "combo" || it.role === "radio" ? "choose" : "fill",
    value,
    why: "工作台中的本人资料",
  };
}

/* 这几项只有他本人有资格填。中文表单问的是民族、政治面貌、婚育、户口、身份证号，
   跟英文表单问性别、族裔、退伍、残障是同一类东西：与能不能做这份工作无关，
   填错了后果由他承担。一个字都不替他填。 */
/* 这两类跟「他本人才有资格填」是同一件事，但理由不同，单列出来免得被当成普通格子：
   · 同意条款：勾下去是一次法律行为，只能由他本人做出。
   · 验证码：只有他收得到，我们既不该猜也猜不到。 */
const NEVER_FILL =
  /(同意|授权|承诺|知悉|已阅读|阅读并|同步更新|同步.*简历|隐私协议|隐私政策|隐私条款|服务条款|用户协议|保密协议|个人信息处理|真实性声明|授权书|承诺书|验证码|短信码|图形验证|滑动验证|i (have )?read|i agree|i consent|i accept|i acknowledge|i certify|terms of|terms and conditions|privacy policy|consent to|verif(y|ication) ?code|captcha|security ?code|smscode|checkcode)/i;

/* 中文那半边要跟英文那半边一样齐。原来只有英文的 veteran / disabilit，中文只写了
   「残疾」——国内表单写「残障情况」「是否退伍军人」的时候一个都认不出，于是照填，
   而这一类正是红线里写死不许代填的。 */
const SENSITIVE_LABEL =
  /(性别|民族|政治面貌|党团|婚姻|婚育|生育|生理|残疾|残障|健康状况|病史|退伍|退役|兵役|宗教|信仰|性取向|身高|体重|户口|籍贯|身份证|证件号|出生日期|生日|年龄|gender|sex|ethnic|race|veteran|disabilit|marital|neurodiver|religio|sexual ?orientation|\bage\b|birth ?date|date ?of ?birth)/i;

/** 标签归一：去掉星号、冒号、括注和空白，好用整串相等来判 */
function slimLabel(s: string): string {
  return (s || "")
    .replace(/[（(].*?[)）]/g, "")
    .replace(/[*＊:：?？·・.,，、\-_/\s]/g, "")
    .trim();
}

function looksSensitive(label: string, hint: string, group: string): boolean {
  const all = `${label} ${hint} ${group}`;
  return SENSITIVE_LABEL.test(all) || NEVER_FILL.test(all);
}

/* ---- 舞台上的那句话 -----------------------------------------------------------
   它显示在别人家的网页上，所以措辞要克制：只说此刻在做什么，不喊口号、不带感叹。
   这几句由扩展注进页面，不经过界面那一套，所以在这里按他此刻的界面语言取词条——
   原来是六句写死的中文，英文用户在招聘网站上看到的是中文。 */
const STAGE_LINE = {
  reading: "ap_s_reading",
  thinking: "ap_s_thinking",
  filling: "ap_s_filling",
  attaching: "ap_s_attaching",
  review: "ap_s_review",
  reviewLeft: "ap_s_review_left",
} as const;

/** 界面现在是中文还是英文。这个模块不在组件里，拿不到 useLang，只读同一个本机键 */
function uiLang(): Lang {
  try {
    return localStorage.getItem("gr_lang") === "en" ? "en" : "zh";
  } catch {
    return "zh";
  }
}

/** 标牌上那一句。前四步冠品牌名——那一页是别人家的，要让人一眼看出是谁在操作它；
    收尾那两句是说给他听的话，不再报一遍自己的名字。 */
function stageText(k: keyof typeof STAGE_LINE): string {
  const s = tr(uiLang(), STAGE_LINE[k]);
  return k === "review" || k === "reviewLeft" ? s : `Greenroom ${s}`;
}

/* ---- 标签栏上那一格 -----------------------------------------------------------
   我们开的页面归在一个自己的分组里（扩展那侧的 groupTab），分组标题就写在标签栏上。
   它和上面那枚标牌说的是同一件事，做两份是因为看得见的时机不同：代填要跑一两分钟，
   他多半切去干别的了，一切走，页面里那圈绿光和标牌就都不在眼前，标签栏上这一格是
   唯一还在的。所以进度、卡住、轮到他，三件事都得在这一格里说清楚。

   写得比标牌短得多：标题挤在他自己的标签中间，长了会把别的标签挤窄。 */
const GROUP_LINE = {
  opening: "ap_g_opening",
  reading: "ap_g_reading",
  thinking: "ap_g_thinking",
  filling: "ap_g_filling",
  attaching: "ap_g_attaching",
} as const;

function groupText(k: keyof typeof GROUP_LINE, vars?: Record<string, number>): string {
  return tr(uiLang(), GROUP_LINE[k], vars);
}

/* ---- 模型那一趟 --------------------------------------------------------------
   一轮一问：这一页长什么样交上去，它回答这一轮点哪里、填什么。

   为什么不是一次问完。申请表事先不知道长什么样——多页向导、点开才出现的表单、
   选项要展开才看得到的下拉、答了甲才冒出来的乙，都得看过再决定下一步。第一代
   把流程写死成「进表 → 扫 → 填 → 翻页」，遇到形状对不上的站就整站填不了。

   交上去的只有结构化材料：岗位、他的简历摘要、这一页的清单。提示词在服务端
   （prompts/tasks.json 的 apply.step），这边一个字都不拼——见 docs/prompt-registry.md。 */

interface StepAction {
  n: number;
  do: ExtDoStep["do"];
  value: string;
  on?: boolean;
  why: string;
}

interface StepPlan {
  /** 它怎么看这一页。只进日志，不上屏 */
  read: string;
  status: "act" | "review" | "blocked";
  block: string;
  /** 给用户看的一句话 */
  note: string;
  steps: StepAction[];
  /** 留给他本人答的格子 */
  leave: { n: number; why: string }[];
}

/** 槽位名 → 人话。交给模型的是「邮箱」，不是 email */
const SLOT_ZH: Record<string, string> = {
  "name.full": "姓名",
  "name.first": "名（拉丁写法）",
  "name.last": "姓（拉丁写法）",
  email: "邮箱",
  phone: "手机",
  "link.linkedin": "领英",
  "link.github": "GitHub",
  "link.portfolio": "个人主页",
  "location.city": "所在城市",
  "salary.expect": "期望薪资",
  "start.date": "可入职时间",
};

const DO_KINDS: ExtDoStep["do"][] = ["fill", "click", "choose", "check", "scroll", "upload"];

/** 清单交上去之前把空字段抹掉。一页九十条，每条多带四个空字段就是几百个白花的词 */
function slimItem(it: ExtObsItem): Record<string, unknown> {
  const o: Record<string, unknown> = { n: it.n, role: it.role, name: it.name };
  if (it.group && it.group !== it.name) o.group = it.group;
  if (it.context && it.context !== it.group && it.context !== it.name) o.context = it.context;
  if (it.inputType) o.inputType = it.inputType;
  if (it.autocomplete) o.autocomplete = it.autocomplete;
  if (it.value) o.value = it.value;
  if (it.options?.length) o.options = it.options.slice(0, 40);
  if (it.required) o.required = true;
  if (it.disabled) o.disabled = true;
  if (it.readonly) o.readonly = true;
  if (it.risk) o.risk = it.risk;
  if (it.accept) o.accept = it.accept;
  return o;
}

async function askStep(
  opp: Opportunity,
  obs: ExtObservation,
  items: ExtObsItem[],
  facts: Slots,
  resumeFacts: ApplicationResumeFact[],
  unresolved: { n: number; label: string; state: ApplyCell["state"] }[],
  history: string[],
  resumeText: string,
  signal: AbortSignal
): Promise<StepPlan> {
  const known = Object.entries(facts)
    .filter(([, v]) => v)
    .map(([k, v]) => `  ${SLOT_ZH[k] ?? k}：${v}`)
    .join("\n");
  const brief = [
    `岗位：${[opp.company, opp.role].filter(Boolean).join(" — ")}`,
    opp.location && `地点：${opp.location}`,
    opp.jd.trim() && `招聘信息原文：\n${opp.jd}`,
    known && `他的联系方式与基本信息：\n${known}`,
    resumeFacts.length && `从主档确定性解析出的逐段经历（字段必须取这里的同一段，不得跨段拼接或改写事实）：\n${applicationResumeFactsBrief(resumeFacts)}`,
    `他的完整简历：\n${resumeText}`,
    `这一页：\n  网址：${obs.url}\n  标题：${obs.title}\n  可填控件：${obs.fillable} 个${
      obs.notice.length ? `\n  系统认出的信号：${obs.notice.join("、")}` : ""
    }`,
    obs.text.trim() && `页面正文（截断）：\n${obs.text.slice(0, 6000)}`,
    `清单：\n${items.map((it) => JSON.stringify(slimItem(it))).join("\n")}`,
    unresolved.length &&
      `完整性检查：以下 ${unresolved.length} 个安全字段仍未结案。每一项本轮必须写进 steps，或者在确实没有依据时写进 leave；只要这里非空就禁止 review：\n${unresolved
        .map((it) => `  [${it.n}] ${it.label}（${it.state}）`)
        .join("\n")}`,
    history.length && `前几轮：\n${history.slice(-6).join("\n")}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const r = await genJson<Partial<StepPlan>>("apply.step", { brief }, { signal });
  const status = r.status === "review" || r.status === "blocked" ? r.status : "act";
  const steps: StepAction[] = [];
  for (const raw of Array.isArray(r.steps) ? r.steps : []) {
    const n = typeof raw?.n === "number" ? raw.n : Number(raw?.n);
    const kind = String(raw?.do ?? "") as ExtDoStep["do"];
    if (!Number.isFinite(n) || !DO_KINDS.includes(kind)) continue;
    steps.push({
      n,
      do: kind,
      value: String(raw?.value ?? "").trim(),
      on: typeof raw?.on === "boolean" ? raw.on : undefined,
      why: String(raw?.why ?? "").trim(),
    });
    if (steps.length >= 25) break;
  }
  const leave: { n: number; why: string }[] = [];
  for (const raw of Array.isArray(r.leave) ? r.leave : []) {
    const n = typeof raw?.n === "number" ? raw.n : Number(raw?.n);
    if (!Number.isFinite(n)) continue;
    leave.push({ n, why: String(raw?.why ?? "").trim() });
  }
  return {
    read: String(r.read ?? "").trim(),
    status,
    block: String(r.block ?? "").trim(),
    note: String(r.note ?? "").trim(),
    steps,
    leave,
  };
}

/* ---- 跑一次 ------------------------------------------------------------------ */

function hostOf(u: string): string {
  try {
    return new URL(u).hostname.toLowerCase();
  } catch {
    return "";
  }
}

/** 扩展报回来的卡住种类，原样收进我们这套名字里；不认识的当 no-form */
function toBlock(kind: string): ApplyBlock {
  const known: ApplyBlock[] = [
    "captcha",
    "account",
    "closed",
    "no-form",
    "timeout",
    "no-adapter",
    "needs-you",
    "no-resume",
    "sent",
  ];
  return (known as string[]).includes(kind) ? (kind as ApplyBlock) : "no-form";
}

/** 没填上的原因，返回一个词条键；说给他听的那句话由「过目」那一屏用 t() 取。
    原来这里直接返回中文，英文界面下逐格冒中文。 */
function reasonText(why: string): string {
  /* 扩展拒绝去碰提交类控件时给的是一句成话，原样带出来 —— 那是它自己说的话，
     不在字典里，显示层的 t() 找不到词条就原样显示。 */
  if (why.startsWith("拒绝：")) return why + "，未做任何操作";
  if (why === "combobox") return "ap_r_combobox";
  if (why === "ambiguous") return "ap_r_ambiguous";
  if (why === "no-menu" || why === "no-open" || why === "no-box" || why === "no-pick" || why === "no-options") return "ap_r_nomenu";
  if (why === "menu-not-listbox") return "ap_r_menushape";
  if (why === "被页面擦掉了" || why === "not-kept") return "ap_r_wiped";
  if (why === "no-option" || why === "no-match") return "ap_r_nooption";
  /* 打字式下拉：不先给值就不出候选。这一条以前没有对应的人话，会把内部代号直接摆给用户 */
  if (why === "type-needs-value") return "ap_r_typefirst";
  if (why === "readonly" || why === "disabled" || why === "not-interactive") return "ap_r_readonly";
  if (why === "gone" || why === "frame-gone") return "ap_r_gone";
  /* 第二代那几种。拦提交、验证码、同意条款、敏感项和密码是执行器主动拒绝，不是失败。 */
  if (why === "is-submit" || why === "would-submit" || why === "maybe-submit") return "ap_r_wontsubmit";
  if (why === "password") return "ap_r_password";
  if (why === "captcha") return "ap_r_captcha";
  if (why === "consent") return "ap_r_consent";
  if (why === "sensitive") return "ap_r_sensitive";
  if (why === "no-file" || why === "not-file") return "ap_r_noresume_file";
  if (why.startsWith("ap_r_")) return why;
  return "ap_r_unknown";
}

/**
 * 开始一次代填。
 *
 * 这个函数立刻返回，活在后台跑；进度靠 subscribe 推。界面拿到 run 之后就能画那一屏，
 * 不用等。
 */
/* ---- 谁正在跑 ----------------------------------------------------------------
   代填有两个发起处：作战室那颗「投递」，和对话里的 apply_to_job 工具。原来两处
   各调一次 startAutoApply，各拿一个谁也不知道谁的 run。后果有两个，都真实存在：

     · 从对话里说「帮我投网易那条」，工具确实把整套流程跑起来了，可界面上没有任何
       一格在订阅它——那五步、逐格填了什么、卡在哪一格，全都看不见，他只在几十秒后
       收到一段文字。工具里那句「中途的进度由界面自己订阅」，界面并没有在订阅。
     · 对话里跑着，他再点一次按钮，第二条命令流同时操作同一个扩展标签页。

   这张表让两处认得同一次运行：先问有没有在跑的，有就接管，没有才起。 */
const live = new Map<string, ApplyRun>();

/** 这条机会此刻有没有正在跑（或者跑完了还等着他过目）的代填 */
export function applyRunFor(oppId: string): ApplyRun | undefined {
  return live.get(oppId);
}

/**
 * 要一次代填。已经有一次在跑就把那一次还回来，不重复起。
 * 界面和对话工具都该走这条，不要直接调 startAutoApply。
 */
export function ensureAutoApply(opp: Opportunity, opts: { url?: string } = {}): ApplyRun {
  const cur = live.get(opp.id);
  /* 大多数 blocked 都允许重起；浏览器授权完成后必须另起一轮，旧运行连页面都还没打开。
     但招聘站登录/人机验证不同：页面已经在用户浏览器里，账号会话和已填内容都在那一页。
     这两类如果另开一页，就会把刚完成的登录和页面进度割裂，所以保留当前运行，等界面
     调 resumeAfterUserStep 从同一个标签页继续。 */
  if (cur) {
    const state = cur.state();
    const recoverablePage =
      state.stage === "blocked" &&
      state.tabId != null &&
      state.blocks.some((b) => b === "account" || b === "captcha" || b === "page-stalled");
    if (!["canceled", "failed", "blocked"].includes(state.stage) || recoverablePage) return cur;
  }
  return startAutoApply(opp, opts);
}

/** 这一格为什么空着。按扩展标的 risk 分，各说各的话 */
const RISK_REASON: Record<string, string> = {
  captcha: "ap_r_captcha",
  consent: "ap_r_consent",
  password: "ap_r_password",
  sensitive: "ap_r_sensitive",
};

/** 页面上的类型名 → 界面那一屏用的类型名。界面按后者画控件，不改它的形状 */
const KIND: Record<string, ApplyFieldKind> = {
  text: "text",
  textarea: "textarea",
  select: "select",
  combo: "combobox",
  check: "checkbox",
  radio: "radio",
  file: "file",
  rich: "richtext",
};

type ReusedApplyTab = Pick<ApplyState, "tabId" | "formUrl" | "adapters" | "submitLabel">;

interface ApplyResumeSnapshot {
  artifact: ResumeArtifact | null;
  text: string;
  profileName: string;
  avatar: ReturnType<typeof getWorkspace>["avatar"];
  style: ReturnType<typeof getWorkspace>["sheetStyles"] extends Record<string, infer T> | undefined ? T | undefined : never;
  hidden: string[];
  hiddenSchoolTags: string[];
  language: "zh" | "en";
}

export function captureApplyResume(): ApplyResumeSnapshot {
  const workspace = getWorkspace();
  const artifact = currentResumeArtifact(workspace);
  /* 空正文也是当前 artifact 的确定事实，不得借经历库补成另一份“隐形简历”。 */
  const text = currentResumeText(workspace);
  const key = artifact ? `master:${artifact.documentId}` : "master";
  return {
    artifact: artifact ? { ...artifact } : null,
    text,
    profileName: workspace.profile?.name ?? "",
    avatar: workspace.avatar,
    style: workspace.sheetStyles?.[key] ?? workspace.sheetStyles?.master,
    hidden: [...(workspace.hiddenEntries?.[key] ?? workspace.hiddenEntries?.master ?? [])],
    hiddenSchoolTags: [...(workspace.hiddenSchoolTags?.[key] ?? workspace.hiddenSchoolTags?.master ?? [])],
    language: artifact?.language === "en" ? "en" : "zh",
  };
}

interface StartAutoApplyOptions {
  url?: string;
  reuse?: ReusedApplyTab;
  /** 仅供人工步骤恢复同一运行；新运行不传，由入口捕获。 */
  resumeSnapshot?: ApplyResumeSnapshot;
}

export function startAutoApply(
  opp: Opportunity,
  opts: StartAutoApplyOptions = {}
): ApplyRun {
  let runOpp = opp;
  const resumeSnapshot = opts.resumeSnapshot ?? captureApplyResume();
  const target = (opts.url || opp.portalUrl || opp.jobApplyUrl || opp.url || "").trim();
  const subs = new Set<(s: ApplyState) => void>();
  const ac = new AbortController();

  let st: ApplyState = {
    stage: "idle",
    oppId: opp.id,
    url: target,
    formUrl: "",
    adapters: [],
    tabId: null,
    cells: [],
    attachments: [],
    blocks: [],
    submitLabel: "",
    counts: { total: 0, filled: 0, left: 0 },
    error: "",
    resumeArtifact: resumeSnapshot.artifact ? {
      documentId: resumeSnapshot.artifact.documentId,
      resumeFileId: resumeSnapshot.artifact.resumeFileId,
      revision: resumeSnapshot.artifact.revision,
      ...(resumeSnapshot.artifact.versionId ? { versionId: resumeSnapshot.artifact.versionId } : {}),
      language: resumeSnapshot.artifact.language,
      contentHash: resumeSnapshot.artifact.textHash,
    } : null,
  };

  const emit = (patch: Partial<ApplyState>) => {
    /* cancel 发布后，旧 await 的返回值不得把状态改回 filling/review/submitted。 */
    if (ac.signal.aborted && patch.stage !== "canceled") return;
    st = { ...st, ...patch };
    if (patch.cells || patch.stage) st.counts = count(st.cells);
    for (const f of subs) f(st);
  };

  const stop = (stage: ApplyStage, blocks: ApplyBlock[] = [], error = "") =>
    emit({ stage, blocks: [...new Set([...st.blocks, ...blocks])], error });

  /** 中途被取消时把后台那一页收掉，不留一个开着的空标签页 */
  const shutTab = async () => {
    if (st.tabId != null) await extApplyClose(st.tabId).catch(() => undefined);
  };

  /**
   * 扩展通信本身没有 AbortSignal：一旦 postMessage 发出，等待中的取消无法撤回那条命令。
   * 因此所有页面写操作只能经这一个同步闸门发出：前一个 await 期间点了停止，
   * 恢复执行后会在调 extApplyDo 之前被拦下。返回后再查一次，阻止迟到结果更新投影。
   */
  const applyDoWhileActive = async (tabId: number, steps: ExtDoStep[]) => {
    if (ac.signal.aborted) return null;
    const result = await extApplyDo(tabId, steps);
    return ac.signal.aborted ? null : result;
  };

  /* 界面上的格子编号 ↔ 页面此刻的编号。
     编号是每看一遍页面重新打的，翻过一页旧号就作废。fillOne 靠这张表判断他手上
     那一格现在还指不指得着——指不着就如实说，绝不按旧号填到别的格子上。 */
  let liveAddr = new Map<number, number>();

  /* 交接之后盯那一页有没有提交成功。
     ----------------------------------------------------------------------------
     有界：每五秒一次，最多十分钟（120 轮）。这是唯一可查证的投递证据，别的都只是
     推测；盯不到就停在「已填好，待你提交」，让他自己回答。

     读的是他自己发起的那一页，读法和填表期间同一个（extApplyObserve）。标签页被关、
     扩展被停用、权限被撤都会抛错，抛错就收手——那几种情况下继续重试只会一直失败。 */
  let watching = false;
  const WATCH_EVERY = 5_000;
  const WATCH_ROUNDS = 120;
  async function watchForSubmit() {
    if (watching || st.tabId == null) return;
    watching = true;
    const tab = st.tabId;
    for (let i = 0; i < WATCH_ROUNDS && watching; i++) {
      await new Promise((r) => setTimeout(r, WATCH_EVERY));
      if (!watching) return;
      let obs: Awaited<ReturnType<typeof extApplyObserve>> | null = null;
      try {
        obs = await extApplyObserve(tab);
      } catch {
        // 那一页没了、或者不让读了。停在 handed，不猜
        watching = false;
        return;
      }
      if (!watching || ac.signal.aborted) return;
      if (obs?.notice?.includes("sent")) {
        watching = false;
        emit({ stage: "submitted" });
        return;
      }
    }
    watching = false;
  }

  void (async () => {
    try {
      if (!target) return stop("failed", [], "ap_no_url");
      if (!hasExt()) return stop("blocked", ["no-extension"]);
      /* 网页与扩展是两份独立发布物。先做显式版本握手，再打开任何第三方页面：旧版若
         缺注入边界修复或安全门禁，不能靠“命令刚好还认得”继续执行。 */
      const hello = await extHello();
      if (!extensionVersionAtLeast(hello.version)) return stop("blocked", ["old-extension"]);

      /* 一、适配数据。第二代不靠它认表单了，但它还管用：开页那一步用它判断
         「这张表画完了没有」，等得准就少空等十几秒。它是加速件，不是前提。 */
      emit({ stage: "opening" });
      const rules = await adapterSource(hostOf(target)).catch(() => []);
      if (rules.length) await extApplyPutAdapters(rules).catch(() => undefined);
      if (ac.signal.aborted) return;

      /* 二、后台开这一页。不激活——他手上正在做别的事，一次代填不该抢走他的屏幕。
         登录/验证码回来时复用原标签页：浏览器会话、对方页面的临时状态和已经填过的值
         都留在那里，另开一页会把人工接管前后的任务割成两段。 */
      const opened = opts.reuse?.tabId != null
        ? {
            tabId: opts.reuse.tabId,
            formUrl: opts.reuse.formUrl || target,
            adapters: opts.reuse.adapters,
            submitLabel: opts.reuse.submitLabel,
          }
        : await extApplyOpen(target, groupText("opening"));
      const tabId = opened.tabId;
      if (ac.signal.aborted) return void (await extApplyClose(tabId).catch(() => undefined));
      emit({
        tabId: tabId ?? null,
        formUrl: opened.formUrl || target,
        adapters: opened.adapters ?? [],
        submitLabel: opened.submitLabel || "",
        stage: "reading",
      });
      /* 舞台先装上：从这一刻起那一页四周有一圈绿光、角上一枚标牌，他随时切过去
         都能一眼看出这一页正被我们操作、正在做哪一步。 */
      const stage = (label: string, tab = "", color = "") =>
        tabId != null ? extApplyStage(tabId, label, tab, color).catch(() => undefined) : Promise.resolve();
      await stage(stageText("reading"), groupText("reading"));

      const facts = slotsFromResume(resumeSnapshot.text, resumeSnapshot.profileName);
      /* 主档正文保留工作/实习/项目/教育的结构。这里解析的是启动时冻结的 artifact
         原文，不能让展示摘要或经历库替代事实源。 */
      const resumeFacts = applicationResumeFacts(resumeSnapshot.text);
      const blocks = new Set<ApplyBlock>();
      const cells: ApplyCell[] = [];
      /* 跨轮认同一格靠这个签名。同一页重看一遍不该多出一份，翻到下一页的才是新格子。 */
      const bySig = new Map<string, number>();
      const attachments: ApplyAttachment[] = [];
      const history: string[] = [];
      const entryAttempts = new Set<string>();
      const addAttempts = new Set<string>();
      let entryNoop = false;
      let uid = 0;

      /**
       * 把这一轮看到的清单并进界面上那一列格子，顺带重建编号对照。
       *
       * 回的是要交给模型的那份清单。自绘下拉的选项要展开才看得到，重看一遍是空的——
       * 上一轮问出来的那批在这里补回去，不补它每一轮都在没有选项的情况下瞎猜。
       */
      const sync = (obs: ExtObservation): ExtObsItem[] => {
        liveAddr = new Map();
        const out: ExtObsItem[] = [];
        /* Moka 会固定渲染六段工作经历和多段项目经历，字段名完全相同。优先用观察层
           给出的 DOM 身份；老扩展没有时才按上下文与同名顺序兜底。 */
        const seenSig = new Map<string, number>();
        for (const it of obs.items) {
          if (it.role === "button" || it.role === "link" || it.role === "tab") {
            out.push(it);
            continue;
          }
          const base = it.actionId
            ? `${it.role}|${it.actionId}`
            : `${it.role}|${it.context ?? ""}|${it.group ?? ""}|${it.name}`;
          const ordinal = seenSig.get(base) ?? 0;
          seenSig.set(base, ordinal + 1);
          const sig = `${base}|${ordinal}`;
          let idx = bySig.get(sig);
          if (idx === undefined) {
            idx = cells.length;
            bySig.set(sig, idx);
            const now = (it.value ?? "").trim();
            /* 敏感项两层认：扩展那边按词表标了 risk，这边再按标签认一遍。
               漏标一格就等于替他答了一道只有他有资格答的题。 */
            const sensitive =
              it.risk === "sensitive" ||
              it.risk === "consent" ||
              it.risk === "captcha" ||
              it.risk === "password" ||
              looksSensitive(it.name, "", `${it.group ?? ""} ${it.context ?? ""}`);
            const inactive = it.disabled === true || it.readonly === true;
            cells.push({
              n: uid++,
              label: it.name,
              hint: it.group || it.context || "",
              kind: KIND[it.role] ?? "text",
              required: it.required === true,
              sensitive,
              pickable: it.role === "combo",
              value: now,
              from: "none",
              why: "",
              state: now ? "filled" : sensitive || inactive ? "skipped" : "pending",
              /* 每一类各说各的话。验证码只有他收得到，勾同意是法律行为，
                 跟「涉及个人敏感信息」是三件事，混成一句他就看不懂为什么空着。 */
              reason: now
                ? ""
                : sensitive
                  ? (RISK_REASON[it.risk ?? ""] ?? "ap_r_sensitive")
                  : inactive
                    ? "ap_r_readonly"
                    : "",
              options: (it.options ?? []).map((o) => ({ value: o, label: o })),
            });
          } else {
            const c = cells[idx];
            /* 页面上此刻的值才算数。填进去又被网站擦掉的，这里会变回没填上——
               不回看的话界面上写着「填好了」，人点提交才发现是空的。 */
            const live = (it.value ?? "").trim();
            if (live) {
              c.value = live;
              if (c.state !== "filled") {
                c.state = "filled";
                c.reason = "";
              }
            } else if (
              c.state === "filled" &&
              /* “目前在职”这类布尔项的正确答案可能就是不勾选。DOM 回读为空不是被
                 页面擦掉；工作台已经明确写入“否”时，保留为已核对的完成状态。 */
              !(it.role === "check" && c.from === "workspace" && /^(否|false|off)$/i.test(c.value.trim()))
            ) {
              c.state = "failed";
              c.reason = reasonText("被页面擦掉了");
            }
            if (it.options?.length) c.options = it.options.map((o) => ({ value: o, label: o }));
          }
          const c = cells[idx];
          liveAddr.set(c.n, it.n);
          out.push(c.options.length && !it.options?.length ? { ...it, options: c.options.map((o) => o.label) } : it);
        }

        /* 敏感项按「问题」整组一起标。
           一组勾选框里，「残障」「退伍」认得出，「神经多样性」「难民或移民」认不出——
           可它们跟前两个是同一道题的选项，漏标一个就等于替他答了这道题。同一个问题
           下只要有一格是敏感的，整组都不填。词表永远补不全，这条兜得住补不全的部分。 */
        const badGroups = new Set(cells.filter((c) => c.sensitive && c.hint).map((c) => c.hint));
        if (badGroups.size) {
          for (const c of cells) {
            if (c.sensitive || !c.hint || !badGroups.has(c.hint)) continue;
            c.sensitive = true;
            c.value = "";
            c.from = "none";
            c.state = "skipped";
            c.reason = "ap_r_sensitive";
          }
        }

        emit({ cells: [...cells] });
        return out;
      };

      /** 页面上这一号对应界面上哪一格 */
      const cellAt = (pageN: number): ApplyCell | undefined => {
        for (const [cn, pn] of liveAddr) if (pn === pageN) return cells.find((c) => c.n === cn);
        return undefined;
      };

      /* 三、看一眼、想一步、动一下，循环推进。
         ----------------------------------------------------------------------
         一张普通的表三四轮走完；多页向导、点开才出现的表单、答了甲才冒出乙的表
         要多几轮。上限八轮是为了不空转——够不够填完由每一轮的结果说了算，不由
         我们事先假设这张表长什么样。 */
      /* 25 步一轮。四十轮覆盖 1,000 个动作，长表单不会因为固定轮数被截断；申请入口
         仍单独限制最多八次尝试，避免详情页上几十个重复按钮把成本拖长。 */
      const MAX_ROUNDS = 40;
      const MAX_ENTRY_ATTEMPTS = 8;
      let obs = await extApplyObserve(tabId!);
      if (ac.signal.aborted) return void (await shutTab());
      /* 普通抓取拿不到动态招聘页时，代填这次观察已经读到了浏览器里真实渲染的正文。
         顺手补回机会，后续表单问答也立刻用上；不再让用户退出流程再手工粘贴一遍。 */
      if (!runOpp.jd.trim()) {
        const jd = jobPostingText(obs.text);
        if (jd) {
          updateOpportunity(runOpp.id, { jd });
          runOpp = { ...runOpp, jd };
        }
      }
      let idle = 0;
      let incompletePlans = 0;
      let attemptedFieldAction = false;

      for (let round = 1; round <= MAX_ROUNDS; round++) {
        if (ac.signal.aborted) return void (await shutTab());
        if (obs.url) emit({ formUrl: obs.url });
        const items = sync(obs);

        /* 页面自己已经说明白的，不必再花一趟去问模型 --------------------------
           已经提交成功：立刻停手，如实说。这是万一点错的唯一兜底。
           一个可填控件都没有，又摆着登录墙、人机验证或者已关闭：那就是真正的原因。 */
        if (obs.notice.includes("sent")) {
          blocks.add("sent");
          break;
        }
        /* 超过观察上限时宁可如实交还，也不能只填前 1,000 个后报“完成”。这一档几乎
           只会出现在页面异常或把整站导航误认成表单时，但完成声明必须失败关闭。 */
        if (obs.truncated) blocks.add("page-stalled");
        /* 登录页上往往摆着一两个能填的格子（手机号那一格）。只看「有没有可填控件」
           判不出来，于是会把一张登录表当成申请表交给模型去答——白花一轮，还可能真去
           填他的手机号、点「获取验证码」。所以登录页按网址判，判到就直接停手。 */
        if (obs.notice.includes("account") && obs.login) {
          blocks.add("account");
          break;
        }
        if (!obs.fillable) {
          if (obs.notice.includes("account")) {
            blocks.add("account");
            break;
          }
          if (obs.notice.includes("captcha")) {
            blocks.add("captcha");
            break;
          }
          if (obs.notice.includes("closed")) {
            blocks.add("closed");
            break;
          }
        }

        /* 职位详情页到申请表的第一跳是一个确定、安全的页面动作，不交给模型碰运气。
           扩展已经把「申请职位 / Apply now」标成 enter，并且执行器仍会在页面出现表单
           后拒绝它，所以这里既能治 Moka 首屏漏点，也不会越过最终提交。 */
        const entryCandidates = items.filter(
          (it) =>
            (it.role === "button" || it.role === "link") &&
            it.risk === "enter" &&
            it.disabled !== true &&
            (!obs.fillable || it.entrySafe === true)
        );
        const duplicateOrdinal = new Map<string, number>();
        const entryKeys = new Map<ExtObsItem, string>();
        for (const candidate of entryCandidates) {
          const base = `${candidate.role}|${candidate.name}|${candidate.group ?? ""}`;
          const ordinal = duplicateOrdinal.get(base) ?? 0;
          duplicateOrdinal.set(base, ordinal + 1);
          entryKeys.set(candidate, `${obs.url}|${candidate.actionId || `${base}|${ordinal}`}`);
        }
        const entryKey = (it: ExtObsItem) => entryKeys.get(it)!;
        const entry =
          entryAttempts.size < MAX_ENTRY_ATTEMPTS
            ? entryCandidates.find((it) => !entryAttempts.has(entryKey(it)))
            : undefined;
        if (entry) {
          const sig = entryKey(entry);
          entryAttempts.add(sig);
          emit({ stage: "filling" });
          await stage(stageText("filling"), groupText("filling"));
          const entered = await applyDoWhileActive(tabId!, [{ n: entry.n, do: "click" }]);
          if (!entered) return void (await shutTab());
          const result = entered.results.find((r) => r.n === entry.n);
          /* browser-use 的关键纪律：动作工具回了成功不等于目标成功。点击可能命中响应式
             布局里 pointer-events:none 的同名副本，也可能被站点脚本吞掉；必须重新观察
             URL、控件、登录态和可填字段，看到页面真的变化才算进入。 */
          const outcome = await waitForBrowserActionOutcome(() => extApplyObserve(tabId!), obs, {
            signal: ac.signal,
            /* 进入申请表是一个具体目标。sticky header 因滚动出现/消失只会改变 controls，
               不能算成功；必须看到网址、标题、登录/验证信号或可填字段真的变化。 */
            accept: ({ evidence }) => evidence.some((kind) => ["url", "title", "login", "fillable", "notice"].includes(kind)),
          });
          if (ac.signal.aborted) return void (await shutTab());
          if (outcome.changed) {
            history.push(`第 ${round} 轮：进入申请表「${entry.name}」；页面已响应（${outcome.evidence.join("、")}）`);
            idle = 0;
            obs = outcome.observation;
            continue;
          }
          history.push(
            `第 ${round} 轮：尝试进入申请表「${entry.name}」；页面没有变化` +
              (result?.ok ? "" : `（${result?.why ?? "未执行"}）`)
          );
          entryNoop = true;
          obs = outcome.observation;
          continue;
        }
        if (entryCandidates.length) {
          /* 每个不同入口都试过且页面没有任何可验证变化。不能再把命令“发出去过”包装成
             填写完成，也不能继续重复同一个动作；保留原页面，允许用户接手后原位恢复。 */
          blocks.add("page-stalled");
          break;
        }

        /* 简历有多段经历、页面只渲染一组时，先逐组展开。模型即使忘了点“新增经历”，
           也不能因此把剩余经历藏掉；点击后同样重新观察，只有控件真的增加才算成功。
           一次只点一下，避免页面重绘后旧编号落到别的按钮。 */
        const add = applicationAddAction(items, resumeFacts);
        const addItem = add ? items.find((it) => it.n === add.n) : undefined;
        const addKey = add && addItem ? `${obs.url}|${addItem.actionId || `${addItem.name}|${addItem.context || ""}`}|${add.why}` : "";
        if (add && addItem && !addAttempts.has(addKey)) {
          addAttempts.add(addKey);
          emit({ stage: "filling" });
          await stage(stageText("filling"), groupText("filling"));
          const acted = await applyDoWhileActive(tabId!, [{ n: add.n, do: "click" }]);
          if (!acted) return void (await shutTab());
          const result = acted.results.find((item) => item.n === add.n);
          const outcome = await waitForBrowserActionOutcome(() => extApplyObserve(tabId!), obs, {
            signal: ac.signal,
            accept: ({ evidence }) => evidence.some((kind) => ["controls", "fillable", "url", "title"].includes(kind)),
          });
          history.push(
            `第 ${round} 轮：展开经历「${addItem.name}」；${outcome.changed ? `页面已增加内容（${outcome.evidence.join("、")}）` : `页面没有变化（${result?.why || "未增加"}）`}`
          );
          obs = outcome.observation;
          if (outcome.changed) {
            idle = 0;
            continue;
          }
        }

        emit({ stage: round === 1 ? "reading" : "thinking" });
        await stage(
          stageText(round === 1 ? "reading" : "thinking"),
          groupText(round === 1 ? "reading" : "thinking")
        );
        const unresolvedNow = () =>
          items
            .map((it) => ({ it, cell: cellAt(it.n) }))
            .filter(
              (pair): pair is { it: ExtObsItem; cell: ApplyCell } =>
                !!pair.cell && pair.cell.state !== "filled" && pair.cell.state !== "skipped" && !pair.cell.sensitive
            );
        const beforePlan = unresolvedNow().map(({ it, cell }) => ({ n: it.n, label: cell.label, state: cell.state }));
        const plan = await askStep(runOpp, obs, items, facts, resumeFacts, beforePlan, history, resumeSnapshot.text, ac.signal);
        if (ac.signal.aborted) return void (await shutTab());

        /* 姓名、邮箱等确定事实走代码，不把准确性和覆盖率交给模型自觉。模型如果也返回了
           同一格，以工作台值覆盖；模型漏了则补上。每轮仍最多 25 步，下一轮会继续处理
           剩余字段。 */
        const workspaceNs = new Set<number>();
        const merged: StepAction[] = [];
        for (const it of items) {
          const c = cellAt(it.n);
          if (c?.sensitive || c?.state === "skipped") continue;
          const step = workspaceStep(it, facts);
          if (!step) continue;
          workspaceNs.add(step.n);
          merged.push(step);
        }
        /* 经历事实与基本资料同样由工作台拥有：公司、岗位、时间和描述能确定时由代码
           逐组绑定，模型不得把第二段的字段改写到第一段。 */
        for (const step of applicationFactActions(items, resumeFacts)) {
          if (workspaceNs.has(step.n)) continue;
          workspaceNs.add(step.n);
          const current = cellAt(step.n);
          /* “目前在职=否”在 DOM 里表现为未勾选，回读仍是空。已经按简历核对过就只
             保持占有，不再每轮重复写到上限，也不让模型改成别的答案。 */
          if (current?.state === "filled" && current.from === "workspace") continue;
          merged.push({ n: step.n, do: step.do, value: step.value, on: step.on, why: step.why });
        }
        for (const step of plan.steps) {
          if (workspaceNs.has(step.n)) continue;
          merged.push(step);
        }
        plan.steps = merged.slice(0, 25);
        if (plan.status === "review" && plan.steps.length) plan.status = "act";

        /* 它说只有他本人答得了的，逐格记下来。界面把这些摆进「还要你动手」那一列 */
        for (const lv of plan.leave) {
          const c = cellAt(lv.n);
          if (c && c.state !== "filled") {
            c.state = "skipped";
            if (!c.reason) c.reason = lv.why || "ap_r_needsyou";
          }
        }
        if (plan.leave.length) emit({ cells: [...cells] });

        if (plan.status === "blocked") {
          blocks.add(toBlock(plan.block));
          break;
        }
        if (plan.status === "review" || !plan.steps.length) {
          const unresolved = unresolvedNow();
          if (!unresolved.length) break;
          incompletePlans++;
          history.push(
            `第 ${round} 轮：不能收尾，还有 ${unresolved.length} 个安全字段没有填或说明留空：${unresolved
              .slice(0, 20)
              .map(({ it, cell }) => `[${it.n}]${cell.label}`)
              .join("、")}`
          );
          /* 连续两次仍自报完成，就停止继续花模型调用，但必须把每个漏项如实留下，绝不
             把部分完成包装成“填写完成”。 */
          if (incompletePlans < 2 && round < MAX_ROUNDS) {
            obs = await extApplyObserve(tabId!);
            continue;
          }
          for (const { cell } of unresolved) {
            if (cell.state === "pending") cell.state = "failed";
            if (!cell.reason) cell.reason = "ap_r_unhandled";
          }
          emit({ cells: [...cells] });
          break;
        }
        incompletePlans = 0;
        if (plan.steps.some((step) => !["click", "scroll"].includes(step.do))) attemptedFieldAction = true;

        /* 简历附件：模型只挑「哪一格要简历」，文件由这边给。它读不到他的磁盘，
           也不该读得到。 */
        let pdf: { name: string; b64: string } | null = null;
        if (plan.steps.some((x) => x.do === "upload")) {
          emit({ stage: "attaching" });
          await stage(stageText("attaching"), groupText("attaching"));
          pdf = await resumePdf(resumeSnapshot).catch(() => null);
          if (ac.signal.aborted) return void (await shutTab());
          if (!pdf) blocks.add("no-resume");
        }

        emit({ stage: "filling" });
        await stage(stageText("filling"), groupText("filling"));
        const steps: ExtDoStep[] = [];
        for (const a of plan.steps) {
          const observedRisk = items.find((it) => it.n === a.n)?.risk ?? "";
          if (["password", "captcha", "consent", "sensitive", "submit", "maybe-submit"].includes(observedRisk)) {
            const c = cellAt(a.n);
            if (c && c.state !== "filled") {
              c.state = "skipped";
              c.reason = RISK_REASON[observedRisk] ?? "ap_r_sensitive";
            }
            continue;
          }
          if (a.do === "upload") {
            if (!pdf) {
              const c = cellAt(a.n);
              if (c) {
                c.state = "failed";
                c.reason = "ap_r_noresume_file";
              }
              attachments.push({ n: a.n, label: c?.label ?? "", name: "", ok: false, reason: "ap_r_noresume_file" });
              continue;
            }
            steps.push({ n: a.n, do: "upload", file: { name: pdf.name, mime: "application/pdf", b64: pdf.b64 } });
            continue;
          }
          steps.push({ n: a.n, do: a.do, value: a.value, on: a.on });
        }

        const res = steps.length ? await applyDoWhileActive(tabId!, steps) : { results: [], url: "" };
        if (!res) return void (await shutTab());

        let good = 0;
        const notes: string[] = [];
        for (const r of res.results) {
          const a = plan.steps.find((x) => x.n === r.n);
          if (r.ok) good++;
          const c = cellAt(r.n);
          if (a?.do === "upload") {
            attachments.push({
              n: r.n,
              label: c?.label ?? "",
              name: pdf?.name ?? "",
              ok: r.ok,
              reason: r.ok ? "" : reasonText(r.why ?? ""),
            });
            if (c) {
              c.state = r.ok ? "filled" : "failed";
              if (r.ok) c.value = pdf?.name ?? c.value;
              c.reason = r.ok ? "" : reasonText(r.why ?? "");
            }
            continue;
          }
          if (a?.do === "click" || a?.do === "scroll") {
            /* 点不动要留痕：拒点提交是设计，点不着才是问题，两种都要让下一轮知道，
               否则它会一遍遍点同一颗按钮直到轮次用完。 */
            if (!r.ok) notes.push(`[${r.n}] 点不了：${r.why ?? ""}`);
            continue;
          }
          if (!c) continue;
          if (r.ok) {
            c.state = "filled";
            c.value = r.got || a?.value || c.value;
            c.from = workspaceNs.has(r.n) ? "workspace" : "model";
            c.why = a?.why ?? "";
            c.reason = "";
          } else {
            c.state = "failed";
            c.reason = reasonText(r.why ?? "");
            /* 选项对不上时扩展会把真实选项回给我们。存到格子上，下一轮连同清单一起
               交上去它就能照着选——不存的话它下一轮还是照原样再猜一次。 */
            if (r.options?.length) c.options = r.options.map((o) => ({ value: o, label: o }));
            notes.push(
              `[${r.n}] ${c.label}：${r.why ?? "没成"}` +
                (r.options?.length ? `，可选：${r.options.slice(0, 20).join(" / ")}` : "")
            );
          }
        }
        emit({ cells: [...cells], attachments: [...attachments] });

        /* 这一轮的数报到标签栏上。只改那一格，不动页面里那枚标牌——标牌上该写的还是
           「正在填写」，重注一遍只会让它闪一下、指针白跑一趟。 */
        const done = count(cells).filled;
        if (done) await stage("", tr(uiLang(), "ap_g_filled", { n: done }));

        history.push(
          `第 ${round} 轮：${plan.note || plan.read || "动了几处"}；${steps.length} 步成 ${good} 步` +
            (notes.length ? `；没成的：${notes.join("；")}` : "")
        );

        /* 连着两轮一步都没成，再问一遍也是同一个答案。停下来交给他，别空转到上限。 */
        idle = good ? 0 : idle + 1;
        if (idle >= 2) {
          for (const { cell } of unresolvedNow()) {
            if (cell.state === "pending") cell.state = "failed";
            if (!cell.reason) cell.reason = "ap_r_unhandled";
          }
          emit({ cells: [...cells] });
          break;
        }

        obs = await extApplyObserve(tabId!);
      }

      /* 四、收尾。
         “可选”不等于“可以悄悄漏掉”。凡是页面允许填写、且不是只读或已消失的字段，
         都必须进入已填 / 明确留给本人 / 真实失败三种结论之一，并在 left 里如实呈现。 */
      const totals = count(cells);
      const left = totals.left;
      const requiredLeft = cells.some((c) => c.required && c.state !== "filled" && !inactiveCell(c));
      /* 零格填成、也没有任何必填项时，绝不能把一个页头搜索框或别的导航噪声包装成
         「填写完成」。真正的申请表至少会提供可填进展或明确需要本人处理的必填项；
         两者都没有就失败关闭，交给页面识别层继续修，而不是报一条假的成功。 */
      const HARD: ApplyBlock[] = ["account", "captcha", "closed", "no-form", "page-stalled"];
      /* 页面可能给出超过轮次上限的重复入口。循环耗尽时如果所有尝试都没有目标级结果，
         仍然是可恢复的页面停滞，不得退回“没有申请表”或任何完成态。 */
      if (entryNoop && !totals.filled && !left && !blocks.size) blocks.add("page-stalled");
      const onlyUnverifiedOptionalNoise = !totals.filled && !requiredLeft && !attemptedFieldAction;
      if ((!totals.total || onlyUnverifiedOptionalNoise) && ![...blocks].some((b) => HARD.includes(b))) {
        blocks.add("no-form");
      } else if (left) {
        blocks.add("needs-you");
      }

      /* 一格都没填上、而且卡在只有他能过的那几种上：这不是「填完了请过目」，
         照实报成走不下去。反过来，表填掉了九成、只是页面上还摆着一道人机验证，
         那就照常交接——那一道本来就只能他自己过。 */
      if (blocks.has("sent") || (!count(cells).filled && [...blocks].some((b) => HARD.includes(b)))) {
        /* 走不下去了，标签栏转黄。他多半正在别的标签页上，余光里那一格由绿变黄，
           比任何一句话都先到。 */
        await stage("", tr(uiLang(), "ap_g_blocked"), "yellow");
        if (ac.signal.aborted) return void (await shutTab());
        emit({ cells: [...cells], attachments: [...attachments] });
        return stop("blocked", [...blocks]);
      }

      await stage(
        stageText(left ? "reviewLeft" : "review"),
        left ? tr(uiLang(), "ap_g_needsyou") : tr(uiLang(), "ap_g_done", { n: count(cells).filled }),
        left ? "yellow" : "green"
      );
      if (ac.signal.aborted) return void (await shutTab());
      emit({ stage: "review", cells: [...cells], attachments: [...attachments], blocks: [...blocks] });
    } catch (e) {
      if (ac.signal.aborted) return;
      /* 还差一次授权不是出错：照实说成「等你允许」，界面才能给出那一颗按钮。 */
      if (e instanceof ExtError && e.kind === "need-permission") return stop("blocked", ["no-permission"]);
      /* 助手装着旧版：新命令它认不出，回的是 unknown command。这不是出错，是他还没在
         浏览器里刷新那个扩展——本机加载的扩展改了代码不会自己生效。照实说成「版本过低」，
         界面才给得出「去刷新一下」那句话；报成一句笼统的失败，他只会以为产品坏了。 */
      if (e instanceof ExtError && /unknown command/i.test(e.message)) return stop("blocked", ["old-extension"]);
      stop("failed", [], errTag(e));
    }
  })();

  const run: ApplyRun = {
    state: () => st,
    subscribe(fn) {
      subs.add(fn);
      fn(st);
      return () => subs.delete(fn);
    },
    async handOff(beforePublish) {
      if (ac.signal.aborted) return;
      if (st.tabId != null) await extApplyFront(st.tabId);
      if (ac.signal.aborted) return;
      beforePublish?.();
      if (ac.signal.aborted) return;
      /* 交接不等于投出去了。
         --------------------------------------------------------------------
         原来这里把运行从表里删掉，产品此后对那一页一无所知，界面只好拿「交接」
         这个动作当投递——而那一刻表单还摆在屏幕上，提交键一次没被按过。

         现在交接之后进 handed，并且盯着那一页看：扩展本来就读得出「提交成功」
         （pageObserve 的 notice 里有 sent），只是这条信号原先只在填表循环内部
         用来紧急停手，交接之后再也不采。这是唯一可查证的投递证据，采它。

         盯是有界的：每五秒一次，最多十分钟。超时、标签页被关、扩展被停用、权限被
         撤，一律停在 handed，绝不猜。 */
      emit({ stage: "handed" });
      void watchForSubmit();
    },
    async takeOver() {
      if (ac.signal.aborted) return;
      if (st.tabId != null) await extApplyFront(st.tabId);
    },
    async resumeAfterUserStep() {
      if (st.stage !== "blocked" || st.tabId == null) return null;
      const waitingFor = st.blocks.includes("account")
        ? "account"
        : st.blocks.includes("captcha")
          ? "captcha"
          : st.blocks.includes("page-stalled")
            ? "page-stalled"
            : "";
      if (!waitingFor) return null;

      /* 只读复检，不碰账号、密码、验证码，也不刷新页面。用户在招聘网站自己的页面完成
         登录/验证；这里仅确认那道门是否已经消失。刷新可能清掉短信验证码或多页表单进度，
         因而宁可继续等待，也不替第三方网站做猜测性的导航。 */
      const obs = await extApplyObserve(st.tabId).catch(() => null);
      if (!obs || ac.signal.aborted) return null;
      if (waitingFor === "account" && (obs.login || obs.notice.includes("account"))) return null;
      /* 验证控件有时完成后仍留在 DOM 里。只要申请表的安全字段已经出现，就恢复通用
         填写；执行层仍会把 captcha 风险项留空。若仍然只有验证页，则继续等待用户。 */
      if (waitingFor === "captcha" && obs.notice.includes("captcha") && !obs.fillable) return null;
      /* 用户接手“页面没有响应”的情况后，只在申请字段、登录/验证/关闭信号或新网址出现
         时恢复。页面仍原样停着就继续等待，不另开标签、不重复点同一处。 */
      if (
        waitingFor === "page-stalled" &&
        !obs.fillable &&
        !obs.notice.some((kind) => ["account", "captcha", "closed", "sent"].includes(kind)) &&
        (!obs.url || obs.url === st.formUrl)
      )
        return null;

      watching = false;
      return startAutoApply(runOpp, {
        url: obs.url || st.formUrl || st.url,
        reuse: {
          tabId: st.tabId,
          formUrl: obs.url || st.formUrl || st.url,
          adapters: st.adapters,
          submitLabel: st.submitLabel,
        },
        resumeSnapshot,
      });
    },
    /** 他回答完「投了没有」之后收尾：撤掉那一页上的标牌，把这次运行从表里摘掉。 */
    async finish() {
      watching = false;
      if (st.tabId != null) await extApplyStage(st.tabId, "", "", "", true).catch(() => undefined);
      if (live.get(opp.id) === run) live.delete(opp.id);
    },
    /**
     * 他改了某一格，重填那一格。
     *
     * 自绘下拉要走 extApplyPick，不能走赋值。
     * ------------------------------------------------------------------------
     * 扩展对 role=combobox 一律拒填并回 combobox（见文件头那段实测记录：Greenhouse
     * 那张表十六个选择题全是自绘控件，赋值之后 el.value 看着对，对方框架收不到）。
     * 而最需要人工改的恰恰就是这类格子——界面还专门把它们的真实选项拉回来渲染成
     * 下拉请他挑，挑完点「重新填写」必定原样再失败一次，这个编辑控件对它主要服务的
     * 那类格子等于无效。按 pickable 分流之后两类都填得进去。
     */
    async fillOne(n, value) {
      if (st.tabId == null || ac.signal.aborted) return false;
      const cell = st.cells.find((c) => c.n === n);
      /* 编号每看一遍页面重新打一次，翻过页的旧号指不着东西了。指不着就如实说，
         绝不拿旧号去填——那会把他改的这个值写到另一格里，而且不报错。 */
      const at = liveAddr.get(n);
      if (at === undefined) {
        emit({
          cells: st.cells.map((c) => (c.n === n ? { ...c, state: "failed", reason: "ap_r_gone" } : c)),
        });
        return false;
      }
      /* 三类控件三种填法。自绘下拉和单选组都走「按选项选中」，赋值对它们没用——
         对方的框架收不到，提交时是空的。 */
      const step: ExtDoStep =
        cell?.kind === "combobox" || cell?.kind === "radio"
          ? { n: at, do: "choose", value }
          : cell?.kind === "checkbox"
            ? { n: at, do: "check", on: !!value && value !== "off" }
            : { n: at, do: "fill", value };
      const r = await applyDoWhileActive(st.tabId, [step]).catch(() => null);
      if (!r || ac.signal.aborted) return false;
      const hit = r?.results?.[0];
      const ok = hit?.ok === true;
      emit({
        cells: st.cells.map((c) =>
          c.n === n
            ? {
                ...c,
                value: ok ? hit?.got || value : c.value,
                from: "workspace",
                state: ok ? "filled" : "failed",
                reason: ok ? "" : reasonText(hit?.why ?? ""),
                /* 选项对不上时把真实选项换上去，他下一次就能从对的那一批里挑 */
                options: hit?.options?.length ? hit.options.map((o) => ({ value: o, label: o })) : c.options,
              }
            : c
        ),
      });
      return ok;
    },
    async cancel() {
      ac.abort();
      watching = false;
      const id = st.tabId;
      emit({ stage: "canceled" });
      if (live.get(opp.id) === run) live.delete(opp.id);
      if (id != null) await extApplyClose(id).catch(() => undefined);
    },
  };
  live.set(opp.id, run);
  return run;
}

function count(cells: ApplyCell[]): { total: number; filled: number; left: number } {
  const counted = cells.filter((c) => !inactiveCell(c));
  const total = counted.length;
  const filled = counted.filter((c) => c.state === "filled").length;
  /* 可选但可回答的经历、教育、作品链接同样是申请内容。只数 required 会把大量漏填
     隐藏成“完成”，因此 left 必须覆盖所有未填的可操作字段；敏感项也要如实留给本人。 */
  const left = counted.filter((c) => c.state !== "filled").length;
  return { total, filled, left };
}

/** 页面不允许修改或已经消失的格子不属于待填范围。 */
function inactiveCell(c: ApplyCell): boolean {
  return c.state !== "filled" && (c.reason === "ap_r_readonly" || c.reason === "ap_r_gone");
}

/* ---- 简历附件 ---------------------------------------------------------------- */

/**
 * 把简历导成 PDF，转成 base64 交给扩展（消息通道只过得了 JSON）。
 *
 * 为什么是 PDF 不是 Word：招聘系统绝大多数收 PDF。以前这边只有 Word，PDF 走
 * 浏览器打印，拿不到文件对象——附件那一步就没东西可传，整条流程的价值掉一半。
 * 现在 lib/resume-pdf.ts 给的是真 Blob。
 */
async function resumePdf(snapshot: ApplyResumeSnapshot): Promise<{ name: string; b64: string } | null> {
  const text = snapshot.text;
  if (!text.trim()) return null;
  const [{ createResumePdfBlob }, { parseResume: parse }, { resumeArtifactsNeedWatermark }] = await Promise.all([
    import("./resume-pdf"),
    import("./resume-doc"),
    import("./resume-artifact-access"),
  ]);
  const doc = parse(text);
  /* 版式按这条机会的那一份；他没为这条机会调过就用主档那一份。
     藏起来的经历也要跟着藏——纸上是什么样，投出去的就该是什么样。 */
  const blob = await createResumePdfBlob({
    doc,
    style: snapshot.style ?? SHEET_FALLBACK,
    hidden: new Set(snapshot.hidden),
    hiddenSchoolTags: new Set(snapshot.hiddenSchoolTags),
    avatar: snapshot.avatar ?? null,
    language: snapshot.language,
    watermark: resumeArtifactsNeedWatermark(),
  });
  const name = `${(snapshot.profileName || doc.name || "简历").replace(/[/\\:*?"<>|]/g, "-")}.pdf`;
  return { name, b64: await toB64(blob) };
}

/* 没调过版式时用的那一档。和排版稿组件里的默认值是同一套数，改那边要改这边 */
const SHEET_FALLBACK = {
  font: "serif" as const,
  size: 10.5,
  lh: 1.6,
  pad: 18,
};

async function toB64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  /* 一次 btoa 整个数组会爆栈（几百 KB 的 PDF 就有几十万个字符），分块拼 */
  const step = 0x8000;
  for (let i = 0; i < buf.length; i += step) {
    s += String.fromCharCode(...buf.subarray(i, i + step));
  }
  return btoa(s);
}
