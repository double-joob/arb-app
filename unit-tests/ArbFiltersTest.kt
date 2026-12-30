import com.doublejoob.arbapp.ArbFilters
import java.io.File

/**
 * ArbFilters 순수 Kotlin 단위 테스트 (Android 없이 JVM에서 실행).
 * 실행: work/arb-app/unit-tests/run.sh [gate_currencies.json]
 */
object ArbFiltersTest {
    private var passed = 0
    private var failed = 0

    private fun check(name: String, cond: Boolean, detail: String = "") {
        if (cond) {
            passed++
            println("  PASS  $name")
        } else {
            failed++
            println("  FAIL  $name  $detail")
        }
    }

    @JvmStatic
    fun main(args: Array<String>) {
        val seed = ArbFilters.STOCK_SEED_SYMS
        println("[1] STOCK_SEED_SYMS (${seed.size} symbols)")
        // 실제 제외 목록 심볼(증권형 토큰)은 시드에 있어야 한다
        for (s in listOf("TSLAX", "NVDAX", "AAPLON", "AAPLX", "TSLAON", "NVDAON", "AAPLB", "MSTRX", "METAON", "SPYON", "RAAPL", "PREOPAI", "COINON", "HOODX", "QQQX")) {
            check("seed contains $s", seed.contains(s))
        }
        // 일반 코인은 시드에 없어야 한다 (오탐 방지)
        for (s in listOf("ONDO", "RIF", "AEON", "TRX", "IMX", "BTC", "ETH", "CTC", "USDT", "USDY", "STPT", "CAT", "MDT", "ANT", "NU", "ACN", "META", "LUNC", "AHT", "QUID", "MASK", "INIT", "PYR")) {
            check("seed excludes normal coin $s", !seed.contains(s))
        }

        println("[2] isStockMeta (이름/태그 판별)")
        val stockNames = listOf(
            "Apple Tokenized bStocks", "Apple (bStocks)", "Apple Tokenized Stock (Ondo)", "Apple Ondo Tokenized",
            "Apple tokenized stock (xStock)", "Apple xStock", "NVIDIA Tokenized Stock (Reality)",
            "OpenAI\nPre-IPO stock (Republic)", "Tesla xStock"
        )
        // 심볼 접미사 추측은 하지 않는다(오탐 방지) — 이름이 TSLAX 뿐이면 걸리지 않는다
        check("bare symbol name TSLAX -> not by name", !ArbFilters.isStockMeta("TSLAX", null))
        for (n in stockNames) check("name '$n' -> stock", ArbFilters.isStockMeta(n, null))
        val normalNames = listOf(
            "Ondo Finance", "Ondo US Dollar Yield", "Rootstock", "StandardTokenizationProtocol", "Tron", "Optimism",
            "Simon's Cat", "Measurable Data Token", "Aragon", "AITECH Cloud Network", "MetaDAO (new)", "Bitcoin", "Ethereum", ""
        )
        for (n in normalNames) check("name '$n' -> normal", !ArbFilters.isStockMeta(n, null))
        check("tag stocks -> stock", ArbFilters.isStockMeta("Accenture PLC", listOf("stocks")))
        check("tag gstocks -> stock", ArbFilters.isStockMeta(null, listOf("GSTOCKS")))
        check("tag xstocks -> stock", ArbFilters.isStockMeta("", listOf("xstocks")))
        check("tag ondo-stocks only -> normal (ONDO)", !ArbFilters.isStockMeta("Ondo", listOf("ondo-stocks")))
        check("tag metaverse -> normal", !ArbFilters.isStockMeta("Meta", listOf("metaverse")))

        println("[3] 숨김 코인/경로 정규화")
        check("normalizeSym trims/uppers", ArbFilters.normalizeSym("  ctc ") == "CTC")
        check("normalizeRoute mixed case", ArbFilters.normalizeRoute(" ctc | UPBIT | Okx ") == "CTC|upbit|okx")
        check("normalizeRoute already normal", ArbFilters.normalizeRoute("CTC|upbit|okx") == "CTC|upbit|okx")
        check("routeKey lower/mixed", ArbFilters.routeKey("ctc", "UPBIT", "OKX") == "CTC|upbit|okx")
        val hiddenSyms = setOf("BTC", "ETH")
        val hiddenRoutes = setOf(ArbFilters.normalizeRoute("CTC|upbit|okx"), ArbFilters.normalizeRoute("lunc|BITHUMB|upbit"))
        check("hidden route CTC|upbit|okx blocked (any case)", ArbFilters.isHiddenRoute("ctc", "Upbit", "oKx", hiddenSyms, hiddenRoutes))
        check("hidden route LUNC|bithumb|upbit blocked", ArbFilters.isHiddenRoute("LUNC", "bithumb", "upbit", hiddenSyms, hiddenRoutes))
        check("reverse route OKX|upbit CTC not hidden", !ArbFilters.isHiddenRoute("CTC", "okx", "upbit", hiddenSyms, hiddenRoutes))
        check("hidden sym BTC blocks any route", ArbFilters.isHiddenRoute("btc", "upbit", "binance", hiddenSyms, hiddenRoutes))
        check("normal coin/route passes", !ArbFilters.isHiddenRoute("SOL", "upbit", "binance", hiddenSyms, hiddenRoutes))

        println("[4] 증권형 토큰 경로 차단 (시드 + Gate 태그)")
        val gateStock = setOf("CAT", "MDT", "NVDA", "TSLAX")
        for (ex in listOf("upbit", "binance", "bitget", "gateio", "lbank", "okx")) {
            check("TSLAX blocked via $ex", ArbFilters.isStockBlockedRoute("tslax", "upbit", ex, seed, gateStock))
            check("NVDAX blocked via $ex", ArbFilters.isStockBlockedRoute("NVDAX", ex, "upbit", seed, gateStock))
        }
        check("Gate-tagged CAT blocked when gate leg", ArbFilters.isStockBlockedRoute("CAT", "okx", "gateio", seed, gateStock))
        check("Gate-tagged CAT blocked when gate buy leg", ArbFilters.isStockBlockedRoute("CAT", "gateio", "upbit", seed, gateStock))
        check("CAT okx<->bitget allowed (real coin, no gate leg)", !ArbFilters.isStockBlockedRoute("CAT", "okx", "bitget", seed, gateStock))
        check("MDT binance<->gateio blocked (gate leg)", ArbFilters.isStockBlockedRoute("MDT", "binance", "gateio", seed, gateStock))
        check("MDT binance<->upbit allowed (real coin)", !ArbFilters.isStockBlockedRoute("MDT", "binance", "upbit", seed, gateStock))
        for (s in listOf("ONDO", "RIF", "AEON", "TRX", "IMX", "BTC", "ETH", "CTC")) {
            check("normal $s never stock-blocked", !ArbFilters.isStockBlockedRoute(s, "upbit", "binance", seed, gateStock))
        }

        println("[5] 알림 최소 수익 파싱")
        check("50000 -> 50000", ArbFilters.parseMinProfit("50000") == 50000)
        check("30000 -> 30000", ArbFilters.parseMinProfit("30000") == 30000)
        check("1000 -> 1000", ArbFilters.parseMinProfit("1000") == 1000)
        check("999 -> default 30000", ArbFilters.parseMinProfit("999") == 30000)
        check("empty -> default", ArbFilters.parseMinProfit("") == 30000)
        check("null -> default", ArbFilters.parseMinProfit(null) == 30000)
        check("garbage -> default", ArbFilters.parseMinProfit("abc") == 30000)
        check("negative -> default", ArbFilters.parseMinProfit("-5000") == 30000)

        println("[6] Gate currencies JSON 파서")
        val mini = """[{"currency":"TSLAX","name":"Tesla xStock","category":["stocks","xstocks"]},{"currency":"ONDO","name":"Ondo","category":["ondo-stocks"]},{"currency":"BEG","name":"Bloom Energy","category":["gstocks","stocks"]},{"currency":"AAPLON","name":"Apple \"Ondo\" Tokenized","category":[]},{"currency":"STPT","name":"StandardTokenizationProtocol","category":[]}]"""
        val parsed = ArbFilters.parseGateStockSyms(mini)
        check("mini JSON: TSLAX, BEG, AAPLON detected", parsed.containsAll(listOf("TSLAX", "BEG", "AAPLON")) && parsed.size == 3, parsed.toString())
        check("mini JSON: ONDO/STPT not detected", !parsed.contains("ONDO") && !parsed.contains("STPT"))

        if (args.isNotEmpty()) {
            val live = File(args[0]).readText()
            val t0 = System.currentTimeMillis()
            val liveSet = ArbFilters.parseGateStockSyms(live)
            val ms = System.currentTimeMillis() - t0
            println("  live Gate JSON (${live.length} chars) parsed in ${ms}ms -> ${liveSet.size} stock syms")
            check("live: TSLAX detected", liveSet.contains("TSLAX"))
            check("live: AAPLON detected", liveSet.contains("AAPLON"))
            check("live: NVDAX detected", liveSet.contains("NVDAX"))
            check("live: NVDA detected (Gate stocks)", liveSet.contains("NVDA"))
            check("live: ONDO NOT detected (오탐 방지)", !liveSet.contains("ONDO"))
            check("live: RIF/AEON/TRX/IMX NOT detected", !liveSet.contains("RIF") && !liveSet.contains("AEON") && !liveSet.contains("TRX") && !liveSet.contains("IMX"))
            check("live: BTC/ETH NOT detected", !liveSet.contains("BTC") && !liveSet.contains("ETH"))
        } else {
            println("  (live Gate JSON arg not provided — skipped)")
        }

        println("\n=== RESULT: passed=$passed failed=$failed ===")
        if (failed > 0) System.exit(1)
    }
}
