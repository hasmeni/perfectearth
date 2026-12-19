// Landmark assets (.e64lm): precomputed models of famous landmarks (tools/landmarks/ builds them offline), loaded
// lazily -- only the ones whose box touches the level's rectangle -- and placed by lmplace.js.
// docs/knowledge/engineering/landmarks.md has the format, the builder and how to add a landmark.
//
//   const idx = await loadLandmarkIndex({ loadAsset })          // web/assets/landmarks/index.json
//   const list = landmarksIn(idx, scene.bbox)                   // manifest entries whose bbox overlaps the rectangle
//   const asset = await loadLandmark(entry, { loadAsset })      // the decoded model
//
// File = zlib deflate of: "E64M", u32 format version, u32 header length, the header (JSON, UTF-8), zero padding
// to 8 bytes, then the binary section. Every array in the header is a reference { o: byte offset in the binary
// section, n: element count, t: 'i8' | 'u8' | 'i16' | 'u16' | 'u32' | 'f32' } (little-endian); decode() turns each
// into its typed array. Positions are Int16 in units of header.q metres (1/64 m) in the model frame: x east,
// y up, z south when the bearing is 0, origin = the anchor (lat/lon) at ground level.
export const LM_FORMAT = 1;
const TYPES = { i8: Int8Array, u8: Uint8Array, i16: Int16Array, u16: Uint16Array, u32: Uint32Array, f32: Float32Array };

const isNode = typeof process !== 'undefined' && !!process.versions?.node && typeof window === 'undefined';
async function defaultLoadAsset(rel) {
  const url = new URL(rel, import.meta.url);
  if (isNode) {
    const fs = await import('node:fs');
    const { fileURLToPath } = await import('node:url');
    const p = fileURLToPath(url);
    return fs.existsSync(p) ? new Uint8Array(fs.readFileSync(p)) : null;
  }
  try { const r = await fetch(url); return r.ok ? new Uint8Array(await r.arrayBuffer()) : null; } catch { return null; }
}

async function inflate(bytes) {
  if (isNode) { const z = await import('node:zlib'); return new Uint8Array(z.inflateSync(bytes)); }
  const ds = new DecompressionStream('deflate');
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer());
}

// ---- encode (the builder) / decode ---------------------------------------------------------------------------------
// header: any JSON where typed arrays may appear as values; they are moved into the binary section.
export function encodeLandmark(header, deflateSync) {
  const parts = [];
  let off = 0;
  const walk = (v) => {
    if (ArrayBuffer.isView(v)) {
      const t = Object.entries(TYPES).find(([, C]) => v instanceof C)?.[0];
      if (!t) throw new Error('unsupported typed array');
      while (off % 8) { parts.push(new Uint8Array(1)); off++; }
      const b = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
      parts.push(b.slice());
      const ref = { o: off, n: v.length, t };
      off += b.length;
      return ref;
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = walk(x); return o; }
    return v;
  };
  const h = walk(header);
  const js = new TextEncoder().encode(JSON.stringify(h));
  let pre = 12 + js.length;
  const pad = (8 - (pre % 8)) % 8;
  const total = pre + pad + off;
  const out = new Uint8Array(total);
  out.set([69, 54, 52, 77], 0); // "E64M"
  const dv = new DataView(out.buffer);
  dv.setUint32(4, LM_FORMAT, true);
  dv.setUint32(8, js.length, true);
  out.set(js, 12);
  let p = pre + pad;
  for (const b of parts) { out.set(b, p); p += b.length; }
  return deflateSync ? new Uint8Array(deflateSync(out, { level: 9 })) : out;
}

export function decodeLandmark(raw) {
  if (String.fromCharCode(raw[0], raw[1], raw[2], raw[3]) !== 'E64M') throw new Error('not a landmark asset');
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const ver = dv.getUint32(4, true);
  if (ver > LM_FORMAT) throw new Error(`landmark format ${ver} is newer than this generator (${LM_FORMAT})`);
  const n = dv.getUint32(8, true);
  const h = JSON.parse(new TextDecoder().decode(raw.subarray(12, 12 + n)));
  const base = 12 + n + ((8 - ((12 + n) % 8)) % 8);
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') {
      if (typeof v.o === 'number' && typeof v.n === 'number' && TYPES[v.t] && Object.keys(v).length === 3) {
        const C = TYPES[v.t];
        const bytes = new Uint8Array(raw.subarray(base + v.o, base + v.o + v.n * C.BYTES_PER_ELEMENT)); // (a copy: aligned, also for Node Buffers)
        return new C(bytes.buffer, 0, v.n);
      }
      const o = {}; for (const [k, x] of Object.entries(v)) o[k] = walk(x); return o;
    }
    return v;
  };
  return walk(h);
}

// ---- loading ---------------------------------------------------------------------------------------------------------
const cache = new Map();
export async function loadLandmarkIndex({ loadAsset = defaultLoadAsset } = {}) {
  try {
    const b = await loadAsset('../../assets/landmarks/index.json');
    return b ? JSON.parse(new TextDecoder().decode(b)) : { landmarks: [] };
  } catch { return { landmarks: [] }; }
}

// manifest entries whose bbox ({ south, west, north, east }, the model's whole footprint) overlaps the rectangle
export function landmarksIn(index, bbox) {
  const b = bbox;
  return (index.landmarks || []).filter((e) => e.bbox && e.bbox.south < b.north && e.bbox.north > b.south && e.bbox.west < b.east && e.bbox.east > b.west);
}

export async function loadLandmark(entry, { loadAsset = defaultLoadAsset } = {}) {
  const key = `${entry.id}@${entry.version}`;
  if (cache.has(key)) return cache.get(key);
  const p = (async () => {
    const b = await loadAsset(`../../assets/landmarks/${entry.file || entry.id + '.e64lm'}`);
    if (!b) return null;
    return decodeLandmark(await inflate(b));
  })();
  cache.set(key, p);
  try { const a = await p; if (!a) cache.delete(key); return a; } catch (e) { cache.delete(key); throw e; }
}

// everything a level needs: the landmarks in the rectangle, decoded; never fatal (a missing asset just means the
// generic OSM building stays)
export async function prepareLandmarks(scene, { loadAsset, log = () => {} } = {}) {
  try {
    const t0 = Date.now();
    const idx = await loadLandmarkIndex(loadAsset ? { loadAsset } : {});
    const list = landmarksIn(idx, scene.bbox);
    const assets = [];
    for (const e of list) {
      try { const a = await loadLandmark(e, loadAsset ? { loadAsset } : {}); if (a) assets.push(a); } catch (err) { log(`landmarks: ${e.id} unreadable (${err.message})`); }
    }
    if (list.length) log(`landmarks: ${assets.map((a) => a.id).join(', ')} loaded in ${Date.now() - t0} ms`);
    return assets;
  } catch (e) { log(`landmarks: off (${e.message})`); return []; }
}
