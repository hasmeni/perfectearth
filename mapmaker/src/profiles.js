// What each place is like: the time of day or weather, its theme and its background sound.
// Tracks are Perfect Dark's own sequence numbers (src/assets/ntsc-final/sequences.json in the engine). They are read
// by PD Earth LAN 0.5 and later; other builds ignore the line and play a track of their own choosing.
export const TRACK = {
  extraction: 2, defense: 4, escape: 6, defection: 9, villa: 12, chicago: 14, g5: 15, investigation: 18, airbase: 23,
  airforceone: 24, pelagic: 28, crashsite: 29, villaX: 39, chicagoX: 40, airbaseX: 52, darkCombat: 58,
  datadyneAction: 62, maianTears: 63, alienConflict: 64,
  ocean: 104, wind: 105, traffic: 106,
};

/**
 * ambient: what daylight is left of each colour; lamp: the street lamps' light (0 = off); lit: share of wall pieces
 * with their windows on; fog: [start, full] in thousandths of the depth range (with the near plane at 15: 990 is 15 m,
 * 997 is 50 m, 998 is 75 m, 999 is 150 m; over 1000 never closes); light: the rooms' [least, most] brightness.
 */
export const TIMES = {
  day: { label: '', ambient: [1, 1, 1], lamp: 0, lit: 0, sky: [120, 178, 240], clouds: [255, 255, 255], fog: [997, 1012], light: [128, 255] },
  dusk: { label: 'Dusk', ambient: [0.86, 0.66, 0.6], lamp: 0.45, lit: 0.3, sky: [224, 140, 92], clouds: [250, 184, 140], fog: [996, 1006], light: [90, 190] },
  night: { label: 'Night', ambient: [0.27, 0.31, 0.46], lamp: 1, lit: 0.42, sky: [12, 17, 36], clouds: [34, 42, 70], fog: [996, 1005], light: [50, 110] },
  fog: { label: 'Fog', ambient: [0.8, 0.83, 0.86], lamp: 0.3, lit: 0.25, sky: [176, 184, 190], clouds: [196, 202, 206], fog: [991, 999], light: [100, 200] },
};

const T = TRACK;
export const PROFILES = {
  amsterdam: { time: 'dusk', music: T.villa, sound: T.wind },
  citadelpar: { time: 'day', music: T.airbase, sound: T.wind },
  compton: { time: 'dusk', music: T.datadyneAction, sound: T.traffic },
  earth: { time: 'day', music: T.darkCombat, sound: T.traffic },
  grandcircu: { time: 'night', music: T.chicago, sound: T.traffic, name: 'Grand Circus Park' },
  jfk: { time: 'night', music: T.airforceone, sound: T.traffic, taxis: true },
  kittyhawk: { time: 'fog', music: T.pelagic, sound: T.ocean },
  london: { time: 'fog', music: T.extraction, sound: T.traffic },
  miamicity: { time: 'night', music: T.g5, sound: T.traffic },
  russianhil: { time: 'fog', music: T.crashsite, sound: T.wind },
  spanishtow: { time: 'day', music: T.maianTears, sound: T.wind },
  stephanspl: { time: 'dusk', music: T.villaX, sound: T.traffic },
  tidewater: { time: 'day', music: T.airbaseX, sound: T.traffic },
  timessquar: { time: 'night', music: T.chicagoX, sound: T.traffic, taxis: true },
  westminste: { time: 'dusk', music: T.investigation, sound: T.traffic },
  yonkersny: { time: 'day', music: T.escape, sound: T.traffic, taxis: true },
  yoyo: { time: 'night', music: T.alienConflict, sound: T.wind },
};

/** The profile for a slug, with its time's numbers; `time` and `music` (a TRACK name or number) override it. */
export function profileFor(slug, { time, music } = {}) {
  const p = { time: 'day', music: T.darkCombat, sound: T.traffic, ...(PROFILES[slug] || {}) };
  if (time) p.time = time;
  if (!TIMES[p.time]) throw new Error(`time is one of ${Object.keys(TIMES).join(', ')}`);
  if (music) p.music = TRACK[music] ?? Number(music);
  if (!(p.music >= 1 && p.music <= 118)) throw new Error(`music is one of ${Object.keys(TRACK).join(', ')}, or 1-118`);
  return { ...TIMES[p.time], ...p };
}
