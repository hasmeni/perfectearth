// Forest masses as one canopy: where the photo (or the map) shows a closed forest, a lumpy blanket of
// foliage rises over it -- low at the forest edge, the full canopy height inside, bumps where the photo's
// crowns are bright -- textured with the trees' leaf texture, coloured from the photo's canopy and lit by the
// shared sun. Single trees (vegetation.js) stand along its edge. Collision: the blanket is solid (its edges
// are steep walls, its top a floor Mario can run across like treetops).
//   buildForest(G.forest, { P, scene, light, region, meshY, emit(tri), collide(tri) }) -> { tris }
import { balancedImage, balancedSampler } from './photofix.js';

const CANOPY_H = { rainforest: 26, savanna: 9, desert: 6, steppe: 9, mediterranean: 11, temperate: 18, boreal: 16, tundra: 4, alpine: 17, ice: 4 };

const H = (x, z) => { let h = Math.imul(Math.round(x) | 0, 73856093) ^ Math.imul(Math.round(z) | 0, 19349663); h ^= h >>> 13; h = Math.imul(h, 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

// card(p, facing, size, colour, height) -> triangles: vegetation.js' leaf card (makeVegetation().forestCard)
export function buildForest(F, { P, scene, light, region, meshY, emit, collide, maxTris = 7000, card = null, emitCard = null }) {
  if (!F) return { tris: 0 };
  const C = region.climate || {};
  const U = P.U;
  const img = balancedImage(scene);
  const S = balancedSampler(scene);
  const pxPerM = img.width / scene.sizeMeters.w;
  // (in towns: parks and gardens, not jungle -- a lower canopy that rises gently from its rim)
  const crownH = Math.min(CANOPY_H[C.biome] ?? 15, region.urban ? 14 : 99);
  const riseM = region.urban ? 11 : 6;
  const conifer = ['boreal', 'alpine'].includes(C.biome);
  // a coarser grid when the forest is big (the triangle budget)
  let cells = 0; for (const v of F.mask) cells += v;
  const step = Math.max(1, Math.ceil(Math.sqrt((cells * 2) / maxTris)));
  const nx = Math.ceil(F.nx / step) + 1, nz = Math.ceil(F.nz / step) + 1, G = F.cell * step;
  const inF = (i, j) => { // node (i, j) of the coarse grid: inside distance (m), -1 outside
    const fi = Math.min(F.nx - 1, i * step), fj = Math.min(F.nz - 1, j * step);
    return F.mask[fj * F.nx + fi] ? F.dist[fj * F.nx + fi] : -1;
  };
  const photo = (x, z, r) => S.sample((x + scene.sizeMeters.w / 2) * pxPerM, (z + scene.sizeMeters.h / 2) * pxPerM, Math.max(1, r * pxPerM));
  // node heights (units) and colours
  const node = new Map();
  const nodeAt = (i, j) => {
    const key = j * nx + i;
    if (node.has(key)) return node.get(key);
    const xm = F.X0 + i * G, zm = F.Z0 + j * G;
    const d = inF(i, j);
    // the nodes on the rim sit on the ground; inside: rising over ~6 m to the canopy, lumpy
    const pc = photo(xm, zm, G * 0.8), l = (pc[0] + pc[1] + pc[2]) / 3;
    const bump = 0.82 + 0.3 * Math.max(-1, Math.min(1, (l - 70) / 50)) + 0.12 * Math.sin(xm * 0.37 + zm * 0.23) * Math.sin(zm * 0.41 - xm * 0.17);
    const rise = d < 0 ? 0 : Math.min(1, Math.pow(Math.max(0, d) / riseM, 0.75));
    const xU = Math.round(xm * U), zU = Math.round(zm * U);
    const g = meshY(xU, zU);
    const y = Math.round(g + (d < 0 ? -30 : crownH * U * rise * bump));
    // canopy colour: the photo's crowns, normalised to a healthy foliage brightness
    const base = conifer ? C.palette.conifer : C.palette.leaf;
    const bl = (base[0] + base[1] + base[2]) / 3, pl = Math.max(20, (pc[0] + pc[1] + pc[2]) / 3);
    const green = pc[1] >= pc[0] * 0.95;
    const col = base.map((v, q) => v * 0.5 + (green ? (pc[q] / pl) * bl * 0.5 * (0.9 + 0.25 * (l - 60) / 60) : v * 0.5));
    const n = { x: xU, y, z: zU, col, d, g };
    node.set(key, n);
    return n;
  };
  const cellIn = (i, j) => inF(i, j) >= 0 && inF(i + 1, j) >= 0 && inF(i, j + 1) >= 0 && inF(i + 1, j + 1) >= 0 ? true
    : inF(i, j) > 0 || inF(i + 1, j) > 0 || inF(i, j + 1) > 0 || inF(i + 1, j + 1) > 0;
  const TS = 64, rep = 3; // leaf texture: one repeat per ~3 m
  let tris = 0;
  const hy = (n) => Math.max(1, n.y - n.g);
  const V = (n, nrm) => {
    const s = light.shade(nrm, { ao: 0.55 + 0.45 * Math.min(1, hy(n) / (crownH * U)) });
    const c = n.col.map((v, q) => Math.max(0, Math.min(255, Math.round(v * s[q] * 1.3))));
    // (skewed planar mapping: the steep rim gets the leaves too, no vertical streaks)
    return { x: n.x, y: n.y, z: n.z, s: (((n.x + n.z * 0.45) / U) / rep) * TS, t: (((n.z - n.y * 0.9) / U) / rep) * TS, r: c[0], g: c[1], b: c[2], a: 255 };
  };
  const nrmOf = (a, b, c) => {
    const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z, vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
    let n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    if (n[1] < 0) n = n.map((v) => -v);
    const l = Math.hypot(...n) || 1;
    return n.map((v) => v / l);
  };
  // smooth node normals (from the neighbours' heights) and one uv origin per block of 4 x 4 cells: shared vertices
  // (a per-triangle normal / uv origin gave 3 vertices per triangle: 1211 vertices for 378 triangles in a view)
  const nodeN = (i, j) => {
    const a = nodeAt(Math.max(0, i - 1), j), b = nodeAt(Math.min(nx - 1, i + 1), j), c = nodeAt(i, Math.max(0, j - 1)), d = nodeAt(i, Math.min(nz - 1, j + 1));
    const dx = (b.y - a.y) / Math.max(1, b.x - a.x), dz = (d.y - c.y) / Math.max(1, d.z - c.z);
    const l = Math.hypot(dx, 1, dz);
    return [-dx / l, 1 / l, -dz / l];
  };
  const blocks = new Map();
  for (let j = 0; j + 1 < nz; j++) for (let i = 0; i + 1 < nx; i++) {
    if (!cellIn(i, j)) continue;
    const ids = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
    const ns = ids.map(([a, b]) => nodeAt(a, b));
    if (ns.every((n) => n.d < 0)) continue;
    const vs = ns.map((n, k) => V(n, nodeN(...ids[k])));
    const key = `${i >> 2},${j >> 2}`;
    if (!blocks.has(key)) blocks.set(key, { s: Infinity, t: Infinity, tris: [] });
    const B = blocks.get(key);
    for (const [p, q, r] of [[0, 1, 2], [0, 2, 3]]) {
      if (ns[p].d < 0 && ns[q].d < 0 && ns[r].d < 0) continue;
      B.tris.push([vs[p], vs[q], vs[r]]);
      for (const v of [vs[p], vs[q], vs[r]]) { B.s = Math.min(B.s, v.s); B.t = Math.min(B.t, v.t); }
    }
  }
  for (const B of blocks.values()) {
    const s0 = Math.floor(B.s / TS) * TS, t0 = Math.floor(B.t / TS) * TS;
    const local = new Map();
    const loc = (v) => { if (!local.has(v)) local.set(v, { ...v, s: v.s - s0, t: v.t - t0 }); return local.get(v); };
    for (const tri of B.tris) {
      // (s10.5 holds +-1024 texels: a block on a cliff can span more -- such triangles get their own origin)
      const far = tri.some((v) => v.s - s0 > 1000 || v.t - t0 > 1000);
      // (a coarse far-grid triangle down a cliff can span more than that on its own: its leaves are squeezed to fit)
      const vs = far ? (() => {
        const a = Math.floor(Math.min(...tri.map((v) => v.s)) / TS) * TS, b = Math.floor(Math.min(...tri.map((v) => v.t)) / TS) * TS;
        const k = Math.min(1, 1000 / Math.max(1, ...tri.map((v) => Math.max(v.s - a, v.t - b))));
        return tri.map((v) => ({ ...v, s: (v.s - a) * k, t: (v.t - b) * k }));
      })() : tri.map(loc);
      emit(vs);
      collide(vs.map((v) => [v.x, v.y, v.z]));
      tris++;
    }
  }
  // leaf cards (vegetation.js' atlas, alpha layer): a skirt of foliage along the rim (the blanket's edge reads as the
  // crowns of the edge trees, not a green wall) and tufts of crowns poking out of the canopy top (a broken skyline)
  let cards = 0;
  if (emitCard && card) {
    const rimSeen = new Set();
    for (let j = 0; j + 1 < nz; j++) for (let i = 0; i + 1 < nx; i++) {
      if (!cellIn(i, j)) continue;
      const a = nodeAt(i, j);
      // rim: an inside node next to an outside one
      for (const [di, dj] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= nx || jj >= nz) continue;
        const b = nodeAt(ii, jj);
        if (!(a.d >= 0 && b.d < 0)) continue;
        const key = `${i},${j},${di},${dj}`;
        if (rimSeen.has(key) || H(a.x + di, a.z + dj) > 0.85) continue;
        rimSeen.add(key);
        const out = [di, 0, dj], g = a.g, hh = crownH * U * (0.5 + 0.25 * H(a.x, a.z + 1));
        const p = [a.x + di * G * U * 0.35, g + hh * 0.62, a.z + dj * G * U * 0.35];
        cards += card(p, [out[0] + (H(a.x, a.z) - 0.5) * 0.8, 0.15, out[2] + (H(a.z, a.x) - 0.5) * 0.8], Math.max(G * U * 1.5, hh * 0.85), a.col, hh);
      }
      // the canopy top: every few cells a crown tuft (two crossed cards)
      if (a.d > riseM * 0.8 && H(a.x * 0.7, a.z * 1.3) < 0.16) {
        const sz = crownH * U * (0.35 + 0.2 * H(a.z, a.x * 0.3));
        const p = [a.x, a.y + sz * 0.22, a.z];
        const yaw = H(a.x, a.z * 2) * Math.PI;
        cards += card(p, [Math.cos(yaw), 0.35, Math.sin(yaw)], sz, a.col, sz);
        cards += card(p, [-Math.sin(yaw), 0.35, Math.cos(yaw)], sz, a.col, sz);
      }
    }
  }
  return { tris, step, cells, cards };
}
