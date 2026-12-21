#!/usr/bin/env node
/*
 * 对话助手的写工具必须统一经过执行器提供的同步提交闸门。这个检查直接读取 TypeScript
 * 语法树：逐个枚举注册为写入的 Tool，并核对每个已知业务写调用都处于 commit 回调内；
 * JobSpec 与文件导出这两类委托执行则必须把同一个 commit 显式传给下游。
 */
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const require_ = createRequire(join(ROOT, "app-v2", "package.json"));
const ts = require_("typescript");
const sourcePath = join(ROOT, "app-v2", "src", "lib", "agent-tools.ts");
const sourceText = readFileSync(sourcePath, "utf8");
const source = ts.createSourceFile(sourcePath, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);

const directWrites = new Set([
  "saveJobSearch",
  "saveJobSearchDraft",
  "jdSpec",
  "startImportedJob",
  "addOpportunity",
  "updateOpportunity",
  "removeOpportunity",
  "addRound",
  "startTailor",
  "setResumeTextIfCurrent",
  "setResumeText",
  "flushSave",
  "updateStory",
  "removeStory",
  "setProfile",
  "startPrep",
  "startParse",
  "downloadFile",
  "addStory",
  "ensureAutoApply",
  "startRun",
  "restoreOpportunityFields",
]);
const delegatedWrites = new Set(["runSpec", "downloadResumePdf", "downloadResumeDocx"]);
const failures = [];
const checked = [];

const propertyName = (node) => node && (ts.isIdentifier(node) || ts.isStringLiteral(node)) ? node.text : "";
const property = (object, name) => object.properties.find((item) =>
  (ts.isPropertyAssignment(item) || ts.isMethodDeclaration(item)) && propertyName(item.name) === name
);
const boolProperty = (object, name) => {
  const item = property(object, name);
  return !!item && ts.isPropertyAssignment(item) && item.initializer.kind === ts.SyntaxKind.TrueKeyword;
};
const stringProperty = (object, name, value) => {
  const item = property(object, name);
  return !!item && ts.isPropertyAssignment(item) && ts.isStringLiteral(item.initializer) && item.initializer.text === value;
};
const callName = (call) => {
  if (ts.isIdentifier(call.expression)) return call.expression.text;
  if (ts.isPropertyAccessExpression(call.expression)) return call.expression.name.text;
  return "";
};
const isCommitCall = (node) => ts.isCallExpression(node) && callName(node) === "commit";
const nestedInCommit = (node, boundary) => {
  for (let parent = node.parent; parent && parent !== boundary; parent = parent.parent) {
    if (isCommitCall(parent)) return true;
  }
  return false;
};
const passesCommit = (call) => call.arguments.some((argument) => {
  if (ts.isIdentifier(argument) && argument.text === "commit") return true;
  return argument.getText(source).includes("commit(");
});

for (const statement of source.statements) {
  if (!ts.isVariableStatement(statement)) continue;
  for (const declaration of statement.declarationList.declarations) {
    if (!declaration.type || declaration.type.getText(source) !== "Tool" || !declaration.initializer
        || !ts.isObjectLiteralExpression(declaration.initializer)) continue;
    const object = declaration.initializer;
    const declaredWrite = boolProperty(object, "writes") || stringProperty(object, "effect", "write");
    const name = ts.isIdentifier(declaration.name) ? declaration.name.text : declaration.name.getText(source);
    const runProperty = property(object, "run");
    const run = runProperty && ts.isPropertyAssignment(runProperty) ? runProperty.initializer : runProperty;
    if (!run) {
      if (declaredWrite) failures.push(`${name}: 缺少 run 实现`);
      continue;
    }
    const runText = run.getText(source);
    let hasWriteSite = false;
    let hasDirectWriteSite = false;

    const visit = (node) => {
      if (ts.isCallExpression(node)) {
        const callee = callName(node);
        if (directWrites.has(callee)) {
          hasWriteSite = true;
          hasDirectWriteSite = true;
          if (!nestedInCommit(node, run)) {
            failures.push(`${name}: ${callee}() 未处于 commit 回调内（第 ${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1} 行）`);
          }
        }
        if (delegatedWrites.has(callee)) {
          hasWriteSite = true;
          if (!passesCommit(node)) {
            failures.push(`${name}: ${callee}() 未向下游传递 commit（第 ${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1} 行）`);
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(run);
    if (!declaredWrite && !hasWriteSite) continue;
    checked.push(name);
    if (hasDirectWriteSite && !declaredWrite) failures.push(`${name}: 存在业务写入却未声明为写工具`);
    if (!/\bcommit\b/.test(runText)) failures.push(`${name}: 写工具没有接入 commit 闸门`);
    if (declaredWrite && !/await (?:ctx\.)?prepareWrite\(\)/.test(runText)) {
      failures.push(`${name}: 写工具没有显式准备首个副作用`);
    }
  }
}

if (!checked.length) failures.push("没有找到任何写工具，检查器或源码结构已失效");
if (failures.length) {
  console.error("Agent 写入闸门检查失败：");
  failures.forEach((failure) => console.error(`  ✗ ${failure}`));
  process.exit(1);
}

console.log(`Agent 写入闸门检查通过：${checked.length} 个涉及写入或委托执行的工具均已正确声明并纳入统一提交闸门。`);
console.log(`  ${checked.join("、")}`);
