/* ============================================================================
   招聘页正文回退
   ----------------------------------------------------------------------------
   公网抓取读不到 Moka 这类动态页面时，用户浏览器里已经渲染出来的正文才是可靠来源。
   这一层只在机会缺少原文时启用；已有原文一字不碰，也不把登录页或导航页误存成 JD。
   ============================================================================ */

import type { Opportunity } from "../data/types";
import { getWorkspace, updateOpportunity } from "../data/store";
import { hasExt } from "./ext";
import { readJobPostingUrl } from "./job-import";

export { jobPostingText } from "./job-text";

const live = new Map<string, Promise<string | null>>();

function httpUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

export function canHydrateOpportunityJd(o: Opportunity): boolean {
  return !o.sample && !o.jd.trim() && httpUrl(o.url ?? "") && hasExt();
}

/**
 * 用浏览器助手后台读取原页并写回机会。同一机会同一地址同时只跑一次，避免 React
 * StrictMode 或多个页签组件把同一个招聘页打开两遍。
 */
export function hydrateOpportunityJd(o: Opportunity): Promise<string | null> {
  if (!canHydrateOpportunityJd(o)) return Promise.resolve(null);
  const url = o.url ?? "";
  const key = `${o.id}|${url}`;
  const existing = live.get(key);
  if (existing) return existing;
  const original = getWorkspace().opportunities.find((item) => item.id === o.id);
  const task = readJobPostingUrl(url)
    .then((page) => {
      const current = getWorkspace().opportunities.find((item) => item.id === o.id);
      if (!page?.jd || !current || current !== original || current.jd.trim() || current.url !== url) return null;
      updateOpportunity(o.id, { jd: page.jd });
      return page.jd;
    })
    .finally(() => live.delete(key));
  live.set(key, task);
  return task;
}
