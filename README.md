# 최저가 비교 파일럿 — 쿠팡·네이버·G마켓

같은 상품의 가격을 **쿠팡 · 네이버 · G마켓**에서 나란히 비교하는 개인 제휴형 가격비교 파일럿 웹앱입니다.

- 라이브: **https://price-compare-pilot.vercel.app/**
- 저장소: `k-boss77/price-compare-pilot` (Public) → Vercel 프로젝트 `price-compare-pilot` (k-boss77 · Hobby)
- 정적 사이트(순수 HTML/CSS/JS) — 빌드 없음
- Vercel 프로젝트와 GitHub `main` 브랜치가 연결되어 있어, 이 저장소에 푸시하면 자동으로 재배포됩니다.

## 파일 구성

| 경로 | 설명 |
| --- | --- |
| `index.html` | 페이지 뼈대 (헤더 · 대가성 고지 · 비교 카드 영역 · 푸터) |
| `styles.css` | 모바일 퍼스트 카드형 스타일 (라이트/다크 모드 대응) |
| `app.js` | `data/compare.json`을 읽어 상품 카드 렌더 |
| `data/compare.json` | 비교 데이터 — 이 파일만 교체하면 내용이 갱신됩니다 |
| `robots.txt` | 전체 허용 |

## 데이터 갱신 방법

`data/compare.json`의 구조는 아래와 같습니다. 시트(수익링크 관리표)가 갱신되면 이 파일만 새 데이터로 교체해 커밋하면 Vercel이 자동 재배포합니다.

```json
{
  "generated_at": "2026-12-18T14:23:01+09:00",
  "updated_date": "2026-12-18",
  "disclosure": "이 페이지의 링크를 통해 구매하시면 운영자에게 일정액의 수수료가 제공되며, 구매 가격에는 추가 비용이 없습니다.",
  "programs": ["쿠팡 파트너스", "네이버 쇼핑커넥트", "G마켓 큐레이터"],
  "items": [
    {
      "id": "nexover-humidifier",
      "model": "넥소버 가습기",
      "cheaper": "G마켓",
      "cheaper_side": "sheet",
      "cheaper_amount": 1740,
      "savings_pct": 7.0,
      "diff_sheet_minus_coupang": -1740,
      "note": "...",
      "cautions": ["..."],
      "offers": [
        { "kind": "sheet", "platform": "G마켓", "product_name": "...", "price": 23160,
          "shipping": "무료배송(1.5만원 이상)", "checked_at": "2026-12-18", "link_type": "큐레이터",
          "url": "https://link.gmarket.co.kr/gate/curator/...", "status": "정상" },
        { "kind": "coupang", "platform": "쿠팡", "product_name": "...", "price": 24900,
          "shipping": "일반배송 · 무료배송", "checked_at": "2026-12-18",
          "is_rocket": false, "is_free_shipping": true, "product_id": 7047804826,
          "url": "https://link.coupang.com/re/AFFSDP?...&lptag=AF3372225...",
          "match_type": "exact_keyword", "match_label": "키워드 일치" }
      ]
    }
  ]
}
```

- `offers[].kind`는 `sheet`(네이버·G마켓 수동 확인가 + 제휴 링크) 또는 `coupang`(쿠팡 파트너스 API 실시간 최저가 + `link.coupang.com` 딥링크, `lptag=AF3372225` 포함)
- `cheaper_side`는 최저가 쪽(`sheet` 또는 `coupang`)이며 카드에서 초록색으로 강조됩니다.
- `savings_pct`는 더 비싼 쪽 가격 대비 절약률입니다.

## 대가성 고지

> 쿠팡 파트너스 · 네이버 쇼핑커넥트 · G마켓 큐레이터 — 이 페이지의 링크를 통해 구매하시면 운영자에게 일정액의 수수료가 제공되며, 구매 가격에는 추가 비용이 없습니다.

- 쿠팡 BI·공식 로고는 사용하지 않고 텍스트 표기만 사용합니다.
- 추적 코드·분석 도구·외부 리소스는 넣지 않았습니다.
