const base = location.href.replace(/[^/]*([?#].*)?$/, '');
const BOUNDS = [24.12, 67.52, 24.33, 67.61];
const $ = (id) => document.getElementById(id);
const getJSON = (url) => fetch(url).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${url}: ${r.status}`))));

const dem = () => ({
  type: 'raster-dem', tiles: [`${base}data/dem/{z}/{x}/{y}.png`], encoding: 'terrarium',
  // tiles are 256 px: 128 makes MapLibre use each zoom from twice as far.
  // z14 exists only around the pistes; elsewhere MapLibre keeps the z13 tile
  tileSize: 128, minzoom: 10, maxzoom: 14, bounds: BOUNDS,
});
const COLOR = ['match', ['get', 'difficulty'],
  'novice', '#2e9e4f', 'easy', '#1f6fd1', 'intermediate', '#d62c2c',
  'advanced', '#111', 'expert', '#111', 'freeride', '#111', '#7a8794'];
const NAVY = '#0f2a43';
const EXAG = 1.5;
const isClosed = ['==', ['get', 'state'], 'closed'];
const is = (kind, geom, closed) => ['all', ['==', ['get', 'kind'], kind], ['==', ['geometry-type'], geom],
  closed ? isClosed : ['!', isClosed]];
// thin = drag lift or carpet, medium = chairlift, thick = gondola
const LIFT_W = ['match', ['get', 'lift'], 'gondola', 3, 'chair_lift', 1.8, 1];
const liftWidth = ['interpolate', ['linear'], ['zoom'], 11, ['*', LIFT_W, 1.3], 15, ['*', LIFT_W, 2.6]];
const pisteWidth = ['interpolate', ['linear'], ['zoom'], 11, 1.5, 15, 5];
const DASH = { 'line-dasharray': [1.2, 1.2] };
const label = (extra) => ({ 'text-font': ['sans'], 'text-size': 12, ...extra });
const halo = { 'text-halo-color': '#fff', 'text-halo-width': 1.8 };

const map = new maplibregl.Map({
  container: 'map',
  center: [24.222, 67.566], zoom: 12.2, pitch: 62, bearing: -20,
  pixelRatio: Math.min(devicePixelRatio, 2), // phones report 3: a third fewer pixels to shade, no visible loss
  maxPitch: 80, minZoom: 10.5, maxBounds: [[23.95, 67.47], [24.5, 67.66]],
  attributionControl: false,
  style: {
    version: 8,
    glyphs: `${base}vendor/font/{fontstack}/{range}.pbf`, // local copy, so labels work offline
    sources: {
      dem: dem(), // shared by terrain, tint and shading: each tile is fetched and decoded once
      ski: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      infra: { type: 'geojson', data: `${base}data/infra.geojson` },
      land: { type: 'geojson', data: `${base}data/land.geojson` },
      trees: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      cover: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
    },
    terrain: { source: 'dem', exaggeration: EXAG },
    sky: { 'sky-color': '#9cc4e8', 'horizon-color': '#e6eef5', 'fog-color': '#e6eef5' },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#dfe9e3' } },
      // forest green low down, snow white on the fell
      { id: 'tint', type: 'color-relief', source: 'dem', paint: { 'color-relief-color':
        ['interpolate', ['linear'], ['elevation'], 180, '#bcd0c2', 330, '#dde8e0', 480, '#f7fafc', 720, '#ffffff'] } },
      { id: 'hill', type: 'hillshade', source: 'dem',
        paint: { 'hillshade-shadow-color': '#4f6578', 'hillshade-highlight-color': '#fff', 'hillshade-exaggeration': 0.7 } },
      // forest in green, so the open slopes and the bare fell read as white
      { id: 'wood', type: 'fill', source: 'land',
        paint: { 'fill-color': ['match', ['get', 'kind'], 'scrub', '#9dbf9f', '#5f9468'], 'fill-opacity': 0.55 } },
      // what stands at the foot of the slopes: roads, car parks, buildings
      { id: 'road', type: 'line', source: 'infra', filter: ['==', ['get', 'kind'], 'road'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#9aa5b1', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, ['case', ['get', 'minor'], 0.4, 1], 16, ['case', ['get', 'minor'], 3, 6]] } },
      { id: 'parking', type: 'fill', source: 'infra', filter: ['==', ['get', 'kind'], 'parking'],
        paint: { 'fill-color': '#b9c4d0', 'fill-opacity': 0.8 } },
      // hidden until the "pistes éclairées" button is pressed: a yellow glow under the floodlit pistes
      { id: 'lit', type: 'line', source: 'ski', filter: ['==', ['get', 'lit'], true], layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#ffb300', 'line-blur': 2, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 6, 15, 16] } },
      { id: 'piste-area', type: 'fill', source: 'ski', filter: ['==', ['geometry-type'], 'Polygon'],
        paint: { 'fill-color': COLOR, 'fill-opacity': ['case', isClosed, 0.1, 0.3] } },
      { id: 'piste', type: 'line', source: 'ski', filter: is('piste', 'LineString', false),
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': COLOR, 'line-width': pisteWidth } },
      { id: 'piste-closed', type: 'line', source: 'ski', filter: is('piste', 'LineString', true),
        paint: { 'line-color': COLOR, 'line-width': pisteWidth, 'line-opacity': 0.45, ...DASH } },
      { id: 'lift', type: 'line', source: 'ski', filter: is('lift', 'LineString', false),
        paint: { 'line-color': NAVY, 'line-width': liftWidth } },
      { id: 'lift-closed', type: 'line', source: 'ski', filter: is('lift', 'LineString', true),
        paint: { 'line-color': NAVY, 'line-width': liftWidth, 'line-opacity': 0.45, ...DASH } },
      // The 3D layers come after every flat layer on purpose: flat layers are painted onto the terrain's own textures,
      // and a 3D layer in the middle would split them into two sets of textures to keep and redraw.
      { id: 'building', type: 'fill-extrusion', source: 'infra', filter: ['==', ['get', 'kind'], 'building'],
        paint: { 'fill-extrusion-color': '#b98d63', 'fill-extrusion-height': 9, 'fill-extrusion-opacity': 0.95 } },
      // snowy spruces: stacked hexagons built in the trees section below
      { id: 'tree', type: 'fill-extrusion', source: 'trees', minzoom: 13,
        paint: { 'fill-extrusion-color': ['get', 'c'], 'fill-extrusion-base': ['get', 'b'], 'fill-extrusion-height': ['get', 'h'] } },
      { id: 'piste-label', type: 'symbol', source: 'ski',
        filter: ['all', ['==', ['get', 'kind'], 'piste'], ['==', ['geometry-type'], 'LineString'], ['!=', ['get', 'label'], '']],
        layout: label({ 'symbol-placement': 'line-center', 'text-rotation-alignment': 'viewport', 'text-field': ['get', 'label'], 'text-size': 13 }),
        paint: { 'text-color': COLOR, ...halo } },
      { id: 'lift-dot', type: 'circle', source: 'ski', filter: ['all', ['==', ['get', 'kind'], 'lift'], ['==', ['geometry-type'], 'Point']],
        paint: { 'circle-radius': 9, 'circle-stroke-color': '#fff', 'circle-stroke-width': 2,
          'circle-color': ['match', ['get', 'state'], 'open', '#12a150', 'closed', '#d62c2c', '#8a96a3'] } },
      { id: 'lift-label', type: 'symbol', source: 'ski', filter: ['all', ['==', ['get', 'kind'], 'lift'], ['==', ['geometry-type'], 'Point']],
        layout: label({ 'text-field': ['get', 'label'], 'text-size': 11, 'text-allow-overlap': true, 'text-ignore-placement': true }),
        paint: { 'text-color': '#fff' } }, // the lift's number, inside its status dot
      // services: a coloured dot with a letter from zoom 13, name on tap
      { id: 'poi', type: 'circle', source: 'infra', minzoom: 13, filter: ['==', ['get', 'kind'], 'poi'],
        paint: { 'circle-radius': 8, 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5, 'circle-color': ['match', ['get', 'cat'],
          'eat', '#d9730d', 'rent', '#7b3fb8', 'ticket', '#b8860b', 'parking', '#1f6fd1', 'hotel', '#8a5a2b', '#5c6b7a'] } },
      { id: 'poi-letter', type: 'symbol', source: 'infra', minzoom: 13, filter: ['==', ['get', 'kind'], 'poi'],
        layout: label({ 'text-size': 10, 'text-allow-overlap': true, 'text-ignore-placement': true, 'text-field': ['match', ['get', 'cat'],
          'eat', 'R', 'rent', 'L', 'ticket', 'F', 'parking', 'P', 'hotel', 'H', 'wc', 'WC', 'bus', 'B', 'shop', 'M', ''] }),
        paint: { 'text-color': '#fff' } },
      { id: 'poi-name', type: 'symbol', source: 'infra', minzoom: 13,
        filter: ['all', ['==', ['get', 'cat'], 'eat'], ['!=', ['get', 'name'], '']],
        layout: label({ 'text-size': 11, 'text-anchor': 'top', 'text-offset': [0, 0.9], 'text-max-width': 9,
          'text-field': ['case', ['!=', ['get', 'hours'], ''], ['concat', ['get', 'name'], '\n', ['get', 'hours']], ['get', 'name']] }),
        paint: { 'text-color': '#8a4500', ...halo } },
      // hidden until the "Antennes" button is pressed
      { id: 'cover', type: 'fill', source: 'cover', layout: { visibility: 'none' },
        paint: { 'fill-color': '#c2185b', 'fill-opacity': 0.12 } },
      { id: 'cover-edge', type: 'line', source: 'cover', layout: { visibility: 'none' },
        paint: { 'line-color': '#c2185b', 'line-width': 1, 'line-dasharray': [3, 2] } },
      { id: 'mast', type: 'circle', source: 'infra', filter: ['==', ['get', 'kind'], 'mast'], layout: { visibility: 'none' },
        paint: { 'circle-radius': 10, 'circle-color': '#c2185b', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } },
      { id: 'mast-letter', type: 'symbol', source: 'infra', filter: ['==', ['get', 'kind'], 'mast'],
        layout: label({ visibility: 'none', 'text-field': 'A', 'text-allow-overlap': true, 'text-ignore-placement': true }),
        paint: { 'text-color': '#fff' } },
      { id: 'place', type: 'symbol', source: 'ski', filter: ['==', ['get', 'kind'], 'place'],
        layout: label({ 'text-field': ['get', 'label'], 'text-size': 14, 'text-allow-overlap': true, 'text-offset': [0, -1.8] }),
        paint: { 'text-color': '#33475b', 'text-halo-color': '#fff', 'text-halo-width': 2 } },
    ],
  },
});
map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }));
const geo = new maplibregl.GeolocateControl({
  positionOptions: { enableHighAccuracy: true }, trackUserLocation: true,
});
// shortcut: MapLibre keeps only 30 terrain textures (a private setting) and this view needs about 50, so it redrew
// the missing ones on every frame: 20 images per second instead of 50. Re-check after any MapLibre upgrade.
const growPool = () => {
  const pool = map.painter?.renderToTexture?.pool;
  if (pool?._size) { pool._size = 64; map.off('render', growPool); }
};
map.on('render', growPool);
map.addControl(geo);
map.addControl({ onAdd: () => $('side'), onRemove() {} }); // our own buttons, in the same column and style
map.addControl({ onAdd: () => $('left'), onRemove() {} }, 'top-left');
// say why no dot appears: the map only covers Ylläs, so a phone elsewhere is "out of bounds"
const say = (title, text, url) => {
  $('info').replaceChildren(Object.assign(document.createElement('h2'), { textContent: title }),
    Object.assign(document.createElement('p'), { textContent: text }));
  if (url) $('info').append(Object.assign(document.createElement('a'), { href: url, target: '_blank', rel: 'noopener', textContent: 'Site web' }));
  $('info').hidden = false;
};
geo.on('outofmaxbounds', ({ coords }) => {
  const rad = Math.PI / 180, dLat = (coords.latitude - 67.566) * rad, dLon = (coords.longitude - 24.216) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(coords.latitude * rad) * Math.cos(67.566 * rad) * Math.sin(dLon / 2) ** 2;
  const km = Math.round(12742 * Math.asin(Math.sqrt(h)));
  say('GPS actif, mais hors de la carte', `Vous êtes à environ ${km} km d'Ylläs. Votre position s'affichera une fois sur le domaine.`);
});
geo.on('error', (e) => say('Position indisponible', {
  1: "L'accès à la position est refusé. Autorisez-le pour ce site dans les réglages du navigateur ou du téléphone, puis réessayez.",
  2: 'Le téléphone ne trouve pas sa position (GPS coupé ou pas de signal).',
  3: "Le GPS met trop de temps à répondre. Réessayez à l'extérieur.",
}[e.code] ?? 'Erreur de localisation.'));
map.addControl(new maplibregl.AttributionControl({
  compact: true,
  customAttribution: '© OpenStreetMap · relief Mapzen/AWS et Maanmittauslaitos (MML) 2 m · météo Open-Meteo · état : ski.yllas.fi',
}));
// start folded: on a phone the open credit line covers the bottom buttons
map.once('load', () => {
  const a = document.querySelector('.maplibregl-ctrl-attrib');
  a.removeAttribute('open');
  a.classList.remove('maplibregl-compact-show');
});

// --- tap a piste or lift ---
const DIFF = { novice: 'verte', easy: 'bleue', intermediate: 'rouge', advanced: 'noire', expert: 'noire', freeride: 'hors-piste' };
const LIFT = { gondola: 'Télécabine', chair_lift: 'Télésiège', 't-bar': 'Téléski', platter: 'Téléski', magic_carpet: 'Tapis', rope_tow: 'Fil neige' };
const POI_FR = { eat: 'Restaurant, café ou bar', rent: 'Location et magasin de ski', ticket: 'Caisse des forfaits', parking: 'Parking',
  hotel: 'Hôtel', wc: 'Toilettes', bus: 'Arrêt de bus', shop: 'Supérette' };
// the station's Finnish notes in piste names
const NOTES = { valaistu: 'éclairée', lumet: 'neige de culture', luonnonlumi: 'neige naturelle', hoitamaton: 'non damée', 'pois käytöstä': 'hors service' };
let status = { items: {} };
const nameOf = (p, s = status.items[p.id]) => (p.kind === 'lift'
  ? `${LIFT[p.lift] ?? 'Remontée'} ${s?.ref ? `${s.ref} · ` : ''}${p.name}`
  : [p.ref && `Piste ${p.ref}`, p.name || s?.name.replace(/\s*\(.*/, '')].filter(Boolean).join(' · ') || 'Piste sans nom dans la carte');

map.on('click', (e) => {
  const { x, y } = e.point;
  const f = map.queryRenderedFeatures([[x - 10, y - 10], [x + 10, y + 10]], { layers: ['mast', 'poi', 'lift-dot', 'lift', 'lift-closed', 'piste', 'piste-closed', 'piste-area'] })[0];
  const info = $('info');
  info.hidden = !f;
  if (!f) return;
  const p = f.properties, s = status.items[p.id];
  if (p.kind === 'mast') return say(p.tower ? 'Tour télécom' : 'Mât télécom', `Position selon OpenStreetMap. Portée supposée : ${RANGE_KM[+!!p.tower]} km (hypothèse selon le type, sans tenir compte du relief ni de l'opérateur).`);
  if (p.kind === 'poi') {
    const hours = p.cat !== 'eat' && !p.hours ? '' : p.hours ? ` · ${p.hours} (selon OpenStreetMap, à vérifier)` : ' · horaires non renseignés';
    return say(p.name || POI_FR[p.cat], (p.name ? POI_FR[p.cat] : '') + hours, /^https:\/\//.test(p.web) ? p.web : '');
  }
  const notes = [...new Set(Object.entries(NOTES).filter(([fi]) => (s?.name ?? '').includes(fi)).map(([, fr]) => fr))];
  const title = nameOf(p);
  const h2 = document.createElement('h2'), line = document.createElement('p');
  h2.textContent = title;
  if (!s) line.textContent = 'État inconnu';
  else {
    line.className = s.open ? 'open' : 'closed';
    line.textContent = s.open ? `Ouvert${s.from ? ` ${s.from}–${s.to}` : ''}` : 'Fermé';
  }
  info.replaceChildren(h2, line);
  const more = [DIFF[p.difficulty] && `Difficulté : ${DIFF[p.difficulty]}`, ...notes].filter(Boolean).join(' · ');
  if (more) info.append(Object.assign(document.createElement('p'), { textContent: more }));
});

// --- live data ---
const hhmm = (d) => new Date(d).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
const offline = () => (navigator.onLine ? '' : ' · hors ligne');

const PLACES = [['Yllästunturi 718 m', 24.216, 67.566], ['Äkäslompolo', 24.2, 67.5835], ['Ylläsjärvi', 24.262, 67.5495]];
let base_features = [];

// one source for everything: tracks with their state, a status dot per lift, place names
function draw() {
  const features = PLACES.map(([label, lon, lat]) => (
    { type: 'Feature', properties: { kind: 'place', label }, geometry: { type: 'Point', coordinates: [lon, lat] } }));
  for (const f of base_features) {
    const p = f.properties, s = status.items[p.id];
    const state = s ? (s.open ? 'open' : 'closed') : 'unknown';
    features.push({ ...f, properties: { ...p, state, label: p.ref, lit: /valaistu/.test(s?.name) } }); // valaistu = floodlit
    if (p.kind !== 'lift') continue;
    const c = f.geometry.coordinates, a = c[0], b = c.at(-1);
    features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] },
      properties: { ...p, state, label: s?.ref ?? '' } });
  }
  map.getSource('ski').setData({ type: 'FeatureCollection', features });
}

const styleReady = new Promise((r) => map.once('style.load', r));
async function loadStatus() {
  try {
    // both requests leave at once, without waiting for the terrain
    const tracks = base_features.length ? null : getJSON(`${base}data/pistes.geojson`);
    const live = getJSON(`${base}data/status.json`).catch(() => status); // tracks still show without it
    if (tracks) base_features = (await tracks).features;
    const next = await live;
    if (!(next.fetched < status.fetched)) status = next; // a live reading may be newer than the file
    await styleReady;
    showStatus();
  } catch {
    $('live').textContent = 'Carte des pistes indisponible';
  }
}

function showStatus() {
  draw();
  const lifts = [], pistes = new Map(); // one piste is several tracks: count by name
  for (const f of base_features) {
    const s = status.items[f.properties.id];
    if (s) f.properties.kind === 'lift' ? lifts.push(s.open) : pistes.set(s.name, s.open);
  }
  const count = (l) => `${l.filter(Boolean).length}/${l.length}`;
  $('live').textContent = status.fetched
    ? `Remontées ${count(lifts)} · pistes ${count([...pistes.values()])} ouvertes · relevé ${hhmm(status.fetched)}${offline()}`
    : 'État des pistes indisponible';
}

// The source allows no fetch from another site, only <script>. Its code runs in a sandboxed frame,
// away from our page and storage, and only its text variables come back.
const readFrame = (urls) => new Promise((resolve, reject) => {
  const frame = document.createElement('iframe');
  frame.sandbox = 'allow-scripts';
  frame.hidden = true;
  const end = (settle, value) => {
    clearTimeout(timer);
    removeEventListener('message', onMessage);
    frame.remove();
    settle(value);
  };
  const onMessage = (e) => {
    if (e.source !== frame.contentWindow) return;
    Array.isArray(e.data) ? end(resolve, new Map(e.data.map(([k, v]) => [String(k), String(v).trim()]))) : end(reject, new Error('source illisible'));
  };
  const timer = setTimeout(() => end(reject, new Error('source trop lente')), 15000);
  addEventListener('message', onMessage);
  // any failed file rejects the whole reading: without the day's overrides the state would be wrong
  frame.srcdoc = `<meta name="referrer" content="no-referrer"><script>let bad = false; addEventListener('error', () => { bad = true; }, true);</script>
    ${urls.map((u) => `<script src="${u}"></script>`).join('')}
    <script>parent.postMessage(bad ? null : Object.keys(window).filter((k) => /^(iy_|ys_|paivitysaika$|luonnon_lunta$)/.test(k) && typeof window[k] === 'string').map((k) => [k, window[k]]), '*');</script>`;
  document.body.append(frame);
});

// the state straight from the source; data/status.json stays on screen when this fails
async function loadLive() {
  if (!navigator.onLine || !base_features.length) return;
  try {
    const { SIDES, urls, buildStatus } = await import(`${base}status-source.mjs`);
    const snow = status.snowCm;
    status = buildStatus(base_features, await Promise.all(SIDES.map((s) => readFrame(urls(s)))));
    await styleReady;
    showStatus();
    if (status.snowCm !== snow) loadWeather();
  } catch (e) {
    console.warn('état en direct indisponible', e);
  }
}

async function loadWeather() {
  try {
    const [top, low] = await getJSON('https://api.open-meteo.com/v1/forecast?latitude=67.566,67.583&longitude=24.216,24.205&elevation=718,260'
      + '&current=temperature_2m,apparent_temperature,wind_speed_10m,wind_gusts_10m,snow_depth&daily=snowfall_sum&forecast_days=1&timezone=Europe%2FHelsinki');
    const c = top.current, r = Math.round;
    const snow = status.snowCm != null ? `${status.snowCm} cm (station)` : `${r(c.snow_depth * 100)} cm (modèle)`;
    $('weather').textContent = `Sommet ${r(c.temperature_2m)}° (ressenti ${r(c.apparent_temperature)}°) · bas ${r(low.current.temperature_2m)}° (ressenti ${r(low.current.apparent_temperature)}°) · vent ${r(c.wind_speed_10m)} km/h, rafales ${r(c.wind_gusts_10m)}`
      + ` · neige ${snow}, +${r(top.daily.snowfall_sum[0])} cm aujourd'hui`;
  } catch {
    $('weather').textContent = 'Météo indisponible';
  }
}

const refresh = () => loadStatus().then(() => { loadWeather(); loadLive(); }); // weather shows the station's snow depth from status
refresh();
setInterval(refresh, 5 * 60 * 1000);
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && refresh());

// --- where am I: the piste or lift under the GPS dot, the altitude, the distance to the marked point ---
const KX = 42500, KY = 110540; // metres per degree of longitude and latitude at 67.6°N
const metres = (a, b) => Math.hypot((a[0] - b[0]) * KX, (a[1] - b[1]) * KY);
const toSegment = (p, a, b) => {
  const dx = (b[0] - a[0]) * KX, dy = (b[1] - a[1]) * KY, px = (p[0] - a[0]) * KX, py = (p[1] - a[1]) * KY;
  const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - t * dx, py - t * dy);
};
const inRing = (p, ring) => ring.reduce((inside, a, i) => {
  const b = ring[(i + 1) % ring.length];
  return (a[1] > p[1]) !== (b[1] > p[1]) && p[0] < a[0] + ((p[1] - a[1]) / (b[1] - a[1])) * (b[0] - a[0]) ? !inside : inside;
}, false);
// the track within 40 m, if any; standing inside a piste drawn as an area counts as 15 m, so a named line right there wins
const trackAt = (p) => {
  let best = null, min = 40;
  for (const f of base_features) {
    const area = f.geometry.type === 'Polygon', line = area ? f.geometry.coordinates[0] : f.geometry.coordinates;
    let d = area && inRing(p, line) ? 15 : Infinity;
    for (let i = 1; i < line.length && d > 15; i++) d = Math.min(d, toSegment(p, line[i - 1], line[i]));
    if (d < min) [best, min] = [f.properties, d];
  }
  return best;
};
// the terrain tiles sit 25 m above Finnish sea level (see tools/fetch-dem-fi.py); null until the tile under p is loaded
const altitude = (p) => {
  const h = map.terrain?.getElevationForLngLatZoom(new maplibregl.LngLat(...p), 14);
  return h ? Math.round(h / EXAG - 25) : null;
};
const whereText = (p) => {
  const t = trackAt(p), alt = altitude(p);
  return [t ? nameOf(t) : 'Hors des pistes tracées', alt && `${alt} m`].filter(Boolean).join(' · ');
};
let last = null; // latest GPS fix: { p: [lon, lat], acc, at }
const fix = ({ coords, timestamp }) => (last = { p: [coords.longitude, coords.latitude], acc: coords.accuracy, at: timestamp });
const showHere = () => {
  if (!last) return;
  $('here').textContent = whereText(last.p) + (pin ? ` · repère à ${Math.round(metres(last.p, pin.getLngLat().toArray()) / 10) * 10} m` : '');
  $('here').hidden = false;
};
geo.on('geolocate', (pos) => { fix(pos); showHere(); });

// --- floodlit pistes ---
$('litBtn').addEventListener('click', async () => {
  await styleReady; // a tap before the map style is loaded would throw
  const on = $('litBtn').getAttribute('aria-pressed') !== 'true';
  $('litBtn').setAttribute('aria-pressed', on);
  map.setLayoutProperty('lit', 'visibility', on ? 'visible' : 'none');
});

// --- marked point (the car, a meeting place), kept on this phone ---
let pin = null;
const setPin = (ll) => {
  pin?.remove();
  pin = ll && new maplibregl.Marker({ color: '#c2185b', draggable: true, scale: 1.4 }).setLngLat(ll).addTo(map);
  pin?.on('dragend', () => { localStorage.pin = JSON.stringify(pin.getLngLat().toArray()); showHere(); });
  if (ll) localStorage.pin = JSON.stringify(ll); else localStorage.removeItem('pin');
  $('pinBtn').setAttribute('aria-pressed', !!ll);
  showHere();
};
try { if (localStorage.pin) setPin(JSON.parse(localStorage.pin)); } catch { /* unreadable saved point: start without one */ }
$('pinBtn').addEventListener('click', () => {
  if (pin) return confirm('Supprimer le repère ?') && setPin(null);
  const mine = last && Date.now() - last.at < 60000;
  setPin(mine ? last.p : map.getCenter().toArray());
  say('Repère posé', `${mine ? 'À votre position.' : 'Au centre de la carte (position GPS inconnue).'} Faites-le glisser pour l'ajuster. Touchez de nouveau le bouton pour le supprimer.`);
});

// --- rescue: the emergency number and my coordinates, readable aloud; works without network ---
const dm = (v, pos, neg) => `${v >= 0 ? pos : neg} ${Math.floor(Math.abs(v))}° ${((Math.abs(v) % 1) * 60).toFixed(3)}′`;
console.assert(dm(67.5, 'N', 'S') === 'N 67° 30.000′' && dm(-0.25, 'E', 'O') === 'O 0° 15.000′');
const el = (tag, props) => Object.assign(document.createElement(tag), props);
const sos = (note) => {
  const rows = [el('h2', { textContent: 'Secours : appelez le 112' })];
  if (last) rows.push(el('p', { className: 'big', textContent: `${dm(last.p[1], 'N', 'S')}\n${dm(last.p[0], 'E', 'O')}` }),
    el('p', { textContent: `${whereText(last.p)} · précision ± ${Math.round(last.acc)} m · position de ${hhmm(last.at)}` }));
  if (note) rows.push(el('p', { textContent: note }));
  rows.push(el('a', { href: 'tel:112', textContent: 'Appeler le 112' }));
  $('info').replaceChildren(...rows);
  $('info').hidden = false;
};
$('sosBtn').addEventListener('click', () => {
  sos('Recherche de votre position…');
  navigator.geolocation.getCurrentPosition((pos) => { fix(pos); sos(); },
    () => sos(last ? 'Position actuelle introuvable : ce sont les dernières coordonnées connues.' : 'Position introuvable (GPS coupé, refusé ou sans signal). Décrivez la piste ou la remontée la plus proche.'),
    { enableHighAccuracy: true, timeout: 15000 });
});

// --- trees ---
getJSON(`${base}data/trees.json`).then(async (flat) => {
  await new Promise((r) => map.once('idle', r)); // decoration: start once the map itself is on screen
  const hex = (lon, lat, r) => [[0, 1, 2, 3, 4, 5, 0].map((i) => [
    Math.round((lon + (r * Math.cos(i * Math.PI / 3)) / 42500) * 1e6) / 1e6, Math.round((lat + (r * Math.sin(i * Math.PI / 3)) / 110540) * 1e6) / 1e6])]; // 42500 m per degree of longitude at 67.6°N
  // added in 16 small batches: handing MapLibre all ~57 000 prisms at once froze the page for over a second
  const per = 2 * Math.ceil(flat.length / 32);
  for (let start = 0, id = 0; start < flat.length; start += per) {
    const features = [];
    for (let i = start; i < Math.min(start + per, flat.length); i += 2) {
      const k = 0.75 + ((i * 7919) % 100) / 180; // each tree its own size, 0.75–1.3
      // a narrow Lapland spruce: trunk, then four shrinking tiers, each a green skirt with snow lying on it, and a snowy tip
      const tiers = [[0.35, 0, 1.6, '#6b4a2f'], [0.7, 11.2, 13, '#ffffff']];
      for (let t = 0; t < 4; t++) {
        const r = 2.6 - t * 0.55, b = 1.6 + t * 2.4;
        tiers.push([r, b, b + 1.1, '#2f5a3c'], [r * 0.92, b + 1.1, b + 1.7, '#f4f8f6'], [r * 0.6, b + 1.7, b + 2.4, '#e3ede8']);
      }
      for (const [r, b, h, c] of tiers)
        features.push({ type: 'Feature', id: id++, properties: { b: b * k, h: h * k, c },
          geometry: { type: 'Polygon', coordinates: hex(flat[i], flat[i + 1], r * k) } });
    }
    map.getSource('trees').updateData({ add: features });
    await new Promise((r) => setTimeout(r, 300)); // let the page breathe between two batches
  }
}).catch(() => {}); // decoration only

// --- forced refresh: reload live data and fetch the latest version of the app ---
$('reloadBtn').addEventListener('click', async () => {
  if (!navigator.onLine) return say('Hors ligne', 'Impossible de rafraîchir sans réseau. La carte et le dernier état connu restent affichés.');
  $('reloadBtn').disabled = true;
  // re-download every stored file except the terrain tiles (they never change); the service worker
  // overwrites its copy with each answer, so nothing is ever missing from the offline cache
  for (const name of await caches.keys()) {
    const urls = (await (await caches.open(name)).keys()).map((r) => r.url).filter((u) => u.startsWith(location.origin) && !u.includes('/data/dem/'));
    await Promise.all(urls.map((u) => fetch(u, { cache: 'reload' }).catch(() => {})));
  }
  location.reload();
});

// --- telecom masts layer, off by default ---
// shortcut: assumed reach by structure type (mast, tower), a flat circle that ignores terrain, operator
// and frequency; replace with real coverage data if Traficom ever publishes it
const RANGE_KM = [1.5, 4];
getJSON(`${base}data/infra.geojson`).then(async (infra) => {
  const features = infra.features.filter((f) => f.properties.kind === 'mast').map((f) => {
    const [lon, lat] = f.geometry.coordinates, r = RANGE_KM[+!!f.properties.tower] * 1000;
    return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [Array.from({ length: 65 }, (_, i) =>
      [lon + (r * Math.cos(i * Math.PI / 32)) / 42500, lat + (r * Math.sin(i * Math.PI / 32)) / 110540])] } };
  });
  await styleReady;
  map.getSource('cover').setData({ type: 'FeatureCollection', features });
}).catch(() => {});
$('mastBtn').addEventListener('click', async () => {
  await styleReady; // a tap before the map style is loaded would throw
  const on = $('mastBtn').getAttribute('aria-pressed') !== 'true';
  $('mastBtn').setAttribute('aria-pressed', on);
  for (const id of ['cover', 'cover-edge', 'mast', 'mast-letter']) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
});

// --- webcams ---
getJSON(`${base}data/webcams.json`).then((cams) => {
  const link = (c, text, cls) => Object.assign(document.createElement('a'), {
    href: c.url, target: '_blank', rel: 'noopener', textContent: text, className: cls ?? '', title: c.name,
  });
  for (const c of cams) {
    const li = document.createElement('li');
    li.append(link(c, c.name));
    $('cams').firstElementChild.append(li);
    if (c.lat) {
      const el = link(c, '', 'cam');
      el.append($('camsBtn').firstElementChild.cloneNode(true)); // same camera icon as the button
      el.setAttribute('aria-label', `Webcam : ${c.name}`);
      new maplibregl.Marker({ element: el }).setLngLat([c.lon, c.lat]).addTo(map);
    }
  }
});
for (const [btn, panel] of [['infoBtn', 'top'], ['camsBtn', 'cams'], ['legendBtn', 'legend']])
  $(btn).addEventListener('click', () => {
    const open = $(panel).hidden;
    $(panel).hidden = !open;
    $(btn).setAttribute('aria-expanded', open);
  });

// the offline copy (6 MB of terrain) downloads only once the map is drawn, so it never slows the first display
map.once('idle', () => {
  performance.mark('map-ready');
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
});
