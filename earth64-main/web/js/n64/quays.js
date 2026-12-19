// Quay walls: where a town meets a canal, harbour basin or river, a vertical wall drops from the pavement into the
// water instead of a grassy slope -- brick in the Low Countries and the north, dressed limestone in France and the
// south, granite elsewhere (a 32x32 texture: courses and joints, a darker wet band at the waterline and green algae
// below, all baked into the vertex colours over it), a lighter coping stone along the top, bollards on the coping and
// iron mooring rings in the wall at harbours / canals, iron ladders between the flights of steps; every ~22 m (and at
// least once per stretch) a flight of steps leads out of the water, so Mario can always climb out. Collision: the
// walls (facing the water), the coping, the steps (boxes with floors), the bollards (boxes).
//
//   buildQuays(P, lakes, { urbanAt(xU, zU) -> bool, groundY(xU, zU), light, emit(tri, matKey?), collide(tri, kind),
//                          country, textures, mat, far })
// lakes with `town` (prep.js) get walls along every shore piece that stands high enough over the water.
import { LAYER } from './gbi.js';

const clampC = (v) => Math.max(0, Math.min(255, Math.round(v)));

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

// the wall's look per country style
export function quayStyle(country, lat = 48, lon = 10) {
  // brick in the Low Countries, northern Germany, Denmark, Britain, the Baltic; dressed limestone in the rest of Europe
  if (country === 'uk' || country === 'nordic' || (country === 'eu' && lat > 51 && lon < 25)) return 'brick';
  if (country === 'eu' || country === 'ru') return 'stone';
  return 'granite';
}
const STYLE = {
  brick: { stone: [150, 92, 72], joint: [118, 110, 100], coping: [176, 172, 164], course: 4, bond: 8 },   // 8 courses x 4 bricks per 32
  stone: { stone: [196, 184, 158], joint: [150, 140, 122], coping: [214, 206, 188], course: 8, bond: 16 }, // limestone ashlar
  granite: { stone: [160, 156, 150], joint: [112, 110, 106], coping: [186, 182, 174], course: 8, bond: 14 },
};

// 32 x 32 RGBA16 masonry: courses with staggered joints, per-stone variation, a little grit
export function quayTexture(style) {
  const S = STYLE[style], w = 32, h = 32, r = rng(style.length * 977 + 13), out = new Uint8Array(w * h * 2);
  const stoneVar = [];
  for (let k = 0; k < 64; k++) stoneVar.push(0.82 + r() * 0.3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const row = Math.floor(y / S.course), off = row % 2 ? S.bond / 2 : 0;
    const col = Math.floor((x + off) / S.bond) % Math.ceil(w / S.bond);
    const joint = y % S.course === 0 || (x + off) % S.bond === 0;
    const v = stoneVar[(row * 7 + col) % 64] * (0.94 + r() * 0.12);
    const c = joint ? S.joint : S.stone.map((q) => q * v);
    const p = c.map((q) => Math.max(0, Math.min(255, q)) >> 3);
    const u = (p[0] << 11) | (p[1] << 6) | (p[2] << 1) | 1;
    out[(y * w + x) * 2] = u >> 8; out[(y * w + x) * 2 + 1] = u & 255;
  }
  return { fmt: 'rgba16', w, h, bytes: out };
}

// far: the stand-in seen from afar (level.js qf_ chunks): each wall piece one quad from the water to the top, each
// flight of steps one ramp, no extras
export function buildQuays(P, lakes, { urbanAt, openAt = () => true, groundY, light, emit, collide, wallOff = 0, stepEvery = 28, far = false, country = 'eu', lat = 48, lon = 10, textures = null, mat = null }) {
  const U = P.U;
  const stats = { walls: 0, stairs: 0, tris: 0, ladders: 0, bollards: 0, rings: 0 };
  // the wall stands out in the water by at least the terrain mesh's smallest cell: the ground mesh's slope from the
  // land down to the bed spans one cell and showed as wedges in front of a wall standing closer (Paris)
  wallOff = Math.max(0.7 * U, wallOff);
  const style = quayStyle(country, lat, lon), S = STYLE[style];
  let wallMat = null;
  if (!far && textures && mat) {
    const label = `qw_${style}`;
    if (!textures.has(label)) textures.set(label, quayTexture(style));
    wallMat = mat(`quay_${style}`, { tex: label, layer: LAYER.OPAQUE, combine: 'TEX_SHADE', cms: 0, cmt: 0, cull: true });
  }
  const lit = (c, n) => { const s = light.shade(n); return [clampC(c[0] * s[0] * 1.06), clampC(c[1] * s[1] * 1.06), clampC(c[2] * s[2] * 1.06)]; };
  const V = (x, y, z, c, s = 0, t = 0) => ({ x: Math.round(x), y: Math.round(y), z: Math.round(z), s, t, r: c[0], g: c[1], b: c[2], a: 255 });
  let small = false; // (harbour furniture: drawn only up close, level.js qd_ chunks)
  const tri = (a, b, c, dir, mk) => { emit(outV([a, b, c], dir), mk, small); stats.tris++; };
  const quad = (a, b, c, d, dir, mk) => { tri(a, b, c, dir, mk); tri(a, c, d, dir, mk); };
  const colQuad = (p, q, r, s, dir, k) => { collide(outP([p, q, r], dir), k); collide(outP([p, r, s], dir), k); };
  const granite = [170, 164, 154], wet = [92, 92, 86], algae = [62, 78, 60];
  const PIECE = 600; // (wall pieces up to ~6-8 m: the top follows the ground; ares pays ~4 us a triangle)
  // a box (bollard, ladder rail): 4 sides + top
  const box = (cx, cz, y0, y1, hx, hz, ux, uz, c, collideIt) => {
    const P4 = [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(([a, b]) => [cx + ux * a - uz * b, cz + uz * a + ux * b]);
    for (let i = 0; i < 4; i++) {
      const a = P4[i], b = P4[(i + 1) % 4];
      const nx = (a[0] + b[0]) / 2 - cx, nz = (a[1] + b[1]) / 2 - cz, l = Math.hypot(nx, nz) || 1, dir = [nx / l, 0, nz / l];
      const cc = lit(c, dir);
      quad(V(a[0], y0, a[1], cc), V(b[0], y0, b[1], cc), V(b[0], y1, b[1], cc), V(a[0], y1, a[1], cc), dir);
      if (collideIt) colQuad([Math.round(a[0]), Math.round(y0), Math.round(a[1])], [Math.round(b[0]), Math.round(y0), Math.round(b[1])], [Math.round(b[0]), Math.round(y1), Math.round(b[1])], [Math.round(a[0]), Math.round(y1), Math.round(a[1])], dir, 'prop');
    }
    const ct = lit(c.map((v) => v * 1.1), [0, 1, 0]);
    quad(...P4.map((p) => V(p[0], y1, p[1], ct)), [0, 1, 0]);
    // (no floor on top: a 26 cm bollard needs only its sides; every surface costs RAM)
  };

  for (const L of lakes) {
    const rings = [L.ring, ...(L.holes || [])];
    for (const ring of rings) {
      // pieces along the ring with their land side
      const pieces = [];
      let along = 0;
      for (let e = 0; e < ring.length; e++) {
        const a = ring[e], b = ring[(e + 1) % ring.length];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (len < 20) { along += len; continue; }
        const n = Math.ceil(len / PIECE), ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
        let nx = -uz, nz = ux; // a normal; turned towards the land below
        const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
        if (L.mask(mx + nx * 40, mz + nz * 40)) { nx = -nx; nz = -nz; }
        for (let k = 0; k < n; k++) {
          const p = [a[0] + ux * len * (k / n), a[1] + uz * len * (k / n)], q = [a[0] + ux * len * ((k + 1) / n), a[1] + uz * len * ((k + 1) / n)];
          const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
          const land = [m[0] + nx * 70, m[1] + nz * 70];
          // (the ground a little inland: the mesh slopes into the water right at the outline)
          const gAt = (pt) => Math.max(groundY(pt[0] + nx * 30, pt[1] + nz * 30), groundY(pt[0] + nx * 90, pt[1] + nz * 90), groundY(pt[0] + nx * 150, pt[1] + nz * 150));
          const ya = gAt(p), yb = gAt(q), top = Math.max(ya, yb);
          const ok = (L.town ? openAt(land[0], land[1]) : urbanAt(land[0], land[1])) && top - L.level >= 14 && top - L.level < 900 && !L.mask(land[0], land[1]);
          pieces.push(ok ? { p, q, nx, nz, ux, uz, top, s0: along + len * (k / n), ya, yb } : null);
        }
        along += len;
      }
      // walls
      let runLen = 0, sinceLadder = 0, sinceBollard = 0, sinceMoor = 12 * U;
      for (let i = 0; i < pieces.length; i++) {
        const w = pieces[i];
        if (!w) { runLen = 0; continue; }
        const { nx, nz, ux, uz } = w;
        // the wall stands a little out in the water (the shore's slope behind it is covered by the coping)
        const OFF = wallOff;
        const p = [w.p[0] - nx * OFF, w.p[1] - nz * OFF], q = [w.q[0] - nx * OFF, w.q[1] - nz * OFF];
        const toWater = [-nx, 0, -nz];
        const lvl = L.level, bot = L.level - 180;
        const yA = w.ya + 2, yB = w.yb + 2;
        const plen = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (far) {
          const cTop = lit(S ? S.stone.map((v, k) => v * 0.7 + granite[k] * 0.3) : granite, toWater), cWet = lit(wet, toWater);
          const cMid = cTop.map((v, k) => (v + cWet[k]) / 2);
          quad(V(p[0], lvl - 6, p[1], cMid), V(q[0], lvl - 6, q[1], cMid), V(q[0], yB + 4, q[1], cTop), V(p[0], yA + 4, p[1], cTop), toWater);
        } else {
          // the masonry: one texture repeat per 1.6 m along and up; the vertex colour = light x (dry / wet / algae)
          const rep = 1.6 * U, sOf = (d) => (d / rep) * 32, tOf = (y) => -((y - lvl) / rep) * 32;
          const s0 = Math.floor(sOf(w.s0) / 32) * 32, sa = sOf(w.s0) - s0, sb = sa + sOf(plen);
          const t0 = Math.floor(tOf(Math.max(yA, yB)) / 32) * 32;
          const shade = lit([255, 255, 255], toWater);
          const wetK = [0.62, 0.62, 0.6], algK = [0.42, 0.55, 0.42];
          const mulC = (k) => shade.map((v, j) => v * k[j]);
          const wetTop = lvl + Math.min(28, (Math.min(yA, yB) - lvl) * 0.5);
          const wv = (x, y, z, c, s) => V(x, y, z, c, s, tOf(y) - t0);
          const mk = wallMat || undefined;
          const dry = wallMat ? shade : lit(granite, toWater);
          const cW = wallMat ? mulC(wetK) : lit(wet, toWater), cA = wallMat ? mulC(algK) : lit(algae, toWater);
          quad(wv(p[0], wetTop, p[1], cW, sa), wv(q[0], wetTop, q[1], cW, sb), wv(q[0], yB, q[1], dry, sb), wv(p[0], yA, p[1], dry, sa), toWater, mk);
          // (wet band and algae in one quad: wet at the top, dark green at the foot)
          quad(wv(p[0], bot, p[1], cA.map((v) => v * 0.55), sa), wv(q[0], bot, q[1], cA.map((v) => v * 0.55), sb), wv(q[0], wetTop, q[1], cW, sb), wv(p[0], wetTop, p[1], cW, sa), toWater, mk);
          // a coping stone along the top edge (lighter, 6 units proud, overhanging the face a little)
          const cc = lit(S.coping, [0, 1, 0]), cf = lit(S.coping.map((v) => v * 0.9), toWater);
          const cw = OFF + 0.8 * U, ov = 0.06 * U;
          quad(V(p[0] - nx * ov, yA + 6, p[1] - nz * ov, cc), V(q[0] - nx * ov, yB + 6, q[1] - nz * ov, cc), V(q[0] + nx * cw, yB + 6, q[1] + nz * cw, cc), V(p[0] + nx * cw, yA + 6, p[1] + nz * cw, cc), [0, 1, 0]);
          quad(V(p[0] - nx * ov, yA - 8, p[1] - nz * ov, cf), V(q[0] - nx * ov, yB - 8, q[1] - nz * ov, cf), V(q[0] - nx * ov, yB + 6, q[1] - nz * ov, cf), V(p[0] - nx * ov, yA + 6, p[1] - nz * ov, cf), toWater);
          colQuad([Math.round(p[0]), Math.round(yA + 6), Math.round(p[1])], [Math.round(q[0]), Math.round(yB + 6), Math.round(q[1])], [Math.round(q[0] + nx * cw), Math.round(yB + 6), Math.round(q[1] + nz * cw)], [Math.round(p[0] + nx * cw), Math.round(yA + 6), Math.round(p[1] + nz * cw)], [0, 1, 0], 'quay');
          colQuad([Math.round(p[0]), Math.round(bot), Math.round(p[1])], [Math.round(q[0]), Math.round(bot), Math.round(q[1])], [Math.round(q[0]), Math.round(yB + 6), Math.round(q[1])], [Math.round(p[0]), Math.round(yA + 6), Math.round(p[1])], toWater, 'quay');
          // harbour furniture on longer walls: a bollard on the coping every ~14 m, a mooring ring in the wall below it,
          // an iron ladder down the face every ~30 m (between the flights of steps)
          small = true;
          sinceBollard += plen; sinceLadder += plen; sinceMoor += plen;
          if (sinceMoor > 24 * U) { sinceMoor = 0; (stats.moor = stats.moor || []).push({ x: (p[0] + q[0]) / 2, z: (p[1] + q[1]) / 2, u: [ux, uz], n: [-nx, -nz], level: lvl, lake: L }); }
          const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], ym = (yA + yB) / 2;
          if (sinceBollard > 20 * U && Math.min(yA, yB) - lvl > 40) {
            sinceBollard = 0;
            const bx = mid[0] + nx * 0.3 * U, bz = mid[1] + nz * 0.3 * U;
            box(bx, bz, ym + 6, ym + 6 + 0.55 * U, 0.13 * U, 0.13 * U, ux, uz, [44, 46, 48], true);

            stats.bollards++;
            // the ring: a dark square loop on the face, half way down to the water
            const ry = Math.max(lvl + 30, ym - (ym - lvl) * 0.45), rs = 0.14 * U, fx = mid[0] - nx * (ov + 2), fz = mid[1] - nz * (ov + 2);
            const rc = lit([36, 34, 32], toWater);
            for (const [a0, a1, b0, b1] of [[-rs, rs, -rs, rs]]) {
              quad(V(fx + ux * a0, ry + b0, fz + uz * a0, rc), V(fx + ux * a1, ry + b0, fz + uz * a1, rc), V(fx + ux * a1, ry + b1, fz + uz * a1, rc), V(fx + ux * a0, ry + b1, fz + uz * a0, rc), toWater);
            }
            stats.rings++;
          }
          if (sinceLadder > 30 * U && Math.min(yA, yB) - lvl > 60) {
            sinceLadder = 0;
            // flat iron: the two rails and the rungs as quads facing the water, a hand's breadth off the face
            const lx = mid[0] - nx * (ov + 0.1 * U), lz = mid[1] - nz * (ov + 0.1 * U);
            const yTop = ym + 6 + 0.9 * U, yBot = lvl - 1.2 * U, c = lit([52, 56, 58], toWater), cr = lit([64, 66, 66], [0, 1, 0]);
            const fq = (a0, a1, y0, y1, cc) => quad(V(lx + ux * a0, y0, lz + uz * a0, cc), V(lx + ux * a1, y0, lz + uz * a1, cc), V(lx + ux * a1, y1, lz + uz * a1, cc), V(lx + ux * a0, y1, lz + uz * a0, cc), toWater);
            for (const sx of [-0.25, 0.2]) fq(sx * U, (sx + 0.05) * U, yBot, yTop, c);
            for (let y = yBot + 0.3 * U; y < ym; y += 0.3 * U) fq(-0.2 * U, 0.2 * U, y, y + 0.04 * U, cr);
            stats.ladders++;
          }
          small = false;
        }
        stats.walls++;
        if (stats.walls % 23 === 5 && (stats.samples = stats.samples || []).length < 8) stats.samples.push({ x: Math.round((p[0] + q[0]) / 2 + nx * 150), z: Math.round((p[1] + q[1]) / 2 + nz * 150), y: Math.round(Math.max(yA, yB)), ux, uz });
        runLen += plen;
        // steps out of the water: every stepEvery metres of wall, and on short stretches once (in the middle)
        const nextFree = pieces[i + 1] || null;
        // (high walls -- a flight of 15-20 steps is ~150 triangles -- every other time: they are found by swimming along)
        const every = (Math.min(w.ya, w.yb) - L.level > 2.6 * P.vscale ? 2 : 1) * stepEvery * U;
        if (runLen >= every || (!nextFree && runLen >= 6 * U && runLen < every)) {
          stairs(w, L.level);
          runLen = 0;
        }
      }
    }
  }
  return stats;

  // a flight of steps against the wall: the top step flush with the pavement, each <= 26 units lower,
  // the lowest under the water (Mario swims onto it and walks up)
  function stairs(w, level) {
    const { nx, nz, ux, uz } = w;
    const OFF = wallOff;
    const m = [(w.p[0] + w.q[0]) / 2 - nx * OFF, (w.p[1] + w.q[1]) / 2 - nz * OFF];
    const top = Math.min(w.ya, w.yb);
    const n = Math.max(2, Math.ceil((top - (level - 40)) / 26));
    const rise = (top - (level - 40)) / n;
    const half = 0.75 * U, depth = 0.42 * U;
    const bot = level - 180;
    const stoneC = S.coping;
    if (far) {
      // one ramp from the top step down to the water
      const out = n * depth, c = lit(stoneC.map((v) => v * 0.92), [0, 1, 0]);
      const P4 = [[-half, 0], [half, 0], [half, out], [-half, out]].map(([a, d]) => [Math.round(m[0] + ux * a - nx * d), Math.round(m[1] + uz * a - nz * d)]);
      quad(V(P4[0][0], top, P4[0][1], c), V(P4[1][0], top, P4[1][1], c), V(P4[2][0], level - 40, P4[2][1], c), V(P4[3][0], level - 40, P4[3][1], c), [0, 1, 0]);
      stats.stairs++;
      return;
    }
    for (let k = 0; k < n; k++) {
      const yTop = Math.round(top - k * rise);
      // step k: from the wall out to (k+1) * depth into the water; the ones under the water darker and greener
      const d0 = 0, d1 = (k + 1) * depth;
      const P4 = [[-half, d0], [half, d0], [half, d1], [-half, d1]].map(([a, d]) => [Math.round(m[0] + ux * a - nx * d), Math.round(m[1] + uz * a - nz * d)]);
      const under = yTop < level ? (yTop < level - 20 ? 2 : 1) : 0;
      const base = under === 2 ? [84, 98, 80] : under === 1 ? [118, 118, 108] : stoneC;
      const c = lit(base, [0, 1, 0]);
      quad(...P4.map((pt) => V(pt[0], yTop, pt[1], c)), [0, 1, 0]);
      colQuad([P4[0][0], yTop, P4[0][1]], [P4[1][0], yTop, P4[1][1]], [P4[2][0], yTop, P4[2][1]], [P4[3][0], yTop, P4[3][1]], [0, 1, 0], 'quay');
      // the riser in front and the two sides
      const front = [-nx, 0, -nz];
      const cf = lit(base.map((v) => v * 0.86), front);
      const yBelow = k + 1 < n ? Math.round(top - (k + 1) * rise) : bot;
      quad(V(P4[3][0], yBelow, P4[3][1], cf), V(P4[2][0], yBelow, P4[2][1], cf), V(P4[2][0], yTop, P4[2][1], cf), V(P4[3][0], yTop, P4[3][1], cf), front);
      colQuad([P4[3][0], yBelow, P4[3][1]], [P4[2][0], yBelow, P4[2][1]], [P4[2][0], yTop, P4[2][1]], [P4[3][0], yTop, P4[3][1]], front, 'quay');
      for (const [i0, i1, sx] of [[0, 3, -1], [1, 2, 1]]) {
        const sd = [ux * sx, 0, uz * sx], cs = lit(base.map((v) => v * 0.8), sd);
        quad(V(P4[i0][0], bot, P4[i0][1], cs), V(P4[i1][0], bot, P4[i1][1], cs), V(P4[i1][0], yTop, P4[i1][1], cs), V(P4[i0][0], yTop, P4[i0][1], cs), sd);
        colQuad([P4[i0][0], bot, P4[i0][1]], [P4[i1][0], bot, P4[i1][1]], [P4[i1][0], yTop, P4[i1][1]], [P4[i0][0], yTop, P4[i0][1]], sd, 'quay');
      }
    }
    stats.stairs++;
  }
}

function nrmOf(a, b, c) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - b[0], vy = c[1] - b[1], vz = c[2] - b[2];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
}
function outV(tri, dir) { const n = nrmOf(...tri.map((v) => [v.x, v.y, v.z])); return n[0] * dir[0] + n[1] * dir[1] + n[2] * dir[2] >= 0 ? tri : [tri[0], tri[2], tri[1]]; }
function outP(tri, dir) { const n = nrmOf(...tri); return n[0] * dir[0] + n[1] * dir[1] + n[2] * dir[2] >= 0 ? tri : [tri[0], tri[2], tri[1]]; }
