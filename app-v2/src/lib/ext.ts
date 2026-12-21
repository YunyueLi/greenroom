/* ============================================================================
   浏览器扩展这一侧
   ----------------------------------------------------------------------------
   为什么要有扩展：投出去以后的进展散在各家邮箱和各公司自己的招聘系统里，都要先登录。
   按邮箱一家家接授权接不完，公司招聘系统更是没有接口；而用户的浏览器里本来就登着这些
   账号，页面上就写着「简历已通过初筛」。所以让扩展去读他自己已经打开的页面。
   扩展代码在仓库的 extension/ 目录，只有取文字这一件事，判断全在这边做。

   通信不写死扩展 ID：ID 是打包时生成的，自己装一份、改一版都会变。反过来由扩展在
   Greenroom 页面的 html 上留一个记号（data-gr-ext=版本号）并挂一个消息通道，这边
   靠记号判断装没装，靠 window.postMessage 收发。

   扩展刚装上时这一页里没有那个通道（内容脚本只在页面加载时注入），所以界面要说
   「装完刷新一下」，而不是一直转圈。
   ============================================================================ */

import { useSyncExternalStore } from "react";
import { genJson } from "./gen";
import { canonicalCompanyName } from "./company-identity";
import type { RawMail, MailRead, MailEvent } from "./mail";

/* ---- 从哪儿装 ----------------------------------------------------------------
   上架之后填商店地址，界面上那颗按钮就变成一键跳商店（点一下「添加到 Chrome」，之后
   自动更新）。空着的时候走压缩包那条旧路：下载、解压、开发者模式加载——这条路只有
   愿意折腾的人走得完，所以上架是这件事的正解，提交材料见 docs/extension-store.md。 */
export const EXT_STORE_URL = "";

/** 该把人送到哪儿去装 */
export const extInstallUrl = () => EXT_STORE_URL || "/greenroom-extension.zip";

/* ---- 装没装 ---------------------------------------------------------------- */

export function extVersion(): string | null {
  return document.documentElement.dataset.grExt || null;
}

export function hasExt(): boolean {
  return !!extVersion();
}

/** 扩展在 document_start 就留记号，但页面脚本可能更早跑到，所以两头都听一下 */
function subscribe(cb: () => void): () => void {
  window.addEventListener("gr-ext-ready", cb);
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-gr-ext"] });
  return () => {
    window.removeEventListener("gr-ext-ready", cb);
    mo.disconnect();
  };
}

export function useExt(): string | null {
  return useSyncExternalStore(subscribe, extVersion, () => null);
}

/* ---- 调用 ------------------------------------------------------------------ */

export class ExtError extends Error {
  constructor(
    public kind: "not-installed" | "timeout" | "failed" | "need-permission",
    message = ""
  ) {
    super(message);
  }
}

let seq = 0;

/**
 * 发一条命令给扩展。默认等 60 秒——后台打开几个招聘系统的页面、等单页应用渲染完，
 * 慢的时候真会花掉大半分钟，超时太短会把成功的活判成失败。
 */
function req<T>(cmd: string, args: Record<string, unknown> = {}, timeoutMs = 60000): Promise<T> {
  if (!hasExt()) return Promise.reject(new ExtError("not-installed"));
  const id = `gr-${++seq}-${Math.random().toString(36).slice(2, 8)}`;
  return new Promise<T>((resolve, reject) => {
    const done = (fn: () => void) => {
      window.removeEventListener("message", onMsg);
      clearTimeout(timer);
      fn();
    };
    const onMsg = (e: MessageEvent) => {
      if (e.source !== window) return;
      const m = e.data;
      if (!m || m.__grext !== "res" || m.id !== id) return;
      done(() =>
        m.ok
          ? resolve(m.data as T)
          : reject(
              /* 助手装了，但还没被允许访问网页。这不是失败，是还差一次授权——
                 分开报，界面才能给出「去授权」而不是「出错了」。 */
              String(m.error || "").includes("need-permission")
                ? new ExtError("need-permission")
                : new ExtError("failed", String(m.error || ""))
            )
      );
    };
    const timer = setTimeout(() => done(() => reject(new ExtError("timeout"))), timeoutMs);
    window.addEventListener("message", onMsg);
    window.postMessage({ __grext: "req", id, cmd, args }, window.location.origin);
  });
}

export interface ExtTab {
  id: number;
  url: string;
  title: string;
  kind: "mail" | "ats" | "other";
}

export interface ExtPage {
  url: string;
  finalUrl?: string;
  title: string;
  text: string;
  /** 这一页看起来是登录页——上层告诉用户先去浏览器里登一次 */
  login?: boolean;
  contentVersion?: number;
  truncated?: boolean;
  settled?: boolean;
  error?: string;
}

export interface ExtQueued extends ExtPage {
  kind: ExtTab["kind"];
  at: string;
}

/* ---- 访问网页的权限 ----------------------------------------------------------
   助手装上时要不到任何网页的访问权（清单里写在 optional 里），第一次真要用才去要。
   这一跳绕不开：浏览器只认扩展自己页面里的点击，网页里的点击不算，所以我们只能
   叫它开一张自己的小页面，由他在那儿点。 */

/** 现在有没有被允许访问网页 */
export const extAccess = () => req<{ granted: boolean }>("access", {}, 5000);

/** 请他授权：助手会开一张自己的页面，他在那上面点一下 */
export const extAskAccess = () => req<{ granted: boolean; opened: boolean }>("askAccess", {}, 8000);

export const extHello = () => req<{ version: string; queued: number }>("hello", {}, 5000);

/**
 * 当前代填协议所需的最低扩展版本。
 *
 * 网页可以独立部署，手动加载的扩展却不会自动更新。只检查“装没装”会让旧 service
 * worker 接到新命令后继续跑，最后把代码故障误报成页面事实。版本握手必须发生在打开
 * 招聘页之前；改动注入协议、命令语义或安全门禁时同步提升这里与 manifest 版本。
 */
export const MIN_AUTO_APPLY_EXTENSION_VERSION = "0.12.8";

export function extensionVersionAtLeast(current: string, required = MIN_AUTO_APPLY_EXTENSION_VERSION): boolean {
  const parse = (value: string) => {
    const hit = /^(\d+)\.(\d+)\.(\d+)(?:\.(\d+))?$/.exec(String(value || "").trim());
    return hit ? hit.slice(1).map((part) => Number(part || 0)) : null;
  };
  const have = parse(current);
  const need = parse(required);
  if (!have || !need) return false;
  for (let i = 0; i < Math.max(have.length, need.length); i++) {
    const diff = (have[i] || 0) - (need[i] || 0);
    if (diff) return diff > 0;
  }
  return true;
}

/** 现在开着哪些页面。只回网址和标题，没有内容 */
export async function extTabs(kind?: ExtTab["kind"]): Promise<ExtTab[]> {
  const r = await req<{ items: ExtTab[] }>("tabs", kind ? { kind } : {}, 8000);
  return r.items ?? [];
}

export const extReadTab = (tabId: number) => req<ExtPage>("readTab", { tabId }, 30000);

/** 后台逐个打开这些网址读完关掉。扩展那边一次最多 8 条 */
export async function extReadUrls(urls: string[]): Promise<ExtPage[]> {
  const r = await req<{ items: ExtPage[] }>("readUrls", { urls });
  return r.items ?? [];
}

/** 取走弹窗里「先收下这一页」攒下的 */
export async function extPopQueue(): Promise<ExtQueued[]> {
  const r = await req<{ items: ExtQueued[] }>("popQueue", {}, 8000);
  return r.items ?? [];
}

/* ---- 代填 --------------------------------------------------------------------
   整条流程在 lib/auto-apply.ts，这里只把扩展命令包成带类型的函数，不放任何判断。
   扩展执行器对提交类控件硬拦截，最后提交始终由用户自己在页面上完成。 */

export type ApplyFieldKind = "text" | "textarea" | "select" | "checkbox" | "radio" | "file" | "combobox" | "richtext";

export interface ExtApplyForm {
  tabId: number;
  url: string;
  title: string;
  formUrl: string;
  adapters: string[];
  blocked: string[];
  submitLabel: string;
}

/** 把按需下载来的适配交进扩展。是网页去取、再交给扩展——扩展自己不联网 */
export const extApplyPutAdapters = (items: unknown[]) =>
  req<{ count: number }>("applyPutAdapters", { items }, 10000);

/** 后台开申请页并等待表单就绪 */
export const extApplyOpen = (url: string, groupTitle = "") =>
  req<ExtApplyForm>("applyOpen", { url, groupTitle }, 120000);

/**
 * 舞台：给被操作的那一页罩一圈绿光、挂一枚标牌，指针跟着当前这一格走。
 * 只是给人看的，不吃鼠标事件；关掉传 off。
 *
 * `tab` 是标签栏上那一格分组的标题，`color` 是它的颜色。代填要跑一两分钟，他多半会
 * 切去干别的——一切走，页面里这一整套就都看不见了，标签栏上那一格是唯一还在的。
 * 两处一次调用一起改，免得错开一步。`label` 传空串表示只报标签栏、不动页面里那枚标牌。
 */
export const extApplyStage = (tabId: number, label: string, tab = "", color = "", off = false) =>
  req<{ ok: boolean }>("applyStage", { tabId, label, tab, color, off }, 10000);

/* ---- 第二代代填：看一眼、动一下 ------------------------------------------------
   上面那一套（open / scan / fill / pick / next / enter）靠词表认按钮、靠适配数据
   认表单，认不出就干不了活，而招聘系统数以千计，词表永远写不全。下面这两条把判断
   交给模型：看清单、决定下一步、动手、再看一遍。整条循环在 lib/auto-apply.ts。

   **依然没有提交。** 拦法写在扩展那一侧（extension/observe.js 的 pageDo），
   提交词表命中的拒点，「立即投递」这类在页面已有表单时也拒点。这边说了不算。 */

/** 清单里的一条。能填的、能点的都在里面，按 n 动手 */
export interface ExtObsItem {
  n: number;
  /** 相邻观察间稳定的控件身份；编号会随页面重绘变化，不能用于重试去重 */
  actionId?: string;
  /** text / textarea / select / combo / check / radio / file / rich / button / link / tab */
  role: string;
  name: string;
  /** 这一组问的是什么。勾选框和单选钮的 name 是选项本身，问题在这里 */
  group?: string;
  /** 最近的经历卡片/小节标题。重复的公司、岗位、时间靠它绑定在同一段经历里 */
  context?: string;
  /** 原生输入类型与 autocomplete 是日期、姓名等无标题字段的可靠语义线索 */
  inputType?: string;
  autocomplete?: string;
  value?: string;
  options?: string[];
  required?: boolean;
  disabled?: boolean;
  readonly?: boolean;
  /** submit / enter / maybe-submit / password / consent / captcha / sensitive。有值就是不该碰 */
  risk?: string;
  /** risk=enter 时，这个入口与页面上的其他表单不属于同一 DOM 表单，可安全调出申请表 */
  entrySafe?: boolean;
  accept?: string;
}

export interface ExtObservation {
  tabId: number;
  url: string;
  title: string;
  items: ExtObsItem[];
  /** 这一页有几个能填的控件。零表示还没走到申请表 */
  fillable: number;
  /** 极端页面超过 1,000 个控件时明确为真；上层不得把未观察部分包装成完成 */
  truncated?: boolean;
  observed?: number;
  candidates?: number;
  /** captcha / account / closed / sent */
  notice: string[];
  /** 这一页本身就是登录页。按网址和标题判——登录页上常有一两个能填的格子，光看控件判不出来 */
  login?: boolean;
  text: string;
}

export interface ExtDoStep {
  n: number;
  do: "fill" | "click" | "choose" | "check" | "scroll" | "upload";
  value?: string;
  on?: boolean;
  wait?: number;
  /** 传附件时才有。模型只挑「哪一格要简历」，文件由这一侧给 */
  file?: { name: string; mime: string; b64: string };
}

export interface ExtDoResult {
  results: {
    n: number;
    ok: boolean;
    /** gone / is-submit / would-submit / password / no-match / not-kept / no-options / frame-gone */
    why?: string;
    got?: string;
    /** 选项没对上时把真实选项回给模型，下一轮它照着选 */
    options?: string[];
    url?: string;
  }[];
  url: string;
}

/** 把这一页读成一份带编号的清单。单页应用画得慢，超时给宽 */
export const extApplyObserve = (tabId: number, max = 1000) =>
  req<ExtObservation>("applyObserve", { tabId, max }, 45000);

/** 按编号动手。一次几步，顺序执行 */
export const extApplyDo = (tabId: number, steps: ExtDoStep[]) =>
  req<ExtDoResult>("applyDo", { tabId, steps }, 90000);

/** 把这一页推到他面前。填完到此为止 */
export const extApplyFront = (tabId: number) => req<{ ok: boolean; url: string }>("applyFront", { tabId }, 8000);

/** 他取消了，把后台那一页关掉 */
export const extApplyClose = (tabId: number) => req<{ ok: boolean }>("applyClose", { tabId }, 8000);

/* ---- 一页文字 → 一封封邮件 --------------------------------------------------- */

/**
 * 邮箱界面自己的按钮和菜单，切出来的碎块里混着这些，先扔掉。
 * 「今天」「昨天」这类不在这份名单里：它们是列表里的日期列，是分界线的一部分，
 * 扔掉会把前后两封信并成一条。
 */
const CHROME_LINES =
  /^(收件箱|已发送|发件箱|草稿箱?|已删除|垃圾邮件|广告邮件|订阅邮件|通讯录|日历|写信|回复|全部回复|转发|删除|标记|移动|刷新|全选|设置|退出|更多|搜索|附件|星标|置顶|全部邮件|未读|Inbox|Sent|Drafts?|Trash|Spam|Junk|Archive|Compose|Reply|Forward|Delete|Refresh|Settings|More|Search|Starred|Snoozed|Important|Unread)\s*(\(\d+\)|\d+)?$/i;

/** 一行里有时间或日期的样子——邮件列表每行末尾都是它，拿来当行与行的分界 */
const WHEN_LINE =
  /(\d{1,2}[:：]\d{2}|\d{1,2}\s*月\s*\d{1,2}\s*日|\d{4}[-/]\d{1,2}[-/]\d{1,2}|\b\d{1,2}\/\d{1,2}\b|^(今天|昨天|前天|周[一二三四五六日天]|星期[一二三四五六日天])$|\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2}\b|^(Today|Yesterday|Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*$)/i;

/**
 * 扩展给回来的是一整页文字，可能是打开的某一封信，也可能是一屏列表。
 *
 * 打开的信：正文成段，最长那一段就有几百上千字——整页当一封处理，判断最准。
 * 一屏列表：全是短行，「发件人 / 主题 / 时间」，切成一行一条。列表里没有正文，
 * 只能靠主题判断，所以界面上如实说：打开某一封再读会准得多。
 */
export function mailsFromPage(page: ExtPage, max = 25): RawMail[] {
  const text = (page.text || "").trim();
  if (text.length < 40) return [];

  const all = text.split("\n").map((s) => s.trim()).filter(Boolean);
  /* 怎么分清「打开的一封信」和「一屏列表」：
     列表是许多短行，每隔两三行就冒出一个日期或时间；信是几个长段落，日期只有一处。
     按段落之间的空行判断不行——不少邮箱的列表整屏没有一个空行，会被当成一封长信。 */
  const whenHits = all.filter((l) => WHEN_LINE.test(l)).length;
  const paras = all.filter((l) => l.length >= 80).length;

  if (!(whenHits >= 3 && paras <= 2)) {
    return [
      {
        id: "ext-page",
        from: "",
        subject: page.title.replace(/\s*[-–—|·]\s*(Gmail|Outlook|QQ邮箱|网易邮箱|邮箱|Mail).*$/i, "").trim(),
        date: new Date().toISOString(),
        body: text.slice(0, 6000),
      },
    ];
  }

  /* 一屏列表 → 按带时间的行切段 */
  const lines = all.filter((s) => s.length >= 2 && s.length <= 300 && !CHROME_LINES.test(s));

  const rows: string[][] = [];
  let cur: string[] = [];
  for (const ln of lines) {
    cur.push(ln);
    /* 时间行收尾一条；没有时间行时超过四行也收尾，免得整屏并成一条 */
    if (WHEN_LINE.test(ln) || cur.length >= 4) {
      rows.push(cur);
      cur = [];
    }
  }
  if (cur.length) rows.push(cur);

  return rows
    .map((r) => r.join(" | "))
    .filter((s) => s.length >= 12)
    .slice(0, max)
    .map((s, i) => ({
      id: "ext-row-" + i,
      from: "",
      subject: s.slice(0, 160),
      date: new Date().toISOString(),
      body: s,
    }));
}

/* ---- 官网进度页 → 走到哪一步 ------------------------------------------------- */


/**
 * 读官网进度页。输出与读邮件同一个形状（MailRead），所以后面对机会、给建议、
 * 逐条确认那一整套界面直接复用，不为这条路另画一遍。
 */
export async function readPortals(
  pages: { id: string; url: string; title: string; text: string }[],
  signal?: AbortSignal,
  batchSize = 4
): Promise<MailRead[]> {
  if (!pages.length) return [];
  const batches: (typeof pages)[] = [];
  for (let i = 0; i < pages.length; i += batchSize) batches.push(pages.slice(i, i + batchSize));

  const out = await Promise.all(
    batches.map(async (b) => {
      const body = b
        .map((p) => `id: ${p.id}\n网址: ${p.url}\n标题: ${p.title}\n页面文字:\n${p.text.slice(0, 3000)}`)
        .join("\n\n=====\n\n");
      const blank = (id: string): MailRead => ({
        id, relevant: false, event: "other", company: "", role: "", when: "", summary: "", todo: "",
      });
      try {
        const r = await genJson<{ items?: Partial<MailRead>[] }>("portal.read", { brief: body }, { signal });
        const byId = new Map((r.items ?? []).filter((x) => x?.id).map((x) => [String(x.id), x]));
        return b.map((p) => {
          const v = byId.get(p.id);
          if (!v) return blank(p.id);
          return {
            id: p.id,
            relevant: v.relevant === true,
            event: (["ack", "assessment", "screen", "interview", "offer", "reject", "other"].includes(v.event ?? "")
              ? v.event
              : "other") as MailEvent,
            company: canonicalCompanyName(String(v.company ?? "").trim(), p.url),
            role: String(v.role ?? "").trim(),
            when: String(v.when ?? "").trim(),
            summary: String(v.summary ?? "").trim(),
            todo: String(v.todo ?? "").trim(),
          };
        });
      } catch {
        // 读不动这一批就当没读到，不要因为一次判断失败就乱动看板
        return b.map((p) => blank(p.id));
      }
    })
  );
  return out.flat();
}
