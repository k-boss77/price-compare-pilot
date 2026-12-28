#!/usr/bin/env python3
"""소소햄이 추천하는 가격비교 — 24시간 배치 가격 갱신 스크립트 (data/compare.json v2)

매일 1회 실행해 각 상품 offer 의 가격을 갱신한다.

  - 쿠팡(kind=coupang): 쿠팡 파트너스 Search API 로 상품을 검색한다.
      · 환경변수 COUPANG_PARTNERS_ACCESS_KEY / COUPANG_PARTNERS_SECRET_KEY 사용(HMAC 서명)
      · 저장된 product_id 와 일치하는 상품만 갱신한다(오탐 방지).
      · 같은 이름인데 product_id 가 다르면 '상품 변경'으로 표시하고 가격 하락 비교를 하지 않는다.
      · 검색 실패·일치 상품 없음 → 기존 가격 유지 + status="recheck" (재확인 필요 배지)
  - 링크프라이스/네이버(kind=linkprice|direct): 수동 가격 파일(manual_prices.json)이 있으면
    반영하고, 없거나 확인일이 오래되면 기존 가격 유지 + status="recheck".
  - 모든 상품: 직전 가격 대비 price_change / change_pct 를 기록한다(하락이면 음수).
  - 상태값: ok | recheck(재확인 필요) | expired(가격 미확인) | changed(상품 변경) | pending | untracked

실행 예:
  COUPANG_PARTNERS_ACCESS_KEY=... COUPANG_PARTNERS_SECRET_KEY=... \
    python3 fetch_prices.py --data data/compare.json --manual manual_prices.json

manual_prices.json 예시:
  {
    "nexover-humidifier": {
      "gmarket": {"price": 23160, "checked_at": "2026-12-19", "shipping": "스타배송 · 1.5만원 이상 무료배송"}
    }
  }
"""
import argparse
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
from datetime import date, datetime, timezone, timedelta
from pathlib import Path

KST = timezone(timedelta(hours=9))
API_DOMAIN = "https://api-gateway.coupang.com"
SEARCH_PATH = "/v2/providers/affiliate_open_api/apis/openapi/v1/products/search"
TIMEOUT_SEC = 25
LIMIT = 10
SUB_ID = "pricepilot"    # 쿠팡 파트너스 채널 아이디(소소햄 가격비교 전용)
SLEEP_SEC = 1.2
STALE_DAYS = 3          # 확인일이 이 일수를 넘기면 '재확인 필요'
HARD_STALE_DAYS = 7     # 이 일수를 넘기면 '가격 미확인'
DEAL_ALERT_PCT = -15.0  # 하락률이 이 값 이하이면 데일리 딜 후보(deal_alert=True)
PLATFORM_ORDER = ["coupang", "gmarket", "naver", "11st"]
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
    """쿠팡 파트너스 링크(link.coupang.com)의 subid 를 채널 아이디로 보장한다."""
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
        raise CoupangError(f"request failed: {e}") from e

    if str(body.get("rCode")) != "0":
        raise CoupangError(f"rCode={body.get('rCode')} {body.get('rMessage', '')[:120]}")
    data = body.get("data") or {}
    return data.get("productData") or []


def coupang_shipping(is_rocket, is_free):
    delivery = "로켓배송" if is_rocket else "일반배송"
    fee = "무료배송" if is_free else "배송비 별도"
    return f"{delivery} · {fee}"


def norm_name(name):
    return "".join(str(name or "").lower().split())


def parse_date(value):
    try:
        return date.fromisoformat(str(value)[:10])
    except Exception:  # noqa: BLE001
        return None


def set_status(offer, status, reason=None):
    offer["status"] = status
    offer["status_label"] = STATUS_LABEL.get(status, status)
    if reason:
        offer["status_reason"] = reason
    else:
        offer.pop("status_reason", None)


def apply_price(offer, new_price, today_iso, shipping=None, url=None, product_name=None):
    """가격 반영 + 직전 가격 대비 변동 계산."""
    old_price = offer.get("price")
    if isinstance(old_price, (int, float)) and isinstance(new_price, (int, float)):
        change = int(new_price - old_price)
        offer["prev_price"] = int(old_price)
        offer["price_change"] = change
        offer["change_pct"] = round(change / old_price * 100, 1) if old_price else 0
    offer["price"] = int(new_price)
    offer["checked_at"] = today_iso
    offer.pop("age_days", None)
    if shipping:
        offer["shipping"] = shipping
    if url:
        offer["url"] = url
    if product_name:
        offer["product_name"] = product_name
    offer["deal_alert"] = bool((offer.get("change_pct") or 0) <= DEAL_ALERT_PCT)


def update_coupang(item, offer, today, access_key, secret_key, dry_run=False):
    query = offer.get("query") or item.get("model") or ""
    old_pid = offer.get("product_id")
    if not access_key or not secret_key:
        set_status(offer, "recheck", "쿠팡 API 키 없음")
        return {"platform": "coupang", "item": item["id"], "result": "skipped", "reason": "no api key"}

    try:
        items = coupang_search(query, access_key, secret_key)
    except CoupangError as e:
        set_status(offer, "recheck", f"쿠팡 API 오류: {e}")
        return {"platform": "coupang", "item": item["id"], "result": "error", "reason": str(e)}

    match = next((it for it in items if str(it.get("productId")) == str(old_pid)), None)

    if not match:
        # product_id 가 바뀐 상품(같은 이름)이 있는지 확인 — 있으면 상품 변경으로 표시하고 오탐 방지
        old_norm = norm_name(offer.get("product_name"))
        renamed = next((it for it in items if old_norm and norm_name(it.get("productName")) == old_norm), None)
        if renamed:
            new_pid = renamed.get("productId")
            set_status(offer, "changed", f"product_id 변경 감지: {old_pid} → {new_pid}")
            offer["price_change"] = 0
            offer["change_pct"] = 0
            offer["prev_price"] = offer.get("price")
            if not dry_run:
                offer["product_id"] = new_pid
                offer["product_name"] = renamed.get("productName")
                offer["url"] = with_subid(renamed.get("productUrl")) or offer.get("url")
                offer["is_rocket"] = bool(renamed.get("isRocket"))
                offer["is_free_shipping"] = bool(renamed.get("isFreeShipping"))
                offer["shipping"] = coupang_shipping(offer["is_rocket"], offer["is_free_shipping"])
            return {"platform": "coupang", "item": item["id"], "result": "changed", "old_pid": old_pid, "new_pid": new_pid}
        set_status(offer, "recheck", f"검색 결과에서 product_id {old_pid} 없음")
        return {"platform": "coupang", "item": item["id"], "result": "not_found", "reason": f"product_id {old_pid}"}

    new_price = int(match.get("productPrice"))
    if not dry_run:
        if new_price == offer.get("price"):
            offer["prev_price"] = offer.get("price")
            offer["price_change"] = 0
            offer["change_pct"] = 0
            offer["checked_at"] = today.isoformat()
            offer["age_days"] = 0
            offer["status"] = "ok"
            offer["status_label"] = STATUS_LABEL["ok"]
            offer.pop("status_reason", None)
            offer["url"] = with_subid(match.get("productUrl")) or offer.get("url")
            offer["is_rocket"] = bool(match.get("isRocket"))
            offer["is_free_shipping"] = bool(match.get("isFreeShipping"))
            offer["shipping"] = coupang_shipping(offer["is_rocket"], offer["is_free_shipping"])
            offer["deal_alert"] = False
        else:
            apply_price(
                offer,
                new_price,
                today.isoformat(),
                shipping=coupang_shipping(bool(match.get("isRocket")), bool(match.get("isFreeShipping"))),
                url=with_subid(match.get("productUrl")),
                product_name=match.get("productName"),
            )
            offer["is_rocket"] = bool(match.get("isRocket"))
            offer["is_free_shipping"] = bool(match.get("isFreeShipping"))
            offer["age_days"] = 0
            set_status(offer, "ok")
    return {"platform": "coupang", "item": item["id"], "result": "ok", "price": new_price, "change": new_price - int(offer.get("prev_price") or new_price)}


def update_manual(item, offer, today, manual_entry, dry_run=False):
    """시트/수동 입력(링크프라이스·네이버) 가격 반영. manual_entry={price, checked_at, shipping?}"""
    platform = offer.get("platform")
    if isinstance(manual_entry, dict) and isinstance(manual_entry.get("price"), (int, float)):
        if not dry_run:
            apply_price(
                offer,
                int(manual_entry["price"]),
                str(manual_entry.get("checked_at") or today.isoformat()),
                shipping=manual_entry.get("shipping"),
                url=manual_entry.get("url"),
                product_name=manual_entry.get("product_name"),
            )
            age = (today - (parse_date(offer["checked_at"]) or today)).days
            offer["age_days"] = age
            if age > HARD_STALE_DAYS:
                set_status(offer, "expired", f"확인일 경과 {age}일")
            elif age > STALE_DAYS:
                set_status(offer, "recheck", f"확인일 경과 {age}일")
            else:
                set_status(offer, "ok")
        return {"platform": platform, "item": item["id"], "result": "manual", "price": int(manual_entry["price"])}

    # 입력 없음 → 기존 가격 유지, 오래된 확인일이면 재확인 필요로 표시
    checked = parse_date(offer.get("checked_at"))
    if checked:
        age = (today - checked).days
        if not dry_run:
            offer["age_days"] = age
            if age > HARD_STALE_DAYS:
                set_status(offer, "expired", f"확인일 경과 {age}일 · 새 확인가 없음")
            elif age > STALE_DAYS:
                set_status(offer, "recheck", f"확인일 경과 {age}일 · 새 확인가 없음")
            else:
                set_status(offer, "ok")
    return {"platform": platform, "item": item["id"], "result": "kept", "age": (today - checked).days if checked else None}


def recompute_item(item):
    active = [o for o in item["offers"] if isinstance(o.get("price"), (int, float)) and o.get("status") != "expired"]
    if len(active) < 2:
        active = [o for o in item["offers"] if isinstance(o.get("price"), (int, float))]
    if not active:
        return
    ordered = sorted(active, key=lambda o: o["price"])
    winner, runner = ordered[0], (ordered[1] if len(ordered) > 1 else None)
    item["cheaper"] = winner["platform_label"]
    item["cheaper_platform"] = winner["platform"]
    item["cheaper_price"] = winner["price"]
    if runner:
        item["cheaper_amount"] = int(runner["price"] - winner["price"])
        item["savings_pct"] = round(item["cheaper_amount"] / max(runner["price"], 1) * 100, 1)
    else:
        item["cheaper_amount"] = 0
        item["savings_pct"] = 0
    item["price_drop"] = any((o.get("price_change") or 0) < 0 for o in item["offers"])
    item["price_change"] = any((o.get("price_change") or 0) != 0 for o in item["offers"])
    item["deal_alert"] = any(o.get("deal_alert") for o in item["offers"])


def main():
    ap = argparse.ArgumentParser(description="소소햄이 추천하는 가격비교 24시간 배치 가격 갱신")
    ap.add_argument("--data", default=str(Path(__file__).resolve().parent / "data" / "compare.json"))
    ap.add_argument("--manual", default=str(Path(__file__).resolve().parent / "manual_prices.json"))
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--today", default=None, help="YYYY-MM-DD (테스트용, 미지정 시 오늘 KST)")
    args = ap.parse_args()

    data_path = Path(args.data)
    data = json.loads(data_path.read_text(encoding="utf-8"))
    today = date.fromisoformat(args.today) if args.today else now_kst().date()

    manual = {}
    mp = Path(args.manual)
    if mp.exists():
        try:
            manual = json.loads(mp.read_text(encoding="utf-8"))
        except Exception as e:  # noqa: BLE001
            print(f"[warn] manual 파일을 읽지 못했습니다: {e}", file=sys.stderr)

    access = os.environ.get("COUPANG_PARTNERS_ACCESS_KEY", "")
    secret = os.environ.get("COUPANG_PARTNERS_SECRET_KEY", "")

    results = []
    did_coupang_call = False
    for item in data.get("items", []):
        item_manual = manual.get(item.get("id"), {}) if isinstance(manual, dict) else {}
        for offer in item.get("offers", []):
            kind = offer.get("kind")
            status = offer.get("status")
            if status in ("pending", "untracked") and kind != "coupang":
                # 11번가 승인 대기 등은 승인 전까지 건드리지 않는다
                if not (status == "untracked" and isinstance(item_manual.get(offer.get("platform")), dict)):
                    continue
            if kind == "coupang":
                if did_coupang_call:
                    time.sleep(SLEEP_SEC)
                did_coupang_call = True
                results.append(update_coupang(item, offer, today, access, secret, dry_run=args.dry_run))
            elif kind in ("linkprice", "direct"):
                results.append(update_manual(item, offer, today, item_manual.get(offer.get("platform")), dry_run=args.dry_run))
        recompute_item(item)

    if not args.dry_run:
        data["updated_date"] = today.isoformat()
        data["generated_at"] = now_kst().isoformat(timespec="seconds")
        data.setdefault("batch", {})
        data["batch"] = {
            "last_run_at": data["generated_at"],
            "coupang_api_used": bool(access and secret),
            "results": results,
        }
        data_path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    ok = sum(1 for r in results if r["result"] in ("ok", "manual"))
    changed = [r for r in results if r.get("result") in ("changed", "not_found", "error")]
    print(f"[{'DRY-RUN' if args.dry_run else 'DONE'}] {data_path} · {today.isoformat()} · ok={ok} · problem={len(changed)}")
    for r in results:
        print(" -", r)
    return 0


if __name__ == "__main__":
    sys.exit(main())
