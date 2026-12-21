#!/usr/bin/env node
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";
import { readFile } from "node:fs/promises";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const fails = [];
let checks = 0;
const ok = (value, label) => {
  checks++;
  if (!value) fails.push(label);
};

async function loadReadiness() {
  const req = createRequire(join(ROOT, "app-v2", "package.json"));
  const esbuild = await import(pathToFileURL(req.resolve("esbuild")).href);
  const out = await esbuild.build({
    entryPoints: [join(ROOT, "app-v2", "src", "lib", "opportunity-readiness.ts")],
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    target: "es2022",
    logLevel: "silent",
  });
  return import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
}

const base = {
  id: "opp-1",
  company: "Greenroom",
  companyShort: "GR",
  markHue: "#087f5b",
  role: "产品经理",
  location: "上海",
  source: "测试",
  stage: "interviewing",
  fit: 80,
  fitFactors: [],
  comp: "",
  updated: "刚刚",
  nextAction: { label: "准备面试", verb: "准备" },
  risk: { level: "low", label: "" },
  tags: [],
  jd: "负责产品规划、用户研究、需求分析和跨团队交付；要求具备三年以上产品经验，并能用数据验证方案效果。",
  requirements: [{ requirement: "产品经验", weight: "must", status: "strong" }],
  research: [],
  questions: [{ q: "请介绍一次产品决策", why: "核心能力", depth: "core", ready: true }],
  rounds: [],
  artifacts: [],
  timeline: [],
};

try {
  const M = await loadReadiness();
  const resume = "林舟\n产品经理｜上海｜lin@example.com\n\n工作经历\nGreenroom｜产品经理｜2023 至今\n- 负责产品规划与交付，推动核心流程上线。";
  ok(!M.hasUsableResume(""), "空文本不能算基础简历");
  ok(!M.hasUsableResume("个人总结\n教育经历\n项目经历\n校园经历\n技能及其他"), "空骨架不能算基础简历");
  ok(M.hasUsableResume(resume), "包含身份与经历的简历应可用");
  ok(M.opportunityPool([base, { ...base, id: "closed", stage: "closed" }]).length === 1, "四个页面的选择池统一排除已关闭机会");

  const readyLive = M.opportunityReadiness(base, { resumeText: resume }, "live");
  ok(readyLive.canStart && readyLive.required === 3, "实战助手在简历、招聘信息、岗位分析齐全时可开始");
  const readyMock = M.opportunityReadiness(base, { resumeText: resume }, "mock");
  ok(readyMock.canStart && readyMock.required === 4, "模拟面试额外要求面试题");
  ok(M.opportunityReadiness(base, { resumeText: "" }, "live").gaps.includes("resume"), "缺少基础简历时明确阻止开始");
  ok(M.opportunityReadiness({ ...base, jd: "太短" }, { resumeText: resume }, "live").gaps.includes("jd"), "招聘信息不完整时明确阻止开始");
  ok(M.opportunityReadiness({ ...base, requirements: [] }, { resumeText: resume }, "live").gaps.includes("analysis"), "岗位尚未分析时明确阻止开始");
  ok(M.opportunityReadiness({ ...base, questions: [] }, { resumeText: resume }, "mock").gaps.includes("questions"), "面试题未准备时明确阻止模拟面试");
  ok(M.opportunityReadiness({ ...base, questions: [] }, { resumeText: resume }, "live").canStart, "实战助手不把预测题误当成必需材料");
} catch (error) {
  fails.push("统一材料规则无法执行：" + (error?.message ?? error));
}

const [mock, live, picker, pipeline, studio] = await Promise.all([
  readFile(join(ROOT, "app-v2/src/screens/MockSetup.tsx"), "utf8"),
  readFile(join(ROOT, "app-v2/src/screens/LiveSetup.tsx"), "utf8"),
  readFile(join(ROOT, "app-v2/src/components/InterviewOpportunityPickerView.tsx"), "utf8"),
  readFile(join(ROOT, "app-v2/src/screens/Pipeline.tsx"), "utf8"),
  readFile(join(ROOT, "app-v2/src/components/ResumeStudioPanels.tsx"), "utf8"),
]);
ok(/const pool = opportunityPool\(opportunities\)/.test(mock) && !/filter\(\(o\) => o\.questions\.length/.test(mock), "模拟面试不再用题目数量过滤机会");
ok(/const listed = opportunityPool\(opportunities\)/.test(live) && !/stage === "interviewing" \|\| o\.stage === "screening"/.test(live), "实战助手不再用阶段过滤机会");
ok((mock.match(/OpportunityReadinessPanel/g) ?? []).length >= 2 && (live.match(/OpportunityReadinessPanel/g) ?? []).length >= 2, "模拟与实战都在选择器附近显示材料缺口");
ok(/disabled=\{!plan\.readiness\.canStart\}/.test(mock), "模拟面试在材料不足时禁用开始动作");
ok(/disabled=\{!r\.readiness\?\.canStart/.test(live), "实战助手在材料不足时禁用开始动作");
ok(
  /r\.problem \|\| !r\.readiness\?\.canStart/.test(live),
  "实时助手底部状态与材料就绪状态保持一致",
);
ok(/material_gap_resume/.test(picker) && /material_gap_jd/.test(picker) && /material_gap_analysis/.test(picker), "共用选择器显示规范化材料状态");
ok(/params\.get\("edit"\)/.test(pipeline) && /saveExisting/.test(pipeline), "缺招聘信息可进入管线原机会补齐，不新建重复机会");
ok(/rs-target-readiness/.test(studio), "简历工作室的机会列表使用同一材料状态");

if (fails.length) {
  console.error(`\n机会材料一致性：${fails.length} 项失败（共 ${checks} 项）`);
  for (const fail of fails) console.error("- " + fail);
  process.exit(1);
}
console.log(`机会材料一致性：${checks}/${checks} 项通过`);
