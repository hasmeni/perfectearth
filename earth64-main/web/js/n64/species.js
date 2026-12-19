// Tree and plant species: what each looks like (the builder's form + parameters, vegetation.js) and which grow
// where (by country, climate and town / country). Sources and notes: docs/knowledge/engineering/vegetation.md.
//
//   SPECIES[id] -> { form, leaf, col, bark, barkCol, ... }
//   speciesMix(region, climate, iso, { urban }) -> { id: weight }   (vegetation.js picks per tree by hash)
//   speciesFromTags({ genus, species, leafType }) -> id | null       (OSM natural=tree tags)
//
// form:   dome (broadleaf crowns, many params), cone (spruce / fir / larch), pine (bare trunk, clumps of needles on
//         top), column (cypress, poplar), palm (coconut, date, fan, royal), banyan, plant (banana, bamboo, cactus,
//         agave, shrub)
// leaf:   atlas region of the leaf cards: broad, fine, needle, spray
// col:    the leaf colour (lit albedo, the photo leans it); bark / barkCol: 'furrow' | 'smooth' and its colour
// shape:  h (default height m), trunk (clear trunk / height), w (crown radius / height), cr (crown height /
//         height), flat (0 round .. 1 flat-bottomed), lean, cards (density), branches, blossom: [rgb, share]

export const SPECIES = {
  // ---- temperate broadleaf
  plane: { form: 'dome', leaf: 'broad', col: [92, 128, 58], bark: 'smooth', barkCol: [186, 176, 148], h: 18, trunk: 0.32, w: 0.42, cr: 0.66, branches: 4, cards: 1.1 },
  linden: { form: 'dome', leaf: 'broad', col: [86, 128, 54], bark: 'furrow', barkCol: [104, 94, 84], h: 16, trunk: 0.22, w: 0.32, cr: 0.78, egg: 0.25, cards: 1.1 },
  chestnut: { form: 'dome', leaf: 'broad', col: [72, 112, 46], bark: 'furrow', barkCol: [96, 84, 74], h: 15, trunk: 0.24, w: 0.44, cr: 0.72, cards: 1.15, lumps: 2 },
  maple: { form: 'dome', leaf: 'broad', col: [90, 132, 56], bark: 'furrow', barkCol: [112, 104, 94], h: 13, trunk: 0.26, w: 0.4, cr: 0.7 },
  oak: { form: 'dome', leaf: 'broad', col: [78, 112, 50], bark: 'furrow', barkCol: [98, 88, 76], h: 16, trunk: 0.26, w: 0.5, cr: 0.68, branches: 5, lumps: 2, flat: 0.2 },
  beech: { form: 'dome', leaf: 'broad', col: [88, 130, 52], bark: 'smooth', barkCol: [150, 148, 140], h: 20, trunk: 0.3, w: 0.36, cr: 0.7 },
  elm: { form: 'dome', leaf: 'fine', col: [82, 120, 52], bark: 'furrow', barkCol: [100, 92, 80], h: 16, trunk: 0.35, w: 0.4, cr: 0.6, vase: 0.5, branches: 5 },
  ash: { form: 'dome', leaf: 'fine', col: [96, 134, 64], bark: 'furrow', barkCol: [128, 124, 114], h: 17, trunk: 0.3, w: 0.36, cr: 0.66, branches: 4 },
  birch: { form: 'dome', leaf: 'fine', col: [108, 148, 62], bark: 'smooth', barkCol: [232, 230, 222], h: 14, trunk: 0.3, w: 0.24, cr: 0.68, egg: 0.35, droop: 0.5, branches: 3, cards: 0.85 },
  poplar: { form: 'column', leaf: 'broad', col: [92, 130, 58], bark: 'furrow', barkCol: [128, 124, 112], h: 22, w: 0.13 },
  willow: { form: 'dome', leaf: 'spray', col: [118, 150, 74], bark: 'furrow', barkCol: [110, 100, 84], h: 12, trunk: 0.22, w: 0.5, cr: 0.78, droop: 1, branches: 4 },
  rowan: { form: 'dome', leaf: 'fine', col: [92, 132, 58], bark: 'smooth', barkCol: [128, 122, 112], h: 8, trunk: 0.3, w: 0.36, cr: 0.66, blossom: [[214, 70, 40], 0.18] },
  honeylocust: { form: 'dome', leaf: 'fine', col: [116, 146, 62], bark: 'furrow', barkCol: [90, 82, 74], h: 13, trunk: 0.34, w: 0.46, cr: 0.6, flat: 0.3, cards: 0.85, branches: 4 },
  // ---- East Asia
  zelkova: { form: 'dome', leaf: 'fine', col: [86, 126, 54], bark: 'smooth', barkCol: [146, 136, 120], h: 14, trunk: 0.28, w: 0.42, cr: 0.66, vase: 0.85, branches: 5 },
  ginkgo: { form: 'dome', leaf: 'broad', col: [124, 152, 64], bark: 'furrow', barkCol: [118, 108, 94], h: 15, trunk: 0.18, w: 0.22, cr: 0.82, egg: 0.6, cards: 0.9, lumps: 2 },
  cherry: { form: 'dome', leaf: 'broad', col: [84, 118, 54], bark: 'smooth', barkCol: [90, 72, 70], h: 8, trunk: 0.3, w: 0.62, cr: 0.6, flat: 0.35, branches: 5, lean: 0.06 },
  camphor: { form: 'dome', leaf: 'broad', col: [78, 118, 50], bark: 'furrow', barkCol: [96, 86, 74], h: 15, trunk: 0.22, w: 0.5, cr: 0.72, lumps: 3, cards: 1.15 },
  jblackpine: { form: 'pine', leaf: 'needle', col: [52, 86, 54], bark: 'furrow', barkCol: [86, 76, 70], h: 10, trunk: 0.45, w: 0.4, lean: 0.12, clumps: 5 },
  // ---- conifers
  spruce: { form: 'cone', leaf: 'needle', col: [40, 74, 50], bark: 'furrow', barkCol: [92, 74, 62], h: 22, w: 0.2, tiers: 5 },
  fir: { form: 'cone', leaf: 'needle', col: [44, 80, 56], bark: 'smooth', barkCol: [120, 116, 108], h: 22, w: 0.22, tiers: 4 },
  larch: { form: 'cone', leaf: 'needle', col: [100, 138, 70], bark: 'furrow', barkCol: [108, 84, 66], h: 20, w: 0.2, tiers: 4, airy: true },
  scotspine: { form: 'pine', leaf: 'needle', col: [58, 90, 56], bark: 'furrow', barkCol: [162, 110, 74], h: 18, trunk: 0.58, w: 0.34, clumps: 5 },
  stonepine: { form: 'pine', leaf: 'needle', col: [62, 96, 54], bark: 'furrow', barkCol: [128, 98, 80], h: 14, trunk: 0.62, w: 0.48, flat: true, clumps: 6, lean: 0.06 },
  arolla: { form: 'cone', leaf: 'needle', col: [52, 86, 58], bark: 'furrow', barkCol: [104, 90, 80], h: 14, w: 0.26, tiers: 3, round: true },
  cypress: { form: 'column', leaf: 'needle', col: [42, 72, 46], bark: 'furrow', barkCol: [96, 84, 72], h: 15, w: 0.1, pointed: true },
  ponderosa: { form: 'pine', leaf: 'needle', col: [70, 98, 58], bark: 'furrow', barkCol: [176, 118, 80], h: 20, trunk: 0.5, w: 0.3, clumps: 6 },
  juniper: { form: 'dome', leaf: 'fine', col: [76, 96, 70], bark: 'furrow', barkCol: [120, 104, 90], h: 5, trunk: 0.15, w: 0.45, cr: 0.85, lumps: 2, twin: true, lean: 0.08 },
  // ---- Mediterranean / warm temperate
  olive: { form: 'dome', leaf: 'fine', col: [120, 134, 98], bark: 'furrow', barkCol: [104, 96, 86], h: 6, trunk: 0.32, w: 0.6, cr: 0.62, branches: 4, lean: 0.1, twin: true },
  holmoak: { form: 'dome', leaf: 'broad', col: [70, 96, 56], bark: 'furrow', barkCol: [86, 80, 72], h: 12, trunk: 0.25, w: 0.46, cr: 0.72, lumps: 2 },
  citrus: { form: 'dome', leaf: 'broad', col: [62, 104, 44], bark: 'smooth', barkCol: [118, 108, 92], h: 4.5, trunk: 0.25, w: 0.42, cr: 0.78, blossom: [[246, 160, 40], 0.12] },
  carob: { form: 'dome', leaf: 'broad', col: [66, 98, 48], bark: 'furrow', barkCol: [110, 96, 82], h: 9, trunk: 0.22, w: 0.6, cr: 0.72, lumps: 2 },
  eucalyptus: { form: 'dome', leaf: 'fine', droop: 0.6, col: [116, 140, 104], bark: 'smooth', barkCol: [216, 208, 190], h: 20, trunk: 0.45, w: 0.3, cr: 0.55, branches: 4, sparse: true, lumps: 3, cards: 0.8 },
  jacaranda: { form: 'dome', leaf: 'fine', col: [104, 120, 92], bark: 'furrow', barkCol: [104, 94, 84], h: 12, trunk: 0.3, w: 0.52, cr: 0.62, flat: 0.25, branches: 5, blossom: [[150, 110, 226], 0.5] },
  // ---- tropics
  raintree: { form: 'dome', leaf: 'fine', col: [84, 126, 52], bark: 'furrow', barkCol: [104, 94, 82], h: 16, trunk: 0.28, w: 0.85, cr: 0.48, flat: 0.55, branches: 6, lumps: 3, cards: 1.1 },
  gulmohar: { form: 'dome', leaf: 'fine', col: [88, 128, 52], bark: 'smooth', barkCol: [132, 122, 106], h: 10, trunk: 0.3, w: 0.75, cr: 0.5, flat: 0.5, branches: 5, blossom: [[236, 70, 30], 0.4] },
  mango: { form: 'dome', leaf: 'broad', col: [54, 96, 40], bark: 'furrow', barkCol: [92, 80, 70], h: 13, trunk: 0.2, w: 0.48, cr: 0.8, lumps: 3, cards: 1.15 },
  neem: { form: 'dome', leaf: 'fine', col: [76, 120, 46], bark: 'furrow', barkCol: [96, 84, 74], h: 13, trunk: 0.3, w: 0.44, cr: 0.68, lumps: 2 },
  tamarind: { form: 'dome', leaf: 'fine', col: [80, 116, 50], bark: 'furrow', barkCol: [88, 78, 70], h: 14, trunk: 0.25, w: 0.5, cr: 0.72, lumps: 3, droop: 0.3 },
  banyan: { form: 'banyan', leaf: 'broad', col: [62, 104, 44], bark: 'smooth', barkCol: [130, 122, 108], h: 15, trunk: 0.22, w: 0.8, cr: 0.66, flat: 0.3, lumps: 3, cards: 1.2 },
  fig: { form: 'dome', leaf: 'broad', col: [58, 98, 44], bark: 'smooth', barkCol: [134, 128, 116], h: 16, trunk: 0.2, w: 0.65, cr: 0.72, lumps: 3, cards: 1.2 },
  almond: { form: 'dome', leaf: 'broad', col: [78, 124, 50], bark: 'furrow', barkCol: [100, 92, 82], h: 12, trunk: 0.3, w: 0.55, cr: 0.6, tiers: 3, branches: 6 },
  rainforest: { form: 'dome', leaf: 'broad', col: [58, 104, 42], bark: 'smooth', barkCol: [156, 148, 128], h: 26, trunk: 0.55, w: 0.36, cr: 0.42, flat: 0.45, lumps: 3, branches: 5 },
  kapok: { form: 'dome', leaf: 'fine', col: [70, 114, 48], bark: 'smooth', barkCol: [164, 158, 140], h: 30, trunk: 0.62, w: 0.45, cr: 0.36, flat: 0.6, branches: 6, buttress: true },
  acacia: { form: 'dome', leaf: 'fine', col: [98, 120, 58], bark: 'furrow', barkCol: [112, 92, 74], h: 8, trunk: 0.5, w: 0.75, cr: 0.32, flat: 0.75, branches: 5, umbrella: true, cards: 0.9 },
  baobab: { form: 'dome', leaf: 'fine', col: [96, 124, 64], bark: 'smooth', barkCol: [150, 132, 116], h: 16, trunk: 0.62, w: 0.55, cr: 0.36, flat: 0.5, branches: 6, fat: 3.2, sparse: true },
  paloverde: { form: 'dome', leaf: 'fine', col: [132, 150, 82], bark: 'smooth', barkCol: [128, 156, 92], h: 7, trunk: 0.2, w: 0.65, cr: 0.66, flat: 0.3, branches: 5, sparse: true, cards: 0.8 },
  mesquite: { form: 'dome', leaf: 'fine', col: [104, 126, 64], bark: 'furrow', barkCol: [96, 82, 70], h: 7, trunk: 0.25, w: 0.7, cr: 0.6, flat: 0.35, branches: 5, lean: 0.1, cards: 0.85 },
  // ---- palms
  coconut: { form: 'palm', kind: 'coconut', col: [100, 136, 56], barkCol: [150, 136, 116], h: 16, fronds: 11, lean: 0.12 },
  royalpalm: { form: 'palm', kind: 'royal', col: [92, 132, 58], barkCol: [196, 192, 184], h: 18, fronds: 12 },
  datepalm: { form: 'palm', kind: 'date', col: [104, 128, 84], barkCol: [134, 112, 88], h: 13, fronds: 16 },
  fanpalm: { form: 'palm', kind: 'fan', col: [96, 128, 62], barkCol: [128, 112, 94], h: 18, fronds: 13 },
  canarypalm: { form: 'palm', kind: 'canary', col: [86, 122, 52], barkCol: [128, 104, 80], h: 10, fronds: 20 },
  // ---- plants (small: understory, gardens, deserts)
  banana: { form: 'plant', kind: 'banana', col: [104, 150, 60], barkCol: [120, 140, 80], h: 4 },
  bamboo: { form: 'plant', kind: 'bamboo', col: [104, 142, 62], barkCol: [124, 150, 70], h: 9 },
  saguaro: { form: 'plant', kind: 'saguaro', col: [86, 122, 76], barkCol: [86, 122, 76], h: 7 },
  agave: { form: 'plant', kind: 'agave', col: [112, 146, 128], barkCol: [112, 146, 128], h: 1.4 },
  pricklypear: { form: 'plant', kind: 'opuntia', col: [100, 140, 72], barkCol: [100, 140, 72], h: 2 },
  shrub: { form: 'plant', kind: 'shrub', leaf: 'broad', col: [80, 114, 52], barkCol: [96, 84, 70], h: 1.6 },
  oleander: { form: 'plant', kind: 'shrub', leaf: 'fine', col: [76, 108, 58], barkCol: [96, 84, 70], h: 2.6, blossom: [[232, 120, 160], 0.35] },
  bougainvillea: { form: 'plant', kind: 'shrub', leaf: 'fine', col: [80, 118, 52], barkCol: [96, 84, 70], h: 2.4, blossom: [[226, 48, 156], 0.85] },
  tamarisk: { form: 'plant', kind: 'shrub', leaf: 'fine', col: [124, 138, 100], barkCol: [110, 96, 82], h: 3 },
  dwarfbirch: { form: 'plant', kind: 'shrub', leaf: 'fine', col: [104, 124, 70], barkCol: [96, 84, 70], h: 0.7 },
};

// display names (galleries, logs)
export const SPECIES_NAME = {
  plane: 'plane tree', linden: 'linden', chestnut: 'horse chestnut', maple: 'maple', oak: 'oak', beech: 'beech', elm: 'elm', ash: 'ash', birch: 'birch',
  poplar: 'Lombardy poplar', willow: 'weeping willow', rowan: 'rowan', honeylocust: 'honey locust', zelkova: 'zelkova', ginkgo: 'ginkgo', cherry: 'cherry',
  camphor: 'camphor tree', jblackpine: 'Japanese black pine', spruce: 'spruce', fir: 'fir', larch: 'larch', scotspine: 'Scots pine', stonepine: 'umbrella pine',
  arolla: 'arolla pine', cypress: 'Italian cypress', olive: 'olive', holmoak: 'holm oak', citrus: 'orange tree', carob: 'carob', eucalyptus: 'eucalyptus',
  jacaranda: 'jacaranda', raintree: 'rain tree', gulmohar: 'gulmohar (flame tree)', mango: 'mango', neem: 'neem', tamarind: 'tamarind', banyan: 'banyan',
  fig: 'fig (ficus)', almond: 'tropical almond', rainforest: 'rainforest emergent', kapok: 'kapok', acacia: 'umbrella thorn acacia', baobab: 'baobab',
  paloverde: 'palo verde', ponderosa: 'ponderosa pine', juniper: 'juniper', mesquite: 'mesquite', coconut: 'coconut palm', royalpalm: 'royal palm', datepalm: 'date palm', fanpalm: 'fan palm (Washingtonia)',
  canarypalm: 'Canary Island date palm', banana: 'banana', bamboo: 'bamboo', saguaro: 'saguaro', agave: 'agave', pricklypear: 'prickly pear', shrub: 'shrub',
  oleander: 'oleander', bougainvillea: 'bougainvillea', tamarisk: 'tamarisk', dwarfbirch: 'dwarf birch',
};

// the climate's wild / park trees (outside towns, and the share of the town mix that is not street trees)
const BIOME = {
  rainforest: { rainforest: 4, kapok: 1, fig: 2, mango: 1, coconut: 1, royalpalm: 1 },
  savanna: { acacia: 4, mango: 1, neem: 1, tamarind: 1, baobab: 0.4 },
  desert: { datepalm: 4, acacia: 1, tamarisk: 2 },
  steppe: { elm: 2, poplar: 1, ash: 1, scotspine: 1, shrub: 1 },
  mediterranean: { stonepine: 2, cypress: 2, olive: 3, holmoak: 2, carob: 1, canarypalm: 0.5 },
  temperate: { oak: 2, beech: 2, maple: 2, linden: 1, ash: 1, birch: 1, spruce: 1 },
  boreal: { spruce: 5, scotspine: 3, birch: 3 },
  tundra: { dwarfbirch: 3, birch: 0.5 },
  alpine: { spruce: 5, larch: 2, arolla: 1, fir: 1 },
  ice: { dwarfbirch: 1 },
};

// town trees per country (ISO 3166 alpha-2) or region key (climate.js country): street and park trees
const TOWN = {
  FR: { plane: 5, linden: 2, chestnut: 2, maple: 1 }, BE: { linden: 2, plane: 2, maple: 1, chestnut: 1 }, LU: { linden: 2, plane: 1, maple: 1 },
  GB: { plane: 4, linden: 2, cherry: 1, birch: 1 }, IE: { plane: 2, linden: 2, ash: 1, birch: 1 },
  NL: { elm: 3, linden: 2, plane: 1, poplar: 1, ash: 1 }, DE: { linden: 3, maple: 2, chestnut: 2, plane: 1, birch: 1 },
  AT: { linden: 3, chestnut: 2, maple: 2, plane: 1, birch: 1 }, CH: { linden: 3, maple: 2, chestnut: 1, birch: 1 }, CZ: { linden: 3, maple: 2, chestnut: 1, birch: 1 },
  PL: { linden: 3, maple: 2, chestnut: 1, birch: 2 }, HU: { plane: 2, linden: 2, honeylocust: 1, maple: 1 }, SK: { linden: 3, maple: 2, chestnut: 1 },
  IT: { plane: 2, stonepine: 3, cypress: 1, holmoak: 1, linden: 1 }, ES: { plane: 3, citrus: 2, canarypalm: 1, jacaranda: 0.5, holmoak: 1 },
  PT: { plane: 2, jacaranda: 2, citrus: 1, canarypalm: 1, holmoak: 1 }, GR: { olive: 2, plane: 2, citrus: 1, cypress: 1 }, CY: { olive: 2, citrus: 1, canarypalm: 1, eucalyptus: 1 },
  MT: { olive: 1, canarypalm: 1, citrus: 1, holmoak: 1 }, HR: { plane: 2, holmoak: 1, stonepine: 1, cypress: 1, linden: 1 },
  TR: { plane: 3, linden: 1, cypress: 1, stonepine: 1 }, IL: { fig: 2, jacaranda: 1, datepalm: 1, gulmohar: 1, eucalyptus: 1 },
  NO: { birch: 3, rowan: 2, linden: 1, spruce: 1, maple: 1 }, SE: { linden: 2, birch: 3, maple: 1, rowan: 1 }, FI: { birch: 3, linden: 1, rowan: 1, spruce: 1 },
  DK: { linden: 2, birch: 1, maple: 1, beech: 1 }, IS: { birch: 3, rowan: 2, spruce: 1 }, SJ: { dwarfbirch: 1 },
  RU: { linden: 2, birch: 3, poplar: 2, maple: 1, spruce: 0.5 }, UA: { chestnut: 2, linden: 2, birch: 1, poplar: 1 }, BY: { linden: 2, birch: 2, poplar: 1 },
  JP: { ginkgo: 3, zelkova: 2.5, cherry: 2, camphor: 1, jblackpine: 0.7 }, KR: { ginkgo: 3, zelkova: 2, cherry: 1, jblackpine: 0.6 },
  CN: { plane: 2, camphor: 2, ginkgo: 1, poplar: 1, willow: 0.5 }, TW: { camphor: 2, banyan: 1, royalpalm: 1, fig: 1 }, HK: { banyan: 2, fig: 1, camphor: 1, royalpalm: 0.5 },
  IN: { raintree: 3, gulmohar: 2, banyan: 1, neem: 1, mango: 1, coconut: 1.5, almond: 0.5 }, BD: { raintree: 2, mango: 2, coconut: 1, gulmohar: 1 },
  LK: { raintree: 2, coconut: 2, banyan: 1, mango: 1 }, PK: { neem: 2, banyan: 1, eucalyptus: 1, datepalm: 0.5 },
  TH: { raintree: 3, coconut: 1, banyan: 1, gulmohar: 1, mango: 1 }, VN: { raintree: 2, almond: 1, gulmohar: 1, coconut: 1 }, KH: { raintree: 2, coconut: 2, mango: 1 },
  MY: { raintree: 3, royalpalm: 1, coconut: 1, fig: 1 }, SG: { raintree: 3, almond: 1, royalpalm: 1, fig: 1, banyan: 1 }, ID: { raintree: 2, banyan: 1, coconut: 2, mango: 1 },
  PH: { raintree: 2, coconut: 2, gulmohar: 1, mango: 1 }, MV: { coconut: 4, almond: 1, banyan: 0.5 },
  AE: { datepalm: 3, fanpalm: 2, neem: 1, gulmohar: 0.5 }, SA: { datepalm: 3, fanpalm: 1, neem: 1 }, QA: { datepalm: 3, fanpalm: 1, neem: 1 }, OM: { datepalm: 3, neem: 1 },
  EG: { fig: 2, datepalm: 2, gulmohar: 1, fanpalm: 1, eucalyptus: 0.5 }, MA: { datepalm: 2, citrus: 2, olive: 1, fanpalm: 1, jacaranda: 0.5 },
  TN: { olive: 2, datepalm: 1, fig: 1, citrus: 1 }, DZ: { datepalm: 1, plane: 1, olive: 1, citrus: 1 }, JO: { olive: 2, cypress: 1, stonepine: 1 },
  US: { oak: 2, maple: 2, honeylocust: 2, elm: 1, linden: 1 }, CA: { maple: 3, elm: 1, linden: 1, spruce: 1, ash: 1 },
  MX: { jacaranda: 3, fig: 2, fanpalm: 1, ash: 1 }, BR: { almond: 2, fig: 2, coconut: 1.5, royalpalm: 1, mango: 1 }, AR: { ash: 4, plane: 2, jacaranda: 2, gulmohar: 0.3 },
  UY: { plane: 2, jacaranda: 1, ash: 1 }, CL: { plane: 2, jacaranda: 1, canarypalm: 1 }, PE: { fig: 2, jacaranda: 1, canarypalm: 1, gulmohar: 0.5 },
  CO: { fig: 2, almond: 1, royalpalm: 1, gulmohar: 1, mango: 1 }, VE: { mango: 2, gulmohar: 1, royalpalm: 1 }, CU: { royalpalm: 2, gulmohar: 1, fig: 1, almond: 1 },
  AU: { eucalyptus: 3, fig: 2, jacaranda: 1, plane: 1, canarypalm: 0.5 }, NZ: { oak: 1, plane: 1, fig: 1 },
  ZA: { jacaranda: 3, plane: 1, oak: 1, stonepine: 1 }, KE: { jacaranda: 2, eucalyptus: 2, acacia: 2, gulmohar: 1 }, TZ: { mango: 2, gulmohar: 2, coconut: 1, baobab: 0.5 },
  UG: { mango: 2, jacaranda: 1, gulmohar: 1 }, ET: { eucalyptus: 3, jacaranda: 1, acacia: 1 }, NG: { neem: 2, mango: 2, almond: 1, coconut: 1, gulmohar: 1 },
  GH: { neem: 2, mango: 2, coconut: 1, gulmohar: 1 }, SN: { neem: 2, mango: 1, baobab: 1, coconut: 0.5 },
};

// sub-national leaning (US south-west / California / Florida, ...): by lat / lon box [s, w, n, e]
const SUBREGIONS = [
  { box: [31, -118.5, 37.5, -108], mix: { fanpalm: 3, paloverde: 2, mesquite: 2, datepalm: 0.5 } }, // Arizona, Nevada, desert California
  { box: [32.4, -124, 38.5, -116], mix: { fanpalm: 2, jacaranda: 1, eucalyptus: 1, oak: 1, canarypalm: 1 } }, // coastal California
  { box: [24.5, -87.7, 30.8, -80], mix: { coconut: 2, royalpalm: 1, oak: 1, fanpalm: 1 } }, // Florida
  { box: [25.8, -98, 30.5, -88], mix: { oak: 3, fanpalm: 1, elm: 1 } }, // Gulf coast: live oaks
];

// OSM natural=tree tags -> species
const GENUS = { platanus: 'plane', tilia: 'linden', aesculus: 'chestnut', acer: 'maple', quercus: 'oak', fagus: 'beech', ulmus: 'elm', fraxinus: 'ash',
  betula: 'birch', populus: 'poplar', salix: 'willow', sorbus: 'rowan', gleditsia: 'honeylocust', zelkova: 'zelkova', ginkgo: 'ginkgo', prunus: 'cherry',
  cinnamomum: 'camphor', picea: 'spruce', abies: 'fir', larix: 'larch', cupressus: 'cypress', olea: 'olive', citrus: 'citrus', ceratonia: 'carob',
  eucalyptus: 'eucalyptus', corymbia: 'eucalyptus', jacaranda: 'jacaranda', samanea: 'raintree', albizia: 'raintree', delonix: 'gulmohar', mangifera: 'mango',
  azadirachta: 'neem', tamarindus: 'tamarind', ficus: 'fig', terminalia: 'almond', ceiba: 'kapok', acacia: 'acacia', vachellia: 'acacia', adansonia: 'baobab',
  parkinsonia: 'paloverde', prosopis: 'mesquite', cocos: 'coconut', roystonea: 'royalpalm', washingtonia: 'fanpalm', musa: 'banana', carnegiea: 'saguaro',
  robinia: 'honeylocust', carpinus: 'beech', celtis: 'elm', liquidambar: 'maple', magnolia: 'camphor', catalpa: 'linden', sophora: 'neem', styphnolobium: 'neem' };

export function speciesFromTags(t) {
  const g = String(t.genus || t.species || t.taxon || '').toLowerCase().split(/[ :;]/)[0];
  if (g === 'pinus') {
    const sp = String(t.species || '').toLowerCase();
    return /pinea|halepensis/.test(sp) ? 'stonepine' : /thunbergii|densiflora/.test(sp) ? 'jblackpine' : /cembra/.test(sp) ? 'arolla' : 'scotspine';
  }
  if (g === 'phoenix') return /canariensis/.test(String(t.species || '').toLowerCase()) ? 'canarypalm' : 'datepalm';
  if (GENUS[g]) return GENUS[g];
  if (/palm/.test(String(t.species || t.genus || '').toLowerCase())) return 'coconut';
  return null;
}

export function speciesMix(region, C, iso, { urban = false } = {}) {
  const biome = C ? C.biome : 'temperate';
  const wild = { ...(BIOME[biome] || BIOME.temperate) };
  // regional accents in the wild mix
  if (C && C.altitude > 1400 && !['alpine', 'ice', 'tundra', 'rainforest', 'savanna'].includes(biome)) wild.spruce = (wild.spruce || 0) + C.altitude / 500;
  if (['RU', 'FI', 'SE', 'NO', 'EE', 'LV', 'LT', 'BY'].includes(iso) && biome !== 'tundra') wild.birch = (wild.birch || 0) + 2;
  if (['JP', 'KR', 'CN', 'TW'].includes(iso) && ['temperate', 'boreal'].includes(biome)) { wild.jblackpine = (wild.jblackpine || 0) + 1.5; wild.cherry = 1; wild.camphor = 1; }
  if (['AU'].includes(iso) && biome !== 'rainforest') { wild.eucalyptus = (wild.eucalyptus || 0) + 5; delete wild.olive; }
  if (C && C.temp > 21 && C.humid > 0.4 && biome !== 'desert') wild.coconut = (wild.coconut || 0) + 1;
  // warm temperate (humid subtropical: Shanghai, Tokyo, Buenos Aires, the US south-east): evergreen broadleaves, no
  // beech / spruce / birch
  if (C && biome === 'temperate' && C.temp >= 15.5) {
    for (const k of ['beech', 'spruce', 'birch', 'ash']) delete wild[k];
    if (['JP', 'KR', 'CN', 'TW'].includes(iso)) Object.assign(wild, { camphor: 3, zelkova: 1, ginkgo: 1, maple: 1, cherry: 1, jblackpine: 1, oak: 0.5 });
    else if (iso === 'US') Object.assign(wild, { oak: 4, maple: 1, elm: 1, fanpalm: 0.4 });
    else if (['AR', 'UY', 'BR', 'PY', 'ZA'].includes(iso)) Object.assign(wild, { plane: 1, jacaranda: 1, ash: 1, fig: 1, oak: 0.5 });
    else if (iso === 'AU') Object.assign(wild, { eucalyptus: 4, fig: 1 });
    else Object.assign(wild, { holmoak: 2, plane: 1, oak: 1, cypress: 0.5 });
  }
  // the dry American West's uplands (Grand Canyon rim, the Rockies' foothills): ponderosa pine, pinyon, juniper
  if (C && ['us', 'latam', 'ca'].includes(C.country) && C.altitude > 1200 && C.arid > 0.4 && ['boreal', 'alpine', 'steppe', 'temperate', 'desert'].includes(biome) && iso !== 'MX') { for (const k of Object.keys(wild)) delete wild[k]; Object.assign(wild, { ponderosa: 4, juniper: 3, shrub: 1 }); }
  if (['latam', 'us'].includes(C && C.country) && biome === 'desert') { delete wild.datepalm; Object.assign(wild, { saguaro: 1.5, paloverde: 2, mesquite: 2, fanpalm: 1 }); }
  if (['EG', 'LY', 'SA', 'AE', 'OM', 'QA', 'IQ', 'DZ', 'MA', 'TN', 'SD', 'MR', 'NE', 'TD'].includes(iso) && biome === 'desert') { wild.datepalm = 6; wild.olive = 1; }
  let town = null;
  // mountain villages (and the far north) plant what grows there: the wild mix with a few town trees
  if (urban && C && (C.altitude > 1100 || biome === 'alpine' || biome === 'tundra')) {
    const out = { ...wild };
    for (const [k, v] of Object.entries(TOWN[iso] || {})) if (!['plane', 'chestnut', 'honeylocust', 'cherry'].includes(k)) out[k] = (out[k] || 0) + v * 0.2;
    out.rowan = (out.rowan || 0) + 0.5; out.birch = (out.birch || 0) + 0.5;
    return out;
  }
  if (urban) {
    const lat = region.lat, lon = region.lon;
    const sub = SUBREGIONS.find((s) => iso === 'US' && lat >= s.box[0] && lat <= s.box[2] && lon >= s.box[1] && lon <= s.box[3]);
    town = sub ? sub.mix : TOWN[iso] || null;
    // no table: the climate decides the street trees
    if (!town) town = biome === 'rainforest' || (biome === 'savanna' && C.temp > 22) ? { raintree: 2, mango: 2, gulmohar: 1, coconut: 1, fig: 1 }
      : biome === 'desert' ? { datepalm: 3, neem: 1, fanpalm: 1 } : biome === 'mediterranean' ? { plane: 2, olive: 1, stonepine: 1, citrus: 1 }
      : biome === 'boreal' || biome === 'tundra' ? { birch: 3, rowan: 1, spruce: 1 } : { linden: 2, maple: 2, plane: 1, birch: 1 };
  }
  // towns: the street-tree mix, a quarter of the wild one (parks and gardens)
  const out = {};
  if (town) { for (const [k, v] of Object.entries(wild)) out[k] = v * 0.25; for (const [k, v] of Object.entries(town)) out[k] = (out[k] || 0) + v; }
  else Object.assign(out, wild);
  return out;
}

// small crowns (under ~2.4 m radius) become garden / understory plants in some climates
export function smallMix(C, iso) {
  const biome = C ? C.biome : 'temperate';
  if (biome === 'rainforest' || (biome === 'savanna' && C.temp > 22 && C.humid > 0.45)) return { banana: 3, shrub: 1, bougainvillea: 1, bamboo: 0.6 };
  if (biome === 'desert') return ['latam', 'us'].includes(C.country) ? { agave: 2, pricklypear: 2, saguaro: 1, shrub: 1 } : { tamarisk: 2, oleander: 1, shrub: 1 };
  if (biome === 'mediterranean') return { oleander: 2, shrub: 2, bougainvillea: 1, agave: 0.5 };
  if (biome === 'savanna') return { shrub: 2, bougainvillea: 1, agave: 0.5 };
  if (biome === 'tundra' || biome === 'ice') return { dwarfbirch: 1 };
  if (['JP', 'CN', 'KR', 'TW'].includes(iso)) return { shrub: 2, bamboo: 1 };
  return { shrub: 1 };
}
