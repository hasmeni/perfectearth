// The whole path from a lat/lon box to a mod folder, shared by tools/build.mjs and tools/server.mjs.
import { existsSync, rmSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadScene, saveScene, nodePlatform } from '../../earth64-main/web/js/platform_node.js';
import { buildScene } from '../../earth64-main/web/js/geo/scene.js';
import { sceneToLevel } from './scene2pd.js';
import { writeArenaMod } from './arena.js';
import { profileFor } from './profiles.js';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
// The game this copy starts is a test folder of its own (tools/testgame.mjs makes it), never the installed one
export const GAME_DIR = process.env.PDE_GAME ? resolve(process.env.PDE_GAME) : resolve(ROOT, 'testgame');
// Perfect Earth's map maker: its own maps folder beside it (PDE_MAPS overrides)
export const MODS_DIR = process.env.PDE_MAPS ? resolve(process.env.PDE_MAPS) : resolve(ROOT, '..', 'maps');
export const SCENES_DIR = join(ROOT, 'out', 'scenes');
export const MOD_PREFIX = 'pdearth5_';
export const MAX_SPAN_M = 640; // tiles store 16-bit world coordinates: +-327 m around the centre

export const slugOf = (display) => display.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '').slice(0, 10) || 'earth';

/** Two characters that tell apart maps whose names start alike: their level files must not share a name. */
const shortHash = (s) => { let h = 7; for (const c of s) h = (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0; return (h % 1296).toString(36).padStart(2, '0'); };

/** Validate a bbox; returns { s, w, n, e, spanM } or throws. */
export function checkBbox([s, w, n, e]) {
  if (![s, w, n, e].every(Number.isFinite) || s >= n || w >= e || s < -85 || n > 85 || w < -180 || e > 180) throw new Error('bad bbox');
  const spanM = Math.max((n - s) * 111320, (e - w) * 111320 * Math.cos(((s + n) / 2) * Math.PI / 180));
  if (spanM > MAX_SPAN_M) throw new Error(`area is ${spanM.toFixed(0)} m across; keep it under ${MAX_SPAN_M} m`);
  if (spanM < 60) throw new Error('area is too small (under 60 m)');
  return { s, w, n, e, spanM };
}

/** Fetch an area into a scene (cached on disk). onProgress({ step, fraction, message }). */
export async function fetchScene({ bbox, name, onProgress = () => {} }) {
  const { s, w, n, e } = checkBbox(bbox);
  const scene = await buildScene({ bbox: { south: s, west: w, north: n, east: e }, name, platform: nodePlatform({}),
    options: { scale: 'real', targetPixels: 2048, gridMax: 128, source: 'google', cars: false, colorCorrect: true } }, onProgress);
  await saveScene(scene, join(SCENES_DIR, slugOf(name)));
  return scene;
}

export const loadSavedScene = (dir) => loadScene(dir);

/** Scene -> mod folder under outDir. Returns { modName, modRoot, display, stats, bytes, files }. */
export function buildMod({ scene, name, outDir = MODS_DIR, log = console.log, time, music }) {
  const plain = String(name).replace(/["\r\n]/g, '').slice(0, 30) || 'Earth';
  const slug = slugOf(plain), profile = profileFor(slug, { time, music });
  const display = `${profile.name || plain} ${profile.label}`.trim().slice(0, 30);
  log(`${display}: ${profile.time}, track ${profile.music}, sound ${profile.sound}`);
  const { level, textures, stats } = sceneToLevel(scene, { log, profile });
  const modName = MOD_PREFIX + slug;
  const modRoot = join(outDir, modName);
  if (existsSync(modRoot)) rmSync(modRoot, { recursive: true, force: true }); // only ever our own generated folder
  const files = writeArenaMod({ outDir, modName, name: `f${slug.slice(0, 4)}${shortHash(slug)}`, displayName: display, level, textures });
  return { modName, modRoot, display, stats, files: files.length, bytes: files.reduce((a, [, n]) => a + n, 0) };
}

/** Generated arenas in the mods folder: [{ modName, display, built }]. */
export function listLevels(outDir = MODS_DIR) {
  if (!existsSync(outDir)) return [];
  return readdirSync(outDir).filter((d) => d.startsWith(MOD_PREFIX)).map((d) => {
    const cfgPath = join(outDir, d, 'modconfig.txt');
    let display = d;
    try { display = /map "([^"]+)"/.exec(readFileSync(cfgPath, 'utf8'))?.[1] || d; } catch { /* not ours */ }
    let built = 0; try { built = statSync(cfgPath).mtimeMs; } catch { /* ignore */ }
    return { modName: d, display, built };
  }).sort((a, b) => b.built - a.built);
}
