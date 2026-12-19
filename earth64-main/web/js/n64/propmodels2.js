// Prop kit model families added in the art pass of 2026-11-30 (propmodels.js merges them into BUILD): the things
// that make a street read as one country at a glance and that the culture files asked for but nothing built --
// air conditioners on the facades, water tanks and solar heaters on the roofs, nobori banners, noren curtains,
// tabac signs, bus stop poles, Indian milestones, New York steam stacks, pasted posters, stone lanterns, electricity
// meter boxes, marigold door garlands, manhole art. Same frame and mesher as propmodels.js (propmesh.js).
import { K, mix, GREY, DARK, STEEL, WHITE, WOOD, STONE, GOLD, CONCRETE, IRON, c0, c1, sz, rh } from './propmesh.js';

const plate = (M, a0, a1, y0, y1, c, col, reg = null, o = {}) => { c += 0.012; M.face([[a0, y0, c], [a1, y0, c], [a1, y1, c], [a0, y1, c]], [0, 0, 1], col, reg, { ao: false, ...o }); };

export const EXTRA = {
  acunit(M, it) {
    // outdoor air-conditioner units on the facade (wall, built from the wall outwards): one to three boxes on steel
    // brackets, the fan grille to the street, copper pipes in a white duct, a drain pipe; it.y0 = the lowest unit
    M.shadow(null);
    const n = it.n || 1 + Math.floor(rh(it, 1) * 2.4), y0 = it.y0 || 2.7;
    const body = c0(it, [236, 236, 230]);
    for (let i = 0; i < n; i++) {
      const stack = rh(it, 2) < 0.5, a = stack ? (i % 2) * 0.15 - 0.07 : (i - (n - 1) / 2) * 1.05, y = stack ? y0 + i * 0.95 : y0 + (i % 2) * 0.12;
      // (~22 triangles a unit: a box with the painted fan front; brackets and pipes are near-only details)
      M.box(a - 0.42, a + 0.42, y, y + 0.58, 0.06, 0.34, body, { uv: { f: 'acfan' }, cols: { f: [255, 255, 255] }, skip: 'b', bottom: true });
      M.fine(() => {
        M.box(a - 0.36, a + 0.36, y - 0.05, y, 0.02, 0.36, GREY, { top: false, skip: 'b' });
        M.box(a + 0.42, a + 0.48, y + 0.1, y + 0.4, 0.04, 0.09, [214, 214, 208], { skip: 'b' });
      });
    }
  },
  rooftank(M, it) {
    // a water tank on a flat roof (roof slot): a black ribbed plastic tank (India, Mexico's tinacos, Africa), a blue
    // one on a steel stand (South-East Asia), New York's wooden water tower on legs, or a solar water heater
    // (an inclined panel with its tank: Israel, Turkey, Jordan, China)
    M.shadow(null);
    const v = it.v, col = c0(it, v === 'nyc' ? [140, 100, 70] : v === 'blue' ? [50, 110, 190] : [44, 44, 46]);
    if (v === 'nyc') {
      const r = 1.3, h = 2.6;
      for (let k = 0; k < 4; k++) { const an = Math.PI / 4 + k * Math.PI / 2; M.box(Math.cos(an) * r * 0.75 - 0.06, Math.cos(an) * r * 0.75 + 0.06, M.base, 1.6, Math.sin(an) * r * 0.75 - 0.06, Math.sin(an) * r * 0.75 + 0.06, IRON, { top: false }); }
      M.box(-r * 0.85, r * 0.85, 1.5, 1.6, -r * 0.85, r * 0.85, IRON, { bottom: true });
      M.cyl(0, 0, 1.6, 1.6 + h, r, r * 0.96, 10, [255, 255, 255], { top: false, uv: 'wood', uvPer: false });
      M.fine(() => { for (const y of [1.9, 2.7, 3.5]) M.lathe(0, 0, [[r * 1.01 + (y - 1.6) * -0.015, y], [r * 1.01 + (y - 1.6) * -0.015, y + 0.05]], 10, IRON, { cap: false }); });
      M.lathe(0, 0, [[r * 1.04, 1.6 + h], [r * 0.6, 1.6 + h + 0.5], [0.08, 1.6 + h + 0.95], [0, 1.6 + h + 1.0]], 10, [70, 66, 62]);
      M.blob(0, 1.6 + h + 1.02, 0, 0.08, 0.08, IRON);
      M.solid(-r, r, 0, 1.6 + h, -r, r);
      return;
    }
    if (v === 'solar') {
      // the panel tilted to the sun, the white tank on top of its frame
      M.face([[-0.95, 0.35, 0.8], [0.95, 0.35, 0.8], [0.95, 1.25, -0.4], [-0.95, 1.25, -0.4]], [0, 0.8, 0.6], [60, 74, 110], null, { dbl: true, k: 1.1 });
      M.fine(() => { for (const a of [-0.95, -0.32, 0.32, 0.95]) M.face([[a - 0.02, 0.36, 0.81], [a + 0.02, 0.36, 0.81], [a + 0.02, 1.26, -0.39], [a - 0.02, 1.26, -0.39]], [0, 0.8, 0.6], [200, 200, 196], null, { ao: false }); });
      for (const a of [-0.9, 0.9]) { M.box(a - 0.03, a + 0.03, M.base, 1.3, -0.45, -0.39, STEEL, { top: false }); M.box(a - 0.03, a + 0.03, M.base, 0.4, 0.75, 0.81, STEEL, { top: false }); }
      // the tank lying across, above the panel's top edge
      const r = 0.3, y = 1.55, c = -0.55;
      for (let k = 0; k < 6; k++) { const t0 = k / 6 * Math.PI * 2, t1 = (k + 1) / 6 * Math.PI * 2; const P = (a, t) => [a, y + Math.sin(t) * r, c + Math.cos(t) * r]; M.face([P(-1.0, t0), P(1.0, t0), P(1.0, t1), P(-1.0, t1)].reverse(), [0, Math.sin((t0 + t1) / 2), Math.cos((t0 + t1) / 2)], [236, 236, 232], null, { ao: false }); }
      for (const s of [-1, 1]) { for (let k = 0; k < 6; k++) { const t0 = k / 6 * Math.PI * 2, t1 = (k + 1) / 6 * Math.PI * 2; M.tri([[s * 1.0, y, c], [s * 1.0, y + Math.sin(t0) * r, c + Math.cos(t0) * r], [s * 1.0, y + Math.sin(t1) * r, c + Math.cos(t1) * r]], [s, 0, 0], [220, 220, 216], { ao: false }); } }
      return;
    }
    const r = sz(it, 0, 0.6, 1.4, 0.9) / 2 + 0.2, h = sz(it, 2, 0.9, 2.0, 1.3);
    let y0 = 0;
    if (v === 'blue') {
      y0 = 1.1;
      for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) M.box(a * r * 0.75 - 0.04, a * r * 0.75 + 0.04, M.base, y0, c * r * 0.75 - 0.04, c * r * 0.75 + 0.04, STEEL, { top: false });
      M.box(-r * 0.85, r * 0.85, y0 - 0.08, y0, -r * 0.85, r * 0.85, STEEL, { bottom: true });
    }
    // the ribbed body: alternating bands, a domed shoulder, the lid
    const prof = [[r * 0.95, y0 + 0.0], [r, y0 + 0.04]];
    for (let k = 1; k <= 4; k++) prof.push([r * (k % 2 ? 0.96 : 1.0), y0 + h * 0.82 * k / 4]);
    prof.push([r * 0.86, y0 + h * 0.93], [r * 0.45, y0 + h], [r * 0.4, y0 + h + 0.06]);
    M.lathe(0, 0, prof, 8, col, { cols: prof.map((_, i) => (i % 2 ? col : K(col, 1.15))), k: v === 'blue' ? 1 : 1.25 });
    M.fine(() => M.lathe(r * 0.7, 0, [[0.03, y0 + 0.2], [0.03, M.base]], 4, [200, 200, 196], { cap: false }));
    M.solid(-r, r, 0, y0 + h, -r, r);
  },
  nobori(M, it) {
    // nobori: tall narrow banners on poles in a row along the kerb (shops in Japan), each painted with a column of
    // characters (the detail atlas), held by a top cross bar, gently waving
    const n = it.n || 2 + Math.floor(rh(it, 1) * 3);
    const pal = it.cols.length ? it.cols : [[255, 255, 255], [255, 255, 255]];
    for (let i = 0; i < n; i++) {
      const a = (i - (n - 1) / 2) * 0.75, inv = (i + Math.floor(it.seed * 5)) % 2;
      M.lathe(a, 0, [[0.11, M.base], [0.11, 0.1], [0.08, 0.14]], 5, [60, 62, 66]);
      M.lathe(a, 0, [[0.016, 0.1], [0.016, 2.45]], 3, [220, 220, 216], { cap: true });
      M.box(a, a + 0.5, 2.36, 2.39, -0.012, 0.012, [220, 220, 216], { bottom: true });
      const w = 0.45, wave = (rh(it, i + 3) - 0.5) * 0.12;
      const col = pal[i % pal.length] || WHITE;
      for (let k = 0; k < 2; k++) {
        const y1 = 2.35 - k * 0.9, y0 = y1 - 0.9;
        M.face([[a + 0.02, y0, 0], [a + 0.02 + w, y0, wave * (k + 1)], [a + 0.02 + w, y1, wave * k], [a + 0.02, y1, 0]], [0, 0, 1], col, 'nobori', { dbl: true, ao: false, sub: [inv ? 0.5 : 0, 1 - (k + 1) / 2 * 1, inv ? 1 : 0.5, 1 - k / 2] });
      }
      M.pole(a, 0, 0.06, 2.4);
    }
    M.shadow(-(n * 0.75) / 2, (n * 0.75) / 2, -0.15, 0.2, 0.6);
  },
  noren(M, it) {
    // a noren: the split cloth curtain hanging in a shop doorway from a rod (wall, built from the wall outwards)
    M.shadow(null);
    const col = c0(it, [40, 52, 96]), w = 1.6, y1 = 2.2, y0 = 1.5 - rh(it, 1) * 0.3, k = 3 + Math.floor(rh(it, 2) * 2);
    M.box(-w / 2 - 0.08, w / 2 + 0.08, y1, y1 + 0.04, 0.12, 0.16, WOOD, { bottom: true });
    for (let i = 0; i < k; i++) {
      const a0 = -w / 2 + i * w / k + 0.01, a1 = a0 + w / k - 0.02, sw = (i - (k - 1) / 2) * 0.015;
      M.face([[a0, y0, 0.15 + sw], [a1, y0, 0.15 + sw], [a1, y1, 0.14], [a0, y1, 0.14]], [0, 0, 1], i % 2 ? K(col, 0.95) : col, null, { dbl: true, ao: false });
    }
    // the emblem: a white disc across the middle panels
    M.fine(() => M.disc([0, y1 - (y1 - y0) * 0.45, 0.17], [0.18, 0, 0], [0, 0.18, 0], 8, [0, 0, 1], [244, 242, 232]));
  },
  tabac(M, it) {
    // the tobacconist's sign on a bracket at the corner: France's red "carotte" (a long double cone with a white
    // band), Italy's lit blue square with a white T
    M.shadow(null);
    const y = it.y0 || 2.9;
    M.box(-0.03, 0.03, y + 0.45, y + 0.5, 0, 0.5, IRON, { bottom: true });
    M.box(-0.06, 0.06, y + 0.3, y + 0.6, 0, 0.03, IRON);
    if (it.v === 'it') {
      const bg = c0(it, [30, 60, 140]);
      M.rbox(-0.3, 0.3, y - 0.1, y + 0.45, 0.42, 0.56, bg, { ch: 0.03, k: 1.2 });
      for (const c of [0.561, 0.419]) {
        const sg = c > 0.5 ? 1 : -1;
        M.face([[-0.18 * sg, y + 0.3, c], [0.18 * sg, y + 0.3, c], [0.18 * sg, y + 0.37, c], [-0.18 * sg, y + 0.37, c]], [0, 0, sg], [250, 250, 246], null, { ao: false, k: 1.2 });
        M.face([[-0.035 * sg, y + 0.0, c], [0.035 * sg, y + 0.0, c], [0.035 * sg, y + 0.3, c], [-0.035 * sg, y + 0.3, c]], [0, 0, sg], [250, 250, 246], null, { ao: false, k: 1.2 });
      }
      return;
    }
    const red = c0(it, [210, 40, 36]), cy = y + 0.15;
    // the carotte: a vertical double cone (lozenge) seen from both sides of the street, with a white band
    M.lathe(0, 0.5, [[0, cy - 0.55], [0.12, cy - 0.3], [0.17, cy - 0.06], [0.17, cy + 0.06], [0.12, cy + 0.3], [0, cy + 0.55]], 6, red, { k: 1.25, cols: [red, red, WHITE, red, red] });
  },
  busstop(M, it) {
    // a bus stop pole: a round sign plate (in the culture's colours: Germany's yellow disc with a green H ring),
    // a timetable case, a little roof on the case
    const bg = c0(it, [250, 210, 40]), fg = c1(it, [20, 120, 60]);
    M.lathe(0, 0, [[0.045, M.base], [0.04, 2.75]], 5, [150, 154, 158], { cap: true });
    const y = 2.4, r = 0.27;
    if (it.v !== 'h') {
      // a flag plate: a vertical rectangle in the culture's colour, a white band with a bus pictogram (a rounded
      // body, windows, two wheels), both faces
      const fg2 = it.cols[1] && it.cols[0][0] + it.cols[0][1] + it.cols[0][2] > 600 ? it.cols[1] : bg;
      M.box(-0.02, 0.02, 2.0, 2.72, -0.02, 0.02, K(fg2, 0.7));
      M.rbox(0.04, 0.5, 2.05, 2.7, -0.02, 0.02, fg2, { ch: 0.015, k: 1.1 });
      M.fine(() => {
        for (const s of [1, -1]) {
          const z = 0.034 * s, P = (a0, a1, y0, y1, col) => M.face((s > 0 ? [[a0, y0, z], [a1, y0, z], [a1, y1, z], [a0, y1, z]] : [[a1, y0, z], [a0, y0, z], [a0, y1, z], [a1, y1, z]]), [0, 0, s], col, null, { ao: false });
          P(0.09, 0.45, 2.3, 2.62, [250, 250, 246]);
          P(0.13, 0.41, 2.38, 2.54, K(fg2, 0.9));
          P(0.15, 0.39, 2.47, 2.52, [250, 250, 246]);
          P(0.16, 0.22, 2.34, 2.39, [30, 30, 32]); P(0.32, 0.38, 2.34, 2.39, [30, 30, 32]);
        }
      });
      M.rbox(-0.22, 0.22, 1.3, 1.9, 0.04, 0.12, [230, 230, 224], { ch: 0.02 });
      M.fine(() => plate(M, -0.18, 0.18, 1.36, 1.84, 0.121, [250, 250, 246], 'posters', { sub: [0, 0, 0.5, 0.5] }));
      M.pole(0, 0, 0.06, 2.6);
      M.shadow(-0.25, 0.25, -0.15, 0.2, 0.7);
      return;
    }
    for (const s of [1, -1]) {
      M.disc([0, y, 0.035 * s], [r * s, 0, 0], [0, r, 0], 10, [0, 0, s], bg, { k: 1.15 });
      M.fine(() => { M.disc([0, y, 0.05 * s], [r * 0.78 * s, 0, 0], [0, r * 0.78, 0], 10, [0, 0, s], fg); M.disc([0, y, 0.065 * s], [r * 0.6 * s, 0, 0], [0, r * 0.6, 0], 10, [0, 0, s], bg, { k: 1.15 }); for (const a of [-0.08, 0.08]) M.face([[a - 0.025, y - 0.1, 0.078 * s], [a + 0.025, y - 0.1, 0.078 * s], [a + 0.025, y + 0.1, 0.078 * s], [a - 0.025, y + 0.1, 0.078 * s]].map((p, i, arr) => (s > 0 ? p : arr[[1, 0, 3, 2][i]])), [0, 0, s], fg, null, { ao: false }); M.face([[-0.08, y - 0.02, 0.078 * s], [0.08, y - 0.02, 0.078 * s], [0.08, y + 0.02, 0.078 * s], [-0.08, y + 0.02, 0.078 * s]].map((p, i, arr) => (s > 0 ? p : arr[[1, 0, 3, 2][i]])), [0, 0, s], fg, null, { ao: false }); });
    }
    M.box(-0.04, 0.04, y - r - 0.03, y - r, -0.05, 0.05, [150, 154, 158]);
    M.rbox(-0.22, 0.22, 1.3, 1.9, 0.04, 0.12, [230, 230, 224], { ch: 0.02 });
    M.fine(() => plate(M, -0.18, 0.18, 1.36, 1.84, 0.121, [250, 250, 246], 'posters', { sub: [0, 0, 0.5, 0.5] }));
    M.pole(0, 0, 0.06, 2.6);
    M.shadow(-0.25, 0.25, -0.15, 0.2, 0.7);
  },
  milestone(M, it) {
    // an Indian milestone: a white stone with a rounded top painted in the road class colour (yellow: national
    // highway, green: state, orange: village), a black band where the distance is written
    const top = c0(it, [250, 200, 40]);
    M.box(-0.25, 0.25, M.base, 0.55, -0.1, 0.1, [240, 238, 230], { top: false });
    M.box(-0.25, 0.25, 0.55, 0.62, -0.1, 0.1, top, { top: false });
    const R = 0.25;
    for (let k = 0; k < 5; k++) { const t0 = k / 5 * Math.PI, t1 = (k + 1) / 5 * Math.PI; const P = (t) => [-Math.cos(t) * R, 0.62 + Math.sin(t) * R]; const p = P(t0), q = P(t1); M.face([[p[0], p[1], 0.1], [q[0], q[1], 0.1], [q[0], q[1], -0.1], [p[0], p[1], -0.1]], [-Math.cos((t0 + t1) / 2), Math.sin((t0 + t1) / 2), 0], top, null, { ao: false }); for (const s of [1, -1]) M.tri([[0, 0.62, 0.1 * s], [p[0], p[1], 0.1 * s], [q[0], q[1], 0.1 * s]], [0, 0, s], top, { ao: false }); }
    M.fine(() => { for (const s of [1, -1]) M.face([[-0.2 * s, 0.32, 0.115 * s], [0.2 * s, 0.32, 0.115 * s], [0.2 * s, 0.44, 0.115 * s], [-0.2 * s, 0.44, 0.115 * s]], [0, 0, s], [40, 40, 44], null, { ao: false }); });
    M.solid(-0.25, 0.25, 0, 0.8, -0.1, 0.1);
    M.shadow(-0.35, 0.35, -0.2, 0.2);
  },
  steamstack(M, it) {
    // New York's steam chimney: an orange-and-white striped tube over a manhole, a plume of steam
    M.shadow(-0.4, 0.4, -0.4, 0.4, 0.8);
    const o = [240, 110, 30];
    M.lathe(0, 0, [[0.42, M.base], [0.42, 0.08], [0.24, 0.12]], 8, o, { cap: false });
    const bands = [[0.22, 0.12]];
    for (let k = 1; k <= 6; k++) bands.push([0.22 - k * 0.004, 0.12 + k * 0.3]);
    M.lathe(0, 0, bands, 6, o, { cols: [o, WHITE, o, WHITE, o, WHITE], cap: false });
    M.lathe(0, 0, [[0.2, 1.92], [0.17, 1.94]], 6, DARK, { cap: true });
    M.card(0, 0, 1.9, 3.1, 0.45, 1, 0.3, [255, 255, 255], 'steam');
    M.card(0, 0, 2.2, 3.4, 0.5, -0.3, 1, [240, 240, 240], 'steam');
    M.solid(-0.22, 0.22, 0, 1.9, -0.22, 0.22);
  },
  posters(M, it) {
    // posters pasted on a wall (wall, from the wall outwards): two or three overlapping sheets at eye height
    M.shadow(null);
    const n = 2 + Math.floor(rh(it, 1) * 2);
    for (let i = 0; i < n; i++) {
      const a = (i - (n - 1) / 2) * 0.62 + (rh(it, i + 2) - 0.5) * 0.15, y = 1.15 + (rh(it, i + 5) - 0.5) * 0.25, q = Math.floor(rh(it, i + 7) * 4);
      M.face([[a - 0.3, y, 0.012 + i * 0.004], [a + 0.3, y, 0.012 + i * 0.004], [a + 0.3, y + 0.8, 0.012 + i * 0.004], [a - 0.3, y + 0.8, 0.012 + i * 0.004]], [0, 0, 1], [244, 242, 236], 'posters', { ao: false, sub: [(q % 2) / 2, Math.floor(q / 2) / 2, (q % 2) / 2 + 0.5, Math.floor(q / 2) / 2 + 0.5] });
    }
  },
  stonelantern(M, it) {
    // a tōrō: a stone base, a shaft, the fire box with its window, a wide roof with turned-up corners, a jewel
    const st = c0(it, [168, 166, 158]);
    M.lathe(0, 0, [[0.32, M.base], [0.32, 0.12], [0.22, 0.18]], 6, K(st, 0.9), { rot: Math.PI / 6 });
    M.lathe(0, 0, [[0.11, 0.18], [0.1, 0.95]], 6, st, { cap: false });
    M.lathe(0, 0, [[0.24, 0.95], [0.26, 1.05], [0.2, 1.1]], 6, st, { rot: Math.PI / 6 });
    M.rbox(-0.18, 0.18, 1.1, 1.4, -0.18, 0.18, st, { ch: 0.04, top: false });
    M.fine(() => { plate(M, -0.08, 0.08, 1.16, 1.34, 0.181, [40, 36, 32]); M.face([[0.08, 1.16, -0.195], [-0.08, 1.16, -0.195], [-0.08, 1.34, -0.195], [0.08, 1.34, -0.195]], [0, 0, -1], [40, 36, 32], null, { ao: false }); });
    M.lathe(0, 0, [[0.2, 1.4], [0.42, 1.44], [0.42, 1.48], [0.2, 1.62], [0.08, 1.66]], 6, st, { rot: Math.PI / 6, cap: false });
    M.lathe(0, 0, [[0.08, 1.66], [0.08, 1.7], [0.06, 1.78], [0, 1.82]], 6, st);
    M.solid(-0.32, 0.32, 0, 1.4, -0.32, 0.32);
    M.shadow(-0.45, 0.45, -0.45, 0.45);
  },
  meterbox(M, it) {
    // electricity / gas meter boxes on the facade (wall): a grey cabinet or a cluster of meters on a board, the
    // service cables running up
    M.shadow(null);
    const col = c0(it, [180, 182, 178]), n = 1 + Math.floor(rh(it, 1) * 3);
    M.box(-0.32 * n, 0.32 * n, 1.2, 1.9, 0, 0.03, [150, 120, 90]);
    for (let i = 0; i < n; i++) {
      const a = (i - (n - 1) / 2) * 0.6;
      M.rbox(a - 0.24, a + 0.24, 1.25, 1.85, 0.03, 0.22, col, { ch: 0.02 });
      M.fine(() => { plate(M, a - 0.1, a + 0.1, 1.55, 1.7, 0.221, [200, 220, 214]); plate(M, a - 0.06, a + 0.06, 1.35, 1.4, 0.221, IRON); });
    }
    M.fine(() => { for (const k of [-1, 0, 1]) M.box(k * 0.06 - 0.012, k * 0.06 + 0.012, 1.85, 4.2, 0.05, 0.075, IRON, { top: false }); });
  },
  garland(M, it) {
    // a marigold toran over a shop door (wall, from the wall outwards): two or three swags of orange and yellow
    // flowers with hanging strands, a lemon-and-chilli charm on the side
    M.shadow(null);
    const w = 1.5, y = 2.35;
    for (let k = 0; k < 2; k++) M.wire([-w / 2, y - k * 0.06, 0.08 + k * 0.03], [w / 2, y - k * 0.06, 0.08 + k * 0.03], 0.22 + k * 0.06, 0.04, k ? [255, 200, 30] : [250, 130, 20], 5);
    M.fine(() => {
      for (let i = 0; i <= 6; i++) { const a = -w / 2 + i * w / 6, t = i / 6, yy = y - (0.22 * 4 * t * (1 - t)); M.card(a, 0.1, yy - 0.42, yy, 0.05, 1, 0, [255, 255, 255], 'garland'); }
      M.wire([w / 2 + 0.1, y, 0.06], [w / 2 + 0.1, y - 0.45, 0.06], 0, 0.006, [240, 240, 230], 1);
      M.blob(w / 2 + 0.1, y - 0.5, 0.06, 0.05, 0.04, [250, 230, 60]);
      for (let k = 0; k < 4; k++) M.face([[w / 2 + 0.08, y - 0.55 - k * 0.06, 0.06], [w / 2 + 0.12, y - 0.55 - k * 0.06, 0.06], [w / 2 + 0.12, y - 0.6 - k * 0.06, 0.06], [w / 2 + 0.08, y - 0.6 - k * 0.06, 0.06]], [0, 0, 1], [60, 160, 50], null, { dbl: true, ao: false });
    });
  },
  flowers(M, it) {
    // a florist's display on the pavement: a two-step wooden stand with zinc buckets of cut flowers, a few pots of
    // plants on the ground in front (centred on its footprint, its back to the shop front)
    const FL = [[230, 50, 70], [250, 200, 60], [240, 240, 236], [200, 90, 170], [250, 140, 60], [140, 90, 200]];
    M.box(-0.75, 0.75, M.base, 0.35, -0.3, 0.05, WOOD);
    M.box(-0.75, 0.75, M.base, 0.65, -0.3, -0.12, K(WOOD, 0.9));
    let k = Math.floor(rh(it, 1) * 6);
    for (const [y, c, n] of [[0.65, -0.21, 4], [0.35, -0.04, 4], [0, 0.2, 3]]) for (let i = 0; i < n; i++) {
      const a = -0.6 + (1.2 * (i + 0.5)) / n, col = FL[k++ % FL.length];
      M.lathe(a, c, [[0.08, y + (y ? 0 : M.base)], [0.1, y + 0.24]], 4, [170, 176, 180], { cap: false, rot: Math.PI / 4 });
      M.card(a, c, y + 0.18, y + 0.62, 0.15, 1, 0.4, [255, 255, 255], 'flowers');
      M.card(a, c, y + 0.18, y + 0.6, 0.14, -0.4, 1, K(col, 1), 'leaves');
      M.fine(() => M.blob(a, y + 0.5, c, 0.09, 0.07, col, 1.05));
    }
    M.shadow(-0.85, 0.85, -0.35, 0.4, 0.8);
  },
  manhole(M, it) {
    // a manhole cover with municipal art, flush with the ground (a decal: propkit.js puts it on the decal layer)
    M.shadow(null);
    const r = 0.32;
    M.disc([0, 0.012, 0], [r, 0, 0], [0, 0, -r], 8, [0, 1, 0], [255, 255, 255], { reg: 'manhole' });
  },
};
