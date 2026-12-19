// Earth 64 SCENE (satellite image, terrain, OSM buildings and roads) -> a Perfect Dark arena.
// Frame: scene metres, x east, z south, y up  ->  PD units (1 m = 100), same axes.
import { triangulate } from '../../earth64-main/web/js/n64/geom.js';
import { encodeRGBA16, encodePngRGB, sampler, FIRST_MOD_TEXTURE, LAST_MOD_TEXTURE } from './texture.js';
import { TILE_FLOOR, TILE_WALL, TILE_WALL_OPEN, FLOORTYPE } from './tiles.js';
import { STYLES as FACADES, PROP_STYLES, litStyles, TINTED, styleFor } from './facades.js';
import { profileFor } from './profiles.js';
import { addExtras } from './extras.js';

const U = 100;            // PD units per metre
const ROOM_TILES = 2;     // satellite tiles per room side
const GROUND_STEP = 4;    // m, terrain mesh and floor tiles
const WALL_SEG = 8;       // m, longest wall piece
const TEX_N64 = 32;       // texels per satellite tile on the N64 texture
const TEX_PC = 128;       // pixels per satellite tile in the PC replacement
const STOREY = 3.5, BAY = 4; // m, facade texture repeat
const SUN = norm3([0.45, 0.8, -0.35]);

function norm3(v) { const l = Math.hypot(...v); return v.map((x) => x / l); }
const area2 = (r) => { let s = 0; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
function inRing(x, z, r) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, zi] = r[i], [xj, zj] = r[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
const segCross = (p, q, a, b) => {
  const d = (u, v, w) => (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0]);
  const d1 = d(a, b, p), d2 = d(a, b, q), d3 = d(p, q, a), d4 = d(p, q, b);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
};

/** Sutherland-Hodgman clip of a 3D polygon (x,z used) to an axis-aligned rectangle. */
function clipRect(poly, x0, z0, x1, z1) {
  const planes = [[0, x0, 1], [0, x1, -1], [2, z0, 1], [2, z1, -1]];
  let out = poly;
  for (const [ax, v, s] of planes) {
    const inp = out; out = [];
    for (let i = 0; i < inp.length; i++) {
      const a = inp[i], b = inp[(i + 1) % inp.length];
      const da = (a[ax] - v) * s, db = (b[ax] - v) * s;
      if (da >= 0) out.push(a);
      if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); out.push(a.map((c, k) => c + (b[k] - c) * t)); }
    }
    if (!out.length) break;
  }
  return out;
}

// Aerial photos put the shadows of buildings in deep navy; under the game's 16-bit colour and fog the streets
// read as water. Dark pixels are lifted and pulled toward neutral grey, bright ones are left alone.
function deshadow(px, o) {
  const r = px[o], g = px[o + 1], b = px[o + 2];
  const l = 0.3 * r + 0.59 * g + 0.11 * b;
  const k = Math.max(0, Math.min(1, (125 - l) / 85)); // 1 = deep shadow, 0 = lit
  if (!k) return;
  const lift = 1 + 0.6 * k, sat = 1 - 0.85 * k;
  for (let c = 0; c < 3; c++) px[o + c] = Math.max(0, Math.min(255, Math.round((l + (px[o + c] - l) * sat) * lift)));
}

export function sceneToLevel(scene, { log = console.log, debug = null, profile = profileFor('') } = {}) {
  const STYLES = { ...FACADES, ...PROP_STYLES, ...(profile.lit ? litStyles(profile.ambient) : {}) };
  const pieceHash = (a, b) => { let h = Math.imul(a ^ 0x2c1b3c6d, 0x297a2d39) ^ Math.imul(b + 77, 0x1b56c4e9); h ^= h >>> 15; return ((Math.imul(h, 0x2545f491) >>> 0) / 4294967296); };
  // repeatable placement: same area, same level
  let seed = 0x9e3779b9;
  const rand = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const W = scene.sizeMeters.w, H = scene.sizeMeters.h;
  const X0 = -W / 2, Z0 = -H / 2;
  const G = scene.ground;
  // ---------------- terrain heights (metres, relative to the lowest point)
  let hmin = Infinity; for (const v of G.heights) hmin = Math.min(hmin, v);
  const baseH = (x, z) => {
    const fx = Math.min(G.gw, Math.max(0, ((x - X0) / W) * G.gw)), fz = Math.min(G.gh, Math.max(0, ((z - Z0) / H) * G.gh));
    const i = Math.min(G.gw - 1, Math.floor(fx)), j = Math.min(G.gh - 1, Math.floor(fz)), tx = fx - i, tz = fz - j;
    const r = G.gw + 1, h = G.heights;
    const v = (h[j * r + i] * (1 - tx) + h[j * r + i + 1] * tx) * (1 - tz) + (h[(j + 1) * r + i] * (1 - tx) + h[(j + 1) * r + i + 1] * tx) * tz;
    return v - hmin;
  };
  // the ground's height; over deep water on a bridge it is the bridge deck (set once the bridges are known)
  let hAt = baseH;
  const yAt = (x, z) => Math.round(hAt(x, z) * U);
  // The height of the walkable ground mesh itself: flat GROUND_STEP triangles between the grid corners, split along
  // the (x0,z0)-(x1,z1) diagonal as the ground loop does. On a steep slope this differs from the smooth terrain by
  // more than a pad's lift, and a pad set from the smooth terrain ends up under the floor.
  const meshH = (x, z) => {
    const i = Math.max(0, Math.floor((x - X0) / GROUND_STEP)), j = Math.max(0, Math.floor((z - Z0) / GROUND_STEP));
    const x0 = X0 + i * GROUND_STEP, z0 = Z0 + j * GROUND_STEP;
    const x1 = Math.min(X0 + W, x0 + GROUND_STEP), z1 = Math.min(Z0 + H, z0 + GROUND_STEP);
    const u = Math.max(0, Math.min(1, (x - x0) / (x1 - x0 || 1))), v = Math.max(0, Math.min(1, (z - z0) / (z1 - z0 || 1)));
    const ha = yAt(x0, z0) / U, hb = yAt(x0, z1) / U, hc = yAt(x1, z1) / U, hd = yAt(x1, z0) / U;
    return v >= u ? ha + (hb - ha) * (v - u) + (hc - ha) * u // triangle a(x0,z0) b(x0,z1) c(x1,z1)
      : ha + (hd - ha) * (u - v) + (hc - ha) * v;              // triangle a c d(x1,z0)
  };
  const slopeAt = (x, z) => Math.max(...[[1, 0], [0, 1], [-1, 0], [0, -1]].map(([dx, dz]) => Math.abs(hAt(x + dx * 2, z + dz * 2) - hAt(x, z)) / 2));

  // ---------------- satellite tiles: size chosen so the textures fit the free texture numbers
  const budget = LAST_MOD_TEXTURE - FIRST_MOD_TEXTURE + 1 - Object.keys(STYLES).length - 2;
  let TM = 16; while (Math.ceil(W / TM) * Math.ceil(H / TM) > budget) TM *= 1.04;
  const NTX = Math.ceil(W / TM), NTZ = Math.ceil(H / TM);
  const RM = TM * ROOM_TILES, NRX = Math.ceil(W / RM), NRZ = Math.ceil(H / RM);
  const tileTex = (i, j) => FIRST_MOD_TEXTURE + j * NTX + i;
  const STYLE_TEX = Object.fromEntries(Object.keys(STYLES).map((k, i) => [k, FIRST_MOD_TEXTURE + NTX * NTZ + i]));
  log(`area ${W.toFixed(0)}x${H.toFixed(0)} m, ${NTX}x${NTZ} photo tiles of ${TM.toFixed(1)} m, ${NRX}x${NRZ} rooms of ${RM.toFixed(1)} m`);

  const img = G.image, samp = sampler(img);
  const textures = []; // { num, bin, png }
  const tileImage = (i, j, n, scaleTexels) => {
    // texel k centre sits at tile edge + k/(n-1) of the tile when drawn with s = (0.5 + u*(n-1)) texels:
    // neighbouring tiles share their edge texels and the seam disappears under bilinear filtering.
    const rgb = new Uint8Array(n * n * 3);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const fx = scaleTexels((x + 0.5) * TEX_N64 / n), fy = scaleTexels((y + 0.5) * TEX_N64 / n);
      const mx = X0 + (i + fx) * TM, mz = Z0 + (j + fy) * TM;
      samp(((mx - X0) / W) * img.width, ((mz - Z0) / H) * img.height, rgb, (y * n + x) * 3);
      deshadow(rgb, (y * n + x) * 3);
    }
    return rgb;
  };
  const toU = (s) => (s - 0.5) / (TEX_N64 - 1); // N64 texel coordinate -> fraction of the tile
  for (let j = 0; j < NTZ; j++) for (let i = 0; i < NTX; i++) {
    textures.push({ num: tileTex(i, j), bin: encodeRGBA16(tileImage(i, j, TEX_N64, toU), TEX_N64, TEX_N64), png: encodePngRGB(tileImage(i, j, TEX_PC, toU), TEX_PC, TEX_PC) });
  }
  for (const [k, num] of Object.entries(STYLE_TEX)) textures.push({ num, bin: encodeRGBA16(STYLES[k](32), 32, 32), png: encodePngRGB(STYLES[k](128), 128, 128) });
  const tileST = (x, z, i, j) => {
    const u = (x - (X0 + i * TM)) / TM, v = (z - (Z0 + j * TM)) / TM;
    return [Math.round((0.5 + u * (TEX_N64 - 1)) * 32), Math.round((0.5 + v * (TEX_N64 - 1)) * 32)];
  };

  // ---------------- rooms
  const roomOf = (x, z) => {
    const rx = Math.min(NRX - 1, Math.max(0, Math.floor((x - X0) / RM))), rz = Math.min(NRZ - 1, Math.max(0, Math.floor((z - Z0) / RM)));
    return 1 + rz * NRX + rx;
  };
  const rooms = [], tileRooms = [[]];
  for (let rz = 0; rz < NRZ; rz++) for (let rx = 0; rx < NRX; rx++) {
    const cx = X0 + (rx + 0.5) * RM, cz = Z0 + (rz + 0.5) * RM;
    rooms.push({ pos: [Math.round(cx * U), yAt(cx, cz), Math.round(cz * U)], blocks: new Map(), yMin: Infinity, yMax: -Infinity, rx, rz });
    tileRooms.push([]);
  }
  const R = (n) => rooms[n - 1];
  const block = (room, texture, clamp) => {
    if (!room.blocks.has(texture)) room.blocks.set(texture, { texture, clamp, tris: [] });
    return room.blocks.get(texture);
  };
  const V = (p, s, t, c) => ({ x: p[0], y: p[1], z: p[2], s, t, c });
  const addTri = (roomNum, texture, clamp, tri) => {
    const r = R(roomNum);
    for (const v of tri) { r.yMin = Math.min(r.yMin, v.y); r.yMax = Math.max(r.yMax, v.y); }
    block(r, texture, clamp).tris.push(tri);
  };
  const addTile = (roomNum, t) => tileRooms[roomNum].push(t);
  const shade = (n, base) => { const l = 0.62 + 0.38 * Math.max(0, n[0] * SUN[0] + n[1] * SUN[1] + n[2] * SUN[2]); return base.map((c) => Math.max(0, Math.min(255, Math.round(c * l)))); };
  const triNormal = (a, b, c) => { const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]; return norm3([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]); };

  // photo-textured horizontal-ish polygon (ground or roof), clipped to the photo tiles. poly: [[x,y,z] world units], wound to face up.
  const emitPhoto = (poly, colour, isFloorTile, floortype) => {
    const xs = poly.map((p) => p[0] / U), zs = poly.map((p) => p[2] / U);
    const i0 = Math.max(0, Math.floor((Math.min(...xs) - X0) / TM)), i1 = Math.min(NTX - 1, Math.floor((Math.max(...xs) - X0 - 1e-6) / TM));
    const j0 = Math.max(0, Math.floor((Math.min(...zs) - Z0) / TM)), j1 = Math.min(NTZ - 1, Math.floor((Math.max(...zs) - Z0 - 1e-6) / TM));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const tx0 = (X0 + i * TM) * U, tz0 = (Z0 + j * TM) * U;
      const cp = clipRect(poly, tx0, tz0, tx0 + TM * U, tz0 + TM * U);
      if (cp.length < 3) continue;
      const pts = cp.map((p) => p.map(Math.round));
      const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cz = pts.reduce((s, p) => s + p[2], 0) / pts.length;
      const rn = roomOf(cx / U, cz / U);
      for (let k = 1; k + 1 < pts.length; k++) {
        const tri = [pts[0], pts[k], pts[k + 1]];
        const n = triNormal(...tri);
        if (n.some(Number.isNaN)) continue;
        const col = shade(n, colour);
        addTri(rn, tileTex(i, j), true, tri.map((p) => V(p, ...tileST(p[0] / U, p[2] / U, i, j), col)));
        if (isFloorTile) addTile(rn, { verts: tri, flags: TILE_FLOOR, floortype });
      }
    }
  };

  // a polygon ordered so (b-a)x(c-a) points along n: the side it is seen from (and, for a wall tile, faces)
  const facing = (pts, n) => { const c = triNormal(pts[0], pts[1], pts[2]); return c[0] * n[0] + c[1] * n[1] + c[2] * n[2] >= 0 ? pts : [...pts].reverse(); };
  // A polygon (world units, already facing the right way) with one of the repeating surface textures. uv(p) gives
  // the texture position in repeats; each triangle is shifted by whole repeats so s and t stay inside 16 bits.
  const emitSurface = (pts, texture, colour, uv, { tile = null, room = null } = {}) => {
    const rn = room ?? roomOf(pts.reduce((s, p) => s + p[0], 0) / pts.length / U, pts.reduce((s, p) => s + p[2], 0) / pts.length / U);
    for (let k = 1; k + 1 < pts.length; k++) {
      const tri = [pts[0], pts[k], pts[k + 1]].map((p) => p.map(Math.round));
      const n = triNormal(...tri);
      if (n.some(Number.isNaN)) continue;
      const st = tri.map(uv);
      const os = Math.floor(Math.min(...st.map((q) => q[0]))), ot = Math.floor(Math.min(...st.map((q) => q[1])));
      const col = shade(n, colour);
      addTri(rn, STYLE_TEX[texture], false, tri.map((p, i) => V(p, Math.round((st[i][0] - os) * 1024), Math.round((st[i][1] - ot) * 1024), col)));
      if (tile) addTile(rn, { verts: tri, ...tile });
    }
  };
  const segDist = (x, z, p, q) => {
    const dx = q[0] - p[0], dz = q[1] - p[1], l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (z - p[1]) * dz) / l2));
    return Math.hypot(x - p[0] - t * dx, z - p[1] - t * dz);
  };
  const bboxOf = (pts, m = 0) => [Math.min(...pts.map((p) => p[0])) - m, Math.min(...pts.map((p) => p[1])) - m, Math.max(...pts.map((p) => p[0])) + m, Math.max(...pts.map((p) => p[1])) + m];
  const inBB = (bb, x, z) => x >= bb[0] && x <= bb[2] && z >= bb[1] && z <= bb[3];

  // ---------------- water. Deep water (rivers, canals, harbours, ponds over 300 m2, waterways 3 m wide or more) sits
  // 1.2 m below a stone edge with a parapet; shallow water (small ponds, streams) is walked through, splashing.
  // Bridges (OSM roads tagged bridge) stay dry land at street level.
  const DEEP_KINDS = new Set(['river', 'canal', 'riverbank', 'dock', 'basin', 'harbour', 'reservoir']);
  const waters = [], bridges = [];
  for (const w of scene.water || []) {
    if (!w.outline || w.outline.length < 3) continue;
    const deep = Math.abs(area2(w.outline)) > 300 || DEEP_KINDS.has(w.kind);
    waters.push({ outer: w.outline, holes: w.holes || [], deep, bb: bboxOf(w.outline) });
  }
  for (const w of scene.waterways || []) for (let k = 0; k + 1 < (w.points || []).length; k++) {
    const p = w.points[k], q = w.points[k + 1], hw = Math.max(0.6, w.width / 2);
    waters.push({ p, q, hw, deep: w.width >= 3, bb: bboxOf([p, q], hw) });
  }
  /** Water under (x, z) ignoring bridges: 'deep', 'shallow' or null. */
  const rawWater = (x, z) => {
    let found = null;
    for (const w of waters) {
      if (!inBB(w.bb, x, z)) continue;
      const inside = w.outer ? inRing(x, z, w.outer) && !w.holes.some((h) => inRing(x, z, h)) : segDist(x, z, w.p, w.q) < w.hw;
      if (!inside) continue;
      if (w.deep) return 'deep';
      found = 'shallow';
    }
    return found;
  };
  // Every road over deep water is a bridge: the map data often drops the tag, and streets never run through canals
  for (const r of scene.roads || []) for (let k = 0; k + 1 < (r.points || []).length; k++) {
    const p = r.points[k], q = r.points[k + 1], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    let wet = !!r.bridge;
    for (let t = 0; !wet && t <= len; t += 2) wet = rawWater(p[0] + (q[0] - p[0]) * t / (len || 1), p[1] + (q[1] - p[1]) * t / (len || 1)) === 'deep';
    if (!wet) continue;
    const hw = Math.max(2, r.width / 2 + 0.75);
    // deck at the higher bank: the ground 3 m beyond either end
    const ux = (q[0] - p[0]) / (len || 1), uz = (q[1] - p[1]) / (len || 1);
    const deck = Math.max(baseH(p[0] - ux * 3, p[1] - uz * 3), baseH(q[0] + ux * 3, q[1] + uz * 3), baseH(p[0], p[1]), baseH(q[0], q[1]));
    bridges.push({ p, q, hw, deck, bb: bboxOf([p, q], hw) });
  }
  const bridgeAt = (x, z) => bridges.find((b) => inBB(b.bb, x, z) && segDist(x, z, b.p, b.q) < b.hw);
  hAt = (x, z) => { const b = bridges.length ? bridgeAt(x, z) : null; return b && rawWater(x, z) === 'deep' ? b.deck : baseH(x, z); };
  /** 'deep', 'shallow' or null (dry land) at (x, z) metres. */
  const waterAt = (x, z) => {
    if (!waters.length) return null;
    if (bridges.length && bridgeAt(x, z)) return null;
    let found = null;
    for (const w of waters) {
      if (!inBB(w.bb, x, z)) continue;
      const inside = w.outer ? inRing(x, z, w.outer) && !w.holes.some((h) => inRing(x, z, h)) : segDist(x, z, w.p, w.q) < w.hw;
      if (!inside) continue;
      if (w.deep) return 'deep';
      found = 'shallow';
    }
    return found;
  };
  const WATER_DROP = 1.2; // m, deep water below its bank
  if (waters.length) log(`water: ${waters.filter((w) => w.deep).length} deep and ${waters.filter((w) => !w.deep).length} shallow pieces, ${bridges.length} bridge segments`);

  // ---------------- buildings
  const blds = [];
  for (const b of scene.buildings || []) {
    if (!b.outline || b.outline.length < 3) continue;
    let outer = b.outline.map((p) => [p[0], p[1]]);
    if (Math.abs(area2(outer)) < 6) continue;
    if (area2(outer) < 0) outer.reverse();
    const holes = (b.holes || []).map((h) => { const r = h.map((p) => [p[0], p[1]]); if (area2(r) > 0) r.reverse(); return r; }).filter((r) => Math.abs(area2(r)) > 3);
    let gmin = Infinity, gmax = -Infinity;
    for (const r of [outer, ...holes]) for (const [x, z] of r) { const h = hAt(x, z); gmin = Math.min(gmin, h); gmax = Math.max(gmax, h); }
    const hM = Math.min(250, Math.max(3, b.height || 9));
    const top = Math.max(gmax + 2.5, gmin + hM);
    // Raised buildings stand clear of the ground: walkways, skybridges, canopies, the upper parts of towers.
    // Either the map gives a min_height, or the building is narrow (under 12 m on average, 25 m long or more) and a
    // road crosses it: roads never run through a building, so it must span over the road (5.5 m clearance).
    let raise = (b.minHeight || 0) >= 2.5 ? b.minHeight : 0;
    if (!raise) {
      let per = 0; for (let i = 0; i < outer.length; i++) { const p = outer[i], q = outer[(i + 1) % outer.length]; per += Math.hypot(q[0] - p[0], q[1] - p[1]); }
      const area = Math.abs(area2(outer)), width = (2 * area) / per, length = per / 2;
      if (width < 12 && length >= 25 && top - gmin >= 8 && (scene.roads || []).some((r) => !r.tunnel && (r.layer || 0) <= 0 && r.points.some((p, k) =>
        k + 1 < r.points.length && outer.some((a, e) => segCross(p, r.points[k + 1], a, outer[(e + 1) % outer.length]))))) raise = 5.5;
    }
    if (raise && top - (gmin + raise) < 2) raise = 0;
    const uh = gmin + raise; // underside, if raised
    // (walls reach 1.5 m below the ground so a house on a canal meets the water below its bank)
    blds.push({ id: b.id ?? blds.length, height: hM, gmin, gmax, outer, holes, raised: raise > 0, uh, bottom: raise ? uh : gmin - 1.5, top, wall: b.wallColor || [190, 180, 165], x0: Math.min(...outer.map((p) => p[0])), x1: Math.max(...outer.map((p) => p[0])), z0: Math.min(...outer.map((p) => p[1])), z1: Math.max(...outer.map((p) => p[1])) });
  }
  const covers = (o, x, z) => x >= o.x0 && x <= o.x1 && z >= o.z0 && z <= o.z1 && inRing(x, z, o.outer) && !o.holes.some((h) => inRing(x, z, h));
  log(`raised buildings (open underneath): ${blds.filter((b) => b.raised).length}`);

  // ---------------- passages: a road that enters a solid building and comes out again runs through a passage
  // (an arcade, an archway, a terminal concourse): openings in the walls, tunnel walls, a ceiling, a stone floor.
  // Openings are kept per wall edge as fractions of the edge ("ring:edge" -> [{ f0, f1, top }]); doorways use the same.
  const VEHICLE = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'service', 'living_street', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'track']);
  const segHit = (p, q, a, c) => { // where p-q crosses a-c: [t along p-q, u along a-c] or null
    const rx = q[0] - p[0], rz = q[1] - p[1], sx = c[0] - a[0], sz = c[1] - a[1], den = rx * sz - rz * sx;
    if (Math.abs(den) < 1e-9) return null;
    const t = ((a[0] - p[0]) * sz - (a[1] - p[1]) * sx) / den, u = ((a[0] - p[0]) * rz - (a[1] - p[1]) * rx) / den;
    return t > 0 && t < 1 && u > 0 && u < 1 ? [t, u] : null;
  };
  const addGap = (b, key, f0, f1, top) => { if (!b.gaps) b.gaps = new Map(); if (!b.gaps.has(key)) b.gaps.set(key, []); b.gaps.get(key).push({ f0: Math.max(0, f0), f1: Math.min(1, f1), top }); };
  const passages = [];
  for (const b of blds) {
    if (b.raised) continue;
    const rings = [b.outer, ...b.holes];
    for (const r of scene.roads || []) {
      if (r.tunnel || (r.layer || 0) > 0 || r.points.length < 2) continue;
      // every crossing of the building's outline along the road, in order
      const hits = [];
      let along = 0;
      for (let k = 0; k + 1 < r.points.length; k++) {
        const p = r.points[k], q = r.points[k + 1], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
        rings.forEach((ring, ri) => ring.forEach((a, e) => {
          const c = ring[(e + 1) % ring.length], h = segHit(p, q, a, c);
          if (h) hits.push({ s: along + h[0] * len, x: p[0] + (q[0] - p[0]) * h[0], z: p[1] + (q[1] - p[1]) * h[0], ri, e, u: h[1], edge: [a, c], dir: [(q[0] - p[0]) / len, (q[1] - p[1]) / len] });
        }));
        along += len;
      }
      hits.sort((u, v) => u.s - v.s);
      for (let i = 0; i + 1 < hits.length; i++) {
        const A = hits[i], B = hits[i + 1];
        if (!covers(b, (A.x + B.x) / 2, (A.z + B.z) / 2) || Math.hypot(B.x - A.x, B.z - A.z) < 1) continue; // that stretch is outside
        const hw = Math.max(1.2, Math.min(4, (r.width || 3) / 2));
        const floor = Math.max(hAt(A.x, A.z), hAt(B.x, B.z));
        const h = Math.min(VEHICLE.has(r.kind) ? 5 : 3.2, b.top - floor - 1);
        if (h < 2.4) continue;
        const top = floor + h;
        // Each side of the tunnel runs exactly between the two points where it meets the building's outline, and
        // the wall openings are cut between those same points, so wall, opening and tunnel meet without a gap.
        const len = Math.hypot(B.x - A.x, B.z - A.z), ux = (B.x - A.x) / len, uz = (B.z - A.z) / len, nx = -uz, nz = ux;
        const sides = [];
        for (const s of [-1, 1]) {
          const ox = nx * hw * s, oz = nz * hw * s, ext = 8, L = len + 2 * ext;
          const p = [A.x + ox - ux * ext, A.z + oz - uz * ext], q = [B.x + ox + ux * ext, B.z + oz + uz * ext];
          const xs = [];
          rings.forEach((ring, ri) => ring.forEach((a, e) => { const hh = segHit(p, q, a, ring[(e + 1) % ring.length]); if (hh) xs.push({ t: hh[0] * L - ext, ri, e, u: hh[1] }); }));
          if (!xs.length) break;
          const start = xs.reduce((m, x) => (Math.abs(x.t) < Math.abs(m.t) ? x : m));
          const end = xs.reduce((m, x) => (Math.abs(x.t - len) < Math.abs(m.t - len) ? x : m));
          if (end.t - start.t < 0.5 || Math.abs(start.t) > 6 || Math.abs(end.t - len) > 6) break;
          sides.push({ s, start, end, P0: [A.x + ox + ux * start.t, A.z + oz + uz * start.t], P1: [A.x + ox + ux * end.t, A.z + oz + uz * end.t] });
        }
        if (sides.length !== 2) {
          // An awkward angle (the side lines meet the outline far from the road's own crossings): straight sides from
          // the crossings and openings sized from the angle, as before. It may leave a sliver at a corner, but the
          // passage is kept.
          sides.length = 0;
          for (const s of [-1, 1]) sides.push({ s, P0: [A.x + nx * hw * s, A.z + nz * hw * s], P1: [B.x + nx * hw * s, B.z + nz * hw * s] });
          for (const end of [A, B]) {
            const [a, c] = end.edge, el = Math.hypot(c[0] - a[0], c[1] - a[1]);
            const sin = Math.abs(((c[0] - a[0]) * end.dir[1] - (c[1] - a[1]) * end.dir[0]) / el) || 1;
            const half = Math.min(el * 0.45, hw / Math.max(0.35, sin)) / el;
            addGap(b, `${end.ri}:${end.e}`, end.u - half, end.u + half, top);
          }
          passages.push({ b, A: [A.x, A.z], B: [B.x, B.z], hw, top, floor, sides, bb: bboxOf([[A.x, A.z], [B.x, B.z]], hw + 2) });
          continue;
        }
        // (a 2 cm margin either side, as a fraction of each wall edge: the edges can be 100 m long)
        const eps = (hh) => { const ring = rings[hh.ri], a = ring[hh.e], c = ring[(hh.e + 1) % ring.length]; return 0.02 / (Math.hypot(c[0] - a[0], c[1] - a[1]) || 1); };
        for (const [mid, key] of [[A, 'start'], [B, 'end']]) {
          const h1 = sides[0][key], h2 = sides[1][key];
          if (h1.ri === h2.ri && h1.e === h2.e) addGap(b, `${h1.ri}:${h1.e}`, Math.min(h1.u, h2.u) - eps(h1), Math.max(h1.u, h2.u) + eps(h1), top);
          else for (const hh of [h1, h2]) { // the sides meet different walls (a corner): open each wall from the side to the corner
            const tail = hh.ri === mid.ri && hh.e === mid.e ? [Math.min(hh.u, mid.u), Math.max(hh.u, mid.u)] : hh.u < 0.5 ? [0, hh.u] : [hh.u, 1];
            addGap(b, `${hh.ri}:${hh.e}`, tail[0] - eps(hh), tail[1] + eps(hh), top);
            addGap(b, `${mid.ri}:${mid.e}`, mid.u - 0.02, mid.u + 0.02, top);
          }
        }
        passages.push({ b, A: [A.x, A.z], B: [B.x, B.z], hw, top, floor, sides, bb: bboxOf([[A.x, A.z], [B.x, B.z]], hw + 2) });
      }
    }
  }
  const inPassage = (x, z, m = 0) => passages.some((p) => inBB(p.bb, x, z) && segDist(x, z, p.A, p.B) < p.hw - m);
  log(`passages through buildings: ${passages.length}`);
  // How high up a wall piece A-B of building b is hidden (metres; -Infinity = not at all). Sampled at three points:
  //  - a neighbour against it (the point just outside is in another building): hidden up to that building's roof;
  //  - a building part on the same line (inside both, outside both): the taller one's wall is drawn, ties by order.
  const hiddenUpTo = (A, B, out, b) => {
    let h = Infinity;
    for (const f of [0.2, 0.5, 0.8]) {
      const px = A[0] + (B[0] - A[0]) * f, pz = A[1] + (B[1] - A[1]) * f;
      const ox = px + out[0] * 0.3, oz = pz + out[2] * 0.3, ix = px - out[0] * 0.3, iz = pz - out[2] * 0.3;
      let here = -Infinity;
      for (const o of blds) {
        if (o === b || o.raised) continue; // (a raised building hides nothing below it)
        if (covers(o, ox, oz)) here = Math.max(here, o.top);
        else if (covers(o, ix, iz) && (o.top > b.top + 0.01 || (Math.abs(o.top - b.top) <= 0.01 && blds.indexOf(o) > blds.indexOf(b)))) here = Math.max(here, o.top);
      }
      h = Math.min(h, here);
      if (h === -Infinity) break;
    }
    return h;
  };
  const insideBuilding = (x, z, pad = 0) => !inPassage(x, z, 0.3) && blds.some((b) => !b.raised && x >= b.x0 - pad && x <= b.x1 + pad && z >= b.z0 - pad && z <= b.z1 + pad && inRing(x, z, b.outer) && !b.holes.some((h) => inRing(x, z, h)));
  // columns under raised buildings (filled in after the buildings are drawn): [{ x, z, r }]
  const columns = [];
  const inColumn = (x, z, m = 0) => columns.some((c) => Math.abs(x - c.x) < c.r + m && Math.abs(z - c.z) < c.r + m);
  // what extras.js stands on the ground, by 8 m cell
  const solidCell = new Map();
  const putSolid = (s) => { for (let i = Math.floor(s.bb[0] / 8) - 1; i <= Math.floor(s.bb[2] / 8) + 1; i++) for (let j = Math.floor(s.bb[1] / 8) - 1; j <= Math.floor(s.bb[3] / 8) + 1; j++) { const k = i + ',' + j; if (!solidCell.has(k)) solidCell.set(k, []); solidCell.get(k).push(s); } };
  const inSolid = (x, z, m) => (solidCell.get(Math.floor(x / 8) + ',' + Math.floor(z / 8)) || []).some((s) => x > s.bb[0] - m && x < s.bb[2] + m && z > s.bb[1] - m && z < s.bb[3] + m &&
    (inRing(x, z, s.poly) || s.poly.some((p, i) => segDist(x, z, p, s.poly[(i + 1) % s.poly.length]) < m)));
  const blocked = (x, z, pad = 0) => insideBuilding(x, z, pad) || waterAt(x, z) === 'deep' || (columns.length > 0 && inColumn(x, z, 0.4)) || inSolid(x, z, 0.4);
  // roads, for keeping columns off them
  const roadSegs = [];
  for (const r of scene.roads || []) for (let k = 0; k + 1 < (r.points || []).length; k++) {
    const p = r.points[k], q = r.points[k + 1], hw = (r.width || 3) / 2;
    roadSegs.push({ p, q, hw, bb: bboxOf([p, q], hw + 2) });
  }
  const nearRoadAt = (x, z, m) => roadSegs.some((s) => inBB(s.bb, x, z) && segDist(x, z, s.p, s.q) < s.hw + m);

  // ---------------- enterable buildings: an open ground floor (floor, ceiling, plastered walls) with a doorway or two
  // onto the street. Only flat, medium-sized, free-standing footprints, so the floor meets the street outside.
  const ENTER_MAX = 24, DOOR_W = 1.6, DOOR_H = 2.4, CEIL = 3.2;
  const openAt = (x, z) => x > X0 + 2 && x < X0 + W - 2 && z > Z0 + 2 && z < Z0 + H - 2 && !blds.some((o) => !o.raised && covers(o, x, z)) && waterAt(x, z) !== 'deep';
  const segsOf = (p, q) => Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / WALL_SEG));
  const enterCands = [];
  for (const b of blds) {
    const area = Math.abs(area2(b.outer));
    if (b.raised || b.gaps || area < 50 || area > 900 || b.holes.length || b.gmax - b.gmin > 0.25 || b.top - b.gmax < CEIL + 0.4) continue;
    if (Math.min(b.x1 - b.x0, b.z1 - b.z0) < 5 || b.outer.length > 28) continue;
    const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
    // not part of a block of joined buildings: no other building covers a point just inside its corners
    if (blds.some((o) => o !== b && o.x0 < b.x1 && o.x1 > b.x0 && o.z0 < b.z1 && o.z1 > b.z0 &&
      b.outer.some(([x, z]) => covers(o, x + (cx - x) * 0.08, z + (cz - z) * 0.08)))) continue;
    const doors = [];
    b.outer.forEach((p, e) => {
      const q = b.outer[(e + 1) % b.outer.length], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < 0.05) return;
      const out = [(q[1] - p[1]) / len, -(q[0] - p[0]) / len], nseg = segsOf(p, q), segLen = len / nseg;
      if (segLen < DOOR_W + 1) return;
      for (let k = 0; k < nseg; k++) {
        const f = (k + 0.5) / nseg, mx = p[0] + (q[0] - p[0]) * f, mz = p[1] + (q[1] - p[1]) * f;
        const ux = (q[0] - p[0]) / len, uz = (q[1] - p[1]) / len;
        const clearOut = [-0.6, 0, 0.6].every((s) => openAt(mx + out[0] * 1.8 + ux * s, mz + out[1] * 1.8 + uz * s));
        if (!clearOut || !covers(b, mx - out[0] * 1.6, mz - out[1] * 1.6)) continue;
        doors.push({ e, k, len, segLen, mid: [mx, mz], out });
      }
    });
    if (!doors.length) continue;
    doors.sort((a, c) => c.len - a.len);
    const d1 = doors[0];
    const d2 = doors.filter((d) => Math.hypot(d.mid[0] - d1.mid[0], d.mid[1] - d1.mid[1]) > 6)
      .sort((a, c) => Math.hypot(c.mid[0] - d1.mid[0], c.mid[1] - d1.mid[1]) - Math.hypot(a.mid[0] - d1.mid[0], a.mid[1] - d1.mid[1]))[0];
    b.doorPlan = [d1, d2].filter(Boolean);
    enterCands.push(b);
  }
  // spread over the map: farthest-point order from the centre
  const entered = [];
  while (entered.length < ENTER_MAX && entered.length < enterCands.length) {
    let best = null, bd = -Infinity;
    for (const c of enterCands) {
      if (entered.includes(c)) continue;
      const cx = (c.x0 + c.x1) / 2, cz = (c.z0 + c.z1) / 2;
      const d = entered.length ? Math.min(...entered.map((o) => ((o.x0 + o.x1) / 2 - cx) ** 2 + ((o.z0 + o.z1) / 2 - cz) ** 2)) : -(cx * cx + cz * cz);
      if (d > bd) { bd = d; best = c; }
    }
    entered.push(best);
  }
  for (const b of entered) {
    const fy = b.gmax + 0.03;
    b.enter = { fy, ceil: fy + CEIL, doors: b.doorPlan.map((d) => ({ ...d, t0: 0.5 - DOOR_W / 2 / d.segLen, t1: 0.5 + DOOR_W / 2 / d.segLen, h: fy + DOOR_H })) };
    for (const d of b.enter.doors) { const ns = segsOf(b.outer[d.e], b.outer[(d.e + 1) % b.outer.length]); addGap(b, '0:' + d.e, (d.k + d.t0) / ns, (d.k + d.t1) / ns, d.h); }
  }
  log(`enterable buildings: ${entered.length} of ${enterCands.length} suitable`);

  const roomsNear = (xa, za, xb, zb, m) => {
    const set = new Set();
    for (const [x, z] of [[Math.min(xa, xb) - m, Math.min(za, zb) - m], [Math.max(xa, xb) + m, Math.max(za, zb) + m], [Math.min(xa, xb) - m, Math.max(za, zb) + m], [Math.max(xa, xb) + m, Math.min(za, zb) - m]]) set.add(roomOf(x, z));
    return [...set];
  };
  let wallTiles = 0;
  const PIECE = 8; // storeys per vertical wall piece (keeps t inside the vertex's signed 16 bits)
  const styleCount = {};
  for (const b of blds) {
    const yb = Math.round(b.bottom * U), yt = Math.round(b.top * U);
    const style = styleFor(b, b.id), bi = blds.indexOf(b);
    styleCount[style] = (styleCount[style] || 0) + 1;
    const tint = TINTED[style] ? b.wall.map((c) => Math.min(255, Math.round(c * 1.12 + 10))) : [236, 236, 236];
    // On a slope the facade starts above the high side, on a stone plinth, so no window is cut off by the ground.
    const fb = b.raised ? b.uh : b.gmax - b.gmin > 0.6 ? b.gmax + 0.15 : b.gmin;
    const shopTop = !b.raised && b.top - fb > 7 && style !== 'glass' ? fb + 4.2 : null; // shop windows on the street side
    // horizontal bands of the wall: [y0, y1 (m), texture, y the storey grid starts from]
    const STEP = profile.lit ? (blds.length > 200 ? 4 : 2) : PIECE, litAt = (k, w, st) => (profile.lit && pieceHash(bi * 977 + k, w) < (st === 'shop' ? 0.85 : profile.lit) ? st + 'Lit' : st);
    const bands = (withShop, w) => {
      const out = [];
      let y0 = b.bottom;
      if (fb > b.gmin) { out.push([y0, fb, 'plinth', fb - PIECE * STOREY]); y0 = fb; }
      if (withShop && shopTop) { out.push([y0, shopTop, litAt(999, w >> 1, 'shop'), shopTop - PIECE * STOREY]); y0 = shopTop; }
      const base = withShop && shopTop ? shopTop : fb;
      for (let k = 0; y0 < b.top - 0.01; k++) {
        const pieceBase = base + k * STEP * STOREY;
        const y1 = Math.min(b.top, pieceBase + STEP * STOREY);
        if (y1 > y0 + 0.01) out.push([y0, y1, litAt(k, w, style), pieceBase]);
        y0 = y1;
      }
      return out;
    };
    for (const ring of [b.outer, ...b.holes]) {
      const isOuter = ring === b.outer, ri = isOuter ? 0 : 1 + b.holes.indexOf(ring);
      let along = 0;
      for (let e = 0; e < ring.length; e++) {
        const p = ring[e], q = ring[(e + 1) % ring.length];
        const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (len < 0.05) continue;
        const out = [(q[1] - p[1]) / len, 0, -(q[0] - p[0]) / len]; // outward (into the street or the courtyard)
        const nseg = Math.max(1, Math.ceil(len / WALL_SEG));
        for (let k = 0; k < nseg; k++) {
          const ta = k / nseg, tb = (k + 1) / nseg;
          const A = [p[0] + (q[0] - p[0]) * ta, p[1] + (q[1] - p[1]) * ta], B = [p[0] + (q[0] - p[0]) * tb, p[1] + (q[1] - p[1]) * tb];
          const sA0 = ((along + len * ta) % (BAY * 16)) / BAY * 32 * 32, sB0 = sA0 + (len / nseg) / BAY * 32 * 32;
          const rn = roomOf((A[0] + B[0]) / 2, (A[1] + B[1]) / 2);
          const hidden = hiddenUpTo(A, B, out, b);
          // Openings (doorways, passages) split the piece: wall | opening (only the wall above it) | wall ...
          // parts: [f0, f1 (fractions of this piece), opening top in metres or null]
          const parts = [];
          let f = 0;
          for (const g of (b.gaps?.get(`${ri}:${e}`) || []).map((g) => ({ g0: (g.f0 - ta) / (tb - ta), g1: (g.f1 - ta) / (tb - ta), top: g.top }))
            .filter((g) => g.g1 > 0 && g.g0 < 1).sort((u, v) => u.g0 - v.g0)) {
            const g0 = Math.max(f, g.g0), g1 = Math.min(1, g.g1);
            if (g0 > f + 1e-4) parts.push([f, g0, null]);
            if (g1 > g0 + 1e-4) parts.push([g0, g1, g.top]);
            f = Math.max(f, g1);
          }
          if (f < 1 - 1e-4) parts.push([f, 1, null]);
          for (const [f0, f1, gapTop] of parts) {
            const PA = [A[0] + (B[0] - A[0]) * f0, A[1] + (B[1] - A[1]) * f0], PB = [A[0] + (B[0] - A[0]) * f1, A[1] + (B[1] - A[1]) * f1];
            const sA = sA0 + (sB0 - sA0) * f0, sB = sA0 + (sB0 - sA0) * f1;
            const xA = Math.round(PA[0] * U), zA = Math.round(PA[1] * U), xB = Math.round(PB[0] * U), zB = Math.round(PB[1] * U);
            for (const [band0, y1, st, gridBase] of bands(isOuter && hidden === -Infinity, e * 64 + k)) {
              const y0 = Math.max(band0, hidden + 0.05, gapTop ?? -Infinity);
              if (y1 <= y0 + 0.05) continue;
              // t = 0 at the top of a storey; storey lines sit at gridBase + n*STOREY
              const tAt = (y) => Math.round(((gridBase + PIECE * STOREY - y) / STOREY) * 32 * 32);
              const Y0 = Math.round(y0 * U), Y1 = Math.round(y1 * U);
              const col = shade(out, st.startsWith('shop') || st === 'plinth' ? [236, 236, 236] : tint);
              // order (B,lo) (A,lo) (A,hi) (B,hi): (b-a)x(c-a) points outward = the visible side
              const vB0 = V([xB, Y0, zB], Math.round(sB), tAt(y0), col), vA0 = V([xA, Y0, zA], Math.round(sA), tAt(y0), col);
              const vA1 = V([xA, Y1, zA], Math.round(sA), tAt(y1), col), vB1 = V([xB, Y1, zB], Math.round(sB), tAt(y1), col);
              addTri(rn, STYLE_TEX[st], false, [vB0, vA0, vA1]);
              addTri(rn, STYLE_TEX[st], false, [vB0, vA1, vB1]);
            }
            // collision: the whole height, or above the opening only
            const ylo = gapTop !== null ? Math.round(gapTop * U) : yb;
            const pB0 = [xB, ylo, zB], pA0 = [xA, ylo, zA], pA1 = [xA, yt - 15, zA], pB1 = [xB, yt - 15, zB];
            for (const tr of roomsNear(PA[0], PA[1], PB[0], PB[1], 2)) { addTile(tr, { verts: [pB0, pA0, pA1, pB1], flags: TILE_WALL, floortype: 0 }); wallTiles++; }
            // inside an enterable building: the same wall seen from the room, floor to ceiling
            if (b.enter && isOuter) {
              const { fy, ceil } = b.enter, lo = gapTop ?? fy;
              if (ceil > lo + 0.05) {
                const inward = [-out[0], 0, -out[2]];
                const quad = facing([[xA, Math.round(lo * U), zA], [xB, Math.round(lo * U), zB], [xB, Math.round(ceil * U), zB], [xA, Math.round(ceil * U), zA]], inward);
                emitSurface(quad, 'plaster', [214, 210, 200], (pt) => [(pt[0] === xA && pt[2] === zA ? sA : sB) / 1024, (ceil * U - pt[1]) / ((ceil - fy) * U)], { room: rn });
              }
            }
          }
        }
        along += len;
      }
    }
    // flat roof with the photo on it
    let tri;
    try { tri = triangulate(b.outer, b.holes); } catch { tri = null; }
    if (!tri) continue;
    for (const [a, c, d] of tri.tris) {
      const P = [tri.pts[a], tri.pts[c], tri.pts[d]];
      const poly = P.map(([x, z]) => [Math.round(x * U), yt, Math.round(z * U)]).reverse(); // positive area -> faces up when reversed
      emitPhoto(poly, [232, 232, 232], true, FLOORTYPE.stone);
      if (b.raised) { // the underside, seen from below
        const under = P.map(([x, z]) => [Math.round(x * U), Math.round(b.uh * U), Math.round(z * U)]);
        emitSurface(facing(under, [0, -1, 0]), 'plinth', [170, 170, 170], (p) => [p[0] / U / 3.5, p[2] / U / 3.5]);
      }
      if (b.enter) {
        const { fy, ceil } = b.enter;
        const at = (y) => P.map(([x, z]) => [Math.round(x * U), Math.round(y * U), Math.round(z * U)]);
        emitSurface(facing(at(fy), [0, 1, 0]), 'floor', [205, 200, 190], (p) => [p[0] / U / 3, p[2] / U / 3], { tile: { flags: TILE_FLOOR, floortype: FLOORTYPE.stone } });
        emitSurface(facing(at(ceil), [0, -1, 0]), 'ceiling', [225, 225, 220], (p) => [p[0] / U / 4, p[2] / U / 4]);
      }
    }
  }

  log('facades: ' + Object.entries(styleCount).map(([k, v]) => k + ' ' + v).join(', '));

  // columns under raised buildings: square stone pillars just inside the footprint, about every 10 m along its edges,
  // wherever they stand on open ground (not on a road, in a passage, in deep water or on another building)
  const COL = 0.45; // half width, m
  for (const b of blds) {
    // (only under walkways and canopies: a tower top or a cantilever 12 m or more up is carried by the building)
    if (!b.raised || b.uh - b.gmin > 12) continue;
    const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, mine = [];
    b.outer.forEach((p, e) => {
      const q = b.outer[(e + 1) % b.outer.length], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < 0.5) return;
      const inx = -(q[1] - p[1]) / len, inz = (q[0] - p[0]) / len; // inward (the outline runs counter-clockwise)
      const n = Math.max(1, Math.round(len / 10));
      for (let k = 0; k <= n; k++) {
        const f = 0.06 + (0.88 * k) / n;
        let x = p[0] + (q[0] - p[0]) * f + inx * (COL + 0.35), z = p[1] + (q[1] - p[1]) * f + inz * (COL + 0.35);
        if (!covers(b, x, z)) { x = p[0] + (q[0] - p[0]) * f + (cx - x) * 0.05; z = p[1] + (q[1] - p[1]) * f + (cz - z) * 0.05; if (!covers(b, x, z)) continue; }
        if (mine.some((c) => Math.hypot(c.x - x, c.z - z) < 4) || mine.length >= 40) continue;
        if (nearRoadAt(x, z, 1) || inPassage(x, z, -1) || waterAt(x, z) === 'deep' || blds.some((o) => o !== b && !o.raised && covers(o, x, z))) continue;
        if (b.uh - hAt(x, z) < 2.2) continue;
        mine.push({ x, z, r: COL });
      }
    });
    for (const c of mine) {
      columns.push(c);
      const g = Math.round((hAt(c.x, c.z) - 0.3) * U), t = Math.round(b.uh * U) + 5;
      const X0c = Math.round((c.x - c.r) * U), X1c = Math.round((c.x + c.r) * U), Z0c = Math.round((c.z - c.r) * U), Z1c = Math.round((c.z + c.r) * U);
      for (const [A, B, n] of [[[X0c, Z0c], [X1c, Z0c], [0, 0, -1]], [[X1c, Z0c], [X1c, Z1c], [1, 0, 0]], [[X1c, Z1c], [X0c, Z1c], [0, 0, 1]], [[X0c, Z1c], [X0c, Z0c], [-1, 0, 0]]]) {
        const quad = facing([[A[0], g, A[1]], [B[0], g, B[1]], [B[0], t, B[1]], [A[0], t, A[1]]], n);
        emitSurface(quad, 'plinth', [210, 210, 210], (pt) => [(pt[0] + pt[2]) / U / 3.5, -pt[1] / U / 3.5]);
        for (const tr of roomsNear(c.x - 1, c.z - 1, c.x + 1, c.z + 1, 1)) addTile(tr, { verts: quad, flags: TILE_WALL, floortype: 0 });
      }
    }
  }
  if (blds.some((b) => b.raised)) log(`columns under raised buildings: ${columns.length}`);

  // passage tunnels: stone side walls (with collision) and a ceiling, in pieces of at most WALL_SEG
  for (const ps of passages) {
    const [ax, az] = ps.A, [bx, bz] = ps.B, len = Math.hypot(bx - ax, bz - az);
    const ux = (bx - ax) / len, uz = (bz - az) / len, nx = -uz, nz = ux;
    const topY = Math.round(ps.top * U);
    const lerp = (P0, P1, f) => [P0[0] + (P1[0] - P0[0]) * f, P0[1] + (P1[1] - P0[1]) * f];
    const longest = Math.max(...ps.sides.map((sd) => Math.hypot(sd.P1[0] - sd.P0[0], sd.P1[1] - sd.P0[1])));
    const nseg = Math.max(1, Math.ceil(longest / WALL_SEG));
    for (let k = 0; k < nseg; k++) {
      const f0 = k / nseg, f1 = (k + 1) / nseg;
      for (const sd of ps.sides) {
        const P0 = lerp(sd.P0, sd.P1, f0), P1 = lerp(sd.P0, sd.P1, f1);
        const g0 = Math.round((hAt(P0[0], P0[1]) - 0.3) * U), g1 = Math.round((hAt(P1[0], P1[1]) - 0.3) * U);
        const quad = facing([[Math.round(P0[0] * U), g0, Math.round(P0[1] * U)], [Math.round(P1[0] * U), g1, Math.round(P1[1] * U)], [Math.round(P1[0] * U), topY, Math.round(P1[1] * U)], [Math.round(P0[0] * U), topY, Math.round(P0[1] * U)]], [-nx * sd.s, 0, -nz * sd.s]);
        emitSurface(quad, 'plinth', [200, 200, 200], (p) => [((p[0] / U - ax) * ux + (p[2] / U - az) * uz) / 3.5, (ps.top - p[1] / U) / 3.5]);
        for (const tr of roomsNear(P0[0], P0[1], P1[0], P1[1], 2)) addTile(tr, { verts: quad, flags: TILE_WALL, floortype: 0 });
      }
      const [L, R] = ps.sides, C = (sd, f) => { const q = lerp(sd.P0, sd.P1, f); return [Math.round(q[0] * U), topY, Math.round(q[1] * U)]; };
      emitSurface(facing([C(L, f0), C(L, f1), C(R, f1), C(R, f0)], [0, -1, 0]), 'ceiling', [190, 190, 185], (p) => [p[0] / U / 4, p[2] / U / 4]);
    }
  }

  // ---------------- what stands in the streets, the trees, and the stairs to the roofs (extras.js)
  const { solids, lamps, roofs } = addExtras({ scene, rand, log, X0, Z0, W, H, meshH, slopeAt, roomOf, roomsNear, addTile, emitSurface, facing, blds, covers, inRing,
    openAt, rawWater, inPassage, inColumn, nearRoadAt, segDist, bboxOf, inBB, samp, img, profile, lat: scene.bbox ? (scene.bbox.south + scene.bbox.north) / 2 : 45 });
  for (const s of solids) putSolid(s);

  // ---------------- navigation. Open ground is sampled every 5 m (narrow streets and quays are often under 10 m
  // wide), then neighbouring samples that see each other are merged into one waypoint, so open squares get a
  // sparse set and lanes keep theirs. Aimed at the game's own largest levels (546 waypoints); a 561x405 m city
  // area keeps about 680 at the widest merge, which ran an 8-bot match for a minute without trouble.
  const WP_MAX = 560;
  // walls the bots cannot walk through: every building edge, less the doorways
  const edges = [];
  for (const b of blds) if (!b.raised) for (const r of [b.outer, ...b.holes]) r.forEach((p, e) => {
    const q = r[(e + 1) % r.length];
    const ri = r === b.outer ? 0 : 1 + b.holes.indexOf(r);
    const gaps = (b.gaps?.get(`${ri}:${e}`) || []).map((g) => [g.f0, g.f1]).sort((u, v) => u[0] - v[0]);
    let f = 0;
    for (const [g0, g1] of [...gaps, [1, 1]]) {
      if (g0 > f) edges.push([[p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f], [p[0] + (q[0] - p[0]) * g0, p[1] + (q[1] - p[1]) * g0]]);
      f = Math.max(f, g1);
    }
  });
  for (const c of columns) { const a = [c.x - c.r, c.z - c.r], b2 = [c.x + c.r, c.z - c.r], c2 = [c.x + c.r, c.z + c.r], d = [c.x - c.r, c.z + c.r]; edges.push([a, b2], [b2, c2], [c2, d], [d, a]); }
  for (const s of solids) s.poly.forEach((p, i) => edges.push([p, s.poly[(i + 1) % s.poly.length]]));
  const edgeBB = edges.map(([p, q]) => [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])]);
  // the edges by 16 m cell, so a check looks only at the ones it could cross
  const edgeCell = new Map(), EC = 16;
  edgeBB.forEach((bb, i) => { for (let cx = Math.floor(bb[0] / EC); cx <= Math.floor(bb[2] / EC); cx++) for (let cz = Math.floor(bb[1] / EC); cz <= Math.floor(bb[3] / EC); cz++) { const k = cx * 4096 + cz; if (!edgeCell.has(k)) edgeCell.set(k, []); edgeCell.get(k).push(i); } });
  // on a roof: the whole way over that building, with no taller one standing in it
  const roofClear = (b, p, q) => {
    const n = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.z - p.z) / 0.8));
    for (let k = 0; k <= n; k++) { const x = p.x + (q.x - p.x) * k / n, z = p.z + (q.z - p.z) * k / n; if (!covers(b, x, z) || blds.some((o) => o !== b && !o.raised && o.top > b.top + 0.2 && covers(o, x, z))) return false; }
    return true;
  };
  const clear = (a, b) => {
    if (a.roof || b.roof) return a.roof === b.roof && !a.stair && !b.stair && roofClear(a.roof, a, b);
    if (Math.abs(a.y - b.y) > 3) return false;
    const bx0 = Math.min(a.x, b.x), bx1 = Math.max(a.x, b.x), bz0 = Math.min(a.z, b.z), bz1 = Math.max(a.z, b.z);
    for (let cx = Math.floor(bx0 / EC); cx <= Math.floor(bx1 / EC); cx++) for (let cz = Math.floor(bz0 / EC); cz <= Math.floor(bz1 / EC); cz++) for (const i of edgeCell.get(cx * 4096 + cz) || []) {
      const bb = edgeBB[i];
      if (bb[0] > bx1 || bb[2] < bx0 || bb[1] > bz1 || bb[3] < bz0) continue;
      if (segCross([a.x, a.z], [b.x, b.z], edges[i][0], edges[i][1])) return false;
    }
    const n = Math.max(3, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 4)); // deep water checked every 4 m along the link
    for (let k = 1; k < n; k++) if (waterAt(a.x + (b.x - a.x) * k / n, a.z + (b.z - a.z) * k / n) === 'deep') return false;
    // and not brushing a car or a crate on the way
    const l = Math.hypot(b.x - a.x, b.z - a.z), m = Math.ceil(l / 0.5);
    for (let k = 1; k < m; k++) if (inSolid(a.x + (b.x - a.x) * k / m, a.z + (b.z - a.z) * k / m, 0.3)) return false;
    return true;
  };
  const SAMPLE = 5, dense = [];
  for (let j = 0; ; j++) {
    const z = Z0 + 2.5 + j * SAMPLE; if (z > Z0 + H - 2.5) break;
    for (let i = 0; ; i++) {
      const x = X0 + 2.5 + i * SAMPLE; if (x > X0 + W - 2.5) break;
      if (!blocked(x, z, 0)) dense.push({ x, z, i, j, y: hAt(x, z), nb: [] });
    }
  }
  // samples on the 10 m lattice go first, so open ground ends up with an even 10 m spread
  const order = [...dense.filter((d) => d.i % 2 === 0 && d.j % 2 === 0), ...dense.filter((d) => d.i % 2 || d.j % 2)];
  let nodes = [], mergeR = 5.5;
  for (let R = 5.5; ; R += 1) {
    mergeR = R;
    const kept = [], cell = new Map(), key = (x, z) => Math.floor(x / 16) + ',' + Math.floor(z / 16);
    for (const d of order) {
      let merged = false;
      for (let dz = -1; dz <= 1 && !merged; dz++) for (let dx = -1; dx <= 1 && !merged; dx++) {
        for (const k of cell.get(Math.floor(d.x / 16) + dx + ',' + (Math.floor(d.z / 16) + dz)) || []) {
          if (Math.hypot(k.x - d.x, k.z - d.z) <= R && clear(d, k)) { merged = true; break; }
        }
      }
      if (merged) continue;
      const n = { x: d.x, z: d.z, y: d.y, nb: [] };
      kept.push(n);
      const kk = key(n.x, n.z); if (!cell.has(kk)) cell.set(kk, []); cell.get(kk).push(n);
    }
    nodes = kept;
    if (nodes.length <= WP_MAX - 4 * ENTER_MAX - 12 * roofs.length || R > 14) break;
  }
  // link waypoints that see each other: merged waypoints sit up to about twice the merge radius apart
  const LINK = Math.max(15, 2.2 * mergeR);
  for (let a = 0; a < nodes.length; a++) for (let b = a + 1; b < nodes.length; b++) {
    const A = nodes[a], B = nodes[b];
    if (Math.abs(A.x - B.x) > LINK || Math.abs(A.z - B.z) > LINK || Math.hypot(A.x - B.x, A.z - B.z) > LINK || !clear(A, B)) continue;
    A.nb.push(b); B.nb.push(a);
  }
  // inside enterable buildings: a 3.5 m grid on the floor, plus a node either side of each doorway
  const gridCount = nodes.length;
  for (const b of entered) {
    const { fy } = b.enter, inner = [];
    for (let z = b.z0 + 1.2; z < b.z1 - 1; z += 3.5) for (let x = b.x0 + 1.2; x < b.x1 - 1; x += 3.5) {
      if (!covers(b, x, z) || b.outer.some((p, e) => segDist(x, z, p, b.outer[(e + 1) % b.outer.length]) < 0.9)) continue;
      inner.push({ x, z, y: fy, nb: [], inside: b });
    }
    for (const d of b.enter.doors) {
      const [mx, mz] = d.mid;
      inner.push({ x: mx - d.out[0] * 1.4, z: mz - d.out[1] * 1.4, y: fy, nb: [], inside: b, door: true });
      inner.push({ x: mx + d.out[0] * 1.8, z: mz + d.out[1] * 1.8, y: hAt(mx + d.out[0] * 1.8, mz + d.out[1] * 1.8), nb: [], doorOut: true });
    }
    for (const n of inner) nodes.push(n);
  }
  for (let k = gridCount; k < nodes.length; k++) {
    const n = nodes[k], reach = n.doorOut ? 11 : 5.2;
    for (let o = 0; o < nodes.length; o++) {
      if (o === k || n.nb.includes(o)) continue;
      const m = nodes[o];
      if (Math.hypot(m.x - n.x, m.z - n.z) > reach || !clear(n, m)) continue;
      n.nb.push(o); m.nb.push(k);
    }
  }
  // up the stairs and over the roofs: a chain of nodes from the street, then a loose grid on the roof
  for (const r of roofs) {
    const link = (a, b) => { nodes[a].nb.push(b); nodes[b].nb.push(a); }, add = (n) => { nodes.push({ nb: [], ...n }); return nodes.length - 1; };
    const foot = add({ x: r.foot.x, z: r.foot.z, y: meshH(r.foot.x, r.foot.z), doorOut: true });
    for (let o = 0; o < foot; o++) { const m = nodes[o]; if (!m.roof && !m.inside && Math.hypot(m.x - r.foot.x, m.z - r.foot.z) <= 14 && clear(nodes[foot], m)) link(foot, o); }
    let last = foot;
    for (const [x, z, y] of [...r.steps, r.land]) { const k = add({ x, z, y, roof: r.b, stair: true }); link(last, k); last = k; }
    const first = add({ x: r.inside[0], z: r.inside[1], y: r.b.top, roof: r.b, door: true }); link(last, first);
    const mine = [first];
    for (let z = r.b.z0 + 1.6; z < r.b.z1 - 1; z += 6) for (let x = r.b.x0 + 1.6; x < r.b.x1 - 1; x += 6) {
      if (mine.length > 40 || ![[0, 0], [1.1, 0], [-1.1, 0], [0, 1.1], [0, -1.1]].every(([a, b]) => roofClear(r.b, { x: x + a, z: z + b }, { x: x + a, z: z + b }))) continue;
      mine.push(add({ x, z, y: r.b.top, roof: r.b }));
    }
    for (let i = 0; i < mine.length; i++) for (let j = i + 1; j < mine.length; j++) if (Math.hypot(nodes[mine[i]].x - nodes[mine[j]].x, nodes[mine[i]].z - nodes[mine[j]].z) < 9.5 && clear(nodes[mine[i]], nodes[mine[j]])) link(mine[i], mine[j]);
  }
  const groupsOf = () => {
    const g = new Int32Array(nodes.length).fill(-1), sizes = [];
    for (let s = 0; s < nodes.length; s++) {
      if (g[s] >= 0) continue;
      const c = sizes.length, st = [s]; g[s] = c; let n = 0;
      while (st.length) { const u = st.pop(); n++; for (const v of nodes[u].nb) if (g[v] < 0) { g[v] = c; st.push(v); } }
      sizes.push(n);
    }
    return { g, sizes };
  };
  // ---------------- ways round things: waypoints see each other in straight lines, so a car or a stair can part two
  // areas anyone could walk between. Each such area is joined to the rest by the shortest walk on a 1 m grid.
  {
    const GW = Math.floor(W) - 1, GH = Math.floor(H) - 1, cellAt = (x, z) => Math.max(0, Math.min(GH - 1, Math.round(z - Z0 - 1))) * GW + Math.max(0, Math.min(GW - 1, Math.round(x - X0 - 1)));
    const open = new Uint8Array(GW * GH), gx = (c) => X0 + 1 + (c % GW), gz = (c) => Z0 + 1 + Math.floor(c / GW);
    for (let c = 0; c < open.length; c++) open[c] = blocked(gx(c), gz(c), 0.35) ? 0 : 1;
    const ground = (n) => !n.roof && !n.inside;
    const wide = (a, b) => { const n = Math.ceil(Math.hypot(a.x - b.x, a.z - b.z) / 0.5); for (let k = 1; k < n; k++) if (insideBuilding(a.x + (b.x - a.x) * k / n, a.z + (b.z - a.z) * k / n, 0.25)) return false; return clear(a, b); };
    const tried = new Set();
    let joined = 0;
    for (let round = 0; round < 80; round++) {
      const { g, sizes } = groupsOf(), main = sizes.indexOf(Math.max(...sizes));
      const first = nodes.map((n, i) => i).filter((i) => g[i] !== main && sizes[g[i]] >= 3 && ground(nodes[i]) && !tried.has(i)).sort((a, b) => sizes[g[b]] - sizes[g[a]])[0];
      if (first === undefined) break;
      const from = new Int32Array(open.length).fill(-2), goal = new Map();
      nodes.forEach((n, i) => { if (ground(n) && g[i] === main) goal.set(cellAt(n.x, n.z), i); });
      let q = []; const start = new Map();
      nodes.forEach((n, i) => { if (ground(n) && g[i] === g[first]) { tried.add(i); const c = cellAt(n.x, n.z); if (from[c] === -2) { from[c] = -1; start.set(c, i); q.push(c); } } });
      let hit = -1;
      for (let step = 0; step < 60 && q.length && hit < 0; step++) {
        const nx = [];
        for (const c of q) {
          if (goal.has(c)) { hit = c; break; }
          const cx = c % GW;
          for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const o = c + dx + dz * GW;
            if (cx + dx < 0 || cx + dx >= GW || o < 0 || o >= open.length || from[o] !== -2 || (!open[o] && !goal.has(o))) continue;
            if (Math.abs(hAt(gx(o), gz(o)) - hAt(gx(c), gz(c))) > 1) continue;
            from[o] = c; nx.push(o);
          }
        }
        q = nx;
      }
      if (hit < 0) continue;
      const path = [nodes[goal.get(hit)]]; let c = hit;
      for (; from[c] >= 0; c = from[c]) if (c !== hit) path.push({ x: gx(c), z: gz(c), y: hAt(gx(c), gz(c)), nb: [] });
      path.push(nodes[start.get(c)]);
      let at = 0, last = goal.get(hit), ok = true; const add = [];
      while (at < path.length - 1) {
        let to = path.length - 1;
        while (to > at + 1 && (Math.hypot(path[to].x - path[at].x, path[to].z - path[at].z) > 20 || !wide(path[at], path[to]))) to--;
        add.push([at, to]); at = to;
      }
      if (add.length > 14) ok = false;
      if (!ok) continue;
      for (const [, to] of add) {
        let k = to === path.length - 1 ? start.get(c) : nodes.push({ ...path[to], nb: [], doorOut: true }) - 1;
        nodes[last].nb.push(k); nodes[k].nb.push(last); last = k;
      }
      joined++;
    }
    if (joined) log(`routes round things: ${joined}`);
  }
  // ---------------- bridges the map data is missing: while a big walkable area is kept apart from the main one only
  // by deep water, the closest crossing between them (up to 35 m, clear of buildings) becomes a stone bridge at the
  // higher bank. (Areas cut off by buildings, such as closed courtyards, stay cut off: nobody can walk there.)
  const crossesBuilding = (a, b) => edges.some(([p, q]) => segCross([a.x, a.z], [b.x, b.z], p, q));
  let bridgesMade = 0;
  for (let round = 0; round < 12 && waters.length; round++) {
    const { g, sizes } = groupsOf();
    const main = sizes.indexOf(Math.max(...sizes));
    const others = new Set(sizes.map((s, i) => (i !== main && s >= 25 ? i : -1)).filter((i) => i >= 0));
    if (!others.size) break;
    let pick = null, bd = 35;
    for (let a = 0; a < nodes.length; a++) {
      if (g[a] !== main) continue;
      const A = nodes[a];
      for (let b = 0; b < nodes.length; b++) {
        if (!others.has(g[b])) continue;
        const B = nodes[b], d = Math.hypot(A.x - B.x, A.z - B.z);
        if (A.roof || B.roof || d >= bd || Math.abs(A.y - B.y) > 3) continue;
        if (![0.3, 0.5, 0.7].some((t) => rawWater(A.x + (B.x - A.x) * t, A.z + (B.z - A.z) * t) === 'deep')) continue;
        if (crossesBuilding(A, B)) continue;
        bd = d; pick = [a, b];
      }
    }
    if (!pick) break;
    const [a, b] = pick, A = nodes[a], B = nodes[b];
    const ux = (B.x - A.x) / bd, uz = (B.z - A.z) / bd, p = [A.x - ux * 2, A.z - uz * 2], q = [B.x + ux * 2, B.z + uz * 2];
    bridges.push({ p, q, hw: 2.5, deck: Math.max(A.y, B.y), bb: bboxOf([p, q], 2.5), made: true });
    A.nb.push(b); B.nb.push(a);
    bridgesMade++;
  }
  if (bridgesMade) log(`bridges: ${bridgesMade} added where the map data has none`);

  // ---------------- thin the waypoints down to about the game's own largest levels (546) without breaking a route:
  // the shortest links first, a waypoint is folded into its neighbour only if that neighbour can see every waypoint
  // the folded one linked to. The waypoints either side of a doorway are kept.
  const WP_TARGET = 540;
  const before = nodes.length;
  if (nodes.length > WP_TARGET) {
    const dead = new Uint8Array(nodes.length), nbs = nodes.map((n) => new Set(n.nb));
    const fixed = (i) => !!(nodes[i].door || nodes[i].doorOut || nodes[i].stair); // the two waypoints either side of each doorway
    // Only the largest walkable area is kept in the end, so the cut-off pieces (closed courtyards, odd corners)
    // go first: they cannot be thinned and would otherwise take the budget from the area people play in.
    { const { g, sizes } = groupsOf(), main = sizes.indexOf(Math.max(...sizes)); for (let i = 0; i < nodes.length; i++) if (g[i] !== main) dead[i] = 1; }
    let alive = nodes.length - dead.reduce((s, v) => s + v, 0);
    for (let pass = 0; pass < 30 && alive > WP_TARGET; pass++) {
      const es = [];
      for (let a = 0; a < nodes.length; a++) if (!dead[a]) for (const b of nbs[a]) if (b > a && !dead[b]) es.push([Math.hypot(nodes[a].x - nodes[b].x, nodes[a].z - nodes[b].z), a, b]);
      es.sort((u, v) => u[0] - v[0]);
      let merged = 0;
      for (const [d, a, b] of es) {
        if (alive <= WP_TARGET) break;
        if (dead[a] || dead[b] || d > 45) continue;
        let keepI = a, dropI = b;
        if (fixed(dropI)) [keepI, dropI] = [b, a];
        if (fixed(dropI)) continue;
        const K = nodes[keepI];
        const reach = [...nbs[dropI]].filter((o) => o !== keepI && !nbs[keepI].has(o));
        if (!reach.every((o) => Math.hypot(nodes[o].x - K.x, nodes[o].z - K.z) <= 2 * LINK && clear(K, nodes[o]))) continue;
        for (const o of nbs[dropI]) { nbs[o].delete(dropI); if (o !== keepI) { nbs[o].add(keepI); nbs[keepI].add(o); } }
        nbs[keepI].delete(dropI);
        dead[dropI] = 1; alive--; merged++;
      }
      if (!merged) break;
    }
    const map = new Int32Array(nodes.length).fill(-1), kept = [];
    nodes.forEach((n, i) => { if (!dead[i]) { map[i] = kept.length; kept.push(n); } });
    nodes.forEach((n, i) => { if (!dead[i]) n.nb = [...nbs[i]].filter((o) => !dead[o]).map((o) => map[o]); });
    nodes = kept;
  }
  if (nodes.length < before) log(`waypoints thinned from ${before} to ${nodes.length}`);

  // largest component
  const comp = new Int32Array(nodes.length).fill(-1); let best = -1, bestSize = 0;
  for (let s = 0, c = 0; s < nodes.length; s++) {
    if (comp[s] >= 0) continue;
    const st = [s]; comp[s] = c; let size = 0;
    while (st.length) { const u = st.pop(); size++; for (const v of nodes[u].nb) if (comp[v] < 0) { comp[v] = c; st.push(v); } }
    if (size > bestSize) { bestSize = size; best = c; }
    c++;
  }
  const keep = nodes.map((_, k) => comp[k] === best);
  if (debug) debug.plan = { X0, Z0, W, H, waterAt, edges, blds, segCross, covers: (x, z) => blds.some((o) => !o.raised && covers(o, x, z)), bridges, nodes, comp: [...comp], best, roads: scene.roads || [] };
  const live = nodes.map((n, k) => ({ ...n, k })).filter((n) => keep[n.k]);
  const liveIdx = new Map(live.map((n, i) => [n.k, i]));
  log(`waypoints: ${live.length} of ${nodes.length} grid points (largest connected area)`);

  // ---------------- pads: waypoints first, then the gameplay spots (spread out by farthest-point sampling)
  const pads = [];
  const padAt = (x, z, dir = [0, 0, 1], yM = null) => { pads.push({ pos: [Math.round(x * U), Math.round((yM === null ? meshH(x, z) : yM) * U) + 25, Math.round(z * U)], up: [0, 1, 0], dir }); return pads.length - 1; };
  const groupOfRoom = new Map(), waygroups = [];
  const waypoints = live.map((n) => {
    const rn = roomOf(n.x, n.z);
    if (!groupOfRoom.has(rn)) { groupOfRoom.set(rn, waygroups.length); waygroups.push({ neighbours: new Set() }); }
    return { pad: padAt(n.x, n.z, [0, 0, 1], n.inside || n.roof ? n.y : null), waygroup: groupOfRoom.get(rn), neighbours: n.nb.filter((o) => keep[o]).map((o) => liveIdx.get(o)) };
  });
  waypoints.forEach((w) => w.neighbours.forEach((o) => { const g = waypoints[o].waygroup; if (g !== w.waygroup) waygroups[w.waygroup].neighbours.add(g); }));
  const wgs = waygroups.map((g) => ({ neighbours: [...g.neighbours] }));

  // prefer spots near roads
  const roadPts = [];
  for (const rd of scene.roads || []) for (let k = 0; k + 1 < rd.points.length; k++) {
    const [p, q] = [rd.points[k], rd.points[k + 1]]; const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    for (let t = 0; t < len; t += 6) roadPts.push([p[0] + ((q[0] - p[0]) * t) / len, p[1] + ((q[1] - p[1]) * t) / len]);
  }
  const nearRoad = (n) => roadPts.some(([x, z]) => Math.abs(x - n.x) < 7 && Math.abs(z - n.z) < 7);
  // street spots for players and pickups: not inside, not on a slope steeper than 35%
  const street = live.filter((n) => !n.inside && !n.roof && !n.doorOut && slopeAt(n.x, n.z) <= 0.35);
  let cands = street.filter(nearRoad); if (cands.length < 40) cands = street;
  const chosen = [];
  const pick = (count) => {
    const out = [];
    for (let k = 0; k < count && cands.length; k++) {
      let bestN = null, bd = -Infinity;
      for (const c of cands) {
        if (chosen.includes(c)) continue;
        let d = Infinity; for (const o of chosen) d = Math.min(d, (o.x - c.x) ** 2 + (o.z - c.z) ** 2);
        if (!chosen.length) d = -((c.x) ** 2 + (c.z) ** 2); // start near the centre
        if (d > bd) { bd = d; bestN = c; }
      }
      if (!bestN) break;
      chosen.push(bestN); out.push(bestN);
    }
    return out;
  };
  const jitter = (n, r) => { for (let t = 0; t < 12; t++) { const a = rand() * Math.PI * 2, x = n.x + Math.cos(a) * r, z = n.z + Math.sin(a) * r; if (!blocked(x, z, 1)) return [x, z]; } return [n.x, n.z]; };
  const toward0 = (x, z) => { const l = Math.hypot(x, z) || 1; return [-x / l, 0, -z / l]; };
  // A spot `d` metres from (x,z) along dir, on open ground at about the same height, or null.
  const near = (x, z, dir, d) => {
    for (const turn of [0, 0.6, -0.6, 1.2, -1.2, Math.PI]) {
      const c = Math.cos(turn), s = Math.sin(turn), dx = dir[0] * c - dir[2] * s, dz = dir[0] * s + dir[2] * c;
      const px = x + dx * d, pz = z + dz * d;
      if (px < X0 + 2 || px > X0 + W - 2 || pz < Z0 + 2 || pz > Z0 + H - 2) continue;
      if (blocked(px, pz, 1) || Math.abs(hAt(px, pz) - hAt(x, z)) > 1.5) continue;
      if (edges.some(([p, q]) => segCross([x, z], [px, pz], p, q))) continue;
      return [px, pz];
    }
    return null;
  };
  // the direction with the longest clear view from (x,z) out of 16, preferring the centre on ties
  const openDir = (x, z) => {
    let best = toward0(x, z), bestLen = -1;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2, d = [Math.cos(a), 0, Math.sin(a)];
      let len = 0;
      for (let r = 2; r <= 40; r += 2) {
        const px = x + d[0] * r, pz = z + d[2] * r;
        if (px < X0 || px > X0 + W || pz < Z0 || pz > Z0 + H || blocked(px, pz, 0.5)) break;
        len = r;
      }
      const c = toward0(x, z), score = len + 2 * (d[0] * c[0] + d[2] * c[2]);
      if (score > bestLen) { bestLen = score; best = d; }
    }
    return best;
  };
  let spawns = pick(12).map((n) => ({ ...n, dir: openDir(n.x, n.z) }));
  // test builds only: PDE_SPAWN=doors (outside a doorway, facing in) or water (on a quay, facing the water)
  if (process.env.PDE_SPAWN === 'doors') {
    const outs = entered.flatMap((b) => b.enter.doors.map((d) => ({ x: d.mid[0] + d.out[0] * 4, z: d.mid[1] + d.out[1] * 4, dir: [-d.out[0], 0, -d.out[1]] })));
    if (outs.length) spawns = Array.from({ length: 12 }, (_, i) => outs[i % outs.length]);
  } else if (process.env.PDE_SPAWN === 'passage' && passages.length) {
    const ps = passages.map((q) => { const l = Math.hypot(q.B[0] - q.A[0], q.B[1] - q.A[1]), ux = (q.B[0] - q.A[0]) / l, uz = (q.B[1] - q.A[1]) / l; return { x: q.A[0] - ux * 5, z: q.A[1] - uz * 5, dir: [ux, 0, uz] }; });
    spawns = Array.from({ length: 12 }, (_, i) => ps[i % ps.length]);
  } else if (process.env.PDE_SPAWN === 'column' && columns.length) {
    const cs = columns.map((c) => { for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2, x = c.x + Math.cos(a) * 6, z = c.z + Math.sin(a) * 6; if (!blocked(x, z, 0.5)) return { x, z, dir: [-Math.cos(a), 0, -Math.sin(a)] }; } return null; }).filter(Boolean);
    if (cs.length) spawns = Array.from({ length: 12 }, (_, i) => cs[i % cs.length]);
  } else if (process.env.PDE_SPAWN === 'stairs' && roofs.length) { // at the foot of a roof stair, facing up it
    spawns = Array.from({ length: 12 }, (_, i) => { const r = roofs[i % roofs.length], s = r.steps[0], l = Math.hypot(s[0] - r.foot.x, s[1] - r.foot.z) || 1, d = [(s[0] - r.foot.x) / l, 0, (s[1] - r.foot.z) / l]; return { x: r.foot.x - d[0] * 0.6, z: r.foot.z - d[2] * 0.6, dir: d }; });
  } else if (process.env.PDE_SPAWN === 'roof' && roofs.length) {
    spawns = Array.from({ length: 12 }, (_, i) => { const r = roofs[i % roofs.length], cx = (r.b.x0 + r.b.x1) / 2, cz = (r.b.z0 + r.b.z1) / 2, l = Math.hypot(r.land[0] - cx, r.land[1] - cz) || 1; return { x: r.inside[0], z: r.inside[1], y: r.b.top, onRoof: true, dir: [(r.land[0] - cx) / l, 0, (r.land[1] - cz) / l] }; });
  } else if (/^idx:\d+$/.test(process.env.PDE_SPAWN || '')) {
    const s = spawns[Number(process.env.PDE_SPAWN.slice(4)) % spawns.length];
    const slope = Math.max(...[[1, 0], [0, 1], [-1, 0], [0, -1]].map(([dx, dz]) => Math.abs(hAt(s.x + dx * 2, s.z + dz * 2) - hAt(s.x, s.z)) / 2));
    log(`test spawn ${process.env.PDE_SPAWN} at ${s.x.toFixed(1)},${s.z.toFixed(1)} height ${hAt(s.x, s.z).toFixed(1)} m, slope ${(slope * 100).toFixed(0)}%`);
    spawns = Array.from({ length: 12 }, () => s);
  } else if (process.env.PDE_SPAWN === 'low' || process.env.PDE_SPAWN === 'high') {
    const s = [...street].sort((a, b) => (process.env.PDE_SPAWN === 'low' ? a.y - b.y : b.y - a.y))[0];
    spawns = Array.from({ length: 12 }, () => ({ x: s.x, z: s.z, dir: openDir(s.x, s.z) }));
    log(`test spawn at ${s.y.toFixed(1)} m`);
  } else if (process.env.PDE_SPAWN === 'water') {
    const quay = street.map((n) => { for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2; if (waterAt(n.x + Math.cos(a) * 7, n.z + Math.sin(a) * 7) === 'deep') return { x: n.x, z: n.z, dir: [Math.cos(a), 0, Math.sin(a)] }; } return null; }).filter(Boolean);
    if (quay.length) spawns = Array.from({ length: 12 }, (_, i) => quay[Math.floor(i * quay.length / 12)]);
  }
  const spawnPads = spawns.map((n) => padAt(n.x, n.z, n.dir, n.onRoof ? n.y : null));
  // Weapons: one a few steps in front of every spawn, then spread over the streets (about one per 1500 m2,
  // 20 to 60), each with an ammo crate beside it. Slots cycle through the match's whole weapon set.
  const weaponPads = [], ammoPads = [];
  let slot = 0;
  for (const n of spawns) {
    const p = near(n.x, n.z, n.dir, 4);
    if (p) weaponPads.push({ pad: padAt(p[0], p[1]), slot: slot++ % 10 });
  }
  const spread = Math.max(20, Math.min(60, Math.round((W * H) / 1500)));
  for (const n of pick(spread)) {
    weaponPads.push({ pad: padAt(n.x, n.z), slot: slot++ % 10 });
    const a = rand() * Math.PI * 2, p = near(n.x, n.z, [Math.cos(a), 0, Math.sin(a)], 2.5);
    if (p) ammoPads.push(padAt(p[0], p[1]));
  }
  // a weapon inside each enterable building that bots can reach (an ammo crate in every other one: Hold the
  // Briefcase and Hacker Central turn a random crate into the briefcase or the terminal, so some end up indoors)
  let indoorWeapons = 0, indoorCrates = 0;
  const reachable = new Set(live.filter((n) => n.inside).map((n) => n.inside));
  for (const b of entered) {
    if (!reachable.has(b)) continue;
    const inner = live.filter((n) => n.inside === b && !n.door);
    if (!inner.length) continue;
    const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
    inner.sort((u, v) => Math.hypot(u.x - cx, u.z - cz) - Math.hypot(v.x - cx, v.z - cz));
    weaponPads.push({ pad: padAt(inner[0].x, inner[0].z, [0, 0, 1], b.enter.fy), slot: slot++ % 10 }); indoorWeapons++;
    if (indoorWeapons % 2 === 0 && inner.length > 1) { ammoPads.push(padAt(inner[inner.length - 1].x, inner[inner.length - 1].z, [0, 0, 1], b.enter.fy)); indoorCrates++; }
  }
  // a reason to climb: a weapon and an ammo crate on each roof bots can reach
  let roofWeapons = 0;
  for (const r of roofs) {
    const up = live.filter((n) => n.roof === r.b && !n.stair && !n.door).sort((u, v) => Math.hypot(v.x - r.land[0], v.z - r.land[1]) - Math.hypot(u.x - r.land[0], u.z - r.land[1]));
    if (!up.length) continue;
    weaponPads.push({ pad: padAt(up[0].x, up[0].z, [0, 0, 1], r.b.top), slot: slot++ % 10 }); roofWeapons++;
    if (up.length > 1) ammoPads.push(padAt(up[1].x, up[1].z, [0, 0, 1], r.b.top));
  }
  // King of the Hill: nine hills (the most the game takes)
  const hillPads = pick(9).map((n) => padAt(n.x, n.z));
  // Capture the Case: four team bases spread to the corners, each with up to six team respawn pads nearby
  const bases = [];
  while (bases.length < 4 && bases.length < cands.length) {
    let best = null, bd = -Infinity;
    for (const c of cands) {
      if (bases.includes(c)) continue;
      const d = bases.length ? Math.min(...bases.map((o) => (o.x - c.x) ** 2 + (o.z - c.z) ** 2)) : Math.abs(c.x) + Math.abs(c.z);
      if (d > bd) { bd = d; best = c; }
    }
    bases.push(best);
  }
  const casePads = bases.map((bn) => {
    const around = street.filter((n) => n !== bn).map((n) => [n, Math.hypot(n.x - bn.x, n.z - bn.z)])
      .filter(([, d]) => d >= 5 && d <= 30).sort((u, v) => u[1] - v[1]).slice(0, 6);
    return [padAt(bn.x, bn.z), around.map(([n]) => padAt(n.x, n.z, openDir(n.x, n.z)))];
  });
  log(`pickups: ${weaponPads.length} weapons (${spawns.length} beside spawns, ${indoorWeapons} indoors, ${roofWeapons} on roofs), ${ammoPads.length} ammo crates (${indoorCrates} indoors)`);
  log(`game modes: ${hillPads.length} hills, ${casePads.length} case bases with ${casePads.map((c) => c[1].length).join('/')} respawns`);

  // ---------------- ground (same triangles for drawing and collision). Ground a building covers is left out (it is
  // never seen, and on a slope it poked through walls); deep water is lowered, shallow water splashes underfoot.
  const edgeOf = new Map(); // triangle edge "x,z|x,z" -> [{ cls, c (centroid, m) }]
  let groundCut = 0, deepTris = 0, shallowTris = 0;
  const waterUV = (p) => [p[0] / U / 4, p[2] / U / 4];
  for (let z = Z0; z < Z0 + H - 1e-6; z += GROUND_STEP) for (let x = X0; x < X0 + W - 1e-6; x += GROUND_STEP) {
    const x1 = Math.min(X0 + W, x + GROUND_STEP), z1 = Math.min(Z0 + H, z + GROUND_STEP);
    const P = (px, pz) => [Math.round(px * U), yAt(px, pz), Math.round(pz * U)];
    const a = P(x, z), b = P(x, z1), c = P(x1, z1), d = P(x1, z);
    for (const tri of [[a, b, c], [a, c, d]]) {
      const cx = (tri[0][0] + tri[1][0] + tri[2][0]) / 3 / U, cz = (tri[0][2] + tri[1][2] + tri[2][2]) / 3 / U;
      // dropped only when wholly inside a building (a part sticking out left a hole to the sky on slopes)
      // a passage floor (2 m wider than the passage: a triangle across its edge would otherwise leave a hole)
      if (passages.length && inPassage(cx, cz, -2) && blds.some((o) => !o.raised && covers(o, cx, cz))) {
        emitSurface(tri, 'plinth', [225, 225, 225], (p) => [p[0] / U / 3.5, p[2] / U / 3.5], { tile: { flags: TILE_FLOOR, floortype: FLOORTYPE.stone } });
        continue;
      }
      if (blds.some((o) => !o.raised && covers(o, cx, cz) && tri.every((v) => covers(o, v[0] / U, v[2] / U)))) { groundCut++; continue; }
      const cls = waterAt(cx, cz) || 'land';
      for (let e = 0; e < 3; e++) {
        const key = [tri[e], tri[(e + 1) % 3]].map((v) => v[0] + ',' + v[2]).sort().join('|');
        if (!edgeOf.has(key)) edgeOf.set(key, []);
        edgeOf.get(key).push({ cls, c: [cx, cz], p: tri[e], q: tri[(e + 1) % 3] });
      }
      if (cls === 'deep') { emitSurface(tri.map((v) => [v[0], v[1] - WATER_DROP * U, v[2]]), 'water', [215, 225, 235], waterUV); deepTris++; }
      else if (cls === 'shallow') { emitSurface(tri, 'water', [228, 234, 240], waterUV, { tile: { flags: TILE_FLOOR, floortype: FLOORTYPE.water } }); shallowTris++; }
      else if (rawWater(cx, cz) === 'deep') emitSurface(tri, 'plinth', [236, 236, 236], (p) => [p[0] / U / 3.5, p[2] / U / 3.5], { tile: { flags: TILE_FLOOR, floortype: FLOORTYPE.stone } }); // a bridge deck
      else emitPhoto(tri, [236, 236, 236], true, FLOORTYPE.stone);
    }
  }
  // the edge of deep water: a stone quay down to the water and a knee-high parapet that stops people (not bullets)
  let quays = 0;
  for (const list of edgeOf.values()) {
    if (list.length !== 2 || (list[0].cls === 'deep') === (list[1].cls === 'deep')) continue;
    const wet = list[0].cls === 'deep' ? list[0] : list[1], dry = wet === list[0] ? list[1] : list[0];
    const p = dry.p, q = dry.q;
    const ex = q[0] - p[0], ez = q[2] - p[2], el = Math.hypot(ex, ez) || 1;
    let n = [-ez / el, 0, ex / el];
    const mx = (p[0] + q[0]) / 2 / U, mz = (p[2] + q[2]) / 2 / U;
    if ((wet.c[0] - mx) * n[0] + (wet.c[1] - mz) * n[2] < 0) n = n.map((v) => -v); // n points at the water
    const drop = WATER_DROP * U, wall = 90;
    const uv = (pt) => [((pt[0] - p[0]) * ex + (pt[2] - p[2]) * ez) / el / U / 3.5, -pt[1] / U / 3.5];
    emitSurface(facing([[p[0], p[1] - drop, p[2]], [q[0], q[1] - drop, q[2]], [q[0], q[1] + wall, q[2]], [p[0], p[1] + wall, p[2]]], n), 'plinth', [220, 220, 220], uv);
    emitSurface(facing([[p[0], p[1], p[2]], [q[0], q[1], q[2]], [q[0], q[1] + wall, q[2]], [p[0], p[1] + wall, p[2]]], n.map((v) => -v)), 'plinth', [236, 236, 236], uv);
    const t = facing([[p[0], p[1] - drop, p[2]], [q[0], q[1] - drop, q[2]], [q[0], q[1] + 250, q[2]], [p[0], p[1] + 250, p[2]]], n.map((v) => -v));
    for (const tr of roomsNear(p[0] / U, p[2] / U, q[0] / U, q[2] / U, 2)) addTile(tr, { verts: t, flags: TILE_WALL_OPEN, floortype: 0 });
    quays++;
  }
  log(`ground: ${groundCut} hidden triangles under buildings dropped; water: ${deepTris} deep, ${shallowTris} shallow triangles, ${quays} quay pieces`);

  // ---------------- map edge: a construction hoarding all round, so nobody walks off the end of the world
  const EDGE_H = 3.5;
  let edgePieces = 0;
  for (const [p, q, n] of [[[X0, Z0], [X0 + W, Z0], [0, 0, 1]], [[X0 + W, Z0], [X0 + W, Z0 + H], [-1, 0, 0]], [[X0 + W, Z0 + H], [X0, Z0 + H], [0, 0, -1]], [[X0, Z0 + H], [X0, Z0], [1, 0, 0]]]) {
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]), nseg = Math.ceil(len / WALL_SEG);
    for (let k = 0; k < nseg; k++) {
      const A = [p[0] + (q[0] - p[0]) * k / nseg, p[1] + (q[1] - p[1]) * k / nseg], B = [p[0] + (q[0] - p[0]) * (k + 1) / nseg, p[1] + (q[1] - p[1]) * (k + 1) / nseg];
      const gA = hAt(A[0], A[1]), gB = hAt(B[0], B[1]);
      const xA = Math.round(A[0] * U), zA = Math.round(A[1] * U), xB = Math.round(B[0] * U), zB = Math.round(B[1] * U);
      const lo = (g) => Math.round((g - WATER_DROP - 0.3) * U), hi = (g) => Math.round((g + EDGE_H) * U);
      const sOf = (pt) => (Math.hypot(pt[0] / U - p[0], pt[2] / U - p[1])) / 4;
      // one repeat over the whole wall, below-ground part included, so the red band shows only along the top
      const tOf = (pt) => { const atA = pt[0] === xA && pt[2] === zA; return ((atA ? hi(gA) : hi(gB)) - pt[1]) / ((atA ? hi(gA) - lo(gA) : hi(gB) - lo(gB)) || 1) * 0.999; };
      emitSurface(facing([[xA, lo(gA), zA], [xB, lo(gB), zB], [xB, hi(gB), zB], [xA, hi(gA), zA]], n), 'barrier', [236, 236, 236], (pt) => [sOf(pt), tOf(pt)]);
      const t = facing([[xA, lo(gA), zA], [xB, lo(gB), zB], [xB, Math.round((gB + 30) * U), zB], [xA, Math.round((gA + 30) * U), zA]], n);
      for (const tr of roomsNear(A[0], A[1], B[0], B[1], 2)) addTile(tr, { verts: t, flags: TILE_WALL, floortype: 0 });
      edgePieces++;
    }
  }
  log(`map edge: ${edgePieces} hoarding pieces`);

  // ---------------- portals between neighbouring rooms (full-height walls of open air)
  let yLo = Infinity, yHi = -Infinity;
  for (const r of rooms) { yLo = Math.min(yLo, r.yMin); yHi = Math.max(yHi, r.yMax); }
  const PY0 = yLo - 500, PY1 = yHi + 3000;
  const portals = [];
  const roomCentre = (n) => [X0 * U + (R(n).rx + 0.5) * RM * U, Z0 * U + (R(n).rz + 0.5) * RM * U];
  const addPortal = (r1, r2, verts) => {
    // the game's normal: -(sum over edges) as in bgBuildTables; room1 must be on its positive side
    let n = [0, 0, 0];
    for (let i = 0; i < verts.length; i++) {
      const a = verts[i], b = verts[(i + 1) % verts.length];
      n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]);
    }
    n = n.map((v) => -v);
    const c = roomCentre(r1);
    const side = (c[0] - verts[0][0]) * n[0] + (c[1] - verts[0][2]) * n[2];
    portals.push(side > 0 ? { room1: r1, room2: r2, verts } : { room1: r2, room2: r1, verts });
  };
  for (let rz = 0; rz < NRZ; rz++) for (let rx = 0; rx < NRX; rx++) {
    const n = 1 + rz * NRX + rx;
    const xa = Math.round((X0 + (rx + 1) * RM) * U), za = Math.round((Z0 + rz * RM) * U), zb = Math.round(Math.min(Z0 + H, Z0 + (rz + 1) * RM) * U);
    if (rx + 1 < NRX) addPortal(n, n + 1, [[xa, PY1, za], [xa, PY1, zb], [xa, PY0, zb], [xa, PY0, za]]);
    const zc = Math.round((Z0 + (rz + 1) * RM) * U), xc = Math.round((X0 + rx * RM) * U), xd = Math.round(Math.min(X0 + W, X0 + (rx + 1) * RM) * U);
    if (rz + 1 < NRZ) addPortal(n, n + NRX, [[xc, PY1, zc], [xd, PY1, zc], [xd, PY0, zc], [xc, PY0, zc]]);
  }

  // ---------------- the light: what is left of the day, and a pool of it under each street lamp. Painted into the
  // corners' colours, so it costs nothing to draw. Lit windows and lamp heads are bright already.
  if (profile.time !== 'day') {
    const selfLit = new Set(Object.keys(STYLES).filter((k) => k === 'glow' || k.endsWith('Lit')).map((k) => STYLE_TEX[k]));
    const REACH = 13, lampCell = new Map();
    for (const l of lamps) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const k = (Math.floor(l.x / REACH) + i) + ',' + (Math.floor(l.z / REACH) + j); if (!lampCell.has(k)) lampCell.set(k, []); lampCell.get(k).push(l); }
    for (const r of rooms) for (const b of r.blocks.values()) {
      if (selfLit.has(b.texture)) continue;
      for (const t of b.tris) for (const v of t) {
        const x = v.x / U, y = v.y / U, z = v.z / U; let g = 0;
        for (const l of lampCell.get(Math.floor(x / REACH) + ',' + Math.floor(z / REACH)) || []) { const d2 = ((x - l.x) ** 2 + (z - l.z) ** 2 + ((y - l.y) * 0.5) ** 2) / (REACH * REACH); if (d2 < 1) g += (1 - d2) * (1 - d2); }
        g = Math.min(1, g) * profile.lamp;
        v.c = v.c.map((c, i) => Math.max(0, Math.min(255, Math.round(c * (profile.ambient[i] + g * [0.95, 0.76, 0.46][i])))));
      }
    }
  }

  // ---------------- finish rooms
  const bgRooms = rooms.map((r) => ({ light: profile.light, pos: r.pos, yRange: [Math.min(r.yMin, r.pos[1]) - 200, Math.max(r.yMax, r.pos[1]) + 2500], blocks: [...r.blocks.values()] }));
  const stats = { roofs: roofs.map(({ b, steps, land }) => ({ x0: b.x0, x1: b.x1, z0: b.z0, z1: b.z1, top: b.top, steps: [...steps, land] })), rooms: rooms.length, portals: portals.length, buildings: blds.length, wallTiles, textures: textures.length,
    tris: bgRooms.reduce((s, r) => s + r.blocks.reduce((t, b) => t + b.tris.length, 0), 0), tiles: tileRooms.reduce((s, t) => s + t.length, 0), pads: pads.length };
  log(`level: ${stats.rooms} rooms, ${stats.portals} portals, ${stats.buildings} buildings, ${stats.tris} triangles, ${stats.tiles} collision tiles, ${stats.pads} pads, ${stats.textures} textures`);
  return {
    level: { rooms: bgRooms, portals, tileRooms,
      sky: { far: Math.round(Math.max(30000, Math.hypot(W, H) * U * 1.6)), cloudY: Math.round(yHi + 6000), sky: profile.sky, clouds: profile.clouds, fog: profile.fog }, music: [profile.music, profile.sound], pads: { pads, waypoints, waygroups: wgs }, setup: { spawnPads, weaponPads, ammoPads, hillPads, casePads } },
    textures, stats,
  };
}
