// node tools/fetch-status.mjs → data/status.json
// Source: the data scripts behind the official slope map (panoraama.com), unofficial use.
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const BASE = 'https://www.panoraama.com/yllas/huolto/';
// order matters: the *_tarkistettu files override today's opening hours
const FILES = (p) => [`${p}_scripti`, `${p}_hi_paivan_tarkistettu`, `${p}_ri_paivan_tarkistettu`];

// "var iy_1_nimi='Foo';" or " iy_1_extra1='10:00';" → Map. Lines starting with "if" are ignored.
export function parseVars(text, vars = new Map()) {
  for (const m of text.matchAll(/^\s*(?:var\s+)?(\w+)\s*=\s*'([^']*)';/gm)) vars.set(m[1], m[2].trim());
  return vars;
}

const inArea = (lat, lon) => lat > 67.4 && lat < 67.7 && lon > 24 && lon < 24.5; // source has typos
function entry(vars, key, coordField) {
  const from = vars.get(`${key}_extra1`) ?? '';
  const [lat, lon] = (vars.get(`${key}_${coordField}`) ?? '').split(',').map(Number);
  return {
    ref: vars.get(key),
    name: vars.get(`${key}_nimi`) ?? '',
    // same rule as the source: no opening hour (or an "x") means closed today
    open: vars.get(`${key}_avoinna`) === 'Avoinna' && from !== '' && !from.includes('x'),
    from,
    to: vars.get(`${key}_extra2`) ?? '',
    ...(inArea(lat, lon) ? { lat, lon } : {}),
  };
}

// prefix: 'iy' (Iso-Ylläs / Ylläsjärvi side) or 'ys' (Ylläs-Ski / Äkäslompolo side)
export function readSide(vars, prefix) {
  const pistes = [], lifts = [];
  for (let n = 1; vars.has(`${prefix}_${n}`); n++)
    if (vars.get(`${prefix}_${n}`)) pistes.push(entry(vars, `${prefix}_${n}`, 'extra5'));
  for (let n = 1; vars.has(`${prefix}_${n}_hi`); n++)
    if (vars.get(`${prefix}_${n}_hi_nimi`)) lifts.push(entry(vars, `${prefix}_${n}_hi`, 'extra3'));
  return { pistes, lifts };
}

// metres from point p to segment a-b, all [lon, lat]; flat-earth is fine at this scale
function distToSegment(p, a, b) {
  const kx = 111320 * Math.cos((p[1] * Math.PI) / 180), ky = 110540;
  const [px, py] = [0, 0];
  const [ax, ay] = [(a[0] - p[0]) * kx, (a[1] - p[1]) * ky];
  const [bx, by] = [(b[0] - p[0]) * kx, (b[1] - p[1]) * ky];
  const len2 = (bx - ax) ** 2 + (by - ay) ** 2;
  const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / len2)) : 0;
  return Math.hypot(ax + t * (bx - ax), ay + t * (by - ay));
}

const LIFT_MAX_M = 100;
// "Ylläs 1 ja 2" → ["ylläs 1", "ylläs 2"]; "Kids South/ Taikamatto" → both; "(…)" dropped
function liftNames(name) {
  const n = name.toLowerCase().replace(/\(.*?\)/g, '').trim();
  const pair = n.match(/^(.*\D)(\d+) ja (\d+)$/);
  return pair ? [pair[1] + pair[2], pair[1] + pair[3]] : n.split('/').map((s) => s.trim());
}
function liftDistance(l, c) {
  if (l.lat === undefined) return Infinity;
  let best = Infinity;
  for (let i = 1; i < c.length; i++) best = Math.min(best, distToSegment([l.lon, l.lat], c[i - 1], c[i]));
  return best;
}

export function match(features, { pistes, lifts }) {
  const items = {};
  const byRef = new Map();
  // shortcut: first entry per number wins, because the summer bike-park list reuses
  // numbers further down; upgrade if the source ever separates the two lists.
  for (const p of pistes) if (!byRef.has(p.ref)) byRef.set(p.ref, p);
  for (const f of features) {
    const { id, kind, ref, name = '' } = f.properties;
    let hits = [];
    if (kind === 'piste') {
      // OSM "31" covers the source's "31a" and "31b"
      hits = ref.split(/[,;]\s*/).flatMap((r) =>
        [r.trim(), `${r.trim()}a`, `${r.trim()}b`].map((k) => byRef.get(k)).filter(Boolean));
    } else {
      // same name first (two lifts are called "Perhe": nearest wins), else nearest within 100 m
      const c = f.geometry.coordinates;
      const named = lifts.filter((l) => liftNames(l.name).includes(name.toLowerCase()));
      const pool = (named.length ? named : lifts).map((l) => [liftDistance(l, c), l]).sort((a, b) => a[0] - b[0]);
      if (pool.length && (named.length || pool[0][0] < LIFT_MAX_M)) hits = [pool[0][1]];
    }
    if (!hits.length) continue;
    const h = hits.find((x) => x.open) ?? hits[0];
    items[id] = { open: hits.some((x) => x.open), ref: h.ref, name: h.name, from: h.from, to: h.to };
  }
  return items;
}

async function main() {
  const { features } = JSON.parse(await readFile(new URL('../data/pistes.geojson', import.meta.url), 'utf8'));
  const all = { pistes: [], lifts: [] };
  const updated = {};
  let snowCm = null;
  for (const side of ['isoyllas', 'yllasski']) {
    const vars = new Map();
    for (const f of FILES(side)) {
      const r = await fetch(`${BASE}${f}.php`, { headers: { 'User-Agent': 'yllas-3d-fetch/1.0' } });
      if (!r.ok) throw new Error(`${f}: ${r.status}`);
      parseVars(await r.text(), vars);
    }
    const s = readSide(vars, side === 'isoyllas' ? 'iy' : 'ys');
    // never overwrite a good status.json with an empty one if the source changes shape
    if (!s.pistes.length || !s.lifts.length) throw new Error(`${side}: format de la source non reconnu`);
    all.pistes.push(...s.pistes);
    all.lifts.push(...s.lifts);
    updated[side] = vars.get('paivitysaika') ?? '';
    if (vars.get('luonnon_lunta')) snowCm = Number(vars.get('luonnon_lunta'));
  }
  const items = match(features, all);
  const n = Object.values(items);
  console.log(`${n.length}/${features.length} tracés avec un état, ${n.filter((i) => i.open).length} ouverts`);
  await writeFile(
    new URL('../data/status.json', import.meta.url),
    JSON.stringify({ fetched: new Date().toISOString(), updated, snowCm, items }),
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
