#!/usr/bin/env node
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const req = createRequire(join(root, "app-v2/package.json"));
const esbuild = req("esbuild");
const { outputFiles } = await esbuild.build({
  entryPoints: [join(root, "app-v2/src/data/job-city-search.ts")],
  bundle: true,
  write: false,
  platform: "node",
  format: "esm",
});
// Pure lookup entry has no runtime dependencies after tree shaking type-only imports.
const { findCityResults, citySearchShard, searchJobCities } = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString("base64")}`
);
const manifest = JSON.parse(
  await readFile(join(root, "app-v2/src/data/job-city-manifest.json"), "utf8"),
);
const index = join(root, "app-v2/public/job-cities");
for (const file of Object.values(manifest.files)) {
  const raw = (await readFile(join(index, file), "utf8")).trimEnd();
  assert.ok(
    file.includes(createHash("sha256").update(raw).digest("hex").slice(0, 12)),
  );
}
assert.equal((await readdir(index)).filter((x) => /^\d+-/.test(x)).length, 128);
const lookup = async (q, lang = "zh") =>
  findCityResults(
    JSON.parse(await readFile(join(index, citySearchShard(q)), "utf8")),
    q,
    lang,
  );
for (const q of ["上海", "Shanghai", "shang hai", "Ｓｈａｎｇｈａｉ"]) {
  const { results } = await lookup(q);
  assert.equal(results[0].country.code, "CN", q);
  assert.equal(results[0].city.code, "3101", q);
  assert.equal(results[0].region.code, "31");
  assert.ok(results[0].value.matchTerms.includes("上海"));
}
for (const [queries, country, id] of [
  [["北京", "Beijing"], "CN", "1101"],
  [["东京", "Tokyo"], "JP", "64500"],
  [["慕尼黑", "Munich"], "DE", "27540"],
  [["旧金山", "San Francisco"], "US", "125809"],
]) {
  for (const q of queries) {
    const { results } = await lookup(q, "en");
    assert.equal(results[0]?.country.code, country, q);
    assert.equal(results[0]?.city.code, id, q);
  }
}
assert.equal((await lookup("Shanghai", "en")).results[0].displayName, "Shanghai");
const london = await lookup("London");
assert.ok(
  new Set(london.results.map((x) => x.country.code)).size > 1,
  "same-name cities remain separate",
);
assert.ok(
  london.results.every(
    (x) => x.region.code && x.value.countryCode && x.value.cityCode,
  ),
);
assert.equal((await lookup("不存在的城市zzq")).results.length, 0);
assert.equal(citySearchShard("  "), null);
assert.deepEqual(findCityResults([], "", "en"), { results: [], total: 0 });
const wide = await lookup("s");
assert.ok(wide.total > 50);
assert.equal(wide.results.length, 50);
let attempts = 0;
const oldFetch = globalThis.fetch;
globalThis.fetch = async () => {
  attempts++;
  if (attempts === 1) return new Response("", { status: 503 });
  return new Response(
    await readFile(join(index, citySearchShard("上海")), "utf8"),
  );
};
await assert.rejects(searchJobCities("上海", "zh"));
assert.equal(
  (await searchJobCities("上海", "zh")).results[0].city.code,
  "3101",
);
assert.equal(attempts, 2, "failed fetch is retryable");
globalThis.fetch = oldFetch;
console.log(
  "City lookup: 128 content-addressed shards; Chinese/English/pinyin/full-width, city identity, homonyms, limits and retry passed.",
);
