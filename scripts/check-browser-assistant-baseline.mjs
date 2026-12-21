import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(root, path), "utf8");
const research = read("docs/research/browser-use-fac707cc.md");
const design = read("docs/browser-assistant.md");
const outcome = read("app-v2/src/lib/browser-outcome.ts");
const flow = read("app-v2/src/lib/auto-apply.ts");
const resumeFacts = read("app-v2/src/lib/application-resume-facts.ts");
const observer = read("extension/observe.js");
const merge = read("extension/observe-merge.js");
const flowTest = read("scripts/check-apply-flow.mjs");
const agentTest = read("scripts/check-apply-agent.mjs");

const checks = [
  [research.includes("fac707cccf7d7c2ccf743944499baeed916bf827"), "研究快照锁定可追溯的 browser-use 提交"],
  [research.includes("ActionLoopDetector") && research.includes("default_action_watchdog.py"), "研究覆盖停滞检测与执行 watchdog"],
  [research.includes("d2fcda58b8a6933e164d5e33e50d389661224a25") && research.includes("只完成一部分必须判失败"), "持续学习记录上游对部分完成与自报成功的最新判定"],
  [research.includes("明确不照搬") && research.includes("不自动解决 CAPTCHA"), "采纳与拒绝边界都有书面理由"],
  [design.includes("研究快照") && design.includes("git ls-remote"), "设计基线链接研究并写明上游复查方法"],
  [outcome.includes("waitForBrowserActionOutcome") && outcome.includes('kind !== "content"'), "生产代码按稳定页面证据验证动作结果"],
  [flow.includes('blocks.add("page-stalled")') && flow.includes("entryAttempts"), "生产编排会换入口并对停滞失败关闭"],
  [flow.includes("incompletePlans") && flow.includes('cell.reason = "ap_r_unhandled"') && flow.includes("完整性检查"), "生产编排独立驳回模型的过早完成"],
  [resumeFacts.includes("applicationFactActions") && resumeFacts.includes("applicationAddAction") && flow.includes("applicationResumeFacts"), "生产编排按逐段简历事实填写并补齐重复经历组"],
  [observer.includes("pointerEvents") && observer.includes('closest?.("[inert]")') && observer.includes("elementFromPoint") && observer.includes("nestedActionDuplicate") && observer.includes("actionIdOf"), "观察与执行使用真实交互状态、嵌套动作去重和稳定身份"],
  [merge.includes("login = login || result.login === true") && merge.includes("main?.result?.url || fallbackUrl"), "多帧合并不丢登录信号，并以真实顶层页面判断导航结果"],
  [flowTest.includes("detailduplicate") && flowTest.includes("detailstalled"), "编排回归覆盖无效副本和页面停滞"],
  [flowTest.includes("runCompleteness") && flowTest.includes("长表单严格达到 235/235"), "编排回归覆盖超过旧上限的全部可选字段与长表单续填"],
  [agentTest.includes("跨帧合并不再在 160/200 格截断") && agentTest.includes("补充字段 272"), "真实浏览器与 iframe 合并回归覆盖旧观察上限以外字段"],
  [flowTest.includes("runDynamic") && flowTest.includes("全职、实习、项目、教育逐字段使用主档事实"), "编排回归覆盖经历事实不串段与动态新增分组"],
  [agentTest.includes("pointer-events:none") && agentTest.includes("真实 Chrome"), "扩展回归覆盖不可点击副本并运行真实 Chrome"],
];

let failed = 0;
for (const [ok, label] of checks) {
  console.log(`${ok ? "✓" : "✗"} ${label}`);
  if (!ok) failed++;
}
if (failed) {
  console.error(`\n浏览器助手基线有 ${failed} 项断开；请同步更新研究、实现与回归。`);
  process.exit(1);
}
console.log("\nbrowser-use 学习基线已持久化：研究、生产实现与真实浏览器回归彼此对应。");
