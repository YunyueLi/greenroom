import { useId } from "react";
import "../../styles/mark.css";

/**
 * Greenroom 的门标记。
 *
 * 门原来接近正方，看着不像门；把地面线以上的几何整体拉高 1.55 倍，画布随之变高。
 * 只动了 Y 坐标，X 和线宽一点没改，所以变的只有比例。门套、门扇和线脚分别
 * 使用独立的描边级别；光则由门内实光、地面主光和外围过渡三层组成。所有颜色只引用
 * mark.css 中由全局主题令牌推导出的语义变量。
 */
const DUST = [
  [75.8, 3.89, 0.58, 0.78],
  [82.2, 16.755, 0.38, 0.42],
  [77.9, 31.945, 0.48, 0.6],
  [84.7, 45.275, 0.32, 0.34],
  [79.8, 61.085, 0.42, 0.48],
] as const;

export function AiMark() {
  const id = useId().replace(/:/g, "");
  const gradient = (name: string) => `${id}-${name}`;

  return (
    <div className="aimk aimk-door" aria-hidden>
      <svg viewBox="0 -38.9 132 134.9" fill="none">
        <defs>
          <linearGradient id={gradient("frame")} x1="22" y1="-32.535" x2="97" y2="79.065" gradientUnits="userSpaceOnUse">
            <stop stopColor="var(--mk-frame-hi)" />
            <stop offset="0.46" stopColor="var(--mk-frame-face)" />
            <stop offset="1" stopColor="var(--mk-frame-side)" />
          </linearGradient>
          <linearGradient id={gradient("door")} x1="34" y1="-18.585" x2="70" y2="79.065" gradientUnits="userSpaceOnUse">
            <stop stopColor="var(--mk-door-hi)" />
            <stop offset="0.52" stopColor="var(--mk-door-face)" />
            <stop offset="1" stopColor="var(--mk-door-low)" />
          </linearGradient>
          <linearGradient id={gradient("panel")} x1="38" y1="-7.735" x2="63" y2="66.665" gradientUnits="userSpaceOnUse">
            <stop stopColor="var(--mk-panel-hi)" />
            <stop offset="1" stopColor="var(--mk-panel-low)" />
          </linearGradient>
          <linearGradient id={gradient("gap")} x1="68" y1="27.915" x2="91" y2="27.915" gradientUnits="userSpaceOnUse">
            <stop stopColor="var(--mk-light-core)" />
            <stop offset="0.2" stopColor="var(--mk-light-hot)" />
            <stop offset="0.68" stopColor="var(--mk-light-soft)" />
            <stop offset="1" stopColor="var(--mk-light-wash)" />
          </linearGradient>
          <linearGradient id={gradient("beam-core")} x1="76" y1="80.615" x2="116" y2="94" gradientUnits="userSpaceOnUse">
            <stop stopColor="var(--mk-light-hot)" stopOpacity="0.78" />
            <stop offset="0.44" stopColor="var(--mk-light-soft)" stopOpacity="0.5" />
            <stop offset="1" stopColor="var(--mk-light-wash)" stopOpacity="0" />
          </linearGradient>
          <radialGradient id={gradient("beam-soft")} cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(78 81) rotate(17) scale(54 18)">
            <stop stopColor="var(--mk-light-soft)" stopOpacity="0.58" />
            <stop offset="0.5" stopColor="var(--mk-light-wash)" stopOpacity="0.28" />
            <stop offset="1" stopColor="var(--mk-light-wash)" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={gradient("floor-shadow")} x1="35" y1="80.615" x2="59" y2="92" gradientUnits="userSpaceOnUse">
            <stop stopColor="var(--mk-shadow)" stopOpacity="0.38" />
            <stop offset="1" stopColor="var(--mk-shadow)" stopOpacity="0" />
          </linearGradient>
          <filter id={gradient("beam-edge")} x="-8%" y="-24%" width="116%" height="148%" colorInterpolationFilters="sRGB">
            <feGaussianBlur stdDeviation="0.58" />
          </filter>
        </defs>

        {/* 最后一段才铺开的地面光。外层只做柔和过渡，内层保留门缝投影的方向感。 */}
        <g className="mk-beam">
          <path d="M70 78.6H90.5L130 93.8L127 96H47L54 91Z" fill={`url(#${gradient("beam-soft")})`} />
          <path
            d="M70 78.6H88.5L120 94.5H61Z"
            fill={`url(#${gradient("beam-core")})`}
            filter={`url(#${gradient("beam-edge")})`}
          />
          <path d="M69.5 78.445H84.5L91 83.4H67.5Z" fill="var(--mk-light-hot)" opacity="0.64" />
        </g>

        {/* 门扇在地上的轻影把实体和光分开，避免门像贴在背景上。 */}
        <path className="mk-door-shadow" d="M32.5 78.29L69.5 82L60 94H22Z" fill={`url(#${gradient("floor-shadow")})`} />

        <g className="mk-frame-group">
          {/* 双层踢脚线：主线压住墙脚，细线表示上缘。 */}
          <path className="mk-base-main" d="M4 81.7H23.2M97 81.7H128" />
          <path className="mk-base-fine" d="M4 75.81H23.2M97 75.81H128" />
          <path className="mk-base-return" d="M23.2 75.81V81.7M97 75.81V81.7" />

          {/* 门洞先铺底，再由门内的主题光盖住右半边。 */}
          <rect x="31" y="13" width="60" height="68" fill="var(--mk-recess)" />

          {/* 外门套是实体面；斜接缝、内收线和洞口回边分成三档线宽。 */}
          <path
            className="mk-frame-outline"
            d="M22.5 81.39V-34.86H97.5V81.39H90.5V-24.01H29.5V81.39H22.5Z"
            fill={`url(#${gradient("frame")})`}
          />
          <path className="mk-frame-mid" d="M25.5 76.74V-30.21H94.5V76.74" />
          <path className="mk-frame-bead" d="M29.5 79.84V-24.01H90.5V79.84" />
          <path className="mk-frame-hair" d="M32.5 78.29V-19.36H87.5V78.29" />
          <path className="mk-frame-mitre" d="M22.9 -34.24L29.5 -24.01M97.1 -34.24L90.5 -24.01" />
          <path className="mk-frame-hi" d="M23.6 -33H96.2M23.7 -32.225V78.755" />

          {/* 右侧门框的内壁让洞口有厚度；它会留在门缝光的外侧。 */}
          <path className="mk-jamb-face" d="M87.5 -19.36L90.5 -24.01V79.84L87.5 78.29Z" />
          <path className="mk-jamb-line" d="M87.5 -19.36V78.29" />
        </g>

        {/* 门缝由门扇自由边向门框递减，亮边和大面是两层，不靠粗线冒充光。 */}
        <g className="mk-gap">
          <path d="M66.5 -16.57L87.5 -19.36V78.29L69.5 82Z" fill={`url(#${gradient("gap")})`} />
          <path className="mk-gap-rim" d="M67.8 -15.795L69.2 81.39" />
          <g className="mk-dust">
            {DUST.map(([cx, cy, r, opacity]) => (
              <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} fill="var(--mk-dust)" opacity={opacity} />
            ))}
          </g>
        </g>

        <g className="mk-door-group">
          {/* 半开的门扇用不平行的自由边表达透视，右侧窄面交代真实厚度。 */}
          <path
            className="mk-door-outline"
            d="M32.5 -20.91L67.8 -15.795L69.2 81.39L32.5 78.29Z"
            fill={`url(#${gradient("door")})`}
          />
          <path className="mk-door-edge" d="M67.8 -15.795L70.3 -16.415L71.5 80.46L69.2 81.39Z" />
          <path className="mk-door-edge-line" d="M67.8 -15.795L69.2 81.39" />

          {/* 上下门芯都做外线脚、斜面和内压线；比例随门扇透视微收。 */}
          <path className="mk-panel-fill" d="M37.6 -11.145L62.9 -7.735L63.3 24.66L37.7 22.025Z" fill={`url(#${gradient("panel")})`} />
          <path className="mk-panel-line" d="M37.6 -11.145L62.9 -7.735L63.3 24.66L37.7 22.025Z" />
          <path className="mk-panel-bead" d="M40.2 -6.185L60.3 -3.86L60.6 19.7L40.3 17.84Z" />
          <path className="mk-panel-hi" d="M39.2 -8.2L61.5 -5.41M39.2 -8.2L39.3 19.855" />

          <path className="mk-panel-fill" d="M37.8 31.48L63.4 33.65L63.9 72.4L38 70.54Z" fill={`url(#${gradient("panel")})`} />
          <path className="mk-panel-line" d="M37.8 31.48L63.4 33.65L63.9 72.4L38 70.54Z" />
          <path className="mk-panel-bead" d="M40.4 36.44L60.8 37.99L61.1 67.44L40.6 66.355Z" />
          <path className="mk-panel-hi" d="M39.4 34.425L62 36.13M39.4 34.425L39.6 68.37" />

          {/* 极淡直纹只负责把平涂读成木门，不与门芯线脚争抢。 */}
          <path className="mk-grain" d="M34.9 -16.88L35.2 74.88M65.3 -12.385L66.1 75.655M42.8 26.675L58.3 27.915" />

          {/* 两枚合页包含叶片和分节轴套；轴套比面板线更重。 */}
          <g className="mk-hinge">
            <path className="mk-hinge-leaf" d="M30.6 -4.015H34.6V7.765H30.6Z" />
            <path className="mk-hinge-pin" d="M33.8 -4.48V8.23" />
            <path className="mk-hinge-cut" d="M33.1 -1.225H34.6M33.2 4.82H34.7" />
          </g>
          <g className="mk-hinge">
            <path className="mk-hinge-leaf" d="M31 51.785H35V63.565H31Z" />
            <path className="mk-hinge-pin" d="M34.2 51.32V64.03" />
            <path className="mk-hinge-cut" d="M33.5 54.575H35M33.6 60.62H35.1" />
          </g>

          {/* 真正的执手：长背板、转轴、水平握杆和末端下收，另给一条金属高光。 */}
          <g className="mk-handle" transform="rotate(1.8 62.2 50.2)">
            <rect className="mk-handle-plate" x="61" y="45.2" width="4.2" height="10.4" rx="1.8" />
            <circle className="mk-handle-hub" cx="63.1" cy="49.3" r="1.45" />
            <path className="mk-handle-lever" d="M63 31.48H56.9C55.9 31.48 55.4 32.255 55.4 33.65" />
            <path className="mk-handle-glint" d="M62.5 30.55H57.2" />
            <path className="mk-keyhole" d="M63.1 36.285V38.145" />
          </g>
        </g>

        {/* 门槛压住所有地面色块，粗细两道分别表示近沿和后沿。 */}
        <g className="mk-threshold">
          <path className="mk-threshold-main" d="M22.5 81.39L69.2 83L97.5 81.39" />
          <path className="mk-threshold-fine" d="M29.5 78.6L69.1 81.8L90.5 78.6" />
        </g>
      </svg>
    </div>
  );
}
