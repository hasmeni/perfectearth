// Far ground LOD (performance): beyond `dist` units the ground of a chunk is drawn by a
// coarser stand-in -- the same terrain meshed again with a bigger tolerance and bigger cells, textured by
// merge x merge ground tiles merged into one tile of the same size (a quarter of the texel density at 4 x 4,
// the chunk's own shared palette, no detail texture). The RSP then gets about a fifth of the ground's
// triangles and a sixteenth of its texture loads in the distance, where the eye can't tell (the fog is
// already thickening there; A/B shots of 2 x 2 and 4 x 4 differ in a few dozen pixels). In ares a texture
// load costs ~9 us of RSP time and a vertex ~0.7 us, so the far ground was 6-9 ms of every roof / overview
// view at 2 x 2 (docs/knowledge/engineering/perf.md).
//
//   addFarGround(model, { dist: 6144, merge: 4 })   // after compileLevel, before encodeBlob (index.js)
//
// Works on the model only: g_* chunks (level.js ground tiles, tileFmt 'ci8s': every tile of a chunk shares one
// palette), model.tiling, model.P.height. Other tile formats are left alone. The near version (g_<c>) gets
// lodFar = dist / 256 and the far one (gf_<c>, kind 'gf') lodNear = the same, over the same box, so they
// hand over at one distance; blob.js gives the far chunk the near chunk's page as altPage.
import { meshTerrain } from './terrain.js';

export function addFarGround(model, { dist = 6144, merge = 4, tolK = 4, minCell = 450, log = () => {} } = {}) {
  const { tiling, P, materials, textures, chunks } = model;
  if (!tiling || !P || !P.height) return null;
  const lod = Math.max(1, Math.min(255, Math.round(dist / 256)));
  // the ground tiles per chunk, with their texture + palette
  const byChunk = new Map();
  for (const c of chunks.values()) {
    if (!c.name.startsWith('g_')) continue;
    for (const [mk, tris] of c.groups) {
      const m = materials.get(mk);
      const k = /^tile_(\d+)_(\d+)$/.exec(mk);
      if (!k || !m || !m.pal) return null; // not the shared-palette CI8 tiles: no far LOD
      const t = tiling.at(Number(k[1]), Number(k[2]));
      const tex = textures.get(m.tex);
      if (!t || !tex || tex.fmt !== 'ci8') return null;
      if (!byChunk.has(c.name)) byChunk.set(c.name, { chunk: c, tiles: [] });
      byChunk.get(c.name).tiles.push({ t, m, tex, tris });
    }
  }
  if (!byChunk.size) return null;
  const W = textures.get(byChunk.values().next().value.tiles[0].m.tex).w, H = textures.get(byChunk.values().next().value.tiles[0].m.tex).h;
  let farTris = 0, nearTris = 0, farTiles = 0, nearTiles = 0;
  // a far texel averages the merge x merge near texels it covers
  const SUB = Array.from({ length: merge }, (_, k) => (k + 0.5) / merge - 0.5), NS = merge * merge;
  for (const { chunk, tiles } of byChunk.values()) {
    nearTiles += tiles.length;
    for (const x of tiles) nearTris += x.tris.length;
    const pal = textures.get(tiles[0].m.pal);
    if (!pal || tiles.some((x) => x.m.pal !== tiles[0].m.pal)) continue;
    const palRGB = decodePalette(pal.bytes);
    // vertex colours of the near ground: the nearest near vertex's (slope light)
    const vmap = new Map();
    const CELLV = 256;
    for (const x of tiles) for (const tri of x.tris) for (const v of tri) {
      const key = `${Math.floor(v.x / CELLV)},${Math.floor(v.z / CELLV)}`;
      if (!vmap.has(key)) vmap.set(key, []);
      vmap.get(key).push(v);
    }
    const colourAt = (x, z) => {
      let best = null, bd = Infinity;
      const cx = Math.floor(x / CELLV), cz = Math.floor(z / CELLV);
      for (let r = 0; r <= 2 && !best; r++) {
        for (let a = cx - r; a <= cx + r; a++) for (let b = cz - r; b <= cz + r; b++) {
          for (const v of vmap.get(`${a},${b}`) || []) { const d = (v.x - x) ** 2 + (v.z - z) ** 2; if (d < bd) { bd = d; best = v; } }
        }
      }
      return best ? [best.r, best.g, best.b] : [255, 255, 255];
    };
    // merge x merge groups of tiles (by tile index, inside this chunk)
    const groups = new Map();
    for (const x of tiles) {
      const key = `${Math.floor(x.t.i / merge)}_${Math.floor(x.t.j / merge)}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(x);
    }
    const far = { name: `gf_${chunk.name.slice(2)}`, layer: chunk.layer, lodFar: chunk.lodFar || 0, lodNear: lod, groups: new Map() };
    for (const [gkey, list] of groups) {
      const x0 = Math.min(...list.map((x) => x.t.x0)), x1 = Math.max(...list.map((x) => x.t.x1));
      const z0 = Math.min(...list.map((x) => x.t.z0)), z1 = Math.max(...list.map((x) => x.t.z1));
      // the merged texture: each far texel = the mean colour of the near texels it covers, mapped back to the
      // chunk's palette (the nearest of its entries)
      const bytes = new Uint8Array(W * H);
      const near = (px, pz) => {
        const x = list.find((q) => px >= q.t.x0 && px <= q.t.x1 && pz >= q.t.z0 && pz <= q.t.z1) || list[0];
        const u = Math.max(0, Math.min(W - 1, Math.round(((px - x.t.x0) / (x.t.x1 - x.t.x0)) * (W - 1))));
        const v = Math.max(0, Math.min(H - 1, Math.round(((pz - x.t.z0) / (x.t.z1 - x.t.z0)) * (H - 1))));
        return palRGB[x.tex.bytes[v * W + u]];
      };
      const sx = (x1 - x0) / (W - 1), sz = (z1 - z0) / (H - 1);
      for (let v = 0; v < H; v++) for (let u = 0; u < W; u++) {
        const px = x0 + u * sx, pz = z0 + v * sz;
        let r = 0, g = 0, b = 0;
        for (const du of SUB) for (const dv of SUB) {
          const c = near(px + du * sx, pz + dv * sz); r += c[0]; g += c[1]; b += c[2];
        }
        bytes[v * W + u] = nearestEntry(palRGB, r / NS, g / NS, b / NS);
      }
      const label = `gft_${chunk.name.slice(2)}_${gkey}`;
      textures.set(label, { fmt: 'ci8', w: W, h: H, bytes });
      const mk = `ftile_${chunk.name.slice(2)}_${gkey}`;
      if (!materials.has(mk)) materials.set(mk, { key: mk, tex: label, pal: list[0].m.pal, layer: list[0].m.layer, combine: 'TEX_SHADE', cms: 2, cmt: 2, cull: true });
      // the coarse mesh of this far tile
      const tile = { x0, x1, z0, z1, tris: [] };
      const near0 = list[0].tris.length ? list[0].tris[0][0] : null;
      meshTerrain({ tiles: [tile] }, P.height, { tol: (model.stats.terrainTol || 40) * tolK, minCell, sampleStep: 150 });
      const tris = [];
      for (const tri of tile.tris) {
        tris.push(tri.map(([x, y, z]) => {
          const [r, g, b] = colourAt(x, z);
          return { x, y, z, s: ((x - x0) / (x1 - x0)) * (W - 1), t: ((z - z0) / (z1 - z0)) * (H - 1), r, g, b, a: near0 ? near0.a : 255 };
        }));
      }
      far.groups.set(mk, tris);
      farTris += tris.length;
      farTiles++;
    }
    chunk.lodFar = lod;
    chunks.set(far.name, far);
  }
  const st = { farGroundTris: farTris, farGroundTiles: farTiles, nearGroundTris: nearTris, nearGroundTiles: nearTiles, farGroundDist: lod * 256 };
  log(`far ground: beyond ${lod * 256} units ${farTris} triangles / ${farTiles} tiles stand in for ${nearTris} / ${nearTiles}`);
  Object.assign(model.stats, st);
  return st;
}

function decodePalette(bytes) {
  const out = [];
  for (let i = 0; i < 256; i++) {
    const v = (bytes[i * 2] << 8) | bytes[i * 2 + 1];
    out.push([((v >> 11) & 31) * 255 / 31, ((v >> 6) & 31) * 255 / 31, ((v >> 1) & 31) * 255 / 31]);
  }
  return out;
}

const cache = new Map();
function nearestEntry(pal, r, g, b) {
  // (the last 16 entries are the detail texture's greys: never a ground colour)
  const key = `${Math.round(r / 4)},${Math.round(g / 4)},${Math.round(b / 4)}`;
  const hit = cache.get(pal);
  if (hit && hit.has(key)) return hit.get(key);
  let best = 0, bd = Infinity;
  for (let i = 0; i < 240; i++) {
    const p = pal[i], d = (p[0] - r) ** 2 + (p[1] - g) ** 2 + (p[2] - b) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  if (!cache.has(pal)) cache.set(pal, new Map());
  cache.get(pal).set(key, best);
  return best;
}
