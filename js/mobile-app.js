/*!
 * mobile-app.js — 모바일(<768px) 여행북 앱 셸
 * ---------------------------------------------------------------------------
 * 매거진 기사 판면(데스크톱)과 완전히 다른 모바일 전용 화면을 만듭니다.
 *   · 기사 안의 단계 카드(.step)를 한 장씩 페이지로 옮겨 붙여 100dvh 한 화면에 담습니다.
 *   · 위: 여행 제목 · CHAPTER · p.03 / 23 · 진행 막대 (읽기 전용)
 *   · 가운데: 한 장 = 한 정류장 (좌우 스와이프 · 아래 버튼으로 넘김)
 *   · 아래(엄지 존): ‹ 이전 · ✓ 도착·완료 · 다음 › / 지도 · 기록 · 이슈 · 더보기
 * 단계 카드 자체를 옮기므로 현장 기록·사진·플랜B·알람·주변 추천·여행북이 그대로 살아 있습니다.
 * 데스크톱(>=768px)이거나 ?view=web 이면 아무 일도 하지 않고 기사 판면을 그대로 둡니다.
 */
(function () {
  'use strict';

  var shell = document.querySelector('[data-app-shell]');
  if (!shell) return;

  var mq = window.matchMedia('(max-width: 767px)');
  var html = document.documentElement;

  function qs(sel, root) { return (root || document).querySelector(sel); }
  function qsa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function cssEscape(value) {
    if (window.CSS && window.CSS.escape) return window.CSS.escape(String(value));
    return String(value).replace(/["\\]/g, '\\$&');
  }
  function toast(msg) {
    if (window.TripLive && window.TripLive.toast) { window.TripLive.toast(msg); return; }
    var el = qs('.livetoast');
    if (!el) { el = document.createElement('div'); el.className = 'livetoast'; document.body.appendChild(el); }
    el.textContent = msg; el.setAttribute('data-open', 'true');
    setTimeout(function () { el.removeAttribute('data-open'); }, 2400);
  }

  var refs = {
    title: qs('[data-app-title]', shell),
    chapters: qs('[data-app-chapters]', shell),
    stage: qs('[data-app-stage]', shell),
    track: qs('[data-app-track]', shell),
    loading: qs('[data-app-loading]', shell),
    prev: qs('[data-app-prev]', shell),
    next: qs('[data-app-next]', shell),
    done: qs('[data-app-done]', shell),
    doneLabel: qs('[data-app-donelabel]', shell),
    btnMap: qs('[data-app-map]', shell),
    btnRecord: qs('[data-app-record]', shell),
    btnIssue: qs('[data-app-issue]', shell),
    btnMore: qs('[data-app-more]', shell),
    btnInfo: qs('[data-app-info]', shell),
    mapLayer: qs('[data-sheet-layer="map"]'),
    mapBody: qs('[data-app-mapbody]'),
    mapTitle: qs('[data-app-map-title]'),
    stopList: qs('[data-app-stoplist]')
  };

  var state = {
    rows: [],        /* [{id, step, day, dayIndex, label, page}] */
    index: 0,
    plan: null,
    building: false,
    suppressClick: false,
    stamped: false
  };
  var home = { steps: [], figure: null, mapParent: null, mapNext: null, moved: false };

  function controller() {
    return (window.TripLive && window.TripLive.controller) || null;
  }

  /* 앱 셸이 켜진 모바일에서만 동작합니다 (데스크톱·?view=web 은 기사 판면 그대로) */
  function isOn() {
    return html.getAttribute('data-app') === 'on' && mq.matches;
  }

  function planNow() {
    var c = controller();
    if (c && c.plan) return c.plan;
    var dataEl = document.getElementById('guide-data');
    if (dataEl && window.TripLive && window.TripLive.buildPlanFromGuide) {
      try { return window.TripLive.buildPlanFromGuide(JSON.parse(dataEl.textContent)); } catch (e) { return null; }
    }
    return null;
  }

  /* =====================================================================
   * 1. 페이지 만들기 — 기존 단계 카드를 한 장씩 옮겨 붙입니다
   * ===================================================================== */
  function stepNode(id) {
    return qs('.step[data-step-id="' + cssEscape(id) + '"]');
  }

  function collect() {
    if (!isOn()) return [];
    var plan = planNow();
    if (!plan || !plan.days || !plan.days.length) return [];
    var rows = [];
    plan.days.forEach(function (day, di) {
      (day.steps || []).forEach(function (step) {
        var node = stepNode(step.id);
        if (!node) return;
        rows.push({
          id: step.id,
          node: node,
          step: step,
          day: day,
          dayIndex: di + 1,
          label: (di + 1) + '일차',
          dayTitle: day.title || day.label || ''
        });
      });
    });
    return rows;
  }

  function sameRows(rows) {
    if (rows.length !== state.rows.length) return false;
    for (var i = 0; i < rows.length; i++) {
      var a = rows[i], b = state.rows[i];
      if (a.id !== b.id || a.node !== b.node) return false;
      if (!document.documentElement.contains(a.node)) return false;
      if (a.node.parentNode !== qs('[data-app-pagebody]', b.page)) return false;
    }
    return true;
  }

  function rememberHome(node) {
    for (var i = 0; i < home.steps.length; i++) {
      if (home.steps[i].node === node) return;
    }
    home.steps.push({ node: node, parent: node.parentNode, next: node.nextSibling });
  }

  function build(keepId) {
    if (!isOn()) return false;
    var plan = planNow();
    if (!plan) return false;
    state.plan = plan;
    /* live.html(공유 이동 모드)에서는 컨트롤러가 플랜을 소유하므로
       상단 제목을 플랜 제목으로 바꿉니다. 가이드에서는 한 번만 씁니다. */
    if (refs.title && plan.title && refs.title.getAttribute('data-app-title-set') !== '1') {
      refs.title.textContent = plan.shortTitle || plan.title;
      refs.title.setAttribute('data-app-title-set', '1');
    }

    var rows = collect();
    var currentId = keepId || (state.rows[state.index] && state.rows[state.index].id);

    /* 이미 제자리에 있으면 다시 만들지 않습니다 */
    if (rows.length && sameRows(rows)) {
      state.rows = rows.map(function (r, i) { return Object.assign({}, r, { page: state.rows[i].page }); });
      apply(false);
      return true;
    }

    state.building = true;
    rows.forEach(function (r) { rememberHome(r.node); });

    /* 트랙 비우기 (단계 카드는 떼어 두고 다시 붙입니다) */
    rows.forEach(function (r) { if (r.node.parentNode) r.node.parentNode.removeChild(r.node); });
    refs.track.innerHTML = '';

    var idx = 0;
    var dayDone = {};
    rows.forEach(function (r, i) {
      var firstOfDay = i === 0 || rows[i - 1].dayIndex !== r.dayIndex;
      r.page = document.createElement('article');
      r.page.className = 'app__page';
      r.page.setAttribute('data-app-page', String(i));
      r.page.setAttribute('data-day', String(r.dayIndex));
      r.page.setAttribute('aria-roledescription', '여행북 장');
      var head = '<header class="app__pagehead">'
        + '<p class="app__chapterline">'
        + '<span class="app__chapno" data-app-chapter>CHAPTER ' + pad(r.dayIndex) + '</span>'
        + '<span class="app__dayno">DAY ' + r.dayIndex + '</span>'
        + '</p>'
        + '<p class="app__pageno" data-app-count>p.' + pad(i + 1) + ' / ' + rows.length + '</p>'
        + '</header>'
        + (firstOfDay && (r.day.title || r.day.label)
          ? '<p class="app__daytitle"><span>' + esc(r.label) + '</span>' + esc(r.day.title || '') + '</p>'
          : '')
        + '<div class="app__pagebody" data-app-pagebody></div>'
        + '<span class="app__ribbon" aria-hidden="true"><i></i></span>'
        + '<span class="app__stamp" aria-hidden="true"><b>완료</b><small>CHECKED</small></span>';
      r.page.innerHTML = head;
      var body = qs('[data-app-pagebody]', r.page);
      r.node.classList.add('app__card');
      body.appendChild(r.node);
      var next = rows[i + 1];
      if (next) {
        r.page.insertAdjacentHTML('beforeend', '<button class="app__peek" type="button" data-app-peek="'
          + esc(next.id) + '"><span class="app__peeklabel">다음 장</span>'
          + '<span class="app__peektext">' + esc((next.step.time ? next.step.time + ' ' : '') + next.step.title) + '</span>'
          + '<span class="app__peekico" aria-hidden="true">›</span></button>');
      } else {
        r.page.insertAdjacentHTML('beforeend', '<p class="app__theend"><span>— 끝 —</span>마지막 장입니다</p>');
      }
      var rate = (i + 1) / rows.length;
      var ribbon = qs('.app__ribbon', r.page);
      if (ribbon) ribbon.style.setProperty('--p', rate.toFixed(3));
      refs.track.appendChild(r.page);
      if (!dayDone[r.dayIndex]) dayDone[r.dayIndex] = { done: 0, total: 0 };
      dayDone[r.dayIndex].total++;
      if (r.step.done) dayDone[r.dayIndex].done++;
      if (r.id === currentId) idx = i;
    });

    state.rows = rows;
    state.index = Math.max(0, Math.min(rows.length - 1, idx));
    if (refs.loading) refs.loading.hidden = rows.length > 0;
    state.building = false;
    buildTabs(rows, dayDone);
    if (!rows.length) emptyState(plan);
    apply(false);
    return rows.length > 0;
  }

  /* 일차 색인 탭 — 책 갈피처럼 위에 붙어 있는 챕터 탭 */
  function buildTabs(rows, dayDone) {
    if (!refs.chapters) return;
    var days = [];
    rows.forEach(function (r) {
      if (!days.length || days[days.length - 1].index !== r.dayIndex) {
        days.push({ index: r.dayIndex, label: r.label });
      }
    });
    refs.chapters.innerHTML = days.map(function (d) {
      var c = (dayDone && dayDone[d.index]) || { done: 0, total: 0 };
      return '<button class="app__tab" type="button" role="tab" data-app-day="' + d.index + '" aria-selected="false">'
        + '<b>' + esc(d.label) + '</b><span data-app-tabcount>' + c.done + '/' + c.total + '</span></button>';
    }).join('');
  }

  function paintTabs(row) {
    if (!refs.chapters) return;
    qsa('[data-app-day]', refs.chapters).forEach(function (btn) {
      var on = Number(btn.getAttribute('data-app-day')) === row.dayIndex;
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
      btn.setAttribute('tabindex', on ? '0' : '-1');
    });
  }

  /* 이동 모드에 플랜이 없을 때 — 무엇을 하면 되는지 한 화면에 */
  function emptyState(plan) {
    if (!refs.loading || state.rows.length) return;
    var hasPlan = !!(plan && plan.days && plan.days.length);
    if (hasPlan) return;
    if (refs.loading.getAttribute('data-kind') === 'empty') return;
    refs.loading.setAttribute('data-kind', 'empty');
    refs.loading.hidden = false;
    refs.loading.innerHTML = '<b>공유된 플랜이 없습니다</b>'
      + '<span>플랜 스튜디오에서 「모바일로 열기」 링크를 열면 이 화면에서 이동 모드가 시작됩니다.</span>'
      + '<a href="planner.html">플랜 스튜디오로 가기</a>';
  }

  function restore() {
    /* 데스크톱으로 돌아갈 때: 단계 카드를 원래 기사 안으로 되돌립니다 */
    home.steps.forEach(function (h) {
      if (!h.node.parentNode) return;
      if (h.parent && document.documentElement.contains(h.parent)) {
        if (h.next && h.next.parentNode === h.parent) h.parent.insertBefore(h.node, h.next);
        else h.parent.appendChild(h.node);
      }
      h.node.classList.remove('app__card');
    });
    refs.track.innerHTML = '';
    restoreMap();
    state.rows = [];
    state.index = 0;
    state.building = false;
  }

  /* =====================================================================
   * 2. 화면 갱신
   * ===================================================================== */
  function currentRow() { return state.rows[state.index] || null; }

  function setTrack(offsetPx) {
    var shift = -state.index * 100;
    if (offsetPx) {
      refs.track.style.transform = 'translate3d(calc(' + shift + '% + ' + offsetPx + 'px),0,0)';
    } else {
      refs.track.style.transform = 'translate3d(' + shift + '%,0,0)';
    }
  }

  function apply(animate) {
    if (!isOn()) return;
    var total = state.rows.length;
    var row = currentRow();
    if (!row) {
      if (refs.prev) refs.prev.disabled = true;
      if (refs.next) refs.next.disabled = true;
      refs.track.style.transition = 'none';
      return;
    }
    refs.track.style.transition = animate === false ? 'none' : '';
    setTrack(0);

    if (refs.prev) refs.prev.disabled = state.index <= 0;
    if (refs.next) refs.next.disabled = state.index >= total - 1;

    var done = !!row.step.done;
    if (refs.done) {
      refs.done.setAttribute('aria-pressed', done ? 'true' : 'false');
      refs.done.setAttribute('data-done', done ? 'true' : 'false');
      refs.done.setAttribute('aria-label', (done ? '완료 취소: ' : '도착·완료로 표시: ') + row.step.title);
    }
    if (refs.doneLabel) refs.doneLabel.textContent = done ? '완료됨' : '도착·완료';

    state.rows.forEach(function (r, i) {
      var wasDone = r.page.getAttribute('data-done') === 'true';
      var isDone = !!r.step.done;
      r.page.setAttribute('aria-hidden', i === state.index ? 'false' : 'true');
      r.page.classList.toggle('is-current', i === state.index);
      r.page.setAttribute('data-done', isDone ? 'true' : 'false');
      r.page.setAttribute('data-reading', i < state.index ? 'read' : (i === state.index ? 'now' : 'next'));
      r.page.setAttribute('aria-label', 'CHAPTER ' + pad(r.dayIndex) + ' · ' + r.label + ' · p.'
        + pad(i + 1) + ' / ' + total + ' · ' + r.step.title + (isDone ? ' · 완료' : ''));
      /* 사용자가 방금 완료한 장에는 도장이 쿵 찍히는 애니메이션 */
      if (isDone && !wasDone && state.stamped) stamp(r.page);
    });
    state.stamped = true;
    paintTabs(row);
    if (refs.chapters) {
      var active = qs('[data-app-day][aria-selected="true"]', refs.chapters);
      if (active) {
        var box = refs.chapters.getBoundingClientRect();
        var tb = active.getBoundingClientRect();
        if (tb.left < box.left + 8 || tb.right > box.right - 8) {
          refs.chapters.scrollLeft += (tb.left - box.left) - (box.width - tb.width) / 2;
        }
      }
    }

    /* 일차 탭의 완료 수 */
    var dayDone = {};
    state.rows.forEach(function (r) {
      if (!dayDone[r.dayIndex]) dayDone[r.dayIndex] = { done: 0, total: 0 };
      dayDone[r.dayIndex].total++;
      if (r.step.done) dayDone[r.dayIndex].done++;
    });
    qsa('[data-app-day]', refs.chapters || document).forEach(function (btn) {
      var c = dayDone[Number(btn.getAttribute('data-app-day'))];
      var span = btn.querySelector('[data-app-tabcount]');
      if (c && span) span.textContent = c.done + '/' + c.total;
      btn.setAttribute('data-complete', c && c.done >= c.total && c.total > 0 ? 'true' : 'false');
    });

    if (refs.mapTitle) refs.mapTitle.textContent = row.label + ' 동선';
    if (state.mapOpen) syncMap();
    highlightList();
  }

  function stamp(page) {
    if (!page) return;
    page.classList.remove('is-just-stamped');
    void page.offsetWidth;
    page.classList.add('is-just-stamped');
    setTimeout(function () { page.classList.remove('is-just-stamped'); }, 900);
    if (navigator.vibrate) { try { navigator.vibrate(16); } catch (e) { /* 무시 */ } }
  }

  function go(n, animate) {
    if (!isOn() || !state.rows.length) return;
    var next = Math.max(0, Math.min(state.rows.length - 1, n));
    if (next === state.index) { apply(true); return; }
    state.index = next;
    var page = state.rows[next].page;
    var body = page && qs('[data-app-pagebody]', page);
    if (body) body.scrollTop = 0;
    apply(animate === false ? false : true);
  }

  /* =====================================================================
   * 3. 완료 처리 — 지금 보고 있는 장을 완료로 (한 번 더 누르면 취소)
   * ===================================================================== */
  function toggleDone() {
    var c = controller();
    var row = currentRow();
    if (!row) return;
    if (!c || !c.markDone) { toast('이동 모드에서만 완료할 수 있습니다'); return; }
    var wasDone = !!row.step.done;
    c.markDone(row.id);
    apply(true);
    if (!wasDone && state.index < state.rows.length - 1) {
      var target = state.index + 1;
      setTimeout(function () {
        if (state.index === target - 1) go(target, true);
      }, 320);
    }
  }

  /* =====================================================================
   * 4. 지도 · 목록 시트
   * ===================================================================== */
  function moveMapFigure() {
    var figure = qs('[data-routemap]');
    if (!figure || !refs.mapBody) return;
    if (!home.figure) {
      home.figure = figure;
      home.mapParent = figure.parentNode;
      home.mapNext = figure.nextSibling;
    }
    if (figure.parentNode !== refs.mapBody) refs.mapBody.appendChild(figure);
    home.moved = true;
  }

  function restoreMap() {
    if (!home.moved || !home.figure) return;
    if (home.mapParent && document.documentElement.contains(home.mapParent)) {
      if (home.mapNext && home.mapNext.parentNode === home.mapParent) {
        home.mapParent.insertBefore(home.figure, home.mapNext);
      } else {
        home.mapParent.appendChild(home.figure);
      }
    }
    home.moved = false;
  }

  function syncMap() {
    var c = controller();
    var row = currentRow();
    if (!c || !c.map) return;
    if (row) {
      c.map.setDay(String(row.dayIndex));
      var legId = row.step.leg && row.step.leg.from ? row.id : null;
      if (legId) c.map.setCurrent(legId);
    }
    c.map.invalidate();
    setTimeout(function () { if (c.map) c.map.invalidate(); }, 320);
  }

  function openMap(tab) {
    moveMapFigure();
    if (!refs.mapLayer) return;
    state.mapOpen = true;
    setMapTab(tab || 'map');
    if (window.TripUI) window.TripUI.openSheet('map', refs.btnMap);
    else refs.mapLayer.setAttribute('data-open', 'true');
    syncMap();
    setTimeout(syncMap, 380);
  }

  function setMapTab(tab) {
    state.mapTab = tab;
    qsa('[data-app-maptab]', refs.mapLayer).forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-app-maptab') === tab ? 'true' : 'false');
    });
    if (refs.mapBody) refs.mapBody.hidden = tab !== 'map';
    if (refs.stopList) refs.stopList.hidden = tab !== 'list';
    if (tab === 'list') { buildStopList(); }
    if (tab === 'map') { syncMap(); }
  }

  function buildStopList() {
    if (!refs.stopList) return;
    var html = '';
    var lastDay = null;
    state.rows.forEach(function (row, i) {
      if (row.dayIndex !== lastDay) {
        lastDay = row.dayIndex;
        html += '<li class="app__stopday">CHAPTER ' + pad(row.dayIndex) + ' · ' + esc(row.label) + '</li>';
      }
      html += '<li><button class="app__stoprow" type="button" data-app-jump="' + esc(String(i)) + '">'
        + '<span class="app__stoptime">' + esc(row.step.time || '') + '</span>'
        + '<span class="app__stoptitle">' + esc(row.step.title) + '</span>'
        + (row.step.done ? '<span class="app__stopdone">완료</span>' : '')
        + '</button></li>';
    });
    refs.stopList.innerHTML = html;
    highlightList();
  }

  function highlightList() {
    if (!refs.stopList) return;
    qsa('[data-app-jump]', refs.stopList).forEach(function (btn) {
      var on = Number(btn.getAttribute('data-app-jump')) === state.index;
      btn.setAttribute('aria-current', on ? 'true' : 'false');
    });
  }

  /* =====================================================================
   * 5. 스와이프 — 엄지로 좌우로 넘기기
   * ===================================================================== */
  var drag = null;

  function dragStart(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    var t = e.target;
    if (t.closest && t.closest('a, button, input, textarea, select, label, [data-sheet-layer]')) return;
    drag = { x: e.clientX, y: e.clientY, dx: 0, on: false, id: e.pointerId, t: Date.now(), lastX: e.clientX, lastT: Date.now(), v: 0 };
  }

  function dragMove(e) {
    if (!drag || e.pointerId !== drag.id) return;
    var dx = e.clientX - drag.x;
    var dy = e.clientY - drag.y;
    if (!drag.on) {
      if (Math.abs(dx) < 8) return;
      if (Math.abs(dx) <= Math.abs(dy)) { drag = null; return; }
      drag.on = true;
      if (refs.stage.setPointerCapture) {
        try { refs.stage.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ }
      }
      refs.track.style.transition = 'none';
      refs.stage.classList.add('is-dragging');
    }
    var now = Date.now();
    var dt = now - drag.lastT;
    if (dt > 0) drag.v = (e.clientX - drag.lastX) / dt;
    drag.lastX = e.clientX;
    drag.lastT = now;
    drag.dx = dx;
    /* 양 끝에서는 종이를 당기는 저항을 줍니다 */
    var edge = (state.index <= 0 && dx > 0) || (state.index >= state.rows.length - 1 && dx < 0);
    setTrack(edge ? dx * 0.28 : dx);
    var pull = Math.max(-1, Math.min(1, dx / 260));
    refs.stage.style.setProperty('--pull', pull.toFixed(3));
  }

  function dragEnd() {
    if (!drag) return;
    var dx = drag.dx;
    var moved = drag.on;
    var v = drag.v;
    drag = null;
    refs.track.style.transition = '';
    refs.stage.classList.remove('is-dragging');
    refs.stage.style.setProperty('--pull', '0');
    if (!moved) { setTrack(0); return; }
    state.suppressClick = Math.abs(dx) > 10;
    var flick = Math.abs(v) > 0.42 && Math.abs(dx) > 18;
    if (Math.abs(dx) > 56 || flick) go(state.index + ((dx < 0 || (flick && v < 0)) ? 1 : -1), true);
    else apply(true);
  }

  /* =====================================================================
   * 6. 도구 — 기록 · 이슈 · 더보기 · 정보
   * ===================================================================== */
  function openRecord() {
    var row = currentRow();
    if (!row) return;
    if (window.TripField) { window.TripField.openRecord(row.id); return; }
    var fallback = qs('[data-live-field]');
    if (fallback) fallback.click();
  }

  function openIssue() {
    var row = currentRow();
    if (!row) return;
    if (window.TripField) { window.TripField.openIssue(row.id); return; }
    var fallback = qs('[data-live-issue]');
    if (fallback) fallback.click();
  }

  function openMore() {
    if (window.TripUI) window.TripUI.openSheet('tools', refs.btnMore);
  }

  function openInfo() {
    if (window.TripUI) window.TripUI.openSheet('info', refs.btnInfo);
  }

  /* =====================================================================
   * 7. 이벤트 배선
   * ===================================================================== */
  function bind() {
    refs.prev.addEventListener('click', function () { go(state.index - 1, true); });
    refs.next.addEventListener('click', function () { go(state.index + 1, true); });
    refs.done.addEventListener('click', toggleDone);
    if (refs.chapters) {
      refs.chapters.addEventListener('click', function (e) {
        var btn = e.target.closest ? e.target.closest('[data-app-day]') : null;
        if (!btn) return;
        var day = Number(btn.getAttribute('data-app-day'));
        var at = -1;
        state.rows.forEach(function (r, i) { if (at < 0 && r.dayIndex === day) at = i; });
        if (at >= 0) go(at, true);
      });
    }
    refs.btnMap.addEventListener('click', function () { openMap('map'); });
    refs.btnRecord.addEventListener('click', openRecord);
    refs.btnIssue.addEventListener('click', openIssue);
    refs.btnMore.addEventListener('click', openMore);
    if (refs.btnInfo) refs.btnInfo.addEventListener('click', openInfo);

    refs.stage.addEventListener('pointerdown', dragStart);
    refs.stage.addEventListener('pointermove', dragMove);
    refs.stage.addEventListener('pointerup', dragEnd);
    refs.stage.addEventListener('pointercancel', dragEnd);
    refs.stage.addEventListener('pointerleave', function () { if (drag && drag.on) dragEnd(); });

    /* 스와이프 직후의 클릭은 삼킵니다 (구간 시트가 같이 열리지 않게) */
    refs.stage.addEventListener('click', function (e) {
      if (!state.suppressClick) return;
      state.suppressClick = false;
      e.preventDefault();
      e.stopPropagation();
    }, true);

    /* 키보드: 좌우 화살표 */
    document.addEventListener('keydown', function (e) {
      if (html.getAttribute('data-app') !== 'on') return;
      if (e.target && e.target.closest && e.target.closest('input, textarea, [contenteditable]')) return;
      if (e.key === 'ArrowRight') { go(state.index + 1, true); }
      else if (e.key === 'ArrowLeft') { go(state.index - 1, true); }
    });

    if (refs.mapLayer) {
      qsa('[data-app-maptab]', refs.mapLayer).forEach(function (btn) {
        btn.addEventListener('click', function () { setMapTab(btn.getAttribute('data-app-maptab')); });
      });
      refs.mapLayer.addEventListener('click', function (e) {
        var jump = e.target.closest ? e.target.closest('[data-app-jump]') : null;
        if (!jump) return;
        go(Number(jump.getAttribute('data-app-jump')), false);
        if (window.TripUI) window.TripUI.closeSheets();
      });
      /* 시트가 닫히면 지도 상태를 초기화 */
      refs.mapLayer.addEventListener('click', function (e) {
        if (e.target.closest && e.target.closest('[data-sheet-close]')) state.mapOpen = false;
      });
    }

    /* 구간 카드를 누르면 — 가이드는 이동 시트(guide.js), 이동 모드는 지도 시트 */
    shell.addEventListener('click', function (e) {
      var peek = e.target.closest ? e.target.closest('[data-app-peek]') : null;
      if (peek) {
        var at = -1;
        state.rows.forEach(function (r, i) { if (r.id === peek.getAttribute('data-app-peek')) at = i; });
        if (at >= 0) go(at, true);
        return;
      }
      var leg = e.target.closest ? e.target.closest('.leg[data-leg-id]') : null;
      if (!leg) return;
      if (e.target.closest('a, button')) return;
      if (qs('[data-sheet-layer="leg"]')) return;  /* guide.js 가 맡습니다 */
      openMap('map');
      var c = controller();
      if (c && c.map) c.map.focusLeg(leg.getAttribute('data-leg-id'));
    });

    /* 여행북 미리보기 (도구 시트 안) */
    document.addEventListener('click', function (e) {
      var book = e.target.closest ? e.target.closest('[data-app-book]') : null;
      if (!book) return;
      e.preventDefault();
      if (window.TripUI) window.TripUI.closeSheets();
      if (window.TripBook) window.TripBook.open(controller() && controller().plan);
    });

    /* 일정이 바뀌면(주변 추천에서 추가 등) 페이지를 다시 셉니다 */
    var article = qs('[data-article]') || qs('[data-timeline]') || qs('[data-live-page]');
    if (article && 'MutationObserver' in window) {
      var timer = null;
      var observer = new MutationObserver(function () {
        if (state.building || !isOn()) return;
        clearTimeout(timer);
        timer = setTimeout(function () { build(); }, 140);
      });
      observer.observe(article, { childList: true, subtree: true });
    }

    /* 컨트롤러 동기화 → 상단 진행·완료 표시 갱신 */
    hookController();
  }

  function hookController() {
    var c = controller();
    if (!c || c.__appHooked) return;
    c.__appHooked = true;
    var origSync = c.sync;
    c.sync = function () {
      origSync.apply(c, arguments);
      if (state.rows.length) apply(false);
    };
  }

  /* =====================================================================
   * 8. 시작 · 해제
   * ===================================================================== */
  /* 앱 셸이 main 을 통째로 가리므로, main 안에 있던 바텀 시트들은
     몸통으로 옮겨 위에 뜰 수 있게 합니다 (한 번만). */
  function liftSheets() {
    qsa('main [data-sheet-layer]').forEach(function (layer) {
      document.body.appendChild(layer);
    });
  }

  function mount() {
    if (!isOn()) return;
    liftSheets();
    moveMapFigure();
    if (!build()) {
      /* 이동 모드에 플랜 링크가 없으면 바로 안내를 띄웁니다 */
      var emptyFlag = qs('[data-live-empty]');
      if (emptyFlag && !emptyFlag.hidden) { emptyState(null); return; }
      /* 이동 모드는 컨트롤러·타임라인이 조금 늦게 만들어집니다 */
      var tries = 0;
      var wait = setInterval(function () {
        tries++;
        if (build() || tries > 40) {
          clearInterval(wait);
          if (!state.rows.length) emptyState(planNow());
        }
      }, 120);
    }
    hookController();
  }

  function teardown() {
    if (home.steps.length) restore();
    refs.track.innerHTML = '';
    if (refs.chapters) refs.chapters.innerHTML = '';
    if (state.rows.length === 0) return;
  }

  if (mq.addEventListener) mq.addEventListener('change', function () {
    if (!mq.matches) { teardown(); }
    else if (html.getAttribute('data-app') === 'on') { mount(); }
  });

  bind();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount);
  } else {
    mount();
  }

  window.TripApp = {
    shell: shell,
    build: build,
    go: function (n) { go(n, false); },
    index: function () { return state.index; },
    rows: function () { return state.rows.slice(); },
    current: currentRow,
    openMap: openMap,
    openRecord: openRecord,
    openIssue: openIssue,
    openMore: openMore,
    mount: mount,
    teardown: teardown,
    isOn: function () { return html.getAttribute('data-app') === 'on'; }
  };
})();
