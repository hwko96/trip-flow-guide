/*!
 * alarms.js — 일정 출발 알람 · 빠른 타이머 (모바일 라이브 컴패니언)
 *  · 화면(탭)이 켜져 있는 동안 setInterval 로 확인해 웹 알림 + 화면 배너 + 소리 + 진동으로 울립니다
 *  · 백그라운드 푸시가 아니라서 탭을 닫으면 울리지 않습니다 (UI 에 그대로 적습니다)
 *  · 알람은 이 브라우저 localStorage 에만 저장되고 서버로 보내지 않습니다
 */
(function () {
  'use strict';

  var KEY = 'tripflow_alarms_v1';
  var MAX_KEEP = 24;

  var state = { alarms: [], tick: null };
  var refs = {};
  var audioCtx = null;
  var bannerTimer = null;

  /* ---------------- 유틸 ---------------- */
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function toMin(value) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(value || '').trim());
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  }
  function toHHMM(min) {
    if (min == null || isNaN(min)) return '';
    var m = ((Math.round(min) % 1440) + 1440) % 1440;
    return pad(Math.floor(m / 60)) + ':' + pad(m % 60);
  }
  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function qs(sel, root) { return (root || document).querySelector(sel); }
  function qsa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function toast(message, tone) {
    if (window.TripLive && window.TripLive.toast) window.TripLive.toast(message, tone);
    else if (window.TripUI && window.TripUI.toast) window.TripUI.toast(message, tone);
  }
  function dayStamp(ts) {
    var d = new Date(ts), t = new Date();
    var hm = pad(d.getHours()) + ':' + pad(d.getMinutes());
    if (d.toDateString() === t.toDateString()) return '오늘 ' + hm;
    var tomorrow = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1);
    if (d.toDateString() === tomorrow.toDateString()) return '내일 ' + hm;
    return (d.getMonth() + 1) + '.' + d.getDate() + ' ' + hm;
  }
  function leftLabel(ts) {
    var diff = ts - Date.now();
    if (diff <= 0) return '곧';
    var min = Math.round(diff / 60000);
    if (min < 1) return '1분 안';
    if (min < 60) return min + '분 뒤';
    var h = Math.floor(min / 60), m = min % 60;
    return h + '시간' + (m ? ' ' + m + '분' : '') + ' 뒤';
  }

  /* ---------------- 저장 ---------------- */
  function load() {
    try {
      var raw = JSON.parse(localStorage.getItem(KEY) || '[]');
      state.alarms = Array.isArray(raw) ? raw.filter(function (a) { return a && a.id && a.at; }) : [];
    } catch (e) { state.alarms = []; }
    var cutoff = Date.now() - 6 * 3600 * 1000;
    state.alarms = state.alarms.filter(function (a) { return !a.fired || a.fired > cutoff; }).slice(-MAX_KEEP);
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state.alarms.slice(-MAX_KEEP))); } catch (e) { /* 무시 */ }
  }

  /* ---------------- 소리 · 진동 · 알림 ---------------- */
  function chime() {
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      audioCtx = audioCtx || new Ctx();
      if (audioCtx.state === 'suspended' && audioCtx.resume) audioCtx.resume();
      [[880, 0], [1174.7, 0.24]].forEach(function (pair) {
        var t = audioCtx.currentTime + pair[1];
        var osc = audioCtx.createOscillator();
        var gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.value = pair[0];
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(0.15, t + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(t);
        osc.stop(t + 0.65);
      });
    } catch (e) { /* 소리 실패는 무시 — 배너는 그대로 뜹니다 */ }
  }

  function vibrate() {
    if (navigator.vibrate) {
      try { navigator.vibrate([90, 60, 90]); } catch (e) { /* 무시 */ }
    }
  }

  function notify(alarm) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    try {
      var iconEl = document.querySelector('link[rel="icon"]');
      new Notification('트립플로우 · ' + alarm.title, {
        body: alarm.body || alarm.when,
        tag: alarm.id,
        icon: iconEl ? iconEl.href : undefined,
        silent: true
      });
    } catch (e) { /* 무시 */ }
  }

  /* ---------------- 화면 배너 ---------------- */
  function ensureBanner() {
    if (refs.banner) return refs.banner;
    var el = document.createElement('div');
    el.className = 'alarmbanner';
    el.setAttribute('data-alarm-banner', '');
    el.setAttribute('role', 'alert');
    el.hidden = true;
    el.innerHTML = '<p class="alarmbanner__kicker">ALARM</p>'
      + '<p class="alarmbanner__text" data-alarm-banner-text></p>'
      + '<div class="alarmbanner__acts">'
      + '<button class="alarmbanner__btn alarmbanner__btn--go" type="button" data-alarm-banner-go>일정 보기</button>'
      + '<button class="alarmbanner__btn" type="button" data-alarm-banner-close>닫기</button>'
      + '</div>';
    document.body.appendChild(el);
    refs.banner = el;
    refs.bannerText = el.querySelector('[data-alarm-banner-text]');
    el.addEventListener('click', function (e) {
      if (e.target.closest('[data-alarm-banner-close]')) { el.hidden = true; return; }
      if (e.target.closest('[data-alarm-banner-go]')) {
        el.hidden = true;
        var target = el.getAttribute('data-alarm-step');
        var node = target ? document.querySelector('.step[data-step-id="' + target.replace(/"/g, '\\"') + '"]') : null;
        if (node && node.scrollIntoView) {
          try { node.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (err) { node.scrollIntoView(); }
        }
        openSheet();
      }
    });
    return el;
  }

  function showBanner(alarm) {
    var el = ensureBanner();
    refs.bannerText.textContent = alarm.title + ' · ' + (alarm.body || alarm.when);
    el.setAttribute('data-alarm-step', alarm.stepId || '');
    el.hidden = false;
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(function () { el.hidden = true; }, 30000);
  }

  /* ---------------- 예약 ---------------- */
  function nextOccurrence(hhmm) {
    var min = toMin(hhmm);
    if (min == null) return null;
    var now = new Date();
    var at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), Math.floor(min / 60), min % 60, 0, 0);
    if (at.getTime() < now.getTime() - 5 * 60000) at.setDate(at.getDate() + 1);
    return at.getTime();
  }

  function add(alarm) {
    alarm.id = alarm.id || ('al-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5));
    alarm.fired = null;
    state.alarms = state.alarms.filter(function (a) {
      return !(a.kind === 'step' && alarm.kind === 'step' && a.stepId === alarm.stepId && !a.fired);
    });
    state.alarms.push(alarm);
    save();
    armTick();
    return alarm;
  }

  function remove(id) {
    state.alarms = state.alarms.filter(function (a) { return a.id !== id; });
    save();
  }

  function activeStepAlarm(stepId) {
    var found = null;
    state.alarms.forEach(function (a) {
      if (a.kind === 'step' && a.stepId === stepId && !a.fired) found = a;
    });
    return found;
  }

  function setStepAlarm(step, when, lead, targetTs) {
    var existing = activeStepAlarm(step.id);
    if (existing) remove(existing.id);
    if (lead === 'off' || lead == null) return null;
    var leadMin = Number(lead);
    var target = targetTs || nextOccurrence(step.time);
    if (target == null) return null;
    var at = target - leadMin * 60000;
    var soon = at <= Date.now();
    if (soon) at = Date.now() + 2500;
    var alarm = add({
      kind: 'step',
      stepId: step.id,
      lead: leadMin,
      title: step.title,
      body: (leadMin ? leadMin + '분 전' : '정시') + ' · ' + (when || '') + ' ' + step.time,
      when: when || '',
      at: at
    });
    return { alarm: alarm, soon: soon };
  }

  function fire(alarm) {
    alarm.fired = Date.now();
    save();
    chime();
    vibrate();
    notify(alarm);
    showBanner(alarm);
    if (refs.body && refs.sheetLayer && refs.sheetLayer.getAttribute('data-open') === 'true') renderSheet();
  }

  function tick() {
    var now = Date.now();
    var due = state.alarms.filter(function (a) { return !a.fired && a.at <= now; });
    if (!due.length) return;
    due.sort(function (a, b) { return a.at - b.at; });
    due.forEach(function (alarm) { fire(alarm); });
  }

  function armTick() {
    if (state.tick) return;
    state.tick = setInterval(tick, 1000);
  }

  /* ---------------- 다음 일정 ---------------- */
  function upcoming(limit) {
    var ctrl = window.TripLive && window.TripLive.controller;
    if (!ctrl || !ctrl.plan) return [];
    var shift = ctrl.shift || 0;
    var now = Date.now();
    var horizon = now + 14 * 3600 * 1000;
    var rows = [];
    (ctrl.plan.days || []).forEach(function (day, di) {
      (day.steps || []).forEach(function (step) {
        if (step.done) return;
        var min = toMin(step.time);
        if (min == null) return;
        var shown = toHHMM(min + shift);
        var at = nextOccurrence(shown);
        if (at == null) return;
        rows.push({ step: step, dayLabel: day.label || (di + 1) + '일차', time: shown, at: at });
      });
    });
    rows.sort(function (a, b) { return a.at - b.at; });
    var soon = rows.filter(function (row) { return row.at <= horizon; });
    var list = (soon.length >= 2 ? soon : rows).slice(0, limit || 5);
    list.forEach(function (row) {
      var d = new Date(row.at), t = new Date();
      var tomorrow = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1);
      row.when = d.toDateString() === t.toDateString() ? '오늘'
        : (d.toDateString() === tomorrow.toDateString() ? '내일'
          : (d.getMonth() + 1) + '.' + d.getDate());
    });
    return list;
  }

  /* ---------------- 렌더 ---------------- */
  function permState() {
    if (!('Notification' in window)) return 'unsupported';
    return Notification.permission;
  }

  function renderPerm() {
    if (!refs.perm) return;
    var stateName = permState();
    var text = '';
    if (stateName === 'granted') text = '브라우저 알림 허용됨 · 화면 배너와 소리도 함께 울립니다';
    else if (stateName === 'denied') text = '브라우저 알림이 차단되어 있습니다. 주소창의 자물쇠에서 허용으로 바꿀 수 있습니다.';
    else if (stateName === 'unsupported') text = '이 브라우저는 시스템 알림을 지원하지 않아 화면 배너·소리로만 울립니다';
    else text = '브라우저 알림을 허용하면 화면을 다른 탭에 두어도 알려 줍니다';
    refs.perm.textContent = text;
    refs.perm.setAttribute('data-state', stateName);
    if (refs.permBtn) {
      refs.permBtn.hidden = stateName !== 'default';
      refs.permBtn.disabled = stateName !== 'default';
    }
  }

  function leadButtons(step) {
    var active = activeStepAlarm(step.id);
    var leads = [{ value: 10, label: '10분 전' }, { value: 15, label: '15분 전' }, { value: 0, label: '정시' }];
    var html = leads.map(function (lead) {
      var on = active && Number(active.lead) === lead.value && !active.fired;
      return '<button class="alarmlead" type="button" data-alarm-step="' + esc(step.id) + '" data-alarm-lead="' + lead.value
        + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + lead.label + '</button>';
    }).join('');
    html += '<button class="alarmlead" type="button" data-alarm-step="' + esc(step.id) + '" data-alarm-lead="off" aria-pressed="'
      + (active ? 'false' : 'true') + '">끔</button>';
    return html;
  }

  function renderSheet() {
    if (!refs.body) return;
    var steps = upcoming(5);
    var list = state.alarms.slice().sort(function (a, b) { return a.at - b.at; });
    var nowTs = Date.now();

    var html = '<section class="alarmblock">'
      + '<p class="alarmhint">이 화면(탭)이 켜져 있는 동안 울립니다. 탭을 닫거나 브라우저를 종료하면 울리지 않습니다. 홈 화면에 추가하면 앱처럼 바로 열 수 있습니다.</p>'
      + '<div class="alarmperm">'
      + '<p class="alarmperm__state" data-alarm-perm></p>'
      + '<div class="alarmperm__acts">'
      + '<button class="alarmperm__btn" type="button" data-alarm-perm-btn>브라우저 알림 허용</button>'
      + '<button class="alarmperm__btn" type="button" data-alarm-test>소리·진동 테스트</button>'
      + '</div></div></section>';

    html += '<section class="alarmblock"><h3 class="alarmblock__h">다음 일정 <span>' + steps.length + '</span></h3>';
    if (!steps.length) {
      html += '<p class="alarmempty">완료하지 않은 일정이 없습니다. 위의 빠른 알람을 쓰거나 새 플랜을 열어 보세요.</p>';
    } else {
      html += '<ul class="alarmsteps">' + steps.map(function (row) {
        return '<li class="alarmstep" data-alarm-row="' + esc(row.step.id) + '">'
          + '<p class="alarmstep__when"><b>' + esc(row.time) + '</b><span>' + esc(row.when) + ' · ' + esc(row.dayLabel) + '</span></p>'
          + '<p class="alarmstep__title">' + esc(row.step.title) + '</p>'
          + '<div class="alarmstep__leads" role="group" aria-label="' + esc(row.step.title) + ' 알람">'
          + leadButtons(row.step) + '</div></li>';
      }).join('') + '</ul>';
    }
    html += '</section>';

    html += '<section class="alarmblock"><h3 class="alarmblock__h">빠른 알람</h3>'
      + '<div class="alarmquick">'
      + [5, 10, 20, 30].map(function (min) {
          return '<button class="alarmquick__btn" type="button" data-alarm-in="' + min + '">' + min + '분 뒤</button>';
        }).join('')
      + '</div>'
      + '<div class="alarmclock">'
      + '<label class="alarmclock__label" for="alarm-clock-input">시각으로</label>'
      + '<input class="alarmclock__input" id="alarm-clock-input" type="time" data-alarm-clock>'
      + '<button class="alarmclock__btn" type="button" data-alarm-clock-set>이 시각에</button>'
      + '</div></section>';

    html += '<section class="alarmblock"><h3 class="alarmblock__h">알람 <span>' + list.length + '</span>'
      + (list.filter(function (a) { return !a.fired; }).length
        ? '<em>예약 ' + list.filter(function (a) { return !a.fired; }).length + '</em>' : '')
      + '</h3>';
    if (!list.length) {
      html += '<p class="alarmempty">예약된 알람이 없습니다.</p>';
    } else {
      html += '<ul class="alarmlist">' + list.map(function (a) {
        var fired = a.fired && a.fired > 0;
        return '<li class="alarmitem" data-alarm-id="' + esc(a.id) + '" data-fired="' + (fired ? 'true' : 'false') + '">'
          + '<div class="alarmitem__main">'
          + '<p class="alarmitem__when">' + esc(dayStamp(a.at)) + '<span>' + (fired ? '울림' : leftLabel(a.at)) + '</span></p>'
          + '<p class="alarmitem__label">' + esc(a.title) + '</p></div>'
          + '<button class="alarmitem__del" type="button" data-alarm-del="' + esc(a.id) + '" aria-label="' + esc(a.title) + ' 알람 삭제">삭제</button>'
          + '</li>';
      }).join('') + '</ul>';
    }
    html += '</section>'
      + '<p class="alarmfoot">알람은 이 브라우저에만 저장되고 서버로 보내지 않습니다. 정확한 알림이 필요하면 휴대폰 기본 시계 앱의 알람도 함께 맞춰 두세요.</p>';

    refs.body.innerHTML = html;
    refs.perm = refs.body.querySelector('[data-alarm-perm]');
    refs.permBtn = refs.body.querySelector('[data-alarm-perm-btn]');
    renderPerm();
    void nowTs;
  }

  function openSheet() {
    if (!refs.sheetLayer) return;
    renderSheet();
    if (window.TripUI) window.TripUI.openSheet('alarm', document.querySelector('[data-live-alarm]'));
    else refs.sheetLayer.setAttribute('data-open', 'true');
  }

  /* ---------------- 이벤트 ---------------- */
  function bind() {
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;

      if (t.closest('[data-live-alarm]')) { e.preventDefault(); openSheet(); return; }

      var lead = t.closest('[data-alarm-lead]');
      if (lead) {
        var stepId = lead.getAttribute('data-alarm-step');
        var row = null;
        upcoming(20).forEach(function (r) { if (r.step.id === stepId) row = r; });
        if (!row) return;
        var value = lead.getAttribute('data-alarm-lead');
        if (value === 'off') {
          var existing = activeStepAlarm(stepId);
          if (existing) remove(existing.id);
          renderSheet();
          toast('알람을 껐습니다');
          return;
        }
        var result = setStepAlarm(row.step, row.when + ' ' + row.dayLabel, value, row.at);
        renderSheet();
        if (result && result.soon) toast('출발 시각이 얼마 남지 않아 곧 울립니다', 'warn');
        else toast(row.step.title + ' · ' + (value === '0' ? '정시' : value + '분 전') + ' 알람을 맞췄습니다');
        return;
      }

      var quick = t.closest('[data-alarm-in]');
      if (quick) {
        var min = Number(quick.getAttribute('data-alarm-in')) || 0;
        var alarm = add({
          kind: 'timer',
          title: min + '분 타이머',
          body: min + '분이 지났습니다',
          at: Date.now() + min * 60000
        });
        renderSheet();
        toast(alarm.title + ' · ' + dayStamp(alarm.at) + '에 울립니다');
        return;
      }

      if (t.closest('[data-alarm-clock-set]')) {
        var input = refs.body ? refs.body.querySelector('[data-alarm-clock]') : null;
        var value = input ? input.value : '';
        var at = value ? nextOccurrence(value) : null;
        if (!at) { toast('시각을 먼저 골라 주세요', 'warn'); return; }
        var created = add({ kind: 'clock', title: value + ' 알람', body: '맞춰 둔 시각입니다', at: at });
        renderSheet();
        toast(created.title + ' · ' + dayStamp(created.at) + '에 울립니다');
        return;
      }

      var del = t.closest('[data-alarm-del]');
      if (del) {
        remove(del.getAttribute('data-alarm-del'));
        renderSheet();
        return;
      }

      var perm = t.closest('[data-alarm-perm-btn]');
      if (perm) {
        if (!('Notification' in window)) { toast('이 브라우저는 시스템 알림을 지원하지 않습니다', 'warn'); return; }
        Notification.requestPermission().then(function () {
          renderPerm();
          if (Notification.permission === 'granted') toast('브라우저 알림을 켰습니다');
          else if (Notification.permission === 'denied') toast('브라우저 알림이 차단되었습니다 · 주소창 설정에서 허용하세요', 'warn');
        });
        return;
      }

      if (t.closest('[data-alarm-test]')) {
        chime();
        vibrate();
        showBanner({ title: '알람 테스트', body: '예약한 시각에 이렇게 울립니다' });
        toast('소리·진동 테스트');
        return;
      }
    });
  }

  /* ---------------- 마운트 ---------------- */
  function mount() {
    refs.sheetLayer = qs('[data-sheet-layer="alarm"]');
    if (!refs.sheetLayer) return false;
    refs.body = refs.sheetLayer.querySelector('[data-alarm-body]');
    load();
    armTick();
    bind();
    renderSheet();

    qsa('[data-live-alarm]').forEach(function (btn) { btn.hidden = false; });

    /* 로드 시각에 이미 지난 알람은 한 번만 알려 줍니다 */
    setTimeout(tick, 1200);
    return true;
  }

  window.TripAlarm = {
    state: state,
    open: openSheet,
    list: function () { return state.alarms.slice(); },
    set: setStepAlarm,
    remove: remove,
    test: function () { chime(); vibrate(); showBanner({ title: '알람 테스트', body: '이렇게 울립니다' }); },
    _tick: tick
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount);
  } else {
    mount();
  }
})();
