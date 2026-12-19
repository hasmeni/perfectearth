// The world architecture model: which facade family, roof form and details a building gets
// anywhere on Earth. Inputs are all data: the place (worldregion.js: country -> culture, religion, climate,
// overlays, photo), the building's own geometry (height, footprint, elongation, attached to a block or
// detached), its surroundings (local density, typical footprint size), the photo (roof colour, a ridge
// in the roof), OSM tags when present. No per-city rules.
//
//   role      what the building is: tower | slab | urban | house | shed | industrial | farm
//   family    a facade style of the manifest (facades.py + world_styles.py), picked from the culture's mix
//             for the role (weights), filtered by the style's height range
//   roof      pitched or flat, material, angle, gable vs hip -- the culture's roof habits for the role,
//             corrected by the photo (a tiled / tin colour, a visible ridge)
//   details   b.arch = { ac, tanks, solar, dishes, bands, pilasters, gable, shutters, ... } for buildings.js
const hash32 = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15; return h >>> 0; };

const luma = (c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];

// ---- culture tables -------------------------------------------------------------------------------------
// mix: role -> [[style, weight], ...]; roof: role -> { p: probability pitched, mats: [...], angle, gable: p }
// det: detail habits (probabilities per building)
const T = (s) => s.split(' ').map((x) => { const [n, w] = x.split(':'); return [n, Number(w || 1)]; });
export const CULTURES = {
  jp: {
    mix: { tower: T('glass_tower:5 modern_office:3 jp_mansion:2'), slab: T('jp_mansion:7 modern_office:2 modern_white:1'),
      urban: T('jp_house:4 jp_commercial:3 jp_mansion:3'), house: T('jp_house:8 jp_machiya:2'), narrow: T('jp_machiya:6 jp_house:4'),
      industrial: T('industrial:1'), shed: T('jp_house:1') },
    roof: { house: { p: 0.85, mats: ['kawara', 'tin_grey'], angle: 26, gable: 0.35 }, narrow: { p: 0.95, mats: ['kawara'], angle: 24, gable: 0.6 },
      urban: { p: 0.25, mats: ['kawara'], angle: 26, gable: 0.4 }, shed: { p: 0.6, mats: ['tin_grey'], angle: 15, gable: 1 } },
    det: { ac: 0.8, wires: 1, tanks: 0.15, signs: 0.6, stairs: 0.3 },
  },
  kr: {
    mix: { tower: T('glass_tower:5 modern_office:3 kr_apartment:2'), slab: T('kr_apartment:9 modern_office:1'),
      urban: T('jp_commercial:4 modern_white:3 cn_residential:3'), house: T('modern_white:5 jp_house:5'), industrial: T('industrial:1') },
    roof: { house: { p: 0.45, mats: ['kawara', 'tin_green'], angle: 24, gable: 0.4 } },
    det: { ac: 0.7, tanks: 0.25, signs: 0.6 },
  },
  cn: {
    mix: { tower: T('glass_tower:5 modern_office:2 cn_residential:3'), slab: T('cn_residential:8 soviet_panel:2'),
      urban: T('cn_residential:5 modern_white:2 plaster_generic:3'), house: T('plaster_generic:5 cn_residential:5'), industrial: T('industrial:1') },
    roof: { house: { p: 0.45, mats: ['kawara'], angle: 25, gable: 0.6 } },
    det: { ac: 0.85, tanks: 0.3, solar: 0.4 },
  },
  hk: {
    mix: { tower: T('hk_tenement:5 glass_tower:3 modern_office:2'), slab: T('hk_tenement:6 cn_residential:4'),
      urban: T('hk_tenement:8 modern_office:2'), house: T('hk_tenement:1'), industrial: T('industrial:1') },
    roof: { urban: { p: 0.03, mats: ['tin_grey'], angle: 18, gable: 0.5 }, house: { p: 0.2, mats: ['tin_grey', 'kawara'], angle: 22, gable: 0.5 } }, det: { ac: 1, signs: 0.9, tanks: 0.4 },
  },
  sea: {
    mix: { tower: T('glass_tower:5 tropical_concrete:3 modern_office:2'), slab: T('tropical_concrete:9 modern_white:1'),
      urban: T('sea_shophouse:6 tropical_concrete:4'), house: T('tropical_concrete:5 plaster_generic:3 sea_shophouse:2'),
      industrial: T('industrial:1'), shed: T('tropical_concrete:1') },
    roof: { house: { p: 0.85, mats: ['tin_grey', 'terracotta', 'tin_rust'], angle: 22, gable: 0.5 },
      urban: { p: 0.45, mats: ['terracotta', 'tin_grey'], angle: 24, gable: 0.7 }, shed: { p: 0.9, mats: ['tin_rust', 'tin_grey'], angle: 14, gable: 1 } },
    det: { ac: 0.85, tanks: 0.35, wires: 0.6, signs: 0.5 },
  },
  sa: {
    mix: { tower: T('glass_tower:4 modern_white:3 south_asia:3'), slab: T('south_asia:6 modern_white:4'),
      urban: T('south_asia:7 colonial_arcade:3'), house: T('south_asia:8 informal:2'), tiny: T('informal:7 south_asia:3'),
      industrial: T('industrial:1') },
    roof: { tiny: { p: 0.8, mats: ['tin_rust', 'tin_grey'], angle: 10, gable: 1 } },
    det: { ac: 0.6, tanks: 0.9, tankKind: 'black', wires: 0.8, signs: 0.6 },
  },
  mena: {
    mix: { tower: T('glass_tower:4 modern_white:3 arab_apartment:3'), slab: T('arab_apartment:7 modern_white:3'),
      urban: T('arab_apartment:9 colonial_arcade:1'), house: T('arab_apartment:8 modern_white:2'), industrial: T('industrial:1') },
    roof: {}, det: { ac: 0.7, tanks: 0.7, tankKind: 'white', dishes: 0.7, solar: 0.4 },
  },
  gulf: {
    mix: { tower: T('gulf_modern:5 glass_tower:5'), slab: T('gulf_modern:6 modern_white:4'), urban: T('gulf_modern:4 modern_white:4 arab_apartment:2'),
      house: T('modern_white:5 arab_apartment:5'), industrial: T('industrial:1') },
    roof: {}, det: { ac: 0.6, tanks: 0.5, tankKind: 'white', dishes: 0.3 },
  },
  maghreb: {
    mix: { tower: T('modern_white:5 arab_apartment:5'), slab: T('arab_apartment:7 modern_white:3'), urban: T('adobe_riad:8 arab_apartment:2'),
      house: T('adobe_riad:9 arab_apartment:1'), industrial: T('industrial:1') },
    roof: {}, det: { tanks: 0.4, tankKind: 'white', dishes: 0.8, solar: 0.2, crenel: 0.5 },
  },
  tr: {
    mix: { tower: T('glass_tower:5 modern_office:3 modern_white:2'), slab: T('modern_white:5 concrete_residential:5'),
      urban: T('plaster_generic:4 modern_white:3 arab_apartment:3'), house: T('plaster_generic:6 nordic_wood:2 modern_white:2'), industrial: T('industrial:1') },
    roof: { urban: { p: 0.6, mats: ['terracotta'], angle: 26, gable: 0.2 }, house: { p: 0.85, mats: ['terracotta'], angle: 26, gable: 0.3 } },
    det: { ac: 0.4, solar: 0.5, tanks: 0.3, tankKind: 'white', dishes: 0.3 },
  },
  africa: {
    mix: { tower: T('glass_tower:4 modern_office:3 africa_concrete:3'), slab: T('africa_concrete:7 modern_white:3'),
      urban: T('africa_concrete:9 colonial_arcade:1'), house: T('africa_concrete:7 informal:3'), tiny: T('informal:8 africa_concrete:2'),
      industrial: T('industrial:1'), shed: T('informal:1') },
    roof: { house: { p: 0.85, mats: ['tin_rust', 'tin_grey'], angle: 16, gable: 0.5 }, tiny: { p: 0.95, mats: ['tin_rust', 'tin_grey'], angle: 9, gable: 1 },
      urban: { p: 0.5, mats: ['tin_rust', 'tin_grey'], angle: 16, gable: 0.5 }, shed: { p: 0.9, mats: ['tin_rust'], angle: 9, gable: 1 } },
    det: { ac: 0.4, tanks: 0.5, tankKind: 'black', wires: 0.5 },
  },
  southafrica: {
    mix: { tower: T('glass_tower:5 modern_office:5'), slab: T('modern_white:6 concrete_residential:4'),
      urban: T('latin_colonial:5 plaster_generic:3 colonial_arcade:2'), house: T('suburban_house:5 latin_colonial:3 plaster_generic:2'),
      tiny: T('informal:7 plaster_generic:3'), industrial: T('industrial:1') },
    roof: { house: { p: 0.75, mats: ['tin_grey', 'terracotta', 'slate'], angle: 24, gable: 0.5 } },
    det: { solar: 0.2, tanks: 0.2, tankKind: 'black' },
  },
  latam: {
    mix: { tower: T('glass_tower:5 modern_white:3 modern_office:2'), slab: T('modern_white:6 concrete_residential:4'),
      urban: T('latin_colonial:6 modern_white:3 plaster_generic:1'), house: T('latin_colonial:6 plaster_generic:4'),
      informal: T('favela:9 latin_colonial:1'), industrial: T('industrial:1') },
    roof: { house: { p: 0.45, mats: ['terracotta', 'tin_grey'], angle: 24, gable: 0.4 }, informal: { p: 0.1, mats: ['tin_grey'], angle: 8, gable: 1 } },
    det: { tanks: 0.7, tankKind: 'blue', wires: 0.7, ac: 0.3 },
  },
  us: {
    mix: { tower: T('glass_tower:5 artdeco_stone:3 modern_office:2'), slab: T('modern_office:4 concrete_residential:3 us_commercial:3'),
      urban: T('us_commercial:5 brownstone:3 modern_office:2'), house: T('suburban_house:1'), farm: T('barn:7 industrial:3'),
      industrial: T('industrial:1'), shed: T('suburban_house:1') },
    roof: { house: { p: 0.92, mats: ['asphalt_shingle'], angle: 26, gable: 0.55 }, farm: { p: 0.85, mats: ['tin_grey', 'tin_red'], angle: 30, gable: 0.9 },
      shed: { p: 0.7, mats: ['asphalt_shingle', 'tin_grey'], angle: 20, gable: 0.8 } },
    det: { ac: 0.15, rooftopAC: 0.6 },
  },
  ca: { like: 'us' },
  anz: {
    mix: { tower: T('glass_tower:6 modern_office:4'), slab: T('modern_white:6 modern_office:4'), urban: T('british_terrace:3 modern_white:3 plaster_generic:2 us_commercial:2'),
      house: T('suburban_house:7 plaster_generic:3'), farm: T('barn:5 industrial:5'), industrial: T('industrial:1') },
    roof: { house: { p: 0.9, mats: ['tin_grey', 'terracotta', 'tin_red'], angle: 24, gable: 0.3 }, urban: { p: 0.4, mats: ['tin_grey', 'slate'], angle: 28, gable: 0.5 } },
    det: { solar: 0.3 },
  },
  pacific: { like: 'sea' },
  ru: {
    mix: { tower: T('glass_tower:5 modern_office:3 soviet_panel:2'), slab: T('soviet_panel:9 concrete_residential:1'),
      urban: T('vienna_stucco:3 plaster_generic:4 soviet_panel:3'), house: T('nordic_wood:5 plaster_generic:5'), industrial: T('industrial:1') },
    roof: { house: { p: 0.9, mats: ['tin_green', 'tin_grey', 'tin_red'], angle: 30, gable: 0.7 }, urban: { p: 0.4, mats: ['tin_green', 'zinc'], angle: 26, gable: 0.2 } },
    det: { dishes: 0.3 },
  },
  cee: {
    mix: { tower: T('glass_tower:5 modern_office:5'), slab: T('soviet_panel:6 concrete_residential:4'),
      urban: T('vienna_stucco:4 plaster_generic:6'), house: T('plaster_generic:1'), industrial: T('industrial:1') },
    roof: { house: { p: 0.9, mats: ['terracotta', 'slate'], angle: 38, gable: 0.6 } },
    det: { dishes: 0.2 },
  },
  nl: {
    mix: { tower: T('glass_tower:5 modern_office:5'), slab: T('modern_office:4 brick_warehouse:6'), urban: T('dutch_canal:8 brick_warehouse:2'),
      house: T('dutch_canal:5 brick_warehouse:5'), industrial: T('brick_warehouse:5 industrial:5') },
    roof: { urban: { p: 0.92, mats: ['slate', 'terracotta'], angle: 50, gable: 0.95 }, house: { p: 0.95, mats: ['terracotta', 'slate'], angle: 45, gable: 0.9 } },
    det: { gables: 0.9 },
  },
  uk: {
    mix: { tower: T('glass_tower:6 modern_office:4'), slab: T('concrete_residential:5 modern_office:5'), urban: T('british_terrace:7 brick_warehouse:3'),
      house: T('british_terrace:7 suburban_house:3'), industrial: T('brick_warehouse:5 industrial:5') },
    roof: { urban: { p: 0.85, mats: ['slate'], angle: 35, gable: 0.4 }, house: { p: 0.95, mats: ['slate', 'terracotta'], angle: 38, gable: 0.5 } },
    det: { chimneys: 1 },
  },
  nordic: {
    mix: { tower: T('glass_tower:5 modern_office:5'), slab: T('modern_white:4 concrete_residential:6'),
      urban: T('nordic_wood:4 plaster_generic:4 brick_warehouse:2'), house: T('nordic_wood:6 nordic_tin:4'), farm: T('barn:7 nordic_wood:3'),
      industrial: T('industrial:1'), shed: T('nordic_wood:1') },
    roof: { house: { p: 0.92, mats: ['tin_red', 'tin_grey', 'slate'], angle: 36, gable: 0.85 }, urban: { p: 0.7, mats: ['tin_red', 'tin_grey', 'slate'], angle: 34, gable: 0.7 },
      shed: { p: 0.9, mats: ['tin_red', 'tin_grey'], angle: 30, gable: 1 } },
    det: {},
  },
  // the regions the original tables already describe (bstyle.js MIX by city / country box) use those for
  // `urban`; the roles around them come from here
  fr: { legacy: true, mix: { slab: T('concrete_residential:5 modern_office:3 modern_white:2'), house: T('plaster_generic:1'), farm: T('barn:4 plaster_generic:6') },
    roof: { house: { p: 0.9, mats: ['terracotta', 'slate'], angle: 35, gable: 0.5 } }, det: {} },
  central: { legacy: true, mix: { slab: T('concrete_residential:7 modern_office:3'), house: T('plaster_generic:1'), farm: T('barn:5 plaster_generic:5') },
    roof: { house: { p: 0.92, mats: ['terracotta', 'slate'], angle: 40, gable: 0.6 } }, det: {} },
  med: { legacy: true, mix: { slab: T('modern_white:6 concrete_residential:4'), house: T('mediterranean:6 plaster_generic:4'), farm: T('mediterranean:1') },
    roof: { house: { p: 0.8, mats: ['terracotta'], angle: 24, gable: 0.3 } }, det: { solar: 0.25, tanks: 0.15, tankKind: 'white' } },
  world: {
    mix: { tower: T('glass_tower:6 modern_office:4'), slab: T('modern_white:5 concrete_residential:5'), urban: T('plaster_generic:5 modern_white:5'),
      house: T('plaster_generic:7 modern_white:3'), industrial: T('industrial:1') },
    roof: { house: { p: 0.6, mats: ['tin_grey', 'terracotta'], angle: 26, gable: 0.5 } }, det: {},
  },
};
for (const k of Object.keys(CULTURES)) if (CULTURES[k].like) CULTURES[k] = { ...CULTURES[CULTURES[k].like], like: undefined };

// roof habits by climate when the culture says nothing for the role
const CLIMATE_ROOF = {
  arid: { p: 0.06, mats: ['concrete_flat'], angle: 18, gable: 0.5 },
  tropical: { p: 0.5, mats: ['tin_grey', 'tin_rust', 'terracotta'], angle: 20, gable: 0.5 },
  subtropical: { p: 0.4, mats: ['terracotta', 'tin_grey'], angle: 24, gable: 0.5 },
  temperate: { p: 0.55, mats: ['slate', 'terracotta'], angle: 35, gable: 0.5 },
  boreal: { p: 0.85, mats: ['tin_grey', 'tin_red', 'slate'], angle: 34, gable: 0.7 },
  polar: { p: 0.85, mats: ['tin_grey', 'tin_red'], angle: 30, gable: 0.8 },
  alpine: { p: 0.95, mats: ['wood_shingle', 'slate'], angle: 27, gable: 0.85 },
};

const pick = (list, u) => { let t = list.reduce((a, [, w]) => a + w, 0) * u; for (const [v, w] of list) { if ((t -= w) <= 0) return v; } return list[list.length - 1][0]; };

// local density around every building (cover fraction within ~60 m, typical footprint size)
function localDensity(blds, P) {
  const cell = 30 * P.U;
  const g = new Map();
  for (const b of blds) {
    const k = `${Math.floor(b.cx / cell)},${Math.floor(b.cz / cell)}`;
    if (!g.has(k)) g.set(k, []);
    g.get(k).push(b);
  }
  for (const b of blds) {
    const i = Math.floor(b.cx / cell), j = Math.floor(b.cz / cell);
    let area = 0, n = 0;
    for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) for (const o of g.get(`${i + di},${j + dj}`) || []) { area += o.areaU; n++; }
    const win = 25 * cell * cell;
    b.localCover = area / win;
    b.localMeanArea = n ? (area / n) * P.mpu * P.mpu : 0;
    b.localCount = n;
  }
}

// oriented-rectangle measures of a footprint
function shapeOf(b, P) {
  const r = b.outer;
  // principal axis from the longest edge direction weighted by length (orientation histogram)
  let best = null;
  for (let i = 0; i < r.length; i++) {
    const p = r[i], q = r[(i + 1) % r.length];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (!best || len > best.len) best = { len, ux: (q[0] - p[0]) / (len || 1), uz: (q[1] - p[1]) / (len || 1) };
  }
  const { ux, uz } = best || { ux: 1, uz: 0 };
  let a0 = Infinity, a1 = -Infinity, s0 = Infinity, s1 = -Infinity;
  for (const p of r) { const a = p[0] * ux + p[1] * uz, s = -p[0] * uz + p[1] * ux; a0 = Math.min(a0, a); a1 = Math.max(a1, a); s0 = Math.min(s0, s); s1 = Math.max(s1, s); }
  const L = (a1 - a0) * P.mpu, Wd = (s1 - s0) * P.mpu;
  const long = Math.max(L, Wd), short = Math.min(L, Wd);
  const fill = (b.areaU * P.mpu * P.mpu) / Math.max(1, L * Wd);
  return { long, short, aspect: long / Math.max(0.5, short), fill, ux, uz };
}

// the role of a building in its place
export function roleOf(b, P, place, attachedN) {
  const hM = (b.top - b.gmax) * P.mpu, areaM = b.areaU * P.mpu * P.mpu;
  const kind = String(b.src.kind || '');
  const sh = b.shape;
  if (/industrial|warehouse|factory|manufacture|hangar/.test(kind)) return 'industrial';
  if (/farm|barn|cowshed|stable|silo|greenhouse/.test(kind)) return 'farm';
  if (/garage|shed|hut|kiosk|carport|container|cabin|toilets|transformer/.test(kind) || areaM < 22 || hM < 3.2) return 'shed';
  if (hM >= 55 || (hM >= 38 && sh.short < 40 && hM > 1.2 * sh.short)) return 'tower';
  if (areaM > 2600 && hM < 16) return 'industrial';
  // informal / very small dense housing: tiny footprints packed together
  if ((areaM < 70 || (guessedHeight(b) && areaM < 200)) && hM < 12 && b.localCover > 0.25 && b.localMeanArea < 130) return 'tiny';
  const rural = b.localCover < 0.05 && b.localCount < 8;
  if (rural && areaM > 220 && hM < 15) return 'farm';
  if (hM >= 15 && (attachedN <= 1 || areaM > 700)) return 'slab';
  if (hM < 12.5 && areaM < 320 && attachedN <= 2 && b.localCover < 0.3) return 'house';
  // a narrow deep row house (machiya, canal house, shophouse): width < 7 m, deep, low
  if (hM < 11 && sh.short < 7.5 && sh.aspect > 1.8) return 'narrow';
  return 'urban';
}

// the culture's choice for a role, with fallbacks: role -> urban -> world
export function familyFor(cult, role, place, b, u) {
  // a desert village (the Sahara / Arabia, low buildings, no tall city around): mud brick
  if ((cult === 'mena' || cult === 'gulf') && (place.overlays.includes('sahara') || place.overlays.includes('arabia')) && place.density.medianH < 12 &&
    place.density.towers === 0 && /house|urban|tiny|narrow|shed/.test(role)) return u < 0.85 ? 'mudbrick' : 'arab_apartment';
  const C = CULTURES[cult] || CULTURES.world;
  const mixes = C.mix || {};
  let list = mixes[role];
  if (!list && role === 'narrow') list = mixes.urban || mixes.house;
  if (!list && role === 'tiny') list = mixes.informal || mixes.house;
  if (!list && role === 'farm') list = place.climate === 'tropical' || place.climate === 'arid' ? mixes.house : null;
  if (!list && role === 'shed') list = mixes.house;
  if (!list) list = role === 'farm' ? T('barn:6 industrial:4') : (CULTURES.world.mix[role] || mixes.urban || CULTURES.world.mix.urban);
  return pick(list, u);
}

export function roofHabit(cult, role, place) {
  const C = CULTURES[cult] || CULTURES.world;
  const r = (C.roof || {})[role];
  if (r) return r;
  if (role === 'tower' || role === 'slab' || role === 'industrial') return { p: 0, mats: [], angle: 0, gable: 0 };
  if (role === 'urban') return place.climate === 'arid' ? CLIMATE_ROOF.arid : { ...(CLIMATE_ROOF[place.climate] || CLIMATE_ROOF.temperate), p: (CLIMATE_ROOF[place.climate]?.p ?? 0.5) * 0.6 };
  return CLIMATE_ROOF[place.climate] || CLIMATE_ROOF.temperate;
}

// the photo's roof colour -> a material in this place (tiles / tin / slate ...)
export function roofMatWorld(c, habit, place) {
  const mats = habit.mats && habit.mats.length ? habit.mats : ['slate'];
  if (!c) return mats[0];
  const [r, g, b] = c;
  const l = luma(c), mx = Math.max(r, g, b), mn = Math.min(r, g, b), sat = mx ? (mx - mn) / mx : 0;
  const has = (m) => mats.includes(m);
  const tinny = /tin_/.test(mats.join(' '));
  if (r > g * 1.14 && r > b * 1.25 && sat > 0.16) {
    // red-orange: clay tiles; a rusty brown where tin is the habit; painted red tin in the north
    if (place.culture === 'nordic' || place.culture === 'ru' || place.climate === 'polar' || place.climate === 'boreal') return 'tin_red';
    if (tinny && l < 115) return 'tin_rust';
    return has('thai_glazed') ? 'thai_glazed' : 'terracotta';
  }
  if (g > r * 1.1 && g >= b * 0.95 && sat > 0.18) return place.culture === 'ru' || tinny ? 'tin_green' : 'copper';
  if (b > r * 1.12 && sat > 0.18) return tinny || place.climate === 'tropical' ? 'tin_grey' : 'slate'; // (blue painted tin / slate; the photo tint colours it)
  if (has('kawara') && l < 140) return 'kawara';
  if (has('asphalt_shingle')) return 'asphalt_shingle';
  if (tinny) return l > 120 ? 'tin_grey' : mats.find((m) => /tin_/.test(m)) || 'tin_grey';
  if (l < 95) return place.climate === 'alpine' ? 'wood_shingle' : 'slate';
  return mats[0];
}

// a visible ridge in the photo: the two halves of a rectangle roof across its long axis differ in brightness
// (sun side / shade side). Returns the contrast (0 = flat-looking).
export function photoRidge(b, P, sampler) {
  if (!sampler || !P.imgX) return 0;
  const sh = b.shape;
  const ux = sh.ux, uz = sh.uz;
  const nx = -uz, nz = ux;
  const U = P.U;
  const halfS = (sh.short / 2) * U, halfL = (sh.long / 2) * U;
  if (halfS < 2 * U) return 0;
  const sides = [0, 0];
  const ns = [0, 0];
  for (let a = -0.7; a <= 0.71; a += 0.35) for (const s of [0.3, 0.55, 0.8]) for (const side of [0, 1]) {
    const sg = side ? 1 : -1;
    const x = b.cx + ux * a * halfL + nx * sg * s * halfS, z = b.cz + uz * a * halfL + nz * sg * s * halfS;
    const c = sampler.sample(P.imgX(x), P.imgZ(z), 1);
    sides[side] += luma(c); ns[side]++;
  }
  const A = sides[0] / ns[0], B = sides[1] / ns[1];
  return Math.abs(A - B) / Math.max(30, (A + B) / 2);
}

export function prepWorld(blds, P) {
  localDensity(blds, P);
  for (const b of blds) b.shape = shapeOf(b, P);
}

// religious landmark detection by culture: the shape (a compact standalone hall, a slender tower), its
// prominence, its orientation (mosques face the qibla) and the photo (a temple's glazed orange roof)
export function qiblaBearing(lat, lon) {
  const r = Math.PI / 180, mlat = 21.4225 * r, mlon = 39.8262 * r, la = lat * r, dl = mlon - lon * r;
  const y = Math.sin(dl), x = Math.cos(la) * Math.tan(mlat) - Math.sin(la) * Math.cos(dl);
  return Math.atan2(y, x); // radians from north, clockwise (east positive)
}

export function worshipKind(place) {
  return { islam: 'mosque', buddhist: 'thai', eastasian: 'east', hindu: 'hindu', orthodox: 'orthodox' }[place.religion] || 'church';
}

export { hash32 };

// a believable height for buildings whose height the data does not know (heightSource 'default', ~10 m for
// everything): shacks are one storey, favela houses one to three, suburban houses one or two
// (OSM without a height, and ML footprints -- Overture / Google / Microsoft -- whose heights are estimates)
export const guessedHeight = (b) => b.src.heightSource === 'default' || /^ml:/.test(String(b.src.source || ''));
export function defaultHeight(b, style, role, u) {
  if (!guessedHeight(b)) return null;
  if (style === 'informal') return 2.8 + 0.8 * u;
  if (style === 'favela') return [3.0, 5.8, 5.8, 8.6][Math.floor(u * 4)];
  if (style === 'mudbrick' || style === 'barn') return 4 + 3 * u;
  if (role === 'house' || role === 'shed') {
    if (style === 'suburban_house' || style === 'nordic_wood' || style === 'nordic_tin' || style === 'jp_house') return 5.5 + 2.5 * u;
    return 3.5 + 4 * u;
  }
  if (role === 'tiny') return 3.2 + 3 * u;
  return null;
}
