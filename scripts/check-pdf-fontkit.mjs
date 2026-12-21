#!/usr/bin/env node
// Static fonts do not reach the variable TrueType encoding path that requires
// an actual buffer, rather than a byte count, in restructure's EncodeStream.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const require = createRequire(new URL('../app-v2/package.json', import.meta.url));
const { woff2Decode } = await import(pathToFileURL(require.resolve('woff-lib/woff2/decode')));
const source = await readFile(require.resolve('@fontsource-variable/noto-serif-sc/files/noto-serif-sc-latin-wght-normal.woff2'));
const bytes = await woff2Decode(source);
const dist = process.env.GR_FONTKIT_TEST_DIST || dirname(require.resolve('fontkit'));
for (const entry of ['browser-module.mjs', 'browser.cjs', 'module.mjs', 'main.cjs']) {
  const api = await import(pathToFileURL(join(dist, entry)));
  const create = api.create || api.default.create;
  for (const weight of [400, 700]) {
    const label = `${entry}, weight ${weight}`;
    const variable = create(bytes);
    assert(variable.variationAxes.wght, `${label}: fixture must contain a TrueType weight axis`);
    const font = variable.getVariation({ wght: weight });
    assert(font.directory.tables.glyf, `${label}: fixture must use TrueType outlines`);
    const subset = font.createSubset();
    for (const glyph of font.layout('Resume AVATAR 2026').glyphs) subset.includeGlyph(glyph);
    let encoded;
    assert.doesNotThrow(() => { encoded = subset.encode(); }, `${label}: variable subset encoding must succeed`);
    assert(encoded instanceof Uint8Array && encoded.byteLength > 100, `${label}: subset must contain encoded font data`);
    const decoded = create(encoded);
    assert(decoded.numGlyphs >= 10, `${label}: encoded subset must be parseable and retain its glyphs`);
  }
}
console.log('Variable TrueType PDF subsets pass in all four fontkit runtimes (400/700).');
