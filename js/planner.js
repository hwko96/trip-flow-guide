/*!
 * planner.js — 웹 플랜 작성 스튜디오 (>=768px) · 모바일 라이브 컴패니언 (<768px)
 *  - 왼쪽: 제목·지역·테마·일차 선택, 단계/구간 편집(추가·수정·순서·삭제)
 *  - 오른쪽: Leaflet 지도에 마커·경로가 즉시 반영, 실시간 요약
 *  - 저장(localStorage) · 모바일 공유 링크(#plan=) · build.py 스키마 JSON 내보내기
 */
(function () {
  'use strict';

  var STORE_KEY = 'tripflow_custom_plans';
  var CURRENT_KEY = 'tripflow_plan_current';
  var MODES = [
    ['bus', '버스'], ['subway', '지하철'], ['train', '철도'], ['tram', '열차'],
    ['ferry', '여객선'], ['walk', '도보'], ['car', '자동차'], ['bike', '자전거'], ['flight', '항공'], ['mixed', '환승']
  ];
  var TYPES = ['이동', '스팟', '식사', '숙소', '출발'];

  var root = document.querySelector('[data-studio]');
  var guidesEl = document.getElementById('planner-guides');
  var guides = [];
  if (guidesEl) {
    try { guides = JSON.parse(guidesEl.textContent); } catch (e) { guides = []; }
  }

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function uid(prefix) { return (prefix || 'id') + '-' + Math.random().toString(36).slice(2, 8); }
  function today() { return new Date().toISOString().slice(0, 10); }
  function toMin(t) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(t || ''));
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  }
  function hhmm(min) {
    var m = ((Math.round(min) % 1440) + 1440) % 1440;
    return (m / 60 < 10 ? '0' : '') + Math.floor(m / 60) + ':' + (m % 60 < 10 ? '0' : '') + (m % 60);
  }
  function b64url(text) {
    var bytes = new TextEncoder().encode(text);
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function fromB64url(code) {
    var base = code.replace(/-/g, '+').replace(/_/g, '/');
    while (base.length % 4) base += '=';
    var bin = atob(base);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  function haversine(a, b) {
    if (!a || !b || a.lat == null || b.lat == null) return 0;
    var R = 6371, rad = Math.PI / 180;
    var dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
    var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
  }

  /* ---------------- 플랜 모델 ---------------- */
  function blankPlan() {
    return {
      v: 1, id: 'plan-' + Date.now(), title: '새 여행 플랜', shortTitle: '새 플랜',
      region: 'domestic', regionLabel: '국내', area: '', city: '',
      themes: ['대중교통'], days: [{ id: 'day1', label: '1일차', title: '첫째 날', steps: [] }]
    };
  }

  function planFromGuide(guide) {
    if (!window.TripLive) return blankPlan();
    var plan = window.TripLive.buildPlanFromGuide(guide);
    plan.id = 'plan-' + Date.now();
    return plan;
  }

  function currentDay(state) {
    return state.plan.days[state.day] || state.plan.days[0];
  }

  function dayTransit(day) {
    return (day.steps || []).reduce(function (sum, step) {
      var leg = step.leg;
      return sum + (leg && leg.expectedMin ? leg.expectedMin : 0);
    }, 0);
  }
  function dayDistance(day) {
    var sum = 0;
    (day.steps || []).forEach(function (step) {
      if (step.leg && step.leg.from && step.leg.to) {
        sum += haversine({ lat: +step.leg.from.lat, lng: +step.leg.from.lng },
                         { lat: +step.leg.to.lat, lng: +step.leg.to.lng });
      }
    });
    return sum;
  }

  /* ---------------- 저장 ---------------- */
  function readStore() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function writeStore(store) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); return true; } catch (e) { return false; }
  }
  function savePlan(plan) {
    var store = readStore();
    store[plan.id] = { title: plan.title, updatedAt: new Date().toISOString(), plan: plan };
    var ok = writeStore(store);
    try { localStorage.setItem(CURRENT_KEY, plan.id); } catch (e) { /* 무시 */ }
    return ok;
  }

  /* ---------------- 코드 ---------------- */
  function encodePlan(plan) {
    var slim = {
      v: 1, title: plan.title, shortTitle: plan.shortTitle, region: plan.region,
      regionLabel: plan.regionLabel, area: plan.area, city: plan.city, themes: plan.themes,
      days: plan.days.map(function (day) {
        return {
          id: day.id, label: day.label, title: day.title,
          steps: day.steps.map(function (step) {
            return {
              id: step.id, time: step.time, type: step.type, title: step.title,
              body: step.body, meta: step.meta, tips: step.tips,
              place: step.place || undefined, leg: step.leg || undefined
            };
          })
        };
      })
    };
    return b64url(JSON.stringify(slim));
  }

  function decodePlan(code) {
    try {
      var plan = JSON.parse(fromB64url(code));
      if (!plan || !plan.days) return null;
      plan.v = 1;
      plan.id = 'plan-' + Date.now();
      plan.days.forEach(function (day, di) {
        day.id = day.id || ('day' + (di + 1));
        (day.steps || []).forEach(function (step, si) {
          step.id = step.id || (day.id + '-s' + (si + 1));
          step.done = false;
          step.altIndex = null;
        });
      });
      return plan;
    } catch (e) { return null; }
  }

  /* ---------------- 상태 ---------------- */
  var state = {
    plan: blankPlan(),
    day: 0,
    selected: null,
    live: null,
    pickTarget: null
  };

  var $ = function (sel, el) { return (el || document).querySelector(sel); };
  var $$ = function (sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); };

  /* ---------------- 에디터 ---------------- */
  function modeOptions(selected) {
    return MODES.map(function (m) {
      return '<option value="' + m[0] + '"' + (m[0] === selected ? ' selected' : '') + '>' + m[1] + '</option>';
    }).join('');
  }
  function typeOptions(selected) {
    return TYPES.map(function (t) {
      return '<option value="' + esc(t) + '"' + (t === selected ? ' selected' : '') + '>' + esc(t) + '</option>';
    }).join('');
  }

  function stepCard(step, si) {
    var leg = step.leg;
    var hasPoint = !!(step.place && step.place.lat != null);
    return '<li class="pstep' + (state.selected === step.id ? ' is-selected' : '') + '" data-pstep="' + esc(step.id) + '">'
      + '<div class="pstep__head">'
      + '<span class="pstep__num">' + (si + 1) + '</span>'
      + '<input class="pstep__time" type="text" inputmode="numeric" value="' + esc(step.time) + '" data-field="time" aria-label="시각 (예: 09:40)" placeholder="09:40">'
      + '<select class="pstep__type" data-field="type" aria-label="종류">' + typeOptions(step.type) + '</select>'
      + '<div class="pstep__tools">'
      + '<button type="button" data-move="-1" aria-label="위로">↑</button>'
      + '<button type="button" data-move="1" aria-label="아래로">↓</button>'
      + '<button type="button" data-pick="' + esc(step.id) + '" aria-label="지도에서 위치 찍기">지도</button>'
      + '<button type="button" data-remove aria-label="삭제">✕</button>'
      + '</div></div>'
      + '<input class="pstep__title" type="text" value="' + esc(step.title) + '" data-field="step.title" placeholder="무엇을 하나요?">'
      + '<input class="pstep__tip" type="text" value="' + esc((step.tips && step.tips[0]) || '') + '" data-field="tip" placeholder="한 줄 팁 (선택)">'
      + (leg
        ? '<div class="pstep__leg">'
          + '<div class="prow"><label>수단<select data-field="leg.mode">' + modeOptions(leg.mode) + '</select></label>'
          + '<label>소요(분)<input type="number" min="0" max="600" value="' + (leg.expectedMin != null ? leg.expectedMin : '') + '" data-field="leg.expectedMin"></label></div>'
          + '<label class="pfull">노선<input type="text" value="' + esc(leg.route || '') + '" data-field="leg.route" placeholder="급행 101번"></label>'
          + '<div class="prow"><label>출발지<input type="text" value="' + esc(leg.from.name) + '" data-field="leg.from.name"></label>'
          + '<label class="pcoords">위도<input type="number" step="0.0001" value="' + esc(leg.from.lat) + '" data-field="leg.from.lat" aria-label="출발지 위도"></label>'
          + '<label class="pcoords">경도<input type="number" step="0.0001" value="' + esc(leg.from.lng) + '" data-field="leg.from.lng" aria-label="출발지 경도"></label></div>'
          + '<div class="prow"><label>도착지<input type="text" value="' + esc(leg.to.name) + '" data-field="leg.to.name"></label>'
          + '<label class="pcoords">위도<input type="number" step="0.0001" value="' + esc(leg.to.lat) + '" data-field="leg.to.lat" aria-label="도착지 위도"></label>'
          + '<label class="pcoords">경도<input type="number" step="0.0001" value="' + esc(leg.to.lng) + '" data-field="leg.to.lng" aria-label="도착지 경도"></label></div>'
          + '</div>'
        : '<div class="pstep__place">'
          + '<div class="prow"><label>장소<input type="text" value="' + esc((step.place && step.place.name) || step.title) + '" data-field="place.name"></label>'
          + '<label class="pcoords">체류(분)<input type="number" min="0" max="600" value="' + (step.stayMin != null ? step.stayMin : '') + '" data-field="stayMin"></label></div>'
          + '<label class="pcoords">위도<input type="number" step="0.0001" value="' + esc((step.place && step.place.lat) != null ? step.place.lat : '') + '" data-field="place.lat" aria-label="위도"></label>'
          + '<label class="pcoords">경도<input type="number" step="0.0001" value="' + esc((step.place && step.place.lng) != null ? step.place.lng : '') + '" data-field="place.lng" aria-label="경도"></label>'
          + (hasPoint ? '' : '<span class="pstep__hint">좌표를 넣거나 ‘지도’로 찍으면 경로 지도에 표시됩니다</span>')
          + '</div>')
      + '</li>';
  }

  function renderEditor() {
    var plan = state.plan;
    var day = currentDay(state);
    var editor = $('[data-editor]');
    if (!editor) return;

    var dayTabs = plan.days.map(function (d, i) {
      return '<button type="button" class="pday' + (i === state.day ? ' is-active' : '') + '" data-day="' + i + '">' + esc(d.label) + '</button>';
    }).join('');

    var presets = guides.map(function (g) {
      return '<button type="button" class="btn btn--line btn--sm" data-preset="' + esc(g.slug) + '">' + esc(g.shortTitle) + ' 불러오기</button>';
    }).join('');

    editor.innerHTML = ''
      + '<div class="studio__head">'
      + '<p class="kicker">PLAN STUDIO<span>플랜 작성</span></p>'
      + '<h1 class="studio__title">일정을 짜고, 지도로 확인하세요</h1>'
      + '<p class="studio__sub">단계를 추가하면 오른쪽 지도에 경로가 바로 그려집니다. 완성한 플랜은 링크로 휴대폰에 넘기거나 JSON으로 내보낼 수 있습니다.</p>'
      + '</div>'
      + '<div class="studio__presets" role="group" aria-label="샘플 불러오기">' + presets
      + '<button type="button" class="btn btn--line btn--sm" data-preset="blank">빈 플랜 시작</button></div>'
      + '<section class="studio__form" aria-label="플랜 정보">'
      + '<label class="pfield"><span>플랜 제목</span><input type="text" value="' + esc(plan.title) + '" data-field="title"></label>'
      + '<div class="prow">'
      + '<label class="pfield"><span>지역</span><select data-field="regionLabel"><option value="국내"' + (plan.regionLabel === '국내' ? ' selected' : '') + '>국내</option><option value="해외"' + (plan.regionLabel === '해외' ? ' selected' : '') + '>해외</option></select></label>'
      + '<label class="pfield"><span>지역명</span><input type="text" value="' + esc(plan.area) + '" data-field="area" placeholder="제주 동부"></label>'
      + '<label class="pfield"><span>테마</span><input type="text" value="' + esc((plan.themes || []).join(', ')) + '" data-field="themes" placeholder="대중교통, 자연"></label>'
      + '</div></section>'
      + '<section class="studio__days" aria-label="일차">'
      + '<div class="studio__days-head"><h2>일차</h2>'
      + '<div class="studio__days-tabs">' + dayTabs + '<button type="button" class="pday pday--add" data-addday>+ 일차</button></div></div>'
      + '<label class="pfield"><span>' + esc(day.label) + ' 제목</span><input type="text" value="' + esc(day.title) + '" data-field="day.title"></label>'
      + '</section>'
      + '<section class="studio__steps" aria-label="단계 편집">'
      + '<div class="studio__steps-head"><h2>' + esc(day.label) + ' 단계 <small>(' + day.steps.length + ')</small></h2>'
      + '<div class="studio__steps-acts">'
      + '<button type="button" class="btn btn--line btn--sm" data-addstep="place">+ 스팟</button>'
      + '<button type="button" class="btn btn--line btn--sm" data-addstep="leg">+ 이동 구간</button>'
      + '<button type="button" class="btn btn--line btn--sm" data-pick="new">지도에서 추가</button>'
      + '</div></div>'
      + '<ol class="psteps">' + day.steps.map(stepCard).join('') + '</ol>'
      + (day.steps.length ? '' : '<p class="studio__empty">아직 단계가 없습니다. 샘플을 불러오거나 스팟을 추가해 보세요.</p>')
      + '</section>'
      + '<section class="studio__publish" aria-label="저장과 내보내기">'
      + '<h2>공유 · 게시 · 내보내기</h2>'
      + '<div class="studio__publish-acts">'
      + '<button type="button" class="btn btn--solid" data-publishcommunity>커뮤니티에 게시하기</button>'
      + '<button type="button" class="btn btn--line" data-shareplan>모바일로 열기 (공유 링크)</button>'
      + '<button type="button" class="btn btn--line" data-exportjson>JSON 내보내기</button>'
      + '<button type="button" class="btn btn--line" data-copystore>localStorage에 저장</button>'
      + '</div>'
      + '<p class="studio__saved" data-saved-note></p>'
      + '<div class="studio__sharebox" data-sharebox hidden>'
      + '<p class="studio__sharelabel">이 링크를 휴대폰에서 열면 실시간 이동 모드로 바로 시작합니다.</p>'
      + '<input type="text" data-shareurl readonly aria-label="공유 링크">'
      + '<a class="btn btn--line btn--sm" data-shareopen href="#" target="_blank" rel="noopener">새 탭에서 열기</a>'
      + '</div></section>';
  }

  function renderSummary() {
    var plan = state.plan;
    var stops = 0, legs = 0, minutes = 0, km = 0;
    plan.days.forEach(function (day) {
      day.steps.forEach(function (step) {
        if (step.leg) { legs++; minutes += step.leg.expectedMin || 0; }
        else stops++;
      });
      km += dayDistance(day);
    });
    var box = $('[data-studio-summary]');
    if (box) {
      box.innerHTML = '<dl class="studio__stats">'
        + '<div><dt>일차</dt><dd>' + plan.days.length + '<span>일</span></dd></div>'
        + '<div><dt>스팟</dt><dd>' + stops + '<span>곳</span></dd></div>'
        + '<div><dt>이동 구간</dt><dd>' + legs + '<span>개</span></dd></div>'
        + '<div><dt>이동 시간</dt><dd>' + (minutes >= 60 ? Math.floor(minutes / 60) + '시간 ' : '') + (minutes % 60) + '<span>분</span></dd></div>'
        + '<div><dt>직선 거리</dt><dd>' + Math.round(km) + '<span>km</span></dd></div>'
        + '</dl>';
    }
    $$('[data-live-state]').forEach(function (el) {
      el.textContent = plan.title;
    });
  }

  function syncAll(options) {
    var opts = options || {};
    if (opts.editor !== false) renderEditor();
    renderSummary();
    if (state.live) {
      state.live.plan = state.plan;
      state.live.sync();
    }
    if (opts.save) {
      savePlan(state.plan);
      noteSaved();
    }
    if (opts.render) {
      var tl = $('[data-timeline]');
      if (tl && window.TripLive) window.TripLive.renderTimeline(state.plan, tl);
    }
  }

  function noteSaved(text) {
    var el = $('[data-saved-note]');
    if (!el) return;
    var stamp = new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
    el.textContent = text || ('저장됨 · ' + stamp);
  }

  /* ---------------- 편집 동작 ---------------- */
  function stepById(id) {
    var found = null;
    state.plan.days.forEach(function (day) {
      day.steps.forEach(function (step) { if (step.id === id) found = { step: step, day: day }; });
    });
    return found;
  }

  function parseTime(text) {
    var min = toMin(text);
    if (min == null) return null;
    return hhmm(min);
  }

  function setField(step, path, value) {
    var parts = path.split('.');
    var target = step;
    for (var i = 0; i < parts.length - 1; i++) {
      if (!target[parts[i]] || typeof target[parts[i]] !== 'object') target[parts[i]] = {};
      target = target[parts[i]];
    }
    var key = parts[parts.length - 1];
    if (key === 'lat' || key === 'lng' || key === 'expectedMin' || key === 'stayMin') {
      target[key] = value === '' ? null : Number(value);
    } else {
      target[key] = value;
    }
    if (path === 'place.name' && (!step.title || step.title === '지도에서 고른 지점')) step.title = value;
  }

  function addStep(kind, seed) {
    var day = currentDay(state);
    var last = day.steps[day.steps.length - 1];
    var base = last && toMin(last.time) != null ? toMin(last.time) + 60 : 9 * 60;
    var step = {
      id: uid('s'), time: hhmm(base), type: kind === 'leg' ? '이동' : '스팟',
      title: kind === 'leg' ? '새 이동 구간' : '새 지점', body: '', tips: [], done: false, altIndex: null
    };
    if (kind === 'leg') {
      var prev = last && (last.leg ? last.leg.to : last.place);
      step.leg = {
        from: prev && prev.lat != null ? { name: prev.name, lat: +prev.lat, lng: +prev.lng } : { name: '출발지', lat: null, lng: null },
        to: { name: '도착지', lat: null, lng: null },
        mode: 'bus', route: '', expectedMin: 20
      };
    } else {
      step.place = { name: seed && seed.name ? seed.name : '새 지점', lat: seed ? seed.lat : null, lng: seed ? seed.lng : null };
      if (seed) step.title = seed.name || step.title;
    }
    day.steps.push(step);
    state.selected = step.id;
    syncAll({ render: true, save: true });
    if (state.live && state.live.map) {
      if (step.leg) state.live.map.focusLeg(step.id);
      else if (step.place && step.place.lat != null) state.live.map.fitAll();
    }
    var card = document.querySelector('[data-pstep="' + step.id + '"]');
    if (card) card.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  function moveStep(stepId, delta) {
    var day = currentDay(state);
    var index = day.steps.findIndex(function (s) { return s.id === stepId; });
    if (index < 0) return;
    var next = index + delta;
    if (next < 0 || next >= day.steps.length) return;
    var tmp = day.steps[index];
    day.steps[index] = day.steps[next];
    day.steps[next] = tmp;
    syncAll({ render: true, save: true });
  }

  function removeStep(stepId) {
    var day = currentDay(state);
    day.steps = day.steps.filter(function (s) { return s.id !== stepId; });
    if (state.selected === stepId) state.selected = null;
    syncAll({ render: true, save: true });
  }

  function loadPreset(slug) {
    if (slug === 'blank') {
      state.plan = blankPlan();
      state.day = 0;
      state.selected = null;
      syncAll({ render: true, save: true });
      window.TripLive && window.TripLive.toast('빈 플랜을 열었습니다');
      return;
    }
    var guide = guides.filter(function (g) { return g.slug === slug; })[0];
    if (!guide) return;
    var plan = planFromGuide(guide);
    var imported = { v: 1 };
    Object.keys(plan).forEach(function (k) { imported[k] = plan[k]; });
    state.plan = imported;
    state.day = 0;
    state.selected = null;
    syncAll({ render: true, save: true });
    if (state.live && state.live.map) state.live.map.setDay('all');
    window.TripLive && window.TripLive.toast(guide.shortTitle + ' 샘플을 불러왔습니다');
  }

  /* ---------------- 내보내기 ---------------- */
  function slugify(text) {
    var base = String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    /* 한글 제목은 ASCII 로 남는 글자가 거의 없습니다. 그럴 땐 날짜 기반 슬러그로 */
    if (!base || !/[a-z]{4,}/.test(base)) {
      base = 'custom-plan-' + today().replace(/-/g, '');
    }
    return base.replace(/-$/, '');
  }

  function toGuide(plan) {
    var places = [];
    plan.days.forEach(function (day) {
      day.steps.forEach(function (step) {
        if (step.place && step.place.lat != null) {
          places.push({
            name: step.place.name || step.title,
            area: plan.area || '',
            why: step.body || step.title,
            lat: +step.place.lat,
            lng: +step.place.lng,
            styles: ['walk'],
            times: [toMin(step.time) != null && toMin(step.time) < 12 * 60 ? 'morning' : 'afternoon'],
            tip: (step.tips && step.tips[0]) || '',
            hours: '', cost: ''
          });
        }
      });
    });
    var seconds = [];
    plan.days.forEach(function (day) {
      (day.steps || []).forEach(function (step) {
        if (step.leg && step.leg.alt) seconds.push({ step: step, label: step.leg.alt.label || '대안 구간', note: step.leg.alt.note || '' });
      });
    });
    var totalMin = plan.days.reduce(function (sum, day) { return sum + dayTransit(day); }, 0);
    var totalKm = plan.days.reduce(function (sum, day) { return sum + dayDistance(day); }, 0);
    var guide = {
      slug: slugify(plan.title),
      title: plan.title,
      shortTitle: plan.shortTitle || plan.title.slice(0, 18),
      subtitle: plan.title + ' — 직접 만든 일정',
      region: plan.region || 'domestic',
      regionLabel: plan.regionLabel || '국내',
      area: plan.area || '미정',
      city: plan.city || plan.area || '미정',
      country: plan.regionLabel === '해외' ? '' : '대한민국',
      themes: (plan.themes && plan.themes.length ? plan.themes : ['대중교통']).slice(0, 3),
      styles: ['walk'],
      duration: plan.days.length + '일',
      budget: '미정',
      season: '연중',
      fit: '직접 만든 일정',
      updated: today(),
      cover: 'assets/cover-jeju.svg',
      coverAlt: plan.title + ' 경로를 그린 지도',
      summary: plan.days.map(function (day) { return day.label + ' ' + day.title; }).join(', ') + '로 이어지는 ' + plan.days.length + '일 일정입니다.',
      intro: [
        plan.title + '은(는) 트립플로우 플랜 스튜디오에서 만든 일정입니다.',
        '이동 ' + totalMin + '분, 직선거리 약 ' + Math.round(totalKm) + 'km입니다.'
      ],
      highlights: plan.days.map(function (day) { return day.label + ' · ' + day.title; }),
      stats: [
        { label: '총 이동', value: '약 ' + Math.round(totalKm) + 'km' },
        { label: '이동 시간', value: totalMin + '분' },
        { label: '이동 구간', value: plan.days.reduce(function (n, d) { return n + d.steps.filter(function (s) { return !!s.leg; }).length; }, 0) + '회' },
        { label: '일차', value: plan.days.length + '일' }
      ],
      days: plan.days.map(function (day) {
        return {
          id: day.id, label: day.label, title: day.title,
          summary: day.title + ' — ' + day.steps.length + '개 단계',
          steps: day.steps.map(function (step) {
            var out = {
              time: step.time, type: step.type, title: step.title,
              body: step.body || step.title,
              meta: step.meta || (step.stayMin ? '체류 ' + step.stayMin + '분' : '')
            };
            if (step.tips && step.tips.length) out.tips = step.tips;
            if (step.leg) {
              out.leg = {};
              ['from', 'to', 'mode', 'route', 'expectedMin', 'fare', 'alt'].forEach(function (k) {
                if (step.leg[k] != null) out.leg[k] = step.leg[k];
              });
            } else if (step.place) {
              out.place = step.place;
            }
            return out;
          })
        };
      }),
      spots: places,
      alternatives: seconds.map(function (alt) {
        return {
          styles: ['walk'],
          title: '플랜B · ' + alt.label,
          summary: alt.note || '현장 상황에 따라 바꿀 수 있는 대안입니다.',
          detail: alt.step.leg.from.name + ' → ' + (alt.step.leg.alt.to ? alt.step.leg.alt.to.name : alt.step.leg.to.name),
          extraMin: (alt.step.leg.alt.expectedMin || 0) - (alt.step.leg.expectedMin || 0),
          costNote: ''
        };
      }),
      checklist: ['교통카드', '보조배터리', '우산'],
      faq: [{
        q: plan.title + ' 일정은 어떻게 확인하나요?',
        a: '트립플로우 플랜 스튜디오에서 만든 일정으로, 이 페이지의 타임라인과 경로 지도에서 확인할 수 있습니다.'
      }],
      notes: ['이 가이드는 플랜 스튜디오에서 자동으로 만든 JSON을 그대로 사용했습니다.'],
      related: []
    };
    return guide;
  }

  function downloadJson() {
    var guide = toGuide(state.plan);
    if (!guide.spots.length) {
      window.TripLive && window.TripLive.toast('좌표가 있는 스팟을 하나 이상 추가해야 내보낼 수 있습니다', 'warn');
      return;
    }
    var blob = new Blob([JSON.stringify(guide, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = guide.slug + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    window.TripLive && window.TripLive.toast('data/guides/' + guide.slug + '.json 으로 저장했습니다');
  }

  function shareUrl() {
    var code = encodePlan(state.plan);
    var base = location.href.split('#')[0].replace(/planner\.html$/, 'live.html');
    return base + '#plan=' + code;
  }

  /* ---------------- 이벤트 ---------------- */
  function bindEditor() {
    var editor = $('[data-editor]');
    if (!editor) return;

    editor.addEventListener('click', function (e) {
      var t = e.target;
      if (!t.closest) return;

      var preset = t.closest('[data-preset]');
      if (preset) { loadPreset(preset.getAttribute('data-preset')); return; }

      var dayBtn = t.closest('[data-day]');
      if (dayBtn) {
        state.day = Number(dayBtn.getAttribute('data-day')) || 0;
        state.selected = null;
        syncAll({ render: true });
        if (state.live && state.live.map) state.live.map.setDay(String(state.day + 1));
        return;
      }
      if (t.closest('[data-addday]')) {
        var n = state.plan.days.length + 1;
        state.plan.days.push({ id: 'day' + Date.now().toString(36), label: n + '일차', title: n + '일차', steps: [] });
        state.day = state.plan.days.length - 1;
        syncAll({ render: true, render_timeline: true, save: true });
        renderTimelineMobile();
        return;
      }
      var add = t.closest('[data-addstep]');
      if (add) { addStep(add.getAttribute('data-addstep')); return; }

      var pick = t.closest('[data-pick]');
      if (pick) {
        startPick(pick.getAttribute('data-pick'));
        return;
      }
      var card = t.closest('[data-pstep]');
      if (card) {
        state.selected = card.getAttribute('data-pstep');
        $$('[data-pstep]', editor).forEach(function (el) { el.classList.toggle('is-selected', el.getAttribute('data-pstep') === state.selected); });
        /* 카드 머리(번호·시각)를 누를 때만 지도를 그 구간으로 이동 — 입력 중 화면이 튀지 않게 */
        var found = stepById(state.selected);
        var onHead = !!t.closest('.pstep__head') && !t.closest('input, select, button');
        if (onHead && found && state.live && state.live.map && found.step.leg && found.step.leg.from.lat != null) {
          state.live.map.focusLeg(found.step.id);
        }
      }
      var mv = t.closest('[data-move]');
      if (mv) { moveStep(mv.closest('[data-pstep]').getAttribute('data-pstep'), Number(mv.getAttribute('data-move'))); return; }
      var rm = t.closest('[data-remove]');
      if (rm) { removeStep(rm.closest('[data-pstep]').getAttribute('data-pstep')); return; }

      if (t.closest('[data-shareplan]')) {
        savePlan(state.plan);
        noteSaved('저장하고 링크를 만들었습니다');
        var url = shareUrl();
        var box = $('[data-sharebox]');
        if (box) {
          box.hidden = false;
          var input = $('[data-shareurl]', box);
          input.value = url;
          var open = $('[data-shareopen]', box);
          open.href = url;
          input.focus();
          input.select();
        }
        if (navigator.clipboard) {
          navigator.clipboard.writeText(url).then(function () {
            window.TripLive && window.TripLive.toast('공유 링크를 복사했습니다 · 휴대폰에서 열어 보세요');
          }, function () {
            window.TripLive && window.TripLive.toast('링크를 만들었습니다. 아래 주소를 복사하세요');
          });
        } else {
          window.TripLive && window.TripLive.toast('링크를 만들었습니다. 아래 주소를 복사하세요');
        }
        return;
      }
      if (t.closest('[data-exportjson]')) { downloadJson(); return; }
      if (t.closest('[data-publishcommunity]')) {
        if (window.TripCommunityUI) window.TripCommunityUI.publishPlan(state.plan);
        return;
      }
      if (t.closest('[data-copystore]')) {
        var ok = savePlan(state.plan);
        noteSaved(ok ? 'localStorage(tripflow_custom_plans)에 저장했습니다' : '저장에 실패했습니다 (저장 공간 부족)');
        window.TripLive && window.TripLive.toast(ok ? '내 브라우저에 저장했습니다' : '저장 실패', ok ? 'info' : 'warn');
        return;
      }
    });

    var onChange = function (e) {
      var input = e.target;
      if (!input || !input.getAttribute) return;
      var field = input.getAttribute('data-field');
      if (!field) return;
      var day = currentDay(state);
      if (field === 'day.title') {
        day.title = input.value;
        savePlan(state.plan);
        renderSummary();
        return;
      }
      if (field === 'title' || field === 'area' || field === 'regionLabel' || field === 'themes' || field === 'theme') {
        if (field === 'themes') state.plan.themes = input.value.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
        else state.plan[field] = input.value;
        if (field === 'title') state.plan.shortTitle = input.value.slice(0, 18);
        savePlan(state.plan);
        renderSummary();
        return;
      }
      var card = input.closest('[data-pstep]');
      if (!card) return;
      var found = stepById(card.getAttribute('data-pstep'));
      if (!found) return;
      var value = input.value;
      if (field === 'time') {
        var parsed = parseTime(value);
        if (!parsed) { input.classList.add('is-invalid'); return; }
        input.classList.remove('is-invalid');
        value = parsed;
      }
      if (field === 'tip') {
        found.step.tips = value ? [value] : [];
      } else if (field === 'step.title') {
        found.step.title = value;
      } else {
        setField(found.step, field, value);
      }
      if (field === 'step.title' && !found.step.leg) {
        if (found.step.place) found.step.place.name = value;
      }
      if (state.live) {
        state.live.plan = state.plan;
        state.live.sync();
        if (field.indexOf('place.') === 0 || field.indexOf('leg.from.') === 0 || field.indexOf('leg.to.') === 0) {
          state.live.map.fitAll();
        }
      }
      renderSummary();
    };
    editor.addEventListener('input', onChange);
    editor.addEventListener('change', function (e) {
      onChange(e);
      savePlan(state.plan);
      renderTimelineMobile();
    });
  }

  function renderTimelineMobile() {
    var tl = $('[data-timeline]');
    if (tl && window.TripLive) window.TripLive.renderTimeline(state.plan, tl);
  }

  function startPick(target) {
    if (!state.live || !state.live.map) return;
    var btn = document.querySelector('[data-pick="' + target + '"]');
    if (btn) btn.classList.add('is-active');
    window.TripLive && window.TripLive.toast('지도를 눌러 위치를 찍으세요');
    state.pickTarget = target;
    state.live.map.setPick(true, function (point) {
      if (state.pickTarget === 'new' || !state.pickTarget) {
        addStep('place', { name: '지도에서 고른 지점', lat: Number(point.lat.toFixed(5)), lng: Number(point.lng.toFixed(5)) });
      } else {
        var found = stepById(state.pickTarget);
        if (found) {
          if (found.step.leg) {
            found.step.leg.to = { name: found.step.leg.to.name || '도착지', lat: Number(point.lat.toFixed(5)), lng: Number(point.lng.toFixed(5)) };
          } else {
            found.step.place = found.step.place || { name: found.step.title };
            found.step.place.lat = Number(point.lat.toFixed(5));
            found.step.place.lng = Number(point.lng.toFixed(5));
          }
          syncAll({ render: true, save: true });
          renderTimelineMobile();
          if (state.live.map) state.live.map.fitAll();
        }
      }
      state.pickTarget = null;
      $$('[data-pick]').forEach(function (el) { el.classList.remove('is-active'); });
    });
  }

  /* ---------------- 시작 ---------------- */
  function init() {
    if (!root) return;
    var hashPlan = null;
    var m = /#plan=([A-Za-z0-9\-_]+)/.exec(location.hash || '');
    if (m) hashPlan = decodePlan(m[1]);

    if (hashPlan) {
      state.plan = hashPlan;
    } else {
      var store = readStore();
      var currentId = null;
      try { currentId = localStorage.getItem(CURRENT_KEY); } catch (e) { /* 무시 */ }
      if (currentId && store[currentId] && store[currentId].plan) {
        state.plan = store[currentId].plan;
      } else if (guides.length) {
        state.plan = planFromGuide(guides[0]);
      }
    }

    bindEditor();
    renderEditor();
    renderSummary();
    renderTimelineMobile();

    var bar = $('[data-livebar]');
    if (bar && window.TripLive) bar.innerHTML = window.TripLive.livebarMarkup();

    if (window.TripLive) {
      state.live = new window.TripLive.Controller({
        plan: state.plan,
        mapEl: document.querySelector('[data-map-canvas]'),
        sheetLayer: document.querySelector('[data-sheet-layer="live"]'),
        onChange: function () { renderSummary(); }
      });
      state.live.init();
      window.TripLive.controller = state.live;
      window.TripLive.bindMapChrome(state.live);

      /* 라이브 바에서 바뀐 진행 상태를 에디터에도 반영 */
      var origSync = state.live.sync.bind(state.live);
      state.live.sync = function () {
        origSync();
        renderSummary();
      };
    }

    if (hashPlan) {
      noteSaved('공유 링크에서 불러온 플랜입니다 · 저장하면 내 플랜이 됩니다');
    }

    window.addEventListener('resize', function () {
      if (state.live && state.live.map) state.live.map.invalidate();
    });

    document.addEventListener('tripflow:planchange', function () {
      renderSummary();
      savePlan(state.plan);
      renderTimelineMobile();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
