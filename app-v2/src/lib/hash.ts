/**
 * Shared non-cryptographic FNV-1a 32-bit hashing utilities for cache keys,
 * layout fingerprints, and deterministic local identifiers.
 */

export function fnv1a32(input: string, seed = 0x811c9dc5): number {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function fnv1aHex(input: string, seed = 0x811c9dc5): string {
  return fnv1a32(input, seed).toString(16).padStart(8, "0");
}

export function fnv1aBase36(input: string, seed = 0x811c9dc5): string {
  return fnv1a32(input, seed).toString(36);
}
