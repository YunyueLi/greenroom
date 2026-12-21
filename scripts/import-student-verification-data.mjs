#!/usr/bin/env node
/**
 * 生成学生验证所需的只读学校数据。
 *
 * 输入 1：教育部《全国普通高等学校名单》XLS 经 LibreOffice 转出的 CSV。
 * 输入 2：JetBrains/swot 的本地检出目录。
 *
 * 示例：
 *   node scripts/import-student-verification-data.mjs \
 *     --moe-csv /tmp/moe-schools.csv \
 *     --swot-dir /tmp/swot
 *
 * 数据来源：
 * - 教育部，2026-06-18，https://www.moe.gov.cn/jyb_xxgk/s5743/s5744/202606/t20260618_1441074.html
 * - JetBrains/swot，MIT License，固定提交由 --swot-dir 的 HEAD 记录在输出中。
 */

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = join(ROOT, "worker", "src", "commercialization", "data");

function arg(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : "";
}

function csvRows(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(cell.trim());
      cell = "";
    } else if (char === "\n") {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = "";
    } else if (char !== "\r") cell += char;
  }
  if (cell || row.length) {
    row.push(cell.trim());
    rows.push(row);
  }
  return rows;
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function domains(path) {
  return [...new Set(readFileSync(path, "utf8")
    .split(/\r?\n/)
    .map((value) => value.trim().toLowerCase())
    .filter((value) => value && !value.startsWith("#")))]
    .sort();
}

const moeCsv = resolve(arg("--moe-csv"));
const swotDir = resolve(arg("--swot-dir"));
if (!arg("--moe-csv") || !arg("--swot-dir")) {
  throw new Error("必须同时提供 --moe-csv 与 --swot-dir");
}

const moeBytes = readFileSync(moeCsv);
const institutions = csvRows(moeBytes.toString("utf8"))
  .filter((row) => /^\d+$/.test(row[0] || "") && /^\d{10}$/.test(row[2] || ""))
  .map((row) => ({
    id: row[2],
    name: row[1],
    authority: row[3],
    locality: row[4],
    level: row[5],
    ...(row[6] ? { note: row[6] } : {}),
  }));

if (institutions.length !== 2_952) {
  throw new Error(`教育部普通高校数量应为 2952，实际解析到 ${institutions.length}`);
}

const swotCommit = execFileSync("git", ["-C", swotDir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const abused = domains(join(swotDir, "lib", "domains", "abused.txt"));
const stoplist = domains(join(swotDir, "lib", "domains", "stoplist.txt"));

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(join(OUT_DIR, "moe-schools-2026.json"), `${JSON.stringify({
  source: {
    authority: "中华人民共和国教育部",
    title: "全国普通高等学校名单",
    asOf: "2026-06-17",
    publishedAt: "2026-06-18",
    url: "https://www.moe.gov.cn/jyb_xxgk/s5743/s5744/202606/t20260618_1441074.html",
    sha256: sha256(moeBytes),
  },
  institutions,
}, null, 2)}\n`);
writeFileSync(join(OUT_DIR, "academic-domain-denylist.json"), `${JSON.stringify({
  source: {
    project: "JetBrains/swot",
    license: "MIT",
    commit: swotCommit,
    url: `https://github.com/JetBrains/swot/tree/${swotCommit}`,
  },
  abused,
  stoplist,
}, null, 2)}\n`);

console.log(`已写入 ${institutions.length} 所中国普通高校；SWOT abused ${abused.length} 条，stoplist ${stoplist.length} 条。`);
