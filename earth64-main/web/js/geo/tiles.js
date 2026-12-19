// Slippy-map tile fetching and mosaicking (imagery and terrain), shared by imagery.js / elevation.js.

import { TILE_SIZE, tileRange } from './proj.js';

export const SOURCES = {
  google: {
    name: 'Google satellite', maxZoom: 20,
    url: (z, x, y) => `https://mt${(x + y) % 4}.google.com/vt/lyrs=s&x=${x}&y=${y}&z=${z}`,
  },
  esri: {
    name: 'Esri World Imagery', maxZoom: 19,
    url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
  },
  terrarium: {
    name: 'AWS Terrain Tiles (terrarium)', maxZoom: 15,
    url: (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`,
  },
};

/** Run async fn over items with limited concurrency. */
export async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  });
  await Promise.all(workers);
  return out;
}

/** A "no imagery here" placeholder: Google mostly answers 404, but in places (e.g. along the antimeridian) it
    sends a flat blue tile with a faint copyright line instead. One exact colour on > 80 % of the pixels: real
    photos (sea, sand, snow included) are never that flat at the pixel level. */
export function isBlankTile(img) {
  const d = img.data, count = new Map();
  let n = 0, best = 0;
  for (let i = 0; i < d.length; i += 4 * 7) {
    const k = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
    const c = (count.get(k) || 0) + 1;
    count.set(k, c);
    if (c > best) best = c;
    n++;
  }
  return best > n * 0.8;
}

export async function fetchTile(platform, source, z, x, y, { checkBlank = false } = {}) {
  try {
    // one retry only: Google answers missing tiles with a 404 that has no CORS header, which a
    // browser reports as a network error; the caller falls back to parent tiles quickly instead
    const n = 2 ** z;
    const bytes = await platform.fetchBytes(source.url(z, ((x % n) + n) % n, y), { retries: 1 });
    const img = await platform.decodeImage(bytes);
    if (img.width !== TILE_SIZE || img.height !== TILE_SIZE) return null;
    if (checkBlank && isBlankTile(img)) return null;
    return img;
  } catch (e) {
    return null;
  }
}

/**
 * Fetch every tile covering bbox at zoom z into one RGBA mosaic. Missing tiles are filled from the
 * fallback source, then from parent tiles (upsampled). Returns
 * { z, x0, y0, width, height, data, missing, fallback } where (x0, y0) is the tile origin.
 */
export async function fetchMosaic(platform, bbox, z, sourceNames, onTile = () => {}, { checkBlank = true, concurrency = 8 } = {}) {
  const r = tileRange(bbox, z);
  const ntx = r.x1 - r.x0 + 1, nty = r.y1 - r.y0 + 1;
  const W = ntx * TILE_SIZE, H = nty * TILE_SIZE;
  const data = new Uint8ClampedArray(W * H * 4);
  const jobs = [];
  for (let ty = r.y0; ty <= r.y1; ty++) for (let tx = r.x0; tx <= r.x1; tx++) jobs.push([tx, ty]);
  let done = 0, missing = 0, fallback = 0;
  const parentCache = new Map();
  const blit = (img, tx, ty, sx = 0, sy = 0, scale = 1) => {
    const ox = (tx - r.x0) * TILE_SIZE, oy = (ty - r.y0) * TILE_SIZE;
    for (let y = 0; y < TILE_SIZE; y++) {
      const syy = Math.min(TILE_SIZE - 1, Math.floor(sy + y / scale));
      for (let x = 0; x < TILE_SIZE; x++) {
        const sxx = Math.min(TILE_SIZE - 1, Math.floor(sx + x / scale));
        const si = (syy * TILE_SIZE + sxx) * 4, di = ((oy + y) * W + ox + x) * 4;
        data[di] = img.data[si]; data[di + 1] = img.data[si + 1]; data[di + 2] = img.data[si + 2]; data[di + 3] = 255;
      }
    }
  };
  // fallback order for a missing tile: parents of the main source first (same look), then the
  // other source at the same zoom, then deeper parents
  const plan = [[0, 1], [0, 2]];
  for (let si = 1; si < sourceNames.length; si++) plan.push([si, 0], [si, 1]);
  plan.push([0, 3], [0, 4]);
  await pool(jobs, concurrency, async ([tx, ty]) => {
    let img = null;
    const src0 = SOURCES[sourceNames[0]];
    if (z <= src0.maxZoom) img = await fetchTile(platform, src0, z, tx, ty, { checkBlank });
    if (img) blit(img, tx, ty);
    else {
      let ok = false;
      for (const [si, dz] of plan) {
        const sn = sourceNames[si];
        if (!sn) continue;
        const pz = z - dz, px = tx >> dz, py = ty >> dz;
        if (pz > SOURCES[sn].maxZoom || pz < 0) continue;
        const key = `${sn}/${pz}/${px}/${py}`;
        if (!parentCache.has(key)) parentCache.set(key, fetchTile(platform, SOURCES[sn], pz, px, py, { checkBlank }));
        const pimg = await parentCache.get(key);
        if (pimg) {
          const f = 1 << dz, sub = TILE_SIZE / f;
          blit(pimg, tx, ty, (tx - (px << dz)) * sub, (ty - (py << dz)) * sub, f);
          ok = true; break;
        }
      }
      if (!ok) missing++;
      else fallback++;
    }
    onTile(++done, jobs.length);
  });
  return { z, x0: r.x0 * TILE_SIZE, y0: r.y0 * TILE_SIZE, width: W, height: H, data, missing, fallback, tiles: jobs.length };
}

/** Bilinear RGBA sample from a mosaic at world pixel coords (px, py). Writes into out[0..2]. */
export function sampleMosaic(m, px, py, out) {
  let x = px - m.x0 - 0.5, y = py - m.y0 - 0.5;
  if (x < 0) x = 0; if (y < 0) y = 0;
  if (x > m.width - 1) x = m.width - 1; if (y > m.height - 1) y = m.height - 1;
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const x1 = Math.min(m.width - 1, x0 + 1), y1 = Math.min(m.height - 1, y0 + 1);
  const fx = x - x0, fy = y - y0;
  const d = m.data, W = m.width;
  const i00 = (y0 * W + x0) * 4, i10 = (y0 * W + x1) * 4, i01 = (y1 * W + x0) * 4, i11 = (y1 * W + x1) * 4;
  for (let c = 0; c < 3; c++) {
    const a = d[i00 + c] + (d[i10 + c] - d[i00 + c]) * fx;
    const b = d[i01 + c] + (d[i11 + c] - d[i01 + c]) * fx;
    out[c] = a + (b - a) * fy;
  }
  return out;
}
