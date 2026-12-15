/* ==========================================================================
   WorldStudio — Core System (core.js)
   역할: 단일 전역 스토어(window.WorldCore), localStorage 자동 저장, IndexedDB 이미지 볼트,
         5대 창 전환 라우터, 공통 모달/툴팁/토스트, [+ 빠른 작성] 및 단일 JSON 입출력
   환경: 서버 없는 로컬 파일 시스템(file://) 전용 · 외부 의존성 0
   ========================================================================== */

(function (global) {
  'use strict';

  var STORAGE_KEY = 'worldstudio_state_v1';
  var REGISTRY_KEY = 'worldstudio_registry_v1';
  var WORLD_KEY_PREFIX = 'worldstudio_world_';
  var IDB_NAME = 'WorldStudioAssetDB';
  var IDB_VERSION = 1;
  var IDB_STORE = 'assets';

  var VALID_TABS = ['map', 'graph', 'codex', 'timeline', 'foreshadow', 'music'];

  /* ------------------------------------------------------------------------
     1. 내장 인라인 SVG 아이콘 사전 (외부 아이콘 폰트/CDN 배제)
     ------------------------------------------------------------------------ */
  var ICONS = {
    map: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"></polygon><line x1="8" y1="2" x2="8" y2="18"></line><line x1="16" y1="6" x2="16" y2="22"></line></svg>',
    users: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M23 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path></svg>',
    book: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path></svg>',
    clock: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"></circle><polyline points="12 7 12 12 15.5 14"></polyline></svg>',
    spark: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2l2.4 7.2L22 12l-7.6 2.8L12 22l-2.4-7.2L2 12l7.6-2.8L12 2z"></path></svg>',
    music: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg>',
    grip: '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><circle cx="9" cy="6" r="1.6"></circle><circle cx="15" cy="6" r="1.6"></circle><circle cx="9" cy="12" r="1.6"></circle><circle cx="15" cy="12" r="1.6"></circle><circle cx="9" cy="18" r="1.6"></circle><circle cx="15" cy="18" r="1.6"></circle></svg>',
    play: '<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"></polygon></svg>',
    pause: '<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor"><rect x="6" y="4" width="4" height="16" rx="1"></rect><rect x="14" y="4" width="4" height="16" rx="1"></rect></svg>',
    volume: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.5 8.5a5 5 0 0 1 0 7"></path></svg>',
    plus: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>',
    database: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="8" ry="3"></ellipse><path d="M20 12c0 1.66-3.58 3-8 3s-8-1.34-8-3"></path><path d="M4 5v14c0 1.66 3.58 3 8 3s8-1.34 8-3V5"></path></svg>',
    close: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>',
    download: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>',
    upload: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" y1="3" x2="12" y2="15"></line></svg>',
    trash: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6"></path><path d="M14 11v6"></path></svg>',
    pin: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path><circle cx="12" cy="10" r="3"></circle></svg>',
    portal: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"></circle><circle cx="12" cy="12" r="4"></circle><path d="M12 3v2M12 19v2M3 12h2M19 12h2"></path></svg>',
    search: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"></circle><line x1="20" y1="20" x2="16.2" y2="16.2"></line></svg>',
    check: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>',
    layers: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"></polygon><polyline points="2 17 12 22 22 17"></polyline><polyline points="2 12 12 17 22 12"></polyline></svg>',
    ruler: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.4 2.4 0 0 1 0-3.4l2.6-2.6a2.4 2.4 0 0 1 3.4 0z"></path><path d="m14.5 12.5 2-2M11.5 9.5l2-2M8.5 6.5l2-2M17.5 15.5l2-2"></path></svg>',
    polygon: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 3 21 9 18 20 6 20 3 9 12 3"></polygon></svg>',
    settings: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg>',
    eyedropper: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m2 22 1-1h3l9-9"></path><path d="M3 21v-3l9-9"></path><path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z"></path></svg>',
    image: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2.5"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>',
    compass: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"></circle><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"></polygon></svg>',
    wifi: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.55a11 11 0 0 1 14.08 0"></path><path d="M1.42 9a16 16 0 0 1 21.16 0"></path><path d="M8.53 16.11a6 6 0 0 1 6.95 0"></path><line x1="12" y1="20" x2="12.01" y2="20"></line></svg>',
    share: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"></circle><circle cx="6" cy="12" r="3"></circle><circle cx="18" cy="19" r="3"></circle><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line></svg>',
    copy: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>'
  };

  /* ------------------------------------------------------------------------
     2. 공통 유틸리티
     ------------------------------------------------------------------------ */
  function uid(prefix) {
    var rand = Math.random().toString(36).substring(2, 8);
    return (prefix || 'id') + '_' + Date.now().toString(36) + '_' + rand;
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatShortTime(isoStr) {
    try {
      var d = isoStr ? new Date(isoStr) : new Date();
      var hh = String(d.getHours()).padStart(2, '0');
      var mm = String(d.getMinutes()).padStart(2, '0');
      var ss = String(d.getSeconds()).padStart(2, '0');
      return hh + ':' + mm + ':' + ss;
    } catch (_e) {
      return '';
    }
  }

  function hydrateIcons(rootEl) {
    var scope = rootEl || document;
    var nodes = scope.querySelectorAll('[data-icon]');
    for (var i = 0; i < nodes.length; i++) {
      var key = nodes[i].getAttribute('data-icon');
      if (ICONS[key]) {
        nodes[i].innerHTML = ICONS[key];
      }
    }
  }

  /* ------------------------------------------------------------------------
     3. 기본 세계관 스키마 생성 및 정규화
     ------------------------------------------------------------------------ */
  function createDefaultDataPayload() {
    return {
      maps: {
        root: {
          id: 'root',
          parentMapId: null,
          parentPinId: null,
          name: '세계 지도',
          imageId: null,
          widthKm: 20000,
          heightKm: 15000,
          unit: 'km',
          gridVisible: false,
          gridCols: 20,
          gridRows: 15,
          activeLayers: {
            tectonic: true,
            climate: true,
            territory: true,
            route: true
          },
          travelModes: [
            { id: 'walk', name: '도보', kmPerDay: 30 },
            { id: 'horse', name: '기마', kmPerDay: 65 },
            { id: 'ship', name: '범선', kmPerDay: 180 }
          ]
        }
      },
      pins: [],
      zones: [],
      characters: [],
      factions: [],
      relations: [],
      clusters: [],
      codexCategories: [
        { id: 'cat_term', name: '용어', color: '#b57b28', isDefault: true },
        { id: 'cat_magic', name: '마법', color: '#8c4a27', isDefault: true },
        { id: 'cat_creature', name: '생물', color: '#9b3b2e', isDefault: true },
        { id: 'cat_ecology', name: '생태', color: '#5f7339', isDefault: true },
        { id: 'cat_culture', name: '문화', color: '#7a4c3a', isDefault: true }
      ],
      codexEntries: [],
      timelineEvents: [],
      foreshadowings: [],
      motifs: [],
      tracks: []
    };
  }

  function createDefaultAppearance() {
    return {
      bgPreset: 'alpine-lake', // 'alpine-lake' | 'glacial-sky' | 'highland-meadow' | 'sky-mist' | 'custom' | 'pure-dark'
      panelTone: 'frosted-slate', // 'frosted-slate' | 'frosted-light' | 'solid-dark'
      blurPx: 28,
      veilOpacity: 0.22,
      customBgAssetId: null,
      customBgFileName: ''
    };
  }

  function createDefaultState() {
    var now = new Date().toISOString();
    return {
      meta: {
        schemaVersion: 2,
        worldId: null,
        projectTitle: '새 판타지 세계관',
        projectSubtitle: '',
        coverColor: '#b87d2b',
        createdAt: now,
        updatedAt: now,
        activeTab: 'map',
        activeEraId: 'era_present',
        recentColors: ['#d4a853', '#6fa3eb', '#7bc490', '#e06c75', '#b48ead'],
        appearance: createDefaultAppearance(),
        entityHashes: {},
        entityUpdatedAt: {},
        deletedEntities: {}
      },
      eras: [],
      data: createDefaultDataPayload()
    };
  }

  function normalizeState(raw) {
    var base = createDefaultState();
    if (!raw || typeof raw !== 'object') return base;

    if (raw.meta && typeof raw.meta === 'object') {
      base.meta.worldId = raw.meta.worldId || null;
      base.meta.projectTitle = raw.meta.projectTitle || base.meta.projectTitle;
      base.meta.projectSubtitle = raw.meta.projectSubtitle || '';
      base.meta.coverColor = raw.meta.coverColor || '#b87d2b';
      base.meta.createdAt = raw.meta.createdAt || base.meta.createdAt;
      base.meta.updatedAt = raw.meta.updatedAt || base.meta.updatedAt;
      base.meta.activeTab = VALID_TABS.indexOf(raw.meta.activeTab) !== -1 ? raw.meta.activeTab : 'map';
      base.meta.activeEraId = raw.meta.activeEraId || 'era_present';
      if (Array.isArray(raw.meta.recentColors) && raw.meta.recentColors.length > 0) {
        base.meta.recentColors = raw.meta.recentColors.slice(0, 5);
      }
      if (raw.meta.entityHashes && typeof raw.meta.entityHashes === 'object') {
        base.meta.entityHashes = Object.assign({}, raw.meta.entityHashes);
      }
      if (raw.meta.entityUpdatedAt && typeof raw.meta.entityUpdatedAt === 'object') {
        base.meta.entityUpdatedAt = Object.assign({}, raw.meta.entityUpdatedAt);
      }
      if (raw.meta.deletedEntities && typeof raw.meta.deletedEntities === 'object') {
        base.meta.deletedEntities = Object.assign({}, raw.meta.deletedEntities);
      }
      if (raw.meta.appearance && typeof raw.meta.appearance === 'object') {
        var ra = raw.meta.appearance;
        base.meta.appearance = {
          bgPreset: ra.bgPreset || 'alpine-lake',
          panelTone: ra.panelTone || 'frosted-slate',
          blurPx: typeof ra.blurPx === 'number' ? Math.max(0, Math.min(60, ra.blurPx)) : 28,
          veilOpacity: typeof ra.veilOpacity === 'number' ? Math.max(0, Math.min(0.8, ra.veilOpacity)) : 0.22,
          customBgAssetId: ra.customBgAssetId || null,
          customBgFileName: ra.customBgFileName || ''
        };
      }
    }

    if (Array.isArray(raw.eras)) {
      base.eras = raw.eras;
    }

    var d = raw.data && typeof raw.data === 'object' ? raw.data : {};
    if (d.maps && typeof d.maps === 'object' && d.maps.root) {
      base.data.maps = d.maps;
    }
    if (Array.isArray(d.pins)) base.data.pins = d.pins;
    if (Array.isArray(d.zones)) base.data.zones = d.zones;
    if (Array.isArray(d.characters)) base.data.characters = d.characters;
    if (Array.isArray(d.factions)) base.data.factions = d.factions;
    if (Array.isArray(d.relations)) base.data.relations = d.relations;
    if (Array.isArray(d.clusters)) base.data.clusters = d.clusters;
    if (Array.isArray(d.codexCategories) && d.codexCategories.length > 0) {
      base.data.codexCategories = d.codexCategories;
    }
    if (Array.isArray(d.codexEntries)) base.data.codexEntries = d.codexEntries;
    if (Array.isArray(d.timelineEvents)) base.data.timelineEvents = d.timelineEvents;
    if (Array.isArray(d.foreshadowings)) base.data.foreshadowings = d.foreshadowings;
    if (Array.isArray(d.motifs)) base.data.motifs = d.motifs;
    if (Array.isArray(d.tracks)) base.data.tracks = d.tracks;
    if (d.mapBuilderSource && typeof d.mapBuilderSource === 'object') {
      base.data.mapBuilderSource = d.mapBuilderSource;
    }

    return base;
  }

  /* ------------------------------------------------------------------------
     4. 대용량 지도 이미지 저장용 IndexedDB 래퍼 (메모리 폴백 내장)
     ------------------------------------------------------------------------ */
  var memoryAssets = {};
  var dbPromise = null;

  function openAssetDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve) {
      if (!global.indexedDB) {
        resolve(null);
        return;
      }
      try {
        var req = global.indexedDB.open(IDB_NAME, IDB_VERSION);
        req.onupgradeneeded = function (e) {
          var db = e.target.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE);
          }
        };
        req.onsuccess = function (e) {
          resolve(e.target.result);
        };
        req.onerror = function () {
          resolve(null);
        };
      } catch (_err) {
        resolve(null);
      }
    });
    return dbPromise;
  }

  var AssetVault = {
    put: function (id, dataUrl) {
      memoryAssets[id] = dataUrl;
      return openAssetDB().then(function (db) {
        if (!db) return true;
        return new Promise(function (resolve) {
          try {
            var tx = db.transaction(IDB_STORE, 'readwrite');
            tx.objectStore(IDB_STORE).put(dataUrl, id);
            tx.oncomplete = function () { resolve(true); };
            tx.onerror = function () { resolve(false); };
          } catch (_e) {
            resolve(false);
          }
        });
      });
    },
    get: function (id) {
      if (!id) return Promise.resolve(null);
      return openAssetDB().then(function (db) {
        if (!db) return memoryAssets[id] || null;
        return new Promise(function (resolve) {
          try {
            var tx = db.transaction(IDB_STORE, 'readonly');
            var req = tx.objectStore(IDB_STORE).get(id);
            req.onsuccess = function () {
              resolve(req.result || memoryAssets[id] || null);
            };
            req.onerror = function () {
              resolve(memoryAssets[id] || null);
            };
          } catch (_e) {
            resolve(memoryAssets[id] || null);
          }
        });
      });
    },
    remove: function (id) {
      delete memoryAssets[id];
      return openAssetDB().then(function (db) {
        if (!db) return true;
        return new Promise(function (resolve) {
          try {
            var tx = db.transaction(IDB_STORE, 'readwrite');
            tx.objectStore(IDB_STORE).delete(id);
            tx.oncomplete = function () { resolve(true); };
            tx.onerror = function () { resolve(false); };
          } catch (_e) {
            resolve(false);
          }
        });
      });
    },
    getAll: function () {
      return openAssetDB().then(function (db) {
        if (!db) return Object.assign({}, memoryAssets);
        return new Promise(function (resolve) {
          try {
            var out = Object.assign({}, memoryAssets);
            var tx = db.transaction(IDB_STORE, 'readonly');
            var store = tx.objectStore(IDB_STORE);
            var cursorReq = store.openCursor();
            cursorReq.onsuccess = function (e) {
              var cursor = e.target.result;
              if (cursor) {
                out[cursor.key] = cursor.value;
                cursor.continue();
              } else {
                resolve(out);
              }
            };
            cursorReq.onerror = function () {
              resolve(out);
            };
          } catch (_e) {
            resolve(Object.assign({}, memoryAssets));
          }
        });
      });
    },
    replaceAll: function (assetMap) {
      memoryAssets = Object.assign({}, assetMap || {});
      return openAssetDB().then(function (db) {
        if (!db) return true;
        return new Promise(function (resolve) {
          try {
            var tx = db.transaction(IDB_STORE, 'readwrite');
            var store = tx.objectStore(IDB_STORE);
            store.clear();
            var keys = Object.keys(memoryAssets);
            for (var i = 0; i < keys.length; i++) {
              store.put(memoryAssets[keys[i]], keys[i]);
            }
            tx.oncomplete = function () { resolve(true); };
            tx.onerror = function () { resolve(false); };
          } catch (_e) {
            resolve(false);
          }
        });
      });
    }
  };

  /* ------------------------------------------------------------------------
     5. 이벤트 버스 & 모듈 레지스트리
     ------------------------------------------------------------------------ */
  var listeners = {};
  var modules = {};
  var isBooted = false;
  var saveTimer = null;
  var storageAvailable = true;

  function on(eventName, handler) {
    if (!listeners[eventName]) listeners[eventName] = [];
    listeners[eventName].push(handler);
  }

  function emit(eventName, payload) {
    var list = listeners[eventName];
    if (!list) return;
    for (var i = 0; i < list.length; i++) {
      try {
        list[i](payload);
      } catch (err) {
        console.error('[WorldCore Event Error]', eventName, err);
      }
    }
  }

  /* ------------------------------------------------------------------------
     6. 멀티 세계관 레지스트리 · 변경분 타임스탬프 해시 · 자동 저장
     ------------------------------------------------------------------------ */
  var state = createDefaultState();
  var activeWorldId = null;
  var screenMode = 'hub'; // 'hub' | 'studio'

  var ENTITY_ARRAY_DOMAINS = [
    'pins',
    'zones',
    'characters',
    'factions',
    'relations',
    'clusters',
    'codexCategories',
    'codexEntries',
    'timelineEvents',
    'foreshadowings',
    'motifs',
    'tracks'
  ];

  function createDefaultRegistry() {
    return {
      version: 1,
      deviceId: uid('dev'),
      worlds: [],
      deletedWorldTombstones: {},
      globalAppearance: createDefaultAppearance(),
      lanSync: {
        enabled: true,
        hubUrl: '',
        pin: '',
        lastSyncedAt: null,
        revisions: {}
      }
    };
  }

  var registry = createDefaultRegistry();

  function fastHashString(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }

  function stampWorldDiffs(targetState, customNowIso) {
    if (!targetState || !targetState.meta || !targetState.data) return;
    var nowIso = customNowIso || new Date().toISOString();
    var prevHashes = targetState.meta.entityHashes || {};
    var updatedMap = targetState.meta.entityUpdatedAt || {};
    var deletedMap = targetState.meta.deletedEntities || {};
    var nextHashes = {};
    var d = targetState.data;

    for (var di = 0; di < ENTITY_ARRAY_DOMAINS.length; di++) {
      var dom = ENTITY_ARRAY_DOMAINS[di];
      var arr = Array.isArray(d[dom]) ? d[dom] : [];
      for (var i = 0; i < arr.length; i++) {
        var it = arr[i];
        if (!it || !it.id) continue;
        var key = dom + ':' + it.id;
        var h = fastHashString(JSON.stringify(it));
        nextHashes[key] = h;
        if (prevHashes[key] === undefined) {
          if (!updatedMap[key]) {
            updatedMap[key] = it.updatedAt || it.createdAt || targetState.meta.updatedAt || nowIso;
          }
        } else if (prevHashes[key] !== h) {
          updatedMap[key] = nowIso;
        }
        if (deletedMap[key]) delete deletedMap[key];
      }
    }

    var mapObj = d.maps && typeof d.maps === 'object' ? d.maps : {};
    var mKeys = Object.keys(mapObj);
    for (var m = 0; m < mKeys.length; m++) {
      var mk = mKeys[m];
      if (!mapObj[mk]) continue;
      var mFullKey = 'maps:' + mk;
      var mh = fastHashString(JSON.stringify(mapObj[mk]));
      nextHashes[mFullKey] = mh;
      if (prevHashes[mFullKey] === undefined) {
        if (!updatedMap[mFullKey]) {
          updatedMap[mFullKey] = targetState.meta.updatedAt || nowIso;
        }
      } else if (prevHashes[mFullKey] !== mh) {
        updatedMap[mFullKey] = nowIso;
      }
      if (deletedMap[mFullKey]) delete deletedMap[mFullKey];
    }

    var oldKeys = Object.keys(prevHashes);
    for (var ok = 0; ok < oldKeys.length; ok++) {
      var oldK = oldKeys[ok];
      if (nextHashes[oldK] === undefined) {
        deletedMap[oldK] = nowIso;
      }
    }

    targetState.meta.entityHashes = nextHashes;
    targetState.meta.entityUpdatedAt = updatedMap;
    targetState.meta.deletedEntities = deletedMap;
  }

  function computeWorldSummaryCounts(worldState) {
    var d = (worldState && worldState.data) || {};
    return {
      pins: Array.isArray(d.pins) ? d.pins.length : 0,
      characters: Array.isArray(d.characters) ? d.characters.length : 0,
      factions: Array.isArray(d.factions) ? d.factions.length : 0,
      codex: Array.isArray(d.codexEntries) ? d.codexEntries.length : 0,
      timeline: Array.isArray(d.timelineEvents) ? d.timelineEvents.length : 0,
      foreshadow: Array.isArray(d.foreshadowings) ? d.foreshadowings.length : 0,
      music: (Array.isArray(d.motifs) ? d.motifs.length : 0) + (Array.isArray(d.tracks) ? d.tracks.length : 0)
    };
  }

  function hasAnyMeaningfulContent(wState) {
    if (!wState || !wState.data) return false;
    var c = computeWorldSummaryCounts(wState);
    if (c.pins + c.characters + c.factions + c.codex + c.timeline + c.foreshadow + c.music > 0) return true;
    if (Array.isArray(wState.data.zones) && wState.data.zones.length > 0) return true;
    if (wState.data.maps && wState.data.maps.root && wState.data.maps.root.imageId) return true;
    if (wState.meta && wState.meta.projectTitle && wState.meta.projectTitle !== '새 판타지 세계관') return true;
    return false;
  }

  function persistRegistry() {
    try {
      global.localStorage.setItem(REGISTRY_KEY, JSON.stringify(registry));
    } catch (_e) {}
  }

  function saveWorldStateById(worldId, worldState, skipLanPush) {
    if (!worldId || !worldState) return;
    worldState.meta.worldId = worldId;
    var nowIso = worldState.meta.updatedAt || new Date().toISOString();
    stampWorldDiffs(worldState, nowIso);

    var serialized = JSON.stringify(worldState);
    try {
      global.localStorage.setItem(WORLD_KEY_PREFIX + worldId, serialized);
      if (worldId === activeWorldId) {
        global.localStorage.setItem(STORAGE_KEY, serialized);
      }
      storageAvailable = true;
    } catch (_err) {
      /* 대용량 텍스트(>5MB)일 경우 IndexedDB 보조 볼트에 안전 저장 */
      storageAvailable = true;
    }
    AssetVault.put('__world_state__' + worldId, serialized);

    var counts = computeWorldSummaryCounts(worldState);
    var existingEntry = registry.worlds.find(function (w) { return w.id === worldId; });
    if (existingEntry) {
      existingEntry.title = worldState.meta.projectTitle || '새 판타지 세계관';
      existingEntry.subtitle = worldState.meta.projectSubtitle || '';
      existingEntry.coverColor = worldState.meta.coverColor || '#b87d2b';
      existingEntry.updatedAt = nowIso;
      existingEntry.counts = counts;
    } else {
      registry.worlds.unshift({
        id: worldId,
        title: worldState.meta.projectTitle || '새 판타지 세계관',
        subtitle: worldState.meta.projectSubtitle || '',
        coverColor: worldState.meta.coverColor || '#b87d2b',
        createdAt: worldState.meta.createdAt || nowIso,
        updatedAt: nowIso,
        counts: counts
      });
    }
    if (registry.deletedWorldTombstones && registry.deletedWorldTombstones[worldId]) {
      delete registry.deletedWorldTombstones[worldId];
    }
    if (worldState.meta.appearance) {
      registry.globalAppearance = JSON.parse(JSON.stringify(worldState.meta.appearance));
    }
    persistRegistry();

    if (!skipLanPush) {
      scheduleLanSyncPush();
    }
  }

  function readWorldStateSyncOrAsync(worldId) {
    try {
      var raw = global.localStorage.getItem(WORLD_KEY_PREFIX + worldId);
      if (raw) {
        var parsed = JSON.parse(raw);
        var norm = normalizeState(parsed);
        norm.meta.worldId = worldId;
        return Promise.resolve(norm);
      }
    } catch (_e) {}

    return AssetVault.get('__world_state__' + worldId).then(function (idbStr) {
      if (idbStr && typeof idbStr === 'string') {
        try {
          var norm2 = normalizeState(JSON.parse(idbStr));
          norm2.meta.worldId = worldId;
          return norm2;
        } catch (_e2) {}
      }
      var fresh = createDefaultState();
      fresh.meta.worldId = worldId;
      return fresh;
    });
  }

  function loadFromLocalStorage() {
    try {
      var rawReg = global.localStorage.getItem(REGISTRY_KEY);
      if (rawReg) {
        var parsedReg = JSON.parse(rawReg);
        registry = Object.assign(createDefaultRegistry(), parsedReg || {});
        if (!Array.isArray(registry.worlds)) registry.worlds = [];
        if (!registry.deletedWorldTombstones) registry.deletedWorldTombstones = {};
        if (!registry.lanSync) registry.lanSync = createDefaultRegistry().lanSync;
      } else {
        registry = createDefaultRegistry();
        /* 기존 단일 세계관 데이터가 있고 실제 작성 내용이 있으면 자동 마이그레이션 (새 기기/친구 기기는 빈 목록 유지!) */
        var rawLegacy = global.localStorage.getItem(STORAGE_KEY);
        if (rawLegacy) {
          var parsedLegacy = normalizeState(JSON.parse(rawLegacy));
          if (hasAnyMeaningfulContent(parsedLegacy)) {
            var migId = parsedLegacy.meta.worldId || uid('wld');
            parsedLegacy.meta.worldId = migId;
            saveWorldStateById(migId, parsedLegacy, true);
          }
        }
        persistRegistry();
      }

      state = createDefaultState();
      if (registry.globalAppearance) {
        state.meta.appearance = JSON.parse(JSON.stringify(registry.globalAppearance));
      }
      storageAvailable = true;
    } catch (err) {
      console.warn('[WorldCore] localStorage 접근 제한 감지 — 메모리 모드로 동작합니다.', err);
      storageAvailable = false;
      registry = createDefaultRegistry();
      state = createDefaultState();
    }
  }

  function updateSaveStatusUI(mode, customText) {
    var dot = document.getElementById('save-dot');
    var label = document.getElementById('save-status-text');
    if (!dot || !label) return;

    dot.classList.remove('is-saving', 'is-warning');
    if (mode === 'saving') {
      dot.classList.add('is-saving');
      label.textContent = customText || '자동 저장 중...';
    } else if (mode === 'warning') {
      dot.classList.add('is-warning');
      label.textContent = customText || '저장소 용량/권한 주의 (.wstudio 백업 권장)';
    } else {
      label.textContent = customText || ('자동 저장됨 · ' + formatShortTime(state.meta.updatedAt));
    }
  }

  function persistNow() {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    state.meta.updatedAt = new Date().toISOString();
    if (activeWorldId) {
      saveWorldStateById(activeWorldId, state, false);
      updateSaveStatusUI('saved');
    } else if (state.meta.appearance) {
      registry.globalAppearance = JSON.parse(JSON.stringify(state.meta.appearance));
      persistRegistry();
    }
    updateHeaderAndCounts();
    emit('state:saved', state);
  }

  function save() {
    updateSaveStatusUI('saving');
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(persistNow, 120);
  }

  /* ------------------------------------------------------------------------
     7. 창(Window) 전환 & 배지 카운트 동기화
     ------------------------------------------------------------------------ */
  function updateHeaderAndCounts() {
    var titleEl = document.getElementById('project-title-text');
    if (titleEl) {
      titleEl.textContent = state.meta.projectTitle || '새 판타지 세계관';
    }

    var eraLabelEl = document.getElementById('active-era-label');
    if (eraLabelEl) {
      var activeEraObj = Array.isArray(state.eras)
        ? state.eras.find(function (er) { return er.id === state.meta.activeEraId; })
        : null;
      eraLabelEl.textContent = activeEraObj ? activeEraObj.name : '현재 시대';
    }

    var d = state.data;
    var counts = {
      map: d.pins.length,
      graph: d.characters.length + d.factions.length,
      codex: d.codexEntries.length,
      timeline: d.timelineEvents.length,
      foreshadow: d.foreshadowings.length,
      music: (d.motifs ? d.motifs.length : 0) + (d.tracks ? d.tracks.length : 0)
    };

    var countBadges = document.querySelectorAll('[data-count-for]');
    for (var i = 0; i < countBadges.length; i++) {
      var key = countBadges[i].getAttribute('data-count-for');
      if (counts[key] !== undefined) {
        countBadges[i].textContent = String(counts[key]);
      }
    }

    var statPins = document.querySelector('[data-stat="pins"]');
    var statEntities = document.querySelector('[data-stat="entities"]');
    var statCodex = document.querySelector('[data-stat="codex"]');
    var statTimeline = document.querySelector('[data-stat="timeline"]');
    var statForeshadow = document.querySelector('[data-stat="foreshadow"]');
    var statMusic = document.querySelector('[data-stat="music"]');

    if (statPins) statPins.textContent = String(counts.map);
    if (statEntities) statEntities.textContent = String(counts.graph);
    if (statCodex) statCodex.textContent = String(counts.codex);
    if (statTimeline) statTimeline.textContent = String(counts.timeline);
    if (statForeshadow) statForeshadow.textContent = String(counts.foreshadow);
    if (statMusic) statMusic.textContent = String(counts.music);
  }

  function switchTab(tabId, skipSave) {
    if (VALID_TABS.indexOf(tabId) === -1) return;
    hideTooltip();

    state.meta.activeTab = tabId;

    var windows = document.querySelectorAll('.studio-window');
    for (var i = 0; i < windows.length; i++) {
      var isMatch = windows[i].getAttribute('data-window') === tabId;
      windows[i].classList.toggle('is-active', isMatch);
    }

    var navBtns = document.querySelectorAll('[data-tab-target]');
    for (var j = 0; j < navBtns.length; j++) {
      var btnMatch = navBtns[j].getAttribute('data-tab-target') === tabId;
      navBtns[j].classList.toggle('is-active', btnMatch);
      navBtns[j].setAttribute('aria-selected', btnMatch ? 'true' : 'false');
    }

    if (modules[tabId] && typeof modules[tabId].onActivate === 'function') {
      modules[tabId].onActivate();
    }

    emit('tab:changed', tabId);
    if (!skipSave) save();
  }

  function registerModule(tabId, moduleDef) {
    modules[tabId] = moduleDef || {};
    if (isBooted && typeof moduleDef.init === 'function') {
      var container = document.getElementById('window-' + tabId);
      moduleDef.init(container, WorldCore);
      if (state.meta.activeTab === tabId && typeof moduleDef.onActivate === 'function') {
        moduleDef.onActivate();
      }
    }
  }

  /* ------------------------------------------------------------------------
     8. 공통 모달 / 툴팁 / 토스트 UI
     ------------------------------------------------------------------------ */
  var activeModalCloseCb = null;

  function openModal(options) {
    var opts = options || {};
    var backdrop = document.getElementById('global-modal-backdrop');
    var dialog = document.getElementById('global-modal-dialog');
    var titleEl = document.getElementById('global-modal-title');
    var subEl = document.getElementById('global-modal-subtitle');
    var bodyEl = document.getElementById('global-modal-body');
    var footEl = document.getElementById('global-modal-footer');
    if (!backdrop || !dialog || !bodyEl) return;

    dialog.classList.toggle('modal-lg', opts.size === 'lg');
    dialog.classList.toggle('modal-xl', opts.size === 'xl');
    titleEl.textContent = opts.title || '상세 설정';

    if (opts.subtitle) {
      subEl.textContent = opts.subtitle;
      subEl.hidden = false;
    } else {
      subEl.textContent = '';
      subEl.hidden = true;
    }

    bodyEl.innerHTML = opts.bodyHtml || '';

    if (opts.footerHtml) {
      footEl.innerHTML = opts.footerHtml;
      footEl.hidden = false;
    } else {
      footEl.innerHTML = '';
      footEl.hidden = true;
    }

    activeModalCloseCb = typeof opts.onClose === 'function' ? opts.onClose : null;
    backdrop.hidden = false;
    hydrateIcons(dialog);

    if (typeof opts.onMount === 'function') {
      opts.onMount(dialog);
    }
  }

  function closeModal() {
    var backdrop = document.getElementById('global-modal-backdrop');
    if (!backdrop || backdrop.hidden) return;
    backdrop.hidden = true;
    if (activeModalCloseCb) {
      var cb = activeModalCloseCb;
      activeModalCloseCb = null;
      cb();
    }
  }

  function showTooltip(html, clientX, clientY) {
    var tip = document.getElementById('global-tooltip');
    if (!tip) return;
    tip.innerHTML = html;
    tip.hidden = false;

    var rect = tip.getBoundingClientRect();
    var left = Math.min(Math.max(10, clientX + 12), global.innerWidth - rect.width - 10);
    var top = Math.min(Math.max(10, clientY + 12), global.innerHeight - rect.height - 10);
    tip.style.left = left + 'px';
    tip.style.top = top + 'px';
  }

  function hideTooltip() {
    var tip = document.getElementById('global-tooltip');
    if (tip) tip.hidden = true;
  }

  function toast(message, type) {
    var wrap = document.getElementById('toast-container');
    if (!wrap) return;
    var el = document.createElement('div');
    el.className = 'toast-item' + (type ? ' is-' + type : '');
    el.textContent = message;
    wrap.appendChild(el);

    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 2800);
  }

  /* ------------------------------------------------------------------------
     9. 단일 JSON 내보내기 / 불러오기 (PC ↔ 안드로이드 ↔ 아이패드 동기화)
     ------------------------------------------------------------------------ */
  function getStorageSizeKB() {
    try {
      var str = JSON.stringify(state);
      return (new Blob([str]).size / 1024).toFixed(1);
    } catch (_e) {
      return '0.0';
    }
  }

  function collectWorldAssetIds(targetState, includeAudio) {
    var set = {};
    if (!targetState) return set;

    function addId(aid) {
      if (!aid || typeof aid !== 'string') return;
      if (aid.indexOf('__world_state__') === 0) return;
      if (includeAudio === false && aid.indexOf('aud_') === 0) return;
      set[aid] = true;
    }

    function scanPayload(d) {
      if (!d || typeof d !== 'object') return;
      var mKeys = Object.keys(d.maps || {});
      for (var i = 0; i < mKeys.length; i++) {
        var mp = d.maps[mKeys[i]];
        if (mp && mp.imageId) addId(mp.imageId);
      }
      (d.characters || []).forEach(function (c) {
        if (c.avatarAssetId) addId(c.avatarAssetId);
        (c.tmiImages || []).forEach(function (ti) {
          if (ti && ti.assetId) addId(ti.assetId);
        });
      });
      (d.codexEntries || []).forEach(function (ce) {
        (ce.bodyImages || []).forEach(function (bi) {
          if (bi && bi.assetId) addId(bi.assetId);
        });
      });
      (d.motifs || []).forEach(function (m) {
        if (m.audioAssetId) addId(m.audioAssetId);
      });
      (d.tracks || []).forEach(function (t) {
        if (t.audioAssetId) addId(t.audioAssetId);
      });
    }

    if (targetState.meta && targetState.meta.appearance && targetState.meta.appearance.customBgAssetId) {
      addId(targetState.meta.appearance.customBgAssetId);
    }
    scanPayload(targetState.data);
    (targetState.eras || []).forEach(function (er) {
      if (er && er.snapshotData) scanPayload(er.snapshotData);
    });
    return set;
  }

  function mergeWorldStates(localRaw, remoteRaw) {
    var loc = normalizeState(localRaw);
    var rem = normalizeState(remoteRaw);
    stampWorldDiffs(loc, loc.meta.updatedAt);
    stampWorldDiffs(rem, rem.meta.updatedAt);

    var locNewer = String(loc.meta.updatedAt || '') >= String(rem.meta.updatedAt || '');
    var merged = createDefaultState();

    merged.meta.worldId = loc.meta.worldId || rem.meta.worldId || uid('wld');
    merged.meta.createdAt = String(loc.meta.createdAt || '') <= String(rem.meta.createdAt || '')
      ? (loc.meta.createdAt || rem.meta.createdAt)
      : (rem.meta.createdAt || loc.meta.createdAt);
    merged.meta.updatedAt = new Date().toISOString();
    merged.meta.projectTitle = (locNewer ? loc.meta.projectTitle : rem.meta.projectTitle) || loc.meta.projectTitle || rem.meta.projectTitle;
    merged.meta.projectSubtitle = locNewer ? (loc.meta.projectSubtitle || rem.meta.projectSubtitle) : (rem.meta.projectSubtitle || loc.meta.projectSubtitle);
    merged.meta.coverColor = locNewer ? (loc.meta.coverColor || rem.meta.coverColor) : (rem.meta.coverColor || loc.meta.coverColor);
    merged.meta.activeTab = loc.meta.activeTab || 'map';
    merged.meta.activeEraId = locNewer ? loc.meta.activeEraId : rem.meta.activeEraId;
    merged.meta.recentColors = locNewer ? loc.meta.recentColors : rem.meta.recentColors;
    merged.meta.appearance = JSON.parse(JSON.stringify(locNewer ? loc.meta.appearance : rem.meta.appearance));

    /* 삭제 툼스톤 병합 (더 최근 삭제 시각 유지) */
    var mergedDeleted = Object.assign({}, loc.meta.deletedEntities || {});
    var remDel = rem.meta.deletedEntities || {};
    Object.keys(remDel).forEach(function (dk) {
      if (!mergedDeleted[dk] || String(remDel[dk]) > String(mergedDeleted[dk])) {
        mergedDeleted[dk] = remDel[dk];
      }
    });

    var locUpd = loc.meta.entityUpdatedAt || {};
    var remUpd = rem.meta.entityUpdatedAt || {};
    var mergedUpd = {};

    /* 12개 엔티티 배열 항목별 LWW 스마트 병합 */
    for (var di = 0; di < ENTITY_ARRAY_DOMAINS.length; di++) {
      var dom = ENTITY_ARRAY_DOMAINS[di];
      var lArr = Array.isArray(loc.data[dom]) ? loc.data[dom] : [];
      var rArr = Array.isArray(rem.data[dom]) ? rem.data[dom] : [];
      var lMap = {};
      var rMap = {};
      var orderIds = [];
      var seenIds = {};

      var primaryArr = locNewer ? lArr : rArr;
      var secondaryArr = locNewer ? rArr : lArr;

      for (var i = 0; i < lArr.length; i++) {
        if (lArr[i] && lArr[i].id) lMap[lArr[i].id] = lArr[i];
      }
      for (var j = 0; j < rArr.length; j++) {
        if (rArr[j] && rArr[j].id) rMap[rArr[j].id] = rArr[j];
      }
      for (var p = 0; p < primaryArr.length; p++) {
        var pid = primaryArr[p] && primaryArr[p].id;
        if (pid && !seenIds[pid]) { seenIds[pid] = true; orderIds.push(pid); }
      }
      for (var s = 0; s < secondaryArr.length; s++) {
        var sid = secondaryArr[s] && secondaryArr[s].id;
        if (sid && !seenIds[sid]) { seenIds[sid] = true; orderIds.push(sid); }
      }

      var outArr = [];
      for (var k = 0; k < orderIds.length; k++) {
        var id = orderIds[k];
        var fullK = dom + ':' + id;
        var lItem = lMap[id];
        var rItem = rMap[id];
        var lTs = locUpd[fullK] || (lItem && (lItem.updatedAt || lItem.createdAt)) || loc.meta.updatedAt || '';
        var rTs = remUpd[fullK] || (rItem && (rItem.updatedAt || rItem.createdAt)) || rem.meta.updatedAt || '';
        var delTs = mergedDeleted[fullK] || '';

        if (lItem && rItem) {
          var chosen = String(rTs) > String(lTs) ? rItem : lItem;
          outArr.push(JSON.parse(JSON.stringify(chosen)));
          mergedUpd[fullK] = String(rTs) > String(lTs) ? rTs : lTs;
          delete mergedDeleted[fullK];
        } else if (lItem && !rItem) {
          if (delTs && String(delTs) >= String(lTs)) {
            continue;
          }
          outArr.push(JSON.parse(JSON.stringify(lItem)));
          mergedUpd[fullK] = lTs;
        } else if (!lItem && rItem) {
          if (delTs && String(delTs) >= String(rTs)) {
            continue;
          }
          outArr.push(JSON.parse(JSON.stringify(rItem)));
          mergedUpd[fullK] = rTs;
        }
      }

      if (dom === 'codexCategories' && outArr.length === 0) {
        outArr = createDefaultDataPayload().codexCategories;
      }
      merged.data[dom] = outArr;
    }

    /* maps 객체 병합 */
    var mergedMaps = {};
    var lMaps = loc.data.maps || {};
    var rMaps = rem.data.maps || {};
    var allMapIds = unionStringArrays(Object.keys(lMaps), Object.keys(rMaps));
    for (var mi = 0; mi < allMapIds.length; mi++) {
      var mid = allMapIds[mi];
      var mFull = 'maps:' + mid;
      var lm = lMaps[mid];
      var rm = rMaps[mid];
      var lmTs = locUpd[mFull] || loc.meta.updatedAt || '';
      var rmTs = remUpd[mFull] || rem.meta.updatedAt || '';
      var mDelTs = mergedDeleted[mFull] || '';
      if (lm && rm) {
        mergedMaps[mid] = JSON.parse(JSON.stringify(String(rmTs) > String(lmTs) ? rm : lm));
        mergedUpd[mFull] = String(rmTs) > String(lmTs) ? rmTs : lmTs;
        delete mergedDeleted[mFull];
      } else if (lm && !rm) {
        if (mid === 'root' || !mDelTs || String(lmTs) > String(mDelTs)) {
          mergedMaps[mid] = JSON.parse(JSON.stringify(lm));
          mergedUpd[mFull] = lmTs;
        }
      } else if (!lm && rm) {
        if (mid === 'root' || !mDelTs || String(rmTs) > String(mDelTs)) {
          mergedMaps[mid] = JSON.parse(JSON.stringify(rm));
          mergedUpd[mFull] = rmTs;
        }
      }
    }
    if (!mergedMaps.root) {
      mergedMaps.root = createDefaultDataPayload().maps.root;
    }
    merged.data.maps = mergedMaps;

    if (loc.data.mapBuilderSource || rem.data.mapBuilderSource) {
      merged.data.mapBuilderSource = Object.assign(
        {},
        rem.data.mapBuilderSource || {},
        loc.data.mapBuilderSource || {}
      );
    }

    /* 시대 스냅샷(eras) 병합 */
    var eraMap = {};
    (rem.eras || []).forEach(function (er) {
      if (er && er.id) eraMap[er.id] = JSON.parse(JSON.stringify(er));
    });
    (loc.eras || []).forEach(function (er) {
      if (!er || !er.id) return;
      if (!eraMap[er.id] || String(er.updatedAt || '') >= String(eraMap[er.id].updatedAt || '')) {
        eraMap[er.id] = JSON.parse(JSON.stringify(er));
      }
    });
    merged.eras = Object.keys(eraMap).map(function (eid) { return eraMap[eid]; });
    if (!merged.eras.some(function (e) { return e.id === merged.meta.activeEraId; }) && merged.eras[0]) {
      merged.meta.activeEraId = merged.eras[0].id;
    }

    merged.meta.entityUpdatedAt = mergedUpd;
    merged.meta.deletedEntities = mergedDeleted;
    merged.meta.entityHashes = {};
    stampWorldDiffs(merged, merged.meta.updatedAt);
    return merged;
  }

  function exportWorldPackage(targetWorldId, options) {
    var opts = options || {};
    var includeAudio = opts.includeAudio !== false;
    var preferShare = Boolean(opts.preferShare);
    var wId = targetWorldId || activeWorldId;

    if (wId && wId === activeWorldId) {
      syncActiveEraSnapshot();
      persistNow();
    }

    var statePromise = wId && wId !== activeWorldId
      ? readWorldStateSyncOrAsync(wId)
      : Promise.resolve(state);

    return Promise.all([statePromise, AssetVault.getAll()]).then(function (pair) {
      var targetState = pair[0];
      var allAssets = pair[1] || {};
      var neededSet = collectWorldAssetIds(targetState, includeAudio);
      var worldAssets = {};
      Object.keys(neededSet).forEach(function (aid) {
        if (allAssets[aid]) worldAssets[aid] = allAssets[aid];
      });

      var finalWorldId = targetState.meta.worldId || wId || uid('wld');
      var payload = {
        format: 'WorldStudioProject',
        version: 2,
        exportedAt: new Date().toISOString(),
        worldId: finalWorldId,
        state: targetState,
        assets: worldAssets
      };

      var jsonStr = JSON.stringify(payload, null, 2);
      var safeTitle = safeFileName(targetState.meta.projectTitle || 'WorldStudio');
      var fileName = safeTitle + '.wstudio';
      var blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });

      /* 모바일(안드로이드 · 아이패드) 공유 시트 지원 */
      if (preferShare && typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof File === 'function') {
        try {
          var shareFile = new File([blob], fileName, { type: 'application/json' });
          if (!navigator.canShare || navigator.canShare({ files: [shareFile] })) {
            return navigator.share({
              title: targetState.meta.projectTitle || 'WorldStudio 세계관',
              text: 'WorldStudio 세계관 프로젝트 파일 (' + fileName + ')',
              files: [shareFile]
            }).then(function () {
              toast('기기 공유 시트로 .wstudio 파일을 전달했습니다.', 'success');
            }).catch(function (err) {
              if (err && err.name === 'AbortError') return;
              triggerBlobDownload(blob, fileName);
              toast('"' + fileName + '" 파일을 저장했습니다.', 'success');
            });
          }
        } catch (_shareErr) {}
      }

      triggerBlobDownload(blob, fileName);
      toast('"' + fileName + '" 세계관 통합 파일을 내보냈습니다.', 'success');
    });
  }

  function exportJSON(options) {
    return exportWorldPackage(activeWorldId, options);
  }

  function storeAssetsMerge(incomingAssets) {
    var map = incomingAssets && typeof incomingAssets === 'object' ? incomingAssets : {};
    var keys = Object.keys(map);
    if (!keys.length) return Promise.resolve(true);
    return Promise.all(
      keys.map(function (k) {
        if (!map[k]) return Promise.resolve(true);
        return AssetVault.put(k, map[k]);
      })
    );
  }

  function applyImportedWorldResolution(mode, targetWorldId, incomingState, incomingAssets) {
    return storeAssetsMerge(incomingAssets).then(function () {
      if (mode === 'new_world' || !targetWorldId) {
        var newId = !targetWorldId && incomingState.meta.worldId && !registry.worlds.some(function (w) { return w.id === incomingState.meta.worldId; })
          ? incomingState.meta.worldId
          : uid('wld');
        var cloned = normalizeState(JSON.parse(JSON.stringify(incomingState)));
        cloned.meta.worldId = newId;
        if (mode === 'new_world' && registry.worlds.some(function (w) { return w.title === cloned.meta.projectTitle; })) {
          cloned.meta.projectTitle = cloned.meta.projectTitle + ' (사본)';
        }
        cloned.meta.updatedAt = new Date().toISOString();
        saveWorldStateById(newId, cloned, false);
        openWorldById(newId);
        closeModal();
        toast('"' + cloned.meta.projectTitle + '" 세계관을 추가하고 열었습니다.', 'success');
        return;
      }

      return readWorldStateSyncOrAsync(targetWorldId).then(function (existingWorldState) {
        var baseLocal = targetWorldId === activeWorldId ? state : existingWorldState;
        var nextState = mode === 'smart'
          ? mergeWorldStates(baseLocal, incomingState)
          : normalizeState(incomingState);
        nextState.meta.worldId = targetWorldId;
        nextState.meta.updatedAt = new Date().toISOString();
        saveWorldStateById(targetWorldId, nextState, false);

        if (screenMode === 'studio' && activeWorldId === targetWorldId) {
          state = nextState;
          ensureBaselineEra();
          applyAppearanceToDOM();
          updateHeaderAndCounts();
          rerenderAllModules();
          switchTab(state.meta.activeTab || 'map', true);
        } else {
          openWorldById(targetWorldId);
        }
        closeModal();
        toast(
          mode === 'smart'
            ? '"' + nextState.meta.projectTitle + '" 세계관에 최신 변경분을 스마트 병합했습니다.'
            : '"' + nextState.meta.projectTitle + '" 세계관을 파일 내용으로 덮어썼습니다.',
          'success'
        );
        emit('state:imported', state);
      });
    });
  }

  function importJSONFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function (e) {
      try {
        var parsed = JSON.parse(String(e.target.result || ''));
        if (parsed && (parsed.format === 'WorldStudioMapBundle' || parsed.format === 'wsmap-v1')) {
          ensureActiveWorldForMapBundle(parsed).then(function () {
            return importMapBundle(parsed, { switchToMap: true });
          }).then(function () {
            closeModal();
          });
          return;
        }

        var incomingRaw = parsed && (parsed.format === 'WorldStudioProject' || parsed.format === 'WorldStudioBackup')
          ? parsed.state
          : parsed;
        if (!incomingRaw || (!incomingRaw.data && !incomingRaw.meta)) {
          throw new Error('유효하지 않은 WorldStudio 파일(.wstudio / .json) 구조입니다.');
        }

        var incomingState = normalizeState(incomingRaw);
        if (parsed.worldId && !incomingState.meta.worldId) {
          incomingState.meta.worldId = parsed.worldId;
        }
        var incomingAssets = parsed && parsed.assets && typeof parsed.assets === 'object' ? parsed.assets : {};

        /* 매칭되는 기존 세계관 탐색 */
        var matchedWorld = null;
        if (incomingState.meta.worldId) {
          matchedWorld = registry.worlds.find(function (w) { return w.id === incomingState.meta.worldId; }) || null;
        }
        if (!matchedWorld && screenMode === 'studio' && activeWorldId) {
          matchedWorld = registry.worlds.find(function (w) { return w.id === activeWorldId; }) || null;
        }
        if (!matchedWorld && incomingState.meta.projectTitle) {
          matchedWorld = registry.worlds.find(function (w) { return w.title === incomingState.meta.projectTitle; }) || null;
        }

        /* 목록 허브에서 처음 보는 세계관 파일을 열면 즉시 추가 */
        if (!matchedWorld) {
          applyImportedWorldResolution(null, null, incomingState, incomingAssets);
          return;
        }

        /* 기존 동일 세계관이 있을 때: 스마트 병합(추천) / 덮어쓰기 / 새 세계관으로 복제 선택 */
        var incCounts = computeWorldSummaryCounts(incomingState);
        openModal({
          title: '외부 세계관 파일 불러오기 방식 선택',
          subtitle: '기존 "' + matchedWorld.title + '" 세계관과 불러온 파일을 어떻게 합칠지 선택하세요.',
          bodyHtml:
            '<div class="form-stack">' +
            '  <div class="sheet-box">' +
            '    <div class="sheet-box-title"><span>불러온 파일 요약: ' + escapeHtml(incomingState.meta.projectTitle) + '</span></div>' +
            '    <div style="font-size:12px;color:var(--text-secondary);">거점 ' + incCounts.pins + ' · 인물 ' + incCounts.characters + ' · 단체 ' + incCounts.factions + ' · 사전 ' + incCounts.codex + ' · 연표 ' + incCounts.timeline + ' · 복선 ' + incCounts.foreshadow + ' · 음악 ' + incCounts.music + '</div>' +
            '  </div>' +
            '  <button type="button" class="btn btn-primary" id="btn-imp-smart" style="justify-content:flex-start;padding:11px 14px;">' +
            '    <span>1. 항목별 최신 수정본 스마트 병합 (추천 — 양쪽 기기 작업 보존)</span>' +
            '  </button>' +
            '  <button type="button" class="btn" id="btn-imp-overwrite" style="justify-content:flex-start;padding:11px 14px;">' +
            '    <span>2. 이 파일 상태로 기존 세계관 전체 덮어쓰기</span>' +
            '  </button>' +
            '  <button type="button" class="btn btn-ghost" id="btn-imp-newworld" style="justify-content:flex-start;padding:11px 14px;">' +
            '    <span>3. 기존 세계관은 그대로 두고 별도의 새 세계관으로 목록에 추가</span>' +
            '  </button>' +
            '</div>',
          footerHtml: '<button type="button" class="btn btn-ghost" data-modal-cancel>취소</button>',
          onMount: function (dlg) {
            dlg.querySelector('[data-modal-cancel]').addEventListener('click', closeModal);
            dlg.querySelector('#btn-imp-smart').addEventListener('click', function () {
              applyImportedWorldResolution('smart', matchedWorld.id, incomingState, incomingAssets);
            });
            dlg.querySelector('#btn-imp-overwrite').addEventListener('click', function () {
              applyImportedWorldResolution('overwrite', matchedWorld.id, incomingState, incomingAssets);
            });
            dlg.querySelector('#btn-imp-newworld').addEventListener('click', function () {
              applyImportedWorldResolution('new_world', matchedWorld.id, incomingState, incomingAssets);
            });
          }
        });
      } catch (err) {
        toast('파일 불러오기 실패: ' + err.message, 'error');
      }
    };
    reader.onerror = function () {
      toast('파일을 읽는 중 오류가 발생했습니다.', 'error');
    };
    reader.readAsText(file, 'utf-8');
  }

  /* ------------------------------------------------------------------------
     10. 공통 모달 화면들 (프로젝트 이름 변경 / 파일·Wi-Fi 동기화 / 빠른 작성)
     ------------------------------------------------------------------------ */
  function openProjectRenameModal() {
    openModal({
      title: '세계관 이름 · 한 줄 소개 수정',
      subtitle: '세계관 목록 카드와 상단 헤더, .wstudio 파일명에 사용되는 정보입니다.',
      bodyHtml:
        '<form id="form-rename-project" class="form-stack">' +
        '  <div class="form-group">' +
        '    <label class="form-label" for="input-project-title">세계관 제목</label>' +
        '    <input type="text" id="input-project-title" class="form-input" maxlength="60" value="' +
        escapeHtml(state.meta.projectTitle) +
        '" required />' +
        '  </div>' +
        '  <div class="form-group">' +
        '    <label class="form-label" for="input-project-sub">한 줄 소개 / 장르 메모 (선택)</label>' +
        '    <input type="text" id="input-project-sub" class="form-input" maxlength="100" value="' +
        escapeHtml(state.meta.projectSubtitle || '') +
        '" placeholder="예: 제3기 대륙 전쟁사 · 다크 판타지" />' +
        '  </div>' +
        '</form>',
      footerHtml:
        '<button type="button" class="btn btn-ghost" data-modal-cancel>취소</button>' +
        '<button type="submit" form="form-rename-project" class="btn btn-primary">저장</button>',
      onMount: function (dialog) {
        var input = dialog.querySelector('#input-project-title');
        var subIn = dialog.querySelector('#input-project-sub');
        if (input) {
          input.focus();
          input.select();
        }
        dialog.querySelector('[data-modal-cancel]').addEventListener('click', closeModal);
        dialog.querySelector('#form-rename-project').addEventListener('submit', function (ev) {
          ev.preventDefault();
          var nextTitle = (input.value || '').trim();
          if (!nextTitle) return;
          state.meta.projectTitle = nextTitle;
          state.meta.projectSubtitle = (subIn.value || '').trim();
          persistNow();
          closeModal();
          toast('세계관 정보가 저장되었습니다.', 'success');
        });
      }
    });
  }

  function openDataSyncModal() {
    syncActiveEraSnapshot();
    var d = state.data;
    openModal({
      title: '외부 파일 이동(.wstudio) · Wi-Fi 자동 동기화 · 마크다운 추출',
      subtitle: '같은 와이파이에서는 실시간 자동 동기화하고, 외부에서는 .wstudio 단일 파일로 기기 간 이동·병합합니다.',
      size: 'lg',
      bodyHtml:
        '<div class="stat-summary-bar">' +
        '  <span>지역 핀 <strong>' + d.pins.length + '</strong></span>' +
        '  <span>인물 <strong>' + d.characters.length + '</strong></span>' +
        '  <span>단체 <strong>' + d.factions.length + '</strong></span>' +
        '  <span>사전 <strong>' + d.codexEntries.length + '</strong></span>' +
        '  <span>연표·줄거리 <strong>' + d.timelineEvents.length + '</strong></span>' +
        '  <span>복선 <strong>' + d.foreshadowings.length + '</strong></span>' +
        '  <span>모티프·트랙 <strong>' + ((d.motifs ? d.motifs.length : 0) + (d.tracks ? d.tracks.length : 0)) + '</strong></span>' +
        '  <span>시대 스냅샷 <strong>' + (state.eras ? state.eras.length : 1) + '</strong></span>' +
        '  <span>텍스트 용량 <strong>' + getStorageSizeKB() + ' KB</strong></span>' +
        '</div>' +
        '<div class="sync-panel-grid">' +
        '  <div class="sync-card" style="border-color:rgba(123,196,144,0.45);background:rgba(123,196,144,0.06);">' +
        '    <h4>같은 Wi-Fi 실시간 자동 동기화</h4>' +
        '    <p>PC · 안드로이드 앱(.apk) · 아이패드가 같은 와이파이에 있을 때 최초 1회 PIN 연결 후 모든 세계관과 이미지를 자동 병합합니다.</p>' +
        '    <button type="button" id="btn-modal-open-lan-sync" class="btn btn-primary">' +
        '      <span data-icon="wifi"></span><span>Wi-Fi 동기화 설정 · PIN 확인</span>' +
        '    </button>' +
        '  </div>' +
        '  <div class="sync-card">' +
        '    <h4>외부 이동용 .wstudio 파일 내보내기</h4>' +
        '    <p>외부에서 이동하거나 친구에게 세계관을 전달할 때 지도·초상화·도판·오디오를 포함한 단일 <code>.wstudio</code> 파일로 저장·공유합니다.</p>' +
        '    <label style="display:inline-flex;align-items:center;gap:6px;font-size:11.5px;color:var(--text-secondary);cursor:pointer;">' +
        '      <input type="checkbox" id="chk-export-include-audio" checked />' +
        '      <span>첨부된 오디오 파일도 함께 포함</span>' +
        '    </label>' +
        '    <div style="display:flex;gap:6px;flex-wrap:wrap;">' +
        '      <button type="button" id="btn-modal-export-json" class="btn btn-primary btn-sm" style="flex:1 1 auto;">' +
        '        <span data-icon="download"></span><span>.wstudio 파일 저장</span>' +
        '      </button>' +
        '      <button type="button" id="btn-modal-share-wstudio" class="btn btn-sm" title="안드로이드·아이패드 공유 시트 (카톡·AirDrop·파일 앱)">' +
        '        <span data-icon="share"></span><span>기기 공유</span>' +
        '      </button>' +
        '    </div>' +
        '  </div>' +
        '  <div class="sync-card">' +
        '    <h4>외부 .wstudio / .json 파일 불러오기</h4>' +
        '    <p>외부에서 작업해 가져온 파일을 항목별 최신 수정본 기준으로 <strong>스마트 병합</strong>하거나 덮어쓰기·새 세계관으로 추가합니다.</p>' +
        '    <button type="button" id="btn-modal-import-json" class="btn">' +
        '      <span data-icon="upload"></span><span>.wstudio / .json 파일 선택</span>' +
        '    </button>' +
        '  </div>' +
        '  <div class="sync-card" style="border-color:rgba(111,163,235,0.42);background:rgba(111,163,235,0.06);">' +
        '    <h4>내장 MapBuilder 지도 제작실 &amp; 번들</h4>' +
        '    <p>앱 안에 통합 내장된 MapBuilder에서 대륙·하위 타운 지도를 제작하고 클릭 한 번으로 현재 세계관에 반영합니다.</p>' +
        '    <div style="display:flex;gap:6px;flex-wrap:wrap;">' +
        '      <button type="button" id="btn-modal-open-mapbuilder" class="btn btn-primary btn-sm hide-on-phone" style="flex:1 1 auto;">MapBuilder 열기</button>' +
        '      <button type="button" id="btn-modal-import-wsmap" class="btn btn-sm">.wsmap.json 병합</button>' +
        '      <button type="button" id="btn-modal-export-wsmap" class="btn btn-ghost btn-sm">지도 번들 저장</button>' +
        '    </div>' +
        '    <div id="sync-modal-server-exports-slot"></div>' +
        '  </div>' +
        '  <div class="sync-card" style="border-color:var(--border-accent);background:rgba(212,168,83,0.05);">' +
        '    <h4>Obsidian 마크다운(.md) 연동 추출</h4>' +
        '    <p>사전·인물·단체·지역·연표·복선의 <code>@멘션</code>을 <code>[[위키링크]]</code>로 자동 변환하여 폴더별 볼트(.zip) 또는 통합 .md로 추출합니다.</p>' +
        '    <div style="display:flex;gap:6px;flex-wrap:wrap;">' +
        '      <button type="button" id="btn-modal-export-obsidian-zip" class="btn btn-primary btn-sm" style="flex:1 1 auto;">볼트 폴더(.zip) 추출</button>' +
        '      <button type="button" id="btn-modal-export-obsidian-md" class="btn btn-sm">통합 .md 추출</button>' +
        '    </div>' +
        '  </div>' +
        '  <div class="sync-card">' +
        '    <h4>현재 세계관 비우기</h4>' +
        '    <p>현재 열려 있는 이 세계관의 내용만 초기 빈 상태로 비웁니다. (다른 세계관은 유지됩니다.)</p>' +
        '    <button type="button" id="btn-modal-reset-world" class="btn btn-danger">' +
        '      <span data-icon="trash"></span><span>현재 세계관 내용 비우기</span>' +
        '    </button>' +
        '  </div>' +
        '</div>',
      footerHtml: '<button type="button" class="btn btn-ghost" data-modal-cancel>닫기</button>',
      onMount: function (dialog) {
        dialog.querySelector('[data-modal-cancel]').addEventListener('click', closeModal);
        dialog.querySelector('#btn-modal-open-lan-sync').addEventListener('click', function () {
          closeModal();
          openLanSyncModal();
        });
        dialog.querySelector('#btn-modal-export-json').addEventListener('click', function () {
          var audChk = dialog.querySelector('#chk-export-include-audio');
          exportWorldPackage(activeWorldId, { includeAudio: !audChk || audChk.checked, preferShare: false });
        });
        dialog.querySelector('#btn-modal-share-wstudio').addEventListener('click', function () {
          var audChk = dialog.querySelector('#chk-export-include-audio');
          exportWorldPackage(activeWorldId, { includeAudio: !audChk || audChk.checked, preferShare: true });
        });
        dialog.querySelector('#btn-modal-import-json').addEventListener('click', function () {
          var fileInput = document.getElementById('hidden-json-file-input');
          if (fileInput) {
            fileInput.value = '';
            fileInput.click();
          }
        });
        dialog.querySelector('#btn-modal-import-wsmap').addEventListener('click', function () {
          promptImportMapBundleFile();
        });
        dialog.querySelector('#btn-modal-export-wsmap').addEventListener('click', function () {
          exportMapBundle();
        });
        dialog.querySelector('#btn-modal-open-mapbuilder').addEventListener('click', function () {
          closeModal();
          openMapBuilderWindow();
        });
        mountServerExportsWidget(dialog.querySelector('#sync-modal-server-exports-slot'));
        dialog.querySelector('#btn-modal-export-obsidian-zip').addEventListener('click', function () {
          exportObsidianVaultZip();
        });
        dialog.querySelector('#btn-modal-export-obsidian-md').addEventListener('click', function () {
          exportObsidianSingleMd();
        });
        dialog.querySelector('#btn-modal-reset-world').addEventListener('click', function () {
          if (!global.confirm('정말 현재 열려 있는 세계관의 내용을 초기 상태로 비우시겠습니까?')) {
            return;
          }
          var keepId = activeWorldId;
          var keepTitle = state.meta.projectTitle;
          var keepSub = state.meta.projectSubtitle;
          var keepColor = state.meta.coverColor;
          var keepApp = state.meta.appearance;
          state = createDefaultState();
          state.meta.worldId = keepId;
          state.meta.projectTitle = keepTitle;
          state.meta.projectSubtitle = keepSub;
          state.meta.coverColor = keepColor;
          state.meta.appearance = keepApp;
          ensureBaselineEra();
          applyAppearanceToDOM();
          persistNow();
          rerenderAllModules();
          switchTab('map', true);
          closeModal();
          toast('현재 세계관이 초기 빈 상태로 비워졌습니다.');
        });
      }
    });
  }

  /* ------------------------------------------------------------------------
     10-A. 공통 검색·4행 스크롤·신규 확인 선택기 (WorldCore.mountSmartPicker)
     - 기존 등록된 항목 목록을 최대 4행 높이(스크롤)로 노출 + 실시간 검색 필터
     - 목록에 없는 새 항목 추가 시 간단한 확인 프롬프트를 거쳐 생성
     ------------------------------------------------------------------------ */
  function collectUniqueValues(list, fieldOrFn, defaults) {
    var seen = {};
    var out = [];
    function addVal(v) {
      var trimmed = v === null || v === undefined ? '' : String(v).trim();
      if (!trimmed) return;
      var key = trimmed.toLowerCase();
      if (!seen[key]) {
        seen[key] = true;
        out.push(trimmed);
      }
    }
    if (Array.isArray(defaults)) {
      for (var d = 0; d < defaults.length; d++) addVal(defaults[d]);
    }
    if (Array.isArray(list)) {
      for (var i = 0; i < list.length; i++) {
        var raw = typeof fieldOrFn === 'function' ? fieldOrFn(list[i]) : list[i][fieldOrFn];
        if (Array.isArray(raw)) {
          for (var j = 0; j < raw.length; j++) addVal(raw[j]);
        } else {
          addVal(raw);
        }
      }
    }
    return out;
  }

  function mountSmartPicker(container, options) {
    if (!container) return { getSelected: function () { return []; } };
    var opts = options || {};
    var multiple = opts.multiple !== false;
    var allowCreate = opts.allowCreate !== false;
    var entityLabel = opts.entityLabel || '항목';
    var selected = Array.isArray(opts.selected)
      ? opts.selected.slice()
      : opts.selected
        ? [opts.selected]
        : [];
    var customCreatedItems = [];
    var pendingCreateName = null;
    var query = '';

    function resolveItems() {
      var base = typeof opts.getItems === 'function' ? opts.getItems() : (opts.items || []);
      var merged = base.slice();
      for (var i = 0; i < customCreatedItems.length; i++) {
        var c = customCreatedItems[i];
        var exists = false;
        for (var j = 0; j < merged.length; j++) {
          if (merged[j].id === c.id) {
            exists = true;
            break;
          }
        }
        if (!exists) merged.push(c);
      }
      return merged;
    }

    container.innerHTML =
      '<div class="smart-picker">' +
      '  <div class="smart-picker-chips" data-sp-chips hidden></div>' +
      '  <div class="smart-picker-search-wrap">' +
      '    <span class="smart-picker-search-icon">' + ICONS.search + '</span>' +
      '    <input type="text" class="smart-picker-search" data-sp-search placeholder="' +
      escapeHtml(opts.placeholder || '기존 목록 검색 또는 새 항목 입력...') +
      '" />' +
      '    <button type="button" class="smart-picker-clear" data-sp-clear hidden title="검색어 지우기">&times;</button>' +
      '  </div>' +
      '  <div class="smart-picker-list" data-sp-list></div>' +
      '  <div data-sp-create-slot></div>' +
      '</div>';

    var chipsEl = container.querySelector('[data-sp-chips]');
    var searchEl = container.querySelector('[data-sp-search]');
    var clearBtn = container.querySelector('[data-sp-clear]');
    var listEl = container.querySelector('[data-sp-list]');
    var createSlot = container.querySelector('[data-sp-create-slot]');

    function notifyChange() {
      if (typeof opts.onChange === 'function') {
        opts.onChange(multiple ? selected.slice() : (selected[0] || ''));
      }
    }

    function renderChips(items) {
      if (!selected.length) {
        chipsEl.hidden = true;
        chipsEl.innerHTML = '';
        return;
      }
      var itemMap = {};
      for (var i = 0; i < items.length; i++) itemMap[items[i].id] = items[i];
      chipsEl.hidden = false;
      chipsEl.innerHTML = selected
        .map(function (id) {
          var label = itemMap[id] ? itemMap[id].label : id;
          return (
            '<span class="smart-chip">' +
            '  <span>' + escapeHtml(label) + '</span>' +
            '  <button type="button" class="smart-chip-remove" data-sp-remove="' +
            escapeHtml(id) +
            '" aria-label="제거">&times;</button>' +
            '</span>'
          );
        })
        .join('');

      var remBtns = chipsEl.querySelectorAll('[data-sp-remove]');
      for (var r = 0; r < remBtns.length; r++) {
        remBtns[r].addEventListener('click', function (ev) {
          var targetId = ev.currentTarget.getAttribute('data-sp-remove');
          selected = selected.filter(function (x) { return x !== targetId; });
          renderAll();
          notifyChange();
        });
      }
    }

    function renderListAndCreate(items) {
      var trimmed = query.trim();
      var lowerQ = trimmed.toLowerCase();
      clearBtn.hidden = !query.length;

      var filtered = items.filter(function (it) {
        if (!lowerQ) return true;
        var l = String(it.label || '').toLowerCase();
        var s = String(it.sublabel || '').toLowerCase();
        return l.indexOf(lowerQ) !== -1 || s.indexOf(lowerQ) !== -1;
      });

      if (!filtered.length) {
        listEl.innerHTML =
          '<div class="smart-picker-empty">' +
          (items.length === 0
            ? '등록된 ' + escapeHtml(entityLabel) + ' 목록이 아직 없습니다.'
            : '일치하는 검색 결과가 없습니다.') +
          '</div>';
      } else {
        listEl.innerHTML = filtered
          .map(function (it) {
            var isSel = selected.indexOf(it.id) !== -1;
            var dotHtml = it.color
              ? '<span class="smart-picker-opt-dot" style="background:' + escapeHtml(it.color) + '"></span>'
              : '';
            var subHtml = it.sublabel
              ? '<span>' + escapeHtml(it.sublabel) + '</span>'
              : '';
            return (
              '<button type="button" class="smart-picker-option' +
              (isSel ? ' is-selected' : '') +
              '" data-sp-opt="' +
              escapeHtml(it.id) +
              '">' +
              '  <span class="smart-picker-opt-main">' +
              dotHtml +
              '    <span class="smart-picker-opt-label">' + escapeHtml(it.label) + '</span>' +
              '  </span>' +
              '  <span class="smart-picker-opt-meta">' +
              subHtml +
              (isSel ? ICONS.check : '') +
              '  </span>' +
              '</button>'
            );
          })
          .join('');

        var optBtns = listEl.querySelectorAll('[data-sp-opt]');
        for (var i = 0; i < optBtns.length; i++) {
          optBtns[i].addEventListener('click', function (ev) {
            var id = ev.currentTarget.getAttribute('data-sp-opt');
            var idx = selected.indexOf(id);
            if (multiple) {
              if (idx !== -1) selected.splice(idx, 1);
              else selected.push(id);
            } else {
              if (idx !== -1 && opts.allowEmpty !== false) selected = [];
              else selected = [id];
            }
            pendingCreateName = null;
            renderAll();
            notifyChange();
          });
        }
      }

      var exactExists = false;
      if (trimmed) {
        for (var k = 0; k < items.length; k++) {
          if (String(items[k].label || '').trim().toLowerCase() === lowerQ) {
            exactExists = true;
            break;
          }
        }
      }

      if (!allowCreate || !trimmed || exactExists) {
        pendingCreateName = null;
        createSlot.innerHTML = '';
        return;
      }

      if (pendingCreateName === trimmed) {
        createSlot.innerHTML =
          '<div class="smart-picker-confirm">' +
          '  <span>새 ' + escapeHtml(entityLabel) + ' <strong>"' + escapeHtml(trimmed) + '"</strong>을(를) 새로 만들까요?</span>' +
          '  <span class="smart-picker-confirm-actions">' +
          '    <button type="button" class="btn btn-primary btn-sm" data-sp-confirm-yes>새로 만들기</button>' +
          '    <button type="button" class="btn btn-ghost btn-sm" data-sp-confirm-no>취소</button>' +
          '  </span>' +
          '</div>';

        createSlot.querySelector('[data-sp-confirm-no]').addEventListener('click', function () {
          pendingCreateName = null;
          renderListAndCreate(resolveItems());
        });

        createSlot.querySelector('[data-sp-confirm-yes]').addEventListener('click', function () {
          var created = typeof opts.onCreate === 'function'
            ? opts.onCreate(trimmed)
            : { id: trimmed, label: trimmed };
          if (!created) return;
          customCreatedItems.push(created);
          if (multiple) {
            if (selected.indexOf(created.id) === -1) selected.push(created.id);
          } else {
            selected = [created.id];
          }
          query = '';
          searchEl.value = '';
          pendingCreateName = null;
          renderAll();
          notifyChange();
          toast('새 ' + entityLabel + ' "' + created.label + '" 생성 완료', 'success');
        });
      } else {
        createSlot.innerHTML =
          '<button type="button" class="smart-picker-create-btn" data-sp-ask-create>' +
          '  <span>+ "' + escapeHtml(trimmed) + '" 새로 만들기</span>' +
          '  <span>신규 추가</span>' +
          '</button>';

        createSlot.querySelector('[data-sp-ask-create]').addEventListener('click', function () {
          pendingCreateName = trimmed;
          renderListAndCreate(resolveItems());
        });
      }
    }

    function renderAll() {
      var items = resolveItems();
      renderChips(items);
      renderListAndCreate(items);
    }

    searchEl.addEventListener('input', function () {
      query = searchEl.value || '';
      pendingCreateName = null;
      renderListAndCreate(resolveItems());
    });

    searchEl.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') {
        var trimmed = (searchEl.value || '').trim();
        if (!trimmed) return;
        ev.preventDefault();
        var items = resolveItems();
        var exact = null;
        for (var i = 0; i < items.length; i++) {
          if (String(items[i].label || '').trim().toLowerCase() === trimmed.toLowerCase()) {
            exact = items[i];
            break;
          }
        }
        if (exact) {
          if (multiple) {
            if (selected.indexOf(exact.id) === -1) selected.push(exact.id);
          } else {
            selected = [exact.id];
          }
          query = '';
          searchEl.value = '';
          renderAll();
          notifyChange();
        } else if (allowCreate) {
          pendingCreateName = trimmed;
          renderListAndCreate(items);
        }
      }
    });

    clearBtn.addEventListener('click', function () {
      query = '';
      searchEl.value = '';
      pendingCreateName = null;
      renderListAndCreate(resolveItems());
      searchEl.focus();
    });

    renderAll();

    return {
      getSelected: function () {
        return multiple ? selected.slice() : (selected[0] || '');
      },
      setSelected: function (next) {
        selected = Array.isArray(next) ? next.slice() : (next ? [next] : []);
        renderAll();
      },
      refresh: renderAll
    };
  }

  /* ------------------------------------------------------------------------
     10-B. 공통 스튜디오 색상 선택기 (WorldCore.mountColorPicker)
     - ① 2D 채도·명도 사각형 + ② 포인터 + ③ 세로 Hue 스펙트럼 바
     - ④ 새 색 / ⑤ 현재 색 비교 + ⑥ R·G·B·# 입력 + ⑦ 스포이드
     - 우측 [확인] 클릭 시에만 색상 확정 및 ⑧ 최근 선택한 색상(최대 5개)에 추가
     ------------------------------------------------------------------------ */
  function normalizeHexColor(hex, fallback) {
    var s = String(hex || '').trim().toLowerCase();
    if (s && s.charAt(0) !== '#') s = '#' + s;
    if (/^#[0-9a-f]{6}$/.test(s)) return s;
    if (/^#[0-9a-f]{3}$/.test(s)) {
      return '#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3];
    }
    return fallback || '#d4a853';
  }

  function hexToRgb(hex) {
    var clean = normalizeHexColor(hex, '#d4a853').slice(1);
    return {
      r: parseInt(clean.slice(0, 2), 16) || 0,
      g: parseInt(clean.slice(2, 4), 16) || 0,
      b: parseInt(clean.slice(4, 6), 16) || 0
    };
  }

  function rgbToHex(r, g, b) {
    var rr = Math.max(0, Math.min(255, Math.round(Number(r) || 0)));
    var gg = Math.max(0, Math.min(255, Math.round(Number(g) || 0)));
    var bb = Math.max(0, Math.min(255, Math.round(Number(b) || 0)));
    return (
      '#' +
      rr.toString(16).padStart(2, '0') +
      gg.toString(16).padStart(2, '0') +
      bb.toString(16).padStart(2, '0')
    );
  }

  function hsvToHex(h, s, v) {
    var hh = ((Number(h) % 360) + 360) % 360;
    var ss = Math.max(0, Math.min(1, Number(s)));
    var vv = Math.max(0, Math.min(1, Number(v)));
    var c = vv * ss;
    var x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
    var m = vv - c;
    var r1 = 0, g1 = 0, b1 = 0;

    if (hh < 60) { r1 = c; g1 = x; b1 = 0; }
    else if (hh < 120) { r1 = x; g1 = c; b1 = 0; }
    else if (hh < 180) { r1 = 0; g1 = c; b1 = x; }
    else if (hh < 240) { r1 = 0; g1 = x; b1 = c; }
    else if (hh < 300) { r1 = x; g1 = 0; b1 = c; }
    else { r1 = c; g1 = 0; b1 = x; }

    return rgbToHex((r1 + m) * 255, (g1 + m) * 255, (b1 + m) * 255);
  }

  function hexToHsv(hex, preserveHue) {
    var rgb = hexToRgb(hex);
    var r = rgb.r / 255;
    var g = rgb.g / 255;
    var b = rgb.b / 255;
    var max = Math.max(r, g, b);
    var min = Math.min(r, g, b);
    var d = max - min;
    var h = typeof preserveHue === 'number' ? preserveHue : 0;
    if (d > 0.00001) {
      if (max === r) h = ((g - b) / d) % 6;
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h = h * 60;
      if (h < 0) h += 360;
    }
    var s = max === 0 ? 0 : d / max;
    var v = max;
    return { h: h, s: s, v: v };
  }

  function rememberRecentColor(hex) {
    var norm = normalizeHexColor(hex);
    if (!Array.isArray(state.meta.recentColors)) {
      state.meta.recentColors = ['#d4a853', '#6fa3eb', '#7bc490', '#e06c75', '#b48ead'];
    }
    state.meta.recentColors = [norm]
      .concat(
        state.meta.recentColors.filter(function (c) {
          return normalizeHexColor(c) !== norm;
        })
      )
      .slice(0, 5);
    save();
    return state.meta.recentColors;
  }

  function sampleColorFromElementAtPoint(el, clientX, clientY) {
    if (!el) return null;
    var rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return null;
    if (el.tagName === 'CANVAS') {
      try {
        var cx = Math.floor(((clientX - rect.left) / rect.width) * el.width);
        var cy = Math.floor(((clientY - rect.top) / rect.height) * el.height);
        var cctx = el.getContext('2d');
        var px = cctx.getImageData(
          Math.max(0, Math.min(el.width - 1, cx)),
          Math.max(0, Math.min(el.height - 1, cy)),
          1,
          1
        ).data;
        if (px[3] > 10) {
          return rgbToHex(px[0], px[1], px[2]);
        }
      } catch (_e) {}
    } else if (el.tagName === 'IMG' && el.complete && el.naturalWidth > 0) {
      try {
        var tmp = document.createElement('canvas');
        tmp.width = 1;
        tmp.height = 1;
        var tctx = tmp.getContext('2d');
        var ix = Math.floor(((clientX - rect.left) / rect.width) * el.naturalWidth);
        var iy = Math.floor(((clientY - rect.top) / rect.height) * el.naturalHeight);
        tctx.drawImage(
          el,
          Math.max(0, Math.min(el.naturalWidth - 1, ix)),
          Math.max(0, Math.min(el.naturalHeight - 1, iy)),
          1,
          1,
          0,
          0,
          1,
          1
        );
        var ipx = tctx.getImageData(0, 0, 1, 1).data;
        return rgbToHex(ipx[0], ipx[1], ipx[2]);
      } catch (_e) {}
    }
    return null;
  }

  var RESET_ICON_SVG =
    '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"></path><polyline points="3 3 3 8 8 8"></polyline></svg>';

  function mountColorPicker(container, options) {
    if (!container) return { getValue: function () { return '#d4a853'; } };
    var opts = options || {};
    var committedHex = normalizeHexColor(opts.value, '#d4a853');
    var draftHex = committedHex;
    var hsv = hexToHsv(draftHex, 45);
    var inAppEyedropperActive = false;
    var cleanupEyedropper = null;

    var SV_SIZE = 160;
    var HUE_W = 20;
    var HUE_H = 160;
    var dpr = Math.min(global.devicePixelRatio || 1, 2);

    container.innerHTML =
      '<div class="wc-color-picker">' +
      '  <div class="wc-cp-top">' +
      '    <div class="wc-sv-wrap">' +
      '      <canvas class="wc-sv-canvas" data-cp-sv></canvas>' +
      '    </div>' +
      '    <div class="wc-hue-wrap">' +
      '      <canvas class="wc-hue-canvas" data-cp-hue></canvas>' +
      '    </div>' +
      '    <div class="wc-mid-col">' +
      '      <div class="wc-compare-wrap">' +
      '        <div class="wc-compare-swatch-box">' +
      '          <div class="wc-swatch-new" data-cp-sw-new title="새 색"></div>' +
      '          <div class="wc-swatch-cur" data-cp-sw-cur title="현재 색 (클릭 시 새 색을 현재 색으로 되돌림)"></div>' +
      '        </div>' +
      '        <div class="wc-compare-labels">' +
      '          <span>새 색</span>' +
      '          <span>현재 색</span>' +
      '        </div>' +
      '      </div>' +
      '      <div class="wc-channel-stack">' +
      '        <div class="wc-rgb-row"><span class="wc-ch-label">R</span><input type="number" min="0" max="255" class="wc-rgb-input" data-cp-r /></div>' +
      '        <div class="wc-rgb-row"><span class="wc-ch-label">G</span><input type="number" min="0" max="255" class="wc-rgb-input" data-cp-g /></div>' +
      '        <div class="wc-rgb-row"><span class="wc-ch-label">B</span><input type="number" min="0" max="255" class="wc-rgb-input" data-cp-b /></div>' +
      '        <div class="wc-hex-eye-row">' +
      '          <span class="wc-ch-label">#</span>' +
      '          <input type="text" maxlength="7" class="wc-hex6-input" data-cp-hex aria-label="HEX 코드" />' +
      '          <button type="button" class="wc-eye-square-btn" data-cp-eye title="스포이드로 색상 추출">' + ICONS.eyedropper + '</button>' +
      '        </div>' +
      '      </div>' +
      '    </div>' +
      '    <div class="wc-confirm-col">' +
      '      <button type="button" class="wc-cp-confirm-btn" data-cp-confirm>확인</button>' +
      '      <button type="button" class="wc-cp-cancel-btn" data-cp-cancel>취소</button>' +
      '    </div>' +
      '  </div>' +
      '  <div class="wc-eyedropper-hint" data-cp-hint hidden>화면에 있는 이미지나 캔버스를 클릭해 색상을 추출하세요.</div>' +
      '  <div class="wc-recent-bar">' +
      '    <div class="wc-recent-left">' +
      '      <span class="wc-recent-label">최근 선택한 색상</span>' +
      '      <div class="wc-recent-swatches" data-cp-recent></div>' +
      '    </div>' +
      '    <button type="button" class="wc-reset-square-btn" data-cp-reset title="새 색을 현재 색으로 초기화">' + RESET_ICON_SVG + '</button>' +
      '  </div>' +
      '</div>';

    var svCanvas = container.querySelector('[data-cp-sv]');
    var hueCanvas = container.querySelector('[data-cp-hue]');
    svCanvas.width = SV_SIZE * dpr;
    svCanvas.height = SV_SIZE * dpr;
    hueCanvas.width = HUE_W * dpr;
    hueCanvas.height = HUE_H * dpr;

    var svCtx = svCanvas.getContext('2d');
    var hueCtx = hueCanvas.getContext('2d');

    var swNewEl = container.querySelector('[data-cp-sw-new]');
    var swCurEl = container.querySelector('[data-cp-sw-cur]');
    var rInput = container.querySelector('[data-cp-r]');
    var gInput = container.querySelector('[data-cp-g]');
    var bInput = container.querySelector('[data-cp-b]');
    var hexInput = container.querySelector('[data-cp-hex]');
    var eyeBtn = container.querySelector('[data-cp-eye]');
    var confirmBtn = container.querySelector('[data-cp-confirm]');
    var cancelBtn = container.querySelector('[data-cp-cancel]');
    var resetBtn = container.querySelector('[data-cp-reset]');
    var hintEl = container.querySelector('[data-cp-hint]');
    var recentWrap = container.querySelector('[data-cp-recent]');

    function drawSVSquare() {
      svCtx.save();
      svCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      svCtx.clearRect(0, 0, SV_SIZE, SV_SIZE);

      /* 바탕 순색 Hue */
      svCtx.fillStyle = hsvToHex(hsv.h, 1, 1);
      svCtx.fillRect(0, 0, SV_SIZE, SV_SIZE);

      /* 가로 채도 그라데이션 (좌측 흰색 -> 우측 투명) */
      var gradWhite = svCtx.createLinearGradient(0, 0, SV_SIZE, 0);
      gradWhite.addColorStop(0, '#ffffff');
      gradWhite.addColorStop(1, 'rgba(255, 255, 255, 0)');
      svCtx.fillStyle = gradWhite;
      svCtx.fillRect(0, 0, SV_SIZE, SV_SIZE);

      /* 세로 명도 그라데이션 (상단 투명 -> 하단 검정) */
      var gradBlack = svCtx.createLinearGradient(0, 0, 0, SV_SIZE);
      gradBlack.addColorStop(0, 'rgba(0, 0, 0, 0)');
      gradBlack.addColorStop(1, '#000000');
      svCtx.fillStyle = gradBlack;
      svCtx.fillRect(0, 0, SV_SIZE, SV_SIZE);

      /* ② 포인터 링 */
      var px = hsv.s * SV_SIZE;
      var py = (1 - hsv.v) * SV_SIZE;
      svCtx.beginPath();
      svCtx.arc(px, py, 6.5, 0, Math.PI * 2);
      svCtx.lineWidth = 2;
      svCtx.strokeStyle = 'rgba(0, 0, 0, 0.72)';
      svCtx.stroke();

      svCtx.beginPath();
      svCtx.arc(px, py, 5.2, 0, Math.PI * 2);
      svCtx.lineWidth = 1.8;
      svCtx.strokeStyle = '#ffffff';
      svCtx.stroke();

      svCtx.restore();
    }

    function drawHueBar() {
      hueCtx.save();
      hueCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      hueCtx.clearRect(0, 0, HUE_W, HUE_H);

      /* ③ 세로 레인보우 바 (상단 360° -> 하단 0°) */
      var hGrad = hueCtx.createLinearGradient(0, 0, 0, HUE_H);
      hGrad.addColorStop(0, '#ff0000');
      hGrad.addColorStop(1 / 6, '#ff00ff');
      hGrad.addColorStop(2 / 6, '#0000ff');
      hGrad.addColorStop(3 / 6, '#00ffff');
      hGrad.addColorStop(4 / 6, '#00ff00');
      hGrad.addColorStop(5 / 6, '#ffff00');
      hGrad.addColorStop(1, '#ff0000');
      hueCtx.fillStyle = hGrad;
      hueCtx.fillRect(0, 0, HUE_W, HUE_H);

      var ty = Math.max(6, Math.min(HUE_H - 6, (1 - hsv.h / 360) * HUE_H));
      hueCtx.beginPath();
      hueCtx.arc(HUE_W / 2, ty, 6.5, 0, Math.PI * 2);
      hueCtx.fillStyle = hsvToHex(hsv.h, 1, 1);
      hueCtx.fill();
      hueCtx.lineWidth = 2;
      hueCtx.strokeStyle = '#ffffff';
      hueCtx.stroke();

      hueCtx.restore();
    }

    function syncReadoutsFromDraft(skipActiveField) {
      swNewEl.style.background = draftHex;
      swCurEl.style.background = committedHex;

      var rgb = hexToRgb(draftHex);
      if (skipActiveField !== 'rgb') {
        rInput.value = String(rgb.r);
        gInput.value = String(rgb.g);
        bInput.value = String(rgb.b);
      }
      if (skipActiveField !== 'hex') {
        hexInput.value = draftHex.slice(1);
      }

      confirmBtn.classList.toggle('has-unconfirmed', draftHex !== committedHex);
      drawSVSquare();
      drawHueBar();
    }

    function renderRecentSwatches() {
      var list = Array.isArray(state.meta.recentColors)
        ? state.meta.recentColors.slice(0, 5)
        : ['#d4a853', '#6fa3eb', '#7bc490', '#e06c75', '#b48ead'];

      recentWrap.innerHTML = list
        .map(function (c) {
          var norm = normalizeHexColor(c);
          var isSel = norm === committedHex;
          return (
            '<button type="button" class="wc-recent-btn' +
            (isSel ? ' is-selected' : '') +
            '" style="background:' + norm + '" data-cp-rec="' + norm + '" title="' + norm + '"></button>'
          );
        })
        .join('');

      var rBtns = recentWrap.querySelectorAll('[data-cp-rec]');
      for (var i = 0; i < rBtns.length; i++) {
        rBtns[i].addEventListener('click', function (ev) {
          /* 최근 색상 클릭 시 새 색(draft)에 올리며, [확인] 시 최종 확정 */
          draftHex = normalizeHexColor(ev.currentTarget.getAttribute('data-cp-rec'));
          hsv = hexToHsv(draftHex, hsv.h);
          syncReadoutsFromDraft(null);
        });
      }
    }

    /* ① SV 사각형 드래그 (드래그 중에는 새 색만 변경, 최근 색상에는 미추가) */
    function pickSV(clientX, clientY) {
      var rect = svCanvas.getBoundingClientRect();
      var sx = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      var sy = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
      hsv.s = sx;
      hsv.v = 1 - sy;
      draftHex = hsvToHex(hsv.h, hsv.s, hsv.v);
      syncReadoutsFromDraft(null);
    }

    var draggingSV = false;
    svCanvas.addEventListener('pointerdown', function (ev) {
      ev.preventDefault();
      try { svCanvas.setPointerCapture(ev.pointerId); } catch (_e) {}
      draggingSV = true;
      pickSV(ev.clientX, ev.clientY);
    });
    svCanvas.addEventListener('pointermove', function (ev) {
      if (draggingSV) pickSV(ev.clientX, ev.clientY);
    });
    svCanvas.addEventListener('pointerup', function () { draggingSV = false; });
    svCanvas.addEventListener('pointercancel', function () { draggingSV = false; });

    /* ③ 세로 Hue 바 드래그 */
    function pickHue(clientY) {
      var rect = hueCanvas.getBoundingClientRect();
      var ratio = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
      hsv.h = (1 - ratio) * 360;
      draftHex = hsvToHex(hsv.h, hsv.s, hsv.v);
      syncReadoutsFromDraft(null);
    }

    var draggingHue = false;
    hueCanvas.addEventListener('pointerdown', function (ev) {
      ev.preventDefault();
      try { hueCanvas.setPointerCapture(ev.pointerId); } catch (_e) {}
      draggingHue = true;
      pickHue(ev.clientY);
    });
    hueCanvas.addEventListener('pointermove', function (ev) {
      if (draggingHue) pickHue(ev.clientY);
    });
    hueCanvas.addEventListener('pointerup', function () { draggingHue = false; });
    hueCanvas.addEventListener('pointercancel', function () { draggingHue = false; });

    /* ⑥ R, G, B 및 # 입력 동기화 (확인은 [확인] 버튼 클릭 시) */
    function onRgbChange() {
      var rr = Math.max(0, Math.min(255, parseInt(rInput.value, 10) || 0));
      var gg = Math.max(0, Math.min(255, parseInt(gInput.value, 10) || 0));
      var bb = Math.max(0, Math.min(255, parseInt(bInput.value, 10) || 0));
      draftHex = rgbToHex(rr, gg, bb);
      hsv = hexToHsv(draftHex, hsv.h);
      syncReadoutsFromDraft('rgb');
    }
    rInput.addEventListener('input', onRgbChange);
    gInput.addEventListener('input', onRgbChange);
    bInput.addEventListener('input', onRgbChange);

    hexInput.addEventListener('input', function () {
      var raw = (hexInput.value || '').replace(/^#/, '').trim();
      if (/^[0-9a-fA-F]{6}$/.test(raw)) {
        draftHex = '#' + raw.toLowerCase();
        hsv = hexToHsv(draftHex, hsv.h);
        syncReadoutsFromDraft('hex');
      }
    });

    /* [확인] 버튼: 이때만 현재 색으로 확정하고 최근 선택한 색상(최대 5개)에 추가! */
    confirmBtn.addEventListener('click', function () {
      committedHex = normalizeHexColor(draftHex, committedHex);
      draftHex = committedHex;
      rememberRecentColor(committedHex);
      syncReadoutsFromDraft(null);
      renderRecentSwatches();
      if (typeof opts.onChange === 'function') {
        opts.onChange(committedHex);
      }
      toast('색상이 선택되었습니다 (' + committedHex + ')', 'success');
    });

    /* [취소] · [현재 색 클릭] · [⑨ 되돌리기]: 새 색을 현재 색으로 복귀 (최근 색상 변경 없음) */
    function revertDraftToCommitted() {
      draftHex = committedHex;
      hsv = hexToHsv(draftHex, hsv.h);
      syncReadoutsFromDraft(null);
    }
    cancelBtn.addEventListener('click', revertDraftToCommitted);
    swCurEl.addEventListener('click', revertDraftToCommitted);
    resetBtn.addEventListener('click', revertDraftToCommitted);

    /* ⑦ 스포이드 기능 (새 색에 먼저 반영 -> [확인] 시 최근 색상에 저장) */
    function startInAppPixelEyedropper() {
      if (inAppEyedropperActive) {
        if (cleanupEyedropper) cleanupEyedropper();
        return;
      }
      inAppEyedropperActive = true;
      eyeBtn.classList.add('is-active');
      hintEl.hidden = false;

      function onDocClick(ev) {
        if (eyeBtn.contains(ev.target)) return;
        var sampled = sampleColorFromElementAtPoint(ev.target, ev.clientX, ev.clientY);
        if (sampled) {
          ev.preventDefault();
          ev.stopPropagation();
          draftHex = normalizeHexColor(sampled);
          hsv = hexToHsv(draftHex, hsv.h);
          syncReadoutsFromDraft(null);
          toast('스포이드 추출 완료 — [확인]을 누르면 적용됩니다.');
        }
        stopEyedropper();
      }

      function stopEyedropper() {
        inAppEyedropperActive = false;
        eyeBtn.classList.remove('is-active');
        hintEl.hidden = true;
        document.removeEventListener('click', onDocClick, true);
        cleanupEyedropper = null;
      }

      cleanupEyedropper = stopEyedropper;
      setTimeout(function () {
        document.addEventListener('click', onDocClick, true);
      }, 20);
    }

    eyeBtn.addEventListener('click', function () {
      if (typeof global.EyeDropper === 'function') {
        try {
          var dropper = new global.EyeDropper();
          dropper
            .open()
            .then(function (res) {
              if (res && res.sRGBHex) {
                draftHex = normalizeHexColor(res.sRGBHex);
                hsv = hexToHsv(draftHex, hsv.h);
                syncReadoutsFromDraft(null);
              }
            })
            .catch(function (err) {
              if (err && err.name !== 'AbortError') {
                startInAppPixelEyedropper();
              }
            });
          return;
        } catch (_e) {}
      }
      startInAppPixelEyedropper();
    });

    syncReadoutsFromDraft(null);
    renderRecentSwatches();

    return {
      getValue: function () {
        return committedHex;
      },
      setValue: function (nextHex) {
        committedHex = normalizeHexColor(nextHex, committedHex);
        draftHex = committedHex;
        hsv = hexToHsv(committedHex, hsv.h);
        syncReadoutsFromDraft(null);
        renderRecentSwatches();
      }
    };
  }

  /* ------------------------------------------------------------------------
     10-B. 엔티티 상세 미리보기/이동 브릿지 (창 간 태그 클릭 즉시 열람)
     ------------------------------------------------------------------------ */
  function openEntityDetail(entityType, entityId, extraOpts) {
    if (!entityType || !entityId) return;

    if (entityType === 'pin' && modules.map && typeof modules.map.focusPin === 'function') {
      switchTab('map');
      modules.map.focusPin(entityId);
      return;
    }
    if ((entityType === 'character' || entityType === 'faction') && modules.graph && typeof modules.graph.openEntity === 'function') {
      switchTab('graph');
      modules.graph.openEntity(entityType, entityId);
      return;
    }
    if (entityType === 'codex' && modules.codex && typeof modules.codex.openEntry === 'function') {
      switchTab('codex');
      modules.codex.openEntry(entityId);
      return;
    }
    if (entityType === 'timeline' && modules.timeline && typeof modules.timeline.openEvent === 'function') {
      switchTab('timeline');
      modules.timeline.openEvent(entityId);
      return;
    }
    if (entityType === 'foreshadow' && modules.foreshadow && typeof modules.foreshadow.openCard === 'function') {
      switchTab('foreshadow');
      modules.foreshadow.openCard(entityId);
      return;
    }
    if (entityType === 'motif' && modules.music && typeof modules.music.openMotif === 'function') {
      switchTab('music');
      modules.music.openMotif(entityId);
      return;
    }
    if (entityType === 'track' && modules.music && typeof modules.music.openTrack === 'function') {
      switchTab('music');
      modules.music.openTrack(entityId, extraOpts || {});
      return;
    }

    var d = state.data;
    if (entityType === 'character') {
      var ch = d.characters.find(function (c) { return c.id === entityId; });
      if (!ch) return;
      var facNames = (ch.factionIds || [])
        .map(function (fid) {
          var f = d.factions.find(function (x) { return x.id === fid; });
          return f ? f.name : '';
        })
        .filter(Boolean)
        .join(', ');
      openModal({
        title: ch.name,
        subtitle: '등장인물 요약 시트' + (ch.rank ? ' · ' + ch.rank : ''),
        bodyHtml:
          '<div class="form-stack">' +
          (facNames ? '<div><span class="form-label">소속 단체:</span> ' + escapeHtml(facNames) + '</div>' : '') +
          '  <div><div class="form-label">작중 설정 / 메모</div><p style="margin:6px 0 0;white-space:pre-wrap;color:var(--text-secondary)">' +
          escapeHtml(ch.biography || ch.oneLineSummary || '등록된 상세 설명이 없습니다.') +
          '</p></div>' +
          '</div>',
        footerHtml: '<button type="button" class="btn btn-ghost" data-modal-cancel>닫기</button>',
        onMount: function (dlg) {
          dlg.querySelector('[data-modal-cancel]').addEventListener('click', closeModal);
        }
      });
    } else if (entityType === 'timeline') {
      var ev = d.timelineEvents.find(function (t) { return t.id === entityId; });
      if (!ev) return;
      openModal({
        title: ev.title,
        subtitle: '사건 · 연표' + (ev.eraLabel ? ' · ' + ev.eraLabel : ''),
        bodyHtml:
          '<p style="margin:0;white-space:pre-wrap;color:var(--text-secondary)">' +
          escapeHtml(ev.body || '등록된 사건 상세 내용이 없습니다.') +
          '</p>',
        footerHtml: '<button type="button" class="btn btn-ghost" data-modal-cancel>닫기</button>',
        onMount: function (dlg) {
          dlg.querySelector('[data-modal-cancel]').addEventListener('click', closeModal);
        }
      });
    }
  }

  function openQuickCreateModal(initialType) {
    var tabToType = {
      map: 'pin',
      graph: 'character',
      codex: 'codex',
      timeline: 'timeline',
      foreshadow: 'foreshadow',
      music: 'motif'
    };
    var currentType = initialType || tabToType[state.meta.activeTab] || 'codex';

    openModal({
      title: '+ 빠른 작성',
      subtitle: '스마트폰·PC 어디서든 설정·사전·인물·연표·복선·모티프를 즉시 기록합니다.',
      bodyHtml:
        '<div class="quick-type-grid" id="quick-type-selector">' +
        '  <button type="button" class="quick-type-btn" data-qtype="codex"><span data-icon="book"></span><span>사전·설정</span></button>' +
        '  <button type="button" class="quick-type-btn" data-qtype="character"><span data-icon="users"></span><span>등장인물</span></button>' +
        '  <button type="button" class="quick-type-btn" data-qtype="faction"><span data-icon="users"></span><span>단체·세력</span></button>' +
        '  <button type="button" class="quick-type-btn" data-qtype="foreshadow"><span data-icon="spark"></span><span>복선 노트</span></button>' +
        '  <button type="button" class="quick-type-btn" data-qtype="timeline"><span data-icon="clock"></span><span>줄거리·연표</span></button>' +
        '  <button type="button" class="quick-type-btn" data-qtype="pin"><span data-icon="pin"></span><span>지역 거점</span></button>' +
        '  <button type="button" class="quick-type-btn" data-qtype="motif"><span data-icon="music"></span><span>음악 모티프</span></button>' +
        '  <button type="button" class="quick-type-btn" data-qtype="track"><span data-icon="music"></span><span>BGM 트랙</span></button>' +
        '</div>' +
        '<form id="form-quick-create" class="form-stack">' +
        '  <div class="form-group">' +
        '    <label class="form-label" id="quick-title-label" for="quick-title-input">항목 이름 / 제목</label>' +
        '    <input type="text" id="quick-title-input" class="form-input" placeholder="예: 루시안, 대열곡대, 북부 회귀선 복선..." required />' +
        '  </div>' +
        '  <div class="form-stack" id="quick-sub-wrap"></div>' +
        '  <div class="form-group">' +
        '    <label class="form-label" for="quick-body-input">핵심 요약 / 본문 메모</label>' +
        '    <textarea id="quick-body-input" class="form-textarea" placeholder="떠오른 설정이나 복선을 자유롭게 적어두세요. (@이름 형태로 추후 자동 링크됩니다)"></textarea>' +
        '  </div>' +
        '</form>',
      footerHtml:
        '<button type="button" class="btn btn-ghost" data-modal-cancel>취소</button>' +
        '<button type="submit" form="form-quick-create" class="btn btn-primary">즉시 저장</button>',
      onMount: function (dialog) {
        var subWrap = dialog.querySelector('#quick-sub-wrap');
        var titleInput = dialog.querySelector('#quick-title-input');
        var bodyInput = dialog.querySelector('#quick-body-input');
        var typeBtns = dialog.querySelectorAll('[data-qtype]');
        var activePickers = {};

        function syncTypeUI(type) {
          currentType = type;
          activePickers = {};
          for (var i = 0; i < typeBtns.length; i++) {
            typeBtns[i].classList.toggle('is-selected', typeBtns[i].getAttribute('data-qtype') === type);
          }

          if (type === 'codex') {
            subWrap.innerHTML =
              '<div class="form-group"><label class="form-label">사전 카테고리 (최대 4개 표시·스크롤 / 검색·신규 추가)</label>' +
              '<div id="qp-codex-cat"></div></div>';
            var defaultCat = state.data.codexCategories[0] ? state.data.codexCategories[0].id : 'cat_term';
            activePickers.category = mountSmartPicker(subWrap.querySelector('#qp-codex-cat'), {
              multiple: false,
              allowEmpty: false,
              entityLabel: '카테고리',
              selected: [defaultCat],
              placeholder: '카테고리 검색 또는 새 카테고리명 입력...',
              getItems: function () {
                return state.data.codexCategories.map(function (c) {
                  return { id: c.id, label: c.name, color: c.color };
                });
              },
              onCreate: function (newName) {
                var newCat = { id: uid('cat'), name: newName, color: '#d4a853', isDefault: false };
                state.data.codexCategories.push(newCat);
                persistNow();
                return { id: newCat.id, label: newCat.name, color: newCat.color };
              }
            });
          } else if (type === 'character') {
            subWrap.innerHTML =
              '<div class="form-group"><label class="form-label">소속 단체 (복수 선택 가능 · 최대 4개 표시 후 스크롤)</label>' +
              '<div id="qp-char-factions"></div></div>' +
              '<div class="form-group"><label class="form-label">계층 / 위계</label>' +
              '<div id="qp-char-rank"></div></div>';
            activePickers.factions = mountSmartPicker(subWrap.querySelector('#qp-char-factions'), {
              multiple: true,
              entityLabel: '단체',
              placeholder: '기존 단체 검색 또는 새 단체명 입력...',
              getItems: function () {
                return state.data.factions.map(function (f) {
                  return { id: f.id, label: f.name, sublabel: f.rank || '단체' };
                });
              },
              onCreate: function (newName) {
                var nf = {
                  id: uid('fac'),
                  name: newName,
                  rank: '',
                  oneLineSummary: '',
                  ideology: '',
                  history: '',
                  nodeX: 0.3 + Math.random() * 0.4,
                  nodeY: 0.3 + Math.random() * 0.4
                };
                state.data.factions.push(nf);
                persistNow();
                return { id: nf.id, label: nf.name, sublabel: '신규 단체' };
              }
            });
            activePickers.rank = mountSmartPicker(subWrap.querySelector('#qp-char-rank'), {
              multiple: false,
              entityLabel: '계층/위계',
              placeholder: '위계 검색 또는 새 위계 입력...',
              getItems: function () {
                return collectUniqueValues(state.data.characters, 'rank', []).map(function (v) {
                  return { id: v, label: v };
                });
              }
            });
          } else if (type === 'faction') {
            subWrap.innerHTML =
              '<div class="form-group"><label class="form-label">단체 분류 / 위계</label>' +
              '<div id="qp-fac-rank"></div></div>';
            activePickers.rank = mountSmartPicker(subWrap.querySelector('#qp-fac-rank'), {
              multiple: false,
              entityLabel: '단체 분류',
              placeholder: '기존 분류 검색 또는 새 분류 입력 (예: 마법 결사, 귀족 가문)...',
              getItems: function () {
                return collectUniqueValues(state.data.factions, 'rank', ['왕국/제국', '귀족 가문', '마법 결사', '종교 교단', '길드/상단']).map(function (v) {
                  return { id: v, label: v };
                });
              }
            });
          } else if (type === 'foreshadow') {
            subWrap.innerHTML =
              '<div class="form-group"><label class="form-label" for="quick-sub-select">회수 상태</label>' +
              '<select id="quick-sub-select" class="form-select">' +
              '  <option value="unrecovered">[미회수]</option>' +
              '  <option value="in_progress">[진행 중]</option>' +
              '  <option value="recovered">[회수 완료]</option>' +
              '</select></div>';
          } else if (type === 'timeline') {
            subWrap.innerHTML =
              '<div class="form-group"><label class="form-label" for="quick-sub-select">연표 분류</label>' +
              '<select id="quick-sub-select" class="form-select">' +
              '  <option value="macro">거시 세계사</option>' +
              '  <option value="backstory">캐릭터 과거사</option>' +
              '  <option value="episode">본편 에피소드</option>' +
              '</select></div>' +
              '<div class="form-group"><label class="form-label">연대 / 장(Chapter)</label>' +
              '<div id="qp-tl-era"></div></div>';
            activePickers.era = mountSmartPicker(subWrap.querySelector('#qp-tl-era'), {
              multiple: false,
              entityLabel: '연대/장',
              placeholder: '기존 연대·장 검색 또는 새로 입력 (예: 신화 시대, 1장)...',
              getItems: function () {
                return collectUniqueValues(state.data.timelineEvents, 'eraLabel', []).map(function (v) {
                  return { id: v, label: v };
                });
              }
            });
          } else if (type === 'pin') {
            subWrap.innerHTML =
              '<div class="form-group"><label class="form-label">기후대 / 지형 구분</label>' +
              '<div id="qp-pin-climate"></div></div>';
            activePickers.climate = mountSmartPicker(subWrap.querySelector('#qp-pin-climate'), {
              multiple: false,
              entityLabel: '기후/지형',
              placeholder: '기후 검색 또는 새 기후 입력...',
              getItems: function () {
                return collectUniqueValues(state.data.pins, 'climate', ['비그늘 사막', '아한대 이탄지', '온대 해안 평야', '대열곡 단층대', '열대 삼각주', '고산 만년설']).map(function (v) {
                  return { id: v, label: v };
                });
              }
            });
          } else if (type === 'motif') {
            var nextCodeNum = String((state.data.motifs ? state.data.motifs.length : 0) + 1).padStart(2, '0');
            subWrap.innerHTML =
              '<div class="form-row">' +
              '  <div class="form-group"><label class="form-label" for="qp-motif-code">모티프 코드</label>' +
              '    <input type="text" id="qp-motif-code" class="form-input" value="M-' + nextCodeNum + '" placeholder="예: M-01" /></div>' +
              '  <div class="form-group"><label class="form-label">핵심 정서</label>' +
              '    <div id="qp-motif-emotion"></div></div>' +
              '</div>';
            activePickers.emotion = mountSmartPicker(subWrap.querySelector('#qp-motif-emotion'), {
              multiple: false,
              entityLabel: '핵심 정서',
              placeholder: '정서 검색 또는 새로 입력 (예: 비장함, 아련한 그리움)...',
              getItems: function () {
                return collectUniqueValues(state.data.motifs || [], 'emotion', ['비장함', '아련한 그리움', '불길한 전조', '경외감', '평화·안식']).map(function (v) {
                  return { id: v, label: v };
                });
              }
            });
          } else if (type === 'track') {
            subWrap.innerHTML =
              '<div class="form-row">' +
              '  <div class="form-group"><label class="form-label" for="qp-track-bpm">BPM · 조성(Key)</label>' +
              '    <input type="text" id="qp-track-bpm" class="form-input" placeholder="예: 96 BPM · D Minor" /></div>' +
              '  <div class="form-group"><label class="form-label">트랙 용도 / 구분</label>' +
              '    <div id="qp-track-cat"></div></div>' +
              '</div>';
            activePickers.trackCat = mountSmartPicker(subWrap.querySelector('#qp-track-cat'), {
              multiple: false,
              entityLabel: '트랙 구분',
              placeholder: '구분 검색 또는 새로 입력 (예: 지역 테마, 전투곡)...',
              getItems: function () {
                return collectUniqueValues(state.data.tracks || [], 'category', ['지역 테마', '캐릭터 테마', '전투·긴장', '일상·회상', '클라이맥스']).map(function (v) {
                  return { id: v, label: v };
                });
              }
            });
          } else {
            subWrap.innerHTML = '';
          }
        }

        for (var i = 0; i < typeBtns.length; i++) {
          typeBtns[i].addEventListener('click', function (ev) {
            syncTypeUI(ev.currentTarget.getAttribute('data-qtype'));
          });
        }

        syncTypeUI(currentType);
        if (titleInput) titleInput.focus();

        dialog.querySelector('[data-modal-cancel]').addEventListener('click', closeModal);
        dialog.querySelector('#form-quick-create').addEventListener('submit', function (ev) {
          ev.preventDefault();
          var name = (titleInput.value || '').trim();
          var memo = (bodyInput.value || '').trim();
          if (!name) return;

          var now = new Date().toISOString();
          var subSelect = dialog.querySelector('#quick-sub-select');

          if (currentType === 'codex') {
            var catId = activePickers.category ? activePickers.category.getSelected() : 'cat_term';
            state.data.codexEntries.push({
              id: uid('cdx'),
              categoryId: catId || 'cat_term',
              title: name,
              tags: [],
              body: memo,
              createdAt: now,
              updatedAt: now
            });
          } else if (currentType === 'character') {
            state.data.characters.push({
              id: uid('chr'),
              name: name,
              factionIds: activePickers.factions ? activePickers.factions.getSelected() : [],
              rank: activePickers.rank ? activePickers.rank.getSelected() : '',
              oneLineSummary: memo.split('\n')[0] || '',
              age: '',
              race: '',
              lineage: '',
              magicSystem: '',
              biography: memo,
              trackLocation: false,
              currentMapId: null,
              currentPinId: null,
              nodeX: 0.3 + Math.random() * 0.4,
              nodeY: 0.3 + Math.random() * 0.4
            });
          } else if (currentType === 'faction') {
            state.data.factions.push({
              id: uid('fac'),
              name: name,
              rank: activePickers.rank ? activePickers.rank.getSelected() : '',
              oneLineSummary: memo.split('\n')[0] || '',
              ideology: '',
              history: memo,
              nodeX: 0.3 + Math.random() * 0.4,
              nodeY: 0.3 + Math.random() * 0.4
            });
          } else if (currentType === 'foreshadow') {
            state.data.foreshadowings.push({
              id: uid('fsh'),
              title: name,
              status: subSelect ? subSelect.value : 'unrecovered',
              plantedAt: '',
              payoffPlan: '',
              body: memo,
              createdAt: now,
              updatedAt: now
            });
          } else if (currentType === 'timeline') {
            state.data.timelineEvents.push({
              id: uid('tml'),
              category: subSelect ? subSelect.value : 'macro',
              eraLabel: activePickers.era ? activePickers.era.getSelected() : '',
              sortOrder: state.data.timelineEvents.length + 1,
              title: name,
              body: memo,
              createdAt: now
            });
          } else if (currentType === 'pin') {
            var activeMapId = modules.map && typeof modules.map.getCurrentMapId === 'function'
              ? modules.map.getCurrentMapId()
              : 'root';
            state.data.pins.push({
              id: uid('pin'),
              mapId: activeMapId || 'root',
              type: 'landmark',
              targetMapId: null,
              x: Number((0.35 + Math.random() * 0.3).toFixed(4)),
              y: Number((0.35 + Math.random() * 0.3).toFixed(4)),
              name: name,
              climate: activePickers.climate ? activePickers.climate.getSelected() : '',
              tags: [],
              linkedCharacterIds: [],
              linkedEventIds: [],
              linkedPinIds: [],
              body: memo,
              createdAt: now
            });
          } else if (currentType === 'motif') {
            if (!Array.isArray(state.data.motifs)) state.data.motifs = [];
            var mCodeEl = dialog.querySelector('#qp-motif-code');
            state.data.motifs.push({
              id: uid('mtf'),
              code: mCodeEl ? (mCodeEl.value || '').trim() : '',
              name: name,
              color: '#d4a853',
              emotion: activePickers.emotion ? activePickers.emotion.getSelected() : '',
              instruments: [],
              progressionMemo: memo,
              body: '',
              linkedRefs: [],
              audioSourceType: 'none',
              audioAssetId: null,
              audioFileName: '',
              audioPath: '',
              sortOrder: state.data.motifs.length + 1,
              createdAt: now,
              updatedAt: now
            });
          } else if (currentType === 'track') {
            if (!Array.isArray(state.data.tracks)) state.data.tracks = [];
            var bpmKeyEl = dialog.querySelector('#qp-track-bpm');
            var rawBk = bpmKeyEl ? (bpmKeyEl.value || '').trim() : '';
            var bkParts = rawBk.split('·');
            state.data.tracks.push({
              id: uid('trk'),
              title: name,
              category: activePickers.trackCat ? activePickers.trackCat.getSelected() : '',
              bpm: (bkParts[0] || '').replace(/[^0-9.~-]/g, '').trim(),
              musicalKey: (bkParts[1] || '').trim(),
              timeSignature: '4/4',
              color: '#6fa3eb',
              description: memo,
              linkedRefs: [],
              audioSourceType: 'none',
              audioAssetId: null,
              audioFileName: '',
              audioPath: '',
              cueTags: [],
              sortOrder: state.data.tracks.length + 1,
              createdAt: now,
              updatedAt: now
            });
          }

          persistNow();
          emit('entity:created', { type: currentType });

          var targetTabMap = {
            pin: 'map',
            character: 'graph',
            faction: 'graph',
            codex: 'codex',
            timeline: 'timeline',
            foreshadow: 'foreshadow',
            motif: 'music',
            track: 'music'
          };
          var targetTab = targetTabMap[currentType];
          if (modules[targetTab] && typeof modules[targetTab].render === 'function') {
            modules[targetTab].render();
          }

          closeModal();
          toast('"' + name + '" 항목이 기록되었습니다.', 'success');
        });
      }
    });
  }

  function rerenderAllModules() {
    var keys = Object.keys(modules);
    for (var i = 0; i < keys.length; i++) {
      if (modules[keys[i]] && typeof modules[keys[i]].render === 'function') {
        modules[keys[i]].render();
      }
    }
  }

  /* ------------------------------------------------------------------------
     10-C. 통합 @멘션 · 역링크(Backlinks) · 전역 자동완성 엔진
     ------------------------------------------------------------------------ */
  function getAllEntities() {
    var d = state.data;
    var list = [];

    (d.characters || []).forEach(function (c) {
      if (c.name) list.push({ type: 'character', id: c.id, name: c.name, badge: '인물', ref: 'character:' + c.id });
    });
    (d.factions || []).forEach(function (f) {
      if (f.name) list.push({ type: 'faction', id: f.id, name: f.name, badge: '단체', ref: 'faction:' + f.id });
    });
    (d.pins || []).forEach(function (p) {
      if (p.name) list.push({ type: 'pin', id: p.id, name: p.name, badge: '지역 거점', ref: 'pin:' + p.id });
    });
    (d.codexEntries || []).forEach(function (ce) {
      if (ce.title) list.push({ type: 'codex', id: ce.id, name: ce.title, badge: '사전', ref: 'codex:' + ce.id });
    });
    (d.timelineEvents || []).forEach(function (te) {
      if (te.title) list.push({ type: 'timeline', id: te.id, name: te.title, badge: '연표·줄거리', ref: 'timeline:' + te.id });
    });
    (d.foreshadowings || []).forEach(function (fs) {
      if (fs.title) list.push({ type: 'foreshadow', id: fs.id, name: fs.title, badge: '복선', ref: 'foreshadow:' + fs.id });
    });

    if (Array.isArray(d.motifs)) {
      d.motifs.forEach(function (m) {
        var mTitle = m.code ? m.code + ' ' + m.name : m.name;
        if (mTitle) {
          list.push({
            type: 'motif',
            id: m.id,
            name: mTitle,
            aliases: [m.name, m.code].filter(function (s) { return s && s.length >= 2 && s !== mTitle; }),
            badge: '모티프',
            ref: 'motif:' + m.id
          });
        }
      });
    }
    if (Array.isArray(d.tracks)) {
      d.tracks.forEach(function (tr) {
        if (tr.title) list.push({ type: 'track', id: tr.id, name: tr.title, badge: 'BGM 트랙', ref: 'track:' + tr.id });
      });
    }

    return list;
  }

  function renderMentionsHtml(rawText, excludeType, excludeId) {
    if (!rawText) return '';
    var escaped = escapeHtml(rawText);
    if (escaped.indexOf('@') === -1) return escaped;

    var tokenEntries = [];
    getAllEntities().forEach(function (ent) {
      if (ent.type === excludeType && ent.id === excludeId) return;
      tokenEntries.push({ text: ent.name, type: ent.type, id: ent.id });
      if (Array.isArray(ent.aliases)) {
        ent.aliases.forEach(function (al) {
          tokenEntries.push({ text: al, type: ent.type, id: ent.id });
        });
      }
    });

    tokenEntries.sort(function (a, b) {
      return b.text.length - a.text.length;
    });

    var placeholders = [];
    for (var i = 0; i < tokenEntries.length; i++) {
      var ent = tokenEntries[i];
      var token = '@' + escapeHtml(ent.text);
      if (escaped.indexOf(token) !== -1) {
        var ph = '\u0001WCM' + placeholders.length + '\u0002';
        placeholders.push(
          '<button type="button" class="codex-mention-chip" data-wc-mention-type="' +
          escapeHtml(ent.type) +
          '" data-wc-mention-id="' +
          escapeHtml(ent.id) +
          '">@' +
          escapeHtml(ent.text) +
          '</button>'
        );
        escaped = escaped.split(token).join(ph);
      }
    }
    for (var j = 0; j < placeholders.length; j++) {
      escaped = escaped.split('\u0001WCM' + j + '\u0002').join(placeholders[j]);
    }
    return escaped;
  }

  function collectBacklinks(targetType, targetId, targetName) {
    var d = state.data;
    var seen = {};
    var results = [];
    var targetRef = targetType + ':' + targetId;

    var tokens = [];
    if (targetName) tokens.push('@' + targetName);
    if (targetType === 'motif' && Array.isArray(d.motifs)) {
      var selfMotif = d.motifs.find(function (x) { return x.id === targetId; });
      if (selfMotif) {
        var fullM = selfMotif.code ? selfMotif.code + ' ' + selfMotif.name : selfMotif.name;
        ['@' + fullM, selfMotif.name ? '@' + selfMotif.name : '', selfMotif.code ? '@' + selfMotif.code : ''].forEach(function (tk) {
          if (tk && tk.length >= 3 && tokens.indexOf(tk) === -1) tokens.push(tk);
        });
      }
    }

    function hasAnyToken(str) {
      if (!str || !tokens.length) return false;
      for (var ti = 0; ti < tokens.length; ti++) {
        if (str.indexOf(tokens[ti]) !== -1) return true;
      }
      return false;
    }

    function pushLink(badge, title, type, id, extraKey, seekSec) {
      if (type === targetType && id === targetId) return;
      var k = type + '::' + id + (extraKey ? '::' + extraKey : '');
      if (seen[k]) return;
      seen[k] = true;
      var entry = { badge: badge, title: title, type: type, id: id };
      if (typeof seekSec === 'number' && isFinite(seekSec)) {
        entry.seekSec = seekSec;
      }
      results.push(entry);
    }

    /* 1. 지도 거점 핀 */
    (d.pins || []).forEach(function (p) {
      var linked =
        (targetType === 'character' && Array.isArray(p.linkedCharacterIds) && p.linkedCharacterIds.indexOf(targetId) !== -1) ||
        (targetType === 'timeline' && Array.isArray(p.linkedEventIds) && p.linkedEventIds.indexOf(targetId) !== -1) ||
        (targetType === 'pin' && Array.isArray(p.linkedPinIds) && p.linkedPinIds.indexOf(targetId) !== -1);
      var mentioned = hasAnyToken(p.body || '');
      if (linked || mentioned) pushLink('지도 거점', p.name, 'pin', p.id);
    });

    /* 2. 등장인물 시트 */
    (d.characters || []).forEach(function (c) {
      var linked =
        (targetType === 'faction' && Array.isArray(c.factionIds) && c.factionIds.indexOf(targetId) !== -1) ||
        (targetType === 'pin' && c.trackLocation && c.currentPinId === targetId);
      var tBoxesTxt = Array.isArray(c.tmiTextBoxes)
        ? c.tmiTextBoxes.map(function (tb) { return tb.text || ''; }).join('\n')
        : '';
      var fullText = (c.biography || '') + '\n' + (c.oneLineSummary || '') + '\n' + (c.magicSystem || '') + '\n' + (c.tmiText || '') + '\n' + tBoxesTxt;
      var mentioned = hasAnyToken(fullText);
      if (linked || mentioned) pushLink('인물 시트', c.name, 'character', c.id);
    });

    /* 3. 단체·세력 시트 */
    (d.factions || []).forEach(function (f) {
      var fullText = (f.history || '') + '\n' + (f.ideology || '') + '\n' + (f.oneLineSummary || '') + '\n' + (f.leader || '');
      if (hasAnyToken(fullText)) pushLink('단체 시트', f.name, 'faction', f.id);
    });

    /* 4. 세계관 사전 */
    (d.codexEntries || []).forEach(function (ce) {
      var ceBoxesTxt = Array.isArray(ce.bodyTextBoxes)
        ? ce.bodyTextBoxes.map(function (tb) { return tb.text || ''; }).join('\n')
        : '';
      var fullText = (ce.body || '') + '\n' + (ce.subtitle || '') + '\n' + ceBoxesTxt;
      if (hasAnyToken(fullText)) pushLink('세계관 사전', ce.title, 'codex', ce.id);
    });

    /* 5. 줄거리·연표 */
    (d.timelineEvents || []).forEach(function (te) {
      var linked = Array.isArray(te.linkedRefs) && te.linkedRefs.indexOf(targetRef) !== -1;
      var mentioned = hasAnyToken(te.body || '');
      if (linked || mentioned) pushLink('연표·줄거리', te.title, 'timeline', te.id);
    });

    /* 6. 복선 수첩 */
    (d.foreshadowings || []).forEach(function (fs) {
      var linked = Array.isArray(fs.linkedRefs) && fs.linkedRefs.indexOf(targetRef) !== -1;
      var fullText = (fs.body || '') + '\n' + (fs.plantedAt || '') + '\n' + (fs.payoffPlan || '');
      var mentioned = hasAnyToken(fullText);
      if (linked || mentioned) pushLink('복선 수첩', fs.title, 'foreshadow', fs.id);
    });

    /* 7. 모티프 카드 (음악적 DNA) 및 상징 연결 모티프 추적 */
    var symbolizedByMotifMap = {};
    if (Array.isArray(d.motifs)) {
      d.motifs.forEach(function (m) {
        var mTitle = m.code ? m.code + ' ' + m.name : m.name;
        var linked = Array.isArray(m.linkedRefs) && m.linkedRefs.indexOf(targetRef) !== -1;
        var mFull = (m.body || '') + '\n' + (m.progressionMemo || '') + '\n' + (m.emotion || '');
        var mentioned = hasAnyToken(mFull);
        if (linked || mentioned) {
          symbolizedByMotifMap[m.id] = mTitle;
          pushLink('모티프', mTitle, 'motif', m.id);
        }
      });
    }

    /* 8. BGM 트랙 & 타임스탬프 구간(Cue) 역링크 집계 */
    if (Array.isArray(d.tracks)) {
      d.tracks.forEach(function (tr) {
        var cueHits = 0;
        var cues = Array.isArray(tr.cueTags) ? tr.cueTags : [];
        cues.forEach(function (cue) {
          var noteText = (cue.variationNote || cue.note || '');
          var directMotif = targetType === 'motif' && cue.motifId === targetId;
          var directRef = Array.isArray(cue.linkedRefs) && cue.linkedRefs.indexOf(targetRef) !== -1;
          var noteMention = hasAnyToken(noteText);
          var viaMotifTitle = !directMotif && cue.motifId && symbolizedByMotifMap[cue.motifId];

          if (directMotif || directRef || noteMention || viaMotifTitle) {
            cueHits++;
            var rangeStr = cue.startTime
              ? (cue.endTime ? cue.startTime + '~' + cue.endTime : cue.startTime)
              : '구간';
            var detailParts = [rangeStr];
            if (viaMotifTitle) detailParts.push(viaMotifTitle);
            if (noteText) {
              var shortNote = noteText.length > 22 ? noteText.slice(0, 22) + '...' : noteText;
              detailParts.push(shortNote);
            }
            pushLink(
              'BGM 트랙',
              tr.title + ' (' + detailParts.join(' · ') + ')',
              'track',
              tr.id,
              cue.id || String(cueHits),
              typeof cue.startSec === 'number' ? cue.startSec : undefined
            );
          }
        });

        if (cueHits === 0) {
          var trLinked = Array.isArray(tr.linkedRefs) && tr.linkedRefs.indexOf(targetRef) !== -1;
          var trMentioned = hasAnyToken(tr.description || '');
          if (trLinked || trMentioned) {
            pushLink('BGM 트랙', tr.title, 'track', tr.id);
          }
        }
      });
    }

    return results;
  }

  /* 전역 <textarea> @멘션 입력 자동완성 팝업 (최대 4개 노출 + 스크롤) */
  var mentionState = {
    activeEl: null,
    atStartIdx: -1,
    matches: [],
    activeIndex: 0
  };

  function isMentionPopupVisible() {
    var pop = document.getElementById('global-mention-popup');
    return Boolean(pop && !pop.hidden);
  }

  function hideMentionPopup() {
    var pop = document.getElementById('global-mention-popup');
    if (pop) pop.hidden = true;
    mentionState.activeEl = null;
    mentionState.matches = [];
  }

  function applyMentionSelection(chosenEntity) {
    var ta = mentionState.activeEl;
    if (!ta || !chosenEntity) {
      hideMentionPopup();
      return;
    }
    var val = ta.value || '';
    var caret = ta.selectionStart || 0;
    var before = val.slice(0, mentionState.atStartIdx);
    var after = val.slice(caret);
    var inserted = '@' + chosenEntity.name + ' ';
    ta.value = before + inserted + after;
    var nextPos = before.length + inserted.length;
    ta.focus();
    try { ta.setSelectionRange(nextPos, nextPos); } catch (_e) {}
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    hideMentionPopup();
  }

  function renderMentionPopup(ta) {
    var pop = document.getElementById('global-mention-popup');
    if (!pop || !mentionState.matches.length) {
      hideMentionPopup();
      return;
    }

    pop.innerHTML =
      '<div class="mention-suggest-header">' +
      '  <span>@멘션 자동 연결</span>' +
      '  <span style="opacity:0.75;font-weight:500;">Enter 선택 · ESC 닫기</span>' +
      '</div>' +
      '<div class="mention-suggest-list">' +
      mentionState.matches
        .map(function (ent, idx) {
          return (
            '<button type="button" class="mention-suggest-item' +
            (idx === mentionState.activeIndex ? ' is-active' : '') +
            '" data-ms-idx="' +
            idx +
            '">' +
            '  <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">@' +
            escapeHtml(ent.name) +
            '  </span>' +
            '  <span class="mention-suggest-badge">' + escapeHtml(ent.badge) + '</span>' +
            '</button>'
          );
        })
        .join('') +
      '</div>';

    pop.hidden = false;
    var rect = ta.getBoundingClientRect();
    var popW = 268;
    var popH = pop.offsetHeight || 175;
    var left = Math.max(12, Math.min(rect.left + 12, global.innerWidth - popW - 12));
    var top = rect.top - popH - 6;
    if (top < 12) {
      top = Math.min(global.innerHeight - popH - 12, rect.bottom + 6);
    }
    pop.style.left = Math.round(left) + 'px';
    pop.style.top = Math.round(top) + 'px';

    var activeItem = pop.querySelector('.mention-suggest-item.is-active');
    if (activeItem && typeof activeItem.scrollIntoView === 'function') {
      activeItem.scrollIntoView({ block: 'nearest' });
    }

    var btns = pop.querySelectorAll('[data-ms-idx]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].addEventListener('pointerdown', function (ev) {
        ev.preventDefault();
        var idx = parseInt(ev.currentTarget.getAttribute('data-ms-idx'), 10) || 0;
        applyMentionSelection(mentionState.matches[idx]);
      });
    }
  }

  function initGlobalMentionAutocomplete() {
    document.addEventListener('input', function (ev) {
      var t = ev.target;
      if (!t) return;
      var isTextarea = t.tagName === 'TEXTAREA';
      var isTextInput =
        t.tagName === 'INPUT' &&
        (t.type === 'text' || !t.type) &&
        !t.classList.contains('sp-search-input') &&
        !t.classList.contains('cp-hex-input');
      if (!isTextarea && !isTextInput) return;

      var val = t.value || '';
      var caret = typeof t.selectionStart === 'number' ? t.selectionStart : -1;
      if (caret < 1) {
        hideMentionPopup();
        return;
      }

      var uptoCaret = val.slice(0, caret);
      var match = uptoCaret.match(/(?:^|[\s([{"'])(@([^@\n\r.,!?;:)\]}"']{0,24}))$/);
      if (!match) {
        hideMentionPopup();
        return;
      }

      var query = (match[2] || '').toLowerCase();
      var atPos = caret - match[1].length;
      var candidates = getAllEntities().filter(function (ent) {
        if (!query) return true;
        return ent.name.toLowerCase().indexOf(query) !== -1;
      });

      if (!candidates.length) {
        hideMentionPopup();
        return;
      }

      mentionState.activeEl = t;
      mentionState.atStartIdx = atPos;
      mentionState.matches = candidates;
      mentionState.activeIndex = 0;
      renderMentionPopup(t);
    });

    document.addEventListener('keydown', function (ev) {
      if (!isMentionPopupVisible()) return;
      if (ev.key === 'ArrowDown') {
        ev.preventDefault();
        mentionState.activeIndex = (mentionState.activeIndex + 1) % mentionState.matches.length;
        renderMentionPopup(mentionState.activeEl);
      } else if (ev.key === 'ArrowUp') {
        ev.preventDefault();
        mentionState.activeIndex =
          (mentionState.activeIndex - 1 + mentionState.matches.length) % mentionState.matches.length;
        renderMentionPopup(mentionState.activeEl);
      } else if (ev.key === 'Enter' || ev.key === 'Tab') {
        ev.preventDefault();
        applyMentionSelection(mentionState.matches[mentionState.activeIndex]);
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        hideMentionPopup();
      }
    }, true);

    document.addEventListener('click', function (ev) {
      var mentionBtn = ev.target && ev.target.closest ? ev.target.closest('[data-wc-mention-type]') : null;
      if (mentionBtn) {
        ev.preventDefault();
        ev.stopPropagation();
        var mType = mentionBtn.getAttribute('data-wc-mention-type');
        var mId = mentionBtn.getAttribute('data-wc-mention-id');
        var seekAttr = mentionBtn.getAttribute('data-wc-mention-seek');
        var extra = seekAttr !== null && seekAttr !== '' ? { seekSec: parseFloat(seekAttr) } : undefined;
        closeModal();
        openEntityDetail(mType, mId, extra);
        return;
      }
      if (isMentionPopupVisible()) {
        var pop = document.getElementById('global-mention-popup');
        if (pop && !pop.contains(ev.target) && ev.target !== mentionState.activeEl) {
          hideMentionPopup();
        }
      }
    });
  }

  /* ------------------------------------------------------------------------
     10-C2. 범용 포인터(마우스·터치) 드래그 앤 드롭 순서 변경 엔진
     ------------------------------------------------------------------------ */
  function reorderArrayById(arr, idKey, draggedId, targetId, insertAfter, renumberSortOrder) {
    if (!Array.isArray(arr) || !draggedId || draggedId === targetId) return false;
    var key = idKey || 'id';
    var fromIdx = -1;
    for (var i = 0; i < arr.length; i++) {
      if (arr[i] && arr[i][key] === draggedId) {
        fromIdx = i;
        break;
      }
    }
    if (fromIdx === -1) return false;

    var moved = arr.splice(fromIdx, 1)[0];
    if (!targetId) {
      arr.push(moved);
    } else {
      var toIdx = -1;
      for (var j = 0; j < arr.length; j++) {
        if (arr[j] && arr[j][key] === targetId) {
          toIdx = j;
          break;
        }
      }
      if (toIdx === -1) {
        arr.push(moved);
      } else {
        arr.splice(toIdx + (insertAfter ? 1 : 0), 0, moved);
      }
    }

    if (renumberSortOrder) {
      for (var k = 0; k < arr.length; k++) {
        if (arr[k]) arr[k].sortOrder = k + 1;
      }
    }
    return true;
  }

  function findScrollableAncestor(el) {
    var cur = el && el.parentElement;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      var st = global.getComputedStyle ? global.getComputedStyle(cur) : null;
      if (st && (st.overflowY === 'auto' || st.overflowY === 'scroll') && cur.scrollHeight > cur.clientHeight) {
        return cur;
      }
      cur = cur.parentElement;
    }
    return null;
  }

  function enableDragReorder(containerEl, options) {
    if (!containerEl) return;
    var opts = options || {};
    var itemSel = opts.itemSelector || '[data-drag-id]';
    var handleSel = opts.handleSelector || '[data-drag-handle]';
    var groupSel = opts.groupSelector || '[data-drag-group]';
    var isGrid = opts.layout === 'grid';

    var handles = containerEl.querySelectorAll(handleSel);
    for (var i = 0; i < handles.length; i++) {
      handles[i].addEventListener('pointerdown', function (startEv) {
        if (startEv.button !== undefined && startEv.button !== 0) return;
        var handleEl = startEv.currentTarget;
        var sourceEl = handleEl.closest ? handleEl.closest(itemSel) : null;
        if (!sourceEl || !containerEl.contains(sourceEl)) return;

        var draggedId = sourceEl.getAttribute('data-drag-id');
        if (!draggedId) return;

        startEv.preventDefault();
        startEv.stopPropagation();

        var startX = startEv.clientX;
        var startY = startEv.clientY;
        var started = false;
        var ghostEl = null;
        var lastHoverEl = null;
        var lastHoverGroupEl = null;
        var dropPlan = null;
        var scrollBox = findScrollableAncestor(sourceEl);

        function clearIndicators() {
          if (lastHoverEl) {
            lastHoverEl.classList.remove('is-drop-before', 'is-drop-after');
            lastHoverEl = null;
          }
          if (lastHoverGroupEl) {
            lastHoverGroupEl.classList.remove('is-drop-group-hover');
            lastHoverGroupEl = null;
          }
        }

        function onMove(ev) {
          var dx = ev.clientX - startX;
          var dy = ev.clientY - startY;
          if (!started) {
            if (Math.hypot(dx, dy) < 5) return;
            started = true;
            sourceEl.classList.add('is-drag-source');
            var labelText = sourceEl.getAttribute('data-drag-label');
            if (!labelText) {
              var heading = sourceEl.querySelector('h3, h4, .codex-idx-title, .music-card-title, strong');
              labelText = heading ? heading.textContent.trim() : '항목 이동';
            }
            ghostEl = document.createElement('div');
            ghostEl.className = 'drag-floating-ghost';
            ghostEl.textContent = labelText;
            document.body.appendChild(ghostEl);
          }

          ev.preventDefault();
          if (ghostEl) {
            ghostEl.style.left = Math.round(ev.clientX + 14) + 'px';
            ghostEl.style.top = Math.round(ev.clientY - 14) + 'px';
          }

          /* 스크롤 영역 상/하단 가장자리 자동 스크롤 */
          if (scrollBox) {
            var sRect = scrollBox.getBoundingClientRect();
            if (ev.clientY < sRect.top + 46) {
              scrollBox.scrollTop -= 12;
            } else if (ev.clientY > sRect.bottom - 46) {
              scrollBox.scrollTop += 12;
            }
          }

          clearIndicators();
          dropPlan = null;

          var under = document.elementFromPoint(ev.clientX, ev.clientY);
          if (!under) return;

          var overItem = under.closest ? under.closest(itemSel) : null;
          if (overItem && containerEl.contains(overItem) && overItem !== sourceEl) {
            var rect = overItem.getBoundingClientRect();
            var insertAfter = false;
            if (isGrid) {
              var cy = rect.top + rect.height / 2;
              if (Math.abs(ev.clientY - cy) <= rect.height * 0.45) {
                insertAfter = ev.clientX > rect.left + rect.width / 2;
              } else {
                insertAfter = ev.clientY > cy;
              }
            } else {
              insertAfter = ev.clientY > rect.top + rect.height / 2;
            }
            overItem.classList.add(insertAfter ? 'is-drop-after' : 'is-drop-before');
            lastHoverEl = overItem;

            var overGroup = overItem.closest ? overItem.closest(groupSel) : null;
            dropPlan = {
              draggedId: draggedId,
              targetId: overItem.getAttribute('data-drag-id'),
              insertAfter: insertAfter,
              targetGroup: overGroup ? overGroup.getAttribute('data-drag-group') : null
            };
            return;
          }

          var emptyGroup = under.closest ? under.closest(groupSel) : null;
          if (emptyGroup && containerEl.contains(emptyGroup)) {
            emptyGroup.classList.add('is-drop-group-hover');
            lastHoverGroupEl = emptyGroup;
            dropPlan = {
              draggedId: draggedId,
              targetId: null,
              insertAfter: true,
              targetGroup: emptyGroup.getAttribute('data-drag-group')
            };
          }
        }

        function onEnd() {
          global.removeEventListener('pointermove', onMove);
          global.removeEventListener('pointerup', onEnd);
          global.removeEventListener('pointercancel', onEnd);

          sourceEl.classList.remove('is-drag-source');
          clearIndicators();
          if (ghostEl && ghostEl.parentNode) {
            ghostEl.parentNode.removeChild(ghostEl);
          }

          if (started) {
            var suppressClick = function (cEv) {
              cEv.preventDefault();
              cEv.stopPropagation();
            };
            global.addEventListener('click', suppressClick, true);
            setTimeout(function () {
              global.removeEventListener('click', suppressClick, true);
            }, 90);

            if (dropPlan && typeof opts.onReorder === 'function') {
              opts.onReorder(dropPlan);
            }
          }
        }

        global.addEventListener('pointermove', onMove, { passive: false });
        global.addEventListener('pointerup', onEnd);
        global.addEventListener('pointercancel', onEnd);
      });
    }
  }

  /* ------------------------------------------------------------------------
     10-D. 시대 / 버전 스냅샷(Era) 분기 · 전환 · 비교 시스템
     ------------------------------------------------------------------------ */
  function deepCloneData(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function ensureBaselineEra() {
    if (!Array.isArray(state.eras)) state.eras = [];
    var now = new Date().toISOString();
    if (state.eras.length === 0) {
      var baseId = state.meta.activeEraId || 'era_present';
      state.meta.activeEraId = baseId;
      state.eras.push({
        id: baseId,
        name: '현재 기준 시대',
        note: '기본 작업 시대 상태',
        createdAt: now,
        updatedAt: now,
        snapshotData: deepCloneData(state.data)
      });
    } else if (!state.eras.some(function (er) { return er.id === state.meta.activeEraId; })) {
      state.meta.activeEraId = state.eras[0].id;
    }
  }

  function syncActiveEraSnapshot() {
    ensureBaselineEra();
    var cur = state.eras.find(function (er) { return er.id === state.meta.activeEraId; });
    if (cur) {
      cur.snapshotData = deepCloneData(state.data);
      cur.updatedAt = new Date().toISOString();
    }
  }

  function computeEraDiffReport(currentData, targetData) {
    var domains = [
      { key: 'pins', label: '지역 거점', nameProp: 'name' },
      { key: 'zones', label: '지도 영역·루트', nameProp: 'name' },
      { key: 'characters', label: '등장인물', nameProp: 'name' },
      { key: 'factions', label: '단체·세력', nameProp: 'name' },
      { key: 'codexEntries', label: '사전 문서', nameProp: 'title' },
      { key: 'timelineEvents', label: '연표·줄거리', nameProp: 'title' },
      { key: 'foreshadowings', label: '복선 카드', nameProp: 'title' },
      { key: 'motifs', label: '음악 모티프', nameProp: 'name' },
      { key: 'tracks', label: 'BGM 트랙', nameProp: 'title' }
    ];

    var stats = [];
    var detailLines = [];

    domains.forEach(function (dom) {
      var curArr = Array.isArray(currentData[dom.key]) ? currentData[dom.key] : [];
      var tgtArr = Array.isArray(targetData[dom.key]) ? targetData[dom.key] : [];
      var delta = curArr.length - tgtArr.length;
      stats.push({
        label: dom.label,
        curCount: curArr.length,
        tgtCount: tgtArr.length,
        delta: delta
      });

      var tgtMap = {};
      tgtArr.forEach(function (x) { tgtMap[x.id] = x; });
      var curMap = {};
      curArr.forEach(function (x) { curMap[x.id] = x; });

      var added = [];
      var modified = [];
      var removed = [];

      curArr.forEach(function (x) {
        var nm = x[dom.nameProp] || '무제';
        if (!tgtMap[x.id]) {
          added.push(nm);
        } else if (JSON.stringify(x) !== JSON.stringify(tgtMap[x.id])) {
          modified.push(nm);
        }
      });
      tgtArr.forEach(function (x) {
        if (!curMap[x.id]) {
          removed.push(x[dom.nameProp] || '무제');
        }
      });

      if (added.length || removed.length || modified.length) {
        var parts = [];
        if (added.length) parts.push('신규(' + added.join(', ') + ')');
        if (removed.length) parts.push('소멸(' + removed.join(', ') + ')');
        if (modified.length) parts.push('변경(' + modified.join(', ') + ')');
        detailLines.push('[' + dom.label + '] ' + parts.join(' / '));
      }
    });

    return { stats: stats, detailLines: detailLines };
  }

  function openEraSnapshotModal() {
    syncActiveEraSnapshot();
    persistNow();

    var compareTargetEraId = null;

    openModal({
      title: '시대 / 버전 스냅샷 분기 관리자',
      subtitle: '판 구조 이동 전후나 역사적 시대(Era) 변화에 맞춰 전체 세계관 상태를 복제·전환·비교합니다.',
      size: 'lg',
      bodyHtml:
        '<div class="form-stack">' +
        '  <form id="form-clone-era" class="sheet-box">' +
        '    <div class="sheet-box-title"><span>현재 세계관 상태를 새 시대 스냅샷으로 복제 보관</span></div>' +
        '    <div class="form-row">' +
        '      <input type="text" id="era-new-name" class="form-input" placeholder="새 시대/버전 이름 (예: 제1기 판 이동 이전, 제2부 왕도 함락 후)" required />' +
        '      <input type="text" id="era-new-note" class="form-input" placeholder="분기 메모 (선택)" />' +
        '    </div>' +
        '    <div style="display:flex;justify-content:flex-end;">' +
        '      <button type="submit" class="btn btn-primary btn-sm">+ 스냅샷 복제 생성</button>' +
        '    </div>' +
        '  </form>' +
        '  <div>' +
        '    <div class="form-label" style="margin-bottom:6px;">보관된 시대 / 버전 스냅샷 목록 (전환 시 현재 작업 자동 보존)</div>' +
        '    <div class="era-snapshot-list" id="era-list-container"></div>' +
        '  </div>' +
        '  <div id="era-compare-slot" hidden></div>' +
        '</div>',
      footerHtml: '<button type="button" class="btn btn-ghost" data-modal-cancel>닫기</button>',
      onMount: function (dialog) {
        var listWrap = dialog.querySelector('#era-list-container');
        var compareSlot = dialog.querySelector('#era-compare-slot');

        function renderEraListAndDiff() {
          syncActiveEraSnapshot();
          listWrap.innerHTML = state.eras
            .map(function (er) {
              var isCur = er.id === state.meta.activeEraId;
              var sd = er.snapshotData || {};
              var summaryCounts =
                '거점 ' + ((sd.pins || []).length) +
                ' · 인물 ' + ((sd.characters || []).length) +
                ' · 단체 ' + ((sd.factions || []).length) +
                ' · 사전 ' + ((sd.codexEntries || []).length) +
                ' · 연표 ' + ((sd.timelineEvents || []).length) +
                ' · 복선 ' + ((sd.foreshadowings || []).length) +
                ' · 음악 ' + (((sd.motifs || []).length) + ((sd.tracks || []).length));

              return (
                '<div class="era-snapshot-card' + (isCur ? ' is-current-era' : '') + '">' +
                '  <div style="display:flex;flex-direction:column;gap:3px;min-width:0;">' +
                '    <div style="display:flex;align-items:center;gap:7px;">' +
                '      <strong style="font-size:13.5px;color:' + (isCur ? 'var(--accent-gold)' : 'var(--text-primary)') + ';">' + escapeHtml(er.name) + '</strong>' +
                (isCur ? '<span class="tl-cat-badge is-macro">현재 작업 중</span>' : '') +
                '    </div>' +
                (er.note ? '<div style="font-size:12px;color:var(--text-secondary);">' + escapeHtml(er.note) + '</div>' : '') +
                '    <div style="font-size:11px;color:var(--text-muted);font-family:var(--font-mono);">' + summaryCounts + '</div>' +
                '  </div>' +
                '  <div style="display:inline-flex;align-items:center;gap:5px;flex-wrap:wrap;">' +
                (!isCur
                  ? '<button type="button" class="btn btn-primary btn-sm" data-era-switch="' + escapeHtml(er.id) + '">이 시대로 전환</button>' +
                    '<button type="button" class="btn btn-sm" data-era-compare="' + escapeHtml(er.id) + '">현재와 비교</button>'
                  : '') +
                '    <button type="button" class="btn btn-ghost btn-sm" data-era-rename="' + escapeHtml(er.id) + '">이름 변경</button>' +
                (state.eras.length > 1
                  ? '<button type="button" class="btn btn-danger btn-sm" data-era-del="' + escapeHtml(er.id) + '">삭제</button>'
                  : '') +
                '  </div>' +
                '</div>'
              );
            })
            .join('');

          var swBtns = listWrap.querySelectorAll('[data-era-switch]');
          for (var i = 0; i < swBtns.length; i++) {
            swBtns[i].addEventListener('click', function (ev) {
              var targetId = ev.currentTarget.getAttribute('data-era-switch');
              var targetEra = state.eras.find(function (x) { return x.id === targetId; });
              if (!targetEra) return;
              syncActiveEraSnapshot();
              state.meta.activeEraId = targetEra.id;
              state.data = normalizeState({ data: deepCloneData(targetEra.snapshotData) }).data;
              persistNow();
              rerenderAllModules();
              renderEraListAndDiff();
              toast('"' + targetEra.name + '" 시대로 전환되었습니다.', 'success');
            });
          }

          var cmpBtns = listWrap.querySelectorAll('[data-era-compare]');
          for (var j = 0; j < cmpBtns.length; j++) {
            cmpBtns[j].addEventListener('click', function (ev) {
              compareTargetEraId = ev.currentTarget.getAttribute('data-era-compare');
              renderComparisonBox();
            });
          }

          var renBtns = listWrap.querySelectorAll('[data-era-rename]');
          for (var r = 0; r < renBtns.length; r++) {
            renBtns[r].addEventListener('click', function (ev) {
              var eid = ev.currentTarget.getAttribute('data-era-rename');
              var erObj = state.eras.find(function (x) { return x.id === eid; });
              if (!erObj) return;
              var nextName = global.prompt('시대 스냅샷의 새 이름을 입력하세요:', erObj.name);
              if (nextName && nextName.trim()) {
                erObj.name = nextName.trim();
                persistNow();
                renderEraListAndDiff();
              }
            });
          }

          var delBtns = listWrap.querySelectorAll('[data-era-del]');
          for (var k = 0; k < delBtns.length; k++) {
            delBtns[k].addEventListener('click', function (ev) {
              var eid = ev.currentTarget.getAttribute('data-era-del');
              var erObj = state.eras.find(function (x) { return x.id === eid; });
              if (!erObj || state.eras.length <= 1) return;
              if (!global.confirm('"' + erObj.name + '" 시대 스냅샷을 삭제하시겠습니까?')) return;
              state.eras = state.eras.filter(function (x) { return x.id !== eid; });
              if (state.meta.activeEraId === eid) {
                var fallback = state.eras[0];
                state.meta.activeEraId = fallback.id;
                state.data = normalizeState({ data: deepCloneData(fallback.snapshotData) }).data;
                rerenderAllModules();
              }
              if (compareTargetEraId === eid) compareTargetEraId = null;
              persistNow();
              renderEraListAndDiff();
            });
          }

          renderComparisonBox();
        }

        function renderComparisonBox() {
          if (!compareTargetEraId) {
            compareSlot.hidden = true;
            compareSlot.innerHTML = '';
            return;
          }
          var curEra = state.eras.find(function (x) { return x.id === state.meta.activeEraId; });
          var tgtEra = state.eras.find(function (x) { return x.id === compareTargetEraId; });
          if (!curEra || !tgtEra) {
            compareSlot.hidden = true;
            return;
          }

          var report = computeEraDiffReport(state.data, tgtEra.snapshotData || {});
          compareSlot.hidden = false;
          compareSlot.innerHTML =
            '<div class="era-diff-box">' +
            '  <div class="sheet-box-title">' +
            '    <span>시대 비교: [' + escapeHtml(tgtEra.name) + '] &rarr; [' + escapeHtml(curEra.name) + '(현재)]</span>' +
            '    <button type="button" class="btn-xs" id="btn-close-era-diff">닫기</button>' +
            '  </div>' +
            '  <div class="era-diff-grid">' +
            report.stats
              .map(function (st) {
                var cls = st.delta > 0 ? 'is-plus' : (st.delta < 0 ? 'is-minus' : 'is-same');
                var sign = st.delta > 0 ? '+' + st.delta : String(st.delta);
                return (
                  '<div class="era-diff-stat">' +
                  '  <span style="color:var(--text-muted);">' + escapeHtml(st.label) + '</span>' +
                  '  <span class="era-diff-delta ' + cls + '">' + st.tgtCount + ' &rarr; ' + st.curCount + ' (' + sign + ')</span>' +
                  '</div>'
                );
              })
              .join('') +
            '  </div>' +
            (report.detailLines.length
              ? '<div style="font-size:12px;color:var(--text-secondary);line-height:1.65;max-height:140px;overflow-y:auto;">' +
                report.detailLines.map(function (l) { return '<div>· ' + escapeHtml(l) + '</div>'; }).join('') +
                '</div>'
              : '<div class="form-hint">두 시대 스냅샷의 설정 데이터가 완전히 동일합니다.</div>') +
            '</div>';

          compareSlot.querySelector('#btn-close-era-diff').addEventListener('click', function () {
            compareTargetEraId = null;
            renderComparisonBox();
          });
        }

        renderEraListAndDiff();
        dialog.querySelector('[data-modal-cancel]').addEventListener('click', closeModal);

        dialog.querySelector('#form-clone-era').addEventListener('submit', function (ev) {
          ev.preventDefault();
          var nameIn = dialog.querySelector('#era-new-name');
          var noteIn = dialog.querySelector('#era-new-note');
          var erName = (nameIn.value || '').trim();
          if (!erName) return;

          syncActiveEraSnapshot();
          var now = new Date().toISOString();
          var newEra = {
            id: uid('era'),
            name: erName,
            note: (noteIn.value || '').trim(),
            createdAt: now,
            updatedAt: now,
            snapshotData: deepCloneData(state.data)
          };
          state.eras.push(newEra);
          nameIn.value = '';
          noteIn.value = '';
          persistNow();
          renderEraListAndDiff();
          toast('"' + erName + '" 시대 스냅샷이 복제·보관되었습니다.', 'success');
        });
      }
    });
  }

  /* ------------------------------------------------------------------------
     10-E. Obsidian 호환 마크다운(.md) · [[위키링크]] 추출기 & 순수 JS .zip 빌더
     ------------------------------------------------------------------------ */
  function safeFileName(name) {
    var s = String(name || '무제').replace(/[\\/:*?"<>|#[\]^|]/g, '_').trim();
    return s || '무제';
  }

  function convertMentionsToObsidianLinks(text) {
    if (!text) return '';
    var out = String(text);
    if (out.indexOf('@') === -1) return out;
    var sorted = getAllEntities().sort(function (a, b) {
      return b.name.length - a.name.length;
    });
    for (var i = 0; i < sorted.length; i++) {
      var token = '@' + sorted[i].name;
      if (out.indexOf(token) !== -1) {
        out = out.split(token).join('[[' + sorted[i].name + ']]');
      }
    }
    return out;
  }

  function buildObsidianMarkdownFiles() {
    var d = state.data;
    var activeEraObj = (state.eras || []).find(function (er) { return er.id === state.meta.activeEraId; });
    var eraTitle = activeEraObj ? activeEraObj.name : '현재 시대';
    var files = [];

    var pinMap = {};
    (d.pins || []).forEach(function (p) { pinMap[p.id] = p; });
    var charMap = {};
    (d.characters || []).forEach(function (c) { charMap[c.id] = c; });
    var facMap = {};
    (d.factions || []).forEach(function (f) { facMap[f.id] = f; });
    var tlMap = {};
    (d.timelineEvents || []).forEach(function (t) { tlMap[t.id] = t; });
    var catMap = {};
    (d.codexCategories || []).forEach(function (cat) { catMap[cat.id] = cat.name; });

    /* 1. 지역 거점 시트 (01_Locations/) */
    (d.pins || []).forEach(function (p) {
      var mapName = d.maps && d.maps[p.mapId] ? d.maps[p.mapId].name : '세계 지도';
      var linkedChars = (p.linkedCharacterIds || [])
        .map(function (id) { return charMap[id] ? '[[' + charMap[id].name + ']]' : ''; })
        .filter(Boolean);
      var linkedEvents = (p.linkedEventIds || [])
        .map(function (id) { return tlMap[id] ? '[[' + tlMap[id].title + ']]' : ''; })
        .filter(Boolean);
      var linkedPins = (p.linkedPinIds || [])
        .map(function (id) { return pinMap[id] ? '[[' + pinMap[id].name + ']]' : ''; })
        .filter(Boolean);

      var md =
        '---\n' +
        'type: location\n' +
        'pin_type: ' + (p.type === 'portal' ? 'portal' : 'landmark') + '\n' +
        'map: "' + mapName.replace(/"/g, '\\"') + '"\n' +
        'era: "' + eraTitle.replace(/"/g, '\\"') + '"\n' +
        (p.climate ? 'climate: "' + p.climate.replace(/"/g, '\\"') + '"\n' : '') +
        '---\n\n' +
        '# ' + p.name + '\n\n' +
        '- **소속 지도**: ' + mapName + ' (' + (p.x * 100).toFixed(1) + '%, ' + (p.y * 100).toFixed(1) + '%)\n' +
        (p.climate ? '- **기후/지형**: ' + p.climate + '\n' : '') +
        (Array.isArray(p.tags) && p.tags.length ? '- **태그**: ' + p.tags.map(function (t) { return '#' + t.replace(/\s+/g, '_'); }).join(' ') + '\n' : '') +
        '\n## 지역 설명\n\n' +
        (convertMentionsToObsidianLinks(p.body) || '_설명 없음_') + '\n\n' +
        (linkedChars.length ? '## 연관 인물\n- ' + linkedChars.join('\n- ') + '\n\n' : '') +
        (linkedEvents.length ? '## 연관 사건\n- ' + linkedEvents.join('\n- ') + '\n\n' : '') +
        (linkedPins.length ? '## 연결 지역\n- ' + linkedPins.join('\n- ') + '\n' : '');

      files.push({ path: '01_Locations/' + safeFileName(p.name) + '.md', content: md, title: p.name, group: '지역 설정' });
    });

    /* 2. 등장인물 시트 (02_Characters/) */
    (d.characters || []).forEach(function (c) {
      var facLinks = (c.factionIds || [])
        .map(function (id) { return facMap[id] ? '[[' + facMap[id].name + ']]' : ''; })
        .filter(Boolean);
      var locLink = c.trackLocation && c.currentPinId && pinMap[c.currentPinId]
        ? '[[' + pinMap[c.currentPinId].name + ']]'
        : '';
      var relLines = (d.relations || [])
        .filter(function (r) { return r.graphType === 'character' && (r.sourceId === c.id || r.targetId === c.id); })
        .map(function (r) {
          var otherId = r.sourceId === c.id ? r.targetId : r.sourceId;
          var other = charMap[otherId];
          return other ? '- [[' + other.name + ']] (' + (r.label || r.styleType) + ')' : '';
        })
        .filter(Boolean);

      var md =
        '---\n' +
        'type: character\n' +
        'era: "' + eraTitle.replace(/"/g, '\\"') + '"\n' +
        (c.rank ? 'rank: "' + c.rank.replace(/"/g, '\\"') + '"\n' : '') +
        (c.race ? 'race: "' + c.race.replace(/"/g, '\\"') + '"\n' : '') +
        '---\n\n' +
        '# ' + c.name + '\n\n' +
        (c.oneLineSummary ? '> ' + convertMentionsToObsidianLinks(c.oneLineSummary) + '\n\n' : '') +
        '- **나이**: ' + (c.age || '-') + '\n' +
        '- **종족 / 혈통**: ' + [c.race, c.lineage].filter(Boolean).join(' · ') + '\n' +
        '- **계층 / 위계**: ' + (c.rank || '-') + '\n' +
        (facLinks.length ? '- **소속 집단**: ' + facLinks.join(', ') + '\n' : '') +
        (locLink ? '- **현재 위치**: ' + locLink + '\n' : '') +
        (Array.isArray(c.magicTags) && c.magicTags.length ? '- **능력 분류**: ' + c.magicTags.join(', ') + '\n' : '') +
        (c.magicSystem ? '\n## 마법 · 고유 능력\n\n' + convertMentionsToObsidianLinks(c.magicSystem) + '\n' : '') +
        (c.tmiText ? '\n## TMI · 자유 메모\n\n' + convertMentionsToObsidianLinks(c.tmiText) + '\n' : '') +
        (Array.isArray(c.tmiTextBoxes) && c.tmiTextBoxes.length
          ? '\n' + c.tmiTextBoxes.map(function (tb) { return tb.text ? convertMentionsToObsidianLinks(tb.text) : ''; }).filter(Boolean).join('\n\n') + '\n'
          : '') +
        '\n## 작중 행적 및 설정\n\n' +
        (convertMentionsToObsidianLinks(c.biography) || '_내용 없음_') + '\n' +
        (relLines.length ? '\n## 인물 관계망\n' + relLines.join('\n') + '\n' : '');

      files.push({ path: '02_Characters/' + safeFileName(c.name) + '.md', content: md, title: c.name, group: '등장인물' });
    });

    /* 3. 단체·세력 시트 (03_Factions/) */
    (d.factions || []).forEach(function (f) {
      var members = (d.characters || [])
        .filter(function (c) { return Array.isArray(c.factionIds) && c.factionIds.indexOf(f.id) !== -1; })
        .map(function (c) { return '- [[' + c.name + ']]'; });

      var md =
        '---\n' +
        'type: faction\n' +
        'era: "' + eraTitle.replace(/"/g, '\\"') + '"\n' +
        '---\n\n' +
        '# ' + f.name + '\n\n' +
        (f.oneLineSummary ? '> ' + convertMentionsToObsidianLinks(f.oneLineSummary) + '\n\n' : '') +
        '- **분류 / 위계**: ' + (f.rank || '-') + '\n' +
        '- **수장 / 지도부**: ' + (f.leader ? convertMentionsToObsidianLinks(f.leader) : '-') + '\n' +
        '- **핵심 이념**: ' + (f.ideology ? convertMentionsToObsidianLinks(f.ideology) : '-') + '\n\n' +
        '## 세력 연혁 및 상세 설정\n\n' +
        (convertMentionsToObsidianLinks(f.history) || '_내용 없음_') + '\n' +
        (members.length ? '\n## 소속 인물\n' + members.join('\n') + '\n' : '');

      files.push({ path: '03_Factions/' + safeFileName(f.name) + '.md', content: md, title: f.name, group: '단체·세력' });
    });

    /* 4. 세계관 대사전 항목 (04_Codex/[카테고리]/) */
    (d.codexEntries || []).forEach(function (ce) {
      var catName = catMap[ce.categoryId] || '용어';
      var md =
        '---\n' +
        'type: codex\n' +
        'category: "' + catName.replace(/"/g, '\\"') + '"\n' +
        'era: "' + eraTitle.replace(/"/g, '\\"') + '"\n' +
        '---\n\n' +
        '# ' + ce.title + '\n\n' +
        (ce.subtitle ? '*' + convertMentionsToObsidianLinks(ce.subtitle) + '*\n\n' : '') +
        '- **카테고리**: ' + catName + '\n' +
        (Array.isArray(ce.tags) && ce.tags.length ? '- **태그**: ' + ce.tags.map(function (t) { return '#' + t.replace(/\s+/g, '_'); }).join(' ') + '\n' : '') +
        '\n---\n\n' +
        (convertMentionsToObsidianLinks(ce.body) || '_본문 없음_') + '\n' +
        (Array.isArray(ce.bodyTextBoxes) && ce.bodyTextBoxes.length
          ? '\n' + ce.bodyTextBoxes.map(function (tb) { return tb.text ? convertMentionsToObsidianLinks(tb.text) : ''; }).filter(Boolean).join('\n\n') + '\n'
          : '');

      files.push({
        path: '04_Codex/' + safeFileName(catName) + '/' + safeFileName(ce.title) + '.md',
        content: md,
        title: ce.title,
        group: '사전 (' + catName + ')'
      });
    });

    /* 5. 줄거리·연표 (05_Timeline/) */
    (d.timelineEvents || []).forEach(function (te) {
      var md =
        '---\n' +
        'type: timeline\n' +
        'category: "' + (te.category || 'macro') + '"\n' +
        '---\n\n' +
        '# ' + te.title + '\n\n' +
        (te.eraLabel ? '- **연대/시점**: ' + te.eraLabel + '\n' : '') +
        (te.chapterLabel ? '- **장(Chapter)**: ' + te.chapterLabel + '\n' : '') +
        '\n' +
        (convertMentionsToObsidianLinks(te.body) || '_내용 없음_') + '\n';

      files.push({ path: '05_Timeline/' + safeFileName(te.title) + '.md', content: md, title: te.title, group: '줄거리·연표' });
    });

    /* 6. 복선 수첩 (06_Foreshadowing/) */
    (d.foreshadowings || []).forEach(function (fs) {
      var stLabel = fs.status === 'recovered' ? '회수 완료' : (fs.status === 'in_progress' ? '진행 중' : '미회수');
      var md =
        '---\n' +
        'type: foreshadowing\n' +
        'status: "' + stLabel + '"\n' +
        '---\n\n' +
        '# ' + fs.title + '\n\n' +
        '- **상태**: [' + stLabel + ']\n' +
        (fs.plantedAt ? '- **투척 시점**: ' + convertMentionsToObsidianLinks(fs.plantedAt) + '\n' : '') +
        (fs.payoffPlan ? '- **회수 계획**: ' + convertMentionsToObsidianLinks(fs.payoffPlan) + '\n' : '') +
        '\n' +
        (convertMentionsToObsidianLinks(fs.body) || '_내용 없음_') + '\n';

      files.push({ path: '06_Foreshadowing/' + safeFileName(fs.title) + '.md', content: md, title: fs.title, group: '복선 수첩' });
    });

    /* 7. 음악·라이트모티프 (07_Music/) */
    var motifMap = {};
    (d.motifs || []).forEach(function (m) {
      var mTitle = m.code ? m.code + ' ' + m.name : m.name;
      motifMap[m.id] = mTitle;
      var md =
        '---\n' +
        'type: motif\n' +
        (m.code ? 'code: "' + m.code.replace(/"/g, '\\"') + '"\n' : '') +
        (m.emotion ? 'emotion: "' + m.emotion.replace(/"/g, '\\"') + '"\n' : '') +
        '---\n\n' +
        '# ' + mTitle + '\n\n' +
        (m.emotion ? '- **핵심 정서**: ' + m.emotion + '\n' : '') +
        (Array.isArray(m.instruments) && m.instruments.length ? '- **주 사용 악기**: ' + m.instruments.join(', ') + '\n' : '') +
        (m.progressionMemo ? '\n## 계이름 · 코드 진행 메모\n\n```\n' + m.progressionMemo + '\n```\n' : '') +
        '\n## 서사적 의미 및 메모\n\n' +
        (convertMentionsToObsidianLinks(m.body) || '_내용 없음_') + '\n';
      files.push({ path: '07_Music/Motifs/' + safeFileName(mTitle) + '.md', content: md, title: mTitle, group: '음악 모티프' });
    });

    (d.tracks || []).forEach(function (tr) {
      var cueLines = (tr.cueTags || []).map(function (cue) {
        var rng = cue.startTime ? (cue.endTime ? cue.startTime + ' ~ ' + cue.endTime : cue.startTime) : '-';
        var mLink = cue.motifId && motifMap[cue.motifId] ? '[[' + motifMap[cue.motifId] + ']]' : '';
        var note = convertMentionsToObsidianLinks(cue.variationNote || cue.note || '');
        return '- `' + rng + '` ' + [mLink, note].filter(Boolean).join(' — ');
      });
      var md =
        '---\n' +
        'type: bgm_track\n' +
        (tr.bpm ? 'bpm: "' + String(tr.bpm).replace(/"/g, '\\"') + '"\n' : '') +
        (tr.musicalKey ? 'key: "' + tr.musicalKey.replace(/"/g, '\\"') + '"\n' : '') +
        (tr.timeSignature ? 'time_signature: "' + tr.timeSignature.replace(/"/g, '\\"') + '"\n' : '') +
        '---\n\n' +
        '# ' + tr.title + '\n\n' +
        '- **구분**: ' + (tr.category || '-') + '\n' +
        '- **BPM / 조성 / 박자**: ' + [tr.bpm ? tr.bpm + ' BPM' : '', tr.musicalKey, tr.timeSignature].filter(Boolean).join(' · ') + '\n\n' +
        (cueLines.length ? '## 타임스탬프 모티프 구간\n\n' + cueLines.join('\n') + '\n\n' : '') +
        '## 곡 해설 및 연출 메모\n\n' +
        (convertMentionsToObsidianLinks(tr.description) || '_내용 없음_') + '\n';
      files.push({ path: '07_Music/Tracks/' + safeFileName(tr.title) + '.md', content: md, title: tr.title, group: 'BGM 트랙' });
    });

    /* 00_World_Index.md (Obsidian MOC 대목차) */
    var indexLines = [
      '# ' + (state.meta.projectTitle || 'WorldStudio') + ' — 세계관 마스터 색인',
      '',
      '- **기준 시대**: ' + eraTitle,
      '- **추출 시각**: ' + new Date().toLocaleString('ko-KR'),
      ''
    ];
    var grouped = {};
    files.forEach(function (f) {
      if (!grouped[f.group]) grouped[f.group] = [];
      grouped[f.group].push('[[' + f.title + ']]');
    });
    Object.keys(grouped).forEach(function (gName) {
      indexLines.push('## ' + gName);
      grouped[gName].forEach(function (wl) {
        indexLines.push('- ' + wl);
      });
      indexLines.push('');
    });

    files.unshift({
      path: '00_World_Index.md',
      content: indexLines.join('\n'),
      title: '00_World_Index',
      group: '마스터 색인'
    });

    return files;
  }

  /* 순수 JS 표준 PKZIP (무압축 Store + CRC32 + UTF-8 파일명 플래그) 생성기 */
  var crcTable = null;
  function crc32Bytes(u8) {
    if (!crcTable) {
      crcTable = new Uint32Array(256);
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) {
          c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
        }
        crcTable[n] = c >>> 0;
      }
    }
    var crc = 0xffffffff;
    for (var i = 0; i < u8.length; i++) {
      crc = crcTable[(crc ^ u8[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function createUncompressedZipBlob(fileEntries) {
    var encoder = new TextEncoder();
    var localParts = [];
    var centralParts = [];
    var offset = 0;

    var now = new Date();
    var dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xffff;
    var dosDate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xffff;

    for (var i = 0; i < fileEntries.length; i++) {
      var nameBytes = encoder.encode(fileEntries[i].path);
      var dataBytes = encoder.encode(fileEntries[i].content);
      var crc = crc32Bytes(dataBytes);
      var size = dataBytes.length;

      var lhdr = new Uint8Array(30 + nameBytes.length);
      var ldv = new DataView(lhdr.buffer);
      ldv.setUint32(0, 0x04034b50, true);
      ldv.setUint16(4, 20, true);
      ldv.setUint16(6, 0x0800, true); /* UTF-8 파일명 비트 */
      ldv.setUint16(8, 0, true);
      ldv.setUint16(10, dosTime, true);
      ldv.setUint16(12, dosDate, true);
      ldv.setUint32(14, crc, true);
      ldv.setUint32(18, size, true);
      ldv.setUint32(22, size, true);
      ldv.setUint16(26, nameBytes.length, true);
      ldv.setUint16(28, 0, true);
      lhdr.set(nameBytes, 30);

      localParts.push(lhdr, dataBytes);

      var chdr = new Uint8Array(46 + nameBytes.length);
      var cdv = new DataView(chdr.buffer);
      cdv.setUint32(0, 0x02014b50, true);
      cdv.setUint16(4, 20, true);
      cdv.setUint16(6, 20, true);
      cdv.setUint16(8, 0x0800, true);
      cdv.setUint16(10, 0, true);
      cdv.setUint16(12, dosTime, true);
      cdv.setUint16(14, dosDate, true);
      cdv.setUint32(16, crc, true);
      cdv.setUint32(20, size, true);
      cdv.setUint32(24, size, true);
      cdv.setUint16(28, nameBytes.length, true);
      cdv.setUint16(30, 0, true);
      cdv.setUint16(32, 0, true);
      cdv.setUint16(34, 0, true);
      cdv.setUint16(36, 0, true);
      cdv.setUint32(38, 0, true);
      cdv.setUint32(42, offset, true);
      chdr.set(nameBytes, 46);

      centralParts.push(chdr);
      offset += lhdr.length + size;
    }

    var centralSize = 0;
    for (var c = 0; c < centralParts.length; c++) centralSize += centralParts[c].length;

    var eocd = new Uint8Array(22);
    var edv = new DataView(eocd.buffer);
    edv.setUint32(0, 0x06054b50, true);
    edv.setUint16(4, 0, true);
    edv.setUint16(6, 0, true);
    edv.setUint16(8, fileEntries.length, true);
    edv.setUint16(10, fileEntries.length, true);
    edv.setUint32(12, centralSize, true);
    edv.setUint32(16, offset, true);
    edv.setUint16(20, 0, true);

    return new Blob(localParts.concat(centralParts, [eocd]), { type: 'application/zip' });
  }

  function triggerBlobDownload(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  function exportObsidianVaultZip() {
    var mdFiles = buildObsidianMarkdownFiles();
    var zipBlob = createUncompressedZipBlob(mdFiles);
    var safeTitle = safeFileName(state.meta.projectTitle || 'WorldStudio');
    triggerBlobDownload(zipBlob, safeTitle + '_Obsidian_Vault.zip');
    toast('Obsidian 호환 볼트(.zip, 총 ' + mdFiles.length + '개 문서)를 내보냈습니다.', 'success');
  }

  function exportObsidianSingleMd() {
    var mdFiles = buildObsidianMarkdownFiles();
    var joined = mdFiles
      .map(function (f) {
        return '<!-- FILE: ' + f.path + ' -->\n' + f.content;
      })
      .join('\n\n---\n\n');
    var blob = new Blob([joined], { type: 'text/markdown;charset=utf-8' });
    var safeTitle = safeFileName(state.meta.projectTitle || 'WorldStudio');
    triggerBlobDownload(blob, safeTitle + '_Obsidian_통합문서.md');
    toast('Obsidian 호환 통합 마크다운(.md)을 내보냈습니다.', 'success');
  }

  /* ------------------------------------------------------------------------
     10-F. 전체 스튜디오 배경 이미지 · 불투명(블러) 농도 · 검정/밝은 배경 전환 시스템
     ------------------------------------------------------------------------ */
  var BG_PRESETS = [
    {
      id: 'alpine-lake',
      label: '에메랄드 설봉 호수',
      sub: '밝은 산맥과 호수 풍경 (기본)',
      cssBg: 'url("backgrounds/alpine-lake.jpg")'
    },
    {
      id: 'glacial-sky',
      label: '청록 빙하호와 창공',
      sub: '시원한 하늘빛 · 청록 수면',
      cssBg: 'url("backgrounds/glacial-sky.jpg")'
    },
    {
      id: 'highland-meadow',
      label: '초원 계곡과 맑은 하늘',
      sub: '화사한 녹음과 맑은 구름',
      cssBg: 'url("backgrounds/highland-meadow.jpg")'
    },
    {
      id: 'sky-mist',
      label: '맑은 하늘빛 안개',
      sub: '단색 그라데이션 (이미지 없음)',
      cssBg: 'linear-gradient(150deg, #6ba2cc 0%, #92bed8 42%, #a8c9b8 78%, #6c8f76 100%)'
    },
    {
      id: 'custom',
      label: '내 배경 사진 직접 등록',
      sub: '원하는 풍경·일러스트 업로드',
      cssBg: 'linear-gradient(135deg, #3c5369 0%, #243342 100%)'
    },
    {
      id: 'pure-dark',
      label: '검정 배경 (클래식 다크)',
      sub: '차분한 기본 어두운 배경',
      cssBg: 'radial-gradient(circle at 50% 35%, #191f2b 0%, #0b0e14 85%)'
    }
  ];

  function ensureAppearanceObj() {
    if (!state.meta.appearance || typeof state.meta.appearance !== 'object') {
      state.meta.appearance = createDefaultAppearance();
    }
    return state.meta.appearance;
  }

  function applyAppearanceToDOM() {
    var app = ensureAppearanceObj();
    var body = document.body;
    var rootStyle = document.documentElement && document.documentElement.style;
    var layerEl = document.getElementById('app-backdrop-layer');
    var photoEl = document.getElementById('app-backdrop-photo');
    if (!body || !rootStyle) return;

    var isPureDark = app.bgPreset === 'pure-dark';
    var effectiveTone = isPureDark ? 'solid-dark' : (app.panelTone || 'frosted-slate');

    body.setAttribute('data-bg-mode', isPureDark ? 'dark' : 'scenic');
    body.setAttribute('data-panel-tone', effectiveTone);

    var blurVal = typeof app.blurPx === 'number' ? app.blurPx : 28;
    var veilVal = typeof app.veilOpacity === 'number' ? app.veilOpacity : 0.22;
    rootStyle.setProperty('--bg-blur', blurVal + 'px');
    rootStyle.setProperty('--bg-veil-alpha', String(veilVal));

    if (layerEl && photoEl) {
      if (isPureDark) {
        layerEl.hidden = true;
        photoEl.style.backgroundImage = 'none';
      } else {
        layerEl.hidden = false;
        if (app.bgPreset === 'custom' && app.customBgAssetId) {
          AssetVault.get(app.customBgAssetId).then(function (storedUrl) {
            if (ensureAppearanceObj().bgPreset !== 'custom') return;
            if (storedUrl && typeof storedUrl === 'string') {
              photoEl.style.backgroundImage = 'url("' + storedUrl + '")';
            } else {
              photoEl.style.backgroundImage = 'url("backgrounds/alpine-lake.jpg")';
            }
          });
        } else {
          var presetDef = BG_PRESETS.find(function (p) { return p.id === app.bgPreset; }) || BG_PRESETS[0];
          photoEl.style.backgroundImage = presetDef.cssBg;
        }
      }
    }

    emit('appearance:changed', app);
  }

  function openThemeSettingsModal() {
    var app = ensureAppearanceObj();
    var snapshotBefore = JSON.parse(JSON.stringify(app));
    var committed = false;

    var cardsHtml = BG_PRESETS.map(function (p) {
      var isSel = app.bgPreset === p.id;
      return (
        '<button type="button" class="theme-bg-card' + (isSel ? ' is-selected' : '') + '" data-bg-preset="' + p.id + '">' +
        '  <div class="theme-bg-thumb" id="thumb-bg-' + p.id + '" style="background-image:' + p.cssBg.replace(/"/g, "'") + ';">' +
        (p.id !== 'pure-dark' ? '<span class="theme-bg-frost-preview"></span>' : '') +
        '  </div>' +
        '  <div class="theme-bg-label">' + escapeHtml(p.label) + '</div>' +
        '  <div class="theme-bg-sub">' + escapeHtml(p.sub) + '</div>' +
        '</button>'
      );
    }).join('');

    openModal({
      title: '스튜디오 배경 · 밝기 테마 설정',
      subtitle: '밝은 풍경 배경(불투명 유리 블러)부터 화사한 라이트 패널, 클래식 검정 배경까지 즉시 전환합니다.',
      size: 'lg',
      onClose: function () {
        if (!committed) {
          state.meta.appearance = snapshotBefore;
          applyAppearanceToDOM();
        }
      },
      bodyHtml:
        '<div class="form-stack">' +
        '  <div class="form-group">' +
        '    <label class="form-label">1. 뒷배경 선택 (밝은 자연 풍경 / 사용자 사진 / 검정 배경)</label>' +
        '    <div class="theme-bg-grid" id="theme-bg-grid">' + cardsHtml + '</div>' +
        '  </div>' +
        '  <div class="sheet-box" id="theme-custom-upload-box"' + (app.bgPreset !== 'custom' ? ' hidden' : '') + '>' +
        '    <div class="sheet-box-title"><span>내 배경 이미지 파일 선택 (PC · 스마트폰 사진첩)</span></div>' +
        '    <input type="file" id="theme-custom-file" accept="image/*" class="form-input" style="padding:6px;" />' +
        '    <div class="form-hint" id="theme-custom-hint">' +
        (app.customBgFileName ? '현재 등록된 배경: ' + escapeHtml(app.customBgFileName) : '원하는 밝은 풍경이나 세계관 일러스트를 올리면 뒷배경에 불투명하게 깔립니다.') +
        '    </div>' +
        '  </div>' +
        '  <div class="sheet-box" id="theme-scenic-controls"' + (app.bgPreset === 'pure-dark' ? ' hidden' : '') + '>' +
        '    <div class="sheet-box-title"><span>2. 뒷배경 불투명도(블러) 및 창 패널 밝기 조절 (실시간 미리보기)</span></div>' +
        '    <div class="form-group">' +
        '      <label class="form-label">창 · 카드 패널 스타일</label>' +
        '      <div class="graph-mode-switch" id="theme-panel-tone-switch" style="display:flex;flex-wrap:wrap;">' +
        '        <button type="button" class="graph-mode-btn' + (app.panelTone === 'frosted-slate' ? ' is-active' : '') + '" data-panel-tone-btn="frosted-slate">반투명 유리 패널 (참조 스타일)</button>' +
        '        <button type="button" class="graph-mode-btn' + (app.panelTone === 'frosted-light' ? ' is-active' : '') + '" data-panel-tone-btn="frosted-light">화사한 밝은 패널 (라이트)</button>' +
        '        <button type="button" class="graph-mode-btn' + (app.panelTone === 'solid-dark' ? ' is-active' : '') + '" data-panel-tone-btn="solid-dark">진한 다크 패널</button>' +
        '      </div>' +
        '    </div>' +
        '    <div class="form-row">' +
        '      <div class="form-group">' +
        '        <div style="display:flex;justify-content:space-between;">' +
        '          <label class="form-label" for="theme-blur-range">뒷배경 흐림 · 불투명 유리 강도</label>' +
        '          <span class="form-hint" id="theme-blur-val">' + app.blurPx + ' px</span>' +
        '        </div>' +
        '        <input type="range" id="theme-blur-range" min="0" max="52" step="2" value="' + app.blurPx + '" />' +
        '      </div>' +
        '      <div class="form-group">' +
        '        <div style="display:flex;justify-content:space-between;">' +
        '          <label class="form-label" for="theme-veil-range">뒷배경 차분함 (틴트 농도)</label>' +
        '          <span class="form-hint" id="theme-veil-val">' + Math.round(app.veilOpacity * 100) + '%</span>' +
        '        </div>' +
        '        <input type="range" id="theme-veil-range" min="0" max="0.65" step="0.03" value="' + app.veilOpacity + '" />' +
        '      </div>' +
        '    </div>' +
        '  </div>' +
        '</div>',
      footerHtml:
        '<button type="button" class="btn btn-ghost" data-modal-cancel>취소</button>' +
        '<button type="button" class="btn btn-primary" id="btn-save-theme">배경 설정 적용</button>',
      onMount: function (dialog) {
        var presetBtns = dialog.querySelectorAll('[data-bg-preset]');
        var customBox = dialog.querySelector('#theme-custom-upload-box');
        var scenicBox = dialog.querySelector('#theme-scenic-controls');
        var customFileIn = dialog.querySelector('#theme-custom-file');
        var customHint = dialog.querySelector('#theme-custom-hint');
        var toneBtns = dialog.querySelectorAll('[data-panel-tone-btn]');
        var blurRange = dialog.querySelector('#theme-blur-range');
        var blurValTxt = dialog.querySelector('#theme-blur-val');
        var veilRange = dialog.querySelector('#theme-veil-range');
        var veilValTxt = dialog.querySelector('#theme-veil-val');
        var customThumb = dialog.querySelector('#thumb-bg-custom');

        if (app.customBgAssetId && customThumb) {
          AssetVault.get(app.customBgAssetId).then(function (u) {
            if (u && typeof u === 'string') {
              customThumb.style.backgroundImage = 'url("' + u + '")';
            }
          });
        }

        function refreshControlsUI() {
          for (var i = 0; i < presetBtns.length; i++) {
            presetBtns[i].classList.toggle('is-selected', presetBtns[i].getAttribute('data-bg-preset') === app.bgPreset);
          }
          for (var j = 0; j < toneBtns.length; j++) {
            toneBtns[j].classList.toggle('is-active', toneBtns[j].getAttribute('data-panel-tone-btn') === app.panelTone);
          }
          customBox.hidden = app.bgPreset !== 'custom';
          scenicBox.hidden = app.bgPreset === 'pure-dark';
          applyAppearanceToDOM();
        }

        for (var i = 0; i < presetBtns.length; i++) {
          presetBtns[i].addEventListener('click', function (ev) {
            app.bgPreset = ev.currentTarget.getAttribute('data-bg-preset') || 'alpine-lake';
            refreshControlsUI();
          });
        }

        for (var j = 0; j < toneBtns.length; j++) {
          toneBtns[j].addEventListener('click', function (ev) {
            app.panelTone = ev.currentTarget.getAttribute('data-panel-tone-btn') || 'frosted-slate';
            refreshControlsUI();
          });
        }

        blurRange.addEventListener('input', function () {
          app.blurPx = parseInt(blurRange.value, 10) || 0;
          blurValTxt.textContent = app.blurPx + ' px';
          applyAppearanceToDOM();
        });

        veilRange.addEventListener('input', function () {
          app.veilOpacity = parseFloat(veilRange.value) || 0;
          veilValTxt.textContent = Math.round(app.veilOpacity * 100) + '%';
          applyAppearanceToDOM();
        });

        customFileIn.addEventListener('change', function (ev) {
          var f = ev.target.files && ev.target.files[0];
          if (!f) return;
          var reader = new FileReader();
          reader.onload = function (loadEv) {
            var dataUrl = String(loadEv.target.result || '');
            var assetId = app.customBgAssetId || 'bg_custom_wallpaper';
            AssetVault.put(assetId, dataUrl).then(function () {
              app.customBgAssetId = assetId;
              app.customBgFileName = f.name;
              app.bgPreset = 'custom';
              customHint.textContent = '등록 완료: ' + f.name;
              if (customThumb) customThumb.style.backgroundImage = 'url("' + dataUrl + '")';
              refreshControlsUI();
            });
          };
          reader.readAsDataURL(f);
        });

        dialog.querySelector('[data-modal-cancel]').addEventListener('click', closeModal);
        dialog.querySelector('#btn-save-theme').addEventListener('click', function () {
          committed = true;
          persistNow();
          closeModal();
          toast('스튜디오 배경 및 테마 설정이 적용되었습니다.', 'success');
        });
      }
    });
  }

  /* ------------------------------------------------------------------------
     10-G. MapBuilder Suite 통합 번들(WorldStudioMapBundle v1) 스마트 병합(Upsert) & 실시간 브릿지
     ------------------------------------------------------------------------ */
  function unionStringArrays(existingArr, incomingArr) {
    var seen = {};
    var out = [];
    function pushItem(v) {
      if (v === null || v === undefined) return;
      var s = String(v).trim();
      if (!s || seen[s]) return;
      seen[s] = true;
      out.push(s);
    }
    if (Array.isArray(existingArr)) {
      for (var i = 0; i < existingArr.length; i++) pushItem(existingArr[i]);
    }
    if (Array.isArray(incomingArr)) {
      for (var j = 0; j < incomingArr.length; j++) pushItem(incomingArr[j]);
    }
    return out;
  }

  function normalizeZonePoints(rawPoints) {
    if (!Array.isArray(rawPoints)) return [];
    var pts = [];
    for (var i = 0; i < rawPoints.length; i++) {
      var p = rawPoints[i];
      if (Array.isArray(p) && p.length >= 2) {
        pts.push({ x: Number(p[0]) || 0, y: Number(p[1]) || 0 });
      } else if (p && typeof p === 'object' && p.x !== undefined && p.y !== undefined) {
        pts.push({ x: Number(p.x) || 0, y: Number(p.y) || 0 });
      }
    }
    return pts;
  }

  function convertLegacyWsMapV1ToBundle(legacy) {
    var mapId = legacy.parentId ? (legacy.id || uid('map')) : 'root';
    var imgId = legacy.imageDataUrl ? ('img_' + mapId) : null;
    var maps = {};
    var sc = legacy.scale || {};
    maps[mapId] = {
      id: mapId,
      parentMapId: legacy.parentId ? 'root' : null,
      parentPinId: null,
      name: legacy.title || legacy.name || '세계 지도',
      imageId: imgId,
      widthKm: Number(sc.width) || 20000,
      heightKm: Number(sc.height) || 15000,
      unit: sc.unit === 'm' ? 'm' : 'km'
    };

    var pins = (legacy.presetPins || legacy.pins || []).map(function (p, idx) {
      return {
        id: p.id || p.portalId || ('pin_' + mapId + '_' + (idx + 1)),
        mapId: mapId,
        type: p.type === 'portal' || p.pinType === 'portal' ? 'portal' : 'landmark',
        targetMapId: p.targetMapId || null,
        x: Number(p.x) || 0.5,
        y: Number(p.y) || 0.5,
        name: p.name || ('거점 ' + (idx + 1)),
        climate: p.climate || '',
        tags: Array.isArray(p.tags) ? p.tags : (p.tag ? [p.tag] : []),
        body: p.body || '',
        portalId: p.portalId || null,
        cropRect: p.cropRect || null
      };
    });

    var zones = [];
    (legacy.tectonicGuides || []).forEach(function (tg, i) {
      zones.push({
        id: tg.id || ('zon_tec_' + (i + 1)),
        mapId: mapId,
        layer: 'tectonic',
        shapeType: 'polyline',
        points: normalizeZonePoints(tg.points),
        name: tg.name || ('단층선 ' + (i + 1)),
        color: tg.color || '#e06c75',
        opacity: 0.25,
        description: tg.type || ''
      });
    });
    (legacy.presetPolygons || []).forEach(function (pg, i) {
      var lyr = pg.layer === 'climate' ? 'climate' : 'territory';
      zones.push({
        id: pg.id || ('zon_poly_' + (i + 1)),
        mapId: mapId,
        layer: lyr,
        shapeType: 'polygon',
        points: normalizeZonePoints(pg.points),
        name: pg.name || ('영역 ' + (i + 1)),
        color: pg.color || (lyr === 'climate' ? '#56b6c2' : '#d4a853'),
        opacity: typeof pg.opacity === 'number' ? pg.opacity : 0.25,
        description: pg.description || ''
      });
    });
    (legacy.routes || []).forEach(function (rt, i) {
      zones.push({
        id: rt.id || ('zon_rt_' + (i + 1)),
        mapId: mapId,
        layer: 'route',
        shapeType: 'polyline',
        points: normalizeZonePoints(rt.points),
        name: rt.name || ('루트 ' + (i + 1)),
        color: rt.color || '#6fa3eb',
        opacity: 0.25,
        description: rt.style || ''
      });
    });

    var assets = {};
    if (imgId && legacy.imageDataUrl) {
      assets[imgId] = legacy.imageDataUrl;
    }
    return {
      format: 'WorldStudioMapBundle',
      version: 1,
      rootMapId: mapId === 'root' ? 'root' : 'root',
      maps: maps,
      pins: pins,
      zones: zones,
      assets: assets
    };
  }

  function importMapBundle(rawBundle, options) {
    var opts = options || {};
    if (!rawBundle || typeof rawBundle !== 'object') {
      toast('유효하지 않은 지도 번들 데이터입니다.', 'error');
      return Promise.resolve(false);
    }

    var bundle = rawBundle.format === 'wsmap-v1'
      ? convertLegacyWsMapV1ToBundle(rawBundle)
      : rawBundle;

    if (!bundle.maps || typeof bundle.maps !== 'object') {
      toast('지도 번들에 maps 객체가 없습니다.', 'error');
      return Promise.resolve(false);
    }

    var d = state.data;
    if (!d.maps || typeof d.maps !== 'object') d.maps = {};
    if (!Array.isArray(d.pins)) d.pins = [];
    if (!Array.isArray(d.zones)) d.zones = [];

    /* rootMapId가 'root'가 아닌 다른 키로 넘어온 경우 'root'로 정규화 리매핑 */
    var rawRootId = bundle.rootMapId || 'root';
    function remapId(mid) {
      if (!mid) return mid;
      return mid === rawRootId ? 'root' : mid;
    }

    /* 1. bundle.assets(Base64 PNG 등) -> WorldStudioAssetDB(assets 스토어) 저장 (멀티 세계관 충돌 방지 스코핑) */
    var incomingAssets = bundle.assets && typeof bundle.assets === 'object' ? bundle.assets : {};
    var assetKeys = Object.keys(incomingAssets);
    var assetIdRemap = {};
    var putPromises = [];
    for (var ai = 0; ai < assetKeys.length; ai++) {
      var ak = assetKeys[ai];
      if (!incomingAssets[ak]) continue;
      var scopedAk = activeWorldId && ak.indexOf(activeWorldId + '__') !== 0
        ? (activeWorldId + '__' + ak)
        : ak;
      assetIdRemap[ak] = scopedAk;
      putPromises.push(AssetVault.put(scopedAk, incomingAssets[ak]));
      if (scopedAk !== ak && registry.worlds.length <= 1) {
        putPromises.push(AssetVault.put(ak, incomingAssets[ak]));
      }
    }

    return Promise.all(putPromises).then(function () {
      /* MapBuilder 원본 설정 메타 보존 (양방향 왕복 내보내기 대비) */
      if (bundle.mapBuilderSource && typeof bundle.mapBuilderSource === 'object') {
        d.mapBuilderSource = Object.assign({}, d.mapBuilderSource || {}, bundle.mapBuilderSource);
      }

      /* 2. bundle.maps 스마트 병합 (Upsert) */
      var mapKeys = Object.keys(bundle.maps);
      var upsertedMapCount = 0;
      for (var m = 0; m < mapKeys.length; m++) {
        var origKey = mapKeys[m];
        var incMap = bundle.maps[origKey];
        if (!incMap || typeof incMap !== 'object') continue;
        var targetKey = remapId(incMap.id || origKey);
        var curMap = d.maps[targetKey];
        var isRoot = targetKey === 'root';
        var mappedImgId = incMap.imageId && assetIdRemap[incMap.imageId]
          ? assetIdRemap[incMap.imageId]
          : incMap.imageId;

        var nextParentMapId = isRoot
          ? null
          : (incMap.parentMapId !== undefined ? remapId(incMap.parentMapId) : (curMap ? curMap.parentMapId : 'root'));
        var nextParentPinId = isRoot
          ? null
          : (incMap.parentPinId !== undefined ? incMap.parentPinId : (curMap ? curMap.parentPinId : null));

        if (curMap) {
          curMap.id = targetKey;
          curMap.parentMapId = nextParentMapId;
          curMap.parentPinId = nextParentPinId;
          if (incMap.name) curMap.name = String(incMap.name);
          if (mappedImgId !== undefined) curMap.imageId = mappedImgId;
          if (Number(incMap.widthKm) > 0) curMap.widthKm = Number(incMap.widthKm);
          if (Number(incMap.heightKm) > 0) curMap.heightKm = Number(incMap.heightKm);
          if (incMap.unit === 'm' || incMap.unit === 'km') curMap.unit = incMap.unit;
          if (!curMap.activeLayers) {
            curMap.activeLayers = { tectonic: true, climate: true, territory: true, route: true };
          }
        } else {
          d.maps[targetKey] = {
            id: targetKey,
            parentMapId: nextParentMapId,
            parentPinId: nextParentPinId,
            name: String(incMap.name || (isRoot ? '세계 지도' : '하위 지도')),
            imageId: mappedImgId || null,
            widthKm: Number(incMap.widthKm) > 0 ? Number(incMap.widthKm) : (isRoot ? 20000 : 5),
            heightKm: Number(incMap.heightKm) > 0 ? Number(incMap.heightKm) : (isRoot ? 15000 : 4),
            unit: incMap.unit === 'm' ? 'm' : 'km',
            gridVisible: Boolean(incMap.gridVisible),
            gridCols: Number(incMap.gridCols) > 1 ? Number(incMap.gridCols) : (isRoot ? 20 : 10),
            gridRows: Number(incMap.gridRows) > 1 ? Number(incMap.gridRows) : (isRoot ? 15 : 8),
            activeLayers: Object.assign(
              { tectonic: true, climate: true, territory: true, route: true },
              incMap.activeLayers || {}
            ),
            travelModes: Array.isArray(incMap.travelModes) && incMap.travelModes.length
              ? incMap.travelModes
              : [
                  { id: 'walk', name: '도보', kmPerDay: 30 },
                  { id: 'horse', name: '기마', kmPerDay: 65 },
                  { id: 'ship', name: isRoot ? '범선' : '선박/수영', kmPerDay: isRoot ? 180 : 120 }
                ]
          };
        }
        upsertedMapCount++;
      }

      /* 3. bundle.pins 스마트 병합 (Upsert — 기존 인물·사건·지역 연결 및 본문 메모 보존) */
      var nowIso = new Date().toISOString();
      var incPins = Array.isArray(bundle.pins) ? bundle.pins : [];
      var upsertedPinCount = 0;

      for (var p = 0; p < incPins.length; p++) {
        var ip = incPins[p];
        if (!ip || typeof ip !== 'object') continue;
        var pinId = ip.id || uid('pin');
        var pinMapId = remapId(ip.mapId || 'root');
        var pinType = ip.type === 'portal' || ip.pinType === 'portal' ? 'portal' : 'landmark';
        var pinTargetMapId = pinType === 'portal' && ip.targetMapId ? remapId(ip.targetMapId) : null;
        var incTags = Array.isArray(ip.tags) ? ip.tags : (ip.tag ? [ip.tag] : []);

        var existingPin = d.pins.find(function (x) {
          if (x.id === pinId) return true;
          if (ip.portalId && x.portalId && x.portalId === ip.portalId && x.mapId === pinMapId) return true;
          return false;
        });

        if (existingPin) {
          existingPin.mapId = pinMapId;
          existingPin.type = pinType;
          if (pinTargetMapId || ip.targetMapId === null) {
            existingPin.targetMapId = pinTargetMapId;
          }
          if (typeof ip.x === 'number' && isFinite(ip.x)) existingPin.x = ip.x;
          if (typeof ip.y === 'number' && isFinite(ip.y)) existingPin.y = ip.y;
          if (ip.name) existingPin.name = String(ip.name);
          if (ip.climate) existingPin.climate = String(ip.climate);
          existingPin.tags = unionStringArrays(existingPin.tags, incTags);
          existingPin.linkedCharacterIds = unionStringArrays(existingPin.linkedCharacterIds, ip.linkedCharacterIds);
          existingPin.linkedEventIds = unionStringArrays(existingPin.linkedEventIds, ip.linkedEventIds);
          existingPin.linkedPinIds = unionStringArrays(existingPin.linkedPinIds, ip.linkedPinIds);
          if ((!existingPin.body || !existingPin.body.trim()) && ip.body) {
            existingPin.body = String(ip.body);
          }
          if (ip.portalId !== undefined) existingPin.portalId = ip.portalId;
          if (ip.cropRect !== undefined) existingPin.cropRect = ip.cropRect;
        } else {
          var newPin = {
            id: pinId,
            mapId: pinMapId,
            type: pinType,
            targetMapId: pinTargetMapId,
            x: typeof ip.x === 'number' && isFinite(ip.x) ? ip.x : 0.5,
            y: typeof ip.y === 'number' && isFinite(ip.y) ? ip.y : 0.5,
            name: String(ip.name || '새 거점'),
            climate: String(ip.climate || ''),
            tags: unionStringArrays([], incTags),
            linkedCharacterIds: unionStringArrays([], ip.linkedCharacterIds),
            linkedEventIds: unionStringArrays([], ip.linkedEventIds),
            linkedPinIds: unionStringArrays([], ip.linkedPinIds),
            body: String(ip.body || ''),
            createdAt: ip.createdAt || nowIso
          };
          if (ip.portalId !== undefined) newPin.portalId = ip.portalId;
          if (ip.cropRect !== undefined) newPin.cropRect = ip.cropRect;
          d.pins.push(newPin);
        }
        upsertedPinCount++;
      }

      /* 4. bundle.zones (4대 레이어: tectonic, climate, territory, route) 스마트 병합 (Upsert) */
      var validLayerMap = {
        tectonic: 'tectonic',
        climate: 'climate',
        territory: 'territory',
        faction: 'territory',
        route: 'route'
      };
      var incZones = Array.isArray(bundle.zones) ? bundle.zones : [];
      var upsertedZoneCount = 0;

      for (var z = 0; z < incZones.length; z++) {
        var iz = incZones[z];
        if (!iz || typeof iz !== 'object') continue;
        var normPts = normalizeZonePoints(iz.points);
        if (normPts.length < 2) continue;

        var zoneId = iz.id || uid('zon');
        var zoneMapId = remapId(iz.mapId || 'root');
        var zoneLayer = validLayerMap[iz.layer] || 'territory';
        var zoneShape = iz.shapeType === 'polyline' ? 'polyline' : (normPts.length < 3 ? 'polyline' : 'polygon');

        var existingZone = d.zones.find(function (x) { return x.id === zoneId; });
        if (existingZone) {
          existingZone.mapId = zoneMapId;
          existingZone.layer = zoneLayer;
          existingZone.shapeType = zoneShape;
          existingZone.points = normPts;
          if (iz.name) existingZone.name = String(iz.name);
          if (iz.color) existingZone.color = String(iz.color);
          if (typeof iz.opacity === 'number' && isFinite(iz.opacity)) {
            existingZone.opacity = iz.opacity;
          }
          if ((!existingZone.description || !existingZone.description.trim()) && iz.description) {
            existingZone.description = String(iz.description);
          }
        } else {
          d.zones.push({
            id: zoneId,
            mapId: zoneMapId,
            layer: zoneLayer,
            shapeType: zoneShape,
            points: normPts,
            name: String(iz.name || '새 영역'),
            color: String(iz.color || '#d4a853'),
            opacity: typeof iz.opacity === 'number' && isFinite(iz.opacity) ? iz.opacity : 0.25,
            description: String(iz.description || '')
          });
        }

        if (d.maps[zoneMapId] && d.maps[zoneMapId].activeLayers) {
          if (d.maps[zoneMapId].activeLayers[zoneLayer] === undefined) {
            d.maps[zoneMapId].activeLayers[zoneLayer] = true;
          }
        }
        upsertedZoneCount++;
      }

      syncActiveEraSnapshot();
      persistNow();

      if (opts.switchToMap) {
        switchTab('map', true);
      }

      if (modules.map && typeof modules.map.onBundleImported === 'function') {
        modules.map.onBundleImported('root');
      } else if (modules.map && typeof modules.map.render === 'function') {
        modules.map.render();
      }

      emit('map:bundle-imported', {
        maps: upsertedMapCount,
        pins: upsertedPinCount,
        zones: upsertedZoneCount
      });

      if (!opts.silent) {
        toast(
          'MapBuilder 지도 번들 반영 완료 (지도 ' +
            upsertedMapCount +
            '개 · 핀 ' +
            upsertedPinCount +
            '개 · 레이어 ' +
            upsertedZoneCount +
            '개)',
          'success'
        );
      }

      return true;
    });
  }

  function importMapBundleFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function (e) {
      try {
        var parsed = JSON.parse(String(e.target.result || ''));
        importMapBundle(parsed, { switchToMap: true }).then(function (ok) {
          if (ok) closeModal();
        });
      } catch (err) {
        toast('번들 JSON 파싱 실패: ' + err.message, 'error');
      }
    };
    reader.onerror = function () {
      toast('번들 파일을 읽는 중 오류가 발생했습니다.', 'error');
    };
    reader.readAsText(file, 'utf-8');
  }

  function promptImportMapBundleFile() {
    var wsInput = document.getElementById('hidden-wsmap-file-input');
    if (wsInput) {
      wsInput.value = '';
      wsInput.click();
    }
  }

  function exportMapBundle() {
    persistNow();
    var d = state.data;
    var mapImageIds = {};
    var mapKeys = Object.keys(d.maps || {});
    for (var i = 0; i < mapKeys.length; i++) {
      var mObj = d.maps[mapKeys[i]];
      if (mObj && mObj.imageId) mapImageIds[mObj.imageId] = true;
    }

    return AssetVault.getAll().then(function (allAssets) {
      var bundleAssets = {};
      Object.keys(mapImageIds).forEach(function (imgId) {
        if (allAssets && allAssets[imgId]) {
          bundleAssets[imgId] = allAssets[imgId];
        }
      });

      var bundle = {
        format: 'WorldStudioMapBundle',
        version: 1,
        exportedAt: new Date().toISOString(),
        rootMapId: 'root',
        maps: deepCloneData(d.maps || {}),
        pins: deepCloneData(d.pins || []),
        zones: deepCloneData(d.zones || []),
        assets: bundleAssets
      };
      if (d.mapBuilderSource) {
        bundle.mapBuilderSource = deepCloneData(d.mapBuilderSource);
      }

      var rootName = (d.maps && d.maps.root && d.maps.root.name) || state.meta.projectTitle || 'WorldStudio_Map';
      var blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json;charset=utf-8' });
      triggerBlobDownload(blob, safeFileName(rootName) + '.wsmap.json');
      toast('WorldStudioMapBundle (.wsmap.json) 파일을 내보냈습니다.', 'success');
    });
  }

  function closeMapBuilderOverlay() {
    var overlay = document.getElementById('mapbuilder-studio-overlay');
    if (overlay) overlay.hidden = true;
  }

  function openMapBuilderWindow(customUrl, forcePopup) {
    var url = customUrl || '../mapbuilder/index.html';
    var overlay = document.getElementById('mapbuilder-studio-overlay');
    var iframe = document.getElementById('mapbuilder-studio-iframe');
    var targetLbl = document.getElementById('mapbuilder-overlay-target-label');

    /* 기본값: PC · 안드로이드 APK · 아이패드 앱 모두 단일 앱 내부 오버레이로 실행 */
    if (!forcePopup && overlay && iframe) {
      if (targetLbl) {
        targetLbl.textContent = activeWorldId && screenMode === 'studio'
          ? ('연동 대상 세계관: ' + (state.meta.projectTitle || '현재 세계관'))
          : '내장 MapBuilder 지도 제작실 (전송 시 새 세계관 자동 연결)';
      }
      if (!iframe.getAttribute('src')) {
        iframe.setAttribute('src', url);
      }
      overlay.hidden = false;
      return iframe.contentWindow || null;
    }

    try {
      var win = global.open(url, 'MapBuilderWindow');
      if (!win) {
        toast('팝업이 차단되었습니다. 브라우저 팝업 허용 후 다시 시도해 주세요.', 'error');
      }
      return win;
    } catch (err) {
      toast('MapBuilder 창을 열 수 없습니다: ' + err.message, 'error');
      return null;
    }
  }

  function ensureActiveWorldForMapBundle(bundle) {
    if (activeWorldId && screenMode === 'studio') {
      return Promise.resolve(activeWorldId);
    }
    if (activeWorldId) {
      setScreenMode('studio');
      return Promise.resolve(activeWorldId);
    }
    if (registry.worlds.length > 0 && !hasAnyMeaningfulContent(state)) {
      return openWorldById(registry.worlds[0].id);
    }
    var rootObj = bundle && bundle.maps && bundle.maps[bundle.rootMapId || 'root'];
    var inferredTitle = (rootObj && rootObj.name && rootObj.name !== '세계 지도')
      ? rootObj.name
      : (state.meta.projectTitle || '새 판타지 세계관');
    var newId = uid('wld');
    state.meta.worldId = newId;
    state.meta.projectTitle = inferredTitle;
    activeWorldId = newId;
    saveWorldStateById(newId, state, false);
    setScreenMode('studio');
    return Promise.resolve(newId);
  }

  var mapBridgeChannel = null;
  var _importingBundleSig = null;
  var _lastAckedBundleSig = null;
  var _lastAckedBundleAt = 0;

  function computeBundleSignature(bundle) {
    if (!bundle || typeof bundle !== 'object') return '';
    return [
      bundle.exportedAt || '',
      bundle.rootMapId || 'root',
      Object.keys(bundle.maps || {}).length,
      (bundle.pins || []).length,
      (bundle.zones || []).length
    ].join('::');
  }

  function sendMapBridgeAck(sourceWin, rootMapId) {
    var ackPayload = {
      type: 'WORLDSTUDIO_IMPORT_ACK',
      rootMapId: rootMapId || 'root'
    };
    if (sourceWin && typeof sourceWin.postMessage === 'function') {
      try {
        sourceWin.postMessage(ackPayload, '*');
      } catch (_e) {}
    }
    if (global.opener && !global.opener.closed && global.opener !== sourceWin) {
      try {
        global.opener.postMessage(ackPayload, '*');
      } catch (_e2) {}
    }
    if (mapBridgeChannel) {
      try {
        mapBridgeChannel.postMessage(ackPayload);
      } catch (_e3) {}
    }
  }

  function handleIncomingMapBridgePayload(msg, sourceWin) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type !== 'WORLDSTUDIO_IMPORT_MAP_BUNDLE' || !msg.payload) return;

    var bundle = msg.payload;
    var rootId = bundle.rootMapId || 'root';
    var sig = computeBundleSignature(bundle);
    var now = Date.now();

    /* MapBuilder 재전송 타이머(300/900/1800/3200ms) 중복 반영 방지 + 즉시 ACK 응답 */
    if (sig && (sig === _importingBundleSig || (sig === _lastAckedBundleSig && now - _lastAckedBundleAt < 8000))) {
      sendMapBridgeAck(sourceWin, rootId);
      return;
    }

    _importingBundleSig = sig;
    ensureActiveWorldForMapBundle(bundle)
      .then(function () {
        return importMapBundle(bundle, { switchToMap: true });
      })
      .then(function (ok) {
        _importingBundleSig = null;
        if (ok) {
          _lastAckedBundleSig = sig;
          _lastAckedBundleAt = Date.now();
          closeModal();
          closeMapBuilderOverlay();
          sendMapBridgeAck(sourceWin, rootId);
        }
      })
      .catch(function (err) {
        console.error('[WorldCore] MapBundle import error:', err);
        _importingBundleSig = null;
      });
  }

  function initMapBuilderBridge() {
    global.addEventListener('message', function (ev) {
      handleIncomingMapBridgePayload(ev && ev.data, ev && ev.source);
    });

    try {
      if (typeof BroadcastChannel !== 'undefined') {
        mapBridgeChannel = new BroadcastChannel('worldstudio_map_bridge');
        mapBridgeChannel.onmessage = function (ev) {
          handleIncomingMapBridgePayload(ev && ev.data, null);
        };
      }
    } catch (_err) {
      mapBridgeChannel = null;
    }
  }

  function announceWorldStudioReady() {
    var readyMsg = { type: 'WORLDSTUDIO_READY' };
    if (global.opener && !global.opener.closed) {
      try {
        global.opener.postMessage(readyMsg, '*');
      } catch (_e) {}
    }
    if (mapBridgeChannel) {
      try {
        mapBridgeChannel.postMessage(readyMsg);
      } catch (_e2) {}
    }
  }

  /* ------------------------------------------------------------------------
     10-H. 만든 세계관 목록 허브(World Hub) & 같은 Wi-Fi 실시간 자동 동기화 엔진
     ------------------------------------------------------------------------ */
  var lanSyncState = {
    status: 'offline', // 'connected' | 'syncing' | 'auth_error' | 'offline' | 'unconfigured'
    isLocalPcHub: false,
    lanUrls: [],
    localPin: '',
    inFlight: false,
    pushTimer: null,
    pollTimer: null
  };

  function setScreenMode(mode) {
    screenMode = mode === 'studio' ? 'studio' : 'hub';
    if (document.body) {
      document.body.setAttribute('data-app-screen', screenMode);
    }
    if (screenMode === 'hub') {
      /* 음악 오디오 재생 중이면 일시정지 */
      if (document.querySelectorAll) {
        var audios = document.querySelectorAll('audio');
        for (var i = 0; i < audios.length; i++) {
          try { audios[i].pause(); } catch (_e) {}
        }
      }
      renderWorldHub();
    }
  }

  function openWorldById(worldId) {
    if (!worldId) return Promise.resolve(false);
    if (activeWorldId && activeWorldId !== worldId && saveTimer) {
      persistNow();
    }
    return readWorldStateSyncOrAsync(worldId).then(function (loaded) {
      activeWorldId = worldId;
      state = loaded;
      ensureBaselineEra();
      applyAppearanceToDOM();
      updateHeaderAndCounts();
      updateSaveStatusUI('saved');
      setScreenMode('studio');
      rerenderAllModules();
      if (modules.map && typeof modules.map.onBundleImported === 'function') {
        modules.map.onBundleImported('root');
      }
      switchTab(state.meta.activeTab || 'map', true);
      emit('world:opened', { worldId: worldId });
      return true;
    });
  }

  function returnToWorldHub() {
    if (activeWorldId) {
      syncActiveEraSnapshot();
      persistNow();
    }
    hideTooltip();
    closeModal();
    setScreenMode('hub');
  }

  function openCreateOrEditWorldModal(editMeta) {
    var isEdit = Boolean(editMeta && editMeta.id);
    var chosenColor = isEdit ? (editMeta.coverColor || '#b87d2b') : '#b87d2b';

    openModal({
      title: isEdit ? '세계관 카드 정보 수정' : '새 세계관 만들기',
      subtitle: isEdit
        ? '세계관 목록에 표시되는 제목, 소개 문구, 표지 포인트 색상을 수정합니다.'
        : '새로운 세계관의 이름과 간단한 소개를 입력하면 즉시 독립된 세계관 공간이 열립니다.',
      bodyHtml:
        '<form id="form-hub-world" class="form-stack">' +
        '  <div class="form-group">' +
        '    <label class="form-label" for="hub-world-title-in">세계관 이름</label>' +
        '    <input type="text" id="hub-world-title-in" class="form-input" maxlength="60" value="' +
        escapeHtml(isEdit ? editMeta.title : '') +
        '" placeholder="예: 아르카디아 연대기, 잿빛 제국기..." required />' +
        '  </div>' +
        '  <div class="form-group">' +
        '    <label class="form-label" for="hub-world-sub-in">한 줄 소개 / 장르 메모 (선택)</label>' +
        '    <input type="text" id="hub-world-sub-in" class="form-input" maxlength="100" value="' +
        escapeHtml(isEdit ? (editMeta.subtitle || '') : '') +
        '" placeholder="예: 다크 판타지 · 제3기 대륙사 설정집" />' +
        '  </div>' +
        '  <div class="form-group">' +
        '    <label class="form-label">세계관 카드 포인트 색상</label>' +
        '    <div id="hub-world-color-slot"></div>' +
        '  </div>' +
        '</form>',
      footerHtml:
        '<button type="button" class="btn btn-ghost" data-modal-cancel>취소</button>' +
        '<button type="submit" form="form-hub-world" class="btn btn-primary">' +
        (isEdit ? '정보 저장' : '세계관 생성 및 열기') +
        '</button>',
      onMount: function (dlg) {
        var titleIn = dlg.querySelector('#hub-world-title-in');
        var subIn = dlg.querySelector('#hub-world-sub-in');
        mountColorPicker(dlg.querySelector('#hub-world-color-slot'), {
          value: chosenColor,
          onChange: function (hex) {
            chosenColor = hex;
          }
        });
        dlg.querySelector('[data-modal-cancel]').addEventListener('click', closeModal);
        if (titleIn) {
          titleIn.focus();
          if (isEdit) titleIn.select();
        }
        dlg.querySelector('#form-hub-world').addEventListener('submit', function (ev) {
          ev.preventDefault();
          var tVal = (titleIn.value || '').trim();
          if (!tVal) return;
          var sVal = (subIn.value || '').trim();

          if (isEdit) {
            readWorldStateSyncOrAsync(editMeta.id).then(function (wState) {
              wState.meta.projectTitle = tVal;
              wState.meta.projectSubtitle = sVal;
              wState.meta.coverColor = chosenColor;
              wState.meta.updatedAt = new Date().toISOString();
              saveWorldStateById(editMeta.id, wState, false);
              if (activeWorldId === editMeta.id) {
                state.meta.projectTitle = tVal;
                state.meta.projectSubtitle = sVal;
                state.meta.coverColor = chosenColor;
                updateHeaderAndCounts();
              }
              closeModal();
              renderWorldHub();
              toast('세계관 정보가 수정되었습니다.', 'success');
            });
          } else {
            var newId = uid('wld');
            var fresh = createDefaultState();
            fresh.meta.worldId = newId;
            fresh.meta.projectTitle = tVal;
            fresh.meta.projectSubtitle = sVal;
            fresh.meta.coverColor = chosenColor;
            if (registry.globalAppearance) {
              fresh.meta.appearance = JSON.parse(JSON.stringify(registry.globalAppearance));
            }
            saveWorldStateById(newId, fresh, false);
            closeModal();
            openWorldById(newId);
            toast('"' + tVal + '" 세계관이 생성되었습니다.', 'success');
          }
        });
      }
    });
  }

  function duplicateWorldById(sourceWorldId) {
    readWorldStateSyncOrAsync(sourceWorldId).then(function (srcState) {
      var copyId = uid('wld');
      var copyState = normalizeState(JSON.parse(JSON.stringify(srcState)));
      var now = new Date().toISOString();
      copyState.meta.worldId = copyId;
      copyState.meta.projectTitle = (srcState.meta.projectTitle || '세계관') + ' (복제본)';
      copyState.meta.createdAt = now;
      copyState.meta.updatedAt = now;
      saveWorldStateById(copyId, copyState, false);
      renderWorldHub();
      toast('"' + copyState.meta.projectTitle + '" 세계관이 복제되었습니다.', 'success');
    });
  }

  function deleteWorldById(targetWorldId) {
    var meta = registry.worlds.find(function (w) { return w.id === targetWorldId; });
    if (!meta) return;
    if (!global.confirm('"' + meta.title + '" 세계관을 삭제하시겠습니까?\n(삭제 전 필요 시 .wstudio 파일로 내보내 보관할 수 있습니다.)')) {
      return;
    }

    var nowIso = new Date().toISOString();
    registry.worlds = registry.worlds.filter(function (w) { return w.id !== targetWorldId; });
    if (!registry.deletedWorldTombstones) registry.deletedWorldTombstones = {};
    registry.deletedWorldTombstones[targetWorldId] = nowIso;
    persistRegistry();

    try {
      global.localStorage.removeItem(WORLD_KEY_PREFIX + targetWorldId);
    } catch (_e) {}
    AssetVault.remove('__world_state__' + targetWorldId);

    if (activeWorldId === targetWorldId) {
      activeWorldId = null;
      state = createDefaultState();
    }

    renderWorldHub();
    deleteWorldOnLanHub(targetWorldId, nowIso);
    toast('"' + meta.title + '" 세계관이 삭제되었습니다.');
  }

  function formatDateHuman(isoStr) {
    if (!isoStr) return '';
    try {
      var d = new Date(isoStr);
      return (
        d.getFullYear() + '.' +
        String(d.getMonth() + 1).padStart(2, '0') + '.' +
        String(d.getDate()).padStart(2, '0') + ' ' +
        String(d.getHours()).padStart(2, '0') + ':' +
        String(d.getMinutes()).padStart(2, '0')
      );
    } catch (_e) {
      return '';
    }
  }

  function renderWorldHub() {
    var slot = document.getElementById('world-hub-list-slot');
    if (!slot) return;

    var worlds = registry.worlds || [];
    if (worlds.length === 0) {
      slot.innerHTML =
        '<div class="world-hub-empty-card">' +
        '  <div class="world-hub-empty-emblem">' + ICONS.compass + '</div>' +
        '  <h2 class="world-hub-empty-title">아직 만든 세계관이 없습니다</h2>' +
        '  <p class="world-hub-empty-desc">' +
        '    아래 <strong>[새 세계관 만들기]</strong> 버튼을 눌러 나만의 첫 세계관을 시작해 보세요.<br />' +
        '    외부에서 가져온 <code>.wstudio</code> 파일을 불러오거나, 같은 와이파이의 PC·아이패드·스마트폰과 자동 동기화할 수도 있습니다.' +
        '  </p>' +
        '  <div class="world-hub-empty-actions">' +
        '    <button type="button" class="btn btn-primary" id="btn-empty-hub-create" style="padding:11px 22px;font-size:14px;">' +
        '      <span data-icon="plus"></span><span>첫 세계관 새로 만들기</span>' +
        '    </button>' +
        '    <button type="button" class="btn" id="btn-empty-hub-import">' +
        '      <span data-icon="upload"></span><span>.wstudio 파일 불러오기</span>' +
        '    </button>' +
        '    <button type="button" class="btn btn-ghost" id="btn-empty-hub-wifi">' +
        '      <span data-icon="wifi"></span><span>같은 Wi-Fi 기기 연결</span>' +
        '    </button>' +
        '  </div>' +
        '</div>';

      hydrateIcons(slot);
      slot.querySelector('#btn-empty-hub-create').addEventListener('click', function () {
        openCreateOrEditWorldModal(null);
      });
      slot.querySelector('#btn-empty-hub-import').addEventListener('click', function () {
        var fi = document.getElementById('hidden-json-file-input');
        if (fi) { fi.value = ''; fi.click(); }
      });
      slot.querySelector('#btn-empty-hub-wifi').addEventListener('click', function () {
        openLanSyncModal();
      });
      return;
    }

    var cardsHtml = worlds
      .map(function (w) {
        var c = w.counts || {};
        var statText =
          '거점 ' + (c.pins || 0) +
          ' · 인물 ' + (c.characters || 0) +
          ' · 단체 ' + (c.factions || 0) +
          ' · 사전 ' + (c.codex || 0) +
          ' · 연표 ' + (c.timeline || 0) +
          ' · 복선 ' + (c.foreshadow || 0) +
          ' · 음악 ' + (c.music || 0);

        return (
          '<article class="world-hub-card" data-drag-id="' + escapeHtml(w.id) + '" data-drag-label="' + escapeHtml(w.title) + '" style="--world-accent:' + escapeHtml(w.coverColor || '#b87d2b') + ';">' +
          '  <div class="world-hub-card-top">' +
          '    <span class="drag-grip-handle" data-drag-handle title="드래그하여 세계관 카드 순서 변경">' + ICONS.grip + '</span>' +
          '    <div class="world-hub-card-headings" data-hub-open="' + escapeHtml(w.id) + '">' +
          '      <h3 class="world-hub-card-title">' + escapeHtml(w.title) + '</h3>' +
          (w.subtitle
            ? '<div class="world-hub-card-sub">' + escapeHtml(w.subtitle) + '</div>'
            : '<div class="world-hub-card-sub is-muted">소개 메모 없음</div>') +
          '    </div>' +
          '    <span class="world-hub-card-date">' + escapeHtml(formatDateHuman(w.updatedAt)) + '</span>' +
          '  </div>' +
          '  <div class="world-hub-card-stats" data-hub-open="' + escapeHtml(w.id) + '">' + escapeHtml(statText) + '</div>' +
          '  <div class="world-hub-card-footer">' +
          '    <button type="button" class="btn btn-primary btn-sm" data-hub-open="' + escapeHtml(w.id) + '">세계관 열기</button>' +
          '    <div class="world-hub-card-subactions">' +
          '      <button type="button" class="btn btn-sm" data-hub-export="' + escapeHtml(w.id) + '" title="외부 이동용 .wstudio 파일 저장">.wstudio 저장</button>' +
          '      <button type="button" class="btn btn-ghost btn-sm" data-hub-share="' + escapeHtml(w.id) + '" title="기기 공유 시트(카톡·AirDrop·파일)">공유</button>' +
          '      <button type="button" class="btn btn-ghost btn-sm" data-hub-dup="' + escapeHtml(w.id) + '">복제</button>' +
          '      <button type="button" class="btn btn-ghost btn-sm" data-hub-edit="' + escapeHtml(w.id) + '">수정</button>' +
          '      <button type="button" class="btn btn-danger btn-sm" data-hub-del="' + escapeHtml(w.id) + '">삭제</button>' +
          '    </div>' +
          '  </div>' +
          '</article>'
        );
      })
      .join('');

    slot.innerHTML =
      '<div class="world-hub-section-head">' +
      '  <span>보관된 세계관 <strong>' + worlds.length + '</strong>개</span>' +
      '  <span class="form-hint">카드를 클릭하면 해당 세계관이 열리며, 좌측 핸들로 순서를 바꿀 수 있습니다.</span>' +
      '</div>' +
      '<div class="world-hub-grid" id="world-hub-cards-grid">' + cardsHtml + '</div>';

    var gridEl = slot.querySelector('#world-hub-cards-grid');
    var openEls = gridEl.querySelectorAll('[data-hub-open]');
    for (var i = 0; i < openEls.length; i++) {
      openEls[i].addEventListener('click', function (ev) {
        var wid = ev.currentTarget.getAttribute('data-hub-open');
        openWorldById(wid);
      });
    }

    var expEls = gridEl.querySelectorAll('[data-hub-export]');
    for (var ex = 0; ex < expEls.length; ex++) {
      expEls[ex].addEventListener('click', function (ev) {
        ev.stopPropagation();
        exportWorldPackage(ev.currentTarget.getAttribute('data-hub-export'), { includeAudio: true, preferShare: false });
      });
    }

    var shrEls = gridEl.querySelectorAll('[data-hub-share]');
    for (var sh = 0; sh < shrEls.length; sh++) {
      shrEls[sh].addEventListener('click', function (ev) {
        ev.stopPropagation();
        exportWorldPackage(ev.currentTarget.getAttribute('data-hub-share'), { includeAudio: true, preferShare: true });
      });
    }

    var dupEls = gridEl.querySelectorAll('[data-hub-dup]');
    for (var dp = 0; dp < dupEls.length; dp++) {
      dupEls[dp].addEventListener('click', function (ev) {
        ev.stopPropagation();
        duplicateWorldById(ev.currentTarget.getAttribute('data-hub-dup'));
      });
    }

    var edtEls = gridEl.querySelectorAll('[data-hub-edit]');
    for (var ed = 0; ed < edtEls.length; ed++) {
      edtEls[ed].addEventListener('click', function (ev) {
        ev.stopPropagation();
        var wid = ev.currentTarget.getAttribute('data-hub-edit');
        var found = registry.worlds.find(function (x) { return x.id === wid; });
        if (found) openCreateOrEditWorldModal(found);
      });
    }

    var delEls = gridEl.querySelectorAll('[data-hub-del]');
    for (var dl = 0; dl < delEls.length; dl++) {
      delEls[dl].addEventListener('click', function (ev) {
        ev.stopPropagation();
        deleteWorldById(ev.currentTarget.getAttribute('data-hub-del'));
      });
    }

    enableDragReorder(gridEl, {
      layout: 'grid',
      onReorder: function (plan) {
        if (reorderArrayById(registry.worlds, 'id', plan.draggedId, plan.targetId, plan.insertAfter, false)) {
          persistRegistry();
          renderWorldHub();
        }
      }
    });
  }

  /* ---- 같은 Wi-Fi 실시간 자동 동기화 클라이언트 ---- */
  function normalizeHubUrl(raw) {
    var s = String(raw || '').trim();
    if (!s) return '';
    if (s.indexOf('http://') !== 0 && s.indexOf('https://') !== 0) {
      s = 'http://' + s;
    }
    try {
      var u = new URL(s);
      if (!u.port && u.protocol === 'http:' && /^\d+\.\d+\.\d+\.\d+$/.test(u.hostname)) {
        u.port = '8780';
      }
      return u.origin;
    } catch (_e) {
      return s.replace(/\/+$/, '');
    }
  }

  function fetchWithTimeout(url, opts, timeoutMs) {
    if (typeof fetch !== 'function') return Promise.reject(new Error('fetch unsupported'));
    var ms = timeoutMs || 2000;
    if (typeof AbortController !== 'undefined') {
      var ctrl = new AbortController();
      var timer = setTimeout(function () {
        try { ctrl.abort(); } catch (_e) {}
      }, ms);
      var mergedOpts = Object.assign({}, opts || {}, { signal: ctrl.signal });
      return fetch(url, mergedOpts).finally(function () {
        clearTimeout(timer);
      });
    }
    return fetch(url, opts || {});
  }

  function updateLanSyncIndicatorUI() {
    var ids = [
      { dot: 'hub-lan-dot', lbl: 'hub-lan-label', full: true },
      { dot: 'header-lan-dot', lbl: 'header-lan-label', full: false }
    ];
    var st = lanSyncState.status;
    for (var i = 0; i < ids.length; i++) {
      var dEl = document.getElementById(ids[i].dot);
      var lEl = document.getElementById(ids[i].lbl);
      if (dEl) {
        dEl.className = 'lan-status-dot is-' + st;
      }
      if (lEl) {
        if (st === 'connected') {
          lEl.textContent = ids[i].full ? 'Wi-Fi 자동 동기화됨' : '동기화됨';
        } else if (st === 'syncing') {
          lEl.textContent = ids[i].full ? 'Wi-Fi 동기화 중...' : '동기화 중';
        } else if (st === 'auth_error') {
          lEl.textContent = 'PIN 확인 필요';
        } else {
          lEl.textContent = ids[i].full ? 'Wi-Fi 동기화' : '로컬 모드';
        }
      }
    }
  }

  function scheduleLanSyncPush() {
    if (!registry.lanSync || !registry.lanSync.enabled || !registry.lanSync.hubUrl) return;
    if (lanSyncState.pushTimer) clearTimeout(lanSyncState.pushTimer);
    lanSyncState.pushTimer = setTimeout(function () {
      lanSyncState.pushTimer = null;
      syncWithLanHubNow({ silent: true });
    }, 650);
  }

  function deleteWorldOnLanHub(worldId, deletedAtIso) {
    if (!registry.lanSync || !registry.lanSync.hubUrl) return;
    var hdrs = { 'X-Deleted-At': deletedAtIso || new Date().toISOString() };
    if (registry.lanSync.pin) hdrs['X-WS-Pin'] = registry.lanSync.pin;
    fetchWithTimeout(
      registry.lanSync.hubUrl + '/api/ws/worlds/' + encodeURIComponent(worldId),
      {
        method: 'DELETE',
        headers: hdrs
      },
      2500
    ).catch(function () {});
  }

  function syncWithLanHubNow(options) {
    var opts = options || {};
    var cfg = registry.lanSync;
    if (!cfg || !cfg.enabled || !cfg.hubUrl) {
      lanSyncState.status = 'unconfigured';
      updateLanSyncIndicatorUI();
      return Promise.resolve(false);
    }
    if (lanSyncState.inFlight) return Promise.resolve(false);

    lanSyncState.inFlight = true;
    var baseUrl = normalizeHubUrl(cfg.hubUrl);
    var headers = {};
    if (cfg.pin) headers['X-WS-Pin'] = String(cfg.pin).trim();

    return fetchWithTimeout(baseUrl + '/api/ws/manifest', { method: 'GET', headers: headers }, 1800)
      .then(function (res) {
        if (res.status === 401 || res.status === 403) {
          lanSyncState.status = 'auth_error';
          updateLanSyncIndicatorUI();
          if (!opts.silent) toast('보안 PIN 번호가 일치하지 않습니다. PC 런처의 6자리 PIN을 확인해 주세요.', 'error');
          return null;
        }
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (manifest) {
        if (!manifest || !manifest.ok) return false;

        lanSyncState.status = 'syncing';
        updateLanSyncIndicatorUI();

        var remoteWorlds = manifest.worlds || {};
        var remoteDeleted = manifest.deletedWorlds || {};
        var remoteAssetSet = {};
        (manifest.assetIds || []).forEach(function (aid) { remoteAssetSet[aid] = true; });

        if (!cfg.revisions) cfg.revisions = {};
        var anyHubListChanged = false;

        /* 1) 원격에서 삭제된 세계관 반영 */
        Object.keys(remoteDeleted).forEach(function (delWid) {
          var rDelAt = remoteDeleted[delWid];
          var locEntry = registry.worlds.find(function (w) { return w.id === delWid; });
          if (locEntry && String(rDelAt) >= String(locEntry.updatedAt || '')) {
            registry.worlds = registry.worlds.filter(function (w) { return w.id !== delWid; });
            registry.deletedWorldTombstones[delWid] = rDelAt;
            try { global.localStorage.removeItem(WORLD_KEY_PREFIX + delWid); } catch (_e) {}
            if (activeWorldId === delWid) {
              activeWorldId = null;
              setScreenMode('hub');
            }
            anyHubListChanged = true;
          }
        });

        /* 2) 로컬에서 삭제된 세계관을 허브에도 전파 */
        var localTombs = registry.deletedWorldTombstones || {};
        var tombPromises = Object.keys(localTombs).map(function (twid) {
          if (remoteWorlds[twid] && String(localTombs[twid]) > String(remoteWorlds[twid].updatedAt || '')) {
            return fetchWithTimeout(
              baseUrl + '/api/ws/worlds/' + encodeURIComponent(twid),
              { method: 'DELETE', headers: Object.assign({ 'X-Deleted-At': localTombs[twid] }, headers) },
              2500
            ).catch(function () {});
          }
          return Promise.resolve();
        });

        return Promise.all(tombPromises).then(function () {
          /* 3) 모든 세계관 ID 합집합 순회하며 양방향 스마트 병합 */
          var allWorldIds = unionStringArrays(
            registry.worlds.map(function (w) { return w.id; }),
            Object.keys(remoteWorlds)
          );

          var chain = Promise.resolve();
          allWorldIds.forEach(function (wid) {
            chain = chain.then(function () {
              var rMeta = remoteWorlds[wid];
              var lMeta = registry.worlds.find(function (w) { return w.id === wid; });
              var lastKnownRev = cfg.revisions[wid] || 0;

              if (rMeta && !lMeta) {
                /* 로컬에 삭제 이력이 더 최신이면 건너뜀 */
                if (localTombs[wid] && String(localTombs[wid]) >= String(rMeta.updatedAt || '')) {
                  return;
                }
                /* 원격에만 있는 신규 세계관 다운로드 */
                return fetchWithTimeout(baseUrl + '/api/ws/worlds/' + encodeURIComponent(wid), { method: 'GET', headers: headers }, 5000)
                  .then(function (r) { return r.ok ? r.json() : null; })
                  .then(function (rWorldPkg) {
                    if (!rWorldPkg || !rWorldPkg.state) return;
                    var normW = normalizeState(rWorldPkg.state);
                    normW.meta.worldId = wid;
                    saveWorldStateById(wid, normW, true);
                    cfg.revisions[wid] = rMeta.revision || 1;
                    anyHubListChanged = true;
                    return pullMissingWorldAssets(baseUrl, headers, normW);
                  });
              }

              if (lMeta && !rMeta) {
                /* 로컬에만 있는 신규 세계관 허브에 업로드 */
                return readWorldStateSyncOrAsync(wid).then(function (lState) {
                  return pushMissingWorldAssets(baseUrl, headers, lState, remoteAssetSet).then(function () {
                    return uploadWorldToHub(baseUrl, headers, wid, lState).then(function (upRes) {
                      if (upRes && upRes.revision) cfg.revisions[wid] = upRes.revision;
                    });
                  });
                });
              }

              if (lMeta && rMeta) {
                var remoteChanged = (rMeta.revision || 0) > lastKnownRev;
                var localChanged = String(lMeta.updatedAt || '') > String(rMeta.updatedAt || '');
                if (!remoteChanged && !localChanged) return;

                if (remoteChanged) {
                  return Promise.all([
                    readWorldStateSyncOrAsync(wid),
                    fetchWithTimeout(baseUrl + '/api/ws/worlds/' + encodeURIComponent(wid), { method: 'GET', headers: headers }, 5000)
                      .then(function (r) { return r.ok ? r.json() : null; })
                  ]).then(function (resPair) {
                    var curLocal = wid === activeWorldId ? state : resPair[0];
                    var rPkg = resPair[1];
                    if (!rPkg || !rPkg.state) return;

                    var merged = localChanged
                      ? mergeWorldStates(curLocal, rPkg.state)
                      : normalizeState(rPkg.state);
                    merged.meta.worldId = wid;
                    saveWorldStateById(wid, merged, true);
                    cfg.revisions[wid] = rMeta.revision || 1;
                    anyHubListChanged = true;

                    if (screenMode === 'studio' && activeWorldId === wid) {
                      var modalOpen = document.getElementById('global-modal-backdrop') && !document.getElementById('global-modal-backdrop').hidden;
                      state = merged;
                      updateHeaderAndCounts();
                      if (!modalOpen) {
                        rerenderAllModules();
                        if (modules.map && typeof modules.map.onBundleImported === 'function') {
                          modules.map.onBundleImported('root');
                        }
                      }
                    }

                    return pullMissingWorldAssets(baseUrl, headers, merged).then(function () {
                      if (localChanged) {
                        return pushMissingWorldAssets(baseUrl, headers, merged, remoteAssetSet).then(function () {
                          return uploadWorldToHub(baseUrl, headers, wid, merged).then(function (upRes) {
                            if (upRes && upRes.revision) cfg.revisions[wid] = upRes.revision;
                          });
                        });
                      }
                    });
                  });
                }

                /* 로컬만 변경된 경우 허브로 푸시 */
                return readWorldStateSyncOrAsync(wid).then(function (curL) {
                  var toSend = wid === activeWorldId ? state : curL;
                  return pushMissingWorldAssets(baseUrl, headers, toSend, remoteAssetSet).then(function () {
                    return uploadWorldToHub(baseUrl, headers, wid, toSend).then(function (upRes) {
                      if (upRes && upRes.revision) cfg.revisions[wid] = upRes.revision;
                    });
                  });
                });
              }
            });
          });

          return chain.then(function () {
            cfg.lastSyncedAt = new Date().toISOString();
            persistRegistry();
            lanSyncState.status = 'connected';
            updateLanSyncIndicatorUI();
            if (anyHubListChanged && screenMode === 'hub') {
              renderWorldHub();
            }
            if (!opts.silent) {
              toast('같은 Wi-Fi 기기 간 자동 동기화가 완료되었습니다.', 'success');
            }
            return true;
          });
        });
      })
      .catch(function () {
        lanSyncState.status = 'offline';
        updateLanSyncIndicatorUI();
        if (!opts.silent) {
          toast('허브에 연결할 수 없습니다. PC 런처 실행 여부와 같은 Wi-Fi 연결을 확인해 주세요.', 'error');
        }
        return false;
      })
      .finally(function () {
        lanSyncState.inFlight = false;
      });
  }

  function uploadWorldToHub(baseUrl, headers, wid, worldState) {
    var bodyStr = JSON.stringify({
      worldId: wid,
      updatedAt: worldState.meta.updatedAt || new Date().toISOString(),
      title: worldState.meta.projectTitle || '새 판타지 세계관',
      state: worldState
    });
    return fetchWithTimeout(
      baseUrl + '/api/ws/worlds/' + encodeURIComponent(wid),
      {
        method: 'PUT',
        headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, headers),
        body: bodyStr
      },
      8000
    )
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; });
  }

  function pullMissingWorldAssets(baseUrl, headers, worldState) {
    var needed = Object.keys(collectWorldAssetIds(worldState, true));
    if (!needed.length) return Promise.resolve();
    var chain = Promise.resolve();
    needed.forEach(function (aid) {
      chain = chain.then(function () {
        return AssetVault.get(aid).then(function (existing) {
          if (existing) return;
          return fetchWithTimeout(baseUrl + '/api/ws/assets/' + encodeURIComponent(aid), { method: 'GET', headers: headers }, 10000)
            .then(function (r) { return r.ok ? r.text() : null; })
            .then(function (dataUrl) {
              if (dataUrl && dataUrl.length > 5) {
                return AssetVault.put(aid, dataUrl);
              }
            })
            .catch(function () {});
        });
      });
    });
    return chain.then(function () {
      if (screenMode === 'studio') {
        applyAppearanceToDOM();
        rerenderAllModules();
      }
    });
  }

  function pushMissingWorldAssets(baseUrl, headers, worldState, remoteAssetSet) {
    var needed = Object.keys(collectWorldAssetIds(worldState, true));
    var missingOnRemote = needed.filter(function (aid) { return !remoteAssetSet[aid]; });
    if (!missingOnRemote.length) return Promise.resolve();
    var chain = Promise.resolve();
    missingOnRemote.forEach(function (aid) {
      chain = chain.then(function () {
        return AssetVault.get(aid).then(function (dataUrl) {
          if (!dataUrl || typeof dataUrl !== 'string') return;
          return fetchWithTimeout(
            baseUrl + '/api/ws/assets/' + encodeURIComponent(aid),
            {
              method: 'PUT',
              headers: Object.assign({ 'Content-Type': 'text/plain; charset=utf-8' }, headers),
              body: dataUrl
            },
            12000
          )
            .then(function (r) {
              if (r && r.ok) remoteAssetSet[aid] = true;
            })
            .catch(function () {});
        });
      });
    });
    return chain;
  }

  /* ---- 로컬 서버 공용 exports/ 폴더 최신 MapBuilder 지도 원클릭 가져오기 ---- */
  function fetchServerSharedExports() {
    var cfg = registry.lanSync;
    if (!cfg || !cfg.hubUrl) return Promise.resolve([]);
    var baseUrl = normalizeHubUrl(cfg.hubUrl);
    var headers = {};
    if (cfg.pin) headers['X-WS-Pin'] = String(cfg.pin).trim();
    return fetchWithTimeout(baseUrl + '/api/exports', { method: 'GET', headers: headers }, 1600)
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data || !Array.isArray(data.items)) return [];
        return data.items;
      })
      .catch(function () {
        return [];
      });
  }

  function importServerExportByName(fileName) {
    if (!fileName || !registry.lanSync || !registry.lanSync.hubUrl) return Promise.resolve(false);
    var baseUrl = normalizeHubUrl(registry.lanSync.hubUrl);
    var headers = {};
    if (registry.lanSync.pin) headers['X-WS-Pin'] = String(registry.lanSync.pin).trim();
    return fetchWithTimeout(baseUrl + '/api/exports/' + encodeURIComponent(fileName), { method: 'GET', headers: headers }, 8000)
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (parsed) {
        return ensureActiveWorldForMapBundle(parsed).then(function () {
          return importMapBundle(parsed, { switchToMap: true });
        });
      })
      .then(function (ok) {
        if (ok) closeModal();
        return ok;
      })
      .catch(function (err) {
        toast('로컬 서버 지도 가져오기 실패: ' + err.message, 'error');
        return false;
      });
  }

  function mountServerExportsWidget(slotEl) {
    if (!slotEl) return;
    fetchServerSharedExports().then(function (items) {
      if (!items || !items.length) {
        slotEl.innerHTML = '';
        return;
      }
      var topItems = items.slice(0, 4);
      slotEl.innerHTML =
        '<div style="margin-top:8px;padding-top:8px;border-top:1px dashed var(--border-subtle);display:flex;flex-direction:column;gap:5px;">' +
        '  <div style="font-size:11.5px;font-weight:700;color:#6ee7b7;">로컬 서버(exports/)에서 최신 MapBuilder 지도 바로 가져오기</div>' +
        topItems
          .map(function (it, idx) {
            var kb = Math.max(1, Math.round((it.size || 0) / 1024));
            return (
              '<button type="button" class="btn ' + (idx === 0 ? 'btn-primary ' : '') + 'btn-sm" data-srv-exp="' + escapeHtml(it.name) + '" style="justify-content:space-between;">' +
              '  <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + (idx === 0 ? '[최신] ' : '') + escapeHtml(it.name) + '</span>' +
              '  <span style="font-size:10.5px;opacity:0.8;font-family:var(--font-mono);">' + kb.toLocaleString('ko-KR') + ' KB</span>' +
              '</button>'
            );
          })
          .join('') +
        '</div>';

      var btns = slotEl.querySelectorAll('[data-srv-exp]');
      for (var i = 0; i < btns.length; i++) {
        btns[i].addEventListener('click', function (ev) {
          var fname = ev.currentTarget.getAttribute('data-srv-exp');
          importServerExportByName(fname);
        });
      }
    });
  }

  function initLanSyncEngine() {
    /* 1. URL 파라미터(?pin=XXXXXX&hub=...)로 아이패드/모바일 자동 페어링 지원 */
    try {
      if (global.location && global.location.search) {
        var params = new URLSearchParams(global.location.search);
        var qPin = params.get('pin');
        var qHub = params.get('hub');
        if (qPin || qHub) {
          if (qPin) registry.lanSync.pin = qPin.trim();
          registry.lanSync.hubUrl = normalizeHubUrl(qHub || global.location.origin);
          registry.lanSync.enabled = true;
          persistRegistry();
          if (global.history && typeof global.history.replaceState === 'function') {
            params.delete('pin');
            params.delete('hub');
            var cleanSearch = params.toString();
            global.history.replaceState({}, '', global.location.pathname + (cleanSearch ? '?' + cleanSearch : ''));
          }
        }
      }
    } catch (_e) {}

    /* 2. /api/ping 감지 -> PC 로컬 런처(EXE / server.cjs) 또는 같은 Wi-Fi 접속 시 자동 동기화 활성화
          (GitHub Pages 등 외부 정적 호스팅에서는 /api/ping이 응답하지 않으므로 자동으로 기기 내부 저장소 단독 모드로 전환!) */
    var isHttp = global.location && (global.location.protocol === 'http:' || global.location.protocol === 'https:');
    if (isHttp && global.location.origin && global.location.origin !== 'null') {
      fetchWithTimeout(global.location.origin + '/api/ping', { method: 'GET' }, 1200)
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (pingInfo) {
          if (pingInfo && pingInfo.ok) {
            lanSyncState.lanUrls = Array.isArray(pingInfo.lanUrls) ? pingInfo.lanUrls : [];
            registry.lanSync.hubUrl = global.location.origin;
            registry.lanSync.enabled = true;
            persistRegistry();
            return fetchWithTimeout(global.location.origin + '/api/ws/local-bootstrap', { method: 'GET' }, 1200)
              .then(function (br) { return br.ok ? br.json() : null; })
              .then(function (bootInfo) {
                if (bootInfo && bootInfo.isLoopback && bootInfo.pin) {
                  lanSyncState.isLocalPcHub = true;
                  lanSyncState.localPin = bootInfo.pin;
                  registry.lanSync.pin = bootInfo.pin;
                  persistRegistry();
                }
                return syncWithLanHubNow({ silent: true });
              });
          }
          /* 현재 origin이 로컬 서버가 아니면(예: GitHub Pages PWA), 기존 등록된 별도 LAN IP가 있을 때만 시도 */
          if (registry.lanSync.hubUrl === global.location.origin) {
            registry.lanSync.hubUrl = '';
            persistRegistry();
          }
          return syncWithLanHubNow({ silent: true });
        })
        .catch(function () {
          if (registry.lanSync.hubUrl === global.location.origin) {
            registry.lanSync.hubUrl = '';
            persistRegistry();
          }
          syncWithLanHubNow({ silent: true });
        });
    } else {
      syncWithLanHubNow({ silent: true });
    }

    /* 3. 주기적 백그라운드 폴링 (같은 와이파이일 때 실시간 자동 병합, 외부일 때 즉시 로컬 모드) */
    if (lanSyncState.pollTimer && typeof global.clearInterval === 'function') {
      global.clearInterval(lanSyncState.pollTimer);
    }
    if (typeof global.setInterval === 'function') {
      lanSyncState.pollTimer = global.setInterval(function () {
        if (document.hidden) return;
        if (!registry.lanSync || !registry.lanSync.enabled || !registry.lanSync.hubUrl) return;
        syncWithLanHubNow({ silent: true });
      }, 4500);
    }

    updateLanSyncIndicatorUI();
  }

  function openLanSyncModal() {
    var cfg = registry.lanSync || { enabled: true, hubUrl: '', pin: '' };
    var primaryLanUrl = lanSyncState.lanUrls[0] || cfg.hubUrl || 'http://192.168.0.10:8780';
    var pairPin = lanSyncState.localPin || cfg.pin || '';
    var ipadOneClickUrl = primaryLanUrl && pairPin
      ? (primaryLanUrl.replace(/\/+$/, '') + '/?pin=' + encodeURIComponent(pairPin))
      : primaryLanUrl;

    var pcHubCardHtml = lanSyncState.isLocalPcHub
      ? '<div class="sheet-box" style="border-color:rgba(123,196,144,0.5);background:rgba(123,196,144,0.07);">' +
        '  <div class="sheet-box-title"><span>현재 이 PC가 Wi-Fi 자동 동기화 허브로 실행 중입니다</span></div>' +
        '  <div style="font-size:12.5px;color:var(--text-secondary);line-height:1.6;">' +
        '    <div>1. <strong>안드로이드 앱(.apk)</strong>에서 아래 서버 주소와 6자리 PIN을 최초 1회 입력하면 같은 와이파이마다 자동 동기화됩니다.</div>' +
        '    <div>2. <strong>아이패드</strong>는 같은 와이파이에서 Safari로 아래 주소를 연 뒤 <strong>[공유 &rarr; 홈 화면에 추가]</strong>하면 독립 오프라인 앱으로 설치되며 자동 연동됩니다.</div>' +
        '  </div>' +
        '  <div class="lan-pair-info-grid">' +
        '    <div><span class="form-hint">PC 와이파이 서버 주소</span><div class="lan-code-pill">' + escapeHtml(primaryLanUrl) + '</div></div>' +
        '    <div><span class="form-hint">6자리 보안 PIN</span><div class="lan-code-pill is-pin">' + escapeHtml(pairPin) + '</div></div>' +
        '  </div>' +
        '  <div style="display:flex;gap:6px;align-items:center;">' +
        '    <input type="text" class="form-input" id="lan-ipad-pair-url" readonly value="' + escapeHtml(ipadOneClickUrl) + '" style="font-family:var(--font-mono);font-size:12px;" />' +
        '    <button type="button" class="btn btn-sm" id="btn-copy-ipad-url">주소 복사</button>' +
        '  </div>' +
        '</div>'
      : '';

    openModal({
      title: '같은 Wi-Fi 자동 동기화 & 기기 연결',
      subtitle: '와이파이가 같을 때는 자동 병합되고, 외부에서는 오프라인 로컬 모드로 전환되어 .wstudio 파일로 이동할 수 있습니다.',
      size: 'lg',
      bodyHtml:
        '<div class="form-stack">' +
        pcHubCardHtml +
        '  <form id="form-lan-sync-cfg" class="sheet-box">' +
        '    <div class="sheet-box-title">' +
        '      <span>동기화 허브 연결 설정 (최초 1회 등록 시 자동 기억)</span>' +
        '      <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;font-size:12px;">' +
        '        <input type="checkbox" id="chk-lan-enabled"' + (cfg.enabled !== false ? ' checked' : '') + ' />' +
        '        <span>자동 동기화 켜기</span>' +
        '      </label>' +
        '    </div>' +
        '    <div class="form-row">' +
        '      <div class="form-group">' +
        '        <label class="form-label" for="in-lan-hub-url">PC 허브 주소 (예: 192.168.0.15:8780)</label>' +
        '        <input type="text" id="in-lan-hub-url" class="form-input" value="' + escapeHtml(cfg.hubUrl || '') + '" placeholder="http://192.168.0.15:8780" style="font-family:var(--font-mono);" />' +
        '      </div>' +
        '      <div class="form-group">' +
        '        <label class="form-label" for="in-lan-pin">6자리 보안 PIN 번호</label>' +
        '        <input type="text" id="in-lan-pin" class="form-input" maxlength="12" value="' + escapeHtml(cfg.pin || '') + '" placeholder="예: 482910" style="font-family:var(--font-mono);letter-spacing:0.12em;" />' +
        '      </div>' +
        '    </div>' +
        '    <div class="form-hint">' +
        '      마지막 동기화: ' + (cfg.lastSyncedAt ? escapeHtml(formatDateHuman(cfg.lastSyncedAt)) : '기록 없음') +
        ' · PC에서 <code>WorldStudio.exe</code>를 켜 두면 그 주소와 PIN이 표시됩니다.' +
        '    </div>' +
        '    <div style="display:flex;justify-content:flex-end;gap:8px;">' +
        '      <button type="submit" class="btn btn-primary btn-sm">설정 저장 및 지금 즉시 동기화</button>' +
        '    </div>' +
        '  </form>' +
        '</div>',
      footerHtml: '<button type="button" class="btn btn-ghost" data-modal-cancel>닫기</button>',
      onMount: function (dlg) {
        dlg.querySelector('[data-modal-cancel]').addEventListener('click', closeModal);
        var copyBtn = dlg.querySelector('#btn-copy-ipad-url');
        if (copyBtn) {
          copyBtn.addEventListener('click', function () {
            var urlIn = dlg.querySelector('#lan-ipad-pair-url');
            if (urlIn && global.navigator && global.navigator.clipboard) {
              global.navigator.clipboard.writeText(urlIn.value).then(function () {
                toast('아이패드 연결 주소를 클립보드에 복사했습니다.', 'success');
              });
            }
          });
        }

        dlg.querySelector('#form-lan-sync-cfg').addEventListener('submit', function (ev) {
          ev.preventDefault();
          var enChk = dlg.querySelector('#chk-lan-enabled');
          var urlVal = normalizeHubUrl(dlg.querySelector('#in-lan-hub-url').value);
          var pinVal = (dlg.querySelector('#in-lan-pin').value || '').trim();
          registry.lanSync.enabled = Boolean(enChk.checked);
          registry.lanSync.hubUrl = urlVal;
          registry.lanSync.pin = pinVal;
          persistRegistry();
          syncWithLanHubNow({ silent: false }).then(function (ok) {
            if (ok) closeModal();
          });
        });
      }
    });
  }

  var deferredPwaPrompt = null;

  function registerOfflineServiceWorker() {
    try {
      if (
        global.navigator &&
        'serviceWorker' in global.navigator &&
        global.location &&
        (global.location.protocol === 'http:' || global.location.protocol === 'https:')
      ) {
        global.navigator.serviceWorker.register('../sw.js', { scope: '../' }).catch(function () {});
      }
    } catch (_e) {}

    /* 안드로이드 Chrome 공식 PWA [앱 설치] 배너 지원 */
    global.addEventListener('beforeinstallprompt', function (ev) {
      ev.preventDefault();
      deferredPwaPrompt = ev;
      var installBtn = document.getElementById('btn-hub-pwa-install');
      if (installBtn) installBtn.hidden = false;
    });
  }

  /* ------------------------------------------------------------------------
     11. DOM 초기화 부트스트랩
     ------------------------------------------------------------------------ */
  function bindGlobalShellEvents() {
    var navButtons = document.querySelectorAll('[data-tab-target]');
    for (var i = 0; i < navButtons.length; i++) {
      navButtons[i].addEventListener('click', function (e) {
        var target = e.currentTarget.getAttribute('data-tab-target');
        switchTab(target);
      });
    }

    var btnBackHub = document.getElementById('btn-back-to-hub');
    if (btnBackHub) btnBackHub.addEventListener('click', returnToWorldHub);

    var btnPwaInstall = document.getElementById('btn-hub-pwa-install');
    if (btnPwaInstall) {
      btnPwaInstall.addEventListener('click', function () {
        if (!deferredPwaPrompt) return;
        deferredPwaPrompt.prompt();
        deferredPwaPrompt.userChoice.finally(function () {
          deferredPwaPrompt = null;
          btnPwaInstall.hidden = true;
        });
      });
    }

    var btnHubCreate = document.getElementById('btn-hub-create-world');
    if (btnHubCreate) {
      btnHubCreate.addEventListener('click', function () {
        openCreateOrEditWorldModal(null);
      });
    }

    var btnHubImport = document.getElementById('btn-hub-import-file');
    if (btnHubImport) {
      btnHubImport.addEventListener('click', function () {
        var fi = document.getElementById('hidden-json-file-input');
        if (fi) { fi.value = ''; fi.click(); }
      });
    }

    var btnHubLan = document.getElementById('btn-hub-lan-sync');
    if (btnHubLan) btnHubLan.addEventListener('click', openLanSyncModal);

    var btnHeaderLan = document.getElementById('btn-header-lan-sync');
    if (btnHeaderLan) btnHeaderLan.addEventListener('click', openLanSyncModal);

    var btnHubMb = document.getElementById('btn-hub-open-mapbuilder');
    if (btnHubMb) {
      btnHubMb.addEventListener('click', function () {
        openMapBuilderWindow();
      });
    }

    var btnHubTheme = document.getElementById('btn-hub-theme');
    if (btnHubTheme) btnHubTheme.addEventListener('click', openThemeSettingsModal);

    var btnCloseMbOverlay = document.getElementById('btn-close-mapbuilder-overlay');
    if (btnCloseMbOverlay) btnCloseMbOverlay.addEventListener('click', closeMapBuilderOverlay);

    var btnPopoutMb = document.getElementById('btn-popout-mapbuilder');
    if (btnPopoutMb) {
      btnPopoutMb.addEventListener('click', function () {
        closeMapBuilderOverlay();
        openMapBuilderWindow('../mapbuilder/index.html', true);
      });
    }

    var btnRename = document.getElementById('btn-edit-project-title');
    if (btnRename) btnRename.addEventListener('click', openProjectRenameModal);

    var btnTheme = document.getElementById('btn-open-theme-modal');
    if (btnTheme) btnTheme.addEventListener('click', openThemeSettingsModal);

    var btnEra = document.getElementById('btn-open-era-modal');
    if (btnEra) btnEra.addEventListener('click', openEraSnapshotModal);

    var btnSync = document.getElementById('btn-open-sync-modal');
    if (btnSync) btnSync.addEventListener('click', openDataSyncModal);

    var btnHeaderQuick = document.getElementById('btn-header-quick-create');
    if (btnHeaderQuick) {
      btnHeaderQuick.addEventListener('click', function () {
        openQuickCreateModal();
      });
    }

    var fabQuick = document.getElementById('fab-quick-create');
    if (fabQuick) {
      fabQuick.addEventListener('click', function () {
        openQuickCreateModal();
      });
    }

    var btnCloseModal = document.getElementById('btn-close-modal');
    if (btnCloseModal) btnCloseModal.addEventListener('click', closeModal);

    var modalBackdrop = document.getElementById('global-modal-backdrop');
    if (modalBackdrop) {
      var mouseDownOnBackdrop = false;
      modalBackdrop.addEventListener('pointerdown', function (e) {
        mouseDownOnBackdrop = e.target === modalBackdrop;
      });
      modalBackdrop.addEventListener('click', function (e) {
        if (mouseDownOnBackdrop && e.target === modalBackdrop) {
          closeModal();
        }
        mouseDownOnBackdrop = false;
      });
    }

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (isMentionPopupVisible()) {
          hideMentionPopup();
          return;
        }
        hideTooltip();
        closeModal();
      }
    });

    var fileInput = document.getElementById('hidden-json-file-input');
    if (fileInput) {
      fileInput.addEventListener('change', function (e) {
        var file = e.target.files && e.target.files[0];
        if (file) importJSONFile(file);
      });
    }

    var wsMapFileInput = document.getElementById('hidden-wsmap-file-input');
    if (wsMapFileInput) {
      wsMapFileInput.addEventListener('change', function (e) {
        var file = e.target.files && e.target.files[0];
        if (file) importMapBundleFile(file);
      });
    }

    global.addEventListener('beforeunload', function () {
      if (saveTimer) {
        persistNow();
      }
    });

    initGlobalMentionAutocomplete();
    initMapBuilderBridge();
  }

  function boot() {
    if (isBooted) return;
    isBooted = true;

    hydrateIcons(document);
    loadFromLocalStorage();
    ensureBaselineEra();
    applyAppearanceToDOM();
    bindGlobalShellEvents();
    updateHeaderAndCounts();
    updateSaveStatusUI(storageAvailable ? 'saved' : 'warning');

    var keys = Object.keys(modules);
    for (var i = 0; i < keys.length; i++) {
      var modId = keys[i];
      if (modules[modId] && typeof modules[modId].init === 'function') {
        var container = document.getElementById('window-' + modId);
        modules[modId].init(container, WorldCore);
      }
    }

    /* 첫 시작 메인 화면: 항상 만든 세계관 목록(World Hub)으로 시작 */
    setScreenMode('hub');
    switchTab(state.meta.activeTab || 'map', true);
    initLanSyncEngine();
    registerOfflineServiceWorker();
    announceWorldStudioReady();
  }

  /* ------------------------------------------------------------------------
     12. 전역 공개 인터페이스 (window.WorldCore)
     ------------------------------------------------------------------------ */
  var WorldCore = {
    get state() {
      return state;
    },
    get registry() {
      return registry;
    },
    get activeWorldId() {
      return activeWorldId;
    },
    icons: ICONS,
    assets: AssetVault,
    uid: uid,
    escapeHtml: escapeHtml,
    hydrateIcons: hydrateIcons,
    save: save,
    saveNow: persistNow,
    updateCounts: updateHeaderAndCounts,
    switchTab: switchTab,
    registerModule: registerModule,
    on: on,
    emit: emit,
    openModal: openModal,
    closeModal: closeModal,
    showTooltip: showTooltip,
    hideTooltip: hideTooltip,
    toast: toast,
    exportJSON: exportJSON,
    exportWorldPackage: exportWorldPackage,
    importJSONFile: importJSONFile,
    mergeWorldStates: mergeWorldStates,
    openWorldById: openWorldById,
    returnToWorldHub: returnToWorldHub,
    openLanSyncModal: openLanSyncModal,
    syncWithLanHubNow: syncWithLanHubNow,
    fetchServerSharedExports: fetchServerSharedExports,
    importServerExportByName: importServerExportByName,
    mountServerExportsWidget: mountServerExportsWidget,
    importMapBundle: importMapBundle,
    importMapBundleFile: importMapBundleFile,
    promptImportMapBundleFile: promptImportMapBundleFile,
    exportMapBundle: exportMapBundle,
    openMapBuilderWindow: openMapBuilderWindow,
    closeMapBuilderOverlay: closeMapBuilderOverlay,
    exportObsidianVaultZip: exportObsidianVaultZip,
    exportObsidianSingleMd: exportObsidianSingleMd,
    openEraSnapshotModal: openEraSnapshotModal,
    openThemeSettingsModal: openThemeSettingsModal,
    applyAppearance: applyAppearanceToDOM,
    openQuickCreateModal: openQuickCreateModal,
    openDataSyncModal: openDataSyncModal,
    mountSmartPicker: mountSmartPicker,
    mountColorPicker: mountColorPicker,
    rememberRecentColor: rememberRecentColor,
    collectUniqueValues: collectUniqueValues,
    getAllEntities: getAllEntities,
    renderMentionsHtml: renderMentionsHtml,
    collectBacklinks: collectBacklinks,
    openEntityDetail: openEntityDetail,
    enableDragReorder: enableDragReorder,
    reorderArrayById: reorderArrayById
  };

  global.WorldCore = WorldCore;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(window);
