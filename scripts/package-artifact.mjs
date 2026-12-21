#!/usr/bin/env node

import {
  copyFileSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(import.meta.url);
const DEFAULT_ROOT = resolve(dirname(SCRIPT), "..");
const MANIFEST_PATH = "release/artifact-manifest.json";
const KINDS = new Set(["extension-local", "extension-store", "release"]);

function fail(message) {
  throw new Error(message);
}

function cleanRelative(value, label) {
  const normalized = String(value || "").replaceAll("\\", "/");
  if (!normalized || normalized.startsWith("/") || normalized.split("/").some((part) => !part || part === "." || part === "..")) {
    fail(`${label} 不是安全的相对路径：${value}`);
  }
  return normalized;
}

function manifestAt(root) {
  const path = resolve(root, MANIFEST_PATH);
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  if (manifest.version !== 1) fail(`不支持的产物清单版本：${manifest.version}`);
  return manifest;
}

export function artifactSpec(kind, { root = DEFAULT_ROOT } = {}) {
  if (!KINDS.has(kind)) fail(`未知产物类型：${kind}`);
  const manifest = manifestAt(root);
  if (kind.startsWith("extension-")) {
    const store = kind === "extension-store";
    return {
      strictRoots: manifest.extension.strictRoots.map((item) => cleanRelative(item, "strictRoot")),
      files: manifest.extension.files.map((file) => {
        const rel = cleanRelative(file, "extension file");
        return {
          source: `extension/${rel}`,
          target: store ? rel : `extension/${rel}`,
        };
      }),
    };
  }
  return {
    strictRoots: manifest.release.strictRoots.map((item) => cleanRelative(item, "strictRoot")),
    files: manifest.release.files.map(({ source, target }) => ({
      source: cleanRelative(source, "release source"),
      target: cleanRelative(target, "release target"),
    })),
  };
}

function assertRegularPath(root, rel) {
  let cursor = resolve(root);
  const parts = rel.split("/");
  for (const [index, part] of parts.entries()) {
    cursor = join(cursor, part);
    const stat = lstatSync(cursor);
    if (stat.isSymbolicLink()) fail(`产物源路径包含符号链接：${relative(root, cursor)}`);
    if (index === parts.length - 1) {
      if (!stat.isFile()) fail(`产物源不是普通文件：${rel}`);
    } else if (!stat.isDirectory()) {
      fail(`产物源的父路径不是目录：${relative(root, cursor)}`);
    }
  }
}

function inventory(root, relRoot) {
  const found = [];
  const walk = (relDir) => {
    const absolute = resolve(root, relDir);
    const dirStat = lstatSync(absolute);
    if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) fail(`受管目录不是普通目录：${relDir}`);
    for (const entry of readdirSync(absolute, { withFileTypes: true })) {
      const rel = `${relDir}/${entry.name}`.replaceAll("\\", "/");
      const stat = lstatSync(resolve(root, rel));
      if (stat.isSymbolicLink()) fail(`受管目录含符号链接：${rel}`);
      if (stat.isDirectory()) walk(rel);
      else if (stat.isFile()) found.push(rel);
      else fail(`受管目录含非普通文件：${rel}`);
    }
  };
  walk(relRoot);
  return found.sort();
}

function sameMembers(actual, expected, label) {
  const a = [...actual].sort();
  const e = [...expected].sort();
  if (JSON.stringify(a) === JSON.stringify(e)) return;
  const wanted = new Set(e);
  const seen = new Set(a);
  const extra = a.filter((item) => !wanted.has(item));
  const missing = e.filter((item) => !seen.has(item));
  fail(`${label} 与清单不一致；多出=${JSON.stringify(extra)}，缺少=${JSON.stringify(missing)}`);
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: "utf8", ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) fail(`${command} 失败：${(result.stderr || result.stdout || "").trim()}`);
  return result.stdout || "";
}

export function packageArtifact(kind, output, { root = DEFAULT_ROOT } = {}) {
  const repoRoot = resolve(root);
  const destination = resolve(output);
  if (extname(destination) !== ".zip") fail(`产物必须是 .zip：${destination}`);
  const spec = artifactSpec(kind, { root: repoRoot });
  const sources = spec.files.map(({ source }) => source);
  const targets = spec.files.map(({ target }) => target);
  sameMembers(sources, new Set(sources), `${kind} 源文件`);
  sameMembers(targets, new Set(targets), `${kind} 目标文件`);

  for (const strictRoot of spec.strictRoots) {
    const expected = sources.filter((source) => source === strictRoot || source.startsWith(`${strictRoot}/`));
    sameMembers(inventory(repoRoot, strictRoot), expected, `受管目录 ${strictRoot}`);
  }
  for (const source of sources) assertRegularPath(repoRoot, source);

  const stage = mkdtempSync(join(tmpdir(), "greenroom-artifact-"));
  try {
    for (const { source, target } of spec.files) {
      const staged = resolve(stage, target);
      if (!staged.startsWith(resolve(stage) + sep)) fail(`产物目标越界：${target}`);
      mkdirSync(dirname(staged), { recursive: true });
      copyFileSync(resolve(repoRoot, source), staged);
    }
    mkdirSync(dirname(destination), { recursive: true });
    rmSync(destination, { force: true });
    run("zip", ["-q", "-X", "-D", destination, ...targets], { cwd: stage });
    const members = run("unzip", ["-Z1", destination])
      .split(/\r?\n/)
      .filter(Boolean)
      .map((item) => item.replaceAll("\\", "/"));
    sameMembers(members, targets, `${kind} ZIP 成员`);
    return { output: destination, members };
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(SCRIPT)) {
  const [kind, output] = process.argv.slice(2);
  if (!kind || !output) {
    console.error("用法：node scripts/package-artifact.mjs <extension-local|extension-store|release> <output.zip>");
    process.exit(2);
  }
  try {
    const result = packageArtifact(kind, output);
    console.log(`已按精确清单打包 ${kind}：${result.members.length} 个文件 → ${result.output}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
