/* ============================================================================
   IndexNow 的钥匙
   ----------------------------------------------------------------------------
   Bing、Yandex、Seznam、Naver 收这个协议：把地址列表 POST 给 api.indexnow.org，
   它们就来抓，不用注册任何账号。Bing Webmaster Tools 要 Microsoft 账号，而
   ChatGPT 的联网检索走的是 Bing 的索引，所以这条不用账号的路值得走通。
   Google 不收 IndexNow——它那边靠在 Search Console 提交 sitemap。

   钥匙本来就是公开的：协议要求把它明文放在站点根目录（`/<钥匙>.txt`，内容就是
   钥匙本身），抓取器拿它核对「提交这些地址的人确实控制这个域名」。所以它写在代码
   里不算泄密，也不该进 secrets。

   单独一个文件是因为两处要用：build-seo.mjs 负责把那个 txt 放进产物，
   ping-indexnow.mjs 负责提交，两边的钥匙必须是同一个。换钥匙只改这里，
   站上的文件名和提交时带的值会一起跟着变。
   ============================================================================ */

export const INDEXNOW_KEY = "a7dd91bd9f0925453cedeaeeb9950dbd";
export const SITE_HOST = "greenroom.ungetsu.net";
