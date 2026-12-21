/**
 * 配置异常的对外形状。
 *
 * 只报缺哪一项的**名字**，不报值，也不报值的片段——readiness 是公开端点，
 * 泄露密钥内容等于把问题换个方向放大。
 */

/**
 * 配置门禁没过时的响应体。
 *
 * 只说「哪一项能力不可用」，不列缺哪些配置键，也不报形态——那些是内部部署状态，
 * 业务接口的错误响应没有理由让调用方拿到。要看细节走
 * /admin/diagnostics/config，要管理员身份。
 */
export function configErrorBody(requestId) {
  return {
    error: "service-unconfigured",
    message: "服务端配置不完整，暂时无法提供该功能。",
    requestId: requestId || null,
  };
}

/** 单个能力没开或凭据不全时的响应体。 */
export function featureErrorBody(requestId) {
  return {
    error: "feature-unavailable",
    message: "该功能在当前部署上没有开启。",
    requestId: requestId || null,
  };
}
