/* ==========================================================================
   WorldStudio — [Part 3] 판타지 양피지 책 스타일 세계관 대사전 (part3-codex.js)
   구현 범위:
   - 하위 카테고리 책갈피 구조 ("전체" 탭 제외 · 양피지 톤 조화 색상 계열 · 책 두께 게이지 제거)
   - [다음 >] 클릭 시 마지막 페이지 다음이면 자동으로 새 페이지 집필 화면 전환
   - 상단 인라인 클릭 편집 제목("새 설정 페이지 제목") & 가로 1줄 부제("부제") — 괄호 안내문 제거
   - 판타지 지도 색감 + 흰색 점 그리드 본문 상세기록 보드 (공간 부족 시 자동 세로 확장):
     * PowerPoint 스타일 투명 테두리 텍스트 상자 (우측 상단 [잠금]/[삭제], 외부 클릭 시 투명화+수정 가능, 잠금 후 1클릭 시 [해제] 표시, X·Y축 확대·축소 자유 조절)
     * 다중 이미지 자유 배치 (이동·크기·잠금/1클릭 해제) + 기본 좌상단 글 작성(@멘션 보존)
   - 최하단 카테고리 · 색인 키워드 배치 & 하단 [새 페이지 추가] 버튼
   ========================================================================== */

(function (global) {
  'use strict';

  var Core = global.WorldCore;
  if (!Core) {
    console.error('[Part3-Codex] WorldCore가 로드되지 않았습니다.');
    return;
  }

  var CHARS_PER_PAGE = 600;

  var WARM_DEFAULT_COLORS = {
    cat_term: '#b57b28',
    cat_magic: '#8c4a27',
    cat_creature: '#9b3b2e',
    cat_ecology: '#5f7339',
    cat_culture: '#7a4c3a'
  };

  var LEGACY_COOL_COLORS = {
    '#d4a853': true,
    '#6fa3eb': true,
    '#7bc490': true,
    '#56b6c2': true,
    '#b48ead': true,
    '#4d7ec4': true,
    '#4f9162': true,
    '#3b8c96': true,
    '#94618e': true
  };

  /* DOM 참조 */
  var containerEl = null;
  var bookmarksEl = null;
  var spreadEl = null;
  var leftRunningHeadEl = null;
  var searchInputEl = null;
  var sortSelectEl = null;
  var entryListEl = null;
  var leftFooterEl = null;
  var rightPageEl = null;

  /* 런타임 상태 */
  var activeCategoryId = 'cat_term';
  var searchQuery = '';
  var sortMode = 'order'; // 'order' | 'title' | 'recent'
  var selectedEntryId = null;
  var pageMode = 'read'; // 'read' | 'create' | 'edit'
  var mobileShowingRightPage = false;
  var activeEditorOutsideDown = null;

  /* ------------------------------------------------------------------------
     1. 카테고리 양피지 색상 계열 보장 및 페이지 번호 산출
     ------------------------------------------------------------------------ */
  function ensureDefaultCategories() {
    var d = Core.state.data;
    if (!Array.isArray(d.codexCategories) || d.codexCategories.length === 0) {
      d.codexCategories = [
        { id: 'cat_term', name: '용어', color: WARM_DEFAULT_COLORS.cat_term, isDefault: true },
        { id: 'cat_magic', name: '마법', color: WARM_DEFAULT_COLORS.cat_magic, isDefault: true },
        { id: 'cat_creature', name: '생물', color: WARM_DEFAULT_COLORS.cat_creature, isDefault: true },
        { id: 'cat_ecology', name: '생태', color: WARM_DEFAULT_COLORS.cat_ecology, isDefault: true },
        { id: 'cat_culture', name: '문화', color: WARM_DEFAULT_COLORS.cat_culture, isDefault: true }
      ];
    } else {
      /* 기존 기본 카테고리의 차가운 네온 색상을 양피지 계열 색상으로 자연스럽게 보정 */
      for (var i = 0; i < d.codexCategories.length; i++) {
        var c = d.codexCategories[i];
        var warmHex = WARM_DEFAULT_COLORS[c.id];
        if (warmHex && (!c.color || LEGACY_COOL_COLORS[String(c.color).toLowerCase()])) {
          c.color = warmHex;
        }
      }
    }
    if (!Array.isArray(d.codexEntries)) {
      d.codexEntries = [];
    }
    if (!d.codexCategories.some(function (c) { return c.id === activeCategoryId; })) {
      activeCategoryId = d.codexCategories[0].id;
    }
  }

  function getCategoryById(catId) {
    var cats = Core.state.data.codexCategories || [];
    return cats.find(function (c) { return c.id === catId; }) || cats[0] || { id: 'cat_term', name: '용어', color: '#b57b28' };
  }

  function calcEntryTextLength(entry) {
    if (!entry) return 0;
    var boxLen = Array.isArray(entry.bodyTextBoxes)
      ? entry.bodyTextBoxes.reduce(function (acc, tb) { return acc + String(tb.text || '').length; }, 0)
      : 0;
    var imgEquiv = Array.isArray(entry.bodyImages) ? entry.bodyImages.length * 160 : 0;
    return String(entry.body || '').length + String(entry.subtitle || '').length + boxLen + imgEquiv;
  }

  function calcEntryPages(entry) {
    if (!entry) return 1;
    var len = calcEntryTextLength(entry);
    return Math.max(1, Math.ceil(Math.max(1, len) / CHARS_PER_PAGE));
  }

  function computeBookPagination() {
    var entries = Core.state.data.codexEntries || [];
    var pageMap = {};
    var cursor = 1;

    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      var span = calcEntryPages(e);
      pageMap[e.id] = {
        startPage: cursor,
        endPage: cursor + span - 1,
        span: span
      };
      cursor += span;
    }

    var totalPages = entries.length === 0 ? 0 : cursor - 1;
    return {
      totalEntries: entries.length,
      totalPages: totalPages,
      pageMap: pageMap
    };
  }

  function triggerPageInsertAnimation() {
    if (!rightPageEl) return;
    rightPageEl.classList.remove('is-inserting-page');
    void rightPageEl.offsetWidth;
    rightPageEl.classList.add('is-inserting-page');
  }

  /* ------------------------------------------------------------------------
     2. @멘션 파서 & 역링크 집계 헬퍼
     ------------------------------------------------------------------------ */
  function renderBodyWithMentions(rawText, selfEntryId) {
    if (!rawText) return '';
    if (typeof Core.renderMentionsHtml === 'function') {
      return Core.renderMentionsHtml(rawText, 'codex', selfEntryId);
    }
    return Core.escapeHtml(rawText);
  }

  function collectBacklinksForCodexEntry(entry) {
    if (!entry || !entry.title) return [];
    if (typeof Core.collectBacklinks === 'function') {
      return Core.collectBacklinks('codex', entry.id, entry.title);
    }
    return [];
  }

  /* ------------------------------------------------------------------------
     3. 필터링 · 정렬된 목차 목록 조회
     ------------------------------------------------------------------------ */
  function getFilteredEntries() {
    ensureDefaultCategories();
    var entries = (Core.state.data.codexEntries || []).filter(function (e) {
      return e.categoryId === activeCategoryId;
    });

    var q = searchQuery.trim().toLowerCase();
    if (q) {
      var cleanQ = q.charAt(0) === '#' ? q.slice(1) : q;
      entries = entries.filter(function (e) {
        var inTitle = String(e.title || '').toLowerCase().indexOf(cleanQ) !== -1;
        var inSub = String(e.subtitle || '').toLowerCase().indexOf(cleanQ) !== -1;
        var inBody = String(e.body || '').toLowerCase().indexOf(cleanQ) !== -1;
        var inBoxes = Array.isArray(e.bodyTextBoxes) && e.bodyTextBoxes.some(function (tb) {
          return String(tb.text || '').toLowerCase().indexOf(cleanQ) !== -1;
        });
        var inTags = Array.isArray(e.tags) && e.tags.some(function (t) {
          return String(t).toLowerCase().indexOf(cleanQ) !== -1;
        });
        return inTitle || inSub || inBody || inBoxes || inTags;
      });
    }

    if (sortMode === 'title') {
      entries.sort(function (a, b) {
        return String(a.title || '').localeCompare(String(b.title || ''), 'ko');
      });
    } else if (sortMode === 'recent') {
      entries.sort(function (a, b) {
        return String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || ''));
      });
    }

    return entries;
  }

  /* ------------------------------------------------------------------------
     4. 책갈피 탭 레일 · 좌측 목차 페이지 · 우측 열람 페이지 렌더링
     ------------------------------------------------------------------------ */
  function renderBookmarks() {
    if (!bookmarksEl) return;
    ensureDefaultCategories();
    var cats = Core.state.data.codexCategories;
    var entries = Core.state.data.codexEntries;

    var tabsHtml = cats
      .map(function (cat) {
        var cnt = entries.filter(function (e) { return e.categoryId === cat.id; }).length;
        var isAct = activeCategoryId === cat.id;
        return (
          '<button type="button" class="codex-bookmark-tab is-parchment-tab' +
          (isAct ? ' is-active' : '') +
          '" style="--bm-color:' + Core.escapeHtml(cat.color || '#b57b28') + '" data-bm-cat="' +
          Core.escapeHtml(cat.id) +
          '">' +
          '  <span>' + Core.escapeHtml(cat.name) + '</span>' +
          '  <span class="codex-bm-count">' + cnt + '</span>' +
          '</button>'
        );
      })
      .join('');

    tabsHtml +=
      '<button type="button" class="codex-bm-manage-btn is-parchment-tab" id="btn-codex-manage-cats">+ 카테고리 관리</button>';

    bookmarksEl.innerHTML = tabsHtml;

    var tabBtns = bookmarksEl.querySelectorAll('[data-bm-cat]');
    for (var i = 0; i < tabBtns.length; i++) {
      tabBtns[i].addEventListener('click', function (ev) {
        var nextCatId = ev.currentTarget.getAttribute('data-bm-cat');
        if (!nextCatId) return;
        activeCategoryId = nextCatId;
        pageMode = 'read';
        selectedEntryId = null;
        mobileShowingRightPage = false;
        syncMobileSpreadClass();
        renderBook();
      });
    }

    var manageBtn = bookmarksEl.querySelector('#btn-codex-manage-cats');
    if (manageBtn) {
      manageBtn.addEventListener('click', openCategoryManageModal);
    }
  }

  function renderLeftIndexPage(pagination) {
    if (!entryListEl || !leftRunningHeadEl || !leftFooterEl) return;

    var activeCat = getCategoryById(activeCategoryId);
    leftRunningHeadEl.textContent = activeCat.name + ' 색인';

    var filtered = getFilteredEntries();

    if (pageMode === 'read') {
      var stillInFiltered = selectedEntryId && filtered.some(function (e) {
        return e.id === selectedEntryId;
      });
      if (!stillInFiltered) {
        selectedEntryId = filtered[0] ? filtered[0].id : null;
      }
    }

    if (!filtered.length) {
      entryListEl.innerHTML =
        '<div class="codex-empty-page" style="padding:36px 12px;">' +
        '  <div style="font-family:var(--font-serif);font-size:15px;font-weight:700;">[' + Core.escapeHtml(activeCat.name) + '] 항목이 비어 있습니다</div>' +
        '  <div style="font-size:12px;">상단 [+ 새 페이지] 또는 우측 [다음 &gt;]을 눌러 새 페이지를 추가해 보세요.</div>' +
        '</div>';
    } else {
      var canDragCodex = sortMode === 'order' && !searchQuery.trim();
      entryListEl.innerHTML = filtered
        .map(function (entry, idx) {
          var cat = getCategoryById(entry.categoryId);
          var pInfo = pagination.pageMap[entry.id] || { startPage: 1, span: 1 };
          var isSel = pageMode !== 'create' && entry.id === selectedEntryId;
          var numStr = String(idx + 1).padStart(3, '0');
          var subPreview = entry.subtitle || (entry.body || '').split('\n')[0] || cat.name;

          return (
            '<div role="button" tabindex="0" class="codex-index-item' +
            (isSel ? ' is-selected' : '') +
            '" data-codex-entry="' +
            Core.escapeHtml(entry.id) +
            '"' +
            (canDragCodex ? ' data-drag-id="' + Core.escapeHtml(entry.id) + '" data-drag-label="' + Core.escapeHtml(entry.title) + '"' : '') +
            '>' +
            (canDragCodex
              ? '<span class="drag-grip-handle" data-drag-handle title="드래그하여 페이지 순서 이동">' + Core.icons.grip + '</span>'
              : '') +
            '  <div class="codex-idx-left">' +
            '    <div class="codex-idx-title-row">' +
            '      <span class="codex-idx-num">' + numStr + '</span>' +
            '      <span class="smart-picker-opt-dot" style="background:' + Core.escapeHtml(cat.color || '#b57b28') + '"></span>' +
            '      <span class="codex-idx-title">' + Core.escapeHtml(entry.title) + '</span>' +
            '    </div>' +
            '    <div class="codex-idx-sub">' + Core.escapeHtml(subPreview) + '</div>' +
            '  </div>' +
            '  <span class="codex-idx-page">p.' + pInfo.startPage + '</span>' +
            '</div>'
          );
        })
        .join('');

      var itemBtns = entryListEl.querySelectorAll('[data-codex-entry]');
      for (var i = 0; i < itemBtns.length; i++) {
        itemBtns[i].addEventListener('click', function (ev) {
          if (ev.target && ev.target.closest && ev.target.closest('[data-drag-handle]')) return;
          selectedEntryId = ev.currentTarget.getAttribute('data-codex-entry');
          pageMode = 'read';
          mobileShowingRightPage = true;
          syncMobileSpreadClass();
          renderLeftIndexPage(pagination);
          renderRightArticlePage(pagination);
        });
      }

      if (canDragCodex && typeof Core.enableDragReorder === 'function') {
        Core.enableDragReorder(entryListEl, {
          layout: 'vertical',
          onReorder: function (plan) {
            if (Core.reorderArrayById(Core.state.data.codexEntries, 'id', plan.draggedId, plan.targetId, plan.insertAfter, false)) {
              Core.saveNow();
              renderBook();
            }
          }
        });
      }
    }

    leftFooterEl.innerHTML =
      '<span>' + Core.escapeHtml(activeCat.name) + ' · ' + filtered.length + '건</span>' +
      '<span>총 ' + pagination.totalPages + ' pp.</span>';
  }

  function renderRightArticlePage(pagination) {
    if (!rightPageEl) return;

    if (pageMode === 'create' || pageMode === 'edit') {
      renderRightEditorMode(pagination);
      return;
    }

    activeEditorOutsideDown = null;

    var entries = Core.state.data.codexEntries || [];
    var entry = selectedEntryId
      ? entries.find(function (e) { return e.id === selectedEntryId; })
      : null;

    if (!entry) {
      var curCat = getCategoryById(activeCategoryId);
      rightPageEl.innerHTML =
        '<div class="codex-page-top-meta">' +
        '  <div style="display:flex;align-items:center;gap:8px;">' +
        '    <button type="button" class="btn btn-ghost btn-sm codex-mobile-back-btn" id="btn-codex-m-back">&larr; 목차</button>' +
        '    <span class="codex-running-head">' + Core.escapeHtml(curCat.name) + ' 기록장</span>' +
        '  </div>' +
        '  <div style="display:inline-flex;align-items:center;gap:5px;">' +
        '    <button type="button" class="btn btn-ghost btn-sm" disabled>&lt; 이전</button>' +
        '    <button type="button" class="btn btn-ghost btn-sm" id="btn-empty-next-new" title="새 페이지 자동 생성">다음 &gt;</button>' +
        '    <button type="button" class="btn btn-primary btn-sm" id="btn-empty-new-page">+ 새 페이지 추가</button>' +
        '  </div>' +
        '</div>' +
        '<div class="codex-empty-page">' +
        '  <div class="codex-parchment-emblem">' + Core.icons.book + '</div>' +
        '  <div style="font-family:var(--font-serif);font-size:18px;font-weight:700;">펼쳐진 양피지 페이지가 없습니다</div>' +
        '  <div style="font-size:12.5px;line-height:1.6;">우측 상단 [다음 &gt;] 또는 [+ 새 페이지 추가]를 누르면 즉시 새 양피지 페이지가 열립니다.</div>' +
        '</div>' +
        '<div class="codex-page-footer"><span>ARCHIVE EDITION</span><span>p. 0</span></div>';

      var startNewFn = function () {
        openEditorForNewEntry();
        triggerPageInsertAnimation();
      };
      rightPageEl.querySelector('#btn-empty-new-page').addEventListener('click', startNewFn);
      rightPageEl.querySelector('#btn-empty-next-new').addEventListener('click', startNewFn);

      var mBackEmpty = rightPageEl.querySelector('#btn-codex-m-back');
      if (mBackEmpty) {
        mBackEmpty.addEventListener('click', function () {
          mobileShowingRightPage = false;
          syncMobileSpreadClass();
        });
      }
      return;
    }

    var cat = getCategoryById(entry.categoryId);
    var pInfo = pagination.pageMap[entry.id] || { startPage: 1, endPage: 1, span: 1 };
    var filtered = getFilteredEntries();
    var curIdx = filtered.findIndex(function (x) { return x.id === entry.id; });
    var prevEntry = curIdx > 0 ? filtered[curIdx - 1] : null;
    var nextEntry = curIdx !== -1 && curIdx < filtered.length - 1 ? filtered[curIdx + 1] : null;

    var readImgs = Array.isArray(entry.bodyImages) ? entry.bodyImages : [];
    var readBoxes = Array.isArray(entry.bodyTextBoxes) ? entry.bodyTextBoxes : [];
    var maxOverlayBottom = 0;
    readImgs.forEach(function (im) {
      var b = (im.y || 0) + (im.h || 140) + 28;
      if (b > maxOverlayBottom) maxOverlayBottom = b;
    });
    readBoxes.forEach(function (tb) {
      var b = (tb.y || 0) + (tb.h || 60) + 28;
      if (b > maxOverlayBottom) maxOverlayBottom = b;
    });
    var minReadBoardH = Math.max(240, maxOverlayBottom);

    var boxesReadHtml = readBoxes
      .map(function (tb) {
        return (
          '<div class="codex-read-tbox" style="left:' +
          Math.round(tb.x || 0) +
          'px;top:' +
          Math.round(tb.y || 0) +
          'px;width:' +
          Math.round(tb.w || 210) +
          'px;height:' +
          Math.round(tb.h || 60) +
          'px;">' +
          renderBodyWithMentions(tb.text || '', entry.id) +
          '</div>'
        );
      })
      .join('');

    var imgsReadHtml = readImgs
      .map(function (im) {
        return (
          '<div class="codex-read-img" data-read-asset="' +
          Core.escapeHtml(im.assetId || '') +
          '" style="left:' +
          Math.round(im.x || 0) +
          'px;top:' +
          Math.round(im.y || 0) +
          'px;width:' +
          Math.round(im.w || 160) +
          'px;height:' +
          Math.round(im.h || 140) +
          'px;"><img alt="사전 도판" /></div>'
        );
      })
      .join('');

    var bottomMetaHtml =
      '<div class="codex-bottom-meta-box">' +
      '  <span class="codex-entry-cat-pill" style="--cat-tone:' + Core.escapeHtml(cat.color || '#b57b28') + '">' +
      '    <span class="smart-picker-opt-dot" style="background:' + Core.escapeHtml(cat.color || '#b57b28') + '"></span>' +
      '    <span>' + Core.escapeHtml(cat.name) + '</span>' +
      '  </span>' +
      (Array.isArray(entry.tags) && entry.tags.length
        ? entry.tags
            .map(function (t) {
              return (
                '<button type="button" class="pin-link-tag" data-codex-tag-filter="' +
                Core.escapeHtml(t) +
                '">#' +
                Core.escapeHtml(t) +
                '</button>'
              );
            })
            .join('')
        : '<span style="font-size:11.5px;opacity:0.65;">등록된 키워드 없음</span>') +
      '</div>';

    var backlinks = collectBacklinksForCodexEntry(entry);
    var backlinksHtml =
      '<div class="codex-parchment-subbox">' +
      '  <div class="sheet-box-title"><span>역링크 목록 (@' + Core.escapeHtml(entry.title) + ' 언급 문서)</span><span>' + backlinks.length + '건</span></div>' +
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
        : '<div class="form-hint">다른 문서 본문에서 @' + Core.escapeHtml(entry.title) + ' 형태로 기입하면 자동 집계됩니다.</div>') +
      '</div>';

    var pageRangeText = pInfo.startPage === pInfo.endPage
      ? 'p. ' + pInfo.startPage + ' / ' + pagination.totalPages
      : 'pp. ' + pInfo.startPage + '–' + pInfo.endPage + ' (' + pInfo.span + '쪽)';

    var hasMainOrOverlay = Boolean((entry.body && entry.body.trim()) || readImgs.length || readBoxes.length);

    /* [다음 >] 버튼은 마지막 페이지에서도 비활성화하지 않고 클릭 시 자동으로 새 페이지 집필 전환 */
    rightPageEl.innerHTML =
      '<div class="codex-page-top-meta">' +
      '  <div style="display:flex;align-items:center;gap:8px;min-width:0;flex:1 1 auto;">' +
      '    <button type="button" class="btn btn-ghost btn-sm codex-mobile-back-btn" id="btn-codex-m-back">&larr; 목차</button>' +
      '    <h2 class="codex-top-title-text">' + Core.escapeHtml(entry.title) + '</h2>' +
      '  </div>' +
      '  <div style="display:inline-flex;align-items:center;gap:5px;flex-shrink:0;">' +
      '    <button type="button" class="btn btn-ghost btn-sm" id="btn-codex-prev"' + (!prevEntry ? ' disabled' : '') + ' title="이전 페이지">&lt; 이전</button>' +
      '    <button type="button" class="btn btn-ghost btn-sm" id="btn-codex-next" title="' + (nextEntry ? '다음 페이지' : '새 페이지 자동 생성') + '">다음 &gt;</button>' +
      '    <button type="button" class="btn btn-sm" id="btn-codex-edit">편집</button>' +
      '    <button type="button" class="btn btn-danger btn-sm" id="btn-codex-delete">삭제</button>' +
      '  </div>' +
      '</div>' +
      '<article class="codex-article-scroll">' +
      (entry.subtitle
        ? '<div class="codex-subtitle-line-view">' + renderBodyWithMentions(entry.subtitle, entry.id) + '</div>'
        : '') +
      '  <div class="codex-map-board is-readonly" style="min-height:' + minReadBoardH + 'px;">' +
      '    <div class="codex-entry-body-view">' +
      (hasMainOrOverlay
        ? renderBodyWithMentions(entry.body || '', entry.id)
        : '<span style="opacity:0.55;">기록된 본문이 없습니다.</span>') +
      '    </div>' +
      boxesReadHtml +
      imgsReadHtml +
      '  </div>' +
      bottomMetaHtml +
      backlinksHtml +
      '</article>' +
      '<div class="codex-page-footer">' +
      '  <span>분량 ' + calcEntryTextLength(entry).toLocaleString('ko-KR') + '자</span>' +
      '  <span>' + pageRangeText + '</span>' +
      '</div>';

    var imgContainers = rightPageEl.querySelectorAll('[data-read-asset]');
    for (var ic = 0; ic < imgContainers.length; ic++) {
      (function (holder) {
        var aid = holder.getAttribute('data-read-asset');
        var imgTag = holder.querySelector('img');
        if (!aid || !imgTag) return;
        Core.assets.get(aid).then(function (dataUrl) {
          if (dataUrl) imgTag.src = dataUrl;
        });
      })(imgContainers[ic]);
    }

    var mBack = rightPageEl.querySelector('#btn-codex-m-back');
    if (mBack) {
      mBack.addEventListener('click', function () {
        mobileShowingRightPage = false;
        syncMobileSpreadClass();
      });
    }

    var prevBtn = rightPageEl.querySelector('#btn-codex-prev');
    if (prevBtn && prevEntry) {
      prevBtn.addEventListener('click', function () {
        selectedEntryId = prevEntry.id;
        renderLeftIndexPage(pagination);
        renderRightArticlePage(pagination);
      });
    }

    rightPageEl.querySelector('#btn-codex-next').addEventListener('click', function () {
      if (nextEntry) {
        selectedEntryId = nextEntry.id;
        renderLeftIndexPage(pagination);
        renderRightArticlePage(pagination);
        triggerPageInsertAnimation();
      } else {
        /* 마지막 페이지에서 [다음 >] 클릭 시 자동으로 새 페이지 열기 */
        openEditorForNewEntry();
        triggerPageInsertAnimation();
      }
    });

    rightPageEl.querySelector('#btn-codex-edit').addEventListener('click', function () {
      pageMode = 'edit';
      renderRightArticlePage(pagination);
    });

    rightPageEl.querySelector('#btn-codex-delete').addEventListener('click', function () {
      if (!global.confirm('"' + entry.title + '" 설정 페이지를 사전에서 제거하시겠습니까?')) return;
      (entry.bodyImages || []).forEach(function (im) {
        if (im.assetId) Core.assets.remove(im.assetId);
      });
      Core.state.data.codexEntries = (Core.state.data.codexEntries || []).filter(function (e) {
        return e.id !== entry.id;
      });
      selectedEntryId = null;
      Core.saveNow();
      renderBook();
      Core.toast('설정 페이지가 삭제되었습니다.');
    });

    var tagBtns = rightPageEl.querySelectorAll('[data-codex-tag-filter]');
    for (var ti = 0; ti < tagBtns.length; ti++) {
      tagBtns[ti].addEventListener('click', function (ev) {
        var tagVal = ev.currentTarget.getAttribute('data-codex-tag-filter');
        searchQuery = '#' + tagVal;
        if (searchInputEl) searchInputEl.value = searchQuery;
        mobileShowingRightPage = false;
        syncMobileSpreadClass();
        renderBook();
      });
    }
  }

  /* ------------------------------------------------------------------------
     5. 우측 페이지 집필/편집 모드
        - 괄호 문구 없는 순수 텍스트 제목 / 가로 1줄 부제
        - PowerPoint 스타일 투명 테두리 텍스트 상자 (Y축 축소 지원 · 잠금/삭제 · 잠금 후 1클릭 해제)
        - 공간 부족 시 자동 세로 확장
     ------------------------------------------------------------------------ */
  function mountInlineClickTextField(slotEl, options) {
    var val = String(options.initialValue || '');
    var placeholder = options.placeholder || '';
    var cls = options.variantClass || 'is-title';
    var activeInputEl = null;

    function commitFromInput() {
      if (!activeInputEl) return;
      val = (activeInputEl.value || '').trim();
      activeInputEl = null;
      if (typeof options.onChange === 'function') options.onChange(val);
      renderStaticText();
    }

    function renderStaticText() {
      slotEl.innerHTML = '';
      var span = document.createElement('span');
      span.className = 'codex-inline-text ' + cls + (!val ? ' is-placeholder' : '');
      span.tabIndex = 0;
      span.textContent = val || placeholder;
      span.addEventListener('click', openInput);
      span.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          openInput();
        }
      });
      slotEl.appendChild(span);
    }

    function openInput() {
      if (activeInputEl) {
        activeInputEl.focus();
        return;
      }
      slotEl.innerHTML = '';
      var inp = document.createElement('input');
      inp.type = 'text';
      inp.className = 'codex-inline-input ' + cls;
      inp.value = val;
      inp.placeholder = placeholder;
      activeInputEl = inp;

      inp.addEventListener('input', function () {
        val = inp.value;
        if (typeof options.onChange === 'function') options.onChange(val);
      });
      inp.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          commitFromInput();
        }
      });
      inp.addEventListener('blur', function () {
        setTimeout(function () {
          if (activeInputEl === inp && document.activeElement !== inp) {
            commitFromInput();
          }
        }, 120);
      });

      slotEl.appendChild(inp);
      inp.focus();
      inp.select();
    }

    renderStaticText();

    return {
      getValue: function () {
        if (activeInputEl) {
          val = activeInputEl.value || '';
        }
        return val.trim();
      },
      focusEdit: openInput
    };
  }

  function openEditorForNewEntry() {
    pageMode = 'create';
    mobileShowingRightPage = true;
    syncMobileSpreadClass();
    var pagination = computeBookPagination();
    renderLeftIndexPage(pagination);
    renderRightEditorMode(pagination);
  }

  function renderRightEditorMode(pagination) {
    var d = Core.state.data;
    ensureDefaultCategories();
    var isEdit = pageMode === 'edit';
    var existing = isEdit
      ? (d.codexEntries || []).find(function (e) { return e.id === selectedEntryId; })
      : null;

    if (isEdit && !existing) {
      pageMode = 'read';
      renderRightArticlePage(pagination);
      return;
    }

    var defaultCatId = existing ? existing.categoryId : activeCategoryId;

    var workingImages = (existing && Array.isArray(existing.bodyImages) ? existing.bodyImages : []).map(function (im) {
      return {
        id: im.id || Core.uid('cimg'),
        assetId: im.assetId || null,
        dataUrl: null,
        x: typeof im.x === 'number' ? im.x : 24,
        y: typeof im.y === 'number' ? im.y : 24,
        w: typeof im.w === 'number' ? im.w : 170,
        h: typeof im.h === 'number' ? im.h : 150,
        aspect: typeof im.aspect === 'number' && im.aspect > 0 ? im.aspect : 1,
        locked: Boolean(im.locked)
      };
    });

    var workingTextBoxes = (existing && Array.isArray(existing.bodyTextBoxes) ? existing.bodyTextBoxes : []).map(function (tb) {
      return {
        id: tb.id || Core.uid('ctbx'),
        x: typeof tb.x === 'number' ? tb.x : 60,
        y: typeof tb.y === 'number' ? tb.y : 60,
        w: typeof tb.w === 'number' ? tb.w : 220,
        h: typeof tb.h === 'number' ? tb.h : 72,
        text: String(tb.text || ''),
        locked: Boolean(tb.locked)
      };
    });

    var removedAssetIds = [];
    var selectedBoardItemId = null;
    var lockedRevealId = null;
    var isSaving = false;

    rightPageEl.innerHTML =
      '<div class="codex-page-top-meta">' +
      '  <div class="codex-inline-title-wrap">' +
      '    <button type="button" class="btn btn-ghost btn-sm codex-mobile-back-btn" id="btn-cdx-edit-mback">&larr; 목차</button>' +
      '    <div id="cdx-inline-title-slot" style="flex:1 1 auto;min-width:0;"></div>' +
      '  </div>' +
      '  <span id="cdx-live-page-est" class="codex-est-badge">약 1쪽</span>' +
      '</div>' +

      '<div class="codex-article-scroll" id="cdx-editor-scroll">' +
      '  <div class="codex-inline-subtitle-row" id="cdx-inline-sub-slot"></div>' +

      '  <div class="codex-board-wrapper">' +
      '    <div class="codex-board-toolbar">' +
      '      <span class="codex-board-caption">본문 상세기록</span>' +
      '      <div class="codex-board-btns">' +
      '        <button type="button" class="btn-xs" id="btn-cdx-add-tbox">+ 텍스트</button>' +
      '        <button type="button" class="btn-xs" id="btn-cdx-add-img">+ 이미지</button>' +
      '        <button type="button" class="btn-xs" id="btn-cdx-lock-all">모두 잠금</button>' +
      '        <button type="button" class="btn-xs" id="btn-cdx-unlock-all">모두 해제</button>' +
      '      </div>' +
      '    </div>' +
      '    <input type="file" id="cdx-board-files-in" accept="image/*" multiple hidden />' +
      '    <div class="codex-map-board" id="cdx-map-board">' +
      '      <textarea id="cdx-body-in" class="codex-board-main-textarea" placeholder="본문 내용을 작성하거나 우측 상단 [+ 텍스트] · [+ 이미지]로 원하는 위치에 배치하세요. (@멘션 자동 연결)"></textarea>' +
      '      <div id="cdx-board-tbox-layer"></div>' +
      '      <div id="cdx-board-img-layer"></div>' +
      '    </div>' +
      '  </div>' +

      '  <div class="codex-bottom-pickers-box">' +
      '    <div class="form-row">' +
      '      <div class="form-group">' +
      '        <label class="form-label">책갈피 카테고리</label>' +
      '        <div id="cdx-picker-cat"></div>' +
      '      </div>' +
      '      <div class="form-group">' +
      '        <label class="form-label">색인 키워드 태그</label>' +
      '        <div id="cdx-picker-tags"></div>' +
      '      </div>' +
      '    </div>' +
      '  </div>' +
      '</div>' +

      '<div class="codex-page-footer">' +
      '  <button type="button" class="btn btn-ghost btn-sm" id="btn-cdx-cancel">취소</button>' +
      '  <button type="button" class="btn btn-primary btn-sm" id="btn-cdx-save">' +
      (isEdit ? '변경사항 저장' : '새 페이지 추가') +
      '  </button>' +
      '</div>';

    var bodyIn = rightPageEl.querySelector('#cdx-body-in');
    bodyIn.value = existing ? existing.body || '' : '';

    var titleField = mountInlineClickTextField(rightPageEl.querySelector('#cdx-inline-title-slot'), {
      initialValue: existing ? existing.title : '',
      placeholder: '새 설정 페이지 제목',
      variantClass: 'is-title',
      onChange: syncLivePageEst
    });

    var subField = mountInlineClickTextField(rightPageEl.querySelector('#cdx-inline-sub-slot'), {
      initialValue: existing ? existing.subtitle || '' : '',
      placeholder: '부제',
      variantClass: 'is-subtitle',
      onChange: syncLivePageEst
    });

    var boardEl = rightPageEl.querySelector('#cdx-map-board');
    var tboxLayer = rightPageEl.querySelector('#cdx-board-tbox-layer');
    var imgLayer = rightPageEl.querySelector('#cdx-board-img-layer');
    var filesIn = rightPageEl.querySelector('#cdx-board-files-in');
    var estEl = rightPageEl.querySelector('#cdx-live-page-est');

    /* 공간 부족 시 자동으로 보드 세로 높이를 넉넉하게 확장 */
    function syncBoardHeight() {
      if (!boardEl || !bodyIn) return;
      bodyIn.style.height = 'auto';
      var textH = Math.max(260, bodyIn.scrollHeight + 56);
      var maxBottom = 0;
      for (var i = 0; i < workingImages.length; i++) {
        var ib = workingImages[i].y + workingImages[i].h + 76;
        if (ib > maxBottom) maxBottom = ib;
      }
      for (var j = 0; j < workingTextBoxes.length; j++) {
        var tb = workingTextBoxes[j].y + workingTextBoxes[j].h + 76;
        if (tb > maxBottom) maxBottom = tb;
      }
      var finalH = Math.max(300, textH, Math.ceil(maxBottom));
      bodyIn.style.height = finalH + 'px';
      boardEl.style.minHeight = finalH + 'px';
    }

    function syncLivePageEst() {
      if (!estEl || !bodyIn) return;
      var boxChars = workingTextBoxes.reduce(function (acc, b) { return acc + String(b.text || '').length; }, 0);
      var chars = (bodyIn.value || '').length + subField.getValue().length + boxChars + workingImages.length * 160;
      var pages = Math.max(1, Math.ceil(Math.max(1, chars) / CHARS_PER_PAGE));
      estEl.textContent = '약 ' + pages + '쪽';
    }

    /* DOM 재생성 없이 선택/잠금해제 표시 클래스만 즉시 갱신 (커서 포커스 보존) */
    function syncSelectionVisuals() {
      var tEls = tboxLayer.querySelectorAll('[data-ppt-box-id]');
      for (var i = 0; i < tEls.length; i++) {
        var bid = tEls[i].getAttribute('data-ppt-box-id');
        var isLocked = tEls[i].classList.contains('is-locked');
        tEls[i].classList.toggle('is-selected', !isLocked && selectedBoardItemId === bid);
        tEls[i].classList.toggle('is-unlock-revealed', isLocked && lockedRevealId === bid);
      }
      var iEls = imgLayer.querySelectorAll('[data-ppt-img-id]');
      for (var j = 0; j < iEls.length; j++) {
        var iid = iEls[j].getAttribute('data-ppt-img-id');
        var imgLocked = iEls[j].classList.contains('is-locked');
        iEls[j].classList.toggle('is-selected', !imgLocked && selectedBoardItemId === iid);
        iEls[j].classList.toggle('is-unlock-revealed', imgLocked && lockedRevealId === iid);
      }
    }

    function renderBoardTextBoxes(focusId) {
      tboxLayer.innerHTML = '';
      workingTextBoxes.forEach(function (box) {
        var wrap = document.createElement('div');
        wrap.setAttribute('data-ppt-box-id', box.id);
        wrap.className =
          'ppt-tbox-item is-on-parchment' +
          (box.locked ? ' is-locked' : '') +
          (!box.locked && selectedBoardItemId === box.id ? ' is-selected' : '') +
          (box.locked && lockedRevealId === box.id ? ' is-unlock-revealed' : '');
        wrap.style.left = Math.round(box.x) + 'px';
        wrap.style.top = Math.round(box.y) + 'px';
        wrap.style.width = Math.round(box.w) + 'px';
        wrap.style.height = Math.round(box.h) + 'px';

        /* 우측 상단 바깥 버튼: 잠금 전 [잠금][삭제], 잠금 후 1클릭 시 [해제] */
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
            selectedBoardItemId = box.id;
            renderBoardTextBoxes(box.id);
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
            selectedBoardItemId = null;
            lockedRevealId = null;
            renderBoardTextBoxes(null);
          });
          topRightBar.appendChild(lockBtn);

          var delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'ppt-action-btn is-del';
          delBtn.textContent = '삭제';
          delBtn.addEventListener('pointerdown', function (ev) { ev.stopPropagation(); });
          delBtn.addEventListener('click', function (ev) {
            ev.stopPropagation();
            workingTextBoxes = workingTextBoxes.filter(function (x) { return x.id !== box.id; });
            if (selectedBoardItemId === box.id) selectedBoardItemId = null;
            renderBoardTextBoxes(null);
            syncBoardHeight();
            syncLivePageEst();
          });
          topRightBar.appendChild(delBtn);
        }
        wrap.appendChild(topRightBar);

        var ta = document.createElement('textarea');
        ta.className = 'ppt-tbox-textarea';
        ta.placeholder = '텍스트 입력...';
        ta.value = box.text || '';
        ta.readOnly = Boolean(box.locked);

        if (box.locked) {
          /* 잠긴 텍스트 상자: 1번 클릭하면 우측 상단에 [해제] 버튼 노출 */
          wrap.addEventListener('pointerdown', function (ev) {
            ev.stopPropagation();
          });
          wrap.addEventListener('click', function (ev) {
            ev.stopPropagation();
            selectedBoardItemId = null;
            lockedRevealId = lockedRevealId === box.id ? null : box.id;
            syncSelectionVisuals();
          });
        } else {
          /* 잠금 안 한 상태: 다른 곳 눌러 투명해진 뒤에도 텍스트 클릭 시 즉시 커서 진입 & 내용 수정 가능 */
          ta.addEventListener('pointerdown', function (ev) {
            ev.stopPropagation();
            selectedBoardItemId = box.id;
            lockedRevealId = null;
            syncSelectionVisuals();
          });
          ta.addEventListener('focus', function () {
            selectedBoardItemId = box.id;
            lockedRevealId = null;
            syncSelectionVisuals();
          });
          ta.addEventListener('input', function () {
            box.text = ta.value;
            if (ta.scrollHeight > wrap.clientHeight + 2) {
              box.h = ta.scrollHeight + 6;
              wrap.style.height = Math.round(box.h) + 'px';
            }
            syncBoardHeight();
            syncLivePageEst();
          });

          /* PowerPoint 사각 테두리 4변 드래그 이동 핸들 */
          ['top', 'bottom', 'left', 'right'].forEach(function (edge) {
            var edgeEl = document.createElement('div');
            edgeEl.className = 'ppt-edge-drag is-' + edge;
            edgeEl.title = '테두리를 드래그하여 이동';
            edgeEl.addEventListener('pointerdown', function (ev) {
              ev.preventDefault();
              ev.stopPropagation();
              selectedBoardItemId = box.id;
              lockedRevealId = null;
              syncSelectionVisuals();
              try { edgeEl.setPointerCapture(ev.pointerId); } catch (_e) {}

              var sX = ev.clientX;
              var sY = ev.clientY;
              var origX = box.x;
              var origY = box.y;
              var boardW = boardEl.clientWidth || 520;

              function onMove(mev) {
                box.x = Math.max(0, Math.min(Math.max(0, boardW - box.w), origX + (mev.clientX - sX)));
                box.y = Math.max(24, origY + (mev.clientY - sY));
                wrap.style.left = Math.round(box.x) + 'px';
                wrap.style.top = Math.round(box.y) + 'px';
                syncBoardHeight();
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

          /* 우측 하단 크기 조절 핸들 (X축·Y축 늘리기 및 줄이기 모두 자유 작동) */
          var rHandle = document.createElement('div');
          rHandle.className = 'tmi-img-resize-handle ppt-resize-dot';
          rHandle.title = '드래그하여 가로·세로 크기 늘리기/줄이기';
          rHandle.addEventListener('pointerdown', function (ev) {
            ev.preventDefault();
            ev.stopPropagation();
            selectedBoardItemId = box.id;
            lockedRevealId = null;
            syncSelectionVisuals();
            try { rHandle.setPointerCapture(ev.pointerId); } catch (_e) {}

            var sX = ev.clientX;
            var sY = ev.clientY;
            var origW = box.w;
            var origH = box.h;
            var boardW = boardEl.clientWidth || 520;

            function onRMove(mev) {
              var maxW = Math.max(80, boardW - box.x);
              box.w = Math.max(80, Math.min(maxW, origW + (mev.clientX - sX)));
              box.h = Math.max(28, origH + (mev.clientY - sY));
              wrap.style.width = Math.round(box.w) + 'px';
              wrap.style.height = Math.round(box.h) + 'px';
              syncBoardHeight();
            }
            function onRUp() {
              rHandle.removeEventListener('pointermove', onRMove);
              rHandle.removeEventListener('pointerup', onRUp);
              rHandle.removeEventListener('pointercancel', onRUp);
            }
            rHandle.addEventListener('pointermove', onRMove);
            rHandle.addEventListener('pointerup', onRUp);
            rHandle.addEventListener('pointercancel', onRUp);
          });
          wrap.appendChild(rHandle);
        }

        wrap.appendChild(ta);
        tboxLayer.appendChild(wrap);

        if (focusId && focusId === box.id && !box.locked) {
          requestAnimationFrame(function () {
            ta.focus();
          });
        }
      });
    }

    function renderBoardImages() {
      imgLayer.innerHTML = '';
      workingImages.forEach(function (item) {
        var wrap = document.createElement('div');
        wrap.setAttribute('data-ppt-img-id', item.id);
        wrap.className =
          'tmi-img-item is-ppt-img' +
          (item.locked ? ' is-locked' : '') +
          (!item.locked && selectedBoardItemId === item.id ? ' is-selected' : '') +
          (item.locked && lockedRevealId === item.id ? ' is-unlock-revealed' : '');
        wrap.style.left = Math.round(item.x) + 'px';
        wrap.style.top = Math.round(item.y) + 'px';
        wrap.style.width = Math.round(item.w) + 'px';
        wrap.style.height = Math.round(item.h) + 'px';

        var imgEl = document.createElement('img');
        imgEl.alt = '본문 도판';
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
            selectedBoardItemId = item.id;
            renderBoardImages();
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
            selectedBoardItemId = null;
            lockedRevealId = null;
            renderBoardImages();
          });
          ctrls.appendChild(lockBtn);

          var delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'ppt-action-btn is-del';
          delBtn.textContent = '삭제';
          delBtn.addEventListener('pointerdown', function (ev) { ev.stopPropagation(); });
          delBtn.addEventListener('click', function (ev) {
            ev.stopPropagation();
            if (item.assetId) removedAssetIds.push(item.assetId);
            workingImages = workingImages.filter(function (x) { return x.id !== item.id; });
            renderBoardImages();
            syncBoardHeight();
            syncLivePageEst();
          });
          ctrls.appendChild(delBtn);
        }
        wrap.appendChild(ctrls);

        if (item.locked) {
          wrap.addEventListener('pointerdown', function (ev) { ev.stopPropagation(); });
          wrap.addEventListener('click', function (ev) {
            ev.stopPropagation();
            selectedBoardItemId = null;
            lockedRevealId = lockedRevealId === item.id ? null : item.id;
            syncSelectionVisuals();
          });
        } else {
          var resizeHandle = document.createElement('div');
          resizeHandle.className = 'tmi-img-resize-handle ppt-resize-dot';
          wrap.appendChild(resizeHandle);

          wrap.addEventListener('pointerdown', function (ev) {
            if (ev.target === resizeHandle) return;
            ev.preventDefault();
            ev.stopPropagation();
            selectedBoardItemId = item.id;
            lockedRevealId = null;
            syncSelectionVisuals();
            try { wrap.setPointerCapture(ev.pointerId); } catch (_e) {}

            var sX = ev.clientX;
            var sY = ev.clientY;
            var origX = item.x;
            var origY = item.y;
            var boardW = boardEl.clientWidth || 520;

            function onMove(mev) {
              item.x = Math.max(0, Math.min(Math.max(0, boardW - item.w), origX + (mev.clientX - sX)));
              item.y = Math.max(24, origY + (mev.clientY - sY));
              wrap.style.left = Math.round(item.x) + 'px';
              wrap.style.top = Math.round(item.y) + 'px';
              syncBoardHeight();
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
            selectedBoardItemId = item.id;
            lockedRevealId = null;
            syncSelectionVisuals();
            try { resizeHandle.setPointerCapture(ev.pointerId); } catch (_e) {}

            var sX = ev.clientX;
            var sY = ev.clientY;
            var origW = item.w;
            var origH = item.h;
            var boardW = boardEl.clientWidth || 520;

            function onRMove(mev) {
              var maxW = Math.max(60, boardW - item.x);
              var nextW = Math.max(56, Math.min(maxW, origW + (mev.clientX - sX)));
              var nextH = mev.shiftKey
                ? Math.max(40, origH + (mev.clientY - sY))
                : Math.max(40, nextW / (item.aspect || 1));
              item.w = nextW;
              item.h = nextH;
              wrap.style.width = Math.round(item.w) + 'px';
              wrap.style.height = Math.round(item.h) + 'px';
              syncBoardHeight();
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
        }

        imgLayer.appendChild(wrap);
      });
    }

    function addBoardImages(fileList) {
      if (!fileList || !fileList.length) return;
      var boardW = boardEl.clientWidth || 480;
      Array.prototype.forEach.call(fileList, function (file, idx) {
        if (!file.type || file.type.indexOf('image/') !== 0) return;
        var rdr = new FileReader();
        rdr.onload = function (ev) {
          var dataUrl = String(ev.target.result || '');
          var probe = new Image();
          probe.onload = function () {
            var aspect = (probe.naturalWidth || 1) / (probe.naturalHeight || 1);
            var initW = Math.min(190, Math.max(95, boardW * 0.36));
            var initH = Math.round(initW / aspect);
            var step = (workingImages.length + idx) % 5;
            var newImg = {
              id: Core.uid('cimg'),
              assetId: null,
              dataUrl: dataUrl,
              x: Math.min(Math.max(16, boardW - initW - 18), 32 + step * 22),
              y: 36 + step * 22,
              w: initW,
              h: initH,
              aspect: aspect,
              locked: false
            };
            workingImages.push(newImg);
            selectedBoardItemId = newImg.id;
            lockedRevealId = null;
            renderBoardImages();
            syncBoardHeight();
            syncLivePageEst();
          };
          probe.src = dataUrl;
        };
        rdr.readAsDataURL(file);
      });
    }

    /* 보드 빈 공간 / 본문 / 페이지 외부 클릭 시 텍스트 상자 선택 해제 -> 투명화 */
    activeEditorOutsideDown = function (ev) {
      if (ev.target && ev.target.closest && ev.target.closest('[data-ppt-box-id], [data-ppt-img-id]')) {
        return;
      }
      if (selectedBoardItemId || lockedRevealId) {
        selectedBoardItemId = null;
        lockedRevealId = null;
        syncSelectionVisuals();
      }
    };

    bodyIn.addEventListener('pointerdown', function () {
      if (selectedBoardItemId || lockedRevealId) {
        selectedBoardItemId = null;
        lockedRevealId = null;
        syncSelectionVisuals();
      }
    });
    bodyIn.addEventListener('input', function () {
      syncBoardHeight();
      syncLivePageEst();
    });

    boardEl.addEventListener('paste', function (ev) {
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
        addBoardImages(imgFiles);
      }
    });

    rightPageEl.querySelector('#btn-cdx-add-tbox').addEventListener('click', function () {
      var boardW = boardEl.clientWidth || 480;
      var step = workingTextBoxes.length % 5;
      var newBox = {
        id: Core.uid('ctbx'),
        x: Math.min(Math.max(16, boardW - 236), 40 + step * 20),
        y: 40 + step * 24,
        w: 220,
        h: 64,
        text: '',
        locked: false
      };
      workingTextBoxes.push(newBox);
      selectedBoardItemId = newBox.id;
      lockedRevealId = null;
      renderBoardTextBoxes(newBox.id);
      syncBoardHeight();
    });

    rightPageEl.querySelector('#btn-cdx-add-img').addEventListener('click', function () {
      filesIn.value = '';
      filesIn.click();
    });

    filesIn.addEventListener('change', function (ev) {
      addBoardImages(ev.target.files);
    });

    rightPageEl.querySelector('#btn-cdx-lock-all').addEventListener('click', function () {
      workingImages.forEach(function (im) { im.locked = true; });
      workingTextBoxes.forEach(function (tb) { tb.locked = true; });
      selectedBoardItemId = null;
      lockedRevealId = null;
      renderBoardImages();
      renderBoardTextBoxes(null);
    });

    rightPageEl.querySelector('#btn-cdx-unlock-all').addEventListener('click', function () {
      workingImages.forEach(function (im) { im.locked = false; });
      workingTextBoxes.forEach(function (tb) { tb.locked = false; });
      lockedRevealId = null;
      renderBoardImages();
      renderBoardTextBoxes(null);
    });

    var catPicker = Core.mountSmartPicker(rightPageEl.querySelector('#cdx-picker-cat'), {
      multiple: false,
      allowEmpty: false,
      entityLabel: '카테고리',
      selected: [defaultCatId],
      placeholder: '카테고리 검색 또는 새 카테고리명 입력...',
      getItems: function () {
        return (d.codexCategories || []).map(function (c) {
          return { id: c.id, label: c.name, color: c.color };
        });
      },
      onCreate: function (newCatName) {
        var nc = {
          id: Core.uid('cat'),
          name: newCatName,
          color: '#b57b28',
          isDefault: false
        };
        d.codexCategories.push(nc);
        Core.save();
        renderBookmarks();
        return { id: nc.id, label: nc.name, color: nc.color };
      }
    });

    var tagsPicker = Core.mountSmartPicker(rightPageEl.querySelector('#cdx-picker-tags'), {
      multiple: true,
      entityLabel: '태그',
      selected: existing && Array.isArray(existing.tags) ? existing.tags : [],
      placeholder: '태그 검색 또는 새 태그 입력...',
      getItems: function () {
        return Core.collectUniqueValues(d.codexEntries, 'tags', ['고대사', '금기', '마공학', '신화', '약초', '예법']).map(function (t) {
          return { id: t, label: t };
        });
      }
    });

    var mBackBtn = rightPageEl.querySelector('#btn-cdx-edit-mback');
    if (mBackBtn) {
      mBackBtn.addEventListener('click', function () {
        mobileShowingRightPage = false;
        syncMobileSpreadClass();
      });
    }

    rightPageEl.querySelector('#btn-cdx-cancel').addEventListener('click', function () {
      pageMode = 'read';
      if (!selectedEntryId) mobileShowingRightPage = false;
      syncMobileSpreadClass();
      renderBook();
    });

    rightPageEl.querySelector('#btn-cdx-save').addEventListener('click', function () {
      if (isSaving) return;
      var titleVal = titleField.getValue();
      if (!titleVal) {
        Core.toast('상단의 페이지 제목을 먼저 입력해 주세요.', 'error');
        var sc = rightPageEl.querySelector('#cdx-editor-scroll');
        if (sc) sc.scrollTop = 0;
        titleField.focusEdit();
        return;
      }

      isSaving = true;
      var assetTasks = [];
      removedAssetIds.forEach(function (rid) {
        assetTasks.push(Core.assets.remove(rid));
      });

      var serializedImages = workingImages.map(function (im) {
        var aid = im.assetId || Core.uid('cimg_a');
        if (!im.assetId && im.dataUrl) {
          assetTasks.push(Core.assets.put(aid, im.dataUrl));
        }
        return {
          id: im.id,
          assetId: aid,
          x: Math.round(im.x),
          y: Math.round(im.y),
          w: Math.round(im.w),
          h: Math.round(im.h),
          aspect: Number((im.aspect || 1).toFixed(4)),
          locked: Boolean(im.locked)
        };
      });

      var serializedBoxes = workingTextBoxes.map(function (tb) {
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

      Promise.all(assetTasks)
        .then(function () {
          var now = new Date().toISOString();
          var chosenCat = catPicker.getSelected() || defaultCatId;
          var subVal = subField.getValue();
          var bodyVal = bodyIn.value || '';

          if (isEdit && existing) {
            existing.title = titleVal;
            existing.subtitle = subVal;
            existing.categoryId = chosenCat;
            existing.tags = tagsPicker.getSelected();
            existing.body = bodyVal;
            existing.bodyImages = serializedImages;
            existing.bodyTextBoxes = serializedBoxes;
            existing.updatedAt = now;
            selectedEntryId = existing.id;
          } else {
            var created = {
              id: Core.uid('cdx'),
              categoryId: chosenCat,
              title: titleVal,
              subtitle: subVal,
              tags: tagsPicker.getSelected(),
              body: bodyVal,
              bodyImages: serializedImages,
              bodyTextBoxes: serializedBoxes,
              createdAt: now,
              updatedAt: now
            };
            d.codexEntries.push(created);
            selectedEntryId = created.id;
          }

          activeCategoryId = chosenCat;
          pageMode = 'read';
          Core.saveNow();
          renderBook();
          triggerPageInsertAnimation();
          Core.toast(
            isEdit
              ? '"' + titleVal + '" 페이지가 저장되었습니다.'
              : '"' + titleVal + '" 새 페이지가 추가되었습니다.',
            'success'
          );
        })
        .catch(function (err) {
          isSaving = false;
          console.error('[Part3-Codex] Save error:', err);
          Core.toast('페이지 저장 중 오류가 발생했습니다.', 'error');
        });
    });

    renderBoardTextBoxes(null);
    renderBoardImages();
    syncLivePageEst();
    requestAnimationFrame(function () {
      syncBoardHeight();
      if (!isEdit) titleField.focusEdit();
    });
  }

  /* ------------------------------------------------------------------------
     6. 사용자 정의 책갈피 카테고리 추가 · 색상 편집 · 삭제 모달
     ------------------------------------------------------------------------ */
  function openCategoryManageModal() {
    var d = Core.state.data;
    var selectedColor = '#b57b28';

    Core.openModal({
      title: '사전 책갈피 카테고리 관리',
      subtitle: '기본 5대 인덱스 외에 원하는 세계관 분류 책갈피를 자유롭게 추가할 수 있습니다.',
      bodyHtml:
        '<div class="form-stack">' +
        '  <div>' +
        '    <div class="form-label" style="margin-bottom:6px;">현재 등록된 책갈피 목록</div>' +
        '    <div class="codex-cat-manage-list" id="cdx-cat-list-box"></div>' +
        '  </div>' +
        '  <hr class="codex-entry-rule" />' +
        '  <form id="form-add-codex-cat" class="form-stack">' +
        '    <div class="form-group">' +
        '      <label class="form-label" for="new-cat-name-in">새 책갈피 카테고리 추가</label>' +
        '      <div style="display:flex;gap:8px;">' +
        '        <input type="text" id="new-cat-name-in" class="form-input" placeholder="예: 신화/전설, 아이템/유물, 언어, 역사..." required />' +
        '        <button type="submit" class="btn btn-primary">추가</button>' +
        '      </div>' +
        '    </div>' +
        '    <div class="form-group">' +
        '      <label class="form-label">새 책갈피 포인트 색상 (양피지 톤 계열 추천)</label>' +
        '      <div id="new-cat-color-picker"></div>' +
        '    </div>' +
        '  </form>' +
        '</div>',
      footerHtml: '<button type="button" class="btn btn-ghost" data-modal-cancel>닫기</button>',
      onMount: function (dialog) {
        var listBox = dialog.querySelector('#cdx-cat-list-box');
        var nameIn = dialog.querySelector('#new-cat-name-in');

        Core.mountColorPicker(dialog.querySelector('#new-cat-color-picker'), {
          value: selectedColor,
          onChange: function (hex) {
            selectedColor = hex;
          }
        });

        function renderCatRows() {
          var cats = d.codexCategories || [];
          listBox.innerHTML = cats
            .map(function (c) {
              var count = (d.codexEntries || []).filter(function (e) { return e.categoryId === c.id; }).length;
              return (
                '<div class="codex-cat-manage-row">' +
                '  <span style="display:inline-flex;align-items:center;gap:8px;font-weight:600;">' +
                '    <span class="smart-picker-opt-dot" style="background:' + Core.escapeHtml(c.color || '#b57b28') + '"></span>' +
                '    <span>' + Core.escapeHtml(c.name) + '</span>' +
                '    <span style="font-size:11px;color:var(--text-muted);font-weight:400;">(' + count + '건)</span>' +
                '  </span>' +
                (cats.length > 1
                  ? '<button type="button" class="btn btn-danger btn-sm" style="padding:3px 8px;font-size:11px;" data-del-cat="' + Core.escapeHtml(c.id) + '">삭제</button>'
                  : '') +
                '</div>'
              );
            })
            .join('');

          var delBtns = listBox.querySelectorAll('[data-del-cat]');
          for (var i = 0; i < delBtns.length; i++) {
            delBtns[i].addEventListener('click', function (ev) {
              var cid = ev.currentTarget.getAttribute('data-del-cat');
              var targetCat = d.codexCategories.find(function (x) { return x.id === cid; });
              if (!targetCat || d.codexCategories.length <= 1) return;

              var fallbackCat = d.codexCategories.find(function (x) { return x.id !== cid; });
              var affected = (d.codexEntries || []).filter(function (e) { return e.categoryId === cid; }).length;
              var confirmMsg = affected > 0
                ? '"' + targetCat.name + '" 책갈피를 삭제하시겠습니까? (소속 문서 ' + affected + '건은 "' + fallbackCat.name + '" 책갈피로 이동됩니다.)'
                : '"' + targetCat.name + '" 책갈피를 삭제하시겠습니까?';
              if (!global.confirm(confirmMsg)) return;

              if (affected > 0 && fallbackCat) {
                d.codexEntries.forEach(function (e) {
                  if (e.categoryId === cid) e.categoryId = fallbackCat.id;
                });
              }
              d.codexCategories = d.codexCategories.filter(function (x) { return x.id !== cid; });
              if (activeCategoryId === cid && fallbackCat) activeCategoryId = fallbackCat.id;
              Core.saveNow();
              renderCatRows();
              renderBook();
            });
          }
        }

        renderCatRows();
        dialog.querySelector('[data-modal-cancel]').addEventListener('click', Core.closeModal);

        dialog.querySelector('#form-add-codex-cat').addEventListener('submit', function (ev) {
          ev.preventDefault();
          var cname = (nameIn.value || '').trim();
          if (!cname) return;
          var dup = (d.codexCategories || []).some(function (c) {
            return c.name.trim().toLowerCase() === cname.toLowerCase();
          });
          if (dup) {
            Core.toast('이미 동일한 이름의 책갈피가 있습니다.', 'error');
            return;
          }
          d.codexCategories.push({
            id: Core.uid('cat'),
            name: cname,
            color: selectedColor,
            isDefault: false
          });
          nameIn.value = '';
          Core.saveNow();
          renderCatRows();
          renderBook();
          Core.toast('"' + cname + '" 책갈피가 추가되었습니다.', 'success');
        });
      }
    });
  }

  /* ------------------------------------------------------------------------
     7. 전체 양장본 렌더링 · DOM 구축 (책 두께 게이지 제거)
     ------------------------------------------------------------------------ */
  function syncMobileSpreadClass() {
    if (!spreadEl) return;
    spreadEl.classList.toggle('mobile-reading', Boolean(mobileShowingRightPage));
  }

  function renderBook() {
    ensureDefaultCategories();
    var pagination = computeBookPagination();
    renderBookmarks();
    renderLeftIndexPage(pagination);
    renderRightArticlePage(pagination);
  }

  function buildCodexDOM(container) {
    container.innerHTML =
      '<div class="codex-desk">' +
      '  <div class="codex-top-bar">' +
      '    <nav class="codex-bookmarks" id="codex-bookmarks" aria-label="사전 카테고리 책갈피"></nav>' +
      '  </div>' +
      '  <div class="codex-tome-outer is-clean-frame" id="codex-tome-outer">' +
      '    <div class="codex-hardcover">' +
      '      <div class="codex-spread is-parchment-book" id="codex-spread">' +
      '        <section class="codex-left-page" aria-label="사전 목차 및 색인 페이지">' +
      '          <div class="codex-page-top-meta">' +
      '            <span class="codex-running-head" id="codex-left-running-head">용어 색인</span>' +
      '            <button type="button" class="btn btn-primary btn-sm" id="btn-codex-new-entry">+ 새 페이지 추가</button>' +
      '          </div>' +
      '          <div class="codex-index-controls">' +
      '            <div class="smart-picker-search-wrap" style="flex:1 1 auto;">' +
      '              <span class="smart-picker-search-icon">' + Core.icons.search + '</span>' +
      '              <input type="text" class="smart-picker-search" id="codex-search-input" placeholder="표제어 · #태그 · 본문 검색..." />' +
      '            </div>' +
      '            <select id="codex-sort-select" class="form-select" style="width:auto;height:33px;padding:0 8px;font-size:12px;">' +
      '              <option value="order">수록순</option>' +
      '              <option value="title">가나다순</option>' +
      '              <option value="recent">최근 수정순</option>' +
      '            </select>' +
      '          </div>' +
      '          <div class="codex-entry-list" id="codex-entry-list"></div>' +
      '          <div class="codex-page-footer" id="codex-left-footer"></div>' +
      '        </section>' +
      '        <div class="codex-center-spine" aria-hidden="true"></div>' +
      '        <section class="codex-right-page" id="codex-right-page" aria-label="사전 본문 페이지"></section>' +
      '      </div>' +
      '    </div>' +
      '  </div>' +
      '</div>';

    bookmarksEl = container.querySelector('#codex-bookmarks');
    spreadEl = container.querySelector('#codex-spread');
    leftRunningHeadEl = container.querySelector('#codex-left-running-head');
    searchInputEl = container.querySelector('#codex-search-input');
    sortSelectEl = container.querySelector('#codex-sort-select');
    entryListEl = container.querySelector('#codex-entry-list');
    leftFooterEl = container.querySelector('#codex-left-footer');
    rightPageEl = container.querySelector('#codex-right-page');

    container.addEventListener('pointerdown', function (ev) {
      if (activeEditorOutsideDown) activeEditorOutsideDown(ev);
    });

    container.querySelector('#btn-codex-new-entry').addEventListener('click', function () {
      openEditorForNewEntry();
    });

    searchInputEl.addEventListener('input', function () {
      searchQuery = searchInputEl.value || '';
      var pagination = computeBookPagination();
      renderLeftIndexPage(pagination);
      if (pageMode === 'read') renderRightArticlePage(pagination);
    });

    sortSelectEl.addEventListener('change', function () {
      sortMode = sortSelectEl.value || 'order';
      var pagination = computeBookPagination();
      renderLeftIndexPage(pagination);
    });

    Core.on('entity:created', function (payload) {
      if (payload && payload.type === 'codex') {
        var entries = Core.state.data.codexEntries || [];
        if (entries.length > 0) {
          var last = entries[entries.length - 1];
          activeCategoryId = last.categoryId || activeCategoryId;
          selectedEntryId = last.id;
          pageMode = 'read';
          mobileShowingRightPage = true;
          syncMobileSpreadClass();
          renderBook();
          triggerPageInsertAnimation();
        }
      }
    });
  }

  function openCodexEntryById(entryId) {
    var entry = (Core.state.data.codexEntries || []).find(function (e) {
      return e.id === entryId;
    });
    if (!entry) return;
    if (entry.categoryId) {
      activeCategoryId = entry.categoryId;
    }
    searchQuery = '';
    if (searchInputEl) searchInputEl.value = '';
    selectedEntryId = entry.id;
    pageMode = 'read';
    mobileShowingRightPage = true;
    syncMobileSpreadClass();
    renderBook();
    triggerPageInsertAnimation();
  }

  Core.registerModule('codex', {
    init: function (container) {
      containerEl = container;
      ensureDefaultCategories();
      buildCodexDOM(container);
      renderBook();
    },
    render: function () {
      ensureDefaultCategories();
      renderBook();
    },
    onActivate: function () {
      ensureDefaultCategories();
      renderBook();
    },
    openEntry: openCodexEntryById
  });
})(window);
