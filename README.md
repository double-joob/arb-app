# arb-app — 트래블룰 아비트라지 (안드로이드 앱)

Pickle 미니앱 `트래블룰 아비트라지`를 서버 없이 안드로이드 폰에서 단독 실행되도록 옮긴 네이티브 앱입니다.

## 구성

- **Kotlin + WebView + OkHttp 네이티브 HTTP 브리지**
  - `app/src/main/java/com/doublejoob/arbapp/MainActivity.kt`
    - `WebViewAssetLoader`로 `assets/www/index.html` 로드 (https://appassets.androidplatform.net)
    - `@JavascriptInterface` `AndroidHttp.request(id, url, timeoutMs)` — OkHttp 비동기 GET 후 base64 응답을 `window.__arbHttpResolve(id, status, bodyBase64)`로 전달 (CORS 없음)
    - `AndroidHttp.requestEx(id, method, url, headersJson, body, timeoutMs)` — POST·헤더가 필요한 공개 API(코인대여: 코빗 POST, 빗썸·코인원 Origin/Referer)용
    - `@JavascriptInterface` `ArbNative.setAlertsEnabled(bool)` / `ArbNative.syncSettings(json)` — 푸시 알림 ON/OFF·필터 설정을 네이티브 `SharedPreferences`로 전달
    - Android 13+(API 33+) `POST_NOTIFICATIONS` 런타임 권한 요청
  - `app/src/main/java/com/doublejoob/arbapp/ArbMonitorService.kt`
    - 별도 서버/Firebase 없이 폰 안에서 3분마다 10개 거래소(트래블룰 연동) 공개 시세를 직접 조회하는 ForegroundService(`foregroundServiceType="dataSync"`)
    - 상시 알림(`IMPORTANCE_LOW`) 1줄("실시간 아비트라지 감시 중", 소리·진동 없음, 탭하면 앱 열림)로 백그라운드 생존 유지, 조건 충족(실질 순수익 ≥ `arb_min_profit_krw`(기본 30,000원), 동일 경로 30분 쿨다운) 시에만 헤즈업 알림(`IMPORTANCE_HIGH`) — 코인·매수→매도 거래소·순수익·수익률·매수/매도 평균가 표시
    - **증권형·주식·ETF 토큰 차단**: 내장 시드 `ArbFilters.STOCK_SEED_SYMS`(993종) + Gate `currencies` categories/name 6시간 캐시(`ArbMarket.fetchGateStockMeta` → `arb_stock_gate_syms`) + WebView `stock_excluded_syms` 병합. ONDO/RIF/AEON/TRX/IMX 등 일반 코인 오탐 방지(이름 정규식 `tokeni[sz]ed|bstocks|xstock|\(reality\)|pre-?ipo` 와 태그 `stocks`/`gstocks`/`xstocks`만 사용, Gate 태그만 있는 CAT/MDT 등은 Gate 레그 경로만 차단)
    - `arb_alerts_enabled`, `arb_muted_ex`(기본 `["bithumb"]`), `arb_hidden_syms`, `arb_hidden_routes`(대소문자 정규화 `SYM|buy|sell`), `arb_min_profit_krw`(알림 최소 수익, 기본 30000), 투자금(`arb_amt_unit`·`arb_amount`·`arb_amount_usdt`)을 즉시 반영
  - `app/src/main/java/com/doublejoob/arbapp/ArbFilters.kt` — Android 의존성 없는 순수 필터 로직(증권형 토큰 판별·Gate JSON 파서·숨김 경로 정규화·최소 수익 파싱 + v1.3 체인 정규화·컨트랙트 정리·엘뱅크/고팍스/OKX/바이낸스 공지 파서·3배 괴리·체인 갈림·신원 확인). `unit-tests/RunArbFiltersTest.sh` 로 JVM 단위 테스트(161개) 실행
  - `app/src/main/java/com/doublejoob/arbapp/ArbMarket.kt` — 감시용 시세·오더북 수집기(고팍스 포함), 실질 호가 매칭, `STOCK_SEED_SYMS`·Gate 증권 메타 조회 + v1.3 공지(고팍스·OKX·바이낸스) 7분 캐시, 엘뱅크 `assetConfigs.do` 6시간 캐시(`arb_lbank_assets_v1`), 비트겟·게이트·코빗·고팍스 체인·컨트랙트 수집
  - `app/src/main/java/com/doublejoob/arbapp/ArbSettings.kt` — SharedPreferences 설정 파서(숨김 심볼·경로 정규화, 최소 수익 파싱 포함)
  - `app/src/main/assets/www/backend.js`
    - 미니앱 `app.py`의 백엔드 로직을 JS로 포팅 (12개 거래소: 업비트·빗썸·코빗·코인원·고팍스·바이낸스·OKX·비트겟·게이트·엘뱅크·빙엑스·XT)
    - 시세·오더북(30호가, 코인원 15호가)·입출금/네트워크·컨트랙트 검증·입금 컨펌수·차단쌍 계산, 고팍스 방향별 호가·/book 스캔 캐시
    - `window.fetch("api/...")` 라우터: `api/load`, `api/prices`, `api/chains`, `api/lending_coins`(코인대여 6시간 캐시·정적 폴백), `api/global_only_arbs`(해외 전용 알트, 주식·ETF 토큰 제외·USDT 필드), `api/icon_map`, `api/orderbook`, `api/depth_batch`(40쌍·5초 마감), `api/logs_30k`, `api/log_30k`, `api/log_pin`, `api/logs_30k_clear`, `api/logs_30k_delete`
    - **v1.3 공지·엘뱅크·체인·괴리 필터**(app.py 최신 로직 이식): 고팍스 `/notices`(공지 2649 정적 표 포함)·바이낸스 CMS `157`·OKX `announcements` 마이그레이션 공지 기반 입출금 중단·재개(7분 캐시) → `dep_ok`/`wd_ok` 반영, 엘뱅크 `assetConfigs.do` 건별 체인·컨트랙트·입출금 검증(6시간 캐시, `lbank_verified`), 공지 마이그레이션 종목·12개 거래소 체인 갈림(예: CTC)·중앙값 대비 3배 초과 가격 괴리 쌍을 `blocked_pairs`에서 차단, 해외 전용 알트에도 3배 괴리(`price_anomaly_excluded`) 적용. `EXCHANGES`에 `dw_check`(api/notice/asset/none) 추가
    - 기록은 SQLite 대신 `localStorage`에 저장 (6시간 지난 비고정 기록 자동 삭제, ⭐ 고정은 보존, 비고정 300건 상한)
  - `app/src/main/assets/www/index.html`
    - 최신 미니앱 프론트엔드(⚙️ 옵션 모달: 푸시 알림 ON/OFF + **알림 최소 수익(원) 숫자 입력 `arb_min_profit_krw`** + 거래소별 알림 제외, 해외↔해외 USDT 표시, 김프 코인대여 배지, 6시간 자동 삭제·즐겨찾기, 10초 자동 새로고침)를 사용
    - 카드 상태 배지(`국내↔해외`·`컨펌 미제공`·`입출금 미확인`·`대여 미지원`)는 `flex-wrap: wrap` + `white-space: nowrap` 으로 좁은 화면에서도 1글자씩 세로로 찌그러지지 않는다
    - 거래소 로고 12곳은 공식 로고 PNG(64px)를 data URI 로 인라인 번들(오프라인/웹뷰에서도 깨지지 않음)
    - **다크모드 고정**: 미니앱의 `prefers-color-scheme: dark` 스타일을 무조건 적용하도록 변환 + `<meta name="color-scheme" content="dark">`, Android 테마도 `Theme.Material.NoActionBar`(다크)·배경 `#0B0F17`
    - `localStorage` 의 `arb_muted_ex`·`arb_hidden_syms`·`arb_hidden_routes`·`arb_alerts_enabled`·`arb_min_profit_krw` 가 바뀌면 1.5초 폴링을 기다리지 않고 `ArbNative.syncSettings` 로 즉시 반영(Storage.prototype.setItem 패치)
  - 앱 런처 아이콘: 다크 배경(`#0B0F17`)에 오렌지(`#F7931A`) 원형 비트코인(₿) — 어댑티브(foreground PNG + 배경색) + mipmap 레거시 PNG
- 개인 API 키/시크릿 없음 — 공개 시세/오더북/네트워크 API만 사용합니다.

## 빌드

```bash
export JAVA_HOME=<jdk17> GRADLE_USER_HOME=<gradle-home> ANDROID_HOME=<android-sdk>
./gradlew assembleDebug
# 결과: app/build/outputs/apk/debug/app-debug.apk
```

- `minSdk` 24 / `targetSdk` 34
- Debug APK라 별도 키스토어 없이 폰에 바로 설치할 수 있습니다.
- 버전: v1.3 (`versionCode 4`) — 고팍스·바이낸스·OKX 공지 기반 입출금 필터, 엘뱅크 assetConfigs 건별 검증(QUID/MASK/FLOCK 등 동명이인 차단), 12개 거래소 체인 갈림(CTC 등) 차단, 3배 초과 가격 괴리 원천 차단, `dw_check` 기반 `입출금 미확인` 배지·`arb_dw_only` 기본 OFF. 네이티브 `ArbMonitorService`에도 같은 필터 적용
