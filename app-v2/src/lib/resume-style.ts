import type { SheetStyle } from "../data/types";

export type TitleFace = NonNullable<SheetStyle["titleFace"]>;
export type TitleEdge = NonNullable<SheetStyle["titleEdge"]>;

const LEGACY_TITLE: Record<string, [TitleFace, TitleEdge]> = {
  rule: ["plain", "under"],
  plain: ["plain", "none"],
  block: ["fill", "none"],
  side: ["plain", "left"],
  center: ["center", "sides"],
};

/** 预览与文件导出共用同一份新旧模块标题解析。 */
export function resolveTitle(style: SheetStyle): { face: TitleFace; edge: TitleEdge } {
  if (style.titleFace || style.titleEdge) {
    return { face: style.titleFace ?? "plain", edge: style.titleEdge ?? "none" };
  }
  const [face, edge] = LEGACY_TITLE[style.titleStyle ?? "rule"] ?? LEGACY_TITLE.rule;
  return { face, edge };
}
