const CACHE = 'yllas-v20';
const SHELL = ['./', 'index.html', 'app.js', 'status-source.mjs', 'manifest.webmanifest', 'icon.svg', 'icon-180.png', 'icon-512.png',
  'vendor/maplibre-gl.js', 'vendor/maplibre-gl.css', 'vendor/font/sans/0-255.pbf', 'vendor/font/sans/256-511.pbf', 'data/pistes.geojson', 'data/infra.geojson', 'data/land.geojson', 'data/trees.json', 'data/webcams.json', 'data/status.json'];
const isLive = (url) => url.includes('status.json') || url.includes('open-meteo.com');

self.addEventListener('install', (e) => e.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  // no-cache: revalidate with the server, or the 10-minute browser cache would store an old version
  await cache.addAll(SHELL.map((u) => new Request(u, { cache: 'no-cache' })));
  const tiles = await (await fetch('data/dem/index.json')).json();
  await cache.addAll(tiles.map((t) => `data/dem/${t}.png`)); // whole terrain, so the map works with no network
  self.skipWaiting();
})()));

self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || !req.url.startsWith('http')) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const fresh = () => fetch(req, { cache: 'no-cache' }).then((res) => {
      if (res.ok) cache.put(req, res.clone());
      return res;
    });
    // live data: network first, last known value when offline
    // also network first when the page asks for a forced refresh (cache: 'reload')
    if (isLive(req.url) || req.cache === 'reload') return fresh().catch(() => cache.match(req).then((r) => r ?? Response.error()));
    // everything else: cached copy at once, refreshed in the background for next time
    const hit = await cache.match(req);
    if (!hit) return fresh();
    if (!req.url.includes('/data/dem/')) e.waitUntil(fresh().catch(() => {}));
    return hit;
  })());
});
