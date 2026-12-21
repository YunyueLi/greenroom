#!/usr/bin/env node
/* 公司身份回归：每一个品牌别名都必须归到同一个规范雇主与同一个官方图标域名；
   同时守住一组容易误伤的近名。以后再出现「微信没有认成腾讯」，构建直接失败。 */

import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const viteEntry = pathToFileURL(join(ROOT, "app-v2/node_modules/vite/dist/node/index.js")).href;
const { createServer } = await import(viteEntry);
const server = await createServer({
  root: join(ROOT, "app-v2"),
  configFile: false,
  appType: "custom",
  logLevel: "error",
  /* 这个回归只需要 Vite 的 TS 转换。关掉 HTML 入口扫描，避免脚本关服务器时
     依赖优化器还在扫全站页面，把真实通过的结果淹没在过期请求噪音里。 */
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true },
});

let failed = 0;
let checked = 0;
const ok = (condition, message) => {
  checked++;
  if (condition) return;
  failed++;
  console.error(`  FAIL  ${message}`);
};

try {
  const identity = await server.ssrLoadModule("/src/lib/company-identity.ts");
  const domains = await server.ssrLoadModule("/src/lib/company-domains.ts");
  const logoManifest = await server.ssrLoadModule("/src/lib/logo-manifest.ts");
  const { canonicalCompanyName, domainOf, identifyCompany } = identity;
  const { PARENT_BY_NAME } = domains;
  const { BUNDLED_LOGOS } = logoManifest;

  const aliases = Object.entries(PARENT_BY_NAME);
  ok(aliases.length >= 100, `品牌归一清单异常变小：${aliases.length}`);
  for (const [alias, parent] of aliases) {
    const canonical = canonicalCompanyName(alias);
    const aliasDomain = domainOf(alias);
    const parentDomain = domainOf(parent);
    ok(canonical === parent, `${alias} 应归到 ${parent}，实际为 ${canonical}`);
    ok(!!parentDomain, `规范公司 ${parent} 没有图标域名`);
    ok(aliasDomain === parentDomain, `${alias} 与 ${parent} 图标域名不一致：${aliasDomain} / ${parentDomain}`);
  }

  // 每个已登记的中文主体都测名称结构组合，避免只给本次截图写特例测试。
  for (const alias of Object.keys(domains.BY_NAME).filter((name) => /^[㐀-鿿]+$/u.test(name))) {
    const expected = identifyCompany(alias);
    for (const variant of [`北京${alias}科技有限公司`, `${alias}（上海）有限公司`, `深圳市${alias}有限责任公司`, `浙江省杭州市${alias}科技有限公司`]) {
      const got = identifyCompany(variant);
      ok(got.domain === expected.domain, `${variant} 必须保留 ${alias} 的主体域名，实际 ${got.domain}`);
    }
  }

  const fixtures = [
    ["北京月之暗面科技有限公司", "月之暗面", "moonshot.cn"],
    ["北京市月之暗面科技有限公司", "月之暗面", "moonshot.cn"],
    ["月之暗面（北京）科技有限公司", "月之暗面", "moonshot.cn"],
    ["上海米哈游网络科技股份有限公司", "米哈游", "mihoyo.com"],
    ["杭州深度求索人工智能基础技术研究有限公司", "深度求索", "deepseek.com"],
    ["深圳市腾讯计算机系统有限公司", "腾讯", "tencent.com"],
    ["深圳市腾讯科技有限公司", "腾讯", "tencent.com"],
    ["Moonshot AI, Inc.", "Moonshot AI", "moonshot.cn"],
    ["Ｍｏｏｎｓｈｏｔ ＡＩ", "Moonshot AI", "moonshot.cn"],
    ["微信", "腾讯", "tencent.com"],
    ["WeChat", "Tencent", "tencent.com"],
    ["企业微信", "腾讯", "tencent.com"],
    ["微信事业群", "腾讯", "tencent.com"],
    ["腾讯云科技有限公司", "腾讯", "tencent.com"],
    ["抖音电商", "字节跳动", "bytedance.com"],
    ["TikTok Shop", "ByteDance", "bytedance.com"],
    ["阿里", "阿里巴巴", "alibaba.com"],
    ["阿里集团", "阿里巴巴", "alibaba.com"],
    ["阿里巴巴集团", "阿里巴巴", "alibaba.com"],
    ["杭州阿里集团有限公司", "阿里巴巴", "alibaba.com"],
    ["淘宝天猫", "阿里巴巴", "alibaba.com"],
    ["Alibaba Cloud", "Alibaba", "alibaba.com"],
    ["ChatGPT", "OpenAI", "openai.com"],
    ["Claude", "Anthropic", "anthropic.com"],
  ];
  for (const [source, expectedName, expectedDomain] of fixtures) {
    const got = identifyCompany(source);
    ok(got.name === expectedName, `${source} 规范名应为 ${expectedName}，实际为 ${got.name}`);
    ok(got.domain === expectedDomain, `${source} 域名应为 ${expectedDomain}，实际为 ${got.domain}`);
    ok(got.resolved === (source !== expectedName), `${source} 归一标记错误`);
  }
  ok(BUNDLED_LOGOS.has(domainOf("北京月之暗面科技有限公司")), "工商全称必须首帧命中月之暗面随包 Logo");
  for (const [source, expectedName, expectedDomain] of fixtures) {
    const once = identifyCompany(source);
    const twice = identifyCompany(once.name);
    ok(twice.name === expectedName && twice.domain === expectedDomain, `${source} 重复归一必须稳定`);
  }
  for (const host of ["mokahr.com", "feishu.cn", "greenhouse.io", "zhiye.com"]) {
    ok(domainOf("未知雇主", `https://jobs.${host}/job/1`) === "", `${host} 不能作为雇主 Logo`);
    ok(domainOf("北京月之暗面科技有限公司", `https://jobs.${host}/job/1`) === "moonshot.cn", "平台链接不能干扰名称识别");
  }
  ok(BUNDLED_LOGOS.has(domainOf("微信")), "微信必须首帧命中随包腾讯 Logo");

  const { bundledLogo, logoUrls } = await server.ssrLoadModule("/src/lib/company-logo.ts");
  const { bundledSiteIcon } = await server.ssrLoadModule("/src/lib/site-icon.ts");
  const jdLogo = bundledLogo(domainOf("京东"));
  ok(/^\/logos\/jd\.com\.svg\?v=[a-f0-9]{12}$/.test(jdLogo), "京东必须使用审核后的矢量图及内容版本");
  ok(bundledSiteIcon("careers.jd.com") === jdLogo, "正文链接和公司卡片必须共用京东矢量图");
  ok(bundledSiteIcon("leetcode.cn") === bundledLogo("leetcode.cn"), "站点清单必须支持矢量素材");
  ok(bundledLogo("gf.com.cn") === "", "旧灰色占位图不能继续展示");
  ok(bundledLogo("unknown.example") === "" && bundledLogo("toString") === "", "无审核素材必须使用既有中性图标");
  ok(logoUrls("jd.com").length === 0, "不得恢复第三方运行时取图");

  /* 官方招聘域名可以补足业务群简称；招聘平台域名绝不能冒充公司。 */
  ok(
    canonicalCompanyName("WXG", "https://careers.tencent.com/job/123") === "Tencent",
    "腾讯官方招聘域名应把 WXG 归到 Tencent"
  );
  ok(
    domainOf("Acme", "https://boards.greenhouse.io/acme/jobs/1") === "",
    "Greenhouse 不能被当成 Acme 的公司域名"
  );

  for (const source of ["月之暗面X", "StripeX", "京东方", "北京月之暗面咨询有限公司"]) {
    ok(domainOf(source) === "", `${source} 不能靠前缀猜出另一家公司的 Logo`);
  }

  /* 近名与独立招聘主体：宁可走未知兜底，也不能错认母公司。 */
  const negatives = [
    ["北京月之暗面咨询有限公司", "北京月之暗面咨询有限公司"],
    ["月之暗面研究院", "月之暗面研究院"],
    ["月之暗面X", "月之暗面X"],
    ["StripeX", "StripeX"],
    ["京东方", "京东方"],
    ["Apollo", "Apollo"],
    ["GitHub", "GitHub"],
    ["LinkedIn", "LinkedIn"],
    ["Slack", "Slack"],
    ["蚂蚁集团", "蚂蚁集团"],
    ["腾讯音乐", "腾讯音乐", "https://careers.tencent.com/job/1"],
    ["网易云音乐", "网易云音乐", "https://music.163.com/job/1"],
    ["有道", "有道"],
    ["京东物流", "京东物流", "https://zhaopin.jd.com/job/1"],
    ["京东健康", "京东健康", "https://zhaopin.jd.com/job/2"],
    ["DeepSeek", "DeepSeek"],
  ];
  for (const [source, expected, url] of negatives) {
    ok(canonicalCompanyName(source, url) === expected, `${source} 不应被错误折叠`);
  }
} finally {
  await server.close();
}

// 使用真实数据入口验证已保存机会与云端恢复，不改变机会 ID、岗位或来源原文。
const require_ = createRequire(join(ROOT, "app-v2/package.json"));
const built = require_("esbuild").buildSync({
  entryPoints: [join(ROOT, "app-v2/src/data/store.ts")], bundle: true,
  format: "esm", write: false, platform: "browser", logLevel: "silent",
});
const original = { id: "moonshot-existing", company: "北京月之暗面科技有限公司",
  role: "Vertical Domain Owner, Kimi Agent", stage: "matched", url: "https://app.mokahr.com/job/1" };
const aliRows = ["阿里", "阿里集团", "阿里巴巴"].map((company, i) => ({
  id: `ali-existing-${i}`, company, role: `独立岗位 ${i}`, stage: "matched",
  url: `https://talent-holding.alibaba.com/off-campus/position-detail?positionId=fixture-${i}`,
  jd: `合成岗位原文 ${i}`, updatedAt: "2026-09-16T00:00:00Z",
}));
const saved = { v: 2, stories: [], bullets: {}, opportunities: [original, ...aliRows] };
const memory = new Map([["gr_workspace", JSON.stringify(saved)]]);
globalThis.localStorage = { getItem: (key) => memory.get(key) ?? null,
  setItem: (key, value) => memory.set(key, String(value)), removeItem: (key) => memory.delete(key) };
globalThis.window = { addEventListener() {} };
const store = await import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].text).toString("base64"));
const checkSaved = (label) => {
  const row = store.getWorkspace().opportunities.find((o) => o.id === original.id);
  ok(row?.company === "月之暗面", `${label}：工商全称归一`);
  ok(row?.companySourceName === original.company, `${label}：保留原名`);
  ok(row?.role === original.role && row?.url === original.url, `${label}：保留岗位与来源`);
  const restored = store.getWorkspace().opportunities.filter(o => o.id.startsWith("ali-existing-"));
  ok(restored.length === 3 && restored.every(o => o.company === "阿里巴巴"), `${label}：同一公司统一名称，但三个岗位各自保留`);
  for (const source of aliRows) {
    const got = restored.find(o => o.id === source.id);
    ok(got?.role === source.role && got?.url === source.url && got?.jd === source.jd && got?.updatedAt === source.updatedAt,
      `${label}：名称归一不改变岗位内容、链接、ID 或修改时间`);
    ok(got?.companySourceName === (source.company === "阿里巴巴" ? undefined : source.company), `${label}：保留真实来源名称`);
  }
};
checkSaved("本地旧存档");
store.replaceWorkspace(saved);
checkSaved("云端恢复");
store.replaceWorkspace(store.getWorkspace());
checkSaved("重复恢复");
store.flushSave();

if (failed) {
  console.error(`\n公司身份回归失败：${failed} 项`);
  process.exit(1);
}
console.log(`公司身份回归通过：${checked} 项断言`);
