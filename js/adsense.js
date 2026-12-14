/*!
 * adsense.js — Google AdSense 로더 · 광고 슬롯 초기화
 * ---------------------------------------------------------------------------
 *  · TRIPFLOW_CONFIG.adsenseClient 가 ca-pub-… 이면 AdSense 스크립트를 넣고
 *    페이지의 .ad-slot[data-ad-slot] 자리에 <ins class="adsbygoogle"> 를 만듭니다.
 *  · 아직 승인 전(값이 비어 있음)이면 광고 자리는 헤어라인 박스만 남겨
 *    레이아웃 이동(CLS) 없이 조용하게 유지합니다.
 * ---------------------------------------------------------------------------
 */
(function () {
  'use strict';

  var config = window.TRIPFLOW_CONFIG || {};
  var client = String(config.adsenseClient || '').trim();
  var slots = config.adsenseSlots || {};
  var valid = /^ca-pub-\d{10,}$/.test(client);
  var loading = false;

  function slotId(name) {
    return String(slots[name] || '').trim();
  }

  function makeIns(name) {
    var ins = document.createElement('ins');
    ins.className = 'adsbygoogle ad-slot__unit';
    ins.style.display = 'block';
    ins.setAttribute('data-ad-client', client);
    ins.setAttribute('data-ad-slot', slotId(name));
    ins.setAttribute('data-full-width-responsive', 'true');
    ins.setAttribute('data-ad-format', name === 'homeFeed' ? 'auto' : 'rectangle');
    return ins;
  }

  function fill(box) {
    var name = box.getAttribute('data-ad-slot');
    if (!name || !slotId(name)) {
      box.setAttribute('data-ad-status', 'pending');
      return;
    }
    if (box.getAttribute('data-ad-status') === 'filled') return;
    var inner = box.querySelector('.ad-slot__inner');
    if (!inner) {
      inner = document.createElement('div');
      inner.className = 'ad-slot__inner';
      box.appendChild(inner);
    }
    inner.innerHTML = '';
    box.setAttribute('data-ad-status', 'loading');
    var ins = makeIns(name);
    inner.appendChild(ins);
    try {
      (window.adsbygoogle = window.adsbygoogle || []).push({});
      box.setAttribute('data-ad-status', 'filled');
    } catch (err) {
      box.setAttribute('data-ad-status', 'pending');
      if (window.console && console.warn) console.warn('[adsense] 슬롯 초기화 실패', name, err);
    }
  }

  function initSlots() {
    var boxes = document.querySelectorAll('.ad-slot[data-ad-slot]');
    Array.prototype.forEach.call(boxes, function (box) {
      if (valid) {
        fill(box);
      } else {
        box.setAttribute('data-ad-status', 'pending');
        var inner = box.querySelector('.ad-slot__inner');
        if (inner) inner.innerHTML = '';
      }
    });
  }

  function loadScript() {
    if (loading || !valid) return;
    loading = true;
    var script = document.createElement('script');
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' +
      encodeURIComponent(client);
    script.onerror = function () {
      loading = false;
      Array.prototype.forEach.call(document.querySelectorAll('.ad-slot[data-ad-slot]'), function (box) {
        box.setAttribute('data-ad-status', 'pending');
      });
    };
    document.head.appendChild(script);
  }

  function start() {
    initSlots();
    if (valid) loadScript();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }

  window.TripAdsense = {
    configured: valid,
    refresh: initSlots
  };
})();
