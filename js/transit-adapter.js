/*!
 * transit-adapter.js — 트립플로우 실시간 교통 어댑터 (모듈형, 의존성 없음)
 * ---------------------------------------------------------------------------
 * 목적
 *  1) 각 이동 구간(leg)의 지도 딥링크(네이버/카카오/구글 대중교통 길찾기)를 만든다.
 *  2) 실시간 도착·소요 정보를 주는 "프로바이더"를 꽂아 넣을 수 있게 한다.
 *  3) 프로바이더가 없거나, 느리거나, 실패해도 UI가 깨지지 않도록
 *     항상 정적 예상치(estimatedMin)로 안전하게 폴백한다.
 *
 * 프로바이더 계약
 *   adapter.registerProvider({
 *     id: 'tago',                       // 고유 id
 *     label: 'TAGO 버스도착정보',         // 화면 표기용 출처 이름
 *     supports(leg) { return true },    // 이 구간을 처리할 수 있는지
 *     async fetchEta(leg) {             // { minutes, text?, detail?, updatedAt? } 반환
 *       return { minutes: 7, detail: '3정류장 전' };
 *     }
 *   });
 *
 * 사용
 *   const adapter = new TripTransit.Adapter(window.TRIP_TRANSIT_CONFIG);
 *   adapter.mountAll(document);           // [data-leg] 요소를 모두 채운다
 *
 * 브라우저 전역: window.TripTransit = { Adapter, buildLinks, MODE_LABEL, version }
 */
(function (global) {
  'use strict';

  var VERSION = '1.0.0';

  var MODE_LABEL = {
    bus: '버스', subway: '지하철', train: '기차', ferry: '여객선',
    flight: '항공', walk: '도보', car: '자동차', tram: '노면전차', bike: '자전거', mixed: '대중교통(환승)'
  };
  // 화면 표식은 이모지 대신 짧은 텍스트를 씁니다(에디토리얼 톤).
  // 아이콘이 필요한 화면은 tools/build.py · js/main.js 의 선 SVG(MODE_ICON)를 사용하세요.
  var MODE_GLYPH = {
    bus: '버스', subway: '지하철', train: '철도', ferry: '여객선', flight: '항공',
    walk: '도보', car: '자동차', tram: '열차', bike: '자전거', mixed: '환승'
  };

  /* ---------------------------------------------------------------------
   * 지도 딥링크
   * 세 지도 서비스의 공개 URL 형식만 사용하며, API 키가 필요 없다.
   * ------------------------------------------------------------------- */
  function enc(value) {
    return encodeURIComponent(String(value == null ? '' : value));
  }

  function coord(point) {
    if (!point) return null;
    var lat = Number(point.lat);
    var lng = Number(point.lng);
    if (!isFinite(lat) || !isFinite(lng)) return null;
    return { lat: lat, lng: lng, name: point.name || '' };
  }

  /**
   * 이동 구간 → 지도 링크 모음
   * @param {{from:object,to:object,mode?:string}} leg
   * @returns {{naver:string,kakao:string,google:string}|null}
   */
  function buildLinks(leg) {
    if (!leg) return null;
    var from = coord(leg.from);
    var to = coord(leg.to);
    if (!from || !to) return null;

    // 네이버 지도: 좌표 + 이름 기반 길찾기 (대중교통 경로 탭)
    var naver = 'https://map.naver.com/p/directions/' +
      from.lng + ',' + from.lat + ',' + enc(from.name || '출발') +
      '/-/' + to.lng + ',' + to.lat + ',' + enc(to.name || '도착') +
      '/-/transit';

    // 카카오맵: 공개 링크(link/from … /to …) 형식
    var kakao = 'https://map.kakao.com/link/from/' +
      enc(from.name || '출발') + ',' + from.lat + ',' + from.lng +
      '/to/' + enc(to.name || '도착') + ',' + to.lat + ',' + to.lng;

    // 구글 지도: 공식 Maps URL API (travelmode=transit)
    var google = 'https://www.google.com/maps/dir/?api=1' +
      '&origin=' + from.lat + ',' + from.lng +
      '&destination=' + to.lat + ',' + to.lng +
      '&travelmode=' + (leg.mode === 'walk' ? 'walking' : 'transit') +
      '&hl=ko';

    return { naver: naver, kakao: kakao, google: google };
  }

  /* ---------------------------------------------------------------------
   * 기본 프로바이더: 정적 예상치 (항상 사용 가능한 폴백)
   * ------------------------------------------------------------------- */
  function staticEstimateProvider() {
    return {
      id: 'estimate',
      label: '정적 예상치',
      priority: 100,
      supports: function (leg) {
        return Boolean(leg && (leg.expectedMin != null || leg.expectedText));
      },
      fetchEta: function (leg) {
        return {
          minutes: leg.expectedMin != null ? Number(leg.expectedMin) : null,
          text: leg.expectedText || null,
          detail: leg.route ? leg.route : null
        };
      }
    };
  }

  /* ---------------------------------------------------------------------
   * 데모 프로바이더 (기본 비활성)
   *   실제 API 키 없이 "실시간 연동" 상태의 UI를 확인하기 위한 것.
   *   화면에는 반드시 '데모 데이터'라고 표시된다.
   * ------------------------------------------------------------------- */
  function demoProvider() {
    return {
      id: 'demo',
      label: '데모 실시간 데이터',
      priority: 10,
      isDemo: true,
      supports: function (leg) { return Boolean(leg); },
      fetchEta: function (leg) {
        var base = leg.expectedMin != null ? Number(leg.expectedMin) : 15;
        // 결정적이되 매 호출마다 조금씩 달라지는 값 (데모용)
        var jitter = (Math.floor(Date.now() / 15000) % 5) - 2;
        var minutes = Math.max(1, Math.round(base * 0.18) + jitter);
        return {
          minutes: minutes,
          detail: [2, 3, 4, 5, 7][Math.floor(Date.now() / 15000) % 5] + '정류장 전'
        };
      }
    };
  }

  /* ---------------------------------------------------------------------
   * 예시 프로바이더 팩토리 (README 참고)
   *   - createTagoProvider : 국토교통부 TAGO 버스도착정보 (공공데이터포털)
   *   - createGoogleRoutesProvider : Google Routes API (실시간 대중교통 소요)
   * 둘 다 서버리스 프록시를 거쳐야 CORS/키 노출 문제를 피할 수 있다.
   * ------------------------------------------------------------------- */
  function createTagoProvider(options) {
    var opt = options || {};
    var endpoint = opt.endpoint ||
      'https://apis.data.go.kr/1613000/ArvlInfoInqireService/getSttnAcctoArvlPrearngeInfoList';
    return {
      id: 'tago',
      label: 'TAGO 버스도착정보',
      priority: 1,
      supports: function (leg) {
        return Boolean(leg && leg.mode === 'bus' && leg.tago && leg.tago.nodeId);
      },
      fetchEta: function (leg) {
        var tago = leg.tago || {};
        var url = endpoint + '?serviceKey=' + enc(opt.apiKey || '') +
          '&cityCode=' + enc(tago.cityCode || opt.cityCode || '') +
          '&nodeId=' + enc(tago.nodeId) +
          '&numOfRows=20&pageNo=1&_type=json';
        return fetchJson(url, opt.timeoutMs).then(function (data) {
          var items = (((data || {}).response || {}).body || {}).items || {};
          var list = items.item || [];
          if (!Array.isArray(list)) list = [list];
          var wanted = tago.routeNo || leg.routeNo;
          var picked = list.filter(function (it) {
            return !wanted || String(it.routeno) === String(wanted);
          })[0] || list[0];
          if (!picked || picked.arrtime == null) {
            throw new Error('도착 정보 없음');
          }
          var seconds = Number(picked.arrtime);
          return {
            minutes: Math.max(1, Math.round(seconds / 60)),
            detail: picked.routeno ? String(picked.routeno) + '번 버스' : null,
            updatedAt: new Date()
          };
        });
      }
    };
  }

  function createGoogleRoutesProvider(options) {
    var opt = options || {};
    return {
      id: 'google-routes',
      label: 'Google 경로 API',
      priority: 2,
      supports: function (leg) {
        return Boolean(leg && leg.from && leg.to && opt.apiKey);
      },
      fetchEta: function (leg) {
        // 서버 프록시(opt.endpoint)가 있으면 그쪽으로, 없으면 직접 호출
        var proxy = opt.endpoint;
        if (proxy) {
          var q = '?origin=' + coord(leg.from).lat + ',' + coord(leg.from).lng +
            '&destination=' + coord(leg.to).lat + ',' + coord(leg.to).lng +
            '&mode=transit';
          return fetchJson(proxy + q, opt.timeoutMs).then(parseRoutes);
        }
        var body = {
          origin: { location: { latLng: { latitude: coord(leg.from).lat, longitude: coord(leg.from).lng } } },
          destination: { location: { latLng: { latitude: coord(leg.to).lat, longitude: coord(leg.to).lng } } },
          travelMode: 'TRANSIT',
          routingPreference: 'LESS_WALKING',
          computeAlternativeRoutes: false,
          languageCode: 'ko'
        };
        return fetchJson('https://routes.googleapis.com/directions/v2:computeRoutes', opt.timeoutMs, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': opt.apiKey || '',
            'X-Goog-FieldMask': 'routes.duration,routes.legs.steps.transitDetails'
          },
          body: JSON.stringify(body)
        }).then(parseRoutes);
      }
    };

    function parseRoutes(data) {
      var route = (data && data.routes && data.routes[0]) || null;
      if (!route || !route.duration) throw new Error('경로 없음');
      var seconds = parseInt(String(route.duration).replace('s', ''), 10);
      return {
        minutes: Math.max(1, Math.round(seconds / 60)),
        detail: '구글 경로 기준',
        updatedAt: new Date()
      };
    }
  }

  function fetchJson(url, timeoutMs, init) {
    var to = timeoutMs || 4500;
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { if (controller) controller.abort(); }, to);
    var opts = init || {};
    if (controller) opts.signal = controller.signal;
    return fetch(url, opts).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    }).then(function (data) {
      clearTimeout(timer);
      return data;
    }, function (err) {
      clearTimeout(timer);
      throw err;
    });
  }

  /* ---------------------------------------------------------------------
   * Adapter
   * ------------------------------------------------------------------- */
  function Adapter(config) {
    this.config = config || {};
    this.providers = [];
    this.cache = new Map();
    this.cacheTtl = this.config.cacheTtlMs || 30000;

    // 데모 모드: config.demo === true 이거나 URL에 ?live=demo 가 있을 때
    var demoOn = this.config.demo === true;
    try {
      if (window.location.search.indexOf('live=demo') !== -1) demoOn = true;
    } catch (e) { /* 무시 */ }

    if (demoOn) this.providers.push(demoProvider());

    // config.providers 에 정의된 프로바이더 활성화
    var cfg = this.config.providers || {};
    if (cfg.tago && cfg.tago.enabled) this.providers.push(createTagoProvider(cfg.tago));
    if (cfg.googleRoutes && cfg.googleRoutes.enabled) this.providers.push(createGoogleRoutesProvider(cfg.googleRoutes));

    // 폴백은 항상 마지막
    this.providers.push(staticEstimateProvider());
    this._sort();
  }

  Adapter.prototype._sort = function () {
    this.providers.sort(function (a, b) { return (a.priority || 50) - (b.priority || 50); });
  };

  Adapter.prototype.registerProvider = function (provider) {
    if (!provider || !provider.id) throw new Error('provider.id 가 필요합니다');
    this.providers = this.providers.filter(function (p) { return p.id !== provider.id; });
    this.providers.push(provider);
    this._sort();
    return this;
  };

  Adapter.prototype.unregisterProvider = function (id) {
    this.providers = this.providers.filter(function (p) { return p.id !== id; });
    return this;
  };

  Adapter.prototype._providerFor = function (leg) {
    for (var i = 0; i < this.providers.length; i++) {
      var p = this.providers[i];
      try {
        if (p.supports && p.supports(leg)) return p;
      } catch (e) { /* supports 오류는 무시하고 다음 후보 */ }
    }
    return null;
  };

  /**
   * 한 구간의 상태를 해석한다.
   * @returns {Promise<{state:'live'|'estimated'|'unavailable',minutes:?number,text:string,detail?:string,source:string,demo?:boolean,updatedAt:Date}>}
   */
  Adapter.prototype.resolve = function (leg, options) {
    var self = this;
    var opt = options || {};
    var key = leg && (leg.id || (leg.from && leg.from.name) + '>' + (leg.to && leg.to.name));
    var now = Date.now();

    if (!opt.force && key && this.cache.has(key)) {
      var hit = this.cache.get(key);
      if (now - hit.at < this.cacheTtl) return Promise.resolve(hit.value);
    }

    var provider = this._providerFor(leg);
    if (!provider) {
      return Promise.resolve(this._remember(key, {
        state: 'unavailable', minutes: null,
        text: '실시간 정보 없음', source: '데이터 없음'
      }));
    }

    return Promise.resolve()
      .then(function () { return provider.fetchEta(leg); })
      .then(function (eta) {
        var minutes = eta && eta.minutes != null ? Math.round(Number(eta.minutes)) : null;
        var value = {
          state: minutes == null ? 'estimated' : (provider.id === 'estimate' ? 'estimated' : 'live'),
          minutes: minutes,
          text: minutes == null ? '시간 정보 없음' : minutes + '분',
          detail: eta && eta.detail || null,
          source: provider.label,
          demo: Boolean(provider.isDemo),
          updatedAt: new Date()
        };
        return self._remember(key, value);
      })
      .catch(function () {
        // 실패하면 정적 예상치로 폴백 (UI 는 그대로 동작)
        var fallback = staticEstimateProvider();
        var eta = fallback.supports(leg) ? fallback.fetchEta(leg) : {};
        return self._remember(key, {
          state: 'unavailable',
          minutes: eta.minutes != null ? Math.round(Number(eta.minutes)) : null,
          text: eta.minutes != null ? '예상 ' + Math.round(Number(eta.minutes)) + '분' : '정보 없음',
          detail: null,
          source: '실시간 연결 실패 · 예상치',
          failed: true,
          updatedAt: new Date()
        });
      });
  };

  Adapter.prototype._remember = function (key, value) {
    if (key) this.cache.set(key, { at: Date.now(), value: value });
    return value;
  };

  /* --------------------------- DOM 마운트 --------------------------- */
  Adapter.prototype.mount = function (el, leg, options) {
    if (!el || !leg) return Promise.resolve(null);
    var self = this;
    var statusEl = el.querySelector('[data-leg-status]');
    var sourceEl = el.querySelector('[data-leg-source]');
    if (statusEl) statusEl.setAttribute('data-state', 'loading');

    return this.resolve(leg, options).then(function (res) {
      if (statusEl) {
        statusEl.setAttribute('data-state', res.state);
        var label = statusEl.querySelector('[data-leg-status-text]') || statusEl;
        if (res.state === 'live') {
          label.textContent = res.minutes != null ? '실시간 ' + res.text : res.text;
        } else if (res.minutes != null) {
          label.textContent = '예상 ' + res.text;
        } else {
          label.textContent = res.text;
        }
      }
      if (sourceEl) {
        var bits = ['출처: ' + res.source];
        if (res.detail) bits.push(res.detail);
        if (res.demo) bits.push('데모 데이터');
        if (res.updatedAt) bits.push('조회 ' + formatTime(res.updatedAt));
        sourceEl.textContent = bits.join(' · ');
      }
      var button = el.querySelector('[data-leg-refresh]');
      if (button) button.disabled = false;
      return res;
    }).catch(function () {
      if (statusEl) statusEl.setAttribute('data-state', 'unavailable');
      return null;
    });
  };

  Adapter.prototype.mountAll = function (root, options) {
    var scope = root || document;
    var self = this;
    var nodes = scope.querySelectorAll('[data-leg]');
    var tasks = [];
    Array.prototype.forEach.call(nodes, function (el) {
      var raw = el.getAttribute('data-leg');
      var leg;
      try { leg = JSON.parse(raw); } catch (e) { return; }
      tasks.push(self.mount(el, leg, options));

      var refresh = el.querySelector('[data-leg-refresh]');
      if (refresh && !refresh.dataset.bound) {
        refresh.dataset.bound = '1';
        refresh.addEventListener('click', function () {
          refresh.disabled = true;
          self.mount(el, leg, { force: true });
        });
      }
    });
    return Promise.all(tasks);
  };

  function formatTime(date) {
    try {
      return new Intl.DateTimeFormat('ko-KR', {
        hour: '2-digit', minute: '2-digit', hour12: false
      }).format(date);
    } catch (e) {
      return date.toTimeString().slice(0, 5);
    }
  }

  /* --------------------------- 내보내기 --------------------------- */
  global.TripTransit = {
    version: VERSION,
    Adapter: Adapter,
    buildLinks: buildLinks,
    MODE_LABEL: MODE_LABEL,
    MODE_GLYPH: MODE_GLYPH,
    createTagoProvider: createTagoProvider,
    createGoogleRoutesProvider: createGoogleRoutesProvider
  };
})(typeof window !== 'undefined' ? window : this);
