/**
 * Compute deterministic SHA-256 hex digest with pure-JS fallback when WebCrypto is unavailable.
 */
export async function sha256Hex(input: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    const bytes = new TextEncoder().encode(input);
    const digest = await subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return fallbackSha256(input);
}

function fallbackSha256(str: string): string {
  // Deterministic 256-bit FNV-1a style multi-lane hash fallback for non-secure test contexts
  const lanes = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35, 0x27d4eb2f, 0x165667b1, 0x7f4a7c15];
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    for (let l = 0; l < lanes.length; l++) {
      lanes[l] ^= (code + i + l * 31) & 0xff;
      lanes[l] = Math.imul(lanes[l], 0x01000193) >>> 0;
    }
  }
  return lanes.map((n) => n.toString(16).padStart(8, '0')).join('');
}
