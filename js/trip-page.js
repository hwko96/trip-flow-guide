/*!
 * trip-page.js — 커뮤니티 여행기 뷰어 (trip.html?id=…)
 *  · 여행기 본문 · 전체 경로 지도 · 일차별 타임라인
 *  · 좋아요 · 공유 링크 · 내 플랜으로 복사
 *  · 모바일 라이브 컴패니언(완료 · +15/+30/+60분 · 내 위치 · 바텀 시트)
 */
(function () {
  'use strict';

  var DB = window.TripCommunity;
  var UI = window.TripCommunityUI;
  var page = document.querySelector('[data-trip-page]');
  if (!page || !DB) return;

  var state = { post: null, plan: null };

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function dateLabel(value) {
    var d = new Date(value || Date.now());
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일';
  }
  function num(value) { return (Number(value) || 0).toLocaleString('ko-KR'); }
  function b64url(text) {
    var bytes = new TextEncoder().encode(text);
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function planCode(plan) {
    var slim = {
      v: 1, title: plan.title, shortTitle: plan.shortTitle, region: plan.region,
      regionLabel: plan.regionLabel, area: plan.area, city: plan.city, themes: plan.themes,
      days: (plan.days || []).map(function (day) {
        return {
          id: day.id, label: day.label, title: day.title,
          steps: (day.steps || []).map(function (step) {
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

  function setText(selector, value) {
    var el = page.querySelector(selector);
    if (el) el.textContent = value;
  }

  function showMissing(message) {
    var body = page.querySelector('[data-trip-body]');
    var missing = page.querySelector('[data-trip-missing]');
    if (body) body.hidden = true;
    if (missing) {
      missing.hidden = false;
      missing.innerHTML = '<strong>여행기를 찾지 못했습니다.</strong><p>' + esc(message) +
        '</p><p><a href="community.html">커뮤니티로 돌아가기</a></p>';
    }
    setText('[data-trip-title]', '여행기를 찾지 못했습니다');
    setText('[data-trip-summary]', '주소의 여행기 ID가 잘렸거나 삭제된 글입니다.');
  }

  function render(post) {
    state.post = post;
    var plan = post.plan_json || { days: [] };
    state.plan = plan;

    document.title = post.title + ' | 트립플로우 커뮤니티';
    var desc = post.summary || '';
    var metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) metaDesc.setAttribute('content', desc);
    var ogTitle = document.querySelector('meta[property="og:title"]');
    if (ogTitle) ogTitle.setAttribute('content', post.title);
    var ogDesc = document.querySelector('meta[property="og:description"]');
    if (ogDesc) ogDesc.setAttribute('content', desc);

    setText('[data-trip-title]', post.title);
    setText('[data-trip-summary]', post.summary || '');
    setText('[data-trip-kicker]', (post.region_label || (post.region === 'overseas' ? '해외' : '국내')) +
      (plan.area ? ' · ' + plan.area : ''));
    setText('[data-trip-author]', post.author_name || '여행자');
    setText('[data-trip-date]', dateLabel(post.created_at));
    setText('[data-trip-days]', (post.days_count || plan.days.length || 1) + '일 일정');
    setText('[data-trip-views]', '조회 ' + num(post.views_count));

    var tags = page.querySelector('[data-trip-tags]');
    if (tags) {
      tags.innerHTML = (post.tags || []).map(function (tag) {
        return '<span class="tag">' + esc(tag) + '</span>';
      }).join('');
    }

    var likeBtn = page.querySelector('[data-trip-like]');
    if (likeBtn) {
      likeBtn.setAttribute('aria-pressed', String(!!post.liked));
   }
    setText('[data-trip-likes]', num(post.likes_count));

    if (window.TripLive) {
      window.TripLive.renderTimeline(plan, page.querySelector('[data-timeline]'));

      /* 1일차와 2일차 사이 — 본문 중간 광고 자리 (설정 시 adsense.js 가 채움) */
      var timeline = page.querySelector('[data-timeline]');
      var days = timeline ? timeline.querySelectorAll('.day') : [];
      if (days.length > 1) {
        var mid = document.createElement('div');
        mid.className = 'ad-slot ad-slot--inarticle';
        mid.setAttribute('data-ad-slot', 'articleMid');
        mid.setAttribute('role', 'complementary');
        mid.setAttribute('aria-label', '광고');
        mid.innerHTML = '<p class="ad-slot__label">ADVERTISEMENT</p><div class="ad-slot__inner"></div>';
        days[1].before(mid);
        if (window.TripAdsense) window.TripAdsense.refresh();
      }

      var bar = document.querySelector('[data-livebar]');
      if (bar) bar.innerHTML = window.TripLive.livebarMarkup();
      var controller = new window.TripLive.Controller({
        plan: plan,
        mapEl: page.querySelector('[data-map-canvas]'),
        sheetLayer: document.querySelector('[data-sheet-layer="live"]')
      });
      controller.init();
      window.TripLive.controller = controller;
      window.TripLive.bindMapChrome(controller);
    }

    var mapLabel = page.querySelector('[data-map-day-label]');
    if (mapLabel) mapLabel.textContent = (plan.days.length || 1) + '일 · ' +
      (plan.area || post.region_label || '');

    var routeNote = page.querySelector('[data-trip-route-note]');
    if (routeNote) {
      var legs = 0, stops = 0;
      (plan.days || []).forEach(function (day) {
        (day.steps || []).forEach(function (step) { if (step.leg) legs++; else stops++; });
      });
      routeNote.textContent = '스팟 ' + stops + '곳 · 이동 ' + legs + '구간 · 직접 만든 일정';
    }
  }

  function share() {
    var post = state.post;
    if (!post) return;
    var url = location.href.split('#')[0];
    if (navigator.share) {
      navigator.share({ title: post.title, text: post.summary || '', url: url })
        .catch(function () { /* 사용자가 취소 */ });
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () {
        UI && UI.toast('공유 링크를 복사했습니다');
      }).catch(function () { UI && UI.toast(url, 'warn'); });
      return;
    }
    window.prompt('이 링크를 복사하세요', url);
  }

  function copyToPlanner() {
    var plan = state.plan;
    if (!plan) return;
    location.href = 'planner.html#plan=' + planCode(plan);
  }

  page.addEventListener('click', function (e) {
    var t = e.target;
    if (!t.closest) return;
    if (t.closest('[data-trip-share]')) { share(); return; }
    if (t.closest('[data-trip-copy]')) { copyToPlanner(); return; }
    var like = t.closest('[data-trip-like]');
    if (like) {
      like.disabled = true;
      UI.ensureSignedIn({ reason: '좋아요를 누르려면 로그인 또는 닉네임 가입이 필요합니다.' })
        .then(function (session) {
          if (!session) return null;
          return DB.toggleLike(state.post.id);
        })
        .then(function (result) {
          if (!result) return;
          like.setAttribute('aria-pressed', String(result.liked));
          setText('[data-trip-likes]', num(result.likes_count));
          UI.toast(result.liked ? '좋아요를 눌렀습니다' : '좋아요를 취소했습니다');
        })
        .catch(function (err) { UI.toast(err.message, 'warn'); })
        .then(function () { like.disabled = false; });
    }
  });

  var id = new URLSearchParams(location.search).get('id');
  if (!id) {
    showMissing('주소에 ?id= 값이 없습니다.');
    return;
  }

  DB.getTravelogue(id).then(function (post) {
    if (!post) { showMissing('삭제되었거나 공개되지 않은 여행기입니다.'); return; }
    render(post);
  }).catch(function (err) {
    showMissing(err.message);
  });
})();
