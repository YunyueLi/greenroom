/* ============================================================================
   头像的肤色分布
   ----------------------------------------------------------------------------
   DiceBear 抽肤色是均匀的：候选数组里每个色值等概率。它自带的候选表把整条色阶从
   最浅铺到最深、各占一格，于是生成出来的一屏人像里，中棕到深棕接近一半——和任何
   真实人群都不像，更不像这个产品的用户（中文为主、英文其次的求职工具）。

   实测 915 个岗位席位，按风格自带的默认表：
     像素风       中棕到深棕 49%
     手绘人物     61%
     冒险者       53%
     扁平插画     53%
     经典卡通     44%，另有 29% 落在橙色和黄色上——那两个根本不是肤色

   这里不删任何一种肤色，只改抽中的概率：每种风格的色阶按深浅归成五档，五档的份额
   由下面这一份 MIX 统一决定，全部风格共用。加权靠重复——DiceBear 按下标等概率抽，
   同一个色值出现几次就是几份。

   有两种风格的色阶本身不够用：扁平插画只有三级（一个偏粉的浅色、一个棕、一个深棕，
   中间什么都没有），冒险者只有四级且从浅直接跳到深棕。落不到档位上就谈不上按比例，
   所以给它们补了几个中间色，补的地方都标了出来。
   ============================================================================ */

type Band = "fair" | "light" | "medium" | "tan" | "deep";

/** 从浅到深，顺序即色阶顺序 */
const BANDS: Band[] = ["fair", "light", "medium", "tan", "deep"];

/**
 * 五档各占几份。合计 52，换成比例是 23% / 46% / 19% / 8% / 4%。
 *
 * fair   偏浅，欧美常见的那一段
 * light  东亚常见的浅暖色，占大头
 * medium 中间的黄褐、橄榄
 * tan    棕
 * deep   深棕
 */
const MIX: Record<Band, number> = { fair: 12, light: 24, medium: 10, tan: 4, deep: 2 };

/** 每种人物风格的色阶归档。key 是这个风格里管肤色的那个选项名。 */
const RAMPS: Record<string, { key: "skinColor" | "baseColor"; bands: Record<Band, string[]> }> = {
  /* 像素风：自带八级，从浅到深排得很齐，直接归档就行 */
  pixelArt: {
    key: "skinColor",
    bands: {
      fair: ["ffdbac", "f5cfa0"],
      light: ["eac393", "e0b687"],
      medium: ["cb9e6e"],
      tan: ["b68655"],
      deep: ["a26d3d", "8d5524"],
    },
  },
  /* 手绘人物：自带五级，浅的那头只有一个，补一个浅暖色免得半屏人同一张脸色 */
  openPeeps: {
    key: "skinColor",
    bands: {
      fair: ["ffdbb4"],
      light: ["f2c8a0" /* 补的 */, "edb98a"],
      medium: ["d08b5b"],
      tan: ["ae5d29"],
      deep: ["694d3d"],
    },
  },
  /* 经典卡通：自带表里的 fd9841（橙）和 f8d25c（黄）不是肤色，去掉；余下五级归档 */
  avataaars: {
    key: "skinColor",
    bands: {
      fair: ["ffdbb4"],
      light: ["f2c8a0" /* 补的 */, "edb98a"],
      medium: ["d08b5b"],
      tan: ["ae5d29"],
      deep: ["614335"],
    },
  },
  /* 冒险者：自带四级，浅暖和中间都缺，各补一个 */
  adventurer: {
    key: "skinColor",
    bands: {
      fair: ["f2d3b1"],
      light: ["efc298" /* 补的 */, "ecad80"],
      medium: ["c98f5c" /* 补的 */],
      tan: ["9e5622"],
      deep: ["763900"],
    },
  },
  /* 扁平插画：自带只有三级，中间整段是空的，补三个 */
  micah: {
    key: "baseColor",
    bands: {
      fair: ["f9c9b6"],
      light: ["f2c8a4" /* 补的 */, "e8b48c" /* 补的 */],
      medium: ["d29a6e" /* 补的 */],
      tan: ["ac6651"],
      deep: ["77311d"],
    },
  },
  /* 细线插画（lorelei）的 skinColor 是 ffffff——线稿不填色，没肤色可言，不列。
     手绘线条同理。机器人、抽象、几何色块不是人，也不列。 */
};

/** 按份数摊成 DiceBear 认的那种数组：重复几次就是几份权重。 */
function weigh(bands: Record<Band, string[]>): string[] {
  const out: string[] = [];
  for (const band of BANDS) {
    const hexes = bands[band];
    if (!hexes.length) continue;
    // 一档的份数在档内平摊，除不尽的余数从前往后各多一份；至少留一份，
    // 好让「不删任何一种肤色」这句话在算术上也成立
    const each = Math.floor(MIX[band] / hexes.length);
    let extra = MIX[band] % hexes.length;
    for (const hex of hexes) {
      for (let n = Math.max(1, each + (extra-- > 0 ? 1 : 0)); n > 0; n--) out.push(hex);
    }
  }
  return out;
}

/* ---- 手绘人物的发型与发色 ------------------------------------------------------
   同一个毛病换了个字段。这套风格的发型有 48 种、等概率抽，其中六种是光头或寸头，
   算下来 12.9%；真正让人觉得「满屏光头」的是发色——候选里的 e8e1e1 近乎白色、
   ecdcbf 是米色，画在浅色卡片上、缩到三十像素时和头皮分不开，加起来又是两成。
   两样一起压：光头留成少数，发色以深色为主，近白只当上了年纪的那一小部分。
   （这不是回头改上次说「先这样」的卡通发色——那件事说的是像素风和冒险者的
   青绿粉紫；这里改的是「看着像光头」。）
   ------------------------------------------------------------------------------ */

/** [取值, 份数]，展开时重复几次就是几份权重 */
type Weighted = [string, number][];

const flat = (w: Weighted): string[] => w.flatMap(([v, n]) => Array<string>(n).fill(v));

const PEEPS_HEAD: Weighted = [
  /* 光头与寸头。第一版给了约 5%，界面上看还是一片——因为「看着像光头」不止这几种，
     见下面两组。这里再压到 2% 上下，三种各留一份。 */
  ["noHair1", 1], ["shaved1", 1], ["shaved3", 1],

  /* 灰白那三种：它们的头发本来就画成浅色，跟发色选什么无关。在浅色卡片上缩到三十
     像素，和头皮分不开——这是第一版算漏的一半。各留一份，grayShort 最贴头皮，不用。 */
  ["grayMedium", 1], ["grayBun", 1],

  /* 短发。贴头皮的那几种（flatTop、pomp）压低，其余正常。 */
  ["short1", 5], ["short2", 5], ["short3", 5], ["short4", 4], ["short5", 4],
  ["flatTop", 1], ["pomp", 1], ["mohawk", 3], ["mohawk2", 3],

  /* 中长与长发，占大头：这些不管发色深浅都看得出有头发。 */
  ["medium1", 7], ["medium2", 7], ["medium3", 7], ["mediumStraight", 7],
  ["mediumBangs", 6], ["mediumBangs2", 6], ["mediumBangs3", 6],
  ["bangs", 6], ["bangs2", 6], ["longBangs", 6],
  ["long", 7], ["longCurly", 6], ["longAfro", 4], ["flatTopLong", 3],
  ["bun", 6], ["bun2", 6], ["buns", 4],
  ["twists", 4], ["twists2", 4], ["dreads1", 3], ["dreads2", 3],
  ["cornrows", 3], ["cornrows2", 3], ["afro", 5], ["bantuKnots", 3],

  /* 头饰各留一点 */
  ["hatBeanie", 2], ["hatHip", 1], ["hijab", 2], ["turban", 1],
];

const PEEPS_HAIR: Weighted = [
  ["2c1b18", 34], // 近黑，占大头
  ["4a312c", 16], ["724133", 12], // 深棕
  ["a55728", 6], ["b58143", 4], // 栗、深金
  ["d6b370", 3], // 金
  /* 近白与米色：画在浅底上和头皮分不开，各留一份，当上了年纪的极少数 */
  ["ecdcbf", 1], ["e8e1e1", 1],
  ["c93305", 1], ["f59797", 1], // 染过的，留着
];

/* ---- 扁平插画的头发 ------------------------------------------------------------
   同一个毛病的第三处。这套风格只有八种发型，其中 mrClean 是光头，占八分之一；
   更要紧的是发色候选里有六个浅到看不出是头发，而 f9c9b6 干脆就是它自己的肤色，
   等于把头发涂成头皮。两样叠起来，一屏里过半看着都是光头。

   光头留着但压到 2% 上下；发色以黑与深棕为主，肤色那一档和纯白各留一份。
   ------------------------------------------------------------------------------ */

const MICAH_HAIR: Weighted = [
  ["full", 8], ["pixie", 8],
  ["fonze", 6], ["dougFunny", 6], ["dannyPhantom", 6],
  ["mrT", 3], ["turban", 2],
  ["mrClean", 1], // 光头
];

const MICAH_HAIR_COLOR: Weighted = [
  ["000000", 26], // 黑，占大头
  ["77311d", 12], ["ac6651", 8], // 深棕、中棕
  ["f4d150", 3], // 金
  /* 这一档缩到各一份：浅到和头皮分不开，f9c9b6 更是它自己的肤色 */
  ["ffffff", 1], ["ffedef", 1], ["f9c9b6", 1],
  /* 染过的几种，留着 */
  ["9287ff", 1], ["e0ddff", 1], ["d2eff3", 1], ["6bd9e9", 1], ["fc909f", 1], ["ffeba4", 1],
];

/**
 * 各风格要额外加权的「头发」字段。字段名各家不一样，所以摊开写。
 * 只列真有问题的两家：手绘人物有光头发型加浅发色，扁平插画有光头发型加肤色当发色。
 * 冒险者、经典卡通、像素风没有光头这一项（实测其发型表里全是短发或长发），
 * 它们的卡通发色是用户看过效果稿后定的「先这样」，不动。
 */
const HAIR: Record<string, Record<string, Weighted>> = {
  openPeeps: { head: PEEPS_HEAD, headContrastColor: PEEPS_HAIR },
  micah: { hair: MICAH_HAIR, hairColor: MICAH_HAIR_COLOR },
};

const memo = new Map<string, Record<string, string[]>>();

/** 生成头像时额外要带的选项。没有肤色可言的风格返回空对象。 */
export function toneOptions(styleId: string): Record<string, string[]> {
  const ramp = RAMPS[styleId];
  if (!ramp) return {};
  let hit = memo.get(styleId);
  if (!hit) {
    hit = { [ramp.key]: weigh(ramp.bands) };
    for (const [field, w] of Object.entries(HAIR[styleId] ?? {})) hit[field] = flat(w);
    memo.set(styleId, hit);
  }
  return hit;
}
