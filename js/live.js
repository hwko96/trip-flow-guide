/*!
 * live.js — 모바일 실시간 이동 대응 (Live Companion) + 지도 연동
 *  - 진행 추적: 단계별 '완료' → 현재 이동 구간이 지도·하단 바에서 함께 넘어갑니다
 *  - 시간 밀림 대응: +15분 / +30분 / +1시간 / 원래대로 → 남은 단계 출발 시각 재계산
 *  - 변수 대응(플랜B): 구간에 준비된 대안으로 1탭 교체, 지도 선과 시간표가 같이 바뀝니다
 *  - 내 위치: navigator.geolocation, 거부·실패 시 안내 문구를 띄웁니다
 */
(function () {
  'use strict';

  var TT = window.TripTransit || null;

  function toMin(value) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(value || '').trim());
    return m ? (Number(m[1]) * 60 + Number(m[2])) : null;
  }
  function toHHMM(min) {
    if (min == null || isNaN(min)) return '';
    var m = ((Math.round(min) % 1440) + 1440) % 1440;
    var h = Math.floor(m / 60);
    var mm = m % 60;
    return (h < 10 ? '0' : '') + h + ':' + (mm < 10 ? '0' : '') + mm;
  }
  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function qsa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function isMobile() { return window.matchMedia('(max-width: 767px)').matches; }

  var MODE_LABEL = {
    bus: '버스', subway: '지하철', train: '철도', ferry: '여객선', flight: '항공',
    walk: '도보', car: '자동차', tram: '열차', bike: '자전거', mixed: '환승'
  };

  /* ---------------- 모델 ---------------- */
  /** 가이드 JSON → 플랜 모델 (플랜 스튜디오와 같은 모양) */
  function buildPlanFromGuide(guide) {
    return {
      v: 1,
      id: guide.slug,
      title: guide.title,
      shortTitle: guide.shortTitle,
      region: guide.region,
      regionLabel: guide.regionLabel,
      area: guide.area,
      city: guide.city,
      themes: guide.themes || [],
      days: (guide.days || []).map(function (day, di) {
        return {
          id: day.id || ('day' + (di + 1)),
          label: day.label || ((di + 1) + '일차'),
          title: day.title || '',
          steps: (day.steps || []).map(function (step, si) {
            return {
              id: day.id ? (day.id + '-s' + (si + 1)) : ('d' + (di + 1) + '-s' + (si + 1)),
              time: step.time,
              type: step.type || '이동',
              title: step.title,
              body: step.body || '',
              tips: step.tips || [],
              meta: step.meta || '',
              place: step.place || null,
              leg: step.leg || null,
              done: false,
              altIndex: null
            };
          })
        };
      })
    };
  }

  function eachStep(plan, fn) {
    (plan.days || []).forEach(function (day) {
      (day.steps || []).forEach(function (step) { fn(step, day); });
    });
  }

  function eachLeg(plan, fn) {
    eachStep(plan, function (step, day) {
      if (step.leg && step.leg.from && step.leg.to) fn(step, day);
    });
  }

  function effectiveLeg(step) {
    var leg = step.leg;
    if (!leg) return null;
    if (step.altIndex == null || !leg.alt) return leg;
    var alt = Array.isArray(leg.alt) ? leg.alt[step.altIndex] : leg.alt;
    if (!alt) return leg;
    var merged = {};
    Object.keys(leg).forEach(function (k) { merged[k] = leg[k]; });
    ['mode', 'route', 'expectedMin', 'fare', 'liveUrl', 'liveLabel'].forEach(function (k) {
      if (alt[k] != null) merged[k] = alt[k];
    });
    if (alt.to) merged.to = alt.to;
    if (alt.from) merged.from = alt.from;
    merged.__alt = alt.label || '대안';
    merged.__base = { route: leg.route, mode: leg.mode, expectedMin: leg.expectedMin };
    return merged;
  }

  function legKey(step, day) { return (day.id || day.label) + ':' + step.id; }

  /* ---------------- 타임라인 렌더 (플랜 스튜디오 · live.html) ---------------- */
  function legMarkup(step, day, leg) {
    var e = leg;
    var detail = [];
    if (e.route) detail.push(esc(e.route));
    if (e.fare) detail.push(esc(e.fare));
    var altBadge = step.altIndex != null ? '<span class="lbadge lbadge--alt">플랜B</span>' : '';
    var lines = e.route ? String(e.route) : '';
    var badgeMatch = /(\d+)\s*호선/.exec(lines);
    var lineBadge = badgeMatch ? '<span class="lbadge">' + badgeMatch[1] + '</span>' : '';
    return '<div class="leg" data-leg-id="' + esc(step.id) + '" data-leg-when="' + esc(day.label + ' ' + step.time)
      + '" data-leg-index="' + esc(step.id) + '">'
      + '<div class="leg__top">'
      + '<span class="leg__lines">' + lineBadge + altBadge
      + '<span class="leg__mode" data-leg-mode>' + esc(MODE_LABEL[e.mode] || '이동') + '</span></span>'
      + '<span class="leg__depart" data-leg-depart>출발 ' + esc(step.time) + '</span>'
      + '<span class="leg__status" data-leg-status data-state="estimated"><span class="dot" aria-hidden="true"></span>'
      + '<span data-leg-status-text>' + (e.expectedMin != null ? '예상 ' + e.expectedMin + '분' : '예상치 없음') + '</span></span>'
      + '</div>'
      + '<p class="leg__path"><b>' + esc(e.from.name) + '</b><span class="arrow" aria-hidden="true">→</span><b>' + esc(e.to.name) + '</b></p>'
      + '<p class="leg__detail" data-leg-detail>' + detail.join(' · ') + '</p>'
      + '</div>';
  }

  function renderTimeline(plan, root) {
    if (!root) return;
    var html = (plan.days || []).map(function (day, di) {
      var steps = (day.steps || []).map(function (step, si) {
        var leg = effectiveLeg(step);
        var tips = (step.tips && step.tips.length)
          ? '<ul class="step__tips">' + step.tips.slice(0, 2).map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>'
          : '';
        return '<li class="step" data-step-id="' + esc(step.id) + '" data-step-time="' + esc(step.time)
          + '" data-day-index="' + (di + 1) + '">'
          + '<div class="step__time" data-step-time-text>' + esc(step.time) + '</div>'
          + '<div class="step__main">'
          + '<div class="step__top"><span class="step__type" data-type="' + esc(step.type) + '">' + esc(step.type) + '</span>'
          + (step.meta ? '<span class="step__meta">' + esc(step.meta) + '</span>' : '')
          + '<button class="step__done" type="button" data-step-done aria-pressed="false">완료</button></div>'
          + '<h3 class="step__title">' + esc(step.title) + '</h3>'
          + (step.body ? '<p class="step__body">' + esc(step.body) + '</p>' : '')
          + tips
          + (leg ? legMarkup(step, day, leg) : '')
          + '</div></li>';
      }).join('');
      var dnum = di + 1;
      var total = (plan.days || []).length;
      var pager = '<nav class="daypager" aria-label="일차 페이지 넘기기">'
        + '<button class="daypager__btn" type="button" data-day-pager="prev"' + (dnum <= 1 ? ' disabled aria-disabled="true"' : '') + '>이전 날</button>'
        + '<span class="daypager__pos">' + (dnum < 10 ? '0' : '') + dnum + ' / ' + (total < 10 ? '0' : '') + total + '</span>'
        + '<button class="daypager__btn" type="button" data-day-pager="next"' + (dnum >= total ? ' disabled aria-disabled="true"' : '') + '>다음 날</button>'
        + '</nav>';
      return '<section class="day live-day" data-day-index="' + dnum + '" data-day-label="' + esc(day.label || '') + '" aria-labelledby="live-day-' + esc(day.id) + '">'
        + '<header class="day__head"><p class="day__label">CHAPTER ' + (dnum < 10 ? '0' : '') + dnum + '<span>' + esc(day.label || '') + '</span>'
        + '<span class="day__page">p.' + (dnum < 10 ? '0' : '') + dnum + ' / ' + (total < 10 ? '0' : '') + total + '</span></p>'
        + '<h2 id="live-day-' + esc(day.id) + '">' + esc(day.title || day.label) + '</h2></header>'
        + '<ol class="steps">' + steps + '</ol>' + pager + '</section>';
    }).join('');
    root.innerHTML = '<div class="live-timeline">' + html + '</div>';
    decorateSteps(root);
  }

  /** 단계 카드에 완료 버튼·현재 표시를 다는 공통 처리 */
  function decorateSteps(root) {
    qsa('.step[data-step-id]', root).forEach(function (step) {
      if (step.querySelector('[data-step-done]')) return;
      var top = step.querySelector('.step__top');
      if (!top) return;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'step__done';
      btn.setAttribute('data-step-done', '');
      btn.setAttribute('aria-pressed', 'false');
      btn.textContent = '완료';
      top.appendChild(btn);
    });
  }

  /* ---------------- 라이브 바 (엄지 독) ----------------
     한 손으로 잡은 자리(화면 아래)에 큰 버튼 두 개만 둡니다.
     · 왼쪽(넓게) — 지금 단계 + 완료
     · 오른쪽(좁게) — 도구 시트 열기(주변·알람·기록·이슈·지연·플랜B·내 위치) */
  function livebarMarkup() {
    return '<div class="livebar__dock">'
      + '<button type="button" class="livebar__primary" data-live-done aria-label="현재 단계를 완료로 표시">'
      + '<span class="livebar__check" aria-hidden="true">'
      + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 12.5 9.5 17.5 19.5 6.5"/></svg>'
      + '</span>'
      + '<span class="livebar__text">'
      + '<b class="livebar__now" data-live-now>일정을 불러오는 중</b>'
      + '<span class="livebar__meta"><span data-live-progress>0/0 완료</span>'
      + '<span class="livebar__delay" data-live-delay hidden>지연 +0분</span></span>'
      + '</span>'
      + '</button>'
      + '<button type="button" class="livebar__tools" data-sheet-open="tools" aria-haspopup="dialog">'
      + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M4 7h9M17 7h3M4 12h4M12 12h8M4 17h10M18 17h2"/><circle cx="15" cy="7" r="1.9"/><circle cx="10" cy="12" r="1.9"/><circle cx="16" cy="17" r="1.9"/></svg>'
      + '<span>도구</span>'
      + '</button>'
      + '</div>';
  }

  function toast(message, tone) {
    var el = document.querySelector('.livetoast');
    if (!el) {
      el = document.createElement('div');
      el.className = 'livetoast';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.setAttribute('data-tone', tone || 'info');
    el.setAttribute('data-open', 'true');
    clearTimeout(toast._timer);
    toast._timer = setTimeout(function () { el.removeAttribute('data-open'); }, 2800);
  }

  /* ---------------- 컨트롤러 ---------------- */
  function Controller(config) {
    this.plan = config.plan;
    this.mapEl = config.mapEl;
    this.sheetLayer = config.sheetLayer || null;
    this.shift = 0;
    this.map = null;
    this.root = document;
    this.onChange = config.onChange || function () {};
  }

  Controller.prototype.steps = function () {
    var out = [];
    (this.plan.days || []).forEach(function (day, di) {
      (day.steps || []).forEach(function (step) { out.push({ step: step, day: day, dayIndex: di + 1 }); });
    });
    return out;
  };

  Controller.prototype.current = function () {
    var list = this.steps();
    for (var i = 0; i < list.length; i++) {
      if (!list[i].step.done) return list[i];
    }
    return null;
  };

  Controller.prototype.currentLegId = function () {
    var cur = this.current();
    if (cur && cur.step.leg && cur.step.leg.from) return cur.step.id;
    var list = this.steps();
    for (var i = 0; i < list.length; i++) {
      if (!list[i].step.done && list[i].step.leg && list[i].step.leg.from) return list[i].step.id;
    }
    return null;
  };

  Controller.prototype.init = function () {
    this.mountMap();
    if (this.map) this.map.setDay('all');
    this.bind();
    this.sync();
  };

  Controller.prototype.mountMap = function () {
    var self = this;
    if (!this.mapEl || !window.TripMap) return;
    if (this.map) { this.map.destroy(); this.map = null; }
    this.map = window.TripMap.create(this.mapEl, {});
    this.map.onPointClick(function (point) { self.highlightStep(point.id, true); });
    this.map.onLegClick(function (row) { self.highlightStep(row.stepId, false); self.selectLeg(row.stepId); });
    this.map.setPlan(this.plan, { day: this.map.state.day || 'all' });
    this.map.setCurrent(this.currentLegId());
  };

  Controller.prototype.daySteps = function () {
    var self = this;
    return this.steps().filter(function (row) { return row.step; });
  };

  Controller.prototype.sync = function () {
    var self = this;
    var shift = this.shift;
    var list = this.steps();
    var doneCount = 0;
    var current = this.current();

    list.forEach(function (row) {
      var step = row.step;
      if (step.done) doneCount++;
      var base = toMin(step.time);
      var shown = (step.done || base == null || !shift) ? step.time : toHHMM(base + shift);
      var nodes = qsa('[data-step-id="' + cssEscape(step.id) + '"]');
      nodes.forEach(function (node) {
        node.setAttribute('data-step-time', shown);
        node.classList.toggle('is-done', !!step.done);
        node.classList.toggle('is-current', !!(current && current.step.id === step.id));
        var timeText = node.querySelector('[data-step-time-text]');
        if (timeText) {
          timeText.textContent = shown;
          if (!timeText.getAttribute('data-base')) timeText.setAttribute('data-base', step.time);
        }
        var btn = node.querySelector('[data-step-done]');
        if (btn) {
          btn.setAttribute('aria-pressed', step.done ? 'true' : 'false');
          btn.textContent = step.done ? '완료됨' : '완료';
        }
        var leg = effectiveLeg(step);
        var legNode = node.querySelector('[data-leg-id]');
        if (legNode) {
          legNode.setAttribute('data-leg-when', row.day.label + ' ' + shown);
          var depart = legNode.querySelector('[data-leg-depart]');
          if (depart) depart.textContent = '출발 ' + shown;
          var detail = legNode.querySelector('[data-leg-detail]');
          if (detail) {
            var bits = [];
            if (leg.route) bits.push(leg.route);
            if (leg.fare) bits.push(leg.fare);
            detail.textContent = bits.join(' · ');
          }
          var mode = legNode.querySelector('[data-leg-mode]');
          if (mode) mode.textContent = MODE_LABEL[leg.mode] || '이동';
          var altBadge = legNode.querySelector('.lbadge--alt');
          if (step.altIndex != null && !altBadge) {
            var lines = legNode.querySelector('.leg__lines');
            if (lines) lines.insertAdjacentHTML('afterbegin', '<span class="lbadge lbadge--alt">플랜B</span>');
          } else if (step.altIndex == null && altBadge) {
            altBadge.remove();
          }
          if (leg.expectedMin != null) {
            var eta = legNode.querySelector('[data-leg-status-text]');
            if (eta) eta.textContent = '예상 ' + leg.expectedMin + '분';
          }
        }
      });

      /* 시간표 행 */
      qsa('.tt[data-leg-id="' + cssEscape(step.id) + '"]').forEach(function (rowNode) {
        rowNode.setAttribute('data-leg-when', row.day.label + ' ' + shown);
        var t = rowNode.querySelector('[data-tt-time]');
        if (t) t.textContent = shown;
      });
    });

    var total = list.length;
    qsa('[data-live-progress]').forEach(function (el) {
      el.textContent = doneCount + '/' + total + ' 완료';
    });
    qsa('[data-live-delay]').forEach(function (el) {
      el.hidden = !shift;
      el.textContent = shift ? '지연 +' + (shift >= 60 ? (shift / 60) + '시간' : shift + '분') : '';
      el.setAttribute('data-on', shift ? 'true' : 'false');
    });
    qsa('[data-live-now]').forEach(function (el) {
      if (!current) {
        el.textContent = '모든 단계 완료 — 수고하셨습니다';
        return;
      }
      var leg = effectiveLeg(current.step);
      var time = shift ? toHHMM(toMin(current.step.time) + shift) : current.step.time;
      el.textContent = (current.step.done ? '' : time + ' ') +
        (leg && leg.from ? leg.from.name + ' → ' + leg.to.name : current.step.title);
    });
    qsa('[data-live-done]').forEach(function (btn) {
      btn.disabled = !current;
      btn.setAttribute('data-state', current ? 'active' : 'all-done');
    });

    var dayLabel = shift ? '지연 +' + (shift >= 60 ? (shift / 60) + '시간' : shift + '분') : '';
    qsa('[data-live-state]').forEach(function (el) { el.textContent = dayLabel; });

    if (this.map) {
      this.map.setPlan(this.plan, { fit: false });
      this.map.setCurrent(this.currentLegId());
    }
    this.onChange(this.plan);
  };

  function cssEscape(value) {
    if (window.CSS && window.CSS.escape) return window.CSS.escape(String(value));
    return String(value).replace(/["\\]/g, '\\$&');
  }

  Controller.prototype.selectLeg = function (stepId) {
    if (this.map) this.map.setCurrent(stepId);
  };

  Controller.prototype.highlightStep = function (stepId, shouldScroll) {
    qsa('.step.is-active').forEach(function (el) { el.classList.remove('is-active'); });
    var node = document.querySelector('.step[data-step-id="' + cssEscape(stepId) + '"]');
    if (!node) return;
    node.classList.add('is-active');
    if (shouldScroll && !isMobile()) {
      var top = node.getBoundingClientRect().top + window.scrollY - 110;
      try { window.scrollTo({ top: top, behavior: 'smooth' }); } catch (e) { window.scrollTo(0, top); }
    }
  };

  Controller.prototype.markDone = function (stepId) {
    var target = null;
    this.steps().forEach(function (row) {
      if (row.step.id === stepId) target = row.step;
    });
    if (!target) {
      var cur = this.current();
      if (!cur) return;
      target = cur.step;
    }
    target.done = !target.done;
    this.sync();
    var next = this.current();
    if (target.done) {
      toast(next ? '완료 · 다음은 ' + (next.step.leg ? next.step.leg.from.name + ' → ' + next.step.leg.to.name : next.step.title) : '모든 단계를 마쳤습니다');
    } else {
      toast('완료를 되돌렸습니다');
    }
  };

  Controller.prototype.shiftBy = function (minutes) {
    if (!minutes) {
      this.shift = 0;
      this.sync();
      toast('원래 시간표로 돌아왔습니다');
      return;
    }
    this.shift += minutes;
    if (this.shift > 240) this.shift = 240;
    this.sync();
    var cur = this.current();
    var time = cur ? toHHMM(toMin(cur.step.time) + this.shift) : '';
    toast('남은 일정을 ' + (minutes > 0 ? '+' : '') + minutes + '분 옮겼습니다' + (time ? ' · 현재 ' + time : ''));
  };

  Controller.prototype.applyAlt = function (stepId, altIndex) {
    var target = null;
    this.steps().forEach(function (row) { if (row.step.id === stepId) target = row.step; });
    if (!target || !target.leg || !target.leg.alt) return;
    target.altIndex = altIndex;
    this.sync();
    var leg = effectiveLeg(target);
    toast('플랜B 적용 · ' + (leg.__alt || '대안 경로'));
  };

  Controller.prototype.clearAlt = function (stepId) {
    var target = null;
    this.steps().forEach(function (row) { if (row.step.id === stepId) target = row.step; });
    if (!target) return;
    target.altIndex = null;
    this.sync();
    toast('원래 경로로 돌아왔습니다');
  };

  Controller.prototype.locate = function () {
    var self = this;
    if (!this.map) return;
    var btn = document.querySelector('[data-live-locate]');
    if (btn) btn.disabled = true;
    this.map.showLocation().then(function (result) {
      if (btn) btn.disabled = false;
      toast(result.nearest ? '내 위치 표시 · 가장 가까운 지점 ' + result.nearest : '내 위치를 지도에 표시했습니다');
    }, function (err) {
      if (btn) btn.disabled = false;
      toast(err.message, 'warn');
    });
  };

  /* 플랜B 시트 */
  Controller.prototype.openPlanB = function () {
    var self = this;
    var layer = document.querySelector('[data-sheet-layer="live"]');
    var options = [];
    this.steps().forEach(function (row) {
      var step = row.step;
      if (!step.leg || !step.leg.alt) return;
      var alts = Array.isArray(step.leg.alt) ? step.leg.alt : [step.leg.alt];
      alts.forEach(function (alt, index) {
        options.push({ step: step, day: row.day, alt: alt, index: index });
      });
    });
    if (!options.length) {
      toast('이 일정에는 준비된 대안 구간이 없습니다');
      return;
    }
    if (!layer) {
      toast('플랜B는 모바일 화면에서 선택할 수 있습니다');
      return;
    }
    var body = layer.querySelector('[data-live-sheet-body]');
    var title = layer.querySelector('[data-live-sheet-title]');
    if (title) title.textContent = '변수 대응 — 구간 바꾸기';
    body.innerHTML = options.map(function (opt) {
      var step = opt.step;
      var leg = step.leg;
      var active = step.altIndex === opt.index;
      return '<article class="planb" data-planb-item data-step="' + esc(step.id) + '" data-index="' + opt.index + '">'
        + '<p class="planb__meta">' + esc(opt.day.label) + ' ' + esc(step.time) + ' · ' + esc(leg.from.name) + ' → ' + esc(leg.to.name) + '</p>'
        + '<h3 class="planb__title">' + esc(opt.alt.label || '대안 경로') + '</h3>'
        + '<p class="planb__note">' + esc(opt.alt.note || (opt.alt.route || '')) + '</p>'
        + '<p class="planb__diff">' + esc(MODE_LABEL[opt.alt.mode] || '이동')
        + (opt.alt.expectedMin != null ? ' · 약 ' + opt.alt.expectedMin + '분' : '')
        + (opt.alt.expectedMin != null && leg.expectedMin != null
            ? ' (' + (opt.alt.expectedMin - leg.expectedMin >= 0 ? '+' : '') + (opt.alt.expectedMin - leg.expectedMin) + '분)' : '')
        + '</p>'
        + '<div class="planb__acts">'
        + (active
            ? '<button type="button" class="btn btn--line btn--sm" data-planb-revert>원래 경로로</button>'
            : '<button type="button" class="btn btn--solid btn--sm" data-planb-apply>이 경로로 바꾸기</button>')
        + '</div></article>';
    }).join('');

    body.addEventListener('click', function (e) {
      var apply = e.target.closest('[data-planb-apply]');
      var revert = e.target.closest('[data-planb-revert]');
      var card = e.target.closest('[data-planb-item]');
      if (!card) return;
      if (apply) {
        self.applyAlt(card.getAttribute('data-step'), Number(card.getAttribute('data-index')));
        if (window.TripUI) window.TripUI.closeSheets();
      } else if (revert) {
        self.clearAlt(card.getAttribute('data-step'));
        if (window.TripUI) window.TripUI.closeSheets();
      }
    }, { once: false });

    if (window.TripUI) window.TripUI.openSheet('live', document.querySelector('[data-live-planb]'));
  };

  /* 이벤트 */
  Controller.prototype.bind = function () {
    var self = this;
    this._onClick = function (e) {
      var t = e.target;
      if (!t.closest) return;

      var doneBtn = t.closest('[data-step-done]');
      if (doneBtn) {
        var host = doneBtn.closest('[data-step-id]');
        if (host) { self.markDone(host.getAttribute('data-step-id')); }
        return;
      }
      var shiftBtn = t.closest('[data-live-shift]');
      if (shiftBtn) {
        self.shiftBy(Number(shiftBtn.getAttribute('data-live-shift')) || 0);
        return;
      }
      if (t.closest('[data-live-done]')) { self.markDone(); return; }
      if (t.closest('[data-live-planb]')) { self.openPlanB(); return; }
      if (t.closest('[data-live-locate]')) { self.locate(); return; }

      /* 여행북 페이지 넘김 — 가이드(일차 탭이 있는 화면)는 guide.js가 처리합니다 */
      var pageBtn = t.closest('[data-day-pager]');
      if (pageBtn && !pageBtn.closest('[data-article]')) {
        var hostDay = pageBtn.closest('.day');
        var list = qsa('.day');
        var at = hostDay ? list.indexOf(hostDay) : -1;
        var target = at >= 0 ? list[at + (pageBtn.getAttribute('data-day-pager') === 'next' ? 1 : -1)] : null;
        if (target) {
          var headerH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-h')) || 52;
          var top = target.getBoundingClientRect().top + window.scrollY - headerH - 8;
          try { window.scrollTo({ top: top, behavior: 'smooth' }); } catch (e) { window.scrollTo(0, top); }
        }
        return;
      }

      var legEl = t.closest('.leg[data-leg-id], .tt[data-leg-id]');
      if (legEl && self.map) {
        var id = legEl.getAttribute('data-leg-id');
        self.map.focusLeg(id);
        self.map.setCurrent(id);
      }
    };
    document.addEventListener('click', this._onClick);
  };

  /* 일차 필터 → 지도 (가이드 모바일) */
  function bindDayTabs(controller) {
    var label = document.querySelector('[data-map-day-label]');
    var base = label ? label.textContent : '';
    qsa('[data-day-tab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-day-tab');
        if (controller.map) controller.map.setDay(key === 'all' ? 'all' : key);
        if (label) {
          if (key === 'all') {
            label.textContent = base;
          } else {
            var day = (controller.plan.days || [])[Number(key) - 1];
            label.textContent = day ? day.label + ' · ' + day.title : base;
          }
        }
      });
    });
  }

  /* ---------------- 공개 API ---------------- */
  function mountGuide(options) {
    var opts = options || {};
    var dataEl = document.getElementById('guide-data');
    if (!dataEl) return null;
    var guide;
    try { guide = JSON.parse(dataEl.textContent); } catch (e) { return null; }
    var plan = buildPlanFromGuide(guide);
    decorateSteps(document);

    var mapCanvas = document.querySelector('[data-map-canvas]');
    var controller = new Controller({
      plan: plan,
      mapEl: mapCanvas,
      sheetLayer: document.querySelector('[data-sheet-layer="live"]'),
      onChange: function () { if (window.TripLive.onChange) window.TripLive.onChange(plan, controller); }
    });
    controller.init();
    window.TripLive.controller = controller;
    bindDayTabs(controller);
    bindMapChrome(controller);
    if (opts.embedGuides) window.TripLive.guides = opts.embedGuides;
    return controller;
  }

  /** 지도 크게 보기 · 지도 위 요약 (가이드 · 플랜 공용) */
  function bindMapChrome(controller) {
    qsa('[data-map-expand]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var figure = btn.closest('[data-routemap]');
        if (!figure) return;
        var open = figure.getAttribute('data-expanded') !== 'true';
        figure.setAttribute('data-expanded', open ? 'true' : 'false');
        btn.textContent = open ? '지도 접기' : '지도 크게';
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (open) {
          /* 펼친 지도가 화면 안에 들어오도록 스크롤 */
          var headerH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-h')) || 52;
          var top = figure.getBoundingClientRect().top + window.scrollY - headerH - 8;
          try { window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' }); }
          catch (e) { window.scrollTo(0, Math.max(0, top)); }
        }
        /* 높이가 바뀐 뒤에는 지도를 다시 만들어 크기를 정확히 반영합니다 */
        setTimeout(function () {
          controller.mountMap();
          if (controller.map) {
            controller.map.setDay('all');
            controller.map.setCurrent(controller.currentLegId());
          }
        }, 120);
      });
    });
    qsa('[data-map-fit]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!controller.map) return;
        if (controller.map.state.day === 'all') controller.map.fitAll();
        else controller.map.setDay('all');
        qsa('[data-day-tab="all"]').forEach(function (tab) {
          if (tab.getAttribute('aria-pressed') !== 'true') tab.click();
        });
      });
    });
  }

  /* ui.js 가 만든 window.TripLive(실시간 어댑터)를 덮지 않고 확장합니다. */
  window.TripLive = Object.assign(window.TripLive || {}, {
    buildPlanFromGuide: buildPlanFromGuide,
    effectiveLeg: effectiveLeg,
    renderTimeline: renderTimeline,
    decorateSteps: decorateSteps,
    livebarMarkup: livebarMarkup,
    Controller: Controller,
    toast: toast,
    toHHMM: toHHMM,
    toMin: toMin,
    mountGuide: mountGuide,
    bindMapChrome: bindMapChrome,
    controller: null,
    onChange: null
  });
})();
