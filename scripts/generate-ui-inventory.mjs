#!/usr/bin/env node
/** Keep the development catalogue accountable to the actual exported React surfaces. */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "../app-v2/node_modules/typescript/lib/typescript.js";
const root = fileURLToPath(new URL("../", import.meta.url));
const dir = path.join(root, "app-v2/src/components");
async function walk(folder) {
  const files = await fs.readdir(folder, { withFileTypes: true });
  return (
    await Promise.all(
      files.map((item) =>
        item.isDirectory()
          ? walk(path.join(folder, item.name))
          : item.name.endsWith(".tsx")
            ? [path.join(folder, item.name)]
            : [],
      ),
    )
  ).flat();
}
const inventory = [];
for (const file of (await walk(dir)).sort()) {
  const source = ts.createSourceFile(
    file,
    await fs.readFile(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const names = [];
  for (const node of source.statements) {
    if (!node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)) continue;
    if (
      (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) &&
      node.name &&
      /^[A-Z][a-z]/.test(node.name.text)
    )
      names.push(node.name.text);
    if (ts.isVariableStatement(node))
      for (const declaration of node.declarationList.declarations) {
        if (
          !ts.isIdentifier(declaration.name) ||
          !/^[A-Z][a-z]/.test(declaration.name.text) ||
          !declaration.initializer
        )
          continue;
        if (
          ts.isCallExpression(declaration.initializer) ||
          ts.isArrowFunction(declaration.initializer) ||
          declaration.name.text === "TooltipProvider"
        )
          names.push(declaration.name.text);
      }
  }
  if (names.length)
    inventory.push({
      source: `components/${path.relative(dir, file).split(path.sep).join("/")}`,
      exports: names,
    });
}
const output = path.join(root, "app-v2/src/dev/catalog/inventory.generated.json");
const content = JSON.stringify(inventory, null, 2) + "\n";
if (process.argv.includes("--check")) {
  if ((await fs.readFile(output, "utf8")) !== content)
    throw new Error(
      "组件源码索引过期。运行 node scripts/generate-ui-inventory.mjs，并为新增入口补充预览或明确的运行边界。",
    );
  console.log(
    `组件源码索引通过：${inventory.length} 个文件，${inventory.reduce((sum, item) => sum + item.exports.length, 0)} 个导出。`,
  );
} else {
  await fs.writeFile(output, content);
  console.log(`已生成组件源码索引：${inventory.length} 个文件。`);
}
