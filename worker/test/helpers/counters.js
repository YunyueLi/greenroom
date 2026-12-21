// 出站调用计数。读的是宿主进程里那份（见 outbound.mjs），通过 TEST_UPSTREAM
// 服务绑定拿回来。
//
// 用它而不是「响应里没有 choices」：后者可能因为别的原因成立，证不了门禁发生在
// 外呼之前。
import { env } from "cloudflare:test";

/** 清零。放在每条要断言计数的测试开头。 */
export async function resetCounters() {
  await env.TEST_UPSTREAM.fetch("https://test-upstream/reset");
}

/** 读回 { modelCalls, providerStatusCalls, jwksCalls, paymentProviderCalls, asrCalls, jobPageCalls, unknownCalls, log }。 */
export async function counters() {
  const r = await env.TEST_UPSTREAM.fetch("https://test-upstream/");
  return await r.json();
}
