/*!
 * trip-map.js — Leaflet 경로 지도 (가이드 · 플랜 스튜디오 · 라이브 컴패니언 공용)
 *  - vendor/leaflet 의 로컬 사본을 사용합니다 (CDN 장애·오프라인에서도 동작)
 *  - 이동 수단별 선 스타일: 철도 실선(먹색) · 버스 파선(숲색) · 여객선 점선 · 도보 회색 점선
 *  - 일차 필터·구간 선택·현재 구간·완료 표시를 모델 상태에서 다시 그립니다
 *  - 지도 타일이 막히면 종이 격자 배경으로 떨어지고 경로·마커는 그대로 남습니다
 */
(function () {
  'use strict';

  if (!window.L) return;

  var TONE = {
    train: 'rail', subway: 'rail', tram: 'rail',
    bus: 'bus', mixed: 'bus',
    ferry: 'ferry',
    walk: 'dot', bike: 'dot',
    car: 'car', flight: 'air'
  };

  var STYLE = {
    rail: { color: '#121212', weight: 4, opacity: 0.92 },
    bus: { color: '#14532d', weight: 3.6, opacity: 0.95, dashArray: '2 7', lineCap: 'round' },
    ferry: { color: '#1f5f8b', weight: 3.4, opacity: 0.9, dashArray: '1 8', lineCap: 'round' },
    dot: { color: '#6f6f68', weight: 2.6, opacity: 0.95, dashArray: '5 6', lineCap: 'round' },
    car: { color: '#a08a4b', weight: 3, opacity: 0.92 },
    air: { color: '#5c5c58', weight: 3, opacity: 0.85, dashArray: '10 8' }
  };

  var CURRENT_STYLE = { color: '#14532d', weight: 7, opacity: 0.3 };

  function tone(mode) { return TONE[mode] || 'bus'; }

  function decodeLeg(raw) {
    if (!raw) return null;
    if (typeof raw === 'object') return raw;
    try { return JSON.parse(raw); } catch (e) { return null; }
  }

  /** 컨테이너 하나에 붙는 지도 인스턴스 */
  function create(el, options) {
    if (!el) return null;
    var opts = options || {};
    var state = { plan: null, days: [], legs: [], points: [], day: 'all', currentLeg: null, done: {} };
    var legLayers = {};   // legId -> { line, halo }
    var pointLayers = {}; // pointId -> marker
    var markers = [];
    var tilesLoaded = false;
    var tileTimer = null;
    var pickMode = false;
    var onPick = null;
    var onPointClick = null;
    var onLegClick = null;
    var locationLayer = null;
    var nearbyGroup = null;      // 주변 추천 핀 (경로 재그리기에도 남습니다)
    var nearbyMarkers = {};
    var onNearbySelect = null;

    var map = L.map(el, {
      zoomControl: true,
      scrollWheelZoom: false,
      attributionControl: true,
      minZoom: 3,
      maxZoom: 19,
      /* 애니메이션 줌은 레이아웃 전환(스튜디오 분할·시트) 중 멈출 수 있어 끕니다 */
      zoomAnimation: false,
      fadeAnimation: false,
      markerZoomAnimation: false,
      preferCanvas: false
    });
    map.setView([36.4, 127.9], 6);

    var tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'
    }).addTo(map);

    function markTiles() {
      tilesLoaded = true;
      if (tileTimer) { clearTimeout(tileTimer); tileTimer = null; }
      el.classList.remove('routemap__canvas--notiles');
    }
    tiles.on('tileload', function () {
      if (!tilesLoaded) markTiles();
    });
    tileTimer = setTimeout(function () {
      if (!tilesLoaded) {
        el.classList.add('routemap__canvas--notiles');
        var note = el.parentElement && el.parentElement.querySelector('[data-map-note]');
        if (note) note.hidden = false;
      }
    }, 6000);

    /* ---------------- 모델 정규화 ---------------- */
    function normalize(plan) {
      state.plan = plan;
      state.days = [];
      state.legs = [];
      state.points = [];
      var seq = 0;

      (plan.days || []).forEach(function (day, dayIndex) {
        var row = { id: day.id || ('day' + (dayIndex + 1)), label: day.label || ((dayIndex + 1) + '일차'),
                    title: day.title || '', index: dayIndex + 1, steps: [] };
        (day.steps || []).forEach(function (step, stepIndex) {
          var stepId = step.id || (row.id + '-s' + stepIndex);
          var leg = decodeLeg(step.leg);
          var point = leg && leg.to ? { name: leg.to.name, lat: leg.to.lat, lng: leg.to.lng }
                    : (step.place && step.place.lat != null ? step.place : null);
          var entry = {
            id: stepId, index: seq + 1, time: step.time || '',
            type: step.type || '', title: step.title || '',
            dayId: row.id, dayLabel: row.label, dayIndex: dayIndex + 1,
            lat: point ? Number(point.lat) : null,
            lng: point ? Number(point.lng) : null,
            name: point ? point.name : (step.title || ''),
            leg: leg, place: step.place || null, done: !!step.done
          };
          if (entry.lat != null && entry.lng != null) { state.points.push(entry); seq++; }
          if (leg && leg.from && leg.to) {
            state.legs.push({
              id: stepId,
              stepId: stepId, dayLabel: row.label, dayIndex: dayIndex + 1,
              time: step.time || '', leg: leg, done: !!step.done,
              from: leg.from, to: leg.to
            });
          }
          row.steps.push(entry);
        });
        state.days.push(row);
      });
    }

    /* ---------------- 렌더 ---------------- */
    function clearLayers() {
      Object.keys(legLayers).forEach(function (key) {
        legLayers[key].forEach(function (layer) { map.removeLayer(layer); });
      });
      Object.keys(pointLayers).forEach(function (key) { map.removeLayer(pointLayers[key]); });
      if (locationLayer) { map.removeLayer(locationLayer); locationLayer = null; }
      legLayers = {};
      pointLayers = {};
      markers = [];
    }

    function visibleDay(index) {
      return state.day === 'all' || String(state.day) === String(index);
    }

    function drawLegs() {
      state.legs.forEach(function (row) {
        if (!visibleDay(row.dayIndex)) return;
        var from = row.from, to = row.to;
        if (from.lat == null || to.lat == null) return;
        var latlngs = [[Number(from.lat), Number(from.lng)], [Number(to.lat), Number(to.lng)]];
        var toneName = tone(row.leg.mode);
        var style = L.extend({}, STYLE[toneName] || STYLE.bus);
        var current = state.currentLeg === row.id;
        if (row.done) { style.opacity = Math.min(style.opacity, 0.32); }
        var halo = null;
        if (current) {
          halo = L.polyline(latlngs, L.extend({}, CURRENT_STYLE, { interactive: false })).addTo(map);
        }
        var line = L.polyline(latlngs, L.extend({}, style, {
          className: 'rm-line rm-line--' + toneName + (current ? ' is-current' : '')
        })).addTo(map);
        line.on('click', function () {
          state.currentLeg = row.id;
          paint();
          if (onLegClick) onLegClick(row);
        });
        line.bindTooltip(
          (row.leg.from.name + ' → ' + row.leg.to.name) +
          (row.leg.expectedMin != null ? ' · 약 ' + row.leg.expectedMin + '분' : ''),
          { sticky: true, direction: 'top', className: 'rm-tip' }
        );
        legLayers[row.id] = halo ? [halo, line] : [line];
      });
    }

    function pinHtml(point, current) {
      var toneName = point.leg ? tone(point.leg.mode) : 'stop';
      var cls = 'rm-pin rm-pin--' + toneName + (current ? ' is-current' : '') + (point.done ? ' is-done' : '');
      return '<span class="' + cls + '" aria-hidden="true">' + point.index + '</span>';
    }

    function drawPoints() {
      state.points.forEach(function (point) {
        if (!visibleDay(point.dayIndex)) return;
        var current = point.id === currentPointId();
        var marker = L.marker([point.lat, point.lng], {
          icon: L.divIcon({
            className: 'rm-pin-wrap',
            html: pinHtml(point, current),
            iconSize: [26, 26],
            iconAnchor: [13, 13]
          }),
          riseOnHover: true,
          keyboard: true,
          title: point.name,
          alt: point.name
        }).addTo(map);
        marker.bindTooltip(point.dayLabel + ' ' + point.time + ' · ' + point.name, {
          direction: 'top', offset: [0, -10], className: 'rm-tip'
        });
        marker.on('click', function () {
          state.currentLeg = null;
          paint();
          if (onPointClick) onPointClick(point);
        });
        pointLayers[point.id] = marker;
        markers.push(marker);
      });
    }

    function currentPointId() {
      return state.currentLeg || null;
    }

    /* ---------------- 주변 추천 핀 ---------------- */
    function ensureNearbyGroup() {
      if (!nearbyGroup) nearbyGroup = L.layerGroup().addTo(map);
      return nearbyGroup;
    }

    function setNearby(list, options) {
      if (options && options.onSelect) onNearbySelect = options.onSelect;
      var group = ensureNearbyGroup();
      group.clearLayers();
      nearbyMarkers = {};
      (list || []).forEach(function (item) {
        if (item.lat == null || item.lng == null) return;
        var marker = L.marker([Number(item.lat), Number(item.lng)], {
          icon: L.divIcon({
            className: 'rm-near-wrap',
            html: '<span class="rm-near" data-kind="' + (item.kind || '명소') + '" data-open="' + (item.open ? 'open' : 'closed') + '" aria-hidden="true"></span>',
            iconSize: [18, 18],
            iconAnchor: [9, 9]
          }),
          zIndexOffset: -200,
          riseOnHover: true,
          keyboard: true,
          title: item.name,
          alt: item.name
        });
        marker.bindTooltip(item.name + (item.label ? ' · ' + item.label : ''), {
          direction: 'top', offset: [0, -8], className: 'rm-tip'
        });
        marker.on('click', function () {
          if (onNearbySelect) onNearbySelect(item);
        });
        marker.addTo(group);
        nearbyMarkers[item.id] = marker;
      });
      return group;
    }

    function clearNearby() {
      if (nearbyGroup) nearbyGroup.clearLayers();
      nearbyMarkers = {};
    }

    function focusNearby(id) {
      Object.keys(nearbyMarkers).forEach(function (key) {
        var layer = nearbyMarkers[key];
        if (layer && layer.closeTooltip) layer.closeTooltip();
      });
      var target = nearbyMarkers[id];
      if (target && target.openTooltip) target.openTooltip();
    }

    function paint() {
      clearLayers();
      drawLegs();
      drawPoints();
      if (locationLayer) { var l = locationLayer; locationLayer = null; map.removeLayer(l); }
      map.getContainer().setAttribute('data-current', state.currentLeg || '');
    }

    /* ---------------- 시야 ---------------- */
    function fitAll(maxZoom) {
      map.invalidateSize();
      var bounds = L.latLngBounds([]);
      state.points.forEach(function (p) {
        if (visibleDay(p.dayIndex)) bounds.extend([p.lat, p.lng]);
      });
      state.legs.forEach(function (row) {
        if (!visibleDay(row.dayIndex)) return;
        if (row.from.lat != null) bounds.extend([row.from.lat, row.from.lng]);
        if (row.to.lat != null) bounds.extend([row.to.lat, row.to.lng]);
      });
      if (!bounds.isValid()) return;
      map.fitBounds(bounds, { padding: [26, 26], maxZoom: maxZoom || 13 });
    }

    function focusLeg(legId, options) {
      state.currentLeg = legId;
      paint();
      for (var i = 0; i < state.legs.length; i++) {
        var row = state.legs[i];
        if (row.id !== legId) continue;
        if (options && options.center === false) return row;
        map.fitBounds(L.latLngBounds([
          [Number(row.from.lat), Number(row.from.lng)],
          [Number(row.to.lat), Number(row.to.lng)]
        ]), { padding: [40, 40], maxZoom: 14, animate: true });
        return row;
      }
      return null;
    }

    function setDay(day) {
      state.day = (day == null || day === 'all') ? 'all' : String(day);
      paint();
      fitAll();
    }

    function setPlan(plan, options) {
      normalize(plan || { days: [] });
      if (options && options.day != null) state.day = options.day === 'all' ? 'all' : String(options.day);
      paint();
      if (!options || options.fit !== false) fitAll();
    }

    /* ---------------- 추가 기능 ---------------- */
    function showLocation(btn) {
      return new Promise(function (resolve, reject) {
        if (!navigator.geolocation) {
          reject(new Error('이 브라우저에서는 위치를 쓸 수 없습니다.'));
          return;
        }
        navigator.geolocation.getCurrentPosition(function (pos) {
          var latlng = [pos.coords.latitude, pos.coords.longitude];
          if (locationLayer) map.removeLayer(locationLayer);
          locationLayer = L.layerGroup([
            L.circle(latlng, {
              radius: Math.min(pos.coords.accuracy || 60, 400),
              color: '#1f5f8b', weight: 1, opacity: 0.5, fillColor: '#1f5f8b', fillOpacity: 0.1
            }),
            L.circleMarker(latlng, {
              radius: 7, color: '#ffffff', weight: 2.5, fillColor: '#1f5f8b', fillOpacity: 1
            })
          ]).addTo(map);
          locationLayer.getLayers()[1].bindTooltip('내 위치', { direction: 'top', offset: [0, -8] });
          map.setView(latlng, Math.max(map.getZoom(), 13), { animate: true });
          /* 가장 가까운 지점 표시 */
          var nearest = null, best = Infinity;
          state.legs.forEach(function (row) {
            [row.from, row.to].forEach(function (p) {
              if (p.lat == null) return;
              var d = Math.pow(p.lat - latlng[0], 2) + Math.pow(p.lng - latlng[1], 2);
              if (d < best) { best = d; nearest = p.name; }
            });
          });
          resolve({ latlng: latlng, nearest: nearest });
        }, function (err) {
          var msg = '위치를 가져오지 못했습니다.';
          if (err && err.code === 1) msg = '위치 권한이 꺼져 있습니다. 브라우저 설정에서 허용해 주세요.';
          else if (err && err.code === 2) msg = '위치를 확인할 수 없습니다. 실내라면 잠시 뒤 다시 시도해 주세요.';
          else if (err && err.code === 3) msg = '위치 확인 시간이 초과되었습니다.';
          reject(new Error(msg));
        }, { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 });
      });
    }

    /* 지도 클릭으로 좌표 찍기 (플랜 스튜디오) */
    map.on('click', function (e) {
      if (!pickMode) return;
      if (onPick) onPick({ lat: e.latlng.lat, lng: e.latlng.lng });
      setPick(false);
    });

    function setPick(on, callback) {
      pickMode = !!on;
      if (callback) onPick = callback;
      el.classList.toggle('routemap__canvas--picking', pickMode);
    }

    function invalidate() { map.invalidateSize(); }

    function destroy() { map.remove(); }

    return {
      map: map,
      setPlan: setPlan,
      setDay: setDay,
      focusLeg: focusLeg,
      fitAll: fitAll,
      paint: paint,
      showLocation: showLocation,
      setNearby: setNearby,
      clearNearby: clearNearby,
      focusNearby: focusNearby,
      setPick: setPick,
      invalidate: invalidate,
      destroy: destroy,
      state: state,
      onPointClick: function (fn) { onPointClick = fn; },
      onLegClick: function (fn) { onLegClick = fn; },
      setCurrent: function (legId) { state.currentLeg = legId; paint(); },
      setDone: function (doneMap) { Object.keys(doneMap || {}).forEach(function (k) { state.done[k] = true; }); paint(); }
    };
  }

  window.TripMap = {
    create: create,
    tone: tone,
    style: STYLE
  };
})();
