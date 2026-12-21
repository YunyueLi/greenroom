import { creditsNow, type Credits } from "./credits";

/**
 * 只有服务端明确返回仍有效的付费权益，才允许生成无品牌成品。
 * `null` 既可能是请求尚未完成，也可能是服务不可用；两种情况都必须失败关闭，避免
 * 页面加载的一瞬间或断网时短暂暴露无水印导出。
 */
export function hasCleanResumeArtifacts(credits: Credits | null, now = Date.now()): boolean {
  if (!credits || credits.tier === "free") return false;
  if (credits.tier === "unlimited") return true;
  const entitlement = credits.entitlement;
  if (!entitlement) return false;
  if (!entitlement.expires) return true;
  const expires = Date.parse(entitlement.expires);
  return Number.isFinite(expires) && expires > now;
}

/** 非 React 导出链路（自动投递、助手工具）使用同一条权限规则。 */
export function resumeArtifactsNeedWatermark(): boolean {
  return !hasCleanResumeArtifacts(creditsNow());
}
