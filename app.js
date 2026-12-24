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
const closed = ['==', ['feature-state', 'open'], false];

const map = new maplibregl.Map({
  container: 'map',
  center: [24.222, 67.566], zoom: 12.2, pitch: 62, bearing: -20,
  maxPitch: 80, minZoom: 10.5, maxBounds: [[23.95, 67.47], [24.5, 67.66]],
  attributionControl: false,
  style: {
    version: 8,
    sources: {
      dem: dem(),
      hill: dem(), // MapLibre wants a separate source for hillshade and terrain
      ski: { type: 'geojson', data: `${base}data/pistes.geojson`, promoteId: 'id' },
    },
    terrain: { source: 'dem', exaggeration: 1.5 },
    sky: { 'sky-color': '#9cc4e8', 'horizon-color': '#e6eef5', 'fog-color': '#e6eef5' },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#f3f6f9' } },
      { id: 'hill', type: 'hillshade', source: 'hill',
        paint: { 'hillshade-shadow-color': '#4f6578', 'hillshade-highlight-color': '#fff', 'hillshade-exaggeration': 0.7 } },
      { id: 'piste-area', type: 'fill', source: 'ski', filter: ['==', ['geometry-type'], 'Polygon'],
        paint: { 'fill-color': COLOR, 'fill-opacity': ['case', closed, 0.08, 0.3] } },
      { id: 'piste', type: 'line', source: 'ski',
        filter: ['all', ['==', ['get', 'kind'], 'piste'], ['==', ['geometry-type'], 'LineString']],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': COLOR, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.5, 15, 5],
          'line-opacity': ['case', closed, 0.2, 1] } },
      { id: 'lift', type: 'line', source: 'ski', filter: ['==', ['get', 'kind'], 'lift'],
        paint: { 'line-color': ['case', closed, '#8a96a3', '#0f2a43'],
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.5, 15, 3.5], 'line-dasharray': [3, 1.5] } },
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
  const f = map.queryRenderedFeatures([[x - 10, y - 10], [x + 10, y + 10]], { layers: ['lift', 'piste', 'piste-area'] })[0];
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

async function loadStatus() {
  try {
    status = await getJSON(`${base}data/status.json`);
    const feats = map.querySourceFeatures('ski');
    const lifts = new Map(), pistes = new Map(); // tiles repeat features, so de-duplicate
    for (const f of feats) {
      const s = status.items[f.id];
      if (!s) continue;
      map.setFeatureState({ source: 'ski', id: f.id }, { open: s.open });
      (f.properties.kind === 'lift' ? lifts.set(f.id, s.open) : pistes.set(s.name, s.open));
    }
    const count = (m) => `${[...m.values()].filter(Boolean).length}/${m.size}`;
    $('live').textContent = `Remontées ${count(lifts)} · pistes ${count(pistes)} ouvertes · relevé ${hhmm(status.fetched)}${offline()}`;
  } catch {
    $('live').textContent = 'État des pistes indisponible';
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
map.once('idle', () => {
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
$('camsBtn').addEventListener('click', () => {
  const open = $('cams').hidden;
  $('cams').hidden = !open;
  $('camsBtn').setAttribute('aria-expanded', open);
});

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
