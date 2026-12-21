#!/usr/bin/env node
/**
 * Build the compact, education-only ROR search index used by student verification.
 *
 * Usage:
 *   node scripts/sync-ror-student-index.mjs /path/to/v2.x-ror-data_schema_v2.json
 *
 * ROR data is published under CC0. Download the current v2.1 JSON dump from:
 * https://ror.readme.io/docs/data-dump
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const input = process.argv[2];
const output = process.argv[3] || join(root, "worker/src/commercialization/data/ror-education-index.json");
if (!input) {
  console.error("Pass the extracted ROR schema v2 JSON file.");
  process.exit(2);
}

const raw = readFileSync(input);
const parsed = JSON.parse(raw.toString("utf8"));
const records = Array.isArray(parsed) ? parsed : Array.isArray(parsed.items) ? parsed.items : [];
const countries = {};
let count = 0;

const text = (value) => String(value || "").normalize("NFKC").trim().replace(/\s+/g, " ");
const normalized = (value) => text(value).toLocaleLowerCase().replace(/[\s·・.,，。()（）'’\-]/g, "");

for (const record of records) {
  if (record?.status !== "active" || !record.types?.includes("education")) continue;
  const location = record.locations?.[0]?.geonames_details || {};
  const country = text(location.country_code).toUpperCase();
  const id = text(record.id).replace(/^https:\/\/ror\.org\//, "");
  const names = (Array.isArray(record.names) ? record.names : [])
    .map((entry) => text(entry?.value))
    .filter(Boolean);
  const displayName = text(record.names?.find((entry) => entry?.types?.includes("ror_display"))?.value) || names[0];
  if (!/^[A-Z]{2}$/.test(country) || !/^0[a-z0-9]{8}$/.test(id) || !displayName) continue;
  const domains = [...new Set((Array.isArray(record.domains) ? record.domains : [])
    .map((domain) => text(domain).toLowerCase())
    .filter(Boolean))];
  const search = [...new Set([displayName, ...names].map(normalized).filter(Boolean))].join("|");
  (countries[country] ||= []).push([
    id,
    displayName,
    text(location.name),
    domains,
    search,
  ]);
  count += 1;
}

for (const entries of Object.values(countries)) {
  entries.sort((left, right) => left[1].localeCompare(right[1], "en", { sensitivity: "base" }));
}

const version = basename(input).match(/v\d+(?:\.\d+)+-\d{4}-\d{2}-\d{2}/)?.[0] || basename(input);
const index = {
  version,
  source: "https://doi.org/10.5281/zenodo.6347574",
  schema: "ROR 2.1",
  source_sha256: createHash("sha256").update(raw).digest("hex"),
  generated_at: new Date().toISOString(),
  institution_count: count,
  countries,
};
writeFileSync(output, `${JSON.stringify(index)}\n`);
console.log(`Wrote ${count.toLocaleString("en-US")} education records across ${Object.keys(countries).length} countries to ${output}`);
