#!/usr/bin/env python3
"""소소햄 가격비교 UI 리뉴얼 검증 — 로컬(file/http) 또는 라이브 공용.

사용: python3 tests/test_ui_renewal.py [URL] [OUT_DIR]
"""
import json
import os
import re
import sys
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8765/"
OUT = os.path.abspath(sys.argv[2] if len(sys.argv) > 2 else "scratch/pcp-ui-renewal/shots")
os.makedirs(OUT, exist_ok=True)

# 라이브 데이터 기준(동적으로 다시 계산하므로 이름·사유만 확인)
PENDING_SAMPLES = [
    ("비브르 V25000", "11번가", "11번가에 V25000 단품 구성이 없어요"),
    ("에이서 HDMI 2.1 케이블 2m", "11번가", "11번가에 에이서 HDMI 2.1 2m 국내 상품이 없어요"),
    ("키친타월", None, None),
]


def check(results, name, cond, extra=""):
    results.append({"name": name, "ok": bool(cond), "extra": str(extra)[:300]})
    return bool(cond)


def article_of(page, name):
    return page.locator("article.card", has=page.locator("h2.model", has_text=name)).first


def run():
    report = {}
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
            page.wait_for_timeout(500)

            R = []
            check(R, "브랜드명 표시", page.locator("#brandName").inner_text().strip() == "소소햄이 추천하는 가격비교", page.locator("#brandName").inner_text())
            check(R, "히어로 문구 '같은 상품이면 최저가부터'", "같은 상품이면 최저가부터" in page.locator("header.hero .lede").inner_text(), page.locator("header.hero .lede").inner_text())
            check(R, "히어로 사실 칩", bool(re.search(r"최대 [\d,]+원 절약", page.locator("#heroFact").inner_text())), page.locator("#heroFact").inner_text())
            hero_stats = page.locator(".heroStats .heroStat")
            hs_texts = [hero_stats.nth(i).inner_text() for i in range(hero_stats.count())]
            check(R, "히어로 통계 카드 3개", hero_stats.count() == 3 and bool(re.search(r"30개", hs_texts[0])) and "4개 몰" in hs_texts[1] and "매일" in hs_texts[2], hs_texts)
            check(R, "히어로 통계 카드(라벨)", "비교 상품" in hs_texts[0] and "가격 비교" in hs_texts[1] and "가격 확인" in hs_texts[2], hs_texts)
            check(R, "검색창 표시", page.locator("#searchInput").is_visible())

            # summary
            check(R, "요약 최대 절약 표시", page.locator("#maxSaving").inner_text().endswith("원"), page.locator("#maxSaving").inner_text())
            check(R, "가격 기준 안내에 11번가 포함", "11번가" in page.locator("#basisNote").inner_text(), page.locator("#basisNote").inner_text())

            # load all 30
            more = page.locator("#moreBtn")
            if more.is_visible():
                more.click()
                page.wait_for_timeout(400)
            check(R, "상품 카드 30개", page.locator("#cards .card").count() == 30, page.locator("#cards .card").count())
            all_cards_text = page.locator("#cards").inner_text()
            check(R, "'수수료 없음' 문구 미노출(전체 카드)", "수수료 없음" not in all_cards_text, [ln for ln in all_cards_text.splitlines() if "수수료 없음" in ln][:3])

            # save badge enlarged — compare font size and box size
            banner = article_of(page, "매직캔 정품리필봉투 280그린 280R10G")
            badge = banner.locator(".saveBadge").first
            check(R, "매직캔 절약 배지 존재", badge.count() == 1 and "절약" in badge.inner_text(), badge.inner_text() if badge.count() else "")
            btxt = badge.inner_text() if badge.count() else ""
            check(R, "절약 배지 금액·% 표기", bool(re.search(r"[\d,]+원\s*절약", btxt)) and "% 절약" in btxt, btxt)
            check(R, "절약 배지 라벨(두 번째로 싼 몰 대비) 일치", "두 번째로 싼 몰 대비" in btxt and "가장 비싼 몰 대비" not in btxt, btxt)
            check(R, "절약 금액 계산=두 번째로 싼 몰 차이(1,100원)", badge.get_attribute("data-save-basis") == "runner-up" and badge.get_attribute("data-save-amount") == "1100" and "1,100원" in btxt, badge.get_attribute("data-save-amount"))
            thumb_save = banner.locator(".cardMedia .thumbSave")
            check(R, "썸네일 위 절약 배지", thumb_save.count() == 1 and thumb_save.inner_text().strip() == "1,100원 절약", thumb_save.inner_text() if thumb_save.count() else "")
            chips = banner.locator(".mallChips .mallChip")
            chip_texts = [chips.nth(i).inner_text().strip() for i in range(chips.count())]
            check(R, "몰별 가격 칩 4개", chips.count() == 4 and "쿠팡 22,000원" in chip_texts and "G마켓 19,800원" in chip_texts and "네이버 22,000원" in chip_texts and "11번가 18,700원" in chip_texts, chip_texts)
            best_chip = banner.locator(".mallChips .mallChip.is-best")
            check(R, "몰별 가격 칩 최저가 강조", best_chip.count() == 1 and best_chip.inner_text().strip() == "11번가 18,700원", best_chip.inner_text() if best_chip.count() else "" )
            metrics = page.evaluate(
                """() => {
                  const b = document.querySelector('article.card .saveBadge .saveMain b');
                  const v = document.querySelector('article.card .verdictPrice');
                  const badge = document.querySelector('article.card .saveBadge');
                  const cs = getComputedStyle(b); const vs = getComputedStyle(v);
                  const r = badge.getBoundingClientRect();
                  return {saveFont: parseFloat(cs.fontSize), priceFont: parseFloat(vs.fontSize), badgeW: r.width, badgeH: r.height,
                          bg: getComputedStyle(badge).backgroundColor, weight: cs.fontWeight,
                          cardW: badge.closest('.card').getBoundingClientRect().width};
                }"""
            )
            check(R, "절약 금액 글자 28px 이상", metrics["saveFont"] >= 28, metrics)
            check(R, "절약 배지가 카드 폭 대부분 차지", metrics["badgeW"] >= metrics["cardW"] * 0.8, metrics)
            check(R, "절약 금액이 최저가 글자보다 큼", metrics["saveFont"] >= metrics["priceFont"], metrics)

            # 동일 옵션 배지
            check(R, "동일 옵션 배지(매직캔)", "동일 옵션" in banner.inner_text(), banner.inner_text()[:200])
            # 4 malls in card incl pending
            check(R, "매직캔 카드 몰별 4행", banner.locator(".miniTable .mRow").count() == 4, banner.locator(".miniTable .mRow").count())
            naver_meta = banner.locator('.mRow[data-platform="naver"] .mMeta').inner_text().strip()
            check(R, "카드 네이버 행은 확인일만 표시", bool(re.match(r"^확인 \d{4}-\d{2}-\d{2}$", naver_meta)), naver_meta)
            check(R, "제휴 몰 행 제휴 구분 유지(쿠팡)", "제휴" in banner.locator('.mRow[data-platform="coupang"] .mMeta').inner_text(), banner.locator('.mRow[data-platform="coupang"] .mMeta').inner_text())
            # CTA 금액 표시형
            cta = banner.locator("[data-go-best]").first
            check(R, "CTA 금액 표시형", bool(re.search(r"[\d,]+원에 보러 가기", cta.inner_text())), cta.inner_text())

            # 동일 최저가 (하루온) — 상품가만 같고 배송비가 다르므로 '상품가 기준 동일'로 표기
            haru = article_of(page, "하루온 붙이는 핫팩 50g 10개입")
            htxt = haru.inner_text()
            check(R, "하루온 동일 최저가 배지", "동일 최저가" in htxt, htxt[:200])
            check(R, "하루온 동일 최저가 문구(상품가 기준·배송비 안내)", "상품가 기준 동일" in htxt and "네이버 · 11번가 상품가가 같아요" in htxt and "배송비는 몰별로 달라요" in htxt, htxt[:300])
            check(R, "하루온 '같은 가격이에요' 단정 문구 없음", "같은 가격이에요" not in htxt, htxt[:300])
            check(R, "하루온 saving 배지 is-tie", haru.locator(".saveBadge.is-tie").count() == 1)
            haru_thumb = haru.locator(".cardMedia .thumbSave")
            check(R, "하루온 썸네일 배지(상품가 동일)", haru_thumb.count() == 1 and haru_thumb.inner_text().strip() == "상품가 동일" and haru.locator(".thumbSave.is-tie").count() == 1, haru_thumb.inner_text() if haru_thumb.count() else "")
            check(R, "하루온 몰별 가격 칩에 배송 조건 행 유지", "배송비 별도" in htxt and "배송비 2,500원" in htxt, htxt[:400])

            # pending rows in card (준비 중 사유)
            vivre = article_of(page, "비브르 V25000")
            vtxt = vivre.inner_text()
            check(R, "카드에 준비 중 사유 노출(비브르)", "11번가에 V25000 단품 구성이 없어요" in vtxt, vtxt[:400])
            check(R, "카드 pending 행 존재", vivre.locator('.mRow.is-off[data-pending="true"]').count() == 2, vivre.locator('.mRow.is-off[data-pending="true"]').count())
            vivre_chips = vivre.locator(".mallChips .mallChip")
            vchip_texts = [vivre_chips.nth(i).inner_text().strip() for i in range(vivre_chips.count())]
            check(R, "비브르 몰별 가격 칩(준비 중 포함 4개)", vivre_chips.count() == 4 and "G마켓 준비 중" in vchip_texts and "11번가 준비 중" in vchip_texts and "네이버 139,000원" in vchip_texts, vchip_texts)
            check(R, "비브르 썸네일 절약 배지", vivre.locator(".cardMedia .thumbSave").count() == 1 and "절약" in vivre.locator(".cardMedia .thumbSave").inner_text(), vivre.locator(".cardMedia .thumbSave").inner_text() if vivre.locator(".cardMedia .thumbSave").count() else "")

            # 상세 시트 pending reason (specific)
            vivre.locator("button", has_text="상세 보기").first.click()
            page.wait_for_timeout(450)
            sheet = page.locator("#detailSheet")
            stxt = sheet.inner_text()
            check(R, "상세 시트 열림", sheet.is_visible())
            check(R, "상세 시트 구체 사유(비브르·11번가)", "11번가에 V25000 단품 구성이 없어요(부품·거치대 번들만 판매)." in stxt, stxt[:500])
            check(R, "상세 시트 pending 행에 준비 중 배지", sheet.locator('.dRow.is-off[data-pending="true"] .tagPending').count() >= 1)
            check(R, "상세 시트 동일 옵션 기준 줄", "동일 옵션 기준" in stxt, stxt[:300])
            check(R, "상세 시트 절약 기준 라벨", "두 번째로 싼 몰 대비" in stxt, stxt[:400])
            check(R, "'수수료 없음' 문구 미노출(상세 시트)", "수수료 없음" not in stxt, [ln for ln in stxt.splitlines() if "수수료 없음" in ln][:3])
            dmeta_naver = sheet.locator('.dRow[data-platform="naver"] .dMeta').first.inner_text().strip()
            check(R, "상세 네이버 행은 확인일만 표시", bool(re.match(r"^확인 \d{4}-\d{2}-\d{2}$", dmeta_naver)), dmeta_naver)
            check(R, "상세 시트 이동 전 확인 목록", "이동 전에 한 번만 확인할게요" in stxt and "취소 가능" in stxt and "도착일" in stxt)
            page.screenshot(path=f"{OUT}/{label}-detail-vivre.png")
            # 상세 시트를 준비 중 행까지 스크롤해 사유 노출 확인
            try:
                sheet.locator(".dRows .dRow.is-off").last.scroll_into_view_if_needed()
                page.wait_for_timeout(200)
                page.screenshot(path=f"{OUT}/{label}-detail-vivre-pending.png")
            except Exception as exc:
                R.append({"name": "상세 시트 pending 스크롤", "ok": False, "extra": repr(exc)[:200]})
            sheet.locator(".sheetClose").click()
            page.wait_for_timeout(300)

            # 하루온 상세 시트 — 동일 최저가도 '상품가 기준 동일'로 표시
            haru.locator("button", has_text="상세 보기").first.click()
            page.wait_for_timeout(450)
            hsheet_txt = page.locator("#detailSheet").inner_text()
            check(R, "하루온 상세 시트 상품가 기준 동일", "상품가 기준 동일" in hsheet_txt and "같은 가격이에요" not in hsheet_txt, hsheet_txt[:400])
            check(R, "하루온 상세 시트 동일가 행 배지", page.locator("#detailSheet .dRow.is-win .tagFresh").first.inner_text().strip() == "상품가 동일", page.locator("#detailSheet .dRow.is-win").first.inner_text()[:200])
            page.locator("#detailSheet .sheetClose").click()
            page.wait_for_timeout(300)
            # go sheet + 11st deep link
            a = article_of(page, "매직캔 정품리필봉투 280그린 280R10G")
            btn = a.locator("button[aria-label^='11번가 18,700원']").first
            btn.scroll_into_view_if_needed()
            btn.click()
            page.wait_for_timeout(500)
            link = page.locator("#goLink")
            href = link.get_attribute("href") or ""
            check(R, "11번가 딥링크 파라미터", "m=11st" in href and "a=A100712343" in href and "tu=" in href, href[:220])
            check(R, "11번가 수수료 고지", "제휴 수수료 고지" in page.locator("#goSheet").inner_text())
            check(R, "'수수료 없음' 문구 미노출(이동 시트)", "수수료 없음" not in page.locator("#goSheet").inner_text(), page.locator("#goSheet").inner_text()[:300])
            check(R, "이동 시트 체크리스트", "이동 전에 한 번만 확인할게요" in page.locator("#goSheet").inner_text() and "이동 취소" in page.locator("#goSheet").inner_text())
            page.screenshot(path=f"{OUT}/{label}-go-11st.png")
            page.locator("#goSheet .sheetClose").click()
            page.wait_for_timeout(300)

            # search filter
            page.locator("#searchInput").fill("매직캔")
            page.wait_for_timeout(400)
            check(R, "검색 '매직캔' 결과 1개", page.locator("#cards .card").count() == 1, page.locator("#cards .card").count())
            page.locator("#searchInput").fill("존재하지않는상품xyz")
            page.wait_for_timeout(300)
            check(R, "검색 결과 없음 안내", "검색 결과가 없어요" in page.locator("#emptyTitle").inner_text(), page.locator("#emptyTitle").inner_text())
            page.locator("#searchInput").fill("")
            page.wait_for_timeout(300)
            check(R, "검색 비우면 카드 복귀", page.locator("#cards .card").count() == 24, page.locator("#cards .card").count())

            # sticky search row while scrolled
            page.evaluate("window.scrollTo({top: 2200, behavior: 'instant'})")
            page.wait_for_timeout(500)
            sticky = page.evaluate("() => { const r = document.querySelector('.searchRow').getBoundingClientRect(); return {top: r.top, h: r.height}; }")
            check(R, "검색창 스크롤 고정", -2 <= sticky["top"] <= 12, sticky)
            page.screenshot(path=f"{OUT}/{label}-sticky-search.png")
            page.evaluate("window.scrollTo({top: 0, behavior: 'instant'})")
            page.wait_for_timeout(200)

            # horizontal overflow
            ov = page.evaluate("() => ({sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth})")
            check(R, "가로 넘침 없음", ov["sw"] <= ov["cw"], ov)

            # screenshots main
            page.evaluate("window.scrollTo(0,0)")
            page.wait_for_timeout(300)
            page.screenshot(path=f"{OUT}/{label}-home.png")
            banner.scroll_into_view_if_needed()
            page.wait_for_timeout(200)
            page.screenshot(path=f"{OUT}/{label}-card-magiccan.png")
            vivre.scroll_into_view_if_needed()
            page.wait_for_timeout(200)
            page.screenshot(path=f"{OUT}/{label}-card-vivre.png")
            page.screenshot(path=f"{OUT}/{label}-full.png", full_page=True)

            # errors
            body_text = page.locator("body").inner_text()
            check(R, "화면 전체 '수수료 없음' 0건", "수수료 없음" not in body_text, [ln for ln in body_text.splitlines() if "수수료 없음" in ln][:3])
            check(R, "화면 전체 '가장 비싼 몰 대비' 0건", "가장 비싼 몰 대비" not in body_text, [ln for ln in body_text.splitlines() if "가장 비싼 몰 대비" in ln][:3])
            check(R, "화면 전체 '같은 가격이에요' 0건", "같은 가격이에요" not in body_text, [ln for ln in body_text.splitlines() if "같은 가격이에요" in ln][:3])
            check(R, "콘솔 오류 0", len(errs["console"]) == 0, errs["console"][:2])
            check(R, "pageerror 0", len(errs["pageerror"]) == 0, errs["pageerror"][:2])
            check(R, "요청 실패 0", len(errs["requestfailed"]) == 0, errs["requestfailed"][:2])
            check(R, "HTTP 4xx/5xx 0", len(errs["http4xx5xx"]) == 0, errs["http4xx5xx"][:2])

            passed = sum(1 for x in R if x["ok"])
            failed = [x for x in R if not x["ok"]]
            print(f"===== {label}: {passed}/{len(R)} OK, {len(failed)} FAIL =====")
            for x in failed:
                print("  FAIL:", x["name"], "|", x["extra"])
            print("  metrics:", metrics)
            print("  errors:", {k: len(v) for k, v in errs.items()})
            report[label] = {"checks": R, "metrics": metrics, "errors": errs}
            ctx.close()
        browser.close()
    with open(os.path.join(OUT, "verify-report.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=1)
    return 0 if all(c["ok"] for r in report.values() for c in r["checks"]) else 1


if __name__ == "__main__":
    sys.exit(run())
