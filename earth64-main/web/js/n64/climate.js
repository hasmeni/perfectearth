// Climate, biome and country style for any point on Earth -- the data every look decision of the ground,
// the vegetation, the streets and the sky is driven by (no per-city tuning anywhere).
//
//   const C = climateOf(scene)
//   C.lat, C.lon, C.altitude (m, absolute; scene.meta.elevation.base when known)
//   C.temp        rough mean annual temperature (deg C) from latitude + altitude (lapse rate)
//   C.photo       photo statistics of the whole area: { green, dry, snow, water, rock, urban } (fractions)
//   C.biome       'rainforest' | 'savanna' | 'desert' | 'steppe' | 'mediterranean' | 'temperate' | 'boreal' |
//                 'tundra' | 'alpine' | 'ice'   (+ C.humid 0..1, C.arid 0..1)
//   C.country     a coarse country style key (jp kr cn tw hk sea sasia mena afr eu uk nordic ru us ca latam au nz ocean)
//   C.driveLeft   true where traffic keeps left
//   C.street      { centre: 'white'|'yellow', crosswalk: 'zebra'|'ladder', tactile, poles (overhead wires), vending,
//                   kerbM (kerb height, m), sidewalk (pattern style), lamp ('euro'|'cobra'|'jp'|'post') }
//   C.palette     ground colours [r,g,b] (0..255) for grass, dryGrass, soil, sand, rock, snow, leaf, conifer, scrub, field
//   C.veg         tree kind weights { broadleaf, conifer, birch, palm, umbrella, cypress, acacia, rainforest, olive, shrub }
//   C.sky         { preset, haze [r,g,b], hazeAmt 0..1, clarity 0..1 }

import { balancedImage } from './photofix.js';

// ---- countries: rough boxes, first match wins (smaller / exceptional ones first) -------------------------
// [key, south, west, north, east, driveLeft]
const BOXES = [
  ['hk', 22.15, 113.82, 22.57, 114.45, true],
  ['sea', 1.15, 103.6, 1.48, 104.1, true],          // Singapore
  ['sasia', -0.8, 72.6, 7.2, 73.8, true],           // Maldives
  ['jp', 30, 129.4, 34.3, 132.1, true], ['jp', 33.4, 130.8, 41.6, 142.2, true], ['jp', 41.3, 139.3, 45.6, 146, true], ['jp', 24, 122.9, 30, 131.5, true],
  ['kr', 33, 124.5, 38.7, 130, false],
  ['tw', 21.8, 119.9, 25.4, 122.1, false],
  ['eu', 34.5, 32.2, 35.8, 34.7, true],             // Cyprus
  ['eu', 35.7, 14.1, 36.1, 14.6, true],             // Malta
  ['uk', 51.4, -10.7, 55.4, -5.4, true],            // Ireland
  ['uk', 49.85, -8.2, 60.9, 1.8, true],
  ['nordic', 63.2, -24.6, 66.6, -13.4, false],      // Iceland
  ['nordic', 74, 10, 81, 34, false],                // Svalbard
  ['nordic', 54.5, 4.5, 71.5, 31.6, false],
  ['mena', 35.8, 25.6, 42.2, 44.9, false],          // Turkey
  ['ru', 50.5, 30, 70, 180, false], ['ru', 44, 30, 52.5, 40.2, false], ['ru', 41, 40, 56, 87.5, false], ['ru', 50, 87.5, 78, 180, false],
  ['eu', 34.5, -25, 71.5, 40.2, false],
  ['sea', 10, 102.3, 14.7, 107.7, false],           // Cambodia
  ['sea', 5.6, 97.3, 20.5, 104.5, true],            // Thailand
  ['sea', 8.4, 100, 23.4, 109.5, false],            // Laos, Vietnam
  ['sea', 9.5, 92.5, 28.6, 101.2, false],           // Myanmar
  ['sasia', 29.4, 60.5, 38.5, 74.9, false],         // Afghanistan
  ['sasia', 5.5, 60.8, 37.1, 77.8, true], ['sasia', 5.9, 77.8, 30.5, 92.5, true],
  ['sea', 0.8, 99.6, 7.4, 119.3, true],             // Malaysia, Brunei
  ['sea', 4.5, 116.9, 21.2, 126.7, false],          // Philippines
  ['sea', -11, 95, 6, 141, true],                   // Indonesia, Timor
  ['au', -11.8, 140.8, -1, 156, true],              // Papua New Guinea
  ['au', -44, 112, -10, 154, true],
  ['nz', -47.5, 166, -34, 179, true],
  ['cn', 18, 73, 53.6, 135, false],
  ['afr', -18, 11.5, -4.4, 24.1, false],            // Angola
  ['afr', -2.9, 28.8, -1, 30.9, false], ['afr', -4.5, 29, -2.3, 30.9, false], // Rwanda, Burundi
  ['afr', -1.7, 41.1, 12, 51.5, false],             // Somalia
  ['afr', -35, 11.5, -8, 41, true],                 // southern Africa
  ['afr', -11.8, 29.3, 5.5, 41.9, true],            // Kenya, Uganda, Tanzania
  ['latam', 17.7, -78.4, 18.6, -76.1, true], ['latam', 20.9, -79.5, 27.3, -72.7, true], ['latam', 10, -61.95, 13.4, -59.4, true],
  ['latam', 1.1, -61.4, 8.6, -53.9, true],          // Guyana, Suriname
  ['us', 18.8, -160.5, 22.4, -154.7, false], ['us', 51, -170, 71.5, -129, false], ['us', 24.5, -125, 49.2, -66.9, false],
  ['ca', 41.6, -141, 83.2, -52.6, false],
  ['latam', -56, -118, 32.7, -34, false],
  ['mena', 12, -17.5, 37.5, 63, false],
  ['afr', -35, -18, 15, 52, false],
];

// per country style: street details
const STREET = {
  jp: { centre: 'white', crosswalk: 'zebra', tactile: true, poles: true, vending: true, kerbM: 0.15, sidewalk: 'jp', lamp: 'jp' },
  kr: { centre: 'yellow', crosswalk: 'zebra', tactile: true, poles: true, vending: false, kerbM: 0.15, sidewalk: 'kr', lamp: 'cobra' },
  tw: { centre: 'yellow', crosswalk: 'zebra', tactile: true, poles: true, vending: false, kerbM: 0.15, sidewalk: 'kr', lamp: 'cobra' },
  cn: { centre: 'yellow', crosswalk: 'zebra', tactile: true, poles: false, vending: false, kerbM: 0.18, sidewalk: 'cn', lamp: 'cobra' },
  hk: { centre: 'white', crosswalk: 'zebra', tactile: true, poles: false, vending: false, kerbM: 0.15, sidewalk: 'cn', lamp: 'cobra' },
  sea: { centre: 'white', crosswalk: 'zebra', tactile: false, poles: true, vending: false, kerbM: 0.2, sidewalk: 'sea', lamp: 'cobra' },
  sasia: { centre: 'white', crosswalk: 'zebra', tactile: false, poles: true, vending: false, kerbM: 0.2, sidewalk: 'sasia', lamp: 'cobra' },
  mena: { centre: 'white', crosswalk: 'zebra', tactile: false, poles: false, vending: false, kerbM: 0.18, sidewalk: 'mena', lamp: 'post' },
  afr: { centre: 'white', crosswalk: 'zebra', tactile: false, poles: true, vending: false, kerbM: 0.15, sidewalk: 'afr', lamp: 'cobra' },
  eu: { centre: 'white', crosswalk: 'zebra', tactile: false, poles: false, vending: false, kerbM: 0.13, sidewalk: 'eu', lamp: 'euro' },
  uk: { centre: 'white', crosswalk: 'zebra', tactile: false, poles: false, vending: false, kerbM: 0.12, sidewalk: 'uk', lamp: 'post' },
  nordic: { centre: 'white', crosswalk: 'zebra', tactile: false, poles: false, vending: false, kerbM: 0.12, sidewalk: 'nordic', lamp: 'euro' },
  ru: { centre: 'white', crosswalk: 'zebra', tactile: false, poles: false, vending: false, kerbM: 0.18, sidewalk: 'ru', lamp: 'cobra' },
  us: { centre: 'yellow', crosswalk: 'ladder', tactile: false, poles: true, vending: false, kerbM: 0.15, sidewalk: 'us', lamp: 'cobra' },
  ca: { centre: 'yellow', crosswalk: 'ladder', tactile: false, poles: true, vending: false, kerbM: 0.15, sidewalk: 'us', lamp: 'cobra' },
  latam: { centre: 'yellow', crosswalk: 'zebra', tactile: false, poles: true, vending: false, kerbM: 0.18, sidewalk: 'latam', lamp: 'cobra' },
  au: { centre: 'white', crosswalk: 'zebra', tactile: false, poles: true, vending: false, kerbM: 0.15, sidewalk: 'au', lamp: 'cobra' },
  nz: { centre: 'white', crosswalk: 'zebra', tactile: false, poles: true, vending: false, kerbM: 0.15, sidewalk: 'au', lamp: 'cobra' },
  ocean: { centre: 'white', crosswalk: 'zebra', tactile: false, poles: false, vending: false, kerbM: 0.15, sidewalk: 'eu', lamp: 'post' },
};

export function countryOf(lat, lon) {
  lon = ((((lon + 180) % 360) + 360) % 360) - 180;
  for (const [key, s, w, n, e, left] of BOXES) if (lat >= s && lat <= n && lon >= w && lon <= e) return { key, driveLeft: left };
  return { key: lon < -30 ? 'latam' : lon > 100 ? 'sea' : 'eu', driveLeft: false, guessed: true };
}

// ---- photo statistics ------------------------------------------------------------------------------
export function photoStats(scene) {
  const img = balancedImage(scene);
  const st = { green: 0, dry: 0, snow: 0, water: 0, rock: 0, dark: 0, urban: 0, n: 0, meanGreen: [90, 120, 60], meanDry: [170, 150, 115] };
  if (!img || !img.data) return st;
  const { width: W, height: H, data } = img;
  const step = Math.max(2, Math.floor(Math.sqrt((W * H) / 40000)));
  const gs = [0, 0, 0, 0], ds = [0, 0, 0, 0];
  for (let y = 0; y < H; y += step) for (let x = 0; x < W; x += step) {
    const o = (y * W + x) * 4, r = data[o], g = data[o + 1], b = data[o + 2];
    const l = (r + g + b) / 3, mx = Math.max(r, g, b), mn = Math.min(r, g, b), sat = mx ? (mx - mn) / mx : 0;
    const exg = (2 * g - r - b) / (r + g + b + 30);
    st.n++;
    if (l > 200 && sat < 0.12) st.snow++;
    else if (b > r + 8 && b >= g - 4 && sat > 0.18 && l < 170) st.water++;
    else if (exg > 0.05 && g > 40) { st.green++; gs[0] += r; gs[1] += g; gs[2] += b; gs[3]++; }
    else if (r > b + 18 && l > 105 && sat > 0.16) { st.dry++; ds[0] += r; ds[1] += g; ds[2] += b; ds[3]++; }
    else if (sat < 0.1 && l > 90) st.rock++;
    else if (l < 60) st.dark++;
  }
  for (const k of ['green', 'dry', 'snow', 'water', 'rock', 'dark']) st[k] /= Math.max(1, st.n);
  if (gs[3] > 20) st.meanGreen = gs.slice(0, 3).map((v) => v / gs[3]);
  if (ds[3] > 20) st.meanDry = ds.slice(0, 3).map((v) => v / ds[3]);
  const nb = (scene.buildings || []).length;
  st.urban = Math.min(1, nb / 150);
  return st;
}

// deserts by location (the photo decides, these only lean)
const DESERT_BELTS = [
  [15, -17, 33, 35], [12, 35, 33, 60], [24, 60, 32, 72], [35, 75, 45, 105], // Sahara, Arabia, Thar-Iran, Taklamakan-Gobi
  [-32, 115, -18, 150], [-28, -72, -10, -68], [-18, -81.5, -3.5, -75], [-30, 12, -17, 22], [25, -117, 38, -103], // Australia, Atacama, Namib-Kalahari, SW US
];
const MED_ZONES = [[30, -10, 45, 37], [32, -124, 42, -115], [-38, -73, -30, -70], [-35, 17.5, -32, 20.5], [-36, 114, -30, 120], [-39, 135, -33, 140]];
const inBox = (lat, lon, boxes) => boxes.some(([s, w, n, e]) => lat >= s && lat <= n && lon >= w && lon <= e);

function seaOnlyEarly(scene) {
  return (scene.water || []).some((w) => /ocean|sea/.test(w.kind || '')) && !(scene.buildings || []).length && !(scene.roads || []).length;
}

export function climateOf(scene, { override = {} } = {}) {
  const b = scene.bbox || { south: 48, north: 48, west: 16, east: 16 };
  const lat = (b.south + b.north) / 2, lon = (b.west + b.east) / 2, alat = Math.abs(lat);
  const meta = scene.meta || {};
  const altitude = meta.elevation && Number.isFinite(meta.elevation.base) ? meta.elevation.base : 0;
  const relief = meta.elevation && meta.elevation.relief || 0;
  // mean annual temperature: ~27 C in the tropics, ~0.6 C colder per degree beyond 15, 6.5 C per km up
  const temp = 27 - 0.5 * Math.max(0, alat - 15) - 0.005 * Math.max(0, altitude);
  const photo = photoStats(scene);
  // bright pale ground in a warm lowland is sand or concrete, not snow
  if (temp > 12 && altitude < 2500) { photo.dry += photo.snow; photo.snow = 0; }
  const c = countryOf(lat, lon);
  // the whole rectangle is sea (no land in the photo or the data)
  const seaOnly = (scene.water || []).some((w) => /ocean|sea/.test(w.kind || '')) && !(scene.buildings || []).length && !(scene.roads || []).length;
  const country = seaOnly ? 'ocean' : c.key;
  // aridity: a climate prior (desert belts, Mediterranean zones, the wet tropics) corrected by the photo
  // where it shows enough open ground (vegetation vs bare tan ground); cities show little of either
  const prior = inBox(lat, lon, DESERT_BELTS) ? 0.85 : inBox(lat, lon, MED_ZONES) ? 0.45 : alat < 12 ? 0.1 : alat < 25 ? 0.3 : 0.25;
  const open = photo.green + photo.dry;
  const wt = Math.min(1, open / 0.25) * 0.45;
  let arid = Math.max(0, Math.min(1, prior * (1 - wt) + (open > 0 ? photo.dry / open : prior) * wt));
  // ESA WorldCover (scene.landcover entries with `cls`): bare vs vegetated land around, a strong hint
  const wc = { veg: 0, bare: 0, snow: 0 };
  for (const a of scene.landcover || []) {
    if (!a.cls || !a.outline) continue;
    let ar = 0; const r = a.outline; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; ar += p[0] * q[1] - q[0] * p[1]; }
    ar = Math.abs(ar) / 2;
    if (/forest|shrub|grass|crop|mangrove|wetland|moss/.test(a.cls)) wc.veg += ar; else if (a.cls === 'barren') wc.bare += ar; else if (a.cls === 'snow') wc.snow += ar;
  }
  const areaM2 = scene.sizeMeters ? scene.sizeMeters.w * scene.sizeMeters.h : 9e4;
  if (wc.veg + wc.bare > areaM2 * 0.25) { const k = 0.35 * Math.min(1, (wc.veg + wc.bare) / areaM2); arid = arid * (1 - k) + (wc.bare / (wc.veg + wc.bare)) * k; }
  const vegFrac = photo.green / Math.max(0.05, 1 - photo.water - photo.snow);
  const humid = Math.max(0, Math.min(1, 1 - arid * 1.2 + vegFrac * 0.5));
  let biome;
  const tropical = alat < 23 && temp >= 15;
  if (seaOnlyEarly(scene)) biome = alat > 60 ? 'tundra' : temp >= 20 ? 'rainforest' : 'temperate';
  else if (photo.snow > 0.45 || temp < -12 && photo.green < 0.08) biome = 'ice';
  else if (altitude > 2800 && !tropical || (altitude > 1300 && temp < 6 && arid < 0.5)) biome = altitude > 3600 ? 'ice' : 'alpine';
  else if (temp < -1 || alat > 66) biome = 'tundra';
  else if (inBox(lat, lon, MED_ZONES) && temp >= 12 && temp < 21 && arid < 0.7) biome = 'mediterranean';
  else if (tropical && arid < 0.75) biome = arid > 0.4 || altitude > 1200 ? 'savanna' : 'rainforest';
  else if (arid > 0.61) biome = temp > 13 ? 'desert' : 'steppe';
  else if (tropical) biome = arid > 0.4 || altitude > 1200 ? 'savanna' : 'rainforest';
  else if (temp >= 20) biome = arid > 0.45 ? 'savanna' : 'rainforest';
  else if (inBox(lat, lon, MED_ZONES) && temp >= 12) biome = 'mediterranean';
  else if (temp < 7) biome = 'boreal';
  else biome = arid > 0.56 ? 'steppe' : 'temperate';
  if (altitude > 1000 && biome === 'temperate' && temp < 9) biome = 'alpine';
  if (override.biome) biome = override.biome;

  const P = PALETTES[biome];
  // the photo's own vegetation colour leans the palette (season, species)
  const leanG = (base, k) => base.map((v, q) => v * (1 - k) + photo.meanGreen[q] * k * (base[0] + base[1] + base[2]) / Math.max(30, photo.meanGreen[0] + photo.meanGreen[1] + photo.meanGreen[2]));
  const palette = { ...P, grass: leanG(P.grass, 0.35), leaf: leanG(P.leaf, 0.3) };
  const street = { ...STREET[country] };
  return {
    lat, lon, altitude, relief, temp, photo, biome, arid, humid, country, driveLeft: seaOnly ? false : c.driveLeft, countryGuessed: !!c.guessed,
    seaOnly, street, palette, veg: VEG[biome], sky: SKY[biome],
    southern: lat < 0,
  };
}

// ground colours per biome (lit albedo, the photo tints them further)
const PALETTES = {
  rainforest: { grass: [70, 118, 44], dryGrass: [120, 128, 60], soil: [128, 82, 54], sand: [206, 186, 150], rock: [116, 110, 98], snow: [236, 240, 246], leaf: [52, 104, 40], conifer: [40, 80, 46], scrub: [70, 100, 46], field: [110, 140, 60] },
  savanna: { grass: [150, 146, 78], dryGrass: [182, 160, 104], soil: [160, 104, 66], sand: [214, 188, 146], rock: [150, 128, 104], snow: [236, 240, 246], leaf: [92, 116, 52], conifer: [62, 88, 50], scrub: [112, 112, 64], field: [160, 150, 90] },
  desert: { grass: [150, 148, 96], dryGrass: [196, 172, 124], soil: [190, 150, 108], sand: [226, 198, 150], rock: [176, 136, 100], snow: [236, 240, 246], leaf: [96, 112, 62], conifer: [74, 92, 62], scrub: [128, 124, 84], field: [140, 150, 80] },
  steppe: { grass: [146, 148, 92], dryGrass: [180, 168, 120], soil: [150, 126, 96], sand: [208, 190, 150], rock: [150, 140, 124], snow: [236, 240, 246], leaf: [90, 114, 60], conifer: [60, 86, 58], scrub: [120, 122, 82], field: [170, 156, 100] },
  mediterranean: { grass: [122, 132, 70], dryGrass: [182, 164, 112], soil: [164, 120, 84], sand: [218, 198, 158], rock: [178, 168, 150], snow: [236, 240, 246], leaf: [82, 106, 56], conifer: [56, 84, 54], scrub: [98, 108, 64], field: [170, 150, 96] },
  temperate: { grass: [88, 136, 56], dryGrass: [150, 150, 96], soil: [122, 96, 72], sand: [214, 196, 158], rock: [140, 138, 132], snow: [236, 240, 246], leaf: [74, 118, 52], conifer: [46, 82, 54], scrub: [86, 112, 58], field: [124, 140, 70] },
  boreal: { grass: [96, 128, 64], dryGrass: [148, 146, 100], soil: [104, 88, 70], sand: [206, 194, 164], rock: [132, 132, 128], snow: [238, 242, 248], leaf: [80, 120, 58], conifer: [40, 74, 52], scrub: [92, 108, 62], field: [128, 140, 80] },
  tundra: { grass: [118, 124, 82], dryGrass: [140, 132, 100], soil: [104, 94, 80], sand: [176, 168, 150], rock: [118, 116, 112], snow: [238, 242, 250], leaf: [96, 114, 70], conifer: [52, 76, 58], scrub: [112, 108, 76], field: [120, 128, 84] },
  alpine: { grass: [98, 136, 62], dryGrass: [150, 148, 98], soil: [116, 100, 82], sand: [196, 186, 166], rock: [140, 136, 130], snow: [240, 244, 250], leaf: [70, 112, 52], conifer: [40, 72, 50], scrub: [90, 110, 62], field: [118, 146, 70] },
  ice: { grass: [118, 128, 92], dryGrass: [140, 136, 110], soil: [110, 104, 96], sand: [190, 186, 176], rock: [110, 112, 116], snow: [240, 245, 252], leaf: [80, 104, 70], conifer: [48, 70, 58], scrub: [100, 104, 84], field: [120, 128, 96] },
};

// which trees grow (weights; vegetation.js picks per tree by hash)
const VEG = {
  rainforest: { rainforest: 5, palm: 2, broadleaf: 2 },
  savanna: { acacia: 4, broadleaf: 2, palm: 1, shrub: 1 },
  desert: { palm: 4, acacia: 1, shrub: 2 },
  steppe: { broadleaf: 2, shrub: 2, conifer: 1 },
  mediterranean: { umbrella: 2, cypress: 2, olive: 2, broadleaf: 2, palm: 1 },
  temperate: { broadleaf: 6, conifer: 1, birch: 1 },
  boreal: { conifer: 5, birch: 3, broadleaf: 1 },
  tundra: { shrub: 1 },
  alpine: { conifer: 6, broadleaf: 1, birch: 1 },
  ice: { shrub: 1 },
};

// sky / light per biome: preset in light.js, haze colour (horizon + fog lean), clarity (fog distance)
const SKY = {
  rainforest: { haze: [214, 226, 228], hazeAmt: 0.28, clarity: 0.75, sat: 0.9 },
  savanna: { haze: [226, 222, 206], hazeAmt: 0.19, clarity: 0.85, sat: 1 },
  desert: { haze: [232, 220, 196], hazeAmt: 0.30, clarity: 0.8, sat: 0.85 },
  steppe: { haze: [214, 222, 230], hazeAmt: 0.14, clarity: 0.95, sat: 1 },
  mediterranean: { haze: [214, 226, 238], hazeAmt: 0.14, clarity: 0.95, sat: 1.05 },
  temperate: { haze: [204, 220, 236], hazeAmt: 0.11, clarity: 0.9, sat: 1 },
  boreal: { haze: [206, 222, 238], hazeAmt: 0.08, clarity: 1, sat: 0.95 },
  tundra: { haze: [214, 226, 240], hazeAmt: 0.08, clarity: 1.1, sat: 0.9 },
  alpine: { haze: [206, 224, 246], hazeAmt: 0.06, clarity: 1.15, sat: 1.1 },
  ice: { haze: [222, 232, 246], hazeAmt: 0.08, clarity: 1.1, sat: 0.95 },
};
