// Orthophoto for the bbox: stitch satellite tiles at an automatic zoom, reproject Web Mercator ->
// the local metric frame (north up, square metric pixels), crop exactly to the bbox, light colour fix.

import { metersPerPixel, lonLatToPixel, tileCount } from './proj.js';
import { fetchMosaic, sampleMosaic, fetchTile, SOURCES } from './tiles.js';
import { lonLatToPixel as ll2px } from './proj.js';

/**
 * Choose the zoom and output size.
 *   targetPixels: max output side (default 2048). maxTiles: cap on tiles fetched (default 400).
 */
export function planImagery(frame, { targetPixels = 2048, maxTiles = 400, maxZoom = 20, minZoom = 12 } = {}) {
  const side = Math.max(frame.width, frame.height);
  const finest = metersPerPixel(frame.lat0, maxZoom);
  const outMpp = Math.max(side / targetPixels, finest);
  const W = Math.max(16, Math.round(frame.width / outMpp));
  const H = Math.max(16, Math.round(frame.height / outMpp));
  // smallest zoom whose native resolution is at least as fine as the output pixel
  let z = minZoom;
  while (z < maxZoom && metersPerPixel(frame.lat0, z) > outMpp * 0.95) z++;
  // one extra level for supersampling (sharper, less aliasing), and stay within z17..z20 when cheap
  if (z < maxZoom && tileCount(frame.bbox, z + 1) <= maxTiles) z++;
  while (z < 17 && tileCount(frame.bbox, z + 1) <= maxTiles / 2) z++;
  while (z > minZoom && tileCount(frame.bbox, z) > maxTiles) z--;
  return { z, width: W, height: H, metersPerPixel: frame.width / W, tiles: tileCount(frame.bbox, z) };
}

/** Mild auto-levels (half strength) + a touch of saturation. Keeps the look of the source. */
export function colorCorrect(img, { strength = 0.5, saturation = 1.06 } = {}) {
  const d = img.data, n = d.length / 4;
  const lo = [0, 0, 0], hi = [255, 255, 255];
  for (let c = 0; c < 3; c++) {
    const hist = new Uint32Array(256);
    for (let i = c; i < d.length; i += 4 * 3) hist[d[i]]++;
    const total = Math.ceil(n / 3);
    let acc = 0, l = 0, h = 255;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= total * 0.005) { l = v; break; } }
    acc = 0;
    for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc >= total * 0.005) { h = v; break; } }
    if (h - l < 32) { l = 0; h = 255; }
    lo[c] = l * strength; hi[c] = 255 - (255 - h) * strength;
  }
  const lut = [0, 1, 2].map((c) => {
    const t = new Uint8ClampedArray(256);
    for (let v = 0; v < 256; v++) t[v] = (v - lo[c]) * 255 / (hi[c] - lo[c]);
    return t;
  });
  for (let i = 0; i < d.length; i += 4) {
    let r = lut[0][d[i]], g = lut[1][d[i + 1]], b = lut[2][d[i + 2]];
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    d[i] = y + (r - y) * saturation; d[i + 1] = y + (g - y) * saturation; d[i + 2] = y + (b - y) * saturation;
  }
  return img;
}

/**
 * Fetch and build the orthophoto. Returns { image: {width,height,data}, zoom, source, metersPerPixel,
 * missingTiles, fallbackTiles }.
 */
export async function fetchImagery(frame, platform, opts = {}, onProgress = () => {}) {
  const plan = planImagery(frame, opts);
  const sources = opts.source === 'esri' ? ['esri', 'google'] : ['google', 'esri'];
  // probe the centre tile: where the main source has no imagery at this zoom (404), zoom out
  for (let k = 0; k < 4; k++) {
    const z = Math.min(plan.z, SOURCES[sources[0]].maxZoom);
    const [px, py] = ll2px(frame.lon0, frame.lat0, z);
    if (await fetchTile(platform, SOURCES[sources[0]], z, Math.floor(px / 256), Math.floor(py / 256), { checkBlank: true })) { plan.z = z; break; }
    plan.z = z - 1;
  }
  const mosaic = await fetchMosaic(platform, frame.bbox, plan.z, sources, (d, t) => onProgress(d / t, `imagery tiles ${d}/${t} (z${plan.z})`));
  const { width: W, height: H } = plan;
  const out = new Uint8ClampedArray(W * H * 4);
  const mosMpp = metersPerPixel(frame.lat0, plan.z);
  const ss = Math.max(1, Math.min(4, Math.round(plan.metersPerPixel / mosMpp)));
  // separable: lon depends only on x, lat only on z in our frame
  const pxs = new Float64Array(W * ss), pys = new Float64Array(H * ss);
  for (let i = 0; i < W * ss; i++) {
    const x = -frame.width / 2 + (i + 0.5) / (W * ss) * frame.width;
    pxs[i] = lonLatToPixel(frame.toLonLat(x, 0)[0], frame.lat0, plan.z)[0];
  }
  for (let j = 0; j < H * ss; j++) {
    const z = -frame.height / 2 + (j + 0.5) / (H * ss) * frame.height;
    pys[j] = lonLatToPixel(frame.lon0, frame.toLonLat(0, z)[1], plan.z)[1];
  }
  const tmp = [0, 0, 0];
  const inv = 1 / (ss * ss);
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      let r = 0, g = 0, b = 0;
      for (let sj = 0; sj < ss; sj++) for (let si = 0; si < ss; si++) {
        sampleMosaic(mosaic, pxs[i * ss + si], pys[j * ss + sj], tmp);
        r += tmp[0]; g += tmp[1]; b += tmp[2];
      }
      const o = (j * W + i) * 4;
      out[o] = r * inv; out[o + 1] = g * inv; out[o + 2] = b * inv; out[o + 3] = 255;
    }
  }
  const image = { width: W, height: H, data: out };
  if (opts.colorCorrect !== false) colorCorrect(image);
  return { image, zoom: plan.z, source: sources[0], metersPerPixel: plan.metersPerPixel, missingTiles: mosaic.missing, fallbackTiles: mosaic.fallback, tiles: mosaic.tiles };
}

/** Sample the scene image at local (x, z) metres (nearest). */
export function imagePixelAt(image, frame, x, z) {
  const i = Math.floor((x / frame.width + 0.5) * image.width);
  const j = Math.floor((z / frame.height + 0.5) * image.height);
  if (i < 0 || j < 0 || i >= image.width || j >= image.height) return null;
  const o = (j * image.width + i) * 4;
  return [image.data[o], image.data[o + 1], image.data[o + 2]];
}
