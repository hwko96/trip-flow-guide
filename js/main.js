/*!
 * main.js — 메인 페이지: 가이드 허브 필터 + 실시간 교통·코스 빠른 추천 위젯
 *  - 필터 컨트롤은 본문과 모바일 바텀 시트에 중복 배치되어 같은 상태를 공유합니다.
 *  - 빠른 추천 위젯도 본문과 시트 두 곳에서 동작합니다.
 */
(function () {
  'use strict';

  var TT = window.TripTransit || null;
  var adapter = (window.TripLive && window.TripLive.adapter()) ||
    (TT ? new TT.Adapter(window.TRIP_TRANSIT_CONFIG || {}) : null);

  function qsa(sel, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(sel));
  }

  /* =====================================================================
   * 1. 가이드 허브 — 지역/테마/검색 필터
   * ===================================================================== */
  var hub = document.querySelector('[data-hub]');
  if (hub) {
    var cards = qsa('[data-guide-card]', hub);
    var regionButtons = qsa('[data-region-filter]');
    var themeButtons = qsa('[data-theme-filter]');
    var searchInputs = qsa('[data-hub-search]');
    var countEls = qsa('[data-hub-count]');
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
      countEls.forEach(function (el) { el.textContent = String(shown); });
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
    searchInputs.forEach(function (input) {
      var timer = null;
      input.addEventListener('input', function () {
        clearTimeout(timer);
        timer = setTimeout(function () {
          state.q = input.value.trim().toLowerCase();
          searchInputs.forEach(function (other) {
            if (other !== input) other.value = input.value;
          });
          apply();
        }, 120);
      });
    });

    /* 시트에서 '결과 보기' → 시트를 닫고 목록으로 이동 */
    var applyBtn = document.querySelector('[data-sheet-apply]');
    if (applyBtn) {
      applyBtn.addEventListener('click', function () {
        if (window.TripUI) window.TripUI.closeSheets();
        var target = document.getElementById('guides');
        if (target) {
          window.setTimeout(function () {
            try { target.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
            catch (e) { target.scrollIntoView(); }
          }, 120);
        }
      });
    }

    // 주소의 ?q= / ?region= / ?theme= 로 초기 상태 복원
    try {
      var initial = new URLSearchParams(window.location.search);
      if (initial.get('q')) {
        state.q = initial.get('q').toLowerCase();
        searchInputs.forEach(function (input) { input.value = initial.get('q'); });
      }
      if (initial.get('region')) state.region = initial.get('region');
      if (initial.get('theme')) state.theme = initial.get('theme');
    } catch (e) { /* 무시 */ }
    apply();
  }

  /* =====================================================================
   * 2. 실시간 교통·코스 빠른 추천 위젯 (본문 + 모바일 시트)
   * ===================================================================== */
  var courses = null;
  var coursesLoading = null;

  function loadCourses() {
    if (courses) return Promise.resolve(courses);
    if (coursesLoading) return coursesLoading;
    coursesLoading = fetch('data/quick-courses.json', { cache: 'no-cache' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (data) {
        courses = (data && data.courses) || [];
        return courses;
      });
    return coursesLoading;
  }

  var TIME_LABEL = { morning: '오전', afternoon: '오후', evening: '저녁', night: '야간' };

  /* 이동 수단 선 아이콘 — 이모지 대신 에디토리얼 톤의 1.5px 선 도형 */
  var MODE_ICON = {
    bus: '<rect x="4" y="3.5" width="16" height="13.5" rx="2.5"/><path d="M4 9.5h16"/><path d="M7.5 17v2.5M16.5 17v2.5"/><path d="M7.8 13.2h.01M16.2 13.2h.01"/>',
    subway: '<circle cx="12" cy="12" r="8.5"/><path d="M7.6 14.6V9.6l4.4 3.5 4.4-3.5v5"/>',
    train: '<rect x="5.5" y="3" width="13" height="14" rx="3"/><path d="M5.5 10.5h13"/><path d="M9 17l-2 4M15 17l2 4"/><path d="M9.4 13.9h.01M14.6 13.9h.01"/>',
    ferry: '<path d="M3.5 14.5h17l-2.2 4.5H5.7L3.5 14.5Z"/><path d="M8 14.5V6.5h4.6l2.9 8"/><path d="M12 6.5V3.5"/>',
    walk: '<circle cx="13.2" cy="4.6" r="1.6"/><path d="M11.4 8.2 8.6 13l3.4 1.8 1.2 5.2"/><path d="M11.4 8.2l4 2.1 1.2 3.4"/><path d="M10.5 20l-3 1"/>',
    flight: '<path d="M10.4 3.6 12 9.4l8.4 3.1-1 1.7-7.2-1.6-2.5 5.6-1.6-1.1.9-5.6-4.6-2.1 1-1.7 5.2 1.1"/>',
    car: '<path d="M4 16.5v-3l2-4.5h12l2 4.5v3"/><path d="M4 16.5h16"/><circle cx="7.5" cy="17.8" r="1.5"/><circle cx="16.5" cy="17.8" r="1.5"/>',
    bike: '<circle cx="6" cy="17" r="3.2"/><circle cx="18" cy="17" r="3.2"/><path d="M9 17l3-8h3M6 17l3-6h6l3 6"/>',
    tram: '<rect x="5.5" y="5" width="13" height="11" rx="2.5"/><path d="M5.5 11h13"/><path d="M12 5V2.5M9 16v3M15 16v3"/>',
    mixed: '<path d="M4 8h13l-3.2-3.2M20 16H7l3.2 3.2"/>'
  };

  function modeIcon(mode) {
    var paths = MODE_ICON[mode] || MODE_ICON.mixed;
    return '<svg class="mi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths + '</svg>';
  }

  function nowBucket() {
    var h = new Date().getHours();
    if (h < 6) return 'night';
    if (h < 12) return 'morning';
    if (h < 17) return 'afternoon';
    if (h < 21) return 'evening';
    return 'night';
  }

  function styleLabel(key) {
    return { walk: '뚜벅이·대중교통', family: '가족', budget: '가성비', food: '미식', nature: '자연' }[key] || key;
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function initWidget(widget) {
    var form = widget.querySelector('[data-quick-form]');
    var regionSel = widget.querySelector('[data-quick-region]');
    var styleSel = widget.querySelector('[data-quick-style]');
    var timeSel = widget.querySelector('[data-quick-time]');
    var resultEl = widget.querySelector('[data-quick-result]');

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
        var eta = leg.expectedMin != null ? '약 ' + leg.expectedMin + '분' : '';
        return '<li>' +
          '<span class="mode" aria-hidden="true">' + modeIcon(leg.mode) + '</span>' +
          '<span class="path">' + esc(leg.from.name) + ' → ' + esc(leg.to.name) +
          '<br><small class="muted">' + esc(leg.route || '') + '</small></span>' +
          '<span class="eta" data-leg-eta="' + i + '">' + eta + '</span>' +
          '</li>';
      }).join('');

      var actionsHtml = '';
      if (links) {
        actionsHtml =
          '<a class="btn btn--line btn--sm" href="' + links.naver + '" target="_blank" rel="noopener">네이버 지도 경로</a>' +
          '<a class="btn btn--line btn--sm" href="' + links.google + '" target="_blank" rel="noopener">구글 지도 대중교통</a>';
      }
      if (c.guide) {
        actionsHtml += '<a class="btn btn--solid btn--sm" href="' + c.guide + '">가이드 전체 보기</a>';
      }

      resultEl.innerHTML =
        '<div class="course-result">' +
          '<div class="course-result__top">' +
            '<span class="tag">' + esc(c.regionLabel) + '</span>' +
            '<span class="tag tag--accent">' + esc(TIME_LABEL[found.bucket] || '') + ' 추천</span>' +
            (c.styles || []).map(function (s) { return '<span class="tag">' + esc(styleLabel(s)) + '</span>'; }).join('') +
          '</div>' +
          '<h4>' + esc(c.title) + '</h4>' +
          '<p class="course-result__sum">' + esc(c.summary) + '</p>' +
          '<ul class="course-result__legs">' + legsHtml + '</ul>' +
          (c.tip ? '<p class="course-result__tip">' + esc(c.tip) + '</p>' : '') +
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
      if (window.dataLayer) {
        window.dataLayer.push({ event: 'quick_recommend', course: c.id, region: c.region, style: styleSel ? styleSel.value : 'all' });
      }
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

    loadCourses().then(function (list) {
      if (list.length) {
        render();
      } else if (resultEl) {
        resultEl.innerHTML = '<p class="panel__empty">추천 코스 데이터가 비어 있습니다.</p>';
      }
    }).catch(function () {
      if (resultEl) {
        resultEl.innerHTML = '<p class="panel__empty">추천 데이터를 불러오지 못했습니다. 새로고침하거나 가이드 목록에서 골라 보세요.</p>';
      }
    });
  }

  qsa('[data-quick-widget]').forEach(initWidget);
})();
