import type { Opportunity, Stage } from "../data/types";

/* 指挥台「最关键的下一步」的真推导。
   原来读的是一个四条的静态演示数组：新建机会不会出现，改了阶段也不会动，
   还混着一行功能推广。这里从机会列表现算：每条未关闭机会自带的下一步，
   按阶段紧迫度排（面试中 > offer 决策 > 初筛 > 已投 > 更早），同阶段里
   写了截止时间的在前，再按匹配分。不编造数据里没有的事。 */

export interface NextStep {
  oppId: string;
  company: string;
  role: string;
  title: string;
  verb: string;
  agentic?: boolean;
  due?: string;
  stage: Stage;
  sample?: boolean;
  /* 行首公司标记要用的两个字段，跟机会本体同源 */
  markShort: string;
  markHue: string;
}

const STAGE_PRIORITY: Record<Stage, number> = {
  interviewing: 0,
  offer: 1,
  screening: 2,
  applied: 3,
  tailored: 4,
  matched: 5,
  sourced: 6,
  closed: 9,
};

export function deriveNextSteps(opps: Opportunity[], max = 5): NextStep[] {
  return opps
    .filter((o) => o.stage !== "closed" && o.nextAction.label.trim())
    .sort((a, b) => {
      const byStage = STAGE_PRIORITY[a.stage] - STAGE_PRIORITY[b.stage];
      if (byStage) return byStage;
      // due 是展示用字符串（「今天 10:00」这类），比不了大小，只比有没有
      const byDue = (a.dueAt || a.nextAction.due ? 0 : 1) - (b.dueAt || b.nextAction.due ? 0 : 1);
      if (byDue) return byDue;
      return b.fit - a.fit;
    })
    .slice(0, max)
    .map((o) => ({
      oppId: o.id,
      company: o.company,
      role: o.role,
      title: o.nextAction.label,
      verb: o.nextAction.verb,
      agentic: o.nextAction.agentic,
      due: o.nextAction.due,
      stage: o.stage,
      sample: o.sample,
      markShort: o.companyShort,
      markHue: o.markHue,
    }));
}
