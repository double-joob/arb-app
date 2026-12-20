# arb-app — 트래블룰 아비트라지 (안드로이드 앱)

Pickle 미니앱 `트래블룰 아비트라지`를 서버 없이 안드로이드 폰에서 단독 실행되도록 옮긴 네이티브 앱입니다.

## 구성

- **Kotlin + WebView + OkHttp 네이티브 HTTP 브리지**
  - `app/src/main/java/com/doublejoob/arbapp/MainActivity.kt`
    - `WebViewAssetLoader`로 `assets/www/index.html` 로드 (https://appassets.androidplatform.net)
    - `@JavascriptInterface` `AndroidHttp.request(id, url, timeoutMs)` — OkHttp 비동기 GET 후 base64 응답을 `window.__arbHttpResolve(id, status, bodyBase64)`로 전달 (CORS 없음)
  - `app/src/main/assets/www/backend.js`
    - 기존 Flask `app.py`의 백엔드 로직을 JS로 포팅 (11개 거래소: 업비트·빗썸·코빗·코인원·바이낸스·OKX·비트겟·게이트·엘뱅크·빙엑스·XT)
    - 시세·오더북(30호가, 코인원 15호가)·입출금/네트워크·컨트랙트 검증(`_EXCHANGE_CONTRACT_OVERRIDES` 포함)·입금 컨펌수·차단쌍 계산
    - `window.fetch("api/...")` 라우터: `api/prices`, `api/chains`, `api/load`, `api/orderbook`, `api/depth_batch`, `api/logs_30k`, `api/log_30k`, `api/logs_30k_clear`, `api/logs_30k_delete`
    - 3만원+ 기록은 SQLite 대신 `localStorage`에 영구 저장 (최대 100건, 10분 내 상승 갱신)
  - `app/src/main/assets/www/index.html`
    - 미니앱 프론트엔드 원본(30호가 투포인터 실질 호가 매칭, 빗썸 출금 1% 보정, 필터·즐겨찾기·숨기기·기록·자본금 KRW/USDT·매수상한/매도하한·10초 자동 새로고침)을 그대로 사용
    - 즐겨찾기·숨긴 코인/경로·자본금·모드·필터는 `localStorage`에 저장
- 개인 API 키/시크릿 없음 — 공개 시세/오더북/네트워크 API만 사용합니다.

## 빌드

GitHub Actions (`.github/workflows/build-apk.yml`)가 push 시 `./gradlew assembleDebug`를 실행하고 `app-debug.apk`를 artifact `app-debug-apk`로 업로드합니다.

로컬에서 빌드하려면 JDK 17과 Android SDK가 필요합니다:

```bash
./gradlew assembleDebug
# 결과: app/build/outputs/apk/debug/app-debug.apk
```

- `minSdk` 24 / `targetSdk` 34
- Debug APK라 별도 키스토어 없이 폰에 바로 설치할 수 있습니다.
