const base = location.href.replace(/[^/]*([?#].*)?$/, '');
const BOUNDS = [24.12, 67.52, 24.33, 67.61];
const $ = (id) => document.getElementById(id);
const getJSON = (url) => fetch(url).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${url}: ${r.status}`))));

const dem = () => ({
  type: 'raster-dem', tiles: [`${base}data/dem/{z}/{x}/{y}.png`], encoding: 'terrarium',
  tileSize: 256, minzoom: 10, maxzoom: 13, bounds: BOUNDS,
});
const COLOR = ['match', ['get', 'difficulty'],
  'novice', '#2e9e4f', 'easy', '#1f6fd1', 'intermediate', '#d62c2c',
  'advanced', '#111', 'expert', '#111', 'freeride', '#111', '#7a8794'];
const NAVY = '#0f2a43';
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
  maxPitch: 80, minZoom: 10.5, maxBounds: [[23.95, 67.47], [24.5, 67.66]],
  attributionControl: false,
  style: {
    version: 8,
    glyphs: `${base}vendor/font/{fontstack}/{range}.pbf`, // local copy, so labels work offline
    sources: {
      dem: dem(),
      hill: dem(), // MapLibre wants a separate source for hillshade and terrain
      ski: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
    },
    terrain: { source: 'dem', exaggeration: 1.5 },
    sky: { 'sky-color': '#9cc4e8', 'horizon-color': '#e6eef5', 'fog-color': '#e6eef5' },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#dfe9e3' } },
      // forest green low down, snow white on the fell
      { id: 'tint', type: 'color-relief', source: 'hill', paint: { 'color-relief-color':
        ['interpolate', ['linear'], ['elevation'], 180, '#bcd0c2', 330, '#dde8e0', 480, '#f7fafc', 720, '#ffffff'] } },
      { id: 'hill', type: 'hillshade', source: 'hill',
        paint: { 'hillshade-shadow-color': '#4f6578', 'hillshade-highlight-color': '#fff', 'hillshade-exaggeration': 0.7 } },
      { id: 'piste-area', type: 'fill', source: 'ski', filter: ['==', ['geometry-type'], 'Polygon'],
        paint: { 'fill-color': COLOR, 'fill-opacity': ['case', isClosed, 0.1, 0.3] } },
      { id: 'piste', type: 'line', source: 'ski', filter: is('piste', 'LineString', false),
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': COLOR, 'line-width': pisteWidth } },
      { id: 'piste-closed', type: 'line', source: 'ski', filter: is('piste', 'LineString', true),
        paint: { 'line-color': COLOR, 'line-width': pisteWidth, ...DASH } },
      { id: 'lift', type: 'line', source: 'ski', filter: is('lift', 'LineString', false),
        paint: { 'line-color': NAVY, 'line-width': liftWidth } },
      { id: 'lift-closed', type: 'line', source: 'ski', filter: is('lift', 'LineString', true),
        paint: { 'line-color': NAVY, 'line-width': liftWidth, ...DASH } },
      { id: 'piste-label', type: 'symbol', source: 'ski',
        filter: ['all', ['==', ['get', 'kind'], 'piste'], ['==', ['geometry-type'], 'LineString'], ['!=', ['get', 'label'], '']],
        layout: label({ 'symbol-placement': 'line', 'text-field': ['get', 'label'], 'symbol-spacing': 300 }),
        paint: { 'text-color': COLOR, ...halo } },
      { id: 'lift-dot', type: 'circle', source: 'ski', filter: ['all', ['==', ['get', 'kind'], 'lift'], ['==', ['geometry-type'], 'Point']],
        paint: { 'circle-radius': 6, 'circle-stroke-color': '#fff', 'circle-stroke-width': 2,
          'circle-color': ['match', ['get', 'state'], 'open', '#12a150', 'closed', '#d62c2c', '#8a96a3'] } },
      { id: 'lift-label', type: 'symbol', source: 'ski', filter: ['all', ['==', ['get', 'kind'], 'lift'], ['==', ['geometry-type'], 'Point']],
        layout: label({ 'text-field': ['get', 'label'], 'text-anchor': 'top', 'text-offset': [0, 0.8], 'text-optional': true }),
        paint: { 'text-color': NAVY, ...halo } },
      { id: 'place', type: 'symbol', source: 'ski', filter: ['==', ['get', 'kind'], 'place'],
        layout: label({ 'text-field': ['get', 'label'], 'text-size': 14, 'text-allow-overlap': true, 'text-offset': [0, -1.8] }),
        paint: { 'text-color': '#33475b', 'text-halo-color': '#fff', 'text-halo-width': 2 } },
    ],
  },
});
map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }));
map.addControl(new maplibregl.GeolocateControl({
  positionOptions: { enableHighAccuracy: true }, trackUserLocation: true,
}));
map.addControl(new maplibregl.AttributionControl({
  compact: true,
  customAttribution: '© OpenStreetMap · relief Mapzen/AWS · météo Open-Meteo · état : ski.yllas.fi',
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
let status = { items: {} };

map.on('click', (e) => {
  const { x, y } = e.point;
  const f = map.queryRenderedFeatures([[x - 10, y - 10], [x + 10, y + 10]], { layers: ['lift-dot', 'lift', 'lift-closed', 'piste', 'piste-closed', 'piste-area'] })[0];
  const info = $('info');
  info.hidden = !f;
  if (!f) return;
  const p = f.properties, s = status.items[p.id];
  const title = p.kind === 'lift'
    ? `${LIFT[p.lift] ?? 'Remontée'} ${p.name}`
    : [p.ref && `Piste ${p.ref}`, p.name || s?.name].filter(Boolean).join(' · ') || 'Piste';
  const h2 = document.createElement('h2'), line = document.createElement('p');
  h2.textContent = title;
  if (!s) line.textContent = 'État inconnu';
  else {
    line.className = s.open ? 'open' : 'closed';
    line.textContent = s.open ? `Ouvert${s.from ? ` ${s.from}–${s.to}` : ''}` : 'Fermé';
  }
  info.replaceChildren(h2, line);
  if (DIFF[p.difficulty]) info.append(Object.assign(document.createElement('p'), { textContent: `Difficulté : ${DIFF[p.difficulty]}` }));
});

// --- live data ---
const hhmm = (d) => new Date(d).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
const offline = () => (navigator.onLine ? '' : ' · hors ligne');

const PLACES = [['Yllästunturi 718 m', 24.216, 67.566], ['Äkäslompolo', 24.2, 67.5835], ['Ylläsjärvi', 24.262, 67.5495]];
let base_features = [];
const STATE_FR = { open: 'ouvert', closed: 'fermé' };

// one source for everything: tracks with their state, a status dot per lift, place names
function draw() {
  const features = PLACES.map(([label, lon, lat]) => (
    { type: 'Feature', properties: { kind: 'place', label }, geometry: { type: 'Point', coordinates: [lon, lat] } }));
  for (const f of base_features) {
    const p = f.properties, s = status.items[p.id];
    const state = s ? (s.open ? 'open' : 'closed') : 'unknown';
    features.push({ ...f, properties: { ...p, state, label: [p.ref, p.name].filter(Boolean).join(' ') } });
    if (p.kind !== 'lift') continue;
    const c = f.geometry.coordinates, a = c[0], b = c.at(-1);
    features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] },
      properties: { ...p, state, label: `${p.name}${STATE_FR[state] ? `\n${STATE_FR[state]}` : ''}` } });
  }
  map.getSource('ski').setData({ type: 'FeatureCollection', features });
}

async function loadStatus() {
  try {
    if (!base_features.length) base_features = (await getJSON(`${base}data/pistes.geojson`)).features;
    status = await getJSON(`${base}data/status.json`).catch(() => status); // tracks still show without it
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
  } catch {
    $('live').textContent = 'Carte des pistes indisponible';
  }
}

async function loadWeather() {
  try {
    const [top, low] = await getJSON('https://api.open-meteo.com/v1/forecast?latitude=67.566,67.583&longitude=24.216,24.205&elevation=718,260'
      + '&current=temperature_2m,wind_speed_10m,wind_gusts_10m,snow_depth&daily=snowfall_sum&forecast_days=1&timezone=Europe%2FHelsinki');
    const c = top.current, r = Math.round;
    const snow = status.snowCm != null ? `${status.snowCm} cm (station)` : `${r(c.snow_depth * 100)} cm (modèle)`;
    $('weather').textContent = `Sommet ${r(c.temperature_2m)}° · bas ${r(low.current.temperature_2m)}° · vent ${r(c.wind_speed_10m)} km/h, rafales ${r(c.wind_gusts_10m)}`
      + ` · neige ${snow}, +${r(top.daily.snowfall_sum[0])} cm aujourd'hui`;
  } catch {
    $('weather').textContent = 'Météo indisponible';
  }
}

const refresh = () => loadStatus().then(loadWeather); // weather shows the station's snow depth from status
map.once('load', () => {
  refresh();
  setInterval(refresh, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && refresh());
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
      const el = link(c, '📷', 'cam');
      el.setAttribute('aria-label', `Webcam : ${c.name}`);
      new maplibregl.Marker({ element: el }).setLngLat([c.lon, c.lat]).addTo(map);
    }
  }
});
for (const [btn, panel] of [['camsBtn', 'cams'], ['legendBtn', 'legend']])
  $(btn).addEventListener('click', () => {
    const open = $(panel).hidden;
    $(panel).hidden = !open;
    $(btn).setAttribute('aria-expanded', open);
  });

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
