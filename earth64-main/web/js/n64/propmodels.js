// Prop kit models (propkit.js): one parameterised low-poly family per kind of street object, varied by colour,
// size and a shape variant. Built with the mesher of propmesh.js in an item's local frame (a = right, y = up,
// c = forward = the side that faces the street or the open space; metres): bevelled cabinets (M.rbox), smooth
// solids of revolution (M.lathe: pillar boxes, bins, bollards, hydrants, pots, lanterns), cut-out cards for legs,
// wheels, railings and cloth, painted fronts from the two opaque atlases (propatlas.js), baked AO in the vertex
// colours and a contact shadow on the ground (propkit.js). Small details go to the near chunks (M.fine).
// Art pass 2026-11-30: see docs/knowledge/engineering/props.md.
//
//   BUILD[item.fam](M, item)   item = { fam, v (variant), cols: [[r,g,b]...], sz: [w, d, h] (m), seed 0..1, n, len ... }
//   buildSpan(M, span)         strings across a street (bunting, lanterns, festoon lights, laundry, cables ...)
import { makeMesher, K, mix, GREY, DARK, STEEL, WHITE, WOOD, STONE, GOLD, CONCRETE, TERRA, IRON, BRASS, c0, c1, sz, rh, subFrame, strip, fbox, chair, table, parasol, quadruped, bicycle, scooter } from './propmesh.js';
import { EXTRA } from './propmodels2.js';

export { makeMesher };

// a rounded top: a horizontal half cylinder across a (a0..a1), along c (c0..c1), from height y, n segments;
// hk scales its height (1 = a half circle)
export function archTop(M, a0, a1, y, c0_, c1_, col, { n = 4, hk = 1, ends = true, k = 1 } = {}) {
  const r = (a1 - a0) / 2, am = (a0 + a1) / 2;
  const P = (t) => [am - Math.cos(t) * r, y + Math.sin(t) * r * hk];
  for (let i = 0; i < n; i++) {
    const t0 = (i / n) * Math.PI, t1 = ((i + 1) / n) * Math.PI, p = P(t0), q = P(t1);
    const n0 = [-Math.cos(t0), Math.sin(t0), 0], n1 = [-Math.cos(t1), Math.sin(t1), 0];
    M.face([[p[0], p[1], c1_], [q[0], q[1], c1_], [q[0], q[1], c0_], [p[0], p[1], c0_]], [-Math.cos((t0 + t1) / 2), Math.sin((t0 + t1) / 2), 0], col, null, { ao: false, ns: [n0, n1, n1, n0], k });
    if (ends) {
      M.tri([[am, y, c1_], [p[0], p[1], c1_], [q[0], q[1], c1_]], [0, 0, 1], col, { ao: false, k });
      M.tri([[am, y, c0_], [q[0], q[1], c0_], [p[0], p[1], c0_]], [0, 0, -1], col, { ao: false, k: k * 0.9 });
    }
  }
}
// a flat plate on the front (+c face at c), a0..a1, y0..y1 (slots, plates, signs): one quad, slightly proud
// (1.2 cm proud of the face: vertices are rounded to whole units, 1 cm, so anything closer z-fights)
const plate = (M, a0, a1, y0, y1, c, col, reg = null, o = {}) => { c += 0.012; M.face([[a0, y0, c], [a1, y0, c], [a1, y1, c], [a0, y1, c]], [0, 0, 1], col, reg, { ao: false, ...o }); };
// the same on a side (+a face at a)
const plateR = (M, c0_, c1_, y0, y1, a, col, reg = null) => M.face([[a, y0, c1_], [a, y0, c0_], [a, y1, c0_], [a, y1, c1_]], [1, 0, 0], col, reg, { ao: false });

// ---- the builders ----------------------------------------------------------------------------------------------
export const BUILD = {
  postbox(M, it) {
    const body = c0(it, [200, 20, 30]), sec = c1(it, DARK);
    const v = it.v;
    if (v === 'pillar') {
      // a pillar box: a dark plinth, the cylinder, a cap moulding and a domed top; the slot under the cap, a white
      // collection plate below it
      const r = sz(it, 0, 0.4, 0.7, 0.56) / 2, h = sz(it, 2, 1.2, 1.8, 1.55);
      M.lathe(0, 0, [[r * 1.12, M.base], [r * 1.12, 0.1], [r * 1.02, 0.14], [r, 0.2]], 8, sec, { cap: false, rot: Math.PI / 8 });
      M.lathe(0, 0, [[r, 0.2], [r, h - 0.24], [r * 1.15, h - 0.2], [r * 1.15, h - 0.12], [r * 0.98, h - 0.06], [r * 0.55, h + 0.04], [0, h + 0.08]], 8, body, { rot: Math.PI / 8 });
      M.fine(() => {
        plate(M, -r * 0.42, r * 0.42, h - 0.44, h - 0.36, r * 1.0, IRON);
        plate(M, -r * 0.34, r * 0.34, h - 0.8, h - 0.56, r * 1.0, WHITE);
        plate(M, -r * 0.28, r * 0.28, h - 0.74, h - 0.7, r * 1.003, [60, 60, 60]);
      });
      M.pole(0, 0, r, h);
      M.shadow(-r * 1.3, r * 1.3, -r * 1.3, r * 1.3);
    } else if (v === 'wall') {
      // a wall box: a rounded-top cabinet on the facade, slot under a little hood, a plate
      const w = sz(it, 0, 0.3, 0.6, 0.42), d = sz(it, 1, 0.15, 0.4, 0.22), h = sz(it, 2, 0.35, 0.8, 0.55), y0 = 0.95;
      M.rbox(-w / 2, w / 2, y0, y0 + h - w * 0.25, 0, d, body, { ch: 0.03, top: false });
      archTop(M, -w / 2, w / 2, y0 + h - w * 0.25, 0, d, body, { hk: 0.5 });
      M.box(-w / 2, w / 2, y0 - 0.03, y0, 0, d + 0.01, K(body, 0.7), { bottom: true });
      M.fine(() => {
        M.box(-w * 0.34, w * 0.34, y0 + h * 0.66, y0 + h * 0.7, d, d + 0.04, K(body, 0.9), { bottom: true });
        plate(M, -w * 0.3, w * 0.3, y0 + h * 0.6, y0 + h * 0.66, d + 0.003, IRON);
        if (it.cols[2]) plate(M, -w * 0.25, w * 0.25, y0 + h * 0.2, y0 + h * 0.38, d + 0.003, it.cols[2]);
      });
      M.shadow(null);
    } else if (v === 'usbox') {
      // the US collection box: four legs, the blue body, a domed top, the pull-down chute
      const w = 0.52, d = 0.5, h = 1.15;
      for (const s of [-1, 1]) for (const c of [-1, 1]) M.box(s * w / 2 - 0.05, s * w / 2, M.base, 0.22, c * d / 2 - 0.05 * (c > 0 ? 1 : 0), c * d / 2 + 0.05 * (c < 0 ? 1 : 0), DARK, { top: false });
      M.rbox(-w / 2, w / 2, 0.22, h - w / 2, -d / 2, d / 2, body, { ch: 0.03, top: false });
      archTop(M, -w / 2, w / 2, h - w / 2, -d / 2, d / 2, body, { n: 5, hk: 0.75 });
      M.fine(() => {
        M.box(-w * 0.36, w * 0.36, h - 0.42, h - 0.3, d / 2, d / 2 + 0.06, K(body, 1.08), { taper: 0.1 });
        plate(M, -w * 0.3, w * 0.3, h - 0.4, h - 0.35, d / 2 + 0.061, IRON);
        plate(M, -w * 0.2, w * 0.2, 0.5, 0.62, d / 2 + 0.002, [230, 230, 224]);
      });
      M.solid(-w / 2, w / 2, 0, h, -d / 2, d / 2);
    } else if (v === 'rural') {
      // US kerbside mailbox: a tunnel-top box on a wooden post, the door to the road, the red flag up
      M.cbox(0, -0.1, 0.05, 0.05, M.base, 1.0, WOOD, { top: false });
      M.box(-0.15, 0.15, 0.96, 1.0, -0.35, 0.14, K(WOOD, 0.85));
      M.box(-0.12, 0.12, 1.0, 1.1, -0.36, 0.18, body, { top: false, bottom: true });
      archTop(M, -0.12, 0.12, 1.1, -0.36, 0.18, body, { n: 4 });
      M.fine(() => { M.box(0.12, 0.135, 1.08, 1.3, -0.25, -0.2, [210, 30, 30]); M.box(0.12, 0.135, 1.24, 1.3, -0.25, -0.12, [210, 30, 30]); });
      M.shadow(-0.15, 0.15, -0.2, 0.05);
    } else {
      // on a post / pedestal (Japan, Germany, France ...): a cabinet with a rounded top on a short stand
      const w = sz(it, 0, 0.3, 0.9, 0.46), d = sz(it, 1, 0.2, 0.6, 0.36), h = sz(it, 2, 0.4, 1.5, 0.62);
      const ped = v === 'pedestal', y0 = ped ? 0.55 : Math.max(0.6, 1.25 - h);
      if (ped) { M.rbox(-w * 0.32, w * 0.32, M.base, y0, -d * 0.32, d * 0.32, K(body, 0.85), { ch: 0.03, top: false }); M.rbox(-w * 0.42, w * 0.42, M.base, 0.06, -d * 0.42, d * 0.42, K(body, 0.7), { ch: 0.03 }); }
      else { M.lathe(0, 0, [[0.06, M.base], [0.06, y0]], 6, sec, { cap: false }); M.lathe(0, 0, [[0.14, M.base], [0.1, 0.05], [0.06, 0.08]], 6, sec, { cap: false }); }
      const yt = y0 + h - w * 0.3;
      M.rbox(-w / 2, w / 2, y0, yt, -d / 2, d / 2, body, { ch: 0.035, top: false });
      M.box(-w / 2, w / 2, y0 - 0.02, y0, -d / 2, d / 2, K(body, 0.75), { bottom: true, top: false });
      archTop(M, -w / 2, w / 2, yt, -d / 2, d / 2, body, { hk: 0.6 });
      M.fine(() => {
        M.box(-w * 0.36, w * 0.36, y0 + h * 0.66, y0 + h * 0.7, d / 2, d / 2 + 0.04, K(body, 0.85), { bottom: true });
        plate(M, -w * 0.3, w * 0.3, y0 + h * 0.6, y0 + h * 0.66, d / 2 + 0.003, IRON);
        plate(M, -w * 0.26, w * 0.26, y0 + h * 0.18, y0 + h * 0.42, d / 2 + 0.003, [240, 240, 232]);
      });
      M.pole(0, 0, 0.12, y0 + h);
      M.shadow(-w * 0.7, w * 0.7, -d * 0.8, d * 0.8);
    }
  },
  phonebox(M, it) {
    const body = c0(it, [200, 20, 30]);
    if (it.v === 'hood') {
      // a phone hood on a post (the Brazilian orelhão, payphone shells): a rounded shell open to the front
      M.lathe(0, -0.22, [[0.05, M.base], [0.05, 2.1]], 6, GREY, { cap: false });
      M.lathe(0, 0, [[0.4, 1.18], [0.46, 1.5], [0.47, 1.85], [0.38, 2.12], [0.18, 2.26], [0, 2.3]], 7, body, { rot: Math.PI / 2 + Math.PI / 7 });
      M.face([[-0.32, 1.22, 0.36], [0.32, 1.22, 0.36], [0.32, 1.9, 0.42], [-0.32, 1.9, 0.42]], [0, 0, 1], K(body, 0.35), null, { ao: false });
      M.fine(() => { M.box(-0.1, 0.1, 1.35, 1.65, 0.3, 0.4, [70, 72, 76]); M.box(-0.04, 0.04, 1.4, 1.6, 0.4, 0.44, IRON); });
      M.pole(0, -0.22, 0.07, 2.0);
      M.shadow(-0.5, 0.5, -0.5, 0.5);
      return;
    }
    const w = sz(it, 0, 0.8, 1.2, 0.92), h = sz(it, 2, 2.2, 2.7, 2.5);
    if (it.v !== 'k6') {
      // a glass booth: a frame (corner posts, sill, roof), glazed walls you see through, the phone on the back wall
      const fr = it.cols.length ? body : [140, 168, 150], hw = w / 2;
      M.rbox(-hw - 0.03, hw + 0.03, M.base, 0.1, -hw - 0.03, hw + 0.03, K(fr, 0.8), { ch: 0.02 });
      for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) M.box(a * hw - 0.035, a * hw + 0.035, 0.1, h - 0.22, c * hw - 0.035, c * hw + 0.035, fr, { top: false });
      M.rbox(-hw - 0.06, hw + 0.06, h - 0.22, h - 0.06, -hw - 0.06, hw + 0.06, fr, { ch: 0.03, top: false });
      M.rbox(-hw - 0.02, hw + 0.02, h - 0.06, h, -hw - 0.02, hw + 0.02, K(fr, 0.85), { ch: 0.03 });
      M.face([[-hw - 0.06, h - 0.22, hw + 0.06], [hw + 0.06, h - 0.22, hw + 0.06], [hw + 0.06, h - 0.22, -hw - 0.06], [-hw - 0.06, h - 0.22, -hw - 0.06]].reverse(), [0, -1, 0], K(fr, 0.6), null, { ao: false });
      for (const [da, dc, ca, cc] of [[1, 0, 0, hw], [1, 0, 0, -hw], [0, 1, hw, 0], [0, 1, -hw, 0]]) M.card(ca, cc, 0.1, h - 0.22, hw - 0.03, da, dc, fr, cc > 0 ? 'glass2' : 'glass');
      M.box(-0.17, 0.17, 1.05, 1.6, -hw + 0.04, -hw + 0.2, it.cols[1] || [70, 150, 90]);
      // the lit sign band under the roof on every side (white, a coloured stripe: Japan's grey-green booths), a door
      // handle, the handset on the phone
      M.box(-hw - 0.05, hw + 0.05, h - 0.34, h - 0.22, -hw - 0.05, hw + 0.05, [246, 248, 244], { top: false, k: 1.15 });
      M.fine(() => { M.box(-hw - 0.055, hw + 0.055, h - 0.31, h - 0.27, -hw - 0.055, hw + 0.055, it.cols[1] || [70, 150, 90], { top: false }); M.box(hw - 0.12, hw - 0.08, 0.95, 1.25, hw, hw + 0.04, STEEL); M.box(-0.12, 0.12, 1.44, 1.5, -hw + 0.2, -hw + 0.26, [30, 30, 32]); });
      M.fine(() => { M.box(-0.14, 0.14, 1.42, 1.52, -hw + 0.2, -hw + 0.26, [40, 40, 42]); M.box(-hw + 0.06, hw - 0.06, 0.9, 0.94, -hw + 0.04, -hw + 0.36, [120, 120, 116], { bottom: true }); });
      M.solid(-hw, hw, 0, h, -hw, hw);
      M.shadow(-hw - 0.2, hw + 0.2, -hw - 0.2, hw + 0.2);
      return;
    }
    // the K6: a plinth, the red cabinet with glazing-bar panes on three sides, a white lit sign band under the
    // crowned cornice on each side, a segmental dome
    const hw = w / 2;
    M.rbox(-hw - 0.05, hw + 0.05, M.base, 0.12, -hw - 0.05, hw + 0.05, K(body, 0.85), { ch: 0.02 });
    for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) M.box(a * hw - 0.06, a * hw + 0.06, 0.12, h - 0.42, c * hw - 0.06, c * hw + 0.06, body, { top: false });
    M.box(-hw + 0.06, hw - 0.06, 0.12, h - 0.42, -hw + 0.02, hw - 0.02, [255, 255, 255], { top: false, uv: { f: 'panes', l: 'panes', r: 'panes' }, cols: { f: body, l: body, r: body, b: body } });
    M.box(-hw - 0.03, hw + 0.03, h - 0.42, h - 0.22, -hw - 0.03, hw + 0.03, body, { top: false });
    // (the sign band on all four sides as a slightly bigger white box segment)
    M.box(-hw * 0.78, hw * 0.78, h - 0.39, h - 0.27, -hw - 0.035, hw + 0.035, [250, 248, 236], { top: false, skip: 'lr', k: 1.15 });
    M.box(-hw - 0.035, hw + 0.035, h - 0.39, h - 0.27, -hw * 0.78, hw * 0.78, [250, 248, 236], { top: false, skip: 'fb', k: 1.15 });
    M.rbox(-hw - 0.06, hw + 0.06, h - 0.22, h - 0.12, -hw - 0.06, hw + 0.06, body, { ch: 0.03, top: false });
    // the dome: two crossed arches
    archTop(M, -hw - 0.04, hw + 0.04, h - 0.12, -hw - 0.04, hw + 0.04, body, { n: 4, hk: 0.35, ends: false });
    M.fine(() => { for (const s of [-1, 1]) M.tri([[-hw, h - 0.12, s * (hw + 0.04)], [hw, h - 0.12, s * (hw + 0.04)], [0, h + 0.05, s * (hw + 0.04)]], [0, 0, s], body); M.blob(0, h - 0.12 + hw * 0.35, 0, 0.05, 0.05, body); });
    M.solid(-hw, hw, 0, h, -hw, hw);
    M.shadow(-hw - 0.2, hw + 0.2, -hw - 0.2, hw + 0.2);
  },
  flagpole(M, it) {
    const h = it.v === 'bracket' ? 0 : sz(it, 2, 4, 10, 6.5);
    const fw = it.v === 'bracket' ? 1.1 : Math.min(1.8, 0.24 * h), fh = fw * 0.66;
    const wind = it.wind || [1, 0];
    M.shadow(null);
    if (it.v === 'bracket') {
      // a pole slanting up and out of the facade, the flag (2:3) flying from its tip along the wall
      const y0 = it.y0 || 3.1, tip = [0.45, y0 + 1.0, 1.25];
      const P0 = [0, y0, 0.02], P1 = tip;
      const side = (o) => M.face([[P0[0] + o[0], P0[1] + o[1], P0[2]], [P1[0] + o[0], P1[1] + o[1], P1[2]], [P1[0] - o[0], P1[1] - o[1], P1[2]], [P0[0] - o[0], P0[1] - o[1], P0[2]]], [o[1], o[0], 0.3], [214, 214, 210], null, { dbl: true, ao: false });
      side([0.025, 0]); side([0, 0.025]);
      M.box(-0.06, 0.06, y0 - 0.08, y0 + 0.08, 0, 0.05, [200, 200, 196]);
      M.blob(P1[0], P1[1] + 0.03, P1[2], 0.04, 0.04, GOLD);
      const fw2 = 1.05, fh2 = 0.7, R = M.rect('flag');
      const cols = [0, 0.33, 0.66, 1].map((t) => [P1[0] + fw2 * t, P1[2] + Math.sin(t * Math.PI * 1.5) * 0.07]);
      for (let k = 0; k < 3; k++) {
        const p = cols[k], q = cols[k + 1], sa = R[0] + (R[2] - R[0]) * k / 3, sb = R[0] + (R[2] - R[0]) * (k + 1) / 3, sh = k === 1 ? 0.88 : 1;
        M.face([[p[0], P1[1] - 0.04 - fh2, p[1]], [q[0], P1[1] - 0.04 - fh2 - 0.03 * k, q[1]], [q[0], P1[1] - 0.04, q[1]], [p[0], P1[1] - 0.04, p[1]]], [0, 0, 1], K(WHITE, sh), 'flag', { alpha: true, ao: false, uv: [[sa, R[3]], [sb, R[3]], [sb, R[1]], [sa, R[1]]] });
      }
      return;
    }
    M.lathe(0, 0, [[0.16, M.base], [0.16, 0.12], [0.11, 0.3], [0.06, 0.34]], 6, CONCRETE, { cap: true });
    M.lathe(0, 0, [[0.045, 0.3], [0.03, h]], 5, [226, 226, 222], { cap: false });
    M.blob(0, h + 0.04, 0, 0.06, 0.06, GOLD);
    // the flag: four columns of vertices with a wave, downwind; the folds shaded
    const [wx, wz] = wind;
    const pts = [0, 0.33, 0.66, 1].map((t) => { const off = Math.sin(t * Math.PI * 1.6) * 0.12 * fw; return [wx * fw * t - wz * off, wz * fw * t + wx * off]; });
    const [s0, t0, s1, t1] = M.rect('flag');
    for (let i = 0; i < 3; i++) {
      const p = pts[i], q = pts[i + 1], sa = s0 + (s1 - s0) * (i / 3), sb = s0 + (s1 - s0) * ((i + 1) / 3);
      const n = [-(q[1] - p[1]), 0, q[0] - p[0]];
      M.face([[p[0], h - 0.1 - fh, p[1]], [q[0], h - 0.1 - fh - 0.04 * i, q[1]], [q[0], h - 0.1, q[1]], [p[0], h - 0.1, p[1]]], n, K(WHITE, i === 1 ? 0.86 : 1), 'flag', { alpha: true, ao: false, uv: [[sa, t1], [sb, t1], [sb, t0], [sa, t0]] });
    }
    M.pole(0, 0, 0.12, h);
    M.shadow(-0.25, 0.25, -0.25, 0.25);
  },
  kiosk(M, it) {
    const body = c0(it, [60, 110, 80]), trim = c1(it, WHITE), v = it.v;
    if (v === 'hex') {
      // the Paris newspaper kiosk: a hexagonal green cabinet, the press display all round under a deep cornice,
      // a scalloped roof rising to a lantern and a finial
      const r = sz(it, 0, 1.6, 3.0, 2.2) / 2, h = sz(it, 2, 2.4, 3.6, 3.0) - 0.8;
      const ro = Math.PI / 6, light = K(body, 1.25);
      M.lathe(0, 0, [[r * 1.04, M.base], [r * 1.04, 0.12], [r, 0.16], [r, 1.0], [r * 1.05, 1.02], [r * 1.05, 1.1]], 6, body, { cap: false, rot: ro });
      // the press display: a cream board on each face with magazines and newspapers as quads (a cover colour, a
      // white masthead band): crisp at any distance, where a texture of covers blurred into blocks
      M.cyl(0, 0, 1.1, h - 0.25, r * 0.98, r * 0.98, 6, [232, 226, 206], { top: false, rot: ro });
      const MAG = [[200, 50, 50], [40, 90, 170], [230, 190, 50], [240, 240, 236], [60, 140, 90], [220, 110, 60], [150, 60, 130], [30, 30, 34]];
      M.fine(() => {
        for (let f = 0; f < 6; f++) {
          const a0 = ro + f * Math.PI / 3, a1 = a0 + Math.PI / 3, am = (a0 + a1) / 2, rr = r * 0.98 * Math.cos(Math.PI / 6) + 0.014;
          const nx = Math.cos(am), nz = Math.sin(am), tx = -nz, tz = nx, half = r * 0.98 * Math.sin(Math.PI / 6);
          const rows = [[1.2, 1.55], [1.62, 1.97]].filter(([, y1]) => y1 < h - 0.3);
          rows.forEach(([y0, y1], ri) => [-0.5, 0.02].forEach((u0, ci) => {
            const P = (u, y, o = 0) => [nx * (rr + o) + tx * half * u, y, nz * (rr + o) + tz * half * u];
            const col = MAG[(f * 3 + ri * 5 + ci * 2) % MAG.length], ua = u0 + 0.06, ub = u0 + 0.44;
            M.face([P(ua, y0), P(ub, y0), P(ub, y1), P(ua, y1)].reverse(), [nx, 0, nz], col, null, { ao: false });
            M.face([P(ua, y1 - 0.09, 0.012), P(ub, y1 - 0.09, 0.012), P(ub, y1 - 0.02, 0.012), P(ua, y1 - 0.02, 0.012)].reverse(), [nx, 0, nz], [248, 246, 238], null, { ao: false });
          }));
        }
      });
      M.lathe(0, 0, [[r, h - 0.25], [r, h], [r * 1.3, h + 0.08], [r * 1.3, h + 0.16]], 6, body, { cap: false, rot: ro });
      M.cyl(0, 0, h + 0.16, h + 0.55, r * 1.26, r * 0.5, 6, body, { top: false, rot: ro, segCols: [body, light] });
      M.lathe(0, 0, [[r * 0.5, h + 0.55], [r * 0.34, h + 0.7], [r * 0.22, h + 0.92], [0.04, h + 1.05]], 6, body, { rot: ro });
      M.blob(0, h + 1.1, 0, 0.08, 0.1, GOLD);
      M.fine(() => M.cyl(0, 0, h - 0.24, h - 0.02, r * 1.01, r * 1.01, 6, [250, 246, 220], { top: false, rot: ro, k: 1.1 }));
      M.solid(-r * 0.86, r * 0.86, 0, h + 0.15, -r * 0.86, r * 0.86);
      M.shadow(-r * 1.3, r * 1.3, -r * 1.3, r * 1.3);
      return;
    }
    const big = v === 'container' ? [6.0, 2.4, 2.6] : v === 'pavilion' ? [3.2, 2.4, 2.8] : v === 'booth' ? [1.3, 1.3, 2.3] : v === 'shack' ? [2.8, 2.4, 2.6] : v === 'money' ? [1.6, 1.3, 2.3] : [2.2, 1.6, 2.5];
    const w = sz(it, 0, big[0] * 0.6, big[0] * 1.3, big[0]), d = sz(it, 1, big[1] * 0.6, big[1] * 1.3, big[1]), h = sz(it, 2, 2.1, 3.2, big[2]);
    M.shadow(-w / 2 - 0.25, w / 2 + 0.25, -d / 2 - 0.25, d / 2 + 0.45);
    if (v === 'container') {
      // a shipping container shop: corrugated sides, the open front with shelves of goods, a counter, a painted
      // band with the trader's colour
      M.box(-w / 2, w / 2, M.base, h, -d / 2, d / 2, body, { uv: { b: 'corrugated', l: 'corrugated', r: 'corrugated' }, skip: 'f' });
      M.box(-w / 2 + 0.1, w / 2 - 0.1, M.base, h - 0.1, d / 2 - 0.14, d / 2 - 0.12, [255, 255, 255], { top: false, uv: { f: 'kioskwin' }, skip: 'blr' });
      M.box(-w / 2, w / 2, h - 0.12, h, d / 2 - 0.1, d / 2, body, { top: false });
      M.box(-w / 2, -w / 2 + 0.1, M.base, h, d / 2 - 0.1, d / 2, body); M.box(w / 2 - 0.1, w / 2, M.base, h, d / 2 - 0.1, d / 2, body);
      M.box(-w / 2 + 0.1, w / 2 - 0.1, M.base, 0.95, d / 2 - 0.1, d / 2 + 0.3, trim, { uv: { f: 'wood' }, cols: { f: K(trim, 0.95) } });
      M.fine(() => M.box(-w / 2 + 0.2, w / 2 - 0.2, h - 0.55, h - 0.15, d / 2 - 0.01, d / 2 + 0.01, it.cols[2] || mix(body, WHITE, 0.6), { top: false, skip: 'b' }));
      M.solid(-w / 2, w / 2, 0, h, -d / 2, d / 2 + 0.3);
      return;
    }
    if (v === 'pavilion') {
      // the post-Soviet street pavilion: a steel frame, glazing all round with the goods stacked behind it,
      // a coloured sign band, a flat roof with a lip
      M.rbox(-w / 2, w / 2, M.base, 0.75, -d / 2, d / 2, K(body, 0.9), { ch: 0.04, top: false });
      M.box(-w / 2 + 0.03, w / 2 - 0.03, 0.75, h - 0.45, -d / 2 + 0.03, d / 2 - 0.03, [255, 255, 255], { top: false, uv: { f: 'kioskwin', l: 'kioskwin', r: 'kioskwin', b: 'panes' }, cols: { b: body } });
      for (const a of [-w / 2, -w / 6, w / 6, w / 2]) M.box(a - 0.035, a + 0.035, 0.75, h - 0.45, d / 2 - 0.04, d / 2 + 0.01, trim, { top: false });
      M.box(-w / 2 - 0.02, w / 2 + 0.02, h - 0.45, h - 0.08, -d / 2 - 0.02, d / 2 + 0.02, it.cols[2] || body, { top: false, k: 1.1 });
      M.box(-w / 2 - 0.12, w / 2 + 0.12, h - 0.08, h + 0.04, -d / 2 - 0.12, d / 2 + 0.12, trim, { bottom: true });
      M.fine(() => { M.box(-0.3, 0.3, 0.95, 1.25, d / 2 - 0.02, d / 2 + 0.02, [70, 72, 76], { top: false }); M.box(-0.4, 0.4, 0.92, 0.96, d / 2, d / 2 + 0.2, STEEL, { bottom: true }); });
      M.solid(-w / 2, w / 2, 0, h + 0.04, -d / 2, d / 2);
      return;
    }
    const glass = v === 'booth';
    M.rbox(-w / 2, w / 2, M.base, 0.95, -d / 2, d / 2, body, { ch: 0.04, top: false });
    if (v === 'shack') { for (const s of ['l', 'r']) M.box(s === 'l' ? -w / 2 : w / 2 - 0.001, s === 'l' ? -w / 2 + 0.001 : w / 2, M.base, h - 0.3, -d / 2, d / 2, [255, 255, 255], { top: false, uv: { [s]: 'wood' }, skip: s === 'l' ? 'fbr' : 'fbl', cols: { [s]: body } }); }
    // the upper part: glass all round (booths) or a serving hatch with goods at the front
    // (glazing: the panes texture in a pale tint -- tinted in the body colour it read as a grid of coloured blobs)
    const gl = mix(body, [236, 240, 244], 0.75);
    M.box(-w / 2, w / 2, 0.95, h - 0.3, -d / 2, d / 2, body, { top: false, uv: glass ? { f: 'panes', b: 'panes', l: 'panes', r: 'panes' } : { f: v === 'money' ? 'panes' : 'kioskwin' }, cols: glass ? { f: gl, b: gl, l: gl, r: gl } : { f: v === 'money' ? gl : [255, 255, 255] } });
    if (glass) for (const [a0, a1, c0_, c1_] of [[-w / 2 - 0.02, -w / 2 + 0.04, -d / 2 - 0.02, -d / 2 + 0.04], [w / 2 - 0.04, w / 2 + 0.02, -d / 2 - 0.02, -d / 2 + 0.04], [w / 2 - 0.04, w / 2 + 0.02, d / 2 - 0.04, d / 2 + 0.02], [-w / 2 - 0.02, -w / 2 + 0.04, d / 2 - 0.04, d / 2 + 0.02]]) M.box(a0, a1, 0.95, h - 0.3, c0_, c1_, body, { top: false });
    M.box(-w / 2 - 0.02, w / 2 + 0.02, 0.9, 0.98, d / 2, d / 2 + 0.25, trim, { bottom: true });
    M.box(-w / 2, w / 2, h - 0.3, h, -d / 2, d / 2, it.cols[2] || trim, { top: false, k: 1.08 });
    // roof: an overhanging slab (tin, sloped to the back on shacks); a tin awning prop on shacks
    const ov = v === 'booth' ? 0.12 : 0.35;
    if (v === 'shack') {
      M.face([[-w / 2 - ov, h + 0.1, d / 2 + ov], [w / 2 + ov, h + 0.1, d / 2 + ov], [w / 2 + ov, h + 0.32, -d / 2 - 0.15], [-w / 2 - ov, h + 0.32, -d / 2 - 0.15]], [0, 0.9, 0.4], [255, 255, 255], 'corrugated', { dbl: true, ao: false, uv: null });
      M.box(-w / 2, w / 2, h, h + 0.12, -d / 2, d / 2, K(body, 0.8), { top: false });
    } else M.rbox(-w / 2 - ov, w / 2 + ov, h, h + 0.12, -d / 2 - ov * 0.5, d / 2 + ov, trim, { ch: 0.06 });
    M.solid(-w / 2, w / 2, 0, h + 0.12, -d / 2, d / 2);
  },
  bench(M, it) {
    const v = it.v, col = c0(it, WOOD), iron = c1(it, IRON);
    const L = sz(it, 0, 1.2, 2.4, 1.8) / 2;
    M.shadow(-L - 0.1, L + 0.1, -0.35, 0.35);
    if (v === 'concrete') {
      // a cast-concrete bench: two legs, a thick slab with chamfered edges (or a wooden seat on concrete)
      for (const a of [-L * 0.72, L * 0.72]) M.rbox(a - 0.12, a + 0.12, M.base, 0.36, -0.2, 0.2, CONCRETE, { ch: 0.02, top: false });
      M.rbox(-L, L, 0.36, 0.46, -0.25, 0.25, it.cols[0] ? col : K(CONCRETE, 1.05), { ch: 0.03 });
      M.solid(-L, L, 0, 0.46, -0.25, 0.25);
      return;
    }
    if (v === 'platform') {
      // a tapchan: a raised wooden platform with a low rail and a carpet, a low table on it
      M.box(-1.1, 1.1, M.base, 0.45, -1.1, 1.1, WOOD, { top: false, uv: { f: 'wood', b: 'wood', l: 'wood', r: 'wood' }, cols: { f: K(WOOD, 1.2), b: K(WOOD, 1.2), l: K(WOOD, 1.2), r: K(WOOD, 1.2) } });
      M.box(-1.08, 1.08, 0.45, 0.48, -1.08, 1.08, [255, 255, 255], { uv: { t: 'kilim' }, top: true });
      for (const [a0, a1, c0_, c1_] of [[-1.1, 1.1, -1.1, -1.04], [-1.1, -1.04, -1.1, 1.1], [1.04, 1.1, -1.1, 1.1]]) M.box(a0, a1, 0.48, 0.85, c0_, c1_, K(WOOD, 0.9));
      M.fine(() => M.box(-0.35, 0.35, 0.48, 0.66, -0.25, 0.25, K(WOOD, 0.8)));
      M.solid(-1.1, 1.1, 0, 0.48, -1.1, 1.1);
      M.shadow(-1.3, 1.3, -1.3, 1.3);
      return;
    }
    if (v === 'charpai') {
      // a charpai: turned legs, a wooden frame, the woven rope bed
      for (const a of [-0.85, 0.85]) for (const c of [-0.4, 0.4]) M.lathe(a, c, [[0.04, M.base], [0.05, 0.2], [0.035, 0.32], [0.045, 0.44]], 4, WOOD, { cap: false });
      M.box(-0.95, 0.95, 0.38, 0.45, -0.45, 0.45, K(WOOD, 0.9), { bottom: true, top: false });
      M.box(-0.9, 0.9, 0.44, 0.45, -0.4, 0.4, [226, 204, 160], { uv: { t: 'mesh' } });
      M.shadow(-1.05, 1.05, -0.55, 0.55);
      return;
    }
    // cast-iron ends (an S profile: a seat support, an arm, the back post) and slats
    for (const a of [-L * 0.82, L * 0.82]) {
      M.box(a - 0.035, a + 0.035, M.base, 0.42, 0.08, 0.16, iron, { top: false });
      M.box(a - 0.035, a + 0.035, M.base, 0.42, -0.2, -0.12, iron, { top: false });
      M.box(a - 0.035, a + 0.035, 0.38, 0.42, -0.22, 0.2, iron);
      if (v !== 'plain') { M.box(a - 0.03, a + 0.03, 0.42, 0.85, -0.25, -0.19, iron, { top: true, taper: 0 }); M.fine(() => M.box(a - 0.03, a + 0.03, 0.6, 0.64, -0.2, 0.18, iron)); }
    }
    for (let k = 0; k < 3; k++) { const c = -0.21 + k * 0.145; M.box(-L, L, 0.42, 0.46, c, c + 0.12, k % 2 ? col : K(col, 0.95), { bottom: k === 2 }); }
    if (v !== 'plain') for (let k = 0; k < 2; k++) { const y = 0.54 + k * 0.17; M.box(-L, L, y, y + 0.11, -0.26 + k * 0.02, -0.23 + k * 0.02, k % 2 ? K(col, 0.96) : col, { bottom: true }); }
    M.solid(-L, L, 0, 0.46, -0.22, 0.22);
  },
  bin(M, it) {
    const col = c0(it, [60, 70, 66]), lid = c1(it, K(col, 0.7));
    const v = it.v;
    if (v === 'wheelie') {
      // a row of wheelie bins: tapered bodies, overhanging lids with a handle, the wheels at the back
      const n = 1 + Math.floor(it.seed * 3);
      for (let i = 0; i < n; i++) {
        const a = (i - (n - 1) / 2) * 0.68, cc = it.cols[i % it.cols.length] || col;
        M.rbox(a - 0.28, a + 0.28, M.base, 0.98, -0.32, 0.34, i === 0 ? col : K(col, 0.9), { ch: 0.04, top: false });
        M.rbox(a - 0.31, a + 0.31, 0.98, 1.05, -0.38, 0.37, cc, { ch: 0.04 });
        M.fine(() => { M.box(a - 0.22, a + 0.22, 0.96, 1.0, -0.42, -0.38, K(cc, 0.8)); for (const s of [-1, 1]) M.cyl(a + s * 0.24, -0.34, M.base, 0.16, 0.08, 0.08, 6, IRON, { top: false }); });
      }
      M.shadow(-(n * 0.68) / 2, (n * 0.68) / 2, -0.45, 0.45);
      return;
    }
    if (v === 'hoop') {
      // the Paris "Vigipirate" bin: a green hoop on a post holding a clear bag, a lid ring
      M.lathe(0, 0, [[0.045, M.base], [0.045, 1.0]], 5, col, { cap: true });
      M.lathe(0, 0.22, [[0.12, 0.38], [0.2, 0.45], [0.22, 0.6], [0.22, 0.84]], 7, [200, 214, 206], { cap: false });
      M.lathe(0, 0.22, [[0.235, 0.82], [0.235, 0.88]], 7, col, { cap: false });
      M.fine(() => M.lathe(0, 0.22, [[0.235, 0.88], [0.2, 0.9]], 7, K(col, 0.8), { cap: true }));
      M.shadow(-0.3, 0.3, -0.15, 0.5);
      return;
    }
    if (v === 'post') {
      // a bin on a post (Germany, the Netherlands): a half-round cabinet, an ashtray lid, the post
      M.lathe(0, 0, [[0.04, M.base], [0.04, 1.0]], 5, DARK, { cap: true });
      M.rbox(-0.22, 0.22, 0.42, 0.95, 0.05, 0.4, col, { ch: 0.1, top: false });
      M.rbox(-0.23, 0.23, 0.95, 1.0, 0.04, 0.41, lid, { ch: 0.1 });
      M.fine(() => plate(M, -0.12, 0.12, 0.82, 0.88, 0.401, IRON));
      M.shadow(-0.3, 0.3, -0.1, 0.5);
      return;
    }
    // a round street bin: a plinth, the barrel with a band, a domed lid with the throw opening
    M.lathe(0, 0, [[0.26, M.base], [0.27, 0.06], [0.25, 0.1], [0.26, 0.6], [0.28, 0.64], [0.28, 0.7], [0.26, 0.82]], 7, col, { cap: false });
    M.lathe(0, 0, [[0.3, 0.82], [0.3, 0.86], [0.24, 0.94], [0.06, 0.98], [0, 0.99]], 7, lid);
    M.fine(() => M.face([[-0.14, 0.86, 0.29], [0.14, 0.86, 0.29], [0.12, 0.92, 0.24], [-0.12, 0.92, 0.24]], [0, 0.6, 1], IRON, null, { ao: false }));
    M.shadow(-0.35, 0.35, -0.35, 0.35);
  },
  recycling(M, it) {
    const n = 2 + Math.floor(it.seed * 2);
    const igloo = it.v === 'igloo';
    for (let i = 0; i < n; i++) {
      const a = (i - (n - 1) / 2) * (igloo ? 1.6 : 1.7), col = it.cols[i % it.cols.length] || [[60, 120, 70], [70, 90, 150], [220, 200, 60]][i % 3];
      if (igloo) {
        // a bottle bank bell: a dome with a lifting ring and a round chute
        M.lathe(a, 0, [[0.72, M.base], [0.72, 0.15], [0.7, 0.85], [0.6, 1.2], [0.38, 1.45], [0.1, 1.55], [0, 1.56]], 8, col, { rot: Math.PI / 8 });
        M.fine(() => { M.lathe(a, 0, [[0.06, 1.55], [0.06, 1.72]], 4, IRON); M.disc([a, 1.0, 0.71], [0.12, 0, 0], [0, 0.12, 0], 6, [0, 0, 1], IRON); });
      } else {
        M.rbox(a - 0.75, a + 0.75, M.base, 1.4, -0.65, 0.65, col, { ch: 0.08, top: false });
        archTop(M, a - 0.75, a + 0.75, 1.4, -0.65, 0.65, col, { hk: 0.2, n: 3 });
        M.fine(() => { M.box(a - 0.25, a + 0.25, 1.12, 1.24, 0.65, 0.69, DARK, { top: false }); plate(M, a - 0.35, a + 0.35, 0.55, 0.8, 0.651, [240, 240, 230]); });
      }
      M.solid(a - 0.72, a + 0.72, 0, igloo ? 1.3 : 1.45, -0.65, 0.65);
    }
    M.shadow(-(n * 1.7) / 2, (n * 1.7) / 2, -0.85, 0.85);
  },
  dumpster(M, it) {
    const col = c0(it, [50, 110, 70]), lid = c1(it, K(col, 0.8));
    const w = sz(it, 0, 1.2, 2.2, 1.8) / 2, d = sz(it, 1, 0.8, 1.4, 1.1) / 2, h = sz(it, 2, 1.0, 1.5, 1.25);
    M.box(-w, w, 0.14, h, -d, d, col, { top: false, bottom: true, taper: -0.06 });
    M.box(-w * 1.07, w * 1.07, h - 0.12, h - 0.04, -d * 1.07, d * 1.07, K(col, 0.85), { top: false, bottom: true });
    M.fine(() => { for (const a of [-w * 0.8, w * 0.8]) for (const c of [-d * 0.7, d * 0.7]) M.cyl(a, c, M.base, 0.16, 0.08, 0.08, 6, IRON, { top: false }); for (const a of [-w * 0.5, 0, w * 0.5]) M.box(a - 0.03, a + 0.03, 0.2, h - 0.12, d, d + 0.03, K(col, 0.9), { top: false }); });
    // two lids, one propped half open
    M.box(-w * 1.04, 0, h, h + 0.07, -d * 1.04, d * 1.06, lid, { taper: 0.04 });
    M.face([[0, h, -d * 1.04], [w * 1.04, h, -d * 1.04], [w * 1.04, h + 0.45, -d * 1.3], [0, h + 0.45, -d * 1.3]], [0, 0.5, -1], lid, null, { dbl: true, ao: false });
    M.solid(-w, w, 0, h + 0.08, -d, d);
    M.shadow(-w - 0.15, w + 0.15, -d - 0.15, d + 0.15);
  },
  bollard(M, it) {
    const col = c0(it, DARK), band = c1(it, null);
    const h = sz(it, 2, 0.5, 1.2, 0.9), r = sz(it, 0, 0.08, 0.4, 0.14) / 2;
    M.shadow(-r * 2, r * 2, -r * 2, r * 2, 0.8);
    if (it.v === 'meter') {
      // a parking meter / pay station head on a post
      M.lathe(0, 0, [[0.04, M.base], [0.04, 1.12]], 5, GREY, { cap: false });
      M.rbox(-0.13, 0.13, 1.12, 1.5, -0.1, 0.1, col, { ch: 0.04, top: false });
      archTop(M, -0.13, 0.13, 1.5, -0.1, 0.1, col, { hk: 0.4, n: 3 });
      M.fine(() => { plate(M, -0.08, 0.08, 1.33, 1.44, 0.101, [190, 214, 200]); plate(M, -0.03, 0.03, 1.2, 1.26, 0.101, IRON); });
      M.pole(0, 0, 0.08, 1.5);
      M.shadow(-0.2, 0.2, -0.2, 0.2, 0.8);
      return;
    }
    // (rows of them: 15-35 triangles each)
    if (it.v === 'cannon') M.lathe(0, 0, [[r * 1.3, M.base], [r * 1.05, 0.18], [r * 0.95, h * 0.85], [r * 1.15, h], [0, h + 0.08]], 5, col);
    else if (it.v === 'ball') M.lathe(0, 0, [[r * 1.1, M.base], [r * 0.85, h - 0.06], [r * 1.3, h + 0.02], [r * 1.05, h + 0.11], [0, h + 0.15]], 5, col);
    else M.lathe(0, 0, [[r, M.base], [r, h], [0, h + 0.05]], 5, col);
    if (band) M.fine(() => M.lathe(0, 0, [[r * 1.08, h * 0.7], [r * 1.08, h * 0.8]], 5, band, { cap: false }));
    M.pole(0, 0, Math.max(r, 0.1), h);
  },
  hydrant(M, it) {
    const col = c0(it, [200, 30, 30]), cap = c1(it, col);
    if (it.v === 'sign') {
      // the Japanese hydrant sign: a red board with a white edge on a white pole
      M.lathe(0, 0, [[0.035, M.base], [0.035, 2.6]], 4, [226, 226, 222], { cap: true });
      M.box(-0.3, 0.3, 2.0, 2.62, 0.04, 0.08, col, { bottom: true, k: 1.05 });
      M.fine(() => { plate(M, -0.27, 0.27, 2.03, 2.59, 0.081, K(col, 1.1)); plate(M, -0.18, 0.18, 2.22, 2.42, 0.082, [250, 250, 246]); });
      M.pole(0, 0, 0.06, 2.4);
      M.shadow(-0.12, 0.12, -0.12, 0.12, 0.7);
      return;
    }
    // a pillar hydrant: base flange, barrel, the bonnet, a nut on top, two side outlets and the pumper nozzle
    M.lathe(0, 0, [[0.17, M.base], [0.16, 0.08], [0.12, 0.12], [0.12, 0.52], [0.15, 0.56], [0.1, 0.7], [0, 0.82]], 6, col);
    M.fine(() => {
      for (const s of [-1, 1]) M.box(s * 0.15 - 0.04, s * 0.15 + 0.04, 0.4, 0.47, -0.04, 0.04, cap);
      M.box(-0.055, 0.055, 0.36, 0.48, 0.1, 0.2, cap);
      M.box(-0.04, 0.04, 0.4, 0.44, 0.2, 0.22, K(cap, 0.7), { top: false });
    });
    M.pole(0, 0, 0.12, 0.8);
    M.shadow(-0.25, 0.25, -0.25, 0.25);
  },
  newsbox(M, it) {
    // a row of newspaper vending boxes on short legs: window with the front page, a coin box, a handle
    const n = 2 + Math.floor(it.seed * 3);
    for (let i = 0; i < n; i++) {
      const a = (i - (n - 1) / 2) * 0.5, col = it.cols[(i + Math.floor(it.seed * 7)) % it.cols.length] || [[40, 80, 160], [200, 40, 40], [230, 200, 40], [40, 120, 70], [230, 230, 226]][(i + 1) % 5];
      const ht = 1.0 + (i % 2) * 0.1;
      M.box(a - 0.18, a + 0.18, M.base, 0.3, -0.16, 0.16, IRON, { top: false, taper: 0.1 });
      M.rbox(a - 0.22, a + 0.22, 0.3, ht, -0.2, 0.2, col, { ch: 0.02, top: false });
      M.rbox(a - 0.23, a + 0.23, ht, ht + 0.06, -0.21, 0.21, K(col, 0.8), { ch: 0.02 });
      plate(M, a - 0.17, a + 0.17, 0.52, ht - 0.12, 0.201, [255, 255, 255], 'mags');
      M.fine(() => { M.box(a + 0.08, a + 0.18, ht - 0.1, ht - 0.02, 0.2, 0.24, STEEL); M.box(a - 0.1, a + 0.1, 0.44, 0.48, 0.2, 0.24, IRON); });
    }
    M.shadow(-(n * 0.5) / 2, (n * 0.5) / 2, -0.3, 0.3);
  },
  pharmacy(M, it) {
    // the lit pharmacy cross on a bracket: two crossed bars with bevelled edges and a pale glow face
    const col = c0(it, [0, 170, 80]), y = it.y0 || 3.2;
    M.shadow(null);
    M.box(-0.03, 0.03, y + 0.3, y + 0.36, 0, 0.42, DARK, { bottom: true });
    M.box(-0.08, 0.08, y + 0.2, y + 0.45, 0, 0.04, DARK);
    const k = 1.3, hi = mix(col, [255, 255, 255], 0.35);
    M.box(-0.3, 0.3, y, y + 0.2, 0.42, 0.56, col, { k, bottom: true, cols: { t: col, l: hi, r: hi } });
    M.box(-0.1, 0.1, y - 0.2, y + 0.4, 0.42, 0.56, col, { k, bottom: true, cols: { l: hi, r: hi } });
    M.fine(() => { M.box(-0.24, 0.24, y + 0.05, y + 0.15, 0.415, 0.565, hi, { top: false, bottom: false, skip: 'fb', k }); M.box(-0.05, 0.05, y - 0.15, y + 0.35, 0.415, 0.565, hi, { top: false, skip: 'fb', k }); });
  },
  dish(M, it) {
    // a satellite dish: a shallow bowl (two rings) looking up at 35 degrees along +c, a feed arm with the LNB, a
    // bracket on a short mast; light grey front, darker back
    M.shadow(null);
    const r = sz(it, 0, 0.5, 0.95, 0.7) / 2, el = 0.6, ca = Math.cos(el), sa = Math.sin(el);
    const C = [0, 0.78, 0.1];
    const at = (u, v, w) => [C[0] + u, C[1] + v * ca + w * sa, C[2] - v * sa + w * ca];
    M.box(-0.03, 0.03, M.base, 0.8, -0.03, 0.03, GREY, { top: true });
    M.box(-0.12, 0.12, M.base, M.base + 0.04, -0.12, 0.12, GREY);
    M.box(-0.025, 0.025, 0.7, 0.76, -0.02, 0.12, GREY);
    const n = 8, ring = (rr, w) => Array.from({ length: n }, (_, k) => { const t = (k / n) * Math.PI * 2; return at(Math.cos(t) * rr, Math.sin(t) * rr, w); });
    const rim = ring(r, 0.07), mid = ring(r * 0.55, 0.02), ctr = at(0, 0, 0);
    const front = c0(it, [235, 235, 230]), back = K(front, 0.72), ax = [0, sa, ca];
    for (let k = 0; k < n; k++) {
      const k1 = (k + 1) % n;
      M.face([mid[k], mid[k1], rim[k1], rim[k]], ax, front, null, { ao: false, k: 1.05 });
      M.tri([ctr, mid[k1], mid[k]], ax, K(front, 0.93), { ao: false });
      M.face([rim[k], rim[k1], mid[k1], mid[k]], ax.map((v) => -v), back, null, { ao: false, k: 0.8 });
      M.tri([ctr, mid[k], mid[k1]], ax.map((v) => -v), back, { k: 0.8, ao: false });
    }
    const lnb = at(0, -r * 0.2, r * 1.15), foot = at(0, -r * 0.95, 0.06);
    M.face([[foot[0] - 0.015, foot[1], foot[2]], [foot[0] + 0.015, foot[1], foot[2]], [lnb[0] + 0.015, lnb[1], lnb[2]], [lnb[0] - 0.015, lnb[1], lnb[2]]], [0, 0.4, 1], [120, 120, 118], null, { dbl: true, ao: false });
    M.cbox(lnb[0], lnb[2], 0.04, 0.05, lnb[1] - 0.04, lnb[1] + 0.04, [60, 60, 62]);
  },
  shrine(M, it) {
    const v = it.v, col = c0(it, WHITE), acc = c1(it, [200, 60, 40]);
    if (v === 'spirit') {
      // the Thai spirit house (san phra phum): a white pillar, a deck with a railing, a little gilded temple with
      // stacked red-and-gold roofs, chofa horns at the gable ends, a spire; marigold garlands, a few offerings
      const deck = [236, 232, 220], red = it.cols[1] || [196, 40, 34];
      M.lathe(0, 0, [[0.16, M.base], [0.16, 0.12], [0.11, 0.2], [0.1, 1.2], [0.16, 1.25]], 4, deck, { rot: Math.PI / 4, cap: false });
      M.rbox(-0.55, 0.55, 1.25, 1.33, -0.5, 0.5, deck, { ch: 0.06 });
      M.fine(() => { for (const [a0, a1, c0_, c1_] of [[-0.55, 0.55, 0.45, 0.5], [-0.55, -0.5, -0.5, 0.5], [0.5, 0.55, -0.5, 0.5]]) M.box(a0, a1, 1.33, 1.45, c0_, c1_, GOLD); });
      M.box(-0.3, 0.3, 1.33, 1.78, -0.26, 0.24, [244, 238, 226], { uv: { f: 'niche' }, cols: { f: [255, 248, 230] } });
      for (const a of [-0.32, 0.32]) M.box(a - 0.03, a + 0.03, 1.33, 1.8, 0.21, 0.27, GOLD, { top: false });
      for (const [y, s] of [[1.78, 1.0], [1.98, 0.72], [2.14, 0.48]]) {
        const ww = 0.44 * s, dd = 0.38 * s, hh = 0.26 * s;
        M.face([[-ww, y, dd], [ww, y, dd], [ww * 0.8, y + hh, 0], [-ww * 0.8, y + hh, 0]], [0, 0.7, 0.7], red, null, { ao: false });
        M.face([[ww, y, -dd], [-ww, y, -dd], [-ww * 0.8, y + hh, 0], [ww * 0.8, y + hh, 0]], [0, 0.7, -0.7], red, null, { ao: false });
        M.face([[-ww, y - 0.02, dd + 0.01], [ww, y - 0.02, dd + 0.01], [ww, y + 0.02, dd + 0.01], [-ww, y + 0.02, dd + 0.01]], [0, 0, 1], GOLD, null, { ao: false, dbl: true });
        for (const sa of [-1, 1]) { M.tri([[sa * ww * 0.8, y, -dd], [sa * ww * 0.8, y, dd], [sa * ww * 0.8, y + hh, 0]], [sa, 0, 0], GOLD); M.fine(() => M.tri([[sa * ww * 0.8, y + hh - 0.02, 0], [sa * ww * 0.8, y + hh + 0.12 * s, 0.03], [sa * ww * 0.8, y + hh, 0.06]], [sa, 0, 0], GOLD)); }
      }
      M.lathe(0, 0, [[0.07, 2.25], [0.05, 2.4], [0.02, 2.62], [0, 2.7]], 4, GOLD);
      M.fine(() => {
        for (const a of [-0.32, 0.32]) M.lathe(a, 0.42, [[0.05, 1.33], [0.04, 1.42], [0.05, 1.46]], 4, [250, 150, 30]);
        M.wire([-0.5, 1.5, 0.5], [0.5, 1.5, 0.5], 0.12, 0.03, [250, 160, 30], 4);
        M.lathe(-0.15, 0.32, [[0.05, 1.33], [0.04, 1.43]], 4, [220, 60, 60]); M.lathe(0.15, 0.32, [[0.04, 1.33], [0.035, 1.45]], 4, [250, 240, 230]);
      });
      M.pole(0, 0, 0.14, 1.3);
      M.shadow(-0.3, 0.3, -0.3, 0.3);
    } else if (v === 'jizo') {
      // a jizō in a wooden hut: a stone figure with a red bib and cap, a little roof, offerings
      M.box(-0.3, 0.3, M.base, 0.25, -0.25, 0.25, STONE);
      M.lathe(0, 0, [[0.15, 0.25], [0.17, 0.4], [0.13, 0.7], [0.1, 0.74]], 6, [168, 166, 158], { cap: false });
      M.blob(0, 0.85, 0, 0.11, 0.12, [176, 174, 166]);
      M.box(-0.15, 0.15, 0.5, 0.7, 0.07, 0.17, [210, 30, 30], { taper: 0.3 });
      M.fine(() => M.lathe(0, 0, [[0.12, 0.92], [0.08, 0.98], [0, 1.0]], 6, [210, 30, 30]));
      for (const a of [-0.38, 0.38]) M.cbox(a, -0.2, 0.03, 0.03, M.base, 1.15, WOOD, { top: false });
      M.face([[-0.5, 1.15, 0.35], [0.5, 1.15, 0.35], [0.5, 1.35, -0.1], [-0.5, 1.35, -0.1]], [0, 0.8, 0.6], [60, 54, 50], null, { dbl: true, ao: false });
      M.shadow(-0.5, 0.5, -0.35, 0.35);
    } else if (v === 'hokora') {
      // a hokora: a small wooden shrine house on a stone base, a gabled roof with deep eaves and a ridge, the
      // shimenawa rope with white paper zigzags across the front, two little red-bibbed fox or lion guardians
      const wd = [150, 104, 62], rf = [70, 64, 60];
      M.box(-0.45, 0.45, M.base, 0.35, -0.4, 0.4, STONE);
      M.box(-0.35, 0.35, 0.35, 0.42, -0.3, 0.3, K(STONE, 0.9));
      M.box(-0.26, 0.26, 0.42, 1.0, -0.22, 0.22, wd, { uv: { f: 'niche' }, cols: { f: [210, 170, 120] }, top: false });
      for (const s2 of [-1, 1]) M.face([[-0.42, 0.98, s2 * 0.42], [0.42, 0.98, s2 * 0.42], [0.42, 1.24, 0], [-0.42, 1.24, 0]].map((p, i, arr) => (s2 > 0 ? p : arr[[1, 0, 3, 2][i]])), [0, 0.75, s2 * 0.65], rf, null, { ao: false, dbl: true });
      for (const sa of [-1, 1]) M.tri([[sa * 0.26, 0.98, -0.22], [sa * 0.26, 0.98, 0.22], [sa * 0.26, 1.2, 0]].map((p) => p), [sa, 0, 0], wd);
      M.box(-0.46, 0.46, 1.22, 1.28, -0.04, 0.04, K(rf, 0.8));
      M.fine(() => {
        M.wire([-0.3, 0.92, 0.25], [0.3, 0.92, 0.25], 0.06, 0.025, [214, 196, 150], 3);
        for (const a of [-0.15, 0, 0.15]) M.face([[a - 0.03, 0.72, 0.26], [a + 0.03, 0.72, 0.26], [a + 0.03, 0.88, 0.26], [a - 0.03, 0.88, 0.26]], [0, 0, 1], [250, 250, 246], null, { ao: false, dbl: true });
        for (const a of [-0.36, 0.36]) { M.box(a - 0.06, a + 0.06, 0.35, 0.48, 0.24, 0.36, [236, 232, 222]); M.box(a - 0.05, a + 0.05, 0.4, 0.46, 0.36, 0.37, [210, 40, 30], { top: false }); }
      });
      M.shadow(-0.6, 0.6, -0.1, 0.9);
    } else if (v === 'torii') {
      const red = [214, 66, 34], blk = [34, 32, 30];
      for (const a of [-0.95, 0.95]) { M.lathe(a, 0, [[0.14, M.base], [0.14, 0.22], [0.11, 0.24]], 6, blk, { cap: false }); M.lathe(a, 0, [[0.11, 0.24], [0.09, 2.52]], 6, red, { cap: false }); }
      M.box(-1.22, 1.22, 2.02, 2.14, -0.06, 0.06, red, { bottom: true });
      M.box(-0.06, 0.06, 2.14, 2.5, -0.05, 0.05, red, { top: false });
      M.box(-1.32, 1.32, 2.5, 2.62, -0.09, 0.09, red, { bottom: true, top: false });
      const seg = [[-1.68, 2.8], [-1.2, 2.66], [1.2, 2.66], [1.68, 2.8]], th = 0.13, d = 0.13;
      for (let k = 0; k < 3; k++) {
        const [a0, y0] = seg[k], [a1, y1] = seg[k + 1];
        M.face([[a0, y0, d], [a1, y1, d], [a1, y1 + th, d], [a0, y0 + th, d]], [0, 0, 1], blk, null, { ao: false });
        M.face([[a1, y1, -d], [a0, y0, -d], [a0, y0 + th, -d], [a1, y1 + th, -d]], [0, 0, -1], blk, null, { ao: false });
        M.face([[a0, y0 + th, d], [a1, y1 + th, d], [a1, y1 + th, -d], [a0, y0 + th, -d]], [0, 1, 0], K(blk, 1.4), null, { ao: false });
        M.face([[a0, y0, -d], [a1, y1, -d], [a1, y1, d], [a0, y0, d]], [0, -1, 0], blk, null, { ao: false });
      }
      for (const [a, y, sg] of [[-1.68, 2.8, -1], [1.68, 2.8, 1]]) M.face([[a, y, -d], [a, y, d], [a, y + th, d], [a, y + th, -d]], [sg, 0, 0], blk, null, { ao: false });
      for (const a of [-0.95, 0.95]) M.pole(a, 0, 0.12, 2.5);
      M.shadow(-1.3, 1.3, -0.3, 0.3, 0.7);
    } else if (v === 'orthodox') {
      M.cbox(0, 0, 0.06, 0.06, M.base, 1.4, [120, 90, 60], { top: false });
      M.box(-0.28, 0.28, 1.4, 1.95, -0.16, 0.16, [70, 90, 140], { bottom: true, uv: { f: 'icon' }, cols: { f: [255, 255, 255] } });
      M.box(-0.33, 0.33, 1.95, 2.0, -0.2, 0.2, [70, 90, 140]);
      M.lathe(0, 0, [[0.1, 2.0], [0.14, 2.12], [0.12, 2.22], [0.04, 2.34], [0, 2.38]], 6, GOLD);
      M.face([[-0.02, 2.33, 0], [0.02, 2.33, 0], [0.02, 2.6, 0], [-0.02, 2.6, 0]], [0, 0, 1], GOLD, null, { dbl: true });
      M.face([[-0.1, 2.48, 0], [0.1, 2.48, 0], [0.1, 2.52, 0], [-0.1, 2.52, 0]], [0, 0, 1], GOLD, null, { dbl: true });
      M.pole(0, 0, 0.08, 1.4);
      M.shadow(-0.25, 0.25, -0.25, 0.25);
    } else if (v === 'hindu') {
      // a roadside temple: a stepped plinth, a tiled niche with the deity's lamp, a shikhara spire in the accent
      // colour with an amalaka disc and a kalasha, a saffron pennant; marigolds
      M.box(-0.65, 0.65, M.base, 0.2, -0.55, 0.55, [226, 222, 210]);
      M.box(-0.55, 0.55, 0.2, 0.36, -0.45, 0.45, [236, 232, 222]);
      M.box(-0.4, 0.4, 0.36, 1.15, -0.35, 0.35, [244, 240, 232], { uv: { f: 'niche' }, top: false });
      for (const a of [-0.42, 0.42]) M.box(a - 0.04, a + 0.04, 0.36, 1.15, 0.32, 0.4, acc, { top: false });
      M.lathe(0, 0, [[0.52, 1.15], [0.48, 1.3], [0.4, 1.55], [0.28, 1.8], [0.14, 1.98]], 4, acc, { rot: Math.PI / 4, cap: false });
      M.lathe(0, 0, [[0.14, 1.98], [0.18, 2.02], [0.14, 2.06], [0.06, 2.12], [0.08, 2.2], [0, 2.3]], 6, GOLD);
      M.cyl(0, 0, 2.2, 2.75, 0.012, 0.012, 3, WOOD, { top: false });
      M.face([[0, 2.42, 0], [0, 2.42, 0.02], [0.45, 2.6, 0.02], [0, 2.75, 0]], [1, 0, 0], [250, 130, 20], null, { alpha: true, ao: false });
      M.fine(() => { M.wire([-0.4, 1.08, 0.41], [0.4, 1.08, 0.41], 0.14, 0.035, [250, 150, 20], 4); M.blob(0.5, 0.42, 0.45, 0.09, 0.07, [250, 140, 20]); M.blob(-0.5, 0.42, 0.45, 0.08, 0.06, [240, 60, 50]); });
      M.solid(-0.65, 0.65, 0, 0.36, -0.55, 0.55);
      M.shadow(-0.8, 0.8, -0.7, 0.7);
    } else if (v === 'earthgod') {
      M.box(-0.22, 0.22, M.base, 0.45, 0, 0.22, [190, 30, 30], { uv: { f: 'niche' }, cols: { f: [230, 60, 40] } });
      M.box(-0.26, 0.26, 0.45, 0.5, 0, 0.26, GOLD);
      M.fine(() => { for (const a of [-0.08, 0, 0.08]) M.face([[a - 0.005, 0.15, 0.25], [a + 0.005, 0.15, 0.25], [a + 0.005, 0.42, 0.25], [a - 0.005, 0.42, 0.25]], [0, 0, 1], [200, 120, 60], null, { dbl: true, ao: false }); M.lathe(0, 0.32, [[0.06, M.base], [0.07, 0.08]], 5, GOLD); });
      M.shadow(-0.3, 0.3, 0, 0.35);
    } else if (v === 'mound') {
      M.lathe(0, 0, [[0.48, M.base], [0.44, 0.2], [0.3, 0.5], [0.13, 0.72], [0, 0.82]], 6, [130, 80, 50]);
      for (const a of [-0.45, 0.45]) M.cbox(a, 0, 0.03, 0.03, M.base, 1.2, WOOD, { top: false });
      M.lathe(0, 0, [[0.8, 1.15], [0.55, 1.3], [0, 1.55]], 6, [170, 140, 80]);
      M.shadow(-0.6, 0.6, -0.6, 0.6);
    } else if (v === 'stupa') {
      M.box(-0.5, 0.5, M.base, 0.3, -0.5, 0.5, WHITE);
      M.lathe(0, 0, [[0.4, 0.3], [0.4, 0.42], [0.42, 0.62], [0.36, 0.82], [0.2, 0.95], [0.1, 0.98]], 8, WHITE, { cap: false });
      M.box(-0.12, 0.12, 0.98, 1.08, -0.12, 0.12, GOLD);
      M.lathe(0, 0, [[0.1, 1.08], [0.07, 1.3], [0.04, 1.5], [0, 1.65]], 6, GOLD);
      M.solid(-0.5, 0.5, 0, 0.3, -0.5, 0.5);
      M.shadow(-0.65, 0.65, -0.65, 0.65);
    } else if (v === 'niche') {
      M.box(-0.5, 0.5, M.base, 1.6, -0.45, 0.45, col, { uv: { f: 'niche' }, top: false });
      M.face([[-0.6, 1.6, 0.55], [0.6, 1.6, 0.55], [0.6, 2.0, 0], [-0.6, 2.0, 0]], [0, 0.8, 0.6], acc, null, { ao: false });
      M.face([[0.6, 1.6, -0.55], [-0.6, 1.6, -0.55], [-0.6, 2.0, 0], [0.6, 2.0, 0]], [0, 0.8, -0.6], acc, null, { ao: false });
      for (const s of [-1, 1]) M.tri([[s * 0.5, 1.6, -0.45], [s * 0.5, 1.6, 0.45], [s * 0.5, 1.98, 0]], [s, 0, 0], col);
      M.box(-0.03, 0.03, 2.0, 2.35, -0.03, 0.03, DARK); M.box(-0.12, 0.12, 2.2, 2.26, -0.03, 0.03, DARK);
      M.fine(() => { M.lathe(-0.25, 0.5, [[0.08, M.base], [0.1, 0.25], [0.07, 0.3]], 5, TERRA); M.card(-0.25, 0.5, 0.25, 0.6, 0.15, 1, 0.3, [255, 255, 255], 'flowers'); });
      M.solid(-0.5, 0.5, 0, 1.6, -0.45, 0.45);
      M.shadow(-0.65, 0.65, -0.6, 0.7);
    } else {
      M.box(-0.35, 0.35, M.base, 0.5, -0.35, 0.35, STONE);
      M.box(-0.06, 0.06, 0.5, 2.7, -0.06, 0.06, it.cols[0] || WOOD, {});
      M.box(-0.45, 0.45, 2.0, 2.12, -0.06, 0.06, it.cols[0] || WOOD, { bottom: true });
      if (it.v === 'roofcross') { M.face([[-0.5, 2.5, 0.35], [0.5, 2.5, 0.35], [0.5, 2.85, 0], [-0.5, 2.85, 0]], [0, 0.7, 0.7], [80, 60, 50], null, { dbl: true, ao: false }); M.face([[0.5, 2.5, -0.35], [-0.5, 2.5, -0.35], [-0.5, 2.85, 0], [0.5, 2.85, 0]], [0, 0.7, -0.7], [80, 60, 50], null, { dbl: true, ao: false }); }
      M.solid(-0.35, 0.35, 0, 0.5, -0.35, 0.35); M.pole(0, 0, 0.07, 2.7);
      M.shadow(-0.5, 0.5, -0.5, 0.5);
    }
  },
  speaker(M, it) {
    M.shadow(null);
    const h = sz(it, 2, 3.5, 9, 5.5), col = c0(it, [210, 210, 206]);
    M.lathe(0, 0, [[0.07, M.base], [0.05, h]], 4, GREY, { cap: true });
    const n = 2 + Math.floor(it.seed * 3);
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * Math.PI * 2 + it.seed * 3, da = Math.cos(ang), dc = Math.sin(ang), y = h - 0.3 - (i % 2) * 0.35;
      const b = [da * 0.08, y, dc * 0.08], e = [da * 0.8, y - 0.18, dc * 0.8], px = -dc, pz = da;
      const P = (p, r, ox, oy) => [p[0] + px * r * 1.6 * ox, p[1] + r * 1.6 * oy, p[2] + pz * r * 1.6 * ox];
      const quadS = (o0, o1) => M.face([P(b, 0.05, ...o0), P(b, 0.05, ...o1), P(e, 0.2, ...o1), P(e, 0.2, ...o0)], [da * 0.3 + px * (o0[0] + o1[0]), (o0[1] + o1[1]), dc * 0.3 + pz * (o0[0] + o1[0])], col, null, { ao: false });
      quadS([-1, -1], [1, -1]); quadS([1, -1], [1, 1]); quadS([1, 1], [-1, 1]); quadS([-1, 1], [-1, -1]);
      M.face([P(e, 0.2, -1, -1), P(e, 0.2, 1, -1), P(e, 0.2, 1, 1), P(e, 0.2, -1, 1)], [da, -0.1, dc], [60, 60, 62], null, { ao: false, dbl: true });
    }
    M.pole(0, 0, 0.08, h);
  },
  umbrella(M, it) {
    // an umbrella stall: a big two-colour parasol over a table of goods, a cool box, a stool
    const r = sz(it, 0, 1.2, 2.2, 1.7) / 2 + 0.45, h = 2.3;
    const cols = [c0(it, [220, 40, 40]), it.cols[1] || WHITE];
    M.box(-0.62, 0.62, 0.72, 0.8, -0.36, 0.36, WOOD, { bottom: true, uv: { t: it.v === 'phone' || it.v === 'water' ? 'cans' : 'fruit' }, cols: { t: [255, 255, 255] } });
    M.box(-0.56, 0.56, M.base, 0.72, -0.3, 0.3, K(WOOD, 0.75), { top: false, skip: 'f' });
    M.face([[-0.56, M.base, 0.3], [0.56, M.base, 0.3], [0.56, 0.72, 0.3], [-0.56, 0.72, 0.3]], [0, 0, 1], it.cols[2] || cols[0], null, {});
    parasol(M, 0.1, 0, h, r, cols, 8);
    M.fine(() => {
      M.rbox(0.7, 1.15, M.base, 0.45, -0.25, 0.15, it.v === 'water' ? [40, 90, 200] : [230, 230, 226], { ch: 0.04 });
      M.lathe(-0.3, -0.75, [[0.16, M.base], [0.14, 0.38], [0.16, 0.4]], 6, it.cols[2] || [40, 120, 200]);
    });
    M.solid(-0.62, 0.62, 0, 0.8, -0.36, 0.36);
    M.shadow(-r * 0.8, r * 0.8, -r * 0.8, r * 0.8, 0.8);
  },
  stall(M, it) {
    // a market stall: a counter piled with produce (or cloth), crates below, a sloped awning on four poles with a
    // scalloped valance in front, a back cloth, a hanging lamp
    const w = sz(it, 0, 1.8, 3.5, 2.6) / 2, d = sz(it, 1, 1.2, 2.4, 1.6) / 2;
    const tarp = c0(it, [40, 110, 200]), top = it.v === 'cloth' ? 'kilim' : it.v === 'veg' ? 'veg' : it.v === 'pottery' ? 'pottery' : 'fruit';
    M.box(-w, w, 0.7, 0.85, -d * 0.7, d * 0.7, WOOD, { bottom: true, uv: { t: top === 'pottery' ? null : top }, cols: { t: top === 'pottery' ? K(WOOD, 1.1) : [255, 255, 255] } });
    if (top === 'fruit' || top === 'veg') {
      // fruit and vegetables in pyramids (four-sided heaps in the produce texture) along the counter
      const np = Math.max(2, Math.round(w * 1.6));
      for (let i = 0; i < np; i++) { const a = -w * 0.8 + (2 * w * 0.8) * (i + 0.5) / np; M.cyl(a, -d * 0.05, 0.85, 1.12 + (i % 2) * 0.06, Math.min(0.3, w * 0.75 / np + 0.05), 0, 4, [255, 255, 255], { rot: Math.PI / 4, uv: top }); }
    } else if (top === 'kilim') {
      // fabrics: folded stacks in many colours, bolts of cloth hung from the awning frame at the back
      const FC = [[200, 50, 60], [60, 90, 170], [230, 180, 60], [90, 150, 90], [230, 230, 220], [140, 60, 120]];
      for (let i = 0; i < 4; i++) { const a = -w * 0.7 + i * w * 0.47; M.box(a - 0.18, a + 0.18, 0.85, 0.97 + (i % 2) * 0.06, -d * 0.4, d * 0.2, FC[(i + Math.floor(it.seed * 6)) % 6]); }
      M.fine(() => { for (let i = 0; i < 5; i++) { const a = -w * 0.8 + i * w * 0.4; M.face([[a - 0.16, 1.05, -d + 0.04], [a + 0.16, 1.05, -d + 0.04], [a + 0.16, 2.45, -d + 0.04], [a - 0.16, 2.45, -d + 0.04]], [0, 0, 1], FC[(i * 2 + 1) % 6], null, { ao: false, dbl: true }); } });
    } else if (top === 'pottery') {
      for (let i = 0; i < 5; i++) { const a = -w * 0.75 + i * w * 0.37; M.lathe(a, 0, [[0.07, 0.85], [0.14, 0.98], [0.1, 1.1], [0.12, 1.14]], 5, [[176, 96, 60], [60, 110, 160], [200, 160, 80], [40, 130, 110]][i % 4], { cap: true }); }
    }
    M.box(-w * 0.95, w * 0.95, M.base, 0.7, -d * 0.65, d * 0.65, K(WOOD, 0.7), { top: false, uv: { f: 'crate' }, cols: { f: [255, 255, 255] } });
    for (const a of [-w, w]) for (const c of [-d, d]) M.cbox(a, c, 0.03, 0.03, M.base, c > 0 ? 2.25 : 2.55, [120, 100, 80], { top: false });
    const striped = it.v === 'striped' || (it.cols.length > 1 && it.seed < 0.4);
    const tc = striped ? [255, 255, 255] : tarp, treg = striped ? 'stripe' : null;
    // the awning: a slab with thickness (top, underside, a deep front valance and the sides): a single sheet read
    // as a line from the eye height of the camera
    const A = [[-w - 0.15, 2.25, d + 0.3], [w + 0.15, 2.25, d + 0.3], [w + 0.15, 2.6, -d - 0.1], [-w - 0.15, 2.6, -d - 0.1]];
    M.face(A, [0, 0.85, 0.5], tc, treg, { ao: false });
    M.face(A.map(([a, y, c]) => [a, y - 0.05, c]).reverse(), [0, -0.85, -0.5], K(tarp, 0.75), null, { ao: false });
    M.face([[-w - 0.15, 1.98, d + 0.3], [w + 0.15, 1.98, d + 0.3], [w + 0.15, 2.26, d + 0.3], [-w - 0.15, 2.26, d + 0.3]], [0, 0, 1], striped ? [255, 255, 255] : K(tarp, 0.95), striped ? 'stripe' : null, { ao: false, dbl: true });
    for (const s2 of [-1, 1]) M.face((s2 > 0 ? [[w + 0.15, 2.2, d + 0.3], [w + 0.15, 2.55, -d - 0.1], [w + 0.15, 2.6, -d - 0.1], [w + 0.15, 2.26, d + 0.3]] : [[-w - 0.15, 2.55, -d - 0.1], [-w - 0.15, 2.2, d + 0.3], [-w - 0.15, 2.26, d + 0.3], [-w - 0.15, 2.6, -d - 0.1]]), [s2, 0, 0], K(tarp, 0.85), null, { ao: false, dbl: true });
    // the valance: short flaps along the front edge (cut-out pennants in the tarp colour)
    M.fine(() => { const nv = Math.max(3, Math.round((2 * w + 0.3) / 0.36)); for (let i = 0; i < nv; i++) { const a = -w - 0.15 + (i + 0.5) * (2 * w + 0.3) / nv; M.card(a, d + 0.3, 2.06, 2.26, (2 * w + 0.3) / nv / 2, 1, 0, i % 2 && striped ? WHITE : K(tarp, 0.9), 'pennant'); } });
    M.face([[w, 0.85, -d], [-w, 0.85, -d], [-w, 2.55, -d], [w, 2.55, -d]], [0, 0, -1], K(tarp, 0.9), null, { dbl: true, ao: false });
    M.fine(() => { M.wire([0, 2.4, 0], [0, 1.95, 0.05], 0, 0.01, IRON, 1); M.lathe(0, 0.05, [[0.02, 1.88], [0.1, 1.94], [0.04, 1.98]], 5, [255, 240, 190], { k: 1.3 }); });
    M.solid(-w, w, 0, 0.85, -d * 0.7, d * 0.7);
    for (const a of [-w, w]) for (const c of [-d, d]) M.pole(a, c, 0.05, 2.25);
    M.shadow(-w - 0.2, w + 0.2, -d - 0.1, d + 0.4);
  },
  foodstall(M, it) {
    // a street-food cart / stall: a steel counter with a glass case of snacks, a wok or a kettle, gas bottle,
    // a canopy, two stools
    const body = c0(it, STEEL), canopy = it.cols[1] || [220, 50, 40];
    const w = sz(it, 0, 1.2, 2.4, 1.6) / 2, d = sz(it, 1, 0.7, 1.4, 0.9) / 2;
    M.rbox(-w, w, M.base, 0.92, -d, d, body, { ch: 0.04, front: it.v === 'wood' ? 'wood' : null, frontCol: it.v === 'wood' ? K(body, 1.1) : null });
    M.box(-w * 0.9, -w * 0.1, 0.92, 1.25, -d * 0.6, d * 0.6, [210, 226, 236], { uv: { f: 'kioskwin', l: 'panes', r: 'panes' }, cols: { f: [255, 255, 255] } });
    if (it.v === 'chai') {
      M.lathe(w * 0.5, 0, [[0.12, 0.92], [0.17, 1.02], [0.15, 1.14], [0.07, 1.2], [0.02, 1.24]], 6, [200, 186, 150]);
      M.fine(() => { for (let i = 0; i < 5; i++) M.lathe(w * 0.15 + i * 0.07, d * 0.5, [[0.025, 0.92], [0.03, 0.99]], 4, [240, 236, 226], { cap: true }); });
    } else {
      M.lathe(w * 0.5, 0, [[0.06, 0.92], [0.2, 0.98], [0.24, 1.06]], 6, IRON, { cap: false });
      M.card(w * 0.5, 0, 1.12, 1.6, 0.18, 1, 0.3, [255, 255, 255], 'steam');
    }
    M.fine(() => M.lathe(w * 0.7, -d - 0.2, [[0.14, M.base], [0.15, 0.4], [0.08, 0.5], [0.03, 0.56]], 6, [40, 110, 170]));
    for (const a of [-w, w]) M.cbox(a, -d, 0.025, 0.025, M.base, 2.3, GREY, { top: false });
    const striped = it.cols.length > 2;
    M.face([[-w - 0.2, 2.15, d + 0.5], [w + 0.2, 2.15, d + 0.5], [w + 0.2, 2.35, -d], [-w - 0.2, 2.35, -d]], [0, 0.9, 0.4], striped ? [255, 255, 255] : canopy, striped ? 'stripe' : null, { dbl: true, ao: false });
    M.face([[-w - 0.2, 1.98, d + 0.5], [w + 0.2, 1.98, d + 0.5], [w + 0.2, 2.15, d + 0.5], [-w - 0.2, 2.15, d + 0.5]], [0, 0, 1], K(canopy, 0.9), null, { dbl: true, ao: false });
    for (const a of [-w * 0.5, w * 0.5]) M.lathe(a, d + 0.45, [[0.14, M.base], [0.12, 0.42], [0.15, 0.45]], 6, it.cols[2] || [40, 110, 200]);
    M.solid(-w, w, 0, 0.92, -d, d);
    M.shadow(-w - 0.2, w + 0.2, -d - 0.3, d + 0.7);
  },
  cart(M, it) {
    // a vendor's hand cart: a wooden bed (heaped fruit, or a glass case), big spoked wheels, shafts
    const body = c0(it, [180, 40, 40]), w = sz(it, 0, 1.0, 2.0, 1.6) / 2, d = 0.42;
    const glass = it.v === 'glass';
    M.box(-w, w, 0.55, 0.95, -d, d, body, { bottom: true, uv: { t: glass ? null : 'fruit' }, cols: { t: glass ? body : [255, 255, 255] } });
    if (!glass) M.fine(() => M.box(-w * 0.85, w * 0.85, 0.95, 1.05, -d * 0.8, d * 0.8, [255, 255, 255], { uv: { t: 'fruit', f: 'fruit', b: 'fruit', l: 'fruit', r: 'fruit' }, taper: 0.15, k: 0.92 }));
    if (glass) { M.box(-w * 0.95, w * 0.95, 0.95, 1.4, -d * 0.9, d * 0.9, [210, 230, 236], { uv: { f: 'kioskwin', b: 'kioskwin', l: 'panes', r: 'panes' }, cols: { f: [255, 255, 255], b: [255, 255, 255] } }); M.box(-w, w, 1.4, 1.48, -d, d, body); }
    for (const s of [-1, 1]) M.card(0, s * (d + 0.03), M.base + 0.02, 0.62, Math.min(w * 0.75, 0.75), 1, 0, [255, 255, 255], 'wheelpair');
    M.box(w, w + 0.6, 0.85, 0.9, -d * 0.8, -d * 0.7, DARK); M.box(w, w + 0.6, 0.85, 0.9, d * 0.7, d * 0.8, DARK);
    if (it.v === 'umbrella') parasol(M, 0, 0, 2.2, 1.0, [it.cols[1] || [240, 200, 40], it.cols[2] || WHITE], 6);
    M.shadow(-w - 0.1, w + 0.5, -d - 0.15, d + 0.15);
  },
  chairs(M, it) {
    // a low table with plastic chairs or stools round it (VN street food, MENA coffee corners, Africa)
    const cols = it.cols.length ? it.cols : [[230, 230, 226]];
    const stools = it.v === 'stools';
    const tc = cols[Math.floor(it.seed * cols.length)] || WHITE;
    if (it.v === 'crates') {
      // Japan's izakaya overflow: upturned plastic beer crates as stools round a crate table with a plank on it
      const CC = [[230, 190, 40], [200, 50, 40], [40, 100, 190], [230, 190, 40]];
      const crate = (a, c, y, col, rot = 0) => { M.box(a - 0.22, a + 0.22, y, y + 0.32, c - 0.17, c + 0.17, col); M.fine(() => { for (const s2 of [-1, 1]) M.face([[a - 0.14, y + 0.2, c + s2 * 0.171], [a + 0.14, y + 0.2, c + s2 * 0.171], [a + 0.14, y + 0.26, c + s2 * 0.171], [a - 0.14, y + 0.26, c + s2 * 0.171]].map((p, i, arr) => (s2 > 0 ? p : arr[[1, 0, 3, 2][i]])), [0, 0, s2], K(col, 0.45), null, { ao: false }); }); void rot; };
      crate(-0.23, 0, M.base, CC[0]); crate(0.23, 0, M.base, CC[1]);
      M.box(-0.55, 0.55, 0.32, 0.36, -0.3, 0.3, [170, 130, 90], { bottom: true });
      for (const [a, c, k] of [[-0.95, 0, 2], [0.95, 0, 3], [0, 0.75, 0], [0, -0.75, 1]]) crate(a, c, M.base, CC[k]);
      M.fine(() => { M.lathe(-0.15, 0.1, [[0.035, 0.36], [0.035, 0.6], [0.015, 0.66]], 4, [110, 70, 40]); M.lathe(0.15, -0.05, [[0.04, 0.36], [0.045, 0.48]], 4, [240, 230, 200]); });
      M.shadow(-1.2, 1.2, -1.0, 1.0, 0.8);
      return;
    }
    if (stools) M.rbox(-0.32, 0.32, M.base, 0.45, -0.26, 0.26, tc, { ch: 0.06 });
    else table(M, 0, 0, 0.38, 0.72, tc, it.seed < 0.5, { foot: false });
    const n = stools ? 4 : 2 + Math.floor(it.seed * 3);
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * Math.PI * 2 + it.seed * 2, a = Math.cos(ang) * 0.72, c = Math.sin(ang) * 0.72;
      const col = cols[(i + 1) % cols.length];
      if (stools) M.lathe(a, c, [[0.15, M.base], [0.12, 0.26], [0.15, 0.28]], 6, col);
      else chair(M, a, c, ang - Math.PI / 2, col);
    }
    if (stools) M.fine(() => { M.lathe(-0.12, 0.05, [[0.05, 0.45], [0.05, 0.55]], 5, [240, 230, 200]); M.lathe(0.12, -0.06, [[0.04, 0.45], [0.06, 0.48]], 5, [200, 60, 40]); });
    if (it.v === 'shisha') { M.lathe(0.9, 0.2, [[0.1, M.base], [0.12, 0.12], [0.06, 0.26], [0.02, 0.3], [0.02, 0.62], [0.07, 0.68], [0.05, 0.74]], 5, [60, 120, 140]); M.fine(() => M.wire([0.9, 0.5, 0.2], [0.4, 0.5, 0.1], 0.2, 0.012, IRON, 3)); }
    M.shadow(-1.0, 1.0, -1.0, 1.0, 0.85);
  },
  cafe(M, it) {
    const cols = [c0(it, [200, 40, 40]), it.cols[1] || WHITE];
    const chairC = it.cols[2] || [40, 40, 44];
    if (it.v === 'bistro') {
      // a Paris terrace: a small round marble table, two rattan bistro chairs side by side facing the street
      const rat = it.cols[2] || [[150, 100, 50], [176, 60, 50], [40, 80, 60]][Math.floor(it.seed * 3)];
      table(M, 0, 0.05, 0.3, 0.74, [232, 230, 222], true);
      chair(M, -0.32, -0.42, 0, rat, 0.46, 0.4, { rattan: true });
      chair(M, 0.32, -0.42, 0, K(rat, 0.95), 0.46, 0.4, { rattan: true });
      M.fine(() => M.lathe(0.06, 0.08, [[0.035, 0.74], [0.04, 0.82]], 4, [240, 236, 226]));
      M.shadow(-0.65, 0.65, -0.75, 0.4, 0.85);
      return;
    }
    if (it.v === 'terrace') {
      // a Mediterranean terrace: a square table with four chairs under a big square parasol
      table(M, 0, 0, 0.38, 0.74, [236, 234, 226], false);
      for (let k = 0; k < 4; k++) { const ang = k * Math.PI / 2 + Math.PI / 4; chair(M, Math.cos(ang) * 0.68, Math.sin(ang) * 0.68, ang - Math.PI / 2 + Math.PI, chairC, 0.46, 0.42); }
      if (it.seed < 0.75) parasol(M, 0, 0, 2.45, 1.55, [cols[1], cols[1]], 4, { valance: true });
      M.shadow(-1.05, 1.05, -1.05, 1.05, 0.85);
      return;
    }
    table(M, 0, 0, 0.35, 0.74, [220, 220, 214], true);
    chair(M, -0.6, 0, Math.PI / 2, chairC, 0.46, 0.4);
    chair(M, 0.6, 0, -Math.PI / 2, chairC, 0.46, 0.4);
    if (it.seed < 0.65) parasol(M, 0, 0, 2.35, 1.25, cols, 8);
    M.shadow(-0.95, 0.95, -0.6, 0.6, 0.85);
  },
  moto(M, it) {
    const n = Math.min(it.n || 1, 6);
    const pal = it.cols.length ? it.cols : [[200, 30, 30]];
    for (let i = 0; i < n; i++) scooter(M, (i - (n - 1) / 2) * 0.72, (i % 3 - 1) * 0.06, Math.PI / 2 + (i % 2 ? 0.1 : -0.08), pal[(i * 3 + Math.floor(it.seed * 5)) % pal.length]);
    M.shadow(-(n * 0.72) / 2 - 0.1, (n * 0.72) / 2 + 0.1, -0.85, 0.85, 0.9);
  },
  bikes(M, it) {
    // bicycles: parked side by side along a wall, or nose-in at a rack (Dutch omafietsen, Japanese mamachari with
    // baskets)
    const n = Math.min(it.n || 1, 6), rack = it.v === 'rack';
    const pal = it.cols.length ? it.cols : [[60, 60, 64]];
    const dutch = it.style === 'dutch', basket = it.style === 'mamachari';
    for (let i = 0; i < n; i++) {
      const col = pal[(i * 5 + Math.floor(it.seed * 7)) % pal.length];
      if (rack) bicycle(M, (i - (n - 1) / 2) * 0.6, 0.75, Math.PI / 2 + 0.22 + (i % 2) * 0.1, col, { dutch, basket });
      else bicycle(M, (i - (n - 1) / 2) * 1.0 + (i % 2) * 0.15, 0.28 + (i % 2) * 0.3, (i % 2 ? Math.PI : 0) + 0.12 * ((i % 3) - 1), col, { dutch, basket });
    }
    if (rack) { const e = ((n - 1) / 2) * 0.6 + 0.3; M.box(-e, e, 0.36, 0.41, 1.32, 1.37, STEEL, { bottom: true }); for (const a of [-e, e]) M.box(a - 0.025, a + 0.025, M.base, 0.41, 1.32, 1.37, STEEL, { top: false }); }
    M.shadow(rack ? -((n - 1) / 2) * 0.6 - 0.35 : -(n * 0.55), rack ? ((n - 1) / 2) * 0.6 + 0.35 : n * 0.55, rack ? 0 : -0.3, rack ? 1.6 : 0.9, 0.7);
  },
  generator(M, it) {
    const col = c0(it, [230, 180, 40]);
    M.rbox(-0.6, 0.6, M.base, 0.85, -0.38, 0.38, col, { ch: 0.05, front: 'grille', frontCol: K(col, 1.0), top: false });
    M.rbox(-0.62, 0.62, 0.85, 0.92, -0.4, 0.4, K(col, 0.8), { ch: 0.05 });
    M.fine(() => { M.lathe(0.45, -0.2, [[0.04, 0.92], [0.04, 1.25], [0.05, 1.28]], 4, DARK); M.box(-0.5, -0.2, 0.92, 0.98, -0.2, 0.2, IRON); M.wire([-0.6, 0.4, 0.38], [-1.6, 0.05, 0.6], 0.1, 0.015, IRON, 3); });
    M.solid(-0.6, 0.6, 0, 0.92, -0.38, 0.38);
    M.shadow(-0.75, 0.75, -0.5, 0.5);
  },
  speedbump(M, it) {
    M.shadow(null);
    const L = (it.len || 6) / 2;
    const y = 0.07, d = 0.45, top = 0.18;
    M.face([[-L, M.base + 0.04, -d], [L, M.base + 0.04, -d], [L, y, -top], [-L, y, -top]], [0, 0.9, -0.4], [255, 255, 255], 'hazard', { ao: false });
    M.face([[-L, y, -top], [L, y, -top], [L, y, top], [-L, y, top]], [0, 1, 0], [255, 255, 255], 'hazard', { ao: false });
    M.face([[L, M.base + 0.04, d], [-L, M.base + 0.04, d], [-L, y, top], [L, y, top]], [0, 0.9, 0.4], [255, 255, 255], 'hazard', { ao: false });
  },
  watertank(M, it) {
    const col = c0(it, [60, 120, 70]), r = sz(it, 0, 0.8, 2.6, 1.6) / 2, h = sz(it, 2, 1.0, 2.6, 1.8);
    M.box(-r - 0.1, r + 0.1, M.base, 0.25, -r - 0.1, r + 0.1, CONCRETE);
    M.cyl(0, 0, 0.25, 0.25 + h, r, r, 8, col, { top: false, uv: 'ribs' });
    M.lathe(0, 0, [[r * 1.02, 0.25 + h], [r * 0.8, 0.33 + h], [0.2, 0.42 + h], [0.18, 0.5 + h], [0, 0.52 + h]], 8, K(col, 0.95));
    M.box(r * 0.7, r * 0.7 + 0.05, 1.0, 0.4 + h, -0.03, 0.03, GREY, { top: false });
    M.solid(-r, r, 0, 0.25 + h, -r, r);
    M.shadow(-r - 0.25, r + 0.25, -r - 0.25, r + 0.25);
  },
  fountain(M, it) {
    const col = c0(it, [40, 80, 60]), v = it.v;
    if (v === 'wallace') {
      // the Wallace fountain: a plinth, four caryatids holding up a domed canopy, a jet of water in the middle
      const g = col[0] + col[1] + col[2] > 300 ? [31, 77, 58] : col, hi = K(g, 1.3);
      M.lathe(0, 0, [[0.45, M.base], [0.45, 0.2], [0.34, 0.3], [0.37, 0.66]], 6, g, { rot: Math.PI / 6 });
      for (const [a, c] of [[0, -0.24], [0.24, 0], [0, 0.24], [-0.24, 0]]) {
        M.lathe(a, c, [[0.12, 0.66], [0.13, 0.9], [0.08, 1.6], [0.07, 1.76]], 4, g, { cap: false, rot: 0.3 });
        M.blob(a, 1.86, c, 0.07, 0.1, hi);
      }
      M.fine(() => M.lathe(0, 0, [[0.025, 0.66], [0.025, 2.0]], 4, [200, 226, 240], { cap: false, k: 1.2 }));
      M.lathe(0, 0, [[0.44, 1.98], [0.46, 2.12], [0.38, 2.28], [0.2, 2.46], [0, 2.62]], 8, g, { cols: [hi, g, hi, g] });
      M.solid(-0.45, 0.45, 0, 0.4, -0.45, 0.45); M.pole(0, 0, 0.32, 2.15);
      M.shadow(-0.6, 0.6, -0.6, 0.6);
    } else if (v === 'nasone') {
      M.lathe(0, 0, [[0.21, M.base], [0.2, 0.9], [0.22, 0.95], [0.21, 1.05], [0.12, 1.12], [0, 1.14]], 6, [90, 94, 90], { rot: 0.3 });
      M.box(-0.03, 0.03, 0.7, 0.76, 0.15, 0.45, [90, 94, 90]);
      M.card(0, 0.44, 0.1, 0.72, 0.025, 1, 0, [200, 220, 236], 'awhite');
      M.box(-0.3, 0.3, M.base, 0.05, 0.2, 0.6, [80, 80, 78], { top: true });
      M.pole(0, 0, 0.2, 1.1);
      M.shadow(-0.35, 0.35, -0.3, 0.65);
    } else if (v === 'sabil') {
      // a Moroccan wall fountain: a zellige panel in a carved frame, a horseshoe arch, a tiled basin
      M.box(-0.75, 0.75, M.base, 2.5, 0, 0.12, [240, 236, 226], { uv: { f: 'tiles' }, cols: { f: [255, 255, 255] } });
      M.box(-0.82, 0.82, 2.5, 2.7, 0, 0.28, [200, 170, 120], { bottom: true });
      M.face([[-0.82, 2.7, 0.28], [0.82, 2.7, 0.28], [0.82, 2.82, 0], [-0.82, 2.82, 0]], [0, 0.8, 0.6], [60, 110, 70], null, { ao: false });
      M.box(-0.45, 0.45, 0.5, 1.95, 0.12, 0.14, [255, 255, 255], { uv: { f: 'niche' }, top: false });
      M.box(-0.6, 0.6, M.base, 0.55, 0.12, 0.55, [255, 255, 255], { uv: { f: 'tiles' }, cols: { t: [150, 176, 180] } });
      M.fine(() => { M.box(-0.03, 0.03, 1.1, 1.16, 0.14, 0.3, BRASS); M.card(0, 0.28, 0.55, 1.1, 0.02, 1, 0, [200, 226, 240], 'awhite'); });
      M.solid(-0.6, 0.6, 0, 0.55, 0.12, 0.55);
      M.shadow(-0.8, 0.8, 0, 0.75);
    } else if (v === 'pump') {
      // an India Mark II hand pump on a concrete apron
      M.box(-0.6, 0.6, M.base, 0.12, -0.6, 0.6, CONCRETE);
      M.lathe(0, 0, [[0.11, 0.12], [0.09, 0.2], [0.09, 0.85], [0.12, 0.9], [0.12, 1.0], [0.06, 1.05]], 6, col);
      M.box(-0.03, 0.03, 0.9, 0.96, -0.75, 0.05, col);
      M.box(-0.035, 0.035, 0.62, 0.72, 0.05, 0.32, col);
      M.pole(0, 0, 0.1, 1.0);
      M.shadow(-0.75, 0.75, -0.75, 0.75);
    } else if (v === 'basin') {
      // a piazza / village fountain: a round stone basin with water, a column with a bowl and a spout
      const st = it.cols[0] || STONE;
      M.lathe(0, 0, [[1.3, M.base], [1.32, 0.45], [1.22, 0.5], [1.2, 0.12]], 12, st, { cap: false });
      M.lathe(0, 0, [[1.2, 0.36], [0, 0.36]], 12, [90, 140, 160], { cap: false, k: 1.05 });
      M.lathe(0, 0, [[0.22, 0.36], [0.16, 1.2], [0.6, 1.32], [0.62, 1.4], [0.12, 1.42], [0.08, 1.8], [0.14, 1.9], [0, 1.98]], 8, st);
      M.fine(() => M.lathe(0, 0, [[0.5, 1.41], [0, 1.41]], 8, [100, 150, 170], { cap: false }));
      M.solid(-1.25, 1.25, 0, 0.5, -0.5, 0.5); M.solid(-0.5, 0.5, 0, 0.5, -1.25, 1.25);
      M.shadow(-1.5, 1.5, -1.5, 1.5);
    } else if (v === 'trough') {
      // an Alpine village fountain: a long wooden or stone trough, a post with a pipe
      const st = it.cols[0] || [150, 110, 70];
      M.box(-1.1, 1.1, M.base, 0.7, -0.35, 0.35, st, { top: false, uv: { f: 'wood', b: 'wood' }, cols: { f: K(st, 1.6), b: K(st, 1.6) } });
      M.box(-1.04, 1.04, 0.6, 0.62, -0.29, 0.29, [90, 140, 160], { top: true });
      for (const [a0, a1, c0_, c1_] of [[-1.1, 1.1, 0.29, 0.35], [-1.1, 1.1, -0.35, -0.29], [-1.1, -1.04, -0.35, 0.35], [1.04, 1.1, -0.35, 0.35]]) M.box(a0, a1, 0.62, 0.72, c0_, c1_, K(st, 0.9));
      M.box(-1.32, -1.1, M.base, 1.5, -0.12, 0.12, K(st, 0.85));
      M.fine(() => { M.box(-1.1, -0.82, 1.1, 1.15, -0.03, 0.03, BRASS); M.card(-0.84, 0, 0.62, 1.1, 0.02, 0, 1, [200, 226, 240], 'awhite'); M.card(0.6, 0.35, 0.72, 1.0, 0.18, 1, 0, [255, 255, 255], 'flowers'); });
      M.solid(-1.1, 1.1, 0, 0.72, -0.35, 0.35);
      M.shadow(-1.45, 1.3, -0.5, 0.5);
    } else {
      M.lathe(0, 0, [[0.12, M.base], [0.11, 0.9], [0.14, 0.95]], 6, col);
      M.box(-0.2, 0.2, 0.8, 0.86, 0.05, 0.3, col, { bottom: true });
      M.pole(0, 0, 0.12, 0.95);
      M.shadow(-0.25, 0.25, -0.25, 0.35);
    }
  },
  column(M, it) {
    // an advertising column (Morris / Litfass): a base, two tiers of posters, a cornice, a scalloped dome
    const col = c0(it, [30, 76, 56]), r = sz(it, 0, 0.9, 1.6, 1.25) / 2, h = sz(it, 2, 2.6, 4.2, 3.4) - 0.7;
    const gcol = col[0] + col[1] + col[2] > 330 ? [31, 77, 58] : col, hi = K(gcol, 1.35), mid = 0.25 + (h - 0.25) * 0.5;
    M.lathe(0, 0, [[r * 1.12, M.base], [r * 1.12, 0.12], [r * 1.04, 0.18], [r * 1.04, 0.25]], 8, gcol, { cap: false });
    const tints = [[250, 212, 110], [236, 150, 128], [150, 192, 228], [246, 242, 228], [170, 212, 160], [232, 172, 204], [255, 186, 90], [196, 196, 232]];
    M.cyl(0, 0, 0.25, mid - 0.04, r, r, 8, [255, 255, 255], { top: false, uv: 'poster', uvPer: true, segCols: tints });
    M.cyl(0, 0, mid - 0.04, mid + 0.04, r * 1.03, r * 1.03, 8, gcol, { top: false, bottom: true });
    M.cyl(0, 0, mid + 0.04, h, r, r, 8, [255, 255, 255], { top: false, uv: 'poster', uvPer: true, rot: Math.PI / 8, segCols: [...tints.slice(3), ...tints.slice(0, 3)] });
    M.lathe(0, 0, [[r, h], [r * 1.16, h + 0.06], [r * 1.16, h + 0.2], [r * 1.04, h + 0.24], [r * 0.95, h + 0.42], [r * 0.72, h + 0.62], [r * 0.32, h + 0.78], [0.08, h + 0.84]], 8, gcol, { cols: [gcol, gcol, hi, gcol, hi, gcol, gcol] });
    M.blob(0, h + 0.92, 0, 0.08, 0.12, gcol);
    M.solid(-r * 0.9, r * 0.9, 0, h + 0.18, -r * 0.9, r * 0.9);
    M.shadow(-r * 1.4, r * 1.4, -r * 1.4, r * 1.4);
  },
  bandstand(M, it) {
    const r = it.r || 3.6, col = c0(it, [240, 236, 226]), roof = c1(it, [60, 110, 80]);
    M.cyl(0, 0, M.base, 0.9, r, r, 8, col, { rot: Math.PI / 8 });
    M.cyl(0, 0, 0.9, 1.0, r * 1.04, r * 1.04, 8, K(col, 0.9), { rot: Math.PI / 8, bottom: true });
    for (let k = 0; k < 8; k++) { const an = Math.PI / 8 + (k / 8) * Math.PI * 2; M.cyl(Math.cos(an) * r * 0.92, Math.sin(an) * r * 0.92, 1.0, 4.0, 0.09, 0.08, 4, col, { top: false, rot: an }); }
    M.fine(() => { for (let k = 0; k < 8; k++) { const a0 = Math.PI / 8 + (k / 8) * Math.PI * 2, a1 = a0 + Math.PI / 4; if (k === 2) continue; M.wire([Math.cos(a0) * r * 0.92, 1.9, Math.sin(a0) * r * 0.92], [Math.cos(a1) * r * 0.92, 1.9, Math.sin(a1) * r * 0.92], 0, 0.03, K(col, 0.9), 1); } });
    M.cyl(0, 0, 4.0, 4.25, r * 1.08, r * 1.08, 8, col, { rot: Math.PI / 8, top: false, bottom: true });
    M.lathe(0, 0, [[r * 1.1, 4.25], [r * 0.8, 4.6], [r * 0.45, 5.1], [0.25, 5.4], [0, 5.45]], 8, roof, { rot: Math.PI / 8 });
    M.blob(0, 5.6, 0, 0.18, 0.25, GOLD);
    const q = r * 0.92;
    M.solid(-q, q, 0, 1.0, -q * 0.41, q * 0.41); M.solid(-q * 0.41, q * 0.41, 0, 1.0, -q, q);
    M.box(-0.8, 0.8, M.base, 0.3, q, q + 0.8, K(col, 0.95)); M.box(-0.8, 0.8, 0.3, 0.6, q, q + 0.45, K(col, 0.95));
    M.solid(-0.8, 0.8, 0, 0.3, q, q + 0.8); M.solid(-0.8, 0.8, 0, 0.6, q - 0.2, q + 0.45);
    for (let k = 0; k < 8; k++) { const an = Math.PI / 8 + (k / 8) * Math.PI * 2; M.pole(Math.cos(an) * r * 0.92, Math.sin(an) * r * 0.92, 0.1, 4.0); }
    M.shadow(-r - 0.3, r + 0.3, -r - 0.3, r + 1.0);
  },
  policebox(M, it) {
    // a kōban: a cream box with a red lamp over the door, a flat roof with a deep eave, a glazed front
    const w = 3.2, d = 3.0, h = 3.4, wall = [214, 208, 196];
    M.box(-w / 2, w / 2, M.base, h, -d / 2, d / 2, wall, { top: false, uv: { f: 'koban' }, cols: { f: [255, 255, 255] } });
    M.rbox(-w / 2 - 0.3, w / 2 + 0.3, h, h + 0.2, -d / 2 - 0.2, d / 2 + 0.6, [120, 120, 118], { ch: 0.1 });
    M.lathe(0, d / 2 + 0.45, [[0.08, h - 0.5], [0.15, h - 0.42], [0.15, h - 0.28], [0.06, h - 0.2]], 6, [240, 30, 30], { k: 1.3 });
    M.solid(-w / 2, w / 2, 0, h + 0.2, -d / 2, d / 2);
    M.shadow(-w / 2 - 0.3, w / 2 + 0.3, -d / 2 - 0.3, d / 2 + 0.6);
  },
  mirror(M, it) {
    // a convex traffic mirror: an orange post, a round mirror in an orange rim with a visor
    const col = c0(it, [255, 110, 0]);
    M.lathe(0, 0, [[0.045, M.base], [0.04, 2.6]], 4, col, { cap: true });
    M.box(-0.03, 0.03, 2.5, 2.56, 0, 0.18, col);
    const r = 0.38, y = 2.6, cc = 0.22, n = 8;
    for (let s = 0; s < n; s++) {
      const a0 = s / n * Math.PI * 2, a1 = (s + 1) / n * Math.PI * 2;
      const P = (a, rr = r) => [Math.cos(a) * rr, y + Math.sin(a) * rr, cc];
      M.tri([P(a0, r * 0.88), P(a1, r * 0.88), [0, y, cc + 0.07]], [0, 0, 1], [176, 200, 224], { k: 1.25, ao: false, ns: [[Math.cos(a0) * 0.5, Math.sin(a0) * 0.5, 0.8], [Math.cos(a1) * 0.5, Math.sin(a1) * 0.5, 0.8], [0, 0, 1]] });
      M.face([P(a0, r * 0.88), P(a1, r * 0.88), P(a1), P(a0)].map((p) => [p[0], p[1], p[2] + 0.005]), [0, 0, 1], col, null, { ao: false });
      M.tri([P(a1), P(a0), [0, y, cc - 0.03]], [0, 0, -1], K(col, 0.8), { ao: false });
    }
    M.fine(() => M.face([[-r, y + r * 0.8, cc + 0.02], [r, y + r * 0.8, cc + 0.02], [r * 0.9, y + r * 0.9, cc + 0.15], [-r * 0.9, y + r * 0.9, cc + 0.15]], [0, 0.6, 0.8], col, null, { dbl: true, ao: false }));
    M.pole(0, 0, 0.06, 2.6);
    M.shadow(-0.12, 0.12, -0.12, 0.12, 0.7);
  },
  vending(M, it) {
    // a drinks vending machine (rows: it.n machines side by side, a recycling bin at the end): the cabinet in the
    // body colour, the lit front from the detail atlas, a top header, a dark plinth
    const n = Math.max(1, Math.min(it.n || 1, 4));
    const pal = it.cols.length ? it.cols : [[236, 236, 232], [200, 40, 40], [40, 90, 180], [230, 230, 226]];
    const W = 0.94;
    for (let i = 0; i < n; i++) {
      const a = (i - (n - 1) / 2) * (W + 0.04), body = pal[(i + Math.floor(it.seed * 4)) % pal.length];
      M.box(a - W / 2, a + W / 2, M.base, 0.08, -0.36, 0.34, [60, 62, 66], { top: false });
      M.rbox(a - W / 2, a + W / 2, 0.08, 1.83, -0.36, 0.36, body, { ch: 0.03, skipFront: true, top: false });
      M.box(a - W / 2 - 0.01, a + W / 2 + 0.01, 1.83, 1.9, -0.37, 0.37, K(body, 0.9));
      M.face([[a - W / 2 + 0.03, 0.08, 0.36], [a + W / 2 - 0.03, 0.08, 0.36], [a + W / 2 - 0.03, 1.83, 0.36], [a - W / 2 + 0.03, 1.83, 0.36]], [0, 0, 1], [255, 255, 255], 'vend2', { k: 1.12, ao: false });
      M.fine(() => plate(M, a - W / 2 + 0.03, a + W / 2 - 0.03, 1.72, 1.82, 0.362, body, null, { k: 1.1 }));
      M.solid(a - W / 2, a + W / 2, 0, 1.9, -0.36, 0.36);
    }
    if (it.v === 'row' || n > 1) {
      // the can / PET recycling bins beside the row
      const a = ((n - 1) / 2) * (W + 0.04) + W / 2 + 0.3;
      for (const [k, cc] of [[0, [60, 110, 200]], [1, [250, 250, 246]]]) { M.rbox(a + k * 0.42 - 0.18, a + k * 0.42 + 0.18, M.base, 0.78, -0.2, 0.2, cc, { ch: 0.04, top: false }); M.box(a + k * 0.42 - 0.19, a + k * 0.42 + 0.19, 0.78, 0.84, -0.21, 0.21, K(cc, 0.85)); M.fine(() => M.disc([a + k * 0.42, 0.65, 0.215], [0.07, 0, 0], [0, 0.07, 0], 6, [0, 0, 1], IRON)); }
    }
    const span = (n * (W + 0.04)) / 2 + (n > 1 || it.v === 'row' ? 0.9 : 0);
    M.shadow(-(n * (W + 0.04)) / 2 - 0.1, span, -0.45, 0.55);
  },
  gaspipe(M, it) {
    M.shadow(null);
    const col = c0(it, [230, 190, 30]), L = (it.len || 6) / 2, y = 2.3;
    M.box(-L, L, y, y + 0.08, 0.06, 0.14, col, { bottom: true, skip: 'b' });
    M.box(-L, -L + 0.08, M.base, y, 0.06, 0.14, col, { top: false, skip: 'b' });
    M.fine(() => { for (let a = -L + 1.5; a < L - 0.5; a += 2.2) M.box(a - 0.02, a + 0.02, y - 0.06, y, 0, 0.1, GREY, { top: false, skip: 'b' }); M.box(-L - 0.06, -L + 0.14, 0.9, 1.05, 0.04, 0.18, K(col, 0.85)); });
  },
  pots(M, it) {
    // a row of potted plants: terracotta (or glazed) pots turned on the lathe, leafy sprays, geraniums, or tall
    // jars
    const n = it.n || 1 + Math.floor(it.seed * 3);
    const jars = it.v === 'jars';
    for (let i = 0; i < n; i++) {
      const a = (i - (n - 1) / 2) * 0.55, r = 0.16 + ((i * 7 + Math.floor(it.seed * 10)) % 3) * 0.05, h = jars ? r * 3.2 : r * 2;
      const pc = it.cols[i % Math.max(1, it.cols.length)] || TERRA;
      if (jars) { M.lathe(a, 0, [[r * 0.6, M.base], [r * 1.05, h * 0.45], [r * 0.85, h * 0.85], [r * 0.5, h]], 5, pc, { cap: true }); continue; }
      M.lathe(a, 0, [[r * 0.72, M.base], [r * 0.95, h * 0.82], [r * 1.06, h]], 5, pc, { cols: [pc, K(pc, 1.08), [70, 52, 38]] });
      const fl = (i + Math.floor(it.seed * 4)) % 3 === 0 && it.v !== 'green';
      const fh = h + 0.3 + r * 1.6;
      M.card(a, 0, h - 0.08, fh, r * 1.5, 1, 0.35, fl ? [255, 255, 255] : [150, 220, 130], fl ? 'flowers' : 'leaves');
      M.card(a, 0, h - 0.08, fh * 0.95, r * 1.45, -0.35, 1, fl ? [240, 240, 240] : [130, 200, 115], fl ? 'flowers' : 'leaves');
    }
    M.shadow(-(n * 0.55) / 2, (n * 0.55) / 2, -0.32, 0.32, 0.8);
  },
  goods(M, it) {
    // shop goods spilling onto the pavement: crates of fruit on a stepped stand, sacks of spices / grain, a rack
    // of clothes, gas cylinders, stacks of water jugs
    const v = it.v;
    if (v === 'rack') {
      for (const a of [-0.7, 0.7]) M.cbox(a, 0, 0.025, 0.025, M.base, 1.6, STEEL, { top: false });
      for (const a of [-0.7, 0.7]) M.box(a - 0.2, a + 0.2, M.base, 0.04, -0.03, 0.03, STEEL);
      M.box(-0.75, 0.75, 1.55, 1.6, -0.025, 0.025, STEEL);
      for (let k = 0; k < 6; k++) M.card(-0.6 + k * 0.24, 0.02 * (k % 2), 0.6, 1.55, 0.14, 0.15, 1, it.cols[k % it.cols.length] || [[200, 60, 60], [60, 90, 170], [240, 200, 60], [240, 240, 236], [40, 40, 44], [90, 160, 110]][k], k % 2 ? 'shirt' : 'dress');
      M.shadow(-0.85, 0.85, -0.3, 0.3, 0.6);
      return;
    }
    if (v === 'sacks') {
      // open sacks with their tops rolled down: spices, grain, dates
      for (let k = 0; k < 3; k++) {
        const a = (k - 1) * 0.5;
        M.lathe(a, 0, [[0.2, M.base], [0.24, 0.25], [0.24, 0.54]], 5, [214, 196, 150], { cap: false });
        M.lathe(a, 0, [[0.23, 0.5], [0.03, 0.62]], 5, [[200, 70, 30], [230, 170, 40], [120, 80, 40], [200, 190, 160]][(k + Math.floor(it.seed * 4)) % 4]);
      }
      M.shadow(-0.85, 0.85, -0.32, 0.32, 0.8);
      return;
    }
    if (v === 'cylinders') {
      // LPG cylinders (MENA, Mexico, Africa): rounded tops, a collar, in a cluster
      const col = c0(it, [40, 90, 170]);
      for (let k = 0; k < 4; k++) { const a = (k % 2 - 0.5) * 0.4 + (k > 1 ? 0.15 : 0), c = (k > 1 ? -0.2 : 0.18); M.lathe(a, c, [[0.15, M.base], [0.16, 0.5], [0.08, 0.62], [0.04, 0.72]], 5, k % 2 ? col : K(col, 0.9)); }
      M.shadow(-0.5, 0.6, -0.45, 0.4);
      return;
    }
    if (v === 'jugs') {
      // stacked 20 L water jugs (garrafones): blue translucent bottles on their sides in a crate, two standing
      for (let k = 0; k < 3; k++) M.lathe(-0.4 + k * 0.4, 0, [[0.14, M.base], [0.15, 0.34], [0.05, 0.45], [0.04, 0.5]], 5, [90, 150, 210], { k: 1.05 });
      for (let k = 0; k < 2; k++) M.lathe(-0.2 + k * 0.4, 0, [[0.14, 0.5], [0.15, 0.84], [0.05, 0.95], [0.04, 1.0]], 5, [100, 160, 220], { k: 1.05 });
      M.shadow(-0.65, 0.65, -0.25, 0.25);
      return;
    }
    M.box(-0.75, 0.75, M.base, 0.4, -0.3, 0.3, WOOD, { uv: { f: 'crate', l: 'crate', r: 'crate' }, cols: { f: [255, 255, 255], l: [255, 255, 255], r: [255, 255, 255] } });
    const fr = it.v === 'veg' ? 'veg' : 'fruit';
    M.box(-0.72, 0.72, 0.4, 0.55, -0.28, 0.28, [255, 255, 255], { uv: { t: fr, f: 'crate', b: 'crate', l: 'crate', r: 'crate' }, taper: 0.1 });
    M.fine(() => M.box(-0.68, 0.68, 0.55, 0.64, -0.22, 0.1, [255, 255, 255], { uv: { t: fr, f: fr, b: fr, l: fr, r: fr }, taper: 0.15, k: 0.92 }));
    M.shadow(-0.85, 0.85, -0.38, 0.38);
  },
  carpets(M, it) {
    // rugs hung on the facade: kilims from the detail atlas, a rail with rings
    M.shadow(null);
    const n = it.n || 2;
    for (let i = 0; i < n; i++) {
      const a = (i - (n - 1) / 2) * 1.3, y0 = 0.9 + (i % 2) * 0.25, y1 = y0 + 1.6 + (i % 3) * 0.2;
      M.face([[a - 0.55, y0, 0.05], [a + 0.55, y0, 0.05], [a + 0.55, y1, 0.07], [a - 0.55, y1, 0.07]], [0, 0, 1], [255, 255, 255], i % 3 === 1 ? 'carpet2' : 'kilim', { ao: false });
      M.fine(() => M.box(a - 0.6, a + 0.6, y1, y1 + 0.04, 0.02, 0.09, WOOD));
    }
  },
  playground(M, it) {
    const cols = it.cols.length ? it.cols : [[220, 50, 40], [240, 200, 40], [40, 110, 200], [60, 160, 80]];
    for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) M.lathe(a * 0.8, c * 0.8, [[0.045, M.base], [0.045, 1.8]], 5, cols[0], { cap: true });
    for (let k = 0; k < 3; k++) { const y = 0.6 + k * 0.6; M.box(-0.8, 0.8, y - 0.03, y + 0.03, -0.83, -0.77, cols[(k + 1) % cols.length], { bottom: true }); M.box(-0.8, 0.8, y - 0.03, y + 0.03, 0.77, 0.83, cols[(k + 1) % cols.length], { bottom: true }); }
    M.box(-0.85, 0.85, 1.8, 1.86, -0.85, 0.85, cols[1 % cols.length], { bottom: true });
    M.face([[-0.25, 1.2, 0.85], [0.25, 1.2, 0.85], [0.25, M.base + 0.05, 2.4], [-0.25, M.base + 0.05, 2.4]].reverse(), [0, 0.7, 0.7], cols[2 % cols.length], null, { dbl: true, ao: false });
    M.box(-0.3, 0.3, 1.2, 1.26, 0.8, 0.9, cols[2 % cols.length]);
    for (const s of [-1, 1]) { M.face([[2.0, M.base, s * 0.6], [2.0, 2.2, 0], [2.06, 2.2, 0], [2.06, M.base, s * 0.6]], [0, 0, s], cols[3 % cols.length], null, { dbl: true }); M.face([[4.0, M.base, s * 0.6], [4.0, 2.2, 0], [4.06, 2.2, 0], [4.06, M.base, s * 0.6]], [0, 0, s], cols[3 % cols.length], null, { dbl: true }); }
    M.box(2.0, 4.06, 2.15, 2.22, -0.04, 0.04, STEEL, { bottom: true });
    for (const a of [2.6, 3.45]) { M.face([[a, 0.45, 0], [a, 2.15, 0], [a + 0.02, 2.15, 0], [a + 0.02, 0.45, 0]], [0, 0, 1], DARK, null, { dbl: true, ao: false }); M.box(a - 0.2, a + 0.22, 0.42, 0.47, -0.12, 0.12, cols[0], { bottom: true }); }
    M.solid(-0.85, 0.85, 1.75, 1.86, -0.85, 0.85);
    for (const [a, c] of [[-0.8, -0.8], [0.8, -0.8], [0.8, 0.8], [-0.8, 0.8]]) M.pole(a, c, 0.06, 1.8);
    M.shadow(-1.1, 4.2, -1.0, 1.0, 0.7);
  },
  carpetrack(M, it) {
    const col = c0(it, [70, 110, 90]);
    for (const a of [-1.2, 1.2]) M.lathe(a, 0, [[0.04, M.base], [0.04, 1.9]], 4, col, { cap: true });
    M.box(-1.25, 1.25, 1.85, 1.92, -0.03, 0.03, col, { bottom: true });
    M.box(-1.2, 1.2, 1.2, 1.25, -0.02, 0.02, col, { bottom: true });
    if (it.seed < 0.5) M.face([[-0.7, 0.75, 0.04], [0.7, 0.75, 0.04], [0.7, 1.88, 0.04], [-0.7, 1.88, 0.04]], [0, 0, 1], [255, 255, 255], 'carpet2', { dbl: true, ao: false });
    for (const a of [-1.2, 1.2]) M.pole(a, 0, 0.06, 1.9);
    M.shadow(-1.3, 1.3, -0.2, 0.2, 0.6);
  },
  animal(M, it) {
    const v = it.v, col = c0(it, [180, 150, 110]);
    if (v === 'cat') { quadruped(M, 0.5, 0.3, col, { head: 0.15, sit: it.seed < 0.45, lie: it.seed >= 0.45 && it.seed < 0.7, tailUp: true, snout: 0.12, belly: it.cols[1] || null }); M.shadow(-0.15, 0.15, -0.3, 0.3, 0.8); }
    else if (v === 'dog') { quadruped(M, 0.8, 0.52, col, { head: 0.22, sit: it.seed < 0.3, lie: it.seed >= 0.3 && it.seed < 0.5, spots: it.cols[1] || null, ears: it.seed > 0.7 ? 'up' : 'flop', snout: 0.55 }); M.shadow(-0.25, 0.25, -0.5, 0.55, 0.8); }
    else if (v === 'goat') { quadruped(M, 0.95, 0.6, col, { head: 0.22, horns: [120, 110, 90], tailUp: true, ears: 'flop', snout: 0.5, spots: it.cols[1] || null }); M.fine(() => M.tri([[-0.03, 0.62, 0.78], [0.03, 0.62, 0.78], [0, 0.5, 0.74]], [0, 0, 1], K(col, 0.6))); M.shadow(-0.25, 0.25, -0.55, 0.6, 0.8); }
    else if (v === 'sheep') { quadruped(M, 1.0, 0.62, col, { head: 0.2, ears: 'flop' }); M.shadow(-0.3, 0.3, -0.55, 0.6, 0.8); }
    else if (v === 'cow') { quadruped(M, 1.9, 1.25, col, { head: 0.42, horns: [200, 190, 160], hump: true, ears: 'flop', snout: 0.45, lie: it.seed > 0.65 }); M.fine(() => { if (it.seed <= 0.65) M.face([[-0.05, 0.7, 1.0], [0.05, 0.7, 1.0], [0.05, 1.15, 1.08], [-0.05, 1.15, 1.08]], [1, 0, 0], K(col, 0.9), null, { dbl: true, ao: false }); }); M.solid(-0.35, 0.35, 0, 1.3, -0.95, 0.95); M.shadow(-0.5, 0.5, -1.1, 1.2); }
    else if (v === 'donkey') { quadruped(M, 1.3, 0.95, col, { head: 0.35, ears: 'up' }); M.solid(-0.25, 0.25, 0, 1.0, -0.65, 0.65); M.shadow(-0.35, 0.35, -0.75, 0.85); }
    else if (v === 'pig') { quadruped(M, 0.9, 0.55, col, { head: 0.25, snout: 0.25, ears: 'flop' }); M.shadow(-0.3, 0.3, -0.5, 0.6); }
    else if (v === 'monkey') {
      // a macaque sitting on its haunches: a rounded body, a pale face, long arms, a tail
      const fur = col, face = [230, 180, 160];
      M.lathe(0, 0, [[0.12, M.base], [0.16, 0.12], [0.14, 0.3], [0.08, 0.4], [0, 0.42]], 6, fur);
      M.blob(0, 0.48, 0.03, 0.1, 0.09, fur);
      M.fine(() => { M.box(-0.06, 0.06, 0.43, 0.52, 0.1, 0.13, face); for (const s of [-1, 1]) M.box(s * 0.13 - 0.03, s * 0.13 + 0.03, M.base, 0.3, 0.04, 0.1, K(fur, 0.85)); M.face([[-0.02, 0.05, -0.15], [0.02, 0.05, -0.15], [0.02, 0.02, -0.5], [-0.02, 0.02, -0.5]], [0, 1, 0], K(fur, 0.8), null, { dbl: true, ao: false }); });
      M.shadow(-0.2, 0.2, -0.2, 0.2, 0.7);
    } else if (v === 'iguana') { M.box(-0.1, 0.1, M.base, 0.12, -0.45, 0.45, [100, 140, 80], { taper: 0.4 }); M.shadow(-0.12, 0.12, -0.5, 0.5, 0.6); }
    else {
      // birds: chickens, or a flock of pigeons / crows pecking (body, head, tail, beak, legs as a dark wedge)
      const pig = v === 'pigeon', crow = v === 'crow';
      const n = v === 'chicken' ? 2 + Math.floor(it.seed * 3) : 4 + Math.floor(it.seed * 4);
      const s = v === 'chicken' ? 1 : pig ? 0.9 : 1.0; // (pigeons a little larger than life: read as birds at Mario scale)
      for (let i = 0; i < n; i++) {
        const ang = i * 2.4 + it.seed * 9, rr = i ? 0.25 + 0.5 * ((i * 0.37) % 1) : 0;
        const a = Math.cos(ang) * rr * (v === 'chicken' ? 1.2 : 1.6), c = Math.sin(ang) * rr * (v === 'chicken' ? 1.2 : 1.6);
        const cc = crow ? [34, 34, 40] : it.cols[i % it.cols.length] || col, yaw = ang * 1.7;
        const F = subFrame(a, c, yaw), peck = (i % 3) === 1;
        // chunky low-poly birds (a tapered body, a head, a tail fan, a beak): ~30 triangles, read at Mario scale
        const S = (x) => x * s;
        fbox(M, F, S(-0.13), S(0.1), S(0.06), S(0.2), S(-0.065), S(0.065), cc, { taper: 0.35 });
        const hx = peck ? S(0.13) : S(0.1), hy = peck ? S(0.04) : S(0.2);
        fbox(M, F, hx, hx + S(0.07), hy, hy + S(0.07), S(-0.035), S(0.035), pig ? [104, 108, 124] : K(cc, 0.95), { taper: 0.2 });
        if (pig) M.fine(() => fbox(M, F, S(0.06), S(0.11), S(0.15), S(0.21), S(-0.045), S(0.045), [110, 150, 128], { top: false }));
        const bk0 = F(hx + S(0.07), hy + S(0.03), 0), bk1 = F(hx + S(0.11), hy + S(0.02), 0);
        M.tri([[bk0[0], bk0[1] + S(0.015), bk0[2]], [bk1[0], bk1[1], bk1[2]], [bk0[0], bk0[1] - S(0.01), bk0[2]]], [0, 0, 1], v === 'chicken' ? [230, 170, 40] : crow ? [20, 20, 22] : [70, 64, 60], { ao: false });
        const t0 = F(S(-0.12), S(0.15), 0), t1 = F(S(-0.26), S(0.2), S(0.05)), t2 = F(S(-0.26), S(0.2), S(-0.05));
        M.tri([t0, t1, t2], [0, 1, 0], K(cc, 0.75), { ao: false });
        M.tri([t0, t2, t1], [0, -1, 0], K(cc, 0.6), { ao: false });
        if (v === 'chicken') M.fine(() => { const cm = F(hx + S(0.03), hy + S(0.07), 0); M.cbox(cm[0], cm[2], 0.015, 0.03, cm[1], cm[1] + 0.05, [220, 30, 30]); });
        M.fine(() => { const l0 = F(0, 0, 0); strip(M, (x, y, z) => [l0[0] + x, y, l0[2] + z], 0, M.base, 0, S(0.07), 0.02, pig ? [200, 90, 90] : [200, 160, 60]); });
      }
      M.shadow(-0.7, 0.7, -0.7, 0.7, 0.35);
    }
  },
  shadesail(M, it) {
    const w = sz(it, 0, 4, 10, 6) / 2, d = sz(it, 1, 3, 8, 4.5) / 2, col = c0(it, [236, 230, 214]);
    const P = [[-w, 3.2, -d], [w, 3.6, -d], [w, 2.9, d], [-w, 3.5, d]];
    for (const [a, y, c] of P) { M.lathe(a, c, [[0.08, M.base], [0.06, 0.1], [0.05, y + 0.1]], 4, [200, 200, 196], { cap: true }); M.pole(a, c, 0.08, y); }
    // the sail: a slightly sagging membrane (a centre point lower), the hem darker
    const Cm = [0, (3.2 + 3.6 + 2.9 + 3.5) / 4 - 0.3, 0];
    for (let k = 0; k < 4; k++) { const p = P[k].map((v, i) => (i === 1 ? v : v * 0.97)), q = P[(k + 1) % 4].map((v, i) => (i === 1 ? v : v * 0.97)); M.tri([p, q, Cm], [0, 1, 0], k % 2 ? col : K(col, 0.95), { ao: false }); M.tri([q, p, Cm], [0, -1, 0], K(col, 0.7), { ao: false }); }
    M.shadow(-w * 0.85, w * 0.85, -d * 0.85, d * 0.85, 0.5);
  },
  belisha(M, it) {
    // a Belisha beacon: a black-and-white striped pole, an amber globe on a cap
    M.cyl(0, 0, M.base, 2.4, 0.06, 0.06, 6, [255, 255, 255], { top: false, uv: 'band' });
    M.lathe(0, 0, [[0.08, 2.38], [0.08, 2.44], [0.05, 2.46]], 6, IRON, { cap: false });
    M.lathe(0, 0, [[0.06, 2.46], [0.15, 2.52], [0.17, 2.62], [0.14, 2.72], [0.06, 2.78], [0, 2.8]], 6, [255, 170, 20], { k: 1.35 });
    M.pole(0, 0, 0.08, 2.4);
    M.shadow(-0.15, 0.15, -0.15, 0.15, 0.7);
  },
  memorial(M, it) {
    const col = c0(it, STONE), h = sz(it, 2, 2.5, 7, 4);
    M.box(-0.9, 0.9, M.base, 0.4, -0.9, 0.9, K(col, 0.9));
    M.box(-0.7, 0.7, 0.4, 0.5, -0.7, 0.7, K(col, 0.95));
    M.rbox(-0.55, 0.55, 0.5, 1.4, -0.55, 0.55, col, { ch: 0.05 });
    if (it.v === 'cross') { M.box(-0.12, 0.12, 1.4, 1.4 + h * 0.7, -0.12, 0.12, col); M.box(-0.45, 0.45, 1.4 + h * 0.45, 1.4 + h * 0.55, -0.12, 0.12, col, { bottom: true }); }
    else { M.box(-0.35, 0.35, 1.4, 1.4 + h * 0.75, -0.35, 0.35, col, { taper: 0.4, top: false }); M.cyl(0, 0, 1.4 + h * 0.75, 1.6 + h * 0.75 + 0.3, 0.3, 0, 4, col, { rot: Math.PI / 4 }); }
    M.fine(() => { plate(M, -0.35, 0.35, 0.7, 1.15, 0.551, [70, 66, 60]); M.card(0, 0.75, 0.4, 0.7, 0.35, 1, 0, [255, 255, 255], 'flowers'); });
    M.solid(-0.9, 0.9, 0, 0.4, -0.9, 0.9); M.solid(-0.55, 0.55, 0, 1.4, -0.55, 0.55);
    M.shadow(-1.1, 1.1, -1.1, 1.1);
  },
  hoop(M, it) {
    M.lathe(0, 0, [[0.05, M.base], [0.05, 3.05]], 4, DARK, { cap: true });
    M.box(-0.03, 0.03, 2.85, 2.95, 0, 0.35, DARK);
    M.box(-0.55, 0.55, 2.75, 3.5, 0.35, 0.39, WHITE, { bottom: true });
    M.fine(() => plate(M, -0.18, 0.18, 2.95, 3.2, 0.391, [220, 60, 40]));
    for (let k = 0; k < 6; k++) { const a0 = k / 6 * Math.PI * 2, a1 = (k + 1) / 6 * Math.PI * 2; M.face([[Math.cos(a0) * 0.22, 3.05, 0.62 + Math.sin(a0) * 0.22], [Math.cos(a1) * 0.22, 3.05, 0.62 + Math.sin(a1) * 0.22], [Math.cos(a1) * 0.22, 3.08, 0.62 + Math.sin(a1) * 0.22], [Math.cos(a0) * 0.22, 3.08, 0.62 + Math.sin(a0) * 0.22]], [Math.cos((a0 + a1) / 2), 0, Math.sin((a0 + a1) / 2)], [230, 100, 30], null, { dbl: true, ao: false }); }
    M.pole(0, 0, 0.07, 3.0);
    M.shadow(-0.15, 0.15, -0.15, 0.15, 0.7);
  },
  lanterns(M, it) {
    // chōchin: a pair of paper lanterns beside a doorway, ribbed (a lathe in light and dark bands), black caps,
    // hung from short brackets
    M.shadow(null);
    const col = c0(it, [210, 40, 40]), lt = K(col, 1.0), dk = K(col, 0.86);
    for (const a of [-0.9, 0.9]) {
      M.box(a - 0.02, a + 0.02, 2.36, 2.42, 0, 0.3, DARK);
      M.lathe(a, 0.3, [[0.1, 1.74], [0.13, 1.8]], 6, DARK, { cap: false });
      M.lathe(a, 0.3, [[0.13, 1.8], [0.2, 1.9], [0.21, 2.06], [0.17, 2.22], [0.12, 2.3]], 6, col, { cols: [lt, dk, lt, dk], cap: false, k: 1.3 });
      M.lathe(a, 0.3, [[0.12, 2.3], [0.12, 2.35], [0.05, 2.36]], 6, DARK);
      M.fine(() => M.face([[a - 0.06, 1.88, 0.5], [a + 0.06, 1.88, 0.5], [a + 0.06, 2.18, 0.5], [a - 0.06, 2.18, 0.5]], [0, 0, 1], [30, 26, 24], null, { ao: false }));
    }
  },
  barberpole(M, it) {
    M.shadow(null);
    M.box(-0.03, 0.03, 2.1, 2.16, 0, 0.18, GREY);
    M.cyl(0, 0.22, 1.6, 2.4, 0.09, 0.09, 6, [255, 255, 255], { uv: 'barber', k: 1.15 });
    M.lathe(0, 0.22, [[0.1, 2.4], [0.11, 2.44], [0.06, 2.5], [0, 2.53]], 6, [220, 220, 216]);
    M.lathe(0, 0.22, [[0.0, 1.48], [0.08, 1.52], [0.11, 1.56], [0.1, 1.6]], 6, [220, 220, 216], { cap: false });
  },
  railing(M, it) {
    // pedestrian guard railing along the kerb: cut-out panels (it.len m long), solid posts and a top rail
    M.shadow(null);
    // modelled, not painted (a cut-out at 30 cm per texel read as boards with holes): posts, a top rail and a mid
    // rail of round-ish tubes (two faces each, smooth shaded); spear railings keep the cut-out for their bars
    const L = it.len || 2.4, n = Math.max(1, Math.round(L / 2.4)), col = c0(it, [200, 200, 196]);
    if (it.v === 'spear') for (let i = 0; i < n; i++) { const a0 = -L / 2 + (L / n) * i, a1 = a0 + L / n; M.card((a0 + a1) / 2, 0, M.base + 0.05, 1.0, (a1 - a0) / 2, 1, 0, col, 'fence'); }
    const tube = (y, r) => { M.face([[-L / 2, y - r, 0.0], [L / 2, y - r, 0.0], [L / 2, y, r], [-L / 2, y, r]], [0, -0.5, 1], col, null, { ao: false, ns: [[0, -0.7, 0.7], [0, -0.7, 0.7], [0, 0.6, 0.8], [0, 0.6, 0.8]] }); M.face([[-L / 2, y, r], [L / 2, y, r], [L / 2, y + r, 0], [-L / 2, y + r, 0]], [0, 0.7, 0.7], col, null, { ao: false, ns: [[0, 0.6, 0.8], [0, 0.6, 0.8], [0, 1, 0], [0, 1, 0]] }); M.face([[L / 2, y - r, 0], [-L / 2, y - r, 0], [-L / 2, y, -r], [L / 2, y, -r]], [0, -0.5, -1], col, null, { ao: false }); M.face([[L / 2, y, -r], [-L / 2, y, -r], [-L / 2, y + r, 0], [L / 2, y + r, 0]], [0, 0.7, -0.7], col, null, { ao: false }); };
    tube(0.95, 0.03);
    if (it.v !== 'spear') tube(0.5, 0.025);
    for (let k = 0; k <= n * 2; k++) { const a = -L / 2 + (k * L) / (n * 2); M.box(a - 0.03, a + 0.03, M.base, 0.98, -0.03, 0.03, K(col, 0.95), { top: k === 0 || k === n * 2 }); }
  },
  tankstand(M, it) { BUILD.watertank(M, it); },
  ...EXTRA,
};

// ---- across-the-street strings (bunting, lanterns, festoon lights, papel picado, laundry, cables, prayer flags) ---
// built in world units between two anchor points A, B ([x, y, z]); kinds: 'bunting' | 'picado' | 'lantern' | 'lights'
// | 'laundry' | 'cables' | 'prayer' | 'garland'. cols: colours (rgb).
export function buildSpan(M, sp) {
  const [A, B] = [sp.A, sp.B];
  const L = Math.hypot(B[0] - A[0], B[2] - A[2]) / M.U;
  // (the span's frame faces +z, so local a = -x: see propkit.js)
  const loc = (P) => [-(P[0] - A[0]) / M.U, (P[1] - A[1]) / M.U, (P[2] - A[2]) / M.U];
  const a = [0, 0, 0], b = loc(B);
  const dir = [b[0] / L, b[2] / L], nrm = [-dir[1], dir[0]];
  const cols = sp.cols && sp.cols.length ? sp.cols : [[220, 40, 40], [250, 250, 250], [40, 90, 200]];
  const sag = Math.min(1.2, 0.05 * L + 0.2);
  if (sp.kind === 'cables') {
    const n = sp.n || 4;
    for (let i = 0; i < n; i++) {
      const o = (i - (n - 1) / 2) * 0.12, dy = (i % 3) * 0.25;
      M.wire([a[0] + nrm[0] * o, a[1] - dy, a[2] + nrm[1] * o], [b[0] + nrm[0] * o, b[1] - dy * 0.6, b[2] + nrm[1] * o], sag * (1 + i * 0.25), 0.018, [30, 30, 32], 4);
    }
    // a coil of spare cable hanging off the bundle (South / South-East Asia)
    if (n >= 4) { const t = 0.3 + (sp.seed % 4) * 0.1, P = [b[0] * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t) - 0.2, b[2] * t]; M.lathe(P[0], P[2], [[0.22, P[1] - 0.05], [0.24, P[1]], [0.22, P[1] + 0.05]], 6, [34, 34, 36], { cap: false }); }
    return;
  }
  if (sp.kind === 'catenary') {
    // a lamp hung on a wire across the street (Vienna, Scandinavia): two wires to the middle, a flat round
    // luminaire with its glowing underside
    const P = [b[0] / 2, (a[1] + b[1]) / 2 - sag * 0.6, b[2] / 2];
    M.wire(a, P, sag * 0.15, 0.01, [50, 50, 52], 2); M.wire(P, b, sag * 0.15, 0.01, [50, 50, 52], 2);
    M.lathe(P[0], P[2], [[0.03, P[1] - 0.02], [0.05, P[1] - 0.12], [0.34, P[1] - 0.3], [0.36, P[1] - 0.36]], 8, [70, 74, 78], { cap: false });
    M.lathe(P[0], P[2], [[0.36, P[1] - 0.36], [0, P[1] - 0.4]], 8, [255, 238, 200], { cap: false, k: 1.3 });
    return;
  }
  const line = sp.kind === 'laundry' ? [230, 230, 226] : [60, 60, 60];
  M.wire(a, b, sag, 0.012, line, 4);
  const step = sp.kind === 'laundry' ? 0.75 : sp.kind === 'lantern' ? 1.6 : sp.kind === 'lights' ? 0.9 : sp.kind === 'picado' ? 0.42 : 0.55;
  const n = Math.max(2, Math.floor(L / step) - 1);
  for (let i = 1; i <= n; i++) {
    const t = i / (n + 1), y = a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t);
    const p = [b[0] * t, y, b[2] * t], col = cols[(i + (sp.seed | 0)) % cols.length];
    if (sp.kind === 'lantern') {
      // round paper lanterns, ribbed, with dark caps and a tassel
      M.lathe(p[0], p[2], [[0, y - 0.5], [0.1, y - 0.47], [0.2, y - 0.3], [0.1, y - 0.1], [0, y - 0.07]], 5, col, { cols: [[40, 40, 40], col, K(col, 0.85), [40, 40, 40]], cap: false, k: 1.3 });
      M.fine(() => M.card(p[0], p[2], y - 0.72, y - 0.52, 0.04, dir[0], dir[1], [240, 200, 60], 'tassel'));
      continue;
    }
    if (sp.kind === 'lights') {
      // festoon lights: a warm bulb hanging on a short drop
      M.card(p[0], p[2], y - 0.2, y - 0.02, 0.06, dir[0], dir[1], [255, 255, 255], 'bulb');
      M.card(p[0], p[2], y - 0.2, y - 0.02, 0.06, -dir[1], dir[0], [255, 255, 255], 'bulb');
      continue;
    }
    const reg = sp.kind === 'laundry' ? ['shirt', 'trousers', 'towel', 'dress', 'shirt'][(i * 3 + (sp.seed | 0)) % 5] : sp.kind === 'picado' ? 'picado' : sp.kind === 'prayer' ? 'prayer' : sp.kind === 'garland' ? 'garland' : 'pennant';
    const h = sp.kind === 'laundry' ? 0.75 : sp.kind === 'picado' ? 0.42 : sp.kind === 'prayer' ? 0.32 : sp.kind === 'garland' ? 0.6 : 0.36;
    const hw = sp.kind === 'laundry' ? 0.32 : sp.kind === 'picado' ? 0.2 : sp.kind === 'garland' ? 0.07 : 0.16;
    // (a slight twist per piece so a string of cards catches the light differently)
    const tw = ((i * 37) % 7 - 3) * 0.05;
    M.card(p[0], p[2], y - h, y, hw, dir[0] + nrm[0] * tw, dir[1] + nrm[1] * tw, K(col, 1 - ((i * 13) % 5) * 0.03), reg);
  }
}
