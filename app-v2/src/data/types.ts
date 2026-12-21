export type Stage =
  | "sourced"
  | "matched"
  | "tailored"
  | "applied"
  | "screening"
  | "interviewing"
  | "offer"
  | "closed";

export type Risk = "low" | "medium" | "high";

export interface FitFactor {
  label: string;
  score: number; // 0..100
  note: string;
}

export interface RoundEntry {
  id: string;
  kind: "debrief" | "prep" | "mock" | "note";
  round: string; // "R1", "R2", "Recruiter"
  title: string;
  date: string; // ISO or display
  when: string; // relative
  summary: string;
  body?: string[];
}

export interface PredictedQuestion {
  q: string;
  why: string; // who asks / why
  depth: "warm-up" | "core" | "senior";
  ready: boolean;
}

export interface SourceRef {
  label: string;
  kind: "web" | "jd" | "atlas" | "recruiter" | "story" | "script" | "resume";
  date?: string;
  confidence?: "high" | "medium" | "low";
}

export interface Opportunity {
  id: string;
  company: string;
  /**
   * 来源里原样出现的品牌／业务名。比如来源写「微信」时，company 归一为「腾讯」，
   * 这里保留「微信」，既能追溯识别依据，也不会破坏用户提供的原文。
   */
  companySourceName?: string;
  companyShort: string; // 2-3 char mark
  markHue: string; // css var name suffix or hex
  role: string;
  location: string;
  remote?: string;
  source: string;
  url?: string;
  /** 招聘系统稳定身份及申请事实，避免同名岗位覆盖、也避免之后只能靠标题猜。 */
  jobStableIdentity?: string;
  jobStableIdentities?: string[];
  jobApplyUrl?: string;
  jobDeadlineAt?: string;
  jobEmploymentType?: string;
  jobSourceRefs?: Array<{
    source: string;
    sourceLabel: string;
    id: string;
    url: string;
    applyUrl?: string;
    values?: Partial<Record<"company" | "role" | "location" | "remote" | "employmentType" | "comp" | "postedAt" | "deadlineAt" | "url" | "applyUrl", string>>;
  }>;
  /** “同一岗位”合并后保留每个来源出现过的全部事实值。 */
  jobFactValues?: Partial<Record<"company" | "role" | "location" | "remote" | "employmentType" | "comp" | "postedAt" | "deadlineAt" | "url" | "applyUrl", string[]>>;
  /** 保存前人工核对的可追溯决定；不把一次确认压扁成一个布尔值。 */
  jobReview?: {
    reviewedAt: string;
    fieldChoices: Partial<Record<"company" | "role" | "location" | "remote" | "employmentType" | "comp" | "postedAt" | "deadlineAt" | "url" | "applyUrl", string>>;
    duplicateChoices: Record<string, "same" | "not-duplicate" | "save-separately">;
  };
  stage: Stage;
  fit: number; // 0..100
  fitFactors: FitFactor[];
  /** 搜索阶段产生的可解释匹配事实；管线展示与排序均由这一记录归一，不再各猜一次。 */
  jobMatch?: {
    score: number;
    label: string;
    note: string;
    gap?: string;
    assessedAt: string;
    /** Exact resume deliverable used for this assessment; absent legacy matches are stale. */
    resumeArtifactId?: string | null;
  };
  comp: string;
  updated: string; // relative
  /**
   * 真实修改时间（ISO）。上面那个 `updated` 是给人看的相对说法（「18 分钟前」），
   * 还跟着中英切换变，没法比先后——跨设备合并要判断谁更新，只能靠这个。
   * 示例数据没有这个字段：它们不是谁改出来的，合并时永远让位给真实改动。
   */
  updatedAt?: string;
  nextAction: { label: string; verb: string; due?: string; agentic?: boolean };
  /** 下一步截止时间的权威 ISO 值；nextAction.due 只保留兼容旧存档的展示文本。 */
  dueAt?: string;
  /** 管线里的私有备注。此前只在表格组件里临时扩类型，别的页面无法可靠保留。 */
  note?: string;
  risk: { level: Risk; label: string };
  tags: string[];
  jd: string;
  /**
   * 用户最近一次补录或修改招聘信息原文的时间。匹配结果早于它时必须标为待更新，
   * 不能继续把旧 JD 算出的分数当成当前结论。
   */
  jdUpdatedAt?: string;
  requirements: RequirementMatch[];
  research: ResearchItem[];
  questions: PredictedQuestion[];
  rounds: RoundEntry[];
  artifacts: { label: string; kind: string; status: "ready" | "draft" | "stale" | "missing"; updated?: string }[];
  timeline: { date: string; event: string }[];
  starred?: boolean;
  /**
   * 随版本自带的示例条目。界面上要明确标出，而且用户一有自己的数据就让位——
   * 不标就是拿虚构公司冒充他投过的岗位，那会误导人。
   */
  sample?: boolean;
  /** 归档前它停在哪个阶段。取消归档要回到原处，不能一律扔回「刚收进」 */
  prevStage?: Stage;
  /**
   * 招聘系统里查这次申请状态的那个网址。和 url（岗位原始链接）是两回事：投完之后
   * 拿到的是「我的申请」那一页，很多公司的岗位链接不会跳到它。浏览器助手按这个
   * 网址去后台打开、读状态（见 lib/ext.ts）。
   */
  portalUrl?: string;
  /** 正在后台生成（贴完职位描述先落一条空壳，生成好了再填满） */
  generating?: boolean;
  /** 生成失败留下原因，界面据此给重试入口，而不是留一条永远空着的机会 */
  genError?: string;
  /**
   * 这条机会上一次判断契合度的时间（ISO）。用来发现「材料后来变过、这个分是旧的」。
   * 不能拿 updatedAt 顶替：改个阶段也会动那个字段，那样每次改阶段都会误报过时。
   */
  matchedAt?: string;
  /**
   * 投出去的那一天（ISO）。管线的「投递日」那一列和「按投递日排序」读它。
   * 由 updateOpportunity 在阶段第一次进 applied 时写，不由界面各处自己记——各处
   * 自己记就一定漏，那一列会永远是「—」，排序永远不动。
   */
  appliedAt?: string;
  /**
   * 申请表填好、页面交到他手里的那一刻（ISO）。
   *
   * 和 appliedAt 是两件事：这一个说「我们做完了」，那一个说「他投出去了」。只有前者
   * 的机会是正常状态，界面上写「已填好，待你提交」。
   *
   * 2026-08-21 之前没有这个字段，代填把标签页切到前台就直接把阶段推成「已投递」——
   * 那一刻表单还摆在屏幕上、提交键一次没被按过。产品说了一件没发生的事，而举证责任
   * 落在用户身上：他得先发现产品报错了，才知道要去改。
   */
  handedAt?: string;
  /**
   * 这条投递的依据是谁给的。user＝他自己确认的，page＝申请页面自己显示了提交成功，
   * mail＝从确认邮件认出来的，manual＝他直接改的阶段。
   *
   * 记下来是为了让「已投递」这三个字始终有出处。没有这一项的历史数据依据不明，
   * 不去猜、也不程序化改写。
   */
  appliedBy?: "user" | "page" | "mail" | "manual";
  /**
   * 用户确认过的目录岗位 id（岗位地图那一侧）。
   * 由他从候选里点一下选定，不由程序按名字猜——认错岗位会把不相干的面试情报
   * 摆在他面前，而他正拿着这些准备面试。见 lib/atlas-link.ts。
   */
  atlasRoleId?: string;
}

export interface RequirementMatch {
  requirement: string;
  weight: "must" | "strong" | "nice";
  status: "strong" | "partial" | "gap";
  evidence?: string;
  storyId?: string;
}

export interface ResearchItem {
  title: string;
  body: string;
  source: SourceRef;
}

export interface StorySource {
  artifactId: string;
  documentId: string;
  revision: number;
  label: string;
  excerpts: string[];
}
export interface StoryImportPlan {
  kind: "new" | "update" | "existing" | "conflict";
  targetId?: string;
  signature: string;
  reason?: "identity" | "metrics" | "ambiguous";
}
export interface StoryImportDraft {
  id: string;
  updatedAt: string;
  status: "running" | "review" | "applied" | "failed" | "canceled" | "discarded";
  operationId: string;
  source: StorySource & { text: string };
  candidates: Story[];
  choices: Record<string, { selected: boolean; reviewed: boolean; signature: string; separate?: boolean; replaceExisting?: boolean }>;
  rejected: number;
  processedCandidates?: string[];
  error?: string;
  receipt?: { created: string[]; updated: string[]; skipped: number; before: Story[]; after: Story[]; candidateIds?: string[]; undone?: boolean };
  conversation?: { threadId: string; msgId: string; callId?: string };
}

export interface Story {
  id: string;
  /** Source snapshots are evidence, not generated advice. Older records may lack these. */
  sources?: StorySource[];
  /** Explicit human confirmation of an import or conflict replacement. */
  confirmedAt?: string;
  /** 同 Opportunity.sample */
  sample?: boolean;
  title: string;
  org: string;
  period: string;
  /** @deprecated 界面上已经不显示了（2026.08.09 撤掉「证据强度」那一列）。
      字段留着只为读得动老工作台的数据，新写的经历不再产出它。 */
  strength?: "strong" | "medium" | "thin";
  bestFor: string[];
  risk?: string;
  facts: string[];
  metrics: { value: string; label: string; source?: string }[];
  tellAs: string;
  avoid: string;
  traps: string[];
  /** 最后改动时间。同步时两台都有同一条经历时按它判谁新——缺了它，另一台那份没改过的
      旧版会把这台刚改好的盖回去（见 lib/sync.ts 合并经历那一段）。老工作台里没有这个
      字段，缺就当最旧。 */
  updatedAt?: string;
}

/* Atlas types moved to src/data/atlas.ts (industry operating maps). */

export interface AgentRun {
  id: string;
  title: string;
  target: string; // primary subject (e.g. the company)
  targetSub?: string; // muted qualifier (e.g. the role) — rendered as hierarchy, not a middot
  progress: number; // 0..100
  state: "running" | "waiting" | "done" | "failed";
  steps: { label: string; state: "done" | "active" | "todo" | "wait" }[];
  eta?: string;
  parallel?: number;
  /** 成品正文。起草类任务边生成边填，跑完整段留在卡上，可复制 */
  result?: string;
  /** 这一趟用了哪些材料，一句话。诚实的依据说明，不是编出来的置信度 */
  used?: string;
  /** 失败的原始异常。显示时经 err-text 翻成人话，不把内部措辞抖给用户 */
  error?: unknown;
  /** 成品是一条机会时填它，卡上「打开机会」直达 */
  oppId?: string;
}

/* ---- 真任务：交给 Greenroom 的活 ------------------------------------------------
   运行卡不再由计时器驱动。一个任务 = 若干步骤标签 + 一个真正干活的 job；
   job 每进一个真实阶段喊一次 step，边生成边 append，跑完的返回值铺回卡上。 */

export interface JobCtl {
  /** 第 i 步开始了。之前的步骤记为完成，进度条按步数走 */
  step: (i: number) => void;
  /** 追加一段成品正文（流式起草用） */
  append: (text: string) => void;
  /** 改卡上的其它字段（抽取出公司名后回填 target 这类） */
  set: (patch: Partial<AgentRun>) => void;
  /** 用户把卡撤了就中断，别在后台白烧 token */
  signal: AbortSignal;
  /** 同一用户动作下的任务身份；内部模型步骤只派生子 operation，不另开计费边界。 */
  operation: { operationId: string; userOperationId: string };
  /** 异步任务每次写入工作区前重新核对运行权，阻止停止后的迟到回调落盘。 */
  commit: <R>(effect: () => R) => R;
}

export interface JobSpec {
  title: string;
  target: string;
  targetSub?: string;
  /** 任务产物属于哪条机会；运行时用它做幂等键并生成产物入口。 */
  oppId?: string;
  steps: string[];
  used?: string;
  /** 服务端注册的复合计费工作流；限制允许的子端点、步骤顺序与次数。 */
  workflowKind?: "jd" | "job";
  /** 从 Agent 工具进入时由统一执行器注入，界面任务则由运行时在真正开跑时创建。 */
  operation?: { operationId: string; userOperationId: string };
  /** 工具挂载任务所属 Agent turn 的停止信号；界面独立任务不传。 */
  parentSignal?: AbortSignal;
  /** 被停止或整轮超时时，在该 attempt 仍拥有运行权时同步清理持久投影。 */
  onAbort?: () => void;
  job: (ctl: JobCtl) => Promise<{ result?: string; oppId?: string } | void>;
}

export interface NextAction {
  id: string;
  /** 不指向某条机会、而是指向某个界面的行动项（如「去找岗位」）用它 */
  to?: string;
  when: string;
  tag: "now" | "today" | "new" | "soon";
  company?: string; // muted eyebrow above the title
  title: string;
  meta: string; // one plain fact
  flag?: string; // short status rendered as a pill (not chained into meta)
  flagTone?: "warn" | "info" | "signal";
  verb: string;
  agentic?: boolean;
  oppId?: string;
}

export interface LiveTurn {
  speaker: "them" | "me";
  text: string;
  t: string;
  question?: boolean;
}

export interface LiveAnswer {
  question: string;
  oneLiner: string;
  sayNow: string[];
  ifPushed: string[];
  askBack: string;
  sources: SourceRef[];
  confidence: number; // 0..100
}

/**
 * 排版稿的版式档位。存进工作区，所以类型放这里——它是要落盘的数据，
 * 不只是组件的显示状态。默认值与「压进一页」的档位在 components/ResumeSheet.tsx。
 *
 * 为什么按版本各存一份（键见 store 的 sheetStyles）：一份定制版本为了塞进一页
 * 把字号调小，不该把主档的字号也跟着改掉——那是两份要分别投出去的稿子。
 */
export type AvatarShape = "circle" | "square" | "rounded";
export type ResumeLanguage = "zh" | "en";

/**
 * 简历正文使用的字体方案。
 *
 * `serif` / `sans` 是旧工作区与模板仍会读到的语义档位；渲染时按简历语言分别
 * 解释为中文宋/黑体或英文 Times/Arial。新选择写入带语言前缀的明确值，避免把
 * 中文字体和英文字体混在同一份清单里。
 */
export type ResumeFont =
  | "serif"
  | "sans"
  | "zh-song"
  | "zh-hei"
  | "zh-kai"
  | "zh-fangsong"
  | "en-charter"
  | "en-times"
  | "en-arial"
  | "en-georgia"
  | "en-garamond"
  | "en-calibri"
  | "en-helvetica"
  | "en-xcharter";

export interface SheetStyle {
  /** 按当前简历语言解释的字体方案；旧的 serif / sans 值继续兼容。 */
  font: ResumeFont;
  /** 正文字号，pt */
  size: number;
  /** 行距倍数 */
  lh: number;
  /** 页边距，mm */
  pad: number;
  /**
   * “智能一页”写入的垂直节奏倍率。它只调整模块、条目和要点之间的留白，
   * 不改变用户选择的字体、标题样式或条目结构；未设置即 1。
   */
  fitRhythm?: number;
  /** 智能一页对抬头、模块、条目、要点分别计算的留白倍率。旧数据继续回退到 fitRhythm。 */
  fitHeaderRhythm?: number;
  fitSectionRhythm?: number;
  fitEntryRhythm?: number;
  fitBulletRhythm?: number;
  /**
   * 模板级排版基线。它不是一个额外的“锁定样式”：字体、字号、行距、边距和各项
   * 布局仍由同一套控件逐项覆盖。这个键只承载无法用单个通用数值表达的成熟模板
   * 细节（例如英文商务简历上下／左右边距的比例与紧凑节奏）。
   *
   * 没有这个键的历史版式继续按原规则渲染；因此升级英文默认版不会改动中文默认，
   * 也不会覆盖用户已经保存的自定义版式。
   */
  layoutProfile?: "en-business";
  /** 正文两端对齐。中文简历右边界不齐在纸上很显眼 */
  justify?: boolean;
  /**
   * 基本信息与求职意向那几格在纸上怎么显示。
   *
   * 超级简历把这一项做成六档全局开关（他们的 `show_attr_name`，0–5）。同一件事
   * 我们这边是：主档里存的永远是「性别：男」这样带标签的一行，怎么印由这一档决定。
   *
   * · text  性别：男     —— 默认，正式表格的写法
   * · plain 男           —— 只留值，联系方式那种一条线的排法
   * · dot   · 男
   * · box   男（细线框）
   * · tag   男（浅底色块）
   *
   * 没做「图标」那一档：性别和身高勉强找得到图标，政治面貌、民族、籍贯找不到，
   * 硬配一个不相干的图标比不配更糟。
   */
  attrLabel?: "text" | "plain" | "dot" | "box" | "tag";
  /**
   * 强调色。作用在姓名和模块标题那条线上，其余一律保持打印安全的黑。
   *
   * 超级简历为此开了十个键（theme_color、title_color、head_module_color、
   * skill_color、profile_color、top_line_color 各一个，外加四个 *_select_color
   * 开关）。那是历史包袱：允许每个部件各染各的色，结果是用户能配出一份花稿。
   * 一个强调色加一条「它作用在哪」的规矩，比十个键更难配丑，也更像一份简历。
   *
   * 取值是几个印在纸上不发飘的深色，没有取色器。undefined = 黑，与现在完全一致。
   */
  accent?: "ink" | "crimson" | "indigo" | "pine" | "plum" | "clay";
  /**
   * 模块标题的形态。旧的五档，只为读得懂已经存下来的工作区而保留。
   *
   * 新写入一律用下面的 titleFace + titleEdge 两个键；这一档只在两个新键都缺席时
   * 生效，换算见 components/ResumeSheet.tsx 的 resolveTitle。用户动一下模块标题，
   * 这一档就被摘掉，不会两套并存。
   *
   * @deprecated 用 titleFace / titleEdge
   */
  titleStyle?: "rule" | "plain" | "block" | "side" | "center";
  /**
   * 模块标题的「族」：这几个字本身长什么样。
   *
   * 和下面的 titleEdge（收边）相乘。超级简历的 51 种模块标题是 14 个族 × 4 种收边
   * 减 7 个无效组合，逐条手写 CSS；我们把同一件事拆成两个键，7 × 6 = 42 去掉 14 个
   * 无效组合还剩 28 档，CSS 只多了族和收边各自的那几条，没有乘法。
   *
   * · plain  纯字 —— 默认，只有字
   * · bold   加粗放大
   * · wide   疏排（字距拉开，中文简历常见的「专 业 技 能」）
   * · caps   大写。中文标题上它只剩字距，英文版才看得出差别，所以文案里写明「英文」
   * · center 居中
   * · fill   反白：字扣在整条实色块上
   * · tint   浅底：字压在一条同色系的浅底上
   */
  titleFace?: "plain" | "bold" | "wide" | "caps" | "center" | "fill" | "tint";
  /**
   * 模块标题的「收边」：这几个字周围画什么。
   *
   * · none  不画
   * · under 通栏细线（旧的 rule 就是它）
   * · short 短线，只画到标题那几个字下面
   * · left  左边一根竖条（旧的 side）
   * · frame 一圈细框
   * · sides 两侧各一条线，把标题夹在中间——只有居中族用得上
   *
   * 无效组合（界面上禁掉，理由逐条在 lib/resume-templates.ts 的 TITLE_INVALID）：
   * fill 配任何收边、tint 配三种线框、非居中族配 sides、居中族配 left，共 14 组。
   */
  titleEdge?: "none" | "under" | "short" | "left" | "frame" | "sides";
  /** 抬头（姓名与联系方式）怎么对齐。默认居左，和现在一致 */
  headAlign?: "left" | "center" | "right";
  /**
   * 照片怎么收边。它属于这份排版稿，和抬头对齐放在同一处设置。
   *
   * 旧工作区把这一项存在 ResumeAvatar.shape；这里没有值时继续读旧字段，已有简历
   * 的纸面不变。用户在版式面板动过一次之后，按版本写到这一项。
   */
  avatarShape?: AvatarShape;
  /**
   * 经历标题排一行还是两行。
   *
   * one：名称与角色/部门/城市组成左侧紧凑信息组，时间独立居右——默认
   * two：名称与时间一行，角色/部门/城市在名称下方，适合信息较长的经历
   */
  entryLayout?: "one" | "two";
  /**
   * 同行经历头里，岗位信息相对公司与日期的位置。换行布局不读取这一项。
   *
   * · after-company 紧跟公司名称
   * · center        独立居中
   * · before-date   靠近右侧日期（保留给用户显式选择）
   */
  entryRolePosition?: "after-company" | "center" | "before-date";
  /**
   * 英文教育经历的标题行。standard 沿用普通经历标题；degree-first 将学位缩写
   * 独立前置，学校加粗，专业说明接在学校后，日期固定最右。只改变纸面顺序。
   */
  educationLayout?: "standard" | "degree-first";
  /**
   * 技能那一段怎么排。
   *
   * · text   整段文字 —— 默认，原文什么样印什么样
   * · tag    一个个标签块
   * · column 分两栏的点列：技能多的时候一整段横着铺满不好扫，分栏一眼看得出有几项
   *
   * 没做「熟练度条」那一档：条的长度要有数据支撑，而主档里没有这个数，
   * 让人拖一根自己觉得合适的条出来，等于在简历上印一个自评分。
   */
  skillStyle?: "text" | "tag" | "column";
  /**
   * 纸张尺寸。A4 是中文简历的默认，Letter 是北美投递的默认。
   *
   * 这一档改的是纸本身（210×297mm 对 215.9×279.4mm），屏幕上的分页和打印的
   * @page size 一起跟着变——两边对不上就等于没做。
   */
  paperSize?: "a4" | "letter";
  /**
   * 纸色。五档都是印得出来、也不抢正文的近白色。
   *
   * · white 纯白 —— 默认，与加这一档之前完全一致
   * · ivory 米白
   * · cream 米黄
   * · cool  冷白
   * · gray  浅灰
   */
  paperTint?: "white" | "ivory" | "cream" | "cool" | "gray";
  /**
   * 背景纹理。八张 A4 纸面照片加一个「无」。
   *
   * 纹理是近白的浅灰层，用 multiply 压在纸色上——所以纸色仍然是颜色的唯一权威，
   * 换纹理不会把纸色顶掉。八张分两类：fiber/cotton/smooth 是纸浆本身的颗粒，
   * vertical/linen/cloud/grid/vignette 是纸面的纹路。
   */
  texture?: "none" | "fiber" | "cotton" | "smooth" | "vertical" | "linen" | "cloud" | "grid" | "vignette";
  /**
   * 打印时带上纸色和纹理。默认关。
   *
   * 纸纹印出来是墨，不是纸：打印机会把整页铺一层灰底，费墨、容易出条纹，
   * 而真正的纸就在托盘里，本来就有自己的颜色。屏幕上这一层是替身，
   * 到了纸上替身就该退场。留这个开关是因为有一种用法确实要它——
   * 导出 PDF 发给对方在屏幕上看，那份 PDF 的「纸」只存在于屏幕里。
   */
  printPaper?: boolean;
}

/**
 * 简历照片。照片在中文简历上是常规做法，不放反而显得不正式。
 *
 * 它不进主档纯文本，这是有意的：主档的用处是找岗位、判匹配、抽经历、模拟面试，
 * 一张照片对这四件事没有任何贡献，而把 base64 塞进去会同时污染这四条路径。
 * 它和 SheetStyle 是同一类东西——影响印出来的纸，不影响事实。
 *
 * 一个工作区一份，不按版本分：照片是这个人，不是这一版稿子。
 * 入库前统一缩到 300 像素、转 WebP（见 lib/avatar-file.ts），
 * 因为这份数据要跟着 profile 走云同步，塞一张原图会拖垮同步。
 */
export interface ResumeAvatar {
  /** data: URI。只存缩好的那一张，原图不留 */
  src: string;
  /** @deprecated 旧工作区的形状值；新设置写到 SheetStyle.avatarShape */
  shape: AvatarShape;
}
