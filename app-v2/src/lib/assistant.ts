/* ============================================================================
   交给 Greenroom 的活
   ----------------------------------------------------------------------------
   产物屏上那些「交给 Greenroom」的入口原来共用一个假引擎：不管交什么都转几秒然后
   打勾。这里给每个入口一个真任务（JobSpec，由 app-context 的 startJob 适配到统一
   运行时），进度落在发起它的那条对话里：

   · 贴一段招聘信息   → 走生成管线，真建一条判断过的机会
     （指挥台与管线弹窗都复用这份 JobSpec；区别只在工具触发时原位挂到当前回复，
       界面按钮触发时创建一条独立的活动消息。）
   · 机会的下一步     → 把「起草跟进邮件」这类下一步真做出来
   · 起草面试逐字稿   → 按预测问题起草，存进该机会的备战轮次
   · 补强一条经历     → 指出会被问穿的点、缺哪个数字、怎么讲更硬

   反编造与全站一个口径：只用材料里真实出现的东西，缺了就明说缺，不许替用户编
   数字。成品语言跟着材料走，界面语言只管卡片上的标签。
   ============================================================================ */

import { genStream } from "./gen";
import { generate, applyGenerated, type GenerateInput } from "./generate";
import { ApiError, childHostedOperation } from "./api";
import {
  getWorkspace,
  currentResumeText,
  addOpportunity,
  removeOpportunity,
  newOpportunity,
  updateOpportunity,
  addRound,
  companyMark,
} from "../data/store";
import type { JobCtl, JobSpec, Opportunity, Story } from "../data/types";
import { looksLikeJd } from "./job-text";
import { errTag } from "./err-text";
import { secureRandomUuid } from "./secure-id";
export { looksLikeJd } from "./job-text";

type T = (key: string, vars?: Record<string, string | number>) => string;

function jobGenOptions(ctl: JobCtl, suffix: string) {
  /* JobCtl 在统一运行时入口已强制携带父操作；所以传入 genStream 的 AbortSignal 永远
     由同一持久 turn/run 生命周期收口，传输层只关响应体，不会重复发语义取消。 */
  return { signal: ctl.signal, ...childHostedOperation(ctl.operation, suffix) };
}

/* ---- 判断贴进来的是不是招聘信息 ------------------------------------------------ */

/**
 * composer 里贴一整段招聘信息，该走生成管线建机会，而不是当成一句提问。
 * 特征越硬需要的篇幅越短：中文招聘信息两三百字就写完了，「岗位职责＋任职要求」
 * 两个栏目头一出现基本没有歧义；特征弱就要求更长。认错的代价不对称：
 * 把提问当 JD 会凭空多出一条机会，把 JD 当提问只是回答里让他去贴一下。
 */
/* ---- 工作台材料 --------------------------------------------------------------- */


interface Brief {
  text: string;
  used: string;
}

/** 把工作台里用户自己的东西拼成一份底料，示例数据一律不进。 */
export function workspaceBrief(t: T): Brief {
  const w = getWorkspace();
  /* currentResumeText 是唯一正文边界：当前 artifact 即使是空正文，也不能被经历库
     悄悄替换。需要使用经历库时，把它作为独立材料明确标注，不能伪装成简历。 */
  const resume = currentResumeText(w);
  const opps = w.opportunities.filter((o) => !o.sample && (o.company || o.role));
  const stories = w.stories.filter((s) => !s.sample);

  const parts: string[] = [];
  if (resume) parts.push(`# 候选人材料\n${resume}`);
  if (opps.length) {
    const STAGE: Record<string, string> = {
      sourced: "刚收进",
      matched: "已判断",
      tailored: "已定制材料",
      applied: "已投递",
      screening: "初筛中",
      interviewing: "面试中",
      offer: "拿到 offer",
      closed: "已关闭",
    };
    parts.push(
      "# 他正在跟进的机会\n" +
        opps
          .slice(0, 12)
          .map(
            (o) =>
              `- ${[o.company, o.role].filter(Boolean).join(" / ")}｜${STAGE[o.stage] ?? o.stage}` +
              (o.fit > 0 ? `｜契合 ${o.fit}` : "") +
              (o.nextAction.label ? `｜下一步：${o.nextAction.label}` : "")
          )
          .join("\n")
    );
  }
  if (stories.length) {
    parts.push(
      "# 经历库（独立补充材料，不是当前简历正文）\n" +
        stories.slice(0, 10).map((s) => `- ${s.title}（${s.org}）`).join("\n")
    );
  }

  const used = [
    resume ? t("used_resume") : "",
    opps.length ? t("used_opps", { n: Math.min(opps.length, 12) }) : "",
    stories.length ? t("used_stories", { n: Math.min(stories.length, 10) }) : "",
  ].filter(Boolean);

  return {
    text: parts.join("\n\n") || "（工作台还是空的：没有简历，没有机会，没有经历。）",
    used: used.length ? t("run_used", { list: used.join(t("used_sep")) }) : t("run_used_none"),
  };
}

/* ---- 贴一段招聘信息 → 建机会 --------------------------------------------------- */

/**
 * 和管线页「粘贴创建」同一条生成管线，区别只在跑的位置：这里先落一条「生成中」的
 * 空壳机会让人随时进得去，进度走统一对话活动。失败同时写回机会（房间里有重试）
 * 和活动步骤，两处看到的是同一个原因。
 */
export interface JdSpecInput extends GenerateInput {
  /** 列表索引、浏览器扩展或用户手动添加；只影响来源标签。 */
  sourceLabel?: string;
}

export function jdSpec(
  source: string | JdSpecInput,
  t: T,
  parentSignal?: AbortSignal,
): { spec: JobSpec; oppId: string } {
  const input: JdSpecInput = typeof source === "string" ? { jd: source } : source;
  const jd = input.jd.trim();
  const opp = newOpportunity({
    company: input.company?.trim() || "",
    role: input.role?.trim() || "",
    jd,
    justNow: t("just_now"),
    sourceLabel: input.sourceLabel || t("opp_added_by_you"),
    stageLabel: t("opp_needs_parse"),
  }, {
    ...(input.url ? { url: input.url } : {}),
    ...(input.notes?.trim() ? { note: input.notes.trim() } : {}),
    ...(input.location?.trim() ? { location: input.location.trim() } : {}),
  });
  addOpportunity({ ...opp, generating: true });
  const spec: JobSpec = {
    title: t("run_opp_title"),
    target: t("run_opp_reading"),
    oppId: opp.id,
    steps: [t("run_s_extract"), t("run_s_judge")],
    workflowKind: "jd",
    parentSignal,
    /* 取消清理必须在旧 attempt 仍持有运行权的同步停止动作内发生。
       若留到下面的异步 catch，旧请求可以在新重试启动后才把 generating 改回 false。 */
    onAbort: () => updateOpportunity(opp.id, { generating: false }),
    job: async (ctl) => {
      try {
        const g = await generate(
          input,
          (step, partial) => {
            if (step === "judge") {
              ctl.step(1);
              if (partial?.company || partial?.role) {
                ctl.set({ target: partial.company || t("run_opp_reading"), targetSub: partial.role || undefined });
                ctl.commit(() => updateOpportunity(opp.id, {
                  company: partial.company || "",
                  ...companyMark(partial.company || ""),
                  role: partial.role || "",
                }));
              }
            }
          },
          ctl.signal,
          ctl.operation,
        );
        ctl.commit(() => applyGenerated(opp.id, g, input));
        const after = getWorkspace().opportunities.find((item) => item.id === opp.id);
        const gaps = (after?.requirements ?? []).filter((item) => item.status === "gap").length;
        return {
          oppId: opp.id,
          result: t("run_parse_done", { fit: after?.fit ?? g.fit, n: after?.requirements.length ?? 0, gap: gaps }),
        };
      } catch (e) {
        if (ctl.signal.aborted) throw e;
        /* 身份字段没认全时不保留残缺机会；任务卡会留下准确失败原因，用户补上公司与
           岗位后再建。其他失败仍保留原文和重试入口。 */
        if (e instanceof ApiError && e.kind === "jd-identity-missing") ctl.commit(() => removeOpportunity(opp.id));
        else ctl.commit(() => updateOpportunity(opp.id, {
          generating: false,
          genError: errTag(e),
        }));
        throw e;
      }
    },
  };
  return { spec, oppId: opp.id };
}

/* ---- 机会的下一步 -------------------------------------------------------------- */

/** 一条机会的全部已知材料，喂给起草类任务。 */
function oppDigest(o: Opportunity): string {
  const req = o.requirements
    .map((r) => `- [${r.weight}/${r.status}] ${r.requirement}${r.evidence ? `（${r.evidence}）` : ""}`)
    .join("\n");
  const research = o.research.map((r) => `- ${r.title}：${r.body.slice(0, 200)}`).join("\n");
  const qs = o.questions.map((q) => `- ${q.q}`).join("\n");
  return [
    `# 机会\n${[o.company, o.role].filter(Boolean).join(" — ")}`,
    o.location && `地点:${o.location}`,
    o.comp && `薪资:${o.comp}`,
    o.stage && `阶段:${o.stage}`,
    req && `\n# 岗位要求与命中情况\n${req}`,
    research && `\n# 已有调研\n${research}`,
    qs && `\n# 预测会被问的问题\n${qs}`,
    o.jd.trim() && `\n# 招聘信息原文\n${o.jd.slice(0, 3000)}`,
  ]
    .filter(Boolean)
    .join("\n");
}


/**
 * 给某条机会写一件成品：求职信、跟进邮件、准备清单、一个决定的建议。
 *
 * 原来只有 actionSpec 一个入口，任务固定取自这条机会的「下一步」。对话里要写的东西
 * 不止那一件（他会说「给这家写封求职信」），所以把任务抽成参数；actionSpec 变成
 * 「任务 = 下一步」的那个调用。提示词和取材口径只有这一份。
 */
export function draftSpec(o: Opportunity, task: string, t: T, title?: string): JobSpec {
  return {
    title: title || t("run_action_title"),
    target: o.company || o.role,
    targetSub: o.company ? o.role : undefined,
    steps: [t("run_s_scan"), t("run_s_draft")],
    workflowKind: "job",
    job: async (ctl) => {
      const brief = workspaceBrief(t);
      ctl.set({ used: brief.used });
      ctl.step(1);
      let full = "";
      for await (const piece of genStream(
        "opp.action",
        { brief: `${oppDigest(o)}\n\n${brief.text}\n\n# 要写的东西\n${task}` },
        jobGenOptions(ctl, "draft")
      )) {
        full += piece;
        ctl.append(piece);
      }
      return { result: full.trim() };
    },
  };
}

export function actionSpec(o: Opportunity, t: T): JobSpec {
  const action = o.nextAction.label || t("run_action_fallback");
  return draftSpec(o, action, t, o.nextAction.verb || t("run_action_title"));
}

/* ---- 起草面试逐字稿 ------------------------------------------------------------ */


export function scriptSpec(o: Opportunity, t: T): JobSpec {
  return {
    title: t("draft_run"),
    target: o.company || o.role,
    targetSub: o.company ? o.role : undefined,
    steps: [t("run_s_scan"), t("run_s_draft")],
    workflowKind: "job",
    job: async (ctl) => {
      const brief = workspaceBrief(t);
      ctl.set({ used: brief.used });
      ctl.step(1);
      let full = "";
      for await (const piece of genStream(
        "interview.script",
        { brief: `${oppDigest(o)}\n\n${brief.text}` },
        jobGenOptions(ctl, "script")
      )) {
        full += piece;
        ctl.append(piece);
      }
      const text = full.trim();
      // 存进这条机会的备战轮次：右栏计划里「起草逐字稿」那一步据此打勾，复盘页能翻到
      const lines = text.split("\n").filter((l) => l.trim());
      ctl.commit(() => addRound(o.id, {
        id: ctl.operation
          ? `prep-${ctl.operation.operationId.replace(/[^A-Za-z0-9_-]/g, "-").slice(-96)}`
          : `prep-${secureRandomUuid()}`,
        kind: "prep",
        round: t("round_prep"),
        title: t("script_saved_title"),
        date: new Date().toISOString().slice(0, 10),
        when: t("just_now"),
        summary: lines[0]?.replace(/\*\*/g, "").slice(0, 80) ?? "",
        body: lines,
      }));
      return { result: text };
    },
  };
}

/* ---- 补强一条经历 -------------------------------------------------------------- */


export function storySpec(s: Story, t: T): JobSpec {
  const digest = [
    `# 经历\n${s.title}（${s.org}，${s.period}）`,
    s.facts.length && `事实：\n${s.facts.map((f) => "- " + f).join("\n")}`,
    s.metrics.length && `数字：\n${s.metrics.map((m) => `- ${m.value} ${m.label}`).join("\n")}`,
    s.tellAs && `现在的讲法：${s.tellAs}`,
    s.risk && `已知风险：${s.risk}`,
    s.traps.length && `已知的坑：\n${s.traps.map((x) => "- " + x).join("\n")}`,
  ]
    .filter(Boolean)
    .join("\n\n");
  return {
    title: t("story_run_title"),
    target: s.title,
    targetSub: s.org,
    steps: [t("run_s_readstory"), t("run_s_draft")],
    workflowKind: "job",
    job: async (ctl) => {
      ctl.step(1);
      let full = "";
      for await (const piece of genStream("story.sharpen", { brief: digest }, jobGenOptions(ctl, "story"))) {
        full += piece;
        ctl.append(piece);
      }
      return { result: full.trim() };
    },
  };
}
