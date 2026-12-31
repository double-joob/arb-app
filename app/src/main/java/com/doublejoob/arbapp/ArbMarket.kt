package com.doublejoob.arbapp

import android.content.SharedPreferences
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit

/**
 * 백그라운드 알림 감시(ArbMonitorService)용 시세·호가 수집기.
 * 미니앱 backend.js / app.py 의 공개 시세 로직을 알림 판정에 필요한 부분만 옮긴 것.
 * 개인 키 없음 — 공개 API만 사용한다.
 */
object ArbMarket {

    const val GLOBAL_ONLY_HINT_MS = 500L

    data class Row(
        val ask: Double,
        val bid: Double,
        val vol: Double,
        val depOk: Int,
        val wdOk: Int,
        val wdFeeCoin: Double? = null,
        val chains: Set<String> = emptySet(),
        val contracts: Set<String> = emptySet()
    )

    data class Book(val asks: List<DoubleArray>, val bids: List<DoubleArray>)

    data class Snapshot(val markets: Map<String, Map<String, Row>>, val fx: Double)

    // 12월 트래블룰 아비트라지 거래소 메타(알림 판정 대상: extra 제외 10곳)
    data class ExMeta(
        val name: String,
        val region: String,
        val feePct: Double,
        val peers: List<String>,
        val extra: Boolean = false
    )

    val EXCHANGES: Map<String, ExMeta> = linkedMapOf(
        "upbit" to ExMeta("업비트", "KR", 0.05, listOf("bithumb", "korbit", "coinone", "gopax", "binance", "okx", "bitget", "gateio", "lbank")),
        "bithumb" to ExMeta("빗썸", "KR", 0.04, listOf("upbit", "korbit", "coinone", "gopax", "binance", "okx", "bitget", "gateio", "lbank")),
        "korbit" to ExMeta("코빗", "KR", 0.07, listOf("upbit", "bithumb", "coinone", "gopax", "binance", "okx", "bitget", "gateio", "lbank")),
        "coinone" to ExMeta("코인원", "KR", 0.20, listOf("upbit", "bithumb", "korbit", "gopax", "binance", "okx", "bitget", "gateio", "lbank")),
        "gopax" to ExMeta("고팍스", "KR", 0.20, listOf("upbit", "bithumb", "korbit", "coinone", "binance", "okx", "bitget", "gateio")),
        "binance" to ExMeta("바이낸스", "GLOBAL", 0.10, emptyList()),
        "okx" to ExMeta("OKX", "GLOBAL", 0.10, emptyList()),
        "bitget" to ExMeta("비트겟", "GLOBAL", 0.10, emptyList()),
        "gateio" to ExMeta("게이트", "GLOBAL", 0.10, emptyList()),
        "lbank" to ExMeta("엘뱅크", "GLOBAL", 0.10, emptyList()),
        "bingx" to ExMeta("빙엑스", "GLOBAL", 0.10, emptyList(), extra = true),
        "xt" to ExMeta("XT", "GLOBAL", 0.20, emptyList(), extra = true)
    )

    private val ALERT_EXCHANGES = listOf("upbit", "bithumb", "korbit", "coinone", "gopax", "binance", "okx", "bitget", "gateio", "lbank")

    /**
     * 증권형·주식·ETF 토큰 기본 내장 시드(ArbFilters.STOCK_SEED_SYMS).
     * Gate currencies API 로 6시간마다 갱신되는 목록과 합집합으로 차단한다.
     */
    val STOCK_SEED_SYMS: Set<String> = ArbFilters.STOCK_SEED_SYMS

    /** Gate `/spot/currencies` 를 받아 증권형 토큰 심볼 집합(category stocks/gstocks/xstocks, 이름 규칙)을 돌려준다. */
    fun fetchGateStockMeta(client: OkHttpClient): Set<String> {
        val raw = get(client, "https://api.gateio.ws/api/v4/spot/currencies", 12)
        return ArbFilters.parseGateStockSyms(raw)
    }

    private fun num(v: Any?): Double {
        if (v == null || v == JSONObject.NULL) return 0.0
        return when (v) {
            is Number -> v.toDouble()
            is String -> v.toDoubleOrNull() ?: 0.0
            else -> 0.0
        }
    }

    private fun n(v: Any?): Double = try { num(v) } catch (e: Exception) { 0.0 }

    private fun getStr(o: JSONObject, key: String): String = if (o.isNull(key)) "" else o.optString(key, "")

    private fun round2(x: Double): Double = Math.round(x * 100.0) / 100.0

    fun newClient(): OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(5, TimeUnit.SECONDS)
        .readTimeout(9, TimeUnit.SECONDS)
        .writeTimeout(8, TimeUnit.SECONDS)
        .callTimeout(12, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        .build()

    private const val UA =
        "Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36"

    private fun get(client: OkHttpClient, url: String, timeoutSec: Long = 8, headers: Map<String, String> = emptyMap()): String {
        val b = Request.Builder()
            .url(url)
            .header("User-Agent", UA)
            .header("Accept", "application/json, text/plain, */*")
            .header("Accept-Language", "ko-KR,ko;q=0.9,en;q=0.8")
            .header("Cache-Control", "no-cache")
        for ((k, v) in headers) b.header(k, v)
        val call = client.newCall(b.build())
        call.timeout().timeout(timeoutSec, TimeUnit.SECONDS)
        call.execute().use { resp ->
            if (!resp.isSuccessful) throw IOException("HTTP ${resp.code}")
            return resp.body?.string() ?: ""
        }
    }

    private fun softGet(client: OkHttpClient, url: String, timeoutSec: Long = 8, headers: Map<String, String> = emptyMap()): String? {
        return try { get(client, url, timeoutSec, headers) } catch (e: Exception) { null }
    }

    /** 여러 URL을 병렬로 받아 순서대로 돌려준다(실패·시간초과는 null). */
    private fun getMany(client: OkHttpClient, urls: List<String>, timeoutSec: Long = 6, headers: Map<String, String> = emptyMap()): List<String?> {
        if (urls.isEmpty()) return emptyList()
        val pool = Executors.newFixedThreadPool(Math.min(4, urls.size))
        try {
            val tasks = urls.map { u -> Callable<String?> { softGet(client, u, timeoutSec, headers) } }
            val futs = pool.invokeAll(tasks, (timeoutSec + 2) * 1000L, TimeUnit.MILLISECONDS)
            return futs.map { f -> if (f.isDone && !f.isCancelled) try { f.get() } catch (e: Exception) { null } else null }
        } finally {
            pool.shutdownNow()
        }
    }

    // ---------- 거래소별 시세 스냅샷 ----------
    private fun getUpbit(client: OkHttpClient): Map<String, Row> {
        val tickers = JSONArray(get(client, "https://api.upbit.com/v1/ticker/all?quote_currencies=KRW", 6))
        val markets = ArrayList<String>()
        for (i in 0 until tickers.length()) markets.add(tickers.getJSONObject(i).optString("market"))
        val obMap = HashMap<String, DoubleArray>()
        val chunks = markets.chunked(100)
        val stRes = softGet(client, "https://ccx.upbit.com/api/v1/status/wallet", 5)
        for (chunk in chunks) {
            try {
                val arr = JSONArray(get(client, "https://api.upbit.com/v1/orderbook?markets=" + chunk.joinToString(","), 5))
                for (i in 0 until arr.length()) {
                    val row = arr.getJSONObject(i)
                    val mkt = row.optString("market").replace("KRW-", "").uppercase()
                    val units = row.optJSONArray("orderbook_units") ?: continue
                    if (units.length() > 0) {
                        val u = units.getJSONObject(0)
                        val ask = n(u.opt("ask_price"))
                        val bid = n(u.opt("bid_price"))
                        if (ask > 0 && bid > 0) obMap[mkt] = doubleArrayOf(ask, bid)
                    }
                }
            } catch (e: Exception) {
            }
        }
        val statusMap = HashMap<String, IntArray>()
        if (stRes != null) {
            try {
                val arr = JSONArray(stRes)
                for (i in 0 until arr.length()) {
                    val item = arr.getJSONObject(i)
                    val cur = item.optString("currency").uppercase()
                    val st = item.optString("wallet_state", "")
                    val prev = statusMap[cur] ?: intArrayOf(0, 0)
                    var d = prev[0]
                    var w = prev[1]
                    if (st == "working" || st == "deposit_only") d = 1
                    if (st == "working" || st == "withdraw_only") w = 1
                    statusMap[cur] = intArrayOf(d, w)
                }
            } catch (e: Exception) {
            }
        }
        val out = HashMap<String, Row>()
        for (i in 0 until tickers.length()) {
            val x = tickers.getJSONObject(i)
            val sym = x.optString("market").replace("KRW-", "").uppercase()
            val p = n(x.opt("trade_price"))
            val v = n(x.opt("acc_trade_price_24h"))
            if (p > 0) {
                val ob = obMap[sym] ?: doubleArrayOf(p, p)
                val st = statusMap[sym] ?: intArrayOf(1, 1)
                out[sym] = Row(ob[0], ob[1], round2(v / 1e8), st[0], st[1], null)
            }
        }
        return out
    }

    private fun getBithumb(client: OkHttpClient): Map<String, Row> {
        val ticker = JSONObject(get(client, "https://api.bithumb.com/public/ticker/ALL_KRW", 6))
        val data = ticker.optJSONObject("data") ?: JSONObject()
        val obMap = HashMap<String, DoubleArray>()
        val obRes = softGet(client, "https://api.bithumb.com/public/orderbook/ALL_KRW?count=1", 6)
        if (obRes != null) {
            try {
                val d = JSONObject(obRes).optJSONObject("data")
                if (d != null) {
                    val it = d.keys()
                    while (it.hasNext()) {
                        val cur = it.next()
                        val item = d.optJSONObject(cur) ?: continue
                        val asks = item.optJSONArray("asks")
                        val bids = item.optJSONArray("bids")
                        if (asks != null && bids != null && asks.length() > 0 && bids.length() > 0) {
                            val ask = n(asks.getJSONObject(0).opt("price"))
                            val bid = n(bids.getJSONObject(0).opt("price"))
                            if (ask > 0 && bid > 0) obMap[cur.uppercase()] = doubleArrayOf(ask, bid)
                        }
                    }
                }
            } catch (e: Exception) {
            }
        }
        val statusMap = HashMap<String, IntArray>()
        val stRes = softGet(client, "https://api.bithumb.com/public/assetsstatus/ALL", 5)
        if (stRes != null) {
            try {
                val d = JSONObject(stRes).optJSONObject("data")
                if (d != null) {
                    val it = d.keys()
                    while (it.hasNext()) {
                        val cur = it.next()
                        val item = d.optJSONObject(cur) ?: continue
                        statusMap[cur.uppercase()] = intArrayOf(
                            if (item.optInt("deposit_status", 0) == 1) 1 else 0,
                            if (item.optInt("withdrawal_status", 0) == 1) 1 else 0
                        )
                    }
                }
            } catch (e: Exception) {
            }
        }
        val out = HashMap<String, Row>()
        val keys = data.keys()
        while (keys.hasNext()) {
            val sym = keys.next()
            if (sym == "date") continue
            val x = data.optJSONObject(sym) ?: continue
            val symU = sym.uppercase()
            val p = n(x.opt("closing_price"))
            val v = n(x.opt("acc_trade_value_24H"))
            if (p > 0) {
                val ob = obMap[symU] ?: doubleArrayOf(p, p)
                val st = statusMap[symU] ?: intArrayOf(1, 1)
                out[symU] = Row(ob[0], ob[1], round2(v / 1e8), st[0], st[1], null)
            }
        }
        return out
    }

    private fun getKorbit(client: OkHttpClient): Map<String, Row> {
        val tickers = JSONObject(get(client, "https://api.korbit.co.kr/v2/tickers", 6))
        val statusMap = HashMap<String, IntArray>()
        val feeMap = HashMap<String, Double>()
        val chainMap = HashMap<String, Set<String>>()
        val contractMap = HashMap<String, Set<String>>()
        val curRes = softGet(client, "https://api.korbit.co.kr/v2/currencies", 5)
        if (curRes != null) {
            try {
                val arr = JSONObject(curRes).optJSONArray("data") ?: JSONArray()
                for (i in 0 until arr.length()) {
                    val item = arr.getJSONObject(i)
                    val cur = item.optString("name").uppercase()
                    val nets = item.optJSONArray("networkList") ?: JSONArray()
                    var d = 0
                    var w = 0
                    var fee = Double.MAX_VALUE
                    var hasFee = false
                    val chs = HashSet<String>()
                    val cts = HashSet<String>()
                    for (j in 0 until nets.length()) {
                        val nn = nets.getJSONObject(j)
                        if (nn.optString("depositStatus") == "launched") d = 1
                        if (nn.optString("withdrawalStatus") == "launched") {
                            w = 1
                            if (!nn.isNull("withdrawalTxFee") && nn.optString("withdrawalTxFee") != "") {
                                val fv = nn.optDouble("withdrawalTxFee", Double.NaN)
                                if (!fv.isNaN()) { hasFee = true; if (fv < fee) fee = fv }
                            }
                        }
                        ArbFilters.normChain(nn.optString("name"))?.let { chs.add(it) }
                        ArbFilters.cleanContract(nn.optString("contractAddress"))?.let { cts.add(it) }
                    }
                    if (cur.isNotEmpty()) {
                        statusMap[cur] = intArrayOf(d, w)
                        if (hasFee) feeMap[cur] = fee
                        if (chs.isNotEmpty()) chainMap[cur] = chs
                        if (cts.isNotEmpty()) contractMap[cur] = cts
                    }
                }
            } catch (e: Exception) {
            }
        }
        val out = HashMap<String, Row>()
        val arr = tickers.optJSONArray("data") ?: JSONArray()
        for (i in 0 until arr.length()) {
            val x = arr.getJSONObject(i)
            val s = x.optString("symbol")
            if (!s.endsWith("_krw")) continue
            val sym = s.replace("_krw", "").uppercase()
            val p = n(x.opt("close"))
            val ask = if (x.isNull("bestAskPrice")) p else n(x.opt("bestAskPrice")).let { if (it > 0) it else p }
            val bid = if (x.isNull("bestBidPrice")) p else n(x.opt("bestBidPrice")).let { if (it > 0) it else p }
            val v = n(x.opt("quoteVolume"))
            if (ask > 0 && bid > 0) {
                val st = statusMap[sym] ?: intArrayOf(1, 1)
                out[sym] = Row(ask, bid, round2(v / 1e8), st[0], st[1], feeMap[sym], chainMap[sym] ?: emptySet(), contractMap[sym] ?: emptySet())
            }
        }
        return out
    }

    private fun getCoinone(client: OkHttpClient): Map<String, Row> {
        val tickers = JSONObject(get(client, "https://api.coinone.co.kr/public/v2/ticker_new/KRW", 6))
        val statusMap = HashMap<String, IntArray>()
        val feeMap = HashMap<String, Double>()
        val curRes = softGet(client, "https://api.coinone.co.kr/public/v2/currencies", 5)
        if (curRes != null) {
            try {
                val arr = JSONObject(curRes).optJSONArray("currencies") ?: JSONArray()
                for (i in 0 until arr.length()) {
                    val item = arr.getJSONObject(i)
                    val cur = item.optString("symbol").uppercase()
                    if (cur.isEmpty()) continue
                    statusMap[cur] = intArrayOf(
                        if (item.optString("deposit_status") == "normal") 1 else 0,
                        if (item.optString("withdraw_status") == "normal") 1 else 0
                    )
                    if (!item.isNull("withdrawal_fee") && item.optString("withdrawal_fee") != "") {
                        val fv = item.optDouble("withdrawal_fee", Double.NaN)
                        if (!fv.isNaN()) feeMap[cur] = fv
                    }
                }
            } catch (e: Exception) {
            }
        }
        val out = HashMap<String, Row>()
        val arr = tickers.optJSONArray("tickers") ?: JSONArray()
        for (i in 0 until arr.length()) {
            val x = arr.getJSONObject(i)
            val sym = x.optString("target_currency").uppercase()
            if (sym.isEmpty()) continue
            val p = n(x.opt("last"))
            val asks = x.optJSONArray("best_asks")
            val bids = x.optJSONArray("best_bids")
            val ask = if (asks != null && asks.length() > 0) {
                val a = n(asks.getJSONObject(0).opt("price")); if (a > 0) a else p
            } else p
            val bid = if (bids != null && bids.length() > 0) {
                val b = n(bids.getJSONObject(0).opt("price")); if (b > 0) b else p
            } else p
            val v = n(x.opt("quote_volume"))
            if (ask > 0 && bid > 0) {
                val st = statusMap[sym] ?: intArrayOf(1, 1)
                out[sym] = Row(ask, bid, round2(v / 1e8), st[0], st[1], feeMap[sym])
            }
        }
        return out
    }

    // ---------- 고팍스 (활성 KRW 쌍 /book 스캔 + 메타·호가 캐시) ----------
    private const val GOPAX_META_TTL = 300L
    private const val GOPAX_BOOK_CACHE_TTL = 15L
    private const val GOPAX_BOOK_SCAN_BUDGET = 6000L
    private const val GOPAX_BOOK_SCAN_COLD_BUDGET = 10000L
    private const val GOPAX_BOOK_MAX_AGE = 600L

    private var gopaxMeta: JSONObject? = null
    private var gopaxMetaTs: Long = 0L
    private val gopaxBooks = HashMap<String, DoubleArray>()
    private val gopaxBookAt = HashMap<String, Long>()
    private val gopaxBookLock = Any()

    private fun fetchGopaxMeta(client: OkHttpClient): JSONObject {
        val pairs = JSONArray(get(client, "https://api.gopax.co.kr/trading-pairs", 6))
        val statsRaw = softGet(client, "https://api.gopax.co.kr/trading-pairs/stats", 6)
        val assetsRaw = softGet(client, "https://api.gopax.co.kr/assets", 5)
        val vol = JSONObject()
        if (statsRaw != null) {
            try {
                val arr = JSONArray(statsRaw)
                for (i in 0 until arr.length()) {
                    val x = arr.getJSONObject(i)
                    val nm = x.optString("name").uppercase()
                    if (!nm.endsWith("-KRW")) continue
                    val sym = nm.substring(0, nm.length - 4)
                    val p = n(x.opt("close"))
                    val bv = n(x.opt("volume"))
                    if (p > 0 && bv > 0) vol.put(sym, round2(bv * p / 1e8))
                }
            } catch (e: Exception) {
            }
        }
        val fee = JSONObject()
        val net = JSONObject()
        if (assetsRaw != null) {
            try {
                val arr = JSONArray(assetsRaw)
                for (i in 0 until arr.length()) {
                    val a = arr.getJSONObject(i)
                    val cur = a.optString("id").uppercase()
                    if (cur.isEmpty()) continue
                    if (!a.isNull("withdrawalFee") && a.optString("withdrawalFee") != "") {
                        val fv = a.optDouble("withdrawalFee", Double.NaN)
                        if (!fv.isNaN()) fee.put(cur, fv)
                    }
                    val nn = ArbFilters.normChain(a.optString("networkName"))
                    if (nn != null) {
                        val arrN = net.optJSONArray(cur) ?: JSONArray()
                        arrN.put(nn)
                        net.put(cur, arrN)
                    }
                }
            } catch (e: Exception) {
            }
        }
        val krw = JSONArray()
        for (i in 0 until pairs.length()) {
            val x = pairs.getJSONObject(i)
            if (x.optString("quoteAsset").uppercase() != "KRW") continue
            val sym = x.optString("baseAsset").uppercase()
            if (sym.isNotEmpty()) krw.put(sym)
        }
        val meta = JSONObject()
        meta.put("krw", krw)
        meta.put("vol", vol)
        meta.put("fee", fee)
        meta.put("net", net)
        return meta
    }

    private fun scanGopaxBooks(client: OkHttpClient, syms: List<String>, budgetMs: Long): Map<String, DoubleArray> {
        val out = HashMap<String, DoubleArray>()
        if (syms.isEmpty()) return out
        val deadline = System.currentTimeMillis() + budgetMs
        val pool = Executors.newFixedThreadPool(2)
        try {
            val tasks = syms.map { sym ->
                Callable<Pair<String, DoubleArray?>?> {
                    if (System.currentTimeMillis() >= deadline) return@Callable null
                    var result: DoubleArray? = null
                    var giveUp = false
                    for (attempt in 0..1) {
                        if (System.currentTimeMillis() >= deadline || result != null || giveUp) break
                        try {
                            val req = Request.Builder()
                                .url("https://api.gopax.co.kr/trading-pairs/$sym-KRW/book")
                                .header("User-Agent", UA).build()
                            val call = client.newCall(req)
                            call.timeout().timeout(2000, TimeUnit.MILLISECONDS)
                            call.execute().use { resp ->
                                if (resp.code == 429) {
                                    Thread.sleep(250)
                                } else if (!resp.isSuccessful) {
                                    giveUp = true
                                } else {
                                    val d = JSONObject(resp.body?.string() ?: "{}")
                                    var minAsk = Double.MAX_VALUE
                                    var maxBid = 0.0
                                    var anyAsk = false
                                    var anyBid = false
                                    val asks = d.optJSONArray("ask")
                                    if (asks != null) for (k in 0 until asks.length()) {
                                        val a = asks.optJSONArray(k) ?: continue
                                        if (a.length() < 3) continue
                                        val p = n(a.opt(1)); val q = n(a.opt(2))
                                        if (p > 0 && q > 0) { anyAsk = true; if (p < minAsk) minAsk = p }
                                    }
                                    val bids = d.optJSONArray("bid")
                                    if (bids != null) for (k in 0 until bids.length()) {
                                        val a = bids.optJSONArray(k) ?: continue
                                        if (a.length() < 3) continue
                                        val p = n(a.opt(1)); val q = n(a.opt(2))
                                        if (p > 0 && q > 0) { anyBid = true; if (p > maxBid) maxBid = p }
                                    }
                                    result = doubleArrayOf(if (anyAsk) minAsk else 0.0, if (anyBid) maxBid else 0.0)
                                }
                            }
                        } catch (e: Exception) {
                            if (System.currentTimeMillis() >= deadline) break
                            try { Thread.sleep(150) } catch (ie: InterruptedException) {}
                        }
                    }
                    if (result != null) Pair(sym, result) else null
                }
            }
            val futures = pool.invokeAll(tasks, budgetMs + 2500, TimeUnit.MILLISECONDS)
            for (f in futures) {
                if (f.isDone && !f.isCancelled) {
                    try {
                        val r = f.get()
                        if (r != null && r.second != null) out[r.first] = r.second!!
                    } catch (e: Exception) {
                    }
                }
            }
        } finally {
            pool.shutdownNow()
        }
        return out
    }

    private fun getGopax(client: OkHttpClient): Map<String, Row> {
        val now = System.currentTimeMillis() / 1000L
        var meta = gopaxMeta
        if (meta == null || (now - gopaxMetaTs) >= GOPAX_META_TTL) {
            try {
                val fresh = fetchGopaxMeta(client)
                gopaxMeta = fresh
                gopaxMetaTs = now
                meta = fresh
            } catch (e: Exception) {
                if (meta == null) throw e
            }
        }
        val m = meta ?: return HashMap<String, Row>()
        val krwArr = m.optJSONArray("krw") ?: JSONArray()
        val krwSyms = ArrayList<String>()
        for (i in 0 until krwArr.length()) krwSyms.add(krwArr.optString(i))
        val volObj = m.optJSONObject("vol") ?: JSONObject()
        val feeObj = m.optJSONObject("fee") ?: JSONObject()

        synchronized(gopaxBookLock) {
            gopaxBooks.keys.retainAll(krwSyms.toSet())
            gopaxBookAt.keys.retainAll(krwSyms.toSet())
            val now2 = System.currentTimeMillis() / 1000L
            val stale = krwSyms.filter { (now2 - (gopaxBookAt[it] ?: 0L)) >= GOPAX_BOOK_CACHE_TTL }
            if (stale.isNotEmpty()) {
                val sorted = stale.sortedBy { gopaxBookAt[it] ?: 0L }
                val validNow = krwSyms.count { (now2 - (gopaxBookAt[it] ?: 0L)) <= GOPAX_BOOK_MAX_AGE }
                val budget = if (validNow * 2 < krwSyms.size) GOPAX_BOOK_SCAN_COLD_BUDGET else GOPAX_BOOK_SCAN_BUDGET
                val scanned = scanGopaxBooks(client, sorted, budget)
                val doneAt = System.currentTimeMillis() / 1000L
                for ((sym, bkVal) in scanned) {
                    gopaxBooks[sym] = bkVal
                    gopaxBookAt[sym] = doneAt
                }
            }
        }
        val now3 = System.currentTimeMillis() / 1000L
        val out = HashMap<String, Row>()
        val dw = getGopaxDw(client)
        val netObj = m.optJSONObject("net") ?: JSONObject()
        synchronized(gopaxBookLock) {
            for (sym in krwSyms) {
                val bk = gopaxBooks[sym] ?: continue
                if ((now3 - (gopaxBookAt[sym] ?: 0L)) > GOPAX_BOOK_MAX_AGE) continue
                val ask = bk[0]
                val bid = bk[1]
                if (ask <= 0 && bid <= 0) continue
                val vol = n(volObj.opt(sym))
                val fee = if (feeObj.has(sym)) n(feeObj.opt(sym)) else null
                val st = dw.states[sym] ?: dw.base
                val chs = HashSet<String>()
                val na = netObj.optJSONArray(sym)
                if (na != null) for (i in 0 until na.length()) { val c = na.optString(i); if (c.isNotEmpty()) chs.add(c) }
                out[sym] = Row(ask, bid, vol, st[0], st[1], fee, chs)
            }
        }
        return out
    }

    // ---------- 공지 기반 입출금 필터 (backend.js / app.py 이식) ----------
    data class DwState(val base: IntArray, val states: Map<String, IntArray>, val migrationSyms: Set<String> = emptySet())

    private const val NOTICE_TTL_MS = 420_000L
    @Volatile private var gopaxDwCache: Pair<Long, DwState>? = null
    @Volatile private var okxMigCache: Pair<Long, Set<String>>? = null
    @Volatile private var binanceMaintCache: Pair<Long, Set<String>>? = null

    private fun getGopaxDw(client: OkHttpClient): DwState {
        val now = System.currentTimeMillis()
        gopaxDwCache?.let { if (now - it.first < NOTICE_TTL_MS) return it.second }
        val pages = getMany(client, (0 until 4).map { "https://api.gopax.co.kr/notices?limit=20&page=$it" }, 6)
        if (pages.any { it != null }) {
            try {
                val dw = ArbFilters.parseGopaxNoticesDw(pages)
                val res = DwState(dw.base, dw.states, dw.migrationSyms)
                gopaxDwCache = Pair(now, res)
                return res
            } catch (e: Exception) {
            }
        }
        return gopaxDwCache?.second ?: DwState(intArrayOf(1, 1), emptyMap(), emptySet())
    }

    /** 공지 기반 마이그레이션·중단 종목(OKX migration + 고팍스 스왑/리브랜딩 중단 + 바이낸스 점검) — 7분 캐시 공유. */
    fun noticeMigrationSyms(client: OkHttpClient, nowSec: Long): Set<String> {
        val out = LinkedHashSet<String>()
        try { out.addAll(getOkxMigrationSyms(client, nowSec)) } catch (e: Exception) {}
        try { out.addAll(getGopaxDw(client).migrationSyms) } catch (e: Exception) {}
        try { out.addAll(getBinanceMaintenanceSyms(client, nowSec)) } catch (e: Exception) {}
        return out
    }

    private fun getOkxMigrationSyms(client: OkHttpClient, nowSec: Long): Set<String> {
        val now = System.currentTimeMillis()
        okxMigCache?.let { if (now - it.first < NOTICE_TTL_MS) return it.second }
        val pages = getMany(client, (1..3).map { "https://www.okx.com/api/v5/support/announcements?page=$it" }, 6)
        if (pages.any { it != null }) {
            try {
                val syms = ArbFilters.parseOkxMigrationSyms(pages, nowSec)
                okxMigCache = Pair(now, syms)
                return syms
            } catch (e: Exception) {
            }
        }
        return okxMigCache?.second ?: emptySet()
    }

    private fun getBinanceMaintenanceSyms(client: OkHttpClient, nowSec: Long): Set<String> {
        val now = System.currentTimeMillis()
        binanceMaintCache?.let { if (now - it.first < NOTICE_TTL_MS) return it.second }
        val hdr = mapOf("clienttype" to "web", "lang" to "en")
        val pages = getMany(client, (1..2).map { "https://www.binance.com/bapi/composite/v1/public/cms/article/list/query?type=1&pageNo=$it&pageSize=50&catalogId=157" }, 6, hdr)
        if (pages.any { it != null }) {
            try {
                val active = LinkedHashSet<String>()
                for (p in pages) {
                    val cands = ArbFilters.binanceMaintenanceCandidates(p, nowSec)
                    for (c in cands) {
                        val detail = softGet(client, "https://www.binance.com/bapi/composite/v1/public/cms/article/detail/query?articleCode=${c.code}", 6, hdr)
                        if (detail != null && ArbFilters.binanceDetailActive(c.title, detail, nowSec)) {
                            active.addAll(ArbFilters.binanceTitleSyms(c.title))
                        }
                    }
                }
                binanceMaintCache = Pair(now, active)
                return active
            } catch (e: Exception) {
            }
        }
        return binanceMaintCache?.second ?: emptySet()
    }

    private fun getOkx(client: OkHttpClient): Map<String, Row> {
        val j = JSONObject(get(client, "https://www.okx.com/api/v5/market/tickers?instType=SPOT", 6))
        // 공지 기반 입출금 중단(crypto migration 진행 중 종목, 예: ZIL) — 7분 캐시
        val migSyms = getOkxMigrationSyms(client, System.currentTimeMillis() / 1000L)
        val out = HashMap<String, Row>()
        out["USDT"] = Row(1.0, 1.0, 99999.0, 1, 1, null)
        val arr = j.optJSONArray("data") ?: JSONArray()
        for (i in 0 until arr.length()) {
            val x = arr.getJSONObject(i)
            val inst = x.optString("instId")
            if (!inst.endsWith("-USDT")) continue
            val sym = inst.replace("-USDT", "").uppercase()
            val p = n(x.opt("last"))
            val ask = n(x.opt("askPx")).let { if (it > 0) it else p }
            val bid = n(x.opt("bidPx")).let { if (it > 0) it else p }
            val v = n(x.opt("volCcy24h"))
            if (ask > 0 && bid > 0) {
                val blocked = migSyms.contains(sym)
                out[sym] = Row(ask, bid, round2(v / 1e5), if (blocked) 0 else 1, if (blocked) 0 else 1, null)
            }
        }
        return out
    }

    private fun getBitget(client: OkHttpClient): Map<String, Row> {
        val tickers = JSONObject(get(client, "https://api.bitget.com/api/v2/spot/market/tickers", 6))
        val statusMap = HashMap<String, IntArray>()
        val feeMap = HashMap<String, Double>()
        val chainMap = HashMap<String, Set<String>>()
        val contractMap = HashMap<String, Set<String>>()
        val cRes = softGet(client, "https://api.bitget.com/api/v2/spot/public/coins", 5)
        if (cRes != null) {
            try {
                val arr = JSONObject(cRes).optJSONArray("data") ?: JSONArray()
                for (i in 0 until arr.length()) {
                    val item = arr.getJSONObject(i)
                    val cur = item.optString("coin").uppercase()
                    val chains = item.optJSONArray("chains") ?: JSONArray()
                    var d = 0
                    var w = 0
                    var fee = Double.MAX_VALUE
                    var hasFee = false
                    val chs = HashSet<String>()
                    val cts = HashSet<String>()
                    for (j in 0 until chains.length()) {
                        val c = chains.getJSONObject(j)
                        if (c.optString("rechargeable").equals("true", true)) d = 1
                        if (c.optString("withdrawable").equals("true", true)) {
                            w = 1
                            if (!c.isNull("withdrawFee") && c.optString("withdrawFee") != "") {
                                val fv = c.optDouble("withdrawFee", Double.NaN)
                                if (!fv.isNaN()) { hasFee = true; if (fv < fee) fee = fv }
                            }
                        }
                        ArbFilters.normChain(c.optString("chain"))?.let { chs.add(it) }
                        ArbFilters.cleanContract(c.optString("contractAddress"))?.let { cts.add(it) }
                    }
                    if (cur.isNotEmpty()) {
                        statusMap[cur] = intArrayOf(d, w)
                        if (hasFee) feeMap[cur] = fee
                        if (chs.isNotEmpty()) chainMap[cur] = chs
                        if (cts.isNotEmpty()) contractMap[cur] = cts
                    }
                }
            } catch (e: Exception) {
            }
        }
        val out = HashMap<String, Row>()
        val usdtSt = statusMap["USDT"] ?: intArrayOf(1, 1)
        out["USDT"] = Row(1.0, 1.0, 99999.0, usdtSt[0], usdtSt[1], null)
        val arr = tickers.optJSONArray("data") ?: JSONArray()
        for (i in 0 until arr.length()) {
            val x = arr.getJSONObject(i)
            val s = x.optString("symbol")
            if (!s.endsWith("USDT")) continue
            val sym = s.replace("USDT", "").uppercase()
            val p = n(x.opt("lastPr"))
            val ask = n(x.opt("askPr")).let { if (it > 0) it else p }
            val bid = n(x.opt("bidPr")).let { if (it > 0) it else p }
            val v = n(x.opt("usdtVolume"))
            if (ask > 0 && bid > 0) {
                val st = statusMap[sym] ?: intArrayOf(1, 1)
                out[sym] = Row(ask, bid, round2(v / 1e5), st[0], st[1], feeMap[sym], chainMap[sym] ?: emptySet(), contractMap[sym] ?: emptySet())
            }
        }
        return out
    }

    private fun getGateio(client: OkHttpClient): Map<String, Row> {
        val tickers = JSONArray(get(client, "https://api.gateio.ws/api/v4/spot/tickers", 6))
        val statusMap = HashMap<String, IntArray>()
        val chainMap = HashMap<String, Set<String>>()
        val contractMap = HashMap<String, Set<String>>()
        val cRes = softGet(client, "https://api.gateio.ws/api/v4/spot/currencies", 5)
        if (cRes != null) {
            try {
                val arr = JSONArray(cRes)
                for (i in 0 until arr.length()) {
                    val item = arr.getJSONObject(i)
                    val cur = item.optString("currency").uppercase()
                    if (cur.isEmpty()) continue
                    val d: Int
                    val w: Int
                    if (item.optBoolean("delisted", false) || item.optBoolean("trade_disabled", false)) {
                        d = 0; w = 0
                    } else {
                        d = if (item.optBoolean("deposit_disabled", false)) 0 else 1
                        w = if (item.optBoolean("withdraw_disabled", false)) 0 else 1
                    }
                    statusMap[cur] = intArrayOf(d, w)
                    val chs = HashSet<String>()
                    val cts = HashSet<String>()
                    val chains = item.optJSONArray("chains")
                    if (chains != null) for (j in 0 until chains.length()) {
                        val ch = chains.getJSONObject(j)
                        ArbFilters.normChain(ch.optString("name"))?.let { chs.add(it) }
                        ArbFilters.cleanContract(ch.optString("addr"))?.let { cts.add(it) }
                    }
                    if (chs.isNotEmpty()) chainMap[cur] = chs
                    if (cts.isNotEmpty()) contractMap[cur] = cts
                }
            } catch (e: Exception) {
            }
        }
        val out = HashMap<String, Row>()
        val usdtSt = statusMap["USDT"] ?: intArrayOf(1, 1)
        out["USDT"] = Row(1.0, 1.0, 99999.0, usdtSt[0], usdtSt[1], null)
        for (i in 0 until tickers.length()) {
            val x = tickers.getJSONObject(i)
            val cp = x.optString("currency_pair")
            if (!cp.endsWith("_USDT")) continue
            val sym = cp.replace("_USDT", "").uppercase()
            val p = n(x.opt("last"))
            val ask = n(x.opt("lowest_ask")).let { if (it > 0) it else p }
            val bid = n(x.opt("highest_bid")).let { if (it > 0) it else p }
            val v = n(x.opt("quote_volume"))
            if (ask > 0 && bid > 0) {
                val st = statusMap[sym] ?: intArrayOf(1, 1)
                out[sym] = Row(ask, bid, round2(v / 1e5), st[0], st[1], null, chainMap[sym] ?: emptySet(), contractMap[sym] ?: emptySet())
            }
        }
        return out
    }

    private fun getLbank(client: OkHttpClient): Map<String, Row> {
        val tickers = JSONObject(get(client, "https://api.lbkex.com/v2/ticker/24hr.do?symbol=all", 6))
        val withdrawMap = HashMap<String, Int>()
        val feeMap = HashMap<String, Double>()
        val sRes = softGet(client, "https://api.lbkex.com/v2/withdrawConfigs.do?_=" + System.currentTimeMillis(), 5)
        if (sRes != null) {
            try {
                val arr = JSONObject(sRes).optJSONArray("data") ?: JSONArray()
                for (i in 0 until arr.length()) {
                    val item = arr.getJSONObject(i)
                    val cur = item.optString("assetCode").uppercase()
                    if (cur.isEmpty()) continue
                    val w = if (item.optBoolean("canWithDraw", false)) 1 else 0
                    withdrawMap[cur] = Math.max(withdrawMap[cur] ?: 0, w)
                    if (w == 1 && !item.isNull("fee") && item.optString("fee") != "") {
                        val fv = item.optDouble("fee", Double.NaN)
                        if (!fv.isNaN()) {
                            val prev = feeMap[cur]
                            feeMap[cur] = if (prev == null) fv else Math.min(prev, fv)
                        }
                    }
                }
            } catch (e: Exception) {
            }
        }
        val out = HashMap<String, Row>()
        out["USDT"] = Row(1.0, 1.0, 99999.0, 1, withdrawMap["USDT"] ?: 1, null)
        val arr = tickers.optJSONArray("data") ?: JSONArray()
        for (i in 0 until arr.length()) {
            val x = arr.getJSONObject(i)
            val s = x.optString("symbol")
            if (!s.endsWith("_usdt")) continue
            val sym = s.substring(0, s.length - 5).uppercase()
            val tk = x.optJSONObject("ticker") ?: JSONObject()
            val p = n(tk.opt("latest"))
            val v = n(tk.opt("turnover"))
            if (p > 0) {
                val w = withdrawMap[sym] ?: 1
                out[sym] = Row(p, p, round2(v / 1e5), 1, w, feeMap[sym])
            }
        }
        return out
    }

    // ---------- 엘뱅크 assetConfigs.do 건별 검증 (6시간 SharedPreferences 캐시) ----------
    data class LbAsset(val ts: Long, val chains: Map<String, ArbFilters.LbChain>)

    private const val KEY_LBANK_ASSETS = "arb_lbank_assets_v1"
    private const val LBANK_ASSET_TTL_MS = 6 * 3600 * 1000L

    private fun lbAssetsFromJson(raw: String?): MutableMap<String, LbAsset> {
        val out = HashMap<String, LbAsset>()
        if (raw.isNullOrBlank()) return out
        try {
            val root = JSONObject(raw)
            val it = root.keys()
            while (it.hasNext()) {
                val sym = it.next().uppercase()
                val o = root.optJSONObject(sym) ?: continue
                val ts = o.optLong("ts", 0L)
                val chObj = o.optJSONObject("chains") ?: continue
                val chains = HashMap<String, ArbFilters.LbChain>()
                val k2 = chObj.keys()
                while (k2.hasNext()) {
                    val nc = k2.next()
                    val c = chObj.optJSONObject(nc) ?: continue
                    chains[nc] = ArbFilters.LbChain(
                        c.optBoolean("dep", false), c.optBoolean("wd", false),
                        if (c.isNull("ct")) null else c.optString("ct", "").takeIf { it.isNotEmpty() }
                    )
                }
                if (chains.isNotEmpty()) out[sym] = LbAsset(ts, chains)
            }
        } catch (e: Exception) {
        }
        return out
    }

    private fun lbAssetsToJson(m: Map<String, LbAsset>): String {
        val root = JSONObject()
        val now = System.currentTimeMillis()
        for ((sym, a) in m) {
            if (now - a.ts > 7 * 24 * 3600 * 1000L) continue
            val o = JSONObject()
            o.put("ts", a.ts)
            val chObj = JSONObject()
            for ((nc, c) in a.chains) {
                val co = JSONObject()
                co.put("dep", c.dep)
                co.put("wd", c.wd)
                if (c.ct != null) co.put("ct", c.ct) else co.put("ct", JSONObject.NULL)
                chObj.put(nc, co)
            }
            o.put("chains", chObj)
            root.put(sym, o)
        }
        return root.toString()
    }

    /** syms 중 캐시가 없거나 6시간 지난 것만 최대 maxNew개 병렬 조회해 캐시에 쌓는다(7일 보관). */
    fun fetchLbankAssets(client: OkHttpClient, prefs: SharedPreferences, syms: List<String>, maxNew: Int = 8): Map<String, LbAsset> {
        val cache = lbAssetsFromJson(prefs.getString(KEY_LBANK_ASSETS, null))
        val now = System.currentTimeMillis()
        val fresh = HashMap<String, LbAsset>()
        val toFetch = ArrayList<String>()
        val seen = HashSet<String>()
        for (s0 in syms) {
            val s = s0.trim().uppercase()
            if (s.isEmpty() || !seen.add(s)) continue
            val ent = cache[s]
            if (ent != null && ent.chains.isNotEmpty() && now - ent.ts < LBANK_ASSET_TTL_MS) fresh[s] = ent
            else if (toFetch.size < maxNew) toFetch.add(s)
        }
        if (toFetch.isNotEmpty()) {
            val pool = Executors.newFixedThreadPool(Math.min(8, toFetch.size))
            try {
                val tasks = toFetch.map { s ->
                    Callable<Pair<String, LbAsset?>> {
                        val raw = softGet(client, "https://api.lbkex.com/v2/assetConfigs.do?assetCode=${s.lowercase()}&_=$now", 4)
                        if (raw == null) return@Callable null
                        val chains = ArbFilters.parseLbankAssetChains(raw)
                        if (chains.isEmpty()) null else Pair(s, LbAsset(System.currentTimeMillis(), chains))
                    }
                }
                val futs = pool.invokeAll(tasks, 5000L, TimeUnit.MILLISECONDS)
                var changed = false
                for (f in futs) {
                    if (f.isDone && !f.isCancelled) {
                        try {
                            val r = f.get()
                            if (r != null && r.second != null) {
                                cache[r.first] = r.second!!
                                fresh[r.first] = r.second!!
                                changed = true
                            }
                        } catch (e: Exception) {
                        }
                    }
                }
                if (changed) prefs.edit().putString(KEY_LBANK_ASSETS, lbAssetsToJson(cache)).apply()
            } finally {
                pool.shutdownNow()
            }
        }
        return fresh
    }

    private fun getFx(client: OkHttpClient): Double {
        val j = JSONObject(get(client, "https://open.er-api.com/v6/latest/USD", 5))
        return n(j.optJSONObject("rates")?.opt("KRW"))
    }

    /** 알림 판정용 스냅샷: extra 제외 10개 거래소 시세 + 환율. 느린 거래소는 10초 마감. */
    fun fetchSnapshot(client: OkHttpClient): Snapshot {
        val fetchers = linkedMapOf<String, (OkHttpClient) -> Map<String, Row>>(
            "upbit" to { c -> getUpbit(c) },
            "bithumb" to { c -> getBithumb(c) },
            "korbit" to { c -> getKorbit(c) },
            "coinone" to { c -> getCoinone(c) },
            "gopax" to { c -> getGopax(c) },
            "binance" to { c -> getBinance(c) },
            "okx" to { c -> getOkx(c) },
            "bitget" to { c -> getBitget(c) },
            "gateio" to { c -> getGateio(c) },
            "lbank" to { c -> getLbank(c) }
        )
        val pool = Executors.newFixedThreadPool(12)
        val markets = HashMap<String, Map<String, Row>>()
        try {
            val futs = HashMap<String, java.util.concurrent.Future<Map<String, Row>>>()
            for ((k, fn) in fetchers) futs[k] = pool.submit(Callable { fn(client) })
            val fxFut = pool.submit(Callable { getFx(client) })
            for ((k, f) in futs) {
                try {
                    markets[k] = f.get(12, TimeUnit.SECONDS)
                } catch (e: Exception) {
                    f.cancel(true)
                    markets[k] = HashMap()
                }
            }
            val fx = try { fxFut.get(6, TimeUnit.SECONDS) } catch (e: Exception) { 1340.0 }
            return Snapshot(markets, if (fx > 0) fx else 1340.0)
        } finally {
            pool.shutdownNow()
        }
    }

    private fun getBinance(client: OkHttpClient): Map<String, Row> {
        val bt = JSONArray(get(client, "https://data-api.binance.vision/api/v3/ticker/bookTicker", 6))
        val volRes = softGet(client, "https://data-api.binance.vision/api/v3/ticker/24hr", 6)
        val volMap = HashMap<String, Double>()
        if (volRes != null) {
            try {
                val arr = JSONArray(volRes)
                for (i in 0 until arr.length()) {
                    val x = arr.getJSONObject(i)
                    val s = x.optString("symbol")
                    if (s.endsWith("USDT")) volMap[s] = n(x.opt("quoteVolume"))
                }
            } catch (e: Exception) {
            }
        }
        val out = HashMap<String, Row>()
        // 공지 기반 입출금 중단(지갑 점검·네트워크 업그레이드 진행 중인 공지만) — 7분 캐시
        val maintSyms = getBinanceMaintenanceSyms(client, System.currentTimeMillis() / 1000L)
        out["USDT"] = Row(1.0, 1.0, 99999.0, 1, 1, null)
        for (i in 0 until bt.length()) {
            val x = bt.getJSONObject(i)
            val s = x.optString("symbol")
            if (!s.endsWith("USDT")) continue
            val sym = s.substring(0, s.length - 4).uppercase()
            val ask = n(x.opt("askPrice"))
            val bid = n(x.opt("bidPrice"))
            if (ask > 0 && bid > 0) {
                val blocked = maintSyms.contains(sym)
                out[sym] = Row(ask, bid, round2((volMap[s] ?: 0.0) / 1e5), if (blocked) 0 else 1, if (blocked) 0 else 1, null)
            }
        }
        return out
    }

    // ---------- 오더북 ----------
    private val gopaxSem = Semaphore(2)

    fun fetchBook(client: OkHttpClient, ex: String, symIn: String): Book {
        val s = symIn.uppercase()
        val depth = 30
        val asks = ArrayList<DoubleArray>()
        val bids = ArrayList<DoubleArray>()
        fun addAsk(p: Double, q: Double) { if (p > 0 && q > 0) asks.add(doubleArrayOf(p, q)) }
        fun addBid(p: Double, q: Double) { if (p > 0 && q > 0) bids.add(doubleArrayOf(p, q)) }
        when (ex) {
            "upbit" -> {
                val arr = JSONArray(get(client, "https://api.upbit.com/v1/orderbook?markets=KRW-$s", 6))
                val units = arr.getJSONObject(0).optJSONArray("orderbook_units") ?: JSONArray()
                for (i in 0 until Math.min(depth, units.length())) {
                    val u = units.getJSONObject(i)
                    addAsk(n(u.opt("ask_price")), n(u.opt("ask_size")))
                    addBid(n(u.opt("bid_price")), n(u.opt("bid_size")))
                }
            }
            "bithumb" -> {
                val d = JSONObject(get(client, "https://api.bithumb.com/public/orderbook/${s}_KRW?count=$depth", 6)).optJSONObject("data") ?: JSONObject()
                val a = d.optJSONArray("asks") ?: JSONArray()
                val b = d.optJSONArray("bids") ?: JSONArray()
                for (i in 0 until Math.min(depth, a.length())) { val x = a.getJSONObject(i); addAsk(n(x.opt("price")), n(x.opt("quantity"))) }
                for (i in 0 until Math.min(depth, b.length())) { val x = b.getJSONObject(i); addBid(n(x.opt("price")), n(x.opt("quantity"))) }
            }
            "korbit" -> {
                val d = JSONObject(get(client, "https://api.korbit.co.kr/v2/orderbook?symbol=${s.lowercase()}_krw", 6)).optJSONObject("data") ?: JSONObject()
                val a = d.optJSONArray("asks") ?: JSONArray()
                val b = d.optJSONArray("bids") ?: JSONArray()
                for (i in 0 until Math.min(depth, a.length())) { val x = a.getJSONObject(i); addAsk(n(x.opt("price")), n(x.opt("qty"))) }
                for (i in 0 until Math.min(depth, b.length())) { val x = b.getJSONObject(i); addBid(n(x.opt("price")), n(x.opt("qty"))) }
            }
            "coinone" -> {
                val d = JSONObject(get(client, "https://api.coinone.co.kr/public/v2/orderbook/KRW/$s?size=15", 6))
                val a = d.optJSONArray("asks") ?: JSONArray()
                val b = d.optJSONArray("bids") ?: JSONArray()
                for (i in 0 until Math.min(depth, a.length())) { val x = a.getJSONObject(i); addAsk(n(x.opt("price")), n(x.opt("qty"))) }
                for (i in 0 until Math.min(depth, b.length())) { val x = b.getJSONObject(i); addBid(n(x.opt("price")), n(x.opt("qty"))) }
            }
            "gopax" -> {
                gopaxSem.acquire()
                try {
                    var raw: String? = null
                    for (attempt in 0..1) {
                        val req = Request.Builder().url("https://api.gopax.co.kr/trading-pairs/$s-KRW/book").header("User-Agent", UA).build()
                        val call = client.newCall(req)
                        call.timeout().timeout(5, TimeUnit.SECONDS)
                        call.execute().use { resp ->
                            if (resp.code == 429 && attempt == 0) {
                                Thread.sleep(200)
                            } else if (!resp.isSuccessful) {
                                throw IOException("HTTP ${resp.code}")
                            } else {
                                raw = resp.body?.string() ?: "{}"
                            }
                        }
                        if (raw != null) break
                    }
                    val d = JSONObject(raw ?: "{}")
                    val a = d.optJSONArray("ask") ?: JSONArray()
                    val b = d.optJSONArray("bid") ?: JSONArray()
                    for (i in 0 until a.length()) {
                        val x = a.optJSONArray(i) ?: continue
                        if (x.length() < 3) continue
                        addAsk(n(x.opt(1)), n(x.opt(2)))
                    }
                    for (i in 0 until b.length()) {
                        val x = b.optJSONArray(i) ?: continue
                        if (x.length() < 3) continue
                        addBid(n(x.opt(1)), n(x.opt(2)))
                    }
                } finally {
                    gopaxSem.release()
                }
            }
            "binance" -> {
                val d = JSONObject(get(client, "https://data-api.binance.vision/api/v3/depth?symbol=${s}USDT&limit=50", 6))
                val a = d.optJSONArray("asks") ?: JSONArray()
                val b = d.optJSONArray("bids") ?: JSONArray()
                for (i in 0 until Math.min(depth, a.length())) { val x = a.getJSONArray(i); addAsk(n(x.opt(0)), n(x.opt(1))) }
                for (i in 0 until Math.min(depth, b.length())) { val x = b.getJSONArray(i); addBid(n(x.opt(0)), n(x.opt(1))) }
            }
            "okx" -> {
                val j = JSONObject(get(client, "https://www.okx.com/api/v5/market/books?instId=$s-USDT&sz=$depth", 6))
                val arr = j.optJSONArray("data") ?: JSONArray()
                val d = if (arr.length() > 0) arr.getJSONObject(0) else JSONObject()
                val a = d.optJSONArray("asks") ?: JSONArray()
                val b = d.optJSONArray("bids") ?: JSONArray()
                for (i in 0 until Math.min(depth, a.length())) { val x = a.getJSONArray(i); addAsk(n(x.opt(0)), n(x.opt(1))) }
                for (i in 0 until Math.min(depth, b.length())) { val x = b.getJSONArray(i); addBid(n(x.opt(0)), n(x.opt(1))) }
            }
            "bitget" -> {
                val d = JSONObject(get(client, "https://api.bitget.com/api/v2/spot/market/orderbook?symbol=${s}USDT&type=step0&limit=50", 6)).optJSONObject("data") ?: JSONObject()
                val a = d.optJSONArray("asks") ?: JSONArray()
                val b = d.optJSONArray("bids") ?: JSONArray()
                for (i in 0 until Math.min(depth, a.length())) { val x = a.getJSONArray(i); addAsk(n(x.opt(0)), n(x.opt(1))) }
                for (i in 0 until Math.min(depth, b.length())) { val x = b.getJSONArray(i); addBid(n(x.opt(0)), n(x.opt(1))) }
            }
            "gateio" -> {
                val d = JSONObject(get(client, "https://api.gateio.ws/api/v4/spot/order_book?currency_pair=${s}_USDT&limit=$depth", 6))
                val a = d.optJSONArray("asks") ?: JSONArray()
                val b = d.optJSONArray("bids") ?: JSONArray()
                for (i in 0 until Math.min(depth, a.length())) { val x = a.getJSONArray(i); addAsk(n(x.opt(0)), n(x.opt(1))) }
                for (i in 0 until Math.min(depth, b.length())) { val x = b.getJSONArray(i); addBid(n(x.opt(0)), n(x.opt(1))) }
            }
            "lbank" -> {
                val d = JSONObject(get(client, "https://api.lbkex.com/v2/depth.do?symbol=${s.lowercase()}_usdt&size=$depth", 6)).optJSONObject("data") ?: JSONObject()
                val a = d.optJSONArray("asks") ?: JSONArray()
                val b = d.optJSONArray("bids") ?: JSONArray()
                for (i in 0 until Math.min(depth, a.length())) { val x = a.getJSONArray(i); addAsk(n(x.opt(0)), n(x.opt(1))) }
                for (i in 0 until Math.min(depth, b.length())) { val x = b.getJSONArray(i); addBid(n(x.opt(0)), n(x.opt(1))) }
            }
        }
        asks.sortBy { it[0] }
        bids.sortByDescending { it[0] }
        return Book(asks.take(depth), bids.take(depth))
    }

    /** [ex|sym] 여러 오더북을 병렬로(최대 12개) 5초 마감으로 가져온다. 실패/마감은 빈 Book. */
    fun fetchBooks(client: OkHttpClient, keys: List<Pair<String, String>>): Map<String, Book> {
        val out = HashMap<String, Book>()
        if (keys.isEmpty()) return out
        val pool = Executors.newFixedThreadPool(12)
        try {
            val tasks = keys.map { (ex, sym) ->
                Callable<Pair<String, Book?>?> {
                    try {
                        Pair("$ex|$sym", fetchBook(client, ex, sym))
                    } catch (e: Exception) {
                        null
                    }
                }
            }
            val futures = pool.invokeAll(tasks, 6500, TimeUnit.MILLISECONDS)
            for (f in futures) {
                if (f.isDone && !f.isCancelled) {
                    try {
                        val r = f.get()
                        if (r != null && r.second != null) out[r.first] = r.second!!
                    } catch (e: Exception) {
                    }
                }
            }
        } finally {
            pool.shutdownNow()
        }
        return out
    }
}
