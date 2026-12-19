// Building colours sampled from the orthophoto: roof = robust mean inside the footprint,
// wall = a darker, desaturated plausible facade tone derived from it (unless OSM tags a colour).

import { bounds, pointInPolygon, distToRing } from './polygon.js';

const FACADE = [206, 196, 180];

function sampleFootprint(image, frame, outline, holes, maxSamples = 600) {
  const bb = bounds(outline);
  const pxPerM = image.width / frame.width;
  const wPx = (bb.x1 - bb.x0) * pxPerM, hPx = (bb.z1 - bb.z0) * pxPerM;
  const stride = Math.max(1, Math.sqrt((wPx * hPx) / maxSamples));
  const inset = Math.min(0.8, Math.sqrt(Math.max(1, (bb.x1 - bb.x0) * (bb.z1 - bb.z0))) * 0.08);
  const out = [];
  for (let py = bb.z0 * pxPerM; py <= bb.z1 * pxPerM; py += stride) {
    for (let px = bb.x0 * pxPerM; px <= bb.x1 * pxPerM; px += stride) {
      const x = px / pxPerM, z = py / pxPerM;
      if (!pointInPolygon(x, z, outline, holes) || distToRing(x, z, outline) < inset) continue;
      const i = Math.floor((x / frame.width + 0.5) * image.width), j = Math.floor((z / frame.height + 0.5) * image.height);
      if (i < 0 || j < 0 || i >= image.width || j >= image.height) continue;
      const o = (j * image.width + i) * 4;
      out.push([image.data[o], image.data[o + 1], image.data[o + 2]]);
    }
  }
  return out;
}

/** Mean of the middle 60 % by luminance (ignores shadows, glare, cars on parking decks). */
export function robustMean(samples) {
  if (!samples.length) return null;
  const s = samples.slice().sort((a, b) => (a[0] * 3 + a[1] * 6 + a[2]) - (b[0] * 3 + b[1] * 6 + b[2]));
  const lo = Math.floor(s.length * 0.2), hi = Math.max(lo + 1, Math.ceil(s.length * 0.8));
  const m = [0, 0, 0];
  for (let i = lo; i < hi; i++) for (let c = 0; c < 3; c++) m[c] += s[i][c];
  return m.map((v) => Math.round(v / (hi - lo)));
}

export function deriveWall(roof) {
  const y = 0.3 * roof[0] + 0.59 * roof[1] + 0.11 * roof[2];
  return roof.map((v, c) => {
    const desat = y + (v - y) * 0.55;
    return Math.max(25, Math.min(235, Math.round((desat * 0.5 + FACADE[c] * 0.5) * 0.86)));
  });
}

export function colourBuildings(scene, frame) {
  const img = scene.ground.image;
  for (const b of scene.buildings) {
    let roof = b.tagRoofColor || robustMean(sampleFootprint(img, frame, b.outline, b.holes));
    if (!roof) {
      const c = b.outline.reduce((a, p) => [a[0] + p[0] / b.outline.length, a[1] + p[1] / b.outline.length], [0, 0]);
      const i = Math.max(0, Math.min(img.width - 1, Math.floor((c[0] / frame.width + 0.5) * img.width)));
      const j = Math.max(0, Math.min(img.height - 1, Math.floor((c[1] / frame.height + 0.5) * img.height)));
      const o = (j * img.width + i) * 4;
      roof = [img.data[o], img.data[o + 1], img.data[o + 2]];
    }
    b.roofColor = roof;
    b.wallColor = b.tagWallColor || deriveWall(roof);
    delete b.tagRoofColor; delete b.tagWallColor;
  }
}
