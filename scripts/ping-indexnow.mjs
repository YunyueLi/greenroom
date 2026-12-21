#!/usr/bin/env node
/* ============================================================================
   把地址提交给 IndexNow
   ----------------------------------------------------------------------------
   Bing、Yandex、Seznam、Naver 收这个协议，不用账号（背景见 indexnow-key.mjs）。
   Google 不收，它那边是在 Search Console 里提交 sitemap，人工一次就够。

   什么时候跑：**发布之后**，不能在构建里跑。协议要求钥匙文件已经能在线上取到，
   而且提交的地址得是抓取器现在就能抓到的——发布前跑等于让它们来抓旧版本。

   用法：
     node scripts/ping-indexnow.mjs              # 从线上 sitemap.xml 取地址
     node scripts/ping-indexnow.mjs --dry        # 只打印要提交什么，不发

   地址从线上 sitemap.xml 现取，不在这儿另列一份：sitemap 已经是「哪些地址该被
   收录」的唯一答案，抄一份就会跟它漂。
   ============================================================================ */

import { INDEXNOW_KEY, SITE_HOST } from "./indexnow-key.mjs";

const SITE = `https://${SITE_HOST}`;
const dry = process.argv.includes("--dry");

/* 先确认钥匙文件线上取得到。取不到就别提交：抓取器核对不过会把整批打回，
   而那种失败在日志里看着跟「提交成功」没什么区别。 */
const keyUrl = `${SITE}/${INDEXNOW_KEY}.txt`;
const keyRes = await fetch(keyUrl);
if (!keyRes.ok) {
  console.error(`钥匙文件取不到：${keyUrl} 返回 ${keyRes.status}`);
  console.error(`先把带 IndexNow 钥匙的那一版发上线，再跑这个脚本。`);
  process.exit(1);
}
const served = (await keyRes.text()).trim();
if (served !== INDEXNOW_KEY) {
  console.error(`线上钥匙文件内容跟代码里的不一致：`);
  console.error(`  线上 ${served.slice(0, 40)}`);
  console.error(`  代码 ${INDEXNOW_KEY}`);
  process.exit(1);
}
console.log(`钥匙文件线上核对通过：${keyUrl}`);

/* 地址从线上 sitemap 取 */
const smRes = await fetch(`${SITE}/sitemap.xml`);
if (!smRes.ok) {
  console.error(`取不到 sitemap.xml：${smRes.status}`);
  process.exit(1);
}
const xml = await smRes.text();
const urlList = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
if (!urlList.length) {
  console.error("sitemap.xml 里没有 <loc>，不提交空列表");
  process.exit(1);
}
console.log(`要提交 ${urlList.length} 条：`);
for (const u of urlList) console.log(`  ${u}`);

if (dry) {
  console.log("\n--dry：没有真提交。");
  process.exit(0);
}

const res = await fetch("https://api.indexnow.org/indexnow", {
  method: "POST",
  headers: { "Content-Type": "application/json; charset=utf-8" },
  body: JSON.stringify({
    host: SITE_HOST,
    key: INDEXNOW_KEY,
    keyLocation: keyUrl,
    urlList,
  }),
});

/* 200 是收下了，202 是收下但还在核对钥匙。其余都当失败，把响应体打出来
   ——这个接口的错误信息只在响应体里，状态码本身看不出哪里错。 */
const body = await res.text();
if (res.status === 200 || res.status === 202) {
  console.log(`\nIndexNow 已受理：HTTP ${res.status}${body ? ` ${body}` : ""}`);
} else {
  console.error(`\nIndexNow 提交失败：HTTP ${res.status}\n${body}`);
  process.exit(1);
}
