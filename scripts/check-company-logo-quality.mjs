#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { validateLogoAsset, logoResizeArgs } from './lib/company-logo-quality.mjs';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const registry = JSON.parse(readFileSync(join(root, 'config/company-logo-quality.json')));
const rejected = new Set(registry.rejected.map(e => e.sha256));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const approval = (asset, bytes) => ({ asset, sha256: hash(bytes), source: 'regression fixture', review: 'fixture', reviewedAt: '2026-09-08' });
for (const fixture of ['jd-upscaled.png', 'generic-placeholder.png']) {
  const bytes = readFileSync(join(root, 'scripts/fixtures/company-logos', fixture));
  // Both actual incident assets report 128px. Native-looking output dimensions are insufficient.
  assert.equal(bytes.readUInt32BE(16), 128);
  assert.throws(() => validateLogoAsset('fixture.com', approval('fixture.com.png', bytes), bytes, rejected), /previously rejected/);
}
const lowContrast = readFileSync(join(root, 'scripts/fixtures/company-logos/meituan-low-contrast.svg'));
assert.throws(() => validateLogoAsset('fixture.com', approval('fixture.com.svg', lowContrast), lowContrast, rejected), /previously rejected/);
for (const width of [16, 24, 32, 64, 128]) assert.deepEqual(logoResizeArgs(width), []);
assert.deepEqual(logoResizeArgs(256), ['-Z', '128']);
const jd = registry.approved['jd.com'];
assert.equal(jd.asset, 'jd.com.svg');
const jdBytes = readFileSync(join(root, 'app-v2/public/logos', jd.asset));
validateLogoAsset('jd.com', jd, jdBytes, rejected);
assert.throws(() => validateLogoAsset('jd.com', jd, Buffer.concat([jdBytes, Buffer.from(' ')]), rejected), /new visual review/);
for (const payload of ['<script>alert(1)</script>', '<image href="data:image/png;base64,eA=="/>', '<path onload="x()"/>', '<use href="https://example.com/a.svg#b"/>', '<path style="fill:url(https://example.com/a.svg)"/>']) {
  const bytes = Buffer.from(`<svg viewBox="0 0 40 40">${payload}</svg>`);
  assert.throws(() => validateLogoAsset('fixture.com', approval('fixture.com.svg', bytes), bytes, rejected), /self-contained/);
}
console.log('Company logo regression: original upscaled JD, generic placeholder, no-enlargement, changed bytes and unsafe SVG rejected.');
