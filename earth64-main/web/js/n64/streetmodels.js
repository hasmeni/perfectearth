// Street furniture models for props.js (lamps) and street.js (utility poles, bus shelters), built with the prop kit's
// mesher (propmesh.js: smooth lathes, bevelled boxes, baked AO) but drawn with the plain vertex-coloured 'prop'
// material (no texture: `plainAtlas`). Local frame as in the prop kit: a = right, y = up, c = forward (towards the
// carriageway), metres. Art pass 2026-11-30: docs/knowledge/engineering/props.md.
//
//   const M = makeMesher({ U, light, atlas: plainAtlas, emit(layer, tri), collide(tri, kind) }); M.begin(it, X, Z, g, f)
//   LAMPS[style](M, { reach, cols })      STREET.pole(M, { kind, wires ... })      STREET.shelter(M, { ... })
import { K, mix, GREY, DARK, STEEL, WHITE, CONCRETE, IRON, WOOD } from './propmesh.js';

// an atlas without textures: every face samples texel (0, 0) of whatever is bound -- the 'prop' material has none
export const plainAtlas = { rect: () => [0, 0, 0, 0], white: [0, 0], awhite: [0, 0] };

const GLOW = [255, 236, 190], SODIUM = [255, 190, 110], LED = [236, 244, 255];
// a horizontal tube between two local points (a, y, c), r = radius, 4 sides, smooth shaded
function tube(M, A, B, r, col, { k = 1 } = {}) {
  const d = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], L = Math.hypot(...d) || 1, u = d.map((v) => v / L);
  // two vectors across the tube
  let p = Math.abs(u[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const c1 = [u[1] * p[2] - u[2] * p[1], u[2] * p[0] - u[0] * p[2], u[0] * p[1] - u[1] * p[0]], l1 = Math.hypot(...c1);
  const n1 = c1.map((v) => v / l1), n2 = [u[1] * n1[2] - u[2] * n1[1], u[2] * n1[0] - u[0] * n1[2], u[0] * n1[1] - u[1] * n1[0]];
  const ring = (P, t) => { const ct = Math.cos(t), st = Math.sin(t); return [P[0] + (n1[0] * ct + n2[0] * st) * r, P[1] + (n1[1] * ct + n2[1] * st) * r, P[2] + (n1[2] * ct + n2[2] * st) * r]; };
  const nrm = (t) => { const ct = Math.cos(t), st = Math.sin(t); return [n1[0] * ct + n2[0] * st, n1[1] * ct + n2[1] * st, n1[2] * ct + n2[2] * st]; };
  for (let s = 0; s < 4; s++) {
    const t0 = (s / 4) * Math.PI * 2 + Math.PI / 4, t1 = ((s + 1) / 4) * Math.PI * 2 + Math.PI / 4;
    M.face([ring(A, t0), ring(B, t0), ring(B, t1), ring(A, t1)], nrm((t0 + t1) / 2), col, null, { ao: false, k, ns: [nrm(t0), nrm(t0), nrm(t1), nrm(t1)] });
  }
}
// a cobra / LED head at the end of an arm: a rounded shell, the glowing lens underneath
function head(M, a, y, c, len, wid, col, lens, { th = 0.12 } = {}) {
  M.rbox(a - wid / 2, a + wid / 2, y - th * 0.4, y + th * 0.6, c - len * 0.3, c + len * 0.7, col, { ch: wid * 0.3 });
  M.face([[a - wid * 0.38, y - th * 0.42, c - len * 0.2], [a + wid * 0.38, y - th * 0.42, c - len * 0.2], [a + wid * 0.38, y - th * 0.42, c + len * 0.6], [a - wid * 0.38, y - th * 0.42, c + len * 0.6]].reverse(), [0, -1, 0], lens, null, { ao: false, k: 1.25 });
}

export const LAMPS = {
  // Paris: a fluted dark-green cast-iron post (base mouldings, a slim shaft, a collar) with a hexagonal glass lantern,
  // its cap and finial, the little ladder bar under it
  paris(M, o) {
    const g = o.cols && o.cols[0] && o.cols[0][0] + o.cols[0][1] + o.cols[0][2] < 200 ? o.cols[0] : [31, 50, 40];
    M.lathe(0, 0, [[0.24, M.base], [0.24, 0.12], [0.19, 0.2], [0.17, 0.5], [0.12, 0.62], [0.11, 0.95], [0.075, 1.15], [0.06, 3.2]], 6, g, { cap: false, rot: Math.PI / 6 });
    M.lathe(0, 0, [[0.06, 3.2], [0.1, 3.28], [0.07, 3.36], [0.09, 3.42]], 6, g, { cap: false });
    M.lathe(0, 0, [[0.09, 3.42], [0.2, 3.52], [0.24, 3.92]], 6, GLOW, { cap: false, k: 1.2, rot: Math.PI / 6 });
    M.lathe(0, 0, [[0.28, 3.92], [0.27, 3.98], [0.16, 4.12], [0.05, 4.24], [0.05, 4.32], [0, 4.4]], 6, g, { rot: Math.PI / 6 });
    M.fine(() => { M.box(-0.32, 0.32, 3.12, 3.16, -0.025, 0.025, g, { bottom: true }); M.blob(0, 4.42, 0, 0.04, 0.05, g); });
    M.pole(0, 0, 0.16, 3.4);
    return 4.4;
  },
  // an old-town lantern on a cast-iron post (black, or the culture's colour): a simpler base, a four-sided lantern
  lantern(M, o) {
    const g = (o.cols && o.cols.find((c) => c[0] + c[1] + c[2] < 160)) || [30, 32, 34];
    M.lathe(0, 0, [[0.2, M.base], [0.2, 0.15], [0.13, 0.3], [0.1, 0.8], [0.065, 1.0], [0.055, 3.4], [0.09, 3.48]], 5, g, { cap: false });
    M.lathe(0, 0, [[0.06, 3.48], [0.18, 3.6], [0.22, 4.0]], 4, GLOW, { cap: false, k: 1.2, rot: Math.PI / 4 });
    M.lathe(0, 0, [[0.27, 4.0], [0.25, 4.06], [0.06, 4.3], [0, 4.4]], 4, g, { rot: Math.PI / 4 });
    M.pole(0, 0, 0.14, 3.5);
    return 4.4;
  },
  // the US downtown acorn post: a black fluted post, an acorn globe, a cap
  acorn(M, o) {
    const g = (o.cols && o.cols.find((c) => c[0] + c[1] + c[2] < 160)) || [28, 34, 30];
    M.lathe(0, 0, [[0.22, M.base], [0.22, 0.35], [0.12, 0.55], [0.08, 0.8], [0.07, 3.3], [0.12, 3.42]], 6, g, { cap: false });
    M.lathe(0, 0, [[0.12, 3.42], [0.22, 3.6], [0.24, 3.85], [0.17, 4.05], [0.1, 4.12]], 6, GLOW, { cap: false, k: 1.2 });
    M.lathe(0, 0, [[0.12, 4.1], [0.12, 4.16], [0.04, 4.3], [0, 4.36]], 6, g);
    M.pole(0, 0, 0.14, 3.4);
    return 4.4;
  },
  // the American / Canadian cobra head: a tapered grey pole, a curved arm over the road, the elongated head
  cobra(M, o) { return armLamp(M, o, { h: 8.5, col: [146, 150, 154], r0: 0.13, r1: 0.07, lens: GLOW, rise: 0.6, headLen: 0.75 }); },
  // post-Soviet: a concrete pole (slotted square section), a steep arm, the sodium head
  sodium(M, o) {
    const h = 9;
    M.cyl(0, 0, M.base, h, 0.16, 0.1, 4, CONCRETE, { rot: Math.PI / 4 });
    M.fine(() => { for (let y = 1.2; y < h - 1; y += 1.4) M.box(-0.012, 0.012, y, y + 0.7, 0.08, 0.13, K(CONCRETE, 0.55), { top: false }); });
    const reach = Math.min(2.2, Math.max(1.2, o.reach || 1.6));
    tube(M, [0, h - 0.9, 0.08], [0, h - 0.1, reach * 0.55], 0.04, STEEL);
    tube(M, [0, h - 0.1, reach * 0.55], [0, h + 0.05, reach], 0.04, STEEL);
    head(M, 0, h + 0.02, reach + 0.1, 0.7, 0.3, [120, 124, 128], SODIUM);
    M.pole(0, 0, 0.16, 3);
    return h;
  },
  // Japan: a slim white / grey steel pole, a short curved arm, a bell-shaped hood (the shotengai's suzuran lamps:
  // two bells and a little flag bracket)
  jp(M, o) {
    const col = (o.cols && o.cols[1]) || [214, 216, 214], h = 6.2;
    M.lathe(0, 0, [[0.11, M.base], [0.09, 0.3], [0.06, 0.5], [0.05, h]], 5, col, { cap: true });
    const reach = 0.9;
    tube(M, [0, h - 0.4, 0.03], [0, h - 0.05, reach * 0.6], 0.03, col);
    tube(M, [0, h - 0.05, reach * 0.6], [0, h - 0.12, reach], 0.03, col);
    M.lathe(0, reach, [[0.24, h - 0.42], [0.22, h - 0.32], [0.14, h - 0.18], [0.03, h - 0.12]], 6, col, { cap: true });
    M.lathe(0, reach, [[0.2, h - 0.41], [0, h - 0.43]], 6, LED, { cap: false, k: 1.25 });
    M.fine(() => { M.box(-0.17, 0.17, 2.2, 2.6, 0.05, 0.08, [40, 90, 170], {}); M.box(-0.15, 0.15, 2.24, 2.32, 0.081, 0.095, [250, 250, 246], { top: false }); });
    M.pole(0, 0, 0.1, 3);
    return h;
  },
  // South Asia: a steel tube pole with a bracket and a fluorescent tube fitting (a long white tube under a shade)
  tube(M, o) {
    const h = 7.5, col = [150, 154, 150];
    M.lathe(0, 0, [[0.11, M.base], [0.09, 0.4], [0.07, h]], 5, col, { cap: true });
    const reach = 1.3;
    tube(M, [0, h - 0.6, 0.05], [0, h - 0.2, reach], 0.035, col);
    M.box(-0.08, 0.08, h - 0.3, h - 0.22, reach - 0.65, reach + 0.65, [210, 214, 210], { bottom: true });
    tube(M, [0, h - 0.36, reach - 0.58], [0, h - 0.36, reach + 0.58], 0.035, LED, { k: 1.3 });
    M.fine(() => { M.wire([0.05, h - 0.5, 0.05], [1.5, h - 1.2, -2.5], 0.3, 0.012, IRON, 3); });
    M.pole(0, 0, 0.1, 3);
    return h;
  },
  // the Gulf: tall twin-arm poles (heads on both sides)
  twin(M, o) {
    const h = 10, col = [180, 184, 188];
    M.lathe(0, 0, [[0.18, M.base], [0.16, 0.6], [0.09, h]], 6, col, { cap: true });
    for (const s of [1, -1]) { tube(M, [0, h - 0.5, 0], [0, h, s * 1.4], 0.045, col); head(M, 0, h - 0.02, s * 1.55, 0.6, 0.28, col, LED); }
    M.pole(0, 0, 0.18, 3);
    return h;
  },
  // the default: a slim grey pole with an arm and a flat LED head
  modern(M, o) { return armLamp(M, o, { h: 7, col: (o.cols && o.cols[0]) || [120, 124, 128], r0: 0.09, r1: 0.06, lens: LED, rise: 0.25, headLen: 0.55, flat: true }); },
};
function armLamp(M, o, { h, col, r0, r1, lens, rise, headLen, flat = false }) {
  M.lathe(0, 0, [[r0 * 1.5, M.base], [r0 * 1.3, 0.35], [r0, 0.5], [r1, h]], 5, col, { cap: true });
  const reach = Math.min(2.4, Math.max(1.0, o.reach || 1.6));
  tube(M, [0, h - rise - 0.3, 0.04], [0, h, reach * 0.45], 0.045, col);
  tube(M, [0, h, reach * 0.45], [0, h + 0.05, reach], 0.04, col);
  head(M, 0, h + 0.02, reach + headLen * 0.25, headLen, flat ? 0.32 : 0.36, flat ? K(col, 0.9) : [196, 198, 200], lens, { th: flat ? 0.08 : 0.16 });
  M.pole(0, 0, Math.max(0.1, r0), 3);
  return h;
}

// ---- utility poles (street.js) ---------------------------------------------------------------------------------
// kind: 'wood' (creosoted, the Americas, Africa, Australia), 'concrete' (grey round: Japan, Korea, East Asia),
// 'slotted' (rectangular pre-stressed concrete with lightening holes: India, South Asia), 'steel';
// o.jp: Japanese clutter (yellow-and-black sleeve, step bolts, transformer pair, address plates, a cable box);
// o.tr: a transformer can; o.u: the street direction in the local frame (the cross-arm runs along it)
export function utilityPole(M, o) {
  const h = o.h || 8.6, kind = o.kind || 'concrete';
  const col = kind === 'wood' ? [104, 82, 62] : kind === 'steel' ? [150, 154, 158] : [178, 176, 168];
  if (kind === 'slotted') {
    M.box(-0.13, 0.13, M.base, h, -0.08, 0.08, col, { taper: 0.25 });
    M.fine(() => { for (let y = 1.2; y < h - 1.5; y += 1.1) M.box(-0.135, 0.135, y, y + 0.55, -0.03, 0.03, K(col, 0.45), { top: false, skip: 'fb' }); });
  } else M.lathe(0, 0, [[kind === 'wood' ? 0.15 : 0.17, M.base], [kind === 'wood' ? 0.12 : 0.11, h]], kind === 'wood' ? 5 : 6, col, { cap: true });
  // cross-arms along the street (two in Japan and India: power above, telecom below)
  const arms = o.jp || kind === 'slotted' ? [h - 0.3, h - 1.3] : [h - 0.3];
  for (const y of arms) {
    M.box(-0.95, 0.95, y - 0.1, y, -0.05, 0.05, kind === 'wood' ? [92, 72, 54] : [120, 122, 120], { bottom: true });
    M.fine(() => { for (const a of [-0.8, 0, 0.8]) M.lathe(a, 0, [[0.04, y], [0.025, y + 0.12]], 4, kind === 'wood' ? [120, 170, 140] : [236, 236, 230]); });
  }
  if (o.tr) {
    // a transformer can (two side by side in Japan) on a bracket, a cutout fuse
    for (const a of o.jp ? [-0.25, 0.25] : [0]) M.lathe(a, -0.35, [[0.22, h - 2.3], [0.23, h - 1.55], [0.18, h - 1.45], [0.05, h - 1.4]], 6, [140, 144, 142]);
    M.box(-0.4, 0.4, h - 2.38, h - 2.3, -0.4, -0.05, IRON, { bottom: true });
  }
  if (o.jp) {
    // the yellow-and-black sleeve at the foot, step bolts up the pole, address plates, a cable junction box
    // (the sleeve: yellow and black bands as one lathe with alternating band colours)
    const sl = [[0.19, M.base]]; for (let y = 0.3; y <= 1.8; y += 0.3) sl.push([0.19, y]);
    M.lathe(0, 0, sl, 5, [240, 200, 30], { cap: false, cols: sl.map((_, i) => (i % 2 ? [30, 30, 32] : [240, 200, 30])) });
    M.fine(() => {
      for (let y = 2.2; y < h - 2.5; y += 0.9) for (const s of [1, -1]) M.face([[s * 0.12, y + s * 0.2, -0.012], [s * 0.34, y + s * 0.2, -0.012], [s * 0.34, y + s * 0.2 + 0.035, -0.012], [s * 0.12, y + s * 0.2 + 0.035, -0.012]], [0, 0, 1], GREY, null, { dbl: true, ao: false });
      M.box(-0.13, 0.13, 2.6, 3.3, 0.12, 0.15, [40, 90, 170]); M.box(-0.11, 0.11, 2.64, 3.26, 0.151, 0.165, [250, 250, 246], { top: false });
      M.box(-0.12, 0.12, 2.1, 2.45, 0.12, 0.15, [250, 250, 246]);
      M.rbox(-0.18, 0.18, h - 3.4, h - 2.8, -0.3, -0.12, [200, 200, 196], { ch: 0.03 });
    });
  } else if (kind === 'wood') M.fine(() => { M.box(-0.1, 0.1, 2.2, 2.4, 0.12, 0.14, [200, 200, 196]); });
  M.pole(0, 0, 0.15, 2.6);
  return { h, arms };
}

// ---- bus shelters (street.js) -----------------------------------------------------------------------------------
// local: a = along the kerb, c = towards the road. A frame of posts, a curved roof with a fascia band (the culture's
// colour), a glazed back wall (pale, with a darker frame), an advertising light box at one end, a bench, a stop flag
export function busShelter(M, o) {
  const L = 3.0, D = 1.4, h = 2.45, fr = o.frame || [70, 76, 82], band = o.band || [40, 110, 190];
  for (const a of [-L / 2, -L / 6, L / 6, L / 2]) M.box(a - 0.04, a + 0.04, M.base, h, -D / 2 - 0.04, -D / 2 + 0.04, fr, { top: false });
  for (const a of [-L / 2, L / 2]) M.box(a - 0.035, a + 0.035, M.base, h, D / 2 - 0.1, D / 2 - 0.03, fr, { top: false });
  // glazing: the back wall (pale blue-grey, both sides), a band of frit at eye height
  M.face([[L / 2, 0.12, -D / 2], [-L / 2, 0.12, -D / 2], [-L / 2, h - 0.1, -D / 2], [L / 2, h - 0.1, -D / 2]], [0, 0, -1], [176, 196, 206], null, { dbl: true, ao: false, k: 1.05 });
  M.fine(() => M.face([[-L / 2, 1.35, -D / 2 + 0.015], [L / 2, 1.35, -D / 2 + 0.015], [L / 2, 1.45, -D / 2 + 0.015], [-L / 2, 1.45, -D / 2 + 0.015]], [0, 0, 1], [236, 240, 244], null, { ao: false }));
  // the roof: a shallow curved canopy, darker underside, the fascia band
  const segs = 4;
  for (let i = 0; i < segs; i++) {
    const c0 = -D / 2 - 0.15 + (D + 0.4) * i / segs, c1 = -D / 2 - 0.15 + (D + 0.4) * (i + 1) / segs;
    const y = (c) => h + 0.12 * Math.sin(((c + D / 2 + 0.15) / (D + 0.4)) * Math.PI);
    M.face([[-L / 2 - 0.15, y(c1), c1], [L / 2 + 0.15, y(c1), c1], [L / 2 + 0.15, y(c0), c0], [-L / 2 - 0.15, y(c0), c0]], [0, 1, 0], [200, 204, 208], null, { ao: false });
    M.face([[-L / 2 - 0.15, y(c0) - 0.03, c0], [L / 2 + 0.15, y(c0) - 0.03, c0], [L / 2 + 0.15, y(c1) - 0.03, c1], [-L / 2 - 0.15, y(c1) - 0.03, c1]], [0, -1, 0], K(fr, 0.8), null, { ao: false });
  }
  M.box(-L / 2 - 0.15, L / 2 + 0.15, h - 0.12, h + 0.02, D / 2 + 0.17, D / 2 + 0.25, band, { bottom: true });
  // the light box at the road end: white face lit, a coloured poster block
  M.rbox(L / 2 + 0.05, L / 2 + 0.2, 0.15, 2.0, -D / 2, D / 2 - 0.15, fr, { ch: 0.02 });
  M.fine(() => { M.face([[L / 2 + 0.035, 0.3, D / 2 - 0.25], [L / 2 + 0.035, 0.3, -D / 2 + 0.1], [L / 2 + 0.035, 1.85, -D / 2 + 0.1], [L / 2 + 0.035, 1.85, D / 2 - 0.25]], [-1, 0, 0], o.poster || [240, 200, 80], null, { ao: false, k: 1.25 }); M.face([[L / 2 + 0.215, 0.3, -D / 2 + 0.1], [L / 2 + 0.215, 0.3, D / 2 - 0.25], [L / 2 + 0.215, 1.85, D / 2 - 0.25], [L / 2 + 0.215, 1.85, -D / 2 + 0.1]], [1, 0, 0], o.poster2 || [80, 150, 220], null, { ao: false, k: 1.25 }); });
  // the bench: a perforated steel seat on two brackets
  M.box(-L * 0.35, L * 0.35, 0.44, 0.48, -D / 2 + 0.05, -D / 2 + 0.45, [150, 154, 158], { bottom: true });
  for (const a of [-L * 0.3, L * 0.3]) M.box(a - 0.03, a + 0.03, M.base, 0.44, -D / 2 + 0.08, -D / 2 + 0.14, fr, { top: false });
  // the stop flag on its own pole at the kerb end
  M.lathe(-L / 2 - 0.25, D / 2 + 0.1, [[0.04, M.base], [0.04, 2.9]], 4, GREY, { cap: true });
  M.rbox(-L / 2 - 0.21, -L / 2 + 0.21, 2.35, 2.85, D / 2 + 0.08, D / 2 + 0.12, o.flag || band, { ch: 0.02, k: 1.1 });
  M.fine(() => { for (const s of [1, -1]) M.face((s > 0 ? [[-L / 2 - 0.15, 2.45, D / 2 + 0.135], [-L / 2 + 0.15, 2.45, D / 2 + 0.135], [-L / 2 + 0.15, 2.75, D / 2 + 0.135], [-L / 2 - 0.15, 2.75, D / 2 + 0.135]] : [[-L / 2 + 0.15, 2.45, D / 2 + 0.065], [-L / 2 - 0.15, 2.45, D / 2 + 0.065], [-L / 2 - 0.15, 2.75, D / 2 + 0.065], [-L / 2 + 0.15, 2.75, D / 2 + 0.065]]), [0, 0, s], [250, 250, 246], null, { ao: false }); });
  // collision: the back wall, the posts, the roof as a floor
  M.solid(-L / 2, L / 2, 0, h, -D / 2 - 0.05, -D / 2 + 0.05);
  for (const a of [-L / 2, L / 2]) M.pole(a, D / 2 - 0.07, 0.06, h);
  M.solid(-L / 2 - 0.15, L / 2 + 0.15, h - 0.02, h + 0.12, -D / 2 - 0.15, D / 2 + 0.25);
  M.pole(-L / 2 - 0.25, D / 2 + 0.1, 0.06, 2.9);
  void mix; void WHITE; void WOOD; void DARK;
}
