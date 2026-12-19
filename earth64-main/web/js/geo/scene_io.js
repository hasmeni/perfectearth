// SCENE <-> files (scene.json + heights.bin + ground.png). Pure: no fs here; platform_node.js
// does the disk part (saveScene / loadScene). heights.bin = Float32 little-endian, (gw+1)*(gh+1),
// row-major from the north-west corner. ground.png = RGBA, north up, covering exactly the bbox.
// horizon.bin (optional): the world around the area for the sky (geo/horizon.js), its meta in scene.json.
import { horizonToFiles, horizonFromFiles } from './horizon.js';

export function sceneToFiles(scene) {
  const { heights, image, ...groundRest } = scene.ground;
  const { horizon, ...sceneRest } = scene;
  const hz = horizon ? horizonToFiles(horizon) : null;
  const json = {
    ...sceneRest,
    ...(hz ? { horizon: hz.json } : {}),
    ground: { ...groundRest, heightsFile: 'heights.bin', imageFile: 'ground.png', imageWidth: image.width, imageHeight: image.height },
  };
  const n = heights.length;
  const buf = new Uint8Array(n * 4);
  const dv = new DataView(buf.buffer);
  for (let i = 0; i < n; i++) dv.setFloat32(i * 4, heights[i], true);
  const { bbox, meta, metersPerUnit, sizeMeters, ...rest } = json;
  return { json: { ...roundDeep(rest), metersPerUnit, sizeMeters, bbox, meta }, heights: buf, horizon: hz ? hz.bytes : null };
}

export function sceneFromFiles(json, heightsBytes, image, horizonBytes = null) {
  const dv = new DataView(heightsBytes.buffer, heightsBytes.byteOffset, heightsBytes.byteLength);
  const n = heightsBytes.byteLength >> 2;
  const heights = new Float32Array(n);
  for (let i = 0; i < n; i++) heights[i] = dv.getFloat32(i * 4, true);
  const { heightsFile, imageFile, imageWidth, imageHeight, ...g } = json.ground;
  if (heights.length !== (g.gw + 1) * (g.gh + 1)) throw new Error('heights.bin size does not match gw/gh');
  const { horizon, ...rest } = json;
  let hz;
  if (horizon && horizonBytes) { try { hz = horizonFromFiles(horizon, horizonBytes); } catch { hz = undefined; } }
  return { ...rest, ...(hz ? { horizon: hz } : {}), ground: { ...g, heights, image } };
}

/** Round metric values to 0.1 mm in JSON to keep files small (bbox, scale and size are kept exact). */
function roundDeep(v) {
  if (typeof v === 'number') return Number.isInteger(v) ? v : Math.round(v * 10000) / 10000;
  if (Array.isArray(v)) return v.map(roundDeep);
  if (v && typeof v === 'object') { const o = {}; for (const k in v) if (v[k] !== undefined) o[k] = roundDeep(v[k]); return o; }
  return v;
}
