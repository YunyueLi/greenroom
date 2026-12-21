/* 成品正文。只认最轻的两种记号：**加粗** 和行首的分点——起草提示词也只让模型用这两种，
   所以这里不需要一整套 Markdown 解析器。任务卡和对话共用这一份，两处的行距和字号
   由传进来的类名决定。

   这里曾经做过一层「标点挤压」：把 。，、；： 单独包成 span 开 OpenType 的 halt，
   想压掉全角标点右边那块空档（逐像素量过：格宽 100 时「。」的墨迹只占 12–37，右边
   空掉 63）。这条路走错了——halt 换上的就是半宽字形，压完等于把半角标点混进中文，
   一眼能看出来。

   2026.08.05 起对齐 Manus 的做法（读它线上页面的计算样式得到）：
   font-feature-settings: normal、text-autospace: no-autospace、text-spacing-trim: normal
   ——什么特性都不开，全角标点就是全角，按系统字体本来的度量排。多语种也只有这条路
   站得住：一旦按码位改字形，每加一种语言都要重做一遍，而且各语言的标点约定不同。 */

import { inline } from "./Markdown";

export function Prose({
  text,
  className = "prose-md",
  lineClass = "prose-line",
  streaming,
}: {
  text: string;
  className?: string;
  lineClass?: string;
  /** 这一段还在长。只影响最后一行：贴着文末的半截网址先不当链接 */
  streaming?: boolean;
}) {
  const lines = text.split("\n").filter((l) => l.trim());
  return (
    <div className={className}>
      {lines.map((line, i) => {
        const bullet = line.match(/^\s*(?:[-*•]|\d+[.、)])\s+(.*)$/);
        return (
          <p key={i} className={`${lineClass}${bullet ? " is-bullet" : ""}`}>
            {/* 行内记号（加粗、代码、链接）和 Markdown 那边共用一份，规则不该有两种 */}
            {inline(bullet ? bullet[1] : line.trim(), String(i), !!streaming && i === lines.length - 1)}
          </p>
        );
      })}
    </div>
  );
}
