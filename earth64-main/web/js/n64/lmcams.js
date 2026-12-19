// The landmarks' suite cameras (tests/world/landmark_shots.py, the world suite's `landmarks` step): street level
// (Mario in front of the model, the game's camera behind him), close (from the pavement, looking up), mid (past
// the near LOD) and overview (high, looking down). docs/knowledge/engineering/landmarks.md ("Suite cameras").
//
// Each view is chosen by what the camera actually sees: the model's far mesh is ray-cast into a small picture
// (a z-buffer, 40 x 30) from every candidate spot, every model pixel is tested against what stands in between
// (buildings, the drawn terrain, tree crowns: a march along the ray), and the candidate whose picture holds the
// largest share of visible model pixels wins. The camera aims at the visible mass (the centroid of the visible
// pixels' 3D points from a wide first picture), not at the anchor or the bbox centre: a 500 m wall or a temple
// precinct of separate halls gets aimed at its nearest substantial part. Candidates stand around the model's
// area centroid and, for a sprawling model, around the centres of its parts (k-means of the far triangles). Only the
// triangles inside the rectangle count (a long bridge is aimed at its part inside), and model pixels beyond the
// fog do not (an area model larger than the view -- the Kremlin -- is seen from its near part).
// -> l.views = { street, close, mid, overview: { mario, cam, focus, hide?, cover } } (cover: the share of the
// picture that is visible landmark, 0..1, an estimate the suite checks against the real pixels).
import { pointInPolygon } from './geom.js';

const DEG = Math.PI / 180;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// the game's view: 45 degrees vertical (SM64's default fov), 4:3
export const VFOV = 45, ASPECT = 4 / 3;
// a view whose picture holds less visible model than this is reported (level.js logs a warning, the suite checks it)
export const LM_VIEW_MIN_COVER = 0.06;

// world-unit triangles of a placed landmark's far tier (the shape every tier shares; impostor cards excluded)
export function landmarkTris(pl, { U, toY, border = null }) {
  const A = pl.asset, q = A.q, c = Math.cos(pl.bearing * DEG), s = Math.sin(pl.bearing * DEG), yb = toY(pl.y0);
  const W = (i, g) => { const x = g.pos[i * 3] * q * pl.s, y = g.pos[i * 3 + 1] * q * pl.s, z = g.pos[i * 3 + 2] * q * pl.s; return [(x * c - z * s + pl.x) * U, yb + y * U, (x * s + z * c + pl.z) * U]; };
  const out = [];
  for (const g of A.lods.far || A.lods.mid || A.lods.near || []) {
    const m = A.materials[g.mat];
    if (m.impostor) continue;
    for (let k = 0; k + 2 < g.idx.length; k += 3) {
      const t = [W(g.idx[k], g), W(g.idx[k + 1], g), W(g.idx[k + 2], g)];
      // (outside the rectangle: clipped away by emitLandmark -- a bridge's far spans, an area model's outer parts)
      if (border && (Math.abs(t[0][0] + t[1][0] + t[2][0]) / 3 > border[0] || Math.abs(t[0][2] + t[1][2] + t[2][2]) / 3 > border[1])) continue;
      const n = cross(sub(t[1], t[0]), sub(t[2], t[0])), a2 = Math.hypot(n[0], n[1], n[2]);
      if (a2 < 1e-6) continue;
      out.push({ p: t, area: a2 / 2, c: [(t[0][0] + t[1][0] + t[2][0]) / 3, (t[0][1] + t[1][1] + t[2][1]) / 3, (t[0][2] + t[1][2] + t[2][2]) / 3] });
    }
  }
  return out;
}

// what stands between a camera and the model: buildings (prisms bottom .. top), the drawn terrain, tree crowns,
// the forest canopy.
// -> blocked(x, y, z) and ray(a, b) (true when the segment a -> b, minus its last `skip` units, is free)
export function occluders({ U, meshY, blds = [], trees = [], canopy = [], cell = 16 }) {
  // forest masses (forest.js: one canopy over closed forest; its collision triangles) as a height grid, 2 m cells
  const CC = 2 * U, can = new Map();
  for (const t of canopy) {
    const [a, b, c] = t;
    const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
    if (!d) continue;
    for (let i = Math.floor(Math.min(a[0], b[0], c[0]) / CC); i <= Math.floor(Math.max(a[0], b[0], c[0]) / CC); i++) for (let j = Math.floor(Math.min(a[2], b[2], c[2]) / CC); j <= Math.floor(Math.max(a[2], b[2], c[2]) / CC); j++) {
      const x = (i + 0.5) * CC, z = (j + 0.5) * CC;
      const l1 = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d, l2 = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d, l3 = 1 - l1 - l2;
      if (l1 < -0.05 || l2 < -0.05 || l3 < -0.05) continue;
      const y = l1 * a[1] + l2 * b[1] + l3 * c[1], k = i * 73856093 ^ j * 19349663;
      if (!(can.get(k) >= y)) can.set(k, y);
    }
  }
  const C = cell * U, grid = new Map();
  const key = (i, j) => i * 73856093 ^ j * 19349663;
  const put = (x0, z0, x1, z1, o) => { for (let i = Math.floor(x0 / C); i <= Math.floor(x1 / C); i++) for (let j = Math.floor(z0 / C); j <= Math.floor(z1 / C); j++) { const k = key(i, j); let a = grid.get(k); if (!a) grid.set(k, (a = [])); a.push(o); } };
  for (const b of blds) put(b.x0, b.z0, b.x1, b.z1, { b });
  // (a crown: from a fifth of the height up, as wide as the tree's footprint radius or ~0.45 of its height)
  for (const t of trees) { const x = t.x * U, z = t.z * U, r = Math.max(t.rU || 0, t.hU * 0.45); if (t.hU < 3 * U) continue; put(x - r, z - r, x + r, z + r, { t: { x, z, r2: r * r, y0: t.g + t.hU * 0.2, y1: t.g + t.hU * 1.05 } }); }
  // -> false, or what blocks: 'ground' | 'building' | 'tree'
  const blocked = (x, y, z) => {
    if (y < meshY(x, z) - 0.3 * U) return 'ground';
    if (can.size) { const cy = can.get(Math.floor(x / CC) * 73856093 ^ Math.floor(z / CC) * 19349663); if (cy !== undefined && y < cy) return 'tree'; }
    const a = grid.get(key(Math.floor(x / C), Math.floor(z / C)));
    if (a) for (const o of a) {
      if (o.b) { const b = o.b; if (y < b.top && y > b.bottom && x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && pointInPolygon(x, z, b.outer, b.holes)) return 'building'; }
      else { const t = o.t; if (y > t.y0 && y < t.y1 && (x - t.x) ** 2 + (z - t.z) ** 2 < t.r2) return 'tree'; }
    }
    return false;
  };
  const ray = (a, b, skip = 1.5 * U) => hit(a, b, skip) === null;
  // the first blocker on a -> b: null (free) or { kind, p }
  const hit = (a, b, skip = 1.5 * U) => {
    const d = sub(b, a), len = Math.hypot(d[0], d[1], d[2]), end = len - skip;
    if (end <= 0) return null;
    const step = Math.max(1.2 * U, len / 90);
    for (let t = 0.6 * U; t < end; t += step) { const f = t / len, p = [a[0] + d[0] * f, a[1] + d[1] * f, a[2] + d[2] * f], k = blocked(p[0], p[1], p[2]); if (k) return { kind: k, p }; }
    return null;
  };
  return { blocked, ray, hit };
}

// the picture from cam towards focus: a w x h z-buffer of the model's triangles (near-clipped), every model pixel's
// 3D point tested for a free line of sight. -> { cover (visible model pixels / all), seen (any model pixel / all),
// centroid (the visible points' mean), edge (share of the visible pixels on the picture's border), clutter (the
// share of the other pixels with something within `near` of the camera: a tree or a wall in the foreground) }
export function picture(tris, cam, focus, occ, { vfov = VFOV, w = 40, h = 30, rayEvery = 1, near = 0, far = Infinity } = {}) {
  const f = norm(sub(focus, cam));
  let r = cross(f, [0, 1, 0]);
  if (Math.hypot(r[0], r[1], r[2]) < 1e-6) r = [1, 0, 0];
  r = norm(r);
  const u = cross(r, f), tv = Math.tan((vfov * DEG) / 2), th = tv * ASPECT;
  const NEAR = 20;
  const zb = new Float32Array(w * h).fill(Infinity);
  const toCam = (p) => { const d = sub(p, cam); return [dot(d, r), dot(d, u), dot(d, f)]; };
  const fill = (v) => { // v: camera-space polygon (z > NEAR) -> pixels
    const s = v.map(([x, y, z]) => [((x / z) / th * 0.5 + 0.5) * w, (0.5 - (y / z) / tv * 0.5) * h, z]);
    for (let k = 1; k + 1 < s.length; k++) {
      const a = s[0], b = s[k], c = s[k + 1];
      const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), x1 = Math.min(w - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
      const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), y1 = Math.min(h - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
      if (x0 > x1 || y0 > y1) continue;
      const den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
      if (Math.abs(den) < 1e-9) continue;
      for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
        const X = px + 0.5, Y = py + 0.5;
        const l1 = ((b[1] - c[1]) * (X - c[0]) + (c[0] - b[0]) * (Y - c[1])) / den, l2 = ((c[1] - a[1]) * (X - c[0]) + (a[0] - c[0]) * (Y - c[1])) / den, l3 = 1 - l1 - l2;
        if (l1 < 0 || l2 < 0 || l3 < 0) continue;
        const iz = l1 / a[2] + l2 / b[2] + l3 / c[2], z = 1 / iz; // (perspective-correct depth)
        const i = py * w + px;
        if (z < zb[i]) zb[i] = z;
      }
    }
  };
  for (const t of tris) {
    const v = t.p.map(toCam);
    if (v.every((p) => p[2] <= NEAR)) continue;
    if (v.every((p) => p[0] > p[2] * th * 1.05) || v.every((p) => p[0] < -p[2] * th * 1.05) || v.every((p) => p[1] > p[2] * tv * 1.05) || v.every((p) => p[1] < -p[2] * tv * 1.05)) continue;
    if (v.every((p) => p[2] > NEAR)) { fill(v); continue; }
    // clip against the near plane
    const o = [];
    for (let k = 0; k < 3; k++) {
      const a = v[k], b = v[(k + 1) % 3];
      if (a[2] > NEAR) o.push(a);
      if ((a[2] > NEAR) !== (b[2] > NEAR)) { const s = (NEAR - a[2]) / (b[2] - a[2]); o.push([a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s, NEAR]); }
    }
    if (o.length >= 3) fill(o);
  }
  let seen = 0, vis = 0, tested = 0, edge = 0, other = 0, clut = 0, close = 0;
  const cen = [0, 0, 0];
  for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
    const z = zb[py * w + px];
    const sx = ((px + 0.5) / w - 0.5) * 2 * th, sy = (0.5 - (py + 0.5) / h) * 2 * tv;
    if (z === Infinity) {
      // (the rest of the picture: what fills it within `near` of the camera)
      if (near > 0 && (px + py * 5) % 3 === 0) {
        const d = norm([0, 1, 2].map((k) => f[k] + r[k] * sx + u[k] * sy));
        other++;
        // (the ground counts only where it rises above the eye: a hill in front, not the street below)
        const o = occ.hit(cam, [0, 1, 2].map((k) => cam[k] + d[k] * near), 0);
        if (o && (o.kind !== 'ground' || o.p[1] > cam[1] - 0.5 * near / 15)) clut++;
      }
      continue;
    }
    // (past `far` the fog has it: sky-coloured, not the model)
    if (z * Math.sqrt(1 + sx * sx + sy * sy) > far) continue;
    seen++;
    // (the model itself right at the lens -- St Basil's gallery roof as a dark band over the close view -- is clutter too)
    if (near > 0 && z * Math.sqrt(1 + sx * sx + sy * sy) < near * 0.6) close++;
    if (rayEvery > 1 && (px + py * 7) % rayEvery) continue;
    tested++;
    const p = [0, 1, 2].map((k) => cam[k] + (f[k] + r[k] * sx + u[k] * sy) * z);
    if (!occ.ray(cam, p)) continue;
    vis++;
    cen[0] += p[0]; cen[1] += p[1]; cen[2] += p[2];
    if (px === 0 || py === 0 || px === w - 1 || py === h - 1) edge++;
  }
  const share = tested ? vis / tested : 0;
  // (solid: the visible model's area on the image plane at distance 1 -- pictures of different fields compare by it)
  return { cover: (seen * share) / (w * h), solid: ((seen * share) / (w * h)) * 4 * th * tv, seen: seen / (w * h), centroid: vis ? cen.map((x) => x / vis) : null, edge: vis ? edge / vis : 0, clutter: (other ? (clut / other) * (1 - seen / (w * h)) : 0) + close / (w * h) };
}

// k-means (area-weighted, horizontal) of the triangles' centres: the parts of a sprawling model
function parts(tris, k, U) {
  let cs = [];
  const sorted = [...tris].sort((a, b) => b.area - a.area);
  for (const t of sorted) { if (cs.length >= k) break; if (cs.every((c) => Math.hypot(c[0] - t.c[0], c[1] - t.c[2]) > 25 * U)) cs.push([t.c[0], t.c[2]]); }
  for (let it = 0; it < 8; it++) {
    const acc = cs.map(() => [0, 0, 0]);
    for (const t of tris) { let bi = 0, bd = Infinity; cs.forEach((c, i) => { const d = (c[0] - t.c[0]) ** 2 + (c[1] - t.c[2]) ** 2; if (d < bd) { bd = d; bi = i; } }); acc[bi][0] += t.c[0] * t.area; acc[bi][1] += t.c[2] * t.area; acc[bi][2] += t.area; }
    cs = acc.filter((a) => a[2] > 0).map((a) => [a[0] / a[2], a[1] / a[2], a[2]]);
  }
  return cs;
}

/**
 * l: the level's landmark record (x, z, y, top, radius in units), pl: the placement, ctx: { U, W, H (level size in
 * units), toY, meshY, blds, trees, lakes, inAnyBuilding, border } -> views
 */
export function planViews(l, pl, ctx) {
  const { U, meshY } = ctx, A = pl.asset;
  // (the fog is complete at ~0.84 of the view distance: model pixels beyond ~0.75 of it do not count)
  const FAR = (ctx.viewDistance || 20000) * 0.75;
  const tris = landmarkTris(pl, ctx);
  const occ = occluders(ctx);
  const top = l.top - l.y;
  // the mass: area centroid and the horizontal radius holding 90 % of the area around it
  let ta = 0;
  const G = [0, 0, 0];
  for (const t of tris) { ta += t.area; for (let k = 0; k < 3; k++) G[k] += t.c[k] * t.area; }
  if (ta > 0) for (let k = 0; k < 3; k++) G[k] /= ta; else { G[0] = l.x; G[1] = l.y + top * 0.4; G[2] = l.z; }
  const radiusAround = (cx, cz, sel = tris) => {
    const ds = sel.map((t) => [Math.hypot(t.c[0] - cx, t.c[2] - cz), t.area]).sort((a, b) => a[0] - b[0]);
    const tot = ds.reduce((s, d) => s + d[1], 0);
    let acc = 0;
    for (const [d, a] of ds) { acc += a; if (acc >= tot * 0.9) return Math.max(8 * U, d); }
    return Math.max(8 * U, l.radius || 0);
  };
  const Rg = radiusAround(G[0], G[2]);
  const centres = [{ x: G[0], z: G[2], R: Math.min(Rg, l.radius || Rg) }];
  // a sprawling model (a wall over the hills, a precinct of separate halls): its parts too
  if (Rg > 60 * U && tris.length > 8) for (const c of parts(tris, 4, U)) {
    const sel = tris.filter((t) => Math.hypot(t.c[0] - c[0], t.c[2] - c[1]) < Rg);
    centres.push({ x: c[0], z: c[1], R: Math.min(Rg, radiusAround(c[0], c[1], sel) * 0.6) });
  }
  const inside = (x, z) => Math.abs(x) < ctx.W / 2 - 150 && Math.abs(z) < ctx.H / 2 - 150;
  const free = (x, z) => inside(x, z) && !ctx.inAnyBuilding(x, z, 60) && !(ctx.lakes || []).some((L) => L.mask(x, z));
  // (the floor under a camera: the terrain, or the water's surface over a lake)
  const ground = (x, z) => { let y = meshY(x, z); for (const L of ctx.lakes || []) if (L.level != null && L.mask(x, z)) y = Math.max(y, L.level); return y; };
  const dirs = [];
  for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2; dirs.push({ a, dx: Math.cos(a), dz: Math.sin(a) }); }
  const hiddenOk = (p) => !occ.blocked(p[0], p[1], p[2]);  // (the camera itself not inside a wall, a crown or the ground)
  // evaluates one camera: aim at the visible mass (a wide first picture), then the game's picture from there
  const judge = (cam, aim, cap, whole) => {
    const wide = picture(tris, cam, aim, occ, { vfov: 100, w: 24, h: 18, rayEvery: 2, far: FAR });
    if (!wide.centroid) return null;
    const focus = wide.centroid.map((v) => Math.round(v));
    const pic = picture(tris, cam, focus, occ, { w: 32, h: 24, rayEvery: 2, near: 15 * U, far: FAR });
    // (the view's target fill `cap`: below it more visible model is better, past it the picture is too close -- a
    // facade filling the frame edge to edge says little -- and loses again)
    let sc = pic.cover <= cap ? pic.cover : cap - (pic.cover - cap) * 0.6;
    // (the whole-model views -- mid, overview -- want the model in the frame: the share of what the wide picture
    // sees that the game's picture holds, squared, and the model cut by the frame's edges costs)
    const complete = Math.min(1, pic.solid / Math.max(1e-9, wide.solid));
    if (whole) sc = sc * complete * complete - pic.edge * 0.3;
    else sc -= pic.edge * 0.05;
    // (foreground clutter -- a tree crown or a wall right in front of the lens -- costs as much as it covers)
    return { focus, cover: pic.cover, complete, clutter: pic.clutter, score: sc - pic.clutter * 0.8 };
  };
  const views = {};
  const plan = (name, { d0, d1, h, cap, back = 0, avoid = null, aimY, high = false, whole = false }) => {
    let best = null;
    for (const C of centres) for (const c of dirs) {
      if (avoid && C === avoid.C && Math.abs(Math.atan2(Math.sin(c.a - avoid.a), Math.cos(c.a - avoid.a))) < 0.9) continue;
      let tried = 0;
      const D0 = d0(C.R), D1 = Math.max(D0 + U, d1(C.R));
      for (let d = D0; d <= D1 && tried < (whole ? 6 : 3); d += Math.max(100, (D1 - D0) / 5)) {
        const mx = C.x + c.dx * d, mz = C.z + c.dz * d;
        // (a high camera hangs in the air: the spot under it may be a roof or a lake -- only the camera must be clear,
        // which hiddenOk checks; in a dense city the free ground spots were all too close for a 170 m Sagrada)
        // (the whole-model views may stand over water: a bridge's strait, a temple's moat)
        if (!(high ? inside(mx, mz) : whole ? inside(mx, mz) && !ctx.inAnyBuilding(mx, mz, 60) : free(mx, mz))) continue;
        if (back && ![0.33, 0.66, 1].every((f) => free(mx + c.dx * back * f, mz + c.dz * back * f))) continue;
        const cx = mx + c.dx * back, cz = mz + c.dz * back;
        const cam = [Math.round(cx), Math.round(high ? Math.max(ground(cx, cz) + 10 * U, l.y + Math.max(top * 0.6, d * 0.6)) : ground(cx, cz) + h), Math.round(cz)];
        if (!hiddenOk(cam)) continue;
        tried++;
        const j = judge(cam, [C.x, aimY(C), C.z], cap, whole);
        if (!j) continue;
        const sc = j.score - ((d - D0) / (D1 - D0 + 1)) * 0.02;
        if (!best || sc > best.sc) best = { sc, C, a: c.a, d, cam, mario: [Math.round(mx), Math.round(ground(mx, mz)), Math.round(mz)], focus: j.focus, cover: j.cover };
      }
    }
    if (!best) { // (nothing free: the old fallback, the first direction)
      const C = centres[0], mx = C.x + C.R, mz = C.z;
      best = { C, a: 0, d: C.R, cam: [Math.round(mx + back), Math.round(ground(mx + back, mz) + h), Math.round(mz)], mario: [Math.round(mx), Math.round(ground(mx, mz)), Math.round(mz)], focus: [Math.round(C.x), Math.round(l.y + top * 0.3), Math.round(C.z)], cover: 0 };
    }
    views[name] = best;
    return best;
  };
  const yAt = (f) => () => l.y + top * f;
  // (distances from the centre in units of its mass radius R; the target fill decides among them. A lower overview
  // -- 0.6 d minus half the model's height -- was tried for the Sagrada's cut-off towers: the camera ended among them)
  const st = plan('street', { d0: (R) => R * 0.9, d1: (R) => R * 2.2, h: 3.3 * U, back: 7.5 * U, cap: 0.4, aimY: yAt(0.3) });
  plan('close', { d0: (R) => R * 0.9, d1: (R) => R * 2.0, h: 1.7 * U, cap: 0.5, avoid: st, aimY: yAt(0.45) });
  // (mid and overview show the whole model: out to where it fits the frame -- a tower's height counts -- as far as
  // the level and the fog allow)
  const fit = (R) => Math.min(FAR * 0.8, Math.max(R * 3.5, top * 1.3));
  const md = plan('mid', { d0: (R) => Math.max(R * 1.4, A.lodM.near * U * 1.15), d1: (R) => Math.max(fit(R), A.lodM.near * U * 2.2), h: 6 * U, cap: 0.3, aimY: yAt(0.35), whole: true });
  plan('overview', { d0: (R) => R * 1.3, d1: (R) => Math.max(R * 1.4, fit(R)), h: 0, cap: 0.35, avoid: md, aimY: yAt(0.25), high: true, whole: true });
  const mario = st.mario;
  const out = {};
  // (focus: the aim's direction, 12 m from the camera like the game's own camera behind Mario -- the base prefetches
  // the pages around the focus: a focus 70 m off at the model's centre pinned ~400 KB of pages there and starved
  // the page cache, the Petronas mid view drew no tower at all. target: the visible mass itself)
  const near = (cam, p) => { const d = sub(p, cam), L = Math.hypot(d[0], d[1], d[2]) || 1, k = Math.min(1, (12 * U) / L); return d.map((x, i) => Math.round(cam[i] + x * k)); };
  // (mario: the street view's stands in the picture; for the others -- he is hidden -- he waits on the ground under
  // the camera, as in play: the pages stream around him and the camera, a Mario 70 m away kept the view's pages out)
  const under = (cam) => free(cam[0], cam[2]) ? [cam[0], Math.round(ground(cam[0], cam[2])), cam[2]] : mario;
  for (const [k, v] of Object.entries(views)) out[k] = { mario: k === 'street' ? mario : under(v.cam), cam: v.cam, focus: near(v.cam, v.focus), target: v.focus, ...(k === 'street' ? {} : { hide: true }), cover: Math.round(v.cover * 1000) / 1000 };
  return out;
}
