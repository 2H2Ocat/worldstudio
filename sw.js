/* ==========================================================================
   WorldStudio + MapBuilder Suite — 통합 오프라인 캐시 Service Worker (sw.js)
   - 아이패드(홈 화면 앱) · 안드로이드 · 오프라인 환경에서 외부 와이파이/비행기 모드 시
     기다림 없이 즉시 실행되도록 Cache-First + 백그라운드 갱신(Stale-While-Revalidate) 적용
   - /api/* 경로(Wi-Fi 실시간 동기화 API)는 캐시하지 않고 항상 네트워크 직통 처리
   ========================================================================== */

var CACHE_NAME = 'worldstudio-suite-v2';

var PRECACHE_URLS = [
  './',
  './index.html',
  './WorldStudio/index.html',
  './WorldStudio/style.css',
  './WorldStudio/core.js',
  './WorldStudio/part1-map.js',
  './WorldStudio/part2-graph.js',
  './WorldStudio/part3-codex.js',
  './WorldStudio/part4-narrative.js',
  './WorldStudio/part5-music.js',
  './WorldStudio/manifest.json',
  './WorldStudio/manifest.webmanifest',
  './WorldStudio/icons/icon-192.png',
  './WorldStudio/icons/icon-512.png',
  './WorldStudio/backgrounds/alpine-lake.jpg',
  './WorldStudio/backgrounds/glacial-sky.jpg',
  './WorldStudio/backgrounds/highland-meadow.jpg',
  './mapbuilder/index.html',
  './mapbuilder/shared/shared-style.css',
  './mapbuilder/shared/noise-math.js',
  './mapbuilder/shared/asset-pack-textures.js',
  './mapbuilder/shared/asset-pack-stamps.js',
  './mapbuilder/shared/stamp-db.js',
  './mapbuilder/shared/wsmap-bridge.js',
  './mapbuilder/shared/app-icon-192.png',
  './mapbuilder/shared/app-icon-512.png',
  './mapbuilder/TerrainBuilder/terrain.html',
  './mapbuilder/TerrainBuilder/terrain-app.js',
  './mapbuilder/TownBuilder/town.html',
  './mapbuilder/TownBuilder/town-app.js'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return Promise.all(
        PRECACHE_URLS.map(function (url) {
          return cache.add(url).catch(function () {});
        })
      );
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
          if (k !== CACHE_NAME) {
            return caches.delete(k);
          }
          return Promise.resolve();
        })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (!req || req.method !== 'GET') return;

  var url;
  try {
    url = new URL(req.url);
  } catch (_e) {
    return;
  }

  /* Wi-Fi 동기화 API 요청은 절대 캐시하지 않음 */
  if (url.pathname.indexOf('/api/') !== -1) {
    return;
  }

  event.respondWith(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.match(req, { ignoreSearch: true }).then(function (cached) {
        var fetchPromise = fetch(req)
          .then(function (netRes) {
            if (netRes && netRes.status === 200 && netRes.type !== 'opaque') {
              cache.put(req, netRes.clone()).catch(function () {});
            }
            return netRes;
          })
          .catch(function () {
            return cached;
          });

        /* 캐시가 있으면 0ms 즉시 반환하고 백그라운드에서 최신본 갱신 */
        return cached || fetchPromise;
      });
    })
  );
});
