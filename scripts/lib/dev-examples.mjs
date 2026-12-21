import { resolve, sep } from "node:path";

// 开发示例使用生产组件，但产品入口不得反向依赖示例或虚构状态。
export function devExamplesBoundary(root) {
  const devRoot = resolve(root, "src/dev").split(sep).join("/") + "/";
  return {
    name: "greenroom-dev-examples-boundary",
    apply: "build",
    generateBundle(_options, bundle) {
      for (const output of Object.values(bundle)) {
        if (output.fileName === "ui.html") this.error("开发组件示例 ui.html 不得进入生产产物。");
        if (output.type !== "chunk") continue;
        for (const id of Object.keys(output.modules)) {
          if (id.split(sep).join("/").startsWith(devRoot)) {
            this.error(`生产入口引用了开发组件示例：${id}`);
          }
        }
      }
    },
  };
}
