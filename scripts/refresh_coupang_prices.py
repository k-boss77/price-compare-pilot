#!/usr/bin/env python3
"""소소햄이 추천하는 가격비교 — 쿠팡 하루 3회(08·13·19시 KST) 자동 갱신 스크립트 (data/compare.json v2)

GitHub Actions `.github/workflows/refresh-coupang.yml` 에서 하루 3회(08:00 · 13:00 · 19:00 KST)
실행되어, `data/compare.json` 의 각 상품 offers 중 쿠팡(kind=coupang / platform=coupang)
offer 의 가격·배송조건·확인 시각·최저가 요약만 갱신한다.

원칙
  - 쿠팡 파트너스 Search API 사용 (CEA HMAC-SHA256 서명).
      환경변수 COUPANG_ACCESS_KEY / COUPANG_SECRET_KEY (GitHub Actions Repository Secrets)
      * 모든 Search API 호출에 subId=pricepilot(채널 아이디)을 넣고, 저장하는 딥링크 URL 에도
        subid=pricepilot 을 보장한다(with_subid).
      * 금고의 쿠팡 파트너스 키(COUPANG_PARTNERS_ACCESS_KEY / COUPANG_PARTNERS_SECRET_KEY)를
        같은 값으로 등록해 쓴다. 키 값은 어떤 로그·파일에 도 남기지 않는다.
  - 대상 offer: offers[] 중 `kind == "coupang"` 또는 `platform == "coupang"`.
      검색어 = offer.coupang_query → offer.query → item.coupang_query → item.model 우선순위.
  - 매칭 (2026-12-24 강화): 기존 offer.product_id 와 같은 productId 이면서, offer.vendor_item_id 와
      vendorItemId 가 정확히 같은 판매 항목만 갱신한다(오탐·다른 옵션 오선택 방지).
      * offer.vendor_item_id 가 없으면 기존 offer.url 의 vendorItemId 를 쓴다.
      * 그 vendorItemId 가 이번 검색 응답(상위 10건)에 없으면 **다른 옵션·다른 판매처·최근접 가격으로
        폴백하지 않고** 기존 가격·URL 을 그대로 보존한다(reason=vendor_item_not_found).
      * vendor_item_id 도 url 의 vendorItemId 도 없으면 갱신하지 않고 보존한다(reason=no_vendor_item_id).
      * 쿠팡 파트너스 검색은 같은 검색어에도 상위 10건의 다른 부분집합을 돌려줄 때가 있어(단품 옵션이
        한 호출엔 있고 다음 호출엔 묶음만 보이는 식), 고정 상품·옵션이 안 보이면 **같은 검색어로
        최대 SEARCH_ATTEMPTS(3)회까지** 다시 조회한다. 재시도에서도 같은 product_id + 같은 vendorItemId
        1건만 쓰는 규칙은 그대로다(다른 옵션·최근접 가격 폴백은 계속 금지).
  - 성공 시 갱신 필드(offer):
      price, shipping, checked_at(YYYY-MM-DD KST), updated_at(ISO 8601 KST),
      previous_price(이번 갱신 직전 가격), prev_price(동일 값 · 기존 필드 호환),
      price_change, change_pct, url(파트너스 딥링크), product_name,
      is_rocket, is_free_shipping, status("ok")/status_label("정상"), age_days(0), deal_alert
  - 실패(키 없음 · API 오류 · product_id 없음 · 고정 vendorItemId 없음)한 offer 는 **기존 값을 그대로 보존**한다.
      status·price·checked_at 등 아무것도 바꾸지 않는다.
  - 상품 요약 재계산(item): cheaper, cheaper_platform, cheaper_price, cheaper_amount,
      savings_pct, best_price / best_mall(최저가 별칭), price_drop, price_change, deal_alert, updated_at
  - 변경(성공한 갱신이 하나라도 있으면) 시에만 파일을 저장한다. 실패만 있었으면 파일을 건드리지 않는다.
  - G마켓·네이버·11번가 등 다른 몰 offer 는 손대지 않는다.

실행 예
  COUPANG_ACCESS_KEY=... COUPANG_SECRET_KEY=... python3 scripts/refresh_coupang_prices.py
  python3 scripts/refresh_coupang_prices.py --data data/compare.json --dry-run

종료 코드
  0  갱신 성공(변경 저장 또는 변경 없음)
  1  키 없음 · 쿠팡 offer 전부 실패(파일 미변경)
"""
import argparse
import copy
import hashlib
import hmac
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

KST = timezone(timedelta(hours=9))
API_DOMAIN = "https://api-gateway.coupang.com"
SEARCH_PATH = "/v2/providers/affiliate_open_api/apis/openapi/v1/products/search"
TIMEOUT_SEC = 25
LIMIT = 10
SUB_ID = "pricepilot"    # 쿠팡 파트너스 채널 아이디(소소햄 가격비교 전용) — Search API·딥링크 URL 에 붙인다
SLEEP_SEC = 1.2          # 호출 간 간격(분당 50회 제한 대비)
SEARCH_ATTEMPTS = 3      # 고정 상품/옵션이 검색 응답 10건에 빠졌을 때 같은 검색어로 다시 조회하는 최대 횟수
DEAL_ALERT_PCT = -15.0   # 하락률이 이 값 이하이면 데일리 딜 후보(deal_alert=True)
STATUS_LABEL = {
    "ok": "정상",
    "recheck": "재확인 필요",
    "expired": "가격 미확인",
    "changed": "상품 변경 · 재확인",
    "pending": "승인 대기",
    "untracked": "가격 미등록",
}


class CoupangError(RuntimeError):
    pass


def now_kst():
    return datetime.now(KST)


def make_authorization(method, path_with_query, access_key, secret_key):
    path, _, query = path_with_query.partition("?")
    now = time.gmtime()
    signed_date = time.strftime("%y%m%d", now) + "T" + time.strftime("%H%M%S", now) + "Z"
    message = signed_date + method + path + query
    signature = hmac.new(secret_key.encode("utf-8"), message.encode("utf-8"), hashlib.sha256).hexdigest()
    return (
        f"CEA algorithm=HmacSHA256, access-key={access_key}, "
        f"signed-date={signed_date}, signature={signature}"
    )


def with_subid(url, sub_id=SUB_ID):
    """쿠팡 파트너스 링크(link.coupang.com)의 subid 를 채널 아이디로 보장한다.

    - subid 가 없으면 붙이고, 다른 값이면 채널 아이디로 바꾼다.
    - 쿠팡 파트너스 링크가 아니면 그대로 둔다.
    """
    if not url or "link.coupang.com" not in str(url):
        return url
    m = re.search(r"([?&])subid=[^&]*", url)
    if m:
        return url[:m.start()] + f"{m.group(1)}subid={sub_id}" + url[m.end():]
    # 쿠팡 API 가 만드는 링크와 같은 모양(lptag 바로 뒤)으로 넣는다.
    lt = re.search(r"([?&])lptag=[^&]*", url)
    if lt:
        return url[:lt.end()] + f"&subid={sub_id}" + url[lt.end():]
    sep = "&" if "?" in url else "?"
    return f"{url}{sep}subid={sub_id}"


def coupang_search(keyword, access_key, secret_key):
    """쿠팡 파트너스 상품 검색 1회 호출(subId=채널 아이디 포함). 실패 시 CoupangError."""
    query = urllib.parse.urlencode({"keyword": keyword, "limit": LIMIT, "subId": SUB_ID})
    path_with_query = f"{SEARCH_PATH}?{query}"
    req = urllib.request.Request(
        API_DOMAIN + path_with_query,
        method="GET",
        headers={
            "Authorization": make_authorization("GET", path_with_query, access_key, secret_key),
            "Content-Type": "application/json;charset=UTF-8",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT_SEC) as resp:
            body = json.loads(resp.read().decode("utf-8", errors="replace"))
    except urllib.error.HTTPError as e:
        raise CoupangError(f"HTTP {e.code}") from e
    except Exception as e:  # noqa: BLE001
        raise CoupangError(f"request failed: {e.__class__.__name__}") from e

    if str(body.get("rCode")) != "0":
        raise CoupangError(f"rCode={body.get('rCode')} {str(body.get('rMessage', ''))[:120]}")
    data = body.get("data") or {}
    return data.get("productData") or []


def coupang_shipping(is_rocket, is_free):
    delivery = "로켓배송" if is_rocket else "일반배송"
    fee = "무료배송" if is_free else "배송비 별도"
    return f"{delivery} · {fee}"


def norm_name(name):
    return "".join(str(name or "").lower().split())


def _vendor_item_id(product):
    try:
        query = urllib.parse.urlparse(str(product.get("productUrl") or "")).query
        values = urllib.parse.parse_qs(query).get("vendorItemId") or []
        return values[0] if values else ""
    except Exception:  # noqa: BLE001
        return ""


def offer_vendor_item_id(offer):
    """offer 에 고정해 둔 vendor_item_id. 없으면 기존 url 의 vendorItemId 로 보완한다."""
    vid = str(offer.get("vendor_item_id") or "").strip()
    if vid:
        return vid
    m = re.search(r"vendorItemId=(\d+)", str(offer.get("url") or ""))
    return m.group(1) if m else ""


def pick_same_pid(same, offer):
    """같은 product_id 후보(옵션·판매처별 가격 상이) 중 고정 vendorItemId 와 정확히 같은 항목만 고른다.

    규칙 (2026-12-24)
      - offer.vendor_item_id(없으면 offer.url 의 vendorItemId) 와 vendorItemId 가 같은 후보 1건만 반환.
      - 그 vendorItemId 가 응답에 없으면 None. 예전의 "같은 상품명 후보" · "현재 가격과 가장 가까운 가격"
        · "후보가 1건이면 그대로" 폴백은 모두 제거했다.
        -> 그 폴백이 같은 product_id 안의 다른 옵션(수량·길이·판매처)을 집어
           매직캔 21,000->697,300원(-97%) · 써지오 8,700->22,100/14,900원 같은 이상값을 만들었다.
    """
    vid = offer_vendor_item_id(offer)
    if not vid:
        return None
    for p in same:
        if _vendor_item_id(p) == vid:
            return p
    return None


def search_query(item, offer):
    for value in (
        offer.get("coupang_query"),
        offer.get("query"),
        item.get("coupang_query"),
        item.get("model"),
    ):
        if value and str(value).strip():
            return str(value).strip()
    return ""


def refresh_offer(item, offer, today_iso, now_iso, access_key, secret_key):
    """쿠팡 offer 1개 갱신. 성공 시 True(변경 반영), 실패 시 False(기존 값 보존)."""
    query = search_query(item, offer)
    if not query:
        return False, "no_query"

    # 어떤 옵션인지 고정할 수 없으면 갱신하지 않는다(이름·가격 근접 폴백 금지).
    vid = offer_vendor_item_id(offer)
    if not vid:
        return False, "no_vendor_item_id"

    # 쿠팡 파트너스 검색은 같은 검색어에도 상위 10건의 다른 부분집합을 돌려줄 때가 있다
    # (예: 써지오 멀티탭 단품 옵션이 한 호출엔 있고 다음 호출엔 묶음만).
    # 고정 product_id·vendorItemId 가 없으면 같은 검색어로 최대 SEARCH_ATTEMPTS 회까지 다시 조회한다.
    # 재시도에서도 '정확히 같은 상품·같은 vendorItemId' 1건만 쓰는 규칙은 그대로다(폴백 금지).
    old_pid = offer.get("product_id")
    match = None
    reason = ""
    for attempt in range(max(1, SEARCH_ATTEMPTS)):
        if attempt:
            time.sleep(SLEEP_SEC)
        try:
            products = coupang_search(query, access_key, secret_key)
        except CoupangError as e:
            return False, f"api_error:{e}"

        if old_pid is not None:
            same = [p for p in products if str(p.get("productId")) == str(old_pid)]
            if not same:
                # product_id 가 검색 결과에 없으면 다른 상품으로 채우지 않고 기존 값 보존
                reason = f"pid_not_found:{old_pid}"
                continue
            match = pick_same_pid(same, offer)
            if match is None:
                # 고정 vendorItemId 가 이번 응답에 없으면 다른 옵션·최근접 가격으로 폴백하지 않고 보존
                reason = f"vendor_item_not_found:{old_pid}/{vid}"
                continue
        else:
            match = next((p for p in products if _vendor_item_id(p) == vid), None)
            if match is None:
                reason = f"vendor_item_not_found:{vid}"
                continue
        break

    if match is None:
        return False, reason

    try:
        new_price = int(match.get("productPrice"))
    except (TypeError, ValueError):
        return False, "bad_price"
    if new_price <= 0:
        return False, "bad_price"

    old_price = offer.get("price")
    old_price_int = int(old_price) if isinstance(old_price, (int, float)) else new_price
    change = new_price - old_price_int
    pct = round(change / old_price_int * 100, 1) if old_price_int else 0
    is_rocket = bool(match.get("isRocket"))
    is_free = bool(match.get("isFreeShipping"))

    offer["price"] = new_price
    offer["previous_price"] = old_price_int
    offer["prev_price"] = old_price_int
    offer["price_change"] = change
    offer["change_pct"] = pct
    offer["checked_at"] = today_iso
    offer["updated_at"] = now_iso
    offer["age_days"] = 0
    offer["shipping"] = coupang_shipping(is_rocket, is_free)
    offer["is_rocket"] = is_rocket
    offer["is_free_shipping"] = is_free
    offer["deal_alert"] = bool(pct <= DEAL_ALERT_PCT)
    if match.get("productUrl"):
        offer["url"] = with_subid(match.get("productUrl"))
    if match.get("productName"):
        offer["product_name"] = match.get("productName")
    if match.get("productId") is not None:
        offer["product_id"] = match.get("productId")
    offer["vendor_item_id"] = vid
    offer["status"] = "ok"
    offer["status_label"] = STATUS_LABEL["ok"]
    offer.pop("status_reason", None)
    return True, "ok"


def recompute_item(item, now_iso=None):
    """상품 요약(최저가·절약액·하락 여부) 재계산 — 기존 fetch_prices.py 와 같은 규칙."""
    offers = item.get("offers") or []
    active = [
        o for o in offers
        if isinstance(o.get("price"), (int, float)) and o.get("status") != "expired"
    ]
    if len(active) < 2:
        active = [o for o in offers if isinstance(o.get("price"), (int, float))]
    if active:
        ordered = sorted(active, key=lambda o: o["price"])
        winner, runner = ordered[0], (ordered[1] if len(ordered) > 1 else None)
        item["cheaper"] = winner.get("platform_label") or winner.get("platform")
        item["cheaper_platform"] = winner.get("platform")
        item["cheaper_price"] = winner["price"]
        # 최저가 별칭 (best_price / best_mall)
        item["best_price"] = winner["price"]
        item["best_mall"] = winner.get("platform_label") or winner.get("platform")
        if runner:
            amount = int(runner["price"] - winner["price"])
            item["cheaper_amount"] = amount
            item["savings_pct"] = round(amount / max(runner["price"], 1) * 100, 1)
        else:
            item["cheaper_amount"] = 0
            item["savings_pct"] = 0
    item["price_drop"] = any((o.get("price_change") or 0) < 0 for o in offers)
    item["price_change"] = any((o.get("price_change") or 0) != 0 for o in offers)
    item["deal_alert"] = any(bool(o.get("deal_alert")) for o in offers)
    if now_iso:
        item["updated_at"] = now_iso


def main():
    ap = argparse.ArgumentParser(description="소소햄이 추천하는 가격비교 — 쿠팡 하루 3회 자동 가격 갱신")
    default_data = Path(__file__).resolve().parent.parent / "data" / "compare.json"
    ap.add_argument("--data", default=str(default_data))
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--today", default=None, help="YYYY-MM-DD (테스트용, 미지정 시 오늘 KST)")
    args = ap.parse_args()

    data_path = Path(args.data)
    if not data_path.exists():
        print(f"[error] 데이터 파일을 찾을 수 없습니다: {data_path}", file=sys.stderr)
        return 1

    access = os.environ.get("COUPANG_ACCESS_KEY", "")
    secret = os.environ.get("COUPANG_SECRET_KEY", "")
    if not access or not secret:
        print("[error] COUPANG_ACCESS_KEY / COUPANG_SECRET_KEY 환경변수가 없습니다. 기존 값을 보존합니다.", file=sys.stderr)
        return 1

    data = json.loads(data_path.read_text(encoding="utf-8"))
    before = copy.deepcopy(data)

    now = now_kst()
    today_iso = args.today or now.date().isoformat()
    now_iso = now.isoformat(timespec="seconds")

    results = []
    succeeded = 0
    failed = 0
    called = 0
    for item in data.get("items", []):
        item_changed = False
        for offer in item.get("offers", []):
            is_coupang = offer.get("kind") == "coupang" or offer.get("platform") == "coupang"
            if not is_coupang:
                continue
            if called:
                time.sleep(SLEEP_SEC)
            called += 1
            ok, reason = refresh_offer(item, offer, today_iso, now_iso, access, secret)
            if ok:
                succeeded += 1
                item_changed = True
                results.append({
                    "item": item.get("id"),
                    "platform": "coupang",
                    "result": "ok",
                    "price": offer.get("price"),
                    "previous_price": offer.get("previous_price"),
                    "change": offer.get("price_change"),
                    "change_pct": offer.get("change_pct"),
                })
            else:
                failed += 1
                results.append({
                    "item": item.get("id"),
                    "platform": "coupang",
                    "result": "kept",
                    "reason": reason,
                })
        if item_changed:
            recompute_item(item, now_iso)

    if called == 0:
        print("[warn] data/compare.json 에 쿠팡 offer 가 없습니다. 변경 없음.")
        return 0

    changed = data != before
    if changed and succeeded > 0:
        data["updated_date"] = today_iso
        data["generated_at"] = now_iso
        data.setdefault("batch", {})
        data["batch"] = {
            "last_run_at": now_iso,
            "schedule": "쿠팡 하루 3회(08·13·19시 KST) 자동 갱신",
            "coupang_api_used": True,
            "succeeded": succeeded,
            "failed": failed,
            "results": results,
        }

    if args.dry_run:
        print(f"[DRY-RUN] {data_path} · {today_iso} · succeeded={succeeded} failed={failed} · would_change={changed}")
        for r in results:
            print(" -", r)
        return 0 if succeeded > 0 else 1

    if succeeded == 0:
        # 전부 실패 → 기존 값 보존, 파일 그대로
        print(f"[FAILED] 쿠팡 갱신 전부 실패({failed}건). 기존 값을 보존합니다.", file=sys.stderr)
        for r in results:
            print(" -", r, file=sys.stderr)
        return 1

    if changed:
        data_path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"[DONE] {data_path} · {today_iso} · saved · succeeded={succeeded} failed={failed}")
    else:
        print(f"[DONE] {data_path} · {today_iso} · no change · succeeded={succeeded} failed={failed}")
    for r in results:
        print(" -", r)
    return 0


if __name__ == "__main__":
    sys.exit(main())
