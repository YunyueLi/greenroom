import { normalizeHttpUrl } from "./linkify";
import type { Opportunity } from "../data/types";

function importedIdentity(value: string): string {
  return value.toLowerCase().replace(/[\s·・･‧∙•\-–—_/|、,，()[\]【】]/g, "");
}

function compatibleCompany(saved: string, fetched: string): boolean {
  const a = importedIdentity(saved);
  const b = importedIdentity(fetched);
  return !!a && !!b && (a === b || a.includes(b) || b.includes(a));
}

/**
 * URL 导入的身份只能来自页面事实，不能来自链接旁边一行可能已过期的用户文案。
 * 先按完整 URL（含 hash）找；URL 是新的时，再用读取后的公司与岗位做唯一匹配。
 * 多条同名时宁可新建，也不替用户猜中其中一条并覆盖。
 */
export function findImportedOpportunity(
  opportunities: readonly Opportunity[],
  fetched: { company: string; role: string; url: string },
): Opportunity | undefined {
  const candidates = opportunities.filter((item) => !item.sample);
  const url = normalizeHttpUrl(fetched.url);
  if (url) {
    const byUrl = candidates.filter((item) => normalizeHttpUrl(item.url || "") === url);
    if (byUrl.length) return byUrl[0];
  }

  const role = importedIdentity(fetched.role);
  if (!role) return undefined;
  const byIdentity = candidates.filter(
    (item) => importedIdentity(item.role) === role && compatibleCompany(item.company, fetched.company),
  );
  return byIdentity.length === 1 ? byIdentity[0] : undefined;
}

