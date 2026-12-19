// Reader for bg_*_tilesZ (inflated). Layout from tools/assetmgr/mktiles + src/game/tilesreset.c.
export function parseTiles(d) {
  const nrooms = d.readUInt32BE(0);
  const offs = []; for (let i = 0; i <= nrooms; i++) offs.push(d.readUInt32BE(4 + 4 * i));
  const rooms = [];
  for (let r = 0; r < nrooms; r++) {
    const tiles = []; let o = offs[r];
    while (o < offs[r + 1]) {
      const type = d[o], n = d[o + 1], flags = d.readUInt16BE(o + 2);
      if (type === 0) {
        const verts = []; for (let k = 0; k < n; k++) verts.push([d.readInt16BE(o + 14 + 6 * k), d.readInt16BE(o + 16 + 6 * k), d.readInt16BE(o + 18 + 6 * k)]);
        tiles.push({ type, n, flags, floortype: d.readUInt16BE(o + 4), bbox: [...d.subarray(o + 6, o + 12)], floorcol: d.readUInt16BE(o + 12), verts });
        o += 14 + 6 * n;
      } else if (type === 2) { tiles.push({ type, flags }); o += 12 + 64; }
      else if (type === 3) { tiles.push({ type, flags }); o += 24; }
      else { tiles.push({ type, flags, bad: true }); break; }
    }
    rooms.push(tiles);
  }
  return { nrooms, offs, rooms };
}
