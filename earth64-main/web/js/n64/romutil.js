// ROM helpers: SHA-1, CRC32, BPS apply/create, byte order, the CIC-6102 boot checksum.
// Plain Uint8Array code (browser and Node).

export const USA_SHA1 = '9bef1128717f958171a4afac3ed78ee2bb4e86ce';

export function sha1Hex(bytes) {
  const ml = bytes.length;
  const withPad = ((ml + 9 + 63) >> 6) << 6;
  const m = new Uint8Array(withPad);
  m.set(bytes);
  m[ml] = 0x80;
  const dv = new DataView(m.buffer);
  const bits = ml * 8;
  dv.setUint32(withPad - 8, Math.floor(bits / 0x100000000));
  dv.setUint32(withPad - 4, bits >>> 0);
  let h0 = 0x67452301, h1 = 0xEFCDAB89, h2 = 0x98BADCFE, h3 = 0x10325476, h4 = 0xC3D2E1F0;
  const w = new Uint32Array(80);
  for (let off = 0; off < withPad; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
    for (let i = 16; i < 80; i++) { const x = w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]; w[i] = (x << 1) | (x >>> 31); }
    let a = h0, b = h1, c = h2, d = h3, e = h4;
    for (let i = 0; i < 80; i++) {
      let f, k;
      if (i < 20) { f = (b & c) | (~b & d); k = 0x5A827999; }
      else if (i < 40) { f = b ^ c ^ d; k = 0x6ED9EBA1; }
      else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8F1BBCDC; }
      else { f = b ^ c ^ d; k = 0xCA62C1D6; }
      const t = (((a << 5) | (a >>> 27)) + f + e + k + w[i]) >>> 0;
      e = d; d = c; c = (b << 30) | (b >>> 2); b = a; a = t;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0; h4 = (h4 + e) >>> 0;
  }
  return [h0, h1, h2, h3, h4].map((h) => (h >>> 0).toString(16).padStart(8, '0')).join('');
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(buf, start = 0, end = buf.length) {
  let c = 0xFFFFFFFF;
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

// Any of the three dump byte orders -> big-endian .z64 (a copy). -> { rom, order }
export function toZ64(bytes) {
  const b = new Uint8Array(bytes);
  const m = (b[0] << 24 | b[1] << 16 | b[2] << 8 | b[3]) >>> 0;
  if (m === 0x80371240) return { rom: b, order: 'z64' };
  if (m === 0x37804012) { for (let i = 0; i + 1 < b.length; i += 2) { const t = b[i]; b[i] = b[i + 1]; b[i + 1] = t; } return { rom: b, order: 'v64' }; }
  if (m === 0x40123780) {
    for (let i = 0; i + 3 < b.length; i += 4) { const t0 = b[i], t1 = b[i + 1]; b[i] = b[i + 3]; b[i + 1] = b[i + 2]; b[i + 2] = t1; b[i + 3] = t0; }
    return { rom: b, order: 'n64' };
  }
  return { rom: null, order: 'unknown' };
}

// The CIC-6102 checksum over 0x1000..0x101000, written to 0x10 / 0x14.
export function fixCrc6102(rom) {
  const dv = new DataView(rom.buffer, rom.byteOffset, rom.byteLength);
  const SEED = 0xF8CA4DDC;
  let t1 = SEED, t2 = SEED, t3 = SEED, t4 = SEED, t5 = SEED, t6 = SEED;
  for (let i = 0x1000; i < 0x101000; i += 4) {
    const d = i + 3 < rom.length ? dv.getUint32(i) : 0;
    if (((t6 + d) >>> 0) < t6) t4 = (t4 + 1) >>> 0;
    t6 = (t6 + d) >>> 0;
    t3 = (t3 ^ d) >>> 0;
    const r = ((d << (d & 0x1F)) | (d >>> ((32 - (d & 0x1F)) & 0x1F))) >>> 0;
    t5 = (t5 + r) >>> 0;
    if (t2 > d) t2 = (t2 ^ r) >>> 0;
    else t2 = (t2 ^ (t6 ^ d)) >>> 0;
    t1 = (t1 + ((t5 ^ d) >>> 0)) >>> 0;
  }
  const crc1 = (t6 ^ t4 ^ t3) >>> 0, crc2 = (t5 ^ t2 ^ t1) >>> 0;
  dv.setUint32(0x10, crc1);
  dv.setUint32(0x14, crc2);
  return [crc1, crc2];
}

// ---- BPS ---------------------------------------------------------------------------------------

class Writer {
  constructor(size) { this.buf = new Uint8Array(size); this.n = 0; }
  grow(k) { if (this.n + k > this.buf.length) { const b = new Uint8Array(Math.max(this.buf.length * 2, this.n + k)); b.set(this.buf.subarray(0, this.n)); this.buf = b; } }
  byte(v) { this.grow(1); this.buf[this.n++] = v; }
  bytes(b) { this.grow(b.length); this.buf.set(b, this.n); this.n += b.length; }
  num(v) {
    for (;;) {
      const x = v % 128;
      v = Math.floor(v / 128);
      if (v === 0) { this.byte(0x80 | x); break; }
      this.byte(x);
      v--;
    }
  }
  u32le(v) { this.byte(v & 0xFF); this.byte((v >>> 8) & 0xFF); this.byte((v >>> 16) & 0xFF); this.byte((v >>> 24) & 0xFF); }
  done() { return this.buf.slice(0, this.n); }
}

const SOURCE_READ = 0, TARGET_READ = 1, SOURCE_COPY = 2, TARGET_COPY = 3;
const KEY = 8;
const rd32le = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;

export function createBps(source, target) {
  const w = new Writer(1 << 20);
  for (const c of 'BPS1') w.byte(c.charCodeAt(0));
  w.num(source.length); w.num(target.length); w.num(0);
  const BITS = 22, index = new Int32Array(1 << BITS).fill(-1);
  const hash = (b, i) => (Math.imul(rd32le(b, i), 0x9E3779B1) ^ Math.imul(rd32le(b, i + 4), 0x85EBCA77)) >>> (32 - BITS);
  for (let i = 0; i + KEY <= source.length; i += 4) { const h = hash(source, i); if (index[h] < 0) index[h] = i; }
  let pos = 0, literal = 0, sourceRel = 0, targetRel = 0;
  const action = (type, len) => w.num(((len - 1) * 4) + type);
  const flushLiteral = () => {
    if (!literal) return;
    action(TARGET_READ, literal);
    w.bytes(target.subarray(pos - literal, pos));
    literal = 0;
  };
  const eq8 = (at) => { for (let k = 0; k < KEY; k++) if (source[at + k] !== target[pos + k]) return false; return true; };
  while (pos < target.length) {
    let same = 0;
    while (pos + same < target.length && pos + same < source.length && source[pos + same] === target[pos + same]) same++;
    if (same >= 4) { flushLiteral(); action(SOURCE_READ, same); pos += same; continue; }
    let best = 0, bestAt = -1;
    if (pos + KEY <= target.length) {
      const at = index[hash(target, pos)];
      if (at >= 0 && at + KEY <= source.length && eq8(at)) {
        let n = 0;
        while (pos + n < target.length && at + n < source.length && source[at + n] === target[pos + n]) n++;
        best = n; bestAt = at;
      }
    }
    if (pos > 0) {
      const b = target[pos - 1];
      let run = 0;
      while (pos + run < target.length && target[pos + run] === b) run++;
      if (run >= 32 && run > best) {
        flushLiteral();
        action(TARGET_COPY, run);
        const d = (pos - 1) - targetRel;
        w.num((Math.abs(d) * 2) + (d < 0 ? 1 : 0));
        targetRel = pos - 1 + run;
        pos += run;
        continue;
      }
    }
    if (best >= 16) {
      flushLiteral();
      action(SOURCE_COPY, best);
      const d = bestAt - sourceRel;
      w.num((Math.abs(d) * 2) + (d < 0 ? 1 : 0));
      sourceRel = bestAt + best;
      pos += best;
      continue;
    }
    literal++;
    pos++;
  }
  flushLiteral();
  w.u32le(crc32(source));
  w.u32le(crc32(target));
  const body = w.done();
  const out = new Uint8Array(body.length + 4);
  out.set(body);
  const c = crc32(body);
  out[body.length] = c & 0xFF; out[body.length + 1] = (c >>> 8) & 0xFF; out[body.length + 2] = (c >>> 16) & 0xFF; out[body.length + 3] = c >>> 24;
  return out;
}

export function applyBps(source, patch) {
  const magic = String.fromCharCode(patch[0], patch[1], patch[2], patch[3]);
  if (magic !== 'BPS1') throw new Error('not a BPS patch');
  if (crc32(patch, 0, patch.length - 4) !== rd32le(patch, patch.length - 4)) throw new Error('the BPS patch is damaged');
  let p = 4;
  const num = () => { let data = 0, shift = 1; for (;;) { const x = patch[p++]; data += (x & 0x7F) * shift; if (x & 0x80) break; shift *= 128; data += shift; } return data; };
  const sourceSize = num(), targetSize = num(), meta = num();
  p += meta;
  if (source.length !== sourceSize || crc32(source) !== rd32le(patch, patch.length - 12)) {
    throw new Error('the base patch is for a different ROM (expected Super Mario 64 (USA))');
  }
  const out = new Uint8Array(targetSize);
  let o = 0, sRel = 0, tRel = 0;
  const end = patch.length - 12;
  while (p < end) {
    const d = num(), type = d & 3, len = Math.floor(d / 4) + 1;
    if (type === SOURCE_READ) { out.set(source.subarray(o, o + len), o); o += len; }
    else if (type === TARGET_READ) { out.set(patch.subarray(p, p + len), o); p += len; o += len; }
    else {
      const off = num(), delta = (off & 1 ? -1 : 1) * Math.floor(off / 2);
      if (type === SOURCE_COPY) { sRel += delta; out.set(source.subarray(sRel, sRel + len), o); sRel += len; o += len; }
      else { tRel += delta; for (let i = 0; i < len; i++) out[o++] = out[tRel++]; }
    }
  }
  if (crc32(out) !== rd32le(patch, patch.length - 8)) throw new Error('the patched base ROM does not match (damaged patch?)');
  return out;
}
