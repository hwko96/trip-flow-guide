/*!
 * guide.js — 가이드 상세 페이지
 *  - 이동 구간별 실시간 교통 상태 마운트 (transit-adapter)
 *  - 모바일: 일차·보기 전환 세그먼트, 구간 바텀 시트, 가로 스냅 카드
 *  - 스타일/시간대별 추천 스팟 필터, 목차 하이라이트, 공유/인쇄
 */
(function () {
  'use strict';

  var TT = window.TripTransit || null;
  var adapter = (window.TripLive && window.TripLive.adapter()) ||
    (TT ? new TT.Adapter(window.TRIP_TRANSIT_CONFIG || {}) : null);
  var isMobile = function () { return window.matchMedia('(max-width: 767px)').matches; };

  function qsa(sel, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(sel));
  }
  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* =====================================================================
   * 1. 실시간 교통 상태 (초기 조회는 ui.js 가 페이지 전체를 맡습니다)
   * ===================================================================== */
  if (adapter) {
    var refreshAll = document.querySelector('[data-refresh-all]');
    if (refreshAll) {
      refreshAll.addEventListener('click', function () {
        refreshAll.disabled = true;
        adapter.mountAll(document, { force: true }).then(function () {
          refreshAll.disabled = false;
          if (window.TripLive) window.TripLive.refreshLabels();
          var done = document.querySelector('[data-refresh-note]');
          if (done) {
            done.textContent = '모든 구간을 다시 조회했습니다 · ' +
              new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
          }
        });
      });
    }
  }

  /* =====================================================================
   * 2. 모바일 — 일차 / 보기 전환
   * ===================================================================== */
  var bar = document.querySelector('[data-daytabs]');
  var article = document.querySelector('[data-article]');

  if (bar && article) {
    var daySeg = bar.querySelector('[data-day-seg]');
    var viewSeg = bar.querySelector('[data-view-seg]');
    var dayBtns = qsa('[data-day-tab]', bar);
    var viewBtns = qsa('[data-view-tab]', bar);
    var days = qsa('.day[data-day-index]', article);
    var viewState = { day: 'all', view: 'timeline' };

    var placeInd = function (seg, btn) {
      if (!seg || !btn) return;
      var ind = seg.querySelector('.seg__ind');
      if (!ind) return;
      var segRect = seg.getBoundingClientRect();
      var btnRect = btn.getBoundingClientRect();
      var border = parseFloat(window.getComputedStyle(seg).borderLeftWidth) || 0;
      ind.style.width = btnRect.width + 'px';
      ind.style.transform = 'translateX(' + (btnRect.left - segRect.left - border) + 'px)';
    };

    var findBtn = function (list, key) {
      for (var i = 0; i < list.length; i++) {
        if (list[i].getAttribute('data-day-tab') === key ||
            list[i].getAttribute('data-view-tab') === key) return list[i];
      }
      return null;
    };

    var applyView = function () {
      dayBtns.forEach(function (b) {
        b.setAttribute('aria-pressed', b.getAttribute('data-day-tab') === viewState.day ? 'true' : 'false');
      });
      viewBtns.forEach(function (b) {
        b.setAttribute('aria-pressed', b.getAttribute('data-view-tab') === viewState.view ? 'true' : 'false');
      });
      article.setAttribute('data-view', viewState.view);
      var layout = article.parentElement;
      if (layout && layout.classList.contains('article-layout')) {
        layout.setAttribute('data-view', viewState.view);
      }
      bar.setAttribute('data-mode', viewState.view);
      days.forEach(function (day) {
        var active = viewState.day === 'all' || day.getAttribute('data-day-index') === viewState.day;
        day.setAttribute('data-day-active', active ? 'true' : 'false');
      });
      placeInd(daySeg, findBtn(dayBtns, viewState.day));
      placeInd(viewSeg, findBtn(viewBtns, viewState.view));
    };

    var scrollToTarget = function (target) {
      if (!target) return;
      var headerH = parseFloat(window.getComputedStyle(document.documentElement).getPropertyValue('--header-h')) || 52;
      /* 상단에 붙어 있는 일차·보기 서브헤더 높이까지 비켜 줍니다 */
      var barH = bar.getBoundingClientRect().height || 0;
      var offset = headerH + barH + 10;
      var top = target.getBoundingClientRect().top + window.scrollY - offset;
      if (Math.abs(window.scrollY - top) < 12) return;
      try { window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' }); }
      catch (e) { window.scrollTo(0, Math.max(0, top)); }
    };

    var viewTarget = function () {
      if (viewState.view === 'transit') return document.getElementById('transit');
      if (viewState.view === 'spots') return document.getElementById('recommend');
      if (viewState.day !== 'all') {
        return article.querySelector('.day[data-day-active="true"]') ||
          article.querySelector('.article-cover');
      }
      return article.querySelector('.article-cover') || bar;
    };

    dayBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        viewState.day = btn.getAttribute('data-day-tab');
        if (viewState.view !== 'timeline') viewState.view = 'timeline';
        applyView();
        scrollToTarget(viewTarget());
      });
    });
    viewBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        viewState.view = btn.getAttribute('data-view-tab');
        applyView();
        scrollToTarget(viewTarget());
      });
    });

    /* ---------- 여행북 페이지 넘김 ----------
       일차 카드 끝의 ‘이전 날 · 다음 날’ 버튼과 좌우 스와이프로
       책장을 넘기듯 다음 일차로 이동합니다. */
    var dayCount = dayBtns.length - 1; /* ‘전체’ 제외 */
    var playDay = function (n) {
      if (!n || n < 1 || n > dayCount) return;
      var btn = findBtn(dayBtns, String(n));
      if (!btn) return;
      viewState.day = String(n);
      if (viewState.view !== 'timeline') viewState.view = 'timeline';
      applyView();
      scrollToTarget(viewTarget());
    };
    qsa('[data-day-pager]', article).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var host = btn.closest('.day');
        var cur = host ? Number(host.getAttribute('data-day-index')) : 1;
        playDay(cur + (btn.getAttribute('data-day-pager') === 'next' ? 1 : -1));
      });
    });

    var swipe = { x: 0, y: 0, on: false };
    var swipeBlock = '.routemap, .chips-scroll, .nearby__list, .nearby__slots, .seg, .spot-grid, .alt-list, .ticker, .sheet-layer, input, textarea, select';
    article.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) { swipe.on = false; return; }
      var t = e.target;
      if (t.closest && t.closest(swipeBlock)) { swipe.on = false; return; }
      swipe.x = e.touches[0].clientX;
      swipe.y = e.touches[0].clientY;
      swipe.on = true;
    }, { passive: true });
    article.addEventListener('touchend', function (e) {
      if (!swipe.on) return;
      swipe.on = false;
      var t = e.changedTouches[0];
      if (!t) return;
      var dx = t.clientX - swipe.x;
      var dy = t.clientY - swipe.y;
      if (Math.abs(dx) < 64 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
      var cur = viewState.day === 'all' ? (dx < 0 ? 0 : 1) : Number(viewState.day);
      playDay(cur + (dx < 0 ? 1 : -1));
    }, { passive: true });

    window.addEventListener('resize', function () {
      placeInd(daySeg, findBtn(dayBtns, viewState.day));
      placeInd(viewSeg, findBtn(viewBtns, viewState.view));
    });

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () {
        placeInd(daySeg, findBtn(dayBtns, viewState.day));
        placeInd(viewSeg, findBtn(viewBtns, viewState.view));
      });
    }

    applyView();
  }

  /* =====================================================================
   * 3. 모바일 — 이동 구간을 탭하면 엄지 시트
   * ===================================================================== */
  var legLayer = document.querySelector('[data-sheet-layer="leg"]');
  if (legLayer) {
    var sheetBody = legLayer.querySelector('[data-leg-sheet-body]');
    var sheetTitle = legLayer.querySelector('[data-leg-sheet-title]');
    var sheetKicker = legLayer.querySelector('[data-leg-sheet-kicker]');
    var currentEl = null;

    var statusHtml = function (state, text) {
      return '<span class="leg__status" data-sheet-status data-state="' + esc(state) + '">' +
        '<span class="dot" aria-hidden="true"></span><span data-sheet-status-text>' + esc(text) + '</span></span>';
    };

    var buildSheet = function (el) {
      var leg;
      try { leg = JSON.parse(el.getAttribute('data-leg')); } catch (e) { return; }
      if (!leg || !leg.from || !leg.to) return;

      var links = TT ? TT.buildLinks(leg) : null;
      var when = el.getAttribute('data-leg-when') || '';
      var tip = el.getAttribute('data-leg-tip') || '';
      var modeLabel = (TT && TT.MODE_LABEL && TT.MODE_LABEL[leg.mode]) || '이동';
      var badges = qsa('.lbadge', el).map(function (b) {
        return '<span class="lbadge">' + esc(b.textContent) + '</span>';
      }).join('');

      var stateNode = el.querySelector('[data-leg-status]');
      var stateText = el.querySelector('[data-leg-status-text]');
      var sourceNode = el.querySelector('[data-leg-source]');

      if (sheetKicker) sheetKicker.textContent = modeLabel + (leg.route ? ' · ' + leg.route : '');
      if (sheetTitle) {
        sheetTitle.textContent = leg.from.name + ' → ' + leg.to.name;
      }

      var rows = [];
      if (when) rows.push(['출발', when]);
      if (leg.expectedMin != null) rows.push(['예상 소요', '약 ' + leg.expectedMin + '분']);
      if (leg.fare) rows.push(['요금', leg.fare]);
      if (leg.route) rows.push(['노선', leg.route]);

      var rowsHtml = rows.map(function (row) {
        return '<div class="legsheet__row"><dt>' + esc(row[0]) + '</dt><dd>' + esc(row[1]) + '</dd></div>';
      }).join('');

      var actions = '';
      if (links) {
        actions =
          '<div class="sheet__acts">' +
            '<a class="thumb-act thumb-act--solid" href="' + links.naver + '" target="_blank" rel="noopener">네이버 지도<small>대중교통 경로</small></a>' +
            '<a class="thumb-act" href="' + links.kakao + '" target="_blank" rel="noopener">카카오맵<small>길찾기</small></a>' +
            '<a class="thumb-act" href="' + links.google + '" target="_blank" rel="noopener">구글 지도<small>대중교통</small></a>' +
            '<button class="thumb-act thumb-act--refresh" type="button" data-sheet-refresh>실시간 새로고침<small>이 구간만 다시 조회</small></button>' +
          '</div>';
      }

      var liveLink = leg.liveUrl
        ? '<a class="legsheet__link" href="' + esc(leg.liveUrl) + '" target="_blank" rel="noopener">' +
          esc(leg.liveLabel || '운영사 실시간 안내') + '<span>열기 ›</span></a>'
        : '';

      sheetBody.innerHTML =
        '<div class="legsheet__head">' + badges + '</div>' +
        '<div class="legsheet__status">현재 상태' +
          statusHtml(stateNode ? stateNode.getAttribute('data-state') : 'estimated',
            stateText ? stateText.textContent : '예상치') +
        '</div>' +
        '<dl class="legsheet__meta">' + rowsHtml + '</dl>' +
        actions +
        liveLink +
        (tip ? '<p class="legsheet__tip"><b>이동 팁</b>' + esc(tip) + '</p>' : '') +
        '<p class="legsheet__source">' + esc(sourceNode ? sourceNode.textContent : '정적 예상치 기준') + '</p>';

      sheetBody.scrollTop = 0;
      currentEl = el;

      var refreshBtn = sheetBody.querySelector('[data-sheet-refresh]');
      if (refreshBtn && adapter) {
        refreshBtn.addEventListener('click', function () {
          refreshBtn.disabled = true;
          adapter.resolve(leg, { force: true }).then(function (res) {
            refreshBtn.disabled = false;
            var status = sheetBody.querySelector('[data-sheet-status]');
            var text = sheetBody.querySelector('[data-sheet-status-text]');
            if (status) status.setAttribute('data-state', res.state);
            if (text) {
              text.textContent = res.state === 'live'
                ? '실시간 ' + res.text
                : (res.minutes != null ? '예상 ' + res.text : res.text);
            }
            if (stateNode) stateNode.setAttribute('data-state', res.state);
            if (stateText) {
              stateText.textContent = res.state === 'live'
                ? '실시간 ' + res.text
                : (res.minutes != null ? '예상 ' + res.text : res.text);
            }
            if (sourceNode) {
              var bits = ['출처: ' + res.source];
              if (res.detail) bits.push(res.detail);
              if (res.demo) bits.push('데모 데이터');
              sourceNode.textContent = bits.join(' · ');
            }
            if (window.TripLive) window.TripLive.refreshLabels();
          });
        });
      }
    };

    /* 탭 · 키보드로 열기 */
    document.addEventListener('click', function (e) {
      if (!isMobile()) return;
      var el = e.target.closest ? e.target.closest('[data-leg]') : null;
      if (!el || !sheetBody) return;
      if (el.closest('[data-sheet-layer]')) return;
      if (e.target.closest('a, button')) return;
      e.preventDefault();
      buildSheet(el);
      if (window.TripUI) window.TripUI.openSheet('leg', el);
    });

    qsa('.leg[data-leg], .tt[data-leg]').forEach(function (el) {
      el.setAttribute('tabindex', '0');
      if (el.classList.contains('leg')) el.setAttribute('role', 'button');
      el.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        if (!isMobile()) return;
        e.preventDefault();
        buildSheet(el);
        if (window.TripUI) window.TripUI.openSheet('leg', el);
      });
    });
  }

  /* =====================================================================
   * 4. 스타일·시간대 추천 필터
   * ===================================================================== */
  var spotPanel = document.querySelector('[data-spots]');
  if (spotPanel) {
    var spotCards = qsa('[data-spot]', spotPanel);
    var styleBtns = qsa('[data-spot-style]', spotPanel);
    var timeBtns = qsa('[data-spot-time]', spotPanel);
    var emptyEl = spotPanel.querySelector('[data-spot-empty]');
    var countEl = spotPanel.querySelector('[data-spot-count]');
    var spotRail = spotPanel.querySelector('.spot-grid');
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
      if (spotRail && spotRail.scrollLeft > 0) spotRail.scrollLeft = 0;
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
   * 5. 목차 스크롤 하이라이트
   * ===================================================================== */
  var tocLinks = qsa('.toc a[href^="#"]');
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
   * 6. 공유 / 인쇄 / 읽기 진행 바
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
   * 7. 경로 지도 · 라이브 컴패니언 (live.js)
   * ===================================================================== */
  if (window.TripLive && window.TripLive.mountGuide) {
    window.TripLive.mountGuide();
  }

  var bar2 = document.querySelector('[data-reading-bar]');
  if (bar2) {
    var update = function () {
      var h = document.documentElement;
      var max = h.scrollHeight - h.clientHeight;
      var ratio = max > 0 ? Math.min(1, Math.max(0, h.scrollTop / max)) : 0;
      bar2.style.transform = 'scaleX(' + ratio + ')';
    };
    document.addEventListener('scroll', update, { passive: true });
    update();
  }
})();
