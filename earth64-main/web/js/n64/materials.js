// Ground material textures: procedural placeholders under the names of the texture library contract
// (docs/LOOK.md: asphalt, sidewalk, cobblestone, plaza_stone, grass, park_lawn, dirt, gravel, sand,
// water, rail, ...). When the art library (web/assets/textures/manifest.json) is loaded, its images
// replace these by name (setLibrary). Every material is an RGB image that repeats every `meters`.
//
//   const M = groundMaterials(lib?)  ->  M.get(name) -> { w, h, rgb: Float32Array, meters: [mx, mz], mean: [r,g,b] }
//   sampleMat(m, xm, zm) -> [r, g, b]  (bilinear, wrapping; world metres)

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

// tileable value noise on an n x n lattice (period n), smooth
function noiseField(w, h, cells, seed) {
  const r = rng(seed);
  const g = new Float32Array(cells * cells).map(() => r());
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const fx = (x / w) * cells, fy = (y / h) * cells;
    const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j;
    const su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
    const at = (a, b) => g[((b % cells) * cells) + (a % cells)];
    out[y * w + x] = (at(i, j) * (1 - su) + at(i + 1, j) * su) * (1 - sv) + (at(i, j + 1) * (1 - su) + at(i + 1, j + 1) * su) * sv;
  }
  return out;
}
function fbm(w, h, seed, octaves = [[4, 0.5], [8, 0.25], [16, 0.15], [32, 0.1]]) {
  const out = new Float32Array(w * h);
  octaves.forEach(([c, a], k) => { const n = noiseField(w, h, c, seed + k * 7919); for (let i = 0; i < out.length; i++) out[i] += (n[i] - 0.5) * a; });
  return out; // ~ -0.5 .. 0.5
}

function image(w, h, fn) {
  const rgb = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = fn(x, y);
    rgb[(y * w + x) * 3] = c[0]; rgb[(y * w + x) * 3 + 1] = c[1]; rgb[(y * w + x) * 3 + 2] = c[2];
  }
  return rgb;
}
const mix = (a, b, t) => a.map((v, k) => v + (b[k] - v) * t);
const scale = (c, k) => c.map((v) => v * k);

// stones in a running bond / random-ish layout: -> per pixel { joint: 0..1, id }
function bricks(w, h, bw, bh, joint, offsetRows = 0.5, jitter = 0) {
  const idOf = new Int32Array(w * h), jt = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const row = Math.floor(y / bh);
    const xs = x + (row % 2) * bw * offsetRows;
    const col = Math.floor(xs / bw);
    const lx = xs - col * bw, ly = y - row * bh;
    const d = Math.min(lx, bw - lx, ly, bh - ly);
    jt[y * w + x] = Math.max(0, Math.min(1, 1 - (d - joint * 0.5) / Math.max(0.5, joint)));
    idOf[y * w + x] = row * 977 + ((col % Math.round(w / bw)) + Math.round(w / bw)) % Math.round(w / bw);
  }
  return { idOf, jt };
}

// cobbles: jittered grid cells, each a rounded stone (distance to the cell's own centre)
function cobbles(w, h, n, seed) {
  const r = rng(seed);
  const cx = [], cy = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { cx.push((i + 0.25 + r() * 0.5) * (w / n)); cy.push((j + 0.25 + r() * 0.5) * (h / n)); }
  const id = new Int32Array(w * h), edge = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let d1 = Infinity, d2 = Infinity, b = 0;
    const i0 = Math.floor((x / w) * n), j0 = Math.floor((y / h) * n);
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const i = (i0 + di + n) % n, j = (j0 + dj + n) % n, k = j * n + i;
      let dx = cx[k] - x, dy = cy[k] - y;
      if (dx > w / 2) dx -= w; if (dx < -w / 2) dx += w; if (dy > h / 2) dy -= h; if (dy < -h / 2) dy += h;
      const d = Math.hypot(dx, dy);
      if (d < d1) { d2 = d1; d1 = d; b = k; } else if (d < d2) d2 = d;
    }
    id[y * w + x] = b;
    edge[y * w + x] = Math.max(0, Math.min(1, (d2 - d1) / (w / n * 0.18))); // 0 at the joint
  }
  return { id, edge };
}

const GEN = {
  asphalt: () => {
    const w = 64, h = 64, n = fbm(w, h, 11), f = fbm(w, h, 12, [[32, 0.6], [64, 0.4]]), r = rng(5);
    return { w, h, meters: [3, 3], rgb: image(w, h, (x, y) => { const k = 1 + n[y * w + x] * 0.16 + f[y * w + x] * 0.22 + (r() < 0.03 ? 0.18 : 0); return scale([74, 74, 76], k); }) };
  },
  sidewalk: () => {
    // square concrete pavers 0.4 m (Europe) with fine grain
    const w = 64, h = 64, b = bricks(w, h, 16, 16, 1.2, 0), n = fbm(w, h, 21, [[32, 0.5], [64, 0.5]]), r = rng(22);
    const tone = new Float32Array(256).map(() => 0.94 + r() * 0.12);
    return { w, h, meters: [1.6, 1.6], rgb: image(w, h, (x, y) => { const i = y * w + x; const k = tone[b.idOf[i] & 255] * (1 + n[i] * 0.12) * (1 - b.jt[i] * 0.22); return scale([152, 149, 142], k); }) };
  },
  cobblestone: () => {
    const w = 64, h = 64, c = cobbles(w, h, 10, 31), r = rng(32);
    const tone = new Float32Array(100).map(() => 0.82 + r() * 0.36);
    const hue = new Float32Array(100).map(() => r());
    return { w, h, meters: [1.5, 1.5], rgb: image(w, h, (x, y) => { const i = y * w + x; const s = tone[c.id[i]] * (0.55 + 0.45 * Math.min(1, c.edge[i] * 1.6)); return scale(mix([128, 120, 110], [112, 112, 116], hue[c.id[i]]), s); }) };
  },
  plaza_stone: () => {
    // large light granite slabs 1.2 x 0.8 m in a running bond
    const w = 64, h = 64, b = bricks(w, h, 32, 21.33, 0.8, 0.5), n = fbm(w, h, 41, [[16, 0.4], [64, 0.6]]), r = rng(42);
    const tone = new Float32Array(1024).map(() => 0.93 + r() * 0.14);
    return { w, h, meters: [2.4, 2.4], rgb: image(w, h, (x, y) => { const i = y * w + x; const k = tone[b.idOf[i] & 1023] * (1 + n[i] * 0.1) * (1 - b.jt[i] * 0.2); return scale([184, 178, 166], k); }) };
  },
  grass: () => {
    const w = 64, h = 64, n = fbm(w, h, 51), f = fbm(w, h, 52, [[32, 0.5], [64, 0.5]]);
    return { w, h, meters: [4, 4], rgb: image(w, h, (x, y) => { const i = y * w + x; return mix([78, 112, 44], [108, 138, 58], 0.5 + n[i] * 1.2 + f[i] * 0.7); }) };
  },
  park_lawn: () => {
    const w = 64, h = 64, n = fbm(w, h, 61), f = fbm(w, h, 62, [[32, 0.5], [64, 0.5]]);
    return { w, h, meters: [6, 6], rgb: image(w, h, (x, y) => { const i = y * w + x; const stripe = (Math.floor(x / 16) % 2) ? 1.05 : 0.96; return scale(mix([92, 132, 52], [120, 156, 66], 0.5 + n[i] * 1.0 + f[i] * 0.6), stripe); }) };
  },
  dirt: () => {
    const w = 64, h = 64, n = fbm(w, h, 71), f = fbm(w, h, 72, [[32, 0.5], [64, 0.5]]);
    return { w, h, meters: [3, 3], rgb: image(w, h, (x, y) => { const i = y * w + x; return scale(mix([126, 100, 74], [150, 126, 96], 0.5 + n[i]), 1 + f[i] * 0.25); }) };
  },
  gravel: () => {
    const w = 64, h = 64, f = fbm(w, h, 82, [[32, 0.4], [64, 0.6]]), r = rng(83);
    return { w, h, meters: [2, 2], rgb: image(w, h, (x, y) => { const i = y * w + x; return scale([156, 146, 128], 1 + f[i] * 0.5 + (r() - 0.5) * 0.12); }) };
  },
  sand: () => {
    const w = 64, h = 64, n = fbm(w, h, 91);
    return { w, h, meters: [4, 4], rgb: image(w, h, (x, y) => scale([212, 194, 156], 1 + n[y * w + x] * 0.12)) };
  },
  water: () => {
    // the lake / canal bed seen through the water surface
    const w = 64, h = 64, n = fbm(w, h, 101);
    return { w, h, meters: [6, 6], rgb: image(w, h, (x, y) => scale([46, 72, 70], 1 + n[y * w + x] * 0.25)) };
  },
  quay: () => {
    // granite edge stones along water
    const w = 64, h = 64, b = bricks(w, h, 32, 16, 1, 0.5), n = fbm(w, h, 111, [[16, 0.5], [64, 0.5]]), r = rng(112);
    const tone = new Float32Array(1024).map(() => 0.9 + r() * 0.16);
    return { w, h, meters: [2, 2], rgb: image(w, h, (x, y) => { const i = y * w + x; return scale([150, 144, 134], tone[b.idOf[i] & 1023] * (1 + n[i] * 0.12) * (1 - b.jt[i] * 0.25)); }) };
  },
  rail: () => {
    const w = 64, h = 64, f = fbm(w, h, 121, [[32, 0.4], [64, 0.6]]);
    return { w, h, meters: [2, 2], rgb: image(w, h, (x, y) => scale([112, 100, 88], 1 + f[y * w + x] * 0.5)) };
  },
  soil: () => {
    const w = 64, h = 64, n = fbm(w, h, 131);
    return { w, h, meters: [2, 2], rgb: image(w, h, (x, y) => scale([84, 66, 50], 1 + n[y * w + x] * 0.3)) };
  },
};
GEN.asphalt_lane = GEN.asphalt;

function finish(m) {
  const n = m.w * m.h;
  const mean = [0, 0, 0];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) mean[k] += m.rgb[i * 3 + k] / n;
  m.mean = mean;
  return m;
}

// a copy blurred (gaussian-ish, wrapping) so that nothing finer than `sigmaM` metres is left: the
// ground tiles have ~0.25 m texels, finer patterns would only alias (they go into detail textures)
function prefilter(m, sigmaM) {
  const r = Math.round((sigmaM / m.meters[0]) * m.w);
  if (r < 1) return m;
  const { w, h } = m;
  let a = Float32Array.from(m.rgb), b = new Float32Array(a.length);
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let k = 0; k < 3; k++) {
      let s = 0; for (let d = -r; d <= r; d++) s += a[(y * w + (((x + d) % w) + w) % w) * 3 + k];
      b[(y * w + x) * 3 + k] = s / (2 * r + 1);
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let k = 0; k < 3; k++) {
      let s = 0; for (let d = -r; d <= r; d++) s += b[((((y + d) % h) + h) % h * w + x) * 3 + k];
      a[(y * w + x) * 3 + k] = s / (2 * r + 1);
    }
  }
  return { ...m, rgb: a };
}

// sigmaM: blur away structure finer than this (metres); 0 = raw
export function groundMaterials(lib = null, { sigmaM = 0 } = {}) {
  const cache = new Map();
  return {
    get(name) {
      if (!cache.has(name)) {
        let m = null;
        if (lib && lib.ground && lib.ground(name)) m = lib.ground(name); // { w, h, rgb, meters }
        if (!m) m = (GEN[name] || GEN.gravel)();
        cache.set(name, finish(sigmaM > 0 ? prefilter(m, sigmaM) : m));
      }
      return cache.get(name);
    },
    raw(name) { return finish((lib && lib.ground && lib.ground(name)) || (GEN[name] || GEN.gravel)()); },
  };
}

export function sampleMat(m, xm, zm) {
  const u = (xm / m.meters[0]) * m.w - 0.5, v = (zm / m.meters[1]) * m.h - 0.5;
  const x0 = Math.floor(u), y0 = Math.floor(v), fx = u - x0, fy = v - y0;
  const w = m.w, h = m.h, rgb = m.rgb;
  const a = ((((y0 % h) + h) % h) * w + (((x0 % w) + w) % w)) * 3;
  const b = ((((y0 % h) + h) % h) * w + ((((x0 + 1) % w) + w) % w)) * 3;
  const c = (((((y0 + 1) % h) + h) % h) * w + (((x0 % w) + w) % w)) * 3;
  const d = (((((y0 + 1) % h) + h) % h) * w + ((((x0 + 1) % w) + w) % w)) * 3;
  const o = [0, 0, 0];
  for (let k = 0; k < 3; k++) o[k] = (rgb[a + k] * (1 - fx) + rgb[b + k] * fx) * (1 - fy) + (rgb[c + k] * (1 - fx) + rgb[d + k] * fx) * fy;
  return o;
}
