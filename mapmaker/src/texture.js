// Perfect Dark texture files for a mod's textures/<num>.bin (the form texLoad() reads from the ROM table):
//   byte 0: hasloddata<<7 | iszlib<<6 | numlods
//   then a bit string: format u8, numcolours-1 u8, palette (u16 RGBA5551 each), width u8, height u8,
//   then a 1173 zlib block of one 8-bit palette index per texel (texInflateZlib, src/game/texdecompress.c).
// The port's load buffer is 4096 bytes, and CI8 texels must fit half of TMEM (2048 texels).
import { zip1173 } from './zip.js';

export const TEXFORMAT_RGBA16_CI8 = 0x09;
export const FIRST_MOD_TEXTURE = 0xdb0; // the ROM's table ends at 0xdae; display lists carry 12 bits
export const LAST_MOD_TEXTURE = 0xfff;

const to5551 = (r, g, b) => (((r >> 3) << 11) | ((g >> 3) << 6) | ((b >> 3) << 1) | 1);

/** Median-cut quantisation of RGB pixels to at most n colours. Returns { palette:[[r,g,b]], index:Uint8Array }. */
export function quantize(rgb, count, n = 256) {
  const ids = Array.from({ length: count }, (_, i) => i);
  let boxes = [ids];
  const range = (box) => {
    let best = 0, ch = 0;
    for (let c = 0; c < 3; c++) {
      let lo = 255, hi = 0;
      for (const i of box) { const v = rgb[i * 3 + c]; if (v < lo) lo = v; if (v > hi) hi = v; }
      if (hi - lo > best) { best = hi - lo; ch = c; }
    }
    return { best, ch };
  };
  while (boxes.length < n) {
    let bi = -1, br = 0, bc = 0;
    boxes.forEach((b, i) => { if (b.length < 2) return; const { best, ch } = range(b); if (best > br) { br = best; bi = i; bc = ch; } });
    if (bi < 0 || br < 4) break;
    const b = boxes[bi].sort((p, q) => rgb[p * 3 + bc] - rgb[q * 3 + bc]);
    const mid = b.length >> 1;
    boxes.splice(bi, 1, b.slice(0, mid), b.slice(mid));
  }
  const palette = [], index = new Uint8Array(count);
  boxes.forEach((b, k) => {
    const s = [0, 0, 0];
    for (const i of b) { s[0] += rgb[i * 3]; s[1] += rgb[i * 3 + 1]; s[2] += rgb[i * 3 + 2]; index[i] = k; }
    palette.push(s.map((v) => Math.round(v / b.length)));
  });
  return { palette, index };
}

/** rgb: Uint8Array w*h*3. Returns the .bin bytes. */
export function encodeCI8(rgb, w, h) {
  if (w > 255 || h > 255 || w * h > 2048) throw new Error(`CI8 texture ${w}x${h} too big for TMEM`);
  const { palette, index } = quantize(rgb, w * h);
  const head = Buffer.alloc(1 + 2 + palette.length * 2 + 2);
  let o = 0;
  head[o++] = 0x40 | 1;                 // zlib, 1 lod, no lod data
  head[o++] = TEXFORMAT_RGBA16_CI8;
  head[o++] = palette.length - 1;
  for (const [r, g, b] of palette) { head.writeUInt16BE(to5551(r, g, b), o); o += 2; }
  head[o++] = w; head[o++] = h;
  const out = Buffer.concat([head, zip1173(Buffer.from(index))]);
  if (out.length > 4096) throw new Error(`texture ${w}x${h} is ${out.length} bytes, over the 4 KB load buffer`);
  return out;
}

/**
 * Uncompressed RGBA16 (texInflateNonZlib, TEXCOMPMETHOD_UNCOMPRESSED0): byte 0 = numlods (1), then
 * format:4 width:8 height:8 method:4, then one 5551 texel per 16 bits. No palette, so no lookup-table mode
 * for the renderer to get wrong (CI8 drew through the palette as grey+alpha in the port).
 */
export function encodeRGBA16(rgb, w, h) {
  if (w > 255 || h > 255) throw new Error(`texture ${w}x${h} too big`);
  const out = Buffer.alloc(1 + 3 + w * h * 2);
  out[0] = 0x01;
  out[1] = (0x1 << 4) | (w >> 4);          // TEXFORMAT_RGBA16, width high nibble
  out[2] = ((w & 0xf) << 4) | (h >> 4);
  out[3] = ((h & 0xf) << 4) | 0x0;         // height low nibble, method 0
  for (let i = 0; i < w * h; i++) out.writeUInt16BE(to5551(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]), 4 + 2 * i);
  if (out.length > 4096) throw new Error(`texture ${w}x${h} is ${out.length} bytes, over the 4 KB load buffer`);
  return out;
}

// ---------------------------------------------------------------- PNG (RGB, no filter), for the PC pack
import { deflateSync } from 'node:zlib';
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
// Written as RGBA (colour type 6): the port's reader drew colour type 2 (RGB) as grey + alpha.
export function encodePngRGB(rgb, w, h) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    const o = y * (w * 4 + 1); raw[o] = 0;
    for (let x = 0; x < w; x++) { const s = (y * w + x) * 3, d = o + 1 + x * 4; raw[d] = rgb[s]; raw[d + 1] = rgb[s + 1]; raw[d + 2] = rgb[s + 2]; raw[d + 3] = 255; }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/** Bilinear sample of an RGBA image at pixel coords (centres at +0.5). */
export function sampler(img) {
  const { width: W, height: H, data } = img;
  return (px, py, out, o) => {
    const x = Math.min(W - 1, Math.max(0, px - 0.5)), y = Math.min(H - 1, Math.max(0, py - 0.5));
    const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(W - 1, x0 + 1), y1 = Math.min(H - 1, y0 + 1);
    const fx = x - x0, fy = y - y0;
    for (let c = 0; c < 3; c++) {
      const a = data[(y0 * W + x0) * 4 + c], b = data[(y0 * W + x1) * 4 + c], d = data[(y1 * W + x0) * 4 + c], e = data[(y1 * W + x1) * 4 + c];
      out[o + c] = Math.round((a * (1 - fx) + b * fx) * (1 - fy) + (d * (1 - fx) + e * fx) * fy);
    }
  };
}
