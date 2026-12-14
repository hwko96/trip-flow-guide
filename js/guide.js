/*!
 * guide.js — 가이드 상세 페이지
 *  - 이동 구간별 실시간 교통 상태 마운트 (transit-adapter)
 *  - 스타일/시간대별 추천 스팟 필터
 *  - 목차 스크롤 하이라이트, 현재 위치 표시, 공유/인쇄
 */
(function () {
  'use strict';

  var TT = window.TripTransit || null;
  var adapter = TT ? new TT.Adapter(window.TRIP_TRANSIT_CONFIG || {}) : null;

  /* =====================================================================
   * 1. 실시간 교통 상태
   * ===================================================================== */
  if (adapter) {
    adapter.mountAll(document);

    var refreshAll = document.querySelector('[data-refresh-all]');
    if (refreshAll) {
      refreshAll.addEventListener('click', function () {
        refreshAll.disabled = true;
        adapter.mountAll(document, { force: true }).then(function () {
          refreshAll.disabled = false;
          var done = document.querySelector('[data-refresh-note]');
          if (done) {
            done.textContent = '모든 구간을 다시 조회했습니다 · ' + new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
          }
        });
      });
    }
  }

  /* =====================================================================
   * 2. 스타일·시간대 추천 필터
   * ===================================================================== */
  var spotPanel = document.querySelector('[data-spots]');
  if (spotPanel) {
    var spotCards = Array.prototype.slice.call(spotPanel.querySelectorAll('[data-spot]'));
    var styleBtns = Array.prototype.slice.call(spotPanel.querySelectorAll('[data-spot-style]'));
    var timeBtns = Array.prototype.slice.call(spotPanel.querySelectorAll('[data-spot-time]'));
    var emptyEl = spotPanel.querySelector('[data-spot-empty]');
    var countEl = spotPanel.querySelector('[data-spot-count]');
    var filterState = { style: 'all', time: 'all' };

    var applySpots = function () {
      var shown = 0;
      spotCards.forEach(function (card) {
        var styles = (card.getAttribute('data-styles') || '').split('|');
        var times = (card.getAttribute('data-times') || '').split('|');
        var okStyle = filterState.style === 'all' || styles.indexOf(filterState.style) !== -1;
        var okTime = filterState.time === 'all' || times.indexOf(filterState.time) !== -1;
        card.hidden = !(okStyle && okTime);
        if (!card.hidden) shown++;
      });
      styleBtns.forEach(function (b) {
        b.setAttribute('aria-pressed', b.getAttribute('data-spot-style') === filterState.style ? 'true' : 'false');
      });
      timeBtns.forEach(function (b) {
        b.setAttribute('aria-pressed', b.getAttribute('data-spot-time') === filterState.time ? 'true' : 'false');
      });
      if (emptyEl) emptyEl.hidden = shown !== 0;
      if (countEl) countEl.textContent = String(shown);
    };

    styleBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        filterState.style = btn.getAttribute('data-spot-style');
        applySpots();
      });
    });
    timeBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        filterState.time = btn.getAttribute('data-spot-time');
        applySpots();
      });
    });

    // 기본값: 사용자의 현재 시간대를 미리 선택
    var hour = new Date().getHours();
    filterState.time = hour < 12 ? 'morning' : (hour < 17 ? 'afternoon' : 'evening');
    applySpots();
  }

  /* =====================================================================
   * 3. 목차 스크롤 하이라이트
   * ===================================================================== */
  var tocLinks = Array.prototype.slice.call(document.querySelectorAll('.toc a[href^="#"]'));
  if (tocLinks.length && 'IntersectionObserver' in window) {
    var targets = tocLinks.map(function (a) {
      return document.getElementById(a.getAttribute('href').slice(1));
    }).filter(Boolean);

    var map = new Map();
    tocLinks.forEach(function (a, i) { if (targets[i]) map.set(targets[i], a); });

    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        tocLinks.forEach(function (a) { a.classList.remove('is-active'); });
        var link = map.get(entry.target);
        if (link) link.classList.add('is-active');
      });
    }, { rootMargin: '-15% 0px -70% 0px', threshold: 0 });

    targets.forEach(function (t) { observer.observe(t); });
  }

  /* =====================================================================
   * 4. 공유 / 인쇄
   * ===================================================================== */
  var shareBtn = document.querySelector('[data-share]');
  if (shareBtn) {
    shareBtn.addEventListener('click', function () {
      var data = { title: document.title, url: window.location.href };
      var done = function (msg) {
        shareBtn.textContent = msg;
        setTimeout(function () { shareBtn.textContent = '이 가이드 공유'; }, 1800);
      };
      if (navigator.share) {
        navigator.share(data).catch(function () { });
      } else if (navigator.clipboard) {
        navigator.clipboard.writeText(data.url).then(function () { done('링크 복사됨'); },
          function () { done('복사 실패'); });
      } else {
        window.prompt('아래 주소를 복사하세요', data.url);
      }
    });
  }

  var printBtn = document.querySelector('[data-print]');
  if (printBtn) {
    printBtn.addEventListener('click', function () { window.print(); });
  }

  /* =====================================================================
   * 5. 진행률 표시 (읽기 진행 바)
   * ===================================================================== */
  var bar = document.querySelector('[data-reading-bar]');
  if (bar) {
    var update = function () {
      var h = document.documentElement;
      var max = h.scrollHeight - h.clientHeight;
      var ratio = max > 0 ? Math.min(1, Math.max(0, h.scrollTop / max)) : 0;
      bar.style.transform = 'scaleX(' + ratio + ')';
    };
    document.addEventListener('scroll', update, { passive: true });
    update();
  }
})();
