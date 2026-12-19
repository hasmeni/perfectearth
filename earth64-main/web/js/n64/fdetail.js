// Facade details as geometry (docs/LOOK.md v3): shop awnings with signs on the ground floor, balconies
// (Paris's continuous wrought-iron balconies on the 2nd and 5th floors, single balconies elsewhere).
// Called per wall edge from buildings.js with its emitters E (landmarks.js documents them).
//   edge = { p, q, len, out, a0, bayLen, bottom }   (p, q in xz units; out = outward normal; a0 = where
//          the edge starts along its run of straight walls; bayLen = the run's bay length)
import { hash32 } from './bstyle.js';
import { AWNINGS, SIGN_NAMES } from './ltex.js';

const SHOP_STYLES = new Set(['haussmann', 'vienna_stucco', 'mediterranean', 'plaster_generic', 'brownstone']);

// per building: which details it has (decided once)
export function facadePlan(b, P) {
  const h = hash32(`${b.id}:fd`);
  const plan = { shops: false, awning: null, sign: null, balconies: [], single: null };
  const urban = !/alps|usa|world/.test(b.region || '');
  if (SHOP_STYLES.has(b.style) && urban && (b.top - b.gmax) * P.mpu > 7 && h % 100 < (b.style === 'brownstone' ? 30 : 62)) {
    plan.shops = true;
    plan.awning = AWNINGS[(h >>> 7) % AWNINGS.length];
    plan.sign = SIGN_NAMES[(h >>> 11) % SIGN_NAMES.length];
    plan.awningEvery = 2; // (every second bay: shops between the doors)
  }
  if (b.style === 'haussmann') plan.balconies = (h >>> 4) % 3 === 0 ? [1, 4] : [1];
  else if (b.style === 'vienna_stucco' && (h >>> 3) % 3 === 0) plan.single = { storeys: [0], every: 2 };
  else if (b.style === 'mediterranean' && (h >>> 5) % 2 === 0) plan.single = { storeys: [0, 1, 2, 3, 4, 5], every: 1 + ((h >>> 9) % 2) };
  else if (b.style === 'plaster_generic' && /paris|vienna|central_europe|italy|rome|iberia/.test(b.region || '') && (h >>> 5) % 4 === 0) plan.single = { storeys: [0], every: 2 };
  return plan;
}

const bayCentres = (edge, U, margin) => {
  const out = [];
  if (!(edge.bayLen > 0)) return out;
  const k0 = Math.ceil(edge.a0 / edge.bayLen - 0.5), k1 = Math.floor((edge.a0 + edge.len) / edge.bayLen - 0.5);
  for (let k = k0; k <= k1; k++) {
    const d = (k + 0.5) * edge.bayLen - edge.a0;
    if (d > margin && d < edge.len - margin) out.push({ k, d });
  }
  return out;
};

// shop awnings (sloped striped cloth with a valance, a floor for Mario) and a sign board above each
export function shopFront(b, E, edge, yTop, reach) {
  const U = E.U, plan = b.fplan;
  if (!plan?.shops) return 0;
  const { p, q, len, out } = edge;
  const dx = (q[0] - p[0]) / len, dz = (q[1] - p[1]) / len;
  const tex = E.tex(plan.awning), mat = E.mat(plan.awning, { cms: 0, cmt: 2 });
  const stex = E.tex(plan.sign), smat = E.mat(plan.sign, { cms: 2, cmt: 2 });
  let n = 0;
  const w = Math.min(edge.bayLen * 0.82, 3.0 * U) / 2;
  const dep = 1.25 * U, drop = 0.7 * U, val = 0.28 * U;
  const yA = yTop - 0.55 * U; // the awning's top edge on the wall
  const at = (d, o, y) => [p[0] + dx * d + out[0] * o, y, p[1] + dz * d + out[2] * o];
  for (const { k, d } of bayCentres(edge, U, w + 0.3 * U)) {
    if (k % plan.awningEvery) continue;
    const A = at(d - w, 2, yA), B = at(d + w, 2, yA), C = at(d + w, dep, yA - drop), D = at(d - w, dep, yA - drop);
    const sl = [out[0] * 0.5, 0.86, out[2] * 0.5];
    const sW = ((2 * w) / U) * tex.w; // (one stripe repeat per metre)
    const c = (P3, nn, k2 = 1) => E.col(nn, P3[0], P3[1], P3[2], k2, [1, 1, 1]);
    // top (lit), underside (shade, warm), valance (front + the two ends)
    n += E.quad(b, mat, E.V(...D, 0, 25, c(D, sl)), E.V(...C, sW, 25, c(C, sl)), E.V(...B, sW, 0.5, c(B, sl)), E.V(...A, 0, 0.5, c(A, sl)), sl);
    const dn = [0, -1, 0];
    n += E.quad(b, mat, E.V(...A, 0, 4, c(A, dn, 0.75)), E.V(...B, sW, 4, c(B, dn, 0.75)), E.V(...C, sW, 20, c(C, dn, 0.75)), E.V(...D, 0, 20, c(D, dn, 0.75)), dn);
    const C2 = [C[0], C[1] - val, C[2]], D2 = [D[0], D[1] - val, D[2]];
    n += E.quad(b, mat, E.V(...D2, 0, tex.h - 0.5, c(D2, out)), E.V(...C2, sW, tex.h - 0.5, c(C2, out)), E.V(...C, sW, 26, c(C, out)), E.V(...D, 0, 26, c(D, out)), out);
    for (const [P0, P1, P2, s] of []) { // (the valance ends: left out, too small to matter)
      const nn = [dx * s, 0, dz * s];
      n += E.tri(b, mat, [E.V(...P0, 0, 2, c(P0, nn, 0.9)), E.V(...P1, 10, 20, c(P1, nn, 0.9)), E.V(...P2, 10, tex.h - 0.5, c(P2, nn, 0.9))], nn);
    }
    // a floor for Mario (when he can get there: the street level)
    if (reach) {
      const R = (P3) => P3.map((v) => Math.round(v));
      E.collision([R(A), R(B), R(C)], [0, 1, 0], 'awning'); E.collision([R(A), R(C), R(D)], [0, 1, 0], 'awning');
    }
    // the sign above
    const sh = 0.5 * U, sy0 = yA + 0.08 * U, sw = Math.min(w * 0.9, 1.4 * U);
    if (!b.realSigns && yTop - sy0 > sh + 0.05 * U && (k / plan.awningEvery) % 2 === 0) { // (real signs: signs.js puts them here)
      const a = at(d - sw, 5, sy0), bb = at(d + sw, 5, sy0), cc = at(d + sw, 5, sy0 + sh), dd = at(d - sw, 5, sy0 + sh);
      E.detail('small');
      n += E.quad(b, smat, E.V(...a, 0.5, stex.h - 0.5, c(a, out)), E.V(...bb, stex.w - 0.5, stex.h - 0.5, c(bb, out)), E.V(...cc, stex.w - 0.5, 0.5, c(cc, out)), E.V(...dd, 0.5, 0.5, c(dd, out)), out);
      E.detail('mid');
    }
  }
  return n;
}

// balconies: a stone slab (top = a floor for Mario) and a wrought-iron rail (alpha, double-sided)
function balcony(b, E, edge, d0, d1, y, reach, { ends = true, under = true } = {}) {
  const U = E.U;
  const { p, q, len, out } = edge;
  const dx = (q[0] - p[0]) / len, dz = (q[1] - p[1]) / len;
  const dep = 0.75 * U, th = 0.22 * U, railH = 1.0 * U;
  const at = (d, o, yy) => [p[0] + dx * d + out[0] * o, yy, p[1] + dz * d + out[2] * o];
  const stone = E.tex('facade/cornice_stone') ? 'facade/cornice_stone' : null;
  const sm = stone ? E.mat(stone, { cms: 0, cmt: 0 }) : E.plainMat();
  const rt = E.tex('d/balcony_rail'), rm = E.mat('d/balcony_rail', { alpha: true });
  const tint = b.tint.map((v) => Math.min(1, 0.4 + 0.6 * v));
  const c = (P3, nn, k = 1, t = tint) => E.col(nn, P3[0], P3[1], P3[2], k, t);
  let n = 0;
  (b._bands ||= []).push({ p, q, a0: d0, a1: d1, y0: y - th, y1: y + railH, dep }); // (signs.js: blade signs stay clear)
  const A = at(d0, 0, y), B = at(d1, 0, y), C = at(d1, dep, y), D = at(d0, dep, y);
  const L = Math.hypot(B[0] - A[0], B[2] - A[2]);
  const sw = (L / (3 * U)) * 64;
  const up = [0, 1, 0], dn = [0, -1, 0];
  n += E.quad(b, sm, E.V(...A, 0, 1, c(A, up)), E.V(...B, sw, 1, c(B, up)), E.V(...C, sw, 3, c(C, up)), E.V(...D, 0, 3, c(D, up)), up);
  const C2 = [C[0], y - th, C[2]], D2 = [D[0], y - th, D[2]], A2 = [A[0], y - th, A[2]], B2 = [B[0], y - th, B[2]];
  n += E.quad(b, sm, E.V(...D2, 0, 15, c(D2, out)), E.V(...C2, sw, 15, c(C2, out)), E.V(...C, sw, 9, c(C, out)), E.V(...D, 0, 9, c(D, out)), out);
  if (under) n += E.quad(b, sm, E.V(...A2, 0, 13, c(A2, dn, 0.7)), E.V(...B2, sw, 13, c(B2, dn, 0.7)), E.V(...C2, sw, 15, c(C2, dn, 0.7)), E.V(...D2, 0, 15, c(D2, dn, 0.7)), dn);
  for (const [P0, P1, P2, P3, s] of ends ? [[A2, D2, D, A, -1], [C2, B2, B, C, 1]] : []) { const nn = [dx * s, 0, dz * s]; n += E.quad(b, sm, E.V(...P0, 0, 15, c(P0, nn, 0.85)), E.V(...P1, 4, 15, c(P1, nn, 0.85)), E.V(...P2, 4, 9, c(P2, nn, 0.85)), E.V(...P3, 0, 9, c(P3, nn, 0.85)), nn); }
  // the rail: front + ends, one quad each (double-sided material)
  const iron = [1, 1, 1];
  const rq = (P0, P1) => {
    const l = Math.hypot(P1[0] - P0[0], P1[2] - P0[2]);
    const s1 = (l / U) * rt.w;
    const T0 = [P0[0], y + railH, P0[2]], T1 = [P1[0], y + railH, P1[2]];
    const nn = [-(P1[2] - P0[2]) / l, 0, (P1[0] - P0[0]) / l];
    n += E.quad(b, rm, E.V(...P0, 0, rt.h - 0.5, c(P0, out, 1, iron)), E.V(...P1, s1, rt.h - 0.5, c(P1, out, 1, iron)), E.V(...T1, s1, 0.5, c(T1, out, 1, iron)), E.V(...T0, 0, 0.5, c(T0, out, 1, iron)), nn);
  };
  const inset = 0.06 * U;
  const Di = at(d0 + inset, dep - inset, y), Ci = at(d1 - inset, dep - inset, y);
  rq(Di, Ci); if (ends) { rq(at(d0 + inset, 0, y), Di); rq(Ci, at(d1 - inset, 0, y)); }
  if (reach) {
    const R = (P3) => P3.map((v) => Math.round(v));
    E.collision([R(A), R(B), R(C)], up, 'balcony'); E.collision([R(A), R(C), R(D)], up, 'balcony');
    // the slab's front and ends as walls (it sticks out of the facade)
    for (const [P0, P1, nn] of ends ? [[D, C, out], [A, D, [-dx, 0, -dz]], [C, B, [dx, 0, dz]]] : [[D, C, out]]) {
      const a = R([P0[0], y - th, P0[2]]), bb = R([P1[0], y - th, P1[2]]), cc = R([P1[0], y, P1[2]]), dd = R([P0[0], y, P0[2]]);
      E.collision([a, bb, cc], nn, 'balcony'); E.collision([a, cc, dd], nn, 'balcony');
    }
  }
  return n;
}

// the edge's balconies: storey k's floor line = yGF + k * stU
export function balconies(b, E, edge, yGF, stU, nUp, reachY) {
  const U = E.U, plan = b.fplan;
  if (!plan || edge.len < 2.5 * U || nUp < 2) return 0;
  let n = 0;
  E.detail('mid'); // (balconies: the near-detail chunks, drawn within ~35 m)
  try {
  for (const k of plan.balconies) {
    if (k >= nUp - 0) continue;
    const y = Math.round(yGF + k * stU);
    // continuous: the whole edge but its ends
    const m = 0.35 * U;
    if (edge.len > 2 * m + U) { const L = edge.len - 2 * m, np = Math.ceil(L / (8 * U)); for (let j = 0; j < np; j++) n += balcony(b, E, edge, m + (L * j) / np, m + (L * (j + 1)) / np, y, y < reachY, { ends: false, under: false }); }
  }
  if (plan.single) {
    const w = Math.min(edge.bayLen * 0.36, 0.85 * U);
    for (const k of plan.single.storeys) {
      if (k >= nUp - 1) continue;
      const y = Math.round(yGF + k * stU);
      for (const { k: bk, d } of bayCentres(edge, U, w + 0.3 * U)) if (bk % plan.single.every === 0) n += balcony(b, E, edge, d - w, d + w, y, y < reachY);
    }
  }
  } finally { E.detail(false); }
  return n;
}
