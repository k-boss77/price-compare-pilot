/* 소소햄이 추천하는 가격비교 — data/compare.json(v3 · 6개 카테고리)을 읽어 상단 TOP 3 캐러셀·4사 비교 카드(왼쪽 큰 사진 + 몰별 가로 비교 바)·상세/이동 안내 바텀시트·'이 상품 찾아줘요' 접수·관심 상품을 그린다. */
(function () {
  'use strict';

  var DATA_URL = 'data/compare.json';
  var LS_REQ_KEY = 'pcp_my_requests_v1';
  var API_REQUEST = '/api/request';
  var STATUS_LABELS = { received: '접수됨', checking: '확인 중', done: '반영 완료' };
  var LS_WATCH_KEY = 'pcp_watch_v1';
  var PLATFORMS_ORDER = ['coupang', 'gmarket', 'naver', '11st'];
  var PAGE_SIZE = 24; /* '전체' 목록은 24개씩 '더 보기' */
  var MALL = {
    coupang: { label: '쿠팡', mark: '쿠' },
    gmarket: { label: 'G마켓', mark: 'G' },
    naver: { label: '네이버', mark: 'N' },
    '11st': { label: '11번가', mark: '11' }
  };
  /* 카테고리 컬러 아이콘 칩 — 시안 3 요소 */
  var CAT_ICON = {
    all: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="2"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2"/></svg>',
    living: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" aria-hidden="true"><path d="M12 3s6 6.2 6 10.3a6 6 0 0 1-12 0C6 9.2 12 3 12 3z"/><path d="M9.5 14.5a2.5 2.5 0 0 0 2.5 2.5"/></svg>',
    kitchen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10h16v4.5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V10z"/><path d="M2.5 10h19"/><path d="M9 6.5c0-1.4 1-1.8 1.3-3M14 6.5c0-1.4 1-1.8 1.3-3"/></svg>',
    appliance: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 3v5M15 3v5"/><path d="M6 8h12v3a6 6 0 0 1-12 0V8z"/><path d="M12 17v4"/></svg>',
    digital: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="2.5" width="10" height="19" rx="2.6"/><path d="M11 18.5h2"/></svg>',
    beauty: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" aria-hidden="true"><path d="M12 20s-7-4.4-7-9.4A4.1 4.1 0 0 1 12 7.7 4.1 4.1 0 0 1 19 10.6c0 5-7 9.4-7 9.4z"/></svg>',
    food: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8h12l1 12H5L6 8z"/><path d="M9 8a3 3 0 0 1 6 0"/></svg>'
  };
  /* 상품 이미지가 없거나 로드에 실패하면 카테고리별 일러스트로 대체한다. */
  var CATEGORY_ILLUS = {
    living: 'assets/illus/etc.svg',
    kitchen: 'assets/illus/etc.svg',
    appliance: 'assets/illus/etc.svg',
    digital: 'assets/illus/etc.svg',
    beauty: 'assets/illus/etc.svg',
    food: 'assets/illus/etc.svg',
    humidifier: 'assets/illus/humidifier.svg',
    handwarmer: 'assets/illus/handwarmer.svg',
    vacuum: 'assets/illus/vacuum.svg'
  };
  var FALLBACK_ILLUS = 'assets/illus/etc.svg';

  var state = {
    data: null,
    items: [],
    top3: [],
    cat: 'all',
    query: '',
    dropOnly: false,
    watchOnly: false,
    sort: 'rank',
    limit: PAGE_SIZE,
    lastFocus: null
  };

  function $(id) { return document.getElementById(id); }

  var cardsEl = $('cards');
  var statusEl = $('status');
  var footUpdatedEl = $('footUpdated');
  var dropSummaryEl = $('dropSummary');
  var winCountsEl = $('winCounts');
  var basisNoteEl = $('basisNote');
  var catChipsEl = $('catChips');
  var dropFilterEl = $('dropFilter');
  var dropCountEl = $('dropCount');
  var watchFilterEl = $('watchFilter');
  var watchCountEl = $('watchCount');
  var emptyFilterEl = $('emptyFilter');
  var emptyTitleEl = $('emptyTitle');
  var emptySubEl = $('emptySub');
  var moreBtnEl = $('moreBtn');
  var resetFilterEl = $('resetFilter');
  var brandNameEl = $('brandName');
  var discTopEl = $('discTop');
  var discBottomEl = $('discBottom');
  var requestBannerTitleEl = $('requestBannerTitle');
  var requestBannerTextEl = $('requestBannerText');
  var heroUpdatedEl = $('heroUpdated');
  var heroFactEl = $('heroFact');
  var heroStatItemsEl = $('heroStatItems');
  var heroStatMallsEl = $('heroStatMalls');
  var quickReqFormEl = $('quickReqForm');
  var quickReqNameEl = $('quickReqName');
  var searchInputEl = $('searchInput');
  var top3El = $('top3');
  var topTrackEl = $('topTrack');
  var topDotsEl = $('topDots');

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

  function wonNum(n) {
    var num = Number(n);
    if (!isFinite(num)) return '-';
    return Math.round(num).toLocaleString('ko-KR');
  }

  function pctText(p) {
    return String(p).replace(/(\.\d)\d+$/, '$1').replace(/\.0$/, '');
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

  /* 검색어 정규화 — 공백·대소문자 무시(예: "매직캔 리필" → "매직캔리필") */
  function norm(value) {
    return String(value == null ? '' : value).toLowerCase().replace(/\s+/g, '');
  }

  function itemMatchesQuery(item, q) {
    if (!q) return true;
    var m = item.match || {};
    var parts = [
      item.model, item.subname, item.category_label, item.subcategory,
      m.brand, m.model_code, (m.spec || []).join(' ')
    ];
    (item.offers || []).forEach(function (o) {
      parts.push(o.platform_label, o.product_name, o.seller);
    });
    return norm(parts.join(' ')).indexOf(q) >= 0;
  }

  function itemHasDrop(item) {
    if (item.price_drop === true) return true;
    return (item.offers || []).some(function (o) { return (o.price_change || 0) < 0; });
  }

  /* ── 확인일 기준 상태(3일 초과 재확인 필요 · 7일 초과 가격 미확인) ─────────
     기준일 = data.updated_date(스냅샷 날짜). 쿠팡은 하루 3회 배치가 checked_at 을 갱신하고,
     G마켓·네이버는 확인일이 오래되면 자동으로 배지가 강등된다. */
  function snapshotDate() {
    var d = state.data && (state.data.updated_date || String(state.data.generated_at || '').slice(0, 10));
    return /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) ? String(d) : '';
  }
  function parseDay(str) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(str || ''));
    return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
  }
  function ageDays(offer) {
    if (!offer || !offer.checked_at) return null;
    var base = parseDay(snapshotDate());
    var day = parseDay(offer.checked_at);
    if (base == null || day == null) return null;
    return Math.max(0, Math.round((base - day) / 86400000));
  }
  function effStatus(offer) {
    if (!hasPrice(offer)) return offer && offer.status === 'pending' ? 'pending' : 'untracked';
    var age = ageDays(offer);
    if (age != null) {
      if (age > 7) return 'expired';
      if (age > 3) return 'recheck';
    }
    return offer.status || 'ok';
  }
  function effStatusLabel(offer) {
    var s = effStatus(offer);
    if (s === 'ok') return '정상';
    if (s === 'recheck') return '재확인 필요';
    if (s === 'expired') return '가격 미확인';
    return offer.status_label || '준비 중';
  }

  /* 활성(가격 있음 · 만료 제외) 몰 정렬 + 최저가·절약액·준비 중 계산 */
  function offerState(item) {
    var offers = (item && item.offers) || [];
    var priced = offers.filter(hasPrice);
    var fresh = priced.filter(function (o) { return effStatus(o) !== 'expired'; });
    var pool = fresh.length ? fresh : priced;
    var sorted = pool.slice().sort(function (a, b) {
      if (a.price !== b.price) return a.price - b.price;
      return PLATFORMS_ORDER.indexOf(a.platform) - PLATFORMS_ORDER.indexOf(b.platform);
    });
    var winner = sorted.length ? sorted[0] : null;
    var runner = sorted.length > 1 ? sorted[1] : null;
    var amount = winner && runner ? Math.max(0, runner.price - winner.price) : 0;
    var pct = runner && runner.price ? Math.round(amount / runner.price * 1000) / 10 : 0;
    /* 동일가(최저가 타이) — 최저가와 같은 가격인 몰을 모두 최저가로 본다 */
    var tied = winner ? sorted.filter(function (o) { return o.price === winner.price; }) : [];
    var pending = offers.filter(function (o) { return !hasPrice(o); }).slice().sort(function (a, b) {
      return PLATFORMS_ORDER.indexOf(a.platform) - PLATFORMS_ORDER.indexOf(b.platform);
    });
    return { all: offers, priced: priced, sorted: sorted, winner: winner, runner: runner, amount: amount, pct: pct, tied: tied, isTie: tied.length > 1, pending: pending };
  }

  /* 최저가 몰(동일가면 여러 곳) 판별 도우미 */
  function winPlats(os) {
    var list = (os && os.tied && os.tied.length) ? os.tied : ((os && os.winner) ? [os.winner] : []);
    return list.map(function (o) { return o.platform; });
  }
  function isWinPlat(platform, os) { return winPlats(os).indexOf(platform) >= 0; }
  function tiedLabels(os) {
    var list = (os && os.tied && os.tied.length) ? os.tied : [];
    return list.map(function (o) { return o.platform_label || o.platform; }).join(' · ');
  }
  function mallLabel(offer) {
    return offer.platform_label || (MALL[offer.platform] && MALL[offer.platform].label) || offer.platform;
  }
  function dotHtml(platform) {
    var m = MALL[platform] || { mark: '?' };
    return '<i class="dot m-' + esc(platform) + '" aria-hidden="true">' + esc(m.mark) + '</i>';
  }
  function dropPctOf(item) {
    var min = 0;
    (item.offers || []).forEach(function (o) {
      var pct = Number(o.change_pct) || 0;
      if (pct < min) min = pct;
    });
    return min;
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

  /* 준비 중 몰 사유 — data의 pending_note(상품별 구체 사유)를 그대로 보여 준다. */
  function pendingReason(offer) {
    if (offer && offer.pending_note) return String(offer.pending_note);
    if (offer && offer.status === 'pending') {
      return String((offer.platform_label || offer.platform || '') + '에서는 같은 옵션·구성의 상품을 아직 확인하지 못했어요.');
    }
    return '아직 가격이 등록되지 않았어요.';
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
    /* direct(가격 확인용 링크)는 제휴 프로그램이 없으므로 카드·상세 문구를 비운다. */
    return '';
  }

  /* ── 상품 사진 (실제 썸네일 · 실패 시 카테고리 일러스트 대체) ───── */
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

  /* ── 배지·바 (시트 공용) ───────────────────────────── */
  function badgesHtml(offer, os) {
    var out = [];
    var winner = os && os.winner;
    var isWin = isWinPlat(offer.platform, os);
    var st = effStatus(offer);
    if (st === 'recheck' || st === 'expired' || st === 'changed') {
      out.push('<span class="tagWarn">' + esc(effStatusLabel(offer)) + '</span>');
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
    if (isWin && os && os.isTie) out.push('<span class="tagFresh">상품가 동일</span>');
    return out.length ? '<span class="mBadges offerBadges">' + out.join('') + '</span>' : '';
  }

  /* 기준 옵션 한 줄 — match.spec 이 실제로 있는 상품만 표시한다(없는 상품은 문구를 지어내지 않음). */
  function optionLineHtml(item) {
    var m = (item && item.match) || {};
    var spec = m.spec || [];
    var code = m.model_code || '';
    if (!spec.length && !code) return '';
    var parts = [];
    if (code) parts.push('모델 ' + code);
    if (spec.length) parts.push(spec.join(' · '));
    return '<p class="detailOption"><span class="detailOptionLabel">동일 옵션 기준</span>' + esc(parts.join(' · ')) + '</p>';
  }

  /* 이동 전 확인 목록 — 옵션·가격 기준·도착일·취소 가능. 도착일 데이터가 없으므로 주문 화면 확인 안내만 표시한다. */
  function goChecklistHtml(item) {
    var spec = ((item && item.match && item.match.spec) || []);
    var optText = spec.length
      ? '이번 상품은 ' + spec.join(' · ') + ' 기준으로 비교했어요. 용량·개수·색상이 같은 상품인지 확인하세요.'
      : '용량·개수·색상이 같은 상품인지 확인하세요.';
    return '<div class="goCheck">' +
      '<h3 class="dSecTitle">이동 전에 한 번만 확인할게요</h3>' +
      '<ul class="checkList" aria-label="이동 전 확인 사항">' +
        '<li><b>옵션</b> ' + esc(optText) + '</li>' +
        '<li><b>가격 기준</b> 쿠폰·회원가·배송비가 포함됐는지 확인하세요.</li>' +
        '<li><b>도착일</b> 도착일은 주문 화면에서 확인하세요.</li>' +
        '<li><b>취소 가능</b> 이동 전에는 언제든 닫고 다른 몰을 비교할 수 있어요.</li>' +
      '</ul>' +
    '</div>';
  }

  /* 상세 시트 배지 — 확인일/재확인 배지(3일 초과 재확인 필요 · 7일 초과 가격 미확인) + 동일 옵션 + 동일 상품 주의 배지 */
  function freshBadgesHtml(item, os, includeOption) {
    var out = [];
    var spec = (item && item.match && item.match.spec) || [];
    if (includeOption !== false) {
      out.push('<span class="tagOption">동일 옵션' + (spec.length ? ' · ' + esc(spec.join(' · ')) : '') + '</span>');
    }
    os.priced.forEach(function (o) {
      var st = effStatus(o);
      if (st === 'recheck' || st === 'expired') {
        out.push('<span class="tagWarn">' + esc(o.platform_label + ' ' + effStatusLabel(o)) + '</span>');
      }
    });
    if (os.winner && os.winner.checked_at && !out.some(function (s) { return s.indexOf('tagWarn') >= 0; })) {
      out.push('<span class="tagFresh">확인 ' + esc(String(os.winner.checked_at).slice(0, 10)) + '</span>');
    }
    if (item.same_product_flag) out.push('<span class="tagWarn">동일 상품 확인 필요</span>');
    return out.length ? '<div class="cardBadges">' + out.join('') + '</div>' : '';
  }

  function unitPriceHtml(item) {
    var u = item && item.unit_price;
    if (!u || !isFinite(Number(u.value))) return '';
    return '<p class="unitPrice">' + esc(u.label || '') + ' <b>' + esc(won(u.value)) + '</b></p>';
  }

  /* 주의문구(확인 필요 사항) — 상세 시트·이동 안내 시트에서 같은 목록을 쓴다 */
  function cautionsListHtml(item) {
    var cautions = (item.cautions || []).map(function (text) {
      return '<li><span class="cMark" aria-hidden="true">!</span><span>' + esc(text) + '</span></li>';
    }).join('');
    return cautions ? '<ul class="cautions" aria-label="확인 필요 사항">' + cautions + '</ul>' : '';
  }

  /* ── 상품 카드 (시안 1: 왼쪽 큰 사진 + 플로팅 절약 배지 + 오른쪽 최저가·가로 비교 바) ── */
  function floatSaveHtml(os) {
    if (os.isTie) {
      return '<span class="floatSave is-tie" data-kind="tie"><b>상품가 기준 동일</b><small>' + esc(tiedLabels(os)) + '</small></span>';
    }
    if (os.amount > 0) {
      return '<span class="floatSave" data-kind="save" data-save-amount="' + esc(os.amount) + '" data-save-basis="runner-up"><b>' + esc(won(os.amount)) + ' 절약</b><small>두 번째로 싼 몰 대비</small></span>';
    }
    return '<span class="floatSave is-tie" data-kind="same"><b>최저가 확인</b></span>';
  }

  function barsHtml(os) {
    var maxP = os.sorted[os.sorted.length - 1].price;
    var rows = os.sorted.map(function (o) {
      var isWin = isWinPlat(o.platform, os);
      var w = Math.max(20, Math.round(o.price / maxP * 100));
      var st = effStatus(o);
      var warn = (st === 'recheck' || st === 'expired')
        ? '<em class="recheck" title="' + esc(effStatusLabel(o)) + '">!</em>'
        : '';
      return '<li class="bar' + (isWin ? ' is-win' : '') + '" data-platform="' + esc(o.platform) + '" data-price="' + esc(o.price) + '">' +
        '<span class="barMall">' + dotHtml(o.platform) + esc(o.platform_label) + warn + '</span>' +
        '<span class="barTrack" aria-hidden="true"><span class="barFill" style="width:' + w + '%"></span></span>' +
        '<span class="barPrice">' + esc(won(o.price)) + '</span>' +
      '</li>';
    }).join('');
    return '<ul class="bars" aria-label="몰별 가격 비교 바">' + rows + '</ul>';
  }

  /* 준비 중 몰 — 세로로 쌓지 않고 한 줄 가로 flex-wrap 칩으로 컴팩트하게 */
  function pendingRowHtml(os) {
    if (!os.pending.length) return '';
    return '<ul class="pendRow" aria-label="준비 중인 몰">' + os.pending.map(function (o) {
      return '<li class="pendChip" data-platform="' + esc(o.platform) + '" data-pending="true">' +
        dotHtml(o.platform) + esc(o.platform_label) + ' ' + esc(o.status_label || '준비 중') +
      '</li>';
    }).join('') + '</ul>';
  }

  function saveLineHtml(os) {
    if (os.isTie) {
      return '<p class="saveLine is-tie"><b>상품가 기준 동일</b> · ' + esc(tiedLabels(os)) + ' · 배송비는 몰별로 달라요</p>';
    }
    if (os.amount > 0) {
      return '<p class="saveLine">두 번째로 싼 몰 대비 <b>' + esc(pctText(os.pct)) + '% 절약</b></p>';
    }
    return '<p class="saveLine">오늘 확인된 최저가예요</p>';
  }

  function cardHtml(item, index) {
    var os = offerState(item);
    if (!os.sorted.length) return '';
    var winner = os.winner;
    var watched = isWatched(item.id);
    var winGo = resolveGo(winner);
    var winners = os.isTie ? os.tied : [winner];

    var drop = 0;
    (item.offers || []).forEach(function (o) {
      if (typeof o.price_change === 'number' && o.price_change < drop) drop = o.price_change;
    });
    var dropHtml = drop < 0 ? '<span class="chgDown">▼ ' + esc(won(Math.abs(drop))) + '</span>' : '';

    var goBtn = winGo
      ? '<button class="goBtn" type="button" data-go-best="' + esc(item.id + ':' + winner.platform) + '">' + esc(won(winner.price)) + '에 보러 가기 <span aria-hidden="true">→</span></button>'
      : '';
    var tagText = (item.category_label || '상품') + (item.subcategory ? ' · ' + item.subcategory : '');

    return '' +
      '<article class="card" data-id="' + esc(item.id) + '" data-cat="' + esc(item.category_key || '') + '" data-detail="' + esc(item.id) + '" tabindex="0" role="button" aria-label="' + esc(item.model + ' 가격 비교 상세 보기') + '">' +
        '<div class="cardMedia">' +
          thumbHtml(item) +
          floatSaveHtml(os) +
          '<button class="watchBtn' + (watched ? ' is-on' : '') + '" type="button" data-watch="' + esc(item.id) + '" aria-pressed="' + (watched ? 'true' : 'false') + '" aria-label="' + esc(item.model + (watched ? ' 관심 상품 해제' : ' 관심 상품 저장')) + '">' + (watched ? '★' : '☆') + '</button>' +
        '</div>' +
        '<div class="cardBody">' +
          '<p class="kicker">' + esc(tagText) + '</p>' +
          '<h2 class="model">' + esc(item.model) + '</h2>' +
          '<div class="priceRow">' +
            '<span class="lowBadge">' + (os.isTie ? '동일 최저가' : '최저가') + '</span>' +
            winners.map(function (o) { return '<span class="mallTag">' + dotHtml(o.platform) + esc(o.platform_label) + '</span>'; }).join('') +
            dropHtml +
          '</div>' +
          '<p class="priceLine"><span class="verdictPrice">' + esc(wonNum(winner.price)) + '<small>원</small></span></p>' +
          saveLineHtml(os) +
          barsHtml(os) +
          pendingRowHtml(os) +
          (goBtn ? '<div class="cardCtas">' + goBtn + '</div>' : '') +
        '</div>' +
      '</article>';
  }

  /* ── 오늘의 베스트 절약 TOP 3 캐러셀 (시안 3) ─────────── */
  function slideHtml(item, rank) {
    var os = offerState(item);
    if (!os.sorted.length) return '';
    var w = os.winner;
    return '' +
      '<article class="hs" data-detail="' + esc(item.id) + '" data-top-rank="' + rank + '" tabindex="0" role="button" aria-label="' + esc('TOP ' + rank + ' ' + item.model + ' · ' + won(os.amount) + ' 절약 · 최저가 ' + mallLabel(w) + ' ' + won(w.price) + ' 상세 보기') + '">' +
        '<div class="hsMedia">' +
          thumbHtml(item) +
          '<span class="hsRank">TOP <b>' + rank + '</b></span>' +
          '<span class="hsCat">' + esc(item.category_label || '상품') + '</span>' +
        '</div>' +
        '<div class="hsBody">' +
          '<p class="hsBasis">두 번째로 싼 몰 대비</p>' +
          '<p class="hsSave"><b>' + esc(wonNum(os.amount)) + '</b><span>원 절약</span></p>' +
          '<h3 class="hsName">' + esc(item.model) + '</h3>' +
          '<div class="hsLow">' +
            '<span class="hsLowTag">최저가</span>' +
            '<span class="hsMall">' + dotHtml(w.platform) + esc(mallLabel(w)) + '</span>' +
            '<span class="hsLowPrice">' + esc(wonNum(w.price)) + '<small>원</small></span>' +
          '</div>' +
          '<div class="hsFoot"><span class="hsGo">가격 비교 자세히 보기 →</span></div>' +
        '</div>' +
      '</article>';
  }

  function computeTop3() {
    return state.items.map(function (it) { return { it: it, os: offerState(it) }; })
      .filter(function (x) { return x.os.amount > 0 && x.os.sorted.length > 1; })
      .sort(function (a, b) {
        if (b.os.amount !== a.os.amount) return b.os.amount - a.os.amount;
        var ra = typeof a.it.global_rank === 'number' ? a.it.global_rank : (a.it.rank || 999);
        var rb = typeof b.it.global_rank === 'number' ? b.it.global_rank : (b.it.rank || 999);
        return ra - rb;
      })
      .slice(0, 3)
      .map(function (x) { return x.it; });
  }

  function renderTop3() {
    state.top3 = computeTop3();
    if (!state.top3.length) { top3El.hidden = true; return; }
    top3El.hidden = false;
    topTrackEl.innerHTML = state.top3.map(function (it, i) { return slideHtml(it, i + 1); }).join('');
    topDotsEl.innerHTML = state.top3.map(function (it, i) {
      return '<button type="button" class="dotNav' + (i === 0 ? ' is-on' : '') + '" data-slide="' + i + '" aria-label="TOP ' + (i + 1) + ' 보기"></button>';
    }).join('');
    syncDots();
  }

  function slideStep() {
    var s = topTrackEl.querySelector('.hs');
    if (!s) return 1;
    var gap = parseFloat(getComputedStyle(topTrackEl).columnGap || '12') || 12;
    return s.getBoundingClientRect().width + gap;
  }
  function goSlide(i) {
    var max = state.top3.length - 1;
    if (i < 0) i = 0;
    if (i > max) i = max;
    topTrackEl.scrollTo({ left: i * slideStep(), behavior: 'smooth' });
  }
  function syncDots() {
    if (!topDotsEl) return;
    var step = slideStep();
    var idx = step ? Math.round(topTrackEl.scrollLeft / step) : 0;
    var navs = topDotsEl.querySelectorAll('.dotNav');
    Array.prototype.forEach.call(navs, function (b, i) { b.classList.toggle('is-on', i === idx); });
  }

  function renderHero() {
    var items = state.items;
    var totalSaving = 0;
    var counts = {};
    items.forEach(function (it) {
      var os = offerState(it);
      totalSaving += os.amount;
      (os.isTie ? os.tied : (os.winner ? [os.winner] : [])).forEach(function (w) {
        var key = w.platform_label || '기타';
        counts[key] = (counts[key] || 0) + 1;
      });
    });

    var genIso = state.data && state.data.generated_at;
    var chipText = chipStamp(genIso) || ((state.data && state.data.updated_date) || '-') + ' 갱신';
    if (heroUpdatedEl) heroUpdatedEl.textContent = chipText;
    if (heroFactEl) heroFactEl.textContent = won(totalSaving);
    if (heroStatItemsEl) heroStatItemsEl.textContent = String(items.length);
    if (heroStatMallsEl) heroStatMallsEl.textContent = String(PLATFORMS_ORDER.length);
    if (footUpdatedEl) footUpdatedEl.textContent = stamp(genIso) + ' (KST)';
    if (basisNoteEl) basisNoteEl.textContent = '쿠팡은 하루 3회(08·13·19시) 자동 갱신 · G마켓·네이버·11번가는 확인일 기준 수동 확인가(3일 지나면 재확인 필요) · 비로그인 기준가 · 로그인·회원·쿠폰 조건에 따라 실제 결제가 상이할 수 있음';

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

  function catIcon(key) { return CAT_ICON[key] || CAT_ICON.all; }

  function renderFilters() {
    var cats = (state.data && state.data.categories) || [{ key: 'all', label: '전체' }];
    var catCounts = {};
    state.items.forEach(function (it) { catCounts[it.category_key] = (catCounts[it.category_key] || 0) + 1; });
    catChipsEl.innerHTML = cats.map(function (c) {
      var on = state.cat === c.key;
      var n = c.key === 'all' ? state.items.length : (catCounts[c.key] || 0);
      var cls = CAT_ICON[c.key] ? c.key : (c.key === 'all' ? 'all' : 'unknown');
      return '<button type="button" class="catChip cat-' + esc(cls) + (on ? ' is-active' : '') + (n === 0 ? ' is-zero' : '') + '" role="tab" aria-selected="' + (on ? 'true' : 'false') + '" aria-pressed="' + (on ? 'true' : 'false') + '" data-cat="' + esc(c.key) + '">' +
        '<span class="catIco">' + catIcon(c.key) + '</span>' + esc(c.label) + ' <span class="chipNum">' + n + '</span>' +
      '</button>';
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
      var on = (btn.getAttribute('data-sort') || 'rank') === state.sort;
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.classList.toggle('is-active', on);
    });
  }

  /* 정렬 4종 — 인기(선별)순(rank 기본값) · 최저가순 · 절약액순 · 하락률순 */
  function sortItems(list) {
    return list.slice().sort(function (a, b) {
      var osa = offerState(a), osb = offerState(b);
      var pa = osa.winner ? osa.winner.price : Infinity;
      var pb = osb.winner ? osb.winner.price : Infinity;
      if (state.sort === 'low') {
        if (pa !== pb) return pa - pb;
      } else if (state.sort === 'save') {
        if (osa.amount !== osb.amount) return osb.amount - osa.amount;
        if (pa !== pb) return pa - pb;
      } else if (state.sort === 'drop') {
        var da = dropPctOf(a), db = dropPctOf(b);
        if (da !== db) return da - db;
      }
      var ra = (typeof a.global_rank === 'number') ? a.global_rank : (a.rank || 999);
      var rb = (typeof b.global_rank === 'number') ? b.global_rank : (b.rank || 999);
      if (ra !== rb) return ra - rb;
      if (pa !== pb) return pa - pb;
      return String(a.id).localeCompare(String(b.id));
    });
  }

  function renderCards() {
    var q = norm(state.query);
    var list = state.items.filter(function (it) {
      if (state.cat !== 'all' && it.category_key !== state.cat) return false;
      if (!itemMatchesQuery(it, q)) return false;
      if (state.dropOnly && !itemHasDrop(it)) return false;
      if (state.watchOnly && !isWatched(it.id)) return false;
      return true;
    });

    list = sortItems(list);

    if (!list.length) {
      cardsEl.innerHTML = '';
      cardsEl.hidden = true;
      if (moreBtnEl) moreBtnEl.hidden = true;
      emptyFilterEl.hidden = false;
      var catInfo = ((state.data && state.data.categories) || []).filter(function (c) { return c.key === state.cat; })[0];
      if (q) {
        emptyTitleEl.textContent = '검색 결과가 없어요';
        emptySubEl.textContent = '다른 상품명이나 모델명으로 검색해 보세요. 찾는 상품이 없으면 아래 “이 상품 찾아줘요”로 남겨 주세요.';
      } else if (state.watchOnly) {
        emptyTitleEl.textContent = '조건에 맞는 상품이 없어요';
        emptySubEl.textContent = '아직 관심 상품이 없어요. 카드의 ☆ 관심 버튼을 눌러 저장해 보세요.';
      } else if (state.dropOnly) {
        emptyTitleEl.textContent = '조건에 맞는 상품이 없어요';
        emptySubEl.textContent = '오늘은 가격이 내린 상품이 없어요. 쿠팡 가격은 하루 3번(08·13·19시) 자동 갱신돼요.';
      } else if (catInfo && catInfo.pending_note) {
        emptyTitleEl.textContent = catInfo.label + ' 상품을 준비하고 있어요';
        emptySubEl.textContent = catInfo.pending_note + ' 다른 카테고리 상품을 먼저 둘러보세요.';
      } else {
        emptyTitleEl.textContent = '조건에 맞는 상품이 없어요';
        emptySubEl.textContent = '다른 카테고리나 필터를 선택해 보세요.';
      }
      return;
    }

    emptyFilterEl.hidden = true;
    cardsEl.hidden = false;
    var shown = list.slice(0, state.limit);
    cardsEl.innerHTML = shown.map(cardHtml).join('');
    if (moreBtnEl) {
      var rest = list.length - shown.length;
      moreBtnEl.hidden = rest <= 0;
      moreBtnEl.textContent = rest > 0 ? '더 보기 (' + rest + '개 더)' : '더 보기';
    }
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
    var progText = (data.programs || []).filter(function (p) { return String(p).indexOf('네이버') < 0; }).join(' · ');
    var naverNote = '네이버 링크는 제휴(수수료) 링크가 아닌 가격 확인용입니다.';
    var topText = (progText ? progText + ' — ' : '') + discBase + ' ' + naverNote;
    discTopEl.textContent = topText;
    discBottomEl.textContent = topText;

    renderHero();
    renderTop3();
    renderFilters();
    renderCards();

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

  function detailRowHtml(offer, item, os, selectedPlatform) {
    var active = hasPrice(offer);
    var isWin = active && isWinPlat(offer.platform, os);
    var isSel = offer.platform === selectedPlatform;
    var cls = 'dRow' + (isWin ? ' is-win' : '') + (isSel ? ' is-sel' : '') + (active ? '' : ' is-off');

    var pendingLabel = offer.status_label || (offer.status === 'pending' ? '준비 중' : '가격 미등록');
    var head = '<div class="dRowHead">' +
      '<span class="plat plat-' + esc(offer.platform) + '">' + esc(offer.platform_label) + '</span>' +
      (isWin ? '<span class="lowBadge">' + (os.isTie ? '동일 최저가' : '최저가') + '</span>' : '') +
      (isSel ? '<span class="dPick">선택</span>' : '') +
      (active ? '' : '<span class="tagPending">' + esc(pendingLabel) + '</span>') +
    '</div>';

    if (!active) {
      /* 준비 중 사유 — data의 pending_note(상품별 구체 사유)를 그대로 보여 준다. */
      return '<li class="' + cls + '" data-platform="' + esc(offer.platform) + '" data-pending="true">' +
        head +
        '<p class="dOffText">' + esc(pendingReason(offer)) + '</p>' +
      '</li>';
    }

    var other = (offer.platform !== selectedPlatform) && resolveGo(offer)
      ? '<button class="dPickBtn" type="button" data-go="' + esc(item.id + ':' + offer.platform) + '">이 몰로 이동</button>'
      : '';
    var progLabel = programLabel(offer);
    var metaLine = '확인 ' + esc(offer.checked_at || '-') + (progLabel ? ' · ' + esc(progLabel) : '');
    var prodName = offer.product_name
      ? '<p class="dProdName">' + esc(offer.product_name) + (offer.seller ? ' · ' + esc(offer.seller) : '') + '</p>'
      : '';

    return '<li class="' + cls + '" data-platform="' + esc(offer.platform) + '">' +
      '<div class="dRowTop">' + head + other + '</div>' +
      '<div class="dRowMain">' +
        '<span class="dPrice">' + esc(won(offer.price)) + '</span>' +
      '</div>' +
      prodName +
      '<p class="dShip">' + esc(offer.shipping || '배송 조건 확인 중') + ' <span class="dShipIncl">배송비 포함: ' + esc(shippingIncluded(offer.shipping)) + '</span></p>' +
      '<p class="dMeta">' + metaLine + '</p>' +
      badgesHtml(offer, os) +
    '</li>';
  }

  function orderedOffers(item) {
    return (item.offers || []).slice().sort(function (a, b) {
      var ap = hasPrice(a) && effStatus(a) !== 'expired';
      var bp = hasPrice(b) && effStatus(b) !== 'expired';
      if (ap && bp) {
        if (a.price !== b.price) return a.price - b.price;
        return PLATFORMS_ORDER.indexOf(a.platform) - PLATFORMS_ORDER.indexOf(b.platform);
      }
      if (ap) return -1;
      if (bp) return 1;
      return PLATFORMS_ORDER.indexOf(a.platform) - PLATFORMS_ORDER.indexOf(b.platform);
    });
  }

  function saveTextHtml(os) {
    if (os.isTie) return '상품가 기준 동일 (' + os.tied.length + '곳)';
    return os.amount > 0
      ? '<b>' + esc(won(os.amount)) + '</b> 절약 (' + Number(os.pct).toFixed(1).replace(/\.0$/, '') + '%) · 두 번째로 싼 몰 대비'
      : '단일 최저가';
  }

  /* 상세·이동 시트 요약 줄 — 동일 최저가면 "상품가 기준 동일 (2곳)"으로 표시 */
  function verdictLineHtml(os) {
    var winner = os.winner;
    if (os.isTie) {
      return '<p class="dSummary">최저가 <b>' + esc(tiedLabels(os)) + ' ' + esc(won(winner.price)) + '</b> · ' + esc(saveTextHtml(os)) + '</p>';
    }
    return '<p class="dSummary">최저가 <b>' + esc(winner.platform_label) + ' ' + esc(won(winner.price)) + '</b>' +
      (os.amount > 0 ? ' · ' + saveTextHtml(os) : '') + '</p>';
  }

  function openDetailSheet(itemId) {
    var item = findItem(itemId);
    if (!item) return;
    var os = offerState(item);
    var active = os.sorted;
    if (!active.length) return;

    var ordered = orderedOffers(item);
    var rowsHtml = ordered.map(function (o) { return detailRowHtml(o, item, os, null); }).join('');

    var verdictLine = verdictLineHtml(os);
    var tagText = (item.category_label || '상품') + (item.subcategory ? ' · ' + item.subcategory : '');

    detailBodyEl.innerHTML =
      '<div class="detailTop">' +
        '<p class="detailCat">' + esc(tagText) + '</p>' +
        '<h2 class="detailModel" id="detailSheetTitle">' + esc(item.model) + '</h2>' +
        (item.subname ? '<p class="detailSub">' + esc(item.subname) + '</p>' : '') +
        optionLineHtml(item) +
        verdictLine +
        unitPriceHtml(item) +
        '<p class="detailBasis">쿠팡 하루 3회(08·13·19시) 자동 갱신 · 가격 확인일과 배송비 포함 여부를 몰별로 표시해요</p>' +
      '</div>' +
      freshBadgesHtml(item, os, false) +
      (item.note ? '<p class="detailNote">' + esc(item.note) + '</p>' : '') +
      '<div class="dSec">' +
        '<h3 class="dSecTitle">몰별 가격 비교 <span class="dSecHint">' + active.length + '개 몰 확인됨' + (os.pending.length ? ' · ' + os.pending.length + '곳 준비 중' : '') + '</span></h3>' +
        '<ul class="dRows">' + rowsHtml + '</ul>' +
      '</div>' +
      goChecklistHtml(item) +
      (cautionsListHtml(item)
        ? '<div class="dSec dSecCautions">' +
            '<h3 class="dSecTitle">확인 필요 사항 <span class="dSecHint">구매 전 꼭 확인하세요</span></h3>' +
            cautionsListHtml(item) +
          '</div>'
        : '') +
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

    var os = offerState(item);
    var active = os.sorted;
    if (!active.length) return;
    var label = selected.platform_label;
    var isDirect = selected.kind === 'direct';

    var ordered = orderedOffers(item);
    var rowsHtml = ordered.map(function (o) { return detailRowHtml(o, item, os, platform); }).join('');

    var verdictLine = verdictLineHtml(os);
    var tagText = (item.category_label || '상품') + (item.subcategory ? ' · ' + item.subcategory : '');

    var title = isDirect ? (label + '에서 가격을 확인합니다') : (label + '으로 이동합니다');

    var noticeBox = '<div class="goBox"><b>외부 웹페이지 이동 안내</b>' +
      '지금 보고 있는 페이지를 떠나 ' + esc(label) + '(외부 웹페이지)로 이동합니다.' +
      '<p class="goNoticeNote">표시 가격은 비로그인 기준가예요. 로그인·멤버십(와우·유니버스클럽·네이버플러스·우주패스)·쿠폰 적용 여부에 따라 실제 결제가가 달라질 수 있어요.</p></div>';

    var feeBox;
    if (isDirect) {
      feeBox = '<div class="goBox direct"><b>제휴 링크 아님 (가격 확인용)</b>' +
        '이 링크는 제휴(수수료) 링크가 아닌 가격 확인용 링크입니다. ' + esc(label) + '에서 실제 판매가와 배송 조건을 꼭 확인해 주세요.</div>';
    } else {
      feeBox = '<div class="goBox fee"><b>제휴 수수료 고지</b>' +
        '이 링크를 통해 구매하시면 운영자에게 일정액의 수수료가 제공되며, 구매 가격에는 추가 비용이 없습니다. ' +
        esc(go.programText) + '</div>';
    }

    var rel = go.affiliate ? 'noopener noreferrer sponsored' : 'noopener noreferrer';
    var linkText = isDirect ? (label + '에서 확인하기 →') : (label + '에서 보기 →');

    goBodyEl.innerHTML =
      '<div class="detailTop">' +
        '<p class="detailCat">' + esc(tagText) + '</p>' +
        '<h2 class="detailModel" id="detailTitle">' + esc(item.model) + '</h2>' +
        (item.subname ? '<p class="detailSub">' + esc(item.subname) + '</p>' : '') +
        optionLineHtml(item) +
        verdictLine +
        unitPriceHtml(item) +
        '<p class="detailBasis">쿠팡 하루 3회(08·13·19시) 자동 갱신 · 가격 확인일과 배송비 포함 여부를 몰별로 표시해요</p>' +
      '</div>' +
      (item.note ? '<p class="detailNote">' + esc(item.note) + '</p>' : '') +
      '<div class="dSec">' +
        '<h3 class="dSecTitle">몰별 가격 비교 <span class="dSecHint">' + active.length + '개 몰 확인됨</span></h3>' +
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
        noticeBox + feeBox + goChecklistHtml(item) +
        (cautionsListHtml(item)
          ? '<div class="dSec dSecCautions">' +
              '<h3 class="dSecTitle">확인 필요 사항 <span class="dSecHint">구매 전 꼭 확인하세요</span></h3>' +
              cautionsListHtml(item) +
            '</div>'
          : '') +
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
    /* 카드 전체가 상세 보기(data-detail)로 열리므로 이동 버튼 클릭은 여기서 멈춘다. */
    ev.stopPropagation();
    ev.preventDefault();
    openGoSheet(parts[0], parts[1]);
  }

  /* 썸네일 이미지 로드 실패 시 카테고리 일러스트로 자동 대체 (error는 버블링되지 않아 캡처 단계에서 받는다) */
  function thumbErrorFallback(ev) {
    var t = ev.target;
    if (!t || !t.classList || !t.classList.contains('cardThumb')) return;
    var box = t.closest ? t.closest('.thumb') : null;
    if (box) box.classList.add('is-fallback');
  }
  cardsEl.addEventListener('error', thumbErrorFallback, true);
  topTrackEl.addEventListener('error', thumbErrorFallback, true);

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
    ev.stopPropagation();
    toggleWatch(w.getAttribute('data-watch'));
  });

  catChipsEl.addEventListener('click', function (ev) {
    var chip = ev.target.closest ? ev.target.closest('[data-cat]') : null;
    if (!chip) return;
    state.cat = chip.getAttribute('data-cat') || 'all';
    state.limit = PAGE_SIZE;
    renderFilters();
    renderCards();
  });

  dropFilterEl.addEventListener('click', function () {
    state.dropOnly = !state.dropOnly;
    state.limit = PAGE_SIZE;
    renderFilters();
    renderCards();
  });

  if (watchFilterEl) {
    watchFilterEl.addEventListener('click', function () {
      state.watchOnly = !state.watchOnly;
      state.limit = PAGE_SIZE;
      renderFilters();
      renderCards();
    });
  }

  Array.prototype.forEach.call(document.querySelectorAll('[data-sort]'), function (btn) {
    btn.addEventListener('click', function () {
      state.sort = btn.getAttribute('data-sort') || 'rank';
      state.limit = PAGE_SIZE;
      renderFilters();
      renderCards();
    });
  });

  if (moreBtnEl) {
    moreBtnEl.addEventListener('click', function () {
      state.limit += PAGE_SIZE;
      renderCards();
    });
  }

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
    state.query = '';
    if (searchInputEl) searchInputEl.value = '';
    state.dropOnly = false;
    state.watchOnly = false;
    state.limit = PAGE_SIZE;
    renderFilters();
    renderCards();
  });

  if (searchInputEl) {
    searchInputEl.addEventListener('input', function () {
      state.query = searchInputEl.value || '';
      state.limit = PAGE_SIZE;
      renderCards();
    });
    searchInputEl.addEventListener('search', function () {
      state.query = searchInputEl.value || '';
      state.limit = PAGE_SIZE;
      renderCards();
    });
  }

  if (topTrackEl) {
    var syncTimer = null;
    topTrackEl.addEventListener('scroll', function () {
      if (syncTimer) clearTimeout(syncTimer);
      syncTimer = setTimeout(syncDots, 90);
    });
    topTrackEl.addEventListener('keydown', function (ev) {
      if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft') return;
      var step = slideStep();
      if (!step || topTrackEl.scrollWidth <= topTrackEl.clientWidth + 1) return;
      ev.preventDefault();
      goSlide(Math.round(topTrackEl.scrollLeft / step) + (ev.key === 'ArrowRight' ? 1 : -1));
    });
    window.addEventListener('resize', syncDots);
  }

  document.addEventListener('click', function (ev) {
    var t = ev.target;
    if (!t || !t.closest) return;
    if (t.closest('[data-close-sheet]')) { closeLayer(goSheetEl); return; }
    if (t.closest('[data-close-detail]')) { closeLayer(detailSheetEl); return; }
    if (t.closest('[data-close-request]')) { closeLayer(reqModalEl); return; }
    if (t.closest('[data-open-request]')) { openRequestModal(); return; }
    var slideBtn = t.closest('[data-slide]');
    if (slideBtn) { goSlide(Number(slideBtn.getAttribute('data-slide'))); return; }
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
      return;
    }
    if (ev.key === 'Enter' || ev.key === ' ') {
      var t = ev.target;
      if (t && t.matches && (t.matches('article.hs') || t.matches('article.card'))) {
        ev.preventDefault();
        openDetailSheet(t.getAttribute('data-detail'));
      }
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
