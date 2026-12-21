// 路由表与代码的静态一致性。
//
// **定位：开发期的完整性防线，不是运行时的 fail-closed。** 说清楚这一点很重要，
// 免得有人以为「未登记的路径在运行时会被拦住」——不会。`routeBlock` 对未登记路径
// 一律放行（路由自己会 404，门禁不替它编造答案），所以「新加一条路由忘了登记」
// 在运行时是一次静默绕过。这条测试是在合并之前把它逮住的那道网。
//
// **它抓得到什么**：`route === "字面量"` 形式的分支。这是本仓库当前全部命名路由的
// 写法，所以覆盖是完整的——它已经真的逮到过一次（`/api/vision`）。
//
// **它抓不到什么**：`switch`、路径常量、`startsWith`、正则和任何动态 matcher。
// 那几类现在一个都没有；哪天有人引入，这条测试不会红，而门禁也不会拦。所以引入
// 动态分发的同时必须把它登进下面的 DYNAMIC 清单，并给它自己的运行时测试。
//
// 现有的动态匹配路径列在 DYNAMIC 里：它们不走 ROUTES，各自在处理函数内部问能力。
import { describe, expect, it } from "vitest";
import { GATE_EXEMPT, ROUTES } from "../../src/config/schema.js";
import source from "../../src/index.js?raw";
import shareSource from "../../src/share/index.js?raw";

/** 代码里所有按全等匹配的路由。 */
function routesInCode(src) {
  return [...new Set([...src.matchAll(/route === "(\/[^"]*)"/g)].map((m) => m[1]))];
}

describe("路由表与代码对得上", () => {
  it("代码里的每条命名路由都登记过或显式豁免", () => {
    const inCode = routesInCode(source);
    expect(inCode.length).toBeGreaterThan(20); // 抓漏了的话这里先炸
    const unregistered = inCode.filter((r) => !(r in ROUTES) && !GATE_EXEMPT.has(r));
    expect(unregistered).toEqual([]);
  });

  it("ROUTES 里没有代码中已不存在的死登记", () => {
    const inCode = new Set(routesInCode(source));
    const dead = Object.keys(ROUTES).filter((r) => !inCode.has(r));
    expect(dead).toEqual([]);
  });

  /* 按正则或前缀匹配的路径。它们不是 `route === "..."` 分支，所以上面那条抓不到，
     也不走 ROUTES——各自在处理函数内部问能力：
       /s/<code>、/<code>       serveShare → shareReadBlock（platform + shareRead）
       /s/f/<id>.woff2          serveFont  → shareReadBlock（platform + shareRead）
     引入新的动态分发时往这里加一行，并给它自己的运行时测试。 */
  const DYNAMIC = [
    { name: "只读分享短链", pattern: /\^\\\/s\\\//, guard: "shareReadBlock" },
    { name: "分享字体分片", pattern: /woff2/, guard: "shareReadBlock" },
  ];

  it("动态匹配的路径各自在处理函数里问过能力", () => {
    // serveShare 与 serveFont 各有一句 shareReadBlock。少一句就说明有一条动态路径
    // 没有任何门禁——那是 route-registry 抓不到的那一类。
    const guards = `${source}\n${shareSource}`.match(/shareReadBlock\(/g) || [];
    expect(guards.length).toBeGreaterThanOrEqual(DYNAMIC.length);
  });

  it("每条登记的路由依赖的能力都真实存在", async () => {
    const { CAPABILITIES } = await import("../../src/config/schema.js");
    const unknown = [];
    for (const [path, spec] of Object.entries(ROUTES)) {
      for (const need of spec.needs || []) {
        if (!(need in CAPABILITIES)) unknown.push(`${path} → ${need}`);
      }
    }
    expect(unknown).toEqual([]);
  });
});
