/*!
 * book.js — 여행북 미리보기 · 인쇄용 보기
 *  · 현장 기록(체크인·메모)과 사진·영상을 한 권의 책처럼 엮어 화면에 보여 주고,
 *    그대로 인쇄하거나 PDF로 저장할 수 있게 합니다.
 *  · 페이지 나눔: 표지 → CHAPTER(일차)마다 한 장 → 맺음말
 *  · 인쇄용 스타일은 style.css 의 @media print 규칙과 함께 동작합니다.
 */
(function () {
  'use strict';

  var root = null;
  var lastFocus = null;

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function hhmm(ts) {
    if (!ts) return '';
    var d = new Date(ts);
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function qsa(sel, rootEl) { return Array.prototype.slice.call((rootEl || document).querySelectorAll(sel)); }

  function currentPlan() {
    return (window.TripLive && window.TripLive.controller && window.TripLive.controller.plan) || null;
  }

  /* ---------- 사진 · 영상 한 칸 ---------- */
  function mediaTile(item, opts) {
    var url = item.url || '';
    var isVideo = /^video\//.test(item.type || '');
    if (!url) {
      return '<figure class="bookmedia bookmedia--empty">'
        + '<span aria-hidden="true">' + (isVideo ? '▷' : '□') + '</span>'
        + '<figcaption>' + esc(item.name || (isVideo ? '영상' : '사진')) + '</figcaption></figure>';
    }
    if (isVideo) {
      return '<figure class="bookmedia"><video src="' + esc(url) + '" muted playsinline preload="metadata"></video>'
        + '<figcaption>' + esc(item.name || '영상') + '</figcaption></figure>';
    }
    return '<figure class="bookmedia"><img src="' + esc(url) + '" alt="' + esc(item.name || '여행 사진') + '"'
      + (opts && opts.lazy ? ' loading="lazy"' : '') + '>'
      + '<figcaption>' + esc(item.name || '사진') + '</figcaption></figure>';
  }

  /* ---------- 본문 ---------- */
  function markup(plan) {
    var days = plan.days || [];
    var total = days.length;
    var steps = 0;
    var photos = 0;
    days.forEach(function (day) {
      (day.steps || []).forEach(function (step) {
        steps++;
        photos += (step.media || []).length;
      });
    });

    var cover = '<section class="bookpage bookcover">'
      + '<p class="bookcover__kicker">TRIPFLOW TRAVEL BOOK</p>'
      + '<h1 class="bookcover__title">' + esc(plan.title || '나의 여행') + '</h1>'
      + '<p class="bookcover__meta">' + esc(plan.area || plan.regionLabel || '여행') + ' · ' + total + '일 · '
      + steps + '개 일정' + (photos ? ' · 사진 ' + photos + '장' : '') + '</p>'
      + '<p class="bookcover__note">' + esc(plan.subtitle || plan.summary || '현장에서 남긴 기록과 사진을 한 권으로 묶었습니다.') + '</p>'
      + '<p class="bookcover__foot">' + esc(plan.updated ? plan.updated + ' 정리' : '') + '</p>'
      + '</section>';

    var chapters = days.map(function (day, di) {
      var n = di + 1;
      var entries = (day.steps || []).map(function (step) {
        var media = (step.media || []);
        return '<article class="bookentry">'
          + '<p class="bookentry__when"><b>' + esc(step.time || '') + '</b>'
          + (step.type ? '<span>' + esc(step.type) + '</span>' : '')
          + (step.done ? '<span class="bookentry__done">' + esc(step.checkedAt ? hhmm(step.checkedAt) + ' 체크인' : '완료') + '</span>' : '')
          + (step.actualMin != null ? '<span class="bookentry__done">실제 ' + esc(step.actualMin) + '분</span>' : '')
          + '</p>'
          + '<h3 class="bookentry__title">' + esc(step.title || '') + '</h3>'
          + (step.body ? '<p class="bookentry__body">' + esc(step.body) + '</p>' : '')
          + (step.note ? '<p class="bookentry__memo"><b>기록</b>' + esc(step.note) + '</p>' : '')
          + (media.length ? '<div class="bookentry__media">' + media.map(function (m) { return mediaTile(m, { lazy: true }); }).join('') + '</div>' : '')
          + '</article>';
      }).join('');
      return '<section class="bookpage bookchapter">'
        + '<p class="bookchapter__kicker">CHAPTER ' + pad(n) + '<span>' + esc(day.label || n + '일차') + '</span>'
        + '<span class="bookchapter__page">p.' + pad(n) + ' / ' + pad(total) + '</span></p>'
        + '<h2 class="bookchapter__title">' + esc(day.title || day.label || n + '일차') + '</h2>'
        + (day.summary ? '<p class="bookchapter__sum">' + esc(day.summary) + '</p>' : '')
        + entries
        + '</section>';
    }).join('');

    var closing = '<section class="bookpage bookclosing">'
      + '<p class="bookclosing__kicker">THE END</p>'
      + '<h2>여행을 마치며</h2>'
      + '<p>이 여행북은 현장에서 남긴 기록을 바탕으로 만들었습니다. 사진과 메모를 더 채운 뒤 다시 열면, 인쇄하거나 PDF로 저장해 한 권의 책으로 남길 수 있습니다.</p>'
      + '<p class="bookclosing__mark">TRIPFLOW · hwko.kr</p>'
      + '</section>';

    return '<div class="bookview__bar">'
      + '<button class="bookview__close" type="button" data-book-close>닫기</button>'
      + '<p class="bookview__title">여행북 미리보기</p>'
      + '<button class="bookview__print" type="button" data-book-print>인쇄 · PDF</button>'
      + '</div>'
      + '<div class="bookview__body">' + cover + chapters + closing + '</div>';
  }

  /* ---------- 열기 · 닫기 ---------- */
  function open(plan) {
    var target = plan || currentPlan();
    if (!target) {
      if (window.TripLive && window.TripLive.toast) window.TripLive.toast('여행북으로 만들 일정이 없습니다', 'warn');
      return null;
    }
    close();
    lastFocus = document.activeElement;
    var el = document.createElement('div');
    el.className = 'bookview';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', '여행북 미리보기');
    el.innerHTML = markup(target);
    document.body.appendChild(el);
    document.documentElement.setAttribute('data-book', 'on');
    if (window.TripUI && window.TripUI.closeSheets) window.TripUI.closeSheets();
    root = el;
    try { el.querySelector('[data-book-print]').focus({ preventScroll: true }); } catch (e) { /* 무시 */ }
    return el;
  }

  function close() {
    if (!root) return;
    root.remove();
    root = null;
    document.documentElement.removeAttribute('data-book');
    if (lastFocus && lastFocus.focus) {
      try { lastFocus.focus({ preventScroll: true }); } catch (e) { /* 무시 */ }
    }
    lastFocus = null;
  }

  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    if (t.closest('[data-book-close]')) { e.preventDefault(); close(); return; }
    if (t.closest('[data-book-print]')) { e.preventDefault(); window.print(); return; }
    if (t.closest('[data-book-open]')) {
      e.preventDefault();
      var plan = null;
      var dataEl = document.getElementById('guide-data');
      if (dataEl && window.TripLive && window.TripLive.buildPlanFromGuide) {
        try { plan = window.TripLive.buildPlanFromGuide(JSON.parse(dataEl.textContent)); } catch (err) { plan = null; }
      }
      open(plan);
      return;
    }
  });

  document.addEventListener('keydown', function (e) {
    if (!root) return;
    if (e.key === 'Escape') { close(); }
  });

  window.addEventListener('afterprint', function () {
    /* 인쇄 대화상자를 닫아도 미리보기는 그대로 둡니다 (사용자가 닫기를 누를 때까지) */
  });

  window.TripBook = {
    open: open,
    close: close,
    isOpen: function () { return !!root; },
    plan: currentPlan
  };
})();
