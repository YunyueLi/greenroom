/* ============================================================================
   档位查表
   ----------------------------------------------------------------------------
   标记和头像的圆角、字号原来各自按尺寸乘系数算（size×0.3、size×0.36、size×0.4），
   算到哪个数就用哪个数——实测出现过 7px 圆角和 10px 字号，两个都不在档位表里。
   一个只有八档圆角、六档字号的产品，不该有第九种圆角从公式里冒出来。

   圆角与字号的档位定义在 styles/tokens.css，这里是给组件用的查表版本。
   两处都从这里取：components/primitives.tsx 的 Mark / Avatar，
   和 lib/role-avatar.tsx 的首字母头像。
   ============================================================================ */

/** 组织标不是人像：小尺寸保持方形轮廓，避免 22px 里 8px 圆角看成一颗头像。 */
export const markRadius = (size: number) => (size <= 32 ? 6 : size <= 56 ? 10 : 16);

/**
 * 公司标尺寸档位。按信息层级选档，不按页面临时写数值：
 * micro 只用于正文内的陪衬标记；compact 是密集表格／看板的可识别下限；
 * card 与 list 分别服务移动卡片和常规选择列表；header／hero 用于页面身份锚点。
 */
export const COMPANY_MARK_SIZE = {
  micro: 22,
  compact: 26,
  card: 28,
  list: 30,
  row: 32,
  header: 40,
  hero: 46,
} as const;

/** tokens.css 里的字号档位（含落地页那几档大字）。 */
const TYPE_TIERS = [12, 13, 14, 16, 20, 28, 32, 40] as const;

/** 字号取最接近的档，不取算出来的原值。 */
export const markType = (size: number) => {
  const want = size * 0.36;
  return TYPE_TIERS.reduce((best, t) => (Math.abs(t - want) < Math.abs(best - want) ? t : best), TYPE_TIERS[0]);
};
