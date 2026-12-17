/*!
 * shelf.js — 모바일(<768px) 홈 ‘내 여행’
 * ---------------------------------------------------------------------------
 *  · 서버가 그린 여행 카드 3장(가이드)에 진행 상황(완료/전체 스팟)을 채웁니다.
 *  · 이 기기에 저장한 일정(tripflow_custom_plans)을 맨 앞에 놓습니다.
 *  · 진행은 현장 기록(tripflow_field_v1)의 체크인 수로 셉니다 — 서버가 필요 없습니다.
 *  · 카드를 누르면 그 일정이 바로 열립니다(가이드는 그 페이지가 앱 셸을 켭니다).
 *  데스크톱(>=768px)이거나 ?view=web 이면 숨겨지므로 아무 일도 하지 않습니다.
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

  /* ---------- 1. 카드의 진행 · 배지 · 이어보기 ---------- */
  function paintBook(card, done, total) {
    if (!card) return;
    var rate = total ? Math.min(100, Math.round(done / total * 100)) : 0;
    var num = card.querySelector('[data-book-done]');
    if (num) num.textContent = String(done);
    var bar = card.querySelector('[data-book-bar]');
    if (bar) bar.style.width = rate + '%';
    card.setAttribute('data-book-progress', String(rate));

    var name = card.querySelector('.trip__title');
    var plain = name ? name.textContent.replace(/\s+/g, ' ').trim() : '여행';
    card.setAttribute('aria-label', plain + ' — ' + total + '곳 중 ' + done + '곳 완료. 열기');

    var cta = card.querySelector('[data-book-cta]');
    if (cta) {
      cta.textContent = done <= 0 ? '시작하기 →'
        : (done >= total ? '다시 보기 →' : '계속 보기 →');
    }

    var old = card.querySelector('.trip__badge');
    if (old) old.remove();
    if (done > 0 && total > 0) {
      var badge = document.createElement('span');
      badge.className = 'trip__badge';
      badge.textContent = done >= total ? '완료' : '여행 중';
      badge.setAttribute('data-state', done >= total ? 'done' : 'reading');
      var cover = card.querySelector('.trip__cover');
      if (cover) cover.appendChild(badge);
    }
  }

  function refreshGuides() {
    Array.prototype.slice.call(shell.querySelectorAll('[data-book-slug]')).forEach(function (card) {
      var total = Number(card.getAttribute('data-book-steps')) || 0;
      paintBook(card, Math.min(total, fieldDone(card.getAttribute('data-book-slug'))), total);
    });
  }

  /* ---------- 2. 저장한 일정 ---------- */
  function tripMarkup(plan, id) {
    var total = stepsOf(plan);
    var days = (plan.days || []).length;
    var title = plan.shortTitle || plan.title || '내 여행';
    var short = title.length > 18 ? title.slice(0, 18) + '…' : title;
    var area = [plan.regionLabel || (plan.region === 'overseas' ? '해외' : '국내'), plan.area || plan.city || '']
      .filter(Boolean).join(' · ');
    return '<a class="trip trip--mine" href="live.html?plan=' + encodeURIComponent(id) + '"'
      + ' data-book-plan="' + esc(id) + '" data-book-steps="' + total + '" data-book-days="' + days + '"'
      + ' data-book-tone="ink">'
      + '<span class="trip__cover" aria-hidden="true">'
      + '<svg viewBox="0 0 300 148" fill="none" aria-hidden="true" focusable="false">'
      + '<path d="M16 112C56 112 60 44 104 44s44 66 88 66 46-58 88-58" stroke="#191F28" stroke-opacity=".16" stroke-width="2" stroke-linecap="round"/>'
      + '<circle cx="16" cy="112" r="11" fill="#fff" stroke="#191F28" stroke-opacity=".2"/>'
      + '<circle cx="104" cy="44" r="11" fill="#fff" stroke="#191F28" stroke-opacity=".2"/>'
      + '<circle cx="192" cy="110" r="11" fill="#fff" stroke="#191F28" stroke-opacity=".2"/>'
      + '<circle cx="280" cy="52" r="11" fill="#fff" stroke="#191F28" stroke-opacity=".2"/>'
      + '<g font-size="9.5" font-weight="700" fill="#191F28" fill-opacity=".55" text-anchor="middle">'
      + '<text x="16" y="115.4">1</text><text x="104" y="47.4">2</text>'
      + '<text x="192" y="113.4">3</text><text x="280" y="55.4">4</text></g>'
      + '</svg></span>'
      + '<span class="trip__body">'
      + '<span class="trip__area">' + esc(area || '내가 만든 일정') + '</span>'
      + '<span class="trip__title">' + esc(short) + '</span>'
      + '<span class="trip__stops">1일차 ~ ' + days + '일차 · ' + total + '개 스팟</span>'
      + '<span class="trip__prog"><i data-book-bar></i></span>'
      + '<span class="trip__foot">'
      + '<span class="trip__progtext"><b data-book-done>0</b> / ' + total + ' 완료</span>'
      + '<span class="trip__cta" data-book-cta>시작하기 →</span>'
      + '</span>'
      + '</span></a>';
  }

  function refreshMine(rail) {
    Array.prototype.slice.call(rail.querySelectorAll('.trip--mine')).forEach(function (n) { n.remove(); });

    var store = readStore(PLAN_STORE);
    var rows = Object.keys(store).map(function (id) {
      var row = store[id] || {};
      return { id: id, plan: row.plan || null, updatedAt: row.updatedAt || '' };
    }).filter(function (r) { return r.plan && r.plan.days && r.plan.days.length; });
    rows.sort(function (a, b) { return String(b.updatedAt).localeCompare(String(a.updatedAt)); });
    rows = rows.slice(0, 8);

    var html = rows.map(function (r) { return tripMarkup(r.plan, r.id); }).join('');
    if (html) rail.insertAdjacentHTML('afterbegin', html);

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
    /* 카드를 새로 넣으면 브라우저가 스냅 위치를 다시 잡아 옆으로 밀립니다 — 첫 장으로 */
    if (shell.getAttribute('data-ready') !== 'true') rail.scrollLeft = 0;
    var count = shell.querySelector('[data-shelf-count]');
    if (count) count.textContent = rail.querySelectorAll('.trip').length + '개';
    var empty = shell.querySelector('[data-shelf-empty]');
    if (empty) empty.hidden = true;
    shell.setAttribute('data-ready', 'true');
    shell.setAttribute('data-books', String(rail.querySelectorAll('.trip').length));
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
