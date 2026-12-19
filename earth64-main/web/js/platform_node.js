// Node platform helpers for web/js/geo (and part C's tools): fetch with a disk cache, JPEG/PNG
// decode (vendored jpeg-js + a small PNG codec on node:zlib), PNG encode, scene save/load.
//
//   import { nodePlatform, saveScene, loadScene } from '../web/js/platform_node.js';
//   const platform = nodePlatform({ cacheDir: 'out/cache' });

import { createHash } from 'node:crypto';
import { inflateSync, deflateSync } from 'node:zlib';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decode as decodeJpegJs } from '../vendor/jpeg-js/decoder.js';
import { sceneToFiles, sceneFromFiles } from './geo/scene_io.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_CACHE_DIR = process.env.EARTH64_CACHE || path.resolve(HERE, '../../out/cache');
const UA = 'earth64-scene-fetch/1.0 (open-source level generator)';

// ---------------------------------------------------------------- PNG codec
const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

export function decodePng(bytes) {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (!b.subarray(0, 8).equals(PNG_SIG)) throw new Error('not a PNG');
  let off = 8, w = 0, h = 0, depth = 8, ctype = 0, interlace = 0, palette = null, trns = null;
  const idat = [];
  while (off < b.length) {
    const len = b.readUInt32BE(off), type = b.toString('latin1', off + 4, off + 8);
    const data = b.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); depth = data[8]; ctype = data[9]; interlace = data[12]; }
    else if (type === 'PLTE') palette = data;
    else if (type === 'tRNS') trns = data;
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  if (interlace) throw new Error('interlaced PNG not supported');
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ctype];
  const bpp = Math.max(1, (ch * depth) >> 3);
  const stride = (w * ch * depth + 7) >> 3;
  const raw = inflateSync(Buffer.concat(idat));
  const px = new Uint8Array(stride * h);
  let prev = new Uint8Array(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const cur = px.subarray(y * stride, (y + 1) * stride);
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0, up = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      let v = line[i];
      if (f === 1) v += a; else if (f === 2) v += up; else if (f === 3) v += (a + up) >> 1;
      else if (f === 4) { const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? up : c; }
      cur[i] = v & 255;
    }
    prev = cur;
  }
  const out = new Uint8ClampedArray(w * h * 4);
  const sample = (row, i) => {
    if (depth === 8) return row[i];
    if (depth === 16) return row[i * 2];
    const perByte = 8 / depth, byte = row[Math.floor(i / perByte)], shift = (perByte - 1 - (i % perByte)) * depth;
    return (byte >> shift) & ((1 << depth) - 1);
  };
  const scale = depth < 8 && ctype !== 3 ? 255 / ((1 << depth) - 1) : 1;
  for (let y = 0; y < h; y++) {
    const row = px.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (ctype === 3) {
        const idx = sample(row, x);
        out[o] = palette[idx * 3]; out[o + 1] = palette[idx * 3 + 1]; out[o + 2] = palette[idx * 3 + 2];
        out[o + 3] = trns && idx < trns.length ? trns[idx] : 255;
      } else if (ctype === 0 || ctype === 4) {
        const g = sample(row, x * ch) * scale;
        out[o] = out[o + 1] = out[o + 2] = g; out[o + 3] = ctype === 4 ? sample(row, x * ch + 1) : 255;
      } else {
        out[o] = sample(row, x * ch); out[o + 1] = sample(row, x * ch + 1); out[o + 2] = sample(row, x * ch + 2);
        out[o + 3] = ctype === 6 ? sample(row, x * ch + 3) : 255;
      }
    }
  }
  return { width: w, height: h, data: out };
}

export function encodePng(img) {
  const { width: w, height: h, data } = img;
  const stride = w * 4;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = 2; // "up" filter compresses photos a bit better than none
    for (let i = 0; i < stride; i++) {
      const v = data[y * stride + i], up = y ? data[(y - 1) * stride + i] : 0;
      raw[y * (stride + 1) + 1 + i] = (v - up) & 255;
    }
  }
  const chunk = (type, body) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(body.length);
    const tb = Buffer.concat([Buffer.from(type, 'latin1'), body]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(tb));
    return Buffer.concat([len, tb, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return new Uint8Array(Buffer.concat([PNG_SIG, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]));
}

export function decodeImageBytes(bytes) {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return decodePng(bytes);
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    const r = decodeJpegJs(bytes, { useTArray: true, formatAsRGBA: true });
    return { width: r.width, height: r.height, data: new Uint8ClampedArray(r.data.buffer, r.data.byteOffset, r.data.byteLength) };
  }
  throw new Error('unknown image format');
}

// ---------------------------------------------------------------- platform
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function nodePlatform({ cacheDir = DEFAULT_CACHE_DIR, offline = false, log = () => {} } = {}) {
  return {
    name: 'node',
    log,
    /**
     * Fetch bytes. opts: {method, body, headers, cache: true|false, retries}. Throws Error with .status
     * on HTTP errors. Successful responses are cached on disk under cacheDir keyed by url+body.
     */
    async fetchBytes(url, opts = {}) {
      const range = opts.headers && opts.headers.Range;
      const key = createHash('sha1').update(url + '\n' + (opts.body || '') + (range ? '\nrange ' + range : '')).digest('hex');
      const file = path.join(cacheDir, key.slice(0, 2), key);
      if (opts.cache !== false && existsSync(file)) return new Uint8Array(await readFile(file));
      if (opts.cache !== false && existsSync(file + '.404')) { const e = new Error(`HTTP 404 for ${url} (cached)`); e.status = 404; throw e; }
      if (offline) { const e = new Error('offline and not cached: ' + url); e.status = 0; throw e; }
      const retries = opts.retries ?? 2;
      let lastErr;
      for (let attempt = 0; attempt <= retries; attempt++) {
        try {
          const res = await fetch(url, {
            method: opts.method || 'GET', body: opts.body,
            headers: { 'User-Agent': UA, ...(opts.headers || {}) },
            signal: opts.signal ? AbortSignal.any([AbortSignal.timeout(opts.timeoutMs || 90000), opts.signal]) : AbortSignal.timeout(opts.timeoutMs || 90000),
          });
          if (!res.ok) {
            const e = new Error(`HTTP ${res.status} for ${url}`); e.status = res.status;
            if (res.status === 404 || res.status === 400) {   // permanent
              if (res.status === 404 && opts.cache !== false) { await mkdir(path.dirname(file), { recursive: true }); await writeFile(file + '.404', ''); }
              throw e;
            }
            lastErr = e;
            if (attempt < retries) await sleep(1500 * (attempt + 1) * (res.status === 429 ? 4 : 1));
            continue;
          }
          const buf = new Uint8Array(await res.arrayBuffer());
          if (opts.cache !== false) { await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, buf); }
          return buf;
        } catch (e) {
          if (e.status === 404 || e.status === 400 || (opts.signal && opts.signal.aborted)) throw e;
          lastErr = e;
          if (attempt < retries) await sleep(1000 * (attempt + 1));
        }
      }
      throw lastErr;
    },
    async decodeImage(bytes) { return decodeImageBytes(bytes); },
  };
}

// ---------------------------------------------------------------- scene files
/** Write scene.json + ground.png + heights.bin into dir. */
export async function saveScene(scene, dir) {
  await mkdir(dir, { recursive: true });
  const { json, heights, horizon } = sceneToFiles(scene);
  await writeFile(path.join(dir, 'scene.json'), JSON.stringify(json, null, 1));
  await writeFile(path.join(dir, 'heights.bin'), heights);
  if (horizon) await writeFile(path.join(dir, 'horizon.bin'), horizon);
  await writeFile(path.join(dir, 'ground.png'), encodePng(scene.ground.image));
}

/** Load a scene written by saveScene (or tools/fetch_scene.mjs). */
export async function loadScene(dir) {
  const json = JSON.parse(await readFile(path.join(dir, 'scene.json'), 'utf8'));
  const heights = new Uint8Array(await readFile(path.join(dir, json.ground.heightsFile || 'heights.bin')));
  const image = decodePng(new Uint8Array(await readFile(path.join(dir, json.ground.imageFile || 'ground.png'))));
  let hz = null;
  if (json.horizon) { try { hz = new Uint8Array(await readFile(path.join(dir, json.horizon.file || 'horizon.bin'))); } catch { hz = null; } }
  return sceneFromFiles(json, heights, image, hz);
}
