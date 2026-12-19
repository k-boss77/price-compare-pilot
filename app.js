/* 소소템 가격비교 — data/compare.json(v2)을 읽어 4사 비교 카드·상세/이동 안내 바텀시트·'이 상품 찾아줘요' 접수·관심 상품을 그린다. */
(function () {
  'use strict';

  var DATA_URL = 'data/compare.json';
  var LS_REQ_KEY = 'pcp_my_requests_v1';
  var API_REQUEST = '/api/request';
  var STATUS_LABELS = { received: '접수됨', checking: '확인 중', done: '반영 완료' };
  var LS_WATCH_KEY = 'pcp_watch_v1';
  var PLATFORMS_ORDER = ['coupang', 'gmarket', 'naver', '11st'];
  /* 상품 이미지가 없거나 로드에 실패하면 카테고리별 일러스트로 대체한다. */
  var CATEGORY_ILLUS = {
    humidifier: 'assets/illus/humidifier.svg',
    handwarmer: 'assets/illus/handwarmer.svg',
    vacuum: 'assets/illus/vacuum.svg'
  };
  var FALLBACK_ILLUS = 'assets/illus/etc.svg';

  var state = {
    data: null,
    items: [],
    cat: 'all',
    dropOnly: false,
    watchOnly: false,
    sort: 'low',
    lastFocus: null
  };

  function $(id) { return document.getElementById(id); }

  var cardsEl = $('cards');
  var statusEl = $('status');
  var summaryEl = $('summary');
  var itemCountEl = $('itemCount');
  var updatedAtEl = $('updatedAt');
  var winCountsEl = $('winCounts');
  var footUpdatedEl = $('footUpdated');
  var maxSavingEl = $('maxSaving');
  var dropSummaryEl = $('dropSummary');
  var catChipsEl = $('catChips');
  var dropFilterEl = $('dropFilter');
  var dropCountEl = $('dropCount');
  var watchFilterEl = $('watchFilter');
  var watchCountEl = $('watchCount');
  var emptyFilterEl = $('emptyFilter');
  var emptySubEl = $('emptySub');
  var resetFilterEl = $('resetFilter');
  var brandNameEl = $('brandName');
  var discTopEl = $('discTop');
  var discBottomEl = $('discBottom');
  var requestBannerTitleEl = $('requestBannerTitle');
  var requestBannerTextEl = $('requestBannerText');
  var basisNoteEl = $('basisNote');
  var updatedChipEl = $('updatedChip');
  var heroUpdatedEl = $('heroUpdated');
  var quickReqFormEl = $('quickReqForm');
  var quickReqNameEl = $('quickReqName');

  var detailSheetEl = $('detailSheet');
  var detailBodyEl = $('detailBody');

  var goSheetEl = $('goSheet');
  var goBodyEl = $('goBody');
  var reqModalEl = $('reqModal');
  var reqFormEl = $('reqForm');
  var reqNameEl = $('reqName');
  var reqUrlEl = $('reqUrl');
  var reqErrorEl = $('reqError');
  var reqDoneEl = $('reqDone');
  var reqDoneSubEl = $('reqDoneSub');
  var reqAgainEl = $('reqAgain');
  var reqListWrapEl = $('reqListWrap');
  var reqListEl = $('reqList');
  var reqCountEl = $('reqCount');
  var reqCodeEl = $('reqCode');
  var reqStatusEl = $('reqStatus');
  var reqDoneNoteEl = $('reqDoneNote');
  var reqIntroEl = $('reqIntro');
  var reqSubmitEl = $('reqSubmit');
  var reqDoneTitleEl = $('reqDoneTitle');
  var reqListTitleEl = $('reqListTitle');
  var reqNoteEl = $('reqNote');

  /* ── 공통 유틸 ─────────────────────────────────────── */
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function won(n) {
    var num = Number(n);
    if (!isFinite(num)) return '-';
    return Math.round(num).toLocaleString('ko-KR') + '원';
  }

  function safeUrl(url) {
    return typeof url === 'string' && /^https:\/\//i.test(url) ? url : '';
  }

  function stamp(iso) {
    if (!iso) return '-';
    var s = String(iso);
    var date = s.slice(0, 10);
    var time = s.length >= 16 ? s.slice(11, 16) : '';
    return time ? date + ' ' + time : date;
  }

  function chipStamp(iso) {
    if (!iso) return '';
    var s = String(iso);
    var date = s.slice(5, 10);
    var time = s.length >= 16 ? s.slice(11, 16) : '';
    if (!date) return '';
    return time ? date + ' ' + time + ' 갱신' : date + ' 갱신';
  }

  function hasPrice(offer) {
    return offer && typeof offer.price === 'number' && isFinite(offer.price);
  }

  function itemHasDrop(item) {
    if (item.price_drop === true) return true;
    return (item.offers || []).some(function (o) { return (o.price_change || 0) < 0; });
  }

  /* 배송비 포함 여부를 배송조건 문구에서 해석해 상세시트에 표시 */
  function shippingIncluded(shipping) {
    var s = String(shipping || '');
    if (!s || s.indexOf('확인 필요') >= 0) return '확인 필요';
    if (s.indexOf('배송비 별도') >= 0) return '별도';
    if (s.indexOf('이상') >= 0) return '조건부 무료';
    if (s.indexOf('무료배송') >= 0) return '포함(무료)';
    return s;
  }

  /* ── 관심 상품 찜 (localStorage) ────────────────────── */
  function getWatch() {
    try {
      var raw = window.localStorage.getItem(LS_WATCH_KEY);
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }

  function saveWatch(list) {
    try { window.localStorage.setItem(LS_WATCH_KEY, JSON.stringify(list)); return true; } catch (e) { return false; }
  }

  function isWatched(id) { return getWatch().indexOf(id) >= 0; }

  function toggleWatch(id) {
    var list = getWatch();
    var idx = list.indexOf(id);
    if (idx >= 0) list.splice(idx, 1); else list.push(id);
    saveWatch(list);
    renderFilters();
    renderCards();
  }

  /* ── 링크프라이스 딥링크 자동 생성 ───────────────────────
     newtip.net/click.php?m=<머천트>&a=<제휴코드>&l=9999&l_cd1=3&l_cd2=0&tu=<상품URL>
     11번가 승인 후 data.linkprice.merchants["11st"] 에 code/approved 만 채우면
     같은 함수로 즉시 딥링크가 생성된다. */
  function buildLinkpriceUrl(offer) {
    var lp = state.data && state.data.linkprice;
    if (!lp || !offer || !offer.target_url) return '';
    var merchant = lp.merchants && lp.merchants[offer.merchant];
    if (!merchant || !merchant.approved || !merchant.code) return '';
    var query = [
      'm=' + encodeURIComponent(merchant.code),
      'a=' + encodeURIComponent(lp.affiliate_code),
      'l=' + encodeURIComponent(lp.l),
      'l_cd1=' + encodeURIComponent(lp.l_cd1),
      'l_cd2=' + encodeURIComponent(lp.l_cd2),
      'tu=' + encodeURIComponent(offer.target_url)
    ].join('&');
    return lp.endpoint + '?' + query;
  }

  function resolveGo(offer) {
    if (!offer) return null;
    if (offer.kind === 'coupang') {
      var cUrl = safeUrl(offer.url);
      if (!cUrl) return null;
      return {
        url: cUrl,
        affiliate: true,
        programText: '쿠팡 파트너스 활동의 일환으로 일정액의 수수료를 제공받습니다.'
      };
    }
    if (offer.kind === 'linkprice') {
      var lUrl = buildLinkpriceUrl(offer);
      if (!lUrl) return null;
      return {
        url: lUrl,
        affiliate: true,
        programText: '링크프라이스(' + offer.platform_label + ') 제휴 링크입니다. 일정액의 수수료를 제공받습니다.'
      };
    }
    if (offer.kind === 'direct') {
      var dUrl = safeUrl(offer.url);
      if (!dUrl) return null;
      return { url: dUrl, affiliate: false, programText: '' };
    }
    return null;
  }

  function programLabel(offer) {
    if (offer.kind === 'coupang') return '쿠팡 파트너스 제휴';
    if (offer.kind === 'linkprice') return '링크프라이스 제휴';
    if (offer.kind === 'direct') return '수수료 없음';
    return '';
  }

  /* ── 상품 카드 썸네일 / 카테고리 일러스트 대체 ───── */
  function illusFor(item) {
    return CATEGORY_ILLUS[item && item.category_key] || FALLBACK_ILLUS;
  }

  function thumbHtml(item) {
    var imgUrl = (item && typeof item.image_url === 'string' && item.image_url) ? item.image_url : '';
    var illus = illusFor(item);
    var alt = (item && item.model ? item.model + ' 상품 이미지' : '상품 이미지');
    return '<div class="thumb' + (imgUrl ? '' : ' is-fallback') + '">' +
      (imgUrl ? '<img class="cardThumb" src="' + esc(imgUrl) + '" alt="' + esc(alt) + '" width="600" height="600" loading="lazy" decoding="async">' : '') +
      '<span class="thumbFallback" aria-hidden="true"><img src="' + esc(illus) + '" alt="" width="320" height="200" loading="lazy" decoding="async"></span>' +
    '</div>';
  }

  /* ── 카드 렌더 ─────────────────────────────────────── */
  function badgesHtml(offer, winner) {
    var out = [];
    var isWin = winner && offer.platform === winner.platform;
    if (offer.status === 'recheck' || offer.status === 'expired' || offer.status === 'changed') {
      out.push('<span class="tagWarn">' + esc(offer.status_label || '재확인 필요') + '</span>');
    }
    if (offer.kind === 'direct') out.push('<span class="tagDirect">가격 확인용 · 제휴 아님</span>');
    if (offer.price_change && offer.price_change !== 0) {
      if (offer.price_change < 0) {
        out.push('<span class="chgDown">▼ ' + esc(won(Math.abs(offer.price_change))) +
          (offer.change_pct ? ' (' + Math.abs(offer.change_pct).toFixed(1) + '%)' : '') + '</span>');
      } else {
        out.push('<span class="chgUp">▲ ' + esc(won(offer.price_change)) +
          (offer.change_pct ? ' (' + offer.change_pct.toFixed(1) + '%)' : '') + '</span>');
      }
    }
    if (!isWin && winner && hasPrice(offer)) {
      var gap = offer.price - winner.price;
      if (gap > 0) out.push('<span class="tagMuted">+' + esc(won(gap)) + '</span>');
    }
    return out.length ? '<span class="mBadges offerBadges">' + out.join('') + '</span>' : '';
  }

  function metaHtml(offer) {
    var parts = ['확인 ' + esc(offer.checked_at || '-')];
    if (offer.kind === 'direct') parts.push('수수료 없음');
    else if (programLabel(offer)) parts.push('<span class="prog">' + esc(programLabel(offer)) + '</span>');
    return parts.join(' · ');
  }

  function winnerPrice(item) {
    if (typeof item.cheaper_price === 'number' && isFinite(item.cheaper_price)) return item.cheaper_price;
    var active = (item.offers || []).filter(hasPrice).sort(function (a, b) { return a.price - b.price; });
    return active.length ? active[0].price : Infinity;
  }

  function miniRowActiveHtml(offer, item, winner) {
    var isWin = winner && offer.platform === winner.platform;
    var go = resolveGo(offer);
    var inner = '' +
      '<span class="mTop">' +
        '<span class="plat plat-' + esc(offer.platform) + '">' + esc(offer.platform_label) + '</span>' +
        '<span class="mPrice">' + esc(won(offer.price)) + '</span>' +
        (isWin ? '<span class="lowBadge">최저가</span>' : '') +
        '<span class="mGo" aria-hidden="true">보기 →</span>' +
      '</span>' +
      '<span class="mShip">' + esc(offer.shipping || '배송 조건 확인 중') + '</span>' +
      '<span class="mMetaRow"><span class="mMeta">' + metaHtml(offer) + '</span>' + badgesHtml(offer, winner) + '</span>';

    if (!go) {
      return '<li class="mRow is-off' + (isWin ? ' is-win' : '') + '" data-platform="' + esc(offer.platform) + '">' +
        '<div class="mRowStatic">' + inner +
          '<span class="mOffNote">연결 준비 중</span>' +
        '</div>' +
      '</li>';
    }
    return '<li class="mRow' + (isWin ? ' is-win' : '') + '" data-platform="' + esc(offer.platform) + '">' +
      '<button class="mRowBtn" type="button" data-go="' + esc(item.id + ':' + offer.platform) + '" aria-label="' + esc(offer.platform_label + ' ' + won(offer.price) + ' · 이동 안내 보기') + '">' + inner + '</button>' +
    '</li>';
  }

  function miniRowInactiveHtml(offer) {
    var isPending = offer.status === 'pending';
    var note = isPending ? '승인 대기' : '가격 미등록';
    return '<li class="mRow is-off" data-platform="' + esc(offer.platform) + '">' +
      '<div class="mRowStatic">' +
        '<span class="mTop">' +
          '<span class="plat plat-' + esc(offer.platform) + '">' + esc(offer.platform_label) + '</span>' +
          '<span class="mOffStatus">준비 중</span>' +
          '<span class="mOffNote">' + esc(note) + '</span>' +
        '</span>' +
      '</div>' +
    '</li>';
  }

  function cardHtml(item, index) {
    var offers = (item.offers || []).slice();
    var active = offers.filter(hasPrice).sort(function (a, b) { return a.price - b.price; });
    var inactive = offers.filter(function (o) { return !hasPrice(o); });
    inactive.sort(function (a, b) {
      return PLATFORMS_ORDER.indexOf(a.platform) - PLATFORMS_ORDER.indexOf(b.platform);
    });

    if (!active.length) return '';

    var winner = active[0];
    var idx = index + 1 < 10 ? '0' + (index + 1) : String(index + 1);
    var watched = isWatched(item.id);

    var rowsHtml = active.map(function (o) { return miniRowActiveHtml(o, item, winner); }).join('') +
      inactive.map(miniRowInactiveHtml).join('');

    var cautions = (item.cautions || []).map(function (text) {
      return '<li><span class="cMark" aria-hidden="true">!</span><span>' + esc(text) + '</span></li>';
    }).join('');
    var cautionsHtml = cautions ? '<ul class="cautions" aria-label="확인 필요 사항">' + cautions + '</ul>' : '';

    var detailRows = active.map(function (offer) {
      var extra = '';
      if (offer.kind === 'coupang' && offer.match_label) extra = ' · ' + esc(offer.match_label);
      else if (offer.kind === 'linkprice') extra = ' · 링크프라이스 제휴';
      else if (offer.kind === 'direct') extra = ' · 가격 확인용(제휴 아님)';
      return '<li><b>' + esc(offer.platform_label) + '</b> ' + esc(offer.product_name || '') + extra + '</li>';
    }).join('');

    var amountHtml = item.cheaper_amount > 0
      ? '<b>' + esc(won(item.cheaper_amount)) + '</b> 더 저렴해요' +
        (isFinite(Number(item.savings_pct)) ? ' <span class="savePct">' + Number(item.savings_pct).toFixed(1).replace(/\.0$/, '') + '% 절약</span>' : '')
      : '오늘 확인된 최저가예요';

    var winGo = resolveGo(winner);
    var winBtn = winGo
      ? '<button class="btn btnWinning" type="button" data-go-best="' + esc(item.id + ':' + winner.platform) + '">최저가 보러 가기 <span aria-hidden="true">→</span></button>'
      : '';
    var detailBtn = '<button class="btn btnGhost btnDetail" type="button" data-detail="' + esc(item.id) + '">상세 보기</button>';

    return '' +
      '<article class="card" data-id="' + esc(item.id) + '" data-cat="' + esc(item.category_key || '') + '">' +
        '<div class="cardMedia">' +
          thumbHtml(item) +
          '<div class="cardTags">' +
            '<span class="catTag">' + esc(item.category_label || '상품') + '</span>' +
            '<span class="idx" aria-hidden="true">' + idx + '</span>' +
          '</div>' +
          '<button class="watchBtn' + (watched ? ' is-on' : '') + '" type="button" data-watch="' + esc(item.id) + '" aria-pressed="' + (watched ? 'true' : 'false') + '" aria-label="' + esc(item.model + (watched ? ' 관심 상품 해제' : ' 관심 상품 저장')) + '">' + (watched ? '★ 관심' : '☆ 관심') + '</button>' +
        '</div>' +
        '<div class="cardBody">' +
          '<header class="cardHead">' +
            '<h2 class="model">' + esc(item.model) + '</h2>' +
            (item.subname ? '<p class="subname">' + esc(item.subname) + '</p>' : '') +
          '</header>' +
          '<div class="verdict">' +
            '<div class="verdictMain">' +
              '<span class="lowBadge">최저가</span>' +
              '<span class="verdictPlat plat plat-' + esc(winner.platform) + '">' + esc(item.cheaper || winner.platform_label) + '</span>' +
              '<span class="verdictPrice">' + esc(won(winner.price)) + '</span>' +
            '</div>' +
            '<p class="verdictSub">' + amountHtml + '</p>' +
          '</div>' +
          '<p class="miniTitle"><span class="miniTitleMain">몰별 가격</span><span class="miniTitleSub">' + active.length + '곳 확인' + (inactive.length ? ' · ' + inactive.length + '곳 준비 중' : '') + '</span></p>' +
          '<ul class="miniTable" aria-label="몰별 가격 미니표">' + rowsHtml + '</ul>' +
          '<div class="cardCtas">' + winBtn + detailBtn + '</div>' +
          (item.note ? '<p class="note">' + esc(item.note) + '</p>' : '') +
          cautionsHtml +
          '<details class="more">' +
            '<summary>비교한 상품 정보</summary>' +
            '<ul>' + detailRows + '</ul>' +
          '</details>' +
        '</div>' +
      '</article>';
  }

  function renderSummary() {
    var items = state.items;
    var totalSaving = items.reduce(function (sum, it) { return sum + (Number(it.cheaper_amount) || 0); }, 0);
    var counts = {};
    items.forEach(function (it) {
      var key = it.cheaper || '기타';
      counts[key] = (counts[key] || 0) + 1;
    });

    itemCountEl.textContent = String(items.length);
    maxSavingEl.textContent = won(totalSaving);
    updatedAtEl.textContent = (state.data && state.data.updated_date) || stamp(state.data && state.data.generated_at);
    var genIso = state.data && state.data.generated_at;
    var chipText = chipStamp(genIso) || ((state.data && state.data.updated_date) || '-') + ' 갱신';
    if (updatedChipEl) updatedChipEl.textContent = chipText;
    if (heroUpdatedEl) heroUpdatedEl.textContent = chipText;
    if (footUpdatedEl) footUpdatedEl.textContent = stamp(state.data && state.data.generated_at) + ' (KST)';
    if (basisNoteEl) basisNoteEl.textContent = '쿠팡 하루 3회(08·13·19시) 자동 갱신 · 비로그인 기준가 · 로그인·멤버십·쿠폰 시 실제 할인가 상이할 수 있음';

    winCountsEl.innerHTML = Object.keys(counts).map(function (key) {
      return '<li><span class="winPlat">' + esc(key) + '</span> 최저 <b>' + counts[key] + '</b></li>';
    }).join('');

    var dropItems = items.filter(itemHasDrop).length;
    var changedItems = items.filter(function (it) {
      return it.price_change === true || (it.offers || []).some(function (o) { return (o.price_change || 0) !== 0; });
    }).length;
    if (dropItems > 0) dropSummaryEl.textContent = '▼ 가격 하락 ' + dropItems + '개 상품';
    else if (changedItems > 0) dropSummaryEl.textContent = '직전 확인 대비 가격 변동 ' + changedItems + '개 · 하락 0개';
    else dropSummaryEl.textContent = '직전 확인 대비 가격 변동 없음';
  }

  function renderFilters() {
    var cats = (state.data && state.data.categories) || [{ key: 'all', label: '전체' }];
    catChipsEl.innerHTML = cats.map(function (c) {
      var on = state.cat === c.key;
      return '<button type="button" class="chip' + (on ? ' is-active' : '') + '" role="tab" aria-selected="' + (on ? 'true' : 'false') + '" aria-pressed="' + (on ? 'true' : 'false') + '" data-cat="' + esc(c.key) + '">' + esc(c.label) + '</button>';
    }).join('');
    dropCountEl.textContent = String(state.items.filter(itemHasDrop).length);
    dropFilterEl.setAttribute('aria-pressed', state.dropOnly ? 'true' : 'false');
    dropFilterEl.classList.toggle('is-active', state.dropOnly);
    if (watchFilterEl) {
      watchCountEl.textContent = String(state.items.filter(function (it) { return isWatched(it.id); }).length);
      watchFilterEl.setAttribute('aria-pressed', state.watchOnly ? 'true' : 'false');
      watchFilterEl.classList.toggle('is-active', state.watchOnly);
    }
    Array.prototype.forEach.call(document.querySelectorAll('[data-sort]'), function (btn) {
      var on = (btn.getAttribute('data-sort') || 'low') === state.sort;
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.classList.toggle('is-active', on);
    });
  }

  function renderCards() {
    var list = state.items.filter(function (it) {
      if (state.cat !== 'all' && it.category_key !== state.cat) return false;
      if (state.dropOnly && !itemHasDrop(it)) return false;
      if (state.watchOnly && !isWatched(it.id)) return false;
      return true;
    });

    list = list.slice().sort(function (a, b) {
      if (state.sort === 'save') {
        var diff = (Number(b.cheaper_amount) || 0) - (Number(a.cheaper_amount) || 0);
        if (diff) return diff;
      }
      return winnerPrice(a) - winnerPrice(b);
    });

    if (!list.length) {
      cardsEl.innerHTML = '';
      cardsEl.hidden = true;
      emptyFilterEl.hidden = false;
      if (state.watchOnly) emptySubEl.textContent = '아직 관심 상품이 없어요. 카드의 ☆ 관심 버튼을 눌러 저장해 보세요.';
      else if (state.dropOnly) emptySubEl.textContent = '오늘은 가격이 내린 상품이 없어요. 쿠팡 가격은 하루 3번(08·13·19시) 자동 갱신돼요.';
      else emptySubEl.textContent = '다른 카테고리나 필터를 선택해 보세요.';
      return;
    }

    emptyFilterEl.hidden = true;
    cardsEl.hidden = false;
    cardsEl.innerHTML = list.map(cardHtml).join('');
  }

  function render(data) {
    state.data = data;
    state.items = Array.isArray(data.items) ? data.items : [];

    if (!state.items.length) {
      statusEl.textContent = '아직 비교할 상품이 없어요.';
      return;
    }

    if (data.service && data.service.name) brandNameEl.textContent = data.service.name;
    if (data.service && data.service.request_banner_title) requestBannerTitleEl.textContent = data.service.request_banner_title;
    if (data.service && data.service.request_banner_text) requestBannerTextEl.textContent = data.service.request_banner_text;

    var discBase = data.disclosure || '이 페이지의 링크를 통해 구매하시면 운영자에게 일정액의 수수료가 제공되며, 구매 가격에는 추가 비용이 없습니다.';
    var progText = (data.programs || []).join(' · ');
    var topText = (progText ? progText + ' — ' : '') + discBase + ' 네이버 링크는 수수료가 없는 가격 확인용입니다.';
    discTopEl.textContent = topText;
    discBottomEl.textContent = topText;

    renderSummary();
    renderFilters();
    renderCards();

    summaryEl.hidden = false;
    statusEl.hidden = true;
  }

  function fail() {
    statusEl.textContent = '가격 데이터를 불러오지 못했어요. 잠시 후 다시 열어 주세요.';
    statusEl.classList.add('is-error');
  }

  /* ── 상세·이동 안내 바텀시트 ────────────────────────── */
  function findItem(itemId) {
    return state.items.filter(function (it) { return it.id === itemId; })[0] || null;
  }

  function detailRowHtml(offer, item, winner, selectedPlatform) {
    var active = hasPrice(offer);
    var isWin = winner && active && offer.platform === winner.platform;
    var isSel = offer.platform === selectedPlatform;
    var cls = 'dRow' + (isWin ? ' is-win' : '') + (isSel ? ' is-sel' : '') + (active ? '' : ' is-off');

    var head = '<div class="dRowHead">' +
      '<span class="plat plat-' + esc(offer.platform) + '">' + esc(offer.platform_label) + '</span>' +
      (isWin ? '<span class="lowBadge">최저가</span>' : '') +
      (isSel ? '<span class="dPick">선택</span>' : '') +
    '</div>';

    if (!active) {
      var isPending = offer.status === 'pending';
      var note = isPending ? ('가격 확인 중 · 링크프라이스 제휴 승인 대기') : '가격 미등록';
      return '<li class="' + cls + '" data-platform="' + esc(offer.platform) + '">' +
        head +
        '<p class="dOffText">' + esc(note) + '</p>' +
      '</li>';
    }

    var other = (offer.platform !== selectedPlatform) && resolveGo(offer)
      ? '<button class="dPickBtn" type="button" data-go="' + esc(item.id + ':' + offer.platform) + '">이 몰로 이동</button>'
      : '';

    return '<li class="' + cls + '" data-platform="' + esc(offer.platform) + '">' +
      '<div class="dRowTop">' + head + other + '</div>' +
      '<div class="dRowMain">' +
        '<span class="dPrice">' + esc(won(offer.price)) + '</span>' +
      '</div>' +
      '<p class="dShip">' + esc(offer.shipping || '배송 조건 확인 중') + ' <span class="dShipIncl">배송비 포함: ' + esc(shippingIncluded(offer.shipping)) + '</span></p>' +
      '<p class="dMeta">확인 ' + esc(offer.checked_at || '-') + ' · ' + esc(programLabel(offer)) + '</p>' +
      badgesHtml(offer, winner) +
    '</li>';
  }

  function openDetailSheet(itemId) {
    var item = findItem(itemId);
    if (!item) return;
    var offers = item.offers || [];
    var active = offers.filter(hasPrice).sort(function (a, b) { return a.price - b.price; });
    if (!active.length) return;
    var winner = active[0];

    var ordered = offers.slice().sort(function (a, b) {
      if (hasPrice(a) && hasPrice(b)) return a.price - b.price;
      if (hasPrice(a)) return -1;
      if (hasPrice(b)) return 1;
      return PLATFORMS_ORDER.indexOf(a.platform) - PLATFORMS_ORDER.indexOf(b.platform);
    });
    var rowsHtml = ordered.map(function (o) { return detailRowHtml(o, item, winner, null); }).join('');

    var saveText = item.cheaper_amount > 0
      ? '<b>' + esc(won(item.cheaper_amount)) + '</b> 절약 (' + Number(item.savings_pct).toFixed(1).replace(/\.0$/, '') + '%)'
      : '단일 최저가';
    var verdictLine = '<p class="dSummary">최저가 <b>' + esc(item.cheaper) + ' ' + esc(won(winner.price)) + '</b>' +
      (item.cheaper_amount > 0 ? ' · ' + saveText : '') + '</p>';

    detailBodyEl.innerHTML =
      '<div class="detailTop">' +
        '<p class="detailCat">' + esc(item.category_label || '상품') + '</p>' +
        '<h2 class="detailModel" id="detailSheetTitle">' + esc(item.model) + '</h2>' +
        (item.subname ? '<p class="detailSub">' + esc(item.subname) + '</p>' : '') +
        verdictLine +
        '<p class="detailBasis">쿠팡 하루 3회(08·13·19시) 자동 갱신 · 가격 확인일과 배송비 포함 여부를 몰별로 표시해요</p>' +
      '</div>' +
      '<div class="dSec">' +
        '<h3 class="dSecTitle">몰별 가격 비교 <span class="dSecHint">' + active.length + '개 몰 확인됨</span></h3>' +
        '<ul class="dRows">' + rowsHtml + '</ul>' +
      '</div>' +
      '<p class="detailBasis detailBasisDiscount">표시 가격은 비로그인 기준가이며, 로그인·멤버십·쿠폰 적용 여부에 따라 실제 할인가가 달라질 수 있어요.</p>' +
      '<p class="goHint">몰을 고르면 외부 이동 안내가 열려요 · 가격은 이동한 페이지에서 최종 확인하세요</p>';

    openLayer(detailSheetEl);
    var detailSheetInner = detailSheetEl.querySelector('.sheet');
    if (detailSheetInner) detailSheetInner.scrollTop = 0;
  }

  function openGoSheet(itemId, platform) {
    var item = findItem(itemId);
    if (!item) return;
    var wasOpen = !goSheetEl.hidden;
    var offers = item.offers || [];
    var selected = offers.filter(function (o) { return o.platform === platform; })[0];
    if (!selected) return;
    var go = resolveGo(selected);
    if (!go) return;

    var active = offers.filter(hasPrice).sort(function (a, b) { return a.price - b.price; });
    if (!active.length) return;
    var winner = active[0];
    var label = selected.platform_label;
    var isDirect = selected.kind === 'direct';

    var ordered = offers.slice().sort(function (a, b) {
      if (hasPrice(a) && hasPrice(b)) return a.price - b.price;
      if (hasPrice(a)) return -1;
      if (hasPrice(b)) return 1;
      return PLATFORMS_ORDER.indexOf(a.platform) - PLATFORMS_ORDER.indexOf(b.platform);
    });

    var rowsHtml = ordered.map(function (o) { return detailRowHtml(o, item, winner, platform); }).join('');

    var saveText = item.cheaper_amount > 0
      ? '<b>' + esc(won(item.cheaper_amount)) + '</b> 절약 (' + Number(item.savings_pct).toFixed(1).replace(/\.0$/, '') + '%)'
      : '단일 최저가';

    var verdictLine = '<p class="dSummary">최저가 <b>' + esc(item.cheaper) + ' ' + esc(won(winner.price)) + '</b>' +
      (item.cheaper_amount > 0 ? ' · ' + saveText : '') + '</p>';

    var title = isDirect ? (label + '에서 가격을 확인합니다') : (label + '으로 이동합니다');

    var noticeBox = '<div class="goBox"><b>외부 웹페이지 이동 안내</b>' +
      '지금 보고 있는 페이지를 떠나 ' + esc(label) + '(외부 웹페이지)로 이동합니다.' +
      '<p class="goNoticeNote">표시 가격은 비로그인 기준가예요. 로그인·멤버십(와우·유니버스클럽·네이버플러스·우주패스)·쿠폰 적용 여부에 따라 실제 결제가가 달라질 수 있어요.</p></div>';

    var feeBox;
    if (isDirect) {
      feeBox = '<div class="goBox direct"><b>제휴 링크 아님 (가격 확인용)</b>' +
        '이 링크는 수수료가 발생하지 않는 가격 확인용 링크입니다. ' + esc(label) + '에서 실제 판매가와 배송 조건을 꼭 확인해 주세요.</div>';
    } else {
      feeBox = '<div class="goBox fee"><b>제휴 수수료 고지</b>' +
        '이 링크를 통해 구매하시면 운영자에게 일정액의 수수료가 제공되며, 구매 가격에는 추가 비용이 없습니다. ' +
        esc(go.programText) + '</div>';
    }

    var rel = go.affiliate ? 'noopener noreferrer sponsored' : 'noopener noreferrer';
    var linkText = isDirect ? (label + '에서 확인하기 →') : (label + '에서 보기 →');

    goBodyEl.innerHTML =
      '<div class="detailTop">' +
        '<p class="detailCat">' + esc(item.category_label || '상품') + '</p>' +
        '<h2 class="detailModel" id="detailTitle">' + esc(item.model) + '</h2>' +
        (item.subname ? '<p class="detailSub">' + esc(item.subname) + '</p>' : '') +
        verdictLine +
        '<p class="detailBasis">쿠팡 하루 3회(08·13·19시) 자동 갱신 · 가격 확인일과 배송비 포함 여부를 몰별로 표시해요</p>' +
      '</div>' +
      '<div class="dSec">' +
        '<h3 class="dSecTitle">몰별 가격 비교 <span class="dSecHint">' + ordered.filter(hasPrice).length + '개 몰 확인됨</span></h3>' +
        '<ul class="dRows">' + rowsHtml + '</ul>' +
      '</div>' +
      '<div class="goSection">' +
        '<div class="goHead">' +
          '<span class="goIcon" aria-hidden="true">' + esc(label.slice(0, 1)) + '</span>' +
          '<div>' +
            '<h2 class="goTitle" id="goTitle">' + esc(title) + '</h2>' +
            '<p class="goSub">외부 웹페이지로 이동해요 · ' + esc(label) + '</p>' +
          '</div>' +
        '</div>' +
        noticeBox + feeBox +
        '<div class="goActions">' +
          '<button class="btn btnGhost" type="button" data-close-sheet>이동 취소</button>' +
          '<a class="btn btnPrimary" id="goLink" href="' + esc(go.url) + '" target="_blank" rel="' + rel + '" data-affiliate="' + (go.affiliate ? 'true' : 'false') + '">' + esc(linkText) + '</a>' +
        '</div>' +
        '<p class="goHint">버튼을 누르면 새 창에서 열려요 · 가격은 이동한 페이지에서 최종 확인하세요</p>' +
      '</div>';

    openLayer(goSheetEl);
    var sheetEl = goSheetEl.querySelector('.sheet');
    if (sheetEl) {
      if (wasOpen) {
        var sec = goBodyEl.querySelector('.goSection');
        sheetEl.scrollTop = sec ? Math.max(0, sec.offsetTop - 12) : 0;
      } else {
        sheetEl.scrollTop = 0;
      }
    }
  }

  function openLayer(layerEl) {
    state.lastFocus = document.activeElement;
    layerEl.hidden = false;
    document.body.classList.add('no-scroll');
    var sheet = layerEl.querySelector('.sheet');
    if (sheet) sheet.focus();
  }

  function closeLayer(layerEl) {
    if (layerEl.hidden) return;
    layerEl.hidden = true;
    if (goSheetEl.hidden && reqModalEl.hidden && detailSheetEl.hidden) {
      document.body.classList.remove('no-scroll');
      if (state.lastFocus && typeof state.lastFocus.focus === 'function') {
        try { state.lastFocus.focus(); } catch (e) { /* ignore */ }
      }
      state.lastFocus = null;
    }
  }

  /* ── 이 상품 찾아줘요 (접수 API → Neon 저장) ─────────── */
  function getRequests() {
    try {
      var raw = window.localStorage.getItem(LS_REQ_KEY);
      var arr = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(arr)) return [];
      /* 이 브라우저에 저장된 내 접수번호만 보관한다. */
      return arr.filter(function (r) {
        return r && typeof r.code === 'string' && /^PCP-[A-Z0-9]{8}$/.test(r.code);
      });
    } catch (e) { return []; }
  }

  function saveRequests(list) {
    try { window.localStorage.setItem(LS_REQ_KEY, JSON.stringify(list)); return true; } catch (e) { return false; }
  }

  function statusLabel(status) {
    return STATUS_LABELS[status] || '접수됨';
  }

  function kstStamp(iso) {
    if (!iso) return '-';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '-';
    var k = new Date(d.getTime() + 9 * 3600 * 1000);
    return k.toISOString().slice(0, 16).replace('T', ' ');
  }

  function reqItemHtml(r) {
    var status = STATUS_LABELS[r.status] ? r.status : 'received';
    var link = r.url
      ? '<a class="reqItemLink" href="' + esc(safeUrl(r.url) || '#') + '" target="_blank" rel="noopener noreferrer">' + esc(r.url) + '</a>'
      : '';
    return '<li class="reqItem" data-code="' + esc(r.code) + '">' +
      '<div class="reqItemMain">' +
        '<span class="reqItemName">' + esc(r.name || '요청한 상품') + '</span>' +
        link +
        '<span class="reqItemMeta">' +
          '<span class="reqCodeSmall">' + esc(r.code) + '</span>' +
          '<span class="reqStatus is-' + status + '">' + esc(statusLabel(status)) + '</span>' +
          (Number(r.duplicate_count) > 1 ? '<span class="reqDup">같은 요청 ' + esc(Number(r.duplicate_count)) + '건</span>' : '') +
        '</span>' +
        '<span class="reqItemDate">' + esc(kstStamp(r.at)) + ' 접수</span>' +
      '</div>' +
      '<button class="reqDel" type="button" data-del-req="' + esc(r.code) + '" aria-label="' + esc(r.code) + ' 접수번호를 목록에서 지우기">지우기</button>' +
    '</li>';
  }

  function renderRequests() {
    var list = getRequests();
    reqCountEl.textContent = String(list.length);
    if (!list.length) {
      reqListWrapEl.hidden = true;
      reqListEl.innerHTML = '';
      return;
    }
    reqListWrapEl.hidden = false;
    reqListEl.innerHTML = list.slice().reverse().map(reqItemHtml).join('');
  }

  /* 내 접수번호 1건씩만 상태를 다시 조회한다 (?code=PCP-...). 목록 조회 API는 쓰지 않는다. */
  function refreshRequestStatuses() {
    var list = getRequests();
    if (!list.length) return;
    list.forEach(function (r) {
      fetch(API_REQUEST + '?code=' + encodeURIComponent(r.code), { cache: 'no-store' })
        .then(function (res) { return res.ok ? res.json() : null; })
        .then(function (data) {
          if (!data || !data.ok || !data.status) return;
          var cur = getRequests();
          var changed = false;
          cur.forEach(function (x) {
            if (x.code === r.code) {
              if (x.status !== data.status) { x.status = data.status; changed = true; }
              var dup = Number(data.duplicate_count) || 1;
              if (Number(x.duplicate_count) !== dup) { x.duplicate_count = dup; changed = true; }
            }
          });
          if (changed) { saveRequests(cur); renderRequests(); }
        })
        .catch(function () { /* 상태 조회 실패는 조용히 무시하고 저장된 목록을 그대로 보여 준다 */ });
    });
  }

  function openRequestModal(prefill) {
    reqFormEl.hidden = false;
    reqDoneEl.hidden = true;
    reqErrorEl.hidden = true;
    reqErrorEl.textContent = '';
    setSubmitting(false);
    if (typeof prefill === 'string' && prefill) reqNameEl.value = prefill.slice(0, 80);
    renderRequests();
    refreshRequestStatuses();
    openLayer(reqModalEl);
    window.setTimeout(function () { try { reqNameEl.focus(); } catch (e) {} }, 60);
  }

  function showReqError(msg) {
    reqErrorEl.textContent = msg;
    reqErrorEl.hidden = false;
  }

  var reqSubmitting = false;
  function setSubmitting(on) {
    reqSubmitting = on;
    if (!reqSubmitEl) return;
    reqSubmitEl.disabled = on;
    reqSubmitEl.textContent = on ? '남기는 중…' : '요청 남기기';
  }

  function handleReqSubmit(ev) {
    ev.preventDefault();
    if (reqSubmitting) return;
    var name = reqNameEl.value.replace(/\s+/g, ' ').trim();
    var url = reqUrlEl.value.trim();
    if (!name) {
      showReqError('상품명 또는 모델명을 입력해 주세요.');
      reqNameEl.focus();
      return;
    }
    if (name.length < 2) {
      showReqError('상품명 또는 모델명을 조금 더 자세히 적어 주세요.');
      reqNameEl.focus();
      return;
    }
    if (url && !/^https?:\/\/\S+$/i.test(url)) {
      showReqError('참고 링크는 http:// 또는 https://로 시작하는 주소를 넣어 주세요.');
      reqUrlEl.focus();
      return;
    }
    reqErrorEl.hidden = true;
    setSubmitting(true);

    fetch(API_REQUEST, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify({ name: name.slice(0, 80), url: url.slice(0, 500) })
    })
      .then(function (res) {
        return res.json().catch(function () { return null; }).then(function (data) {
          return { status: res.status, data: data || {} };
        });
      })
      .then(function (r) {
        setSubmitting(false);
        var data = r.data || {};
        if (data.ok && data.code) {
          var entry = {
            code: String(data.code),
            name: name.slice(0, 80),
            url: url.slice(0, 500),
            at: data.received_at || new Date().toISOString(),
            status: data.status || 'received',
            duplicate_count: Number(data.duplicate_count) || 1
          };
          var list = getRequests().filter(function (x) { return x.code !== entry.code; });
          list.push(entry);
          saveRequests(list);
          showReqDone(entry, !!data.duplicate);
          renderRequests();
          return;
        }
        var msg = (data && data.message)
          ? data.message
          : (r.status === 429
            ? '요청이 잠깐 사이에 많이 들어왔어요. 1분 뒤에 다시 시도해 주세요.'
            : '요청을 보내지 못했어요. 잠시 후 다시 시도해 주세요.');
        showReqError(msg);
      })
      .catch(function () {
        setSubmitting(false);
        showReqError('요청을 보내지 못했어요. 연결을 확인하고 잠시 후 다시 시도해 주세요.');
      });
  }

  function showReqDone(entry, duplicate) {
    if (reqCodeEl) reqCodeEl.textContent = entry.code;
    if (reqStatusEl) {
      var st = STATUS_LABELS[entry.status] ? entry.status : 'received';
      reqStatusEl.textContent = statusLabel(entry.status);
      reqStatusEl.className = 'reqStatus is-' + st;
    }
    if (reqDoneTitleEl) reqDoneTitleEl.textContent = '요청을 받았어요.';
    if (reqDoneSubEl) reqDoneSubEl.textContent = '확인 후 이 페이지에 비교 결과를 올려둘게요.';
    if (reqDoneNoteEl) {
      if (duplicate) {
        reqDoneNoteEl.textContent = '같은 상품 요청이 이미 접수돼 있어요. 기존 접수번호로 안내할게요(같은 요청 ' + (Number(entry.duplicate_count) || 2) + '건).';
        reqDoneNoteEl.hidden = false;
      } else {
        reqDoneNoteEl.textContent = '';
        reqDoneNoteEl.hidden = true;
      }
    }
    reqFormEl.hidden = true;
    reqFormEl.reset();
    reqDoneEl.hidden = false;
    renderRequests();
    var closeBtn = reqDoneEl.querySelector('button[data-close-request]');
    if (closeBtn) closeBtn.focus();
  }

  function handleReqAgain() {
    reqDoneEl.hidden = true;
    reqFormEl.hidden = false;
    reqErrorEl.hidden = true;
    reqNameEl.value = '';
    reqUrlEl.value = '';
    reqNameEl.focus();
  }

  /* ── 이벤트 연결 ───────────────────────────────────── */
  function handleGoClick(ev) {
    var btn = ev.target.closest ? ev.target.closest('[data-go],[data-go-best]') : null;
    if (!btn) return;
    var val = btn.getAttribute('data-go') || btn.getAttribute('data-go-best') || '';
    var parts = String(val).split(':');
    if (parts.length !== 2) return;
    openGoSheet(parts[0], parts[1]);
  }

  /* 썸네일 이미지 로드 실패 시 카테고리 일러스트로 자동 대체 (error는 버블링되지 않아 캡처 단계에서 받는다) */
  cardsEl.addEventListener('error', function (ev) {
    var t = ev.target;
    if (!t || !t.classList || !t.classList.contains('cardThumb')) return;
    var box = t.closest ? t.closest('.thumb') : null;
    if (box) box.classList.add('is-fallback');
  }, true);

  cardsEl.addEventListener('click', handleGoClick);
  goBodyEl.addEventListener('click', handleGoClick);
  detailBodyEl.addEventListener('click', function (ev) {
    var btn = ev.target.closest ? ev.target.closest('[data-go]') : null;
    if (!btn) return;
    closeLayer(detailSheetEl);
    handleGoClick(ev);
  });

  cardsEl.addEventListener('click', function (ev) {
    var w = ev.target.closest ? ev.target.closest('[data-watch]') : null;
    if (!w) return;
    toggleWatch(w.getAttribute('data-watch'));
  });

  catChipsEl.addEventListener('click', function (ev) {
    var chip = ev.target.closest ? ev.target.closest('[data-cat]') : null;
    if (!chip) return;
    state.cat = chip.getAttribute('data-cat') || 'all';
    renderFilters();
    renderCards();
  });

  dropFilterEl.addEventListener('click', function () {
    state.dropOnly = !state.dropOnly;
    renderFilters();
    renderCards();
  });

  if (watchFilterEl) {
    watchFilterEl.addEventListener('click', function () {
      state.watchOnly = !state.watchOnly;
      renderFilters();
      renderCards();
    });
  }

  Array.prototype.forEach.call(document.querySelectorAll('[data-sort]'), function (btn) {
    btn.addEventListener('click', function () {
      state.sort = btn.getAttribute('data-sort') || 'low';
      renderFilters();
      renderCards();
    });
  });

  if (quickReqFormEl) {
    quickReqFormEl.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var prefill = quickReqNameEl ? quickReqNameEl.value.trim() : '';
      if (quickReqNameEl) quickReqNameEl.value = '';
      openRequestModal(prefill);
    });
  }

  resetFilterEl.addEventListener('click', function () {
    state.cat = 'all';
    state.dropOnly = false;
    state.watchOnly = false;
    renderFilters();
    renderCards();
  });

  document.addEventListener('click', function (ev) {
    var t = ev.target;
    if (!t || !t.closest) return;
    if (t.closest('[data-close-sheet]')) { closeLayer(goSheetEl); return; }
    if (t.closest('[data-close-detail]')) { closeLayer(detailSheetEl); return; }
    if (t.closest('[data-close-request]')) { closeLayer(reqModalEl); return; }
    if (t.closest('[data-open-request]')) { openRequestModal(); return; }
    var detailBtn = t.closest('[data-detail]');
    if (detailBtn) { openDetailSheet(detailBtn.getAttribute('data-detail')); return; }
    var del = t.closest('[data-del-req]');
    if (del) {
      var code = del.getAttribute('data-del-req');
      var list = getRequests().filter(function (r) { return r.code !== code; });
      saveRequests(list);
      renderRequests();
    }
  });

  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') {
      if (!goSheetEl.hidden) closeLayer(goSheetEl);
      if (!detailSheetEl.hidden) closeLayer(detailSheetEl);
      if (!reqModalEl.hidden) closeLayer(reqModalEl);
    }
  });

  reqFormEl.addEventListener('submit', handleReqSubmit);
  reqAgainEl.addEventListener('click', handleReqAgain);

  fetch(DATA_URL, { cache: 'no-cache' })
    .then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    })
    .then(render)
    .catch(fail);
})();
