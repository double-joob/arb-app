package com.doublejoob.arbapp

import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject

/** WebView(JS localStorage) 설정과 ArbMonitorService(SharedPreferences) 사이의 공용 설정 저장소. */
object ArbSettings {
    const val PREFS = "arb_native_prefs"
    const val K_ALERTS = "arb_alerts_enabled"
    const val K_MUTED_EX = "arb_muted_ex"
    const val K_HIDDEN_SYMS = "arb_hidden_syms"
    const val K_HIDDEN_ROUTES = "arb_hidden_routes"
    const val K_AMT_UNIT = "arb_amt_unit"
    const val K_AMOUNT = "arb_amount"
    const val K_AMOUNT_USDT = "arb_amount_usdt"
    const val K_MIN_PROFIT = "arb_min_profit_krw"
    const val K_COOLDOWNS = "arb_cooldowns"

    const val DEFAULT_MIN_PROFIT = 30000
    const val DEFAULT_COOLDOWN_SEC = 1800L

    fun alertsEnabled(p: SharedPreferences): Boolean {
        val raw = p.getString(K_ALERTS, null) ?: return true
        val v = raw.trim().lowercase()
        return !(v == "false" || v == "0" || v == "off")
    }

    fun parseArray(raw: String?): List<String> {
        if (raw.isNullOrBlank()) return emptyList()
        return try {
            val arr = JSONArray(raw)
            val out = ArrayList<String>()
            for (i in 0 until arr.length()) {
                val s = arr.optString(i, "")
                if (s.isNotEmpty()) out.add(s)
            }
            out
        } catch (e: Exception) {
            emptyList()
        }
    }

    /** 거래소별 알림 제외: 저장값이 없을 때만 빗썸을 기본 제외로 쓴다. 저장된 []는 그대로 유지. */
    fun mutedEx(p: SharedPreferences): List<String> {
        val raw = p.getString(K_MUTED_EX, null) ?: return listOf("bithumb")
        if (raw.isBlank()) return listOf("bithumb")
        return parseArray(raw)
    }

    fun hiddenSyms(p: SharedPreferences): Set<String> =
        parseArray(p.getString(K_HIDDEN_SYMS, null)).map { it.uppercase() }.toSet()

    fun hiddenRoutes(p: SharedPreferences): Set<String> =
        parseArray(p.getString(K_HIDDEN_ROUTES, null)).map { it.uppercase() }.toSet()

    fun minProfit(p: SharedPreferences): Int {
        val raw = p.getString(K_MIN_PROFIT, null) ?: return DEFAULT_MIN_PROFIT
        return raw.trim().toIntOrNull()?.coerceAtLeast(1) ?: DEFAULT_MIN_PROFIT
    }

    fun amountKrw(p: SharedPreferences, convRate: Double): Int {
        val unit = (p.getString(K_AMT_UNIT, null) ?: "krw").uppercase()
        if (unit == "USDT") {
            val usdt = (p.getString(K_AMOUNT_USDT, null) ?: "1000").trim().toDoubleOrNull() ?: 1000.0
            return Math.round(usdt * convRate).toInt().coerceAtLeast(10000)
        }
        val krw = (p.getString(K_AMOUNT, null) ?: "5000000").trim().toDoubleOrNull() ?: 5000000.0
        return Math.max(10000, Math.round(krw).toInt())
    }

    fun cooldowns(p: SharedPreferences): MutableMap<String, Long> {
        val m = HashMap<String, Long>()
        try {
            val raw = p.getString(K_COOLDOWNS, null) ?: return m
            val o = JSONObject(raw)
            val it = o.keys()
            while (it.hasNext()) {
                val k = it.next()
                m[k] = o.optLong(k, 0L)
            }
        } catch (e: Exception) {
        }
        return m
    }

    fun saveCooldowns(p: SharedPreferences, m: Map<String, Long>) {
        val o = JSONObject()
        for ((k, v) in m) o.put(k, v)
        p.edit().putString(K_COOLDOWNS, o.toString()).apply()
    }
}
