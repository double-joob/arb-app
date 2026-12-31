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

        println("[7] v1.3 체인 정규화·컨트랙트·엘뱅크 assetConfigs")
        check("normChain erc20 -> ETH", ArbFilters.normChain("erc20") == "ETH")
        check("normChain BASEEVM -> BASE", ArbFilters.normChain("BASEEVM") == "BASE")
        check("normChain Ethereum -> ETH", ArbFilters.normChain("Ethereum") == "ETH")
        check("lbankNormChain bep20(bsc) -> BSC", ArbFilters.lbankNormChain("bep20(bsc)") == "BSC")
        check("lbankNormChain solana -> SOL", ArbFilters.lbankNormChain("solana") == "SOL")
        check("lbankNormChain KATAN alias -> KAT", ArbFilters.lbankNormChain("KATAN") == "KAT")
        check("cleanContract evm lowercase", ArbFilters.cleanContract("0x9D38F670D15C14716BE1F109A4F453E966A2B6D4") == "0x9d38f670d15c14716be1f109a4f453e966a2b6d4")
        check("cleanContract zero -> null", ArbFilters.cleanContract("0x0000000000000000000000000000000000000000") == null)
        check("cleanContract solana base58", ArbFilters.cleanContract("HuAXPyDWDaMYFKuwQHpqL1oPnj93zdzWmtvFGzCeCUa7") == "HuAXPyDWDaMYFKuwQHpqL1oPnj93zdzWmtvFGzCeCUa7")
        val quidJson = """{"result":"true","data":[{"assetCode":"quid","chainName":"erc20","canDraw":true,"canDeposit":true,"contractInfo":"0x9d38f670d15c14716be1f109a4f453e966a2b6d4"}]}"""
        val maskJson = """{"result":"true","data":[{"assetCode":"mask","chainName":"solana","canDraw":true,"canDeposit":true,"contractInfo":"HuAXPyDWDaMYFKuwQHpqL1oPnj93zdzWmtvFGzCeCUa7"}]}"""
        val offJson = """{"result":"true","data":[{"assetCode":"x","chainName":"erc20","canDraw":false,"canDeposit":false,"contractInfo":""}]}"""
        val cq = ArbFilters.parseLbankAssetChains(quidJson)
        val cm = ArbFilters.parseLbankAssetChains(maskJson)
        val coff = ArbFilters.parseLbankAssetChains(offJson)
        check("QUID -> ETH with contract", cq["ETH"]?.dep == true && cq["ETH"]?.wd == true && cq["ETH"]?.ct == "0x9d38f670d15c14716be1f109a4f453e966a2b6d4", cq.toString())
        check("MASK -> SOL with contract", cm["SOL"]?.dep == true && cm["SOL"]?.ct?.startsWith("HuAX") == true, cm.toString())
        check("canDeposit/canDraw false -> dep/wd false", coff["ETH"]?.dep == false && coff["ETH"]?.wd == false, coff.toString())

        println("[8] v1.3 고팍스 공지 파싱(정적 2649·마이그레이션)")
        val gpPage = """[
          {"id":2600,"title":"[공지] 가상자산 전체 입출금 일시 중단 안내","createdAt":"2026-12-01T00:00:00.000Z","content":"<p>이용자 자산 보호를 위해 전체 입출금을 중단합니다.</p>"},
          {"id":2649,"title":"[공지] 일부 가상자산 입출금 서비스 재개 안내","createdAt":"2026-12-28T01:21:26.000Z","content":"<p>일부 가상자산의 입출금 서비스를 재개합니다.</p>"},
          {"id":2652,"title":"[공지] 크레딧코인(CTC) 리브랜딩 및 토큰 스왑으로 인한 입출금 일시 중단 안내","createdAt":"2026-12-28T08:46:44.000Z","content":"<p>입출금 중단 대상: 크레딧코인(CTC)</p>"},
          {"id":2650,"title":"[입출금] 테스트코인(TST) 입출금 중단 안내","createdAt":"2026-12-29T00:00:00.000Z","content":"<p>입출금 중단 대상: 테스트코인(TST)</p>"},
          {"id":2651,"title":"[입출금] 에스티오체인(STOC) 입출금 중단 안내 (완료)","createdAt":"2026-12-29T05:00:00.000Z","content":""},
          {"id":2654,"title":"[입출금] 테스트완료코인(ZZZ) 입출금 중단 안내 (완료)","createdAt":"2026-12-29T06:00:00.000Z","content":"<p>중단합니다</p>"}
        ]"""
        val gp = ArbFilters.parseGopaxNoticesDw(listOf(gpPage))
        check("gopax base [0,0] after global halt", gp.base[0] == 0 && gp.base[1] == 0, gp.base.toList().toString())
        check("gopax 2649 ETH [1,1]", gp.states["ETH"]?.toList() == listOf(1, 1), gp.states["ETH"]?.toList().toString())
        check("gopax 2649 CVC [0,1]", gp.states["CVC"]?.toList() == listOf(0, 1), gp.states["CVC"]?.toList().toString())
        check("gopax 2649 BCH [1,0]", gp.states["BCH"]?.toList() == listOf(1, 0), gp.states["BCH"]?.toList().toString())
        check("gopax 2649 ADD [0,0]", gp.states["ADD"]?.toList() == listOf(0, 0), gp.states["ADD"]?.toList().toString())
        check("gopax 2649 BTC [1,1]", gp.states["BTC"]?.toList() == listOf(1, 1), gp.states["BTC"]?.toList().toString())
        check("gopax CTC halted [0,0] by swap notice", gp.states["CTC"]?.toList() == listOf(0, 0), gp.states["CTC"]?.toList().toString())
        check("gopax TST [0,0]", gp.states["TST"]?.toList() == listOf(0, 0), gp.states["TST"]?.toList().toString())
        check("gopax (완료) ZZZ ignored (no state)", gp.states["ZZZ"] == null, gp.states["ZZZ"]?.toList().toString())
        check("gopax (완료) STOC not changed (stays 2649 dep-only [1,0])", gp.states["STOC"]?.toList() == listOf(1, 0), gp.states["STOC"]?.toList().toString())
        check("gopax migration syms contains CTC", gp.migrationSyms.contains("CTC"), gp.migrationSyms.toString())
        check("gopax migration syms excludes ETH/TST", !gp.migrationSyms.contains("ETH") && !gp.migrationSyms.contains("TST"), gp.migrationSyms.toString())

        println("[9] v1.3 OKX 마이그레이션 공지")
        val nowSec = 1798760000L
        fun okxPage(title: String, ageDays: Long): String {
            val ms = (nowSec - ageDays * 86400L) * 1000L
            return """{"code":"0","data":[{"details":[{"title":"$title","pTime":"$ms"}]}]}"""
        }
        check("okx active ZIL migration detected", ArbFilters.parseOkxMigrationSyms(listOf(okxPage("OKX to support ZIL crypto migration", 2)), nowSec).contains("ZIL"))
        check("okx completed migration not blocked", ArbFilters.parseOkxMigrationSyms(listOf(okxPage("OKX to support ZIL crypto migration", 2), okxPage("OKX has completed ZIL crypto migration", 1)), nowSec).isEmpty())
        check("okx migration older than 21d ignored", ArbFilters.parseOkxMigrationSyms(listOf(okxPage("OKX to support VELODROME crypto migration", 30)), nowSec).isEmpty())
        check("okx delist announcement ignored", ArbFilters.parseOkxMigrationSyms(listOf(okxPage("OKX to delist SOPH and LRC spot trading pairs", 1)), nowSec).isEmpty())

        println("[10] v1.3 바이낸스 CMS 157 점검 공지")
        val bnList = """{"code":"000000","data":{"catalogs":[{"articles":[
          {"id":11,"title":"Wallet Maintenance for Bitcoin (BTC) Network - 2026-12-31","code":"c11","releaseDate":1},
          {"id":12,"title":"Binance Completes Integration of USDC (USDC) and Tether (USDT) on Monad (MON) Network - 2026-12-31","code":"c12","releaseDate":1},
          {"id":13,"title":"Wallet Maintenance for Bitcoin (BTC) Network - 2026-12-20","code":"c13","releaseDate":1}
        ]}]}}"""
        val bnNow = 1798709400L // 2026-12-31 09:30:00 UTC
        val cands = ArbFilters.binanceMaintenanceCandidates(bnList, bnNow)
        check("binance candidate: today BTC maintenance only", cands.size == 1 && cands[0].code == "c11" && cands[0].kind == "maintenance", cands.toString())
        val bnDetail = """{"code":"000000","data":{"body":{"node":"element","tag":"div","child":[{"node":"text","text":"Deposits and withdrawals of BTC will be suspended at 2026-12-31 09:00 (UTC) for about one hour."}]}}}"""
        check("binance detail active inside window", ArbFilters.binanceDetailActive(cands[0].title, bnDetail, bnNow))
        check("binance detail inactive after window", !ArbFilters.binanceDetailActive(cands[0].title, bnDetail, 1798714801L))

        println("[11] v1.3 3배 괴리·신원 확인·체인 갈림")
        val med = ArbFilters.median(listOf(100.0, 105.0, 310.0, 102.0))
        check("median of 4 = 103.5", Math.abs(med - 103.5) < 1e-9, med.toString())
        check("priceDiverged 100 vs 310 (3.1x) true", ArbFilters.priceDiverged(100.0, 310.0, med))
        check("priceDiverged 100 vs 105 false", !ArbFilters.priceDiverged(100.0, 105.0, med))
        check("priceDiverged median-off (30 vs 31, med 100) true", ArbFilters.priceDiverged(30.0, 31.0, 100.0))
        val ca = setOf("0xaaa")
        val cb = setOf("0xbbb")
        check("same contract -> confirmed", ArbFilters.isIdentityConfirmedSame(ca, ca, emptySet(), emptySet()))
        check("different contracts -> not confirmed", !ArbFilters.isIdentityConfirmedSame(ca, cb, setOf("ETH"), setOf("ETH")))
        check("one side contract only -> not confirmed", !ArbFilters.isIdentityConfirmedSame(ca, emptySet(), setOf("ETH"), setOf("ETH")))
        check("no contracts, chain overlap -> confirmed", ArbFilters.isIdentityConfirmedSame(emptySet(), emptySet(), setOf("ETH"), setOf("ETH", "SOL")))
        check("no contracts, chains disjoint -> not confirmed", !ArbFilters.isIdentityConfirmedSame(emptySet(), emptySet(), setOf("ETH"), setOf("SOL")))
        check("chainSplit CTC vs ETH true", ArbFilters.isChainSplit(listOf(setOf("CTC"), setOf("ETH"), emptySet())))
        check("chainSplit ETH & ETH false", !ArbFilters.isChainSplit(listOf(setOf("ETH"), setOf("ETH"), emptySet())))
        val prio = ArbFilters.lbankProbePriority(mapOf("QUID" to 100.0, "AAA" to 100.0, "BBB" to 200.0), mapOf("upbit" to mapOf("QUID" to 1000.0, "AAA" to 110.0, "BBB" to 100.0)))
        check("lbankProbePriority QUID first (10x), then BBB (2x), AAA", prio.first() == "QUID" && prio[1] == "BBB", prio.toString())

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
