/* ============================================================================
   把异常翻成能给人看的一句话
   ----------------------------------------------------------------------------
   界面上原来到处是 `setErr(e.message)`。message 写在 lib 里、只有中文，是给日志看的，
   于是英文界面一报错就冒出中文；而「没填 key」和「连不上」本来就该说不同的话、给不同
   的下一步，把内部措辞抖到用户脸上等于什么都没说。

   规矩只有一条：凡是失败，界面只按稳定类型取产品文案，跟着语言走。服务端、模型、
   浏览器扩展和第三方返回的原文都属于实现细节或外部不可信输入，只进内部日志，绝不
   直接进入界面、对话记录、title 或 aria-label。

   2026.08.12 补上这条链路上最长的一段漏。对话记录要落盘（data/chat.ts 的
   ChatMsg.error 是 string，刷新回来还得显示得出来），异常对象序列化不过去，于是
   lib/agent.ts 原来在存之前就把 ApiError 拍成了 e.message——类型死在那一步，
   显示层拿到的是一句写给日志看的中文，英文界面照样贴中文，而字典里
   err_login_needed / err_no_key / err_offline / cr_out 四条全成了死代码。
   现在落盘的是下面这个标签串：kind 一路留到显示层，errText 再把它还原成 ApiError
   取字典文案。旧存档里那些裸的原文照旧原样显示，不至于刷新之后满屏标签。
   ============================================================================ */

import { ApiError, type ApiFailure, getBackend } from "./api";
import { ExtError } from "./ext";

type T = (key: string, vars?: Record<string, string | number>) => string;

/* ---- 落盘用的类型标签 ---------------------------------------------------------- */

/** 前缀选得够怪，是为了不可能撞上任何一句真的报错原文。 */
const TAG = "gr-err:";
const TRANSLATION_TAG = "resume-translation-";
const TRANSLATION_FAILURES = new Set(["service-text", "incomplete", "structure", "facts", "format", "ambiguous"]);

function translationFailure(e: unknown): string | null {
  if (!e || typeof e !== "object") return null;
  const candidate = e as { name?: unknown; kind?: unknown };
  return candidate.name === "ResumeTranslationError"
    && typeof candidate.kind === "string"
    && TRANSLATION_FAILURES.has(candidate.kind)
    ? candidate.kind
    : null;
}

/**
 * 把异常压成一个能存进 localStorage、又还认得出类型的串。
 * 形状是 `gr-err:<kind>:`。原始 message 不落进用户可见的对话存档。
 */
export function errTag(e: unknown): string {
  if (e instanceof ApiError) return `${TAG}${e.kind}:${e.kind === "timeout" ? (e.timeoutPhase ?? "") : ""}`;
  const translation = translationFailure(e);
  if (translation) return `${TAG}${TRANSLATION_TAG}${translation}:`;
  return `${TAG}server:`;
}

/** 认得出标签就还原成 ApiError；不是标签（旧存档、别处写的原文）原样退回。 */
function untag(e: unknown): unknown {
  if (typeof e !== "string" || !e.startsWith(TAG)) return e;
  const rest = e.slice(TAG.length);
  const i = rest.indexOf(":");
  const rawKind = i < 0 ? rest : rest.slice(0, i);
  if (rawKind.startsWith(TRANSLATION_TAG)) {
    const kind = rawKind.slice(TRANSLATION_TAG.length);
    if (TRANSLATION_FAILURES.has(kind)) return { name: "ResumeTranslationError", kind };
  }
  const kind = rawKind as ApiFailure;
  const detail = i < 0 ? "" : rest.slice(i + 1);
  const timeoutPhase = kind === "timeout" && new Set(["connect", "first-byte", "body", "tool", "turn"]).has(detail)
    ? detail as import("./api").TimeoutPhase
    : undefined;
  return new ApiError(kind, detail, undefined, timeoutPhase);
}

/**
 * 登录与余额不足除了一句话还得给一个真能往下走的地方。
 * 返回 null 表示这一种失败没有可跳的去处（连不上、后端旧版本，都只能等或改设置）。
 *
 * 只给路由，不给按钮文案：按钮画在哪儿由显示层定，这里只回答「往哪儿去」。
 */
export function errRoute(e: unknown): string | null {
  const x = untag(e);
  if (x instanceof ApiError && x.kind === "login") return "/login";
  if (x instanceof ApiError && x.kind === "no-credits") return "/pricing";
  if (x instanceof ApiError && (x.kind === "byok-access" || x.kind === "byok-connection")) return "/app/settings/model";
  return null;
}

/** 空串表示「不用报」：用户自己按的取消，不是错误。 */
export function errText(e0: unknown, t: T): string {
  /* data/chat.ts 载入存档时，把「上次流式写到一半就关掉了」那条标成这个中文哨兵。
     它是落盘值不是文案，英文界面里原样显示就是一个中文词。哨兵留在那边（改它要动
     别人的文件，而且会让旧存档读不懂），在这里翻。 */
  if (e0 === "中断") return t("err_cut_off");
  const e = untag(e0);
  const translation = translationFailure(e);
  if (translation) return t(`tr_err_${translation.replace("-", "_")}`);
  if (e instanceof ApiError) {
    switch (e.kind) {
      case "aborted":
        return "";
      case "no-key":
        return t("err_unconfigured");
      case "byok-access":
        return t("err_byok_access");
      case "byok-connection":
        return t("err_byok_connection");
      case "model-connection-changed":
        return t("err_model_connection_changed");
      case "no-credits":
        // 支付还没接上，所以这一句给的是出路，不是一堵墙
        return t("cr_out") + "　" + t("cr_out_body");
      case "refund-pending":
        return t("err_refund_pending");
      /* 这一条要跟上面那条分开说：余额不够是他的事，预算到顶是我们的事，
         把两者说成一句话，他会去查自己的余额，查了半天也查不出问题。 */
      case "budget":
        return t("err_budget");
      case "login":
        return t("err_login_needed");
      case "stale-backend":
        return t("err_stale_backend");
      case "offline":
        return t("err_offline");
      case "timeout":
        return t("err_timeout");
      case "bad-reply":
        return t("err_bad_reply");
      case "private-recovery":
        return t("err_private_recovery");
      case "no-resume":
        return t("err_no_resume");
      case "jd-too-short":
        return t("err_jd_short");
      case "jd-identity-missing":
        return t("err_jd_identity");
      case "rate-limit":
        return t("err_rate_limit");
      case "job-search-rate-limit":
        return t("err_job_search_rate_limit");
      case "overloaded":
        return t("err_overloaded");
      case "unconfigured":
        return t("err_unconfigured");
      case "credits-unreadable":
        return t("err_credits_unreadable");
      case "feature-off":
        return t("err_feature_off");
      case "server":
        return t("err_server");
    }
  }
  if (e instanceof ExtError) {
    switch (e.kind) {
      case "not-installed":
        return t("err_ext_off");
      case "need-permission":
        return t("err_ext_noperm");
      case "timeout":
        return t("err_ext_timeout");
      case "failed":
        return t("err_ext_failed");
    }
  }
  /* 裸字符串可能来自旧存档、网络响应或第三方 SDK。无法证明它是产品文案时，
     一律按未知失败处理；历史数据不能成为继续泄露实现细节的后门。 */
  return t("err_server");
}
