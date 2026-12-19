// The world around the area, for the sky's horizon (n64/sky.js): a polar raster around the area's centre --
// 512 compass directions x ~210 distances (40 m .. 60 km, geometric) -- of the terrain's absolute height (AWS
// terrain tiles, the same source as the level's ground) and the satellite photo's colour (Google, Esri as fallback).
// The sky draws from it what lies beyond the level's edge: the real mountains, hills, coasts and open sea, the
// city or forest or desert around, each in its own colour, lit by the level's sun and hazed with distance.
//
//   const H = await fetchHorizon(bbox, platform, { onProgress });
//   H = { v: 1, az: 512, rings: R, dist: Float32Array(R) metres, elev: Float32Array(az * R) metres above sea
//         level (index a * R + r; NaN: no data), color: Uint8Array(az * R * 3) | null, base: metres at the centre,
//         zooms: { dem: [...], color: [...] } }
//   compass direction a: az = a * 360 / 512 degrees clockwise from north (the panorama's own x).
//
// Never fatal: the caller treats a failure (offline, tile server down) as "no horizon" and the sky falls back to
// what the scene and the climate say.

import { lonLatToPixel } from './proj.js';
import { fetchMosaic } from './tiles.js';

export const HZ_AZ = 512;

export function horizonRings(d0 = 40, d1 = 60000, ratio = 1.035) {
  const out = [];
  for (let d = d0; d < d1 * ratio; d *= ratio) out.push(Math.min(d, d1));
  return Float32Array.from(out);
}

// the mosaics: finer near (where a hill is big in the sky), coarser far. [zoom, radius m]
const DEM_LEVELS = [[12, 10000], [11, 24000], [9, 62000]];
const COLOR_LEVELS = [[12, 6000], [9, 62000]];

function boxAround(lat, lon, r) {
  const dLat = r / 111320, dLon = r / (111320 * Math.max(0.05, Math.cos((lat * Math.PI) / 180)));
  return { south: Math.max(-84, lat - dLat), north: Math.min(84, lat + dLat), west: lon - dLon, east: lon + dLon };
}

export async function fetchHorizon(bbox, platform, { color = true, onProgress = () => {}, concurrency = 6 } = {}) {
  const lat0 = (bbox.south + bbox.north) / 2, lon0 = (bbox.west + bbox.east) / 2;
  const dist = horizonRings();
  const R = dist.length;
  let done = 0;
  const tick = () => onProgress(++done);
  const want = [];
  for (const [z, r] of DEM_LEVELS) want.push({ kind: 'dem', z, r });
  if (color) for (const [z, r] of COLOR_LEVELS) want.push({ kind: 'color', z, r });
  const mosaics = await Promise.all(want.map(async (w) => {
    const box = boxAround(lat0, lon0, w.r);
    try {
      const m = await fetchMosaic(platform, box, w.z, w.kind === 'dem' ? ['terrarium'] : ['google', 'esri'], () => tick(), { checkBlank: w.kind !== 'dem', concurrency });
      if (w.kind === 'dem') {
        const n = m.width * m.height, d = m.data, h = new Float32Array(n);
        for (let i = 0; i < n; i++) h[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
        return { ...w, m, h, ok: m.missing < m.tiles };
      }
      return { ...w, m, ok: m.missing < m.tiles };
    } catch (e) {
      return { ...w, ok: false };
    }
  }));
  const dems = mosaics.filter((m) => m.kind === 'dem' && m.ok);
  const cols = mosaics.filter((m) => m.kind === 'color' && m.ok);
  if (!dems.length) throw new Error('no terrain tiles for the horizon');

  // bilinear sample of a mosaic at lon/lat (world pixel coords at its zoom)
  const sampleH = (L, lon, lat) => {
    const [px, py] = lonLatToPixel(lon, lat, L.z);
    let x = px - L.m.x0 - 0.5, y = py - L.m.y0 - 0.5;
    const W = L.m.width, H = L.m.height;
    if (x < 0 || y < 0 || x > W - 1 || y > H - 1) return NaN;
    const x0 = Math.min(W - 2, Math.floor(x)), y0 = Math.min(H - 2, Math.floor(y)), fx = x - x0, fy = y - y0;
    const a = L.h[y0 * W + x0], b = L.h[y0 * W + x0 + 1], c = L.h[(y0 + 1) * W + x0], d = L.h[(y0 + 1) * W + x0 + 1];
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
  };
  const sampleC = (L, lon, lat, out, o) => {
    const [px, py] = lonLatToPixel(lon, lat, L.z);
    const x = px - L.m.x0 - 0.5, y = py - L.m.y0 - 0.5, W = L.m.width, H = L.m.height;
    if (x < 0 || y < 0 || x > W - 1 || y > H - 1) return false;
    const x0 = Math.min(W - 2, Math.floor(x)), y0 = Math.min(H - 2, Math.floor(y)), fx = x - x0, fy = y - y0, d = L.m.data;
    for (let c = 0; c < 3; c++) {
      const i = (y0 * W + x0) * 4 + c;
      out[o + c] = Math.round((d[i] * (1 - fx) + d[i + 4] * fx) * (1 - fy) + (d[i + W * 4] * (1 - fx) + d[i + W * 4 + 4] * fx) * fy);
    }
    return true;
  };
  const elev = new Float32Array(HZ_AZ * R).fill(NaN);
  const rgb = cols.length ? new Uint8Array(HZ_AZ * R * 3) : null;
  const cosL = Math.cos((lat0 * Math.PI) / 180);
  for (let a = 0; a < HZ_AZ; a++) {
    const az = (a / HZ_AZ) * Math.PI * 2, sa = Math.sin(az), ca = Math.cos(az);
    for (let r = 0; r < R; r++) {
      const d = dist[r];
      const lat = lat0 + (d * ca) / 111320, lon = lon0 + (d * sa) / (111320 * cosL);
      for (const L of dems) { if (d > L.r * 0.97) continue; const v = sampleH(L, lon, lat); if (v === v) { elev[a * R + r] = v; break; } }
      if (rgb) for (const L of cols) { if (d > L.r * 0.97) continue; if (sampleC(L, lon, lat, rgb, (a * R + r) * 3)) break; }
    }
  }
  let base = NaN;
  for (const L of dems) { base = sampleH(L, lon0, lat0); if (base === base) break; }
  return { v: 1, az: HZ_AZ, rings: R, dist, elev, color: rgb, base: base === base ? base : 0, zooms: { dem: dems.map((L) => L.z), color: cols.map((L) => L.z) } };
}

// ---- files: horizon.bin = elev (float32 LE) then color (u8 RGB, when there is one); the rest goes to scene.json
export function horizonToFiles(H) {
  const n = H.az * H.rings;
  const buf = new Uint8Array(n * 4 + (H.color ? n * 3 : 0));
  const dv = new DataView(buf.buffer);
  for (let i = 0; i < n; i++) dv.setFloat32(i * 4, H.elev[i], true);
  if (H.color) buf.set(H.color, n * 4);
  return { json: { v: H.v, az: H.az, rings: H.rings, dist: Array.from(H.dist, (d) => Math.round(d * 10) / 10), base: Math.round(H.base * 10) / 10, hasColor: !!H.color, zooms: H.zooms, file: 'horizon.bin' }, bytes: buf };
}

export function horizonFromFiles(json, bytes) {
  const n = json.az * json.rings;
  if (bytes.byteLength < n * 4 + (json.hasColor ? n * 3 : 0)) throw new Error('horizon.bin too short');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const elev = new Float32Array(n);
  for (let i = 0; i < n; i++) elev[i] = dv.getFloat32(i * 4, true);
  const color = json.hasColor ? new Uint8Array(bytes.buffer.slice(bytes.byteOffset + n * 4, bytes.byteOffset + n * 7)) : null;
  return { v: json.v, az: json.az, rings: json.rings, dist: Float32Array.from(json.dist), elev, color, base: json.base, zooms: json.zooms };
}
