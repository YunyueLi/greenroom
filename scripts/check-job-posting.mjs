#!/usr/bin/env node
// Display parsing must not lose requirements or turn decimal/version numbers into list items.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
const req = createRequire(new URL("../app-v2/package.json", import.meta.url));
const esbuild = await import(pathToFileURL(req.resolve("esbuild")).href);
const built = await esbuild.build({
  entryPoints: [fileURLToPath(new URL("../app-v2/src/lib/job-posting.ts", import.meta.url))],
  bundle: true, write: false, format: "esm", platform: "node", logLevel: "silent",
});
const { formatJobPosting: format } = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString("base64")}`);
const collapsed = "社会招聘职位列表AI 产品经理分享产品部门浙江·杭州市 北京市DeepSeek申请职位首页/职位列表/职位详情/AI 产品经理分享产品部门浙江·杭州市 北京市DeepSeek申请职位职位描述【团队使命】每一次技术革命，最终都要通过产品抵达人们的生活。【工作职责】1.产品规划：跟踪 AI 技术发展，制定产品策略。 2.功能设计：分析用户反馈并持续改进。 3.项目管理：与模型、算法、研发团队紧密合作。【核心要求】1.有产品经历或完整的交付经验。 2.熟悉 Python 3.12，了解 1.5 倍增长目标。";
const result = format(collapsed);
assert.equal(result.hasPageHeader, true);
assert.deepEqual(result.blocks.filter(x => x.kind === "heading").map(x => x.text), ["团队使命", "工作职责", "核心要求"]);
assert.deepEqual(result.blocks.filter(x => x.kind === "list").map(x => x.items.length), [3, 2]);
const payload = result.blocks.map(x => x.kind === "list" ? x.items.map(i => i.marker + i.text).join("") : x.text).join("");
assert.equal(payload.replace(/\s/g, ""), collapsed.split("职位描述")[1].replace(/[【】\s]/g, ""));
for (const raw of ["", "普通岗位，负责产品工作。", "我们通过职位描述介绍团队使命，欢迎加入。", "Python 3.12\n1.5 倍增长\n2026.09 发布", "<script>alert(1)</script>"]) {
  assert.equal(format(raw).hasPageHeader, false);
  assert.equal(format(raw).blocks.map(x => x.text).join("\n"), raw);
}
const markdown = format("## Responsibilities\r\n- Build **tools**\r\n- Support users\r\n\r\n**Requirements**\r\n1. 5 years of experience\r\n2. Python 3.12");
assert.deepEqual(markdown.blocks.map(x => x.kind), ["heading", "list", "heading", "list"]);
assert.equal(markdown.blocks[3].items[0].text, "5 years of experience");
assert.equal(format("岗位职责：\n1、设计产品\n2、协调研发\n任职要求：\n（1）沟通能力").blocks.length, 4);
const longParagraph = "产品团队负责用户体验与需求研究，通过持续的反馈理解真实使用场景。".repeat(12);
assert(format(longParagraph).blocks.length > 1);
assert.equal(format(longParagraph).blocks.map(x => x.text).join(""), longParagraph);
const unbracketed = "战略投资研究员（科技方向）全职上海综合类常规社招工作职责1、配合投资经理，研究行业趋势；2、参与项目挖掘，跟进项目分析、尽职调查；3、参与已投企业的投后工作。任职要求1、硕士及以上学历，理工科相关专业背景；2、有岗位相关经验，熟悉科技行业者优先；3、务实、勤奋，具备团队协作精神。加分项热爱游戏及二次元文化。面向对象常规社招投递简历相关岗位资深云&AI采购经理全职上海";
const recovered = format(unbracketed);
assert.deepEqual(recovered.blocks.filter(x => x.kind === "heading").map(x => x.text), ["工作职责", "任职要求", "加分项", "面向对象", "相关岗位"]);
assert.deepEqual(recovered.blocks.filter(x => x.kind === "list").map(x => x.items.length), [3, 3]);
const recoveredText = recovered.blocks.map(x => x.kind === "list" ? x.items.map(i => i.marker + i.text).join("") : x.text).join("");
assert.equal(recoveredText.replace(/\s/g, ""), unbracketed.replace(/\s/g, ""));
assert.equal(format("我们研究岗位职责与任职要求之间的关系，理解加分项设计。").blocks.length, 1);
console.log("招聘原文排版通过：连行网页、正文保全、中英文标题与列表、版本数字、空文本及未知内容。");
