#!/usr/bin/env node
/* ============================================================================
   把 modules/ 编译成站上可以按需取的索引和数据文件
   ----------------------------------------------------------------------------
   一个模块 = 一张表 + 一份元数据（见 app-v2/src/lib/modules.ts 开头那段）。
   源在仓库的 modules/<名字>/，产物有两种：

     modules/index.json            所有清单，去掉 data 那一项——目录页只需要元数据，
                                   几十 KB 的表不该在打开设置的那一刻全下下来
     modules/<名字>-<版本>.json    那张表本身。文件名带版本，所以可以放心让浏览器
                                   长期缓存：换了版本就是换了文件名

   这里的校验是硬的，不合格直接让构建失败。理由：清单里那几个字段会**原样显示给
   用户**——「包含 14 条字段映射」「覆盖 2832 家公司」「08-14 核对」。这三句话是
   用户判断一个模块管不管用的全部依据，写错就是说谎，而说谎在这里是发得出去的。
   ============================================================================ */

import { readdirSync, readFileSync, existsSync, mkdirSync, writeFileSync, statSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(ROOT, "modules");
/* 默认写进 app-v2/public：开发服务器和构建产物都从那里拿，开发和线上是同一条路。
   写进 dist 的话开发时取不到索引，目录页在本地永远是空的——那种「只有发出去才看得见」
   的差别，最后一定是靠线上事故发现的。 */
const OUT = join(process.argv[2] || join(ROOT, "app-v2/public"), "modules");

const KINDS = new Set(["site-adapter", "board-index", "mail-rules"]);
const bad = [];

function fail(where, why) {
  bad.push(`${where}：${why}`);
}

function readJson(p) {
  try {
    return JSON.parse(readFileSync(p, "utf8"));
  } catch (e) {
    return { __err: e.message };
  }
}

const manifests = [];

if (!existsSync(SRC)) {
  // 还没有任何模块是合法状态：索引发一份空的出去，界面照常画，只是目录是空的
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "index.json"), JSON.stringify({ v: 1, builtAt: new Date().toISOString(), modules: [] }));
  console.log("模块：modules/ 还不存在，发了一份空索引。");
  process.exit(0);
}

for (const dir of readdirSync(SRC).sort()) {
  const base = join(SRC, dir);
  if (!statSync(base).isDirectory() || dir.startsWith(".")) continue;
  const mp = join(base, "plugin.json");
  if (!existsSync(mp)) {
    fail(dir, "没有 plugin.json");
    continue;
  }
  const m = readJson(mp);
  if (m.__err) {
    fail(dir, `plugin.json 读不动：${m.__err}`);
    continue;
  }

  if (m.name !== dir) fail(dir, `清单里的名字是「${m.name}」，和目录名对不上`);
  if (!/^\d+\.\d+\.\d+$/.test(m.version ?? "")) fail(dir, `版本号「${m.version}」不是 x.y.z`);
  if (!KINDS.has(m.kind)) fail(dir, `kind「${m.kind}」不认识，只能是 ${[...KINDS].join(" / ")}`);

  const ui = m.interface ?? {};
  for (const k of ["displayName", "shortDescription", "category"]) {
    if (!String(ui[k] ?? "").trim()) fail(dir, `interface.${k} 是空的，这一项界面上要显示`);
  }
  /* 上次核对的日期会露在卡片上，超过阈值卡片变灰。写成未来的日期等于永远不过期，
     所以这里连「不许写未来」一起卡住。 */
  if (ui.verifiedAt !== undefined) {
    const t = Date.parse(ui.verifiedAt);
    if (!Number.isFinite(t)) fail(dir, `interface.verifiedAt「${ui.verifiedAt}」不是个日期`);
    else if (t > Date.now() + 86_400_000) fail(dir, `interface.verifiedAt 写到了将来（${ui.verifiedAt}）`);
  }
  if (ui.contains !== undefined) {
    for (const [k, v] of Object.entries(ui.contains)) {
      if (typeof v !== "number" || !Number.isFinite(v) || v < 0) fail(dir, `interface.contains.${k} 不是个正经数字`);
    }
  }
  if (m.requires?.extension !== undefined && !/^>=\s*\d+\.\d+\.\d+$/.test(m.requires.extension)) {
    fail(dir, `requires.extension「${m.requires.extension}」只支持 ">=x.y.z" 这一种写法`);
  }
  if (m.kind === "site-adapter" && !(Array.isArray(m.matches) && m.matches.length)) {
    fail(dir, "站点适配必须写 matches，不然执行器不知道这份该用在哪个站上");
  }

  const rel = m.data ?? "./rules.json";
  const dp = join(base, rel.replace(/^\.\//, ""));
  if (!existsSync(dp)) {
    fail(dir, `data 指向的 ${rel} 不存在`);
    continue;
  }
  const data = readJson(dp);
  if (data.__err) {
    fail(dir, `${rel} 读不动：${data.__err}`);
    continue;
  }

  manifests.push({ m, data });
}

if (bad.length) {
  console.error("模块清单不合格，构建停在这里：");
  for (const b of bad) console.error("  · " + b);
  process.exit(1);
}

mkdirSync(OUT, { recursive: true });
let bytes = 0;
for (const { m, data } of manifests) {
  const body = JSON.stringify(data);
  bytes += body.length;
  writeFileSync(join(OUT, `${m.name}-${m.version}.json`), body);
}
const index = {
  v: 1,
  builtAt: new Date().toISOString(),
  // data 那一项不进索引：它是源里的相对路径，客户端按「名字-版本」取，用不上
  modules: manifests.map(({ m }) => {
    const { data: _drop, ...rest } = m;
    return rest;
  }),
};
writeFileSync(join(OUT, "index.json"), JSON.stringify(index));

console.log(
  `模块：${manifests.length} 个，表共 ${(bytes / 1024).toFixed(1)} KB。` +
    (manifests.length ? "　" + manifests.map(({ m }) => `${m.name}@${m.version}`).join("　") : "")
);
