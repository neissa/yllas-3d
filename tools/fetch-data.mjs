// Run once (or when OSM changes): node tools/fetch-data.mjs
// Writes data/pistes.geojson, data/infra.geojson, data/land.geojson, data/trees.json, data/dem/{z}/{x}/{y}.png and data/dem/index.json.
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
// --- geometry helpers (flat-earth metres, fine at this scale) ---
const KX = 111320 * Math.cos((67.565 * Math.PI) / 180), KY = 110540;
function distToSegment(p, a, b) {
  const ax = (a[0] - p[0]) * KX, ay = (a[1] - p[1]) * KY, bx = (b[0] - p[0]) * KX, by = (b[1] - p[1]) * KY;
  const len2 = (bx - ax) ** 2 + (by - ay) ** 2;
  const t = len2 ? Math.max(0, Math.min(1, -(ax * (bx - ax) + ay * (by - ay)) / len2)) : 0;
  return Math.hypot(ax + t * (bx - ax), ay + t * (by - ay));
}
const distToLine = (p, line) => line.reduce((m, c, i) => (i ? Math.min(m, distToSegment(p, line[i - 1], c)) : m), Infinity);
function inRing(p, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const inPolygon = (p, rings) => inRing(p, rings[0]) && !rings.slice(1).some((hole) => inRing(p, hole));

// --- name the unnamed tracks after the named piste they belong to ---
// OSM draws many pistes twice (a named centre line plus an unnamed area) or in unnamed bits.
// An area takes the named line running through it; a line takes a named piste it follows within 30 m.
const pisteLines = features.filter((f) => f.properties.kind === 'piste' && f.properties.name && f.geometry.type === 'LineString');
let guessed = 0;
for (const f of features) {
  const p = f.properties;
  if (p.kind !== 'piste' || p.name) continue;
  let best, bestScore = 0;
  for (const n of pisteLines) {
    const score = f.geometry.type === 'Polygon'
      ? n.geometry.coordinates.filter((c) => inRing(c, f.geometry.coordinates[0])).length
      : f.geometry.coordinates.filter((c) => distToLine(c, n.geometry.coordinates) < 30).length / f.geometry.coordinates.length;
    if (score > bestScore) [best, bestScore] = [n, score];
  }
  if (best && (f.geometry.type === 'Polygon' ? bestScore >= 2 : bestScore >= 0.8)) {
    Object.assign(p, { name: best.properties.name, ref: best.properties.ref, guess: true });
    if (!p.difficulty) p.difficulty = best.properties.difficulty;
    guessed++;
  }
}
console.log(`${guessed} tracés sans nom rattachés à une piste nommée`);
await writeFile(new URL('pistes.geojson', out), JSON.stringify({ type: 'FeatureCollection', features }));
console.log(`${features.length} pistes/remontées`);

// --- buildings, roads, parking and services at the foot of the slopes ---
const IB = '67.535,24.15,67.595,24.29';
const iq = `[out:json][timeout:90];(way[building](${IB});`
  + `way[highway~"^(primary|secondary|tertiary|unclassified|residential|service)$"](${IB});`
  + `nwr[amenity~"^(restaurant|cafe|bar|pub|fast_food|parking|toilets)$"](${IB});`
  + `nwr[shop~"^(ticket|sports|rental|convenience)$"](${IB});nwr[tourism=hotel](${IB});node[highway=bus_stop](${IB});`
  + `nwr[man_made~"^(mast|tower|communications_tower)$"]["tower:type"!="observation"](67.48,23.95,67.68,24.55););out tags center geom;`;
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
  if (t.man_made && !t.building) { add({ kind: 'mast', tower: t.man_made !== 'mast' }, point); continue; } // telecom masts: where the mobile signal comes from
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

// --- trees: scattered in the forest along the pistes (not the whole forest: too many to draw) ---
const lines = features.map((f) => (f.geometry.type === 'Polygon' ? f.geometry.coordinates[0] : f.geometry.coordinates));
const pisteAreas = features.filter((f) => f.geometry.type === 'Polygon').map((f) => f.geometry.coordinates);
const woods = land.filter((f) => f.properties.kind === 'wood')
  .flatMap((f) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates))
  .map((rings) => ({ rings, box: rings[0].reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [180, 90, -180, -90]) }));
const all = lines.flat();
const [x0, y0, x1, y1] = [Math.min(...all.map((c) => c[0])), Math.min(...all.map((c) => c[1])), Math.max(...all.map((c) => c[0])), Math.max(...all.map((c) => c[1]))];
let seed = 20261224; // fixed seed: the same forest on every run
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const STEP = 20, NEAR = 12, FAR = 200; // metres: grid spacing, clear strip beside a piste, depth of the planted band
const trees = [];
for (let y = y0 - FAR / KY; y < y1 + FAR / KY; y += STEP / KY)
  for (let x = x0 - FAR / KX; x < x1 + FAR / KX; x += STEP / KX) {
    const p = [x + ((rnd() - 0.5) * STEP) / KX, y + ((rnd() - 0.5) * STEP) / KY];
    let d = Infinity;
    for (const l of lines) { d = Math.min(d, distToLine(p, l)); if (d < NEAR) break; }
    if (d < NEAR || d > FAR || pisteAreas.some((a) => inPolygon(p, a))) continue;
    if (!woods.some((w) => p[0] >= w.box[0] && p[0] <= w.box[2] && p[1] >= w.box[1] && p[1] <= w.box[3] && inPolygon(p, w.rings))) continue;
    trees.push(Math.round(p[0] * 1e5) / 1e5, Math.round(p[1] * 1e5) / 1e5);
  }
await writeFile(new URL('trees.json', out), JSON.stringify(trees)); // flat [lon, lat, lon, lat, …]
console.log(`${trees.length / 2} arbres`);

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
