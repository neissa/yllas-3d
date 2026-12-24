// Run once (or when OSM changes): node tools/fetch-data.mjs
// Writes data/pistes.geojson, data/dem/{z}/{x}/{y}.png and data/dem/index.json.
import { mkdir, writeFile } from 'node:fs/promises';

const BBOX = { s: 67.52, w: 24.12, n: 67.61, e: 24.33 };
const ZOOMS = [10, 11, 12, 13];
const UA = { 'User-Agent': 'yllas-3d-fetch/1.0' };
const out = new URL('../data/', import.meta.url);

// --- pistes + lifts from OpenStreetMap ---
const q = `[out:json][timeout:60];(way["piste:type"="downhill"](${BBOX.s},${BBOX.w},${BBOX.n},${BBOX.e});way["aerialway"](${BBOX.s},${BBOX.w},${BBOX.n},${BBOX.e}););out tags geom;`;
const res = await fetch('https://overpass-api.de/api/interpreter', {
  method: 'POST', headers: UA, body: new URLSearchParams({ data: q }),
});
if (!res.ok) throw new Error(`Overpass ${res.status}`);
const features = (await res.json()).elements.map((e) => {
  const ring = e.geometry.map((p) => [p.lon, p.lat]);
  const closed = ring.length > 3 && ring[0].join() === ring.at(-1).join();
  const t = e.tags;
  return {
    type: 'Feature',
    id: e.id,
    properties: {
      id: e.id,
      kind: t.aerialway ? 'lift' : 'piste',
      name: t.name || t['piste:name'] || '',
      ref: t.ref || t['piste:ref'] || '',
      difficulty: t['piste:difficulty'] || '',
      lift: t.aerialway || '',
    },
    geometry: closed && !t.aerialway
      ? { type: 'Polygon', coordinates: [ring] }
      : { type: 'LineString', coordinates: ring },
  };
});
await writeFile(new URL('pistes.geojson', out), JSON.stringify({ type: 'FeatureCollection', features }));
console.log(`${features.length} pistes/remontées`);

// --- elevation tiles (terrarium PNG) ---
const tx = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
const ty = (lat, z) => {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * 2 ** z);
};
const tiles = [];
for (const z of ZOOMS)
  for (let x = tx(BBOX.w, z); x <= tx(BBOX.e, z); x++)
    for (let y = ty(BBOX.n, z); y <= ty(BBOX.s, z); y++) tiles.push(`${z}/${x}/${y}`);

for (const t of tiles) {
  const r = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${t}.png`, { headers: UA });
  if (!r.ok) throw new Error(`tuile ${t}: ${r.status}`);
  const f = new URL(`dem/${t}.png`, out);
  await mkdir(new URL('.', f), { recursive: true });
  await writeFile(f, Buffer.from(await r.arrayBuffer()));
}
await writeFile(new URL('dem/index.json', out), JSON.stringify(tiles));
console.log(`${tiles.length} tuiles de relief`);
