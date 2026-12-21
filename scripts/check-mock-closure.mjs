#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  buildMockCoachPrompt,
  buildMockInterviewerPrompt,
  normalizeMockConfig,
  buildMockInterviewMessages,
  isMockInterviewUtterance,
} from "../worker/src/mock-prompts.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(root, path), "utf8");
const setup = read("app-v2/src/screens/MockSetup.tsx");
const room = read("app-v2/src/screens/MockRoom.tsx");
const copy = read("app-v2/src/i18n.tsx");
const session = read("app-v2/src/lib/mock-session.ts");

const interviewer = buildMockInterviewerPrompt(
  {
    candidateName: "林一帆",
    personaName: "星澜科技 · AI 产品经理",
    resume: "主导推荐策略产品，转化率提升 18%。",
    jd: "负责 AI 产品规划与落地。",
    intel: "公司正在拓展企业服务业务。",
  },
  { persona: "stress", focus: ["specifics", "delivery"], lang: "zh", minutes: 18 }
);
const coachZh = buildMockCoachPrompt(
  { personaName: "星澜科技 · AI 产品经理" },
  { persona: "technical", focus: ["structure"], lang: "zh" }
);
const coachEn = buildMockCoachPrompt(
  { personaName: "Starlight · AI Product Manager" },
  { persona: "case", focus: ["pressure"], lang: "en" }
);
const normalized = normalizeMockConfig({
  persona: "unknown",
  focus: ["delivery", "invalid", "specifics", "pressure"],
  minutes: 999,
});

const checks = [
  [buildMockInterviewMessages({}, {}, []).at(-1).role === "user", "首题有明确的候选人开始指令"],
  [buildMockInterviewMessages({}, {}, [{role:"user",content:"我的项目介绍。"}]).at(-1).content === "我的项目介绍。", "追问保留真实候选人回答"],
  [["## 面试任务\n请开始", "内部参考：只供规划", "<parameter>计划</parameter>", "Internal notes: planning"].every(text => !isMockInterviewUtterance(text)), "内部规划和参数不能作为面试问题交付"],
  [["你好，请介绍一次你负责的项目。", "Could you describe your contribution?"].every(isMockInterviewUtterance), "中英文正常提问保持可用"],
  [
    setup.includes('className="mw-tune"') && setup.includes('t("mock_mode")') && !setup.includes('<details className="ls-more">'),
    "重点与作答方式在主流程中直接可见",
  ],
  [setup.includes("?tab=debrief"), "上一场报告直达对应岗位复盘页"],
  [setup.includes('round.kind === "mock"'), "上一场入口只读取模拟面试报告"],
  [room.includes("autoSavedRef.current = true") && room.includes("body: reportLines(done, report, t)"), "复盘自动保存完整报告与问答"],
  [room.includes("autoFocus") && room.includes("setPhase(\"live\");\n    setSec(0);\n    focusTA();"), "开始答题后输入框自动聚焦"],
  [room.includes('t("mock_export_transcript")') && room.includes('t("mock_export_report")'), "逐字记录和报告可分别导出"],
  [room.includes("d.answer || t(\"mock_skipped_label\")"), "跳过的题在逐字记录中明确标注"],
  [copy.includes("mock_auto_saved:") && copy.includes("mock_last_report:") && copy.includes("mock_export_transcript:"), "闭环文案中英文齐全"],
  [session.includes("persona: cfg.persona") && session.includes("focus: cfg.focus"), "面试官风格与训练重点发送到服务端"],
  [
    session.includes("resume: cfg.resume.text")
      && room.includes("sessionRef.current = makeSession()")
      && room.includes("resume: captureMockResume()"),
    "模拟面试在开始时冻结简历，后续追问与报告保持同一版本",
  ],
  [interviewer.includes("压力面") && interviewer.includes("不得使用羞辱、讽刺或人身攻击"), "压力面保持专业追问边界"],
  [interviewer.includes("数字口径") && interviewer.includes("转化率提升 18%") && interviewer.includes("企业服务业务"), "面试官会结合重点、简历和岗位调研追问"],
  [
    ["结构化表达", "事实与细节", "岗位相关性", "临场表达与追问应对"].every((name) => coachZh.includes(`| ${name} |`)),
    "中文报告严格输出前端可解析的四个维度",
  ],
  [
    ["Structured response", "Evidence and specifics", "Role relevance", "Delivery and follow-up handling"].every((name) => coachEn.includes(`| ${name} |`)),
    "英文报告严格输出前端可解析的四个维度",
  ],
  [coachZh.includes("所选重点采用更严格的标准") && coachEn.includes("所选重点采用更严格的标准"), "报告优先覆盖用户选择的训练重点"],
  [normalized.persona === "behavioral" && normalized.focus.join(",") === "specifics,delivery" && normalized.minutes === 120, "服务端统一校验风格、重点数量与时长"],
  [room.includes('mockIssue: !cfg || !opp ? "missing-session"') && copy.includes("mock_room_unavailable:"), "模拟面试失效链接会解释原因并引导重新选择"],
];

const failures = checks.filter(([passed]) => !passed);
for (const [passed, label] of checks) console.log(`${passed ? "  ✓" : "  ✗"} ${label}`);
if (failures.length) {
  console.error(`\n模拟面试闭环检查失败：${failures.map(([, label]) => label).join("、")}`);
  process.exit(1);
}
console.log(`\n模拟面试闭环检查通过：${checks.length} 条断言。`);
