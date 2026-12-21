/* ============================================================================
   随包站点图标的清单
   ----------------------------------------------------------------------------
   和 company-domains.ts 是两件事，别合并：那张表回答「这家**公司**的域名是什么」，
   所以它有意把 greenhouse.io、BOSS 直聘、领英排除在外（见 company-logo.ts 的
   NOT_A_COMPANY）——把 Greenhouse 的图标画在公司那一列，人会以为这家公司叫
   Greenhouse。

   这份清单回答的是「这个**站点**长什么样」。用户贴进来的链接十有八九落在招聘站、
   招聘系统、代码托管和内容站上，那里恰恰需要显示这些站点自己的图标。同一批域名，
   两种语义，两张表。

   收进来的门槛：这个产品的链接真会落在上面。图标由 scripts/fetch-logos.mjs 随包
   抓好（public/logos/<domain>.png），打开就有、不联网也有、导出成图片时也在——
   跨域图片进不了 html-to-image 的 foreignObject，随包这条路是唯一能同时满足这几件
   事的。清单以外的长尾走运行时那条路（site-icon.ts）。
   ============================================================================ */

export const SITE_DOMAINS: string[] = [
  /* ---- 中文招聘 ---- */
  "zhipin.com", "liepin.com", "lagou.com", "zhaopin.com", "51job.com", "maimai.cn",
  "nowcoder.com", "shixiseng.com", "jobcn.com", "dajie.com", "chinahr.com",
  /* ---- 海外招聘与聚合 ---- */
  "indeed.com", "glassdoor.com", "ziprecruiter.com", "monster.com", "wellfound.com",
  "ycombinator.com", "weworkremotely.com", "remoteok.com", "remotive.com", "jobicy.com",
  "themuse.com", "arbeitnow.com", "levels.fyi", "teamblind.com", "otta.com",
  /* ---- 招聘系统（ATS）。岗位地址多数落在这里 ---- */
  "greenhouse.io", "lever.co", "ashbyhq.com", "smartrecruiters.com", "workable.com",
  "recruitee.com", "workday.com", "myworkdayjobs.com", "taleo.net", "icims.com",
  "jobvite.com", "bamboohr.com", "breezy.hr", "personio.de", "teamtailor.com", "rippling.com",
  /* ---- 代码与作品集 ---- */
  "github.com", "gitlab.com", "bitbucket.org", "gitee.com", "huggingface.co", "kaggle.com",
  "codepen.io", "dribbble.com", "behance.net", "figma.com", "notion.so", "medium.com",
  "substack.com", "dev.to", "stackoverflow.com",
  /* ---- 中文内容与社区 ---- */
  "zhihu.com", "xiaohongshu.com", "bilibili.com", "juejin.cn", "csdn.net", "jianshu.com",
  "segmentfault.com", "cnblogs.com", "yuque.com", "douban.com", "sspai.com", "36kr.com",
  "infoq.cn", "weixin.qq.com",
  /* ---- 文档与协作 ---- */
  "larksuite.com", "wps.cn", "canva.com", "miro.com", "google.com", "microsoft.com",
  /* ---- 刷题与备考 ---- */
  "leetcode.com", "leetcode.cn", "hackerrank.com", "codeforces.com",
  /* ---- 常被引用的其它站 ---- */
  "x.com", "twitter.com", "youtube.com", "wikipedia.org", "arxiv.org", "bing.com",
  "openai.com", "anthropic.com", "claude.ai", "moonshot.cn", "zhipuai.cn",
];
