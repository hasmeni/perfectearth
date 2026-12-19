// Elevation: AWS terrain tiles (terrarium PNG) -> a heights grid in metres over the bbox,
// despeckled, building bumps removed (morphological opening), smoothed and made relative (min = 0).
// Grid layout (SCENE contract): (gw+1) x (gh+1) vertices, row-major from the north-west corner,
// vertex (c, r) at x = -w/2 + c * w/gw, z = -h/2 + r * h/gh.

import { metersPerPixel, lonLatToPixel, tileCount } from './proj.js';
import { fetchMosaic } from './tiles.js';

export function planGrid(frame, { gridMax = 128, minCell = 2 } = {}) {
  const side = Math.max(frame.width, frame.height);
  const cell = Math.max(minCell, side / gridMax);
  const gw = Math.max(2, Math.round(frame.width / cell));
  const gh = Math.max(2, Math.round(frame.height / cell));
  return { gw, gh, cellX: frame.width / gw, cellZ: frame.height / gh };
}

export class HeightGrid {
  constructor(gw, gh, width, height, data) {
    this.gw = gw; this.gh = gh; this.width = width; this.height = height;
    this.cellX = width / gw; this.cellZ = height / gh;
    this.h = data || new Float32Array((gw + 1) * (gh + 1));
  }
  idx(c, r) { return r * (this.gw + 1) + c; }
  vx(c) { return -this.width / 2 + c * this.cellX; }
  vz(r) { return -this.height / 2 + r * this.cellZ; }
  get(c, r) { return this.h[r * (this.gw + 1) + c]; }
  /** Bilinear height at local (x, z) metres, clamped to the grid. */
  sample(x, z) {
    let fc = (x + this.width / 2) / this.cellX, fr = (z + this.height / 2) / this.cellZ;
    fc = Math.max(0, Math.min(this.gw, fc)); fr = Math.max(0, Math.min(this.gh, fr));
    const c0 = Math.min(this.gw - 1, Math.floor(fc)), r0 = Math.min(this.gh - 1, Math.floor(fr));
    const tx = fc - c0, tz = fr - r0;
    const W = this.gw + 1, h = this.h;
    const a = h[r0 * W + c0], b = h[r0 * W + c0 + 1], c = h[(r0 + 1) * W + c0], d = h[(r0 + 1) * W + c0 + 1];
    // match the triangle split used by meshes: diagonal from (c0,r0) to (c0+1,r0+1)
    if (tx >= tz) return a + (b - a) * tx + (d - b) * tz;
    return a + (d - c) * tx + (c - a) * tz;
  }
  min() { let m = Infinity; for (const v of this.h) if (v < m) m = v; return m; }
  max() { let m = -Infinity; for (const v of this.h) if (v > m) m = v; return m; }
}

function decodeTerrarium(mosaic) {
  const n = mosaic.width * mosaic.height;
  const out = new Float32Array(n);
  const d = mosaic.data;
  for (let i = 0; i < n; i++) out[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
  return out;
}

/** Fetch the raw DEM resampled onto the grid (no filtering). */
export async function fetchElevation(frame, grid, platform, opts = {}, onProgress = () => {}) {
  const cell = Math.min(grid.cellX, grid.cellZ);
  let z = 10;
  while (z < 15 && metersPerPixel(frame.lat0, z) > cell) z++;
  while (z > 8 && tileCount(frame.bbox, z) > (opts.maxTiles || 36)) z--;
  // terrain tiles carry no "blank" tiles; flat sea is legitimately uniform
  const mosaic = await fetchMosaic(platform, frame.bbox, z, ['terrarium'], (d, t) => onProgress(d / t, `terrain tiles ${d}/${t} (z${z})`), { checkBlank: false });
  const dem = decodeTerrarium(mosaic);
  const g = new HeightGrid(grid.gw, grid.gh, frame.width, frame.height);
  const W = mosaic.width;
  for (let r = 0; r <= grid.gh; r++) {
    const lat = frame.toLonLat(0, g.vz(r))[1];
    const py = lonLatToPixel(frame.lon0, lat, z)[1] - mosaic.y0 - 0.5;
    for (let c = 0; c <= grid.gw; c++) {
      const lon = frame.toLonLat(g.vx(c), 0)[0];
      const px = lonLatToPixel(lon, frame.lat0, z)[0] - mosaic.x0 - 0.5;
      const x0 = Math.max(0, Math.min(W - 2, Math.floor(px))), y0 = Math.max(0, Math.min(mosaic.height - 2, Math.floor(py)));
      const fx = Math.max(0, Math.min(1, px - x0)), fy = Math.max(0, Math.min(1, py - y0));
      const a = dem[y0 * W + x0], b = dem[y0 * W + x0 + 1], cc = dem[(y0 + 1) * W + x0], d = dem[(y0 + 1) * W + x0 + 1];
      g.h[g.idx(c, r)] = (a * (1 - fx) + b * fx) * (1 - fy) + (cc * (1 - fx) + d * fx) * fy;
    }
  }
  return { grid: g, zoom: z, missingTiles: mosaic.missing, demMetersPerPixel: metersPerPixel(frame.lat0, z) };
}

// ---------------------------------------------------------------- filters
function neighbourhood(g, src, rad, reducer, init) {
  const W = g.gw + 1, H = g.gh + 1;
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  // separable (square window) min/max
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    let v = init;
    for (let k = Math.max(0, c - rad); k <= Math.min(W - 1, c + rad); k++) v = reducer(v, src[r * W + k]);
    tmp[r * W + c] = v;
  }
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    let v = init;
    for (let k = Math.max(0, r - rad); k <= Math.min(H - 1, r + rad); k++) v = reducer(v, tmp[k * W + c]);
    out[r * W + c] = v;
  }
  return out;
}

export function median3(g) {
  const W = g.gw + 1, H = g.gh + 1, src = g.h, out = new Float32Array(src.length);
  const buf = [];
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    buf.length = 0;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const rr = Math.max(0, Math.min(H - 1, r + dr)), cc = Math.max(0, Math.min(W - 1, c + dc));
      buf.push(src[rr * W + cc]);
    }
    buf.sort((a, b) => a - b);
    out[r * W + c] = buf[4];
  }
  g.h = out;
}

export function gaussian(g, sigmaCells) {
  if (sigmaCells <= 0.2) return;
  const rad = Math.ceil(sigmaCells * 2.5);
  const k = []; let s = 0;
  for (let i = -rad; i <= rad; i++) { const v = Math.exp(-(i * i) / (2 * sigmaCells * sigmaCells)); k.push(v); s += v; }
  for (let i = 0; i < k.length; i++) k[i] /= s;
  const W = g.gw + 1, H = g.gh + 1, src = g.h;
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    let v = 0;
    for (let i = -rad; i <= rad; i++) v += k[i + rad] * src[r * W + Math.max(0, Math.min(W - 1, c + i))];
    tmp[r * W + c] = v;
  }
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    let v = 0;
    for (let i = -rad; i <= rad; i++) v += k[i + rad] * tmp[Math.max(0, Math.min(H - 1, r + i)) * W + c];
    out[r * W + c] = v;
  }
  g.h = out;
}

/** Morphological opening (erode then dilate): removes bumps narrower than ~2*rad cells (buildings in a DSM). */
export function opening(g, rad) {
  if (rad < 1) return;
  const er = neighbourhood(g, g.h, rad, Math.min, Infinity);
  g.h = neighbourhood(g, er, rad, Math.max, -Infinity);
}

/** Replace no-data / absurd values with the median of valid ones. */
export function fixNoData(g) {
  const vals = Array.from(g.h).filter((v) => v > -500 && v < 9000).sort((a, b) => a - b);
  const med = vals.length ? vals[vals.length >> 1] : 0;
  for (let i = 0; i < g.h.length; i++) if (!(g.h[i] > -500 && g.h[i] < 9000)) g.h[i] = med;
}

/** The standard cleaning chain. bumpMeters: width of bumps (buildings) to remove. */
export function cleanHeights(g, { bumpMeters = 14, smoothMeters = 3 } = {}) {
  fixNoData(g);
  median3(g);
  const cell = Math.min(g.cellX, g.cellZ);
  opening(g, Math.round(bumpMeters / 2 / cell));
  gaussian(g, Math.max(0.6, smoothMeters / cell));
  const m = g.min();
  for (let i = 0; i < g.h.length; i++) g.h[i] -= m;
  g.baseAltitude = (g.baseAltitude || 0) + m; // the absolute height of the new 0 (climate: altitude)
  return g;
}
