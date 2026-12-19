// Boats moored along town quays (quays.js mooring spots): a Dutch houseboat or canal cruiser, a north-European barge,
// a Thai long-tail boat, a plain launch elsewhere. Vertex-coloured boxes and tapered hulls (~30-40 triangles each),
// floating at the water line, the deck a floor Mario can climb onto from the water (collision kind 'prop': the hull's
// sides are walls, the deck and the cabin roof floors).
//   buildBoats(spots, { U, light, country, lat, lon, emit(tri), collide(tri, kind), max })
const clampC = (v) => Math.max(0, Math.min(255, Math.round(v)));

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

// the boat kinds: length, beam, freeboard, cabin (fraction of the length, height), colours
const KINDS = {
  houseboat: { L: 14, B: 4.2, fb: 0.5, cab: [0.8, 2.2], hull: [[40, 62, 52], [52, 58, 80], [70, 40, 36]], cabin: [[150, 112, 72], [190, 184, 168], [96, 120, 92]], roof: [70, 68, 64] },
  cruiser: { L: 11, B: 3.0, fb: 0.55, cab: [0.45, 1.0], hull: [[36, 40, 52], [120, 40, 36]], cabin: [[220, 220, 214]], roof: [200, 200, 196] },
  barge: { L: 16, B: 4.4, fb: 0.7, cab: [0.18, 1.6], hull: [[34, 36, 40], [60, 30, 28]], cabin: [[220, 214, 200]], roof: [60, 60, 60] },
  longtail: { L: 9, B: 1.6, fb: 0.4, cab: [0.35, 1.3], hull: [[120, 78, 44], [96, 60, 36]], cabin: [[150, 110, 70]], roof: [120, 50, 40] },
  launch: { L: 7, B: 2.4, fb: 0.5, cab: [0.3, 1.0], hull: [[230, 230, 226], [40, 70, 120]], cabin: [[220, 220, 220]], roof: [200, 200, 200] },
};

export function boatKind(country, lat, lon, r) {
  if (country === 'sea') return 'longtail';
  if (country === 'eu' && lat > 51 && lon < 10) return r < 0.6 ? 'houseboat' : 'cruiser';
  if (country === 'eu' || country === 'nordic' || country === 'uk') return r < 0.5 ? 'barge' : 'cruiser';
  return 'launch';
}

export function buildBoats(spots, { U, vs = U, light, country, lat, lon, emit, collide, max = 14 }) {
  const stats = { boats: 0, tris: 0 };
  const lit = (c, n) => { const s = light.shade(n); return [clampC(c[0] * s[0] * 1.05), clampC(c[1] * s[1] * 1.05), clampC(c[2] * s[2] * 1.05)]; };
  const V = (p, c) => ({ x: Math.round(p[0]), y: Math.round(p[1]), z: Math.round(p[2]), s: 0, t: 0, r: c[0], g: c[1], b: c[2], a: 255 });
  const face = (pts, c, n, col) => {
    const cc = lit(c, n);
    for (let k = 1; k + 1 < pts.length; k++) {
      emit(orient([V(pts[0], cc), V(pts[k], cc), V(pts[k + 1], cc)], n)); stats.tris++;
      if (col) collide(orientP([pts[0], pts[k], pts[k + 1]].map((p) => p.map(Math.round)), n), 'prop');
    }
  };
  const used = [];
  for (const sp of spots) {
    if (stats.boats >= max) break;
    const r = rng(Math.round(sp.x * 7 + sp.z * 13));
    const kind = boatKind(country, lat, lon, r());
    const K = KINDS[kind];
    if (used.some((u) => Math.hypot(u[0] - sp.x, u[1] - sp.z) < (K.L + 6) * U)) continue;
    // along the wall (u), out from it (n: towards the water), half a beam + 0.4 m off the wall
    const [ux, uz] = sp.u, [nx, nz] = sp.n;
    const L = K.L * U / 2, B = K.B * U / 2, off = B + 0.4 * U;
    const cx = sp.x + nx * off, cz = sp.z + nz * off, wl = sp.level;
    if (!sp.fits(cx, cz, L, B, ux, uz)) continue;
    used.push([cx, cz]);
    const at = (a, b, y) => [cx + ux * a + nx * b, y, cz + uz * a + nz * b];
    const top = wl + K.fb * vs, keel = wl - 0.5 * vs;
    // the hull: deck outline (a pointed bow at +L) and a narrower bottom
    const deck = [[-L, -B], [L * 0.7, -B], [L, 0], [L * 0.7, B], [-L, B]];
    const bot = deck.map(([a, b]) => [a * 0.92, b * 0.7]);
    const hull = (K.hull[Math.floor(r() * K.hull.length)]);
    for (let i = 0; i < deck.length; i++) {
      const j = (i + 1) % deck.length;
      const p = [at(...deck[i], top), at(...deck[j], top), at(...bot[j], keel), at(...bot[i], keel)];
      const m = at((deck[i][0] + deck[j][0]) / 2, (deck[i][1] + deck[j][1]) / 2, 0), ln = Math.hypot(m[0] - cx, m[2] - cz) || 1;
      face(p, hull, [(m[0] - cx) / ln, 0, (m[2] - cz) / ln], true);
    }
    // a light stripe under the gunwale on bigger boats: the deck itself (wood / painted) as the floor
    face(deck.map(([a, b]) => at(a, b, top)), kind === 'longtail' ? [140, 100, 62] : [120, 104, 84], [0, 1, 0], true);
    // the cabin
    const [cf, ch] = K.cab, cl = L * cf, cb = B * (kind === 'longtail' ? 0.8 : 0.8), c0 = kind === 'barge' ? -L * 0.9 : -cl * 0.9;
    const cabin = K.cabin[Math.floor(r() * K.cabin.length)];
    const y1 = top + ch * vs;
    const cq = [[c0, -cb], [c0 + cl * 2, -cb], [c0 + cl * 2, cb], [c0, cb]];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      const da = cq[j][0] - cq[i][0], db = cq[j][1] - cq[i][1], l = Math.hypot(da, db) || 1;
      const n = [ux * (db / l) - nx * (da / l), 0, uz * (db / l) - nz * (da / l)];
      // (outward: for a CCW quad in (a, b) the right-hand normal; orient() fixes the winding either way)
      const ca = (cq[i][0] + cq[j][0]) / 2 - (c0 + cl), cbb = (cq[i][1] + cq[j][1]) / 2;
      const out = [ux * ca + nx * cbb, 0, uz * ca + nz * cbb];
      const nn = n[0] * out[0] + n[2] * out[2] >= 0 ? n : n.map((v) => -v);
      face([at(...cq[i], top), at(...cq[j], top), at(...cq[j], y1), at(...cq[i], y1)], cabin, nn, true);
      // windows: a dark band on the long sides
      if (Math.abs(db) < 1 && cl > 1.2 * U) {
        const wy0 = top + ch * vs * 0.45, wy1 = top + ch * vs * 0.75, e = 0.06 * U;
        face([at(cq[i][0] + Math.sign(da) * 0.4 * U, cq[i][1] + Math.sign(cbb) * e, wy0), at(cq[j][0] - Math.sign(da) * 0.4 * U, cq[j][1] + Math.sign(cbb) * e, wy0), at(cq[j][0] - Math.sign(da) * 0.4 * U, cq[j][1] + Math.sign(cbb) * e, wy1), at(cq[i][0] + Math.sign(da) * 0.4 * U, cq[i][1] + Math.sign(cbb) * e, wy1)], [40, 50, 60], nn, false);
      }
    }
    face(cq.map(([a, b]) => at(a, b, y1)), K.roof, [0, 1, 0], true);
    stats.boats++;
  }
  return stats;
}

function nrm(a, b, c) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - b[0], vy = c[1] - b[1], vz = c[2] - b[2];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
}
function orient(t, d) { const n = nrm(...t.map((v) => [v.x, v.y, v.z])); return n[0] * d[0] + n[1] * d[1] + n[2] * d[2] >= 0 ? t : [t[0], t[2], t[1]]; }
function orientP(t, d) { const n = nrm(...t); return n[0] * d[0] + n[1] * d[1] + n[2] * d[2] >= 0 ? t : [t[0], t[2], t[1]]; }
