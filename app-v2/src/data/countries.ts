import type { Lang } from "../i18n";

/** ISO 3166-1 alpha-2 countries and territories, kept as codes so names follow the active locale. */
export const COUNTRY_CODES = [
  "AD", "AE", "AF", "AG", "AI", "AL", "AM", "AO", "AQ", "AR", "AS", "AT", "AU", "AW", "AX", "AZ",
  "BA", "BB", "BD", "BE", "BF", "BG", "BH", "BI", "BJ", "BL", "BM", "BN", "BO", "BQ", "BR", "BS", "BT", "BV", "BW", "BY", "BZ",
  "CA", "CC", "CD", "CF", "CG", "CH", "CI", "CK", "CL", "CM", "CN", "CO", "CR", "CU", "CV", "CW", "CX", "CY", "CZ",
  "DE", "DJ", "DK", "DM", "DO", "DZ", "EC", "EE", "EG", "EH", "ER", "ES", "ET", "FI", "FJ", "FK", "FM", "FO", "FR",
  "GA", "GB", "GD", "GE", "GF", "GG", "GH", "GI", "GL", "GM", "GN", "GP", "GQ", "GR", "GS", "GT", "GU", "GW", "GY",
  "HK", "HM", "HN", "HR", "HT", "HU", "ID", "IE", "IL", "IM", "IN", "IO", "IQ", "IR", "IS", "IT",
  "JE", "JM", "JO", "JP", "KE", "KG", "KH", "KI", "KM", "KN", "KP", "KR", "KW", "KY", "KZ",
  "LA", "LB", "LC", "LI", "LK", "LR", "LS", "LT", "LU", "LV", "LY", "MA", "MC", "MD", "ME", "MF", "MG", "MH", "MK", "ML", "MM", "MN", "MO", "MP", "MQ", "MR", "MS", "MT", "MU", "MV", "MW", "MX", "MY", "MZ",
  "NA", "NC", "NE", "NF", "NG", "NI", "NL", "NO", "NP", "NR", "NU", "NZ", "OM",
  "PA", "PE", "PF", "PG", "PH", "PK", "PL", "PM", "PN", "PR", "PS", "PT", "PW", "PY", "QA",
  "RE", "RO", "RS", "RU", "RW", "SA", "SB", "SC", "SD", "SE", "SG", "SH", "SI", "SJ", "SK", "SL", "SM", "SN", "SO", "SR", "SS", "ST", "SV", "SX", "SY", "SZ",
  "TC", "TD", "TF", "TG", "TH", "TJ", "TK", "TL", "TM", "TN", "TO", "TR", "TT", "TV", "TW", "TZ",
  "UA", "UG", "UM", "US", "UY", "UZ", "VA", "VC", "VE", "VG", "VI", "VN", "VU", "WF", "WS", "YE", "YT", "ZA", "ZM", "ZW",
] as const;

const OVERRIDES: Record<Lang, Partial<Record<string, string>>> = {
  zh: {
    CN: "中国大陆",
    HK: "中国香港特别行政区",
    MO: "中国澳门特别行政区",
    TW: "中国台湾",
  },
  en: {
    CN: "Mainland China",
    HK: "Hong Kong SAR",
    MO: "Macao SAR",
    TW: "Taiwan",
  },
};

export function countryOptions(lang: Lang): Array<{ value: string; label: string }> {
  const locale = lang === "zh" ? "zh-CN" : "en";
  const displayNames = new Intl.DisplayNames([locale], { type: "region" });
  const collator = new Intl.Collator(locale, { sensitivity: "base" });
  return COUNTRY_CODES
    .map((code) => ({ value: code, label: OVERRIDES[lang][code] || displayNames.of(code) || code }))
    .sort((a, b) => collator.compare(a.label, b.label));
}

export function initialCountryCode(lang: Lang, detected?: string | null): string {
  const country = String(detected || "").trim().toUpperCase();
  if ((COUNTRY_CODES as readonly string[]).includes(country)) return country;
  const localeRegion = typeof navigator === "undefined"
    ? ""
    : (navigator.language.match(/[-_]([A-Z]{2})\b/i)?.[1] || "").toUpperCase();
  if ((COUNTRY_CODES as readonly string[]).includes(localeRegion)) return localeRegion;
  return lang === "zh" ? "CN" : "US";
}
