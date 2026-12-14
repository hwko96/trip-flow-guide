/*!
 * main.js — 메인 페이지: 가이드 허브 필터 + 실시간 교통·코스 빠른 추천 위젯
 */
(function () {
  'use strict';

  var TT = window.TripTransit || null;
  var adapter = TT ? new TT.Adapter(window.TRIP_TRANSIT_CONFIG || {}) : null;

  /* =====================================================================
   * 1. 가이드 허브 — 지역/테마/검색 필터
   * ===================================================================== */
  var hub = document.querySelector('[data-hub]');
  if (hub) {
    var cards = Array.prototype.slice.call(hub.querySelectorAll('[data-guide-card]'));
    var regionButtons = Array.prototype.slice.call(document.querySelectorAll('[data-region-filter]'));
    var themeButtons = Array.prototype.slice.call(document.querySelectorAll('[data-theme-filter]'));
    var searchInput = document.querySelector('[data-hub-search]');
    var countEl = document.querySelector('[data-hub-count]');
    var emptyEl = document.querySelector('[data-hub-empty]');
    var state = { region: 'all', theme: 'all', q: '' };

    var apply = function () {
      var shown = 0;
      cards.forEach(function (card) {
        var okRegion = state.region === 'all' || card.getAttribute('data-region') === state.region;
        var themes = (card.getAttribute('data-themes') || '').split('|');
        var okTheme = state.theme === 'all' || themes.indexOf(state.theme) !== -1;
        var haystack = card.getAttribute('data-search') || '';
        var okQuery = !state.q || haystack.indexOf(state.q) !== -1;
        var visible = okRegion && okTheme && okQuery;
        card.hidden = !visible;
        if (visible) shown++;
      });
      if (countEl) countEl.textContent = String(shown);
      if (emptyEl) emptyEl.hidden = shown !== 0;
      regionButtons.forEach(function (b) {
        b.setAttribute('aria-pressed', b.getAttribute('data-region-filter') === state.region ? 'true' : 'false');
      });
      themeButtons.forEach(function (b) {
        b.setAttribute('aria-pressed', b.getAttribute('data-theme-filter') === state.theme ? 'true' : 'false');
      });
      syncUrl();
    };

    var syncUrl = function () {
      if (!window.history || !window.history.replaceState) return;
      var params = new URLSearchParams();
      if (state.q) params.set('q', state.q);
      if (state.region !== 'all') params.set('region', state.region);
      if (state.theme !== 'all') params.set('theme', state.theme);
      var qs = params.toString();
      try {
        window.history.replaceState(null, '', qs ? '?' + qs : window.location.pathname);
      } catch (e) { /* file:// 등에서는 무시 */ }
    };

    regionButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.region = btn.getAttribute('data-region-filter');
        apply();
      });
    });
    themeButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.theme = btn.getAttribute('data-theme-filter');
        apply();
      });
    });
    if (searchInput) {
      var timer = null;
      searchInput.addEventListener('input', function () {
        clearTimeout(timer);
        timer = setTimeout(function () {
          state.q = searchInput.value.trim().toLowerCase();
          apply();
        }, 120);
      });
    }

    // 주소의 ?q= / ?region= / ?theme= 로 초기 상태 복원
    try {
      var initial = new URLSearchParams(window.location.search);
      if (initial.get('q')) { state.q = initial.get('q').toLowerCase(); if (searchInput) searchInput.value = initial.get('q'); }
      if (initial.get('region')) state.region = initial.get('region');
      if (initial.get('theme')) state.theme = initial.get('theme');
    } catch (e) { /* 무시 */ }
    apply();
  }

  /* =====================================================================
   * 2. 실시간 교통·코스 빠른 추천 위젯
   * ===================================================================== */
  var widget = document.querySelector('[data-quick-widget]');
  if (!widget) return;

  var form = widget.querySelector('[data-quick-form]');
  var regionSel = widget.querySelector('[data-quick-region]');
  var styleSel = widget.querySelector('[data-quick-style]');
  var timeSel = widget.querySelector('[data-quick-time]');
  var resultEl = widget.querySelector('[data-quick-result]');
  var courses = [];

  var TIME_LABEL = { morning: '오전', afternoon: '오후', evening: '저녁', night: '야간' };

  function nowBucket() {
    var h = new Date().getHours();
    if (h < 6) return 'night';
    if (h < 12) return 'morning';
    if (h < 17) return 'afternoon';
    if (h < 21) return 'evening';
    return 'night';
  }

  function pick() {
    var region = regionSel ? regionSel.value : 'all';
    var style = styleSel ? styleSel.value : 'all';
    var time = timeSel ? timeSel.value : 'now';
    var bucket = time === 'now' ? nowBucket() : time;

    var best = null;
    courses.forEach(function (course) {
      if (region !== 'all' && course.region !== region) return;
      var score = 0;
      if (style !== 'all' && (course.styles || []).indexOf(style) !== -1) score += 3;
      if ((course.times || []).indexOf(bucket) !== -1) score += 3;
      score += (course.weight || 0);
      if (!best || score > best.score) best = { course: course, score: score, bucket: bucket };
    });
    return best;
  }

  function render() {
    if (!resultEl) return;
    var found = pick();
    if (!found) {
      resultEl.innerHTML = '<p class="panel__empty">조건에 맞는 코스가 아직 없습니다. 다른 지역이나 스타일을 골라 보세요.</p>';
      return;
    }
    var c = found.course;
    var links = TT ? TT.buildLinks(c.legs[0]) : null;

    var legsHtml = c.legs.map(function (leg, i) {
      var glyph = TT && TT.MODE_GLYPH ? (TT.MODE_GLYPH[leg.mode] || '•') : '•';
      var eta = leg.expectedMin != null ? '약 ' + leg.expectedMin + '분' : '';
      return '<li>' +
        '<span class="mode" aria-hidden="true">' + glyph + '</span>' +
        '<span class="path">' + esc(leg.from.name) + ' → ' + esc(leg.to.name) +
        '<br><small class="muted">' + esc(leg.route || '') + '</small></span>' +
        '<span class="eta" data-leg-eta="' + i + '">' + eta + '</span>' +
        '</li>';
    }).join('');

    var actionsHtml = '';
    if (links) {
      actionsHtml =
        '<a class="btn btn--ghost btn--sm" href="' + links.naver + '" target="_blank" rel="noopener">네이버 지도 경로</a>' +
        '<a class="btn btn--ghost btn--sm" href="' + links.google + '" target="_blank" rel="noopener">구글 지도 대중교통</a>';
    }
    if (c.guide) {
      actionsHtml += '<a class="btn btn--primary btn--sm" href="' + c.guide + '">가이드 전체 보기</a>';
    }

    resultEl.innerHTML =
      '<div class="course-result" data-legs="' + esc(JSON.stringify(c.legs)) + '">' +
        '<div class="course-result__top">' +
          '<span class="chip">' + esc(c.regionLabel) + '</span>' +
          '<span class="chip chip--sun">' + esc(TIME_LABEL[found.bucket] || '') + ' 추천</span>' +
          (c.styles || []).map(function (s) { return '<span class="chip chip--line">' + esc(styleLabel(s)) + '</span>'; }).join('') +
        '</div>' +
        '<h4>' + esc(c.title) + '</h4>' +
        '<p class="course-result__sum">' + esc(c.summary) + '</p>' +
        '<ul class="course-result__legs">' + legsHtml + '</ul>' +
        (c.tip ? '<p class="text-small muted">💡 ' + esc(c.tip) + '</p>' : '') +
        '<div class="course-result__actions">' + actionsHtml + '</div>' +
      '</div>';

    // 구간별 상태를 어댑터로 채운다 (정적 예상치 → 실시간 프로바이더)
    if (adapter) {
      c.legs.forEach(function (leg, i) {
        adapter.resolve(leg).then(function (res) {
          var el = resultEl.querySelector('[data-leg-eta="' + i + '"]');
          if (!el) return;
          el.textContent = res.state === 'live' ? '실시간 ' + res.text : (res.minutes != null ? '약 ' + res.text : '');
          el.title = res.source + (res.demo ? ' (데모)' : '');
        });
      });
    }
    // 위젯 사용 기록(전환 측정용, 선택)
    if (window.dataLayer) {
      window.dataLayer.push({ event: 'quick_recommend', course: c.id, region: c.region, style: styleSel ? styleSel.value : 'all' });
    }
  }

  function styleLabel(key) {
    return { walk: '뚜벅이·대중교통', family: '가족', budget: '가성비', food: '미식', nature: '자연' }[key] || key;
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  if (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      render();
    });
  }
  [regionSel, styleSel, timeSel].forEach(function (sel) {
    if (sel) sel.addEventListener('change', render);
  });

  // 코스 데이터 로드
  fetch('data/quick-courses.json', { cache: 'no-cache' })
    .then(function (res) { if (!res.ok) throw new Error('HTTP ' + res.status); return res.json(); })
    .then(function (data) {
      courses = (data && data.courses) || [];
      if (courses.length) render();
      else if (resultEl) resultEl.innerHTML = '<p class="panel__empty">추천 코스 데이터가 비어 있습니다.</p>';
    })
    .catch(function () {
      if (resultEl) {
        resultEl.innerHTML = '<p class="panel__empty">추천 데이터를 불러오지 못했습니다. 새로고침하거나 가이드 목록에서 골라 보세요.</p>';
      }
    });
})();
