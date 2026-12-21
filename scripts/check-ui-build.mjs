#!/usr/bin/env node
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm, access, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "../app-v2/node_modules/vite/dist/node/index.js";
import { devExamplesBoundary } from "./lib/dev-examples.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
if (process.argv.includes("--artifact")) {
  await access(join(root, "app-v2/dist/.vite/manifest.json"));
  const forbidden = join(root, "app-v2/dist/ui.html");
  try {
    await access(forbidden);
    throw new Error("开发组件示例被复制到了生产产物。");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  console.log("开发示例产物边界通过。");
} else {
  const fixture = await realpath(await mkdtemp(join(tmpdir(), "greenroom-ui-boundary-")));
  try {
    await mkdir(join(fixture, "src/dev"), { recursive: true });
    await writeFile(join(fixture, "index.html"), '<script type="module" src="/src/main.js"></script>');
    await writeFile(join(fixture, "src/dev/example.js"), 'export const label = "fictional-example";');
    const compile = () => build({
      root: fixture,
      configFile: false,
      logLevel: "silent",
      plugins: [devExamplesBoundary(fixture)],
      build: { write: false, minify: false },
    });
    await writeFile(join(fixture, "src/main.js"), 'document.title = "product";');
    await compile();
    await writeFile(join(fixture, "src/main.js"), 'import { label } from "./dev/example.js"; document.title = label;');
    await assert.rejects(compile, /生产入口引用了开发组件示例/);
    console.log("开发示例构建边界通过：正常构建成功，产品引用示例时拒绝构建。");
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
}
