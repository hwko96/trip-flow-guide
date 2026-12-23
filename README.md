# 트립플로우 (TripFlow) — 여행 가이드 · 실시간 교통 연동 사이트

여행 후기·일정표·실시간 교통 연동·추천을 한 사이트에 담은 **정적 사이트 MVP**입니다.
빌드 도구 없이 HTML/CSS/JS/JSON만으로 동작하며, GitHub Pages에서 바로 서비스할 수 있습니다.

- 라이브: <https://hwko.kr/>
- 저장소: <https://github.com/hwko96/trip-flow-guide>
- 커스텀 도메인: `hwko.kr` (저장소 루트 `CNAME`)

---

## 1. 무엇이 들어 있나

| 페이지 | 내용 |
| --- | --- |
| `index.html` | 히어로, **실시간 교통·코스 빠른 추천 위젯**, 지역/테마/검색 필터가 있는 가이드 허브, 교통 연동 안내 · **모바일(<768px)에서는 ‘내 여행’ 홈으로 열림** |
| `guides/index.html` | 전체 가이드 목록 |
| `guides/jeju-east.html` | 제주 동부 대중교통 2박 3일 (샘플) |
| `guides/busan.html` | 부산 1박 2일 KTX·해변열차 (샘플) |
| `guides/tokyo.html` | 도쿄 3박 4일 공항철도·지하철 (샘플) |
| `planner.html` | **플랜 작성 스튜디오** — 지도와 함께 일정을 만드는 편집기 (모바일에서는 실시간 이동 모드) |
| `community.html` | **커뮤니티** — 여행자들이 올린 여행기 피드 (국내/해외 · 최신/인기 · 검색 · 좋아요 · 로그인) |
| `trip.html?id=…` | **커뮤니티 여행기 뷰어** — 본문·경로 지도·일차 타임라인·좋아요·공유·내 플랜으로 복사 |
| `live.html` | **공유된 플랜의 이동 모드** — `#plan=` 링크 또는 홈 카드의 `?plan=<저장 id>`로 열리는 모바일 라이브 컴패니언 |
| `about.html` | 서비스 소개 |
| `privacy.html` | 개인정보처리방침 (쿠키·애드센스·제3자 지도 안내) |
| `contact.html` | 문의 안내 |
| `404.html` | 오류 페이지 |
| `sitemap.xml` · `robots.txt` · `ads.txt` | 검색/광고 기본 파일 |

가이드 페이지에는 다음 기능이 붙어 있습니다.

1. **여정 타임라인** — 출발/이동/스팟/식사/숙소를 시간 순서로 정리 (요금·소요 시간 포함)
2. **실시간 교통 패널** — 이동 구간마다 네이버 지도 · 카카오맵 · 구글 지도 대중교통 딥링크 + 구간별 새로고침
3. **구간별 교통 시간표** — 노선 표식(101, KTX, 스카이라이너)과 지도 딥링크를 한 줄에서 확인
4. **추천 패널** — 이동 스타일(뚜벅이/가족/가성비/미식/자연) × 시간대(오전/오후/저녁) 필터
5. **대안 코스, 준비물 체크리스트, FAQ(구조화 데이터 포함)**
6. **광고 슬롯** — 홈 피드 · 본문 중간(1일차/2일차 사이) · 본문 끝 (`min-height`로 CLS 방지, AdSense 미설정 시 조용한 자리만 유지)
7. **경로 지도** — Leaflet + OpenStreetMap 인터랙티브 지도 (일차 필터·구간 선택과 동기화, 수단별 선 스타일, 번호 마커)
8. **모바일 라이브 컴패니언** — 단계 완료, 시간 밀림 대응(+15/+30/+60분), 플랜B 교체, 내 위치

---

## 1-1. 디자인 원칙 (반응형 듀얼 페르소나)

| 화면 | 성격 | 핵심 |
| --- | --- | --- |
| 768px 이상 | 에디토리얼 매거진 | 오프화이트 종이(#FAFAF8), 먹색(#121212), 1px 헤어라인, 세리프 라틴 표제 + 산세리프 한글, 비대칭·균등 매거진 그리드, 넓은 판면 |
| 768px 미만 (홈) | **내 여행 (상용 여행 앱)** | `index.html` 이 100dvh 홈(`js/shelf.js` + `css/mobile-app.css`)으로 바뀝니다. 흰 바탕에 가로 스냅 여행 카드(진행 막대·`계속 보기 →`)와 `+ 새 여행 일정 만들기` CTA. `?view=web` 은 기존 매거진 홈 |
| 768px 미만 (가이드·이동 모드) | **일정 카드 덱** | 웹 기사 DOM을 통째로 가리고 전용 앱 셸로 갈아탑니다. 흰 카드(20px 모서리) 위에 `1일차` 알약 · `p.01 / 23` · 시간 · 제목 · 본문 · 팁 · 이동 카드, 완료하면 초록 `✓ 방문 완료` 배지. 아래 `✓ 도착·완료` + `지도·기록·이슈·더보기` 독 |
| 768px 미만 (커뮤니티·여행기·플래너·안내) | **흰 바탕 앱 톤** | 앱 셸이 아닌 페이지도 같은 흰 바탕·연회색 면·파랑 포인트를 씁니다. 카드(20px 모서리·옅은 그림자), 회색 알약 칩, 파랑 주요 버튼, 흰 탭바·연회색 푸터. `css/mobile-app.css` 27절이 `body` 토큰만 갈아 끼움 |

- 데스크톱은 먹색·헤어라인의 에디토리얼 매거진, 모바일 앱은 흰 바탕(`#FFFFFF`)·연회색 면(`#F7F8FA`)·파랑 포인트(`#2563EB`)·초록 완료(`#10B981`)입니다. `html[data-app="on"]` 안과, 커뮤니티·여행기·플래너·안내 페이지의 `<768px`(본문 `body` 범위)에서 공통 토큰(`--ink`·`--accent` 등)을 앱 팔레트로 갈아 끼웁니다.
- 모바일 앱은 그림자·여백·굵은 위계로 읽히게 하고, 이모지 대신 1.7px 선 SVG를 씁니다. 아이콘은 `tools/build.py`의 `MODE_ICON`·`app_icon`.
- 광고 슬롯은 데스크톱 기사 판면에만 두고, 앱 셸 안에서는 숨깁니다.

### 1-2. 모바일 — 내 여행(홈) → 일정 카드(가이드·이동 모드) (< 768px)

**① 홈 = 내 여행 (`index.html`, `js/shelf.js`)**
- 100dvh 한 화면, 세로 스크롤 없음. `html[data-app="on"]` 이 첫 페인트 전에 켜집니다.
- **내가 만든 일정**(`localStorage: tripflow_custom_plans`) → **가이드 3장** 순으로 가로 `scroll-snap` 레일에 놓입니다. 카드를 누르면 바로 열립니다(가이드는 그 가이드 페이지, 내 일정은 `live.html?plan=<id>`).
- 카드: 위쪽 연한 색 면에 노선 그래픽, 아래에 `국내 · 제주 동부` / 제목 / `1일차 ~ 3일차 · 23개 스팟` / 진행 막대 / `0 / 23 완료` · `시작하기 →`(시작 전) `계속 보기 →`(진행 중) `다시 보기 →`(완료). 진행은 현장 기록(`tripflow_field_v1`)의 체크인 수로 계산합니다 — 서버가 필요 없습니다.
- 화면 아래 고정 CTA `+ 새 여행 일정 만들기`, 그 아래 `진행 상황은 이 기기에 저장됩니다`.
- `?view=web` 으로 열면 모바일에서도 기존 매거진 홈을 그대로 봅니다(비상용).

**② 가이드·이동 모드 = 일정 카드 덱 (`js/mobile-app.js` + `css/mobile-app.css`)**
- 기사·헤더·푸터·탭바를 숨기고 `data-app-shell` 만 남깁니다(100dvh, 세로 스크롤 없음).
- **위**: `‹ 내 여행` · 여행 제목 · `ⓘ 정보` / `1일차 2/9` `2일차 0/8` `3일차 0/6` 알약 탭 / 오늘 진행 막대.
- **가운데**: 연회색 무대 위 흰 카드(20px 모서리). 머리에 `1일차` 알약 · `p.01 / 23`, 그 아래 시간(30px, tabular) → 제목(23px) → 분류 알약(`출발`·`이동`·`스팟`·`식사`·`숙소`)와 메타 → 본문(16px) → 연회색 팁 블록 → 이동 카드(`101번 … · 46분 · 2,000원`, `지도·상세 ›`) → `다음` 미리보기. 각 일차의 첫 카드에는 그날 제목이 붙습니다.
- **완료**: `✓ 도착·완료`를 누르면 카드 머리에 초록 `✓ 방문 완료` 배지가 뜨고, 시간이 흐려지고, 진행 막대·탭 숫자가 오르며 0.3초 뒤 다음 카드로 넘어갑니다(한 번 더 누르면 취소).
- **좌우 슬라이드**: 카드가 손가락을 따라 밀리고(끝에서 저항·빠른 튕김 인식), 56px을 넘기면 다음/이전 카드로 스냅합니다. `‹ 이전` / `다음 ›` 버튼·목록 시트·좌우 화살표 키도 같은 트랙을 움직입니다.
- **엄지 존**: `‹ 이전` · 파란 `✓ 도착·완료`(52px) · `다음 ›` + `지도`(지도/목록 시트) · `기록`(현장 기록) · `이슈`(일정 변경) · `더보기`(주변·알람·구간·인쇄용 일정표).
- **시트**(지도·목록·기록·이슈·도구·정보): 같은 흰 톤(24px 상단 모서리, 회색 손잡이, 파랑 포인트, 검정 알약 탭).
- **정보 시트**: 기사 머리말에서 걷어낸 개요·예산·준비물·포인트. `?view=web` 은 모바일에서도 기사 판면 그대로(비상용).
- 데스크톱(≥768px)에서는 홈·앱 셸이 그려지지 않습니다. 스타일은 `css/mobile-app.css` 하나에만 있어 웹 판면과 섞이지 않습니다.

**③ 나머지 페이지 = 흰 바탕 앱 톤 (`css/mobile-app.css` 27절)**
- `community.html` · `trip.html` · `planner.html` · `guides/index.html` · `about` · `privacy` · `contact` · `404` 는 앱 셸을 쓰지 않고, `<768px` 에서 `body` 토큰을 흰 바탕 팔레트로 바꿔 같은 톤을 냅니다.
- 상단 바·탭바를 흰 톤으로, 피드·타임라인·지도 카드를 20~22px 모서리 카드로, `.btn--solid` 와 라이브 바 주요 버튼을 파랑(`#2563EB`), 완료를 초록(`#10B981`)으로 맞췄습니다. 일차 머리글은 `1일차` 파란 알약이 됩니다.
- 데스크톱(≥768px) 판면은 이 절의 영향을 받지 않고 그대로입니다.

### 1-3. 모바일 한 손 조작 (나머지 페이지)

| 요소 | 동작 | DOM 훅 |
| --- | --- | --- |
| 스와이프 카드 | 홈 첫 화면의 가이드 카드·추천 스팟·대안 코스가 가로 스냅 캐러셀 (`scroll-snap-type: x mandatory`, 다음 카드가 살짝 보임) | `.rail`, `.spot-grid`, `.alt-list` |
| 엄지 독 | 이동 모드에서 탭바 바로 위에 큰 버튼 두 개만: **지금 단계 + 완료**(56px)와 **도구**(56px). 나머지 도구는 시트 안으로 옮겼습니다 | `.livebar`, `[data-live-done]`, `[data-sheet-open="tools"]` |
| 현장 도구 시트 | 주변 추천 · 일정 알람 · 현장 기록 · 이슈 대응을 108px 카드 4개로, 지연 조정(+15/+30/+1시간/원래대로)과 플랜B · 내 위치를 아래에. 하단 닫기 버튼 | `.sheet--tools`, `.toolcard`, `.toolchip`, `.toolrow` |
| 바텀 시트 | 손잡이를 끌어내리거나 스크림·Esc·닫기로 닫힘. 열린 동안 배경 스크롤 잠금 | `[data-sheet-layer]`, `[data-sheet-close]`, `[data-sheet-grab]` |
| 일차·보기 전환 | **상단 고정 서브헤더**로 올렸습니다(하단 화면을 먹지 않음). `타임라인/실시간 교통/추천 스팟` 세그먼트 + 좌우로 넘기는 `전체/1일차…` 칩(40px) | `[data-day-tab]`, `[data-view-tab]`, `[data-view]`, `.daytabs` |
| 페이지 넘김 | 일차 카드 아래 `이전 날 / 다음 날`(44px)과 본문 좌우 스와이프로 책장을 넘기듯 이동. 지도·가로 캐러셀 위에서는 동작하지 않습니다 | `[data-day-pager]`, `js/guide.js` |
| 구간 시트 | 이동 구간 카드를 탭하면 큰 지도 버튼 3개 + 실시간 새로고침 + 요금·환승 팁 시트 | `[data-leg]`, `[data-leg-when]`, `[data-leg-tip]` |
| 실시간 요약 | 페이지의 구간 상태를 중복 없이 세어 `실시간 3/10 · 예상 10` 표시 | `[data-live-refresh]`, `[data-live-count]` |

### 1-4. 지도 · 플랜 스튜디오 · 라이브 컴패니언

| 화면 | 무엇을 하나 | DOM 훅 |
| --- | --- | --- |
| 가이드 지도 | 데스크톱은 타임라인 위에 430px, 모바일은 240px(‘지도 크게’로 64vh). 일차 세그먼트를 고르면 그날 동선으로 확대, 구간 카드를 누르면 해당 구간으로 이동 | `[data-routemap]`, `[data-map-canvas]`, `[data-map-expand]`, `[data-day-tab]` |
| 완료 트래커 | 단계 카드의 **완료** 버튼 또는 하단 바의 완료 버튼. 완료한 단계는 흐려지고 ‘현재 구간’이 지도·하단 바에서 함께 넘어감 | `[data-step-id]`, `[data-step-done]`, `[data-live-done]`, `[data-live-now]` |
| 시간 밀림 대응 | `+15분` `+30분` `+1시간` `원래대로` — 남은(완료하지 않은) 단계의 출발 시각과 구간 시각표를 즉시 다시 계산. 완료한 단계는 그대로 둠 | `[data-live-shift]`, `[data-live-delay]`, `[data-leg-depart]`, `[data-tt-time]` |
| 플랜B | 구간에 준비된 대안(`leg.alt`)을 1탭 교체. 지도 선·요약·시간표가 같이 바뀌고 `플랜B` 배지가 붙음 | `[data-live-planb]`, `[data-planb-item]`, `[data-planb-apply]` |
| 내 위치 | `navigator.geolocation`으로 지도에 내 점 + 정확도 원 표시. 권한 거부·실패 시 이유를 토스트로 안내 | `[data-live-locate]` |
| 플랜 스튜디오 | 왼쪽 편집기(제목·지역·테마·일차, 단계/구간 추가·수정·순서·삭제) + 오른쪽 Leaflet 지도·실시간 요약. 지도를 눌러 좌표를 찍어 지점 추가 | `[data-studio]`, `[data-editor]`, `[data-pstep]`, `[data-addstep]`, `[data-pick]` |
| 저장·공유·내보내기 | `localStorage`(`tripflow_custom_plans`) 저장 / `live.html#plan=…` 공유 링크 / `tools/build.py` 스키마 JSON 다운로드 / **커뮤니티 게시** | `[data-shareplan]`, `[data-shareurl]`, `[data-exportjson]`, `[data-publishcommunity]` |

**지도는 CDN 없이 동작합니다.** Leaflet 1.9.4 를 `vendor/leaflet/` 에 넣어 두었고(`leaflet.js` · `leaflet.css` · `images/`),
타일은 OpenStreetMap 공개 타일을 씁니다. 타일이 막히면(오프라인·차단) 지도는 종이 격자 배경으로 떨어지고
경로선·마커는 그대로 남습니다(`[data-map-note]` 안내). 상업적으로 트래픽이 커지면 OSM 타일 사용 정책에 맞춰
자체 타일 서버나 상용 타일로 바꾸세요.

### 1-5. 커뮤니티 · 회원 · 광고

| 기능 | 내용 | DOM 훅 / 파일 |
| --- | --- | --- |
| 여행기 피드 | 국내/해외 · 최신/인기 · 검색 · 테마 태그, 작성자·날짜·일수·좋아요·조회·경로 요약 | `community.html`, `js/community-page.js` |
| 회원 | 이메일 로그인·닉네임 가입·로그아웃, 내 여행기 드로어(삭제 포함) | `js/community-ui.js`, `js/community-db.js` |
| 게시 | 플랜 스튜디오의 **커뮤니티에 게시하기** → 로그인 확인 → DB 저장 → `trip.html?id=…` | `[data-publishcommunity]` |
| 여행기 뷰어 | 본문·전체 경로 지도·일차 타임라인·좋아요·공유 링크·**내 플랜으로 복사**·모바일 라이브 모드 | `trip.html`, `js/trip-page.js` |
| 데이터 | Supabase 설정 시 실제 DB·Auth, 미설정 시 `data/community-demo.json` + `localStorage` | `js/config.js`, `supabase/schema.sql` |
| 광고 | `adsenseClient` 설정 시 AdSense 로드, 미설정 시 CLS 0 인 빈 자리 | `js/adsense.js` |

### 1-6. GPS 주변 추천 · 일정 알람 (모바일 이동 모드)

모바일(<768px) 라이브 컴패니언에서만 나오는 기능입니다. 데스크톱 매거진 판면은 그대로입니다.

| 기능 | 내용 | DOM 훅 / 파일 |
| --- | --- | --- |
| 내 주변 추천 | `navigator.geolocation` 좌표에서 큐레이션 장소까지 Haversine 직선거리 + 도보 4.2km/h·버스 추정 시간. 가까운 순·시간대 적합도로 정렬해 가로 카드 6장 + 전체 시트(종류 필터: 맛집·카페·명소·코스) | `js/nearby.js`, `data/places.json` |
| 위치 대체 | 권한 거부·실패·데스크톱이면 `기준 바꾸기`에서 지역 기준점(성산일출봉·해운대·우에노)을 골라 같은 데이터로 동작. 현재 위치가 큐레이션 지역에서 60km 이상이면 그 사실을 적고 기준점 선택을 권함 | `[data-near-locate]`, `[data-near-basis]`, `[data-near-region]` |
| 시간대 | 아침 06–11 · 점심 11–14 · 오후 14–18 · 저녁 18–21 · 야간 21–06 자동 판정 + `지금/아침/점심/오후/저녁/야간` 칩으로 수동 전환. 영업시간(브레이크 포함)과 겹치는 곳을 위로 올리고 닫는 곳은 아래 묶음 | `[data-near-slot]`, `[data-near-where]`, `[data-near-state]` |
| 지도 연동 | 추천 장소를 종류별 표식(맛집 초록 테두리·카페 점선·코스 사각)으로 지도에 겹쳐 표시. 카드의 `지도`를 누르면 그 지점으로 이동 | `rm-near`, `[data-near-focus]`, `trip-map.js`의 `setNearby` |
| 일정에 추가 | `일정에 추가` → 현재 시각·현재 단계에서 이동 시간을 더해 5분 단위로 끼워 넣고, 시간표 순서를 지키는 자리에 삽입. 지도 경로선·완료 진행률이 바로 갱신되고, 카드에 외부 지도(네이버·카카오·구글) 링크가 함께 있음 | `[data-near-add]`, `js/live.js` 타임라인 렌더 재사용 |
| 출발 알람 | 다음 일정마다 `10분 전 / 15분 전 / 정시 / 끔` 1탭 설정, 5·10·20·30분 타이머, 시각 직접 지정. 울릴 때 화면 배너 + Web Audio 두 음 차임 + `navigator.vibrate` + (허용 시) 브라우저 알림. 설정은 `localStorage`(`tripflow_alarms_v1`)에만 저장 | `js/alarms.js`, `[data-live-alarm]`, `[data-alarm-banner]` |
| 한계 (UI에도 표기) | 웹/PWA 알람은 **화면(탭)이 켜져 있는 동안**만 울립니다(백그라운드 푸시 아님). `manifest.webmanifest` + 아이콘으로 홈 화면에 추가할 수 있게 해 두었고, 정확한 알림이 필요하면 휴대폰 기본 시계 앱 알람을 함께 쓰도록 안내합니다 | `manifest.webmanifest`, `assets/icon-192.png`·`icon-512.png` |

주변 추천 데이터는 `data/places.json` 하나만 고치면 됩니다. 지역(`regions[].center`)과 장소(`lat`·`lng`·`hours`·`slots`·`stayMin` 등)를 추가하고
`python3 tools/build.py` 를 실행하면 `js/places-data.js` 가 다시 만들어집니다(스크립트로 넣어 두어 `fetch` 없이 동작 — `file://` 에서도 표시).
영업시간·요금은 **2026-12 기준 정리값**이라 실제 운영 정보로 바꿔 쓰세요.

### 1-7. 역할 분리 — 웹은 플랜, 앱은 현장 동선 관리

| 화면 | 역할 | 무엇을 하나 |
| --- | --- | --- |
| `planner.html` (PC 웹) | **플랜 작성** | 일차·단계·이동 구간을 만들고 고치고 저장·공유·내보내기. 상단에 역할 안내(`.studio__role`)와 이동 모드 링크 |
| `live.html` (모바일 앱) | **실시간 동선 관리 · 현장 기록 · 이슈 대응** | 웹에서 만든 플랜을 따라가며 단계 완료·시간 밀림·플랜B·주변 추천·알람·**현장 기록**·**이슈 대응** |
| `guides/*.html` 모바일 | 같은 현장 도구 | 가이드 샘플 플랜으로 동일한 라이브 바·주변 추천·기록·이슈 흐름 사용 |

### 1-8. 현장 기록 · 이슈 대응 (모바일)

| 기능 | 내용 | DOM 훅 / 파일 |
| --- | --- | --- |
| 단계별 기록 줄 | 모든 단계 카드에 `기록 · 이슈` 버튼과 체크인 시각·상태 칩·메모 미리보기가 붙습니다 | `js/field.js`, `[data-field-row]`, `[data-field-open]`, `[data-issue-open]` |
| 체크인 · 실제 소요 | `도착 · 완료로 기록` → 완료 시각이 체크인으로 남고, 실제 소요를 10·20·30·45·60분 칩이나 직접 입력으로 기록 | `[data-field-done]`, `[data-field-actual]`, `[data-field-actual-input]` |
| 한줄 메모 | 단계마다 120자 메모(대기·맛·다음에 할 것). 단계 카드에 바로 보입니다 | `[data-field-memo]`, `[data-field-memosave]` |
| 상태 표시 | `대체됨`(파란 왼선) · `건너뜀`(회색 취소선) · `변경됨`(금색 왼선) — 기록·이슈 처리 결과가 카드와 지도에 반영 | `.fstatus`, `[data-field-state]` |
| 출발 시각 조정 | 단계의 출발 시각을 직접 바꾸면 이후 단계 시각이 같은 차이만큼 함께 밀리거나 당겨짐 | `[data-field-timetime]`, `[data-field-timesave]` |
| 변경 이력 · 되돌리기 | 언제 무엇을 왜 바꿨는지(대체·건너뜀·시각 변경 + 사유) 남고, 스냅샷으로 `되돌리기` | `.changelist`, `[data-change-undo]` |
| 사진 · 영상 | 단계마다 `사진 · 영상 추가`(이미지·영상 여러 개) → 3열 썸네일과 단계 카드 미리보기. 데모 모드에서는 작은 사진(≤180KB)을 dataURL로 `localStorage`에, 영상·큰 파일은 이름·형식만 보관(이번 세션 objectURL 미리보기). Supabase Storage 연결 시 `item.url`만 업로드 주소로 바꾸면 됩니다 | `[data-field-media]`, `.mediagrid`, `.step__media` |
| 내보내기 | `JSON 내려받기`(일정·실제 시각·메모·사진 정보·변경 이력) / `요약 복사`(여행기 붙여넣기용 텍스트) / `인쇄용 일정표` | `[data-field-export]`, `[data-field-copy]`, `[data-book-preview]` |
| 이슈 프리셋 | `휴무·대기 김` / `날씨·우천` / `교통 지연` / `일정 단축` — 라이브 바 `이슈` 또는 단계별 `이슈` 버튼 | `[data-live-issue]`, `[data-issue]` |
| 대체 추천 | 고른 이슈에 맞춰 GPS 거리·현재 시간대 영업 여부·이슈 적합도(실내/맛집/짧은 머무름)로 다시 줄 세운 후보 5곳과 이유 문구 | `TripNearby.recommendFor()` |
| 교체 · 건너뛰기 · 지연 | `이 대안으로 교체` → 단계 내용·구간이 바뀌고 지도 경로가 다시 그려지며 이동·머무름 차이만큼 이후 출발 시각이 재계산. `이 일정 건너뛰기` → 이후 시각이 당겨지고 상태가 `건너뜀`. `+10/20/30분 미루기`도 같은 경로로 기록 | `[data-alt-swap]`, `[data-issue-skip]`, `[data-issue-delay]` |
| 저장 | 기록·변경 이력은 `localStorage`(`tripflow_field_v1`)에 플랜별로 저장되어 새로고침해도 남습니다 | `js/field.js` |

### 1-9. 인쇄용 일정표 — 기록과 사진을 한 장씩

| 기능 | 내용 | DOM 훅 / 파일 |
| --- | --- | --- |
| 책 페이지 | 가이드·이동 모드의 하루가 따뜻한 종이 페이지가 되고, `CHAPTER 01 · 1일차 · p.01 / 03` 머리글과 페이지 넘김 버튼이 붙습니다 | `.day`, `.day__page`, `.daypager` |
| 미리보기 | 표지 → 일차별 CHAPTER → 맺음말. 체크인 시각·실제 소요·한줄 기록·사진이 그대로 실립니다. `js/book.js` | `[data-book-open]`, `[data-book-preview]`, `window.TripBook.open()` |
| 인쇄 · PDF | 미리보기 상단 `인쇄 · PDF` → 브라우저 인쇄. 표지는 한 장, 일차는 페이지마다 나뉘고 항목은 잘리지 않습니다 | `[data-book-print]`, `@media print` |
| 상품화 확장 지점 | 권당 표지·판형·종이·제본을 고르는 주문 화면, PDF 업로드 후 인쇄 주문(POD) API 연동을 붙일 자리입니다 | `js/book.js` |

---

## 2. 폴더 구조

```
.
├─ index.html                ← tools/build.py 가 생성 (직접 수정 금지)
├─ guides/
│  ├─ index.html             ← 생성됨
│  ├─ jeju-east.html         ← 생성됨
│  ├─ busan.html             ← 생성됨
│  └─ tokyo.html             ← 생성됨
├─ about.html privacy.html contact.html 404.html   ← 생성됨
├─ community.html trip.html  ← 생성됨 (커뮤니티 피드 · 여행기 뷰어)
├─ sitemap.xml robots.txt ads.txt .nojekyll CNAME
├─ manifest.webmanifest     ← 홈 화면에 추가(PWA) 메타데이터
├─ supabase/schema.sql        ← 커뮤니티 DB·회원 스키마 (Supabase SQL Editor)
├─ css/style.css             ← 디자인 (직접 수정)
├─ css/map.css               ← 경로 지도 · 라이브 바 · 플랜 스튜디오 스타일
├─ css/live-tools.css       ← GPS 주변 추천 · 일정 알람 (모바일 전용) 스타일
├─ css/mobile-app.css       ← 모바일(<768px) 홈·일정 카드 앱 셸 + 나머지 페이지 흰 바탕 앱 톤 스타일 (웹 판면과 분리)
├─ vendor/leaflet/           ← Leaflet 1.9.4 로컬 사본 (CDN 장애·오프라인 대비)
├─ js/
│  ├─ config.js              ← 중앙 설정 (Supabase · AdSense · siteUrl)
│  ├─ ui.js                  ← 공통 UI (모바일 메뉴, 바텀 시트, 엄지 독, 실시간 어댑터 공유)
│  ├─ adsense.js             ← AdSense 로더 · 광고 슬롯 초기화 (미설정 시 CLS 0)
│  ├─ community-db.js        ← 커뮤니티 DB 어댑터 (Supabase + Local Demo Mode)
│  ├─ community-ui.js        ← 로그인 모달 · 내 여행기 · 데모 안내 · 게시 흐름
│  ├─ community-page.js      ← 커뮤니티 피드 (필터·검색·좋아요)
│  ├─ trip-page.js           ← 여행기 뷰어 (지도·타임라인·좋아요·복사·라이브 모드)
│  ├─ main.js                ← 메인: 허브 필터 + 빠른 추천 위젯
│  ├─ guide.js               ← 가이드: 교통 마운트, 추천 필터, 목차, 공유/인쇄
│  ├─ trip-map.js            ← Leaflet 경로 지도 (수단별 선, 번호 마커, 내 위치)
│  ├─ live.js                ← 라이브 컴패니언 (완료·시간 밀림·플랜B) + 타임라인 렌더
│  ├─ planner.js             ← 플랜 스튜디오 (편집·저장·공유 링크·JSON 내보내기)
│  ├─ live-page.js           ← live.html (#plan= 공유 링크 · ?plan= 저장 플랜으로 이동 모드 시작)
│  ├─ nearby.js              ← GPS 주변 추천 (거리·시간대·지도 핀·일정 추가)
│  ├─ field.js               ← 현장 기록(체크인·메모·사진·상태) · 이슈 대응(대체·건너뜀·지연)
│  ├─ book.js                ← 인쇄용 일정표 미리보기 · 인쇄/PDF 조판
│  ├─ alarms.js              ← 일정 출발 알람 · 타이머 · 배너·차임·진동
│  ├─ mobile-app.js          ← 모바일 앱 셸: 일정 카드 덱(한 장 = 한 정류장, 알약 탭·진행 막대·완료 배지·좌우 슬라이드)
│  ├─ shelf.js               ← 모바일 홈 내 여행: 저장한 일정 + 가이드 카드, 진행 수치(localStorage)
│  ├─ places-data.js         ← data/places.json → 스크립트 (build.py 생성)
│  ├─ transit-adapter.js     ← 실시간 교통 어댑터 (모듈형)
│  └─ transit-config.js      ← 실시간 교통 설정 (API 키 넣는 곳)
├─ data/
│  ├─ guides/*.json          ← 가이드 원본 데이터 (콘텐츠는 여기서 수정)
│  ├─ places.json            ← 주변 추천 큐레이션 (지역 기준점 · 장소 · 영업시간 · 시간대)
│  ├─ community-demo.json    ← Local Demo Mode 샘플 여행기 (build.py 생성)
│  └─ quick-courses.json     ← 메인 '빠른 추천' 코스 목록
├─ assets/                   ← 에디토리얼 커버·도판 SVG, 파비콘, 홈 화면 아이콘(PNG)
├─ templates/
│  ├─ page.html              ← 공통 레이아웃 (헤더/푸터/메타)
│  └─ pages/*.html           ← 페이지별 본문 템플릿
└─ tools/
   ├─ build.py               ← 정적 생성기 (표준 라이브러리만 사용)
   ├─ check-links.py         ← 내부 링크·앵커·sitemap 검사
   ├─ make-icons.py          ← 홈 화면 아이콘 PNG 생성 (Pillow)
   ├─ smoke-nearby.py        ← 주변 추천·알람 빠른 점검 (개발 반복용)
   └─ verify.py              ← Playwright 브라우저 검증 + 스크린샷
```

> `index.html`, `guides/*.html`, `sitemap.xml`, `robots.txt`는 **생성 파일**입니다.
> 직접 고치면 다음 빌드에서 덮어써지므로 `data/`와 `templates/`를 수정하고 다시 빌드하세요.

---

## 3. 로컬에서 보기

```bash
# 저장소 루트에서
python3 -m http.server 8000
# 브라우저에서 http://localhost:8000
```

`file://`로 열면 JSON(`data/quick-courses.json`)을 읽지 못해 빠른 추천 위젯이 비어 보입니다.
간단한 서버로 여는 것을 권합니다.

### 다시 빌드하기

```bash
python3 tools/build.py
```

- Python 3.8+ 표준 라이브러리만 사용합니다 (별도 설치 없음).
- 가이드 JSON을 고쳤다면 이 명령을 한 번 실행하고 커밋하면 됩니다.
- 커스텀 도메인을 연결했다면 주소를 넘겨 빌드하세요:
  ```bash
  SITE_URL=https://your-domain.com python3 tools/build.py
  ```

---

## 4. 새 가이드 추가하기

### 4-1. JSON 파일 만들기

`data/guides/내-가이드.json` 을 만들고 아래 형식을 따릅니다. (기존 파일을 복사해 고치는 것이 가장 빠릅니다)

```jsonc
{
  "slug": "gyeongju",                  // 파일명·URL (영문 소문자·하이픈)
  "title": "경주 1박 2일 …",            // <title>·h1
  "shortTitle": "경주 1박 2일",
  "subtitle": "한 줄 소개",
  "region": "domestic",                // domestic | overseas
  "regionLabel": "국내",
  "area": "경주 시내", "city": "경주", "country": "대한민국",
  "themes": ["대중교통", "역사"],        // 허브 테마 필터에 자동 반영
  "styles": ["walk", "budget"],        // walk | family | budget | food | nature
  "duration": "1박 2일",
  "budget": "1인 18~24만 원",
  "season": "4~5월 · 9~10월",
  "fit": "이런 사람에게 맞아요",
  "updated": "2026-12-14",
  "cover": "assets/cover-gyeongju.svg",
  "coverAlt": "커버 이미지 설명",
  "summary": "카드·메타 설명에 쓰이는 2~3문장 요약",
  "intro": ["본문 도입 문단 1", "문단 2"],
  "highlights": ["핵심 포인트 1", "핵심 포인트 2"],
  "stats": [{ "label": "총 이동", "value": "약 40km" }],
  "days": [
    {
      "id": "day1", "label": "1일차", "title": "동선 제목", "summary": "이 날의 요약",
      "steps": [
        {
          "time": "09:30",
          "type": "출발",                // 출발 | 이동 | 스팟 | 식사 | 숙소
          "title": "제목",
          "meta": "약 20분 · 1,500원",
          "body": "설명 2~4문장",
          "tips": ["팁 1", "팁 2"],
          "place": { "name": "불국사", "lat": 35.79, "lng": 129.3319 },
                                         // 이동 구간이 아닌 단계(스팟·식사·숙소)도 좌표를 넣으면
                                         // 경로 지도에 번호 마커가 찍힙니다
          "leg": {                       // 이동 구간이면 지도 패널이 자동 생성됩니다
            "from": { "name": "경주역", "lat": 35.7988, "lng": 129.1386 },
            "to":   { "name": "불국사", "lat": 35.79, "lng": 129.3319 },
            "mode": "bus",               // bus | subway | train | ferry | flight | walk | car | tram
            "route": "700번",
            "expectedMin": 25,
            "fare": "1,500원",
            "liveUrl": "https://…",       // (선택) 운영사 실시간 안내 링크
            "liveLabel": "실시간 도착",
            "alt": {                     // (선택) 플랜B — 라이브 컴패니언에서 1탭 교체
              "label": "우천 시 택시로",
              "mode": "car",
              "route": "택시 약 15분",
              "expectedMin": 15,
              "note": "비가 오면 정류장 대기 대신 택시",
              "to": { "name": "불국사", "lat": 35.79, "lng": 129.3319 }
            }
          }
        }
      ]
    }
  ],
  "spots": [
    {
      "name": "불국사", "area": "경주", "lat": 35.79, "lng": 129.3319,
      "styles": ["walk", "family"], "times": ["morning", "afternoon"],
      "why": "추천 이유 한 줄", "tip": "이용 팁",
      "cost": "성인 6,000원", "hours": "09:00~18:00"
    }
  ],
  "alternatives": [
    { "styles": ["family"], "title": "대안 코스 제목", "summary": "요약",
      "detail": "설명", "extraMin": -20, "costNote": "요금 메모" }
  ],
  "checklist": ["준비물 1", "준비물 2"],
  "faq": [{ "q": "질문", "a": "답변" }],
  "notes": ["출처·주의사항"],
  "related": ["busan", "tokyo"]         // 다른 가이드 slug
}
```

### 4-2. 빌드

```bash
python3 tools/build.py
```

`guides/내-가이드.html` 이 생성되고, 메인·목록·사이트맵에 자동으로 링크가 추가됩니다.
`lat`/`lng`(위도·경도)는 지도 링크 생성에 쓰이므로 필수입니다. 지도 앱에서 장소를 찾은 뒤
좌표를 복사해 넣으면 됩니다 (예: 구글 지도에서 우클릭 → 좌표 클릭).

### 4-3. 빠른 추천 코스 추가

메인 위젯은 `data/quick-courses.json` 을 읽습니다.

```jsonc
{
  "id": "gyeongju-bus", "region": "gyeongju", "regionLabel": "경주",
  "styles": ["walk", "budget"], "times": ["morning"],
  "title": "경주역에서 불국사까지", "summary": "설명", "tip": "팁",
  "guide": "guides/gyeongju.html",
  "legs": [
    { "from": { "name": "경주역", "lat": 35.7988, "lng": 129.1386 },
      "to": { "name": "불국사", "lat": 35.79, "lng": 129.3319 },
      "mode": "bus", "route": "700번 ", "expectedMin": 25 }
  ]
}
```

지역을 추가하려면 `data/quick-courses.json` 에 항목을 넣고,
`templates/pages/index.html` 의 `<select data-quick-region>` 에 `<option value="gyeongju">경주</option>` 을 더한 뒤 다시 빌드하세요.

### 4-4. 이미지 교체

- 지금 커버는 좌표·노선을 선으로 그린 **에디토리얼 도판(SVG)** 입니다. 사진을 넣기 전까지의 자리표시자 역할을 합니다.
- 직접 찍은 사진으로 바꾸려면 `assets/`에 넣고 JSON의 `cover` 경로만 바꾸면 됩니다.
  - 권장: 가로 1200×675(16:9), WebP 또는 JPG, 200KB 이하
  - 사진 파일에는 EXIF 위치 정보가 남을 수 있으니 업로드 전 제거를 권합니다.

---

<a id="supabase-설정" name="supabase-설정"></a>
## 5. Supabase 설정 — 커뮤니티 DB·회원

커뮤니티는 **Supabase(Postgres + Auth)** 를 씁니다. `js/config.js` 에 URL·anon key 를 넣지 않으면
**Local Demo Mode** 로 동작하므로, 설정 전에도 피드·게시·좋아요를 바로 시험할 수 있습니다.

### 5-1. 프로젝트 만들기

1. <https://supabase.com> 에서 새 프로젝트를 만듭니다. (리전은 `Northeast Asia (Seoul)` 권장)
2. **SQL Editor** → `supabase/schema.sql` 내용을 붙여 넣고 **Run**.
   - `profiles` · `travelogues` · `travelogue_likes` 테이블
   - 회원가입 시 닉네임 프로필 자동 생성 트리거
   - 공개 글 읽기 / 본인 글 쓰기 RLS 정책
   - 좋아요 수 자동 동기화 트리거, `toggle_travelogue_like` · `increment_travelogue_views` RPC
3. **Project Settings → API** 에서 두 값을 복사합니다.
   - `Project URL` → `supabaseUrl`
   - `anon public` key → `supabaseAnonKey` (service_role 키는 절대 넣지 마세요)

```js
// js/config.js
window.TRIPFLOW_CONFIG = {
  supabaseUrl: 'https://xxxxxxxx.supabase.co',
  supabaseAnonKey: 'eyJhbGciOi...',
  // ...
};
```

### 5-2. 이메일 인증 설정

**Authentication → Providers → Email** 에서 Email provider 를 켭니다.

- **테스트·오픈 초기**: `Confirm email` 을 끄면 가입 즉시 로그인됩니다.
- **운영**: `Confirm email` 을 켜고 **Authentication → URL Configuration** 에서
  - Site URL: `https://hwko.kr`
  - Redirect URLs: `https://hwko.kr/**`, `http://localhost:8000/**`

가입 확인 메일을 켜면 `signUp()` 직후 세션이 없으므로, 화면에는 "메일함에서 링크를 확인해 주세요" 안내가 뜽니다.

### 5-3. Local Demo Mode (설정 없이 바로 시험)

- 샘플 여행기: `data/community-demo.json` (빌드 시 `data/guides/*.json` 에서 생성)
- 내가 올린 글: `localStorage` 의 `tripflow_community_posts`
- 데모 회원: `tripflow_demo_user` · 좋아요: `tripflow_demo_likes`
- `community.html` · `planner.html` 상단에 설정 안내 배너가 뜽니다. (닫으면 세션 동안 숨김)
- 데모 모드의 로그인은 실제 인증이 아니며, 비밀번호는 저장하지 않습니다. 브라우저에만 남습니다.

### 5-4. 게시 흐름

1. `planner.html` 에서 일정을 만듭니다.
2. **커뮤니티에 게시하기** → 로그인/닉네임 가입 → `travelogues` 에 저장.
3. `trip.html?id=…` 로 이동해 지도·타임라인·좋아요·공유·**내 플랜으로 복사해서 수정** 을 확인합니다.
4. **내 여행기** 드로어에서 내가 올린 글을 보고 삭제할 수 있습니다.

> `supabase/schema.sql` 은 여러 번 실행해도 안전합니다. 정책·트리거를 바꾸면 SQL Editor 에서 해당 부분만 다시 실행하세요.

---

## 5-5. Google AdSense 붙이기 (승인 후)

1. **게시자 ID·광고 단위를 `js/config.js` 에 넣습니다.** (템플릿을 고칠 필요 없습니다)
   ```js
   adsenseClient: 'ca-pub-1234567890123456',
   adsenseSlots: {
     homeFeed: '1111111111',      // index.html · community.html 피드
     articleMid: '2222222222',    // guides/*.html 1일차/2일차 사이 · trip.html 본문 중간
     articleBottom: '3333333333'  // guides/*.html · trip.html 본문 끝
   }
   ```
   `js/adsense.js` 가 `adsbygoogle.js` 로더를 넣고 `.ad-slot[data-ad-slot]` 자리를 자동으로 채옵니다.
2. **ads.txt** — `ads.txt` 의 `pub-0000000000000000` 을 실제 게시자 ID로 교체합니다.
   ```
   google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0
   ```
3. **승인 전 동작** — `adsenseClient` 가 비어 있으면 광고 요청을 보내지 않고,
   헤어라인 박스와 `data-ad-status="pending"` 만 남깁니다. `min-height` 로 자리를 미리 잡아 **CLS 0** 입니다.
4. **승인 전 체크리스트**
   - [ ] `about` · `privacy` · `contact` 페이지가 실제 운영자 정보로 채워졌는가
   - [ ] `contact.html` 의 임시 이메일(`contact@example.com`)을 실제 주소로 바꿨는가
   - [ ] 샘플 문구를 실제 답사·후기 콘텐츠로 교체했는가 (AdSense는 "독창적 콘텐츠"를 봅니다)
   - [ ] 개인정보처리방침에 **제3자 광고 쿠키·맞춤형 광고·opt-out** 안내가 있는가 (있음)
   - [ ] 커뮤니티 UGC 운영 정책(신고·삭제)이 준비됐는가 — 스팸·도배 글은 AdSense 정책 위반이 될 수 있습니다
   - [ ] `sitemap.xml`·`robots.txt` 가 `https://hwko.kr` 를 가리키는가 (`python3 tools/build.py`)
   - [ ] 모바일에서 광고가 본문을 가리지 않는가 (슬롯 `min-height` 유지)

---

## 6. 실시간 교통 API 연결하기

### 6-1. 지금 동작하는 것 (키 없이)

- **지도 딥링크**: 모든 구간에 네이버 지도(대중교통 경로), 카카오맵(길찾기), 구글 지도(`travelmode=transit`) 링크가 생성됩니다.
- **정적 예상 시간**: 각 구간의 `expectedMin` 을 표시합니다.
- **폴백**: 실시간 프로바이더가 없거나 실패하면 자동으로 예상치 표시로 돌아갑니다.

### 6-2. 구조

`js/transit-adapter.js` 는 **프로바이더를 꽂는 방식**입니다.

```
[페이지의 data-leg]  →  Adapter.resolve(leg)
                          ├─ 프로바이더 priority 순으로 supports() 확인
                          ├─ fetchEta() 성공 → state: "live"
                          ├─ 실패/시간초과   → state: "unavailable" + 예상치 폴백
                          └─ 프로바이더 없음 → state: "estimated" (정적 예상치)
```

직접 만든 프로바이더도 등록할 수 있습니다.

```js
const adapter = new TripTransit.Adapter(window.TRIP_TRANSIT_CONFIG);
adapter.registerProvider({
  id: 'my-api',
  label: '우리 동네 버스 API',
  priority: 1,
  supports: (leg) => leg.mode === 'bus',
  fetchEta: async (leg) => ({ minutes: 7, detail: '3정류장 전' })
});
adapter.mountAll(document);
```

### 6-3. 실제 키 넣기

`js/transit-config.js` 를 수정합니다.

```js
window.TRIP_TRANSIT_CONFIG = {
  demo: false,
  cacheTtlMs: 30000,
  providers: {
    tago: {
      enabled: true,
      apiKey: '공공데이터포털_서비스키',
      endpoint: 'https://apis.data.go.kr/1613000/ArvlInfoInqireService/getSttnAcctoArvlPrearngeInfoList'
    },
    googleRoutes: {
      enabled: true,
      apiKey: 'GOOGLE_MAPS_API_KEY',
      endpoint: ''            // 프록시를 두면 그 주소를 넣으세요
    }
  }
};
```

TAGO(버스 도착)를 쓰려면 가이드 JSON의 `leg` 에 정류소 정보를 넣어야 합니다.

```json
"leg": {
  "mode": "bus",
  "tago": { "cityCode": "39", "nodeId": "제주_정류소ID", "routeNo": "101" }
}
```

### 6-4. 붙일 수 있는 데이터 출처

| 데이터 | 제공처 | 용도 | 비고 |
| --- | --- | --- | --- |
| TAGO 버스도착정보 | 공공데이터포털 (data.go.kr) | 버스 도착 예정(초) | `createTagoProvider` 로 연결됨. 시·도 코드 + 정류소 ID 필요 |
| 서울 TOPIS | topis.seoul.go.kr | 서울 시내버스 도착, 교통 소통 | 서울 코스를 추가할 때 `registerProvider` 로 연결 |
| 제주버스정보 | bus.jeju.go.kr | 제주 버스 도착·시간표 | 현재는 딥링크(`leg.liveUrl`)로 연결 |
| 부산 버스정보 | bus.busan.go.kr | 부산 시내버스 도착 | 위와 동일 |
| Google Routes API | Google Maps Platform | 대중교통 경로별 실시간 소요 | `createGoogleRoutesProvider` 로 연결됨 |
| 코레일·게이세이·JR | 각 운영사 | 열차 시각·운임 | 현재는 공식 조회 페이지 딥링크 |

새 출처를 붙이는 방법은 같습니다. `supports(leg)` 로 담당 구간을 정하고 `fetchEta(leg)` 가
`{ minutes }` 를 돌려주면, 나머지 UI(상태 칩, 출처 표기, 폴백)는 그대로 동작합니다.

> ⚠️ **키 노출·CORS 주의**
> 브라우저에서 직접 호출하면 API 키가 소스에 노출되고, 공공데이터포털 API는 CORS를 막는 경우가 많습니다.
> 운영 단계에서는 **서버리스 프록시**(Cloudflare Workers, Vercel Edge Function, Cloudflare Pages Functions 등)를 두고
> `endpoint` 를 프록시 주소로 지정하세요. 프록시는 키를 숨기고, 응답을 캐시하며, CORS 헤더를 붙입니다.
> Google Maps Platform 키는 반드시 **HTTP 리퍼러 제한**을 걸어 두세요.

### 6-5. 데모 상태로 UI 확인

키 없이 실시간 표시 상태를 보고 싶다면:

- 주소에 `?live=demo` 를 붙이거나
- `js/transit-config.js` 의 `demo: true` 로 설정

화면에는 **'데모 데이터'** 라고 표시되므로 실제 서비스에 쓰이지 않습니다. (공개 전 `demo: false`)

---

## 7. 커스텀 도메인 (hwko.kr)

저장소 루트의 `CNAME` 에 `hwko.kr` 이 들어 있고, `tools/build.py` 의 기본 `SITE_URL` 도 `https://hwko.kr` 입니다.

1. 저장소 → **Settings → Pages → Custom domain**: `hwko.kr`
2. DNS
   - apex: A 레코드 → `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
   - `www`: CNAME → `hwko96.github.io`
3. **Enforce HTTPS** 체크 (인증서 발급에 최대 24시간)
4. 주소를 바꿀 때만 환경변수로 다시 빌드합니다.
   ```bash
   SITE_URL=https://새도메인 python3 tools/build.py
   ```
   기본값이 `https://hwko.kr` 이므로 평소에는 `python3 tools/build.py` 만 실행하면 됩니다.

> 모든 링크·스크립트·스타일 경로는 상대 경로라서 `https://hwko.kr/` 루트에서 그대로 동작합니다.
> 도메인을 바꾸면 `sitemap.xml`, `robots.txt`, canonical, OG 태그가 모두 새 주소로 갱신됩니다.
> Google Search Console·AdSense에도 `hwko.kr` 을 등록하세요.

---

## 7-1. 검증하기 (링크 · 브라우저)

```bash
python3 tools/build.py          # 생성
python3 tools/check-links.py    # 내부 링크·앵커·sitemap → "깨진 링크 없음 ✓"
python3 tools/verify.py         # Playwright: 콘솔 오류·가로 오버플로·지도·커뮤니티·플랜B + 스크린샷
```

`tools/verify.py` 는 로컬 HTTP 서버를 임시로 띄우고 **1280×800(데스크톱)** 과 **390×844(모바일)** 에서

- 모든 페이지의 콘솔 오류·페이지 오류·실패 요청, 가로 스크롤 오버플로
- 가이드 데스크톱: Leaflet 마커·경로선 렌더, 구간 클릭 시 지도 중심 이동
- 플랜 스튜디오: 스팟 추가 시 마커 증가, 순서 변경·삭제, 요약 갱신, 공유 링크, localStorage 저장, JSON 내보내기 스키마
- 커뮤니티: 샘플 피드·국내/해외 필터·검색·인기순, 여행기 지도/타임라인, 비로그인 좋아요 → 로그인 모달, 좋아요 반영
- 게시: 플랜 스튜디오 → **커뮤니티에 게시하기** → `trip.html?id=local-…` 이동·타임라인 렌더·localStorage 저장
- 모바일 가이드: 지도 렌더·높이, 일차 필터 동기화, `+30분` 시간 이동, 완료 처리, 구간 시트, 플랜B, 내 위치, 지도 펼치기
- 모바일 주변 추천: GPS 좌표 결과(카드·지도 핀·거리/도보), 시간대 전환, 전체 시트·종류 필터, 일정 추가(시간표 순서 유지·경로선 증가), 위치 거부 시 기준점 대체·지역 전환
- 모바일 일정 알람: 다음 일정·10/15분·정시 버튼, 예약 저장(`localStorage`), 끄기, 예약 시각을 지나게 만들어 배너 울림 확인
- 모바일 현장 기록: 단계별 기록 버튼, 체크인·실제 소요·메모 저장, JSON 내보내기, 변경 이력·되돌리기
- 모바일 이슈 대응: 이슈 프리셋 4종, 우천 → 실내 대안 추천, 대안 교체(상태·이후 시각·지도 경로 갱신), 건너뛰기로 이후 시각 당김
- 모바일 커뮤니티: 피드 카드, 탭바 5개(홈·커뮤니티·실시간 교통·코스 추천·플랜 작성), 여행기 지도/타임라인

를 확인하고 `/workspace/downloads/tripflow-screens-v6/` 에 스크린샷
(`community-desktop.png`, `community-mobile.png`, `trip-desktop.png`, `trip-mobile.png`,
`nearby-section-mobile.png`, `nearby-sheet-mobile.png`, `alarm-sheet-mobile.png`, `alarm-fired-mobile.png`,
`field-record-mobile.png`, `issue-alternatives-mobile.png`, `issue-swapped-mobile.png`, `field-history-mobile.png` 포함)과
`verify-report.json` 을 남깁니다.
(Playwright 브라우저가 없다면 `python3 -m playwright install chromium`.)

---

## 7-2. 플랜 스튜디오 → AdSense 글감으로 내보내기

1. `planner.html` 에서 일정을 만듭니다 (샘플 불러오기 → 수정, 또는 빈 플랜).
2. **커뮤니티에 게시하기** → 로그인/가입 → `travelogues` 에 저장되고 `trip.html?id=…` 로 이동합니다.
   (Supabase 미설정 시에는 Local Demo Mode 로 내 브라우저에만 저장됩니다)
3. **JSON 내보내기** → `내-플랜.json` 이 내려받아집니다. 형식은 `data/guides/*.json` 과 같습니다.
4. 파일을 `data/guides/` 에 넣고 한 번 빌드합니다.
   ```bash
   cp ~/Downloads/내-플랜.json data/guides/my-plan.json
   python3 tools/build.py
   ```
5. `guides/my-plan.html` 이 생성되고 메인·목록·사이트맵에 자동으로 들어갑니다.
   (소개 문단·FAQ·준비물은 내보낼 때 기본 문구가 채워지므로, 발행 전 `data/guides/my-plan.json` 에서 다듬으세요.)
6. **모바일로 열기 (공유 링크)** 는 편집 중인 플랜을 `live.html#plan=…` 주소로 인코딩합니다.
   링크를 휴대폰에서 열면 바로 이동 모드(완료·시간 밀림·플랜B·내 위치)가 시작됩니다.

---

## 8. 배포 (GitHub Pages)

- 저장소 → **Settings → Pages**
- **Source**: `Deploy from a branch`
- **Branch**: `main` / 폴더: `/ (root)`
- 저장 후 1~2분이면 `https://hwko.kr/` 에 반영됩니다.

정적 파일만 쓰므로 별도 CI가 필요 없습니다. (`Jekyll` 처리는 `.nojekyll` 로 끕니다)

---

## 9. 성능·SEO 메모

- 외부 폰트/CDN 요청 없음 → 시스템 폰트 스택만 사용, LCP·CLS에 유리
- 이미지에 `width`/`height` 지정, 커버는 SVG, 카드 이미지는 `loading="lazy"`
- 모든 페이지에 canonical, OG/Twitter 메타, 구조화 데이터(Article · BreadcrumbList · FAQPage · WebSite)
- `lang="ko"`, 시맨틱 마크업(h1 1개, header/main/nav/article/section), 스킵 링크, 키보드 포커스 스타일
- 다크 모드 자동 대응, `prefers-reduced-motion` 존중, 인쇄용 스타일 포함
- 광고 슬롯은 `min-height` 로 자리를 미리 확보해 CLS를 막습니다

---

## 10. 주의사항

- **현재 3개 가이드는 샘플 콘텐츠입니다.** 서비스 구조를 보여 주기 위한 예시이며,
  각 페이지 상단에 그 사실이 표시됩니다. 실제 운영 전에는 직접 답사한 내용과 사진으로 교체하세요.
- 운행 시간·요금은 작성 시점의 공개 자료를 기준으로 했고, 변경될 수 있습니다.
  (`제주버스정보시스템`, `블루라인파크`, `게이세이`, `JR동일본`, `코레일` 등 공식 자료 확인)
- 이 저장소에는 개인 이메일·전화번호가 커밋되지 않았습니다. 문의처는 placeholder 이며,
  운영 시 본인 주소로 바꿔야 합니다.
- 라이선스: 콘텐츠와 코드는 운영자 소유입니다. 제3자 지도 링크는 각 서비스 약관을 따릅니다.
