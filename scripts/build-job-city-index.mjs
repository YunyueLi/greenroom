#!/usr/bin/env node
// Derived public gazetteer: CSC 1.0.4 identities + cn-division 2026.0.0 + GeoNames aliases.
import { readFile, readdir, mkdir, writeFile, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const req = createRequire(join(root, "app-v2/package.json"));
const { pinyin } = req("pinyin-pro");
const data = join(
  dirname(req.resolve("@countrystatecity/countries-browser")),
  "data",
);
const geoPath = process.argv[2];
if (!geoPath)
  throw new Error("Pass the reviewed GeoNames cities15000.txt snapshot");
const geoText = await readFile(geoPath, "utf8");
const expectedGeoSha =
  "a8d68fe8adbec1c44280e5a7e42c5175f723c2ad97dd91d66f0ba103cef43528";
if (createHash("sha256").update(geoText).digest("hex") !== expectedGeoSha)
  throw new Error(
    "GeoNames snapshot changed: review its new version before regenerating",
  );
if (
  JSON.parse(await readFile(join(dirname(data), "../package.json"), "utf8"))
    .version !== "1.0.4"
)
  throw new Error("Review the changed CSC version before regenerating");
const norm = (s) =>
  s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const short = (s) =>
  s.replace(
    /(?:特别行政区|维吾尔自治区|壮族自治区|回族自治区|自治区|自治州|地区|省|市|盟)$/,
    "",
  );
const unique = (xs) => [
  ...new Set(
    xs.filter((x) => typeof x === "string" && x.trim()).map((x) => x.trim()),
  ),
];
const geoByCountry = new Map();
for (const line of geoText.trim().split("\n")) {
  const x = line.split("\t");
  if (x[6] !== "P") continue;
  const row = {
    id: x[0],
    names: unique([x[1], x[2], ...x[3].split(",")]),
    lat: +x[4],
    lon: +x[5],
    population: +x[14],
  };
  const arr = geoByCountry.get(x[8]) ?? [];
  arr.push(row);
  geoByCountry.set(x[8], arr);
}
const geoNames = new Map();
for (const [country, rows] of geoByCountry)
  for (const row of rows)
    for (const name of row.names) {
      const key = country + ":" + norm(name).replaceAll(" ", "");
      const arr = geoNames.get(key) ?? new Set();
      arr.add(row);
      geoNames.set(key, arr);
    }
const searchAliases = (g) =>
  g
    ? unique([
        ...g.names.slice(0, 2),
        ...g.names.filter((x) => /^[\p{Script=Han}\s·]+$/u.test(x)),
      ])
    : [];
const all = [];
let matched = 0;
for (const file of (await readdir(join(data, "states"))).sort()) {
  const country = file.replace(".json", "");
  if (country === "CN") continue;
  const states = JSON.parse(await readFile(join(data, "states", file), "utf8"));
  for (const state of states) {
    let cities;
    try {
      cities = JSON.parse(
        await readFile(
          join(data, "cities", `${country}-${state.iso2}.json`),
          "utf8",
        ),
      );
    } catch (e) {
      if (e.code === "ENOENT") continue;
      throw e;
    }
    for (const city of cities) {
      const names = unique([
        city.name,
        city.native,
        ...Object.values(city.translations ?? {}),
      ]);
      const candidates = new Set(
        names.flatMap((name) => [
          ...(geoNames.get(country + ":" + norm(name).replaceAll(" ", "")) ??
            []),
        ]),
      );
      const nearby = [...candidates].filter(
        (g) =>
          Math.hypot(
            (g.lat - Number(city.latitude)) * 111,
            (g.lon - Number(city.longitude)) *
              111 *
              Math.cos((g.lat * Math.PI) / 180),
          ) <= 2,
      );
      const g = nearby.length === 1 ? nearby[0] : null;
      if (g) matched++;
      // [country, region code, region name, city code, city name, aliases, population]
      all.push([
        country,
        state.iso2,
        state.name,
        String(city.id),
        city.name,
        unique([city.name, ...searchAliases(g), ...names]),
        g?.population ?? 0,
      ]);
    }
  }
}
const china = JSON.parse(
  await readFile(req.resolve("cn-division/dist/code/pca.json"), "utf8"),
);
for (const region of china)
  for (const city of region.ch ?? []) {
    const roman = pinyin(short(city.n), {
      toneType: "none",
      type: "array",
    }).join(" ");
    const names = unique([
      city.n,
      short(city.n),
      roman,
      roman.replaceAll(" ", ""),
    ]);
    const candidates = new Set(
      names.flatMap((name) => [
        ...(geoNames.get("CN:" + norm(name).replaceAll(" ", "")) ?? []),
      ]),
    );
    const g = candidates.size === 1 ? [...candidates][0] : null;
    if (g) matched++;
    all.push([
      "CN",
      String(region.c),
      region.n,
      String(city.c),
      city.n,
      unique([city.n, short(city.n), ...searchAliases(g), ...names]),
      g?.population ?? 0,
    ]);
  }
const buckets = Array.from({ length: 128 }, () => []);
for (const row of all) {
  const keys = new Set(
    row[5].flatMap((name) =>
      norm(name)
        .split(" ")
        .filter(Boolean)
        .map((word) => word.codePointAt(0) % 128),
    ),
  );
  for (const key of keys) buckets[key].push(row);
}
const out = join(root, "app-v2/public/job-cities");
await mkdir(out, { recursive: true });
for (const file of await readdir(out))
  if (/^\d+-[a-f0-9]{12}\.json$/.test(file)) await rm(join(out, file));
const files = {};
let bytes = 0;
for (let i = 0; i < buckets.length; i++) {
  const text = JSON.stringify(buckets[i]);
  const sha = createHash("sha256").update(text).digest("hex");
  const file = `${i}-${sha.slice(0, 12)}.json`;
  await writeFile(join(out, file), text + "\n");
  files[i] = file;
  bytes += Buffer.byteLength(text);
}
await writeFile(
  join(root, "app-v2/src/data/job-city-manifest.json"),
  JSON.stringify({ version: 1, count: all.length, files }, null, 2) + "\n",
);
await writeFile(
  join(out, "manifest.json"),
  JSON.stringify({ version: 1, count: all.length, files }, null, 2) + "\n",
);
await writeFile(
  join(out, "SOURCES.json"),
  JSON.stringify(
    {
      csc: "@countrystatecity/countries-browser@1.0.4",
      china: "cn-division@2026.0.0",
      geonames: {
        url: "https://download.geonames.org/export/dump/cities15000.zip",
        retrieved: "2026-09-08",
        textSha256: createHash("sha256").update(geoText).digest("hex"),
        license: "CC BY 4.0",
      },
      matching:
        "Same country, shared normalized name and <=2km; China canonical names/pinyin require one unambiguous GeoNames record. Unmatched cities retain source names.",
      count: all.length,
      enriched: matched,
      bytes,
    },
    null,
    2,
  ) + "\n",
);
console.log({
  cities: all.length,
  enriched: matched,
  bytes,
  maxShard: Math.max(
    ...buckets.map((x) => Buffer.byteLength(JSON.stringify(x))),
  ),
});
