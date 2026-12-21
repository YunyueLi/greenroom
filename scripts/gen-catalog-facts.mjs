#!/usr/bin/env node
/* 把岗位目录实算成一份很小的事实文件，供落地页用。
 *
 * 为什么要生成、而不是让落地页直接 import 目录：目录连别名、职责、职级模板一起有
 * 四十多万字符（构建产物里 role-catalog 那个 chunk 449 KB）。落地页只需要名字和
 * 几个数，静态引一下就会把整个目录拖进首屏包。这份生成物只留名字与计数。
 *
 * 也是为了别再手写对外数字。落地页原来写「940 个岗位、108 个行业」，两个数都是
 * 手填的，跟目录里的真实条目对不上——那种数字只要写下来就会开始过期。
 *
 * 用法：node scripts/gen-catalog-facts.mjs        写文件
 *       node scripts/gen-catalog-facts.mjs --check 只校验磁盘上那份是不是最新（卡口用）
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/* 用 fileURLToPath 而不是 .pathname：URL 的 pathname 是百分号编码的，仓库路径里只要有
   一个中文字符或空格，读文件就会 ENOENT。 */
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const APP = join(ROOT, "app-v2");
const OUT = join(APP, "src/data/catalog-facts.generated.ts");
const CHECK = process.argv.includes("--check");

/* 目录是 TypeScript，还 import 了同目录另外十几个文件。用项目自带的 esbuild 打成
   一份 ESM 临时文件再读——不引入新依赖，也不用手写解析。 */
const tmp = mkdtempSync(join(tmpdir(), "gr-facts-"));
const entry = join(tmp, "entry.ts");
const bundle = join(tmp, "entry.mjs");
writeFileSync(
  entry,
  `export { CATALOG_INDUSTRIES, CATALOG_SECTORS, ALL_CAT_ROLES } from ${JSON.stringify(join(APP, "src/data/roles"))};\n` +
    `export { levelTrackFor } from ${JSON.stringify(join(APP, "src/data/levels"))};\n`
);

let mod;
try {
  execFileSync("npx", ["esbuild", entry, "--bundle", "--platform=node", "--format=esm", `--outfile=${bundle}`, "--log-level=error"], {
    cwd: APP,
    stdio: ["ignore", "ignore", "inherit"],
  });
  mod = await import(bundle);
} finally {
  /* 不留临时目录；下面若抛错也已经清掉。 */
  process.on("exit", () => rmSync(tmp, { recursive: true, force: true }));
}

const inds = mod.CATALOG_INDUSTRIES;
const top = inds.filter((i) => !i.foldedInto);
const roles = mod.ALL_CAT_ROLES;

/* 每个岗位都能落到一条职级阶梯——这是落地页上要说的一句话，说之前先验。
   levelTrackFor(sector, familyId, declaredTrack) 返回轨道名，落不下去就是空。 */
const noLadder = [];
for (const ind of inds) {
  for (const role of ind.roles) {
    let track = null;
    try {
      track = mod.levelTrackFor(ind.sector, role.familyId, role.track || "ic");
    } catch (e) {
      track = null;
    }
    if (!track) noLadder.push(`${ind.name.zh} / ${role.name.zh}`);
  }
}

const facts = {
  roles: roles.length,
  industries: inds.length,
  topIndustries: top.length,
  families: inds.reduce((n, i) => n + i.families.length, 0),
  maps: inds.filter((i) => i.mapId).length,
  rolesWithoutLadder: noLadder.length,
};

const hotCount = inds.reduce((n, i) => n + i.roles.filter((r) => r.hot).length, 0);

/* 全部岗位名：静态 SEO 页要把它们铺成清单（见 build-seo.mjs）。界面上不用这一份，
   界面用下面抽样出来的卡片。 */
const allNames = [];
for (const ind of inds) for (const role of ind.roles) allNames.push([role.name.zh, role.name.en]);

/* 卡片墙的取样。
   ----------------------------------------------------------------------------
   落地页摆的是产品里那张真岗位卡（头像 + 岗位名 + 一句职责），跟目录页同一张。
   1443 张全摆上去不行：一张卡带一个头像，图和字都要真金白银的体积，而且访客一屏
   只看得见十几张。所以按行业等距抽样——每个顶层行业按它的岗位数占比分配张数，行业
   内部隔着取（不是取前几个），这样抽出来的卡横跨各个岗位族，不会清一色都是「产品经理」。
   等距 + 固定张数 = 每次生成结果一致，卡口才比得动。 */
const CARDS = 180;
/* 每个行业至少 8 张：卡片墙可以按行业筛，一张也不能少到那一行摆不满。 */
const PER_MIN = 8;
const cards = [];      // [名中, 名英, 职责中, 职责英, hot, 行业序号]
const perIndustry = new Map();
for (const ind of top) {
  const own = inds.filter((i) => i.foldedInto === ind.id);
  const pool = [ind, ...own].flatMap((i) => i.roles);
  const want = Math.max(PER_MIN, Math.round((pool.length / facts.roles) * CARDS));
  const step = Math.max(1, Math.floor(pool.length / want));
  const picked = [];
  for (let i = 0, taken = 0; i < pool.length && taken < want; i += step, taken++) picked.push(pool[i]);
  perIndustry.set(ind.id, picked);
}
/* 行业顺序跟 INDUSTRY_ROLES 一致（按岗位数从多到少），卡片里存的是那份表的序号，
   这样界面上点一个行业就能直接取到它的卡，不用再按名字对。 */
const orderedTop = [...top]
  .map((ind) => ({
    ind,
    count: ind.roles.length + inds.filter((i) => i.foldedInto === ind.id).reduce((n, i) => n + i.roles.length, 0),
  }))
  .sort((a, b) => b.count - a.count);
orderedTop.forEach(({ ind }, idx) => {
  for (const role of perIndustry.get(ind.id) || []) {
    cards.push([role.name.zh, role.name.en, role.gist.zh, role.gist.en, role.hot ? 1 : 0, idx]);
  }
});

/* 行业分行：只列顶层行业，带各自的岗位数。子行业的岗位已经算进它折叠进的那一条。 */
const byTop = top.map((ind) => {
  const subs = inds.filter((i) => i.foldedInto === ind.id);
  const roleCount = ind.roles.length + subs.reduce((n, i) => n + i.roles.length, 0);
  /* id 一起带出去：落地页要按它取产品自己那套行业图标（lib/industry-icon）。 */
  return [ind.name.zh, ind.name.en, roleCount, ind.id];
});
byTop.sort((a, b) => b[2] - a[2]);

const lines = [
  "/* 这份文件由 scripts/gen-catalog-facts.mjs 从 app-v2/src/data/roles.ts 实算生成。",
  " * 不要手改：改了会被下一次构建覆盖，prebuild 里的 --check 也会判失败。",
  " * 落地页要的是「真实数量」和「真实岗位名」，从目录算比手写可靠。 */",
  "",
  "/** 目录规模。都是实算，不是对外口径。 */",
  "export const CATALOG_FACTS = {",
  `  /** 岗位总数 */ roles: ${facts.roles},`,
  `  /** 行业总数（含子行业） */ industries: ${facts.industries},`,
  `  /** 顶层行业数 */ topIndustries: ${facts.topIndustries},`,
  `  /** 岗位族数 */ families: ${facts.families},`,
  `  /** 有运转图的行业数 */ maps: ${facts.maps},`,
  `  /** 其中标了「线上面试高频」的岗位数 */ hot: ${hotCount},`,
  `  /** 卡片墙上摆了几张（从 ${facts.roles} 个岗位里按行业等距抽样） */ cards: ${cards.length},`,
  "} as const;",
  "",
  "/** 全部岗位名，[中文, English]，按目录顺序。",
  " *  只给构建时的静态页用（scripts/build-seo.mjs 把这一千多个名字铺成爬虫读得到的清单，",
  " *  长尾搜索靠的就是它）。浏览器包里没人引它，打包时被摇掉，不占落地页体积。 */",
  "export const ROLE_NAMES: readonly (readonly [string, string])[] = [",
  ...allNames.map(([zh, en]) => `  [${JSON.stringify(zh)}, ${JSON.stringify(en)}],`),
  "];",
  "",
  "/** 卡片墙的取样，[岗位名中, 岗位名英, 一句职责中, 一句职责英, 线上面试高频, 行业序号]。",
  " *  行业序号对应 INDUSTRY_ROLES 的下标 —— 界面按行业筛卡片时直接取。 */",
  "export const ROLE_CARDS: readonly (readonly [string, string, string, string, 0 | 1, number])[] = [",
  ...cards.map((c) => "  [" + c.slice(0, 4).map((s) => JSON.stringify(s)).join(", ") + `, ${c[4]}, ${c[5]}],`),
  "];",
  "",
  "/** 顶层行业：[中文名, English, 岗位数（含折叠进来的子行业）, 目录 id]，按岗位数从多到少。",
  " *  id 用来取 lib/industry-icon 里那套行业图标。 */",
  "export const INDUSTRY_ROLES: readonly (readonly [string, string, number, string])[] = [",
  ...byTop.map(([zh, en, n, id]) => `  [${JSON.stringify(zh)}, ${JSON.stringify(en)}, ${n}, ${JSON.stringify(id)}],`),
  "];",
  "",
];
const next = lines.join("\n");

if (CHECK) {
  let cur = "";
  try {
    cur = readFileSync(OUT, "utf8");
  } catch (e) {
    console.error("岗位事实文件不存在，跑一次 node scripts/gen-catalog-facts.mjs 生成。");
    process.exit(1);
  }
  if (cur !== next) {
    console.error(
      "岗位事实文件跟目录不一致了 —— 目录改过但没重新生成。\n" +
        `  磁盘上：${(cur.match(/roles: (\d+)/) || [])[1] || "?"} 个岗位\n` +
        `  目录里：${facts.roles} 个岗位\n` +
        "  修法：node scripts/gen-catalog-facts.mjs"
    );
    process.exit(1);
  }
  if (facts.rolesWithoutLadder > 0) {
    console.error(`有 ${facts.rolesWithoutLadder} 个岗位落不到职级阶梯，落地页上「每个岗位都有职级阶梯」这句话就不成立，先修数据。`);
    process.exit(1);
  }
  console.log(`岗位事实文件是最新的：${facts.roles} 个岗位、${facts.industries} 个行业（顶层 ${facts.topIndustries}）、${facts.families} 个岗位族，职级阶梯无缺口。`);
} else {
  writeFileSync(OUT, next);
  console.log(`已生成 ${facts.roles} 个岗位、${facts.industries} 个行业（顶层 ${facts.topIndustries}）、${facts.families} 个岗位族；落不到职级阶梯的岗位 ${facts.rolesWithoutLadder} 个。`);
}
