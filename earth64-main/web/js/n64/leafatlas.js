// The vegetation's one shared texture (docs/knowledge/engineering/vegetation.md): a 64 x 64 CI4 atlas with a
// transparent index, drawn procedurally at 4x and box-filtered down (soft, anti-aliased leaf shapes, no 1-texel
// speckle). Near-neutral intensities: the vertex colour carries the species / photo colour and the light.
// Every tree of a chunk is one texture load: trunks, branches and the opaque crown cores sample it in the opaque
// layer (the transparent index then shows its dark "gap" colour), the leaf cards and fronds in the alpha layer.
//
//   REG.broad / fine / needle / frond / fan / spray : [s0, t0, w, h] texel rectangles (cards map one region once)
//   REG.bark: the column at s 56..63 spans the whole height, so bark can wrap in t (furrowed 56-59, smooth 60-63)
//   leafAtlas() -> { fmt: 'ci4', w: 64, h: 64, bytes, palette }
//   canopyTexture(needle) -> 64 x 64 CI4, tileable (the forest blanket)
//   plantAtlas(pal) -> 64 x 32 RGBA16 1-bit alpha, the ground plants in the place's own colours (dressing.js)
//   rasterImpostor(tris, sampler, ...) -> 32 x 64 RGBA16 (far trees rendered from the near model)
import { rgba5551, u16be } from './texture.js';

export const REG = {
  broad: [0, 0, 32, 32], fine: [32, 0, 24, 32], needle: [0, 32, 24, 32], frond: [24, 32, 16, 32], fan: [40, 32, 16, 12], spray: [40, 44, 16, 20],
  barkFurrow: [56, 0, 4, 64], barkSmooth: [60, 0, 4, 64],
};

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

// a 4x supersampled canvas: intensity + coverage
function hiCanvas(w, h, SS = 4) {
  const W = w * SS, H = h * SS;
  const I = new Float32Array(W * H), A = new Uint8Array(W * H), K = new Uint8Array(W * H); // K: 1 = bark (neutral ramp)
  // an ellipse (centre, half axes in texels, angle), shaded by fn(u, v) with u, v in -1..1 along / across
  const ellipse = (cx, cy, ra, rb, ang, fn, kind = 0, wrapY = false) => {
    const ca = Math.cos(ang), sa = Math.sin(ang), R = Math.max(ra, rb);
    for (let y = Math.floor((cy - R) * SS); y <= Math.ceil((cy + R) * SS); y++) for (let x = Math.floor((cx - R) * SS); x <= Math.ceil((cx + R) * SS); x++) {
      if (x < 0 || x >= W) continue;
      let yy = y;
      if (wrapY) yy = ((y % H) + H) % H; else if (y < 0 || y >= H) continue;
      const dx = (x + 0.5) / SS - cx, dy = (y + 0.5) / SS - cy;
      const u = (dx * ca + dy * sa) / ra, v = (-dx * sa + dy * ca) / rb;
      if (u * u + v * v > 1) continue;
      const l = fn(u, v);
      if (l == null) continue;
      const i = yy * W + x;
      I[i] = l; A[i] = 1; K[i] = kind;
    }
  };
  return { W, H, SS, I, A, K, ellipse };
}

// box filter down: coverage >= half -> opaque; intensity = mean of the covered samples; kinds kept
function downsample(c, w, h) {
  const { SS, W, I, A, K } = c;
  const out = { w, h, I: new Float32Array(w * h), A: new Uint8Array(w * h), K: new Uint8Array(w * h) };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let n = 0, s = 0, k = 0;
    for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) { const q = (y * SS + j) * W + x * SS + i; if (A[q]) { n++; s += I[q]; k += K[q]; } }
    const o = y * w + x;
    if (n * 2 >= SS * SS) { out.A[o] = 1; out.I[o] = s / n; out.K[o] = k * 2 >= n ? 1 : 0; }
    else out.I[o] = n ? s / n : 0;
  }
  return out;
}

// a leaf, lit from the upper left (the card's top-left is towards the sun in most poses), a darker rim
const leafFn = (l, rim = 0.82) => (u, v) => {
  const d = u * u + v * v;
  return l * (1 - 0.18 * v) * (d > 0.7 ? rim : 1) * (1 - 0.08 * u);
};

function drawBroad(c, x0, y0, w, h, r) {
  // foliage the way a painter blocks it in: 7 sub-clumps inside a ragged round outline, each a little dome of
  // small leaves (dark underneath, lit leaves towards its upper left), the lower clumps darker, gaps between
  const cx = x0 + w / 2, cy = y0 + h / 2, R0 = Math.min(w, h) / 2 - 2.2;
  const subs = [[0, -0.45, 0.5], [-0.5, -0.1, 0.46], [0.5, -0.05, 0.46], [0, 0.12, 0.5], [-0.42, 0.48, 0.42], [0.42, 0.5, 0.42], [0.02, 0.62, 0.36]]
    .map(([dx, dy, rr]) => [cx + (dx + (r() - 0.5) * 0.12) * R0, cy + (dy + (r() - 0.5) * 0.1) * R0, rr * R0 * (0.95 + r() * 0.15)]);
  // back to front: the deep (lower) clumps first
  subs.sort((a, b) => b[1] - a[1]);
  for (const [sx, sy, sr] of subs) {
    const depth = 0.08 * (sy - cy) / R0; // lower clumps a bit darker
    for (const [cnt, lo, hi, reach, bias] of [[26, 0.26, 0.4, 1.0, 0], [30, 0.46, 0.7, 0.95, 0.25], [16, 0.75, 1.0, 0.75, 0.5]]) for (let k = 0; k < cnt; k++) {
      const a = r() * 6.28, d = Math.sqrt(r()) * reach;
      // the lit leaves sit on the clump's upper left
      const px = sx + Math.cos(a) * d * sr - bias * sr * 0.45, py = sy + Math.sin(a) * d * sr - bias * sr * 0.55;
      const l = Math.max(0.2, Math.min(1, lo + r() * (hi - lo) - depth));
      const ang = r() * 6.28;
      c.ellipse(px, py, 1.55 + r() * 0.6, 0.95 + r() * 0.3, ang, leafFn(l, 0.8));
    }
  }
}

function drawFine(c, x0, y0, w, h, r) {
  // an airy spray: little clumps of small leaves on a few twigs, sky between them
  const clumps = 9;
  for (let k = 0; k < clumps; k++) {
    const a = (k / clumps) * 6.28 + r() * 0.5, d = k === 0 ? 0 : 0.35 + r() * 0.5;
    const cx = x0 + w / 2 + Math.cos(a) * d * (w / 2 - 4), cy = y0 + h / 2 + Math.sin(a) * d * (h / 2 - 4);
    const R = 3.2 + r() * 1.4;
    const n = 16 + Math.floor(r() * 8);
    for (let q = 0; q < n; q++) {
      const b = r() * 6.28, e = Math.sqrt(r()) * R;
      const px = cx + Math.cos(b) * e, py = cy + Math.sin(b) * e;
      const lit = -0.12 * (px - x0 - w / 2) / (w / 2) - 0.16 * (py - y0 - h / 2) / (h / 2) - 0.12 * e / R;
      const l = Math.max(0.25, Math.min(1, 0.55 + r() * 0.4 + lit + (q > n * 0.6 ? 0.08 : -0.1)));
      const ang = b + (r() - 0.5) * 1.4;
      c.ellipse(px, py, 1.7 + r() * 0.5, 0.95 + r() * 0.25, ang, leafFn(l, 0.85));
    }
  }
}

function drawNeedle(c, x0, y0, w, h, r) {
  // a conifer bough seen from the side: a fan of needle bundles drooping from the top centre, wider at the
  // bottom, a jagged lower edge; the bundles are short soft strokes (no 1-texel lines)
  const top = [x0 + w / 2, y0 + 2];
  for (let k = 0; k < 230; k++) {
    const f = Math.sqrt(r()); // down the bough
    const yy = top[1] + f * (h - 5);
    const half = 2 + f * (w / 2 - 3.5);
    const xx = top[0] + (r() * 2 - 1) * half;
    const edge = Math.abs(xx - top[0]) / Math.max(1, half);
    const l = Math.max(0.22, Math.min(1, 0.4 + 0.35 * (1 - f) + r() * 0.3 - 0.1 * edge + (k > 170 ? 0.15 : 0)));
    const ang = Math.PI / 2 + (xx - top[0]) / (w / 2) * 0.9 + (r() - 0.5) * 0.7;
    c.ellipse(xx, yy, 2.1 + r() * 0.8, 0.75, ang, leafFn(l, 0.88));
  }
}

function drawFrond(c, x0, y0, w, h) {
  // a pinnate palm frond: the rib down the middle (s centre, t = 0 at the base), leaflets angled down and out
  const cx = x0 + w / 2;
  for (let y = y0 + 1; y < y0 + h - 0.5; y += 1.45) {
    const f = (y - y0) / h;
    const L = (w / 2 - 0.6) * Math.sin(Math.PI * Math.min(1, Math.pow(f, 0.7) * 1.02)) * (f < 0.08 ? f / 0.08 : 1);
    for (const sg of [-1, 1]) {
      const ang = sg > 0 ? 0.62 : Math.PI - 0.62;
      const l = 0.55 + 0.35 * (1 - f) * 0.5 + (sg < 0 ? 0.1 : 0);
      if (L < 0.6) continue;
      c.ellipse(cx + Math.cos(ang) * L / 2, y + Math.sin(ang) * L / 2, L / 2, 0.6, ang, (u, v) => l * (0.8 + 0.25 * u) * (1.08 - 0.5 * (v + 1) / 2));
    }
  }
  c.ellipse(cx, y0 + h / 2, h / 2 - 0.5, 0.6, Math.PI / 2, () => 0.5);
}

function drawFan(c, x0, y0, w, h) {
  // a fan palm leaf: segments radiating from the bottom centre, pleated light / dark, split tips
  const px = x0 + w / 2, py = y0 + h - 1, R = Math.min(w / 2, h) - 0.7;
  for (let k = 0; k < 11; k++) {
    const a = Math.PI + (k + 0.5) / 11 * Math.PI;
    const len = R * (0.82 + 0.18 * Math.sin((k / 10) * Math.PI));
    c.ellipse(px + Math.cos(a) * len / 2, py + Math.sin(a) * len / 2, len / 2, 0.62, a, (u) => (k % 2 ? 0.62 : 0.85) * (0.8 + 0.25 * (u + 1) / 2));
  }
}

function drawSpray(c, x0, y0, w, h, r) {
  // hanging strands of narrow leaves (willow, eucalyptus, bamboo, pepper tree)
  for (let k = 0; k < 7; k++) {
    const sx = x0 + 1.5 + (k / 6) * (w - 3) + (r() - 0.5);
    for (let y = y0 + 1 + r() * 2; y < y0 + h - 1; y += 1.3) {
      const f = (y - y0) / h, sw = Math.sin(f * 3 + k) * 0.8;
      const l = 0.45 + 0.45 * (1 - f) + (r() - 0.5) * 0.15;
      c.ellipse(sx + sw + (r() - 0.5) * 0.8, y, 1.6, 0.6, Math.PI / 2 + (r() - 0.5) * 0.6, leafFn(l, 0.85));
    }
  }
}

function drawBark(c, x0, y0, w, h, r, smooth) {
  // a full-height column (wraps in t): furrowed (vertical ridges and cracks) or smooth with dark marks (birch,
  // plane, eucalyptus patches) -- neutral greys, the vertex colour tints
  const SS = c.SS;
  const ridge = Array.from({ length: w * SS }, () => r());
  for (let y = 0; y < h * SS; y++) for (let x = 0; x < w * SS; x++) {
    const X = x0 * SS + x, Y = y0 * SS + y, i = Y * c.W + X;
    const fx = x / SS, fy = y / SS;
    let l;
    if (!smooth) l = 0.62 + 0.26 * Math.sin(fx * 3.1 + Math.sin(fy * 0.4) * 0.8) + (ridge[x] - 0.5) * 0.12 + Math.sin(fy * 1.7 + fx) * 0.05;
    else l = 0.9 + Math.sin(fy * 0.9 + fx * 0.4) * 0.05;
    c.I[i] = Math.max(0.15, Math.min(1, l)); c.A[i] = 1; c.K[i] = 1;
  }
  if (smooth) for (let k = 0; k < 26; k++) {
    // lenticels / bark scars: short dark horizontal dashes, a few pale-grey patches
    const yy = y0 + r() * h, xx = x0 + r() * w;
    if (k % 3 === 0) c.ellipse(xx, yy, 1.4 + r(), 1.2 + r(), r() * 3, () => 0.68, 1, true);
    else c.ellipse(xx, yy, 1.1 + r() * 0.8, 0.45, 0, () => 0.3, 1, true);
  }
}

// the 16-entry palette: 0 transparent (its colour is the dark gap the opaque layer shows), 1-10 a leaf ramp
// (dark slightly blue-green -> lit slightly yellow-green), 11-15 neutral greys for bark
export const LEAF_RAMP = Array.from({ length: 10 }, (_, k) => 0.2 + (k / 9) * 0.8);
const GREYS = [0.32, 0.5, 0.66, 0.82, 1.0];
const leafRGB = (l) => [l * (0.86 + 0.14 * l), l, l * (0.96 - 0.22 * l)];
const GAP = 0.24;

function packCI4(img, w, h, neutral = false) {
  const pal = new Uint16Array(16);
  const g = neutral ? [0.5, 0.45, 0.45] : leafRGB(GAP);
  pal[0] = rgba5551(g[0] * 255, g[1] * 255, g[2] * 255, 0);
  LEAF_RAMP.forEach((l, k) => { const c = neutral ? [l, l * 0.97, l * 0.97] : leafRGB(l); pal[1 + k] = rgba5551(c[0] * 255, c[1] * 255, c[2] * 255, 255); });
  GREYS.forEach((l, k) => { pal[11 + k] = rgba5551(l * 255, l * 255, l * 255, 255); });
  const bytes = new Uint8Array((w * h) >> 1);
  for (let i = 0; i < w * h; i++) {
    let idx = 0;
    if (img.A[i]) {
      const l = img.I[i];
      const set = img.K[i] ? GREYS.map((v, k) => [v, 11 + k]) : LEAF_RAMP.map((v, k) => [v, 1 + k]);
      let best = set[0], bd = 9;
      for (const e of set) { const d = Math.abs(e[0] - l); if (d < bd) { bd = d; best = e; } }
      idx = best[1];
    }
    bytes[i >> 1] |= idx << ((i & 1) ? 0 : 4);
  }
  return { fmt: 'ci4', w, h, bytes, palette: u16be(pal) };
}

let atlasCache = null;
export function leafAtlas() {
  if (atlasCache) return atlasCache;
  const c = hiCanvas(64, 64);
  const r = rng(9173);
  const R = REG;
  drawBroad(c, ...R.broad, r);
  drawFine(c, ...R.fine, r);
  drawNeedle(c, ...R.needle, r);
  drawFrond(c, ...R.frond);
  drawFan(c, ...R.fan);
  drawSpray(c, ...R.spray, r);
  drawBark(c, ...R.barkFurrow, r, false);
  drawBark(c, ...R.barkSmooth, r, true);
  const img = downsample(c, 64, 64);
  // a transparent 1-texel gutter round every leaf region: bilinear filtering at a card's edge must never pick up a
  // neighbour region's texels (a bark column next to a card edge drew thin opaque "whiskers" along edge-on cards)
  for (const k of ['broad', 'fine', 'needle', 'frond', 'fan', 'spray']) {
    const [x0, y0, w, h] = R[k];
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (x === x0 || y === y0 || x === x0 + w - 1 || y === y0 + h - 1) img.A[y * 64 + x] = 0;
  }
  atlasCache = packCI4(img, 64, 64);
  atlasCache.img = img;
  return atlasCache;
}

// decode one atlas texel -> [r, g, b, a] 0..255 (for the software renderers)
export function atlasTexel(t, x, y) {
  x = ((x % t.w) + t.w) % t.w; y = ((y % t.h) + t.h) % t.h;
  const i = y * t.w + x;
  const k = (t.bytes[i >> 1] >> ((i & 1) ? 0 : 4)) & 15;
  const v = (t.palette[k * 2] << 8) | t.palette[k * 2 + 1];
  return [((v >> 11) & 31) * 255 / 31, ((v >> 6) & 31) * 255 / 31, ((v >> 1) & 31) * 255 / 31, (v & 1) ? 255 : 0];
}
// bilinear like the RDP (after the palette lookup)
export function atlasSampler(t) {
  return {
    sample: (s, tt) => {
      const x = s - 0.5, y = tt - 0.5, x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
      const a = atlasTexel(t, x0, y0), b = atlasTexel(t, x0 + 1, y0), c = atlasTexel(t, x0, y0 + 1), d = atlasTexel(t, x0 + 1, y0 + 1);
      return [0, 1, 2, 3].map((k) => (a[k] * (1 - fx) + b[k] * fx) * (1 - fy) + (c[k] * (1 - fx) + d[k] * fx) * fy);
    },
  };
}

// blossoms (vegetation.js blossom cards, the alpha layer's second texture where a species flowers): 32 x 32 CI4,
// panicles of small five-petalled florets with leaf-sized gaps between them (the green crown shows through), a
// neutral ramp: the vertex colour is the flower colour
let bloomCache = null;
export function bloomTexture() {
  if (bloomCache) return bloomCache;
  const c = hiCanvas(32, 32);
  const r = rng(2029);
  const clusters = [[9, 8], [22, 7], [6, 20], [16, 16], [26, 19], [12, 27], [24, 28]];
  for (const [cx0, cy0] of clusters) {
    const n = 11 + Math.floor(r() * 5), R = 3.6 + r() * 1.2;
    for (let k = 0; k < n; k++) {
      const a = r() * 6.28, d = Math.sqrt(r()) * R;
      const fx = cx0 + Math.cos(a) * d, fy = cy0 + Math.sin(a) * d * 0.9;
      const lit = Math.max(0.45, Math.min(1, 0.85 - 0.12 * (fy - cy0) / R - 0.08 * (fx - cx0) / R + (r() - 0.5) * 0.15));
      const pr = 0.75 + r() * 0.25, rot = r() * 6.28;
      for (let q = 0; q < 5; q++) { const b = rot + (q / 5) * 6.28; c.ellipse(fx + Math.cos(b) * pr * 0.75, fy + Math.sin(b) * pr * 0.75, pr * 0.8, pr * 0.55, b, () => lit * (0.88 + 0.12 * Math.cos(b + 2))); }
      c.ellipse(fx, fy, 0.45, 0.45, 0, () => lit * 0.55);
    }
  }
  const img = downsample(c, 32, 32);
  for (let i = 0; i < 32; i++) for (const j of [0, 31]) { img.A[j * 32 + i] = 0; img.A[i * 32 + j] = 0; }
  bloomCache = packCI4(img, 32, 32, true);
  return bloomCache;
}

// the forest blanket's texture: the broadleaf (or needle) clumps tiled seamlessly over 64 x 64, deep gaps
const canopyCache = new Map();
export function canopyTexture(needle = false) {
  if (canopyCache.has(needle)) return canopyCache.get(needle);
  const c = hiCanvas(64, 64);
  const r = rng(needle ? 551 : 337);
  for (let i = 0; i < c.I.length; i++) { c.I[i] = 0.22; c.A[i] = 1; }
  const wrapEllipse = (cx, cy, ra, rb, ang, fn) => { for (const ox of [-64, 0, 64]) for (const oy of [-64, 0, 64]) c.ellipse(cx + ox, cy + oy, ra, rb, ang, fn); };
  // clumps (crowns seen from above / the side): each a dome of leaves lit from the upper left
  const clumps = needle ? 26 : 18;
  for (let k = 0; k < clumps; k++) {
    const cx = r() * 64, cy = r() * 64, R = needle ? 5 + r() * 3 : 7 + r() * 4;
    const n = needle ? 70 : 90;
    for (let q = 0; q < n; q++) {
      const a = r() * 6.28, d = Math.sqrt(r());
      const px = cx + Math.cos(a) * d * R, py = cy + Math.sin(a) * d * R;
      const lit = -0.3 * ((px - cx) + (py - cy)) / R / 1.4;
      const l = Math.max(0.24, Math.min(1, 0.5 + 0.3 * (1 - d) + lit + (r() - 0.5) * 0.2 + (q > n * 0.7 ? 0.1 : 0)));
      const ang = needle ? a + (r() - 0.5) * 0.6 : a + (r() - 0.5) * 1.2;
      if (needle) wrapEllipse(px, py, 2.0 + r() * 0.7, 0.72, ang, leafFn(l, 0.88));
      else wrapEllipse(px, py, 2.6 + r() * 0.8, 1.5 + r() * 0.4, ang, leafFn(l));
    }
  }
  const img = downsample(c, 64, 64);
  img.A.fill(1);
  const t = packCI4(img, 64, 64);
  canopyCache.set(needle, t);
  return t;
}

// ---- ground plants (dressing.js): 64 x 32 RGBA16, 1-bit alpha, in the place's own colours ---------------
// regions (16 x 32 each, a card maps one): 0 grass tuft, 1 grass + wildflowers, 2 broad-leaved weeds / ferns,
// 3 the climate's special: reeds and dry grass (dry), big tropical leaves (wet), agave rosette (desert)
export const PLANT_REG = [[0, 0, 16, 32], [16, 0, 16, 32], [32, 0, 16, 32], [48, 0, 16, 32]];
export function plantAtlas({ grass = [90, 130, 56], dry = [180, 165, 110], flowers = [[250, 248, 240], [255, 214, 60], [236, 120, 170], [170, 140, 240]], special = 'reeds', fern = false } = {}) {
  const w = 64, h = 32, SS = 4;
  const c = hiCanvas(w, h, SS);
  const col = new Float32Array(w * SS * h * SS * 3);
  const put = (cx, cy, ra, rb, ang, rgb, shadeFn) => {
    c.ellipse(cx, cy, ra, rb, ang, (u, v) => {
      const s = shadeFn ? shadeFn(u, v) : 1;
      return s;
    });
    // colour: write where the ellipse just wrote (I = shade); a second pass below multiplies
    const R = Math.max(ra, rb), ca = Math.cos(ang), sa = Math.sin(ang);
    for (let y = Math.floor((cy - R) * SS); y <= Math.ceil((cy + R) * SS); y++) for (let x = Math.floor((cx - R) * SS); x <= Math.ceil((cx + R) * SS); x++) {
      if (x < 0 || y < 0 || x >= c.W || y >= c.H) continue;
      const dx = (x + 0.5) / SS - cx, dy = (y + 0.5) / SS - cy;
      const u = (dx * ca + dy * sa) / ra, v = (-dx * sa + dy * ca) / rb;
      if (u * u + v * v > 1) continue;
      const i = y * c.W + x;
      col[i * 3] = rgb[0]; col[i * 3 + 1] = rgb[1]; col[i * 3 + 2] = rgb[2];
    }
  };
  const r = rng(4242);
  const blade = (x0, bx, hh, lean, wid, l, tone) => {
    // a grass blade from the bottom (y = 31) up: short overlapping ellipses along a curve
    const steps = Math.ceil(hh / 1.1);
    for (let k = 0; k < steps; k++) {
      const f = k / steps, y = h - 1 - f * hh, x = x0 + bx + lean * f * f;
      const ww = wid * (1 - f * 0.8);
      const ll = l * (0.62 + 0.45 * f);
      put(x, y, 0.95, Math.max(0.42, ww), Math.PI / 2 + lean * 0.06, tone.map((v) => v * ll));
    }
  };
  const grassTone = (k) => grass.map((v, q) => Math.min(255, v * (0.92 + 0.16 * ((k * 7) % 5) / 4) * 1.25));
  // 0: a grass tuft, 1: grass with flowers
  for (const reg of [0, 1]) {
    const x0 = PLANT_REG[reg][0];
    for (let k = 0; k < 15; k++) blade(x0, 2 + r() * 12, 13 + r() * 17, (r() - 0.5) * 8, 0.9 + r() * 0.5, 0.75 + r() * 0.3, grassTone(k));
    if (reg === 1) for (let k = 0; k < 7; k++) {
      const fx = x0 + 2.5 + r() * 11, fy = 2 + r() * 13, fc = flowers[k % flowers.length];
      blade(x0, fx - x0, h - 1 - fy, (r() - 0.5) * 2, 0.5, 0.85, grassTone(k));
      for (let p = 0; p < 5; p++) { const a = (p / 5) * 6.28 + r(); put(fx + Math.cos(a) * 0.9, fy + Math.sin(a) * 0.9, 0.85, 0.7, a, fc.map((v) => v * (0.85 + 0.15 * Math.sin(a + 2)))); }
      put(fx, fy, 0.55, 0.55, 0, [250, 210, 70]);
    }
  }
  // 2: broad-leaved weeds (dock, plantain, clover) or a fern
  {
    const x0 = PLANT_REG[2][0];
    if (fern) for (let k = 0; k < 6; k++) {
      const a = -Math.PI / 2 + (k - 2.5) * 0.33, L = 18 + r() * 9;
      for (let q = 2; q < L; q += 1.1) {
        const f = q / L, px = x0 + 8 + Math.cos(a) * q, py = h - 1 + Math.sin(a) * q + f * f * 6;
        const lw = 3.2 * Math.sin(Math.PI * Math.min(1, f * 1.1));
        for (const sg of [-1, 1]) put(px + sg * lw * 0.5 * Math.cos(a + Math.PI / 2), py + sg * lw * 0.5 * Math.sin(a + Math.PI / 2), lw * 0.55, 0.5, a + sg * 1.1, grassTone(k).map((v) => v * (0.7 + 0.35 * (1 - f))));
      }
    } else for (let k = 0; k < 9; k++) {
      const a = -Math.PI / 2 + (r() - 0.5) * 2.2, L = 6 + r() * 7;
      put(x0 + 8 + Math.cos(a) * L / 2, h - 1 + Math.sin(a) * L / 2, L / 2, 1.8 + r() * 0.8, a, grassTone(k + 3).map((v) => v * (0.7 + r() * 0.4)), (u) => 0.8 + 0.25 * u);
    }
  }
  // 3: the climate's special plant
  {
    const x0 = PLANT_REG[3][0];
    if (special === 'tropical') for (let k = 0; k < 4; k++) {
      // big heart-shaped / paddle leaves on stems (taro, philodendron, young banana)
      const a = -Math.PI / 2 + (k - 1.5) * 0.45, L = 14 + r() * 8;
      put(x0 + 8 + Math.cos(a) * L * 0.5, h - 1 + Math.sin(a) * L * 0.5, L * 0.5, 0.45, a, grassTone(k).map((v) => v * 0.7));
      const tx = x0 + 8 + Math.cos(a) * L, ty = h - 1 + Math.sin(a) * L;
      put(tx, ty + 2, 4.3, 3.1, a + 1.3 + (r() - 0.5) * 0.5, grassTone(k).map((v) => v * 0.95), (u, v) => 0.75 + 0.3 * (v + 1) / 2);
    } else if (special === 'agave') for (let k = 0; k < 9; k++) {
      const a = -Math.PI / 2 + (k - 4) * 0.3, L = 9 + (4 - Math.abs(k - 4)) * 2.3;
      put(x0 + 8 + Math.cos(a) * L / 2, h - 1 + Math.sin(a) * L / 2, L / 2, 1.5, a, [120, 150, 130].map((v) => v * (0.8 + 0.1 * (k % 3))), (u) => 0.75 + 0.3 * u);
    } else for (let k = 0; k < 13; k++) blade(x0, 2 + r() * 12, 18 + r() * 13, (r() - 0.5) * 5, 0.8, 0.85 + r() * 0.2, dry.map((v) => v * (0.95 + r() * 0.15)));
  }
  // pack: covered -> the colour x the shade, dilated into the empty texels (no dark fringes when filtered)
  const v = new Uint16Array(w * h);
  const rgb = new Float32Array(w * h * 3), cov = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let n = 0; const s = [0, 0, 0];
    for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) { const q = (y * SS + j) * c.W + x * SS + i; if (c.A[q]) { n++; s[0] += col[q * 3] * c.I[q]; s[1] += col[q * 3 + 1] * c.I[q]; s[2] += col[q * 3 + 2] * c.I[q]; } }
    const o = y * w + x;
    if (n) { rgb[o * 3] = s[0] / n; rgb[o * 3 + 1] = s[1] / n; rgb[o * 3 + 2] = s[2] / n; }
    cov[o] = n * 2 >= SS * SS ? 1 : n ? 2 : 0;
  }
  dilate(rgb, cov, w, h);
  for (let i = 0; i < w * h; i++) v[i] = rgba5551(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2], cov[i] === 1 ? 255 : 0);
  return { fmt: 'rgba16', w, h, bytes: u16be(v) };
}

function dilate(rgb, cov, w, h) {
  // empty texels take the mean colour of their covered neighbours (a few passes)
  for (let pass = 0; pass < 3; pass++) {
    const add = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = y * w + x;
      if (cov[o]) continue;
      const s = [0, 0, 0]; let n = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const X = x + dx, Y = y + dy;
        if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
        const q = Y * w + X;
        if (cov[q]) { s[0] += rgb[q * 3]; s[1] += rgb[q * 3 + 1]; s[2] += rgb[q * 3 + 2]; n++; }
      }
      if (n) add.push([o, s.map((v) => v / n)]);
    }
    for (const [o, c] of add) { rgb.set(c, o * 3); cov[o] = 3; }
  }
}

// ---- impostors: the near model rendered from the side, orthographic, into 32 x 64 RGBA16 (1-bit alpha) --------
// tris: [{ v: [{x,y,z,s,t,r,g,b}], alpha }] in units around the trunk foot (0,0,0); view along +z (from the south)
// box: { w, h } the half width and the height the texture spans (units)
export function rasterImpostor(tris, atlas, { w, h, W = 32, H = 64, SS = 3, yaw = 0 } = {}) {
  const X = W * SS, Y = H * SS;
  const col = new Float32Array(X * Y * 3), dep = new Float32Array(X * Y).fill(Infinity), cov = new Uint8Array(X * Y);
  const ca = Math.cos(yaw), sa = Math.sin(yaw);
  const proj = (v) => { const x = v.x * ca - v.z * sa, z = v.x * sa + v.z * ca; return [(x / w * 0.5 + 0.5) * X, (1 - v.y / h) * Y, z]; };
  const smps = new Map(), smpOf = (t) => { if (!smps.has(t)) smps.set(t, atlasSampler(t)); return smps.get(t); };
  for (const tri of tris) {
    const P = tri.v.map(proj);
    const area = (P[1][0] - P[0][0]) * (P[2][1] - P[0][1]) - (P[1][1] - P[0][1]) * (P[2][0] - P[0][0]);
    if (Math.abs(area) < 1e-6) continue;
    if (tri.cull && area > 0) continue;
    const x0 = Math.max(0, Math.floor(Math.min(P[0][0], P[1][0], P[2][0]))), x1 = Math.min(X - 1, Math.ceil(Math.max(P[0][0], P[1][0], P[2][0])));
    const y0 = Math.max(0, Math.floor(Math.min(P[0][1], P[1][1], P[2][1]))), y1 = Math.min(Y - 1, Math.ceil(Math.max(P[0][1], P[1][1], P[2][1])));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5;
      const w0 = ((P[1][0] - px) * (P[2][1] - py) - (P[1][1] - py) * (P[2][0] - px)) / area;
      const w1 = ((P[2][0] - px) * (P[0][1] - py) - (P[2][1] - py) * (P[0][0] - px)) / area;
      const w2 = 1 - w0 - w1;
      if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
      const z = w0 * P[0][2] + w1 * P[1][2] + w2 * P[2][2];
      const i = y * X + x;
      if (z >= dep[i]) continue;
      const A = tri.v[0], B = tri.v[1], C = tri.v[2];
      const tx = smpOf(tri.tex || atlas).sample(w0 * A.s + w1 * B.s + w2 * C.s, w0 * A.t + w1 * B.t + w2 * C.t);
      if (tri.alpha && tx[3] < 128) continue;
      dep[i] = z; cov[i] = 1;
      col[i * 3] = (w0 * A.r + w1 * B.r + w2 * C.r) * tx[0] / 255;
      col[i * 3 + 1] = (w0 * A.g + w1 * B.g + w2 * C.g) * tx[1] / 255;
      col[i * 3 + 2] = (w0 * A.b + w1 * B.b + w2 * C.b) * tx[2] / 255;
    }
  }
  const rgb = new Float32Array(W * H * 3), c2 = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let n = 0; const s = [0, 0, 0];
    for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) { const q = (y * SS + j) * X + x * SS + i; if (cov[q]) { n++; s[0] += col[q * 3]; s[1] += col[q * 3 + 1]; s[2] += col[q * 3 + 2]; } }
    const o = y * W + x;
    if (n) { rgb[o * 3] = s[0] / n; rgb[o * 3 + 1] = s[1] / n; rgb[o * 3 + 2] = s[2] / n; }
    // (a little under half covered still counts: thin trunks and the crown's rim survive the down-scaling)
    c2[o] = n * 2.6 >= SS * SS ? 1 : 0;
  }
  dilate(rgb, c2, W, H);
  const v = new Uint16Array(W * H);
  for (let i = 0; i < W * H; i++) v[i] = rgba5551(Math.min(255, rgb[i * 3]), Math.min(255, rgb[i * 3 + 1]), Math.min(255, rgb[i * 3 + 2]), c2[i] === 1 ? 255 : 0);
  return { fmt: 'rgba16', w: W, h: H, bytes: u16be(v) };
}
