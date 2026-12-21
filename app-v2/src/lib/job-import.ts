/** 对话和新建机会共用的岗位导入：公开招聘接口优先，动态页面由本机扩展读取。 */

import { fetchJobByUrl, type FetchedJob } from "./job-sources";
import { extReadTab, extReadUrls, extTabs, hasExt, extHello, extensionVersionAtLeast, ExtError, type ExtPage } from "./ext";
import { jobPostingText } from "./job-text";
import { normalizeHttpUrl } from "./linkify";

export { findImportedOpportunity } from "./job-import-identity";

/** query 和 hash 都可能标识岗位，不能把同一招聘站点的不同岗位当作同一页。 */
function samePage(reference: string, candidate: string): boolean {
  return normalizeHttpUrl(reference) === normalizeHttpUrl(candidate);
}

export class JobReadError extends Error {
  constructor(public readonly reason: "extension_missing" | "extension_outdated" | "incomplete" | "failed") {
    super(reason);
    this.name = "JobReadError";
  }
}

export function jobReadErrorMessage(error: unknown, t: (key: string) => string): string | null {
  if (error instanceof JobReadError) return t(`job_read_${error.reason}`);
  if (error instanceof ExtError) return t(error.kind === "need-permission" ? "job_read_permission" : "job_read_failed");
  return null;
}

function fromRenderedPage(page: ExtPage | undefined, url: string): FetchedJob | null {
  if (!page || page.error) throw new JobReadError("failed");
  if (page.contentVersion !== 1) throw new JobReadError("extension_outdated");
  if (page.truncated || !page.settled) throw new JobReadError("incomplete");
  const jd = jobPostingText(page.text);
  // 页面跳转只作为读取过程，保存用户提交的完整岗位身份。
  return jd ? { company: "", role: "", location: "", jd, url } : null;
}

/** 读取完整正文之后才允许上层创建机会；读取过程不消耗云端浏览器。 */
export async function readJobPostingUrl(rawUrl: string, signal?: AbortSignal): Promise<FetchedJob | null> {
  const url = normalizeHttpUrl(rawUrl.trim().replace(/[，。；！？、]+$/u, ""));
  if (!url) return null;
  signal?.throwIfAborted();
  const fetched = await fetchJobByUrl(url, signal);
  signal?.throwIfAborted();
  if (fetched && fetched.jd.trim().length >= 40) return { ...fetched, jd: fetched.jd.trim(), url };
  if (!hasExt()) throw new JobReadError("extension_missing");
  const extension = await extHello();
  signal?.throwIfAborted();
  if (!extensionVersionAtLeast(extension.version, "0.12.11")) throw new JobReadError("extension_outdated");

  // 扩展故障和授权错误向上传递，不能伪装成岗位没有正文或反复开页。
  const tabs = await extTabs();
  signal?.throwIfAborted();
  const open = tabs.find((tab) => samePage(url, tab.url));
  const page = open ? await extReadTab(open.id) : (await extReadUrls([url]))[0];
  signal?.throwIfAborted();
  return fromRenderedPage(page, url);
}
