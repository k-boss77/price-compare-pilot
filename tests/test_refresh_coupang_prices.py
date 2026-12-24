#!/usr/bin/env python3
"""scripts/refresh_coupang_prices.py 단위·통합 테스트 (stdlib unittest, 외부 호출 없음).

실행: python3 -m unittest discover -s tests -v
"""
import copy
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "scripts"))
import refresh_coupang_prices as rc  # noqa: E402


def _product(pid, vid, price, name="상품", url_item=None):
    return {
        "productId": pid,
        "productName": name,
        "productPrice": price,
        "productUrl": (
            f"https://link.coupang.com/re/AFFSDP?lptag=AF3372225&pageKey={pid}"
            f"&itemId={url_item or 1}&vendorItemId={vid}&traceid=x"
        ),
        "isRocket": True,
        "isFreeShipping": False,
    }


def _offer(pid=8703221845, vid="93990458285", price=21000, **extra):
    o = {
        "platform": "coupang",
        "platform_label": "쿠팡",
        "kind": "coupang",
        "program": "쿠팡 파트너스",
        "product_name": "매직캔 정품리필봉투 280그린 (27리터용) 280R10G",
        "price": price,
        "shipping": "로켓배송 · 배송비 별도",
        "checked_at": "2026-12-23",
        "age_days": 0,
        "status": "ok",
        "status_label": "정상",
        "prev_price": price,
        "previous_price": price,
        "price_change": 0,
        "change_pct": 0.0,
        "deal_alert": False,
        "url": (
            f"https://link.coupang.com/re/AFFSDP?lptag=AF3372225&pageKey={pid}&itemId=1"
            + (f"&vendorItemId={vid}" if vid is not None else "")
            + "&traceid=x"
        ),
        "product_id": pid,
        "is_rocket": True,
        "is_free_shipping": False,
        "query": "매직캔 정품리필봉투 280그린 280R10G",
        "coupang_query": "매직캔 정품리필봉투 280그린 280R10G",
        "updated_at": "2026-12-23T19:44:22+09:00",
    }
    if vid is not None:
        o["vendor_item_id"] = vid
    o.update(extra)
    return o


ITEM = {"id": "living-magiccan-refill-280", "model": "매직캔 정품리필봉투 280그린 280R10G"}
NOW = "2026-12-24T14:40:00+09:00"
TODAY = "2026-12-24"


class PickSamePidTests(unittest.TestCase):
    def test_only_pinned_vendor_item_is_selected(self):
        offer = _offer(vid="93990458285")
        same = [
            _product(8703221845, "93740982472", 697300),  # 같은 product_id·같은 상품명·이상가
            _product(8703221845, "93990458285", 20000),   # 고정 vid (가격은 더 멀어도)
            _product(8703221845, "95514350816", 15000),
        ]
        hit = rc.pick_same_pid(same, offer)
        self.assertIsNotNone(hit)
        self.assertEqual(rc._vendor_item_id(hit), "93990458285")

    def test_returns_none_when_pinned_vendor_item_missing(self):
        offer = _offer(vid="93990458285")
        same = [
            _product(8703221845, "95514350816", 15000, name=offer["product_name"]),
            _product(8703221845, "93740982472", 697300, name=offer["product_name"]),
        ]
        self.assertIsNone(rc.pick_same_pid(same, offer))  # 상품명 일치·가격 최근접 폴백 없음

    def test_single_candidate_with_different_vendor_item_is_not_picked(self):
        offer = _offer(pid=19136228, vid="3129309748", price=8700)
        same = [_product(19136228, "3061670889", 14900)]
        self.assertIsNone(rc.pick_same_pid(same, offer))

    def test_url_vendor_item_id_used_when_field_missing(self):
        offer = _offer(pid=19136228, vid="93990458285", price=8700)
        offer.pop("vendor_item_id")  # 필드가 없던 기존 데이터
        self.assertEqual(rc.offer_vendor_item_id(offer), "93990458285")
        same = [_product(19136228, "93990458285", 8600)]
        self.assertEqual(rc.pick_same_pid(same, offer), same[0])

    def test_no_vendor_item_id_anywhere_returns_none(self):
        offer = _offer(vid=None)
        offer["url"] = "https://link.coupang.com/re/AFFSDP?pageKey=1"
        self.assertEqual(rc.offer_vendor_item_id(offer), "")
        self.assertIsNone(rc.pick_same_pid([_product(8703221845, "1", 1000)], offer))


class RefreshOfferTests(unittest.TestCase):
    def _run(self, offer, products, item=None):
        with mock.patch.object(rc, "coupang_search", return_value=products):
            return rc.refresh_offer(item or ITEM, offer, TODAY, NOW, "ak", "sk")

    def test_missing_vendor_item_keeps_price_and_url(self):
        offer = _offer(vid="93990458285", price=21000)
        offer["prev_price"] = 21000
        before = copy.deepcopy(offer)
        products = [
            _product(8703221845, "93740982472", 697300, name=offer["product_name"]),
            _product(8703221845, "95514350816", 15000),
        ]
        ok, reason = self._run(offer, products)
        self.assertFalse(ok)
        self.assertEqual(reason, "vendor_item_not_found:8703221845/93990458285")
        self.assertEqual(offer, before)  # 가격·URL·변경필드·status 등 아무것도 바뀌지 않음

    def test_same_pid_not_in_response_keeps_offer(self):
        offer = _offer(pid=7804265558, vid="88205974683", price=19500)
        before = copy.deepcopy(offer)
        ok, reason = self._run(offer, [_product(1, "2", 1000)])
        self.assertFalse(ok)
        self.assertEqual(reason, "pid_not_found:7804265558")
        self.assertEqual(offer, before)

    def test_no_vendor_item_id_keeps_offer_without_api_call(self):
        offer = _offer(vid=None)
        offer["url"] = "https://link.coupang.com/re/AFFSDP?pageKey=1"
        with mock.patch.object(rc, "coupang_search") as m:
            ok, reason = rc.refresh_offer(ITEM, offer, TODAY, NOW, "ak", "sk")
        self.assertFalse(ok)
        self.assertEqual(reason, "no_vendor_item_id")
        m.assert_not_called()

    def test_matching_vendor_item_updates_offer(self):
        offer = _offer(vid="93990458285", price=21000)
        products = [
            _product(8703221845, "93740982472", 697300, name="다른 옵션"),
            _product(8703221845, "93990458285", 20000, name="매직캔 정품리필봉투 280그린 (27리터용) 280R10G, 10개, 27L"),
        ]
        ok, reason = self._run(offer, products)
        self.assertTrue(ok)
        self.assertEqual(reason, "ok")
        self.assertEqual(offer["price"], 20000)
        self.assertEqual(offer["previous_price"], 21000)
        self.assertEqual(offer["prev_price"], 21000)
        self.assertEqual(offer["price_change"], -1000)
        self.assertEqual(offer["change_pct"], -4.8)
        self.assertFalse(offer["deal_alert"])
        self.assertEqual(offer["checked_at"], TODAY)
        self.assertEqual(offer["updated_at"], NOW)
        self.assertEqual(offer["vendor_item_id"], "93990458285")
        self.assertIn("vendorItemId=93990458285", offer["url"])
        self.assertEqual(offer["product_name"], products[1]["productName"])
        self.assertEqual(offer["status"], "ok")

    def test_deal_alert_on_large_drop_and_legacy_url_fallback(self):
        offer = _offer(vid="93990458285", price=21000)
        offer.pop("vendor_item_id")  # 필드가 없던 기존 데이터
        products = [_product(8703221845, "93990458285", 15000)]
        ok, _ = self._run(offer, products)
        self.assertTrue(ok)
        self.assertEqual(offer["vendor_item_id"], "93990458285")  # url 의 vid 로 고정·저장
        self.assertEqual(offer["change_pct"], -28.6)
        self.assertTrue(offer["deal_alert"])


class MainIntegrationTests(unittest.TestCase):
    def test_main_records_kept_and_updated_without_fallback(self):
        found = {
            "living-magiccan-refill-280": [
                _product(8703221845, "95514350816", 15000),
                _product(8703221845, "93740982472", 697300),
            ],
            "kitchen-ezn-zipperbag-l": [
                _product(7987059630, "88186414096", 23300),
                _product(7987059630, "88193340495", 22330),
            ],
        }
        data = {
            "schema_version": 3,
            "updated_date": "2026-12-24",
            "generated_at": "2026-12-24T13:48:22+09:00",
            "items": [
                {
                    "id": "living-magiccan-refill-280",
                    "offers": [
                        _offer(vid="93990458285", price=21000),
                        {"platform": "gmarket", "kind": "linkprice", "price": 19800, "price_change": 0},
                    ],
                },
                {
                    "id": "kitchen-ezn-zipperbag-l",
                    "offers": [
                        _offer(pid=7987059630, vid="88193340495", price=22420,
                               product_name="EZn이지엔 더블지퍼백 냉장 냉동 겸용, 대(L), 210개입, 1개",
                               coupang_query="이지엔 더블지퍼백 대형 210개입"),
                        {"platform": "naver", "kind": "direct", "price": 20820, "price_change": 0},
                    ],
                },
            ],
        }
        with tempfile.TemporaryDirectory() as td:
            path = Path(td) / "compare.json"
            path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
            env = {"COUPANG_ACCESS_KEY": "ak", "COUPANG_SECRET_KEY": "sk"}
            # 검색어는 offer.coupang_query 기준이므로 검색어→응답 매핑을 따로 둔다.
            queries = {
                "매직캔 정품리필봉투 280그린 280R10G": found["living-magiccan-refill-280"],
                "이지엔 더블지퍼백 대형 210개입": found["kitchen-ezn-zipperbag-l"],
            }
            with mock.patch.dict(os.environ, env), \
                    mock.patch.object(rc, "SLEEP_SEC", 0), \
                    mock.patch.object(rc, "coupang_search", side_effect=lambda q, a, s: queries[q]), \
                    mock.patch.object(sys, "argv", ["prog", "--data", str(path), "--today", TODAY]):
                code = rc.main()
            self.assertEqual(code, 0)
            out = json.loads(path.read_text(encoding="utf-8"))
            mag = out["items"][0]["offers"][0]
            ezn = out["items"][1]["offers"][0]
            # 매직캔: 고정 vid 가 응답에 없어 보존 (697,300 폴백 없음)
            self.assertEqual(mag["price"], 21000)
            self.assertEqual(mag["price_change"], 0)
            self.assertFalse(mag["deal_alert"])
            self.assertIn("vendorItemId=93990458285", mag["url"])
            # 이지엔: 고정 vid(대 L 210개입) 가 응답에 있어 22,330 으로 갱신 (특대 160개입 23,300 무시)
            self.assertEqual(ezn["price"], 22330)
            self.assertEqual(ezn["previous_price"], 22420)
            self.assertEqual(ezn["price_change"], -90)
            self.assertIn("vendorItemId=88193340495", ezn["url"])
            results = {r["item"]: r for r in out["batch"]["results"]}
            self.assertEqual(results["living-magiccan-refill-280"]["result"], "kept")
            self.assertEqual(results["living-magiccan-refill-280"]["reason"],
                             "vendor_item_not_found:8703221845/93990458285")
            self.assertEqual(results["kitchen-ezn-zipperbag-l"]["result"], "ok")
            self.assertEqual(out["batch"]["succeeded"], 1)
            self.assertEqual(out["batch"]["failed"], 1)


class DataInvariantTests(unittest.TestCase):
    """data/compare.json 의 쿠팡 offer 는 vendor_item_id 가 고정돼 있고 url 의 vendorItemId 와 같아야 한다."""

    def test_every_coupang_offer_has_matching_vendor_item_id(self):
        data = json.loads((REPO / "data" / "compare.json").read_text(encoding="utf-8"))
        n = 0
        for item in data["items"]:
            for o in item["offers"]:
                if o.get("kind") == "coupang" or o.get("platform") == "coupang":
                    n += 1
                    self.assertTrue(o.get("vendor_item_id"), f"{item['id']}: vendor_item_id 없음")
                    self.assertEqual(str(o["vendor_item_id"]), rc.offer_vendor_item_id({"url": o["url"]}),
                                     f"{item['id']}: vendor_item_id 와 url 의 vendorItemId 불일치")
                    # 직전가 잔재: 가격과 prev_price 가 다르면 price_change·change_pct 가 맞아야 한다
                    prev = o.get("prev_price")
                    if isinstance(prev, (int, float)) and isinstance(o.get("price"), (int, float)):
                        self.assertEqual(o.get("price_change"), o["price"] - prev, item["id"])
        self.assertEqual(n, 30)

    def test_no_outlier_values_remain(self):
        data = json.loads((REPO / "data" / "compare.json").read_text(encoding="utf-8"))
        by_id = {it["id"]: it for it in data["items"]}

        def co(item_id):
            return [o for o in by_id[item_id]["offers"] if o.get("platform") == "coupang"][0]

        mag = co("living-magiccan-refill-280")
        self.assertEqual((mag["price"], mag["prev_price"], mag["price_change"], mag["deal_alert"]),
                         (21000, 21000, 0, False))
        seo = co("digital-seojio-multitap-3")
        self.assertEqual((seo["price"], seo["prev_price"], seo["price_change"], seo["deal_alert"]),
                         (8700, 8700, 0, False))
        self.assertEqual(seo["vendor_item_id"], "3129309748")
        ezn = co("kitchen-ezn-zipperbag-l")
        self.assertEqual((ezn["price"], ezn["vendor_item_id"]), (22330, "88193340495"))
        self.assertIn("대(L), 210개입", ezn["product_name"])
        clw = co("kitchen-cleanwrap-wrap-100m")
        self.assertEqual((clw["price"], clw["vendor_item_id"]), (8230, "86681217228"))
        axn = co("digital-axen-u52-64")
        self.assertEqual((axn["price"], axn["vendor_item_id"], axn["price_change"], axn["deal_alert"]),
                         (19500, "88205974683", 0, False))
        self.assertIn("64GB", axn["product_name"])
        for item_id in ("living-magiccan-refill-280", "digital-seojio-multitap-3",
                        "kitchen-ezn-zipperbag-l", "kitchen-cleanwrap-wrap-100m", "digital-axen-u52-64"):
            it = by_id[item_id]
            self.assertFalse(it.get("deal_alert"), item_id)
            self.assertEqual(it.get("cheaper_price"), min(
                o["price"] for o in it["offers"] if isinstance(o.get("price"), (int, float))), item_id)


if __name__ == "__main__":
    unittest.main()
