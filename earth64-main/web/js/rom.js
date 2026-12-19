// The user's Super Mario 64 (USA) ROM: format detection (.z64 / .v64 / .n64), SHA-1 check, and
// a copy remembered in IndexedDB so it is asked for only once. The ROM never leaves the browser.

export const SM64_US_SHA1 = '9bef1128717f958171a4afac3ed78ee2bb4e86ce';

/** Detect byte order from the first word and convert to big-endian .z64. Returns {bytes, format}. */
export function toZ64(input) {
  const b = new Uint8Array(input);
  const w = (b[0] << 24 | b[1] << 16 | b[2] << 8 | b[3]) >>> 0;
  if (w === 0x80371240) return { bytes: b, format: 'z64' };
  const out = new Uint8Array(b.length);
  if (w === 0x37804012) { // .v64: 16-bit byte swapped
    for (let i = 0; i + 1 < b.length; i += 2) { out[i] = b[i + 1]; out[i + 1] = b[i]; }
    return { bytes: out, format: 'v64' };
  }
  if (w === 0x40123780) { // .n64: 32-bit little endian
    for (let i = 0; i + 3 < b.length; i += 4) { out[i] = b[i + 3]; out[i + 1] = b[i + 2]; out[i + 2] = b[i + 1]; out[i + 3] = b[i]; }
    return { bytes: out, format: 'n64' };
  }
  return { bytes: b, format: 'unknown' };
}

// Small SHA-1 for contexts without crypto.subtle (plain http on a LAN IP).
function sha1js(bytes) {
  const ml = bytes.length, nBlocks = ((ml + 8) >> 6) + 1;
  const words = new Uint32Array(nBlocks * 16);
  for (let i = 0; i < ml; i++) words[i >> 2] |= bytes[i] << (24 - (i & 3) * 8);
  words[ml >> 2] |= 0x80 << (24 - (ml & 3) * 8);
  words[nBlocks * 16 - 1] = (ml * 8) >>> 0;
  words[nBlocks * 16 - 2] = Math.floor(ml * 8 / 4294967296);
  let h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe, h3 = 0x10325476, h4 = 0xc3d2e1f0;
  const w = new Uint32Array(80);
  for (let blk = 0; blk < nBlocks; blk++) {
    for (let t = 0; t < 16; t++) w[t] = words[blk * 16 + t];
    for (let t = 16; t < 80; t++) { const v = w[t - 3] ^ w[t - 8] ^ w[t - 14] ^ w[t - 16]; w[t] = (v << 1) | (v >>> 31); }
    let a = h0, b = h1, c = h2, d = h3, e = h4;
    for (let t = 0; t < 80; t++) {
      const f = t < 20 ? (b & c) | (~b & d) : t < 40 ? b ^ c ^ d : t < 60 ? (b & c) | (b & d) | (c & d) : b ^ c ^ d;
      const k = t < 20 ? 0x5a827999 : t < 40 ? 0x6ed9eba1 : t < 60 ? 0x8f1bbcdc : 0xca62c1d6;
      const tmp = (((a << 5) | (a >>> 27)) + f + e + k + w[t]) >>> 0;
      e = d; d = c; c = (b << 30) | (b >>> 2); b = a; a = tmp;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0; h4 = (h4 + e) >>> 0;
  }
  return [h0, h1, h2, h3, h4].map((v) => v.toString(16).padStart(8, '0')).join('');
}

export async function sha1Hex(bytes) {
  if (globalThis.crypto && crypto.subtle) {
    try {
      const d = await crypto.subtle.digest('SHA-1', bytes);
      return Array.from(new Uint8Array(d), (x) => x.toString(16).padStart(2, '0')).join('');
    } catch (e) { /* fall through */ }
  }
  return sha1js(bytes);
}

/** Validate a dropped file's bytes. Returns {ok, bytes (z64), format, sha1, message}. */
export async function checkRom(input) {
  const { bytes, format } = toZ64(input);
  if (format === 'unknown') return { ok: false, format, message: 'This does not look like an N64 ROM (.z64, .v64 or .n64).' };
  const sha1 = await sha1Hex(bytes);
  if (sha1 === SM64_US_SHA1) return { ok: true, bytes, format, sha1, message: `Super Mario 64 (USA)${format !== 'z64' ? `, converted from .${format}` : ''}` };
  const name = new TextDecoder().decode(bytes.subarray(0x20, 0x34)).trim();
  const region = { J: 'the Japanese version', P: 'the European (PAL) version', E: null }[String.fromCharCode(bytes[0x3e])];
  const isSm64 = /SUPER MARIO 64/i.test(name);
  const msg = isSm64 && region ? `This is ${region} of Super Mario 64; Earth 64 needs the USA version.`
    : isSm64 ? 'This Super Mario 64 ROM is modified or a different version; Earth 64 needs the unmodified USA ROM.'
    : `This ROM is "${name || 'unknown'}", not Super Mario 64 (USA).`;
  return { ok: false, format, sha1, message: msg };
}

// ---------------------------------------------------------------- IndexedDB
function db() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('earth64', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction('files', mode);
    const req = fn(t.objectStore('files'));
    t.oncomplete = () => res(req && req.result);
    t.onerror = () => rej(t.error);
  });
}
export async function storeRom(bytes) { try { await tx('readwrite', (s) => s.put(bytes, 'rom')); return true; } catch { return false; } }
export async function loadStoredRom() {
  try {
    const b = await tx('readonly', (s) => s.get('rom'));
    if (!b) return null;
    const bytes = new Uint8Array(b);
    return (await sha1Hex(bytes)) === SM64_US_SHA1 ? bytes : null;
  } catch { return null; }
}
export async function forgetRom() { try { await tx('readwrite', (s) => s.delete('rom')); } catch { /* ignore */ } }
