/*!
 * community-db.js — 커뮤니티 데이터 어댑터 (Supabase + Local Demo Mode)
 * ---------------------------------------------------------------------------
 *  window.TripCommunity
 *    getSession() · signInWithEmail() · signUp() · signOut()
 *    listTravelogues({ region, tag, search, sort })
 *    getMyTravelogues() · getTravelogue(id)
 *    publishTravelogue(planData) · deleteTravelogue(id) · toggleLike(id)
 *
 *  설정(js/config.js)에 Supabase URL·anon key 가 없으면 Local Demo Mode 로
 *  동작합니다. 샘플 여행기(data/community-demo.json) + localStorage 를 씁니다.
 *  Supabase 가 설정돼 있으면 @supabase/supabase-js@2 를 동적으로 불러옵니다.
 * ---------------------------------------------------------------------------
 */
(function () {
  'use strict';

  var CFG = window.TRIPFLOW_CONFIG || {};
  var SUPABASE_URL = String(CFG.supabaseUrl || '').trim();
  var SUPABASE_KEY = String(CFG.supabaseAnonKey || '').trim();
  var LS_POSTS = 'tripflow_community_posts';
  var LS_USER = 'tripflow_demo_user';
  var LS_LIKES = 'tripflow_demo_likes';
  var SEED_URL = 'data/community-demo.json';

  var clientPromise = null;
  var client = null;
  var seedPromise = null;
  var seed = null;
  var viewBumps = {};
  var lastError = '';

  function isConfigured() {
    return /^https?:\/\//.test(SUPABASE_URL) && SUPABASE_KEY.length > 20;
  }

  function nowISO() { return new Date().toISOString(); }

  function readJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }
  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch (e) { return false; }
  }

  function demoUser() {
    var user = readJSON(LS_USER, null);
    return user && user.email ? user : null;
  }

  function makeDemoUser(email, nickname) {
    var name = String(nickname || '').trim();
    if (!name) name = String(email || '').split('@')[0] || '여행자';
    return {
      id: 'demo-' + String(email || 'guest').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40),
      email: email,
      nickname: name.slice(0, 24),
      demo: true,
      created_at: nowISO()
    };
  }

  function sessionPayload(user, mode) {
    return {
      signedIn: !!user,
      user: user || null,
      profile: user ? { id: user.id, nickname: user.nickname || String(user.email || '').split('@')[0] } : null,
      mode: mode
    };
  }

  /* ---------------- Supabase 로더 ---------------- */
  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.crossOrigin = 'anonymous';
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error('스크립트 로드 실패: ' + src)); };
      document.head.appendChild(s);
    });
  }

  function getClient() {
    if (client) return Promise.resolve(client);
    if (!isConfigured()) return Promise.reject(new Error('Supabase 가 설정되지 않았습니다.'));
    if (clientPromise) return clientPromise;

    clientPromise = loadScript('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js')
      .catch(function () {
        return loadScript('https://unpkg.com/@supabase/supabase-js@2/dist/umd/supabase.js');
      })
      .then(function () {
        var lib = window.supabase;
        if (!lib || typeof lib.createClient !== 'function') {
          throw new Error('supabase-js 를 초기화하지 못했습니다.');
        }
        client = lib.createClient(SUPABASE_URL, SUPABASE_KEY, {
          auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
        });
        return client;
      })
      .catch(function (err) {
        lastError = err.message;
        clientPromise = null;
        throw err;
      });
    return clientPromise;
  }

  /* ---------------- Demo 샘플 ---------------- */
  function loadSeed() {
    if (seed) return Promise.resolve(seed);
    if (seedPromise) return seedPromise;
    seedPromise = fetch(SEED_URL, { cache: 'no-cache' })
      .then(function (res) {
        if (!res.ok) throw new Error('샘플 여행기를 불러오지 못했습니다. (' + res.status + ')');
        return res.json();
      })
      .then(function (data) {
        seed = Array.isArray(data) ? data : (data.travelogues || []);
        return seed;
      })
      .catch(function () {
        seed = [];
        return seed;
      });
    return seedPromise;
  }

  function localPosts() {
    var store = readJSON(LS_POSTS, {});
    if (Array.isArray(store)) return store;
    return Object.keys(store).map(function (key) { return store[key]; });
  }

  function saveLocalPost(post) {
    var store = readJSON(LS_POSTS, {});
    if (Array.isArray(store)) {
      var found = false;
      store = store.map(function (item) {
        if (item.id === post.id) { found = true; return post; }
        return item;
      });
      if (!found) store.unshift(post);
    } else {
      store[post.id] = post;
    }
    return writeJSON(LS_POSTS, store);
  }

  function removeLocalPost(id) {
    var store = readJSON(LS_POSTS, {});
    if (Array.isArray(store)) {
      store = store.filter(function (item) { return item.id !== id; });
    } else {
      delete store[id];
    }
    return writeJSON(LS_POSTS, store);
  }

  function likedIds() {
    var ids = readJSON(LS_LIKES, []);
    return Array.isArray(ids) ? ids : [];
  }

  function decorate(post, liked) {
    var copy = {};
    Object.keys(post).forEach(function (k) { copy[k] = post[k]; });
    copy.plan_json = normalisePlan(post.plan_json);
    copy.tags = Array.isArray(post.tags) ? post.tags : [];
    copy.likes_count = Math.max(0, Number(post.likes_count) || 0) + (liked ? 1 : 0);
    copy.views_count = Math.max(0, Number(post.views_count) || 0) + (viewBumps[post.id] || 0);
    copy.liked = !!liked;
    return copy;
  }

  function normalisePlan(plan) {
    if (!plan) return { days: [] };
    if (typeof plan === 'string') {
      try { plan = JSON.parse(plan); } catch (e) { return { days: [] }; }
    }
    if (!plan.days) plan.days = [];
    plan.days.forEach(function (day, di) {
      day.id = day.id || ('day' + (di + 1));
      day.label = day.label || ((di + 1) + '일차');
      (day.steps || []).forEach(function (step, si) {
        step.id = step.id || (day.id + '-s' + (si + 1));
        step.done = false;
        step.altIndex = null;
      });
    });
    return plan;
  }

  function matches(post, opts) {
    opts = opts || {};
    if (opts.region && opts.region !== 'all' && post.region !== opts.region) return false;
    if (opts.tag && (post.tags || []).indexOf(opts.tag) === -1) return false;
    if (opts.search) {
      var q = String(opts.search).toLowerCase();
      var hay = [post.title, post.summary, post.author_name, (post.tags || []).join(' ')]
        .join(' ').toLowerCase();
      if (hay.indexOf(q) === -1) return false;
    }
    return true;
  }

  function sortPosts(list, sort) {
    if (sort === 'popular') {
      list.sort(function (a, b) {
        if ((b.likes_count || 0) !== (a.likes_count || 0)) return (b.likes_count || 0) - (a.likes_count || 0);
        return String(b.created_at).localeCompare(String(a.created_at));
      });
    } else {
      list.sort(function (a, b) { return String(b.created_at).localeCompare(String(a.created_at)); });
    }
    return list;
  }

  /* ---------------- 공개 API ---------------- */
  function getSession() {
    if (!isConfigured()) {
      return Promise.resolve(sessionPayload(demoUser(), 'demo'));
    }
    return getClient()
      .then(function (sb) { return sb.auth.getSession(); })
      .then(function (res) {
        var user = res && res.data && res.data.session ? res.data.session.user : null;
        if (!user) return sessionPayload(null, 'supabase');
        return sbProfile(user).then(function (nickname) {
          return sessionPayload({
            id: user.id,
            email: user.email,
            nickname: nickname
          }, 'supabase');
        });
      })
      .catch(function (err) {
        lastError = err.message;
        return sessionPayload(demoUser(), 'demo');
      });

    function sbProfile(user) {
      return getClient().then(function (sb) {
        return sb.from('profiles').select('nickname').eq('id', user.id).maybeSingle();
      }).then(function (res) {
        return (res && res.data && res.data.nickname) || String(user.email || '').split('@')[0];
      }).catch(function () {
        return String(user.email || '').split('@')[0];
      });
    }
  }

  function signInWithEmail(email, password) {
    email = String(email || '').trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      return Promise.reject(new Error('이메일 주소를 확인해 주세요.'));
    }
    if (!password || String(password).length < 4) {
      return Promise.reject(new Error('비밀번호는 4자 이상이어야 합니다.'));
    }
    if (!isConfigured()) {
      var existing = demoUser();
      var user = existing && existing.email === email
        ? existing
        : makeDemoUser(email, existing && existing.nickname);
      writeJSON(LS_USER, user);
      return Promise.resolve(sessionPayload(user, 'demo'));
    }
    return getClient()
      .then(function (sb) { return sb.auth.signInWithPassword({ email: email, password: password }); })
      .then(function (res) {
        if (res.error) throw new Error(res.error.message);
        return getSession();
      });
  }

  function signUp(email, password, nickname) {
    email = String(email || '').trim();
    nickname = String(nickname || '').trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      return Promise.reject(new Error('이메일 주소를 확인해 주세요.'));
    }
    if (!password || String(password).length < 6) {
      return Promise.reject(new Error('비밀번호는 6자 이상이어야 합니다.'));
    }
    if (nickname.length < 1) {
      return Promise.reject(new Error('닉네임을 입력해 주세요.'));
    }
    if (!isConfigured()) {
      var user = makeDemoUser(email, nickname);
      writeJSON(LS_USER, user);
      return Promise.resolve(sessionPayload(user, 'demo'));
    }
    return getClient()
      .then(function (sb) {
        return sb.auth.signUp({
          email: email,
          password: password,
          options: { data: { nickname: nickname.slice(0, 24) } }
        });
      })
      .then(function (res) {
        if (res.error) throw new Error(res.error.message);
        if (res.data && res.data.session) return getSession();
        return {
          signedIn: false,
          user: null,
          profile: null,
          mode: 'supabase',
          needsConfirm: true
        };
      });
  }

  function signOut() {
    if (!isConfigured()) {
      try { localStorage.removeItem(LS_USER); } catch (e) { /* 무시 */ }
      return Promise.resolve(sessionPayload(null, 'demo'));
    }
    return getClient().then(function (sb) { return sb.auth.signOut(); })
      .then(function () { return sessionPayload(null, 'supabase'); });
  }

  function listTravelogues(opts) {
    opts = opts || {};
    if (!isConfigured()) {
      return loadSeed().then(function (seedList) {
        var likes = likedIds();
        var mine = demoUser();
        var list = seedList.concat(localPosts()).filter(function (post) {
          return post.is_public !== false && matches(post, opts);
        }).map(function (post) {
          return decorate(post, likes.indexOf(post.id) !== -1);
        });
        if (mine) {
          list.forEach(function (post) {
            if (post.author_id === mine.id) post.is_own = true;
          });
        }
        return sortPosts(list, opts.sort);
      });
    }

    return getClient().then(function (sb) {
      var query = sb.from('travelogues').select('*').eq('is_public', true);
      if (opts.region && opts.region !== 'all') query = query.eq('region', opts.region);
      if (opts.tag) query = query.contains('tags', [opts.tag]);
      if (opts.search) {
        var q = String(opts.search).replace(/[%_,]/g, ' ').trim();
        if (q) query = query.or('title.ilike.%' + q + '%,summary.ilike.%' + q + '%,author_name.ilike.%' + q + '%');
      }
      query = query.order(opts.sort === 'popular' ? 'likes_count' : 'created_at', { ascending: false }).limit(60);

      return query.then(function (res) {
        if (res.error) throw new Error(res.error.message);
        var list = (res.data || []).map(function (row) {
          row.plan_json = normalisePlan(row.plan_json);
          row.liked = false;
          return row;
        });
        return attachLikes(sb, list).then(function () { return list; });
      });
    });
  }

  function attachLikes(sb, list) {
    return sb.auth.getSession().then(function (res) {
      var user = res && res.data && res.data.session ? res.data.session.user : null;
      if (!user || !list.length) return list;
      var ids = list.map(function (row) { return row.id; });
      return sb.from('travelogue_likes').select('travelogue_id')
        .eq('user_id', user.id).in('travelogue_id', ids)
        .then(function (likes) {
          var set = {};
          (likes.data || []).forEach(function (row) { set[row.travelogue_id] = true; });
          list.forEach(function (row) {
            row.liked = !!set[row.id];
            row.is_own = row.author_id === user.id;
          });
          return list;
        }).catch(function () { return list; });
    }).catch(function () { return list; });
  }

  function getTravelogue(id) {
    id = String(id || '');
    if (!id) return Promise.resolve(null);

    if (!isConfigured()) {
      return loadSeed().then(function (seedList) {
        var found = seedList.concat(localPosts()).filter(function (post) { return post.id === id; })[0];
        if (!found) return null;
        viewBumps[id] = (viewBumps[id] || 0);
        var likes = likedIds();
        var post = decorate(found, likes.indexOf(id) !== -1);
        var me = demoUser();
        if (me && post.author_id === me.id) post.is_own = true;
        return post;
      });
    }

    return getClient().then(function (sb) {
      return sb.from('travelogues').select('*').eq('id', id).maybeSingle().then(function (res) {
        if (res.error) throw new Error(res.error.message);
        if (!res.data) return null;
        var row = res.data;
        row.plan_json = normalisePlan(row.plan_json);
        row.liked = false;
        return attachLikes(sb, [row]).then(function () {
          sb.rpc('increment_travelogue_views', { p_travelogue_id: id }).then(function (r) {
            if (!r.error) row.views_count = (Number(row.views_count) || 0) + 1;
          });
          return row;
        });
      });
    });
  }

  function getMyTravelogues() {
    if (!isConfigured()) {
      var me = demoUser();
      if (!me) return Promise.resolve([]);
      return loadSeed().then(function (seedList) {
        var likes = likedIds();
        return localPosts().filter(function (post) { return post.author_id === me.id; })
          .map(function (post) {
            var item = decorate(post, likes.indexOf(post.id) !== -1);
            item.is_own = true;
            return item;
          })
          .sort(function (a, b) { return String(b.created_at).localeCompare(String(a.created_at)); });
      });
    }
    return getClient().then(function (sb) {
      return sb.auth.getSession().then(function (res) {
        var user = res && res.data && res.data.session ? res.data.session.user : null;
        if (!user) return [];
        return sb.from('travelogues').select('*').eq('author_id', user.id)
          .order('created_at', { ascending: false }).then(function (out) {
            if (out.error) throw new Error(out.error.message);
            return (out.data || []).map(function (row) {
              row.plan_json = normalisePlan(row.plan_json);
              row.is_own = true;
              return row;
            });
          });
      });
    });
  }

  function buildSummary(plan) {
    var stops = 0, legs = 0;
    (plan.days || []).forEach(function (day) {
      (day.steps || []).forEach(function (step) { if (step.leg) legs++; else stops++; });
    });
    var parts = [];
    if (plan.area) parts.push(plan.area);
    parts.push((plan.days || []).length + '일');
    parts.push('스팟 ' + stops + '곳');
    if (legs) parts.push('이동 ' + legs + '구간');
    return parts.join(' · ');
  }

  function publishTravelogue(planData) {
    if (!planData || !planData.days || !planData.days.length) {
      return Promise.reject(new Error('게시할 일정이 없습니다.'));
    }
    var title = String(planData.title || '').trim();
    if (title.length < 2) return Promise.reject(new Error('플랜 제목을 2자 이상 입력해 주세요.'));

    return getSession().then(function (session) {
      if (!session.signedIn) throw new Error('로그인이 필요합니다.');

      var region = planData.region === 'overseas' ? 'overseas' : 'domestic';
      var tags = (planData.themes || []).map(function (t) { return String(t).trim(); })
        .filter(Boolean).slice(0, 6);
      var row = {
        author_id: session.user.id,
        author_name: session.profile.nickname,
        title: title.slice(0, 120),
        summary: String(planData.summary || buildSummary(planData)).slice(0, 240),
        region: region,
        region_label: planData.regionLabel || (region === 'overseas' ? '해외' : '국내'),
        tags: tags,
        days_count: planData.days.length,
        plan_json: planData,
        is_public: true,
        likes_count: 0,
        views_count: 0
      };

      if (!isConfigured() || session.mode === 'demo') {
        row.id = 'local-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
        row.created_at = nowISO();
        row.updated_at = row.created_at;
        if (!saveLocalPost(row)) throw new Error('브라우저 저장 공간에 게시하지 못했습니다.');
        return decorate(row, false);
      }

      return getClient().then(function (sb) {
        return sb.from('travelogues').insert(row).select('*').single().then(function (res) {
          if (res.error) throw new Error(res.error.message);
          res.data.plan_json = normalisePlan(res.data.plan_json);
          return res.data;
        });
      });
    });
  }

  function deleteTravelogue(id) {
    return getSession().then(function (session) {
      if (!session.signedIn) throw new Error('로그인이 필요합니다.');
      if (!isConfigured() || session.mode === 'demo') {
        var posts = localPosts();
        var found = posts.filter(function (post) { return post.id === id; })[0];
        if (!found) throw new Error('여행기를 찾지 못했습니다.');
        if (found.author_id !== session.user.id) throw new Error('내가 올린 여행기만 삭제할 수 있습니다.');
        removeLocalPost(id);
        return { ok: true };
      }
      return getClient().then(function (sb) {
        return sb.from('travelogues').delete().eq('id', id).eq('author_id', session.user.id).then(function (res) {
          if (res.error) throw new Error(res.error.message);
          return { ok: true };
        });
      });
    });
  }

  function toggleLike(id) {
    return getSession().then(function (session) {
      if (!session.signedIn) throw new Error('로그인이 필요합니다.');
      if (!isConfigured() || session.mode === 'demo') {
        var ids = likedIds();
        var index = ids.indexOf(id);
        var liked;
        if (index === -1) { ids.push(id); liked = true; }
        else { ids.splice(index, 1); liked = false; }
        writeJSON(LS_LIKES, ids);
        return loadSeed().then(function (seedList) {
          var post = seedList.concat(localPosts()).filter(function (p) { return p.id === id; })[0];
          return { liked: liked, likes_count: Math.max(0, Number(post && post.likes_count) || 0) + (liked ? 1 : 0) };
        });
      }
      return getClient().then(function (sb) {
        return sb.rpc('toggle_travelogue_like', { p_travelogue_id: id }).then(function (res) {
          if (res.error) throw new Error(res.error.message);
          return res.data || { liked: false, likes_count: 0 };
        });
      });
    });
  }

  function onAuthChange(callback) {
    if (typeof callback !== 'function') return function () {};
    if (!isConfigured()) {
      var handler = function () { callback(demoUser()); };
      window.addEventListener('tripflow:demo-auth', handler);
      window.addEventListener('storage', handler);
      return function () {
        window.removeEventListener('tripflow:demo-auth', handler);
        window.removeEventListener('storage', handler);
      };
    }
    var unsubscribe = function () {};
    getClient().then(function (sb) {
      var sub = sb.auth.onAuthStateChange(function () { callback(); });
      unsubscribe = function () { if (sub && sub.data && sub.data.subscription) sub.data.subscription.unsubscribe(); };
    }).catch(function () { /* 무시 */ });
    return function () { unsubscribe(); };
  }

  function notifyDemoAuth() {
    try { window.dispatchEvent(new CustomEvent('tripflow:demo-auth')); } catch (e) { /* 무시 */ }
  }

  window.TripCommunity = {
    configured: isConfigured,
    setupUrl: 'https://github.com/hwko96/trip-flow-guide/blob/main/README.md#supabase-설정',
    mode: function () { return isConfigured() ? 'supabase' : 'demo'; },
    lastError: function () { return lastError; },
    getSession: getSession,
    signInWithEmail: signInWithEmail,
    signUp: signUp,
    signOut: signOut,
    listTravelogues: listTravelogues,
    getMyTravelogues: getMyTravelogues,
    getTravelogue: getTravelogue,
    publishTravelogue: publishTravelogue,
    deleteTravelogue: deleteTravelogue,
    toggleLike: toggleLike,
    onAuthChange: onAuthChange,
    notifyDemoAuth: notifyDemoAuth,
    buildSummary: buildSummary
  };
})();
