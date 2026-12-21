/* ============================================================================
   公司图标
   ----------------------------------------------------------------------------
   原来全站只有首字母色块。一屏十几家公司全是同一种色块加两个字，看着就不像一个
   真在跑的产品——用户看这一眼就已经不想用了。

   一律先把公司认成一个域名，再按域名取图。域名从三处来，按可靠度排：

   1. 这条机会的招聘页地址（careers.tencent.com → tencent.com）。搜回来的岗位
      都带着地址，这条覆盖最广也最准。
   2. company-domains.ts 那张对照表，收的是高频公司的各种叫法。
   3. 公司名本身像个域名时直接用。

   拿到域名后只查随包资产（public/logos/<domain>.*）。运行时不得向 Google、icon.horse、
   DuckDuckGo 或公司官网请求图标：这些请求会把用户关注的公司域名、IP 与访问时间泄露给
   第三方。随包没有的长尾公司统一回落本地组织标，不伪造品牌资产。
   ============================================================================ */

/* 身份归一与取图拆开：这里负责图片质量，品牌／母公司关系只在 company-identity.ts
   维护，避免列表、搜岗和图标各自认出不同的公司。继续 re-export，旧调用方不用改。 */
import { domainOf } from "./company-identity";
export { domainOf } from "./company-identity";
import { BUNDLED_LOGO_PATHS } from "./logo-manifest";

/** 仅展示逐张审核且绑定内容指纹的素材；未达标时由现有组件显示本地组织标。 */
export function bundledLogo(domain: string): string {
  return Object.hasOwn(BUNDLED_LOGO_PATHS, domain) ? BUNDLED_LOGO_PATHS[domain] : "";
}

/** 兼容旧调用方；运行时不再生成任何远程图标地址。 */
export function logoUrls(domain: string): string[] {
  void domain;
  return [];
}
const CACHE_KEY = "gr_logo_pick";

/**
 * 退出登录时清掉（lib/auth.ts 的 logOut）。
 * 这份缓存的键是域名，连起来就是「他在跟进哪些公司」——那是他的事，不该留在这台
 * 机器上给下一个人看。原来它在 sessionStorage 里，关掉标签页就没了；改成持久保存
 * 之后必须自己清。
 */
export function clearLogoCache(): void {
  try {
    localStorage.removeItem(CACHE_KEY);
  } catch {
    /* 无痕/配额异常：内存里那份已经清了 */
  }
}

/** 兼容旧调用方；只返回随包资产，绝不发起网络请求。 */
export function bestLogo(domain: string, onBetter?: (url: string) => void): Promise<string> {
  const local = bundledLogo(domain);
  if (local) onBetter?.(local);
  return Promise.resolve(local);
}
