/* ============================================================================
 * MapBuilder Suite — Offline-First Service Worker (sw.js)
 * Caches all studio HTML, CSS, JS, and bundled stamps/textures onto the device
 * so iPad / Tablet / Desktop PWA runs 100% offline like a native local app.
 * Never caches /api/* so Wi-Fi LAN Sync always talks live to the PC server.
 * ============================================================================ */
var CACHE_NAME = 'mapbuilder-suite-v2';
var PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.json',
  './shared/shared-style.css',
  './shared/noise-math.js',
  './shared/asset-pack-textures.js',
  './shared/asset-pack-stamps.js',
  './shared/stamp-db.js',
  './shared/wsmap-bridge.js',
  './shared/app-icon-192.png',
  './shared/app-icon-512.png',
  './TerrainBuilder/terrain.html',
  './TerrainBuilder/terrain-app.js',
  './TownBuilder/town.html',
  './TownBuilder/town-app.js'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.addAll(PRECACHE_URLS);
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.map(function (k) {
          if (k !== CACHE_NAME) return caches.delete(k);
        })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;

  var url = new URL(req.url);
  // Never intercept Wi-Fi LAN Sync API calls
  if (url.pathname.indexOf('/api/') !== -1) return;

  // Network-first when online (so updates on LAN or GitHub Pages appear immediately),
  // falling back to local device cache when offline!
  event.respondWith(
    fetch(req).then(function (res) {
      if (res && res.status === 200 && url.origin === self.location.origin) {
        var copy = res.clone();
        caches.open(CACHE_NAME).then(function (cache) {
          cache.put(req, copy);
        });
      }
      return res;
    }).catch(function () {
      return caches.match(req, { ignoreSearch: true }).then(function (cached) {
        return cached || caches.match('./index.html');
      });
    })
  );
});
