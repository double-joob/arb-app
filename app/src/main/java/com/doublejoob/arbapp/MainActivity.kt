package com.doublejoob.arbapp

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.graphics.Color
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
import okhttp3.OkHttpClient
import okhttp3.Request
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
        window.statusBarColor = Color.parseColor("#0B1220")
        window.navigationBarColor = Color.parseColor("#0B1220")

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#F4F6FA"))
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
        // 오더북 모달이 열려 있으면 먼저 닫고, 아니면 앱 종료
        webView.evaluateJavascript(
            "(function(){var m=document.getElementById('obModal');if(m&&m.classList.contains('open')){document.getElementById('obCloseBtn').click();return 'closed';}return 'open';})()"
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
    }

    companion object {
        private const val USER_AGENT =
            "Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36"
    }
}
