/*!
 * shelf.js — 모바일(<768px) 홈 '내 여행북 책장'
 * ---------------------------------------------------------------------------
 *  · 서버가 그린 표지 3권(가이드)에 진행 상황(완료/전체 정류장)을 채웁니다.
 *  · 이 기기에 저장한 플랜(tripflow_custom_plans)을 책장 맨 앞에 꽂습니다.
 *  · 저장한 책이 없으면 맨 앞에 '새 여행북' 빈 표지를 둡니다.
 *  · 진행은 현장 기록(tripflow_field_v1)의 체크인 수로 셉니다 — 서버가 필요 없습니다.
 *  · 표지를 누르면 바로 여행북이 펼쳐집니다(가이드는 그 페이지가 앱 셸을 켭니다).
 *  데스크톱(>=768px)이거나 ?view=web 이면 책장이 숨겨지므로 아무 일도 하지 않습니다.
 */
(function () {
  'use strict';

  var shell = document.querySelector('[data-shelf-shell]');
  if (!shell) return;

  var FIELD_STORE = 'tripflow_field_v1';
  var PLAN_STORE = 'tripflow_custom_plans';

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function readStore(key) {
    try { return JSON.parse(localStorage.getItem(key) || '{}') || {}; } catch (e) { return {}; }
  }

  function fieldDone(planId) {
    var all = readStore(FIELD_STORE);
    var entries = (all[planId] || {}).entries || {};
    var n = 0;
    Object.keys(entries).forEach(function (id) {
      var e = entries[id];
      if (e && (e.checkedAt || e.status === 'skipped')) n++;
    });
    return n;
  }

  function stepsOf(plan) {
    var n = 0;
    (plan.days || []).forEach(function (day) { n += (day.steps || []).length; });
    return n;
  }

  function isOn() {
    return document.documentElement.getAttribute('data-app') === 'on' &&
      window.matchMedia('(max-width: 767px)').matches;
  }

  /* ---------- 1. 표지의 진행 · 배지 ---------- */
  function paintBook(card, done, total) {
    if (!card) return;
    var rate = total ? Math.min(100, Math.round(done / total * 100)) : 0;
    var num = card.querySelector('[data-book-done]');
    if (num) num.textContent = String(done);
    var bar = card.querySelector('[data-book-bar]');
    if (bar) bar.style.width = rate + '%';
    card.setAttribute('data-book-progress', String(rate));

    var name = card.querySelector('.book__name');
    var plain = name ? name.textContent.replace(/\s+/g, ' ').trim() : '여행북';
    card.setAttribute('aria-label', plain + ' — ' + total + '개 정류장 중 ' + done + '개 완료. 열기');

    var old = card.querySelector('.book__badge');
    if (old) old.remove();
    if (done > 0 && total > 0) {
      var badge = document.createElement('span');
      badge.className = 'book__badge';
      badge.textContent = done >= total ? '완독' : '읽는 중';
      badge.setAttribute('data-state', done >= total ? 'done' : 'reading');
      var cover = card.querySelector('.book__cover');
      if (cover) cover.appendChild(badge);
    }
  }

  function refreshGuides() {
    Array.prototype.slice.call(shell.querySelectorAll('[data-book-slug]')).forEach(function (card) {
      var total = Number(card.getAttribute('data-book-steps')) || 0;
      paintBook(card, Math.min(total, fieldDone(card.getAttribute('data-book-slug'))), total);
    });
  }

  /* ---------- 2. 저장한 플랜 · 빈 표지 ---------- */
  function bookMarkup(plan, id) {
    var total = stepsOf(plan);
    var days = (plan.days || []).length;
    var title = plan.shortTitle || plan.title || '내 여행북';
    var short = title.length > 16 ? title.slice(0, 16) + '…' : title;
    var area = [plan.regionLabel || (plan.region === 'overseas' ? '해외' : '국내'), plan.area || plan.city || '']
      .filter(Boolean).join(' · ');
    return '<a class="book book--mine" href="live.html?plan=' + encodeURIComponent(id) + '"'
      + ' data-book-plan="' + esc(id) + '" data-book-steps="' + total + '" data-book-days="' + days + '"'
      + ' data-book-tone="ink">'
      + '<span class="book__cover">'
      + '<span class="book__frame" aria-hidden="true"></span>'
      + '<span class="book__brand">MY PLAN · ' + days + ' DAYS</span>'
      + '<span class="book__name">' + esc(short) + '</span>'
      + '<span class="book__label">'
      + '<span class="book__area">' + esc(area || '내가 만든 여행북') + '</span>'
      + '<span class="book__chapters">1일차 ~ ' + days + '일차 · ' + total + '개 정류장</span>'
      + '<span class="book__prog"><i data-book-bar></i></span>'
      + '<span class="book__progtext"><b data-book-done>0</b> / ' + total + ' 완료</span>'
      + '</span>'
      + '<span class="book__thread" aria-hidden="true"></span>'
      + '<span class="book__pages" aria-hidden="true"></span>'
      + '</span></a>';
  }

  function newBookMarkup() {
    return '<a class="book book--new" href="planner.html">'
      + '<span class="book__cover">'
      + '<span class="book__brand">NEW TRAVEL BOOK</span>'
      + '<span class="book__name">'
      + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>'
      + '새 여행북<br>만들기</span>'
      + '<span class="book__label"><span class="book__chapters">플랜 스튜디오에서 일정 짜기</span></span>'
      + '</span></a>';
  }

  function refreshMine(rail) {
    Array.prototype.slice.call(rail.querySelectorAll('.book--mine, .book--new')).forEach(function (n) { n.remove(); });

    var store = readStore(PLAN_STORE);
    var rows = Object.keys(store).map(function (id) {
      var row = store[id] || {};
      return { id: id, plan: row.plan || null, updatedAt: row.updatedAt || '' };
    }).filter(function (r) { return r.plan && r.plan.days && r.plan.days.length; });
    rows.sort(function (a, b) { return String(b.updatedAt).localeCompare(String(a.updatedAt)); });
    rows = rows.slice(0, 8);

    var html = rows.map(function (r) { return bookMarkup(r.plan, r.id); }).join('');
    if (html) rail.insertAdjacentHTML('afterbegin', html);
    /* 빈 표지는 항상 책장 끝에 — 첫 화면에는 실제 여행북이 먼저 보입니다 */
    rail.insertAdjacentHTML('beforeend', newBookMarkup());

    Array.prototype.slice.call(rail.querySelectorAll('[data-book-plan]')).forEach(function (card) {
      var total = Number(card.getAttribute('data-book-steps')) || 0;
      paintBook(card, Math.min(total, fieldDone(card.getAttribute('data-book-plan'))), total);
    });
    return rows.length;
  }

  /* ---------- 3. 시작 ---------- */
  function mount() {
    if (!isOn()) return false;
    var rail = shell.querySelector('[data-shelf-rail]');
    if (!rail) return false;
    refreshGuides();
    var mine = refreshMine(rail);
    /* 표지를 새로 꽂으면 브라우저가 스냅 위치를 다시 잡아 옆으로 밀립니다 — 첫 장으로 돌립니다 */
    if (shell.getAttribute('data-ready') !== 'true') rail.scrollLeft = 0;
    var count = shell.querySelector('[data-shelf-count]');
    if (count) count.textContent = rail.querySelectorAll('.book:not(.book--new)').length + '권';
    var empty = shell.querySelector('[data-shelf-empty]');
    if (empty) empty.hidden = true;
    shell.setAttribute('data-ready', 'true');
    shell.setAttribute('data-books', String(rail.querySelectorAll('.book').length));
    shell.setAttribute('data-mine', String(mine));
    return true;
  }

  var tries = 0;
  function boot() {
    if (mount() || !isOn()) return;
    var wait = setInterval(function () {
      tries++;
      if (mount() || tries > 20) clearInterval(wait);
    }, 120);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && isOn()) mount();
  });
  window.addEventListener('pageshow', function () { if (isOn()) mount(); });

  window.TripShelf = {
    refresh: function () { mount(); },
    isOn: isOn
  };
})();
