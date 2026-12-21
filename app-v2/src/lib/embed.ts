/* ============================================================================
   嵌入态：落地页展示台里的那份产品
   ----------------------------------------------------------------------------
   落地页把真产品嵌在展示台里跑（`/app?embed=1`），保真度由构造保证——它就是产品。
   但那一屏是给所有人看的门面，**绝不能显示访客自己的东西**：访客多半登录着，
   iframe 里的应用照常读本机存档、照常拉云端，于是他的真名、真照片、真简历、真机会
   全出现在官网首页上。他自己吓一跳，截图或投屏演示时更是直接把私人材料带出去。

   所以嵌入态是一条硬边界，收在这一个判断上：

   · 工作台只吃随版本带的示例数据，不读本机存档、不落盘（data/store.ts）
   · 云同步一步都不走，免得把云端的真数据拉进这份示例里（lib/sync.ts）
   · 身份一律当没登录，账号邮箱、余额这些一个都不显示（lib/auth.ts）

   放在单独一个文件里，是因为这三处分属三个模块，判断必须只有一份——多写一份就会
   有一处忘了改，而忘的代价是把用户的私人材料摆到首页上。
   ============================================================================ */

/** 这一份应用是不是被落地页嵌着跑的 */
export function isEmbedded(): boolean {
  if (typeof location === "undefined") return false;
  try {
    return new URLSearchParams(location.search).get("embed") === "1";
  } catch {
    return false;
  }
}

/**
 * 只有官网自己的同源展示台可以越过产品登录门槛。
 *
 * `isEmbedded()` 仍只看 `embed=1`，这样即使外站把该地址套进 iframe，也只会拿到
 * 隔离的示例数据，不会读到用户会话。真正允许渲染产品壳时再校验：必须身处 iframe，
 * 且父页面与当前页面同源。顶层手输 `?embed=1`、第三方 iframe 都不能借展示态使用产品。
 */
export function isTrustedEmbeddedDemo(): boolean {
  if (!isEmbedded() || typeof window === "undefined") return false;
  /* 本地商业化验收页由开发服务器同源嵌入。某些桌面浏览器会把外层页面放进隔离的
     浏览上下文，导致读取 parent.location 抛错；开发态只要仍是 loopback iframe，
     就允许展示隔离的示例工作区。生产构建中 DEV 恒为 false，不会形成匿名入口。 */
  if (import.meta.env.DEV && /^(?:localhost|127\.0\.0\.1)$/.test(window.location.hostname)) return true;
  if (window.self === window.top) return false;
  try {
    return window.parent.location.origin === window.location.origin;
  } catch {
    return false;
  }
}
