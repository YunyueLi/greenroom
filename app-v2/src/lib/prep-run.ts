/* ============================================================================
   出预测题和调研：全站唯一的那一个入口
   ----------------------------------------------------------------------------
   这两块原来和逐条判断挤在解析那一次调用里。拆出来的理由是时间：判断那一步实测要
   吐两千 token，其中一半是预测题和调研，而托管方那一档每秒只出三十到六十个字——
   等于每个人建机会都要为「可能不看的两块」多等二十秒。多数人建完机会先看的是匹配
   情况，题和调研是要准备面试那天才翻的。

   所以改成按需：点开「面试」或「调研」那一栏时才跑。一次出齐两块，不分两次——它们
   吃的是同一份材料，分两次是花两份钱看同一段东西。

   和解析共用一套规矩：一个键（`prep:<机会id>`）上同一时刻只允许一个在跑，过程落在
   右边那条对话里，能取消。

   和解析不一样的一处：进行中的记号只在内存里，不写进机会。解析要写 `generating`
   是因为它是建机会的必经一步，刷新之后界面得知道「上次那一次没成」；这一步是他主动
   点的，刷新之后回到「还没出」这个状态就是对的，不必留痕。
   ============================================================================ */

import { startRun, getRun, type Run, type RunPlacement } from "./runs";
import { openChatPanel } from "./run-in-chat";
import { buildBrief, generatePrep } from "./generate";
import { updateOpportunity } from "../data/store";
import type { Opportunity } from "../data/types";

type T = (key: string, vars?: Record<string, string | number>) => string;

export function prepKey(oppId: string): string {
  return `prep:${oppId}`;
}

/**
 * 出这条机会的预测题和调研。
 *
 * @returns 这一次的活动；已经在跑就是原来那一个。没有招聘信息原文时返回 null——
 *          没有原文就没有出题的依据，由调用方说明缺什么。
 */
export function startPrep(
  o: Opportunity,
  t: T,
  openPanel?: (b: boolean) => void,
  placement?: RunPlacement,
): Run | null {
  if (!o.jd.trim()) return null;

  const key = prepKey(o.id);
  const existing = getRun(key);
  if (existing?.phase === "running") return existing;

  const who = [o.company, o.role].filter(Boolean).join(" — ") || t("nav_opportunity");
  if (openPanel) openChatPanel(openPanel);

  return startRun({
    key,
    kind: "prep",
    title: t("run_prep_title", { who }),
    oppId: o.id,
    steps: [t("run_prep_s1")],
    placement,
    link: { kind: "opp", id: o.id, label: o.company || o.role, sub: o.company ? o.role : undefined },
    job: async (ctl) => {
      /* 判断那一步看的是哪份材料，这一步就看哪一份。要求清单取机会上已经存下来的
         那一份（解析写进去的），不再问模型第二遍——重抽一次只会得到不一样的条目，
         而预测题里的「对应哪条要求」要能对上界面上那张表。 */
      const brief = buildBrief(
        {
          company: o.company,
          role: o.role,
          location: o.location,
          remote: o.remote ?? "",
          comp: o.comp,
          team: "",
          tags: o.tags,
          requirements: o.requirements.map((r) => ({ requirement: r.requirement, weight: r.weight })),
        },
        o.jd
      );
      const got = await generatePrep(brief, ctl.signal);
      ctl.commit(() => updateOpportunity(o.id, { questions: got.questions, research: got.research }));
      return t("run_prep_done", { q: got.questions.length, r: got.research.length });
    },
  });
}
