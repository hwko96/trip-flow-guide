/*!
 * field.js — 현장 기록 · 이슈 대응 (모바일 이동 모드)
 *  · 기록: 체크인 시각, 실제 소요, 한줄 메모, 상태(변경됨·건너뜀·대체됨) → localStorage + JSON/텍스트 내보내기
 *  · 이슈: 휴무·대기 김 / 날씨·우천 / 교통 지연 / 일정 단축·건너뛰기
 *          → TripNearby 의 GPS·시간대·이슈 적합도 추천으로 대체 후보를 띄우고
 *            1탭 교체 또는 건너뛰기로 지도 경로와 이후 출발 시각을 다시 계산합니다.
 *  · 웹(planner.html)은 플랜 작성, 이 화면은 현장 동선 관리·기록이 역할입니다.
 */
(function () {
  'use strict';

  var STORE = 'tripflow_field_v1';
  var MAX_CHANGES = 60;

  var STATUS = {
    replaced: { label: '대체됨' },
    skipped: { label: '건너뜀' },
    changed: { label: '변경됨' }
  };

  var MODE_LABEL = {
    bus: '버스', subway: '지하철', train: '철도', ferry: '여객선', flight: '항공',
    walk: '도보', car: '자동차', tram: '열차', bike: '자전거', mixed: '환승'
  };

  var state = { step: null, issue: null, planKey: null };
  var data = { entries: {}, changes: [], all: {} };
  var refs = {};

  /* 사진 · 영상 — 데모 모드에서는 이 브라우저(localStorage)에만 보관합니다.
     · 작은 이미지(<= 180KB)는 dataURL로 저장해 새로고침 뒤에도 남습니다.
     · 영상·큰 이미지는 이름·형식·크기만 남기고, 이번 세션에서는 objectURL로 미리 봅니다.
     · Supabase Storage(또는 S3)를 연결하면 item.url 을 업로드 주소로 바꾸면 됩니다. */
  var MEDIA_LIMIT = 6;
  var INLINE_MAX = 180 * 1024;
  var blobUrls = {};

  function mediaList(step) {
    var e = entry(step);
    if (!Array.isArray(e.media)) e.media = (step.media || []).slice();
    return e.media;
  }
  function mediaUrl(item) { return item.url || blobUrls[item.id] || ''; }
  function isVideoItem(item) { return /^video\//.test(item.type || ''); }

  function mediaStrip(step) {
    var list = (step.media && step.media.length) ? step.media : [];
    if (!list.length) return '';
    return '<div class="step__media" data-step-media>'
      + list.slice(0, MEDIA_LIMIT).map(function (item) {
          var url = mediaUrl(item);
          if (!url) {
            return '<span class="stepmedia__tile stepmedia__tile--file" title="' + esc(item.name) + '">'
              + (isVideoItem(item) ? '▷' : '□') + '</span>';
          }
          if (isVideoItem(item)) {
            return '<span class="stepmedia__tile"><video src="' + esc(url) + '" muted playsinline preload="metadata"></video>'
              + '<i class="stepmedia__play" aria-hidden="true">▷</i></span>';
          }
          return '<span class="stepmedia__tile"><img src="' + esc(url) + '" alt="' + esc(item.name || '여행 사진') + '" loading="lazy"></span>';
        }).join('')
      + '</div>';
  }

  function mediaTiles(step) {
    var list = (step.media || []);
    if (!list.length) return '<p class="fieldempty">아직 담은 사진이 없습니다.</p>';
    return list.map(function (item) {
      var url = mediaUrl(item);
      var inner = url
        ? (isVideoItem(item)
            ? '<video src="' + esc(url) + '" muted playsinline preload="metadata"></video>'
            : '<img src="' + esc(url) + '" alt="' + esc(item.name || '여행 사진') + '" loading="lazy">')
        : '<span class="mediaitem__empty">' + (isVideoItem(item) ? '▷' : '□') + '<b>' + esc(item.name || '') + '</b></span>';
      return '<figure class="mediaitem">' + inner
        + '<button class="mediaitem__del" type="button" data-media-remove="' + esc(item.id) + '" aria-label="이 사진 빼기">×</button>'
        + '</figure>';
    }).join('');
  }

  function attachMedia(step, files) {
    if (!step || !files || !files.length) return;
    var list = mediaList(step);
    var room = MEDIA_LIMIT - list.length;
    if (room <= 0) { toast('한 단계에 사진은 ' + MEDIA_LIMIT + '개까지 담을 수 있습니다', 'warn'); return; }
    var picked = Array.prototype.slice.call(files, 0, room);
    picked.forEach(function (file) {
      var item = {
        id: 'md-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 4),
        name: file.name || '파일',
        type: file.type || '',
        size: file.size || 0,
        at: Date.now(),
        url: ''
      };
      list.push(item);
      if (/^image\//.test(item.type) && item.size <= INLINE_MAX) {
        var reader = new FileReader();
        reader.onload = function () {
          item.url = String(reader.result || '');
          save();
          refreshMedia(step);
          decorate();
        };
        reader.readAsDataURL(file);
      } else {
        try { blobUrls[item.id] = URL.createObjectURL(file); } catch (e) { /* 무시 */ }
      }
    });
    step.media = list;
    save();
    refreshMedia(step);
    decorate();
    toast(picked.length + '개 담았습니다 · 이 브라우저에 보관 중');
  }

  function removeMedia(step, id) {
    if (!step) return;
    var list = mediaList(step).filter(function (item) { return item.id !== id; });
    var e = entry(step);
    e.media = list;
    step.media = list;
    save();
    refreshMedia(step);
    decorate();
    toast('사진을 뺐습니다');
  }

  /* 시트 전체를 다시 그리지 않고 사진 칸만 갱신합니다 */
  function refreshMedia(step) {
    if (!refs.recordBody || !step) return;
    var grid = refs.recordBody.querySelector('[data-media-grid]');
    if (grid) grid.innerHTML = mediaTiles(step);
    var count = refs.recordBody.querySelector('[data-media-count]');
    if (count) count.textContent = String((step.media || []).length);
  }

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
  function hhmmOf(ts) { var d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function qs(sel, root) { return (root || document).querySelector(sel); }
  function qsa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function cssEscape(value) {
    if (window.CSS && window.CSS.escape) return window.CSS.escape(String(value));
    return String(value).replace(/["\\]/g, '\\$&');
  }
  function toast(message, tone) {
    if (window.TripLive && window.TripLive.toast) window.TripLive.toast(message, tone);
  }
  function controller() { return window.TripLive && window.TripLive.controller; }

  function eachStep(plan, fn) {
    ((plan && plan.days) || []).forEach(function (day) {
      (day.steps || []).forEach(function (step) { fn(step, day); });
    });
  }
  function findStep(stepId) {
    var found = null;
    eachStep(controller() && controller().plan, function (step) { if (step.id === stepId) found = step; });
    return found;
  }
  function locate(step) {
    var plan = controller() && controller().plan;
    var out = null;
    ((plan && plan.days) || []).forEach(function (day) {
      (day.steps || []).forEach(function (s, i) { if (s === step) out = { day: day, index: i }; });
    });
    return out;
  }
  function stepStay(step) {
    if (step.place && step.place.stayMin) return Number(step.place.stayMin);
    var m = /약\s*(\d+)\s*분/.exec(String(step.meta || ''));
    return m ? Number(m[1]) : 30;
  }
  function clone(obj) { return obj == null ? obj : JSON.parse(JSON.stringify(obj)); }

  /* ---------------- 저장 ---------------- */
  function planKey() {
    var plan = controller() && controller().plan;
    return (plan && (plan.id || plan.title)) || 'plan';
  }
  function load() {
    var all = {};
    try { all = JSON.parse(localStorage.getItem(STORE) || '{}') || {}; } catch (e) { all = {}; }
    var bucket = all[planKey()] || {};
    data.all = all;
    data.entries = bucket.entries || {};
    data.changes = bucket.changes || [];
  }
  function save() {
    data.all[planKey()] = { entries: data.entries, changes: data.changes.slice(-MAX_CHANGES) };
    try { localStorage.setItem(STORE, JSON.stringify(data.all)); } catch (e) { /* 무시 */ }
  }
  function entry(step) {
    if (!data.entries[step.id]) data.entries[step.id] = {};
    return data.entries[step.id];
  }

  function applyToPlan() {
    var c = controller();
    if (!c) return;
    var changed = false;
    eachStep(c.plan, function (step) {
      var e = data.entries[step.id];
      if (!e) return;
      changed = true;
      step.status = e.status || '';
      step.note = e.note || '';
      step.actualMin = e.actualMin != null ? e.actualMin : null;
      step.checkedAt = e.checkedAt || null;
      if (e.checkedAt) step.done = true;
      if (e.time) step.time = e.time;
      if (e.media && e.media.length) step.media = e.media;
    });
    if (changed && c.sync) c.sync();
  }

  /* ---------------- 기록 표시 ---------------- */
  function decorate() {
    qsa('.step[data-step-id]').forEach(function (node) {
      var step = findStep(node.getAttribute('data-step-id'));
      if (!step) return;
      var top = node.querySelector('.step__top');
      if (!top || !top.parentNode) return;
      var row = node.querySelector('[data-field-row]');
      if (!row) {
        row = document.createElement('div');
        row.className = 'step__field';
        row.setAttribute('data-field-row', '');
        row.innerHTML = '<span class="step__stamp" data-field-stamp hidden></span>'
          + '<span class="fstatus" data-field-chip hidden></span>'
          + '<span class="step__notelive" data-field-noteview hidden></span>'
          + '<span class="step__fieldacts">'
          + '<button type="button" class="fieldbtn" data-field-open="">기록</button>'
          + '<button type="button" class="fieldbtn fieldbtn--issue" data-issue-open="">이슈</button>'
          + '</span>';
        if (top.nextSibling) top.parentNode.insertBefore(row, top.nextSibling);
        else top.parentNode.appendChild(row);
      }
      var openBtn = row.querySelector('[data-field-open]');
      var issueBtn = row.querySelector('[data-issue-open]');
      if (openBtn) openBtn.setAttribute('data-field-open', step.id);
      if (issueBtn) issueBtn.setAttribute('data-issue-open', step.id);

      var stamp = row.querySelector('[data-field-stamp]');
      if (stamp) {
        if (step.checkedAt) {
          stamp.hidden = false;
          stamp.textContent = hhmmOf(step.checkedAt) + ' 체크인'
            + (step.actualMin != null ? ' · 실제 ' + step.actualMin + '분' : '');
        } else {
          stamp.hidden = true;
          stamp.textContent = '';
        }
      }
      var chip = row.querySelector('[data-field-chip]');
      if (chip) {
        if (step.status && STATUS[step.status]) {
          chip.hidden = false;
          chip.textContent = STATUS[step.status].label;
          chip.setAttribute('data-status', step.status);
        } else {
          chip.hidden = true;
          chip.textContent = '';
          chip.removeAttribute('data-status');
        }
      }
      var note = row.querySelector('[data-field-noteview]');
      if (note) {
        if (step.note) { note.hidden = false; note.textContent = step.note; }
        else { note.hidden = true; note.textContent = ''; }
      }
      node.setAttribute('data-field-state', step.status || '');

      /* 단계 카드에 사진 · 영상 미리보기 줄 */
      var main = node.querySelector('.step__main');
      if (main) {
        var strip = main.querySelector('[data-step-media]');
        var stripHtml = mediaStrip(step);
        if (!stripHtml && strip) strip.remove();
        else if (stripHtml && strip) strip.outerHTML = stripHtml;
        else if (stripHtml) main.insertAdjacentHTML('beforeend', stripHtml);
      }
    });
  }

  function hookController() {
    var c = controller();
    if (!c || c.__fieldHooked) return;
    c.__fieldHooked = true;
    var origDone = c.markDone;
    c.markDone = function (stepId) {
      var target = stepId ? findStep(stepId) : (c.current() && c.current().step);
      origDone.call(c, stepId);
      if (target) {
        var e = entry(target);
        if (target.done) {
          if (!target.checkedAt) target.checkedAt = Date.now();
          e.checkedAt = target.checkedAt;
        } else {
          target.checkedAt = null;
          delete e.checkedAt;
          if (e.status === 'skipped') delete e.status;
        }
        save();
      }
      decorate();
    };
    var origSync = c.sync;
    c.sync = function () {
      origSync.call(c);
      decorate();
    };
  }

  /* ---------------- 노드 갱신 ---------------- */
  function updateNode(step) {
    var node = qs('.step[data-step-id="' + cssEscape(step.id) + '"]');
    if (!node) return;
    var canInPlace = !!node.querySelector('[data-leg-id]') && !!step.leg;
    if (!canInPlace) { swapNode(step); return; }
    var title = node.querySelector('.step__title');
    if (title) title.textContent = step.title;
    var body = node.querySelector('.step__body');
    if (body && step.body) body.textContent = step.body;
    var meta = node.querySelector('.step__meta');
    if (meta && step.meta) meta.textContent = step.meta;
    var leg = node.querySelector('[data-leg-id]');
    if (leg && step.leg) {
      var path = leg.querySelector('.leg__path');
      if (path) {
        path.innerHTML = '<b>' + esc(step.leg.from.name) + '</b>'
          + '<span class="arrow" aria-hidden="true">→</span><b>' + esc(step.leg.to.name) + '</b>';
      }
      var detail = leg.querySelector('[data-leg-detail]');
      if (detail) detail.textContent = [step.leg.route, step.leg.fare].filter(Boolean).join(' · ');
      var mode = leg.querySelector('[data-leg-mode]');
      if (mode) mode.textContent = MODE_LABEL[step.leg.mode] || '이동';
      var eta = leg.querySelector('[data-leg-status-text]');
      if (eta) eta.textContent = '예상 ' + step.leg.expectedMin + '분';
    }
    decorate();
  }

  function swapNode(step) {
    var c = controller();
    if (!c || !window.TripLive.renderTimeline) return;
    var holder = document.createElement('div');
    window.TripLive.renderTimeline(c.plan, holder);
    var fresh = holder.querySelector('[data-step-id="' + cssEscape(step.id) + '"]');
    var old = qs('.step[data-step-id="' + cssEscape(step.id) + '"]');
    if (fresh && old && old.parentNode) {
      old.parentNode.replaceChild(fresh, old);
      decorate();
    }
  }

  /* ---------------- 시간 재계산 ---------------- */
  function shiftAfter(step, delta) {
    if (!delta) return;
    var loc = locate(step);
    if (!loc) return;
    for (var i = loc.index + 1; i < loc.day.steps.length; i++) {
      var s = loc.day.steps[i];
      if (s.done) continue;
      var t = toMin(s.time);
      if (t == null) continue;
      s.time = toHHMM(t + delta);
    }
    var c = controller();
    if (c && c.sync) c.sync();
  }

  function logChange(step, type, reason, options) {
    var opts = options || {};
    data.changes.push({
      id: 'ch-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 4),
      at: Date.now(),
      stepId: step.id,
      title: step.title,
      type: type,
      reason: reason || '',
      deltaMin: opts.deltaMin || 0,
      snapshot: opts.snapshot || null
    });
    data.changes = data.changes.slice(-MAX_CHANGES);
    save();
  }

  function snapshotOf(step) {
    return {
      title: step.title,
      body: step.body,
      tips: clone(step.tips || []),
      meta: step.meta,
      place: clone(step.place || null),
      leg: clone(step.leg || null),
      time: step.time,
      status: step.status || '',
      done: !!step.done,
      checkedAt: step.checkedAt || null
    };
  }

  function restore(step, snap) {
    step.title = snap.title;
    step.body = snap.body;
    step.tips = snap.tips || [];
    step.meta = snap.meta;
    step.place = snap.place;
    step.leg = snap.leg;
    step.time = snap.time;
    step.status = snap.status || '';
    step.done = !!snap.done;
    step.checkedAt = snap.checkedAt || null;
    var e = data.entries[step.id];
    if (e) {
      if (step.status) e.status = step.status; else delete e.status;
      if (step.checkedAt) e.checkedAt = step.checkedAt;
    }
  }

  function legFrom(step) {
    if (step.leg && step.leg.from && step.leg.from.lat != null) {
      return { name: step.leg.from.name, lat: Number(step.leg.from.lat), lng: Number(step.leg.from.lng) };
    }
    if (step.place && step.place.lat != null) {
      return { name: step.place.name, lat: step.place.lat, lng: step.place.lng };
    }
    var near = window.TripNearby && window.TripNearby.state;
    if (near && near.anchor) {
      return { name: near.anchor.source === 'gps' ? '내 위치' : near.anchor.label.replace(' 기준', ''), lat: near.anchor.lat, lng: near.anchor.lng };
    }
    return null;
  }

  /* ---------------- 대체·건너뛰기·지연 ---------------- */
  function swapWith(step, place) {
    var c = controller();
    if (!c || !place) return;
    var from = legFrom(step);
    if (!from) { toast('출발 지점을 알 수 없어 교체할 수 없습니다', 'warn'); return; }
    var est = (window.TripNearby && window.TripNearby.estimate)
      ? window.TripNearby.estimate(from, { lat: place.lat, lng: place.lng })
      : { km: 0, min: 15, mode: 'walk', label: '' };
    var oldTravel = (step.leg && step.leg.expectedMin) || 0;
    var oldStay = stepStay(step);
    var newStay = place.stayMin || 45;
    var snapshot = snapshotOf(step);
    var issueLabel = (state.issue && window.TripNearby && window.TripNearby.issues[state.issue])
      ? window.TripNearby.issues[state.issue].label : '일정 변경';

    step.title = place.name;
    step.body = place.why || '';
    step.tips = place.tip ? [place.tip] : [];
    step.meta = place.kind + ' · ' + place.area + ' · 약 ' + newStay + '분';
    step.place = { name: place.name, lat: place.lat, lng: place.lng };
    step.leg = {
      from: from,
      to: { name: place.name, lat: place.lat, lng: place.lng },
      mode: est.mode,
      route: (est.mode === 'walk' ? '도보 약 ' : '버스·지하철 약 ') + est.min + '분 · ' + est.label,
      expectedMin: est.min,
      fare: ''
    };
    step.status = 'replaced';
    step.done = false;
    var e = entry(step);
    e.status = 'replaced';

    var delta = Math.round((est.min - oldTravel) + (newStay - oldStay));
    shiftAfter(step, delta);
    logChange(step, 'replaced', issueLabel + ' → ' + place.name, { deltaMin: delta, snapshot: snapshot });
    updateNode(step);
    c.sync();
    decorate();
    closeSheet();
    toast(place.name + '으로 교체 · 이후 일정 ' + (delta >= 0 ? '+' : '') + delta + '분');
    if (window.TripField.onChange) window.TripField.onChange();
  }

  function skipStep(step) {
    var c = controller();
    if (!c) return;
    var travel = (step.leg && step.leg.expectedMin) || 0;
    var stay = stepStay(step);
    var delta = -Math.max(10, Math.round(travel + stay));
    var snapshot = snapshotOf(step);
    var issueLabel = (state.issue && window.TripNearby && window.TripNearby.issues[state.issue])
      ? window.TripNearby.issues[state.issue].label : '일정 변경';

    step.done = true;
    step.status = 'skipped';
    step.checkedAt = Date.now();
    var e = entry(step);
    e.status = 'skipped';
    e.checkedAt = step.checkedAt;

    shiftAfter(step, delta);
    logChange(step, 'skipped', issueLabel, { deltaMin: delta, snapshot: snapshot });
    c.sync();
    decorate();
    closeSheet();
    toast('일정을 건너뛰었습니다 · 이후 ' + delta + '분');
    if (window.TripField.onChange) window.TripField.onChange();
  }

  function delayStep(step, minutes) {
    var c = controller();
    if (!c || !minutes) return;
    var t = toMin(step.time);
    if (t == null) return;
    var snapshot = snapshotOf(step);
    var issueLabel = (state.issue && window.TripNearby && window.TripNearby.issues[state.issue])
      ? window.TripNearby.issues[state.issue].label : '시각 조정';
    step.time = toHHMM(t + minutes);
    step.status = 'changed';
    var e = entry(step);
    e.status = 'changed';
    e.time = step.time;
    shiftAfter(step, minutes);
    logChange(step, 'time', issueLabel + ' · ' + (minutes > 0 ? '+' : '') + minutes + '분', { deltaMin: minutes, snapshot: snapshot });
    c.sync();
    decorate();
    toast('출발 ' + step.time + '으로 옮겼습니다 · 이후 ' + (minutes > 0 ? '+' : '') + minutes + '분');
    if (window.TripField.onChange) window.TripField.onChange();
  }

  function setTime(step, hhmm) {
    var t = toMin(hhmm);
    if (t == null) { toast('시각을 확인해 주세요', 'warn'); return; }
    var cur = toMin(step.time);
    if (cur == null) { step.time = toHHMM(t); return; }
    delayStep(step, t - cur);
  }

  function undoChange(changeId) {
    var index = -1;
    data.changes.forEach(function (ch, i) { if (ch.id === changeId) index = i; });
    if (index < 0) return;
    var ch = data.changes[index];
    if (!ch.snapshot) { toast('이 기록은 되돌릴 수 없습니다', 'warn'); return; }
    var step = findStep(ch.stepId);
    if (!step) { toast('단계를 찾을 수 없습니다', 'warn'); return; }
    restore(step, ch.snapshot);
    shiftAfter(step, -(ch.deltaMin || 0));
    data.changes.splice(index, 1);
    var e = data.entries[step.id];
    if (e && ch.type === 'skipped') { delete e.checkedAt; delete e.status; }
    if (e && !step.status) delete e.status;
    save();
    updateNode(step);
    var c = controller();
    if (c && c.sync) c.sync();
    decorate();
    renderRecord();
    toast('변경을 되돌렸습니다');
    if (window.TripField.onChange) window.TripField.onChange();
  }

  /* ---------------- 기록 시트 ---------------- */
  function renderRecord() {
    if (!refs.recordBody || !state.step) return;
    var step = state.step;
    var loc = locate(step);
    var dayLabel = loc ? loc.day.label : '';
    var e = data.entries[step.id] || {};
    var stamp = step.checkedAt ? hhmmOf(step.checkedAt) + ' 체크인' : '아직 체크인 없음';
    var changes = data.changes.filter(function (ch) { return ch.stepId === step.id; }).slice().reverse();

    var html = '<p class="fieldmeta">' + esc(dayLabel) + ' ' + esc(step.time) + ' · ' + esc(step.title) + '</p>';
    html += '<section class="fieldblock">'
      + '<h3 class="fieldblock__h">상태 <span>' + esc(stamp) + '</span></h3>'
      + '<div class="fieldbtns">'
      + '<button type="button" class="fieldbtn fieldbtn--solid" data-field-done aria-pressed="' + (step.done ? 'true' : 'false') + '">'
      + (step.done ? (step.status === 'skipped' ? '건너뜀 취소' : '체크인 취소') : '도착 · 완료로 기록') + '</button>'
      + (step.status ? '<button type="button" class="fieldbtn" data-field-clear>상태 지우기</button>' : '')
      + '</div></section>';

    html += '<section class="fieldblock">'
      + '<h3 class="fieldblock__h">실제 소요</h3>'
      + '<div class="fieldchips">'
      + [10, 20, 30, 45, 60].map(function (min) {
          return '<button type="button" class="fieldchip" data-field-actual="' + min + '" aria-pressed="'
            + (String(step.actualMin) === String(min) ? 'true' : 'false') + '">' + min + '분</button>';
        }).join('')
      + '<label class="fieldinline"><span>직접</span><input type="number" min="1" max="600" step="5" inputmode="numeric" data-field-actual-input value="'
      + (step.actualMin != null ? step.actualMin : '') + '"><i>분</i></label>'
      + (step.actualMin != null ? '<button type="button" class="fieldbtn" data-field-actual="off">지우기</button>' : '')
      + '</div></section>';

    html += '<section class="fieldblock">'
      + '<h3 class="fieldblock__h">한줄 기록</h3>'
      + '<textarea class="fieldnote" data-field-memo rows="2" maxlength="120" placeholder="예: 대기 20분, 커피 맛있음 · 다음엔 창가 자리">'
      + esc(step.note || '') + '</textarea>'
      + '<div class="fieldbtns"><button type="button" class="fieldbtn fieldbtn--solid" data-field-memosave>메모 저장</button>'
      + '<span class="fieldhint">저장한 기록은 이 브라우저에만 남습니다</span></div></section>';

    html += '<section class="fieldblock">'
      + '<h3 class="fieldblock__h">사진 · 영상 <span data-media-count>' + (step.media || []).length + '</span></h3>'
      + '<label class="mediaadd">'
      + '<span class="mediaadd__ico" aria-hidden="true">＋</span><span>사진 · 영상 추가</span>'
      + '<input type="file" accept="image/*,video/*" multiple data-field-media>'
      + '</label>'
      + '<div class="mediagrid" data-media-grid>' + mediaTiles(step) + '</div>'
      + '<p class="fieldhint">데모 모드에서는 이 브라우저에만 보관합니다(작은 사진은 새로고침해도 남습니다). Supabase 저장소를 연결하면 사진·영상이 클라우드에 올라가 여행기와 여행북에 함께 담깁니다.</p>'
      + '</section>';

    html += '<section class="fieldblock">'
      + '<h3 class="fieldblock__h">출발 시각</h3>'
      + '<div class="fieldbtns">'
      + '<input class="fieldtime" type="time" data-field-timetime value="' + esc(step.time) + '">'
      + '<button type="button" class="fieldbtn fieldbtn--solid" data-field-timesave>이 시각으로</button>'
      + '</div>'
      + '<p class="fieldhint">바꾸면 이후 단계 출발 시각이 함께 밀리거나 당겨집니다.</p></section>';

    html += '<section class="fieldblock">'
      + '<h3 class="fieldblock__h">이 단계 변경 이력 <span>' + changes.length + '</span></h3>'
      + (changes.length
        ? '<ul class="changelist">' + changes.map(function (ch) {
            return '<li class="changeitem">'
              + '<p class="changeitem__when">' + esc(hhmmOf(ch.at)) + ' · ' + esc(changeTypeLabel(ch.type)) + '</p>'
              + '<p class="changeitem__what">' + esc(ch.reason || '') + '</p>'
              + '<div class="changeitem__acts">'
              + '<button type="button" class="fieldbtn" data-change-undo="' + esc(ch.id) + '">되돌리기</button>'
              + '</div></li>';
          }).join('') + '</ul>'
        : '<p class="fieldempty">아직 변경 기록이 없습니다.</p>')
      + '</section>';

    html += '<section class="fieldblock">'
      + '<h3 class="fieldblock__h">기록 내보내기</h3>'
      + '<div class="fieldbtns">'
      + '<button type="button" class="fieldbtn fieldbtn--solid" data-field-export>JSON 내려받기</button>'
      + '<button type="button" class="fieldbtn" data-field-copy>요약 복사</button>'
      + '<button type="button" class="fieldbtn fieldbtn--book" data-book-preview>여행북 미리보기</button>'
      + '</div>'
      + '<p class="fieldhint">기록한 일정·사진을 책처럼 엮어 인쇄하거나 PDF로 저장할 수 있습니다.</p></section>';

    refs.recordBody.innerHTML = html;
    if (refs.recordMeta) refs.recordMeta.textContent = dayLabel + ' · 현장 기록';
  }

  function changeTypeLabel(type) {
    if (type === 'replaced') return '대체';
    if (type === 'skipped') return '건너뜀';
    if (type === 'time') return '시각 변경';
    return '변경';
  }

  function openRecord(stepId) {
    var c = controller();
    if (!c) { toast('이동 모드에서만 기록할 수 있습니다', 'warn'); return; }
    var step = stepId ? findStep(stepId) : (c.current() && c.current().step);
    if (!step) { toast('기록할 일정이 없습니다'); return; }
    state.step = step;
    renderRecord();
    openSheet('record');
  }

  /* ---------------- 이슈 시트 ---------------- */
  function renderIssue() {
    if (!refs.issueBody || !state.step) return;
    var step = state.step;
    var loc = locate(step);
    var dayLabel = loc ? loc.day.label : '';
    var issues = (window.TripNearby && window.TripNearby.issues) || {};
    var keys = Object.keys(issues);

    var html = '<p class="fieldmeta">' + esc(dayLabel) + ' ' + esc(step.time) + ' · ' + esc(step.title) + '</p>';
    html += '<div class="issuechips">' + keys.map(function (key) {
      return '<button type="button" class="fieldchip fieldchip--issue" data-issue="' + esc(key) + '" aria-pressed="'
        + (state.issue === key ? 'true' : 'false') + '">' + esc(issues[key].label) + '</button>';
    }).join('') + '</div>';

    if (!state.issue) {
      html += '<p class="fieldhint fieldhint--lead">어떤 문제인지 고르면 지금 위치·시간대에 맞는 대체 후보를 바로 보여 줍니다.</p>';
    } else {
      html += '<p class="fieldhint fieldhint--lead">' + esc(issues[state.issue].note) + '</p>';
      var rows = (window.TripNearby && window.TripNearby.recommendFor)
        ? window.TripNearby.recommendFor(state.issue, {
            excludeNames: [step.title],
            excludeIds: (step.place && step.place.id) ? [step.place.id] : []
          })
        : [];
      if (!rows.length) {
        html += '<p class="fieldempty">이 지역에서 맞는 대안을 찾지 못했습니다. 일정을 건너뛰거나 기준 위치를 바꿔 보세요.</p>';
      } else {
        html += '<ul class="altlist">' + rows.map(function (row) {
          var place = row.place;
          return '<li class="altpick">'
            + '<p class="altpick__top"><span>' + esc(place.kind) + ' · ' + esc(place.area) + '</span>'
            + '<span class="altpick__dist">' + esc(window.TripNearby.distLine(row.result)) + '</span></p>'
            + '<h4 class="altpick__name">' + esc(place.name) + '</h4>'
            + '<p class="altpick__why">' + esc(place.why) + '</p>'
            + '<p class="altpick__fit">' + esc(row.reason) + '</p>'
            + '<div class="altpick__acts">'
            + '<button type="button" class="fieldbtn fieldbtn--solid" data-alt-swap="' + esc(place.id) + '">이 대안으로 교체</button>'
            + '<button type="button" class="fieldbtn" data-alt-map="' + esc(place.id) + '">지도</button>'
            + '</div></li>';
        }).join('') + '</ul>';
      }
    }

    html += '<section class="fieldblock fieldblock--foot">'
      + '<h3 class="fieldblock__h">일정 자체를 바꾸기</h3>'
      + '<div class="fieldchips">'
      + [10, 20, 30].map(function (min) {
          return '<button type="button" class="fieldchip" data-issue-delay="' + min + '">+' + min + '분 미루기</button>';
        }).join('')
      + '</div>'
      + '<div class="fieldbtns"><button type="button" class="fieldbtn fieldbtn--danger" data-issue-skip>이 일정 건너뛰기</button></div>'
      + '</section>';

    refs.issueBody.innerHTML = html;
    if (refs.issueMeta) refs.issueMeta.textContent = dayLabel + ' · ' + (state.issue ? issues[state.issue].label : '이슈 선택');
  }

  function openIssue(stepId) {
    var c = controller();
    if (!c) { toast('이동 모드에서만 이슈를 처리할 수 있습니다', 'warn'); return; }
    var step = stepId ? findStep(stepId) : (c.current() && c.current().step);
    if (!step) { toast('대응할 일정이 없습니다'); return; }
    state.step = step;
    state.issue = null;
    renderIssue();
    openSheet('issue');
  }

  /* ---------------- 내보내기 ---------------- */
  function summaryText() {
    var plan = controller() && controller().plan;
    if (!plan) return '';
    var lines = [];
    lines.push('트립플로우 현장 기록 — ' + (plan.title || '플랜'));
    lines.push('내보낸 시각: ' + new Date().toLocaleString('ko-KR'));
    (plan.days || []).forEach(function (day, di) {
      lines.push('');
      lines.push('[' + (day.label || (di + 1) + '일차') + '] ' + (day.title || ''));
      (day.steps || []).forEach(function (step) {
        var bits = [step.time || '', step.title];
        if (step.status && STATUS[step.status]) bits.push('(' + STATUS[step.status].label + ')');
        if (step.checkedAt) bits.push('체크인 ' + hhmmOf(step.checkedAt));
        if (step.actualMin != null) bits.push('실제 ' + step.actualMin + '분');
        if (step.note) bits.push('"' + step.note + '"');
        lines.push(' - ' + bits.join(' · '));
      });
    });
    if (data.changes.length) {
      lines.push('');
      lines.push('[변경 이력]');
      data.changes.slice(-20).forEach(function (ch) {
        lines.push(' - ' + hhmmOf(ch.at) + ' ' + (ch.title || '') + ' · ' + changeTypeLabel(ch.type) + ' · ' + (ch.reason || ''));
      });
    }
    return lines.join('\n');
  }

  function exportJson() {
    var plan = controller() && controller().plan;
    if (!plan) return;
    var payload = {
      app: '트립플로우',
      kind: 'field-log',
      exportedAt: new Date().toISOString(),
      planId: plan.id,
      title: plan.title,
      area: plan.area,
      days: (plan.days || []).map(function (day) {
        return {
          label: day.label,
          title: day.title,
          steps: (day.steps || []).map(function (step) {
            return {
              id: step.id,
              time: step.time,
              title: step.title,
              type: step.type,
              status: step.status || 'planned',
              done: !!step.done,
              checkedAt: step.checkedAt ? new Date(step.checkedAt).toISOString() : null,
              actualMin: step.actualMin != null ? step.actualMin : null,
              note: step.note || '',
              media: (step.media || []).map(function (m) {
                return { name: m.name, type: m.type, size: m.size, at: new Date(m.at).toISOString(), embedded: !!m.url };
              }),
              place: step.place ? { name: step.place.name, lat: step.place.lat, lng: step.place.lng } : null,
              leg: step.leg ? {
                from: step.leg.from && step.leg.from.name,
                to: step.leg.to && step.leg.to.name,
                mode: step.leg.mode,
                expectedMin: step.leg.expectedMin
              } : null
            };
          })
        };
      }),
      changes: data.changes
    };
    var d = new Date();
    var name = 'tripflow-log-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()) + '.json';
    download(name, JSON.stringify(payload, null, 2), 'application/json');
    toast('현장 기록을 내려받았습니다 · ' + name);
  }

  function download(filename, text, mime) {
    try {
      var blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1500);
    } catch (e) { toast('내보내기에 실패했습니다', 'warn'); }
  }

  function copySummary() {
    var text = summaryText();
    var done = function () { toast('요약을 복사했습니다 · 여행기 붙여넣기에 쓰세요'); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text, done); });
    } else {
      fallbackCopy(text, done);
    }
  }
  function fallbackCopy(text, done) {
    var area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    document.body.appendChild(area);
    area.select();
    try { document.execCommand('copy'); done(); } catch (e) { toast('복사에 실패했습니다', 'warn'); }
    area.remove();
  }

  /* ---------------- 시트 열기 ---------------- */
  function openSheet(name) {
    if (window.TripUI) window.TripUI.openSheet(name, null);
    else {
      var layer = qs('[data-sheet-layer="' + name + '"]');
      if (layer) layer.setAttribute('data-open', 'true');
    }
  }
  function closeSheet() {
    if (window.TripUI) window.TripUI.closeSheets();
  }

  /* ---------------- 이벤트 ---------------- */
  function bind() {
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;

      var openBtn = t.closest('[data-field-open]');
      if (openBtn) { openRecord(openBtn.getAttribute('data-field-open')); return; }
      var issueBtn = t.closest('[data-issue-open]');
      if (issueBtn) { openIssue(issueBtn.getAttribute('data-issue-open')); return; }
      if (t.closest('[data-live-issue]')) { openIssue(null); return; }
      if (t.closest('[data-live-field]')) { openRecord(null); return; }

      var issueChip = t.closest('[data-issue]');
      if (issueChip) {
        state.issue = issueChip.getAttribute('data-issue');
        renderIssue();
        return;
      }
      var swapBtn = t.closest('[data-alt-swap]');
      if (swapBtn) {
        var placeId = swapBtn.getAttribute('data-alt-swap');
        var rows = (window.TripNearby && window.TripNearby.recommendFor)
          ? window.TripNearby.recommendFor(state.issue || 'wait', { excludeNames: state.step ? [state.step.title] : [] })
          : [];
        var picked = null;
        rows.forEach(function (row) { if (row.place.id === placeId) picked = row.place; });
        if (picked && state.step) swapWith(state.step, picked);
        return;
      }
      var mapBtn = t.closest('[data-alt-map]');
      if (mapBtn) {
        if (window.TripNearby && window.TripNearby.focus) window.TripNearby.focus(mapBtn.getAttribute('data-alt-map'), false);
        closeSheet();
        return;
      }
      var skipBtn = t.closest('[data-issue-skip]');
      if (skipBtn) { if (state.step) skipStep(state.step); return; }
      var delayBtn = t.closest('[data-issue-delay]');
      if (delayBtn) {
        if (state.step) {
          delayStep(state.step, Number(delayBtn.getAttribute('data-issue-delay')) || 0);
          renderIssue();
        }
        return;
      }

      // 기록 시트
      if (t.closest('[data-field-done]')) {
        if (!state.step) return;
        var c = controller();
        if (c && c.markDone) c.markDone(state.step.id);
        renderRecord();
        if (window.TripLive && window.TripLive.onChange) window.TripLive.onChange(controller().plan);
        return;
      }
      if (t.closest('[data-field-clear]')) {
        if (!state.step) return;
        state.step.status = '';
        var e = entry(state.step);
        delete e.status;
        save();
        decorate();
        renderRecord();
        toast('상태 표시를 지웠습니다');
        return;
      }
      var actualBtn = t.closest('[data-field-actual]');
      if (actualBtn) {
        if (!state.step) return;
        var value = actualBtn.getAttribute('data-field-actual');
        var ae = entry(state.step);
        if (value === 'off') {
          state.step.actualMin = null;
          delete ae.actualMin;
        } else {
          state.step.actualMin = Number(value) || null;
          ae.actualMin = state.step.actualMin;
        }
        save();
        decorate();
        renderRecord();
        return;
      }
      if (t.closest('[data-field-memosave]')) {
        if (!state.step || !refs.recordBody) return;
        var memo = refs.recordBody.querySelector('[data-field-memo]');
        state.step.note = memo ? memo.value.trim() : '';
        var me = entry(state.step);
        if (state.step.note) me.note = state.step.note; else delete me.note;
        save();
        decorate();
        toast(state.step.note ? '메모를 저장했습니다' : '메모를 지웠습니다');
        return;
      }
      if (t.closest('[data-field-timesave]')) {
        if (!state.step || !refs.recordBody) return;
        var timeInput = refs.recordBody.querySelector('[data-field-timetime]');
        setTime(state.step, timeInput ? timeInput.value : '');
        renderRecord();
        return;
      }
      if (t.closest('[data-field-export]')) { exportJson(); return; }
      if (t.closest('[data-field-copy]')) { copySummary(); return; }
      if (t.closest('[data-book-preview]')) {
        if (window.TripBook) window.TripBook.open(controller() && controller().plan);
        return;
      }
      var mediaDel = t.closest('[data-media-remove]');
      if (mediaDel) { removeMedia(state.step, mediaDel.getAttribute('data-media-remove')); return; }
      var undoBtn = t.closest('[data-change-undo]');
      if (undoBtn) { undoChange(undoBtn.getAttribute('data-change-undo')); return; }
    });

    // 사진 · 영상 담기
    document.addEventListener('change', function (e) {
      var input = e.target && e.target.closest ? e.target.closest('[data-field-media]') : null;
      if (!input || !state.step) return;
      attachMedia(state.step, input.files);
      input.value = '';
    });

    // 직접 입력한 실제 소요(분)
    document.addEventListener('change', function (e) {
      var t = e.target;
      if (!t || !t.hasAttribute || !t.hasAttribute('data-field-actual-input')) return;
      if (!state.step) return;
      var value = Number(t.value);
      var ae = entry(state.step);
      if (!value || value <= 0) { state.step.actualMin = null; delete ae.actualMin; }
      else { state.step.actualMin = Math.min(600, Math.round(value)); ae.actualMin = state.step.actualMin; }
      save();
      decorate();
      renderRecord();
    });
  }

  /* ---------------- 마운트 ---------------- */
  function mount() {
    if (!qs('[data-timeline]') && !qs('.step[data-step-id]')) return false;
    refs.recordLayer = qs('[data-sheet-layer="record"]');
    refs.issueLayer = qs('[data-sheet-layer="issue"]');
    if (!refs.recordLayer || !refs.issueLayer) return false;
    refs.recordBody = refs.recordLayer.querySelector('[data-record-body]');
    refs.recordMeta = refs.recordLayer.querySelector('[data-record-sub]');
    refs.issueBody = refs.issueLayer.querySelector('[data-issue-body]');
    refs.issueMeta = refs.issueLayer.querySelector('[data-issue-sub]');

    load();
    hookController();
    applyToPlan();
    decorate();
    bind();

    qsa('[data-live-field], [data-live-issue]').forEach(function (btn) { btn.hidden = false; });
    return true;
  }

  window.TripField = {
    mount: mount,
    openRecord: openRecord,
    openIssue: openIssue,
    decorate: decorate,
    summary: summaryText,
    exportJson: exportJson,
    entries: function () { return data.entries; },
    changes: function () { return data.changes.slice(); },
    state: state
  };

  var bootTries = 0;
  function boot() {
    if (!controller()) {
      bootTries++;
      if (bootTries > 40) return;
      setTimeout(boot, 120);
      return;
    }
    mount();
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
