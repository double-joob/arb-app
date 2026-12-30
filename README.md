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
    - 상시 알림(`IMPORTANCE_LOW`) 1줄로 백그라운드 생존 유지, 조건 충족(실질 순수익 ≥ 30,000원, 동일 경로 30분 쿨다운) 시 헤즈업 알림(`IMPORTANCE_HIGH`) — 코인·매수→매도 거래소·순수익·수익률·매수/매도 평균가 표시, 탭하면 `MainActivity` 열림
    - `arb_alerts_enabled`, `arb_muted_ex`(기본 `["bithumb"]`), `arb_hidden_syms`, `arb_hidden_routes`, 투자금(`arb_amt_unit`·`arb_amount`·`arb_amount_usdt`)을 즉시 반영
  - `app/src/main/java/com/doublejoob/arbapp/ArbMarket.kt` — 감시용 시세·오더북 수집기(고팍스 포함) 및 실질 호가 매칭
  - `app/src/main/java/com/doublejoob/arbapp/ArbSettings.kt` — SharedPreferences 설정 파서
  - `app/src/main/assets/www/backend.js`
    - 미니앱 `app.py`의 백엔드 로직을 JS로 포팅 (12개 거래소: 업비트·빗썸·코빗·코인원·고팍스·바이낸스·OKX·비트겟·게이트·엘뱅크·빙엑스·XT)
    - 시세·오더북(30호가, 코인원 15호가)·입출금/네트워크·컨트랙트 검증·입금 컨펌수·차단쌍 계산, 고팍스 방향별 호가·/book 스캔 캐시
    - `window.fetch("api/...")` 라우터: `api/load`, `api/prices`, `api/chains`, `api/lending_coins`(코인대여 6시간 캐시·정적 폴백), `api/global_only_arbs`(해외 전용 알트, 주식·ETF 토큰 제외·USDT 필드), `api/icon_map`, `api/orderbook`, `api/depth_batch`(40쌍·5초 마감), `api/logs_30k`, `api/log_30k`, `api/log_pin`, `api/logs_30k_clear`, `api/logs_30k_delete`
    - 기록은 SQLite 대신 `localStorage`에 저장 (6시간 지난 비고정 기록 자동 삭제, ⭐ 고정은 보존, 비고정 300건 상한)
  - `app/src/main/assets/www/index.html`
    - 최신 미니앱 프론트엔드(최상단 ⚙️ 옵션 모달: 푸시 알림 ON/OFF + 거래소별 알림 제외, 해외↔해외 USDT 표시, 김프 코인대여 배지, 6시간 자동 삭제·즐겨찾기, 10초 자동 새로고침)를 사용
    - **다크모드 고정**: 미니앱의 `prefers-color-scheme: dark` 스타일을 무조건 적용하도록 변환 + `<meta name="color-scheme" content="dark">`, Android 테마도 `Theme.Material.NoActionBar`(다크)·배경 `#0B0F17`
- 개인 API 키/시크릿 없음 — 공개 시세/오더북/네트워크 API만 사용합니다.

## 빌드

```bash
export JAVA_HOME=<jdk17> GRADLE_USER_HOME=<gradle-home> ANDROID_HOME=<android-sdk>
./gradlew assembleDebug
# 결과: app/build/outputs/apk/debug/app-debug.apk
```

- `minSdk` 24 / `targetSdk` 34
- Debug APK라 별도 키스토어 없이 폰에 바로 설치할 수 있습니다.
