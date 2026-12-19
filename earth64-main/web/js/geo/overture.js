// Building footprints from Overture Maps (ODbL): OpenStreetMap + Microsoft / Google / Esri ML footprints,
// one global dataset, as a PMTiles archive on a public S3 bucket that answers CORS range requests -- so the
// static page reads it directly, no backend. Used where OpenStreetMap has few or no buildings (Africa, South
// Asia, Latin America ...) and for heights OSM lacks.
//
//   const r = await fetchOvertureBuildings(bbox, platform);   // { areas: [{ id, tags, outer, inner }], release }
//
// The archive of a release is deleted after ~60 days, so the newest release is looked up each time (bucket
// listing, else the STAC catalogue). A PMTiles v3 reader is built in (header, directories, Hilbert tile ids).

import { normBBox } from './proj.js';
import { clipRingToRect } from './polygon.js';
import { decodeMVT } from './vectortiles.js';

export const OVERTURE_BUCKET = 'https://overturemaps-extras-us-west-2.s3.amazonaws.com';
export const OVERTURE_STAC = 'https://stac.overturemaps.org/catalog.json';
export const OVERTURE_ATTRIBUTION = 'Buildings: Overture Maps Foundation (ODbL; OpenStreetMap, Microsoft, Google, Esri)';
const ZOOM = 14;

const td = new TextDecoder();

async function gunzip(bytes) {
  if (!(bytes[0] === 0x1f && bytes[1] === 0x8b)) return bytes;
  const ds = new DecompressionStream('gzip');
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer());
}

/** The newest release that has tiles, e.g. "2026-11-18.0". */
export async function overtureRelease(platform) {
  try {
    const xml = td.decode(await platform.fetchBytes(`${OVERTURE_BUCKET}/?list-type=2&prefix=tiles/&delimiter=/`, { cache: false, retries: 1, timeoutMs: 15000 }));
    const rel = [...xml.matchAll(/<Prefix>tiles\/([0-9][^<\/]*)\/<\/Prefix>/g)].map((m) => m[1]).sort();
    if (rel.length) return rel[rel.length - 1];
  } catch { /* the catalogue then */ }
  const cat = JSON.parse(td.decode(await platform.fetchBytes(OVERTURE_STAC, { cache: false, retries: 1, timeoutMs: 15000 })));
  const rel = (cat.links || []).filter((l) => l.rel === 'child' && /^\d{4}-\d\d-\d\d/.test(l.title || '')).map((l) => l.title).sort();
  if (!rel.length) throw new Error('overture: no release found');
  return rel[rel.length - 1];
}

// ------------------------------------------------------------------ PMTiles v3
function varint(buf, p) {
  let v = 0, mul = 1, b;
  do { b = buf[p.pos++]; v += (b & 0x7f) * mul; mul *= 128; } while (b & 0x80);
  return v;
}

function u64(dv, o) { return dv.getUint32(o, true) + dv.getUint32(o + 4, true) * 4294967296; }

export function parseHeader(b) {
  if (td.decode(b.subarray(0, 7)) !== 'PMTiles' || b[7] !== 3) throw new Error('not a PMTiles v3 archive');
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return {
    rootOffset: u64(dv, 8), rootLength: u64(dv, 16), leafOffset: u64(dv, 40), leafLength: u64(dv, 48),
    dataOffset: u64(dv, 56), internalCompression: b[97], tileCompression: b[98], tileType: b[99], minZoom: b[100], maxZoom: b[101],
  };
}

export function parseDirectory(buf) {
  const p = { pos: 0 };
  const n = varint(buf, p);
  const e = new Array(n);
  let id = 0;
  for (let i = 0; i < n; i++) { id += varint(buf, p); e[i] = { tileId: id, runLength: 0, length: 0, offset: 0 }; }
  for (let i = 0; i < n; i++) e[i].runLength = varint(buf, p);
  for (let i = 0; i < n; i++) e[i].length = varint(buf, p);
  for (let i = 0; i < n; i++) {
    const v = varint(buf, p);
    e[i].offset = v === 0 && i > 0 ? e[i - 1].offset + e[i - 1].length : v - 1;
  }
  return e;
}

/** PMTiles tile id: the tiles of lower zooms first, then the Hilbert index inside the zoom. */
export function zxyToTileId(z, x, y) {
  let acc = (4 ** z - 1) / 3;
  let d = 0;
  for (let s = 2 ** (z - 1); s >= 1; s /= 2) {
    const rx = (x & s) > 0 ? 1 : 0, ry = (y & s) > 0 ? 1 : 0;
    d += s * s * ((3 * rx) ^ ry);
    if (ry === 0) {
      if (rx === 1) { x = s - 1 - x; y = s - 1 - y; }
      const t = x; x = y; y = t;
    }
  }
  return acc + d;
}

function findEntry(entries, id) {
  let lo = 0, hi = entries.length - 1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (entries[m].tileId < id) lo = m + 1; else if (entries[m].tileId > id) hi = m - 1; else return entries[m];
  }
  if (hi >= 0) {
    const e = entries[hi];
    if (e.runLength === 0) return e;               // a leaf directory covering id
    if (id - e.tileId < e.runLength) return e;
  }
  return null;
}

export class PMTiles {
  constructor(url, platform) { this.url = url; this.platform = platform; this.header = null; this.root = null; this.leaves = new Map(); }

  async range(offset, length, cache = true) {
    return this.platform.fetchBytes(this.url, { headers: { Range: `bytes=${offset}-${offset + length - 1}` }, cache, retries: 2, timeoutMs: 30000 });
  }

  async init() {
    if (this.header) return;
    const head = await this.range(0, 16384);
    this.header = parseHeader(head);
    const h = this.header;
    const rootBytes = h.rootOffset + h.rootLength <= head.length ? head.subarray(h.rootOffset, h.rootOffset + h.rootLength) : await this.range(h.rootOffset, h.rootLength);
    this.root = parseDirectory(await gunzip(rootBytes));
  }

  /** The tile's bytes (decompressed) or null. */
  async tile(z, x, y) {
    await this.init();
    const id = zxyToTileId(z, x, y);
    let dir = this.root;
    for (let depth = 0; depth < 4; depth++) {
      const e = findEntry(dir, id);
      if (!e) return null;
      if (e.runLength > 0) return gunzip(await this.range(this.header.dataOffset + e.offset, e.length));
      const key = e.offset;
      if (!this.leaves.has(key)) this.leaves.set(key, parseDirectory(await gunzip(await this.range(this.header.leafOffset + e.offset, e.length))));
      dir = this.leaves.get(key);
    }
    return null;
  }
}

// ------------------------------------------------------------------ buildings
function lonToTileX(lon, z) { return ((lon + 180) / 360) * 2 ** z; }
function latToTileY(lat, z) { const r = (lat * Math.PI) / 180; return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z; }
function ringArea(r) { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]); return a / 2; }

/** Overture building properties -> OSM-style tags (features.js reads them like any OSM building). */
export function overtureTags(p) {
  const t = { building: p.class || p.subtype || 'yes' };
  if (p.height != null) t.height = String(p.height);
  if (p.num_floors != null) t['building:levels'] = String(p.num_floors);
  if (p.min_height != null) t.min_height = String(p.min_height);
  if (p.roof_shape) t['roof:shape'] = p.roof_shape;
  if (p.roof_height != null) t['roof:height'] = String(p.roof_height);
  if (p.facade_color) t['building:colour'] = p.facade_color;
  if (p.roof_color) t['roof:colour'] = p.roof_color;
  if (p.roof_material) t['roof:material'] = p.roof_material;
  if (p.facade_material) t['building:material'] = p.facade_material;
  const src = String(p['@sources'] || p.sources || '');
  t['source:overture'] = /OpenStreetMap/i.test(src) ? 'osm' : /Microsoft/i.test(src) ? 'microsoft' : /Google/i.test(src) ? 'google' : /Esri/i.test(src) ? 'esri' : (src ? 'other' : 'unknown');
  return t;
}

/**
 * Overture buildings in bbox as raw areas ({ id, tags, outer, inner } in lon/lat, like vectortiles.js), clipped
 * per tile. options.deadlineMs: give up (return what is there) after this long.
 */
export async function fetchOvertureBuildings(bbox, platform, { release = null, onProgress = () => {} } = {}) {
  const b = normBBox(bbox);
  const rel = release || await overtureRelease(platform);
  const pm = new PMTiles(`${OVERTURE_BUCKET}/tiles/${rel}/buildings.pmtiles`, platform);
  const z = ZOOM;
  const x0 = Math.floor(lonToTileX(b.west, z)), x1 = Math.floor(lonToTileX(b.east, z));
  const y0 = Math.floor(latToTileY(b.north, z)), y1 = Math.floor(latToTileY(b.south, z));
  const jobs = [];
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) jobs.push({ tx, ty });
  if (jobs.length > 16) throw new Error('overture: area too big');
  await pm.init();
  let done = 0;
  const tiles = await Promise.all(jobs.map(async (j) => {
    const bytes = await pm.tile(z, ((j.tx % 2 ** z) + 2 ** z) % 2 ** z, j.ty);
    onProgress(++done / jobs.length, `ML building tiles ${done}/${jobs.length}`);
    return { ...j, layers: bytes ? decodeMVT(bytes, new Set(['building', 'building_part'])) : {} };
  }));
  const areas = [];
  let seq = 0;
  for (const t of tiles) {
    const layer = t.layers.building;
    if (!layer) continue;
    const ext = layer.extent, sq = { x0: 0, z0: 0, x1: ext, z1: ext };
    const toLL = ([x, y]) => {
      const lon = ((t.tx + x / ext) / 2 ** z) * 360 - 180;
      const n = Math.PI * (1 - (2 * (t.ty + y / ext)) / 2 ** z);
      return [lon, (Math.atan(Math.sinh(n)) * 180) / Math.PI];
    };
    const ring = (r) => {
      const c = clipRingToRect(r.slice(0, -1), sq);
      if (!c || c.length < 3) return null;
      const ll = c.map(toLL); ll.push(ll[0].slice());
      return ll;
    };
    for (const f of layer.features) {
      if (f.type !== 3) continue;
      const tags = overtureTags(f.props);
      const polys = [];
      for (const r of f.geom) {
        if (r.length < 4) continue;
        const a = ringArea(r);
        if (a === 0) continue;
        if (a > 0 || !polys.length) polys.push({ outer: r, inner: [] }); else polys[polys.length - 1].inner.push(r);
      }
      for (const poly of polys) {
        const outer = ring(poly.outer);
        if (!outer) continue;
        areas.push({ id: `o${f.id ?? 'x'}_${seq++}`, tags, outer, inner: poly.inner.map(ring).filter(Boolean) });
      }
    }
  }
  return { areas, release: rel, tiles: jobs.length };
}

// ------------------------------------------------------------------ land cover
// Overture's base theme: `land_cover` = ESA WorldCover (10 m, CC BY 4.0) as polygons, every point on Earth, classes
// forest, shrub, grass, crop, barren, urban, wetland, mangrove, moss, snow. Its PMTiles stop at zoom 13.
export const LANDCOVER_CLASSES = ['forest', 'shrub', 'grass', 'crop', 'barren', 'urban', 'wetland', 'mangrove', 'moss', 'snow'];

/** -> { areas: [{ id, cls, outer, inner }] in lon/lat, release } */
export async function fetchOvertureLandCover(bbox, platform, { release = null } = {}) {
  const b = normBBox(bbox);
  const rel = release || await overtureRelease(platform);
  const pm = new PMTiles(`${OVERTURE_BUCKET}/tiles/${rel}/base.pmtiles`, platform);
  await pm.init();
  const z = Math.min(13, pm.header.maxZoom);
  const x0 = Math.floor(lonToTileX(b.west, z)), x1 = Math.floor(lonToTileX(b.east, z));
  const y0 = Math.floor(latToTileY(b.north, z)), y1 = Math.floor(latToTileY(b.south, z));
  const jobs = [];
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) jobs.push({ tx, ty });
  if (jobs.length > 16) throw new Error('overture: area too big');
  const tiles = await Promise.all(jobs.map(async (j) => {
    const bytes = await pm.tile(z, ((j.tx % 2 ** z) + 2 ** z) % 2 ** z, j.ty);
    return { ...j, layers: bytes ? decodeMVT(bytes, new Set(['land_cover'])) : {} };
  }));
  const areas = [];
  let seq = 0;
  for (const t of tiles) {
    const layer = t.layers.land_cover;
    if (!layer) continue;
    const ext = layer.extent, sq = { x0: 0, z0: 0, x1: ext, z1: ext };
    const toLL = ([x, y]) => {
      const lon = ((t.tx + x / ext) / 2 ** z) * 360 - 180;
      const n = Math.PI * (1 - (2 * (t.ty + y / ext)) / 2 ** z);
      return [lon, (Math.atan(Math.sinh(n)) * 180) / Math.PI];
    };
    const ring = (r) => {
      const c = clipRingToRect(r.slice(0, -1), sq);
      if (!c || c.length < 3) return null;
      const ll = c.map(toLL); ll.push(ll[0].slice());
      return ll;
    };
    for (const f of layer.features) {
      if (f.type !== 3) continue;
      const cls = String(f.props.subtype || f.props.class || '');
      if (!LANDCOVER_CLASSES.includes(cls)) continue;
      const polys = [];
      for (const r of f.geom) {
        if (r.length < 4) continue;
        const a = ringArea(r);
        if (a === 0) continue;
        if (a > 0 || !polys.length) polys.push({ outer: r, inner: [] }); else polys[polys.length - 1].inner.push(r);
      }
      for (const poly of polys) {
        const outer = ring(poly.outer);
        if (!outer) continue;
        areas.push({ id: `lc${seq++}`, cls, outer, inner: poly.inner.map(ring).filter(Boolean) });
      }
    }
  }
  return { areas, release: rel };
}

// ------------------------------------------------------------------ places (signs where OSM has few POIs)
// Overture's places theme (CDLA-Permissive-2.0; Meta, Microsoft and others): businesses with names and a category
// taxonomy. Its zoom-14 tiles are big (several MB in a city), so scene.js asks only where OSM has few POIs. Only the
// name, the category and the position are kept (no phone numbers, e-mails or websites).
export const OVERTURE_PLACES_ATTRIBUTION = 'Places: Overture Maps Foundation (CDLA-Permissive-2.0)';

/** -> { places: [{ lon, lat, tags: { name, 'name:xx'..., subclass, class }, src: 'overture' }], release } */
export async function fetchOverturePlaces(bbox, platform, { release = null, minConfidence = 0.55 } = {}) {
  const b = normBBox(bbox);
  const rel = release || await overtureRelease(platform);
  const pm = new PMTiles(`${OVERTURE_BUCKET}/tiles/${rel}/places.pmtiles`, platform);
  await pm.init();
  const z = Math.min(14, pm.header.maxZoom);
  const x0 = Math.floor(lonToTileX(b.west, z)), x1 = Math.floor(lonToTileX(b.east, z));
  const y0 = Math.floor(latToTileY(b.north, z)), y1 = Math.floor(latToTileY(b.south, z));
  const jobs = [];
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) jobs.push({ tx, ty });
  if (jobs.length > 16) throw new Error('overture: area too big');
  const tiles = await Promise.all(jobs.map(async (j) => {
    const bytes = await pm.tile(z, ((j.tx % 2 ** z) + 2 ** z) % 2 ** z, j.ty);
    return { ...j, layers: bytes ? decodeMVT(bytes, new Set(['place'])) : {} };
  }));
  const places = [];
  for (const t of tiles) {
    const layer = t.layers.place;
    if (!layer) continue;
    const ext = layer.extent;
    for (const f of layer.features) {
      if (f.type !== 1) continue;
      const p = f.props;
      if (p.confidence != null && p.confidence < minConfidence) continue;
      if (p.operating_status && p.operating_status !== 'open') continue;
      for (const g of f.geom) for (const [x, y] of g) {
        if (x < 0 || x >= ext || y < 0 || y >= ext) continue;
        const lon = ((t.tx + x / ext) / 2 ** z) * 360 - 180;
        const n = Math.PI * (1 - (2 * (t.ty + y / ext)) / 2 ** z);
        const lat = (Math.atan(Math.sinh(n)) * 180) / Math.PI;
        if (lon < b.west || lon > b.east || lat < b.south || lat > b.north) continue;
        let names = null, tax = null;
        try { names = p.names ? JSON.parse(p.names) : null; } catch { names = null; }
        try { tax = p.taxonomy ? JSON.parse(p.taxonomy) : null; } catch { tax = null; }
        const name = (names && names.primary) || p['@name'];
        if (!name) continue;
        const tags = { name: String(name) };
        if (names && names.common) for (const [k, v] of Object.entries(names.common)) tags['name:' + k] = String(v);
        tags.subclass = overtureType(p.basic_category, tax);
        tags.class = (tax && tax.hierarchy && tax.hierarchy[0]) || p.basic_category || '';
        places.push({ lon, lat, tags, src: 'overture' });
      }
    }
  }
  return { places, release: rel };
}

// Overture categories -> OSM-like values (the vocabulary the sign engine maps to its sign words)
const OV_TYPE = [
  [/pharmacy|drugstore/, 'pharmacy'], [/bakery/, 'bakery'], [/butcher/, 'butcher'], [/cafe|coffee|tea_room/, 'cafe'], [/fast_food|burger|pizza|sandwich/, 'fast_food'],
  [/barber/, 'barber'], [/restaurant|food_court|diner|eatery/, 'restaurant'], [/(^|_| )pub($|_| )/, 'pub'], [/(^|_| )bar($|_| )|lounge|nightclub/, 'bar'], [/supermarket|grocery|hypermarket/, 'supermarket'],
  [/convenience/, 'convenience'], [/hotel|motel|hostel|guest_house|lodging|inn/, 'hotel'], [/atm/, 'atm'], [/bank|credit_union|financial/, 'bank'],
  [/post_office/, 'post_office'], [/police/, 'police'], [/hospital|clinic|medical_center/, 'hospital'], [/school|college|university/, 'school'],
  [/hair|beauty_salon/, 'hairdresser'], [/clothing|fashion|boutique|tailor/, 'clothes'], [/shoe/, 'shoes'], [/laundry|dry_clean/, 'laundry'],
  [/mobile_phone|electronics|telecom/, 'mobile_phone'], [/auto_repair|car_repair|mechanic|tire/, 'car_repair'], [/gas_station|fuel/, 'fuel'],
  [/mosque/, 'mosque'], [/church|cathedral|chapel/, 'church'], [/temple|shrine|pagoda/, 'temple'], [/museum/, 'museum'], [/market/, 'marketplace'],
  [/jewel/, 'jewelry'], [/optic/, 'optician'], [/book/, 'books'], [/hardware/, 'hardware'], [/furniture/, 'furniture'], [/kiosk|newsstand/, 'kiosk'],
];
function overtureType(basic, tax) {
  const s = [tax && tax.primary, basic, ...((tax && tax.hierarchy) || [])].filter(Boolean).join(' ');
  for (const [re, t] of OV_TYPE) if (re.test(s)) return t;
  return String((tax && tax.primary) || basic || 'shop');
}
