import {
  getCitiesOfState,
  getStatesOfCountry,
  type ICity,
  type IState,
} from "@countrystatecity/countries-browser";
import type { Lang } from "../i18n";
import { countryOptions } from "./countries";

export type JobLocationScope = "country" | "region" | "city";

export interface JobLocationValue {
  scope: JobLocationScope;
  countryCode: string;
  countryName: string;
  regionCode?: string;
  regionName?: string;
  cityCode?: string;
  cityName?: string;
  /** 来源尚未全部结构化，这些是兼容旧 location 字符串的确定性别名。 */
  matchTerms: string[];
}

export interface JobLocationRegion {
  code: string;
  name: string;
  native?: string;
  sourceCode?: string;
  aliases?: string[];
}

export interface JobLocationCity {
  code: string;
  name: string;
  native?: string;
  aliases?: string[];
}

interface ChinaNode {
  c: string | number;
  n: string;
  ch?: ChinaNode[];
}

const regionCache = new Map<string, Promise<JobLocationRegion[]>>();
const cityCache = new Map<string, Promise<JobLocationCity[]>>();
let chinaTask: Promise<ChinaNode[]> | undefined;
let pinyinTask: Promise<typeof import("pinyin-pro")["pinyin"]> | undefined;

const CN_SUFFIX = /(?:特别行政区|维吾尔自治区|壮族自治区|回族自治区|自治区|自治州|地区|省|市|盟)$/;

export function shortAreaName(value: string): string {
  return value.trim().replace(CN_SUFFIX, "");
}

function uniqueTerms(values: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const term = String(value ?? "").normalize("NFKC").trim();
    if (!term) continue;
    const key = term.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(term);
  }
  return out;
}

function romanized(value: string, toPinyin: typeof import("pinyin-pro")["pinyin"]): string[] {
  if (!/\p{Script=Han}/u.test(value)) return [];
  const short = shortAreaName(value);
  const spaced = toPinyin(short, { toneType: "none", type: "array" }).join(" ");
  return uniqueTerms([spaced, spaced.replace(/\s+/g, "")]);
}

function loadChina(): Promise<ChinaNode[]> {
  chinaTask ??= import("cn-division/dist/code/pca.json").then((module) => module.default as ChinaNode[]);
  return chinaTask;
}

function loadPinyin(): Promise<typeof import("pinyin-pro")["pinyin"]> {
  pinyinTask ??= import("pinyin-pro").then((module) => module.pinyin);
  return pinyinTask;
}

export function jobLocationCountries(lang: Lang): Array<{ code: string; name: string; english: string }> {
  const english = new Intl.DisplayNames(["en"], { type: "region" });
  return countryOptions(lang).map((country) => ({
    code: country.value,
    name: country.label,
    english: english.of(country.value) || country.value,
  }));
}

export function countryLocation(
  country: { code: string; name: string; english: string },
  descendants: Array<{ name: string; native?: string; code?: string; aliases?: string[] }> = [],
): JobLocationValue {
  const cnTerms = country.code === "CN" ? ["中国", "China"] : [];
  return {
    scope: "country",
    countryCode: country.code,
    countryName: country.name,
    matchTerms: uniqueTerms([
      country.name,
      country.english,
      country.code,
      ...cnTerms,
      ...descendants.flatMap((item) => [item.name, item.native, item.code, ...(item.aliases ?? [])]),
    ]),
  };
}

export function regionLocation(
  country: { code: string; name: string; english: string },
  region: JobLocationRegion,
  descendants: JobLocationCity[] = [],
): JobLocationValue {
  return {
    scope: "region",
    countryCode: country.code,
    countryName: country.name,
    regionCode: region.code,
    regionName: region.name,
    matchTerms: uniqueTerms([
      region.name,
      region.native,
      region.code,
      region.sourceCode,
      shortAreaName(region.name),
      ...(region.aliases ?? []),
      ...descendants.flatMap((item) => [item.name, item.native, ...(item.aliases ?? [])]),
    ]),
  };
}

export function cityLocation(
  country: { code: string; name: string; english: string },
  region: JobLocationRegion,
  city: JobLocationCity,
): JobLocationValue {
  return {
    scope: "city",
    countryCode: country.code,
    countryName: country.name,
    regionCode: region.code,
    regionName: region.name,
    cityCode: city.code,
    cityName: city.name,
    matchTerms: uniqueTerms([
      city.name,
      city.native,
      shortAreaName(city.name),
      ...(city.aliases ?? []),
    ]),
  };
}

export function jobLocationLabel(value: JobLocationValue | null | undefined): string {
  if (!value) return "";
  if (value.cityName) return value.cityName;
  if (value.regionName) return value.regionName;
  return value.countryName;
}

export function jobLocationPathLabel(value: JobLocationValue | null | undefined): string {
  if (!value) return "";
  return uniqueTerms([value.countryName, value.regionName, value.cityName]).join(" / ");
}

function toRegion(state: IState): JobLocationRegion {
  return {
    code: state.iso2,
    name: state.name,
    native: state.native || undefined,
    sourceCode: state.iso3166_2 || undefined,
  };
}

function toCity(city: ICity): JobLocationCity {
  return {
    code: String(city.id),
    name: city.name,
    native: city.native || undefined,
  };
}

/**
 * 国家目录当地就有；只在用户点进某个国家后才按需读该国的省州。
 * 中国大陆优先走内置的 2026 民政部中文目录，不依赖 CDN。
 */
export function loadJobLocationRegions(countryCode: string): Promise<JobLocationRegion[]> {
  const code = countryCode.toUpperCase();
  const cached = regionCache.get(code);
  if (cached) return cached;
  const task = code === "CN"
    ? Promise.all([loadChina(), loadPinyin()]).then(([china, toPinyin]) => china.map((region) => ({
        code: String(region.c),
        name: region.n,
        /* 省级选择需要兼容只写城市的旧岗位地点；中国目录已在内存中，顺手把
           下级城市的中英文别名带进匹配，不额外下载全球城市大表。 */
        aliases: uniqueTerms([
          ...romanized(region.n, toPinyin),
          ...(region.ch ?? []).flatMap((city) => [
            city.n,
            shortAreaName(city.n),
            ...romanized(city.n, toPinyin),
          ]),
        ]),
      })))
    : getStatesOfCountry(code).then((states) => states.map(toRegion));
  regionCache.set(code, task);
  return task;
}

/** 只读当前省/州的城市分片，不下载全球城市大表。 */
export function loadJobLocationCities(countryCode: string, regionCode: string): Promise<JobLocationCity[]> {
  const country = countryCode.toUpperCase();
  const key = `${country}:${regionCode}`;
  const cached = cityCache.get(key);
  if (cached) return cached;
  const task = country === "CN"
    ? Promise.all([loadChina(), loadPinyin()]).then(([china, toPinyin]) => {
        const region = china.find((item) => String(item.c) === regionCode);
        return (region?.ch ?? []).map((city) => ({
          code: String(city.c),
          name: city.n,
          aliases: romanized(city.n, toPinyin),
        }));
      })
    : getCitiesOfState(country, regionCode).then((cities) => cities.map(toCity));
  cityCache.set(key, task);
  return task;
}
