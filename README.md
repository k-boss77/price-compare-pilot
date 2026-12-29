# 소소햄이 추천하는 가격비교 — 쿠팡·G마켓·네이버·11번가 최저가 비교

같은 상품의 가격을 **쿠팡 · G마켓 · 네이버 · 11번가** 4개 몰에서 나란히 비교하는 개인 제휴형 가격비교 웹앱입니다.

- 라이브: **https://price-compare-pilot.vercel.app/**
- 저장소: `k-boss77/price-compare-pilot` (Public) → Vercel 프로젝트 `price-compare-pilot` (k-boss77 · Hobby)
- 정적 사이트(순수 HTML/CSS/JS) — 빌드 없음. `main` 브랜치에 푸시하면 Vercel이 자동 재배포합니다.

## 파일 구성

| 경로 | 설명 |
| --- | --- |
| `index.html` | 페이지 뼈대 (헤더 · 대가성 고지 · 요약 · 필터 · 카드 · 요청 섹션/모달 · 상세/이동 안내 바텀시트) |
| `styles.css` | v3 UI — 따뜻한 크림 + 소소 노랑 포인트 + 최저가 초록 (라이트/다크 토큰, WCAG 4.5:1, 바텀시트) |
| `app.js` | `data/compare.json`을 읽어 미니 가격표 카드·상세/이동 안내 바텀시트·요청 메모·관심 상품·정렬 렌더 |
| `api/request.js` | '이 상품 찾아줘요' 접수 API (Vercel Node 서버리스) — Neon Postgres `pcp_requests` 저장·단건 상태 조회 |
| `vercel.json` | `api/request.js` 함수 설정(maxDuration 30s) |
| `data/compare.json` | 비교 데이터 (**schema_version 3** · 6개 카테고리 30종) — 이 파일만 교체/갱신하면 내용이 바뀝니다 |
| `assets/hero-banner.jpg` · `assets/hero-banner-mobile.jpg` | 히어로 배너 이미지 (원본 2048×1152 시안을 데스크톱 1600×900 / 모바일 피사체 크롭 1000×760으로 최적화) |
| `assets/thumbs/{id}.jpg` | 상품 카드 썸네일 30종 (쿠팡 파트너스 API `productImage`를 600×600·JPEG·q82로 내려받아 로컬 보관, `loading="lazy"`) |
| `assets/illus/*.svg` | 상품 이미지가 없거나 로드 실패 시 쓰는 카테고리 일러스트(가습기·손난로·무선청소기·기타) |
| `scripts/refresh_coupang_prices.py` | 쿠팡 하루 3회(08·13·19시 KST) 자동 가격 갱신 스크립트 (쿠팡 파트너스 Search API) — 고정 `vendor_item_id` 일치만 반영 |
| `tests/test_refresh_coupang_prices.py` | `refresh_coupang_prices.py` 단위·통합 테스트 (stdlib `unittest`, 외부 호출 없음) |
| `.github/workflows/refresh-coupang.yml` | GitHub Actions — `cron: '0 23,4,10 * * *'` + `workflow_dispatch`, 변경 시 `data/compare.json` 커밋·푸시 |
| `fetch_prices.py` | 수동 실행용 가격 갱신 스크립트 (쿠팡 + 수동 확인가 파일, 하루 1회용 초기 버전) |
| `robots.txt` | 전체 허용 |

## 링크 구조 (4사 통합)

| 몰 | 방식 | 링크 |
| --- | --- | --- |
| 쿠팡 | 쿠팡 파트너스 API 딥링크 유지 (채널 아이디 `subid=pricepilot`) | `https://link.coupang.com/re/AFFSDP?...&lptag=AF3372225&subid=pricepilot...` |
| G마켓 | **링크프라이스 딥링크 자동 생성** | `https://newtip.net/click.php?m=gmarket&a=A100712343&l=9999&l_cd1=3&l_cd2=0&tu=<encodeURIComponent(상품URL)>` |
| 네이버 | **수익 없음 · 가격 확인용 다이렉트 링크** (쇼핑커넥트는 블로그 전용) | `https://search.shopping.naver.com/catalog/...` 등 순수 상품/가격 페이지 |
| 11번가 | **링크프라이스 딥링크 자동 생성** (머천트 코드 `11st`) | `https://newtip.net/click.php?m=11st&a=A100712343&l=9999&l_cd1=3&l_cd2=0&tu=<encodeURIComponent(상품URL)>` |

- G마켓 : `data/compare.json`의 `offers[].target_url`(상품 URL)만 저장하고, 앱(`app.js`의 `buildLinkpriceUrl`)이 링크프라이스 딥링크를 만듭니다.
- 11번가: 링크프라이스 수동승인 완료(2026-12-24). `linkprice.merchants["11st"] = {"code": "11st", "label": "11번가", "approved": true}` 를 채웠고, 해당 상품 `offers[]`의 11번가 항목에 `price`·`target_url`을 넣으면 카드·상세시트에 자동으로 표시되고 딥링크가 생성됩니다. 같은 모델·옵션을 확인하지 못한 상품은 `status: "pending"`(준비 중)으로 둡니다.

## 토스 인앱(앱인토스) 외부 링크 2조건 대응

1. **외부 웹페이지 이동 안내** — 몰 버튼을 누르면 바로 이동하지 않고, 상세 바텀시트에서 몰별 가격표(가격·배송비 포함 여부·확인일·하락 여부·최저가 차액)를 먼저 보여준 뒤 `"○○으로 이동합니다" + "지금 보고 있는 페이지를 떠나 ○○(외부 웹페이지)로 이동합니다"` 안내 뒤 이동 버튼을 제공합니다.
2. **제휴 수수료 고지** — 제휴(쿠팡 파트너스·링크프라이스) 이동 시트에 `"이 링크를 통해 구매하시면 운영자에게 일정액의 수수료가 제공되며, 구매 가격에는 추가 비용이 없습니다"` 문구를 함께 표시합니다. 네이버 다이렉트 링크는 `"제휴 링크 아님 (가격 확인용)"`으로 구분해 표시합니다.

## UI v3 (2026-12-19)

- 색상: 크림 배경 `#FFF9F0` · 짙은 갈색 잉크 `#2B2118` · 소소 노랑 `#FFC93C`(배경/포인트 전용, 위 글자는 `#191F28`) · 최저가 신뢰 그린 `#1F7A5C`(solid “최저가” 배지). 다크 모드는 크림 다크 토큰(`#17130F`/`#211B15`/`#F6EEE0`)으로 짝을 이룬다.
- 가독성: 본문 16px·행간 1.6, 상품명 22~24px, 가격 22~26px, 배송·버튼 15px+, 확인일·제휴 캡션 12.5px+. 주요 텍스트 조합은 WCAG 4.5:1 이상.
- 카드: 최저가 요약(초록 배지+가격) → 몰별 가격 **미니표**(확인된 몰은 행 버튼 `보기 →`, 미등록/승인 대기는 점선 “준비 중”) → `최저가 보러 가기`(노랑) + `상세 보기`.
- 상단·요약에 **갱신 시각 칩**(`12-19 12:52 갱신`), 필터에 **정렬**(최저가순·절약순), 하단 비교 요청 섹션은 빠른 입력 → 요청 모달로 연결.

## UI v4 (2026-12-19) — 히어로 배너 · 상품 썸네일

- **히어로 배너**: 구름이 시안 `price-compare-banner-2026-12-19.jpg`를 히어로 카드 배경으로 반영.
  - 데스크톱(720px+)은 배너를 우측 정렬(`object-fit: contain`)하고 왼쪽에 크림/다크 그라데이션 스크림을 깔아 제목·부제·갱신 칩을 오버레이(실측 대비 7.7:1+, 최소 4.5:1 충족).
  - 모바일은 상단 이미지 밴드(피사체 크롭 `hero-banner-mobile.jpg`) 아래에 제목·부제를 배치해 피사체와 제목이 겹치거나 잘리지 않는다.
- **상품 카드 썸네일**: 카드 상단에 썸네일 영역 — `data/compare.json`의 `image_url`(로컬 `assets/thumbs/{id}.jpg`)을 `object-fit: contain`으로 표시. 카테고리 태그·번호·관심 버튼은 썸네일 위에 겹쳐 배치.
- **카테고리 일러스트 대체**: `image_url`이 없거나 이미지 로드가 실패하면(`error` 캡처) 카테고리별 SVG 일러스트(`assets/illus/humidifier|handwarmer|vacuum|etc.svg`)로 자동 대체.
- **데이터**: `items[].image_url`(선택 필드) 추가 — 기존 스키마·가격·딥링크 값은 그대로.

## v8 (2026-12-19) — 6개 카테고리 UI · 마스터 22종 + 퓨어제트 = 23종 (schema v3)

- **카테고리 칩 7개(가로 스크롤)**: `전체` · `생활용품` · `주방용품` · `가전` · `디지털` · `뷰티·건강` · `식품`, 칩마다 상품 수 표시. 아직 0개인 `뷰티·건강`·`식품`은 선택하면 준비 중 안내(`categories[].pending_note`)를 보여 줍니다.
- **`전체`는 24개씩 `더 보기`**: `PAGE_SIZE = 24`, 남은 개수를 버튼에 표시(`더 보기 (N개 더)`). 카테고리·필터·정렬을 바꾸면 처음 24개로 돌아갑니다.
- **정렬 4종**: **`인기(선별)순`이 기본값**(`global_rank` 오름차순 — 카테고리별 `rank` 라운드 로빈) · `최저가순` · `절약액순` · `하락률순`.
- **카드 정보 순서**: 썸네일 → 카테고리·서브카테고리 태그(`가전 · 헤어드라이어`) → 모델명 → 최저가·몰 → 절약액 → 단위가격(계산 가능한 상품만, `unit_price`) → 확인일/재확인 배지 → 동일 상품 주의 배지.
- **확인일 기준 상태 자동 강등**: 앱이 `data.updated_date`(스냅샷 날짜) 기준으로 몰별 `checked_at` 경과일을 계산해 3일 초과 `재확인 필요`, 7일 초과 `가격 미확인` 배지를 붙이고 최저가 판정에서 제외합니다(카드·상세 모두).
- **11번가 승인 전**: 카드 미니표에서는 빼고 상세 모달에서만 `승인 대기`로 약하게 표시. 네이버·G마켓 URL이 아직 없는 항목은 깨진 링크 대신 `status: "pending"`(`준비 중`)으로 표시합니다.
- **모달 다듬기**: `#reqModal .backdrop`에 `backdrop-filter: blur(8px)` + 더 진한 스크림(라이트 `rgba(24,16,8,.94)` / 다크 `rgba(0,0,0,.95)`)으로 뒤 히어로 제목 윤곽이 비치지 않게 차단. 모든 모달 닫기 버튼을 인라인 SVG(`×`)로 바꿔 폰트 의존 `□` 깨짐 방지.
- **히어로 제목**: `내가 살 제품, 어디가 제일 쌀까요?` (2026-12-19 승규님 결정 — 기존 `같은 상품,`에서 교체).
- **안내 문구**: `쿠팡 하루 3회(08·13·19시) 자동 갱신 · G마켓·네이버는 확인일 기준(3일 지나면 재확인 필요) · 비로그인 기준가 · 로그인·멤버십·쿠폰 시 실제 할인가 상이할 수 있음` (요약 카드·상세·이동 안내 4곳 유지).
- **데이터 출처**: `3사_수익링크_관리표 > 소소템 마스터` 노출=Y 22종(가전 8·생활용품 4·주방용품 5·디지털 5) + 기존 `livebox-purejet`(가전·헤어드라이어) = **23종**. 빌드 스크립트 `work/3platform-pilot/build_compare_v3.py`.

## UI v5 (2026-12-19) — '이 상품 찾아줘요' + Neon 접수 API

- **문구 통일**: `비교 요청하기` → **`이 상품 찾아줘요`** (히어로 pill·하단 섹션 eyebrow/버튼·모바일 고정 CTA·모달 제목·완료 후 `다른 상품 찾아줘요`). 모달 제출 버튼은 **`요청 남기기`**, 몰 표기는 쿠팡·G마켓·네이버·11번가 4개 몰로 정돈.
- **모델명 안내**: 라벨 `상품명 또는 모델명 *`, placeholder `예) 비브르 V25000, 애니클리어 HOT3`, 도움말 `정확한 비교를 위해 모델명·제품번호·용량/색상을 함께 적어주세요. '가습기'처럼 넓은 이름만 있으면 비슷한 상품이 많아 확인이 늦어질 수 있어요.` 개인정보(이름·연락처) 입력란 없음.
- **접수 성공 안내**: `요청을 받았어요. 확인 후 이 페이지에 비교 결과를 올려둘게요.` + 접수번호(`PCP-...`)·상태 배지. 예상 소요 시간을 약속 문구로 쓰지 않음.
- **API (`api/request.js`)**: 의존성 없이 Node `fetch`로 Neon HTTPS SQL(`https://<host>/sql`, 443, `Neon-Connection-String: DATABASE_URL`)에 연결.
  - `POST /api/request` `{ name, url?, anon_key?, notify_agreed? }` → `pcp_requests` 저장(201) 또는 같은 정규화 상품명이 `received`/`checking`이면 `duplicate_count + 1` 후 기존 코드 반환(200).
  - 같은 `ip_hash`(IP sha256)에서 1분 3회 초과 제출은 `429`. `pcp_request_hits`에 시도 기록.
  - `GET /api/request?code=PCP-XXXXXXXX` → 해당 접수번호의 상태·`duplicate_count`·시각만 반환(목록 API 없음, 상품명 등 요청 내용 미노출).
  - 테이블 `pcp_requests`·`pcp_request_hits`는 첫 요청 때 `CREATE TABLE IF NOT EXISTS`로 자동 생성.
  - Vercel 환경변수 `DATABASE_URL` = 금고 `AI_OFFICE_DATABASE_URL`(AI 회의실 Neon 프로젝트 `ai-office` / `neondb`).

## 앱 내 완결 기능

- **4사 비교 + 최저가 계산**: 최저가 몰 자동 강조, `최대 절약` 요약, 카드별 `N원 더 저렴해요 · N% 절약`.
- **몰별 가격 상세 바텀시트**: 가격·배송 조건·배송비 포함 여부(포함(무료)/조건부 무료/별도/확인 필요)·확인일·직전 확인 대비 하락/상승·최저가 차액 표시.
- **필터·정렬**: 카테고리 7칩(전체/생활용품/주방용품/가전/디지털/뷰티·건강/식품), `▼ 가격 하락`, `★ 관심 상품`, 정렬 4종(`인기(선별)순` 기본 · `최저가순` · `절약액순` · `하락률순`).
- **관심 상품 찜**: 카드의 `☆ 관심` 토글 → `localStorage(pcp_watch_v1)` 저장, 새로고침 후에도 유지.
- **이 상품 찾아줘요**: 상단 pill·하단 섹션·모바일 고정 CTA·모달에서 상품명 또는 모델명(필수)과 참고 링크(선택)를 접수합니다. 제출하면 `POST /api/request` → Neon `pcp_requests`에 저장되고 접수번호(`PCP-XXXXXXXX`)와 상태(접수됨 → 확인 중 → 반영 완료)를 보여 줍니다. 내 접수번호 목록만 브라우저 `localStorage(pcp_my_requests_v1)`에 보관하며, 상태는 접수번호 단건 조회(`GET /api/request?code=PCP-...`)로만 갱신합니다. 이름·연락처 같은 개인정보는 받지 않습니다.
- **가격 기준 명시**: `쿠팡 하루 3회(08·13·19시) 자동 갱신`, 각 몰 `확인 YYYY-MM-DD` 표기. 실시간 가격과 혼동되지 않게 안내합니다.

## v12 (2026-12-21) — 네이버 URL 17종 보강 · 동일가 표시 · 쿠팡 갱신 옵션 매칭

- **네이버 URL·가격 보강**: 미확보 17종을 포함해 라이브 23종 중 22종의 네이버 URL·가격·배송조건을 2026-12-21 기준으로 채웠습니다. `search.shopping.naver.com/catalog/<id>`(브랜드 카탈로그) 우선, 카탈로그가 없는 상품은 `search.shopping.naver.com/search/all?query=…` 검색 URL을 씁니다(`url_type: catalog | search`). 기존 스마트스토어 직링크(EZN 지퍼백·파미레 텀블러·티피링크)는 로그인으로 넘어가 카탈로그로 교체했습니다. `정품 스마일스크럽 3개입`은 네이버에서 동일 상품을 확인하지 못해 `준비 중`으로 남겨 두었습니다.
- **동일가(최저가 타이) 표시**: `offerState()`가 최저가와 같은 가격인 몰을 `tied`로 묶고 `isTie`를 계산합니다. 카드 배지는 `동일 최저가` + 몰 이름(예: `쿠팡 · G마켓`) + `같은 가격이에요`, 행마다 `최저가`·`동일가` 태그가 붙습니다. 상세·이동 시트 요약은 `최저가 쿠팡 · G마켓 26,600원 · 동일가 (2곳)`. 이전에는 `절약 0원`·`단일 최저가`로 표시되던 경우입니다.
- **플래그 상품 정정(2026-12-21 확인)**: 하루온 핫팩은 쿠팡 같은 `product_id` 안 판매처·옵션 중 50g×10개입 1개 최저가(5,950원·일반배송 무료배송)와 G마켓 옵션 06번(8,500원) 기준으로 정리. 파미레 텀블러는 쿠팡 350ml 카키그레이 1개 옵션 8,050원으로 복원. 애니클리어 HOT3는 G마켓 공식몰(iGPB-HOT3)·쿠팡·네이버 카탈로그 동일 상품 확인(`same_product_flag: false`, G마켓 15,900원). 스마일스크럽은 쿠팡·G마켓 동일 상품·수량(3개입) 확인.
- **쿠팡 자동 갱신 옵션 매칭 수정**: `pick_same_pid()`가 ① 기존 `offer.url`의 `vendorItemId`와 같은 판매 항목 → ② 같은 상품명 후보 → ③ 직전 가격과 가장 가까운 후보 순으로 고릅니다. 그 전에는 같은 `product_id` 안 다른 판매처가 잡혀 하루온 7,980→14,930원, 파미레 8,050→21,270원으로 가격이 튀었습니다.

## v13 (2026-12-22) — 구름이 확정 7종 실측 반영 (23종 → 30종)

- 구름이 검수에서 규격이 확정된 7종을 실측(쿠팡 파트너스 API + vendorItemId 옵션 고정, G마켓 상품 페이지 직접 확인, 네이버 카탈로그/검색 확인)해 추가했습니다. 30종 · 6개 카테고리(생활용품 6 · 주방용품 6 · 가전 9 · 디지털 9).
- **생활용품**: 다우니 초고농축 섬유유연제 리필 4.1L 미스티크(쿠팡 4.1L×1개 19,710원 / G마켓 `goodscode=4914463667` 25,890원 무료 / 네이버 카탈로그 `59815517528` 26,400원 무료) · 이지스윕 변기쏙 변기클리너 리필 36개입 레몬향(쿠팡 7,900원 / G마켓 `goodscode=4821139483` 14,500원 무료 / 네이버 카탈로그 `59691514505` 11,230원 무료).
- **주방용품**: 유니트리 무표백 에어프라이어 종이호일 20cm×100매(쿠팡 6,700원 / 네이버 스마트스토어 유니트리아몰 6,700원 무료, 20×20cm·100매 확인 / G마켓 동일 상품 없음 → 준비 중).
- **디지털**: 로지텍 리프트 MR0094 그래파이트(쿠팡 64,300원 / 네이버 카탈로그 `55597118147` 64,300원 무료 / G마켓 `goodscode=4598209173` 블랙(GRAPHITE) 77,620원+3,000원) · 로지텍 G102IC 2세대 LIGHTSYNC(쿠팡 23,100원 / G마켓 `goodscode=4225752637` 블랙(벌크/AS1년) 22,470원+2,500원 / 네이버 카탈로그 `56640377100` 20,900원+2,500원) · 써지오 개별 멀티탭 3구 DH-2039-RT 1.3m(쿠팡 8,700원 / 네이버 1.3m 화이트 8,700원 무료 / G마켓 동일 모델 없음 → 준비 중) · 에이서 HDMI 2.1 케이블 2m(쿠팡 15,900원 / 네이버 15,000원+3,500원 / G마켓 동일 상품 없음 → 준비 중).
- 썸네일 7종 추가(`assets/thumbs/{id}.jpg`, 쿠팡 파트너스 API `productImage` 600×600 JPEG q82). `global_rank`는 30종 기준 rank 라운드 로빈으로 재계산했습니다.
- **보류(대기 유지)**: 구름이 보류 7종(퍼실·베베숲·헤트라스·크리넥스·퐁퐁·글래드·맥스틸)은 용량·매수·롤수·사이즈·모델코드 확정 전까지 노출하지 않습니다.

## v14 (2026-12-22) — 확인 필요 사항(cautions)을 상세·이동 안내 시트에도 표시

- 카드 하단에만 보이던 `items[].cautions`(확인 필요 사항)를 `상세 보기` 시트와 외부 이동 안내 시트에도 같은 목록으로 표시합니다(`app.js`의 `cautionsListHtml()` 공통 함수, 카드와 동일한 `.cautions` 마크업·문구).
- 예: 써지오 개별 멀티탭 3구 DH-2039-RT의 `네이버는 1.3m 화이트 옵션, 상품 속성에는 전선길이 1.5m 표기 → 구매 전 옵션 확인` 문구가 카드·상세·이동 시트 모두에 보입니다.
- `index.html` 정적 파일 버전 쿼리 `styles.css?v=10` · `app.js?v=8`. G마켓 딥링크의 `a=` 값은 `data/compare.json`의 `linkprice.affiliate_code = A100712343` 그대로(변경 없음)입니다.

## v15 (2026-12-24) — 쿠팡 갱신 `vendor_item_id` 고정(폴백 제거) · 오염 5종 리셋

- **쿠팡 갱신 스크립트(`scripts/refresh_coupang_prices.py`) 폴백 버그 수정**: 같은 `product_id` 안에서 검색 응답(상위 10건)에 고정 옵션(`vendorItemId`)이 빠지면 예전에는 ① 같은 상품명 → ② 현재 가격과 가장 가까운 가격 후보로 폴백해 **다른 옵션·판매처(수량·길이·용량이 다른 상품)** 를 집어 가격이 튀었습니다(매직캔 21,000→697,300원, 써지오 8,700→22,100/14,900원, 이지엔 지퍼백 대 210매→특대 160매, 크린랩 100m→12,050원, 액센 64GB→32GB).
  - 모든 쿠팡 offer 에 `vendor_item_id`를 고정(30종 30개, url 의 `vendorItemId`와 동일)하고, 갱신은 **`product_id` + `vendor_item_id`(검색 결과의 `vendorItemId`)가 정확히 같은 항목 1건만** 반영합니다. 상품명 일치·가격 최근접·후보 1건 통과 폴백은 모두 제거했습니다.
  - 고정 `vendor_item_id` 가 이번 응답에 없으면 **가격·URL·변경 필드를 그대로 보존**하고 `batch.results`에 `result: "kept"`, `reason: "vendor_item_not_found:<product_id>/<vendor_item_id>"` 만 남깁니다. `vendor_item_id`(또는 url 의 `vendorItemId`)가 없는 offer 는 `no_vendor_item_id`로 보존합니다.
- **폴백 버그로 오염된 5종 리셋** (`prev_price`·`previous_price`는 현재가와 같게, `price_change 0`·`change_pct 0.0`·`deal_alert false`, 상품 요약 재계산):
  - 매직캔 정품리필봉투 280R10G(`8703221845`, vid `93990458285`): 697,300원(-97.0%) 잔재 제거 → **21,000원**. 상품 요약 `price_drop/deal_alert` false(최저가는 11번가 18,700원 그대로).
  - 써지오 개별 멀티탭 3구 DH-2039-RT(`19136228`, vid `3129309748`, 1.3m): 14,900원/22,100원 잔재 제거 → **8,700원**(확인일 2026-12-22 기준값, 현재가·네이버 8,700원 동일가).
  - 이지엔 더블지퍼백 대(L) 210개입(`7987059630`, vid `88193340495`): 특대(XL) 160개입 23,300원 → **22,330원**(2026-12-24 API 확인).
  - 크린랩 위생랩 100m(`6122427900`, vid `86681217228`): 12,050원 → **8,230원**(2026-12-24 API 확인, 로켓배송).
  - 액센 U52 64GB(`7804265558`, vid `88205974683`): 32GB 13,900원(-28.7% 가짜 하락 배지) → **19,500원**(확인일 2026-12-22 기준값; 현재 검색 응답에 해당 product_id 없음).
- 보류: `digital-logitech-lift-mr0094`는 고정 vid(94880728421·64,300원)가 현재 응답에 없어 61,930원(현 vid 86330525952, 옵션 표기 없음)이 동일 옵션인지 미확인 — 현행 유지.
- 테스트: `python3 -m unittest discover -s tests -v` (13개 — 폴백 없음·보존·갱신·통합 main·데이터 불변식).

## v16 (2026-12-29) — kept 3종 복구 · 다우니 옛 가격 문구 정리 · 검색 재시도

- **검색 재시도 추가 (`scripts/refresh_coupang_prices.py`)**: 쿠팡 파트너스 검색은 같은 검색어에도 상위 10건의 다른 부분집합을 돌려줄 때가 있어(단품 옵션이 한 호출엔 있고 다음 호출엔 묶음만 보이는 식) 고정 `vendorItemId` 가 빠지면 `kept` 로 굳었습니다. 이제 고정 상품·옵션이 그 응답에 없으면 **같은 검색어로 최대 `SEARCH_ATTEMPTS`(3)회** 다시 조회합니다. 재시도에서도 `product_id` + `vendor_item_id` 가 정확히 같은 항목 1건만 반영하는 규칙(다른 옵션·최근접 가격 폴백 금지)은 그대로입니다.
- **유닉스 접이식 헤어드라이어 1700W(`appliance-unix-folding-dryer`)**: `coupang_query` 를 `유닉스 접이식 헤어드라이어 1700W` → **`유닉스 헤어드라이어 UN-A1690`** 으로 변경. 같은 `product_id 237746555` / `vendor_item_id 4902730008`(25,710원)이 새 검색어 상위 10건에 안정적으로 나옵니다(가격·ID 변동 없음).
- **써지오 개별 멀티탭 3구 DH-2039-RT(`digital-seojio-multitap-3`)**: 1.3m 로켓 옵션(`vendor_item_id 3129309748` · 8,700원)이 12-22 이후 파트너스 검색에 나오지 않아, **같은 옵션(1.3m 혼합색상 1개, `itemId 76831341`)의 살아있는 판매처** `vendor_item_id 95860817714`(일반배송 · 무료배송 **14,000원**)로 교체하고 검색어를 `써지오 개별 멀티탭 3구 DH-2039-RT 혼합색상 1개` 로 바꿨습니다. `unit_price`(1개당 14,000원) · `note` · `cautions` 갱신, 직전가 14,000원으로 리셋(판매처 변경으로 인한 가짜 상승률 방지). 최저가는 네이버 8,700원(1.3m 화이트 · 확인일 12-22)입니다.
- **다우니 초고농축 섬유유연제 리필 4.1L(`living-downy-softener-refill`)**: `note` 의 옛 고정가 `19,710원` 문구 제거 → `쿠팡은 4.1L×1개 옵션을 하루 3회 자동 갱신(로켓배송·배송비 별도), G마켓 25,890원·무료배송, 네이버 카탈로그 최저 26,400원·무료배송(피다몰) 기준입니다.`
- **액센 U52 64GB(`digital-axen-u52-64`)**: 12-28 19:50 배치까지 정상 수집(19,500원)되던 64GB 옵션(`vendor_item_id 88205974683`)이 12-29 오전부터 검색 응답에 보이지 않습니다(64GB 명시 검색어에도 같은 상품의 32GB 옵션만 노출 → 일시 품절·색인 제외 추정). 64GB 옵션·`product_id`/`vendor_item_id` 는 그대로 유지하고, 회복 시 재시도 로직으로 자동 반영되게 두었습니다.
- 테스트: `python3 -m unittest discover -s tests -v` (21개 — 재시도 2개 추가, 써지오 고정 vid 갱신).

## data/compare.json (schema_version 3)

- v3 추가 필드: `sort_options[]`, `categories[].pending_note`, `items[].category_key`(living/kitchen/appliance/digital/beauty/food), `subcategory`, `rank`, `global_rank`, `unit_price {label, value}`, `match {brand, model_code, spec, exclude}`, `same_product_flag`, `offers[].coupang_query`·`product_id`·`match_type`·`match_label`, `offers[].pending_note`·`shipping_fee`·`goodscode`·`url_type`.
- `offers[]`는 4개 슬롯(`coupang` · `gmarket` · `naver` · `11st`)을 항상 가집니다. 가격이 없는 슬롯은 `status: "pending"`(준비 중/승인 대기)이며 카드 미니표에는 가격이 있는 몰만 표시합니다.

```json
{
  "schema_version": 3,
  "service": { "name": "소소햄이 추천하는 가격비교", "tagline": "..." },
  "generated_at": "2026-12-19T12:25:14+09:00",
  "updated_date": "2026-12-19",
  "disclosure": "이 페이지의 링크를 통해 구매하시면 운영자에게 일정액의 수수료가 제공되며, 구매 가격에는 추가 비용이 없습니다.",
  "programs": ["쿠팡 파트너스", "링크프라이스(G마켓·11번가)", "네이버(가격 확인용·제휴 아님)"],
  "linkprice": {
    "endpoint": "https://newtip.net/click.php",
    "affiliate_code": "A100712343",
    "l": "9999", "l_cd1": "3", "l_cd2": "0",
    "merchants": {
      "gmarket": { "code": "gmarket", "label": "G마켓", "approved": true },
      "11st": { "code": "11st", "label": "11번가", "approved": true }
    }
  },
  "request_form_url": "",
  "categories": [{ "key": "all", "label": "전체" }, "..."],
  "items": [
    {
      "id": "nexover-humidifier", "model": "넥소버 가습기",
      "category_key": "humidifier", "category_label": "가습기",
      "image_url": "assets/thumbs/nexover-humidifier.jpg",
      "cheaper": "G마켓", "cheaper_platform": "gmarket", "cheaper_price": 23160,
      "cheaper_amount": 1740, "savings_pct": 7.0,
      "price_drop": false, "price_change": false,
      "cautions": [],
      "offers": [
        { "platform": "coupang", "kind": "coupang", "price": 24900, "shipping": "일반배송 · 무료배송",
          "checked_at": "2026-12-19", "status": "ok", "price_change": 0, "change_pct": 0,
          "url": "https://link.coupang.com/re/AFFSDP?...&lptag=AF3372225...", "product_id": 7047804826 },
        { "platform": "gmarket", "kind": "linkprice", "merchant": "gmarket", "price": 23160,
          "shipping": "무료배송(1.5만원 이상)", "checked_at": "2026-12-18", "status": "ok",
          "price_change": 0, "change_pct": 0,
          "target_url": "https://item.gmarket.co.kr/Item?goodscode=2742313454" },
        { "platform": "naver", "kind": "direct", "status": "untracked" },
        { "platform": "11st", "kind": "linkprice", "merchant": "11st", "status": "pending" }
      ]
    }
  ]
}
```

- `offers[]`는 4개 슬롯(`coupang` · `gmarket` · `naver` · `11st`)을 항상 가집니다.
- `status`: `ok`(정상) · `recheck`(재확인 필요) · `expired`(가격 미확인) · `changed`(상품 변경 · 재확인) · `pending`(승인 대기) · `untracked`(가격 미등록)

## 쿠팡 하루 3회(08·13·19시 KST) 자동 갱신 — GitHub Actions

- 워크플로: `.github/workflows/refresh-coupang.yml`
  - `cron: '0 23,4,10 * * *'` — UTC 23:00 = 08:00 KST · UTC 04:00 = 13:00 KST · UTC 10:00 = 19:00 KST, `workflow_dispatch` 수동 실행 겸용
  - `permissions: contents: write` — `data/compare.json` 이 바뀐 경우에만 커밋·푸시 → Vercel 자동 재배포
  - 저장소 Secrets: `COUPANG_ACCESS_KEY` · `COUPANG_SECRET_KEY` (쿠팡 파트너스 API 키와 같은 값, 로그·파일 어디에도 출력하지 않음)
- 스크립트: `scripts/refresh_coupang_prices.py`
  - `data/compare.json` 각 상품 `offers[]` 중 쿠팡 offer(`kind=coupang` / `platform=coupang`)만 갱신합니다. G마켓·네이버·11번가 offer 는 건드리지 않습니다.
  - 검색어: `offer.coupang_query` → `offer.query` → `item.coupang_query` → `item.model` 우선순위.
  - 기존 `offer.product_id` 와 일치하는 검색 결과만 반영합니다(오탐 방지). 일치 상품이 없거나 API 오류면 **기존 값을 그대로 보존**합니다.
  - 같은 `product_id` 안에 옵션·판매자별 가격이 여러 건(예: 텀블러 1개 8,050원 vs 5개 34,450원)일 수 있으므로 **`offer.vendor_item_id`와 `vendorItemId`가 정확히 같은 후보 1건만** 반영합니다(`pick_same_pid`). 이번 응답에 그 `vendorItemId`가 없으면 다른 옵션·최근접 가격으로 폴백하지 않고 **기존 값 보존**(`vendor_item_not_found`).
  - `vendor_item_id`가 없는 기존 데이터는 `offer.url`의 `vendorItemId`를 사용하고, 둘 다 없으면 갱신하지 않고 보존합니다(`no_vendor_item_id`). 갱신 성공 시 `offer.vendor_item_id`를 저장합니다.
  - 갱신 필드: `price` · `shipping` · `checked_at`(YYYY-MM-DD KST) · `updated_at`(ISO 8601 KST) · `previous_price`(갱신 직전 가격, `prev_price` 와 같은 값) · `price_change` · `change_pct` · `url`(파트너스 딥링크) · `product_name` · `is_rocket` · `is_free_shipping` · `deal_alert`
  - 상품 요약 재계산: `cheaper` · `cheaper_platform` · `cheaper_price` · `cheaper_amount` · `savings_pct` + 최저가 별칭 `best_price` · `best_mall`, `price_drop` · `price_change` · `deal_alert` · `updated_at`
  - 성공한 갱신이 하나라도 있을 때만 `data/compare.json` 을 저장합니다. 전부 실패하면 종료 코드 1과 함께 파일을 그대로 둡니다.
  - 로컬 실행: `COUPANG_ACCESS_KEY=… COUPANG_SECRET_KEY=… python3 scripts/refresh_coupang_prices.py [--dry-run]`
  - 테스트: `python3 -m unittest discover -s tests -v`

## 수동 가격 갱신 (`fetch_prices.py` — 쿠팡 + 수동 확인가 파일, 초기 버전)

```bash
COUPANG_PARTNERS_ACCESS_KEY=... COUPANG_PARTNERS_SECRET_KEY=... \
  python3 fetch_prices.py --data data/compare.json --manual manual_prices.json
```

- **쿠팡**: 쿠팡 파트너스 Search API로 상품을 다시 조회합니다.
  - 저장된 `product_id`와 일치하는 상품만 갱신(오탐 방지).
  - 같은 이름인데 `product_id`가 바뀌면 `changed`(상품 변경 · 재확인)로 표시하고 가격 하락 비교를 하지 않습니다.
  - 검색 실패·일치 상품 없음 → **기존 가격 유지 + `recheck`(재확인 필요)**.
- **G마켓·네이버(수동 확인가)**: `manual_prices.json`이 있으면 반영하고, 없거나 `checked_at`이 3일을 넘기면 기존 가격 유지 + `recheck`, 7일을 넘기면 `expired`.
- 모든 가격 변경은 `prev_price` 대비 `price_change`·`change_pct`로 기록되며, `change_pct ≤ -15%`면 `deal_alert: true`(데일리 딜 소재 후보).
- `--dry-run`으로 파일을 쓰지 않고 결과만 확인할 수 있습니다.

`manual_prices.json` 예시:

```json
{
  "nexover-humidifier": {
    "gmarket": { "price": 23160, "checked_at": "2026-12-19", "shipping": "스타배송 · 1.5만원 이상 무료배송" }
  }
}
```

구 버전 예시(하루 1회) — 현재 운영은 위 `refresh-coupang.yml` 이 쿠팡 가격을 하루 3회(08·13·19시 KST) 갱신합니다.

```yaml
name: price-update
on:
  schedule: [{ cron: "0 0 * * *" }]   # 09:00 KST
  workflow_dispatch:
jobs:
  update:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: python3 fetch_prices.py --data data/compare.json
        env:
          COUPANG_PARTNERS_ACCESS_KEY: ${{ secrets.COUPANG_PARTNERS_ACCESS_KEY }}
          COUPANG_PARTNERS_SECRET_KEY: ${{ secrets.COUPANG_PARTNERS_SECRET_KEY }}
      - run: |
          git config user.name "price-bot"
          git config user.email "actions@users.noreply.github.com"
          git add data/compare.json
          git diff --cached --quiet || git commit -m "chore: daily price update"
          git push
```

## 대가성 고지

> 쿠팡 파트너스 · 링크프라이스(G마켓) · 네이버(가격 확인용·제휴 아님) — 이 페이지의 링크를 통해 구매하시면 운영자에게 일정액의 수수료가 제공되며, 구매 가격에는 추가 비용이 없습니다. 네이버 링크는 수수료가 없는 가격 확인용입니다.

- 쿠팡 BI·공식 로고는 사용하지 않고 텍스트 표기만 사용합니다.
- 추적 코드·분석 도구·외부 리소스는 넣지 않았습니다.
