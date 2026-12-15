/* ============================================================================
 * TownBuilder Complete Engine (Phase M3 + Phase M4) — town-app.js
 * - Flat Grassland Start OR TerrainBuilder Sub-Region Crop Import
 * - Drag-and-Drop Reorderable Multi-Layer Stack & Objects Panel
 * - Multi-Select Grouping + 2D Shape Boolean Merge (Union / Intersect / Subtract / XOR)
 * - Path Tool (Roads, Cobble, Walls, Palisades, Bridges, Piers, Cliffs, Dashed)
 * - Building Tool (Rect/Round/Poly Roofs + Road Auto-Populate + SAT Collision Check)
 * - StampDB Props & Scatter (Built-in + IndexedDB PNG Drag & Drop)
 * - Unified Sun Shadow (Azimuth & Altitude) + Color / Parchment / B&W Ink Themes
 * - WorldStudio .wsmap.json Export & Import + IndexedDB AutoSave
 * ============================================================================ */
(function () {
  'use strict';

  var NoiseMath = window.MapShared.NoiseMath;
  var StampDB = window.MapShared.StampDB;
  var WsMapBridge = window.MapShared.WsMapBridge;
  var AutoSave = window.MapShared.AutoSave;
  var ProjectRegistry = window.MapShared.ProjectRegistry;
  var showToast = window.MapShared.showToast;

  var CANVAS_W = 1600;
  var CANVAS_H = 1200;
  var GW = 800;
  var GH = 600;
  var CELL_COUNT = GW * GH;

  var mainCanvas = document.getElementById('mainCanvas');
  var mainCtx = mainCanvas.getContext('2d');
  var cursorCanvas = document.getElementById('cursorCanvas');
  var cursorCtx = cursorCanvas.getContext('2d');

  var rasterCanvas = document.createElement('canvas');
  rasterCanvas.width = GW;
  rasterCanvas.height = GH;
  var rasterCtx = rasterCanvas.getContext('2d');
  var rasterImgData = rasterCtx.createImageData(GW, GH);
  var rasterPixels = rasterImgData.data;

  var elevGrid = new Float32Array(CELL_COUNT);
  var groundIdGrid = new Uint8Array(CELL_COUNT);
  var landR = new Uint8Array(CELL_COUNT);
  var landG = new Uint8Array(CELL_COUNT);
  var landB = new Uint8Array(CELL_COUNT);
  var waterR = new Uint8Array(CELL_COUNT);
  var waterG = new Uint8Array(CELL_COUNT);
  var waterB = new Uint8Array(CELL_COUNT);

  var scratchShoreDist = new Int16Array(CELL_COUNT);
  var scratchInlandDist = new Int16Array(CELL_COUNT);

  function resizeTownDimensions(newGW, newGH) {
    newGW = Math.max(160, Math.min(2000, Math.round(Number(newGW) || 800)));
    newGH = Math.max(160, Math.min(2000, Math.round(Number(newGH) || 600)));
    if (newGW === GW && newGH === GH && mainCanvas.width === CANVAS_W && mainCanvas.height === CANVAS_H) {
      return;
    }
    GW = newGW;
    GH = newGH;
    CELL_COUNT = GW * GH;
    CANVAS_W = GW * 2;
    CANVAS_H = GH * 2;

    mainCanvas.width = CANVAS_W;
    mainCanvas.height = CANVAS_H;
    cursorCanvas.width = CANVAS_W;
    cursorCanvas.height = CANVAS_H;

    rasterCanvas.width = GW;
    rasterCanvas.height = GH;
    rasterCtx = rasterCanvas.getContext('2d');
    rasterImgData = rasterCtx.createImageData(GW, GH);
    rasterPixels = rasterImgData.data;

    elevGrid = new Float32Array(CELL_COUNT);
    groundIdGrid = new Uint8Array(CELL_COUNT);
    landR = new Uint8Array(CELL_COUNT);
    landG = new Uint8Array(CELL_COUNT);
    landB = new Uint8Array(CELL_COUNT);
    waterR = new Uint8Array(CELL_COUNT);
    waterG = new Uint8Array(CELL_COUNT);
    waterB = new Uint8Array(CELL_COUNT);
    scratchShoreDist = new Int16Array(CELL_COUNT);
    scratchInlandDist = new Int16Array(CELL_COUNT);

    if (typeof viewportCtrl !== 'undefined' && viewportCtrl && viewportCtrl.state) {
      viewportCtrl.state.canvasWidth = CANVAS_W;
      viewportCtrl.state.canvasHeight = CANVAS_H;
    }
  }

  function resampleSavedArraysToCurrentGrid(src, srcGW, srcGH) {
    for (var y = 0; y < GH; y++) {
      var fy = (y / Math.max(1, GH - 1)) * (srcGH - 1);
      var y0 = Math.max(0, Math.min(srcGH - 1, Math.floor(fy)));
      var y1 = Math.min(srcGH - 1, y0 + 1);
      var wy = fy - y0;
      for (var x = 0; x < GW; x++) {
        var fx = (x / Math.max(1, GW - 1)) * (srcGW - 1);
        var x0 = Math.max(0, Math.min(srcGW - 1, Math.floor(fx)));
        var x1 = Math.min(srcGW - 1, x0 + 1);
        var wx = fx - x0;
        var dstIdx = y * GW + x;

        var eTop = src.elevGrid[y0 * srcGW + x0] * (1 - wx) + src.elevGrid[y0 * srcGW + x1] * wx;
        var eBot = src.elevGrid[y1 * srcGW + x0] * (1 - wx) + src.elevGrid[y1 * srcGW + x1] * wx;
        elevGrid[dstIdx] = eTop * (1 - wy) + eBot * wy;

        var nx = wx < 0.5 ? x0 : x1;
        var ny = wy < 0.5 ? y0 : y1;
        var sIdx = ny * srcGW + nx;
        var gId = src.groundIdGrid ? src.groundIdGrid[sIdx] : 1;
        groundIdGrid[dstIdx] = gId;
        var gc = sampleGroundRGB(gId, x, y);
        landR[dstIdx] = src.landR ? src.landR[sIdx] : gc[0];
        landG[dstIdx] = src.landG ? src.landG[sIdx] : gc[1];
        landB[dstIdx] = src.landB ? src.landB[sIdx] : gc[2];
        var wc = sampleGroundRGB(20, x, y);
        waterR[dstIdx] = src.waterR ? src.waterR[sIdx] : wc[0];
        waterG[dstIdx] = src.waterG ? src.waterG[sIdx] : wc[1];
        waterB[dstIdx] = src.waterB ? src.waterB[sIdx] : wc[2];
      }
    }
  }

  /* --------------------------------------------------------------------------
   * 1. Seamless Town Ground & Water Textures (256x256)
   * -------------------------------------------------------------------------- */
  var TEX_SIZE = 256;
  var TEX_MASK = 255;

  var GROUND_DEFS = [
    { id: 1, key: 'meadow', name: '잔디 평원', target: 'land', base: [128, 148, 82], varA: [146, 162, 94], varB: [108, 128, 68], grain: 8 },
    { id: 2, key: 'dirt', name: '다져진 흙마당', target: 'land', base: [158, 132, 96], varA: [174, 148, 110], varB: [136, 112, 80], grain: 10 },
    { id: 3, key: 'paver', name: '돌바닥 광장', target: 'land', base: [148, 146, 140], varA: [166, 164, 158], varB: [126, 124, 118], grain: 11, cobble: true },
    { id: 4, key: 'gravel', name: '자갈 공터', target: 'land', base: [152, 144, 128], varA: [170, 162, 146], varB: [128, 120, 106], grain: 14 },
    { id: 5, key: 'farmland', name: '경작지 밭이랑', target: 'land', base: [156, 146, 84], varA: [176, 162, 96], varB: [128, 118, 66], grain: 9, furrows: true },
    { id: 6, key: 'sand', name: '해변 모래사장', target: 'land', base: [212, 192, 142], varA: [226, 208, 160], varB: [190, 168, 118], grain: 8 },
    { id: 7, key: 'forest_moss', name: '숲속 이끼바닥', target: 'land', base: [84, 114, 68], varA: [102, 130, 80], varB: [66, 94, 54], grain: 11 },
    { id: 8, key: 'snow', name: '설원 · 서리땅', target: 'land', base: [226, 232, 238], varA: [242, 246, 250], varB: [196, 206, 216], grain: 6 },

    { id: 20, key: 'river_sea', name: '청정 강 · 바다', target: 'water', base: [62, 102, 116], varA: [78, 120, 134], varB: [48, 84, 98], grain: 5 },
    { id: 21, key: 'canal_shoal', name: '얕은 여울/운하', target: 'water', base: [78, 138, 138], varA: [98, 158, 154], varB: [60, 116, 118], grain: 6 },
    { id: 22, key: 'moat_swamp', name: '성채 해자/연못', target: 'water', base: [68, 96, 84], varA: [84, 112, 96], varB: [52, 76, 68], grain: 6 }
  ];

  // Append bundled CyberTroll Seamless Ground & Water Texture Pack
  if (Array.isArray(window.MapShared && window.MapShared.AssetPackTextures)) {
    window.MapShared.AssetPackTextures.forEach(function (tex) {
      GROUND_DEFS.push({
        id: tex.townId || tex.id,
        key: tex.key,
        name: tex.name,
        target: tex.target,
        pack: tex.pack || 'CyberTroll',
        dataUrl: tex.dataUrl,
        base: tex.target === 'water' ? [62, 102, 120] : [204, 186, 150],
        varA: tex.target === 'water' ? [78, 120, 138] : [218, 200, 164],
        varB: tex.target === 'water' ? [46, 84, 102] : [184, 164, 128],
        grain: 4
      });
    });
  }

  var _groundTextures = new Map();
  var _canvasFillPatterns = new Map();

  function seamlessFbm(x, y, size, scale, seed, octaves) {
    var u = x / size, v = y / size;
    var su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
    var nx = u * scale, ny = v * scale;
    var n00 = NoiseMath.fbm2D(nx, ny, { seed: seed, octaves: octaves });
    var n10 = NoiseMath.fbm2D(nx - scale, ny, { seed: seed, octaves: octaves });
    var n01 = NoiseMath.fbm2D(nx, ny - scale, { seed: seed, octaves: octaves });
    var n11 = NoiseMath.fbm2D(nx - scale, ny - scale, { seed: seed, octaves: octaves });
    return (n00 * (1 - su) + n10 * su) * (1 - sv) + (n01 * (1 - su) + n11 * su) * sv;
  }

  function initGroundTextures() {
    GROUND_DEFS.forEach(function (def) {
      var rgb = new Uint8Array(TEX_SIZE * TEX_SIZE * 3);
      var patCanvas = document.createElement('canvas');
      patCanvas.width = TEX_SIZE; patCanvas.height = TEX_SIZE;
      var patCtx = patCanvas.getContext('2d');
      var patImg = patCtx.createImageData(TEX_SIZE, TEX_SIZE);
      var seed = def.id * 733 + 91;

      for (var y = 0; y < TEX_SIZE; y++) {
        for (var x = 0; x < TEX_SIZE; x++) {
          var macro = seamlessFbm(x, y, TEX_SIZE, 3.6, seed, 4) * 0.5 + 0.5;
          var fine = seamlessFbm(x, y, TEX_SIZE, 14.0, seed + 37, 2) * 0.5 + 0.5;
          var stipple = (NoiseMath.hash2D(x, y, seed + 77) - 0.5) * def.grain;

          if (def.furrows) {
            stipple += Math.sin((y / TEX_SIZE) * Math.PI * 36 + macro * 1.4) * 9;
          } else if (def.cobble) {
            var vor = NoiseMath.voronoi2D(x * 0.14, y * 0.14, { seed: seed + 12 });
            if (vor.edgeDist < 0.09) stipple -= 18;
            else stipple += (vor.cellValue - 0.5) * 14;
          }

          var mixA = NoiseMath.smoothstep(0.46, 0.86, macro);
          var mixB = NoiseMath.smoothstep(0.54, 0.14, macro);
          var r = def.base[0] * (1 - mixA - mixB) + def.varA[0] * mixA + def.varB[0] * mixB;
          var g = def.base[1] * (1 - mixA - mixB) + def.varA[1] * mixA + def.varB[1] * mixB;
          var b = def.base[2] * (1 - mixA - mixB) + def.varA[2] * mixA + def.varB[2] * mixB;
          var delta = (fine - 0.5) * def.grain * 0.8 + stipple * 0.7;

          var cr = NoiseMath.clamp(Math.round(r + delta), 0, 255);
          var cg = NoiseMath.clamp(Math.round(g + delta), 0, 255);
          var cb = NoiseMath.clamp(Math.round(b + delta), 0, 255);

          var idx3 = (y * TEX_SIZE + x) * 3;
          rgb[idx3] = cr; rgb[idx3 + 1] = cg; rgb[idx3 + 2] = cb;
          var idx4 = (y * TEX_SIZE + x) * 4;
          patImg.data[idx4] = cr; patImg.data[idx4 + 1] = cg; patImg.data[idx4 + 2] = cb; patImg.data[idx4 + 3] = 255;
        }
      }
      patCtx.putImageData(patImg, 0, 0);
      var sw = document.createElement('canvas');
      sw.width = 64; sw.height = 40;
      sw.getContext('2d').drawImage(patCanvas, 0, 0, 64, 40);

      _groundTextures.set(def.id, { def: def, rgb: rgb, patCanvas: patCanvas, swatchUrl: sw.toDataURL('image/png') });
      _canvasFillPatterns.set(def.key, mainCtx.createPattern(patCanvas, 'repeat'));
    });

    var tasks = [];
    GROUND_DEFS.forEach(function (def) {
      if (!def.dataUrl) return;
      tasks.push(new Promise(function (resolve) {
        var img = new Image();
        img.onload = function () {
          try {
            var patCanvas = document.createElement('canvas');
            patCanvas.width = TEX_SIZE; patCanvas.height = TEX_SIZE;
            var patCtx = patCanvas.getContext('2d');
            patCtx.drawImage(img, 0, 0, TEX_SIZE, TEX_SIZE);
            var imgData = patCtx.getImageData(0, 0, TEX_SIZE, TEX_SIZE).data;
            var rgb = new Uint8Array(TEX_SIZE * TEX_SIZE * 3);
            for (var i = 0, j = 0; i < imgData.length; i += 4, j += 3) {
              rgb[j] = imgData[i];
              rgb[j + 1] = imgData[i + 1];
              rgb[j + 2] = imgData[i + 2];
            }
            var sw = document.createElement('canvas');
            sw.width = 64; sw.height = 40;
            sw.getContext('2d').drawImage(patCanvas, 0, 0, 64, 40);
            _groundTextures.set(def.id, { def: def, rgb: rgb, patCanvas: patCanvas, swatchUrl: sw.toDataURL('image/png') });
            _canvasFillPatterns.set(def.key, mainCtx.createPattern(patCanvas, 'repeat'));
          } catch (e) {
            console.warn('타운 텍스처 이미지 디코딩 건너뜀:', def.name, e);
          }
          resolve();
        };
        img.onerror = function () { resolve(); };
        img.src = def.dataUrl;
      }));
    });
    return Promise.all(tasks);
  }

  function sampleGroundRGB(id, gx, gy) {
    var tex = _groundTextures.get(id) || _groundTextures.get(1);
    var tx = gx & TEX_MASK, ty = gy & TEX_MASK;
    var idx = (ty * TEX_SIZE + tx) * 3;
    var drift = NoiseMath.simplex2D(gx * 0.008, gy * 0.008, 419) * 4.5;
    return [
      NoiseMath.clamp(Math.round(tex.rgb[idx] + drift), 0, 255),
      NoiseMath.clamp(Math.round(tex.rgb[idx + 1] + drift * 0.9), 0, 255),
      NoiseMath.clamp(Math.round(tex.rgb[idx + 2] + drift * 0.75), 0, 255)
    ];
  }

  var PATH_PRESETS = [
    { id: 'dirt', name: '비포장 도로', defaultWidth: 24, defaultLayer: 'paths' },
    { id: 'cobble', name: '돌길 포장도로', defaultWidth: 22, defaultLayer: 'paths' },
    { id: 'wall', name: '석조 성벽', defaultWidth: 18, defaultLayer: 'paths' },
    { id: 'palisade', name: '목책 성루', defaultWidth: 14, defaultLayer: 'paths' },
    { id: 'bridge', name: '석조 아치교', defaultWidth: 28, defaultLayer: 'paths' },
    { id: 'pier', name: '나무 선착장', defaultWidth: 22, defaultLayer: 'paths' },
    { id: 'cliff', name: '절벽 · 언덕단차', defaultWidth: 20, defaultLayer: 'cliffs' },
    { id: 'dashed', name: '점선 · 경계선', defaultWidth: 6, defaultLayer: 'paths' }
  ];

  var ROOF_PALETTES = {
    terracotta: { light: '#c25934', dark: '#8c371c', ridge: '#521f0e', trim: '#e7d5bc' },
    slate: { light: '#64748b', dark: '#475569', ridge: '#1e293b', trim: '#cbd5e1' },
    thatch: { light: '#cbb16a', dark: '#9c8344', ridge: '#5c4b1f', trim: '#78350f' },
    royal: { light: '#3b6db3', dark: '#23477d', ridge: '#14294a', trim: '#fbbf24' },
    emerald: { light: '#2d8a6e', dark: '#1c5e4a', ridge: '#0f382c', trim: '#d1fae5' }
  };

  /* --------------------------------------------------------------------------
   * 2. Editor State, Sun Shadow & Multi-Select State
   * -------------------------------------------------------------------------- */
  var state = {
    activeTool: 'path',
    theme: 'color',
    seaLevel: 0.40,
    hillshadeStrength: 0.65,
    waterRipples: true,

    // Phase M4 Unified Sun Lighting
    sunShadowEnabled: true,
    sunDirDeg: 135,
    sunAltDeg: 42,

    brushSizePx: 28,
    snapToGrid: false,
    showGrid: true,
    gridSizePx: 40,
    gridAlpha: 0.18,

    mask: { action: 'water', shape: 'rough', roughness: 5 },
    ground: { target: 'land', landTexId: 1, waterTexId: 20, opacity: 0.80, elevMode: 'none' },

    path: {
      drawMode: 'point', presetId: 'cobble', widthPx: 22, smoothness: 0.75,
      closed: false, dashType: 'dash', dashColor: '#f8fafc', sublayer: 0, opacity: 1.0,
      recents: ['cobble', 'dirt', 'wall', 'bridge', 'pier']
    },

    shape: { geom: 'rect', fill: 'plaza', fillColor: '#eada34', stroke: 'curb', strokeColor: '#fef3c7', opacity: 1.0 },

    // Phase M4 Building State
    building: {
      mode: 'rect',            // 'rect' | 'round' | 'poly' | 'road'
      roofStyle: 'terracotta',
      rotationDeg: 0,
      collisionCheck: true
    },

    // Phase M4 Stamp/Props State
    stamp: {
      mode: 'scatter',         // 'scatter' | 'single'
      category: 'all',
      viewMode: 'grouped',     // 'grouped' | 'all'
      selectedStampId: 'group:os-oaks',
      scaleJitter: 0.22,
      rotationJitter: 0.25,
      keepHeight: true,
      spacing: 34
    },

    text: {
      content: '중앙 분수 광장', font: 'serif', size: 22,
      rotationDeg: 0, curve: 0, spacing: 3, color: '#fef3c7', outline: true
    },

    activeLayerId: 'paths',
    layers: [
      { id: 'labels', name: '지명 · 구역 라벨', type: 'vector', visible: true, locked: false, custom: false },
      { id: 'props', name: '나무 · 선박 · 소품', type: 'vector', visible: true, locked: false, custom: false },
      { id: 'buildings', name: '건물 · 성탑 지붕', type: 'vector', visible: true, locked: false, custom: false },
      { id: 'paths', name: '도로 · 성벽 · 교량', type: 'vector', visible: true, locked: false, custom: false },
      { id: 'shapes', name: '광장 · 구획 도형', type: 'vector', visible: true, locked: false, custom: false },
      { id: 'cliffs', name: '언덕 · 절벽 단차', type: 'vector', visible: true, locked: false, custom: false },
      { id: 'ground', name: '바닥 지형 (Ground)', type: 'raster', visible: true, locked: false, custom: false },
      { id: 'water', name: '수면 · 수심 (Water)', type: 'raster', visible: true, locked: false, custom: false }
    ],

    objects: [],
    selectedObjectIds: [],     // Supports multi-select!
    presetPins: [],
    presetPolygons: []
  };

  var MAX_HISTORY = 18;
  var undoStack = [];
  var redoStack = [];

  function cloneJson(v) { return JSON.parse(JSON.stringify(v || [])); }

  function captureSnapshot() {
    return {
      gw: GW,
      gh: GH,
      elev: new Float32Array(elevGrid),
      groundId: new Uint8Array(groundIdGrid),
      lR: new Uint8Array(landR), lG: new Uint8Array(landG), lB: new Uint8Array(landB),
      wR: new Uint8Array(waterR), wG: new Uint8Array(waterG), wB: new Uint8Array(waterB),
      layers: cloneJson(state.layers),
      objects: cloneJson(state.objects),
      presetPins: cloneJson(state.presetPins)
    };
  }

  function pushUndo() {
    undoStack.push(captureSnapshot());
    if (undoStack.length > MAX_HISTORY) undoStack.shift();
    redoStack.length = 0;
  }

  function restoreSnapshot(snap) {
    if (snap.gw && snap.gh && (snap.gw !== GW || snap.gh !== GH)) {
      resizeTownDimensions(snap.gw, snap.gh);
    }
    elevGrid.set(snap.elev);
    groundIdGrid.set(snap.groundId);
    landR.set(snap.lR); landG.set(snap.lG); landB.set(snap.lB);
    waterR.set(snap.wR); waterG.set(snap.wG); waterB.set(snap.wB);
    state.layers = cloneJson(snap.layers);
    state.objects = cloneJson(snap.objects);
    state.presetPins = cloneJson(snap.presetPins);
    state.selectedObjectIds = [];
    updateRasterRegion(0, 0, GW - 1, GH - 1);
    renderMainCanvas();
    renderLayerStackUI();
    renderObjectListUI();
    renderPinListUI();
    syncSelectInspectorUI();
  }

  function performUndo() {
    if (!undoStack.length) { showToast('실행 취소할 내역이 없습니다.', 'info'); return; }
    redoStack.push(captureSnapshot());
    restoreSnapshot(undoStack.pop());
  }

  function performRedo() {
    if (!redoStack.length) { showToast('다시 실행할 내역이 없습니다.', 'info'); return; }
    undoStack.push(captureSnapshot());
    restoreSnapshot(redoStack.pop());
  }

  function getLayer(id) { return state.layers.find(function (l) { return l.id === id; }); }
  function isLayerVisible(id) { var l = getLayer(id); return l ? l.visible : true; }
  function isLayerLocked(id) { var l = getLayer(id); return l ? l.locked : false; }

  function getSunShadowOffset() {
    if (!state.sunShadowEnabled || state.theme === 'ink') {
      return { enabled: false, dx: 0, dy: 0, blur: 0 };
    }
    var rad = (state.sunDirDeg * Math.PI) / 180;
    var altRad = (NoiseMath.clamp(state.sunAltDeg, 15, 80) * Math.PI) / 180;
    var len = NoiseMath.clamp(11.0 / Math.tan(altRad), 2.5, 34);
    return {
      enabled: true,
      dx: Math.cos(rad) * len,
      dy: Math.sin(rad) * len,
      blur: Math.max(2, len * 0.45),
      color: 'rgba(8, 12, 20, 0.48)'
    };
  }

  /* --------------------------------------------------------------------------
   * 3. Flat Plain Reset & Sub-Region Terrain Import
   * -------------------------------------------------------------------------- */
  function resetToFlatPlain(recordUndo) {
    if (recordUndo) pushUndo();
    for (var y = 0; y < GH; y++) {
      for (var x = 0; x < GW; x++) {
        var idx = y * GW + x;
        elevGrid[idx] = 0.45 + NoiseMath.simplex2D(x * 0.015, y * 0.015, 222) * 0.012;
        groundIdGrid[idx] = 1;
        var gc = sampleGroundRGB(1, x, y);
        landR[idx] = gc[0]; landG[idx] = gc[1]; landB[idx] = gc[2];
        var wc = sampleGroundRGB(20, x, y);
        waterR[idx] = wc[0]; waterG[idx] = wc[1]; waterB[idx] = wc[2];
      }
    }
    state.objects = [];
    state.selectedObjectIds = [];
    state.presetPins = [];
    updateRasterRegion(0, 0, GW - 1, GH - 1);
    renderMainCanvas();
    renderLayerStackUI();
    renderObjectListUI();
    renderPinListUI();
    syncSelectInspectorUI();
  }

  function mapMacroBiomeToTownGround(macroId) {
    if (macroId === 2) return 5;
    if (macroId === 3 || macroId === 4 || macroId === 5) return 7;
    if (macroId === 6) return 6;
    if (macroId === 7 || macroId === 8) return 2;
    if (macroId === 9) return 7;
    if (macroId === 10) return 8;
    return 1;
  }

  function importCroppedSubRegion(cropped, mapTitle) {
    pushUndo();
    var srcW = Number(cropped.width) || 800;
    var srcH = Number(cropped.height) || 600;
    var targetGW = srcW;
    var targetGH = srcH;

    // If cropped came from an older 800x600 snapshot whose physical scale has a different aspect ratio, compute true aspect dimensions
    if (cropped.scale && Number(cropped.scale.width) > 0 && Number(cropped.scale.height) > 0 && WsMapBridge.computeAspectGridDimensions) {
      var ideal = WsMapBridge.computeAspectGridDimensions(Number(cropped.scale.width) / Number(cropped.scale.height), 480000);
      if (srcW === 800 && srcH === 600 && (Math.abs(ideal.gw - 800) > 8 || Math.abs(ideal.gh - 600) > 8)) {
        targetGW = ideal.gw;
        targetGH = ideal.gh;
      }
    }

    resizeTownDimensions(targetGW, targetGH);

    state.seaLevel = cropped.seaLevel;
    document.getElementById('scaleWidthInput').value = cropped.scale.width;
    document.getElementById('scaleHeightInput').value = cropped.scale.height;
    document.getElementById('scaleUnitSelect').value = cropped.scale.unit;
    if (mapTitle) document.getElementById('townTitleInput').value = mapTitle + ' 하부 거점';

    for (var y = 0; y < GH; y++) {
      var sy = (targetGW === srcW && targetGH === srcH) ? y : Math.min(srcH - 1, Math.floor((y / Math.max(1, GH - 1)) * (srcH - 1)));
      for (var x = 0; x < GW; x++) {
        var sx = (targetGW === srcW && targetGH === srcH) ? x : Math.min(srcW - 1, Math.floor((x / Math.max(1, GW - 1)) * (srcW - 1)));
        var idx = y * GW + x;
        var srcIdx = sy * srcW + sx;
        var baseE = cropped.elevGrid[srcIdx];
        var coastProximity = 1.0 - NoiseMath.clamp(Math.abs(baseE - state.seaLevel) / 0.055, 0, 1);
        var microCoast = NoiseMath.fbm2D(x * 0.045, y * 0.045, { seed: 719, octaves: 3 }) * 0.016 * coastProximity;
        elevGrid[idx] = NoiseMath.clamp(baseE + microCoast, 0.02, 0.98);

        var gId = mapMacroBiomeToTownGround(cropped.biomeIdGrid[srcIdx]);
        groundIdGrid[idx] = gId;
        var gc = sampleGroundRGB(gId, x, y);
        landR[idx] = gc[0]; landG[idx] = gc[1]; landB[idx] = gc[2];
        var wc = sampleGroundRGB(20, x, y);
        waterR[idx] = wc[0]; waterG[idx] = wc[1]; waterB[idx] = wc[2];
      }
    }

    if (Array.isArray(cropped.rivers) && cropped.rivers.length > 0) {
      var rCanvas = document.createElement('canvas');
      rCanvas.width = GW; rCanvas.height = GH;
      var rCtx = rCanvas.getContext('2d');
      rCtx.lineCap = 'round'; rCtx.lineJoin = 'round'; rCtx.strokeStyle = '#ffffff';
      cropped.rivers.forEach(function (rv) {
        if (!rv.points || rv.points.length < 2) return;
        var ptsG = rv.points.map(function (p) { return { x: p[0] * GW, y: p[1] * GH }; });
        var sm = ptsG.length >= 3 ? NoiseMath.catmullRomSpline(ptsG, 10, false) : ptsG;
        rCtx.lineWidth = NoiseMath.clamp((rv.widthScale || 0.06) * GW, 10, 130);
        rCtx.beginPath();
        sm.forEach(function (p, i) { if (i === 0) rCtx.moveTo(p.x, p.y); else rCtx.lineTo(p.x, p.y); });
        rCtx.stroke();
      });
      var rData = rCtx.getImageData(0, 0, GW, GH).data;
      for (var k = 0; k < CELL_COUNT; k++) {
        var a = rData[k * 4 + 3] / 255.0;
        if (a > 0.25) elevGrid[k] = Math.min(elevGrid[k], state.seaLevel - 0.05 * a - 0.02);
      }
    }

    updateRasterRegion(0, 0, GW - 1, GH - 1);
    renderMainCanvas();
    if (typeof viewportCtrl !== 'undefined' && viewportCtrl && typeof viewportCtrl.fitToViewport === 'function') {
      viewportCtrl.fitToViewport(40);
    }
    updateScaleBarUI();
    showToast('선택한 대륙 하부 영역의 비율과 지형을 그대로 불러왔습니다!', 'success', 3000);
  }

  /* --------------------------------------------------------------------------
   * 4. Town Ground & Water Pixel Shader
   * -------------------------------------------------------------------------- */
  function updateRasterRegion(minX, minY, maxX, maxY) {
    var PAD = 16;
    var x0 = NoiseMath.clamp(Math.floor(minX) - PAD, 0, GW - 1);
    var y0 = NoiseMath.clamp(Math.floor(minY) - PAD, 0, GH - 1);
    var x1 = NoiseMath.clamp(Math.ceil(maxX) + PAD, 0, GW - 1);
    var y1 = NoiseMath.clamp(Math.ceil(maxY) + PAD, 0, GH - 1);

    var cx0 = Math.max(0, x0 - 14), cy0 = Math.max(0, y0 - 14);
    var cx1 = Math.min(GW - 1, x1 + 14), cy1 = Math.min(GH - 1, y1 + 14);
    var sea = state.seaLevel;
    var showGround = isLayerVisible('ground');
    var showWater = isLayerVisible('water');
    var theme = state.theme;

    var INF = 9999;
    for (var y = cy0; y <= cy1; y++) {
      var rOff = y * GW;
      for (var x = cx0; x <= cx1; x++) {
        var idx = rOff + x;
        var isLand = elevGrid[idx] >= sea;
        scratchShoreDist[idx] = isLand ? 0 : INF;
        scratchInlandDist[idx] = isLand ? INF : 0;
      }
    }

    for (var fy = cy0 + 1; fy <= cy1; fy++) {
      var ro = fy * GW, po = (fy - 1) * GW;
      for (var fx = cx0 + 1; fx < cx1; fx++) {
        var fi = ro + fx;
        if (scratchShoreDist[fi] > 0) scratchShoreDist[fi] = Math.min(scratchShoreDist[fi], scratchShoreDist[fi - 1] + 3, scratchShoreDist[po + fx] + 3, scratchShoreDist[po + fx - 1] + 4, scratchShoreDist[po + fx + 1] + 4);
        if (scratchInlandDist[fi] > 0) scratchInlandDist[fi] = Math.min(scratchInlandDist[fi], scratchInlandDist[fi - 1] + 3, scratchInlandDist[po + fx] + 3, scratchInlandDist[po + fx - 1] + 4, scratchInlandDist[po + fx + 1] + 4);
      }
    }
    for (var by = cy1 - 1; by >= cy0; by--) {
      var bro = by * GW, bno = (by + 1) * GW;
      for (var bx = cx1 - 1; bx > cx0; bx--) {
        var bi = bro + bx;
        if (scratchShoreDist[bi] > 0) scratchShoreDist[bi] = Math.min(scratchShoreDist[bi], scratchShoreDist[bi + 1] + 3, scratchShoreDist[bno + bx] + 3, scratchShoreDist[bno + bx + 1] + 4, scratchShoreDist[bno + bx - 1] + 4);
        if (scratchInlandDist[bi] > 0) scratchInlandDist[bi] = Math.min(scratchInlandDist[bi], scratchInlandDist[bi + 1] + 3, scratchInlandDist[bno + bx] + 3, scratchInlandDist[bno + bx + 1] + 4, scratchInlandDist[bno + bx - 1] + 4);
      }
    }

    var sunRad = (state.sunDirDeg * Math.PI) / 180;
    var lx = -Math.cos(sunRad) * 0.72, ly = -Math.sin(sunRad) * 0.72, lz = 0.65;
    var hillAmt = state.hillshadeStrength;

    for (var py = y0; py <= y1; py++) {
      var row = py * GW;
      var yPrev = Math.max(0, py - 1) * GW, yNext = Math.min(GH - 1, py + 1) * GW;
      for (var px = x0; px <= x1; px++) {
        var cell = row + px;
        var pOff4 = cell * 4;
        var elev = elevGrid[cell];
        var isLandCell = elev >= sea;
        var outR, outG, outB;

        if (!isLandCell) {
          if (!showWater) {
            outR = 18; outG = 22; outB = 30;
          } else {
            var depth = NoiseMath.clamp((sea - elev) / 0.25, 0, 1);
            var shd = 1.04 - depth * 0.22;
            outR = waterR[cell] * shd; outG = waterG[cell] * shd; outB = waterB[cell] * shd;
            var sDist = scratchShoreDist[cell] / 3.0;
            if (state.waterRipples && sDist > 0 && sDist < 14.0) {
              var glowT = Math.pow(1.0 - sDist / 14.0, 2) * 0.56;
              outR = outR * (1 - glowT) + 124 * glowT;
              outG = outG * (1 - glowT) + 178 * glowT;
              outB = outB * (1 - glowT) + 172 * glowT;
              var wb = NoiseMath.simplex2D(px * 0.09, py * 0.09, 505);
              if (wb > -0.22 && (Math.abs(sDist - 3.4) < 0.45 || (Math.abs(sDist - 7.2) < 0.42 && wb > 0.0))) {
                outR = outR * 0.72 + 225 * 0.28; outG = outG * 0.72 + 240 * 0.28; outB = outB * 0.72 + 238 * 0.28;
              }
            }
            if (sDist > 0 && sDist <= 1.35) {
              var em = sDist <= 1.0 ? 0.85 : 0.42;
              outR = outR * (1 - em) + 26 * em; outG = outG * (1 - em) + 30 * em; outB = outB * (1 - em) + 34 * em;
            }
          }
        } else {
          if (!showGround) {
            outR = 32; outG = 38; outB = 46;
          } else {
            outR = landR[cell]; outG = landG[cell]; outB = landB[cell];
            var inDist = scratchInlandDist[cell] / 3.0;
            if (inDist <= 3.0 && elev < sea + 0.08) {
              var sandMix = (1.0 - inDist / 3.0) * 0.48;
              outR = outR * (1 - sandMix) + 206 * sandMix; outG = outG * (1 - sandMix) + 186 * sandMix; outB = outB * (1 - sandMix) + 138 * sandMix;
            }
            if (hillAmt > 0.01) {
              var xPrev = Math.max(0, px - 1), xNext = Math.min(GW - 1, px + 1);
              var dzdx = (elevGrid[row + xNext] - elevGrid[row + xPrev]) * 24.0;
              var dzdy = (elevGrid[yNext + px] - elevGrid[yPrev + px]) * 24.0;
              var invL = 1.0 / Math.sqrt(dzdx * dzdx + dzdy * dzdy + 1.0);
              var dot = (-dzdx * lx - dzdy * ly + lz) * invL;
              var ld = (dot - lz) * 1.55 * hillAmt;
              if (ld >= 0) { outR += ld * 125; outG += ld * 118; outB += ld * 96; }
              else { outR *= (1 + ld * 0.70); outG *= (1 + ld * 0.66); outB *= (1 + ld * 0.58); }
            }
          }
        }

        if (theme === 'parchment') {
          var lumP = 0.299 * outR + 0.587 * outG + 0.114 * outB;
          if (!isLandCell) {
            outR = lumP * 0.88 + 104; outG = lumP * 0.82 + 86; outB = lumP * 0.64 + 56;
            if (scratchShoreDist[cell] / 3.0 <= 1.38) { outR = 62; outG = 46; outB = 30; }
          } else {
            outR = outR * 0.38 + (lumP * 0.95 + 86) * 0.62;
            outG = outG * 0.36 + (lumP * 0.86 + 66) * 0.64;
            outB = outB * 0.28 + (lumP * 0.66 + 38) * 0.72;
          }
        } else if (theme === 'ink') {
          var sDistI = scratchShoreDist[cell] / 3.0;
          if (!isLandCell) {
            var isBank = sDistI > 0 && sDistI <= 1.48;
            outR = isBank ? 20 : 238; outG = isBank ? 22 : 240; outB = isBank ? 26 : 244;
          } else {
            var lumI = 0.299 * outR + 0.587 * outG + 0.114 * outB;
            var p = NoiseMath.clamp(202 + (lumI - 120) * 0.45, 150, 252);
            outR = p; outG = p; outB = p - 2;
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
   * 5. Path, Shape, Building, Stamp & Text Renderers (With Unified Sun Shadow!)
   * -------------------------------------------------------------------------- */
  function traceCanvasPolyline(ctx, pts, closed) {
    if (!pts || pts.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    if (closed) ctx.closePath();
  }

  function getSmoothedPathPoints(obj) {
    var raw = obj.points || [];
    if (raw.length < 2) return raw;
    if ((obj.smoothness || 0) <= 0.08 || raw.length < 3) return raw;
    return NoiseMath.catmullRomSpline(raw, Math.max(3, Math.round((obj.smoothness || 0.75) * 12)), !!obj.closed);
  }

  function renderPathObject(ctx, obj, theme, shadow) {
    var pts = getSmoothedPathPoints(obj);
    if (!pts || pts.length < 2) return;
    var w = obj.widthPx || 22, closed = !!obj.closed;
    var ink = theme === 'ink', parch = theme === 'parchment';

    ctx.save();
    ctx.globalAlpha = obj.opacity !== undefined ? obj.opacity : 1.0;
    ctx.lineCap = closed ? 'round' : 'butt';
    ctx.lineJoin = 'round';

    if (obj.presetId === 'dirt') {
      ctx.lineCap = 'round';
      ctx.strokeStyle = ink ? '#64748b' : 'rgba(58, 42, 24, 0.55)';
      ctx.lineWidth = w + 4; traceCanvasPolyline(ctx, pts, closed); ctx.stroke();
      ctx.strokeStyle = ink ? '#e2e8f0' : parch ? '#c4aa7d' : '#b08d62';
      ctx.lineWidth = w; traceCanvasPolyline(ctx, pts, closed); ctx.stroke();
      ctx.setLineDash([10, 8]);
      ctx.strokeStyle = ink ? '#94a3b8' : 'rgba(92, 68, 42, 0.38)';
      ctx.lineWidth = Math.max(1.5, w * 0.42); traceCanvasPolyline(ctx, pts, closed); ctx.stroke();
      ctx.setLineDash([]);
    } else if (obj.presetId === 'cobble') {
      ctx.strokeStyle = ink ? '#0f172a' : '#2d3138';
      ctx.lineWidth = w + 4; traceCanvasPolyline(ctx, pts, closed); ctx.stroke();
      ctx.strokeStyle = ink ? '#f1f5f9' : (_canvasFillPatterns.get('paver') || '#9ca3af');
      ctx.lineWidth = w; traceCanvasPolyline(ctx, pts, closed); ctx.stroke();
      var cSamples = NoiseMath.resamplePathByArcLength(pts, Math.max(8, w * 0.48), closed);
      ctx.strokeStyle = ink ? 'rgba(15,23,42,0.45)' : 'rgba(30, 35, 42, 0.36)';
      ctx.lineWidth = 1.1;
      cSamples.forEach(function (s, idx) {
        ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.angle);
        ctx.beginPath(); ctx.moveTo(0, -w * 0.48); ctx.lineTo(0, w * 0.48);
        if (idx % 2 === 0) { ctx.moveTo(0, 0); ctx.lineTo(w * 0.45, 0); }
        else { ctx.moveTo(0, -w * 0.22); ctx.lineTo(w * 0.45, -w * 0.22); ctx.moveTo(0, w * 0.22); ctx.lineTo(w * 0.45, w * 0.22); }
        ctx.stroke(); ctx.restore();
      });
    } else if (obj.presetId === 'wall') {
      if (shadow && shadow.enabled) {
        ctx.save(); ctx.translate(shadow.dx * 0.85, shadow.dy * 0.85);
        ctx.strokeStyle = shadow.color; ctx.lineWidth = w + 4;
        traceCanvasPolyline(ctx, pts, closed); ctx.stroke(); ctx.restore();
      }
      ctx.strokeStyle = ink ? '#0f172a' : '#1e242d'; ctx.lineWidth = w + 4; traceCanvasPolyline(ctx, pts, closed); ctx.stroke();
      ctx.strokeStyle = ink ? '#cbd5e1' : parch ? '#a89982' : '#7c8796'; ctx.lineWidth = w; traceCanvasPolyline(ctx, pts, closed); ctx.stroke();
      ctx.strokeStyle = ink ? '#ffffff' : parch ? '#cfc2ab' : '#aeb7c4'; ctx.lineWidth = Math.max(3, w * 0.48); traceCanvasPolyline(ctx, pts, closed); ctx.stroke();
      var mStep = Math.max(11, w * 0.85);
      var mSamples = NoiseMath.resamplePathByArcLength(pts, mStep, closed);
      var mLen = mStep * 0.52, mThk = Math.max(3, w * 0.24);
      ctx.fillStyle = ink ? '#e2e8f0' : parch ? '#8f7f68' : '#64748b'; ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 1.2;
      mSamples.forEach(function (s) {
        ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.angle);
        ctx.fillRect(-mLen * 0.5, -w * 0.56, mLen, mThk); ctx.strokeRect(-mLen * 0.5, -w * 0.56, mLen, mThk);
        ctx.fillRect(-mLen * 0.5, w * 0.56 - mThk, mLen, mThk); ctx.strokeRect(-mLen * 0.5, w * 0.56 - mThk, mLen, mThk);
        ctx.restore();
      });
    } else if (obj.presetId === 'palisade') {
      var logR = Math.max(3.5, w * 0.34);
      var pSamples = NoiseMath.resamplePathByArcLength(pts, logR * 1.72, closed);
      pSamples.forEach(function (s, idx) {
        ctx.beginPath(); ctx.arc(s.x, s.y, logR, 0, Math.PI * 2);
        ctx.fillStyle = ink ? '#e2e8f0' : (idx % 2 === 0 ? '#855832' : '#734a28');
        ctx.fill(); ctx.lineWidth = 1.4; ctx.strokeStyle = ink ? '#0f172a' : '#2e1b0d'; ctx.stroke();
      });
    } else if (obj.presetId === 'bridge') {
      if (shadow && shadow.enabled) {
        ctx.save(); ctx.translate(shadow.dx * 0.9, shadow.dy * 0.9);
        ctx.strokeStyle = shadow.color; ctx.lineWidth = w + 6;
        traceCanvasPolyline(ctx, pts, false); ctx.stroke(); ctx.restore();
      }
      var pierSamples = NoiseMath.resamplePathByArcLength(pts, Math.max(32, w * 1.45), false);
      ctx.fillStyle = ink ? '#cbd5e1' : '#64748b'; ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 1.5;
      pierSamples.forEach(function (s, idx) {
        if (idx === 0 || idx === pierSamples.length - 1) return;
        ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.angle);
        ctx.beginPath(); ctx.moveTo(-7, -w * 0.5); ctx.lineTo(0, -w * 0.78); ctx.lineTo(7, -w * 0.5);
        ctx.moveTo(-7, w * 0.5); ctx.lineTo(0, w * 0.78); ctx.lineTo(7, w * 0.5);
        ctx.fill(); ctx.stroke(); ctx.restore();
      });
      ctx.strokeStyle = '#1e293b'; ctx.lineWidth = w + 5; traceCanvasPolyline(ctx, pts, false); ctx.stroke();
      ctx.strokeStyle = ink ? '#cbd5e1' : '#78716c'; ctx.lineWidth = w + 2; traceCanvasPolyline(ctx, pts, false); ctx.stroke();
      ctx.strokeStyle = ink ? '#f8fafc' : parch ? '#cbbfa8' : '#b8b2a8'; ctx.lineWidth = Math.max(4, w * 0.74); traceCanvasPolyline(ctx, pts, false); ctx.stroke();
    } else if (obj.presetId === 'pier') {
      ctx.strokeStyle = ink ? '#334155' : '#4a2e16'; ctx.lineWidth = w * 0.76; traceCanvasPolyline(ctx, pts, false); ctx.stroke();
      var dkSamples = NoiseMath.resamplePathByArcLength(pts, 7.5, false);
      dkSamples.forEach(function (s, idx) {
        ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.angle);
        ctx.fillStyle = ink ? '#ffffff' : (idx % 2 === 0 ? '#966336' : '#85552c');
        ctx.strokeStyle = ink ? '#0f172a' : '#38200d'; ctx.lineWidth = 1.1;
        ctx.fillRect(-2.8, -w * 0.5, 5.6, w); ctx.strokeRect(-2.8, -w * 0.5, 5.6, w);
        if (idx % 5 === 0) {
          [-w * 0.52, w * 0.52].forEach(function (py) {
            ctx.beginPath(); ctx.arc(0, py, 2.8, 0, Math.PI * 2);
            ctx.fillStyle = ink ? '#94a3b8' : '#d6a86c'; ctx.fill(); ctx.stroke();
          });
        }
        ctx.restore();
      });
    } else if (obj.presetId === 'cliff') {
      ctx.lineCap = 'round';
      ctx.strokeStyle = ink ? '#0f172a' : '#292524'; ctx.lineWidth = 2.8; traceCanvasPolyline(ctx, pts, closed); ctx.stroke();
      var clSamples = NoiseMath.resamplePathByArcLength(pts, 7, closed);
      clSamples.forEach(function (s, idx) {
        var tLen = (idx % 3 === 0 ? 1.0 : idx % 2 === 0 ? 0.65 : 0.42) * w;
        ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x + s.nx * tLen, s.y + s.ny * tLen);
        ctx.strokeStyle = ink ? '#1e293b' : 'rgba(41, 37, 36, 0.78)';
        ctx.lineWidth = idx % 3 === 0 ? 2.0 : 1.2; ctx.stroke();
      });
    } else {
      ctx.lineCap = 'round';
      if (obj.dashType === 'dot') ctx.setLineDash([2, w * 1.8]);
      else if (obj.dashType === 'dash') ctx.setLineDash([w * 2.4, w * 1.6]);
      else ctx.setLineDash([]);
      ctx.strokeStyle = ink ? '#0f172a' : parch ? '#4a3723' : (obj.dashColor || '#f8fafc');
      ctx.lineWidth = w; traceCanvasPolyline(ctx, pts, closed); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  function traceShapePath(ctx, obj) {
    ctx.beginPath();
    if (obj.geom === 'rect') {
      ctx.rect(obj.x, obj.y, obj.w, obj.h);
    } else if (obj.geom === 'circle') {
      ctx.ellipse(obj.cx, obj.cy, Math.abs(obj.rx), Math.abs(obj.ry), 0, 0, Math.PI * 2);
    } else if (obj.contours && Array.isArray(obj.contours)) {
      obj.contours.forEach(function (ring) {
        if (!ring || ring.length < 3) return;
        ctx.moveTo(ring[0].x, ring[0].y);
        for (var i = 1; i < ring.length; i++) ctx.lineTo(ring[i].x, ring[i].y);
        ctx.closePath();
      });
    } else if (obj.points && obj.points.length >= 3) {
      ctx.moveTo(obj.points[0].x, obj.points[0].y);
      for (var i = 1; i < obj.points.length; i++) ctx.lineTo(obj.points[i].x, obj.points[i].y);
      ctx.closePath();
    }
  }

  function renderShapeObject(ctx, obj, theme) {
    var ink = theme === 'ink';
    ctx.save();
    ctx.globalAlpha = obj.opacity !== undefined ? obj.opacity : 1.0;
    traceShapePath(ctx, obj);

    if (obj.fill && obj.fill !== 'none') {
      if (obj.fill === 'color') ctx.fillStyle = ink ? '#e2e8f0' : (obj.fillColor || '#eada34');
      else if (ink) ctx.fillStyle = obj.fill === 'plaza' ? '#f1f5f9' : '#e2e8f0';
      else if (obj.fill === 'plaza') ctx.fillStyle = _canvasFillPatterns.get('paver') || '#9ca3af';
      else if (obj.fill === 'cobble') ctx.fillStyle = _canvasFillPatterns.get('gravel') || '#a8a29e';
      else if (obj.fill === 'farm') ctx.fillStyle = _canvasFillPatterns.get('farmland') || '#a3a35c';
      else if (obj.fill === 'dirt') ctx.fillStyle = _canvasFillPatterns.get('dirt') || '#9c825e';
      else if (obj.fill === 'wood') ctx.fillStyle = '#8b5a2b';
      ctx.fill('evenodd');
    }

    if (obj.stroke && obj.stroke !== 'none') {
      if (obj.stroke === 'curb') {
        ctx.lineWidth = 4; ctx.strokeStyle = ink ? '#0f172a' : '#334155'; ctx.stroke();
        ctx.lineWidth = 1.6; ctx.strokeStyle = '#cbd5e1'; ctx.stroke();
      } else if (obj.stroke === 'wall') {
        ctx.lineWidth = 10; ctx.strokeStyle = '#1e293b'; ctx.stroke();
        ctx.lineWidth = 6; ctx.strokeStyle = ink ? '#e2e8f0' : '#94a3b8'; ctx.stroke();
      } else if (obj.stroke === 'fence') {
        ctx.lineWidth = 3.5; ctx.strokeStyle = ink ? '#0f172a' : '#5c3a21'; ctx.stroke();
      } else if (obj.stroke === 'dashed') {
        ctx.setLineDash([8, 6]); ctx.lineWidth = 2.4; ctx.strokeStyle = ink ? '#0f172a' : (obj.strokeColor || '#fef3c7'); ctx.stroke(); ctx.setLineDash([]);
      } else if (obj.stroke === 'color') {
        ctx.lineWidth = 3.2; ctx.strokeStyle = ink ? '#0f172a' : (obj.strokeColor || '#fef3c7'); ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Phase M4 Building Renderer (Gable Roof, Round Tower Dome, Polygon Roof + Sun Shadow)
  function renderBuildingObject(ctx, obj, theme, shadow) {
    var ink = theme === 'ink', parch = theme === 'parchment';
    var pal = ROOF_PALETTES[obj.roofStyle || 'terracotta'] || ROOF_PALETTES.terracotta;
    var lightC = ink ? '#ffffff' : parch ? '#cbb793' : pal.light;
    var darkC = ink ? '#d1d5db' : parch ? '#9e8966' : pal.dark;
    var ridgeC = ink ? '#0f172a' : pal.ridge;

    ctx.save();
    ctx.globalAlpha = obj.opacity !== undefined ? obj.opacity : 1.0;

    if (obj.bldgMode === 'round') {
      var r = Math.max(10, obj.radius || 26);
      ctx.translate(obj.cx, obj.cy);
      if (shadow && shadow.enabled) {
        ctx.shadowOffsetX = shadow.dx; ctx.shadowOffsetY = shadow.dy;
        ctx.shadowBlur = shadow.blur; ctx.shadowColor = shadow.color;
      }
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fillStyle = darkC; ctx.fill();
      ctx.shadowColor = 'transparent';

      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, r, -Math.PI * 0.9, Math.PI * 0.1); ctx.closePath();
      ctx.fillStyle = lightC; ctx.fill();

      ctx.strokeStyle = ridgeC; ctx.lineWidth = 1.3;
      for (var i = 0; i < 8; i++) {
        var a = (i * Math.PI) / 4;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); ctx.stroke();
      }
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.lineWidth = 2.2; ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, r * 0.18, 0, Math.PI * 2); ctx.fillStyle = pal.trim; ctx.fill(); ctx.stroke();
    } else if (obj.bldgMode === 'poly' && obj.points && obj.points.length >= 3) {
      if (shadow && shadow.enabled) {
        ctx.shadowOffsetX = shadow.dx; ctx.shadowOffsetY = shadow.dy;
        ctx.shadowBlur = shadow.blur; ctx.shadowColor = shadow.color;
      }
      ctx.beginPath();
      ctx.moveTo(obj.points[0].x, obj.points[0].y);
      var sumX = obj.points[0].x, sumY = obj.points[0].y;
      for (var k = 1; k < obj.points.length; k++) {
        ctx.lineTo(obj.points[k].x, obj.points[k].y);
        sumX += obj.points[k].x; sumY += obj.points[k].y;
      }
      ctx.closePath();
      ctx.fillStyle = lightC; ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = ridgeC; ctx.lineWidth = 2.2; ctx.stroke();

      var cxP = sumX / obj.points.length, cyP = sumY / obj.points.length;
      ctx.lineWidth = 1.4;
      obj.points.forEach(function (pt) {
        ctx.beginPath(); ctx.moveTo(cxP, cyP); ctx.lineTo(pt.x, pt.y); ctx.stroke();
      });
    } else {
      // Rectangular Pitched-Roof House
      var w = Math.max(14, obj.w || 54), h = Math.max(12, obj.h || 36);
      ctx.translate(obj.cx, obj.cy);
      if (obj.rotRad) ctx.rotate(obj.rotRad);

      if (shadow && shadow.enabled) {
        ctx.shadowOffsetX = shadow.dx; ctx.shadowOffsetY = shadow.dy;
        ctx.shadowBlur = shadow.blur; ctx.shadowColor = shadow.color;
      }
      ctx.fillStyle = lightC;
      ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
      ctx.shadowColor = 'transparent';

      ctx.fillStyle = darkC;
      ctx.fillRect(-w * 0.5, 0, w, h * 0.5);

      ctx.strokeStyle = ink ? '#475569' : 'rgba(20, 12, 8, 0.25)';
      ctx.lineWidth = 1;
      var step = Math.max(6, w / 7);
      for (var sx = -w * 0.5 + step; sx < w * 0.5; sx += step) {
        ctx.beginPath(); ctx.moveTo(sx, -h * 0.5); ctx.lineTo(sx, h * 0.5); ctx.stroke();
      }

      ctx.strokeStyle = ridgeC; ctx.lineWidth = 2.0;
      ctx.strokeRect(-w * 0.5, -h * 0.5, w, h);
      ctx.beginPath(); ctx.moveTo(-w * 0.5, 0); ctx.lineTo(w * 0.5, 0); ctx.stroke();
    }

    ctx.restore();
  }

  function renderTextObject(ctx, obj, theme) {
    if (!obj.text) return;
    var ink = theme === 'ink', parch = theme === 'parchment';
    var fillCol = ink ? '#0f172a' : parch ? '#2b1d10' : (obj.color || '#fef3c7');
    var haloCol = ink ? 'rgba(255,255,255,0.92)' : parch ? 'rgba(236,222,194,0.9)' : 'rgba(10, 14, 22, 0.88)';
    var fam = obj.font === 'sans' ? '"Pretendard", "Malgun Gothic", sans-serif' : 'Georgia, "Batang", serif';
    var wt = obj.font === 'italic' ? 'italic 600' : '700';
    var sz = obj.size || 22;

    ctx.save();
    ctx.globalAlpha = obj.opacity !== undefined ? obj.opacity : 1.0;
    if (Math.abs(obj.curve || 0) > 2) {
      var span = Math.max(120, obj.text.length * (sz * 0.85 + (obj.spacing || 2)));
      var sagitta = (obj.curve / 100) * span * 0.34;
      var rot = ((obj.rotationDeg || 0) * Math.PI) / 180;
      var cosR = Math.cos(rot), sinR = Math.sin(rot);
      var arcPts = [];
      for (var i = 0; i <= 8; i++) {
        var u = (i / 8) * 2 - 1;
        var lx = u * span * 0.5, ly = (u * u - 1) * sagitta;
        arcPts.push({ x: obj.x + lx * cosR - ly * sinR, y: obj.y + lx * sinR + ly * cosR });
      }
      NoiseMath.drawCurvedText(ctx, obj.text, arcPts, {
        fontSize: sz, fontFamily: fam, fontWeight: wt, letterSpacing: obj.spacing || 2,
        fillStyle: fillCol, strokeStyle: obj.outline !== false ? haloCol : null,
        lineWidth: obj.outline !== false ? Math.max(3, sz * 0.18) : 0
      });
    } else {
      ctx.translate(obj.x, obj.y);
      if (obj.rotationDeg) ctx.rotate((obj.rotationDeg * Math.PI) / 180);
      ctx.font = wt + ' ' + sz + 'px ' + fam;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (obj.outline !== false) {
        ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(3, sz * 0.18); ctx.strokeStyle = haloCol; ctx.strokeText(obj.text, 0, 0);
      }
      ctx.fillStyle = fillCol; ctx.fillText(obj.text, 0, 0);
    }
    ctx.restore();
  }

  /* --------------------------------------------------------------------------
   * 6. 2D Shape Boolean Engine (Union / Intersect / Subtract / XOR)
   *    Uses local 240x240 supersampled raster + Marching Squares + RDP Simplify
   * -------------------------------------------------------------------------- */
  function rdpSimplify(pts, eps) {
    if (pts.length <= 4) return pts;
    var dmax = 0, index = 0, end = pts.length - 1;
    for (var i = 1; i < end; i++) {
      var d = NoiseMath.distToSegment(pts[i].x, pts[i].y, pts[0].x, pts[0].y, pts[end].x, pts[end].y).distance;
      if (d > dmax) { index = i; dmax = d; }
    }
    if (dmax > eps) {
      var res1 = rdpSimplify(pts.slice(0, index + 1), eps);
      var res2 = rdpSimplify(pts.slice(index), eps);
      return res1.slice(0, -1).concat(res2);
    }
    return [pts[0], pts[end]];
  }

  function extractContoursFromBinaryGrid(grid, w, h) {
    var segs = [];
    for (var y = 0; y < h - 1; y++) {
      for (var x = 0; x < w - 1; x++) {
        var tl = grid[y * w + x] ? 8 : 0;
        var tr = grid[y * w + (x + 1)] ? 4 : 0;
        var br = grid[(y + 1) * w + (x + 1)] ? 2 : 0;
        var bl = grid[(y + 1) * w + x] ? 1 : 0;
        var code = tl | tr | br | bl;
        if (code === 0 || code === 15) continue;

        var top = { x: x + 0.5, y: y };
        var right = { x: x + 1, y: y + 0.5 };
        var bot = { x: x + 0.5, y: y + 1 };
        var left = { x: x, y: y + 0.5 };

        switch (code) {
          case 1: segs.push([left, bot]); break;
          case 2: segs.push([bot, right]); break;
          case 3: segs.push([left, right]); break;
          case 4: segs.push([top, right]); break;
          case 5: segs.push([left, top], [bot, right]); break;
          case 6: segs.push([top, bot]); break;
          case 7: segs.push([left, top]); break;
          case 8: segs.push([top, left]); break;
          case 9: segs.push([top, bot]); break;
          case 10: segs.push([top, right], [left, bot]); break;
          case 11: segs.push([top, right]); break;
          case 12: segs.push([right, left]); break;
          case 13: segs.push([bot, right]); break;
          case 14: segs.push([left, bot]); break;
        }
      }
    }

    // Stitch segments into closed loops
    var keyOf = function (p) { return Math.round(p.x * 2) + ',' + Math.round(p.y * 2); };
    var adj = new Map();
    segs.forEach(function (s, idx) {
      var k0 = keyOf(s[0]), k1 = keyOf(s[1]);
      if (!adj.has(k0)) adj.set(k0, []);
      if (!adj.has(k1)) adj.set(k1, []);
      adj.get(k0).push({ idx: idx, pt: s[1], k: k1 });
      adj.get(k1).push({ idx: idx, pt: s[0], k: k0 });
    });

    var used = new Uint8Array(segs.length);
    var loops = [];
    for (var i = 0; i < segs.length; i++) {
      if (used[i]) continue;
      used[i] = 1;
      var loop = [segs[i][0], segs[i][1]];
      var startK = keyOf(segs[i][0]);
      var currK = keyOf(segs[i][1]);
      var guard = 0;
      while (currK !== startK && guard++ < 8000) {
        var edges = adj.get(currK) || [];
        var nextEdge = null;
        for (var e = 0; e < edges.length; e++) {
          if (!used[edges[e].idx]) { nextEdge = edges[e]; break; }
        }
        if (!nextEdge) break;
        used[nextEdge.idx] = 1;
        loop.push(nextEdge.pt);
        currK = nextEdge.k;
      }
      if (loop.length >= 4) loops.push(loop);
    }
    return loops;
  }

  function applyBooleanMergeToSelectedShapes(op) {
    var shapes = state.objects.filter(function (o) {
      return state.selectedObjectIds.indexOf(o.id) >= 0 && o.kind === 'shape';
    });
    if (shapes.length < 2) {
      showToast('불리언 병합을 위해 2개 이상의 구획 도형을 선택해 주세요.', 'warn');
      return;
    }

    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    shapes.forEach(function (sh) {
      var b = getObjectBounds(sh);
      if (b.x < minX) minX = b.x;
      if (b.y < minY) minY = b.y;
      if (b.x + b.w > maxX) maxX = b.x + b.w;
      if (b.y + b.h > maxY) maxY = b.y + b.h;
    });

    var pad = 12;
    minX -= pad; minY -= pad; maxX += pad; maxY += pad;
    var bw = Math.max(20, maxX - minX), bh = Math.max(20, maxY - minY);
    var RES = 240;

    function rasterizeShapeMask(sh) {
      var c = document.createElement('canvas');
      c.width = RES; c.height = RES;
      var cx = c.getContext('2d');
      cx.scale(RES / bw, RES / bh);
      cx.translate(-minX, -minY);
      traceShapePath(cx, sh);
      cx.fillStyle = '#ffffff';
      cx.fill('evenodd');
      var d = cx.getImageData(0, 0, RES, RES).data;
      var mask = new Uint8Array(RES * RES);
      for (var i = 0; i < RES * RES; i++) mask[i] = d[i * 4 + 3] > 127 ? 1 : 0;
      return mask;
    }

    var acc = rasterizeShapeMask(shapes[0]);
    for (var s = 1; s < shapes.length; s++) {
      var m = rasterizeShapeMask(shapes[s]);
      for (var i = 0; i < RES * RES; i++) {
        if (op === 'union') acc[i] = acc[i] | m[i];
        else if (op === 'intersect') acc[i] = acc[i] & m[i];
        else if (op === 'subtract') acc[i] = acc[i] & (1 - m[i]);
        else if (op === 'xor') acc[i] = acc[i] ^ m[i];
      }
    }

    var rawLoops = extractContoursFromBinaryGrid(acc, RES, RES);
    if (rawLoops.length === 0) {
      showToast('병합 결과 남은 영역이 없습니다.', 'warn');
      return;
    }

    var contours = rawLoops.map(function (loop) {
      var worldPts = loop.map(function (pt) {
        return { x: minX + (pt.x / RES) * bw, y: minY + (pt.y / RES) * bh };
      });
      return rdpSimplify(worldPts, 1.3);
    }).filter(function (c) { return c.length >= 3; });

    if (contours.length === 0) return;

    pushUndo();
    var primary = shapes[0];
    var opNames = { union: '합집합', intersect: '교집합', subtract: '차집합', xor: '여집합' };
    var mergedObj = {
      id: 'obj-' + Date.now(),
      kind: 'shape',
      geom: 'poly',
      name: (opNames[op] || '병합') + ' 구획 #' + (state.objects.length + 1),
      layerId: primary.layerId,
      fill: primary.fill,
      fillColor: primary.fillColor || state.shape.fillColor,
      stroke: primary.stroke,
      strokeColor: primary.strokeColor || state.shape.strokeColor,
      opacity: primary.opacity,
      sublayer: primary.sublayer || 0,
      visible: true,
      locked: false,
      contours: contours,
      points: contours[0]
    };

    var removeIds = new Set(shapes.map(function (sh) { return sh.id; }));
    state.objects = state.objects.filter(function (o) { return !removeIds.has(o.id); });
    state.objects.push(mergedObj);
    state.selectedObjectIds = [mergedObj.id];

    renderMainCanvas();
    renderLayerStackUI();
    renderObjectListUI();
    syncSelectInspectorUI();
    showToast('[' + (opNames[op] || '병합') + '] 1개의 도형으로 병합 완료!', 'success');
  }

  /* --------------------------------------------------------------------------
   * 7. Building Collision Check (SAT) & Road Auto-Population (Phase M4)
   * -------------------------------------------------------------------------- */
  function buildingToCollisionPoly(obj) {
    if (obj.kind === 'building') {
      if (obj.bldgMode === 'round') {
        var r = obj.radius || 24;
        var pts = [];
        for (var i = 0; i < 8; i++) {
          var a = (i * Math.PI) / 4;
          pts.push({ x: obj.cx + Math.cos(a) * r, y: obj.cy + Math.sin(a) * r });
        }
        return pts;
      }
      if (obj.bldgMode === 'poly' && obj.points) return obj.points;
      return NoiseMath.rectToPolygon(obj.cx, obj.cy, obj.w || 54, obj.h || 36, obj.rotRad || 0);
    }
    return null;
  }

  function hasBuildingCollision(candidateObj) {
    if (!state.building.collisionCheck) return false;
    var candPoly = buildingToCollisionPoly(candidateObj);
    if (!candPoly) return false;

    for (var i = 0; i < state.objects.length; i++) {
      var o = state.objects[i];
      if (o.kind === 'building') {
        var otherPoly = buildingToCollisionPoly(o);
        if (otherPoly && NoiseMath.polygonsIntersectSAT(candPoly, otherPoly, 4)) return true;
      } else if (o.kind === 'path' && (o.presetId === 'wall' || o.presetId === 'palisade')) {
        var pts = getSmoothedPathPoints(o);
        var center = candidateObj.bldgMode === 'poly' ? candidateObj.points[0] : { x: candidateObj.cx, y: candidateObj.cy };
        var dInfo = NoiseMath.distToPolyline(center.x, center.y, pts, !!o.closed);
        if (dInfo.distance < (o.widthPx || 18) * 0.7 + 22) return true;
      }
    }
    return false;
  }

  function autoPopulateHousesAlongRoad(wx, wy) {
    var road = null;
    for (var i = state.objects.length - 1; i >= 0; i--) {
      var o = state.objects[i];
      if (o.kind === 'path' && (o.presetId === 'dirt' || o.presetId === 'cobble')) {
        var d = NoiseMath.distToPolyline(wx, wy, getSmoothedPathPoints(o), !!o.closed);
        if (d.distance <= Math.max(24, o.widthPx)) { road = o; break; }
      }
    }
    if (!road) {
      showToast('자동 정렬할 도로(비포장/돌길) 위를 클릭해 주세요.', 'warn');
      return;
    }

    pushUndo();
    var pts = getSmoothedPathPoints(road);
    var samples = NoiseMath.resamplePathByArcLength(pts, 72, !!road.closed);
    var offset = (road.widthPx || 22) * 0.5 + 26;
    var styles = ['terracotta', 'slate', 'thatch'];
    var placedCount = 0;

    samples.forEach(function (s, idx) {
      if (idx === 0) return;
      [-1, 1].forEach(function (side) {
        if (Math.random() < 0.14) return; // Natural street gaps
        var bw = 46 + Math.random() * 18;
        var bh = 30 + Math.random() * 10;
        var cand = {
          id: 'obj-' + Date.now() + '-' + idx + '-' + side + '-' + Math.random().toString(36).slice(2, 4),
          kind: 'building',
          bldgMode: 'rect',
          name: '가옥 블록 #' + (state.objects.length + 1),
          layerId: resolveTargetVectorLayer('buildings'),
          cx: s.x + s.nx * offset * side,
          cy: s.y + s.ny * offset * side,
          w: bw,
          h: bh,
          rotRad: s.angle + (side < 0 ? Math.PI : 0),
          roofStyle: state.building.roofStyle || styles[idx % styles.length],
          opacity: 1.0,
          sublayer: 0,
          visible: true,
          locked: false
        };
        if (!hasBuildingCollision(cand)) {
          state.objects.push(cand);
          placedCount++;
        }
      });
    });

    renderMainCanvas();
    renderLayerStackUI();
    renderObjectListUI();
    showToast('도로변을 따라 가옥 ' + placedCount + '채를 자동 정렬 배치했습니다!', 'success');
  }

  /* --------------------------------------------------------------------------
   * 8. Full Composite Scene Renderer
   * -------------------------------------------------------------------------- */
  function getObjectBounds(obj) {
    if (obj.kind === 'text') {
      var hw = Math.max(40, (obj.text ? obj.text.length : 4) * (obj.size || 22) * 0.55);
      var hh = (obj.size || 22) * 0.9;
      return { x: obj.x - hw, y: obj.y - hh, w: hw * 2, h: hh * 2 };
    }
    if (obj.kind === 'stamp') {
      return { x: obj.x - obj.width * 0.5, y: obj.y - obj.height * 0.5, w: obj.width, h: obj.height };
    }
    if (obj.kind === 'building') {
      if (obj.bldgMode === 'round') {
        var r = obj.radius || 26;
        return { x: obj.cx - r, y: obj.cy - r, w: r * 2, h: r * 2 };
      }
      if (obj.bldgMode === 'rect') {
        var diag = Math.hypot(obj.w || 54, obj.h || 36) * 0.52;
        return { x: obj.cx - diag, y: obj.cy - diag, w: diag * 2, h: diag * 2 };
      }
    }
    if (obj.kind === 'shape') {
      if (obj.geom === 'rect') {
        return { x: Math.min(obj.x, obj.x + obj.w), y: Math.min(obj.y, obj.y + obj.h), w: Math.abs(obj.w), h: Math.abs(obj.h) };
      }
      if (obj.geom === 'circle') {
        return { x: obj.cx - Math.abs(obj.rx), y: obj.cy - Math.abs(obj.ry), w: Math.abs(obj.rx) * 2, h: Math.abs(obj.ry) * 2 };
      }
    }
    var pts = obj.points || [];
    if (!pts.length) return { x: 0, y: 0, w: 0, h: 0 };
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    pts.forEach(function (p) {
      if (p.x < minX) minX = p.x; if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x; if (p.y > maxY) maxY = p.y;
    });
    var pad = (obj.widthPx || 12) * 0.6;
    return { x: minX - pad, y: minY - pad, w: (maxX - minX) + pad * 2, h: (maxY - minY) + pad * 2 };
  }

  function renderScene(ctx, outW, outH, includeEditorOverlays) {
    var sx = outW / CANVAS_W, sy = outH / CANVAS_H;
    var theme = state.theme;
    var shadow = getSunShadowOffset();

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(rasterCanvas, 0, 0, outW, outH);

    ctx.save();
    ctx.scale(sx, sy);

    for (var li = state.layers.length - 1; li >= 0; li--) {
      var layer = state.layers[li];
      if (!layer.visible || layer.type === 'raster') continue;

      var layerObjs = state.objects.filter(function (o) { return o.layerId === layer.id && o.visible !== false; });
      layerObjs.sort(function (a, b) { return (a.sublayer || 0) - (b.sublayer || 0); });

      layerObjs.forEach(function (obj) {
        if (obj.kind === 'path') renderPathObject(ctx, obj, theme, shadow);
        else if (obj.kind === 'shape') renderShapeObject(ctx, obj, theme);
        else if (obj.kind === 'building') renderBuildingObject(ctx, obj, theme, shadow);
        else if (obj.kind === 'stamp') {
          StampDB.drawStamp(ctx, obj.stampId, obj.x, obj.y, {
            width: obj.width, height: obj.height, keepHeight: obj.keepHeight, rotation: obj.rotation,
            opacity: obj.opacity !== undefined ? obj.opacity : 1.0,
            styleMode: theme === 'ink' ? 'ink' : 'color',
            shadow: shadow
          });
        } else if (obj.kind === 'text') renderTextObject(ctx, obj, theme);
      });
    }

    if (includeEditorOverlays && state.showGrid) {
      ctx.save();
      ctx.strokeStyle = theme === 'ink' ? 'rgba(15, 23, 42, ' + state.gridAlpha + ')' : 'rgba(226, 232, 240, ' + state.gridAlpha + ')';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (var gx = state.gridSizePx; gx < CANVAS_W; gx += state.gridSizePx) { ctx.moveTo(gx, 0); ctx.lineTo(gx, CANVAS_H); }
      for (var gy = state.gridSizePx; gy < CANVAS_H; gy += state.gridSizePx) { ctx.moveTo(0, gy); ctx.lineTo(CANVAS_W, gy); }
      ctx.stroke();
      ctx.restore();
    }

    if (includeEditorOverlays && state.presetPins.length > 0) {
      state.presetPins.forEach(function (pin) {
        var px = pin.x * CANVAS_W, py = pin.y * CANVAS_H;
        ctx.beginPath(); ctx.arc(px, py, 8, 0, Math.PI * 2);
        ctx.fillStyle = pin.pinType === 'portal' ? '#f59e0b' : '#3b82f6';
        ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = '#ffffff'; ctx.stroke();
        ctx.font = '700 12px "Pretendard", sans-serif'; ctx.textAlign = 'center';
        ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(10,14,22,0.9)'; ctx.strokeText(pin.name, px, py - 14);
        ctx.fillStyle = '#f8fafc'; ctx.fillText(pin.name, px, py - 14);
      });
    }

    if (includeEditorOverlays && state.selectedObjectIds.length > 0) {
      state.selectedObjectIds.forEach(function (sid) {
        var sel = state.objects.find(function (o) { return o.id === sid; });
        if (!sel) return;
        var b = getObjectBounds(sel);
        ctx.save();
        ctx.strokeStyle = '#f5b942'; ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
        ctx.strokeRect(b.x - 4, b.y - 4, b.w + 8, b.h + 8);
        ctx.restore();
      });
    }

    ctx.restore();
    ctx.restore();
  }

  function renderMainCanvas() {
    renderScene(mainCtx, CANVAS_W, CANVAS_H, true);
    if (_bootReady && typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }

  /* --------------------------------------------------------------------------
   * 9. Interactive Canvas Tools & Pointer Dispatch
   * -------------------------------------------------------------------------- */
  var strokeSeed = 404;
  var isDrawing = false;
  var isDraggingObject = false;
  var dragStartWorld = null;
  var lastDabWorld = null;
  var pathDraft = [];
  var shapeDraftStart = null;
  var polyShapeDraft = [];
  var bldgDraftStart = null;
  var polyBldgDraft = [];
  var lassoMaskDraft = [];
  var lastCursorWorld = { x: 800, y: 600, inside: false };

  function maybeSnap(wx, wy) {
    if (!state.snapToGrid) return { x: wx, y: wy };
    return NoiseMath.snapToGrid(wx, wy, state.gridSizePx);
  }

  function applyMaskDab(wx, wy) {
    if (isLayerLocked('water') || isLayerLocked('ground')) return;
    var cx = (wx / CANVAS_W) * GW, cy = (wy / CANVAS_H) * GH;
    var radG = Math.max(2, (state.brushSizePx / CANVAS_W) * GW);
    var rough = state.mask.roughness / 10.0;
    var margin = Math.ceil(radG * (1.0 + rough * 0.5)) + 2;
    var x0 = Math.max(0, Math.floor(cx - margin)), y0 = Math.max(0, Math.floor(cy - margin));
    var x1 = Math.min(GW - 1, Math.ceil(cx + margin)), y1 = Math.min(GH - 1, Math.ceil(cy + margin));
    var isLandAct = state.mask.action === 'land', sea = state.seaLevel;

    for (var y = y0; y <= y1; y++) {
      for (var x = x0; x <= x1; x++) {
        var dist = Math.hypot(x - cx, y - cy);
        var effR = radG;
        if (state.mask.shape === 'rough' && rough > 0.02) {
          effR = radG * Math.max(0.22, 1.0 + NoiseMath.fbm2D(x * 0.07, y * 0.07, { seed: strokeSeed, octaves: 3 }) * rough * 0.48);
        }
        if (dist > effR) continue;
        var fall = NoiseMath.smoothstep(0, 0.35, 1.0 - dist / effR);
        var idx = y * GW + x;
        elevGrid[idx] = isLandAct ? Math.max(elevGrid[idx], sea + 0.05 + fall * 0.02) : Math.min(elevGrid[idx], sea - 0.06 - fall * 0.08);
      }
    }
    updateRasterRegion(x0, y0, x1, y1);
    renderMainCanvas();
  }

  function applyGroundBrushDab(wx, wy) {
    var isLandTarget = state.ground.target === 'land';
    if ((isLandTarget && isLayerLocked('ground')) || (!isLandTarget && isLayerLocked('water'))) return;
    var cx = (wx / CANVAS_W) * GW, cy = (wy / CANVAS_H) * GH;
    var radG = Math.max(2, (state.brushSizePx / CANVAS_W) * GW);
    var x0 = Math.max(0, Math.floor(cx - radG - 1)), y0 = Math.max(0, Math.floor(cy - radG - 1));
    var x1 = Math.min(GW - 1, Math.ceil(cx + radG + 1)), y1 = Math.min(GH - 1, Math.ceil(cy + radG + 1));
    var texId = isLandTarget ? state.ground.landTexId : state.ground.waterTexId;
    var strength = state.ground.opacity * 0.38, sea = state.seaLevel;

    for (var y = y0; y <= y1; y++) {
      for (var x = x0; x <= x1; x++) {
        var dist = Math.hypot(x - cx, y - cy);
        if (dist > radG) continue;
        var idx = y * GW + x;
        if (isLandTarget !== (elevGrid[idx] >= sea)) continue;
        var edge = 1.0 - dist / radG;
        var alpha = NoiseMath.smoothstep(0, 0.65, edge) * strength;
        var col = sampleGroundRGB(texId, x, y);
        if (isLandTarget) {
          if (edge > 0.35) groundIdGrid[idx] = texId;
          landR[idx] = Math.round(NoiseMath.lerp(landR[idx], col[0], alpha));
          landG[idx] = Math.round(NoiseMath.lerp(landG[idx], col[1], alpha));
          landB[idx] = Math.round(NoiseMath.lerp(landB[idx], col[2], alpha));
          if (state.ground.elevMode === 'raise') elevGrid[idx] = NoiseMath.clamp(elevGrid[idx] + edge * 0.022, sea + 0.01, 0.96);
          else if (state.ground.elevMode === 'lower') elevGrid[idx] = NoiseMath.clamp(elevGrid[idx] - edge * 0.022, sea + 0.008, 0.96);
        } else {
          waterR[idx] = Math.round(NoiseMath.lerp(waterR[idx], col[0], alpha));
          waterG[idx] = Math.round(NoiseMath.lerp(waterG[idx], col[1], alpha));
          waterB[idx] = Math.round(NoiseMath.lerp(waterB[idx], col[2], alpha));
        }
      }
    }
    updateRasterRegion(x0, y0, x1, y1);
    renderMainCanvas();
  }

  function resolveTargetVectorLayer(preferredId) {
    var active = getLayer(state.activeLayerId);
    if (active && active.custom && !active.locked) return active.id;
    return preferredId;
  }

  function commitPathDraft() {
    var minPts = state.path.closed ? 3 : 2;
    if (pathDraft.length >= minPts) {
      var preset = PATH_PRESETS.find(function (p) { return p.id === state.path.presetId; }) || PATH_PRESETS[0];
      var targetLayer = resolveTargetVectorLayer(preset.defaultLayer);
      if (!isLayerLocked(targetLayer)) {
        pushUndo();
        var obj = {
          id: 'obj-' + Date.now() + '-' + Math.random().toString(36).slice(2, 5),
          kind: 'path', name: preset.name + ' #' + (state.objects.length + 1),
          layerId: targetLayer, presetId: preset.id, widthPx: state.path.widthPx,
          smoothness: state.path.smoothness, closed: state.path.closed,
          dashType: state.path.dashType, dashColor: state.path.dashColor,
          sublayer: state.path.sublayer, opacity: state.path.opacity, visible: true, locked: false,
          points: pathDraft.slice()
        };
        state.objects.push(obj);
        state.selectedObjectIds = [obj.id];
        state.path.recents = [preset.id].concat(state.path.recents.filter(function (id) { return id !== preset.id; })).slice(0, 5);
        renderPathRecentsUI();
        renderMainCanvas();
        renderLayerStackUI();
        renderObjectListUI();
      }
    }
    pathDraft = [];
    renderCursorOverlay();
  }

  function commitPolyShapeDraft() {
    if (polyShapeDraft.length >= 3) {
      pushUndo();
      var obj = {
        id: 'obj-' + Date.now(), kind: 'shape', geom: 'poly',
        name: '다각형 구획 #' + (state.objects.length + 1),
        layerId: resolveTargetVectorLayer('shapes'),
        fill: state.shape.fill, fillColor: state.shape.fillColor,
        stroke: state.shape.stroke, strokeColor: state.shape.strokeColor,
        opacity: state.shape.opacity,
        sublayer: 0, visible: true, locked: false, points: polyShapeDraft.slice()
      };
      state.objects.push(obj);
      state.selectedObjectIds = [obj.id];
      renderMainCanvas(); renderLayerStackUI(); renderObjectListUI();
    }
    polyShapeDraft = [];
    renderCursorOverlay();
  }

  function commitPolyBldgDraft() {
    if (polyBldgDraft.length >= 3) {
      var cand = {
        id: 'obj-' + Date.now(), kind: 'building', bldgMode: 'poly',
        name: '대형 건물 #' + (state.objects.length + 1),
        layerId: resolveTargetVectorLayer('buildings'),
        roofStyle: state.building.roofStyle, opacity: 1.0, sublayer: 0, visible: true, locked: false,
        points: polyBldgDraft.slice()
      };
      if (hasBuildingCollision(cand)) {
        showToast('⚠️ 기존 건물 또는 성벽과 충돌하여 배치가 차단되었습니다! (Collision Check 켜짐)', 'warn');
      } else {
        pushUndo();
        state.objects.push(cand);
        state.selectedObjectIds = [cand.id];
        renderMainCanvas(); renderLayerStackUI(); renderObjectListUI();
      }
    }
    polyBldgDraft = [];
    renderCursorOverlay();
  }

  function placeTownStamp(wx, wy, jitter) {
    if (isLayerLocked('props')) return;
    var stamp = StampDB.resolveStamp(state.stamp.selectedStampId);
    if (!stamp) return;
    var baseSize = state.brushSizePx * (stamp.pack === 'CityConcepts' ? 2.4 : 1.4);
    var tf = StampDB.computeScatterTransform(stamp, baseSize, {
      scaleJitter: jitter ? state.stamp.scaleJitter : 0,
      rotationJitter: jitter ? state.stamp.rotationJitter : 0,
      keepHeight: state.stamp.keepHeight
    });
    var obj = {
      id: 'obj-' + Date.now() + '-' + Math.random().toString(36).slice(2, 5),
      kind: 'stamp', name: stamp.name, layerId: resolveTargetVectorLayer('props'),
      stampId: stamp.id, x: wx, y: wy, width: tf.width, height: tf.height,
      rotation: tf.rotation, keepHeight: tf.keepHeight, opacity: 1.0, sublayer: 0, visible: true, locked: false
    };
    state.objects.push(obj);
    renderMainCanvas(); renderLayerStackUI(); renderObjectListUI();
  }

  function hitTestObjects(wx, wy) {
    for (var li = 0; li < state.layers.length; li++) {
      var layer = state.layers[li];
      if (!layer.visible || layer.locked || layer.type === 'raster') continue;
      var candidates = state.objects.filter(function (o) { return o.layerId === layer.id && o.visible !== false && !o.locked; });
      for (var i = candidates.length - 1; i >= 0; i--) {
        var obj = candidates[i];
        if (obj.kind === 'path') {
          var d = NoiseMath.distToPolyline(wx, wy, getSmoothedPathPoints(obj), !!obj.closed);
          if (d.distance <= Math.max(10, (obj.widthPx || 20) * 0.6)) return obj;
        } else {
          var b = getObjectBounds(obj);
          if (wx >= b.x && wx <= b.x + b.w && wy >= b.y && wy <= b.y + b.h) return obj;
        }
      }
    }
    return null;
  }

  function translateObject(obj, dx, dy) {
    if (obj.kind === 'text' || obj.kind === 'stamp') { obj.x += dx; obj.y += dy; }
    else if (obj.kind === 'building') {
      if (obj.bldgMode === 'poly' && obj.points) obj.points.forEach(function (p) { p.x += dx; p.y += dy; });
      else { obj.cx += dx; obj.cy += dy; }
    } else if (obj.kind === 'shape') {
      if (obj.geom === 'rect') { obj.x += dx; obj.y += dy; }
      else if (obj.geom === 'circle') { obj.cx += dx; obj.cy += dy; }
      else {
        if (obj.points) obj.points.forEach(function (p) { p.x += dx; p.y += dy; });
        if (obj.contours) obj.contours.forEach(function (ring) { ring.forEach(function (p) { p.x += dx; p.y += dy; }); });
      }
    } else if (obj.points) obj.points.forEach(function (p) { p.x += dx; p.y += dy; });
  }

  function renderCursorOverlay() {
    cursorCtx.clearRect(0, 0, CANVAS_W, CANVAS_H);
    var snapped = maybeSnap(lastCursorWorld.x, lastCursorWorld.y);

    if (state.snapToGrid && lastCursorWorld.inside) {
      cursorCtx.save(); cursorCtx.strokeStyle = '#f5b942'; cursorCtx.lineWidth = 1.5;
      cursorCtx.beginPath();
      cursorCtx.moveTo(snapped.x - 7, snapped.y); cursorCtx.lineTo(snapped.x + 7, snapped.y);
      cursorCtx.moveTo(snapped.x, snapped.y - 7); cursorCtx.lineTo(snapped.x, snapped.y + 7);
      cursorCtx.stroke(); cursorCtx.restore();
    }

    if (state.activeTool === 'path' && pathDraft.length > 0) {
      var previewPts = pathDraft.slice();
      if (lastCursorWorld.inside && state.path.drawMode === 'point') previewPts.push(snapped);
      renderPathObject(cursorCtx, {
        presetId: state.path.presetId, widthPx: state.path.widthPx, smoothness: state.path.smoothness,
        closed: state.path.closed, dashType: state.path.dashType, dashColor: state.path.dashColor, opacity: 0.85, points: previewPts
      }, state.theme, null);
    }

    if (state.activeTool === 'shape' && shapeDraftStart && lastCursorWorld.inside) {
      if (state.shape.geom === 'rect') renderShapeObject(cursorCtx, { geom: 'rect', x: shapeDraftStart.x, y: shapeDraftStart.y, w: snapped.x - shapeDraftStart.x, h: snapped.y - shapeDraftStart.y, fill: state.shape.fill, fillColor: state.shape.fillColor, stroke: state.shape.stroke, strokeColor: state.shape.strokeColor, opacity: 0.78 }, state.theme);
      else if (state.shape.geom === 'circle') renderShapeObject(cursorCtx, { geom: 'circle', cx: (shapeDraftStart.x + snapped.x) * 0.5, cy: (shapeDraftStart.y + snapped.y) * 0.5, rx: Math.abs(snapped.x - shapeDraftStart.x) * 0.5, ry: Math.abs(snapped.y - shapeDraftStart.y) * 0.5, fill: state.shape.fill, fillColor: state.shape.fillColor, stroke: state.shape.stroke, strokeColor: state.shape.strokeColor, opacity: 0.78 }, state.theme);
    }

    if (state.activeTool === 'shape' && state.shape.geom === 'poly' && polyShapeDraft.length > 0) {
      var polyPrev = polyShapeDraft.slice();
      if (lastCursorWorld.inside) polyPrev.push(snapped);
      renderShapeObject(cursorCtx, { geom: 'poly', points: polyPrev, fill: state.shape.fill, fillColor: state.shape.fillColor, stroke: state.shape.stroke, strokeColor: state.shape.strokeColor, opacity: 0.75 }, state.theme);
    }

    if (state.activeTool === 'building' && bldgDraftStart && lastCursorWorld.inside) {
      if (state.building.mode === 'rect') {
        renderBuildingObject(cursorCtx, { bldgMode: 'rect', cx: (bldgDraftStart.x + snapped.x) * 0.5, cy: (bldgDraftStart.y + snapped.y) * 0.5, w: Math.abs(snapped.x - bldgDraftStart.x), h: Math.abs(snapped.y - bldgDraftStart.y), rotRad: (state.building.rotationDeg * Math.PI) / 180, roofStyle: state.building.roofStyle, opacity: 0.8 }, state.theme, null);
      } else if (state.building.mode === 'round') {
        renderBuildingObject(cursorCtx, { bldgMode: 'round', cx: bldgDraftStart.x, cy: bldgDraftStart.y, radius: Math.hypot(snapped.x - bldgDraftStart.x, snapped.y - bldgDraftStart.y), roofStyle: state.building.roofStyle, opacity: 0.8 }, state.theme, null);
      }
    }

    if (state.activeTool === 'building' && state.building.mode === 'poly' && polyBldgDraft.length > 0) {
      var pbPrev = polyBldgDraft.slice();
      if (lastCursorWorld.inside) pbPrev.push(snapped);
      renderBuildingObject(cursorCtx, { bldgMode: 'poly', points: pbPrev, roofStyle: state.building.roofStyle, opacity: 0.8 }, state.theme, null);
    }

    if (state.activeTool === 'mask' && state.mask.shape === 'lasso' && lassoMaskDraft.length > 1) {
      cursorCtx.save(); cursorCtx.setLineDash([6, 4]); cursorCtx.strokeStyle = '#38bdf8'; cursorCtx.lineWidth = 2;
      traceCanvasPolyline(cursorCtx, lassoMaskDraft, true); cursorCtx.stroke(); cursorCtx.restore();
    }

    if (lastCursorWorld.inside && (state.activeTool === 'mask' || state.activeTool === 'ground' || state.activeTool === 'stamp')) {
      if (state.activeTool === 'mask' && state.mask.shape === 'lasso') return;
      cursorCtx.save(); cursorCtx.beginPath();
      cursorCtx.arc(lastCursorWorld.x, lastCursorWorld.y, state.brushSizePx, 0, Math.PI * 2);
      cursorCtx.strokeStyle = state.activeTool === 'mask' && state.mask.action === 'water' ? '#38bdf8' : '#f5b942';
      cursorCtx.lineWidth = 1.8; cursorCtx.stroke(); cursorCtx.restore();
    }
  }

  var viewportCtrl = window.MapShared.createViewportController(
    document.getElementById('viewport'),
    document.getElementById('canvasStage'),
    {
      canvasWidth: CANVAS_W, canvasHeight: CANVAS_H, minZoom: 0.20, maxZoom: 4.0,
      shouldPan: function () { return state.activeTool === 'pan'; },
      onTransform: function (st) {
        var pct = Math.round(st.zoom * 100);
        document.getElementById('statusZoom').textContent = pct + '%';
        document.getElementById('zoomSlider').value = pct;
        updateScaleBarUI();
      },
      onPointerDown: function (world, ev) {
        if (!world.inside || ev.button !== 0) return;
        strokeSeed = Math.floor(Math.random() * 90000) + 11;
        var pt = maybeSnap(world.x, world.y);

        if (state.activeTool === 'select') {
          var hit = hitTestObjects(world.x, world.y);
          if (ev.shiftKey && hit) {
            var pos = state.selectedObjectIds.indexOf(hit.id);
            if (pos >= 0) state.selectedObjectIds.splice(pos, 1);
            else state.selectedObjectIds.push(hit.id);
          } else {
            state.selectedObjectIds = hit ? [hit.id] : [];
          }
          syncSelectInspectorUI();
          renderMainCanvas();
          renderObjectListUI();
          if (hit) {
            pushUndo();
            isDraggingObject = true;
            dragStartWorld = { x: pt.x, y: pt.y };
          }
        } else if (state.activeTool === 'mask') {
          if (state.mask.shape === 'lasso') { isDrawing = true; lassoMaskDraft = [{ x: world.x, y: world.y }]; }
          else { pushUndo(); isDrawing = true; lastDabWorld = { x: world.x, y: world.y }; applyMaskDab(world.x, world.y); }
        } else if (state.activeTool === 'ground') {
          pushUndo(); isDrawing = true; lastDabWorld = { x: world.x, y: world.y }; applyGroundBrushDab(world.x, world.y);
        } else if (state.activeTool === 'path') {
          if (state.path.drawMode === 'point') {
            if (ev.detail >= 2) commitPathDraft();
            else { pathDraft.push(pt); renderCursorOverlay(); }
          } else { isDrawing = true; pathDraft = [pt]; renderCursorOverlay(); }
        } else if (state.activeTool === 'shape') {
          if (state.shape.geom === 'poly') {
            if (ev.detail >= 2) commitPolyShapeDraft();
            else { polyShapeDraft.push(pt); renderCursorOverlay(); }
          } else { isDrawing = true; shapeDraftStart = pt; }
        } else if (state.activeTool === 'building') {
          if (state.building.mode === 'road') {
            autoPopulateHousesAlongRoad(world.x, world.y);
          } else if (state.building.mode === 'poly') {
            if (ev.detail >= 2) commitPolyBldgDraft();
            else { polyBldgDraft.push(pt); renderCursorOverlay(); }
          } else {
            isDrawing = true;
            bldgDraftStart = pt;
          }
        } else if (state.activeTool === 'stamp') {
          pushUndo();
          if (state.stamp.mode === 'scatter') {
            isDrawing = true;
            lastDabWorld = { x: world.x, y: world.y };
            placeTownStamp(world.x, world.y, true);
          } else {
            placeTownStamp(pt.x, pt.y, false);
          }
        } else if (state.activeTool === 'text') {
          var txt = document.getElementById('inputTownText').value.trim();
          if (!txt) { showToast('텍스트 내용을 입력해 주세요.', 'warn'); return; }
          pushUndo();
          var tObj = {
            id: 'obj-' + Date.now(), kind: 'text', name: '라벨: ' + txt,
            layerId: resolveTargetVectorLayer('labels'), text: txt, x: pt.x, y: pt.y,
            font: state.text.font, size: state.text.size, rotationDeg: state.text.rotationDeg,
            curve: state.text.curve, spacing: state.text.spacing, color: state.text.color,
            outline: state.text.outline, opacity: 1.0, sublayer: 0, visible: true, locked: false
          };
          state.objects.push(tObj);
          state.selectedObjectIds = [tObj.id];
          renderMainCanvas(); renderLayerStackUI(); renderObjectListUI();
        } else if (state.activeTool === 'pin') {
          pushUndo();
          var pinName = document.getElementById('inputTownPinName').value.trim() || ('시설 #' + (state.presetPins.length + 1));
          var twTag = document.getElementById('inputTownPinTag').value.trim() || '시설';
          state.presetPins.push({
            id: 'pin_tw_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
            name: pinName, x: Math.round(world.nx * 10000) / 10000, y: Math.round(world.ny * 10000) / 10000,
            pinType: document.getElementById('selectTownPinType').value || 'landmark',
            tag: twTag,
            tags: [twTag],
            createdAt: new Date().toISOString()
          });
          renderPinListUI(); renderMainCanvas();
          showToast('📍 [' + pinName + '] 핀 배치 완료', 'success', 1400);
        }
      },
      onPointerMove: function (world) {
        lastCursorWorld = world;
        updateCursorCoordsUI(world);
        renderCursorOverlay();

        if (isDraggingObject && state.selectedObjectIds.length > 0 && world.inside) {
          var cur = maybeSnap(world.x, world.y);
          var dx = cur.x - dragStartWorld.x, dy = cur.y - dragStartWorld.y;
          if (dx !== 0 || dy !== 0) {
            state.selectedObjectIds.forEach(function (sid) {
              var obj = state.objects.find(function (o) { return o.id === sid; });
              if (obj) translateObject(obj, dx, dy);
            });
            dragStartWorld = cur;
            renderMainCanvas();
          }
          return;
        }

        if (!isDrawing || !world.inside) return;

        if (state.activeTool === 'mask' && state.mask.shape === 'lasso') {
          var lp = lassoMaskDraft[lassoMaskDraft.length - 1];
          if (Math.hypot(world.x - lp.x, world.y - lp.y) > 8) lassoMaskDraft.push({ x: world.x, y: world.y });
          return;
        }
        if (state.activeTool === 'path' && state.path.drawMode === 'free') {
          var lastPt = pathDraft[pathDraft.length - 1];
          if (Math.hypot(world.x - lastPt.x, world.y - lastPt.y) >= 10 + state.path.smoothness * 18) pathDraft.push(maybeSnap(world.x, world.y));
          return;
        }
        if (state.activeTool === 'stamp' && state.stamp.mode === 'scatter') {
          if (lastDabWorld && Math.hypot(world.x - lastDabWorld.x, world.y - lastDabWorld.y) >= state.stamp.spacing) {
            lastDabWorld = { x: world.x, y: world.y };
            placeTownStamp(world.x, world.y, true);
          }
          return;
        }

        var step = Math.max(5, state.brushSizePx * 0.28);
        if (lastDabWorld && Math.hypot(world.x - lastDabWorld.x, world.y - lastDabWorld.y) >= step) {
          lastDabWorld = { x: world.x, y: world.y };
          if (state.activeTool === 'mask') applyMaskDab(world.x, world.y);
          else if (state.activeTool === 'ground') applyGroundBrushDab(world.x, world.y);
        }
      },
      onPointerUp: function (world) {
        isDraggingObject = false;
        if (!isDrawing) return;
        isDrawing = false;
        lastDabWorld = null;

        if (state.activeTool === 'mask' && state.mask.shape === 'lasso' && lassoMaskDraft.length >= 3) {
          pushUndo();
          var polyG = lassoMaskDraft.map(function (p) { return { x: (p.x / CANVAS_W) * GW, y: (p.y / CANVAS_H) * GH }; });
          var isLandAct = state.mask.action === 'land';
          for (var y = 0; y < GH; y++) {
            for (var x = 0; x < GW; x++) {
              if (NoiseMath.pointInPolygon(x, y, polyG)) elevGrid[y * GW + x] = isLandAct ? (state.seaLevel + 0.06) : (state.seaLevel - 0.10);
            }
          }
          lassoMaskDraft = [];
          updateRasterRegion(0, 0, GW - 1, GH - 1); renderMainCanvas();
        } else if (state.activeTool === 'path' && state.path.drawMode === 'free') {
          commitPathDraft();
        } else if (state.activeTool === 'shape' && shapeDraftStart) {
          var endPt = maybeSnap(world.x, world.y);
          var dx = endPt.x - shapeDraftStart.x, dy = endPt.y - shapeDraftStart.y;
          if (Math.hypot(dx, dy) > 8) {
            pushUndo();
            var sObj = state.shape.geom === 'rect'
              ? { id: 'obj-' + Date.now(), kind: 'shape', geom: 'rect', name: '사각 구획 #' + (state.objects.length + 1), layerId: resolveTargetVectorLayer('shapes'), x: shapeDraftStart.x, y: shapeDraftStart.y, w: dx, h: dy, fill: state.shape.fill, fillColor: state.shape.fillColor, stroke: state.shape.stroke, strokeColor: state.shape.strokeColor, opacity: state.shape.opacity, sublayer: 0, visible: true, locked: false }
              : { id: 'obj-' + Date.now(), kind: 'shape', geom: 'circle', name: '원형 구획 #' + (state.objects.length + 1), layerId: resolveTargetVectorLayer('shapes'), cx: (shapeDraftStart.x + endPt.x) * 0.5, cy: (shapeDraftStart.y + endPt.y) * 0.5, rx: Math.abs(dx) * 0.5, ry: Math.abs(dy) * 0.5, fill: state.shape.fill, fillColor: state.shape.fillColor, stroke: state.shape.stroke, strokeColor: state.shape.strokeColor, opacity: state.shape.opacity, sublayer: 0, visible: true, locked: false };
            state.objects.push(sObj); state.selectedObjectIds = [sObj.id];
            renderMainCanvas(); renderLayerStackUI(); renderObjectListUI();
          }
          shapeDraftStart = null;
        } else if (state.activeTool === 'building' && bldgDraftStart) {
          var ep = maybeSnap(world.x, world.y);
          var cand = null;
          if (state.building.mode === 'rect') {
            var bw = Math.max(24, Math.abs(ep.x - bldgDraftStart.x)), bh = Math.max(20, Math.abs(ep.y - bldgDraftStart.y));
            cand = {
              id: 'obj-' + Date.now(), kind: 'building', bldgMode: 'rect',
              name: '가옥 지붕 #' + (state.objects.length + 1), layerId: resolveTargetVectorLayer('buildings'),
              cx: Math.abs(ep.x - bldgDraftStart.x) < 6 ? bldgDraftStart.x : (bldgDraftStart.x + ep.x) * 0.5,
              cy: Math.abs(ep.y - bldgDraftStart.y) < 6 ? bldgDraftStart.y : (bldgDraftStart.y + ep.y) * 0.5,
              w: Math.abs(ep.x - bldgDraftStart.x) < 6 ? 54 : bw,
              h: Math.abs(ep.y - bldgDraftStart.y) < 6 ? 36 : bh,
              rotRad: (state.building.rotationDeg * Math.PI) / 180, roofStyle: state.building.roofStyle,
              opacity: 1.0, sublayer: 0, visible: true, locked: false
            };
          } else if (state.building.mode === 'round') {
            var rad = Math.max(18, Math.hypot(ep.x - bldgDraftStart.x, ep.y - bldgDraftStart.y));
            cand = {
              id: 'obj-' + Date.now(), kind: 'building', bldgMode: 'round',
              name: '원형 성탑 #' + (state.objects.length + 1), layerId: resolveTargetVectorLayer('buildings'),
              cx: bldgDraftStart.x, cy: bldgDraftStart.y, radius: rad < 10 ? 28 : rad,
              roofStyle: state.building.roofStyle, opacity: 1.0, sublayer: 0, visible: true, locked: false
            };
          }
          if (cand) {
            if (hasBuildingCollision(cand)) {
              showToast('⚠️ 기존 건물 또는 성벽과 겹쳐 배치를 자동 회피했습니다!', 'warn');
            } else {
              pushUndo();
              state.objects.push(cand); state.selectedObjectIds = [cand.id];
              renderMainCanvas(); renderLayerStackUI(); renderObjectListUI();
            }
          }
          bldgDraftStart = null;
        }
        renderCursorOverlay();
      }
    }
  );

  /* --------------------------------------------------------------------------
   * 10. UI Renderers: Drag-and-Drop Layers & Objects, Multi-Select, Boolean
   * -------------------------------------------------------------------------- */
  var TOOL_TITLES = {
    select: '선택 · 다중 병합 · 레이어 묶기',
    mask: '대지 · 수면 마스크 (Water / Land)',
    ground: '바닥 텍스처 · 언덕 브러시 (Ground)',
    path: '경로 툴 — 도로 · 성벽 · 교량 (Path Tool)',
    shape: '광장 · 구획 도형 툴 (Shape Tool)',
    building: '건물 · 성탑 지붕 툴 (Buildings)',
    stamp: '나무 · 선박 · 소품 스탬프 (Props)',
    text: '지명 텍스트 · 아치 곡률 (Text Tool)',
    pin: 'WorldStudio 거점 · 포털 핀',
    grid: '격자 및 스냅 설정 (Grid Settings)',
    pan: '화면 이동 (Navigation)'
  };

  function pxToRealMeters(px) {
    var mapW = parseFloat(document.getElementById('scaleWidthInput').value) || 500;
    var unit = document.getElementById('scaleUnitSelect').value || 'm';
    return ((px / CANVAS_W) * mapW).toFixed(1) + ' ' + unit;
  }

  function syncTopSizeUI() {
    var activePx = state.activeTool === 'path' ? state.path.widthPx : state.brushSizePx;
    document.getElementById('topSizeSlider').value = activePx;
    document.getElementById('topSizeRealLabel').textContent = pxToRealMeters(activePx);
    document.getElementById('lblPathWidth').textContent = pxToRealMeters(state.path.widthPx) + ' (' + state.path.widthPx + ' px)';
    document.getElementById('lblGridSizePx').textContent = state.gridSizePx + ' px (' + pxToRealMeters(state.gridSizePx) + ')';
  }

  function setActiveTool(toolId) {
    if (pathDraft.length > 0 && toolId !== 'path') commitPathDraft();
    if (polyShapeDraft.length > 0 && toolId !== 'shape') commitPolyShapeDraft();
    if (polyBldgDraft.length > 0 && toolId !== 'building') commitPolyBldgDraft();

    state.activeTool = toolId;
    document.querySelectorAll('.ik-rail-btn[data-tool]').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-tool') === toolId); });
    document.querySelectorAll('.tool-pane[data-pane]').forEach(function (p) { p.style.display = p.getAttribute('data-pane') === toolId ? 'block' : 'none'; });
    document.getElementById('drawerTitle').textContent = TOOL_TITLES[toolId] || '';
    document.getElementById('statusToolLabel').textContent = '● ' + (TOOL_TITLES[toolId] || '');
    document.getElementById('leftDrawer').classList.remove('collapsed');

    syncTopSizeUI();
    syncSelectInspectorUI();
    renderCursorOverlay();
  }

  function generatePathPresetThumb(presetId) {
    var c = document.createElement('canvas'); c.width = 80; c.height = 42;
    var ctx = c.getContext('2d'); ctx.fillStyle = '#141a24'; ctx.fillRect(0, 0, 80, 42);
    renderPathObject(ctx, { presetId: presetId, widthPx: 14, smoothness: 0.7, closed: false, dashType: 'dash', dashColor: '#f8fafc', points: [{ x: 8, y: 28 }, { x: 40, y: 14 }, { x: 72, y: 24 }] }, 'color', null);
    return c.toDataURL('image/png');
  }

  function renderPathPresetCatalogUI() {
    var grid = document.getElementById('pathPresetGrid'); grid.innerHTML = '';
    PATH_PRESETS.forEach(function (pr) {
      var card = document.createElement('div');
      card.className = 'ik-biome-card' + (state.path.presetId === pr.id ? ' active' : '');
      var prev = document.createElement('div'); prev.className = 'ik-biome-Preview';
      prev.style.backgroundImage = 'url(' + generatePathPresetThumb(pr.id) + ')';
      card.appendChild(prev);
      var lbl = document.createElement('div'); lbl.className = 'ik-biome-label'; lbl.textContent = pr.name;
      card.appendChild(lbl);
      card.addEventListener('click', function () {
        state.path.presetId = pr.id; state.path.widthPx = pr.defaultWidth;
        document.getElementById('sliderPathWidth').value = pr.defaultWidth;
        document.getElementById('dashedLineOptions').style.display = pr.id === 'dashed' ? 'flex' : 'none';
        renderPathPresetCatalogUI(); syncTopSizeUI();
      });
      grid.appendChild(card);
    });
  }

  function renderPathRecentsUI() {
    var row = document.getElementById('pathRecentsRow'); row.innerHTML = '';
    state.path.recents.forEach(function (id) {
      var pr = PATH_PRESETS.find(function (p) { return p.id === id; });
      if (!pr) return;
      var pill = document.createElement('button');
      pill.className = 'mb-cat-pill' + (state.path.presetId === id ? ' active' : '');
      pill.textContent = pr.name;
      pill.addEventListener('click', function () {
        state.path.presetId = pr.id;
        document.getElementById('dashedLineOptions').style.display = pr.id === 'dashed' ? 'flex' : 'none';
        renderPathPresetCatalogUI(); renderPathRecentsUI();
      });
      row.appendChild(pill);
    });
  }

  function renderGroundTexturePaletteUI() {
    var grid = document.getElementById('groundTexGrid'); grid.innerHTML = '';
    var target = state.ground.target;
    var activeId = target === 'land' ? state.ground.landTexId : state.ground.waterTexId;
    GROUND_DEFS.filter(function (d) { return d.target === target; }).forEach(function (def) {
      var tex = _groundTextures.get(def.id);
      var card = document.createElement('div');
      card.className = 'ik-biome-card' + (def.id === activeId ? ' active' : '');
      var prev = document.createElement('div'); prev.className = 'ik-biome-Preview';
      if (tex) prev.style.backgroundImage = 'url(' + tex.swatchUrl + ')';
      card.appendChild(prev);
      var lbl = document.createElement('div'); lbl.className = 'ik-biome-label'; lbl.textContent = def.name;
      card.appendChild(lbl);
      card.addEventListener('click', function () {
        if (target === 'land') state.ground.landTexId = def.id; else state.ground.waterTexId = def.id;
        renderGroundTexturePaletteUI();
      });
      grid.appendChild(card);
    });
  }

  function renderTownStampVariantStrip() {
    var strip = document.getElementById('townStampVariantStrip');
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
    randBtn.textContent = '랜덤';
    randBtn.addEventListener('click', function () {
      state.stamp.selectedStampId = 'group:' + groupKey;
      renderTownStampPaletteUI();
    });
    list.appendChild(randBtn);

    variants.forEach(function (v, idx) {
      var chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'mb-variant-chip' + (selId === v.id ? ' active' : '');
      chip.title = v.name + ' (#' + (idx + 1) + ') 고정 배치';
      var img = document.createElement('img'); img.src = v.thumbUrl; img.alt = v.name;
      chip.appendChild(img);
      chip.addEventListener('click', function () {
        state.stamp.selectedStampId = v.id;
        renderTownStampPaletteUI();
      });
      list.appendChild(chip);
    });

    strip.appendChild(list);
  }

  function renderTownStampPaletteUI() {
    var catWrap = document.getElementById('townStampCats'); catWrap.innerHTML = '';
    [{ id: 'all', shortLabel: '전체' }].concat(StampDB.getCategories()).forEach(function (cat) {
      var b = document.createElement('button');
      b.className = 'mb-cat-pill' + (state.stamp.category === cat.id ? ' active' : '');
      b.textContent = cat.shortLabel;
      b.addEventListener('click', function () { state.stamp.category = cat.id; renderTownStampPaletteUI(); });
      catWrap.appendChild(b);
    });

    var btnGrouped = document.getElementById('btnTownStampViewGrouped');
    var btnAll = document.getElementById('btnTownStampViewAll');
    if (btnGrouped) btnGrouped.classList.toggle('active', state.stamp.viewMode !== 'all');
    if (btnAll) btnAll.classList.toggle('active', state.stamp.viewMode === 'all');

    if (!StampDB.getStampById(state.stamp.selectedStampId)) {
      state.stamp.selectedStampId = 'builtin-deciduous-cluster';
    }

    var items = StampDB.getPaletteItems({
      category: state.stamp.category,
      viewMode: state.stamp.viewMode || 'grouped'
    });

    var cntEl = document.getElementById('lblTownStampPackCount');
    if (cntEl) {
      var totalAll = StampDB.getAllStamps({ category: state.stamp.category }).length;
      cntEl.textContent = state.stamp.viewMode === 'all'
        ? totalAll + '종'
        : items.length + '세트 / ' + totalAll + '종';
    }

    var selId = state.stamp.selectedStampId || '';
    var selObj = StampDB.getStampById(selId);
    var selGroupId = selId.indexOf('group:') === 0 ? selId.slice(6) : (selObj && selObj.groupId ? selObj.groupId : '');

    var grid = document.getElementById('townStampGrid'); grid.innerHTML = '';
    items.forEach(function (st) {
      var isActive = (selId === st.id) || (st.isGroup && selGroupId && st.groupId === selGroupId);
      var card = document.createElement('div');
      card.className = 'mb-stamp-card' + (isActive ? ' active' : '');
      card.title = st.isGroup ? (st.name + ' (' + st.variantCount + '종 랜덤 변형)') : st.name;

      if (st.isCustom) {
        var badge = document.createElement('span'); badge.className = 'mb-stamp-badge'; badge.textContent = 'PNG';
        card.appendChild(badge);
        var del = document.createElement('button'); del.className = 'mb-stamp-del'; del.textContent = '✕';
        del.addEventListener('click', async function (e) {
          e.stopPropagation();
          await StampDB.deleteCustomStamp(st.id);
          renderTownStampPaletteUI();
        });
        card.appendChild(del);
      } else if (st.isGroup && st.variantCount > 1) {
        var gBadge = document.createElement('span'); gBadge.className = 'mb-stamp-badge group'; gBadge.textContent = '×' + st.variantCount;
        card.appendChild(gBadge);
      } else if (st.isVector) {
        var vBadge = document.createElement('span'); vBadge.className = 'mb-stamp-badge vector'; vBadge.textContent = '기본';
        card.appendChild(vBadge);
      }

      var img = document.createElement('img'); img.className = 'mb-stamp-thumb'; img.src = st.thumbUrl; img.alt = st.name;
      card.appendChild(img);
      var nm = document.createElement('div'); nm.className = 'mb-stamp-name'; nm.textContent = st.name;
      card.appendChild(nm);
      card.addEventListener('click', function () { state.stamp.selectedStampId = st.id; renderTownStampPaletteUI(); });
      grid.appendChild(card);
    });

    renderTownStampVariantStrip();
  }

  function renderPinListUI() {
    var wrap = document.getElementById('townPinList');
    if (!wrap) return;
    wrap.innerHTML = '';
    state.presetPins.forEach(function (pin, idx) {
      var row = document.createElement('div'); row.className = 'mb-pin-item';
      row.innerHTML = '<span>📍 ' + pin.name + ' <small style="color:var(--ik-text-muted);">[' + pin.tag + ']</small></span>';
      var del = document.createElement('button'); del.className = 'mb-icon-btn'; del.style.width = '22px'; del.style.height = '22px'; del.textContent = '✕';
      del.addEventListener('click', function () { state.presetPins.splice(idx, 1); renderPinListUI(); renderMainCanvas(); });
      row.appendChild(del); wrap.appendChild(row);
    });
  }

  // Drag-and-Drop Reorderable Layer Stack!
  var _dragLayerIdx = -1;
  function renderLayerStackUI() {
    var wrap = document.getElementById('layerStack'); wrap.innerHTML = '';
    state.layers.forEach(function (layer, idx) {
      var row = document.createElement('div');
      row.className = 'ik-layer-row' + (state.activeLayerId === layer.id ? ' active' : '') + (!layer.visible ? ' hidden-layer' : '');
      row.style.cursor = 'grab';
      row.setAttribute('draggable', 'true');

      row.addEventListener('dragstart', function (e) {
        _dragLayerIdx = idx;
        e.dataTransfer.effectAllowed = 'move';
        row.style.opacity = '0.5';
      });
      row.addEventListener('dragend', function () { row.style.opacity = '1'; _dragLayerIdx = -1; });
      row.addEventListener('dragover', function (e) { e.preventDefault(); row.style.borderColor = '#f5b942'; });
      row.addEventListener('dragleave', function () { row.style.borderColor = ''; });
      row.addEventListener('drop', function (e) {
        e.preventDefault();
        row.style.borderColor = '';
        if (_dragLayerIdx >= 0 && _dragLayerIdx !== idx) {
          pushUndo();
          var moved = state.layers.splice(_dragLayerIdx, 1)[0];
          state.layers.splice(idx, 0, moved);
          renderLayerStackUI();
          renderMainCanvas();
        }
      });

      var grip = document.createElement('span');
      grip.textContent = '⋮⋮'; grip.style.color = 'var(--ik-text-muted)'; grip.style.fontSize = '12px';
      row.appendChild(grip);

      var title = document.createElement('span');
      title.className = 'ik-layer-title'; title.textContent = layer.name;
      row.appendChild(title);

      if (layer.type === 'vector') {
        var c = state.objects.filter(function (o) { return o.layerId === layer.id; }).length;
        var cnt = document.createElement('span'); cnt.className = 'ik-layer-count'; cnt.textContent = '(' + c + ')';
        row.appendChild(cnt);
      }

      var acts = document.createElement('div'); acts.className = 'mb-layer-actions';
      var eyeBtn = document.createElement('button'); eyeBtn.textContent = layer.visible ? '👁' : '🚫';
      eyeBtn.addEventListener('click', function (e) {
        e.stopPropagation(); layer.visible = !layer.visible;
        if (layer.type === 'raster') updateRasterRegion(0, 0, GW - 1, GH - 1);
        renderLayerStackUI(); renderMainCanvas();
      });
      var lockBtn = document.createElement('button'); lockBtn.textContent = layer.locked ? '🔒' : '🔓';
      lockBtn.addEventListener('click', function (e) { e.stopPropagation(); layer.locked = !layer.locked; renderLayerStackUI(); });
      acts.appendChild(eyeBtn); acts.appendChild(lockBtn);

      if (layer.custom) {
        var delBtn = document.createElement('button'); delBtn.textContent = '🗑';
        delBtn.addEventListener('click', function (e) {
          e.stopPropagation(); pushUndo();
          state.objects = state.objects.filter(function (o) { return o.layerId !== layer.id; });
          state.layers.splice(idx, 1); state.activeLayerId = 'paths';
          renderLayerStackUI(); renderObjectListUI(); renderMainCanvas();
        });
        acts.appendChild(delBtn);
      }

      row.addEventListener('click', function () { state.activeLayerId = layer.id; renderLayerStackUI(); });
      row.appendChild(acts); wrap.appendChild(row);
    });
    syncLayerSelectDropdowns();
  }

  function syncLayerSelectDropdowns() {
    var vecLayers = state.layers.filter(function (l) { return l.type === 'vector'; });
    ['selectSelTargetLayer', 'selectObjBatchLayer'].forEach(function (selId) {
      var el = document.getElementById(selId);
      if (!el) return;
      el.innerHTML = '<option value="">레이어 이동...</option>';
      vecLayers.forEach(function (l) {
        var opt = document.createElement('option');
        opt.value = l.id; opt.textContent = l.name;
        el.appendChild(opt);
      });
    });
  }

  // Drag-and-Drop Reorderable Objects Panel + Multi-Select Checkboxes!
  var _dragObjId = null;
  function renderObjectListUI() {
    var wrap = document.getElementById('objectListContainer'); wrap.innerHTML = '';
    var q = (document.getElementById('inputObjSearch').value || '').trim().toLowerCase();
    var filtered = state.objects.filter(function (o) { return !q || (o.name && o.name.toLowerCase().indexOf(q) >= 0); });

    // Multi-Select Bar Visibility
    var multiBar = document.getElementById('objMultiBar');
    var selCount = state.selectedObjectIds.length;
    multiBar.style.display = selCount > 0 ? 'flex' : 'none';
    document.getElementById('lblObjSelCount').textContent = selCount + '개 선택됨';
    var selShapes = state.objects.filter(function (o) { return state.selectedObjectIds.indexOf(o.id) >= 0 && o.kind === 'shape'; });
    document.getElementById('objShapeBoolRow').style.display = selShapes.length >= 2 ? 'flex' : 'none';

    if (filtered.length === 0) {
      wrap.innerHTML = '<div class="mb-section-subtitle" style="padding:12px 4px;">배치된 오브젝트가 없습니다.</div>';
      return;
    }

    for (var i = filtered.length - 1; i >= 0; i--) {
      (function (obj) {
        var isSel = state.selectedObjectIds.indexOf(obj.id) >= 0;
        var row = document.createElement('div');
        row.className = 'ik-layer-row' + (isSel ? ' active' : '') + (obj.visible === false ? ' hidden-layer' : '');
        row.style.cursor = 'grab';
        row.setAttribute('draggable', 'true');

        row.addEventListener('dragstart', function (e) {
          _dragObjId = obj.id;
          e.dataTransfer.effectAllowed = 'move';
          row.style.opacity = '0.5';
        });
        row.addEventListener('dragend', function () { row.style.opacity = '1'; _dragObjId = null; });
        row.addEventListener('dragover', function (e) { e.preventDefault(); row.style.borderColor = '#f5b942'; });
        row.addEventListener('dragleave', function () { row.style.borderColor = ''; });
        row.addEventListener('drop', function (e) {
          e.preventDefault(); row.style.borderColor = '';
          if (_dragObjId && _dragObjId !== obj.id) {
            var fromIdx = state.objects.findIndex(function (x) { return x.id === _dragObjId; });
            var toIdx = state.objects.findIndex(function (x) { return x.id === obj.id; });
            if (fromIdx >= 0 && toIdx >= 0) {
              pushUndo();
              var moved = state.objects.splice(fromIdx, 1)[0];
              moved.layerId = obj.layerId; // Also adopt target layer!
              state.objects.splice(toIdx, 0, moved);
              renderObjectListUI(); renderLayerStackUI(); renderMainCanvas();
            }
          }
        });

        var chk = document.createElement('input');
        chk.type = 'checkbox'; chk.checked = isSel; chk.style.accentColor = '#f5b942';
        chk.addEventListener('click', function (e) {
          e.stopPropagation();
          var p = state.selectedObjectIds.indexOf(obj.id);
          if (p >= 0) state.selectedObjectIds.splice(p, 1);
          else state.selectedObjectIds.push(obj.id);
          renderObjectListUI(); syncSelectInspectorUI(); renderMainCanvas();
        });
        row.appendChild(chk);

        var title = document.createElement('span');
        title.className = 'ik-layer-title'; title.textContent = obj.name || obj.kind;
        row.appendChild(title);

        var acts = document.createElement('div'); acts.className = 'mb-layer-actions';
        var eye = document.createElement('button'); eye.textContent = obj.visible === false ? '🚫' : '👁';
        eye.addEventListener('click', function (e) { e.stopPropagation(); obj.visible = obj.visible === false ? true : false; renderObjectListUI(); renderMainCanvas(); });
        var del = document.createElement('button'); del.textContent = '✕';
        del.addEventListener('click', function (e) {
          e.stopPropagation(); pushUndo();
          state.objects = state.objects.filter(function (x) { return x.id !== obj.id; });
          state.selectedObjectIds = state.selectedObjectIds.filter(function (id) { return id !== obj.id; });
          renderObjectListUI(); renderLayerStackUI(); syncSelectInspectorUI(); renderMainCanvas();
        });
        acts.appendChild(eye); acts.appendChild(del); row.appendChild(acts);

        row.addEventListener('click', function (e) {
          if (e.shiftKey) {
            var p = state.selectedObjectIds.indexOf(obj.id);
            if (p >= 0) state.selectedObjectIds.splice(p, 1); else state.selectedObjectIds.push(obj.id);
          } else {
            state.selectedObjectIds = [obj.id];
          }
          renderObjectListUI(); syncSelectInspectorUI(); renderMainCanvas();
        });
        wrap.appendChild(row);
      })(filtered[i]);
    }
  }

  function syncSelectInspectorUI() {
    var selObjs = state.objects.filter(function (o) { return state.selectedObjectIds.indexOf(o.id) >= 0; });
    var hint = document.getElementById('selectEmptyHint');
    var box = document.getElementById('selectInspectorBox');
    if (selObjs.length === 0) {
      hint.style.display = 'block'; box.style.display = 'none'; return;
    }
    hint.style.display = 'none'; box.style.display = 'flex';
    var first = selObjs[0];
    document.getElementById('selObjTitle').textContent = selObjs.length > 1 ? (selObjs.length + '개 오브젝트 선택됨') : (first.name || first.id);
    var lay = getLayer(first.layerId);
    document.getElementById('selObjLayerTag').textContent = selObjs.length > 1 ? '다중 선택' : (lay ? lay.name : first.layerId);
    document.getElementById('sliderSelSublayer').value = first.sublayer || 0;
    document.getElementById('lblSelSublayer').textContent = first.sublayer || 0;
    var op = Math.round((first.opacity !== undefined ? first.opacity : 1) * 100);
    document.getElementById('sliderSelOpacity').value = op;
    document.getElementById('lblSelOpacity').textContent = op + '%';

    document.getElementById('btnGroupToNewLayer').style.display = selObjs.length >= 2 ? 'block' : 'none';
    var selShapes = selObjs.filter(function (o) { return o.kind === 'shape'; });
    document.getElementById('shapeBooleanBox').style.display = selShapes.length >= 2 ? 'flex' : 'none';
  }

  function groupSelectedIntoNewLayer() {
    if (state.selectedObjectIds.length < 1) return;
    pushUndo();
    var newId = 'custom-' + Date.now();
    var name = '그룹 레이어 #' + (state.layers.length - 7);
    state.layers.unshift({ id: newId, name: name, type: 'vector', visible: true, locked: false, custom: true });
    state.objects.forEach(function (o) {
      if (state.selectedObjectIds.indexOf(o.id) >= 0) o.layerId = newId;
    });
    state.activeLayerId = newId;
    renderLayerStackUI(); renderObjectListUI(); syncSelectInspectorUI(); renderMainCanvas();
    showToast('선택한 ' + state.selectedObjectIds.length + '개 항목을 [' + name + ']으로 묶었습니다!', 'success');
  }

  function moveSelectedToLayer(targetLayerId) {
    if (!targetLayerId || state.selectedObjectIds.length === 0) return;
    pushUndo();
    state.objects.forEach(function (o) {
      if (state.selectedObjectIds.indexOf(o.id) >= 0) o.layerId = targetLayerId;
    });
    renderLayerStackUI(); renderObjectListUI(); syncSelectInspectorUI(); renderMainCanvas();
    showToast('선택 항목을 지정한 레이어로 일괄 이동했습니다.', 'success', 1500);
  }

  function updateScaleBarUI() {
    var realW = parseFloat(document.getElementById('scaleWidthInput').value) || 500;
    var unit = document.getElementById('scaleUnitSelect').value || 'm';
    var bar = window.MapShared.computeScaleBar(realW, unit, CANVAS_W, viewportCtrl.state.zoom, 110);
    document.getElementById('scaleBarLabel').textContent = bar.label;
    document.getElementById('scaleBarLine').style.width = bar.widthPx + 'px';
    syncTopSizeUI();
  }

  function updateCursorCoordsUI(world) {
    if (!world.inside) return;
    var mapW = parseFloat(document.getElementById('scaleWidthInput').value) || 500;
    var mapH = parseFloat(document.getElementById('scaleHeightInput').value) || 375;
    var unit = document.getElementById('scaleUnitSelect').value || 'm';
    document.getElementById('statusCoords').textContent =
      '좌표: (' + (world.nx * mapW).toFixed(1) + ' ' + unit + ', ' + (world.ny * mapH).toFixed(1) + ' ' + unit + ')';
  }

  /* --------------------------------------------------------------------------
   * 11. Sub-Region Crop Modal (TerrainBuilder -> TownBuilder)
   * -------------------------------------------------------------------------- */
  function setupSubRegionModal() {
    var modal = document.getElementById('subRegionModalBackdrop');
    var cropCanvas = document.getElementById('cropPreviewCanvas'), cropCtx = cropCanvas.getContext('2d');
    var placeholder = document.getElementById('cropEmptyPlaceholder');
    var btnApply = document.getElementById('btnApplySubRegion');
    var loadedSource = null, cropRect = { x: 0.42, y: 0.42, w: 0.08, h: 0.08 }, isDraggingCrop = false, dragOrigin = null;

    function updateCropModalPreview() {
      if (!loadedSource) return;
      cropCtx.clearRect(0, 0, cropCanvas.width, cropCanvas.height);
      if (loadedSource.previewImg) cropCtx.drawImage(loadedSource.previewImg, 0, 0, cropCanvas.width, cropCanvas.height);
      var rx = cropRect.x * cropCanvas.width, ry = cropRect.y * cropCanvas.height, rw = cropRect.w * cropCanvas.width, rh = cropRect.h * cropCanvas.height;
      cropCtx.fillStyle = 'rgba(5, 9, 16, 0.55)';
      cropCtx.fillRect(0, 0, cropCanvas.width, ry); cropCtx.fillRect(0, ry + rh, cropCanvas.width, cropCanvas.height - (ry + rh));
      cropCtx.fillRect(0, ry, rx, rh); cropCtx.fillRect(rx + rw, ry, cropCanvas.width - (rx + rw), rh);
      cropCtx.strokeStyle = '#f5b942'; cropCtx.lineWidth = 2.5; cropCtx.strokeRect(rx, ry, rw, rh);
      var pW = (loadedSource.parentScale && loadedSource.parentScale.width) || 20000, pH = (loadedSource.parentScale && loadedSource.parentScale.height) || 15000, pU = (loadedSource.parentScale && loadedSource.parentScale.unit) || 'km';
      var subW = pW * cropRect.w, subH = pH * cropRect.h;
      document.getElementById('lblCropComputedScale').textContent = '예상 마을 축척: ' + ((pU === 'km' && subW < 1.5) ? (Math.round(subW * 1000) + ' × ' + Math.round(subH * 1000) + ' m') : (subW.toFixed(1) + ' × ' + subH.toFixed(1) + ' ' + pU));
    }

    document.getElementById('btnLoadLiveTerrainAutoSave').addEventListener('click', async function () {
      if (!AutoSave) return;
      var rec = await AutoSave.load('terrain_builder_v1');
      if (!rec || !rec.data || !rec.data.elevGrid) { showToast('자동 저장된 TerrainBuilder 대륙 지도가 없습니다.', 'warn'); return; }
      var d = rec.data;
      var c = document.createElement('canvas'); c.width = 800; c.height = 600;
      var cx = c.getContext('2d'), id = cx.createImageData(800, 600);
      var sea = d.seaLevel !== undefined ? d.seaLevel : 0.40;
      for (var i = 0; i < 480000; i++) {
        var e = d.elevGrid[i], p = i * 4;
        if (e < sea) { id.data[p] = 52; id.data[p + 1] = 84; id.data[p + 2] = 102; id.data[p + 3] = 255; }
        else { var h = (e - sea) / (1 - sea); id.data[p] = Math.min(240, 124 + h * 110); id.data[p + 1] = Math.min(240, 142 + h * 70); id.data[p + 2] = Math.min(240, 82 + h * 90); id.data[p + 3] = 255; }
      }
      cx.putImageData(id, 0, 0);
      loadedSource = {
        title: d.title || '대륙 지도', parentScale: d.scale || { width: 20000, height: 15000, unit: 'km' },
        decodedField: { gridWidth: 800, gridHeight: 600, seaLevel: sea, elevGrid: d.elevGrid, biomeIdGrid: d.biomeIdGrid || new Uint8Array(480000), rivers: (d.rivers || []).map(function (rv) { return { widthRatio: (rv.widthPx || 8) / 1600, tapered: rv.tapered !== false, points: rv.points.map(function (pt) { return [pt.x / 1600, pt.y / 1200]; }) }; }) },
        previewImg: c
      };
      cropCanvas.style.display = 'block'; placeholder.style.display = 'none'; btnApply.disabled = false;
      document.getElementById('lblCropSourceTitle').textContent = '불러온 대륙: ' + loadedSource.title;
      updateCropModalPreview();
    });

    document.getElementById('btnLoadTerrainWsMapFile').addEventListener('click', function () {
      WsMapBridge.promptImportWsMap(function (loaded) {
        if (!loaded.pkg.terrainField) { showToast('순수 지형 필드(terrainField)가 없는 파일입니다.', 'warn'); return; }
        loadedSource = { title: loaded.pkg.title || '대륙', parentScale: loaded.pkg.scale, decodedField: WsMapBridge.decodeTerrainField(loaded.pkg.terrainField), previewImg: loaded.image };
        cropCanvas.style.display = 'block'; placeholder.style.display = 'none'; btnApply.disabled = false;
        document.getElementById('lblCropSourceTitle').textContent = '불러온 파일: ' + loadedSource.title;
        updateCropModalPreview();
      });
    });

    cropCanvas.addEventListener('pointerdown', function (e) {
      if (!loadedSource) return;
      var r = cropCanvas.getBoundingClientRect();
      isDraggingCrop = true;
      dragOrigin = {
        nx: NoiseMath.clamp((e.clientX - r.left) / r.width, 0.04, 0.96),
        ny: NoiseMath.clamp((e.clientY - r.top) / r.height, 0.04, 0.96)
      };
      cropCanvas.setPointerCapture(e.pointerId);
    });
    cropCanvas.addEventListener('pointermove', function (e) {
      if (!isDraggingCrop || !dragOrigin) return;
      var r = cropCanvas.getBoundingClientRect();
      var cx = NoiseMath.clamp((e.clientX - r.left) / r.width, 0.0, 1.0);
      var cy = NoiseMath.clamp((e.clientY - r.top) / r.height, 0.0, 1.0);
      var hw = Math.max(0.01, Math.abs(cx - dragOrigin.nx));
      var hh = Math.max(0.01, Math.abs(cy - dragOrigin.ny));
      if (e.shiftKey) {
        var maxSide = Math.max(0.01, Math.min(dragOrigin.nx, 1 - dragOrigin.nx, dragOrigin.ny, 1 - dragOrigin.ny));
        var side = Math.min(Math.max(hw, hh), maxSide);
        hw = side;
        hh = side;
      } else {
        hw = Math.min(hw, Math.max(0.01, Math.min(dragOrigin.nx, 1 - dragOrigin.nx)));
        hh = Math.min(hh, Math.max(0.01, Math.min(dragOrigin.ny, 1 - dragOrigin.ny)));
      }
      cropRect = { x: dragOrigin.nx - hw, y: dragOrigin.ny - hh, w: hw * 2, h: hh * 2 };
      updateCropModalPreview();
    });
    cropCanvas.addEventListener('pointerup', function () { isDraggingCrop = false; });

    function closeM() { modal.classList.remove('open'); }
    document.getElementById('btnOpenSubRegionModal').addEventListener('click', function () { modal.classList.add('open'); });
    document.getElementById('btnCloseSubModal').addEventListener('click', closeM);
    document.getElementById('btnCancelSubModal').addEventListener('click', closeM);
    btnApply.addEventListener('click', function () {
      if (!loadedSource) return;
      importCroppedSubRegion(WsMapBridge.cropTerrainSubRegion(loadedSource.decodedField, loadedSource.parentScale, cropRect, GW, GH), loadedSource.title);
      closeM();
    });
  }

  /* --------------------------------------------------------------------------
   * 12. Bind DOM Controls & Hotkeys
   * -------------------------------------------------------------------------- */
  function setSnapEnabled(val) {
    state.snapToGrid = !!val;
    ['topSnapGridChk', 'chkPathSnap', 'chkGridSnap2', 'footerSnapChk'].forEach(function (id) {
      var el = document.getElementById(id); if (el) el.checked = state.snapToGrid;
    });
    renderCursorOverlay();
  }

  function bindEvents() {
    document.querySelectorAll('.ik-rail-btn[data-tool]').forEach(function (btn) {
      btn.addEventListener('click', function () { setActiveTool(btn.getAttribute('data-tool')); });
    });
    document.getElementById('btnToggleDrawer').addEventListener('click', function () { document.getElementById('leftDrawer').classList.toggle('collapsed'); });
    document.getElementById('btnCloseDrawer').addEventListener('click', function () { document.getElementById('leftDrawer').classList.add('collapsed'); });

    var rightSidebar = document.getElementById('rightSidebar'), btnReopenRight = document.getElementById('btnReopenRight');
    document.getElementById('btnCollapseRight').addEventListener('click', function () { rightSidebar.classList.add('collapsed'); btnReopenRight.classList.add('visible'); });
    btnReopenRight.addEventListener('click', function () { rightSidebar.classList.remove('collapsed'); btnReopenRight.classList.remove('visible'); });

    document.getElementById('tabBtnLayers').addEventListener('click', function () {
      document.getElementById('tabBtnLayers').classList.add('active'); document.getElementById('tabBtnObjects').classList.remove('active');
      document.getElementById('rightPaneLayers').style.display = 'flex'; document.getElementById('rightPaneObjects').style.display = 'none';
    });
    document.getElementById('tabBtnObjects').addEventListener('click', function () {
      document.getElementById('tabBtnObjects').classList.add('active'); document.getElementById('tabBtnLayers').classList.remove('active');
      document.getElementById('rightPaneObjects').style.display = 'flex'; document.getElementById('rightPaneLayers').style.display = 'none';
      renderObjectListUI();
    });
    document.getElementById('inputObjSearch').addEventListener('input', renderObjectListUI);

    document.getElementById('btnAddCustomLayer').addEventListener('click', function () {
      var newId = 'custom-' + Date.now();
      state.layers.unshift({ id: newId, name: '사용자 레이어 #' + (state.layers.length - 7), type: 'vector', visible: true, locked: false, custom: true });
      state.activeLayerId = newId;
      renderLayerStackUI();
    });

    // Multi-Select Grouping & Boolean Merge Buttons
    document.getElementById('btnGroupToNewLayer').addEventListener('click', groupSelectedIntoNewLayer);
    document.getElementById('btnObjGroupNewLayer').addEventListener('click', groupSelectedIntoNewLayer);
    document.getElementById('selectSelTargetLayer').addEventListener('change', function (e) { moveSelectedToLayer(e.target.value); e.target.value = ''; });
    document.getElementById('selectObjBatchLayer').addEventListener('change', function (e) { moveSelectedToLayer(e.target.value); e.target.value = ''; });
    document.getElementById('btnClearObjSel').addEventListener('click', function () {
      state.selectedObjectIds = []; renderObjectListUI(); syncSelectInspectorUI(); renderMainCanvas();
    });
    document.querySelectorAll('[data-bool-op]').forEach(function (btn) {
      btn.addEventListener('click', function () { applyBooleanMergeToSelectedShapes(btn.getAttribute('data-bool-op')); });
    });

    document.getElementById('btnUndo').addEventListener('click', performUndo);
    document.getElementById('btnRedo').addEventListener('click', performRedo);
    document.getElementById('btnResetFlatPlain').addEventListener('click', function () { resetToFlatPlain(true); showToast('깨끗한 빈 평지로 초기화했습니다.', 'info'); });

    document.getElementById('topSizeSlider').addEventListener('input', function (e) {
      var v = Number(e.target.value);
      if (state.activeTool === 'path') { state.path.widthPx = NoiseMath.clamp(v, 4, 72); document.getElementById('sliderPathWidth').value = state.path.widthPx; }
      else state.brushSizePx = v;
      syncTopSizeUI(); renderCursorOverlay();
    });
    ['topSnapGridChk', 'chkPathSnap', 'chkGridSnap2', 'footerSnapChk'].forEach(function (id) {
      document.getElementById(id).addEventListener('change', function (e) { setSnapEnabled(e.target.checked); });
    });

    // Select Inspector
    document.getElementById('sliderSelSublayer').addEventListener('input', function (e) {
      var val = Number(e.target.value);
      state.selectedObjectIds.forEach(function (sid) { var o = state.objects.find(function (x) { return x.id === sid; }); if (o) o.sublayer = val; });
      document.getElementById('lblSelSublayer').textContent = val; renderMainCanvas();
    });
    document.getElementById('sliderSelOpacity').addEventListener('input', function (e) {
      var val = Number(e.target.value) / 100;
      state.selectedObjectIds.forEach(function (sid) { var o = state.objects.find(function (x) { return x.id === sid; }); if (o) o.opacity = val; });
      document.getElementById('lblSelOpacity').textContent = e.target.value + '%'; renderMainCanvas();
    });
    document.getElementById('btnDeleteSel').addEventListener('click', function () {
      if (state.selectedObjectIds.length === 0) return;
      pushUndo();
      var delSet = new Set(state.selectedObjectIds);
      state.objects = state.objects.filter(function (o) { return !delSet.has(o.id); });
      state.selectedObjectIds = [];
      syncSelectInspectorUI(); renderLayerStackUI(); renderObjectListUI(); renderMainCanvas();
    });
    document.getElementById('btnDuplicateSel').addEventListener('click', function () {
      if (state.selectedObjectIds.length === 0) return;
      pushUndo();
      var newIds = [];
      state.selectedObjectIds.forEach(function (sid) {
        var orig = state.objects.find(function (o) { return o.id === sid; });
        if (!orig) return;
        var copy = cloneJson(orig);
        copy.id = 'obj-' + Date.now() + '-' + Math.random().toString(36).slice(2, 5);
        copy.name = (orig.name || '오브젝트') + ' (복사)';
        translateObject(copy, 24, 24);
        state.objects.push(copy);
        newIds.push(copy.id);
      });
      state.selectedObjectIds = newIds;
      syncSelectInspectorUI(); renderLayerStackUI(); renderObjectListUI(); renderMainCanvas();
    });

    // Mask, Ground, Path, Shape, Building, Stamp, Text, Sun Lighting Controls
    function toggleMaskAction(mode) {
      state.mask.action = mode || (state.mask.action === 'water' ? 'land' : 'water');
      document.getElementById('btnMaskLand').classList.toggle('active', state.mask.action === 'land');
      document.getElementById('btnMaskWater').classList.toggle('active', state.mask.action === 'water');
      renderCursorOverlay();
    }
    document.getElementById('btnMaskLand').addEventListener('click', function () { toggleMaskAction('land'); });
    document.getElementById('btnMaskWater').addEventListener('click', function () { toggleMaskAction('water'); });
    document.querySelectorAll('[data-mask-shape]').forEach(function (btn) {
      btn.addEventListener('click', function () { state.mask.shape = btn.getAttribute('data-mask-shape'); document.querySelectorAll('[data-mask-shape]').forEach(function (b) { b.classList.toggle('active', b === btn); }); });
    });
    document.getElementById('sliderMaskRough').addEventListener('input', function (e) { state.mask.roughness = Number(e.target.value); document.getElementById('lblMaskRough').textContent = state.mask.roughness; });
    document.getElementById('btnFillAllLand').addEventListener('click', function () { pushUndo(); elevGrid.fill(state.seaLevel + 0.06); updateRasterRegion(0, 0, GW - 1, GH - 1); renderMainCanvas(); });
    document.getElementById('btnFillAllWater').addEventListener('click', function () { pushUndo(); elevGrid.fill(state.seaLevel - 0.12); updateRasterRegion(0, 0, GW - 1, GH - 1); renderMainCanvas(); });

    document.querySelectorAll('[data-ground-target]').forEach(function (btn) {
      btn.addEventListener('click', function () { state.ground.target = btn.getAttribute('data-ground-target'); document.querySelectorAll('[data-ground-target]').forEach(function (b) { b.classList.toggle('active', b === btn); }); renderGroundTexturePaletteUI(); });
    });
    document.getElementById('sliderGroundOpacity').addEventListener('input', function (e) { state.ground.opacity = Number(e.target.value) / 100; document.getElementById('lblGroundOpacity').textContent = e.target.value + '%'; });
    document.querySelectorAll('[data-ground-elev]').forEach(function (btn) {
      btn.addEventListener('click', function () { state.ground.elevMode = btn.getAttribute('data-ground-elev'); document.querySelectorAll('[data-ground-elev]').forEach(function (b) { b.classList.toggle('active', b === btn); }); });
    });

    document.querySelectorAll('[data-path-draw]').forEach(function (btn) {
      btn.addEventListener('click', function () { commitPathDraft(); state.path.drawMode = btn.getAttribute('data-path-draw'); document.querySelectorAll('[data-path-draw]').forEach(function (b) { b.classList.toggle('active', b === btn); }); });
    });
    document.getElementById('sliderPathWidth').addEventListener('input', function (e) { state.path.widthPx = Number(e.target.value); syncTopSizeUI(); renderCursorOverlay(); });
    document.getElementById('sliderPathSmooth').addEventListener('input', function (e) { state.path.smoothness = Number(e.target.value) / 100; document.getElementById('lblPathSmooth').textContent = e.target.value + '%'; });
    document.querySelectorAll('[data-dash-type]').forEach(function (btn) {
      btn.addEventListener('click', function () { state.path.dashType = btn.getAttribute('data-dash-type'); document.querySelectorAll('[data-dash-type]').forEach(function (b) { b.classList.toggle('active', b === btn); }); });
    });
    document.getElementById('inputDashColor').addEventListener('input', function (e) { state.path.dashColor = e.target.value; });
    document.getElementById('chkPathClosed').addEventListener('change', function (e) { state.path.closed = e.target.checked; renderCursorOverlay(); });
    document.getElementById('sliderPathSublayer').addEventListener('input', function (e) { state.path.sublayer = Number(e.target.value); document.getElementById('lblPathSublayer').textContent = state.path.sublayer; });
    document.getElementById('sliderPathOpacity').addEventListener('input', function (e) { state.path.opacity = Number(e.target.value) / 100; document.getElementById('lblPathOpacity').textContent = e.target.value + '%'; });
    document.getElementById('btnFinishPath').addEventListener('click', commitPathDraft);
    document.getElementById('btnCancelPath').addEventListener('click', function () { pathDraft = []; renderCursorOverlay(); });

    document.querySelectorAll('[data-shape-geom]').forEach(function (btn) {
      btn.addEventListener('click', function () { commitPolyShapeDraft(); state.shape.geom = btn.getAttribute('data-shape-geom'); document.querySelectorAll('[data-shape-geom]').forEach(function (b) { b.classList.toggle('active', b === btn); }); });
    });
    function updateSelShape() {
      var changed = false;
      state.selectedObjectIds.forEach(function (sid) {
        var o = state.objects.find(function (x) { return x.id === sid && x.kind === 'shape'; });
        if (o) {
          o.fill = state.shape.fill;
          o.fillColor = state.shape.fillColor;
          o.stroke = state.shape.stroke;
          o.strokeColor = state.shape.strokeColor;
          o.opacity = state.shape.opacity;
          changed = true;
        }
      });
      if (changed) renderMainCanvas();
    }
    document.getElementById('selectShapeFill').addEventListener('change', function (e) { state.shape.fill = e.target.value; updateSelShape(); });
    document.getElementById('inputShapeFillColor').addEventListener('input', function (e) {
      state.shape.fillColor = e.target.value;
      state.shape.fill = 'color';
      document.getElementById('selectShapeFill').value = 'color';
      updateSelShape();
    });
    document.getElementById('selectShapeStroke').addEventListener('change', function (e) { state.shape.stroke = e.target.value; updateSelShape(); });
    document.getElementById('inputShapeStrokeColor').addEventListener('input', function (e) {
      state.shape.strokeColor = e.target.value;
      if (state.shape.stroke !== 'dashed') {
        state.shape.stroke = 'color';
        document.getElementById('selectShapeStroke').value = 'color';
      }
      updateSelShape();
    });
    document.getElementById('sliderShapeOpacity').addEventListener('input', function (e) { state.shape.opacity = Number(e.target.value) / 100; document.getElementById('lblShapeOpacity').textContent = e.target.value + '%'; updateSelShape(); });
    document.getElementById('btnFinishPolyShape').addEventListener('click', commitPolyShapeDraft);

    // Building Tool Controls
    document.querySelectorAll('[data-bldg-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () { commitPolyBldgDraft(); state.building.mode = btn.getAttribute('data-bldg-mode'); document.querySelectorAll('[data-bldg-mode]').forEach(function (b) { b.classList.toggle('active', b === btn); }); });
    });
    document.getElementById('selectRoofStyle').addEventListener('change', function (e) { state.building.roofStyle = e.target.value; });
    document.getElementById('sliderBldgRot').addEventListener('input', function (e) { state.building.rotationDeg = Number(e.target.value); document.getElementById('lblBldgRot').textContent = e.target.value + '°'; });
    document.getElementById('chkBldgCollision').addEventListener('change', function (e) { state.building.collisionCheck = e.target.checked; });
    document.getElementById('btnFinishPolyBldg').addEventListener('click', commitPolyBldgDraft);

    // Stamp Tool Controls
    var btnTownViewGrp = document.getElementById('btnTownStampViewGrouped');
    if (btnTownViewGrp) btnTownViewGrp.addEventListener('click', function () { state.stamp.viewMode = 'grouped'; renderTownStampPaletteUI(); });
    var btnTownViewAll = document.getElementById('btnTownStampViewAll');
    if (btnTownViewAll) btnTownViewAll.addEventListener('click', function () { state.stamp.viewMode = 'all'; renderTownStampPaletteUI(); });

    document.querySelectorAll('[data-tst-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () { state.stamp.mode = btn.getAttribute('data-tst-mode'); document.querySelectorAll('[data-tst-mode]').forEach(function (b) { b.classList.toggle('active', b === btn); }); });
    });
    document.getElementById('sliderTstScaleJit').addEventListener('input', function (e) { state.stamp.scaleJitter = Number(e.target.value) / 100; document.getElementById('lblTstScaleJit').textContent = e.target.value + '%'; });
    document.getElementById('sliderTstRotJit').addEventListener('input', function (e) { state.stamp.rotationJitter = Number(e.target.value) / 100; document.getElementById('lblTstRotJit').textContent = e.target.value + '%'; });
    document.getElementById('chkTstKeepHeight').addEventListener('change', function (e) { state.stamp.keepHeight = e.target.checked; });
    StampDB.bindDropzone(
      document.getElementById('townStampDropzone'),
      document.getElementById('townStampFileInput'),
      function () { return state.stamp.category === 'all' ? 'prop' : state.stamp.category; },
      function (added) { if (added && added.length > 0) { state.stamp.selectedStampId = added[0].id; renderTownStampPaletteUI(); showToast('커스텀 소품 ' + added.length + '종 등록 완료!', 'success'); } }
    );

    // Text Tool
    function updateSelText() {
      if (state.selectedObjectIds.length !== 1) return;
      var sel = state.objects.find(function (o) { return o.id === state.selectedObjectIds[0] && o.kind === 'text'; });
      if (sel) {
        Object.assign(sel, { text: state.text.content, font: state.text.font, size: state.text.size, rotationDeg: state.text.rotationDeg, curve: state.text.curve, spacing: state.text.spacing, color: state.text.color, outline: state.text.outline });
        renderMainCanvas();
      }
    }
    document.getElementById('inputTownText').addEventListener('input', function (e) { state.text.content = e.target.value; updateSelText(); });
    document.getElementById('selectTownFont').addEventListener('change', function (e) { state.text.font = e.target.value; updateSelText(); });
    document.getElementById('sliderTownTextSize').addEventListener('input', function (e) { state.text.size = Number(e.target.value); document.getElementById('lblTownTextSize').textContent = e.target.value + ' px'; updateSelText(); });
    document.getElementById('sliderTownTextRot').addEventListener('input', function (e) { state.text.rotationDeg = Number(e.target.value); document.getElementById('lblTownTextRot').textContent = e.target.value + '°'; updateSelText(); });
    document.getElementById('sliderTownTextCurve').addEventListener('input', function (e) { state.text.curve = Number(e.target.value); document.getElementById('lblTownTextCurve').textContent = e.target.value; updateSelText(); });
    document.getElementById('sliderTownTextSpacing').addEventListener('input', function (e) { state.text.spacing = Number(e.target.value); document.getElementById('lblTownTextSpacing').textContent = e.target.value + ' px'; updateSelText(); });
    document.getElementById('inputTownTextColor').addEventListener('input', function (e) { state.text.color = e.target.value; updateSelText(); });
    document.getElementById('chkTownTextOutline').addEventListener('change', function (e) { state.text.outline = e.target.checked; updateSelText(); });

    // Grid & Sun Shadow Controls
    document.getElementById('chkShowGrid').addEventListener('change', function (e) { state.showGrid = e.target.checked; renderMainCanvas(); });
    document.getElementById('sliderGridSize').addEventListener('input', function (e) { state.gridSizePx = Number(e.target.value); syncTopSizeUI(); renderMainCanvas(); });
    document.getElementById('sliderGridAlpha').addEventListener('input', function (e) { state.gridAlpha = Number(e.target.value) / 100; document.getElementById('lblGridAlpha').textContent = e.target.value + '%'; renderMainCanvas(); });

    document.getElementById('chkUnifiedShadow').addEventListener('change', function (e) { state.sunShadowEnabled = e.target.checked; renderMainCanvas(); });
    document.getElementById('sliderSunDir').addEventListener('input', function (e) { state.sunDirDeg = Number(e.target.value); document.getElementById('lblSunDir').textContent = e.target.value + '°'; updateRasterRegion(0, 0, GW - 1, GH - 1); renderMainCanvas(); });
    document.getElementById('sliderSunAlt').addEventListener('input', function (e) { state.sunAltDeg = Number(e.target.value); document.getElementById('lblSunAlt').textContent = e.target.value + '°'; renderMainCanvas(); });
    document.getElementById('chkWaterRipples').addEventListener('change', function (e) { state.waterRipples = e.target.checked; updateRasterRegion(0, 0, GW - 1, GH - 1); renderMainCanvas(); });
    document.getElementById('sliderTownHillshade').addEventListener('input', function (e) { state.hillshadeStrength = Number(e.target.value) / 100; document.getElementById('lblTownHillshade').textContent = e.target.value + '%'; updateRasterRegion(0, 0, GW - 1, GH - 1); renderMainCanvas(); });

    document.getElementById('themeSelect').addEventListener('change', function (e) { state.theme = e.target.value; updateRasterRegion(0, 0, GW - 1, GH - 1); renderMainCanvas(); });
    document.getElementById('scaleWidthInput').addEventListener('input', updateScaleBarUI);
    document.getElementById('scaleUnitSelect').addEventListener('change', updateScaleBarUI);

    document.getElementById('btnZoomIn').addEventListener('click', function () { viewportCtrl.setZoom(viewportCtrl.state.zoom * 1.2); });
    document.getElementById('btnZoomOut').addEventListener('click', function () { viewportCtrl.setZoom(viewportCtrl.state.zoom / 1.2); });
    document.getElementById('zoomSlider').addEventListener('input', function (e) { viewportCtrl.setZoom(Number(e.target.value) / 100); });
    document.getElementById('btnFitScreen').addEventListener('click', function () { viewportCtrl.fitToViewport(34); });
    document.getElementById('btnDrawerFit').addEventListener('click', function () { viewportCtrl.fitToViewport(34); });

    document.getElementById('btnExportPng').addEventListener('click', async function () {
      var res = await WsMapBridge.exportHighResPNG(function (ctx, outW, outH) { renderScene(ctx, outW, outH, false); }, { title: document.getElementById('townTitleInput').value, width: CANVAS_W, height: CANVAS_H, exportScale: 2.0 });
      showToast('고해상도 PNG (' + res.width + '×' + res.height + ') 저장 완료!', 'success');
    });

    document.getElementById('btnExportWsMap').addEventListener('click', async function () {
      await flushAutoSave();
      var offC = document.createElement('canvas');
      offC.width = CANVAS_W;
      offC.height = CANVAS_H;
      renderScene(offC.getContext('2d'), CANVAS_W, CANVAS_H, false);
      await WsMapBridge.openWorldStudioSyncModal({
        rootStorageKey: AUTOSAVE_KEY,
        liveMapOverride: {
          storageKey: AUTOSAVE_KEY,
          type: 'town',
          parentId: PARENT_MAP_ID || null,
          portalId: ACTIVE_PORTAL_ID || null,
          title: document.getElementById('townTitleInput').value || '신규 개척 마을',
          scale: {
            width: parseFloat(document.getElementById('scaleWidthInput').value) || 500,
            height: parseFloat(document.getElementById('scaleHeightInput').value) || 375,
            unit: document.getElementById('scaleUnitSelect').value || 'm'
          },
          canvasWidth: CANVAS_W,
          canvasHeight: CANVAS_H,
          cleanPngDataUrl: offC.toDataURL('image/png'),
          presetPins: state.presetPins,
          presetPolygons: state.presetPolygons
        }
      });
    });

    document.getElementById('btnImportWsMap').addEventListener('click', function () {
      WsMapBridge.promptImportWsMap(function (loaded, file) {
        var pkg = loaded.pkg;
        document.getElementById('townTitleInput').value = pkg.title || '';
        if (pkg.scale) {
          document.getElementById('scaleWidthInput').value = pkg.scale.width;
          document.getElementById('scaleHeightInput').value = pkg.scale.height;
          document.getElementById('scaleUnitSelect').value = pkg.scale.unit || 'm';
        }
        state.presetPins = pkg.presetPins || [];
        renderPinListUI(); updateScaleBarUI(); renderMainCanvas();
        showToast('[' + file.name + '] 패키지 메타·축척·핀 불러오기 완료!', 'success');
      });
    });

    window.addEventListener('keydown', function (e) {
      var tag = document.activeElement && document.activeElement.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) performRedo(); else performUndo(); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); performRedo(); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && state.selectedObjectIds.length > 0) { e.preventDefault(); document.getElementById('btnDuplicateSel').click(); return; }

      var k = e.key.toLowerCase();
      if (e.key === 'Enter') { commitPathDraft(); commitPolyShapeDraft(); commitPolyBldgDraft(); }
      else if (e.key === 'Escape') { pathDraft = []; polyShapeDraft = []; polyBldgDraft = []; lassoMaskDraft = []; shapeDraftStart = null; bldgDraftStart = null; renderCursorOverlay(); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && state.selectedObjectIds.length > 0) document.getElementById('btnDeleteSel').click();
      else if (k === 'x') toggleMaskAction();
      else if (k === 'g') setSnapEnabled(!state.snapToGrid);
      else if (e.key === '[') { if (state.activeTool === 'path') state.path.widthPx = Math.max(4, state.path.widthPx - 3); else state.brushSizePx = Math.max(4, state.brushSizePx - 6); syncTopSizeUI(); renderCursorOverlay(); }
      else if (e.key === ']') { if (state.activeTool === 'path') state.path.widthPx = Math.min(72, state.path.widthPx + 3); else state.brushSizePx = Math.min(140, state.brushSizePx + 6); syncTopSizeUI(); renderCursorOverlay(); }
      else if (e.key === 'Tab') { e.preventDefault(); document.getElementById('leftDrawer').classList.toggle('collapsed'); }
      else if (k === '1' || k === 'v') setActiveTool('select');
      else if (k === '2' || k === 'm') setActiveTool('mask');
      else if (k === '3' || k === 'b') setActiveTool('ground');
      else if (k === '4' || k === 'p') setActiveTool('path');
      else if (k === '5' || k === 'u') setActiveTool('shape');
      else if (k === '6' || k === 't') setActiveTool('text');
      else if (k === '8' || k === 'h') setActiveTool('building');
      else if (k === '9' || k === 's') setActiveTool('stamp');
      else if (k === '0') setActiveTool('pin');
    });
  }

  /* --------------------------------------------------------------------------
   * 13. Portal / Multi-Town Slot Resolution, ProjectRegistry & Boot
   * -------------------------------------------------------------------------- */
  var _urlParams = new URLSearchParams(window.location.search || '');
  var ACTIVE_PORTAL_ID = _urlParams.get('portal') || '';
  var ACTIVE_MAP_PARAM = _urlParams.get('map') || '';
  var PARENT_MAP_ID = _urlParams.get('parent') || '';
  var INITIAL_TITLE_PARAM = _urlParams.get('title') || '';
  var AUTOSAVE_KEY = ACTIVE_PORTAL_ID
    ? ('town_portal_' + ACTIVE_PORTAL_ID)
    : (ACTIVE_MAP_PARAM || 'town_builder_v1');
  var _bootReady = false, _autoSaveTimer = null, _autoSaveDirty = false;

  function setAutoSaveStatus(text, color) {
    var el = document.getElementById('statusAutoSave');
    if (el) { el.textContent = text; if (color) el.style.color = color; }
  }

  var _townWsOffscreen = null;
  function renderCleanTownWsPng() {
    if (!_townWsOffscreen) _townWsOffscreen = document.createElement('canvas');
    _townWsOffscreen.width = CANVAS_W;
    _townWsOffscreen.height = CANVAS_H;
    renderScene(_townWsOffscreen.getContext('2d'), CANVAS_W, CANVAS_H, false);
    return _townWsOffscreen.toDataURL('image/png');
  }

  async function flushAutoSave() {
    if (!AutoSave || !_bootReady) return;
    if (_autoSaveTimer) { clearTimeout(_autoSaveTimer); _autoSaveTimer = null; }
    _autoSaveDirty = false;
    try {
      var thumb = ProjectRegistry ? ProjectRegistry.createThumbnailDataUrl(mainCanvas, 320, 240) : '';
      var cleanWsPng = renderCleanTownWsPng();
      var titleVal = document.getElementById('townTitleInput').value || '신규 개척 마을';
      var scaleVal = {
        width: parseFloat(document.getElementById('scaleWidthInput').value) || 500,
        height: parseFloat(document.getElementById('scaleHeightInput').value) || 375,
        unit: document.getElementById('scaleUnitSelect').value || 'm'
      };
      var tsNum = await AutoSave.save(AUTOSAVE_KEY, {
        portalId: ACTIVE_PORTAL_ID || null,
        parentId: PARENT_MAP_ID || null,
        title: titleVal,
        scale: scaleVal,
        gridWidth: GW,
        gridHeight: GH,
        canvasWidth: CANVAS_W,
        canvasHeight: CANVAS_H,
        wsCleanPngDataUrl: cleanWsPng,
        thumbDataUrl: thumb,
        theme: state.theme, seaLevel: state.seaLevel, sunShadowEnabled: state.sunShadowEnabled, sunDirDeg: state.sunDirDeg, sunAltDeg: state.sunAltDeg,
        elevGrid: elevGrid, groundIdGrid: groundIdGrid, landR: landR, landG: landG, landB: landB, waterR: waterR, waterG: waterG, waterB: waterB,
        layers: state.layers, objects: state.objects, presetPins: state.presetPins
      });
      if (ProjectRegistry) {
        await ProjectRegistry.upsertMap({
          id: AUTOSAVE_KEY,
          storageKey: AUTOSAVE_KEY,
          type: 'town',
          parentId: PARENT_MAP_ID || undefined,
          portalId: ACTIVE_PORTAL_ID || undefined,
          title: titleVal,
          scale: scaleVal,
          thumbDataUrl: thumb,
          updatedAt: tsNum
        });
      }
      var now = new Date();
      setAutoSaveStatus('💾 자동 저장됨 (' + String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0') + ':' + String(now.getSeconds()).padStart(2, '0') + ')', '#6ee7b7');
    } catch (e) { setAutoSaveStatus('⚠️ 자동 저장 실패', '#fca5a5'); }
  }

  function scheduleAutoSave() {
    if (!_bootReady) return;
    _autoSaveDirty = true;
    setAutoSaveStatus('💾 저장 중...', '#fcd34d');
    if (_autoSaveTimer) clearTimeout(_autoSaveTimer);
    _autoSaveTimer = setTimeout(flushAutoSave, 1100);
  }

  async function boot() {
    await initGroundTextures();
    await StampDB.init();
    renderGroundTexturePaletteUI();
    renderPathPresetCatalogUI();
    renderPathRecentsUI();
    renderTownStampPaletteUI();
    setupSubRegionModal();
    bindEvents();
    StampDB.onChange(renderTownStampPaletteUI);

    if (window.MapShared && window.MapShared.InputPrefs) {
      window.MapShared.InputPrefs.bindToggleButton(document.getElementById('btnPencilOnly'));
    }

    if (window.innerWidth <= 1180) {
      var rs = document.getElementById('rightSidebar');
      var rBtn = document.getElementById('btnReopenRight');
      if (rs) rs.classList.add('collapsed');
      if (rBtn) rBtn.classList.add('visible');
    }

    // Resolve parentId from ProjectRegistry if not in URL
    if (!PARENT_MAP_ID && ProjectRegistry) {
      var allMaps = await ProjectRegistry.getAllMaps();
      var selfEntry = allMaps.find(function (m) { return m.id === AUTOSAVE_KEY; });
      if (selfEntry && selfEntry.parentId) PARENT_MAP_ID = selfEntry.parentId;
    }

    var hubBtn = document.getElementById('btnBackToHub');
    if (hubBtn) {
      hubBtn.addEventListener('click', async function (e) {
        e.preventDefault();
        await flushAutoSave();
        window.location.href = '../index.html';
      });
    }

    var backBtn = document.getElementById('btnBackToContinent');
    if (backBtn) {
      if (!PARENT_MAP_ID && !ACTIVE_PORTAL_ID) {
        backBtn.style.display = 'none';
      } else {
        backBtn.addEventListener('click', async function (e) {
          e.preventDefault();
          await flushAutoSave();
          var targetContinent = PARENT_MAP_ID || 'terrain_builder_v1';
          window.location.href = '../TerrainBuilder/terrain.html?map=' + encodeURIComponent(targetContinent);
        });
      }
    }

    if (ACTIVE_PORTAL_ID || PARENT_MAP_ID) {
      var badge = document.getElementById('portalModeBadge');
      if (badge) {
        badge.textContent = '하부 맵';
        badge.className = 'mb-brand-badge gold';
      }
    }

    ['townTitleInput', 'scaleWidthInput', 'scaleHeightInput', 'scaleUnitSelect'].forEach(function (id) {
      document.getElementById(id).addEventListener('change', scheduleAutoSave);
    });
    window.addEventListener('beforeunload', function () { if (_autoSaveDirty) flushAutoSave(); });
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden' && _autoSaveDirty) flushAutoSave(); });

    var restored = false;
    if (AutoSave) {
      try {
        var saved = await AutoSave.load(AUTOSAVE_KEY);
        var savedGW = (saved && saved.data && Number(saved.data.gridWidth)) || 800;
        var savedGH = (saved && saved.data && Number(saved.data.gridHeight)) || 600;
        if (saved && saved.data && saved.data.elevGrid && saved.data.elevGrid.length === savedGW * savedGH) {
          var d = saved.data;
          if (!PARENT_MAP_ID && d.parentId) PARENT_MAP_ID = d.parentId;
          document.getElementById('townTitleInput').value = d.title || '신규 개척 마을';
          if (d.scale) {
            document.getElementById('scaleWidthInput').value = d.scale.width || 500;
            document.getElementById('scaleHeightInput').value = d.scale.height || 375;
            document.getElementById('scaleUnitSelect').value = d.scale.unit || 'm';
          }
          state.theme = d.theme || 'color'; document.getElementById('themeSelect').value = state.theme;
          state.seaLevel = d.seaLevel !== undefined ? d.seaLevel : 0.40;
          if (d.sunDirDeg !== undefined) { state.sunDirDeg = d.sunDirDeg; document.getElementById('sliderSunDir').value = d.sunDirDeg; document.getElementById('lblSunDir').textContent = d.sunDirDeg + '°'; }
          if (d.sunAltDeg !== undefined) { state.sunAltDeg = d.sunAltDeg; document.getElementById('sliderSunAlt').value = d.sunAltDeg; document.getElementById('lblSunAlt').textContent = d.sunAltDeg + '°'; }

          // If this was a legacy 800x600 save whose physical scale has a different aspect ratio, unstretch it to match scale!
          var targetGW = savedGW, targetGH = savedGH;
          if (!d.gridWidth && d.scale && Number(d.scale.width) > 0 && Number(d.scale.height) > 0 && WsMapBridge.computeAspectGridDimensions) {
            var idealDims = WsMapBridge.computeAspectGridDimensions(Number(d.scale.width) / Number(d.scale.height), 480000);
            if (Math.abs(idealDims.gw - savedGW) > 8 || Math.abs(idealDims.gh - savedGH) > 8) {
              targetGW = idealDims.gw;
              targetGH = idealDims.gh;
            }
          }

          resizeTownDimensions(targetGW, targetGH);
          if (targetGW === savedGW && targetGH === savedGH) {
            elevGrid.set(d.elevGrid);
            if (d.groundIdGrid) groundIdGrid.set(d.groundIdGrid);
            if (d.landR) landR.set(d.landR); if (d.landG) landG.set(d.landG); if (d.landB) landB.set(d.landB);
            if (d.waterR) waterR.set(d.waterR); if (d.waterG) waterG.set(d.waterG); if (d.waterB) waterB.set(d.waterB);
          } else {
            resampleSavedArraysToCurrentGrid(d, savedGW, savedGH);
          }

          if (Array.isArray(d.layers) && d.layers.length > 0) state.layers = d.layers;
          state.objects = d.objects || [];
          state.presetPins = d.presetPins || [];
          updateRasterRegion(0, 0, GW - 1, GH - 1);
          renderMainCanvas();
          restored = true;
          setAutoSaveStatus('💾 불러옴', '#6ee7b7');
        } else if (ACTIVE_PORTAL_ID) {
          var initRec = await AutoSave.load('portal_init_' + ACTIVE_PORTAL_ID);
          var initData = initRec && initRec.data;
          if (!initData && window.name) {
            try {
              var parsed = JSON.parse(window.name);
              if (parsed && parsed.mapBuilderPortalHandoff && parsed.mapBuilderPortalHandoff.portalId === ACTIVE_PORTAL_ID) {
                initData = parsed.mapBuilderPortalHandoff;
              }
            } catch (_) {}
          }

          if (initData) {
            if (!PARENT_MAP_ID && initData.parentId) PARENT_MAP_ID = initData.parentId;
            if (initData.initMode === 'terrain' && initData.cropped) {
              resetToFlatPlain(false);
              importCroppedSubRegion(initData.cropped, '');
              document.getElementById('townTitleInput').value = initData.title || '포털 거점';
              undoStack.length = 0;
              restored = true;
            } else {
              if (initData.scale && Number(initData.scale.width) > 0 && Number(initData.scale.height) > 0 && WsMapBridge.computeAspectGridDimensions) {
                var flatDims = WsMapBridge.computeAspectGridDimensions(Number(initData.scale.width) / Number(initData.scale.height), 480000);
                resizeTownDimensions(flatDims.gw, flatDims.gh);
              }
              resetToFlatPlain(false);
              document.getElementById('townTitleInput').value = initData.title || '포털 마을';
              if (initData.scale) {
                document.getElementById('scaleWidthInput').value = initData.scale.width || 500;
                document.getElementById('scaleHeightInput').value = initData.scale.height || 375;
                document.getElementById('scaleUnitSelect').value = initData.scale.unit || 'm';
              }
              restored = true;
            }
          }
        }
      } catch (err) { console.warn('Town AutoSave skipped:', err); }
    }

    if (!restored) {
      resetToFlatPlain(false);
      if (INITIAL_TITLE_PARAM) {
        document.getElementById('townTitleInput').value = INITIAL_TITLE_PARAM;
      }
      setAutoSaveStatus('💾 자동 저장 활성', '#6ee7b7');
    }

    if (window.MapShared.initCustomColorPickers) {
      window.MapShared.initCustomColorPickers();
    }

    renderLayerStackUI();
    renderObjectListUI();
    renderPinListUI();
    setActiveTool('path');
    _bootReady = true;

    if (!restored || ACTIVE_PORTAL_ID) {
      flushAutoSave();
    }

    setTimeout(function () { viewportCtrl.fitToViewport(40); updateScaleBarUI(); }, 30);
  }

  boot();
})();
