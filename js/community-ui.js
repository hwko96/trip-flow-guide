/*!
 * community-ui.js — 커뮤니티 공통 UI (로그인 모달 · 내 여행기 · 데모 안내)
 * ---------------------------------------------------------------------------
 *  window.TripCommunityUI
 *    refreshAuth() · ensureSignedIn() · openAuth() · openMyTrips()
 *    initBanner() · toast() · publishPlan(plan)
 * ---------------------------------------------------------------------------
 */
(function () {
  'use strict';

  var DB = window.TripCommunity;
  if (!DB) return;

  var built = false;
  var layers = {};
  var authMode = 'signin';
  var authResolver = null;
  var authReason = '';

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

  function toast(message, tone) {
    var el = document.querySelector('.livetoast');
    if (!el) {
      el = document.createElement('div');
      el.className = 'livetoast';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.setAttribute('data-tone', tone || '');
    el.setAttribute('data-open', 'true');
    clearTimeout(toast._timer);
    toast._timer = setTimeout(function () { el.removeAttribute('data-open'); }, 3200);
  }

  /* ---------------- DOM ---------------- */
  function build() {
    if (built) return;
    built = true;

    var wrap = document.createElement('div');
    wrap.innerHTML = [
      '<div class="cm-layer" data-cm-layer="auth" hidden>',
      '  <div class="cm-scrim" data-cm-close></div>',
      '  <section class="cm-panel" role="dialog" aria-modal="true" aria-labelledby="cm-auth-h" tabindex="-1">',
      '    <header class="cm-panel__head">',
      '      <p class="kicker">MEMBER<span>커뮤니티 회원</span></p>',
      '      <h2 id="cm-auth-h" data-cm-auth-title>로그인</h2>',
      '      <button class="cm-close" type="button" data-cm-close aria-label="닫기">닫기</button>',
      '    </header>',
      '    <p class="cm-panel__reason" data-cm-reason hidden></p>',
      '    <div class="cm-tabs" role="tablist" aria-label="로그인 또는 회원가입">',
      '      <button type="button" role="tab" data-cm-tab="signin" aria-selected="true">로그인</button>',
      '      <button type="button" role="tab" data-cm-tab="signup" aria-selected="false">회원가입</button>',
      '    </div>',
      '    <form class="cm-form" data-cm-form novalidate>',
      '      <label class="cm-field"><span>이메일</span>',
      '        <input type="email" name="email" autocomplete="email" inputmode="email" required placeholder="you@example.com"></label>',
      '      <label class="cm-field" data-cm-nickname hidden><span>닉네임</span>',
      '        <input type="text" name="nickname" autocomplete="nickname" maxlength="24" placeholder="여행기 작성자 이름"></label>',
      '      <label class="cm-field"><span>비밀번호</span>',
      '        <input type="password" name="password" autocomplete="current-password" minlength="4" required placeholder="4자 이상"></label>',
      '      <p class="cm-msg" data-cm-msg role="alert" hidden></p>',
      '      <button class="btn btn--solid cm-submit" type="submit" data-cm-submit>로그인</button>',
      '      <p class="cm-note" data-cm-note></p>',
      '      <p class="cm-fine">계속하면 <a href="privacy.html" target="_blank" rel="noopener">개인정보처리방침</a>에 동의하는 것으로 봅니다.</p>',
      '    </form>',
      '  </section>',
      '</div>',
      '<div class="cm-layer" data-cm-layer="trips" hidden>',
      '  <div class="cm-scrim" data-cm-close></div>',
      '  <aside class="cm-drawer" role="dialog" aria-modal="true" aria-labelledby="cm-trips-h" tabindex="-1">',
      '    <header class="cm-panel__head">',
      '      <p class="kicker">MY TRAVELOGUES<span>내 여행기</span></p>',
      '      <h2 id="cm-trips-h">내가 올린 여행기</h2>',
      '      <button class="cm-close" type="button" data-cm-close aria-label="닫기">닫기</button>',
      '    </header>',
      '    <p class="cm-panel__who" data-cm-who></p>',
      '    <div class="cm-mytrips" data-cm-mytrips><p class="cm-empty">불러오는 중입니다.</p></div>',
      '    <div class="cm-drawer__foot">',
      '      <a class="btn btn--solid btn--sm" href="planner.html">+ 새 여행기 올리기</a>',
      '      <button class="btn btn--line btn--sm" type="button" data-cm-signout>로그아웃</button>',
      '    </div>',
      '  </aside>',
      '</div>'
    ].join('\n');
    document.body.appendChild(wrap);

    layers.auth = wrap.querySelector('[data-cm-layer="auth"]');
    layers.trips = wrap.querySelector('[data-cm-layer="trips"]');

    wrap.addEventListener('click', function (e) {
      var t = e.target;
      if (!t.closest) return;
      if (t.closest('[data-cm-close]')) { closeAll(); return; }

      var tab = t.closest('[data-cm-tab]');
      if (tab) { setAuthMode(tab.getAttribute('data-cm-tab')); return; }

      if (t.closest('[data-cm-signout]')) {
        DB.signOut().then(function () {
          closeAll();
          refreshAuth();
          toast('로그아웃했습니다');
        });
      }
    });

    layers.auth.querySelector('[data-cm-form]').addEventListener('submit', function (e) {
      e.preventDefault();
      submitAuth();
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeAll();
    });

    refreshAuth();
  }

  function openLayer(name) {
    build();
    Object.keys(layers).forEach(function (key) {
      if (layers[key]) layers[key].hidden = key !== name;
    });
    document.documentElement.setAttribute('data-cm-open', 'true');
    var panel = layers[name].querySelector('.cm-panel, .cm-drawer');
    if (panel) panel.focus();
  }

  function closeAll() {
    build();
    Object.keys(layers).forEach(function (key) { if (layers[key]) layers[key].hidden = true; });
    document.documentElement.removeAttribute('data-cm-open');
    if (authResolver) {
      authResolver(null);
      authResolver = null;
    }
  }

  function setAuthMode(mode) {
    authMode = mode === 'signup' ? 'signup' : 'signin';
    var layer = layers.auth;
    layer.querySelectorAll('[data-cm-tab]').forEach(function (btn) {
      btn.setAttribute('aria-selected', String(btn.getAttribute('data-cm-tab') === authMode));
    });
    layer.querySelector('[data-cm-nickname]').hidden = authMode !== 'signup';
    layer.querySelector('[data-cm-auth-title]').textContent = authMode === 'signup' ? '회원가입' : '로그인';
    layer.querySelector('[data-cm-submit]').textContent = authMode === 'signup' ? '회원가입' : '로그인';
    var pass = layer.querySelector('[name="password"]');
    pass.setAttribute('autocomplete', authMode === 'signup' ? 'new-password' : 'current-password');
    pass.setAttribute('minlength', authMode === 'signup' ? '6' : '4');
    pass.setAttribute('placeholder', authMode === 'signup' ? '6자 이상' : '4자 이상');
    var note = layer.querySelector('[data-cm-note]');
    note.textContent = DB.mode() === 'demo'
      ? '지금은 로컬 데모 모드입니다. 이 브라우저에만 저장되며 실제 회원 인증이 아닙니다.'
      : '가입 확인 메일을 보내는 설정이면 메일함에서 링크를 먼저 확인해 주세요.';
  }

  function authMessage(text, tone) {
    build();
    var msg = layers.auth.querySelector('[data-cm-msg]');
    if (!text) { msg.hidden = true; msg.textContent = ''; return; }
    msg.hidden = false;
    msg.textContent = text;
    msg.setAttribute('data-tone', tone || 'error');
  }

  function submitAuth() {
    var layer = layers.auth;
    var form = layer.querySelector('[data-cm-form]');
    var data = new FormData(form);
    var email = String(data.get('email') || '').trim();
    var password = String(data.get('password') || '');
    var nickname = String(data.get('nickname') || '').trim();
    var submit = layer.querySelector('[data-cm-submit]');

    authMessage('');
    submit.disabled = true;
    submit.textContent = authMode === 'signup' ? '가입 중…' : '로그인 중…';

    var job = authMode === 'signup'
      ? DB.signUp(email, password, nickname)
      : DB.signInWithEmail(email, password);

    job.then(function (session) {
      submit.disabled = false;
      setAuthMode(authMode);
      if (session && session.needsConfirm) {
        authMessage('가입 확인 메일을 보냈습니다. 메일의 링크를 누른 뒤 로그인해 주세요.', 'info');
        return;
      }
      if (!session || !session.signedIn) {
        authMessage('로그인 정보를 확인하지 못했습니다.', 'error');
        return;
      }
      form.reset();
      var resolver = authResolver;
      authResolver = null;
      closeAll();
      refreshAuth();
      toast(session.profile.nickname + '님, 환영합니다');
      if (resolver) resolver(session);
      try {
        window.dispatchEvent(new CustomEvent('tripflow:auth', { detail: session }));
      } catch (e) { /* 무시 */ }
    }).catch(function (err) {
      submit.disabled = false;
      setAuthMode(authMode);
      authMessage(err.message || '처리하지 못했습니다.', 'error');
    });
  }

  /* ---------------- 인증 · 내 여행기 ---------------- */
  function openAuth(mode, reason) {
    build();
    setAuthMode(mode || 'signin');
    authReason = reason || '';
    var reasonEl = layers.auth.querySelector('[data-cm-reason]');
    reasonEl.hidden = !authReason;
    reasonEl.textContent = authReason;
    authMessage('');
    openLayer('auth');
  }

  function ensureSignedIn(options) {
    options = options || {};
    return DB.getSession().then(function (session) {
      if (session && session.signedIn) return session;
      return new Promise(function (resolve) {
        authResolver = resolve;
        openAuth('signin', options.reason || '이 기능은 로그인 후 이용할 수 있습니다.');
      });
    });
  }

  function openMyTrips() {
    build();
    DB.getSession().then(function (session) {
      if (!session || !session.signedIn) {
        openAuth('signin', '내 여행기를 보려면 로그인 또는 닉네임 가입이 필요합니다.');
        return;
      }
      openLayer('trips');
      var box = layers.trips.querySelector('[data-cm-mytrips]');
      box.innerHTML = '<p class="cm-empty">불러오는 중입니다.</p>';
      DB.getMyTravelogues().then(function (list) {
        var who = layers.trips.querySelector('[data-cm-who]');
        who.textContent = session.profile.nickname + ' · ' + session.user.email +
          (session.mode === 'demo' ? ' · 데모 모드' : '');
        if (!list.length) {
          box.innerHTML = '<p class="cm-empty"><strong>아직 올린 여행기가 없습니다.</strong>플랜 스튜디오에서 일정을 만든 뒤 <em>커뮤니티에 게시하기</em>를 눌러 보세요.</p>';
          return;
        }
        box.innerHTML = list.map(function (post) {
          return '<article class="cm-mytrip">' +
            '<a href="trip.html?id=' + encodeURIComponent(post.id) + '">' +
            '<p class="cm-mytrip__meta">' + esc(post.region_label || '') + ' · ' + esc(dateLabel(post.created_at)) + '</p>' +
            '<h3>' + esc(post.title) + '</h3>' +
            '<p class="cm-mytrip__sum">' + esc(post.summary || '') + '</p></a>' +
            '<div class="cm-mytrip__acts">' +
            '<span>좋아요 ' + (post.likes_count || 0) + '</span>' +
            '<button class="btn btn--line btn--sm" type="button" data-cm-delete="' + esc(post.id) + '">삭제</button>' +
            '</div></article>';
        }).join('');
      }).catch(function (err) {
        box.innerHTML = '<p class="cm-empty">' + esc(err.message) + '</p>';
      });
    });
  }

  function deleteTrip(id) {
    if (!window.confirm('이 여행기를 삭제할까요? 되돌릴 수 없습니다.')) return;
    DB.deleteTravelogue(id).then(function () {
      toast('여행기를 삭제했습니다');
      openMyTrips();
      try { window.dispatchEvent(new CustomEvent('tripflow:community-change')); } catch (e) { /* 무시 */ }
    }).catch(function (err) { toast(err.message, 'warn'); });
  }

  /* ---------------- 로그인 상태 표시 ---------------- */
  function refreshAuth() {
    DB.getSession().then(function (session) {
      document.querySelectorAll('[data-auth-slot]').forEach(function (slot) {
        if (session && session.signedIn) {
          slot.innerHTML = '<button class="btn btn--line btn--sm cm-account" type="button" data-cm-open-trips>' +
            '<span class="cm-account__name">' + esc(session.profile.nickname) + '</span>' +
            '<span class="cm-account__sub">내 여행기</span></button>';
        } else {
          slot.innerHTML = '<button class="btn btn--line btn--sm" type="button" data-cm-open-auth>로그인</button>';
        }
      });
    });
  }

  /* ---------------- 설정 안내 배너 ---------------- */
  function initBanner() {
    var target = document.querySelector('[data-setup-banner]');
    if (!target || DB.configured()) return;
    var dismissed = false;
    try { dismissed = sessionStorage.getItem('tripflow_setup_dismissed') === '1'; } catch (e) { /* 무시 */ }
    if (dismissed) return;
    target.hidden = false;
    target.innerHTML = '<div class="cm-banner__body">' +
      '<p><strong>로컬 데모 모드</strong> — 샘플 여행기와 이 브라우저 저장소로 커뮤니티를 시험하는 중입니다. ' +
      'Supabase를 연결하면 실제 회원·DB로 전환됩니다.</p>' +
      '<div class="cm-banner__acts">' +
      '<a href="' + DB.setupUrl + '" target="_blank" rel="noopener">설정 안내</a>' +
      '<button type="button" data-cm-dismiss>닫기</button>' +
      '</div></div>';
    target.addEventListener('click', function (e) {
      if (e.target.closest && e.target.closest('[data-cm-dismiss]')) {
        target.hidden = true;
        try { sessionStorage.setItem('tripflow_setup_dismissed', '1'); } catch (err) { /* 무시 */ }
      }
    });
  }

  /* ---------------- 플랜 게시 ---------------- */
  function publishPlan(plan, options) {
    options = options || {};
    return ensureSignedIn({ reason: '여행기를 커뮤니티에 게시하려면 로그인 또는 닉네임 가입이 필요합니다.' })
      .then(function (session) {
        if (!session) return null;
        toast('여행기를 게시하는 중입니다…');
        return DB.publishTravelogue(plan).then(function (post) {
          toast('커뮤니티에 게시했습니다 · ' + post.author_name);
          var url = 'trip.html?id=' + encodeURIComponent(post.id);
          if (options.redirect !== false) {
            setTimeout(function () { location.href = url; }, 550);
          }
          return post;
        });
      })
      .catch(function (err) {
        if (err && err.message) toast(err.message, 'warn');
        return null;
      });
  }

  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t.closest) return;
    if (t.closest('[data-cm-open-auth]')) { openAuth('signin'); return; }
    if (t.closest('[data-cm-open-trips]')) { openMyTrips(); return; }
    var del = t.closest('[data-cm-delete]');
    if (del) { deleteTrip(del.getAttribute('data-cm-delete')); }
  });

  DB.onAuthChange(function () { refreshAuth(); });

  function init() {
    build();
    refreshAuth();
    initBanner();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.TripCommunityUI = {
    refreshAuth: refreshAuth,
    ensureSignedIn: ensureSignedIn,
    openAuth: openAuth,
    openMyTrips: openMyTrips,
    initBanner: initBanner,
    toast: toast,
    publishPlan: publishPlan
  };
})();
