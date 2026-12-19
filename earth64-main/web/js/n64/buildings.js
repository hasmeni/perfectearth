// Buildings (docs/LOOK.md): footprints extruded to their height with real-looking architecture from
// a shared texture library (texlib.js; styles in bstyle.js):
//  - a style per building from the region, height, footprint, kind, the photo's roof colour and its
//    block (bstyle.js); variant + tint per building;
//  - facades in vertical bands: plinth (stone, also the exposed basement on slopes), a distinct ground
//    floor, the upper storeys (texture rows aligned to whole storeys, columns to whole bays per run of
//    nearly straight walls, so windows are never cut at corners), a protruding cornice, parapets on
//    flat roofs;
//  - roofs: gabled / hipped on rectangles, banded hipped / pyramidal / mansard roofs on any footprint
//    (roofs.js), fire walls where the roof meets a neighbour; flat roofs with the photo (low buildings)
//    or a gravel / tar material, rooftop boxes;
//  - baked light (light.js): sun + sky per face, sun shadows from other buildings, AO at the foot and in
//    inner corners;
//  - collision: outward walls in pieces <= MAX_PIECE wide (and <= 4000 tall), roofs as floors starting
//    exactly on the wall tops, parapets / fire walls / gables as walls, nothing hidden in a neighbour.
import { signedArea, simplifyRing, triangulate, orientedRect, pointInPolygon, bounds, clipRect } from './geom.js';
import { facing, sm64Normal } from './terrain.js';
import { makeLight } from './light.js';
import { classifyBuildings, hash32 } from './bstyle.js';
import { bandRoof, insetRing, triangulate3, planeOf, clipHalf } from './roofs.js';
import { hexColor } from './facadetex.js';
import { makeSampler, packTexels, unpack } from './texture.js';
import { photoRoofs } from './photoroof.js';
import { facadePlan, shopFront, balconies } from './fdetail.js';
import { dormers, chimneys } from './roofdetail.js';
import { glazedRoof, detectLandmarks, planLandmarkRoof, landmarkRoofFaces, emitLandmarkRoof, emitRoofExtras } from './landmarks.js';
import { worldFacade, rooftopWorld, crenels } from './worlddetail.js';

// (profiling: E64_BOFF=storeys,photo,mirror,buttress,shops,balc,roofdet turns features off in Node)
const BOFF = (typeof process !== 'undefined' && process.env && process.env.E64_BOFF) || '';
export const MAX_PIECE = 900;     // collision wall piece width (units)
export const MAX_RING = 40;       // corners per footprint ring
// the level's shared light (light.js; level.js passes model.light as ctx.light)
let LT = makeLight(null);
export const SUN = LT.sun; // (the default light's sun, for code without a scene)
const lightRGB = (n, sun = 1, ao = 1) => LT.shade(n, { ao, shadow: 1 - sun });
// a facade's light: the shared sun + sky (light.js), plus what real streets have and a bare sky model
// lacks: warm light bounced off the sunlit street and the facades opposite (strongest low down), so
// walls in shadow read clear and luminous instead of murky; a gentle darkening towards the street.
function wallLight(n, sun, ao, hM) {
  const L = LT.shade(n, { ao, shadow: 1 - sun });
  const low = 1 - Math.min(1, Math.max(0, hM / 22));
  const bounce = [0.13, 0.11, 0.085].map((v) => v * (0.55 + 0.45 * low) * (1 - 0.6 * sun));
  const grad = 0.92 + 0.08 * Math.min(1, Math.max(0, hM / 16));
  return L.map((v, k) => Math.min(1, (v + bounce[k]) * grad));
}

// ambient occlusion towards a floor: 1 at `h` above it and higher, `floor` at it (smoothstep)
function aoUp(dy, h, floor = 0.62) {
  const t = Math.max(0, Math.min(1, dy / Math.max(1, h)));
  return floor + (1 - floor) * t * t * (3 - 2 * t);
}

// scene buildings -> prepared buildings (unit space, simplified, heights resolved, styled, roofs planned)
// opts: simplifyM (metres), minAreaM2, maxCount, lib (texture library, for manifest styles)
export function prepareBuildings(scene, P, { simplifyM = 0.5, minAreaM2 = 12, maxCount = 4000, lib = null } = {}) {
  const U = P.U;
  const out = [];
  for (const b of scene.buildings || []) {
    if (!b.outline || b.outline.length < 3) continue;
    if (b.lmProxy) continue; // (a landmark model's stand-in for the ground's shadows and the map: lmplace.js draws it)
    // (long curved outlines -- an amphitheatre, a round tower -- are simplified further: <= MAX_RING
    // corners per ring, each corner costs walls, trims and roof faces)
    const simp = (ring) => { let tol = simplifyM * U, r = simplifyRing(ring, tol); while (r.length > MAX_RING && tol < 40 * U) { tol *= 1.4; r = simplifyRing(ring, tol); } return r; };
    let outer = simp(b.outline.map(([x, z]) => [x * U, z * U]));
    if (outer.length < 3) continue;
    const areaU = Math.abs(signedArea(outer));
    // (tiny but tall parts stay: minarets, spires, chimneys of landmarks)
    if (areaU * P.mpu * P.mpu < minAreaM2 && !(areaU * P.mpu * P.mpu >= 3 && (b.height || 0) > 15)) continue;
    if (signedArea(outer) < 0) outer.reverse();
    const holes = [];
    for (const h of b.holes || []) {
      let r = simp(h.map(([x, z]) => [x * U, z * U]));
      if (r.length < 3 || Math.abs(signedArea(r)) * P.mpu * P.mpu < 4) continue;
      if (signedArea(r) > 0) r.reverse();
      holes.push(r);
    }
    // integer vertices: walls, roofs and collision all use exactly these points
    outer = dedupe(outer.map((p) => [Math.round(p[0]), Math.round(p[1])]));
    if (outer.length < 3 || signedArea(outer) <= 0) continue;
    out.push({ src: b, outer, holes: holes.map((r) => dedupe(r.map((p) => [Math.round(p[0]), Math.round(p[1])]))).filter((r) => r.length >= 3 && signedArea(r) < 0), areaU, id: b.id ?? out.length });
  }
  // keep the biggest when there are too many
  out.sort((a, b) => (b.areaU * (b.src.height || 8)) - (a.areaU * (a.src.height || 8)));
  out.length = Math.min(out.length, maxCount);
  for (const b of out) {
    const [x0, z0, x1, z1] = bounds(b.outer);
    let gmin = Infinity, gmax = -Infinity;
    for (const r of [b.outer, ...b.holes]) for (let i = 0; i < r.length; i++) {
      const p = r[i], q = r[(i + 1) % r.length];
      const n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 150));
      for (let k = 0; k < n; k++) {
        const g = P.height(p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n);
        gmin = Math.min(gmin, g); gmax = Math.max(gmax, g);
      }
    }
    const hM = Math.max(2.5, b.src.height || 8);
    const baseY = Number.isFinite(b.src.base) ? Math.min(P.toY(b.src.base), gmin) : gmin;
    let top = Math.round(Math.max(gmax + 2.3 * U, baseY + hM * U));
    if (top > 30000) top = 30000;
    Object.assign(b, { x0, z0, x1, z1, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, gmin: Math.round(gmin), gmax: Math.round(gmax), bottom: Math.round(Math.min(gmin, baseY)) - 40, top, hM });
  }
  const cls = classifyBuildings(scene, out, P, lib);
  detectLandmarks(out, P, cls.region);
  // edges for neighbour detection (fire walls, shared walls)
  const edgeOwner = edgeMap(out);
  for (let bi = 0; bi < out.length; bi++) planRoof(out[bi], bi, out, edgeOwner, P);
  return out;
}

function dedupe(r) {
  const o = [];
  for (const p of r) if (!o.length || o[o.length - 1][0] !== p[0] || o[o.length - 1][1] !== p[1]) o.push(p);
  while (o.length > 1 && o[0][0] === o[o.length - 1][0] && o[0][1] === o[o.length - 1][1]) o.pop();
  return o;
}

const key = (p) => `${Math.round(p[0] / 4)},${Math.round(p[1] / 4)}`;
function edgeMap(list) {
  const m = new Map();
  list.forEach((b, bi) => {
    for (const r of [b.outer, ...b.holes]) for (let i = 0; i < r.length; i++) {
      const k = `${key(r[i])}|${key(r[(i + 1) % r.length])}`;
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(bi);
    }
  });
  return m;
}
const reverseOwners = (m, p, q, bi) => (m.get(`${key(q)}|${key(p)}`) || []).filter((o) => o !== bi);

// the roof: flat (+ parapet), a rectangle's gabled / hipped roof, or a band roof on any footprint
function planRoof(b, bi, list, edgeOwner, P) {
  const U = P.U, mpu = P.mpu;
  const minUp = 2.3 * U;
  const f = b.facade;
  const tagShape = b.roofShapeTag;
  const tagH = Number.isFinite(b.src.roofHeight) && b.src.roofHeight > 0 ? b.src.roofHeight * U : 0;
  b.roofKind = 'flat';
  b.parapet = 0;
  if (planLandmarkRoof(b, P)) return; // spires, domes (landmarks.js)
  const wallH = b.top - b.gmax;
  if (b.wantPitched && wallH > minUp + 0.6 * U) {
    const rect = !b.holes.length ? orientedRect(b.outer) : null;
    const fill = rect ? b.areaU / (4 * rect.hl * rect.hw) : 0;
    // (the world model, archfamily.js, sets b.gableWanted / b.roofAngle from the culture's habits)
    const gableWanted = tagShape ? /gabled|saltbox|gambrel/.test(tagShape) && !/half-hipped/.test(tagShape)
      : b.gableWanted !== undefined ? b.gableWanted
      : (/alps|hamburg|netherlands|north_germany|usa/.test(b.region) || b.style === 'alpine_chalet' || b.style === 'brick_warehouse') && (hash32(`g${b.id}`) % 4 !== 0);
    const angleDeg = tagShape === 'mansard' || (b.style === 'haussmann' && !tagShape) ? 62
      : b.roofAngle ? b.roofAngle
      : b.region === 'alps' || b.style === 'alpine_chalet' ? 27 : b.roofMat === 'terracotta' ? 31 : b.style === 'church_stone' ? 48 : 38;
    const slope = Math.tan((angleDeg * Math.PI) / 180);
    if (rect && fill > 0.86 && rect.hw * mpu < 11 && (gableWanted || /hipped/.test(tagShape || '') && rect.hw * mpu < 9)) {
      // rectangle roofs: the walls follow the rectangle
      b.rect = rect;
      b.roofKind = gableWanted ? 'gabled' : 'hipped';
      let rise = tagH || rect.hw * slope;
      rise = Math.max(0.8 * U, Math.min(rise, rect.hw * 1.2));
      if (tagH) { b.eave = Math.max(Math.round(b.gmax + minUp), Math.round(b.top - rise)); b.ridge = Math.round(Math.max(b.eave + 0.8 * U, b.top)); }
      else { b.eave = b.top; b.ridge = Math.round(b.top + rise); }
      const { cx, cz, ux, uz, hl, hw } = rect;
      const c = [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]].map(([a, bb]) => [Math.round(cx + a * ux - bb * uz), Math.round(cz + a * uz + bb * ux)]);
      b.outer = signedArea(c) < 0 ? c.reverse() : c;
      b.top = b.ridge;
      b.slope = (b.ridge - b.eave) / hw;
      return;
    }
    // band roof: depth per edge, 0 where a neighbour of about the same height continues the roof
    const pyramid = /pyramidal|cone|dome|onion/.test(tagShape || '');
    const mansard = angleDeg > 55;
    const depthWant = pyramid ? Math.sqrt(b.areaU) : mansard ? 2.4 * U : tagH ? Math.max(1.2 * U, tagH / slope) : Math.min(7 * U, 0.5 * Math.sqrt(b.areaU));
    const rings = [b.outer, ...b.holes];
    const depths = rings.map((r) => r.map((p, i) => {
      const q = r[(i + 1) % r.length];
      const nbs = reverseOwners(edgeOwner, p, q, bi);
      return nbs.some((o) => list[o].top >= b.top - 1.5 * U) ? 0 : depthWant;
    }));
    if (depths.flat().every((d) => d === 0)) { /* inside a block of equals: flat */ }
    else {
      const maxRise = pyramid ? (tagH || Math.sqrt(b.areaU) * 0.6) : tagH || 7 * U * slope;
      const r = bandRoof(rings, depths, 0, pyramid ? 10 : slope, { maxRise });
      if (r && r.topY > 0.5 * U) {
        const rise = r.topY;
        if (tagH || pyramid) { b.eave = Math.max(Math.round(b.gmax + minUp), Math.round(b.top - rise)); }
        else b.eave = b.top;
        b.roofKind = 'band';
        b.band = r;
        b.ridge = Math.round(b.eave + rise);
        b.top = b.ridge;
        b.slope = r.slope;
        return;
      }
    }
  }
  b.eave = b.top; b.ridge = b.top;
  const hM = (b.top - b.gmax) * mpu;
  // parapets where the style has them (modern, warehouses, towers); a style without (false) never
  const wantPar = f.parapet === true || (f.parapet === undefined && hM > 14);
  if (wantPar && hM > 4.5 && b.areaU * mpu * mpu > 60) b.parapet = Math.round((hM > 30 ? 1.1 : 0.85) * U);
}

// ---- the shadow raster: building tops on a coarse grid, for sun shadows on walls and roofs -----------
export function heightRaster(blds, P, cell = null, light = LT) {
  const SUN = light.sun;
  const c = cell || Math.max(1.5 * P.U, Math.max(P.W, P.H) / 400);
  const nx = Math.ceil(P.W / c) + 1, nz = Math.ceil(P.H / c) + 1;
  const h = new Float32Array(nx * nz).fill(-1e9);
  for (const b of blds) {
    const i0 = Math.max(0, Math.floor((b.x0 + P.W / 2) / c)), i1 = Math.min(nx - 1, Math.ceil((b.x1 + P.W / 2) / c));
    const j0 = Math.max(0, Math.floor((b.z0 + P.H / 2) / c)), j1 = Math.min(nz - 1, Math.ceil((b.z1 + P.H / 2) / c));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = i * c - P.W / 2 + c / 2, z = j * c - P.H / 2 + c / 2;
      if (pointInPolygon(x, z, b.outer, b.holes)) h[j * nx + i] = Math.max(h[j * nx + i], roofY(b, x, z));
    }
  }
  const at = (x, z) => {
    const i = Math.floor((x + P.W / 2) / c), j = Math.floor((z + P.H / 2) / c);
    if (i < 0 || j < 0 || i >= nx || j >= nz) return -1e9;
    return h[j * nx + i];
  };
  // fraction of sun (0 shadow .. 1 lit) at a point, marching towards the sun
  const sun = (x, y, z) => {
    const step = c * 0.9, sy = SUN[1];
    const hx = SUN[0], hz = SUN[2];
    for (let t = step; t < 260 * P.U; t += step) {
      const yy = y + t * sy;
      if (yy > 30000) break;
      if (at(x + hx * t, z + hz * t) > yy + 4) return 0;
    }
    return 1;
  };
  return { at, sun, cell: c };
}

// the roof height of a building at a point inside it
export function roofY(b, x, z) {
  if (b.roofKind === 'spire' || b.roofKind === 'dome') {
    let y = b.eave;
    for (const f of landmarkRoofFaces(b)) {
      if (f.ny < 0.05) continue;
      const ring = signedArea(f.ring) > 0 ? f.ring : f.ring.slice().reverse();
      if (pointInPolygon(x, z, ring)) y = Math.max(y, planeOf(f.pts3)(x, z));
    }
    return y;
  }
  if (b.roofKind === 'band') {
    let y = b.eave;
    for (const f of b.band.faces) {
      const ring = f.pts.map((p) => [p[0], p[2]]);
      if (signedArea(ring) > 0 && pointInPolygon(x, z, ring)) return b.eave + planeOf(f.pts)(x, z);
    }
    if (b.band.top) return b.eave + b.band.top.y;
    for (const t of b.band.topTris || []) {
      const ring = t.map((p) => [p[0], p[2]]);
      if (pointInPolygon(x, z, signedArea(ring) > 0 ? ring : ring.slice().reverse())) return b.eave + planeOf(t)(x, z);
    }
    return y;
  }
  if (b.roofKind === 'gabled' || b.roofKind === 'hipped') {
    for (const f of roofFaces(b)) if (pointInPolygon(x, z, f.ring, f.holes)) return f.plane[0] * x + f.plane[1] * z + f.plane[2];
  }
  return b.top;
}

// roof faces of the rectangle roofs / flat roofs: { ring (xz, positive area), holes, plane [a, b, c] }
export function roofFaces(b) {
  if (b.roofKind === 'spire' || b.roofKind === 'dome') return landmarkRoofFaces(b).filter((f) => f.ny >= 0.05);
  if (b.roofKind === 'band') {
    const out = b.band.faces.filter((f) => !f.wall).map((f) => ({ ring: f.pts.map((p) => [p[0], p[2]]), holes: [], pts3: f.pts.map((p) => [p[0], p[1] + b.eave, p[2]]) }));
    if (b.band.top) out.push({ ring: b.band.top.rings[0], holes: b.band.top.rings.slice(1), plane: [0, 0, b.eave + b.band.top.y] });
    for (const t of b.band.topTris || []) { const ring = t.map((p) => [p[0], p[2]]); out.push({ ring: signedArea(ring) > 0 ? ring : ring.slice().reverse(), holes: [], pts3: t.map((p) => [p[0], p[1] + b.eave, p[2]]) }); }
    return out;
  }
  if (b.roofKind !== 'gabled' && b.roofKind !== 'hipped') return [{ ring: b.outer, holes: b.holes, plane: [0, 0, b.top] }];
  const { cx, cz, ux, uz, hl, hw } = b.rect;
  const L = (a, s) => [cx + a * ux - s * uz, cz + a * uz + s * ux];
  const ridgeHalf = b.roofKind === 'gabled' ? hl : Math.max(0, hl - hw);
  const faces = [];
  for (const side of [-1, 1]) {
    const ring = [L(-hl, side * hw), L(hl, side * hw), L(ridgeHalf, 0), L(-ridgeHalf, 0)];
    if (ridgeHalf < 1) ring.splice(3, 1);
    faces.push({ ring: fixRing(ring), holes: [], plane: planeFrom([L(-hl, side * hw), b.eave], [L(hl, side * hw), b.eave], [L(0, 0), b.ridge]), side, along: [ux, uz], down: [-side * uz * -1, side * ux] });
  }
  if (b.roofKind === 'hipped') {
    for (const end of [-1, 1]) {
      const ring = [L(end * hl, -hw), L(end * hl, hw), L(end * ridgeHalf, 0)];
      faces.push({ ring: fixRing(ring), holes: [], plane: planeFrom([L(end * hl, -hw), b.eave], [L(end * hl, hw), b.eave], [L(end * ridgeHalf, 0), b.ridge]), end });
    }
  }
  return faces;
}
const fixRing = (r) => (signedArea(r) < 0 ? r.slice().reverse() : r);
function planeFrom([p0, y0], [p1, y1], [p2, y2]) {
  const m = [[p0[0], p0[1], 1], [p1[0], p1[1], 1], [p2[0], p2[1], 1]];
  const det = (M) => M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
  const D = det(m);
  const rep = (col) => m.map((row, i) => row.map((v, j) => (j === col ? [y0, y1, y2][i] : v)));
  return [det(rep(0)) / D, det(rep(1)) / D, det(rep(2)) / D];
}

// a point well inside the roof (for stars / coins): the interior sample farthest from the edges, on
// the flattest part of the roof
export function roofSpot(b) {
  // (no stars / coins on spires and domes)
  if (b.roofKind === 'spire' || b.roofKind === 'dome') return { x: b.cx, z: b.cz, y: b.top, clearance: 0 };
  let best = null, bd = -1;
  const rings = [b.outer, ...b.holes];
  const steps = 12;
  for (let j = 1; j < steps; j++) for (let i = 1; i < steps; i++) {
    const x = b.x0 + ((b.x1 - b.x0) * i) / steps, z = b.z0 + ((b.z1 - b.z0) * j) / steps;
    if (!pointInPolygon(x, z, b.outer, b.holes)) continue;
    let d = Infinity;
    // (rooftop things: boxes, water towers)
    for (const [ox, oz, orr] of b.obstacles || []) d = Math.min(d, Math.hypot(x - ox, z - oz) - orr);
    for (const r of rings) for (let k = 0; k < r.length; k++) {
      const p = r[k], q = r[(k + 1) % r.length];
      const dx = q[0] - p[0], dz = q[1] - p[1], l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (z - p[1]) * dz) / l2));
      d = Math.min(d, Math.hypot(x - p[0] - t * dx, z - p[1] - t * dz));
    }
    if (d > bd) { bd = d; best = [x, z]; }
  }
  if (!best) best = [b.cx, b.cz];
  return { x: best[0], z: best[1], y: Math.round(roofY(b, best[0], best[1])), clearance: bd };
}

// roof triangles for collision (rect / flat faces): the faces triangulated, facing up
export function roofCollision(face) {
  if (face.pts3) {
    const tris = triangulate3(face.pts3);
    return tris.map((t) => facing(t.map((i) => face.pts3[i].map((v) => Math.round(v))), [0, 1, 0]));
  }
  const { pts, tris } = triangulate(face.ring, face.holes);
  const Y = (p) => Math.round(face.plane[0] * Math.round(p[0]) + face.plane[1] * Math.round(p[1]) + face.plane[2]);
  return tris.map((t) => facing(t.map((i) => [Math.round(pts[i][0]), Y(pts[i]), Math.round(pts[i][1])]), [0, 1, 0]));
}

// ======================================================================================================
// Emission. ctx (from level.js):
//   lib                       the texture library
//   tex(name) -> label        registers a library texture in the blob, returns its label
//   tri(b, matKey, tri3)      a display triangle of building b; matKey from ctx.material()
//   material(texName, { cmt, cms, cull, combine }) -> matKey
//   photoRoof(face, b, light) the photo on a flat roof (level.js clips it to the ground tiles)
//   collision(tri, kind)
//   detail                    0 = everything; 1 = no rooftop boxes; 2 = no cornices; 3 = no parapets
// ======================================================================================================
export function buildBuildings(list, P, ctx) {
  if (ctx.light) LT = ctx.light;
  const U = P.U;
  const lib = ctx.lib;
  const detail = ctx.detail || 0;
  const edgeOwner = edgeMap(list);
  const shadow = heightRaster(list, P);
  // buildings whose boxes overlap (for walls hidden inside another building)
  const overlapIdx = (bi) => {
    const b = list[bi];
    if (!b._ov) b._ov = list.map((o, oi) => oi).filter((oi) => oi !== bi && list[oi].x0 < b.x1 && list[oi].x1 > b.x0 && list[oi].z0 < b.z1 && list[oi].z1 > b.z0);
    return b._ov;
  };
  const stats = { walls: 0, roofs: 0, sharedCut: 0, wallTris: 0, roofTris: 0, trimTris: 0, boxes: 0 };
  ctx.U = U;
  // (degenerate triangles, e.g. a hip's apex after rounding, never reach the collision)
  const sinkCollision = ctx.collision;
  // (lodPart: the facade's storey bands go to the near version only ('near'), their one-band stand-in to the far
  // version only ('far'); everything else -- roofs, fire walls, landmarks -- to both (null). level.js ctx.tri)
  const sinkTri = ctx.tri;
  ctx = { ...ctx, collision(tri, kind) {
    const [a, b, c] = tri;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    if (Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) < 2) return;
    sinkCollision(tri, kind);
  }, lodPart: null, tri(b, m, t, d) { sinkTri(b, m, t, d, this.lodPart); } };
  const T = (name) => { const t = lib.texture(name); if (!t) return null; ctx.tex(name); return t; };
  // the photo on low flat roofs and on big landmark church roofs (their patterned tiles), sharp tiles
  // (big church roofs with colourful glazed tiles in the photo: that pattern, clean)
  for (const b of list) {
    b.photoPitched = false;
    if (b.style === 'church_stone' && (b.roofKind === 'band' || b.roofKind === 'gabled' || b.roofKind === 'hipped') && b.areaU * P.mpu * P.mpu > 500) {
      const g = glazedRoof(b, P);
      if (g) b.roofDef = { ...(b.roofDef || {}), tex: g };
    }
  }
  const PR = photoRoofs(list, P, ctx, { budget: ctx.photoBudget ?? 200000, want: (b) => b.photoPitched || (b.roofKind === 'flat' && !ctx.noPhotoRoofs && (b.top - b.gmax) * P.mpu < 24) });
  if (!BOFF.includes('photo')) ctx.photoRoof = (b, polys3, colFn) => PR.emit(b, polys3, colFn, (m, vs) => {
    const ft = facingV(vs.map((v) => V(v.x, v.y, v.z, v.s, v.t, v.c)), [0, 1, 0]);
    if (!ft) return 0; ctx.tri(b, m, ft); return 1;
  }, (label) => ctx.material(label, { cms: 2, cmt: 2 }));

  list.forEach((b, bi) => {
    const f = b.facade;
    const pick = (arr, salt) => arr[(hash32(`${b.id}:${salt}`) + b.variant) % arr.length];
    let upperName = pick(f.upper, 'u');
    let groundName = pick(f.ground && f.ground.length ? f.ground : f.upper, 'g');
    // placeholders are painted in the wall colour (white trims stay white); art textures get it as a tint
    const recol = lib.recolorable(upperName);
    if (recol) upperName = `${upperName}#${hexColor(b.wallRGB)}`;
    if (lib.recolorable(groundName)) groundName = `${groundName}#${hexColor(b.groundRGB)}`;
    const texU = T(upperName), texG = T(groundName), texP = T('facade/plinth_stone');
    // (no cornice on the small stacked parts of towers / spires: they would read as stripes)
    const smallPart = b.src.kind === 'part' && b.areaU * P.mpu * P.mpu < 500;
    const texC = f.cornice && detail < 2 && !smallPart ? T(f.cornice) : null;
    // (a subtle per-building hue shift on top of the style's palette: no two neighbours identical)
    const hj = hash32(`${b.id}:hue`);
    const hue = [0, 1, 2].map((k) => 1 + ((((hj >>> (k * 6)) & 63) / 63) - 0.5) * 0.07);
    const tint = (recol ? [b.jitter, b.jitter, b.jitter].map((v) => Math.min(1, v * 0.97)) : b.tint).map((v, k) => Math.min(1, v * hue[k]));
    const yG = b.gmax;
    const hasPlinth = f.plinth !== false;
    const pl = hasPlinth ? Math.round(0.45 * U) : 0;
    // (a church nave: one tall window per bay over the whole wall, buttresses between the bays)
    const churchNave = b.style === 'church_stone' && !b.belfry && b.hM > 12;
    const gs = Math.round((f.groundStorey || 4) * U), st = (churchNave ? Math.max(f.storey || 3.2, 11) : (f.storey || 3.2)) * U, bay = (churchNave ? Math.max(4.2, f.bay || 3) : (f.bay || 3)) * U;
    const wallTop = b.eave + (b.roofKind === 'flat' && detail < 3 ? b.parapet : 0);
    // storeys: the ground floor, then whole upper storeys up to the eave
    // (a wall clearly taller than the ground storey always gets at least one upper storey: no stretched doors)
    const nUp = b.eave - yG > gs * 1.25 ? Math.max(1, Math.round((b.eave - yG - gs) / st)) : 0;
    // (too little room above the ground storey for a whole one: share the height between the two)
    const gsE = nUp > 0 && b.eave - yG - gs < 0.7 * st ? ((b.eave - yG) * gs) / (gs + st) : gs;
    const yGF = nUp > 0 ? yG + gsE : b.eave; // top of the ground floor band
    const stU = nUp > 0 ? (b.eave - yGF) / nUp : st;
    // the vertical bands: [y0, y1, tex, matKey, t(y)]
    const mU = ctx.material(upperName, { cms: 0, cmt: 0 });
    const mG = ctx.material(groundName, { cms: 0, cmt: 2 });
    const mP = ctx.material('facade/plinth_stone', { cms: 0, cmt: 0 });
    const plTexH = (3.0 * U);
    const bands = [];
    let midMat = null; // the middle storeys' material (the far facade, below)
    // a stone plinth only where the ground falls away (the exposed basement on a slope); on flat ground
    // the ground floor texture reaches down into the ground
    // where the ground falls away (a slope), the storeys continue downwards: whole storeys below the
    // ground floor (windows, not a blank plinth), with a stone plinth only in the last metre
    const sloped = yG - b.gmin > 1.2 * U;
    if (sloped) {
      const lowName = f.lowerUse === 'ground' ? groundName : upperName;
      const texL = T(lowName), mL = ctx.material(lowName, { cms: 0, cmt: 0 });
      const stL = st;
      bands.push({ y0: -1e9, y1: b.gmin + pl, tex: texP, mat: mP, t: (y) => ((yG - y) / plTexH) * texP.h, tStep: plTexH, sScale: texP.w / (3 * U) });
      bands.push({ y0: b.gmin + pl, y1: yG, tex: texL, mat: mL, t: (y) => ((yG - y) / stL) * texL.h, tStep: stL });
    }
    bands.push({ y0: sloped ? yG : -1e9, y1: yGF, tex: texG, mat: mG, t: (y) => 0.5 + Math.max(0, Math.min(1, (yGF - y) / Math.max(1, nUp > 0 ? gsE : yGF - yG))) * (texG.h - 1) });
    if (nUp > 0) {
      // per storey: the piano nobile (first upper storey), the middle storeys, the attic (top storey) can
      // differ; a church tower's top storey is its belfry (louvred arches)
      const names = [];
      for (let k = 0; k < nUp; k++) names.push(upperName);
      const variants = f.upper.length;
      if (f.attic) names[nUp - 1] = f.attic;
      else if (!BOFF.includes('storeys') && variants > 1 && nUp >= 4 && hash32(`${b.id}:att`) % 3 !== 0) names[nUp - 1] = f.upper[(f.upper.indexOf(upperName.split('#')[0]) + 1 + (hash32(`${b.id}:a2`) % (variants - 1))) % variants];
      if (!BOFF.includes('storeys') && !f.attic && variants > 1 && nUp >= 3 && hash32(`${b.id}:nob`) % 2 === 0) names[0] = f.upper[(f.upper.indexOf(upperName.split('#')[0]) + 1 + (hash32(`${b.id}:n2`) % (variants - 1))) % variants];
      let topY = b.eave;
      if (b.belfry && b.eave - yGF > 2.2 * stU) {
        const bel = b.lm?.gothic || /vienna|central_europe|north_germany/.test(b.region) ? 'lm/belfry' : 'lm/belfry_round';
        const texB = T(bel), mB = ctx.material(bel, { cms: 0, cmt: 2 });
        const bh = Math.min(6.5 * U, (b.eave - yGF) * 0.3);
        topY = b.eave - bh;
        bands.push({ y0: topY, y1: b.eave + 1, tex: texB, mat: mB, t: (y) => 0.5 + Math.max(0, Math.min(1, (b.eave - y) / bh)) * (texB.h - 1) });
      }
      for (let k = 0; k < nUp;) {
        let k1 = k + 1;
        while (k1 < nUp && names[k1] === names[k]) k1++;
        const nm = names[k];
        // (the high-resolution half-bay tile, mirrored, when the library has it)
        const mirName = BOFF.includes('mirror') ? null : f.mirror?.[nm.split('#')[0]];
        const mirTex = mirName ? T(mirName) : null;
        let tx, mm, sMul = 1;
        if (mirTex) { tx = mirTex; mm = ctx.material(mirName, { cms: 1, cmt: 0 }); sMul = 2; }
        else {
          tx = nm === upperName ? texU : T(lib.recolorable(nm) ? `${nm}#${hexColor(b.wallRGB)}` : nm);
          mm = nm === upperName ? mU : ctx.material(lib.recolorable(nm) ? `${nm}#${hexColor(b.wallRGB)}` : nm, { cms: 0, cmt: 0 });
        }
        const y0 = yGF + k * stU, y1 = Math.min(topY, k1 === nUp ? b.eave + 1 : yGF + k1 * stU);
        if (y1 > y0) bands.push({ y0, y1, tex: tx || texU, mat: tx ? mm : mU, t: (y) => ((b.eave - y) / stU) * (tx || texU).h, tStep: stU, sMul });
        if (nm === upperName && !midMat) midMat = tx ? mm : mU;
        k = k1;
      }
    }
    // the far version of the facade (beyond the building LOD distance, level.js): the middle storeys' texture over
    // the whole wall, one band instead of plinth / lower storeys / ground floor / piano nobile / attic -- half
    // the triangles and vertices of the walls where the fog is already thick. Churches, landmarks, belfries
    // and one-storey walls keep all their bands (their look carries far).
    const midBand = bands.find((bd) => bd.mat === midMat) || null;
    const farBands = !ctx.farLod || !midBand || nUp < 1 || b.lm || b.worship || b.belfry || b.style === 'church_stone' ? null
      : [{ ...midBand, y0: -1e9, y1: b.eave + 1 }];
    if (wallTop > b.eave) bands.push({ y0: b.eave, y1: wallTop + 1, tex: texU, mat: mU, t: (y) => ((wallTop - y) / (0.9 * U)) * 3, detail: true });

    const rings = [b.outer, ...b.holes];
    const cut = rings.map((r) => r.map(() => false));
    const E = emitters(b, ctx, shadow, T, U);
    b.fplan = facadePlan(b, P);
    // fire walls: blank (no windows) where the wall touches a neighbour or rises above one
    const fwName = /brick|brownstone|industrial/.test(b.style) ? 'd/firewall_brick' : 'd/firewall_plaster';
    const texF = T(fwName), mF = ctx.material(fwName, { cms: 0, cmt: 0 });
    const fwTint = tint.map((v) => Math.min(1, v * 0.97));
    const fireBands = [{ y0: -1e9, y1: 1e9, tex: texF, mat: mF, t: (y) => ((wallTop - y) / (4 * U)) * texF.h, tStep: 4 * U, sScale: texF.w / (4 * U) }];
    rings.forEach((r, ri) => {
      // runs of nearly straight walls share their bays
      const n = r.length;
      const turn = (i) => {
        const a = r[(i + n - 1) % n], p = r[i], q = r[(i + 1) % n];
        const ux = p[0] - a[0], uz = p[1] - a[1], vx = q[0] - p[0], vz = q[1] - p[1];
        const lu = Math.hypot(ux, uz) || 1, lv = Math.hypot(vx, vz) || 1;
        return { cos: (ux * vx + uz * vz) / (lu * lv), cross: (ux * vz - uz * vx) / (lu * lv) };
      };
      const sharp = r.map((_, i) => turn(i).cos < Math.cos((28 * Math.PI) / 180));
      // inner (reflex) corners: AO darkening
      const reflex = r.map((_, i) => turn(i).cross < -0.25);
      let start = sharp.indexOf(true);
      if (start < 0) start = 0;
      const runs = [];
      for (let k = 0; k < n; k++) {
        const i = (start + k) % n;
        if (k === 0 || sharp[i]) runs.push([]);
        runs[runs.length - 1].push(i);
      }
      for (const run of runs) {
        const lens = run.map((i) => Math.hypot(r[(i + 1) % n][0] - r[i][0], r[(i + 1) % n][1] - r[i][1]));
        const total = lens.reduce((a, l) => a + l, 0);
        const nB = Math.round(total / bay);
        const bayLen = nB > 0 ? total / nB : 0;
        let along = 0;
        run.forEach((i, k) => {
          const p = r[i], q = r[(i + 1) % n], len = lens[k];
          const a0 = along; along += len;
          if (len < 2) return;
          let bottom = b.bottom;
          // a neighbour on the other side of this edge hides the wall up to its eave
          for (const o of reverseOwners(edgeOwner, p, q, bi)) bottom = Math.max(bottom, Math.min(list[o].eave, list[o].top));
          // a wall standing inside another building (overlapping parts, a tower on its podium) is hidden up to
          // that building's eave: both ends and the middle, just outside the wall, inside it
          {
            const ex = (q[0] - p[0]) / len, ez = (q[1] - p[1]) / len, ox = ez * 12, oz = -ex * 12;
            const pts3 = [[p[0] + ex * 8 + ox, p[1] + ez * 8 + oz], [(p[0] + q[0]) / 2 + ox, (p[1] + q[1]) / 2 + oz], [q[0] - ex * 8 + ox, q[1] - ez * 8 + oz]];
            for (const oi of overlapIdx(bi)) {
              const o = list[oi];
              if (o.bottom > bottom + 4) continue;
              if (pts3.every(([x, z]) => x > o.x0 && x < o.x1 && z > o.z0 && z < o.z1 && pointInPolygon(x, z, o.outer, o.holes))) bottom = Math.max(bottom, Math.min(o.eave, o.top));
            }
          }
          // touching a neighbour across a small gap (footprints rarely share their vertices exactly)
          const noFire = b.src.kind === "part" || b.style === "church_stone" || b.style === "arena" || !!b.lm || !!b.worship;
          let touch = !noFire && bottom > b.bottom + 4;
          if (!touch && !noFire) {
            const ex = (q[0] - p[0]) / len, ez = (q[1] - p[1]) / len, ox = ez * 0.9 * U, oz = -ex * 0.9 * U;
            const pts3 = [[p[0] + ex * 0.2 * len + ox, p[1] + ez * 0.2 * len + oz], [(p[0] + q[0]) / 2 + ox, (p[1] + q[1]) / 2 + oz], [q[0] - ex * 0.2 * len + ox, q[1] - ez * 0.2 * len + oz]];
            for (const oi of overlapIdx(bi)) {
              const o = list[oi];
              if (o.top - o.gmax < Math.max(2.5 * U, 0.45 * (b.top - b.gmax))) continue;
              if (pts3.every(([x, z]) => x > o.x0 && x < o.x1 && z > o.z0 && z < o.z1 && pointInPolygon(x, z, o.outer, o.holes))) { touch = true; break; }
            }
          }
          const same = (edgeOwner.get(`${key(p)}|${key(q)}`) || []).filter((o) => o !== bi);
          if (same.some((oi) => list[oi].eave > b.eave || (list[oi].eave === b.eave && oi < bi))) { stats.sharedCut++; cut[ri][i] = true; return; }
          if (bottom >= wallTop - 4) { stats.sharedCut++; cut[ri][i] = true; return; }
          const dx = (q[0] - p[0]) / len, dz = (q[1] - p[1]) / len;
          const out = [dz, 0, -dx];
          // s (texels) along the run: whole bays; a run shorter than half a bay shows the plain pier
          const sOf = (d, tex) => (bayLen > 0 ? (d / bayLen) * tex.w : (d / Math.max(1, total)) * 3);
          // vertex normals: averaged inside a run (curved facades shade smoothly), the edge's own at its ends
          const vn = (vi) => {
            if (sharp[vi]) return out;
            const a = r[(vi + n - 1) % n], c = r[(vi + 1) % n];
            const ex = c[0] - a[0], ez = c[1] - a[1], el = Math.hypot(ex, ez) || 1;
            return [ez / el, 0, -ex / el];
          };
          const nA = vn(i), nB = vn((i + 1) % n);
          const col = (x, y, z, end) => {
            const g = P.height(x, z);
            // AO: the sky term darkens towards the ground and in inner corners (light.js ao), plus a little
            // overall darkening right at the foot of the wall
            let ao = aoUp(y - g, 2.2 * U, 0.66);
            if (reflex[end === 0 ? i : (i + 1) % n]) ao *= 0.84;
            const nn = end === 0 ? nA : end === 1 ? nB : out;
            const L = wallLight(nn, shadow.sun(x + nn[0] * 30, y + 6, z + nn[2] * 30), ao, (y - g) / U);
            const k = 0.9 + 0.1 * ao;
            return [tint[0] * L[0] * k * 255, tint[1] * L[1] * k * 255, tint[2] * L[2] * k * 255];
          };
          if (touch) {
            const colF = (x, y, z, end) => col(x, y, z, end).map((v, kk) => (v * fwTint[kk]) / Math.max(0.05, tint[kk]));
            wallBands(b, p, q, len, a0, bottom, wallTop, out, fireBands, sOf, colF, ctx, total);
          } else {
            if (farBands) {
              ctx.lodPart = 'near'; wallBands(b, p, q, len, a0, bottom, wallTop, out, bands, sOf, col, ctx, total);
              ctx.lodPart = 'far'; wallBands(b, p, q, len, a0, bottom, wallTop, out, farBands, sOf, col, ctx, total);
              ctx.lodPart = null;
            } else wallBands(b, p, q, len, a0, bottom, wallTop, out, bands, sOf, col, ctx, total);
            // the street front: shop awnings + signs on the ground floor, balconies
            // (a street in front: open ground 4..14 m out, no building there -- not a narrow back yard)
            const mx = (p[0] + q[0]) / 2, mz = (p[1] + q[1]) / 2;
            const street = ri === 0 && [4, 9, 14].every((m) => shadow.at(mx + out[0] * m * U, mz + out[2] * m * U) < -1e8);
            let awn = false;
            if (street && bottom <= b.gmax + U && nUp > 0 && bayLen > 0) {
              const edge = { p, q, len, out, a0, bayLen };
              ctx.detailMode = 'mid'; // (awnings, signs: near detail)
              if (!BOFF.includes('shops')) { const nAw = shopFront(b, E, edge, yGF, true); awn = nAw > 0; stats.trimTris += nAw; }
              ctx.detailMode = false;
              if (!BOFF.includes('balc')) stats.trimTris += balconies(b, E, edge, yGF, stU, nUp, b.gmax + 14 * U);
            }
            // relief and the culture's facade details (worlddetail.js): string courses, balcony slabs, AC units, signs
            // the sign engine (signs.js) collects the drawn ground-floor walls; it puts its signs up after the rings
            if (ctx.signEdge && ri === 0 && bottom <= b.gmax + U && len > 1.5 * U) ctx.signEdge(b, { p, q, len, out, a0, bayLen, i }, { yG, yGF, stU, nUp, street, awnings: awn, bottom, top: wallTop, corner0: sharp[i] && !reflex[i], corner1: sharp[(i + 1) % n] && !reflex[(i + 1) % n] });
            if (!BOFF.includes('world') && ri === 0 && bottom <= b.gmax + U && bayLen > 0) stats.trimTris += worldFacade(b, E, { p, q, len, out, a0, bayLen }, { yGF, stU, nUp, street, reach: b.gmax + 14 * U, bottom, top: wallTop, corner0: sharp[i] && !reflex[i], corner1: sharp[(i + 1) % n] && !reflex[(i + 1) % n] });
          }
          stats.walls++;
          if (!BOFF.includes('buttress') && churchNave && len > 7 * U && bayLen > 0 && bottom <= b.gmax + U) stats.trimTris += buttresses(b, ctx, p, q, len, a0, bayLen, b.gmin - 20, b.eave - 1.5 * U, out, texU, mU, col);
          // collision
          wallCollision(p, q, len, bottom, wallTop, out, ctx);
        });
      }
    });

    // the signs of this building (shop fascias, blade signs, street-name plates on its walls: signs.js)
    if (ctx.signEmit && !BOFF.includes('signs')) stats.trimTris += ctx.signEmit(b, E);
    // cornice / overhang / parapet / roof
    const reach = (b.eave - b.gmax) * P.mpu < 26; // (roof details Mario can get to have collision)
    if (b.roofKind === 'flat') {
      flatRoof(b, ctx, { texC, texU, mU, tint, shadow, cut, wallTop, stats, detail, U, P }); stats.trimTris += emitRoofExtras(b, E);
      // the culture's rooftop clutter (water tanks, solar heaters, dishes) and adobe crenels (worlddetail.js)
      if (!BOFF.includes('world') && b.arch && !b.lm && detail < 1) { stats.trimTris += rooftopWorld(b, E, b.top, reach); stats.trimTris += crenels(b, E, wallTop); }
      if (/vienna_stucco|haussmann|mediterranean|plaster_generic|brick_warehouse|brownstone/.test(b.style) && !b.lm) stats.trimTris += nearDetail(ctx, () => chimneys(b, E, roofY, reach));
    }
    else if (b.roofKind === 'band') { bandRoofEmit(b, ctx, { texC, texU, mU, tint, shadow, cut, stats, U, P, E, reach }); stats.trimTris += nearDetail(ctx, () => chimneys(b, E, roofY, reach)); }
    else if (b.roofKind === 'spire' || b.roofKind === 'dome') {
      if (texC && b.roofKind === 'dome') cornice(b, ctx, texC, ctx.material(b.facade.cornice, { cms: 0, cmt: 2 }), b.eave, Math.round(0.3 * U), Math.round((texC.meters?.[1] || 0.75) * U), true, cut, shadow, stats);
      stats.roofTris += emitLandmarkRoof(b, E);
      for (const f of landmarkRoofFaces(b)) {
        const t = f.pts3.map((p) => p.map((v) => Math.round(v)));
        if (f.ny > 0.012) ctx.collision(facing(t, [0, 1, 0]), 'roof');
        else { const m = t.reduce((a, p) => [a[0] + p[0] / 3, a[2] + p[2] / 3], [0, 0]); ctx.collision(facing(t, [m[0] - b.cx, 0, m[1] - b.cz]), 'gable'); }
      }
    }
    else { rectRoofEmit(b, ctx, { texC, texU, mU, tint, shadow, stats, U, P, stU, yG, nUp, cut, E, reach }); stats.trimTris += nearDetail(ctx, () => chimneys(b, E, roofY, reach)); }
    stats.roofs++;
  });
  return stats;
}


// the emitters landmarks.js draws with
function emitters(b, ctx, shadow, T, U) {
  return {
    U,
    V,
    tex: (name) => T(name),
    mat: (name, o) => ctx.material(name, o),
    plainMat: () => ctx.plainMaterial(),
    col: (n, x, y, z, k = 1, tint = b.tint) => roofCol(tint, n, shadow, x, y, z, k),
    roofTint: (tex) => roofTint(b, tex),
    quad: (bb, mat, A, B, C, D, out) => quad(ctx, bb, mat, A, B, C, D, out),
    detail: (on) => { ctx.detailMode = on === true || on === 'mid' || on === 'small' || on === 'sign' ? on : false; },
    tri: (bb, mat, vs, dir) => { const ft = facingV(vs, dir); if (!ft) return 0; ctx.tri(bb, mat, ft, ctx.detailMode || false); return 1; },
    collision: (tri, dir, kind) => ctx.collision(facing(tri.map((p) => p.map((v) => Math.round(v))), dir), kind),
    signNear: ctx.signNear, // (signs.js: is a blade sign already near this spot of a wall)
  };
}

const V = (x, y, z, s, t, c) => ({ x: Math.round(x), y: Math.round(y), z: Math.round(z), s, t, r: c[0], g: c[1], b: c[2], a: 255 });

// The far roofs (the building LOD, level.js: beyond buildingFarLod x 256 units): the roof's own polygon untextured, its
// vertex colour = the near version's x the texture's mean colour. No texture load, no cells for the texture coordinate
// range, shared corners: roofs were ~60 % of the far buildings' RSP time (Hallstatt), and in the fog past ~75 m their
// texture is not seen.
const texMeans = new WeakMap();
function texMean(tex) {
  if (!tex) return [1, 1, 1];
  if (!texMeans.has(tex)) {
    let m = [1, 1, 1];
    try {
      const px = unpack(tex);
      let r = 0, g = 0, bl = 0, n = 0;
      for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 0) { r += px[i]; g += px[i + 1]; bl += px[i + 2]; n++; }
      if (n) m = [r / n / 255, g / n / 255, bl / n / 255];
    } catch { /* not a CI texture: plain white */ }
    texMeans.set(tex, m);
  }
  return texMeans.get(tex);
}
// run emitNear (the textured roof) as the near version and emitFar (its plain stand-in) as the far one; without the
// building LOD only the textured roof
function roofLod(ctx, emitNear, emitFar) {
  if (!ctx.farLod || !ctx.plainMaterial) { emitNear(); return; }
  const save = ctx.lodPart;
  ctx.lodPart = 'near'; emitNear();
  ctx.lodPart = 'far'; emitFar(ctx.plainMaterial());
  ctx.lodPart = save;
}

// emit a quad (A B C D counter-clockwise seen from `out`), oriented so it faces `out`
function quad(ctx, b, mat, A, B, C, D, out) {
  let n = 0;
  for (const t of [[A, B, C], [A, C, D]]) {
    const pos = t.map((v) => [v.x, v.y, v.z]);
    const ax = pos[1][0] - pos[0][0], ay = pos[1][1] - pos[0][1], az = pos[1][2] - pos[0][2];
    const bx = pos[2][0] - pos[0][0], by = pos[2][1] - pos[0][1], bz = pos[2][2] - pos[0][2];
    if (Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx) < 1) continue;
    const nn = sm64Normal(pos);
    ctx.tri(b, mat, nn[0] * out[0] + nn[1] * out[1] + nn[2] * out[2] >= 0 ? t : [t[0], t[2], t[1]], ctx.detailMode || false);
    n++;
  }
  return n;
}

// the facade of one wall edge: its bands between bottom and top, split where texture coordinates would
// leave the s10.5 range
function wallBands(b, p, q, len, a0, bottom, top, out, bands, sOf, col, ctx, runLen) {
  for (const band of bands) {
    const y0 = Math.max(bottom, band.y0), y1 = Math.min(top, band.y1);
    if (y1 - y0 < 2) continue;
    const tex = band.tex;
    ctx.detailMode = !!band.detail; // (the parapet's outer face: near detail like the rest of the parapet)
    // horizontal pieces (<= ~24 texture repeats)
    const sm = band.sMul || 1, period = tex.w * sm; // (a mirrored tile repeats every 2 widths)
    const sA = band.sScale ? a0 * band.sScale : sOf(a0, tex) * sm, sB = band.sScale ? (a0 + len) * band.sScale : sOf(a0 + len, tex) * sm;
    const nW = Math.max(1, Math.ceil(Math.abs(sB - sA) / (960 - period)));
    // vertical pieces (<= ~24 texture repeats)
    const tA = band.t(y0), tB = band.t(y1);
    const nH = Math.max(1, Math.ceil(Math.abs(tA - tB) / 900));
    for (let k = 0; k < nW; k++) {
      const f0 = k / nW, f1 = (k + 1) / nW;
      const x0 = p[0] + (q[0] - p[0]) * f0, z0 = p[1] + (q[1] - p[1]) * f0, x1 = p[0] + (q[0] - p[0]) * f1, z1 = p[1] + (q[1] - p[1]) * f1;
      const s0r = sA + (sB - sA) * f0, s1r = sA + (sB - sA) * f1;
      // (one offset for a whole run when it fits the range: neighbouring walls then share vertices)
      const sOff = !band.sScale && sOf(runLen, tex) * sm <= 1000 ? 0 : Math.floor(Math.min(s0r, s1r) / period) * period;
      const s0 = s0r - sOff, s1 = s1r - sOff;
      for (let v = 0; v < nH; v++) {
        const ya = y0 + ((y1 - y0) * v) / nH, yb = y0 + ((y1 - y0) * (v + 1)) / nH;
        const ta = band.t(ya), tb = band.t(yb);
        const tOff = band.tStep ? Math.floor(Math.min(ta, tb) / tex.h) * tex.h : 0;
        const A = V(x0, ya, z0, s0, ta - tOff, col(x0, ya, z0, k === 0 ? 0 : -1));
        const B = V(x1, ya, z1, s1, ta - tOff, col(x1, ya, z1, k === nW - 1 ? 1 : -1));
        const C = V(x1, yb, z1, s1, tb - tOff, col(x1, yb, z1, k === nW - 1 ? 1 : -1));
        const D = V(x0, yb, z0, s0, tb - tOff, col(x0, yb, z0, k === 0 ? 0 : -1));
        quad(ctx, b, band.mat, A, B, C, D, out);
      }
    }
  }
  ctx.detailMode = false;
}

// gothic buttresses: stone piers between the window bays (every second bay boundary), with a sloped cap
function buttresses(b, ctx, p, q, len, a0, bayLen, y0, y1, out, tex, mat, col) {
  const U = ctx.U;
  const dx = (q[0] - p[0]) / len, dz = (q[1] - p[1]) / len;
  const hw = 0.45 * U, dep = 1.3 * U, cap = 1.6 * U;
  let n = 0;
  const first = Math.ceil((a0 + 1.2 * U) / bayLen);
  for (let k = first; k * bayLen < a0 + len - 1.2 * U; k++) {
    if (k % 2) continue;
    const d = k * bayLen - a0;
    const cx = p[0] + dx * d, cz = p[1] + dz * d;
    const L = (a, o) => [cx + dx * a + out[0] * o, cz + dz * a + out[2] * o];
    const A = L(-hw, 0), B = L(-hw, dep), C = L(hw, dep), D = L(hw, 0);
    const yt = y1 - cap;
    const s = (v) => (v / (3 * U)) * 8; // (the plain stone at the texture's left edge)
    const c = (pt, y, nn) => col(pt[0], y, pt[1], -1).map((v, i) => v * (nn === out ? 1.04 : 0.92));
    const side1 = [-dz, 0, dx].map((v) => -v), side2 = [-dz, 0, dx];
    const faceQ = (P0, P1, nn, ytop) => { n += quad(ctx, b, mat, V(P0[0], y0, P0[1], 0, (ytop - y0) / (11 * U) * tex.h, c(P0, y0, nn)), V(P1[0], y0, P1[1], s(Math.hypot(P1[0] - P0[0], P1[1] - P0[1])), (ytop - y0) / (11 * U) * tex.h, c(P1, y0, nn)), V(P1[0], ytop, P1[1], s(Math.hypot(P1[0] - P0[0], P1[1] - P0[1])), 0, c(P1, ytop, nn)), V(P0[0], ytop, P0[1], 0, 0, c(P0, ytop, nn)), nn); };
    faceQ(A, B, side1, yt); faceQ(C, D, side2, yt); faceQ(B, C, out, yt);
    // side triangles of the sloped cap + the cap itself
    const up = [out[0] * 0.8, 0.6, out[2] * 0.8];
    n += quad(ctx, b, mat, V(B[0], yt, B[1], 0, 10, c(B, yt, up)), V(C[0], yt, C[1], 8, 10, c(C, yt, up)), V(D[0], y1, D[1], 8, 0, c(D, y1, up)), V(A[0], y1, A[1], 0, 0, c(A, y1, up)), up);
    for (const [P0, P1, nn] of [[A, B, side1], [C, D, side2]]) {
      const tri = [V(P0[0], yt, P0[1], 0, 6, c(P0, yt, nn)), V(P1[0], yt, P1[1], 6, 6, c(P1, yt, nn)), V((nn === side1 ? A : D)[0], y1, (nn === side1 ? A : D)[1], 0, 0, c(A, y1, nn))];
      const ft = facingV(tri, nn); if (ft) { ctx.tri(b, mat, ft); n++; }
    }
    // collision: the three faces up to the cap's foot
    const R = (P0, y) => [Math.round(P0[0]), Math.round(y), Math.round(P0[1])];
    for (const [P0, P1, nn] of [[A, B, side1], [B, C, out], [C, D, side2]]) {
      ctx.collision(facing([R(P0, y0), R(P1, y0), R(P1, yt)], nn), 'buttress'); ctx.collision(facing([R(P0, y0), R(P1, yt), R(P0, yt)], nn), 'buttress');
    }
  }
  return n;
}

function wallCollision(p, q, len, bottom, top, out, ctx) {
  const cW = Math.max(1, Math.ceil(len / MAX_PIECE));
  const cuts = [bottom];
  while (top - cuts[cuts.length - 1] > 4000) cuts.push(cuts[cuts.length - 1] + 4000);
  cuts.push(top);
  for (let k = 0; k < cW; k++) {
    const P0 = [Math.round(p[0] + ((q[0] - p[0]) * k) / cW), Math.round(p[1] + ((q[1] - p[1]) * k) / cW)];
    const P1 = [Math.round(p[0] + ((q[0] - p[0]) * (k + 1)) / cW), Math.round(p[1] + ((q[1] - p[1]) * (k + 1)) / cW)];
    for (let v = 0; v + 1 < cuts.length; v++) {
      const yb = Math.round(cuts[v]), yt = Math.round(cuts[v + 1]);
      if (yt - yb < 2) continue;
      const qd = [[P0[0], yb, P0[1]], [P1[0], yb, P1[1]], [P1[0], yt, P1[1]], [P0[0], yt, P0[1]]];
      for (const t of [[qd[0], qd[1], qd[2]], [qd[0], qd[2], qd[3]]]) ctx.collision(facing(t, out), 'wall');
    }
  }
}

// colour of a roof / trim vertex: tint x light(n) x sun shadow
function roofCol(tint, n, shadow, x, y, z, k = 1) {
  const lit = shadow.sun(x, y + 8, z);
  const L = lightRGB(n, lit);
  return [tint[0] * L[0] * k * 255, tint[1] * L[1] * k * 255, tint[2] * L[2] * k * 255];
}

// the roof material's tint: the texture's own colours pulled towards the photo's roof colour
function roofTint(b, tex) {
  const photo = b.src.roofColor;
  if (!photo || !tex?.mean) return [1, 1, 1];
  // keep the material's brightness, take most of the photo's hue
  const lum = (c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
  const ph = photo.map((v) => v * lum(tex.mean) / Math.max(20, lum(photo)));
  const k = tex.mean.map((m, i) => (ph[i] * 0.55 + m * 0.45) / Math.max(20, m));
  const mx = Math.max(1, ...k);
  return k.map((v) => Math.max(0.5, v / mx) * Math.min(1, 1.0 + 0.15 * (lum(photo) / Math.max(20, lum(tex.mean)) - 1)));
}

// a cornice band along the outline (outward offset `c`, height `ch`, its top at y): front + underside
// (+ top on flat roofs). Edges in `cut` (hidden walls) get none.
function cornice(b, ctx, tex, mat, y, c, ch, withTop, cut, shadow, stats) {
  ctx.detailMode = true; // (near detail: drawn within the detail distance only)
  try { corniceRings(b, ctx, tex, mat, y, c, ch, withTop, cut, shadow, stats); } finally { ctx.detailMode = false; }
}
function corniceRings(b, ctx, tex, mat, y, c, ch, withTop, cut, shadow, stats) {
  const rings = [b.outer, ...b.holes];
  rings.forEach((r, ri) => {
    const n = r.length;
    const curved = n > 24; // (a curved ring: the front band only, the many short edges cost too much)
    const off = insetRing(r, r.map(() => -c));
    for (let i = 0; i < n; i++) {
      if (cut[ri][i]) continue;
      const p = r[i], q = r[(i + 1) % n], P = off[i], Q = off[(i + 1) % n];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < 1.5 * ctx.U || Math.hypot(P[0] - p[0], P[1] - p[1]) > c * 4) continue;
      const dx = (q[0] - p[0]) / len, dz = (q[1] - p[1]) / len;
      const out = [dz, 0, -dx];
      const cf = (x, yy, z, n3, k = 1) => roofCol([1, 1, 1].map((v, kk) => (0.55 + 0.45 * b.tint[kk])), n3, shadow, x, yy, z, k);
      const reps = len / (ctx.U * (tex.meters?.[0] || b.facade.bay || 3)); // (u = one bay)
      const np = Math.max(1, Math.ceil((reps * tex.w) / 900));
      const L2 = (A, B, f) => [A[0] + (B[0] - A[0]) * f, A[1] + (B[1] - A[1]) * f];
      for (let j = 0; j < np; j++) {
        const f0 = j / np, f1 = (j + 1) / np;
        const P0 = L2(P, Q, f0), P1 = L2(P, Q, f1), p0 = L2(p, q, f0), p1 = L2(p, q, f1);
        const sw = (reps / np) * tex.w;
        // front
        stats.trimTris += quad(ctx, b, mat,
          V(P0[0], y - ch, P0[1], 0, tex.h - 0.5, cf(P0[0], y - ch, P0[1], out)), V(P1[0], y - ch, P1[1], sw, tex.h - 0.5, cf(P1[0], y - ch, P1[1], out)),
          V(P1[0], y, P1[1], sw, 0.5, cf(P1[0], y, P1[1], out)), V(P0[0], y, P0[1], 0, 0.5, cf(P0[0], y, P0[1], out)), out);
        // underside (dark; long edges only)
        const dn = [0, -1, 0];
        if (len >= 6 * ctx.U && withTop !== null && !curved) stats.trimTris += quad(ctx, b, mat,
          V(p0[0], y - ch, p0[1], 0, tex.h - 1, cf(p0[0], y - ch, p0[1], dn, 0.8)), V(p1[0], y - ch, p1[1], sw, tex.h - 1, cf(p1[0], y - ch, p1[1], dn, 0.8)),
          V(P1[0], y - ch, P1[1], sw, tex.h - 1, cf(P1[0], y - ch, P1[1], dn, 0.8)), V(P0[0], y - ch, P0[1], 0, tex.h - 1, cf(P0[0], y - ch, P0[1], dn, 0.8)), dn);
        if (withTop && !curved && len >= 4 * ctx.U) {
          const up = [0, 1, 0];
          stats.trimTris += quad(ctx, b, mat,
            V(P0[0], y, P0[1], 0, 0.5, cf(P0[0], y, P0[1], up)), V(P1[0], y, P1[1], sw, 0.5, cf(P1[0], y, P1[1], up)),
            V(p1[0], y, p1[1], sw, 1.5, cf(p1[0], y, p1[1], up)), V(p0[0], y, p0[1], 0, 1.5, cf(p0[0], y, p0[1], up)), up);
        }
      }
    }
  });
}

function flatRoof(b, ctx, o) {
  const { texC, texU, mU, tint, shadow, cut, wallTop, stats, detail, U, P } = o;
  const y = b.top;
  const hM = (b.top - b.gmax) * P.mpu;
  // cornice at the roof edge (traditional styles)
  if (texC) cornice(b, ctx, texC, ctx.material(b.facade.cornice, { cms: 0, cmt: 2 }), y, Math.round(0.32 * U), Math.round((texC.meters?.[1] || 0.75) * U), b.parapet === 0, cut, shadow, stats);
  // the roof surface: the photo when the building is low (sharp, little lean), else a material
  const faces = [{ ring: b.outer, holes: b.holes, plane: [0, 0, y] }];
  // the photo on low flat roofs (sharp, little lean): the building's own crop of it, one texture
  let photoN = -1;
  if (hM < 24 && !ctx.noPhotoRoofs && ctx.photoRoof) {
    const { pts, tris } = triangulate(b.outer, b.holes);
    photoN = ctx.photoRoof(b, tris.map((t) => t.map((i) => [pts[i][0], y, pts[i][1]])), photoCol(shadow));
    if (photoN >= 0) stats.roofTris += photoN;
  }
  if (photoN < 0) {
    const name = b.roofDef?.tex || 'roof/gravel_flat';
    const tex = ctx.lib.texture(name);
    if (tex) {
      ctx.tex(name);
      const mat = ctx.material(name, { cms: 0, cmt: 0 });
      const rt = roofTint(b, tex);
      stats.roofTris += flatTextured(b, ctx, mat, tex, [b.outer, ...b.holes], y, (x, z) => roofCol(rt, [0, 1, 0], shadow, x, y, z));
    }
  }
  for (const f of faces) for (const t of roofCollision(f)) ctx.collision(t, 'roof');
  // parapet: outer face (the facade continues), top, inner face
  if (b.parapet && detail < 3) {
    ctx.detailMode = true;
    const th = Math.round(0.3 * U);
    const rings = [b.outer, ...b.holes];
    rings.forEach((r, ri) => {
      const inner = insetRing(r, r.map(() => th));
      const n = r.length;
      for (let i = 0; i < n; i++) {
        const p = r[i], q = r[(i + 1) % n], a = inner[i], c = inner[(i + 1) % n];
        const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (len < 20 || Math.hypot(a[0] - p[0], a[1] - p[1]) > th * 4) continue;
        const dx = (q[0] - p[0]) / len, dz = (q[1] - p[1]) / len;
        const inw = [-dz, 0, dx], up = [0, 1, 0];
        const S = (d) => Math.min(4, d / (3 * U) * 4); // (the plain wall at the texture's left edge)
        const ct = (x, yy, z, n3, k = 1) => roofCol(tint, n3, shadow, x, yy, z, k);
        // top (light stone)
        stats.trimTris += quad(ctx, b, mU, V(p[0], wallTop, p[1], 0, 0, ct(p[0], wallTop, p[1], up, 1.05)), V(q[0], wallTop, q[1], S(len), 0, ct(q[0], wallTop, q[1], up, 1.05)),
          V(c[0], wallTop, c[1], S(len), 1, ct(c[0], wallTop, c[1], up, 1.05)), V(a[0], wallTop, a[1], 0, 1, ct(a[0], wallTop, a[1], up, 1.05)), up);
        // inner face (towards the roof)
        stats.trimTris += quad(ctx, b, mU, V(a[0], y, a[1], 0, 4, ct(a[0], y, a[1], inw, 0.8)), V(c[0], y, c[1], S(len), 4, ct(c[0], y, c[1], inw, 0.8)),
          V(c[0], wallTop, c[1], S(len), 0, ct(c[0], wallTop, c[1], inw)), V(a[0], wallTop, a[1], 0, 0, ct(a[0], wallTop, a[1], inw)), inw);
        // collision: the inner face (a wall facing the roof) and the top (a floor)
        const A = [Math.round(a[0]), y, Math.round(a[1])], C = [Math.round(c[0]), y, Math.round(c[1])];
        const A2 = [A[0], wallTop, A[2]], C2 = [C[0], wallTop, C[2]];
        ctx.collision(facing([A, C, C2], inw), 'parapet'); ctx.collision(facing([A, C2, A2], inw), 'parapet');
        const p2 = [p[0], wallTop, p[1]], q2 = [q[0], wallTop, q[1]];
        if (hM < 30) { ctx.collision(facing([p2, q2, C2], up), 'roof'); ctx.collision(facing([p2, C2, A2], up), 'roof'); }
      }
    });
  }
  ctx.detailMode = false;
  // rooftop boxes (HVAC, stair housings) on big flat roofs
  ctx.detailMode = 'small';
  if (detail < 1) rooftopBoxes(b, ctx, { shadow, stats, U, P, y });
  ctx.detailMode = false;
}

// the photo above a building, as its own CI4 texture (texel centres on the bbox edges, clamped), within
// the level's photo roof budget (ctx.photoBudget bytes, biggest roofs first is the caller's order)
const samplers = new WeakMap();
function photoCrop(b, ctx, P) {
  if (!P.img || !P.imgX) return null;
  if (!samplers.has(P.img)) samplers.set(P.img, makeSampler(P.img));
  const sampler = samplers.get(P.img);
  const mPerPx = (P.W / P.img.width) * P.mpu;
  const cap = b.areaU * P.mpu * P.mpu > 400 ? 64 : 32;
  const pick = (ext) => { const want = (ext * P.mpu) / Math.max(0.2, mPerPx); let n = 16; while (n < cap && n < want * 0.8) n *= 2; return n; };
  const w = pick(b.x1 - b.x0), h = pick(b.z1 - b.z0);
  const bytes = (w * h) / 2 + 32;
  if (ctx.photoBudget !== undefined) { if (ctx.photoBudget < bytes) return null; ctx.photoBudget -= bytes; }
  const rgb = new Float32Array(w * h * 3);
  const fp = Math.max(1, Math.max((P.imgX(b.x1) - P.imgX(b.x0)) / w, (P.imgZ(b.z1) - P.imgZ(b.z0)) / h));
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = b.x0 + ((i + 0.5) / w) * (b.x1 - b.x0), z = b.z0 + ((j + 0.5) / h) * (b.z1 - b.z0);
    let c = sampler.sample(P.imgX(x), P.imgZ(z), fp);
    const l = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
    c = c.map((v) => Math.max(0, Math.min(255, (l + (v - l) * 1.12 - 128) * 1.05 + 128)));
    rgb.set(c, (j * w + i) * 3);
  }
  const label = `roofphoto_${String(b.id).replace(/[^A-Za-z0-9_]/g, '_')}`;
  ctx.texData(label, packTexels(rgb, w, h, 'ci4'));
  return { label, w, h, x0: b.x0, z0: b.z0, x1: b.x1, z1: b.z1 };
}

// (the photo has its own light: only the shadows of taller neighbours and a touch of the sky)
function photoCol(shadow) {
  const lit = LT.shade([0, 1, 0]), dark = LT.shade([0, 1, 0], { shadow: 1 });
  return (x, y, z) => { const L = shadow.sun(x, y + 8, z) ? [1, 1, 1] : dark.map((v, k) => v / Math.max(0.3, lit[k])); return L.map((v) => Math.min(255, 250 * v)); };
}

function facingV(tri, dir) {
  const pos = tri.map((v) => [v.x, v.y, v.z]);
  const ax = pos[1][0] - pos[0][0], ay = pos[1][1] - pos[0][1], az = pos[1][2] - pos[0][2];
  const bx = pos[2][0] - pos[0][0], by = pos[2][1] - pos[0][1], bz = pos[2][2] - pos[0][2];
  if (Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx) < 1) return null;
  const n = sm64Normal(pos);
  return n[0] * dir[0] + n[1] * dir[1] + n[2] * dir[2] >= 0 ? tri : [tri[0], tri[2], tri[1]];
}

function rooftopBoxes(b, ctx, { shadow, stats, U, P, y }) {
  const areaM = b.areaU * P.mpu * P.mpu;
  if (areaM < 250) return;
  const want = Math.min(2, Math.floor(areaM / 300));
  // (on a roof far above the street Mario cannot get to: boxes to look at, no collision)
  const solid = (y - b.gmax) * P.mpu < 30;
  const tex = ctx.lib.texture('detail/hvac');
  if (!tex) return;
  ctx.tex('detail/hvac');
  const mat = ctx.material('detail/hvac', { cms: 0, cmt: 0 });
  const placed = [];
  for (let k = 0; k < 40 && placed.length < want; k++) {
    const h = hash32(`${b.id}:box${k}`);
    const fx = (h % 1000) / 1000, fz = ((h >>> 10) % 1000) / 1000;
    const big = placed.length === 0 && areaM > 500;
    const hw = (big ? 1.6 : 1.0 + (h % 5) / 10) * U, hd = (big ? 1.6 : 0.8) * U, hh = (big ? 2.6 : 1.3) * U;
    const x = b.x0 + (b.x1 - b.x0) * (0.15 + 0.7 * fx), z = b.z0 + (b.z1 - b.z0) * (0.15 + 0.7 * fz);
    const corners = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([a, c]) => [Math.round(x + a), Math.round(z + c)]);
    const margin = 2.2 * U;
    if (![...corners, [x, z]].every(([cx, cz]) => pointInPolygon(cx, cz, b.outer, b.holes) && distToEdges(b, cx, cz) > margin)) continue;
    if (placed.some((o) => Math.abs(o[0] - x) < hw + o[2] + U && Math.abs(o[1] - z) < hd + o[3] + U)) continue;
    placed.push([x, z, hw, hd]);
    (b.obstacles ||= []).push([x, z, Math.max(hw, hd) + 0.5 * U]);
    const top = Math.round(y + hh);
    const cc = (n3, xx, yy, zz) => roofCol([0.92, 0.93, 0.95], n3, shadow, xx, yy, zz);
    for (let e = 0; e < 4; e++) {
      const p = corners[e], q = corners[(e + 1) % 4];
      const mx = (p[0] + q[0]) / 2 - x, mz = (p[1] + q[1]) / 2 - z, l = Math.hypot(mx, mz);
      const out = [mx / l, 0, mz / l];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const S = (len / (1.5 * U)) * tex.w, TT = ((top - y) / (1.5 * U)) * tex.h;
      stats.trimTris += quad(ctx, b, mat, V(p[0], y, p[1], 0, TT, cc(out, p[0], y, p[1])), V(q[0], y, q[1], S, TT, cc(out, q[0], y, q[1])), V(q[0], top, q[1], S, 0, cc(out, q[0], top, q[1])), V(p[0], top, p[1], 0, 0, cc(out, p[0], top, p[1])), out);
      const qd = [[p[0], y, p[1]], [q[0], y, q[1]], [q[0], top, q[1]], [p[0], top, p[1]]];
      if (solid) { ctx.collision(facing([qd[0], qd[1], qd[2]], out), 'box'); ctx.collision(facing([qd[0], qd[2], qd[3]], out), 'box'); }
    }
    const up = [0, 1, 0];
    const tv = corners.map(([cx, cz]) => V(cx, top, cz, 0, 0, cc(up, cx, top, cz)).valueOf());
    tv.forEach((v, i) => { v.s = i === 1 || i === 2 ? tex.w : 0; v.t = i >= 2 ? tex.h : 0; v.r *= 0.9; v.g *= 0.9; v.b *= 0.9; });
    stats.trimTris += quad(ctx, b, mat, tv[0], tv[1], tv[2], tv[3], up);
    const ct = corners.map(([cx, cz]) => [cx, top, cz]);
    if (solid) { ctx.collision(facing([ct[0], ct[1], ct[2]], up), 'box'); ctx.collision(facing([ct[0], ct[2], ct[3]], up), 'box'); }
    stats.boxes++;
  }
}

function distToEdges(b, x, z) {
  let d = Infinity;
  for (const r of [b.outer, ...b.holes]) for (let k = 0; k < r.length; k++) {
    const p = r[k], q = r[(k + 1) % r.length];
    const dx = q[0] - p[0], dz = q[1] - p[1], l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (z - p[1]) * dz) / l2));
    d = Math.min(d, Math.hypot(x - p[0] - t * dx, z - p[1] - t * dz));
  }
  return d;
}

// a textured roof face (3D planar polygon, CCW from above, eave edge along (ux, uz) at `ax, az`, rising
// inwards along (nx, nz) with `slope`) -> display triangles; texture rows run down the slope
function roofFaceEmit(b, ctx, tex, mat, pts, e, slope, tint, shadow, stats) {
  const U = ctx.U;
  if (b.photoPitched && ctx.photoRoof) {
    // a landmark's patterned roof: the photo, lit a little by the face's own slope
    const n3 = (() => { const l = Math.hypot(e.nx * slope, 1, e.nz * slope); return [-e.nx * slope / l, 1 / l, -e.nz * slope / l]; })();
    const k = LT.shade(n3)[1] / Math.max(0.3, LT.shade([0, 1, 0])[1]);
    const pc = photoCol(shadow);
    const r = ctx.photoRoof(b, [pts], (x, y, z) => pc(x, y, z).map((v) => Math.min(255, v * (0.75 + 0.25 * k))));
    if (r >= 0) { stats.roofTris += r; return; }
  }
  const m = tex.meters || [2.4, 2.4];
  const sl = Math.sqrt(1 + slope * slope);
  const n3 = (() => { const l = Math.hypot(e.nx * slope, 1, e.nz * slope); return [-e.nx * slope / l, 1 / l, -e.nz * slope / l]; })();
  const S = (x, z) => (((x - e.ax) * e.ux + (z - e.az) * e.uz) / (m[0] * U)) * tex.w;
  const Tt = (x, z) => -(((x - e.ax) * e.nx + (z - e.az) * e.nz) * sl / (m[1] * U)) * tex.h;
  roofLod(ctx, () => roofFaceNear(b, ctx, tex, mat, pts, e, slope, tint, shadow, stats, S, Tt, n3), (pm) => {
    const k = texMean(tex);
    const vs = pts.map((p) => { const c = roofCol(tint, n3, shadow, p[0], p[1], p[2]); return V(p[0], p[1], p[2], 0, 0, [c[0] * k[0], c[1] * k[1], c[2] * k[2]]); });
    for (const t of triangulate3(pts)) { const ft = facingV(t.map((i) => vs[i]), [0, 1, 0]); if (ft) ctx.tri(b, pm, ft); }
  });
}
function roofFaceNear(b, ctx, tex, mat, pts, e, slope, tint, shadow, stats, S, Tt, n3) {
  const m = tex.meters || [2.4, 2.4], U = ctx.U;
  // split along the eave every ~20 repeats (texture coordinate range)
  const ss = pts.map((p) => S(p[0], p[2]));
  const lo = Math.min(...ss), hi = Math.max(...ss);
  const step = Math.floor(900 / tex.w) * tex.w;
  for (let s0 = Math.floor(lo / step) * step; s0 < hi; s0 += step) {
    let piece = clipHalf(pts, e.ux, e.uz, ((s0 + step) / tex.w) * m[0] * U + e.ax * e.ux + e.az * e.uz);
    piece = clipHalf(piece, -e.ux, -e.uz, -(((s0) / tex.w) * m[0] * U + e.ax * e.ux + e.az * e.uz));
    if (piece.length < 3) continue;
    const tris = triangulate3(piece);
    const ts = piece.map((p) => Tt(p[0], p[2]));
    const tOff = Math.floor(Math.min(...ts) / tex.h) * tex.h;
    const vs = piece.map((p, i) => V(p[0], p[1], p[2], S(p[0], p[2]) - s0, ts[i] - tOff, roofCol(tint, n3, shadow, p[0], p[1], p[2])));
    for (const t of tris) { const ft = facingV(t.map((i) => vs[i]), [0, 1, 0]); if (ft) { ctx.tri(b, mat, ft); stats.roofTris++; } }
  }
}

function bandRoofEmit(b, ctx, o) {
  const { texC, texU, mU, tint, shadow, cut, stats, U } = o;
  const r = b.band;
  const name = b.roofDef?.tex || 'roof/slate';
  const tex = ctx.lib.texture(name);
  ctx.tex(name);
  const mat = ctx.material(name, { cms: 0, cmt: 0 });
  const rt = roofTint(b, tex);
  const y0 = b.eave;
  const c = Math.round(0.45 * U * (b.overhang || 1)); // eave overhang (temples: deep eaves)
  const rings = [b.outer, ...b.holes];
  // outward offset of the eave line (no overhang on fire-wall edges)
  // (no overhang over fire walls and hidden walls: it would stick out of the neighbour's facade)
  const noOver = (ri, i) => !!cut[ri][i] || !!r.faces.find((f) => f.edge.ring === ri && f.edge.i === i)?.wall;
  const overs = rings.map((ring, ri) => insetRing(ring, ring.map((p, i) => (noOver(ri, i) ? 0 : -c))));
  if (texC) cornice(b, ctx, texC, ctx.material(b.facade.cornice, { cms: 0, cmt: 2 }), Math.round(y0 - c * r.slope), Math.round(0.28 * U), Math.round((texC.meters?.[1] || 0.75) * U), null, cut.map((cr, ri) => cr.map((v, i) => v || !!r.faces.find((f) => f.edge.ring === ri && f.edge.i === i)?.wall)), shadow, stats);
  for (const f of r.faces) {
    const pts = f.pts.map((p) => [p[0], p[1] + y0, p[2]]);
    if (f.wall) {
      // a fire wall from the eave up to the roof line: facade texture, wall collision
      if (f.rise < 4) continue;
      const out = [-f.edge.nx, 0, -f.edge.nz];
      const S = (p) => Math.min(4, Math.max(0, ((p[0] - f.edge.ax) * f.edge.ux + (p[2] - f.edge.az) * f.edge.uz) / (3 * U)) * 4); // (plain wall)
      const col = (p) => roofCol(tint, out, shadow, p[0] + out[0] * 20, p[1], p[2] + out[2] * 20, 0.9);
      const vs = pts.map((p) => V(p[0], p[1], p[2], S(p), ((pts[0][1] + f.rise - p[1]) / (0.9 * U)) * 3, col(p)));
      for (let k = 1; k + 1 < vs.length; k++) { const ft = facingV([vs[0], vs[k], vs[k + 1]], out); if (ft) ctx.tri(b, mU, ft); }
      const ip = pts.map((p) => p.map((v) => Math.round(v)));
      for (let k = 1; k + 1 < ip.length; k++) ctx.collision(facing([ip[0], ip[k], ip[k + 1]], out), 'firewall');
      continue;
    }
    // display: the face extended over the overhang (same plane)
    const ov = overs[f.edge.ring];
    const ring = rings[f.edge.ring], n = ring.length, i = f.edge.i;
    // (an acute corner's mitre would spike far out: there the overhang is offset square to this edge)
    const p0e = ring[i], p1e = ring[(i + 1) % n];
    const hiddenEdge = noOver(f.edge.ring, i);
    const sq = (p) => [p[0] - f.edge.nx * c, p[1] - f.edge.nz * c];
    const A = Math.hypot(ov[i][0] - p0e[0], ov[i][1] - p0e[1]) > 2.5 * c ? sq(p0e) : ov[i];
    const B = Math.hypot(ov[(i + 1) % n][0] - p1e[0], ov[(i + 1) % n][1] - p1e[1]) > 2.5 * c ? sq(p1e) : ov[(i + 1) % n];
    const yOver = y0 - c * f.slope;
    const dpts = [[A[0], yOver, A[1]], [B[0], yOver, B[1]], ...pts.slice(2)];
    roofFaceEmit(b, ctx, tex, mat, dpts, f.edge, f.slope, rt, shadow, stats);
    if (o.E && f.edge.ring === 0 && streetSide(shadow, pts[0], pts[1], -f.edge.nx, -f.edge.nz, U)) stats.trimTris += nearDetail(ctx, () => dormers(b, o.E, { pts, edge: f.edge, slope: f.slope, depth: f.depth }, y0, tex, mat, rt, o.reach));
    // the overhang's underside
    const dn = [0, -1, 0];
    const p0 = ring[i], p1 = ring[(i + 1) % n];
    const uc = (x, y, z) => roofCol([0.8, 0.74, 0.68], dn, shadow, x, y, z);
    ctx.detailMode = true;
    if (!hiddenEdge && Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) >= 2.5 * U) quad(ctx, b, mat, V(A[0], yOver, A[1], 0, 0, uc(A[0], yOver, A[1])), V(B[0], yOver, B[1], tex.w, 0, uc(B[0], yOver, B[1])), V(p1[0], y0, p1[1], tex.w, 4, uc(p1[0], y0, p1[1])), V(p0[0], y0, p0[1], 0, 4, uc(p0[0], y0, p0[1])), dn);
    ctx.detailMode = false;
    // collision: the face itself (from the wall top)
    for (const t of triangulate3(pts)) ctx.collision(facing(t.map((k) => pts[k].map((v) => Math.round(v))), [0, 1, 0]), 'roof');
  }
  if (r.topTris) {
    // a top that is not flat (fire walls on several sides): triangles between its corner heights
    const sc = tex.w / ((tex.meters?.[0] || 3) * U);
    for (const t of r.topTris) {
      const p3 = t.map((p) => [p[0], p[1] + y0, p[2]]);
      const ox = Math.floor(Math.min(...p3.map((p) => p[0])) * sc / tex.w) * tex.w, oz = Math.floor(Math.min(...p3.map((p) => p[2])) * sc / tex.h) * tex.h;
      const n3 = sm64Normal(p3.map((p) => p.map((v) => Math.round(v))));
      const vs = p3.map((p) => V(p[0], p[1], p[2], p[0] * sc - ox, p[2] * sc - oz, roofCol(rt, n3[1] < 0 ? [0, 1, 0] : n3, shadow, p[0], p[1], p[2])));
      const ft = facingV(vs, [0, 1, 0]);
      if (ft) { ctx.tri(b, mat, ft); stats.roofTris++; }
      ctx.collision(facing(p3.map((p) => p.map((v) => Math.round(v))), [0, 1, 0]), 'roof');
    }
  }
  if (r.top) {
    // the flat top of a mansard / a wide block: the roof material (or zinc), floors
    const y = Math.round(y0 + r.top.y);
    stats.roofTris += flatTextured(b, ctx, mat, tex, r.top.rings, y, (x, z) => roofCol(rt, [0, 1, 0], shadow, x, y, z, 0.92));
    const { pts, tris } = triangulate(r.top.rings[0], r.top.rings.slice(1));
    for (const t of tris) ctx.collision(facing(t.map((k) => [Math.round(pts[k][0]), y, Math.round(pts[k][1])]), [0, 1, 0]), 'roof');
  }
}

// a flat textured polygon (world-aligned texture), cut into cells of <= 16 repeats so the texture
// coordinates stay in range
function flatTextured(b, ctx, mat, tex, rings, y, colFn) {
  let n = 0;
  roofLod(ctx, () => { n = flatTexturedNear(b, ctx, mat, tex, rings, y, colFn); }, (pm) => {
    const k = texMean(tex);
    const { pts, tris } = triangulate(rings[0], rings.slice(1));
    for (const t of tris) {
      const ft = facingV(t.map((i) => { const [x, z] = pts[i]; const c = colFn(x, z); return V(x, y, z, 0, 0, [c[0] * k[0], c[1] * k[1], c[2] * k[2]]); }), [0, 1, 0]);
      if (ft) ctx.tri(b, pm, ft);
    }
  });
  return n;
}
function flatTexturedNear(b, ctx, mat, tex, rings, y, colFn) {
  const U = ctx.U;
  const rep = (tex.meters?.[0] || 2.4) * U, sc = tex.w / rep;
  const cell = rep * Math.floor(900 / tex.w);
  const { pts, tris } = triangulate(rings[0], rings.slice(1));
  let n = 0;
  for (const t of tris) {
    const tri = t.map((k) => pts[k]);
    const [x0, z0, x1, z1] = bounds(tri);
    if (x1 - x0 < cell && z1 - z0 < cell) {
      // (small enough: one triangle with its own texture offset -- whole repeats, so it stays seamless)
      const ox = Math.floor(x0 / rep) * rep, oz = Math.floor(z0 / rep) * rep;
      const ft = facingV(tri.map(([x, z]) => V(x, y, z, (x - ox) * sc, (z - oz) * sc, colFn(x, z))), [0, 1, 0]);
      if (ft) { ctx.tri(b, mat, ft); n++; }
      continue;
    }
    for (let cz = Math.floor(z0 / cell); cz * cell < z1; cz++) for (let cx = Math.floor(x0 / cell); cx * cell < x1; cx++) {
      const piece = clipRect(tri, cx * cell, cz * cell, (cx + 1) * cell, (cz + 1) * cell);
      if (piece.length < 3) continue;
      const vs = piece.map(([x, z]) => V(x, y, z, (x - cx * cell) * sc, (z - cz * cell) * sc, colFn(x, z)));
      for (let k = 1; k + 1 < vs.length; k++) { const ft = facingV([vs[0], vs[k], vs[k + 1]], [0, 1, 0]); if (ft) { ctx.tri(b, mat, ft); n++; } }
    }
  }
  return n;
}

function rectRoofEmit(b, ctx, o) {
  const { texC, texU, mU, tint, shadow, stats, U, stU, yG, nUp, cut } = o;
  const name = b.roofDef?.tex || 'roof/terracotta';
  const tex = ctx.lib.texture(name);
  ctx.tex(name);
  const mat = ctx.material(name, { cms: 0, cmt: 0 });
  const rt = roofTint(b, tex);
  const { cx, cz, ux, uz, hl, hw } = b.rect;
  const c = cut && cut[0].some((v) => v) ? 0 : Math.round(0.5 * U * (b.overhang || 1)); // (no overhang into a neighbour)
  const L = (a, s, y) => [cx + a * ux - s * uz, y, cz + a * uz + s * ux];
  const rise = b.ridge - b.eave;
  const slope = rise / hw;
  const gabled = b.roofKind === 'gabled';
  const ridgeHalf = gabled ? hl + c : Math.max(0, hl - hw); // (gables overhang along the ridge)
  const yO = b.eave - c * slope;
  const noCut = [[false, false, false, false]];
  if (texC && !gabled) cornice(b, ctx, texC, ctx.material(b.facade.cornice, { cms: 0, cmt: 2 }), Math.round(yO), Math.round(0.28 * U), Math.round((texC.meters?.[1] || 0.75) * U), null, noCut, shadow, stats);
  for (const side of [-1, 1]) {
    // the long faces: eave line (overhang) -> ridge
    const pts = [L(-hl - c, side * (hw + c), yO), L(hl + c, side * (hw + c), yO), L(ridgeHalf, 0, b.ridge), L(-ridgeHalf, 0, b.ridge)];
    if (ridgeHalf < 1) pts.splice(3, 1);
    const fixed = signedArea(pts.map((p) => [p[0], p[2]])) < 0 ? pts.reverse() : pts;
    const e0 = L(-hl - c, side * (hw + c), yO);
    const e = { ux, uz, nx: side * uz, nz: -side * ux, ax: e0[0], az: e0[2] }; // (n: inwards, towards the ridge)
    const eavePts = [L(-hl - c, side * (hw + c), yO), L(hl + c, side * (hw + c), yO), L(ridgeHalf, 0, b.ridge), L(-ridgeHalf, 0, b.ridge)];
    roofFaceEmit(b, ctx, tex, mat, fixed, e, slope, rt, shadow, stats);
    if (o.E && streetSide(shadow, eavePts[0], eavePts[1], -e.nx, -e.nz, U)) stats.trimTris += nearDetail(ctx, () => dormers(b, o.E, { pts: eavePts, edge: e, slope, depth: hw + c }, yO, tex, mat, rt, o.reach));
    // underside of the overhang
    const dn = [0, -1, 0];
    const uc = (p) => roofCol([0.8, 0.74, 0.68], dn, shadow, p[0], p[1], p[2]);
    ctx.detailMode = true;
    const a = L(-hl - c, side * (hw + c), yO), bq = L(hl + c, side * (hw + c), yO), cq = L(hl, side * hw, b.eave), d = L(-hl, side * hw, b.eave);
    quad(ctx, b, mat, V(a[0], a[1], a[2], 0, 0, uc(a)), V(bq[0], bq[1], bq[2], tex.w, 0, uc(bq)), V(cq[0], cq[1], cq[2], tex.w, 4, uc(cq)), V(d[0], d[1], d[2], 0, 4, uc(d)), dn);
    ctx.detailMode = false;
  }
  if (!gabled) {
    for (const end of [-1, 1]) {
      const pts = [L(end * (hl + c), -hw - c, yO), L(end * (hl + c), hw + c, yO), L(end * ridgeHalf, 0, b.ridge)];
      const fixed = signedArea(pts.map((p) => [p[0], p[2]])) < 0 ? pts.reverse() : pts;
      const e0 = L(end * (hl + c), end > 0 ? -hw - c : hw + c, yO);
      const e = { ux: -uz, uz: ux, nx: -end * ux, nz: -end * uz, ax: e0[0], az: e0[2] };
      roofFaceEmit(b, ctx, tex, mat, fixed, e, slope, rt, shadow, stats);
    }
  } else {
    // gable walls: the upper facade continues to the ridge
    for (const s of [-1, 1]) {
      const A = L(s * hl, -hw, b.eave), B = L(s * hl, hw, b.eave), C = L(s * hl, 0, b.ridge);
      const n = [s * ux, 0, s * uz];
      const w = 2 * hw;
      const T = (y) => (nUp > 0 ? ((b.eave - y) / stU) * texU.h : ((b.eave - y) / (3 * U)) * texU.h);
      const tOff = Math.floor(T(b.ridge) / texU.h) * texU.h;
      const col = (p) => roofCol(tint, n, shadow, p[0] + n[0] * 20, p[1], p[2] + n[2] * 20);
      const tri = [V(A[0], A[1], A[2], 0, T(A[1]) - tOff, col(A)), V(B[0], B[1], B[2], (w / (b.facade.bay * U)) * texU.w, T(B[1]) - tOff, col(B)), V(C[0], C[1], C[2], (w / 2 / (b.facade.bay * U)) * texU.w, T(C[1]) - tOff, col(C))];
      if (b.arch?.gables && !BOFF.includes('world')) {
        // a Dutch stepped / neck gable: horizontal blocks rising above the roof line, both faces drawn
        const roofAt = (ww) => b.ridge - (ww / hw) * (b.ridge - b.eave);
        const neck = hash32(`${b.id}:neck`) % 2 === 0;
        const ws = neck ? [hw, 0.36 * hw] : [hw, 0.72 * hw, 0.46 * hw, 0.2 * hw];
        let y0 = b.eave;
        const sOf = (ww) => ((hw + ww) / (b.facade.bay * U)) * texU.w;
        for (let k = 0; k < ws.length; k++) {
          const ww = ws[k];
          const y1 = k + 1 < ws.length ? roofAt(ws[k + 1]) + (neck ? 0.35 : 0.45) * U : b.ridge + (neck ? 1.6 : 1.0) * U;
          if (y1 <= y0) continue;
          const P0 = L(s * hl, -ww, y0), P1 = L(s * hl, ww, y0), P2 = L(s * hl, ww, y1), P3 = L(s * hl, -ww, y1);
          const vq = [P0, P1, P2, P3].map((P, i) => V(P[0], P[1], P[2], sOf(i === 1 || i === 2 ? ww : -ww), T(P[1]) - tOff, col(P)));
          quad(ctx, b, mU, vq[0], vq[1], vq[2], vq[3], n);
          ctx.detailMode = 'mid';
          const back = [vq[1], vq[0], vq[3], vq[2]].map((v) => ({ ...v, r: v.r * 0.7, g: v.g * 0.7, b: v.b * 0.7 }));
          if (y1 > roofAt(ww)) quad(ctx, b, mU, back[0], back[1], back[2], back[3], n.map((v) => -v));
          // the coping on top of the step
          const nU = [0, 1, 0], Q = (P, o) => [P[0] - s * ux * o, P[1], P[2] - s * uz * o];
          const t3 = [Q(P3, 0), Q(P2, 0), Q(P2, 0.25 * U), Q(P3, 0.25 * U)].map((P) => V(P[0], P[1], P[2], 1, 1, col(P).map((v) => Math.min(255, v * 1.1))));
          quad(ctx, b, mU, t3[0], t3[1], t3[2], t3[3], nU);
          ctx.detailMode = false;
          y0 = y1;
        }
      } else {
      const ft = facingV(tri, n);
      if (ft) ctx.tri(b, mU, ft);
      }
      ctx.collision(facing([[Math.round(A[0]), Math.round(A[1]), Math.round(A[2])], [Math.round(B[0]), Math.round(B[1]), Math.round(B[2])], [Math.round(C[0]), Math.round(C[1]), Math.round(C[2])]], n), 'gable');
    }
  }
  void yG;
  // a Thai temple: a lower roof tier around the eaves (the stacked roof) and gilded chofa finials on the ridge ends
  if (b.worship === 'thai' && !BOFF.includes('world')) {
    const sk = 2.2 * U, drop = sk * Math.min(slope, 1.1) * 0.7;
    const y1 = yO - drop;
    const inner = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, d]) => L(a * (hl + c), d * (hw + c), yO));
    const outer = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, d]) => L(a * (hl + c + sk), d * (hw + c + sk), y1));
    for (let k = 0; k < 4; k++) {
      const P0 = inner[k], P1 = inner[(k + 1) % 4], Q1 = outer[(k + 1) % 4], Q0 = outer[k];
      const mx = (Q0[0] + Q1[0]) / 2 - cx, mz = (Q0[2] + Q1[2]) / 2 - cz, ml = Math.hypot(mx, mz) || 1;
      const nn = [(mx / ml) * 0.6, 0.8, (mz / ml) * 0.6];
      const len = Math.hypot(Q1[0] - Q0[0], Q1[2] - Q0[2]);
      const sw = (len / ((tex.meters?.[0] || 3) * U)) * tex.w, th = (Math.hypot(sk, drop) / ((tex.meters?.[1] || 3) * U)) * tex.h;
      const rc = (P) => roofCol(rt, nn, shadow, P[0], P[1], P[2]);
      ctx.detailMode = 'mid';
      // (a long eave -- a whole temple compound mapped as one building -- is split so s stays in s10.5's +-1024
      // texels; each piece shifts by whole double periods, which is seamless for wrapped and mirrored tiles)
      const nSeg = Math.max(1, Math.ceil(sw / 900)), per = 2 * tex.w;
      const lerp = (A, B, f) => [A[0] + (B[0] - A[0]) * f, A[1] + (B[1] - A[1]) * f, A[2] + (B[2] - A[2]) * f];
      for (let g = 0; g < nSeg; g++) {
        const f0 = g / nSeg, f1 = (g + 1) / nSeg;
        const q0 = lerp(Q0, Q1, f0), q1 = lerp(Q0, Q1, f1), p0 = lerp(P0, P1, f0), p1 = lerp(P0, P1, f1);
        const off = Math.floor((sw * f0) / per) * per, s0 = sw * f0 - off, s1 = sw * f1 - off;
        quad(ctx, b, mat, V(...q0, s0, th, rc(q0)), V(...q1, s1, th, rc(q1)), V(...p1, s1, 0, rc(p1)), V(...p0, s0, 0, rc(p0)), nn);
        quad(ctx, b, mat, V(...p0, s0, 0, rc(p0).map((v) => v * 0.6)), V(...p1, s1, 0, rc(p1).map((v) => v * 0.6)), V(...q1, s1, th, rc(q1).map((v) => v * 0.6)), V(...q0, s0, th, rc(q0).map((v) => v * 0.6)), [0, -1, 0]);
      }
      ctx.detailMode = false;
    }
    // chofa: a slim gilded horn rising from each end of the ridge
    const gm = ctx.plainMaterial();
    for (const e of [-1, 1]) {
      const base = L(e * ridgeHalf, 0, b.ridge), tip = L(e * (ridgeHalf + 0.9 * U), 0, b.ridge + 2.0 * U);
      for (const sgn of [1, -1]) {
        const nn = [-uz * sgn, 0, ux * sgn];
        const w0 = 0.18 * U;
        const A = [base[0] - ux * e * w0, base[1], base[2] - uz * e * w0], B = [base[0] + ux * e * w0, base[1], base[2] + uz * e * w0];
        const gold = (P) => roofCol([0.95, 0.76, 0.3], nn, shadow, P[0], P[1], P[2]);
        ctx.detailMode = 'mid';
        const ft = facingV([V(...A, 0, 0, gold(A)), V(...B, 0, 0, gold(B)), V(...tip, 0, 0, gold(tip))], nn);
        if (ft) ctx.tri(b, gm, ft, 'mid');
        ctx.detailMode = false;
      }
    }
  }
  // ridge tiles: a low rounded cap along the ridge (two narrow strips over it, the roof material darker)
  if (ridgeHalf > U) {
    const rw = 0.2 * U, rh = 0.14 * U;
    ctx.detailMode = 'small';
    for (const s of [-1, 1]) {
      const n3 = [-uz * s * 0.7, 0.7, ux * s * 0.7];
      const A = L(-ridgeHalf, s * rw, b.ridge - rw * slope + rh), B = L(ridgeHalf, s * rw, b.ridge - rw * slope + rh), C = L(ridgeHalf, 0, b.ridge + rh * 1.6), D = L(-ridgeHalf, 0, b.ridge + rh * 1.6);
      const len = 2 * ridgeHalf, sw = Math.min(900, (len / (0.5 * U)) * 8);
      const rc = (p) => roofCol(rt.map((v) => v * 0.78), n3, shadow, p[0], p[1], p[2]);
      quad(ctx, b, mat, V(...A, 0, 6, rc(A)), V(...B, sw, 6, rc(B)), V(...C, sw, 0, rc(C)), V(...D, 0, 0, rc(D)), n3);
    }
    ctx.detailMode = false;
  }
  // collision: the faces from the wall tops (no overhang)
  for (const f of roofFaces(b)) for (const t of roofCollision(f)) ctx.collision(t, 'roof');
}

// run an emitter with the near-detail flag on (its triangles go to the detail chunks, drawn nearby only)
function nearDetail(ctx, fn, mode = 'small') {
  if (BOFF.includes('roofdet')) return 0;
  const was = ctx.detailMode;
  ctx.detailMode = mode;
  try { return fn(); } finally { ctx.detailMode = was; }
}

// open ground (a street, a square) 4..12 m in front of an eave / wall edge: no building there
function streetSide(shadow, a, c, ox, oz, U) {
  const mx = (a[0] + c[0]) / 2, mz = (a[2] + c[2]) / 2;
  return [4, 8, 12].every((m) => shadow.at(mx + ox * m * U, mz + oz * m * U) < -1e8);
}
