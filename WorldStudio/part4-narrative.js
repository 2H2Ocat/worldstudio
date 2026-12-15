/* ==========================================================================
   WorldStudio — [Part 4] 줄거리 · 연표 및 독립 복선 전용 수첩 (part4-narrative.js)
   구현 범위:
   - [창 4: 줄거리·연표 창 (#window-timeline)]
     * 거시 세계사(판 이동·기후 대격변) / 캐릭터 과거사 / 본편 에피소드 분류 필터
     * 시간축 연표 뷰(수직 레일·순서 조정) <-> 장(Chapter) 단위 흐름 보드 뷰 전환
   - [창 5: 독립 복선 창 (#window-foreshadow)]
     * 캐릭터 시트와 완전 분리된 독립 수첩
     * [미회수] · [진행 중] · [회수 완료] 상태 필터 및 원클릭 상태 전환 + 회수율 게이지
     * 연관 인물·단체·지역·사건·줄거리 @멘션 링크 추적 및 역링크 집계
   ========================================================================== */

(function (global) {
  'use strict';

  var Core = global.WorldCore;
  if (!Core) {
    console.error('[Part4-Narrative] WorldCore가 로드되지 않았습니다.');
    return;
  }

  var TIMELINE_CATS = [
    { key: 'macro', label: '거시 세계사', defaultColor: '#e5a952' },
    { key: 'backstory', label: '캐릭터 과거사', defaultColor: '#b48ead' },
    { key: 'episode', label: '본편 에피소드', defaultColor: '#6fa3eb' }
  ];

  var FORESHADOW_STATES = [
    { key: 'unrecovered', label: '[미회수]' },
    { key: 'in_progress', label: '[진행 중]' },
    { key: 'recovered', label: '[회수 완료]' }
  ];

  /* ------------------------------------------------------------------------
     1. 공통 @멘션 파싱 · 엔티티 레퍼런스 조회 · 역링크 집계 헬퍼
     ------------------------------------------------------------------------ */
  function getAllLinkableEntities() {
    if (typeof Core.getAllEntities === 'function') {
      return Core.getAllEntities();
    }
    var d = Core.state.data;
    var out = [];

    (d.characters || []).forEach(function (c) {
      if (c.name) out.push({ ref: 'character:' + c.id, type: 'character', id: c.id, name: c.name, badge: '인물' });
    });
    (d.factions || []).forEach(function (f) {
      if (f.name) out.push({ ref: 'faction:' + f.id, type: 'faction', id: f.id, name: f.name, badge: '단체' });
    });
    (d.pins || []).forEach(function (p) {
      if (p.name) out.push({ ref: 'pin:' + p.id, type: 'pin', id: p.id, name: p.name, badge: '지역' });
    });
    (d.timelineEvents || []).forEach(function (te) {
      if (te.title) out.push({ ref: 'timeline:' + te.id, type: 'timeline', id: te.id, name: te.title, badge: '연표·줄거리' });
    });
    (d.codexEntries || []).forEach(function (ce) {
      if (ce.title) out.push({ ref: 'codex:' + ce.id, type: 'codex', id: ce.id, name: ce.title, badge: '사전' });
    });
    (d.foreshadowings || []).forEach(function (fs) {
      if (fs.title) out.push({ ref: 'foreshadow:' + fs.id, type: 'foreshadow', id: fs.id, name: fs.title, badge: '복선' });
    });

    return out;
  }

  function renderTextWithMentions(rawText, selfRef) {
    if (!rawText) return '<span style="color:var(--text-muted);">내용 없음</span>';
    if (typeof Core.renderMentionsHtml === 'function') {
      var parts = String(selfRef || '').split(':');
      return Core.renderMentionsHtml(rawText, parts[0] || '', parts[1] || '');
    }
    return Core.escapeHtml(rawText);
  }

  function bindJumpChips(scopeEl) {
    if (!scopeEl) return;
    var btns = scopeEl.querySelectorAll('[data-n-jump-type]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].addEventListener('click', function (ev) {
        ev.stopPropagation();
        var t = ev.currentTarget.getAttribute('data-n-jump-type');
        var id = ev.currentTarget.getAttribute('data-n-jump-id');
        Core.openEntityDetail(t, id);
      });
    }
  }

  function collectBacklinks(targetTitle, targetType, targetId) {
    if (!targetTitle) return [];
    if (typeof Core.collectBacklinks === 'function') {
      return Core.collectBacklinks(targetType, targetId, targetTitle);
    }
    return [];
  }

  function renderLinkedRefsChips(linkedRefs) {
    if (!Array.isArray(linkedRefs) || !linkedRefs.length) return '';
    var lookup = {};
    getAllLinkableEntities().forEach(function (e) { lookup[e.ref] = e; });

    var items = linkedRefs
      .map(function (ref) { return lookup[ref]; })
      .filter(Boolean);
    if (!items.length) return '';

    return (
      '<div class="pin-pop-tags">' +
      items
        .map(function (it) {
          return (
            '<button type="button" class="pin-link-tag" data-n-jump-type="' +
            Core.escapeHtml(it.type) +
            '" data-n-jump-id="' +
            Core.escapeHtml(it.id) +
            '">[' +
            Core.escapeHtml(it.badge) +
            '] ' +
            Core.escapeHtml(it.name) +
            '</button>'
          );
        })
        .join('') +
      '</div>'
    );
  }

  /* ========================================================================
     2. [창 4] 줄거리(Plot) 및 연표(Timeline) 창 모듈 (#window-timeline)
     ======================================================================== */
  var tlContainer = null;
  var tlFilterPillsEl = null;
  var tlAxisSwitchEl = null;
  var tlSearchInputEl = null;
  var tlContentEl = null;

  var tlCategoryFilter = 'all'; // 'all' | 'macro' | 'backstory' | 'episode'
  var tlAxisMode = 'chronology'; // 'chronology' | 'chapter'
  var tlSearchQuery = '';
  var highlightedTimelineId = null;

  function ensureTimelineSortOrders() {
    var list = Core.state.data.timelineEvents || [];
    for (var i = 0; i < list.length; i++) {
      if (typeof list[i].sortOrder !== 'number' || !isFinite(list[i].sortOrder)) {
        list[i].sortOrder = i + 1;
      }
    }
  }

  function getSortedFilteredTimelineEvents() {
    ensureTimelineSortOrders();
    var list = (Core.state.data.timelineEvents || []).slice();
    list.sort(function (a, b) {
      return (a.sortOrder || 0) - (b.sortOrder || 0);
    });

    if (tlCategoryFilter !== 'all') {
      list = list.filter(function (ev) {
        return (ev.category || 'macro') === tlCategoryFilter;
      });
    }

    var q = tlSearchQuery.trim().toLowerCase();
    if (q) {
      var cleanQ = q.charAt(0) === '#' ? q.slice(1) : q;
      list = list.filter(function (ev) {
        var inTitle = String(ev.title || '').toLowerCase().indexOf(cleanQ) !== -1;
        var inEra = String(ev.eraLabel || '').toLowerCase().indexOf(cleanQ) !== -1;
        var inChap = String(ev.chapterLabel || '').toLowerCase().indexOf(cleanQ) !== -1;
        var inBody = String(ev.body || '').toLowerCase().indexOf(cleanQ) !== -1;
        var inTags = Array.isArray(ev.tags) && ev.tags.some(function (t) {
          return String(t).toLowerCase().indexOf(cleanQ) !== -1;
        });
        return inTitle || inEra || inChap || inBody || inTags;
      });
    }

    return list;
  }

  function moveTimelineOrder(eventId, dir) {
    ensureTimelineSortOrders();
    var all = (Core.state.data.timelineEvents || []).slice().sort(function (a, b) {
      return (a.sortOrder || 0) - (b.sortOrder || 0);
    });
    var idx = all.findIndex(function (x) { return x.id === eventId; });
    if (idx === -1) return;
    var swapIdx = idx + dir;
    if (swapIdx < 0 || swapIdx >= all.length) return;

    var temp = all[idx];
    all[idx] = all[swapIdx];
    all[swapIdx] = temp;

    for (var i = 0; i < all.length; i++) {
      all[i].sortOrder = i + 1;
    }
    Core.saveNow();
    renderTimelineWindow();
  }

  function getTimelineCategoryDef(catKey) {
    return TIMELINE_CATS.find(function (c) { return c.key === catKey; }) || TIMELINE_CATS[0];
  }

  function renderTimelineHeader() {
    if (!tlFilterPillsEl || !tlAxisSwitchEl) return;
    var all = Core.state.data.timelineEvents || [];

    var pillsHtml =
      '<button type="button" class="n-filter-pill' +
      (tlCategoryFilter === 'all' ? ' is-active' : '') +
      '" data-tl-cat="all"><span>전체</span><span class="n-filter-count">' + all.length + '</span></button>';

    pillsHtml += TIMELINE_CATS.map(function (c) {
      var cnt = all.filter(function (x) { return (x.category || 'macro') === c.key; }).length;
      return (
        '<button type="button" class="n-filter-pill' +
        (tlCategoryFilter === c.key ? ' is-active' : '') +
        '" data-tl-cat="' + c.key + '">' +
        '  <span>' + Core.escapeHtml(c.label) + '</span>' +
        '  <span class="n-filter-count">' + cnt + '</span>' +
        '</button>'
      );
    }).join('');

    tlFilterPillsEl.innerHTML = pillsHtml;

    var catBtns = tlFilterPillsEl.querySelectorAll('[data-tl-cat]');
    for (var i = 0; i < catBtns.length; i++) {
      catBtns[i].addEventListener('click', function (ev) {
        tlCategoryFilter = ev.currentTarget.getAttribute('data-tl-cat') || 'all';
        renderTimelineWindow();
      });
    }

    tlAxisSwitchEl.innerHTML =
      '<button type="button" class="graph-mode-btn' +
      (tlAxisMode === 'chronology' ? ' is-active' : '') +
      '" data-tl-axis="chronology">시간축 연표 뷰</button>' +
      '<button type="button" class="graph-mode-btn' +
      (tlAxisMode === 'chapter' ? ' is-active' : '') +
      '" data-tl-axis="chapter">장(Chapter) 흐름 뷰</button>';

    var axBtns = tlAxisSwitchEl.querySelectorAll('[data-tl-axis]');
    for (var j = 0; j < axBtns.length; j++) {
      axBtns[j].addEventListener('click', function (ev) {
        tlAxisMode = ev.currentTarget.getAttribute('data-tl-axis') || 'chronology';
        renderTimelineWindow();
      });
    }
  }

  function renderTimelineBody() {
    if (!tlContentEl) return;
    var events = getSortedFilteredTimelineEvents();

    if (!events.length) {
      tlContentEl.innerHTML =
        '<div class="narrative-empty-state">' +
        '  <div style="color:var(--accent-gold);">' + Core.icons.clock + '</div>' +
        '  <div style="font-family:var(--font-serif);font-size:17px;color:var(--text-primary);font-weight:700;">등록된 연표 · 줄거리 항목이 없습니다</div>' +
        '  <div style="font-size:12.5px;line-height:1.6;">거시 세계사(판 이동·기후 대격변)부터 캐릭터 과거사, 본편 장(Chapter)별 에피소드 흐름까지 시간 순서대로 배치해 보세요.</div>' +
        '  <button type="button" class="btn btn-primary btn-sm" id="btn-tl-empty-add">+ 첫 연표 · 줄거리 추가</button>' +
        '</div>';
      tlContentEl.querySelector('#btn-tl-empty-add').addEventListener('click', function () {
        openTimelineModal(null);
      });
      return;
    }

    if (tlAxisMode === 'chronology') {
      var lastEra = null;
      var railParts = [];

      events.forEach(function (ev) {
        var eraKey = (ev.eraLabel || '').trim();
        if (eraKey && eraKey !== lastEra) {
          lastEra = eraKey;
          railParts.push(
            '<div class="timeline-era-divider"><span class="timeline-era-label">' +
              Core.escapeHtml(eraKey) +
              '</span></div>'
          );
        }

        var cDef = getTimelineCategoryDef(ev.category || 'macro');
        var accent = ev.color || cDef.defaultColor;
        var isHi = ev.id === highlightedTimelineId;

        var tagsHtml = Array.isArray(ev.tags) && ev.tags.length
          ? '<div class="pin-pop-tags">' +
            ev.tags
              .map(function (t) {
                return '<button type="button" class="pin-link-tag" data-tl-tag="' + Core.escapeHtml(t) + '">#' + Core.escapeHtml(t) + '</button>';
              })
              .join('') +
            '</div>'
          : '';

        railParts.push(
          '<article class="timeline-card' +
            (isHi ? ' is-highlighted' : '') +
            '" id="tl-card-' +
            Core.escapeHtml(ev.id) +
            '" data-tl-card="' +
            Core.escapeHtml(ev.id) +
            '" data-drag-id="' +
            Core.escapeHtml(ev.id) +
            '" data-drag-label="' +
            Core.escapeHtml(ev.title) +
            '" style="--tl-color:' +
            Core.escapeHtml(accent) +
            '">' +
            '  <div class="tl-card-top">' +
            '    <div class="tl-meta-badges">' +
            '      <span class="drag-grip-handle" data-drag-handle title="드래그하여 시간순 이동">' + Core.icons.grip + '</span>' +
            '      <span class="tl-cat-badge is-' + Core.escapeHtml(ev.category || 'macro') + '">' + Core.escapeHtml(cDef.label) + '</span>' +
            (ev.eraLabel ? '<span class="tl-time-chip">' + Core.escapeHtml(ev.eraLabel) + '</span>' : '') +
            (ev.chapterLabel ? '<span class="tl-chapter-chip">' + Core.escapeHtml(ev.chapterLabel) + '</span>' : '') +
            '    </div>' +
            '    <div style="display:inline-flex;align-items:center;gap:4px;">' +
            '      <button type="button" class="btn-xs" data-tl-up="' + Core.escapeHtml(ev.id) + '" title="시간순 위로 이동">위로</button>' +
            '      <button type="button" class="btn-xs" data-tl-down="' + Core.escapeHtml(ev.id) + '" title="시간순 아래로 이동">아래로</button>' +
            '      <button type="button" class="btn-xs" data-tl-edit="' + Core.escapeHtml(ev.id) + '">상세·편집</button>' +
            '      <button type="button" class="btn-xs" data-tl-del="' + Core.escapeHtml(ev.id) + '">삭제</button>' +
            '    </div>' +
            '  </div>' +
            '  <h3 class="tl-card-title">' + Core.escapeHtml(ev.title) + '</h3>' +
            (ev.body
              ? '<div class="tl-card-body">' + renderTextWithMentions(ev.body, 'timeline:' + ev.id) + '</div>'
              : '') +
            renderLinkedRefsChips(ev.linkedRefs) +
            tagsHtml +
            '</article>'
        );
      });

      tlContentEl.innerHTML = '<div class="timeline-rail">' + railParts.join('') + '</div>';
    } else {
      /* 장(Chapter) 단위 보드 뷰 */
      var groups = [];
      var groupMap = {};

      events.forEach(function (ev) {
        var rawChap = (ev.chapterLabel || '').trim();
        var chapKey = rawChap || (ev.eraLabel || '').trim() || '장(Chapter) 미지정 · 거시 배경사';
        var groupToken = rawChap ? 'chap:' + rawChap : '__KEEP__';
        if (!groupMap[chapKey]) {
          groupMap[chapKey] = { title: chapKey, groupToken: groupToken, items: [] };
          groups.push(groupMap[chapKey]);
        }
        groupMap[chapKey].items.push(ev);
      });

      tlContentEl.innerHTML =
        '<div class="chapter-groups-stack">' +
        groups
          .map(function (grp) {
            var cardsHtml = grp.items
              .map(function (ev) {
                var cDef = getTimelineCategoryDef(ev.category || 'macro');
                var accent = ev.color || cDef.defaultColor;
                var isHi = ev.id === highlightedTimelineId;
                return (
                  '<article class="chapter-plot-card' +
                  (isHi ? ' is-highlighted' : '') +
                  '" id="tl-card-' +
                  Core.escapeHtml(ev.id) +
                  '" data-tl-card="' +
                  Core.escapeHtml(ev.id) +
                  '" data-drag-id="' +
                  Core.escapeHtml(ev.id) +
                  '" data-drag-label="' +
                  Core.escapeHtml(ev.title) +
                  '" style="--tl-color:' +
                  Core.escapeHtml(accent) +
                  '">' +
                  '  <div class="tl-card-top">' +
                  '    <div class="tl-meta-badges">' +
                  '      <span class="drag-grip-handle" data-drag-handle title="드래그하여 순서 · 장(Chapter) 이동">' + Core.icons.grip + '</span>' +
                  '      <span class="tl-cat-badge is-' + Core.escapeHtml(ev.category || 'macro') + '">' + Core.escapeHtml(cDef.label) + '</span>' +
                  (ev.eraLabel ? '<span class="tl-time-chip">' + Core.escapeHtml(ev.eraLabel) + '</span>' : '') +
                  '    </div>' +
                  '    <div style="display:inline-flex;gap:4px;">' +
                  '      <button type="button" class="btn-xs" data-tl-edit="' + Core.escapeHtml(ev.id) + '">편집</button>' +
                  '      <button type="button" class="btn-xs" data-tl-del="' + Core.escapeHtml(ev.id) + '">삭제</button>' +
                  '    </div>' +
                  '  </div>' +
                  '  <h4 class="tl-card-title" style="font-size:15px;">' + Core.escapeHtml(ev.title) + '</h4>' +
                  (ev.body
                    ? '<div class="tl-card-body">' + renderTextWithMentions(ev.body, 'timeline:' + ev.id) + '</div>'
                    : '') +
                  renderLinkedRefsChips(ev.linkedRefs) +
                  '</article>'
                );
              })
              .join('');

            return (
              '<section class="chapter-group-box">' +
              '  <header class="chapter-group-header">' +
              '    <h3 class="chapter-group-title">' + Core.escapeHtml(grp.title) + '</h3>' +
              '    <span style="font-size:12px;color:var(--text-muted);font-family:var(--font-mono);">' + grp.items.length + '건</span>' +
              '  </header>' +
              '  <div class="chapter-cards-grid" data-drag-group="' + Core.escapeHtml(grp.groupToken) + '">' + cardsHtml + '</div>' +
              '</section>'
            );
          })
          .join('') +
        '</div>';
    }

    if (typeof Core.enableDragReorder === 'function') {
      Core.enableDragReorder(tlContentEl, {
        layout: tlAxisMode === 'chapter' ? 'grid' : 'vertical',
        onReorder: function (plan) {
          ensureTimelineSortOrders();
          var arr = Core.state.data.timelineEvents || [];
          arr.sort(function (a, b) {
            return (a.sortOrder || 0) - (b.sortOrder || 0);
          });
          var draggedObj = arr.find(function (x) { return x.id === plan.draggedId; });
          if (draggedObj && tlAxisMode === 'chapter' && plan.targetGroup && plan.targetGroup.indexOf('chap:') === 0) {
            draggedObj.chapterLabel = plan.targetGroup.slice(5);
          }
          Core.reorderArrayById(arr, 'id', plan.draggedId, plan.targetId, plan.insertAfter, true);
          Core.saveNow();
          renderTimelineWindow();
        }
      });
    }

    bindJumpChips(tlContentEl);

    var upBtns = tlContentEl.querySelectorAll('[data-tl-up]');
    for (var u = 0; u < upBtns.length; u++) {
      upBtns[u].addEventListener('click', function (ev) {
        ev.stopPropagation();
        moveTimelineOrder(ev.currentTarget.getAttribute('data-tl-up'), -1);
      });
    }

    var downBtns = tlContentEl.querySelectorAll('[data-tl-down]');
    for (var dn = 0; dn < downBtns.length; dn++) {
      downBtns[dn].addEventListener('click', function (ev) {
        ev.stopPropagation();
        moveTimelineOrder(ev.currentTarget.getAttribute('data-tl-down'), 1);
      });
    }

    var editBtns = tlContentEl.querySelectorAll('[data-tl-edit]');
    for (var ed = 0; ed < editBtns.length; ed++) {
      editBtns[ed].addEventListener('click', function (ev) {
        ev.stopPropagation();
        openTimelineModal(ev.currentTarget.getAttribute('data-tl-edit'));
      });
    }

    var delBtns = tlContentEl.querySelectorAll('[data-tl-del]');
    for (var dl = 0; dl < delBtns.length; dl++) {
      delBtns[dl].addEventListener('click', function (ev) {
        ev.stopPropagation();
        var targetId = ev.currentTarget.getAttribute('data-tl-del');
        var item = (Core.state.data.timelineEvents || []).find(function (x) { return x.id === targetId; });
        if (!item) return;
        if (!global.confirm('"' + item.title + '" 연표·줄거리 항목을 삭제하시겠습니까?')) return;
        Core.state.data.timelineEvents = Core.state.data.timelineEvents.filter(function (x) { return x.id !== targetId; });
        Core.saveNow();
        renderTimelineWindow();
        Core.toast('연표·줄거리 항목이 삭제되었습니다.');
      });
    }

    var tagFilterBtns = tlContentEl.querySelectorAll('[data-tl-tag]');
    for (var tf = 0; tf < tagFilterBtns.length; tf++) {
      tagFilterBtns[tf].addEventListener('click', function (ev) {
        ev.stopPropagation();
        tlSearchQuery = '#' + ev.currentTarget.getAttribute('data-tl-tag');
        if (tlSearchInputEl) tlSearchInputEl.value = tlSearchQuery;
        renderTimelineBody();
      });
    }

    /* 카드 더블클릭/더블탭으로도 상세 편집 모달 오픈 */
    var cards = tlContentEl.querySelectorAll('[data-tl-card]');
    for (var ci = 0; ci < cards.length; ci++) {
      cards[ci].addEventListener('dblclick', function (ev) {
        openTimelineModal(ev.currentTarget.getAttribute('data-tl-card'));
      });
    }
  }

  function renderTimelineWindow() {
    renderTimelineHeader();
    renderTimelineBody();
  }

  function openTimelineModal(eventId) {
    var d = Core.state.data;
    ensureTimelineSortOrders();
    var existing = eventId
      ? (d.timelineEvents || []).find(function (x) { return x.id === eventId; })
      : null;

    var initCat = existing
      ? (existing.category || 'macro')
      : (tlCategoryFilter !== 'all' ? tlCategoryFilter : 'macro');
    var selectedColor = existing && existing.color
      ? existing.color
      : getTimelineCategoryDef(initCat).defaultColor;

    var backlinks = existing ? collectBacklinks(existing.title, 'timeline', existing.id) : [];
    var backlinksHtml = existing
      ? '<div class="sheet-box">' +
        '  <div class="sheet-box-title"><span>역링크 목록 (@' + Core.escapeHtml(existing.title) + ' 언급 · 연결 문서)</span><span>' + backlinks.length + '건</span></div>' +
        (backlinks.length
          ? '<div class="pin-pop-tags">' +
            backlinks
              .map(function (b) {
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
              })
              .join('') +
            '</div>'
          : '<div class="form-hint">지도 거점이나 복선 카드 등에서 이 사건을 연결하거나 @멘션하면 자동 집계됩니다.</div>') +
        '</div>'
      : '';

    Core.openModal({
      title: existing ? '연표 · 줄거리 상세 편집' : '새 연표 · 줄거리 추가',
      subtitle: '거시 세계사부터 캐릭터 과거사, 본편 장(Chapter)별 줄거리까지 통합 관리합니다.',
      size: 'lg',
      bodyHtml:
        '<form id="form-timeline-event" class="form-stack">' +
        '  <div class="form-row">' +
        '    <div class="form-group">' +
        '      <label class="form-label" for="tl-title-in">사건 · 에피소드 제목</label>' +
        '      <input type="text" id="tl-title-in" class="form-input" value="' +
        Core.escapeHtml(existing ? existing.title : '') +
        '" placeholder="예: 남부 대륙 판 충돌과 대열곡 형성, 왕도 잠입전..." required />' +
        '    </div>' +
        '    <div class="form-group">' +
        '      <label class="form-label" for="tl-cat-sel">연표 · 줄거리 분류</label>' +
        '      <select id="tl-cat-sel" class="form-select">' +
        TIMELINE_CATS.map(function (c) {
          return '<option value="' + c.key + '"' + (c.key === initCat ? ' selected' : '') + '>' + Core.escapeHtml(c.label) + '</option>';
        }).join('') +
        '      </select>' +
        '    </div>' +
        '  </div>' +
        '  <div class="form-row">' +
        '    <div class="form-group">' +
        '      <label class="form-label">역사 연대 · 시점 (최대 4개 표시·스크롤 / 검색·신규 확인)</label>' +
        '      <div id="tl-picker-era"></div>' +
        '    </div>' +
        '    <div class="form-group">' +
        '      <label class="form-label">장(Chapter) · 에피소드 구분</label>' +
        '      <div id="tl-picker-chapter"></div>' +
        '    </div>' +
        '  </div>' +
        '  <div class="form-row">' +
        '    <div class="form-group">' +
        '      <label class="form-label">연관 인물 · 단체 · 지역 연결</label>' +
        '      <div id="tl-picker-refs"></div>' +
        '    </div>' +
        '    <div class="form-group">' +
        '      <label class="form-label">분류 키워드 태그</label>' +
        '      <div id="tl-picker-tags"></div>' +
        '    </div>' +
        '  </div>' +
        '  <div class="form-group">' +
        '    <label class="form-label" for="tl-body-in">사건 · 줄거리 상세 내용 (@이름 입력 시 자동 링크)</label>' +
        '    <textarea id="tl-body-in" class="form-textarea" style="min-height:130px;" placeholder="원인, 전개 흐름, 주요 인물 행적 및 세계관 변화...">' +
        Core.escapeHtml(existing ? existing.body || '' : '') +
        '</textarea>' +
        '  </div>' +
        '  <div class="form-group">' +
        '    <label class="form-label">타임라인 마커 강조 색상 (색상 휠 · 최근 5색 · 스포이드)</label>' +
        '    <div id="tl-color-picker"></div>' +
        '  </div>' +
        backlinksHtml +
        '</form>',
      footerHtml:
        '<button type="button" class="btn btn-ghost" data-modal-cancel>취소</button>' +
        '<button type="submit" form="form-timeline-event" class="btn btn-primary">' +
        (existing ? '변경사항 저장' : '연표에 추가') +
        '</button>',
      onMount: function (dialog) {
        var catSel = dialog.querySelector('#tl-cat-sel');

        var eraPicker = Core.mountSmartPicker(dialog.querySelector('#tl-picker-era'), {
          multiple: false,
          entityLabel: '연대/시점',
          selected: existing && existing.eraLabel ? [existing.eraLabel] : [],
          placeholder: '연대 검색 또는 새 시점 입력 (예: 신화 시대, 제3기 418년)...',
          getItems: function () {
            return Core.collectUniqueValues(d.timelineEvents, 'eraLabel', ['창세기 · 지각 형성기', '제1기 고대 제국기', '제2기 대분열기', '제3기 현재']).map(function (v) {
              return { id: v, label: v };
            });
          }
        });

        var chapterPicker = Core.mountSmartPicker(dialog.querySelector('#tl-picker-chapter'), {
          multiple: false,
          entityLabel: '장(Chapter)',
          selected: existing && existing.chapterLabel ? [existing.chapterLabel] : [],
          placeholder: '장 구분 검색 또는 새로 입력 (예: 프롤로그, 1부 1장)...',
          getItems: function () {
            return Core.collectUniqueValues(d.timelineEvents, 'chapterLabel', ['프롤로그', '1장', '2장', '3장', '막간']).map(function (v) {
              return { id: v, label: v };
            });
          }
        });

        var refsPicker = Core.mountSmartPicker(dialog.querySelector('#tl-picker-refs'), {
          multiple: true,
          allowCreate: false,
          entityLabel: '연관 항목',
          selected: existing && Array.isArray(existing.linkedRefs) ? existing.linkedRefs : [],
          placeholder: '인물 · 단체 · 지역 · 사전 · 복선 검색...',
          getItems: function () {
            var selfKey = existing ? 'timeline:' + existing.id : '';
            return getAllLinkableEntities()
              .filter(function (e) { return e.ref !== selfKey; })
              .map(function (e) {
                return { id: e.ref, label: e.name, sublabel: e.badge };
              });
          }
        });

        var tagsPicker = Core.mountSmartPicker(dialog.querySelector('#tl-picker-tags'), {
          multiple: true,
          entityLabel: '태그',
          selected: existing && Array.isArray(existing.tags) ? existing.tags : [],
          placeholder: '태그 검색 또는 새 태그 입력...',
          getItems: function () {
            return Core.collectUniqueValues(d.timelineEvents, 'tags', ['판이동', '기후격변', '전쟁', '조약', '각성', '전환점']).map(function (v) {
              return { id: v, label: v };
            });
          }
        });

        var colorPicker = Core.mountColorPicker(dialog.querySelector('#tl-color-picker'), {
          value: selectedColor,
          onChange: function (hex) {
            selectedColor = hex;
          }
        });

        if (!existing) {
          catSel.addEventListener('change', function () {
            var def = getTimelineCategoryDef(catSel.value);
            selectedColor = def.defaultColor;
            colorPicker.setValue(selectedColor);
          });
        }

        var blBtns = dialog.querySelectorAll('[data-tl-modal-bl-type]');
        for (var i = 0; i < blBtns.length; i++) {
          blBtns[i].addEventListener('click', function (ev) {
            var t = ev.currentTarget.getAttribute('data-tl-modal-bl-type');
            var id = ev.currentTarget.getAttribute('data-tl-modal-bl-id');
            Core.closeModal();
            Core.openEntityDetail(t, id);
          });
        }

        dialog.querySelector('[data-modal-cancel]').addEventListener('click', Core.closeModal);
        if (!existing) dialog.querySelector('#tl-title-in').focus();

        dialog.querySelector('#form-timeline-event').addEventListener('submit', function (ev) {
          ev.preventDefault();
          var titleVal = (dialog.querySelector('#tl-title-in').value || '').trim();
          if (!titleVal) return;

          var payload = {
            title: titleVal,
            category: catSel.value || 'macro',
            eraLabel: eraPicker.getSelected(),
            chapterLabel: chapterPicker.getSelected(),
            linkedRefs: refsPicker.getSelected(),
            tags: tagsPicker.getSelected(),
            body: (dialog.querySelector('#tl-body-in').value || '').trim(),
            color: selectedColor
          };

          if (existing) {
            Object.assign(existing, payload);
            highlightedTimelineId = existing.id;
          } else {
            var created = Object.assign(
              {
                id: Core.uid('tml'),
                sortOrder: (d.timelineEvents || []).length + 1,
                createdAt: new Date().toISOString()
              },
              payload
            );
            d.timelineEvents.push(created);
            highlightedTimelineId = created.id;
          }

          Core.saveNow();
          Core.closeModal();
          renderTimelineWindow();
          Core.toast('"' + titleVal + '" 연표·줄거리 항목이 저장되었습니다.', 'success');
        });
      }
    });
  }

  function buildTimelineDOM(container) {
    container.innerHTML =
      '<div class="narrative-page">' +
      '  <header class="narrative-header-bar">' +
      '    <div class="narrative-header-inner">' +
      '      <div class="narrative-top-row">' +
      '        <div class="narrative-filter-pills" id="tl-filter-pills" role="tablist" aria-label="연표 분류 필터"></div>' +
      '        <div style="display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
      '          <div class="graph-mode-switch" id="tl-axis-switch"></div>' +
      '          <button type="button" class="btn btn-primary btn-sm" id="btn-tl-new-event">+ 연표·줄거리 추가</button>' +
      '        </div>' +
      '      </div>' +
      '      <div class="narrative-sub-row">' +
      '        <div class="smart-picker-search-wrap" style="flex:1 1 260px;max-width:460px;">' +
      '          <span class="smart-picker-search-icon">' + Core.icons.search + '</span>' +
      '          <input type="text" class="smart-picker-search" id="tl-search-input" placeholder="사건 제목 · 연대 · 장(Chapter) · #태그 · @멘션 검색..." />' +
      '        </div>' +
      '        <span style="font-size:11.5px;color:var(--text-muted);">좌측 그립 드래그 앤 드롭으로 시간순·장(Chapter) 이동 · 더블클릭 편집</span>' +
      '      </div>' +
      '    </div>' +
      '  </header>' +
      '  <div class="narrative-scroll-area">' +
      '    <div class="narrative-content-wrap" id="tl-content-wrap"></div>' +
      '  </div>' +
      '</div>';

    tlFilterPillsEl = container.querySelector('#tl-filter-pills');
    tlAxisSwitchEl = container.querySelector('#tl-axis-switch');
    tlSearchInputEl = container.querySelector('#tl-search-input');
    tlContentEl = container.querySelector('#tl-content-wrap');

    container.querySelector('#btn-tl-new-event').addEventListener('click', function () {
      openTimelineModal(null);
    });

    tlSearchInputEl.addEventListener('input', function () {
      tlSearchQuery = tlSearchInputEl.value || '';
      renderTimelineBody();
    });
  }

  function focusAndOpenTimelineEvent(eventId) {
    var item = (Core.state.data.timelineEvents || []).find(function (x) { return x.id === eventId; });
    if (!item) return;
    tlCategoryFilter = 'all';
    tlSearchQuery = '';
    if (tlSearchInputEl) tlSearchInputEl.value = '';
    highlightedTimelineId = item.id;
    renderTimelineWindow();
    requestAnimationFrame(function () {
      var el = tlContainer && tlContainer.querySelector('#tl-card-' + item.id);
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      openTimelineModal(item.id);
    });
  }

  /* ========================================================================
     3. [창 5] 독립 복선(Foreshadowing) 전용 수첩 모듈 (#window-foreshadow)
     ======================================================================== */
  var fsContainer = null;
  var fsFilterPillsEl = null;
  var fsProgressWrapEl = null;
  var fsSearchInputEl = null;
  var fsPrioritySelectEl = null;
  var fsContentEl = null;

  var fsStatusFilter = 'all'; // 'all' | 'unrecovered' | 'in_progress' | 'recovered'
  var fsPriorityFilter = 'all'; // 'all' | 'high' | 'normal'
  var fsSearchQuery = '';
  var highlightedForeshadowId = null;

  function getFilteredForeshadowings() {
    var list = (Core.state.data.foreshadowings || []).slice();

    if (fsStatusFilter !== 'all') {
      list = list.filter(function (f) {
        return (f.status || 'unrecovered') === fsStatusFilter;
      });
    }

    if (fsPriorityFilter !== 'all') {
      list = list.filter(function (f) {
        return (f.priority || 'normal') === fsPriorityFilter;
      });
    }

    var q = fsSearchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(function (f) {
        var inTitle = String(f.title || '').toLowerCase().indexOf(q) !== -1;
        var inPlant = String(f.plantedAt || '').toLowerCase().indexOf(q) !== -1;
        var inPayoff = String(f.payoffPlan || '').toLowerCase().indexOf(q) !== -1;
        var inBody = String(f.body || '').toLowerCase().indexOf(q) !== -1;
        return inTitle || inPlant || inPayoff || inBody;
      });
    }

    return list;
  }

  function renderForeshadowHeader() {
    if (!fsFilterPillsEl || !fsProgressWrapEl) return;
    var all = Core.state.data.foreshadowings || [];
    var total = all.length;
    var cntUnrec = all.filter(function (x) { return (x.status || 'unrecovered') === 'unrecovered'; }).length;
    var cntProg = all.filter(function (x) { return x.status === 'in_progress'; }).length;
    var cntRec = all.filter(function (x) { return x.status === 'recovered'; }).length;

    var countsMap = {
      unrecovered: cntUnrec,
      in_progress: cntProg,
      recovered: cntRec
    };

    var pillsHtml =
      '<button type="button" class="n-filter-pill' +
      (fsStatusFilter === 'all' ? ' is-active' : '') +
      '" data-fs-status="all"><span>전체</span><span class="n-filter-count">' + total + '</span></button>';

    pillsHtml += FORESHADOW_STATES.map(function (st) {
      return (
        '<button type="button" class="n-filter-pill' +
        (fsStatusFilter === st.key ? ' is-active' : '') +
        '" data-fs-status="' + st.key + '">' +
        '  <span>' + Core.escapeHtml(st.label) + '</span>' +
        '  <span class="n-filter-count">' + countsMap[st.key] + '</span>' +
        '</button>'
      );
    }).join('');

    fsFilterPillsEl.innerHTML = pillsHtml;

    var sBtns = fsFilterPillsEl.querySelectorAll('[data-fs-status]');
    for (var i = 0; i < sBtns.length; i++) {
      sBtns[i].addEventListener('click', function (ev) {
        fsStatusFilter = ev.currentTarget.getAttribute('data-fs-status') || 'all';
        renderForeshadowWindow();
      });
    }

    var pctRec = total ? Math.round((cntRec / total) * 100) : 0;
    var wRec = total ? ((cntRec / total) * 100).toFixed(1) : '0';
    var wProg = total ? ((cntProg / total) * 100).toFixed(1) : '0';
    var wUnrec = total ? ((cntUnrec / total) * 100).toFixed(1) : '0';

    fsProgressWrapEl.innerHTML =
      '<div class="foreshadow-progress-bar" title="회수 완료 / 진행 중 / 미회수 비율">' +
      '  <span class="fs-prog-seg-recovered" style="width:' + wRec + '%"></span>' +
      '  <span class="fs-prog-seg-progress" style="width:' + wProg + '%"></span>' +
      '  <span class="fs-prog-seg-unrecovered" style="width:' + wUnrec + '%"></span>' +
      '</div>' +
      '<span style="font-size:11.5px;font-family:var(--font-mono);color:var(--text-secondary);white-space:nowrap;">회수율 ' +
      pctRec +
      '%</span>';
  }

  function renderForeshadowBody() {
    if (!fsContentEl) return;
    var cards = getFilteredForeshadowings();

    if (!cards.length) {
      fsContentEl.innerHTML =
        '<div class="narrative-empty-state">' +
        '  <div style="color:var(--accent-gold);">' + Core.icons.spark + '</div>' +
        '  <div style="font-family:var(--font-serif);font-size:17px;color:var(--text-primary);font-weight:700;">기록된 복선 카드가 없습니다</div>' +
        '  <div style="font-size:12.5px;line-height:1.6;">캐릭터 설정과 섞이지 않는 독립 복선 수첩입니다. 단서를 심어둔 시점과 회수 계획을 적고 @멘션으로 인물·지역·사건을 엮어 추적해 보세요.</div>' +
        '  <button type="button" class="btn btn-primary btn-sm" id="btn-fs-empty-add">+ 첫 복선 카드 작성</button>' +
        '</div>';
      fsContentEl.querySelector('#btn-fs-empty-add').addEventListener('click', function () {
        openForeshadowModal(null);
      });
      return;
    }

    fsContentEl.innerHTML =
      '<div class="foreshadow-grid">' +
      cards
        .map(function (fs) {
          var st = fs.status || 'unrecovered';
          var isHi = fs.id === highlightedForeshadowId;
          var isHighPrio = fs.priority === 'high';

          var switcherHtml =
            '<div class="fs-status-switcher" role="group" aria-label="복선 회수 상태 전환">' +
            FORESHADOW_STATES.map(function (def) {
              return (
                '<button type="button" class="fs-state-btn' +
                (st === def.key ? ' is-active' : '') +
                '" data-fs-card-id="' +
                Core.escapeHtml(fs.id) +
                '" data-set-fstate="' +
                def.key +
                '">' +
                Core.escapeHtml(def.label) +
                '</button>'
              );
            }).join('') +
            '</div>';

          var routeHtml = (fs.plantedAt || fs.payoffPlan)
            ? '<div class="fs-route-box">' +
              (fs.plantedAt ? '<span>투척 시점: <strong>' + Core.escapeHtml(fs.plantedAt) + '</strong></span>' : '') +
              (fs.payoffPlan ? '<span>회수 지점: <strong>' + Core.escapeHtml(fs.payoffPlan) + '</strong></span>' : '') +
              '</div>'
            : '';

          return (
            '<article class="foreshadow-card status-' +
            Core.escapeHtml(st) +
            (isHi ? ' is-highlighted' : '') +
            '" id="fs-card-' +
            Core.escapeHtml(fs.id) +
            '" data-fs-card="' +
            Core.escapeHtml(fs.id) +
            '" data-drag-id="' +
            Core.escapeHtml(fs.id) +
            '" data-drag-label="' +
            Core.escapeHtml(fs.title) +
            '">' +
            '  <div class="tl-card-top">' +
            '    <div style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;">' +
            '      <span class="drag-grip-handle" data-drag-handle title="드래그하여 복선 카드 순서 이동">' + Core.icons.grip + '</span>' +
            switcherHtml +
            '    </div>' +
            '    <div style="display:inline-flex;align-items:center;gap:5px;">' +
            (isHighPrio ? '<span class="tl-cat-badge is-macro">핵심 복선</span>' : '') +
            '      <button type="button" class="btn-xs" data-fs-edit="' + Core.escapeHtml(fs.id) + '">상세·편집</button>' +
            '      <button type="button" class="btn-xs" data-fs-del="' + Core.escapeHtml(fs.id) + '">삭제</button>' +
            '    </div>' +
            '  </div>' +
            '  <h3 class="tl-card-title" style="font-size:16px;">' + Core.escapeHtml(fs.title) + '</h3>' +
            routeHtml +
            (fs.body
              ? '<div class="tl-card-body">' + renderTextWithMentions(fs.body, 'foreshadow:' + fs.id) + '</div>'
              : '') +
            renderLinkedRefsChips(fs.linkedRefs) +
            '</article>'
          );
        })
        .join('') +
      '</div>';

    if (typeof Core.enableDragReorder === 'function') {
      Core.enableDragReorder(fsContentEl, {
        layout: 'grid',
        onReorder: function (plan) {
          if (Core.reorderArrayById(Core.state.data.foreshadowings, 'id', plan.draggedId, plan.targetId, plan.insertAfter, false)) {
            Core.saveNow();
            renderForeshadowWindow();
          }
        }
      });
    }

    bindJumpChips(fsContentEl);

    /* 카드 내 원클릭 상태 전환 */
    var stateBtns = fsContentEl.querySelectorAll('[data-set-fstate]');
    for (var i = 0; i < stateBtns.length; i++) {
      stateBtns[i].addEventListener('click', function (ev) {
        ev.stopPropagation();
        var cid = ev.currentTarget.getAttribute('data-fs-card-id');
        var nextState = ev.currentTarget.getAttribute('data-set-fstate');
        var target = (Core.state.data.foreshadowings || []).find(function (x) { return x.id === cid; });
        if (!target || target.status === nextState) return;
        target.status = nextState;
        target.updatedAt = new Date().toISOString();
        Core.saveNow();
        renderForeshadowWindow();
      });
    }

    var editBtns = fsContentEl.querySelectorAll('[data-fs-edit]');
    for (var j = 0; j < editBtns.length; j++) {
      editBtns[j].addEventListener('click', function (ev) {
        ev.stopPropagation();
        openForeshadowModal(ev.currentTarget.getAttribute('data-fs-edit'));
      });
    }

    var delBtns = fsContentEl.querySelectorAll('[data-fs-del]');
    for (var k = 0; k < delBtns.length; k++) {
      delBtns[k].addEventListener('click', function (ev) {
        ev.stopPropagation();
        var cid = ev.currentTarget.getAttribute('data-fs-del');
        var item = (Core.state.data.foreshadowings || []).find(function (x) { return x.id === cid; });
        if (!item) return;
        if (!global.confirm('"' + item.title + '" 복선 카드를 삭제하시겠습니까?')) return;
        Core.state.data.foreshadowings = Core.state.data.foreshadowings.filter(function (x) { return x.id !== cid; });
        Core.saveNow();
        renderForeshadowWindow();
        Core.toast('복선 카드가 삭제되었습니다.');
      });
    }

    var cardEls = fsContentEl.querySelectorAll('[data-fs-card]');
    for (var c = 0; c < cardEls.length; c++) {
      cardEls[c].addEventListener('dblclick', function (ev) {
        openForeshadowModal(ev.currentTarget.getAttribute('data-fs-card'));
      });
    }
  }

  function renderForeshadowWindow() {
    renderForeshadowHeader();
    renderForeshadowBody();
  }

  function collectMilestoneSuggestions() {
    var d = Core.state.data;
    var vals = [];
    (d.timelineEvents || []).forEach(function (te) {
      if (te.chapterLabel) vals.push(te.chapterLabel);
      if (te.title) vals.push(te.title);
    });
    (d.foreshadowings || []).forEach(function (fs) {
      if (fs.plantedAt) vals.push(fs.plantedAt);
      if (fs.payoffPlan) vals.push(fs.payoffPlan);
    });
    return Core.collectUniqueValues(
      vals.map(function (v) { return { v: v }; }),
      'v',
      ['프롤로그', '1장', '2장', '중반부 전환점', '후반부 클라이맥스']
    );
  }

  function openForeshadowModal(cardId) {
    var d = Core.state.data;
    var existing = cardId
      ? (d.foreshadowings || []).find(function (x) { return x.id === cardId; })
      : null;

    var initStatus = existing
      ? (existing.status || 'unrecovered')
      : (fsStatusFilter !== 'all' ? fsStatusFilter : 'unrecovered');
    var initPriority = existing ? (existing.priority || 'normal') : 'normal';

    var backlinks = existing ? collectBacklinks(existing.title, 'foreshadow', existing.id) : [];
    var backlinksHtml = existing
      ? '<div class="sheet-box">' +
        '  <div class="sheet-box-title"><span>역링크 목록 (@' + Core.escapeHtml(existing.title) + ' 언급 문서)</span><span>' + backlinks.length + '건</span></div>' +
        (backlinks.length
          ? '<div class="pin-pop-tags">' +
            backlinks
              .map(function (b) {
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
              })
              .join('') +
            '</div>'
          : '<div class="form-hint">다른 줄거리나 문서에서 @' + Core.escapeHtml(existing.title) + ' 형태로 언급하면 자동 집계됩니다.</div>') +
        '</div>'
      : '';

    Core.openModal({
      title: existing ? '독립 복선 카드 상세 · 편집' : '새 복선 카드 작성',
      subtitle: '[미회수] · [진행 중] · [회수 완료] 상태 추적 및 연관 인물·지역·사건 @멘션 연결',
      size: 'lg',
      bodyHtml:
        '<form id="form-foreshadow-card" class="form-stack">' +
        '  <div class="form-group">' +
        '    <label class="form-label" for="fsh-title-in">복선 제목 / 핵심 단서명</label>' +
        '    <input type="text" id="fsh-title-in" class="form-input" value="' +
        Core.escapeHtml(existing ? existing.title : '') +
        '" placeholder="예: 부러진 은빛 회중시계의 두 번째 주인, 북부 빙하 아래 잠든 호흡음..." required />' +
        '  </div>' +
        '  <div class="form-row">' +
        '    <div class="form-group">' +
        '      <label class="form-label" for="fsh-status-sel">회수 진행 상태</label>' +
        '      <select id="fsh-status-sel" class="form-select">' +
        FORESHADOW_STATES.map(function (st) {
          return '<option value="' + st.key + '"' + (st.key === initStatus ? ' selected' : '') + '>' + Core.escapeHtml(st.label) + '</option>';
        }).join('') +
        '      </select>' +
        '    </div>' +
        '    <div class="form-group">' +
        '      <label class="form-label" for="fsh-prio-sel">복선 비중</label>' +
        '      <select id="fsh-prio-sel" class="form-select">' +
        '        <option value="high"' + (initPriority === 'high' ? ' selected' : '') + '>핵심 복선 (메인 서사 관통)</option>' +
        '        <option value="normal"' + (initPriority === 'normal' ? ' selected' : '') + '>일반 복선 (에피소드·인물 서사)</option>' +
        '      </select>' +
        '    </div>' +
        '  </div>' +
        '  <div class="form-row">' +
        '    <div class="form-group">' +
        '      <label class="form-label">단서 투척 시점 · 장 (최대 4개 표시·스크롤 / 검색)</label>' +
        '      <div id="fsh-picker-planted"></div>' +
        '    </div>' +
        '    <div class="form-group">' +
        '      <label class="form-label">회수 예정 · 완료 지점</label>' +
        '      <div id="fsh-picker-payoff"></div>' +
        '    </div>' +
        '  </div>' +
        '  <div class="form-group">' +
        '    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">' +
        '      <label class="form-label">연관 인물 · 지역 · 사건 · 줄거리 엮기</label>' +
        '      <button type="button" class="btn-xs" id="btn-insert-mentions-body">선택 항목 본문에 @멘션 삽입</button>' +
        '    </div>' +
        '    <div id="fsh-picker-refs"></div>' +
        '  </div>' +
        '  <div class="form-group">' +
        '    <label class="form-label" for="fsh-body-in">복선 상세 메모 및 회수 연출 구상 (@이름 입력 시 자동 링크)</label>' +
        '    <textarea id="fsh-body-in" class="form-textarea" style="min-height:130px;" placeholder="예: 1장에서 @루시안 이 주운 단검 문양이 사실 @대열곡대 심층 유적의 봉인 열쇠임이 후반부에 밝혀진다...">' +
        Core.escapeHtml(existing ? existing.body || '' : '') +
        '</textarea>' +
        '  </div>' +
        backlinksHtml +
        '</form>',
      footerHtml:
        '<button type="button" class="btn btn-ghost" data-modal-cancel>취소</button>' +
        '<button type="submit" form="form-foreshadow-card" class="btn btn-primary">' +
        (existing ? '변경사항 저장' : '복선 수첩에 등록') +
        '</button>',
      onMount: function (dialog) {
        var plantedPicker = Core.mountSmartPicker(dialog.querySelector('#fsh-picker-planted'), {
          multiple: false,
          entityLabel: '투척 시점',
          selected: existing && existing.plantedAt ? [existing.plantedAt] : [],
          placeholder: '기존 장·사건 검색 또는 새 시점 입력...',
          getItems: function () {
            return collectMilestoneSuggestions().map(function (v) { return { id: v, label: v }; });
          }
        });

        var payoffPicker = Core.mountSmartPicker(dialog.querySelector('#fsh-picker-payoff'), {
          multiple: false,
          entityLabel: '회수 지점',
          selected: existing && existing.payoffPlan ? [existing.payoffPlan] : [],
          placeholder: '회수 예정 장·사건 검색 또는 새로 입력...',
          getItems: function () {
            return collectMilestoneSuggestions().map(function (v) { return { id: v, label: v }; });
          }
        });

        var refsPicker = Core.mountSmartPicker(dialog.querySelector('#fsh-picker-refs'), {
          multiple: true,
          allowCreate: false,
          entityLabel: '연관 항목',
          selected: existing && Array.isArray(existing.linkedRefs) ? existing.linkedRefs : [],
          placeholder: '인물 · 단체 · 지역 · 사건 · 사전 검색...',
          getItems: function () {
            var selfKey = existing ? 'foreshadow:' + existing.id : '';
            return getAllLinkableEntities()
              .filter(function (e) { return e.ref !== selfKey; })
              .map(function (e) {
                return { id: e.ref, label: e.name, sublabel: e.badge };
              });
          }
        });

        var bodyTextarea = dialog.querySelector('#fsh-body-in');
        dialog.querySelector('#btn-insert-mentions-body').addEventListener('click', function () {
          var chosenRefs = refsPicker.getSelected();
          if (!chosenRefs.length) {
            Core.toast('아래 목록에서 엮을 항목을 먼저 선택해 주세요.');
            return;
          }
          var lookup = {};
          getAllLinkableEntities().forEach(function (e) { lookup[e.ref] = e.name; });
          var tokens = chosenRefs
            .map(function (r) { return lookup[r] ? '@' + lookup[r] : ''; })
            .filter(Boolean)
            .filter(function (tok) { return (bodyTextarea.value || '').indexOf(tok) === -1; });
          if (tokens.length > 0) {
            bodyTextarea.value = (bodyTextarea.value ? bodyTextarea.value + '\n' : '') + tokens.join(' ');
            bodyTextarea.focus();
          } else {
            Core.toast('선택된 항목들이 이미 본문에 @멘션되어 있습니다.');
          }
        });

        var blBtns = dialog.querySelectorAll('[data-fs-modal-bl-type]');
        for (var i = 0; i < blBtns.length; i++) {
          blBtns[i].addEventListener('click', function (ev) {
            var t = ev.currentTarget.getAttribute('data-fs-modal-bl-type');
            var id = ev.currentTarget.getAttribute('data-fs-modal-bl-id');
            Core.closeModal();
            Core.openEntityDetail(t, id);
          });
        }

        dialog.querySelector('[data-modal-cancel]').addEventListener('click', Core.closeModal);
        if (!existing) dialog.querySelector('#fsh-title-in').focus();

        dialog.querySelector('#form-foreshadow-card').addEventListener('submit', function (ev) {
          ev.preventDefault();
          var titleVal = (dialog.querySelector('#fsh-title-in').value || '').trim();
          if (!titleVal) return;

          var now = new Date().toISOString();
          var payload = {
            title: titleVal,
            status: dialog.querySelector('#fsh-status-sel').value || 'unrecovered',
            priority: dialog.querySelector('#fsh-prio-sel').value || 'normal',
            plantedAt: plantedPicker.getSelected(),
            payoffPlan: payoffPicker.getSelected(),
            linkedRefs: refsPicker.getSelected(),
            body: (bodyTextarea.value || '').trim(),
            updatedAt: now
          };

          if (existing) {
            Object.assign(existing, payload);
            highlightedForeshadowId = existing.id;
          } else {
            var created = Object.assign(
              {
                id: Core.uid('fsh'),
                createdAt: now
              },
              payload
            );
            d.foreshadowings.push(created);
            highlightedForeshadowId = created.id;
          }

          Core.saveNow();
          Core.closeModal();
          renderForeshadowWindow();
          Core.toast('"' + titleVal + '" 복선 카드가 저장되었습니다.', 'success');
        });
      }
    });
  }

  function buildForeshadowDOM(container) {
    container.innerHTML =
      '<div class="narrative-page">' +
      '  <header class="narrative-header-bar">' +
      '    <div class="narrative-header-inner">' +
      '      <div class="narrative-top-row">' +
      '        <div class="narrative-filter-pills" id="fs-filter-pills" role="tablist" aria-label="복선 상태 필터"></div>' +
      '        <div style="display:inline-flex;align-items:center;gap:12px;flex-wrap:wrap;">' +
      '          <div class="foreshadow-progress-wrap" id="fs-progress-wrap"></div>' +
      '          <button type="button" class="btn btn-primary btn-sm" id="btn-fs-new-card">+ 새 복선 기록</button>' +
      '        </div>' +
      '      </div>' +
      '      <div class="narrative-sub-row">' +
      '        <div style="display:flex;gap:8px;flex:1 1 280px;max-width:540px;">' +
      '          <div class="smart-picker-search-wrap" style="flex:1 1 auto;">' +
      '            <span class="smart-picker-search-icon">' + Core.icons.search + '</span>' +
      '            <input type="text" class="smart-picker-search" id="fs-search-input" placeholder="복선 제목 · 투척/회수 시점 · @멘션 본문 검색..." />' +
      '          </div>' +
      '          <select id="fs-priority-select" class="form-select" style="width:auto;height:33px;padding:0 10px;font-size:12px;">' +
      '            <option value="all">비중 전체</option>' +
      '            <option value="high">핵심 복선만</option>' +
      '            <option value="normal">일반 복선만</option>' +
      '          </select>' +
      '        </div>' +
      '        <span style="font-size:11.5px;color:var(--text-muted);">좌측 그립 드래그 앤 드롭으로 순서 변경 · 상태 버튼 클릭 시 즉시 전환</span>' +
      '      </div>' +
      '    </div>' +
      '  </header>' +
      '  <div class="narrative-scroll-area">' +
      '    <div class="narrative-content-wrap" id="fs-content-wrap"></div>' +
      '  </div>' +
      '</div>';

    fsFilterPillsEl = container.querySelector('#fs-filter-pills');
    fsProgressWrapEl = container.querySelector('#fs-progress-wrap');
    fsSearchInputEl = container.querySelector('#fs-search-input');
    fsPrioritySelectEl = container.querySelector('#fs-priority-select');
    fsContentEl = container.querySelector('#fs-content-wrap');

    container.querySelector('#btn-fs-new-card').addEventListener('click', function () {
      openForeshadowModal(null);
    });

    fsSearchInputEl.addEventListener('input', function () {
      fsSearchQuery = fsSearchInputEl.value || '';
      renderForeshadowBody();
    });

    fsPrioritySelectEl.addEventListener('change', function () {
      fsPriorityFilter = fsPrioritySelectEl.value || 'all';
      renderForeshadowBody();
    });
  }

  function focusAndOpenForeshadowCard(cardId) {
    var item = (Core.state.data.foreshadowings || []).find(function (x) { return x.id === cardId; });
    if (!item) return;
    fsStatusFilter = 'all';
    fsPriorityFilter = 'all';
    fsSearchQuery = '';
    if (fsSearchInputEl) fsSearchInputEl.value = '';
    if (fsPrioritySelectEl) fsPrioritySelectEl.value = 'all';
    highlightedForeshadowId = item.id;
    renderForeshadowWindow();
    requestAnimationFrame(function () {
      var el = fsContainer && fsContainer.querySelector('#fs-card-' + item.id);
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      openForeshadowModal(item.id);
    });
  }

  /* ------------------------------------------------------------------------
     4. 두 창(timeline / foreshadow) 모듈 등록
     ------------------------------------------------------------------------ */
  Core.registerModule('timeline', {
    init: function (container) {
      tlContainer = container;
      buildTimelineDOM(container);
      renderTimelineWindow();
    },
    render: function () {
      renderTimelineWindow();
    },
    onActivate: function () {
      renderTimelineWindow();
    },
    openEvent: focusAndOpenTimelineEvent
  });

  Core.registerModule('foreshadow', {
    init: function (container) {
      fsContainer = container;
      buildForeshadowDOM(container);
      renderForeshadowWindow();
    },
    render: function () {
      renderForeshadowWindow();
    },
    onActivate: function () {
      renderForeshadowWindow();
    },
    openCard: focusAndOpenForeshadowCard
  });
})(window);
