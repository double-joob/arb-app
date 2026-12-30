package com.doublejoob.arbapp

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.util.Base64
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewAssetLoader
import okhttp3.ConnectionPool
import okhttp3.Dispatcher
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class MainActivity : Activity() {

    private lateinit var webView: WebView

    private val executor = Executors.newFixedThreadPool(32)

    private val httpClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(6, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .writeTimeout(10, TimeUnit.SECONDS)
        .callTimeout(20, TimeUnit.SECONDS)
        .connectionPool(ConnectionPool(48, 5, TimeUnit.MINUTES))
        .dispatcher(Dispatcher().apply {
            maxRequests = 96
            maxRequestsPerHost = 24
        })
        .build()

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = Color.parseColor(BG_COLOR)
        window.navigationBarColor = Color.parseColor(BG_COLOR)

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor(BG_COLOR))
            overScrollMode = View.OVER_SCROLL_NEVER
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.useWideViewPort = true
            settings.loadWithOverviewMode = true
            settings.setSupportZoom(false)
            settings.builtInZoomControls = false
            settings.displayZoomControls = false
            settings.mediaPlaybackRequiresUserGesture = true
            addJavascriptInterface(HttpBridge(), "AndroidHttp")
            addJavascriptInterface(NativeBridge(), "ArbNative")
        }

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                return assetLoader.shouldInterceptRequest(request.url)
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url
                if (url.host == "appassets.androidplatform.net") return false
                return try {
                    startActivity(Intent(Intent.ACTION_VIEW, url))
                    true
                } catch (e: Exception) {
                    true
                }
            }
        }
        webView.webChromeClient = WebChromeClient()

        setContentView(webView)

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState)
        } else {
            webView.loadUrl("https://appassets.androidplatform.net/assets/www/index.html")
        }

        ensureMonitorStateAtLaunch(savedInstanceState == null)
    }

    // ---------- 백그라운드 푸시 알림(ArbMonitorService) 제어 ----------
    private fun hasNotifPermission(): Boolean {
        if (Build.VERSION.SDK_INT < 33) return true
        return checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
    }

    private fun requestNotifPermission() {
        if (Build.VERSION.SDK_INT >= 33) {
            try {
                requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), REQ_POST_NOTIFICATIONS)
            } catch (e: Exception) {
            }
        }
    }

    private fun startMonitor() {
        try {
            val intent = Intent(this, ArbMonitorService::class.java).setAction(ArbMonitorService.ACTION_START)
            if (Build.VERSION.SDK_INT >= 26) startForegroundService(intent) else startService(intent)
        } catch (e: Exception) {
        }
    }

    private fun stopMonitor() {
        try {
            stopService(Intent(this, ArbMonitorService::class.java))
        } catch (e: Exception) {
        }
    }

    private fun applyAlertsEnabled(enabled: Boolean) {
        if (!enabled) {
            stopMonitor()
            return
        }
        if (!hasNotifPermission()) {
            requestNotifPermission()
            return
        }
        startMonitor()
    }

    private fun ensureMonitorStateAtLaunch(askPermission: Boolean) {
        val prefs = getSharedPreferences(ArbSettings.PREFS, MODE_PRIVATE)
        if (!ArbSettings.alertsEnabled(prefs)) return
        if (hasNotifPermission()) {
            startMonitor()
        } else if (askPermission) {
            requestNotifPermission()
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQ_POST_NOTIFICATIONS) {
            val granted = grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED
            val prefs = getSharedPreferences(ArbSettings.PREFS, MODE_PRIVATE)
            if (granted && ArbSettings.alertsEnabled(prefs)) startMonitor()
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    override fun onDestroy() {
        try {
            webView.destroy()
        } catch (e: Exception) {
        }
        executor.shutdownNow()
        super.onDestroy()
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (webView.canGoBack()) {
            webView.goBack()
            return
        }
        // 오더북 모달이나 옵션 모달이 열려 있으면 먼저 닫고, 아니면 앱 종료
        webView.evaluateJavascript(
            "(function(){" +
                "var m=document.getElementById('obModal');if(m&&m.classList.contains('open')){document.getElementById('obCloseBtn').click();return 'closed';}" +
                "var o=document.getElementById('optModal');if(o&&o.classList.contains('open')){var d=document.getElementById('optDoneBtn');if(d){d.click();return 'closed';}}" +
                "return 'open';})()"
        ) { result ->
            if (result == null || !result.contains("closed")) {
                if (!isFinishing) finish()
            }
        }
    }

    private fun deliver(id: Int, status: Int, bodyBase64: String) {
        val js = "window.__arbHttpResolve && window.__arbHttpResolve($id,$status,\"$bodyBase64\");"
        webView.post {
            if (!isFinishing && !isDestroyed) {
                webView.evaluateJavascript(js, null)
            }
        }
    }

    inner class HttpBridge {
        @JavascriptInterface
        fun request(id: Int, url: String, timeoutMs: Int) {
            if (!url.startsWith("https://") && !url.startsWith("http://")) {
                deliver(id, 0, "")
                return
            }
            executor.execute {
                try {
                    val request = Request.Builder()
                        .url(url)
                        .header("User-Agent", USER_AGENT)
                        .header("Accept", "application/json, text/plain, */*")
                        .header("Accept-Language", "ko-KR,ko;q=0.9,en;q=0.8")
                        .header("Cache-Control", "no-cache")
                        .build()
                    val call = httpClient.newCall(request)
                    val t = if (timeoutMs > 0) timeoutMs.toLong().coerceIn(1500L, 20000L) else 8000L
                    call.timeout().timeout(t, TimeUnit.MILLISECONDS)
                    call.execute().use { resp ->
                        val bytes = resp.body?.bytes() ?: ByteArray(0)
                        val b64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
                        deliver(id, resp.code, b64)
                    }
                } catch (e: Exception) {
                    deliver(id, 0, "")
                }
            }
        }

        /** 메서드·헤더·본문을 지정하는 요청 (렌딩 API: 코빗 POST, 빗썸·코인원 Origin/Referer) */
        @JavascriptInterface
        fun requestEx(id: Int, method: String, url: String, headersJson: String, body: String, timeoutMs: Int) {
            if (!url.startsWith("https://") && !url.startsWith("http://")) {
                deliver(id, 0, "")
                return
            }
            executor.execute {
                try {
                    val m = method.uppercase().let { if (it == "POST" || it == "PUT" || it == "DELETE") it else "GET" }
                    val builder = Request.Builder()
                        .url(url)
                        .header("User-Agent", USER_AGENT)
                        .header("Accept", "application/json, text/plain, */*")
                        .header("Accept-Language", "ko-KR,ko;q=0.9,en;q=0.8")
                        .header("Cache-Control", "no-cache")
                    try {
                        val h = JSONObject(headersJson)
                        val keys = h.keys()
                        while (keys.hasNext()) {
                            val k = keys.next()
                            val v = h.optString(k, "")
                            if (k.isNotEmpty() && v.isNotEmpty()) builder.header(k, v)
                        }
                    } catch (e: Exception) {
                    }
                    if (m == "GET") {
                        builder.get()
                    } else {
                        val ct = try { JSONObject(headersJson).optString("Content-Type", "application/json") } catch (e: Exception) { "application/json" }
                        builder.method(m, body.toRequestBody(ct.toMediaType()))
                    }
                    val call = httpClient.newCall(builder.build())
                    val t = if (timeoutMs > 0) timeoutMs.toLong().coerceIn(1500L, 20000L) else 8000L
                    call.timeout().timeout(t, TimeUnit.MILLISECONDS)
                    call.execute().use { resp ->
                        val bytes = resp.body?.bytes() ?: ByteArray(0)
                        val b64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
                        deliver(id, resp.code, b64)
                    }
                } catch (e: Exception) {
                    deliver(id, 0, "")
                }
            }
        }
    }

    /** JS(window.ArbNative) ↔ 네이티브 설정/알림 감시 서비스 브리지 */
    inner class NativeBridge {
        @JavascriptInterface
        fun setAlertsEnabled(enabled: Boolean) {
            val prefs = getSharedPreferences(ArbSettings.PREFS, MODE_PRIVATE)
            prefs.edit().putString(ArbSettings.K_ALERTS, if (enabled) "true" else "false").apply()
            runOnUiThread { applyAlertsEnabled(enabled) }
        }

        @JavascriptInterface
        fun syncSettings(json: String) {
            try {
                val o = JSONObject(json)
                val prefs = getSharedPreferences(ArbSettings.PREFS, MODE_PRIVATE)
                val prevEnabled = ArbSettings.alertsEnabled(prefs)
                val ed = prefs.edit()
                for (k in arrayOf(
                    ArbSettings.K_MUTED_EX, ArbSettings.K_HIDDEN_SYMS, ArbSettings.K_HIDDEN_ROUTES,
                    ArbSettings.K_AMT_UNIT, ArbSettings.K_AMOUNT, ArbSettings.K_AMOUNT_USDT,
                    ArbSettings.K_MIN_PROFIT
                )) {
                    if (o.has(k) && !o.isNull(k)) ed.putString(k, o.optString(k))
                }
                // 추가 증권형 토큰 차단 목록(있으면 병합)
                if (o.has(ArbSettings.K_STOCK_EXTRA) && !o.isNull(ArbSettings.K_STOCK_EXTRA)) {
                    val raw = o.opt(ArbSettings.K_STOCK_EXTRA)
                    val list = if (raw is org.json.JSONArray) raw.toString() else o.optString(ArbSettings.K_STOCK_EXTRA)
                    ed.putString(ArbSettings.K_STOCK_EXTRA, list)
                }
                if (o.has(ArbSettings.K_ALERTS) && !o.isNull(ArbSettings.K_ALERTS)) {
                    val v = o.optString(ArbSettings.K_ALERTS, "").trim().lowercase()
                    val en = !(v == "false" || v == "0" || v == "off")
                    ed.putString(ArbSettings.K_ALERTS, if (en) "true" else "false")
                }
                ed.apply()
                val nowEnabled = ArbSettings.alertsEnabled(prefs)
                if (nowEnabled != prevEnabled) runOnUiThread { applyAlertsEnabled(nowEnabled) }
            } catch (e: Exception) {
            }
        }

        @JavascriptInterface
        fun isAlertsEnabled(): Boolean {
            val prefs = getSharedPreferences(ArbSettings.PREFS, MODE_PRIVATE)
            return ArbSettings.alertsEnabled(prefs)
        }
    }

    companion object {
        private const val BG_COLOR = "#0B0F17"
        private const val REQ_POST_NOTIFICATIONS = 1001
        private const val USER_AGENT =
            "Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36"
    }
}
