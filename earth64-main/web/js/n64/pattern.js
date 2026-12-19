// Ground surface patterns at high resolution (about 1.5 cm per pixel): granite slabs in rows, concrete
// pavers, cobble fans, setts, sampietrini, clinker herringbone, New York sidewalk squares, asphalt with
// seams and patches, grass, gravel... Procedural (exact patterns), tileable, as colour RATIOS around 1:
// the ground's base colour (the photo-tinted, lit albedo of ground.js) times the pattern gives the
// texel. Each pattern keeps a mip pyramid so a texel of any size samples it without aliasing, which
// bakes the paving into the ground texture itself (it shows in every plugin, not only with 2-cycle detail).
//
//   const PT = makePatterns(region);         // region from ground.js regionOf()
//   PT.forMat(matName) -> pattern | null     // 'asphalt', 'sidewalk', 'plaza', 'cobble', 'kerb', ...
//   samplePattern(p, u, v, texelM, out)      // u along, v across (metres) -> out [r, g, b] ratios
//
// Pattern frames: u runs along a road (or a plaza's main axis), v across it, so slab rows run
// parallel to the kerbs.

function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
const hash2 = (a, b) => { let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// tileable value noise with period (px, py) lattice cells over the image
function vnoise(w, h, px, py, seed) {
  const r = rng(seed), g = new Float32Array(px * py).map(() => r());
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const fx = (x / w) * px, fy = (y / h) * py, i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j;
    const su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
    const at = (a, b) => g[(b % py) * px + (a % px)];
    out[y * w + x] = (at(i, j) * (1 - su) + at(i + 1, j) * su) * (1 - sv) + (at(i, j + 1) * (1 - su) + at(i + 1, j + 1) * su) * sv - 0.5;
  }
  return out;
}
// fractal noise: octaves as [cells per metre, amplitude]
function fbm(w, h, mu, mv, seed, oct) {
  const out = new Float32Array(w * h);
  oct.forEach(([c, a], k) => {
    const n = vnoise(w, h, Math.max(1, Math.round(c * mu)), Math.max(1, Math.round(c * mv)), seed + k * 7919);
    for (let i = 0; i < out.length; i++) out[i] += n[i] * a;
  });
  return out;
}

// an image of w x h pixels covering mu x mv metres; fn(um, vm, x, y) -> [r, g, b] (absolute colour)
function paint(mu, mv, pxM, fn) {
  const w = Math.max(8, Math.round(mu / pxM)), h = Math.max(8, Math.round(mv / pxM));
  const rgb = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = fn(((x + 0.5) / w) * mu, ((y + 0.5) / h) * mv, x, y, w, h);
    const o = (y * w + x) * 3;
    rgb[o] = c[0]; rgb[o + 1] = c[1]; rgb[o + 2] = c[2];
  }
  return { w, h, rgb, meters: [mu, mv] };
}

// rows of slabs: rows across v (widths cycling through `rows`), slab lengths random in [l0, l1], fitted to
// the period mu. -> f(u, v) = { id, edge (m to the nearest joint), lu, lv (inside the slab, metres) }
function slabLayout(mu, rowsW, l0, l1, seed) {
  const r = rng(seed);
  const rows = [];
  let v = 0;
  for (let k = 0; k < rowsW.length; k++) {
    const cuts = [];
    let u = r() * l1;
    const start = u;
    while (u < start + mu - l0 * 0.5) { cuts.push(u); u += l0 + r() * (l1 - l0); }
    // fit: scale the spacing so the row closes over the period
    const n = cuts.length, s = mu / (u - start);
    const cs = cuts.map((c) => start + (c - start) * s);
    rows.push({ v0: v, v1: v + rowsW[k], cuts: cs.map((c) => c % mu).sort((a, b) => a - b), n });
    v += rowsW[k];
  }
  const mv = v;
  const f = (uu, vv) => {
    const vm = ((vv % mv) + mv) % mv;
    let ri = 0; while (ri < rows.length - 1 && vm >= rows[ri].v1) ri++;
    const row = rows[ri], cuts = row.cuts, n = cuts.length;
    const um = ((uu % mu) + mu) % mu;
    let k = n - 1;
    for (let q = 0; q < n; q++) if (cuts[q] <= um) k = q;
    let a = cuts[k];
    if (a > um) a -= mu; // wrapped: the slab started at the last cut of the previous period
    const b = k + 1 < n ? cuts[k + 1] : cuts[0] + mu;
    const lu = um - a, len = b - a;
    const lv = vm - row.v0, wv = row.v1 - row.v0;
    const edge = Math.min(lu, len - lu, lv, wv - lv);
    return { id: ri * 131 + k, edge, lu, lv, len, wv };
  };
  return { f, mv };
}

// granite speckle: white noise in 3 tones (per pixel), the mips average it to a fine grain
function speckle(x, y, seed) { const h = hash2(x * 7 + seed, y * 13 - seed); return h < 0.08 ? -1 : h > 0.93 ? 1 : (h - 0.5) * 0.4; }

// ---- the patterns -------------------------------------------------------------------------------
const PX = 0.016; // metres per pixel at level 0

function slabsPattern({ mu = 4.8, rows = [0.6, 0.8, 0.6, 0.4], l0 = 0.7, l1 = 1.5, base = [176, 172, 164], tones = 0.10, hue = 0.04, joint = 0.016, seed = 1, speck = 0.10, bands = null }) {
  const L = slabLayout(mu, rows, l0, l1, seed);
  const mv = L.mv;
  const r = rng(seed + 5);
  const tone = new Float32Array(4096).map(() => 1 + (r() - 0.5) * 2 * tones);
  const tint = Array.from({ length: 4096 }, () => [1 + (r() - 0.5) * hue, 1 + (r() - 0.5) * hue * 0.6, 1 + (r() - 0.5) * hue]);
  const stain = fbm(Math.round(mu / PX), Math.round(mv / PX), 1, 1, seed + 9, [[1.2, 0.5], [3, 0.35], [8, 0.2]]);
  return paint(mu, mv, PX, (u, v, x, y, w) => {
    const s = L.f(u, v);
    const k = s.id & 4095;
    let c = base.map((b, q) => b * tone[k] * tint[k][q]);
    if (bands) { const bi = Math.floor(v / (mv / rows.length)); if (bands[bi % bands.length]) c = bands[bi % bands.length].map((b, q) => b * tone[k] * tint[k][q]); }
    const sp = speckle(x, y, seed) * speck;
    const st = stain[y * w + x] * 0.10;
    let m = 1 + sp + st;
    // joint (dark, a little wider where worn) and a light bevelled edge just inside
    const jw = joint * (1 + 0.6 * hash2(s.id, 3));
    if (s.edge < jw) m *= 0.48 + 0.25 * (s.edge / jw);
    else if (s.edge < jw + 0.02) m *= 1.06;
    return c.map((q) => q * m);
  });
}

function paversPattern({ su = 0.3, sv = 0.3, bond = 0.5, base = [160, 158, 152], tones = 0.07, joint = 0.012, seed = 2, mu = 2.4, mv = 2.4, bandEvery = 0, band = null }) {
  const nu = Math.round(mu / su), nv = Math.round(mv / sv);
  mu = nu * su; mv = nv * sv;
  const r = rng(seed);
  const tone = new Float32Array(4096).map(() => 1 + (r() - 0.5) * 2 * tones);
  const n = fbm(Math.round(mu / PX), Math.round(mv / PX), 1, 1, seed + 3, [[2, 0.4], [6, 0.3], [20, 0.3]]);
  return paint(mu, mv, PX, (u, v, x, y, w) => {
    const row = Math.floor(v / sv);
    const uu = u + (row % 2) * su * bond;
    const col = Math.floor(uu / su) % nu;
    const lu = uu - Math.floor(uu / su) * su, lv = v - row * sv;
    const e = Math.min(lu, su - lu, lv, sv - lv);
    const id = row * 64 + col;
    let c = base;
    if (bandEvery && band && (row % bandEvery === 0)) c = band;
    let m = tone[id & 4095] * (1 + n[y * w + x] * 0.12 + speckle(x, y, seed) * 0.05);
    if (e < joint) m *= 0.5 + 0.3 * (e / joint);
    else if (e < joint + 0.015) m *= 0.94 + 0.06 * ((e - joint) / 0.015); // chamfer
    return c.map((q) => q * m);
  });
}

// New York style: big concrete squares scored into quarters, expansion joints, gum spots
function nycPattern({ seed = 3 }) {
  const S = 1.524, mu = S * 4, mv = S * 2;
  const r = rng(seed);
  const tone = new Float32Array(64).map(() => 1 + (r() - 0.5) * 0.14);
  const n = fbm(Math.round(mu / PX), Math.round(mv / PX), 1, 1, seed + 1, [[0.8, 0.5], [3, 0.3], [12, 0.25]]);
  const gum = [];
  for (let k = 0; k < 60; k++) gum.push([r() * mu, r() * mv, 0.01 + r() * 0.015]);
  return paint(mu, mv, PX, (u, v, x, y, w) => {
    const i = Math.floor(u / S), j = Math.floor(v / S);
    const lu = u - i * S, lv = v - j * S;
    const e = Math.min(lu, S - lu, lv, S - lv);
    let m = tone[(j * 8 + i) & 63] * (1 + n[y * w + x] * 0.16 + speckle(x, y, seed) * 0.06);
    if (e < 0.008) m *= 0.55;
    const half = Math.min(Math.abs(lu - S / 2), Math.abs(lv - S / 2));
    if (half < 0.004) m *= 0.8;
    for (const [gx, gy, gr] of gum) if (Math.abs(u - gx) < gr && Math.abs(v - gy) < gr && Math.hypot(u - gx, v - gy) < gr) m *= 0.72;
    return [182, 180, 174].map((q) => q * m);
  });
}

// cobble fans (Bogenpflaster / Segmentbogen): rows of arcs, small setts along the rings
function fanPattern({ W = 1.6, sett = 0.1, base = [128, 124, 120], seed = 4, tones = 0.18, hueVar = 0.08 }) {
  const R = W * 0.62, H = W / 2;
  const mu = W, mv = W; // period: one fan across, two rows
  const r = rng(seed);
  const tone = new Float32Array(8192).map(() => 1 + (r() - 0.5) * 2 * tones);
  const hue = new Float32Array(8192).map(() => (r() - 0.5) * hueVar);
  return paint(mu, mv, PX * 0.8, (u, v, x, y) => {
    // fish-scale fans: centres on rows every H, shifted by W/2 on odd rows; a point takes the lowest fan
    // (highest row index) whose disc covers it
    let best = null;
    const j0 = Math.floor(v / H);
    for (let dj = 2; dj >= -1 && !best; dj--) {
      const j = j0 + dj;
      const off = (((j % 2) + 2) % 2) * W / 2;
      for (let di = -1; di <= 1; di++) {
        const cx = Math.floor((u - off) / W) * W + off + W / 2 + di * W, cz = j * H - R * 0.35;
        const dx = u - cx, dz = v - cz, d = Math.hypot(dx, dz);
        if (d < R && dz >= -0.001) { best = { d, a: Math.atan2(dx, dz), j, cx }; break; }
      }
    }
    if (!best) return base;
    const ring = Math.floor(best.d / sett);
    const rr = (ring + 0.5) * sett;
    const per = Math.max(1, Math.round((Math.PI * rr) / sett));
    const ang = (best.a + Math.PI / 2) / Math.PI * per;
    const st = Math.floor(ang);
    const eR = Math.min(best.d - ring * sett, (ring + 1) * sett - best.d);
    const eA = Math.min(ang - st, st + 1 - ang) * (Math.PI * rr / per);
    const e = Math.min(eR, eA);
    const id = (ring * 97 + st * 13 + Math.round(best.cx * 7) + best.j * 31) & 8191;
    let m = tone[id] * (1 + speckle(x, y, seed) * 0.08);
    const rnd = clamp01(e / 0.022);
    m *= 0.42 + 0.58 * Math.sqrt(rnd);
    const h = hue[id];
    return [base[0] * m * (1 + h), base[1] * m, base[2] * m * (1 - h)];
  });
}

// setts in straight rows (Grosspflaster / pavés), rows across the road
function settsPattern({ su = 0.16, sv = 0.22, base = [122, 120, 118], seed = 5, tones = 0.16, mu = 1.6, mv = 1.76 }) {
  const nu = Math.round(mu / su); mu = nu * su;
  const nv = Math.round(mv / sv); mv = nv * sv;
  const r = rng(seed);
  const tone = new Float32Array(4096).map(() => 1 + (r() - 0.5) * 2 * tones);
  const jit = new Float32Array(4096).map(() => (r() - 0.5) * 0.4);
  return paint(mu, mv, PX * 0.8, (u, v, x, y) => {
    const row = Math.floor(u / su);
    const vv = v + jit[row & 4095] * sv;
    const col = Math.floor(vv / sv);
    const lu = u - row * su, lv = vv - col * sv;
    const e = Math.min(lu, su - lu, lv, sv - lv);
    const id = (row * 61 + ((col % nv) + nv) % nv) & 4095;
    let m = tone[id] * (1 + speckle(x, y, seed) * 0.08);
    m *= 0.4 + 0.6 * Math.sqrt(clamp01(e / 0.025));
    return base.map((q) => q * m);
  });
}

// Rome's sampietrini: small dark basalt cubes in diagonal rows, wide light joints
function sampietriniPattern({ seed = 6 }) {
  const s = 0.12, mu = s * Math.SQRT2 * 10, mv = mu;
  const r = rng(seed);
  const tone = new Float32Array(4096).map(() => 1 + (r() - 0.5) * 0.36);
  const c = Math.SQRT1_2;
  return paint(mu, mv, PX * 0.8, (u, v, x, y) => {
    // rotate 45 degrees: the period stays tileable because 12 x 12 cubes on the diagonal close
    const a = (u * c + v * c) / s, b = (-u * c + v * c) / s;
    const i = Math.floor(a), j = Math.floor(b);
    const la = a - i, lb = b - j;
    const e = Math.min(la, 1 - la, lb, 1 - lb) * s;
    const id = (((i % 64) + 64) % 64) * 64 + (((j % 64) + 64) % 64);
    let m = tone[id] * (1 + speckle(x, y, seed) * 0.1);
    const round = clamp01(e / 0.03);
    const stone = [92, 88, 86].map((q) => q * m * (0.55 + 0.45 * Math.sqrt(round)));
    return e < 0.006 ? [150, 140, 122] : stone;
  });
}

// red clinker in herringbone (northern Germany, the Netherlands): bricks 2b x b on a b grid; a cell's
// d = (x - y) mod 4 says which brick half it is (0/1 horizontal left/right, 3/2 vertical lower/upper)
function herringbonePattern({ seed = 7, base = [150, 74, 52] }) {
  const b = 0.1, mu = 4 * b, mv = 4 * b;
  const r = rng(seed);
  const tone = new Float32Array(4096).map(() => 1 + (r() - 0.5) * 0.3);
  const hue = new Float32Array(4096).map(() => (r() - 0.5) * 0.14);
  return paint(mu, mv, PX * 0.5, (u, v, x, y) => {
    const cx = Math.floor(u / b), cy = Math.floor(v / b), fx = u / b - cx, fy = v / b - cy;
    const d = (((cx - cy) % 4) + 4) % 4;
    let e, ox = cx, oy = cy;
    if (d === 0) e = Math.min(fx, fy, 1 - fy);
    else if (d === 1) { e = Math.min(1 - fx, fy, 1 - fy); ox = cx - 1; }
    else if (d === 3) e = Math.min(fy, fx, 1 - fx);
    else { e = Math.min(1 - fy, fx, 1 - fx); oy = cy - 1; }
    e *= b;
    const id = ((((ox % 4) + 4) % 4) * 4 + (((oy % 4) + 4) % 4) + d * 16) & 4095;
    if (e < 0.006) return [126, 120, 110];
    const m = tone[id] * (1 + speckle(x, y, seed) * 0.06) * (0.82 + 0.18 * clamp01(e / 0.02));
    return [base[0] * m * (1 + hue[id]), base[1] * m, base[2] * m * (1 - hue[id])];
  });
}

function asphaltPattern({ seed = 8, base = [76, 76, 78], seams = true, patches = 0.35 }) {
  const mu = 12, mv = 6;
  const w = Math.round(mu / PX), h = Math.round(mv / PX);
  const n = fbm(w, h, mu, mv, seed, [[0.25, 0.4], [1, 0.3], [4, 0.2]]);
  const r = rng(seed + 1);
  const pat = [];
  for (let k = 0; k < 4; k++) if (r() < patches * 2) pat.push([r() * mu, r() * mv, 0.6 + r() * 1.6, 0.4 + r() * 0.9, r() < 0.5 ? 0.9 : 1.08]);
  // a few thin cracks (random walks), drawn into a mask
  const crack = new Uint8Array(w * h);
  for (let c = 0; c < 6; c++) {
    let x = r() * w, y = r() * h, a = r() * Math.PI * 2;
    const len = 80 + r() * 260;
    for (let s = 0; s < len; s++) { a += (r() - 0.5) * 0.5; x += Math.cos(a); y += Math.sin(a) * 0.6; const xi = ((Math.round(x) % w) + w) % w, yi = ((Math.round(y) % h) + h) % h; crack[yi * w + xi] = 1; }
  }
  return paint(mu, mv, PX, (u, v, x, y) => {
    const g = hash2(x * 3 + seed, y * 5);
    // aggregate: light and dark stones in the binder
    let m = 1 + n[y * w + x] * 0.22 + (g < 0.1 ? -0.22 : g > 0.9 ? 0.26 : (g - 0.5) * 0.18);
    for (const [px, py, sx, sy, k] of pat) { const e = Math.max(Math.abs(u - px) / sx, Math.abs(v - py) / sy) + n[y * w + x] * 1.4; if (e < 1) m *= 1 + (k - 1) * smooth(1, 0.9, e); }
    if (crack[y * w + x]) m *= 0.6;
    if (seams && Math.abs(v - mv / 2) < 0.012) m *= 0.8; // the paving joint along the road
    return base.map((q) => q * m);
  });
}

function grassPattern({ seed = 9, base = [92, 128, 52], clover = true, flowers = 0 }) {
  const mu = 3.2, mv = 3.2;
  const w = Math.round(mu / PX), h = Math.round(mv / PX);
  const n = fbm(w, h, mu, mv, seed, [[0.6, 0.45], [2, 0.3], [6, 0.25]]);
  const cl = fbm(w, h, mu, mv, seed + 5, [[1.5, 0.6], [5, 0.4]]);
  return paint(mu, mv, PX, (u, v, x, y) => {
    const g = hash2(x + seed * 7, y * 3);
    // blades: strongly varying per pixel, warmer tips / darker roots
    const blade = g < 0.3 ? 0.72 : g > 0.82 ? 1.28 : 0.92 + (g - 0.5) * 0.3;
    let c = [base[0] * (1 + n[y * w + x] * 0.5) * blade, base[1] * (1 + n[y * w + x] * 0.3) * blade, base[2] * (1 + n[y * w + x] * 0.25) * blade];
    if (clover && cl[y * w + x] > 0.17) c = [c[0] * 0.82, c[1] * 1.04, c[2] * 0.86];
    if (flowers && hash2(x * 11 + 1, y * 7 + 3) < flowers) c = hash2(x, y) < 0.6 ? [236, 236, 220] : [238, 210, 70];
    return c;
  });
}

function noisePattern({ seed = 10, base = [150, 140, 120], mu = 2, oct = [[1, 0.3], [6, 0.3], [24, 0.3]], grit = 0.3, pebbles = 0 }) {
  const w = Math.round(mu / PX);
  const n = fbm(w, w, mu, mu, seed, oct);
  return paint(mu, mu, PX, (u, v, x, y) => {
    const g = hash2(x * 5 + seed, y * 9 + 1);
    let m = 1 + n[y * w + x] + (g - 0.5) * grit;
    if (pebbles) {
      // round pebbles: a dark rim, a light top
      const cs = pebbles, ci = Math.floor(u / cs), cj = Math.floor(v / cs);
      const px = (ci + 0.3 + 0.4 * hash2(ci, cj)) * cs, py = (cj + 0.3 + 0.4 * hash2(cj, ci + 9)) * cs;
      const d = Math.hypot(u - px, v - py) / (cs * 0.42);
      if (d < 1) m *= 0.85 + 0.35 * (1 - d) * (0.6 + hash2(ci + 3, cj));
    }
    return base.map((q) => q * m);
  });
}

// kerb stones / quay blocks: long granite blocks along u
function blockPattern({ L = 1.0, Wd = 0.3, seed = 11, base = [168, 166, 160], mu = 4, joint = 0.006 }) {
  const n = Math.round(mu / L); mu = n * L;
  const r = rng(seed);
  const tone = new Float32Array(64).map(() => 1 + (r() - 0.5) * 0.16);
  return paint(mu, Wd * 2, PX, (u, v, x, y) => {
    const row = Math.floor(v / Wd), uu = u + (row % 2) * L * 0.5;
    const i = Math.floor(uu / L), lu = uu - i * L, lv = v - row * Wd;
    const e = Math.min(lu, L - lu, lv, Wd - lv);
    let m = tone[(i * 3 + row) & 63] * (1 + speckle(x, y, seed) * 0.12);
    if (e < joint) m *= 0.5;
    return base.map((q) => q * m);
  });
}

function paintPattern() {
  return paint(2, 2, PX, (u, v, x, y) => { const g = hash2(x, y + 77); const m = 1 + (g < 0.12 ? -0.18 : (g - 0.5) * 0.08); return [240 * m, 240 * m, 236 * m]; });
}

// ---- natural ground ----------------------------------------------------------------------------
// rock: fractured slabs (voronoi plates with dark cracks), lichen speckles, grainy
function rockPattern({ seed = 90, base = [150, 144, 136], mu = 4 }) {
  const w = Math.round(mu / PX);
  const n = fbm(w, w, mu, mu, seed, [[0.8, 0.35], [3, 0.25], [12, 0.18], [40, 0.12]]);
  const r = rng(seed), cells = 22, cx = [], cy = [], tone = [];
  for (let k = 0; k < cells; k++) { cx.push(r() * mu); cy.push(r() * mu); tone.push(0.82 + r() * 0.36); }
  return paint(mu, mu, PX, (u, v, x, y) => {
    let d1 = 1e9, d2 = 1e9, b = 0;
    for (let k = 0; k < cells; k++) for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const d = Math.hypot(u - cx[k] - ox * mu, v - cy[k] - oy * mu);
      if (d < d1) { d2 = d1; d1 = d; b = k; } else if (d < d2) d2 = d;
    }
    const nn = n[y * w + x];
    let m = tone[b] * (1 + nn * 0.9) * (1 + (hash2(x * 3 + seed, y * 5) - 0.5) * 0.22);
    const e = d2 - d1;
    if (e < 0.03 + nn * 0.02) m *= 0.55 + e * 8;           // cracks between plates
    else if (e < 0.07) m *= 1.07;                          // lit plate edge
    const lich = hash2(x * 13 + 5, y * 11 + seed);
    if (lich < 0.012) return [base[0] * 0.95, base[1] * 1.0, base[2] * 0.8].map((q) => q * m * 1.15);
    return base.map((q) => q * m);
  });
}
// scree: many angular stones, dark gaps
function screePattern({ seed = 91, base = [146, 142, 136] }) {
  const mu = 2, w = Math.round(mu / PX);
  const c = (() => { const n = 14, r = rng(seed), xs = [], ys = [], t = []; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { xs.push((i + 0.15 + r() * 0.7) * (mu / n)); ys.push((j + 0.15 + r() * 0.7) * (mu / n)); t.push(0.7 + r() * 0.6); } return { n, xs, ys, t }; })();
  const n2 = fbm(w, w, mu, mu, seed + 3, [[1, 0.2], [6, 0.15]]);
  return paint(mu, mu, PX, (u, v, x, y) => {
    const cs = mu / c.n, i0 = Math.floor(u / cs), j0 = Math.floor(v / cs);
    let d1 = 1e9, d2 = 1e9, b = 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const i = (i0 + di + c.n) % c.n, j = (j0 + dj + c.n) % c.n, k = j * c.n + i;
      let dx = c.xs[k] - u, dy = c.ys[k] - v;
      if (dx > mu / 2) dx -= mu; if (dx < -mu / 2) dx += mu; if (dy > mu / 2) dy -= mu; if (dy < -mu / 2) dy += mu;
      const d = Math.max(Math.abs(dx) * 0.8 + Math.abs(dy) * 0.4, Math.abs(dy) * 0.8 + Math.abs(dx) * 0.4); // angular
      if (d < d1) { d2 = d1; d1 = d; b = k; } else if (d < d2) d2 = d;
    }
    let m = c.t[b] * (1 + n2[y * w + x]);
    const e = d2 - d1;
    if (e < 0.012) m *= 0.45; else if (e < 0.03) m *= 1.1 - (0.03 - e) * 3;
    return base.map((q) => q * m);
  });
}
// snow: soft drifts, blue in the hollows, a few sparkles
function snowPattern({ seed = 92 }) {
  const mu = 6, w = Math.round(mu / (PX * 2));
  const n = fbm(w, w, mu, mu, seed, [[0.4, 0.5], [1.5, 0.3], [6, 0.12]]);
  return paint(mu, mu, PX * 2, (u, v, x, y) => {
    const d = n[y * w + x];
    const sp = hash2(x * 7, y * 3 + seed) < 0.006 ? 1.12 : 1;
    return [238 * (1 + d * 0.12) * sp, 242 * (1 + d * 0.1) * sp, 250 * (1 + d * 0.05) * sp];
  });
}
// crop rows along u: green rows over soil, gentle waves, a tractor tramline now and then
function fieldPattern({ seed = 93, row = 0.75 }) {
  const mv = row * 24, mu = 6, w = Math.round(mu / PX), h = Math.round(mv / PX);
  const n = fbm(w, h, mu, mv, seed, [[0.5, 0.3], [2, 0.2], [8, 0.2]]);
  return paint(mu, mv, PX, (u, v, x, y) => {
    const f = (v / row) % 1, inRow = Math.abs(f - 0.5) < 0.28 + n[y * w + x] * 0.25;
    const tram = Math.abs(v - mv / 2) < 0.25;
    const g = hash2(x + seed, y * 7);
    let c = inRow && !tram ? [92, 132, 54].map((q) => q * (0.85 + g * 0.3)) : [128, 104, 80].map((q) => q * (0.9 + g * 0.15));
    return c.map((q) => q * (1 + n[y * w + x] * 0.4));
  });
}
// grass with dark round bushes (scrub / heath / maquis)
function scrubPattern({ seed = 94, base = [104, 120, 70], bush = [60, 78, 44], density = 0.35 }) {
  const mu = 6, w = Math.round(mu / PX);
  const n = fbm(w, w, mu, mu, seed, [[1, 0.4], [4, 0.3], [16, 0.2]]);
  const r = rng(seed), bs = [];
  for (let k = 0; k < 40 * density * 3; k++) bs.push([r() * mu, r() * mu, 0.25 + r() * 0.55]);
  return paint(mu, mu, PX, (u, v, x, y) => {
    let c = base.map((q) => q * (1 + n[y * w + x] * 0.5) * (0.85 + hash2(x, y + seed) * 0.3));
    for (const [bx, by, br] of bs) {
      let dx = u - bx, dy = v - by; if (dx > mu / 2) dx -= mu; if (dx < -mu / 2) dx += mu; if (dy > mu / 2) dy -= mu; if (dy < -mu / 2) dy += mu;
      const d = Math.hypot(dx, dy) / br;
      if (d < 1) { const lit = 1 + 0.25 * (-dx - dy) / br; c = bush.map((q) => q * lit * (0.85 + hash2(x * 3, y) * 0.3)); break; }
      if (d < 1.35 && dx > 0 && dy > 0) c = c.map((q) => q * 0.8); // its shadow
    }
    return c;
  });
}
// dry grass / steppe: straw tufts, bare soil gaps
function dryGrassPattern({ seed = 95 }) {
  const mu = 3.2, w = Math.round(mu / PX);
  const n = fbm(w, w, mu, mu, seed, [[0.8, 0.4], [3, 0.3], [10, 0.2]]);
  return paint(mu, mu, PX, (u, v, x, y) => {
    const g = hash2(x * 3 + seed, y);
    const bare = n[y * w + x] < -0.18;
    const base = bare ? [176, 150, 112] : [188, 172, 112];
    const blade = bare ? 0.92 + g * 0.16 : g < 0.25 ? 0.75 : g > 0.85 ? 1.22 : 0.95 + (g - 0.5) * 0.3;
    return base.map((q) => q * blade * (1 + n[y * w + x] * 0.3));
  });
}
// wetland: lush grass with dark water pools and reed tufts
function wetlandPattern({ seed = 96 }) {
  const mu = 8, w = Math.round(mu / (PX * 2));
  const n = fbm(w, w, mu, mu, seed, [[0.5, 0.5], [2, 0.3], [6, 0.2]]);
  return paint(mu, mu, PX * 2, (u, v, x, y) => {
    const d = n[y * w + x], g = hash2(x + seed, y * 3);
    if (d < -0.2) return [70, 92, 96].map((q) => q * (0.9 + g * 0.1));
    if (d < -0.15) return [80, 90, 60];
    return [90, 124, 58].map((q) => q * (g < 0.3 ? 0.75 : g > 0.85 ? 1.25 : 1) * (1 + d * 0.3));
  });
}
// forest floor: needles and leaf litter, mossy patches, twigs
function forestPattern({ seed = 97 }) {
  const mu = 3, w = Math.round(mu / PX);
  const n = fbm(w, w, mu, mu, seed, [[0.8, 0.4], [3, 0.3], [12, 0.2]]);
  return paint(mu, mu, PX, (u, v, x, y) => {
    const g = hash2(x * 5 + seed, y * 3), d = n[y * w + x];
    let c = d > 0.12 ? [84, 112, 56] : [112, 90, 64];
    if (g < 0.06) c = [150, 120, 80]; else if (g > 0.94) c = [60, 50, 40];
    return c.map((q) => q * (1 + d * 0.4) * (0.9 + g * 0.2));
  });
}
// beach: fine sand with wind ripples along u, shell specks
function beachPattern({ seed = 98 }) {
  const mu = 2.4, w = Math.round(mu / PX);
  const n = fbm(w, w, mu, mu, seed, [[0.8, 0.3], [4, 0.15]]);
  return paint(mu, mu, PX, (u, v, x, y) => {
    const rip = Math.sin((v / 0.12 + n[y * w + x] * 6) * Math.PI * 2) * 0.05;
    const g = hash2(x + seed, y * 9);
    const m = 1 + rip + (g - 0.5) * 0.1 + (g > 0.995 ? 0.2 : 0);
    return [220 * m, 202 * m, 162 * m];
  });
}
// tactile guidance paving (East Asia): yellow tiles with rows of studs / bars
function tactilePattern() {
  return paint(0.3, 0.3, PX, (u, v) => {
    const du = (u % 0.06) - 0.03, dv = (v % 0.06) - 0.03, d = Math.hypot(du, dv);
    const e = Math.min(u, 0.3 - u, v, 0.3 - v);
    let m = d < 0.013 ? 1.14 : d < 0.017 ? 0.85 : 1;
    if (e < 0.006) m *= 0.6;
    return [214 * m, 178 * m, 52 * m];
  });
}

// Portuguese pavement (calcada): small black and white stones laid in waves (Rio, Lisbon)
function calcadaPattern({ seed = 100, amp = 0.9, period = 4.8, band = 1.2 }) {
  const mu = period, mv = band * 4;
  const r = rng(seed);
  const n = 26, cs = mu / n, tone = new Float32Array(4096).map(() => 0.9 + r() * 0.2);
  return paint(mu, mv, PX, (u, v) => {
    const i = Math.floor(u / cs), j = Math.floor(v / cs);
    const lu = u - i * cs, lv = v - j * cs, e = Math.min(lu, cs - lu, lv, cs - lv);
    const cu = (i + 0.5) * cs, cv = (j + 0.5) * cs;
    const f = cv - amp * Math.sin((cu / mu) * Math.PI * 2);
    const dark = ((Math.floor(f / band) % 2) + 2) % 2 === 1;
    const t = tone[((i * 31 + j * 17) >>> 0) & 4095];
    let c = dark ? [52, 50, 48] : [222, 218, 208];
    if (e < 0.012) c = [120, 114, 104];
    return c.map((q) => q * t);
  });
}

// ---- region styles: which pattern each ground material wears ------------------------------------
const COUNTRY_STYLE = { jp: 'jp', kr: 'kr', tw: 'kr', cn: 'cn', hk: 'cn', sea: 'sea', sasia: 'sasia', mena: 'mena', afr: 'afr', latam: 'latam', au: 'au', nz: 'au', ru: 'ru', us: 'us', ca: 'us', uk: 'uk', nordic: 'north' };
export function styleOf(region) {
  const { lat = 48, lon = 16, america, europe, alpine, med, country } = region || {};
  if (country && COUNTRY_STYLE[country]) return COUNTRY_STYLE[country];
  if (america) return 'us';
  if (alpine) return 'alpine';
  if (med && lon > 6 && lon < 19) return 'rome';
  if (europe && lon > -5 && lon < 7.5 && lat > 42.5 && lat < 51) return 'paris';
  if (europe && lat > 51.5 && lon < 15) return 'north';
  return 'central';
}

const DEFS = {
  asphalt: (st) => asphaltPattern({ base: st === 'us' ? [70, 70, 72] : [78, 78, 80], patches: st === 'us' ? 0.6 : 0.3 }),
  paint: () => paintPattern(),
  grass: () => grassPattern({}),
  lawn: () => grassPattern({ seed: 19, clover: true }),
  meadow: () => grassPattern({ seed: 29, base: [104, 132, 56], flowers: 0.004 }),
  dirt: () => noisePattern({ seed: 12, base: [130, 104, 78], oct: [[1, 0.25], [5, 0.2], [20, 0.2]], grit: 0.25, pebbles: 0.07 }),
  gravel: () => noisePattern({ seed: 13, base: [158, 148, 130], oct: [[1, 0.15], [8, 0.2]], grit: 0.5, pebbles: 0.028 }),
  sand: () => noisePattern({ seed: 14, base: [212, 196, 160], oct: [[0.5, 0.15], [4, 0.1], [20, 0.08]], grit: 0.12 }),
  soil: () => noisePattern({ seed: 15, base: [86, 68, 52], oct: [[2, 0.2], [10, 0.25]], grit: 0.3, pebbles: 0.04 }),
  bed: () => noisePattern({ seed: 16, base: [60, 74, 66], mu: 4, oct: [[0.5, 0.3], [3, 0.2]], grit: 0.15, pebbles: 0.12 }),
  rail: () => noisePattern({ seed: 17, base: [118, 106, 94], oct: [[2, 0.15], [10, 0.2]], grit: 0.5, pebbles: 0.035 }),
  kerb: () => blockPattern({ L: 1.0, Wd: 0.3, base: [170, 168, 162] }),
  quay: () => blockPattern({ L: 1.6, Wd: 0.6, seed: 21, base: [160, 156, 148], mu: 6.4, joint: 0.008 }),
  rock: () => rockPattern({}),
  scree: () => screePattern({}),
  snow: () => snowPattern({}),
  field: () => fieldPattern({}),
  scrub: () => scrubPattern({}),
  drygrass: () => dryGrassPattern({}),
  wetland: () => wetlandPattern({}),
  forest: () => forestPattern({}),
  beach: () => beachPattern({}),
  tactile: () => tactilePattern(),
  grit: () => noisePattern({ seed: 99, base: [150, 150, 150], mu: 2, oct: [[1, 0.08], [6, 0.1], [24, 0.12]], grit: 0.25, pebbles: 0 }),
  // paved areas per style
  'central:plaza': () => slabsPattern({ mu: 6, rows: [0.75, 0.6, 0.75, 0.5, 0.6], l0: 0.8, l1: 1.6, base: [178, 174, 166], tones: 0.08, hue: 0.02, seed: 31 }),
  'central:sidewalk': () => slabsPattern({ mu: 2.4, rows: [0.4, 0.4], l0: 0.5, l1: 0.7, base: [168, 166, 160], tones: 0.06, hue: 0.03, seed: 32, joint: 0.012 }),
  'central:cobble': () => fanPattern({ W: 1.7, base: [124, 120, 116], seed: 33 }),
  'paris:plaza': () => slabsPattern({ mu: 4.8, rows: [0.8, 0.8], l0: 0.8, l1: 1.2, base: [196, 188, 172], tones: 0.06, hue: 0.03, seed: 41, speck: 0.05 }),
  'paris:sidewalk': () => asphaltPattern({ seed: 42, base: [104, 102, 100], seams: false, patches: 0.6 }),
  'paris:cobble': () => settsPattern({ su: 0.14, sv: 0.2, base: [130, 128, 124], seed: 43 }),
  'rome:plaza': () => sampietriniPattern({}),
  'rome:sidewalk': () => slabsPattern({ mu: 3.6, rows: [0.5, 0.5, 0.5], l0: 0.5, l1: 1.0, base: [200, 192, 172], tones: 0.08, hue: 0.06, seed: 51, speck: 0.12 }),
  'rome:cobble': () => sampietriniPattern({ seed: 52 }),
  'north:plaza': () => herringbonePattern({}),
  'north:sidewalk': () => paversPattern({ su: 0.3, sv: 0.3, base: [158, 156, 150], seed: 61, bandEvery: 6, band: [146, 84, 66] }),
  'north:cobble': () => settsPattern({ su: 0.18, sv: 0.24, base: [118, 114, 110], seed: 62, tones: 0.22 }),
  'us:plaza': () => slabsPattern({ mu: 7.2, rows: [1.2, 1.2, 0.6, 1.2], l0: 1.2, l1: 1.8, base: [186, 182, 174], tones: 0.06, hue: 0.03, seed: 71, joint: 0.012, speck: 0.12 }),
  'us:sidewalk': () => nycPattern({}),
  'us:cobble': () => paversPattern({ su: 0.2, sv: 0.1, base: [150, 90, 70], seed: 72, mu: 1.6, mv: 1.6 }),
  'jp:plaza': () => slabsPattern({ mu: 4.8, rows: [0.6, 0.6], l0: 0.6, l1: 0.6, base: [186, 182, 174], tones: 0.05, hue: 0.02, seed: 111, joint: 0.01 }),
  'jp:sidewalk': () => paversPattern({ su: 0.3, sv: 0.3, base: [168, 160, 148], seed: 112, tones: 0.1, bandEvery: 5, band: [150, 128, 112] }),
  'jp:cobble': () => settsPattern({ su: 0.1, sv: 0.2, base: [140, 136, 130], seed: 113 }),
  'kr:plaza': () => slabsPattern({ mu: 3.6, rows: [0.6, 0.4], l0: 0.6, l1: 0.6, base: [176, 172, 166], tones: 0.06, hue: 0.02, seed: 121 }),
  'kr:sidewalk': () => paversPattern({ su: 0.2, sv: 0.2, base: [150, 120, 108], seed: 122, tones: 0.12, mu: 2.4, mv: 2.4 }),
  'kr:cobble': () => paversPattern({ su: 0.2, sv: 0.1, base: [140, 130, 120], seed: 123, mu: 1.6, mv: 1.6 }),
  'cn:plaza': () => slabsPattern({ mu: 4.8, rows: [0.6, 0.6, 0.6], l0: 0.6, l1: 1.2, base: [164, 162, 158], tones: 0.06, hue: 0.02, seed: 131, speck: 0.14 }),
  'cn:sidewalk': () => slabsPattern({ mu: 2.4, rows: [0.3, 0.3], l0: 0.6, l1: 0.6, base: [150, 148, 146], tones: 0.07, hue: 0.02, seed: 132, speck: 0.14, joint: 0.01 }),
  'cn:cobble': () => settsPattern({ su: 0.12, sv: 0.12, base: [128, 126, 124], seed: 133 }),
  'sea:plaza': () => slabsPattern({ mu: 3.6, rows: [0.4, 0.4, 0.4], l0: 0.4, l1: 0.8, base: [170, 160, 150], tones: 0.1, hue: 0.06, seed: 141, speck: 0.15 }),
  'sea:sidewalk': () => paversPattern({ su: 0.2, sv: 0.1, base: [156, 130, 118], seed: 142, tones: 0.15, mu: 1.6, mv: 1.6 }),
  'sea:cobble': () => paversPattern({ su: 0.2, sv: 0.1, base: [140, 128, 120], seed: 143, mu: 1.6, mv: 1.6 }),
  'sasia:plaza': () => slabsPattern({ mu: 3.6, rows: [0.6, 0.6], l0: 0.6, l1: 0.9, base: [178, 168, 152], tones: 0.14, hue: 0.06, seed: 151, speck: 0.2 }),
  'sasia:sidewalk': () => paversPattern({ su: 0.3, sv: 0.3, base: [170, 158, 142], seed: 152, tones: 0.16 }),
  'sasia:cobble': () => settsPattern({ su: 0.2, sv: 0.12, base: [150, 120, 100], seed: 153 }),
  'mena:plaza': () => slabsPattern({ mu: 4.8, rows: [0.6, 0.8, 0.6], l0: 0.6, l1: 1.2, base: [212, 198, 172], tones: 0.07, hue: 0.04, seed: 161, speck: 0.1 }),
  'mena:sidewalk': () => paversPattern({ su: 0.4, sv: 0.4, base: [196, 184, 162], seed: 162, tones: 0.1, mu: 2.4, mv: 2.4 }),
  'mena:cobble': () => settsPattern({ su: 0.2, sv: 0.14, base: [176, 160, 136], seed: 163 }),
  'afr:plaza': () => slabsPattern({ mu: 3.6, rows: [0.6, 0.6], l0: 0.6, l1: 0.9, base: [172, 164, 152], tones: 0.14, hue: 0.06, seed: 171, speck: 0.2 }),
  'afr:sidewalk': () => paversPattern({ su: 0.4, sv: 0.4, base: [168, 160, 148], seed: 172, tones: 0.14, mu: 2.4, mv: 2.4 }),
  'afr:cobble': () => paversPattern({ su: 0.2, sv: 0.1, base: [150, 132, 118], seed: 173, mu: 1.6, mv: 1.6 }),
  'latam:plaza': () => slabsPattern({ mu: 3.6, rows: [0.5, 0.5, 0.5], l0: 0.5, l1: 0.5, base: [182, 176, 166], tones: 0.08, hue: 0.03, seed: 183, speck: 0.14, joint: 0.012 }),
  'latam:sidewalk': () => slabsPattern({ mu: 2.4, rows: [0.6, 0.6], l0: 0.6, l1: 0.6, base: [176, 172, 164], tones: 0.08, hue: 0.03, seed: 181, speck: 0.14, joint: 0.012 }),
  'latam:cobble': () => calcadaPattern({}), // (promenades and plazas: Portuguese pavement)
  'au:plaza': () => paversPattern({ su: 0.23, sv: 0.115, base: [176, 140, 112], seed: 191, mu: 1.84, mv: 1.84, tones: 0.1 }),
  'au:sidewalk': () => slabsPattern({ mu: 2.4, rows: [1.2], l0: 1.2, l1: 1.2, base: [180, 176, 168], tones: 0.05, hue: 0.02, seed: 192, joint: 0.01, speck: 0.12 }),
  'au:cobble': () => paversPattern({ su: 0.23, sv: 0.115, base: [150, 100, 80], seed: 193, mu: 1.84, mv: 1.84 }),
  'ru:plaza': () => slabsPattern({ mu: 4.8, rows: [0.6, 0.6], l0: 0.6, l1: 1.2, base: [170, 166, 160], tones: 0.08, hue: 0.03, seed: 201 }),
  'ru:sidewalk': () => asphaltPattern({ seed: 202, base: [96, 94, 92], seams: false, patches: 0.7 }),
  'ru:cobble': () => paversPattern({ su: 0.2, sv: 0.1, base: [150, 144, 138], seed: 203, mu: 1.6, mv: 1.6 }),
  'uk:plaza': () => slabsPattern({ mu: 3.6, rows: [0.6, 0.6, 0.6], l0: 0.6, l1: 0.9, base: [176, 172, 166], tones: 0.07, hue: 0.03, seed: 211 }),
  'uk:sidewalk': () => slabsPattern({ mu: 2.4, rows: [0.6, 0.6], l0: 0.6, l1: 0.6, base: [160, 158, 154], tones: 0.08, hue: 0.02, seed: 212, joint: 0.012 }),
  'uk:cobble': () => settsPattern({ su: 0.12, sv: 0.22, base: [118, 116, 112], seed: 213 }),
  'alpine:plaza': () => fanPattern({ W: 1.4, base: [140, 134, 126], seed: 81 }),
  'alpine:sidewalk': () => settsPattern({ su: 0.12, sv: 0.16, base: [150, 146, 140], seed: 82, tones: 0.12 }),
  'alpine:cobble': () => settsPattern({ su: 0.16, sv: 0.2, base: [132, 126, 120], seed: 83 }),
};

// pattern -> ratio image (mean 1 per channel) + mip pyramid
function finish(img) {
  const { w, h, rgb } = img;
  const mean = [0, 0, 0];
  for (let i = 0; i < w * h; i++) for (let q = 0; q < 3; q++) mean[q] += rgb[i * 3 + q] / (w * h);
  const lv0 = new Float32Array(rgb.length);
  for (let i = 0; i < w * h; i++) for (let q = 0; q < 3; q++) lv0[i * 3 + q] = rgb[i * 3 + q] / Math.max(1, mean[q]);
  const levels = [{ w, h, d: lv0 }];
  while (levels[levels.length - 1].w > 4 && levels[levels.length - 1].h > 4) {
    const a = levels[levels.length - 1], nw = Math.max(2, a.w >> 1), nh = Math.max(2, a.h >> 1);
    const d = new Float32Array(nw * nh * 3);
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) for (let q = 0; q < 3; q++) {
      // box filter over the source pixels this one covers (works for odd sizes too)
      const sx0 = Math.floor((x * a.w) / nw), sx1 = Math.max(sx0 + 1, Math.floor(((x + 1) * a.w) / nw));
      const sy0 = Math.floor((y * a.h) / nh), sy1 = Math.max(sy0 + 1, Math.floor(((y + 1) * a.h) / nh));
      let s = 0, n = 0;
      for (let yy = sy0; yy < sy1; yy++) for (let xx = sx0; xx < sx1; xx++) { s += a.d[(yy * a.w + xx) * 3 + q]; n++; }
      d[(y * nw + x) * 3 + q] = s / n;
    }
    levels.push({ w: nw, h: nh, d });
  }
  return { meters: img.meters, mean, levels, px: img.meters[0] / w };
}

export function makePatterns(region, { contrast = 1 } = {}) {
  const st = styleOf(region);
  const cache = new Map();
  const get = (key) => {
    if (!cache.has(key)) { const def = DEFS[key]; cache.set(key, def ? finish(def(st)) : null); }
    return cache.get(key);
  };
  return {
    style: st,
    contrast,
    get,
    // material name (ground.js) -> pattern
    forMat(m) {
      if (m === 'plaza' || m === 'sidewalk' || m === 'cobble') return get(`${st}:${m}`);
      if (m === 'grass') return get(region && region.alpine ? 'meadow' : 'grass');
      return get(m);
    },
  };
}

// bilinear sample of a pattern at (u, v) metres for a texel of texelM metres -> out = ratios [r, g, b]
// (`gain` scales the deviation from 1: lower-resolution levels lose contrast, a little gain keeps
// the paving readable at a distance)
export function samplePattern(p, u, v, texelM, out, gain = 1) {
  // level whose pixel is about half the texel (the 2x2 supersampling of the tiles averages the rest)
  let L = 0;
  const want = texelM * 0.5;
  while (L + 1 < p.levels.length && p.meters[0] / p.levels[L + 1].w <= want) L++;
  const lv = p.levels[L];
  const { w, h, d } = lv;
  const x = (u / p.meters[0]) * w - 0.5, y = (v / p.meters[1]) * h - 0.5;
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const xa = ((x0 % w) + w) % w, xb = (xa + 1) % w, ya = ((y0 % h) + h) % h, yb = (ya + 1) % h;
  const a = (ya * w + xa) * 3, b = (ya * w + xb) * 3, c = (yb * w + xa) * 3, e = (yb * w + xb) * 3;
  for (let q = 0; q < 3; q++) {
    const val = (d[a + q] * (1 - fx) + d[b + q] * fx) * (1 - fy) + (d[c + q] * (1 - fx) + d[e + q] * fx) * fy;
    out[q] = 1 + (val - 1) * gain;
  }
  return out;
}
