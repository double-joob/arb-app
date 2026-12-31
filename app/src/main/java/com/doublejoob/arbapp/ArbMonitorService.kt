package com.doublejoob.arbapp

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import okhttp3.OkHttpClient
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

/**
 * 백그라운드 푸시 알림 감시 서비스(ForegroundService, dataSync) — 3분 주기.
 *
 * 별도 서버/Firebase 없이 폰 안에서 3분마다 10개 거래소(트래블룰 연동) 공개 시세를 직접 조회해
 * 실질 순수익 >= 알림 최소 수익(arb_min_profit_krw, 기본 30,000원) 기회를 찾으면 상단 헤즈업 알림을 띄운다.
 *  - 상시 알림(IMPORTANCE_LOW) 1줄 "실시간 아비트라지 감시 중" — 소리·진동 없음, 탭하면 MainActivity
 *  - 새 기회 발견 시 IMPORTANCE_HIGH 헤즈업 알림
 *  - 동일 경로(sym|buy|sell) 30분 쿨다운
 *  - 증권형·주식·ETF 토큰 차단: 내장 시드(STOCK_SEED_SYMS) + Gate categories 6시간 캐시 + stock_excluded_syms
 *  - 숨김 코인(arb_hidden_syms)·숨김 경로(arb_hidden_routes)는 대소문자 정규화해 100% 제외
 *  - arb_alerts_enabled / arb_muted_ex / arb_min_profit_krw / 투자금 설정을 즉시 반영
 */
class ArbMonitorService : Service() {

    companion object {
        const val ACTION_START = "com.doublejoob.arbapp.action.START_MONITOR"
        const val ACTION_STOP = "com.doublejoob.arbapp.action.STOP_MONITOR"
        const val CH_MONITOR = "arb_monitor"
        const val CH_ALERTS = "arb_alerts"
        const val NOTI_MONITOR_ID = 1001
        const val ALERT_NOTI_BASE = 2000
        const val CHECK_INTERVAL_MS = 180_000L // 3분마다 시세 확인
        const val STOCK_META_TTL_MS = 6 * 3600 * 1000L
        const val MONITOR_TEXT = "실시간 아비트라지 감시 중"
    }

    private lateinit var prefs: SharedPreferences
    private lateinit var client: OkHttpClient
    private lateinit var nm: NotificationManager
    private val running = AtomicBoolean(false)
    private val alertIdSeq = AtomicInteger(0)
    private var worker: Thread? = null

    private data class Ent(
        val ex: String,
        val isGlobal: Boolean,
        val buyKrw: Double,
        val sellKrw: Double,
        val vol: Double,
        val depOk: Int,
        val wdOk: Int,
        val wdFeeCoin: Double?,
        val feePct: Double,
        val midKrw: Double = 0.0,
        val chains: Set<String> = emptySet(),
        val contracts: Set<String> = emptySet()
    )

    private data class Cand(
        val sym: String,
        val buyEx: String,
        val sellEx: String,
        val netPct: Double,
        val liqScore: Double,
        val buyIsGlobal: Boolean,
        val sellIsGlobal: Boolean,
        val wdFeeCoin: Double?,
        val buyFeePct: Double,
        val sellFeePct: Double
    )

    private data class MatchResult(
        val qty: Double,
        val totalBuy: Double,
        val totalSell: Double,
        val avgBuy: Double,
        val avgSell: Double,
        val maxBuyAk: Double,
        val minSellBk: Double,
        val netProfit: Long,
        val roiPct: Double
    )

    override fun onCreate() {
        super.onCreate()
        prefs = getSharedPreferences(ArbSettings.PREFS, MODE_PRIVATE)
        client = ArbMarket.newClient()
        nm = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
        createChannels()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent != null && intent.action == ACTION_STOP) {
            stopMonitorNow()
            return START_NOT_STICKY
        }
        createChannels()
        goForeground(MONITOR_TEXT)
        startWorker()
        return START_STICKY
    }

    override fun onDestroy() {
        running.set(false)
        try { worker?.interrupt() } catch (e: Exception) {
        }
        worker = null
        super.onDestroy()
    }

    private fun stopMonitorNow() {
        running.set(false)
        try { stopForeground(true) } catch (e: Exception) {
        }
        stopSelf()
    }

    // ---------- 알림 채널/알림 ----------
    private fun createChannels() {
        if (Build.VERSION.SDK_INT >= 26) {
            val mon = NotificationChannel(CH_MONITOR, "아비트라지 감시 상태", NotificationManager.IMPORTANCE_LOW).apply {
                description = "백그라운드에서 시세를 확인하는 동안 표시되는 조용한 알림"
                setShowBadge(false)
                enableVibration(false)
                setSound(null, null)
            }
            val alerts = NotificationChannel(CH_ALERTS, "아비트라지 기회 알림", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "설정한 최소 수익 이상 아비트라지 기회가 나오면 상단 팝업으로 알려줌"
                enableVibration(true)
                enableLights(true)
            }
            nm.createNotificationChannel(mon)
            nm.createNotificationChannel(alerts)
        }
    }

    private fun notifBuilder(channelId: String): Notification.Builder {
        return if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, channelId) else Notification.Builder(this)
    }

    private fun contentIntent(requestCode: Int): PendingIntent {
        val i = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        return PendingIntent.getActivity(this, requestCode, i, flags)
    }

    private fun buildMonitorNotification(text: String): Notification {
        val b = notifBuilder(CH_MONITOR)
            .setSmallIcon(android.R.drawable.stat_notify_sync_noanim)
            .setContentTitle(text)
            .setContentText("새 기회가 잡히면 알림으로 알려드려요")
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setContentIntent(contentIntent(1))
        if (Build.VERSION.SDK_INT < 26) {
            b.setPriority(Notification.PRIORITY_LOW)
            b.setDefaults(0)
        }
        return b.build()
    }

    private fun goForeground(text: String) {
        val n = buildMonitorNotification(text)
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(NOTI_MONITOR_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            startForeground(NOTI_MONITOR_ID, n)
        }
    }

    private fun updateMonitorNoti(text: String) {
        try {
            nm.notify(NOTI_MONITOR_ID, buildMonitorNotification(text))
        } catch (e: Exception) {
        }
    }

    private fun postAlert(c: Cand, m: MatchResult) {
        val buyName = ArbMarket.EXCHANGES[c.buyEx]?.name ?: c.buyEx
        val sellName = ArbMarket.EXCHANGES[c.sellEx]?.name ?: c.sellEx
        val profitStr = String.format(Locale.KOREA, "%,d", m.netProfit)
        val title = "🟢 ${c.sym}  $buyName → $sellName  +${profitStr}원"
        val body = "순수익 +${profitStr}원 (${String.format(Locale.US, "%.2f", m.roiPct)}%) · " +
            "매수 평균 ${fmtPrice(m.avgBuy)}원 · 매도 평균 ${fmtPrice(m.avgSell)}원 · " +
            "체결 ${fmtQty(m.qty)} ${c.sym}"
        val notifyId = ALERT_NOTI_BASE + (alertIdSeq.getAndIncrement() % 500)
        val b = notifBuilder(CH_ALERTS)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(Notification.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setContentIntent(contentIntent(notifyId))
        if (Build.VERSION.SDK_INT < 26) {
            b.setPriority(Notification.PRIORITY_HIGH)
            b.setDefaults(Notification.DEFAULT_ALL)
        }
        try {
            nm.notify(notifyId, b.build())
        } catch (e: Exception) {
        }
    }

    private fun fmtPrice(v: Double): String = when {
        v >= 100.0 -> String.format(Locale.KOREA, "%,.0f", v)
        v >= 1.0 -> String.format(Locale.KOREA, "%,.2f", v)
        else -> String.format(Locale.US, "%.4f", v)
    }

    private fun fmtQty(v: Double): String = when {
        v >= 1000.0 -> String.format(Locale.KOREA, "%,.0f", v)
        v >= 1.0 -> String.format(Locale.US, "%.4f", v)
        else -> String.format(Locale.US, "%.6f", v)
    }

    private fun nowHHMM(): String = java.text.SimpleDateFormat("HH:mm", Locale.KOREA).format(java.util.Date())

    // ---------- 감시 루프 ----------
    private fun startWorker() {
        if (!running.compareAndSet(false, true)) return
        worker = Thread({
            while (running.get()) {
                try {
                    if (!ArbSettings.alertsEnabled(prefs)) {
                        stopMonitorNow()
                        break
                    }
                    runCheck()
                } catch (e: Throwable) {
                }
                var slept = 0L
                while (running.get() && slept < CHECK_INTERVAL_MS) {
                    try {
                        Thread.sleep(500)
                    } catch (e: InterruptedException) {
                        break
                    }
                    slept += 500
                }
            }
        }, "arb-monitor").apply {
            isDaemon = true
            start()
        }
    }

    /** Gate 증권형 토큰 메타(6시간 캐시)를 확보한다. 실패하면 직전 캐시를 그대로 쓴다. */
    private fun loadGateStockSyms(nowMs: Long): Set<String> {
        val saved = ArbSettings.stockGateSyms(prefs)
        val ts = ArbSettings.stockGateTs(prefs)
        if (ts > 0L && nowMs - ts < STOCK_META_TTL_MS && saved.isNotEmpty()) return saved
        val fresh = try {
            ArbMarket.fetchGateStockMeta(client)
        } catch (e: Exception) {
            emptySet()
        }
        if (fresh.isNotEmpty()) {
            ArbSettings.saveStockGateSyms(prefs, fresh, nowMs)
            return fresh
        }
        return saved
    }

    /** 거래소 공개 시세·호가를 조회해 조건(실질 순수익 >= 알림 최소 수익) 충족 시 헤즈업 알림 발송. */
    private fun runCheck(): Int {
        val nowMs = System.currentTimeMillis()
        val nowSec = nowMs / 1000L
        val snap = ArbMarket.fetchSnapshot(client)
        val mkts = snap.markets
        val krEmpty = listOf("upbit", "bithumb", "korbit", "coinone").all { (mkts[it] ?: emptyMap()).isEmpty() }
        if (krEmpty) return 0

        val conv = mkts["upbit"]?.get("USDT")?.ask?.let { if (it > 0) it else snap.fx } ?: snap.fx
        val amount = ArbSettings.amountKrw(prefs, conv).toDouble()
        val muted = ArbSettings.mutedEx(prefs).map { it.lowercase() }.toSet()
        val hiddenSyms = ArbSettings.hiddenSyms(prefs)
        val hiddenRoutes = ArbSettings.hiddenRoutes(prefs)
        val minProfit = ArbSettings.minProfit(prefs)
        val gateStock = loadGateStockSyms(nowMs)
        val seedBlock = ArbMarket.STOCK_SEED_SYMS + ArbSettings.stockExtraSyms(prefs)

        val alertEx = listOf("upbit", "bithumb", "korbit", "coinone", "gopax", "binance", "okx", "bitget", "gateio", "lbank")
        val symSet = LinkedHashSet<String>()
        for (ex in alertEx) symSet.addAll((mkts[ex] ?: emptyMap()).keys)

        // ---------- v1.3 공지·엘뱅크 assetConfigs·가격 괴리 준비 ----------
        // 엘뱅크 종목별 체인·컨트랙트·입출금 상태: 가격 괴리가 큰 lbank 종목부터 최대 8개씩 조회(6시간 캐시)
        val lbMids = HashMap<String, Double>()
        val otherMids = HashMap<String, HashMap<String, Double>>()
        for (ex in alertEx) {
            val meta = ArbMarket.EXCHANGES[ex] ?: continue
            val isGlobal = meta.region == "GLOBAL"
            val m = if (ex == "lbank") lbMids else HashMap<String, Double>().also { otherMids[ex] = it }
            for ((sym, row) in mkts[ex] ?: emptyMap()) {
                val a = row.ask
                val b = row.bid
                val rawMid = if (a > 0 && b > 0) (a + b) / 2.0 else (if (a > 0) a else b)
                if (rawMid > 0) m[sym.uppercase()] = if (isGlobal) rawMid * conv else rawMid
            }
        }
        val lbAssets: Map<String, ArbMarket.LbAsset> = try {
            val prio = ArbFilters.lbankProbePriority(lbMids, otherMids).take(40)
            if (prio.isNotEmpty()) ArbMarket.fetchLbankAssets(client, prefs, prio) else emptyMap()
        } catch (e: Exception) {
            emptyMap()
        }
        val noticeMigrationSyms: Set<String> = try {
            ArbMarket.noticeMigrationSyms(client, nowSec)
        } catch (e: Exception) {
            emptySet()
        }

        val cands = ArrayList<Cand>()
        for (sym in symSet) {
            val symU = ArbFilters.normalizeSym(sym)
            if (symU == "USDT" || symU == "USDC" || symU == "USD1") continue
            // 숨김 코인: 어느 경로든 알림 제외
            if (hiddenSyms.contains(symU)) continue
            // 증권형 토큰(시드·추가 차단 목록): 어느 경로든 알림 제외
            if (seedBlock.contains(symU)) continue
            val entries = ArrayList<Ent>()
            for (ex in alertEx) {
                val meta = ArbMarket.EXCHANGES[ex] ?: continue
                val row = mkts[ex]?.get(sym) ?: continue
                if (row.ask <= 0 && row.bid <= 0) continue
                val isGlobal = meta.region == "GLOBAL"
                var depOk = row.depOk
                var wdOk = row.wdOk
                var chains = row.chains
                var contracts = row.contracts
                if (ex == "lbank") {
                    val la = lbAssets[symU]
                    if (la != null && la.chains.isNotEmpty()) {
                        chains = la.chains.keys
                        contracts = la.chains.values.mapNotNull { it.ct }.toSet()
                        depOk = if (la.chains.values.any { it.dep }) 1 else 0
                        wdOk = if (la.chains.values.any { it.wd }) 1 else 0
                    }
                }
                val rawMid = if (row.ask > 0 && row.bid > 0) (row.ask + row.bid) / 2.0 else (if (row.ask > 0) row.ask else row.bid)
                val midKrw = if (rawMid > 0) (if (isGlobal) rawMid * conv else rawMid) else 0.0
                entries.add(
                    Ent(
                        ex = ex,
                        isGlobal = isGlobal,
                        buyKrw = if (isGlobal) row.ask * conv else row.ask,
                        sellKrw = if (isGlobal) row.bid * conv else row.bid,
                        vol = row.vol,
                        depOk = depOk,
                        wdOk = wdOk,
                        wdFeeCoin = row.wdFeeCoin,
                        feePct = meta.feePct,
                        midKrw = midKrw,
                        chains = chains,
                        contracts = contracts
                    )
                )
            }
            if (entries.size < 2) continue
            val medPrice = ArbFilters.median(entries.map { it.midKrw }.filter { it > 0 })
            val chainSplit = ArbFilters.isChainSplit(entries.filter { it.ex != "lbank" }.map { it.chains })
            val noticeMig = noticeMigrationSyms.contains(symU)
            for (b in entries) {
                for (s in entries) {
                    if (b.ex == s.ex) continue
                    if (muted.contains(b.ex) || muted.contains(s.ex)) continue
                    if (b.buyKrw <= 0 || s.sellKrw <= 0) continue
                    // 증권형 토큰: 시드에 없어도 Gate가 증권 카테고리로 태깅한 심볼은 Gate 레그 경로 차단
                    if (ArbFilters.isStockBlockedRoute(symU, b.ex, s.ex, emptySet(), gateStock)) continue
                    // 숨김 경로: "SYM|buy|sell"(심볼 대문자·거래소 소문자) 정규화 비교
                    if (hiddenRoutes.contains(ArbFilters.routeKey(symU, b.ex, s.ex))) continue
                    // 트래블룰 허용 조합(peers)만
                    if (b.isGlobal != s.isGlobal) {
                        val krEx = if (b.isGlobal) s.ex else b.ex
                        val otherEx = if (b.isGlobal) b.ex else s.ex
                        val krMeta = ArbMarket.EXCHANGES[krEx]
                        if (krMeta != null && krMeta.peers.isNotEmpty() && !krMeta.peers.contains(otherEx)) continue
                    } else if (!b.isGlobal) {
                        val krMeta = ArbMarket.EXCHANGES[b.ex]
                        if (krMeta != null && krMeta.peers.isNotEmpty() && !krMeta.peers.contains(s.ex)) continue
                    }
                    // v1.3: 동명이인 컨트랙트 충돌 / 체인 갈림 / 공지 마이그레이션 / 3배 가격 괴리 차단
                    val contractConflict = b.contracts.isNotEmpty() && s.contracts.isNotEmpty() && b.contracts.intersect(s.contracts).isEmpty()
                    if (contractConflict) continue
                    if (chainSplit) {
                        if (b.chains.isEmpty() || s.chains.isEmpty() || b.chains.intersect(s.chains).isEmpty()) continue
                    } else if (b.chains.isNotEmpty() && s.chains.isNotEmpty() && b.chains.intersect(s.chains).isEmpty()) {
                        continue
                    }
                    val sameToken = ArbFilters.isIdentityConfirmedSame(b.contracts, s.contracts, b.chains, s.chains)
                    if (noticeMig && !sameToken) continue
                    if (ArbFilters.priceDiverged(b.midKrw, s.midKrw, medPrice)) {
                        val sameContract = b.contracts.isNotEmpty() && s.contracts.isNotEmpty() && b.contracts.intersect(s.contracts).isNotEmpty()
                        if (!sameContract) continue
                    }
                    if (b.wdOk == 0 || s.depOk == 0) continue
                    val grossPct = ((s.sellKrw - b.buyKrw) / b.buyKrw) * 100.0
                    if (grossPct <= 0 || grossPct >= 15.0) continue
                    val wdPct = if (b.ex == "bithumb") 1.0 else 0.0
                    val netPct = grossPct - b.feePct - s.feePct - wdPct
                    if (netPct > 0) {
                        val minVol = Math.min(b.vol, s.vol)
                        val liqScore = netPct * Math.max(0.05, Math.min(minVol, 50.0))
                        cands.add(
                            Cand(
                                sym = symU, buyEx = b.ex, sellEx = s.ex, netPct = netPct, liqScore = liqScore,
                                buyIsGlobal = b.isGlobal, sellIsGlobal = s.isGlobal,
                                wdFeeCoin = b.wdFeeCoin, buyFeePct = b.feePct, sellFeePct = s.feePct
                            )
                        )
                    }
                }
            }
        }
        if (cands.isEmpty()) return 0

        val byPct = cands.sortedByDescending { it.netPct }.take(25)
        val byLiq = cands.sortedByDescending { it.liqScore }.take(25)
        val seen = HashSet<String>()
        val top = ArrayList<Cand>()
        for (c in byPct + byLiq) {
            val pk = ArbFilters.routeKey(c.sym, c.buyEx, c.sellEx)
            if (seen.add(pk)) top.add(c)
        }

        val cooldowns = ArbSettings.cooldowns(prefs)
        cooldowns.entries.removeAll { nowSec - it.value >= ArbSettings.DEFAULT_COOLDOWN_SEC }
        val targets = top.filter { !cooldowns.containsKey(ArbFilters.routeKey(it.sym, it.buyEx, it.sellEx)) }
        if (targets.isEmpty()) {
            ArbSettings.saveCooldowns(prefs, cooldowns)
            return 0
        }

        val needed = LinkedHashSet<String>()
        for (c in targets) {
            needed.add("${c.buyEx}|${c.sym}")
            needed.add("${c.sellEx}|${c.sym}")
        }
        val keyPairs = needed.take(80).map { val i = it.indexOf('|'); Pair(it.substring(0, i), it.substring(i + 1)) }
        val books = ArbMarket.fetchBooks(client, keyPairs)

        var alerts = 0
        for (c in targets) {
            val key = ArbFilters.routeKey(c.sym, c.buyEx, c.sellEx)
            val bb = books["${c.buyEx}|${c.sym}"] ?: continue
            val sb = books["${c.sellEx}|${c.sym}"] ?: continue
            if (bb.asks.isEmpty() || sb.bids.isEmpty()) continue
            val m = matchDepth(c, bb.asks, sb.bids, amount, conv) ?: continue
            if (m.netProfit >= minProfit) {
                postAlert(c, m)
                cooldowns[key] = nowSec
                alerts++
                if (alerts >= 5) break
            }
        }
        ArbSettings.saveCooldowns(prefs, cooldowns)
        return alerts
    }

    /** 실질 호가 매칭(투포인터). check.sh / calcMatchedDepth 와 같은 방식. */
    private fun matchDepth(c: Cand, asksRaw: List<DoubleArray>, bidsRaw: List<DoubleArray>, amount: Double, conv: Double): MatchResult? {
        val asks = asksRaw
            .map { doubleArrayOf(if (c.buyIsGlobal) it[0] * conv else it[0], it[1]) }
            .filter { it[0] > 0 && it[1] > 0 }
            .sortedBy { it[0] }
            .take(30)
        val bids = bidsRaw
            .map { doubleArrayOf(if (c.sellIsGlobal) it[0] * conv else it[0], it[1]) }
            .filter { it[0] > 0 && it[1] > 0 }
            .sortedByDescending { it[0] }
            .take(30)
        if (asks.isEmpty() || bids.isEmpty()) return null

        val buyFeeRate = c.buyFeePct / 100.0
        val sellFeeRate = c.sellFeePct / 100.0
        val isBithumbWd = c.buyEx == "bithumb"
        val wdExtraRate = if (isBithumbWd) 0.01 else 0.0

        var i = 0
        var j = 0
        var remA = asks[0][1]
        var remB = bids[0][1]
        var remBudget = amount
        var totalQty = 0.0
        var totalBuy = 0.0
        var totalSell = 0.0
        var totalFee = 0.0
        var maxBuyAk = 0.0
        var minSellBk = 0.0

        while (i < asks.size && j < bids.size && remBudget > 100.0) {
            val ak = asks[i][0]
            val bk = bids[j][0]
            if (bk * (1.0 - wdExtraRate) * (1.0 - sellFeeRate) <= ak * (1.0 + buyFeeRate)) break
            val maxQByBudget = remBudget / ak
            val dq = Math.min(Math.min(remA, remB), maxQByBudget)
            if (dq <= 1e-12) break
            totalQty += dq
            totalBuy += dq * ak
            totalSell += dq * bk
            maxBuyAk = ak
            minSellBk = bk
            totalFee += dq * (ak * buyFeeRate + bk * sellFeeRate + bk * wdExtraRate * (1.0 - sellFeeRate))
            remBudget -= dq * ak
            remA -= dq
            remB -= dq
            if (remA <= 1e-12) {
                i++
                remA = if (i < asks.size) asks[i][1] else 0.0
            }
            if (remB <= 1e-12) {
                j++
                remB = if (j < bids.size) bids[j][1] else 0.0
            }
        }
        if (totalQty <= 0 || totalBuy <= 0) return null

        val wdFeeCoin = c.wdFeeCoin
        val fixedWd = if (isBithumbWd) 0L else if (wdFeeCoin != null) Math.round(wdFeeCoin * asks[0][0]) else feeHintFor(c.sym).toLong()
        val netProfit = Math.round(totalSell - totalBuy - totalFee - fixedWd)
        if (netProfit <= 0) return null
        val roiPct = (netProfit.toDouble() / totalBuy) * 100.0
        return MatchResult(
            qty = totalQty,
            totalBuy = totalBuy,
            totalSell = totalSell,
            avgBuy = totalBuy / totalQty,
            avgSell = totalSell / totalQty,
            maxBuyAk = maxBuyAk,
            minSellBk = minSellBk,
            netProfit = netProfit,
            roiPct = roiPct
        )
    }

    /** 출금 수수료를 거래소 API가 주지 않을 때 쓰는 심볼별 추정값(원). backend.js NETWORK_HINTS 와 동일. */
    private fun feeHintFor(sym: String): Int {
        return HINT_FEE[sym.uppercase()] ?: 500
    }

    private val HINT_FEE = mapOf(
        "XRP" to 500, "TRX" to 400, "SOL" to 800, "XLM" to 100, "EOS" to 100, "ALGO" to 100,
        "HBAR" to 200, "TON" to 500, "SUI" to 500, "APT" to 500, "NEAR" to 500, "ATOM" to 500,
        "SEI" to 300, "INJ" to 500, "TIA" to 500, "ARB" to 500, "OP" to 500, "POL" to 400,
        "MATIC" to 400, "AVAX" to 800, "ADA" to 800, "DOT" to 800, "VET" to 500, "IOTA" to 300,
        "BCH" to 1000, "LTC" to 800, "DOGE" to 500, "BONK" to 800, "WIF" to 800, "JUP" to 800,
        "PYTH" to 800, "PENGU" to 800, "TRUMP" to 800, "USDT" to 1400, "USDC" to 1000,
        "ETH" to 5000, "LINK" to 4000, "AAVE" to 4000, "UNI" to 4000, "PEPE" to 4000,
        "SHIB" to 4000, "ONDO" to 4000, "ENA" to 4000, "WLD" to 1000, "BTC" to 15000
    )
}
