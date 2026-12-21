#!/usr/bin/env node

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const APP = path.join(ROOT, "app-v2");
const viteUrl = pathToFileURL(path.join(APP, "node_modules/vite/dist/node/index.js")).href;
const { createServer } = await import(viteUrl);
const vite = await createServer({
  root: APP,
  configFile: false,
  appType: "custom",
  logLevel: "error",
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true },
});

try {
  const docLib = await vite.ssrLoadModule("/src/lib/resume-doc.ts");
  const serialize = await vite.ssrLoadModule("/src/lib/resume-serialize.ts");
  const translate = await vite.ssrLoadModule("/src/lib/resume-translate.ts");
  const errors = await vite.ssrLoadModule("/src/lib/err-text.ts");
  const diagnose = await vite.ssrLoadModule("/src/lib/resume-check.ts");
  const education = await vite.ssrLoadModule("/src/lib/resume-education.ts");
  const templates = await vite.ssrLoadModule("/src/lib/resume-templates.ts");
  const fonts = await vite.ssrLoadModule("/src/lib/resume-fonts.ts");

  const visibleSpanText = (node) => node.spans
    .filter((span) => span.type === "text")
    .map((span) => span.text)
    .join("");
  const replaceSpans = (node, replacements) => node.spans.map((span) => {
    if (span.type === "slot") return { ...span };
    let text = span.text;
    for (const [before, after] of replacements) text = text.replaceAll(before, after);
    return { type: "text", text };
  });
  const weaveSlots = (node, textParts) => {
    const slots = node.spans.filter((span) => span.type === "slot").map((span) => ({ ...span }));
    assert.equal(textParts.length, slots.length + 1);
    return textParts.flatMap((text, index) => [
      ...(text ? [{ type: "text", text }] : []),
      ...(slots[index] ? [slots[index]] : []),
    ]);
  };
  const replyFrom = (payload, spansFor) => ({
    nodes: payload.map((node) => ({ id: node.id, spans: spansFor(node) })),
  });
  const textReplyFrom = (spanReply) => ({
    nodes: Object.fromEntries(spanReply.nodes.map((node) => [
      node.id,
      node.spans.filter((span) => span.type === "text").map((span) => span.text),
    ])),
  });
  const partReplyFrom = (payload, replacements) => ({
    parts: payload.flatMap((node) => node.spans)
      .filter((span) => span.type === "text")
      .map((span) => {
        let text = span.text;
        for (const [before, after] of replacements) text = text.replaceAll(before, after);
        return { id: span.id, text };
      }),
  });

  assert.equal(templates.ENGLISH_DEFAULT_STYLE.educationLayout, "degree-first");
  assert.equal(templates.ENGLISH_DEFAULT_STYLE.font, "en-charter");
  const customEnglishStyle = { ...templates.ENGLISH_DEFAULT_STYLE, font: "en-times", entryRolePosition: "center", size: 10 };
  assert.deepEqual(templates.applyEnglishBusinessLayout(customEnglishStyle), { ...templates.ENGLISH_DEFAULT_STYLE, font: "en-times" });
  assert.equal(templates.matchTemplate(templates.applyEnglishBusinessLayout(customEnglishStyle)), "letter", "selected English layout stays selected with a personal font");
  assert.equal(templates.matchTemplate(customEnglishStyle), null, "a different role arrangement remains custom");
  assert.equal(customEnglishStyle.entryRolePosition, "center", "applying a layout must not mutate the saved style");
  const pageAdvice = diagnose.diagnoseResumePagination("en", 2, (key) => key);
  assert.equal(pageAdvice.length, 1);
  assert.equal(pageAdvice.some(diagnose.isDeliveryBlocker), false, "two English pages must remain exportable");
  assert.equal(diagnose.isDeliveryBlocker({ group: "hard", sev: "red" }), true, "structural delivery blockers remain enforced");
  assert.deepEqual(diagnose.diagnoseResumePagination("en", 1, (key) => key), []);
  assert.deepEqual(diagnose.diagnoseResumePagination("zh", 2, (key) => key), []);
  assert.equal(fonts.resumeFontsFor("en").at(-1)?.id, "en-xcharter");
  for (const degree of ["M.A.", "M.Sc.", "MBA", "Ph.D.", "Bachelor of Arts", "Master of Engineering (Research)", "Postgraduate Diploma"]) {
    const entry = { head: "Harbor University", dept: degree, role: "Public Policy", city: "", meta: "Sep 2020 – Jun 2024", bullets: ["GPA: 3.8/4.0"] };
    assert.equal(education.educationDegreeFirstParts(entry).degree, degree, "user-written degrees are preserved verbatim, without a fixed enum or inferred substitution");
    const roundTrip = docLib.parseResume(serialize.serializeResume({ name: "Alex Chen", contacts: [], sections: [{ title: "Education", loose: [], entries: [entry] }] }));
    assert.equal(roundTrip.sections[0].entries[0].dept, degree, "free-form degree survives save and parse");
  }
  assert.deepEqual(
    education.educationDegreeFirstParts({ head: "Nanyang Technological University", role: "Economics", dept: "M.A.", city: "", meta: "", bullets: [] }),
    { degree: "M.A.", detail: "M.A. in Economics" }
  );
  assert.deepEqual(
    education.educationDegreeFirstParts({ head: "University of Edinburgh", role: "MSc, Design Informatics", dept: "", city: "", meta: "", bullets: [] }),
    { degree: "MSc", detail: "MSc, Design Informatics" }
  );

  const sourceText = [
    "林一帆",
    "上海　yifan.lin@example.com　138-0000-0000　https://github.example.test/yifan",
    "",
    "个人总结",
    "专注 AI 产品与可验证工作流。",
    "",
    "工作经历",
    "棱镜智能｜产品负责人｜智能产品部｜上海｜2023.06 至今",
    "- 搭建 **评测集**，完成率从 61% 提升至 86%，详见 [项目主页](https://example.com/case)。",
    "",
    "教育经历",
    "星海大学｜国际经济｜2020.09 - 2024.06",
    "",
    "其他",
    "语言：中文（母语）、英文（工作语言）",
  ].join("\n");
  const source = docLib.parseResume(sourceText);
  const payload = translate.resumeTranslationPayload(source);
  const replacements = [
        ["林一帆", "Yifan Lin"],
        ["上海", "Shanghai"],
        ["个人总结", "Summary"],
        ["专注 AI 产品与可验证工作流。", "AI product leader focused on verifiable workflows."],
        ["工作经历", "Professional Experience"],
        ["棱镜智能", "Lattice Works"],
        ["产品负责人", "Product Lead"],
        ["智能产品部", "AI Products"],
        ["至今", "Present"],
        ["搭建 ", "Built "],
        ["评测集", "evaluation suite"],
        ["，完成率从 ", ", raising completion from "],
        [" 提升至 ", " to "],
        ["，详见 ", "; see "],
        ["项目主页", "project case"],
        ["。", "."],
        ["教育经历", "Education"],
        ["星海大学", "Starlight University"],
        ["国际经济", "International Economics"],
        ["其他", "Additional Information"],
        ["语言：中文（母语）、英文（工作语言）", "Languages: Chinese (native), English (professional)"],
  ];
  const reply = replyFrom(payload, (node) => replaceSpans(node, replacements));

  const english = translate.applyTranslatedNodeReply(source, reply, "en");
  const englishText = serialize.serializeResume(english);
  assert.match(englishText, /^Yifan Lin/m);
  assert.match(englishText, /\nExperience\n/);
  assert.match(englishText, /Jun 2023 – Present/);
  assert.match(englishText, /\*\*evaluation suite\*\*/);
  assert.match(englishText, /\[project case\]\(https:\/\/example\.com\/case\)/);
  assert.match(englishText, /https:\/\/github\.example\.test\/yifan/);
  assert.ok(english.sections.some((section) => section.title === "Additional Information"));
  assert.equal(translate.canonicalEnglishHeading("项目经历", "Selected Project"), "Projects");
  assert.equal(translate.canonicalEnglishHeading("校园经历", "Campus Experience"), "Leadership & Activities");
  assert.equal(translate.canonicalEnglishHeading("开源与社区", "Open Source & Community"), "Open Source & Community");

  /* v3 回包只包含文字 span；slot 不再让模型抄写，本地按源模板复位。 */
  const textReply = textReplyFrom(reply);
  const fixedEnglish = translate.applyTranslatedTextReply(source, textReply, "en");
  assert.equal(serialize.serializeResume(fixedEnglish), englishText);
  const missingTextNode = structuredClone(textReply);
  delete missingTextNode.nodes[Object.keys(missingTextNode.nodes).at(-1)];
  assert.throws(
    () => translate.applyTranslatedTextReply(source, missingTextNode, "en"),
    (error) => error instanceof translate.ResumeTranslationError && error.kind === "incomplete"
  );
  const shortTextNode = structuredClone(textReply);
  const splitNodeId = payload.find((node) => node.spans.filter((span) => span.type === "text").length > 1).id;
  shortTextNode.nodes[splitNodeId].pop();
  assert.throws(
    () => translate.applyTranslatedTextReply(source, shortTextNode, "en"),
    (error) => error instanceof translate.ResumeTranslationError && error.kind === "incomplete"
  );
  const forgedTextSlot = structuredClone(textReply);
  forgedTextSlot.nodes[splitNodeId][0] += "⟦U0⟧";
  assert.throws(
    () => translate.applyTranslatedTextReply(source, forgedTextSlot, "en"),
    (error) => error instanceof translate.ResumeTranslationError && error.kind === "structure"
  );

  /* v4 保留输入节点上下文，但输出只返回 p0..pN 短 part，避免长语义 id 膨胀 schema。 */
  const partsPayload = translate.resumeTranslationPartsPayload(source);
  const inputParts = partsPayload.flatMap((node) => node.spans).filter((span) => span.type === "text");
  assert.deepEqual(inputParts.map((part) => part.id), inputParts.map((_part, index) => `p${index}`));
  assert.ok(partsPayload.some((node) => node.spans.some((span) => span.type === "slot")), "隐藏事实和格式 slot 仍在节点上下文中");
  const partReply = partReplyFrom(partsPayload, replacements);
  const partsEnglish = translate.applyTranslatedPartReply(source, partReply, "en");
  assert.equal(serialize.serializeResume(partsEnglish), englishText);
  const missingPart = structuredClone(partReply);
  missingPart.parts.pop();
  assert.throws(
    () => translate.applyTranslatedPartReply(source, missingPart, "en"),
    (error) => error instanceof translate.ResumeTranslationError && error.kind === "incomplete"
  );
  const reorderedParts = structuredClone(partReply);
  [reorderedParts.parts[0], reorderedParts.parts[1]] = [reorderedParts.parts[1], reorderedParts.parts[0]];
  assert.throws(
    () => translate.applyTranslatedPartReply(source, reorderedParts, "en"),
    (error) => error instanceof translate.ResumeTranslationError && error.kind === "structure"
  );
  const emptyPart = structuredClone(partReply);
  const multiTextNode = partsPayload.find((node) => node.spans.filter((span) => span.type === "text").length > 1
    && node.spans.some((span) => span.type === "text" && /[\p{L}\p{N}]/u.test(span.text)));
  assert.ok(multiTextNode, "fixture 必须包含带正文的多片段节点");
  const omitted = multiTextNode.spans.find((span) => span.type === "text" && /[\p{L}\p{N}]/u.test(span.text));
  assert.ok(omitted, "完整度用例必须省略正文片段");
  emptyPart.parts.find((part) => part.id === omitted.id).text = "";
  assert.throws(
    () => translate.applyTranslatedPartReply(source, emptyPart, "en"),
    (error) => error instanceof translate.ResumeTranslationError && error.kind === "incomplete",
    "单个非空原文 part 不能用空串蒙混过完整度检查"
  );
  // 粗体或链接之间的独立分隔符可由本地原样恢复；正文省略仍必须拒绝。
  const separatorSource = docLib.parseResume([
    "Lin Yifan", "candidate@example.com", "", "其他", "**设计** / **开发**",
  ].join("\n"));
  const separatorPayload = translate.resumeTranslationPartsPayload(separatorSource);
  const separatorReply = partReplyFrom(separatorPayload, [
    ["其他", "Additional Information"], ["设计", "Design"], ["开发", "Development"], [" / ", ""],
  ]);
  const separatorEnglish = serialize.serializeResume(translate.applyTranslatedPartReply(separatorSource, separatorReply, "en"));
  assert.match(separatorEnglish, /\*\*Design\*\* \/ \*\*Development\*\*/, "省略纯分隔符时恢复源字符并保留两侧格式");
  // 真实生成曾显示 2024Only 和 1%%；用虚构材料固定同一拼接边界。
  const boundarySource = docLib.parseResume([
    "Example Candidate", "", "项目经历", "示例项目", "",
    "- 2025届唯一入选者，成绩前2%的学生。",
    "- 使用V7版本，具备N3资格，每次节省40h。",
  ].join("\n"));
  const boundaryPayload = translate.resumeTranslationPartsPayload(boundarySource);
  const boundaryReply = partReplyFrom(boundaryPayload, [
    ["届唯一入选者，成绩前", "Only selected candidate, Top"],
    ["的学生。", "% of students."],
    ["使用V", "Using V"], ["版本，具备N", " release, with N"],
    ["资格，每次节省", " qualification, saving"], ["h。", "h per run."],
  ]);
  const boundaryEnglish = serialize.serializeResume(translate.applyTranslatedPartReply(boundarySource, boundaryReply, "en"));
  assert.match(boundaryEnglish, /2025 Only selected candidate, Top 2% of students\./);
  assert.match(boundaryEnglish, /Using V7 release, with N3 qualification, saving 40h per run\./);
  assert.doesNotMatch(boundaryEnglish, /%%|2025Only|Top2%/);
  const authoredPercentSource = docLib.parseResume("Example Candidate\n\n项目经历\n示例项目\n\n- 保留2%%这个原文写法。\n");
  const authoredPercentReply = partReplyFrom(translate.resumeTranslationPartsPayload(authoredPercentSource), [
    ["保留", "Keep "], ["%这个原文写法。", "% as authored."],
  ]);
  assert.match(serialize.serializeResume(translate.applyTranslatedPartReply(authoredPercentSource, authoredPercentReply, "en")),
    /Keep 2%% as authored\./, "原文本就存在的额外百分号不能被当作模型重复删除");
  const chineseBoundaryReply = partReplyFrom(translate.resumeTranslationPartsPayload(boundarySource, "zh"), []);
  assert.equal(serialize.serializeResume(translate.applyTranslatedPartReply(boundarySource, chineseBoundaryReply, "zh")),
    serialize.serializeResume(boundarySource), "中文恢复不插入英文词间空格");
  // 即使需要边界修复，凭空新增事实也必须失败关闭。
  const boundaryInvented = structuredClone(boundaryReply);
  boundaryInvented.parts.find((part) => part.text.includes("Only selected")).text += " 999";
  assert.throws(() => translate.applyTranslatedPartReply(boundarySource, boundaryInvented, "en"),
    (error) => error instanceof translate.ResumeTranslationError && error.kind === "facts");

  const missingWordReply = structuredClone(separatorReply);
  missingWordReply.parts.find((part) => part.text === "Design").text = "";
  assert.throws(
    () => translate.applyTranslatedPartReply(separatorSource, missingWordReply, "en"),
    (error) => error instanceof translate.ResumeTranslationError && error.kind === "incomplete",
    "缺失正文不能当作分隔符恢复"
  );
  const missingSeparatorReply = structuredClone(separatorReply);
  missingSeparatorReply.parts = missingSeparatorReply.parts.filter((part) => part.text !== "");
  assert.throws(
    () => translate.applyTranslatedPartReply(separatorSource, missingSeparatorReply, "en"),
    (error) => error instanceof translate.ResumeTranslationError && error.kind === "incomplete",
    "缺失整条 part 仍然属于协议不完整"
  );

  const forgedPartSlot = structuredClone(partReply);
  forgedPartSlot.parts[0].text += "⟦U0⟧";
  assert.throws(
    () => translate.applyTranslatedPartReply(source, forgedPartSlot, "en"),
    (error) => error instanceof translate.ResumeTranslationError && error.kind === "structure"
  );

  /* 真实生产简历还包含四条、五年、百大、八强、六强等中文书写数量。
     它们必须和阿拉伯数字一样成为不可见 slot；否则模型把“百大”正确翻成
     Top 100 时，既能改值，也会被客户端误判为新增事实。 */
  const writtenNumberSource = docLib.parseResume([
    "候选人",
    "candidate@example.com",
    "",
    "其他",
    "管理四条研发线，以五年规划规避两次风险；与B站百大UP主合作；手游八强、端游六强。",
  ].join("\n"));
  const writtenNumberPayload = translate.resumeTranslationPartsPayload(writtenNumberSource);
  const writtenNumberSlots = writtenNumberPayload.flatMap((node) => node.spans)
    .filter((span) => span.type === "slot");
  assert.equal(writtenNumberSlots.length, 7, "six written quantities plus the protected email address");
  assert.doesNotMatch(
    writtenNumberPayload.flatMap((node) => node.spans)
      .filter((span) => span.type === "text")
      .map((span) => span.text).join(""),
    /四条|五年|两次|百大|八强|六强/
  );
  const writtenNumberReply = partReplyFrom(writtenNumberPayload, [
    ["候选人", "Candidate Name"],
    ["其他", "Additional Information"],
    ["管理", "Managed "],
    ["条研发线，以", " R&D tracks under a "],
    ["年规划规避", "-year plan, mitigating "],
    ["次风险；与B站", " risks; collaborated with a Bilibili Top "],
    ["大UP主合作；手游", " Creator; ranked Mobile Top "],
    ["强、端游", " and PC Top "],
    ["强。", "."],
  ]);
  const writtenNumberEnglish = serialize.serializeResume(
    translate.applyTranslatedPartReply(writtenNumberSource, writtenNumberReply, "en")
  );
  assert.match(writtenNumberEnglish, /Managed 4 R&D tracks under a 5-year plan, mitigating 2 risks/);
  assert.match(writtenNumberEnglish, /Bilibili Top 100 Creator/);
  assert.match(writtenNumberEnglish, /Mobile Top 8 and PC Top 6/);
  const inferredDuplicateReply = structuredClone(writtenNumberReply);
  const inferredTop = inferredDuplicateReply.parts.find((part) => part.text.includes("Bilibili Top "));
  inferredTop.text = inferredTop.text.replace("Bilibili Top ", "Bilibili Top 100 ");
  assert.equal(
    serialize.serializeResume(translate.applyTranslatedPartReply(writtenNumberSource, inferredDuplicateReply, "en")),
    writtenNumberEnglish,
    "an inferred Top 100 beside the protected 100 slot is deduplicated deterministically"
  );
  const inventedNumberReply = structuredClone(writtenNumberReply);
  inventedNumberReply.parts.find((part) => part.text.includes("Managed ")).text += " 999";
  assert.throws(
    () => translate.applyTranslatedPartReply(writtenNumberSource, inventedNumberReply, "en"),
    (error) => error instanceof translate.ResumeTranslationError && error.kind === "facts",
    "a genuinely new numeric claim still fails closed"
  );

  /* 2026-09-01 线上事故：正确英文把全角百分号和中文量级换成标准英文写法，
     旧校验却逐字比较数字，导致同一份简历无论重试多少次都无法生成。 */
  const incidentSource = docLib.parseResume([
    "候选人",
    "candidate@example.com",
    "",
    "工作经历",
    "示例公司｜产品负责人｜2024.01 - 至今",
    "- 2024年1月上线，负责百亿量级收入和千亿量级交易额，管理 5 千万预算及 3 千名用户，估值 1 亿美金，营收提升35％、渗透率提高 8 个百分点，覆盖 100+ 客户。",
  ].join("\n"));
  const incidentPayload = translate.resumeTranslationPayload(incidentSource);
  const incidentReply = replyFrom(incidentPayload, (node) => {
    if (node.kind === "bullet") {
      return weaveSlots(node, [
        "Launched in ", ", owned ", " in revenue and ",
        " in transaction volume, managed a ", " budget and ", " users at a ",
        " valuation, increased revenue by ", " and penetration by ",
        ", and supported ", " customers.",
      ]);
    }
    const replacements = node.id === "name" ? [["候选人", "Candidate Name"]]
      : node.kind === "section" ? [["工作经历", "Experience"]]
        : node.kind === "head" ? [["示例公司", "Example Company"]]
          : node.kind === "role" ? [["产品负责人", "Product Lead"]]
            : node.kind === "date" ? [["至今", "Present"]] : [];
    return replaceSpans(node, replacements);
  });
  const incidentBulletId = incidentPayload
    .find((node) => node.kind === "bullet").id;
  const incidentEnglish = translate.applyTranslatedNodeReply(incidentSource, incidentReply, "en");
  assert.match(serialize.serializeResume(incidentEnglish), /10 billion/);
  assert.match(serialize.serializeResume(incidentEnglish), /100 billion/);
  assert.match(serialize.serializeResume(incidentEnglish), /35%/);
  assert.match(serialize.serializeResume(incidentEnglish), /Jan 2024/);
  assert.match(serialize.serializeResume(incidentEnglish), /8 percentage points/);
  const incidentAltered = structuredClone(incidentReply);
  incidentAltered.nodes.find((node) => node.id === incidentBulletId).spans
    .find((span) => span.type === "text").text += " and 36 percent";
  assert.throws(
    () => translate.applyTranslatedNodeReply(incidentSource, incidentAltered, "en"),
    (error) => error instanceof translate.ResumeTranslationError && error.kind === "facts"
  );
  const incidentAlteredDate = structuredClone(incidentReply);
  incidentAlteredDate.nodes.find((node) => node.id.endsWith(":date")).spans = [
    { type: "text", text: "Feb 2024 - Present" },
  ];
  assert.throws(
    () => translate.applyTranslatedNodeReply(incidentSource, incidentAlteredDate, "en"),
    (error) => error instanceof translate.ResumeTranslationError && error.kind === "facts"
  );
  const incidentAlteredPoints = structuredClone(incidentReply);
  incidentAlteredPoints.nodes.find((node) => node.id === incidentBulletId).spans
    .find((span) => span.type === "text").text += " and 9 percentage points";
  assert.throws(
    () => translate.applyTranslatedNodeReply(incidentSource, incidentAlteredPoints, "en"),
    (error) => error instanceof translate.ResumeTranslationError && error.kind === "facts"
  );
  const incidentAlteredPlus = structuredClone(incidentReply);
  incidentAlteredPlus.nodes.find((node) => node.id === incidentBulletId).spans
    .find((span) => span.type === "text").text += " and over 200";
  assert.throws(
    () => translate.applyTranslatedNodeReply(incidentSource, incidentAlteredPlus, "en"),
    (error) => error instanceof translate.ResumeTranslationError && error.kind === "facts"
  );

  /* 2026-09-06 真实简历：模型记住了 Archify 较早的 35k，因而把源文
     47k 改成 35k。不能只在事后拦截并让用户无限重试；数字必须在送模型前
     就变成不透明哨兵，最后由本地恢复。 */
  const liveMetricSource = docLib.parseResume([
    "候选人",
    "",
    "创业经历",
    "MiroFish｜CPO｜2026.04 - 至今",
    "- 公司项目：MiroFish Github (72k+ stars)；BettaFish Github (42k+ stars)，分别持续登顶 Github Trending 3天；",
    "- 个人项目：Archify (47k+ stars)，面向 Coding Agent 的开源架构图构建 Skill，持续登顶 Github Trending 4天；",
  ].join("\n"));
  const liveMetricPayload = translate.resumeTranslationPayload(liveMetricSource);
  const liveMetricBullets = liveMetricPayload.filter((node) => node.kind === "bullet");
  assert.equal(liveMetricBullets.length, 2);
  assert.doesNotMatch(liveMetricBullets.map(visibleSpanText).join("\n"), /72|42|47/);
  const liveMetricReply = replyFrom(liveMetricPayload, (node) => {
    if (node.kind === "bullet" && visibleSpanText(node).includes("MiroFish Github")) {
      return weaveSlots(node, [
        "Company projects: MiroFish Github (", " stars); BettaFish Github (",
        " stars), both topped GitHub Trending for ", " consecutive days.",
      ]);
    }
    if (node.kind === "bullet") {
      return weaveSlots(node, [
        "Personal project: Archify (", " stars), an open-source architecture diagram Skill for Coding Agents, topped GitHub Trending for ",
        " consecutive days.",
      ]);
    }
    const replacements = node.id === "name" ? [["候选人", "Candidate"]]
      : node.kind === "section" ? [["创业经历", "Entrepreneurial Experience"]]
        : node.kind === "date" ? [["至今", "Present"]] : [];
    return replaceSpans(node, replacements);
  });
  const liveMetricEnglish = translate.applyTranslatedNodeReply(liveMetricSource, liveMetricReply, "en");
  const liveMetricText = serialize.serializeResume(liveMetricEnglish);
  assert.match(liveMetricText, /Archify \(47k\+ stars\)/);
  assert.doesNotMatch(liveMetricText, /35k/);
  const staleKnowledgeReply = structuredClone(liveMetricReply);
  const archifyNode = staleKnowledgeReply.nodes.find((node) => node.spans.some((span) => span.text?.includes("Personal project: Archify")));
  archifyNode.spans.find((span) => span.type === "text").text += " 35k+";
  assert.throws(
    () => translate.applyTranslatedNodeReply(liveMetricSource, staleKnowledgeReply, "en"),
    (error) => error instanceof translate.ResumeTranslationError && error.kind === "facts"
  );
  const transposedFactsReply = structuredClone(liveMetricReply);
  const companyMetricNode = transposedFactsReply.nodes.find((node) => node.spans.some((span) => span.text?.includes("Company projects")));
  const companyFactSlots = companyMetricNode.spans.filter((span) => span.type === "slot" && span.id.startsWith("U"));
  assert.ok(companyFactSlots.length >= 2);
  [companyFactSlots[0].id, companyFactSlots[1].id] = [companyFactSlots[1].id, companyFactSlots[0].id];
  assert.throws(
    () => translate.applyTranslatedNodeReply(liveMetricSource, transposedFactsReply, "en"),
    (error) => error instanceof translate.ResumeTranslationError && error.kind === "facts",
    "facts may move relative to translated text, but never trade subjects by swapping slot order"
  );

  const reverseSource = docLib.parseResume([
    "Candidate",
    "",
    "Experience",
    "Example Company | Product Lead | Apr 2024 - Present",
    "- Supported 72k+ users at a USD 100 million business and improved conversion by 8 percentage points.",
  ].join("\n"));
  const reversePayload = translate.resumeTranslationPayload(reverseSource, "zh");
  const reverseReply = replyFrom(reversePayload, (node) => {
    if (node.kind === "bullet") {
      return weaveSlots(node, ["为 ", " 名用户提供服务，业务规模达 ", "，并将转化率提升 ", "。"]);
    }
    const replacements = node.kind === "section" ? [["Experience", "工作经历"]]
      : node.kind === "head" ? [["Example Company", "示例公司"]]
        : node.kind === "role" ? [["Product Lead", "产品负责人"]]
          : node.kind === "date" ? [["Present", "至今"]] : [];
    return replaceSpans(node, replacements);
  });
  const reverse = translate.applyTranslatedNodeReply(reverseSource, reverseReply, "zh");
  const reverseText = serialize.serializeResume(reverse);
  assert.match(reverseText, /7\.2 万\+/);
  assert.match(reverseText, /1 亿美元/);
  assert.match(reverseText, /8个百分点/);

  /* 年份区间不能被当成 YYYY-M：旧写法会把 `2017 - 2021` 的前半段
     错锁为 2017 年 2 月，并把 021 暴露给模型。显式正号也必须跨数量级保留。 */
  const yearRangeSource = docLib.parseResume([
    "Candidate",
    "",
    "Education",
    "Example University | Economics | 2017 - 2021",
    "- Improved annual reach by +5 million users.",
  ].join("\n"));
  const yearRangePayload = translate.resumeTranslationPayload(yearRangeSource, "zh");
  const yearRangeDate = yearRangePayload.find((node) => node.kind === "date");
  assert.deepEqual(yearRangeDate.spans.filter((span) => span.type === "slot").map((span) => span.id), ["U0", "U1"]);
  assert.doesNotMatch(visibleSpanText(yearRangeDate), /021|022/);
  const yearRangeReply = replyFrom(yearRangePayload, (node) => {
    if (node.kind === "bullet") return weaveSlots(node, ["年度覆盖人数增加 ", "。"]);
    const replacements = node.kind === "section" ? [["Education", "教育经历"]]
      : node.kind === "head" ? [["Example University", "示例大学"]]
        : node.kind === "role" ? [["Economics", "经济学"]] : [];
    return replaceSpans(node, replacements);
  });
  const yearRangeChinese = serialize.serializeResume(
    translate.applyTranslatedNodeReply(yearRangeSource, yearRangeReply, "zh")
  );
  assert.match(yearRangeChinese, /2017\s*[–-]\s*2021/);
  assert.match(yearRangeChinese, /\+500 万/);

  const qualifierSource = docLib.parseResume([
    "候选人",
    "",
    "其他",
    "- 千万别，也千万不要把超过 35% 和 8 百分点的提升写成别的数。",
  ].join("\n"));
  const qualifierPayload = translate.resumeTranslationPayload(qualifierSource, "en");
  const qualifiedPercent = qualifierPayload.find((node) => visibleSpanText(node).includes("千万别"));
  assert.match(visibleSpanText(qualifiedPercent), /千万别，也千万不要把 和 的提升写成别的数/);
  assert.doesNotMatch(visibleSpanText(qualifiedPercent), /10 million|35|8 百分点/);
  const qualifierReply = replyFrom(qualifierPayload, (node) => {
    if (visibleSpanText(node).includes("千万别")) {
      return weaveSlots(node, ["Do not rewrite the improvements of ", " and ", " as other numbers."]);
    }
    return replaceSpans(node, node.id === "name" ? [["候选人", "Candidate"]]
      : node.kind === "section" ? [["其他", "Additional Information"]] : []);
  });
  const qualifierEnglish = serialize.serializeResume(
    translate.applyTranslatedNodeReply(qualifierSource, qualifierReply, "en")
  );
  assert.match(qualifierEnglish, /over 35%/);
  assert.match(qualifierEnglish, /8 percentage points/);
  assert.doesNotMatch(qualifierEnglish, /10 million/);

  const factualError = new translate.ResumeTranslationError("facts");
  assert.equal(errors.errText(factualError, (key) => key), "tr_err_facts");
  assert.equal(errors.errText(errors.errTag(factualError), (key) => key), "tr_err_facts");
  const studioSource = await readFile(path.join(APP, "src/screens/ResumeStudio.tsx"), "utf8");
  assert.match(studioSource, /onCreateTranslation=\{\(target, sourceSetId\) =>/);
  assert.match(studioSource, /const translationConfirmDialog = translationConfirm \? \(/);
  assert.equal((studioSource.match(/\{translationConfirmDialog\}/g) || []).length, 2);
  assert.match(studioSource, /confirmVariant="primary"/);
  assert.doesNotMatch(studioSource, /on(?:Click|Select)=\{[^}]*runTranslate/);
  const translationSource = await readFile(path.join(APP, "src/lib/resume-translate.ts"), "utf8");
  assert.match(translationSource, /"resume\.zh2en\.v4"/);
  assert.match(translationSource, /"resume\.en2zh\.v4"/);
  const tasks = JSON.parse(await readFile(path.join(ROOT, "prompts/tasks.json"), "utf8")).tasks;
  assert.ok(tasks["resume.zh2en"] && tasks["resume.en2zh"], "legacy tasks must remain for already-open clients");
  assert.ok(tasks["resume.zh2en.v2"] && tasks["resume.en2zh.v2"], "structured v2 tasks must ship with the new client");
  assert.equal(tasks["resume.zh2en.v3"]?.strict_schema, "resume-text-spans-v1");
  assert.equal(tasks["resume.en2zh.v3"]?.strict_schema, "resume-text-spans-v1");
  assert.equal(tasks["resume.zh2en.v4"]?.strict_schema, "resume-flat-parts-v1");
  assert.equal(tasks["resume.en2zh.v4"]?.strict_schema, "resume-flat-parts-v1");

  const missing = { nodes: reply.nodes.slice(0, -1) };
  assert.throws(
    () => translate.applyTranslatedNodeReply(source, missing, "en"),
    (error) => error instanceof translate.ResumeTranslationError && error.kind === "incomplete"
  );
  const alteredFacts = structuredClone(reply);
  const sourceBulletId = payload.find((node) => node.kind === "bullet").id;
  alteredFacts.nodes.find((node) => node.id === sourceBulletId).spans
    .find((span) => span.type === "text").text += " and 96%";
  assert.throws(
    () => translate.applyTranslatedNodeReply(source, alteredFacts, "en"),
    (error) => error instanceof translate.ResumeTranslationError && error.kind === "facts"
  );
  const lostFormat = structuredClone(reply);
  lostFormat.nodes.find((node) => node.id === sourceBulletId).spans = lostFormat.nodes
    .find((node) => node.id === sourceBulletId).spans.filter((span) => span.id !== "F0_CLOSE");
  assert.throws(
    () => translate.applyTranslatedNodeReply(source, lostFormat, "en"),
    (error) => error instanceof translate.ResumeTranslationError && error.kind === "format"
  );
  const reversedFormat = structuredClone(reply);
  const reversedFormatSpans = reversedFormat.nodes.find((node) => node.id === sourceBulletId).spans;
  const firstOpen = reversedFormatSpans.find((span) => span.type === "slot" && span.id.endsWith("_OPEN"));
  const firstClose = reversedFormatSpans.find((span) => span.type === "slot" && span.id === firstOpen.id.replace("_OPEN", "_CLOSE"));
  [firstOpen.id, firstClose.id] = [firstClose.id, firstOpen.id];
  assert.throws(
    () => translate.applyTranslatedNodeReply(source, reversedFormat, "en"),
    (error) => error instanceof translate.ResumeTranslationError && error.kind === "format"
  );
  const crossedFormat = structuredClone(reply);
  const crossedFormatSpans = crossedFormat.nodes.find((node) => node.id === sourceBulletId).spans;
  const formatOpens = crossedFormatSpans.filter((span) => span.type === "slot" && span.id.endsWith("_OPEN"));
  const firstFormatClose = crossedFormatSpans.find((span) => span.type === "slot" && span.id === formatOpens[0].id.replace("_OPEN", "_CLOSE"));
  const secondFormatOpen = formatOpens[1];
  assert.ok(firstFormatClose && secondFormatOpen);
  [firstFormatClose.id, secondFormatOpen.id] = [secondFormatOpen.id, firstFormatClose.id];
  assert.throws(
    () => translate.applyTranslatedNodeReply(source, crossedFormat, "en"),
    (error) => error instanceof translate.ResumeTranslationError && error.kind === "format"
  );
  const sourceBulletPayload = payload.find((node) => node.id === sourceBulletId);
  const factSlotId = sourceBulletPayload.spans.find((span) => span.type === "slot" && span.id.startsWith("U")).id;
  const lostFactSlot = structuredClone(reply);
  lostFactSlot.nodes.find((node) => node.id === sourceBulletId).spans = lostFactSlot.nodes
    .find((node) => node.id === sourceBulletId).spans.filter((span) => span.id !== factSlotId);
  assert.throws(
    () => translate.applyTranslatedNodeReply(source, lostFactSlot, "en"),
    (error) => error instanceof translate.ResumeTranslationError && error.kind === "facts"
  );
  const duplicatedSlot = structuredClone(reply);
  duplicatedSlot.nodes.find((node) => node.id === sourceBulletId).spans.push({ type: "slot", id: factSlotId });
  assert.throws(
    () => translate.applyTranslatedNodeReply(source, duplicatedSlot, "en"),
    (error) => error instanceof translate.ResumeTranslationError && error.kind === "structure"
  );
  const unknownSlot = structuredClone(reply);
  unknownSlot.nodes.find((node) => node.id === sourceBulletId).spans
    .find((span) => span.id === factSlotId).id = "U999";
  assert.throws(
    () => translate.applyTranslatedNodeReply(source, unknownSlot, "en"),
    (error) => error instanceof translate.ResumeTranslationError && error.kind === "structure"
  );
  const forgedSlotText = structuredClone(reply);
  forgedSlotText.nodes.find((node) => node.id === sourceBulletId).spans
    .find((span) => span.type === "text").text += `⟦${factSlotId}⟧`;
  assert.throws(
    () => translate.applyTranslatedNodeReply(source, forgedSlotText, "en"),
    (error) => error instanceof translate.ResumeTranslationError && error.kind === "structure",
    "model text must never be able to forge a protected slot marker"
  );
  const reorderedNodes = structuredClone(reply);
  [reorderedNodes.nodes[0], reorderedNodes.nodes[1]] = [reorderedNodes.nodes[1], reorderedNodes.nodes[0]];
  assert.throws(
    () => translate.applyTranslatedNodeReply(source, reorderedNodes, "en"),
    (error) => error instanceof translate.ResumeTranslationError && error.kind === "structure"
  );

  const generatedHashes = translate.resumeNodeHashes(english);
  const edited = structuredClone(english);
  edited.name = "Yifan LIN";
  edited.sections[1].entries[0].bullets[0] = "Built my hand-edited evidence suite with 61% to 86% completion.";
  const editedIds = translate.editedResumeNodeIds(edited, generatedHashes);
  assert.ok(editedIds.includes("name"));
  assert.ok(editedIds.some((id) => id.includes(":bullet:")));
  const regenerated = structuredClone(english);
  regenerated.name = "Lin Yifan";
  regenerated.sections[1].entries[0].bullets[0] = "AI replaced this line.";
  const merged = translate.mergePreservingEditedNodes(edited, regenerated, new Set(editedIds));
  assert.equal(merged.name, "Yifan LIN");
  assert.equal(merged.sections[1].entries[0].bullets[0], edited.sections[1].entries[0].bullets[0]);

  /* 节点身份不能依赖数组下标：源文头插/中插、删除、整节重排以及同名经历都要
     把用户手改继续绑定到原来的语义节点，不能错套到相邻项。 */
  const baseline = docLib.parseResume([
    "Alice Chen",
    "alice@example.com",
    "",
    "Experience",
    "Same Company | Analyst | Jan 2021 - Dec 2021",
    "- Baseline A",
    "Same Company | Manager | Jan 2022 - Dec 2022",
    "- Baseline B",
    "",
    "Education",
    "Example University | Economics | 2017 - 2021",
  ].join("\n"));
  const reordered = structuredClone(baseline);
  reordered.sections.reverse();
  reordered.sections.find((section) => section.title === "Experience").entries.reverse();
  assert.deepEqual(
    new Set(translate.resumeTextNodes(reordered).map((node) => node.id)),
    new Set(translate.resumeTextNodes(baseline).map((node) => node.id)),
    "semantic ids must survive section and entry reordering"
  );
  const current = structuredClone(baseline);
  current.sections[0].entries[1].bullets[0] = "My protected B edit";
  current.sections[0].entries.splice(0, 1); // user deleted A
  const nextGenerated = structuredClone(baseline);
  nextGenerated.sections.reverse(); // whole-section reorder
  const experience = nextGenerated.sections.find((section) => section.title === "Experience");
  experience.entries.unshift({ head: "Head Insert", role: "Intern", meta: "2020", bullets: ["Head new"] });
  experience.entries.splice(2, 0, { head: "Middle Insert", role: "Lead", meta: "2023", bullets: ["Middle new"] });
  experience.entries.find((entry) => entry.meta.includes("2022")).bullets[0] = "Regenerated B";
  const semanticMerged = translate.mergePreservingEditedNodes(
    current,
    nextGenerated,
    new Set(translate.editedResumeNodeIds(current, translate.resumeNodeHashes(baseline), baseline)),
    baseline
  );
  const mergedExperience = semanticMerged.sections.find((section) => section.title === "Experience");
  assert.deepEqual(mergedExperience.entries.map((entry) => entry.head), ["Head Insert", "Middle Insert", "Same Company"]);
  assert.equal(mergedExperience.entries[2].meta, "Jan 2022 - Dec 2022");
  assert.equal(mergedExperience.entries[2].bullets[0], "My protected B edit");
  assert.equal(semanticMerged.sections[0].title, "Education");

  /* 同标题 section 换序时，未改的同级 section 是稳定锚点；手改内容必须跟随原
     section，而不是因为两段标题相同就被当成歧义或按数组位置互换。 */
  const sameTitleBase = {
    name: "Candidate",
    contacts: ["candidate@example.com"],
    sections: [
      { title: "Selected Work", loose: ["Alpha baseline"], entries: [] },
      { title: "Selected Work", loose: ["Beta baseline"], entries: [] },
    ],
  };
  const sameTitleCurrent = structuredClone(sameTitleBase);
  sameTitleCurrent.sections[0].loose[0] = "Alpha manual edit";
  sameTitleCurrent.sections.reverse();
  const sameTitleGenerated = structuredClone(sameTitleBase);
  sameTitleGenerated.sections.reverse();
  const sameTitleMerged = translate.mergePreservingEditedNodes(
    sameTitleCurrent,
    sameTitleGenerated,
    new Set(["edited"]),
    sameTitleBase
  );
  assert.deepEqual(
    sameTitleMerged.sections.map((section) => section.loose[0]),
    ["Beta baseline", "Alpha manual edit"],
    "same-title reordered sections must retain the manual edit on the anchored sibling",
  );

  /* 公司、职位和日期都相同也不能退回数组下标。未改的 B 条目先作为精确锚点，
     剩余的 A 才能唯一对应到用户手改条目。 */
  const sameEntryBase = {
    name: "Candidate",
    contacts: ["candidate@example.com"],
    sections: [{
      title: "Experience",
      loose: [],
      entries: [
        { head: "Same Company", role: "Analyst", meta: "Jan 2021 - Dec 2021", bullets: ["Alpha baseline"] },
        { head: "Same Company", role: "Analyst", meta: "Jan 2021 - Dec 2021", bullets: ["Beta baseline"] },
      ],
    }],
  };
  const sameEntryCurrent = structuredClone(sameEntryBase);
  sameEntryCurrent.sections[0].entries[0].bullets[0] = "Alpha manual edit";
  sameEntryCurrent.sections[0].entries.reverse();
  const sameEntryGenerated = structuredClone(sameEntryBase);
  sameEntryGenerated.sections[0].entries.reverse();
  const sameEntryMerged = translate.mergePreservingEditedNodes(
    sameEntryCurrent,
    sameEntryGenerated,
    new Set(["edited"]),
    sameEntryBase
  );
  assert.deepEqual(
    sameEntryMerged.sections[0].entries.map((entry) => entry.bullets[0]),
    ["Beta baseline", "Alpha manual edit"],
    "same-identity reordered entries must retain the manual edit on the anchored sibling",
  );

  /* 生产反例：同一家公司在两次英文生成中出现不同译名，且没有日期可作锚点。
     旧逻辑会把新译名当成新增经历，同时把已匹配 baseline 的 current 整段吞掉。
     无法证明两个实体相同时必须停止，绝不能静默丢失用户手改 bullet。 */
  const renamedEntityBase = {
    name: "Candidate",
    contacts: ["candidate@example.com"],
    sections: [{
      title: "Experience",
      loose: [],
      entries: [{ head: "JD Logistics", role: "Product Manager", meta: "", bullets: ["Built platform"] }],
    }],
  };
  const renamedEntityCurrent = structuredClone(renamedEntityBase);
  renamedEntityCurrent.sections[0].entries[0].bullets[0] = "My manual platform edit";
  const renamedEntityGenerated = structuredClone(renamedEntityBase);
  renamedEntityGenerated.sections[0].entries[0] = {
    head: "Jingdong Logistics",
    role: "Product Manager",
    meta: "",
    bullets: ["Created logistics platform"],
  };
  assert.throws(
    () => translate.mergePreservingEditedNodes(
      renamedEntityCurrent,
      renamedEntityGenerated,
      new Set(translate.editedResumeNodeIds(
        renamedEntityCurrent,
        translate.resumeNodeHashes(renamedEntityBase),
        renamedEntityBase
      )),
      renamedEntityBase
    ),
    (error) => error instanceof translate.ResumeTranslationError && error.kind === "ambiguous",
    "a renamed entity without a stable identity must stop instead of dropping its manual edit",
  );

  const ambiguousBase = docLib.parseResume([
    "Candidate", "candidate@example.com", "", "Experience",
    "Same Company | Analyst | Jan 2021 - Dec 2021", "- A original",
    "Same Company | Analyst | Jan 2021 - Dec 2021", "- B original",
  ].join("\n"));
  const ambiguousCurrent = structuredClone(ambiguousBase);
  ambiguousCurrent.sections[0].entries[0].bullets[0] = "A manual edit";
  const ambiguousGenerated = structuredClone(ambiguousBase);
  ambiguousGenerated.sections[0].entries.reverse();
  ambiguousGenerated.sections[0].entries[0].bullets[0] = "B generated";
  ambiguousGenerated.sections[0].entries[1].bullets[0] = "A generated";
  assert.throws(
    () => translate.mergePreservingEditedNodes(ambiguousCurrent, ambiguousGenerated, new Set(["edited"]), ambiguousBase),
    (error) => error?.name === "ResumeTranslationError" && error?.kind === "ambiguous",
    "ambiguous duplicate entries must stop instead of moving a manual edit to another entry",
  );
  const ambiguousSectionsBase = {
    name: "Candidate",
    contacts: ["candidate@example.com"],
    sections: [
      { title: "Custom Section", loose: ["Alpha original"], entries: [] },
      { title: "Custom Section", loose: ["Beta original"], entries: [] },
    ],
  };
  const ambiguousSectionsCurrent = structuredClone(ambiguousSectionsBase);
  ambiguousSectionsCurrent.sections[0].loose[0] = "Alpha manual edit";
  const ambiguousSectionsGenerated = structuredClone(ambiguousSectionsBase);
  ambiguousSectionsGenerated.sections.reverse();
  ambiguousSectionsGenerated.sections[0].loose[0] = "Beta newly generated 1";
  ambiguousSectionsGenerated.sections[1].loose[0] = "Alpha newly generated 1";
  assert.throws(
    () => translate.mergePreservingEditedNodes(ambiguousSectionsCurrent, ambiguousSectionsGenerated, new Set(["edited"]), ambiguousSectionsBase),
    (error) => error?.name === "ResumeTranslationError" && error?.kind === "ambiguous",
    "ambiguous duplicate sections must stop instead of moving a manual edit to another section",
  );

  /* 岗位建议无论先预览、保存再打开，还是后来改为拒绝，都只形成一份最终正文。 */
  const tailoredSourceText = [
    "Yifan Lin",
    "yifan@example.com | Shanghai",
    "",
    "Professional Summary",
    "Original product summary.",
    "",
    "Experience",
    "Lattice Works | Product Lead | Jun 2023 - Present",
    "- Built the original workflow.",
  ].join("\n");
  const tailoredSource = docLib.parseResume(tailoredSourceText);
  const tailoring = {
    summary: "AI-tailored product summary.",
    decisions: { summary: true, "suggestion-1": true },
    bullets: [{ id: "suggestion-1", from: "Built the original workflow.", to: "Built a verified AI workflow." }],
    generatedSnapshotText: tailoredSourceText,
  };
  const tailoredOnce = docLib.resolveTailoredDocument(tailoredSource, tailoring, "Summary");
  const tailoredTwice = docLib.resolveTailoredDocument(tailoredOnce, tailoring, "Summary");
  assert.equal(tailoredOnce.sections.filter((section) => /summary|profile|objective/i.test(section.title)).length, 1);
  assert.equal(serialize.serializeResume(tailoredTwice), serialize.serializeResume(tailoredOnce));
  assert.match(serialize.serializeResume(tailoredOnce), /Professional Summary\nAI-tailored product summary\./);
  assert.match(serialize.serializeResume(tailoredOnce), /Built a verified AI workflow\./);
  const rejectedAfterSave = docLib.resolveTailoredDocument(tailoredTwice, {
    ...tailoring,
    decisions: { summary: false, "suggestion-1": false },
  }, "Summary");
  assert.match(serialize.serializeResume(rejectedAfterSave), /Professional Summary\nOriginal product summary\./);
  assert.match(serialize.serializeResume(rejectedAfterSave), /Built the original workflow\./);
  assert.doesNotMatch(serialize.serializeResume(rejectedAfterSave), /AI-tailored product summary|verified AI workflow/);
  const manuallyEditedSummary = structuredClone(tailoredTwice);
  manuallyEditedSummary.sections.find((section) => /summary/i.test(section.title)).loose = ["My manually refined summary."];
  const protectedSummary = docLib.resolveTailoredDocument(manuallyEditedSummary, {
    ...tailoring,
    decisions: { ...tailoring.decisions, summary: false },
  }, "Summary");
  assert.match(serialize.serializeResume(protectedSummary), /My manually refined summary\./);

  const parsedHeadings = docLib.parseResume([
    "Yifan Lin",
    "yifan@example.com | +86 138 0000 0000 | Shanghai",
    "",
    "Entrepreneurial Experience",
    "Lattice Works | Founder | Jan 2024 - Present",
    "- Built the product.",
    "",
    "Other",
    "Languages: English, Chinese",
  ].join("\n"));
  assert.deepEqual(parsedHeadings.sections.map((section) => section.title), ["Entrepreneurial Experience", "Other"]);

  const t = (key, vars = {}) => `${key}:${JSON.stringify(vars)}`;
  const englishDiagnostics = diagnose.diagnoseResume(
    {
      name: "Yifan Lin",
      contacts: ["yifan@example.com", "+86 138 0000 0000", "Shanghai"],
      sections: [{
        title: "Selected Project",
        loose: [],
        entries: [{
          head: "Lattice Works",
          meta: "Jan 2024 – Present",
          bullets: [
            "Responsible for a deliberately long English resume bullet that contains more than thirty six words and keeps going without a useful sentence boundary so the diagnostics must use words rather than the Chinese character threshold for this document.",
            "We built an evidence workflow for recruiters.",
            "Built a review queue for employers.",
            "Built a source tracker for candidates.",
            "Built a delivery checklist for hiring teams.",
          ],
        }],
      }],
    },
    "Yifan Lin English resume",
    { t }
  );
  assert.ok(englishDiagnostics.some((item) => item.id === "e-weak"));
  assert.ok(englishDiagnostics.some((item) => item.id.startsWith("e-long-")));
  assert.ok(englishDiagnostics.some((item) => item.id.startsWith("e-en-heading-")));
  assert.ok(englishDiagnostics.some((item) => item.id === "e-en-pronoun"));
  assert.ok(englishDiagnostics.some((item) => item.id === "e-en-repeat-built"));

  console.log("check-resume-english: PASS（结构转换、事实与格式保护、手工编辑保护、英文标题与诊断）");
} finally {
  await vite.close();
}
