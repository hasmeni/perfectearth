// The satellite photo, white-balanced and de-hazed once per scene: many cities come with a blue haze
// (Tokyo, Singapore, Shanghai ...) or a colour cast that would tint every derived colour (paving, grass,
// trees, water). The airlight (the darkest pixels' colour offset) is removed and the neutral mid-tones
// (roads, roofs, concrete) are balanced to a slightly warm grey.
//   const img = balancedImage(scene)   // { width, height, data: Uint8ClampedArray RGBA } (cached)
import { makeSampler } from './texture.js';
const cache = new WeakMap(), samplers = new WeakMap();
// a box-filter sampler over the balanced photo (summed-area table: built once per scene, ~100 MB)
export function balancedSampler(scene) {
  const img = balancedImage(scene);
  if (!samplers.has(img)) samplers.set(img, makeSampler(img));
  return samplers.get(img);
}

export function photoBalance(img) {
  const { width: W, height: H, data } = img;
  const step = Math.max(1, Math.floor(Math.sqrt((W * H) / 60000)));
  const px = [];
  for (let y = 0; y < H; y += step) for (let x = 0; x < W; x += step) { const o = (y * W + x) * 4; px.push([data[o], data[o + 1], data[o + 2]]); }
  if (px.length < 100) return null;
  // airlight: the 1st percentile per channel, beyond the darkest channel's
  const pct = (q, c) => { const v = px.map((p) => p[c]).sort((a, b) => a - b); return v[Math.floor(v.length * q)]; };
  const lo = [0, 1, 2].map((c) => pct(0.01, c));
  const m = Math.min(...lo);
  const air = lo.map((v) => Math.max(0, (v - m) * 0.85));
  // neutral mid-tones: low saturation pixels between the 30th and the 92nd luminance percentile
  const lum = (p) => 0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2];
  const ls = px.map(lum).sort((a, b) => a - b);
  const l0 = ls[Math.floor(ls.length * 0.3)], l1 = ls[Math.floor(ls.length * 0.92)];
  const sum = [0, 0, 0]; let n = 0;
  for (const p of px) {
    const q = p.map((v, c) => v - air[c]), l = lum(q);
    if (l < l0 || l > l1) continue;
    const mx = Math.max(...q), mn = Math.min(...q);
    if (mx <= 0 || (mx - mn) / mx > 0.25) continue;
    sum[0] += q[0]; sum[1] += q[1]; sum[2] += q[2]; n++;
  }
  if (n < 50) return { air, gain: [1, 1, 1] };
  const mean = sum.map((v) => v / n), g = (mean[0] + mean[1] + mean[2]) / 3;
  const target = [1.02, 1.0, 0.95];
  const gain = mean.map((v, c) => Math.max(0.8, Math.min(1.3, (g * target[c]) / Math.max(1, v))));
  // keep the overall brightness (+ a little lift for the de-hazed image)
  const lm = (gain[0] + gain[1] + gain[2]) / 3;
  return { air, gain: gain.map((v) => v / lm) };
}

export function balancedImage(scene) {
  const img = scene.ground && scene.ground.image;
  if (!img || !img.data) return img;
  if (cache.has(img)) return cache.get(img);
  const b = photoBalance(img);
  let out = img;
  if (b && (b.air.some((v) => v > 2) || b.gain.some((v) => Math.abs(v - 1) > 0.02))) {
    const d = img.data, o = new Uint8ClampedArray(d.length);
    // (a lift so the de-hazed dark tones stay dark but not black)
    const k = 255 / (255 - Math.max(...b.air) * 0.5);
    for (let i = 0; i < d.length; i += 4) {
      for (let c = 0; c < 3; c++) o[i + c] = (d[i + c] - b.air[c]) * b.gain[c] * k;
      o[i + 3] = d[i + 3];
    }
    out = { width: img.width, height: img.height, data: o };
  }
  cache.set(img, out);
  return out;
}
