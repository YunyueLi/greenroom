/* ============================================================================
   针对一条机会改写简历
   ----------------------------------------------------------------------------
   材料工作室原来展示的是示例人物那份写死的文档：几个变体、一串版本历史、四条逐条
   改写建议，全是文案字典里的常量。名字叫「材料工作室」，但工作室里没有活干。

   这里把它接真，而且不是凭空改写——上游数据已经齐了：贴招聘信息生成那一步，已经
   把这个岗位的要求逐条判过一遍（哪条命中、哪条只沾边、哪条是缺口）。改写就该直接
   读那份判断，把简历往「补上缺口、把命中的说得更硬」的方向调。

   两条铁律：
   · 只能重新组织和突出简历里已有的事实，不许添加没做过的事、不许改动或美化数字。
     改出来的话他要写进真简历、拿去面试，编一个字都是给他埋雷。
   · 每条改写都要说清「为什么这么改」——对应哪条岗位要求。没有理由的改写没法判断
     该不该采纳，只能盲从。
   ============================================================================ */

import { genJson } from "./gen";
import { ApiError } from "./api";
import type { Opportunity } from "../data/types";

export interface TailoredBullet {
  /** 简历里的原句。新增的条目这里为空 */
  from: string;
  /** 改写后的句子，可以直接写进简历 */
  to: string;
  /** 为什么这么改：对应哪条岗位要求、补的是哪个缺口 */
  why: string;
  /** 这条主要冲着哪条要求去。对不上具体某条时为空 */
  requirement: string;
}

export interface Tailored {
  /** 针对这个岗位重写的一段自述 */
  summary: string;
  summaryWhy: string;
  bullets: TailoredBullet[];
  /** 简历里确实找不到东西对上的要求，如实列出来，不硬凑 */
  cannotCover: string[];
}


export async function tailorResume(
  opp: Opportunity,
  resume: string,
  signal?: AbortSignal
): Promise<Tailored> {
  /* 界面在按钮那儿就挡住了（studio_tailor_need_resume + 就地导入），这里是兜底。
     bad-reply 不合适、server 会把这句话原样显示出来，所以给它自己的 kind。 */
  if (!resume.trim()) throw new ApiError("no-resume", "no resume");

  /* 优先喂已经判过的逐条结果——那是生成这条机会时算出来的，比让模型重读一遍
     招聘原文更准，也更省一次调用。没有判断结果（手动建的机会）就退回原文。 */
  const reqLines = opp.requirements.length
    ? opp.requirements
        .map((r) => `- [${r.weight}｜${r.status}] ${r.requirement}${r.evidence ? `（已判断：${r.evidence}）` : ""}`)
        .join("\n")
    : "";

  const user = [
    `# 目标岗位\n${opp.company} — ${opp.role}`,
    opp.location && `地点：${opp.location}`,
    reqLines && `\n# 岗位要求与已有判断\n${reqLines}`,
    !reqLines && opp.jd && `\n# 招聘信息原文\n${opp.jd.slice(0, 5000)}`,
    `\n# 候选人现在的简历\n${resume.slice(0, 8000)}`,
  ]
    .filter(Boolean)
    .join("\n");

  /* 解析不出来先自己重试一次再报错。模型偶尔会在 JSON 里多带一句解释、
     或者被长度截断，重来一次多半就好了——让人等四十秒再看到一句
     「模型没有返回可解析的结果」，他不会重试，他会走。 */
  let r: Partial<Tailored>;
  try {
    r = await genJson<Partial<Tailored>>("resume.tailor", { brief: user }, { signal, timeoutMs: 180_000 });
  } catch (e) {
    if (signal?.aborted || !(e instanceof ApiError) || (e.kind !== "server" && e.kind !== "bad-reply")) throw e;
    r = await genJson<Partial<Tailored>>(
      "resume.tailor",
      { brief: user + "\n\n上一次的输出没法解析。只输出那个 JSON 对象，前后不要有任何别的字。" },
      { signal, timeoutMs: 180_000 }
    );
  }

  return {
    summary: String(r.summary ?? "").trim(),
    summaryWhy: String(r.summaryWhy ?? "").trim(),
    bullets: (Array.isArray(r.bullets) ? r.bullets : [])
      .filter((b) => b?.to)
      .map((b) => ({
        from: String(b.from ?? "").trim(),
        to: String(b.to).trim(),
        why: String(b.why ?? "").trim(),
        requirement: String(b.requirement ?? "").trim(),
      })),
    cannotCover: (Array.isArray(r.cannotCover) ? r.cannotCover : []).map(String).filter(Boolean),
  };
}

/**
 * 改写结果站不站得住。
 *
 * 实测撞到过一次「成功」：返回 0 条改写建议，而界面把简历正文削成只剩一段概述
 * 加一行公司名，工作要点全没了。这种产出比报错还糟——报错他知道重试，
 * 一份被删空的简历他可能直接导出去了。
 *
 * 判据只有一条，也只能有这一条：**改写是逐条替换，条数不该比原稿少一大截**。
 * 不做语义判断，那不是这里该干的事。
 */
export function tailorLooksSane(t: Tailored, resume: string): boolean {
  if (!t.bullets.length && !t.summary.trim()) return false;
  /* 原稿里以「- 」「· 」开头或明显是条目的行数 */
  const lines = resume.split("\n").map((x) => x.trim()).filter(Boolean);
  const items = lines.filter((x) => /^[-•·*—]|^\d+[.、)]/.test(x)).length;
  if (items >= 4 && t.bullets.length < Math.ceil(items * 0.3)) return false;
  /* 每一条都要有替换后的正文，且不能只剩一两个字 */
  return t.bullets.every((b) => b.to.trim().length >= 4);
}
