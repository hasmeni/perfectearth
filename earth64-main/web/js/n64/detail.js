// Detail textures for the ground: small greyscale patterns (pavers, slabs, cobbles, asphalt grain,
// grass, gravel) drawn on top of the ground tiles in the second texture tile at several times their
// resolution (combiner TEX_DETAIL_FOG: TEXEL0 + (TEXEL1 - grey) * TEXEL0_ALPHA). They give the ground its
// crisp texture at Mario's eye level while the tiles carry the colours, markings and light.
//
// A detail texture is CI8 32x16 whose indices are the 16 greys at the END of the ground tiles' shared
// palettes (DETAIL_BASE .. 255), so it needs no palette of its own.

export const DETAIL_BASE = 240;
export const DETAIL_GREY = 127;
export const FAMILY = { NONE: 0, ASPHALT: 1, PAVERS: 2, SLABS: 3, COBBLE: 4, GRASS: 5, GRAVEL: 6, GRAIN: 7 };
// the pattern's real period (m): the shift that comes closest is chosen per level
const PERIOD = { 1: 1.2, 2: 1.25, 3: 2.4, 4: 0.9, 5: 1.6, 6: 0.9, 7: 1.6 };

// the 16 palette greys (RGBA5551, alpha set): 5-bit levels 7..22
export function detailPalette() {
  const out = [];
  for (let q = 0; q < 16; q++) { const v = 7 + q; out.push((v << 11) | (v << 6) | (v << 1) | 1); }
  return out;
}
const level8 = (q) => ((7 + q) * 255) / 31;
// signed offset (8-bit units) -> palette index, with error diffusion done by the caller
const toIndex = (o) => Math.max(0, Math.min(15, Math.round(((DETAIL_GREY + o) * 31) / 255) - 7));

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

// the detail texture: 32 x 16 texels (512 bytes: it shares the lower TMEM half with a 48 x 32 tile)
export const DW = 32, DH = 16;

// a tileable pattern of signed 8-bit offsets, W x H (W = 2 H)
function pattern(family, W = DW, H = DH) {
  const r = rng(family * 7717 + 3);
  const f = new Float32Array(W * H);
  const noise = () => r() - 0.5;
  if (family === FAMILY.ASPHALT) {
    for (let i = 0; i < f.length; i++) f[i] = noise() * 14 + (r() < 0.06 ? 12 : 0) - (r() < 0.04 ? 10 : 0);
  } else if (family === FAMILY.PAVERS) {
    // 4 x 2 square pavers per period, bevelled joints, a tone per paver
    const n = 8, tone = Array.from({ length: 8 }, () => noise() * 10);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const lx = x % n, ly = y % n, id = Math.floor(y / n) * 4 + Math.floor(x / n);
      const edge = Math.min(lx, ly, n - 1 - lx, n - 1 - ly);
      f[y * W + x] = tone[id] + (edge === 0 ? (lx === 0 || ly === 0 ? -30 : -14) : edge === 1 ? 4 : 2) + noise() * 6;
    }
  } else if (family === FAMILY.SLABS) {
    // 2 x 2 rectangular slabs (16 x 8) in a running bond
    const bw = 16, bh = 8, tone = Array.from({ length: 8 }, () => noise() * 12);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const row = Math.floor(y / bh), xs = (x + (row % 2) * (bw / 2)) % W;
      const lx = xs % bw, ly = y % bh, id = row * 2 + Math.floor(xs / bw);
      const joint = lx === 0 || ly === 0;
      f[y * W + x] = tone[id] + (joint ? -26 : (lx === 1 || ly === 1 ? 5 : 0)) + noise() * 7;
    }
  } else if (family === FAMILY.COBBLE) {
    // rounded stones: jittered 6 x 3 cells
    const nx = 6, ny = 3, cx = [], cy = [], tone = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { cx.push((i + 0.3 + r() * 0.4) * (W / nx)); cy.push((j + 0.3 + r() * 0.4) * (H / ny)); tone.push(noise() * 16); }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let d1 = 1e9, d2 = 1e9, b = 0;
      for (let k = 0; k < cx.length; k++) {
        let dx = Math.abs(cx[k] - x - 0.5), dy = Math.abs(cy[k] - y - 0.5);
        dx = Math.min(dx, W - dx); dy = Math.min(dy, H - dy);
        const d = Math.hypot(dx, dy);
        if (d < d1) { d2 = d1; d1 = d; b = k; } else if (d < d2) d2 = d;
      }
      const e = d2 - d1; // 0 at the joint
      f[y * W + x] = tone[b] + (e < 0.9 ? -30 : e < 1.8 ? -8 : 8 - d1 * 1.2) + noise() * 5;
    }
  } else if (family === FAMILY.GRASS) {
    for (let i = 0; i < f.length; i++) f[i] = noise() * 26 + (r() < 0.12 ? 14 : 0);
    blur1(f, W, H);
    for (let i = 0; i < f.length; i++) f[i] = f[i] * 1.6 + noise() * 10;
  } else if (family === FAMILY.GRAVEL) {
    for (let i = 0; i < f.length; i++) f[i] = noise() * 30;
    blur1(f, W, H);
    for (let i = 0; i < f.length; i++) f[i] = f[i] * 1.5 + noise() * 12;
  } else {
    for (let i = 0; i < f.length; i++) f[i] = noise() * 12;
  }
  let m = 0; for (const v of f) m += v; m /= f.length;
  for (let i = 0; i < f.length; i++) f[i] -= m;
  return f;
}

function blur1(f, W, H) {
  const g = f.slice();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let s = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += g[((y + dy + H) % H) * W + ((x + dx + W) % W)];
    f[y * W + x] = s / 9;
  }
}

// -> { bytes: Uint8Array(DW*DH) of palette indices DETAIL_BASE.., w, h, fmt: 'ci8' }
export function detailTexture(family, strength = 1) {
  const f = pattern(family, DW, DH);
  const bytes = new Uint8Array(DW * DH);
  let err = 0;
  for (let i = 0; i < f.length; i++) {
    const want = f[i] * strength + err;
    const q = toIndex(want);
    err = want - (level8(q) - DETAIL_GREY);
    err = Math.max(-6, Math.min(6, err));
    bytes[i] = DETAIL_BASE + q;
  }
  return { fmt: 'ci8', w: DW, h: DH, bytes };
}

// where tile (i, j)'s detail starts, so the pattern runs on across tile borders: a tile spans
// (w - 1) x (h - 1) texels, the detail repeats every DW x DH texels at 2^shift times the tile's scale
export function detailOrigin(i, j, w, h, shift) {
  const m = (v, n) => ((v % n) + n) % n;
  return [m(-(w - 1) * i * (1 << shift), DW), m(-(h - 1) * j * (1 << shift), DH)];
}

// the shift (texture coordinates x 2^k) that gives the family's pattern its real size when one
// tile texel is texelM metres
export function detailShift(family, texelM) {
  const k = Math.round(Math.log2((DW * texelM) / (PERIOD[family] || 1.5)));
  return Math.max(1, Math.min(5, k));
}
