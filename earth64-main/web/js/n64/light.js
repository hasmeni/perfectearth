// The shared light of a level: one sun (direction + warm key colour), a cool sky ambient, the shadow
// colour, the sky gradient and the fog colour. Everything that bakes light (ground, buildings, trees,
// props) uses this module so the whole level agrees on where the sun is and what colour light has.
//
//   import { makeLight } from './light.js';
//   const L = makeLight(scene);          // (scene.bbox gives the latitude: the sun is south in the
//                                        //  northern hemisphere, north in the southern one)
//   L.sun        unit vector TOWARDS the sun, level frame (x east, y up, z south)
//   L.shade(n, { ao, shadow }) -> [r, g, b] multipliers 0..1 for a surface with unit normal n
//                (ao: 0..1 ambient occlusion, 1 = open; shadow: 0..1, 1 = fully in shadow)
//   L.key, L.ambient   the colours (0..1) behind shade()
//   L.sky.zenith, L.sky.horizon, L.fog   bytes [r, g, b]
//   L.shadowOffset(h) -> [dx, dz]  where a point h above the ground casts its shadow (same units as h)
//
// Default 'afternoon': the sun 44 degrees up in the south-west, neutral-warm key, bright blue-white sky
// ambient; 'golden' (38 degrees, warm, pink haze) and 'noon' are options (generate.mjs --light <preset>).

const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };

export const PRESETS = {
  // the default: a bright, clear afternoon -- crisp sun, a luminous blue-white sky fill so the shadowed
  // sides stay readable, a pale blue haze far away (long visibility)
  afternoon: {
    elevation: 44, azimuth: 232,
    key: [0.50, 0.47, 0.40], ambient: [0.60, 0.65, 0.74],
    zenith: [46, 110, 206], horizon: [196, 222, 244], fog: [198, 216, 234],
  },
  golden: {
    elevation: 38, azimuth: 225, // degrees; azimuth clockwise from north (225 = south-west)
    key: [0.42, 0.36, 0.24], ambient: [0.60, 0.62, 0.70],
    zenith: [74, 128, 206], horizon: [232, 214, 190], fog: [214, 206, 194],
  },
  noon: {
    elevation: 55, azimuth: 200,
    key: [0.48, 0.45, 0.38], ambient: [0.52, 0.55, 0.62],
    zenith: [64, 124, 214], horizon: [200, 220, 238], fog: [196, 212, 230],
  },
};

export const DEFAULT_PRESET = 'afternoon';

// per climate (the default preset only): the sun's height from the latitude (mid-afternoon in late spring:
// high in the tropics, long shadows in the Arctic), the light's colour from the air (dusty desert warm,
// humid tropics soft and hazy, crisp blue cold)
const CLIMATE_LIGHT = {
  rainforest: { key: [0.46, 0.45, 0.40], ambient: [0.62, 0.66, 0.70], zenith: [70, 128, 204], horizon: [214, 228, 236] },
  savanna: { key: [0.52, 0.47, 0.38], ambient: [0.58, 0.62, 0.70], zenith: [58, 118, 204], horizon: [220, 224, 222] },
  desert: { key: [0.55, 0.49, 0.38], ambient: [0.60, 0.62, 0.68], zenith: [70, 128, 206], horizon: [228, 222, 206] },
  steppe: { key: [0.52, 0.48, 0.40], ambient: [0.58, 0.63, 0.72], zenith: [50, 112, 206], horizon: [204, 222, 238] },
  mediterranean: { key: [0.53, 0.48, 0.39], ambient: [0.58, 0.63, 0.73], zenith: [40, 106, 210], horizon: [200, 222, 244] },
  temperate: null,
  boreal: { key: [0.48, 0.46, 0.42], ambient: [0.60, 0.66, 0.76], zenith: [52, 112, 200], horizon: [200, 222, 242] },
  tundra: { key: [0.47, 0.45, 0.42], ambient: [0.62, 0.67, 0.78], zenith: [60, 116, 196], horizon: [206, 224, 244] },
  alpine: { key: [0.52, 0.49, 0.43], ambient: [0.58, 0.64, 0.78], zenith: [34, 96, 204], horizon: [192, 218, 246] },
  ice: { key: [0.48, 0.47, 0.45], ambient: [0.64, 0.69, 0.80], zenith: [56, 112, 198], horizon: [214, 228, 246] },
};
export function climateLight(lat, biome) {
  const alat = Math.abs(lat);
  // solar noon elevation ~ a month before midsummer, mid-afternoon ~ 72 % of it
  const noon = Math.min(84, 90 - alat + 16);
  const elevation = Math.max(14, Math.min(62, noon * 0.72));
  // in the tropics the afternoon sun stands in the west, further out the south-west (north-west south)
  const azimuth = alat < 20 ? 258 : alat < 35 ? 245 : 232;
  return { elevation, azimuth, ...(CLIMATE_LIGHT[biome] || {}) };
}

export function makeLight(scene = null, { preset = DEFAULT_PRESET, climate = null, ...over } = {}) {
  if (!PRESETS[preset]) preset = DEFAULT_PRESET;
  const lat = scene && scene.bbox ? (scene.bbox.south + scene.bbox.north) / 2 : 45;
  const cl = climate && preset === DEFAULT_PRESET ? climateLight(lat, climate.biome) : {};
  const p = { ...PRESETS[preset], ...cl, ...over };
  let az = p.azimuth;
  if (lat < 0) az = (540 - az) % 360; // southern hemisphere: the sun is in the north
  const el = (p.elevation * Math.PI) / 180, a = (az * Math.PI) / 180;
  // azimuth clockwise from north: north = -z, east = +x
  const sun = norm([Math.sin(a) * Math.cos(el), Math.sin(el), -Math.cos(a) * Math.cos(el)]);
  const flat = Math.max(0.05, sun[1]);
  // colour multiplier = ambient (sky, scaled by how much of it the surface sees and by occlusion)
  //                   + key (sun, Lambert, normalised so flat ground in the sun is 1, capped)
  // flat ground in the sun ~ [1.0, 0.96, 0.90] (warm), in shadow ~ ambient (cool blue)
  const shade = (n, { ao = 1, shadow = 0 } = {}) => {
    const d = Math.max(0, n[0] * sun[0] + n[1] * sun[1] + n[2] * sun[2]);
    const direct = Math.min(1.2, d / flat) * (1 - shadow);
    const sky = (0.78 + 0.22 * Math.max(-1, Math.min(1, n[1]))) * ao;
    return [0, 1, 2].map((k) => Math.min(1, p.ambient[k] * sky + p.key[k] * direct));
  };
  // ground-plane multiplier in the sun and in shadow (for baking into ground textures)
  const groundSun = shade([0, 1, 0]);
  const groundShadow = shade([0, 1, 0], { shadow: 1 });
  const k = Math.cos(el) / Math.max(0.05, Math.sin(el));
  const dir = norm([sun[0], 0, sun[2]]);
  return {
    preset, sun, elevation: p.elevation, azimuth: az, climate,
    key: p.key, ambient: p.ambient,
    sky: { zenith: p.zenith, horizon: p.horizon }, fog: p.fog,
    shade, groundSun, groundShadow,
    // shadow of a point h above the ground lands this far away from it (away from the sun)
    shadowOffset: (h) => [-dir[0] * h * k, -dir[2] * h * k],
  };
}
