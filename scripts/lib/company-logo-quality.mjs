import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

export const MIN_LOGO_NATIVE_PX = 128;
/** sips -Z also enlarges small sources: omit resizing entirely for those. */
export function logoResizeArgs(nativeWidth) {
  return nativeWidth > MIN_LOGO_NATIVE_PX ? ['-Z', String(MIN_LOGO_NATIVE_PX)] : [];
}
export function validateLogoAsset(domain, entry, bytes, rejected) {
  assert.match(domain, /^[a-z0-9.-]+\.[a-z]{2,}$/);
  assert.ok(entry.asset === `${domain}.svg` || entry.asset === `${domain}.png`, `${domain}: invalid asset name`);
  assert.ok(entry.source && entry.review && entry.reviewedAt, `${domain}: missing visual review/source`);
  const digest = createHash('sha256').update(bytes).digest('hex');
  assert.equal(digest, entry.sha256, `${domain}: changed bytes require a new visual review`);
  assert.ok(!rejected.has(digest), `${domain}: previously rejected asset cannot be republished`);
  if (entry.asset.endsWith('.svg')) {
    const svg = bytes.toString();
    assert.match(svg, /<svg\b/);
    assert.match(svg, /viewBox=/);
    assert.doesNotMatch(svg, /<(?:script|foreignObject|image|iframe)\b|\bon\w+\s*=|(?:href\s*=\s*["'](?!#))|(?:url\(\s*["']?(?!#))|<!ENTITY|@import/i, `${domain}: SVG must be self-contained vector artwork`);
  } else {
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.ok(Math.max(bytes.readUInt32BE(16), bytes.readUInt32BE(20)) >= 128, `${domain}: insufficient bitmap resolution`);
  }
  return digest;
}
