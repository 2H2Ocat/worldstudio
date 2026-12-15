/* ==========================================================================
   WorldStudio — [Part 2] 인물 · 단체 분리형 상관관계도 모듈 (part2-graph.js)
   구현 범위:
   - [인물 간 관계도] / [단체·세력 간 관계도] 완전 분리 스위치
   - 원형 아바타 노드(기본 실루엣 또는 첨부 이미지 + 보일 위치/배율 크롭) + 원 아래 이름 분리 표기
   - 마우스 호버(모바일 1회 탭) 요약 툴팁/팝오버 + 더블클릭(모바일 더블탭/열기 버튼) 상세 설정 시트
   - 인물 상세 시트 와이어프레임 레이아웃:
     * 좌측 상단: 캐릭터 프로필 이미지 공간 (드래그·줌 위치 조정 + 원형 노드 범위 조정)
     * 우측 상단: 이름 · 나이 · 한 줄 핵심 요약
     * 우측 중단: 자동 높이 확장 TMI 작성 칸 + 다중 이미지 첨부(개별 크기 조정 · 위치 이동 · 위치/크기 잠금)
     * 하단 전체: 소속 단체/위계/종족/혈통/마법/작중 행적/선택적 현재 위치 추적/역링크
   - 방향·스타일 커스텀 관계선, 그룹 클러스터, 우측 상단 집단 단독 필터
   ========================================================================== */

(function (global) {
  'use strict';

  var Core = global.WorldCore;
  if (!Core) {
    console.error('[Part2-Graph] WorldCore가 로드되지 않았습니다.');
    return;
  }

  var BOARD_W = 1600;
  var BOARD_H = 1100;
  var NODE_RADIUS = 32;

  var REL_STYLES = [
    { key: 'ally', label: '동맹 / 우호', color: '#7bc490', dash: [], doubleLine: false },
    { key: 'hostile', label: '적대 / 갈등', color: '#e06c75', dash: [7, 5], doubleLine: false },
    { key: 'bloodline', label: '혈통 / 가족', color: '#d4a853', dash: [], doubleLine: true },
    { key: 'hierarchy', label: '위계 / 주종', color: '#6fa3eb', dash: [4, 4], doubleLine: false },
    { key: 'faction_link', label: '집단 / 계약선', color: '#b48ead', dash: [10, 5], doubleLine: false },
    { key: 'custom', label: '사용자 지정', color: '#abb2bf', dash: [], doubleLine: false }
  ];

  var NODE_COLORS = [
    '#d4a853',
    '#6fa3eb',
    '#7bc490',
    '#e06c75',
    '#b48ead',
    '#56b6c2',
    '#e58a52',
    '#9aa5b8'
  ];

  /* DOM 참조 */
  var workspaceEl = null;
  var canvasEl = null;
  var ctx = null;
  var modeSwitchEl = null;
  var filterBannerEl = null;
  var filterPanelEl = null;
  var filterBodyEl = null;
  var activeBannerEl = null;
  var popoverEl = null;
  var toolbarEl = null;

  /* 모드 및 필터 상태 */
  var graphMode = 'character';
  var activeFactionFilterId = null;
  var factionSearchQuery = '';
  var filterPanelCollapsed = false;

  /* 독립 분리된 두 캔버스의 카메라 뷰포트 */
  var cams = {
    character: { x: 0, y: 0, zoom: 1, needsFit: true },
    faction: { x: 0, y: 0, zoom: 1, needsFit: true }
  };

  /* 캔버스 원형 노드용 이미지 캐시 (assetId -> HTMLImageElement | 'loading') */
  var avatarImgCache = {};

  /* 도구 모드: 'pan' | 'add_node' | 'connect' */
  var toolMode = 'pan';
  var connectSourceId = null;
  var cursorScreenPos = null;

  var selectedNodeId = null;
  var hoveredNodeId = null;
  var hoveredRelId = null;

  /* 포인터 / 드래그 / 핀치 / 더블탭 추적 */
  var activePointers = {};
  var draggingNodeId = null;
  var isPanningCanvas = false;
  var dragStartClient = { x: 0, y: 0 };
  var camStart = { x: 0, y: 0 };
  var nodeDragOffset = { x: 0, y: 0 };
  var pointerMovedDist = 0;
  var lastPinchDist = null;
  var lastNodeTap = { id: null, time: 0 };

  /* 렌더링 시 계산된 히트박스 캐시 */
  var renderedNodeHits = [];
  var renderedRelHits = [];
  var renderedClusterBadges = [];

  /* ------------------------------------------------------------------------
     1. 이미지 로드 캐시 & 크롭(보일 부분 위치·배율) 공통 드로잉 헬퍼
     ------------------------------------------------------------------------ */
  function getAvatarImage(assetId) {
    if (!assetId) return null;
    var cached = avatarImgCache[assetId];
    if (cached === 'loading' || cached === 'error') return null;
    if (cached) return cached;

    avatarImgCache[assetId] = 'loading';
    Core.assets.get(assetId).then(function (dataUrl) {
      if (!dataUrl) {
        avatarImgCache[assetId] = 'error';
        return;
      }
      var img = new Image();
      img.onload = function () {
        avatarImgCache[assetId] = img;
        drawCanvas();
      };
      img.onerror = function () {
        avatarImgCache[assetId] = 'error';
      };
      img.src = dataUrl;
    });
    return null;
  }

  function normalizeCrop(crop, defaultPanY, defaultZoom) {
    return {
      panX: crop && typeof crop.panX === 'number' ? Math.max(0, Math.min(1, crop.panX)) : 0.5,
      panY: crop && typeof crop.panY === 'number' ? Math.max(0, Math.min(1, crop.panY)) : (defaultPanY !== undefined ? defaultPanY : 0.25),
      zoom: crop && typeof crop.zoom === 'number' ? Math.max(1, Math.min(4, crop.zoom)) : (defaultZoom || 1)
    };
  }

  function drawCroppedImageToCtx(targetCtx, img, boxX, boxY, boxW, boxH, crop) {
    var iw = img.naturalWidth || img.width || 1;
    var ih = img.naturalHeight || img.height || 1;
    var c = normalizeCrop(crop, 0.25, 1);
    var baseScale = Math.max(boxW / iw, boxH / ih);
    var dw = iw * baseScale * c.zoom;
    var dh = ih * baseScale * c.zoom;
    var slackX = Math.max(0, dw - boxW);
    var slackY = Math.max(0, dh - boxH);
    var ox = boxX - slackX * c.panX;
    var oy = boxY - slackY * c.panY;
    targetCtx.drawImage(img, ox, oy, dw, dh);
    return { slackX: slackX, slackY: slackY, dw: dw, dh: dh };
  }

  function drawDefaultPortraitPlaceholder(targetCtx, cx, cy, radius, isFaction, accentColor) {
    targetCtx.save();
    var bgGrad = targetCtx.createRadialGradient(cx, cy - radius * 0.25, radius * 0.1, cx, cy, radius * 1.1);
    bgGrad.addColorStop(0, '#273042');
    bgGrad.addColorStop(1, '#151924');
    targetCtx.fillStyle = bgGrad;
    targetCtx.fillRect(cx - radius * 1.5, cy - radius * 1.5, radius * 3, radius * 3);

    targetCtx.fillStyle = hexToRgba(accentColor || '#d4a853', 0.34);
    targetCtx.strokeStyle = hexToRgba(accentColor || '#d4a853', 0.55);
    targetCtx.lineWidth = Math.max(1.2, radius * 0.05);

    if (isFaction) {
      /* 단체 기본 엠블럼(방패 문장) 실루엣 */
      var sw = radius * 0.52;
      var sh = radius * 0.62;
      targetCtx.beginPath();
      targetCtx.moveTo(cx, cy - sh);
      targetCtx.lineTo(cx + sw, cy - sh * 0.55);
      targetCtx.lineTo(cx + sw * 0.82, cy + sh * 0.25);
      targetCtx.quadraticCurveTo(cx + sw * 0.45, cy + sh * 0.85, cx, cy + sh);
      targetCtx.quadraticCurveTo(cx - sw * 0.45, cy + sh * 0.85, cx - sw * 0.82, cy + sh * 0.25);
      targetCtx.lineTo(cx - sw, cy - sh * 0.55);
      targetCtx.closePath();
      targetCtx.fill();
      targetCtx.stroke();
    } else {
      /* 등장인물 기본 흉상 실루엣 */
      targetCtx.beginPath();
      targetCtx.arc(cx, cy - radius * 0.22, radius * 0.31, 0, Math.PI * 2);
      targetCtx.fill();

      targetCtx.beginPath();
      targetCtx.arc(cx, cy + radius * 0.82, radius * 0.68, Math.PI * 1.12, Math.PI * 1.88);
      targetCtx.closePath();
      targetCtx.fill();
    }
    targetCtx.restore();
  }

  /* ------------------------------------------------------------------------
     2. 데이터 접근 및 좌표계 헬퍼
     ------------------------------------------------------------------------ */
  function getCam() {
    return cams[graphMode];
  }

  function getAllNodesOfCurrentMode() {
    var d = Core.state.data;
    return graphMode === 'character' ? (d.characters || []) : (d.factions || []);
  }

  function getVisibleNodesAndRelations() {
    var d = Core.state.data;
    var allNodes = getAllNodesOfCurrentMode();
    var allRels = (d.relations || []).filter(function (r) {
      return r.graphType === graphMode;
    });

    if (!activeFactionFilterId) {
      var validMapAll = {};
      allNodes.forEach(function (n) { validMapAll[n.id] = true; });
      return {
        nodes: allNodes,
        relations: allRels.filter(function (r) {
          return validMapAll[r.sourceId] && validMapAll[r.targetId];
        })
      };
    }

    if (graphMode === 'character') {
      var filteredChars = allNodes.filter(function (ch) {
        var fids = Array.isArray(ch.factionIds) ? ch.factionIds : [];
        if (activeFactionFilterId === '__unaffiliated__') {
          return fids.length === 0;
        }
        return fids.indexOf(activeFactionFilterId) !== -1;
      });
      var allowedCharIds = {};
      filteredChars.forEach(function (c) { allowedCharIds[c.id] = true; });
      var filteredCharRels = allRels.filter(function (r) {
        return allowedCharIds[r.sourceId] && allowedCharIds[r.targetId];
      });
      return { nodes: filteredChars, relations: filteredCharRels };
    } else {
      if (activeFactionFilterId === '__unaffiliated__') {
        return { nodes: allNodes, relations: allRels };
      }
      var connectedIds = {};
      connectedIds[activeFactionFilterId] = true;
      var filteredFacRels = allRels.filter(function (r) {
        if (r.sourceId === activeFactionFilterId || r.targetId === activeFactionFilterId) {
          connectedIds[r.sourceId] = true;
          connectedIds[r.targetId] = true;
          return true;
        }
        return false;
      });
      var filteredFacs = allNodes.filter(function (f) {
        return Boolean(connectedIds[f.id]);
      });
      return { nodes: filteredFacs, relations: filteredFacRels };
    }
  }

  function ensureNodePosition(node, index) {
    if (typeof node.nodeX !== 'number' || !isFinite(node.nodeX)) {
      var angle = (index || 0) * 1.15;
      var rad = 0.16 + ((index || 0) % 5) * 0.04;
      node.nodeX = Number((0.5 + Math.cos(angle) * rad).toFixed(4));
    }
    if (typeof node.nodeY !== 'number' || !isFinite(node.nodeY)) {
      var angleY = (index || 0) * 1.15;
      var radY = 0.16 + ((index || 0) % 5) * 0.04;
      node.nodeY = Number((0.5 + Math.sin(angleY) * radY).toFixed(4));
    }
  }

  function nodeToScreen(node) {
    var c = getCam();
    return {
      x: c.x + node.nodeX * BOARD_W * c.zoom,
      y: c.y + node.nodeY * BOARD_H * c.zoom
    };
  }

  function screenToBoardNorm(sx, sy) {
    var c = getCam();
    return {
      x: (sx - c.x) / (BOARD_W * c.zoom),
      y: (sy - c.y) / (BOARD_H * c.zoom)
    };
  }

  function fitCameraToVisibleNodes() {
    if (!canvasEl) return;
    var rect = canvasEl.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) return;

    var c = getCam();
    var vis = getVisibleNodesAndRelations().nodes;
    if (!vis.length) {
      c.zoom = Math.min(rect.width / BOARD_W, rect.height / BOARD_H) * 0.9;
      c.zoom = Math.max(0.45, Math.min(1.2, c.zoom));
      c.x = (rect.width - BOARD_W * c.zoom) / 2;
      c.y = (rect.height - BOARD_H * c.zoom) / 2;
      c.needsFit = false;
      return;
    }

    var minX = Infinity;
    var maxX = -Infinity;
    var minY = Infinity;
    var maxY = -Infinity;

    for (var i = 0; i < vis.length; i++) {
      ensureNodePosition(vis[i], i);
      var wx = vis[i].nodeX * BOARD_W;
      var wy = vis[i].nodeY * BOARD_H;
      if (wx < minX) minX = wx;
      if (wx > maxX) maxX = wx;
      if (wy < minY) minY = wy;
      if (wy > maxY) maxY = wy;
    }

    var spanW = Math.max(360, maxX - minX + 240);
    var spanH = Math.max(280, maxY - minY + 240);
    var availW = Math.max(140, rect.width - 120);
    var availH = Math.max(140, rect.height - 150);

    c.zoom = Math.max(0.35, Math.min(1.45, Math.min(availW / spanW, availH / spanH)));
    var midWX = (minX + maxX) / 2;
    var midWY = (minY + maxY) / 2;
    c.x = rect.width / 2 - midWX * c.zoom;
    c.y = rect.height / 2 - midWY * c.zoom;
    c.needsFit = false;
  }

  function zoomAtPoint(factor, pivotX, pivotY) {
    var c = getCam();
    var prev = c.zoom;
    var next = Math.max(0.22, Math.min(3.8, prev * factor));
    if (Math.abs(next - prev) < 0.0001) return;
    var wx = (pivotX - c.x) / prev;
    var wy = (pivotY - c.y) / prev;
    c.zoom = next;
    c.x = pivotX - wx * next;
    c.y = pivotY - wy * next;
    updateNodePopoverPosition();
    drawCanvas();
  }

  function getNodeAccentColor(node) {
    if (node.color) return node.color;
    if (graphMode === 'character' && Array.isArray(node.factionIds) && node.factionIds.length > 0) {
      var primaryFac = Core.state.data.factions.find(function (f) {
        return f.id === node.factionIds[0];
      });
      if (primaryFac && primaryFac.color) return primaryFac.color;
    }
    return graphMode === 'faction' ? '#6fa3eb' : '#d4a853';
  }

  function hexToRgba(hex, alpha) {
    var clean = String(hex || '#d4a853').replace('#', '');
    if (clean.length === 3) {
      clean = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
    }
    var num = parseInt(clean, 16);
    if (isNaN(num)) return 'rgba(212, 168, 83, ' + alpha + ')';
    return 'rgba(' + ((num >> 16) & 255) + ', ' + ((num >> 8) & 255) + ', ' + (num & 255) + ', ' + alpha + ')';
  }

  /* ------------------------------------------------------------------------
     3. 상단 모드 스위치 · 우측 집단 목록 필터 · 배너 · 툴바 렌더링
     ------------------------------------------------------------------------ */
  function renderModeSwitchAndFilterBanner() {
    if (!modeSwitchEl || !filterBannerEl) return;
    var d = Core.state.data;
    var charCount = (d.characters || []).length;
    var facCount = (d.factions || []).length;

    modeSwitchEl.innerHTML =
      '<button type="button" class="graph-mode-btn' +
      (graphMode === 'character' ? ' is-active' : '') +
      '" data-gmode="character">' +
      '  <span>인물 간 관계도 (' + charCount + ')</span>' +
      '</button>' +
      '<button type="button" class="graph-mode-btn' +
      (graphMode === 'faction' ? ' is-active' : '') +
      '" data-gmode="faction">' +
      '  <span>단체·세력 관계도 (' + facCount + ')</span>' +
      '</button>';

    var mBtns = modeSwitchEl.querySelectorAll('[data-gmode]');
    for (var i = 0; i < mBtns.length; i++) {
      mBtns[i].addEventListener('click', function (ev) {
        var nextMode = ev.currentTarget.getAttribute('data-gmode');
        if (nextMode && nextMode !== graphMode) {
          switchGraphMode(nextMode);
        }
      });
    }

    if (activeFactionFilterId) {
      var filterName = '무소속 인물';
      if (activeFactionFilterId !== '__unaffiliated__') {
        var fObj = d.factions.find(function (f) { return f.id === activeFactionFilterId; });
        if (fObj) filterName = fObj.name;
        else activeFactionFilterId = null;
      }
      if (activeFactionFilterId) {
        filterBannerEl.hidden = false;
        filterBannerEl.innerHTML =
          '<span>집단 단독 필터: <strong>' + Core.escapeHtml(filterName) + '</strong></span>' +
          '<button type="button" class="smart-chip-remove" id="btn-clear-faction-filter" title="필터 해제">&times;</button>';
        filterBannerEl.querySelector('#btn-clear-faction-filter').addEventListener('click', function () {
          activeFactionFilterId = null;
          hideNodePopover();
          renderHUD();
          drawCanvas();
        });
      } else {
        filterBannerEl.hidden = true;
      }
    } else {
      filterBannerEl.hidden = true;
    }
  }

  function renderFactionFilterPanel() {
    if (!filterBodyEl || !filterPanelEl) return;
    filterPanelEl.classList.toggle('is-collapsed', filterPanelCollapsed);

    var d = Core.state.data;
    var factions = d.factions || [];
    var chars = d.characters || [];

    var lowerQ = factionSearchQuery.trim().toLowerCase();
    var filteredFactions = factions.filter(function (f) {
      if (!lowerQ) return true;
      return String(f.name || '').toLowerCase().indexOf(lowerQ) !== -1;
    });

    var unaffiliatedCount = chars.filter(function (c) {
      return !Array.isArray(c.factionIds) || c.factionIds.length === 0;
    }).length;

    var itemsHtml =
      '<button type="button" class="graph-faction-item' +
      (!activeFactionFilterId ? ' is-active' : '') +
      '" data-ffilter="">' +
      '  <span>전체 보기</span>' +
      '  <span style="font-size:11px;opacity:0.75;">' +
      (graphMode === 'character' ? chars.length : factions.length) +
      '</span>' +
      '</button>';

    itemsHtml += filteredFactions
      .map(function (f) {
        var memberCount = chars.filter(function (c) {
          return Array.isArray(c.factionIds) && c.factionIds.indexOf(f.id) !== -1;
        }).length;
        var isAct = activeFactionFilterId === f.id;
        var dotColor = f.color || '#6fa3eb';
        return (
          '<button type="button" class="graph-faction-item' +
          (isAct ? ' is-active' : '') +
          '" data-ffilter="' +
          Core.escapeHtml(f.id) +
          '">' +
          '  <span style="display:inline-flex;align-items:center;gap:6px;min-width:0;overflow:hidden;">' +
          '    <span class="smart-picker-opt-dot" style="background:' + Core.escapeHtml(dotColor) + '"></span>' +
          '    <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + Core.escapeHtml(f.name) + '</span>' +
          '  </span>' +
          '  <span style="font-size:11px;opacity:0.75;">' + memberCount + '명</span>' +
          '</button>'
        );
      })
      .join('');

    if (graphMode === 'character' && unaffiliatedCount > 0 && !lowerQ) {
      itemsHtml +=
        '<button type="button" class="graph-faction-item' +
        (activeFactionFilterId === '__unaffiliated__' ? ' is-active' : '') +
        '" data-ffilter="__unaffiliated__">' +
        '  <span>무소속 인물</span>' +
        '  <span style="font-size:11px;opacity:0.75;">' + unaffiliatedCount + '명</span>' +
        '</button>';
    }

    var clusters = (d.clusters || []).filter(function (cl) {
      return cl.graphType === graphMode;
    });
    var clusterMiniHtml = '';
    if (clusters.length > 0) {
      clusterMiniHtml =
        '<div class="layer-divider"></div>' +
        '<div style="font-size:11px;color:var(--text-muted);font-weight:600;padding:2px;">그룹 클러스터 (' +
        clusters.length +
        '개)</div>' +
        '<div class="map-zone-mini-list">' +
        clusters
          .map(function (cl) {
            return (
              '<button type="button" class="map-zone-mini-item" data-edit-cluster="' +
              Core.escapeHtml(cl.id) +
              '">' +
              '  <span style="display:inline-flex;align-items:center;gap:6px;overflow:hidden;">' +
              '    <span class="layer-swatch" style="background:' + Core.escapeHtml(cl.color || '#d4a853') + '"></span>' +
              '    <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' +
              Core.escapeHtml(cl.name) +
              '    </span>' +
              '  </span>' +
              '  <span style="font-size:10px;color:var(--text-muted);">' +
              (cl.memberIds ? cl.memberIds.length : 0) +
              '</span>' +
              '</button>'
            );
          })
          .join('') +
        '</div>';
    }

    filterBodyEl.innerHTML =
      '<div class="smart-picker-search-wrap">' +
      '  <span class="smart-picker-search-icon">' + Core.icons.search + '</span>' +
      '  <input type="text" class="smart-picker-search" id="input-faction-filter-search" value="' +
      Core.escapeHtml(factionSearchQuery) +
      '" placeholder="집단명 검색..." />' +
      '</div>' +
      '<div class="graph-faction-list">' + itemsHtml + '</div>' +
      clusterMiniHtml;

    var searchInput = filterBodyEl.querySelector('#input-faction-filter-search');
    if (searchInput) {
      searchInput.addEventListener('input', function () {
        factionSearchQuery = searchInput.value || '';
        var caretPos = searchInput.selectionStart;
        renderFactionFilterPanel();
        var nextIn = filterBodyEl.querySelector('#input-faction-filter-search');
        if (nextIn) {
          nextIn.focus();
          try { nextIn.setSelectionRange(caretPos, caretPos); } catch (_e) {}
        }
      });
    }

    var fBtns = filterBodyEl.querySelectorAll('[data-ffilter]');
    for (var i = 0; i < fBtns.length; i++) {
      fBtns[i].addEventListener('click', function (ev) {
        var val = ev.currentTarget.getAttribute('data-ffilter') || null;
        activeFactionFilterId = activeFactionFilterId === val ? null : val;
        hideNodePopover();
        renderHUD();
        drawCanvas();
      });
    }

    var clBtns = filterBodyEl.querySelectorAll('[data-edit-cluster]');
    for (var j = 0; j < clBtns.length; j++) {
      clBtns[j].addEventListener('click', function (ev) {
        openClusterModal(ev.currentTarget.getAttribute('data-edit-cluster'));
      });
    }
  }

  function renderActiveBanner() {
    if (!activeBannerEl) return;
    if (toolMode === 'add_node') {
      var label = graphMode === 'character' ? '새 인물 노드' : '새 단체·세력 노드';
      activeBannerEl.hidden = false;
      activeBannerEl.innerHTML =
        '<span>캔버스 위 원하는 위치를 클릭/탭하여 <strong>[' + label + ']</strong>를 생성하세요.</span>' +
        '<button type="button" class="btn btn-ghost btn-sm" id="btn-graph-cancel-mode" style="margin-left:auto;">취소</button>';
      activeBannerEl.querySelector('#btn-graph-cancel-mode').addEventListener('click', function () {
        setToolMode('pan');
      });
    } else if (toolMode === 'connect') {
      var srcNode = connectSourceId
        ? getAllNodesOfCurrentMode().find(function (n) { return n.id === connectSourceId; })
        : null;
      activeBannerEl.hidden = false;
      activeBannerEl.innerHTML =
        (srcNode
          ? '<span>출발: <strong style="color:var(--accent-gold)">' +
            Core.escapeHtml(srcNode.name) +
            '</strong> &rarr; 연결할 <strong>대상 원형 노드</strong>를 클릭/탭하세요.</span>'
          : '<span>관계선을 시작할 <strong>첫 번째 원형 노드</strong>를 클릭/탭하세요.</span>') +
        '<button type="button" class="btn btn-ghost btn-sm" id="btn-graph-cancel-connect" style="margin-left:auto;">취소</button>';
      activeBannerEl.querySelector('#btn-graph-cancel-connect').addEventListener('click', function () {
        connectSourceId = null;
        setToolMode('pan');
      });
    } else {
      activeBannerEl.hidden = true;
      activeBannerEl.innerHTML = '';
    }
  }

  function renderToolbar() {
    if (!toolbarEl || !workspaceEl) return;
    var addLabelEl = toolbarEl.querySelector('#graph-add-node-label');
    if (addLabelEl) {
      addLabelEl.textContent = graphMode === 'character' ? '인물 추가' : '단체 추가';
    }
    var toolBtns = toolbarEl.querySelectorAll('[data-graph-tool]');
    for (var i = 0; i < toolBtns.length; i++) {
      var t = toolBtns[i].getAttribute('data-graph-tool');
      toolBtns[i].classList.toggle('is-active', t === toolMode);
    }
    workspaceEl.classList.toggle('is-crosshair', toolMode !== 'pan');
  }

  function renderHUD() {
    renderModeSwitchAndFilterBanner();
    renderFactionFilterPanel();
    renderActiveBanner();
    renderToolbar();
  }

  function switchGraphMode(nextMode) {
    graphMode = nextMode === 'faction' ? 'faction' : 'character';
    if (activeFactionFilterId === '__unaffiliated__' && graphMode === 'faction') {
      activeFactionFilterId = null;
    }
    connectSourceId = null;
    toolMode = 'pan';
    selectedNodeId = null;
    hoveredNodeId = null;
    hoveredRelId = null;
    hideNodePopover();
    Core.hideTooltip();
    renderHUD();
    drawCanvas();
  }

  function setToolMode(nextMode) {
    toolMode = nextMode;
    if (nextMode !== 'connect') connectSourceId = null;
    if (nextMode !== 'pan') hideNodePopover();
    Core.hideTooltip();
    renderActiveBanner();
    renderToolbar();
    drawCanvas();
  }

  /* ------------------------------------------------------------------------
     4. 상관관계도 캔버스 렌더링 (클러스터 -> 관계선 -> 원형 아바타 + 원 아래 이름)
     ------------------------------------------------------------------------ */
  function drawArrowhead(tipX, tipY, angle, color, size) {
    var s = size || 9;
    ctx.save();
    ctx.translate(tipX, tipY);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-s * 1.15, -s * 0.58);
    ctx.lineTo(-s * 0.85, 0);
    ctx.lineTo(-s * 1.15, s * 0.58);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  }

  function drawRoundedRect(x, y, w, h, r) {
    var rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function drawCanvas() {
    if (!canvasEl || !ctx) return;
    var rect = canvasEl.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;

    var c = getCam();
    if (c.needsFit) {
      fitCameraToVisibleNodes();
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

    /* 아카이브 도트 그리드 배경 (풍경/라이트/다크 배경에 맞춰 점 대비 조절) */
    var appCfg = (Core.state.meta && Core.state.meta.appearance) || {};
    var isScenic = appCfg.bgPreset && appCfg.bgPreset !== 'pure-dark';
    var step = Math.max(28, Math.round(56 * c.zoom));
    var offX = ((c.x % step) + step) % step;
    var offY = ((c.y % step) + step) % step;
    ctx.fillStyle = isScenic
      ? (appCfg.panelTone === 'frosted-light' ? 'rgba(255, 255, 255, 0.24)' : 'rgba(255, 255, 255, 0.14)')
      : 'rgba(255, 255, 255, 0.055)';
    for (var gx = offX; gx < rect.width; gx += step) {
      for (var gy = offY; gy < rect.height; gy += step) {
        ctx.fillRect(gx, gy, 1.5, 1.5);
      }
    }

    var vis = getVisibleNodesAndRelations();
    var nodes = vis.nodes;
    var relations = vis.relations;

    var nodeMap = {};
    for (var ni = 0; ni < nodes.length; ni++) {
      ensureNodePosition(nodes[ni], ni);
      nodeMap[nodes[ni].id] = nodes[ni];
    }

    var screenRadius = Math.max(23, Math.min(56, NODE_RADIUS * c.zoom));

    /* 4-1. 그룹 클러스터 렌더링 */
    renderedClusterBadges = [];
    var clusters = (Core.state.data.clusters || []).filter(function (cl) {
      return cl.graphType === graphMode;
    });

    for (var ci = 0; ci < clusters.length; ci++) {
      var cl = clusters[ci];
      var memberNodes = (cl.memberIds || [])
        .map(function (id) { return nodeMap[id]; })
        .filter(Boolean);
      if (!memberNodes.length) continue;

      var minSX = Infinity;
      var maxSX = -Infinity;
      var minSY = Infinity;
      var maxSY = -Infinity;
      for (var mi = 0; mi < memberNodes.length; mi++) {
        var mp = nodeToScreen(memberNodes[mi]);
        if (mp.x < minSX) minSX = mp.x;
        if (mp.x > maxSX) maxSX = mp.x;
        if (mp.y < minSY) minSY = mp.y;
        if (mp.y > maxSY) maxSY = mp.y;
      }

      var padX = screenRadius + 34;
      var padTop = screenRadius + 28;
      var padBottom = screenRadius + 46; /* 원 아래 이름표 높이까지 포괄 */
      var bx = minSX - padX;
      var by = minSY - padTop;
      var bw = maxSX - minSX + padX * 2;
      var bh = maxSY - minSY + padTop + padBottom;
      var clColor = cl.color || '#d4a853';

      ctx.save();
      drawRoundedRect(bx, by, bw, bh, 22);
      ctx.fillStyle = hexToRgba(clColor, 0.075);
      ctx.fill();
      ctx.strokeStyle = hexToRgba(clColor, 0.36);
      ctx.lineWidth = 1.4;
      ctx.setLineDash([7, 5]);
      ctx.stroke();
      ctx.setLineDash([]);

      if (cl.name) {
        ctx.font = '700 11.5px sans-serif';
        var clText = cl.name;
        var clW = ctx.measureText(clText).width + 14;
        var badgeX = bx + 14;
        var badgeY = by - 11;
        drawRoundedRect(badgeX, badgeY, clW, 22, 11);
        ctx.fillStyle = 'rgba(15, 18, 25, 0.92)';
        ctx.fill();
        ctx.strokeStyle = hexToRgba(clColor, 0.58);
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = clColor;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(clText, badgeX + clW / 2, badgeY + 11);

        renderedClusterBadges.push({
          id: cl.id,
          x: badgeX,
          y: badgeY,
          w: clW,
          h: 22
        });
      }
      ctx.restore();
    }

    /* 4-2. 방향성·스타일 관계선 렌더링 */
    renderedRelHits = [];
    var pairBuckets = {};
    for (var ri = 0; ri < relations.length; ri++) {
      var rel = relations[ri];
      var pairKey = rel.sourceId < rel.targetId
        ? rel.sourceId + '::' + rel.targetId
        : rel.targetId + '::' + rel.sourceId;
      if (!pairBuckets[pairKey]) pairBuckets[pairKey] = [];
      pairBuckets[pairKey].push(rel);
    }

    for (var rj = 0; rj < relations.length; rj++) {
      var r = relations[rj];
      var src = nodeMap[r.sourceId];
      var tgt = nodeMap[r.targetId];
      if (!src || !tgt || src.id === tgt.id) continue;

      var p1 = nodeToScreen(src);
      var p2 = nodeToScreen(tgt);
      var dx = p2.x - p1.x;
      var dy = p2.y - p1.y;
      var dist = Math.hypot(dx, dy);
      if (dist < 4) continue;

      var pKey = r.sourceId < r.targetId
        ? r.sourceId + '::' + r.targetId
        : r.targetId + '::' + r.sourceId;
      var siblings = pairBuckets[pKey];
      var sibIdx = siblings.indexOf(r);
      var curveOffset = 0;
      if (siblings.length > 1) {
        var centered = sibIdx - (siblings.length - 1) / 2;
        var sign = r.sourceId < r.targetId ? 1 : -1;
        curveOffset = centered * 44 * sign;
      }

      var nx = -dy / dist;
      var ny = dx / dist;
      var ctrlX = (p1.x + p2.x) / 2 + nx * curveOffset;
      var ctrlY = (p1.y + p2.y) / 2 + ny * curveOffset;

      var startAngle = Math.atan2(ctrlY - p1.y, ctrlX - p1.x);
      var endAngle = Math.atan2(p2.y - ctrlY, p2.x - ctrlX);
      var sx = p1.x + Math.cos(startAngle) * (screenRadius + 3);
      var sy = p1.y + Math.sin(startAngle) * (screenRadius + 3);
      var ex = p2.x - Math.cos(endAngle) * (screenRadius + 3);
      var ey = p2.y - Math.sin(endAngle) * (screenRadius + 3);

      var styleDef = REL_STYLES.find(function (s) { return s.key === r.styleType; }) || REL_STYLES[0];
      var strokeColor = r.color || styleDef.color;
      var isRelHovered = r.id === hoveredRelId;

      ctx.save();
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = isRelHovered ? 3.2 : (styleDef.doubleLine ? 2.8 : 2.1);
      ctx.setLineDash(Array.isArray(r.lineDash) ? r.lineDash : styleDef.dash);

      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(ctrlX, ctrlY, ex, ey);
      ctx.stroke();

      if (styleDef.doubleLine) {
        ctx.setLineDash([]);
        ctx.strokeStyle = 'rgba(13, 16, 23, 0.85)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      ctx.setLineDash([]);
      var arrowSize = Math.max(7.5, Math.min(11, 9 * Math.sqrt(c.zoom)));
      if (r.direction === 'uni' || r.direction === 'bi') {
        drawArrowhead(ex, ey, Math.atan2(ey - ctrlY, ex - ctrlX), strokeColor, arrowSize);
      }
      if (r.direction === 'bi') {
        drawArrowhead(sx, sy, Math.atan2(sy - ctrlY, sx - ctrlX), strokeColor, arrowSize);
      }

      var midX = 0.25 * sx + 0.5 * ctrlX + 0.25 * ex;
      var midY = 0.25 * sy + 0.5 * ctrlY + 0.25 * ey;
      var labelText = r.label || styleDef.label;

      ctx.font = '600 11px sans-serif';
      var ltw = ctx.measureText(labelText).width + 12;
      var lth = 19;
      drawRoundedRect(midX - ltw / 2, midY - lth / 2, ltw, lth, 9);
      ctx.fillStyle = isRelHovered ? 'rgba(28, 34, 46, 0.98)' : 'rgba(13, 16, 23, 0.88)';
      ctx.fill();
      ctx.strokeStyle = hexToRgba(strokeColor, isRelHovered ? 0.95 : 0.52);
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = isRelHovered ? '#ffffff' : strokeColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelText, midX, midY + 0.5);
      ctx.restore();

      renderedRelHits.push({
        id: r.id,
        sx: sx,
        sy: sy,
        cx: ctrlX,
        cy: ctrlY,
        ex: ex,
        ey: ey,
        mx: midX,
        my: midY,
        lw: ltw,
        lh: lth
      });
    }

    if (toolMode === 'connect' && connectSourceId && cursorScreenPos && nodeMap[connectSourceId]) {
      var cSrc = nodeToScreen(nodeMap[connectSourceId]);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cSrc.x, cSrc.y);
      ctx.lineTo(cursorScreenPos.x, cursorScreenPos.y);
      ctx.strokeStyle = '#d4a853';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.restore();
    }

    /* 4-3. 원형 아바타 노드 + 원 아래 이름 분리 렌더링 */
    renderedNodeHits = [];
    for (var k = 0; k < nodes.length; k++) {
      var node = nodes[k];
      var np = nodeToScreen(node);
      var accent = getNodeAccentColor(node);
      var isSel = node.id === selectedNodeId || node.id === connectSourceId;
      var isHov = node.id === hoveredNodeId;
      var avatarImg = node.avatarAssetId ? getAvatarImage(node.avatarAssetId) : null;

      ctx.save();
      ctx.translate(np.x, np.y);

      if (isSel || isHov) {
        ctx.beginPath();
        ctx.arc(0, 0, screenRadius + 6, 0, Math.PI * 2);
        ctx.fillStyle = hexToRgba(accent, 0.24);
        ctx.fill();
      }

      /* 원형 그림자 */
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.58)';
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(0, 0, screenRadius, 0, Math.PI * 2);
      ctx.fillStyle = '#161b26';
      ctx.fill();
      ctx.restore();

      /* 원형 클리핑 내부: 첨부 이미지(크롭 반영) 또는 기본 실루엣 이미지 */
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(4, screenRadius - 1.2), 0, Math.PI * 2);
      ctx.clip();

      if (avatarImg) {
        drawCroppedImageToCtx(
          ctx,
          avatarImg,
          -screenRadius,
          -screenRadius,
          screenRadius * 2,
          screenRadius * 2,
          node.avatarCrop || node.portraitCrop
        );
      } else {
        drawDefaultPortraitPlaceholder(ctx, 0, 0, screenRadius, graphMode === 'faction', accent);
      }
      ctx.restore();

      /* 원형 메달리온 외곽 테두리 */
      ctx.beginPath();
      ctx.arc(0, 0, screenRadius, 0, Math.PI * 2);
      ctx.lineWidth = isSel ? 3 : 2.2;
      ctx.strokeStyle = accent;
      ctx.stroke();

      /* '현재 위치 추적' 지정 캐릭터는 우측 상단 림에 절제된 골드 위치 핀 점 표시 */
      if (graphMode === 'character' && node.trackLocation && node.currentPinId) {
        var dotAngle = -Math.PI * 0.25;
        var dxDot = Math.cos(dotAngle) * screenRadius;
        var dyDot = Math.sin(dotAngle) * screenRadius;
        ctx.beginPath();
        ctx.arc(dxDot, dyDot, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = '#d4a853';
        ctx.fill();
        ctx.strokeStyle = '#0d1017';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      /* 원 아래에 분리된 이름 라벨 */
      var fontSize = Math.max(11, Math.min(13.5, 12 * Math.sqrt(c.zoom)));
      ctx.font = (isSel ? '700 ' : '600 ') + fontSize.toFixed(1) + 'px sans-serif';
      var nameText = String(node.name || '이름 없음');
      var textW = ctx.measureText(nameText).width;
      var pillW = textW + 14;
      var pillH = Math.round(fontSize + 8);
      var pillY = screenRadius + 6;

      drawRoundedRect(-pillW / 2, pillY, pillW, pillH, pillH / 2);
      ctx.fillStyle = isSel ? 'rgba(28, 34, 48, 0.96)' : 'rgba(12, 15, 22, 0.88)';
      ctx.fill();
      ctx.strokeStyle = isSel ? accent : hexToRgba(accent, 0.42);
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#eceff5';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(nameText, 0, pillY + pillH / 2 + 0.5);

      ctx.restore();

      renderedNodeHits.push({
        node: node,
        cx: np.x,
        cy: np.y,
        r: screenRadius + 4,
        lx: np.x - pillW / 2 - 2,
        ly: np.y + pillY - 2,
        lw: pillW + 4,
        lh: pillH + 4
      });
    }

    if (nodes.length === 0) {
      ctx.save();
      ctx.fillStyle = 'rgba(164, 173, 189, 0.72)';
      ctx.font = '600 14px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(
        activeFactionFilterId
          ? '선택한 집단 필터에 해당하는 노드가 없습니다.'
          : (graphMode === 'character'
            ? '하단 [+ 인물 추가] 또는 [+ 빠른 작성]으로 첫 등장인물을 배치해 보세요.'
            : '하단 [+ 단체 추가] 또는 [+ 빠른 작성]으로 첫 단체·세력을 배치해 보세요.'),
        rect.width / 2,
        rect.height / 2
      );
      ctx.restore();
    }

    ctx.restore();
  }

  /* ------------------------------------------------------------------------
     5. 히트 판정 (원형 + 원 아래 이름표 / 관계선 / 클러스터) & 툴팁·팝오버
     ------------------------------------------------------------------------ */
  function hitTestNode(sx, sy) {
    for (var i = renderedNodeHits.length - 1; i >= 0; i--) {
      var h = renderedNodeHits[i];
      var dx = sx - h.cx;
      var dy = sy - h.cy;
      if (dx * dx + dy * dy <= h.r * h.r) {
        return h.node;
      }
      if (sx >= h.lx && sx <= h.lx + h.lw && sy >= h.ly && sy <= h.ly + h.lh) {
        return h.node;
      }
    }
    return null;
  }

  function hitTestRelation(sx, sy) {
    for (var i = renderedRelHits.length - 1; i >= 0; i--) {
      var rh = renderedRelHits[i];
      if (Math.abs(sx - rh.mx) <= rh.lw / 2 + 4 && Math.abs(sy - rh.my) <= rh.lh / 2 + 4) {
        return rh.id;
      }
      for (var t = 0.15; t <= 0.85; t += 0.14) {
        var inv = 1 - t;
        var qx = inv * inv * rh.sx + 2 * inv * t * rh.cx + t * t * rh.ex;
        var qy = inv * inv * rh.sy + 2 * inv * t * rh.cy + t * t * rh.ey;
        if (Math.hypot(sx - qx, sy - qy) <= 10) {
          return rh.id;
        }
      }
    }
    return null;
  }

  function hitTestClusterBadge(sx, sy) {
    for (var i = renderedClusterBadges.length - 1; i >= 0; i--) {
      var b = renderedClusterBadges[i];
      if (sx >= b.x && sx <= b.x + b.w && sy >= b.y && sy <= b.y + b.h) {
        return b.id;
      }
    }
    return null;
  }

  function getFactionNamesForCharacter(ch) {
    var d = Core.state.data;
    return (ch.factionIds || [])
      .map(function (fid) {
        var f = d.factions.find(function (x) { return x.id === fid; });
        return f ? f.name : '';
      })
      .filter(Boolean);
  }

  function buildHoverTooltipHtml(node) {
    if (graphMode === 'character') {
      var facNames = getFactionNamesForCharacter(node);
      var facStr = facNames.length ? facNames.join(' · ') : '무소속';
      var rankStr = node.rank ? ' · ' + node.rank : '';
      var summary = node.oneLineSummary || (node.biography || '').split('\n')[0] || '한 줄 요약 미입력';
      return (
        '<div style="font-size:11px;color:var(--accent-gold);font-weight:600;">' +
        Core.escapeHtml(facStr + rankStr) +
        '</div>' +
        '<div style="font-size:13.5px;font-weight:700;margin:2px 0;">' +
        Core.escapeHtml(node.name) +
        '</div>' +
        '<div style="font-size:12px;color:var(--text-secondary);">' +
        Core.escapeHtml(summary) +
        '</div>'
      );
    } else {
      var memberCnt = (Core.state.data.characters || []).filter(function (c) {
        return Array.isArray(c.factionIds) && c.factionIds.indexOf(node.id) !== -1;
      }).length;
      var fRank = node.rank || '단체·세력';
      var fSum = node.oneLineSummary || (node.history || '').split('\n')[0] || '한 줄 요약 미입력';
      return (
        '<div style="font-size:11px;color:var(--accent-blue);font-weight:600;">' +
        Core.escapeHtml(fRank + ' · 소속 ' + memberCnt + '명') +
        '</div>' +
        '<div style="font-size:13.5px;font-weight:700;margin:2px 0;">' +
        Core.escapeHtml(node.name) +
        '</div>' +
        '<div style="font-size:12px;color:var(--text-secondary);">' +
        Core.escapeHtml(fSum) +
        '</div>'
      );
    }
  }

  function updateNodePopoverPosition() {
    if (!popoverEl || popoverEl.hidden || !selectedNodeId || !workspaceEl) return;
    var node = getAllNodesOfCurrentMode().find(function (n) { return n.id === selectedNodeId; });
    if (!node) {
      hideNodePopover();
      return;
    }
    var np = nodeToScreen(node);
    var wsRect = workspaceEl.getBoundingClientRect();
    var popW = popoverEl.offsetWidth || 280;
    var popH = popoverEl.offsetHeight || 170;
    var r = Math.max(24, Math.min(56, NODE_RADIUS * getCam().zoom));

    var left = np.x + r + 14;
    if (left + popW > wsRect.width - 12) {
      left = np.x - r - popW - 14;
    }
    left = Math.max(12, Math.min(left, wsRect.width - popW - 12));

    var top = np.y - popH / 2;
    top = Math.max(58, Math.min(top, wsRect.height - popH - 68));

    popoverEl.style.left = Math.round(left) + 'px';
    popoverEl.style.top = Math.round(top) + 'px';
  }

  function showNodePopover(node) {
    if (!popoverEl || !node) return;
    selectedNodeId = node.id;
    Core.hideTooltip();

    var d = Core.state.data;
    var badgesHtml = '';
    var rankHtml = '';
    var summaryText = '';
    var locationHtml = '';

    if (graphMode === 'character') {
      var fNames = getFactionNamesForCharacter(node);
      badgesHtml = fNames.length
        ? '<div class="node-pop-factions">' +
          fNames.map(function (fn) { return '<span class="node-pop-faction-badge">' + Core.escapeHtml(fn) + '</span>'; }).join('') +
          '</div>'
        : '<div class="node-pop-factions"><span class="node-pop-faction-badge" style="opacity:0.65;">무소속</span></div>';
      if (node.rank) {
        rankHtml = '<div class="node-pop-rank">' + Core.escapeHtml(node.rank) + '</div>';
      }
      summaryText = node.oneLineSummary || (node.biography || '').split('\n')[0] || '상세 시트에서 한 줄 핵심 요약을 입력할 수 있습니다.';

      if (node.trackLocation && node.currentPinId) {
        var trackedPin = d.pins.find(function (p) { return p.id === node.currentPinId; });
        if (trackedPin) {
          locationHtml =
            '<div><button type="button" class="pin-link-tag" id="btn-pop-jump-pin">현재 위치: ' +
            Core.escapeHtml(trackedPin.name) +
            ' &rarr;</button></div>';
        }
      }
    } else {
      var memCount = (d.characters || []).filter(function (c) {
        return Array.isArray(c.factionIds) && c.factionIds.indexOf(node.id) !== -1;
      }).length;
      badgesHtml =
        '<div class="node-pop-factions"><span class="node-pop-faction-badge">소속 인물 ' + memCount + '명</span></div>';
      if (node.rank) {
        rankHtml = '<div class="node-pop-rank">' + Core.escapeHtml(node.rank) + '</div>';
      }
      summaryText = node.oneLineSummary || (node.history || '').split('\n')[0] || '상세 시트에서 세력 핵심 요약을 입력할 수 있습니다.';
    }

    popoverEl.innerHTML =
      '<div class="pin-pop-header">' +
      '  <div style="min-width:0;">' +
      badgesHtml +
      '    <h4 class="pin-pop-title" style="margin-top:4px;">' + Core.escapeHtml(node.name) + '</h4>' +
      rankHtml +
      '  </div>' +
      '  <button type="button" class="icon-btn" data-npop-close aria-label="닫기">' + Core.icons.close + '</button>' +
      '</div>' +
      '<div class="node-pop-summary">' + Core.renderMentionsHtml(summaryText, graphMode, node.id) + '</div>' +
      locationHtml +
      '<div class="pin-pop-actions">' +
      '  <button type="button" class="btn btn-ghost btn-sm" data-npop-connect>관계선 연결</button>' +
      '  <button type="button" class="btn btn-primary btn-sm" data-npop-open>상세 설정 열기</button>' +
      '</div>';

    popoverEl.hidden = false;
    updateNodePopoverPosition();
    drawCanvas();

    popoverEl.querySelector('[data-npop-close]').addEventListener('click', hideNodePopover);
    popoverEl.querySelector('[data-npop-connect]').addEventListener('click', function () {
      connectSourceId = node.id;
      hideNodePopover();
      setToolMode('connect');
    });
    popoverEl.querySelector('[data-npop-open]').addEventListener('click', function () {
      if (graphMode === 'character') openCharacterSheetModal({ mode: 'edit', id: node.id });
      else openFactionSheetModal({ mode: 'edit', id: node.id });
    });

    var jumpPinBtn = popoverEl.querySelector('#btn-pop-jump-pin');
    if (jumpPinBtn && node.currentPinId) {
      jumpPinBtn.addEventListener('click', function () {
        Core.openEntityDetail('pin', node.currentPinId);
      });
    }
  }

  function hideNodePopover() {
    selectedNodeId = null;
    if (popoverEl) popoverEl.hidden = true;
    drawCanvas();
  }

  /* ------------------------------------------------------------------------
     6. 역링크(Backlinks) 자동 집계 헬퍼
     ------------------------------------------------------------------------ */
  function collectBacklinksForEntity(entityName, entityId, entityType) {
    if (typeof Core.collectBacklinks === 'function') {
      return Core.collectBacklinks(entityType, entityId, entityName).map(function (b) {
        return { badge: b.badge, title: b.title, jumpType: b.type, jumpId: b.id, seekSec: b.seekSec };
      });
    }
    return [];
  }

  function getMapPathLabel(mapId) {
    var maps = Core.state.data.maps || {};
    var parts = [];
    var cur = mapId;
    var guard = {};
    while (cur && maps[cur] && !guard[cur]) {
      guard[cur] = true;
      parts.unshift(maps[cur].name);
      cur = maps[cur].parentMapId;
    }
    return parts.join(' > ') || '세계 지도';
  }

  /* ------------------------------------------------------------------------
     7. 등장인물 상세 설정 모달 (와이어프레임 레이아웃 + 프로필 크롭 + TMI 다중 이미지 보드)
     ------------------------------------------------------------------------ */
  function openCharacterSheetModal(opts) {
    var d = Core.state.data;
    var isEdit = opts.mode === 'edit';
    var ch = isEdit ? d.characters.find(function (c) { return c.id === opts.id; }) : null;
    if (isEdit && !ch) return;

    var selectedColor = ch && ch.color ? ch.color : '#d4a853';
    var trackLoc = ch ? Boolean(ch.trackLocation) : false;

    /* 프로필 이미지 & 크롭 편집 상태 */
    var currentAvatarAssetId = ch && ch.avatarAssetId ? ch.avatarAssetId : null;
    var pendingNewAvatarDataUrl = null;
    var avatarRemoved = false;
    var portraitCrop = normalizeCrop(ch && ch.portraitCrop, 0.22, 1);
    var avatarCrop = normalizeCrop(ch && ch.avatarCrop, 0.2, 1.15);
    var activeCropTarget = 'portrait'; // 'portrait' | 'circle'
    var loadedProfileImg = null;

    /* TMI 무한 캔버스 · 다중 이미지 · 자유 텍스트 박스 편집 상태 */
    var workingTmiImages = (ch && Array.isArray(ch.tmiImages) ? ch.tmiImages : []).map(function (it) {
      return {
        id: it.id || Core.uid('timg'),
        assetId: it.assetId,
        dataUrl: null,
        x: typeof it.x === 'number' ? it.x : 24,
        y: typeof it.y === 'number' ? it.y : 24,
        w: typeof it.w === 'number' ? it.w : 170,
        h: typeof it.h === 'number' ? it.h : 170,
        aspect: typeof it.aspect === 'number' && it.aspect > 0 ? it.aspect : 1,
        locked: Boolean(it.locked)
      };
    });
    var workingTmiTextBoxes = (ch && Array.isArray(ch.tmiTextBoxes) ? ch.tmiTextBoxes : []).map(function (tb) {
      return {
        id: tb.id || Core.uid('ttbx'),
        x: typeof tb.x === 'number' ? tb.x : 80,
        y: typeof tb.y === 'number' ? tb.y : 80,
        w: typeof tb.w === 'number' ? tb.w : 220,
        h: typeof tb.h === 'number' ? tb.h : 64,
        text: String(tb.text || ''),
        locked: Boolean(tb.locked)
      };
    });
    var tmiPan = {
      x: ch && ch.tmiPan && typeof ch.tmiPan.x === 'number' ? ch.tmiPan.x : 0,
      y: ch && ch.tmiPan && typeof ch.tmiPan.y === 'number' ? ch.tmiPan.y : 0
    };
    var tmiZoom = ch && typeof ch.tmiZoom === 'number' && isFinite(ch.tmiZoom)
      ? Math.max(0.35, Math.min(2.5, ch.tmiZoom))
      : 1;
    var tmiExpanded = Boolean(ch && ch.tmiExpanded);
    var removedTmiAssetIds = [];
    var selectedTmiItemId = null;
    var lockedRevealId = null;

    var backlinks = isEdit ? collectBacklinksForEntity(ch.name, ch.id, 'character') : [];
    var backlinksHtml = isEdit
      ? '<div class="sheet-box">' +
        '  <div class="sheet-box-title"><span>역링크 목록 (@' + Core.escapeHtml(ch.name) + ' 언급 및 연결 문서)</span><span>' + backlinks.length + '건</span></div>' +
        (backlinks.length
          ? '<div class="pin-pop-tags">' +
            backlinks
              .map(function (b) {
                var seekAttr = typeof b.seekSec === 'number' ? ' data-wc-mention-seek="' + b.seekSec + '"' : '';
                return (
                  '<button type="button" class="pin-link-tag" data-wc-mention-type="' +
                  Core.escapeHtml(b.jumpType) +
                  '" data-wc-mention-id="' +
                  Core.escapeHtml(b.jumpId) +
                  '"' +
                  seekAttr +
                  '>[' +
                  Core.escapeHtml(b.badge) +
                  '] ' +
                  Core.escapeHtml(b.title) +
                  '</button>'
                );
              })
              .join('') +
            '</div>'
          : '<div class="form-hint">아직 이 인물을 언급(@' + Core.escapeHtml(ch.name) + ')하거나 연결한 문서가 없습니다.</div>') +
        '</div>'
      : '';

    Core.openModal({
      title: isEdit ? '등장인물 상세 설정 — ' + ch.name : '새 등장인물 등록',
      subtitle: '프로필 이미지 보일 위치 조정 · 양피지 TMI 무한 캔버스(확대/축소·상하좌우 이동) · 텍스트 상자 및 다중 이미지 배치',
      size: 'xl',
      bodyHtml:
        '<form id="form-char-sheet" class="form-stack">' +
        /* ====== 상단 2열 와이어프레임 영역 ====== */
        '  <div class="cs-hero-layout">' +
        /* 좌측: 캐릭터 프로필 이미지 공간 */
        '    <div class="cs-profile-panel">' +
        '      <div style="display:flex;align-items:center;justify-content:space-between;">' +
        '        <span class="form-label" style="color:var(--accent-gold);">캐릭터 프로필 이미지</span>' +
        '        <span style="font-size:10.5px;color:var(--text-muted);">드래그 위치 조정</span>' +
        '      </div>' +
        '      <div class="cs-profile-frame" id="cs-profile-frame">' +
        '        <canvas class="cs-profile-canvas" id="cs-profile-canvas"></canvas>' +
        '        <div class="cs-profile-hint-pill" id="cs-profile-hint">기본 실루엣 · 이미지 첨부 가능</div>' +
        '      </div>' +
        '      <div class="cs-avatar-crop-row">' +
        '        <div class="cs-circle-preview-wrap" id="cs-circle-preview-wrap" title="원형 노드 미리보기 (드래그하여 원 안 위치 조정)">' +
        '          <canvas class="cs-circle-preview-canvas" id="cs-circle-preview-canvas" width="108" height="108"></canvas>' +
        '        </div>' +
        '        <div class="cs-crop-controls">' +
        '          <div class="cs-crop-tabs">' +
        '            <button type="button" class="cs-crop-tab is-active" data-crop-tab="portrait">프로필 칸 위치</button>' +
        '            <button type="button" class="cs-crop-tab" data-crop-tab="circle">원형 노드 위치</button>' +
        '          </div>' +
        '          <div style="display:flex;align-items:center;gap:6px;">' +
        '            <span style="font-size:10.5px;color:var(--text-muted);white-space:nowrap;">확대</span>' +
        '            <input type="range" id="cs-crop-zoom" min="1" max="3.5" step="0.05" value="1" style="width:100%;" />' +
        '          </div>' +
        '        </div>' +
        '      </div>' +
        '      <div style="display:flex;gap:6px;">' +
        '        <button type="button" class="btn btn-sm" id="btn-cs-upload-avatar" style="flex:1 1 auto;">이미지 첨부</button>' +
        '        <button type="button" class="btn btn-ghost btn-sm" id="btn-cs-clear-avatar">초기화</button>' +
        '      </div>' +
        '      <input type="file" id="cs-avatar-file-input" accept="image/*" hidden />' +
        '    </div>' +

        /* 우측: (상단) 이름·나이·한줄요약 + (하단) 자동 확장 TMI 칸 */
        '    <div class="cs-right-stack">' +
        '      <div class="cs-basic-box form-stack">' +
        '        <div class="form-row">' +
        '          <div class="form-group">' +
        '            <label class="form-label" for="cs-name">인물 이름</label>' +
        '            <input type="text" id="cs-name" class="form-input" value="' + Core.escapeHtml(ch ? ch.name : '') + '" placeholder="예: 루시안 클레반트" required />' +
        '          </div>' +
        '          <div class="form-group">' +
        '            <label class="form-label" for="cs-age">나이 / 생몰</label>' +
        '            <input type="text" id="cs-age" class="form-input" value="' + Core.escapeHtml(ch ? ch.age || '' : '') + '" placeholder="예: 24세 / 제3기 412년생" />' +
        '          </div>' +
        '        </div>' +
        '        <div class="form-group">' +
        '          <label class="form-label" for="cs-summary">한 줄 핵심 요약 (노드 호버 / 모바일 1회 탭 툴팁 표시)</label>' +
        '          <input type="text" id="cs-summary" class="form-input" value="' + Core.escapeHtml(ch ? ch.oneLineSummary || '' : '') + '" placeholder="예: 몰락한 북부 변경백가의 마지막 혈통이자 금기 마법 계승자" />' +
        '        </div>' +
        '      </div>' +

        '      <div class="cs-tmi-box is-parchment-tmi-box">' +
        '        <span class="cs-tmi-corner-label" id="cs-tmi-coord-lbl" title="빈 배경 드래그로 상하좌우 이동 · 마우스 휠 또는 버튼으로 확대/축소">TMI · 100% · (0, 0)</span>' +
        '        <div class="cs-tmi-corner-bar">' +
        '          <button type="button" class="btn-xs" id="btn-tmi-add-tbox" title="원하는 위치에 투명 테두리 텍스트 상자 추가">+ 텍스트</button>' +
        '          <button type="button" class="btn-xs" id="btn-tmi-add-images" title="원하는 위치에 이미지 여러 장 추가">+ 이미지</button>' +
        '          <button type="button" class="btn-xs" id="btn-tmi-lock-all" title="배치한 이미지·텍스트 상자 전체 잠금">모두 잠금</button>' +
        '          <button type="button" class="btn-xs" id="btn-tmi-unlock-all" title="전체 잠금 해제">모두 해제</button>' +
        '          <button type="button" class="btn-xs" id="btn-tmi-zoom-out" title="TMI 캔버스 축소">&minus;</button>' +
        '          <button type="button" class="btn-xs" id="btn-tmi-zoom-in" title="TMI 캔버스 확대">+</button>' +
        '          <button type="button" class="btn-xs" id="btn-tmi-reset-pan" title="원점(0, 0) 및 100% 배율로 복귀">원점</button>' +
        '          <button type="button" class="btn-xs" id="btn-tmi-toggle-expand" title="선택사항: TMI 창 세로 보기 영역 확장/기본 전환">' + (tmiExpanded ? '기본 크기' : '칸 확장') + '</button>' +
        '        </div>' +
        '        <input type="file" id="cs-tmi-files-input" accept="image/*" multiple hidden />' +
        '        <div class="cs-tmi-stage is-infinite-canvas is-parchment-tmi' + (tmiExpanded ? ' is-expanded' : '') + '" id="cs-tmi-stage">' +
        '          <div class="cs-tmi-world" id="cs-tmi-world">' +
        '            <textarea id="cs-tmi-text" class="cs-tmi-origin-textarea" placeholder="기본 TMI 메모 (왼쪽 위에서 아래로 작성 · @멘션 가능 · 빈 영역 드래그로 상하좌우 이동 · 마우스 휠로 확대/축소)">' +
        Core.escapeHtml(ch ? ch.tmiText || '' : '') +
        '</textarea>' +
        '            <div id="cs-tmi-tbox-layer"></div>' +
        '            <div id="cs-tmi-img-layer"></div>' +
        '          </div>' +
        '        </div>' +
        '      </div>' +
        '    </div>' +
        '  </div>' +

        /* ====== 하단 전체 폭 영역: 기존 상세 설정 필드 일체 ====== */
        '  <div class="cs-bottom-details-box form-stack">' +
        '    <div class="form-row">' +
        '      <div class="form-group">' +
        '        <label class="form-label">소속 집단 · 단체 (복수 선택 · 최대 4개 표시 후 스크롤)</label>' +
        '        <div id="cs-picker-factions"></div>' +
        '      </div>' +
        '      <div class="form-group">' +
        '        <label class="form-label">계층 / 위계</label>' +
        '        <div id="cs-picker-rank"></div>' +
        '      </div>' +
        '    </div>' +
        '    <div class="form-row">' +
        '      <div class="form-group">' +
        '        <label class="form-label">종족</label>' +
        '        <div id="cs-picker-race"></div>' +
        '      </div>' +
        '      <div class="form-group">' +
        '        <label class="form-label">혈통 / 가문</label>' +
        '        <div id="cs-picker-lineage"></div>' +
        '      </div>' +
        '    </div>' +
        '    <div class="form-group">' +
        '      <label class="form-label">마법 · 능력 체계 분류 (복수 태그 선택)</label>' +
        '      <div id="cs-picker-magic-tags"></div>' +
        '    </div>' +
        '    <div class="form-group">' +
        '      <label class="form-label" for="cs-magic-detail">마법 · 고유 능력 상세 설명</label>' +
        '      <textarea id="cs-magic-detail" class="form-textarea" style="min-height:74px;" placeholder="사용 마법 학파, 제약 조건, 고유 권능 등...">' +
        Core.escapeHtml(ch ? ch.magicSystem || '' : '') +
        '</textarea>' +
        '    </div>' +
        '    <div class="form-group">' +
        '      <label class="form-label" for="cs-bio">작중 행적 및 성격 · 배경 설정</label>' +
        '      <textarea id="cs-bio" class="form-textarea" placeholder="과거 행적, 가치관, 주요 사건 개입 내역 (@이름 형태로 다른 항목과 자동 링크)...">' +
        Core.escapeHtml(ch ? ch.biography || '' : '') +
        '</textarea>' +
        '    </div>' +
        '    <div class="sheet-box">' +
        '      <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-weight:700;font-size:13px;color:var(--text-primary);">' +
        '        <input type="checkbox" id="cs-track-loc"' + (trackLoc ? ' checked' : '') + ' />' +
        '        <span>현재 위치 추적 (지정 캐릭터만 세계 지도 · 세부 지도 핀과 연동)</span>' +
        '      </label>' +
        '      <div id="cs-loc-picker-wrap"' + (trackLoc ? '' : ' hidden') + '>' +
        '        <div id="cs-picker-pin"></div>' +
        '      </div>' +
        '    </div>' +
        '    <div class="form-group">' +
        '      <label class="form-label">원형 노드 테두리 강조 색상</label>' +
        '      <div id="cs-color-row"></div>' +
        '    </div>' +
        backlinksHtml +
        '  </div>' +
        '</form>',
      footerHtml:
        (isEdit
          ? '<button type="button" class="btn btn-danger" id="btn-delete-char" style="margin-right:auto;">인물 삭제</button>'
          : '') +
        '<button type="button" class="btn btn-ghost" data-modal-cancel>취소</button>' +
        '<button type="submit" form="form-char-sheet" class="btn btn-primary">' +
        (isEdit ? '시트 저장' : '인물 생성') +
        '</button>',
      onMount: function (dialog) {
        /* ---------- A. 좌측 프로필 이미지 & 원형 노드 크롭 컨트롤 ---------- */
        var profFrame = dialog.querySelector('#cs-profile-frame');
        var profCanvas = dialog.querySelector('#cs-profile-canvas');
        var profHint = dialog.querySelector('#cs-profile-hint');
        var circWrap = dialog.querySelector('#cs-circle-preview-wrap');
        var circCanvas = dialog.querySelector('#cs-circle-preview-canvas');
        var zoomSlider = dialog.querySelector('#cs-crop-zoom');
        var cropTabBtns = dialog.querySelectorAll('[data-crop-tab]');
        var avatarFileIn = dialog.querySelector('#cs-avatar-file-input');

        var lastProfileSlack = { slackX: 0, slackY: 0 };
        var lastCircleSlack = { slackX: 0, slackY: 0 };

        function getActiveCropObj() {
          return activeCropTarget === 'circle' ? avatarCrop : portraitCrop;
        }

        function syncCropControlsUI() {
          for (var i = 0; i < cropTabBtns.length; i++) {
            var isAct = cropTabBtns[i].getAttribute('data-crop-tab') === activeCropTarget;
            cropTabBtns[i].classList.toggle('is-active', isAct);
          }
          zoomSlider.value = String(getActiveCropObj().zoom);
          zoomSlider.disabled = !loadedProfileImg;
          profFrame.classList.toggle('is-croppable', Boolean(loadedProfileImg));
          circWrap.classList.toggle('is-croppable', Boolean(loadedProfileImg));

          if (!loadedProfileImg) {
            profHint.textContent = '기본 실루엣 · 이미지 첨부 가능';
          } else if (activeCropTarget === 'circle') {
            profHint.textContent = '원형 노드 범위 조정 중 (드래그 이동)';
          } else {
            profHint.textContent = '프로필 보일 위치 조정 (드래그 이동)';
          }
        }

        function drawProfileAndCirclePreviews() {
          if (!profCanvas || !circCanvas) return;
          var pRect = profFrame.getBoundingClientRect();
          var pw = Math.max(180, Math.round(pRect.width || 230));
          var ph = Math.max(200, Math.round(pRect.height || 300));
          var dpr = Math.min(global.devicePixelRatio || 1, 2);

          profCanvas.width = pw * dpr;
          profCanvas.height = ph * dpr;
          var pCtx = profCanvas.getContext('2d');
          pCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
          pCtx.clearRect(0, 0, pw, ph);

          if (loadedProfileImg) {
            if (activeCropTarget === 'circle') {
              /* 큰 창에서 원형 노드 범위를 직관적으로 맞출 수 있도록 원형 가이드 함께 표시 */
              var side = Math.min(pw, ph) * 0.82;
              var sqX = (pw - side) / 2;
              var sqY = (ph - side) / 2;
              pCtx.fillStyle = '#0e1118';
              pCtx.fillRect(0, 0, pw, ph);
              lastProfileSlack = drawCroppedImageToCtx(pCtx, loadedProfileImg, sqX, sqY, side, side, avatarCrop);

              /* 바깥 어두운 마스크 + 골드 원 테두리 */
              pCtx.save();
              pCtx.fillStyle = 'rgba(8, 10, 15, 0.68)';
              pCtx.beginPath();
              pCtx.rect(0, 0, pw, ph);
              pCtx.arc(pw / 2, ph / 2, side / 2, 0, Math.PI * 2, true);
              pCtx.fill();

              pCtx.beginPath();
              pCtx.arc(pw / 2, ph / 2, side / 2, 0, Math.PI * 2);
              pCtx.strokeStyle = selectedColor;
              pCtx.lineWidth = 2.2;
              pCtx.stroke();
              pCtx.restore();
            } else {
              lastProfileSlack = drawCroppedImageToCtx(pCtx, loadedProfileImg, 0, 0, pw, ph, portraitCrop);
            }
          } else {
            drawDefaultPortraitPlaceholder(pCtx, pw / 2, ph / 2, Math.min(pw, ph) * 0.42, false, selectedColor);
          }

          /* 원형 노드 54px 실시간 미리보기 */
          var cCtx = circCanvas.getContext('2d');
          cCtx.clearRect(0, 0, 108, 108);
          cCtx.save();
          cCtx.beginPath();
          cCtx.arc(54, 54, 52, 0, Math.PI * 2);
          cCtx.clip();
          if (loadedProfileImg) {
            lastCircleSlack = drawCroppedImageToCtx(cCtx, loadedProfileImg, 0, 0, 108, 108, avatarCrop);
          } else {
            drawDefaultPortraitPlaceholder(cCtx, 54, 54, 50, false, selectedColor);
          }
          cCtx.restore();
        }

        function setProfileImageFromUrl(dataUrl, resetCrops) {
          if (!dataUrl) {
            loadedProfileImg = null;
            syncCropControlsUI();
            drawProfileAndCirclePreviews();
            return;
          }
          var img = new Image();
          img.onload = function () {
            loadedProfileImg = img;
            if (resetCrops) {
              portraitCrop = { panX: 0.5, panY: 0.22, zoom: 1 };
              avatarCrop = { panX: 0.5, panY: 0.2, zoom: 1.15 };
            }
            syncCropControlsUI();
            drawProfileAndCirclePreviews();
          };
          img.src = dataUrl;
        }

        if (currentAvatarAssetId) {
          Core.assets.get(currentAvatarAssetId).then(function (dataUrl) {
            if (dataUrl) setProfileImageFromUrl(dataUrl, false);
            else drawProfileAndCirclePreviews();
          });
        } else {
          requestAnimationFrame(drawProfileAndCirclePreviews);
        }
        syncCropControlsUI();

        for (var ct = 0; ct < cropTabBtns.length; ct++) {
          cropTabBtns[ct].addEventListener('click', function (ev) {
            activeCropTarget = ev.currentTarget.getAttribute('data-crop-tab') || 'portrait';
            syncCropControlsUI();
            drawProfileAndCirclePreviews();
          });
        }

        zoomSlider.addEventListener('input', function () {
          if (!loadedProfileImg) return;
          getActiveCropObj().zoom = parseFloat(zoomSlider.value) || 1;
          drawProfileAndCirclePreviews();
        });

        /* 프로필 프레임 드래그로 보일 부분 위치 조정 */
        function bindCropDrag(el, forceCircleTarget) {
          var dragging = false;
          var startX = 0;
          var startY = 0;
          var startPan = { x: 0.5, y: 0.25 };

          el.addEventListener('pointerdown', function (ev) {
            if (!loadedProfileImg) return;
            ev.preventDefault();
            try { el.setPointerCapture(ev.pointerId); } catch (_e) {}
            if (forceCircleTarget && activeCropTarget !== 'circle') {
              activeCropTarget = 'circle';
              syncCropControlsUI();
              drawProfileAndCirclePreviews();
            }
            dragging = true;
            startX = ev.clientX;
            startY = ev.clientY;
            var cObj = forceCircleTarget ? avatarCrop : getActiveCropObj();
            startPan = { x: cObj.panX, y: cObj.panY };
          });

          el.addEventListener('pointermove', function (ev) {
            if (!dragging || !loadedProfileImg) return;
            var dx = ev.clientX - startX;
            var dy = ev.clientY - startY;
            var cObj = forceCircleTarget ? avatarCrop : getActiveCropObj();
            var slack = forceCircleTarget ? lastCircleSlack : lastProfileSlack;
            var effSlackX = Math.max(40, slack.slackX);
            var effSlackY = Math.max(40, slack.slackY);
            if (slack.slackX > 0.5) {
              cObj.panX = Math.max(0, Math.min(1, startPan.x - dx / effSlackX));
            }
            if (slack.slackY > 0.5) {
              cObj.panY = Math.max(0, Math.min(1, startPan.y - dy / effSlackY));
            }
            drawProfileAndCirclePreviews();
          });

          function stopDrag() {
            dragging = false;
          }
          el.addEventListener('pointerup', stopDrag);
          el.addEventListener('pointercancel', stopDrag);
        }

        bindCropDrag(profFrame, false);
        bindCropDrag(circWrap, true);

        profFrame.addEventListener(
          'wheel',
          function (ev) {
            if (!loadedProfileImg) return;
            ev.preventDefault();
            var cObj = getActiveCropObj();
            var delta = ev.deltaY < 0 ? 0.1 : -0.1;
            cObj.zoom = Math.max(1, Math.min(3.5, Number((cObj.zoom + delta).toFixed(2))));
            zoomSlider.value = String(cObj.zoom);
            drawProfileAndCirclePreviews();
          },
          { passive: false }
        );

        dialog.querySelector('#btn-cs-upload-avatar').addEventListener('click', function () {
          avatarFileIn.value = '';
          avatarFileIn.click();
        });

        avatarFileIn.addEventListener('change', function (e) {
          var f = e.target.files && e.target.files[0];
          if (!f) return;
          var rdr = new FileReader();
          rdr.onload = function (ev) {
            pendingNewAvatarDataUrl = String(ev.target.result || '');
            avatarRemoved = false;
            setProfileImageFromUrl(pendingNewAvatarDataUrl, true);
          };
          rdr.readAsDataURL(f);
        });

        dialog.querySelector('#btn-cs-clear-avatar').addEventListener('click', function () {
          pendingNewAvatarDataUrl = null;
          avatarRemoved = true;
          loadedProfileImg = null;
          syncCropControlsUI();
          drawProfileAndCirclePreviews();
        });

        /* ---------- B. 우측 중단: 양피지 TMI 무한 캔버스(확대/축소 · 상하좌우 패닝) · PowerPoint 텍스트 상자 · 다중 이미지 ---------- */
        var MIN_TMI_ZOOM = 0.35;
        var MAX_TMI_ZOOM = 2.5;
        var tmiStage = dialog.querySelector('#cs-tmi-stage');
        var tmiWorld = dialog.querySelector('#cs-tmi-world');
        var tmiCoordLbl = dialog.querySelector('#cs-tmi-coord-lbl');
        var tmiTextarea = dialog.querySelector('#cs-tmi-text');
        var tmiTboxLayer = dialog.querySelector('#cs-tmi-tbox-layer');
        var tmiImgLayer = dialog.querySelector('#cs-tmi-img-layer');
        var tmiFilesInput = dialog.querySelector('#cs-tmi-files-input');
        var tmiExpandBtn = dialog.querySelector('#btn-tmi-toggle-expand');

        function applyTmiTransformVisuals() {
          if (!tmiStage || !tmiWorld) return;
          var px = Number(tmiPan.x.toFixed(1));
          var py = Number(tmiPan.y.toFixed(1));
          var zm = Number(tmiZoom.toFixed(4));
          tmiWorld.style.transform = 'translate3d(' + px + 'px, ' + py + 'px, 0) scale(' + zm + ')';
          var gridStep = Math.max(7, 18 * zm);
          tmiStage.style.backgroundSize = gridStep.toFixed(2) + 'px ' + gridStep.toFixed(2) + 'px';
          tmiStage.style.backgroundPosition = px + 'px ' + py + 'px';
          if (tmiCoordLbl) {
            var pct = Math.round(zm * 100);
            var wx = Math.round(-tmiPan.x / zm);
            var wy = Math.round(-tmiPan.y / zm);
            tmiCoordLbl.textContent = 'TMI · ' + pct + '% · (' + wx + ', ' + wy + ')';
          }
        }

        function zoomTmiAt(targetZoom, localX, localY) {
          var clamped = Math.max(MIN_TMI_ZOOM, Math.min(MAX_TMI_ZOOM, targetZoom));
          if (Math.abs(clamped - tmiZoom) < 0.0005) return;
          var worldX = (localX - tmiPan.x) / tmiZoom;
          var worldY = (localY - tmiPan.y) / tmiZoom;
          tmiZoom = clamped;
          tmiPan.x = localX - worldX * tmiZoom;
          tmiPan.y = localY - worldY * tmiZoom;
          applyTmiTransformVisuals();
        }

        function syncOriginTextareaHeight() {
          if (!tmiTextarea) return;
          tmiTextarea.style.height = 'auto';
          var nextH = Math.max(116, tmiTextarea.scrollHeight + 8);
          tmiTextarea.style.height = nextH + 'px';
        }

        /* DOM 재생성 없이 선택/잠금해제 표시 클래스만 즉시 토글 (입력 중 커서 보존) */
        function syncTmiSelectionVisuals() {
          var tEls = tmiTboxLayer.querySelectorAll('[data-ppt-box-id]');
          for (var i = 0; i < tEls.length; i++) {
            var bid = tEls[i].getAttribute('data-ppt-box-id');
            var isLocked = tEls[i].classList.contains('is-locked');
            tEls[i].classList.toggle('is-selected', !isLocked && selectedTmiItemId === bid);
            tEls[i].classList.toggle('is-unlock-revealed', isLocked && lockedRevealId === bid);
          }
          var iEls = tmiImgLayer.querySelectorAll('[data-ppt-img-id]');
          for (var j = 0; j < iEls.length; j++) {
            var iid = iEls[j].getAttribute('data-ppt-img-id');
            var imgLocked = iEls[j].classList.contains('is-locked');
            iEls[j].classList.toggle('is-selected', !imgLocked && selectedTmiItemId === iid);
            iEls[j].classList.toggle('is-unlock-revealed', imgLocked && lockedRevealId === iid);
          }
        }

        function bindLockedPanOrReveal(wrapEl, itemId) {
          wrapEl.addEventListener('pointerdown', function (ev) {
            if (ev.button !== undefined && ev.button !== 0 && ev.button !== 1) return;
            ev.preventDefault();
            ev.stopPropagation();
            try { wrapEl.setPointerCapture(ev.pointerId); } catch (_e) {}

            var sX = ev.clientX;
            var sY = ev.clientY;
            var basePanX = tmiPan.x;
            var basePanY = tmiPan.y;
            var moved = false;

            function onMove(mev) {
              var dx = mev.clientX - sX;
              var dy = mev.clientY - sY;
              if (!moved && Math.hypot(dx, dy) > 5) {
                moved = true;
                tmiStage.classList.add('is-panning-tmi');
              }
              if (moved) {
                tmiPan.x = basePanX + dx;
                tmiPan.y = basePanY + dy;
                applyTmiTransformVisuals();
              }
            }

            function onUp() {
              tmiStage.classList.remove('is-panning-tmi');
              wrapEl.removeEventListener('pointermove', onMove);
              wrapEl.removeEventListener('pointerup', onUp);
              wrapEl.removeEventListener('pointercancel', onUp);
              if (!moved) {
                selectedTmiItemId = null;
                lockedRevealId = lockedRevealId === itemId ? null : itemId;
                syncTmiSelectionVisuals();
              }
            }

            wrapEl.addEventListener('pointermove', onMove);
            wrapEl.addEventListener('pointerup', onUp);
            wrapEl.addEventListener('pointercancel', onUp);
          });
        }

        function renderTmiTextBoxes(focusBoxId) {
          if (!tmiTboxLayer) return;
          tmiTboxLayer.innerHTML = '';

          workingTmiTextBoxes.forEach(function (box) {
            var wrap = document.createElement('div');
            wrap.setAttribute('data-ppt-box-id', box.id);
            wrap.className =
              'ppt-tbox-item is-on-parchment' +
              (box.locked ? ' is-locked' : '') +
              (!box.locked && selectedTmiItemId === box.id ? ' is-selected' : '') +
              (box.locked && lockedRevealId === box.id ? ' is-unlock-revealed' : '');
            wrap.style.left = Math.round(box.x) + 'px';
            wrap.style.top = Math.round(box.y) + 'px';
            wrap.style.width = Math.round(box.w) + 'px';
            wrap.style.height = Math.round(box.h) + 'px';

            var topRightBar = document.createElement('div');
            topRightBar.className = 'ppt-floating-actions';

            if (box.locked) {
              var unlockBtn = document.createElement('button');
              unlockBtn.type = 'button';
              unlockBtn.className = 'ppt-action-btn';
              unlockBtn.textContent = '해제';
              unlockBtn.addEventListener('pointerdown', function (ev) { ev.stopPropagation(); });
              unlockBtn.addEventListener('click', function (ev) {
                ev.stopPropagation();
                box.locked = false;
                lockedRevealId = null;
                selectedTmiItemId = box.id;
                renderTmiTextBoxes(box.id);
              });
              topRightBar.appendChild(unlockBtn);
            } else {
              var lockBtn = document.createElement('button');
              lockBtn.type = 'button';
              lockBtn.className = 'ppt-action-btn';
              lockBtn.textContent = '잠금';
              lockBtn.addEventListener('pointerdown', function (ev) { ev.stopPropagation(); });
              lockBtn.addEventListener('click', function (ev) {
                ev.stopPropagation();
                box.locked = true;
                selectedTmiItemId = null;
                lockedRevealId = null;
                renderTmiTextBoxes(null);
              });
              topRightBar.appendChild(lockBtn);

              var delBtn = document.createElement('button');
              delBtn.type = 'button';
              delBtn.className = 'ppt-action-btn is-del';
              delBtn.textContent = '삭제';
              delBtn.addEventListener('pointerdown', function (ev) { ev.stopPropagation(); });
              delBtn.addEventListener('click', function (ev) {
                ev.stopPropagation();
                workingTmiTextBoxes = workingTmiTextBoxes.filter(function (x) { return x.id !== box.id; });
                if (selectedTmiItemId === box.id) selectedTmiItemId = null;
                renderTmiTextBoxes(null);
              });
              topRightBar.appendChild(delBtn);
            }
            wrap.appendChild(topRightBar);

            var ta = document.createElement('textarea');
            ta.className = 'ppt-tbox-textarea';
            ta.placeholder = '텍스트 입력 (@멘션 가능)...';
            ta.value = box.text || '';
            ta.readOnly = Boolean(box.locked);

            if (box.locked) {
              bindLockedPanOrReveal(wrap, box.id);
            } else {
              ta.addEventListener('pointerdown', function (ev) {
                ev.stopPropagation();
                selectedTmiItemId = box.id;
                lockedRevealId = null;
                syncTmiSelectionVisuals();
              });
              ta.addEventListener('focus', function () {
                selectedTmiItemId = box.id;
                lockedRevealId = null;
                syncTmiSelectionVisuals();
              });
              ta.addEventListener('input', function () {
                box.text = ta.value;
                if (ta.scrollHeight > wrap.clientHeight + 2) {
                  box.h = ta.scrollHeight + 6;
                  wrap.style.height = Math.round(box.h) + 'px';
                }
              });

              ['top', 'bottom', 'left', 'right'].forEach(function (edge) {
                var edgeEl = document.createElement('div');
                edgeEl.className = 'ppt-edge-drag is-' + edge;
                edgeEl.title = '테두리를 드래그하여 이동';
                edgeEl.addEventListener('pointerdown', function (ev) {
                  ev.preventDefault();
                  ev.stopPropagation();
                  selectedTmiItemId = box.id;
                  lockedRevealId = null;
                  syncTmiSelectionVisuals();
                  try { edgeEl.setPointerCapture(ev.pointerId); } catch (_e) {}

                  var sX = ev.clientX;
                  var sY = ev.clientY;
                  var origX = box.x;
                  var origY = box.y;

                  function onMove(mev) {
                    box.x = origX + (mev.clientX - sX) / tmiZoom;
                    box.y = origY + (mev.clientY - sY) / tmiZoom;
                    wrap.style.left = Math.round(box.x) + 'px';
                    wrap.style.top = Math.round(box.y) + 'px';
                  }
                  function onUp() {
                    edgeEl.removeEventListener('pointermove', onMove);
                    edgeEl.removeEventListener('pointerup', onUp);
                    edgeEl.removeEventListener('pointercancel', onUp);
                  }
                  edgeEl.addEventListener('pointermove', onMove);
                  edgeEl.addEventListener('pointerup', onUp);
                  edgeEl.addEventListener('pointercancel', onUp);
                });
                wrap.appendChild(edgeEl);
              });

              var resizeHandle = document.createElement('div');
              resizeHandle.className = 'tmi-img-resize-handle ppt-resize-dot';
              resizeHandle.title = '드래그하여 가로·세로 크기 늘리기/줄이기';
              resizeHandle.addEventListener('pointerdown', function (ev) {
                ev.preventDefault();
                ev.stopPropagation();
                selectedTmiItemId = box.id;
                lockedRevealId = null;
                syncTmiSelectionVisuals();
                try { resizeHandle.setPointerCapture(ev.pointerId); } catch (_e) {}

                var sX = ev.clientX;
                var sY = ev.clientY;
                var origW = box.w;
                var origH = box.h;

                function onRMove(mev) {
                  box.w = Math.max(80, origW + (mev.clientX - sX) / tmiZoom);
                  box.h = Math.max(28, origH + (mev.clientY - sY) / tmiZoom);
                  wrap.style.width = Math.round(box.w) + 'px';
                  wrap.style.height = Math.round(box.h) + 'px';
                }
                function onRUp() {
                  resizeHandle.removeEventListener('pointermove', onRMove);
                  resizeHandle.removeEventListener('pointerup', onRUp);
                  resizeHandle.removeEventListener('pointercancel', onRUp);
                }
                resizeHandle.addEventListener('pointermove', onRMove);
                resizeHandle.addEventListener('pointerup', onRUp);
                resizeHandle.addEventListener('pointercancel', onRUp);
              });
              wrap.appendChild(resizeHandle);
            }

            wrap.appendChild(ta);
            tmiTboxLayer.appendChild(wrap);

            if (focusBoxId && focusBoxId === box.id && !box.locked) {
              requestAnimationFrame(function () {
                ta.focus();
              });
            }
          });
        }

        function renderTmiImages() {
          tmiImgLayer.innerHTML = '';
          workingTmiImages.forEach(function (item) {
            var wrap = document.createElement('div');
            wrap.setAttribute('data-ppt-img-id', item.id);
            wrap.className =
              'tmi-img-item is-ppt-img' +
              (item.locked ? ' is-locked' : '') +
              (!item.locked && selectedTmiItemId === item.id ? ' is-selected' : '') +
              (item.locked && lockedRevealId === item.id ? ' is-unlock-revealed' : '');
            wrap.style.left = Math.round(item.x) + 'px';
            wrap.style.top = Math.round(item.y) + 'px';
            wrap.style.width = Math.round(item.w) + 'px';
            wrap.style.height = Math.round(item.h) + 'px';

            var imgEl = document.createElement('img');
            imgEl.alt = 'TMI 첨부 이미지';
            if (item.dataUrl) {
              imgEl.src = item.dataUrl;
            } else if (item.assetId) {
              Core.assets.get(item.assetId).then(function (url) {
                if (url) {
                  item.dataUrl = url;
                  imgEl.src = url;
                }
              });
            }
            wrap.appendChild(imgEl);

            var ctrls = document.createElement('div');
            ctrls.className = 'ppt-floating-actions';

            if (item.locked) {
              var unlockBtn = document.createElement('button');
              unlockBtn.type = 'button';
              unlockBtn.className = 'ppt-action-btn';
              unlockBtn.textContent = '해제';
              unlockBtn.addEventListener('pointerdown', function (ev) { ev.stopPropagation(); });
              unlockBtn.addEventListener('click', function (ev) {
                ev.stopPropagation();
                item.locked = false;
                lockedRevealId = null;
                selectedTmiItemId = item.id;
                renderTmiImages();
              });
              ctrls.appendChild(unlockBtn);
            } else {
              var lockBtn = document.createElement('button');
              lockBtn.type = 'button';
              lockBtn.className = 'ppt-action-btn';
              lockBtn.textContent = '잠금';
              lockBtn.addEventListener('pointerdown', function (ev) { ev.stopPropagation(); });
              lockBtn.addEventListener('click', function (ev) {
                ev.stopPropagation();
                item.locked = true;
                selectedTmiItemId = null;
                lockedRevealId = null;
                renderTmiImages();
              });
              ctrls.appendChild(lockBtn);

              var delBtn = document.createElement('button');
              delBtn.type = 'button';
              delBtn.className = 'ppt-action-btn is-del';
              delBtn.textContent = '삭제';
              delBtn.addEventListener('pointerdown', function (ev) { ev.stopPropagation(); });
              delBtn.addEventListener('click', function (ev) {
                ev.stopPropagation();
                if (item.assetId) removedTmiAssetIds.push(item.assetId);
                workingTmiImages = workingTmiImages.filter(function (x) { return x.id !== item.id; });
                if (selectedTmiItemId === item.id) selectedTmiItemId = null;
                renderTmiImages();
              });
              ctrls.appendChild(delBtn);
            }
            wrap.appendChild(ctrls);

            if (item.locked) {
              bindLockedPanOrReveal(wrap, item.id);
            } else {
              var resizeHandle = document.createElement('div');
              resizeHandle.className = 'tmi-img-resize-handle ppt-resize-dot';
              resizeHandle.title = '드래그하여 이미지 크기 조절 (Shift: 비율 자유 조절)';
              wrap.appendChild(resizeHandle);

              wrap.addEventListener('pointerdown', function (ev) {
                if (ev.target === resizeHandle) return;
                ev.preventDefault();
                ev.stopPropagation();
                selectedTmiItemId = item.id;
                lockedRevealId = null;
                syncTmiSelectionVisuals();
                try { wrap.setPointerCapture(ev.pointerId); } catch (_e) {}

                var sX = ev.clientX;
                var sY = ev.clientY;
                var origX = item.x;
                var origY = item.y;

                function onMove(mev) {
                  item.x = origX + (mev.clientX - sX) / tmiZoom;
                  item.y = origY + (mev.clientY - sY) / tmiZoom;
                  wrap.style.left = Math.round(item.x) + 'px';
                  wrap.style.top = Math.round(item.y) + 'px';
                }

                function onUp() {
                  wrap.removeEventListener('pointermove', onMove);
                  wrap.removeEventListener('pointerup', onUp);
                  wrap.removeEventListener('pointercancel', onUp);
                }

                wrap.addEventListener('pointermove', onMove);
                wrap.addEventListener('pointerup', onUp);
                wrap.addEventListener('pointercancel', onUp);
              });

              resizeHandle.addEventListener('pointerdown', function (ev) {
                ev.preventDefault();
                ev.stopPropagation();
                selectedTmiItemId = item.id;
                lockedRevealId = null;
                syncTmiSelectionVisuals();
                try { resizeHandle.setPointerCapture(ev.pointerId); } catch (_e) {}

                var sX = ev.clientX;
                var sY = ev.clientY;
                var origW = item.w;
                var origH = item.h;

                function onResizeMove(mev) {
                  var nextW = Math.max(56, origW + (mev.clientX - sX) / tmiZoom);
                  var nextH = mev.shiftKey
                    ? Math.max(40, origH + (mev.clientY - sY) / tmiZoom)
                    : Math.max(40, nextW / (item.aspect || 1));
                  item.w = nextW;
                  item.h = nextH;
                  wrap.style.width = Math.round(item.w) + 'px';
                  wrap.style.height = Math.round(item.h) + 'px';
                }

                function onResizeUp() {
                  resizeHandle.removeEventListener('pointermove', onResizeMove);
                  resizeHandle.removeEventListener('pointerup', onResizeUp);
                  resizeHandle.removeEventListener('pointercancel', onResizeUp);
                }

                resizeHandle.addEventListener('pointermove', onResizeMove);
                resizeHandle.addEventListener('pointerup', onResizeUp);
                resizeHandle.addEventListener('pointercancel', onResizeUp);
              });
            }

            tmiImgLayer.appendChild(wrap);
          });
        }

        function addTmiImageFiles(fileList) {
          if (!fileList || !fileList.length) return;
          var stageW = tmiStage.clientWidth || 460;
          var stageH = tmiStage.clientHeight || 318;
          Array.prototype.forEach.call(fileList, function (file, idx) {
            if (!file.type || file.type.indexOf('image/') !== 0) return;
            var rdr = new FileReader();
            rdr.onload = function (ev) {
              var dataUrl = String(ev.target.result || '');
              var probe = new Image();
              probe.onload = function () {
                var aspect = (probe.naturalWidth || 1) / (probe.naturalHeight || 1);
                var initW = Math.min(180, Math.max(90, (stageW / tmiZoom) * 0.34));
                var initH = Math.round(initW / aspect);
                var offsetStep = (workingTmiImages.length + idx) % 5;
                var viewWorldX = -tmiPan.x / tmiZoom;
                var viewWorldY = -tmiPan.y / tmiZoom;
                var spawnX = Math.round(viewWorldX + Math.max(24, (stageW / tmiZoom - initW) * 0.52) + offsetStep * 18);
                var spawnY = Math.round(viewWorldY + Math.max(32, (stageH / tmiZoom - initH) * 0.36) + offsetStep * 18);
                var newImgObj = {
                  id: Core.uid('timg'),
                  assetId: null,
                  dataUrl: dataUrl,
                  x: spawnX,
                  y: spawnY,
                  w: Math.round(initW),
                  h: Math.round(initH),
                  aspect: aspect,
                  locked: false
                };
                workingTmiImages.push(newImgObj);
                selectedTmiItemId = newImgObj.id;
                lockedRevealId = null;
                renderTmiImages();
              };
              probe.src = dataUrl;
            };
            rdr.readAsDataURL(file);
          });
        }

        /* 모달 내 다른 곳 클릭 시 텍스트 상자 선택 해제 -> 투명화 */
        dialog.addEventListener('pointerdown', function (ev) {
          if (ev.target && ev.target.closest && ev.target.closest('[data-ppt-box-id], [data-ppt-img-id]')) {
            return;
          }
          if (selectedTmiItemId || lockedRevealId) {
            selectedTmiItemId = null;
            lockedRevealId = null;
            syncTmiSelectionVisuals();
          }
        });

        tmiTextarea.addEventListener('pointerdown', function (ev) {
          ev.stopPropagation();
          if (selectedTmiItemId || lockedRevealId) {
            selectedTmiItemId = null;
            lockedRevealId = null;
            syncTmiSelectionVisuals();
          }
        });
        tmiTextarea.addEventListener('input', syncOriginTextareaHeight);

        /* 마우스 휠 확대·축소 */
        tmiStage.addEventListener(
          'wheel',
          function (ev) {
            var tgt = ev.target;
            if (
              tgt &&
              tgt.tagName === 'TEXTAREA' &&
              !ev.ctrlKey &&
              tgt.scrollHeight > tgt.clientHeight + 4
            ) {
              return;
            }
            ev.preventDefault();
            ev.stopPropagation();
            var rect = tmiStage.getBoundingClientRect();
            var localX = ev.clientX - rect.left;
            var localY = ev.clientY - rect.top;
            var factor = ev.deltaY < 0 ? 1.12 : 1 / 1.12;
            zoomTmiAt(tmiZoom * factor, localX, localY);
          },
          { passive: false }
        );

        /* 무한 캔버스 1손가락/마우스 드래그 패닝 + 2손가락 핀치 확대·축소 */
        var activeTmiPointers = new Map();
        var pinchPrevDist = 0;
        var pinchPrevMid = null;
        var singlePanBase = null;

        tmiStage.addEventListener('pointerdown', function (ev) {
          if (ev.button !== undefined && ev.button !== 0 && ev.button !== 1) return;
          ev.preventDefault();
          selectedTmiItemId = null;
          lockedRevealId = null;
          syncTmiSelectionVisuals();

          activeTmiPointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
          try { tmiStage.setPointerCapture(ev.pointerId); } catch (_e) {}

          if (activeTmiPointers.size === 1) {
            tmiStage.classList.add('is-panning-tmi');
            singlePanBase = {
              startX: ev.clientX,
              startY: ev.clientY,
              panX: tmiPan.x,
              panY: tmiPan.y
            };
            pinchPrevDist = 0;
            pinchPrevMid = null;
          } else if (activeTmiPointers.size === 2) {
            var pts = Array.from(activeTmiPointers.values());
            pinchPrevDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
            pinchPrevMid = { x: (pts[0].x + pts[1].x) * 0.5, y: (pts[0].y + pts[1].y) * 0.5 };
            singlePanBase = null;
          }
        });

        tmiStage.addEventListener('pointermove', function (ev) {
          if (!activeTmiPointers.has(ev.pointerId)) return;
          activeTmiPointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });

          if (activeTmiPointers.size === 1 && singlePanBase) {
            tmiPan.x = singlePanBase.panX + (ev.clientX - singlePanBase.startX);
            tmiPan.y = singlePanBase.panY + (ev.clientY - singlePanBase.startY);
            applyTmiTransformVisuals();
          } else if (activeTmiPointers.size === 2) {
            var pts = Array.from(activeTmiPointers.values());
            var dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
            var mid = { x: (pts[0].x + pts[1].x) * 0.5, y: (pts[0].y + pts[1].y) * 0.5 };
            if (pinchPrevDist > 8 && pinchPrevMid) {
              var rect = tmiStage.getBoundingClientRect();
              tmiPan.x += mid.x - pinchPrevMid.x;
              tmiPan.y += mid.y - pinchPrevMid.y;
              var scaleRatio = dist / pinchPrevDist;
              zoomTmiAt(tmiZoom * scaleRatio, mid.x - rect.left, mid.y - rect.top);
            }
            pinchPrevDist = dist;
            pinchPrevMid = mid;
          }
        });

        function onStagePointerEnd(ev) {
          if (!activeTmiPointers.has(ev.pointerId)) return;
          activeTmiPointers.delete(ev.pointerId);
          if (activeTmiPointers.size === 1) {
            var rem = Array.from(activeTmiPointers.values())[0];
            singlePanBase = {
              startX: rem.x,
              startY: rem.y,
              panX: tmiPan.x,
              panY: tmiPan.y
            };
            pinchPrevDist = 0;
            pinchPrevMid = null;
          } else if (activeTmiPointers.size === 0) {
            tmiStage.classList.remove('is-panning-tmi');
            singlePanBase = null;
            pinchPrevDist = 0;
            pinchPrevMid = null;
          }
        }

        tmiStage.addEventListener('pointerup', onStagePointerEnd);
        tmiStage.addEventListener('pointercancel', onStagePointerEnd);

        /* TMI 칸 내 클립보드 이미지 붙여넣기(Ctrl+V) 지원 */
        tmiStage.addEventListener('paste', function (ev) {
          var items = ev.clipboardData && ev.clipboardData.items;
          if (!items) return;
          var imgFiles = [];
          for (var i = 0; i < items.length; i++) {
            if (items[i].type && items[i].type.indexOf('image/') === 0) {
              var blob = items[i].getAsFile();
              if (blob) imgFiles.push(blob);
            }
          }
          if (imgFiles.length > 0) {
            ev.preventDefault();
            addTmiImageFiles(imgFiles);
          }
        });

        dialog.querySelector('#btn-tmi-add-tbox').addEventListener('click', function () {
          var stageW = tmiStage.clientWidth || 460;
          var stageH = tmiStage.clientHeight || 318;
          var step = workingTmiTextBoxes.length % 5;
          var viewWorldX = -tmiPan.x / tmiZoom;
          var viewWorldY = -tmiPan.y / tmiZoom;
          var newBox = {
            id: Core.uid('ttbx'),
            x: Math.round(viewWorldX + Math.max(30, (stageW / tmiZoom) * 0.32) + step * 18),
            y: Math.round(viewWorldY + Math.max(38, (stageH / tmiZoom) * 0.28) + step * 18),
            w: 220,
            h: 64,
            text: '',
            locked: false
          };
          workingTmiTextBoxes.push(newBox);
          selectedTmiItemId = newBox.id;
          lockedRevealId = null;
          renderTmiTextBoxes(newBox.id);
        });

        dialog.querySelector('#btn-tmi-add-images').addEventListener('click', function () {
          tmiFilesInput.value = '';
          tmiFilesInput.click();
        });

        tmiFilesInput.addEventListener('change', function (e) {
          addTmiImageFiles(e.target.files);
        });

        dialog.querySelector('#btn-tmi-lock-all').addEventListener('click', function () {
          workingTmiImages.forEach(function (it) { it.locked = true; });
          workingTmiTextBoxes.forEach(function (tb) { tb.locked = true; });
          selectedTmiItemId = null;
          lockedRevealId = null;
          renderTmiImages();
          renderTmiTextBoxes(null);
        });

        dialog.querySelector('#btn-tmi-unlock-all').addEventListener('click', function () {
          workingTmiImages.forEach(function (it) { it.locked = false; });
          workingTmiTextBoxes.forEach(function (tb) { tb.locked = false; });
          lockedRevealId = null;
          renderTmiImages();
          renderTmiTextBoxes(null);
        });

        dialog.querySelector('#btn-tmi-zoom-out').addEventListener('click', function () {
          var cx = (tmiStage.clientWidth || 460) * 0.5;
          var cy = (tmiStage.clientHeight || 318) * 0.5;
          zoomTmiAt(tmiZoom / 1.2, cx, cy);
        });

        dialog.querySelector('#btn-tmi-zoom-in').addEventListener('click', function () {
          var cx = (tmiStage.clientWidth || 460) * 0.5;
          var cy = (tmiStage.clientHeight || 318) * 0.5;
          zoomTmiAt(tmiZoom * 1.2, cx, cy);
        });

        dialog.querySelector('#btn-tmi-reset-pan').addEventListener('click', function () {
          tmiPan.x = 0;
          tmiPan.y = 0;
          tmiZoom = 1;
          applyTmiTransformVisuals();
        });

        tmiExpandBtn.addEventListener('click', function () {
          tmiExpanded = !tmiExpanded;
          tmiStage.classList.toggle('is-expanded', tmiExpanded);
          tmiExpandBtn.textContent = tmiExpanded ? '기본 크기' : '칸 확장';
        });

        applyTmiTransformVisuals();
        renderTmiTextBoxes(null);
        renderTmiImages();
        requestAnimationFrame(syncOriginTextareaHeight);

        /* ---------- C. 하단 상세 필드 (SmartPicker 및 기타 설정) ---------- */
        var facPicker = Core.mountSmartPicker(dialog.querySelector('#cs-picker-factions'), {
          multiple: true,
          entityLabel: '단체',
          selected: ch && Array.isArray(ch.factionIds) ? ch.factionIds : [],
          placeholder: '기존 단체 검색 또는 새 단체명 입력...',
          getItems: function () {
            return d.factions.map(function (f) {
              return { id: f.id, label: f.name, sublabel: f.rank || '단체', color: f.color };
            });
          },
          onCreate: function (newName) {
            var nf = {
              id: Core.uid('fac'),
              name: newName,
              rank: '',
              oneLineSummary: '',
              leader: '',
              ideology: '',
              history: '',
              color: '#6fa3eb',
              nodeX: Number((0.3 + Math.random() * 0.4).toFixed(4)),
              nodeY: Number((0.3 + Math.random() * 0.4).toFixed(4))
            };
            d.factions.push(nf);
            Core.save();
            return { id: nf.id, label: nf.name, sublabel: '신규 단체', color: nf.color };
          }
        });

        var rankPicker = Core.mountSmartPicker(dialog.querySelector('#cs-picker-rank'), {
          multiple: false,
          entityLabel: '계층/위계',
          selected: ch && ch.rank ? [ch.rank] : [],
          placeholder: '위계 검색 또는 새 위계 입력...',
          getItems: function () {
            return Core.collectUniqueValues(d.characters, 'rank', ['왕족/황족', '대귀족', '기사단장', '대마도사', '평민', '이단심문관']).map(function (v) {
              return { id: v, label: v };
            });
          }
        });

        var racePicker = Core.mountSmartPicker(dialog.querySelector('#cs-picker-race'), {
          multiple: false,
          entityLabel: '종족',
          selected: ch && ch.race ? [ch.race] : [],
          placeholder: '종족 검색 또는 새 종족 입력...',
          getItems: function () {
            return Core.collectUniqueValues(d.characters, 'race', ['인간', '엘프', '인어', '수인', '드워프', '용족']).map(function (v) {
              return { id: v, label: v };
            });
          }
        });

        var lineagePicker = Core.mountSmartPicker(dialog.querySelector('#cs-picker-lineage'), {
          multiple: false,
          entityLabel: '혈통/가문',
          selected: ch && ch.lineage ? [ch.lineage] : [],
          placeholder: '혈통·가문 검색 또는 새로 입력...',
          getItems: function () {
            return Core.collectUniqueValues(d.characters, 'lineage', []).map(function (v) {
              return { id: v, label: v };
            });
          }
        });

        var magicTagsPicker = Core.mountSmartPicker(dialog.querySelector('#cs-picker-magic-tags'), {
          multiple: true,
          entityLabel: '능력 체계',
          selected: ch && Array.isArray(ch.magicTags) ? ch.magicTags : [],
          placeholder: '마법·능력 체계 검색 또는 새로 입력...',
          getItems: function () {
            return Core.collectUniqueValues(d.characters, 'magicTags', ['원소 마법', '성좌/신성력', '고대 룬어', '오러/검기', '정령술', '연금술']).map(function (v) {
              return { id: v, label: v };
            });
          }
        });

        var pinPicker = Core.mountSmartPicker(dialog.querySelector('#cs-picker-pin'), {
          multiple: false,
          entityLabel: '지도 거점 핀',
          selected: ch && ch.currentPinId ? [ch.currentPinId] : [],
          placeholder: '세계 지도 · 하위 지도 거점 검색 또는 새 거점 생성...',
          getItems: function () {
            return (d.pins || []).map(function (p) {
              return { id: p.id, label: p.name, sublabel: getMapPathLabel(p.mapId) };
            });
          },
          onCreate: function (newPinName) {
            var np = {
              id: Core.uid('pin'),
              mapId: 'root',
              type: 'landmark',
              targetMapId: null,
              x: Number((0.35 + Math.random() * 0.3).toFixed(4)),
              y: Number((0.35 + Math.random() * 0.3).toFixed(4)),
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
            return { id: np.id, label: np.name, sublabel: '세계 지도 (신규)' };
          }
        });

        var trackChk = dialog.querySelector('#cs-track-loc');
        var locWrap = dialog.querySelector('#cs-loc-picker-wrap');
        trackChk.addEventListener('change', function () {
          locWrap.hidden = !trackChk.checked;
        });

        var colorRow = dialog.querySelector('#cs-color-row');
        Core.mountColorPicker(colorRow, {
          value: selectedColor,
          onChange: function (hex) {
            selectedColor = hex;
            drawProfileAndCirclePreviews();
          }
        });

        var blBtns = dialog.querySelectorAll('[data-bl-type]');
        for (var bi = 0; bi < blBtns.length; bi++) {
          blBtns[bi].addEventListener('click', function (ev) {
            var bType = ev.currentTarget.getAttribute('data-bl-type');
            var bId = ev.currentTarget.getAttribute('data-bl-id');
            Core.closeModal();
            Core.openEntityDetail(bType, bId);
          });
        }

        var delCharBtn = dialog.querySelector('#btn-delete-char');
        if (delCharBtn && ch) {
          delCharBtn.addEventListener('click', function () {
            if (!global.confirm('"' + ch.name + '" 인물과 연결된 관계선을 삭제하시겠습니까?')) return;
            if (ch.avatarAssetId) {
              delete avatarImgCache[ch.avatarAssetId];
              Core.assets.remove(ch.avatarAssetId);
            }
            (ch.tmiImages || []).forEach(function (ti) {
              if (ti.assetId) Core.assets.remove(ti.assetId);
            });
            d.characters = d.characters.filter(function (x) { return x.id !== ch.id; });
            d.relations = (d.relations || []).filter(function (r) {
              return r.sourceId !== ch.id && r.targetId !== ch.id;
            });
            (d.clusters || []).forEach(function (cl) {
              if (cl.graphType === 'character' && Array.isArray(cl.memberIds)) {
                cl.memberIds = cl.memberIds.filter(function (mid) { return mid !== ch.id; });
              }
            });
            Core.saveNow();
            hideNodePopover();
            Core.closeModal();
            renderHUD();
            drawCanvas();
            Core.toast('인물이 삭제되었습니다.');
          });
        }

        dialog.querySelector('[data-modal-cancel]').addEventListener('click', Core.closeModal);
        if (!isEdit) dialog.querySelector('#cs-name').focus();

        /* ---------- D. 저장 처리 (프로필 이미지 & 다중 TMI 이미지 IndexedDB 동기화) ---------- */
        dialog.querySelector('#form-char-sheet').addEventListener('submit', function (ev) {
          ev.preventDefault();
          var nameVal = (dialog.querySelector('#cs-name').value || '').trim();
          if (!nameVal) return;

          var chosenPinId = trackChk.checked ? pinPicker.getSelected() : null;
          var chosenPinObj = chosenPinId ? d.pins.find(function (p) { return p.id === chosenPinId; }) : null;

          var assetTasks = [];
          var finalAvatarAssetId = currentAvatarAssetId;

          if (avatarRemoved) {
            if (currentAvatarAssetId) {
              delete avatarImgCache[currentAvatarAssetId];
              assetTasks.push(Core.assets.remove(currentAvatarAssetId));
            }
            finalAvatarAssetId = null;
          } else if (pendingNewAvatarDataUrl) {
            finalAvatarAssetId = currentAvatarAssetId || Core.uid('ava');
            delete avatarImgCache[finalAvatarAssetId];
            assetTasks.push(Core.assets.put(finalAvatarAssetId, pendingNewAvatarDataUrl));
          }

          removedTmiAssetIds.forEach(function (remId) {
            assetTasks.push(Core.assets.remove(remId));
          });

          var serializedTmiImages = workingTmiImages.map(function (item) {
            var aid = item.assetId || Core.uid('timg_a');
            if (!item.assetId && item.dataUrl) {
              assetTasks.push(Core.assets.put(aid, item.dataUrl));
            }
            return {
              id: item.id,
              assetId: aid,
              x: Math.round(item.x),
              y: Math.round(item.y),
              w: Math.round(item.w),
              h: Math.round(item.h),
              aspect: Number((item.aspect || 1).toFixed(4)),
              locked: Boolean(item.locked)
            };
          });

          var serializedTmiTextBoxes = workingTmiTextBoxes.map(function (tb) {
            return {
              id: tb.id,
              x: Math.round(tb.x),
              y: Math.round(tb.y),
              w: Math.round(tb.w),
              h: Math.round(tb.h),
              text: String(tb.text || ''),
              locked: Boolean(tb.locked)
            };
          });

          Promise.all(assetTasks).then(function () {
            var payload = {
              name: nameVal,
              age: (dialog.querySelector('#cs-age').value || '').trim(),
              oneLineSummary: (dialog.querySelector('#cs-summary').value || '').trim(),
              tmiText: tmiTextarea.value || '',
              tmiTextBoxes: serializedTmiTextBoxes,
              tmiImages: serializedTmiImages,
              tmiPan: {
                x: Math.round(tmiPan.x),
                y: Math.round(tmiPan.y)
              },
              tmiZoom: Number(tmiZoom.toFixed(3)),
              tmiExpanded: Boolean(tmiExpanded),
              avatarAssetId: finalAvatarAssetId,
              portraitCrop: {
                panX: Number(portraitCrop.panX.toFixed(4)),
                panY: Number(portraitCrop.panY.toFixed(4)),
                zoom: Number(portraitCrop.zoom.toFixed(2))
              },
              avatarCrop: {
                panX: Number(avatarCrop.panX.toFixed(4)),
                panY: Number(avatarCrop.panY.toFixed(4)),
                zoom: Number(avatarCrop.zoom.toFixed(2))
              },
              factionIds: facPicker.getSelected(),
              rank: rankPicker.getSelected(),
              race: racePicker.getSelected(),
              lineage: lineagePicker.getSelected(),
              magicTags: magicTagsPicker.getSelected(),
              magicSystem: (dialog.querySelector('#cs-magic-detail').value || '').trim(),
              biography: (dialog.querySelector('#cs-bio').value || '').trim(),
              trackLocation: Boolean(trackChk.checked && chosenPinId),
              currentPinId: chosenPinId || null,
              currentMapId: chosenPinObj ? chosenPinObj.mapId : null,
              color: selectedColor
            };

            if (isEdit) {
              Object.assign(ch, payload);
            } else {
              var newChar = Object.assign(
                {
                  id: Core.uid('chr'),
                  nodeX: typeof opts.x === 'number' ? opts.x : Number((0.35 + Math.random() * 0.3).toFixed(4)),
                  nodeY: typeof opts.y === 'number' ? opts.y : Number((0.35 + Math.random() * 0.3).toFixed(4))
                },
                payload
              );
              d.characters.push(newChar);
            }

            Core.saveNow();
            Core.closeModal();
            setToolMode('pan');
            renderHUD();
            drawCanvas();
            Core.toast('"' + nameVal + '" 인물 시트가 저장되었습니다.', 'success');
          });
        });
      }
    });
  }

  /* ------------------------------------------------------------------------
     8. 단체·세력 상세 설정 모달 / 관계선 모달 / 클러스터 모달
     ------------------------------------------------------------------------ */
  function openFactionSheetModal(opts) {
    var d = Core.state.data;
    var isEdit = opts.mode === 'edit';
    var fac = isEdit ? d.factions.find(function (f) { return f.id === opts.id; }) : null;
    if (isEdit && !fac) return;

    var selectedColor = fac && fac.color ? fac.color : '#6fa3eb';
    var currentAvatarAssetId = fac && fac.avatarAssetId ? fac.avatarAssetId : null;
    var pendingEmblemDataUrl = null;
    var emblemRemoved = false;
    var avatarCrop = normalizeCrop(fac && fac.avatarCrop, 0.5, 1);
    var loadedEmblemImg = null;

    var initialMemberIds = isEdit
      ? d.characters
          .filter(function (c) { return Array.isArray(c.factionIds) && c.factionIds.indexOf(fac.id) !== -1; })
          .map(function (c) { return c.id; })
      : [];

    var backlinks = isEdit ? collectBacklinksForEntity(fac.name, fac.id, 'faction') : [];
    var backlinksHtml = isEdit
      ? '<div class="sheet-box">' +
        '  <div class="sheet-box-title"><span>역링크 목록 (@' + Core.escapeHtml(fac.name) + ' 언급 문서)</span><span>' + backlinks.length + '건</span></div>' +
        (backlinks.length
          ? '<div class="pin-pop-tags">' +
            backlinks
              .map(function (b) {
                var seekAttr = typeof b.seekSec === 'number' ? ' data-wc-mention-seek="' + b.seekSec + '"' : '';
                return (
                  '<button type="button" class="pin-link-tag" data-wc-mention-type="' +
                  Core.escapeHtml(b.jumpType) +
                  '" data-wc-mention-id="' +
                  Core.escapeHtml(b.jumpId) +
                  '"' +
                  seekAttr +
                  '>[' +
                  Core.escapeHtml(b.badge) +
                  '] ' +
                  Core.escapeHtml(b.title) +
                  '</button>'
                );
              })
              .join('') +
            '</div>'
          : '<div class="form-hint">아직 이 단체를 @멘션한 문서가 없습니다.</div>') +
        '</div>'
      : '';

    Core.openModal({
      title: isEdit ? '단체 · 세력 상세 설정 시트 — ' + fac.name : '새 단체 · 세력 등록',
      subtitle: '원형 노드에 표시될 문장 이미지(선택)와 소속 인물을 관리합니다.',
      size: 'lg',
      bodyHtml:
        '<form id="form-faction-sheet" class="form-stack">' +
        '  <div class="cs-avatar-crop-row">' +
        '    <div class="cs-circle-preview-wrap" id="fs-emblem-preview-wrap" style="width:64px;height:64px;border-color:' + selectedColor + ';">' +
        '      <canvas class="cs-circle-preview-canvas" id="fs-emblem-canvas" width="128" height="128"></canvas>' +
        '    </div>' +
        '    <div class="cs-crop-controls">' +
        '      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">' +
        '        <span class="form-label">단체 문장 · 원형 아이콘 (드래그 위치 조정)</span>' +
        '        <div style="display:flex;gap:6px;">' +
        '          <button type="button" class="btn btn-sm" id="btn-fs-upload-emblem">문장 첨부</button>' +
        '          <button type="button" class="btn btn-ghost btn-sm" id="btn-fs-clear-emblem">초기화</button>' +
        '        </div>' +
        '      </div>' +
        '      <div style="display:flex;align-items:center;gap:8px;">' +
        '        <span style="font-size:11px;color:var(--text-muted);white-space:nowrap;">확대 배율</span>' +
        '        <input type="range" id="fs-emblem-zoom" min="1" max="3.5" step="0.05" value="' + avatarCrop.zoom + '" style="width:100%;" />' +
        '      </div>' +
        '    </div>' +
        '    <input type="file" id="fs-emblem-input" accept="image/*" hidden />' +
        '  </div>' +
        '  <div class="form-row">' +
        '    <div class="form-group">' +
        '      <label class="form-label" for="fs-name">단체 · 세력 이름</label>' +
        '      <input type="text" id="fs-name" class="form-input" value="' + Core.escapeHtml(fac ? fac.name : '') + '" placeholder="예: 남십자성 마녀회, 클레반트 가문" required />' +
        '    </div>' +
        '    <div class="form-group">' +
        '      <label class="form-label" for="fs-leader">수장 / 대표 인물</label>' +
        '      <input type="text" id="fs-leader" class="form-input" value="' + Core.escapeHtml(fac ? fac.leader || '' : '') + '" placeholder="예: 제1장로 이베트" />' +
        '    </div>' +
        '  </div>' +
        '  <div class="form-group">' +
        '    <label class="form-label" for="fs-summary">한 줄 핵심 요약 (노드 호버 / 모바일 1회 탭 툴팁에 표시)</label>' +
        '    <input type="text" id="fs-summary" class="form-input" value="' + Core.escapeHtml(fac ? fac.oneLineSummary || '' : '') + '" placeholder="예: 남반구 별자리 마법을 독점 연구하는 비밀 마녀 결사" />' +
        '  </div>' +
        '  <div class="form-row">' +
        '    <div class="form-group">' +
        '      <label class="form-label">단체 분류 / 규모 위계</label>' +
        '      <div id="fs-picker-rank"></div>' +
        '    </div>' +
        '    <div class="form-group">' +
        '      <label class="form-label">소속 인물 연결 (양방향 자동 동기화)</label>' +
        '      <div id="fs-picker-members"></div>' +
        '    </div>' +
        '  </div>' +
        '  <div class="form-group">' +
        '    <label class="form-label" for="fs-ideology">핵심 이념 · 규율 · 목적</label>' +
        '    <input type="text" id="fs-ideology" class="form-input" value="' + Core.escapeHtml(fac ? fac.ideology || '' : '') + '" placeholder="예: 대열곡 봉인 수호 및 고대 마도서 회수" />' +
        '  </div>' +
        '  <div class="form-group">' +
        '    <label class="form-label" for="fs-history">세력 연혁 및 상세 설정</label>' +
        '    <textarea id="fs-history" class="form-textarea" placeholder="창립 배경, 내부 파벌, 대외 관계 및 주요 사건...">' +
        Core.escapeHtml(fac ? fac.history || '' : '') +
        '</textarea>' +
        '  </div>' +
        '  <div class="form-group">' +
        '    <label class="form-label">단체 상징 색상 (색상 휠 · 최근 5색 · 스포이드)</label>' +
        '    <div id="fs-color-row"></div>' +
        '  </div>' +
        backlinksHtml +
        '</form>',
      footerHtml:
        (isEdit
          ? '<button type="button" class="btn btn-danger" id="btn-delete-faction" style="margin-right:auto;">단체 삭제</button>'
          : '') +
        '<button type="button" class="btn btn-ghost" data-modal-cancel>취소</button>' +
        '<button type="submit" form="form-faction-sheet" class="btn btn-primary">' +
        (isEdit ? '시트 저장' : '단체 생성') +
        '</button>',
      onMount: function (dialog) {
        var embWrap = dialog.querySelector('#fs-emblem-preview-wrap');
        var embCanvas = dialog.querySelector('#fs-emblem-canvas');
        var embZoom = dialog.querySelector('#fs-emblem-zoom');
        var embInput = dialog.querySelector('#fs-emblem-input');
        var lastEmbSlack = { slackX: 0, slackY: 0 };

        function drawEmblemPreview() {
          var eCtx = embCanvas.getContext('2d');
          eCtx.clearRect(0, 0, 128, 128);
          eCtx.save();
          eCtx.beginPath();
          eCtx.arc(64, 64, 62, 0, Math.PI * 2);
          eCtx.clip();
          if (loadedEmblemImg) {
            lastEmbSlack = drawCroppedImageToCtx(eCtx, loadedEmblemImg, 0, 0, 128, 128, avatarCrop);
          } else {
            drawDefaultPortraitPlaceholder(eCtx, 64, 64, 60, true, selectedColor);
          }
          eCtx.restore();
          embWrap.style.borderColor = selectedColor;
          embWrap.classList.toggle('is-croppable', Boolean(loadedEmblemImg));
          embZoom.disabled = !loadedEmblemImg;
        }

        if (currentAvatarAssetId) {
          Core.assets.get(currentAvatarAssetId).then(function (url) {
            if (!url) { drawEmblemPreview(); return; }
            var img = new Image();
            img.onload = function () {
              loadedEmblemImg = img;
              drawEmblemPreview();
            };
            img.src = url;
          });
        } else {
          drawEmblemPreview();
        }

        var embDragging = false;
        var embSX = 0;
        var embSY = 0;
        var embSPan = { x: 0.5, y: 0.5 };
        embWrap.addEventListener('pointerdown', function (ev) {
          if (!loadedEmblemImg) return;
          ev.preventDefault();
          try { embWrap.setPointerCapture(ev.pointerId); } catch (_e) {}
          embDragging = true;
          embSX = ev.clientX;
          embSY = ev.clientY;
          embSPan = { x: avatarCrop.panX, y: avatarCrop.panY };
        });
        embWrap.addEventListener('pointermove', function (ev) {
          if (!embDragging || !loadedEmblemImg) return;
          if (lastEmbSlack.slackX > 0.5) {
            avatarCrop.panX = Math.max(0, Math.min(1, embSPan.x - (ev.clientX - embSX) / Math.max(30, lastEmbSlack.slackX)));
          }
          if (lastEmbSlack.slackY > 0.5) {
            avatarCrop.panY = Math.max(0, Math.min(1, embSPan.y - (ev.clientY - embSY) / Math.max(30, lastEmbSlack.slackY)));
          }
          drawEmblemPreview();
        });
        embWrap.addEventListener('pointerup', function () { embDragging = false; });
        embWrap.addEventListener('pointercancel', function () { embDragging = false; });

        embZoom.addEventListener('input', function () {
          avatarCrop.zoom = parseFloat(embZoom.value) || 1;
          drawEmblemPreview();
        });

        dialog.querySelector('#btn-fs-upload-emblem').addEventListener('click', function () {
          embInput.value = '';
          embInput.click();
        });
        embInput.addEventListener('change', function (e) {
          var f = e.target.files && e.target.files[0];
          if (!f) return;
          var rdr = new FileReader();
          rdr.onload = function (ev) {
            pendingEmblemDataUrl = String(ev.target.result || '');
            emblemRemoved = false;
            var img = new Image();
            img.onload = function () {
              loadedEmblemImg = img;
              avatarCrop = { panX: 0.5, panY: 0.5, zoom: 1 };
              embZoom.value = '1';
              drawEmblemPreview();
            };
            img.src = pendingEmblemDataUrl;
          };
          rdr.readAsDataURL(f);
        });
        dialog.querySelector('#btn-fs-clear-emblem').addEventListener('click', function () {
          pendingEmblemDataUrl = null;
          emblemRemoved = true;
          loadedEmblemImg = null;
          drawEmblemPreview();
        });

        var rankPicker = Core.mountSmartPicker(dialog.querySelector('#fs-picker-rank'), {
          multiple: false,
          entityLabel: '단체 분류',
          selected: fac && fac.rank ? [fac.rank] : [],
          placeholder: '분류 검색 또는 새 분류 입력...',
          getItems: function () {
            return Core.collectUniqueValues(d.factions, 'rank', ['제국/왕국', '귀족 가문', '마법 결사', '종교 교단', '상단/길드', '비밀 조직']).map(function (v) {
              return { id: v, label: v };
            });
          }
        });

        var memberPicker = Core.mountSmartPicker(dialog.querySelector('#fs-picker-members'), {
          multiple: true,
          entityLabel: '소속 인물',
          selected: initialMemberIds,
          placeholder: '인물 검색 또는 새 인물명 입력...',
          getItems: function () {
            return d.characters.map(function (c) {
              return { id: c.id, label: c.name, sublabel: c.rank || '인물' };
            });
          },
          onCreate: function (newCharName) {
            var nc = {
              id: Core.uid('chr'),
              name: newCharName,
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
              nodeX: Number((0.3 + Math.random() * 0.4).toFixed(4)),
              nodeY: Number((0.3 + Math.random() * 0.4).toFixed(4))
            };
            d.characters.push(nc);
            Core.save();
            return { id: nc.id, label: nc.name, sublabel: '신규 인물' };
          }
        });

        var colorRow = dialog.querySelector('#fs-color-row');
        Core.mountColorPicker(colorRow, {
          value: selectedColor,
          onChange: function (hex) {
            selectedColor = hex;
            drawEmblemPreview();
          }
        });

        var blBtns = dialog.querySelectorAll('[data-bl-type]');
        for (var bi = 0; bi < blBtns.length; bi++) {
          blBtns[bi].addEventListener('click', function (ev) {
            var bType = ev.currentTarget.getAttribute('data-bl-type');
            var bId = ev.currentTarget.getAttribute('data-bl-id');
            Core.closeModal();
            Core.openEntityDetail(bType, bId);
          });
        }

        var delBtn = dialog.querySelector('#btn-delete-faction');
        if (delBtn && fac) {
          delBtn.addEventListener('click', function () {
            if (!global.confirm('"' + fac.name + '" 단체를 삭제하시겠습니까? (소속 인물의 단체 태그에서도 제거됩니다.)')) return;
            if (fac.avatarAssetId) {
              delete avatarImgCache[fac.avatarAssetId];
              Core.assets.remove(fac.avatarAssetId);
            }
            d.factions = d.factions.filter(function (x) { return x.id !== fac.id; });
            d.characters.forEach(function (c) {
              if (Array.isArray(c.factionIds)) {
                c.factionIds = c.factionIds.filter(function (fid) { return fid !== fac.id; });
              }
            });
            d.relations = (d.relations || []).filter(function (r) {
              return r.sourceId !== fac.id && r.targetId !== fac.id;
            });
            if (activeFactionFilterId === fac.id) activeFactionFilterId = null;
            Core.saveNow();
            hideNodePopover();
            Core.closeModal();
            renderHUD();
            drawCanvas();
            Core.toast('단체가 삭제되었습니다.');
          });
        }

        dialog.querySelector('[data-modal-cancel]').addEventListener('click', Core.closeModal);
        if (!isEdit) dialog.querySelector('#fs-name').focus();

        dialog.querySelector('#form-faction-sheet').addEventListener('submit', function (ev) {
          ev.preventDefault();
          var nameVal = (dialog.querySelector('#fs-name').value || '').trim();
          if (!nameVal) return;

          var assetTask = Promise.resolve();
          var finalEmblemId = currentAvatarAssetId;
          if (emblemRemoved) {
            if (currentAvatarAssetId) {
              delete avatarImgCache[currentAvatarAssetId];
              assetTask = Core.assets.remove(currentAvatarAssetId);
            }
            finalEmblemId = null;
          } else if (pendingEmblemDataUrl) {
            finalEmblemId = currentAvatarAssetId || Core.uid('fava');
            delete avatarImgCache[finalEmblemId];
            assetTask = Core.assets.put(finalEmblemId, pendingEmblemDataUrl);
          }

          assetTask.then(function () {
            var payload = {
              name: nameVal,
              leader: (dialog.querySelector('#fs-leader').value || '').trim(),
              oneLineSummary: (dialog.querySelector('#fs-summary').value || '').trim(),
              rank: rankPicker.getSelected(),
              ideology: (dialog.querySelector('#fs-ideology').value || '').trim(),
              history: (dialog.querySelector('#fs-history').value || '').trim(),
              color: selectedColor,
              avatarAssetId: finalEmblemId,
              avatarCrop: {
                panX: Number(avatarCrop.panX.toFixed(4)),
                panY: Number(avatarCrop.panY.toFixed(4)),
                zoom: Number(avatarCrop.zoom.toFixed(2))
              }
            };

            if (isEdit) {
              Object.assign(fac, payload);
            } else {
              var newFac = Object.assign(
                {
                  id: Core.uid('fac'),
                  nodeX: typeof opts.x === 'number' ? opts.x : Number((0.35 + Math.random() * 0.3).toFixed(4)),
                  nodeY: typeof opts.y === 'number' ? opts.y : Number((0.35 + Math.random() * 0.3).toFixed(4))
                },
                payload
              );
              d.factions.push(newFac);
              fac = newFac;
            }

            var chosenMembers = memberPicker.getSelected();
            d.characters.forEach(function (c) {
              c.factionIds = Array.isArray(c.factionIds) ? c.factionIds : [];
              var hasIt = c.factionIds.indexOf(fac.id) !== -1;
              var shouldHave = chosenMembers.indexOf(c.id) !== -1;
              if (shouldHave && !hasIt) {
                c.factionIds.push(fac.id);
              } else if (!shouldHave && hasIt) {
                c.factionIds = c.factionIds.filter(function (id) { return id !== fac.id; });
              }
            });

            Core.saveNow();
            Core.closeModal();
            setToolMode('pan');
            renderHUD();
            drawCanvas();
            Core.toast('"' + nameVal + '" 단체 시트가 저장되었습니다.', 'success');
          });
        });
      }
    });
  }

  function openRelationModal(opts) {
    var d = Core.state.data;
    var isEdit = Boolean(opts.relationId);
    var existing = isEdit
      ? (d.relations || []).find(function (r) { return r.id === opts.relationId; })
      : null;
    if (isEdit && !existing) return;

    var nodes = getAllNodesOfCurrentMode();
    var srcId = isEdit ? existing.sourceId : opts.sourceId;
    var tgtId = isEdit ? existing.targetId : opts.targetId;
    var srcNode = nodes.find(function (n) { return n.id === srcId; });
    var tgtNode = nodes.find(function (n) { return n.id === tgtId; });
    if (!srcNode || !tgtNode) return;

    var chosenStyle = existing ? existing.styleType : 'ally';
    var chosenColor = existing
      ? existing.color
      : (REL_STYLES.find(function (s) { return s.key === chosenStyle; }) || REL_STYLES[0]).color;

    Core.openModal({
      title: isEdit ? '관계선 설정 편집' : '새 관계선 연결',
      subtitle: srcNode.name + '  ↔  ' + tgtNode.name,
      bodyHtml:
        '<form id="form-graph-rel" class="form-stack">' +
        '  <div class="form-row">' +
        '    <div class="form-group">' +
        '      <label class="form-label" for="rel-label-input">관계 명칭 (선 중앙 표시)</label>' +
        '      <input type="text" id="rel-label-input" class="form-input" value="' +
        Core.escapeHtml(existing ? existing.label || '' : '') +
        '" placeholder="예: 스승과 제자, 피의 숙적, 비밀 동맹..." />' +
        '    </div>' +
        '    <div class="form-group">' +
        '      <label class="form-label" for="rel-dir-select">화살표 방향성</label>' +
        '      <select id="rel-dir-select" class="form-select">' +
        '        <option value="uni"' + (!existing || existing.direction === 'uni' ? ' selected' : '') + '>단방향 (' + Core.escapeHtml(srcNode.name) + ' → ' + Core.escapeHtml(tgtNode.name) + ')</option>' +
        '        <option value="bi"' + (existing && existing.direction === 'bi' ? ' selected' : '') + '>양방향 (↔ 상호 관계)</option>' +
        '        <option value="none"' + (existing && existing.direction === 'none' ? ' selected' : '') + '>무방향 (— 대등 연결)</option>' +
        '      </select>' +
        '    </div>' +
        '  </div>' +
        '  <div class="form-group">' +
        '    <label class="form-label">관계 성격 · 선 스타일 프리셋</label>' +
        '    <div class="rel-style-grid" id="rel-style-grid"></div>' +
        '  </div>' +
        '  <div class="form-group">' +
        '    <label class="form-label">선 색상 지정 (색상 휠 · 최근 5색 · 스포이드)</label>' +
        '    <div id="rel-color-row"></div>' +
        '  </div>' +
        (isEdit
          ? '<div><button type="button" class="btn btn-ghost btn-sm" id="btn-swap-rel-dir">출발 ↔ 도착 노드 순서 뒤집기</button></div>'
          : '') +
        '</form>',
      footerHtml:
        (isEdit
          ? '<button type="button" class="btn btn-danger" id="btn-delete-rel" style="margin-right:auto;">관계선 삭제</button>'
          : '') +
        '<button type="button" class="btn btn-ghost" data-modal-cancel>취소</button>' +
        '<button type="submit" form="form-graph-rel" class="btn btn-primary">저장</button>',
      onMount: function (dialog) {
        var styleGrid = dialog.querySelector('#rel-style-grid');
        var colorRow = dialog.querySelector('#rel-color-row');
        var relColorPicker = Core.mountColorPicker(colorRow, {
          value: chosenColor,
          onChange: function (hex) {
            chosenColor = hex;
          }
        });

        function renderStylesAndColors() {
          styleGrid.innerHTML = REL_STYLES.map(function (st) {
            return (
              '<button type="button" class="rel-style-btn' +
              (st.key === chosenStyle ? ' is-selected' : '') +
              '" data-rstyle="' + st.key + '">' +
              '  <span class="smart-picker-opt-dot" style="background:' + st.color + '"></span>' +
              '  <span>' + Core.escapeHtml(st.label) + '</span>' +
              '</button>'
            );
          }).join('');

          var sBtns = styleGrid.querySelectorAll('[data-rstyle]');
          for (var i = 0; i < sBtns.length; i++) {
            sBtns[i].addEventListener('click', function (ev) {
              chosenStyle = ev.currentTarget.getAttribute('data-rstyle');
              var found = REL_STYLES.find(function (s) { return s.key === chosenStyle; });
              if (found) {
                chosenColor = found.color;
                relColorPicker.setValue(chosenColor);
              }
              renderStylesAndColors();
            });
          }
        }

        renderStylesAndColors();

        var swapBtn = dialog.querySelector('#btn-swap-rel-dir');
        if (swapBtn && existing) {
          swapBtn.addEventListener('click', function () {
            var tmp = existing.sourceId;
            existing.sourceId = existing.targetId;
            existing.targetId = tmp;
            Core.saveNow();
            Core.closeModal();
            drawCanvas();
            openRelationModal({ relationId: existing.id });
          });
        }

        var delBtn = dialog.querySelector('#btn-delete-rel');
        if (delBtn && existing) {
          delBtn.addEventListener('click', function () {
            d.relations = d.relations.filter(function (r) { return r.id !== existing.id; });
            Core.saveNow();
            Core.closeModal();
            drawCanvas();
            Core.toast('관계선이 삭제되었습니다.');
          });
        }

        dialog.querySelector('[data-modal-cancel]').addEventListener('click', Core.closeModal);
        dialog.querySelector('#rel-label-input').focus();

        dialog.querySelector('#form-graph-rel').addEventListener('submit', function (ev) {
          ev.preventDefault();
          var lbl = (dialog.querySelector('#rel-label-input').value || '').trim();
          var dir = dialog.querySelector('#rel-dir-select').value || 'uni';
          var stDef = REL_STYLES.find(function (s) { return s.key === chosenStyle; }) || REL_STYLES[0];

          if (isEdit) {
            existing.label = lbl || stDef.label;
            existing.direction = dir;
            existing.styleType = chosenStyle;
            existing.color = chosenColor;
          } else {
            d.relations.push({
              id: Core.uid('rel'),
              graphType: graphMode,
              sourceId: srcId,
              targetId: tgtId,
              direction: dir,
              styleType: chosenStyle,
              color: chosenColor,
              label: lbl || stDef.label
            });
          }

          connectSourceId = null;
          Core.saveNow();
          Core.closeModal();
          setToolMode('pan');
          drawCanvas();
          Core.toast('관계선이 저장되었습니다.', 'success');
        });
      }
    });
  }

  function openClusterModal(clusterId) {
    var d = Core.state.data;
    var existing = clusterId
      ? (d.clusters || []).find(function (c) { return c.id === clusterId; })
      : null;
    var selectedColor = existing && existing.color ? existing.color : '#d4a853';

    Core.openModal({
      title: existing ? '그룹 클러스터 편집' : '새 그룹 클러스터 묶기',
      subtitle: '선택한 노드들의 위치를 따라 배경 클러스터 영역이 자동으로 감싸집니다.',
      bodyHtml:
        '<form id="form-graph-cluster" class="form-stack">' +
        '  <div class="form-group">' +
        '    <label class="form-label" for="cl-name-input">클러스터 그룹명</label>' +
        '    <input type="text" id="cl-name-input" class="form-input" value="' +
        Core.escapeHtml(existing ? existing.name : '') +
        '" placeholder="예: 황궁 주전파, 제7원정대 생존자, 북부 동맹권..." required />' +
        '  </div>' +
        '  <div class="form-group">' +
        '    <label class="form-label">묶을 대상 노드 선택 (복수 선택 · 최대 4개 표시 후 스크롤)</label>' +
        '    <div id="cl-picker-members"></div>' +
        '  </div>' +
        '  <div class="form-group">' +
        '    <label class="form-label">클러스터 영역 색상 (색상 휠 · 최근 5색 · 스포이드)</label>' +
        '    <div id="cl-color-row"></div>' +
        '  </div>' +
        '</form>',
      footerHtml:
        (existing
          ? '<button type="button" class="btn btn-danger" id="btn-delete-cluster" style="margin-right:auto;">클러스터 해제</button>'
          : '') +
        '<button type="button" class="btn btn-ghost" data-modal-cancel>취소</button>' +
        '<button type="submit" form="form-graph-cluster" class="btn btn-primary">저장</button>',
      onMount: function (dialog) {
        var memberPicker = Core.mountSmartPicker(dialog.querySelector('#cl-picker-members'), {
          multiple: true,
          allowCreate: false,
          entityLabel: graphMode === 'character' ? '인물' : '단체',
          selected: existing && Array.isArray(existing.memberIds) ? existing.memberIds : [],
          placeholder: '현재 캔버스의 노드 이름 검색...',
          getItems: function () {
            return getAllNodesOfCurrentMode().map(function (n) {
              return { id: n.id, label: n.name, sublabel: n.rank || '' };
            });
          }
        });

        var colorRow = dialog.querySelector('#cl-color-row');
        Core.mountColorPicker(colorRow, {
          value: selectedColor,
          onChange: function (hex) {
            selectedColor = hex;
          }
        });

        var delBtn = dialog.querySelector('#btn-delete-cluster');
        if (delBtn && existing) {
          delBtn.addEventListener('click', function () {
            d.clusters = d.clusters.filter(function (c) { return c.id !== existing.id; });
            Core.saveNow();
            Core.closeModal();
            renderFactionFilterPanel();
            drawCanvas();
            Core.toast('그룹 클러스터가 해제되었습니다.');
          });
        }

        dialog.querySelector('[data-modal-cancel]').addEventListener('click', Core.closeModal);
        dialog.querySelector('#cl-name-input').focus();

        dialog.querySelector('#form-graph-cluster').addEventListener('submit', function (ev) {
          ev.preventDefault();
          var nameVal = (dialog.querySelector('#cl-name-input').value || '').trim();
          if (!nameVal) return;
          var members = memberPicker.getSelected();
          if (!members.length) {
            Core.toast('클러스터에 포함할 노드를 1개 이상 선택해 주세요.', 'error');
            return;
          }

          if (existing) {
            existing.name = nameVal;
            existing.memberIds = members;
            existing.color = selectedColor;
          } else {
            d.clusters.push({
              id: Core.uid('cls'),
              graphType: graphMode,
              name: nameVal,
              memberIds: members,
              color: selectedColor
            });
          }

          Core.saveNow();
          Core.closeModal();
          renderFactionFilterPanel();
          drawCanvas();
          Core.toast('"' + nameVal + '" 클러스터가 저장되었습니다.', 'success');
        });
      }
    });
  }

  /* ------------------------------------------------------------------------
     9. 캔버스 포인터 이벤트 & 모듈 등록
     ------------------------------------------------------------------------ */
  function getLocalCoords(ev) {
    var rect = canvasEl.getBoundingClientRect();
    return { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
  }

  function handleCanvasTap(sx, sy) {
    if (toolMode === 'add_node') {
      var bPos = screenToBoardNorm(sx, sy);
      var posX = Number(bPos.x.toFixed(4));
      var posY = Number(bPos.y.toFixed(4));
      if (graphMode === 'character') {
        openCharacterSheetModal({ mode: 'create', x: posX, y: posY });
      } else {
        openFactionSheetModal({ mode: 'create', x: posX, y: posY });
      }
      return;
    }

    var hitNode = hitTestNode(sx, sy);

    if (toolMode === 'connect') {
      if (!hitNode) return;
      if (!connectSourceId) {
        connectSourceId = hitNode.id;
        renderActiveBanner();
        drawCanvas();
      } else if (connectSourceId === hitNode.id) {
        Core.toast('서로 다른 대상 노드를 선택해 주세요.', 'error');
      } else {
        openRelationModal({ sourceId: connectSourceId, targetId: hitNode.id });
      }
      return;
    }

    var now = Date.now();
    if (hitNode) {
      if (lastNodeTap.id === hitNode.id && now - lastNodeTap.time < 360) {
        lastNodeTap = { id: null, time: 0 };
        hideNodePopover();
        if (graphMode === 'character') openCharacterSheetModal({ mode: 'edit', id: hitNode.id });
        else openFactionSheetModal({ mode: 'edit', id: hitNode.id });
      } else {
        lastNodeTap = { id: hitNode.id, time: now };
        showNodePopover(hitNode);
      }
      return;
    }

    var hitRelId = hitTestRelation(sx, sy);
    if (hitRelId) {
      hideNodePopover();
      openRelationModal({ relationId: hitRelId });
      return;
    }

    var hitClusterId = hitTestClusterBadge(sx, sy);
    if (hitClusterId) {
      openClusterModal(hitClusterId);
      return;
    }

    if (selectedNodeId) hideNodePopover();
    Core.hideTooltip();
  }

  function bindCanvasEvents() {
    canvasEl.addEventListener('pointerdown', function (ev) {
      if (ev.button !== undefined && ev.button !== 0) return;
      try { canvasEl.setPointerCapture(ev.pointerId); } catch (_e) {}
      activePointers[ev.pointerId] = { x: ev.clientX, y: ev.clientY };

      var pKeys = Object.keys(activePointers);
      if (pKeys.length === 1) {
        pointerMovedDist = 0;
        dragStartClient = { x: ev.clientX, y: ev.clientY };
        lastPinchDist = null;

        var local = getLocalCoords(ev);
        var hit = toolMode === 'pan' ? hitTestNode(local.x, local.y) : null;
        if (hit) {
          draggingNodeId = hit.id;
          isPanningCanvas = false;
          var sp = nodeToScreen(hit);
          nodeDragOffset = { x: local.x - sp.x, y: local.y - sp.y };
        } else {
          draggingNodeId = null;
          isPanningCanvas = true;
          var c = getCam();
          camStart = { x: c.x, y: c.y };
        }
      } else if (pKeys.length === 2) {
        draggingNodeId = null;
        isPanningCanvas = false;
        var a = activePointers[pKeys[0]];
        var b = activePointers[pKeys[1]];
        lastPinchDist = Math.hypot(b.x - a.x, b.y - a.y);
      }
    });

    canvasEl.addEventListener('pointermove', function (ev) {
      var local = getLocalCoords(ev);
      cursorScreenPos = local;

      if (activePointers[ev.pointerId]) {
        activePointers[ev.pointerId] = { x: ev.clientX, y: ev.clientY };
      }
      var pKeys = Object.keys(activePointers);

      if (pKeys.length === 2) {
        var p1 = activePointers[pKeys[0]];
        var p2 = activePointers[pKeys[1]];
        var dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        var rect = canvasEl.getBoundingClientRect();
        var midX = (p1.x + p2.x) / 2 - rect.left;
        var midY = (p1.y + p2.y) / 2 - rect.top;
        if (lastPinchDist && lastPinchDist > 10) {
          zoomAtPoint(dist / lastPinchDist, midX, midY);
        }
        lastPinchDist = dist;
        pointerMovedDist = 999;
        return;
      }

      if (draggingNodeId && pKeys.length === 1) {
        var ndx = ev.clientX - dragStartClient.x;
        var ndy = ev.clientY - dragStartClient.y;
        pointerMovedDist = Math.max(pointerMovedDist, Math.hypot(ndx, ndy));
        if (pointerMovedDist > 5) {
          workspaceEl.classList.add('is-node-dragging');
          Core.hideTooltip();
          var targetNode = getAllNodesOfCurrentMode().find(function (n) { return n.id === draggingNodeId; });
          if (targetNode) {
            var nextNorm = screenToBoardNorm(local.x - nodeDragOffset.x, local.y - nodeDragOffset.y);
            targetNode.nodeX = Number(nextNorm.x.toFixed(4));
            targetNode.nodeY = Number(nextNorm.y.toFixed(4));
            updateNodePopoverPosition();
            drawCanvas();
          }
        }
        return;
      }

      if (isPanningCanvas && pKeys.length === 1) {
        var pdx = ev.clientX - dragStartClient.x;
        var pdy = ev.clientY - dragStartClient.y;
        pointerMovedDist = Math.max(pointerMovedDist, Math.hypot(pdx, pdy));
        if (pointerMovedDist > 4) {
          workspaceEl.classList.add('is-panning');
          var c = getCam();
          c.x = camStart.x + pdx;
          c.y = camStart.y + pdy;
          updateNodePopoverPosition();
          drawCanvas();
        }
        return;
      }

      if (toolMode === 'connect' && connectSourceId) {
        drawCanvas();
      }

      if (ev.pointerType === 'mouse' && pKeys.length === 0) {
        var hovNode = hitTestNode(local.x, local.y);
        var nextHovNodeId = hovNode ? hovNode.id : null;
        var nextHovRelId = !hovNode && toolMode === 'pan' ? hitTestRelation(local.x, local.y) : null;

        if (nextHovNodeId !== hoveredNodeId || nextHovRelId !== hoveredRelId) {
          hoveredNodeId = nextHovNodeId;
          hoveredRelId = nextHovRelId;
          drawCanvas();
        }

        if (hovNode && !selectedNodeId) {
          Core.showTooltip(buildHoverTooltipHtml(hovNode), ev.clientX, ev.clientY);
        } else {
          Core.hideTooltip();
        }
      }
    });

    function endPointer(ev) {
      var wasDraggingNode = draggingNodeId && pointerMovedDist > 5;
      delete activePointers[ev.pointerId];
      var rem = Object.keys(activePointers).length;
      if (rem < 2) lastPinchDist = null;

      if (rem === 0) {
        workspaceEl.classList.remove('is-panning', 'is-node-dragging');
        if (wasDraggingNode) {
          Core.save();
        } else if (pointerMovedDist <= 6) {
          var local = getLocalCoords(ev);
          handleCanvasTap(local.x, local.y);
        }
        draggingNodeId = null;
        isPanningCanvas = false;
      }
    }

    canvasEl.addEventListener('pointerup', endPointer);
    canvasEl.addEventListener('pointercancel', endPointer);

    canvasEl.addEventListener(
      'wheel',
      function (ev) {
        ev.preventDefault();
        var local = getLocalCoords(ev);
        zoomAtPoint(ev.deltaY < 0 ? 1.14 : 1 / 1.14, local.x, local.y);
      },
      { passive: false }
    );
  }

  function buildGraphDOM(container) {
    container.innerHTML =
      '<div class="graph-workspace" id="graph-workspace">' +
      '  <canvas class="graph-canvas-el" id="graph-canvas-el"></canvas>' +
      '  <div class="graph-hud-topleft">' +
      '    <div class="graph-mode-switch" id="graph-mode-switch" role="tablist" aria-label="관계도 모드 전환"></div>' +
      '    <div class="graph-filter-chip-banner" id="graph-filter-banner" hidden></div>' +
      '  </div>' +
      '  <aside class="graph-hud-topright" id="graph-filter-panel">' +
      '    <button type="button" class="map-layer-header" id="btn-toggle-faction-panel">' +
      '      <span style="display:inline-flex;align-items:center;gap:6px;">' + Core.icons.users + '<span>집단 목록 필터</span></span>' +
      '      <span id="graph-filter-collapse-txt" style="font-size:11px;color:var(--text-muted);">접기</span>' +
      '    </button>' +
      '    <div class="graph-filter-body" id="graph-filter-body"></div>' +
      '  </aside>' +
      '  <div class="map-active-banner" id="graph-active-banner" hidden></div>' +
      '  <div class="graph-node-popover" id="graph-node-popover" hidden></div>' +
      '  <div class="map-toolbar-dock" id="graph-toolbar-dock" role="toolbar" aria-label="상관관계도 작업 도구">' +
      '    <button type="button" class="map-tool-btn is-active" data-graph-tool="pan">탐색·이동</button>' +
      '    <button type="button" class="map-tool-btn" data-graph-tool="add_node">' + Core.icons.plus + '<span id="graph-add-node-label">인물 추가</span></button>' +
      '    <button type="button" class="map-tool-btn" data-graph-tool="connect"><span>관계선 연결</span></button>' +
      '    <button type="button" class="map-tool-btn" id="btn-graph-new-cluster"><span>클러스터</span></button>' +
      '    <span class="map-tool-sep"></span>' +
      '    <button type="button" class="map-tool-btn" id="btn-graph-zoom-in" title="확대">+</button>' +
      '    <button type="button" class="map-tool-btn" id="btn-graph-zoom-out" title="축소">&minus;</button>' +
      '    <button type="button" class="map-tool-btn" id="btn-graph-fit" title="화면 맞춤">맞춤</button>' +
      '  </div>' +
      '</div>';

    workspaceEl = container.querySelector('#graph-workspace');
    canvasEl = container.querySelector('#graph-canvas-el');
    ctx = canvasEl.getContext('2d');
    modeSwitchEl = container.querySelector('#graph-mode-switch');
    filterBannerEl = container.querySelector('#graph-filter-banner');
    filterPanelEl = container.querySelector('#graph-filter-panel');
    filterBodyEl = container.querySelector('#graph-filter-body');
    activeBannerEl = container.querySelector('#graph-active-banner');
    popoverEl = container.querySelector('#graph-node-popover');
    toolbarEl = container.querySelector('#graph-toolbar-dock');

    if (global.innerWidth < 700) {
      filterPanelCollapsed = true;
      var ind = container.querySelector('#graph-filter-collapse-txt');
      if (ind) ind.textContent = '펼치기';
    }

    container.querySelector('#btn-toggle-faction-panel').addEventListener('click', function () {
      filterPanelCollapsed = !filterPanelCollapsed;
      filterPanelEl.classList.toggle('is-collapsed', filterPanelCollapsed);
      var ind = container.querySelector('#graph-filter-collapse-txt');
      if (ind) ind.textContent = filterPanelCollapsed ? '펼치기' : '접기';
    });

    var toolBtns = toolbarEl.querySelectorAll('[data-graph-tool]');
    for (var i = 0; i < toolBtns.length; i++) {
      toolBtns[i].addEventListener('click', function (ev) {
        var m = ev.currentTarget.getAttribute('data-graph-tool');
        setToolMode(toolMode === m && m !== 'pan' ? 'pan' : m);
      });
    }

    container.querySelector('#btn-graph-new-cluster').addEventListener('click', function () {
      openClusterModal(null);
    });
    container.querySelector('#btn-graph-zoom-in').addEventListener('click', function () {
      var r = canvasEl.getBoundingClientRect();
      zoomAtPoint(1.25, r.width / 2, r.height / 2);
    });
    container.querySelector('#btn-graph-zoom-out').addEventListener('click', function () {
      var r = canvasEl.getBoundingClientRect();
      zoomAtPoint(1 / 1.25, r.width / 2, r.height / 2);
    });
    container.querySelector('#btn-graph-fit').addEventListener('click', function () {
      fitCameraToVisibleNodes();
      updateNodePopoverPosition();
      drawCanvas();
    });

    bindCanvasEvents();

    global.addEventListener('resize', function () {
      if (Core.state.meta.activeTab === 'graph') {
        updateNodePopoverPosition();
        drawCanvas();
      }
    });
  }

  function openAndFocusEntity(entityType, entityId) {
    var targetMode = entityType === 'faction' ? 'faction' : 'character';
    if (graphMode !== targetMode) {
      graphMode = targetMode;
    }
    activeFactionFilterId = null;
    var node = getAllNodesOfCurrentMode().find(function (n) { return n.id === entityId; });
    if (!node) return;

    ensureNodePosition(node, 0);
    requestAnimationFrame(function () {
      var rect = canvasEl.getBoundingClientRect();
      var c = getCam();
      c.zoom = Math.max(c.zoom, 1.05);
      c.x = rect.width / 2 - node.nodeX * BOARD_W * c.zoom;
      c.y = rect.height / 2 - node.nodeY * BOARD_H * c.zoom;
      c.needsFit = false;
      renderHUD();
      showNodePopover(node);
      drawCanvas();
      if (targetMode === 'character') openCharacterSheetModal({ mode: 'edit', id: node.id });
      else openFactionSheetModal({ mode: 'edit', id: node.id });
    });
  }

  Core.registerModule('graph', {
    init: function (container) {
      buildGraphDOM(container);
      renderHUD();
      Core.on('appearance:changed', function () {
        drawCanvas();
      });
    },
    render: function () {
      avatarImgCache = {};
      hideNodePopover();
      renderHUD();
      drawCanvas();
    },
    onActivate: function () {
      requestAnimationFrame(function () {
        if (getCam().needsFit) fitCameraToVisibleNodes();
        renderHUD();
        drawCanvas();
      });
    },
    openEntity: openAndFocusEntity
  });
})(window);
