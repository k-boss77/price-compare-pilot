/* 최저가 비교 파일럿 — data/compare.json 을 읽어 카드형 가격비교를 그린다. */
(function () {
  'use strict';

  var DATA_URL = 'data/compare.json';

  var cardsEl = document.getElementById('cards');
  var statusEl = document.getElementById('status');
  var summaryEl = document.getElementById('summary');
  var itemCountEl = document.getElementById('itemCount');
  var updatedAtEl = document.getElementById('updatedAt');
  var winCountsEl = document.getElementById('winCounts');
  var footUpdatedEl = document.getElementById('footUpdated');

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function won(n) {
    var num = Number(n);
    if (!isFinite(num)) return '-';
    return num.toLocaleString('ko-KR') + '원';
  }

  function safeUrl(url) {
    return typeof url === 'string' && /^https:\/\//i.test(url) ? url : '#';
  }

  /* 받침 유무에 따라 '이' / '가' (예: 쿠팡이, 네이버가) */
  function subjectParticle(name) {
    var s = String(name || '');
    if (!s) return '';
    var code = s.charCodeAt(s.length - 1);
    var hasJong = code >= 0xac00 && code <= 0xd7a3 && (code - 0xac00) % 28 !== 0;
    return hasJong ? '이' : '가';
  }

  function stamp(iso) {
    if (!iso) return '-';
    var s = String(iso);
    var date = s.slice(0, 10);
    var time = s.length >= 16 ? s.slice(11, 16) : '';
    return time ? date + ' ' + time : date;
  }

  function offerHtml(offer, item, winnerPrice) {
    var isWin = offer.kind === item.cheaper_side;
    var gap = Number(offer.price) - winnerPrice;
    var sub = offer.kind === 'coupang' ? offer.match_label : offer.link_type;
    var tag = isWin
      ? '<span class="lowTag">최저가</span>'
      : (gap > 0 ? '<span class="gapTag">+' + esc(won(gap)) + '</span>' : '');

    return '' +
      '<div class="offer' + (isWin ? ' is-win' : '') + '" data-platform="' + esc(offer.platform) + '">' +
        '<div class="offerHead">' +
          '<span class="plat">' + esc(offer.platform) + '</span>' +
          tag +
        '</div>' +
        '<p class="price">' + esc(won(offer.price)) + '</p>' +
        '<p class="ship">' + esc(offer.shipping) + '</p>' +
        '<dl class="meta">' +
          '<div><dt>기준일</dt><dd>' + esc(offer.checked_at) + '</dd></div>' +
          (sub ? '<div><dt>구분</dt><dd>' + esc(sub) + '</dd></div>' : '') +
        '</dl>' +
        '<a class="buy" href="' + esc(safeUrl(offer.url)) + '" target="_blank" rel="noopener noreferrer sponsored">' +
          esc(offer.platform) + '에서 보기 →' +
        '</a>' +
      '</div>';
  }

  function cardHtml(item, index) {
    var all = item.offers || [];
    var offers = all.slice().sort(function (a, b) { return a.price - b.price; });
    var winnerPrice = offers.length ? Number(offers[0].price) : 0;
    var idx = index + 1 < 10 ? '0' + (index + 1) : String(index + 1);
    var sheetOffer = all.filter(function (o) { return o.kind === 'sheet'; })[0];
    var subname = sheetOffer ? sheetOffer.product_name : '';

    var offersHtml = offers.map(function (offer) {
      return offerHtml(offer, item, winnerPrice);
    }).join('');

    var cautions = (item.cautions || []).map(function (text) {
      return '<li><span class="cMark" aria-hidden="true">!</span><span>' + esc(text) + '</span></li>';
    }).join('');
    var cautionsHtml = cautions
      ? '<ul class="cautions" aria-label="확인 필요 사항">' + cautions + '</ul>'
      : '';

    var detailRows = (item.offers || []).map(function (offer) {
      var extra = offer.kind === 'coupang'
        ? ' · ' + esc(offer.match_label)
        : (offer.link_type ? ' · ' + esc(offer.link_type) : '');
      return '<li><b>' + esc(offer.platform) + '</b> ' + esc(offer.product_name) + extra + '</li>';
    }).join('');

    var pct = Number(item.savings_pct);

    return '' +
      '<article class="card" data-id="' + esc(item.id) + '">' +
        '<header class="cardHead">' +
          '<span class="idx" aria-hidden="true">' + idx + '</span>' +
          '<div class="cardTitles">' +
            '<h2 class="model">' + esc(item.model) + '</h2>' +
            '<p class="subname">' + esc(subname) + '</p>' +
          '</div>' +
        '</header>' +
        '<p class="verdict">' +
          '<span class="verdictText"><b>' + esc(item.cheaper) + '</b>' + subjectParticle(item.cheaper) + ' <strong>' + esc(won(item.cheaper_amount)) + '</strong> 더 저렴</span>' +
          (isFinite(pct) ? '<span class="verdictPct">' + pct.toFixed(1) + '% 절약</span>' : '') +
        '</p>' +
        '<div class="offers">' + offersHtml + '</div>' +
        (item.note ? '<p class="note">' + esc(item.note) + '</p>' : '') +
        cautionsHtml +
        '<details class="more">' +
          '<summary>비교한 상품 정보</summary>' +
          '<ul>' + detailRows + '</ul>' +
        '</details>' +
      '</article>';
  }

  function render(data) {
    var items = Array.isArray(data.items) ? data.items : [];

    if (!items.length) {
      statusEl.textContent = '아직 비교할 상품이 없어요.';
      return;
    }

    cardsEl.innerHTML = items.map(cardHtml).join('');

    itemCountEl.textContent = String(items.length);
    updatedAtEl.textContent = data.updated_date || stamp(data.generated_at);
    if (footUpdatedEl) footUpdatedEl.textContent = stamp(data.generated_at) + ' (KST)';

    var counts = {};
    items.forEach(function (it) {
      var key = it.cheaper || '기타';
      counts[key] = (counts[key] || 0) + 1;
    });
    winCountsEl.innerHTML = Object.keys(counts).map(function (key) {
      return '<li><span class="winPlat">' + esc(key) + '</span> 최저 <b>' + counts[key] + '</b></li>';
    }).join('');

    summaryEl.hidden = false;
    statusEl.hidden = true;
  }

  function fail() {
    statusEl.textContent = '가격 데이터를 불러오지 못했어요. 잠시 후 다시 열어 주세요.';
    statusEl.classList.add('is-error');
  }

  fetch(DATA_URL, { cache: 'no-cache' })
    .then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    })
    .then(render)
    .catch(fail);
})();
