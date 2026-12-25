#!/usr/bin/env python3
"""소소햄 가격비교 최종 조합 UI(시안 1 가로 비교 바 + 시안 3 TOP 3) 검증 — 로컬(http) 또는 라이브 공용.

사용: python3 tests/test_ui_renewal.py [URL] [OUT_DIR]
"""
import json
import os
import re
import sys
import urllib.parse
import urllib.request
from datetime import date

from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8765/"
OUT = os.path.abspath(sys.argv[2] if len(sys.argv) > 2 else "scratch/pcp-final-combo/shots")
os.makedirs(OUT, exist_ok=True)

# headless chrome 이 공유 라이브러리를 찾을 수 있게 (환경에 있을 때만)
_LIBS = "/workspace/.cache/libs/usr/lib/x86_64-linux-gnu"
if os.path.isdir(_LIBS):
    _prev = os.environ.get("LD_LIBRARY_PATH", "")
    os.environ["LD_LIBRARY_PATH"] = _LIBS + ((":" + _prev) if _prev else "")

PLATFORMS = ["coupang", "gmarket", "naver", "11st"]
MALL_LABEL = {"coupang": "쿠팡", "gmarket": "G마켓", "naver": "네이버", "11st": "11번가"}
NAVER_NOTICE = "네이버 링크는 제휴(수수료) 링크가 아닌 가격 확인용입니다."
FORBIDDEN = ["수수료 없음", "가장 비싼 몰 대비", "같은 가격이에요"]


def won(n):
    return f"{int(round(n)):,}원"


def load_data():
    base = URL if URL.endswith("/") else URL + "/"
    with urllib.request.urlopen(base + "data/compare.json?ts=" + str(int(__import__("time").time())), timeout=30) as r:
        return json.load(r)


def _parse_day(s):
    m = re.match(r"^(\d{4})-(\d{2})-(\d{2})", str(s or ""))
    return date(int(m.group(1)), int(m.group(2)), int(m.group(3))) if m else None


def offer_state(item, base_day):
    def has_price(o):
        return isinstance(o.get("price"), (int, float))

    def eff(o):
        if not has_price(o):
            return "pending" if o.get("status") == "pending" else "untracked"
        d = _parse_day(o.get("checked_at"))
        if d is not None:
            age = max(0, (base_day - d).days)
            if age > 7:
                return "expired"
            if age > 3:
                return "recheck"
        return o.get("status", "ok")

    priced = [o for o in item.get("offers", []) if has_price(o)]
    fresh = [o for o in priced if eff(o) != "expired"]
    pool = fresh if fresh else priced
    s = sorted(pool, key=lambda o: (o["price"], PLATFORMS.index(o["platform"])))
    winner = s[0] if s else None
    runner = s[1] if len(s) > 1 else None
    amount = max(0, runner["price"] - winner["price"]) if (winner and runner) else 0
    tied = [o for o in s if winner and o["price"] == winner["price"]]
    pending = sorted([o for o in item.get("offers", []) if not has_price(o)], key=lambda o: PLATFORMS.index(o["platform"]))
    return {"sorted": s, "winner": winner, "runner": runner, "amount": amount, "tied": tied, "isTie": len(tied) > 1, "pending": pending}


def expected_states(data):
    base_day = _parse_day(data.get("updated_date") or data.get("generated_at", "")[:10])
    states = {}
    for it in data["items"]:
        states[it["id"]] = offer_state(it, base_day)
    return states


def expected_top3(data, states):
    rows = [(it, states[it["id"]]) for it in data["items"]]
    rows = [r for r in rows if r[1]["amount"] > 0 and len(r[1]["sorted"]) > 1]
    rows.sort(key=lambda r: (-r[1]["amount"], r[0].get("global_rank", r[0].get("rank", 999))))
    return rows[:3]


def find_item(data, name_part):
    for it in data["items"]:
        if name_part in it["model"]:
            return it
    raise AssertionError("상품을 찾을 수 없음: " + name_part)


def lp_url(data, offer):
    lp = data["linkprice"]
    m = lp["merchants"][offer["merchant"]]
    q = [
        "m=" + urllib.parse.quote(m["code"]),
        "a=" + urllib.parse.quote(lp["affiliate_code"]),
        "l=" + urllib.parse.quote(str(lp["l"])),
        "l_cd1=" + urllib.parse.quote(str(lp["l_cd1"])),
        "l_cd2=" + urllib.parse.quote(str(lp["l_cd2"])),
        "tu=" + urllib.parse.quote(offer["target_url"], safe=""),
    ]
    return lp["endpoint"] + "?" + "&".join(q)


def check(results, name, cond, extra=""):
    results.append({"name": name, "ok": bool(cond), "extra": str(extra)[:300]})
    return bool(cond)


def article_of(page, name):
    return page.locator("article.card", has=page.locator("h2.model", has_text=name)).first


def visible_broken_images(page):
    return page.evaluate(
        """() => Array.from(document.images)
            .filter(i => { const r = i.getBoundingClientRect(); const st = getComputedStyle(i);
                           return r.width > 0 && r.height > 0 && st.display !== 'none' && st.visibility !== 'hidden'; })
            .filter(i => !i.complete || i.naturalWidth === 0)
            .map(i => i.currentSrc || i.src)"""
    )


def run():
    data = load_data()
    states = expected_states(data)
    top3_exp = expected_top3(data, states)
    total_saving = sum(s["amount"] for s in states.values())
    report = {}

    magic = find_item(data, "매직캔 정품리필봉투")
    magic_os = states[magic["id"]]
    vivre = find_item(data, "비브르 V25000")
    vivre_os = states[vivre["id"]]
    haruon = find_item(data, "하루온 붙이는 핫팩")
    haruon_os = states[haruon["id"]]
    cat_appliance = sum(1 for it in data["items"] if it["category_key"] == "appliance")

    with sync_playwright() as p:
        CHROME = "/workspace/.cache/chs/chrome-headless-shell-linux64/chrome-headless-shell"
        if os.path.exists(CHROME):
            browser = p.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])
        else:
            browser = p.chromium.launch(args=["--no-sandbox"])

        for label, vp, mobile, scheme in [
            ("desktop", {"width": 1280, "height": 900}, False, "light"),
            ("mobile", {"width": 390, "height": 844}, True, "light"),
        ]:
            ctx = browser.new_context(
                viewport=vp, is_mobile=mobile, has_touch=mobile,
                device_scale_factor=2 if mobile else 1,
                locale="ko-KR", timezone_id="Asia/Seoul", color_scheme=scheme,
            )
            page = ctx.new_page()
            errs = {"console": [], "pageerror": [], "requestfailed": [], "http4xx5xx": []}
            page.on("console", lambda m, e=errs: e["console"].append({"type": m.type, "text": m.text}) if m.type == "error" else None)
            page.on("pageerror", lambda ex, e=errs: e["pageerror"].append(str(ex)))
            page.on("requestfailed", lambda r, e=errs: e["requestfailed"].append({"url": r.url, "failure": r.failure}))
            page.on("response", lambda r, e=errs: e["http4xx5xx"].append({"url": r.url, "status": r.status}) if r.status >= 400 else None)

            page.goto(URL, wait_until="networkidle", timeout=60000)
            page.wait_for_selector("#cards .card", timeout=20000)
            page.wait_for_timeout(600)
            page.evaluate("() => { document.documentElement.style.scrollBehavior = 'auto'; window.scrollTo(0, 0); }")
            page.wait_for_timeout(200)

            R = []

            # ── 1. 히어로 (문구 유지 + 간결) ─────────────────────
            check(R, "브랜드명 표시", page.locator("#brandName").inner_text().strip() == "소소햄이 추천하는 가격비교", page.locator("#brandName").inner_text())
            h1 = page.locator("header.hero h1").inner_text()
            check(R, "히어로 제목 유지('내가 살 제품'·'어디가 제일 쌀까요?')", "내가 살 제품" in h1 and "어디가 제일 쌀까요?" in h1, h1)
            if not mobile:
                check(R, "데스크톱 제목 한 줄(쉼표 뒤 공백 유지)", "제품, 어디가" in h1.replace("\n", " "), h1)
            check(R, "히어로 문구 '같은 상품이면 최저가부터'", "같은 상품이면 최저가부터" in page.locator("header.hero .lede").inner_text(), page.locator("header.hero .lede").inner_text())
            upd = page.locator("#heroUpdated").inner_text().strip()
            check(R, "갱신 칩(MM-DD HH:MM 갱신)", bool(re.match(r"^\d{2}-\d{2} \d{2}:\d{2} 갱신$", upd)), upd)
            stats_text = page.locator(".heroStats").inner_text().replace("\n", " ")
            check(R, "히어로 통계(상품 수)", f"{len(data['items'])}개 상품" in stats_text, stats_text)
            check(R, "히어로 통계(몰 수)", "4개 몰 비교" in stats_text, stats_text)
            check(R, "히어로 통계(최대 절약)", f"최대 {won(total_saving)} 절약" in stats_text, stats_text)
            # ── 1-1. 히어로 커버 (승규님 확정 3번 딥 에메랄드 커버 — 모바일 오버레이 / 데스크톱 우측 2단) ──
            cov = page.evaluate(
                """() => {
                    const fig = document.querySelector('.heroCover');
                    const img = document.querySelector('.heroCoverImg');
                    const title = document.querySelector('.heroTitle');
                    if (!fig || !img || !title) return null;
                    const fr = fig.getBoundingClientRect(), ir = img.getBoundingClientRect(), tr = title.getBoundingClientRect();
                    const st = getComputedStyle(fig), ist = getComputedStyle(img), tst = getComputedStyle(title);
                    const wrapEl = document.querySelector('header.hero .wrap');
                    const wrap = wrapEl.getBoundingClientRect();
                    const wst = getComputedStyle(wrapEl);
                    const hl = title.querySelector('.hl');
                    return {
                      src: img.currentSrc || img.src, complete: img.complete, nw: img.naturalWidth, nh: img.naturalHeight,
                      fig: {top: fr.top, bottom: fr.bottom, left: fr.left, right: fr.right, w: fr.width, h: fr.height},
                      imgBox: {w: ir.width, h: ir.height}, fit: ist.objectFit, pos: ist.objectPosition,
                      radius: parseFloat(st.borderTopLeftRadius), shadow: st.boxShadow, display: st.display,
                      title: {top: tr.top, bottom: tr.bottom, left: tr.left, right: tr.right, color: tst.color, hl: hl ? getComputedStyle(hl).color : null},
                      wrap: {left: wrap.left + parseFloat(wst.paddingLeft), right: wrap.right - parseFloat(wst.paddingRight)}
                    };
                }"""
            )
            check(R, "히어로 커버 이미지 로드(assets/hero-cover-v3.webp)", bool(cov) and cov["display"] != "none" and cov["complete"] and cov["nw"] > 0 and "hero-cover-v3.webp" in cov["src"], cov and cov["src"])
            check(R, "히어로 커버 해상도(1200×675)", bool(cov) and cov["nw"] == 1200 and cov["nh"] == 675, cov and (cov["nw"], cov["nh"]))
            check(R, "히어로 커버 비율 유지(object-fit: cover)", bool(cov) and cov["fit"] == "cover", cov and cov["fit"])
            check(R, "히어로 커버 둥근 모서리·은은한 그림자", bool(cov) and cov["radius"] >= 14 and cov["shadow"] not in ("", "none"), cov and {"radius": cov["radius"], "shadow": cov["shadow"][:60]})
            if mobile:
                check(R, "모바일 커버 슬림 높이(140~175px)", bool(cov) and 140 <= cov["fig"]["h"] <= 175, cov and cov["fig"])
                check(R, "모바일 커버 폭 = 본문 폭", bool(cov) and abs(cov["fig"]["w"] - (cov["wrap"]["right"] - cov["wrap"]["left"])) <= 2 and abs(cov["fig"]["left"] - cov["wrap"]["left"]) <= 1, cov and cov["fig"])
                check(R, "모바일 제목이 커버 위에 오버레이", bool(cov) and cov["title"]["top"] >= cov["fig"]["top"] and cov["title"]["bottom"] <= cov["fig"]["bottom"] + 1 and cov["title"]["left"] >= cov["fig"]["left"] and cov["title"]["right"] <= cov["fig"]["right"] + 1, cov and cov["title"])
                check(R, "모바일 커버 제목 흰색·포인트 노랑", bool(cov) and cov["title"]["color"] == "rgb(255, 255, 255)" and cov["title"]["hl"] == "rgb(255, 215, 100)", cov and (cov["title"]["color"], cov["title"]["hl"]))
            else:
                check(R, "데스크톱 히어로 2단(제목 왼쪽·커버 오른쪽)", bool(cov) and cov["title"]["right"] <= cov["fig"]["left"] + 1 and cov["fig"]["right"] <= cov["wrap"]["right"] + 1, cov and {"titleRight": cov["title"]["right"], "coverLeft": cov["fig"]["left"], "coverRight": cov["fig"]["right"]})
                check(R, "데스크톱 커버 배너 크기(폭 360~460·높이 200~280)", bool(cov) and 360 <= cov["fig"]["w"] <= 460 and 200 <= cov["fig"]["h"] <= 280, cov and cov["fig"])
                check(R, "데스크톱 커버 16:9 비율", bool(cov) and abs(cov["fig"]["w"] / cov["fig"]["h"] - 16 / 9) < 0.08, cov and round(cov["fig"]["w"] / cov["fig"]["h"], 3))

            check(R, "검색창 표시", page.locator("#searchInput").is_visible())
            check(R, "상단 대가성 고지 유지", page.locator("#discTop").is_visible() and "대가성 고지" in page.locator("header.hero + main").inner_text(), page.locator("#discTop").inner_text()[:120])
            check(R, "상단 네이버 안내 문구 통일", NAVER_NOTICE in page.locator("#discTop").inner_text(), page.locator("#discTop").inner_text()[-90:])
            check(R, "하단 네이버 안내 문구 통일(상단과 동일)", page.locator("#discBottom").inner_text().strip() == page.locator("#discTop").inner_text().strip(), page.locator("#discBottom").inner_text()[-90:])

            # 첫 화면 밀림 방지 — 히어로가 간결해서 TOP 3가 첫 화면에 들어온다
            first = page.evaluate(
                """() => {
                    const t = document.getElementById('top3').getBoundingClientRect();
                    const hs = document.querySelector('#topTrack .hs');
                    const hr = hs ? hs.getBoundingClientRect() : null;
                    const bar = document.getElementById('stickyBar');
                    const barSt = getComputedStyle(bar);
                    const barTop = (barSt.display === 'none') ? window.innerHeight : bar.getBoundingClientRect().top;
                    return {vp: window.innerHeight, top3Top: t.top, top3H: t.height, hsTop: hr ? hr.top : null, hsBottom: hr ? hr.bottom : null, hsH: hr ? hr.height : null, barTop: barTop};
                }"""
            )
            check(R, "첫 화면에 TOP 3 섹션 시작", 0 <= first["top3Top"] < first["vp"] * 0.62, first)
            if first["hsH"]:
                vis = (min(first["hsBottom"], first["barTop"]) - first["hsTop"]) / first["hsH"]
                check(R, "첫 화면에 TOP 1 카드 대부분 노출(고정 CTA 제외)", vis >= 0.8, {"visible_ratio": round(vis, 3), **first})

            # ── 2. 오늘의 베스트 절약 TOP 3 (시안 3 + 구름이 보완) ─────
            check(R, "TOP 3 섹션 표시", page.locator("#top3").is_visible())
            check(R, "TOP 3 제목", "오늘의 베스트 절약" in page.locator("#top3 .secTitle").inner_text() and "TOP 3" in page.locator("#top3 .secTitle").inner_text(), page.locator("#top3 .secTitle").inner_text())
            slides = page.locator("#topTrack .hs")
            check(R, "TOP 3 카드 3장", slides.count() == 3, slides.count())
            top3_dom = page.evaluate(
                """() => Array.from(document.querySelectorAll('#topTrack .hs')).map(h => {
                    const r = h.getBoundingClientRect();
                    return {
                      rank: h.querySelector('.hsRank').textContent.replace(/\\s+/g, ' ').trim(),
                      name: h.querySelector('.hsName').textContent.trim(),
                      basis: h.querySelector('.hsBasis').textContent.trim(),
                      save: h.querySelector('.hsSave').textContent.replace(/\\s+/g, ' ').trim(),
                      lowTag: h.querySelector('.hsLowTag').textContent.trim(),
                      mall: h.querySelector('.hsMall').textContent.trim(),
                      lowPrice: h.querySelector('.hsLowPrice').textContent.trim(),
                      saveFont: parseFloat(getComputedStyle(h.querySelector('.hsSave b')).fontSize),
                      saveWeight: parseInt(getComputedStyle(h.querySelector('.hsSave b')).fontWeight, 10),
                      lowFont: parseFloat(getComputedStyle(h.querySelector('.hsLowPrice')).fontSize),
                      lowWeight: parseInt(getComputedStyle(h.querySelector('.hsLowPrice')).fontWeight, 10),
                      left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height
                    };
                })"""
            )
            for i, (it, st) in enumerate(top3_exp):
                if i >= len(top3_dom):
                    check(R, f"TOP {i+1} 카드 존재", False)
                    continue
                d = top3_dom[i]
                w = st["winner"]
                check(R, f"TOP {i+1} 절약액 큰 순서 일치({it['model']})", d["name"] == it["model"] and d["rank"] == f"TOP {i+1}", d)
                check(R, f"TOP {i+1} 절약 금액 표기", d["save"] == f"{int(st['amount']):,}원 절약" and d["basis"] == "두 번째로 싼 몰 대비", d["save"] + " / " + d["basis"])
                check(R, f"TOP {i+1} 최저가 금액·몰 표기", d["lowTag"] == "최저가" and MALL_LABEL[w["platform"]] in d["mall"] and d["lowPrice"] == won(w["price"]), d["mall"] + " " + d["lowPrice"])
                check(R, f"TOP {i+1} 절약 금액 타이포(38px 이상·900)", d["saveFont"] >= 38 and d["saveWeight"] >= 900, d["saveFont"])
                min_low = 26 if mobile else 30
                check(R, f"TOP {i+1} 최저가 금액 타이포 보강({min_low}px 이상)", d["lowFont"] >= min_low and d["lowWeight"] >= 800, d["lowFont"])
                check(R, f"TOP {i+1} 최저가 글자 비중(절약 금액의 70% 이상)", d["lowFont"] >= d["saveFont"] * 0.7, {"save": d["saveFont"], "low": d["lowFont"]})

            top3_boxes = page.evaluate(
                """() => { const tr = document.getElementById('topTrack'); const r = tr.getBoundingClientRect();
                    return {trackLeft: r.left, trackRight: r.right, clientWidth: tr.clientWidth, scrollWidth: tr.scrollWidth, vw: window.innerWidth}; }"""
            )
            if mobile:
                check(R, "모바일 TOP 3 가로 스와이프 가능", top3_boxes["scrollWidth"] > top3_boxes["clientWidth"] + 40, top3_boxes)
                check(R, "모바일 TOP 3 다음 카드 살짝 보임(스와이프 힌트)", top3_dom[1]["left"] < top3_boxes["vw"], top3_dom[1])
                dots = page.locator("#topDots .dotNav")
                check(R, "TOP 3 점 표시 3개", dots.count() == 3, dots.count())
                dots.nth(2).click()
                page.wait_for_timeout(700)
                sl = page.evaluate("() => document.getElementById('topTrack').scrollLeft")
                check(R, "점 클릭 시 3번째 카드로 이동", sl > 100, sl)
                page.evaluate("() => document.getElementById('topTrack').scrollTo({left: 0})")
                page.wait_for_timeout(400)
            else:
                check(R, "데스크톱 TOP 3 깔끔한 3열(잘림 없음)", abs(top3_dom[0]["width"] - top3_dom[2]["width"]) < 2 and top3_dom[2]["right"] <= top3_boxes["vw"] and top3_dom[0]["top"] == top3_dom[2]["top"] and top3_boxes["scrollWidth"] <= top3_boxes["clientWidth"] + 1, {"boxes": top3_dom, "track": top3_boxes})

            page.screenshot(path=f"{OUT}/{label}-top3.png")

            # ── 3. 검색 + 카테고리 컬러 아이콘 칩 ────────────────
            cats = data["categories"]
            chips = page.locator("#catChips .catChip")
            chip_texts = [chips.nth(i).inner_text().replace("\n", " ").strip() for i in range(chips.count())]
            check(R, "카테고리 칩 개수 일치", chips.count() == len(cats), chip_texts)
            check(R, "카테고리 칩 라벨·개수 표시", all(c["label"] in chip_texts[i] for i, c in enumerate(cats)), chip_texts)
            ico_count = page.locator("#catChips .catChip .catIco svg").count()
            check(R, "카테고리 칩 컬러 아이콘", ico_count == len(cats), ico_count)
            ico_colors = page.evaluate(
                """() => Array.from(document.querySelectorAll('#catChips .catChip .catIco')).map(e => getComputedStyle(e).backgroundColor)"""
            )
            check(R, "카테고리 아이콘 색 구분", len(set(ico_colors)) >= 4, ico_colors)
            check(R, "전체 카테고리 활성", chips.first.get_attribute("aria-selected") == "true" and chips.first.get_attribute("aria-pressed") == "true")
            app_idx = [i for i, c in enumerate(cats) if c["key"] == "appliance"][0]
            chips.nth(app_idx).click()
            page.wait_for_timeout(400)
            check(R, "가전 카테고리 필터", page.locator("#cards .card").count() == cat_appliance and chips.nth(app_idx).get_attribute("aria-selected") == "true", page.locator("#cards .card").count())
            chips.nth(0).click()
            page.wait_for_timeout(400)
            check(R, "전체 카테고리 복귀(24개)", page.locator("#cards .card").count() == 24, page.locator("#cards .card").count())

            # ── 4. 상품 카드 목록 (시안 1 베이스) ────────────────
            more = page.locator("#moreBtn")
            if more.is_visible():
                more.click()
                page.wait_for_timeout(500)
            check(R, "상품 카드 30개", page.locator("#cards .card").count() == len(data["items"]), page.locator("#cards .card").count())
            all_cards_text = page.locator("#cards").inner_text()
            check(R, "'수수료 없음' 문구 미노출(전체 카드)", "수수료 없음" not in all_cards_text)

            # 4-1. 매직캔 카드 — 왼쪽 큰 사진 + 플로팅 절약 배지 + 최저가 큰 숫자 + 가로 비교 바
            mcard = article_of(page, magic["model"])
            mcard.scroll_into_view_if_needed()
            page.wait_for_timeout(250)
            layout = mcard.evaluate(
                """(el) => {
                    const r = el.getBoundingClientRect();
                    const media = el.querySelector('.cardMedia').getBoundingClientRect();
                    const body = el.querySelector('.cardBody').getBoundingClientRect();
                    const save = el.querySelector('.floatSave').getBoundingClientRect();
                    const saveSt = getComputedStyle(el.querySelector('.floatSave'));
                    const price = el.querySelector('.verdictPrice');
                    const name = el.querySelector('.model');
                    return {
                      cardW: r.width, cardH: r.height, mediaX: media.left, mediaY: media.top, mediaW: media.width, mediaH: media.height,
                      bodyX: body.left, bodyW: body.width, saveX: save.left, saveY: save.top, saveW: save.width,
                      saveTop: parseFloat(saveSt.top), savePos: saveSt.position,
                      priceFont: parseFloat(getComputedStyle(price).fontSize), priceWeight: parseInt(getComputedStyle(price).fontWeight, 10),
                      nameFont: parseFloat(getComputedStyle(name).fontSize), nameClamp: getComputedStyle(name).webkitLineClamp,
                      imgH: el.querySelector('.cardThumb').getBoundingClientRect().height
                    };
                }"""
            )
            check(R, "카드: 사진이 왼쪽(미디어가 본문 왼쪽)", layout["mediaX"] < layout["bodyX"], layout)
            check(R, "카드: 사진이 카드 높이 대부분 차지(80% 이상)", layout["mediaH"] >= layout["cardH"] * 0.8, layout)
            check(R, "카드: 사진 폭이 카드의 30% 이상", layout["mediaW"] >= layout["cardW"] * 0.3, layout)
            check(R, "카드: 절약 배지가 사진 좌상단 플로팅", layout["savePos"] == "absolute" and layout["saveTop"] <= 14 and layout["saveX"] - layout["mediaX"] <= 14 and layout["saveY"] - layout["mediaY"] <= 14, layout)
            check(R, "카드: 최저가 숫자가 가장 큰 글자(28px 이상·900)", layout["priceFont"] >= 28 and layout["priceWeight"] >= 900 and layout["priceFont"] >= layout["nameFont"] * 1.5, {"price": layout["priceFont"], "name": layout["nameFont"]})
            check(R, "카드: 상품명 1~2줄 제한", str(layout["nameClamp"]) == "2", layout["nameClamp"])

            fsave = mcard.locator(".floatSave")
            check(R, "매직캔 절약 배지(금액+기준)", fsave.inner_text().split("\n")[0].strip() == f"{won(magic_os['amount'])} 절약" and "두 번째로 싼 몰 대비" in fsave.inner_text(), fsave.inner_text().replace("\n", " / "))
            check(R, "절약 금액 계산=두 번째로 싼 몰 차이", fsave.get_attribute("data-kind") == "save" and fsave.get_attribute("data-save-amount") == str(magic_os["amount"]) and fsave.get_attribute("data-save-basis") == "runner-up", fsave.get_attribute("data-save-amount"))
            check(R, "매직캔 최저가 배지·몰", mcard.locator(".lowBadge").inner_text().strip() == "최저가" and MALL_LABEL[magic_os["winner"]["platform"]] in mcard.locator(".priceRow").inner_text(), mcard.locator(".priceRow").inner_text())
            check(R, "매직캔 최저가 금액 표시", mcard.locator(".verdictPrice").inner_text().replace("\n", "") == won(magic_os["winner"]["price"]).replace("원", "") + "원", mcard.locator(".verdictPrice").inner_text())

            bars = mcard.locator(".bars .bar")
            bar_texts = [bars.nth(i).inner_text().replace("\n", " ").strip() for i in range(bars.count())]
            exp_bar_texts = [f"{MALL_LABEL[o['platform']]} {won(o['price'])}" for o in magic_os["sorted"]]
            check(R, "몰별 가로 비교 바 = 확인된 몰 수·가격순", bars.count() == len(magic_os["sorted"]) and all(all(tok in bar_texts[i] for tok in exp_bar_texts[i].split()) for i in range(len(exp_bar_texts))), bar_texts)
            win_bars = mcard.locator(".bars .bar.is-win")
            check(R, "최저가 몰 바만 진한 초록 강조", win_bars.count() == 1 and win_bars.first.get_attribute("data-platform") == magic_os["winner"]["platform"], win_bars.first.get_attribute("data-platform"))
            bar_geom = mcard.evaluate(
                """(el) => Array.from(el.querySelectorAll('.bars .bar')).map(b => {
                    const fill = b.querySelector('.barFill'); const track = b.querySelector('.barTrack');
                    const price = b.querySelector('.barPrice');
                    return {platform: b.dataset.platform, fillW: fill.getBoundingClientRect().width, trackW: track.getBoundingClientRect().width,
                            fillBg: getComputedStyle(fill).backgroundImage + '|' + getComputedStyle(fill).backgroundColor,
                            priceRight: price.getBoundingClientRect().right, trackRight: track.getBoundingClientRect().right,
                            trackH: track.getBoundingClientRect().height, priceColor: getComputedStyle(price).color};
                })"""
            )
            win_g = [b for b in bar_geom if b["platform"] == magic_os["winner"]["platform"]][0]
            others = [b for b in bar_geom if b["platform"] != magic_os["winner"]["platform"]]
            max_price = max(o["price"] for o in magic_os["sorted"])
            win_ratio = win_g["fillW"] / win_g["trackW"]
            check(R, "최저가 바: 진한 초록 그라데이션", "gradient" in win_g["fillBg"] and "rgb(31, 122, 92)" in win_g["fillBg"], win_g)
            check(R, "최저가 바 길이 = 가격 비례(가장 짧은 바)", abs(win_ratio - magic_os["winner"]["price"] / max_price) < 0.03 and all(b["fillW"] >= win_g["fillW"] - 0.5 for b in others), {"ratio": round(win_ratio, 3), "win": win_g, "others": others[:2]})
            check(R, "나머지 몰 바는 회색·가격 비례", all(("rgb(216, 207, 192)" in b["fillBg"] or b["fillBg"].startswith("none")) and abs(b["fillW"] / b["trackW"] - next(o["price"] for o in magic_os["sorted"] if o["platform"] == b["platform"]) / max_price) < 0.03 for b in others), others[:1])
            check(R, "가장 비싼 몰 바 = 트랙 100%", max(b["fillW"] for b in bar_geom) >= max(b["trackW"] for b in bar_geom) - 1, bar_geom)
            check(R, "바 끝 가격 표시(바 오른쪽 정렬)", all(b["priceRight"] > b["trackRight"] for b in bar_geom) and all(b["trackH"] >= 8 for b in bar_geom), bar_geom[:1])

            cta = mcard.locator(".goBtn")
            cta_txt = re.sub(r"\s+", " ", cta.inner_text()).strip()
            check(R, "금액 표시형 CTA", cta_txt == f"{won(magic_os['winner']['price'])}에 보러 가기 →", cta_txt)
            check(R, "카드에 준비 중 몰 없음(매직캔 4몰 확인)", magic_os["pending"] == [] and mcard.locator(".pendChip").count() == 0)

            # 4-2. 동일 최저가 (하루온) — 파란 '상품가 기준 동일'
            hcard = article_of(page, haruon["model"])
            hcard.scroll_into_view_if_needed()
            page.wait_for_timeout(250)
            htxt = hcard.inner_text()
            hsave = hcard.locator(".floatSave")
            check(R, "하루온 동일가: 사진 배지 파란 '상품가 기준 동일'", hsave.count() == 1 and hsave.get_attribute("data-kind") == "tie" and "상품가 기준 동일" in hsave.inner_text() and "네이버 · 11번가" in hsave.inner_text(), hsave.inner_text().replace("\n", " / "))
            check(R, "하루온 동일 최저가 배지", hcard.locator(".lowBadge").inner_text().strip() == "동일 최저가", hcard.locator(".lowBadge").inner_text())
            check(R, "하루온 동일가 문구(배송비 안내 포함)", "상품가 기준 동일" in htxt and "배송비는 몰별로 달라요" in htxt, htxt[:200])
            check(R, "하루온 '같은 가격이에요' 단정 문구 없음", "같은 가격이에요" not in htxt)
            check(R, "하루온 최저가 바 2개 초록 강조", hcard.locator(".bars .bar.is-win").count() == 2, hcard.locator(".bars .bar.is-win").count())
            check(R, "하루온 최저가 몰 두 곳 표시", "네이버" in hcard.locator(".priceRow").inner_text() and "11번가" in hcard.locator(".priceRow").inner_text(), hcard.locator(".priceRow").inner_text())

            # 4-3. 준비 중 몰 — 한 줄 가로 flex-wrap 칩 (구름이 보완)
            vcard = article_of(page, vivre["model"])
            vcard.scroll_into_view_if_needed()
            page.wait_for_timeout(250)
            pend = vcard.evaluate(
                """(el) => {
                    const row = el.querySelector('.pendRow');
                    const chips = Array.from(el.querySelectorAll('.pendChip')).map(c => { const r = c.getBoundingClientRect(); const clone = c.cloneNode(true); const dot = clone.querySelector('.dot'); if (dot) dot.remove(); return {text: clone.textContent.replace(/\\s+/g, ' ').trim(), top: r.top, h: r.height, w: r.width, left: r.left}; });
                    const st = row ? getComputedStyle(row) : null;
                    const rr = row ? row.getBoundingClientRect() : null;
                    return {display: st ? st.display : null, wrap: st ? st.flexWrap : null, rowH: rr ? rr.height : 0, rowW: rr ? rr.width : 0, chips};
                }"""
            )
            exp_pend = [f"{MALL_LABEL[o['platform']]} {o.get('status_label') or '준비 중'}" for o in vivre_os["pending"]]
            check(R, "비브르 준비 중 칩 2개(사유별 행 아님)", [c["text"] for c in pend["chips"]] == exp_pend, pend["chips"])
            check(R, "준비 중 칩 컨테이너 = 가로 flex-wrap", pend["display"] == "flex" and pend["wrap"] == "wrap", pend)
            check(R, "준비 중 칩이 가로 칩(전체 폭 차지 아님)", all(c["w"] < pend["rowW"] * 0.75 for c in pend["chips"]), pend["chips"])
            if not mobile:
                check(R, "데스크톱 준비 중 칩 한 줄 나란히", abs(pend["chips"][0]["top"] - pend["chips"][1]["top"]) < 1 and pend["rowH"] <= pend["chips"][0]["h"] + 3, pend)
            else:
                check(R, "모바일 준비 중 칩 최대 2줄 컴팩트", pend["rowH"] <= pend["chips"][0]["h"] * 2 + 8, pend)
            check(R, "비브르 비교 바는 확인된 몰 2개만", vcard.locator(".bars .bar").count() == len(vivre_os["sorted"]), vcard.locator(".bars .bar").count())
            check(R, "비브르 절약 배지", "절약" in vcard.locator(".floatSave").inner_text() and vcard.locator(".floatSave").get_attribute("data-save-amount") == str(vivre_os["amount"]), vcard.locator(".floatSave").inner_text().replace("\n", " / "))

            # 4-4. 카드 전체 탭 → 상세 시트 (준비 중 사유·동일 옵션·확인일·배송비)
            vcard.click(position={"x": 30, "y": 60})
            page.wait_for_timeout(500)
            sheet = page.locator("#detailSheet")
            stxt = sheet.inner_text()
            check(R, "카드 탭 → 상세 시트 열림", sheet.is_visible())
            check(R, "상세 시트: 비브르 11번가 구체 사유", "11번가에 V25000 단품 구성이 없어요(부품·거치대 번들만 판매)." in stxt, stxt[:300])
            check(R, "상세 시트: G마켓 준비 중 사유", "G마켓 가격은 다음 확인 때 채워질 예정이에요." in stxt, stxt[:300])
            check(R, "상세 시트: 준비 중 행 배지", sheet.locator('.dRow.is-off[data-pending="true"] .tagPending').count() == 2, sheet.locator('.dRow.is-off[data-pending="true"]').count())
            check(R, "상세 시트: 동일 옵션 기준", "동일 옵션 기준" in stxt and "모델 V25000" in stxt, stxt[:240])
            check(R, "상세 시트: 절약 기준 라벨", "두 번째로 싼 몰 대비" in stxt, stxt[:400])
            check(R, "상세 시트: 배송비·확인일 표시", "무료배송" in stxt and "확인 2026-12-21" in stxt and "배송비 포함" in stxt, stxt[:500])
            check(R, "상세 시트: 이동 전 확인 목록", "이동 전에 한 번만 확인할게요" in stxt and "취소 가능" in stxt and "도착일" in stxt)
            check(R, "상세 시트: '수수료 없음' 미노출", "수수료 없음" not in stxt)
            dmeta_naver = sheet.locator('.dRow[data-platform="naver"] .dMeta').first.inner_text().strip()
            check(R, "상세 네이버 행은 확인일만 표시", bool(re.match(r"^확인 \d{4}-\d{2}-\d{2}$", dmeta_naver)), dmeta_naver)
            check(R, "상세 쿠팡 행 제휴 구분 유지", "제휴" in sheet.locator('.dRow[data-platform="coupang"] .dMeta').first.inner_text(), sheet.locator('.dRow[data-platform="coupang"] .dMeta').first.inner_text())
            page.screenshot(path=f"{OUT}/{label}-detail-vivre.png")
            sheet.locator(".sheetClose").click()
            page.wait_for_timeout(300)

            # 4-5. 이동 시트 + 4몰 딥링크 (매직캔 카드 CTA → 상세 → 몰별 이동)
            mcard.scroll_into_view_if_needed()
            mcard.locator(".goBtn").click()
            page.wait_for_timeout(500)
            gosheet = page.locator("#goSheet")
            check(R, "CTA → 이동 안내 시트 열림", gosheet.is_visible())
            go_txt = gosheet.inner_text()
            check(R, "이동 시트: 제휴 수수료 고지", "제휴 수수료 고지" in go_txt and "구매 가격에는 추가 비용이 없습니다" in go_txt)
            check(R, "이동 시트: 체크리스트·이동 취소", "이동 전에 한 번만 확인할게요" in go_txt and "이동 취소" in go_txt)
            check(R, "이동 시트: '수수료 없음' 미노출", "수수료 없음" not in go_txt)
            page.screenshot(path=f"{OUT}/{label}-go-11st.png")
            gosheet.locator(".sheetClose").click()
            page.wait_for_timeout(300)

            # 4몰 각각의 딥링크 확인 (상세 시트의 '이 몰로 이동' 버튼으로)
            deep = {}
            for plat in PLATFORMS:
                mcard.scroll_into_view_if_needed()
                mcard.click(position={"x": 30, "y": 60})
                page.wait_for_timeout(350)
                row = page.locator(f'#detailSheet .dRow[data-platform="{plat}"]')
                if row.locator(".dPickBtn").count() == 0:
                    deep[plat] = {"error": "이 몰로 이동 버튼 없음"}
                    page.locator("#detailSheet .sheetClose").click()
                    page.wait_for_timeout(200)
                    continue
                row.locator(".dPickBtn").click()
                page.wait_for_timeout(400)
                link = page.locator("#goLink")
                href = link.get_attribute("href") or ""
                aff = link.get_attribute("data-affiliate")
                rel = link.get_attribute("rel") or ""
                txt = page.locator("#goSheet").inner_text()
                deep[plat] = {"href": href, "affiliate": aff, "rel": rel, "text": txt}
                page.locator("#goSheet .sheetClose").click()
                page.wait_for_timeout(250)

            for o in magic["offers"]:
                plat = o["platform"]
                dd = deep.get(plat, {})
                href = dd.get("href", "")
                if o["kind"] == "coupang":
                    check(R, "딥링크 쿠팡(link.coupang.com·파트너스)", href.startswith("https://link.coupang.com/") and "lptag=AF3372225" in href and dd.get("affiliate") == "true" and "sponsored" in dd.get("rel", "") and "쿠팡 파트너스 활동의 일환으로" in dd.get("text", ""), href[:90])
                elif o["kind"] == "linkprice":
                    exp = lp_url(data, o)
                    check(R, f"딥링크 {MALL_LABEL[plat]}(링크프라이스 m={o['merchant']}·a={data['linkprice']['affiliate_code']})", href == exp and "sponsored" in dd.get("rel", "") and dd.get("affiliate") == "true", href[:140])
                elif o["kind"] == "direct":
                    check(R, "딥링크 네이버(제휴 아님·가격 확인용)", href == o["url"] and dd.get("affiliate") == "false" and "sponsored" not in dd.get("rel", "") and "제휴 링크 아님 (가격 확인용)" in dd.get("text", ""), href[:100])

            # 4-6. TOP 3 카드 탭 → 상세 / 관심 버튼 / 키보드 / 빈 카테고리
            page.evaluate("window.scrollTo({top: 0, behavior: 'instant'})")
            page.wait_for_timeout(250)
            page.locator("#topTrack .hs").first.click()
            page.wait_for_timeout(450)
            check(R, "TOP 3 카드 탭 → 상세 시트", page.locator("#detailSheet").is_visible() and top3_exp[0][0]["model"] in page.locator("#detailSheet").inner_text(), page.locator("#detailSheet").inner_text()[:120])
            page.locator("#detailSheet .sheetClose").click()
            page.wait_for_timeout(300)

            page.evaluate("() => { document.documentElement.style.scrollBehavior = 'auto'; }")
            mcard.scroll_into_view_if_needed()
            page.wait_for_timeout(250)
            before_w = int(page.locator("#watchCount").inner_text().strip())
            mcard.locator(".watchBtn").click()
            page.wait_for_timeout(350)
            check(R, "관심 버튼: 카드 상세 안 열고 카운트 증가", page.locator("#detailSheet").is_hidden() and int(page.locator("#watchCount").inner_text().strip()) == before_w + 1 and article_of(page, magic["model"]).locator(".watchBtn").get_attribute("aria-pressed") == "true", page.locator("#watchCount").inner_text())
            article_of(page, magic["model"]).locator(".watchBtn").click()
            page.wait_for_timeout(350)
            check(R, "관심 버튼 해제", int(page.locator("#watchCount").inner_text().strip()) == before_w)
            article_of(page, magic["model"]).locator(".cardBody .model").click()
            page.wait_for_timeout(400)
            check(R, "카드 우측 본문 클릭도 상세 열림", page.locator("#detailSheet").is_visible())
            page.locator("#detailSheet .sheetClose").click()
            page.wait_for_timeout(300)

            page.locator("#cards .card").first.focus()
            page.keyboard.press("Enter")
            page.wait_for_timeout(400)
            check(R, "키보드 Enter로 카드 상세 열림", page.locator("#detailSheet").is_visible())
            page.keyboard.press("Escape")
            page.wait_for_timeout(300)

            zero_idx = [i for i, c in enumerate(cats) if c["key"] == "beauty"]
            if zero_idx:
                page.locator("#catChips .catChip").nth(zero_idx[0]).click()
                page.wait_for_timeout(350)
                check(R, "상품 없는 카테고리 안내", page.locator("#emptyFilter").is_visible() and "준비하고 있어요" in page.locator("#emptyTitle").inner_text(), page.locator("#emptyTitle").inner_text())
                page.locator("#resetFilter").click()
                page.wait_for_timeout(350)
                check(R, "전체 상품 보기로 복귀", page.locator("#cards .card").count() == 24)
                more = page.locator("#moreBtn")
                if more.is_visible():
                    more.click()
                    page.wait_for_timeout(450)

            # ── 5. 검색·필터·정렬 ────────────────────────────────
            page.locator("#searchInput").fill("매직캔")
            page.wait_for_timeout(400)
            check(R, "검색 '매직캔' 결과 1개", page.locator("#cards .card").count() == 1, page.locator("#cards .card").count())
            page.locator("#searchInput").fill("존재하지않는상품xyz")
            page.wait_for_timeout(350)
            check(R, "검색 결과 없음 안내", "검색 결과가 없어요" in page.locator("#emptyTitle").inner_text(), page.locator("#emptyTitle").inner_text())
            page.locator("#searchInput").fill("")
            page.wait_for_timeout(350)
            check(R, "검색 비우면 카드 복귀(24개)", page.locator("#cards .card").count() == 24, page.locator("#cards .card").count())

            # ── 6. 고정 검색창 (스크롤 후 상단 고정) ────────────────
            page.evaluate("window.scrollTo({top: 2600, behavior: 'instant'})")
            page.wait_for_timeout(500)
            sticky = page.evaluate("() => { const r = document.querySelector('.searchRow').getBoundingClientRect(); return {top: r.top, h: r.height}; }")
            check(R, "검색창 스크롤 고정", -2 <= sticky["top"] <= 12, sticky)
            page.screenshot(path=f"{OUT}/{label}-sticky-search.png")
            page.evaluate("window.scrollTo({top: 0, behavior: 'instant'})")
            page.wait_for_timeout(200)

            # ── 7. 하단 고정 CTA 1개 + 가림 방지 여백 ───────────────
            cta_info = page.evaluate(
                """() => { const bar = document.getElementById('stickyBar'); const st = getComputedStyle(bar);
                    const btns = Array.from(document.querySelectorAll('.stickyBar button, .stickyBar a'));
                    return {display: st.display, position: st.position, btns: btns.map(b => b.textContent.trim()), count: btns.length,
                            pb: parseFloat(getComputedStyle(document.body).paddingBottom), h: bar.getBoundingClientRect().height,
                            fixedCtas: Array.from(document.querySelectorAll('button,a')).filter(b => { const s = getComputedStyle(b); return s.position === 'fixed' && b.getBoundingClientRect().width > 0; }).length}; }"""
            )
            check(R, "하단 고정 CTA 1개('이 상품 찾아줘요')", cta_info["count"] == 1 and cta_info["btns"] == ["이 상품 찾아줘요"] and cta_info["fixedCtas"] <= 1, cta_info)
            if mobile:
                check(R, "모바일 하단 고정 CTA 표시(fixed)", cta_info["display"] != "none" and cta_info["position"] == "fixed", cta_info)
                check(R, "본문 하단 여백 충분(고정 CTA 높이 이상)", cta_info["pb"] >= cta_info["h"], cta_info)
                page.evaluate("window.scrollTo({top: document.documentElement.scrollHeight, behavior: 'instant'})")
                page.wait_for_timeout(400)
                bot = page.evaluate(
                    """() => { const m = document.querySelector('.footMeta').getBoundingClientRect(); const bar = document.getElementById('stickyBar').getBoundingClientRect();
                        return {footMetaBottom: m.bottom, barTop: bar.top, vh: window.innerHeight}; }"""
                )
                check(R, "맨 아래 내용이 고정 CTA에 가리지 않음", bot["footMetaBottom"] <= bot["barTop"] + 1, bot)
            else:
                check(R, "데스크톱은 하단 고정 CTA 숨김(카드 가림 없음)", cta_info["display"] == "none", cta_info)

            # ── 8. 이미지·넘침·문구 제약 · 오류 ───────────────────
            page.evaluate("() => { document.documentElement.style.scrollBehavior = 'auto'; window.scrollTo(0, 0); }")
            page.wait_for_timeout(300)
            page.screenshot(path=f"{OUT}/{label}-home.png")
            mcard.scroll_into_view_if_needed()
            page.wait_for_timeout(300)
            page.screenshot(path=f"{OUT}/{label}-card-magiccan.png")
            vcard.scroll_into_view_if_needed()
            page.wait_for_timeout(300)
            page.screenshot(path=f"{OUT}/{label}-card-vivre.png")
            hcard.scroll_into_view_if_needed()
            page.wait_for_timeout(300)
            page.screenshot(path=f"{OUT}/{label}-card-haruon.png")
            page.screenshot(path=f"{OUT}/{label}-full.png", full_page=True)

            ov = page.evaluate("() => ({sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth})")
            check(R, "가로 넘침 없음", ov["sw"] <= ov["cw"], ov)
            broken = visible_broken_images(page)
            check(R, "이미지 깨짐 0", len(broken) == 0, broken[:3])

            body_text = page.locator("body").inner_text()
            for ph in FORBIDDEN:
                check(R, f"화면 전체 '{ph}' 0건", ph not in body_text, [ln for ln in body_text.splitlines() if ph in ln][:2])
            check(R, "화면 전체 '두 번째로 싼 몰 대비' 표기", "두 번째로 싼 몰 대비" in body_text)

            check(R, "콘솔 오류 0", len(errs["console"]) == 0, errs["console"][:2])
            check(R, "pageerror 0", len(errs["pageerror"]) == 0, errs["pageerror"][:2])
            check(R, "요청 실패 0", len(errs["requestfailed"]) == 0, errs["requestfailed"][:2])
            check(R, "HTTP 4xx/5xx 0", len(errs["http4xx5xx"]) == 0, errs["http4xx5xx"][:2])

            passed = sum(1 for x in R if x["ok"])
            failed = [x for x in R if not x["ok"]]
            print(f"===== {label}: {passed}/{len(R)} OK, {len(failed)} FAIL =====")
            for x in failed:
                print("  FAIL:", x["name"], "|", x["extra"])
            print("  errors:", {k: len(v) for k, v in errs.items()})
            report[label] = {"checks": R, "errors": errs}
            ctx.close()

        # ── 다크 모드 간이 검증 ────────────────────────────────
        for label, vp, mobile in [("dark-desktop", {"width": 1280, "height": 900}, False), ("dark-mobile", {"width": 390, "height": 844}, True)]:
            ctx = browser.new_context(viewport=vp, is_mobile=mobile, has_touch=mobile, device_scale_factor=2 if mobile else 1, locale="ko-KR", timezone_id="Asia/Seoul", color_scheme="dark")
            page = ctx.new_page()
            derrs = {"console": [], "pageerror": []}
            page.on("console", lambda m, e=derrs: e["console"].append(m.text) if m.type == "error" else None)
            page.on("pageerror", lambda ex, e=derrs: e["pageerror"].append(str(ex)))
            page.goto(URL, wait_until="networkidle", timeout=60000)
            page.wait_for_selector("#cards .card", timeout=20000)
            page.wait_for_timeout(500)
            page.evaluate("document.documentElement.style.scrollBehavior='auto'")
            D = []
            bg = page.evaluate("() => getComputedStyle(document.body).backgroundColor")
            price_col = page.evaluate("() => getComputedStyle(document.querySelector('.verdictPrice')).color")
            check(D, f"{label}: 다크 배경 적용", bg == "rgb(23, 19, 15)", bg)
            check(D, f"{label}: 최저가 숫자 밝은 색", price_col == "rgb(246, 248, 251)", price_col)
            check(D, f"{label}: TOP 3 표시", page.locator("#topTrack .hs").count() == 3)
            covd = page.evaluate(
                """() => {
                    const fig = document.querySelector('.heroCover'); const img = document.querySelector('.heroCoverImg');
                    if (!fig || !img) return null;
                    const st = getComputedStyle(fig); const r = fig.getBoundingClientRect();
                    return {src: img.currentSrc || img.src, complete: img.complete, nw: img.naturalWidth, h: r.height, radius: parseFloat(st.borderTopLeftRadius), shadow: st.boxShadow, panelBg: getComputedStyle(document.querySelector('.heroPanel')).backgroundColor};
                }"""
            )
            check(D, f"{label}: 다크 히어로 커버 로드·그림자", bool(covd) and covd["complete"] and covd["nw"] == 1200 and "hero-cover-v3.webp" in covd["src"] and covd["shadow"] not in ("", "none") and covd["radius"] >= 14, covd)
            if not mobile:
                check(D, f"{label}: 다크 히어로 카드 배경(다크 카드 톤)", bool(covd) and covd["panelBg"] == "rgb(33, 27, 21)", covd and covd["panelBg"])
            ov = page.evaluate("() => document.documentElement.scrollWidth - document.documentElement.clientWidth")
            check(D, f"{label}: 가로 넘침 없음", ov <= 0, ov)
            check(D, f"{label}: 콘솔·pageerror 0", len(derrs["console"]) == 0 and len(derrs["pageerror"]) == 0, derrs)
            page.screenshot(path=f"{OUT}/{label}-home.png")
            passed = sum(1 for x in D if x["ok"])
            failed = [x for x in D if not x["ok"]]
            print(f"===== {label}: {passed}/{len(D)} OK, {len(failed)} FAIL =====")
            for x in failed:
                print("  FAIL:", x["name"], "|", x["extra"])
            report[label] = {"checks": D, "errors": derrs}
            ctx.close()
        browser.close()

    with open(os.path.join(OUT, "verify-report.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=1)
    return 0 if all(c["ok"] for r in report.values() for c in r["checks"]) else 1


if __name__ == "__main__":
    sys.exit(run())
