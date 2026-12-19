#!/usr/bin/env node
// Local web UI: draw a rectangle on a map, build it into a Perfect Earth map, save it as a zip.
// This edition starts no game (that needs the PD Earth test game): it only makes and zips maps.
//   node tools/server.mjs [--port 8066]      then open http://127.0.0.1:8066
// Listens on 127.0.0.1 only. Every API call needs the token embedded in the page, and the Host header must be
// this server's, so another web page cannot make it build or start anything.
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join, normalize, extname, sep } from 'node:path';
import { ROOT, fetchScene, buildMod, listLevels, checkBbox, MODS_DIR } from '../src/pipeline.js';
import { zipMaps } from '../src/mapzip.js';
import { TIMES, TRACK } from '../src/profiles.js';

const PORT = Number(process.argv[process.argv.indexOf('--port') + 1]) || 8067; // (the developer's copy uses 8066)
const TOKEN = randomBytes(16).toString('hex');
const WEB = join(ROOT, 'web');
const VENDOR = join(ROOT, '..', 'earth64-main', 'web', 'vendor');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };
const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);

let busy = false;

async function serveFile(res, base, rel) {
  const p = normalize(join(base, rel));
  if (!p.startsWith(base + sep) && p !== base) { res.writeHead(403).end(); return; }
  try {
    let body = await readFile(p);
    if (rel === 'index.html') body = Buffer.from(body.toString().replace('__TOKEN__', TOKEN));
    res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
  } catch { res.writeHead(404).end('not found'); }
}

const json = (res, code, obj) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(obj));

const server = http.createServer(async (req, res) => {
  if (!HOSTS.has(req.headers.host)) { res.writeHead(421).end(); return; }
  const url = new URL(req.url, `http://${req.headers.host}`);
  const path = url.pathname;
  if (!path.startsWith('/api/')) {
    if (path === '/' || path === '/index.html') return serveFile(res, WEB, 'index.html');
    if (path.startsWith('/vendor/')) return serveFile(res, VENDOR, path.slice(8));
    return serveFile(res, WEB, path.slice(1));
  }
  if (url.searchParams.get('t') !== TOKEN && req.headers['x-token'] !== TOKEN) { json(res, 403, { error: 'bad token' }); return; }

  if (path === '/api/status') return json(res, 200, { busy, mapsDir: MODS_DIR, levels: listLevels(), times: Object.keys(TIMES), tracks: Object.keys(TRACK).filter((k) => TRACK[k] < 100) });

  if (path === '/api/zip') { // one map as a zip, for the app's "Add maps"
    const mod = url.searchParams.get('mod') || '';
    if (!listLevels().some((l) => l.modName === mod)) return json(res, 400, { error: 'unknown level' });
    try { const z = zipMaps(MODS_DIR, [mod]); res.writeHead(200, { 'content-type': 'application/zip', 'content-disposition': `attachment; filename="${mod}.zip"`, 'cache-control': 'no-store' }).end(z); }
    catch (e) { json(res, 500, { error: String(e.message || e) }); }
    return;
  }

  if (path === '/api/build') {
    // Server-sent events: progress lines, then a final 'done' or 'error' event.
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
    const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    if (busy) { send('fail', { error: 'a build is already running' }); return res.end(); }
    busy = true;
    try {
      const bbox = (url.searchParams.get('bbox') || '').split(',').map(Number);
      const name = (url.searchParams.get('name') || 'Earth').slice(0, 30);
      const time = url.searchParams.get('time') || undefined, music = url.searchParams.get('music') || undefined;
      const { spanM } = checkBbox(bbox);
      send('progress', { step: 'start', fraction: 0, message: `${name}: ${spanM.toFixed(0)} m across` });
      const scene = await fetchScene({ bbox, name, onProgress: (p) => send('progress', { step: p.step, fraction: p.fraction, message: p.message || '' }) });
      send('progress', { step: 'level', fraction: 0, message: 'building rooms, collision, textures' });
      const r = buildMod({ scene, name, time, music, log: (m) => send('progress', { step: 'level', fraction: 0.5, message: m }) });
      send('done', { modName: r.modName, display: r.display, stats: r.stats, kb: Math.round(r.bytes / 1024) });
    } catch (e) {
      send('fail', { error: String(e.message || e) });
    } finally { busy = false; res.end(); }
    return;
  }

  json(res, 404, { error: 'no such call' });
});

server.listen(PORT, '127.0.0.1', () => console.log(`Perfect Earth map maker: http://127.0.0.1:${PORT}  (close this window to stop it)`));
