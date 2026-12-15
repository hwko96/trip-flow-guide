/*!
 * live-page.js — 공유 링크(live.html#plan=…)로 연 이동 모드
 *  플랜 스튜디오의 '모바일로 열기' 링크를 휴대폰에서 열면 이 화면이 바로 뜹니다.
 */
(function () {
  'use strict';

  function fromB64url(code) {
    var base = code.replace(/-/g, '+').replace(/_/g, '/');
    while (base.length % 4) base += '=';
    var bin = atob(base);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function normalize(plan) {
    if (!plan || !plan.days) return null;
    plan.days.forEach(function (day, di) {
      day.id = day.id || ('day' + (di + 1));
      (day.steps || []).forEach(function (step, si) {
        step.id = step.id || (day.id + '-s' + (si + 1));
        step.done = false;
        step.altIndex = null;
      });
    });
    return plan;
  }

  function decode(code) {
    try { return normalize(JSON.parse(fromB64url(code))); } catch (e) { return null; }
  }

  /* 책장에서 넘어온 링크(?plan=<저장 id>) — 이 기기의 localStorage 에서 플랜을 꺼냅니다. */
  function fromStore(id) {
    try {
      var store = JSON.parse(localStorage.getItem('tripflow_custom_plans') || '{}') || {};
      var row = store[id];
      return normalize(row && row.plan ? JSON.parse(JSON.stringify(row.plan)) : null);
    } catch (e) { return null; }
  }

  function init() {
    if (!window.TripLive) return;
    var page = document.querySelector('[data-live-page]');
    if (!page) return;
    var match = /#plan=([A-Za-z0-9\-_]+)/.exec(location.hash || '');
    var plan = match ? decode(match[1]) : null;
    if (!plan) {
      var idMatch = /[?&]plan=([^&#]+)/.exec(location.search || '');
      if (idMatch) plan = fromStore(decodeURIComponent(idMatch[1]));
    }

    var bar = document.querySelector('[data-livebar]');
    if (bar) bar.innerHTML = window.TripLive.livebarMarkup();

    if (!plan) {
      var empty = document.querySelector('[data-live-empty]');
      if (empty) empty.hidden = false;
      var figure = document.querySelector('[data-routemap]');
      if (figure) figure.hidden = true;
      var title = document.querySelector('[data-live-title]');
      if (title) title.textContent = '플랜을 찾지 못했습니다';
      var sub = document.querySelector('[data-live-sub]');
      if (sub) sub.textContent = '주소의 #plan= 값이 잘렸거나 오래된 링크입니다. 스튜디오에서 다시 만들어 주세요.';
      return;
    }

    var titleEl = document.querySelector('[data-live-title]');
    if (titleEl) titleEl.textContent = plan.title || '공유된 플랜';
    var subEl = document.querySelector('[data-live-sub]');
    if (subEl) {
      var legs = 0;
      plan.days.forEach(function (day) {
        day.steps.forEach(function (step) { if (step.leg) legs++; });
      });
      subEl.textContent = plan.days.length + '일 · ' + legs + '개 이동 구간 · ' + (plan.area || '') +
        (plan.regionLabel ? ' ' + plan.regionLabel : '');
    }

    var timeline = document.querySelector('[data-timeline]');
    window.TripLive.renderTimeline(plan, timeline);

    var controller = new window.TripLive.Controller({
      plan: plan,
      mapEl: document.querySelector('[data-map-canvas]'),
      sheetLayer: document.querySelector('[data-sheet-layer="live"]')
    });
    controller.init();
    window.TripLive.controller = controller;
    window.TripLive.bindMapChrome(controller);

    var dayLabel = document.querySelector('[data-map-day-label]');
    if (dayLabel) dayLabel.textContent = plan.days.length + '일 일정';
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.addEventListener('hashchange', function () { location.reload(); });
})();
