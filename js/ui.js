/*!
 * ui.js — 모든 페이지 공통 UI
 *  - 모바일 메뉴, 연도 표시
 *  - 바텀 시트 (필터 · 코스 추천 · 이동 구간) 및 스크림/드래그 닫기
 *  - 하단 엄지 독 자동 숨김
 *  - 실시간 교통 어댑터 공유 + 상태 요약 (data-live-refresh)
 */
(function () {
  'use strict';

  var html = document.documentElement;
  html.classList.add('js');
  var isMobile = function () { return window.matchMedia('(max-width: 767px)').matches; };

  /* =====================================================================
   * 1. 모바일 내비게이션
   * ===================================================================== */
  var toggle = document.querySelector('[data-nav-toggle]');
  var nav = document.querySelector('[data-nav]');
  if (toggle && nav) {
    var setOpen = function (open) {
      nav.setAttribute('data-open', open ? 'true' : 'false');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    };
    toggle.addEventListener('click', function () {
      setOpen(nav.getAttribute('data-open') !== 'true');
    });
    nav.addEventListener('click', function (e) {
      if (e.target.closest('a')) setOpen(false);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') setOpen(false);
    });
    document.addEventListener('click', function (e) {
      if (!nav.contains(e.target) && !toggle.contains(e.target)) setOpen(false);
    });
  }

  /* =====================================================================
   * 2. 실시간 교통 어댑터 공유
   *    (transit-adapter.js 는 ui.js 뒤에 실행되므로 처음 쓸 때 만듭니다)
   * ===================================================================== */
  var sharedAdapter = null;

  function liveAdapter() {
    if (sharedAdapter) return sharedAdapter;
    if (!window.TripTransit) return null;
    sharedAdapter = new window.TripTransit.Adapter(window.TRIP_TRANSIT_CONFIG || {});
    return sharedAdapter;
  }

  function legStates(root) {
    var nodes = (root || document).querySelectorAll('[data-leg-status]');
    var seen = {};
    var live = 0, total = 0;
    Array.prototype.forEach.call(nodes, function (node) {
      var host = node.closest ? node.closest('[data-leg]') : null;
      var key = host ? host.getAttribute('data-leg') : null;
      if (key) {
        if (seen[key]) return;
        seen[key] = 1;
      }
      total++;
      if (node.getAttribute('data-state') === 'live') live++;
    });
    return { live: live, total: total };
  }

  function refreshLabels(root) {
    var s = legStates(root);
    var text = s.live ? '실시간 ' + s.live + '/' + s.total : (s.total ? '예상 ' + s.total : '실시간 조회');
    Array.prototype.forEach.call(document.querySelectorAll('[data-live-refresh]'), function (btn) {
      var label = btn.querySelector('[data-live-count]');
      if (label) label.textContent = text;
    });
    return s;
  }

  function refreshAll(root) {
    var adapter = liveAdapter();
    if (!adapter) return Promise.resolve(null);
    return adapter.mountAll(root || document, { force: true }).then(function () {
      return refreshLabels(root);
    });
  }

  document.addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('[data-live-refresh]') : null;
    if (!btn || btn.disabled) return;
    e.preventDefault();
    btn.disabled = true;
    var label = btn.querySelector('[data-live-count]');
    var before = label ? label.textContent : '';
    if (label) label.textContent = '조회 중';
    refreshAll(document).then(function () {
      btn.disabled = false;
      if (label && !label.textContent.match(/실시간|예상/)) label.textContent = before;
    }, function () {
      btn.disabled = false;
      if (label) label.textContent = before;
    });
  });

  /* =====================================================================
   * 3. 바텀 시트
   * ===================================================================== */
  var layers = Array.prototype.slice.call(document.querySelectorAll('[data-sheet-layer]'));
  var openLayer = null;
  var lastFocus = null;

  function layerByName(name) {
    for (var i = 0; i < layers.length; i++) {
      if (layers[i].getAttribute('data-sheet-layer') === name) return layers[i];
    }
    return null;
  }

  function sheetOf(layer) { return layer ? layer.querySelector('.sheet') : null; }

  function openSheet(name, opener) {
    var layer = typeof name === 'string' ? layerByName(name) : name;
    if (!layer) return;
    closeSheets();
    lastFocus = opener || document.activeElement;
    layer.setAttribute('data-open', 'true');
    openLayer = layer;
    document.body.classList.add('sheet-lock');
    html.setAttribute('data-sheet', 'open');
    var sheet = sheetOf(layer);
    if (sheet) {
      try { sheet.focus({ preventScroll: true }); } catch (e) { sheet.focus(); }
    }
  }

  function closeSheets() {
    layers.forEach(function (layer) {
      layer.removeAttribute('data-open');
      layer.removeAttribute('data-dragging');
      var sheet = sheetOf(layer);
      if (sheet) sheet.style.transform = '';
    });
    if (openLayer) {
      openLayer = null;
      document.body.classList.remove('sheet-lock');
      html.removeAttribute('data-sheet');
      if (lastFocus && typeof lastFocus.focus === 'function') {
        try { lastFocus.focus({ preventScroll: true }); } catch (e) { /* 무시 */ }
      }
      lastFocus = null;
    }
  }

  if (layers.length) {
    document.addEventListener('click', function (e) {
      var opener = e.target.closest ? e.target.closest('[data-sheet-open]') : null;
      if (opener) {
        e.preventDefault();
        openSheet(opener.getAttribute('data-sheet-open'), opener);
        return;
      }
      if (!openLayer) return;
      if (e.target.closest('[data-sheet-close]')) {
        closeSheets();
      }
    });

    document.addEventListener('keydown', function (e) {
      if (!openLayer) return;
      if (e.key === 'Escape') {
        closeSheets();
        return;
      }
      if (e.key !== 'Tab') return;
      var sheet = sheetOf(openLayer);
      if (!sheet) return;
      var items = Array.prototype.filter.call(
        sheet.querySelectorAll('a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])'),
        function (el) { return el.offsetParent !== null; }
      );
      if (!items.length) return;
      var first = items[0];
      var last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    });

    /* 드래그해서 닫기 (손잡이·헤더) */
    var drag = null;
    layers.forEach(function (layer) {
      var grab = layer.querySelector('[data-sheet-grab]');
      var sheet = sheetOf(layer);
      if (!grab || !sheet) return;

      grab.addEventListener('pointerdown', function (e) {
        if (layer.getAttribute('data-open') !== 'true') return;
        drag = { y: e.clientY, dy: 0, layer: layer, sheet: sheet };
        layer.setAttribute('data-dragging', 'true');
        if (grab.setPointerCapture) {
          try { grab.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ }
        }
      });

      grab.addEventListener('pointermove', function (e) {
        if (!drag) return;
        drag.dy = Math.max(0, e.clientY - drag.y);
        drag.sheet.style.transform = 'translateY(' + drag.dy + 'px)';
      });

      function endDrag() {
        if (!drag) return;
        var dy = drag.dy;
        var layer2 = drag.layer;
        var sheet2 = drag.sheet;
        drag = null;
        layer2.removeAttribute('data-dragging');
        sheet2.style.transform = '';
        if (dy > 96) closeSheets();
      }
      grab.addEventListener('pointerup', endDrag);
      grab.addEventListener('pointercancel', endDrag);
      grab.addEventListener('pointerleave', function () { if (drag) endDrag(); });
    });
  }

  /* =====================================================================
   * 4. 하단 엄지 독 — 아래로 내리면 숨기고, 올리면 다시 보이기
   * ===================================================================== */
  var dockLastY = window.scrollY || 0;
  var dockTicking = false;
  window.addEventListener('scroll', function () {
    if (dockTicking) return;
    dockTicking = true;
    window.requestAnimationFrame(function () {
      var y = window.scrollY || 0;
      if (!isMobile()) {
        html.removeAttribute('data-dock');
      } else if (y > dockLastY + 14 && y > 240) {
        html.setAttribute('data-dock', 'hide');
      } else if (y < dockLastY - 8) {
        html.removeAttribute('data-dock');
      }
      dockLastY = y;
      dockTicking = false;
    });
  }, { passive: true });

  /* =====================================================================
   * 5. 푸터 연도 · 초기 구간 조회 · 공용 API
   * ===================================================================== */
  function bootLive() {
    var adapter = liveAdapter();
    if (!adapter) return;
    adapter.mountAll(document).then(function () {
      refreshLabels(document);
    });
  }

  if (document.readyState === 'complete') {
    bootLive();
  } else {
    document.addEventListener('DOMContentLoaded', bootLive);
  }

  var year = new Date().getFullYear();
  Array.prototype.forEach.call(document.querySelectorAll('[data-year]'), function (el) {
    el.textContent = String(year);
  });

  /* 날짜 띠 — 빌드 시점 날짜가 아니라 오늘 날짜를 씁니다 (정적 사이트라도 매일 맞게) */
  (function () {
    var WEEK = ['일', '월', '화', '수', '목', '금', '토'];
    var now = new Date();
    var text = now.getFullYear() + '년 ' + (now.getMonth() + 1) + '월 ' + now.getDate() + '일 '
      + WEEK[now.getDay()] + '요일';
    Array.prototype.forEach.call(document.querySelectorAll('[data-dateline]'), function (el) {
      el.textContent = text;
    });
  })();

  window.TripUI = {
    openSheet: openSheet,
    closeSheets: closeSheets,
    refreshLabels: refreshLabels,
    legStates: legStates
  };
  window.TripLive = {
    adapter: liveAdapter,
    refreshAll: refreshAll,
    refreshLabels: refreshLabels
  };
})();
