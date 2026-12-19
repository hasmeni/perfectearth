// Names for the level's signs: points of interest (shops, cafes, banks ... with their real names), street names
// on the roads, and house numbers -- from the OpenMapTiles vector tiles (layers poi, transportation_name,
// housenumber), from Overpass when that is the source, and from Overture Maps places where OSM has few POIs.
// Everything here works in the scene's local metric frame and is additive: scenes without these fields still work.
//
//   scene.pois      [{ x, z, name, latin?, names?: { lang: text }, type, group, src: 'osm'|'overture', rank? }]
//   scene.roads[i]  .name (local script), .nameLatin?, .names?   (from transportation_name lines)
//   scene.addresses [{ x, z, n }]   (house numbers as written)
//
// docs/FORMAT_NOTES.md "Signs and names" documents the fields.

import { distToPolyline } from './polygon.js';

export const MAX_POIS = 900;
export const MAX_ADDRESSES = 600;

// name:<lang> keys kept on a POI / road (languages that share signs somewhere: co-official, minority, tourist)
const KEEP_LANG = new Set(('en fr de it es pt nl ca eu gl cy ga gd br co sc fur lb rm ar he yi zh zh-Hans zh-Hant zh-Hant-HK zh-Hant-TW yue ja ' +
  'ja-Latn ko ko-Latn ru uk be kk ky uz tg tk mn hi mr ur bn pa ta te kn ml gu or as si ne th lo km my ka hy am ti om so dv bo ug ' +
  'ber zgh tzm kab shi rif el tr fa ps ku ckb mt ms id vi tl sw af zu xh st tn sr sr-Latn mk bg bs hr sl sk cs pl hu ro sq lt lv et ' +
  'fi sv no nb nn da is fo se smn iu cr oj chr haw mi sm to fj').split(' '));

/** OSM-style tags -> the names we keep: { name, latin, names } (null without a name). */
export function namesOf(t) {
  const name = clean(t.name);
  if (!name) return null;
  const out = { name };
  const latin = clean(t['name:latin'] || t.name_int || t['name:en'] || t.name_en);
  if (latin && latin !== name) out.latin = latin;
  let names = null;
  for (const [k, v] of Object.entries(t)) {
    if (!k.startsWith('name:')) continue;
    const lang = k.slice(5);
    if (!KEEP_LANG.has(lang)) continue;
    const s = clean(v);
    if (!s || s === name) continue;
    (names ||= {})[lang] = s;
  }
  if (names) out.names = names;
  return out;
}

const clean = (v) => {
  if (v == null) return null;
  // ';' separates values in OSM ("A;B"): the first; no control characters; trimmed; at most 64 characters
  const s = String(v).split(';')[0].replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').replace(/\s+/g, ' ').trim();
  return s ? [...s].slice(0, 64).join('') : null;
};

// POI groups that never get a shop sign (they are not businesses at street level)
const NO_SIGN = /^(bench|waste_basket|bicycle_parking|vending_machine|drinking_water|post_box|telephone|recycling|grave_yard|clock|bus_stop|tram_stop|subway|railway|station|entrance|parking_entrance|toilets?_?$|shelter|fountain|playground|picnic_site|viewpoint|attraction|artwork|information|memorial|monument|survey_point)$/;

/** A raw POI (vector tile / Overpass node) -> a scene POI or null. */
export function poiOf(raw, frame, rect) {
  const t = raw.tags || {};
  if (t.indoor === 1 || t.indoor === 'yes' || (t.layer != null && Number(t.layer) < 0)) return null;
  const lvl = t.level != null ? parseFloat(String(t.level).split(';')[0]) : 0;
  if (Number.isFinite(lvl) && lvl !== 0) return null; // upper floors / basements: no street sign
  const type = String(t.subclass || t.shop || t.amenity || t.tourism || t.craft || t.office || t.leisure || t.class || '').toLowerCase();
  const group = String(t.class || (t.shop ? 'shop' : t.amenity ? 'amenity' : t.tourism ? 'tourism' : t.craft ? 'craft' : t.office ? 'office' : '') || '').toLowerCase();
  if (!type || NO_SIGN.test(type)) return null;
  const nm = namesOf(t);
  const [x, z] = frame.toLocal(raw.lon, raw.lat);
  if (!(x > rect.x0 && x < rect.x1 && z > rect.z0 && z < rect.z1)) return null;
  const p = { x: r1(x), z: r1(z), type, group, src: raw.src || 'osm' };
  if (nm) Object.assign(p, nm);
  if (t.rank != null) p.rank = Number(t.rank);
  if (t.religion) p.religion = String(t.religion);
  if (t.cuisine) p.cuisine = String(t.cuisine).split(';')[0];
  return p;
}
const r1 = (v) => Math.round(v * 10) / 10;

/**
 * Street names onto the scene's roads: each road takes the name of the transportation_name line that runs along it
 * (most of its sample points within 4 m + half its width). Roads named already (Overpass) keep theirs.
 * nameLines: [{ pts: [[x, z]...] (local metres), name, latin?, names? }]
 */
export function nameRoads(roads, nameLines) {
  if (!nameLines.length) return 0;
  // a coarse grid over the name lines' segments
  const G = 24, grid = new Map();
  const key = (i, j) => i * 100003 + j;
  nameLines.forEach((l, li) => {
    for (let k = 0; k + 1 < l.pts.length; k++) {
      const a = l.pts[k], b = l.pts[k + 1];
      const i0 = Math.floor(Math.min(a[0], b[0]) / G), i1 = Math.floor(Math.max(a[0], b[0]) / G);
      const j0 = Math.floor(Math.min(a[1], b[1]) / G), j1 = Math.floor(Math.max(a[1], b[1]) / G);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const kk = key(i, j);
        if (!grid.has(kk)) grid.set(kk, new Set());
        grid.get(kk).add(li);
      }
    }
  });
  let named = 0;
  for (const r of roads) {
    if (r.name) continue;
    const samples = [];
    for (let k = 0; k + 1 < r.points.length; k++) {
      const a = r.points[k], b = r.points[k + 1], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.max(1, Math.ceil(len / 8));
      for (let s = 0; s < n; s++) samples.push([a[0] + ((b[0] - a[0]) * (s + 0.5)) / n, a[1] + ((b[1] - a[1]) * (s + 0.5)) / n]);
    }
    if (!samples.length) continue;
    const tol = 4 + (r.width || 6) / 2;
    const votes = new Map();
    for (const [x, z] of samples) {
      const cand = new Set();
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (const li of grid.get(key(Math.floor(x / G) + di, Math.floor(z / G) + dj)) || []) cand.add(li);
      let best = -1, bd = tol;
      for (const li of cand) { const d = distToPolyline(x, z, nameLines[li].pts); if (d < bd) { bd = d; best = li; } }
      if (best >= 0) votes.set(nameLines[best].name, (votes.get(nameLines[best].name) || 0) + 1);
    }
    let top = null, tv = 0;
    for (const [nm, v] of votes) if (v > tv) { tv = v; top = nm; }
    if (top && tv >= Math.max(1, samples.length * 0.5)) {
      const l = nameLines.find((x) => x.name === top);
      r.name = top;
      if (l.latin) r.nameLatin = l.latin;
      if (l.names) r.names = l.names;
      named++;
    }
  }
  return named;
}

/**
 * The scene's POIs, addresses and road names from what the sources returned (osm.pois, osm.nameLines, osm.housenumbers,
 * osm.places from Overture). Mutates roads (names); returns { pois, addresses, stats }.
 */
export function buildNames(frame, osm, roads, rect, buildings = []) {
  const stats = { poisIn: (osm.pois || []).length, pois: 0, overture: 0, roadsNamed: 0, addresses: 0 };
  let pois = [];
  for (const raw of osm.pois || []) { const p = poiOf(raw, frame, rect); if (p) pois.push(p); }
  // the same POI from two tiles (tile buffers): same name within 3 m
  pois = dedupe(pois, 3);
  // Overture places where OSM is thin: only those with no OSM POI within 8 m
  for (const raw of osm.places || []) {
    const p = poiOf(raw, frame, rect);
    if (!p) continue;
    if (pois.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 8)) continue;
    pois.push(p); stats.overture++;
  }
  // most important first (OpenMapTiles rank; named before unnamed)
  pois.sort((a, b) => (!!b.name - !!a.name) || ((a.rank ?? 50) - (b.rank ?? 50)));
  if (pois.length > MAX_POIS) pois.length = MAX_POIS;
  stats.pois = pois.length;
  // places of worship tell the building what it is (FORMAT_NOTES B12): the building around such a POI
  for (const p of pois) {
    if (p.type !== 'place_of_worship' && !/^(mosque|church|temple|synagogue|shrine|chapel|cathedral)$/.test(p.type)) continue;
    for (const b of buildings) {
      if (b.kind !== 'yes' || !b.outline) continue;
      if (inRing(p.x, p.z, b.outline)) { b.kind = 'place_of_worship'; if (p.religion) b.religion = p.religion; break; }
    }
  }
  // road names
  const lines = [];
  for (const l of osm.nameLines || []) {
    const nm = namesOf(l.tags || {});
    if (!nm) continue;
    lines.push({ pts: l.pts.map(([lon, lat]) => frame.toLocal(lon, lat)), ...nm });
  }
  stats.roadsNamed = nameRoads(roads, lines);
  // house numbers
  let addresses = [];
  for (const h of osm.housenumbers || []) {
    const n = clean(h.n);
    if (!n || n.length > 12) continue;
    const [x, z] = frame.toLocal(h.lon, h.lat);
    if (!(x > rect.x0 && x < rect.x1 && z > rect.z0 && z < rect.z1)) continue;
    addresses.push({ x: r1(x), z: r1(z), n });
  }
  addresses = dedupe(addresses.map((a) => ({ ...a, name: a.n })), 1).map(({ name, ...a }) => a);
  if (addresses.length > MAX_ADDRESSES) addresses.length = MAX_ADDRESSES;
  stats.addresses = addresses.length;
  return { pois, addresses, stats };
}

function dedupe(list, d) {
  const out = [];
  const G = new Map();
  for (const p of list) {
    const i = Math.floor(p.x / 10), j = Math.floor(p.z / 10);
    let dup = false;
    for (let di = -1; di <= 1 && !dup; di++) for (let dj = -1; dj <= 1 && !dup; dj++) for (const q of G.get(`${i + di},${j + dj}`) || []) if (q.name === p.name && q.type === p.type && Math.hypot(q.x - p.x, q.z - p.z) < d) { dup = true; break; }
    if (dup) continue;
    out.push(p);
    const k = `${i},${j}`;
    if (!G.has(k)) G.set(k, []);
    G.get(k).push(p);
  }
  return out;
}

function inRing(x, z, r) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i], b = r[j];
    if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}

/** POIs from Overpass nodes (shop / amenity / tourism / craft with a name) as raw POIs. */
export function overpassPois(json) {
  const out = [];
  for (const e of json?.elements || []) {
    if (e.type !== 'node' || !e.tags) continue;
    const t = e.tags;
    if (t['addr:housenumber'] && !t.shop && !t.amenity) { continue; }
    if (!(t.shop || t.amenity || t.tourism || t.craft || t.office)) continue;
    out.push({ lon: e.lon, lat: e.lat, tags: t });
  }
  return out;
}
export function overpassHousenumbers(json) {
  const out = [];
  for (const e of json?.elements || []) if (e.type === 'node' && e.tags && e.tags['addr:housenumber']) out.push({ lon: e.lon, lat: e.lat, n: e.tags['addr:housenumber'] });
  return out;
}
