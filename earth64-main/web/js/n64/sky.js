// The sky: a 360-degree panorama drawn by the base's sky renderer (base/patches/src__game__skybox.c.patch: screen-
// aligned texture rectangles placed with the camera's real field of view, so the panorama's horizon sits on the
// world's horizon). Everything is computed for the place: the sun where light.js puts it, a single-scattering
// atmosphere (Rayleigh blue overhead, Mie glow round the sun, the climate's haze at the horizon), clouds of the
// climate ray-marched as height fields (cumulus with lit tops and shaded bases, towering cumulus in the humid
// tropics, stratocumulus decks up north, altocumulus, cirrus), and beyond the level's edge the real world around
// it (skyland.js: terrain, coasts, sea, a far city of the scene's own building heights), hazed with distance.
//
// Panorama (also the debug image): PANO_W x PANO_H linear-then-toned RGB, x = compass direction clockwise from
// north (x * 360 / PANO_W degrees), row y has elevation (128 - y) * 0.9375 degrees (row 32 = the zenith; rows
// above it are the sky behind the zenith, as seen when looking up past it).
//
// ROM form (FORMAT_NOTES G3, "SKY2"): 8 x 8 tiles of 64 x 32 CI8 texels with ONE 256-colour TLUT; tile (c, r)
// covers compass c * 45 .. (c + 1) * 45 degrees and elevation 120 - r * 30 .. 90 - r * 30, its edge texels shared
// with the neighbours (texel 0 and 63 lie exactly on the borders, so bilinear filtering joins the tiles without a
// seam). Identical tiles are stored once.
//
//   const S = makeSky(scene, light, { lib, name });
//   S.image (Float32Array PANO_W*PANO_H*3, 0..255), S.fog [r,g,b], S.zenith [r,g,b], S.tiles Map(label -> texture),
//   S.sky2 { cols, rows, tw, th, tlut: label, list: [cols*rows labels] }, S.ms (generation time), S.source

import { regionOf } from './ground.js';
import { renderLand } from './skyland.js';

export let PANO_W = 512, PANO_H = 256, HORIZON_ROW = 128, DEG_PER_ROW = 0.9375;
export let SKY_W = PANO_W, SKY_H = PANO_H;
export let SKY_COLS = 8, SKY_ROWS = 8;
export const SKY_TW = 64, SKY_TH = 32;
let ZR = 32; // the zenith's row
// (scale k: a k times sharper panorama in k x k as many tiles -- film ROMs for the promo, detail.skyScale)
function setSkyScale(k = 1) {
  k = Math.max(1, Math.round(k));
  PANO_W = 512 * k; PANO_H = 256 * k; HORIZON_ROW = 128 * k; DEG_PER_ROW = 0.9375 / k; ZR = 32 * k;
  SKY_W = PANO_W; SKY_H = PANO_H; SKY_COLS = 8 * k; SKY_ROWS = 8 * k;
}

const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const rowEl = (y) => (HORIZON_ROW - y) * DEG_PER_ROW;

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

// ---- noise: a tileable smooth value-noise texture (16 lattice cells per 256 texels), sampled bilinearly;
// fbm() sums rotated, offset octaves of it. One feature unit = one lattice cell.
const NT = 256, NCELL = 16;
let NOISE = null; // Float32Array NT * NT
function noiseTex() {
  if (NOISE) return NOISE;
  const r = rng(0x5eed), L = new Float32Array(NCELL * NCELL).map(() => r());
  const L2 = new Float32Array(NCELL * 2 * NCELL * 2).map(() => r());
  const out = new Float32Array(NT * NT);
  const q = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const lat = (G, n, x, y) => {
    const i = Math.floor(x), j = Math.floor(y), u = q(x - i), v = q(y - j);
    const a = G[(j % n) * n + (i % n)], b = G[(j % n) * n + ((i + 1) % n)], c = G[((j + 1) % n) * n + (i % n)], d = G[((j + 1) % n) * n + ((i + 1) % n)];
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  };
  let mn = Infinity, mx = -Infinity;
  for (let y = 0; y < NT; y++) for (let x = 0; x < NT; x++) {
    const v = lat(L, NCELL, (x / NT) * NCELL, (y / NT) * NCELL) * 0.72 + lat(L2, NCELL * 2, (x / NT) * NCELL * 2, (y / NT) * NCELL * 2) * 0.28;
    out[y * NT + x] = v; if (v < mn) mn = v; if (v > mx) mx = v;
  }
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - mn) / (mx - mn);
  NOISE = out;
  return out;
}
function nz(x, y) { // x, y in feature units (|x|, |y| < 65536)
  const N = NOISE;
  const fx = x * (NT / NCELL) + 1048576, fy = y * (NT / NCELL) + 1048576;
  const xi = fx | 0, yi = fy | 0, u = fx - xi, v = fy - yi;
  const i = xi & (NT - 1), j = (yi & (NT - 1)) * NT, i1 = (i + 1) & (NT - 1), j1 = ((yi + 1) & (NT - 1)) * NT;
  const a = N[j + i], b = N[j + i1], c = N[j1 + i], d = N[j1 + i1];
  const ab = a + (b - a) * u;
  return ab + (c + (d - c) * u - ab) * v;
}
const ROT = [[1, 0, 0, 0], [0.8, 0.6, 3.1, 7.7], [-0.6, 0.8, 11.3, 2.9], [0.28, -0.96, 5.7, 13.1], [-0.96, -0.28, 17.9, 9.4], [0.6, -0.8, 1.3, 21.7]];
// fbm with octaves that would alias (smaller than ~2 footprints fp, in feature units) faded to their mean
const FBM_TOT = [0, 0.5, 0.75, 0.875, 0.9375, 0.96875, 0.984375];
// one octave of fbm(), faded to its mean where it would alias
function octave(x, y, o, fp) {
  const f = OCT_F[o], w = fp > 0 ? 1.6 - fp * f * 2.2 : 1;
  if (w <= 0) return 0.5;
  const R = ROT[o], n = nz((R[0] * x - R[1] * y) * f + R[2], (R[1] * x + R[0] * y) * f + R[3]);
  return w >= 1 ? n : n * w + 0.5 * (1 - w);
}
const OCT_F = [1, 2.03, 4.1209, 8.3654, 16.9818, 34.4731];

function fbm(x, y, oct, fp = 0, billow = 0) {
  let s = 0, a = 0.5, f = 1;
  for (let o = 0; o < oct; o++) {
    const w = fp > 0 ? 1.6 - fp * f * 2.2 : 1;
    // (this octave and all finer ones would alias: their mean)
    if (w <= 0) { s += 0.5 * (FBM_TOT[oct] - FBM_TOT[o]); break; }
    const R = ROT[o];
    let n = nz((R[0] * x - R[1] * y) * f + R[2], (R[1] * x + R[0] * y) * f + R[3]);
    if (billow && o >= 2) n = 1 - Math.abs(n * 2 - 1) * billow - (1 - billow) * (1 - n);
    s += w >= 1 ? a * n : a * (n * w + 0.5 * (1 - w));
    a *= 0.5; f *= 2.03;
  }
  return s / FBM_TOT[oct];
}
// coverage -> threshold of fbm (its distribution is narrow and not uniform): measured once
let CDF = null;
function fbmThreshold(cov) {
  if (!CDF) {
    noiseTex();
    const r = rng(77), v = [];
    for (let i = 0; i < 6000; i++) v.push(fbm(r() * 64, r() * 64, 5));
    CDF = v.sort((a, b) => a - b);
  }
  return CDF[Math.max(0, Math.min(CDF.length - 1, Math.round((1 - cov) * (CDF.length - 1))))];
}

// ---- styles per climate (C.biome); coverage etc. vary a little per place (seeded by the coordinates)
// turb: Mie haze; vis: visibility (km) for clouds and land; cu / sc: cumulus / stratocumulus height-field layers
// { cov, base (m above ground), thick (m), scale (m per feature) , tower }; ac: altocumulus cover; ci: cirrus cover
const STYLES = {
  rainforest: { turb: 2.7, vis: 26, cu: { cov: 0.32, base: 800, thick: 1300, scale: 1250, tower: 0.9 }, ci: 0.25, ac: 0, sat: 0.95, warm: 0.0 },
  savanna: { turb: 2.4, vis: 38, cu: { cov: 0.25, base: 1200, thick: 1000, scale: 1150, tower: 0.55 }, ci: 0.3, ac: 0.1, sat: 1.0, warm: 0.02 },
  desert: { turb: 3.0, vis: 32, cu: { cov: 0.015, base: 2600, thick: 500, scale: 900, tower: 0 }, ci: 0.3, ac: 0, sat: 0.82, warm: 0.06, dust: [1.0, 0.9, 0.75] },
  steppe: { turb: 2.4, vis: 60, cu: { cov: 0.22, base: 1600, thick: 750, scale: 1000, tower: 0.2 }, ci: 0.35, ac: 0.1, sat: 1.0, warm: 0.02 },
  mediterranean: { turb: 2.3, vis: 50, cu: { cov: 0.12, base: 1500, thick: 550, scale: 900, tower: 0.1 }, ci: 0.35, ac: 0.15, sat: 1.05, warm: 0.03 },
  temperate: { turb: 2.3, vis: 42, cu: { cov: 0.27, base: 1100, thick: 750, scale: 1000, tower: 0.25 }, ci: 0.3, ac: 0.2, sat: 1.0, warm: 0.0 },
  boreal: { turb: 2.0, vis: 60, sc: { cov: 0.48, base: 850, thick: 500, scale: 2400, tower: 0 }, ci: 0.25, ac: 0.1, sat: 0.95, warm: 0.0 },
  tundra: { turb: 1.9, vis: 70, sc: { cov: 0.55, base: 700, thick: 450, scale: 2800, tower: 0 }, ci: 0.2, ac: 0, sat: 0.9, warm: 0.0 },
  alpine: { turb: 1.6, vis: 85, cu: { cov: 0.2, base: 1500, thick: 1000, scale: 950, tower: 0.4 }, ci: 0.35, ac: 0.1, sat: 1.08, warm: 0.0 },
  ice: { turb: 1.7, vis: 90, sc: { cov: 0.38, base: 800, thick: 400, scale: 2800, tower: 0 }, ci: 0.25, ac: 0, sat: 0.92, warm: 0.0 },
};

export function skyStyle(scene, light) {
  const region = regionOf(scene), C = region.climate || {};
  const base = STYLES[C.biome] || STYLES.temperate;
  const r = rng(Math.round(((region.lat || 0) * 1000 + (region.lon || 0) * 77) * 13) >>> 0);
  const vary = (v, k) => v * (1 - k + 2 * k * r());
  const lay = (L) => L && { ...L, cov: clamp01(vary(L.cov, 0.3)), scale: vary(L.scale, 0.2), wind: r() * Math.PI, seed: r() * 50 };
  return { ...base, cu: lay(base.cu), sc: lay(base.sc), ci: vary(base.ci, 0.4), ac: vary(base.ac, 0.5), ciWind: r() * Math.PI, seed: r() * 100, region, C };
}

// ---- the atmosphere: single scattering, Rayleigh + Mie, sun light reddened by its own air mass
const BR = [5.8e-6, 13.5e-6, 33.1e-6], HR = 8000, HM = 1200;
// a grade on the sky dome only: a little deeper blue than the plain model (the N64 palette likes it vivid)
const GRADE = [0.8, 0.96, 1.22], SKYSAT = 1.3;
const airmass = (elDeg) => 1 / (Math.sin(Math.max(0, elDeg) * D2R) + 0.50572 * Math.pow(Math.max(0, elDeg) + 6.07995, -1.6364));

function makeAtmosphere(st, sunDir) {
  const bm = 2.0e-5 * (st.turb / 2);
  const tR = BR.map((b) => b * HR), tM = bm * HM;
  const sunEl = Math.asin(sunDir[1]) * R2D;
  const ms = airmass(sunEl);
  const sunT = tR.map((t) => Math.exp(-(t + tM * 1.1) * ms));
  const dust = st.dust || [1, 1, 1];
  const g = 0.8, g2 = g * g;
  // radiance (linear, sun = 20) along direction (az, el in radians)
  const E = 20;
  // what depends on the elevation only (air mass, extinction), per channel: [k1, k2] with
  // radiance = k1 * scatter(cosT) + k2
  const MS = [0.8, 1.05, 1.3];
  function rowTerms(dy, rt) {
    const el = Math.asin(Math.max(-1, Math.min(1, dy))) * R2D;
    const m = airmass(Math.max(el, 0));
    for (let c = 0; c < 3; c++) {
      const tau = (tR[c] + tM) * m;
      rt[c * 2] = (GRADE[c] * E * sunT[c] * (1 - Math.exp(-tau))) / (tR[c] + tM);
      rt[c * 2 + 1] = GRADE[c] * E * sunT[c] * 0.0025 * (1 - Math.exp(-tau * 0.6)) * MS[c];
    }
    return rt;
  }
  function atRow(rt, cosT, out) {
    const PR = 0.0596831 * (1 + cosT * cosT);
    const q = 1 + g2 - 2 * g * cosT, PM = (1 - g2) / (12.566371 * q * Math.sqrt(q));
    // (a little multiple scattering in k2: the bright horizon band and a sky that is never black)
    for (let c = 0; c < 3; c++) out[c] = rt[c * 2] * (tR[c] * PR + tM * PM * dust[c]) + rt[c * 2 + 1];
    // the sky's own saturation (clouds and land keep theirs)
    const l = out[0] * 0.2126 + out[1] * 0.7152 + out[2] * 0.0722;
    out[0] = Math.max(0, l + (out[0] - l) * SKYSAT); out[1] = Math.max(0, l + (out[1] - l) * SKYSAT); out[2] = Math.max(0, l + (out[2] - l) * SKYSAT);
    return out;
  }
  const rt0 = new Float32Array(6);
  function at(dx, dy, dz, out) {
    return atRow(rowTerms(dy, rt0), dx * sunDir[0] + dy * sunDir[1] + dz * sunDir[2], out);
  }
  const sunCol = sunT.map((t, c) => E * 0.055 * t * dust[c] * (0.35 + 0.65 * clamp01(sunEl / 12)));
  return { at, rowTerms, atRow, sunT, sunCol, sunEl };
}

// ---- clouds: a height-field layer seen by marching the ray through its slab
function makeLayer(L, kind) {
  const thr = fbmThreshold(L.cov);
  const cw = Math.cos(L.wind), sw = Math.sin(L.wind);
  const flat = kind === 'sc';
  // density 0..1 and the top height (m) at (x, z) metres; fp = footprint in metres
  const thrLow = fbmThreshold(Math.min(0.9, L.cov * 1.15));
  const towerMax = 1 + (L.tower || 0) * 2.4;
  // hAbove: how far above the base the point is (skips the fine octaves where no cloud can reach)
  function field(x, z, fp, out, hAbove = -1) {
    // wind-stretched coordinates
    const u = (x * cw + z * sw) / L.scale, v = (-x * sw + z * cw) / (L.scale * (flat ? 0.75 : 1.1));
    const ff = fp / L.scale;
    // the cloud's body (smooth, low octaves) sets its height; the fine octaves only its ragged edge
    // (a cheap early out: the first two octaves plus the most the third can add)
    const us = u + L.seed;
    const p2 = 0.5 * octave(us, v, 0, ff) + 0.25 * octave(us, v, 1, ff);
    if ((p2 + 0.125 - 0.875 * thrLow) / (0.875 * Math.max(0.05, 1 - thrLow)) <= -0.08) { out[0] = 0; out[1] = 0; return out; }
    const fl = (p2 + 0.125 * octave(us, v, 2, ff)) / 0.875;

    const cl = (fl - thrLow) / Math.max(0.05, 1 - thrLow);
    if (cl <= -0.08 || (hAbove > 0 && hAbove > L.thick * 1.1 * towerMax * (flat ? 1 : Math.pow(clamp01(cl * 2.2), 0.55)))) { out[0] = 0; out[1] = 0; return out; }
    const fh = fbm(u * 2.7 + L.seed + 3.3, v * 2.7 + 1.7, 3, ff * 2.7, flat ? 0 : 0.6);
    const c = cl + (fh - 0.5) * (flat ? 0.22 : 0.3);
    if (c <= 0) { out[0] = 0; out[1] = 0; return out; }
    const D = clamp01(c * (flat ? 6 : 4));
    let th = L.thick * (flat ? 0.5 + 0.5 * D : Math.pow(clamp01(cl * 2.2), 0.55) * (0.55 + 0.45 * D)) * (0.9 + 0.2 * fh);
    if (L.tower) { const t = nz(u * 0.21 + 9.1, v * 0.21 + 3.3); th *= 1 + L.tower * Math.max(0, t - 0.55) * 5 * smooth(0.15, 0.6, cl); }
    out[0] = D; out[1] = th; out[2] = fh;
    return out;
  }
  return { L, field, kind };
}

// height of the ray above the ground after t metres at elevation sin(el) (the earth curves away)
const R_EARTH = 6371000;

export function proceduralSky(scene, light, st = skyStyle(scene, light)) {
  const T = [Date.now()], lap = (k) => { const n = Date.now(); T.push(n); timing[k] = n - T[T.length - 2]; };
  const timing = {};
  noiseTex();
  fbmThreshold(0.5);
  lap('noise');
  const W = PANO_W, H = PANO_H;
  const region = st.region;
  // the sun: light.js azimuth (clockwise from north) / elevation; sky frame x east, y up, z north
  const sa = light.azimuth * D2R, se = light.elevation * D2R;
  const sunDir = [Math.sin(sa) * Math.cos(se), Math.sin(se), Math.cos(sa) * Math.cos(se)];
  const atm = makeAtmosphere(st, sunDir);
  const img = new Float32Array(W * H * 3);
  const c3 = [0, 0, 0];
  // the light on clouds and land: the hues of the level's own baked light (light.js key + ambient, so the far
  // land matches the near), the strengths from the atmosphere (the sky's mean brightness, the sun's air mass)
  let amb = 0;
  for (let k = 0; k < 24; k++) { const a = k * 0.2618 * 2, e = (k % 3) * 0.45 + 0.12; atm.at(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e), c3); amb += (c3[0] + c3[1] + c3[2]) / 3; }
  amb = (amb / 24) * 2.6;
  const lamb = light.ambient || [0.6, 0.65, 0.74], lm = (lamb[0] + lamb[1] + lamb[2]) / 3;
  const skyAmb = lamb.map((v) => (v / lm) * amb);
  const lkey = light.key || [0.5, 0.47, 0.4], km = (lkey[0] + lkey[1] + lkey[2]) / 3;
  const sm = (atm.sunCol[0] + atm.sunCol[1] + atm.sunCol[2]) / 3;
  // (the sun's own reddening when low still shows: half the model's hue, half the key's)
  atm.sunCol = atm.sunCol.map((v, k) => 0.5 * v + 0.5 * (lkey[k] / km) * sm);
  const horizonCache = new Float32Array(W * 3);
  for (let x = 0; x < W; x++) {
    const a = (x / W) * Math.PI * 2;
    atm.at(Math.sin(a) * 0.9998, 0.02, Math.cos(a) * 0.9998, c3);
    horizonCache.set(c3, x * 3);
  }
  const horizonAt = (a) => { const x = (((Math.round((a / (Math.PI * 2)) * W) % W) + W) % W) * 3; return [horizonCache[x], horizonCache[x + 1], horizonCache[x + 2]]; };
  const skyAt = (a, elDeg) => { const e = elDeg * D2R; return atm.at(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e), [0, 0, 0]); };

  // 1. the atmosphere (+ the sun's disc), rows down to the horizon; below it the horizon haze
  // (rows past the zenith are copied at the end; below the horizon every row is the horizon's)
  const rt = new Float32Array(6), cos3 = Math.cos(3 * D2R);
  const SIN = new Float32Array(W), COS = new Float32Array(W);
  for (let x = 0; x < W; x++) { SIN[x] = Math.sin((x / W) * Math.PI * 2); COS[x] = Math.cos((x / W) * Math.PI * 2); }
  for (let y = ZR; y < H; y++) {
    const el = rowEl(y);
    if (el < 0) { img.copyWithin(y * W * 3, (y - 1) * W * 3, y * W * 3); continue; }
    const ee = el * D2R, ce = Math.cos(ee), dy = Math.sin(ee);
    atm.rowTerms(dy, rt);
    for (let x = 0; x < W; x++) {
      const dx = SIN[x] * ce, dz = COS[x] * ce;
      const cosS = dx * sunDir[0] + dy * sunDir[1] + dz * sunDir[2];
      atm.atRow(rt, cosS, c3);
      // the disc (0.27 degrees, widened to a texel) and a tight aureole
      if (cosS > cos3) { const d = Math.acos(Math.min(1, cosS)) * R2D; const k = smooth(1.3, 0.5, d) * 40 + Math.exp(-d / 0.7) * 2.5; for (let q = 0; q < 3; q++) c3[q] += atm.sunT[q] * k; }
      const o = (y * W + x) * 3;
      img[o] = c3[0]; img[o + 1] = c3[1]; img[o + 2] = c3[2];
    }
  }


  lap('atmosphere');
  // 2. the land beyond the level's edge (needed first: the clouds stop where it stands)
  // the level's fog colour (linear): the horizon away from the sun
  const fogLin = [0, 0, 0]; { let m = 0; for (let x = 0; x < W; x++) { const da = Math.abs((((x / W) * 360 - light.azimuth + 540) % 360) - 180); if (da < 70) continue; for (let k = 0; k < 3; k++) fogLin[k] += horizonCache[x * 3 + k]; m++; } for (let k = 0; k < 3; k++) fogLin[k] /= Math.max(1, m); }
  const land = renderLand({ scene, region, W, H, rowEl, sunDir, sunCol: atm.sunCol, skyAmb, horizonAt, skyAt, vis: st.vis, fogLin, layerVis: st.layerVis ?? (st.vis / 30), debug: !!globalThis.E64_SKYDBG });

  lap('land');
  // 3. the clouds, far to near: cirrus, altocumulus, then the low height-field layer
  const sunCol = atm.sunCol;
  const visM = st.vis * 1000;
  const g = 0.6, hg = (cosT, gg = g) => (1 - gg * gg) / (4 * Math.PI * Math.pow(1 + gg * gg - 2 * gg * cosT, 1.5));
  const ci = st.ci, ac = st.ac;
  const ciThr = fbmThreshold(Math.min(0.6, ci)), acThr = fbmThreshold(Math.min(0.5, ac));
  const cwi = Math.cos(st.ciWind), swi = Math.sin(st.ciWind);
  const low = st.cu ? makeLayer(st.cu, 'cu') : st.sc ? makeLayer(st.sc, 'sc') : null;
  const eyeH = 20;
  const pix = DEG_PER_ROW * D2R;
  const fo = [0, 0, 0];
  const planeT = (h, s) => { // distance to a layer h metres up along a ray with sin(el) = s (earth curvature)
    const b = s, c = (2 * (h - eyeH)) / R_EARTH;
    const k = 1 / (2 * R_EARTH);
    // k t^2 - b t + (h - eyeH) = 0 ->
    const disc = b * b - 4 * k * (h - eyeH);
    if (disc < 0) return Infinity;
    void c;
    return (b - Math.sqrt(disc)) / (2 * k);
  };
  // aerial perspective towards the sky behind (bg) after t metres
  const air = (t, cr, cg, cb, bgc, out) => {
    const T = Math.exp(-t / visM);
    out[0] = cr * T + bgc[0] * (1 - T); out[1] = cg * T + bgc[1] * (1 - T); out[2] = cb * T + bgc[2] * (1 - T);
    return out;
  };
  const bg = [0, 0, 0], ac3 = [0, 0, 0];
  for (let y = ZR; y < HORIZON_ROW; y++) {

    let el = rowEl(y), flip = false;
    if (el < 0.15) continue;
    const s = Math.sin(el * D2R), ce = Math.cos(el * D2R);
    // (high up a column is narrow -- 0.7 degrees x cos(el): every other one is enough, the rest interpolated)
    const half = el > 35;
    for (let x = 0; x < W; x += half ? 2 : 1) {
      const a = (x / W) * Math.PI * 2 + (flip ? Math.PI : 0);
      const xa = flip ? (x + W / 2) % W : x;
      const dx = Math.sin(a) * ce, dz = Math.cos(a) * ce;
      const cosS = dx * sunDir[0] + s * sunDir[1] + dz * sunDir[2];
      const tLand = flip ? Infinity : land.distAt(xa, el);
      const o = (y * W + x) * 3;
      let r = img[o], gg = img[o + 1], b = img[o + 2];
      bg[0] = r; bg[1] = gg; bg[2] = b;
      // cirrus: a thin streaky veil at 9 km
      if (ci > 0.01) {
        const t = planeT(9000, s);
        if (t < Math.min(tLand, 250000)) {
          const fp = (t * pix) / Math.max(0.05, s);
          const px = dx * t, pz = dz * t; // (horizontal position: dx, dz already carry cos el)
          const u = (px * cwi + pz * swi) / 14000, v = (-px * swi + pz * cwi) / 4500;
          const wv = fbm(u * 0.5 + 3, v * 0.5, 3, fp / 14000);
          const d = fbm(u + wv * 1.2, v + wv * 0.6, 5, fp / 4500);
          const al = clamp01((d - ciThr) * 2.6) * Math.min(1, ci * 1.6) * 0.42 * smooth(0.2, 3, el);
          if (al > 0) {
            const lum = 0.9 + 3.5 * hg(cosS, 0.7);
            const c = air(t, sunCol[0] * lum * 0.32 + skyAmb[0] * 0.14, sunCol[1] * lum * 0.32 + skyAmb[1] * 0.14, sunCol[2] * lum * 0.32 + skyAmb[2] * 0.14, bg, ac3);
            r += (c[0] - r) * al; gg += (c[1] - gg) * al; b += (c[2] - b) * al;
          }
        }
      }
      // altocumulus: small puffs in patches at 4 km
      if (ac > 0.01) {
        const t = planeT(4200, s);
        if (t < Math.min(tLand, 160000)) {
          const fp = (t * pix) / Math.max(0.05, s);
          const px = dx * t, pz = dz * t;
          const patch = fbm(px / 9000 + 11, pz / 9000, 3, fp / 9000);
          if (patch > 0.45) {
            const d = fbm(px / 420, pz / 380 + 5, 4, fp / 420);
            const dl = fbm((px + sunDir[0] * 90) / 420, (pz + sunDir[2] * 90) / 380 + 5, 4, fp / 420);
            const al = clamp01((d - acThr) * 5) * clamp01((patch - 0.45) * 6) * smooth(0.3, 4, el) * 0.85;
            if (al > 0) {
              const shade = clamp01(0.75 + (d - dl) * 4);
              const lum = (0.55 + 0.45 * shade) * (1 + 2.2 * hg(cosS, 0.6));
              const c = air(t, sunCol[0] * lum * 0.34 + skyAmb[0] * 0.2, sunCol[1] * lum * 0.34 + skyAmb[1] * 0.2, sunCol[2] * lum * 0.34 + skyAmb[2] * 0.2, bg, ac3);
              r += (c[0] - r) * al; gg += (c[1] - gg) * al; b += (c[2] - b) * al;
            }
          }
        }
      }
      // the low layer: cumulus / stratocumulus, marched through its slab
      if (low) {
        const L = low.L;
        const t0 = planeT(L.base, s);
        const tMax = Math.min(tLand, 110000);
        if (t0 < tMax) {
          let t1 = planeT(L.base + L.thick * (1 + (L.tower || 0) * 2.5), s);
          if (!(t1 < tMax)) t1 = tMax;
          let t = t0, hit = -1, first = true, D = 0, th = 0, fhit = 0.5;
          while (t <= t1) {
            const hgt = eyeH + t * s - (t * t) / (2 * R_EARTH);
            const px = dx * t, pz = dz * t;
            const fp = (t * pix) / Math.max(0.08, s) * 0.5;
            low.field(px, pz, fp, fo, hgt - L.base);
            if (fo[0] > 0 && hgt - L.base < fo[1]) { hit = t; D = fo[0]; th = fo[1]; fhit = fo[2]; break; }
            first = false;
            t += Math.max(130, t * 0.028);
          }
          if (hit > 0) {
            // refine the hit (a few halvings back towards the last free sample)
            if (!first) {
              let lo = hit - Math.max(130, hit * 0.028), hi = hit;

              for (let k = 0; k < 4; k++) {
                const m = (lo + hi) / 2, hgt = eyeH + m * s - (m * m) / (2 * R_EARTH);
                low.field(dx * m, dz * m, 0, fo);
                if (fo[0] > 0 && hgt - L.base < fo[1]) { hi = m; D = fo[0]; th = fo[1]; } else lo = m;
              }
              hit = hi;
            }
            const px = dx * hit, pz = dz * hit;
            const hgt = eyeH + hit * s - (hit * hit) / (2 * R_EARTH);
            const fp = (hit * pix) / Math.max(0.08, s) * 0.5;
            let nx = 0, ny = -1, nzz = 0, under = first || hgt - L.base < 25;
            if (!under) {
              const e = Math.max(60, fp);
              low.field(px + e, pz, fp, fo); const ax = fo[1];
              low.field(px - e, pz, fp, fo); const bx = fo[1];
              low.field(px, pz + e, fp, fo); const az = fo[1];
              low.field(px, pz - e, fp, fo); const bz = fo[1];
              nx = -(ax - bx) / (2 * e); nzz = -(az - bz) / (2 * e); ny = 1;
              const l = Math.hypot(nx, ny, nzz); nx /= l; ny /= l; nzz /= l;
              // (the flanks: the height field's normal; how high up the cloud we are lights it too)
            }
            // sun light reaching the point: shadowed by cloud towards the sun
            let sh = 1;
            if (sunDir[1] > 0.02) {
              for (let k = 1; k <= 4; k++) {
                const dd = k * k * 120;
                const qx = px + sunDir[0] * dd, qz = pz + sunDir[2] * dd; // (sunDir: unit, its horizontal part)
                const qh = hgt + sunDir[1] * dd;

                low.field(qx, qz, fp, fo);
                if (fo[0] > 0 && qh - L.base < fo[1] && qh > L.base) sh *= 0.45;
              }
            }
            const rel = clamp01((hgt - L.base) / Math.max(100, th)); // 0 at the base .. 1 at the top
            const lam = Math.max(0, nx * sunDir[0] + ny * sunDir[1] + nzz * sunDir[2]);
            // (bases: mottled by the fine octaves, darker under the thick middle)
            const mott = under ? 0.8 + (fhit - 0.5) * 1.1 : 1;
            const amb = (under ? 0.36 + 0.16 * (1 - D) : 0.55 + 0.3 * ny) * mott;
            const thinGlow = Math.exp(-th / (low.kind === 'sc' ? 500 : 750)); // thin clouds let light through
            const silver = hg(cosS, 0.8) * (1 - D) * 2.2;
            const direct = under ? thinGlow * (0.55 + 1.6 * hg(cosS, 0.5)) * 0.8 * mott : (lam * 0.85 + 0.15) * (0.55 + 0.45 * rel) * sh;
            const grey = low.kind === 'sc' ? 0.82 : 0.95;
            const al = smooth(0, 0.45, D) * smooth(0.15, 1.2, el);
            let cr = grey * (sunCol[0] * (direct + silver) + skyAmb[0] * amb * 0.62);
            let cg = grey * (sunCol[1] * (direct + silver) + skyAmb[1] * amb * 0.62);
            let cb = grey * (sunCol[2] * (direct + silver) + skyAmb[2] * amb * 0.62);
            const c = air(hit, cr, cg, cb, bg, ac3);
            r += (c[0] - r) * al; gg += (c[1] - gg) * al; b += (c[2] - b) * al;
          }
        }
      }
      img[o] = r; img[o + 1] = gg; img[o + 2] = b;
    }
    if (half) for (let x = 1; x < W; x += 2) {
      const o = (y * W + x) * 3, p = (y * W + x - 1) * 3, q = (y * W + ((x + 1) % W)) * 3;
      img[o] = (img[p] + img[q]) / 2; img[o + 1] = (img[p + 1] + img[q + 1]) / 2; img[o + 2] = (img[p + 2] + img[q + 2]) / 2;
    }
  }
  lap('clouds');
  // the rows past the zenith: the sky behind it (row y = row 64 - y, half way round)
  for (let y = 0; y < ZR; y++) for (let x = 0; x < W; x++) {
    const o = (y * W + x) * 3, q = ((2 * ZR - y) * W + ((x + W / 2) % W)) * 3;
    img[o] = img[q]; img[o + 1] = img[q + 1]; img[o + 2] = img[q + 2];
  }
  // 4. the land on top
  land.paint(img);
  lap('paint');
  return { img, atm, land, sunDir, skyAmb, horizonCache, timing };

}

// ---- tone: linear radiance -> display sRGB 0..255 (a filmic shoulder, the climate's saturation)
function toneMap(img, st, exposure) {
  const out = new Float32Array(img.length);
  const sat = st.sat || 1, warm = st.warm || 0;
  for (let i = 0; i < img.length; i += 3) {
    let r = img[i] * exposure, g = img[i + 1] * exposure, b = img[i + 2] * exposure;
    const l = r * 0.2126 + g * 0.7152 + b * 0.0722;
    r = l + (r - l) * sat; g = l + (g - l) * sat; b = l + (b - l) * sat;
    r *= 1 + warm; b *= 1 - warm;
    out[i] = tone(r); out[i + 1] = tone(g); out[i + 2] = tone(b);
  }
  return out;
}
const aces = (x) => { x = Math.max(0, x); return clamp01((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)); };
const enc = (v) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
// aces + sRGB as a table (0..8 linear, 1/512 steps; the curve is flat beyond)
const TONE = (() => { const t = new Float32Array(4097); for (let i = 0; i <= 4096; i++) t[i] = enc(aces(i / 512)); return t; })();
const tone = (x) => { if (!(x > 0)) return 0; const f = x * 512; if (f >= 4096) return TONE[4096]; const i = f | 0; return TONE[i] + (TONE[i + 1] - TONE[i]) * (f - i); };

// ---- ROM tiles: CI8 64 x 32 with one shared palette
export function skyTilesCI8(pano, labelPrefix = 'sky') {
  const W = PANO_W;
  // the tiles' texels (shared edges): bilinear from the panorama
  const texels = [];
  for (let r = 0; r < SKY_ROWS; r++) for (let c = 0; c < SKY_COLS; c++) {
    const t = new Float32Array(SKY_TW * SKY_TH * 3);
    for (let y = 0; y < SKY_TH; y++) {
      const py = r * 32 + (y * 32) / (SKY_TH - 1); // pano row (elevation 120 - r*30 - y*30/31)
      for (let x = 0; x < SKY_TW; x++) {
        const px = c * 64 + (x * 64) / (SKY_TW - 1);
        samplePano(pano, px, py, t, (y * SKY_TW + x) * 3);
      }
    }
    texels.push(t);
  }
  // the palette: k-means over the 15-bit colours in use (weighted by count)
  const hist = new Map();
  for (const t of texels) for (let i = 0; i < t.length; i += 3) {
    const k = (q5(t[i]) << 10) | (q5(t[i + 1]) << 5) | q5(t[i + 2]);
    hist.set(k, (hist.get(k) || 0) + 1);
  }
  const pal = kmeansPalette(hist, 256);
  // nearest palette entry for every 15-bit colour actually reached (after dither)
  const near = new Int16Array(32768).fill(-1);
  const nearest = (k) => {
    if (near[k] >= 0) return near[k];
    const r = (k >> 10) & 31, g = (k >> 5) & 31, b = k & 31;
    let best = 0, bd = Infinity;
    for (let i = 0; i < pal.length; i++) { const p = pal[i]; const d = 2 * (p[0] - r) ** 2 + 4 * (p[1] - g) ** 2 + 3 * (p[2] - b) ** 2; if (d < bd) { bd = d; best = i; } }
    near[k] = best;
    return best;
  };
  const tlut = new Uint8Array(512);
  pal.forEach((p, i) => { const v = (Math.round(p[0]) << 11) | (Math.round(p[1]) << 6) | (Math.round(p[2]) << 1) | 1; tlut[i * 2] = v >> 8; tlut[i * 2 + 1] = v & 255; });
  // ordered dither on the GLOBAL texel lattice (shared edge texels get the same value in both tiles)
  const tiles = new Map(), byKey = new Map(), list = [];
  texels.forEach((t, ti) => {
    const r = Math.floor(ti / SKY_COLS), c = ti % SKY_COLS;
    const bytes = new Uint8Array(SKY_TW * SKY_TH);
    for (let y = 0; y < SKY_TH; y++) for (let x = 0; x < SKY_TW; x++) {
      const gx = c * (SKY_TW - 1) + x, gy = r * (SKY_TH - 1) + y;
      const dth = (BAYER8[(gy & 7) * 8 + (gx & 7)] + 0.5) / 64 - 0.5;
      const o = (y * SKY_TW + x) * 3;
      const k = (q5(t[o] + dth * DITHER) << 10) | (q5(t[o + 1] + dth * DITHER) << 5) | q5(t[o + 2] + dth * DITHER);
      bytes[y * SKY_TW + x] = nearest(k);
    }
    const key = keyOf(bytes);
    if (!byKey.has(key)) {
      const label = `${labelPrefix}_${byKey.size}`;
      byKey.set(key, label);
      tiles.set(label, { fmt: 'ci8', w: SKY_TW, h: SKY_TH, bytes, sky: true });
    }
    list.push(byKey.get(key));
  });
  tiles.set(`${labelPrefix}_tlut`, { fmt: 'tlut', w: 256, h: 1, bytes: tlut, sky: true });
  return { tiles, list, tlut: `${labelPrefix}_tlut`, palette: pal };
}
// ordered dither amplitude (0..255 units): small -- the RDP filters between texels at full precision, so 5-bit steps
// already become smooth ramps on screen; a strong dither shows as a grid once a texel is 3-4 pixels wide
const DITHER = 3;
const q5 = (v) => (v <= 0 ? 0 : v >= 255 ? 31 : Math.round((v / 255) * 31));
const BAYER8 = (() => { const m = [0, 2, 3, 1]; const out = new Array(64); for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { let v = 0; for (let b = 0; b < 3; b++) { const xi = (x >> b) & 1, yi = (y >> b) & 1; v = v * 4 + [0, 2, 3, 1][(yi << 1) | xi]; } out[y * 8 + x] = v; } void m; return out; })();
function samplePano(p, px, py, out, o) {
  const W = PANO_W, H = PANO_H;
  const x = px - 0.5, y = Math.max(0, Math.min(H - 1, py - 0.5));
  const x0 = Math.floor(x), y0 = Math.min(H - 2, Math.floor(y)), fx = x - x0, fy = y - y0;
  const xa = ((x0 % W) + W) % W, xb = (xa + 1) % W;
  for (let k = 0; k < 3; k++) {
    const a = p[(y0 * W + xa) * 3 + k], b = p[(y0 * W + xb) * 3 + k], c = p[((y0 + 1) * W + xa) * 3 + k], d = p[((y0 + 1) * W + xb) * 3 + k];
    out[o + k] = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
  }
}
function kmeansPalette(hist, n) {
  const cols = [...hist.entries()].map(([k, w]) => [(k >> 10) & 31, (k >> 5) & 31, k & 31, w]);
  if (cols.length <= n) { const p = cols.map((c) => [c[0], c[1], c[2]]); while (p.length < n) p.push(p[p.length - 1] || [0, 0, 0]); return p; }
  // seeds: median cut
  let boxes = [cols];
  while (boxes.length < n) {
    let bi = -1, bs = -1, ax = 0;
    boxes.forEach((b, i) => { if (b.length < 2) return; for (let a = 0; a < 3; a++) { let mn = 99, mx = -1; for (const c of b) { if (c[a] < mn) mn = c[a]; if (c[a] > mx) mx = c[a]; } const s = (mx - mn) * Math.sqrt(b.reduce((q, c) => q + c[3], 0)); if (s > bs) { bs = s; bi = i; ax = a; } } });
    if (bi < 0) break;
    const b = boxes[bi].sort((p, q) => p[ax] - q[ax]);
    const tot = b.reduce((q, c) => q + c[3], 0);
    let acc = 0, cut = 1;
    for (let i = 0; i < b.length - 1; i++) { acc += b[i][3]; if (acc >= tot / 2) { cut = i + 1; break; } }
    boxes.splice(bi, 1, b.slice(0, cut), b.slice(cut));
  }
  let pal = boxes.map((b) => { const t = b.reduce((q, c) => q + c[3], 0); return [0, 1, 2].map((a) => b.reduce((q, c) => q + c[a] * c[3], 0) / t); });
  while (pal.length < n) pal.push(pal[pal.length - 1]);
  // a few Lloyd steps
  for (let it = 0; it < 4; it++) {
    const acc = pal.map(() => [0, 0, 0, 0]);
    for (const c of cols) {
      let best = 0, bd = Infinity;
      for (let i = 0; i < pal.length; i++) { const p = pal[i]; const d = 2 * (p[0] - c[0]) ** 2 + 4 * (p[1] - c[1]) ** 2 + 3 * (p[2] - c[2]) ** 2; if (d < bd) { bd = d; best = i; } }
      const a = acc[best]; a[0] += c[0] * c[3]; a[1] += c[1] * c[3]; a[2] += c[2] * c[3]; a[3] += c[3];
    }
    pal = pal.map((p, i) => (acc[i][3] ? [acc[i][0] / acc[i][3], acc[i][1] / acc[i][3], acc[i][2] / acc[i][3]] : p));
  }
  return pal.map((p) => p.map((v) => Math.max(0, Math.min(31, v))));
}
function keyOf(bytes) { let h = 2166136261, h2 = 0; for (let i = 0; i < bytes.length; i++) { h = Math.imul(h ^ bytes[i], 16777619); h2 = (h2 * 31 + bytes[i]) | 0; } return (h >>> 0).toString(16) + ':' + h2; }

export function makeSky(scene, light, { lib = null, name = null, scale = 1 } = {}) {
  const t0 = Date.now();
  setSkyScale(scale);
  const st = skyStyle(scene, light);
  // a library image only when asked for by name (the computed sky is the default)
  const libSky = lib && lib.sky && name && name !== 'procedural' && name !== 'auto' && (lib.skyInfo(name) || {}).name === name ? lib.sky(light, name) : null;
  let image, fog, zenith, source, timing = {};
  if (libSky) {
    image = resampleLib(libSky.image);
    source = 'library';
  } else {
    const P = proceduralSky(scene, light, st);
    timing = P.timing;
    // exposure: the horizon away from the sun at about 80 % white
    let hl = 0, n = 0;
    for (let x = 0; x < PANO_W; x++) {
      const az = (x / PANO_W) * 360, da = Math.abs(((az - light.azimuth + 540) % 360) - 180);
      if (da < 90) continue;
      const o = x * 3; hl += P.horizonCache[o] * 0.2126 + P.horizonCache[o + 1] * 0.7152 + P.horizonCache[o + 2] * 0.0722; n++;
    }
    // (but never so bright that the clear zenith washes out when the sun stands high)
    const zl = P.atm.at(0, 1, 0, [0, 0, 0]), zlum = zl[0] * 0.2126 + zl[1] * 0.7152 + zl[2] * 0.0722;
    const exposure = Math.min(0.78 / Math.max(1e-4, hl / Math.max(1, n)), 0.17 / Math.max(1e-4, zlum));
    image = toneMap(P.img, st, exposure);
    source = 'computed' + (P.land.synthetic ? ' (no horizon data)' : '');
    // the fog: the haze right at the horizon away from the sun (the far level fades into it)
    const hz = toneMap(P.horizonCache, st, exposure);
    const f = [0, 0, 0]; let m = 0;
    for (let x = 0; x < PANO_W; x++) {
      const az = (x / PANO_W) * 360, da = Math.abs(((az - light.azimuth + 540) % 360) - 180);
      if (da < 70) continue;
      f[0] += hz[x * 3]; f[1] += hz[x * 3 + 1]; f[2] += hz[x * 3 + 2]; m++;
    }
    fog = f.map((v) => Math.round(v / Math.max(1, m)));
    // the clear sky overhead (no cloud): the header's sky colour
    const z = P.atm.at(0, 1, 0, [0, 0, 0]);
    zenith = Array.from(toneMap(Float32Array.from(z), st, exposure), (v) => Math.round(v));
  }
  if (!fog) {
    const f = [0, 0, 0]; let m = 0;
    for (let x = 0; x < PANO_W; x++) for (let y = HORIZON_ROW - 3; y < HORIZON_ROW; y++) { const o = (y * PANO_W + x) * 3; f[0] += image[o]; f[1] += image[o + 1]; f[2] += image[o + 2]; m++; }
    fog = f.map((v) => Math.round(v / m));
  }
  if (!zenith) zenith = [0, 1, 2].map((k) => Math.round(image[(ZR * PANO_W) * 3 + k]));
  const t1 = Date.now();
  const T = skyTilesCI8(image);
  timing.tiles = Date.now() - t1;
  return {
    image, fog, zenith, tiles: T.tiles, list: T.list,
    sky2: { cols: SKY_COLS, rows: SKY_ROWS, tw: SKY_TW, th: SKY_TH, tlut: T.tlut, list: T.list, elTop: 120, elRow: Math.round(30 * 8 / SKY_ROWS) },
    source, ms: Date.now() - t0, timing, style: st,

  };
}

// a library sky (256 x 256, sky.js v1 layout) -> PANO_W x PANO_H
function resampleLib(src) {
  const out = new Float32Array(PANO_W * PANO_H * 3);
  for (let y = 0; y < PANO_H; y++) for (let x = 0; x < PANO_W; x++) {
    const sx = (x * 256) / PANO_W, sy = (y * 256) / PANO_H;
    const x0 = Math.floor(sx) % 256, x1 = (x0 + 1) % 256, fx = sx - Math.floor(sx), y0 = Math.min(255, Math.floor(sy));
    for (let k = 0; k < 3; k++) out[(y * PANO_W + x) * 3 + k] = src[(y0 * 256 + x0) * 3 + k] * (1 - fx) + src[(y0 * 256 + x1) * 3 + k] * fx;
  }
  return out;
}
