/* ==========================================================================
   WorldStudio — [Part 1] 다중 계층 세계 지도 모듈 (part1-map.js)
   구현 범위:
   - 기본 20,000 × 15,000 km 스케일 + 다중 경유지 거리·이동 소요일 측정 자(Ruler) + 격자(Grid)
   - 해상도 독립 정규화 비율 좌표계 (0.0 ~ 1.0) + 고해상도 이미지 교체 보존 (IndexedDB 연동)
   - 우측 상단 4대 레이어 개별 On/Off (판 경계/단층선, 기후대, 세력권/영지, 이동 루트/해로) + 폴리곤/루트 그리기
   - 2종 핀(일반 거점 핀 / 세부 지도 포털 핀) + 무한 다단계 하위 지도 중첩 & 브레드크럼 복귀
   ========================================================================== */

(function (global) {
  'use strict';

  var Core = global.WorldCore;
  if (!Core) {
    console.error('[Part1-Map] WorldCore가 로드되지 않았습니다.');
    return;
  }

  var LAYER_DEFS = [
    { key: 'tectonic', label: '판 경계 / 단층선', defaultColor: '#e06c75' },
    { key: 'climate', label: '기후대', defaultColor: '#56b6c2' },
    { key: 'territory', label: '세력권 / 영지', defaultColor: '#d4a853' },
    { key: 'route', label: '이동 루트 / 해로', defaultColor: '#6fa3eb' }
  ];

  var COLOR_PRESETS = [
    '#e06c75',
    '#56b6c2',
    '#d4a853',
    '#6fa3eb',
    '#7bc490',
    '#b48ead',
    '#e58a52',
    '#abb2bf'
  ];

  var BASE_WORLD_W = 1600;

  /* 모듈 내부 런타임 상태 */
  var rootEl = null;
  var workspaceEl = null;
  var canvasEl = null;
  var ctx = null;
  var breadcrumbEl = null;
  var scalePillEl = null;
  var layerPanelEl = null;
  var layerBodyEl = null;
  var bannerEl = null;
  var popoverEl = null;
  var toolbarEl = null;
  var hiddenImgInput = null;

  var currentMapId = 'root';
  var activeImageObj = null;
  var activeImageRefId = null;

  /* 뷰포트 카메라 (월드 논리 좌표 -> 화면 픽셀) */
  var cam = {
    x: 0,
    y: 0,
    zoom: 1,
    needsFit: true
  };

  /* 도구 상태: 'pan' | 'add_landmark' | 'add_portal' | 'draw_zone' | 'ruler' | 'move_pin' */
  var toolMode = 'pan';
  var movingPinId = null;
  var selectedPinId = null;
  var hoveredPinId = null;
  var showZoneLabels = true;
  var layerPanelCollapsed = false;

  /* 폴리곤/루트 드로잉 버퍼 */
  var draftPoints = [];
  var cursorNormPos = null;

  /* 측정 자(Ruler) 버퍼 */
  var rulerPoints = [];
  var selectedTravelModeId = 'walk';

  /* 포인터 / 핀치 줌 / 더블탭 추적 */
  var activePointers = {};
  var isDraggingMap = false;
  var dragStartClient = { x: 0, y: 0 };
  var camStart = { x: 0, y: 0 };
  var pointerMovedDist = 0;
  var lastPinchDist = null;
  var lastPinchMid = null;
  var lastPinTap = { pinId: null, time: 0 };
  var lastCanvasTapTime = 0;

  /* ------------------------------------------------------------------------
     1. 현재 지도 데이터 헬퍼 및 좌표 변환 (0.0 ~ 1.0 정규화 비율 좌표계)
     ------------------------------------------------------------------------ */
  function ensureRootMap() {
    var maps = Core.state.data.maps;
    if (!maps || !maps.root) {
      Core.state.data.maps = Core.state.data.maps || {};
      Core.state.data.maps.root = {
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
        activeLayers: { tectonic: true, climate: true, territory: true, route: true },
        travelModes: [
          { id: 'walk', name: '도보', kmPerDay: 30 },
          { id: 'horse', name: '기마', kmPerDay: 65 },
          { id: 'ship', name: '범선', kmPerDay: 180 }
        ]
      };
    }
    if (!Core.state.data.maps[currentMapId]) {
      currentMapId = 'root';
    }
    var m = Core.state.data.maps[currentMapId];
    if (!m.activeLayers) {
      m.activeLayers = { tectonic: true, climate: true, territory: true, route: true };
    }
    if (!Array.isArray(m.travelModes) || !m.travelModes.length) {
      m.travelModes = [
        { id: 'walk', name: '도보', kmPerDay: 30 },
        { id: 'horse', name: '기마', kmPerDay: 65 },
        { id: 'ship', name: '범선', kmPerDay: 180 }
      ];
    }
    if (!m.unit) m.unit = 'km';
    if (!m.widthKm || m.widthKm <= 0) m.widthKm = 20000;
    if (!m.heightKm || m.heightKm <= 0) m.heightKm = 15000;
    return m;
  }

  function getMapLogicalSize() {
    var mapObj = ensureRootMap();
    if (activeImageObj && activeImageObj.naturalWidth > 0 && activeImageObj.naturalHeight > 0) {
      var ratio = activeImageObj.naturalHeight / activeImageObj.naturalWidth;
      return { w: BASE_WORLD_W, h: Math.round(BASE_WORLD_W * ratio) };
    }
    var scaleRatio = mapObj.heightKm / mapObj.widthKm;
    if (!isFinite(scaleRatio) || scaleRatio <= 0.15 || scaleRatio >= 5) {
      scaleRatio = 0.75;
    }
    return { w: BASE_WORLD_W, h: Math.round(BASE_WORLD_W * scaleRatio) };
  }

  function normToScreen(nx, ny) {
    var sz = getMapLogicalSize();
    return {
      x: cam.x + nx * sz.w * cam.zoom,
      y: cam.y + ny * sz.h * cam.zoom
    };
  }

  function screenToNorm(sx, sy) {
    var sz = getMapLogicalSize();
    return {
      x: (sx - cam.x) / (sz.w * cam.zoom),
      y: (sy - cam.y) / (sz.h * cam.zoom)
    };
  }

  function clamp01(v) {
    return Math.max(0, Math.min(1, Number(v) || 0));
  }

  function fitCameraToViewport() {
    if (!canvasEl) return;
    var rect = canvasEl.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) return;
    var sz = getMapLogicalSize();
    var padX = Math.min(80, rect.width * 0.08);
    var padY = Math.min(90, rect.height * 0.12);
    var availW = Math.max(100, rect.width - padX * 2);
    var availH = Math.max(100, rect.height - padY * 2);
    var scale = Math.min(availW / sz.w, availH / sz.h);
    cam.zoom = Math.max(0.18, Math.min(4, scale));
    cam.x = (rect.width - sz.w * cam.zoom) / 2;
    cam.y = (rect.height - sz.h * cam.zoom) / 2;
    cam.needsFit = false;
  }

  function zoomAtPoint(factor, pivotX, pivotY) {
    var prevZoom = cam.zoom;
    var nextZoom = Math.max(0.15, Math.min(12, prevZoom * factor));
    if (Math.abs(nextZoom - prevZoom) < 0.0001) return;
    var worldX = (pivotX - cam.x) / prevZoom;
    var worldY = (pivotY - cam.y) / prevZoom;
    cam.zoom = nextZoom;
    cam.x = pivotX - worldX * nextZoom;
    cam.y = pivotY - worldY * nextZoom;
    updatePinPopoverPosition();
    drawCanvas();
  }

  /* ------------------------------------------------------------------------
     2. 이미지 볼트(IndexedDB)에서 현재 지도 배경 이미지 비동기 로드
     ------------------------------------------------------------------------ */
  function syncActiveMapImage() {
    var mapObj = ensureRootMap();
    var wantedId = mapObj.imageId || null;
    if (!wantedId) {
      activeImageRefId = null;
      activeImageObj = null;
      if (cam.needsFit) fitCameraToViewport();
      drawCanvas();
      return;
    }
    if (wantedId === activeImageRefId && activeImageObj) {
      if (cam.needsFit) fitCameraToViewport();
      drawCanvas();
      return;
    }
    activeImageRefId = wantedId;
    Core.assets.get(wantedId).then(function (dataUrl) {
      if (activeImageRefId !== wantedId) return;
      if (!dataUrl) {
        activeImageObj = null;
        if (cam.needsFit) fitCameraToViewport();
        drawCanvas();
        return;
      }
      var img = new Image();
      img.onload = function () {
        if (activeImageRefId !== wantedId) return;
        activeImageObj = img;
        if (cam.needsFit) fitCameraToViewport();
        drawCanvas();
      };
      img.onerror = function () {
        activeImageObj = null;
        drawCanvas();
      };
      img.src = dataUrl;
    });
  }

  /* ------------------------------------------------------------------------
     3. 거리 및 이동 소요일 계산 (20,000 × 15,000 km 및 로컬 m/km 자동 대응)
     ------------------------------------------------------------------------ */
  function calcSegmentDistance(p1, p2, mapObj) {
    var dx = (p2.x - p1.x) * mapObj.widthKm;
    var dy = (p2.y - p1.y) * mapObj.heightKm;
    return Math.sqrt(dx * dx + dy * dy);
  }

  function formatDistanceLabel(val, unit) {
    if (unit === 'm') {
      if (val >= 1000) return (val / 1000).toFixed(2) + ' km';
      return val.toFixed(val < 10 ? 1 : 0) + ' m';
    }
    if (val >= 100) {
      return Math.round(val).toLocaleString('ko-KR') + ' km';
    }
    if (val >= 1) {
      return val.toFixed(1) + ' km';
    }
    return Math.round(val * 1000) + ' m';
  }

  function formatTravelTime(distanceInMapUnit, unit, kmPerDay) {
    if (!kmPerDay || kmPerDay <= 0) return '-';
    var distKm = unit === 'm' ? distanceInMapUnit / 1000 : distanceInMapUnit;
    var days = distKm / kmPerDay;
    if (days <= 0) return '0시간';
    if (days < 1 / 24) {
      var mins = Math.max(1, Math.round(days * 24 * 60));
      return '약 ' + mins + '분';
    }
    if (days < 1) {
      return '약 ' + (days * 24).toFixed(1) + '시간';
    }
    if (days >= 60) {
      var months = Math.floor(days / 30);
      var remDays = Math.round(days % 30);
      return '약 ' + days.toFixed(1) + '일 (' + months + '개월 ' + remDays + '일)';
    }
    return '약 ' + days.toFixed(1) + '일';
  }

  /* ------------------------------------------------------------------------
     4. 다단계 포털 브레드크럼(Breadcrumb) 경로 계산 및 전환
     ------------------------------------------------------------------------ */
  function getBreadcrumbChain(mapId) {
    var chain = [];
    var visited = {};
    var curId = mapId;
    var maps = Core.state.data.maps || {};

    while (curId && maps[curId] && !visited[curId]) {
      visited[curId] = true;
      chain.unshift(maps[curId]);
      curId = maps[curId].parentMapId;
    }
    if (!chain.length && maps.root) {
      chain.push(maps.root);
    }
    return chain;
  }

  function enterMap(targetMapId) {
    if (!targetMapId || !Core.state.data.maps[targetMapId]) return;
    currentMapId = targetMapId;
    selectedPinId = null;
    hoveredPinId = null;
    movingPinId = null;
    draftPoints = [];
    rulerPoints = [];
    if (toolMode === 'move_pin') toolMode = 'pan';
    cam.needsFit = true;
    Core.hideTooltip();
    hidePinPopover();
    syncActiveMapImage();
    renderHUD();
    drawCanvas();
  }

  /* ------------------------------------------------------------------------
     5. HUD 렌더링 (브레드크럼 / 레이어 컨트롤 / 상태 배너 / 도구바)
     ------------------------------------------------------------------------ */
  function renderBreadcrumbsAndScale() {
    if (!breadcrumbEl || !scalePillEl) return;
    var mapObj = ensureRootMap();
    var chain = getBreadcrumbChain(currentMapId);

    breadcrumbEl.innerHTML = chain
      .map(function (m, idx) {
        var isCurrent = idx === chain.length - 1;
        var sep = idx > 0 ? '<span class="map-crumb-sep">&gt;</span>' : '';
        return (
          sep +
          '<button type="button" class="map-crumb-btn' +
          (isCurrent ? ' is-current' : '') +
          '" data-crumb-map="' +
          Core.escapeHtml(m.id) +
          '">' +
          Core.escapeHtml(m.name) +
          '</button>'
        );
      })
      .join('');

    var crumbBtns = breadcrumbEl.querySelectorAll('[data-crumb-map]');
    for (var i = 0; i < crumbBtns.length; i++) {
      crumbBtns[i].addEventListener('click', function (ev) {
        var targetId = ev.currentTarget.getAttribute('data-crumb-map');
        if (targetId && targetId !== currentMapId) {
          enterMap(targetId);
        }
      });
    }

    var wStr = Number(mapObj.widthKm).toLocaleString('ko-KR');
    var hStr = Number(mapObj.heightKm).toLocaleString('ko-KR');
    scalePillEl.innerHTML =
      '<span>스케일</span> <strong>' +
      Core.escapeHtml(wStr + ' × ' + hStr + ' ' + mapObj.unit) +
      '</strong> <span>· 줌 ' +
      Math.round(cam.zoom * 100) +
      '%</span>';
  }

  function renderLayerPanel() {
    if (!layerBodyEl || !layerPanelEl) return;
    var mapObj = ensureRootMap();
    layerPanelEl.classList.toggle('is-collapsed', layerPanelCollapsed);

    var mapZones = (Core.state.data.zones || []).filter(function (z) {
      return z.mapId === currentMapId;
    });

    var layerRowsHtml = LAYER_DEFS.map(function (ld) {
      var checked = mapObj.activeLayers[ld.key] !== false;
      var count = mapZones.filter(function (z) { return z.layer === ld.key; }).length;
      return (
        '<label class="layer-toggle-row">' +
        '  <span class="layer-toggle-left">' +
        '    <span class="layer-swatch" style="background:' + ld.defaultColor + '"></span>' +
        '    <span>' + Core.escapeHtml(ld.label) + ' (' + count + ')</span>' +
        '  </span>' +
        '  <input type="checkbox" data-layer-toggle="' + ld.key + '"' + (checked ? ' checked' : '') + ' />' +
        '</label>'
      );
    }).join('');

    var zoneItemsHtml = '';
    if (mapZones.length > 0) {
      zoneItemsHtml =
        '<div class="layer-divider"></div>' +
        '<div style="font-size:11px;color:var(--text-muted);padding:2px 4px;font-weight:600;">그려진 영역·루트 (' +
        mapZones.length +
        '개 · 클릭 편집)</div>' +
        '<div class="map-zone-mini-list">' +
        mapZones
          .map(function (z) {
            return (
              '<button type="button" class="map-zone-mini-item" data-edit-zone="' +
              Core.escapeHtml(z.id) +
              '">' +
              '  <span style="display:inline-flex;align-items:center;gap:6px;min-width:0;overflow:hidden;">' +
              '    <span class="layer-swatch" style="background:' + Core.escapeHtml(z.color || '#d4a853') + '"></span>' +
              '    <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' +
              Core.escapeHtml(z.name) +
              '    </span>' +
              '  </span>' +
              '  <span style="font-size:10px;color:var(--text-muted)">' +
              (z.shapeType === 'polyline' ? '선' : '영역') +
              '</span>' +
              '</button>'
            );
          })
          .join('') +
        '</div>';
    }

    layerBodyEl.innerHTML =
      layerRowsHtml +
      '<div class="layer-divider"></div>' +
      '<label class="layer-toggle-row">' +
      '  <span class="layer-toggle-left"><span>좌표 격자 (Grid) 오버레이</span></span>' +
      '  <input type="checkbox" id="chk-map-grid"' + (mapObj.gridVisible ? ' checked' : '') + ' />' +
      '</label>' +
      '<label class="layer-toggle-row">' +
      '  <span class="layer-toggle-left"><span>영역 이름표 표시</span></span>' +
      '  <input type="checkbox" id="chk-zone-labels"' + (showZoneLabels ? ' checked' : '') + ' />' +
      '</label>' +
      zoneItemsHtml;

    var layerChks = layerBodyEl.querySelectorAll('[data-layer-toggle]');
    for (var i = 0; i < layerChks.length; i++) {
      layerChks[i].addEventListener('change', function (ev) {
        var key = ev.currentTarget.getAttribute('data-layer-toggle');
        mapObj.activeLayers[key] = ev.currentTarget.checked;
        Core.save();
        drawCanvas();
      });
    }

    var gridChk = layerBodyEl.querySelector('#chk-map-grid');
    if (gridChk) {
      gridChk.addEventListener('change', function (ev) {
        mapObj.gridVisible = ev.currentTarget.checked;
        Core.save();
        drawCanvas();
      });
    }

    var lblChk = layerBodyEl.querySelector('#chk-zone-labels');
    if (lblChk) {
      lblChk.addEventListener('change', function (ev) {
        showZoneLabels = ev.currentTarget.checked;
        drawCanvas();
      });
    }

    var zoneBtns = layerBodyEl.querySelectorAll('[data-edit-zone]');
    for (var j = 0; j < zoneBtns.length; j++) {
      zoneBtns[j].addEventListener('click', function (ev) {
        var zid = ev.currentTarget.getAttribute('data-edit-zone');
        openZoneModal(zid);
      });
    }
  }

  function renderActiveBanner() {
    if (!bannerEl) return;
    var mapObj = ensureRootMap();

    if (toolMode === 'ruler') {
      var totalDist = 0;
      for (var i = 1; i < rulerPoints.length; i++) {
        totalDist += calcSegmentDistance(rulerPoints[i - 1], rulerPoints[i], mapObj);
      }
      var modes = mapObj.travelModes;
      var curMode = modes.find(function (m) { return m.id === selectedTravelModeId; }) || modes[0];
      var modeOpts = modes
        .map(function (m) {
          return (
            '<option value="' +
            Core.escapeHtml(m.id) +
            '"' +
            (m.id === curMode.id ? ' selected' : '') +
            '>' +
            Core.escapeHtml(m.name + ' (' + m.kmPerDay + ' km/일)') +
            '</option>'
          );
        })
        .join('');

      bannerEl.hidden = false;
      bannerEl.innerHTML =
        '<div class="ruler-readout">' +
        '  <span>측정 자 (' + rulerPoints.length + '점):</span>' +
        '  <span class="ruler-dist-badge">' +
        (rulerPoints.length >= 2 ? formatDistanceLabel(totalDist, mapObj.unit) : '지점을 2곳 이상 찍으세요') +
        '  </span>' +
        '  <select id="sel-ruler-travel" class="ruler-travel-select">' + modeOpts + '</select>' +
        (rulerPoints.length >= 2
          ? '<span>소요일: <strong style="color:var(--accent-gold)">' +
            Core.escapeHtml(formatTravelTime(totalDist, mapObj.unit, curMode.kmPerDay)) +
            '</strong></span>'
          : '') +
        '</div>' +
        '<div style="display:inline-flex;gap:6px;margin-left:auto;">' +
        '  <button type="button" class="btn btn-ghost btn-sm" id="btn-ruler-undo"' +
        (rulerPoints.length === 0 ? ' disabled' : '') +
        '>한 점 취소</button>' +
        '  <button type="button" class="btn btn-ghost btn-sm" id="btn-ruler-clear">초기화</button>' +
        '  <button type="button" class="btn btn-primary btn-sm" id="btn-ruler-done">종료</button>' +
        '</div>';

      bannerEl.querySelector('#sel-ruler-travel').addEventListener('change', function (ev) {
        selectedTravelModeId = ev.currentTarget.value;
        renderActiveBanner();
      });
      bannerEl.querySelector('#btn-ruler-undo').addEventListener('click', function () {
        rulerPoints.pop();
        renderActiveBanner();
        drawCanvas();
      });
      bannerEl.querySelector('#btn-ruler-clear').addEventListener('click', function () {
        rulerPoints = [];
        renderActiveBanner();
        drawCanvas();
      });
      bannerEl.querySelector('#btn-ruler-done').addEventListener('click', function () {
        setToolMode('pan');
      });
    } else if (toolMode === 'draw_zone') {
      bannerEl.hidden = false;
      bannerEl.innerHTML =
        '<span>꼭짓점을 찍어 영역이나 루트를 그리세요 (현재 <strong>' +
        draftPoints.length +
        '</strong>점)</span>' +
        '<div style="display:inline-flex;gap:6px;flex-wrap:wrap;margin-left:auto;">' +
        '  <button type="button" class="btn btn-ghost btn-sm" id="btn-zone-undo"' +
        (draftPoints.length === 0 ? ' disabled' : '') +
        '>점 취소</button>' +
        '  <button type="button" class="btn btn-sm" id="btn-zone-finish-line"' +
        (draftPoints.length < 2 ? ' disabled' : '') +
        '>선형(해로·단층) 완성</button>' +
        '  <button type="button" class="btn btn-primary btn-sm" id="btn-zone-finish-poly"' +
        (draftPoints.length < 3 ? ' disabled' : '') +
        '>다각형 영역 완성</button>' +
        '  <button type="button" class="btn btn-ghost btn-sm" id="btn-zone-cancel">취소</button>' +
        '</div>';

      bannerEl.querySelector('#btn-zone-undo').addEventListener('click', function () {
        draftPoints.pop();
        renderActiveBanner();
        drawCanvas();
      });
      bannerEl.querySelector('#btn-zone-finish-line').addEventListener('click', function () {
        if (draftPoints.length >= 2) openNewZoneModalFromDraft('polyline');
      });
      bannerEl.querySelector('#btn-zone-finish-poly').addEventListener('click', function () {
        if (draftPoints.length >= 3) openNewZoneModalFromDraft('polygon');
      });
      bannerEl.querySelector('#btn-zone-cancel').addEventListener('click', function () {
        draftPoints = [];
        setToolMode('pan');
      });
    } else if (toolMode === 'add_landmark' || toolMode === 'add_portal') {
      var label = toolMode === 'add_portal' ? '세부 지도 포털 핀' : '일반 거점 핀';
      bannerEl.hidden = false;
      bannerEl.innerHTML =
        '<span>지도 위 원하는 지점을 클릭/탭하여 <strong>[' +
        label +
        ']</strong>을 배치하세요.</span>' +
        '<button type="button" class="btn btn-ghost btn-sm" id="btn-pin-mode-cancel" style="margin-left:auto;">취소</button>';
      bannerEl.querySelector('#btn-pin-mode-cancel').addEventListener('click', function () {
        setToolMode('pan');
      });
    } else if (toolMode === 'move_pin' && movingPinId) {
      var targetPin = Core.state.data.pins.find(function (p) { return p.id === movingPinId; });
      bannerEl.hidden = false;
      bannerEl.innerHTML =
        '<span><strong>"' +
        Core.escapeHtml(targetPin ? targetPin.name : '핀') +
        '"</strong>의 새 위치를 지도 위에서 클릭/탭하세요.</span>' +
        '<button type="button" class="btn btn-ghost btn-sm" id="btn-move-pin-cancel" style="margin-left:auto;">취소</button>';
      bannerEl.querySelector('#btn-move-pin-cancel').addEventListener('click', function () {
        movingPinId = null;
        setToolMode('pan');
      });
    } else {
      bannerEl.hidden = true;
      bannerEl.innerHTML = '';
    }
  }

  function renderToolbarState() {
    if (!toolbarEl || !workspaceEl) return;
    var toolBtns = toolbarEl.querySelectorAll('[data-map-tool]');
    for (var i = 0; i < toolBtns.length; i++) {
      var t = toolBtns[i].getAttribute('data-map-tool');
      toolBtns[i].classList.toggle('is-active', t === toolMode);
    }
    workspaceEl.classList.toggle('is-crosshair', toolMode !== 'pan');
  }

  function renderHUD() {
    renderBreadcrumbsAndScale();
    renderLayerPanel();
    renderActiveBanner();
    renderToolbarState();
  }

  function setToolMode(nextMode) {
    toolMode = nextMode;
    if (nextMode !== 'draw_zone') draftPoints = [];
    if (nextMode !== 'move_pin') movingPinId = null;
    if (nextMode !== 'pan') hidePinPopover();
    Core.hideTooltip();
    renderActiveBanner();
    renderToolbarState();
    drawCanvas();
  }

  /* ------------------------------------------------------------------------
     6. 캔버스 렌더링 (배경 해도 · 이미지 · 격자 · 폴리곤 레이어 · 측정 자 · 핀)
     ------------------------------------------------------------------------ */
  function hexToRgba(hex, alpha) {
    var clean = String(hex || '#d4a853').replace('#', '');
    if (clean.length === 3) {
      clean = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
    }
    var num = parseInt(clean, 16);
    if (isNaN(num)) return 'rgba(212, 168, 83, ' + alpha + ')';
    var r = (num >> 16) & 255;
    var g = (num >> 8) & 255;
    var b = num & 255;
    return 'rgba(' + r + ', ' + g + ', ' + b + ', ' + alpha + ')';
  }

  function drawCompassRose(cx, cy) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = 'rgba(212, 168, 83, 0.28)';
    ctx.fillStyle = 'rgba(212, 168, 83, 0.25)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -28);
    ctx.lineTo(5, 0);
    ctx.lineTo(0, 28);
    ctx.lineTo(-5, 0);
    ctx.closePath();
    ctx.stroke();
    ctx.font = '700 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('N', 0, -32);
    ctx.restore();
  }

  function drawCanvas() {
    if (!canvasEl || !ctx) return;
    var rect = canvasEl.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;

    if (cam.needsFit) {
      fitCameraToViewport();
    }

    var dpr = Math.min(global.devicePixelRatio || 1, 2.5);
    var targetW = Math.round(rect.width * dpr);
    var targetH = Math.round(rect.height * dpr);
    if (canvasEl.width !== targetW || canvasEl.height !== targetH) {
      canvasEl.width = targetW;
      canvasEl.height = targetH;
    }

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);

    var mapObj = ensureRootMap();
    var sz = getMapLogicalSize();
    var mapLeft = cam.x;
    var mapTop = cam.y;
    var mapW = sz.w * cam.zoom;
    var mapH = sz.h * cam.zoom;

    var appCfg = (Core.state.meta && Core.state.meta.appearance) || {};
    var isScenicMode = appCfg.bgPreset && appCfg.bgPreset !== 'pure-dark';

    /* 6-1. 지도 바탕 프레임 또는 실제 업로드 지도 이미지 */
    ctx.save();
    ctx.shadowColor = isScenicMode ? 'rgba(0, 0, 0, 0.45)' : 'rgba(0, 0, 0, 0.65)';
    ctx.shadowBlur = isScenicMode ? 34 : 28;
    ctx.shadowOffsetY = isScenicMode ? 8 : 0;
    ctx.fillStyle = isScenicMode ? '#244d6e' : '#141923';
    ctx.fillRect(mapLeft, mapTop, mapW, mapH);
    ctx.restore();

    if (activeImageObj) {
      ctx.drawImage(activeImageObj, mapLeft, mapTop, mapW, mapH);
    } else {
      /* 기본 해도 배경: 풍경 배경 모드일 때는 산뜻한 클래식 해양도 블루, 검정 배경일 때는 다크 해도 */
      var grad = ctx.createLinearGradient(mapLeft, mapTop, mapLeft + mapW, mapTop + mapH);
      if (isScenicMode) {
        grad.addColorStop(0, '#2e5f85');
        grad.addColorStop(0.5, '#376f98');
        grad.addColorStop(1, '#234c6b');
      } else {
        grad.addColorStop(0, '#161c27');
        grad.addColorStop(0.5, '#1b2230');
        grad.addColorStop(1, '#131822');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(mapLeft, mapTop, mapW, mapH);

      ctx.strokeStyle = isScenicMode ? 'rgba(248, 240, 218, 0.14)' : 'rgba(212, 168, 83, 0.055)';
      ctx.lineWidth = 1;
      for (var gx = 1; gx < 8; gx++) {
        var lx = mapLeft + (mapW * gx) / 8;
        ctx.beginPath();
        ctx.moveTo(lx, mapTop);
        ctx.lineTo(lx, mapTop + mapH);
        ctx.stroke();
      }
      for (var gy = 1; gy < 6; gy++) {
        var ly = mapTop + (mapH * gy) / 6;
        ctx.beginPath();
        ctx.moveTo(mapLeft, ly);
        ctx.lineTo(mapLeft + mapW, ly);
        ctx.stroke();
      }
      if (mapW > 180 && mapH > 140) {
        drawCompassRose(mapLeft + mapW - 48, mapTop + mapH - 48);
      }
    }

    /* 지도 테두리 (참조 이미지처럼 밝은 풍경 배경 위에서는 크림색 액자 매트 테두리 연출) */
    if (isScenicMode) {
      ctx.save();
      ctx.strokeStyle = '#f3ebd6';
      ctx.lineWidth = 4.5;
      ctx.strokeRect(mapLeft - 2, mapTop - 2, mapW + 4, mapH + 4);
      ctx.strokeStyle = 'rgba(20, 28, 38, 0.55)';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(mapLeft - 4.5, mapTop - 4.5, mapW + 9, mapH + 9);
      ctx.strokeRect(mapLeft, mapTop, mapW, mapH);
      ctx.restore();
    } else {
      ctx.strokeStyle = 'rgba(212, 168, 83, 0.36)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(mapLeft, mapTop, mapW, mapH);
    }

    /* 6-2. 좌표 격자(Grid) 오버레이 */
    if (mapObj.gridVisible) {
      var cols = mapObj.gridCols || 20;
      var rows = mapObj.gridRows || 15;
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.17)';
      ctx.lineWidth = 1;
      ctx.font = '600 10px monospace';
      ctx.fillStyle = 'rgba(236, 239, 245, 0.62)';

      for (var c = 0; c <= cols; c++) {
        var xPos = mapLeft + (mapW * c) / cols;
        if (c > 0 && c < cols) {
          ctx.beginPath();
          ctx.moveTo(xPos, mapTop);
          ctx.lineTo(xPos, mapTop + mapH);
          ctx.stroke();
        }
        if (c < cols && mapW / cols > 22) {
          var colName = c < 26 ? String.fromCharCode(65 + c) : 'A' + String.fromCharCode(65 + (c - 26));
          ctx.textAlign = 'center';
          ctx.fillText(colName, xPos + mapW / cols / 2, mapTop + 13);
        }
      }

      for (var r = 0; r <= rows; r++) {
        var yPos = mapTop + (mapH * r) / rows;
        if (r > 0 && r < rows) {
          ctx.beginPath();
          ctx.moveTo(mapLeft, yPos);
          ctx.lineTo(mapLeft + mapW, yPos);
          ctx.stroke();
        }
        if (r < rows && mapH / rows > 18) {
          ctx.textAlign = 'left';
          ctx.fillText(String(r + 1), mapLeft + 5, yPos + mapH / rows / 2 + 3);
        }
      }
      ctx.restore();
    }

    /* 6-3. 4대 레이어 폴리곤 영역(Zone) 및 루트/단층선 렌더링 */
    var zones = (Core.state.data.zones || []).filter(function (z) {
      return z.mapId === currentMapId && mapObj.activeLayers[z.layer] !== false;
    });

    for (var zi = 0; zi < zones.length; zi++) {
      var z = zones[zi];
      if (!Array.isArray(z.points) || z.points.length < 2) continue;
      var zColor = z.color || '#d4a853';
      var zOpacity = typeof z.opacity === 'number' ? z.opacity : 0.24;

      ctx.save();
      ctx.beginPath();
      var sumX = 0;
      var sumY = 0;
      for (var pi = 0; pi < z.points.length; pi++) {
        var sp = normToScreen(z.points[pi].x, z.points[pi].y);
        sumX += sp.x;
        sumY += sp.y;
        if (pi === 0) ctx.moveTo(sp.x, sp.y);
        else ctx.lineTo(sp.x, sp.y);
      }

      if (z.shapeType === 'polyline') {
        ctx.strokeStyle = zColor;
        ctx.lineWidth = z.layer === 'tectonic' ? 2.6 : 2.4;
        if (z.layer === 'route' || z.layer === 'tectonic') {
          ctx.setLineDash(z.layer === 'tectonic' ? [8, 5] : [6, 6]);
        }
        ctx.stroke();
      } else {
        ctx.closePath();
        ctx.fillStyle = hexToRgba(zColor, zOpacity);
        ctx.fill();
        ctx.strokeStyle = hexToRgba(zColor, Math.min(1, zOpacity + 0.45));
        ctx.lineWidth = 1.8;
        if (z.layer === 'tectonic') ctx.setLineDash([7, 4]);
        ctx.stroke();
      }

      if (showZoneLabels && z.name) {
        var cx = sumX / z.points.length;
        var cy = sumY / z.points.length;
        ctx.setLineDash([]);
        ctx.font = '600 12px sans-serif';
        var tw = ctx.measureText(z.name).width;
        ctx.fillStyle = 'rgba(13, 16, 23, 0.78)';
        ctx.fillRect(cx - tw / 2 - 6, cy - 10, tw + 12, 20);
        ctx.strokeStyle = hexToRgba(zColor, 0.65);
        ctx.lineWidth = 1;
        ctx.strokeRect(cx - tw / 2 - 6, cy - 10, tw + 12, 20);
        ctx.fillStyle = '#eceff5';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(z.name, cx, cy);
      }
      ctx.restore();
    }

    /* 6-4. 현재 그리는 중인 폴리곤/루트 미리보기 */
    if (toolMode === 'draw_zone' && draftPoints.length > 0) {
      ctx.save();
      ctx.beginPath();
      for (var di = 0; di < draftPoints.length; di++) {
        var dp = normToScreen(draftPoints[di].x, draftPoints[di].y);
        if (di === 0) ctx.moveTo(dp.x, dp.y);
        else ctx.lineTo(dp.x, dp.y);
      }
      if (cursorNormPos) {
        var cp = normToScreen(cursorNormPos.x, cursorNormPos.y);
        ctx.lineTo(cp.x, cp.y);
      }
      if (draftPoints.length >= 3) {
        ctx.fillStyle = 'rgba(212, 168, 83, 0.16)';
        ctx.fill();
      }
      ctx.strokeStyle = '#d4a853';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);

      for (var dv = 0; dv < draftPoints.length; dv++) {
        var vp = normToScreen(draftPoints[dv].x, draftPoints[dv].y);
        ctx.beginPath();
        ctx.arc(vp.x, vp.y, dv === 0 ? 6 : 4.5, 0, Math.PI * 2);
        ctx.fillStyle = dv === 0 ? '#d4a853' : '#eceff5';
        ctx.fill();
        ctx.strokeStyle = '#0c0e12';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.restore();
    }

    /* 6-5. 거리·이동시간 측정 자(Ruler) 렌더링 */
    if (rulerPoints.length > 0) {
      ctx.save();
      ctx.strokeStyle = '#f0c674';
      ctx.lineWidth = 2.4;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      for (var ri = 0; ri < rulerPoints.length; ri++) {
        var rp = normToScreen(rulerPoints[ri].x, rulerPoints[ri].y);
        if (ri === 0) ctx.moveTo(rp.x, rp.y);
        else ctx.lineTo(rp.x, rp.y);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      var accum = 0;
      for (var rj = 0; rj < rulerPoints.length; rj++) {
        var ptScreen = normToScreen(rulerPoints[rj].x, rulerPoints[rj].y);
        if (rj > 0) {
          var segDist = calcSegmentDistance(rulerPoints[rj - 1], rulerPoints[rj], mapObj);
          accum += segDist;
          var prevScreen = normToScreen(rulerPoints[rj - 1].x, rulerPoints[rj - 1].y);
          var midX = (prevScreen.x + ptScreen.x) / 2;
          var midY = (prevScreen.y + ptScreen.y) / 2;
          var segText = formatDistanceLabel(segDist, mapObj.unit);
          ctx.font = '700 11px monospace';
          var stw = ctx.measureText(segText).width;
          ctx.fillStyle = 'rgba(12, 14, 18, 0.88)';
          ctx.fillRect(midX - stw / 2 - 5, midY - 10, stw + 10, 18);
          ctx.fillStyle = '#f0c674';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(segText, midX, midY - 1);
        }

        ctx.beginPath();
        ctx.arc(ptScreen.x, ptScreen.y, 5.5, 0, Math.PI * 2);
        ctx.fillStyle = rj === 0 ? '#7bc490' : '#d4a853';
        ctx.fill();
        ctx.strokeStyle = '#0c0e12';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.restore();
    }

    /* 6-6. 핀 렌더링 (일반 거점 핀 📍 & 세부 지도 포털 핀 🗺️) */
    var pins = (Core.state.data.pins || []).filter(function (p) {
      return p.mapId === currentMapId;
    });

    for (var k = 0; k < pins.length; k++) {
      var pin = pins[k];
      var pos = normToScreen(pin.x, pin.y);
      var isSelected = pin.id === selectedPinId;
      var isHovered = pin.id === hoveredPinId;
      var isPortal = pin.type === 'portal';

      ctx.save();
      ctx.translate(pos.x, pos.y);

      if (isSelected || isHovered) {
        ctx.beginPath();
        ctx.arc(0, isPortal ? 0 : -12, isPortal ? 20 : 18, 0, Math.PI * 2);
        ctx.fillStyle = isPortal ? 'rgba(111, 163, 235, 0.25)' : 'rgba(212, 168, 83, 0.25)';
        ctx.fill();
      }

      if (isPortal) {
        /* 세부 지도 포털 핀: 이중 마름모/원형 게이트 아이콘 */
        ctx.beginPath();
        ctx.arc(0, 0, 12, 0, Math.PI * 2);
        ctx.fillStyle = '#18263b';
        ctx.fill();
        ctx.lineWidth = isSelected ? 2.8 : 2;
        ctx.strokeStyle = '#6fa3eb';
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(0, -7);
        ctx.lineTo(7, 0);
        ctx.lineTo(0, 7);
        ctx.lineTo(-7, 0);
        ctx.closePath();
        ctx.fillStyle = '#8ec0ff';
        ctx.fill();
      } else {
        /* 일반 거점 핀: 클래식 드롭 마커 */
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(-10, -10, -11, -22, 0, -22);
        ctx.bezierCurveTo(11, -22, 10, -10, 0, 0);
        ctx.closePath();
        ctx.fillStyle = isSelected ? '#d4a853' : '#e06c75';
        ctx.fill();
        ctx.lineWidth = 1.8;
        ctx.strokeStyle = '#0d1016';
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(0, -14, 3.8, 0, Math.PI * 2);
        ctx.fillStyle = '#13161c';
        ctx.fill();
      }

      /* 핀 이름표 */
      ctx.font = (isSelected ? '700 ' : '600 ') + '12px sans-serif';
      var nameStr = (isPortal ? '◈ ' : '') + pin.name;
      var ntw = ctx.measureText(nameStr).width;
      var labelY = isPortal ? 21 : 12;
      ctx.fillStyle = 'rgba(12, 15, 21, 0.85)';
      ctx.fillRect(-ntw / 2 - 6, labelY - 9, ntw + 12, 18);
      ctx.strokeStyle = isPortal ? 'rgba(111, 163, 235, 0.45)' : 'rgba(255, 255, 255, 0.15)';
      ctx.lineWidth = 1;
      ctx.strokeRect(-ntw / 2 - 6, labelY - 9, ntw + 12, 18);
      ctx.fillStyle = isPortal ? '#a8cdff' : '#eceff5';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(nameStr, 0, labelY);

      ctx.restore();
    }

    ctx.restore();
    renderBreadcrumbsAndScale();
  }

  /* ------------------------------------------------------------------------
     7. 히트 테스트 (핀 & 폴리곤 라벨) 및 팝오버 카드
     ------------------------------------------------------------------------ */
  function hitTestPin(screenX, screenY) {
    var pins = (Core.state.data.pins || []).filter(function (p) {
      return p.mapId === currentMapId;
    });
    /* 나중에 그려진 핀부터 역순 판정 (터치 반경 넉넉히 확보) */
    for (var i = pins.length - 1; i >= 0; i--) {
      var p = pins[i];
      var sp = normToScreen(p.x, p.y);
      var centerY = p.type === 'portal' ? sp.y : sp.y - 11;
      var dx = screenX - sp.x;
      var dy = screenY - centerY;
      if (dx * dx + dy * dy <= 22 * 22) {
        return p;
      }
    }
    return null;
  }

  function hitTestZoneLabel(screenX, screenY) {
    if (!showZoneLabels) return null;
    var mapObj = ensureRootMap();
    var zones = (Core.state.data.zones || []).filter(function (z) {
      return z.mapId === currentMapId && mapObj.activeLayers[z.layer] !== false;
    });
    for (var i = zones.length - 1; i >= 0; i--) {
      var z = zones[i];
      if (!z.points || !z.points.length) continue;
      var sx = 0;
      var sy = 0;
      for (var j = 0; j < z.points.length; j++) {
        var p = normToScreen(z.points[j].x, z.points[j].y);
        sx += p.x;
        sy += p.y;
      }
      var cx = sx / z.points.length;
      var cy = sy / z.points.length;
      if (Math.abs(screenX - cx) <= 56 && Math.abs(screenY - cy) <= 14) {
        return z;
      }
    }
    return null;
  }

  function getCharactersAtPin(pin) {
    var d = Core.state.data;
    var idSet = {};
    var result = [];

    (pin.linkedCharacterIds || []).forEach(function (cid) {
      var c = d.characters.find(function (x) { return x.id === cid; });
      if (c && !idSet[c.id]) {
        idSet[c.id] = true;
        result.push(c);
      }
    });

    /* Part 2에서 '현재 위치 추적(trackLocation)' 체크된 캐릭터도 자동 집계 */
    d.characters.forEach(function (c) {
      if (c.trackLocation && c.currentPinId === pin.id && !idSet[c.id]) {
        idSet[c.id] = true;
        result.push(c);
      }
    });

    return result;
  }

  function updatePinPopoverPosition() {
    if (!popoverEl || popoverEl.hidden || !selectedPinId || !workspaceEl) return;
    var pin = Core.state.data.pins.find(function (p) { return p.id === selectedPinId; });
    if (!pin || pin.mapId !== currentMapId) {
      hidePinPopover();
      return;
    }
    var sp = normToScreen(pin.x, pin.y);
    var wsRect = workspaceEl.getBoundingClientRect();
    var popW = popoverEl.offsetWidth || 290;
    var popH = popoverEl.offsetHeight || 200;

    var left = sp.x + 18;
    if (left + popW > wsRect.width - 12) {
      left = sp.x - popW - 18;
    }
    left = Math.max(12, Math.min(left, wsRect.width - popW - 12));

    var top = sp.y - popH / 2;
    top = Math.max(58, Math.min(top, wsRect.height - popH - 68));

    popoverEl.style.left = Math.round(left) + 'px';
    popoverEl.style.top = Math.round(top) + 'px';
  }

  function showPinPopover(pin) {
    if (!popoverEl || !pin) return;
    selectedPinId = pin.id;
    Core.hideTooltip();

    var d = Core.state.data;
    var isPortal = pin.type === 'portal';
    var subMap = isPortal && pin.targetMapId ? d.maps[pin.targetMapId] : null;

    var chars = getCharactersAtPin(pin);
    var events = (pin.linkedEventIds || [])
      .map(function (eid) { return d.timelineEvents.find(function (e) { return e.id === eid; }); })
      .filter(Boolean);
    var linkedPins = (pin.linkedPinIds || [])
      .map(function (pid) { return d.pins.find(function (x) { return x.id === pid; }); })
      .filter(Boolean);

    var tagsHtml = '';
    if (Array.isArray(pin.tags) && pin.tags.length > 0) {
      tagsHtml =
        '<div class="pin-pop-tags">' +
        pin.tags
          .map(function (t) {
            return '<span class="smart-chip" style="font-size:11px;padding:2px 7px;">#' + Core.escapeHtml(t) + '</span>';
          })
          .join('') +
        '</div>';
    }

    var linksHtml = '';
    if (chars.length || events.length || linkedPins.length) {
      var chipParts = [];
      chars.forEach(function (c) {
        chipParts.push(
          '<button type="button" class="pin-link-tag" data-jump-type="character" data-jump-id="' +
            Core.escapeHtml(c.id) +
            '">[인물] ' +
            Core.escapeHtml(c.name) +
            '</button>'
        );
      });
      events.forEach(function (ev) {
        chipParts.push(
          '<button type="button" class="pin-link-tag" data-jump-type="timeline" data-jump-id="' +
            Core.escapeHtml(ev.id) +
            '">[사건] ' +
            Core.escapeHtml(ev.title) +
            '</button>'
        );
      });
      linkedPins.forEach(function (lp) {
        chipParts.push(
          '<button type="button" class="pin-link-tag" data-jump-type="pin" data-jump-id="' +
            Core.escapeHtml(lp.id) +
            '">[지역] ' +
            Core.escapeHtml(lp.name) +
            '</button>'
        );
      });
      linksHtml =
        '<div class="pin-pop-links-group">' +
        '  <span class="pin-pop-links-label">연결된 인물 · 사건 · 지역 (클릭 시 이동)</span>' +
        '  <div class="pin-pop-tags">' + chipParts.join('') + '</div>' +
        '</div>';
    }

    var portalInfoHtml = '';
    if (isPortal && subMap) {
      portalInfoHtml =
        '<div style="font-size:11.5px;color:#8ec0ff;font-family:var(--font-mono);">' +
        '하위 지도 스케일: ' +
        Core.escapeHtml(subMap.widthKm.toLocaleString('ko-KR') + ' × ' + subMap.heightKm.toLocaleString('ko-KR') + ' ' + subMap.unit) +
        '</div>';
    }

    popoverEl.innerHTML =
      '<div class="pin-pop-header">' +
      '  <div>' +
      '    <span class="pin-pop-type ' + (isPortal ? 'is-portal' : 'is-landmark') + '">' +
      (isPortal ? '세부 지도 포털 핀' : '일반 거점 핀') +
      '    </span>' +
      '    <h4 class="pin-pop-title">' + Core.escapeHtml(pin.name) + '</h4>' +
      (pin.climate ? '<div class="pin-pop-climate">' + Core.escapeHtml(pin.climate) + '</div>' : '') +
      '  </div>' +
      '  <button type="button" class="icon-btn" data-pop-close aria-label="닫기">' + Core.icons.close + '</button>' +
      '</div>' +
      portalInfoHtml +
      tagsHtml +
      (pin.body ? '<div class="pin-pop-desc">' + Core.renderMentionsHtml(pin.body, 'pin', pin.id) + '</div>' : '') +
      linksHtml +
      '<div class="pin-pop-actions">' +
      '  <button type="button" class="btn btn-ghost btn-sm" data-pop-move>위치 이동</button>' +
      '  <button type="button" class="btn btn-sm" data-pop-edit>상세 편집</button>' +
      (isPortal && subMap
        ? '<button type="button" class="btn btn-primary btn-sm" data-pop-enter>하위 지도 진입 &rarr;</button>'
        : '') +
      '</div>';

    popoverEl.hidden = false;
    updatePinPopoverPosition();
    drawCanvas();

    popoverEl.querySelector('[data-pop-close]').addEventListener('click', hidePinPopover);
    popoverEl.querySelector('[data-pop-edit]').addEventListener('click', function () {
      openPinModal({ mode: 'edit', pinId: pin.id });
    });
    popoverEl.querySelector('[data-pop-move]').addEventListener('click', function () {
      movingPinId = pin.id;
      hidePinPopover();
      setToolMode('move_pin');
    });

    var enterBtn = popoverEl.querySelector('[data-pop-enter]');
    if (enterBtn && subMap) {
      enterBtn.addEventListener('click', function () {
        enterMap(subMap.id);
      });
    }

    var jumpBtns = popoverEl.querySelectorAll('[data-jump-type]');
    for (var i = 0; i < jumpBtns.length; i++) {
      jumpBtns[i].addEventListener('click', function (ev) {
        var jType = ev.currentTarget.getAttribute('data-jump-type');
        var jId = ev.currentTarget.getAttribute('data-jump-id');
        Core.openEntityDetail(jType, jId);
      });
    }
  }

  function hidePinPopover() {
    selectedPinId = null;
    if (popoverEl) popoverEl.hidden = true;
    drawCanvas();
  }

  /* ------------------------------------------------------------------------
     8. 모달: 일반 거점 핀 & 세부 지도 포털 핀 생성/편집
     ------------------------------------------------------------------------ */
  function openPinModal(opts) {
    var isEdit = opts.mode === 'edit';
    var existing = isEdit
      ? Core.state.data.pins.find(function (p) { return p.id === opts.pinId; })
      : null;
    if (isEdit && !existing) return;

    var pinType = isEdit ? existing.type : (opts.pinType || 'landmark');
    var isPortal = pinType === 'portal';
    var subMap = isPortal && existing && existing.targetMapId
      ? Core.state.data.maps[existing.targetMapId]
      : null;

    var pendingPortalImageDataUrl = null;

    var portalExtraHtml = isPortal
      ? '<div class="sync-card" style="background:rgba(111,163,235,0.06);border-color:rgba(111,163,235,0.3);">' +
        '  <h4>하위 세부 지도(Sub-map) 설정</h4>' +
        '  <div class="form-row">' +
        '    <div class="form-group">' +
        '      <label class="form-label" for="pin-sub-w">하위 지도 가로 스케일</label>' +
        '      <input type="number" step="any" min="0.1" id="pin-sub-w" class="form-input" value="' +
        (subMap ? subMap.widthKm : 5) +
        '" required />' +
        '    </div>' +
        '    <div class="form-group">' +
        '      <label class="form-label" for="pin-sub-h">하위 지도 세로 스케일</label>' +
        '      <input type="number" step="any" min="0.1" id="pin-sub-h" class="form-input" value="' +
        (subMap ? subMap.heightKm : 4) +
        '" required />' +
        '    </div>' +
        '  </div>' +
        '  <div class="form-row">' +
        '    <div class="form-group">' +
        '      <label class="form-label" for="pin-sub-unit">거리 단위</label>' +
        '      <select id="pin-sub-unit" class="form-select">' +
        '        <option value="km"' + (!subMap || subMap.unit === 'km' ? ' selected' : '') + '>km (킬로미터)</option>' +
        '        <option value="m"' + (subMap && subMap.unit === 'm' ? ' selected' : '') + '>m (미터 · 마을/던전/실내)</option>' +
        '      </select>' +
        '    </div>' +
        '    <div class="form-group">' +
        '      <label class="form-label">하위 지도 전용 이미지 (선택)</label>' +
        '      <input type="file" id="pin-sub-img" accept="image/*" class="form-input" style="padding:6px;" />' +
        '    </div>' +
        '  </div>' +
        '</div>'
      : '';

    Core.openModal({
      title: isEdit
        ? (isPortal ? '세부 지도 포털 핀 편집' : '일반 거점 핀 편집')
        : (isPortal ? '새 세부 지도 포털 핀 배치' : '새 일반 거점 핀 배치'),
      subtitle: '비율 좌표 (' +
        ((isEdit ? existing.x : opts.x) * 100).toFixed(1) + '%, ' +
        ((isEdit ? existing.y : opts.y) * 100).toFixed(1) + '%) · 해상도 변경 시에도 위치 유지',
      size: 'lg',
      bodyHtml:
        '<form id="form-map-pin" class="form-stack">' +
        '  <div class="form-group">' +
        '    <label class="form-label" for="pin-name-input">지역 / 포털 이름</label>' +
        '    <input type="text" id="pin-name-input" class="form-input" value="' +
        Core.escapeHtml(existing ? existing.name : '') +
        '" placeholder="예: 남부 삼각주, 해저 인어 마을, 철벽 요새..." required />' +
        '  </div>' +
        portalExtraHtml +
        '  <div class="form-row">' +
        '    <div class="form-group">' +
        '      <label class="form-label">기후 / 지형 (최대 4개 표시·스크롤 / 검색)</label>' +
        '      <div id="picker-pin-climate"></div>' +
        '    </div>' +
        '    <div class="form-group">' +
        '      <label class="form-label">지역 태그 (복수 선택)</label>' +
        '      <div id="picker-pin-tags"></div>' +
        '    </div>' +
        '  </div>' +
        '  <div class="form-group">' +
        '    <label class="form-label" for="pin-body-input">지역 설정 설명</label>' +
        '    <textarea id="pin-body-input" class="form-textarea" placeholder="지형 특징, 생태, 풍습, 주요 거점 메모...">' +
        Core.escapeHtml(existing ? existing.body : '') +
        '</textarea>' +
        '  </div>' +
        '  <div class="form-row">' +
        '    <div class="form-group">' +
        '      <label class="form-label">속한 주요 인물 연결</label>' +
        '      <div id="picker-pin-chars"></div>' +
        '    </div>' +
        '    <div class="form-group">' +
        '      <label class="form-label">연관 사건 · 연표 연결</label>' +
        '      <div id="picker-pin-events"></div>' +
        '    </div>' +
        '  </div>' +
        '  <div class="form-group">' +
        '    <label class="form-label">연결 지역(거점) 태그</label>' +
        '    <div id="picker-pin-links"></div>' +
        '  </div>' +
        (isEdit ? '<div id="pin-modal-backlinks-slot"></div>' : '') +
        '</form>',
      footerHtml:
        (isEdit
          ? '<button type="button" class="btn btn-danger" id="btn-delete-pin" style="margin-right:auto;">핀 삭제</button>'
          : '') +
        '<button type="button" class="btn btn-ghost" data-modal-cancel>취소</button>' +
        '<button type="submit" form="form-map-pin" class="btn btn-primary">' +
        (isEdit ? '변경사항 저장' : '핀 생성') +
        '</button>',
      onMount: function (dialog) {
        var d = Core.state.data;
        if (isEdit && existing) {
          var blSlot = dialog.querySelector('#pin-modal-backlinks-slot');
          var bls = Core.collectBacklinks('pin', existing.id, existing.name);
          if (blSlot) {
            blSlot.innerHTML =
              '<div class="sheet-box">' +
              '  <div class="sheet-box-title"><span>역링크 목록 (@' + Core.escapeHtml(existing.name) + ' 언급 · 위치 지정 문서)</span><span>' + bls.length + '건</span></div>' +
              (bls.length
                ? '<div class="pin-pop-tags">' +
                  bls.map(function (b) {
                    var seekAttr = typeof b.seekSec === 'number' ? ' data-wc-mention-seek="' + b.seekSec + '"' : '';
                    return (
                      '<button type="button" class="pin-link-tag" data-wc-mention-type="' +
                      Core.escapeHtml(b.type) +
                      '" data-wc-mention-id="' +
                      Core.escapeHtml(b.id) +
                      '"' +
                      seekAttr +
                      '>[' +
                      Core.escapeHtml(b.badge) +
                      '] ' +
                      Core.escapeHtml(b.title) +
                      '</button>'
                    );
                  }).join('') +
                  '</div>'
                : '<div class="form-hint">다른 문서에서 @' + Core.escapeHtml(existing.name) + ' 멘션이나 캐릭터 위치 추적을 설정하면 자동 집계됩니다.</div>') +
              '</div>';
          }
        }
        var climatePicker = Core.mountSmartPicker(dialog.querySelector('#picker-pin-climate'), {
          multiple: false,
          entityLabel: '기후/지형',
          selected: existing && existing.climate ? [existing.climate] : [],
          placeholder: '기후 검색 또는 새 기후 입력...',
          getItems: function () {
            return Core.collectUniqueValues(d.pins, 'climate', [
              '비그늘 사막',
              '아한대 이탄지',
              '온대 해안 평야',
              '대열곡 단층대',
              '열대 삼각주',
              '심해 해구'
            ]).map(function (v) { return { id: v, label: v }; });
          }
        });

        var tagPicker = Core.mountSmartPicker(dialog.querySelector('#picker-pin-tags'), {
          multiple: true,
          entityLabel: '태그',
          selected: existing && Array.isArray(existing.tags) ? existing.tags : [],
          placeholder: '태그 검색 또는 새 태그 입력...',
          getItems: function () {
            return Core.collectUniqueValues(d.pins, 'tags', ['수도', '항구', '유적', '요새', '마탑', '교역로']).map(function (v) {
              return { id: v, label: v };
            });
          }
        });

        var charPicker = Core.mountSmartPicker(dialog.querySelector('#picker-pin-chars'), {
          multiple: true,
          entityLabel: '인물',
          selected: existing && Array.isArray(existing.linkedCharacterIds) ? existing.linkedCharacterIds : [],
          placeholder: '인물 검색 또는 새 인물명 입력...',
          getItems: function () {
            return d.characters.map(function (c) {
              return { id: c.id, label: c.name, sublabel: c.rank || '인물' };
            });
          },
          onCreate: function (newName) {
            var nc = {
              id: Core.uid('chr'),
              name: newName,
              factionIds: [],
              rank: '',
              oneLineSummary: '',
              age: '',
              race: '',
              lineage: '',
              magicSystem: '',
              biography: '',
              trackLocation: false,
              currentMapId: null,
              currentPinId: null,
              nodeX: 0.3 + Math.random() * 0.4,
              nodeY: 0.3 + Math.random() * 0.4
            };
            d.characters.push(nc);
            Core.save();
            return { id: nc.id, label: nc.name, sublabel: '신규 인물' };
          }
        });

        var eventPicker = Core.mountSmartPicker(dialog.querySelector('#picker-pin-events'), {
          multiple: true,
          entityLabel: '사건/연표',
          selected: existing && Array.isArray(existing.linkedEventIds) ? existing.linkedEventIds : [],
          placeholder: '사건 검색 또는 새 사건명 입력...',
          getItems: function () {
            return d.timelineEvents.map(function (ev) {
              return { id: ev.id, label: ev.title, sublabel: ev.eraLabel || '사건' };
            });
          },
          onCreate: function (newTitle) {
            var nev = {
              id: Core.uid('tml'),
              category: 'macro',
              eraLabel: '',
              sortOrder: d.timelineEvents.length + 1,
              title: newTitle,
              body: '',
              createdAt: new Date().toISOString()
            };
            d.timelineEvents.push(nev);
            Core.save();
            return { id: nev.id, label: nev.title, sublabel: '신규 사건' };
          }
        });

        var linkPinPicker = Core.mountSmartPicker(dialog.querySelector('#picker-pin-links'), {
          multiple: true,
          entityLabel: '연결 지역',
          selected: existing && Array.isArray(existing.linkedPinIds) ? existing.linkedPinIds : [],
          placeholder: '다른 거점 검색 또는 새 거점명 입력...',
          getItems: function () {
            return d.pins
              .filter(function (p) { return !existing || p.id !== existing.id; })
              .map(function (p) {
                var mName = d.maps[p.mapId] ? d.maps[p.mapId].name : '지도';
                return { id: p.id, label: p.name, sublabel: mName };
              });
          },
          onCreate: function (newPinName) {
            var np = {
              id: Core.uid('pin'),
              mapId: currentMapId,
              type: 'landmark',
              targetMapId: null,
              x: clamp01((isEdit ? existing.x : opts.x) + 0.06),
              y: clamp01((isEdit ? existing.y : opts.y) + 0.04),
              name: newPinName,
              climate: '',
              tags: [],
              linkedCharacterIds: [],
              linkedEventIds: [],
              linkedPinIds: [],
              body: '',
              createdAt: new Date().toISOString()
            };
            d.pins.push(np);
            Core.save();
            return { id: np.id, label: np.name, sublabel: '신규 거점' };
          }
        });

        var subImgInput = dialog.querySelector('#pin-sub-img');
        if (subImgInput) {
          subImgInput.addEventListener('change', function (e) {
            var f = e.target.files && e.target.files[0];
            if (!f) return;
            var rdr = new FileReader();
            rdr.onload = function (ev) {
              pendingPortalImageDataUrl = String(ev.target.result || '');
            };
            rdr.readAsDataURL(f);
          });
        }

        var delBtn = dialog.querySelector('#btn-delete-pin');
        if (delBtn && existing) {
          delBtn.addEventListener('click', function () {
            var msg = existing.type === 'portal'
              ? '"' + existing.name + '" 포털 핀과 연결된 하위 지도를 삭제하시겠습니까?'
              : '"' + existing.name + '" 거점 핀을 삭제하시겠습니까?';
            if (!global.confirm(msg)) return;

            if (existing.type === 'portal' && existing.targetMapId) {
              deleteSubMapTree(existing.targetMapId);
            }
            d.pins = d.pins.filter(function (p) { return p.id !== existing.id; });
            Core.saveNow();
            hidePinPopover();
            Core.closeModal();
            drawCanvas();
            Core.toast('핀이 삭제되었습니다.');
          });
        }

        dialog.querySelector('[data-modal-cancel]').addEventListener('click', Core.closeModal);

        var nameInput = dialog.querySelector('#pin-name-input');
        if (nameInput) nameInput.focus();

        dialog.querySelector('#form-map-pin').addEventListener('submit', function (ev) {
          ev.preventDefault();
          var pinName = (nameInput.value || '').trim();
          if (!pinName) return;
          var bodyText = (dialog.querySelector('#pin-body-input').value || '').trim();

          var finalizeSave = function (portalMapId) {
            if (isEdit) {
              existing.name = pinName;
              existing.climate = climatePicker.getSelected();
              existing.tags = tagPicker.getSelected();
              existing.body = bodyText;
              existing.linkedCharacterIds = charPicker.getSelected();
              existing.linkedEventIds = eventPicker.getSelected();
              existing.linkedPinIds = linkPinPicker.getSelected();
              if (isPortal && subMap) {
                subMap.name = pinName;
              }
            } else {
              var createdPin = {
                id: Core.uid('pin'),
                mapId: currentMapId,
                type: pinType,
                targetMapId: portalMapId || null,
                x: Number(clamp01(opts.x).toFixed(5)),
                y: Number(clamp01(opts.y).toFixed(5)),
                name: pinName,
                climate: climatePicker.getSelected(),
                tags: tagPicker.getSelected(),
                linkedCharacterIds: charPicker.getSelected(),
                linkedEventIds: eventPicker.getSelected(),
                linkedPinIds: linkPinPicker.getSelected(),
                body: bodyText,
                createdAt: new Date().toISOString()
              };
              d.pins.push(createdPin);
              if (portalMapId && d.maps[portalMapId]) {
                d.maps[portalMapId].parentPinId = createdPin.id;
              }
              existing = createdPin;
            }

            Core.saveNow();
            Core.closeModal();
            setToolMode('pan');
            showPinPopover(existing);
            Core.toast('"' + pinName + '" 저장 완료', 'success');
          };

          if (isPortal) {
            var wVal = Math.max(0.1, parseFloat(dialog.querySelector('#pin-sub-w').value) || 5);
            var hVal = Math.max(0.1, parseFloat(dialog.querySelector('#pin-sub-h').value) || 4);
            var uVal = dialog.querySelector('#pin-sub-unit').value || 'km';

            var targetMapObj = subMap;
            if (!targetMapObj) {
              var newMapId = Core.uid('map');
              targetMapObj = {
                id: newMapId,
                parentMapId: currentMapId,
                parentPinId: null,
                name: pinName,
                imageId: null,
                widthKm: wVal,
                heightKm: hVal,
                unit: uVal,
                gridVisible: false,
                gridCols: 10,
                gridRows: 8,
                activeLayers: { tectonic: true, climate: true, territory: true, route: true },
                travelModes: [
                  { id: 'walk', name: '도보', kmPerDay: 30 },
                  { id: 'horse', name: '기마', kmPerDay: 65 },
                  { id: 'ship', name: '선박/수영', kmPerDay: 120 }
                ]
              };
              d.maps[newMapId] = targetMapObj;
            } else {
              targetMapObj.name = pinName;
              targetMapObj.widthKm = wVal;
              targetMapObj.heightKm = hVal;
              targetMapObj.unit = uVal;
            }

            if (pendingPortalImageDataUrl) {
              var assetId = targetMapObj.imageId || Core.uid('img');
              targetMapObj.imageId = assetId;
              Core.assets.put(assetId, pendingPortalImageDataUrl).then(function () {
                finalizeSave(targetMapObj.id);
              });
            } else {
              finalizeSave(targetMapObj.id);
            }
          } else {
            finalizeSave(null);
          }
        });
      }
    });
  }

  function deleteSubMapTree(mapId) {
    var d = Core.state.data;
    var childPortalPins = d.pins.filter(function (p) {
      return p.mapId === mapId && p.type === 'portal' && p.targetMapId;
    });
    childPortalPins.forEach(function (cp) {
      deleteSubMapTree(cp.targetMapId);
    });
    var mapObj = d.maps[mapId];
    if (mapObj && mapObj.imageId) {
      Core.assets.remove(mapObj.imageId);
    }
    delete d.maps[mapId];
    d.pins = d.pins.filter(function (p) { return p.mapId !== mapId; });
    d.zones = d.zones.filter(function (z) { return z.mapId !== mapId; });
  }

  /* ------------------------------------------------------------------------
     9. 모달: 폴리곤 영역(Zone) 및 루트 생성/편집 & 지도 이미지·스케일 설정
     ------------------------------------------------------------------------ */
  function openNewZoneModalFromDraft(shapeType) {
    var pointsCopy = draftPoints.map(function (pt) {
      return { x: Number(clamp01(pt.x).toFixed(5)), y: Number(clamp01(pt.y).toFixed(5)) };
    });
    openZoneModal(null, pointsCopy, shapeType);
  }

  function openZoneModal(zoneId, newPoints, newShapeType) {
    var d = Core.state.data;
    var existing = zoneId ? d.zones.find(function (z) { return z.id === zoneId; }) : null;
    if (zoneId && !existing) return;

    var defaultLayer = existing
      ? existing.layer
      : (newShapeType === 'polyline' ? 'route' : 'climate');
    var selectedColor = existing
      ? existing.color
      : (LAYER_DEFS.find(function (l) { return l.key === defaultLayer; }) || LAYER_DEFS[0]).defaultColor;

    var layerOpts = LAYER_DEFS.map(function (ld) {
      return (
        '<option value="' + ld.key + '"' + (ld.key === defaultLayer ? ' selected' : '') + '>' +
        Core.escapeHtml(ld.label) +
        '</option>'
      );
    }).join('');

    Core.openModal({
      title: existing ? '폴리곤 영역 · 루트 편집' : '새 폴리곤 영역 · 루트 등록',
      subtitle: '우측 상단 4대 레이어 토글과 연동되어 개별 On/Off 됩니다.',
      bodyHtml:
        '<form id="form-map-zone" class="form-stack">' +
        '  <div class="form-group">' +
        '    <label class="form-label" for="zone-name-input">영역 / 루트 이름</label>' +
        '    <input type="text" id="zone-name-input" class="form-input" value="' +
        Core.escapeHtml(existing ? existing.name : '') +
        '" placeholder="예: 북부 비그늘 사막, 클레반트 변경백령, 중앙 단층선..." required />' +
        '  </div>' +
        '  <div class="form-row">' +
        '    <div class="form-group">' +
        '      <label class="form-label" for="zone-layer-select">귀속 레이어</label>' +
        '      <select id="zone-layer-select" class="form-select">' + layerOpts + '</select>' +
        '    </div>' +
        '    <div class="form-group">' +
        '      <label class="form-label" for="zone-opacity-input">면 투명도 (0.10 ~ 0.65)</label>' +
        '      <input type="range" id="zone-opacity-input" min="0.1" max="0.65" step="0.05" value="' +
        (existing && typeof existing.opacity === 'number' ? existing.opacity : 0.25) +
        '" />' +
        '    </div>' +
        '  </div>' +
        '  <div class="form-group">' +
        '    <label class="form-label">영역 색상 선택 (색상 휠 · 최근 5색 · 스포이드)</label>' +
        '    <div id="zone-color-row"></div>' +
        '  </div>' +
        '  <div class="form-group">' +
        '    <label class="form-label" for="zone-desc-input">설명 메모</label>' +
        '    <textarea id="zone-desc-input" class="form-textarea" placeholder="지질·기후·세력 배경 메모...">' +
        Core.escapeHtml(existing ? existing.description || '' : '') +
        '</textarea>' +
        '  </div>' +
        '</form>',
      footerHtml:
        (existing
          ? '<button type="button" class="btn btn-danger" id="btn-delete-zone" style="margin-right:auto;">영역 삭제</button>'
          : '') +
        '<button type="button" class="btn btn-ghost" data-modal-cancel>취소</button>' +
        '<button type="submit" form="form-map-zone" class="btn btn-primary">저장</button>',
      onMount: function (dialog) {
        var colorRow = dialog.querySelector('#zone-color-row');
        var layerSel = dialog.querySelector('#zone-layer-select');

        var colorPicker = Core.mountColorPicker(colorRow, {
          value: selectedColor,
          onChange: function (hex) {
            selectedColor = hex;
          }
        });

        if (!existing) {
          layerSel.addEventListener('change', function () {
            var def = LAYER_DEFS.find(function (l) { return l.key === layerSel.value; });
            if (def) {
              selectedColor = def.defaultColor;
              colorPicker.setValue(selectedColor);
            }
          });
        }

        var delBtn = dialog.querySelector('#btn-delete-zone');
        if (delBtn && existing) {
          delBtn.addEventListener('click', function () {
            if (!global.confirm('"' + existing.name + '" 영역을 삭제하시겠습니까?')) return;
            d.zones = d.zones.filter(function (z) { return z.id !== existing.id; });
            Core.saveNow();
            Core.closeModal();
            renderLayerPanel();
            drawCanvas();
            Core.toast('영역이 삭제되었습니다.');
          });
        }

        dialog.querySelector('[data-modal-cancel]').addEventListener('click', Core.closeModal);
        dialog.querySelector('#zone-name-input').focus();

        dialog.querySelector('#form-map-zone').addEventListener('submit', function (ev) {
          ev.preventDefault();
          var nameVal = (dialog.querySelector('#zone-name-input').value || '').trim();
          if (!nameVal) return;
          var layerVal = layerSel.value;
          var opVal = parseFloat(dialog.querySelector('#zone-opacity-input').value) || 0.25;
          var descVal = (dialog.querySelector('#zone-desc-input').value || '').trim();

          if (existing) {
            existing.name = nameVal;
            existing.layer = layerVal;
            existing.color = selectedColor;
            existing.opacity = opVal;
            existing.description = descVal;
          } else {
            d.zones.push({
              id: Core.uid('zon'),
              mapId: currentMapId,
              layer: layerVal,
              shapeType: newShapeType || 'polygon',
              points: newPoints,
              name: nameVal,
              color: selectedColor,
              opacity: opVal,
              description: descVal
            });
            draftPoints = [];
          }

          Core.state.data.maps[currentMapId].activeLayers[layerVal] = true;
          Core.saveNow();
          Core.closeModal();
          setToolMode('pan');
          renderLayerPanel();
          drawCanvas();
          Core.toast('"' + nameVal + '" 영역이 저장되었습니다.', 'success');
        });
      }
    });
  }

  function openMapSettingsModal() {
    var mapObj = ensureRootMap();
    var pendingDataUrl = null;
    var clearImageRequested = false;

    Core.openModal({
      title: '현재 지도 이미지 · 스케일 설정',
      subtitle: '고해상도 지도 이미지로 교체해도 핀과 다각형의 정규화 비율 좌표(0.0~1.0)는 그대로 보존됩니다.',
      bodyHtml:
        '<form id="form-map-settings" class="form-stack">' +
        '  <div class="form-group">' +
        '    <label class="form-label" for="ms-name">지도 명칭</label>' +
        '    <input type="text" id="ms-name" class="form-input" value="' + Core.escapeHtml(mapObj.name) + '" required />' +
        '  </div>' +
        '  <div class="form-row">' +
        '    <div class="form-group">' +
        '      <label class="form-label" for="ms-width">가로 실제 스케일</label>' +
        '      <input type="number" step="any" min="0.1" id="ms-width" class="form-input" value="' + mapObj.widthKm + '" required />' +
        '    </div>' +
        '    <div class="form-group">' +
        '      <label class="form-label" for="ms-height">세로 실제 스케일</label>' +
        '      <input type="number" step="any" min="0.1" id="ms-height" class="form-input" value="' + mapObj.heightKm + '" required />' +
        '    </div>' +
        '  </div>' +
        '  <div class="form-row">' +
        '    <div class="form-group">' +
        '      <label class="form-label" for="ms-unit">단위</label>' +
        '      <select id="ms-unit" class="form-select">' +
        '        <option value="km"' + (mapObj.unit === 'km' ? ' selected' : '') + '>km (대륙·지역 스케일)</option>' +
        '        <option value="m"' + (mapObj.unit === 'm' ? ' selected' : '') + '>m (마을·해저·건물 로컬 스케일)</option>' +
        '      </select>' +
        '    </div>' +
        '    <div class="form-group">' +
        '      <label class="form-label" for="ms-grid-cols">격자 가로×세로 분할 수</label>' +
        '      <div style="display:flex;gap:6px;">' +
        '        <input type="number" min="2" max="100" id="ms-grid-cols" class="form-input" value="' + (mapObj.gridCols || 20) + '" />' +
        '        <input type="number" min="2" max="100" id="ms-grid-rows" class="form-input" value="' + (mapObj.gridRows || 15) + '" />' +
        '      </div>' +
        '    </div>' +
        '  </div>' +
        '  <div class="form-group">' +
        '    <label class="form-label">배경 지도 이미지 등록 / 고해상도 교체</label>' +
        '    <input type="file" id="ms-image-file" accept="image/*" class="form-input" style="padding:6px;" />' +
        (mapObj.imageId
          ? '<div><button type="button" class="btn btn-danger btn-sm" id="btn-ms-remove-img" style="margin-top:6px;">현재 등록된 이미지 제거 (기본 해도로 전환)</button></div>'
          : '<span class="form-hint">PNG, JPG, WEBP 등 로컬 이미지를 선택하면 브라우저 대용량 저장소(IndexedDB)에 안전하게 보관됩니다.</span>') +
        '  </div>' +
        '  <div class="sheet-box" style="border-color:rgba(111,163,235,0.42);background:rgba(111,163,235,0.06);">' +
        '    <div class="sheet-box-title"><span>MapBuilder Suite 통합 번들 (.wsmap.json) 연동</span></div>' +
        '    <div class="form-hint">대륙 지도와 하위 포털 타운 지도들, 거점·포털 핀, 4대 레이어 벡터를 기존 인물·사건 연결을 유지한 채 스마트 병합(Upsert)합니다.</div>' +
        '    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px;">' +
        '      <button type="button" class="btn btn-primary btn-sm" id="btn-ms-import-wsmap">.wsmap.json 번들 가져오기</button>' +
        '      <button type="button" class="btn btn-sm" id="btn-ms-export-wsmap">현재 지도 번들 내보내기</button>' +
        '      <button type="button" class="btn btn-ghost btn-sm hide-on-phone" id="btn-ms-open-mb">MapBuilder 열기</button>' +
        '    </div>' +
        '    <div id="ms-server-exports-slot"></div>' +
        '  </div>' +
        '</form>',
      footerHtml:
        '<button type="button" class="btn btn-ghost" data-modal-cancel>취소</button>' +
        '<button type="submit" form="form-map-settings" class="btn btn-primary">설정 적용</button>',
      onMount: function (dialog) {
        var fileIn = dialog.querySelector('#ms-image-file');
        fileIn.addEventListener('change', function (e) {
          var f = e.target.files && e.target.files[0];
          if (!f) return;
          var reader = new FileReader();
          reader.onload = function (ev) {
            pendingDataUrl = String(ev.target.result || '');
            clearImageRequested = false;
          };
          reader.readAsDataURL(f);
        });

        var remBtn = dialog.querySelector('#btn-ms-remove-img');
        if (remBtn) {
          remBtn.addEventListener('click', function () {
            clearImageRequested = true;
            pendingDataUrl = null;
            remBtn.textContent = '이미지 제거 예약됨 (저장 시 반영)';
            remBtn.disabled = true;
          });
        }

        var impWsBtn = dialog.querySelector('#btn-ms-import-wsmap');
        if (impWsBtn) {
          impWsBtn.addEventListener('click', function () {
            Core.promptImportMapBundleFile();
          });
        }
        var expWsBtn = dialog.querySelector('#btn-ms-export-wsmap');
        if (expWsBtn) {
          expWsBtn.addEventListener('click', function () {
            Core.exportMapBundle();
          });
        }
        var openMbBtn = dialog.querySelector('#btn-ms-open-mb');
        if (openMbBtn) {
          openMbBtn.addEventListener('click', function () {
            Core.openMapBuilderWindow();
          });
        }
        if (typeof Core.mountServerExportsWidget === 'function') {
          Core.mountServerExportsWidget(dialog.querySelector('#ms-server-exports-slot'));
        }

        dialog.querySelector('[data-modal-cancel]').addEventListener('click', Core.closeModal);
        dialog.querySelector('#form-map-settings').addEventListener('submit', function (ev) {
          ev.preventDefault();
          mapObj.name = (dialog.querySelector('#ms-name').value || '').trim() || mapObj.name;
          mapObj.widthKm = Math.max(0.1, parseFloat(dialog.querySelector('#ms-width').value) || 20000);
          mapObj.heightKm = Math.max(0.1, parseFloat(dialog.querySelector('#ms-height').value) || 15000);
          mapObj.unit = dialog.querySelector('#ms-unit').value || 'km';
          mapObj.gridCols = Math.max(2, Math.min(100, parseInt(dialog.querySelector('#ms-grid-cols').value, 10) || 20));
          mapObj.gridRows = Math.max(2, Math.min(100, parseInt(dialog.querySelector('#ms-grid-rows').value, 10) || 15));

          if (mapObj.parentPinId) {
            var parentPin = Core.state.data.pins.find(function (p) { return p.id === mapObj.parentPinId; });
            if (parentPin) parentPin.name = mapObj.name;
          }

          var done = function () {
            cam.needsFit = true;
            Core.saveNow();
            Core.closeModal();
            syncActiveMapImage();
            renderHUD();
            drawCanvas();
            Core.toast('지도 설정이 업데이트되었습니다.', 'success');
          };

          if (pendingDataUrl) {
            var imgId = mapObj.imageId || Core.uid('img');
            mapObj.imageId = imgId;
            activeImageRefId = null;
            Core.assets.put(imgId, pendingDataUrl).then(done);
          } else if (clearImageRequested && mapObj.imageId) {
            var oldId = mapObj.imageId;
            mapObj.imageId = null;
            activeImageRefId = null;
            activeImageObj = null;
            Core.assets.remove(oldId).then(done);
          } else {
            done();
          }
        });
      }
    });
  }

  /* ------------------------------------------------------------------------
     10. 캔버스 포인터(마우스·터치·핀치 줌·1탭/더블탭) 인터랙션 바인딩
     ------------------------------------------------------------------------ */
  function getCanvasLocalCoords(ev) {
    var rect = canvasEl.getBoundingClientRect();
    return {
      x: ev.clientX - rect.left,
      y: ev.clientY - rect.top
    };
  }

  function handleCanvasTap(localX, localY, ev) {
    var norm = screenToNorm(localX, localY);

    /* 1. 핀 위치 이동 모드 */
    if (toolMode === 'move_pin' && movingPinId) {
      var targetPin = Core.state.data.pins.find(function (p) { return p.id === movingPinId; });
      if (targetPin) {
        targetPin.x = Number(clamp01(norm.x).toFixed(5));
        targetPin.y = Number(clamp01(norm.y).toFixed(5));
        Core.saveNow();
        Core.toast('"' + targetPin.name + '" 위치를 이동했습니다.', 'success');
      }
      movingPinId = null;
      setToolMode('pan');
      return;
    }

    /* 2. 핀 신규 배치 모드 */
    if (toolMode === 'add_landmark' || toolMode === 'add_portal') {
      if (norm.x < 0 || norm.x > 1 || norm.y < 0 || norm.y > 1) {
        Core.toast('지도 테두리 안쪽 영역을 클릭해 주세요.', 'error');
        return;
      }
      openPinModal({
        mode: 'create',
        pinType: toolMode === 'add_portal' ? 'portal' : 'landmark',
        x: norm.x,
        y: norm.y
      });
      return;
    }

    /* 3. 측정 자(Ruler) 모드 */
    if (toolMode === 'ruler') {
      rulerPoints.push({ x: clamp01(norm.x), y: clamp01(norm.y) });
      renderActiveBanner();
      drawCanvas();
      return;
    }

    /* 4. 폴리곤/루트 그리기 모드 */
    if (toolMode === 'draw_zone') {
      var clampedPt = { x: clamp01(norm.x), y: clamp01(norm.y) };
      if (draftPoints.length >= 3) {
        var firstScreen = normToScreen(draftPoints[0].x, draftPoints[0].y);
        var distToFirst = Math.hypot(localX - firstScreen.x, localY - firstScreen.y);
        var nowTap = Date.now();
        if (distToFirst <= 16 || nowTap - lastCanvasTapTime < 320) {
          lastCanvasTapTime = 0;
          openNewZoneModalFromDraft('polygon');
          return;
        }
      }
      lastCanvasTapTime = Date.now();
      draftPoints.push(clampedPt);
      renderActiveBanner();
      drawCanvas();
      return;
    }

    /* 5. 기본 탐색 모드: 핀 클릭/탭 또는 더블탭 처리 */
    var hitPin = hitTestPin(localX, localY);
    var now = Date.now();
    if (hitPin) {
      if (lastPinTap.pinId === hitPin.id && now - lastPinTap.time < 360) {
        /* 더블클릭 / 모바일 더블탭 */
        lastPinTap = { pinId: null, time: 0 };
        if (hitPin.type === 'portal' && hitPin.targetMapId) {
          enterMap(hitPin.targetMapId);
        } else {
          openPinModal({ mode: 'edit', pinId: hitPin.id });
        }
      } else {
        /* 1회 클릭 / 모바일 1회 탭 -> 요약 및 연결 태그 팝오버 표시 */
        lastPinTap = { pinId: hitPin.id, time: now };
        showPinPopover(hitPin);
      }
      return;
    }

    /* 영역 라벨 더블탭/클릭 시 영역 편집 오픈 */
    var hitZone = hitTestZoneLabel(localX, localY);
    if (hitZone && now - lastCanvasTapTime < 360) {
      lastCanvasTapTime = 0;
      openZoneModal(hitZone.id);
      return;
    }
    lastCanvasTapTime = now;

    /* 빈 곳 탭 시 열린 팝오버/툴팁 닫기 */
    if (selectedPinId) {
      hidePinPopover();
    }
    Core.hideTooltip();
  }

  function bindCanvasInteractions() {
    canvasEl.addEventListener('pointerdown', function (ev) {
      if (ev.button !== undefined && ev.button !== 0) return;
      try {
        canvasEl.setPointerCapture(ev.pointerId);
      } catch (_e) {}
      activePointers[ev.pointerId] = { x: ev.clientX, y: ev.clientY };

      var pKeys = Object.keys(activePointers);
      if (pKeys.length === 1) {
        isDraggingMap = true;
        pointerMovedDist = 0;
        dragStartClient = { x: ev.clientX, y: ev.clientY };
        camStart = { x: cam.x, y: cam.y };
        lastPinchDist = null;
        lastPinchMid = null;
      } else if (pKeys.length === 2) {
        var p1 = activePointers[pKeys[0]];
        var p2 = activePointers[pKeys[1]];
        lastPinchDist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        lastPinchMid = { x: (p1.x + p2.x) * 0.5, y: (p1.y + p2.y) * 0.5 };
      }
    });

    canvasEl.addEventListener('pointermove', function (ev) {
      var local = getCanvasLocalCoords(ev);
      if (toolMode === 'draw_zone') {
        cursorNormPos = screenToNorm(local.x, local.y);
        if (draftPoints.length > 0) drawCanvas();
      }

      if (activePointers[ev.pointerId]) {
        activePointers[ev.pointerId] = { x: ev.clientX, y: ev.clientY };
      }
      var pKeys = Object.keys(activePointers);

      /* 2손가락 핀치 줌 + 동시 패닝 (안드로이드·아이패드) */
      if (pKeys.length === 2) {
        var a = activePointers[pKeys[0]];
        var b = activePointers[pKeys[1]];
        var dist = Math.hypot(b.x - a.x, b.y - a.y);
        var curMidClient = { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 };
        var rect = canvasEl.getBoundingClientRect();
        var midX = curMidClient.x - rect.left;
        var midY = curMidClient.y - rect.top;

        if (lastPinchMid) {
          cam.x += curMidClient.x - lastPinchMid.x;
          cam.y += curMidClient.y - lastPinchMid.y;
        }
        if (lastPinchDist && lastPinchDist > 10) {
          zoomAtPoint(dist / lastPinchDist, midX, midY);
        } else {
          drawCanvas();
        }
        lastPinchDist = dist;
        lastPinchMid = curMidClient;
        pointerMovedDist = 999;
        return;
      }

      /* 1포인터 드래그 패닝 */
      if (isDraggingMap && pKeys.length === 1) {
        var dx = ev.clientX - dragStartClient.x;
        var dy = ev.clientY - dragStartClient.y;
        pointerMovedDist = Math.max(pointerMovedDist, Math.hypot(dx, dy));
        if (pointerMovedDist > 4) {
          workspaceEl.classList.add('is-panning');
          cam.x = camStart.x + dx;
          cam.y = camStart.y + dy;
          updatePinPopoverPosition();
          drawCanvas();
        }
        return;
      }

      /* PC 마우스 호버 시 요약 플로팅 툴팁 */
      if (ev.pointerType === 'mouse' && toolMode === 'pan' && !selectedPinId) {
        var hoverPin = hitTestPin(local.x, local.y);
        var nextHoverId = hoverPin ? hoverPin.id : null;
        if (nextHoverId !== hoveredPinId) {
          hoveredPinId = nextHoverId;
          drawCanvas();
        }
        if (hoverPin) {
          var subLabel = hoverPin.type === 'portal' ? '세부 지도 포털 (더블클릭 진입)' : (hoverPin.climate || '일반 거점');
          var oneLine = (hoverPin.body || '').split('\n')[0];
          Core.showTooltip(
            '<div style="font-weight:700;color:var(--accent-gold);">' +
              Core.escapeHtml(hoverPin.name) +
              '</div>' +
              '<div style="font-size:11px;color:var(--text-muted);">' +
              Core.escapeHtml(subLabel) +
              '</div>' +
              (oneLine
                ? '<div style="margin-top:4px;color:var(--text-secondary);">' + Core.escapeHtml(oneLine) + '</div>'
                : ''),
            ev.clientX,
            ev.clientY
          );
        } else {
          Core.hideTooltip();
        }
      }
    });

    function endPointer(ev) {
      delete activePointers[ev.pointerId];
      var remaining = Object.keys(activePointers).length;
      if (remaining < 2) {
        lastPinchDist = null;
        lastPinchMid = null;
        if (remaining === 1) {
          var remKey = Object.keys(activePointers)[0];
          dragStartClient = { x: activePointers[remKey].x, y: activePointers[remKey].y };
          camStart = { x: cam.x, y: cam.y };
        }
      }

      if (remaining === 0) {
        workspaceEl.classList.remove('is-panning');
        if (isDraggingMap && pointerMovedDist <= 6) {
          var local = getCanvasLocalCoords(ev);
          handleCanvasTap(local.x, local.y, ev);
        }
        isDraggingMap = false;
      }
    }

    canvasEl.addEventListener('pointerup', endPointer);
    canvasEl.addEventListener('pointercancel', endPointer);

    canvasEl.addEventListener(
      'wheel',
      function (ev) {
        ev.preventDefault();
        var local = getCanvasLocalCoords(ev);
        var factor = ev.deltaY < 0 ? 1.14 : 1 / 1.14;
        zoomAtPoint(factor, local.x, local.y);
      },
      { passive: false }
    );
  }

  /* ------------------------------------------------------------------------
     11. 모듈 마운트 및 공개 메서드 등록
     ------------------------------------------------------------------------ */
  function buildMapDOM(container) {
    container.innerHTML =
      '<div class="map-workspace" id="map-workspace">' +
      '  <canvas class="map-canvas-el" id="map-canvas-el"></canvas>' +
      '  <div class="map-hud-topleft">' +
      '    <nav class="map-breadcrumbs" id="map-breadcrumbs" aria-label="지도 계층 경로"></nav>' +
      '    <div class="map-scale-pill" id="map-scale-pill"></div>' +
      '  </div>' +
      '  <aside class="map-hud-topright" id="map-layer-panel">' +
      '    <button type="button" class="map-layer-header" id="btn-toggle-layer-panel">' +
      '      <span style="display:inline-flex;align-items:center;gap:6px;">' + Core.icons.layers + '<span>레이어 · 격자</span></span>' +
      '      <span id="layer-collapse-indicator" style="font-size:11px;color:var(--text-muted);">접기</span>' +
      '    </button>' +
      '    <div class="map-layer-body" id="map-layer-body"></div>' +
      '  </aside>' +
      '  <div class="map-active-banner" id="map-active-banner" hidden></div>' +
      '  <div class="map-pin-popover" id="map-pin-popover" hidden></div>' +
      '  <div class="map-toolbar-dock" id="map-toolbar-dock" role="toolbar" aria-label="세계 지도 작업 도구">' +
      '    <button type="button" class="map-tool-btn is-active" data-map-tool="pan">탐색</button>' +
      '    <button type="button" class="map-tool-btn" data-map-tool="add_landmark">' + Core.icons.pin + '<span>거점 핀</span></button>' +
      '    <button type="button" class="map-tool-btn" data-map-tool="add_portal">' + Core.icons.portal + '<span>포털 핀</span></button>' +
      '    <button type="button" class="map-tool-btn" data-map-tool="draw_zone">' + Core.icons.polygon + '<span>영역·루트</span></button>' +
      '    <button type="button" class="map-tool-btn" data-map-tool="ruler">' + Core.icons.ruler + '<span>측정 자</span></button>' +
      '    <span class="map-tool-sep"></span>' +
      '    <button type="button" class="map-tool-btn" id="btn-map-zoom-in" title="확대">+</button>' +
      '    <button type="button" class="map-tool-btn" id="btn-map-zoom-out" title="축소">&minus;</button>' +
      '    <button type="button" class="map-tool-btn" id="btn-map-fit" title="화면 맞춤">맞춤</button>' +
      '    <span class="map-tool-sep"></span>' +
      '    <button type="button" class="map-tool-btn" id="btn-map-settings">' + Core.icons.settings + '<span>지도·스케일</span></button>' +
      '    <button type="button" class="map-tool-btn hide-on-phone" id="btn-open-mapbuilder" title="내장 MapBuilder 지도 제작실 열기 (PC · 아이패드)">' + (Core.icons.compass || Core.icons.map) + '<span>MapBuilder</span></button>' +
      '  </div>' +
      '</div>';

    workspaceEl = container.querySelector('#map-workspace');
    canvasEl = container.querySelector('#map-canvas-el');
    ctx = canvasEl.getContext('2d');
    breadcrumbEl = container.querySelector('#map-breadcrumbs');
    scalePillEl = container.querySelector('#map-scale-pill');
    layerPanelEl = container.querySelector('#map-layer-panel');
    layerBodyEl = container.querySelector('#map-layer-body');
    bannerEl = container.querySelector('#map-active-banner');
    popoverEl = container.querySelector('#map-pin-popover');
    toolbarEl = container.querySelector('#map-toolbar-dock');

    /* 모바일 작은 화면에서는 레이어 패널 기본 접힘 상태로 시작하여 시야 확보 */
    if (global.innerWidth < 700) {
      layerPanelCollapsed = true;
      var ind = container.querySelector('#layer-collapse-indicator');
      if (ind) ind.textContent = '펼치기';
    }

    container.querySelector('#btn-toggle-layer-panel').addEventListener('click', function () {
      layerPanelCollapsed = !layerPanelCollapsed;
      layerPanelEl.classList.toggle('is-collapsed', layerPanelCollapsed);
      var ind = container.querySelector('#layer-collapse-indicator');
      if (ind) ind.textContent = layerPanelCollapsed ? '펼치기' : '접기';
    });

    var toolBtns = toolbarEl.querySelectorAll('[data-map-tool]');
    for (var i = 0; i < toolBtns.length; i++) {
      toolBtns[i].addEventListener('click', function (ev) {
        var mode = ev.currentTarget.getAttribute('data-map-tool');
        setToolMode(toolMode === mode && mode !== 'pan' ? 'pan' : mode);
      });
    }

    container.querySelector('#btn-map-zoom-in').addEventListener('click', function () {
      var r = canvasEl.getBoundingClientRect();
      zoomAtPoint(1.25, r.width / 2, r.height / 2);
    });
    container.querySelector('#btn-map-zoom-out').addEventListener('click', function () {
      var r = canvasEl.getBoundingClientRect();
      zoomAtPoint(1 / 1.25, r.width / 2, r.height / 2);
    });
    container.querySelector('#btn-map-fit').addEventListener('click', function () {
      fitCameraToViewport();
      updatePinPopoverPosition();
      drawCanvas();
    });
    container.querySelector('#btn-map-settings').addEventListener('click', openMapSettingsModal);
    container.querySelector('#btn-open-mapbuilder').addEventListener('click', function () {
      Core.openMapBuilderWindow();
    });

    bindCanvasInteractions();

    global.addEventListener('resize', function () {
      if (Core.state.meta.activeTab === 'map') {
        updatePinPopoverPosition();
        drawCanvas();
      }
    });
  }

  function focusPinById(pinId) {
    var pin = Core.state.data.pins.find(function (p) { return p.id === pinId; });
    if (!pin) return;
    if (pin.mapId !== currentMapId) {
      enterMap(pin.mapId);
    }
    var rect = canvasEl.getBoundingClientRect();
    var sz = getMapLogicalSize();
    cam.zoom = Math.max(cam.zoom, 1.35);
    cam.x = rect.width / 2 - pin.x * sz.w * cam.zoom;
    cam.y = rect.height / 2 - pin.y * sz.h * cam.zoom;
    showPinPopover(pin);
    drawCanvas();
  }

  Core.registerModule('map', {
    init: function (container) {
      rootEl = container;
      ensureRootMap();
      buildMapDOM(container);
      syncActiveMapImage();
      renderHUD();
      drawCanvas();
      Core.on('appearance:changed', function () {
        drawCanvas();
      });
    },
    render: function () {
      activeImageRefId = null;
      hidePinPopover();
      ensureRootMap();
      syncActiveMapImage();
      renderHUD();
      drawCanvas();
    },
    onBundleImported: function (focusMapId) {
      if (focusMapId && Core.state.data.maps && Core.state.data.maps[focusMapId]) {
        currentMapId = focusMapId;
      } else if (!Core.state.data.maps || !Core.state.data.maps[currentMapId]) {
        currentMapId = 'root';
      }
      activeImageRefId = null;
      activeImageObj = null;
      cam.needsFit = true;
      hidePinPopover();
      ensureRootMap();
      syncActiveMapImage();
      renderHUD();
      drawCanvas();
    },
    onActivate: function () {
      ensureRootMap();
      requestAnimationFrame(function () {
        if (cam.needsFit) fitCameraToViewport();
        renderHUD();
        drawCanvas();
      });
    },
    getCurrentMapId: function () {
      return currentMapId;
    },
    focusPin: focusPinById
  });
})(window);
