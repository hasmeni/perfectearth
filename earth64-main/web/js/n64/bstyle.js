// Building style classification: which facade style, variant, tint, roof form and roof material each
// building gets, from the region (bbox lat/lon), its height / footprint / kind / name, the photo's roof
// colour, and its neighbours (a block of touching buildings shares a style family; variant and tint
// vary per building seed).
//
// The style table follows docs/LOOK.md's "facades" / "roofs" schema; the art manifest's sections
// override / extend these defaults entry by entry.
import { placeOf } from './worldregion.js';
import { CULTURES, defaultHeight, guessedHeight, prepWorld, roleOf, familyFor, roofHabit, roofMatWorld, photoRidge, worshipKind } from './archfamily.js';
import { makeSampler } from './texture.js';
const luma = (c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];

// ---- the built-in style table (placeholder textures in facadetex.js) -------------------------------
// storey / groundStorey / bay in metres; colors: tint multipliers (x/255) for the vertex colours
export const FACADES = {
  haussmann: { upper: ['facade/haussmann_upper_a', 'facade/haussmann_upper_b'], ground: ['facade/haussmann_ground_a'], storey: 3.1, groundStorey: 4.6, bay: 3.1,
    cornice: 'facade/cornice_stone', roof: ['zinc', 'slate'], colors: [[226, 212, 184], [232, 220, 196], [218, 204, 178], [236, 226, 206]], region: ['paris'], minH: 8, maxH: 40, parapet: false, plinth: true },
  vienna_stucco: { upper: ['facade/vienna_upper_a', 'facade/vienna_upper_b'], ground: ['facade/vienna_ground_a'], storey: 3.6, groundStorey: 4.6, bay: 3.2,
    cornice: 'facade/cornice_stone', roof: ['terracotta', 'slate', 'copper'], colors: [[232, 200, 120], [236, 222, 186], [226, 194, 178], [214, 212, 204], [204, 212, 186], [222, 182, 124], [236, 232, 222], [198, 206, 212]], region: ['vienna'], minH: 6, maxH: 40, parapet: false, plinth: true },
  mediterranean: { upper: ['facade/mediterranean_upper_a', 'facade/mediterranean_upper_b'], ground: ['facade/mediterranean_ground_a'], storey: 3.4, groundStorey: 4.2, bay: 3.4,
    cornice: 'facade/cornice_stone', roof: ['terracotta'], colors: [[214, 150, 88], [200, 116, 78], [222, 178, 104], [212, 148, 128], [226, 200, 160], [190, 104, 70]], region: ['rome', 'italy', 'iberia', 'greece'], minH: 4, maxH: 35, parapet: false, plinth: false },
  brick_warehouse: { upper: ['facade/brick_warehouse_upper_a'], ground: ['facade/brick_warehouse_ground_a'], storey: 3.4, groundStorey: 4.4, bay: 3.0,
    cornice: 'facade/cornice_stone', roof: ['copper', 'slate'], colors: [[150, 64, 46], [126, 52, 40], [138, 74, 52], [160, 76, 54]], region: ['hamburg', 'north_germany', 'netherlands'], minH: 6, maxH: 45, parapet: true, plinth: true },
  brownstone: { upper: ['facade/brownstone_upper_a'], ground: ['facade/brownstone_ground_a'], storey: 3.3, groundStorey: 3.8, bay: 2.8,
    cornice: 'facade/cornice_stone', roof: ['tar_flat'], colors: [[122, 82, 62], [108, 72, 56], [134, 94, 72], [146, 70, 54]], region: ['nyc'], minH: 6, maxH: 22, parapet: true, plinth: false },
  artdeco_stone: { upper: ['facade/artdeco_stone_upper_a'], ground: ['facade/artdeco_stone_ground_a'], storey: 3.6, groundStorey: 6.0, bay: 3.0,
    cornice: 'facade/cornice_stone', roof: ['tar_flat', 'gravel_flat'], colors: [[214, 202, 178], [206, 196, 176], [196, 184, 164], [222, 214, 196]], region: ['nyc', 'chicago'], minH: 20, maxH: 400, parapet: true, plinth: false },
  glass_tower: { upper: ['facade/glass_tower_upper_a', 'facade/glass_tower_upper_b'], ground: ['facade/glass_tower_ground_a'], groundColors: [[64, 70, 78], [96, 96, 100]], storey: 3.8, groundStorey: 6.0, bay: 3.0,
    cornice: null, roof: ['gravel_flat', 'tar_flat'], colors: [[92, 124, 152], [76, 128, 128], [108, 118, 130], [70, 96, 124]], region: [], minH: 30, maxH: 600, parapet: true, plinth: false },
  modern_office: { upper: ['facade/modern_office_upper_a'], ground: ['facade/modern_office_ground_a'], storey: 3.6, groundStorey: 4.5, bay: 3.0,
    cornice: null, roof: ['gravel_flat', 'tar_flat'], colors: [[214, 212, 204], [200, 200, 196], [226, 222, 210], [184, 188, 192]], region: [], minH: 8, maxH: 200, parapet: true, plinth: false },
  concrete_residential: { upper: ['facade/concrete_residential_upper_a'], ground: ['facade/concrete_residential_ground_a'], storey: 2.9, groundStorey: 3.2, bay: 3.2,
    cornice: null, roof: ['gravel_flat', 'tar_flat'], colors: [[208, 202, 190], [214, 206, 186], [196, 198, 196], [222, 210, 190]], region: [], minH: 6, maxH: 80, parapet: true, plinth: false },
  plaster_generic: { upper: ['facade/plaster_generic_upper_a', 'facade/plaster_generic_upper_b'], ground: ['facade/plaster_generic_ground_a'], storey: 3.0, groundStorey: 3.6, bay: 3.2,
    cornice: 'facade/cornice_stone', roof: ['terracotta', 'slate'], colors: [[232, 226, 212], [226, 212, 184], [222, 206, 196], [212, 218, 204], [230, 212, 168], [206, 206, 200]], region: [], minH: 0, maxH: 40, parapet: false, plinth: true },
  alpine_chalet: { upper: ['facade/alpine_chalet_upper_a'], ground: ['facade/alpine_chalet_ground_a'], storey: 2.8, groundStorey: 3.0, bay: 3.0,
    cornice: null, roof: ['wood_shingle', 'slate', 'terracotta'], colors: [[124, 80, 50], [108, 70, 44], [140, 96, 62]], groundColors: [[238, 234, 224], [232, 226, 210]], region: ['alps'], minH: 0, maxH: 16, parapet: false, plinth: true, lowerUse: 'ground' },
  church_stone: { upper: ['facade/church_stone_upper_a'], ground: ['facade/church_stone_ground_a'], storey: 6.0, groundStorey: 7.0, bay: 4.0,
    cornice: 'facade/cornice_stone', roof: ['slate', 'copper', 'terracotta'], colors: [[196, 184, 162], [206, 194, 170], [186, 178, 166]], region: [], minH: 0, maxH: 200, parapet: false, plinth: true },
  industrial: { upper: ['facade/industrial_upper_a'], ground: ['facade/industrial_ground_a'], storey: 4.0, groundStorey: 5.0, bay: 4.0,
    cornice: null, roof: ['tar_flat', 'zinc'], colors: [[186, 190, 186], [176, 186, 196], [196, 186, 170], [160, 170, 160]], region: [], minH: 0, maxH: 30, parapet: false, plinth: false },
  suburban_house: { upper: ['facade/suburban_house_upper_a'], ground: ['facade/suburban_house_ground_a'], storey: 2.8, groundStorey: 2.8, bay: 3.2,
    cornice: null, roof: ['slate', 'wood_shingle'], colors: [[232, 228, 214], [214, 222, 232], [236, 226, 200], [206, 222, 206]], region: ['usa'], minH: 0, maxH: 10, parapet: false, plinth: false },
};

export const ROOFS = {
  terracotta: { tex: 'roof/terracotta', pitched: true, color: [184, 88, 58] },
  slate: { tex: 'roof/slate', pitched: true, color: [88, 92, 104] },
  zinc: { tex: 'roof/zinc', pitched: true, color: [150, 158, 166] },
  copper: { tex: 'roof/copper', pitched: true, color: [92, 164, 140] },
  gravel_flat: { tex: 'roof/gravel_flat', pitched: false, color: [168, 164, 156] },
  tar_flat: { tex: 'roof/tar_flat', pitched: false, color: [96, 96, 98] },
  wood_shingle: { tex: 'roof/wood_shingle', pitched: true, color: [120, 92, 70] },
  glass: { tex: 'roof/glass', pitched: true, color: [120, 144, 166] },
};

// ---- regions: [name, south, west, north, east] (first match wins; small areas first) ---------------
const REGIONS = [
  ['paris', 48.80, 2.22, 48.92, 2.47],
  ['vienna', 48.10, 16.18, 48.33, 16.58],
  ['hamburg', 53.39, 9.70, 53.74, 10.33],
  ['rome', 41.80, 12.35, 41.99, 12.62],
  ['nyc', 40.49, -74.27, 40.92, -73.68],
  ['chicago', 41.64, -87.94, 42.03, -87.52],
  ['alps', 45.8, 5.9, 47.85, 16.0],          // Switzerland, Tyrol, Salzkammergut, Bavarian Alps
  ['netherlands', 50.75, 3.3, 53.6, 7.2],
  ['north_germany', 52.0, 6.5, 55.1, 14.5],
  ['italy', 36.6, 6.6, 46.0, 18.6],
  ['iberia', 36.0, -9.5, 43.8, 3.3],
  ['greece', 34.8, 19.3, 41.8, 28.3],
  ['central_europe', 45.0, 5.0, 55.0, 24.0],
  ['europe', 35.0, -11.0, 71.0, 40.0],
  ['usa', 24.0, -125.0, 49.5, -66.0],
];
export function regionOf(lat, lon) {
  for (const [name, s, w, n, e] of REGIONS) if (lat >= s && lat <= n && lon >= w && lon <= e) return name;
  return 'world';
}

// style mixes per region: [style, weight] for ordinary (non-landmark, non-tower) buildings
const MIX = {
  paris: [['haussmann', 0.9], ['plaster_generic', 0.07], ['modern_office', 0.03]],
  vienna: [['vienna_stucco', 0.78], ['plaster_generic', 0.14], ['haussmann', 0.08]],
  hamburg: [['brick_warehouse', 0.62], ['plaster_generic', 0.16], ['modern_office', 0.22]],
  rome: [['mediterranean', 0.92], ['plaster_generic', 0.08]],
  italy: [['mediterranean', 0.8], ['plaster_generic', 0.2]],
  iberia: [['mediterranean', 0.7], ['plaster_generic', 0.3]],
  greece: [['mediterranean', 0.5], ['plaster_generic', 0.5]],
  nyc: [['brownstone', 0.45], ['artdeco_stone', 0.35], ['modern_office', 0.2]],
  chicago: [['artdeco_stone', 0.5], ['brownstone', 0.2], ['modern_office', 0.3]],
  alps: [['alpine_chalet', 0.55], ['plaster_generic', 0.45]],
  netherlands: [['brick_warehouse', 0.7], ['plaster_generic', 0.3]],
  north_germany: [['brick_warehouse', 0.5], ['plaster_generic', 0.5]],
  central_europe: [['plaster_generic', 0.7], ['vienna_stucco', 0.2], ['concrete_residential', 0.1]],
  europe: [['plaster_generic', 0.75], ['concrete_residential', 0.25]],
  usa: [['suburban_house', 0.5], ['modern_office', 0.3], ['concrete_residential', 0.2]],
  world: [['plaster_generic', 0.6], ['concrete_residential', 0.25], ['modern_office', 0.15]],
};
const EUROPE_PITCHED = new Set(['paris', 'vienna', 'hamburg', 'rome', 'italy', 'iberia', 'greece', 'alps', 'netherlands', 'north_germany', 'central_europe', 'europe']);

export const hash32 = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15; return h >>> 0; };
const pick = (list, u) => { let t = list.reduce((a, [, w]) => a + w, 0) * u; for (const [v, w] of list) { if ((t -= w) <= 0) return v; } return list[list.length - 1][0]; };

// the photo's roof colour -> a roof material
export function roofMaterialFromColor(c, region, pitched) {
  if (!c) return pitched ? 'slate' : 'gravel_flat';
  const [r, g, b] = c;
  const l = luma(c);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), sat = mx ? (mx - mn) / mx : 0;
  if (r > g * 1.14 && r > b * 1.25 && sat > 0.16) return pitched ? 'terracotta' : 'tar_flat';
  if (g > r * 1.14 && g >= b * 0.98 && sat > 0.2) return pitched ? 'copper' : 'gravel_flat';
  if (!pitched) return l > 128 ? 'gravel_flat' : 'tar_flat';
  if (l < 95) return region === 'alps' ? 'wood_shingle' : 'slate';
  if (b > r * 1.04 || region === 'paris') return 'zinc';
  return l > 150 ? 'zinc' : 'slate';
}

// blocks: buildings that touch (bounding boxes within `gap` units and an outline vertex near the
// other's outline) -> component ids
function blocks(blds, gap) {
  const parent = blds.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const cell = 4 * gap + 1;
  const grid = new Map();
  blds.forEach((b, i) => { for (const p of b.outer) { const k = `${Math.floor(p[0] / cell)},${Math.floor(p[1] / cell)}`; if (!grid.has(k)) grid.set(k, []); grid.get(k).push([i, p]); } });
  for (const [k, list] of grid) {
    const [cx, cz] = k.split(',').map(Number);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const other = grid.get(`${cx + dx},${cz + dz}`);
      if (!other) continue;
      for (const [i, p] of list) for (const [j, q] of other) if (i < j && Math.abs(p[0] - q[0]) < gap && Math.abs(p[1] - q[1]) < gap) parent[find(i)] = find(j);
    }
  }
  return blds.map((_, i) => find(i));
}


// classify every prepared building (buildings.js prepareBuildings): sets b.style (name), b.facade
// (the style entry), b.variant, b.tint [r,g,b] multipliers, b.roofMat (ROOFS key), b.wantPitched, and the world
// model's b.role / b.culture / b.arch (archfamily.js). France, the German-speaking countries and the
// Mediterranean (and New York / Chicago) keep the original city mixes for their ordinary urban buildings;
// everything else on Earth is decided by archfamily.js from the place's culture, climate and the data.
const LEGACY_CULT = new Set(['fr', 'central', 'med']);
const WORSHIP_STYLE = { mosque: 'mosque_stone', thai: 'thai_temple', east: 'east_temple', orthodox: 'orthodox', church: 'church_stone', hindu: 'colonial_arcade' };
export function classifyBuildings(scene, blds, P, lib = null) {
  // the art manifest's entries win; fields it does not have (parapet, plinth, lowerUse) stay from here
  const facades = { ...FACADES };
  for (const [k, v] of Object.entries(lib?.manifest?.facades || {})) facades[k] = { ...(FACADES[k] || {}), ...v, ...(v.colors ? { groundColors: undefined } : {}) };
  const roofs = { ...ROOFS, ...(lib?.manifest?.roofs || {}) };
  const bb = scene.bbox || { south: 0, west: 0, north: 0, east: 0 };
  const region = regionOf((bb.south + bb.north) / 2, (bb.west + bb.east) / 2);
  const place = placeOf(scene);
  const cult = place.culture;
  const legacy = LEGACY_CULT.has(cult) || (cult === 'us' && (region === 'nyc' || region === 'chicago'));
  const mix = MIX[region] || MIX.world;
  const comp = blocks(blds, 1.2 * P.U);
  const compN = new Map();
  for (const c of comp) compN.set(c, (compN.get(c) || 0) + 1);
  prepWorld(blds, P);
  const sampler = P.img ? makeSampler(P.img) : null;
  const europe = EUROPE_PITCHED.has(region);
  const historic = /vienna|paris|rome|italy|central_europe|alps|iberia|greece|europe|hamburg|north_germany|netherlands/.test(region);
  const RELIGIOUS_KIND = /church|cathedral|chapel|religious|temple|mosque|synagogue|basilica|monastery|shrine|place_of_worship/;
  const RELIGIOUS_NAME = /kirche|\bdom\b|cathedral|church|chapel|kapelle|münster|basilica|basilika|duomo|chiesa|église|eglise|cattedrale|stift|mosque|moschee|camii|cami\b|masjid|mescit|\bwat\b|temple|jinja|shrine|-ji\b|pagoda|sobor|khram|cerkov/i;
  // blocks holding a church (or a tall tower part in a historic centre): their parts are the church
  const churchBlock = new Set();
  blds.forEach((b, i) => {
    const hM = (b.top - b.gmax) * P.mpu, areaM = b.areaU * P.mpu * P.mpu;
    if (RELIGIOUS_KIND.test(String(b.src.kind || '')) || RELIGIOUS_NAME.test(String(b.src.name || '')) || (b.src.kind === 'part' && historic && hM > 45 && areaM < 5000)) churchBlock.add(comp[i]);
  });
  const worshipStyle = WORSHIP_STYLE[worshipKind(place)] || 'church_stone';
  for (let i = 0; i < blds.length; i++) {
    const b = blds[i];
    const src = b.src;
    const kind = String(src.kind || ''), name = String(src.name || '');
    const hM = (b.top - b.gmax) * P.mpu;
    const areaM = b.areaU * P.mpu * P.mpu;
    const hb = hash32(b.id), hc = hash32(`blk${comp[i]}`);
    const u = (k, h = hb) => (hash32(`${h}:${k}`) % 100000) / 100000;
    const attachedN = compN.get(comp[i]) || 1;
    const role = roleOf(b, P, place, attachedN);
    b.role = role;
    b.culture = cult;
    b.place = place;
    let style;
    const religious = RELIGIOUS_KIND.test(kind) || RELIGIOUS_NAME.test(name);
    const landmarkStone = /castle|palace|museum|government|public|civic|townhall/.test(kind) || /palais|palast|palazzo|palace|museum|rathaus|schloss|colosseo|colosseum|amphitheat/i.test(name);
    if (legacy) {
      // ---- the original rules (France, Central Europe, the Mediterranean, New York, Chicago)
      if (religious || (kind === 'part' && churchBlock.has(comp[i]) && hM > 8)) style = 'church_stone';
      else if (/garage|shed|hut|service|toilets|kiosk|carport|transformer|roof|cabin|container/.test(kind) || hM < 3.6 || areaM < 25) style = region === 'alps' ? 'alpine_chalet' : 'plaster_generic';
      else if (/warehouse|industrial|factory|manufacture/.test(kind)) style = region === 'hamburg' || region === 'north_germany' || region === 'netherlands' ? 'brick_warehouse' : 'industrial';
      // (a tall, big building in a historic European centre is a monument -- an opera house, a palace --
      // not an office tower: the city's stone)
      else if (historic && hM > 45 && hM < 95 && areaM > 300 && !/office|commercial/.test(kind)) style = region === 'paris' ? 'haussmann' : region === 'rome' || region === 'italy' ? 'mediterranean' : 'church_stone';
      else if (hM > 75 || (hM > 45 && region !== 'nyc' && region !== 'chicago')) style = (region === 'nyc' || region === 'chicago') ? (u('tower', hc) < 0.5 ? 'artdeco_stone' : 'glass_tower') : (u('tower', hc) < 0.6 ? 'glass_tower' : 'modern_office');
      else if (areaM > 8000 && b.holes.length && historic && hM > 15) style = region === 'paris' ? 'haussmann' : 'church_stone'; // (an amphitheatre / a palace ring: stone)
      else if (landmarkStone && areaM > 400) style = region === 'rome' || region === 'italy' ? 'mediterranean' : 'church_stone';
      else if (/office|commercial|apartments|yes|part/.test(kind) && (region === 'hamburg' || region === 'netherlands') && hM < 32 && u('brick', hc) < 0.8) style = 'brick_warehouse';
      else if (/office|commercial/.test(kind) && hM > 14 && region !== 'vienna' && region !== 'paris' && region !== 'rome') style = u('off', hc) < 0.6 ? 'modern_office' : 'glass_tower';
      else if (role === 'farm' && region !== 'alps') style = familyFor(cult, 'farm', place, b, u('fam', hc));
      else {
        // the block's family, unless it does not fit this building's height
        let s = pick(mix, u('fam', hc));
        const f = facades[s];
        if (f && (hM < (f.minH ?? 0) || hM > (f.maxH ?? 999))) s = pick(mix.filter(([n]) => facades[n] && hM >= (facades[n].minH ?? 0) && hM <= (facades[n].maxH ?? 999)).concat([['plaster_generic', 0.01]]), u('fam2', hb));
        if (region === 'nyc' && hM > 24 && s === 'brownstone') s = 'artdeco_stone';
        style = s;
      }
    } else if (religious || (kind === 'part' && churchBlock.has(comp[i]) && hM > 8)) {
      style = facades[worshipStyle] ? worshipStyle : 'church_stone';
      b.worship = worshipKind(place);
    } else {
      // ---- the world model: the culture's family for this role; a block shares its family where the role
      // allows (a street of shophouses, a row of canal houses), towers and houses choose their own
      const shared = role === 'urban' || role === 'narrow' || role === 'tiny';
      let s = familyFor(cult, role, place, b, u('fam', shared ? hc : hb));
      // (a default height -- the data does not know it -- is set from the style afterwards: any style fits)
      const fits = (n) => facades[n] && (guessedHeight(b) && hM < 13 || hM >= (facades[n].minH ?? 0) * 0.8 && hM <= (facades[n].maxH ?? 999) * 1.25);
      for (let k = 0; k < 4 && !fits(s); k++) s = familyFor(cult, role, place, b, u(`fam${k + 2}`, hb));
      if (!fits(s)) s = familyFor(cult, hM > 30 ? 'tower' : hM > 14 ? 'slab' : 'house', place, b, u('famx', hb));
      if (!facades[s]) s = hM > 40 ? 'modern_office' : 'plaster_generic';
      // (shacks need the photo's word for it: a rusty / bare tin roof; a bigger one with a concrete looking
      // roof is a small concrete house)
      if (s === 'informal') {
        const rc = src.roofColor;
        const rusty = rc && rc[0] > rc[2] * 1.15 && luma(rc) < 170;
        if (areaM > 45 && !rusty) s = familyFor(cult, 'house', place, b, u('famh', hb)) === 'informal' ? 'plaster_generic' : familyFor(cult, 'house', place, b, u('famh', hb));
      }
      style = s;
    }
    // temples by their shape and roof (no tags needed): a big standalone low hall under a dark tiled roof in
    // East Asia; a standalone hall under a glazed orange / green roof in Buddhist South-East Asia
    if (!legacy && !b.worship && attachedN <= 2 && hM < 24 && b.localCover < 0.45) {
      const rc = src.roofColor;
      const rl = rc ? luma(rc) : 128, sat = rc ? (Math.max(...rc) - Math.min(...rc)) / Math.max(1, Math.max(...rc)) : 0;
      // (a temple shows its big pitched roof in the photo: the sun and shade halves differ)
      const ridgeT = () => (sampler && b.shape.short > 6 ? photoRidge(b, P, sampler) : 0);
      if (/jp|kr|cn/.test(cult) && areaM > 280 && areaM < 4000 && hM < 15 && rl < 125 && sat < 0.25 && b.shape.fill > 0.7 && b.localCover < 0.38 && facades.east_temple && ridgeT() > 0.14) { style = 'east_temple'; b.worship = 'east'; }
      else if (place.religion === 'buddhist' && areaM > 120 && areaM < 3000 && rc && sat > 0.3 && (rc[0] > rc[2] * 1.4 || rc[1] > rc[0] * 1.1) && b.shape.fill > 0.75 && facades.thai_temple) { style = 'thai_temple'; b.worship = 'thai'; }
    }
    if (!facades[style]) style = 'plaster_generic';
    if (!legacy) {
      const dh = defaultHeight(b, style, role, u('dh'));
      if (dh && dh < hM) { b.top = Math.round(b.gmax + dh * P.U); b.hM = dh; }
    }
    const f = facades[style];
    b.worshipFacade = facades[worshipStyle] ? { style: worshipStyle, facade: facades[worshipStyle] } : null;
    b.region = region;
    b.style = style;
    b.facade = f;
    b.variant = Math.floor(u('var') * 1000);
    b.blockId = comp[i];
    // wall colour: the style's palette, by block and building (neighbours in a block differ); a slight
    // brightness jitter per building. Recolourable textures are painted in it, others tinted by it
    const cols = f.colors && f.colors.length ? f.colors : [[230, 226, 216]];
    const ci = (hash32(`${hc}:c`) + i * 7 + (u('tintb') < 0.5 ? 0 : 3)) % cols.length;
    b.wallRGB = cols[ci];
    const gcols = f.groundColors && f.groundColors.length ? f.groundColors : null;
    b.groundRGB = gcols ? gcols[ci % gcols.length] : cols[ci];
    b.jitter = 1 + (u('jit') - 0.5) * 0.1;
    // (tints a little more saturated than the palette: baked light and fog wash colours out)
    const l = 0.3 * b.wallRGB[0] + 0.59 * b.wallRGB[1] + 0.11 * b.wallRGB[2];
    b.tint = b.wallRGB.map((v) => Math.max(0, Math.min(1, ((l + (v - l) * 1.45) / 255) * b.jitter)));
    // roofs: pitched when tagged; else inferred
    const shape = String(src.roofShape || 'flat');
    const tagged = shape !== 'flat' || (src.heightSource === 'osm-height' && Number.isFinite(src.roofHeight) && src.roofHeight > 0);
    const photoMat = roofMaterialFromColor(src.roofColor, region, true);
    const photoFlat = roofMaterialFromColor(src.roofColor, region, false);
    const lum = src.roofColor ? luma(src.roofColor) : 128;
    let pitched = false;
    if (legacy) {
      // small / medium European buildings with a tiled / slate looking photo roof; flat for big, tall, modern ones
      if (tagged && shape !== 'flat') pitched = !/^(flat)$/.test(shape);
      else if (europe && style !== 'glass_tower' && style !== 'modern_office' && style !== 'concrete_residential' && style !== 'industrial' && hM < 34 && (areaM < 6000 || photoMat === 'terracotta')) {
        // a tiled / slate / copper looking roof in the photo (light grey gravel = flat)
        pitched = photoMat === 'terracotta' || photoMat === 'copper' || photoMat === 'wood_shingle' || (lum < 150 && areaM < 2500) || region === 'alps';
      } else if ((region === 'usa' || region === 'nyc' || region === 'chicago') && hM < 10 && areaM < 400) pitched = true;
      // (Paris: Haussmann blocks wear zinc mansards, big blocks and courtyards included)
      if (style === 'haussmann' && hM > 8 && hM < 45) pitched = true;
      if (role === 'farm' && !tagged) pitched = true;
      b.wantPitched = pitched;
      b.roofShapeTag = tagged ? shape : null;
      b.roofMat = pitched ? (roofs[photoMat] && roofs[photoMat].pitched !== false ? photoMat : (f.roof || []).find((r) => roofs[r]?.pitched) || 'slate') : (roofs[photoFlat] ? photoFlat : 'gravel_flat');
      if (style === 'haussmann' && pitched && b.roofMat !== 'slate') b.roofMat = 'zinc';
      if (role === 'farm' && pitched && roofs.tin_grey && !/terracotta|slate/.test(b.roofMat)) b.roofMat = u('farmroof') < 0.6 ? 'tin_grey' : 'tin_red';
    } else {
      const habit = b.worship === 'east' ? { p: 1, mats: ['kawara'], angle: 30, gable: 0 } : b.worship === 'thai' ? { p: 1, mats: ['thai_glazed'], angle: 46, gable: 1 } : roofHabit(cult, role, place);
      let p = habit.p;
      // the photo: a visible ridge (sun and shade halves) or a tile / tin colour makes a pitched roof likely,
      // a light uniform slab a flat one
      if (sampler && b.shape.short > 4 && hM < 30) {
        const ridge = photoRidge(b, P, sampler);
        b.photoRidge = ridge;
        if (ridge > 0.16) p = Math.min(1, p + 0.45); else if (ridge < 0.05 && p < 0.95) p *= 0.55;
      }
      if (photoMat === 'terracotta' && habit.p > 0) p = Math.min(1, p + 0.3);
      if (place.climate === 'arid' && !b.worship) p = Math.min(p, 0.08);
      // (a dense block of mid-rise buildings: flat roofs; pitched ones are for houses and low rows)
      if (!b.worship && hM > 13 && b.localCover > 0.42 && !tagged) p *= 0.35; // (desert: flat roofs, whatever the photo shading)
      if (hM > 30 || areaM > 3000 || role === 'tower' || role === 'slab' && hM > 18) p = 0;
      if (tagged) p = shape !== 'flat' ? 1 : 0;
      if (b.worship === 'east' || b.worship === 'thai') p = 1;
      pitched = u('pitch') < p;
      b.wantPitched = pitched;
      b.roofShapeTag = tagged ? shape : null;
      b.roofAngle = habit.angle || null;
      b.gableWanted = u('gable') < (habit.gable ?? 0.5);
      const flatMat = place.climate === 'arid' || /mena|gulf|maghreb|sa/.test(cult) ? (roofs.concrete_flat ? (style === 'adobe_riad' || style === 'mudbrick') && roofs.mud_flat ? 'mud_flat' : 'concrete_flat' : photoFlat) : photoFlat;
      const wm = pitched ? roofMatWorld(src.roofColor, habit.mats?.length ? habit : { ...habit, mats: f.roof || [] }, place) : flatMat;
      b.roofMat = roofs[wm] ? wm : pitched ? 'slate' : 'gravel_flat';
      if ((style === 'informal' || cult === 'africa' && role === 'tiny') && /terracotta|slate/.test(b.roofMat) && roofs.tin_rust) b.roofMat = 'tin_rust';
      if (b.worship === 'thai' && roofs.thai_glazed) b.roofMat = 'thai_glazed';
      if (b.worship === 'east' && roofs.kawara) b.roofMat = 'kawara';
      if (b.worship) b.overhang = b.worship === 'east' ? 3.2 : 2.2;
      // the culture's detail habits (archfamily.js det): per building, by probability
      const det = (CULTURES[cult] || CULTURES.world).det || {};
      const has = (k, mul = 1) => u(`d_${k}`) < (det[k] || 0) * mul;
      const lowRes = role === 'house' || role === 'urban' || role === 'narrow' || role === 'slab' || role === 'tiny';
      b.arch = {
        ac: lowRes && has('ac') && !/church|mosque|temple|orthodox|barn|machiya|informal|mudbrick/.test(style),
        tanks: !pitched && has('tanks') && role !== 'tower' ? det.tankKind || 'white' : null,
        solar: !pitched && has('solar') && role !== 'tower',
        dishes: !pitched && has('dishes') && lowRes,
        crenel: !pitched && has('crenel') && style === 'adobe_riad',
        gables: pitched && has('gables') && style === 'dutch_canal',
        signs: has('signs') && (role === 'urban' || role === 'narrow' || style === 'hk_tenement' || style === 'jp_commercial'),
      };
    }
    b.roofDef = roofs[b.roofMat];
  }
  return { region, facades, roofs, place };
}
