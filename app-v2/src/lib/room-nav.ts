/* ============================================================================
   作战室的分区清单
   ----------------------------------------------------------------------------
   作战室是从管线点进来的一条机会。照 Cloudflare 进入一个域名的做法：进去之后左栏
   整条换成这条机会自己的分区，顶上留一行「回到管线」。所以这份清单要给两处共用——
   左栏（在主包里）和作战室本身（切包的那一屏）。

   单独放一个模块，是为了不让左栏 import 作战室——那会把作战室那一包连着整份岗位目录
   一起拽进主包，首屏白下四百多 K。
   ============================================================================ */

export const ROOM_TABS = ["Overview", "Job", "Fit", "Materials", "Research", "Interview", "Debrief"] as const;

export type RoomTab = (typeof ROOM_TABS)[number];

/** 词典里的键：tab_overview、tab_fit…… */
export const roomTabKey = (tb: RoomTab) => "tab_" + tb.toLowerCase();

/** 地址里的写法。概览是默认页，不写进查询串。 */
export const roomTabParam = (tb: RoomTab) => (tb === "Overview" ? "" : tb.toLowerCase());

/** 从地址反推当前在哪一个分区。 */
export function roomTabFrom(param: string | null): RoomTab {
  const hit = ROOM_TABS.find((tb) => tb.toLowerCase() === (param ?? "").toLowerCase());
  return hit ?? "Overview";
}

/** 从 /app/opportunity/<id> 里取 id。 */
export function roomIdFrom(path: string): string | null {
  const m = path.match(/^\/app\/opportunity\/([^/?]+)/);
  return m ? m[1] : null;
}
