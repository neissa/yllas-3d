// Run once (or when OSM changes): node tools/fetch-data.mjs
// Writes data/pistes.geojson, data/infra.geojson, data/land.geojson, data/dem/{z}/{x}/{y}.png and data/dem/index.json.
import { mkdir, writeFile } from 'node:fs/promises';
import osmtogeojson from 'osmtogeojson'; // build-time only: assembles OSM multipolygons (forests with holes)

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

// --- buildings, roads, parking and services at the foot of the slopes ---
const IB = '67.535,24.15,67.595,24.29';
const iq = `[out:json][timeout:90];(way[building](${IB});`
  + `way[highway~"^(primary|secondary|tertiary|unclassified|residential|service)$"](${IB});`
  + `nwr[amenity~"^(restaurant|cafe|bar|pub|fast_food|parking|toilets)$"](${IB});`
  + `nwr[shop~"^(ticket|sports|rental|convenience)$"](${IB});nwr[tourism=hotel](${IB});node[highway=bus_stop](${IB}););out tags center geom;`;
const ires = await fetch('https://overpass-api.de/api/interpreter', {
  method: 'POST', headers: UA, body: new URLSearchParams({ data: iq }),
});
if (!ires.ok) throw new Error(`Overpass (infrastructures) ${ires.status}`);
const POI = { restaurant: 'eat', cafe: 'eat', bar: 'eat', pub: 'eat', fast_food: 'eat', toilets: 'wc',
  ticket: 'ticket', sports: 'rent', rental: 'rent', convenience: 'shop', hotel: 'hotel', bus_stop: 'bus' };
// OSM "Mo-Su 10:00-17:00" → "tous les jours 10:00-17:00"; "10:00-15:30" alone also means every day
const DAYS = { Mo: 'lun', Tu: 'mar', We: 'mer', Th: 'jeu', Fr: 'ven', Sa: 'sam', Su: 'dim', PH: 'fériés', off: 'fermé' };
const hoursFr = (h = '') => h.replace(/Mo-Su/g, 'tous les jours').replace(/\b(Mo|Tu|We|Th|Fr|Sa|Su|PH|off)\b/g, (d) => DAYS[d])
  .replace(/^(?=\d)/, 'tous les jours ');
const r6 = (n) => Math.round(n * 1e6) / 1e6;
const infra = [];
for (const e of (await ires.json()).elements) {
  const t = e.tags ?? {};
  const ring = e.geometry?.map((p) => [r6(p.lon), r6(p.lat)]);
  const at = e.center ?? (e.lat ? e : ring && { lon: ring[0][0], lat: ring[0][1] });
  const point = at && { type: 'Point', coordinates: [r6(at.lon), r6(at.lat)] };
  const add = (properties, geometry) => geometry && infra.push({ type: 'Feature', properties, geometry });
  const cat = POI[t.amenity] ?? POI[t.shop] ?? POI[t.tourism] ?? POI[t.highway];
  if (t.highway && !cat) add({ kind: 'road', minor: t.highway === 'service' }, ring && { type: 'LineString', coordinates: ring });
  else if (t.amenity === 'parking') {
    if (ring) add({ kind: 'parking' }, { type: 'Polygon', coordinates: [ring] });
    add({ kind: 'poi', cat: 'parking', name: t.name ?? '' }, point);
  } else {
    if (t.building && ring) add({ kind: 'building' }, { type: 'Polygon', coordinates: [ring] });
    if (cat) add({ kind: 'poi', cat, name: t.name ?? '', hours: hoursFr(t.opening_hours), web: t.website ?? t['contact:website'] ?? '' }, point);
  }
}
await writeFile(new URL('infra.geojson', out), JSON.stringify({ type: 'FeatureCollection', features: infra }));
console.log(`${infra.length} infrastructures`);

// --- wooded areas, so open slopes stand out from the forest ---
const lq = `[out:json][timeout:90];(way[natural~"^(wood|scrub)$"](${BBOX.s},${BBOX.w},${BBOX.n},${BBOX.e});way[landuse=forest](${BBOX.s},${BBOX.w},${BBOX.n},${BBOX.e});`
  + `relation[natural~"^(wood|scrub)$"](${BBOX.s},${BBOX.w},${BBOX.n},${BBOX.e});relation[landuse=forest](${BBOX.s},${BBOX.w},${BBOX.n},${BBOX.e}););out geom;`;
const lres = await fetch('https://overpass-api.de/api/interpreter', {
  method: 'POST', headers: UA, body: new URLSearchParams({ data: lq }),
});
if (!lres.ok) throw new Error(`Overpass (forêts) ${lres.status}`);
const r5 = (c) => (typeof c[0] === 'number' ? [Math.round(c[0] * 1e5) / 1e5, Math.round(c[1] * 1e5) / 1e5] : c.map(r5)); // ~1 m
const land = osmtogeojson(await lres.json()).features
  .filter((f) => /Polygon$/.test(f.geometry.type))
  .map((f) => ({ type: 'Feature', properties: { kind: f.properties.natural === 'scrub' ? 'scrub' : 'wood' },
    geometry: { type: f.geometry.type, coordinates: r5(f.geometry.coordinates) } }));
await writeFile(new URL('land.geojson', out), JSON.stringify({ type: 'FeatureCollection', features: land }));
console.log(`${land.length} zones arborées`);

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
