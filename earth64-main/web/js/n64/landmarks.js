// Landmarks: the buildings that make a place recognisable get real forms instead of extruded blocks.
//   - church towers: a belfry storey (louvred arches) under the roof, a pointed spire (OSM roof:shape
//     pyramidal / cone / spire, or a slender church tower without a tag) with a gallery, corner pinnacles
//     and a cross; gothic stone spires get the openwork stone texture
//   - domes and onion domes (roof:shape dome / onion, or a round church part), with a lantern on big ones
//   - amphitheatres (a big curved ring with a courtyard in an Italian / historic centre): travertine
//     arcades storey by storey, an attic storey
//   - skyscrapers: setback crowns (art-deco tiers / a glass tower's screen box), an antenna mast on the
//     tallest; New York water towers on mid-rise roofs
// detectLandmarks() runs after the style classification (bstyle.js), planLandmarkRoof() replaces
// buildings.js's roof planning for spires / domes, emitLandmarkRoof() / emitRoofExtras() draw them.
import { signedArea, pointInPolygon } from './geom.js';
import { hash32 } from './bstyle.js';
import './ltex.js';
import { Pix } from './facadetex.js';
import { registerPlaceholder } from './texlib.js';

const RELIG = /church|cathedral|chapel|religious|temple|mosque|synagogue|basilica|monastery/;
const RELIG_NAME = /kirche|\bdom\b|cathedral|church|chapel|kapelle|münster|basilica|basilika|duomo|chiesa|église|eglise|cattedrale|stift|turm|tower|campanile|clocher/i;

const centroid = (r) => { let x = 0, z = 0; for (const p of r) { x += p[0]; z += p[1]; } return [x / r.length, z / r.length]; };
// isoperimetric roundness: 1 for a circle, 0.785 for a square
function roundness(r) {
  let per = 0;
  for (let i = 0; i < r.length; i++) { const q = r[(i + 1) % r.length]; per += Math.hypot(q[0] - r[i][0], q[1] - r[i][1]); }
  return (4 * Math.PI * Math.abs(signedArea(r))) / Math.max(1, per * per);
}
// a regular polygon around the centroid with the footprint's area (round footprints with many corners)
function regular(r, n) {
  const [cx, cz] = centroid(r);
  const rad = Math.sqrt(Math.abs(signedArea(r)) / ((n / 2) * Math.sin((2 * Math.PI) / n)));
  const a0 = Math.atan2(r[0][1] - cz, r[0][0] - cx);
  const out = [];
  for (let i = 0; i < n; i++) { const a = a0 + (i / n) * Math.PI * 2; out.push([cx + Math.cos(a) * rad, cz + Math.sin(a) * rad]); }
  return signedArea(out) < 0 ? out.reverse() : out;
}

export function detectLandmarks(blds, P, region) {
  const U = P.U, mpu = P.mpu;
  const historic = /vienna|paris|rome|italy|central_europe|alps|iberia|greece|europe|hamburg|north_germany|netherlands/.test(region);
  const tallest = Math.max(0, ...blds.map((b) => b.top));
  const near = (b, rU) => blds.filter((o) => o !== b && Math.abs(o.cx - b.cx) < rU && Math.abs(o.cz - b.cz) < rU);
  for (const b of blds) {
    const src = b.src, tag = b.roofShapeTag || '';
    const hM = (b.top - b.gmax) * mpu, areaM = b.areaU * mpu * mpu;
    const width = 2 * Math.sqrt(areaM / Math.PI); // (metres, a circle of the same area)
    const churchy = b.style === 'church_stone' || RELIG.test(String(src.kind || '')) || RELIG_NAME.test(String(src.name || ''));
    const tagRise = Number.isFinite(src.roofHeight) && src.roofHeight > 0 ? src.roofHeight : 0;
    const round = b.outer.length >= 10 && roundness(b.outer) > 0.86;
    const slender = hM / Math.max(1, width) > 2.2;
    // highest thing around (a tower's own spire, not a part hidden inside a taller one)
    // (a much smaller part on top -- a dome's lantern -- does not count)
    const highestAround = near(b, 6 * U).every((o) => o.top <= b.top + 0.5 * U || o.areaU < 0.15 * b.areaU || !(Math.abs(o.cx - b.cx) < (b.x1 - b.x0) && Math.abs(o.cz - b.cz) < (b.z1 - b.z0)));
    // ---- the world's forms: a round part raised on another building (minHeight) is a dome
    // everywhere -- lead on mosques, gilded onions on Orthodox churches, copper elsewhere; a tiny slender
    // tower in an Islamic place is a minaret (a pencil spire with a balcony and a finial)
    const relig = b.place?.religion || 'christian';
    const raised = (Number(src.minHeight) || 0) > 2;
    const roundish = b.outer.length >= 8 && roundness(b.outer) > 0.86;
    const partRise = raised ? hM - Number(src.minHeight) : 0;
    if (!tag && raised && roundish && areaM > 12 && areaM < 4000) {
      b.lm = { type: 'dome', rise: Math.max(0.3 * width, Math.min(partRise, 0.75 * width)), church: relig === 'christian' || relig === 'orthodox',
        onion: relig === 'orthodox' && areaM < 300, mat: relig === 'islam' ? 'lead' : relig === 'orthodox' ? 'gold' : null, world: true };
      continue;
    }
    if (!tag && relig === 'islam' && areaM < 30 && hM > 16 && hM / Math.max(1, width) > 4.5) {
      b.lm = { type: 'spire', rise: Math.max(3, 2.8 * width), minaret: true, inferred: true, world: true };
      b.facade = { ...b.facade, upper: ['d/minaret'], ground: ['d/minaret'], storey: 4, groundStorey: 4, bay: 1.4, cornice: null, parapet: false, plinth: false, mirror: null, attic: null };
      b.style = 'minaret';
      b.tint = [0.97, 0.95, 0.9];
      b.roofDef = { tex: 'roof_lead', pitched: true };
      continue;
    }
    // ---- spires
    if (/pyramidal|cone|spire|conical/.test(tag) && areaM < 600 && (tagRise >= 0.8 * width || (churchy && tagRise > 0))) {
      b.lm = { type: 'spire', rise: tagRise || 1.6 * width, gothic: churchy && hM > 55 && /vienna|central_europe|europe|north_germany|alps/.test(region) };
    } else if (/dome|onion/.test(tag) && areaM < 4000) {
      b.lm = { type: 'dome', onion: /onion/.test(tag), rise: tagRise || 0.5 * width, church: churchy };
    } else if (!tag && churchy && slender && hM > 22 && areaM < 400 && highestAround && historic) {
      // an untagged church tower: a pointed spire on it
      b.lm = { type: 'spire', rise: Math.min(1.8 * width, 0.6 * hM), gothic: hM > 60 && /vienna|central_europe|north_germany/.test(region), inferred: true };
    } else if (!tag && round && churchy && areaM > 40 && areaM < 3000 && highestAround && hM > 10) {
      b.lm = { type: 'dome', onion: region === 'alps' || region === 'central_europe', rise: 0.5 * width, inferred: true, church: true };
    } else if (!tag && round && historic && areaM > 150 && areaM < 3000 && highestAround && hM > 15 && b.roofKind !== 'band') {
      // a round hall in a historic centre (an opera's auditorium, a rotunda): a low copper dome
      b.lm = { type: 'dome', rise: 0.28 * width, inferred: true, copper: true };
    }
    // ---- belfry storey on church towers (slender stone towers above the roofs around)
    if (churchy && slender && hM > 20 && areaM < 500) b.belfry = true;
    // ---- amphitheatres (an oval ring with a courtyard, many corners)
    const named = /colosse|colosseo|colosseum|amphithe|anfiteatro|arena/i.test(String(src.name || ''));
    if ((named || (b.holes.length && areaM > 5000 && b.outer.length >= 24 && roundness(b.outer) > 0.6 && /rome|italy|greece|iberia/.test(region))) && hM > 12) {
      b.lm = { type: 'arena' };
    }
    // ---- skyscraper crowns / antennas, water towers
    if (b.roofKind !== 'spire' && !b.lm && hM > 90 && areaM > 250) b.lm = { type: 'crown', mast: b.top >= tallest - 2 * U || hash32(`m${b.id}`) % 5 === 0 };
    if (!b.lm && region === 'nyc' && hM > 12 && hM < 70 && areaM > 150 && hash32(`wt${b.id}`) % 3 === 0) b.lm = { type: 'watertower' };
  }
  // a small tall part standing in the middle of a dome (its lantern, mapped separately): a little cupola
  for (const d of blds) {
    if (d.lm?.type !== 'dome') continue;
    for (const o of near(d, 8 * U)) {
      if (o.lm || o.areaU > 0.15 * d.areaU || o.top <= d.top || !pointInPolygon(o.cx, o.cz, d.outer, d.holes)) continue;
      const w = 2 * Math.sqrt((o.areaU * mpu * mpu) / Math.PI);
      o.lm = { type: 'dome', rise: 0.7 * w, inferred: false, copper: d.lm.copper, church: d.lm.church };
      o.style = d.style; o.facade = d.facade; o.tint = d.tint; o.wallRGB = d.wallRGB; o.groundRGB = d.groundRGB;
    }
  }
  // a building holding a mosque's / Orthodox church's dome parts is the mosque / church: its facade
  for (const d of blds) {
    if (!(d.lm?.world && d.lm.type === 'dome' && d.lm.mat)) continue;
    for (const o of near(d, 40 * U)) {
      if (o.lm || !o.worshipFacade || o.areaU < d.areaU || !pointInPolygon(d.cx, d.cz, o.outer, o.holes)) continue;
      o.style = o.worshipFacade.style; o.facade = o.worshipFacade.facade; o.worship = true;
      o.tint = [0.98, 0.96, 0.92]; o.wallRGB = [250, 246, 236]; o.groundRGB = o.wallRGB; o.arch = null;
    }
    if (d.worshipFacade) { d.style = d.worshipFacade.style; d.facade = d.worshipFacade.facade; d.tint = [0.98, 0.96, 0.92]; d.wallRGB = [250, 246, 236]; d.groundRGB = d.wallRGB; d.arch = null; }
  }
  // the inner rings of an amphitheatre (its tiers, mapped as separate rings inside it) are arena too
  const arenas = blds.filter((b) => b.lm?.type === 'arena');
  for (const b of blds) {
    if (b.lm || (b.top - b.gmax) * mpu < 2) continue;
    const ov = (a) => (Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0))) / Math.max(1, (b.x1 - b.x0) * (b.z1 - b.z0));
    if (arenas.some((a) => ov(a) > 0.75)) b.lm = { type: "arena" };
  }
  // amphitheatres: the arcade facade replaces the style (travertine, 3 arcaded storeys + an attic)
  for (const b of blds) if (b.lm?.type === 'arena') {
    b.facade = { ...b.facade, upper: ['lm/arena'], ground: [(b.top - b.gmax) * mpu < 9 ? 'lm/arena_attic' : 'lm/arena'], storey: 10.5, groundStorey: 10.5, bay: 6.2, cornice: null, parapet: false, plinth: false, attic: 'lm/arena_attic', colors: [[255, 255, 255]] };
    b.tint = [0.96, 0.95, 0.93];
    b.style = 'arena';
    b.wantPitched = false;
  }
}

// replaces planRoof for spires / domes: sets roofKind, eave, ridge, top and the roof ring. true = done.
export function planLandmarkRoof(b, P) {
  const lm = b.lm;
  if (!lm || (lm.type !== 'spire' && lm.type !== 'dome')) return false;
  const U = P.U;
  const minWall = 2.3 * U;
  let ring = b.outer;
  if (lm.type === 'dome' && ring.length > 16) ring = regular(ring, 16);
  else if (lm.type === 'spire' && ring.length > 8) ring = regular(ring, 8);
  else ring = ring.map((p) => [p[0], p[1]]);
  const rise = Math.round(lm.rise * U);
  // tagged heights include the roof; inferred spires / domes sit on top of the walls
  const tagged = !lm.inferred;
  const eave = tagged ? Math.max(Math.round(b.gmax + minWall), b.top - rise) : b.top;
  if (eave - b.gmax < minWall) return false;
  b.roofKind = lm.type;
  b.eave = eave;
  b.ridge = Math.round(eave + (tagged ? b.top - eave : rise));
  b.top = b.ridge;
  // (a regularised footprint: the walls follow it too)
  if (ring !== b.outer && ring.length !== b.outer.length && !b.holes.length) b.outer = ring.map((p) => [Math.round(p[0]), Math.round(p[1])]);
  b.lmRing = b.outer === ring ? ring : ring;
  b.parapet = 0;
  b.lmFaces = lm.type === 'spire' ? spireShape(b, U) : domeShape(b, U);
  return true;
}

// ---- shapes: lists of planar polygons (3D points) with texture hints ----------------------------------
// spire: a gallery inset, the pointed spire to the apex. Faces: { pts, kind: 'spire'|'gallery', edge }
function spireShape(b, U) {
  const ring = b.lmRing, [cx, cz] = centroid(ring);
  const width = 2 * Math.sqrt(Math.abs(signedArea(ring)) / Math.PI);
  const gal = Math.min(0.9 * U, 0.12 * width);
  const inset = ring.map(([x, z]) => { const dx = x - cx, dz = z - cz, l = Math.hypot(dx, dz) || 1; return [x - (dx / l) * gal * 1.08, z - (dz / l) * gal * 1.08]; });
  const y0 = b.eave, apex = [cx, b.ridge, cz];
  const faces = [];
  // the gallery floor (ring between the outline and the inset)
  for (let i = 0; i < ring.length; i++) {
    const j = (i + 1) % ring.length;
    faces.push({ kind: 'gallery', pts: [[ring[i][0], y0, ring[i][1]], [ring[j][0], y0, ring[j][1]], [inset[j][0], y0, inset[j][1]], [inset[i][0], y0, inset[i][1]]] });
  }
  for (let i = 0; i < inset.length; i++) {
    const j = (i + 1) % inset.length;
    faces.push({ kind: 'spire', pts: [[inset[i][0], y0, inset[i][1]], [inset[j][0], y0, inset[j][1]], apex], edge: i });
  }
  return { faces, inset, apex, ring, gal };
}
// dome: rings of a profile (r factor, y factor) from the outline to the top (+ a lantern on big ones)
function domeShape(b, U) {
  const ring = b.lmRing, [cx, cz] = centroid(ring);
  const rad = Math.sqrt(Math.abs(signedArea(ring)) / Math.PI);
  const rise = b.ridge - b.eave;
  let prof;
  if (b.lm.onion) prof = [[1, 0], [1.16, 0.2], [1.12, 0.38], [0.82, 0.56], [0.42, 0.72], [0.14, 0.86], [0.04, 1]];
  else {
    prof = [];
    const K = 6, lantern = rad * P_U(U) > 6;
    const top = lantern ? 0.2 : 0;
    for (let k = 0; k <= K; k++) { const th = (k / K) * (Math.PI / 2); const r = Math.cos(th); if (r < top) break; prof.push([r, Math.sin(th) * (lantern ? 0.8 : 1)]); }
    if (lantern) { const last = prof[prof.length - 1]; prof.push([last[0], 0.8], [0.18, 0.8], [0.18, 0.93], [0.04, 1]); }
    else prof.push([0.02, 1]);
  }
  const rings = prof.map(([f, h]) => ring.map(([x, z]) => [cx + (x - cx) * f, b.eave + h * rise, cz + (z - cz) * f]));
  const faces = [];
  for (let k = 0; k + 1 < rings.length; k++) {
    const A = rings[k], B = rings[k + 1];
    for (let i = 0; i < ring.length; i++) {
      const j = (i + 1) % ring.length;
      faces.push({ kind: 'dome', band: k, pts: [A[i], A[j], B[j], B[i]], i });
    }
  }
  return { faces, rings, prof, apex: [cx, b.ridge, cz], ring };
}
const P_U = (U) => 1 / U; // (units -> metres)

// roof faces for collision / roofY: triangles (pts3), the near-vertical ones (|n.y| small) as walls
export function landmarkRoofFaces(b) {
  const out = [];
  for (const f of b.lmFaces.faces) {
    const p = f.pts;
    for (let k = 1; k + 1 < p.length; k++) {
      const t = [p[0], p[k], p[k + 1]];
      const ux = t[1][0] - t[0][0], uy = t[1][1] - t[0][1], uz = t[1][2] - t[0][2], vx = t[2][0] - t[0][0], vy = t[2][1] - t[0][1], vz = t[2][2] - t[0][2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz);
      if (l < 1) continue;
      out.push({ pts3: t, ring: t.map((q) => [q[0], q[2]]), ny: Math.abs(ny) / l, holes: [] });
    }
  }
  return out;
}

// ---- emission ----------------------------------------------------------------------------------------
// E: emitters from buildings.js { quad, tri, V, col(n, x, y, z, k, tint), mat(name, opts), tex(name), plainMat, collision }
export function emitLandmarkRoof(b, E) {
  if (b.roofKind === 'spire') return emitSpire(b, E);
  if (b.roofKind === 'dome') return emitDome(b, E);
  return 0;
}

const sub = (a, c) => [a[0] - c[0], a[1] - c[1], a[2] - c[2]];
const crs = (a, c) => [a[1] * c[2] - a[2] * c[1], a[2] * c[0] - a[0] * c[2], a[0] * c[1] - a[1] * c[0]];
const nrm = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
// outward normal of a planar polygon (away from the axis point c, upwards for flat ones)
function outN(pts, c) {
  let n = nrm(crs(sub(pts[1], pts[0]), sub(pts[2], pts[0])));
  const m = pts.reduce((a, p) => [a[0] + p[0] / pts.length, a[1] + p[1] / pts.length, a[2] + p[2] / pts.length], [0, 0, 0]);
  const d = [m[0] - c[0], 0, m[2] - c[2]];
  if (n[0] * d[0] + n[2] * d[2] + n[1] * 0.001 < 0 || (Math.abs(n[0] * d[0] + n[2] * d[2]) < 1e-6 && n[1] < 0)) n = n.map((v) => -v);
  return n;
}

function emitSpire(b, E) {
  const { faces, inset, apex, ring } = b.lmFaces;
  const U = E.U;
  const gothic = b.lm.gothic;
  let texName = gothic ? 'lm/spire' : (b.roofDef?.tex || 'roof_slate');
  if (!E.tex(texName)) texName = 'roof_zinc';
  const tex = E.tex(texName);
  const mat = E.mat(texName, { cms: 0, cmt: 0 });
  const tint = gothic ? b.tint : E.roofTint(tex);
  let n = 0;
  const c = [apex[0], b.eave, apex[2]];
  for (const f of faces) {
    if (f.kind === 'gallery') {
      // the gallery walk: stone, a floor
      const g = E.tex('lm/tracery');
      const gm = E.mat('lm/tracery', { cms: 0, cmt: 0 });
      const vs = f.pts.map((p, i) => E.V(p[0], p[1], p[2], (i === 1 || i === 2 ? 1 : 0) * g.w, i >= 2 ? 2 : 14, E.col([0, 1, 0], p[0], p[1], p[2], 0.9, b.tint)));
      n += E.quad(b, gm, vs[0], vs[1], vs[2], vs[3], [0, 1, 0]);
      continue;
    }
    // the spire face, in vertical bands (texture range, smoother light)
    const [A, B] = f.pts;
    const nn = outN(f.pts, c);
    const edgeLen = Math.hypot(B[0] - A[0], B[2] - A[2]);
    const slant = Math.hypot(apex[0] - (A[0] + B[0]) / 2, apex[1] - A[1], apex[2] - (A[2] + B[2]) / 2);
    const m = tex.meters || [2.4, 2.4];
    const sW = (edgeLen / (m[0] * U)) * tex.w, tH = (slant / (m[1] * U)) * tex.h;
    const nb = Math.max(1, Math.ceil(tH / 800));
    for (let k = 0; k < nb; k++) {
      const f0 = k / nb, f1 = (k + 1) / nb;
      const L = (P, f) => [P[0] + (apex[0] - P[0]) * f, P[1] + (apex[1] - P[1]) * f, P[2] + (apex[2] - P[2]) * f];
      const a0 = L(A, f0), b0 = L(B, f0), a1 = L(A, f1), b1 = L(B, f1);
      const tOff = Math.floor((tH * (1 - f1)) / tex.h) * tex.h;
      const T = (f) => tH * (1 - f) - tOff;
      const s0 = (1 - f0) * sW, s1 = (1 - f1) * sW;
      const k0 = 1 - 0.1 * (1 - f0), k1 = 1 - 0.1 * (1 - f1); // (a little lighter towards the top)
      const vA = E.V(...a0, sW / 2 - s0 / 2, T(f0), E.col(nn, ...a0, k0, tint)), vB = E.V(...b0, sW / 2 + s0 / 2, T(f0), E.col(nn, ...b0, k0, tint));
      const vC = E.V(...b1, sW / 2 + s1 / 2, T(f1), E.col(nn, ...b1, k1, tint)), vD = E.V(...a1, sW / 2 - s1 / 2, T(f1), E.col(nn, ...a1, k1, tint));
      if (f1 >= 0.999) n += E.tri(b, mat, [vA, vB, vC], nn);
      else n += E.quad(b, mat, vA, vB, vC, vD, nn);
    }
  }
  // gallery parapet (tracery) on the outline, pinnacles at the corners, the cross on the apex
  n += parapetRing(b, E, ring, b.eave, Math.round(1.1 * U));
  const width = 2 * Math.sqrt(Math.abs(signedArea(ring)) / Math.PI);
  if (gothic || width * (1 / U) > 5) {
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i], q = inset[i];
      const x = (p[0] * 2 + q[0]) / 3, z = (p[1] * 2 + q[1]) / 3;
      n += pinnacle(b, E, x, b.eave, z, 0.32 * U, (gothic ? 4.2 : 2.2) * U, tex, mat, tint);
    }
  }
  if (b.lm.minaret) n += finial(b, E, apex, Math.max(1.2 * U, Math.min(2.4 * U, (b.ridge - b.eave) * 0.25)));
  else n += cross(b, E, apex, Math.max(1.6 * U, Math.min(4 * U, (b.ridge - b.eave) * 0.06)));
  return n;
}

// a gilded finial (a slim spike with a ball) on a secular dome
function finial(b, E, apex, h) {
  const m = E.plainMat();
  const gold = (n3, x, y, z) => E.col(n3, x, y, z, 1.0, [0.9, 0.74, 0.36]);
  let n = 0;
  const r = h * 0.12, ball = apex[1] + h * 0.3;
  const P = (a, rr, y) => [apex[0] + Math.cos(a) * rr, y, apex[2] + Math.sin(a) * rr];
  for (let i = 0; i < 4; i++) {
    const a0 = (i / 4) * Math.PI * 2, a1 = ((i + 1) / 4) * Math.PI * 2, am = (a0 + a1) / 2;
    const nn = [Math.cos(am), 0.3, Math.sin(am)];
    const A = P(a0, r, apex[1]), B = P(a1, r, apex[1]), C = P(a1, r * 1.8, ball), D = P(a0, r * 1.8, ball), T = [apex[0], apex[1] + h, apex[2]];
    n += E.quad(b, m, E.V(...A, 0, 0, gold(nn, ...A)), E.V(...B, 0, 0, gold(nn, ...B)), E.V(...C, 0, 0, gold(nn, ...C)), E.V(...D, 0, 0, gold(nn, ...D)), nn);
    n += E.tri(b, m, [E.V(...D, 0, 0, gold(nn, ...D)), E.V(...C, 0, 0, gold(nn, ...C)), E.V(...T, 0, 0, gold([0, 1, 0], ...T))], nn);
  }
  return n;
}

// a small square pyramid on a short shaft (gothic pinnacle / turret)
function pinnacle(b, E, x, y, z, hw, h, tex, mat, tint) {
  let n = 0;
  const shaft = h * 0.35;
  const c = [[-hw, -hw], [hw, -hw], [hw, hw], [-hw, hw]].map(([a, d]) => [x + a, z + d]);
  const apex = [x, y + h, z];
  for (let i = 0; i < 4; i++) {
    const p = c[i], q = c[(i + 1) % 4];
    const o = nrm([(p[0] + q[0]) / 2 - x, 0, (p[1] + q[1]) / 2 - z]);
    const col = (yy) => E.col(o, p[0], yy, p[1], 0.95, tint);
    n += E.quad(b, mat, E.V(p[0], y, p[1], 0, tex.h, col(y)), E.V(q[0], y, q[1], 16, tex.h, col(y)), E.V(q[0], y + shaft, q[1], 16, tex.h - 20, col(y + shaft)), E.V(p[0], y + shaft, p[1], 0, tex.h - 20, col(y + shaft)), o);
    const on = nrm([o[0], 0.5, o[2]]);
    n += E.tri(b, mat, [E.V(p[0], y + shaft, p[1], 0, 40, col(y + shaft)), E.V(q[0], y + shaft, q[1], 16, 40, col(y + shaft)), E.V(apex[0], apex[1], apex[2], 8, 0, E.col(on, ...apex, 1.05, tint))], on);
  }
  return n;
}

// the cross / finial on an apex: two crossed double-sided plates, plain gilded colour
function cross(b, E, apex, h) {
  const m = E.plainMat();
  const w = h * 0.09, arm = h * 0.32, ay = apex[1] + h * 0.62;
  const gold = (n3, x, y, z) => E.col(n3, x, y, z, 1.0, [0.86, 0.7, 0.36]);
  let n = 0;
  for (const [ux, uz] of [[1, 0], [0, 1]]) {
    const nx = -uz, nz = ux;
    const P = (a, y) => [apex[0] + ux * a, y, apex[2] + uz * a];
    for (const s of [1, -1]) {
      const nn = [nx * s, 0, nz * s];
      const q = (a0, y0, a1, y1) => { const A = P(a0, y0), B = P(a1, y0), C = P(a1, y1), D = P(a0, y1); n += E.quad(b, m, E.V(...A, 0, 0, gold(nn, ...A)), E.V(...B, 0, 0, gold(nn, ...B)), E.V(...C, 0, 0, gold(nn, ...C)), E.V(...D, 0, 0, gold(nn, ...D)), nn); };
      q(-w, apex[1] - w, w, apex[1] + h);
      q(-arm, ay - w, arm, ay + w);
    }
  }
  return n;
}

// a low pierced parapet on a ring's edges (outer face + inner face), no collision (a gallery up high)
function parapetRing(b, E, ring, y, h) {
  const t = E.tex('lm/tracery');
  const m = E.mat('lm/tracery', { cms: 0, cmt: 2 });
  let n = 0;
  const [cx, cz] = centroid(ring);
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const o = nrm([(p[0] + q[0]) / 2 - cx, 0, (p[1] + q[1]) / 2 - cz]);
    const s1 = (len / (2.0 * E.U)) * t.w;
    const col = (x, yy, z, nn) => E.col(nn, x, yy, z, 1, b.tint);
    n += E.quad(b, m, E.V(p[0], y, p[1], 0, t.h - 0.5, col(p[0], y, p[1], o)), E.V(q[0], y, q[1], s1, t.h - 0.5, col(q[0], y, q[1], o)), E.V(q[0], y + h, q[1], s1, 0.5, col(q[0], y + h, q[1], o)), E.V(p[0], y + h, p[1], 0, 0.5, col(p[0], y + h, p[1], o)), o);
    const ni = o.map((v) => -v);
    n += E.quad(b, m, E.V(q[0], y, q[1], 0, t.h - 0.5, col(q[0], y, q[1], ni)), E.V(p[0], y, p[1], s1, t.h - 0.5, col(p[0], y, p[1], ni)), E.V(p[0], y + h, p[1], s1, 0.5, col(p[0], y + h, p[1], ni)), E.V(q[0], y + h, q[1], 0, 0.5, col(q[0], y + h, q[1], ni)), ni);
  }
  return n;
}

function emitDome(b, E) {
  const { faces, rings, apex, prof } = b.lmFaces;
  const U = E.U;
  const texName = b.lm.mat === 'gold' ? 'lm/gold' : b.lm.mat === 'lead' ? (E.tex('roof_lead') ? 'roof_lead' : 'roof_zinc') : b.lm.copper ? 'roof_copper' : b.roofDef?.tex || 'roof_copper';
  const tex = E.tex(texName);
  const mat = E.mat(texName, { cms: 0, cmt: 0 });
  const tint = E.roofTint(tex);
  const ring = rings[0];
  const nRing = ring.length;
  let per = 0;
  for (let i = 0; i < nRing; i++) per += Math.hypot(ring[(i + 1) % nRing][0] - ring[i][0], ring[(i + 1) % nRing][2] - ring[i][2]);
  const m = tex.meters || [2.4, 2.4];
  const reps = Math.max(2, Math.round(per / (m[0] * U) / 2) * 2); // (whole repeats around: seamless)
  // arc length along the meridian per ring
  const arc = [0];
  for (let k = 1; k < rings.length; k++) arc.push(arc[k - 1] + Math.hypot(Math.hypot(rings[k][0][0] - rings[k - 1][0][0], rings[k][0][2] - rings[k - 1][0][2]), rings[k][0][1] - rings[k - 1][0][1]));
  const c = [apex[0], b.eave, apex[2]];
  let n = 0;
  // (the lantern's vertical walls: the round belfry stone)
  for (const f of faces) {
    const k = f.band, i = f.i, j = (i + 1) % nRing;
    const lanternWall = prof[k][0] === prof[k + 1][0] && prof[k][0] < 0.5;
    const s0 = (i / nRing) * reps * tex.w, s1 = ((i + 1) / nRing) * reps * tex.w;
    const sOff = Math.floor(s0 / tex.w) * tex.w;
    const t0 = (arc[k] / (m[1] * U)) * tex.h, t1 = (arc[k + 1] / (m[1] * U)) * tex.h;
    const tOff = Math.floor(t0 / tex.h) * tex.h;
    const nn = outN(f.pts, c);
    const pts = f.pts;
    const vn = (p, kk) => { const d = nrm([p[0] - c[0], 0, p[2] - c[2]]); const up = (prof[kk + 1]?.[1] ?? 1) - (prof[kk - 1]?.[1] ?? 0); const out = (prof[kk - 1]?.[0] ?? prof[kk][0]) - (prof[kk + 1]?.[0] ?? 0); return nrm([d[0] * up, out * 0.8, d[2] * up]); };
    const mt = lanternWall ? E.mat('lm/belfry_round', { cms: 0, cmt: 0 }) : mat;
    if (lanternWall) E.tex('lm/belfry_round');
    const V4 = [
      E.V(...pts[0], s0 - sOff, t0 - tOff, E.col(vn(pts[0], k), ...pts[0], 1, lanternWall ? b.tint : tint)),
      E.V(...pts[1], s1 - sOff, t0 - tOff, E.col(vn(pts[1], k), ...pts[1], 1, lanternWall ? b.tint : tint)),
      E.V(...pts[2], s1 - sOff, lanternWall ? 0.5 : t1 - tOff, E.col(vn(pts[2], k + 1), ...pts[2], 1, lanternWall ? b.tint : tint)),
      E.V(...pts[3], s0 - sOff, lanternWall ? 0.5 : t1 - tOff, E.col(vn(pts[3], k + 1), ...pts[3], 1, lanternWall ? b.tint : tint)),
    ];
    if (lanternWall) { V4[0].t = V4[1].t = 63.5; V4[0].s = 0; V4[1].s = 64; V4[2].s = 64; V4[3].s = 0; }
    if (Math.hypot(pts[2][0] - pts[3][0], pts[2][2] - pts[3][2]) < 2) n += E.tri(b, mt, [V4[0], V4[1], V4[2]], nn);
    else n += E.quad(b, mt, V4[0], V4[1], V4[2], V4[3], nn);
  }
  if (b.lm.church) n += cross(b, E, apex, Math.max(1.4 * U, Math.min(3.5 * U, (b.ridge - b.eave) * 0.12)));
  else n += finial(b, E, apex, Math.max(1.2 * U, Math.min(3 * U, (b.ridge - b.eave) * 0.1)));
  return n;
}

// ---- roof extras: skyscraper crowns, antenna masts, water towers -------------------------------------
export function emitRoofExtras(b, E) {
  if (!b.lm || b.roofKind !== 'flat') return 0;
  if (b.lm.type === 'crown') return crown(b, E);
  if (b.lm.type === 'watertower') return waterTower(b, E);
  return 0;
}

// an inset copy of the footprint (convex-ish: towards the centroid by d)
const shrink = (r, d) => { const [cx, cz] = centroid(r); return r.map(([x, z]) => { const dx = x - cx, dz = z - cz, l = Math.hypot(dx, dz) || 1; const k = Math.max(0.1, (l - d) / l); return [cx + dx * k, cz + dz * k]; }); };

function prism(b, E, ring, y0, y1, texName, tint, { sM = null, cap = true, capTex = null } = {}) {
  const tex = E.tex(texName);
  const mat = E.mat(texName, { cms: 0, cmt: 0 });
  const m = tex.meters || [3, 3];
  let n = 0;
  const [cx, cz] = centroid(ring);
  let a0 = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 2) continue;
    const o = nrm([(q[1] - p[1]), 0, -(q[0] - p[0])]);
    const oo = (o[0] * ((p[0] + q[0]) / 2 - cx) + o[2] * ((p[1] + q[1]) / 2 - cz)) < 0 ? o.map((v) => -v) : o;
    const sA = ((a0 / ((sM || m[0]) * E.U)) * tex.w) % tex.w, sB = sA + (len / ((sM || m[0]) * E.U)) * tex.w;
    a0 += len;
    const tB = ((y1 - y0) / (m[1] * E.U)) * tex.h;
    const nV = Math.max(1, Math.ceil(tB / 900));
    for (let v = 0; v < nV; v++) {
      const ya = y0 + ((y1 - y0) * v) / nV, yb = y0 + ((y1 - y0) * (v + 1)) / nV;
      const ta = tB * (1 - v / nV), tb = tB * (1 - (v + 1) / nV), off = Math.floor(tb / tex.h) * tex.h;
      const col = (x, y, z) => E.col(oo, x, y, z, 1, tint);
      const nH = Math.max(1, Math.ceil((sB - sA) / 800));
      for (let h = 0; h < nH; h++) {
        const f0 = h / nH, f1 = (h + 1) / nH;
        const P0 = [p[0] + (q[0] - p[0]) * f0, p[1] + (q[1] - p[1]) * f0], P1 = [p[0] + (q[0] - p[0]) * f1, p[1] + (q[1] - p[1]) * f1];
        const s0 = sA + (sB - sA) * f0, s1 = sA + (sB - sA) * f1, so = Math.floor(s0 / tex.w) * tex.w;
        n += E.quad(b, mat, E.V(P0[0], ya, P0[1], s0 - so, ta - off, col(P0[0], ya, P0[1])), E.V(P1[0], ya, P1[1], s1 - so, ta - off, col(P1[0], ya, P1[1])), E.V(P1[0], yb, P1[1], s1 - so, tb - off, col(P1[0], yb, P1[1])), E.V(P0[0], yb, P0[1], s0 - so, tb - off, col(P0[0], yb, P0[1])), oo);
      }
    }
  }
  if (cap) {
    const ctex = E.tex(capTex || texName), cm = E.mat(capTex || texName, { cms: 0, cmt: 0 });
    const tris = [];
    for (let i = 1; i + 1 < ring.length; i++) tris.push([ring[0], ring[i], ring[i + 1]]);
    for (const t of tris) {
      const cmM = (ctex.meters || [3, 3])[0] * E.U, sc = ctex.w / cmM;
      const vs = t.map(([x, z]) => E.V(x, y1, z, Math.max(-1000, Math.min(1000, (x - cx) * sc)), Math.max(-1000, Math.min(1000, (z - cz) * sc)), E.col([0, 1, 0], x, y1, z, 0.95, tint)));
      n += E.tri(b, cm, vs, [0, 1, 0]);
    }
  }
  return n;
}

function crown(b, E) {
  const U = E.U;
  let n = 0;
  const deco = b.style === 'artdeco_stone' || b.style === 'brownstone';
  const w = Math.sqrt(b.areaU);
  let ring = b.outer.length > 12 ? regular(b.outer, 8) : b.outer;
  let y = b.top + (b.parapet || 0);
  const tiers = deco ? 3 : 1;
  for (let k = 0; k < tiers; k++) {
    ring = shrink(ring, (deco ? 0.11 : 0.16) * w);
    const h = Math.round((deco ? 4.5 - k : 5.5) * U);
    n += prism(b, E, ring, y, y + h, deco ? 'lm/deco_crown' : 'd/metal', deco ? b.tint.map((v) => Math.min(1, v * 1.05)) : [0.9, 0.92, 0.95], { capTex: 'roof_tar_flat' });
    y += h;
  }
  if (b.lm.mast) {
    // the antenna mast: a slim tapering box, red-white
    const r0 = 0.6 * U, h = Math.min(60 * U, Math.max(14 * U, 0.18 * (b.top - b.gmax)));
    const [cx, cz] = centroid(ring);
    const sq = (r) => [[cx - r, cz - r], [cx + r, cz - r], [cx + r, cz + r], [cx - r, cz + r]];
    n += prism(b, E, sq(r0 * 1.6), y, y + 3 * U, 'd/metal', [0.85, 0.86, 0.88]);
    n += prism(b, E, sq(r0), y + 3 * U, y + h * 0.6, 'd/metal', [0.92, 0.9, 0.9]);
    n += prism(b, E, sq(r0 * 0.5), y + h * 0.6, y + h, 'd/metal', [0.95, 0.45, 0.4]);
  }
  return n;
}

function waterTower(b, E) {
  const U = E.U;
  // a free spot on the roof, away from the edges
  const r = 2.0 * U, legH = 3.2 * U, tankH = 4.2 * U;
  let spot = null;
  for (let k = 0; k < 30 && !spot; k++) {
    const h = hash32(`${b.id}:wt${k}`);
    const x = b.x0 + (b.x1 - b.x0) * (0.2 + 0.6 * ((h % 1000) / 1000)), z = b.z0 + (b.z1 - b.z0) * (0.2 + 0.6 * (((h >>> 10) % 1000) / 1000));
    const ok = [[0, 0], [r * 1.6, 0], [-r * 1.6, 0], [0, r * 1.6], [0, -r * 1.6]].every(([dx, dz]) => pointInPolygon(x + dx, z + dz, b.outer, b.holes));
    if (ok) spot = [x, z];
  }
  if (!spot) return 0;
  const [x, z] = spot, y = b.top;
  const N = 8;
  const circ = (rr) => { const o = []; for (let i = 0; i < N; i++) { const a = (i / N) * Math.PI * 2; o.push([x + Math.cos(a) * rr, z + Math.sin(a) * rr]); } return signedArea(o) < 0 ? o.reverse() : o; };
  let n = 0;
  // legs (four thin posts) + the tank + the conical cap
  for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const lx = x + dx * r * 0.62, lz = z + dz * r * 0.62, lw = 0.13 * U;
    n += prism(b, E, [[lx - lw, lz - lw], [lx + lw, lz - lw], [lx + lw, lz + lw], [lx - lw, lz + lw]], y, y + legH, 'd/metal', [0.4, 0.38, 0.36], { cap: false });
  }
  const tank = circ(r);
  n += prism(b, E, tank, y + legH, y + legH + tankH, 'lm/water_tower', [1, 1, 1], { cap: false, sM: 1.0 });
  // underside of the tank
  const um = E.mat('lm/water_tower', { cms: 0, cmt: 0 });
  for (let i = 1; i + 1 < N; i++) n += E.tri(b, um, [tank[0], tank[i + 1], tank[i]].map(([px, pz]) => E.V(px, y + legH, pz, 4, 4, [70, 60, 52])), [0, -1, 0]);
  const capY = y + legH + tankH, apex = [x, capY + 1.6 * U, z];
  const cm = E.mat('lm/water_tower', { cms: 0, cmt: 0 });
  for (let i = 0; i < N; i++) {
    const p = tank[i], q = tank[(i + 1) % N];
    const nn = nrm([(p[0] + q[0]) / 2 - x, 0.9 * U, (p[1] + q[1]) / 2 - z]);
    n += E.tri(b, cm, [E.V(p[0], capY, p[1], 0, 30, E.col(nn, p[0], capY, p[1], 0.8, [0.7, 0.66, 0.62])), E.V(q[0], capY, q[1], 8, 30, E.col(nn, q[0], capY, q[1], 0.8, [0.7, 0.66, 0.62])), E.V(...apex, 4, 0, E.col(nn, ...apex, 0.8, [0.7, 0.66, 0.62]))], nn);
  }
  // collision: the tank as an octagonal column (walls) with its cap as a floor, when the roof is reachable
  if ((b.top - b.gmax) * (1 / U) < 35) {
    for (let i = 0; i < N; i++) {
      const p = tank[i], q = tank[(i + 1) % N];
      const o = nrm([(p[0] + q[0]) / 2 - x, 0, (p[1] + q[1]) / 2 - z]);
      const A = [Math.round(p[0]), Math.round(y), Math.round(p[1])], B = [Math.round(q[0]), Math.round(y), Math.round(q[1])];
      const C = [B[0], Math.round(capY), B[2]], D = [A[0], Math.round(capY), A[2]];
      E.collision([A, B, C], o, 'box'); E.collision([A, C, D], o, 'box');
    }
    for (let i = 1; i + 1 < N; i++) E.collision([tank[0], tank[i], tank[i + 1]].map(([px, pz]) => [Math.round(px), Math.round(capY), Math.round(pz)]), [0, 1, 0], 'box');
  }
  return n;
}

// ---- a landmark's glazed tile roof: the photo's roof colours as a clean chevron pattern ---------------
// (the photo itself on a steep roof shows lean and cast shadows; its colours are what make the roof
// recognisable). -> texture name, or null when the roof is not colourful (its plain material then)
export function glazedRoof(b, P) {
  if (!P.img || !P.imgX) return null;
  const img = P.img, cols = [];
  const step = Math.max(P.U * 0.3, (b.x1 - b.x0) / 80);
  for (let z = b.z0; z < b.z1; z += step) for (let x = b.x0; x < b.x1; x += step) {
    if (!pointInPolygon(x, z, b.outer, b.holes)) continue;
    const i = Math.floor(P.imgX(x)), j = Math.floor(P.imgZ(z));
    if (i < 0 || j < 0 || i >= img.width || j >= img.height) continue;
    const o = (j * img.width + i) * 4;
    const c = [img.data[o], img.data[o + 1], img.data[o + 2]];
    const l = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
    if (l < 55) continue; // (shadows)
    cols.push(c);
  }
  if (cols.length < 60) return null;
  // hue histogram of the saturated pixels
  const hueOf = ([r, g, bb]) => { const mx = Math.max(r, g, bb), mn = Math.min(r, g, bb); if (mx - mn < 1) return 0; const h = mx === r ? (g - bb) / (mx - mn) : mx === g ? 2 + (bb - r) / (mx - mn) : 4 + (r - g) / (mx - mn); return ((h * 60) + 360) % 360; };
  const sat = (c) => { const mx = Math.max(...c), mn = Math.min(...c); return mx ? (mx - mn) / mx : 0; };
  const bins = new Array(12).fill(0);
  let nSat = 0;
  for (const c of cols) if (sat(c) > 0.28) { const h = Math.floor(hueOf(c) / 30) % 12; if (h >= 7 && h <= 8) continue; bins[h]++; nSat++; } // (blue: sky reflections / shadow)
  // two hue groups at least 90 degrees apart, each a real share of the roof
  const order = bins.map((v, i) => [v, i]).sort((a, c) => c[0] - a[0]);
  const g1 = order[0][1];
  const g2e = order.find(([v, i]) => Math.min(Math.abs(i - g1), 12 - Math.abs(i - g1)) >= 2 && v > nSat * 0.1);
  if (nSat < cols.length * 0.2 || !g2e) return null;
  // the palette: the two hue groups, a dark and a light from the unsaturated rest
  const groups = [g1, g2e[1]];
  const mean = (list) => { const m = [0, 0, 0]; for (const c of list) for (let k = 0; k < 3; k++) m[k] += c[k] / list.length; return m; };
  const pal = groups.map((g) => mean(cols.filter((c) => sat(c) > 0.28 && Math.floor(hueOf(c) / 30) % 12 === g)));
  const rest = cols.filter((c) => sat(c) <= 0.28).map((c) => [0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2], c]).sort((a, c) => a[0] - c[0]);
  const dark = rest.length ? mean(rest.slice(0, Math.max(1, rest.length >> 2)).map((r) => r[1])).map((v) => v * 0.6) : [40, 40, 40];
  const light = rest.length ? mean(rest.slice(-Math.max(1, rest.length >> 2)).map((r) => r[1])) : [220, 214, 200];
  const boost = (c) => { const l = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]; return c.map((v) => Math.max(0, Math.min(255, (l + (v - l) * 1.35) * 1.08))); };
  const palette = [boost(pal[0]), dark, boost(pal[1]), light];
  const name = `lm/roof_glazed_${String(b.id).replace(/[^A-Za-z0-9_]/g, '_')}`;
  registerPlaceholder(name, { file: null, n64: { format: 'ci4', w: 64, h: 64 }, wrap: "repeat", meters: [7, 7], tint: false, alpha: false, placeholder: true }, () => {
    const p = new Pix(64, 64, 777);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      const band = Math.floor((y + Math.abs((x % 32) - 16)) / 8) % 4;
      const k = (y % 4 === 3 ? 0.74 : 1) * ((x + (Math.floor(y / 4) % 2) * 2) % 4 === 0 ? 0.86 : 1.02);
      p.set(x, y, palette[band].map((v) => v * k));
    }
    p.noise(6);
    return p.done();
  });
  return name;
}
