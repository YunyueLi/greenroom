#!/usr/bin/env node
/* 代填编排层的验收：那条「看一眼、想一步、动一下」的循环真的走对了吗。
 * ----------------------------------------------------------------------------
 * 三道卡口各管一层：
 *   · check-apply-agent.mjs  管扩展那两只手（pageObserve / pageDo），真页面真点击。
 *   · 这一份                 管 auto-apply.ts 那条循环：编号怎么对上、格子怎么累计、
 *                            卡住怎么判、敏感项怎么挡、提交那一下有没有可能发生。
 *   · check-prompts.mjs      管话术不进前端包。
 *
 * 为什么这一层非测不可：编号是每看一遍页面重新打的，翻过一页旧号全部作废。这件事错了
 * 的后果是「把上一页的答案写进这一页别的格子里」，而且上下两层各自都对、卡口全绿。
 * 同类的接缝错误实测撞过两次（填值取了跨页累计的数组；敏感项按上一页的下标取）。
 *
 * 怎么测：把 auto-apply.ts 原样拷进临时目录，把它依赖的几个模块换成假的（助手、模型、
 * 工作台、登录态），用 esbuild 打成 Node 能跑的包，喂几张假页面，再看假助手收到了什么。
 * 模型那一侧是一份写死的剧本——这里验的是编排，不是模型答得对不对。
 *
 * 跑法：node scripts/check-apply-flow.mjs
 */
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, readFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const LIB = join(ROOT, "app-v2/src/lib");

let bad = 0;
const ok = (cond, what, got) => {
  if (cond) console.log(`  ✓ ${what}`);
  else {
    console.log(`  ✗ ${what}${got === undefined ? "" : `　实际：${JSON.stringify(got)}`}`);
    bad++;
  }
};

/* ---- 临时模块树 -------------------------------------------------------------
   auto-apply.ts 原样拷过来，不改一个字——改过的副本证明不了线上那一份对。
   它 import 的相对路径照原样解析，所以假模块要摆在同样的相对位置上。 */
const tmp = mkdtempSync(join(tmpdir(), "gr-flow-"));
process.on("exit", () => rmSync(tmp, { recursive: true, force: true }));
mkdirSync(join(tmp, "lib"), { recursive: true });
mkdirSync(join(tmp, "data"), { recursive: true });

copyFileSync(join(LIB, "auto-apply.ts"), join(tmp, "lib/auto-apply.ts"));
/* 这几个是纯函数、没有外部依赖，用真的——它们参与判断「这一格问的是什么」。
   resume-inline 与 linkify 在这里是因为 resume-doc 靠它们解析正文行内格式和作品链接。 */
for (const f of [
  "resume-fields.ts",
  "resume-doc.ts",
  "resume-text.ts",
  "resume-date.ts",
  "resume-modules.ts",
  "resume-headings.ts",
  "resume-inline.ts",
  "linkify.ts",
  "hash.ts",
  "browser-outcome.ts",
  "application-resume-facts.ts",
]) {
  copyFileSync(join(LIB, f), join(tmp, "lib", f));
}

/* auto-apply 只需要把异常压成稳定标签。真正的映射与界面文案由 err-text 自己的
   卡口负责；这里若把 api/auth/ext 整棵依赖树复制进来，反而会让这一条纯编排测试
   变成集成测试。 */
writeFileSync(join(tmp, "lib/err-text.ts"), 'export function errTag() { return "gr-err:server:"; }\n');

writeFileSync(join(tmp, "data/types.ts"), "export type Opportunity = Record<string, unknown>;\n");

/* 界面文案。舞台标牌上那几句和「某一格为什么没填上」都取词条，这一份得摆上，
   不然打不出包。返回键本身即可：标牌上写的是哪句话不在本卡口的断言范围内。 */
writeFileSync(
  join(tmp, "i18n.ts"),
  `export type Lang = "zh" | "en";
/* 词条原样回，断言好落在键上。带数字的（「已填 N 格」）把数字缀在后面——不带出来，
   「进度真的在走」就验不了，那一段删掉卡口也不会红。 */
export function tr(_lang: Lang, key: string, vars?: Record<string, string | number>) {
  return vars ? key + "(" + Object.values(vars).join(",") + ")" : key;
}
`
);

/* 工作台：给简历正文和姓名。这些事实会进提示词，剧本里的填值照它们写。 */
writeFileSync(
  join(tmp, "data/store.ts"),
  `const PRIMARY_RESUME = ${JSON.stringify(`林一帆
13900000000 · yifan@example.com · https://github.com/yifan

工作经历
甲公司｜产品经理｜增长部｜上海｜2023.01 - 2024.03
- 甲公司负责用户增长，转化率提升 18%
乙公司｜高级产品经理｜AI 产品部｜北京｜2021.05 - 2022.12
- 乙公司上线智能助手，月活达到 20 万
丙公司｜产品专员｜平台部｜杭州｜2020.07 - 2021.04
- 丙公司重构注册流程，完成率提升 12%

实习经历
丁公司｜产品实习生｜商业化组｜深圳｜2020.01 - 2020.06
- 丁公司完成竞品研究与需求分析
戊公司｜运营实习生｜用户运营组｜广州｜2019.07 - 2019.12
- 戊公司策划三场用户活动
己公司｜研究实习生｜战略组｜上海｜2019.01 - 2019.06
- 己公司整理行业数据并形成周报

项目经历
项目甲｜项目负责人｜三人团队｜远程｜2024.04 - 2024.08
- 从零搭建求职助手并完成用户验证
项目乙｜产品负责人｜五人团队｜上海｜2023.06 - 2023.12
- 设计多步骤工作流并建立评测集

教育经历
复旦大学｜计算机科学｜硕士｜上海｜2017.09 - 2020.06
- 主修人机交互与机器学习
浙江大学｜软件工程｜学士｜杭州｜2013.09 - 2017.06
- 获校级优秀毕业生
 - 简历尾部项目事实
`)};
const ALTERNATE_RESUME = "切换后候选人\\nother@example.com\\n\\n工作经历\\n另一家公司｜另一岗位｜2025.01 - 至今\\n- 切换后的不同事实";
const STORY_FALLBACK = "经历库兜底事实绝不能进入已存在的空简历";
let currentResume = PRIMARY_RESUME;
export function resetFixtureResume() { currentResume = PRIMARY_RESUME; }
export function switchFixtureResume() { currentResume = ALTERNATE_RESUME; }
export function emptyFixtureResume() { currentResume = ""; }
export function getWorkspace() {
  return {
    resumeText: currentResume,
    profile: { name: "林一帆" },
  };
}
export function resumeDigest() { return currentResume === "" ? STORY_FALLBACK : "简历开头\\n" + "完整经历事实".repeat(900) + "\\n简历尾部项目事实"; }
export function currentResumeText(workspace = getWorkspace()) { return workspace.resumeText; }
export function currentResumeSet(workspace = getWorkspace()) {
  return { id: "rs-base", text: workspace.resumeText, language: "zh", revision: 1 };
}
export function currentResumeLanguage(workspace = getWorkspace()) { return currentResumeSet(workspace).language; }
export function currentResumeArtifact(workspace = getWorkspace()) {
  const text = workspace.resumeText;
  let hash = 5381;
  for (let i = 0; i < text.length; i++) hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0;
  const textHash = (hash >>> 0).toString(36);
  return { documentId: "rs-base", resumeFileId: "rs-base", kind: "base", revision: 1, historical: false, text, textHash, at: "2026-09-04T00:00:00.000Z", language: "zh", artifactId: "rs-base@r1:" + textHash };
}
export function updateOpportunity() {}
`
);
writeFileSync(join(tmp, "lib/jd-page.ts"), `export function jobPostingText() { return null; }\n`);
writeFileSync(join(tmp, "lib/auth.ts"), `export function getSession() { return { email: "yifan@example.com" }; }\n`);

/* ---- 假模型 -----------------------------------------------------------------
   一份写死的剧本，按轮次依次取。同时把每一轮交上去的材料原文留下来——「清单里有没有
   把敏感项标出来」「上一轮问出来的选项有没有补回去」这两件事只能从材料本身验。 */
writeFileSync(
  join(tmp, "lib/gen.ts"),
  `export const briefs: string[] = [];
let plans: unknown[] = [];
export function setPlans(p: unknown[]) { plans = [...p]; briefs.length = 0; }
export async function genJson(_task: string, input: { brief: string }) {
  briefs.push(input.brief);
  /* 剧本演完之后一律收摊。回 act 会让循环一直转到上限，测出来的就不是编排而是超时。 */
  return plans.length ? plans.shift() : { status: "review", note: "剧本演完", steps: [], leave: [] };
}
`
);

/* 这两个是 auto-apply 里的动态 import，不打桩 esbuild 打不出包。
   适配一份都不给：本卡口要守的正是「没有站点适配也照样填」那条主路。 */
writeFileSync(
  join(tmp, "lib/modules.ts"),
  `export async function moduleIndex() { return { modules: [] as unknown[] }; }
export async function moduleData() { return null; }
export async function ensureModule() {}
`
);
writeFileSync(
  join(tmp, "lib/resume-pdf.ts"),
  `let pausePdf = false;
let pdfPaused = Promise.resolve();
let announcePdfPause: (() => void) | null = null;
let releasePdfPause: (() => void) | null = null;
let pdfGate = Promise.resolve();
export function pauseNextPdf() {
  pausePdf = true;
  pdfPaused = new Promise<void>((resolve) => { announcePdfPause = resolve; });
  pdfGate = new Promise<void>((resolve) => { releasePdfPause = resolve; });
}
export function waitForPdfPause() { return pdfPaused; }
export function releasePausedPdf() { releasePdfPause?.(); releasePdfPause = null; }
export async function createResumePdfBlob(input: { doc: unknown }) {
  if (pausePdf) {
    pausePdf = false;
    announcePdfPause?.();
    announcePdfPause = null;
    await pdfGate;
  }
  return new Blob([JSON.stringify(input.doc)], { type: "application/pdf" });
}
`
);
/* 免费/付费成品策略在这里不是被测对象；只固定成无水印，避免编排测试依赖 Credits
   服务。生产 auto-apply 仍调用同一个策略模块，真正的权限断言由成品策略卡口负责。 */
writeFileSync(
  join(tmp, "lib/resume-artifact-access.ts"),
  `export function resumeArtifactsNeedWatermark() { return false; }\n`
);

/* ---- 假助手 -----------------------------------------------------------------
   页面是一张状态机：第一页是表单，点「下一步」到第二页，第二页编号从 0 重新开始。
   这一点是这道卡口的核心——真实情形就是每看一遍页面重新编号，上一页的号全部作废。 */
writeFileSync(
  join(tmp, "lib/ext.ts"),
  `export const calls: { cmd: string; args: any }[] = [];
export class ExtError extends Error {
  kind: string;
  constructor(kind: string, msg = "") { super(msg || kind); this.kind = kind; }
}

/* 第一页。九条里有两条是按钮，六条能填，其中两条是同一道题的两个选项——
   「是否退伍军人」词表认得出，「是否难民或移民」认不出，靠「同组就整组不填」兜住。
   现实里的英文表单就是这个形状。 */
const PAGE1 = [
  { n: 0, role: "text", name: "姓名", required: true },
  { n: 1, role: "text", name: "手机号", required: true },
  { n: 2, role: "text", name: "邮箱", required: true },
  { n: 3, role: "combo", name: "最高学历", required: true },
  { n: 4, role: "check", name: "是否退伍军人", group: "背景情况", risk: "sensitive" },
  { n: 5, role: "check", name: "是否难民或移民", group: "背景情况" },
  { n: 6, role: "file", name: "简历附件", accept: ".pdf" },
  /* 这两格跟敏感项一样都不填，但空着的理由完全不同，界面上要各说各的话 */
  { n: 7, role: "text", name: "短信验证码", risk: "captcha" },
  { n: 8, role: "check", name: "我已阅读并同意隐私政策", risk: "consent" },
  { n: 9, role: "button", name: "下一步" },
  { n: 10, role: "button", name: "提交申请", risk: "submit" },
];

/* 第二页编号又从 0 开始，而且格数不同。取上一页的下标会读到 undefined。 */
const PAGE2 = [
  { n: 0, role: "text", name: "GitHub" },
  { n: 1, role: "textarea", name: "为什么想来我们公司", required: true },
  { n: 2, role: "button", name: "提交申请", risk: "submit" },
];

/** 岗位详情页：一个可填控件都没有，表单要点过才出现 */
const DETAIL = [
  { n: 0, role: "link", name: "职位描述" },
  { n: 1, role: "button", name: "立即投递", risk: "enter" },
];

/** 同一详情页另有订阅输入框，但入口与它不属于同一 DOM 表单。 */
const DETAIL_AMBIENT = [
  { n: 0, role: "text", name: "订阅职位更新" },
  { n: 1, role: "button", name: "立即投递", risk: "enter", entrySafe: true },
];

/** 真实 Moka 故障形态：同名入口有多个，旧扩展会先返回一个点击后毫无变化的副本。 */
const DETAIL_DUPLICATE = [
  { n: 0, actionId: "hero-apply", role: "button", name: "申请职位", risk: "enter" },
  { n: 1, actionId: "body-apply", role: "button", name: "申请职位", risk: "enter" },
];

/** 页面明确告诉我们第一颗不能交互；编排层也必须过滤，不能依赖扩展恰好先过滤。 */
const DETAIL_DISABLED = [
  { n: 0, role: "button", name: "申请职位", risk: "enter", disabled: true },
  { n: 1, role: "button", name: "申请职位", risk: "enter" },
];

/** 所有入口都试过仍没有状态变化：保留原页等待接手，绝不显示“已填 0 格”。 */
const DETAIL_STALLED = [
  ...Array.from({ length: 12 }, (_, n) => ({ n, actionId: "duplicate-" + n, role: "button", name: "申请职位", risk: "enter" })),
];

/** 识别器出错时只剩一格页头搜索框。编排层必须失败关闭，不能把 0 格包装成完成。 */
const NAV_NOISE = [{ n: 0, role: "text", name: "输入职位关键字" }];

/** 登录页上摆着一格手机号：只看「有没有可填控件」判不出来 */
const LOGIN_FORM = [
  { n: 0, role: "text", name: "手机号" },
  { n: 1, role: "text", name: "短信验证码", risk: "captcha" },
];

/** Moka/Workday 一类会预置多段经历：每段字段名相同，不能按标签折叠。 */
const REPEATED = [
  ...Array.from({ length: 6 }, (_, i) => [
    { n: i * 3, role: "text", name: "公司名称", required: true },
    { n: i * 3 + 1, role: "text", name: "职位名称", required: true },
    { n: i * 3 + 2, role: "textarea", name: "工作内容", required: true },
  ]).flat(),
  { n: 18, role: "button", name: "提交申请", risk: "submit" },
];

/** 只显示一段经历，点击“新增工作经历”才多一段。简历里有六段，必须自动展开六组。 */
const DYNAMIC = () => [
  ...Array.from({ length: dynamicEntries }, (_, i) => [
    { n: i * 3, role: "text", name: "公司名称", context: "工作经历 " + (i + 1), required: true },
    { n: i * 3 + 1, role: "text", name: "职位名称", context: "工作经历 " + (i + 1), required: true },
    { n: i * 3 + 2, role: "textarea", name: "工作内容", context: "工作经历 " + (i + 1), required: true },
  ]).flat(),
  { n: dynamicEntries * 3, actionId: "add-work", role: "button", name: "新增工作经历", context: "工作经历" },
  { n: dynamicEntries * 3 + 1, role: "button", name: "提交申请", risk: "submit" },
];

/** 已结束的经历：“目前在职”正确状态就是保持未勾选，空 DOM 值不能被误报成填写丢失。 */
const ENDED = [
  { n: 0, role: "text", name: "公司名称", context: "工作经历 1", required: true },
  { n: 1, role: "check", name: "目前是否在职", context: "工作经历 1" },
  { n: 2, role: "button", name: "提交申请", risk: "submit" },
];

/** 全部是可选项的长表：required=false 也必须逐项处理，不能被“必填项为零”藏掉。 */
const COMPLETE = [
  ...Array.from({ length: 235 }, (_, n) => ({ n, actionId: "long-field-" + n, role: "text", name: "补充经历 " + (n + 1) })),
  { n: 235, actionId: "long-submit", role: "button", name: "提交申请", risk: "submit" },
];

export let scene = "form";
let page = 1;
let entered = false;
let controlChurned = false;
let dynamicEntries = 1;
let degreeAttempts = 0;
let pauseStageLabel = "";
let stagePaused = Promise.resolve();
let announceStagePause: (() => void) | null = null;
let releaseStagePause: (() => void) | null = null;
let stageGate = Promise.resolve();
/* 填进去的值要留着：下一轮重新看页面时读得回来。假助手不记这一笔，编排层会判定
   「刚填的字被页面擦掉了」，把每一格都标成失败——那是假助手的错，不是被测代码的错。 */
const written: Record<string, string> = {};

export function setScene(s: string) {
  scene = s;
  page = 1;
  entered = false;
  controlChurned = false;
  dynamicEntries = 1;
  degreeAttempts = 0;
  for (const k of Object.keys(written)) delete written[k];
  calls.length = 0;
}

export function pauseNextStage(label: string) {
  pauseStageLabel = label;
  stagePaused = new Promise<void>((resolve) => { announceStagePause = resolve; });
  stageGate = new Promise<void>((resolve) => { releaseStagePause = resolve; });
}
export function waitForStagePause() { return stagePaused; }
export function releasePausedStage() { releaseStagePause?.(); releaseStagePause = null; }

const key = (n: number) => scene + ":" + page + ":" + n;

function items(): any[] {
  if (scene === "loginform") return LOGIN_FORM;
  if (scene === "noise") return NAV_NOISE;
  if (scene === "login" || scene === "sent") return [];
  if (scene === "detail" && !entered) return DETAIL;
  if (scene === "detailambient" && !entered) return DETAIL_AMBIENT;
  if (scene === "detailduplicate" && !entered)
    return controlChurned ? [{ n: 90, role: "button", name: "浮动工具" }, ...DETAIL_DUPLICATE] : DETAIL_DUPLICATE;
  if (scene === "detaildisabled" && !entered) return DETAIL_DISABLED;
  if (scene === "detailstalled" && !entered) return DETAIL_STALLED;
  if (scene === "repeated") return REPEATED.map((f) => ({ ...f, value: written[key(f.n)] ?? undefined }));
  if (scene === "dynamic") return DYNAMIC().map((f) => ({ ...f, value: written[key(f.n)] ?? undefined }));
  if (scene === "ended") return ENDED.map((f) => ({ ...f, value: written[key(f.n)] ?? undefined }));
  if (scene === "complete") return COMPLETE.map((f) => ({ ...f, value: written[key(f.n)] ?? undefined }));
  const list: any[] = page === 1 ? PAGE1 : PAGE2;
  return list.map((f) => ({ ...f, value: written[key(f.n)] ?? undefined }));
}

function shape() {
  const list = items();
  const fillable = list.filter((f) => !["button", "link", "tab"].includes(f.role) && !f.risk).length;
  const notice: string[] = [];
  if (scene === "login" || scene === "loginform") notice.push("account");
  if (scene === "sent") notice.push("sent");
  return {
    tabId: 7,
    url:
      scene === "loginform"
        ? "https://hr.example.com/login.html"
        : ["detail", "detailambient", "detailduplicate", "detaildisabled", "detailstalled"].includes(scene) && !entered
          ? "https://hr.example.com/position/1"
          : "https://jobs.example.com/apply",
    title: "申请",
    /* 这一页本身就是登录页。真实现里按网址和标题判，假助手照场景直接给 */
    login: scene === "login" || scene === "loginform",
    items: list,
    fillable,
    notice,
    text: scene === "login" ? "请先登录后再投递" : scene === "sent" ? "提交成功，我们已收到你的申请" : "申请表",
  };
}

export function hasExt() { return true; }
export async function extHello() {
  calls.push({ cmd: "hello", args: {} });
  return { version: scene === "oldversion" ? "0.12.7" : "0.12.8", queued: 0 };
}
/* 这里只模拟扩展协议的兼容结果；版本比较实现属于生产 ext.ts，不在测试替身里复制。 */
export function extensionVersionAtLeast(current: string) { return current === "0.12.8"; }
export async function extApplyPutAdapters(x: unknown) { calls.push({ cmd: "putAdapters", args: x }); return { count: 0 }; }
export async function extApplyOpen(url: string, tab = "") {
  calls.push({ cmd: "open", args: { url, tab } });
  const s = shape();
  return { ...s, submitLabel: "提交申请", adapters: [] as string[], formUrl: s.url };
}
export async function extApplyObserve() {
  calls.push({ cmd: "observe", args: { scene, page, entered } });
  /* 助手装着旧版：新命令它认不出，后台回的就是这句。本机加载的扩展改了代码不会自己
     生效，所以这是最常撞上的一种失败，界面必须说成「去刷新一下助手」。 */
  if (scene === "oldext") throw new ExtError("failed", "unknown command");
  return shape();
}
export async function extApplyDo(_tabId: number, steps: any[]) {
  calls.push({ cmd: "do", args: { scene, page, steps } });
  const results: any[] = [];
  for (const s of steps) {
    const it = items().find((x) => x.n === s.n);
    if (!it) { results.push({ n: s.n, ok: false, why: "gone" }); continue; }
    if (s.do === "click") {
      /* 拦提交的判据跟真执行器一致：提交词表命中拒点，enter 类在有表单时拒点。
         这一条必须由假助手也守着，否则剧本一旦写错，卡口会当成通过。 */
      if (it.risk === "submit") { results.push({ n: s.n, ok: false, why: "is-submit" }); continue; }
      if (it.risk === "enter" && shape().fillable > 0 && it.entrySafe !== true) { results.push({ n: s.n, ok: false, why: "would-submit" }); continue; }
      if (it.name === "下一步") { page = 2; results.push({ n: s.n, ok: true }); continue; }
      if (scene === "dynamic" && it.name === "新增工作经历") {
        dynamicEntries++;
        results.push({ n: s.n, ok: true });
        continue;
      }
      if (it.risk === "enter") {
        /* 命令回 ok 但页面完全没变，正是线上事故。第二个同名入口才是真的。 */
        if (scene === "detailduplicate" && s.n === 0) { controlChurned = true; results.push({ n: s.n, ok: true }); continue; }
        if (scene === "detailstalled") { results.push({ n: s.n, ok: true }); continue; }
        entered = true;
        results.push({ n: s.n, ok: true });
        continue;
      }
      results.push({ n: s.n, ok: true });
      continue;
    }
    if (s.do === "choose") {
      /* 自绘下拉第一次故意对不上，把真实选项回给上一层——这条路要走通，
         下一轮的清单里必须带着这批选项。 */
      if (s.n === 3 && s.value === "硕士" && degreeAttempts++ === 0) {
        results.push({ n: s.n, ok: false, why: "no-match", options: ["大专", "本科", "硕士", "博士"] });
        continue;
      }
      if (s.value === "硕士") { written[key(s.n)] = "硕士"; results.push({ n: s.n, ok: true, got: "硕士" }); continue; }
      results.push({ n: s.n, ok: false, why: "no-match", options: ["大专", "本科", "硕士", "博士"] });
      continue;
    }
    if (s.do === "upload") {
      if (!s.file) { results.push({ n: s.n, ok: false, why: "no-file" }); continue; }
      written[key(s.n)] = "林一帆-简历.pdf";
      results.push({ n: s.n, ok: true, got: "林一帆-简历.pdf" });
      continue;
    }
    if (s.do === "check") {
      written[key(s.n)] = s.on === false ? "" : "on";
      results.push({ n: s.n, ok: true, got: written[key(s.n)] });
      continue;
    }
    written[key(s.n)] = String(s.value ?? (s.on ? "on" : ""));
    results.push({ n: s.n, ok: true, got: written[key(s.n)] });
  }
  return { results, url: shape().url };
}
export async function extApplyStage(_tabId: number, label: string, tab = "", color = "", off = false) {
  calls.push({ cmd: "stage", args: { label, tab, color, off } });
  if (pauseStageLabel && label.includes(pauseStageLabel)) {
    pauseStageLabel = "";
    announceStagePause?.();
    announceStagePause = null;
    await stageGate;
  }
  return { ok: true };
}
export async function extApplyFront() { calls.push({ cmd: "front", args: {} }); return { ok: true, url: "" }; }
export async function extApplyClose() { calls.push({ cmd: "close", args: {} }); return { ok: true }; }
export type ExtApplyField = { kind: "text" | "textarea" | "select" | "checkbox" | "radio" | "file" | "combobox" | "richtext" };
export type ExtObsItem = any;
export type ExtObservation = ReturnType<typeof shape>;
export type ExtDoStep = any;
`
);

writeFileSync(
  join(tmp, "lib/entry.ts"),
  `import { startAutoApply } from "./auto-apply";
import { calls, pauseNextStage, releasePausedStage, setScene, waitForStagePause } from "./ext";
import { briefs, setPlans } from "./gen";
import { pauseNextPdf, releasePausedPdf, waitForPdfPause } from "./resume-pdf";
import { applicationResumeFacts, applicationFactActions } from "./application-resume-facts";
import { emptyFixtureResume, getWorkspace, resetFixtureResume, switchFixtureResume } from "../data/store";

async function play(id: string, scene: string, url: string, plans: unknown[], switchAfterStart = false, emptyArtifact = false) {
  if (emptyArtifact) emptyFixtureResume();
  else resetFixtureResume();
  setScene(scene);
  setPlans(plans);
  const opp = { id, company: "某公司", role: "后端工程师", location: "上海", jd: "招聘信息", url };
  const r = startAutoApply(opp as never, {});
  if (switchAfterStart) switchFixtureResume();
  await new Promise<void>((resolve) => {
    const off = r.subscribe((s) => {
      if (["review", "blocked", "failed", "canceled"].includes(s.stage)) { off(); resolve(); }
    });
  });
  return { state: r.state(), run: r, calls: [...calls], briefs: [...briefs] };
}

/** 执行器在前一个 await 里时停止：恢复后不得再把点击命令发给扩展。 */
export async function runCancelDuringStage() {
  resetFixtureResume();
  setScene("detail");
  setPlans([]);
  pauseNextStage("ap_s_filling");
  const opp = { id: "o-cancel-stage", company: "某公司", role: "后端工程师", location: "上海", jd: "招聘信息", url: "https://hr.example.com/position/cancel" };
  const run = startAutoApply(opp as never, {});
  await waitForStagePause();
  await run.cancel();
  releasePausedStage();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  return { state: run.state(), calls: [...calls] };
}

/** PDF 已开始生成但尚未返回时停止：恢复后不得再把上传命令发给扩展。 */
export async function runCancelDuringPdf() {
  resetFixtureResume();
  setScene("form");
  setPlans([{
    status: "act",
    note: "上传简历",
    steps: [{ n: 6, do: "upload", why: "简历附件" }],
    leave: [],
  }]);
  pauseNextPdf();
  const opp = { id: "o-cancel-pdf", company: "某公司", role: "后端工程师", location: "上海", jd: "招聘信息", url: "https://hr.example.com/position/cancel-pdf" };
  const run = startAutoApply(opp as never, {});
  await waitForPdfPause();
  await run.cancel();
  releasePausedPdf();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  return { state: run.state(), calls: [...calls] };
}

/** 一、两页的表。第一轮填三格 + 传附件，选学历故意对不上；第二轮照真实选项重选并翻页。 */
export const runForm = () =>
  play("o1", "form", "https://jobs.example.com/apply", [
    {
      status: "act",
      note: "填基本信息",
      steps: [
        { n: 0, do: "fill", value: "错误姓名", why: "模型误写，必须被工作台事实覆盖" },
        { n: 1, do: "fill", value: "13900000000", why: "简历抬头" },
        { n: 2, do: "fill", value: "yifan@example.com", why: "简历抬头" },
        { n: 3, do: "choose", value: "研究生", why: "先按标签猜一个" },
        { n: 6, do: "upload", why: "简历附件" },
      ],
      leave: [],
    },
    {
      status: "act",
      note: "重选学历，翻到下一页",
      steps: [
        { n: 3, do: "choose", value: "硕士", why: "照真实选项选" },
        { n: 9, do: "click", why: "翻页" },
      ],
      leave: [],
    },
    {
      status: "act",
      note: "答第二页",
      steps: [
        { n: 0, do: "fill", value: "https://github.com/yifan", why: "简历里的地址" },
        { n: 1, do: "fill", value: "做过同类业务的服务端。", why: "简历里的经历" },
      ],
      leave: [],
    },
    { status: "review", note: "填完了，请你过目", steps: [], leave: [] },
  ]);

/** 启动后切换工作台简历，整条运行仍固定到启动 artifact。 */
export const runResumeSwitch = () =>
  play("o-resume-snapshot", "form", "https://jobs.example.com/apply", [
    {
      status: "act",
      note: "使用启动简历",
      steps: [{ n: 6, do: "upload", why: "简历附件" }],
      leave: [1, 2, 3].map((n) => ({ n, why: "测试夹具留空" })),
    },
    { status: "review", note: "完成", steps: [], leave: [] },
  ], true);

/** 当前 artifact 存在但正文为空时，经历库摘要不得偷偷变成代填事实。 */
export const runEmptyArtifact = () =>
  play("o-empty-artifact", "form", "https://jobs.example.com/apply", [
    { status: "review", note: "空简历只交给用户补充", steps: [], leave: [] },
  ], false, true);

/** 二、剧本硬要按提交：闸门得拦住，而且不许空转到上限 */
export const runSubmitAttempt = () =>
  play("o2", "form", "https://jobs.example.com/apply", [
    { status: "act", note: "试着交出去", steps: [{ n: 10, do: "click", why: "提交" }], leave: [] },
    { status: "act", note: "再试一次", steps: [{ n: 10, do: "click", why: "提交" }], leave: [] },
    { status: "act", note: "还试", steps: [{ n: 10, do: "click", why: "提交" }], leave: [] },
    { status: "act", note: "接着试", steps: [{ n: 10, do: "click", why: "提交" }], leave: [] },
  ]);

/** 三、岗位详情页：点进申请表再填 */
export const runDetail = () =>
  play("o3", "detail", "https://hr.example.com/position/1", [
    {
      status: "act",
      note: "填基本信息，其余逐项交接",
      steps: [{ n: 0, do: "fill", value: "林一帆", why: "简历抬头" }],
      leave: [1, 2, 3, 6].map((n) => ({ n, why: "测试夹具没有这一项依据" })),
    },
    { status: "review", note: "填完了", steps: [], leave: [] },
  ]);

/** 三点二、详情页另有订阅框，仍应先走安全的申请入口。 */
export const runDetailAmbient = () =>
  play("o12", "detailambient", "https://hr.example.com/position/2", [
    {
      status: "act",
      note: "填基本信息，其余逐项交接",
      steps: [{ n: 0, do: "fill", value: "林一帆", why: "简历抬头" }],
      leave: [1, 2, 3, 6].map((n) => ({ n, why: "测试夹具没有这一项依据" })),
    },
    { status: "review", note: "填完了", steps: [], leave: [] },
  ]);

/** 三点三、旧扩展先点到无效副本：动作后复检无变化，再试下一颗。 */
export const runDetailDuplicate = () =>
  play("o14", "detailduplicate", "https://hr.example.com/position/3", [
    {
      status: "act",
      note: "填基本信息，其余逐项交接",
      steps: [{ n: 0, do: "fill", value: "林一帆", why: "简历抬头" }],
      leave: [1, 2, 3, 6].map((n) => ({ n, why: "测试夹具没有这一项依据" })),
    },
    { status: "review", note: "填完了", steps: [], leave: [] },
  ]);

/** 三点四、观察已经标明不可用的入口直接跳过。 */
export const runDetailDisabled = () =>
  play("o15", "detaildisabled", "https://hr.example.com/position/4", [
    {
      status: "act",
      note: "填基本信息，其余逐项交接",
      steps: [{ n: 0, do: "fill", value: "林一帆", why: "简历抬头" }],
      leave: [1, 2, 3, 6].map((n) => ({ n, why: "测试夹具没有这一项依据" })),
    },
    { status: "review", note: "填完了", steps: [], leave: [] },
  ]);

/** 三点五、入口都无响应：进入可恢复的人工接管态，不伪造完成。 */
export const runDetailStalled = () => play("o16", "detailstalled", "https://hr.example.com/position/5", []);

/** 三点五、只识别到导航搜索框：不许报「已完成 0 格」 */
export const runNoise = () =>
  play("o10", "noise", "https://hr.example.com/position/1", [
    { status: "review", note: "没有可填内容", steps: [], leave: [] },
  ]);

/** 四、登录墙：一格都填不了，不该花一趟去问模型 */
export const runLogin = () => play("o4", "login", "https://hr.example.com/login", []);

/** 四点二、用户在招聘站完成登录后，复用原标签页继续，不重开、不丢页面状态。 */
export async function runLoginResume() {
  const blocked = await play("o13", "login", "https://hr.example.com/login", []);
  await blocked.run.takeOver();
  const before = [...calls];
  setScene("form");
  setPlans([
    {
      status: "act",
      note: "登录后继续填写",
      steps: [{ n: 0, do: "fill", value: "林一帆", why: "简历抬头" }],
      leave: [1, 2, 3, 6].map((n) => ({ n, why: "测试夹具没有这一项依据" })),
    },
    { status: "review", note: "填完了", steps: [], leave: [] },
  ]);
  const next = await blocked.run.resumeAfterUserStep();
  if (!next) return { before, after: [...calls], state: blocked.run.state(), resumed: false };
  await new Promise<void>((resolve) => {
    const off = next.subscribe((s) => {
      if (["review", "blocked", "failed", "canceled"].includes(s.stage)) { off(); resolve(); }
    });
  });
  return { before, after: [...calls], state: next.state(), resumed: true };
}

/** 四点五、登录页上摆着一格手机号：照样直接停手，不许交给模型去答 */
export const runLoginForm = () => play("o8", "loginform", "https://hr.example.com/login.html", []);

/** 五、页面写着提交成功：立刻停手 */
export const runSent = () => play("o5", "sent", "https://jobs.example.com/apply", []);

/** 七、助手装着旧版，新命令认不出 */
export const runOldExt = () => play("o7", "oldext", "https://jobs.example.com/apply", []);

/** 七点五、扩展明确低于最低兼容版本：在打开第三方页面前拦住 */
export const runOldVersion = () => play("o9", "oldversion", "https://jobs.example.com/apply", []);

/** 八、六段同名经历必须作为十八个不同格子保留下来。 */
export const runRepeated = () =>
  play("o11", "repeated", "https://jobs.example.com/apply", [
    /* 模型直接误报完成；确定性经历映射仍必须把六段全部准确填完。 */
    { status: "review", note: "误以为已经完成", steps: [], leave: [] },
    { status: "review", note: "六段经历全部填完", steps: [], leave: [] },
  ]);

/** 八点一、页面组数不足时自动逐组展开，再按简历事实填写。 */
export const runDynamic = () =>
  play("o18", "dynamic", "https://jobs.example.com/apply", [
    { status: "review", note: "页面组数已经补齐", steps: [], leave: [] },
    { status: "review", note: "全部填写完成", steps: [], leave: [] },
  ]);

export const runEnded = () =>
  play("o19", "ended", "https://jobs.example.com/apply", [
    { status: "review", note: "按简历处理在职状态", steps: [], leave: [] },
    { status: "review", note: "处理完成", steps: [], leave: [] },
  ]);

/** 直接验证全职、实习、项目、教育的结构化事实，不经过模型剧本。 */
export function inspectResumeFacts() {
  const text = getWorkspace().resumeText;
  const facts = applicationResumeFacts(text);
  const fields = [
    { n: 0, role: "text", name: "公司名称", context: "工作经历 1" },
    { n: 1, role: "text", name: "职位名称", context: "工作经历 1" },
    { n: 2, role: "combo", name: "开始年份", context: "工作经历 1", options: ["2021", "2022", "2023", "2024"] },
    { n: 3, role: "combo", name: "开始月份", context: "工作经历 1", options: ["1月", "2月", "3月", "4月"] },
    { n: 4, role: "combo", name: "结束年份", context: "工作经历 1", options: ["2023", "2024", "2025"] },
    { n: 5, role: "textarea", name: "工作内容", context: "工作经历 1" },
    { n: 6, role: "text", name: "公司名称", context: "实习经历 1" },
    { n: 7, role: "text", name: "职位名称", context: "实习经历 1" },
    { n: 8, role: "textarea", name: "实习内容", context: "实习经历 1" },
    { n: 9, role: "text", name: "项目名称", context: "项目经历 1" },
    { n: 10, role: "text", name: "担任职位", context: "项目经历 1" },
    { n: 11, role: "textarea", name: "项目描述", context: "项目经历 1" },
    { n: 12, role: "text", name: "学校名称", context: "教育经历 1" },
    { n: 13, role: "text", name: "专业名称", context: "教育经历 1" },
    { n: 14, role: "combo", name: "学位", context: "教育经历 1", options: ["学士", "硕士", "博士"] },
    { n: 15, role: "combo", name: "Employment Type", context: "Internship Experience 1", options: ["Full-time", "Part-time", "Internship"] },
    { n: 16, role: "combo", name: "起止时间（第 1/4 项）", context: "工作经历 1", options: ["2021", "2022", "2023", "2024"] },
    { n: 17, role: "combo", name: "起止时间（第 2/4 项）", context: "工作经历 1", options: ["1月", "2月", "3月", "4月"] },
    { n: 18, role: "combo", name: "起止时间（第 3/4 项）", context: "工作经历 1", options: ["2023", "2024", "2025"] },
    { n: 19, role: "combo", name: "起止时间（第 4/4 项）", context: "工作经历 1", options: ["1月", "2月", "3月", "4月"] },
  ];
  return { facts, actions: applicationFactActions(fields, facts) };
}

/** 九、235 个可选字段跨十轮填写；中间模型误报完成，确定性完整性检查必须驳回。 */
export const runCompleteness = () =>
  play("o17", "complete", "https://jobs.example.com/apply/long", [
    {
      status: "act",
      note: "先填前二十五项",
      steps: Array.from({ length: 25 }, (_, n) => ({ n, do: "fill", value: "事实 " + (n + 1), why: "简历事实" })),
      leave: [],
    },
    { status: "review", note: "误以为填完", steps: [], leave: [] },
    ...Array.from({ length: 9 }, (_, round) => {
      const start = 25 + round * 25;
      const length = Math.min(25, 235 - start);
      return {
        status: "act",
        note: "继续填写第 " + (round + 2) + " 批",
        steps: Array.from({ length }, (_, i) => ({ n: start + i, do: "fill", value: "事实 " + (start + i + 1), why: "简历事实" })),
        leave: [],
      };
    }),
    { status: "review", note: "二百三十五项全部填完", steps: [], leave: [] },
  ]);

/** 六、它说这几格只有他本人答得了 */
export const runLeave = () =>
  play("o6", "form", "https://jobs.example.com/apply", [
    {
      status: "act",
      note: "只填得了姓名",
      steps: [{ n: 0, do: "fill", value: "林一帆", why: "简历抬头" }],
      leave: [
        { n: 3, why: "学历材料不足，要他自己确认" },
        { n: 6, why: "附件由他自己确认" },
      ],
    },
    { status: "review", note: "剩下的要你自己来", steps: [], leave: [] },
  ]);
`
);

const bundle = join(tmp, "bundle.mjs");
execFileSync(
  "npx",
  ["esbuild", join(tmp, "lib/entry.ts"), "--bundle", "--format=esm", "--platform=node", `--outfile=${bundle}`, "--log-level=error"],
  { cwd: join(ROOT, "app-v2"), stdio: ["ignore", "ignore", "inherit"] }
);

const mod = await import(pathToFileURL(bundle).href);

const form = await mod.runForm();
const dos = form.calls.filter((c) => c.cmd === "do");
const p1 = dos.filter((c) => c.args.page === 1);
const p2 = dos.filter((c) => c.args.page === 2);

const switchedResumeRun = await mod.runResumeSwitch();
const switchedUpload = switchedResumeRun.calls
  .filter((call) => call.cmd === "do")
  .flatMap((call) => call.args.steps)
  .find((step) => step.do === "upload" && step.file);
const switchedPdfText = switchedUpload?.file?.b64
  ? Buffer.from(switchedUpload.file.b64, "base64").toString("utf8")
  : "";
ok(
  switchedResumeRun.state.resumeArtifact?.documentId === "rs-base"
    && switchedResumeRun.briefs.every((brief) => brief.includes("甲公司") && !brief.includes("切换后的不同事实"))
    && switchedPdfText.includes("甲公司")
    && !switchedPdfText.includes("另一家公司"),
  "代填启动后切换工作台文档，提示词与 PDF 仍固定使用启动版本",
  { artifact: switchedResumeRun.state.resumeArtifact, pdf: switchedPdfText.slice(0, 120) },
);

const emptyArtifactRun = await mod.runEmptyArtifact();
ok(
  emptyArtifactRun.state.resumeArtifact?.documentId === "rs-base"
    && emptyArtifactRun.briefs.length > 0
    && emptyArtifactRun.briefs.every((brief) => !brief.includes("经历库兜底事实")),
  "已存在的空简历保持为空，代填不会改用经历库事实",
  { artifact: emptyArtifactRun.state.resumeArtifact, briefs: emptyArtifactRun.briefs },
);

const canceledDuringStage = await mod.runCancelDuringStage();
ok(
  canceledDuringStage.state.stage === "canceled"
    && !canceledDuringStage.calls.some((call) => call.cmd === "do"),
  "等待扩展舞台时停止，恢复后不再点击、填写或上传",
  { state: canceledDuringStage.state.stage, commands: canceledDuringStage.calls.map((call) => call.cmd) },
);
const canceledDuringPdf = await mod.runCancelDuringPdf();
ok(
  canceledDuringPdf.state.stage === "canceled"
    && !canceledDuringPdf.calls.some((call) => call.cmd === "do"),
  "简历 PDF 生成期间停止，恢复后不再上传或填写",
  { state: canceledDuringPdf.state.stage, commands: canceledDuringPdf.calls.map((call) => call.cmd) },
);
const autoApplySource = readFileSync(join(ROOT, "app-v2/src/lib/auto-apply.ts"), "utf8");
const autoApplyBody = autoApplySource.slice(autoApplySource.indexOf("export function startAutoApply"));
ok(
  (autoApplyBody.match(/extApplyDo\(/g) ?? []).length === 1 && /const applyDoWhileActive/.test(autoApplyBody),
  "开页、新增经历、批量填写与单格重填共用唯一停止闸门",
);

console.log("一、值真的发给了助手，而且按当前这一页的编号发");
{
  ok(dos.length >= 3, "动手这条命令发过好几轮", { rounds: dos.length, cmds: form.calls.map((c) => c.cmd) });
  const first = p1[0]?.args.steps ?? [];
  ok(first.length === 5, "第一轮五步全发出去了", first);
  const name = first.find((s) => s.n === 0);
  ok(name?.value === "林一帆" && name.do === "fill", "姓名强制使用工作台事实，不接受模型改写", name);
  ok(
    first.some((s) => s.n === 6 && s.do === "upload" && s.file),
    "附件那一步带上了文件，不是空手发出去的",
    first.find((s) => s.n === 6)
  );
  const ns2 = (p2[0]?.args.steps ?? []).map((s) => s.n).sort();
  ok(JSON.stringify(ns2) === JSON.stringify([0, 1]), "翻页之后发的是第二页自己的编号，不是上一页那几个", ns2);
}

console.log("二、上一轮问出来的选项，下一轮补回给了模型");
{
  const round2 = form.briefs[1] ?? "";
  /* 断言必须落在清单那一行上。上一轮没成的原因也会写进「前几轮」，那段话里同样有
     「可选：大专 / 本科 …」——只查整份材料里有没有「大专」，把补回选项那一段整个删掉
     卡口也不会红。 */
  const comboLine = (round2.match(/\{"n":\d+,"role":"combo".*/) ?? [""])[0];
  ok(/"options":\[/.test(comboLine) && /大专/.test(comboLine), "清单里那一格自己带上了真实选项", comboLine);
  ok(/可选：/.test(round2), "「前几轮」里也留了一句，两条路互相兜底", round2.match(/没成的：[^\n]*/)?.[0]);
  const chose = p1.flatMap((c) => c.args.steps).find((s) => s.do === "choose" && s.value === "硕士");
  ok(!!chose, "照真实选项重选了一次", chose);
  const cell = form.state.cells.find((c) => c.label === "最高学历");
  ok(cell?.state === "filled" && cell.value === "硕士", "这一格最后是填成了的", cell);
  ok((form.briefs[0] ?? "").includes("简历尾部项目事实"), "完整简历尾部没有被 4500 字截掉", "简历尾部项目事实");
}

console.log("三、敏感项一个字都没替他填");
{
  const sent = dos.flatMap((c) => c.args.steps.map((s) => `${c.args.page}:${s.n}`));
  ok(!sent.includes("1:4"), "「是否退伍军人」没有发出去", sent);
  ok(!sent.includes("1:5"), "同一道题的另一个选项也没有发出去", sent);
  const vet = form.state.cells.find((c) => c.label === "是否退伍军人");
  ok(vet?.sensitive === true && vet.state === "skipped", "界面上空着，并写明由他本人填写", vet);
  /* 词表认不出的那一个，靠「同组就整组不填」兜住。漏标一个就等于替他答了这道题。 */
  const sib = form.state.cells.find((c) => c.label === "是否难民或移民");
  ok(sib?.sensitive === true && sib.state === "skipped", "词表认不出、但同组的那一格也整组标上了", sib);
  ok(
    /"risk":"sensitive"/.test(form.briefs[0] ?? ""),
    "交给模型的清单里把敏感项标了出来，它自己也看得见",
    (form.briefs[0] ?? "").match(/退伍[^\n]*/)?.[0]
  );
}

console.log("三点五、不填的每一类，界面上各说各的话");
{
  /* 验证码只有他收得到，勾同意是法律行为，跟「涉及个人敏感信息」是三件事。
     混成一句，他看到「此项涉及个人敏感信息」摆在验证码那一格上，只会以为产品坏了。 */
  const code = form.state.cells.find((c) => c.label === "短信验证码");
  const agree = form.state.cells.find((c) => c.label === "我已阅读并同意隐私政策");
  const vet = form.state.cells.find((c) => c.label === "是否退伍军人");
  ok(code?.reason === "ap_r_captcha", "验证码那一格的理由是「只有你收得到」", code?.reason);
  ok(agree?.reason === "ap_r_consent", "同意条款那一格的理由是「要你本人勾」", agree?.reason);
  ok(vet?.reason === "ap_r_sensitive", "敏感项那一格照旧", vet?.reason);
  const three = new Set([code?.reason, agree?.reason, vet?.reason]);
  ok(three.size === 3, "三类三句话，没有混成一句", [...three]);
  const sent = dos.flatMap((c) => c.args.steps.map((s) => `${c.args.page}:${s.n}`));
  ok(!sent.includes("1:7") && !sent.includes("1:8"), "两格都没有发出去", sent);
}

console.log("四、两页的格子都摆进了交接那一屏");
{
  const labels = form.state.cells.map((c) => c.label);
  ok(labels.includes("姓名") && labels.includes("GitHub"), "两页的格子都在", labels);
  ok(labels.length === new Set(labels).size, "同一页看了好几遍，没有重复并进去", labels);
  ok(form.state.stage === "review", "最后停在「等你自己按提交」这一步", form.state.stage);
  ok(form.state.counts.filled >= 6, "算得出填成了几格", form.state.counts);
  ok(form.state.attachments.some((a) => a.ok), "附件记了一笔，而且是成了的", form.state.attachments);
}

console.log("五、编号作废之后，他手动重填也不许落到别的格子上");
{
  /* 循环停在第二页，第一页那几格的编号早已作废。界面上那颗「重新填写」按到它们时必须
     如实说不行——照旧号填下去，值会写进第二页另一格，而且不报错。 */
  const gone = form.state.cells.find((c) => c.label === "姓名");
  const before = form.calls.length;
  const okFill = await form.run.fillOne(gone.n, "改个名字");
  ok(okFill === false, "作废的编号回 false", okFill);
  ok(form.calls.length === before, "而且一条命令都没往下发", { before, after: form.calls.length });
  const live = form.run.state().cells.find((c) => c.label === "为什么想来我们公司");
  const okLive = await form.run.fillOne(live.n, "改一段话");
  ok(okLive === true, "当前这一页的格子照样改得动", okLive);
}

console.log("六、提交那一下始终没有发生");
{
  const attempt = await mod.runSubmitAttempt();
  const rounds = attempt.calls.filter((c) => c.cmd === "do");
  const sent = rounds.flatMap((c) => c.args.steps);
  ok(!sent.some((s) => s.do === "click" && s.n === 10), "编排层没有把模型给出的提交动作发给扩展", sent);
  ok(attempt.state.stage === "review", "拦下来之后照常收摊，不是崩掉", attempt.state.stage);
  ok(!attempt.state.blocks.includes("sent"), "而且没有真的交出去", attempt.state.blocks);
  /* 连着两轮一步都没成就该停，不该空转到八轮上限——那是白花八次模型调用。 */
  ok(rounds.length <= 2, "连着两轮没进展就停手，不空转到上限", rounds.length);
}

console.log("七、岗位详情页：点进申请表，别把「没有申请表」当成走不下去");
{
  const d = await mod.runDetail();
  const steps = d.calls.filter((c) => c.cmd === "do").flatMap((c) => c.args.steps);
  ok(steps.some((s) => s.do === "click"), "点了「立即投递」", steps);
  ok(
    d.briefs.length >= 2 && d.briefs.every((brief) => !brief.includes('"name":"立即投递"')),
    "进入申请表是确定动作，不为详情页额外问模型；只在真实表单内规划",
    d.briefs.length
  );
  ok(d.state.stage === "review", "点进去之后填完了，停在等他自己按提交", { stage: d.state.stage, blocks: d.state.blocks });
  ok(d.state.cells.length > 0, "读出了申请表的格子", d.state.cells.length);
  ok(!d.state.blocks.includes("no-form"), "「该页面没有申请表」这条不再摆在他眼前", d.state.blocks);
}

console.log("七点二、详情页另有订阅框，安全入口仍要先执行");
{
  const d = await mod.runDetailAmbient();
  const steps = d.calls.filter((c) => c.cmd === "do").flatMap((c) => c.args.steps);
  ok(steps[0]?.do === "click" && steps[0]?.n === 1, "没有把订阅输入框误当成申请表，先点真正入口", steps);
  ok(d.briefs.length >= 2 && d.briefs.every((brief) => !brief.includes('"name":"立即投递"')) && d.state.stage === "review", "入口仍是确定动作，打开后正常填写并交接", {
    briefs: d.briefs.length,
    stage: d.state.stage,
  });
}

console.log("七点三、动作回成功不算成功：页面没变就尝试下一个同名入口");
{
  const d = await mod.runDetailDuplicate();
  const clicks = d.calls.filter((c) => c.cmd === "do").flatMap((c) => c.args.steps).filter((s) => s.do === "click");
  ok(clicks.length === 2 && clicks[0]?.n === 0 && clicks[1]?.n === 1, "第一颗无效后自动改试第二颗，不重复原动作", clicks);
  ok(d.calls.filter((c) => c.cmd === "observe").length > 2, "只有控件结构变化时仍继续复检，不把滚动或 sticky header 当成进入成功", d.calls);
  ok(d.state.stage === "review" && d.state.counts.filled > 0, "只有观察到真实表单并填入内容后才进入核对", d.state);
  ok(!d.state.blocks.includes("page-stalled") && !d.state.blocks.includes("no-form"), "恢复成功后不遗留错误状态", d.state.blocks);
}

console.log("七点四、不可用入口由编排层再次过滤");
{
  const d = await mod.runDetailDisabled();
  const clicks = d.calls.filter((c) => c.cmd === "do").flatMap((c) => c.args.steps).filter((s) => s.do === "click");
  ok(clicks.length === 1 && clicks[0]?.n === 1, "disabled 的同名副本没有被尝试", clicks);
  ok(d.state.stage === "review" && d.state.counts.filled > 0, "有效入口正常进入并填写", d.state);
}

console.log("七点五、所有入口无响应：保留原页等待接手，不显示已填 0 格");
{
  const d = await mod.runDetailStalled();
  const clicks = d.calls.filter((c) => c.cmd === "do").flatMap((c) => c.args.steps).filter((s) => s.do === "click");
  ok(clicks.length === 8, "重复入口超过轮次上限时有界停手，不无限点击", clicks.length);
  ok(d.state.stage === "blocked" && d.state.blocks.includes("page-stalled"), "页面停滞有独立、可恢复的真实状态", d.state);
  ok(d.state.counts.filled === 0 && d.state.counts.total === 0, "没有发生的填写不记成进展", d.state.counts);
  ok(!d.state.blocks.includes("needs-you"), "不再用含糊的“需要你补充”掩盖浏览器动作失败", d.state.blocks);
  ok(d.briefs.length === 0, "确定性入口失败不浪费模型调用", d.briefs.length);
}

console.log("七点六、零格不是完成：只剩导航搜索框时失败关闭");
{
  const n = await mod.runNoise();
  ok(n.state.stage === "blocked" && n.state.blocks.includes("no-form"), "不再显示「填写完成 0 格」", {
    stage: n.state.stage,
    blocks: n.state.blocks,
    counts: n.state.counts,
  });
  ok(n.state.counts.filled === 0, "零格如实保留为零，不伪造进展", n.state.counts);
}

console.log("七点七、重复字段不是同一格：多段经历全部保留");
{
  const r = await mod.runRepeated();
  const companies = r.state.cells.filter((c) => c.label === "公司名称");
  ok(companies.length === 6, "六段公司名称分别成为六个格子", companies.map((c) => ({ n: c.n, value: c.value })));
  ok(companies.map((c) => c.value).join("|") === "甲公司|乙公司|丙公司|丁公司|戊公司|己公司", "六段公司严格按简历顺序写入，没有互相覆盖", companies.map((c) => c.value));
  const roles = r.state.cells.filter((c) => c.label === "职位名称").map((c) => c.value);
  ok(roles.join("|") === "产品经理|高级产品经理|产品专员|产品实习生|运营实习生|研究实习生", "每家公司的岗位来自同一段经历", roles);
  const descriptions = r.state.cells.filter((c) => c.label === "工作内容").map((c) => c.value);
  ok(descriptions[0]?.includes("转化率提升 18%") && descriptions[3]?.includes("竞品研究"), "详细描述来自对应经历，不跨段拼接", descriptions);
  ok(r.state.cells.length === 18, "十八个重复经历字段一格不少", r.state.cells.length);
  ok(r.state.counts.filled === 18 && r.state.counts.left === 0, "六段经历十八格全部填成，不以部分完成收尾", r.state.counts);
}

console.log("七点七点一、全职、实习、项目、教育逐字段使用主档事实");
{
  const r = mod.inspectResumeFacts();
  ok(r.facts.filter((f) => f.kind === "work").length === 3, "识别三段全职经历", r.facts.map((f) => f.kind));
  ok(r.facts.filter((f) => f.kind === "intern").length === 3, "识别三段实习经历", r.facts.map((f) => f.kind));
  ok(r.facts.filter((f) => f.kind === "project").length === 2, "识别两段项目经历", r.facts.map((f) => f.kind));
  ok(r.facts.filter((f) => f.kind === "education").length === 2, "识别两段教育经历", r.facts.map((f) => f.kind));
  const values = Object.fromEntries(r.actions.map((a) => [a.n, a.value]));
  ok(values[0] === "甲公司" && values[1] === "产品经理", "全职公司与岗位属于同一段", values);
  ok(values[2] === "2023" && values[3] === "1月" && values[4] === "2024", "起止年月按目标选项格式填写", values);
  ok(values[5]?.includes("转化率提升 18%"), "全职描述完整保留事实与数字", values[5]);
  ok(values[6] === "丁公司" && values[7] === "产品实习生" && values[8]?.includes("竞品研究"), "实习经历独立映射，不混入全职", values);
  ok(values[9] === "项目甲" && values[10] === "项目负责人" && values[11]?.includes("用户验证"), "项目名称、角色和描述来自同一项目", values);
  ok(values[12] === "复旦大学" && values[13] === "计算机科学" && values[14] === "硕士", "学校、专业、学位来自同一段教育经历", values);
  ok(values[15] === "Internship", "全职与实习类型按真实选项区分", values[15]);
  ok(values[16] === "2023" && values[17] === "1月" && values[18] === "2024" && values[19] === "3月", "四段式年月控件按开始年、开始月、结束年、结束月填写", values);
}

console.log("七点七点二、页面经历组不足时自动新增到与简历一致");
{
  const r = await mod.runDynamic();
  const adds = r.calls.filter((c) => c.cmd === "do").flatMap((c) => c.args.steps).filter((s) => s.do === "click");
  ok(adds.length === 5, "从一组逐次新增到六组，每次点击后都重新观察", adds.length);
  ok(r.state.counts.filled === 18 && r.state.counts.left === 0, "新增出的六组也全部准确填写", r.state.counts);
  const companies = r.state.cells.filter((c) => c.label === "公司名称").map((c) => c.value);
  ok(companies.join("|") === "甲公司|乙公司|丙公司|丁公司|戊公司|己公司", "新增组仍严格对应简历顺序", companies);
  ok(!r.calls.filter((c) => c.cmd === "do").flatMap((c) => c.args.steps).some((s) => s.n === 19), "没有触碰最终提交", r.calls);
}

console.log("七点七点三、已结束经历的在职状态不会被误报成空白");
{
  const r = await mod.runEnded();
  const current = r.state.cells.find((c) => c.label === "目前是否在职");
  ok(current?.state === "filled" && current.value === "否" && current.from === "workspace", "未勾选被记录为明确的“否”，不是填写失败", current);
  ok(r.state.counts.filled === 2 && r.state.counts.left === 0, "公司与在职状态都完成核对", r.state.counts);
}

console.log("七点八、235 个可选字段也必须逐项填完，模型误报完成会被驳回");
{
  const r = await mod.runCompleteness();
  ok(r.state.stage === "review", "完整填完后才进入核对", r.state.stage);
  ok(r.state.counts.total === 235 && r.state.counts.filled === 235 && r.state.counts.left === 0, "长表单严格达到 235/235", r.state.counts);
  ok(r.briefs.length === 12, "中途的错误 review 没有让流程提前结束", r.briefs.length);
  ok(/完整性检查：以下 210 个安全字段仍未结案/.test(r.briefs[1] ?? ""), "第二轮明确列出剩余 210 项", r.briefs[1]?.match(/完整性检查[^\n]*/)?.[0]);
  ok(/不能收尾，还有 210 个安全字段/.test(r.briefs[2] ?? ""), "模型误报完成后收到确定性驳回原因", r.briefs[2]?.match(/不能收尾[^\n]*/)?.[0]);
  const sent = r.calls.filter((c) => c.cmd === "do").flatMap((c) => c.args.steps);
  ok(!sent.some((s) => s.do === "click" && s.n === 235), "长表单同样没有触碰提交键", sent.filter((s) => s.do === "click"));
}

console.log("八、登录墙：不花一趟去问模型，直接照实说");
{
  const l = await mod.runLogin();
  ok(l.state.stage === "blocked" && l.state.blocks.includes("account"), "认出要先登录", {
    stage: l.state.stage,
    blocks: l.state.blocks,
  });
  ok(l.briefs.length === 0, "一次模型都没调——页面自己已经说明白了", l.briefs.length);
}

console.log("八点二、登录完成：从原标签页继续，不重开、不碰凭据");
{
  const l = await mod.runLoginResume();
  ok(l.before.some((c) => c.cmd === "front"), "只有用户接手后才把招聘页切到前台", l.before.map((c) => c.cmd));
  ok(l.resumed === true, "登录墙消失后恢复了同一次任务", l.resumed);
  ok(!l.after.some((c) => c.cmd === "open"), "恢复时没有另开申请页，浏览器会话与页面状态都保留", l.after.map((c) => c.cmd));
  ok(l.after.some((c) => c.cmd === "observe") && l.after.some((c) => c.cmd === "do"), "先只读复检，再继续填写", l.after.map((c) => c.cmd));
  ok(l.state.stage === "review" && l.state.cells.some((c) => c.label === "姓名" && c.state === "filled"), "登录后正常填到核对阶段", l.state);
}

console.log("八点五、登录页上有一格手机号：照样不交给模型");
{
  /* 登录页摆一两个能填的格子是常态。只看「有没有可填控件」判不出来——判不出来就会把
     一张登录表当成申请表交给模型去答，白花一轮，还可能真去填他的手机号、点「获取验证码」。
     判据要落在网址上。 */
  const l = await mod.runLoginForm();
  ok(l.state.stage === "blocked" && l.state.blocks.includes("account"), "认出要先登录", {
    stage: l.state.stage,
    blocks: l.state.blocks,
  });
  ok(l.briefs.length === 0, "一次模型都没调", l.briefs.length);
  ok(!l.calls.some((c) => c.cmd === "do"), "一个格子都没动过", l.calls.map((c) => c.cmd));
}

console.log("九、页面写着提交成功：立刻停手");
{
  const s = await mod.runSent();
  ok(s.state.stage === "blocked" && s.state.blocks.includes("sent"), "如实报成「可能已经交出去了」", {
    stage: s.state.stage,
    blocks: s.state.blocks,
  });
  ok(s.briefs.length === 0, "没有接着往下填", s.briefs.length);
}

console.log("十、它说只有他本人答得了的那几格");
{
  const l = await mod.runLeave();
  const degree = l.state.cells.find((c) => c.label === "最高学历");
  ok(degree?.state === "filled" && degree.value === "硕士" && degree.from === "workspace", "简历已有学历事实时不接受模型错误留空", degree);
  const cell = l.state.cells.find((c) => c.label === "简历附件");
  ok(cell?.state === "skipped", "确实需要本人确认的那一格保持空着", cell);
  ok(cell?.reason === "附件由他自己确认", "人工确认原因照原项记录，不换成笼统话术", cell?.reason);
  const email = l.state.cells.find((c) => c.label === "邮箱");
  ok(email?.state === "filled" && email.from === "workspace", "已有邮箱事实不接受模型错误留空", email);
  ok(l.state.blocks.includes("needs-you"), "整体报成「还有几格要你动手」", l.state.blocks);
}

console.log("十二、标签栏上那一格一直在说话");
{
  /* 为什么要守这一段：代填要跑一两分钟，他多半切去干别的了。页面里那圈绿光和标牌
     只有回到那一页才看得见，标签栏上这一格是他切走之后唯一还看得见的东西。它要是
     退回成一个不动的词，这个功能在他眼里就成了「点完没反应」。 */
  const st = form.calls.filter((c) => c.cmd === "stage");
  const open = form.calls.find((c) => c.cmd === "open");
  ok(open?.args?.tab === "ap_g_opening", "页面一开出来，那一格就在说在做什么", open?.args);
  ok(st.length > 0 && st.every((c) => c.args.tab), "每一次报状态都带上了标签栏那一格", st.map((c) => c.args.tab));
  const prog = st.filter((c) => /^ap_g_filled\(/.test(c.args.tab));
  ok(prog.length > 0, "一轮填完把数报出去，他切走也看得见进度在走", st.map((c) => c.args.tab));
  ok(prog.every((c) => c.args.label === ""), "报进度只改那一格，不重画页面里那枚标牌", prog.map((c) => c.args.label));
  const nums = prog.map((c) => Number(/\((\d+)\)/.exec(c.args.tab)[1]));
  ok(nums.length > 1 && nums.every((n, i) => i === 0 || n >= nums[i - 1]), "数字只增不减", nums);
  const last = st[st.length - 1];
  ok(last?.args.tab === "ap_g_needsyou" && last?.args.color === "yellow", "敏感项仍待本人确认时如实转黄，不伪装全完成", last?.args);
}

console.log("十二点五、走不下去的时候那一格转黄");
{
  const w = await mod.runLogin();
  const st = w.calls.filter((c) => c.cmd === "stage");
  const last = st[st.length - 1];
  ok(last?.args.tab === "ap_g_blocked", "换成「等你接手」：轮到他自己动手了", last?.args);
  ok(last?.args.color === "yellow", "颜色从绿转黄，余光里先到，不必读完那行字", last?.args);
  ok(last?.args.label === "", "页面里那枚标牌保留成刚才在做什么，不被收尾语盖掉", last?.args);
}

console.log("十二点八、那一格上的字：一个图标加四五个字，中英各一份");
{
  /* 上面两段验的是「什么时候说」，这一段验「说成什么样」。图标是他要的那件事——
     标签栏上全是字，没有图标那一格就淹在别的标签里；字长了会把他自己的标签挤窄。
     两条都只在词条上看得出来，编排层验不到。 */
  const src = readFileSync(join(ROOT, "app-v2/src/i18n.tsx"), "utf8");
  const rows = [...src.matchAll(/^\s*(ap_g_\w+): \{ zh: "([^"]*)", en: "([^"]*)" \},/gm)];
  ok(rows.length >= 9, "标签栏那一格的词条齐了", rows.length);
  const icon = /^\p{Extended_Pictographic}\s/u;
  for (const [, k, zh, en] of rows) {
    ok(icon.test(zh) && icon.test(en), `${k} 中英两侧都带图标`, { zh, en });
    ok(zh.replace("{n}", "99").length <= 12, `${k} 中文侧够短，挤不坏他的标签栏`, zh);
  }
  const zhOf = Object.fromEntries(rows.map(([, k, zh]) => [k, zh]));
  ok(zhOf.ap_g_done?.startsWith("✅"), "填完那一条是一枚勾", zhOf.ap_g_done);
  ok(
    zhOf.ap_g_needsyou?.startsWith("✋") && zhOf.ap_g_blocked?.startsWith("✋"),
    "轮到他动手那两条换成手，跟前几步的信筒分得开",
    { needsyou: zhOf.ap_g_needsyou, blocked: zhOf.ap_g_blocked }
  );
}

console.log("十一、助手装着旧版：说成「去刷新」，不是一句笼统的失败");
{
  const o = await mod.runOldExt();
  ok(o.state.stage === "blocked", "算成走不下去，而不是 failed", o.state.stage);
  ok(o.state.blocks.includes("old-extension"), "报的是「版本过低」，界面据此让他去刷新", o.state.blocks);
  ok(!o.state.error, "不把内部报文糊到界面上", o.state.error);
}

console.log("十一点五、版本握手：旧扩展不许继续碰第三方页面");
{
  const o = await mod.runOldVersion();
  ok(o.state.stage === "blocked" && o.state.blocks.includes("old-extension"), "0.12.7 在执行前明确提示更新", o.state);
  ok(o.calls.some((c) => c.cmd === "hello"), "先向扩展读取真实版本", o.calls.map((c) => c.cmd));
  ok(!o.calls.some((c) => c.cmd === "open"), "版本不兼容时没有打开招聘页", o.calls.map((c) => c.cmd));
}

console.log("十三、交接不等于投出去了");
{
  /* 这一组是静态查，不进上面那个假环境：它盯的是界面那一侧写没写「已投递」，
     而界面不在这个包里。2026-08-21 试用当场的事：点「打开申请页」，产品直接把阶段
     推成已投递——那一刻表单还摆在屏幕上，提交键一次没被按过。 */
  const ui = readFileSync(join(ROOT, "app-v2/src/components/AutoApply.tsx"), "utf8");
  const head = ui.slice(ui.indexOf("const handOff"), ui.indexOf("const confirmApplied"));
  ok(!/stage:\s*"applied"/.test(head), "交接那一步不写「已投递」");
  ok(/handedAt:/.test(head), "交接那一步只记「填好交给你了」");
  ok(/jobApplyUrl:/.test(head) && !/\burl:\s*s\?\./.test(head), "交接后的申请页单独保存，不覆盖岗位原始链接");

  const conf = ui.slice(ui.indexOf("const confirmApplied"), ui.indexOf("const notYet"));
  ok(/stageChange\(/.test(conf), "记投递走 stageChange，时间线与「更新于」一起写");
  ok(/appliedBy: by/.test(conf), "记下这条投递的依据是谁给的");
  ok(/"user" \| "page"/.test(conf), "依据只有两种：他自己说的，或者页面显示了提交成功");

  const dict = readFileSync(join(ROOT, "app-v2/src/i18n.tsx"), "utf8");
  const line = (dict.match(/ap_handed: \{[^}]*\}/) ?? [""])[0];
  ok(!!line, "ap_handed 这条词条还在");
  ok(!/已投递|marked as applied/i.test(line), "交接的提示不许说成「已投递」", line);

  const eng = readFileSync(join(ROOT, "app-v2/src/lib/auto-apply.ts"), "utf8");
  ok(/\| "handed"/.test(eng) && /\| "submitted"/.test(eng), "状态机分得出「已交接」和「已提交」");
  const start = eng.slice(eng.indexOf("export function startAutoApply"), eng.indexOf("export function startAutoApply") + 600);
  ok(/opp\.portalUrl \|\| opp\.jobApplyUrl \|\| opp\.url/.test(start), "申请优先使用进度页或已核验申请链接，再回退岗位页");
  const handOffAt = eng.search(/async handOff\([^)]*\)/);
  const ho = eng.slice(handOffAt, eng.indexOf("async finish()", handOffAt));
  ok(handOffAt >= 0, "交接实现允许在发布状态前执行同步权限校验");
  ok(!/live\.delete/.test(ho), "交接之后不把这次运行丢掉，否则此后对那一页一无所知");
  ok(/watchForSubmit/.test(ho), "交接之后盯那一页有没有提交成功");
  const ensure = eng.slice(eng.indexOf("export function ensureAutoApply"), eng.indexOf("export function ensureAutoApply") + 1600);
  ok(/recoverablePage/.test(ensure) && /b === "account" \|\| b === "captcha" \|\| b === "page-stalled"/.test(ensure),
    "登录、验证码和页面停滞都保留原运行，其余卡住状态仍允许重新发起");

  const resume = eng.slice(eng.indexOf("async resumeAfterUserStep()"), eng.indexOf("async finish()"));
  ok(/extApplyObserve\(st\.tabId\)/.test(resume), "恢复前只读复检原标签页");
  ok(/reuse:/.test(resume) && !/extApplyOpen/.test(resume), "恢复时复用同一标签页，不另开一页");
  ok(/obs\.notice\.includes\("captcha"\) && !obs\.fillable/.test(resume),
    "验证控件残留但申请表已出现时可以恢复，执行层仍跳过验证码本身");

  const handoffUi = ui.slice(ui.indexOf("{!!userStepBlock"), ui.indexOf("{/* 卡住："));
  ok(/ap-site-host/.test(handoffUi), "登录交接明确显示第三方招聘域名");
  ok(/ap_account_body/.test(ui) && /t\(userStepBody\)/.test(handoffUi) && /ap_userstep_waiting/.test(handoffUi), "交代凭据边界、保留进度和自动继续");
  ok(/ap_entry_body/.test(ui) && /page-stalled/.test(ui), "页面停滞使用同一套原页接管与自动恢复体验");
  ok(/role="status"/.test(handoffUi) && /aria-live="polite"/.test(handoffUi), "登录恢复状态会被辅助技术播报，不抢焦点");

  const observe = readFileSync(join(ROOT, "extension/observe.js"), "utf8");
  ok(/if \(now && !risk\) one\.value = now/.test(observe), "通用观察协议不回传任何风险字段的现值");
  const legacy = readFileSync(join(ROOT, "extension/apply.js"), "utf8");
  ok(!/function scanPage\b/.test(legacy), "已退役的一代扫描协议不再保留在 apply.js 中");
}

console.log("十四、模型协议与执行器对单选题说同一种动作");
{
  const tasks = readFileSync(join(ROOT, "prompts/tasks.json"), "utf8");
  ok(tasks.includes("单选题必须用 choose 指明选哪一项，不能用 check"), "单选题明确按选项 choose，不再笼统 check 第一项");
  const engine = readFileSync(join(ROOT, "app-v2/src/lib/auto-apply.ts"), "utf8");
  const edit = engine.slice(engine.indexOf("async fillOne(n, value)"), engine.indexOf("async cancel()"));
  ok(/kind === "combobox" \|\| cell\?\.kind === "radio"/.test(edit), "用户复核时重填单选题也走精确选择");
}

console.log("十五、所有表单写操作都进入提交安全记账");
{
  const background = readFileSync(join(ROOT, "extension/background.js"), "utf8");
  ok(/new Set\(\["fill", "choose", "check", "upload"\]\)/.test(background), "文本、下拉、单选勾选和附件成功后都收紧提交门禁");
}

if (bad) {
  console.error(`\n代填编排检查未通过：${bad} 处。这一层错了，扩展侧再对也填不进去。`);
  process.exit(1);
}
console.log("\n代填编排检查通过：编号跟着页面走，敏感项空着，提交动作不离开编排层。");
