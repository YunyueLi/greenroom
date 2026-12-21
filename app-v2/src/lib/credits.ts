/* ============================================================================
   credits
   ----------------------------------------------------------------------------
   余额是服务端的数，这里只负责取回来和显示。客户端能改的余额不叫余额，所以这份
   文件里没有任何一处自己算余额、自己扣数——扣费全在 worker 的 chargeCredits。

   两张表的区别值得说清楚，因为它们的数不一样：

   · PER_CALL 是**每次调用**扣多少，和 worker 里的 CREDIT_COST 一一对应。
     服务端只看得见一次调用，看不见「一场模拟面试」，所以扣费只能按调用来。
   · ACTION_TOTAL 是**一件事整体**大约多少，订阅页给人看的。一场模拟面试是五道题
     加一份复盘，5×8+20＝60；一场四十五分钟的实时面试大约提词九十次，270。

   两张表不能各写各的：PER_CALL 改了 ACTION_TOTAL 就得跟着改，所以总额在这里是
   由 PER_CALL 算出来的，不是抄上去的。

   余额、提示与续费只面向已登录账户；实际计量与扣费由服务端保证。
   ============================================================================ */

import { useEffect, useState } from "react";
import { apiUrl } from "./api";
import { freshToken, getSession, subscribe as onAuth } from "./auth";
import { SCORE_BATCH } from "./job-match";
import { CREDITS_SEEN_KEY } from "./local-owner";

/** 一轮找岗位典型能搜回多少条。用来估价，不是硬上限。 */
const SEARCH_HITS = 60;

/** 代填一张普通申请表大约来回几趟。用来估价，硬上限在 lib/auto-apply.ts。
    导出是给 scripts/check-credits.mjs 取真数用的——卡口自己抄一份，就验不出
    「页面上的数和真实轮次对不上」这类问题。 */
export const APPLY_ROUNDS_EST = 4;

export type CreditAction =
  | "chat"
  | "chat_tools"
  | "read_image"
  | "score"
  | "mail"
  | "stories"
  | "diagnose"
  | "live_turn"
  | "listen_min"
  | "mock_turn"
  | "setup"
  | "prep"
  | "apply_step"
  | "translate"
  | "mock_report"
  | "tailor";

/** 每次调用扣多少。必须和 worker/src/index.js 的 CREDIT_COST 保持一致。 */
export const PER_CALL: Record<CreditAction, number> = {
  chat: 1,
  chat_tools: 5,
  read_image: 1,
  score: 2,
  mail: 5,
  stories: 5,
  diagnose: 5,
  live_turn: 3,
  listen_min: 4,
  mock_turn: 8,
  setup: 10,
  prep: 5,
  apply_step: 4,
  translate: 15,
  mock_report: 20,
  tailor: 25,
};

/** 一件事整体大约多少。数由 PER_CALL 算出，不另抄一份。 */
export interface ActionRow {
  /** i18n 键，说这件事是什么 */
  k: string;
  credits: number;
  /** i18n 键，说这个数是怎么来的。一次就完的事不用写 */
  note?: string;
  /** 这个数是下限，界面上要在数字后面写「起」 */
  from?: boolean;
}

/* 实时提词一场大约多少：45 分钟按 90 次估。订阅页的价目行和实战助手的
   见底提醒都用这一个数，谁也不许自己另估一份。 */
export const LIVE_SESSION_EST = PER_CALL.live_turn * 90 + PER_CALL.listen_min * 45;

export const ACTION_TOTAL: ActionRow[] = [
  { k: "cr_a_chat", credits: PER_CALL.chat },
  /* 一轮里模型每调一次工具就要再跑一趟，所以这个数是「起」不是「就」 */
  { k: "cr_a_chat_tools", credits: PER_CALL.chat + PER_CALL.chat_tools, note: "cr_a_from", from: true },
  /* 简历诊断整个在本机跑，不调模型，所以不收。这一行留着是因为它值得被看见 */
  /* 贴一张截图问一句：读图那一步 1，加上这一轮对话本身。读图很便宜（一张界面截图
     折算下来不到 0.2 个额度），贵的是主模型拿到读图结果之后还要再跑一趟，
     那一趟就是 chat_tools。只标读图那 1 个是不老实的。 */
  { k: "cr_a_image", credits: PER_CALL.chat + PER_CALL.chat_tools + PER_CALL.read_image },
  { k: "cr_a_resume_vision", credits: PER_CALL.read_image, note: "cr_a_resume_vision_n", from: true },
  { k: "cr_a_diagnose", credits: 0 },
  { k: "cr_a_translate", credits: PER_CALL.translate },
  /* 建一条机会＝先把招聘信息读成结构，再判一次匹配 */
  { k: "cr_a_setup", credits: PER_CALL.chat + PER_CALL.setup },
  /* 预测题和调研不在建机会里一起出——它们占了那一步一半的输出，而多数人建完机会
     先看的是匹配情况。所以分出来按需跑：点开「面试」或「调研」那一栏时才生成，
     一次把两块都出齐，不点就一个 credit 都不扣。 */
  { k: "cr_a_prep", credits: PER_CALL.prep },
  /* 代填一份申请表＝看一眼页面、决定这一轮怎么走，来回几趟。
     为什么不是一次：申请表长什么样事先不知道，多页向导、点开才出来的表单、选项要
     展开才看得到的下拉，都得看过再决定下一步。一张普通的表大约四趟，长表更多，
     所以这个数是「起」不是「就」。估法在 lib/auto-apply.ts 的 MAX_ROUNDS 旁边。 */
  { k: "cr_a_apply", credits: PER_CALL.apply_step * APPLY_ROUNDS_EST, note: "cr_a_apply_n", from: true },
  { k: "cr_a_tailor", credits: PER_CALL.tailor },
  /* 找一轮岗位＝定一次搜索词，再分批给搜到的岗位打分。批数照真实批大小算，
     不写死——第一版这里拍了个 5，实际是 8 条一批、六十条要跑八批，订阅页上的
     数比真扣的少了一半。价目表里凡是「大概几批」这种数，都必须从代码里取。 */
  { k: "cr_a_search", credits: PER_CALL.chat + PER_CALL.score * Math.ceil(SEARCH_HITS / SCORE_BATCH), note: "cr_a_search_n" },
  /* 一场模拟＝5 道题 + 1 份复盘 */
  { k: "cr_a_mock", credits: PER_CALL.mock_turn * 5 + PER_CALL.mock_report, note: "cr_a_mock_n" },
  /* 实时提词按次扣，估法见 LIVE_SESSION_EST */
  { k: "cr_a_live", credits: LIVE_SESSION_EST, note: "cr_a_live_n" },
];

/** 余额低到该提一句了 */
export const LOW = 50;
/** 余额低到发起动作前要拦一下 */
export const CRITICAL = 15;

export interface LedgerRow {
  at: string;
  action: string;
  amount: number;
  balance_after: number;
  ref?: string;
}

export interface Credits {
  balance: number;
  byok?: { eligible: boolean; source: "plan" | "lifetime" | null; expiresAt: string | null } | null;
  tier: "free" | "month" | "annual" | "pass" | "unlimited";
  entitlement: {
    tier: string;
    expires: string | null;
    plan: string | null;
    provider: string | null;
    subscription_id: string | null;
    cancel_at_period_end: number;
  } | null;
  next_expiry: string | null;
  lots: Array<{
    source: string;
    granted: number;
    remaining: number;
    expires_at: string | null;
    created_at: string;
  }>;
  student: {
    status: "none" | "pending" | "verified" | "rejected" | "expired";
    verified: boolean;
    expires_at?: string | null;
    renewal?: {
      channel: "creem";
      sku: "month_student" | "annual_student";
      status: string;
      period_end: string | null;
      eligibility_expires_at: string | null;
      cancel_at_period_end: boolean;
      cancel_source: "student_eligibility" | "customer_or_provider" | null;
      can_resume: boolean;
      action: "none" | "reverify" | "resume" | "restoring" | "resubscribe";
    } | null;
  };
  grant_new: number;
  trial_days: number;
  ledger: LedgerRow[];
}

let cache: Credits | null = null;
let inflight: Promise<Credits | null> | null = null;
const subs = new Set<() => void>();

function emit() {
  for (const f of subs) f();
}

export function creditsNow(): Credits | null {
  return cache;
}

/** 拉一次余额和流水。同时发起多次只会真发一次请求。 */
export function refreshCredits(): Promise<Credits | null> {
  if (inflight) return inflight;
  inflight = (async () => {
    if (!getSession()) {
      cache = null;
      emit();
      return null;
    }
    try {
      const token = await freshToken();
      if (!token) return null;
      const r = await fetch(apiUrl("/api/credits"), { headers: { Authorization: "Bearer " + token } });
      if (!r.ok) return null;
      const j = (await r.json()) as Credits;
      cache = {
        ...j,
        balance: j.balance | 0,
        tier: j.tier || "free",
        entitlement: j.entitlement || null,
        next_expiry: j.next_expiry || null,
        lots: j.lots || [],
        student: j.student || { status: "none", verified: false },
        grant_new: j.grant_new | 0,
        trial_days: j.trial_days | 0,
        ledger: j.ledger || [],
      };
      emit();
      return cache;
    } catch {
      return null;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/* 登录、退出、换账号都会让余额变成别人的数。退出时先清掉再拉，免得上一个账号的
   余额在界面上多留一帧。 */
onAuth(() => {
  cache = null;
  emit();
  if (getSession()) void refreshCredits();
});

export function useCredits(): Credits | null {
  const [, bump] = useState(0);
  useEffect(() => {
    const f = () => bump((n) => n + 1);
    subs.add(f);
    if (!cache) void refreshCredits();
    return () => {
      subs.delete(f);
    };
  }, []);
  return getSession() ? cache : null;
}

/* ---------------------------------------------------------------------------
   「这一步大概花多少」只说一次
   ---------------------------------------------------------------------------
   在按钮上常年挂一个数字，等于逼他每做一件事之前先算一次账——那正是我们要避免的。
   所以每种动作只在他第一次做的时候说一句，之后再也不提。
--------------------------------------------------------------------------- */
/* 键名定在 lib/local-owner.ts：换账号时要清掉它，而清理那一侧不能从这里引
   （credits.ts 反过来要 auth.ts 的令牌，会成为循环引用）。 */
const SEEN_KEY = CREDITS_SEEN_KEY;

function seenSet(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) || "[]") as string[]);
  } catch {
    return new Set();
  }
}

/** 这件事他做过了没有。没做过就记下，并回 true（该说一句）。 */
export function firstTime(action: string): boolean {
  if (!getSession()) return false;
  const s = seenSet();
  if (s.has(action)) return false;
  s.add(action);
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...s]));
  } catch {
    /* 存不下就当说过了，不值得为一句提示报错 */
  }
  return true;
}
