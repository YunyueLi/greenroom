import { defineConfig, type ViteDevServer } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { devExamplesBoundary } from "../scripts/lib/dev-examples.mjs";

type LocalInstitution = {
  id: string;
  source: "moe-cn-2026" | "ror-v2";
  name: string;
  country: string;
  country_name: string;
  locality: string;
  level: string;
  school_email_supported: boolean;
  school_email_domains: string[];
  institution_token: string;
};

type MoeSchool = { id?: string; name?: string; locality?: string; level?: string };
type MoeCatalog = { institutions?: MoeSchool[] };
type RorIndexEntry = [string, string, string, string[], string];
type RorIndex = { countries?: Record<string, RorIndexEntry[]> };
type DomainDenylist = { abused?: string[]; stoplist?: string[] };
type RorApiName = { types?: string[]; value?: string };
type RorApiItem = {
  id?: string;
  status?: string;
  types?: string[];
  names?: RorApiName[];
  domains?: unknown[];
  locations?: Array<{ geonames_details?: { country_code?: string; country_name?: string; name?: string } }>;
};

function normalizeInstitutionQuery(value: string) {
  return value.normalize("NFKC").trim().toLocaleLowerCase().replace(/[\s·・.,，。()（）'’\-]/g, "");
}

function rorName(item: RorApiItem) {
  const names = Array.isArray(item?.names) ? item.names : [];
  return names.find((name) => name.types?.includes("ror_display"))?.value
    || names.find((name) => name.types?.includes("label"))?.value
    || "";
}

/**
 * 只服务本地商业化评审的学校目录。
 *
 * 生产产品仍由 Worker 鉴权、签名 institution_token 并执行最终资格判定；这里仅让
 * 本地隔离评审页使用同一份教育部 2,952 校快照和 ROR v2，而不是塞一条“复旦大学”
 * 假数据。`apply: serve` 保证它不会进入构建产物或线上路由。
 */
function localStudentDirectory() {
  const moe = JSON.parse(readFileSync(path.resolve(__dirname, "../worker/src/commercialization/data/moe-schools-2026.json"), "utf8")) as MoeCatalog;
  const rorIndex = JSON.parse(readFileSync(path.resolve(__dirname, "../worker/src/commercialization/data/ror-education-index.json"), "utf8")) as RorIndex;
  const denied = JSON.parse(readFileSync(path.resolve(__dirname, "../worker/src/commercialization/data/academic-domain-denylist.json"), "utf8")) as DomainDenylist;
  const deniedDomains = new Set<string>([...(denied.abused || []), ...(denied.stoplist || [])]);
  const allowedSchoolDomain = (domain: string) => ![...deniedDomains]
    .some((blocked) => domain === blocked || domain.endsWith(`.${blocked}`));
  const intlCache = new Map<string, { expires: number; institutions: LocalInstitution[] }>();
  const send = (response: ServerResponse, status: number, body: unknown) => {
    response.statusCode = status;
    response.setHeader("Content-Type", "application/json; charset=utf-8");
    response.setHeader("Cache-Control", "no-store");
    response.end(JSON.stringify(body));
  };

  return {
    name: "greenroom-local-student-directory",
    apply: "serve" as const,
    configureServer(server: ViteDevServer) {
      server.middlewares.use(async (request: IncomingMessage, response: ServerResponse, next: () => void) => {
        const url = new URL(request.url || "/", "http://127.0.0.1");
        if (url.pathname !== "/__local/student/institutions") return next();
        const query = String(url.searchParams.get("q") || "").normalize("NFKC").trim().slice(0, 100);
        const legacyMarket = String(url.searchParams.get("market") || "").toLowerCase();
        const country = String(url.searchParams.get("country") || (legacyMarket === "cn" ? "CN" : ""))
          .trim().toUpperCase();
        if (!/^[A-Z]{2}$/.test(country)) return send(response, 400, { ok: false, error: "bad-country" });
        if (query.length < 2) return send(response, 400, { ok: false, error: "query-too-short" });

        if (country === "CN") {
          const normalized = normalizeInstitutionQuery(query);
          const institutions = (moe.institutions || [])
            .filter((school) => normalizeInstitutionQuery(String(school.name || "")).includes(normalized))
            .slice(0, 10)
            .map((school): LocalInstitution => ({
              id: String(school.id),
              source: "moe-cn-2026",
              name: String(school.name),
              country: "CN",
              country_name: "中国大陆",
              locality: String(school.locality || ""),
              level: String(school.level || ""),
              school_email_supported: false,
              school_email_domains: [],
              institution_token: `local-review:${school.id}`,
            }));
          return send(response, 200, { ok: true, institutions, source_available: true });
        }

        const wanted = normalizeInstitutionQuery(query);
        const indexed = (Array.isArray(rorIndex.countries?.[country]) ? rorIndex.countries[country] : [])
          .map((entry) => {
            const display = normalizeInstitutionQuery(String(entry[1] || ""));
            const aliases = String(entry[4] || "").split("|");
            let score = Number.POSITIVE_INFINITY;
            if (display === wanted) score = 0;
            else if (display.startsWith(wanted)) score = 1;
            else if (aliases.some((alias) => alias === wanted)) score = 2;
            else if (aliases.some((alias) => alias.startsWith(wanted))) score = 3;
            else if (aliases.some((alias) => alias.includes(wanted))) score = 4;
            return { entry, score };
          })
          .filter((candidate) => Number.isFinite(candidate.score))
          .sort((left, right) => left.score - right.score ||
            String(left.entry[1]).length - String(right.entry[1]).length ||
            String(left.entry[1]).localeCompare(String(right.entry[1]), "en", { sensitivity: "base" }))
          .slice(0, 10)
          .map(({ entry }): LocalInstitution => {
            const schoolEmailDomains = (Array.isArray(entry[3]) ? entry[3] : [])
              .map((domain: unknown) => String(domain || "").trim().toLowerCase())
              .filter((domain: string) => domain && allowedSchoolDomain(domain));
            return {
              id: String(entry[0]),
              source: "ror-v2",
              name: String(entry[1]),
              country,
              country_name: "",
              locality: String(entry[2] || ""),
              level: "education",
              school_email_supported: schoolEmailDomains.length > 0,
              school_email_domains: schoolEmailDomains,
              institution_token: `local-review:${String(entry[0])}`,
            };
          });
        if (indexed.length) {
          return send(response, 200, { ok: true, institutions: indexed, source_available: true });
        }

        const cacheKey = `${country}:${query.toLocaleLowerCase()}`;
        const cached = intlCache.get(cacheKey);
        if (cached && cached.expires > Date.now()) {
          return send(response, 200, { ok: true, institutions: cached.institutions, source_available: true });
        }
        try {
          const target = new URL("https://api.ror.org/v2/organizations");
          target.searchParams.set("query", query);
          target.searchParams.set(
            "filter",
            `types:education,locations.geonames_details.country_code:${country}`,
          );
          const upstream = await fetch(target, {
            headers: { accept: "application/json", "user-agent": "Greenroom/1.0 local student directory" },
            signal: AbortSignal.timeout(4_000),
          });
          if (!upstream.ok) return send(response, 503, { ok: false, error: "school-source-unavailable" });
          const body = await upstream.json() as { items?: RorApiItem[] };
          const institutions = (Array.isArray(body?.items) ? body.items : [])
            .filter((item) => item?.status === "active" && item.types?.includes("education") &&
              String(item.locations?.[0]?.geonames_details?.country_code || "").toUpperCase() === country)
            .slice(0, 10)
            .map((item): LocalInstitution => {
              const location = item.locations?.[0]?.geonames_details || {};
              const id = String(item.id || "").replace(/^https:\/\/ror\.org\//, "");
              const schoolEmailDomains = (Array.isArray(item.domains) ? item.domains : [])
                .map((domain: unknown) => String(domain || "").trim().toLowerCase())
                .filter((domain: string) => domain && allowedSchoolDomain(domain));
              return {
                id,
                source: "ror-v2",
                name: String(rorName(item)),
                country: String(location.country_code || ""),
                country_name: String(location.country_name || ""),
                locality: String(location.name || ""),
                level: "education",
                school_email_supported: schoolEmailDomains.length > 0,
                school_email_domains: schoolEmailDomains,
                institution_token: `local-review:${id}`,
              };
            })
            .filter((institution: LocalInstitution) => institution.id && institution.name);
          intlCache.set(cacheKey, { expires: Date.now() + 10 * 60_000, institutions });
          return send(response, 200, { ok: true, institutions, source_available: true });
        } catch {
          return send(response, 503, { ok: false, error: "school-source-unavailable" });
        }
      });
    },
  };
}

const ATLAS_INDUSTRY_A = new Set([
  "ind-consumer-subs.ts",
  "ind-pharma-subs.ts",
  "ind-electronics-subs.ts",
  "ind-finance-subs.ts",
  "ind-manufacturing-subs.ts",
  "ind-energy-subs.ts",
  "ind-construction-subs.ts",
  "ind-automotive-subs.ts",
  "ind-media-subs.ts",
]);

const ATLAS_INDUSTRY_B = new Set([
  "ind-telecom-fintech.ts",
  "ind-logistics-energy.ts",
  "ind-legal-trade-hr.ts",
  "ind-hospitality-retail-public.ts",
  "ind-insurance-agri.ts",
  "ind-construction-auto.ts",
  "ind-education-subs.ts",
  "ind-logistics-subs.ts",
  "ind-public-subs.ts",
  "ind-profsvc-subs.ts",
]);

function manualChunk(id: string) {
  const normalized = id.split(path.sep).join("/");
  const file = path.posix.basename(normalized);

  /* 岗位地图的纯数据原先聚成 1.27 MB。按数据域拆开后仍只在地图或作战室加载，
     同时让每一支都留在 500 KB 卡口以内。 */
  if (/\/src\/data\/iv-part\d+\.ts$/.test(normalized)) return "atlas-interviews";
  if (/\/src\/data\/map-[^/]+\.ts$/.test(normalized)) return "atlas-maps";
  if (ATLAS_INDUSTRY_A.has(file)) return "atlas-industries-a";
  if (ATLAS_INDUSTRY_B.has(file)) return "atlas-industries-b";
  if (["atlas.ts", "atlas-crosswalk.ts", "atlas-interview.ts"].includes(file)) return "atlas-core";

  /* 岗位目录既被 @ 引用和命令面板使用，也被地图使用；单独放一支可以稳定复用，
     不会因某个路由增删几行就复制进多个页面包。 */
  if (normalized.endsWith("/src/data/roles.ts")) return "role-catalog";
  if (normalized.endsWith("/src/i18n.tsx")) return "app-i18n";

  /* 公共依赖按职责归拢。头像只归默认 pixel-art 和生成核心；其余风格继续保持各自
     的动态包，选择哪套才下载哪套。 */
  if (
    /\/node_modules\/(react|react-dom|scheduler|react-router|react-router-dom)\//.test(normalized) ||
    normalized.includes("/node_modules/@remix-run/router/")
  ) return "vendor-react";
  if (
    normalized.includes("/node_modules/@radix-ui/") ||
    normalized.includes("/node_modules/@floating-ui/") ||
    normalized.includes("/node_modules/react-remove-scroll") ||
    normalized.includes("/node_modules/react-style-singleton/") ||
    normalized.includes("/node_modules/use-sidecar/") ||
    normalized.includes("/node_modules/use-callback-ref/") ||
    normalized.includes("/node_modules/aria-hidden/") ||
    normalized.includes("/node_modules/get-nonce/")
  ) return "vendor-overlays";
  if (
    normalized.includes("/node_modules/@dicebear/core/") ||
    normalized.includes("/node_modules/@dicebear/pixel-art/")
  ) return "vendor-avatar-core";
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), localStudentDirectory(), devExamplesBoundary(__dirname)],
  build: {
    /* check-bundle.mjs 从 manifest 还原入口的静态依赖，不靠文件名猜首屏。 */
    manifest: true,
    /* Never base64-inline unicode-range font subsets into CSS; keep Vite's default 4KB limit for other assets. */
    assetsInlineLimit: (filePath) => (/\.(woff2?|otf|ttf|eot)$/i.test(filePath) ? false : undefined),
    rollupOptions: {
      output: {
        manualChunks: manualChunk,
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
  server: {
    /* 5347：仓库说明和 scripts/check-*.mjs 全都按这个端口来（脚本里写死 GR_BASE
       默认值）。这里配别的端口，npm run dev 起来的服务验收脚本一个都连不上。 */
    port: 5347,
    host: true,
    strictPort: false,
  },
});
