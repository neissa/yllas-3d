// node tools/fetch-status.mjs → data/status.json
import { readFile, writeFile } from 'node:fs/promises';
import { SIDES, urls, parseVars, buildStatus } from '../status-source.mjs';

const { features } = JSON.parse(await readFile(new URL('../data/pistes.geojson', import.meta.url), 'utf8'));
const sides = [];
for (const side of SIDES) {
  const vars = new Map();
  for (const url of urls(side)) {
    const r = await fetch(url, { headers: { 'User-Agent': 'yllas-3d-fetch/1.0' } });
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    parseVars(await r.text(), vars);
  }
  sides.push(vars);
}
const status = buildStatus(features, sides);
const n = Object.values(status.items);
console.log(`${n.length}/${features.length} tracés avec un état, ${n.filter((i) => i.open).length} ouverts`);
await writeFile(new URL('../data/status.json', import.meta.url), JSON.stringify(status));
