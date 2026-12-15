/*!
 * nearby.js — GPS 기준 시간대별 주변 코스·맛집 추천 (모바일 라이브 컴패니언)
 *  · 위치: navigator.geolocation, 권한 거부·실패·데스크톱에서는 기준점(지역) 선택으로 대체
 *  · 시간대: 아침 06~11 · 점심 11~14 · 오후 14~18 · 저녁 18~21 · 야간 21~06 (수동 전환 가능)
 *  · 거리: Haversine 직선거리 + 도보 4.2km/h·버스 추정 시간, 지도 핀·일정 추가와 연결
 *  · 데이터: data/places.json → build.py 가 만든 js/places-data.js (window.TRIPFLOW_PLACES)
 */
(function () {
  'use strict';

  var DATA = window.TRIPFLOW_PLACES || null;
  if (!DATA || !DATA.regions || !DATA.regions.length) return;

  var STORE_REGION = 'tripflow_nearby_region';
  var WALK_KMH = 4.2;          // 도보 속도
  var TRANSIT_KMH = 18;        // 버스·지하철 평균(대기 포함) 추정
  var TRANSIT_WAIT = 8;        // 승차 대기
  var TRANSIT_MIN_PER_KM = 2.2; // 정류장 정차 포함 km당 분
  var FAR_KM = 60;             // 이보다 멀면 "큐레이션 지역 아님"으로 안내

  /* ---------------- 유틸 ---------------- */
  function toMin(value) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(value || '').trim());
    if (!m) return null;
    return Number(m[1]) * 60 + Number(m[2]);
  }
  function toHHMM(min) {
    if (min == null || isNaN(min)) return '';
    var m = ((Math.round(min) % 1440) + 1440) % 1440;
    var h = Math.floor(m / 60), mm = m % 60;
    return (h < 10 ? '0' : '') + h + ':' + (mm < 10 ? '0' : '') + mm;
  }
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
  function isMobile() { return window.matchMedia('(max-width: 767px)').matches; }

  function haversine(lat1, lng1, lat2, lng2) {
    var R = 6371;
    var dLat = (lat2 - lat1) * Math.PI / 180;
    var dLng = (lng2 - lng1) * Math.PI / 180;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
      Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
  }
  function kmLabel(km) {
    if (km == null) return '';
    if (km < 1) return Math.max(10, Math.round(km * 1000 / 10) * 10) + 'm';
    return km.toFixed(km < 10 ? 1 : 0) + 'km';
  }
  function walkMin(km) { return Math.max(1, Math.round(km / WALK_KMH * 60)); }

  function toast(message, tone) {
    if (window.TripLive && window.TripLive.toast) window.TripLive.toast(message, tone);
  }

  /* ---------------- 시간대 ---------------- */
  var SLOTS = (DATA.slots || []).map(function (slot) {
    var from = toMin(slot.from), to = toMin(slot.to);
    return {
      key: slot.key,
      label: slot.label,
      from: from,
      to: to,
      fromLabel: toHHMM(from),
      toLabel: to === 1440 ? '24:00' : toHHMM(to),
      clock: toMin(slot.clock)
    };
  });

  function currentMinutes(now) {
    var d = now || new Date();
    return d.getHours() * 60 + d.getMinutes();
  }
  function slotOfMinute(minute) {
    for (var i = 0; i < SLOTS.length; i++) {
      var s = SLOTS[i];
      if (s.from < s.to) {
        if (minute >= s.from && minute < s.to) return s.key;
      } else if (minute >= s.from || minute < s.to) {
        return s.key;
      }
    }
    return SLOTS[0] ? SLOTS[0].key : 'morning';
  }
  function slotByKey(key) {
    for (var i = 0; i < SLOTS.length; i++) if (SLOTS[i].key === key) return SLOTS[i];
    return SLOTS[0];
  }
  function effectiveSlot() {
    return state.slot === 'auto' ? slotOfMinute(currentMinutes()) : state.slot;
  }

  /* ---------------- 데이터 정규화 ---------------- */
  function parseRanges(list) {
    return (list || []).map(function (raw) {
      var parts = String(raw).split('-');
      var a = toMin(parts[0]), b = toMin(parts[1]);
      if (a == null || b == null) return null;
      return [a, b];
    }).filter(Boolean);
  }
  function inRanges(ranges, minute) {
    for (var i = 0; i < ranges.length; i++) {
      var r = ranges[i];
      if (r[0] <= r[1]) {
        if (minute >= r[0] && minute < r[1]) return r;
      } else if (minute >= r[0] || minute < r[1]) {
        return r;
      }
    }
    return null;
  }

  var REGIONS = DATA.regions.map(function (region) {
    return {
      id: region.id,
      label: region.label,
      short: region.shortLabel || region.city || region.label,
      city: region.city,
      center: region.center,
      places: (region.places || []).map(function (place) {
        return {
          id: place.id,
          name: place.name,
          kind: place.kind || '명소',
          lat: Number(place.lat),
          lng: Number(place.lng),
          area: place.area || '',
          hours: place.hours || '',
          cost: place.cost || '',
          why: place.why || '',
          tip: place.tip || '',
          tags: place.tags || [],
          slots: place.slots || [],
          stayMin: place.stayMin || 45,
          indoor: !!place.indoor,
          stops: place.stops || [],
          _open: parseRanges(place.open && place.open.length ? place.open : ['00:00-24:00']),
          _break: parseRanges(place.break)
        };
      })
    };
  });
  var REGION_BY_ID = {};
  REGIONS.forEach(function (r) { REGION_BY_ID[r.id] = r; });

  var KINDS = ['전체', '맛집', '카페', '명소', '코스'];

  /* ---------------- 상태 ---------------- */
  var state = {
    slot: 'auto',
    filter: '전체',
    anchor: null,
    regionId: null,
    far: 0,
    gps: 'idle',
    gpsNote: '',
    accuracy: null,
    results: [],
    added: {},
    mounted: false
  };
  var refs = {};
  var timer = null;
  var geoWatch = null;

  /* ---------------- 위치 ---------------- */
  function nearestRegion(lat, lng) {
    var best = null;
    REGIONS.forEach(function (region) {
      var km = haversine(lat, lng, region.center.lat, region.center.lng);
      if (!best || km < best.km) best = { region: region, km: km };
    });
    return best;
  }

  function setDemoAnchor(regionId, note) {
    var region = REGION_BY_ID[regionId] || REGIONS[0];
    state.regionId = region.id;
    state.anchor = {
      lat: region.center.lat,
      lng: region.center.lng,
      source: 'demo',
      label: region.center.name + ' 기준'
    };
    state.far = 0;
    if (note) state.gpsNote = note;
    try { localStorage.setItem(STORE_REGION, region.id); } catch (e) { /* 무시 */ }
  }

  function planRegionGuess() {
    var controller = window.TripLive && window.TripLive.controller;
    var plan = controller && controller.plan;
    if (plan && plan.id && REGION_BY_ID[plan.id]) return plan.id;
    if (plan) {
      var point = firstPoint(plan);
      if (point) return nearestRegion(point.lat, point.lng).region.id;
    }
    return null;
  }

  function firstPoint(plan) {
    var found = null;
    ((plan && plan.days) || []).forEach(function (day) {
      ((day && day.steps) || []).forEach(function (step) {
        if (found) return;
        var leg = step.leg;
        if (leg && leg.to && leg.to.lat != null) found = { lat: Number(leg.to.lat), lng: Number(leg.to.lng) };
        else if (step.place && step.place.lat != null) found = { lat: Number(step.place.lat), lng: Number(step.place.lng) };
      });
    });
    return found;
  }

  function savedRegion() {
    try { return localStorage.getItem(STORE_REGION); } catch (e) { return null; }
  }

  function requestGeo(options) {
    var silent = options && options.silent;
    var forceRefresh = options && options.forceRefresh;
    if (!navigator.geolocation) {
      state.gps = 'unsupported';
      state.gpsNote = '위치 기능 없음 · 기준점 기준';
      if (!state.anchor) setDemoAnchor(planRegionGuess() || savedRegion() || REGIONS[0].id);
      update();
      return;
    }
    if (geoWatch) { navigator.geolocation.clearWatch(geoWatch); geoWatch = null; }
    state.gps = 'asking';
    if (!silent) renderState();
    navigator.geolocation.getCurrentPosition(function (pos) {
      var lat = pos.coords.latitude, lng = pos.coords.longitude;
      var nearest = nearestRegion(lat, lng);
      state.gps = 'ok';
      state.accuracy = pos.coords.accuracy;
      state.gpsNote = '';
      state.anchor = { lat: lat, lng: lng, source: 'gps', label: '내 위치', accuracy: pos.coords.accuracy };
      state.regionId = nearest.region.id;
      state.far = nearest.km;
      update();
    }, function (err) {
      state.gps = err && err.code === 1 ? 'denied' : 'error';
      state.accuracy = null;
      var fallback = state.regionId || planRegionGuess() || savedRegion() || REGIONS[0].id;
      setDemoAnchor(fallback, err && err.code === 1
        ? '위치 권한 꺼짐 · 기준점 기준'
        : '위치 확인 실패 · 기준점 기준');
      update();
      if (!silent) {
        toast(err && err.code === 1
          ? '위치 권한이 꺼져 있어 기준점 기준으로 보여 줍니다'
          : '위치를 가져오지 못해 기준점 기준으로 보여 줍니다', 'warn');
      }
    }, { enableHighAccuracy: true, timeout: 8000, maximumAge: forceRefresh ? 0 : 60000 });
  }

  /* ---------------- 계산 ---------------- */
  function openStateFor(place, minute) {
    if (inRanges(place._break, minute)) return { open: false, breakTime: true };
    var range = inRanges(place._open, minute);
    if (range) {
      return { open: true, close: range[1] >= 1440 ? null : range[1] };
    }
    var next = null;
    place._open.forEach(function (r) {
      if (r[0] > minute && (next == null || r[0] < next)) next = r[0];
    });
    if (next == null) {
      place._open.forEach(function (r) {
        if (next == null || r[0] < next) next = r[0];
      });
    }
    return { open: false, nextOpen: next };
  }

  function stateLabel(result, isNow) {
    var info = openStateFor(result.place, result.slotClock);
    var when = isNow ? '지금' : (result.slotLabel + ' ' + toHHMM(result.slotClock));
    if (info.breakTime) return when + ' 브레이크 타임';
    if (info.open) {
      if (info.close == null) return when + ' 영업 중';
      return when + ' 영업 중 · ' + toHHMM(info.close) + ' 마감';
    }
    if (info.nextOpen != null) return when + ' 닫힘 · ' + toHHMM(info.nextOpen) + ' 오픈';
    return when + ' 닫힘';
  }

  function compute() {
    var region = REGION_BY_ID[state.regionId] || REGIONS[0];
    var slotKey = effectiveSlot();
    var slot = slotByKey(slotKey);
    var isNow = state.slot === 'auto';
    var minute = isNow ? currentMinutes() : slot.clock;
    var anchor = state.anchor || { lat: region.center.lat, lng: region.center.lng };

    var results = region.places.map(function (place) {
      var km = haversine(anchor.lat, anchor.lng, place.lat, place.lng);
      var info = openStateFor(place, minute);
      var slotFit = place.slots.indexOf(slotKey) >= 0;
      var score = 0;
      if (slotFit) score += 60;
      if (info.open) score += 28;
      score += Math.round(45 / (1 + km * 0.55));
      if (place.kind === '코스') score += 7;
      return {
        place: place,
        km: km,
        distLabel: kmLabel(km),
        walk: walkMin(km),
        transit: km >= 0.9 ? Math.max(8, Math.round(TRANSIT_WAIT + km * TRANSIT_MIN_PER_KM)) : null,
        slotFit: slotFit,
        open: info.open,
        closesAt: info.close != null ? info.close : null,
        opensAt: info.nextOpen != null ? info.nextOpen : null,
        slotClock: minute,
        slotKey: slotKey,
        slotLabel: slot.label,
        score: score
      };
    });

    results.sort(function (a, b) {
      if (a.score !== b.score) return b.score - a.score;
      return a.km - b.km;
    });

    state.results = results;
    state.effectiveSlot = slot;
    state.isNow = isNow;
    state.region = region;
    return results;
  }

  /* ---------------- 마크업 ---------------- */
  function distLine(result) {
    var bits = [result.distLabel];
    if (result.walk <= 45) bits.push('도보 ' + result.walk + '분');
    if (result.transit != null && (result.walk > 20 || result.km >= 1.2)) bits.push('버스 ' + result.transit + '분');
    if (bits.length === 1) bits.push('이동 ' + (result.transit || result.walk) + '분');
    return bits.join(' · ');
  }

  function cardMarkup(result) {
    var place = result.place;
    var added = !!state.added[place.id];
    return '<li class="nearcard" data-near-item="' + esc(place.id) + '" data-fit="' + (result.slotFit ? 'best' : 'ok') + '">'
      + '<p class="nearcard__top"><span class="nearcard__kind">' + esc(place.kind) + '</span>'
      + '<span class="nearcard__dist">' + esc(distLine(result)) + '</span></p>'
      + '<h3 class="nearcard__name">' + esc(place.name) + '</h3>'
      + '<p class="nearcard__meta">' + esc(place.area) + (place.cost ? ' · ' + esc(place.cost) : '') + '</p>'
      + '<p class="nearcard__state" data-open="' + (result.open ? 'open' : 'closed') + '">'
      + esc(stateLabel(result, state.isNow)) + '</p>'
      + '<div class="nearcard__acts">'
      + '<button class="nearcard__btn nearcard__btn--add" type="button" data-near-add="' + esc(place.id) + '"'
      + (added ? ' aria-pressed="true" disabled' : '') + '>' + (added ? '일정에 넣음' : '일정에 추가') + '</button>'
      + '<button class="nearcard__btn" type="button" data-near-focus="' + esc(place.id) + '">지도</button>'
      + '</div></li>';
  }

  function rowMarkup(result) {
    var place = result.place;
    var links = mapLinks(place);
    var added = !!state.added[place.id];
    return '<article class="nearrow" data-near-item="' + esc(place.id) + '" data-fit="' + (result.slotFit ? 'best' : 'ok') + '">'
      + '<p class="nearrow__top"><span>' + esc(place.kind) + ' · ' + esc(place.area) + '</span>'
      + '<span class="nearrow__dist">' + esc(distLine(result)) + '</span></p>'
      + '<h3 class="nearrow__name">' + esc(place.name) + '</h3>'
      + '<p class="nearrow__why">' + esc(place.why) + '</p>'
      + '<p class="nearrow__meta">' + esc(place.hours) + (place.cost ? ' · ' + esc(place.cost) : '')
      + ' · 머무름 약 ' + place.stayMin + '분</p>'
      + '<p class="nearrow__state nearrow__state--' + (result.open ? 'open' : 'closed') + '">'
      + esc(stateLabel(result, state.isNow)) + '</p>'
      + (place.tip ? '<p class="nearrow__tip"><b>TIP</b>' + esc(place.tip) + '</p>' : '')
      + (place.stops && place.stops.length
        ? '<p class="nearrow__stops">코스: ' + place.stops.map(function (s) { return esc(s.name); }).join(' → ') + '</p>'
        : '')
      + '<div class="nearrow__acts">'
      + '<button class="nearrow__btn nearrow__btn--add" type="button" data-near-add="' + esc(place.id) + '"'
      + (added ? ' aria-pressed="true" disabled' : '') + '>' + (added ? '일정에 넣음' : '일정에 추가') + '</button>'
      + '<a class="neardge" href="' + esc(links.naver) + '" target="_blank" rel="noopener">네이버</a>'
      + '<a class="neardge" href="' + esc(links.kakao) + '" target="_blank" rel="noopener">카카오</a>'
      + '<a class="neardge" href="' + esc(links.google) + '" target="_blank" rel="noopener">구글</a>'
      + '<button class="nearrow__btn" type="button" data-near-focus="' + esc(place.id) + '" data-near-close="true">지도</button>'
      + '</div></article>';
  }

  function mapLinks(place) {
    var anchor = state.anchor || { lat: place.lat, lng: place.lng };
    var name = encodeURIComponent(place.name);
    var originName = encodeURIComponent(anchor.source === 'gps' ? '내 위치' : anchor.label);
    return {
      naver: 'https://map.naver.com/p/directions/' + anchor.lng + ',' + anchor.lat + ',' + originName
        + '/-/' + place.lng + ',' + place.lat + ',' + name + '/-/transit',
      kakao: 'https://map.kakao.com/link/from/' + originName + ',' + anchor.lat + ',' + anchor.lng
        + '/to/' + name + ',' + place.lat + ',' + place.lng,
      google: 'https://www.google.com/maps/dir/?api=1'
        + '&origin=' + anchor.lat + ',' + anchor.lng
        + '&destination=' + place.lat + ',' + place.lng
        + '&travelmode=walking&hl=ko'
    };
  }

  /* ---------------- 렌더 ---------------- */
  function renderState() {
    if (!refs.state) return;
    var dot = refs.state.querySelector('.nearby__dot');
    var text = '';
    if (state.gps === 'asking') text = '위치 확인 중…';
    else if (state.gps === 'ok' && state.anchor) {
      text = state.accuracy && state.accuracy >= 5
        ? 'GPS · 정확도 ±' + Math.round(state.accuracy) + 'm'
        : 'GPS · 위치 확인됨';
      if (state.far > FAR_KM) text += ' · 큐레이션 지역에서 ' + Math.round(state.far) + 'km';
    } else if (state.gpsNote) text = state.gpsNote;
    else if (state.anchor) text = '기준점 · ' + state.anchor.label;
    else text = '기준점으로 표시 중';
    refs.state.innerHTML = '<span class="nearby__dot" data-gps="' + esc(state.gps) + '" aria-hidden="true"></span><span data-near-state-text>'
      + esc(text) + '</span>';
    if (refs.locate) {
      refs.locate.disabled = state.gps === 'asking';
      refs.locate.textContent = state.gps === 'asking' ? '찾는 중…' : '위치 새로고침';
    }
    if (refs.region) {
      refs.region.disabled = state.gps === 'ok';
      refs.region.setAttribute('aria-label', state.gps === 'ok' ? 'GPS를 쓰는 중에는 기준점을 바꿀 수 없습니다' : '기준 위치');
    }
  }

  function renderWhere() {
    if (!refs.where) return;
    var region = state.region || REGION_BY_ID[state.regionId];
    var slot = state.effectiveSlot || slotByKey(effectiveSlot());
    var head = state.anchor && state.anchor.source === 'gps' ? '내 위치 기준' : (state.anchor ? state.anchor.label : '기준점 기준');
    refs.where.textContent = head + ' · ' + (region ? (region.short || region.label) : '') + ' · ' + slot.label;
    if (refs.all) {
      var count = state.results.filter(function (r) { return r.open; }).length;
      refs.all.innerHTML = '전체 <i>' + state.results.length + '</i>';
      refs.all.setAttribute('aria-label', '주변 추천 전체 ' + state.results.length + '곳 보기');
      refs.all.setAttribute('data-open-count', String(count));
    }
  }

  function renderSlots() {
    if (!refs.slots) return;
    var nowKey = slotOfMinute(currentMinutes());
    var active = effectiveSlot();
    var html = '<button class="nearslot" type="button" data-near-slot="auto" aria-pressed="' + (state.slot === 'auto' ? 'true' : 'false') + '">'
      + '<span class="nearslot__label">지금</span><span class="nearslot__time">' + esc(toHHMM(currentMinutes())) + '</span></button>';
    html += SLOTS.map(function (slot) {
      var isNow = slot.key === nowKey;
      return '<button class="nearslot" type="button" data-near-slot="' + esc(slot.key) + '" aria-pressed="'
        + (state.slot === slot.key ? 'true' : 'false') + '">'
        + '<span class="nearslot__label">' + esc(slot.label) + (isNow ? '<i class="nearslot__now" aria-hidden="true"></i>' : '') + '</span>'
        + '<span class="nearslot__time">' + esc(slot.fromLabel + '~' + slot.toLabel) + '</span></button>';
    }).join('');
    refs.slots.innerHTML = html;
    if (active) refs.slots.setAttribute('data-active', active);
  }

  function renderStrip() {
    if (!refs.list) return;
    var top = state.results.slice(0, 6);
    refs.list.innerHTML = top.map(cardMarkup).join('');
  }

  function filteredResults() {
    if (state.filter === '전체') return state.results;
    return state.results.filter(function (r) { return r.place.kind === state.filter; });
  }

  function renderSheet() {
    if (!refs.sheetBody) return;
    var slot = state.effectiveSlot;
    var region = state.region;
    if (refs.sheetSub) {
      refs.sheetSub.textContent = (region ? (region.short || region.label) + ' · ' : '') + slot.label + ' 기준';
    }
    if (refs.sheetTitle) {
      refs.sheetTitle.textContent = (state.filter === '전체' ? '주변 추천' : state.filter) + ' ' + filteredResults().length + '곳';
    }
    var counts = {};
    state.results.forEach(function (r) { counts[r.place.kind] = (counts[r.place.kind] || 0) + 1; });
    var filters = KINDS.map(function (kind) {
      var n = kind === '전체' ? state.results.length : (counts[kind] || 0);
      return '<button class="nearfilter__btn" type="button" data-near-filter="' + esc(kind) + '" aria-pressed="'
        + (state.filter === kind ? 'true' : 'false') + '">' + esc(kind) + '<i>' + n + '</i></button>';
    }).join('');

    var rows = filteredResults();
    var openRows = rows.filter(function (r) { return r.open; });
    var closedRows = rows.filter(function (r) { return !r.open; });
    var body = '<div class="nearfilter" role="group" aria-label="종류">' + filters + '</div>';
    var isGps = !!(state.anchor && state.anchor.source === 'gps');
    body += '<div class="nearbasis">'
      + '<label class="nearbasis__label" for="near-region-sheet">기준</label>'
      + '<select id="near-region-sheet" class="nearbasis__select" data-near-region-sheet>'
      + '<option value="gps"' + (isGps ? ' selected' : '') + '>내 위치 (GPS)</option>'
      + REGIONS.map(function (r) {
          var selected = !isGps && r.id === state.regionId ? ' selected' : '';
          return '<option value="' + esc(r.id) + '"' + selected + '>' + esc(r.label) + ' · ' + esc(r.center.name) + '</option>';
        }).join('')
      + '</select>'
      + '</div>';
    body += '<p class="nearnote">' + esc(state.anchor && state.anchor.source === 'gps'
      ? '지금 위치에서 직선거리 · 도보 ' + WALK_KMH + 'km/h 추정. 영업시간은 ' + (DATA.updated || '') + ' 정리값이라 방문 전 확인하세요.'
      : '기준점(' + (state.anchor ? state.anchor.label.replace(' 기준', '') : '') + ')에서 직선거리 · 도보 ' + WALK_KMH + 'km/h 추정. 영업시간은 ' + (DATA.updated || '') + ' 정리값이라 방문 전 확인하세요.') + '</p>';
    if (state.far > FAR_KM && state.anchor && state.anchor.source === 'gps') {
      body += '<p class="nearnotice">현재 위치는 큐레이션 지역에서 ' + Math.round(state.far) + 'km 떨어져 있습니다. 기준 위치를 바꾸면 그 지역 데이터로 보여 줍니다.</p>';
    }
    if (openRows.length) {
      body += '<div class="neargroup"><p class="neargroup__head">' + esc(slot.label) + '에 문을 여는 곳 <b>' + openRows.length + '</b></p>'
        + openRows.map(rowMarkup).join('') + '</div>';
    }
    if (closedRows.length) {
      body += '<div class="neargroup neargroup--closed"><p class="neargroup__head">이 시간대엔 닫는 곳 <b>' + closedRows.length + '</b></p>'
        + closedRows.map(rowMarkup).join('') + '</div>';
    }
    if (!rows.length) body += '<p class="nearnote">이 종류의 추천이 아직 없습니다.</p>';
    body += '<p class="nearnote nearfoot">웹에서는 화면(탭)이 켜져 있는 동안만 위치·알람이 동작합니다. 홈 화면에 추가하면 앱처럼 바로 열 수 있습니다.</p>';
    refs.sheetBody.innerHTML = body;
  }

  function renderAll() {
    compute();
    renderState();
    renderWhere();
    renderSlots();
    renderStrip();
    renderSheet();
    syncMap();
  }

  function update() {
    if (!state.mounted) return;
    compute();
    renderState();
    renderWhere();
    renderSlots();
    renderStrip();
    if (refs.sheetLayer && refs.sheetLayer.getAttribute('data-open') === 'true') renderSheet();
    syncMap();
  }

  /* ---------------- 지도 ---------------- */
  function syncMap() {
    var controller = window.TripLive && window.TripLive.controller;
    if (!controller || !controller.map || !controller.map.setNearby) return;
    var list = state.results.slice(0, 8).map(function (r) {
      return {
        id: r.place.id,
        name: r.place.name,
        lat: r.place.lat,
        lng: r.place.lng,
        kind: r.place.kind,
        label: r.place.kind + ' · ' + distLine(r),
        open: r.open
      };
    });
    controller.map.setNearby(list, { onSelect: function (item) { focusPlace(item.id, false); } });
  }

  function focusPlace(placeId, openSheetFirst) {
    var controller = window.TripLive && window.TripLive.controller;
    var result = null;
    state.results.forEach(function (r) { if (r.place.id === placeId) result = r; });
    if (!result) return;
    if (controller && controller.map) {
      var map = controller.map.map;
      if (map) {
        map.setView([result.place.lat, result.place.lng], Math.max(map.getZoom(), 14), { animate: true });
      }
      if (controller.map.focusNearby) controller.map.focusNearby(placeId);
    }
    if (openSheetFirst && window.TripUI) {
      openNearbySheet();
      var node = refs.sheetBody ? refs.sheetBody.querySelector('[data-near-item="' + cssEscape(placeId) + '"]') : null;
      if (node && node.scrollIntoView) {
        try { node.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { node.scrollIntoView(); }
      }
      return;
    }
    toast(result.place.name + ' · ' + distLine(result));
  }

  /* ---------------- 일정에 추가 ---------------- */
  function currentStepInfo(controller) {
    var cur = controller.current && controller.current();
    if (cur && cur.step) return cur;
    var plan = controller.plan;
    var days = (plan && plan.days) || [];
    var day = days[days.length - 1];
    if (day && day.steps) return { step: day.steps[day.steps.length - 1] || null, day: day, atEnd: true };
    return null;
  }

  function insertionPoint(controller, result) {
    var cur = currentStepInfo(controller);
    var plan = controller.plan;
    var day = (cur && cur.day) || plan.days[0];
    var place = result.place;

    /* 출발점: GPS 가 있으면 지금 내 위치, 아니면 현재 단계 도착지(너무 멀면 기준점) */
    var from = null;
    if (state.anchor && state.anchor.source === 'gps') {
      from = { name: '내 위치', lat: state.anchor.lat, lng: state.anchor.lng };
    } else if (cur && cur.step) {
      var leg = window.TripLive.effectiveLeg ? window.TripLive.effectiveLeg(cur.step) : cur.step.leg;
      if (leg && leg.to && leg.to.lat != null) {
        var d = haversine(Number(leg.to.lat), Number(leg.to.lng), place.lat, place.lng);
        if (d <= 60) from = { name: leg.to.name, lat: Number(leg.to.lat), lng: Number(leg.to.lng) };
      } else if (cur.step.place && cur.step.place.lat != null) {
        var d2 = haversine(cur.step.place.lat, cur.step.place.lng, place.lat, place.lng);
        if (d2 <= 60) from = { name: cur.step.place.name, lat: cur.step.place.lat, lng: cur.step.place.lng };
      }
    }
    if (!from && state.anchor) {
      from = { name: state.anchor.label.replace(' 기준', ''), lat: state.anchor.lat, lng: state.anchor.lng };
    }

    var km = from ? haversine(from.lat, from.lng, place.lat, place.lng) : result.km;
    var walkable = km <= 1.5;
    var travel = walkable ? walkMin(km) : Math.max(8, Math.round(TRANSIT_WAIT + km * TRANSIT_MIN_PER_KM));

    /* 시각: 지금 시각과 현재 단계 시각 중 늦은 쪽 + 이동 시간 (5분 단위 올림) */
    var curMin = cur && cur.step && toMin(cur.step.time) != null ? toMin(cur.step.time) + (controller.shift || 0) : null;
    var nowMin = currentMinutes();
    var baseMin = curMin == null ? nowMin : Math.max(curMin, nowMin);
    var start = Math.ceil((baseMin + Math.max(5, travel)) / 5) * 5;

    /* 시간표 순서를 지키도록 새 시각 뒤에 오는 첫 단계 앞에 끼웁니다 */
    var insertAt = day.steps.length;
    for (var i = 0; i < day.steps.length; i++) {
      var t = toMin(day.steps[i].time);
      if (t != null && t > start) { insertAt = i; break; }
    }
    return {
      cur: cur, day: day, from: from, start: start, travel: travel, km: km,
      mode: walkable ? 'walk' : 'mixed', insertAt: insertAt
    };
  }

  function addToPlan(placeId) {
    var controller = window.TripLive && window.TripLive.controller;
    if (!controller || !controller.plan || !window.TripLive.renderTimeline) {
      toast('이동 모드에서만 일정에 추가할 수 있습니다', 'warn');
      return false;
    }
    var result = null;
    state.results.forEach(function (r) { if (r.place.id === placeId) result = r; });
    if (!result) return false;
    var place = result.place;
    var spot = insertionPoint(controller, result);
    if (!spot.day) { toast('플랜에 일차가 없습니다', 'warn'); return false; }

    var stepId = 'nb-' + place.id.replace(/[^a-z0-9]+/gi, '').slice(0, 18) + '-' + Date.now().toString(36).slice(-4);
    var step = {
      id: stepId,
      time: toHHMM(spot.start),
      type: '추천',
      title: place.name,
      body: place.why,
      tips: place.tip ? [place.tip] : [],
      meta: place.kind + ' · ' + place.area + ' · 약 ' + place.stayMin + '분',
      place: { name: place.name, lat: place.lat, lng: place.lng },
      leg: spot.from ? {
        from: spot.from,
        to: { name: place.name, lat: place.lat, lng: place.lng },
        mode: spot.mode,
        route: (spot.mode === 'walk' ? '도보 약 ' : '버스·지하철 약 ') + spot.travel + '분 · ' + kmLabel(spot.km),
        expectedMin: spot.travel,
        fare: ''
      } : null,
      done: false,
      altIndex: null
    };

    spot.day.steps.splice(spot.insertAt, 0, step);

    /* 같은 마크업으로 새 단계 노드를 만들어 현재 단계 뒤에 끼워 넣습니다 */
    var holder = document.createElement('div');
    window.TripLive.renderTimeline(controller.plan, holder);
    var node = holder.querySelector('[data-step-id="' + cssEscape(stepId) + '"]');
    var dayIndex = controller.plan.days.indexOf(spot.day);
    var dayNode = document.querySelector('.day[data-day-index="' + (dayIndex + 1) + '"]');
    var dayList = dayNode ? dayNode.querySelector('.steps') : qs('.steps');
    var nextStep = spot.day.steps[spot.insertAt + 1];
    var nextNode = nextStep ? document.querySelector('.step[data-step-id="' + cssEscape(nextStep.id) + '"]') : null;
    if (!node) {
      toast('일정에 넣지 못했습니다', 'warn');
      spot.day.steps.splice(spot.insertAt, 1);
      return false;
    }
    if (nextNode && nextNode.parentElement) nextNode.insertAdjacentElement('beforebegin', node);
    else if (dayList) dayList.appendChild(node);
    if (window.TripLive.decorateSteps) window.TripLive.decorateSteps(document);
    controller.sync();
    state.added[placeId] = true;
    renderStrip();
    if (refs.sheetLayer && refs.sheetLayer.getAttribute('data-open') === 'true') renderSheet();
    toast(place.name + ' 일정에 추가 · ' + toHHMM(spot.start) + ' 출발. 이후 단계는 그대로 두었습니다');
    return true;
  }

  /* ---------------- 시트 ---------------- */
  function openNearbySheet() {
    if (!refs.sheetLayer) return;
    renderSheet();
    if (window.TripUI) window.TripUI.openSheet('nearby', refs.all || refs.where);
    else refs.sheetLayer.setAttribute('data-open', 'true');
  }

  /* ---------------- 마운트 ---------------- */
  function mount() {
    var host = qs('[data-nearby-host]');
    if (!host) return false;

    host.innerHTML = '<section class="nearby" data-nearby aria-labelledby="nearby-h">'
      + '<header class="nearby__head">'
      + '<p class="nearby__kicker">NEARBY<span>GPS 주변 추천</span></p>'
      + '<button class="nearby__all" type="button" data-near-all>전체</button>'
      + '</header>'
      + '<h2 class="nearby__where" id="nearby-h" data-near-where>위치 확인 중</h2>'
      + '<div class="nearby__geo">'
      + '<p class="nearby__state" data-near-state></p>'
      + '<div class="nearby__geobtns">'
      + '<button class="nearby__btn" type="button" data-near-locate>위치 새로고침</button>'
      + '<button class="nearby__btn" type="button" data-near-basis aria-expanded="false">기준 바꾸기</button>'
      + '</div></div>'
      + '<div class="nearby__basis" data-near-basisbox hidden>'
      + '<select class="nearby__select" data-near-region aria-label="기준 위치">'
      + REGIONS.map(function (r) {
          return '<option value="' + esc(r.id) + '">' + esc(r.label) + ' · ' + esc(r.center.name) + '</option>';
        }).join('')
      + '</select></div>'
      + '<div class="nearby__slots" data-near-slots role="group" aria-label="시간대"></div>'
      + '<ul class="nearby__list" data-near-list></ul>'
      + '<p class="nearby__note">직선거리 기준 · 도보 ' + WALK_KMH + 'km/h 추정 시간 · 영업시간은 ' + esc(DATA.updated || '') + ' 정리값이라 방문 전 확인이 필요합니다</p>'
      + '</section>';

    refs.section = host.querySelector('[data-nearby]');
    refs.where = host.querySelector('[data-near-where]');
    refs.state = host.querySelector('[data-near-state]');
    refs.slots = host.querySelector('[data-near-slots]');
    refs.list = host.querySelector('[data-near-list]');
    refs.all = host.querySelector('[data-near-all]');
    refs.locate = host.querySelector('[data-near-locate]');
    refs.basis = host.querySelector('[data-near-basis]');
    refs.basisBox = host.querySelector('[data-near-basisbox]');
    refs.region = host.querySelector('[data-near-region]');

    refs.sheetLayer = qs('[data-sheet-layer="nearby"]');
    if (refs.sheetLayer) {
      refs.sheetSub = refs.sheetLayer.querySelector('[data-near-sheet-sub]');
      refs.sheetTitle = refs.sheetLayer.querySelector('[data-near-sheet-title]');
      refs.sheetBody = refs.sheetLayer.querySelector('[data-near-sheet-body]');
    }

    state.mounted = true;

    /* 초기 기준: 플랜 지역 → 저장된 지역 → 첫 지역 (GPS 결과가 오면 덮어씁니다) */
    var initial = planRegionGuess() || savedRegion() || REGIONS[0].id;
    setDemoAnchor(initial);
    refs.region.value = state.regionId;
    renderAll();

    /* 라이브 바의 주변 버튼 노출 */
    qsa('[data-live-nearby]').forEach(function (btn) {
      btn.hidden = false;
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        openNearbySheet();
      });
    });

    bind();
    requestGeo({ silent: true });

    /* 1분마다 시간대·영업 상태 갱신, 3분마다 GPS 재확인(지원 시) */
    timer = setInterval(function () {
      if (document.hidden) return;
      update();
    }, 60000);
    setInterval(function () {
      if (document.hidden) return;
      if (state.anchor && state.anchor.source === 'gps') requestGeo({ silent: true });
    }, 180000);

    return true;
  }

  function bind() {
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;

      var slotBtn = t.closest('[data-near-slot]');
      if (slotBtn) {
        state.slot = slotBtn.getAttribute('data-near-slot');
        update();
        return;
      }
      var filterBtn = t.closest('[data-near-filter]');
      if (filterBtn) {
        state.filter = filterBtn.getAttribute('data-near-filter');
        renderSheet();
        return;
      }
      var addBtn = t.closest('[data-near-add]');
      if (addBtn) {
        addToPlan(addBtn.getAttribute('data-near-add'));
        return;
      }
      var focusBtn = t.closest('[data-near-focus]');
      if (focusBtn) {
        focusPlace(focusBtn.getAttribute('data-near-focus'), false);
        if (focusBtn.getAttribute('data-near-close') === 'true' && window.TripUI) window.TripUI.closeSheets();
        return;
      }
      if (t.closest('[data-near-all]')) { openNearbySheet(); return; }
      if (t.closest('[data-near-locate]')) {
        requestGeo({ forceRefresh: true, silent: false });
        return;
      }
      if (t.closest('[data-near-basis]')) {
        if (!refs.basisBox) return;
        var open = refs.basisBox.hidden;
        refs.basisBox.hidden = !open;
        refs.basis.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (open && refs.region) { try { refs.region.focus({ preventScroll: true }); } catch (err) { /* 무시 */ } }
        return;
      }
    });

    document.addEventListener('change', function (e) {
      var t = e.target;
      if (!t || !t.getAttribute) return;
      if (t.hasAttribute('data-near-region') || t.hasAttribute('data-near-region-sheet')) {
        if (t.value === 'gps') {
          requestGeo({ forceRefresh: true, silent: false });
          return;
        }
        setDemoAnchor(t.value);
        if (refs.region) refs.region.value = state.regionId;
        renderAll();
        if (refs.sheetLayer && refs.sheetLayer.getAttribute('data-open') === 'true') renderSheet();
        toast('기준을 ' + ((REGION_BY_ID[state.regionId] || {}).short || '지역') + '으로 바꿨습니다');
      }
    });
  }

  /* ---------------- 이슈 대응 대안 ---------------- */
  var ISSUE_META = {
    wait: { label: '휴무·대기 김', note: '같은 시간대에 문을 연 다른 맛집·카페를 먼저 보여 줍니다.' },
    rain: { label: '날씨·우천', note: '실내에서 머물 수 있는 곳을 위로 올립니다.' },
    delay: { label: '교통 지연', note: '가깝고 머무름이 짧은 곳으로 시간을 벌 수 있습니다.' },
    shrink: { label: '일정 단축', note: '짧게 들를 수 있는 곳입니다. 일정 자체를 건너뛸 수도 있습니다.' }
  };

  function issueReason(result, issueKey) {
    var bits = [];
    if (issueKey === 'rain') bits.push(result.place.indoor ? '실내' : '야외');
    if (result.open) bits.push('지금 영업 중');
    else if (result.opensAt != null) bits.push(toHHMM(result.opensAt) + ' 오픈');
    bits.push(distLine(result));
    bits.push('머무름 ' + result.place.stayMin + '분');
    return bits.join(' · ');
  }

  function recommendFor(issueKey, options) {
    var opts = options || {};
    compute();
    var rows = state.results.filter(function (r) {
      if (opts.excludeNames && opts.excludeNames.indexOf(r.place.name) >= 0) return false;
      if (opts.excludeIds && opts.excludeIds.indexOf(r.place.id) >= 0) return false;
      return true;
    }).map(function (r) {
      var bonus = 0;
      if (issueKey === 'rain') bonus += r.place.indoor ? 45 : -60;
      if (issueKey === 'wait') bonus += (r.place.kind === '맛집' || r.place.kind === '카페') ? 35 : -35;
      if (issueKey === 'delay') bonus += r.place.stayMin <= 60 ? 20 : -25;
      if (issueKey === 'shrink') bonus += r.place.stayMin <= 45 ? 25 : -20;
      if (r.km > 6) bonus -= 25;
      if (!r.open) bonus -= 30;
      return {
        result: r,
        place: r.place,
        score: r.score + bonus,
        reason: issueReason(r, issueKey)
      };
    });
    rows.sort(function (a, b) { return b.score - a.score; });
    return rows.slice(0, opts.limit || 5);
  }

  /** 두 좌표 사이 이동 추정 (일정 교체·추가와 같은 규칙) */
  function estimate(from, to) {
    var km = haversine(from.lat, from.lng, to.lat, to.lng);
    var walkable = km <= 1.5;
    var walk = walkMin(km);
    var transit = km >= 0.9 ? Math.max(8, Math.round(TRANSIT_WAIT + km * TRANSIT_MIN_PER_KM)) : null;
    return {
      km: km,
      walk: walk,
      transit: transit,
      mode: walkable ? 'walk' : 'mixed',
      min: walkable ? walk : (transit || walk),
      label: kmLabel(km)
    };
  }

  /* ---------------- 공개 API ---------------- */
  window.TripNearby = {
    mount: mount,
    state: state,
    refresh: update,
    results: function () { return state.results.slice(); },
    add: addToPlan,
    open: openNearbySheet,
    haversine: haversine,
    recommendFor: recommendFor,
    estimate: estimate,
    issues: ISSUE_META,
    distLine: distLine,
    focus: focusPlace
  };

  var mounted = false;
  function boot() {
    if (mounted) return;
    if (!isMobile()) {
      /* 데스크톱 매거진 판면은 그대로 두고, 모바일 폭으로 좁혔을 때만 붙입니다 */
      var mq = window.matchMedia('(max-width: 767px)');
      var onChange = function () {
        if (mq.matches) {
          mq.removeEventListener('change', onChange);
          boot();
        }
      };
      if (mq.addEventListener) mq.addEventListener('change', onChange);
      else if (mq.addListener) mq.addListener(onChange);
      return;
    }
    mounted = mount();
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
