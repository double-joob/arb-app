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
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

/**
 * 백그라운드 푸시 알림 감시 서비스(ForegroundService, dataSync).
 *
 * 별도 서버/Firebase 없이 폰 안에서 3분마다 10개 거래소(트래블룰 연동) 공개 시세를 직접 조회해
 * 실질 순수익 >= 30,000원(기본) 기회를 찾으면 상단 헤즈업 알림을 띄운다.
 *  - 상시 알림(IMPORTANCE_LOW) 1줄로 백그라운드 생존 유지
 *  - 기회 발견 시 IMPORTANCE_HIGH 헤즈업 알림 (탭하면 MainActivity)
 *  - 동일 경로(sym|buy|sell) 30분 쿨다운
 *  - arb_alerts_enabled / arb_muted_ex / arb_hidden_syms / arb_hidden_routes / 투자금 설정을 즉시 반영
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
        val feePct: Double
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
        goForeground("백그라운드 감시 시작 중...")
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
                description = "3만원 이상 아비트라지 기회가 나오면 상단 팝업으로 알려줌"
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
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("트래블룰 아비트라지 감시 중")
            .setContentText(text)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setContentIntent(contentIntent(1))
        if (Build.VERSION.SDK_INT < 26) {
            b.setPriority(Notification.PRIORITY_LOW)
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

    private fun nowHHMM(): String = SimpleDateFormat("HH:mm", Locale.KOREA).format(Date())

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
                    val summary = runCheck()
                    updateMonitorNoti(summary)
                } catch (e: Throwable) {
                    try { updateMonitorNoti("확인 지연 · ${nowHHMM()}") } catch (t: Throwable) {
                    }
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

    /** 거래소 공개 시세·호가를 조회해 조건(실질 순수익 >= 최소 순수익) 충족 시 헤즈업 알림 발송. */
    private fun runCheck(): String {
        val nowSec = System.currentTimeMillis() / 1000L
        val snap = ArbMarket.fetchSnapshot(client)
        val mkts = snap.markets
        val krEmpty = listOf("upbit", "bithumb", "korbit", "coinone").all { (mkts[it] ?: emptyMap()).isEmpty() }
        if (krEmpty) return "시세 조회 실패 · ${nowHHMM()}"

        val conv = mkts["upbit"]?.get("USDT")?.ask?.let { if (it > 0) it else snap.fx } ?: snap.fx
        val amount = ArbSettings.amountKrw(prefs, conv).toDouble()
        val muted = ArbSettings.mutedEx(prefs).map { it.lowercase() }.toSet()
        val hiddenSyms = ArbSettings.hiddenSyms(prefs)
        val hiddenRoutes = ArbSettings.hiddenRoutes(prefs)
        val minProfit = ArbSettings.minProfit(prefs)

        val alertEx = listOf("upbit", "bithumb", "korbit", "coinone", "gopax", "binance", "okx", "bitget", "gateio", "lbank")
        val symSet = LinkedHashSet<String>()
        for (ex in alertEx) symSet.addAll((mkts[ex] ?: emptyMap()).keys)

        val cands = ArrayList<Cand>()
        for (sym in symSet) {
            if (sym == "USDT" || sym == "USDC" || sym == "USD1") continue
            if (hiddenSyms.contains(sym.uppercase())) continue
            val entries = ArrayList<Ent>()
            for (ex in alertEx) {
                val meta = ArbMarket.EXCHANGES[ex] ?: continue
                val row = mkts[ex]?.get(sym) ?: continue
                if (row.ask <= 0 && row.bid <= 0) continue
                val isGlobal = meta.region == "GLOBAL"
                entries.add(
                    Ent(
                        ex = ex,
                        isGlobal = isGlobal,
                        buyKrw = if (isGlobal) row.ask * conv else row.ask,
                        sellKrw = if (isGlobal) row.bid * conv else row.bid,
                        vol = row.vol,
                        depOk = row.depOk,
                        wdOk = row.wdOk,
                        wdFeeCoin = row.wdFeeCoin,
                        feePct = meta.feePct
                    )
                )
            }
            if (entries.size < 2) continue
            for (b in entries) {
                for (s in entries) {
                    if (b.ex == s.ex) continue
                    if (muted.contains(b.ex) || muted.contains(s.ex)) continue
                    if (b.buyKrw <= 0 || s.sellKrw <= 0) continue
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
                    if (hiddenRoutes.contains("${sym}|${b.ex}|${s.ex}".uppercase())) continue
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
                                sym = sym, buyEx = b.ex, sellEx = s.ex, netPct = netPct, liqScore = liqScore,
                                buyIsGlobal = b.isGlobal, sellIsGlobal = s.isGlobal,
                                wdFeeCoin = b.wdFeeCoin, buyFeePct = b.feePct, sellFeePct = s.feePct
                            )
                        )
                    }
                }
            }
        }
        if (cands.isEmpty()) return "이상 없음 · ${nowHHMM()}"

        val byPct = cands.sortedByDescending { it.netPct }.take(25)
        val byLiq = cands.sortedByDescending { it.liqScore }.take(25)
        val seen = HashSet<String>()
        val top = ArrayList<Cand>()
        for (c in byPct + byLiq) {
            val pk = "${c.sym}|${c.buyEx}|${c.sellEx}"
            if (seen.add(pk)) top.add(c)
        }

        val cooldowns = ArbSettings.cooldowns(prefs)
        cooldowns.entries.removeAll { nowSec - it.value >= ArbSettings.DEFAULT_COOLDOWN_SEC }
        val targets = top.filter { !cooldowns.containsKey("${it.sym}|${it.buyEx}|${it.sellEx}") }
        if (targets.isEmpty()) {
            ArbSettings.saveCooldowns(prefs, cooldowns)
            return "쿨다운 중 · ${nowHHMM()}"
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
            val key = "${c.sym}|${c.buyEx}|${c.sellEx}"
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
        return if (alerts > 0) "기회 ${alerts}건 알림 · ${nowHHMM()}" else "이상 없음 · ${nowHHMM()}"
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
