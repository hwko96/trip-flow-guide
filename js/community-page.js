/*!
 * community-page.js — 커뮤니티 피드 (community.html)
 *  · 지역(국내/해외) · 정렬(최신/인기) · 검색 · 태그 필터
 *  · 카드에서 좋아요, 여행기 보기
 */
(function () {
  'use strict';

  var DB = window.TripCommunity;
  var UI = window.TripCommunityUI;
  var root = document.querySelector('[data-community-feed]');
  if (!DB || !UI || !root) return;

  var state = { region: 'all', sort: 'latest', search: '', tag: '' };
  var feed = document.querySelector('[data-cm-feed]');
  var countEl = document.querySelector('[data-cm-count]');
  var emptyEl = document.querySelector('[data-cm-empty]');
  var searchEl = document.querySelector('[data-cm-search]');
  var tagWrap = document.querySelector('[data-cm-tags]');
  var timer = null;

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function dateLabel(value) {
    var d = new Date(value || Date.now());
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' +
      String(d.getDate()).padStart(2, '0');
  }
  function num(value) { return (Number(value) || 0).toLocaleString('ko-KR'); }

  function routeLine(plan) {
    var names = [];
    ((plan && plan.days) || []).forEach(function (day) {
      (day.steps || []).forEach(function (step) {
        var name = step.place && step.place.name;
        if (!name && step.leg && step.leg.to) name = step.leg.to.name;
        if (name && names[names.length - 1] !== name) names.push(name);
      });
    });
    names = names.slice(0, 5);
    return names.length ? names.join(' → ') : '';
  }

  function card(post, index) {
    var route = routeLine(post.plan_json);
    var tags = (post.tags || []).slice(0, 3).map(function (tag) {
      return '<button class="tag tag--btn" type="button" data-cm-tag="' + esc(tag) + '">' + esc(tag) + '</button>';
    }).join('');
    return '<article class="cm-card' + (index === 0 ? ' cm-card--lead' : '') + '" data-cm-id="' + esc(post.id) + '">' +
      '<a class="cm-card__link" href="trip.html?id=' + encodeURIComponent(post.id) + '">' +
      '<div class="cm-card__top">' +
      '<p class="cm-card__kicker"><span class="cm-card__region">' + esc(post.region_label || (post.region === 'overseas' ? '해외' : '국내')) + '</span>' +
      (post.plan_json && post.plan_json.area ? '<span>' + esc(post.plan_json.area) + '</span>' : '') +
      '<span class="sep">·</span><span>' + esc(post.days_count || 1) + '일</span></p>' +
      '<p class="cm-card__num">' + String(index + 1).padStart(2, '0') + '</p>' +
      '</div>' +
      '<h3 class="cm-card__title">' + esc(post.title) + '</h3>' +
      '<p class="cm-card__sum">' + esc(post.summary || '') + '</p>' +
      (route ? '<p class="cm-card__route"><span>ROUTE</span>' + esc(route) + '</p>' : '') +
      (tags ? '<div class="cm-card__tags">' + tags + '</div>' : '') +
      '<p class="cm-card__meta"><span class="cm-card__author">by ' + esc(post.author_name || '여행자') + '</span>' +
      '<span>' + esc(dateLabel(post.created_at)) + '</span>' +
      '<span>조회 ' + num(post.views_count) + '</span></p>' +
      '</a>' +
      '<div class="cm-card__acts">' +
      '<button class="cm-like" type="button" data-cm-like="' + esc(post.id) + '" aria-pressed="' + (post.liked ? 'true' : 'false') + '">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M12 20.3 4.9 13.2a4.6 4.6 0 0 1 6.5-6.5l.6.6.6-.6a4.6 4.6 0 0 1 6.5 6.5Z"/></svg>' +
      '<span>좋아요</span><b data-cm-like-count>' + num(post.likes_count) + '</b></button>' +
      '<a class="cm-card__open" href="trip.html?id=' + encodeURIComponent(post.id) + '">일정·지도 보기</a>' +
      '</div></article>';
  }

  function render() {
    root.setAttribute('data-loading', 'true');
    DB.listTravelogues(state).then(function (list) {
      root.removeAttribute('data-loading');
      if (countEl) countEl.textContent = list.length ? list.length + '편' : '';
      if (!list.length) {
        feed.innerHTML = '';
        emptyEl.hidden = false;
        emptyEl.innerHTML = '<strong>조건에 맞는 여행기가 없습니다.</strong>' +
          '<p>지역·검색어를 바꾸거나, 첫 여행기를 올려 보세요.</p>';
        return;
      }
      emptyEl.hidden = true;
      feed.innerHTML = list.map(card).join('');
      var lead = feed.querySelector('.cm-card--lead');
      if (lead) lead.classList.add('is-lead');
    }).catch(function (err) {
      root.removeAttribute('data-loading');
      feed.innerHTML = '';
      emptyEl.hidden = false;
      emptyEl.innerHTML = '<strong>여행기를 불러오지 못했습니다.</strong><p>' + esc(err.message) + '</p>';
    });
  }

  function renderTags() {
    if (!tagWrap) return;
    var tags = ['대중교통', '자연', '미식', '야경', '가족', '가성비', '도시'];
    tagWrap.innerHTML = tags.map(function (tag) {
      return '<button class="chip-filter" type="button" data-cm-tag="' + esc(tag) + '" aria-pressed="' +
        (state.tag === tag ? 'true' : 'false') + '">' + esc(tag) + '</button>';
    }).join('');
  }

  function setRegion(region) {
    state.region = region;
    document.querySelectorAll('[data-cm-region]').forEach(function (btn) {
      btn.setAttribute('aria-pressed', String(btn.getAttribute('data-cm-region') === region));
    });
    render();
  }

  function setSort(sort) {
    state.sort = sort;
    document.querySelectorAll('[data-cm-sort]').forEach(function (btn) {
      btn.setAttribute('aria-pressed', String(btn.getAttribute('data-cm-sort') === sort));
    });
    render();
  }

  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t.closest) return;

    var region = t.closest('[data-cm-region]');
    if (region) { setRegion(region.getAttribute('data-cm-region')); return; }

    var sort = t.closest('[data-cm-sort]');
    if (sort) { setSort(sort.getAttribute('data-cm-sort')); return; }

    var tag = t.closest('[data-cm-tag]');
    if (tag) {
      var value = tag.getAttribute('data-cm-tag');
      state.tag = state.tag === value ? '' : value;
      renderTags();
      render();
      return;
    }

    var like = t.closest('[data-cm-like]');
    if (like) {
      e.preventDefault();
      var id = like.getAttribute('data-cm-like');
      UI.ensureSignedIn({ reason: '좋아요를 누르려면 로그인 또는 닉네임 가입이 필요합니다.' }).then(function (session) {
        if (!session) return;
        DB.toggleLike(id).then(function (result) {
          like.setAttribute('aria-pressed', String(result.liked));
          var count = like.querySelector('[data-cm-like-count]');
          if (count) count.textContent = num(result.likes_count);
        }).catch(function (err) { UI.toast(err.message, 'warn'); });
      });
    }
  });

  if (searchEl) {
    searchEl.addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(function () {
        state.search = searchEl.value.trim();
        render();
      }, 260);
    });
  }

  window.addEventListener('tripflow:community-change', render);

  renderTags();
  render();
})();
