/* ============================================================================
   邮件 → 看板进度
   ----------------------------------------------------------------------------
   投出去之后的状态变化，几乎全部发生在邮箱里：收到申请的自动回执、约初筛、发笔试、
   约面试、发 offer、发拒信。人要一封封读完再回来手动改看板，改着改着就不改了，
   看板上的阶段于是永远停在「已投递」。

   这里做三件事：认出哪些邮件与求职有关、看懂它说的是哪一步、对上看板里的哪个机会。

   一条纪律：认出来了也不直接改。看板是用户的判断记录，让程序悄悄改动它，出一次错
   就再也不敢信了。所以这里只产出「建议」，逐条摆出来给他点确认——判断错了他一眼
   就能看见，也能直接改。

   收信的路子和判断的逻辑分开：这个文件只管判断，谁把邮件递进来都行（浏览器助手读
   你开着的邮箱页、手动粘贴，将来接别的邮箱）。
   ============================================================================ */

import { genJson } from "./gen";
import { canonicalCompanyName } from "./company-identity";
import type { Opportunity, Stage } from "../data/types";

export interface RawMail {
  id: string;
  from: string;
  subject: string;
  /** ISO */
  date: string;
  /** 纯文本正文 */
  body: string;
}

/** 邮件说的是求职流程里的哪一步 */
export type MailEvent =
  | "ack"        // 收到申请的回执
  | "assessment" // 笔试、测评、带回家作业
  | "screen"     // HR 初筛，约时间
  | "interview"  // 约面试
  | "offer"
  | "reject"
  | "other";     // 与求职有关但不改变阶段（补材料、改时间、群发招聘广告）

export interface MailRead {
  id: string;
  /** 与这个人的求职流程有关吗。招聘广告、社群周报这类算 false */
  relevant: boolean;
  event: MailEvent;
  company: string;
  role: string;
  /** 邮件里提到的时间安排（面试时间、截止时间），原文写法 */
  when: string;
  /** 一句话说清这封邮件讲了什么 */
  summary: string;
  /** 要他做的事，没有就空 */
  todo: string;
}


/** 一批一批读，一批 8 封——正文长，塞太多会被截断。 */
export async function readMails(mails: RawMail[], signal?: AbortSignal, batchSize = 8): Promise<MailRead[]> {
  if (!mails.length) return [];
  const batches: RawMail[][] = [];
  for (let i = 0; i < mails.length; i += batchSize) batches.push(mails.slice(i, i + batchSize));
  const out = await Promise.all(
    batches.map(async (b) => {
      const text = b
        .map((m) => `id: ${m.id}\n发件人: ${m.from}\n时间: ${m.date}\n主题: ${m.subject}\n正文:\n${m.body.slice(0, 2500)}`)
        .join("\n\n=====\n\n");
      try {
        const r = await genJson<{ items?: Partial<MailRead>[] }>("mail.read", { brief: text }, { signal });
        const byId = new Map((r.items ?? []).filter((x) => x?.id).map((x) => [String(x.id), x]));
        return b.map((m) => {
          const v = byId.get(m.id);
          return {
            id: m.id,
            relevant: v?.relevant === true,
            event: (["ack", "assessment", "screen", "interview", "offer", "reject", "other"].includes(v?.event ?? "")
              ? v!.event
              : "other") as MailEvent,
            company: canonicalCompanyName(String(v?.company ?? "").trim()),
            role: String(v?.role ?? "").trim(),
            when: String(v?.when ?? "").trim(),
            summary: String(v?.summary ?? "").trim(),
            todo: String(v?.todo ?? "").trim(),
          };
        });
      } catch {
        // 读不动这一批就当无关，不要因为一次判断失败就乱动看板
        return b.map((m) => ({
          id: m.id, relevant: false, event: "other" as const,
          company: "", role: "", when: "", summary: "", todo: "",
        }));
      }
    })
  );
  return out.flat();
}

/* ---- 对到看板上 ------------------------------------------------------------- */

/** 邮件说的这一步，对应看板上的哪个阶段。other 与 ack 之外都往前推。 */
const STAGE_OF: Partial<Record<MailEvent, Stage>> = {
  ack: "applied",
  assessment: "screening",
  screen: "screening",
  interview: "interviewing",
  offer: "offer",
  reject: "closed",
};

/** 阶段的先后。邮件晚到、乱序到，都不该把进度往回拽。 */
const ORDER: Stage[] = ["sourced", "matched", "tailored", "applied", "screening", "interviewing", "offer", "closed"];
function rank(s: Stage): number {
  return ORDER.indexOf(s);
}

function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9一-龥]+/g, "");
}

/** 邮件里的公司名和看板上的常常写法不同（「字节跳动」对「ByteDance」、带不带「有限公司」）。
    先要求一方包含另一方，再退回按最长公共前缀，都对不上就算没找到——宁可让他手选。 */
export function matchOpportunity(company: string, role: string, opps: Opportunity[]): Opportunity | null {
  const c = norm(canonicalCompanyName(company));
  if (!c) return null;
  const cands = opps.filter((o) => {
    const oc = norm(canonicalCompanyName(o.company, o.url));
    return oc && (oc.includes(c) || c.includes(oc));
  });
  if (!cands.length) return null;
  if (cands.length === 1) return cands[0];
  // 同一家公司投了多个岗位，再按岗位名收敛
  const r = norm(role);
  if (r) {
    const byRole = cands.find((o) => {
      const or = norm(o.role);
      return or && (or.includes(r) || r.includes(or));
    });
    if (byRole) return byRole;
  }
  // 还是分不清就挑最近动过的那个
  return cands.sort((a, b) => Date.parse(b.updatedAt ?? "0") - Date.parse(a.updatedAt ?? "0"))[0];
}

export interface Suggestion {
  mailId: string;
  read: MailRead;
  /** 对上的机会；没对上时为 null，界面让用户手选或新建 */
  opp: Opportunity | null;
  /** 建议改到的阶段；不需要改阶段时为 null */
  toStage: Stage | null;
  /** 要写进时间线的一条 */
  timeline: { date: string; event: string };
}

/** 把读出来的邮件变成一条条可以逐个确认的建议。不改任何数据。 */
export function toSuggestions(reads: MailRead[], mails: RawMail[], opps: Opportunity[]): Suggestion[] {
  const byId = new Map(mails.map((m) => [m.id, m]));
  const out: Suggestion[] = [];
  for (const r of reads) {
    if (!r.relevant) continue;
    const m = byId.get(r.id);
    const opp = matchOpportunity(r.company, r.role, opps);
    const target = STAGE_OF[r.event] ?? null;
    // 已经走得更靠前了就不往回拽——面试完又收到一封系统回执是常事
    const toStage = target && opp && rank(target) > rank(opp.stage) ? target : target && !opp ? target : null;
    out.push({
      mailId: r.id,
      read: r,
      opp,
      toStage: opp && toStage && rank(toStage) <= rank(opp.stage) ? null : toStage,
      timeline: {
        date: (m?.date ?? "").slice(0, 10),
        event: [r.summary, r.when && `（${r.when}）`].filter(Boolean).join(""),
      },
    });
  }
  return out;
}
