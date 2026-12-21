/* ============================================================================
   岗位目录的类型与构造函数
   ----------------------------------------------------------------------------
   原来这些和全部行业数据挤在 roles.ts 一个文件里。2026.07.31 的覆盖度审计要补进
   二十来个行业（民航、铁路轨交、采矿、医美、养老…），塞回同一个文件会到四千行，
   所以类型和 b / F / R 三个构造函数抽到这里：roles.ts 与各行业文件都从这里取，
   互相不成环。roles.ts 继续把类型再导出一遍，原有引用不用改。
   ============================================================================ */

import type { BL } from "./atlas";
import type { Track } from "./levels";

export type { BL, Track };

export const b = (zh: string, en: string): BL => ({ zh, en });

/** 岗位族。金融的「细分行业」用 group 聚类，不另设一层。 */
export interface CatFamily {
  id: string;
  name: BL;
  gist: BL;
  /** 细分行业聚类（金融：银行 / 证券 / 基金…；一般行业留空） */
  group?: BL;
}

export interface CatRole {
  id: string;
  name: BL;
  /** 一句话职责 */
  gist: BL;
  familyId: string;
  /** 挂哪条职级阶梯：ic / mgmt / finance */
  track: Track;
  /** 搜索同义词（各平台叫法、英文缩写）——匹配用，小写化在查询时做 */
  aliases: string[];
  /** 跨族兼挂的其他 family id（同一行业内） */
  alsoIn?: string[];
  /** 线上面试高频 / 热门 */
  hot?: boolean;
  /** 无干净 SOC 的新兴岗位 */
  emerging?: boolean;
  /** O*NET-SOC 锚点 */
  soc?: string;
  /** 职级内容模板键（默认按 family 兜底，见 role-levels.ts） */
  specKey?: string;
}

export interface CatIndustry {
  id: string;
  name: BL;
  /** 大类分区 key（见 CATALOG_SECTORS） */
  sector: string;
  gist: BL;
  /** 线上面试程度：2 主战场 / 1 部分职能 / 0 以现场为主 */
  online: 0 | 1 | 2;
  /** 链接到运转图 atlas.ts 的 Industry id（若有对应的一张图） */
  mapId?: string;
  /** 子行业：一个「大行业」（互联网这类 umbrella）扇开成多个子行业。有它时出「子行业」
      切换器（页面级第二行），同时驱动运转图视图与目录视图——选中子行业，目录只列该子
      行业的岗位。无则回退到单张 mapId。
      · mapId 指向这个子行业的运转图；没有图的子行业不填，界面只出目录视图。
      · catId 指向承载这个子行业岗位库的目录行业（即 foldedInto 指回本行业的那一条）。
        不填时按 mapId 反查 owner——老的十四个大行业都是这么连的。 */
  flowTracks?: { id: string; label: BL; mapId?: string; catId?: string }[];
  /** 折叠进哪个大行业 —— 有它时不作为顶层大行业 chip 出现，只作为该大行业的子行业
      （其运转图与岗位库被父级子行业赛道引用）。 */
  foldedInto?: string;
  families: CatFamily[];
  roles: CatRole[];
}

/** 岗位族 */
export const F = (id: string, name: BL, gist: BL, group?: BL): CatFamily =>
  group ? { id, name, gist, group } : { id, name, gist };

/** 岗位。track 不给就按 ic 算，之后 levelTrackFor 会按行业与族归位。 */
export const R = (
  id: string,
  name: BL,
  familyId: string,
  gist: BL,
  aliases: string[],
  opts: Partial<Omit<CatRole, "id" | "name" | "familyId" | "gist" | "aliases">> = {}
): CatRole => ({ id, name, familyId, gist, aliases, ...opts, track: opts.track ?? "ic" });
