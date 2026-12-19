// The level model -> LEVEL BLOB (docs/ARCHITECTURE.md): header, chunk table, objects, water boxes,
// collision, textures, vertices and F3DEX2 display lists, all in segment 0x0E.
import { Segment } from './seg.js';
import { DL, G, COMBINE, RENDER_MODES, RM_FOG_SHADE_A, FMT, SIZ, TX, LAYER, log2 } from './gbi.js';
import { sm64Normal } from './terrain.js';
import { computePvs } from './pvs.js';
import { emitMapRam } from './minimap.js';

export const BLOB_VERSION = 2; // 2: 24-byte chunks with page numbers, the page table (streaming)
export const PAGE_SEGMENT = 0x0D;
export const HEADER_SIZE = 0x80;
export const HEADER_SIZE_V3 = 0x100; // version 3: + the PVS pointer at 0x80 (pvs.js)
const VBATCH = 32;           // F3DEX2's vertex buffer
const SURFACE_DEATH_PLANE = 0x0A;
const DEFAULT_GEOM = G.ZBUFFER | G.SHADE | G.SHADING_SMOOTH | G.CULL_BACK | G.LIGHTING;
const OWNED_GEOM = G.ZBUFFER | G.SHADE | G.SHADING_SMOOTH | G.CULL_BOTH | G.FOG | G.LIGHTING | G.TEXTURE_GEN | G.TEXTURE_GEN_LINEAR;

// model: from compileLevel. env: { name, sky, fogColor, fogNear, fogFar, music, viewDistance,
//   streaming (default true), pageBytes (target page size), pageCell (units), residentTexBudget (bytes) }
// (model.view = { viewDistance, fogNear, fogFar } from level.js gives the defaults; env wins)
//
// Streaming (blob version 2): the blob is a RAM part (header, tables, collision, objects, water,
// shared textures, sky) that the base copies into RAM as segment 0x0E, followed in the ROM by PAGES.
// A page holds the display lists, vertices and own textures of a few chunks of one map cell; the base
// DMAs it into its RAM page cache when one of those chunks is about to be drawn and points segment 0x0D
// at it. Textures used by several pages stay in the RAM part (as long as residentTexBudget allows),
// the others are copied into every page that uses them.
export function encodeBlob(model, envIn = {}) {
  const env = { ...(model.view || {}) };
  for (const [k, v] of Object.entries(envIn || {})) if (v !== undefined) env[k] = v;
  const s = new Segment(0x0E, 1 << 22);
  const streaming = env.streaming !== false;
  const pageTarget = env.pageBytes ?? 96 * 1024;
  const pageCell = env.pageCell ?? 2400;
  const residentTexBudget = env.residentTexBudget ?? 1400000;
  // RSP box tests (G_CULLDL) in front of compact blocks of a chunk's triangles: false = off
  // (tileTris: a box test also in front of small textured groups and their texture load -- measured worse in ares
  // (+4 ms Bergen roof: the box's G_VTX costs more than the load), so off; docs/knowledge/engineering/perf.md)
  const cull = env.cullBlocks === false ? null : { minTris: 16, maxTris: 48, minSize: 500, tileTris: Infinity, ...(typeof env.cullBlocks === 'object' ? env.cullBlocks : {}) };
  // view distance: every chunk is culled beyond it (lodFar, horizontal distance to its box) and the
  // fog is complete before it (also at the screen's edges, where the depth is ~0.85 of the distance)
  const view = env.viewDistance ?? 15000;
  const viewLod = Math.min(255, Math.ceil(view / 256));
  // fog positions on the base's depth scale (frustum near 100, far 32000)
  const fogPos = (d, n = 100, f = 32000) => Math.round(500 * ((f + n) / (f - n) - (2 * f * n) / ((f - n) * Math.max(n + 1, d)) + 1));
  const fog = env.fog !== false ? { color: env.fogColor || (model.sky && model.sky.fog) || [196, 214, 236], near: env.fogNear ?? fogPos(view * (env.fogNearK ?? 0.3)), far: env.fogFar ?? Math.min(1000, fogPos(view * (env.fogFarK ?? 0.8))) } : null;
  if (fog && fog.far <= fog.near) fog.far = fog.near + 1;

  // ---- header (filled at the end); version 3 when the blob carries a PVS (env.pvs, pvs.js)
  const withPvs = !!env.pvs;
  // moving textures (water.js) and the map (minimap.js, its pointer at 0x8C): header v3 too
  const scrolls = (model.scrolls || []).slice(0, 32);
  const v3 = withPvs || scrolls.length > 0 || !!model.map;
  s.label('header').zeros(v3 ? HEADER_SIZE_V3 : HEADER_SIZE);

  // ---- collision first (vertex welding tells us the surface count)
  const col = encodeCollision(s, model);

  // ---- objects
  s.align(8).label('objects');
  if (model.objects.length > 200) model.objects.length = 200;
  for (const o of model.objects) s.u16(o.type).s16(o.x).s16(o.y).s16(o.z).s16(o.yaw).u16(o.param || 0);
  // ---- water boxes (also inside the collision data, so the stock loader sets them up)
  s.align(8).label('water');
  for (const w of model.waterBoxes) s.s16(w.x0).s16(w.z0).s16(w.x1).s16(w.z1).s16(w.y).s16(w.type || 0);
  // ---- the map for the radar and the pause screen (minimap.js): its RAM part here, its ROM part after the pages
  const placeMap = model.map ? emitMapRam(s, model.map) : null;

  const texInfo = new Map(model.textures);
  const unitBytes = (label) => { const t = texInfo.get(label); return t ? t.bytes.length + (t.palette ? t.palette.length + 8 : 0) + 8 : 0; };

  // ---- chunks -> pieces: quantised vertices + batches per material, split so a piece fits a page
  const stats = { vertices: 0, triangles: 0, dlBytes: 0, vtxBytes: 0, textureLoads: 0, chunks: 0 };
  const pieces = [];
  for (const c of model.chunks.values()) {
    const sortKey = (mk) => { const m = model.materials.get(mk); return `${m.pal || ''}|${m.detail || ''}|${m.tex}`; };
    const groups = [...c.groups.entries()].sort((a, b) => sortKey(a[0]).localeCompare(sortKey(b[0])));
    // (env.lodScale: every LOD distance x k -- film ROMs for the promo, where the frame rate does not matter)
    const lk = env.lodScale || 1, cFar = c.lodFar ? Math.min(255, Math.round(c.lodFar * lk)) : 0;
    const lodFar = fog || env.viewDistance ? Math.min(cFar || 255, viewLod) : cFar;
    const lodNear = Math.max(0, Math.min(255, Math.round((c.lodNear || 0) * lk)));
    let cur = null;
    const flush = () => { if (cur && cur.draws.length) pieces.push(cur); cur = null; };
    const open = () => { cur = { src: c.name, layer: c.layer, lodFar, lodNear, draws: [], units: new Set(), bytes: 0, x0: Infinity, y0: Infinity, z0: Infinity, x1: -Infinity, y1: -Infinity, z1: -Infinity }; };
    for (const [mk, tris] of groups) {
      const m = model.materials.get(mk);
      const t = m.tex ? texInfo.get(m.tex) : null;
      const units = [m.tex, m.pal, m.detail].filter((l) => l && texInfo.has(l));
      const ids = new Map(), unique = [], tri3 = [];
      for (const tri of tris) {
        const idx = tri.map((v) => {
          const vv = quantVtx(v, t);
          const k = `${vv.x},${vv.y},${vv.z},${vv.s},${vv.t},${vv.r},${vv.g},${vv.b},${vv.a}`;
          if (!ids.has(k)) { ids.set(k, unique.length); unique.push(vv); }
          return ids.get(k);
        });
        if (idx[0] === idx[1] || idx[1] === idx[2] || idx[0] === idx[2]) continue;
        tri3.push(idx);
      }
      if (!tri3.length) continue;
      // batches, cut into parts of at most ~half a page of geometry (one material can be big); the triangles
      // first split into compact blocks, each drawn behind its own box test on the RSP (cullBlocks)
      const blocks = cull ? cullBlocks(tri3, unique, cull) : [{ tris: tri3, box: null }];
      let part = null;
      const partBytes = (p) => p.verts.length * 16 + p.batches.reduce((a, b) => a + 8 + 4 * b.tris.length, 0) + 200 + p.blocks.length * 200;
      const unitCost = (pc) => units.reduce((a, l) => a + (pc.units.has(l) ? 0 : unitBytes(l)), 0);
      const emitPart = () => {
        if (!part || !part.batches.length) return;
        const geo = partBytes(part);
        if (!cur) open();
        if (cur.draws.length && cur.bytes + geo + unitCost(cur) > pageTarget) { flush(); open(); }
        cur.bytes += geo + unitCost(cur);
        for (const l of units) cur.units.add(l);
        const blocksOn = part.blocks.some((b) => b.box);
        // (a small textured group: its own box, for the box test in front of its texture load)
        let tileBox = null;
        if (cull && !blocksOn && t && part.tris >= cull.tileTris) {
          tileBox = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
          for (const v of part.verts) { tileBox[0] = Math.min(tileBox[0], v.x - 2); tileBox[1] = Math.min(tileBox[1], v.y - 2); tileBox[2] = Math.min(tileBox[2], v.z - 2); tileBox[3] = Math.max(tileBox[3], v.x + 2); tileBox[4] = Math.max(tileBox[4], v.y + 2); tileBox[5] = Math.max(tileBox[5], v.z + 2); }
          tileBox = tileBox.map((v) => Math.max(-32768, Math.min(32767, v)));
        }
        cur.draws.push({ m, t, mk, verts: part.verts, batches: part.batches, tris: part.tris, blocks: blocksOn ? part.blocks : null, tileBox });
        for (const v of part.verts) {
          cur.x0 = Math.min(cur.x0, v.x); cur.y0 = Math.min(cur.y0, v.y); cur.z0 = Math.min(cur.z0, v.z);
          cur.x1 = Math.max(cur.x1, v.x); cur.y1 = Math.max(cur.y1, v.y); cur.z1 = Math.max(cur.z1, v.z);
        }
        part = null;
      };
      for (const blk of blocks) {
        if (!part) part = { verts: [], batches: [], tris: 0, blocks: [] };
        const from = part.batches.length;
        for (const b of batchTriangles(blk.tris, VBATCH)) {
          part.batches.push({ start: part.verts.length, n: b.verts.length, tris: b.tris });
          for (const id of b.verts) part.verts.push(unique[id]);
          part.tris += b.tris.length;
        }
        part.blocks.push({ box: blk.box, from, to: part.batches.length });
        if (partBytes(part) > pageTarget / 2) emitPart();
      }
      emitPart();
    }
    flush();
  }

  // the pieces of one chunk (a big chunk is cut to fit pages) keep the chunk's whole box: the base's distance
  // tests (lodFar / lodNear) then hand a near chunk over to its far version at the same distance for every
  // piece -- with the pieces' own smaller boxes a near piece could stop before its far version starts (a hole)
  {
    const box = new Map();
    for (const p of pieces) {
      const b = box.get(p.src);
      if (!b) box.set(p.src, { x0: p.x0, y0: p.y0, z0: p.z0, x1: p.x1, y1: p.y1, z1: p.z1 });
      else for (const k of ['x0', 'y0', 'z0']) b[k] = Math.min(b[k], p[k]);
      if (b) for (const k of ['x1', 'y1', 'z1']) b[k] = Math.max(b[k], p[k]);
    }
    for (const p of pieces) Object.assign(p, box.get(p.src));
  }

  // ---- pages: pieces of one map cell (and the same distance limits) together, up to pageTarget
  const pages = [];
  if (streaming) {
    const cells = new Map();
    for (const p of pieces) {
      const cx = Math.floor(((p.x0 + p.x1) / 2 + 32768) / pageCell), cz = Math.floor(((p.z0 + p.z1) / 2 + 32768) / pageCell);
      const key = `${cx}_${cz}|${p.lodFar}|${p.lodNear}`;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(p);
    }
    for (const list of cells.values()) {
      let pg = null;
      for (const p of list) {
        const extra = p.bytes - [...p.units].reduce((a, l) => a + (pg && pg.units.has(l) ? unitBytes(l) : 0), 0);
        if (pg && pg.bytes + extra > pageTarget) pg = null;
        if (!pg) { pg = { pieces: [], units: new Set(), bytes: 0, x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity }; pages.push(pg); }
        pg.pieces.push(p); pg.bytes += extra;
        for (const l of p.units) pg.units.add(l);
        p.page = pg;
        pg.x0 = Math.min(pg.x0, p.x0); pg.z0 = Math.min(pg.z0, p.z0); pg.x1 = Math.max(pg.x1, p.x1); pg.z1 = Math.max(pg.z1, p.z1);
      }
    }
  }
  pages.forEach((pg, i) => { pg.index = i + 1; });

  // ---- which textures stay in RAM: everything that no page uses (sky, ...) and, within the budget,
  // the ones used by the most pages (at least 3); the rest is copied into the pages that use them
  const usedBy = new Map();
  for (const pg of pages) for (const l of pg.units) usedBy.set(l, (usedBy.get(l) || 0) + 1);
  const resident = new Set();
  for (const l of texInfo.keys()) if (!usedBy.has(l)) resident.add(l);
  let residentTexBytes = 0;
  // env.ramLimit: what the RAM part + the collision pools may take in all (base: ramBudget - minPageCache)
  let texRoom = residentTexBudget;
  if (env.ramLimit) {
    let fixed = s.n + 48 * col.surfaceCount + 8 * col.cellNodes + 24 * pieces.length + 16 * pages.length + 4096;
    for (const l of resident) fixed += unitBytes(l);
    texRoom = Math.max(0, Math.min(texRoom, env.ramLimit - fixed));
  }
  const shared = [...usedBy.entries()].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1] || unitBytes(a[0]) - unitBytes(b[0]));
  for (const [l] of shared) {
    if (residentTexBytes + unitBytes(l) > texRoom) continue;
    resident.add(l); residentTexBytes += unitBytes(l);
  }

  // ---- textures in RAM
  const emitUnit = (seg, label) => {
    const t = texInfo.get(label);
    // (an entry with fmt 'tlut' is a palette shared by several CI textures: materials name it in `pal`)
    seg.align(8).label(label).bytes(t.bytes);
    if (t.palette) seg.align(8).label(`${label}_pal`).bytes(t.palette);
  };
  for (const label of texInfo.keys()) if (resident.has(label)) emitUnit(s, label);

  // ---- moving textures (header v3, e64.h struct E64Scroll): per slot a display list the water's display lists call
  // after their texture load -- the tile sizes of tile 0 and tile 1, whose corners the base moves every frame
  if (scrolls.length) {
    scrolls.forEach((sc, k) => {
      s.align(8).label(`scroll_${k}`);
      for (const [tile, l] of [[0, sc.tile0], [1, sc.tile1 || sc.tile0]]) s.u32((0xF2000000) >>> 0).u32((((tile & 7) << 24) | ((((l.ws || 32) - 1) << 2 & 0xFFF) << 12) | (((l.wt || 32) - 1) << 2 & 0xFFF)) >>> 0);
      s.u32(0xDF000000).u32(0);
    });
    s.align(8).label('scrolls');
    scrolls.forEach((sc, k) => {
      for (const [i, l] of [[0, sc.tile0], [1, sc.tile1 || sc.tile0]]) {
        s.ref(`scroll_${k}`, i * 8);
        s.s16(Math.round(l.ds || 0)).s16(Math.round(l.dt || 0)).u16(l.ws || 32).u16(l.wt || 32);
      }
    });
  }

  // ---- the sky: a SKY2 descriptor (sky.js: CI8 tiles + one TLUT, drawn as texture rectangles; G3) or SM64's own
  // skybox order (80 segmented addresses of 32x32 RGBA16 tiles)
  const sky2 = model.sky && model.sky.sky2;
  if (sky2) {
    s.align(8).label('skylist');
    s.u32(0x534B5932).u8(sky2.cols).u8(sky2.rows).u8(sky2.tw).u8(sky2.th).u8(1).u8(sky2.elTop || 120).u8(sky2.elRow || 30).u8(sky2.strips || (sky2.rows > 8 ? 2 : 3));
    s.ref(sky2.tlut);
    for (const l of sky2.list) s.ref(l);
  } else if (model.sky && model.sky.list && model.sky.list.length === 80) {
    s.align(8).label('skylist');
    for (const l of model.sky.list) s.ref(l);
  }

  // ---- display lists: in the RAM part (pieces without a page) or in their page
  const texOf = (l) => texInfo.get(l);
  let ci = 0;
  const emitPiece = (seg, p) => {
    const name = `c${ci++}`;
    const draws = [];
    for (const [di, d] of p.draws.entries()) {
      // (one material can be cut into several parts of the same piece: the index keeps the labels apart)
      const vname = `${name}_${di}_${d.mk}_v`;
      seg.align(16).label(vname);
      for (const v of d.verts) seg.s16(v.x).s16(v.y).s16(v.z).u16(0).s16(v.s).s16(v.t).u8(v.r).u8(v.g).u8(v.b).u8(v.a);
      // the blocks' boxes: 8 corners each, right after the geometry (cullBlocks)
      if (d.tileBox) {
        const [x0, y0, z0, x1, y1, z1] = d.tileBox;
        for (const [x, y, z] of [[x0, y0, z0], [x1, y0, z0], [x0, y1, z0], [x1, y1, z0], [x0, y0, z1], [x1, y0, z1], [x0, y1, z1], [x1, y1, z1]]) seg.s16(x).s16(y).s16(z).u16(0).s16(0).s16(0).u32(0xFFFFFFFF);
      }
      if (d.blocks) {
        for (const b of d.blocks) {
          if (!b.box) continue;
          const [x0, y0, z0, x1, y1, z1] = b.box;
          for (const [x, y, z] of [[x0, y0, z0], [x1, y0, z0], [x0, y1, z0], [x1, y1, z0], [x0, y0, z1], [x1, y0, z1], [x0, y1, z1], [x1, y1, z1]]) seg.s16(x).s16(y).s16(z).u16(0).s16(0).s16(0).u32(0xFFFFFFFF);
        }
      }
      stats.vertices += d.verts.length;
      stats.vtxBytes += d.verts.length * 16;
      stats.triangles += d.tris;
      draws.push({ m: d.m, t: d.t, vname, batches: d.batches, blocks: d.blocks, tileBox: d.tileBox, nverts: d.verts.length, dlName: `${name}_${di}` });
    }
    p.dlName = `${name}_dl`;
    seg.align(8).label(p.dlName);
    const at = seg.n;
    stats.textureLoads += emitDisplayList(seg, p.layer, draws, fog, texOf);
    stats.dlBytes += seg.n - at;
    stats.chunks++;
  };
  for (const p of pieces) if (!p.page) emitPiece(s, p);
  let maxPage = 0, pagedBytes = 0;
  for (const pg of pages) {
    const ps = new Segment(PAGE_SEGMENT, 1 << 16).setExt(s);
    for (const label of texInfo.keys()) if (pg.units.has(label) && !resident.has(label)) emitUnit(ps, label);
    for (const p of pg.pieces) emitPiece(ps, p);
    ps.align(16);
    pg.seg = ps;
  }
  // (the page DLs point into the RAM part too: resolved once all its labels exist)
  for (const pg of pages) {
    pg.bytes = pg.seg.done();
    for (const p of pg.pieces) p.dlAddr = pg.seg.address(p.dlName);
    pg.seg = null;
    maxPage = Math.max(maxPage, pg.bytes.length);
    pagedBytes += pg.bytes.length;
  }

  // a chunk drawn only beyond lodNear (the far version of something nearer) stays drawn inside it while
  // the page of the near version is not in RAM yet: altPage = that page
  for (const p of pieces) {
    if (!p.lodNear || !p.page) continue;
    let best = null, bestA = 0;
    for (const q of pieces) {
      if (q === p || !q.page || q.layer !== p.layer || q.lodNear || q.lodFar > p.lodNear) continue;
      const a = Math.max(0, Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0)) * Math.max(0, Math.min(p.z1, q.z1) - Math.max(p.z0, q.z0));
      if (a > bestA) { bestA = a; best = q.page; }
    }
    p.altPage = best ? best.index : 0;
  }
  // landmark LOD chains (lmplace.js: lm_ near, lmm_ mid, lmf_ far, lmi_ impostor) have more than two tiers: a far or
  // impostor tier standing in for an unloaded page of some other chunk (an overlapping scene chunk, or the near
  // tier, which nobody wants while the camera is in the mid band) was drawn together with the tier that covers the
  // camera's band: ghost silhouettes of the far mesh / the impostor cards round the real model. The mid tier stands
  // in only for its own landmark's near tier; far and impostor tiers never stand in (a frame of pop-in while a page
  // streams beats a second copy of the model).
  landmarkAltPages(pieces);

  // ---- the PVS (v3): which chunks each map cell can see (pvs.js), in the RAM part
  let pvs = null;
  if (withPvs) {
    pvs = computePvs(pieces.map((p) => ({ x0: p.x0, z0: p.z0, x1: p.x1, z1: p.z1, y0: p.y0, y1: p.y1 })), model.collision, model.extent,
      { ...(typeof env.pvs === 'object' ? env.pvs : {}), log: env.log || (() => {}) });
    s.align(8).label('pvs');
    s.s16(pvs.x0).s16(pvs.z0).u16(pvs.cell).u16(pvs.nx).u16(pvs.nz).u16(pvs.bytesPerCell).u16(pieces.length).u16(pvs.levels);
    for (const v of pvs.eyeMax) s.s16(v);
    s.bytes(pvs.bits);
  }

  // ---- chunk table (24 bytes each, e64.h struct E64Chunk)
  s.align(8).label('chunks');
  for (const c of pieces) {
    s.s16(clamp16(c.x0)).s16(clamp16(c.z0)).s16(clamp16(c.x1)).s16(clamp16(c.z1)).s16(clamp16(c.y0)).s16(clamp16(c.y1));
    s.u8(c.layer).u8(Math.min(255, c.lodFar)).u8(c.lodNear).u8(chunkKind(c.src));
    if (c.page) s.u32(c.dlAddr); else s.ref(c.dlName);
    s.u16(c.page ? c.page.index : 0).u16(c.altPage || 0);
  }
  // ---- page table (16 bytes each: offset from the blob's start in the ROM, size, xz box)
  s.align(8).label('pages');
  const pageTableAt = s.n;
  for (const pg of pages) s.u32(0).u32(pg.bytes.length).s16(clamp16(pg.x0)).s16(clamp16(pg.z0)).s16(clamp16(pg.x1)).s16(clamp16(pg.z1));
  s.align(16);
  const totalSize = s.n;
  let at = totalSize;
  pages.forEach((pg, i) => { pg.offset = at; s.put32(pageTableAt + i * 16, at); at += pg.bytes.length; });
  at = (at + 15) & ~15;
  const mapRom = placeMap ? placeMap(at) : null, mapRomAt = at;
  if (mapRom) at += mapRom.length;
  const imageSize = at;

  // ---- header
  const h = 0;
  const put8 = (o, v) => { s.buf[h + o] = v & 0xFF; };
  s.put32(0x00, 0x4536344C); // "E64L"
  s.put32(0x04, v3 ? 3 : BLOB_VERSION);
  if (pvs) s.refAt(0x80, 'pvs');
  if (scrolls.length) { s.refAt(0x84, 'scrolls'); s.put32(0x88, scrolls.length * 2); }
  if (mapRom) s.refAt(0x8C, 'map');
  s.put32(0x08, totalSize);
  s.refAt(0x0C, 'chunks'); s.put32(0x10, pieces.length);
  s.refAt(0x14, 'collision'); s.put32(0x18, col.surfaceCount);
  s.refAt(0x1C, 'objects'); s.put32(0x20, model.objects.length);
  s.put16(0x24, model.spawn.x); s.put16(0x26, model.spawn.y); s.put16(0x28, model.spawn.z); s.put16(0x2A, model.spawn.yaw);
  const sky = env.sky || (model.sky ? [...model.sky.zenith, 255] : [140, 186, 236, 255]);
  if (sky2 || (model.sky && model.sky.list && model.sky.list.length === 80)) s.refAt(0x48, 'skylist');
  sky.forEach((v, i) => put8(0x2C + i, v));
  const fc = fog ? [...fog.color, 255] : [0, 0, 0, 0];
  fc.forEach((v, i) => put8(0x30 + i, v));
  s.put16(0x34, fog ? fog.near : 0); s.put16(0x36, fog ? fog.far : 0);
  s.put16(0x38, Math.min(32767, Math.ceil(model.extent)));
  s.put16(0x3A, col.deathY);
  put8(0x3C, env.music || 0); put8(0x3D, model.terrainSound || 0);
  s.put16(0x3E, model.waterBoxes.length ? 1 : 0);
  if (model.waterBoxes.length) s.refAt(0x40, 'water'); else s.put32(0x40, 0);
  s.put32(0x44, model.waterBoxes.length);
  s.refAt(0x4C, 'pages'); s.put32(0x50, pages.length);
  s.put32(0x54, imageSize); s.put32(0x58, maxPage);
  // the level border's half sizes: the base keeps Mario's centre 50 inside (e64.h borderX/Z)
  if (model.border) s.put32(0x5C, (((Math.min(32767, model.border[0]) & 0xFFFF) << 16) | (Math.min(32767, model.border[1]) & 0xFFFF)) >>> 0);
  const name = String(env.name || 'EARTH 64').replace(/ß/g, 'ss').replace(/[äÄ]/g, 'AE').replace(/[öÖ]/g, 'OE').replace(/[üÜ]/g, 'UE')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31) || 'EARTH 64';
  for (let i = 0; i < name.length; i++) put8(0x60 + i, name.charCodeAt(i));

  const ram = s.done();
  if (ram.length !== totalSize) throw new Error('blob size mismatch');
  const bytes = new Uint8Array(imageSize);
  bytes.set(ram);
  for (const pg of pages) bytes.set(pg.bytes, pg.offset);
  if (mapRom) bytes.set(mapRom, mapRomAt);
  const textureBytes = [...texInfo.keys()].reduce((a, l) => a + unitBytes(l), 0);
  return {
    bytes,
    stats: { ...stats, ...(pvs ? pvs.stats : {}), surfaces: col.surfaceCount, cellNodes: col.cellNodes, ramUse: totalSize + 48 * col.surfaceCount + 8 * col.cellNodes, collisionVerts: col.verts, collisionBytes: col.bytes, deathY: col.deathY,
      blobBytes: totalSize, imageBytes: imageSize, pages: pages.length, maxPage, pagedBytes, residentTexBytes, textureBytes,
      ...(model.map ? { mapRamBytes: model.map.ramBytes, mapRomBytes: mapRom.length } : {}) },
    chunks: pieces.map((c) => ({ x0: c.x0, z0: c.z0, x1: c.x1, z1: c.z1, y0: c.y0, y1: c.y1, layer: c.layer, lodFar: c.lodFar, lodNear: c.lodNear, page: c.page ? c.page.index : 0, altPage: c.altPage || 0, src: c.src })),
  };
}

// a chunk's kind (E64Chunk.flags & 31; the base's test camera can skip kinds to measure what they cost):
// the level.js chunk name's prefix
export const CHUNK_KINDS = ['other', 'g', 'h', 'gs', 'gb', 'b', 'bs', 'bd', 'bt', 'ba', 'bda', 'p', 'pw', 'tf', 'tfa', 't', 'w', 'q', 'l', 'sky', 'gf', 'fo', 'dt', 'ta', 'sg', 'sga', 'sn', 'sna', 'pk', 'pka', 'bm', 'bma', 'bf', 'bsf', 'wf', 'qf', 'fof', 'car', 'carf', 'qd', 'lm', 'lma', 'lmx', 'lmm', 'lmma', 'lmmx', 'lmf', 'lmfa', 'lmfx', 'lmi', 'lmia', 'lmix'];
// (lm*: landmark models, lmplace.js -- near / mid (m) / far (f) / impostor (i), a = alpha layer, x = translucent)
// (the test camera's skipKinds is a 32-bit mask over kind & 31: kinds 30+ alias kinds 0-4 there, and kind 31
// shares bit 31 with the PVS switch; this only affects ares_prof --skip cost attribution, not the game)
// (see encodeBlob: the landmark LOD chains' stand-in pages) pieces: [{ src, layer, lodNear, page: { index } }]
export function landmarkAltPages(pieces) {
  for (const p of pieces) {
    const m = /^lm([mfi])([ax]?)_(.+)$/.exec(p.src || '');
    if (!m || !p.lodNear) continue;
    p.altPage = 0;
    if (m[1] !== 'm') continue;
    const near = pieces.find((q) => q.page && q.src === `lm${m[2]}_${m[3]}`) || pieces.find((q) => q.page && q.src === `lm_${m[3]}`);
    if (near) p.altPage = near.page.index;
  }
}

export function chunkKind(src) {
  const k = CHUNK_KINDS.indexOf(String(src || '').replace(/_.*$/, ''));
  return k > 0 ? k : 0;
}

// wrap mask bits: 0 (none) for a width that is not a power of two (such textures are clamped)
const mask = (n) => ((n & (n - 1)) === 0 ? log2(n) : 0);
const clamp16 = (v) => Math.max(-32768, Math.min(32767, Math.round(v)));

// texture coordinates in s10.5 (texels * 32); colours as bytes
function quantVtx(v, t) {
  const st = (x) => Math.max(-32768, Math.min(32767, Math.round(x * 32)));
  return { x: clamp16(v.x), y: clamp16(v.y), z: clamp16(v.z), s: t ? st(v.s) : 0, t: t ? st(v.t) : 0, r: v.r, g: v.g, b: v.b, a: v.a };
}

// the grey the detail textures are centred on (env colour; 5-bit palette greys sit at +-4, +-12, ...)
export const DETAIL_GREY = 127;

function emitDisplayList(s, layer, draws, fog, texOf) {
  const d = new DL(s);
  const rm = RENDER_MODES[layer] || RENDER_MODES[1];
  let loads = 0;
  d.pipeSync();
  // only the bits this compiler owns (never G_CLIPPING and the other microcode-internal ones)
  d.geometryMode(OWNED_GEOM, G.ZBUFFER | G.SHADE | G.SHADING_SMOOTH | G.CULL_BACK | (fog ? G.FOG : 0));
  d.cycleType(!!fog);
  if (fog) {
    d.renderMode(RM_FOG_SHADE_A, rm[1]);
    d.fogColor(...fog.color, 255);
    d.fogPosition(fog.near, fog.far);
  } else d.renderMode(rm[0], rm[1]);
  d.textureFilterBilerp();
  d.texturePersp();
  let cull = true, lastTex = null, lastCombine = null, lastPrim = null, lastPal = null, lastDetail = null, lastDetailTile = null, lastEnv = null, lastScroll = null;
  if (draws.some(({ m }) => m.detail)) { d.envColor(DETAIL_GREY, DETAIL_GREY, DETAIL_GREY, 255); lastEnv = `${DETAIL_GREY},${DETAIL_GREY},${DETAIL_GREY},255`; }
  const subs = [];
  for (const { m, t, vname, batches, blocks, nverts, dlName, tileBox } of draws) {
    // a detail texture needs the second cycle (fog has it anyway); without fog, plain texture * shade
    const detail = m.detail && fog ? m.detail : null;
    const comb = detail ? 'TEX_DETAIL_FOG' : (m.detail ? 'TEX_SHADE' : m.combine) + (fog ? '_FOG' : '');
    const combine = COMBINE[comb];
    if (!combine) throw new Error(`no combiner ${comb}`);
    if (comb !== lastCombine) { d.pipeSync(); d.combine(combine); lastCombine = comb; }
    if (m.prim) { const k = m.prim.join(',') + (m.lodFrac ? `/${m.lodFrac}` : ''); if (k !== lastPrim) { d.primColor(...m.prim, m.lodFrac || 0); lastPrim = k; } }
    if (m.env) { const k = m.env.join(','); if (k !== lastEnv) { d.envColor(...m.env); lastEnv = k; } }
    const wantCull = m.cull !== false;
    if (wantCull !== cull) { d.geometryMode(G.CULL_BACK, wantCull ? G.CULL_BACK : 0); cull = wantCull; }
    // a small group with a texture of its own (a ground tile): the texture load and the triangles behind one box
    // test -- from a roof most ground tiles near the camera are hidden under it, and every load costs ~9 us
    const boxed = !blocks && tileBox && t && m.tex !== lastTex;
    if (boxed) {
      d.pipeSync();
      if (t.fmt === 'ci8' || t.fmt === 'ci4') {
        d.textureLut(true);
        const pal = m.pal || `${m.tex}_pal`;
        if (pal !== lastPal) { d.loadTlut(pal, t.fmt === 'ci8' ? 256 : 16); lastPal = pal; }
        if (t.fmt === 'ci8' && detail && detail !== lastDetail) {
          const dt = texOf(detail);
          d.loadTile8(detail, FMT.CI, dt.w, dt.h, Math.ceil((t.w * t.h) / 8), 1, m.detailShift || 2);
          lastDetail = detail; lastDetailTile = null; lastScroll = null;
        }
      } else { d.textureLut(false); lastPal = null; }
      if (detail) {
        const k = `${m.detailSL},${m.detailTL}`;
        if (k !== lastDetailTile) {
          const dt = texOf(detail);
          d.setTileSize(1, (m.detailSL || 0) << 2, (m.detailTL || 0) << 2, ((m.detailSL || 0) + dt.w - 1) << 2, ((m.detailTL || 0) + dt.h - 1) << 2);
          lastDetailTile = k;
        }
      }
      const label = `${dlName}_t`;
      d.call(label);
      subs.push({ label, vname, box: nverts, batches, load: (dd) => {
        dd.pipeSync();
        if (t.fmt === 'ci8') dd.loadTextureBlock(m.tex, FMT.CI, SIZ.b8, t.w, t.h, 0, m.cms ?? 0, m.cmt ?? 0, mask(t.w), mask(t.h));
        else if (t.fmt === 'ci4') dd.loadTextureBlock(m.tex, FMT.CI, SIZ.b4, t.w, t.h, 0, m.cms ?? 0, m.cmt ?? 0, mask(t.w), mask(t.h));
        else dd.loadTextureBlock(m.tex, FMT.RGBA, SIZ.b16, t.w, t.h, 0, m.cms ?? 0, m.cmt ?? 0, log2(t.w), log2(t.h));
        dd.texture(0xFFFF, 0xFFFF, 0, 0, true);
      } });
      lastTex = null; // (unknown after the call: the test may have skipped the load)
      loads++;
      continue;
    }
    if (t) {
      if (m.tex !== lastTex) {
        d.pipeSync();
        if (t.fmt === 'ci8') {
          d.textureLut(true);
          const pal = m.pal || `${m.tex}_pal`;
          if (pal !== lastPal) { d.loadTlut(pal, 256); lastPal = pal; }
          if (detail && detail !== lastDetail) {
            // the detail texture sits right after the tile (up to 2 KB together), tile 1
            const dt = texOf(detail);
            d.loadTile8(detail, FMT.CI, dt.w, dt.h, Math.ceil((t.w * t.h) / 8), 1, m.detailShift || 2);
            lastDetail = detail; lastDetailTile = null; lastScroll = null;
          }
          d.loadTextureBlock(m.tex, FMT.CI, SIZ.b8, t.w, t.h, 0, m.cms ?? 0, m.cmt ?? 0, mask(t.w), mask(t.h));
        } else if (t.fmt === 'ci4') {
          d.textureLut(true);
          const pal = m.pal || `${m.tex}_pal`;
          if (pal !== lastPal) { d.loadTlut(pal, 16); lastPal = pal; }
          d.loadTextureBlock(m.tex, FMT.CI, SIZ.b4, t.w, t.h, 0, m.cms ?? 0, m.cmt ?? 0, mask(t.w), mask(t.h));
        } else if (t.fmt === 'i8' || t.fmt === 'ia16') {
          d.textureLut(false);
          lastPal = null;
          if (t.fmt === 'i8') d.loadTextureBlock(m.tex, FMT.I, SIZ.b8, t.w, t.h, 0, m.cms ?? 0, m.cmt ?? 0, mask(t.w), mask(t.h));
          else d.loadTextureBlock(m.tex, FMT.IA, SIZ.b16, t.w, t.h, 0, m.cms ?? 0, m.cmt ?? 0, mask(t.w), mask(t.h));
        } else {
          d.textureLut(false);
          lastPal = null;
          d.loadTextureBlock(m.tex, FMT.RGBA, SIZ.b16, t.w, t.h, 0, m.cms ?? 0, m.cmt ?? 0, log2(t.w), log2(t.h));
        }
        d.texture(0xFFFF, 0xFFFF, 0, 0, true);
        lastTex = m.tex; lastScroll = null;
        loads++;
      }
      // a moving texture (water.js): tile 1 = the same texels at another scale, then the slot's tile sizes (the base
      // moves their corners every frame)
      if (m.scroll != null) {
        const k = `${m.tex}|${m.scroll}|${m.shift1 || 0}`;
        if (k !== lastScroll) {
          const siz = t.fmt === 'i8' || t.fmt === 'ci8' ? SIZ.b8 : t.fmt === 'i4' || t.fmt === 'ci4' ? SIZ.b4 : SIZ.b16;
          const fmt = t.fmt === 'i8' || t.fmt === 'i4' ? FMT.I : t.fmt === 'ia16' ? FMT.IA : t.fmt.startsWith('ci') ? FMT.CI : FMT.RGBA;
          const line = Math.ceil((t.w * [0.5, 1, 2, 4][siz]) / 8);
          const sh = m.shift1 > 0 ? m.shift1 : m.shift1 < 0 ? 16 + m.shift1 : 0;
          d.tileSync();
          d.setTile(fmt, siz, line, 0, 1, 0, m.cmt ?? 0, mask(t.h), sh, m.cms ?? 0, mask(t.w), sh);
          d.call(`scroll_${m.scroll}`);
          lastScroll = k; lastDetailTile = null;
        }
      }
      if (detail) {
        // where the detail pattern starts in this tile (it continues across the tile borders)
        const k = `${m.detailSL},${m.detailTL}`;
        if (k !== lastDetailTile) {
          const dt = texOf(detail);
          d.setTileSize(1, (m.detailSL || 0) << 2, (m.detailTL || 0) << 2, ((m.detailSL || 0) + dt.w - 1) << 2, ((m.detailTL || 0) + dt.h - 1) << 2);
          lastDetailTile = k;
        }
      }
    } else if (lastTex !== '') {
      d.texture(0xFFFF, 0xFFFF, 0, 0, false);
      lastTex = '';
    }
    if (!blocks) emitBatches(d, vname, batches);
    else {
      // each block behind its box test: a called display list that ends early when the RSP finds all 8
      // corners outside one side of the screen (G_CULLDL); the texture state stays the caller's
      let k = 0;
      for (const [bi, b] of blocks.entries()) {
        if (!b.box) { emitBatches(d, vname, batches.slice(b.from, b.to)); continue; }
        d.call(`${dlName}_b${bi}`);
        subs.push({ label: `${dlName}_b${bi}`, vname, box: nverts + 8 * k++, batches: batches.slice(b.from, b.to) });
      }
    }
  }
  // leave the state SM64's own display lists expect
  d.pipeSync();
  d.textureLut(false);
  d.texture(0xFFFF, 0xFFFF, 0, 0, false);
  d.combine(COMBINE.SHADE);
  d.geometryMode(OWNED_GEOM, DEFAULT_GEOM);
  d.cycleType(false);
  d.renderMode(rm[0], rm[1]);
  d.end();
  for (const sb of subs) {
    s.align(8).label(sb.label);
    d.vertex(sb.vname, sb.box, 8, 0);
    d.cullDl(0, 7);
    if (sb.load) sb.load(d);
    emitBatches(d, sb.vname, sb.batches);
    d.end();
  }
  return loads;
}

function emitBatches(d, vname, batches) {
  for (const b of batches) {
    d.vertex(vname, b.start, b.n, 0);
    for (let i = 0; i < b.tris.length; i += 2) {
      const a = b.tris[i], c = b.tris[i + 1];
      if (c) d.tri2(a[0], a[1], a[2], c[0], c[1], c[2]); else d.tri1(a[0], a[1], a[2]);
    }
  }
}

// A material's triangles in a chunk -> compact blocks for the RSP's box test (G_CULLDL): the chunk is culled on
// the CPU as a whole (a sphere around its box), so in a big chunk many triangles reach the RSP although they are
// off screen, and every triangle sent costs ~3 us there, culled or not. Split (k-d, at the median of the longer
// side) while a block has more than maxTris triangles and is bigger than minSize units; groups under minTris
// triangles are drawn as before (the test would cost more than it saves). -> [{ tris, box | null }]
function cullBlocks(tris, verts, { minTris, maxTris, minSize }) {
  if (tris.length < minTris) return [{ tris, box: null }];
  const cen = tris.map((t) => [0, 2].map((k) => (verts[t[0]][k ? 'z' : 'x'] + verts[t[1]][k ? 'z' : 'x'] + verts[t[2]][k ? 'z' : 'x']) / 3));
  const boxOf = (idx) => {
    const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (const i of idx) for (const v of tris[i]) {
      const p = verts[v];
      b[0] = Math.min(b[0], p.x); b[1] = Math.min(b[1], p.y); b[2] = Math.min(b[2], p.z);
      b[3] = Math.max(b[3], p.x); b[4] = Math.max(b[4], p.y); b[5] = Math.max(b[5], p.z);
    }
    return b.map((v, k) => Math.max(-32768, Math.min(32767, k < 3 ? v - 2 : v + 2)));
  };
  const out = [];
  const split = (idx) => {
    const b = boxOf(idx);
    const ax = b[3] - b[0] >= b[5] - b[2] ? 0 : 1;
    if (idx.length <= maxTris || Math.max(b[3] - b[0], b[5] - b[2]) < minSize) { out.push({ tris: idx.map((i) => tris[i]), box: b }); return; }
    idx.sort((p, q) => cen[p][ax] - cen[q][ax]);
    const h = idx.length >> 1;
    split(idx.slice(0, h)); split(idx.slice(h));
  };
  split(tris.map((_, i) => i));
  return out;
}

// Triangles (vertex id triples) -> batches of at most `max` vertices; each batch grows through the
// triangles that share its vertices. -> [{ verts: [ids], tris: [[local x3]] }]
export function batchTriangles(tris, max) {
  const byVert = new Map();
  tris.forEach((tri, i) => { for (const v of tri) { if (!byVert.has(v)) byVert.set(v, []); byVert.get(v).push(i); } });
  const done = new Uint8Array(tris.length);
  const out = [];
  let next = 0;
  for (;;) {
    while (next < tris.length && done[next]) next++;
    if (next >= tris.length) break;
    const slot = new Map(), verts = [], local = [];
    const fresh = (i) => (slot.has(tris[i][0]) ? 0 : 1) + (slot.has(tris[i][1]) ? 0 : 1) + (slot.has(tris[i][2]) ? 0 : 1);
    const cand = new Set();
    const add = (i) => {
      done[i] = 1;
      cand.delete(i);
      local.push(tris[i].map((v) => { if (!slot.has(v)) { slot.set(v, verts.length); verts.push(v); } return slot.get(v); }));
      for (const v of tris[i]) for (const j of byVert.get(v)) if (!done[j]) cand.add(j);
    };
    add(next);
    for (;;) {
      let best = -1, cost = 4;
      for (const j of cand) { const c = fresh(j); if (c < cost) { cost = c; best = j; if (c === 0) break; } }
      if (best < 0) {
        while (next < tris.length && done[next]) next++;
        if (next >= tris.length || verts.length + fresh(next) > max) break;
        add(next);
        continue;
      }
      if (verts.length + cost > max) break;
      add(best);
    }
    out.push({ verts, tris: local });
  }
  return out;
}

// ---- collision ---------------------------------------------------------------------------------

export function classify(n) { return n[1] > 0.01 ? 'floor' : n[1] < -0.01 ? 'ceil' : 'wall'; }

function encodeCollision(s, model) {
  const verts = [], vindex = new Map();
  const vid = (p) => { const k = `${p[0]},${p[1]},${p[2]}`; let i = vindex.get(k); if (i === undefined) { i = verts.length; vindex.set(k, i); verts.push(p); } return i; };
  const seen = new Set();
  const groups = new Map();
  let minY = Infinity;
  for (const c of model.collision) {
    const tri = c.tri.map((p) => p.map((v) => Math.round(v)));
    // drop degenerate triangles
    const ax = tri[1][0] - tri[0][0], ay = tri[1][1] - tri[0][1], az = tri[1][2] - tri[0][2];
    const bx = tri[2][0] - tri[0][0], by = tri[2][1] - tri[0][1], bz = tri[2][2] - tri[0][2];
    const cr = Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx);
    if (cr < 2) continue;
    let ord = tri;
    const n = sm64Normal(tri);
    // test only (negative control for the emulator wall test): a ROM whose building walls have no collision
    if (typeof process !== 'undefined' && process.env?.E64_TEST_DROP_WALLS && classify(n) === 'wall' && c.kind !== 'ground') continue;
    if (classify(n) === 'floor') {
      // the highest vertex first (SM64 sorts floors by their first vertex' height)
      let hi = 0;
      for (let k = 1; k < 3; k++) if (tri[k][1] > tri[hi][1]) hi = k;
      ord = [tri[hi], tri[(hi + 1) % 3], tri[(hi + 2) % 3]];
    }
    const ids = ord.map(vid);
    const key = ids.slice().sort((a, b) => a - b).join(',');
    if (seen.has(key)) continue; // a double face
    seen.add(key);
    for (const p of ord) minY = Math.min(minY, p[1]);
    const type = c.type || 0;
    if (!groups.has(type)) groups.set(type, []);
    groups.get(type).push(ids);
  }
  const deathY = Math.max(-16000, Math.round((Number.isFinite(minY) ? minY : 0) - 1200));
  const W = Math.min(16000, Math.ceil((model.extent || 15000) + 1500)); // (only as wide as the level: each 1024 cell costs a node)
  const dp = [vid([-W, deathY, -W]), vid([W, deathY, -W]), vid([W, deathY, W]), vid([-W, deathY, W])];
  // death plane faces up
  const up = (a, b, c) => { const n = sm64Normal([verts[a], verts[b], verts[c]]); return n[1] > 0 ? [a, b, c] : [a, c, b]; };
  groups.set(SURFACE_DEATH_PLANE, [up(dp[0], dp[1], dp[2]), up(dp[0], dp[2], dp[3])]);
  s.align(8).label('collision');
  const at = s.n;
  // Vertex indices and counts are s16, so a level with more than 32767 collision vertices is written as
  // several blocks: each COL_VERTEX_INIT (0x40) block is followed by the triangles that use it (the stock
  // load_area_terrain and the base's count_area_terrain both take the latest vertex block).
  const BLOCK_VERTS = Math.max(64, Math.min(30000, model.collisionBlockVerts || (typeof process !== 'undefined' && Number(process.env?.E64_COL_BLOCK)) || 30000));
  let count = 0, blocks = 0;
  let order = [];
  for (const [type, list] of groups) for (const t of list) order.push([type, t]);
  for (let i = 0; i < order.length;) {
    const local = new Map(), lverts = [], byType = new Map();
    for (; i < order.length; i++) {
      const [type, t] = order[i];
      const fresh = t.filter((g) => !local.has(g)).length;
      if (lverts.length + fresh > BLOCK_VERTS) break;
      const lt = t.map((g) => { let l = local.get(g); if (l === undefined) { l = lverts.length; local.set(g, l); lverts.push(verts[g]); } return l; });
      if (!byType.has(type)) byType.set(type, []);
      byType.get(type).push(lt);
    }
    s.s16(0x40).s16(lverts.length);
    for (const v of lverts) s.s16(v[0]).s16(v[1]).s16(v[2]);
    for (const [type, list] of byType) {
      for (let j = 0; j < list.length; j += 8000) {
        const part = list.slice(j, j + 8000);
        s.s16(type).s16(part.length);
        for (const t of part) s.s16(t[0]).s16(t[1]).s16(t[2]);
        count += part.length;
      }
    }
    blocks++;
  }
  order = null;
  // the base's RAM rule counts cell nodes like surface_load.c: the 1024-unit cells of each triangle's
  // x/z range (+-50), in a +-16384 world (32 cells)
  const lower = (c) => { c += 0x4000; if (c < 0) c = 0; let i = Math.floor(c / 1024); if (c % 1024 < 50) i--; return Math.max(0, i); };
  const upper = (c) => { c += 0x4000; if (c < 0) c = 0; let i = Math.floor(c / 1024); if (c % 1024 > 1024 - 50) i++; return Math.min(31, i); };
  let cellNodes = 0;
  for (const [, list] of groups) for (const t of list) {
    const a = verts[t[0]], b = verts[t[1]], c = verts[t[2]];
    cellNodes += (upper(Math.max(a[0], b[0], c[0])) - lower(Math.min(a[0], b[0], c[0])) + 1) * (upper(Math.max(a[2], b[2], c[2])) - lower(Math.min(a[2], b[2], c[2])) + 1);
  }
  s.s16(0x41);
  if (model.waterBoxes.length) {
    // (the stock loader keeps at most 20 levels in gEnvironmentLevels[20]: more would overrun it; the base takes all
    // of them from the header's list)
    const wb = model.waterBoxes.slice(0, 20);
    s.s16(0x44).s16(wb.length);
    wb.forEach((w, i) => s.s16(i).s16(w.x0).s16(w.z0).s16(w.x1).s16(w.z1).s16(w.y));
  }
  s.s16(0x42);
  return { surfaceCount: count, verts: verts.length, blocks, bytes: s.n - at, deathY, cellNodes };
}
