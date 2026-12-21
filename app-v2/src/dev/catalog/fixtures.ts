import type { Opportunity } from "../../data/types";
import type { Lang } from "../../i18n";

/** Deliberately fictional and disconnected from the account workspace. */
export function exampleOpportunities(lang: Lang): Opportunity[] {
  const text = (zh: string, en: string) => (lang === "zh" ? zh : en);
  const companies = [
    text("山岚实验室", "Shanlan Lab"),
    text("岸线协作", "Shoreline Works"),
    text("远帆研究所", "Far Sail Research"),
  ];
  const roles = [
    text("产品设计负责人", "Product design lead"),
    text("多语言体验产品经理", "Multilingual product manager"),
    text("用户研究员", "User researcher"),
  ];
  return companies.map((company, index) => ({
    id: `catalog-opportunity-${index + 1}`,
    company,
    companyShort: "EX",
    markHue: "signal",
    role: roles[index],
    sample: true,
    location: text(["上海", "杭州", "远程"][index], ["Shanghai", "Hangzhou", "Remote"][index]),
    source: text("虚构示例", "Fictional example"),
    stage: (["interviewing", "matched", "sourced"] as const)[index],
    fit: [88, 74, 0][index],
    fitFactors:
      index === 2
        ? []
        : [
            {
              label: text("项目证据", "Project evidence"),
              score: 88,
              note: text("示例已有两项项目依据", "Two example projects support this"),
            },
            {
              label: text("岗位经验", "Role experience"),
              score: 74,
              note: text("需要补齐行业材料", "Industry evidence still needed"),
            },
          ],
    comp: ["¥35万–45万", "¥30万–40万", ""][index],
    updated: text("示例日期", "Example date"),
    updatedAt: `2026-09-0${index + 1}T08:00:00.000Z`,
    nextAction: {
      label: text(
        ["整理产品决策案例", "补充研究证据", "阅读职位描述"][index],
        ["Prepare a product decision case", "Add research evidence", "Read the job description"][index],
      ),
      verb: text("准备", "Prepare"),
    },
    risk: {
      level: index === 1 ? "medium" : "low",
      label:
        index === 2
          ? ""
          : text(
              index === 1 ? "行业经验待补充" : "现有材料支持主要要求",
              index === 1 ? "Industry experience needed" : "Material supports key requirements",
            ),
    },
    tags: [text("产品", "Product"), text("示例", "Example")],
    jd: text(
      "虚构岗位：负责产品探索、用户研究与跨团队交付。",
      "Fictional role: product discovery, user research and cross-team delivery.",
    ),
    requirements: [
      {
        requirement: text("组织用户研究", "Organize user research"),
        status: "strong",
        weight: "must",
        evidence: text("示例项目完成 12 次访谈", "The example project includes 12 interviews"),
      },
      {
        requirement: text("行业经验", "Industry experience"),
        status: "partial",
        weight: "strong",
        evidence: text("尚待补充", "More evidence needed"),
      },
    ],
    research: [],
    questions: [],
    rounds: [],
    artifacts: [],
    timeline: [],
  }));
}
export const exampleResumes = {
  zh: `林知远
上海 | lin@example.test

个人简介
产品设计师，关注团队协作与清晰的信息表达。以下全部为虚构示例。

工作经历
山岚实验室 | 产品设计师 | 上海 | 2023.04 — 2026.06
- 为协作工具设计材料整理流程，完成 12 次用户访谈和 3 轮原型验证。
- 将研究观察整理成 4 个可验证问题，推动产品与研发共同确定下一步。
- 建立组件状态清单，覆盖空态、错误、长文本和键盘操作。

项目经历
协作材料库 | 交互设计 | 2025.03 — 2025.08
- 负责从材料导入到团队评阅的核心流程，形成可复用的字段和反馈规范。
- 与 6 位虚构测试参与者验证原型，记录任务完成中的阻碍与改进依据。

教育经历
山海大学 | 信息设计学士 | 2019.09 — 2023.06

技能
用户研究、交互设计、原型验证、React、中文与英文协作`,
  en: `Alex Lin
Shanghai | alex@example.test

PROFILE
Product designer focused on collaboration and clear information. All details below are fictional examples.

EXPERIENCE
Shanlan Lab | Product Designer | Shanghai | Apr 2023 - Jun 2026
- Designed a material review workflow through 12 user interviews and 3 prototype validation rounds.
- Translated observations into 4 testable questions, aligning product and engineering on the next steps.
- Maintained a component state inventory covering empty states, errors, long labels and keyboard use.

PROJECTS
Collaborative Material Library | Interaction Design | Mar 2025 - Aug 2025
- Designed the workflow from importing material to team review and documented reusable field patterns.
- Validated prototypes with 6 fictional participants and documented task barriers and evidence for changes.

EDUCATION
Shanhai University | BA, Information Design | Sep 2019 - Jun 2023

SKILLS
User research, interaction design, prototyping, React, bilingual collaboration`,
};
