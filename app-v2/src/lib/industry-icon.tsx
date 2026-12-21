/* ============================================================================
   Industry icons — one distinct line-glyph per industry, so the picker's LEFT
   icon shows the INDUSTRY (identity) while the right label shows the archetype
   (map type). 20×20, currentColor, 1.5 stroke, round joins — a consistent set.
   ============================================================================ */

/* catalog 行业 id → 这里的字形 id。
   两处在用：岗位地图的行业选择器、落地页那排行业开关。别再各写一份 —— 漏一条就有一个
   行业退回那个通用圆圈，而通用圆圈看不出是哪一行。 */
export const CATALOG_ICON_ID: Record<string, string> = {
  internet: "internet",
  game: "gamedev",
  finance: "investment",
  enterprise: "saas",
  "prof-services": "consulting",
  adtech: "agency",
  "media-cat": "film",
  "consumer-cat": "ecommerce",
  "pharma-cat": "biopharma",
  "education-cat": "education",
  "hr-services": "hr-services",
};

/** catalog 行业 id 换成字形 id；没登记的就按原 id 试（多数是同名）。 */
export const iconIdFor = (catalogId: string) => CATALOG_ICON_ID[catalogId] ?? catalogId;

export function IndustryIcon({ id, className }: { id: string; className?: string }) {
  const p = {
    className,
    width: 20,
    height: 20,
    viewBox: "0 0 20 20",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.5,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  const dot = { fill: "currentColor", stroke: "none" };
  switch (id) {
    case "manufacturing": // gear
      return (
        <svg {...p}>
          <circle cx="10" cy="10" r="2.5" />
          <path d="M10 2.6v2.3M10 15.1v2.3M2.6 10h2.3M15.1 10h2.3M4.6 4.6l1.7 1.7M13.7 13.7l1.7 1.7M15.4 4.6l-1.7 1.7M6.3 13.7l-1.7 1.7" />
        </svg>
      );
    case "healthcare": // medical cross
      return (
        <svg {...p}>
          <rect x="3" y="3" width="14" height="14" rx="4" />
          <path d="M10 6.4v7.2M6.4 10h7.2" />
        </svg>
      );
    case "investment": // trending-up chart
      return (
        <svg {...p}>
          <path d="M3 14l3.8-3.8 2.6 2.6L16 6.4" />
          <path d="M12.6 6.4H16v3.4" />
        </svg>
      );
    case "gamedev": // gamepad
      return (
        <svg {...p}>
          <rect x="2.5" y="6.6" width="15" height="7.8" rx="3.9" />
          <path d="M6 9.4v2.4M4.8 10.6h2.4" />
          <circle cx="13.4" cy="10" r="0.75" {...dot} />
          <circle cx="15" cy="11.6" r="0.75" {...dot} />
        </svg>
      );
    case "ai-infra": // stacked servers
      return (
        <svg {...p}>
          <rect x="3" y="4" width="14" height="4.4" rx="1.2" />
          <rect x="3" y="11.6" width="14" height="4.4" rx="1.2" />
          <circle cx="6" cy="6.2" r="0.75" {...dot} />
          <circle cx="6" cy="13.8" r="0.75" {...dot} />
        </svg>
      );
    case "ecommerce": // shopping bag
      return (
        <svg {...p}>
          <path d="M5 7h10l-0.9 9.2a1 1 0 0 1-1 0.9H6.9a1 1 0 0 1-1-0.9L5 7z" />
          <path d="M7.4 7V5.6a2.6 2.6 0 0 1 5.2 0V7" />
        </svg>
      );
    case "consulting": // lightbulb
      return (
        <svg {...p}>
          <path d="M6.4 11.4a4.6 4.6 0 1 1 7.2 0c-0.7 0.8-1.1 1.4-1.1 2.6H7.5c0-1.2-0.4-1.8-1.1-2.6z" />
          <path d="M8 16.2h4M8.6 17.6h2.8" />
        </svg>
      );
    case "saas": // recurring cycle
      return (
        <svg {...p}>
          <path d="M5 8.4A5 5 0 0 1 14 6.2" />
          <path d="M14.2 3.4v3h-3" />
          <path d="M15 11.6A5 5 0 0 1 6 13.8" />
          <path d="M5.8 16.6v-3h3" />
        </svg>
      );
    case "biopharma": // flask
      return (
        <svg {...p}>
          <path d="M8.2 3.2v4.3l-3.5 7.4a1.4 1.4 0 0 0 1.3 2h8a1.4 1.4 0 0 0 1.3-2L11.8 7.5V3.2" />
          <path d="M7.4 3.2h5.2M6.6 13h6.8" />
        </svg>
      );
    case "film": // clapperboard
      return (
        <svg {...p}>
          <rect x="3" y="8" width="14" height="8.2" rx="1.5" />
          <path d="M3.3 8l0.9-2.6 12.8 1.5-0.3 2.2" />
          <path d="M6.2 8l1.1-2.3M9.7 8.4l1.1-2.3M13.2 8.8l1.1-2.3" />
        </svg>
      );
    case "education": // graduation cap
      return (
        <svg {...p}>
          <path d="M10 4.2L2.6 7.8 10 11.4l7.4-3.6L10 4.2z" />
          <path d="M5.6 9.4v3.2c0 1 2 2.1 4.4 2.1s4.4-1.1 4.4-2.1V9.4" />
        </svg>
      );
    case "semiconductor": // cpu chip
      return (
        <svg {...p}>
          <rect x="6" y="6" width="8" height="8" rx="1" />
          <rect x="8.6" y="8.6" width="2.8" height="2.8" rx="0.5" />
          <path d="M8 6V3.6M12 6V3.6M8 14v2.4M12 14v2.4M6 8H3.6M6 12H3.6M14 8h2.4M14 12h2.4" />
        </svg>
      );
    case "agency": // megaphone
      return (
        <svg {...p}>
          <path d="M4 8.4v3.2l8 3.4V5L4 8.4z" />
          <path d="M4 8.4H3.1a1 1 0 0 0-1 1v1.2a1 1 0 0 0 1 1H4" />
          <path d="M14.2 8.2a3.2 3.2 0 0 1 0 3.6" />
        </svg>
      );
    case "cloud": // cloud
      return (
        <svg {...p}>
          <path d="M6.4 15a3.4 3.4 0 0 1-0.4-6.8A4.4 4.4 0 0 1 14.3 8.6 3.1 3.1 0 0 1 14 15H6.4z" />
        </svg>
      );
    case "telecom": // broadcast tower
      return (
        <svg {...p}>
          <circle cx="10" cy="7.6" r="1.3" {...dot} />
          <path d="M10 8.9V16M7.4 16h5.2" />
          <path d="M6.6 6.6a4.8 4.8 0 0 1 6.8 0M4.6 4.6a7.6 7.6 0 0 1 10.8 0" />
        </svg>
      );
    case "fintech": // card
      return (
        <svg {...p}>
          <rect x="2.5" y="5" width="15" height="10" rx="2" />
          <path d="M2.5 8.4h15M5 11.8h3" />
        </svg>
      );
    case "logistics": // truck
      return (
        <svg {...p}>
          <path d="M2.6 6h9v7.6h-9z" />
          <path d="M11.6 8.6h3l2.8 2.6v2.4h-5.8z" />
          <circle cx="6" cy="15" r="1.3" />
          <circle cx="14" cy="15" r="1.3" />
        </svg>
      );
    case "energy": // lightning bolt
      return (
        <svg {...p}>
          <path d="M11 2.6L4.5 11H9l-1 6.4L15.5 9H11z" />
        </svg>
      );
    case "insurance": // shield + check
      return (
        <svg {...p}>
          <path d="M10 2.6l6 2.2v4.5c0 3.7-2.6 6.5-6 7.9-3.4-1.4-6-4.2-6-7.9V4.8l6-2.2z" />
          <path d="M7.6 10l1.8 1.8 3.2-3.4" />
        </svg>
      );
    case "agriculture": // sprout
      return (
        <svg {...p}>
          <path d="M10 16.5V8.4" />
          <path d="M10 9c0-2.4 1.9-4.3 4.8-4.3C14.8 7.1 12.9 9 10 9z" />
          <path d="M10 11.2C10 9.1 8.3 7.4 5.7 7.4 5.7 9.5 7.4 11.2 10 11.2z" />
          <path d="M6.6 16.5h6.8" />
        </svg>
      );
    case "construction": // hard hat
      return (
        <svg {...p}>
          <path d="M4.4 13.6a5.6 5.6 0 0 1 11.2 0" />
          <path d="M2.6 13.6h14.8" />
          <path d="M8 8.4V6.6a2 2 0 0 1 4 0v1.8" />
        </svg>
      );
    case "automotive": // car
      return (
        <svg {...p}>
          <path d="M2.6 12.4l1.2-3.7A2 2 0 0 1 5.7 7.3h8.6a2 2 0 0 1 1.9 1.4l1.2 3.7" />
          <path d="M2.6 12.4h14.8v1.6a1 1 0 0 1-1 1h-0.9M5.3 15H3.6a1 1 0 0 1-1-1v-1.6" />
          <circle cx="6" cy="14.6" r="1.4" />
          <circle cx="14" cy="14.6" r="1.4" />
        </svg>
      );
    case "internet": // globe / network
      return (
        <svg {...p}>
          <circle cx="10" cy="10" r="7" />
          <path d="M3 10h14M10 3c2.2 2 2.2 12 0 14M10 3c-2.2 2-2.2 12 0 14" />
        </svg>
      );
    case "hr-services": // people
      return (
        <svg {...p}>
          <circle cx="7.4" cy="7.6" r="2.4" />
          <path d="M3.2 16c0-2.5 1.9-4.2 4.2-4.2s4.2 1.7 4.2 4.2" />
          <path d="M13 6.2a2.4 2.4 0 0 1 0 4.6M13.6 11.9c1.9 0.2 3.4 1.8 3.4 4.1" />
        </svg>
      );
    case "legal": // scales of justice
      return (
        <svg {...p}>
          <path d="M10 3.4v12.2M6 15.8h8M4 6.6h12" />
          <path d="M4 6.6 2.4 10.2h3.2zM16 6.6l-1.6 3.6h3.2z" />
        </svg>
      );
    case "hospitality": // suitcase
      return (
        <svg {...p}>
          <rect x="3.8" y="7" width="12.4" height="8.6" rx="1.6" />
          <path d="M7.6 7V5.4a1.4 1.4 0 0 1 1.4-1.4h2a1.4 1.4 0 0 1 1.4 1.4V7" />
        </svg>
      );
    case "trade": // exchange arrows
      return (
        <svg {...p}>
          <path d="M3 7.6h11.5M12 5l3 2.6-3 2.6" />
          <path d="M17 12.4H5.5M8 9.8l-3 2.6 3 2.6" />
        </svg>
      );
    case "retail": // storefront
      return (
        <svg {...p}>
          <path d="M3.4 9.2V16h13.2V9.2" />
          <path d="M2.6 9.2 4.2 5h11.6l1.6 4.2z" />
          <path d="M8 16v-3.6h4V16" />
        </svg>
      );
    case "public": // government building
      return (
        <svg {...p}>
          <path d="M2.8 7.6 10 3.6l7.2 4M2.8 7.6h14.4" />
          <path d="M5 8v6M8 8v6M12 8v6M15 8v6" />
          <path d="M3.6 16.4h12.8" />
        </svg>
      );
    /* ---- 2026.07.31 覆盖度审计新增的二十个行业 ---- */
    case "aviation": // 机身与机翼
      return (
        <svg {...p}>
          <path d="M10 2.8 11.4 9l5.4 2.6-5.4 1 -.6 4.6H9.2L8.6 12.6l-5.4-1L8.6 9z" />
        </svg>
      );
    case "shipping": // 船身与浪
      return (
        <svg {...p}>
          <path d="M4 10.6h12l-1.6 4.2H5.6z" />
          <path d="M10 10.6V3.8l4.2 3" />
          <path d="M3 17.2c1.4 0 1.4-1 2.8-1s1.4 1 2.8 1 1.4-1 2.8-1 1.4 1 2.8 1" />
        </svg>
      );
    case "mining": // 十字镐
      return (
        <svg {...p}>
          <path d="M3.6 4.2c3.6-.6 8 1.6 10.6 5.4" />
          <path d="M3.6 4.2c-.6 3.6 1.6 8 5.4 10.6" />
          <path d="M11.2 8.8 17 14.6" />
        </svg>
      );
    case "metallurgy": // 熔炉与浇铸
      return (
        <svg {...p}>
          <path d="M5.4 3.6h6l-1.2 3.4 3.2 4.2v5.2H5.4z" />
          <path d="M8 12.6h4" />
        </svg>
      );
    case "utilities-supply": // 火焰与水滴
      return (
        <svg {...p}>
          <path d="M7 17c-2 0-3.2-1.5-3.2-3.2 0-2.6 3.2-3.4 3.2-6.6 1.8 1.4 3.2 3.6 3.2 6.6C10.2 15.5 9 17 7 17z" />
          <path d="M14.4 6.4c1.6 2 2.4 3.2 2.4 4.4a2.4 2.4 0 1 1-4.8 0c0-1.2.8-2.4 2.4-4.4z" />
        </svg>
      );
    case "aerospace-defense": // 火箭
      return (
        <svg {...p}>
          <path d="M10 2.6c2.4 2.2 3.4 4.8 3.4 7.6l-1.6 3.2H8.2L6.6 10.2C6.6 7.4 7.6 4.8 10 2.6z" />
          <path d="M8.2 13.4 6.4 17l3-1.4 3 1.4-1.6-3.6" />
          <circle cx="10" cy="8" r="1.2" />
        </svg>
      );
    case "tooling": // 模具合模
      return (
        <svg {...p}>
          <rect x="3.4" y="3.4" width="13.2" height="5.2" rx="1.4" />
          <rect x="3.4" y="11.4" width="13.2" height="5.2" rx="1.4" />
          <path d="M8 8.6v2.8M12 8.6v2.8" />
        </svg>
      );
    case "textile": // 线轴与线
      return (
        <svg {...p}>
          <rect x="6.4" y="3.2" width="7.2" height="10.4" rx="1.6" />
          <path d="M6.4 6h7.2M6.4 10.8h7.2" />
          <path d="M10 13.6c0 2 -2.6 1.6 -2.6 3.4" />
        </svg>
      );
    case "paper-print": // 纸张与压印
      return (
        <svg {...p}>
          <path d="M4.6 3.4h10.8v4.2H4.6z" />
          <path d="M3.4 7.6h13.2v4.4H3.4z" />
          <path d="M5.8 12h8.4v4.6H5.8z" />
        </svg>
      );
    case "furniture": // 椅子
      return (
        <svg {...p}>
          <path d="M6 3.6v8.8M14 3.6v8.8" />
          <path d="M4.6 12.4h10.8" />
          <path d="M6.4 12.4 5.4 17M13.6 12.4 14.6 17" />
          <path d="M6 8h8" />
        </svg>
      );
    case "aesthetic-med": // 注射器
      return (
        <svg {...p}>
          <path d="M11.6 4.4l4 4" />
          <path d="M13.2 2.8l3.2 3.2" />
          <path d="M10.4 5.6 5.2 10.8v3.2l-2 2" />
          <path d="M6.8 12.4 9.6 9.6" />
        </svg>
      );
    case "mental-health": // 头脑与心
      return (
        <svg {...p}>
          <path d="M13.4 16.4H7.2c-2.4 0-4.2-2-4.2-4.6C3 7.6 6 4 10.2 4c3.6 0 6.4 2.6 6.4 5.8 0 2-1.2 3-1.2 4.2z" />
          <path d="M8.4 10.6c0-1 .8-1.6 1.6-1.6.8 0 1.6.6 1.6 1.6 0 1.2-1.6 2.4-1.6 2.4s-1.6-1.2-1.6-2.4z" />
        </svg>
      );
    case "pet": // 爪印
      return (
        <svg {...p}>
          <circle cx="6.2" cy="7.4" r="1.6" />
          <circle cx="10" cy="5.6" r="1.6" />
          <circle cx="13.8" cy="7.4" r="1.6" />
          <path d="M10 9.4c2.6 0 4.4 1.8 4.4 3.8 0 1.8-1.6 3-4.4 3s-4.4-1.2-4.4-3c0-2 1.8-3.8 4.4-3.8z" />
        </svg>
      );
    case "leisure": // 摩天轮与旗
      return (
        <svg {...p}>
          <circle cx="10" cy="8.4" r="5.4" />
          <path d="M10 3v10.8M4.6 8.4h10.8M6.2 4.6l7.6 7.6M13.8 4.6 6.2 12.2" />
          <path d="M8 17h4" />
        </svg>
      );
    default:
      return (
        <svg {...p}>
          <circle cx="10" cy="10" r="6.2" />
          <path d="M10 6.4v7.2M6.4 10h7.2" />
        </svg>
      );
  }
}
