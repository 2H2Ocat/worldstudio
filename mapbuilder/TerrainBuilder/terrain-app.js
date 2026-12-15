/* ============================================================================
 * TerrainBuilder Complete Engine (Phase M1 Fixes + Phase M2 Full) — terrain-app.js
 * - 100% Empty Ocean Initial State (Non-repeating Inkarnate Watercolor Sea + 4 Styles)
 * - Unified River + Ocean Water Mask: Zero coastline wall at river mouths,
 *   100% seamless water & theme consistency across Color / Parchment / B&W Ink
 * - Land Mask (+Add/-Sub [X], Roughness), 4-Mode Sculpt, Tectonic Faults, 14 Biomes
 * - Phase M2: StampDB Scatter & Landmark Placement (IndexedDB Custom PNGs + Y-Sort),
 *   VVD-style Trade Routes/Trails/Borders, Curved Spline Text, WorldStudio Portal Pins,
 *   Compass Rose & 20,000 x 15,000 km .wsmap.json Export (with pure terrainField)
 * ============================================================================ */
(function () {
  'use strict';

  var NoiseMath = window.MapShared.NoiseMath;
  var StampDB = window.MapShared.StampDB;
  var WsMapBridge = window.MapShared.WsMapBridge;
  var AutoSave = window.MapShared.AutoSave;
  var ProjectRegistry = window.MapShared.ProjectRegistry;
  var showToast = window.MapShared.showToast;

  /* --------------------------------------------------------------------------
   * 1. Resolution & Core Field Buffers
   * -------------------------------------------------------------------------- */
  var CANVAS_W = 1600;
  var CANVAS_H = 1200;
  var GW = 800; // Simulation & Pixel Shader Grid Width
  var GH = 600; // Simulation & Pixel Shader Grid Height
  var CELL_COUNT = GW * GH;

  var mainCanvas = document.getElementById('mainCanvas');
  var mainCtx = mainCanvas.getContext('2d');
  var cursorCanvas = document.getElementById('cursorCanvas');
  var cursorCtx = cursorCanvas.getContext('2d');

  // Offscreen Terrain + Unified Water Raster Buffer (GW x GH)
  var rasterCanvas = document.createElement('canvas');
  rasterCanvas.width = GW;
  rasterCanvas.height = GH;
  var rasterCtx = rasterCanvas.getContext('2d');
  var rasterImgData = rasterCtx.createImageData(GW, GH);
  var rasterPixels = rasterImgData.data;

  // Offscreen River Channel Mask Buffer (GW x GH) — unifies rivers with ocean water!
  var riverMaskCanvas = document.createElement('canvas');
  riverMaskCanvas.width = GW;
  riverMaskCanvas.height = GH;
  var riverMaskCtx = riverMaskCanvas.getContext('2d');
  var riverAlpha = new Uint8Array(CELL_COUNT);

  // Core Terrain Data Arrays
  var elevGrid = new Float32Array(CELL_COUNT);
  var biomeIdGrid = new Uint8Array(CELL_COUNT);
  var waterBiomeIdGrid = new Uint8Array(CELL_COUNT); // 20 = default natural ocean
  var landR = new Uint8Array(CELL_COUNT);
  var landG = new Uint8Array(CELL_COUNT);
  var landB = new Uint8Array(CELL_COUNT);
  var waterR = new Uint8Array(CELL_COUNT);
  var waterG = new Uint8Array(CELL_COUNT);
  var waterB = new Uint8Array(CELL_COUNT);

  var scratchShoreDist = new Int16Array(CELL_COUNT);
  var scratchInlandDist = new Int16Array(CELL_COUNT);

  /* --------------------------------------------------------------------------
   * 2. Non-Mirrored 256x256 Seamless Biome Tiles + Natural Full-Canvas Ocean
   * -------------------------------------------------------------------------- */
  var TEX_SIZE = 256;
  var TEX_MASK = 255;

  var BIOME_DEFS = [
    // Land Biomes
    { id: 1, key: 'grassland', name: '온대 초원', target: 'land', base: [138, 152, 84], varA: [160, 165, 94], varB: [114, 130, 68], grain: 8 },
    { id: 2, key: 'farmland', name: '비옥 농경지', target: 'land', base: [174, 164, 96], varA: [190, 178, 110], varB: [148, 148, 82], grain: 9, plaid: true },
    { id: 3, key: 'forest', name: '활엽수림', target: 'land', base: [82, 118, 66], varA: [100, 134, 76], varB: [64, 96, 52], grain: 10 },
    { id: 4, key: 'taiga', name: '침엽수 타이가', target: 'land', base: [64, 98, 88], varA: [82, 114, 102], varB: [48, 78, 70], grain: 9 },
    { id: 5, key: 'jungle', name: '열대 정글', target: 'land', base: [62, 126, 72], varA: [84, 146, 84], varB: [44, 98, 56], grain: 11 },
    { id: 6, key: 'desert', name: '비그늘 사막', target: 'land', base: [210, 180, 122], varA: [224, 196, 140], varB: [188, 154, 100], grain: 7, dunes: true },
    { id: 7, key: 'steppe', name: '건조 황무지', target: 'land', base: [182, 146, 98], varA: [196, 162, 112], varB: [156, 120, 80], grain: 8 },
    { id: 8, key: 'rift', name: '균열·화산지대', target: 'land', base: [92, 80, 76], varA: [120, 92, 80], varB: [68, 58, 56], grain: 11 },
    { id: 9, key: 'swamp', name: '습지·이탄지', target: 'land', base: [96, 110, 78], varA: [112, 122, 88], varB: [74, 92, 82], grain: 10 },
    { id: 10, key: 'tundra', name: '설원·툰드라', target: 'land', base: [222, 230, 236], varA: [240, 245, 249], varB: [190, 202, 212], grain: 6 },

    // Water Biomes
    { id: 20, key: 'ocean', name: '기본 대양', target: 'water', base: [56, 86, 100], varA: [68, 100, 115], varB: [45, 72, 86], grain: 4 },
    { id: 21, key: 'coral', name: '산호초 해역', target: 'water', base: [68, 142, 144], varA: [92, 166, 162], varB: [52, 116, 122], grain: 6 },
    { id: 22, key: 'abyss', name: '심해 해구', target: 'water', base: [32, 52, 68], varA: [42, 66, 84], varB: [22, 38, 52], grain: 4 },
    { id: 23, key: 'delta_water', name: '삼각주 탁류', target: 'water', base: [82, 114, 104], varA: [100, 128, 112], varB: [64, 94, 88], grain: 6 }
  ];

  // Append bundled CyberTroll Seamless Ground & Ocean Texture Pack
  if (Array.isArray(window.MapShared && window.MapShared.AssetPackTextures)) {
    window.MapShared.AssetPackTextures.forEach(function (tex) {
      BIOME_DEFS.push({
        id: tex.id,
        key: tex.key,
        name: tex.name,
        target: tex.target,
        pack: tex.pack || 'CyberTroll',
        dataUrl: tex.dataUrl,
        base: tex.target === 'water' ? [60, 102, 122] : [206, 188, 152],
        varA: tex.target === 'water' ? [76, 120, 140] : [220, 202, 166],
        varB: tex.target === 'water' ? [44, 84, 104] : [186, 166, 130],
        grain: 4
      });
    });
  }

  var _biomeTextures = new Map();
  var _biomeTexturesByKey = new Map();

  // True 4-corner wrapped seamless fBm (ZERO mirror/kaleidoscope artifacts!)
  function seamlessFbm(x, y, size, scale, seed, octaves) {
    var u = x / size;
    var v = y / size;
    var su = u * u * (3 - 2 * u);
    var sv = v * v * (3 - 2 * v);
    var nx = u * scale;
    var ny = v * scale;

    var n00 = NoiseMath.fbm2D(nx, ny, { seed: seed, octaves: octaves });
    var n10 = NoiseMath.fbm2D(nx - scale, ny, { seed: seed, octaves: octaves });
    var n01 = NoiseMath.fbm2D(nx, ny - scale, { seed: seed, octaves: octaves });
    var n11 = NoiseMath.fbm2D(nx - scale, ny - scale, { seed: seed, octaves: octaves });

    var top = n00 * (1 - su) + n10 * su;
    var bot = n01 * (1 - su) + n11 * su;
    return top * (1 - sv) + bot * sv;
  }

  function buildSeamlessTile(def) {
    var rgb = new Uint8Array(TEX_SIZE * TEX_SIZE * 3);
    var preview = document.createElement('canvas');
    preview.width = 64;
    preview.height = 40;
    var pctx = preview.getContext('2d');
    var pimg = pctx.createImageData(64, 40);
    var seed = def.id * 977 + 131;

    for (var y = 0; y < TEX_SIZE; y++) {
      for (var x = 0; x < TEX_SIZE; x++) {
        var macro = seamlessFbm(x, y, TEX_SIZE, 3.2, seed, 4) * 0.5 + 0.5;
        var detail = seamlessFbm(x, y, TEX_SIZE, 11.0, seed + 41, 2) * 0.5 + 0.5;
        var stipple = (NoiseMath.hash2D(x, y, seed + 99) - 0.5) * def.grain;

        if (def.dunes) {
          var wave = Math.sin(((x + y * 0.35) / TEX_SIZE) * Math.PI * 10 + macro * 2.4) * 0.5 + 0.5;
          macro = macro * 0.72 + wave * 0.28;
        } else if (def.plaid) {
          var patch = ((Math.floor(x / 24) + Math.floor(y / 20)) % 2 === 0) ? 0.06 : -0.06;
          macro = NoiseMath.clamp(macro + patch, 0, 1);
        }

        var mixA = NoiseMath.smoothstep(0.46, 0.86, macro);
        var mixB = NoiseMath.smoothstep(0.54, 0.14, macro);

        var r = def.base[0] * (1 - mixA - mixB) + def.varA[0] * mixA + def.varB[0] * mixB;
        var g = def.base[1] * (1 - mixA - mixB) + def.varA[1] * mixA + def.varB[1] * mixB;
        var b = def.base[2] * (1 - mixA - mixB) + def.varA[2] * mixA + def.varB[2] * mixB;

        var fine = (detail - 0.5) * def.grain * 0.9 + stipple * 0.65;
        var cr = NoiseMath.clamp(Math.round(r + fine), 0, 255);
        var cg = NoiseMath.clamp(Math.round(g + fine), 0, 255);
        var cb = NoiseMath.clamp(Math.round(b + fine), 0, 255);

        var idx = (y * TEX_SIZE + x) * 3;
        rgb[idx] = cr;
        rgb[idx + 1] = cg;
        rgb[idx + 2] = cb;

        if (x < 64 && y < 40) {
          var pidx = (y * 64 + x) * 4;
          pimg.data[pidx] = cr;
          pimg.data[pidx + 1] = cg;
          pimg.data[pidx + 2] = cb;
          pimg.data[pidx + 3] = 255;
        }
      }
    }

    pctx.putImageData(pimg, 0, 0);
    var entry = {
      def: def,
      rgb: rgb,
      swatchUrl: preview.toDataURL('image/png')
    };
    _biomeTextures.set(def.id, entry);
    _biomeTexturesByKey.set(def.key, entry);
  }

  function hydrateImageBiomeTile(def) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () {
        try {
          var c = document.createElement('canvas');
          c.width = TEX_SIZE;
          c.height = TEX_SIZE;
          var ctx = c.getContext('2d');
          ctx.drawImage(img, 0, 0, TEX_SIZE, TEX_SIZE);
          var imgData = ctx.getImageData(0, 0, TEX_SIZE, TEX_SIZE).data;
          var rgb = new Uint8Array(TEX_SIZE * TEX_SIZE * 3);
          for (var i = 0, j = 0; i < imgData.length; i += 4, j += 3) {
            rgb[j] = imgData[i];
            rgb[j + 1] = imgData[i + 1];
            rgb[j + 2] = imgData[i + 2];
          }
          var sw = document.createElement('canvas');
          sw.width = 64;
          sw.height = 40;
          sw.getContext('2d').drawImage(c, 0, 0, 64, 40);
          var entry = {
            def: def,
            rgb: rgb,
            swatchUrl: sw.toDataURL('image/png')
          };
          _biomeTextures.set(def.id, entry);
          _biomeTexturesByKey.set(def.key, entry);
        } catch (e) {
          console.warn('텍스처 이미지 디코딩 건너뜀:', def.name, e);
        }
        resolve();
      };
      img.onerror = function () { resolve(); };
      img.src = def.dataUrl;
    });
  }

  function initBiomeTextures() {
    var tasks = [];
    BIOME_DEFS.forEach(function (def) {
      buildSeamlessTile(def);
      if (def.dataUrl) {
        tasks.push(hydrateImageBiomeTile(def));
      }
    });
    return Promise.all(tasks);
  }

  function sampleBiomeRGB(biomeId, gx, gy) {
    var tex = _biomeTextures.get(biomeId) || _biomeTextures.get(1);
    var tx = gx & TEX_MASK;
    var ty = gy & TEX_MASK;
    var idx = (ty * TEX_SIZE + tx) * 3;
    // Add gentle full-canvas non-repeating tone drift so large plains never show any 256px repeat
    var drift = NoiseMath.simplex2D(gx * 0.006, gy * 0.006, 613) * 5.5;
    return [
      NoiseMath.clamp(Math.round(tex.rgb[idx] + drift), 0, 255),
      NoiseMath.clamp(Math.round(tex.rgb[idx + 1] + drift * 0.9), 0, 255),
      NoiseMath.clamp(Math.round(tex.rgb[idx + 2] + drift * 0.7), 0, 255)
    ];
  }

  /**
   * Computes non-repeating, authentic full-canvas Ocean Water RGB at grid cell (px, py)
   */
  function computeNaturalOceanRGB(px, py, style) {
    if (style && style.indexOf('ct_ocean_') === 0) {
      var ctex = _biomeTexturesByKey.get(style);
      if (ctex) {
        var tx = px & TEX_MASK;
        var ty = py & TEX_MASK;
        var tidx = (ty * TEX_SIZE + tx) * 3;
        var tdrift = NoiseMath.simplex2D(px * 0.005, py * 0.005, 1471) * 5.0;
        return [
          NoiseMath.clamp(Math.round(ctex.rgb[tidx] + tdrift), 0, 255),
          NoiseMath.clamp(Math.round(ctex.rgb[tidx + 1] + tdrift), 0, 255),
          NoiseMath.clamp(Math.round(ctex.rgb[tidx + 2] + tdrift), 0, 255)
        ];
      }
    }

    var nx = px / GW;
    var ny = py / GH;

    if (style === 'clean') {
      var vig = 1.0 - Math.hypot(nx - 0.5, ny - 0.5) * 0.16;
      return [Math.round(58 * vig), Math.round(89 * vig), Math.round(104 * vig)];
    }

    // Domain-warped large pelagic watercolor wash across the entire canvas (zero tiling!)
    var wx = nx + NoiseMath.simplex2D(nx * 2.1, ny * 2.1, 1401) * 0.14;
    var wy = ny + NoiseMath.simplex2D(nx * 2.1 + 9.4, ny * 2.1 - 4.7, 1402) * 0.14;
    var pelagic = NoiseMath.fbm2D(wx * 2.4, wy * 2.4, { seed: 1405, octaves: 4 }); // [-1, 1]

    if (style === 'bathymetry') {
      var trench = NoiseMath.ridged2D(wx * 3.1, wy * 3.1, { seed: 1409, octaves: 3 });
      var t = pelagic * 0.5 + 0.5;
      return [
        NoiseMath.clamp(Math.round(34 + t * 28 + trench * 14), 0, 255),
        NoiseMath.clamp(Math.round(64 + t * 38 + trench * 18), 0, 255),
        NoiseMath.clamp(Math.round(86 + t * 42 + trench * 18), 0, 255)
      ];
    }

    // Default 'watercolor' & 'vintage_waves': Inkarnate-style muted slate-teal wash + horizontal ocean swell
    var bloom = NoiseMath.fbm2D(nx * 6.5, ny * 6.5, { seed: 1412, octaves: 3 });
    // Horizontal wind-driven swell (stretched 4:1 horizontally so it feels like gentle water currents!)
    var swell = NoiseMath.simplex2D(px * 0.012, py * 0.052, 1420);
    var paper = (NoiseMath.hash2D(px, py, 1433) - 0.5) * 3.2;

    var r = 56 + pelagic * 7.5 + bloom * 3.8 + swell * 2.6 + paper;
    var g = 86 + pelagic * 9.5 + bloom * 4.5 + swell * 3.2 + paper;
    var b = 99 + pelagic * 9.5 + bloom * 4.5 + swell * 3.4 + paper;

    if (style === 'vintage_waves') {
      // Sparse delicate horizontal cartographic wave crest hatches
      var waveLine = Math.sin(py * 0.36 + NoiseMath.simplex2D(px * 0.03, py * 0.03, 1450) * 3.2);
      var mask = NoiseMath.simplex2D(px * 0.025, py * 0.06, 1455);
      if (waveLine > 0.94 && mask > 0.28) {
        r += 16; g += 19; b += 20;
      }
    }

    return [
      NoiseMath.clamp(Math.round(r), 0, 255),
      NoiseMath.clamp(Math.round(g), 0, 255),
      NoiseMath.clamp(Math.round(b), 0, 255)
    ];
  }

  function refreshDefaultOceanTint() {
    for (var y = 0; y < GH; y++) {
      for (var x = 0; x < GW; x++) {
        var idx = y * GW + x;
        if (waterBiomeIdGrid[idx] === 20 || waterBiomeIdGrid[idx] === 0) {
          var oc = computeNaturalOceanRGB(x, y, state.oceanStyle);
          waterR[idx] = oc[0];
          waterG[idx] = oc[1];
          waterB[idx] = oc[2];
        }
      }
    }
  }

  /* --------------------------------------------------------------------------
   * 3. Editor State & Undo/Redo Stack
   * -------------------------------------------------------------------------- */
  var state = {
    activeTool: 'land',
    theme: 'color',            // 'color' | 'parchment' | 'ink'
    oceanStyle: 'watercolor',  // 'watercolor' | 'bathymetry' | 'vintage_waves' | 'clean'
    seaLevel: 0.40,
    hillshadeStrength: 0.75,
    sunAzimuthDeg: 315,
    shallowGlow: true,
    shoreRipples: true,
    mapFrame: true,

    brushRadiusPx: 56,
    keepShape: true,

    land: { action: 'add', shape: 'rough', roughness: 7, smooth: true },
    sculpt: { mode: 'raise', strength: 0.60, ridgeDetail: 0.65 },
    tectonic: { type: 'convergent', widthPx: 84, power: 0.75 },
    biome: { target: 'land', selectedLandId: 1, selectedWaterId: 20, opacity: 0.75 },
    river: { mode: 'spring', widthPx: 8.0, tapered: true, autoDelta: true },

    // Phase M2 States
    stamp: {
      mode: 'scatter',         // 'scatter' | 'single'
      category: 'all',
      viewMode: 'grouped',     // 'grouped' | 'all'
      selectedStampId: 'group:aoa-mnt-lrg',
      scaleJitter: 0.26,
      rotationJitter: 0.15,
      spacing: 36,
      keepHeight: true,
      landOnly: true,
      selectedInstanceIndex: -1
    },
    route: {
      style: 'road',           // 'road' | 'trail' | 'sea' | 'border'
      widthPx: 3.0,
      color: '#fef3c7'
    },
    label: {
      mode: 'curved',          // 'curved' | 'point'
      text: '북부 서리발 산맥',
      fontPreset: 'empire',    // 'empire' | 'city' | 'sea'
      fontSize: 28,
      letterSpacing: 6,
      color: '#fef3c7'
    },
    pinTool: {
      mode: 'pin',             // 'pin' | 'polygon'
      polyLayer: 'climate',    // 'climate' | 'territory'
      polyColor: '#56b6c2'
    },

    layers: [
      { id: 'labels', name: '곡선 지명 · 포털 핀 (Labels)', visible: true, locked: false },
      { id: 'routes', name: '교역로 · 국경 (Routes)', visible: true, locked: false },
      { id: 'stamps', name: '산맥 · 숲 · 거점 스탬프', visible: true, locked: false },
      { id: 'rivers', name: '수계 · 강줄기 (Rivers)', visible: true, locked: false },
      { id: 'tectonics', name: '판 경계 보조선 (Guides)', visible: true, locked: false },
      { id: 'grid', name: '경위선 격자 (Graticule)', visible: false, locked: false },
      { id: 'hillshade', name: '입체 지형 음영 (Hillshade)', visible: true, locked: false },
      { id: 'landBrush', name: '육지 바이옴 (Land Brush)', visible: true, locked: false },
      { id: 'landMask', name: '육지 · 해안선 (Land Mask)', visible: true, locked: false },
      { id: 'water', name: '해양 · 수심 (Ocean Base)', visible: true, locked: false }
    ],

    rivers: [],
    tectonicGuides: [],
    placedStamps: [],          // [{ stampId, x, y, width, height, rotation, keepHeight }]
    routes: [],                // [{ style, widthPx, color, points: [{x, y}] }]
    labels: [],                // [{ mode: 'curved'|'point', text, fontPreset, fontSize, letterSpacing, points: [{x,y}] }]
    presetPins: [],
    presetPolygons: []
  };

  var MAX_HISTORY = 16;
  var undoStack = [];
  var redoStack = [];

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj || []));
  }

  function captureCurrentSnapshot() {
    return {
      elev: new Float32Array(elevGrid),
      biomeId: new Uint8Array(biomeIdGrid),
      wBiomeId: new Uint8Array(waterBiomeIdGrid),
      lR: new Uint8Array(landR), lG: new Uint8Array(landG), lB: new Uint8Array(landB),
      wR: new Uint8Array(waterR), wG: new Uint8Array(waterG), wB: new Uint8Array(waterB),
      rivers: deepClone(state.rivers),
      tectonicGuides: deepClone(state.tectonicGuides),
      placedStamps: deepClone(state.placedStamps),
      routes: deepClone(state.routes),
      labels: deepClone(state.labels),
      presetPins: deepClone(state.presetPins),
      presetPolygons: deepClone(state.presetPolygons)
    };
  }

  function pushUndoSnapshot() {
    undoStack.push(captureCurrentSnapshot());
    if (undoStack.length > MAX_HISTORY) undoStack.shift();
    redoStack.length = 0;
  }

  function restoreSnapshot(snap) {
    elevGrid.set(snap.elev);
    biomeIdGrid.set(snap.biomeId);
    waterBiomeIdGrid.set(snap.wBiomeId);
    landR.set(snap.lR); landG.set(snap.lG); landB.set(snap.lB);
    waterR.set(snap.wR); waterG.set(snap.wG); waterB.set(snap.wB);
    state.rivers = deepClone(snap.rivers);
    state.tectonicGuides = deepClone(snap.tectonicGuides);
    state.placedStamps = deepClone(snap.placedStamps);
    state.routes = deepClone(snap.routes);
    state.labels = deepClone(snap.labels);
    state.presetPins = deepClone(snap.presetPins);
    state.presetPolygons = deepClone(snap.presetPolygons);

    rebuildRiverMask();
    updateRasterRegion(0, 0, GW - 1, GH - 1);
    renderMainCanvas();
    updateLayerCountsUI();
    renderPinListUI();
    updateLandRatioUI();
  }

  function performUndo() {
    if (undoStack.length === 0) {
      showToast('더 이상 실행 취소할 내역이 없습니다.', 'info');
      return;
    }
    redoStack.push(captureCurrentSnapshot());
    restoreSnapshot(undoStack.pop());
    showToast('실행 취소 (Undo)', 'info', 1300);
  }

  function performRedo() {
    if (redoStack.length === 0) {
      showToast('다시 실행할 내역이 없습니다.', 'info');
      return;
    }
    undoStack.push(captureCurrentSnapshot());
    restoreSnapshot(redoStack.pop());
    showToast('다시 실행 (Redo)', 'info', 1300);
  }

  function isLayerVisible(id) {
    var l = state.layers.find(function (x) { return x.id === id; });
    return l ? l.visible : true;
  }

  function isLayerLocked(id) {
    var l = state.layers.find(function (x) { return x.id === id; });
    return l ? l.locked : false;
  }

  /* --------------------------------------------------------------------------
   * 4. Unified River Water Mask Builder (Seamless Estuary + Theme Sync!)
   * -------------------------------------------------------------------------- */
  function strokeRiverToMaskCtx(ctx, pts, widthCanvasPx, tapered) {
    if (!pts || pts.length < 2) return;
    var smooth = pts.length >= 3 ? NoiseMath.catmullRomSpline(pts, 8, false) : pts;
    var sx = GW / CANVAS_W;
    var sy = GH / CANVAS_H;
    var baseWg = Math.max(1.8, widthCanvasPx * sx);
    var n = smooth.length;

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#ffffff';

    for (var i = 0; i < n - 1; i++) {
      var t = i / Math.max(1, n - 1);
      var wFactor = tapered ? (0.28 + 0.72 * Math.pow(t, 0.75)) : 0.88;

      // Natural estuary flare when approaching sea so river mouth opens cleanly into ocean!
      var gx = NoiseMath.clamp(Math.floor(smooth[i + 1].x * sx), 0, GW - 1);
      var gy = NoiseMath.clamp(Math.floor(smooth[i + 1].y * sy), 0, GH - 1);
      var localElev = elevGrid[gy * GW + gx];
      if (tapered && localElev < state.seaLevel + 0.038) {
        var mouthT = NoiseMath.clamp(1.0 - (localElev - state.seaLevel) / 0.038, 0, 1.35);
        wFactor *= (1.0 + mouthT * 0.52);
      }

      ctx.lineWidth = Math.max(1.3, baseWg * wFactor);
      ctx.beginPath();
      ctx.moveTo(smooth[i].x * sx, smooth[i].y * sy);
      ctx.lineTo(smooth[i + 1].x * sx, smooth[i + 1].y * sy);
      ctx.stroke();
    }
  }

  function rebuildRiverMask() {
    riverMaskCtx.clearRect(0, 0, GW, GH);
    if (!isLayerVisible('rivers') || state.rivers.length === 0) {
      riverAlpha.fill(0);
      return;
    }

    state.rivers.forEach(function (rv) {
      strokeRiverToMaskCtx(riverMaskCtx, rv.points, rv.widthPx || 8.0, rv.tapered !== false);
      if (Array.isArray(rv.branches)) {
        rv.branches.forEach(function (br) {
          strokeRiverToMaskCtx(riverMaskCtx, br, (rv.widthPx || 8.0) * 0.58, true);
        });
      }
    });

    var imgD = riverMaskCtx.getImageData(0, 0, GW, GH).data;
    for (var i = 0; i < CELL_COUNT; i++) {
      riverAlpha[i] = imgD[i * 4 + 3];
    }
  }

  /* --------------------------------------------------------------------------
   * 5. Empty Ocean Reset
   * -------------------------------------------------------------------------- */
  function resetToEmptyOcean(recordHistory) {
    if (recordHistory) pushUndoSnapshot();

    for (var y = 0; y < GH; y++) {
      var ny = y / GH;
      for (var x = 0; x < GW; x++) {
        var nx = x / GW;
        var idx = y * GW + x;

        var seabed = 0.17 + NoiseMath.fbm2D(nx * 2.4, ny * 2.4, { seed: 901, octaves: 4 }) * 0.035;
        elevGrid[idx] = seabed;
        biomeIdGrid[idx] = 1;
        waterBiomeIdGrid[idx] = 20;

        var lCol = sampleBiomeRGB(1, x, y);
        landR[idx] = lCol[0]; landG[idx] = lCol[1]; landB[idx] = lCol[2];

        var wCol = computeNaturalOceanRGB(x, y, state.oceanStyle);
        waterR[idx] = wCol[0]; waterG[idx] = wCol[1]; waterB[idx] = wCol[2];
      }
    }

    state.rivers = [];
    state.tectonicGuides = [];
    state.placedStamps = [];
    state.routes = [];
    state.labels = [];
    state.presetPins = [];
    state.presetPolygons = [];

    rebuildRiverMask();
    updateRasterRegion(0, 0, GW - 1, GH - 1);
    renderMainCanvas();
    updateLayerCountsUI();
    renderPinListUI();
    updateLandRatioUI();
  }

  /* --------------------------------------------------------------------------
   * 6. Unified Terrain & Water Pixel Shader (Dirty-Rect Optimized)
   *    - Treats Ocean AND River Channel as ONE continuous water mask!
   *    - Eliminates river-mouth border walls & ensures 100% theme consistency!
   * -------------------------------------------------------------------------- */
  function updateRasterRegion(minX, minY, maxX, maxY) {
    var PAD = 18;
    var x0 = NoiseMath.clamp(Math.floor(minX) - PAD, 0, GW - 1);
    var y0 = NoiseMath.clamp(Math.floor(minY) - PAD, 0, GH - 1);
    var x1 = NoiseMath.clamp(Math.ceil(maxX) + PAD, 0, GW - 1);
    var y1 = NoiseMath.clamp(Math.ceil(maxY) + PAD, 0, GH - 1);

    var cx0 = Math.max(0, x0 - 16);
    var cy0 = Math.max(0, y0 - 16);
    var cx1 = Math.min(GW - 1, x1 + 16);
    var cy1 = Math.min(GH - 1, y1 + 16);

    var sea = state.seaLevel;
    var showLand = isLayerVisible('landMask');
    var showWater = isLayerVisible('water');
    var showLandBrush = isLayerVisible('landBrush');
    var showHillshade = isLayerVisible('hillshade');
    var showRivers = isLayerVisible('rivers');
    var theme = state.theme;

    // Step A: 2-Pass Chamfer Distance on Unified Water/Land Mask
    // A pixel is Water if (elev < seaLevel) OR (riverAlpha >= 96)!
    var INF = 9999;
    for (var y = cy0; y <= cy1; y++) {
      var rowOff = y * GW;
      for (var x = cx0; x <= cx1; x++) {
        var idx = rowOff + x;
        var isOcean = !showLand || elevGrid[idx] < sea;
        var isRiver = showRivers && riverAlpha[idx] >= 96;
        var isLand = !isOcean && !isRiver;
        scratchShoreDist[idx] = isLand ? 0 : INF;
        scratchInlandDist[idx] = isLand ? INF : 0;
      }
    }

    for (var fy = cy0 + 1; fy <= cy1; fy++) {
      var rOff = fy * GW;
      var pOff = (fy - 1) * GW;
      for (var fx = cx0 + 1; fx < cx1; fx++) {
        var fi = rOff + fx;
        var sd = scratchShoreDist[fi];
        if (sd > 0) {
          var a = scratchShoreDist[fi - 1] + 3;
          var b = scratchShoreDist[pOff + fx] + 3;
          var c = scratchShoreDist[pOff + fx - 1] + 4;
          var d = scratchShoreDist[pOff + fx + 1] + 4;
          if (a < sd) sd = a;
          if (b < sd) sd = b;
          if (c < sd) sd = c;
          if (d < sd) sd = d;
          scratchShoreDist[fi] = sd;
        }
        var id = scratchInlandDist[fi];
        if (id > 0) {
          var ia = scratchInlandDist[fi - 1] + 3;
          var ib = scratchInlandDist[pOff + fx] + 3;
          var ic = scratchInlandDist[pOff + fx - 1] + 4;
          var id2 = scratchInlandDist[pOff + fx + 1] + 4;
          if (ia < id) id = ia;
          if (ib < id) id = ib;
          if (ic < id) id = ic;
          if (id2 < id) id = id2;
          scratchInlandDist[fi] = id;
        }
      }
    }

    for (var by = cy1 - 1; by >= cy0; by--) {
      var brOff = by * GW;
      var bnOff = (by + 1) * GW;
      for (var bx = cx1 - 1; bx > cx0; bx--) {
        var bi = brOff + bx;
        var bsd = scratchShoreDist[bi];
        if (bsd > 0) {
          var ba = scratchShoreDist[bi + 1] + 3;
          var bb = scratchShoreDist[bnOff + bx] + 3;
          var bc = scratchShoreDist[bnOff + bx + 1] + 4;
          var bd = scratchShoreDist[bnOff + bx - 1] + 4;
          if (ba < bsd) bsd = ba;
          if (bb < bsd) bsd = bb;
          if (bc < bsd) bsd = bc;
          if (bd < bsd) bsd = bd;
          scratchShoreDist[bi] = bsd;
        }
        var bid = scratchInlandDist[bi];
        if (bid > 0) {
          var bia = scratchInlandDist[bi + 1] + 3;
          var bib = scratchInlandDist[bnOff + bx] + 3;
          var bic = scratchInlandDist[bnOff + bx + 1] + 4;
          var bid2 = scratchInlandDist[bnOff + bx - 1] + 4;
          if (bia < bid) bid = bia;
          if (bib < bid) bid = bib;
          if (bic < bid) bid = bic;
          if (bid2 < bid) bid = bid2;
          scratchInlandDist[bi] = bid;
        }
      }
    }

    // Step B: Sunlight Vector
    var sunRad = (state.sunAzimuthDeg * Math.PI) / 180;
    var lx = Math.cos(sunRad) * 0.78;
    var ly = Math.sin(sunRad) * 0.78;
    var lz = 0.62;
    var hillAmt = showHillshade ? state.hillshadeStrength : 0;

    // Step C: Shade Pixels
    for (var py = y0; py <= y1; py++) {
      var row = py * GW;
      var yPrev = Math.max(0, py - 1) * GW;
      var yNext = Math.min(GH - 1, py + 1) * GW;

      for (var px = x0; px <= x1; px++) {
        var cell = row + px;
        var pOff4 = cell * 4;
        var elev = elevGrid[cell];
        var rCov = showRivers ? riverAlpha[cell] : 0;
        var isOcean = !showLand || elev < sea;
        var isRiverChannel = !isOcean && rCov >= 96;
        var isLandCell = !isOcean && !isRiverChannel;

        var outR, outG, outB;

        if (!isLandCell) {
          // ==================== UNIFIED OCEAN + RIVER WATER PIXEL ====================
          if (!showWater) {
            outR = 16; outG = 20; outB = 28;
          } else {
            var depth = isOcean ? NoiseMath.clamp((sea - elev) / Math.max(0.05, sea), 0, 1) : 0.0;
            var depthShade = 1.03 - depth * 0.24;
            outR = waterR[cell] * depthShade;
            outG = waterG[cell] * depthShade;
            outB = waterB[cell] * depthShade;

            var sDist = scratchShoreDist[cell] / 3.0;

            // 1. Shallow Glow (applies seamlessly to coastal shelf AND river water!)
            if (state.shallowGlow && sDist > 0 && sDist < 15.0) {
              var glowT = 1.0 - sDist / 15.0;
              // Slightly softer glow inside inland rivers so rivers match coastal estuary water naturally
              var glowMax = isRiverChannel ? 0.52 : 0.58;
              glowT = glowT * glowT * glowMax;
              outR = outR * (1 - glowT) + 114 * glowT;
              outG = outG * (1 - glowT) + 166 * glowT;
              outB = outB * (1 - glowT) + 162 * glowT;
            }

            // 2. Ocean Shoreline Wave Ripples (only in open ocean/lakes where sDist > 2.2)
            if (isOcean && state.shoreRipples && sDist > 2.0 && sDist < 12.6) {
              var waveBreak = NoiseMath.simplex2D(px * 0.085, py * 0.085, 303);
              if (waveBreak > -0.25) {
                var ring1 = Math.abs(sDist - 3.7) < 0.44;
                var ring2 = Math.abs(sDist - 7.5) < 0.40 && waveBreak > -0.02;
                var ring3 = Math.abs(sDist - 11.4) < 0.38 && waveBreak > 0.20;
                if (ring1 || ring2 || ring3) {
                  var rAlpha = ring1 ? 0.30 : ring2 ? 0.20 : 0.12;
                  if (theme === 'ink') {
                    outR = outR * (1 - rAlpha * 1.6) + 40 * (rAlpha * 1.6);
                    outG = outR; outB = outR;
                  } else {
                    outR = outR * (1 - rAlpha) + 214 * rAlpha;
                    outG = outG * (1 - rAlpha) + 232 * rAlpha;
                    outB = outB * (1 - rAlpha) + 230 * rAlpha;
                  }
                }
              }
            }

            // 3. Continuous Coastline + Riverbank Ink Outline (NO line across river mouth!)
            if (sDist > 0 && sDist <= 1.36) {
              var edgeMix = sDist <= 1.02 ? 0.85 : 0.42;
              if (isRiverChannel) edgeMix *= 0.82; //Slightly softer inland riverbank
              outR = outR * (1 - edgeMix) + 24 * edgeMix;
              outG = outG * (1 - edgeMix) + 28 * edgeMix;
              outB = outB * (1 - edgeMix) + 32 * edgeMix;
            }
          }
        } else {
          // ==================== LAND / MOUNTAIN PIXEL ====================
          var relH = (elev - sea) / Math.max(0.05, 1.0 - sea);
          var inDist = scratchInlandDist[cell] / 3.0;

          if (showLandBrush) {
            outR = landR[cell]; outG = landG[cell]; outB = landB[cell];
          } else {
            outR = 148; outG = 154; outB = 96;
          }

          // Coastal sand margin (only near ocean coast where elevation is very low, not high mountain streams)
          if (inDist <= 2.2 && relH < 0.065 && rCov === 0) {
            var beachT = (1.0 - inDist / 2.2) * (1.0 - relH / 0.065) * 0.45;
            outR = outR * (1 - beachT) + 208 * beachT;
            outG = outG * (1 - beachT) + 188 * beachT;
            outB = outB * (1 - beachT) + 138 * beachT;
          }

          // Elevation Gradient, Craggy Rock, Snow & 2.5D Hillshade
          var xPrev = Math.max(0, px - 1);
          var xNext = Math.min(GW - 1, px + 1);
          var dzdx = (elevGrid[row + xNext] - elevGrid[row + xPrev]) * 26.0;
          var dzdy = (elevGrid[yNext + px] - elevGrid[yPrev + px]) * 26.0;
          var slope = Math.hypot(dzdx, dzdy);

          if (relH > 0.28 || slope > 0.65) {
            var rockT = NoiseMath.clamp(Math.max((relH - 0.28) * 1.9, (slope - 0.65) * 0.55), 0, 0.86);
            outR = outR * (1 - rockT) + 128 * rockT;
            outG = outG * (1 - rockT) + 120 * rockT;
            outB = outB * (1 - rockT) + 112 * rockT;
          }

          if (relH > 0.64) {
            var snowNoise = NoiseMath.simplex2D(px * 0.12, py * 0.12, 707) * 0.05;
            var snowT = NoiseMath.clamp((relH - 0.64 + snowNoise) * 3.1, 0, 0.94);
            outR = outR * (1 - snowT) + 242 * snowT;
            outG = outG * (1 - snowT) + 245 * snowT;
            outB = outB * (1 - snowT) + 249 * snowT;
          }

          if (hillAmt > 0.01) {
            var nx = -dzdx, ny = -dzdy, nz = 1.0;
            var invLen = 1.0 / Math.sqrt(nx * nx + ny * ny + nz * nz);
            var dot = (nx * lx + ny * ly + nz * lz) * invLen;
            var lightDelta = (dot - lz) * 1.65 * hillAmt;
            if (lightDelta >= 0) {
              outR += lightDelta * 135;
              outG += lightDelta * 126;
              outB += lightDelta * 102;
            } else {
              var sh = -lightDelta;
              outR *= (1 - sh * 0.72);
              outG *= (1 - sh * 0.68);
              outB *= (1 - sh * 0.58);
            }
          }

          // Anti-aliased soft edge for narrow upstream river creeks (0 < rCov < 96)
          if (rCov > 8) {
            var aaMix = (rCov / 96.0) * 0.68;
            var wSampleR = waterR[cell] * 0.75 + 70 * 0.25;
            var wSampleG = waterG[cell] * 0.75 + 115 * 0.25;
            var wSampleB = waterB[cell] * 0.75 + 120 * 0.25;
            outR = outR * (1 - aaMix) + wSampleR * aaMix;
            outG = outG * (1 - aaMix) + wSampleG * aaMix;
            outB = outB * (1 - aaMix) + wSampleB * aaMix;
          }
        }

        // Step D: Unified Theme Grading (Ocean & Rivers receive 100% identical grading!)
        if (theme === 'parchment') {
          var lumP = 0.299 * outR + 0.587 * outG + 0.114 * outB;
          if (!isLandCell) {
            // Warm antique sepia water for BOTH ocean and rivers!
            outR = lumP * 0.90 + 102;
            outG = lumP * 0.84 + 84;
            outB = lumP * 0.66 + 54;
            var sDistP = scratchShoreDist[cell] / 3.0;
            if (sDistP > 0 && sDistP <= 1.38) {
              outR = 64; outG = 48; outB = 32; // Dark sepia ink coast & riverbank
            }
          } else {
            outR = outR * 0.36 + (lumP * 0.95 + 88) * 0.64;
            outG = outG * 0.34 + (lumP * 0.86 + 68) * 0.66;
            outB = outB * 0.26 + (lumP * 0.66 + 38) * 0.74;
            if (rCov > 18) {
              var pMix = (rCov / 96.0) * 0.65;
              outR = outR * (1 - pMix) + 86 * pMix;
              outG = outG * (1 - pMix) + 68 * pMix;
              outB = outB * (1 - pMix) + 46 * pMix;
            }
          }
        } else if (theme === 'ink') {
          var sDistInk = scratchShoreDist[cell] / 3.0;
          if (!isLandCell) {
            // Clean white paper interior for BOTH ocean and rivers, with crisp black ink shorelines/banks!
            var isBankOrCoast = sDistInk > 0 && sDistInk <= 1.48;
            outR = isBankOrCoast ? 20 : 238;
            outG = isBankOrCoast ? 22 : 240;
            outB = isBankOrCoast ? 26 : 244;
          } else {
            var lumI = 0.299 * outR + 0.587 * outG + 0.114 * outB;
            var paper = NoiseMath.clamp(196 + (lumI - 115) * 0.52, 136, 252);
            if (rCov > 20) {
              var iMix = (rCov / 96.0) * 0.78;
              paper = paper * (1 - iMix) + 28 * iMix;
            }
            outR = paper; outG = paper; outB = paper - 2;
          }
        }

        rasterPixels[pOff4] = outR < 0 ? 0 : outR > 255 ? 255 : outR;
        rasterPixels[pOff4 + 1] = outG < 0 ? 0 : outG > 255 ? 255 : outG;
        rasterPixels[pOff4 + 2] = outB < 0 ? 0 : outB > 255 ? 255 : outB;
        rasterPixels[pOff4 + 3] = 255;
      }
    }

    rasterCtx.putImageData(rasterImgData, 0, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
  }

  /* --------------------------------------------------------------------------
   * 7. Composite Scene Renderer (Stamps, Routes, Curved Labels, Compass & Frame)
   * -------------------------------------------------------------------------- */
  function getFontSpec(preset, pxSize) {
    if (preset === 'empire') return '700 ' + pxSize + 'px Georgia, "Batang", "Nanum Myeongjo", serif';
    if (preset === 'sea') return 'italic 600 ' + pxSize + 'px Georgia, "Batang", serif';
    return '700 ' + pxSize + 'px "Pretendard", "Malgun Gothic", sans-serif';
  }

  function drawCompassRose(ctx, cx, cy, radius, theme) {
    ctx.save();
    ctx.translate(cx, cy);
    var dark = theme === 'ink' ? '#0f172a' : '#2c2216';
    var gold = theme === 'ink' ? '#ffffff' : '#e5c17b';
    var mid = theme === 'ink' ? '#94a3b8' : '#8c7248';

    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.78, 0, Math.PI * 2);
    ctx.strokeStyle = dark;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    for (var i = 0; i < 8; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 4);
      var len = i % 2 === 0 ? radius : radius * 0.62;
      var wid = i % 2 === 0 ? radius * 0.18 : radius * 0.12;

      ctx.beginPath();
      ctx.moveTo(0, -len);
      ctx.lineTo(wid, 0);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fillStyle = dark;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(0, -len);
      ctx.lineTo(-wid, 0);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fillStyle = i === 0 ? (theme === 'ink' ? '#475569' : '#c2410c') : gold;
      ctx.fill();
      ctx.strokeStyle = dark;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }

    ctx.font = '700 ' + Math.round(radius * 0.34) + 'px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = theme === 'ink' ? '#0f172a' : '#fef3c7';
    ctx.strokeStyle = dark;
    ctx.lineWidth = 2.5;
    ctx.strokeText('N', 0, -radius * 1.12);
    ctx.fillText('N', 0, -radius * 1.12);
    ctx.fillStyle = mid;
    ctx.restore();
  }

  function renderScene(ctx, outW, outH, includeEditorGizmos, forWorldStudio) {
    var sx = outW / CANVAS_W;
    var sy = outH / CANVAS_H;
    var theme = state.theme;

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // 1. Unified Terrain + Ocean + Seamless Rivers Base
    ctx.drawImage(rasterCanvas, 0, 0, outW, outH);

    // 2. Graticule Grid Layer (Excluded when baking WorldStudio PNG since WorldStudio has its own Grid overlay toggle!)
    if (!forWorldStudio && isLayerVisible('grid')) {
      ctx.save();
      ctx.strokeStyle = theme === 'ink' ? 'rgba(15,23,42,0.18)' : 'rgba(226,232,240,0.14)';
      ctx.lineWidth = 1 * sx;
      for (var c = 1; c < 8; c++) {
        var gx = (outW / 8) * c;
        ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, outH); ctx.stroke();
      }
      for (var r = 1; r < 6; r++) {
        var gy = (outH / 6) * r;
        ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(outW, gy); ctx.stroke();
      }
      ctx.restore();
    }

    // 3. Routes, Trails, Sea Lanes & Borders Layer (M2)
    // Excluded when baking WorldStudio PNG because routes are sent as interactive vector zones (layer: "route")!
    if (!forWorldStudio && isLayerVisible('routes') && state.routes.length > 0) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      state.routes.forEach(function (rt) {
        if (!rt.points || rt.points.length < 2) return;
        var pts = rt.points.length >= 3 ? NoiseMath.catmullRomSpline(rt.points, 8, false) : rt.points;
        var w = (rt.widthPx || 3) * sx;

        if (rt.style === 'road') ctx.setLineDash([9 * sx, 6 * sx]);
        else if (rt.style === 'trail') ctx.setLineDash([2.5 * sx, 6 * sx]);
        else if (rt.style === 'sea') ctx.setLineDash([12 * sx, 5 * sx, 2.5 * sx, 5 * sx]);
        else ctx.setLineDash([]);

        var col = rt.color || '#fef3c7';
        if (theme === 'parchment') col = rt.style === 'border' ? '#7c2d12' : '#4a3723';
        else if (theme === 'ink') col = '#0f172a';

        // Casing outline for readability
        if (theme === 'color') {
          ctx.strokeStyle = 'rgba(15, 20, 28, 0.72)';
          ctx.lineWidth = w + 2.2 * sx;
          ctx.beginPath();
          pts.forEach(function (p, i) {
            if (i === 0) ctx.moveTo(p.x * sx, p.y * sy);
            else ctx.lineTo(p.x * sx, p.y * sy);
          });
          ctx.stroke();
        }

        ctx.strokeStyle = col;
        ctx.lineWidth = w;
        ctx.beginPath();
        pts.forEach(function (p, i) {
          if (i === 0) ctx.moveTo(p.x * sx, p.y * sy);
          else ctx.lineTo(p.x * sx, p.y * sy);
        });
        ctx.stroke();
      });
      ctx.setLineDash([]);
      ctx.restore();
    }

    // 4. Macro Stamps & Scatter Layer (M2 — Y-Sorted for natural 2.5D depth!)
    if (isLayerVisible('stamps') && state.placedStamps.length > 0) {
      ctx.save();
      ctx.scale(sx, sy);
      if (theme === 'parchment') {
        ctx.filter = 'sepia(0.58) saturate(0.75) contrast(1.04)';
      }
      var stampStyle = theme === 'ink' ? 'ink' : 'color';

      var indexed = state.placedStamps.map(function (s, idx) { return { s: s, idx: idx }; });
      indexed.sort(function (a, b) { return a.s.y - b.s.y; });

      indexed.forEach(function (entry) {
        var inst = entry.s;
        StampDB.drawStamp(ctx, inst.stampId, inst.x, inst.y, {
          width: inst.width,
          height: inst.height,
          keepHeight: inst.keepHeight,
          rotation: inst.rotation,
          styleMode: stampStyle,
          shadow: theme === 'ink' ? { enabled: false } : { enabled: true, dx: 3, dy: 4, blur: 4 }
        });

        if (includeEditorGizmos && state.activeTool === 'stamp' && state.stamp.selectedInstanceIndex === entry.idx) {
          ctx.save();
          ctx.filter = 'none';
          ctx.strokeStyle = '#f5b942';
          ctx.lineWidth = 2;
          ctx.setLineDash([5, 4]);
          ctx.strokeRect(inst.x - inst.width * 0.55, inst.y - inst.height * 0.55, inst.width * 1.1, inst.height * 1.1);
          ctx.restore();
        }
      });
      ctx.filter = 'none';
      ctx.restore();
    }

    // 5. Curved Text & Point Labels + Editor Gizmos (M2)
    if (isLayerVisible('labels')) {
      ctx.save();
      ctx.scale(sx, sy);

      // Polygons preview
      if (includeEditorGizmos && state.presetPolygons.length > 0) {
        state.presetPolygons.forEach(function (poly) {
          if (!poly.points || poly.points.length < 3) return;
          var pCol = poly.color || '#f5b942';
          ctx.beginPath();
          poly.points.forEach(function (pt, idx) {
            var px = pt[0] * CANVAS_W, py = pt[1] * CANVAS_H;
            if (idx === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          });
          ctx.closePath();
          ctx.save();
          ctx.globalAlpha = 0.22;
          ctx.fillStyle = pCol;
          ctx.fill();
          ctx.globalAlpha = 0.88;
          ctx.setLineDash([7, 5]);
          ctx.strokeStyle = pCol;
          ctx.lineWidth = 2.2;
          ctx.stroke();
          ctx.restore();
        });
      }

      // Labels (Exported onto map!)
      var defaultFillCol = theme === 'ink' ? '#0f172a' : theme === 'parchment' ? '#2c1e11' : '#fef3c7';
      var haloCol = theme === 'ink' ? 'rgba(255,255,255,0.92)' : theme === 'parchment' ? 'rgba(235,220,190,0.88)' : 'rgba(12, 17, 26, 0.88)';

      state.labels.forEach(function (lb) {
        if (!lb.text) return;
        var fillCol = theme === 'color' ? (lb.color || defaultFillCol) : defaultFillCol;
        if (lb.mode === 'curved' && lb.points && lb.points.length >= 2) {
          var fam = lb.fontPreset === 'city' ? '"Pretendard", "Malgun Gothic", sans-serif' : 'Georgia, "Batang", serif';
          var wt = lb.fontPreset === 'sea' ? 'italic 600' : '700';
          NoiseMath.drawCurvedText(ctx, lb.text, lb.points, {
            fontSize: lb.fontSize || 28,
            fontFamily: fam,
            fontWeight: wt,
            letterSpacing: lb.letterSpacing !== undefined ? lb.letterSpacing : 5,
            fillStyle: fillCol,
            strokeStyle: haloCol,
            lineWidth: Math.max(3.5, (lb.fontSize || 28) * 0.18)
          });
        } else if (lb.points && lb.points[0]) {
          var p0 = lb.points[0];
          ctx.save();
          ctx.font = getFontSpec(lb.fontPreset, lb.fontSize || 22);
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.lineJoin = 'round';
          ctx.lineWidth = Math.max(3, (lb.fontSize || 22) * 0.18);
          ctx.strokeStyle = haloCol;
          ctx.strokeText(lb.text, p0.x, p0.y);
          ctx.fillStyle = fillCol;
          ctx.fillText(lb.text, p0.x, p0.y);
          ctx.restore();
        }
      });

      // Editor Portal & Landmark Pin Markers
      if (includeEditorGizmos && state.presetPins.length > 0) {
        state.presetPins.forEach(function (pin, pIdx) {
          var px = pin.x * CANVAS_W;
          var py = pin.y * CANVAS_H;
          var isPortal = pin.pinType === 'portal';

          // Show linked sub-region territory box subtly when Pin tool is active
          if (isPortal && pin.cropRect && state.activeTool === 'pin') {
            ctx.save();
            ctx.strokeStyle = 'rgba(245, 185, 66, 0.65)';
            ctx.fillStyle = 'rgba(245, 185, 66, 0.08)';
            ctx.lineWidth = 1.6;
            ctx.setLineDash([5, 4]);
            var rx = pin.cropRect.x * CANVAS_W, ry = pin.cropRect.y * CANVAS_H;
            var rw = pin.cropRect.w * CANVAS_W, rh = pin.cropRect.h * CANVAS_H;
            ctx.fillRect(rx, ry, rw, rh);
            ctx.strokeRect(rx, ry, rw, rh);
            ctx.restore();
          }

          if (isPortal) {
            // Outer glowing portal ring
            ctx.beginPath();
            ctx.arc(px, py, 13.5, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(245, 158, 11, 0.24)';
            ctx.fill();
            ctx.lineWidth = 2;
            ctx.strokeStyle = '#fcd34d';
            ctx.stroke();
          }

          ctx.beginPath();
          ctx.arc(px, py, 8.5, 0, Math.PI * 2);
          ctx.fillStyle = isPortal ? '#f59e0b' : '#3b82f6';
          ctx.fill();
          ctx.lineWidth = 2.2;
          ctx.strokeStyle = '#ffffff';
          ctx.stroke();

          var badgePrefix = isPortal ? '🌀 ' : '';
          ctx.font = '700 12.5px "Pretendard", sans-serif';
          ctx.textAlign = 'center';
          ctx.lineWidth = 3.8;
          ctx.strokeStyle = 'rgba(10, 14, 22, 0.92)';
          ctx.strokeText(badgePrefix + pin.name, px, py - 17);
          ctx.fillStyle = isPortal ? '#fde68a' : '#f8fafc';
          ctx.fillText(badgePrefix + pin.name, px, py - 17);
        });
      }

      ctx.restore();
    }

    // 6. Tectonic Guide Overlay (Editor-only)
    if (includeEditorGizmos && isLayerVisible('tectonics') && state.tectonicGuides.length > 0) {
      ctx.save();
      ctx.setLineDash([8 * sx, 6 * sx]);
      ctx.lineWidth = 2.2 * sx;
      state.tectonicGuides.forEach(function (tg) {
        if (!tg.points || tg.points.length < 2) return;
        ctx.strokeStyle = tg.type === 'convergent' ? 'rgba(245, 185, 66, 0.78)' : 'rgba(56, 189, 248, 0.78)';
        ctx.beginPath();
        tg.points.forEach(function (pt, i) {
          if (i === 0) ctx.moveTo(pt.x * sx, pt.y * sy);
          else ctx.lineTo(pt.x * sx, pt.y * sy);
        });
        ctx.stroke();
      });
      ctx.restore();
    }

    // 7. Decorative Atlas Border & Compass Rose
    if (state.mapFrame) {
      var pad = 10 * sx;
      ctx.strokeStyle = theme === 'ink' ? '#0f172a' : '#d6c39b';
      ctx.lineWidth = 6 * sx;
      ctx.strokeRect(pad * 0.5, pad * 0.5, outW - pad, outH - pad);
      ctx.strokeStyle = '#181e26';
      ctx.lineWidth = 1.6 * sx;
      ctx.strokeRect(pad, pad, outW - pad * 2, outH - pad * 2);

      drawCompassRose(ctx, outW - 68 * sx, outH - 68 * sy, 36 * sx, theme);
    }

    ctx.restore();
  }

  function renderMainCanvas() {
    renderScene(mainCtx, CANVAS_W, CANVAS_H, true);
    if (_bootReady && typeof scheduleAutoSave === 'function') {
      scheduleAutoSave();
    }
  }

  /* --------------------------------------------------------------------------
   * 8. Terrain, Stamp, Route & Label Operations
   * -------------------------------------------------------------------------- */
  var strokeSeed = 1337;

  function applyLandMaskDab(wx, wy) {
    if (isLayerLocked('landMask')) return;
    var cx = (wx / CANVAS_W) * GW;
    var cy = (wy / CANVAS_H) * GH;
    var radG = Math.max(2, (state.brushRadiusPx / CANVAS_W) * GW);
    var isAdd = state.land.action === 'add';
    var rough = state.land.roughness / 10.0;
    var margin = Math.ceil(radG * (1.0 + rough * 0.55)) + 2;

    var x0 = Math.max(0, Math.floor(cx - margin));
    var y0 = Math.max(0, Math.floor(cy - margin));
    var x1 = Math.min(GW - 1, Math.ceil(cx + margin));
    var y1 = Math.min(GH - 1, Math.ceil(cy + margin));
    var sea = state.seaLevel;

    for (var y = y0; y <= y1; y++) {
      var dy = y - cy;
      for (var x = x0; x <= x1; x++) {
        var dx = x - cx;
        var dist = Math.hypot(dx, dy);

        var effRad = radG;
        if (state.land.shape === 'rough' && rough > 0.01) {
          var n1 = NoiseMath.fbm2D(x * 0.055, y * 0.055, { seed: strokeSeed, octaves: 4 });
          var n2 = NoiseMath.simplex2D(x * 0.16, y * 0.16, strokeSeed + 71);
          effRad = radG * Math.max(0.18, 1.0 + (n1 * 0.72 + n2 * 0.28) * rough * 0.58);
        }
        if (dist > effRad) continue;

        var idx = y * GW + x;
        var edgeT = 1.0 - dist / effRad;
        var falloff = state.land.smooth ? NoiseMath.smoothstep(0.0, 0.42, edgeT) : 1.0;

        if (isAdd) {
          var micro = (NoiseMath.simplex2D(x * 0.04, y * 0.04, 404) * 0.5 + 0.5) * 0.045;
          var targetLand = sea + 0.045 + micro + falloff * 0.035;
          if (elevGrid[idx] < targetLand) {
            elevGrid[idx] = NoiseMath.lerp(elevGrid[idx], targetLand, Math.min(1, falloff * 0.88 + 0.12));
          }
        } else {
          var targetSea = sea - 0.07 - falloff * 0.12;
          if (elevGrid[idx] > targetSea) {
            elevGrid[idx] = NoiseMath.lerp(elevGrid[idx], targetSea, Math.min(1, falloff * 0.88 + 0.12));
          }
        }
      }
    }

    updateRasterRegion(x0, y0, x1, y1);
    renderMainCanvas();
  }

  function applyPolygonLassoLand(points) {
    if (!points || points.length < 3 || isLayerLocked('landMask')) return;
    pushUndoSnapshot();
    var polyG = points.map(function (p) { return { x: (p.x / CANVAS_W) * GW, y: (p.y / CANVAS_H) * GH }; });
    var minX = GW - 1, minY = GH - 1, maxX = 0, maxY = 0;
    polyG.forEach(function (p) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    });

    var pad = 16;
    var x0 = Math.max(0, Math.floor(minX - pad));
    var y0 = Math.max(0, Math.floor(minY - pad));
    var x1 = Math.min(GW - 1, Math.ceil(maxX + pad));
    var y1 = Math.min(GH - 1, Math.ceil(maxY + pad));
    var isAdd = state.land.action === 'add';
    var rough = state.land.roughness / 10.0;
    var sea = state.seaLevel;

    for (var y = y0; y <= y1; y++) {
      for (var x = x0; x <= x1; x++) {
        var jx = x, jy = y;
        if (rough > 0.02) {
          jx += NoiseMath.fbm2D(x * 0.06, y * 0.06, { seed: strokeSeed, octaves: 3 }) * rough * 11.0;
          jy += NoiseMath.fbm2D(x * 0.06 + 19, y * 0.06 - 13, { seed: strokeSeed + 9, octaves: 3 }) * rough * 11.0;
        }
        if (NoiseMath.pointInPolygon(jx, jy, polyG)) {
          var idx = y * GW + x;
          var micro = (NoiseMath.simplex2D(x * 0.04, y * 0.04, 512) * 0.5 + 0.5) * 0.05;
          elevGrid[idx] = isAdd ? (sea + 0.065 + micro) : (sea - 0.14);
        }
      }
    }
    updateRasterRegion(x0, y0, x1, y1);
    renderMainCanvas();
    updateLandRatioUI();
  }

  function applySculptDab(wx, wy) {
    var cx = (wx / CANVAS_W) * GW;
    var cy = (wy / CANVAS_H) * GH;
    var radG = Math.max(3, (state.brushRadiusPx / CANVAS_W) * GW);
    var x0 = Math.max(1, Math.floor(cx - radG - 2));
    var y0 = Math.max(1, Math.floor(cy - radG - 2));
    var x1 = Math.min(GW - 2, Math.ceil(cx + radG + 2));
    var y1 = Math.min(GH - 2, Math.ceil(cy + radG + 2));

    var mode = state.sculpt.mode;
    var str = state.sculpt.strength * 0.055;
    var ridgeMix = state.sculpt.ridgeDetail;
    var keepCoast = state.keepShape;
    var sea = state.seaLevel;

    if (mode === 'smooth') {
      var cw = x1 - x0 + 3;
      var copy = new Float32Array(cw * (y1 - y0 + 3));
      for (var sy = y0 - 1; sy <= y1 + 1; sy++) {
        for (var sx = x0 - 1; sx <= x1 + 1; sx++) {
          copy[(sy - (y0 - 1)) * cw + (sx - (x0 - 1))] = elevGrid[sy * GW + sx];
        }
      }
      for (var y = y0; y <= y1; y++) {
        for (var x = x0; x <= x1; x++) {
          var d = Math.hypot(x - cx, y - cy);
          if (d > radG) continue;
          var idx = y * GW + x;
          var wasLand = elevGrid[idx] >= sea;
          var lx = x - (x0 - 1), ly = y - (y0 - 1);
          var avg = (copy[ly * cw + lx] * 2 + copy[ly * cw + lx - 1] + copy[ly * cw + lx + 1] + copy[(ly - 1) * cw + lx] + copy[(ly + 1) * cw + lx]) / 6.0;
          var nextE = NoiseMath.lerp(elevGrid[idx], avg, (1 - d / radG) * state.sculpt.strength * 0.55);
          if (keepCoast) nextE = wasLand ? Math.max(sea + 0.005, nextE) : Math.min(sea - 0.005, nextE);
          elevGrid[idx] = nextE;
        }
      }
    } else {
      for (var py = y0; py <= y1; py++) {
        for (var px = x0; px <= x1; px++) {
          var dist = Math.hypot(px - cx, py - cy);
          if (dist > radG) continue;
          var cell = py * GW + px;
          var isLand = elevGrid[cell] >= sea;
          if (keepCoast && !isLand) continue;

          var u = dist / radG;
          var fall = Math.cos(u * Math.PI * 0.5);
          fall *= fall;

          if (mode === 'raise') {
            var ridge = NoiseMath.ridged2D(px * 0.055, py * 0.055, { seed: strokeSeed, octaves: 4 });
            var factor = NoiseMath.lerp(1.0, 0.35 + ridge * 1.15, ridgeMix);
            elevGrid[cell] = NoiseMath.clamp(elevGrid[cell] + str * fall * factor, 0.02, 0.99);
          } else if (mode === 'lower') {
            var nextVal = elevGrid[cell] - str * fall;
            if (keepCoast) nextVal = Math.max(sea + 0.006, nextVal);
            elevGrid[cell] = NoiseMath.clamp(nextVal, 0.02, 0.99);
          } else if (mode === 'volcano') {
            var cone = u < 0.24
              ? 0.78 - Math.pow(1.0 - u / 0.24, 2) * 0.42
              : Math.pow(Math.max(0, 1.0 - (u - 0.24) / 0.76), 1.55) * 0.78;
            var targetVolc = sea + 0.50 * cone;
            elevGrid[cell] = NoiseMath.clamp(Math.max(elevGrid[cell], NoiseMath.lerp(elevGrid[cell], targetVolc, state.sculpt.strength * 0.42)), 0.02, 0.99);
            if (u < 0.36) {
              biomeIdGrid[cell] = 8;
              var ash = sampleBiomeRGB(8, px, py);
              landR[cell] = ash[0]; landG[cell] = ash[1]; landB[cell] = ash[2];
            }
          }
        }
      }
    }

    updateRasterRegion(x0, y0, x1, y1);
    renderMainCanvas();
  }

  function applyTectonicPolyline(points) {
    if (!points || points.length < 2) return;
    pushUndoSnapshot();

    var smoothCanvasPts = points.length >= 3 ? NoiseMath.catmullRomSpline(points, 8, false) : points;
    state.tectonicGuides.push({
      id: 'zon_tec_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
      type: state.tectonic.type,
      points: smoothCanvasPts
    });

    var gridPts = smoothCanvasPts.map(function (p) { return { x: (p.x / CANVAS_W) * GW, y: (p.y / CANVAS_H) * GH }; });
    var halfBandG = Math.max(8, (state.tectonic.widthPx / CANVAS_W) * GW);
    var minX = GW - 1, minY = GH - 1, maxX = 0, maxY = 0;
    gridPts.forEach(function (p) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    });

    var x0 = Math.max(0, Math.floor(minX - halfBandG - 6));
    var y0 = Math.max(0, Math.floor(minY - halfBandG - 6));
    var x1 = Math.min(GW - 1, Math.ceil(maxX + halfBandG + 6));
    var y1 = Math.min(GH - 1, Math.ceil(maxY + halfBandG + 6));

    var isConv = state.tectonic.type === 'convergent';
    var power = state.tectonic.power;
    var faultSeed = Math.floor(Math.random() * 90000) + 111;

    for (var y = y0; y <= y1; y++) {
      for (var x = x0; x <= x1; x++) {
        var wx = x + NoiseMath.simplex2D(x * 0.04, y * 0.04, faultSeed) * (halfBandG * 0.28);
        var wy = y + NoiseMath.simplex2D(x * 0.04 + 31, y * 0.04 - 17, faultSeed) * (halfBandG * 0.28);
        var dInfo = NoiseMath.distToPolyline(wx, wy, gridPts, false);
        if (dInfo.distance > halfBandG) continue;

        var idx = y * GW + x;
        var weight = NoiseMath.smoothstep(0, 1, 1.0 - dInfo.distance / halfBandG);
        var ridge = NoiseMath.ridged2D(x * 0.055, y * 0.055, { seed: faultSeed + 7, octaves: 5 });

        if (isConv) {
          var uplift = weight * power * (0.24 + ridge * 0.42);
          elevGrid[idx] = NoiseMath.clamp(Math.max(elevGrid[idx], state.seaLevel - 0.06) + uplift, 0.02, 0.99);
        } else {
          var drop = weight * power * (0.28 + (1.0 - ridge) * 0.22);
          elevGrid[idx] = NoiseMath.clamp(elevGrid[idx] - drop, 0.02, 0.99);
          if (elevGrid[idx] < state.seaLevel) {
            waterBiomeIdGrid[idx] = 22;
            var trenchCol = sampleBiomeRGB(22, x, y);
            waterR[idx] = trenchCol[0]; waterG[idx] = trenchCol[1]; waterB[idx] = trenchCol[2];
          }
        }
      }
    }

    updateRasterRegion(x0, y0, x1, y1);
    renderMainCanvas();
    updateLayerCountsUI();
    updateLandRatioUI();
  }

  function applyBiomeDab(wx, wy) {
    var isLandTarget = state.biome.target === 'land';
    if (isLandTarget && isLayerLocked('landBrush')) return;
    if (!isLandTarget && isLayerLocked('water')) return;

    var cx = (wx / CANVAS_W) * GW;
    var cy = (wy / CANVAS_H) * GH;
    var radG = Math.max(3, (state.brushRadiusPx / CANVAS_W) * GW);
    var x0 = Math.max(0, Math.floor(cx - radG - 1));
    var y0 = Math.max(0, Math.floor(cy - radG - 1));
    var x1 = Math.min(GW - 1, Math.ceil(cx + radG + 1));
    var y1 = Math.min(GH - 1, Math.ceil(cy + radG + 1));

    var bId = isLandTarget ? state.biome.selectedLandId : state.biome.selectedWaterId;
    var strength = state.biome.opacity * 0.35;
    var sea = state.seaLevel;

    for (var y = y0; y <= y1; y++) {
      for (var x = x0; x <= x1; x++) {
        var dist = Math.hypot(x - cx, y - cy);
        if (dist > radG) continue;
        var idx = y * GW + x;
        var isLand = elevGrid[idx] >= sea;
        if (isLandTarget !== isLand) continue;

        var edge = 1.0 - dist / radG;
        var alpha = NoiseMath.smoothstep(0, 0.65, edge) * strength;
        var col = (!isLandTarget && bId === 20)
          ? computeNaturalOceanRGB(x, y, state.oceanStyle)
          : sampleBiomeRGB(bId, x, y);

        if (isLandTarget) {
          if (edge > 0.35) biomeIdGrid[idx] = bId;
          landR[idx] = Math.round(NoiseMath.lerp(landR[idx], col[0], alpha));
          landG[idx] = Math.round(NoiseMath.lerp(landG[idx], col[1], alpha));
          landB[idx] = Math.round(NoiseMath.lerp(landB[idx], col[2], alpha));
        } else {
          if (edge > 0.35) waterBiomeIdGrid[idx] = bId;
          waterR[idx] = Math.round(NoiseMath.lerp(waterR[idx], col[0], alpha));
          waterG[idx] = Math.round(NoiseMath.lerp(waterG[idx], col[1], alpha));
          waterB[idx] = Math.round(NoiseMath.lerp(waterB[idx], col[2], alpha));
        }
      }
    }

    updateRasterRegion(x0, y0, x1, y1);
    renderMainCanvas();
  }

  function applyAutoClimateColoring() {
    pushUndoSnapshot();
    var sea = state.seaLevel;
    for (var y = 0; y < GH; y++) {
      var lat = Math.abs((y / GH) * 2.0 - 1.0);
      var moisture = 0.75;
      for (var x = 0; x < GW; x++) {
        var idx = y * GW + x;
        var e = elevGrid[idx];
        if (e < sea) {
          moisture = Math.min(1.0, moisture + 0.018);
          continue;
        }
        var relH = (e - sea) / (1.0 - sea);
        moisture = Math.max(0.05, moisture - 0.0025 - relH * 0.022);
        var temp = (1.0 - lat * 0.92) - relH * 0.45 + NoiseMath.simplex2D(x * 0.02, y * 0.02, 808) * 0.08;

        var chosenId = 1;
        if (temp < 0.18) chosenId = 10;
        else if (temp < 0.34) chosenId = moisture > 0.35 ? 4 : 9;
        else if (moisture < 0.22) chosenId = temp > 0.52 ? 6 : 7;
        else if (moisture < 0.42) chosenId = 1;
        else if (temp > 0.64 && moisture > 0.56) chosenId = 5;
        else chosenId = 3;

        biomeIdGrid[idx] = chosenId;
        var col = sampleBiomeRGB(chosenId, x, y);
        landR[idx] = col[0]; landG[idx] = col[1]; landB[idx] = col[2];
      }
    }
    updateRasterRegion(0, 0, GW - 1, GH - 1);
    renderMainCanvas();
    showToast('위도 · 고도 · 비그늘 수분 기반 자동 기후 채색 완료!', 'success');
  }

  // Hydrology Solver (Now steps 2 cells BEYOND coastline into sea so mouth merges 100% cleanly!)
  function traceAutoRiverFromSpring(startWx, startWy) {
    var gx = (startWx / CANVAS_W) * GW;
    var gy = (startWy / CANVAS_H) * GH;
    var startIdx = Math.floor(gy) * GW + Math.floor(gx);

    if (elevGrid[startIdx] < state.seaLevel) {
      showToast('샘(발원지)은 바다 위가 아닌 육지·산맥 위에 찍어 주세요.', 'warn');
      return;
    }

    pushUndoSnapshot();
    var pts = [{ x: startWx, y: startWy }];
    var cx = gx, cy = gy, vx = 0, vy = 0;
    var meanderSeed = Math.floor(Math.random() * 50000) + 17;
    var reachedWater = false;

    for (var step = 0; step < 540; step++) {
      var ix = NoiseMath.clamp(Math.floor(cx), 2, GW - 3);
      var iy = NoiseMath.clamp(Math.floor(cy), 2, GH - 3);

      if (elevGrid[iy * GW + ix] < state.seaLevel) {
        // Advance slightly into the sea so the river mouth opens cleanly into ocean water!
        cx += vx * 2.5;
        cy += vy * 2.5;
        reachedWater = true;
        break;
      }

      var dzdx = (elevGrid[iy * GW + (ix + 2)] - elevGrid[iy * GW + (ix - 2)]) * 0.25;
      var dzdy = (elevGrid[(iy + 2) * GW + ix] - elevGrid[(iy - 2) * GW + ix]) * 0.25;
      var dirX = -dzdx, dirY = -dzdy;
      var gradLen = Math.hypot(dirX, dirY);

      if (gradLen > 1e-5) {
        dirX /= gradLen; dirY /= gradLen;
      } else {
        var bestAngle = Math.atan2(vy || 0.5, vx || 0.5);
        var lowestE = elevGrid[iy * GW + ix];
        for (var a = 0; a < 8; a++) {
          var ang = (a * Math.PI) / 4;
          var tx = NoiseMath.clamp(Math.round(cx + Math.cos(ang) * 14), 1, GW - 2);
          var ty = NoiseMath.clamp(Math.round(cy + Math.sin(ang) * 14), 1, GH - 2);
          if (elevGrid[ty * GW + tx] < lowestE) {
            lowestE = elevGrid[ty * GW + tx];
            bestAngle = ang;
          }
        }
        dirX = Math.cos(bestAngle); dirY = Math.sin(bestAngle);
      }

      var curl = NoiseMath.simplex2D(cx * 0.045, cy * 0.045, meanderSeed) * 0.50;
      var cosC = Math.cos(curl), sinC = Math.sin(curl);
      var mDirX = dirX * cosC - dirY * sinC;
      var mDirY = dirX * sinC + dirY * cosC;

      vx = vx * 0.64 + mDirX * 0.36;
      vy = vy * 0.64 + mDirY * 0.36;
      var vLen = Math.hypot(vx, vy) || 1;
      vx /= vLen; vy /= vLen;

      cx += vx * 2.4;
      cy += vy * 2.4;
      if (cx < 2 || cy < 2 || cx > GW - 3 || cy > GH - 3) break;

      if (step % 2 === 0) {
        pts.push({ x: (cx / GW) * CANVAS_W, y: (cy / GH) * CANVAS_H });
      }
    }

    pts.push({ x: (cx / GW) * CANVAS_W, y: (cy / GH) * CANVAS_H });
    if (pts.length < 3) {
      undoStack.pop();
      return;
    }

    var branches = [];
    if (reachedWater && state.river.autoDelta && pts.length >= 8) {
      var splitIdx = Math.max(2, pts.length - 5);
      var forkPt = pts[splitIdx];
      var endPt = pts[pts.length - 1];
      var dx = endPt.x - forkPt.x, dy = endPt.y - forkPt.y;
      var baseAng = Math.atan2(dy, dx);
      var dist = Math.max(26, Math.hypot(dx, dy));

      [-0.46, 0.48].forEach(function (spread) {
        var bAng = baseAng + spread;
        branches.push([
          { x: forkPt.x, y: forkPt.y },
          { x: forkPt.x + Math.cos(bAng * 0.5 + baseAng * 0.5) * dist * 0.58, y: forkPt.y + Math.sin(bAng * 0.5 + baseAng * 0.5) * dist * 0.58 },
          { x: forkPt.x + Math.cos(bAng) * dist * 1.18, y: forkPt.y + Math.sin(bAng) * dist * 1.18 }
        ]);
      });
    }

    state.rivers.push({
      id: 'rv-' + Date.now(),
      widthPx: state.river.widthPx,
      tapered: state.river.tapered,
      points: pts,
      branches: branches
    });

    rebuildRiverMask();
    updateRasterRegion(0, 0, GW - 1, GH - 1);
    renderMainCanvas();
    updateLayerCountsUI();
    showToast('해안 어귀와 자연스럽게 통합된 강줄기가 생성되었습니다!', 'success', 1700);
  }

  // Stamp Placement Helper (M2)
  function placeStampInstance(wx, wy, applyJitter) {
    if (isLayerLocked('stamps') || !isLayerVisible('stamps')) return;
    if (state.stamp.landOnly) {
      var gx = NoiseMath.clamp(Math.floor((wx / CANVAS_W) * GW), 0, GW - 1);
      var gy = NoiseMath.clamp(Math.floor((wy / CANVAS_H) * GH), 0, GH - 1);
      if (elevGrid[gy * GW + gx] < state.seaLevel) return;
    }

    var stamp = StampDB.resolveStamp(state.stamp.selectedStampId);
    if (!stamp) return;

    var baseSize = state.brushRadiusPx * (stamp.pack === 'CityConcepts' ? 1.85 : 1.15);
    var tf = StampDB.computeScatterTransform(stamp, baseSize, {
      scaleJitter: applyJitter ? state.stamp.scaleJitter : 0,
      rotationJitter: applyJitter ? state.stamp.rotationJitter : 0,
      keepHeight: state.stamp.keepHeight
    });

    state.placedStamps.push({
      stampId: stamp.id,
      x: wx,
      y: wy,
      width: tf.width,
      height: tf.height,
      rotation: tf.rotation,
      keepHeight: tf.keepHeight
    });
    state.stamp.selectedInstanceIndex = state.placedStamps.length - 1;
    renderMainCanvas();
    updateLayerCountsUI();
  }

  function findStampAt(wx, wy) {
    for (var i = state.placedStamps.length - 1; i >= 0; i--) {
      var st = state.placedStamps[i];
      if (Math.abs(wx - st.x) <= st.width * 0.5 && Math.abs(wy - st.y) <= st.height * 0.5) {
        return i;
      }
    }
    return -1;
  }

  function generateProceduralWorld(seed, preset, freq, octaves) {
    pushUndoSnapshot();

    // Compute continental noise at half-grid (400x300) and bilinearly upsample to 800x600
    // -> 4x faster (<150ms) with zero browser freeze!
    var hw = Math.floor(GW / 2);
    var hh = Math.floor(GH / 2);
    var lowElev = new Float32Array(hw * hh);
    var safeOct = Math.min(5, Math.max(2, octaves || 5));

    for (var ly = 0; ly < hh; ly++) {
      var ny = ly / (hh - 1);
      var dy = (ny - 0.5) * 2.0;
      for (var lx = 0; lx < hw; lx++) {
        var nx = lx / (hw - 1);
        var dx = (nx - 0.5) * 2.0;
        var h = NoiseMath.continentalHeight2D(nx, ny, { seed: seed, frequency: freq, octaves: safeOct });
        var radial = Math.hypot(dx * 0.92, dy * 1.05);

        if (preset === 'continent') {
          h = h * 0.85 + (1.0 - NoiseMath.smoothstep(0.25, 1.08, radial)) * 0.28 - NoiseMath.smoothstep(0.72, 1.15, radial) * 0.32;
        } else if (preset === 'archipelago') {
          h = h * 0.92 - 0.08 - NoiseMath.smoothstep(0.82, 1.2, radial) * 0.22;
        } else if (preset === 'twin') {
          var dLeft = Math.hypot((nx - 0.28) * 2.2, dy);
          var dRight = Math.hypot((nx - 0.72) * 2.2, dy);
          h = h * 0.74 + Math.max(1.0 - dLeft * 0.85, 1.0 - dRight * 0.85) * 0.28;
        } else if (preset === 'atoll') {
          h = h * 0.68 + (1.0 - Math.abs(radial - 0.54) * 2.2) * 0.30;
        }

        lowElev[ly * hw + lx] = NoiseMath.clamp(h, 0.04, 0.96);
      }
    }

    // Fast bilinear upsample + micro coastline detail without recomputing ocean wash
    for (var y = 0; y < GH; y++) {
      var fy = (y / (GH - 1)) * (hh - 1);
      var y0 = Math.floor(fy);
      var y1 = Math.min(hh - 1, y0 + 1);
      var wy = fy - y0;

      for (var x = 0; x < GW; x++) {
        var fx = (x / (GW - 1)) * (hw - 1);
        var x0 = Math.floor(fx);
        var x1 = Math.min(hw - 1, x0 + 1);
        var wx = fx - x0;

        var eTop = lowElev[y0 * hw + x0] * (1 - wx) + lowElev[y0 * hw + x1] * wx;
        var eBot = lowElev[y1 * hw + x0] * (1 - wx) + lowElev[y1 * hw + x1] * wx;
        var idx = y * GW + x;

        elevGrid[idx] = eTop * (1 - wy) + eBot * wy;
        biomeIdGrid[idx] = 1;
        waterBiomeIdGrid[idx] = 20;
        var lc = sampleBiomeRGB(1, x, y);
        landR[idx] = lc[0]; landG[idx] = lc[1]; landB[idx] = lc[2];
      }
    }

    rebuildRiverMask();
    updateRasterRegion(0, 0, GW - 1, GH - 1);
    renderMainCanvas();
    updateLandRatioUI();
    showToast('시드 #' + seed + ' 지형 초안 생성 완료!', 'success');
  }

  /* --------------------------------------------------------------------------
   * 9. Interactive Viewport, Draft Overlays & Pointer Dispatch
   * -------------------------------------------------------------------------- */
  var isPointerDrawing = false;
  var isDraggingStamp = false;
  var lastStampWorld = null;
  var activeStrokePoints = [];
  var splineRiverDraft = [];
  var routeDraft = [];
  var polygonDraft = [];
  var lastCursorWorld = { x: CANVAS_W * 0.5, y: CANVAS_H * 0.5, inside: false };

  function getRealKmForRadius(radiusCanvasPx) {
    var mapW = parseFloat(document.getElementById('scaleWidthInput').value) || 20000;
    var unit = document.getElementById('scaleUnitSelect').value || 'km';
    var diameterReal = (radiusCanvasPx * 2 / CANVAS_W) * mapW;
    return (diameterReal >= 100 ? Math.round(diameterReal).toLocaleString('ko-KR') : diameterReal.toFixed(1)) + ' ' + unit;
  }

  function renderCursorOverlay() {
    cursorCtx.clearRect(0, 0, CANVAS_W, CANVAS_H);

    // Active drag stroke (Lasso / Tectonic / Freehand River / Curved Text arc)
    if (activeStrokePoints.length > 1) {
      cursorCtx.save();
      cursorCtx.lineWidth = 2.5;
      cursorCtx.setLineDash([7, 5]);
      cursorCtx.strokeStyle = state.activeTool === 'label' ? '#fde68a' : '#f5b942';
      cursorCtx.beginPath();
      activeStrokePoints.forEach(function (p, i) {
        if (i === 0) cursorCtx.moveTo(p.x, p.y);
        else cursorCtx.lineTo(p.x, p.y);
      });
      if (state.activeTool === 'land' && state.land.shape === 'lasso') {
        cursorCtx.closePath();
        cursorCtx.fillStyle = state.land.action === 'add' ? 'rgba(245,185,66,0.15)' : 'rgba(239,68,68,0.16)';
        cursorCtx.fill();
      }
      cursorCtx.stroke();

      // Live Curved Text preview while dragging!
      if (state.activeTool === 'label' && state.label.mode === 'curved') {
        NoiseMath.drawCurvedText(cursorCtx, state.label.text || '지명', activeStrokePoints, {
          fontSize: state.label.fontSize,
          letterSpacing: state.label.letterSpacing,
          fillStyle: state.label.color || '#fef3c7',
          strokeStyle: 'rgba(15, 23, 42, 0.85)',
          lineWidth: 4
        });
      }
      cursorCtx.restore();
    }

    // Spline River Draft
    if (state.activeTool === 'river' && state.river.mode === 'spline' && splineRiverDraft.length > 0) {
      var rPts = splineRiverDraft.slice();
      if (lastCursorWorld.inside) rPts.push({ x: lastCursorWorld.x, y: lastCursorWorld.y });
      cursorCtx.save();
      cursorCtx.strokeStyle = '#38bdf8';
      cursorCtx.lineWidth = state.river.widthPx;
      cursorCtx.beginPath();
      rPts.forEach(function (p, i) { if (i === 0) cursorCtx.moveTo(p.x, p.y); else cursorCtx.lineTo(p.x, p.y); });
      cursorCtx.stroke();
      cursorCtx.restore();
    }

    // Route Draft
    if (state.activeTool === 'route' && routeDraft.length > 0) {
      var rtPts = routeDraft.slice();
      if (lastCursorWorld.inside) rtPts.push({ x: lastCursorWorld.x, y: lastCursorWorld.y });
      cursorCtx.save();
      cursorCtx.setLineDash([8, 5]);
      cursorCtx.strokeStyle = state.route.color || '#fef3c7';
      cursorCtx.lineWidth = state.route.widthPx;
      cursorCtx.beginPath();
      rtPts.forEach(function (p, i) { if (i === 0) cursorCtx.moveTo(p.x, p.y); else cursorCtx.lineTo(p.x, p.y); });
      cursorCtx.stroke();
      cursorCtx.restore();
    }

    // Polygon Draft
    if (state.activeTool === 'pin' && state.pinTool.mode === 'polygon' && polygonDraft.length > 0) {
      var pgPts = polygonDraft.slice();
      if (lastCursorWorld.inside) pgPts.push({ x: lastCursorWorld.x, y: lastCursorWorld.y });
      var pgCol = state.pinTool.polyColor || '#f5b942';
      cursorCtx.save();
      cursorCtx.beginPath();
      pgPts.forEach(function (p, i) { if (i === 0) cursorCtx.moveTo(p.x, p.y); else cursorCtx.lineTo(p.x, p.y); });
      cursorCtx.closePath();
      cursorCtx.globalAlpha = 0.22;
      cursorCtx.fillStyle = pgCol;
      cursorCtx.fill();
      cursorCtx.globalAlpha = 0.9;
      cursorCtx.setLineDash([6, 4]);
      cursorCtx.strokeStyle = pgCol;
      cursorCtx.lineWidth = 2;
      cursorCtx.stroke();
      cursorCtx.restore();
    }

    // Active Portal Sub-Region Designation Overlay on Continent Canvas
    if (isSelectingPortalCrop && portalCropRect) {
      var rx = portalCropRect.x * CANVAS_W;
      var ry = portalCropRect.y * CANVAS_H;
      var rw = portalCropRect.w * CANVAS_W;
      var rh = portalCropRect.h * CANVAS_H;
      cursorCtx.save();
      cursorCtx.fillStyle = 'rgba(5, 10, 18, 0.42)';
      cursorCtx.fillRect(0, 0, CANVAS_W, ry);
      cursorCtx.fillRect(0, ry + rh, CANVAS_W, CANVAS_H - (ry + rh));
      cursorCtx.fillRect(0, ry, rx, rh);
      cursorCtx.fillRect(rx + rw, ry, CANVAS_W - (rx + rw), rh);

      cursorCtx.strokeStyle = '#f5b942';
      cursorCtx.lineWidth = 3;
      cursorCtx.strokeRect(rx, ry, rw, rh);

      // Center pin preview inside crop box
      cursorCtx.beginPath();
      cursorCtx.arc(rx + rw * 0.5, ry + rh * 0.5, 8, 0, Math.PI * 2);
      cursorCtx.fillStyle = '#f59e0b';
      cursorCtx.fill();
      cursorCtx.lineWidth = 2;
      cursorCtx.strokeStyle = '#ffffff';
      cursorCtx.stroke();
      cursorCtx.restore();
      return;
    }

    // Highlight Hovered Portal Pin Ring
    if (hoveredPortalPin) {
      var hpx = hoveredPortalPin.x * CANVAS_W;
      var hpy = hoveredPortalPin.y * CANVAS_H;
      cursorCtx.save();
      cursorCtx.beginPath();
      cursorCtx.arc(hpx, hpy, 19, 0, Math.PI * 2);
      cursorCtx.strokeStyle = '#34d399';
      cursorCtx.lineWidth = 2.5;
      cursorCtx.setLineDash([5, 3]);
      cursorCtx.stroke();
      cursorCtx.restore();
    }

    // Live Brush Ring
    if (!lastCursorWorld.inside) return;
    var showRing = ['land', 'sculpt', 'tectonic', 'biome', 'stamp'].indexOf(state.activeTool) >= 0 ||
      (state.activeTool === 'river' && state.river.mode === 'lake');
    if (state.activeTool === 'land' && state.land.shape === 'lasso') showRing = false;
    if (state.activeTool === 'stamp' && state.stamp.mode === 'single') showRing = false;
    if (!showRing) return;

    var rad = state.activeTool === 'tectonic' ? state.tectonic.widthPx : state.brushRadiusPx;
    cursorCtx.save();
    cursorCtx.beginPath();
    cursorCtx.arc(lastCursorWorld.x, lastCursorWorld.y, rad, 0, Math.PI * 2);

    var ringCol = '#f5b942';
    if ((state.activeTool === 'land' && state.land.action === 'sub') ||
        (state.activeTool === 'river' && state.river.mode === 'lake')) {
      ringCol = '#f87171';
      cursorCtx.setLineDash([6, 4]);
    } else if (state.activeTool === 'biome' || state.activeTool === 'stamp') {
      ringCol = '#34d399';
    } else if (state.activeTool === 'sculpt') {
      ringCol = '#60a5fa';
    }

    cursorCtx.lineWidth = 2;
    cursorCtx.strokeStyle = 'rgba(0,0,0,0.65)';
    cursorCtx.stroke();
    cursorCtx.lineWidth = 1.5;
    cursorCtx.strokeStyle = ringCol;
    cursorCtx.stroke();
    cursorCtx.restore();
  }

  function finishSplineRiver() {
    if (splineRiverDraft.length >= 2) {
      pushUndoSnapshot();
      state.rivers.push({
        id: 'rv-' + Date.now(),
        widthPx: state.river.widthPx,
        tapered: state.river.tapered,
        points: splineRiverDraft.slice(),
        branches: []
      });
      splineRiverDraft = [];
      rebuildRiverMask();
      updateRasterRegion(0, 0, GW - 1, GH - 1);
      renderMainCanvas();
      renderCursorOverlay();
      updateLayerCountsUI();
      showToast('곡선 강줄기가 수면에 통합되었습니다.', 'success', 1400);
    } else {
      splineRiverDraft = [];
      renderCursorOverlay();
    }
  }

  function finishRouteDraft() {
    if (routeDraft.length >= 2) {
      pushUndoSnapshot();
      var rNameInput = document.getElementById('inputRouteName');
      var rName = (rNameInput && rNameInput.value.trim()) || ('이동 루트 #' + (state.routes.length + 1));
      state.routes.push({
        id: 'zon_rou_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
        name: rName,
        style: state.route.style,
        widthPx: state.route.widthPx,
        color: state.route.color,
        points: routeDraft.slice()
      });
      routeDraft = [];
      renderMainCanvas();
      renderCursorOverlay();
      updateLayerCountsUI();
      showToast('[' + rName + '] 경로가 추가되었습니다.', 'success', 1300);
    } else {
      routeDraft = [];
      renderCursorOverlay();
    }
  }

  function finishPolygonDraft() {
    if (polygonDraft.length >= 3) {
      pushUndoSnapshot();
      var layerType = state.pinTool.polyLayer || 'climate';
      var defaultLabel = layerType === 'territory' ? '세력권/영지' : '기후대 영역';
      var name = document.getElementById('inputPinName').value.trim() || (defaultLabel + ' #' + (state.presetPolygons.length + 1));
      state.presetPolygons.push({
        id: 'zon_' + layerType.slice(0, 3) + '_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
        name: name,
        layer: layerType,
        color: state.pinTool.polyColor || (layerType === 'territory' ? '#d4a853' : '#56b6c2'),
        points: polygonDraft.map(function (p) {
          return [Math.round((p.x / CANVAS_W) * 10000) / 10000, Math.round((p.y / CANVAS_H) * 10000) / 10000];
        })
      });
      polygonDraft = [];
      renderPinListUI();
      renderMainCanvas();
      renderCursorOverlay();
      showToast('[' + name + '] (' + (layerType === 'territory' ? '세력권' : '기후대') + ') 폴리곤 등록 완료!', 'success', 1400);
    } else {
      polygonDraft = [];
      renderCursorOverlay();
    }
  }

  /* --------------------------------------------------------------------------
   * 9b. Portal Pin <-> Dedicated Town Map Creation & Navigation Engine
   * -------------------------------------------------------------------------- */
  var pendingPortalDraft = null;       // { nx, ny, choice: 'flat' | 'terrain' }
  var isSelectingPortalCrop = false;
  var isDraggingPortalCrop = false;
  var portalCropLockAspect = false;
  var portalCropOrigin = null;
  var portalCropRect = null;           // { x, y, w, h } in normalized [0..1]
  var hoveredPortalPin = null;

  function findPortalPinAtWorld(wx, wy) {
    var hitRadius = Math.max(16, 18 / Math.max(0.35, viewportCtrl ? viewportCtrl.state.zoom : 1));
    for (var i = state.presetPins.length - 1; i >= 0; i--) {
      var p = state.presetPins[i];
      if (p.pinType !== 'portal') continue;
      var px = p.x * CANVAS_W, py = p.y * CANVAS_H;
      if (Math.hypot(wx - px, wy - py) <= hitRadius) return p;
    }
    return null;
  }

  function updatePortalCropBannerScale() {
    if (!portalCropRect) return;
    var pW = parseFloat(document.getElementById('scaleWidthInput').value) || 20000;
    var pH = parseFloat(document.getElementById('scaleHeightInput').value) || 15000;
    var pU = document.getElementById('scaleUnitSelect').value || 'km';
    var subW = pW * portalCropRect.w, subH = pH * portalCropRect.h;
    var label = (pU === 'km' && subW < 1.5)
      ? (Math.round(subW * 1000) + ' × ' + Math.round(subH * 1000) + ' m')
      : (subW.toFixed(1) + ' × ' + subH.toFixed(1) + ' ' + pU);
    document.getElementById('lblPortalCropScale').textContent = label;
  }

  function openPortalSetupModal(nx, ny) {
    pendingPortalDraft = { nx: nx, ny: ny, choice: 'flat' };
    var defaultName = document.getElementById('inputPinName').value.trim() || ('개척 마을 #' + (state.presetPins.length + 1));
    var defaultTag = document.getElementById('inputPinTag').value.trim() || '마을';
    document.getElementById('modalPortalName').value = defaultName;
    document.getElementById('modalPortalTag').value = defaultTag;
    setPortalModalChoice('flat');
    document.getElementById('portalModalBackdrop').classList.add('open');
  }

  function setPortalModalChoice(choice) {
    if (pendingPortalDraft) pendingPortalDraft.choice = choice;
    var isFlat = choice === 'flat';
    document.getElementById('btnChoicePortalFlat').classList.toggle('active', isFlat);
    document.getElementById('btnChoicePortalTerrain').classList.toggle('active', !isFlat);
    document.getElementById('portalFlatScaleRow').style.display = isFlat ? 'flex' : 'none';
    document.getElementById('portalTerrainHintRow').style.display = isFlat ? 'none' : 'block';
    document.getElementById('btnCreateFlatPortalStay').style.display = isFlat ? 'inline-flex' : 'none';
    document.getElementById('btnCreateFlatPortalGo').style.display = isFlat ? 'inline-flex' : 'none';
    document.getElementById('btnStartTerrainCropMode').style.display = isFlat ? 'none' : 'inline-flex';
  }

  async function navigateToPortalTown(pin) {
    if (!pin) return;
    if (!pin.portalId) {
      pin.portalId = 'portal_' + Date.now();
      if (AutoSave) {
        await AutoSave.save('portal_init_' + pin.portalId, {
          portalId: pin.portalId,
          title: pin.name || '포털 마을',
          initMode: 'flat',
          scale: { width: 500, height: 375, unit: 'm' }
        });
      }
    }
    await flushAutoSave();
    try {
      window.name = JSON.stringify({
        mapBuilderPortalHandoff: {
          portalId: pin.portalId,
          parentId: AUTOSAVE_KEY,
          title: pin.name || '포털 마을',
          initMode: pin.initMode || 'flat',
          scale: pin.subScale || { width: 500, height: 375, unit: 'm' }
        }
      });
    } catch (_) {}
    window.location.href = '../TownBuilder/town.html?portal=' + encodeURIComponent(pin.portalId) + '&parent=' + encodeURIComponent(AUTOSAVE_KEY);
  }

  async function createFlatPortalPin(jumpImmediately) {
    if (!pendingPortalDraft) return;
    pushUndoSnapshot();
    var portalId = 'portal_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    var name = document.getElementById('modalPortalName').value.trim() || '신규 마을';
    var tag = document.getElementById('modalPortalTag').value.trim() || '마을';
    var subScale = {
      width: parseFloat(document.getElementById('modalFlatW').value) || 500,
      height: parseFloat(document.getElementById('modalFlatH').value) || 375,
      unit: document.getElementById('modalFlatUnit').value || 'm'
    };

    if (AutoSave) {
      await AutoSave.save('portal_init_' + portalId, {
        portalId: portalId,
        title: name,
        initMode: 'flat',
        scale: subScale
      });
    }

    var newPin = {
      id: 'pin_' + portalId,
      portalId: portalId,
      targetMapId: 'town_portal_' + portalId,
      name: name,
      x: Math.round(pendingPortalDraft.nx * 10000) / 10000,
      y: Math.round(pendingPortalDraft.ny * 10000) / 10000,
      pinType: 'portal',
      tag: tag,
      tags: [tag],
      initMode: 'flat',
      subScale: subScale,
      createdAt: new Date().toISOString()
    };
    state.presetPins.push(newPin);
    document.getElementById('portalModalBackdrop').classList.remove('open');
    pendingPortalDraft = null;
    renderPinListUI();
    renderMainCanvas();
    updateLayerCountsUI();

    if (jumpImmediately) {
      await navigateToPortalTown(newPin);
    } else {
      showToast('🌀 [' + name + '] 포털 핀(빈 평지) 생성 완료! 핀을 클릭하면 타운 맵으로 이동합니다.', 'success', 2600);
    }
  }

  function enterPortalTerrainCropMode() {
    if (!pendingPortalDraft) return;
    document.getElementById('portalModalBackdrop').classList.remove('open');
    isSelectingPortalCrop = true;
    var defaultW = 0.05;
    var defaultH = 0.05;
    portalCropRect = {
      x: NoiseMath.clamp(pendingPortalDraft.nx - defaultW * 0.5, 0.01, 0.99 - defaultW),
      y: NoiseMath.clamp(pendingPortalDraft.ny - defaultH * 0.5, 0.01, 0.99 - defaultH),
      w: defaultW,
      h: defaultH
    };
    document.getElementById('portalCropBanner').style.display = 'flex';
    updatePortalCropBannerScale();
    renderCursorOverlay();
    showToast('대륙 위를 마우스로 드래그해 타운에 반영할 지형 범위를 지정하세요!', 'info', 2800);
  }

  function exitPortalTerrainCropMode() {
    isSelectingPortalCrop = false;
    isDraggingPortalCrop = false;
    portalCropRect = null;
    document.getElementById('portalCropBanner').style.display = 'none';
    renderCursorOverlay();
  }

  async function finalizeTerrainPortalPin(jumpImmediately) {
    if (!portalCropRect) return;
    pushUndoSnapshot();
    var portalId = 'portal_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    var name = (document.getElementById('modalPortalName').value || '').trim() || '지형 기반 거점';
    var tag = (document.getElementById('modalPortalTag').value || '').trim() || '마을';

    var normRivers = state.rivers.map(function (rv) {
      return {
        widthRatio: (rv.widthPx || 8) / CANVAS_W,
        tapered: rv.tapered !== false,
        points: rv.points.map(function (p) { return [p.x / CANVAS_W, p.y / CANVAS_H]; })
      };
    });

    var parentScale = {
      width: parseFloat(document.getElementById('scaleWidthInput').value) || 20000,
      height: parseFloat(document.getElementById('scaleHeightInput').value) || 15000,
      unit: document.getElementById('scaleUnitSelect').value || 'km'
    };

    var cropped = WsMapBridge.cropTerrainSubRegion(
      {
        gridWidth: GW,
        gridHeight: GH,
        seaLevel: state.seaLevel,
        elevGrid: elevGrid,
        biomeIdGrid: biomeIdGrid,
        rivers: normRivers
      },
      parentScale,
      portalCropRect,
      800,
      600
    );

    if (AutoSave) {
      await AutoSave.save('portal_init_' + portalId, {
        portalId: portalId,
        title: name,
        initMode: 'terrain',
        cropped: cropped,
        scale: cropped.scale
      });
    }

    var cx = portalCropRect.x + portalCropRect.w * 0.5;
    var cy = portalCropRect.y + portalCropRect.h * 0.5;
    var savedRect = Object.assign({}, portalCropRect);

    var newPin = {
      id: 'pin_' + portalId,
      portalId: portalId,
      targetMapId: 'town_portal_' + portalId,
      name: name,
      x: Math.round(cx * 10000) / 10000,
      y: Math.round(cy * 10000) / 10000,
      pinType: 'portal',
      tag: tag,
      tags: [tag],
      initMode: 'terrain',
      cropRect: savedRect,
      subScale: cropped.scale,
      createdAt: new Date().toISOString()
    };

    state.presetPins.push(newPin);
    pendingPortalDraft = null;
    exitPortalTerrainCropMode();
    renderPinListUI();
    renderMainCanvas();
    updateLayerCountsUI();

    if (jumpImmediately) {
      await navigateToPortalTown(newPin);
    } else {
      showToast('🌀 [' + name + '] 지형 기반 포털 생성 완료! 핀을 클릭하면 타운 맵으로 이동합니다.', 'success', 2800);
    }
  }

  function updatePortalCropFromPointer(world, lockMainAspect) {
    var cx = pendingPortalDraft ? pendingPortalDraft.nx : (portalCropRect ? portalCropRect.x + portalCropRect.w * 0.5 : 0.5);
    var cy = pendingPortalDraft ? pendingPortalDraft.ny : (portalCropRect ? portalCropRect.y + portalCropRect.h * 0.5 : 0.5);
    var cnx = NoiseMath.clamp(world.nx, 0.0, 1.0);
    var cny = NoiseMath.clamp(world.ny, 0.0, 1.0);
    var hw = Math.max(0.008, Math.abs(cnx - cx));
    var hh = Math.max(0.008, Math.abs(cny - cy));

    if (lockMainAspect) {
      // Normalized w === h preserves the main continent map's exact aspect ratio
      var maxSide = Math.max(0.008, Math.min(cx, 1 - cx, cy, 1 - cy));
      var side = Math.min(Math.max(hw, hh), maxSide);
      hw = side;
      hh = side;
    } else {
      hw = Math.min(hw, Math.max(0.008, Math.min(cx, 1 - cx)));
      hh = Math.min(hh, Math.max(0.008, Math.min(cy, 1 - cy)));
    }

    portalCropRect = {
      x: cx - hw,
      y: cy - hh,
      w: hw * 2,
      h: hh * 2
    };
    updatePortalCropBannerScale();
    renderCursorOverlay();
  }

  var viewportCtrl = window.MapShared.createViewportController(
    document.getElementById('viewport'),
    document.getElementById('canvasStage'),
    {
      canvasWidth: CANVAS_W,
      canvasHeight: CANVAS_H,
      minZoom: 0.20,
      maxZoom: 3.5,
      shouldPan: function () { return state.activeTool === 'pan'; },
      onTransform: function (st) {
        var pct = Math.round(st.zoom * 100);
        document.getElementById('statusZoom').textContent = pct + '%';
        document.getElementById('zoomSlider').value = pct;
        updateScaleBarUI();
      },
      onPointerDown: function (world, ev) {
        if (!world.inside || ev.button !== 0) return;
        strokeSeed = Math.floor(Math.random() * 90000) + 101;

        // 1. Portal Sub-Region Designation Drag Mode (pin stays fixed at center)
        if (isSelectingPortalCrop) {
          isDraggingPortalCrop = true;
          updatePortalCropFromPointer(world, portalCropLockAspect || !!(ev && ev.shiftKey));
          return;
        }

        // 2. Clicking (in Pin/Pan tool) or Double-Clicking (from ANY tool) an existing Portal Pin -> Jump to Town!
        var hitPortal = findPortalPinAtWorld(world.x, world.y);
        if (hitPortal && (ev.detail >= 2 || state.activeTool === 'pin' || state.activeTool === 'pan')) {
          navigateToPortalTown(hitPortal);
          return;
        }

        if (state.activeTool === 'land') {
          if (state.land.shape === 'lasso') {
            isPointerDrawing = true;
            activeStrokePoints = [{ x: world.x, y: world.y }];
            renderCursorOverlay();
          } else {
            pushUndoSnapshot();
            isPointerDrawing = true;
            lastStampWorld = { x: world.x, y: world.y };
            applyLandMaskDab(world.x, world.y);
          }
        } else if (state.activeTool === 'sculpt') {
          pushUndoSnapshot();
          isPointerDrawing = true;
          lastStampWorld = { x: world.x, y: world.y };
          applySculptDab(world.x, world.y);
        } else if (state.activeTool === 'biome') {
          pushUndoSnapshot();
          isPointerDrawing = true;
          lastStampWorld = { x: world.x, y: world.y };
          applyBiomeDab(world.x, world.y);
        } else if (state.activeTool === 'tectonic') {
          isPointerDrawing = true;
          activeStrokePoints = [{ x: world.x, y: world.y }];
          renderCursorOverlay();
        } else if (state.activeTool === 'river') {
          if (state.river.mode === 'spring') traceAutoRiverFromSpring(world.x, world.y);
          else if (state.river.mode === 'spline') {
            if (ev.detail >= 2) finishSplineRiver();
            else { splineRiverDraft.push({ x: world.x, y: world.y }); renderCursorOverlay(); }
          } else if (state.river.mode === 'freehand') {
            isPointerDrawing = true;
            activeStrokePoints = [{ x: world.x, y: world.y }];
          } else if (state.river.mode === 'lake') {
            pushUndoSnapshot();
            isPointerDrawing = true;
            lastStampWorld = { x: world.x, y: world.y };
            var prevAct = state.land.action;
            state.land.action = 'sub';
            applyLandMaskDab(world.x, world.y);
            state.land.action = prevAct;
          }
        } else if (state.activeTool === 'stamp') {
          if (state.stamp.mode === 'scatter') {
            pushUndoSnapshot();
            isPointerDrawing = true;
            lastStampWorld = { x: world.x, y: world.y };
            placeStampInstance(world.x, world.y, true);
          } else {
            var hitIdx = findStampAt(world.x, world.y);
            if (hitIdx >= 0) {
              pushUndoSnapshot();
              state.stamp.selectedInstanceIndex = hitIdx;
              isDraggingStamp = true;
              renderMainCanvas();
            } else {
              pushUndoSnapshot();
              placeStampInstance(world.x, world.y, false);
            }
          }
        } else if (state.activeTool === 'route') {
          if (ev.detail >= 2) finishRouteDraft();
          else { routeDraft.push({ x: world.x, y: world.y }); renderCursorOverlay(); }
        } else if (state.activeTool === 'label') {
          var txt = document.getElementById('inputLabelText').value.trim();
          if (!txt) {
            showToast('먼저 좌측 옵션창에 표시할 지명 텍스트를 입력하세요.', 'warn');
            return;
          }
          if (state.label.mode === 'point') {
            pushUndoSnapshot();
            state.labels.push({
              mode: 'point',
              text: txt,
              fontPreset: state.label.fontPreset,
              fontSize: state.label.fontSize,
              letterSpacing: state.label.letterSpacing,
              color: state.label.color,
              points: [{ x: world.x, y: world.y }]
            });
            renderMainCanvas();
            updateLayerCountsUI();
          } else {
            isPointerDrawing = true;
            activeStrokePoints = [{ x: world.x, y: world.y }];
          }
        } else if (state.activeTool === 'pin') {
          if (state.pinTool.mode === 'pin') {
            var pinTypeVal = document.getElementById('selectPinType').value || 'portal';
            if (pinTypeVal === 'portal') {
              // Ask user whether to start Town from scratch (Flat) or Terrain Sub-Region!
              openPortalSetupModal(world.nx, world.ny);
            } else {
              pushUndoSnapshot();
              var pinName = document.getElementById('inputPinName').value.trim() || ('랜드마크 #' + (state.presetPins.length + 1));
              var lmTag = document.getElementById('inputPinTag').value.trim() || '거점';
              state.presetPins.push({
                id: 'pin_lm_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
                name: pinName,
                x: Math.round(world.nx * 10000) / 10000,
                y: Math.round(world.ny * 10000) / 10000,
                pinType: 'landmark',
                tag: lmTag,
                tags: [lmTag],
                createdAt: new Date().toISOString()
              });
              renderPinListUI();
              renderMainCanvas();
              updateLayerCountsUI();
              showToast('📍 [' + pinName + '] 일반 랜드마크 핀 배치 완료', 'success', 1400);
            }
          } else {
            if (ev.detail >= 2) finishPolygonDraft();
            else { polygonDraft.push({ x: world.x, y: world.y }); renderCursorOverlay(); }
          }
        }
      },
      onPointerMove: function (world, ev) {
        lastCursorWorld = world;

        if (isSelectingPortalCrop && isDraggingPortalCrop) {
          updatePortalCropFromPointer(world, portalCropLockAspect || !!(ev && ev.shiftKey));
          return;
        }

        // Hover feedback on existing Portal Pins
        hoveredPortalPin = world.inside ? findPortalPinAtWorld(world.x, world.y) : null;
        document.getElementById('viewport').style.cursor = hoveredPortalPin ? 'pointer' : 'crosshair';
        if (hoveredPortalPin) {
          document.getElementById('statusCoords').textContent =
            '🌀 [' + hoveredPortalPin.name + '] 포털 — 클릭(핀 툴) 또는 더블클릭 시 해당 타운 맵으로 이동!';
        } else {
          updateCursorStatusBar(world);
        }
        renderCursorOverlay();

        if (isDraggingStamp && state.stamp.selectedInstanceIndex >= 0 && world.inside) {
          var inst = state.placedStamps[state.stamp.selectedInstanceIndex];
          if (inst) {
            inst.x = world.x;
            inst.y = world.y;
            renderMainCanvas();
          }
          return;
        }

        if (!isPointerDrawing || !world.inside) return;

        if ((state.activeTool === 'land' && state.land.shape === 'lasso') ||
            state.activeTool === 'tectonic' ||
            (state.activeTool === 'river' && state.river.mode === 'freehand') ||
            (state.activeTool === 'label' && state.label.mode === 'curved')) {
          var lp = activeStrokePoints[activeStrokePoints.length - 1];
          if (Math.hypot(world.x - lp.x, world.y - lp.y) > 12) {
            activeStrokePoints.push({ x: world.x, y: world.y });
          }
          return;
        }

        if (state.activeTool === 'stamp' && state.stamp.mode === 'scatter') {
          if (lastStampWorld && Math.hypot(world.x - lastStampWorld.x, world.y - lastStampWorld.y) >= state.stamp.spacing) {
            lastStampWorld = { x: world.x, y: world.y };
            placeStampInstance(world.x, world.y, true);
          }
          return;
        }

        var stepDist = Math.max(6, state.brushRadiusPx * 0.28);
        if (lastStampWorld && Math.hypot(world.x - lastStampWorld.x, world.y - lastStampWorld.y) >= stepDist) {
          lastStampWorld = { x: world.x, y: world.y };
          if (state.activeTool === 'land') applyLandMaskDab(world.x, world.y);
          else if (state.activeTool === 'sculpt') applySculptDab(world.x, world.y);
          else if (state.activeTool === 'biome') applyBiomeDab(world.x, world.y);
          else if (state.activeTool === 'river' && state.river.mode === 'lake') {
            var pa = state.land.action;
            state.land.action = 'sub';
            applyLandMaskDab(world.x, world.y);
            state.land.action = pa;
          }
        }
      },
      onPointerUp: function () {
        if (isDraggingPortalCrop) {
          isDraggingPortalCrop = false;
          return;
        }
        isDraggingStamp = false;
        if (!isPointerDrawing) return;
        isPointerDrawing = false;
        lastStampWorld = null;

        if (state.activeTool === 'land' && state.land.shape === 'lasso' && activeStrokePoints.length >= 3) {
          applyPolygonLassoLand(activeStrokePoints);
        } else if (state.activeTool === 'tectonic' && activeStrokePoints.length >= 2) {
          applyTectonicPolyline(activeStrokePoints);
        } else if (state.activeTool === 'river' && state.river.mode === 'freehand' && activeStrokePoints.length >= 2) {
          pushUndoSnapshot();
          state.rivers.push({
            id: 'rv-' + Date.now(),
            widthPx: state.river.widthPx,
            tapered: state.river.tapered,
            points: activeStrokePoints.slice(),
            branches: []
          });
          rebuildRiverMask();
          updateRasterRegion(0, 0, GW - 1, GH - 1);
          renderMainCanvas();
          updateLayerCountsUI();
        } else if (state.activeTool === 'label' && state.label.mode === 'curved' && activeStrokePoints.length >= 2) {
          pushUndoSnapshot();
          state.labels.push({
            mode: 'curved',
            text: document.getElementById('inputLabelText').value.trim() || '산맥',
            fontPreset: state.label.fontPreset,
            fontSize: state.label.fontSize,
            letterSpacing: state.label.letterSpacing,
            color: state.label.color,
            points: activeStrokePoints.slice()
          });
          renderMainCanvas();
          updateLayerCountsUI();
        } else {
          updateLandRatioUI();
        }

        activeStrokePoints = [];
        renderCursorOverlay();
      }
    }
  );

  /* --------------------------------------------------------------------------
   * 10. UI Synchronization & Export Builders
   * -------------------------------------------------------------------------- */
  var TOOL_TITLES = {
    land: '육지 · 해안선 마스크 (Land Tool)',
    sculpt: '고도 · 지형 스컬프팅 (Elevation)',
    tectonic: '판 경계 조산대 · 열곡대 (Tectonics)',
    biome: '기후대 · 바이옴 브러시 (Biome Paint)',
    river: '수계 · 강 · 호수 (Hydrology)',
    stamp: '심볼 스탬프 & 산맥/숲 산포 (Stamps)',
    route: '교역로 · 오솔길 · 국경선 (Routes)',
    label: '곡선 지명 텍스트 & 라벨 (Labels)',
    pin: 'WorldStudio 포털 핀 & 영역 (Pins)',
    pan: '화면 이동 (Navigation)'
  };

  function setActiveTool(toolId) {
    if (splineRiverDraft.length > 0 && toolId !== 'river') finishSplineRiver();
    if (routeDraft.length > 0 && toolId !== 'route') finishRouteDraft();
    if (polygonDraft.length > 0 && toolId !== 'pin') finishPolygonDraft();

    state.activeTool = toolId;
    document.querySelectorAll('.ik-rail-btn[data-tool]').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-tool') === toolId);
    });
    document.querySelectorAll('.tool-pane[data-pane]').forEach(function (pane) {
      pane.style.display = pane.getAttribute('data-pane') === toolId ? 'block' : 'none';
    });

    document.getElementById('drawerTitle').textContent = TOOL_TITLES[toolId] || '';
    document.getElementById('leftDrawer').classList.remove('collapsed');

    document.getElementById('topRoughChip').style.display = toolId === 'land' ? 'inline-flex' : 'none';
    document.getElementById('topKeepShapeChip').style.display =
      (toolId === 'sculpt' || toolId === 'biome') ? 'inline-flex' : 'none';

    syncBrushLabels();
    renderCursorOverlay();
  }

  function syncBrushLabels() {
    var kmStr = getRealKmForRadius(state.brushRadiusPx);
    document.getElementById('topBrushSize').value = state.brushRadiusPx;
    document.getElementById('topBrushKmLabel').textContent = kmStr;
    document.getElementById('sliderLandSize').value = state.brushRadiusPx;
    document.getElementById('lblLandBrushKm').textContent = kmStr;

    document.getElementById('topRoughness').value = state.land.roughness;
    document.getElementById('topRoughVal').textContent = state.land.roughness;
    document.getElementById('sliderLandRough').value = state.land.roughness;
    document.getElementById('lblLandRough').textContent = state.land.roughness;
    document.getElementById('lblTectWidth').textContent = getRealKmForRadius(state.tectonic.widthPx);

    var statusText = '● ' + (TOOL_TITLES[state.activeTool] || '');
    if (state.activeTool === 'land') {
      statusText = state.land.action === 'add' ? '● 육지 추가 (+Add)' : '● 바다/호수 깎기 (-Subtract)';
    }
    document.getElementById('statusToolLabel').textContent = statusText;
  }

  function toggleLandAddSub(forceMode) {
    state.land.action = forceMode || (state.land.action === 'add' ? 'sub' : 'add');
    document.getElementById('btnLandAdd').classList.toggle('active', state.land.action === 'add');
    document.getElementById('btnLandSub').classList.toggle('active', state.land.action === 'sub');
    syncBrushLabels();
    renderCursorOverlay();
  }

  function renderBiomePaletteUI() {
    var grid = document.getElementById('biomeGrid');
    grid.innerHTML = '';
    var target = state.biome.target;
    var activeId = target === 'land' ? state.biome.selectedLandId : state.biome.selectedWaterId;

    BIOME_DEFS.filter(function (d) { return d.target === target; }).forEach(function (def) {
      var tex = _biomeTextures.get(def.id);
      var card = document.createElement('div');
      card.className = 'ik-biome-card' + (def.id === activeId ? ' active' : '');
      var prev = document.createElement('div');
      prev.className = 'ik-biome-Preview';
      if (tex) prev.style.backgroundImage = 'url(' + tex.swatchUrl + ')';
      card.appendChild(prev);

      var lbl = document.createElement('div');
      lbl.className = 'ik-biome-label';
      lbl.textContent = def.name;
      card.appendChild(lbl);

      card.addEventListener('click', function () {
        if (target === 'land') state.biome.selectedLandId = def.id;
        else state.biome.selectedWaterId = def.id;
        renderBiomePaletteUI();
      });
      grid.appendChild(card);
    });
  }

  function renderStampVariantStrip() {
    var strip = document.getElementById('stampVariantStrip');
    if (!strip) return;
    var selId = state.stamp.selectedStampId || '';
    var groupKey = '';
    if (selId.indexOf('group:') === 0) {
      groupKey = selId.slice(6);
    } else {
      var stObj = StampDB.getStampById(selId);
      if (stObj && stObj.groupId) groupKey = stObj.groupId;
    }

    var variants = groupKey ? StampDB.getGroupVariants(groupKey) : [];
    if (!variants || variants.length <= 1) {
      strip.classList.remove('visible');
      strip.innerHTML = '';
      return;
    }

    var grp = StampDB.getGroupById(groupKey);
    strip.classList.add('visible');
    strip.innerHTML = '';

    var head = document.createElement('div');
    head.className = 'mb-variant-strip-head';
    head.innerHTML = '<span>' + (grp ? grp.name : '') + ' 변형 (' + variants.length + '종)</span>' +
      '<span style="color:var(--ik-gold);">' + (selId === 'group:' + groupKey ? '랜덤 순환 중' : '개별 고정') + '</span>';
    strip.appendChild(head);

    var list = document.createElement('div');
    list.className = 'mb-variant-list';

    var randBtn = document.createElement('button');
    randBtn.type = 'button';
    randBtn.className = 'mb-variant-chip' + (selId === 'group:' + groupKey ? ' active' : '');
    randBtn.title = '클릭/산포 시 이 세트의 모든 변형을 자동으로 번갈아 배치합니다';
    randBtn.textContent = '랜덤';
    randBtn.addEventListener('click', function () {
      state.stamp.selectedStampId = 'group:' + groupKey;
      renderStampPaletteUI();
    });
    list.appendChild(randBtn);

    variants.forEach(function (v, idx) {
      var chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'mb-variant-chip' + (selId === v.id ? ' active' : '');
      chip.title = v.name + ' (#' + (idx + 1) + ') 고정 배치';
      var img = document.createElement('img');
      img.src = v.thumbUrl;
      img.alt = v.name;
      chip.appendChild(img);
      chip.addEventListener('click', function () {
        state.stamp.selectedStampId = v.id;
        renderStampPaletteUI();
      });
      list.appendChild(chip);
    });

    strip.appendChild(list);
  }

  function renderStampPaletteUI() {
    var pillWrap = document.getElementById('stampCatPills');
    pillWrap.innerHTML = '';
    var cats = [{ id: 'all', shortLabel: '전체' }].concat(StampDB.getCategories());
    cats.forEach(function (cat) {
      var btn = document.createElement('button');
      btn.className = 'mb-cat-pill' + (state.stamp.category === cat.id ? ' active' : '');
      btn.textContent = cat.shortLabel;
      btn.addEventListener('click', function () {
        state.stamp.category = cat.id;
        renderStampPaletteUI();
      });
      pillWrap.appendChild(btn);
    });

    var btnGrouped = document.getElementById('btnStampViewGrouped');
    var btnAll = document.getElementById('btnStampViewAll');
    if (btnGrouped) btnGrouped.classList.toggle('active', state.stamp.viewMode !== 'all');
    if (btnAll) btnAll.classList.toggle('active', state.stamp.viewMode === 'all');

    // Ensure selected stamp exists (fallback gracefully if pack not loaded)
    if (!StampDB.getStampById(state.stamp.selectedStampId)) {
      state.stamp.selectedStampId = 'builtin-mountain-peak';
    }

    var items = StampDB.getPaletteItems({
      category: state.stamp.category,
      viewMode: state.stamp.viewMode || 'grouped'
    });

    var cntEl = document.getElementById('lblStampPackCount');
    if (cntEl) {
      var totalAll = StampDB.getAllStamps({ category: state.stamp.category }).length;
      cntEl.textContent = state.stamp.viewMode === 'all'
        ? totalAll + '종'
        : items.length + '세트 / ' + totalAll + '종';
    }

    var selId = state.stamp.selectedStampId || '';
    var selObj = StampDB.getStampById(selId);
    var selGroupId = selId.indexOf('group:') === 0 ? selId.slice(6) : (selObj && selObj.groupId ? selObj.groupId : '');

    var grid = document.getElementById('stampGrid');
    grid.innerHTML = '';
    items.forEach(function (st) {
      var isActive = (selId === st.id) || (st.isGroup && selGroupId && st.groupId === selGroupId);
      var card = document.createElement('div');
      card.className = 'mb-stamp-card' + (isActive ? ' active' : '');
      card.title = st.isGroup ? (st.name + ' (' + st.variantCount + '종 랜덤 변형)') : st.name;

      if (st.isCustom) {
        var badge = document.createElement('span');
        badge.className = 'mb-stamp-badge';
        badge.textContent = 'PNG';
        card.appendChild(badge);

        var del = document.createElement('button');
        del.className = 'mb-stamp-del';
        del.textContent = '✕';
        del.addEventListener('click', async function (e) {
          e.stopPropagation();
          await StampDB.deleteCustomStamp(st.id);
          renderStampPaletteUI();
        });
        card.appendChild(del);
      } else if (st.isGroup && st.variantCount > 1) {
        var gBadge = document.createElement('span');
        gBadge.className = 'mb-stamp-badge group';
        gBadge.textContent = '×' + st.variantCount;
        card.appendChild(gBadge);
      } else if (st.isVector) {
        var vBadge = document.createElement('span');
        vBadge.className = 'mb-stamp-badge vector';
        vBadge.textContent = '기본';
        card.appendChild(vBadge);
      }

      var img = document.createElement('img');
      img.className = 'mb-stamp-thumb';
      img.src = st.thumbUrl;
      img.alt = st.name;
      card.appendChild(img);

      var name = document.createElement('div');
      name.className = 'mb-stamp-name';
      name.textContent = st.name;
      card.appendChild(name);

      card.addEventListener('click', function () {
        state.stamp.selectedStampId = st.id;
        renderStampPaletteUI();
      });
      grid.appendChild(card);
    });

    renderStampVariantStrip();
  }

  function renderPinListUI() {
    var wrap = document.getElementById('pinListContainer');
    if (!wrap) return;
    wrap.innerHTML = '';

    state.presetPins.forEach(function (pin, idx) {
      var row = document.createElement('div');
      row.className = 'mb-pin-item';
      var isPortal = pin.pinType === 'portal';
      var modeTag = isPortal ? (pin.initMode === 'terrain' ? '지형기반' : '빈평지') : pin.tag;
      row.innerHTML =
        '<span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">' +
        (isPortal ? '🌀 ' : '📍 ') + pin.name +
        ' <small style="color:var(--ik-text-muted);">[' + modeTag + ']</small></span>';

      var actGroup = document.createElement('div');
      actGroup.style.display = 'flex';
      actGroup.style.alignItems = 'center';
      actGroup.style.gap = '4px';

      if (isPortal) {
        var goBtn = document.createElement('button');
        goBtn.className = 'mb-btn sm gold';
        goBtn.style.minHeight = '22px';
        goBtn.style.padding = '1px 7px';
        goBtn.style.fontSize = '10.5px';
        goBtn.textContent = '타운 이동 ➔';
        goBtn.title = '이 포털의 하위 타운 맵 열기';
        goBtn.addEventListener('click', function () {
          navigateToPortalTown(pin);
        });
        actGroup.appendChild(goBtn);
      }

      var del = document.createElement('button');
      del.className = 'mb-icon-btn';
      del.style.width = '22px'; del.style.height = '22px';
      del.textContent = '✕';
      del.addEventListener('click', function () {
        state.presetPins.splice(idx, 1);
        renderPinListUI();
        renderMainCanvas();
        updateLayerCountsUI();
      });
      actGroup.appendChild(del);
      row.appendChild(actGroup);
      wrap.appendChild(row);
    });

    state.presetPolygons.forEach(function (poly, idx) {
      var row = document.createElement('div');
      row.className = 'mb-pin-item';
      var isTerr = poly.layer === 'territory' || poly.layer === 'faction';
      row.innerHTML = '<span>' + (isTerr ? '🟨 ' : '🟦 ') + poly.name + ' <small style="color:var(--ik-text-muted);">[' + (isTerr ? '세력권' : '기후대') + ']</small></span>';
      var del = document.createElement('button');
      del.className = 'mb-icon-btn';
      del.style.width = '22px'; del.style.height = '22px';
      del.textContent = '✕';
      del.addEventListener('click', function () {
        state.presetPolygons.splice(idx, 1);
        renderPinListUI();
        renderMainCanvas();
      });
      row.appendChild(del);
      wrap.appendChild(row);
    });
  }

  function renderLayerStackUI() {
    var wrap = document.getElementById('layerStack');
    wrap.innerHTML = '';
    state.layers.forEach(function (layer) {
      var row = document.createElement('div');
      row.className = 'ik-layer-row' + (!layer.visible ? ' hidden-layer' : '');
      var title = document.createElement('span');
      title.className = 'ik-layer-title';
      title.textContent = layer.name;
      row.appendChild(title);

      var count = document.createElement('span');
      count.className = 'ik-layer-count';
      count.id = 'layerCount_' + layer.id;
      row.appendChild(count);

      var eyeBtn = document.createElement('button');
      eyeBtn.className = 'mb-icon-btn';
      eyeBtn.style.width = '24px'; eyeBtn.style.height = '24px';
      eyeBtn.textContent = layer.visible ? '👁' : '🚫';
      eyeBtn.addEventListener('click', function () {
        layer.visible = !layer.visible;
        renderLayerStackUI();
        updateLayerCountsUI();
        if (layer.id === 'rivers') rebuildRiverMask();
        updateRasterRegion(0, 0, GW - 1, GH - 1);
        renderMainCanvas();
      });

      var lockBtn = document.createElement('button');
      lockBtn.className = 'mb-icon-btn';
      lockBtn.style.width = '24px'; lockBtn.style.height = '24px';
      lockBtn.textContent = layer.locked ? '🔒' : '🔓';
      lockBtn.addEventListener('click', function () {
        layer.locked = !layer.locked;
        renderLayerStackUI();
        updateLayerCountsUI();
      });

      row.appendChild(eyeBtn);
      row.appendChild(lockBtn);
      wrap.appendChild(row);
    });
  }

  function updateLayerCountsUI() {
    var setC = function (id, n) {
      var el = document.getElementById('layerCount_' + id);
      if (el) el.textContent = '(' + n + ')';
    };
    setC('rivers', state.rivers.length);
    setC('tectonics', state.tectonicGuides.length);
    setC('stamps', state.placedStamps.length);
    setC('routes', state.routes.length);
    setC('labels', state.labels.length + state.presetPins.length);
  }

  function updateLandRatioUI() {
    var landCells = 0;
    for (var i = 0; i < CELL_COUNT; i += 4) {
      if (elevGrid[i] >= state.seaLevel) landCells++;
    }
    var pct = ((landCells / (CELL_COUNT / 4)) * 100).toFixed(1);
    document.getElementById('statusLandRatio').textContent =
      '육지 비율: ' + pct + '%' + (Number(pct) === 0 ? ' (빈 바다)' : '');
  }

  function updateScaleBarUI() {
    var realW = parseFloat(document.getElementById('scaleWidthInput').value) || 20000;
    var unit = document.getElementById('scaleUnitSelect').value || 'km';
    var bar = window.MapShared.computeScaleBar(realW, unit, CANVAS_W, viewportCtrl.state.zoom, 115);
    document.getElementById('scaleBarLabel').textContent = bar.label;
    document.getElementById('scaleBarLine').style.width = bar.widthPx + 'px';
    syncBrushLabels();
  }

  function updateCursorStatusBar(world) {
    if (!world.inside) return;
    var gx = NoiseMath.clamp(Math.floor(world.nx * GW), 0, GW - 1);
    var gy = NoiseMath.clamp(Math.floor(world.ny * GH), 0, GH - 1);
    var e = elevGrid[gy * GW + gx];
    var mElev = Math.round((e - state.seaLevel) * 9500);
    var elevStr = mElev >= 0 ? ('해발 +' + mElev.toLocaleString() + 'm') : ('수심 ' + mElev.toLocaleString() + 'm');
    document.getElementById('statusCoords').textContent =
      '좌표: (' + world.nx.toFixed(3) + ', ' + world.ny.toFixed(3) + ') · ' + elevStr;
  }

  var _wsOffscreenCanvas = null;
  function renderCleanWorldStudioPngDataUrl() {
    if (!_wsOffscreenCanvas) {
      _wsOffscreenCanvas = document.createElement('canvas');
    }
    _wsOffscreenCanvas.width = CANVAS_W;
    _wsOffscreenCanvas.height = CANVAS_H;
    var octx = _wsOffscreenCanvas.getContext('2d');
    renderScene(octx, CANVAS_W, CANVAS_H, false, true);
    return _wsOffscreenCanvas.toDataURL('image/png');
  }

  function buildTerrainFieldPayload() {
    var cleanPreview = document.createElement('canvas');
    cleanPreview.width = 640;
    cleanPreview.height = 480;
    cleanPreview.getContext('2d').drawImage(rasterCanvas, 0, 0, 640, 480);

    var normalizedRivers = state.rivers.map(function (rv) {
      return {
        widthRatio: (rv.widthPx || 8.0) / CANVAS_W,
        tapered: rv.tapered !== false,
        points: rv.points.map(function (p) {
          return [Math.round((p.x / CANVAS_W) * 10000) / 10000, Math.round((p.y / CANVAS_H) * 10000) / 10000];
        })
      };
    });

    return WsMapBridge.encodeTerrainField({
      gridWidth: GW,
      gridHeight: GH,
      seaLevel: state.seaLevel,
      elevGrid: elevGrid,
      biomeIdGrid: biomeIdGrid,
      rivers: normalizedRivers,
      cleanPreviewDataUrl: cleanPreview.toDataURL('image/jpeg', 0.85)
    });
  }

  function buildWsMapExportConfig(download) {
    var terrainField = buildTerrainFieldPayload();
    return {
      builderType: 'terrain',
      title: document.getElementById('mapTitleInput').value || '신규 대륙 지도',
      scale: {
        width: parseFloat(document.getElementById('scaleWidthInput').value) || 20000,
        height: parseFloat(document.getElementById('scaleHeightInput').value) || 15000,
        unit: document.getElementById('scaleUnitSelect').value || 'km'
      },
      canvasWidth: CANVAS_W,
      canvasHeight: CANVAS_H,
      exportScale: 1.25,
      source: function (ctx, outW, outH) {
        renderScene(ctx, outW, outH, false, true);
      },
      presetPins: state.presetPins,
      presetPolygons: state.presetPolygons,
      routes: state.routes,
      tectonicGuides: state.tectonicGuides,
      terrainField: terrainField,
      download: download
    };
  }

  /* --------------------------------------------------------------------------
   * 11. Bind DOM Controls & Hotkeys
   * -------------------------------------------------------------------------- */
  function bindEvents() {
    document.querySelectorAll('.ik-rail-btn[data-tool]').forEach(function (btn) {
      btn.addEventListener('click', function () { setActiveTool(btn.getAttribute('data-tool')); });
    });

    document.getElementById('btnToggleDrawer').addEventListener('click', function () {
      document.getElementById('leftDrawer').classList.toggle('collapsed');
    });
    document.getElementById('btnCloseDrawer').addEventListener('click', function () {
      document.getElementById('leftDrawer').classList.add('collapsed');
    });

    var rightSidebar = document.getElementById('rightSidebar');
    var btnReopenRight = document.getElementById('btnReopenRight');
    document.getElementById('btnCollapseRight').addEventListener('click', function () {
      rightSidebar.classList.add('collapsed');
      btnReopenRight.classList.add('visible');
    });
    btnReopenRight.addEventListener('click', function () {
      rightSidebar.classList.remove('collapsed');
      btnReopenRight.classList.remove('visible');
    });

    document.getElementById('btnUndo').addEventListener('click', performUndo);
    document.getElementById('btnRedo').addEventListener('click', performRedo);

    function setBrushSize(val) {
      state.brushRadiusPx = NoiseMath.clamp(Number(val) || 40, 6, 180);
      syncBrushLabels();
      renderCursorOverlay();
    }
    document.getElementById('topBrushSize').addEventListener('input', function (e) { setBrushSize(e.target.value); });
    document.getElementById('sliderLandSize').addEventListener('input', function (e) { setBrushSize(e.target.value); });

    function setRoughness(val) {
      state.land.roughness = NoiseMath.clamp(Number(val) || 0, 0, 10);
      syncBrushLabels();
    }
    document.getElementById('topRoughness').addEventListener('input', function (e) { setRoughness(e.target.value); });
    document.getElementById('sliderLandRough').addEventListener('input', function (e) { setRoughness(e.target.value); });

    function setKeepShape(checked) {
      state.keepShape = !!checked;
      document.getElementById('topKeepShapeChk').checked = state.keepShape;
      document.getElementById('chkSculptKeepCoast').checked = state.keepShape;
    }
    document.getElementById('topKeepShapeChk').addEventListener('change', function (e) { setKeepShape(e.target.checked); });
    document.getElementById('chkSculptKeepCoast').addEventListener('change', function (e) { setKeepShape(e.target.checked); });

    document.getElementById('btnLandAdd').addEventListener('click', function () { toggleLandAddSub('add'); });
    document.getElementById('btnLandSub').addEventListener('click', function () { toggleLandAddSub('sub'); });
    document.querySelectorAll('[data-land-shape]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.land.shape = btn.getAttribute('data-land-shape');
        document.querySelectorAll('[data-land-shape]').forEach(function (b) { b.classList.toggle('active', b === btn); });
        renderCursorOverlay();
      });
    });
    document.getElementById('chkLandSmooth').addEventListener('change', function (e) { state.land.smooth = e.target.checked; });

    document.querySelectorAll('[data-sculpt-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.sculpt.mode = btn.getAttribute('data-sculpt-mode');
        document.querySelectorAll('[data-sculpt-mode]').forEach(function (b) { b.classList.toggle('active', b === btn); });
      });
    });
    document.getElementById('sliderSculptStrength').addEventListener('input', function (e) {
      state.sculpt.strength = Number(e.target.value) / 100;
      document.getElementById('lblSculptStrength').textContent = e.target.value + '%';
    });
    document.getElementById('sliderSculptRidge').addEventListener('input', function (e) {
      state.sculpt.ridgeDetail = Number(e.target.value) / 100;
      document.getElementById('lblSculptRidge').textContent = e.target.value + '%';
    });

    document.querySelectorAll('[data-tect-type]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.tectonic.type = btn.getAttribute('data-tect-type');
        document.querySelectorAll('[data-tect-type]').forEach(function (b) { b.classList.toggle('active', b === btn); });
      });
    });
    document.getElementById('sliderTectWidth').addEventListener('input', function (e) {
      state.tectonic.widthPx = Number(e.target.value);
      syncBrushLabels();
      renderCursorOverlay();
    });
    document.getElementById('sliderTectPower').addEventListener('input', function (e) {
      state.tectonic.power = Number(e.target.value) / 100;
      document.getElementById('lblTectPower').textContent = e.target.value + '%';
    });
    document.getElementById('btnClearTectGuides').addEventListener('click', function () {
      state.tectonicGuides = [];
      renderMainCanvas();
      updateLayerCountsUI();
    });

    document.querySelectorAll('[data-biome-target]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.biome.target = btn.getAttribute('data-biome-target');
        document.querySelectorAll('[data-biome-target]').forEach(function (b) { b.classList.toggle('active', b === btn); });
        renderBiomePaletteUI();
      });
    });
    document.getElementById('sliderBiomeOpacity').addEventListener('input', function (e) {
      state.biome.opacity = Number(e.target.value) / 100;
      document.getElementById('lblBiomeOpacity').textContent = e.target.value + '%';
    });
    document.getElementById('btnAutoClimate').addEventListener('click', applyAutoClimateColoring);

    document.querySelectorAll('[data-river-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        finishSplineRiver();
        state.river.mode = btn.getAttribute('data-river-mode');
        document.querySelectorAll('[data-river-mode]').forEach(function (b) { b.classList.toggle('active', b === btn); });
        renderCursorOverlay();
      });
    });
    document.getElementById('sliderRiverWidth').addEventListener('input', function (e) {
      state.river.widthPx = Number(e.target.value);
      document.getElementById('lblRiverWidth').textContent = state.river.widthPx.toFixed(1) + ' px';
    });
    document.getElementById('chkRiverTaper').addEventListener('change', function (e) {
      state.river.tapered = e.target.checked;
      rebuildRiverMask();
      updateRasterRegion(0, 0, GW - 1, GH - 1);
      renderMainCanvas();
    });
    document.getElementById('chkRiverDelta').addEventListener('change', function (e) { state.river.autoDelta = e.target.checked; });
    document.getElementById('btnFinishSplineRiver').addEventListener('click', finishSplineRiver);
    document.getElementById('btnUndoLastRiver').addEventListener('click', function () {
      if (state.rivers.length > 0) {
        pushUndoSnapshot();
        state.rivers.pop();
        rebuildRiverMask();
        updateRasterRegion(0, 0, GW - 1, GH - 1);
        renderMainCanvas();
        updateLayerCountsUI();
        showToast('최근 강줄기를 삭제했습니다.', 'info', 1300);
      }
    });

    // Phase M2: Stamp Controls
    var btnViewGrp = document.getElementById('btnStampViewGrouped');
    if (btnViewGrp) {
      btnViewGrp.addEventListener('click', function () {
        state.stamp.viewMode = 'grouped';
        renderStampPaletteUI();
      });
    }
    var btnViewAll = document.getElementById('btnStampViewAll');
    if (btnViewAll) {
      btnViewAll.addEventListener('click', function () {
        state.stamp.viewMode = 'all';
        renderStampPaletteUI();
      });
    }

    document.querySelectorAll('[data-stamp-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.stamp.mode = btn.getAttribute('data-stamp-mode');
        document.querySelectorAll('[data-stamp-mode]').forEach(function (b) { b.classList.toggle('active', b === btn); });
        renderCursorOverlay();
      });
    });
    document.getElementById('sliderStampScaleJit').addEventListener('input', function (e) {
      state.stamp.scaleJitter = Number(e.target.value) / 100;
      document.getElementById('lblStampScaleJit').textContent = e.target.value + '%';
    });
    document.getElementById('sliderStampRotJit').addEventListener('input', function (e) {
      state.stamp.rotationJitter = Number(e.target.value) / 100;
      document.getElementById('lblStampRotJit').textContent = e.target.value + '%';
    });
    document.getElementById('sliderStampSpacing').addEventListener('input', function (e) {
      state.stamp.spacing = Number(e.target.value);
      document.getElementById('lblStampSpacing').textContent = state.stamp.spacing + ' px';
    });
    document.getElementById('chkStampKeepHeight').addEventListener('change', function (e) { state.stamp.keepHeight = e.target.checked; });
    document.getElementById('chkStampLandOnly').addEventListener('change', function (e) { state.stamp.landOnly = e.target.checked; });
    document.getElementById('btnDeleteSelectedStamp').addEventListener('click', function () {
      if (state.stamp.selectedInstanceIndex >= 0 && state.stamp.selectedInstanceIndex < state.placedStamps.length) {
        pushUndoSnapshot();
        state.placedStamps.splice(state.stamp.selectedInstanceIndex, 1);
        state.stamp.selectedInstanceIndex = -1;
        renderMainCanvas();
        updateLayerCountsUI();
      }
    });
    document.getElementById('btnClearAllStamps').addEventListener('click', function () {
      if (state.placedStamps.length > 0) {
        pushUndoSnapshot();
        state.placedStamps = [];
        state.stamp.selectedInstanceIndex = -1;
        renderMainCanvas();
        updateLayerCountsUI();
      }
    });

    StampDB.bindDropzone(
      document.getElementById('stampDropzone'),
      document.getElementById('stampFileInput'),
      function () { return state.stamp.category === 'all' ? 'prop' : state.stamp.category; },
      function (added) {
        if (added && added.length > 0) {
          state.stamp.selectedStampId = added[0].id;
          renderStampPaletteUI();
          showToast('커스텀 투명 PNG 스탬프 ' + added.length + '종 등록 완료!', 'success');
        }
      }
    );

    // Phase M2: Route Controls
    document.querySelectorAll('[data-route-style]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.route.style = btn.getAttribute('data-route-style');
        document.querySelectorAll('[data-route-style]').forEach(function (b) { b.classList.toggle('active', b === btn); });
      });
    });
    document.getElementById('sliderRouteWidth').addEventListener('input', function (e) {
      state.route.widthPx = Number(e.target.value);
      document.getElementById('lblRouteWidth').textContent = state.route.widthPx.toFixed(1) + ' px';
    });
    document.getElementById('inputRouteColor').addEventListener('input', function (e) { state.route.color = e.target.value; });
    document.getElementById('btnFinishRoute').addEventListener('click', finishRouteDraft);
    document.getElementById('btnUndoRoute').addEventListener('click', function () {
      if (state.routes.length > 0) {
        pushUndoSnapshot();
        state.routes.pop();
        renderMainCanvas();
        updateLayerCountsUI();
      }
    });

    // Phase M2: Label Controls
    document.querySelectorAll('[data-label-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.label.mode = btn.getAttribute('data-label-mode');
        document.querySelectorAll('[data-label-mode]').forEach(function (b) { b.classList.toggle('active', b === btn); });
      });
    });
    document.getElementById('inputLabelText').addEventListener('input', function (e) { state.label.text = e.target.value; });
    document.getElementById('selectLabelFont').addEventListener('change', function (e) { state.label.fontPreset = e.target.value; });
    document.getElementById('sliderTextSize').addEventListener('input', function (e) {
      state.label.fontSize = Number(e.target.value);
      document.getElementById('lblTextSize').textContent = state.label.fontSize + ' px';
    });
    document.getElementById('sliderTextSpacing').addEventListener('input', function (e) {
      state.label.letterSpacing = Number(e.target.value);
      document.getElementById('lblTextSpacing').textContent = state.label.letterSpacing + ' px';
    });
    document.getElementById('inputLabelColor').addEventListener('input', function (e) {
      state.label.color = e.target.value;
    });
    document.getElementById('btnUndoLabel').addEventListener('click', function () {
      if (state.labels.length > 0) {
        pushUndoSnapshot();
        state.labels.pop();
        renderMainCanvas();
        updateLayerCountsUI();
      }
    });

    // Phase M2: Pin / Polygon & Portal Town Setup Modal Controls
    document.querySelectorAll('[data-pin-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        finishPolygonDraft();
        state.pinTool.mode = btn.getAttribute('data-pin-mode');
        document.querySelectorAll('[data-pin-mode]').forEach(function (b) { b.classList.toggle('active', b === btn); });
      });
    });
    document.getElementById('selectPolygonLayer').addEventListener('change', function (e) {
      state.pinTool.polyLayer = e.target.value;
      var defCol = state.pinTool.polyLayer === 'territory' ? '#d4a853' : '#56b6c2';
      state.pinTool.polyColor = defCol;
      document.getElementById('inputPolygonColor').value = defCol;
      renderCursorOverlay();
    });
    document.getElementById('inputPolygonColor').addEventListener('input', function (e) {
      state.pinTool.polyColor = e.target.value;
      renderCursorOverlay();
    });
    document.getElementById('btnFinishPolygon').addEventListener('click', finishPolygonDraft);

    function closePortalModal() {
      document.getElementById('portalModalBackdrop').classList.remove('open');
      pendingPortalDraft = null;
    }
    document.getElementById('btnClosePortalModal').addEventListener('click', closePortalModal);
    document.getElementById('btnCancelPortalModal').addEventListener('click', closePortalModal);
    document.getElementById('btnChoicePortalFlat').addEventListener('click', function () { setPortalModalChoice('flat'); });
    document.getElementById('btnChoicePortalTerrain').addEventListener('click', function () { setPortalModalChoice('terrain'); });
    document.getElementById('btnCreateFlatPortalStay').addEventListener('click', function () { createFlatPortalPin(false); });
    document.getElementById('btnCreateFlatPortalGo').addEventListener('click', function () { createFlatPortalPin(true); });
    document.getElementById('btnStartTerrainCropMode').addEventListener('click', enterPortalTerrainCropMode);

    var btnCropLock = document.getElementById('btnPortalCropLockAspect');
    if (btnCropLock) {
      btnCropLock.addEventListener('click', function () {
        portalCropLockAspect = !portalCropLockAspect;
        btnCropLock.classList.toggle('active', portalCropLockAspect);
        btnCropLock.textContent = portalCropLockAspect ? '비율 고정 ON' : '비율 고정 OFF';
      });
    }
    document.getElementById('btnConfirmPortalCropStay').addEventListener('click', function () { finalizeTerrainPortalPin(false); });
    document.getElementById('btnConfirmPortalCropGo').addEventListener('click', function () { finalizeTerrainPortalPin(true); });
    document.getElementById('btnCancelPortalCrop').addEventListener('click', function () {
      pendingPortalDraft = null;
      exitPortalTerrainCropMode();
    });

    // Ocean Style & Environment Controls
    document.getElementById('selectOceanStyle').addEventListener('change', function (e) {
      state.oceanStyle = e.target.value;
      refreshDefaultOceanTint();
      updateRasterRegion(0, 0, GW - 1, GH - 1);
      renderMainCanvas();
    });
    document.getElementById('sliderSeaLevel').addEventListener('input', function (e) {
      state.seaLevel = Number(e.target.value);
      document.getElementById('lblSeaLevel').textContent = state.seaLevel.toFixed(2);
      rebuildRiverMask();
      updateRasterRegion(0, 0, GW - 1, GH - 1);
      renderMainCanvas();
      updateLandRatioUI();
    });
    document.getElementById('sliderHillshade').addEventListener('input', function (e) {
      state.hillshadeStrength = Number(e.target.value) / 100;
      document.getElementById('lblHillshade').textContent = e.target.value + '%';
      updateRasterRegion(0, 0, GW - 1, GH - 1);
      renderMainCanvas();
    });
    document.getElementById('sliderSunAngle').addEventListener('input', function (e) {
      state.sunAzimuthDeg = Number(e.target.value);
      document.getElementById('lblSunAngle').textContent = state.sunAzimuthDeg + '°';
      updateRasterRegion(0, 0, GW - 1, GH - 1);
      renderMainCanvas();
    });
    document.getElementById('chkShallowGlow').addEventListener('change', function (e) {
      state.shallowGlow = e.target.checked;
      updateRasterRegion(0, 0, GW - 1, GH - 1);
      renderMainCanvas();
    });
    document.getElementById('chkShoreRipples').addEventListener('change', function (e) {
      state.shoreRipples = e.target.checked;
      updateRasterRegion(0, 0, GW - 1, GH - 1);
      renderMainCanvas();
    });
    document.getElementById('chkMapFrame').addEventListener('change', function (e) {
      state.mapFrame = e.target.checked;
      renderMainCanvas();
    });

    document.getElementById('themeSelect').addEventListener('change', function (e) {
      state.theme = e.target.value;
      updateRasterRegion(0, 0, GW - 1, GH - 1);
      renderMainCanvas();
    });
    document.getElementById('scaleWidthInput').addEventListener('input', updateScaleBarUI);
    document.getElementById('scaleUnitSelect').addEventListener('change', updateScaleBarUI);

    document.getElementById('btnResetOcean').addEventListener('click', function () {
      resetToEmptyOcean(true);
      showToast('캔버스를 아무것도 없는 빈 바다 상태로 초기화했습니다.', 'info');
    });

    var seedModal = document.getElementById('seedModalBackdrop');
    document.getElementById('btnOpenSeedModal').addEventListener('click', function () { seedModal.classList.add('open'); });
    function closeSeedModal() { seedModal.classList.remove('open'); }
    document.getElementById('btnCloseSeedModal').addEventListener('click', closeSeedModal);
    document.getElementById('btnCancelSeedModal').addEventListener('click', closeSeedModal);
    document.getElementById('btnRandSeedVal').addEventListener('click', function () {
      document.getElementById('procSeedInput').value = Math.floor(Math.random() * 90000) + 1000;
    });
    document.getElementById('sliderProcFreq').addEventListener('input', function (e) {
      document.getElementById('lblProcFreq').textContent = Number(e.target.value).toFixed(1);
    });
    document.getElementById('sliderProcOct').addEventListener('input', function (e) {
      document.getElementById('lblProcOct').textContent = e.target.value;
    });
    document.getElementById('btnApplyProcedural').addEventListener('click', function () {
      generateProceduralWorld(
        Number(document.getElementById('procSeedInput').value) || 2026,
        document.getElementById('procPresetSelect').value,
        Number(document.getElementById('sliderProcFreq').value) || 2.3,
        Number(document.getElementById('sliderProcOct').value) || 6
      );
      closeSeedModal();
    });

    document.getElementById('btnZoomIn').addEventListener('click', function () { viewportCtrl.setZoom(viewportCtrl.state.zoom * 1.2); });
    document.getElementById('btnZoomOut').addEventListener('click', function () { viewportCtrl.setZoom(viewportCtrl.state.zoom / 1.2); });
    document.getElementById('zoomSlider').addEventListener('input', function (e) { viewportCtrl.setZoom(Number(e.target.value) / 100); });
    document.getElementById('btnFitScreen').addEventListener('click', function () { viewportCtrl.fitToViewport(34); });
    document.getElementById('btnDrawerFit').addEventListener('click', function () { viewportCtrl.fitToViewport(34); });

    document.getElementById('btnExportPng').addEventListener('click', async function () {
      var res = await WsMapBridge.exportHighResPNG(
        function (ctx, outW, outH) { renderScene(ctx, outW, outH, false); },
        { title: document.getElementById('mapTitleInput').value, width: CANVAS_W, height: CANVAS_H, exportScale: 2.0 }
      );
      showToast('고해상도 PNG (' + res.width + '×' + res.height + ') 추출 완료!', 'success');
    });

    document.getElementById('btnExportWsMap').addEventListener('click', async function () {
      await flushAutoSave(true);
      await WsMapBridge.openWorldStudioSyncModal({
        rootStorageKey: AUTOSAVE_KEY,
        liveMapOverride: {
          storageKey: AUTOSAVE_KEY,
          type: 'terrain',
          parentId: null,
          title: document.getElementById('mapTitleInput').value || '신규 대륙 지도',
          scale: {
            width: parseFloat(document.getElementById('scaleWidthInput').value) || 20000,
            height: parseFloat(document.getElementById('scaleHeightInput').value) || 15000,
            unit: document.getElementById('scaleUnitSelect').value || 'km'
          },
          canvasWidth: CANVAS_W,
          canvasHeight: CANVAS_H,
          cleanPngDataUrl: renderCleanWorldStudioPngDataUrl(),
          presetPins: state.presetPins,
          presetPolygons: state.presetPolygons,
          routes: state.routes,
          tectonicGuides: state.tectonicGuides,
          terrainField: buildTerrainFieldPayload()
        }
      });
    });

    document.getElementById('btnImportWsMap').addEventListener('click', function () {
      WsMapBridge.promptImportWsMap(
        function (loaded, file) {
          var pkg = loaded.pkg;
          document.getElementById('mapTitleInput').value = pkg.title || '';
          if (pkg.scale) {
            document.getElementById('scaleWidthInput').value = pkg.scale.width;
            document.getElementById('scaleHeightInput').value = pkg.scale.height;
            document.getElementById('scaleUnitSelect').value = pkg.scale.unit || 'km';
          }
          state.presetPins = pkg.presetPins || [];
          state.presetPolygons = pkg.presetPolygons || [];
          if (Array.isArray(pkg.routes) && pkg.routes.length > 0) {
            state.routes = pkg.routes.map(function (rt) {
              return {
                id: rt.id,
                name: rt.name,
                style: rt.style || 'road',
                widthPx: rt.widthPx || 3.0,
                color: rt.color || '#6fa3eb',
                points: (rt.points || []).map(function (pt) {
                  return Array.isArray(pt) ? { x: pt[0] * CANVAS_W, y: pt[1] * CANVAS_H } : { x: pt.x * CANVAS_W, y: pt.y * CANVAS_H };
                })
              };
            });
          }
          if (Array.isArray(pkg.tectonicGuides) && pkg.tectonicGuides.length > 0) {
            state.tectonicGuides = pkg.tectonicGuides.map(function (tg) {
              return {
                id: tg.id,
                name: tg.name,
                type: tg.type || 'convergent',
                color: tg.color,
                points: (tg.points || []).map(function (pt) {
                  return Array.isArray(pt) ? { x: pt[0] * CANVAS_W, y: pt[1] * CANVAS_H } : { x: pt.x * CANVAS_W, y: pt.y * CANVAS_H };
                })
              };
            });
          }

          if (pkg.terrainField) {
            pushUndoSnapshot();
            var decoded = WsMapBridge.decodeTerrainField(pkg.terrainField);
            var full = WsMapBridge.cropTerrainSubRegion(decoded, pkg.scale, { x: 0, y: 0, w: 1, h: 1, lockTargetGrid: true }, GW, GH);
            state.seaLevel = full.seaLevel;
            document.getElementById('sliderSeaLevel').value = state.seaLevel;
            document.getElementById('lblSeaLevel').textContent = state.seaLevel.toFixed(2);
            elevGrid.set(full.elevGrid);
            biomeIdGrid.set(full.biomeIdGrid);
            for (var y = 0; y < GH; y++) {
              for (var x = 0; x < GW; x++) {
                var i = y * GW + x;
                var lc = sampleBiomeRGB(biomeIdGrid[i] || 1, x, y);
                landR[i] = lc[0]; landG[i] = lc[1]; landB[i] = lc[2];
                waterBiomeIdGrid[i] = 20;
                var wc = computeNaturalOceanRGB(x, y, state.oceanStyle);
                waterR[i] = wc[0]; waterG[i] = wc[1]; waterB[i] = wc[2];
              }
            }
            state.rivers = (decoded.rivers || []).map(function (rv, idx) {
              return {
                id: 'rv-imp-' + idx,
                widthPx: (rv.widthRatio || 0.005) * CANVAS_W,
                tapered: rv.tapered !== false,
                points: rv.points.map(function (pt) { return { x: pt[0] * CANVAS_W, y: pt[1] * CANVAS_H }; }),
                branches: []
              };
            });
            rebuildRiverMask();
            updateRasterRegion(0, 0, GW - 1, GH - 1);
            renderMainCanvas();
            renderPinListUI();
            updateLayerCountsUI();
            updateLandRatioUI();
            updateScaleBarUI();
            showToast('[' + file.name + '] 지형 · 수계 · 핀 복원 완료!', 'success');
          }
        },
        function (err) { showToast('불러오기 실패: ' + err.message, 'error'); }
      );
    });

    // Global Hotkeys
    window.addEventListener('keydown', function (e) {
      var tag = document.activeElement && document.activeElement.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) performRedo(); else performUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        performRedo();
        return;
      }

      var k = e.key.toLowerCase();
      if (k === 'x') toggleLandAddSub();
      else if (e.key === '[') setBrushSize(state.brushRadiusPx - 8);
      else if (e.key === ']') setBrushSize(state.brushRadiusPx + 8);
      else if (e.key === 'Enter') {
        if (isSelectingPortalCrop) {
          finalizeTerrainPortalPin(true);
          return;
        }
        finishSplineRiver();
        finishRouteDraft();
        finishPolygonDraft();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (state.activeTool === 'stamp' && state.stamp.selectedInstanceIndex >= 0) {
          pushUndoSnapshot();
          state.placedStamps.splice(state.stamp.selectedInstanceIndex, 1);
          state.stamp.selectedInstanceIndex = -1;
          renderMainCanvas();
          updateLayerCountsUI();
        }
      } else if (e.key === 'Escape') {
        if (isSelectingPortalCrop) {
          pendingPortalDraft = null;
          exitPortalTerrainCropMode();
          return;
        }
        splineRiverDraft = []; routeDraft = []; polygonDraft = []; activeStrokePoints = [];
        renderCursorOverlay();
      } else if (e.key === 'Tab') {
        e.preventDefault();
        document.getElementById('leftDrawer').classList.toggle('collapsed');
      } else if (k === '1' || k === 'm') setActiveTool('land');
      else if (k === '2' || k === 'e') setActiveTool('sculpt');
      else if (k === '3' || k === 't') setActiveTool('tectonic');
      else if (k === '4' || k === 'b') setActiveTool('biome');
      else if (k === '5' || k === 'r') setActiveTool('river');
      else if (k === '6' || k === 's') setActiveTool('stamp');
      else if (k === '7' || k === 'l') setActiveTool('route');
      else if (k === '8' || k === 'c') setActiveTool('label');
      else if (k === '9' || k === 'p') setActiveTool('pin');
    });
  }

  /* --------------------------------------------------------------------------
   * 12. Multi-Project IndexedDB AutoSave, Registry Sync & Boot
   * -------------------------------------------------------------------------- */
  var _terrainParams = new URLSearchParams(window.location.search || '');
  var AUTOSAVE_KEY = _terrainParams.get('map') || 'terrain_builder_v1';
  var INITIAL_TITLE_PARAM = _terrainParams.get('title') || '';
  var ACTION_PARAM = _terrainParams.get('action') || '';
  var _bootReady = false;
  var _autoSaveTimer = null;
  var _autoSaveDirty = false;

  function updateAutoSaveLabel(text, color) {
    var el = document.getElementById('statusAutoSave');
    if (!el) return;
    el.textContent = text;
    if (color) el.style.color = color;
  }

  function buildAutoSavePayload(thumbUrl, includeCleanPng) {
    return {
      title: document.getElementById('mapTitleInput').value || '신규 대륙 지도',
      scale: {
        width: parseFloat(document.getElementById('scaleWidthInput').value) || 20000,
        height: parseFloat(document.getElementById('scaleHeightInput').value) || 15000,
        unit: document.getElementById('scaleUnitSelect').value || 'km'
      },
      canvasWidth: CANVAS_W,
      canvasHeight: CANVAS_H,
      wsCleanPngDataUrl: includeCleanPng ? renderCleanWorldStudioPngDataUrl() : undefined,
      thumbDataUrl: thumbUrl || '',
      theme: state.theme,
      oceanStyle: state.oceanStyle,
      seaLevel: state.seaLevel,
      hillshadeStrength: state.hillshadeStrength,
      sunAzimuthDeg: state.sunAzimuthDeg,
      shallowGlow: state.shallowGlow,
      shoreRipples: state.shoreRipples,
      mapFrame: state.mapFrame,
      elevGrid: elevGrid,
      biomeIdGrid: biomeIdGrid,
      waterBiomeIdGrid: waterBiomeIdGrid,
      landR: landR,
      landG: landG,
      landB: landB,
      waterR: waterR,
      waterG: waterG,
      waterB: waterB,
      rivers: state.rivers,
      tectonicGuides: state.tectonicGuides,
      placedStamps: state.placedStamps,
      routes: state.routes,
      labels: state.labels,
      presetPins: state.presetPins,
      presetPolygons: state.presetPolygons
    };
  }

  async function flushAutoSave(includeCleanPng) {
    if (!AutoSave || !_bootReady) return;
    if (_autoSaveTimer) {
      clearTimeout(_autoSaveTimer);
      _autoSaveTimer = null;
    }
    _autoSaveDirty = false;
    try {
      var thumb = ProjectRegistry ? ProjectRegistry.createThumbnailDataUrl(mainCanvas, 320, 240) : '';
      var payload = buildAutoSavePayload(thumb, includeCleanPng !== false);
      var tsNum = await AutoSave.save(AUTOSAVE_KEY, payload);
      if (ProjectRegistry) {
        await ProjectRegistry.upsertMap({
          id: AUTOSAVE_KEY,
          storageKey: AUTOSAVE_KEY,
          type: 'terrain',
          parentId: null,
          title: payload.title,
          scale: payload.scale,
          thumbDataUrl: thumb,
          updatedAt: tsNum
        });
        await ProjectRegistry.syncContinentPortals(AUTOSAVE_KEY, state.presetPins);
      }
      var now = new Date();
      var hh = String(now.getHours()).padStart(2, '0');
      var mm = String(now.getMinutes()).padStart(2, '0');
      var ss = String(now.getSeconds()).padStart(2, '0');
      updateAutoSaveLabel('💾 자동 저장됨 (' + hh + ':' + mm + ':' + ss + ')', '#6ee7b7');
    } catch (err) {
      updateAutoSaveLabel('⚠️ 자동 저장 실패', '#fca5a5');
    }
  }

  function scheduleAutoSave() {
    if (!_bootReady) return;
    _autoSaveDirty = true;
    updateAutoSaveLabel('💾 저장 중...', '#fcd34d');
    if (_autoSaveTimer) clearTimeout(_autoSaveTimer);
    _autoSaveTimer = setTimeout(flushAutoSave, 1100);
  }

  function applyAutoSavePayload(d) {
    if (!d || !d.elevGrid || d.elevGrid.length !== CELL_COUNT) return false;

    document.getElementById('mapTitleInput').value = d.title || '신규 대륙 지도';
    if (d.scale) {
      document.getElementById('scaleWidthInput').value = d.scale.width || 20000;
      document.getElementById('scaleHeightInput').value = d.scale.height || 15000;
      document.getElementById('scaleUnitSelect').value = d.scale.unit || 'km';
    }

    state.theme = d.theme || 'color';
    state.oceanStyle = d.oceanStyle || 'watercolor';
    state.seaLevel = d.seaLevel !== undefined ? d.seaLevel : 0.40;
    state.hillshadeStrength = d.hillshadeStrength !== undefined ? d.hillshadeStrength : 0.75;
    state.sunAzimuthDeg = d.sunAzimuthDeg !== undefined ? d.sunAzimuthDeg : 315;
    state.shallowGlow = d.shallowGlow !== undefined ? d.shallowGlow : true;
    state.shoreRipples = d.shoreRipples !== undefined ? d.shoreRipples : true;
    state.mapFrame = d.mapFrame !== undefined ? d.mapFrame : true;

    document.getElementById('themeSelect').value = state.theme;
    document.getElementById('selectOceanStyle').value = state.oceanStyle;
    document.getElementById('sliderSeaLevel').value = state.seaLevel;
    document.getElementById('lblSeaLevel').textContent = state.seaLevel.toFixed(2);
    document.getElementById('sliderHillshade').value = Math.round(state.hillshadeStrength * 100);
    document.getElementById('lblHillshade').textContent = Math.round(state.hillshadeStrength * 100) + '%';
    document.getElementById('sliderSunAngle').value = state.sunAzimuthDeg;
    document.getElementById('lblSunAngle').textContent = state.sunAzimuthDeg + '°';
    document.getElementById('chkShallowGlow').checked = state.shallowGlow;
    document.getElementById('chkShoreRipples').checked = state.shoreRipples;
    document.getElementById('chkMapFrame').checked = state.mapFrame;

    elevGrid.set(d.elevGrid);
    if (d.biomeIdGrid) biomeIdGrid.set(d.biomeIdGrid);
    if (d.waterBiomeIdGrid) waterBiomeIdGrid.set(d.waterBiomeIdGrid);
    if (d.landR) landR.set(d.landR);
    if (d.landG) landG.set(d.landG);
    if (d.landB) landB.set(d.landB);
    if (d.waterR) waterR.set(d.waterR);
    if (d.waterG) waterG.set(d.waterG);
    if (d.waterB) waterB.set(d.waterB);

    state.rivers = deepClone(d.rivers);
    state.tectonicGuides = deepClone(d.tectonicGuides);
    state.placedStamps = deepClone(d.placedStamps);
    state.routes = deepClone(d.routes);
    state.labels = deepClone(d.labels);
    state.presetPins = deepClone(d.presetPins);
    state.presetPolygons = deepClone(d.presetPolygons);

    rebuildRiverMask();
    updateRasterRegion(0, 0, GW - 1, GH - 1);
    renderMainCanvas();
    renderPinListUI();
    updateLayerCountsUI();
    updateLandRatioUI();
    updateScaleBarUI();
    return true;
  }

  async function boot() {
    await initBiomeTextures();
    await StampDB.init();

    renderBiomePaletteUI();
    renderStampPaletteUI();
    renderLayerStackUI();
    bindEvents();

    if (window.MapShared && window.MapShared.InputPrefs) {
      window.MapShared.InputPrefs.bindToggleButton(document.getElementById('btnPencilOnly'));
    }

    if (window.innerWidth <= 1180) {
      var rs = document.getElementById('rightSidebar');
      var rBtn = document.getElementById('btnReopenRight');
      if (rs) rs.classList.add('collapsed');
      if (rBtn) rBtn.classList.add('visible');
    }

    var hubBtn = document.getElementById('btnBackToHub');
    if (hubBtn) {
      hubBtn.addEventListener('click', async function (e) {
        e.preventDefault();
        await flushAutoSave();
        window.location.href = '../index.html';
      });
    }

    // Also save when title or scale inputs change
    ['mapTitleInput', 'scaleWidthInput', 'scaleHeightInput', 'scaleUnitSelect'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.addEventListener('change', scheduleAutoSave);
    });

    // Immediate flush on page hide / refresh
    window.addEventListener('beforeunload', function () {
      if (_autoSaveDirty) flushAutoSave();
    });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden' && _autoSaveDirty) flushAutoSave();
    });

    StampDB.onChange(renderStampPaletteUI);

    var restored = false;
    if (AutoSave) {
      try {
        var saved = await AutoSave.load(AUTOSAVE_KEY);
        if (saved && saved.data) {
          restored = applyAutoSavePayload(saved.data);
          if (restored) {
            var dt = new Date(saved.updatedAt);
            var ts = String(dt.getHours()).padStart(2, '0') + ':' + String(dt.getMinutes()).padStart(2, '0');
            updateAutoSaveLabel('💾 불러옴 (' + ts + ')', '#6ee7b7');
          }
        }
      } catch (e) {
        console.warn('AutoSave load skipped:', e);
      }
    }

    if (!restored) {
      resetToEmptyOcean(false);
      if (INITIAL_TITLE_PARAM) {
        document.getElementById('mapTitleInput').value = INITIAL_TITLE_PARAM;
      }
      updateAutoSaveLabel('💾 자동 저장 활성', '#6ee7b7');
    }

    if (window.MapShared.initCustomColorPickers) {
      window.MapShared.initCustomColorPickers();
    }

    setActiveTool(ACTION_PARAM === 'newPortal' ? 'pin' : 'land');
    _bootReady = true;

    if (!restored) {
      flushAutoSave();
    }
    if (ACTION_PARAM === 'newPortal') {
      showToast('🌀 대륙 위에서 하위 타운을 생성할 위치를 클릭해 주세요!', 'info', 3400);
    }

    setTimeout(function () {
      viewportCtrl.fitToViewport(40);
      updateScaleBarUI();
    }, 30);
  }

  boot();
})();
