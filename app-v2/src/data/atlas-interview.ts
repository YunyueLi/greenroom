import type { AtlasInterview, AtlasRole } from "./atlas";
import { IV_PART1 } from "./iv-part1";
import { IV_PART2 } from "./iv-part2";
import { IV_PART3 } from "./iv-part3";
import { IV_PART4 } from "./iv-part4";
import { IV_PART5 } from "./iv-part5";
import { IV_PART6 } from "./iv-part6";
import { IV_PART7 } from "./iv-part7";
import { IV_PART8 } from "./iv-part8";

/* ============================================================================
   Interview intel for the EXISTING industries' occupation nodes, keyed by role
   id (184 seats across 14 industries). Written seat-by-seat, grounded in how
   each role is actually screened. New industries embed `interview` inline; these
   resolve through this map. No dot-strings.
   ============================================================================ */

export const ATLAS_INTERVIEW: Record<string, AtlasInterview> = {
  ...IV_PART1, // manufacturing / healthcare / investment
  ...IV_PART2, // gamedev / aiInfra / ecommerce
  ...IV_PART3, // consulting / biopharma / education
  ...IV_PART4, // film / semiconductor / saas
  ...IV_PART5, // agency / cloud
  /* 2026.07.31 覆盖度审计补的八张图：这几张原来席位一条情报都没有，而互联网那张是
     跨行业职能岗共用的总览图，缺它等于客服、审核、行政、企业信息化这批岗位在作战室
     里拿不到任何考察点。 */
  ...IV_PART6, // internet / social / locallife
  ...IV_PART7, // newretail / bigdata / iot
  ...IV_PART8, // finance / infosec
};

/** Inline intel wins; otherwise fall back to the id-keyed map. */
export function roleInterview(role: AtlasRole): AtlasInterview | undefined {
  return role.interview ?? ATLAS_INTERVIEW[role.id];
}
