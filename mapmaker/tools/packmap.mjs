#!/usr/bin/env node
// Pack built maps into one zip for "Add maps" in PD Earth LAN 0.5 and later.
//   node tools/packmap.mjs london miamicity [--from <mods dir>] [--out file.zip]      or: --all
// A map is named by its folder, with or without the pdearth5_ in front.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { listLevels, MODS_DIR, MOD_PREFIX, ROOT } from '../src/pipeline.js';
import { zipMaps } from '../src/mapzip.js';

const names = [], opt = {}, args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) { if (args[i] === '--all') opt.all = true; else if (args[i].startsWith('--')) opt[args[i].slice(2)] = args[++i]; else names.push(args[i]); }
const from = opt.from ? resolve(opt.from) : MODS_DIR;
const maps = opt.all ? listLevels(from).map((l) => l.modName).sort() : names.map((n) => (existsSync(join(from, n)) ? n : MOD_PREFIX + n));
if (!maps.length) { console.error('usage: node tools/packmap.mjs MAP [MAP ...] [--from MODSDIR] [--out FILE.zip]   |   --all'); process.exit(2); }
const out = resolve(opt.out || join(ROOT, 'out', 'share', `${maps.length === 1 ? maps[0] : `pdearth_${maps.length}_maps`}.zip`));
try {
  const zip = zipMaps(from, maps);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, zip);
  console.log(`${out}: ${maps.length} map(s), ${(zip.length / 1048576).toFixed(1)} MB`);
} catch (e) { console.error(String(e.message || e)); process.exit(1); }
