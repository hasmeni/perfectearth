// Parked cars: textured low-poly models per country (docs/knowledge/engineering/cars.md).
//
// A body is a closed shell lofted along its side silhouette: the profile (front bottom -> over the top -> rear
// bottom, closed by the underside) with rounded corners, each loop point a cross-section of four points (the side
// panel's edge and a chamfer onto the top), so the body is round in plan and in section; the glasshouse tapers
// inwards (tumblehome). Two sides as ear-clipped polygons close it. Every triangle is wound by its own geometric
// normal against the outward direction of the part it belongs to; lintCar() checks each model is closed, consistently
// wound and outward (the see-through cars of Nov 2026 were the whole top strip wound inwards and culled).
// Wheels: an octagon of the shared wheel texture (rims per style) and a tyre tread; mirrors, roof signs, racks.
// A dark contact shadow lies on the ground under every car.
//
// Textures: one 64x32 RGBA16 per (type, paint): rows 0-15 the side view (doors, windows, arches, lights, livery),
// rows 16-31 the top strip along the profile (bumper, grille, headlights and plate in the country's style, bonnet,
// windscreen with sky reflection, roof, rear window, boot, tail lights, plate) in columns 0-61, eight solid 2x2 colour
// blocks in columns 62-63; vertex colours carry the light. Plus one shared 32x32 'car_wheels' (four rim styles).
// Two tiers: 'near' (rounded, chamfered, wheels with tread, mirrors) and 'mid' (the control polygon, plain wheels).
//
//   const CM = makeCarModels(region, light, { iso, vehicles, lat, lon })
//   CM.pick(h1, h2, h3) -> { type, paint }       (deterministic per spot)
//   CM.build(car, groundY, U, emit(matKey, matDef, tri, tier), groundAt?)   car = { x, z (m), u: [ux, uz], type, paint }
//   CM.textures -> Map(label -> texture)
import { rgba5551, u16be } from './texture.js';
import { LAYER } from './gbi.js';

// ---- body types (metres) ------------------------------------------------------------------------------------
// prof: [x from the front, y, corner radius] front bottom -> over the top -> rear bottom; the underside closes it.
// glass: [front x at the belt, front x at the roof, rear x at the roof, rear x at the belt]; belt = window sill.
// taper: the roof's half width / the body's; wheels: axle x from the front; wr: wheel radius; rim: wheel style
// (0 alloy, 1 steel, 2 hubcap, 3 chrome whitewall); doors: side door count (pillars); extra flags below.
const T = {
  sedan: { L: 4.65, W: 1.8, wr: 0.32, wheels: [0.95, 3.72], belt: 0.92, taper: 0.8, rim: 0, doors: 2, glass: [1.24, 1.86, 3.04, 3.74], lights: [0.58, 0.7],
    prof: [[0, 0.3, 0], [0, 0.6, 0.08], [0.12, 0.74, 0.12], [1.18, 0.88, 0.14], [1.86, 1.38, 0.12], [3.04, 1.42, 0.16], [3.76, 0.98, 0.1], [4.5, 0.94, 0.06], [4.65, 0.7, 0.08], [4.65, 0.3, 0]] },
  hatch: { L: 4.05, W: 1.76, wr: 0.31, wheels: [0.82, 3.38], belt: 0.94, taper: 0.8, rim: 1, doors: 2, glass: [1.02, 1.66, 3.5, 3.9], lights: [0.6, 0.72],
    prof: [[0, 0.3, 0], [0, 0.6, 0.08], [0.1, 0.76, 0.12], [0.98, 0.9, 0.14], [1.66, 1.44, 0.14], [3.52, 1.46, 0.14], [3.96, 1.0, 0.06], [4.05, 0.72, 0.07], [4.05, 0.3, 0]] },
  estate: { L: 4.78, W: 1.82, wr: 0.32, wheels: [0.95, 3.82], belt: 0.94, taper: 0.82, rim: 0, doors: 3, glass: [1.2, 1.84, 4.46, 4.66], lights: [0.6, 0.72], rails: true,
    prof: [[0, 0.3, 0], [0, 0.6, 0.08], [0.12, 0.74, 0.12], [1.15, 0.88, 0.14], [1.84, 1.42, 0.12], [4.48, 1.45, 0.1], [4.72, 1.0, 0.06], [4.78, 0.72, 0.07], [4.78, 0.3, 0]] },
  coupe: { L: 4.45, W: 1.84, wr: 0.33, wheels: [1.0, 3.62], belt: 0.86, taper: 0.76, rim: 0, doors: 1, glass: [1.45, 2.18, 3.0, 3.92], lights: [0.5, 0.6], low: true,
    prof: [[0, 0.26, 0], [0, 0.5, 0.07], [0.16, 0.62, 0.14], [1.42, 0.8, 0.18], [2.18, 1.22, 0.18], [3.0, 1.25, 0.24], [3.95, 0.88, 0.14], [4.38, 0.84, 0.06], [4.45, 0.6, 0.07], [4.45, 0.26, 0]] },
  suv: { L: 4.72, W: 1.9, wr: 0.38, wheels: [0.96, 3.82], belt: 1.12, taper: 0.86, rim: 0, doors: 3, glass: [1.26, 1.86, 4.36, 4.56], lights: [0.82, 0.96], clad: true, rails: true,
    prof: [[0, 0.4, 0], [0, 0.84, 0.1], [0.18, 0.98, 0.12], [1.22, 1.1, 0.14], [1.86, 1.7, 0.12], [4.4, 1.74, 0.12], [4.66, 1.15, 0.06], [4.72, 0.85, 0.07], [4.72, 0.4, 0]] },
  offroad: { L: 4.9, W: 1.96, wr: 0.4, wheels: [0.95, 3.85], belt: 1.2, taper: 0.92, rim: 1, doors: 3, glass: [1.3, 1.58, 4.75, 4.82], lights: [0.92, 1.06], clad: true, rack: true, spare: true,
    prof: [[0, 0.46, 0], [0, 1.0, 0.05], [0.1, 1.12, 0.05], [1.26, 1.18, 0.05], [1.58, 1.88, 0.06], [4.84, 1.9, 0.05], [4.9, 1.7, 0.03], [4.9, 0.46, 0]] },
  van: { L: 5.1, W: 1.95, wr: 0.34, wheels: [0.9, 4.15], belt: 1.15, taper: 0.94, rim: 1, doors: 2, glass: [0.82, 1.36, 2.1, 2.1], lights: [0.86, 1.0], slide: true,
    prof: [[0, 0.36, 0], [0, 0.88, 0.1], [0.3, 1.08, 0.14], [0.8, 1.18, 0.14], [1.36, 1.98, 0.16], [5.02, 2.02, 0.08], [5.1, 1.85, 0.05], [5.1, 0.36, 0]] },
  boxvan: { L: 6.0, W: 2.0, wr: 0.36, wheels: [0.95, 4.6], belt: 1.18, taper: 0.97, rim: 1, doors: 1, glass: [0.84, 1.4, 1.9, 1.9], lights: [0.88, 1.02], slide: true,
    prof: [[0, 0.38, 0], [0, 0.9, 0.1], [0.3, 1.1, 0.14], [0.84, 1.2, 0.14], [1.4, 2.2, 0.2], [1.75, 2.6, 0.12], [5.95, 2.62, 0.05], [6.0, 2.5, 0.03], [6.0, 0.38, 0]] },
  truck: { L: 7.4, W: 2.3, wr: 0.45, wheels: [1.3, 5.6], belt: 1.6, taper: 0.97, rim: 1, doors: 1, glass: [0.3, 0.42, 1.85, 1.85], lights: [0.85, 1.0], box: 1.95,
    prof: [[0, 0.5, 0], [0, 1.25, 0.06], [0.12, 1.35, 0.06], [0.32, 2.45, 0.12], [1.92, 2.52, 0.02], [1.96, 3.35, 0.03], [7.36, 3.38, 0.03], [7.4, 0.5, 0]] },
  minibus: { L: 5.4, W: 1.95, wr: 0.36, wheels: [0.95, 4.35], belt: 1.22, taper: 0.95, rim: 1, doors: 4, glass: [0.6, 1.0, 5.3, 5.36], lights: [0.88, 1.02], slide: true,
    prof: [[0, 0.38, 0], [0, 0.95, 0.1], [0.22, 1.15, 0.12], [0.55, 1.28, 0.12], [1.0, 2.2, 0.16], [5.3, 2.26, 0.1], [5.4, 2.05, 0.05], [5.4, 0.38, 0]] },
  kei: { L: 3.4, W: 1.48, wr: 0.28, wheels: [0.55, 2.85], belt: 0.96, taper: 0.93, rim: 1, doors: 2, glass: [0.6, 1.02, 3.28, 3.34], lights: [0.66, 0.78], slide: false,
    prof: [[0, 0.28, 0], [0, 0.66, 0.06], [0.12, 0.8, 0.08], [0.55, 0.92, 0.1], [1.02, 1.66, 0.12], [3.3, 1.7, 0.06], [3.4, 1.46, 0.04], [3.4, 0.28, 0]] },
  keitruck: { L: 3.4, W: 1.48, wr: 0.27, wheels: [0.42, 2.6], belt: 1.0, taper: 0.95, rim: 1, doors: 1, glass: [0.32, 0.46, 1.2, 1.24], lights: [0.62, 0.74], bed: 1.32,
    prof: [[0, 0.3, 0], [0, 0.72, 0.05], [0.1, 0.86, 0.06], [0.34, 1.74, 0.1], [1.26, 1.8, 0.04], [1.32, 0.98, 0.0], [3.4, 0.98, 0.02], [3.4, 0.3, 0]] },
  pickup: { L: 5.3, W: 1.95, wr: 0.4, wheels: [0.98, 4.18], belt: 1.16, taper: 0.88, rim: 0, doors: 2, glass: [1.36, 1.95, 2.92, 3.0], lights: [0.9, 1.04], clad: true, bed: 3.06,
    prof: [[0, 0.42, 0], [0, 0.95, 0.1], [0.22, 1.08, 0.12], [1.32, 1.16, 0.12], [1.95, 1.82, 0.12], [2.94, 1.85, 0.08], [3.04, 1.2, 0.0], [5.24, 1.18, 0.04], [5.3, 0.95, 0.05], [5.3, 0.42, 0]] },
  // auto-rickshaw: the body is the floor tub (black / colour), the rest are solid parts (tuktukParts): a narrow nose
  // over the single front wheel, a small windscreen, the canvas roof curving down at the back, posts, the driver's
  // seat and the passenger bench, all seen through the open sides
  tuktuk: { L: 2.65, W: 1.3, wr: 0.2, wheels: [0.26, 2.05], belt: 0.64, taper: 1, rim: 1, doors: 0, glass: [2.64, 2.64, 2.64, 2.64], lights: [0.84, 0.92], three: true, tub: true,
    coll: { belt: 0.6, height: 1.7, cabin: [0.45, 2.7] }, parts: (P) => tuktukParts(P),
    prof: [[0.32, 0.26, 0], [0.32, 0.6, 0.04], [2.18, 0.6, 0], [2.22, 1.02, 0.04], [2.6, 1.04, 0.06], [2.65, 0.6, 0.04], [2.65, 0.26, 0]] },
  cab: { L: 4.6, W: 1.78, wr: 0.34, wheels: [0.88, 3.8], belt: 1.0, taper: 0.85, rim: 2, doors: 2, glass: [1.3, 1.82, 3.66, 4.06], lights: [0.66, 0.8], sign: true,
    prof: [[0, 0.32, 0], [0, 0.72, 0.08], [0.22, 0.86, 0.14], [1.25, 0.98, 0.16], [1.82, 1.68, 0.16], [3.7, 1.72, 0.2], [4.12, 1.12, 0.12], [4.55, 1.0, 0.06], [4.6, 0.75, 0.06], [4.6, 0.32, 0]] },
  classic: { L: 4.25, W: 1.66, wr: 0.31, wheels: [0.82, 3.3], belt: 0.94, taper: 0.88, rim: 2, doors: 2, glass: [1.12, 1.6, 2.94, 3.42], lights: [0.66, 0.78], chrome: true, boxy: true,
    prof: [[0, 0.3, 0], [0, 0.7, 0.03], [0.06, 0.8, 0.03], [1.08, 0.88, 0.04], [1.6, 1.38, 0.05], [2.96, 1.4, 0.05], [3.44, 0.98, 0.04], [4.2, 0.95, 0.03], [4.25, 0.72, 0.03], [4.25, 0.3, 0]] },
  // the 1950s American: long, low, wide, two-tone with a chrome sweep, big chrome grille and bumpers, tail fins, whitewalls
  fifties: { L: 5.6, W: 2.0, wr: 0.36, wheels: [1.22, 4.3], belt: 0.98, taper: 0.86, rim: 3, doors: 2, glass: [2.05, 2.42, 3.45, 4.02], lights: [0.66, 0.84], chrome: true, fins: true, parts: (P, B) => fiftiesParts(P, B),
    prof: [[0, 0.34, 0], [0, 0.7, 0.08], [0.12, 0.88, 0.1], [1.75, 0.96, 0.14], [2.38, 1.4, 0.14], [3.45, 1.43, 0.2], [4.05, 1.0, 0.12], [5.45, 0.99, 0.04], [5.6, 0.94, 0.05], [5.6, 0.34, 0]] },
  beetle: { L: 4.05, W: 1.55, wr: 0.33, wheels: [0.8, 3.2], belt: 0.98, taper: 0.8, rim: 2, doors: 1, glass: [1.45, 1.78, 2.7, 3.2], lights: [0.66, 0.8], chrome: true,
    prof: [[0, 0.34, 0], [0, 0.6, 0.12], [0.24, 0.82, 0.3], [1.12, 0.96, 0.22], [1.6, 1.42, 0.32], [2.62, 1.5, 0.38], [3.66, 1.02, 0.34], [4.05, 0.62, 0.12], [4.05, 0.34, 0]] },
  vwbus: { L: 4.5, W: 1.75, wr: 0.34, wheels: [0.72, 3.12], belt: 1.15, taper: 0.93, rim: 2, doors: 3, glass: [0.12, 0.16, 4.36, 4.42], lights: [0.88, 1.0], twotone: true,
    prof: [[0, 0.36, 0], [0, 1.02, 0.16], [0.1, 1.94, 0.22], [4.4, 1.98, 0.2], [4.5, 1.84, 0.1], [4.5, 0.36, 0]] },
  ambassador: { L: 4.35, W: 1.66, wr: 0.33, wheels: [0.9, 3.4], belt: 0.98, taper: 0.84, rim: 2, doors: 2, glass: [1.3, 1.72, 2.98, 3.44], lights: [0.7, 0.84], chrome: true,
    prof: [[0, 0.32, 0], [0, 0.72, 0.1], [0.14, 0.86, 0.16], [1.22, 0.96, 0.16], [1.72, 1.46, 0.22], [2.98, 1.52, 0.24], [3.46, 1.02, 0.18], [4.2, 0.96, 0.08], [4.35, 0.72, 0.06], [4.35, 0.32, 0]] },
  citybus: { L: 11.4, W: 2.5, wr: 0.5, wheels: [2.6, 8.5], belt: 1.15, taper: 0.97, rim: 1, doors: 5, glass: [0.05, 0.08, 11.3, 11.32], lights: [0.66, 0.84], bus: true,
    prof: [[0, 0.32, 0], [0, 1.05, 0.1], [0.06, 3.0, 0.16], [11.34, 3.05, 0.12], [11.4, 2.9, 0.06], [11.4, 0.32, 0]] },
  doubledecker: { L: 10.2, W: 2.5, wr: 0.5, wheels: [2.2, 7.9], belt: 1.15, taper: 0.97, rim: 1, doors: 5, glass: [0.05, 0.08, 10.1, 10.12], lights: [0.66, 0.84], bus: true, decks: 2,
    prof: [[0, 0.32, 0], [0, 1.05, 0.1], [0.06, 4.25, 0.3], [10.08, 4.32, 0.3], [10.2, 4.0, 0.06], [10.2, 0.32, 0]] },
  schoolbus: { L: 10.4, W: 2.4, wr: 0.5, wheels: [1.15, 7.6], belt: 1.6, taper: 0.97, rim: 1, doors: 5, glass: [1.82, 1.86, 10.3, 10.32], lights: [1.0, 1.15], nose: true,
    prof: [[0, 0.45, 0], [0, 1.25, 0.08], [0.1, 1.42, 0.1], [1.52, 1.55, 0.1], [1.76, 2.95, 0.18], [10.34, 3.0, 0.12], [10.4, 2.8, 0.05], [10.4, 0.45, 0]] },
  jeepney: { L: 6.6, W: 2.0, wr: 0.38, wheels: [1.15, 4.6], belt: 1.45, taper: 0.98, rim: 3, doors: 5, glass: [1.82, 1.84, 6.4, 6.42], lights: [0.92, 1.06], chrome: true, open: true,
    prof: [[0, 0.42, 0], [0, 1.05, 0.06], [0.14, 1.16, 0.06], [1.6, 1.26, 0.06], [1.82, 2.12, 0.04], [6.5, 2.18, 0.06], [6.6, 2.0, 0.04], [6.6, 0.42, 0]] },
};
// a row of parked motor scooters (one parking slot): built by buildScooters, no collision
T.scooters = { L: 3.6, W: 1.6, wr: 0.24, wheels: [0.3, 3.3], belt: 0.8, taper: 1, rim: 1, doors: 0, glass: [0, 0, 0, 0], lights: [0.8, 0.9], group: 4,
  prof: [[0, 0.3, 0], [0, 1.0, 0], [3.6, 1.0, 0], [3.6, 0.3, 0]] };
T.taxi = { ...T.sedan, sign: true };
T.taxihatch = { ...T.hatch, sign: true };
T.jptaxi = { ...T.kei, L: 4.4, W: 1.7, wr: 0.3, wheels: [0.75, 3.5], glass: [0.82, 1.28, 4.2, 4.3], sign: true, rim: 2,
  prof: [[0, 0.3, 0], [0, 0.7, 0.08], [0.14, 0.84, 0.1], [0.78, 0.96, 0.12], [1.28, 1.72, 0.14], [4.22, 1.76, 0.1], [4.4, 1.3, 0.06], [4.4, 0.3, 0]] };
T.crown = { ...T.classic, L: 4.7, W: 1.7, wheels: [0.95, 3.7], glass: [1.25, 1.75, 3.15, 3.65], sign: true,
  prof: [[0, 0.3, 0], [0, 0.7, 0.03], [0.06, 0.8, 0.03], [1.2, 0.9, 0.04], [1.75, 1.45, 0.05], [3.17, 1.48, 0.05], [3.67, 1.0, 0.04], [4.62, 0.96, 0.03], [4.7, 0.72, 0.03], [4.7, 0.3, 0]] };
T.matatu = { ...T.minibus, livery: 'matatu' };
T.dolmus = { ...T.minibus, sign: true };
T.danfo = { ...T.vwbus, twotone: false, livery: 'danfo' };
for (const [k, v] of Object.entries(T)) v.id = k;

// ---- paints ----------------------------------------------------------------------------------------------------
// [r, g, b, metallic]
const PAINTS = {
  white: [236, 236, 232, 0], pearl: [238, 236, 226, 1], silver: [182, 186, 192, 1], grey: [116, 120, 126, 1], graphite: [70, 74, 80, 1],
  black: [30, 32, 36, 1], red: [182, 26, 30, 0], wine: [112, 22, 36, 1], blue: [34, 66, 148, 1], navy: [24, 34, 66, 1], skyblue: [110, 168, 214, 0],
  green: [30, 96, 64, 1], racing: [18, 70, 44, 0], beige: [206, 190, 156, 1], champagne: [196, 178, 140, 1], yellow: [240, 190, 24, 0], orange: [226, 112, 28, 0],
  brown: [98, 66, 46, 1], teal: [28, 126, 126, 1], cream: [230, 220, 184, 0], mint: [150, 214, 190, 0], pink: [232, 128, 168, 0], turquoise: [40, 176, 186, 0],
  lime: [150, 196, 40, 0], maroon: [120, 28, 32, 0], ivory: [242, 239, 230, 0], cabyellow: [246, 184, 0, 0], kinggreen: [24, 120, 72, 0],
};
const hexRGB = (h) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(h || '').trim()); if (!m) return null; const v = parseInt(m[1], 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; };
const WORDS = { white: [240, 240, 236], black: [26, 26, 28], yellow: [244, 196, 20], red: [196, 24, 32], green: [30, 140, 70], blue: [30, 80, 170], orange: [236, 112, 24],
  pink: [232, 64, 140], silver: [190, 192, 198], grey: [120, 124, 130], gray: [120, 124, 130], maroon: [120, 28, 32], turquoise: [40, 176, 186], teal: [28, 126, 126],
  cream: [230, 220, 184], ivory: [242, 239, 230], beige: [206, 190, 156], purple: [100, 50, 130], brown: [110, 70, 44], indigo: [29, 42, 74], gold: [210, 170, 60], lilac: [180, 150, 210] };

// ---- country styles ----------------------------------------------------------------------------------------------
// per coarse country style (climate.js): [type, weight] and [paint, weight]
const MIX = {
  jp: { types: [['kei', 6], ['hatch', 3], ['sedan', 2], ['van', 2], ['minibus', 1], ['keitruck', 2], ['suv', 1], ['boxvan', 1]], paints: [['white', 5], ['pearl', 3], ['silver', 4], ['black', 3], ['grey', 2], ['navy', 1], ['red', 1], ['beige', 1], ['champagne', 1], ['skyblue', 1]] },
  kr: { types: [['sedan', 4], ['suv', 4], ['hatch', 2], ['van', 1], ['minibus', 1], ['truck', 1]], paints: [['white', 5], ['pearl', 2], ['black', 3], ['silver', 3], ['grey', 2], ['blue', 1]] },
  cn: { types: [['sedan', 5], ['suv', 4], ['hatch', 2], ['van', 1], ['minibus', 1], ['truck', 1]], paints: [['white', 6], ['black', 3], ['silver', 2], ['grey', 2], ['red', 1], ['blue', 1], ['champagne', 1]] },
  tw: { types: [['sedan', 3], ['hatch', 3], ['suv', 2], ['van', 1], ['kei', 1]], paints: [['white', 5], ['silver', 3], ['black', 2], ['grey', 2], ['red', 1]] },
  hk: { types: [['sedan', 3], ['van', 2], ['minibus', 2], ['suv', 1], ['truck', 1]], paints: [['white', 5], ['silver', 3], ['black', 2], ['grey', 1]] },
  sea: { types: [['hatch', 3], ['sedan', 3], ['pickup', 3], ['suv', 2], ['minibus', 1], ['van', 1], ['truck', 1]], paints: [['white', 6], ['silver', 3], ['black', 2], ['red', 1], ['grey', 1], ['champagne', 1]] },
  sasia: { types: [['hatch', 5], ['sedan', 2], ['suv', 2], ['van', 1], ['minibus', 1], ['truck', 1]], paints: [['white', 6], ['silver', 3], ['grey', 1], ['red', 1], ['blue', 1], ['wine', 1]] },
  mena: { types: [['sedan', 4], ['suv', 3], ['offroad', 2], ['pickup', 2], ['hatch', 2], ['classic', 1], ['minibus', 1]], paints: [['white', 7], ['pearl', 2], ['beige', 2], ['silver', 3], ['black', 2], ['champagne', 1]], dust: 0.35 },
  afr: { types: [['sedan', 3], ['hatch', 3], ['minibus', 3], ['pickup', 2], ['offroad', 2], ['classic', 1], ['truck', 1]], paints: [['white', 6], ['silver', 3], ['red', 1], ['blue', 1], ['grey', 1], ['green', 1], ['black', 1]], dust: 0.45 },
  eu: { types: [['hatch', 6], ['estate', 3], ['sedan', 3], ['suv', 3], ['coupe', 1], ['van', 1], ['boxvan', 1]], paints: [['grey', 4], ['graphite', 2], ['black', 4], ['white', 3], ['silver', 3], ['blue', 2], ['red', 1], ['navy', 1], ['green', 1], ['wine', 1], ['beige', 1]] },
  uk: { types: [['hatch', 6], ['estate', 2], ['sedan', 2], ['suv', 3], ['van', 1], ['boxvan', 1], ['coupe', 1]], paints: [['grey', 3], ['graphite', 2], ['black', 3], ['white', 3], ['silver', 3], ['blue', 2], ['red', 2], ['racing', 1]] },
  nordic: { types: [['hatch', 3], ['estate', 4], ['sedan', 2], ['suv', 3], ['van', 1], ['boxvan', 1]], paints: [['white', 3], ['black', 3], ['grey', 3], ['silver', 2], ['blue', 2], ['red', 1], ['navy', 1]] },
  ru: { types: [['sedan', 4], ['hatch', 3], ['suv', 3], ['classic', 2], ['van', 1], ['minibus', 1]], paints: [['white', 3], ['black', 3], ['silver', 3], ['grey', 2], ['blue', 1], ['wine', 1], ['green', 1], ['beige', 1]] },
  us: { types: [['sedan', 4], ['suv', 5], ['pickup', 4], ['hatch', 1], ['van', 1], ['coupe', 1], ['boxvan', 1]], paints: [['white', 4], ['black', 4], ['grey', 3], ['silver', 3], ['red', 2], ['blue', 2], ['navy', 1], ['pearl', 1]] },
  ca: { types: [['sedan', 3], ['suv', 5], ['pickup', 4], ['hatch', 1], ['van', 1]], paints: [['white', 4], ['black', 4], ['grey', 3], ['silver', 3], ['red', 2], ['blue', 2]] },
  latam: { types: [['hatch', 5], ['sedan', 3], ['pickup', 2], ['suv', 1], ['minibus', 1], ['classic', 1], ['van', 1]], paints: [['white', 5], ['silver', 3], ['red', 2], ['black', 2], ['grey', 2], ['blue', 1], ['wine', 1]] },
  au: { types: [['sedan', 2], ['suv', 4], ['hatch', 2], ['pickup', 3], ['estate', 1], ['offroad', 1]], paints: [['white', 5], ['silver', 3], ['black', 3], ['grey', 3], ['blue', 1], ['red', 1]] },
  nz: { types: [['hatch', 3], ['suv', 3], ['sedan', 2], ['pickup', 2], ['estate', 1]], paints: [['white', 5], ['silver', 3], ['black', 3], ['grey', 3], ['blue', 1]] },
  ocean: { types: [['hatch', 1]], paints: [['white', 1]] },
};
// iso -> extra [type, weight] (the culture files' "iconic" lists add more: ICONIC below)
const ISO_TYPES = {
  GB: [['cab', 1], ['doubledecker', 0.6]], IE: [['doubledecker', 0.3]], HK: [['doubledecker', 0.5], ['crown', 2]], MT: [['citybus', 0.3]],
  US: [['schoolbus', 0.12]], CA: [['schoolbus', 0.12]], CU: [['fifties', 8], ['classic', 3]], PH: [['jeepney', 4]], KE: [['matatu', 3]],
  TR: [['dolmus', 1.5]], IN: [['tuktuk', 5]], BD: [['tuktuk', 5]], LK: [['tuktuk', 4]], PK: [['tuktuk', 3]], NP: [['tuktuk', 2]], TH: [['tuktuk', 2]],
  KH: [['tuktuk', 3]], LA: [['tuktuk', 2]], EG: [['tuktuk', 1], ['classic', 2]], MX: [['beetle', 1.5]], BR: [['beetle', 0.8], ['vwbus', 0.5]], PE: [['vwbus', 0.6]],
  BO: [['vwbus', 0.6]], NG: [['danfo', 3]], DE: [['estate', 1]], AT: [['estate', 1]], CZ: [['estate', 1]], JP: [['jptaxi', 1]],
  RU: [['classic', 1]], UA: [['classic', 1.5]], BY: [['classic', 1]], GE: [['classic', 1.5]], AM: [['classic', 1.5]], RS: [['classic', 1]], AL: [['classic', 1]],
  IR: [['classic', 2]], SY: [['classic', 1]], IQ: [['classic', 1]], AF: [['classic', 1]], MA: [['classic', 1]], DZ: [['classic', 1]],
};
const ICONIC = [
  [/jeepney/, 'jeepney', 3], [/matatu/, 'matatu', 3], [/dolmu/, 'dolmus', 1.5], [/danfo/, 'danfo', 3], [/double.?deck/, 'doubledecker', 0.5],
  [/school bus|chicken bus/, 'schoolbus', 0.6], [/tuk.?tuk|auto.?rickshaw|bajaj|cng|keke|rickshaw/, 'tuktuk', 3], [/1950s|almendr|classic american/, 'fifties', 4],
  [/lada|zastava|moskvich|trabant|volga|dacia|w124|mercedes 190|peugeot 504|peugeot 405|renault 12|old mercedes/, 'classic', 1.5],
  [/beetle|fusca|vocho/, 'beetle', 1], [/kombi|combi|vw bus|vw t2/, 'vwbus', 0.8], [/land cruiser|patrol|4x4|4wd|land rover|safari/, 'offroad', 1.5],
  [/hilux|pickup|ute|bakkie/, 'pickup', 1], [/minibus|marshrutka|gazelle|colectivo|trotro|taxi-brousse|furgon|coaster/, 'minibus', 1.5],
  [/ambassador|padmini|kaali/, 'ambassador', 1], [/kei/, 'kei', 1], [/(city|trolley|transport board) ?bus|bus$/, 'citybus', 0.25],
];

const pickW = (list, q) => { const s = list.reduce((a, [, w]) => a + w, 0); let t = q * s; for (const [k, w] of list) { t -= w; if (t <= 0) return k; } return list[0][0]; };
const clampC = (v) => Math.max(0, Math.min(255, Math.round(v)));
const mixC = (a, b, f) => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * f);
const mulC = (c, k) => c.slice(0, 3).map((v) => v * k);

// colours named in a description, in order (hex codes first)
function coloursIn(s) {
  const str = String(s || '').toLowerCase();
  const out = [];
  for (const m of str.matchAll(/#[0-9a-f]{6}/g)) out.push({ at: m.index, c: hexRGB(m[0]) });
  for (const [w, c] of Object.entries(WORDS)) { const re = new RegExp(`\\b${w}\\b`, 'g'); for (const m of str.matchAll(re)) if (!out.some((o) => Math.abs(o.at - m.index) < 9)) out.push({ at: m.index, c }); }
  return out.sort((a, b) => a.at - b.at).map((o) => o.c);
}

// the taxi of a country / city: { body, roof (two-tone) , stripe, sign } from the culture file + a few cities
function taxiStyle(iso, vehicles, lat, lon) {
  const near = (la, lo, r = 0.35) => Math.abs(lat - la) < r && Math.abs(lon - lo) < r;
  if (iso === 'US' && near(40.75, -73.98)) return { body: PAINTS.cabyellow, type: 'taxi', crowd: 0.35 };
  if (iso === 'GB' && near(51.51, -0.12, 0.4)) return { body: PAINTS.black, type: 'cab' };
  if (iso === 'IN' && near(18.96, 72.82, 0.4)) return { body: [24, 24, 26], roof: [246, 196, 20], type: 'classic' };
  if (iso === 'IN' && near(22.57, 88.36, 0.4)) return { body: [246, 196, 20], type: 'ambassador' };
  if (iso === 'HK') return { body: [200, 16, 46], roof: [196, 198, 202], type: 'crown' };
  if (iso === 'TH' && near(13.75, 100.5, 0.5)) return { body: [233, 65, 138], type: 'taxi', alt: [{ body: [47, 174, 75], roof: [255, 210, 0] }, { body: [31, 111, 191] }, { body: [255, 122, 0] }] };
  if (iso === 'MX' && near(19.43, -99.13, 0.4)) return { body: [240, 240, 236], roof: [230, 0, 126], type: 'hatch', pinkBoot: true };
  if (iso === 'JP') return { body: [29, 42, 74], type: 'jptaxi', alt: [{ body: [30, 30, 32], type: 'crown' }, { body: [240, 190, 24], roof: [30, 30, 32], type: 'crown' }, { body: [24, 120, 72], roof: [242, 239, 230], type: 'crown' }] };
  if (iso === 'EG') return { body: [244, 244, 242], stripe: 'checker' };
  if (iso === 'NG') return { body: [247, 198, 0], stripe: 'black' };
  if (iso === 'CU') return { body: [244, 196, 20], roof: [26, 26, 28], type: 'classic' };
  const s = vehicles && vehicles.taxi;
  if (!s || /not confirmed|unverified|no taxi/.test(String(s).toLowerCase())) return null;
  const low = String(s).toLowerCase();
  const cs = coloursIn(low.split(/[;.]/)[0]);
  if (/any colou?r|no (fixed|livery)|varied|mixed|ride-hail/.test(low) && !/#[0-9a-f]{6}/.test(low)) return { body: null, sign: true };
  if (!cs.length) return { body: null, sign: true };
  const two = /two-tone|roof|upper half|top|with (a |an )?(\w+ )?(roof|stripe|band|bonnet|wings)|and/.test(low) && cs.length > 1;
  return { body: cs[0], roof: two ? cs[1] : null, stripe: /chequer|checker/.test(low) ? 'checker' : null };
}

// the licence plate: { bg, fg, band (left EU band colour), rear (rear plate bg when it differs) }
function plateStyle(iso, vehicles) {
  const s = String((vehicles && vehicles.plate) || '').toLowerCase();
  const st = { bg: [236, 236, 232], fg: [24, 24, 28], band: null, rear: null };
  const on = /(\w+) (?:characters |letters |text )?on (\w+)/.exec(s);
  if (on && WORDS[on[1]] && WORDS[on[2]]) { st.fg = WORDS[on[1]]; st.bg = WORDS[on[2]]; }
  else if (/^yellow|yellow (front and rear|plates?)/.test(s)) st.bg = [240, 200, 30];
  else if (/^blue with white|^blue/.test(s)) { st.bg = [30, 60, 160]; st.fg = [240, 240, 240]; }
  else if (/^black with white|^black/.test(s)) { st.bg = [26, 26, 28]; st.fg = [236, 236, 236]; }
  if (/eu |eu-|eu band|blue band|\beu\b|band 'a'|mercosur/.test(s) || ['AT', 'DE', 'FR', 'IT', 'ES', 'PT', 'BE', 'NL', 'LU', 'IE', 'PL', 'CZ', 'SK', 'HU', 'SI', 'HR', 'RO', 'BG', 'GR', 'FI', 'SE', 'DK', 'EE', 'LV', 'LT', 'CY', 'MT'].includes(iso)) st.band = [30, 60, 160];
  if (/rear yellow|yellow rear|front white, rear yellow/.test(s)) st.rear = [240, 200, 30];
  if (iso === 'AT') st.trim = [200, 30, 40]; // red-white-red bands along top and bottom
  if (iso === 'JP') st.fg = [20, 90, 50];
  return st;
}

export function makeCarModels(region, light, opts = {}) {
  const country = (region && region.country) || (region && region.america ? 'us' : 'eu');
  const iso = (opts.iso || '').toUpperCase();
  const vehicles = opts.vehicles || null;
  const lat = opts.lat ?? (region && region.lat) ?? 0, lon = opts.lon ?? (region && region.lon) ?? 0;
  const base = MIX[country] || MIX.eu;
  const types = base.types.map(([k, w]) => [k, w]);
  const add = (k, w) => { if (!T[k]) return; const e = types.find((t) => t[0] === k); if (e) e[1] = Math.max(e[1], w); else types.push([k, w]); };
  for (const [k, w] of ISO_TYPES[iso] || []) add(k, w);
  const iconic = ((vehicles && vehicles.iconic) || []).map((s) => String(s).toLowerCase());
  for (const s of iconic) for (const [re, k, w] of ICONIC) if (re.test(s)) add(k, w);
  // two-wheeler-heavy places park fewer big cars (props.js draws the scooters)
  const taxi = taxiStyle(iso, vehicles, lat, lon) || (country === 'jp' ? { body: [30, 30, 32], type: 'crown' } : null);
  if (taxi) add('taxi', taxi.crowd ? 0 : (['us', 'ca', 'au', 'nz', 'eu', 'nordic', 'uk'].includes(country) ? 0.5 : 1.5));
  // rows of motor scooters in a share of the parking slots where two-wheelers rule (not the bicycle countries)
  const tw = Number((vehicles && vehicles.twoWheelers) || 0);
  const scooterLand = ['sasia', 'sea', 'tw', 'cn', 'hk'].includes(country) || ['IT', 'GR', 'MT', 'ES', 'PT', 'HR', 'CY', 'AL', 'TR', 'EG', 'MA', 'TN', 'IR'].includes(iso);
  const scooterShare = scooterLand && tw >= 0.2 ? Math.min(0.55, tw * 0.6) : 0;
  const plate = plateStyle(iso, vehicles);
  const dust = base.dust ?? (['sasia', 'sea', 'latam'].includes(country) ? 0.2 : 0.08);
  const textures = new Map();
  textures.set('car_wheels', wheelTexture());
  textures.set('car_solid', solidTexture());
  const texFor = (type, paint) => {
    const label = `car_${type}_${paint}`;
    if (!textures.has(label)) textures.set(label, bodyTexture(TYPES_RT[type], paintOf(paint), { plate, dust, iso, taxi: paint.startsWith('taxi') ? taxi : null, sign: taxiSign(iso) }));
    return label;
  };
  const paintOf = (p) => {
    if (p.startsWith('taxi')) { const k = +p.slice(4) || 0; const t = k && taxi.alt ? { ...taxi, ...taxi.alt[k - 1] } : taxi; return { c: t.body || PAINTS.white, m: 0, roof: t.roof || null, stripe: t.stripe || null, sign: true, taxi: true }; }
    if (p.startsWith('two_')) { const [, a, b] = p.split('_'); return { c: PAINTS[a], m: 0, roof: PAINTS[b] }; }
    if (p.startsWith('liv_')) return { c: PAINTS[p.slice(4)] || PAINTS.white, m: 0, livery: true };
    const c = PAINTS[p] || PAINTS.white;
    return { c, m: c[3] };
  };
  const pick = (h1, h2, h3) => {
    if (scooterShare && ((h1 * 7.31 + h2 * 3.17) % 1) < scooterShare) return { type: 'scooters', paint: 'mix' };
    let type = pickW(types, h1);
    let paint = pickW(base.paints, h2);
    if (taxi && taxi.crowd && h3 < taxi.crowd) type = 'taxi';
    if ((type === 'jptaxi' || type === 'crown') && taxi) type = 'taxi'; // (these bodies are taxis there)
    if (type === 'taxi') {
      if (!taxi) type = 'sedan';
      else {
        let tt = taxi.type || 'taxi', ti = 0;
        if (taxi.alt) { ti = Math.floor(h3 * 7) % (taxi.alt.length + 1); const a = ti ? taxi.alt[ti - 1] : null; if (a && a.type) tt = a.type; }
        if (taxi.body) paint = `taxi${ti || ''}`;
        if (!TYPES_RT[tt].sign) tt = `${tt}_taxi`;
        return { type: tt, paint };
      }
    }
    switch (type) {
      case 'cab': paint = h3 < 0.85 ? 'black' : h3 < 0.93 ? 'wine' : 'silver'; break;
      case 'tuktuk': paint = iso === 'IN' && Math.abs(lat - 18.96) < 0.5 ? 'two_black_yellow' : iso === 'TH' ? ['liv_blue', 'liv_red', 'liv_green', 'liv_orange'][Math.floor(h3 * 4)] : h3 < 0.55 ? 'two_kinggreen_yellow' : h3 < 0.8 ? 'two_yellow_kinggreen' : 'two_black_yellow'; break;
      case 'doubledecker': case 'citybus': paint = iso === 'GB' || iso === 'HK' || iso === 'MT' ? (iso === 'HK' && h3 < 0.5 ? 'liv_yellow' : 'liv_red') : ['liv_blue', 'liv_red', 'liv_green', 'liv_white'][Math.floor(h3 * 4)]; break;
      case 'schoolbus': paint = 'liv_cabyellow'; break;
      case 'jeepney': paint = ['liv_silver', 'liv_red', 'liv_blue', 'liv_yellow', 'liv_green', 'liv_white'][Math.floor(h3 * 6)]; break;
      case 'matatu': paint = ['liv_black', 'liv_white', 'liv_maroon', 'liv_navy'][Math.floor(h3 * 4)]; break;
      case 'dolmus': paint = 'two_yellow_white'; break;
      case 'danfo': paint = 'liv_yellow'; break;
      case 'fifties': paint = ['two_turquoise_white', 'two_pink_white', 'two_mint_white', 'two_red_white', 'two_skyblue_white', 'two_yellow_white', 'two_wine_cream', 'two_mint_cream', 'two_teal_cream', 'two_pink_cream', 'two_orange_white', 'two_black_white'][Math.floor(h3 * 12)]; break;
      case 'classic': if (h3 < 0.5) paint = ['white', 'beige', 'skyblue', 'cream', 'maroon', 'green', 'red', 'navy'][Math.floor(h3 * 16)]; break;
      case 'beetle': if (h3 < 0.6) paint = ['red', 'yellow', 'skyblue', 'white', 'green', 'orange'][Math.floor(h3 * 10)]; break;
      case 'vwbus': paint = ['two_red_white', 'two_blue_white', 'two_green_white', 'two_orange_white', 'two_skyblue_white', 'white'][Math.floor(h3 * 6)]; break;
      case 'ambassador': paint = h3 < 0.5 ? 'white' : 'cream'; break;
      case 'minibus': if (h3 < 0.35) paint = country === 'afr' ? 'white' : 'cream'; break;
      case 'truck': case 'boxvan': if (h3 < 0.6) paint = 'white'; break;
      case 'keitruck': paint = h3 < 0.8 ? 'white' : 'silver'; break;
      default: break;
    }
    return { type, paint };
  };
  const lit = (n, ao = 1) => light.shade(n, { ao }).map((v) => Math.min(255, Math.round(v * 255 * 1.08)));

  // car = { x, z (metres), u: [ux, uz] facing, type, paint }; emit(matKey, def, tri, tier) with vertices {x,y,z,s,t,r,g,b,a}
  // groundAt(xUnits, zUnits) (optional): the ground under the wheels, the body pitched along it
  function build(car, g, U, emit, groundAt = null) {
    if (car.type === 'scooters') return buildScooters(car, g, U, emit, groundAt);
    const B = TYPES_RT[car.type] || TYPES_RT.sedan;
    const tex = texFor(car.type, car.paint);
    const paint = paintOf(car.paint);
    const key = `veh_${tex}`;
    const def = { tex, layer: LAYER.OPAQUE, combine: 'TEX_SHADE', cms: 2, cmt: 2, cull: true };
    const wdef = { tex: 'car_wheels', layer: LAYER.OPAQUE, combine: 'TEX_SHADE', cms: 2, cmt: 2, cull: true };
    const sdef = { tex: 'car_solid', layer: LAYER.OPAQUE, combine: 'TEX_SHADE', cms: 2, cmt: 2, cull: true };
    const [fx, fz] = car.u, rx = -fz, rz = fx; // forward, right (in x/z)
    const X = car.x * U, Z = car.z * U;
    const L = B.L, W = B.W / 2;
    // pitch along the ground under the axles (small: the collision box stays level)
    let pitch = 0;
    if (groundAt) {
      const af = L / 2 - B.wheels[0], ar = L / 2 - B.wheels[1];
      const gf = groundAt(X + fx * af * U, Z + fz * af * U), gr = groundAt(X + fx * ar * U, Z + fz * ar * U);
      if (Number.isFinite(gf) && Number.isFinite(gr)) pitch = Math.max(-0.09, Math.min(0.09, (gf - gr) / ((af - ar) * U)));
    }
    const P = (a, c, y) => { const p = [X + (fx * a + rx * c) * U, g + (y + pitch * a) * U, Z + (fz * a + rz * c) * U]; p.l = [a, y, c]; return p; };
    const world = (n) => [fx * n[0] + rx * n[2], n[1], fz * n[0] + rz * n[2]]; // local (a, y, c) -> world
    const LOC = new WeakMap(); // vertex -> its exact local position (a, y, c): the winding is decided there, not on the rounded units
    const V = (p, s, t, c) => { const v = { x: Math.round(p[0]), y: Math.round(p[1]), z: Math.round(p[2]), s, t, r: c[0], g: c[1], b: c[2], a: 255 }; if (p.l) LOC.set(v, p.l); return v; };
    let n = 0;
    const tri = (mk, md, tier, a, b, c, outLocal) => {
      // wind so the front faces `out` (local a, y, c; the local frame is right-handed like the world); skip slivers
      const la = LOC.get(a), lb = LOC.get(b), lc = LOC.get(c);
      const u = [lb[0] - la[0], lb[1] - la[1], lb[2] - la[2]], w = [lc[0] - la[0], lc[1] - la[1], lc[2] - la[2]];
      const nn = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      if (Math.hypot(...nn) < 1e-7) return;
      emit(mk, md, nn[0] * outLocal[0] + nn[1] * outLocal[1] + nn[2] * outLocal[2] >= 0 ? [a, b, c] : [a, c, b], tier);
      n++;
    };
    for (const tier of ['near', 'mid']) {
      const S = shapeOf(B, tier);
      const t = (a, b, c, o) => tri(key, def, tier, a, b, c, o);
      const xa = (x) => L / 2 - x;
      const col = (nl, ao = 1) => lit(world(nl), ao);
      // ---- the shell: chamfer strips along the loop
      const loop = S.loop, m = loop.length;
      const ring = loop.map((q) => {
        const yo = q.y - q.b * q.ny, xo = q.x - q.b * q.nx; // outer edge of the side panel (moved in along the profile normal)
        const wo = S.halfW(yo), wi = S.halfW(q.y) - q.b;
        return { q, xo, yo, wo, wi };
      });
      const tOf = (k) => [16.5, 16.5 + 15 * S.bf, 31.5 - 15 * S.bf, 31.5][k];
      for (let i = 0; i < m; i++) {
        const A = ring[i], Bq = ring[(i + 1) % m];
        const under = A.q.under && Bq.q.under;
        const dx = Bq.q.x - A.q.x, dy = Bq.q.y - A.q.y, l = Math.hypot(dx, dy) || 1;
        const pn = [dy / l, dx / l]; // the segment's outward normal in (a, y): a = -x
        // cross-section points across: left outer, left inner, right inner, right outer
        const pts = (R) => [P(xa(R.xo), -R.wo, R.yo), P(xa(R.q.x), -R.wi, R.q.y), P(xa(R.q.x), R.wi, R.q.y), P(xa(R.xo), R.wo, R.yo)];
        const pa = pts(A), pb = pts(Bq);
        const ao = under ? 0.5 : 1;
        for (let k = 0; k < 3; k++) {
          const side = k === 0 ? -1 : k === 2 ? 1 : 0;
          const o = [pn[0] * (side ? 0.7 : 1), pn[1] * (side ? 0.7 : 1), side * 0.7];
          const cc = col(o, ao);
          const uv = (R, kk) => (under ? [S.solid(0)[0], S.solid(0)[1]] : [R.q.s, tOf(kk)]);
          const a0 = V(pa[k], ...uv(A, k), cc), a1 = V(pa[k + 1], ...uv(A, k + 1), cc), b1 = V(pb[k + 1], ...uv(Bq, k + 1), cc), b0 = V(pb[k], ...uv(Bq, k), cc);
          t(a0, a1, b1, o); t(a0, b1, b0, o);
        }
      }
      // ---- the sides: ear-clipped polygons of the outer ring
      const poly = ring.map((R) => [R.xo, R.yo]);
      const ears = earClip(poly);
      for (const side of [1, -1]) {
        const o = [0, 0, side];
        const vs = ring.map((R) => V(P(xa(R.xo), side * R.wo, R.yo), ...S.sideUV(R.xo, R.yo), lit(world([0, R.yo > B.belt ? 0.35 : 0.1, side]), R.yo < S.sill + 0.12 ? 0.82 : 1)));
        for (const [a, b, c] of ears) t(vs[a], vs[b], vs[c], o);
      }
      // ---- contact shadow: a dark quad on the ground, a little inside the body's footprint
      {
        const sa = L / 2 - 0.12, sc = W - 0.08, dk = S.solid(0), cc = [10, 10, 12];
        const q = [[sa, -sc], [sa, sc], [-sa, sc], [-sa, -sc]].map(([a, c]) => {
          const p = P(a, c, 0);
          const gy = groundAt ? groundAt(p[0], p[2]) : g;
          const pp = [p[0], (Number.isFinite(gy) ? gy : g) + 0.025 * U, p[2]]; pp.l = [a, 0.025, c];
          return V(pp, dk[0], dk[1], cc);
        });
        t(q[0], q[1], q[2], [0, 1, 0]); t(q[0], q[2], q[3], [0, 1, 0]);
      }
      // ---- wheels: an octagon (near) / hexagon (mid) of the rim texture + the tyre's tread
      const wheelsAt = B.three ? [[B.wheels[0], 0], [B.wheels[1], -1], [B.wheels[1], 1]] : [[B.wheels[0], -1], [B.wheels[0], 1], [B.wheels[1], -1], [B.wheels[1], 1]];
      const K = tier === 'near' ? 8 : 6, [u0, v0] = RIM_UV[B.rim ?? 0];
      for (const [wx, side] of wheelsAt) {
        const r = B.wr, cy = r, a = xa(wx);
        const sd = side === 0 ? 1 : side;
        const cOut = side === 0 ? 0.17 : side * (S.halfW(cy) + 0.012), cIn = side === 0 ? -0.17 : side * (S.halfW(cy) - 0.2);
        const o = [0, 0, sd];
        const cw = col([0, 0.05, sd], 0.95);
        const ang = (k) => ((k + 0.5) / K) * Math.PI * 2;
        const rim = [];
        for (let k = 0; k < K; k++) { const p = Math.cos(ang(k)), q = Math.sin(ang(k)); rim.push({ p, q, v: V(P(a + p * r, cOut, cy + q * r), u0 + p * 7.6, v0 - q * 7.6, cw) }); }
        const hub = V(P(a, cOut, cy), u0, v0, cw);
        for (let k = 0; k < K; k++) tri('veh_wheels', wdef, tier, hub, rim[k].v, rim[(k + 1) % K].v, o);
        if (side === 0) { // the tuk-tuk's front wheel: both faces
          const rim2 = rim.map(({ p, q }) => V(P(a + p * r, cIn, cy + q * r), u0 + p * 7.6, v0 - q * 7.6, col([0, 0.05, -1], 0.95)));
          const hub2 = V(P(a, cIn, cy), u0, v0, col([0, 0.05, -1], 0.95));
          for (let k = 0; k < K; k++) tri('veh_wheels', wdef, tier, hub2, rim2[k], rim2[(k + 1) % K], [0, 0, -1]);
        }
        if (tier !== 'near' && side !== 0) continue;
        // tread: the lower half (the upper is in the wheel arch)
        for (let k = 0; k < K; k++) {
          const k1 = (k + 1) % K, qm = Math.sin((ang(k) + ang(k + 1)) / 2);
          if (qm > -0.1 && side !== 0) continue;
          const pm = Math.cos((ang(k) + ang(k + 1)) / 2);
          const on = [pm, qm, 0], cc = col(on, 0.8), [tu, tv] = TREAD_UV;
          const A1 = V(P(a + rim[k].p * r, cOut, cy + rim[k].q * r), tu, tv, cc), B1 = V(P(a + rim[k1].p * r, cOut, cy + rim[k1].q * r), tu, tv, cc);
          const C1 = V(P(a + rim[k1].p * r, cIn, cy + rim[k1].q * r), tu, tv, cc), D1 = V(P(a + rim[k].p * r, cIn, cy + rim[k].q * r), tu, tv, cc);
          tri('veh_wheels', wdef, tier, A1, B1, C1, on); tri('veh_wheels', wdef, tier, A1, C1, D1, on);
        }
      }
      // ---- boxes: mirrors, roof sign, roof rack / rails, spare wheel (near; the sign also mid)
      const box = (a0_, a1_, c0_, c1_, y0, y1, solid, faces = 'all', shade = 1, tr = tier) => {
        const [su, sv] = S.solid(solid);
        const a0 = Math.min(a0_, a1_), a1 = Math.max(a0_, a1_), c0 = Math.min(c0_, c1_), c1 = Math.max(c0_, c1_);
        const P8 = (a, c, y) => P(a, c, y);
        const F = [ // [outward local normal, 4 corners]
          [[0, 1, 0], [[a1, c0, y1], [a1, c1, y1], [a0, c1, y1], [a0, c0, y1]]],
          [[1, 0, 0], [[a1, c0, y0], [a1, c1, y0], [a1, c1, y1], [a1, c0, y1]]],
          [[-1, 0, 0], [[a0, c0, y0], [a0, c1, y0], [a0, c1, y1], [a0, c0, y1]]],
          [[0, 0, 1], [[a0, c1, y0], [a1, c1, y0], [a1, c1, y1], [a0, c1, y1]]],
          [[0, 0, -1], [[a0, c0, y0], [a1, c0, y0], [a1, c0, y1], [a0, c0, y1]]],
        ];
        for (const [nl, cs] of F) {
          if (faces === 'noinner' && nl[2] !== 0 && Math.sign(nl[2]) !== Math.sign(c0 + c1)) continue;
          const cc = mulC(col(nl), shade).map(clampC);
          const vs = cs.map(([a, c, y]) => V(P8(a, c, y), su, sv, cc));
          tri(key, def, tr, vs[0], vs[1], vs[2], nl); tri(key, def, tr, vs[0], vs[2], vs[3], nl);
        }
      };
      const roofY = (x) => S.topAt(x);
      function solidPart({ loop, c0, c1, tint }) {
        let area = 0;
        for (let i = 0; i < loop.length; i++) { const [x0, y0] = loop[i], [x1, y1] = loop[(i + 1) % loop.length]; area += x0 * y1 - x1 * y0; }
        const cwise = area < 0; // (x to the rear, y up)
        const tc = (nl) => col(nl).map((v, i) => clampC((v * tint[i]) / 255));
        const [su, sv] = SOLID_UV;
        for (let i = 0; i < loop.length; i++) {
          const [x0, y0] = loop[i], [x1, y1] = loop[(i + 1) % loop.length];
          const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1;
          const nx = (cwise ? -dy : dy) / l, ny = (cwise ? dx : -dx) / l; // outward in (x, y)
          const nl = [-nx, ny, 0], cc = tc(nl);
          const q = [V(P(xa(x0), c0, y0), su, sv, cc), V(P(xa(x0), c1, y0), su, sv, cc), V(P(xa(x1), c1, y1), su, sv, cc), V(P(xa(x1), c0, y1), su, sv, cc)];
          tri('veh_solid', sdef, tier, q[0], q[1], q[2], nl); tri('veh_solid', sdef, tier, q[0], q[2], q[3], nl);
        }
        const ears = earClip(loop);
        for (const [cc0, sd] of [[c0, -1], [c1, 1]]) {
          const cc = tc([0, 0.1, sd]);
          const vs = loop.map(([x, y]) => V(P(xa(x), cc0, y), su, sv, cc));
          for (const [a, b, c] of ears) tri('veh_solid', sdef, tier, vs[a], vs[b], vs[c], [0, 0, sd]);
        }
      }
      if (tier === 'near' && !B.bus && !B.open && B.doors > 0) {
        // door mirrors at the foot of the A pillar
        const mx = xa(B.glass[0] + 0.12), my = B.belt + 0.08, hw = S.halfW(my);
        for (const sd of [-1, 1]) box(mx - 0.05, mx + 0.07, sd * (hw - 0.02), sd * (hw + 0.17), my, my + 0.13, B.chrome ? 2 : 3, 'noinner');
      }
      if (B.sign || paint.sign) {
        const xm = (B.glass[1] + B.glass[2]) / 2, y0 = roofY(xm) - 0.01, hl = B.id === 'cab' ? 0.14 : 0.16, hw = B.id === 'cab' ? 0.3 : 0.36;
        box(xa(xm) - hl, xa(xm) + hl, -hw, hw, y0, y0 + 0.2, 5, 'all', 1.05, tier);
      }
      if (tier === 'near' && (B.rails || B.rack)) {
        const x0 = B.glass[1] + 0.15, x1 = B.glass[2] - 0.1, y0 = roofY((x0 + x1) / 2);
        const hw = S.halfW(y0) - 0.12;
        for (const sd of [-1, 1]) box(xa(x1), xa(x0), sd * (hw - 0.05), sd * hw, y0 - 0.01, y0 + (B.rack ? 0.12 : 0.05), 1, 'all', 0.9);
        if (B.rack) for (const f of [0.15, 0.5, 0.85]) { const xm = x0 + (x1 - x0) * f; box(xa(xm) - 0.03, xa(xm) + 0.03, -hw, hw, y0 + 0.06, y0 + 0.12, 1, 'all', 0.9); }
      }
      if (tier === 'near' && B.spare) {
        // the spare wheel on the tailgate
        const a = xa(L) - 0.01, cy = 1.05, r = 0.36, o = [-1, 0, 0], [su, sv] = RIM_UV[1];
        const cw = col(o, 0.95);
        const rim = [];
        for (let k = 0; k < 8; k++) { const ang = ((k + 0.5) / 8) * Math.PI * 2; rim.push(V(P(a - 0.12, Math.cos(ang) * r, cy + Math.sin(ang) * r), su + Math.cos(ang) * 7.6, sv - Math.sin(ang) * 7.6, cw)); }
        const hub = V(P(a - 0.12, 0, cy), su, sv, cw);
        for (let k = 0; k < 8; k++) tri('veh_wheels', wdef, tier, hub, rim[k], rim[(k + 1) % 8], o);
      }
      // ---- solid parts (tuk-tuk roof, seats, posts; fins, bumpers): closed prisms of a side loop between c0 and c1,
      // coloured by the vertex colour on the shared white texture
      if (B.parts) for (const pt of B.parts(paint, B)) if (tier === 'near' ? !pt.mid : !pt.near) solidPart(pt);
    }
    const S = shapeOf(B, 'near');
    const roof = S.top;
    if (B.coll) return { tris: n, height: B.coll.height, L: B.L, W: B.W, belt: B.coll.belt, cabin: B.coll.cabin };
    return { tris: n, height: roof + (B.sign || paint.sign ? 0.2 : 0), L: B.L, W: B.W, belt: Math.min(B.belt, S.topAt(0.3), S.topAt(L - 0.3)), cabin: [B.glass[0] + (B.glass[1] - B.glass[0]) * 0.5, B.glass[3] - (B.glass[3] - B.glass[2]) * 0.5] };
  }
  // a row of scooters along the kerb, angled 60 degrees to it, the rear wheel at the kerb (car.kerb: unit vector to
  // the kerb; without it, the right side)
  function buildScooters(car, g, U, emit, groundAt) {
    const B = T.scooters;
    const wdef = { tex: 'car_wheels', layer: LAYER.OPAQUE, combine: 'TEX_SHADE', cms: 2, cmt: 2, cull: true };
    const sdef = { tex: 'car_solid', layer: LAYER.OPAQUE, combine: 'TEX_SHADE', cms: 2, cmt: 2, cull: true };
    const [ux, uz] = car.u, kerb = car.kerb || [-uz, ux];
    let n = 0;
    const COLS = [[230, 230, 226], [36, 36, 40], [190, 30, 34], [180, 184, 190], [40, 80, 160], [226, 214, 176], [140, 206, 186], [110, 24, 36], [236, 186, 30], [60, 62, 66]];
    for (let k = 0; k < B.group; k++) {
      const hk = Math.abs(Math.sin((car.x * 12.9898 + car.z * 78.233 + k * 37.719)) * 43758.5453) % 1;
      if (hk < 0.12) continue; // a gap in the row
      const along = -B.L / 2 + 0.45 + k * ((B.L - 0.9) / Math.max(1, B.group - 1));
      // the scooter's forward: away from the kerb, turned 30 degrees towards the traffic
      const ang = (hk < 0.56 ? 1 : 0.8) * Math.PI / 6;
      let fx = -kerb[0] * Math.cos(ang) + ux * Math.sin(ang), fz = -kerb[1] * Math.cos(ang) + uz * Math.sin(ang);
      const fl = Math.hypot(fx, fz); fx /= fl; fz /= fl;
      const rx = -fz, rz = fx, Ls = 1.8;
      // its centre: 0.95 m from the kerb line (the car slot's centre is ~1.15 m out)
      const cx = car.x + ux * along + kerb[0] * 0.25, cz = car.z + uz * along + kerb[1] * 0.25;
      const X = cx * U, Z = cz * U;
      const gy = groundAt ? groundAt(X, Z) : g, G0 = Number.isFinite(gy) ? gy : g;
      const P = (a, c, y) => { const p = [X + (fx * a + rx * c) * U, G0 + y * U, Z + (fz * a + rz * c) * U]; p.l = [a, y, c]; return p; };
      const world = (nl) => [fx * nl[0] + rx * nl[2], nl[1], fz * nl[0] + rz * nl[2]];
      const LOC = new WeakMap();
      const V = (p, s, t, c) => { const v = { x: Math.round(p[0]), y: Math.round(p[1]), z: Math.round(p[2]), s, t, r: c[0], g: c[1], b: c[2], a: 255 }; LOC.set(v, p.l); return v; };
      const tri = (mk, md, tier, a, b, c, o) => {
        const la = LOC.get(a), lb = LOC.get(b), lc = LOC.get(c);
        const u = [lb[0] - la[0], lb[1] - la[1], lb[2] - la[2]], w = [lc[0] - la[0], lc[1] - la[1], lc[2] - la[2]];
        const nn = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
        if (Math.hypot(...nn) < 1e-9) return;
        emit(mk, md, nn[0] * o[0] + nn[1] * o[1] + nn[2] * o[2] >= 0 ? [a, b, c] : [a, c, b], tier); n++;
      };
      const xa = (x) => Ls / 2 - x;
      const tint = COLS[Math.floor(hk * 97) % COLS.length];
      for (const tier of ['near', 'mid']) {
        const col = (nl) => lit(world(nl));
        const part = (loop, c0, c1, tt) => {
          let area = 0;
          for (let i = 0; i < loop.length; i++) { const [x0, y0] = loop[i], [x1, y1] = loop[(i + 1) % loop.length]; area += x0 * y1 - x1 * y0; }
          const cw = area < 0, [su, sv] = SOLID_UV;
          const tc = (nl) => col(nl).map((v, i) => clampC((v * tt[i]) / 255));
          for (let i = 0; i < loop.length; i++) {
            const [x0, y0] = loop[i], [x1, y1] = loop[(i + 1) % loop.length], dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1;
            const nl = [-(cw ? -dy : dy) / l, (cw ? dx : -dx) / l, 0], cc = tc(nl);
            const q = [V(P(xa(x0), c0, y0), su, sv, cc), V(P(xa(x0), c1, y0), su, sv, cc), V(P(xa(x1), c1, y1), su, sv, cc), V(P(xa(x1), c0, y1), su, sv, cc)];
            tri('veh_solid', sdef, tier, q[0], q[1], q[2], nl); tri('veh_solid', sdef, tier, q[0], q[2], q[3], nl);
          }
          const ears = earClip(loop);
          for (const [c, sd] of [[c0, -1], [c1, 1]]) { const cc = tc([0, 0.1, sd]); const vs = loop.map(([x, y]) => V(P(xa(x), c, y), su, sv, cc)); for (const [a, b, d] of ears) tri('veh_solid', sdef, tier, vs[a], vs[b], vs[d], [0, 0, sd]); }
        };
        if (tier === 'near') {
          part([[0.12, 0.45], [0.22, 1.0], [0.38, 1.05], [0.42, 0.5], [0.95, 0.42], [1.05, 0.78], [1.55, 0.84], [1.78, 0.62], [1.72, 0.42], [1.25, 0.3], [0.5, 0.32]], -0.17, 0.17, tint);
          part([[1.0, 0.84], [1.0, 0.94], [1.62, 0.94], [1.62, 0.84]], -0.15, 0.15, C_BLACK);
          part([[0.3, 1.03], [0.3, 1.08], [0.37, 1.08], [0.37, 1.03]], -0.34, 0.34, C_BLACK);
        } else part([[0.12, 0.45], [0.3, 1.05], [0.45, 0.48], [1.0, 0.86], [1.72, 0.8], [1.72, 0.36], [0.5, 0.3]], -0.17, 0.17, tint);
        // wheels: a hexagon on each face of each wheel
        const [u0, v0] = RIM_UV[1], r = 0.24;
        for (const wx of [0.3, 1.5]) for (const sd of [-1, 1]) {
          const cc = col([0, 0.05, sd]), a = xa(wx);
          const rim = []; for (let i = 0; i < 6; i++) { const t = ((i + 0.5) / 6) * Math.PI * 2; rim.push(V(P(a + Math.cos(t) * r, sd * 0.055, r + Math.sin(t) * r), u0 + Math.cos(t) * 7.6, v0 - Math.sin(t) * 7.6, cc)); }
          for (let i = 1; i < 5; i++) tri('veh_wheels', wdef, tier, rim[0], rim[i], rim[i + 1], [0, 0, sd]);
        }
      }
    }
    return { tris: n, height: 1.1, L: B.L, W: B.W, belt: 0.9, cabin: [0, 0], noCollision: true };
  }
  return { textures, pick, build, types: TYPES_RT, iso, plate, taxi, mix: types };
}

// the taxi variants of the body types without a sign (sedan -> taxi already has one)
const TYPES_RT = { ...T };
for (const k of ['hatch', 'estate', 'suv', 'van', 'minibus', 'classic', 'ambassador', 'kei', 'fifties', 'beetle', 'offroad', 'coupe']) TYPES_RT[`${k}_taxi`] = { ...T[k], sign: true, id: `${k}_taxi` };
export const CAR_TYPES = TYPES_RT;

// ---- the shape: profile loop with rounded corners, chamfer widths, UV mapping -------------------------------
const shapeCache = new Map();
function shapeOf(B, tier) {
  const ck = `${B.id}|${tier}`;
  if (shapeCache.has(ck)) return shapeCache.get(ck);
  const near = tier === 'near';
  const pr = B.prof;
  // rounded corners: a corner of radius r -> two points along its edges + their midpoint pulled to the corner
  const top = [];
  for (let i = 0; i < pr.length; i++) {
    const [x, y, r] = pr[i];
    if (!near || !r || i === 0 || i === pr.length - 1) { top.push({ x, y, ctrl: i, rr: 0 }); continue; }
    const [x0, y0] = pr[i - 1], [x1, y1] = pr[i + 1];
    const l0 = Math.hypot(x - x0, y - y0), l1 = Math.hypot(x1 - x, y1 - y);
    const rr = Math.min(r, l0 * 0.45, l1 * 0.45);
    if (rr < bwOf(B) * 1.05) { top.push({ x, y, ctrl: i, rr: 0 }); continue; } // (tighter than the chamfer: its inset would fold)
    const A = [x + (x0 - x) / l0 * rr, y + (y0 - y) / l0 * rr], C = [x + (x1 - x) / l1 * rr, y + (y1 - y) / l1 * rr];
    const M = [(A[0] + C[0]) / 4 + x / 2, (A[1] + C[1]) / 4 + y / 2]; // the quadratic Bezier's midpoint
    // big radii: three points; small ones: the corner cut once (the smooth shading rounds it)
    if (rr >= 0.18) top.push({ x: A[0], y: A[1], rr }, { x: M[0], y: M[1], ctrl: i, rr }, { x: C[0], y: C[1], rr });
    else top.push({ x: A[0], y: A[1], rr, ctrl: i }, { x: C[0], y: C[1], rr });
  }
  // points closer than 4 cm (two rounded corners on a short edge) become one: the chamfer's inward offsets of
  // nearly coincident points could cross and fold the side polygon
  for (let i = 1; i < top.length; i++) {
    const a = top[i - 1], b = top[i];
    if (Math.hypot(b.x - a.x, b.y - a.y) < 0.04 && i !== top.length - 1 && i - 1 !== 0) {
      top.splice(i - 1, 2, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, ctrl: a.ctrl ?? b.ctrl, rr: Math.max(a.rr || 0, b.rr || 0) }); i--;
    }
  }
  const sill = pr[0][1];
  // the underside closes the loop (rear bottom -> front bottom): the last and first points are already there
  const loop = top.map((p) => ({ ...p }));
  loop[0].under = true; loop[loop.length - 1].under = true;
  const m = loop.length;
  // per point: the profile normal (average of its two segments'), chamfer width
  const segN = (a, b) => { const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1; return [-dy / l, dx / l]; }; // outward in (x, y)
  const bf = near ? 0.1 : 0; // chamfer share of the width (texture t)
  const bw = near ? bwOf(B) : 0;
  for (let i = 0; i < m; i++) {
    const a = loop[(i - 1 + m) % m], b = loop[i], c = loop[(i + 1) % m];
    const n0 = segN(a, b), n1 = segN(b, c);
    let nx = n0[0] + n1[0], ny = n0[1] + n1[1];
    const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
    // (the loop runs clockwise in (x, y): a left turn is a concave corner, where an inward offset would cross itself)
    const turn = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    b.nx = nx; b.ny = ny; b.b = turn > 1e-9 ? Math.min(bw, 0.6 * (b.rr || 0)) : bw;
  }
  const W = B.W / 2;
  const roofMax = Math.max(...pr.map((p) => p[1]));
  const taperTop = B.taper;
  const halfW = (y) => (y <= B.belt ? W : W * (1 - (1 - taperTop) * Math.min(1, (y - B.belt) / Math.max(0.1, roofMax - B.belt))));
  // texture s along the top (front bottom -> rear bottom): vertical faces get more texels per metre (lights, plates)
  const segW = [];
  let tot = 0;
  const ctrlS = [];
  for (let i = 0; i + 1 < top.length; i++) {
    const a = top[i], b = top[i + 1], l = Math.hypot(b.x - a.x, b.y - a.y);
    const vert = Math.abs(segN(a, b)[0]);
    const w = l * (1 + 2.4 * vert * vert);
    segW.push(w); tot += w;
  }
  // the near and mid loops share one mapping: s by control point (the rounding points in between interpolate)
  const nearTop = tier === 'near' ? top : shapeOf(B, 'near').loop;
  if (tier === 'near') {
    let acc = 0;
    for (let i = 0; i < top.length; i++) { top[i].s = 0.5 + (acc / tot) * 60.5; loop[i].s = top[i].s; if (i < segW.length) acc += segW[i]; }
  } else {
    for (const p of loop) { const q = nearTop.find((t) => t.ctrl === p.ctrl); p.s = q ? q.s : 0.5; }
  }
  // the top line over x (for roof signs, racks, the side texture)
  const topAt = (x) => {
    let best = sill;
    for (let i = 0; i + 1 < pr.length; i++) {
      const [x0, y0] = pr[i], [x1, y1] = pr[i + 1];
      if ((x >= Math.min(x0, x1) && x <= Math.max(x0, x1)) && Math.abs(x1 - x0) > 1e-6) best = Math.max(best, y0 + (y1 - y0) * (x - x0) / (x1 - x0));
    }
    return best;
  };
  const sideUV = (x, y) => [((x / B.L) * 63 + 0.5), Math.max(0.5, Math.min(15.5, ((roofMax - y) / (roofMax - sill)) * 15 + 0.5))];
  const solid = (k) => [63, 17 + 2 * k]; // the 2x2 colour blocks in columns 62-63
  const S = { loop, halfW, sideUV, solid, bf, sill, top: roofMax, topAt, segW, tot };
  shapeCache.set(ck, S);
  return S;
}

const bwOf = (B) => Math.min(0.12, B.W * 0.045);

// a simple polygon (no holes) -> triangles (index triples), ear clipping
function earClip(pts) {
  const n = pts.length;
  let area = 0;
  for (let i = 0; i < n; i++) { const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % n]; area += x0 * y1 - x1 * y0; }
  const idx = [...Array(n).keys()];
  if (area < 0) idx.reverse();
  const cross = (a, b, c) => (pts[b][0] - pts[a][0]) * (pts[c][1] - pts[a][1]) - (pts[b][1] - pts[a][1]) * (pts[c][0] - pts[a][0]);
  const inside = (p, a, b, c) => { const [px, py] = pts[p]; const s = (u, v) => (pts[v][0] - pts[u][0]) * (py - pts[u][1]) - (pts[v][1] - pts[u][1]) * (px - pts[u][0]); return s(a, b) >= -1e-9 && s(b, c) >= -1e-9 && s(c, a) >= -1e-9; };
  const out = [];
  let guard = 0;
  while (idx.length > 3 && guard++ < 2000) {
    let cut = false;
    for (let i = 0; i < idx.length; i++) {
      const a = idx[(i - 1 + idx.length) % idx.length], b = idx[i], c = idx[(i + 1) % idx.length];
      if (cross(a, b, c) <= 1e-9) continue;
      if (idx.some((p) => p !== a && p !== b && p !== c && inside(p, a, b, c) && !(pts[p][0] === pts[a][0] && pts[p][1] === pts[a][1]) && !(pts[p][0] === pts[c][0] && pts[p][1] === pts[c][1]))) continue;
      out.push([a, b, c]); idx.splice(i, 1); cut = true; break;
    }
    if (!cut) { // degenerate leftovers (collinear points): fan them
      const a = idx.shift(); out.push([a, idx[0], idx[1]]);
    }
  }
  if (idx.length === 3) out.push([idx[0], idx[1], idx[2]]);
  return out;
}

// ---- the lint ------------------------------------------------------------------------------------------------
// Builds every body type and checks the shell: every edge used twice in opposite directions (closed, consistently
// wound) and its signed volume positive (outward: SM64 draws the counter-clockwise side), the separate parts (wheels,
// boxes) facing away from their own centre, and the textures fully opaque. Returns a list of problems ([] = ok).
export function lintCars(light = { shade: () => [0.8, 0.8, 0.8] }) {
  const probs = [];
  const CM = makeCarModels({ country: 'eu' }, light, {});
  for (const type of Object.keys(TYPES_RT)) {
    for (const tier of ['near', 'mid']) {
      const shell = [], parts = [];
      CM.build({ x: 0, z: 0, u: [0.6, 0.8], type, paint: 'red' }, 0, 100, (k, d, t, tr) => { if (tr !== tier) return; (k.startsWith('veh_car') ? shell : parts).push(t); });
      // the shell = the largest edge-connected set of body triangles; boxes and the shadow are their own parts
      const key = (v) => `${v.x},${v.y},${v.z}`;
      const comps = components(shell, key);
      comps.sort((a, b) => b.length - a.length);
      const body = comps[0] || [];
      const e = new Map();
      for (const t of body) for (let i = 0; i < 3; i++) { const k = `${key(t[i])}>${key(t[(i + 1) % 3])}`; e.set(k, (e.get(k) || 0) + 1); }
      let open = 0, dup = 0;
      for (const [k, c] of e) { const [a, b] = k.split('>'); if (c > 1) dup++; if (!e.has(`${b}>${a}`)) open++; }
      let vol = 0;
      for (const [a, b, c] of body) vol += (a.x * (b.y * c.z - b.z * c.y) - a.y * (b.x * c.z - b.z * c.x) + a.z * (b.x * c.y - b.y * c.x)) / 6;
      if (TYPES_RT[type].group) { if (shell.length + parts.length === 0) probs.push(`${type}: nothing built`); } else {
      if (open) probs.push(`${type}/${tier}: shell not closed (${open} open edges)`);
      if (dup) probs.push(`${type}/${tier}: ${dup} edges wound the same way twice`);
      if (!(vol > 0)) probs.push(`${type}/${tier}: shell wound inwards (volume ${vol.toFixed(0)})`);
      }
      // the other parts: each faces away from its own centre (wheels, boxes), the shadow up
      for (const comp of [...comps.slice(1), ...components(parts, key)]) {
        // a closed part (tuk-tuk roof, seats, fins): closed, consistent, outward like the shell
        const pe = new Map();
        for (const t of comp) for (let i = 0; i < 3; i++) { const k = `${key(t[i])}>${key(t[(i + 1) % 3])}`; pe.set(k, (pe.get(k) || 0) + 1); }
        const closed = [...pe.keys()].every((k) => { const [a, b] = k.split('>'); return pe.has(`${b}>${a}`); });
        if (closed) {
          let pv = 0;
          for (const [a, b, c] of comp) pv += (a.x * (b.y * c.z - b.z * c.y) - a.y * (b.x * c.z - b.z * c.x) + a.z * (b.x * c.y - b.y * c.x)) / 6;
          if ([...pe.values()].some((c) => c > 1)) probs.push(`${type}/${tier}: a closed part has edges wound the same way twice`);
          if (!(pv > 0)) probs.push(`${type}/${tier}: a closed part (${comp.length} triangles) is wound inwards`);
          continue;
        }
        const cen = [0, 1, 2].map((i) => comp.reduce((s, t) => s + t.reduce((q, v) => q + [v.x, v.y, v.z][i], 0), 0) / (3 * comp.length));
        const flat = comp.every((t) => t.every((v) => Math.abs(v.y - comp[0][0].y) < 1e-6));
        const planar = !flat && comp.every((t) => { const [a, b, c] = t; const nn = [(b.y - a.y) * (c.z - a.z) - (b.z - a.z) * (c.y - a.y), (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z), (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)]; const [a0, b0, c0] = comp[0]; const n0 = [(b0.y - a0.y) * (c0.z - a0.z) - (b0.z - a0.z) * (c0.y - a0.y), (b0.z - a0.z) * (c0.x - a0.x) - (b0.x - a0.x) * (c0.z - a0.z), (b0.x - a0.x) * (c0.y - a0.y) - (b0.y - a0.y) * (c0.x - a0.x)]; const l = Math.hypot(...nn) * Math.hypot(...n0); return l < 1e-9 || Math.abs((nn[0] * n0[0] + nn[1] * n0[1] + nn[2] * n0[2]) / l) > 0.97; });
        if (planar && TYPES_RT[type].group) continue; // (a scooter's wheel faces: each scooter has its own centre line)
        if (planar) { cen[0] = 0; cen[2] = 0; } // a flat part (a wheel disc): away from the car's centre line
        let bad = 0;
        for (const [a, b, c] of comp) {
          const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z, vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
          const nn = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
          const m = [(a.x + b.x + c.x) / 3 - cen[0], (a.y + b.y + c.y) / 3 - cen[1], (a.z + b.z + c.z) / 3 - cen[2]];
          const d = flat ? nn[1] : nn[0] * m[0] + nn[1] * m[1] + nn[2] * m[2];
          if (d < -1e-6) bad++;
        }
        if (bad) probs.push(`${type}/${tier}: a part (${comp.length} triangles) has ${bad} triangles facing inwards`);
      }
    }
  }
  for (const [label, t] of CM.textures) {
    if (t.fmt !== 'rgba16') continue;
    for (let i = 0; i < t.bytes.length; i += 2) if (!(t.bytes[i + 1] & 1)) { probs.push(`${label}: transparent texel (alpha bit 0) in an opaque car texture`); break; }
  }
  return probs;
}
function components(tris, key) {
  const parent = tris.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const byV = new Map();
  tris.forEach((t, i) => t.forEach((v) => { const k = key(v); if (byV.has(k)) parent[find(i)] = find(byV.get(k)); else byV.set(k, i); }));
  const g = new Map();
  tris.forEach((t, i) => { const r = find(i); if (!g.has(r)) g.set(r, []); g.get(r).push(t); });
  return [...g.values()];
}

// ---- solid parts ----------------------------------------------------------------------------------------------
const SOLID_UV = [4, 4];
function solidTexture() {
  const v16 = new Uint16Array(64);
  v16.fill(rgba5551(255, 255, 255, 255));
  return { fmt: 'rgba16', w: 8, h: 8, bytes: u16be(v16) };
}
const C_BLACK = [34, 34, 36], C_SEAT = [58, 50, 44], C_GLASS = [70, 88, 108], C_CHROME = [220, 224, 230], C_LAMP = [255, 250, 230];
function tuktukParts(P) {
  const body = P.c.slice(0, 3), roof = (P.roof || P.c).slice(0, 3);
  const box = (x0, x1, y0, y1) => [[x0, y0], [x0, y1], [x1, y1], [x1, y0]];
  return [
    { loop: [[0, 0.3], [0, 0.78], [0.06, 0.95], [0.2, 1.0], [0.45, 1.0], [0.45, 0.62], [0.4, 0.3]], c0: -0.42, c1: 0.42, tint: body }, // the nose
    { loop: box(-0.03, 0.02, 0.82, 0.94), c0: -0.09, c1: 0.09, tint: C_LAMP, near: true }, // headlight
    { loop: [[0.42, 1.0], [0.5, 1.55], [0.53, 1.55], [0.45, 1.0]], c0: -0.5, c1: 0.5, tint: C_GLASS }, // windscreen
    { loop: [[0.45, 1.56], [0.62, 1.68], [2.25, 1.7], [2.55, 1.6], [2.68, 1.35], [2.7, 1.05], [2.64, 1.05], [2.62, 1.33], [2.5, 1.55], [2.25, 1.64], [0.62, 1.62], [0.5, 1.52]], c0: -0.67, c1: 0.67, tint: roof, near: true }, // canvas
    { loop: [[0.45, 1.56], [2.4, 1.7], [2.7, 1.05], [2.64, 1.05], [2.36, 1.63], [0.5, 1.52]], c0: -0.67, c1: 0.67, tint: roof, mid: true },
    { loop: box(2.3, 2.36, 1.02, 1.66), c0: 0.6, c1: 0.66, tint: C_BLACK, near: true }, { loop: box(2.3, 2.36, 1.02, 1.66), c0: -0.66, c1: -0.6, tint: C_BLACK, near: true },
    { loop: [[0.62, 0.6], [0.62, 0.8], [1.0, 0.8], [1.05, 1.05], [1.12, 1.05], [1.08, 0.6]], c0: -0.28, c1: 0.28, tint: C_SEAT, near: true }, // the driver's seat
    { loop: box(1.65, 2.18, 0.6, 0.82), c0: -0.6, c1: 0.6, tint: C_SEAT, near: true }, // the passenger bench
  ];
}
function fiftiesParts(P, B) {
  const body = P.c.slice(0, 3), W = B.W / 2, L = B.L;
  return [
    { loop: [[4.3, 0.97], [5.48, 1.3], [5.62, 1.27], [5.6, 0.97]], c0: W - 0.14, c1: W - 0.04, tint: body }, // tail fins
    { loop: [[4.3, 0.97], [5.48, 1.3], [5.62, 1.27], [5.6, 0.97]], c0: -(W - 0.04), c1: -(W - 0.14), tint: body },
    { loop: [[-0.06, 0.3], [-0.06, 0.5], [0.0, 0.56], [0.14, 0.56], [0.14, 0.3]], c0: -(W + 0.02), c1: W + 0.02, tint: C_CHROME, near: true }, // bumpers
    { loop: [[L - 0.14, 0.32], [L - 0.14, 0.56], [L, 0.56], [L + 0.06, 0.5], [L + 0.06, 0.32]], c0: -(W + 0.02), c1: W + 0.02, tint: C_CHROME, near: true },
  ];
}

// ---- textures ------------------------------------------------------------------------------------------------
// the wheel atlas: four 16x16 rims (0 alloy, 1 steel, 2 hubcap, 3 chrome whitewall), centres (8, 8) (24, 8) (8, 24) (24, 24)
const RIM_UV = [[8, 8], [24, 8], [8, 24], [24, 24]];
const TREAD_UV = [1, 1]; // a 2x2 tyre-black corner
function wheelTexture() {
  const w = 32, h = 32, v16 = new Uint16Array(w * h);
  const tyre = [26, 26, 28];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const q = (y >> 4) * 2 + (x >> 4), cx = (x & 15) + 0.5 - 8, cy = (y & 15) + 0.5 - 8;
    const d = Math.hypot(cx, cy) / 7.6, a = Math.atan2(cy, cx);
    let c = tyre;
    if (d < 1.0) {
      c = mixC(tyre, [44, 44, 46], Math.max(0, 1 - Math.abs(d - 0.86) * 7)); // the sidewall's bulge
      const rimR = q === 3 ? 0.5 : 0.66;
      if (q === 3 && d < 0.8 && d > 0.6) c = [236, 234, 226]; // whitewall
      if (d < rimR) {
        if (q === 0) { // alloy: five spokes, a dark gap between, the hub
          const spoke = Math.cos(a * 5) > 0.15 || d < 0.28;
          c = spoke ? mixC([206, 210, 216], [150, 154, 160], d / rimR) : [52, 54, 58];
          if (d > rimR - 0.1) c = [176, 180, 186];
        } else if (q === 1) { // steel: dark grey with holes and a small cap
          c = d < 0.22 ? [170, 172, 176] : (Math.abs(d - 0.42) < 0.08 && Math.cos(a * 6) > 0.4) ? [30, 30, 32] : [74, 76, 80];
          if (d > rimR - 0.1) c = [96, 98, 102];
        } else if (q === 2) { // a full hubcap: rings
          c = mixC([214, 216, 220], [150, 152, 158], d / rimR);
          if (Math.abs(d - 0.38) < 0.06) c = [120, 122, 128];
          if (d < 0.12) c = [90, 92, 96];
        } else { // chrome dish
          c = mixC([246, 246, 248], [170, 172, 178], d / rimR);
          if (d < 0.18) c = [210, 60, 50];
        }
      }
      // a light from the top left
      c = mulC(c, 1.0 + 0.08 * (-cx - cy) / 8);
    }
    v16[y * w + x] = rgba5551(clampC(c[0]), clampC(c[1]), clampC(c[2]), 255);
  }
  return { fmt: 'rgba16', w, h, bytes: u16be(v16) };
}

// the body texture of a (type, paint)
function bodyTexture(B, P, { plate, dust, iso, taxi, sign: signCol }) {
  const w = 64, h = 32, px = new Float32Array(w * h * 3);
  const set = (x, y, c) => { const o = (y * w + x) * 3; px[o] = c[0]; px[o + 1] = c[1]; px[o + 2] = c[2]; };
  const get = (x, y) => { const o = (y * w + x) * 3; return [px[o], px[o + 1], px[o + 2]]; };
  const S = shapeOf(B, 'near');
  const roofMax = S.top, sill = S.sill, L = B.L;
  const paint = P.c, met = P.m || 0;
  const roofCol = P.roof || paint;
  const black = [24, 24, 26], trim = [36, 36, 40], chrome = [206, 210, 216], glassD = [26, 34, 44];
  const red = [196, 22, 26], amber = [236, 140, 30], lamp = [250, 246, 228];
  const sh = (c, k) => mulC(c, k);
  const [gf0, gf1, gr1, gr0] = B.glass;
  const bus = !!B.bus;
  // glass: dark blue-grey, the sky reflected in its upper part with a soft edge (calm: no streaks at this size)
  const glass = (fy) => {
    const sky = [124, 146, 170];
    return fy < 0.3 ? mixC(sky, [92, 112, 134], fy / 0.3) : fy < 0.45 ? mixC([92, 112, 134], glassD, (fy - 0.3) / 0.15) : mixC(glassD, [20, 26, 34], (fy - 0.45) / 0.55);
  };
  const bodyAt = (Y) => {
    // paint shading over the height: a bright shoulder line, the flank, a darker lower body; metallic flake + contrast
    const f = (Y - sill) / Math.max(0.1, B.belt - sill);
    let k = 0.88 + 0.14 * Math.min(1, f) ;
    if (Math.abs(Y - (B.belt - 0.1)) < 0.035) k += 0.16 + 0.1 * met; // the crease highlight
    if (met) k += 0.08 * Math.sin(f * 3.1) - 0.04;
    let c = sh(Y > B.belt && P.roof ? roofCol : paint, k);
    if (dust > 0 && f < 0.45) c = mixC(c, [128, 112, 90], dust * (0.45 - f) / 0.45);
    return c;
  };
  // ---- rows 0-15: the side view
  for (let y = 0; y < 16; y++) for (let x = 0; x < w; x++) {
    const X = (x / 63) * L, Y = roofMax - (y / 15) * (roofMax - sill);
    const topY = S.topAt(X);
    let c;
    const tg = (Y - B.belt) / Math.max(0.05, roofMax - B.belt);
    const xf = gf0 + (gf1 - gf0) * Math.max(0, Math.min(1, tg)), xr = gr0 + (gr1 - gr0) * Math.max(0, Math.min(1, tg));
    if (Y > B.belt + 0.03 && Y < topY - (bus ? 0.25 : 0.07) && X > xf + 0.04 && X < xr - 0.04) {
      // windows
      const fy = (topY - Y) / Math.max(0.1, topY - B.belt), fx = (X - xf) / Math.max(0.1, xr - xf);
      c = glass(fy); void fx;
      // pillars between the door windows (blacked out on modern cars, body colour on old ones)
      const nd = Math.max(1, B.doors);
      for (let k = 1; k < nd; k++) { const pxl = xf + (xr - xf) * (k / nd); if (Math.abs(X - pxl) < (bus ? 0.08 : 0.055)) c = B.chrome ? sh(paint, 0.9) : black; }
      if (B.decks && Math.abs(Y - 2.45) < 0.32) c = sh(paint, 0.95); // the band between the decks
      if (B.open) { c = mixC(glassD, [10, 10, 12], 0.5); if (B.id === 'jeepney' && fy < 0.25) c = sh(paint, 0.95); }
      if (B.canvas && Y > topY - 0.3) c = P.roof ? mulC(roofCol, 0.95) : [36, 36, 40];
      // the window frame: chrome on old cars
      if ((Math.abs(X - xf - 0.06) < 0.03 || Math.abs(X - xr + 0.06) < 0.03 || Math.abs(Y - B.belt - 0.05) < 0.025) && B.chrome) c = chrome;
    } else if (Y > B.belt + 0.03 && Y < topY) {
      // pillars and roof
      c = Y > topY - 0.1 && P.roof ? sh(roofCol, 1.06) : sh(Y > B.belt ? roofCol : paint, 1.02);
      if (!B.chrome && !bus && Y < topY - 0.06 && (Math.abs(X - xf) < 0.07 || Math.abs(X - xr) < 0.07) && B.id !== 'classic') c = sh(paint, 0.9);
      if (B.canvas) c = P.roof ? mulC(roofCol, 0.95) : [38, 38, 42];
    } else {
      c = bodyAt(Y);
      // door seams + handles
      const nd = Math.max(1, B.doors);
      const d0 = Math.max(gf0 - 0.05, 0.3), d1 = Math.min(gr0 + 0.05, L - 0.3);
      for (let k = 0; k <= nd; k++) {
        const sx = d0 + (d1 - d0) * (k / nd);
        if (Math.abs(X - sx) < 0.025 && Y > sill + 0.12 && Y < B.belt + 0.02 && !B.open) c = sh(c, 0.62);
        if (k < nd && Math.abs(Y - (B.belt - 0.13)) < 0.03 && Math.abs(X - (sx + 0.18)) < 0.07 && !bus) c = B.chrome ? chrome : sh(paint, 0.7);
      }
      if (B.slide && Math.abs(Y - (B.belt + 0.0)) < 0.02 && X > gr0 * 0.6) c = sh(c, 0.75); // the sliding door rail
      // the rocker / sill: black plastic cladding on SUVs, chrome on old cars
      if (Y < sill + 0.09) c = B.clad ? trim : sh(c, 0.75);
      if (B.clad && Y < sill + 0.2) c = mixC(trim, c, 0.15);
      if (B.chrome && Math.abs(Y - (sill + 0.16)) < 0.025 && X > 0.25 && X < L - 0.25) c = chrome;
      // lights wrapping round the corners, bumpers
      const [l0, l1] = B.lights;
      if (X < 0.13 && Y > l0 && Y < l1) c = lamp;
      if (X < 0.25 && X > 0.12 && Y > l0 && Y < l0 + 0.04 && !bus) c = amber;
      if (X > L - 0.12 && Y > l0 && Y < l1 + 0.04) c = red;
      if ((X < 0.3 || X > L - 0.3) && Y < l0 - 0.05 && Y > sill + 0.02) c = B.chrome ? chrome : B.clad ? trim : sh(c, 0.92);
      if (B.fins && X > L - 0.7 && Y > B.belt - 0.06) c = sh(paint, 1.12);
      // the pickup / kei truck bed: its side wall's top rail
      if (B.bed && X > B.bed + 0.05 && Math.abs(Y - (S.topAt(X) - 0.03)) < 0.03) c = sh(c, 0.7);
      // the truck's box: white panel with a dark seam where the cab ends
      if (B.box && X > B.box) { c = sh([234, 234, 230], 0.95 + 0.05 * (Y > 2 ? 1 : 0)); if (Math.abs(X - B.box - 0.02) < 0.04) c = trim; }
      // wheel arches
      for (const wx of B.wheels) {
        const d = Math.hypot(X - wx, Y - B.wr);
        if (d < B.wr + 0.06) c = [18, 18, 20];
        else if (d < B.wr + 0.11) c = B.clad ? trim : sh(paint, 0.72);
      }
      // the side repeater behind the front arch
      if (Math.abs(X - (B.wheels[0] + B.wr + 0.25)) < 0.05 && Math.abs(Y - (B.belt - 0.05)) < 0.03 && !B.chrome) c = amber;
    }
    if (B.box && X > B.box) { c = sh([234, 234, 230], Y > B.belt ? 1.0 : 0.95); if (Math.abs(X - B.box - 0.02) < 0.04 || Y > S.topAt(X) - 0.05) c = [190, 190, 186]; }
    // the 1950s two-tone sweep under a chrome spear
    if (B.fins && P.roof && Y <= B.belt + 0.03 && X > 0.8 && X < L - 0.25) {
      const yl = B.belt - 0.3 + 0.16 * (X / L);
      if (Y > yl + 0.03) c = sh(roofCol, 1.02); else if (Y > yl - 0.025) c = chrome;
    }
    // liveries over the body
    c = livery(B, P, X, Y, c, { iso, taxi, topY, xf, xr }) || c;
    set(x, y, c);
  }
  // ---- rows 16-31: the top strip (front bottom -> rear bottom), columns 0-61
  const top = S.loop;
  const findAt = (s) => {
    for (let i = 0; i + 1 < top.length; i++) if (s >= top[i].s && s <= top[i + 1].s) {
      const f = (s - top[i].s) / Math.max(1e-6, top[i + 1].s - top[i].s);
      const a = top[i], b = top[i + 1];
      const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
      return { X: a.x + dx * f, Y: a.y + dy * f, nx: -dy / l, ny: dx / l };
    }
    return { X: L, Y: sill, nx: 1, ny: 0 };
  };
  const pl = plate;
  for (let y = 16; y < 32; y++) for (let x = 0; x < 62; x++) {
    const { X, Y, nx, ny } = findAt(x + 0.5);
    const v = Math.max(0, Math.min(1, (y - 16) / 15)), e = Math.min(v, 1 - v), cen = Math.abs(v - 0.5);
    let c = Y > B.belt && P.roof ? roofCol : paint;
    const front = nx < -0.55 && X < L / 2, rear = nx > 0.55 && X > L / 2;
    const [l0, l1] = B.lights;
    if (front) {
      c = sh(paint, 0.96);
      if (Y < sill + 0.13) c = B.chrome ? chrome : B.clad ? trim : sh(paint, 0.82);
      if (B.chrome && Y > sill + 0.13 && Y < sill + 0.2) c = chrome; // the bumper bar
      if (Y > l0 && Y < l1 && e < 0.24 && e > 0.04) c = B.chrome || B.id === 'beetle' ? (Math.hypot(e - 0.14, (Y - (l0 + l1) / 2) / 0.6) < 0.08 ? lamp : chrome) : mixC(lamp, [170, 190, 210], (e - 0.04) * 2);
      if (Y > l0 - 0.02 && Y < l1 && cen < 0.26 && !bus) c = B.chrome ? (((x + y) & 1) ? chrome : [60, 62, 66]) : mixC([30, 30, 34], [64, 66, 70], ((y & 1) ? 0.6 : 0)); // the grille
      if (bus) { if (Y > 2.5 && Y < 2.85 && e > 0.08) c = [30, 30, 30]; if (Y > 2.6 && Y < 2.75 && e > 0.18) c = [250, 170, 40]; } // destination display
      if (bus && Y > 1.1 && Y < 2.4 && e > 0.04) c = glass((2.4 - Y) / 1.3);
      if (B.decks && Y > 2.75 && Y < 4.0 && e > 0.05) c = glass((4.0 - Y) / 1.25);
      // flat fronts (forward-control vans, the Kombi): the windscreen is on the front face
      if (!bus && B.glass[0] < 0.35 && Y > B.belt + 0.04 && Y < S.topAt(0.05) - 0.1) c = e < 0.07 ? (B.chrome ? chrome : sh(roofCol, 0.95)) : glass((S.topAt(0.05) - 0.1 - Y) / Math.max(0.2, S.topAt(0.05) - B.belt - 0.14));
      if (B.box && X > B.box - 0.03 && Y > 2.5) c = e < 0.05 ? [200, 200, 196] : [234, 234, 230];
      if (Y > sill + 0.13 && Y < sill + 0.26 && cen < 0.12 && !B.three) c = plateTex(pl.bg, pl.fg, (v - 0.5) / 0.12, (Y - sill - 0.13) / 0.13, pl);
    } else if (rear) {
      c = sh(Y > B.belt && P.roof ? roofCol : paint, 0.94);
      if (Y < sill + 0.13) c = B.chrome ? chrome : B.clad ? trim : sh(paint, 0.82);
      if (Y > l0 - 0.02 && Y < l1 + 0.06 && e < 0.2 && e > 0.03) c = Y < l0 + 0.04 ? amber : red;
      if (B.fins && e < 0.12 && Y > B.belt - 0.1) c = red;
      if (bus && Y > 1.4 && Y < 2.6 && e > 0.06) c = glass((2.6 - Y) / 1.2);
      // vans and boxy bodies: rear door windows, a centre seam, tall tail lights
      const tall = /van|bus|minibus|kei|matatu|dolmus|danfo|truck|jptaxi/.test(B.id);
      if (tall && !bus) {
        const yT = S.topAt(L - 0.15);
        if (Y > B.belt + 0.05 && Y < yT - 0.12 && e > 0.12 && cen > 0.03 && !B.box) c = glass((yT - 0.12 - Y) / Math.max(0.2, yT - B.belt - 0.17));
        if (cen < 0.015 && Y > sill + 0.15 && Y < yT - 0.08 && /van|truck/.test(B.id)) c = sh(c, 0.6);
        if (e < 0.08 && Y > l0 - 0.02 && Y < l0 + 0.45) c = Y < l0 + 0.12 ? amber : red;
      }
      if (Y > sill + 0.16 && Y < sill + 0.3 && cen < 0.12) c = plateTex(pl.rear || pl.bg, pl.fg, (0.5 - v) / 0.12, (Y - sill - 0.16) / 0.14, pl);
      if (B.open && Y > B.belt && Y < S.topAt(L - 0.2) - 0.15 && e > 0.12) c = [20, 20, 22]; // the open back
    } else if (Y > B.belt + 0.03 && ((X > gf0 - 0.04 && X < gf1 + 0.04) || (X > gr1 - 0.04 && X < gr0 + 0.04 && gr0 > gr1 + 0.08))) {
      // the windscreen / rear window (the chamfer strips at the edges are the pillars)
      const wsFront = X < L / 2;
      const f = wsFront ? (X - gf0) / Math.max(0.1, gf1 - gf0) : (gr0 - X) / Math.max(0.1, gr0 - gr1);
      c = e < 0.1 ? (B.chrome ? chrome : wsFront && !P.roof ? sh(paint, 0.92) : black) : glass(1 - Math.max(0, Math.min(1, f)));
      if (B.canvas) c = e < 0.1 ? [36, 36, 40] : glass(0.6);
    } else if (Y > B.belt && ny > 0.6 && X > gf1 - 0.1 && X < gr1 + 0.1) {
      // the roof
      c = sh(roofCol, 1.04 + 0.04 * met);
      if (B.canvas) c = mixC(P.roof ? roofCol : [40, 40, 44], [54, 54, 58], ((x >> 1) & 1) * 0.25);
      if (bus) { if (e < 0.12) c = sh(roofCol, 0.9); if (cen < 0.12 && ((x >> 2) & 1)) c = [150, 152, 156]; } // roof hatches / AC
      if (B.id === 'jeepney') c = cen < 0.3 ? sh(roofCol, 1.08) : chrome;
    } else {
      // bonnet / boot / bed
      c = sh(Y > B.belt && P.roof ? roofCol : paint, 1.0 + 0.05 * Math.sin(v * Math.PI) + 0.05 * met);
      if (B.bed && X > B.bed + 0.04 && e > 0.1) c = mixC([46, 44, 42], [70, 66, 60], ((x & 1) ? 0.4 : 0)); // the open bed
      if (B.nose && X < 1.6 && Math.abs(v - 0.5) < 0.04) c = sh(paint, 0.85);
      if (B.box && X > B.box + 0.1) c = e < 0.08 ? [200, 200, 196] : [232, 232, 228];
      if (taxi && taxi.pinkBoot && X > gr0) c = [230, 0, 126];
    }
    if (B.tub) { // the auto-rickshaw's floor, the backrest, the rim of the tub
      if (Y < 0.66 && ny > 0.6) c = e < 0.08 ? sh(paint, 1.0) : [44, 42, 40];
      else if (X > 2.0 && X < 2.3 && Y > 0.62 && Y < 1.0 && e > 0.06) c = [70, 58, 48];
    }
    if (B.fins && front && Y > sill + 0.12 && Y < l1 + 0.06) c = e < 0.16 ? (Math.hypot(e - 0.09, (Y - (l0 + l1) / 2) / 0.8) < 0.07 ? lamp : chrome) : (((x + (y >> 1)) & 1) ? chrome : [70, 72, 78]);
    if (B.box && rear && Y > sill + 0.3) c = e < 0.05 || cen < 0.015 ? [190, 190, 186] : [232, 232, 228];
    if (dust > 0 && (front || rear)) c = mixC(c, [128, 112, 90], dust * 0.35);
    set(x, y, c);
  }
  // ---- the solid blocks: 0 underbody, 1 black trim, 2 chrome, 3 paint, 4 glass, 5 sign/lamp, 6 roof, 7 red
  const sign = B.sign ? signCol : lamp;
  const solids = [[14, 14, 16], [28, 28, 30], chrome, paint, glassD, B.id === 'cab' ? [250, 196, 30] : sign, roofCol, red];
  for (let k = 0; k < 8; k++) for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) set(62 + dx, 16 + 2 * k + dy, solids[k]);
  const v16 = new Uint16Array(w * h);
  for (let i = 0; i < w * h; i++) v16[i] = rgba5551(clampC(px[i * 3]), clampC(px[i * 3 + 1]), clampC(px[i * 3 + 2]), 255);
  void get;
  return { fmt: 'rgba16', w, h, bytes: u16be(v16) };
}

function taxiSign(iso) {
  if (iso === 'DE' || iso === 'AT' || iso === 'CH') return [250, 206, 30];
  if (iso === 'GB') return [250, 196, 30];
  if (iso === 'RU') return [250, 150, 40];
  return [252, 248, 230];
}

// a licence plate texel: u across (-1 .. 1, +1 = the viewer's left), v up (0 bottom .. 1 top)
function plateTex(bg, fg, u, v, st) {
  const au = Math.abs(u);
  if (au > 0.92 || v < 0.08 || v > 0.92) return [40, 40, 44];
  if (st.band && u > 0.62) return st.band; // the EU band on the left
  if (st.trim && (v < 0.2 || v > 0.8)) return st.trim;
  return v > 0.3 && v < 0.7 && au < 0.55 && ((Math.floor((u + 1) * 5) & 1) === 0) ? fg : bg;
}

// paint schemes over the side view: taxis, buses, jeepneys, matatus ... (null = keep)
function livery(B, P, X, Y, c, { iso, taxi, topY, xf, xr }) {
  const id = B.id.replace(/_taxi$/, '');
  const L = B.L;
  if (P.taxi && taxi) {
    if (taxi.stripe === 'checker' && Math.abs(Y - (B.belt - 0.2)) < 0.06 && Y < B.belt) return (Math.floor(X / 0.08) + (Y > B.belt - 0.2 ? 1 : 0)) & 1 ? [24, 24, 26] : [240, 240, 236];
    if (taxi.stripe === 'black' && Math.abs(Y - (B.belt - 0.22)) < 0.05) return [24, 24, 26];
    if (iso === 'US' && Math.abs(Y - (B.belt - 0.28)) < 0.04 && ((Math.floor(X / 0.07) + Math.floor(Y / 0.04)) & 1)) return [24, 24, 26];
    if (iso === 'BR' && Math.abs(Y - (B.belt - 0.25)) < 0.05) return [30, 80, 170];
  }
  if (!P.livery && id !== 'matatu' && id !== 'danfo') return null;
  const below = Y < B.belt;
  switch (id) {
    case 'schoolbus': // black rub rails, "SCHOOL BUS" band under the roof
      if (below && (Math.abs(Y - 0.75) < 0.035 || Math.abs(Y - 1.15) < 0.035 || Math.abs(Y - 1.45) < 0.035)) return [24, 24, 26];
      if (Y > topY - 0.22 && Y < topY - 0.05 && X > 3 && X < 7) return (Math.floor(X * 6) & 1) && Math.abs(Y - topY + 0.13) < 0.04 ? [24, 24, 26] : c;
      return null;
    case 'citybus': case 'doubledecker':
      if (below && Y < 0.6) return mulC(P.c, 0.75);
      if (below && Math.abs(Y - 0.95) < 0.07 && iso !== 'GB') return [236, 236, 232];
      if (B.decks && Y > 2.12 && Y < 2.8 && !(Y > 2.2 && Y < 2.7)) return mulC(P.c, 0.85);
      return null;
    case 'jeepney': { // chrome body, colour stripes, painted names
      if (below) {
        if (Math.abs(Y - (B.belt - 0.15)) < 0.05) return [210, 30, 40];
        if (Math.abs(Y - (B.belt - 0.27)) < 0.04) return [250, 200, 30];
        if (Math.abs(Y - (B.belt - 0.37)) < 0.035) return [30, 80, 180];
        if (Y < 0.75 && X > 1.9) return [206, 210, 216];
      }
      if (Y > topY - 0.18 && Y < topY - 0.04 && X > 2.2 && X < 6) return ((Math.floor(X * 5) + Math.floor(Y * 20)) & 1) ? [250, 236, 120] : [200, 30, 60];
      return null;
    }
    case 'matatu': { // graffiti panels: big diagonal colour fields
      if (!below) return null;
      const k = Math.floor((X * 1.3 + Y * 2.2) % 4);
      return [[220, 40, 120], [40, 200, 220], [250, 210, 40], [120, 220, 60]][k];
    }
    case 'danfo': // yellow with two black bands
      if (below && (Math.abs(Y - (B.belt - 0.12)) < 0.04 || Math.abs(Y - 0.62) < 0.04)) return [24, 24, 26];
      return null;
    case 'tuktuk':
      return null;
    default:
      return null;
  }
}
export const _shapeOf = shapeOf;
