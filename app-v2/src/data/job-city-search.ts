import manifest from "./job-city-manifest.json";
import {
  cityLocation,
  jobLocationCountries,
  type JobLocationCity,
  type JobLocationRegion,
  type JobLocationValue,
} from "./job-locations";
import type { Lang } from "../i18n";

/** Generated from the same directory identities; only the query's name shard is downloaded. */
export type CityIndexRow = [
  string,
  string,
  string,
  string,
  string,
  string[],
  number,
];
export interface CitySearchResult {
  country: ReturnType<typeof jobLocationCountries>[number];
  region: JobLocationRegion;
  city: JobLocationCity;
  value: JobLocationValue;
  matchedName: string;
  displayName: string;
}
export function normalizeCitySearch(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
export function citySearchShard(query: string): string | null {
  const first = normalizeCitySearch(query).codePointAt(0);
  return first === undefined
    ? null
    : ((manifest.files as Record<string, string>)[String(first % 128)] ?? null);
}
const cache = new Map<string, Promise<CityIndexRow[]>>();
function loadShard(file: string): Promise<CityIndexRow[]> {
  let task = cache.get(file);
  if (task) {
    cache.delete(file);
    cache.set(file, task);
    return task;
  }
  task = (async () => {
    const response = await fetch(`/job-cities/${file}`, {
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error("City directory unavailable");
    const text = await response.text();
    if (text.length > 2_000_000) throw new Error("City directory too large");
    const rows: unknown = JSON.parse(text);
    if (
      !Array.isArray(rows) ||
      rows.some(
        (row) =>
          !Array.isArray(row) ||
          row.length !== 7 ||
          row.slice(0, 5).some((x) => typeof x !== "string") ||
          !Array.isArray(row[5]) ||
          row[5].some((x: unknown) => typeof x !== "string") ||
          typeof row[6] !== "number",
      )
    ) {
      throw new Error("Invalid city directory");
    }
    return rows as CityIndexRow[];
  })();
  cache.set(file, task);
  if (cache.size > 8) cache.delete(cache.keys().next().value!);
  void task.catch(() => {
    if (cache.get(file) === task) cache.delete(file);
  });
  return task;
}
export function findCityResults(
  rows: CityIndexRow[],
  query: string,
  lang: Lang,
  limit = 50,
): { results: CitySearchResult[]; total: number } {
  const needle = normalizeCitySearch(query).replaceAll(" ", "");
  if (!needle) return { results: [], total: 0 };
  const countries = new Map(jobLocationCountries(lang).map((x) => [x.code, x]));
  const matches = rows
    .flatMap((row) => {
      const country = countries.get(row[0]);
      if (!country) return [];
      const names = row[5].filter((name) =>
        normalizeCitySearch(name)
          .split(" ")
          .some((_, i, words) => words.slice(i).join("").startsWith(needle)),
      );
      if (!names.length) return [];
      const exact =
        names.find((name) => name === query.trim()) ??
        names.find(
          (name) => normalizeCitySearch(name).replaceAll(" ", "") === needle,
        );
      return [
        { row, country, matchedName: exact ?? names[0], rank: exact ? 0 : 1 },
      ];
    })
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        b.row[6] - a.row[6] ||
        a.row[4].localeCompare(b.row[4]) ||
        a.row[3].localeCompare(b.row[3]),
    );
  return {
    total: matches.length,
    results: matches.slice(0, limit).map(({ row, country, matchedName }) => {
      const region: JobLocationRegion = { code: row[1], name: row[2] };
      const city: JobLocationCity = {
        code: row[3],
        name: row[4],
        aliases: row[5],
      };
      const englishName = row[5].find((name) => /^[A-Z][A-Za-z '-]+$/.test(name));
      const pinyinName = row[5].find((name) => /^[a-z][a-z'-]+$/.test(name));
      const displayName = lang === "en" && row[0] === "CN"
        ? englishName ?? (pinyinName ? pinyinName[0].toUpperCase() + pinyinName.slice(1) : row[4])
        : row[4];
      return {
        country,
        region,
        city,
        matchedName,
        displayName,
        value: cityLocation(country, region, city),
      };
    }),
  };
}
export async function searchJobCities(query: string, lang: Lang) {
  const file = citySearchShard(query);
  return file
    ? findCityResults(await loadShard(file), query, lang)
    : { results: [], total: 0 };
}
