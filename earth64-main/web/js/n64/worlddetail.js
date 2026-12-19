// World facade + rooftop details, drawn per wall edge / flat roof from buildings.js with its
// emitters E (landmarks.js documents them). What a building gets is planned in bstyle.js (b.arch, from the
// culture's habits in archfamily.js) and by its style:
//   - relief that makes walls read up close: a string course (a stone ledge between the ground floor and the
//     storeys) on traditional styles, corner quoins, continuous balcony slabs per storey on apartment slabs
//     (Japanese mansions, Korean / Chinese / tropical blocks, modern white blocks)
//   - air-conditioner units hung under windows (hot / humid places, East + South Asia)
//   - vertical blade signs on Tokyo / Hong Kong shopping streets (colour panels, no lettering)
//   - rooftop clutter on flat roofs: water tanks (black plastic in South Asia / Africa, blue in Latin America,
//     white elsewhere), solar water heaters, satellite dishes; crenellated adobe parapets
// Every piece is near detail (ctx detail modes 'small' / 'mid'), so it costs nothing far away; collision only
// where Mario can get to it (tanks on reachable roofs, balcony slabs low down).
import { pointInPolygon, signedArea } from './geom.js';
import { Pix } from './facadetex.js';
import { registerPlaceholder } from './texlib.js';

const hash32 = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15; return h >>> 0; };
const entry = (w, h, meters, extra = {}) => ({ file: null, n64: { format: 'ci4', w, h }, wrap: 'repeat', meters, tint: false, alpha: false, placeholder: true, ...extra });
const reg = (name, e, fn) => registerPlaceholder(name, e, () => fn().done());
const K = (c, k) => c.map((v) => v * k);

// ---- textures ------------------------------------------------------------------------------------------
// air-conditioner outdoor unit: a light casing with a round fan grille (front), plain casing at the edge
reg('d/acunit', entry(32, 32, [0.9, 0.6]), () => {
  const p = new Pix(32, 32, 71);
  const c = [222, 222, 214];
  p.fill(c).noise(6);
  for (let y = 4; y < 28; y++) for (let x = 3; x < 22; x++) {
    const d = Math.hypot(x - 12.5, y - 16);
    if (d < 9.5) p.set(x, y, d < 2 ? [90, 92, 96] : ((Math.floor(d) % 2) ? [70, 72, 76] : [120, 122, 126]));
  }
  for (let y = 6; y < 26; y += 2) p.hline(25, 30, y, K(c, 0.78));
  p.hline(0, 32, 0, K(c, 1.06)).hline(0, 32, 31, K(c, 0.7));
  return p;
});
// water tanks: ribbed plastic (black / blue) or a white steel tank
for (const [name, col] of [['d/tank_black', [48, 50, 54]], ['d/tank_blue', [52, 104, 176]], ['d/tank_white', [226, 226, 220]]]) {
  reg(name, entry(32, 32, [1.2, 1.2]), () => {
    const p = new Pix(32, 32, hash32(name));
    p.fill(col).noise(8);
    for (let y = 0; y < 32; y += 6) { p.hline(0, 32, y, K(col, 1.25)); p.hline(0, 32, y + 1, K(col, 0.8)); }
    for (let x = 0; x < 32; x += 8) p.vline(x, 0, 32, K(col, 1.12));
    return p;
  });
}
// solar water heater panel: dark blue glass tubes in an aluminium frame
reg('d/solar', entry(32, 32, [2.0, 1.2]), () => {
  const p = new Pix(32, 32, 77);
  p.fill([196, 200, 204]);
  for (let x = 2; x < 30; x++) if (x % 3) p.rect(x, 2, x + 1, 30, [36 + (x % 3) * 14, 52 + (x % 3) * 12, 92 + (x % 3) * 10]);
  p.noise(5);
  return p;
});
// satellite dish: light grey disc with a darker rim
reg('d/dish', entry(16, 16, [1.0, 1.0]), () => {
  const p = new Pix(16, 16, 79);
  p.fill([206, 208, 210]);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.hypot(x - 7.5, y - 7.5); if (d > 6.5) p.set(x, y, [150, 152, 156]); else if (d < 1.5) p.set(x, y, [90, 92, 96]); }
  return p;
});
// vertical blade signs: colour panels with light bands (no lettering), 4 colour schemes
const SIGNS = [[[214, 46, 42], [250, 236, 210]], [[244, 196, 40], [40, 40, 44]], [[40, 110, 196], [244, 244, 240]], [[30, 150, 96], [250, 246, 220]], [[220, 80, 150], [255, 240, 248]]];
SIGNS.forEach(([bg, fg], i) => {
  reg(`d/vsign_${i}`, entry(16, 64, [0.8, 3.2]), () => {
    const p = new Pix(16, 64, 90 + i);
    p.fill(bg);
    p.rect(0, 0, 16, 2, K(bg, 0.6)).rect(0, 62, 16, 64, K(bg, 0.6)).rect(0, 0, 1, 64, K(bg, 0.7)).rect(15, 0, 16, 64, K(bg, 0.7));
    // abstract light blocks (stylised glyph shapes, not readable text)
    for (let k = 0; k < 4; k++) {
      const y0 = 6 + k * 14;
      p.rect(4, y0, 12, y0 + 2, fg).rect(7, y0 + 2, 9, y0 + 9, fg);
      if (k % 2) p.rect(4, y0 + 6, 12, y0 + 8, fg); else p.rect(4, y0 + 4, 6, y0 + 9, fg);
    }
    return p;
  });
});
// crenellated parapet (adobe merlons), alpha: one merlon + gap per 1.2 m, 0.6 m tall
reg('d/crenel', entry(32, 16, [1.2, 0.6], { alpha: true }), () => {
  const p = new Pix(32, 16, 81);
  const c = [226, 222, 214];
  for (let y = 0; y < 16; y++) for (let x = 0; x < 32; x++) {
    const merlon = x >= 4 && x < 24;
    const stepped = y >= 8 || (merlon && (y >= 3 || (x >= 8 && x < 20)));
    if (stepped) p.set(x, y, K(c, 0.95 + (y < 2 ? 0.08 : 0)));
    else p.set(x, y, c, 0);
  }
  p.noise(5);
  return p;
});
// corner quoins: alternating long / short dressed stones, one pair per 2 m
reg('d/quoin', entry(16, 64, [0.55, 2.0]), () => {
  const p = new Pix(16, 64, 89);
  p.fill([236, 232, 222]).noise(6);
  for (let k = 0; k < 2; k++) {
    const y0 = k * 32;
    p.hline(0, 16, y0, [180, 176, 168]).hline(0, 16, y0 + 16, [180, 176, 168]);
    p.rect(k ? 0 : 11, y0 + 1, k ? 5 : 16, y0 + 16, [222, 218, 208]).rect(k ? 11 : 0, y0 + 17, k ? 16 : 5, y0 + 32, [222, 218, 208]);
    p.hline(0, 16, y0 + 1, [250, 248, 242]);
  }
  return p;
});
// plain light stone / concrete for ledges, slabs and quoins (tinted per building)
reg('d/ledge', entry(32, 16, [2.0, 0.5]), () => {
  const p = new Pix(32, 16, 83);
  p.fill([234, 230, 222]).blotch(8, 8).noise(6);
  p.hline(0, 32, 0, [248, 246, 240]).hline(0, 32, 15, [176, 172, 166]);
  return p;
});

// ---- helpers ---------------------------------------------------------------------------------------------
const bayCentres = (edge, margin) => {
  const out = [];
  if (!(edge.bayLen > 0)) return out;
  const k0 = Math.ceil(edge.a0 / edge.bayLen - 0.5), k1 = Math.floor((edge.a0 + edge.len) / edge.bayLen - 0.5);
  for (let k = k0; k <= k1; k++) {
    const d = (k + 0.5) * edge.bayLen - edge.a0;
    if (d > margin && d < edge.len - margin) out.push({ k, d });
  }
  return out;
};

// a box on a wall: front face + top + bottom + two sides; (x along the edge, o out from the wall, y up)
function wallBox(b, E, edge, d, w, y0, h, dep, tex, mat, tint, { sFront = null } = {}) {
  const { p, q, len, out } = edge;
  const dx = (q[0] - p[0]) / len, dz = (q[1] - p[1]) / len;
  const at = (a, o, y) => [p[0] + dx * a + out[0] * o, y, p[1] + dz * a + out[2] * o];
  (b._wallBoxes ||= []).push({ p, q, d, w, y0, y1: y0 + h, dep }); // (signs.js keeps its boards clear of these)
  const A0 = at(d - w / 2, 2, y0), B0 = at(d + w / 2, 2, y0), A1 = at(d - w / 2, dep, y0), B1 = at(d + w / 2, dep, y0);
  const up = [0, 1, 0], dn = [0, -1, 0], sl = [-dx, 0, -dz], sr = [dx, 0, dz];
  const c = (P3, nn, k = 1) => E.col(nn, P3[0], P3[1], P3[2], k, tint);
  const Y = (P3, dy) => [P3[0], P3[1] + dy, P3[2]];
  const fs = sFront || [tex.w, tex.h];
  let n = 0;
  n += E.quad(b, mat, E.V(...A1, 0.5, fs[1] - 0.5, c(A1, out)), E.V(...B1, fs[0] - 0.5, fs[1] - 0.5, c(B1, out)), E.V(...Y(B1, h), fs[0] - 0.5, 0.5, c(Y(B1, h), out)), E.V(...Y(A1, h), 0.5, 0.5, c(Y(A1, h), out)), out);
  n += E.quad(b, mat, E.V(...Y(A1, h), 1, 1, c(A1, up, 1.05)), E.V(...Y(B1, h), 3, 1, c(B1, up, 1.05)), E.V(...Y(B0, h), 3, 2, c(B0, up, 1.05)), E.V(...Y(A0, h), 1, 2, c(A0, up, 1.05)), up);
  n += E.quad(b, mat, E.V(...A0, 1, 1, c(A0, dn, 0.6)), E.V(...B0, 3, 1, c(B0, dn, 0.6)), E.V(...B1, 3, 2, c(B1, dn, 0.6)), E.V(...A1, 1, 2, c(A1, dn, 0.6)), dn);
  n += E.quad(b, mat, E.V(...A0, 1, 4, c(A0, sl, 0.85)), E.V(...A1, 2, 4, c(A1, sl, 0.85)), E.V(...Y(A1, h), 2, 1, c(A1, sl, 0.85)), E.V(...Y(A0, h), 1, 1, c(A0, sl, 0.85)), sl);
  n += E.quad(b, mat, E.V(...B1, 1, 4, c(B1, sr, 0.85)), E.V(...B0, 2, 4, c(B0, sr, 0.85)), E.V(...Y(B0, h), 2, 1, c(B0, sr, 0.85)), E.V(...Y(B1, h), 1, 1, c(B1, sr, 0.85)), sr);
  return n;
}

// a horizontal band along the whole edge (ledge / balcony slab): front, top, underside
function band(b, E, edge, y, h, dep, mat, tex, tint, { top = true, under = true, ends = 0, collide = false } = {}) {
  const { p, q, len, out } = edge;
  const dx = (q[0] - p[0]) / len, dz = (q[1] - p[1]) / len;
  const at = (a, o, yy) => [p[0] + dx * a + out[0] * o, yy, p[1] + dz * a + out[2] * o];
  const a0 = ends, a1 = len - ends;
  if (a1 - a0 < E.U) return 0;
  (b._bands ||= []).push({ p, q, a0, a1, y0: y - h, y1: y, dep }); // (signs.js keeps blade signs clear of ledges / slabs)
  const sW = ((a1 - a0) / ((tex.meters?.[0] || 2) * E.U)) * tex.w;
  const np = Math.max(1, Math.ceil(sW / 800));
  const c = (P3, nn, k = 1) => E.col(nn, P3[0], P3[1], P3[2], k, tint);
  const up = [0, 1, 0], dn = [0, -1, 0];
  let n = 0;
  for (let j = 0; j < np; j++) {
    const f0 = a0 + ((a1 - a0) * j) / np, f1 = a0 + ((a1 - a0) * (j + 1)) / np, sw = sW / np;
    const A = at(f0, dep, y - h), B = at(f1, dep, y - h), C = at(f1, dep, y), D = at(f0, dep, y);
    n += E.quad(b, mat, E.V(...A, 0, tex.h - 0.5, c(A, out)), E.V(...B, sw, tex.h - 0.5, c(B, out)), E.V(...C, sw, 0.5, c(C, out)), E.V(...D, 0, 0.5, c(D, out)), out);
    if (top) { const A2 = at(f0, 1, y), B2 = at(f1, 1, y); n += E.quad(b, mat, E.V(...D, 0, 1, c(D, up, 1.06)), E.V(...C, sw, 1, c(C, up, 1.06)), E.V(...B2, sw, 2, c(B2, up, 1.06)), E.V(...A2, 0, 2, c(A2, up, 1.06)), up); }
    if (under) { const A2 = at(f0, 1, y - h), B2 = at(f1, 1, y - h); n += E.quad(b, mat, E.V(...A2, 0, tex.h - 2, c(A2, dn, 0.62)), E.V(...B2, sw, tex.h - 2, c(B2, dn, 0.62)), E.V(...B, sw, tex.h - 1, c(B, dn, 0.62)), E.V(...A, 0, tex.h - 1, c(A, dn, 0.62)), dn); }
  }
  if (ends) {
    for (const [f, s] of [[a0, -1], [a1, 1]]) {
      const nn = [dx * s, 0, dz * s];
      const A = at(f, 1, y - h), B = at(f, dep, y - h), C = at(f, dep, y), D = at(f, 1, y);
      n += E.quad(b, mat, E.V(...A, 0, 6, c(A, nn, 0.85)), E.V(...B, 2, 6, c(B, nn, 0.85)), E.V(...C, 2, 1, c(C, nn, 0.85)), E.V(...D, 0, 1, c(D, nn, 0.85)), nn);
    }
  }
  if (collide) {
    const R = (P3) => P3.map((v) => Math.round(v));
    const A = R(at(a0, 0, y)), B = R(at(a1, 0, y)), C = R(at(a1, dep, y)), D = R(at(a0, dep, y));
    E.collision([A, B, C], up, 'balcony'); E.collision([A, C, D], up, 'balcony');
    const A2 = R(at(a0, dep, y - h)), B2 = R(at(a1, dep, y - h));
    E.collision([A2, B2, C], out, 'balcony'); E.collision([A2, C, D], out, 'balcony');
  }
  return n;
}

const SLAB_STYLES = new Set(['jp_mansion', 'kr_apartment', 'cn_residential', 'tropical_concrete', 'modern_white', 'gulf_modern', 'south_asia', 'arab_apartment', 'soviet_panel']);
const LEDGE_STYLES = new Set(['vienna_stucco', 'haussmann', 'mediterranean', 'plaster_generic', 'latin_colonial', 'colonial_arcade', 'sea_shophouse', 'british_terrace', 'us_commercial', 'brick_warehouse', 'brownstone', 'church_stone', 'artdeco_stone', 'orthodox', 'mosque_stone', 'dutch_canal']);

// the facade details of one wall edge (not a fire wall; ring 0 or a courtyard ring)
//   edge = { p, q, len, out, a0, bayLen }, f = { yGF, stU, nUp, street, reach (y below which Mario can get) }
export function worldFacade(b, E, edge, f) {
  const U = E.U;
  const { yGF, stU, nUp, street } = f;
  const A = b.arch || {};
  let n = 0;
  if (edge.len < 2 * U || !(nUp >= 0)) return 0;
  const tintL = b.tint.map((v) => Math.min(1, 0.55 + 0.45 * v));
  const tex = E.tex('d/ledge');
  const mat = E.mat('d/ledge', { cms: 0, cmt: 0 });
  // string course between the ground floor and the storeys (traditional styles), a slab shadow line
  if (LEDGE_STYLES.has(b.style) && nUp > 0 && !b.lm && (street || edge.len > 10 * U)) {
    E.detail('mid');
    n += band(b, E, edge, Math.round(yGF - 0.03 * U), Math.round(0.3 * U), Math.round(0.24 * U), mat, tex, tintL, { under: true });
    E.detail(false);
  }
  // corner quoins / pilasters: a slightly projecting stone strip at the building's outer corners
  if (LEDGE_STYLES.has(b.style) && !b.lm && street && (f.corner0 || f.corner1) && f.top - f.bottom > 7 * U) {
    E.detail('mid');
    const qt = E.tex('d/quoin'), qm = E.mat('d/quoin', { cms: 0, cmt: 0 });
    const w = 0.55 * U, o = 0.1 * U;
    const { p, q, len, out } = edge;
    const dx = (q[0] - p[0]) / len, dz = (q[1] - p[1]) / len;
    const qtint = b.tint.map((v) => Math.min(1, 0.7 + 0.3 * v));
    const yA = f.bottom, yB = f.top - 0.05 * U;
    const nP = Math.max(1, Math.ceil((yB - yA) / (16 * U)));
    for (let piece = 0; piece < nP; piece++)
    for (const [a, sgn, on] of [[0, 1, f.corner0], [len, -1, f.corner1]]) {
      if (!on || len < 3 * w) continue;
      const y0 = yA + ((yB - yA) * piece) / nP, y1 = yA + ((yB - yA) * (piece + 1)) / nP;
      const tT = ((y1 - y0) / (2 * U)) * qt.h;
      const P = (aa, oo, y) => [p[0] + dx * aa + out[0] * oo, y, p[1] + dz * aa + out[2] * oo];
      const A = P(a, o, y0), B = P(a + sgn * w, o, y0), C = P(a + sgn * w, o, y1), D = P(a, o, y1);
      const c = (X, nn) => E.col(nn, X[0], X[1], X[2], 1, qtint);
      n += E.quad(b, qm, E.V(...A, 0, tT, c(A, out)), E.V(...B, qt.w, tT, c(B, out)), E.V(...C, qt.w, 0, c(C, out)), E.V(...D, 0, 0, c(D, out)), out);
      const sn = [dx * sgn, 0, dz * sgn];
      const A2 = P(a + sgn * w, 0, y0), D2 = P(a + sgn * w, 0, y1);
      n += E.quad(b, qm, E.V(...A2, 0, tT, c(A2, sn)), E.V(...B, 2, tT, c(B, sn)), E.V(...C, 2, 0, c(C, sn)), E.V(...D2, 0, 0, c(D2, sn)), sn);
      // the corner's own face (outward along the edge direction)
      const cn = [-dx * sgn, 0, -dz * sgn];
      const A3 = P(a, 0, y0), D3 = P(a, 0, y1);
      n += E.quad(b, qm, E.V(...A3, 0, tT, c(A3, cn)), E.V(...A, 2, tT, c(A, cn)), E.V(...D, 2, 0, c(D, cn)), E.V(...D3, 0, 0, c(D3, cn)), cn);
    }
    E.detail(false);
  }
  // continuous balcony slabs at each storey (apartment slabs), on street fronts / long walls
  if (SLAB_STYLES.has(b.style) && nUp > 1 && (street || edge.len > 12 * U) && (hash32(`${b.id}:slab`) % 10) < (b.style === 'jp_mansion' || b.style === 'kr_apartment' ? 9 : b.style === 'soviet_panel' ? 3 : 6)) {
    E.detail('mid');
    const dep = Math.round((b.style === 'jp_mansion' ? 1.1 : 0.8) * U), th = Math.round(0.2 * U);
    const maxK = Math.min(nUp, 8);
    for (let k = 1; k < maxK; k++) {
      const y = Math.round(yGF + k * stU - 1.05 * U); // (the balcony floor: the parapet painted in the tile above it)
      n += band(b, E, edge, y + th, th, dep, mat, tex, tintL, { ends: 0.25 * U, top: true, under: true, collide: y < f.reach });
    }
    E.detail(false);
  }
  // air-conditioner units under some windows
  if (A.ac && nUp > 0 && edge.bayLen > 0) {
    E.detail('small');
    const at = E.tex('d/acunit'), am = E.mat('d/acunit', { cms: 2, cmt: 2 });
    let cnt = 0;
    // (the RSP budget: a few per wall, low down where they are seen; ~10 triangles each)
    const maxK = Math.min(nUp, 4);
    b._ac = b._ac || 0;
    for (const { k, d } of bayCentres(edge, 0.7 * U)) {
      for (let s = 0; s < maxK && cnt < 5 && b._ac < 10; s++) {
        const h = hash32(`${b.id}:ac${edge.a0 | 0}:${k}:${s}`);
        if (h % 100 > (street ? 30 : 22)) continue;
        const y = yGF + s * stU + 0.25 * U;
        const off = ((h >>> 8) % 3 - 1) * 0.28 * edge.bayLen;
        if (E.signNear && E.signNear(edge, d + off, 0.85 * U, y, y + 0.58 * U)) continue; // (a blade sign of a neighbour is there)
        n += wallBox(b, E, edge, d + off, 0.85 * U, Math.round(y), Math.round(0.58 * U), Math.round(0.36 * U), at, am, [1, 1, 1]);
        cnt++; b._ac++;
      }
    }
    E.detail(false);
  }
  // vertical blade signs (shopping streets)
  if (A.signs && !b.realSigns && street && nUp > 0 && edge.bayLen > 0) { // (real signs: signs.js)
    E.detail('mid');
    for (const { k, d } of bayCentres(edge, 0.6 * U)) {
      const h = hash32(`${b.id}:vs${edge.a0 | 0}:${k}`);
      if (h % 100 > 34 || (b._vs = (b._vs || 0) + 1) > 4) continue;
      const nm = `d/vsign_${(h >>> 6) % SIGNS.length}`;
      const st = E.tex(nm), sm = E.mat(nm, { cms: 2, cmt: 2 });
      const hh = Math.min(Math.max(2.4 * U, (nUp >= 3 ? 2.2 : 1.2) * stU), 7 * U);
      const y0 = yGF + 0.3 * U;
      const { p, q, len, out } = edge;
      const dx = (q[0] - p[0]) / len, dz = (q[1] - p[1]) / len;
      const x = p[0] + dx * (d + edge.bayLen * 0.45), z = p[1] + dz * (d + edge.bayLen * 0.45);
      const o0 = 0.15 * U, o1 = 1.0 * U, th = 0.12 * U;
      // a thin slab perpendicular to the wall: two faces (each side), the front edge
      for (const s of [-1, 1]) {
        const nn = [dx * s, 0, dz * s];
        const P0 = [x + out[0] * o0 + dx * s * th, z + out[2] * o0 + dz * s * th], P1 = [x + out[0] * o1 + dx * s * th, z + out[2] * o1 + dz * s * th];
        const c = (X, Y, Z) => E.col(nn, X, Y, Z, 1.05, [1, 1, 1]);
        n += E.quad(b, sm, E.V(P0[0], y0, P0[1], 0.5, st.h - 0.5, c(P0[0], y0, P0[1])), E.V(P1[0], y0, P1[1], st.w - 0.5, st.h - 0.5, c(P1[0], y0, P1[1])), E.V(P1[0], y0 + hh, P1[1], st.w - 0.5, 0.5, c(P1[0], y0 + hh, P1[1])), E.V(P0[0], y0 + hh, P0[1], 0.5, 0.5, c(P0[0], y0 + hh, P0[1])), nn);
      }
      const F0 = [x + out[0] * o1 - dx * th, z + out[2] * o1 - dz * th], F1 = [x + out[0] * o1 + dx * th, z + out[2] * o1 + dz * th];
      const cf = (X, Y, Z) => E.col(out, X, Y, Z, 0.9, [1, 1, 1]);
      n += E.quad(b, sm, E.V(F0[0], y0, F0[1], 0.5, st.h - 0.5, cf(F0[0], y0, F0[1])), E.V(F1[0], y0, F1[1], 1.5, st.h - 0.5, cf(F1[0], y0, F1[1])), E.V(F1[0], y0 + hh, F1[1], 1.5, 0.5, cf(F1[0], y0 + hh, F1[1])), E.V(F0[0], y0 + hh, F0[1], 0.5, 0.5, cf(F0[0], y0 + hh, F0[1])), out);
    }
    E.detail(false);
  }
  return n;
}

// ---- rooftop clutter on flat roofs ---------------------------------------------------------------------
function distEdges(b, x, z) {
  let d = Infinity;
  for (const r of [b.outer, ...b.holes]) for (let k = 0; k < r.length; k++) {
    const p = r[k], q = r[(k + 1) % r.length];
    const dx = q[0] - p[0], dz = q[1] - p[1], l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (z - p[1]) * dz) / l2));
    d = Math.min(d, Math.hypot(x - p[0] - t * dx, z - p[1] - t * dz));
  }
  return d;
}
function freeSpot(b, r, salt, tries = 24) {
  for (let k = 0; k < tries; k++) {
    const h = hash32(`${b.id}:${salt}:${k}`);
    const x = b.x0 + (b.x1 - b.x0) * (0.08 + 0.84 * ((h % 1000) / 1000)), z = b.z0 + (b.z1 - b.z0) * (0.08 + 0.84 * (((h >>> 10) % 1000) / 1000));
    if (!pointInPolygon(x, z, b.outer, b.holes) || distEdges(b, x, z) < r + 0.5 * (b._U || 100)) continue;
    if ((b.obstacles || []).some(([ox, oz, orr]) => Math.hypot(x - ox, z - oz) < r + orr)) continue;
    return [x, z];
  }
  return null;
}
const circle = (x, z, r, N = 6) => { const o = []; for (let i = 0; i < N; i++) { const a = (i / N) * Math.PI * 2 + Math.PI / N; o.push([x + Math.cos(a) * r, z + Math.sin(a) * r]); } return signedArea(o) < 0 ? o.reverse() : o; };

// a vertical cylinder (8 sides) from y0 to y1 with a lid; collision when solid
function cylinder(b, E, x, z, r, y0, y1, texName, tint, solid) {
  const tex = E.tex(texName), mat = E.mat(texName, { cms: 0, cmt: 0 });
  const ring = circle(x, z, r);
  let n = 0;
  const per = (2 * Math.PI * r) / ((tex.meters?.[0] || 1.2) * E.U) * tex.w / ring.length;
  const tt = ((y1 - y0) / ((tex.meters?.[1] || 1.2) * E.U)) * tex.h;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length];
    const nn = [(p[0] + q[0]) / 2 - x, 0, (p[1] + q[1]) / 2 - z].map((v, k, a) => v / (Math.hypot(a[0], a[2]) || 1));
    const c = (X, Y, Z) => E.col(nn, X, Y, Z, 1, tint);
    n += E.quad(b, mat, E.V(p[0], y0, p[1], i * per, tt, c(p[0], y0, p[1])), E.V(q[0], y0, q[1], (i + 1) * per, tt, c(q[0], y0, q[1])), E.V(q[0], y1, q[1], (i + 1) * per, 0, c(q[0], y1, q[1])), E.V(p[0], y1, p[1], i * per, 0, c(p[0], y1, p[1])), nn);
    if (solid) {
      const A = [Math.round(p[0]), Math.round(y0), Math.round(p[1])], B = [Math.round(q[0]), Math.round(y0), Math.round(q[1])];
      E.collision([A, B, [B[0], Math.round(y1), B[2]]], nn, 'box'); E.collision([A, [B[0], Math.round(y1), B[2]], [A[0], Math.round(y1), A[2]]], nn, 'box');
    }
  }
  for (let i = 1; i + 1 < ring.length; i++) {
    const t = [ring[0], ring[i], ring[i + 1]];
    n += E.tri(b, mat, t.map(([px, pz]) => E.V(px, y1, pz, 2 + (px - x) / r * 2, 2 + (pz - z) / r * 2, E.col([0, 1, 0], px, y1, pz, 1.08, tint))), [0, 1, 0]);
    if (solid) E.collision(t.map(([px, pz]) => [Math.round(px), Math.round(y1), Math.round(pz)]), [0, 1, 0], 'box');
  }
  return n;
}

export function rooftopWorld(b, E, y, reach) {
  const U = E.U, A = b.arch || {};
  b._U = U;
  const areaM = b.areaU / (U * U);
  if (areaM < 30) return 0;
  let n = 0;
  E.detail('small');
  try {
    if (A.tanks) {
      const tn = A.tanks === 'black' ? 'd/tank_black' : A.tanks === 'blue' ? 'd/tank_blue' : 'd/tank_white';
      const want = Math.max(1, Math.min(3, Math.round(areaM / 110)));
      for (let k = 0; k < want; k++) {
        const r = (A.tanks === 'blue' ? 0.55 : 0.7) * U;
        const s = freeSpot(b, r * 1.3, `tank${k}`);
        if (!s) break;
        const stand = A.tanks === 'white' && hash32(`${b.id}:st${k}`) % 2 ? 0.8 * U : 0;
        if (stand) n += cylinder(b, E, s[0], s[1], r * 0.9, y, y + stand, 'd/ledge', b.tint.map((v) => 0.6 * v), false);
        n += cylinder(b, E, s[0], s[1], r, y + stand, y + stand + (A.tanks === 'blue' ? 0.9 : 1.3) * U, tn, [1, 1, 1], reach);
        (b.obstacles ||= []).push([s[0], s[1], r * 1.3]);
      }
    }
    if (A.solar) {
      // a tilted collector facing the equator on a frame, its tank on top
      const s = freeSpot(b, 1.4 * U, 'solar');
      if (s) {
        const south = (b.place?.lat ?? 45) >= 0 ? 1 : -1; // (+z = south)
        const w = 1.0 * U, d = 0.9 * U, hi = 1.0 * U;
        const tex = E.tex('d/solar'), mat = E.mat('d/solar', { cms: 2, cmt: 2 });
        const P0 = [s[0] - w, y + 0.2 * U, s[1] + south * d], P1 = [s[0] + w, y + 0.2 * U, s[1] + south * d], P2 = [s[0] + w, y + hi, s[1] - south * d * 0.3], P3 = [s[0] - w, y + hi, s[1] - south * d * 0.3];
        const nn = [0, 0.8, south * 0.6];
        const c = (P) => E.col(nn, P[0], P[1], P[2], 1, [1, 1, 1]);
        n += E.quad(b, mat, E.V(...P0, 0.5, tex.h - 0.5, c(P0)), E.V(...P1, tex.w - 0.5, tex.h - 0.5, c(P1)), E.V(...P2, tex.w - 0.5, 0.5, c(P2)), E.V(...P3, 0.5, 0.5, c(P3)), nn);
        n += E.quad(b, mat, E.V(...P1, 0.5, 0.5, c(P1)), E.V(...P0, 1.5, 0.5, c(P0)), E.V(...P3, 1.5, 1.5, c(P3)), E.V(...P2, 0.5, 1.5, c(P2)), nn.map((v) => -v));
        // the tank: a short white cylinder lying along the top edge (drawn as a box)
        n += cylinder(b, E, s[0], s[1] - south * d * 0.55, 0.32 * U, y + hi - 0.1 * U, y + hi + 0.45 * U, 'd/tank_white', [1, 1, 1], false);
        (b.obstacles ||= []).push([s[0], s[1], 1.4 * U]);
      }
    }
    if (A.dishes) {
      const want = 1 + (hash32(`${b.id}:dn`) % Math.max(1, Math.min(4, Math.round(areaM / 120))));
      for (let k = 0; k < want; k++) {
        const s = freeSpot(b, 0.6 * U, `dish${k}`);
        if (!s) break;
        const tex = E.tex('d/dish'), mat = E.mat('d/dish', { cms: 2, cmt: 2 });
        const yaw = ((hash32(`${b.id}:dy${k}`) % 360) * Math.PI) / 180;
        const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
        const cy = y + 1.0 * U, r = 0.45 * U;
        const nn = [fx * 0.7, 0.7, fz * 0.7];
        const pts = [];
        for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; const ca = Math.cos(a) * r, sa = Math.sin(a) * r; pts.push([s[0] + rx * ca - fx * sa * 0.7, cy + sa * 0.7, s[1] + rz * ca - fz * sa * 0.7]); }
        const c = (P) => E.col(nn, P[0], P[1], P[2], 1.05, [1, 1, 1]);
        for (let i = 1; i + 1 < 8; i++) {
          const t = [pts[0], pts[i], pts[i + 1]];
          const st = (P) => [8 + ((P[0] - s[0]) * rx + (P[2] - s[1]) * rz) / r * 7, 8 - (P[1] - cy) / (r * 0.7) * 7];
          n += E.tri(b, mat, t.map((P) => E.V(...P, ...st(P), c(P))), nn);
          n += E.tri(b, mat, t.map((P) => E.V(...P, 1, 1, c(P).map((v) => v * 0.75))), nn.map((v) => -v));
        }
        // the post
        const pw = 0.06 * U;
        n += cylinder(b, E, s[0], s[1], pw, y, cy - 0.2 * U, 'd/tank_white', [0.6, 0.6, 0.62], false);
        (b.obstacles ||= []).push([s[0], s[1], 0.7 * U]);
      }
    }
  } finally { E.detail(false); }
  return n;
}

// a crenellated parapet band (alpha merlons) above the roof edge of adobe houses: double-sided strip per edge
export function crenels(b, E, y) {
  const U = E.U;
  if (!b.arch?.crenel) return 0;
  const tex = E.tex('d/crenel'), mat = E.mat('d/crenel', { alpha: true });
  const h = 0.6 * U;
  let n = 0;
  E.detail('mid');
  try {
    for (const r of [b.outer]) for (let i = 0; i < r.length; i++) {
      const p = r[i], q = r[(i + 1) % r.length];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < 1.5 * U) continue;
      const out = [(q[1] - p[1]) / len, 0, -(q[0] - p[0]) / len];
      const sw = (len / (1.2 * U)) * tex.w;
      const np = Math.max(1, Math.ceil(sw / 800));
      for (let j = 0; j < np; j++) {
        const f0 = j / np, f1 = (j + 1) / np;
        const A = [p[0] + (q[0] - p[0]) * f0, p[1] + (q[1] - p[1]) * f0], B = [p[0] + (q[0] - p[0]) * f1, p[1] + (q[1] - p[1]) * f1];
        const c = (X, Y, Z) => E.col(out, X, Y, Z, 1, b.tint);
        n += E.quad(b, mat, E.V(A[0], y, A[1], 0, tex.h - 0.5, c(A[0], y, A[1])), E.V(B[0], y, B[1], sw / np, tex.h - 0.5, c(B[0], y, B[1])), E.V(B[0], y + h, B[1], sw / np, 0.5, c(B[0], y + h, B[1])), E.V(A[0], y + h, A[1], 0, 0.5, c(A[0], y + h, A[1])), out);
      }
    }
  } finally { E.detail(false); }
  return n;
}

// gilded dome / finial metal (Orthodox onion domes) and the plain banded stone of a minaret shaft
reg('lm/gold', entry(32, 32, [1.5, 1.5]), () => {
  const p = new Pix(32, 32, 85);
  p.fill([214, 168, 70]).blotch(30, 8).noise(10);
  for (let y = 0; y < 32; y += 8) p.hline(0, 32, y, [246, 214, 130]);
  return p;
});
reg('d/minaret', entry(32, 64, [1.4, 4.0]), () => {
  const p = new Pix(32, 64, 87);
  p.fill([232, 226, 212]).blotch(8, 8).noise(6);
  for (let y = 0; y < 64; y += 8) p.hline(0, 32, y, [210, 204, 190]);
  p.rect(0, 0, 32, 3, [246, 242, 232]).rect(0, 3, 32, 5, [176, 170, 158]);
  p.rect(12, 26, 20, 44, [58, 54, 52]).rect(12, 26, 20, 28, [200, 194, 182]);
  return p;
});
