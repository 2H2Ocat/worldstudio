/* ==========================================================================
   WorldStudio — [Part 5] 음악 · 라이트모티프 스튜디오 (part5-music.js)
   구현 범위:
   - 모티프(재료 · 음악적 DNA) / 트랙(완성 BGM) 2계층 완전 분리 구조 및 드래그 앤 드롭 순서 정렬
   - 로컬 오디오 업로드(IndexedDB 대용량 저장) 및 로컬 audio/ 상대 경로 참조 재생기
   - 타임스탬프 구간(예: 0:42 ~ 1:05) 모티프 변주 태깅 · 클릭 즉시 구간 탐색 재생 · @멘션 역링크 자동 집계
   - 모티프 매트릭스(교차표) 뷰: 세로축 BGM 트랙(스토리/지역순) × 가로축 모티프 한눈 조망 및 셀 즉시 재생·태깅
   ========================================================================== */

(function (global) {
  'use strict';

  var Core = global.WorldCore;
  if (!Core) {
    console.error('[Part5-Music] WorldCore가 로드되지 않았습니다.');
    return;
  }

  /* ------------------------------------------------------------------------
     1. 상수 및 시간 포맷 유틸리티
     ------------------------------------------------------------------------ */
  var DEFAULT_EMOTIONS = ['비장함', '아련한 그리움', '불길한 전조', '신비·경외감', '평화·안식', '결의·고양감'];
  var DEFAULT_INSTRUMENTS = ['피아노', '첼로', '바이올린', '비올라', '호른', '오보에', '플루트', '하프', '오르골', '파이프 오르간', '어쿠스틱 기타', '성악 코러스', '신시사이저 패드'];
  var DEFAULT_TRACK_CATS = ['지역 테마', '캐릭터 테마', '전투·긴장', '일상·회상', '사건·연출', '보스·클라이맥스', '오프닝·엔딩'];
  var DEFAULT_KEYS = ['C Major', 'A Minor', 'D Minor', 'D Major', 'E Minor', 'F Major', 'F# Minor', 'G Major', 'G Minor', 'Bb Major', 'C Minor'];
  var DEFAULT_TIMESIGS = ['4/4', '3/4', '6/8', '5/4', '7/8', '12/8', '2/4'];

  function parseTimeToSec(str) {
    if (str === null || str === undefined) return 0;
    var s = String(str).trim();
    if (!s) return 0;
    var parts = s.split(':').map(function (p) { return parseFloat(p); });
    if (parts.some(function (n) { return isNaN(n) || n < 0; })) return 0;
    if (parts.length === 1) return Math.max(0, parts[0]);
    if (parts.length === 2) return Math.max(0, parts[0] * 60 + parts[1]);
    if (parts.length >= 3) return Math.max(0, parts[0] * 3600 + parts[1] * 60 + parts[2]);
    return 0;
  }

  function formatSecToTime(sec) {
    if (typeof sec !== 'number' || !isFinite(sec) || sec < 0) return '0:00';
    var total = Math.floor(sec);
    var hrs = Math.floor(total / 3600);
    var mins = Math.floor((total % 3600) / 60);
    var secs = total % 60;
    if (hrs > 0) {
      return hrs + ':' + String(mins).padStart(2, '0') + ':' + String(secs).padStart(2, '0');
    }
    return mins + ':' + String(secs).padStart(2, '0');
  }

  function normalizeTimeInput(str) {
    var trimmed = String(str || '').trim();
    if (!trimmed) return '';
    return formatSecToTime(parseTimeToSec(trimmed));
  }

  function ensureMusicArraysAndOrder() {
    var d = Core.state.data;
    if (!Array.isArray(d.motifs)) d.motifs = [];
    if (!Array.isArray(d.tracks)) d.tracks = [];

    for (var i = 0; i < d.motifs.length; i++) {
      if (typeof d.motifs[i].sortOrder !== 'number' || !isFinite(d.motifs[i].sortOrder)) {
        d.motifs[i].sortOrder = i + 1;
      }
    }
    for (var j = 0; j < d.tracks.length; j++) {
      if (typeof d.tracks[j].sortOrder !== 'number' || !isFinite(d.tracks[j].sortOrder)) {
        d.tracks[j].sortOrder = j + 1;
      }
      if (!Array.isArray(d.tracks[j].cueTags)) {
        d.tracks[j].cueTags = [];
      }
    }
  }

  function getSortedMotifs() {
    ensureMusicArraysAndOrder();
    return Core.state.data.motifs.slice().sort(function (a, b) {
      return (a.sortOrder || 0) - (b.sortOrder || 0);
    });
  }

  function getSortedTracks() {
    ensureMusicArraysAndOrder();
    return Core.state.data.tracks.slice().sort(function (a, b) {
      return (a.sortOrder || 0) - (b.sortOrder || 0);
    });
  }

  function getMotifDisplayTitle(m) {
    if (!m) return '미지정 모티프';
    return m.code ? m.code + ' ' + m.name : m.name;
  }

  function suggestNextMotifCode() {
    var motifs = Core.state.data.motifs || [];
    var maxNum = motifs.length;
    motifs.forEach(function (m) {
      var match = String(m.code || '').match(/(\d+)/);
      if (match) {
        var n = parseInt(match[1], 10);
        if (n > maxNum) maxNum = n;
      }
    });
    return 'M-' + String(maxNum + 1).padStart(2, '0');
  }

  function renderLinkedRefsChips(linkedRefs) {
    if (!Array.isArray(linkedRefs) || !linkedRefs.length) return '';
    var lookup = {};
    Core.getAllEntities().forEach(function (e) { lookup[e.ref] = e; });
    var items = linkedRefs.map(function (r) { return lookup[r]; }).filter(Boolean);
    if (!items.length) return '';
    return (
      '<div class="pin-pop-tags">' +
      items
        .map(function (it) {
          return (
            '<button type="button" class="pin-link-tag" data-wc-mention-type="' +
            Core.escapeHtml(it.type) +
            '" data-wc-mention-id="' +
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

  /* ------------------------------------------------------------------------
     2. 런타임 상태 & 스튜디오 오디오 플레이어 엔진
     ------------------------------------------------------------------------ */
  var containerEl = null;
  var viewSwitchEl = null;
  var filterRowEl = null;
  var playerDeckEl = null;
  var contentWrapEl = null;

  var subView = 'tracks'; // 'tracks' | 'motifs' | 'matrix'
  var trackCategoryFilter = 'all';
  var searchQuery = '';
  var highlightedItemId = null;

  var audioEl = null;
  var activeObjectUrl = null;
  var isScrubbing = false;
  var playerState = {
    kind: null, // 'track' | 'motif'
    id: null,
    title: '재생 대기 중',
    metaText: '트랙 또는 모티프의 [재생] 버튼이나 타임스탬프를 클릭하세요.',
    color: '#d4a853',
    hasAudio: false,
    isPlaying: false,
    loop: false,
    volume: 0.85,
    currentSec: 0,
    durationSec: 0
  };

  function revokeActiveObjectUrl() {
    if (activeObjectUrl) {
      try { URL.revokeObjectURL(activeObjectUrl); } catch (_e) {}
      activeObjectUrl = null;
    }
  }

  function ensureAudioElement() {
    if (audioEl) return audioEl;
    audioEl = new Audio();
    audioEl.preload = 'metadata';
    audioEl.volume = playerState.volume;
    audioEl.loop = playerState.loop;

    audioEl.addEventListener('loadedmetadata', function () {
      playerState.durationSec = isFinite(audioEl.duration) ? audioEl.duration : 0;
      syncPlayerDeckReadouts();
    });

    audioEl.addEventListener('timeupdate', function () {
      if (!isScrubbing) {
        playerState.currentSec = audioEl.currentTime || 0;
        if (isFinite(audioEl.duration) && audioEl.duration > 0) {
          playerState.durationSec = audioEl.duration;
        }
        syncPlayerDeckReadouts();
      }
    });

    audioEl.addEventListener('play', function () {
      playerState.isPlaying = true;
      syncPlayerDeckReadouts();
      updatePlayingCardIndicators();
    });

    audioEl.addEventListener('pause', function () {
      playerState.isPlaying = false;
      syncPlayerDeckReadouts();
      updatePlayingCardIndicators();
    });

    audioEl.addEventListener('ended', function () {
      if (!audioEl.loop) {
        playerState.isPlaying = false;
        syncPlayerDeckReadouts();
        updatePlayingCardIndicators();
      }
    });

    audioEl.addEventListener('error', function () {
      playerState.isPlaying = false;
      syncPlayerDeckReadouts();
      updatePlayingCardIndicators();
      if (playerState.hasAudio) {
        Core.toast('오디오 파일을 재생할 수 없습니다. 파일 형식이나 audio/ 경로를 확인해 주세요.', 'error');
      }
    });

    return audioEl;
  }

  function resolveItemAudioUrl(item) {
    if (!item) return Promise.resolve(null);
    if (item.audioSourceType === 'path' && item.audioPath) {
      return Promise.resolve({ url: item.audioPath, isObjectUrl: false });
    }
    if (item.audioSourceType === 'idb' && item.audioAssetId) {
      return Core.assets.get(item.audioAssetId).then(function (stored) {
        if (!stored) return null;
        if (typeof stored === 'string') {
          return { url: stored, isObjectUrl: false };
        }
        if (global.Blob && stored instanceof global.Blob) {
          var objUrl = URL.createObjectURL(stored);
          return { url: objUrl, isObjectUrl: true };
        }
        return null;
      });
    }
    return Promise.resolve(null);
  }

  function loadAndPlayAudioItem(kind, itemId, seekSec, autoPlay) {
    ensureAudioElement();
    var d = Core.state.data;
    var item = kind === 'motif'
      ? (d.motifs || []).find(function (m) { return m.id === itemId; })
      : (d.tracks || []).find(function (t) { return t.id === itemId; });
    if (!item) return;

    var isSameItem = playerState.kind === kind && playerState.id === item.id && playerState.hasAudio && audioEl.src;

    if (kind === 'motif') {
      playerState.title = '[모티프 스케치] ' + getMotifDisplayTitle(item);
      playerState.metaText = [item.emotion, Array.isArray(item.instruments) ? item.instruments.join(', ') : ''].filter(Boolean).join(' · ') || '모티프 원형 오디오';
      playerState.color = item.color || '#d4a853';
    } else {
      playerState.title = item.title;
      playerState.metaText = [
        item.category || 'BGM 트랙',
        item.bpm ? item.bpm + ' BPM' : '',
        item.musicalKey || '',
        item.timeSignature || ''
      ].filter(Boolean).join(' · ');
      playerState.color = item.color || '#6fa3eb';
    }

    if (isSameItem) {
      if (typeof seekSec === 'number' && isFinite(seekSec)) {
        try { audioEl.currentTime = Math.max(0, seekSec); } catch (_e) {}
        playerState.currentSec = Math.max(0, seekSec);
        if (autoPlay !== false) {
          audioEl.play().catch(function () {});
        }
      } else if (autoPlay !== false) {
        if (audioEl.paused) {
          audioEl.play().catch(function () {});
        } else {
          audioEl.pause();
        }
      }
      syncPlayerDeckReadouts();
      updatePlayingCardIndicators();
      return;
    }

    audioEl.pause();
    revokeActiveObjectUrl();
    playerState.kind = kind;
    playerState.id = item.id;
    playerState.currentSec = typeof seekSec === 'number' && isFinite(seekSec) ? Math.max(0, seekSec) : 0;
    playerState.durationSec = 0;

    resolveItemAudioUrl(item).then(function (resolved) {
      if (!resolved || !resolved.url) {
        playerState.hasAudio = false;
        playerState.isPlaying = false;
        audioEl.removeAttribute('src');
        syncPlayerDeckReadouts();
        updatePlayingCardIndicators();
        if (autoPlay !== false) {
          Core.toast('첨부된 오디오 파일이 없습니다. [편집]에서 mp3/wav 업로드 또는 audio/ 경로를 연결해 주세요.');
        }
        return;
      }

      if (resolved.isObjectUrl) activeObjectUrl = resolved.url;
      playerState.hasAudio = true;
      audioEl.src = resolved.url;

      var applySeekAndPlay = function () {
        audioEl.removeEventListener('loadedmetadata', applySeekAndPlay);
        if (typeof seekSec === 'number' && isFinite(seekSec) && seekSec > 0) {
          try { audioEl.currentTime = Math.min(seekSec, audioEl.duration || seekSec); } catch (_e) {}
          playerState.currentSec = seekSec;
        }
        syncPlayerDeckReadouts();
        if (autoPlay !== false) {
          audioEl.play().catch(function () {});
        }
      };

      audioEl.addEventListener('loadedmetadata', applySeekAndPlay);
      audioEl.load();
      syncPlayerDeckReadouts();
      updatePlayingCardIndicators();
    });
  }

  function findActiveCueAtCurrentSec() {
    if (playerState.kind !== 'track' || !playerState.id) return null;
    var tr = (Core.state.data.tracks || []).find(function (t) { return t.id === playerState.id; });
    if (!tr || !Array.isArray(tr.cueTags) || !tr.cueTags.length) return null;
    var t = playerState.currentSec;
    for (var i = 0; i < tr.cueTags.length; i++) {
      var cue = tr.cueTags[i];
      var s = typeof cue.startSec === 'number' ? cue.startSec : parseTimeToSec(cue.startTime);
      var e = cue.endTime ? (typeof cue.endSec === 'number' ? cue.endSec : parseTimeToSec(cue.endTime)) : (s + 8);
      if (t >= s && t <= Math.max(s + 1, e)) {
        return cue;
      }
    }
    return null;
  }

  /* ------------------------------------------------------------------------
     3. 상단 고정 스튜디오 오디오 데크 렌더링 및 실시간 상태 동기화
     ------------------------------------------------------------------------ */
  function buildPlayerDeckDOM() {
    if (!playerDeckEl) return;
    playerDeckEl.innerHTML =
      '<div class="music-deck-main">' +
      '  <button type="button" class="music-play-btn" id="btn-deck-playpause" title="재생 / 일시정지">' +
      Core.icons.play +
      '  </button>' +
      '  <div class="music-deck-info">' +
      '    <div class="music-deck-title-row">' +
      '      <span class="smart-picker-opt-dot" id="deck-color-dot" style="background:#d4a853"></span>' +
      '      <strong class="music-deck-title" id="deck-title-txt">재생 대기 중</strong>' +
      '      <span class="music-deck-meta" id="deck-meta-txt">트랙 또는 모티프의 [재생] 버튼이나 타임스탬프를 클릭하세요.</span>' +
      '    </div>' +
      '    <div class="music-deck-scrub-row">' +
      '      <span class="music-time-lbl" id="deck-cur-time">0:00</span>' +
      '      <input type="range" class="music-scrub-slider" id="deck-scrub-slider" min="0" max="100" step="0.1" value="0" disabled />' +
      '      <span class="music-time-lbl" id="deck-dur-time">0:00</span>' +
      '    </div>' +
      '  </div>' +
      '  <div class="music-deck-controls">' +
      '    <button type="button" class="btn btn-ghost btn-sm" id="btn-deck-tag-now" hidden title="현재 재생 시각으로 모티프 타임스탬프 태깅">+ 현 시점 구간 태깅</button>' +
      '    <button type="button" class="btn-xs" id="btn-deck-loop" title="반복 재생 토글">반복 OFF</button>' +
      '    <div class="music-vol-wrap" title="볼륨 조절">' +
      '      <span>' + Core.icons.volume + '</span>' +
      '      <input type="range" id="deck-vol-slider" min="0" max="1" step="0.02" value="0.85" />' +
      '    </div>' +
      '  </div>' +
      '</div>' +
      '<div class="music-deck-live-cue" id="deck-live-cue" hidden></div>';

    var playBtn = playerDeckEl.querySelector('#btn-deck-playpause');
    var scrubSlider = playerDeckEl.querySelector('#deck-scrub-slider');
    var loopBtn = playerDeckEl.querySelector('#btn-deck-loop');
    var volSlider = playerDeckEl.querySelector('#deck-vol-slider');
    var tagNowBtn = playerDeckEl.querySelector('#btn-deck-tag-now');

    playBtn.addEventListener('click', function () {
      ensureAudioElement();
      if (!playerState.id) {
        var firstWithAudio = getSortedTracks().find(function (t) { return t.audioSourceType && t.audioSourceType !== 'none'; }) ||
          getSortedMotifs().find(function (m) { return m.audioSourceType && m.audioSourceType !== 'none'; });
        if (firstWithAudio) {
          loadAndPlayAudioItem(firstWithAudio.title ? 'track' : 'motif', firstWithAudio.id, 0, true);
        } else {
          Core.toast('재생할 트랙이나 모티프를 먼저 선택하거나 오디오를 업로드해 주세요.');
        }
        return;
      }
      if (!playerState.hasAudio) {
        Core.toast('선택된 항목에 오디오 파일이 연결되어 있지 않습니다.');
        return;
      }
      if (audioEl.paused) {
        audioEl.play().catch(function () {});
      } else {
        audioEl.pause();
      }
    });

    scrubSlider.addEventListener('pointerdown', function () {
      isScrubbing = true;
    });
    scrubSlider.addEventListener('input', function () {
      isScrubbing = true;
      playerState.currentSec = parseFloat(scrubSlider.value) || 0;
      var curLbl = playerDeckEl.querySelector('#deck-cur-time');
      if (curLbl) curLbl.textContent = formatSecToTime(playerState.currentSec);
    });
    var finishScrub = function () {
      if (!isScrubbing) return;
      isScrubbing = false;
      if (audioEl && playerState.hasAudio) {
        try { audioEl.currentTime = parseFloat(scrubSlider.value) || 0; } catch (_e) {}
      }
      syncPlayerDeckReadouts();
    };
    scrubSlider.addEventListener('change', finishScrub);
    scrubSlider.addEventListener('pointerup', finishScrub);

    loopBtn.addEventListener('click', function () {
      ensureAudioElement();
      playerState.loop = !playerState.loop;
      audioEl.loop = playerState.loop;
      syncPlayerDeckReadouts();
    });

    volSlider.addEventListener('input', function () {
      ensureAudioElement();
      playerState.volume = parseFloat(volSlider.value);
      audioEl.volume = playerState.volume;
    });

    tagNowBtn.addEventListener('click', function () {
      if (playerState.kind === 'track' && playerState.id) {
        openCueTagModal(playerState.id, null, { prefillStartSec: playerState.currentSec });
      }
    });

    syncPlayerDeckReadouts();
  }

  function syncPlayerDeckReadouts() {
    if (!playerDeckEl) return;
    var playBtn = playerDeckEl.querySelector('#btn-deck-playpause');
    var dotEl = playerDeckEl.querySelector('#deck-color-dot');
    var titleEl = playerDeckEl.querySelector('#deck-title-txt');
    var metaEl = playerDeckEl.querySelector('#deck-meta-txt');
    var curEl = playerDeckEl.querySelector('#deck-cur-time');
    var durEl = playerDeckEl.querySelector('#deck-dur-time');
    var scrubEl = playerDeckEl.querySelector('#deck-scrub-slider');
    var loopBtn = playerDeckEl.querySelector('#btn-deck-loop');
    var tagNowBtn = playerDeckEl.querySelector('#btn-deck-tag-now');
    var liveCueEl = playerDeckEl.querySelector('#deck-live-cue');

    if (playBtn) {
      playBtn.innerHTML = playerState.isPlaying ? Core.icons.pause : Core.icons.play;
      playBtn.classList.toggle('is-playing', playerState.isPlaying);
    }
    if (dotEl) dotEl.style.background = playerState.color || '#d4a853';
    if (titleEl) titleEl.textContent = playerState.title;
    if (metaEl) metaEl.textContent = playerState.metaText;
    if (curEl) curEl.textContent = formatSecToTime(playerState.currentSec);
    if (durEl) durEl.textContent = formatSecToTime(playerState.durationSec);

    if (scrubEl && !isScrubbing) {
      scrubEl.disabled = !playerState.hasAudio;
      scrubEl.max = String(Math.max(1, playerState.durationSec || 100));
      scrubEl.value = String(Math.min(playerState.currentSec, Math.max(1, playerState.durationSec || 100)));
    }

    if (loopBtn) {
      loopBtn.textContent = playerState.loop ? '반복 ON' : '반복 OFF';
      loopBtn.classList.toggle('is-active-chip', playerState.loop);
    }

    if (tagNowBtn) {
      var showTagNow = playerState.kind === 'track' && Boolean(playerState.id);
      tagNowBtn.hidden = !showTagNow;
      if (showTagNow) {
        tagNowBtn.textContent = '+ 현 시점(' + formatSecToTime(playerState.currentSec) + ') 구간 태깅';
      }
    }

    if (liveCueEl) {
      var activeCue = findActiveCueAtCurrentSec();
      if (activeCue) {
        var motifObj = activeCue.motifId
          ? (Core.state.data.motifs || []).find(function (m) { return m.id === activeCue.motifId; })
          : null;
        var mLabel = motifObj ? getMotifDisplayTitle(motifObj) : '';
        var rangeTxt = activeCue.startTime + (activeCue.endTime ? ' ~ ' + activeCue.endTime : '');
        liveCueEl.hidden = false;
        liveCueEl.innerHTML =
          '<span class="music-live-badge">현재 구간 모티프</span>' +
          '<span style="font-family:var(--font-mono);color:var(--accent-gold);">' + Core.escapeHtml(rangeTxt) + '</span>' +
          (mLabel ? '<strong>' + Core.escapeHtml(mLabel) + '</strong>' : '') +
          (activeCue.variationNote
            ? '<span style="color:var(--text-secondary);">— ' + Core.renderMentionsHtml(activeCue.variationNote, 'track', playerState.id) + '</span>'
            : '');
      } else {
        liveCueEl.hidden = true;
        liveCueEl.innerHTML = '';
      }
    }
  }

  function updatePlayingCardIndicators() {
    if (!contentWrapEl) return;
    var playBtns = contentWrapEl.querySelectorAll('[data-play-item-id]');
    for (var i = 0; i < playBtns.length; i++) {
      var btn = playBtns[i];
      var kind = btn.getAttribute('data-play-item-kind');
      var id = btn.getAttribute('data-play-item-id');
      var isCurPlaying = playerState.isPlaying && playerState.kind === kind && playerState.id === id;
      btn.classList.toggle('is-playing', isCurPlaying);
      var iconSlot = btn.querySelector('.m-play-icon-slot');
      if (iconSlot) {
        iconSlot.innerHTML = isCurPlaying ? Core.icons.pause : Core.icons.play;
      }
    }
  }

  /* ------------------------------------------------------------------------
     4. 상단 서브 뷰 스위치 · 필터 바 렌더링
     ------------------------------------------------------------------------ */
  function renderMusicHeader() {
    if (!viewSwitchEl || !filterRowEl) return;
    var motifs = Core.state.data.motifs || [];
    var tracks = Core.state.data.tracks || [];

    viewSwitchEl.innerHTML =
      '<button type="button" class="graph-mode-btn' + (subView === 'tracks' ? ' is-active' : '') + '" data-music-view="tracks">' +
      '  트랙 스튜디오 (BGM ' + tracks.length + ')' +
      '</button>' +
      '<button type="button" class="graph-mode-btn' + (subView === 'motifs' ? ' is-active' : '') + '" data-music-view="motifs">' +
      '  모티프 카드 (DNA ' + motifs.length + ')' +
      '</button>' +
      '<button type="button" class="graph-mode-btn' + (subView === 'matrix' ? ' is-active' : '') + '" data-music-view="matrix">' +
      '  모티프 매트릭스 (교차표)' +
      '</button>';

    var vBtns = viewSwitchEl.querySelectorAll('[data-music-view]');
    for (var i = 0; i < vBtns.length; i++) {
      vBtns[i].addEventListener('click', function (ev) {
        subView = ev.currentTarget.getAttribute('data-music-view') || 'tracks';
        renderMusicWindow();
      });
    }

    var catFilterHtml = '';
    if (subView === 'tracks') {
      var usedCats = Core.collectUniqueValues(tracks, 'category', []);
      catFilterHtml =
        '<select id="music-track-cat-sel" class="form-select" style="width:auto;height:33px;padding:0 10px;font-size:12px;">' +
        '  <option value="all"' + (trackCategoryFilter === 'all' ? ' selected' : '') + '>트랙 구분 전체</option>' +
        usedCats
          .map(function (c) {
            return '<option value="' + Core.escapeHtml(c) + '"' + (trackCategoryFilter === c ? ' selected' : '') + '>' + Core.escapeHtml(c) + '</option>';
          })
          .join('') +
        '</select>';
    }

    var hintText = subView === 'matrix'
      ? '세로축(BGM 트랙 스토리/지역순) × 가로축(모티프) 교차표 · 타임스탬프 클릭 시 해당 구간 즉시 재생'
      : '좌측 그립 드래그 앤 드롭으로 순서 변경(매트릭스 행·열 순서와 자동 동기화) · 타임스탬프 클릭 시 즉시 재생';

    filterRowEl.innerHTML =
      '<div style="display:flex;gap:8px;flex:1 1 280px;max-width:560px;align-items:center;">' +
      '  <div class="smart-picker-search-wrap" style="flex:1 1 auto;">' +
      '    <span class="smart-picker-search-icon">' + Core.icons.search + '</span>' +
      '    <input type="text" class="smart-picker-search" id="music-search-input" value="' +
      Core.escapeHtml(searchQuery) +
      '" placeholder="모티프 코드 · 곡 제목 · 악기 · 조성(Key) · @멘션 검색..." />' +
      '  </div>' +
      catFilterHtml +
      '</div>' +
      '<span style="font-size:11.5px;color:var(--text-muted);">' + hintText + '</span>';

    var searchIn = filterRowEl.querySelector('#music-search-input');
    if (searchIn) {
      searchIn.addEventListener('input', function () {
        searchQuery = searchIn.value || '';
        renderMusicContent();
      });
    }

    var catSel = filterRowEl.querySelector('#music-track-cat-sel');
    if (catSel) {
      catSel.addEventListener('change', function () {
        trackCategoryFilter = catSel.value || 'all';
        renderMusicContent();
      });
    }
  }

  /* ------------------------------------------------------------------------
     5-A. [뷰 1] 트랙 스튜디오 (완성 BGM + 타임스탬프 모티프 구간 리스트)
     ------------------------------------------------------------------------ */
  function renderTracksView() {
    var tracks = getSortedTracks();
    var motifMap = {};
    (Core.state.data.motifs || []).forEach(function (m) { motifMap[m.id] = m; });

    if (trackCategoryFilter !== 'all') {
      tracks = tracks.filter(function (t) { return t.category === trackCategoryFilter; });
    }

    var q = searchQuery.trim().toLowerCase();
    if (q) {
      tracks = tracks.filter(function (t) {
        var inTitle = String(t.title || '').toLowerCase().indexOf(q) !== -1;
        var inCat = String(t.category || '').toLowerCase().indexOf(q) !== -1;
        var inKey = String(t.musicalKey || '').toLowerCase().indexOf(q) !== -1;
        var inDesc = String(t.description || '').toLowerCase().indexOf(q) !== -1;
        var inCues = (t.cueTags || []).some(function (cue) {
          var m = motifMap[cue.motifId];
          var mTxt = m ? getMotifDisplayTitle(m).toLowerCase() : '';
          return mTxt.indexOf(q) !== -1 || String(cue.variationNote || '').toLowerCase().indexOf(q) !== -1;
        });
        return inTitle || inCat || inKey || inDesc || inCues;
      });
    }

    if (!tracks.length) {
      contentWrapEl.innerHTML =
        '<div class="narrative-empty-state">' +
        '  <div style="color:var(--accent-gold);">' + Core.icons.music + '</div>' +
        '  <div style="font-family:var(--font-serif);font-size:17px;color:var(--text-primary);font-weight:700;">등록된 BGM 트랙이 없습니다</div>' +
        '  <div style="font-size:12.5px;line-height:1.6;">지역 테마·전투곡 등 완성 BGM 트랙을 추가하고 로컬 mp3/wav 음원과 타임스탬프별 라이트모티프 변주 구간을 기록해 보세요.</div>' +
        '  <button type="button" class="btn btn-primary btn-sm" id="btn-empty-add-track">+ 첫 BGM 트랙 등록</button>' +
        '</div>';
      contentWrapEl.querySelector('#btn-empty-add-track').addEventListener('click', function () {
        openTrackModal(null);
      });
      return;
    }

    var canDragTracks = trackCategoryFilter === 'all' && !q;

    contentWrapEl.innerHTML =
      '<div class="music-tracks-stack">' +
      tracks
        .map(function (tr, idx) {
          var accent = tr.color || '#6fa3eb';
          var isHi = tr.id === highlightedItemId;
          var hasAudio = tr.audioSourceType && tr.audioSourceType !== 'none';
          var isCurPlaying = playerState.isPlaying && playerState.kind === 'track' && playerState.id === tr.id;
          var audioBadge = tr.audioSourceType === 'idb'
            ? 'IndexedDB 음원 (' + (tr.audioFileName || '업로드됨') + ')'
            : (tr.audioSourceType === 'path' && tr.audioPath ? tr.audioPath : '음원 미연결');

          var sortedCues = (tr.cueTags || []).slice().sort(function (a, b) {
            return (a.startSec || 0) - (b.startSec || 0);
          });

          var cuesHtml = sortedCues.length
            ? '<div class="music-cue-list">' +
              sortedCues
                .map(function (cue) {
                  var mObj = cue.motifId ? motifMap[cue.motifId] : null;
                  var rangeLabel = cue.startTime + (cue.endTime ? ' ~ ' + cue.endTime : '');
                  var mChip = mObj
                    ? '<button type="button" class="music-motif-pill" style="--m-color:' +
                      Core.escapeHtml(mObj.color || '#d4a853') +
                      '" data-wc-mention-type="motif" data-wc-mention-id="' +
                      Core.escapeHtml(mObj.id) +
                      '">@' +
                      Core.escapeHtml(getMotifDisplayTitle(mObj)) +
                      '</button>'
                    : '';

                  return (
                    '<div class="music-cue-row">' +
                    '  <button type="button" class="music-stamp-seek-btn" data-seek-track="' +
                    Core.escapeHtml(tr.id) +
                    '" data-seek-sec="' +
                    (cue.startSec || 0) +
                    '" title="클릭하여 ' +
                    Core.escapeHtml(cue.startTime || '0:00') +
                    ' 구간부터 재생">' +
                    '    <span class="m-mini-play">' + Core.icons.play + '</span>' +
                    '    <span>' + Core.escapeHtml(rangeLabel) + '</span>' +
                    '  </button>' +
                    '  <div class="music-cue-main">' +
                    mChip +
                    (cue.variationNote
                      ? '<span class="music-cue-note">' + Core.renderMentionsHtml(cue.variationNote, 'track', tr.id) + '</span>'
                      : '') +
                    renderLinkedRefsChips(cue.linkedRefs) +
                    '  </div>' +
                    '  <div class="music-cue-actions">' +
                    '    <button type="button" class="btn-xs" data-edit-cue="' + Core.escapeHtml(cue.id) + '" data-cue-track="' + Core.escapeHtml(tr.id) + '">편집</button>' +
                    '    <button type="button" class="btn-xs" data-del-cue="' + Core.escapeHtml(cue.id) + '" data-cue-track="' + Core.escapeHtml(tr.id) + '">삭제</button>' +
                    '  </div>' +
                    '</div>'
                  );
                })
                .join('') +
              '</div>'
            : '<div class="music-cue-empty">등록된 타임스탬프 모티프 구간이 없습니다. 우측 [+ 구간 태깅]으로 멜로디 변주 지점을 표시해 보세요.</div>';

          var backlinks = Core.collectBacklinks('track', tr.id, tr.title);

          return (
            '<article class="music-track-card' +
            (isHi ? ' is-highlighted' : '') +
            '" id="music-card-' +
            Core.escapeHtml(tr.id) +
            '" data-track-card="' +
            Core.escapeHtml(tr.id) +
            '"' +
            (canDragTracks ? ' data-drag-id="' + Core.escapeHtml(tr.id) + '" data-drag-label="' + Core.escapeHtml(tr.title) + '"' : '') +
            ' style="--m-accent:' +
            Core.escapeHtml(accent) +
            '">' +
            '  <div class="music-track-header">' +
            '    <div class="music-track-title-group">' +
            (canDragTracks
              ? '<span class="drag-grip-handle" data-drag-handle title="드래그하여 트랙 스토리/지역 순서 변경">' + Core.icons.grip + '</span>'
              : '') +
            '      <span class="music-order-num">' + String(idx + 1).padStart(2, '0') + '</span>' +
            '      <button type="button" class="music-inline-play-btn' +
            (isCurPlaying ? ' is-playing' : '') +
            (!hasAudio ? ' is-disabled' : '') +
            '" data-play-item-kind="track" data-play-item-id="' +
            Core.escapeHtml(tr.id) +
            '" title="' + (hasAudio ? '트랙 재생 / 일시정지' : '음원 미연결') + '">' +
            '        <span class="m-play-icon-slot">' + (isCurPlaying ? Core.icons.pause : Core.icons.play) + '</span>' +
            '      </button>' +
            '      <div>' +
            '        <h3 class="music-card-title">' + Core.escapeHtml(tr.title) + '</h3>' +
            '        <div class="music-spec-pills">' +
            (tr.category ? '<span class="tl-chapter-chip">' + Core.escapeHtml(tr.category) + '</span>' : '') +
            (tr.bpm ? '<span class="tl-time-chip">' + Core.escapeHtml(tr.bpm) + ' BPM</span>' : '') +
            (tr.musicalKey ? '<span class="tl-time-chip">' + Core.escapeHtml(tr.musicalKey) + '</span>' : '') +
            (tr.timeSignature ? '<span class="tl-time-chip">' + Core.escapeHtml(tr.timeSignature) + '</span>' : '') +
            '          <span class="music-audio-src-tag' + (hasAudio ? ' is-ready' : '') + '">' + Core.escapeHtml(audioBadge) + '</span>' +
            '        </div>' +
            '      </div>' +
            '    </div>' +
            '    <div style="display:inline-flex;align-items:center;gap:5px;flex-wrap:wrap;">' +
            '      <button type="button" class="btn btn-primary btn-sm" data-add-cue-track="' + Core.escapeHtml(tr.id) + '">+ 구간 태깅</button>' +
            '      <button type="button" class="btn-xs" data-edit-track="' + Core.escapeHtml(tr.id) + '">상세·편집' + (backlinks.length ? ' (역링크 ' + backlinks.length + ')' : '') + '</button>' +
            '      <button type="button" class="btn-xs" data-del-track="' + Core.escapeHtml(tr.id) + '">삭제</button>' +
            '    </div>' +
            '  </div>' +
            (tr.description
              ? '<div class="tl-card-body" style="margin-top:2px;">' + Core.renderMentionsHtml(tr.description, 'track', tr.id) + '</div>'
              : '') +
            renderLinkedRefsChips(tr.linkedRefs) +
            cuesHtml +
            '</article>'
          );
        })
        .join('') +
      '</div>';

    if (canDragTracks && typeof Core.enableDragReorder === 'function') {
      Core.enableDragReorder(contentWrapEl, {
        layout: 'vertical',
        onReorder: function (plan) {
          ensureMusicArraysAndOrder();
          var arr = Core.state.data.tracks;
          arr.sort(function (a, b) { return (a.sortOrder || 0) - (b.sortOrder || 0); });
          if (Core.reorderArrayById(arr, 'id', plan.draggedId, plan.targetId, plan.insertAfter, true)) {
            Core.saveNow();
            renderMusicContent();
          }
        }
      });
    }

    bindTrackViewEvents();
  }

  function bindTrackViewEvents() {
    var playBtns = contentWrapEl.querySelectorAll('[data-play-item-kind="track"]');
    for (var i = 0; i < playBtns.length; i++) {
      playBtns[i].addEventListener('click', function (ev) {
        ev.stopPropagation();
        loadAndPlayAudioItem('track', ev.currentTarget.getAttribute('data-play-item-id'), null, true);
      });
    }

    var seekBtns = contentWrapEl.querySelectorAll('[data-seek-track]');
    for (var s = 0; s < seekBtns.length; s++) {
      seekBtns[s].addEventListener('click', function (ev) {
        ev.stopPropagation();
        var tid = ev.currentTarget.getAttribute('data-seek-track');
        var sec = parseFloat(ev.currentTarget.getAttribute('data-seek-sec')) || 0;
        loadAndPlayAudioItem('track', tid, sec, true);
      });
    }

    var addCueBtns = contentWrapEl.querySelectorAll('[data-add-cue-track]');
    for (var a = 0; a < addCueBtns.length; a++) {
      addCueBtns[a].addEventListener('click', function (ev) {
        ev.stopPropagation();
        var tid = ev.currentTarget.getAttribute('data-add-cue-track');
        var prefill = playerState.kind === 'track' && playerState.id === tid ? { prefillStartSec: playerState.currentSec } : {};
        openCueTagModal(tid, null, prefill);
      });
    }

    var editCueBtns = contentWrapEl.querySelectorAll('[data-edit-cue]');
    for (var ec = 0; ec < editCueBtns.length; ec++) {
      editCueBtns[ec].addEventListener('click', function (ev) {
        ev.stopPropagation();
        openCueTagModal(
          ev.currentTarget.getAttribute('data-cue-track'),
          ev.currentTarget.getAttribute('data-edit-cue'),
          {}
        );
      });
    }

    var delCueBtns = contentWrapEl.querySelectorAll('[data-del-cue]');
    for (var dc = 0; dc < delCueBtns.length; dc++) {
      delCueBtns[dc].addEventListener('click', function (ev) {
        ev.stopPropagation();
        var tid = ev.currentTarget.getAttribute('data-cue-track');
        var cid = ev.currentTarget.getAttribute('data-del-cue');
        var tr = (Core.state.data.tracks || []).find(function (x) { return x.id === tid; });
        if (!tr || !Array.isArray(tr.cueTags)) return;
        if (!global.confirm('이 타임스탬프 모티프 구간 태그를 삭제하시겠습니까?')) return;
        tr.cueTags = tr.cueTags.filter(function (c) { return c.id !== cid; });
        Core.saveNow();
        renderMusicContent();
        syncPlayerDeckReadouts();
      });
    }

    var editTrackBtns = contentWrapEl.querySelectorAll('[data-edit-track]');
    for (var et = 0; et < editTrackBtns.length; et++) {
      editTrackBtns[et].addEventListener('click', function (ev) {
        ev.stopPropagation();
        openTrackModal(ev.currentTarget.getAttribute('data-edit-track'));
      });
    }

    var delTrackBtns = contentWrapEl.querySelectorAll('[data-del-track]');
    for (var dt = 0; dt < delTrackBtns.length; dt++) {
      delTrackBtns[dt].addEventListener('click', function (ev) {
        ev.stopPropagation();
        var tid = ev.currentTarget.getAttribute('data-del-track');
        var tr = (Core.state.data.tracks || []).find(function (x) { return x.id === tid; });
        if (!tr) return;
        if (!global.confirm('"' + tr.title + '" BGM 트랙을 삭제하시겠습니까?')) return;
        if (tr.audioAssetId) Core.assets.remove(tr.audioAssetId);
        Core.state.data.tracks = Core.state.data.tracks.filter(function (x) { return x.id !== tid; });
        if (playerState.kind === 'track' && playerState.id === tid && audioEl) {
          audioEl.pause();
          playerState.id = null;
          playerState.hasAudio = false;
          playerState.title = '재생 대기 중';
          syncPlayerDeckReadouts();
        }
        Core.saveNow();
        renderMusicWindow();
        Core.toast('BGM 트랙이 삭제되었습니다.');
      });
    }

    var cards = contentWrapEl.querySelectorAll('[data-track-card]');
    for (var c = 0; c < cards.length; c++) {
      cards[c].addEventListener('dblclick', function (ev) {
        openTrackModal(ev.currentTarget.getAttribute('data-track-card'));
      });
    }
  }

  /* ------------------------------------------------------------------------
     5-B. [뷰 2] 모티프 카드 (음악적 DNA · 계이름/코드 메모 · 트랙 역링크 집계)
     ------------------------------------------------------------------------ */
  function renderMotifsView() {
    var motifs = getSortedMotifs();
    var q = searchQuery.trim().toLowerCase();
    if (q) {
      motifs = motifs.filter(function (m) {
        var inTitle = getMotifDisplayTitle(m).toLowerCase().indexOf(q) !== -1;
        var inEmo = String(m.emotion || '').toLowerCase().indexOf(q) !== -1;
        var inProg = String(m.progressionMemo || '').toLowerCase().indexOf(q) !== -1;
        var inBody = String(m.body || '').toLowerCase().indexOf(q) !== -1;
        var inInst = Array.isArray(m.instruments) && m.instruments.some(function (ins) {
          return String(ins).toLowerCase().indexOf(q) !== -1;
        });
        return inTitle || inEmo || inProg || inBody || inInst;
      });
    }

    if (!motifs.length) {
      contentWrapEl.innerHTML =
        '<div class="narrative-empty-state">' +
        '  <div style="color:var(--accent-gold);">' + Core.icons.music + '</div>' +
        '  <div style="font-family:var(--font-serif);font-size:17px;color:var(--text-primary);font-weight:700;">등록된 라이트모티프(음악적 DNA)가 없습니다</div>' +
        '  <div style="font-size:12.5px;line-height:1.6;">반복 등장하는 짧은 멜로디 조각(예: M-01 루시안의 테마), 핵심 정서, 주 악기, 계이름·코드 진행 및 스케치 녹음을 등록해 보세요.</div>' +
        '  <button type="button" class="btn btn-primary btn-sm" id="btn-empty-add-motif">+ 첫 모티프 카드 등록</button>' +
        '</div>';
      contentWrapEl.querySelector('#btn-empty-add-motif').addEventListener('click', function () {
        openMotifModal(null);
      });
      return;
    }

    var canDragMotifs = !q;

    contentWrapEl.innerHTML =
      '<div class="music-motifs-grid">' +
      motifs
        .map(function (m) {
          var accent = m.color || '#d4a853';
          var isHi = m.id === highlightedItemId;
          var hasAudio = m.audioSourceType && m.audioSourceType !== 'none';
          var isCurPlaying = playerState.isPlaying && playerState.kind === 'motif' && playerState.id === m.id;
          var mFullTitle = getMotifDisplayTitle(m);

          var instHtml = Array.isArray(m.instruments) && m.instruments.length
            ? m.instruments.map(function (ins) {
                return '<span class="tl-time-chip">' + Core.escapeHtml(ins) + '</span>';
              }).join('')
            : '';

          var backlinks = Core.collectBacklinks('motif', m.id, mFullTitle);
          var trackBacklinks = backlinks.filter(function (b) { return b.type === 'track'; });
          var otherBacklinks = backlinks.filter(function (b) { return b.type !== 'track'; });

          var usageBoxHtml =
            '<div class="motif-usage-box">' +
            '  <div class="motif-usage-head">' +
            '    <span>사용된 BGM 트랙 · 타임스탬프 역링크</span>' +
            '    <span>' + trackBacklinks.length + '곳</span>' +
            '  </div>' +
            (trackBacklinks.length
              ? '<div class="pin-pop-tags">' +
                trackBacklinks
                  .map(function (b) {
                    var seekAttr = typeof b.seekSec === 'number' ? ' data-wc-mention-seek="' + b.seekSec + '"' : '';
                    return (
                      '<button type="button" class="pin-link-tag" data-wc-mention-type="track" data-wc-mention-id="' +
                      Core.escapeHtml(b.id) +
                      '"' +
                      seekAttr +
                      '>' +
                      Core.escapeHtml(b.title) +
                      '</button>'
                    );
                  })
                  .join('') +
                '</div>'
              : '<div style="font-size:11px;color:var(--text-muted);">트랙에서 구간 태깅 시 자동 집계됩니다.</div>') +
            (otherBacklinks.length
              ? '<div class="pin-pop-tags" style="margin-top:4px;">' +
                otherBacklinks
                  .map(function (b) {
                    return (
                      '<button type="button" class="pin-link-tag" data-wc-mention-type="' +
                      Core.escapeHtml(b.type) +
                      '" data-wc-mention-id="' +
                      Core.escapeHtml(b.id) +
                      '">[' +
                      Core.escapeHtml(b.badge) +
                      '] ' +
                      Core.escapeHtml(b.title) +
                      '</button>'
                    );
                  })
                  .join('') +
                '</div>'
              : '') +
            '</div>';

          return (
            '<article class="music-motif-card' +
            (isHi ? ' is-highlighted' : '') +
            '" id="music-card-' +
            Core.escapeHtml(m.id) +
            '" data-motif-card="' +
            Core.escapeHtml(m.id) +
            '"' +
            (canDragMotifs ? ' data-drag-id="' + Core.escapeHtml(m.id) + '" data-drag-label="' + Core.escapeHtml(mFullTitle) + '"' : '') +
            ' style="--m-accent:' +
            Core.escapeHtml(accent) +
            '">' +
            '  <div class="tl-card-top">' +
            '    <div style="display:inline-flex;align-items:center;gap:6px;min-width:0;">' +
            (canDragMotifs
              ? '<span class="drag-grip-handle" data-drag-handle title="드래그하여 모티프 순서(매트릭스 열 순서) 이동">' + Core.icons.grip + '</span>'
              : '') +
            (m.code ? '<span class="motif-code-badge">' + Core.escapeHtml(m.code) + '</span>' : '') +
            (m.emotion ? '<span class="tl-chapter-chip">' + Core.escapeHtml(m.emotion) + '</span>' : '') +
            '    </div>' +
            '    <div style="display:inline-flex;align-items:center;gap:4px;">' +
            (hasAudio
              ? '<button type="button" class="btn-xs' + (isCurPlaying ? ' is-active-chip' : '') + '" data-play-item-kind="motif" data-play-item-id="' +
                Core.escapeHtml(m.id) +
                '"><span class="m-play-icon-slot" style="display:inline-flex;vertical-align:middle;margin-right:3px;">' +
                (isCurPlaying ? Core.icons.pause : Core.icons.play) +
                '</span>스케치</button>'
              : '') +
            '      <button type="button" class="btn-xs" data-edit-motif="' + Core.escapeHtml(m.id) + '">상세·편집</button>' +
            '      <button type="button" class="btn-xs" data-del-motif="' + Core.escapeHtml(m.id) + '">삭제</button>' +
            '    </div>' +
            '  </div>' +
            '  <h3 class="music-card-title">' + Core.escapeHtml(m.name) + '</h3>' +
            (instHtml ? '<div class="music-spec-pills">' + instHtml + '</div>' : '') +
            (m.progressionMemo
              ? '<div class="motif-progression-box">' + Core.escapeHtml(m.progressionMemo) + '</div>'
              : '') +
            (m.body
              ? '<div class="tl-card-body">' + Core.renderMentionsHtml(m.body, 'motif', m.id) + '</div>'
              : '') +
            renderLinkedRefsChips(m.linkedRefs) +
            usageBoxHtml +
            '</article>'
          );
        })
        .join('') +
      '</div>';

    if (canDragMotifs && typeof Core.enableDragReorder === 'function') {
      Core.enableDragReorder(contentWrapEl, {
        layout: 'grid',
        onReorder: function (plan) {
          ensureMusicArraysAndOrder();
          var arr = Core.state.data.motifs;
          arr.sort(function (a, b) { return (a.sortOrder || 0) - (b.sortOrder || 0); });
          if (Core.reorderArrayById(arr, 'id', plan.draggedId, plan.targetId, plan.insertAfter, true)) {
            Core.saveNow();
            renderMusicContent();
          }
        }
      });
    }

    var playBtns = contentWrapEl.querySelectorAll('[data-play-item-kind="motif"]');
    for (var i = 0; i < playBtns.length; i++) {
      playBtns[i].addEventListener('click', function (ev) {
        ev.stopPropagation();
        loadAndPlayAudioItem('motif', ev.currentTarget.getAttribute('data-play-item-id'), null, true);
      });
    }

    var editBtns = contentWrapEl.querySelectorAll('[data-edit-motif]');
    for (var j = 0; j < editBtns.length; j++) {
      editBtns[j].addEventListener('click', function (ev) {
        ev.stopPropagation();
        openMotifModal(ev.currentTarget.getAttribute('data-edit-motif'));
      });
    }

    var delBtns = contentWrapEl.querySelectorAll('[data-del-motif]');
    for (var k = 0; k < delBtns.length; k++) {
      delBtns[k].addEventListener('click', function (ev) {
        ev.stopPropagation();
        var mid = ev.currentTarget.getAttribute('data-del-motif');
        var m = (Core.state.data.motifs || []).find(function (x) { return x.id === mid; });
        if (!m) return;
        if (!global.confirm('"' + getMotifDisplayTitle(m) + '" 모티프 카드를 삭제하시겠습니까?')) return;
        if (m.audioAssetId) Core.assets.remove(m.audioAssetId);
        Core.state.data.motifs = Core.state.data.motifs.filter(function (x) { return x.id !== mid; });
        (Core.state.data.tracks || []).forEach(function (tr) {
          (tr.cueTags || []).forEach(function (c) {
            if (c.motifId === mid) c.motifId = '';
          });
        });
        Core.saveNow();
        renderMusicWindow();
        Core.toast('모티프 카드가 삭제되었습니다.');
      });
    }

    var mCards = contentWrapEl.querySelectorAll('[data-motif-card]');
    for (var c = 0; c < mCards.length; c++) {
      mCards[c].addEventListener('dblclick', function (ev) {
        openMotifModal(ev.currentTarget.getAttribute('data-motif-card'));
      });
    }
  }

  /* ------------------------------------------------------------------------
     5-C. [뷰 3] 모티프 매트릭스 (교차표: 세로축 BGM 트랙 × 가로축 모티프)
     ------------------------------------------------------------------------ */
  function renderMatrixView() {
    var motifs = getSortedMotifs();
    var tracks = getSortedTracks();
    var q = searchQuery.trim().toLowerCase();

    if (q) {
      tracks = tracks.filter(function (t) {
        return String(t.title || '').toLowerCase().indexOf(q) !== -1 ||
          String(t.category || '').toLowerCase().indexOf(q) !== -1;
      });
    }

    if (!motifs.length || !tracks.length) {
      contentWrapEl.innerHTML =
        '<div class="narrative-empty-state">' +
        '  <div style="color:var(--accent-gold);">' + Core.icons.layers + '</div>' +
        '  <div style="font-family:var(--font-serif);font-size:17px;color:var(--text-primary);font-weight:700;">모티프 매트릭스(교차표)를 구성할 항목이 필요합니다</div>' +
        '  <div style="font-size:12.5px;line-height:1.6;">세로축(BGM 트랙)과 가로축(모티프 카드)을 각각 1개 이상 등록하면, 어떤 멜로디가 어느 곡과 장면에서 변주·회수되는지 한눈에 조망하는 교차표가 활성화됩니다.</div>' +
        '  <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;">' +
        '    <button type="button" class="btn btn-sm" id="btn-mtx-add-motif">+ 모티프 등록</button>' +
        '    <button type="button" class="btn btn-primary btn-sm" id="btn-mtx-add-track">+ BGM 트랙 등록</button>' +
        '  </div>' +
        '</div>';
      contentWrapEl.querySelector('#btn-mtx-add-motif').addEventListener('click', function () {
        openMotifModal(null);
      });
      contentWrapEl.querySelector('#btn-mtx-add-track').addEventListener('click', function () {
        openTrackModal(null);
      });
      return;
    }

    var headColsHtml = motifs
      .map(function (m) {
        var accent = m.color || '#d4a853';
        return (
          '<th class="mtx-col-head" style="--m-accent:' + Core.escapeHtml(accent) + '">' +
          '  <button type="button" class="mtx-head-btn" data-mtx-open-motif="' + Core.escapeHtml(m.id) + '">' +
          (m.code ? '<span class="motif-code-badge" style="font-size:10px;padding:1px 5px;">' + Core.escapeHtml(m.code) + '</span>' : '') +
          '    <span class="mtx-motif-name">' + Core.escapeHtml(m.name) + '</span>' +
          (m.emotion ? '<span class="mtx-motif-emo">' + Core.escapeHtml(m.emotion) + '</span>' : '') +
          '  </button>' +
          '</th>'
        );
      })
      .join('');

    var bodyRowsHtml = tracks
      .map(function (tr, rIdx) {
        var hasAudio = tr.audioSourceType && tr.audioSourceType !== 'none';
        var cellsHtml = motifs
          .map(function (m) {
            var matchedCues = (tr.cueTags || [])
              .filter(function (c) { return c.motifId === m.id; })
              .sort(function (a, b) { return (a.startSec || 0) - (b.startSec || 0); });

            var pills = matchedCues
              .map(function (cue) {
                var rng = cue.startTime + (cue.endTime ? '~' + cue.endTime : '');
                return (
                  '<div class="mtx-cue-chip" style="--m-accent:' + Core.escapeHtml(m.color || '#d4a853') + '">' +
                  '  <button type="button" class="mtx-cue-play" data-mtx-seek-track="' +
                  Core.escapeHtml(tr.id) +
                  '" data-mtx-seek-sec="' +
                  (cue.startSec || 0) +
                  '" title="이 타임스탬프부터 즉시 재생">' +
                  Core.escapeHtml(rng) +
                  '  </button>' +
                  (cue.variationNote
                    ? '<button type="button" class="mtx-cue-note" data-mtx-edit-cue="' +
                      Core.escapeHtml(cue.id) +
                      '" data-mtx-cue-track="' +
                      Core.escapeHtml(tr.id) +
                      '" title="클릭하여 변주 메모 편집">' +
                      Core.escapeHtml(cue.variationNote) +
                      '</button>'
                    : '') +
                  '</div>'
                );
              })
              .join('');

            return (
              '<td class="mtx-cell' + (matchedCues.length ? ' has-cues' : '') + '">' +
              '  <div class="mtx-cell-inner">' +
              pills +
              '    <button type="button" class="mtx-cell-add-btn" data-mtx-quick-track="' +
              Core.escapeHtml(tr.id) +
              '" data-mtx-quick-motif="' +
              Core.escapeHtml(m.id) +
              '" title="이 트랙에 ' + Core.escapeHtml(getMotifDisplayTitle(m)) + ' 구간 추가">+</button>' +
              '  </div>' +
              '</td>'
            );
          })
          .join('');

        return (
          '<tr>' +
          '  <th class="mtx-row-head">' +
          '    <div class="mtx-track-cell">' +
          '      <button type="button" class="music-inline-play-btn is-sm' + (!hasAudio ? ' is-disabled' : '') + '" data-play-item-kind="track" data-play-item-id="' +
          Core.escapeHtml(tr.id) +
          '" title="트랙 재생">' +
          '        <span class="m-play-icon-slot">' + Core.icons.play + '</span>' +
          '      </button>' +
          '      <button type="button" class="mtx-track-title-btn" data-mtx-open-track="' + Core.escapeHtml(tr.id) + '">' +
          '        <span class="mtx-track-idx">' + String(rIdx + 1).padStart(2, '0') + '. ' + Core.escapeHtml(tr.title) + '</span>' +
          '        <span class="mtx-track-sub">' +
          Core.escapeHtml([tr.category, tr.bpm ? tr.bpm + ' BPM' : '', tr.musicalKey].filter(Boolean).join(' · ') || 'BGM 트랙') +
          '        </span>' +
          '      </button>' +
          '    </div>' +
          '  </th>' +
          cellsHtml +
          '</tr>'
        );
      })
      .join('');

    contentWrapEl.innerHTML =
      '<div class="music-matrix-scroll">' +
      '  <table class="music-matrix-table">' +
      '    <thead>' +
      '      <tr>' +
      '        <th class="mtx-corner-cell">BGM 트랙 (세로) \\ 모티프 (가로)</th>' +
      headColsHtml +
      '      </tr>' +
      '    </thead>' +
      '    <tbody>' + bodyRowsHtml + '</tbody>' +
      '  </table>' +
      '</div>';

    var openMotifBtns = contentWrapEl.querySelectorAll('[data-mtx-open-motif]');
    for (var i = 0; i < openMotifBtns.length; i++) {
      openMotifBtns[i].addEventListener('click', function (ev) {
        openMotifModal(ev.currentTarget.getAttribute('data-mtx-open-motif'));
      });
    }

    var openTrackBtns = contentWrapEl.querySelectorAll('[data-mtx-open-track]');
    for (var j = 0; j < openTrackBtns.length; j++) {
      openTrackBtns[j].addEventListener('click', function (ev) {
        openTrackModal(ev.currentTarget.getAttribute('data-mtx-open-track'));
      });
    }

    var playBtns = contentWrapEl.querySelectorAll('[data-play-item-kind="track"]');
    for (var p = 0; p < playBtns.length; p++) {
      playBtns[p].addEventListener('click', function (ev) {
        ev.stopPropagation();
        loadAndPlayAudioItem('track', ev.currentTarget.getAttribute('data-play-item-id'), null, true);
      });
    }

    var seekBtns = contentWrapEl.querySelectorAll('[data-mtx-seek-track]');
    for (var s = 0; s < seekBtns.length; s++) {
      seekBtns[s].addEventListener('click', function (ev) {
        ev.stopPropagation();
        loadAndPlayAudioItem(
          'track',
          ev.currentTarget.getAttribute('data-mtx-seek-track'),
          parseFloat(ev.currentTarget.getAttribute('data-mtx-seek-sec')) || 0,
          true
        );
      });
    }

    var editCueBtns = contentWrapEl.querySelectorAll('[data-mtx-edit-cue]');
    for (var ec = 0; ec < editCueBtns.length; ec++) {
      editCueBtns[ec].addEventListener('click', function (ev) {
        ev.stopPropagation();
        openCueTagModal(
          ev.currentTarget.getAttribute('data-mtx-cue-track'),
          ev.currentTarget.getAttribute('data-mtx-edit-cue'),
          {}
        );
      });
    }

    var quickAddBtns = contentWrapEl.querySelectorAll('[data-mtx-quick-track]');
    for (var qa = 0; qa < quickAddBtns.length; qa++) {
      quickAddBtns[qa].addEventListener('click', function (ev) {
        ev.stopPropagation();
        openCueTagModal(
          ev.currentTarget.getAttribute('data-mtx-quick-track'),
          null,
          { preselectMotifId: ev.currentTarget.getAttribute('data-mtx-quick-motif') }
        );
      });
    }

    updatePlayingCardIndicators();
  }

  function renderMusicContent() {
    if (!contentWrapEl) return;
    if (subView === 'motifs') {
      renderMotifsView();
    } else if (subView === 'matrix') {
      renderMatrixView();
    } else {
      renderTracksView();
    }
  }

  function renderMusicWindow() {
    renderMusicHeader();
    renderMusicContent();
    syncPlayerDeckReadouts();
  }

  /* ------------------------------------------------------------------------
     6. 공통 로컬 오디오 연결 섹션 빌더 (IndexedDB 업로드 / audio/ 폴더 경로)
     ------------------------------------------------------------------------ */
  function buildAudioSourceFieldHtml(prefix, existing) {
    var srcType = existing && existing.audioSourceType ? existing.audioSourceType : 'none';
    var curFileLabel = existing && existing.audioFileName ? existing.audioFileName : '선택된 파일 없음';
    var curPath = existing && existing.audioPath ? existing.audioPath : '';

    return (
      '<div class="sheet-box">' +
      '  <div class="sheet-box-title"><span>로컬 오디오 파일 연결 (IndexedDB 직접 업로드 또는 audio/ 폴더 경로)</span></div>' +
      '  <div class="graph-mode-switch" id="' + prefix + '-src-tabs" style="align-self:flex-start;">' +
      '    <button type="button" class="graph-mode-btn' + (srcType === 'idb' ? ' is-active' : '') + '" data-aud-mode="idb">파일 직접 업로드 (IndexedDB)</button>' +
      '    <button type="button" class="graph-mode-btn' + (srcType === 'path' ? ' is-active' : '') + '" data-aud-mode="path">로컬 audio/ 경로 참조</button>' +
      '    <button type="button" class="graph-mode-btn' + (srcType === 'none' ? ' is-active' : '') + '" data-aud-mode="none">오디오 미연결</button>' +
      '  </div>' +
      '  <div id="' + prefix + '-idb-pane"' + (srcType !== 'idb' ? ' hidden' : '') + '>' +
      '    <input type="file" id="' + prefix + '-file-in" accept="audio/*,.mp3,.wav,.ogg,.m4a,.flac,.aac" class="form-input" style="padding:6px;" />' +
      '    <div class="form-hint" id="' + prefix + '-file-status" style="margin-top:4px;">현재 보관 파일: ' + Core.escapeHtml(curFileLabel) + '</div>' +
      '  </div>' +
      '  <div id="' + prefix + '-path-pane"' + (srcType !== 'path' ? ' hidden' : '') + '>' +
      '    <input type="text" id="' + prefix + '-path-in" class="form-input" value="' + Core.escapeHtml(curPath) + '" placeholder="예: audio/clevant_day_theme.mp3" />' +
      '    <div class="form-hint" style="margin-top:4px;">WorldStudio/audio/ 폴더 안에 넣은 음원의 상대 경로를 입력하면 저장소 용량을 쓰지 않고 재생됩니다.</div>' +
      '  </div>' +
      '</div>'
    );
  }

  function mountAudioSourceController(dialog, prefix, existing) {
    var mode = existing && existing.audioSourceType ? existing.audioSourceType : 'none';
    var pendingDataUrl = null;
    var pendingFileName = existing && existing.audioFileName ? existing.audioFileName : '';

    var tabBtns = dialog.querySelectorAll('#' + prefix + '-src-tabs [data-aud-mode]');
    var idbPane = dialog.querySelector('#' + prefix + '-idb-pane');
    var pathPane = dialog.querySelector('#' + prefix + '-path-pane');
    var fileIn = dialog.querySelector('#' + prefix + '-file-in');
    var fileStatus = dialog.querySelector('#' + prefix + '-file-status');
    var pathIn = dialog.querySelector('#' + prefix + '-path-in');

    function syncModeUI(nextMode) {
      mode = nextMode;
      for (var i = 0; i < tabBtns.length; i++) {
        tabBtns[i].classList.toggle('is-active', tabBtns[i].getAttribute('data-aud-mode') === mode);
      }
      idbPane.hidden = mode !== 'idb';
      pathPane.hidden = mode !== 'path';
    }

    for (var i = 0; i < tabBtns.length; i++) {
      tabBtns[i].addEventListener('click', function (ev) {
        syncModeUI(ev.currentTarget.getAttribute('data-aud-mode') || 'none');
      });
    }

    fileIn.addEventListener('change', function (ev) {
      var f = ev.target.files && ev.target.files[0];
      if (!f) return;
      pendingFileName = f.name;
      fileStatus.textContent = '업로드 대기 중: ' + f.name + ' (' + (f.size / (1024 * 1024)).toFixed(2) + ' MB)';
      var reader = new FileReader();
      reader.onload = function (loadEv) {
        pendingDataUrl = String(loadEv.target.result || '');
        syncModeUI('idb');
      };
      reader.readAsDataURL(f);
    });

    return {
      commitToItem: function (targetItem) {
        var oldAssetId = targetItem.audioAssetId || null;
        if (mode === 'idb') {
          if (pendingDataUrl) {
            var newAssetId = oldAssetId || Core.uid('aud');
            targetItem.audioSourceType = 'idb';
            targetItem.audioAssetId = newAssetId;
            targetItem.audioFileName = pendingFileName;
            targetItem.audioPath = '';
            return Core.assets.put(newAssetId, pendingDataUrl);
          }
          if (oldAssetId) {
            targetItem.audioSourceType = 'idb';
            targetItem.audioPath = '';
            return Promise.resolve(true);
          }
          targetItem.audioSourceType = 'none';
          return Promise.resolve(true);
        }

        if (oldAssetId) {
          Core.assets.remove(oldAssetId);
          targetItem.audioAssetId = null;
          targetItem.audioFileName = '';
        }

        if (mode === 'path') {
          var pVal = (pathIn.value || '').trim();
          targetItem.audioSourceType = pVal ? 'path' : 'none';
          targetItem.audioPath = pVal;
          return Promise.resolve(true);
        }

        targetItem.audioSourceType = 'none';
        targetItem.audioPath = '';
        return Promise.resolve(true);
      }
    };
  }

  /* ------------------------------------------------------------------------
     7. 모달: 모티프 카드 생성/편집 · BGM 트랙 생성/편집 · 타임스탬프 구간 태깅
     ------------------------------------------------------------------------ */
  function openMotifModal(motifId) {
    var d = Core.state.data;
    ensureMusicArraysAndOrder();
    var existing = motifId ? d.motifs.find(function (x) { return x.id === motifId; }) : null;
    var selectedColor = existing && existing.color ? existing.color : '#d4a853';
    var mFullTitle = existing ? getMotifDisplayTitle(existing) : '';
    var backlinks = existing ? Core.collectBacklinks('motif', existing.id, mFullTitle) : [];

    var backlinksHtml = existing
      ? '<div class="sheet-box">' +
        '  <div class="sheet-box-title"><span>역링크 목록 (사용된 모든 트랙 · 타임스탬프 및 언급 문서)</span><span>' + backlinks.length + '건</span></div>' +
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
          : '<div class="form-hint">BGM 트랙 구간에 이 모티프를 태그하거나 문서에서 @멘션하면 자동 집계됩니다.</div>') +
        '</div>'
      : '';

    Core.openModal({
      title: existing ? '모티프 카드 상세 · 편집' : '새 모티프 카드 (음악적 DNA) 등록',
      subtitle: '반복 등장하는 짧은 멜로디 조각과 정서·악기·계이름 진행 및 스케치 오디오를 관리합니다.',
      size: 'lg',
      bodyHtml:
        '<form id="form-music-motif" class="form-stack">' +
        '  <div class="form-row">' +
        '    <div class="form-group">' +
        '      <label class="form-label" for="mtf-code-in">모티프 코드</label>' +
        '      <input type="text" id="mtf-code-in" class="form-input" value="' +
        Core.escapeHtml(existing ? existing.code || '' : suggestNextMotifCode()) +
        '" placeholder="예: M-01" />' +
        '    </div>' +
        '    <div class="form-group">' +
        '      <label class="form-label" for="mtf-name-in">모티프 이름</label>' +
        '      <input type="text" id="mtf-name-in" class="form-input" value="' +
        Core.escapeHtml(existing ? existing.name : '') +
        '" placeholder="예: 루시안의 테마, 고대 봉인의 선율..." required />' +
        '    </div>' +
        '  </div>' +
        '  <div class="form-row">' +
        '    <div class="form-group">' +
        '      <label class="form-label">핵심 정서 (최대 4개 표시·스크롤 / 검색·신규 확인)</label>' +
        '      <div id="mtf-picker-emotion"></div>' +
        '    </div>' +
        '    <div class="form-group">' +
        '      <label class="form-label">주 사용 악기 (복수 선택)</label>' +
        '      <div id="mtf-picker-inst"></div>' +
        '    </div>' +
        '  </div>' +
        '  <div class="form-group">' +
        '    <label class="form-label" for="mtf-prog-in">계이름 · 코드 진행 메모</label>' +
        '    <textarea id="mtf-prog-in" class="form-textarea" style="min-height:74px;font-family:var(--font-mono);" placeholder="예: Dm - Bb - Gm - A7  |  라 - 파 - 미 - 레 - 도# - 레 (단조 6도 도약 모티프)">' +
        Core.escapeHtml(existing ? existing.progressionMemo || '' : '') +
        '</textarea>' +
        '  </div>' +
        '  <div class="form-group">' +
        '    <label class="form-label">상징하는 대표 인물 · 단체 · 지역 · 사건 연결</label>' +
        '    <div id="mtf-picker-refs"></div>' +
        '  </div>' +
        '  <div class="form-group">' +
        '    <label class="form-label" for="mtf-body-in">작곡 의도 · 서사적 변주 구상 (@이름 입력 시 자동 링크)</label>' +
        '    <textarea id="mtf-body-in" class="form-textarea" style="min-height:96px;" placeholder="예: 초반부에는 오르골 단선율로 제시되다가 후반부 @왕도 결전 에서 금관 총주로 회수된다...">' +
        Core.escapeHtml(existing ? existing.body || '' : '') +
        '</textarea>' +
        '  </div>' +
        buildAudioSourceFieldHtml('mtf-aud', existing) +
        '  <div class="form-group">' +
        '    <label class="form-label">모티프 식별 색상 (매트릭스 및 칩 강조색)</label>' +
        '    <div id="mtf-color-picker"></div>' +
        '  </div>' +
        backlinksHtml +
        '</form>',
      footerHtml:
        '<button type="button" class="btn btn-ghost" data-modal-cancel>취소</button>' +
        '<button type="submit" form="form-music-motif" class="btn btn-primary">' +
        (existing ? '변경사항 저장' : '모티프 등록') +
        '</button>',
      onMount: function (dialog) {
        var emotionPicker = Core.mountSmartPicker(dialog.querySelector('#mtf-picker-emotion'), {
          multiple: false,
          entityLabel: '핵심 정서',
          selected: existing && existing.emotion ? [existing.emotion] : [],
          placeholder: '정서 검색 또는 새로 입력...',
          getItems: function () {
            return Core.collectUniqueValues(d.motifs, 'emotion', DEFAULT_EMOTIONS).map(function (v) {
              return { id: v, label: v };
            });
          }
        });

        var instPicker = Core.mountSmartPicker(dialog.querySelector('#mtf-picker-inst'), {
          multiple: true,
          entityLabel: '악기',
          selected: existing && Array.isArray(existing.instruments) ? existing.instruments : [],
          placeholder: '악기 검색 또는 새 악기 입력...',
          getItems: function () {
            return Core.collectUniqueValues(d.motifs, 'instruments', DEFAULT_INSTRUMENTS).map(function (v) {
              return { id: v, label: v };
            });
          }
        });

        var refsPicker = Core.mountSmartPicker(dialog.querySelector('#mtf-picker-refs'), {
          multiple: true,
          allowCreate: false,
          entityLabel: '상징 대상',
          selected: existing && Array.isArray(existing.linkedRefs) ? existing.linkedRefs : [],
          placeholder: '인물 · 단체 · 지역 · 사건 · 복선 검색...',
          getItems: function () {
            var selfKey = existing ? 'motif:' + existing.id : '';
            return Core.getAllEntities()
              .filter(function (e) { return e.ref !== selfKey && e.type !== 'track'; })
              .map(function (e) { return { id: e.ref, label: e.name, sublabel: e.badge }; });
          }
        });

        var audCtrl = mountAudioSourceController(dialog, 'mtf-aud', existing);

        Core.mountColorPicker(dialog.querySelector('#mtf-color-picker'), {
          value: selectedColor,
          onChange: function (hex) { selectedColor = hex; }
        });

        dialog.querySelector('[data-modal-cancel]').addEventListener('click', Core.closeModal);
        if (!existing) dialog.querySelector('#mtf-name-in').focus();

        dialog.querySelector('#form-music-motif').addEventListener('submit', function (ev) {
          ev.preventDefault();
          var nameVal = (dialog.querySelector('#mtf-name-in').value || '').trim();
          if (!nameVal) return;

          var now = new Date().toISOString();
          var targetObj = existing || {
            id: Core.uid('mtf'),
            sortOrder: d.motifs.length + 1,
            createdAt: now
          };

          targetObj.code = (dialog.querySelector('#mtf-code-in').value || '').trim();
          targetObj.name = nameVal;
          targetObj.emotion = emotionPicker.getSelected();
          targetObj.instruments = instPicker.getSelected();
          targetObj.progressionMemo = (dialog.querySelector('#mtf-prog-in').value || '').trim();
          targetObj.linkedRefs = refsPicker.getSelected();
          targetObj.body = (dialog.querySelector('#mtf-body-in').value || '').trim();
          targetObj.color = selectedColor;
          targetObj.updatedAt = now;

          if (!existing) d.motifs.push(targetObj);
          highlightedItemId = targetObj.id;

          audCtrl.commitToItem(targetObj).then(function () {
            if (playerState.kind === 'motif' && playerState.id === targetObj.id) {
              playerState.id = null;
            }
            Core.saveNow();
            Core.closeModal();
            renderMusicWindow();
            Core.toast('"' + getMotifDisplayTitle(targetObj) + '" 모티프가 저장되었습니다.', 'success');
          });
        });
      }
    });
  }

  function openTrackModal(trackId) {
    var d = Core.state.data;
    ensureMusicArraysAndOrder();
    var existing = trackId ? d.tracks.find(function (x) { return x.id === trackId; }) : null;
    var selectedColor = existing && existing.color ? existing.color : '#6fa3eb';
    var backlinks = existing ? Core.collectBacklinks('track', existing.id, existing.title) : [];

    var backlinksHtml = existing
      ? '<div class="sheet-box">' +
        '  <div class="sheet-box-title"><span>역링크 목록 (@' + Core.escapeHtml(existing.title) + ' 언급 · 연결 문서)</span><span>' + backlinks.length + '건</span></div>' +
        (backlinks.length
          ? '<div class="pin-pop-tags">' +
            backlinks
              .map(function (b) {
                return (
                  '<button type="button" class="pin-link-tag" data-wc-mention-type="' +
                  Core.escapeHtml(b.type) +
                  '" data-wc-mention-id="' +
                  Core.escapeHtml(b.id) +
                  '">[' +
                  Core.escapeHtml(b.badge) +
                  '] ' +
                  Core.escapeHtml(b.title) +
                  '</button>'
                );
              })
              .join('') +
            '</div>'
          : '<div class="form-hint">문서나 연표에서 이 트랙을 @멘션하면 이곳에 집계됩니다.</div>') +
        '</div>'
      : '';

    Core.openModal({
      title: existing ? 'BGM 트랙 상세 · 편집' : '새 BGM 트랙 등록',
      subtitle: '완성 BGM의 BPM·조성·박자와 로컬 오디오 파일(mp3/wav)을 연결합니다.',
      size: 'lg',
      bodyHtml:
        '<form id="form-music-track" class="form-stack">' +
        '  <div class="form-row">' +
        '    <div class="form-group">' +
        '      <label class="form-label" for="trk-title-in">곡 제목 (BGM 트랙명)</label>' +
        '      <input type="text" id="trk-title-in" class="form-input" value="' +
        Core.escapeHtml(existing ? existing.title : '') +
        '" placeholder="예: 클레반트 영지 낮 테마, 대열곡 심층 전투..." required />' +
        '    </div>' +
        '    <div class="form-group">' +
        '      <label class="form-label">트랙 용도 / 구분 (4행 스크롤 · 검색)</label>' +
        '      <div id="trk-picker-cat"></div>' +
        '    </div>' +
        '  </div>' +
        '  <div class="form-row" style="grid-template-columns:1fr 1.3fr 1fr;">' +
        '    <div class="form-group">' +
        '      <label class="form-label" for="trk-bpm-in">BPM (템포)</label>' +
        '      <input type="text" id="trk-bpm-in" class="form-input" value="' +
        Core.escapeHtml(existing ? existing.bpm || '' : '') +
        '" placeholder="예: 96 또는 84->132" />' +
        '    </div>' +
        '    <div class="form-group">' +
        '      <label class="form-label">조성 (Key)</label>' +
        '      <div id="trk-picker-key"></div>' +
        '    </div>' +
        '    <div class="form-group">' +
        '      <label class="form-label">박자 (Time Sig.)</label>' +
        '      <div id="trk-picker-timesig"></div>' +
        '    </div>' +
        '  </div>' +
        '  <div class="form-group">' +
        '    <label class="form-label">주요 사용 지역 · 인물 · 사건 · 복선 연결</label>' +
        '    <div id="trk-picker-refs"></div>' +
        '  </div>' +
        '  <div class="form-group">' +
        '    <label class="form-label" for="trk-desc-in">곡 해설 · 편곡/장면 연출 메모 (@이름 입력 시 자동 링크)</label>' +
        '    <textarea id="trk-desc-in" class="form-textarea" style="min-height:92px;" placeholder="예: @클레반트 영지의 서늘한 안개를 표현한 3/4박자 왈츠풍 테마...">' +
        Core.escapeHtml(existing ? existing.description || '' : '') +
        '</textarea>' +
        '  </div>' +
        buildAudioSourceFieldHtml('trk-aud', existing) +
        '  <div class="form-group">' +
        '    <label class="form-label">트랙 카드 강조 색상</label>' +
        '    <div id="trk-color-picker"></div>' +
        '  </div>' +
        backlinksHtml +
        '</form>',
      footerHtml:
        '<button type="button" class="btn btn-ghost" data-modal-cancel>취소</button>' +
        '<button type="submit" form="form-music-track" class="btn btn-primary">' +
        (existing ? '변경사항 저장' : 'BGM 트랙 추가') +
        '</button>',
      onMount: function (dialog) {
        var catPicker = Core.mountSmartPicker(dialog.querySelector('#trk-picker-cat'), {
          multiple: false,
          entityLabel: '트랙 구분',
          selected: existing && existing.category ? [existing.category] : [],
          placeholder: '구분 검색 또는 새로 입력...',
          getItems: function () {
            return Core.collectUniqueValues(d.tracks, 'category', DEFAULT_TRACK_CATS).map(function (v) {
              return { id: v, label: v };
            });
          }
        });

        var keyPicker = Core.mountSmartPicker(dialog.querySelector('#trk-picker-key'), {
          multiple: false,
          entityLabel: '조성(Key)',
          selected: existing && existing.musicalKey ? [existing.musicalKey] : [],
          placeholder: '조성 검색 또는 새로 입력 (예: D Minor)...',
          getItems: function () {
            return Core.collectUniqueValues(d.tracks, 'musicalKey', DEFAULT_KEYS).map(function (v) {
              return { id: v, label: v };
            });
          }
        });

        var timeSigPicker = Core.mountSmartPicker(dialog.querySelector('#trk-picker-timesig'), {
          multiple: false,
          entityLabel: '박자',
          selected: existing && existing.timeSignature ? [existing.timeSignature] : ['4/4'],
          placeholder: '박자 검색 또는 새로 입력 (예: 4/4, 3/4)...',
          getItems: function () {
            return Core.collectUniqueValues(d.tracks, 'timeSignature', DEFAULT_TIMESIGS).map(function (v) {
              return { id: v, label: v };
            });
          }
        });

        var refsPicker = Core.mountSmartPicker(dialog.querySelector('#trk-picker-refs'), {
          multiple: true,
          allowCreate: false,
          entityLabel: '연관 항목',
          selected: existing && Array.isArray(existing.linkedRefs) ? existing.linkedRefs : [],
          placeholder: '지역 · 인물 · 단체 · 사건 · 복선 검색...',
          getItems: function () {
            var selfKey = existing ? 'track:' + existing.id : '';
            return Core.getAllEntities()
              .filter(function (e) { return e.ref !== selfKey && e.type !== 'motif'; })
              .map(function (e) { return { id: e.ref, label: e.name, sublabel: e.badge }; });
          }
        });

        var audCtrl = mountAudioSourceController(dialog, 'trk-aud', existing);

        Core.mountColorPicker(dialog.querySelector('#trk-color-picker'), {
          value: selectedColor,
          onChange: function (hex) { selectedColor = hex; }
        });

        dialog.querySelector('[data-modal-cancel]').addEventListener('click', Core.closeModal);
        if (!existing) dialog.querySelector('#trk-title-in').focus();

        dialog.querySelector('#form-music-track').addEventListener('submit', function (ev) {
          ev.preventDefault();
          var titleVal = (dialog.querySelector('#trk-title-in').value || '').trim();
          if (!titleVal) return;

          var now = new Date().toISOString();
          var targetObj = existing || {
            id: Core.uid('trk'),
            cueTags: [],
            sortOrder: d.tracks.length + 1,
            createdAt: now
          };

          targetObj.title = titleVal;
          targetObj.category = catPicker.getSelected();
          targetObj.bpm = (dialog.querySelector('#trk-bpm-in').value || '').trim();
          targetObj.musicalKey = keyPicker.getSelected();
          targetObj.timeSignature = timeSigPicker.getSelected();
          targetObj.linkedRefs = refsPicker.getSelected();
          targetObj.description = (dialog.querySelector('#trk-desc-in').value || '').trim();
          targetObj.color = selectedColor;
          targetObj.updatedAt = now;

          if (!existing) d.tracks.push(targetObj);
          highlightedItemId = targetObj.id;

          audCtrl.commitToItem(targetObj).then(function () {
            if (playerState.kind === 'track' && playerState.id === targetObj.id) {
              playerState.id = null;
            }
            Core.saveNow();
            Core.closeModal();
            renderMusicWindow();
            Core.toast('"' + titleVal + '" BGM 트랙이 저장되었습니다.', 'success');
          });
        });
      }
    });
  }

  function openCueTagModal(trackId, cueId, extra) {
    var d = Core.state.data;
    var tr = (d.tracks || []).find(function (x) { return x.id === trackId; });
    if (!tr) return;
    if (!Array.isArray(tr.cueTags)) tr.cueTags = [];

    var opts = extra || {};
    var existing = cueId ? tr.cueTags.find(function (c) { return c.id === cueId; }) : null;

    var initStart = existing
      ? existing.startTime
      : (typeof opts.prefillStartSec === 'number' ? formatSecToTime(opts.prefillStartSec) : '0:00');
    var initEnd = existing ? (existing.endTime || '') : '';
    var initMotifId = existing
      ? (existing.motifId || '')
      : (opts.preselectMotifId || '');

    Core.openModal({
      title: existing ? '타임스탬프 모티프 구간 편집' : '타임스탬프 모티프 구간 태깅',
      subtitle: '대상 트랙: ' + tr.title + ' — 특정 재생 구간에 모티프와 변주·인물·사건을 연결합니다.',
      bodyHtml:
        '<form id="form-music-cue" class="form-stack">' +
        '  <div class="form-row">' +
        '    <div class="form-group">' +
        '      <div style="display:flex;align-items:center;justify-content:space-between;">' +
        '        <label class="form-label" for="cue-start-in">시작 타임스탬프 (필수)</label>' +
        (playerState.kind === 'track' && playerState.id === tr.id
          ? '<button type="button" class="btn-xs" id="btn-cue-grab-start">현 재생시각 입력</button>'
          : '') +
        '      </div>' +
        '      <input type="text" id="cue-start-in" class="form-input" value="' + Core.escapeHtml(initStart) + '" placeholder="예: 0:42" required />' +
        '    </div>' +
        '    <div class="form-group">' +
        '      <div style="display:flex;align-items:center;justify-content:space-between;">' +
        '        <label class="form-label" for="cue-end-in">종료 타임스탬프 (선택)</label>' +
        (playerState.kind === 'track' && playerState.id === tr.id
          ? '<button type="button" class="btn-xs" id="btn-cue-grab-end">현 재생시각 입력</button>'
          : '') +
        '      </div>' +
        '      <input type="text" id="cue-end-in" class="form-input" value="' + Core.escapeHtml(initEnd) + '" placeholder="예: 1:05" />' +
        '    </div>' +
        '  </div>' +
        '  <div class="form-group">' +
        '    <label class="form-label">등장 라이트모티프 선택 (최대 4개 표시·스크롤 / 검색·신규 생성 가능)</label>' +
        '    <div id="cue-picker-motif"></div>' +
        '  </div>' +
        '  <div class="form-group">' +
        '    <label class="form-label" for="cue-note-in">변주 방식 · 사용 악기 · 장면 메모 (@이름 입력 시 자동 링크)</label>' +
        '    <input type="text" id="cue-note-in" class="form-input" value="' +
        Core.escapeHtml(existing ? existing.variationNote || '' : '') +
        '" placeholder="예: 단조 변주, 첼로 독주 — @루시안 이 폐허를 바라보는 장면" />' +
        '  </div>' +
        '  <div class="form-group">' +
        '    <label class="form-label">이 구간과 연관된 인물 · 지역 · 사건 · 복선 태그</label>' +
        '    <div id="cue-picker-refs"></div>' +
        '  </div>' +
        '</form>',
      footerHtml:
        '<button type="button" class="btn btn-ghost" data-modal-cancel>취소</button>' +
        '<button type="submit" form="form-music-cue" class="btn btn-primary">' +
        (existing ? '구간 수정 저장' : '구간 태그 등록') +
        '</button>',
      onMount: function (dialog) {
        var startIn = dialog.querySelector('#cue-start-in');
        var endIn = dialog.querySelector('#cue-end-in');

        var grabStart = dialog.querySelector('#btn-cue-grab-start');
        if (grabStart) {
          grabStart.addEventListener('click', function () {
            startIn.value = formatSecToTime(playerState.currentSec);
          });
        }
        var grabEnd = dialog.querySelector('#btn-cue-grab-end');
        if (grabEnd) {
          grabEnd.addEventListener('click', function () {
            endIn.value = formatSecToTime(playerState.currentSec);
          });
        }

        var motifPicker = Core.mountSmartPicker(dialog.querySelector('#cue-picker-motif'), {
          multiple: false,
          entityLabel: '모티프',
          selected: initMotifId ? [initMotifId] : [],
          placeholder: '기존 모티프(M-01...) 검색 또는 새 모티프명 입력...',
          getItems: function () {
            return getSortedMotifs().map(function (m) {
              return {
                id: m.id,
                label: getMotifDisplayTitle(m),
                sublabel: m.emotion || '모티프',
                color: m.color || '#d4a853'
              };
            });
          },
          onCreate: function (newName) {
            var now = new Date().toISOString();
            var createdMotif = {
              id: Core.uid('mtf'),
              code: suggestNextMotifCode(),
              name: newName,
              color: '#d4a853',
              emotion: '',
              instruments: [],
              progressionMemo: '',
              body: '',
              linkedRefs: [],
              audioSourceType: 'none',
              audioAssetId: null,
              audioFileName: '',
              audioPath: '',
              sortOrder: d.motifs.length + 1,
              createdAt: now,
              updatedAt: now
            };
            d.motifs.push(createdMotif);
            Core.save();
            return {
              id: createdMotif.id,
              label: getMotifDisplayTitle(createdMotif),
              sublabel: '신규 모티프',
              color: createdMotif.color
            };
          }
        });

        var refsPicker = Core.mountSmartPicker(dialog.querySelector('#cue-picker-refs'), {
          multiple: true,
          allowCreate: false,
          entityLabel: '연관 대상',
          selected: existing && Array.isArray(existing.linkedRefs) ? existing.linkedRefs : [],
          placeholder: '인물 · 단체 · 지역 · 사건 · 복선 검색...',
          getItems: function () {
            return Core.getAllEntities()
              .filter(function (e) { return e.type !== 'track' && e.type !== 'motif'; })
              .map(function (e) { return { id: e.ref, label: e.name, sublabel: e.badge }; });
          }
        });

        dialog.querySelector('[data-modal-cancel]').addEventListener('click', Core.closeModal);

        dialog.querySelector('#form-music-cue').addEventListener('submit', function (ev) {
          ev.preventDefault();
          var normStart = normalizeTimeInput(startIn.value) || '0:00';
          var normEnd = normalizeTimeInput(endIn.value);
          var sSec = parseTimeToSec(normStart);
          var eSec = normEnd ? parseTimeToSec(normEnd) : sSec;

          var payload = {
            startTime: normStart,
            endTime: normEnd,
            startSec: sSec,
            endSec: Math.max(sSec, eSec),
            motifId: motifPicker.getSelected() || '',
            variationNote: (dialog.querySelector('#cue-note-in').value || '').trim(),
            linkedRefs: refsPicker.getSelected()
          };

          if (existing) {
            Object.assign(existing, payload);
          } else {
            tr.cueTags.push(Object.assign({ id: Core.uid('cue') }, payload));
          }

          tr.cueTags.sort(function (a, b) { return (a.startSec || 0) - (b.startSec || 0); });
          Core.saveNow();
          Core.closeModal();
          renderMusicWindow();
          Core.toast('타임스탬프 구간 태그가 저장되었습니다.', 'success');
        });
      }
    });
  }

  /* ------------------------------------------------------------------------
     8. 창 DOM 마운트 및 외부 점프 브릿지(openMotif / openTrack) 등록
     ------------------------------------------------------------------------ */
  function buildMusicDOM(container) {
    container.innerHTML =
      '<div class="narrative-page music-studio-page">' +
      '  <header class="narrative-header-bar">' +
      '    <div class="narrative-header-inner">' +
      '      <div class="narrative-top-row">' +
      '        <div class="graph-mode-switch" id="music-view-switch" role="tablist" aria-label="음악 스튜디오 뷰 전환"></div>' +
      '        <div style="display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
      '          <button type="button" class="btn btn-sm" id="btn-music-new-motif">+ 새 모티프 (DNA)</button>' +
      '          <button type="button" class="btn btn-primary btn-sm" id="btn-music-new-track">+ 새 BGM 트랙</button>' +
      '        </div>' +
      '      </div>' +
      '      <div class="narrative-sub-row" id="music-filter-row"></div>' +
      '      <div class="music-player-deck" id="music-player-deck"></div>' +
      '    </div>' +
      '  </header>' +
      '  <div class="narrative-scroll-area">' +
      '    <div class="narrative-content-wrap" id="music-content-wrap"></div>' +
      '  </div>' +
      '</div>';

    viewSwitchEl = container.querySelector('#music-view-switch');
    filterRowEl = container.querySelector('#music-filter-row');
    playerDeckEl = container.querySelector('#music-player-deck');
    contentWrapEl = container.querySelector('#music-content-wrap');

    container.querySelector('#btn-music-new-motif').addEventListener('click', function () {
      openMotifModal(null);
    });
    container.querySelector('#btn-music-new-track').addEventListener('click', function () {
      openTrackModal(null);
    });

    buildPlayerDeckDOM();
  }

  function focusAndOpenMotif(motifId) {
    var m = (Core.state.data.motifs || []).find(function (x) { return x.id === motifId; });
    if (!m) return;
    subView = 'motifs';
    searchQuery = '';
    highlightedItemId = m.id;
    renderMusicWindow();
    requestAnimationFrame(function () {
      var el = containerEl && containerEl.querySelector('#music-card-' + m.id);
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      openMotifModal(m.id);
    });
  }

  function focusAndOpenTrack(trackId, extraOpts) {
    var tr = (Core.state.data.tracks || []).find(function (x) { return x.id === trackId; });
    if (!tr) return;
    subView = 'tracks';
    trackCategoryFilter = 'all';
    searchQuery = '';
    highlightedItemId = tr.id;
    renderMusicWindow();

    var opts = extraOpts || {};
    var hasSeek = typeof opts.seekSec === 'number' && isFinite(opts.seekSec);

    requestAnimationFrame(function () {
      var el = containerEl && containerEl.querySelector('#music-card-' + tr.id);
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      if (hasSeek) {
        loadAndPlayAudioItem('track', tr.id, opts.seekSec, true);
      } else {
        openTrackModal(tr.id);
      }
    });
  }

  Core.registerModule('music', {
    init: function (container) {
      containerEl = container;
      ensureMusicArraysAndOrder();
      buildMusicDOM(container);
      renderMusicWindow();
    },
    render: function () {
      ensureMusicArraysAndOrder();
      renderMusicWindow();
    },
    onActivate: function () {
      ensureMusicArraysAndOrder();
      renderMusicWindow();
    },
    openMotif: focusAndOpenMotif,
    openTrack: focusAndOpenTrack
  });
})(window);
