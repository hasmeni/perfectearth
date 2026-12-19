// Perfect Earth map maker web UI. Talks to tools/server.mjs (same origin, token in every call).
const $ = (id) => document.getElementById(id);
const T = window.PDE_TOKEN;
const MAX_M = 640, MIN_M = 60;
const api = (path, params = {}, opts = {}) => fetch(`/api/${path}?${new URLSearchParams({ ...params, t: T })}`, opts).then((r) => r.json());

// ---------------------------------------------------------------- map
const map = L.map('map', { zoomControl: true }).setView([48.2085, 16.3721], 17);
L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 20, maxNativeZoom: 19, attribution: 'Esri, Maxar, Earthstar Geographics' }).addTo(map);
L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', { maxZoom: 20, maxNativeZoom: 19, opacity: 0.9 }).addTo(map);

let rect = null, drawing = false, start = null;
const sizeOf = (b) => {
  const s = b.getSouth(), n = b.getNorth(), w = b.getWest(), e = b.getEast();
  const lat = ((s + n) / 2) * Math.PI / 180;
  return { w: (e - w) * 111320 * Math.cos(lat), h: (n - s) * 111320 };
};
function showSize() {
  const build = $('build');
  if (!rect) { $('size').textContent = 'No area yet. 150-600 m works best.'; build.disabled = true; return; }
  const { w, h } = sizeOf(rect.getBounds());
  const big = Math.max(w, h);
  const ok = big <= MAX_M && Math.min(w, h) >= MIN_M;
  $('size').className = ok ? 'good' : 'bad';
  $('size').textContent = `${w.toFixed(0)} x ${h.toFixed(0)} m` + (big > MAX_M ? ` (too big: the game's collision reaches ${MAX_M} m)` : !ok ? ' (too small)' : '');
  rect.setStyle({ color: ok ? '#ff4d4d' : '#ffb300' });
  build.disabled = !ok;
}
$('draw').onclick = () => {
  drawing = !drawing;
  $('draw').classList.toggle('active', drawing);
  document.body.classList.toggle('drawing', drawing);
  drawing ? map.dragging.disable() : map.dragging.enable();
};
map.on('mousedown', (ev) => {
  if (!drawing) return;
  start = ev.latlng;
  if (rect) rect.remove();
  rect = L.rectangle([start, start], { color: '#ff4d4d', weight: 2, fillOpacity: 0.12 }).addTo(map);
});
map.on('mousemove', (ev) => { if (drawing && start) { rect.setBounds([start, ev.latlng]); showSize(); } });
map.on('mouseup', () => {
  if (!drawing || !start) return;
  start = null; drawing = false;
  $('draw').classList.remove('active'); document.body.classList.remove('drawing'); map.dragging.enable();
  showSize();
});

// ---------------------------------------------------------------- search (Nominatim, from the browser)
$('search').onsubmit = async (ev) => {
  ev.preventDefault();
  const q = $('q').value.trim(); if (!q) return;
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`).then((x) => x.json());
    if (!r.length) { $('q').value = ''; $('q').placeholder = 'Nothing found'; return; }
    map.setView([Number(r[0].lat), Number(r[0].lon)], 17);
    if (!$('name').value) $('name').value = r[0].display_name.split(',')[0].slice(0, 30);
  } catch { $('q').placeholder = 'Search failed (offline?)'; }
};

// ---------------------------------------------------------------- build
const log = (line) => { const el = $('log'); el.textContent += line + '\n'; el.scrollTop = el.scrollHeight; };
$('build').onclick = () => {
  if (!rect) return;
  const b = rect.getBounds();
  const bbox = [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()].map((v) => v.toFixed(6)).join(',');
  const name = ($('name').value.trim() || 'Earth').slice(0, 30);
  $('log').textContent = '';
  $('build').disabled = true;
  const seen = new Map();
  const es = new EventSource(`/api/build?${new URLSearchParams({ bbox, name, time: $('time').value, music: $('music').value, t: T })}`);
  es.addEventListener('progress', (e) => {
    const p = JSON.parse(e.data);
    const q = Math.floor(p.fraction * 4);
    if (p.step !== 'level' && seen.get(p.step) === q && p.fraction < 1) return; // a line per quarter of each step
    seen.set(p.step, q);
    log(p.step === 'level' ? p.message : `[${p.step}] ${Math.round(p.fraction * 100)}% ${p.message}`);
  });
  es.addEventListener('done', (e) => {
    const d = JSON.parse(e.data);
    log(`done: ${d.display}, ${d.stats.rooms} rooms, ${d.stats.buildings} buildings, ${d.kb} KB`);
    es.close(); showSize(); refresh();
  });
  es.addEventListener('fail', (e) => { log('error: ' + JSON.parse(e.data).error); es.close(); showSize(); });
  es.onerror = () => { if (es.readyState === EventSource.CLOSED) return; log('connection lost'); es.close(); showSize(); };
};

// ---------------------------------------------------------------- levels and play
async function refresh() {
  const st = await api('status');
  for (const [id, list] of [['time', st.times], ['music', st.tracks]]) if ($(id).options.length === 1) for (const v of list) $(id).add(new Option(v.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()), v));
  const ul = $('levels'); ul.innerHTML = '';
  for (const l of st.levels) {
    const li = document.createElement('li');
    const span = document.createElement('span'); span.textContent = l.display; span.title = l.modName;
    const zip = document.createElement('a'); zip.textContent = 'Save zip'; zip.title = 'A zip for "Add maps" in Perfect Earth';
    zip.href = `/api/zip?${new URLSearchParams({ mod: l.modName, t: T })}`; zip.download = `${l.modName}.zip`;
    li.append(span, zip); ul.append(li);
  }
  $('game').textContent = st.levels.length ? `Saved in ${st.mapsDir}` : 'No maps yet.';
}
refresh();
