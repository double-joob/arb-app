package com.doublejoob.arbapp

/**
 * 알림(텔레그램 check.sh · APK 백그라운드 JobService) 공용 필터 로직.
 * Android 의존성이 없는 순수 Kotlin이라 JVM 단위 테스트로 그대로 검증한다.
 *
 *  - 증권형(주식·ETF·토큰화 주식) 토큰 차단
 *      이름 정규식: tokeni[sz]ed | bstocks | xstock | (reality) | pre-?ipo
 *      Gate 공식 카테고리 태그: stocks / gstocks / xstocks
 *      (ONDO·RIF·AEON·TRX·IMX·USDY·STPT 같은 일반 코인은 절대 걸리지 않는다)
 *  - 숨김 코인/경로 정규화: 심볼은 대문자, 거래소 키는 소문자 → "SYM|buy|sell"
 */
object ArbFilters {

    const val DEFAULT_MIN_PROFIT = 30000
    const val MIN_PROFIT_FLOOR = 1000

    /** 알림 최소 수익(원): 양의 정수(>= 1,000)면 그 값, 없거나 잘못됐으면 30,000원. */
    fun parseMinProfit(raw: String?): Int {
        val t = (raw ?: "").trim()
        val n = t.toLongOrNull() ?: return DEFAULT_MIN_PROFIT
        if (n < MIN_PROFIT_FLOOR) return DEFAULT_MIN_PROFIT
        return n.coerceAtMost(Int.MAX_VALUE.toLong()).toInt()
    }

    /** 증권형·주식·ETF 토큰 판별용 심볼 시드(거래소 메타로 확인된 최신 목록, 2026-12-31 기준). */
    val STOCK_SEED_SYMS: Set<String> = (
                "AAL AAOI AAOIB AAPL AAPLB AAPLG AAPLON AAPLX AAPU ABBV ABBVG ABBVX ABNB ABTON ABTX ACCELINK ACNON ACNX ADBE " +
        "ADBEB ADBEON ADSK AGG AGGON AGPU AGPUB AKAM AKESO ALAB ALABB ALB AMAT AMATB AMATG AMATON AMCB AMD AMDB AMDG " +
        "AMDON AMEC AMGN AMKR AMZN AMZNB AMZNG AMZNON AMZNX AMZU ANDURIL ANET ANETON ANTA ANTB ANTG ANTHROPIC ANTON " +
        "ANTX ANUU APD APH APLD APP APPB ARM ARMB ARMG ARMON ARTY ARTYB ASML ASMLB ASMLON ASTS ASTSB ASX AVGO AVGOB " +
        "AVGOG AVGOON AVGOX AXP AXTI AXTIB AXTIG AZNX BA BABA BABAB BABAON BAC BACG BAON BBB BE BEB BEG BEIGENE BHP " +
        "BIDU BIDUON BIIB BITO BIWIN BKNG BLKDIGON BLKGRWON BLKHION BLSH BLUEFOCUS BMNR BMNRB BMNRON BNCB BOE BOT " +
        "BOTB BOTZ BRAINON BRKB BRKBB BRKBG BSP BSPB BSX BTGO BTGOON BUD BWET BWXT BX BYD BYDB CAMBRICON CARR CATG " +
        "CATL CBRS CBRSB CBRSG CCJ CCL CCTC CEG CGNX CIEN CIFR CIG CITIC CJS CLS CLSK CMCSA CMCSAX CMI CMOC COF COHR " +
        "COHRB COHRON COIN COINB COING COINON COINX CONL COPON COPXON CORZ COST COSTB COSTG CPNG CRCL CRCLB CRCLG " +
        "CRCLON CRCLX CRDO CRDOB CRM CRMB CRML CRMON CRWD CRWDB CRWDX CRWV CRWVB CRWVG CRWVON CSCO CSCOG CSCOON CSCOX " +
        "CSOPSAMSUNG2L CSOPSKHYNIX2L CSX CVNA CVS CVXG CVXON CXMT CYPH CYPHB DAMD DANGOTE DDOG DEEPSEEK DEEPTECH DELL " +
        "DELLB DELLG DEMINGLI DFDVX DHR DHRX DIS DJT DJTB DKNG DRAM DRAMB DRAMG DSBJ DUOL EBAY EEM EIDO EOPTOLINK EQT " +
        "ETN EWJ EWJB EWT EWTB EWY EWYB EWYG EWZ EWZB EWZS EWZSB FASTRETAILING FCX FENGHUA FII FISV FIX FLEX FLNC " +
        "FLNCB FLNCG FN FOXA FRHC FRHCB FSLR FTNT FUTUON FWDIB GD GDX GE GEELY GEG GEV GEVB GFS GGLL GIGADEV GIGADEVB " +
        "GILD GLD GLDON GLDX GLW GLWB GLWG GMEB GMEON GNRC GOOGL GOOGLB GOOGLG GOOGLON GOOGLX GPRO GPROB GRAL GS GSB " +
        "GSG GTLB HANMI HD HDG HDX HENGRUI HHGRACE HIMS HIMSB HIMSON HLT HON HONX HOOD HOODB HOODG HOODON HOODX HPE " +
        "HPEB HPSP HSBC HSBCG HTGD HUAGONGTECH HUT HYGON HYUNDAI IAU IAUON IBB IBIT IBITB IBKR IBM IBMB IBMG IBMON " +
        "IEFA IEFAON IEIT IGVB INFQ INTC INTCB INTCG INTCON INTU INTW INTWB INTWG IONQ IREN IRENB IRENON ISRG ITUB " +
        "IVV IVVG IWM IWMB JCI JD JEPQ JMKE JNJ JNJG JPM JPMB JPMG JPMON JUNZHENG JUSUNG KALSHI KBHLD KBLAM KIMI " +
        "KIOXIA KLAC KMB KO KODEX200 KOG KOON KORU KORUB KORUG KOX KSTR KSTRB KUAISHOU KUAISHOUB KWEB LAOPU LEN " +
        "LENOVO LETTALL LGELECTRONICS LIN LITE LITEB LITEG LLY LLYB LLYG LLYON LLYX LMT LMTON LNG LONGSYS LQD LRCX " +
        "LRCXG LRCXON LULU LUNR LUXSHARE MAG7XON MAON MAR MARA MARAON MAX MCD MCDON MCDX MCHP MDB MDBB MEITUAN " +
        "MEITUANB MELI MELIB METAB METAG METAON METAX METU MIDEA MINIMAX MINIMAXB MINIMAXG MINIMAXHKD MO MONTAGE " +
        "MOONSHOT MOUTAI MP MPON MPWR MRK MRNA MRNAB MRVL MRVLB MRVLG MRVLON MS MSCI MSFT MSFTB MSFTG MSFTON MSFU " +
        "MSTR MSTRB MSTRG MSTRON MSTRX MSTU MU MUB MUFG MUG MUON MUU MUUB MUUG MVLL MVLLB MVLLG MXL NANYA NAURA NAVER " +
        "NBIS NBISB NBISG NBISON NEE NET NEURALINK NFLX NFLXB NFLXG NFLXON NFLXX NKE NOC NOK NOKB NOW NUB NVDA NVDAB " +
        "NVDAG NVDAON NVDAX NVDL NVDLB NVO NVOON NXT OKLO OKLOON OKTA ONDS ONDSON OPENAI ORCL ORCLB ORCLG ORCLON OURA " +
        "OUST OXY PANW PATH PAYP PBR PBRON PDD PDDB PDDON PENG PENGB PEP PEPON PEPX PERIC PFE PFEX PG PGG PGON PGX " +
        "PLTR PLTRB PLTRG PLTRON PLTRX PMX POLYMARKET POPMART POPMARTB PREOPAI PURR PUYA PYPL PYPLB QBTSON QCOM QCOMB " +
        "QCOMG QCOMON QLD QNTB QNTG QNTX QQQ QQQB QQQG QQQON QQQX RAAOI RAAPL RAMAT RAMD RAMZN RANET RARM RASML RASTS " +
        "RAVGO RAXTI RBABA RBE RCBRS RCIEN RCLW RCOHR RCOIN RCRCL RCRDO RCRWV RCSCO RDDT RDDTB RDELL RDRAM RDW REGN " +
        "REWY RFUTU RGOOGL RHOOD RIBM RINTC RIO RIONQ RIREN RIVN RIVNON RJOBY RKLB RKLBB RLITE RLLY RLRCX RMETA RMP " +
        "RMRVL RMSFT RMSTR RMU RNBIS RNOK RNOW RNVDA ROK ROKLO ROKU RONDS RORCL RPLTR RQBTS RQCOM RQQQ RRDW RRGTI " +
        "RRKLB RSIMO RSMCI RSNDK RSOFI RSOXL RSOXS RSPCX RSPY RSQQQ RSTX RTQQQ RTSLA RTSM RTX RUM RUSAR RWDC SAMSUNG " +
        "SAMSUNGEM SAMSUNGG SBETON SBP SBUX SBUXON SCHW SDGR SECZ SECZB SHAZ SHAZB SHEIN SHENHUA SHLD SHOP SHOPON " +
        "SHTECH SINOCERA SKDD SKDDB SKHY SKHY2X SKHYB SKHYG SKHYNIX SKHYNIXG SKHYON SKSQUARE SKUU SKUUB SLV SLVON " +
        "SMCI SMCIB SMCION SMH SMHB SMHG SMIC SMR SNDK SNDKB SNDKG SNDKON SNOW SNOWON SNPS SNXX SNXXB SNXXG SO SOFI " +
        "SOFTBANK SONY SOXL SOXLB SOXLG SOXS SOXSB SOXSG SOXX SOXXB SPACEX SPCH SPCX SPCXB SPCXG SPCXON SPCXX SPOT " +
        "SPY SPYB SPYG SPYM SPYON SPYX SQQQ SQQQB SSPC STM STRC STRCX STXB SUNAC SUNGROW SYK SYTECH TAIJI TAIYOYUDEN " +
        "TBT TEAM TEM TENCENT TENCENTB TENCENTG TENCENTHKD TER TFC TFME TJX TLT TLTON TM TMF TMFB TMO TMUS TONGGUAN " +
        "TQQQB TQQQG TQQQON TQQQX TRAHK TSEM TSLA TSLAB TSLAG TSLAON TSLAX TSLL TSM TSMB TSMON TTMI TTWO TTWOB " +
        "TUNGSTEN TWASX TWDELTA TWLO TWST TWUMC TXN TZA UBER UBERON UMC UNGON UNH UNHG UNHON UNHX UNIS UNITREE URNM " +
        "USAR USARB USDEB USDEX USOON UVXY UVXYB V VALE VCX VG VICR VIST VKTX VLO VOLX VOO VOOG VRT VRTON VRTX VST " +
        "VSTB VTIX VZ WANGSU WBD WDC WDCB WDCG WEN WENB WFC WINBOND WMT WMTG WMTON WUXIAPPTEC WUXIBIO XAAPL XABBV " +
        "XACN XADBE XADI XAMAT XAMD XAMGN XAMZN XANT XASML XASTS XAVGO XBAC XBI XBIDU XBILI XBMNR XBRKB XBX XCEG " +
        "XCOIN XCRCL XCRML XCRWD XCSCO XCVNA XDELL XDIS XDJT XEWJ XEWT XEWY XEWZ XFLEX XGE XGEV XGILD XGLW XGME " +
        "XGOOGL XHIMS XHOOD XIAOMI XIAOMIB XIAOMIHKD XIBKR XIBM XIECHUANG XILMN XINTC XIREN XISRG XIWM XJNJ XKLAC XKO " +
        "XKUAISHOU XLE XLF XLITE XLK XLLY XLU XLUNR XLV XLYTE XMEITUAN XMELI XMETA XMINIMAX XMP XMPWR XMRVL XMSFT " +
        "XMSTR XMSTU XMU XNFLX XNVDA XNVDL XNVO XOKTA XOM XOMG XOMON XONDS XORCL XOSCR XOXY XPANW XPDD XPENG XPEP " +
        "XPFE XPLTR XPURR XQCOM XQQQ XRAM XRDW XRIVN XROK XSECZ XSHLD XSHOP XSIMO XSKDD XSKHY XSKUU XSNDK XSONY XSOXL " +
        "XSPCH XSPCX XSPY XSQQQ XSTRC XTENCENT XTER XTLT XTMF XTSEM XTSLA XTSLL XTSM XTTMI XTTWO XUNCE XUNH XVRT XWDC " +
        "XXLE XZHONGJI XZM YAGEO YANGTZE YJTECH YLD5ON YLD8ON YOFC YONGDING YPF ZCSH ZHIPU ZHIPUB ZHIPUG ZHIPUHKD " +
        "ZHONGJI ZHONGJIB ZIJINMINING ZM ZMB ZS ZTT"
    ).split(" ").map { it.trim().uppercase() }.filter { it.isNotEmpty() }.toSet()

    /** Gate currencies API 의 공식 증권 카테고리 태그. */
    val GATE_STOCK_TAGS: Set<String> = setOf("stocks", "gstocks", "xstocks")

    private val STOCK_NAME_RE = Regex("tokeni[sz]ed|bstocks|xstock|\\(reality\\)|pre-?ipo", RegexOption.IGNORE_CASE)

    /** 이름/태그만으로 증권형 토큰인지 판별한다(심볼 접미사 추측 금지 — ONDO/RIF/AEON/TRX/IMX 오탐 방지). */
    fun isStockMeta(name: String?, tags: Collection<String>?): Boolean {
        if (tags != null) {
            for (t in tags) if (t.trim().lowercase() in GATE_STOCK_TAGS) return true
        }
        if (!name.isNullOrBlank() && STOCK_NAME_RE.containsMatchIn(name)) return true
        return false
    }

    /** 대소문자·공백을 정리한 심볼 키. */
    fun normalizeSym(sym: String?): String = (sym ?: "").trim().uppercase()

    /** 숨김 경로 키 정규화: "ctc | UPBIT | OKX" → "CTC|upbit|okx". 형식이 어긋나면 공백만 제거해 대문자로. */
    fun normalizeRoute(raw: String?): String {
        val parts = (raw ?: "").split("|")
        if (parts.size != 3) return (raw ?: "").trim().uppercase()
        return normalizeSym(parts[0]) + "|" + parts[1].trim().lowercase() + "|" + parts[2].trim().lowercase()
    }

    /** 경로 키 생성: 심볼 대문자, 거래소 소문자. */
    fun routeKey(sym: String?, buyEx: String?, sellEx: String?): String =
        normalizeSym(sym) + "|" + (buyEx ?: "").trim().lowercase() + "|" + (sellEx ?: "").trim().lowercase()

    /** 숨김 코인(globally) 또는 숨김 경로면 true. */
    fun isHiddenRoute(sym: String?, buyEx: String?, sellEx: String?, hiddenSyms: Set<String>, hiddenRoutes: Set<String>): Boolean {
        val s = normalizeSym(sym)
        if (hiddenSyms.contains(s)) return true
        return hiddenRoutes.contains(routeKey(s, buyEx, sellEx))
    }

    /**
     * 증권형 토큰 경로 차단 판정.
     *  - sym 이 시드(또는 추가 차단 목록)에 있으면 거래소와 무관하게 차단
     *  - Gate 가 증권 카테고리로 태깅한 심볼은 Gate(게이트) 레그가 낀 경로를 차단
     *    (CAT/MDT/ANT/NU/ACN/META 처럼 다른 거래소에서 같은 티커가 일반 코인인 경우 오탐 방지)
     */
    fun isStockBlockedRoute(sym: String?, buyEx: String?, sellEx: String?, seedSyms: Set<String>, gateStockSyms: Set<String>): Boolean {
        val s = normalizeSym(sym)
        if (seedSyms.contains(s)) return true
        if (gateStockSyms.contains(s)) {
            val b = (buyEx ?: "").trim().lowercase()
            val se = (sellEx ?: "").trim().lowercase()
            if (b == "gateio" || se == "gateio") return true
        }
        return false
    }

    /** Gate `/spot/currencies` 응답에서 증권형 토큰 심볼 집합을 뽑는다(최소 JSON 파서 내장). */
    fun parseGateStockSyms(json: String?): Set<String> {
        val out = LinkedHashSet<String>()
        if (json.isNullOrBlank()) return out
        val root = try { MiniJson.parse(json) } catch (e: Exception) { null } ?: return out
        val arr = root as? List<*> ?: return out
        for (item in arr) {
            val obj = item as? Map<*, *> ?: continue
            val sym = normalizeSym(obj["currency"] as? String)
            if (sym.isEmpty()) continue
            val name = obj["name"] as? String
            val tags = ArrayList<String>()
            val cats = obj["category"] as? List<*>
            if (cats != null) for (c in cats) if (c is String) tags.add(c)
            if (isStockMeta(name, tags)) out.add(sym)
        }
        return out
    }

    // ===================== v1.3: 체인·컨트랙트·공지·가격 괴리 필터 (backend.js / app.py 이식) =====================

    private val NORM_CHAIN_MAP: Map<String, String> = mapOf(
        "ETH" to "ETH",
        "ERC20" to "ETH",
        "ETHEREUM" to "ETH",
        "ETHEREUMMAINNET" to "ETH",
        "BSC" to "BSC",
        "BEP20" to "BSC",
        "BNB" to "BSC",
        "BNBSMARTCHAIN" to "BSC",
        "BSCMAINNET" to "BSC",
        "BNBSMARTCHAINBEP20" to "BSC",
        "BINANCECOIN" to "BSC",
        "TRX" to "TRX",
        "TRC20" to "TRX",
        "TRON" to "TRX",
        "ARB" to "ARB",
        "ARBITRUM" to "ARB",
        "ARBITRUMONE" to "ARB",
        "ARBONE" to "ARB",
        "ARBETH" to "ARB",
        "ARBEVM" to "ARB",
        "OP" to "OP",
        "OPTIMISM" to "OP",
        "OPETH" to "OP",
        "OPMAINNET" to "OP",
        "BASE" to "BASE",
        "BASEETH" to "BASE",
        "BASEMAINNET" to "BASE",
        "BASEEVM" to "BASE",
        "POL" to "POL",
        "MATIC" to "POL",
        "POLYGON" to "POL",
        "POLYGONPOS" to "POL",
        "MATICMAINNET" to "POL",
        "SOL" to "SOL",
        "SOLANA" to "SOL",
        "SPL" to "SOL",
        "AVAX" to "AVAX",
        "AVAXC" to "AVAX",
        "AVAXCCHAIN" to "AVAX",
        "AVAXXCHAIN" to "AVAX",
        "AVALANCHE" to "AVAX",
        "AVALANCHEC" to "AVAX",
        "AVALANCHECCHAIN" to "AVAX",
        "CCHAIN" to "AVAX",
        "SUI" to "SUI",
        "SUIMAINNET" to "SUI",
        "APT" to "APT",
        "APTOS" to "APT",
        "TON" to "TON",
        "THEOPENNETWORK" to "TON",
        "THEOPENNETWORKTON" to "TON",
        "KAIA" to "KAIA",
        "KLAY" to "KAIA",
        "KLAYTN" to "KAIA",
        "NEAR" to "NEAR",
        "NEARPROTOCOL" to "NEAR",
        "ATOM" to "ATOM",
        "COSMOS" to "ATOM",
        "COSMOSHUB" to "ATOM",
        "XRP" to "XRP",
        "XRPL" to "XRP",
        "RIPPLE" to "XRP",
        "XRPLEDGER" to "XRP",
        "XLM" to "XLM",
        "STELLAR" to "XLM",
        "STELLARLUMEN" to "XLM",
        "STELLARLUMENS" to "XLM",
        "STELLARNETWO" to "XLM",
        "STELLARNETWORK" to "XLM",
        "BTC" to "BTC",
        "BITCOIN" to "BTC",
        "BTCSEGWIT" to "BTC",
        "LIGHTNINGNET" to "BTC",
        "LTC" to "LTC",
        "LITECOIN" to "LTC",
        "DOGE" to "DOGE",
        "DOGECOIN" to "DOGE",
        "BCH" to "BCH",
        "BITCOINCASH" to "BCH",
        "BCHN" to "BCH",
        "BSV" to "BSV",
        "BCHSV" to "BSV",
        "BITCOINSV" to "BSV",
        "ADA" to "ADA",
        "CARDANO" to "ADA",
        "DOT" to "DOT",
        "POLKADOT" to "DOT",
        "POLKADOTASSE" to "DOT",
        "DOTASSETHUBP" to "DOT",
        "ASSETHUBPOLK" to "DOT",
        "STARKNET" to "STRK",
        "STRK" to "STRK",
        "STRKETH" to "STRK",
        "ZK" to "ZK",
        "ZKETH" to "ZK",
        "ZKSYNC" to "ZK",
        "ZKSYNCERA" to "ZK",
        "ZKSERA" to "ZK",
        "ZKS20" to "ZK",
        "ERA" to "ZK",
        "LINEA" to "LINEA",
        "LINEAETH" to "LINEA",
        "SCROLL" to "SCROLL",
        "SCROLLETH" to "SCROLL",
        "SCR" to "SCROLL",
        "TAIKO" to "TAIKO",
        "TAIKOETH" to "TAIKO",
        "MANTLE" to "MANTLE",
        "MNT" to "MANTLE",
        "SONIC" to "SONIC",
        "S" to "SONIC",
        "BERA" to "BERA",
        "BERACHAIN" to "BERA",
        "HYPEREVM" to "HYPE",
        "HYPE" to "HYPE",
        "HYPEEVM" to "HYPE",
        "INJ" to "INJ",
        "INJECTIVE" to "INJ",
        "TIA" to "TIA",
        "CELESTIA" to "TIA",
        "POLYX" to "POLYX",
        "POLYMESH" to "POLYX",
        "SOMI" to "SOMI",
        "SOMNIA" to "SOMI",
        "KAT" to "KAT",
        "KATANA" to "KAT",
        "ALLO" to "ALLO",
        "ALLORA" to "ALLO",
        "TAO" to "TAO",
        "BITTENSOR" to "TAO",
        "VET" to "VET",
        "VECHAIN" to "VET",
        "XTZ" to "XTZ",
        "TEZOS" to "XTZ",
        "CSPR" to "CSPR",
        "CASPER" to "CSPR",
        "FIL" to "FIL",
        "FILECOIN" to "FIL",
        "THETA" to "THETA",
        "THETATOKEN" to "THETA",
        "EGLD" to "EGLD",
        "ELRONDEGOLD" to "EGLD",
        "ETC" to "ETC",
        "ETHEREUMCLAS" to "ETC",
        "ALGO" to "ALGO",
        "ALGORAND" to "ALGO",
        "AKT" to "AKT",
        "AKASH" to "AKT",
        "ICP" to "ICP",
        "INTERNETCOMP" to "ICP",
        "NEO" to "NEO",
        "NEO3" to "NEO",
        "NEON3" to "NEO",
        "ONT" to "ONT",
        "ONTOLOGY" to "ONT",
        "BOB" to "BOB",
        "GOBOB" to "BOB",
        "POKT" to "POKT",
        "POKTSHANNON" to "POKT",
        "PROS" to "PROS",
        "PHAROS" to "PROS",
        "PHAROSMAINNE" to "PROS",
        "STRAX" to "STRAX",
        "STRATISEVM" to "STRAX",
        "STX" to "STX",
        "STACKS" to "STX",
        "PEAQ" to "PEAQ",
        "PEAQEVM" to "PEAQ",
        "MERL" to "MERL",
        "MERLBTC" to "MERL",
        "MERLIN" to "MERL",
        "MTL" to "MTL",
        "MTLETH" to "MTL",
        "METALL2" to "MTL",
        "STABLE" to "STABLE",
        "STABLEUSDT" to "STABLE",
        "MEGA" to "MEGA",
        "MEGAETH" to "MEGA",
        "CANTON" to "CC",
        "CANTONNETWOR" to "CC",
        "CC" to "CC",
        "A" to "A",
        "VAULTA" to "A",
        "EOS" to "A",
        "BABY" to "BABY",
        "BABYLON" to "BABY",
        "FRAX" to "FRAX",
        "FRAXTAL" to "FRAX",
        "HPP" to "HPP",
        "HPPMAINET" to "HPP",
        "RITUAL" to "RITUAL",
        "RITUALCHAIN" to "RITUAL",
        "ETHW" to "ETHW",
        "ETHEREUMPOW" to "ETHW",
        "ETHPOW" to "ETHW",
        "HBAR" to "HBAR",
        "HEDERA" to "HBAR",
        "ZEC" to "ZEC",
        "ZCASH" to "ZEC",
        "XEC" to "XEC",
        "ECASH" to "XEC",
        "SGB" to "SGB",
        "SONGBIRD" to "SGB",
    )

    private val GO_CHAIN_ALIAS: Map<String, String> = mapOf(
        "TONCOIN" to "TON", "CCHAIN" to "AVAX", "POLYGON" to "POL", "ADACARDANO" to "ADA", "ARBITRUMONE" to "ARB",
        "BASE" to "BASE", "BASEMAINNET" to "BASE", "OPBNB" to "OPBNB", "LUNC" to "TERRA", "LUNCCLASSIC" to "TERRA",
        "TERRACLASSIC" to "TERRA", "TERRA2" to "TERRA", "MGO" to "MANGO", "MANGO" to "MANGO"
    )

    private val LBANK_CHAIN_ALIASES: Map<String, String> = mapOf(
        "KATAN" to "KAT", "MERLINCHAIN" to "MERL", "NERVOS" to "CKB", "ASSETHUBPOLKADOT" to "DOT", "CONFLUX" to "CFX",
        "IOTEX" to "IOTX", "ELROND" to "EGLD", "RELAY" to "ENJ", "HYPERLIQUID" to "HYPE", "INITIA" to "INIT",
        "CRONOS" to "CRO", "FLARE" to "FLR", "ZILLIQA" to "ZIL", "ZILLIQA2" to "ZIL", "FANTOM" to "FTM",
        "CHILIZ" to "CHZ", "ETHERLINK" to "XTZEVM"
    )

    /** 체인 이름 정규화 (backend.js normChain 이식). 모르는 이름은 앞 12자 영숫자 대문자. */
    fun normChain(raw: String?): String? {
        val s = (raw ?: "").uppercase().replace(Regex("[^A-Z0-9]"), "")
        if (s.isEmpty()) return null
        return NORM_CHAIN_MAP[s] ?: s.take(12)
    }

    /** 해외 스캔용 체인 정규화 (backend.js goNormChain 이식). */
    fun goNormChain(raw: String?): String? {
        val s = (raw ?: "")
            .replace(Regex("\\([^)]*\\)"), " ")
            .replace(Regex("\\[[^\\]]*\\]"), " ")
            .replace(Regex("[^A-Za-z0-9]"), "")
            .uppercase()
        if (s.isEmpty()) return null
        GO_CHAIN_ALIAS[s]?.let { return it }
        if (s == "ERC20") return "ETH"
        if (s == "TRC20") return "TRX"
        if (s == "BEP20") return "BSC"
        return normChain(s)
    }

    /** 엘뱅크 assetConfigs.do chainName 정규화. */
    fun lbankNormChain(raw: String?): String? {
        val s = (raw ?: "").replace(Regex("\\([^)]*\\)"), " ").replace(Regex("[^A-Za-z0-9]"), "").uppercase()
        LBANK_CHAIN_ALIASES[s]?.let { return it }
        return goNormChain(raw)
    }

    /** 컨트랙트 주소 정리 (backend.js cleanContract 이식). */
    fun cleanContract(addr: String?): String? {
        var a = (addr ?: "").trim()
        if (a.isEmpty()) return null
        var al = a.lowercase()
        if (al.endsWith("_bak")) {
            a = a.dropLast(4)
            al = al.dropLast(4)
        }
        if (al == "0x0000000000000000000000000000000000000000" || al == "0x0" || al == "native" || al == "main") return null
        if (Regex("^0x[0-9a-f]{40}$").matches(al)) return al
        if (Regex("^0x[0-9a-f]{64}(::[a-z0-9_]+::[a-z0-9_]+)?$").matches(al)) return al
        if (Regex("^T[1-9A-HJ-NP-Za-km-z]{33}$").matches(a)) return a
        if (Regex("^(?:EQ|UQ)[A-Za-z0-9_-]{46}$").matches(a)) return a
        if (Regex("^[1-9A-HJ-NP-Za-km-z]{32,44}$").matches(a)) return a
        return null
    }

    data class LbChain(val dep: Boolean, val wd: Boolean, val ct: String?)

    /** 엘뱅크 assetConfigs.do 응답의 data[]를 {정규화체인: LbChain}으로 정리한다. */
    fun parseLbankAssetChains(json: String?): Map<String, LbChain> {
        val out = LinkedHashMap<String, LbChain>()
        if (json.isNullOrBlank()) return out
        val root = try { MiniJson.parse(json) } catch (e: Exception) { null } ?: return out
        val arr = (root as? Map<*, *>)?.get("data") as? List<*> ?: return out
        for (it in arr) {
            val obj = it as? Map<*, *> ?: continue
            val nc = lbankNormChain(obj["chainName"] as? String) ?: continue
            val ct = cleanContract(obj["contractInfo"] as? String)
            val dep = obj["canDeposit"] == true
            val wd = obj["canDraw"] == true
            val prev = out[nc]
            if (prev != null) out[nc] = LbChain(prev.dep || dep, prev.wd || wd, prev.ct ?: ct)
            else out[nc] = LbChain(dep, wd, ct)
        }
        return out
    }

    // ---------- 공지 텍스트/시간 공용 ----------
    private val HTML_BREAK_RE = Regex("<(br|/p|/div|/li|/tr|/h[1-6])[^>]*>", RegexOption.IGNORE_CASE)
    private val HTML_TAG_RE = Regex("<[^>]+>")

    private fun decodeEntities(t: String): String {
        var s = Regex("&(nbsp|amp|lt|gt|quot|#39|apos);").replace(t) { m ->
            when (m.groupValues[1]) {
                "nbsp" -> " "; "amp" -> "&"; "lt" -> "<"; "gt" -> ">"; "quot" -> "\""; else -> "'"
            }
        }
        s = Regex("&#x([0-9a-fA-F]+);").replace(s) { m ->
            try { String(Character.toChars(m.groupValues[1].toInt(16))) } catch (e: Exception) { "" }
        }
        s = Regex("&#(\\d+);").replace(s) { m ->
            try { String(Character.toChars(m.groupValues[1].toInt())) } catch (e: Exception) { "" }
        }
        return s
    }

    fun noticeHtmlToText(h0: String?): String {
        var h = h0 ?: ""
        h = HTML_BREAK_RE.replace(h, "\n")
        var t = HTML_TAG_RE.replace(h, "")
        t = decodeEntities(t)
        t = t.replace("\u00a0", " ")
        t = Regex("[ \\t]+").replace(t, " ")
        t = Regex("\\n\\s*\\n+").replace(t, "\n")
        return t.trim()
    }

    private fun daysFromCivil(y0: Int, m: Int, d: Int): Long {
        var y = y0
        if (m <= 2) y -= 1
        val era = (if (y >= 0) y else y - 399) / 400
        val yoe = y - era * 400
        val doy = (153 * (m + (if (m > 2) -3 else 9)) + 2) / 5 + d - 1
        val doe = yoe * 365 + yoe / 4 - yoe / 100 + doy
        return (era * 146097 + doe - 719468).toLong()
    }

    private fun utcTs(y: String, mo: String, d: String, hh: String, mm: String): Long? {
        val yi = y.toIntOrNull() ?: return null
        val mi = mo.toIntOrNull() ?: return null
        val di = d.toIntOrNull() ?: return null
        val hi = hh.toIntOrNull() ?: 0
        val mmi = mm.toIntOrNull() ?: 0
        return daysFromCivil(yi, mi, di) * 86400L + hi * 3600L + mmi * 60L
    }

    // ---------- 고팍스 공지 기반 입출금 중단·재개 ----------
    private val GP_TITLE_TAG_RE = Regex("^\\s*\\[[^\\]]{1,12}\\]\\s*")
    private val GP_PAREN_RE = Regex("\\(([A-Z][A-Z0-9\\-]{0,11})\\)")
    private val GP_STOP_SYMS: Set<String> = setOf(
        "KRW", "KST", "UTC", "API", "FAQ", "ERC", "ERC20", "ERC-20", "TRC20", "TRC-20",
        "BEP20", "BEP-20", "KIP20", "SEP20", "NFT", "ETF", "APP", "PC", "IOS", "GAS", "TVL"
    )
    private val GP_BARE_LIST_RE = Regex("^[A-Z0-9]{1,10}(?:\\s*[,·/]\\s*[A-Z0-9]{1,10})+$")
    private val GP_HALT_LABEL_RE = Regex(
        "(입출금\\s*중단|입금\\s*중단|출금\\s*중단|중단\\s*대상|대상\\s*가상자산|거래유의\\s*지정\\s*종목|" +
            "거래유의\\s*지정\\s*자산|거래지원\\s*종료\\s*자산|거래\\s*종료\\s*자산|중단\\s*자산|중단\\s*가상자산|" +
            "유의촉구\\s*가상자산)\\s*[:：]?\\s*(.*)$"
    )
    private val GP_RESUME_LABEL_RE = Regex(
        "(입출금\\s*재개\\s*대상|입금\\s*재개\\s*대상|출금\\s*재개\\s*대상|재개\\s*대상\\s*가상자산|" +
            "서비스\\s*재개\\s*대상\\s*가상자산|재개\\s*대상)\\s*[:：]?\\s*(.*)$"
    )
    private val GP_NOTICE_2649_BOTH: List<String> = (
        "ETH REQ SNT ZRX ELF GLM KNC GNO BAT CRO HOT ENJ OGN HUNT CTC LINK UNI EL AAVE SUSHI " +
            "CRV YFI COMP UMA 1INCH BNT BOBA MANA CRTS USDC SAND ORBS METIS MVL QNT MOC TOKAMAK " +
            "F RAVE ORDER SPACE RIVER IN BSB GWEI POL XRUN APEPE MTHT BTC XRP DOGE IOST HP XPLA XEC"
        ).split(" ")
    private val GP_NOTICE_2649_WD: List<String> = "CVC AIN TAVA EDUM FANC LOCUS DODO EGGT TRIX SKY CRETA LFIT CRMC SOLO".split(" ")
    private val GP_NOTICE_2649_DEP: List<String> = (
        "BCH XLM VELO A QTUM SOL GMT ROA SOON DUCKY UP MEA ADA KAIA MBX AVAX TTC CLE NUMI " +
            "APT SUI TRX USDT GRAM SEI EDU HPP WOORI ONE STOC DEGEN ELSA"
        ).split(" ")
    private val GP_NOTICE_2649_NONE: List<String> = "ADD BLACK BSV CHL EOSDAC EOX ETHF ETHW EXFI FLR HBD HIVE HORUS IQ LUNA2 OGV AWNEX PAXB GATE HBAR".split(" ")

    private val NOTICE_MIGRATION_RE = Regex(
        "스왑|네트워크\\s*(?:변경|전환)|마이그레이션|리브랜딩|토큰\\s*전환|컨트랙트\\s*(?:변경|이전)|체인\\s*변경" +
            "|network\\s+(?:upgrade|migration|transition)|contract\\s+swap|token\\s+swap|migration",
        RegexOption.IGNORE_CASE
    )

    data class NoticeDw(val base: IntArray, val states: Map<String, IntArray>, val migrationSyms: Set<String> = emptySet())

    private data class GpEvent(
        val id: Long?, val date: String, val title: String, val kind: String, val scope: String?,
        val global: Boolean = false, val partial: Boolean = false,
        val pairs: List<Pair<String, String>> = emptyList()
    )

    private fun gpExtractSyms(text: String?): List<String> {
        val out = ArrayList<String>()
        val s = text ?: ""
        for (m in GP_PAREN_RE.findAll(s)) {
            val sym = m.groupValues[1].trim().uppercase()
            if (sym.isNotEmpty() && !GP_STOP_SYMS.contains(sym) && !out.contains(sym)) out.add(sym)
        }
        if (out.isNotEmpty()) return out
        val t = s.trim().trimEnd('.')
        if (GP_BARE_LIST_RE.matches(t)) {
            for (tokRaw in Regex("\\s*[,·/]\\s*").split(t)) {
                val tok = tokRaw.trim().uppercase()
                if (tok.isNotEmpty() && !GP_STOP_SYMS.contains(tok) && Regex("^[A-Z][A-Z0-9]{0,9}$").matches(tok) && !out.contains(tok)) out.add(tok)
            }
        }
        return out
    }

    private fun gpTitleScope(t: String?): String? {
        val s = t ?: ""
        if (s.contains("입출금")) return "both"
        val d = s.contains("입금")
        val w = s.contains("출금")
        if (d && w) return "both"
        if (d) return "dep"
        if (w) return "wd"
        return null
    }

    private fun gpClassifyNotice(id: Long?, createdAt: String, titleRaw: String, content: String): GpEvent? {
        val raw = titleRaw.trim()
        val t = GP_TITLE_TAG_RE.replace(raw, "").trim()
        val date = createdAt.take(16)
        if (Regex("\\((완료|취소|연기)\\)\\s*$").containsMatchIn(t)) return null
        if (t.contains("정리매매")) return null
        for (k in listOf("원화", "KRW", "실명계좌", "전북은행", "VAN사", "AWS 회선")) if (t.contains(k)) return null
        val body = noticeHtmlToText(content)
        val lines = body.split("\n").map { it.trim() }.filter { it.isNotEmpty() }
        val scope0 = gpTitleScope(t)
        // 1) 재개 안내
        if (t.contains("재개") && scope0 != null) {
            val partial = t.contains("일부")
            val pairs = ArrayList<Pair<String, String>>()
            for (ln in lines) {
                val m = GP_RESUME_LABEL_RE.find(ln)
                if (m != null) for (s in gpExtractSyms(m.groupValues[2])) pairs.add(Pair(s, scope0))
            }
            for (s in gpExtractSyms(t)) pairs.add(Pair(s, scope0))
            return GpEvent(id, date, raw, "resume", scope0, partial = partial, pairs = pairs)
        }
        // 2) 거래유의 종목 지정
        if (t.contains("거래유의 종목 지정")) {
            val pairs = ArrayList<Pair<String, String>>()
            for (ln in lines) {
                val m = GP_HALT_LABEL_RE.find(ln)
                if (m != null) for (s in gpExtractSyms(m.groupValues[2])) pairs.add(Pair(s, "dep"))
            }
            for (s in gpExtractSyms(t)) pairs.add(Pair(s, "dep"))
            return GpEvent(id, date, raw, "halt", "dep", pairs = pairs)
        }
        // 3) 거래유의 종목 해제
        if (t.contains("거래유의") && t.contains("해제")) {
            val pairs = gpExtractSyms(t).map { Pair(it, "dep") }
            return GpEvent(id, date, raw, "resume", "dep", pairs = pairs)
        }
        // 4) 중단 안내
        if (t.contains("중단") && scope0 != null) {
            val globalHalt = listOf("전체", "일부 서비스", "이용자 자산 보호").any { t.contains(it) }
            val pairs = ArrayList<Pair<String, String>>()
            for (ln in lines) {
                val m = GP_HALT_LABEL_RE.find(ln)
                if (m != null) {
                    val lbl = m.groupValues[1]
                    val rest = m.groupValues[2]
                    val ls = gpTitleScope(lbl) ?: scope0
                    for (s in gpExtractSyms(rest)) pairs.add(Pair(s, ls))
                }
            }
            for (s in gpExtractSyms(t)) pairs.add(Pair(s, scope0))
            return GpEvent(id, date, raw, "halt", scope0, global = globalHalt, pairs = pairs)
        }
        // 5) 거래지원 종료
        if ((t.contains("거래지원 종료") || t.contains("지원 종료") || t.contains("거래 종료")) && t.contains("종료 안내")) {
            val scope = gpTitleScope(t) ?: "dep"
            val pairs = ArrayList<Pair<String, String>>()
            for (ln in lines) {
                val m = GP_HALT_LABEL_RE.find(ln)
                if (m != null) for (s in gpExtractSyms(m.groupValues[2])) pairs.add(Pair(s, scope))
            }
            for (s in gpExtractSyms(t)) pairs.add(Pair(s, scope))
            return GpEvent(id, date, raw, "halt", scope, pairs = pairs)
        }
        return null
    }

    /** 고팍스 공지 페이지(JSON 배열) 여러 장을 시간순으로 재생해 코인별 [dep_ok, wd_ok]를 낸다. */
    fun parseGopaxNoticesDw(pageJsons: List<String?>): NoticeDw {
        data class N(val id: Long?, val title: String, val createdAt: String, val content: String)
        val seen = HashSet<String>()
        val notices = ArrayList<N>()
        for (pj in pageJsons) {
            if (pj.isNullOrBlank()) continue
            val root = try { MiniJson.parse(pj) } catch (e: Exception) { null } ?: continue
            val arr = root as? List<*> ?: continue
            for (x in arr) {
                val o = x as? Map<*, *> ?: continue
                val idNum = (o["id"] as? Number)?.toLong() ?: continue
                if (!seen.add(idNum.toString())) continue
                notices.add(N(idNum, (o["title"] as? String) ?: "", (o["createdAt"] as? String) ?: "", (o["content"] as? String) ?: ""))
            }
        }
        var base = intArrayOf(1, 1)
        var states = HashMap<String, IntArray>()
        val migEvents = ArrayList<Pair<String, List<String>>>()
        val ordered = notices.sortedWith(compareBy<N> { it.createdAt }.thenBy { it.id ?: 0L })
        for (n in ordered) {
            val ev = try { gpClassifyNotice(n.id, n.createdAt, n.title, n.content) } catch (e: Exception) { null } ?: continue
            if (ev.kind == "halt" && ev.global) {
                base = intArrayOf(0, 0)
                states = HashMap()
                continue
            }
            if (ev.kind == "resume" && ev.partial) {
                if (ev.id == 2649L) {
                    base = intArrayOf(0, 0)
                    states = HashMap()
                    for (s in GP_NOTICE_2649_BOTH) states[s] = intArrayOf(1, 1)
                    for (s in GP_NOTICE_2649_WD) states[s] = intArrayOf(0, 1)
                    for (s in GP_NOTICE_2649_DEP) states[s] = intArrayOf(1, 0)
                    for (s in GP_NOTICE_2649_NONE) states[s] = intArrayOf(0, 0)
                }
                continue
            }
            val seenPairs = ArrayList<Pair<String, String>>()
            for (pr in ev.pairs) {
                if (pr.first.isEmpty()) continue
                if (!seenPairs.contains(pr)) seenPairs.add(pr)
            }
            val isResume = ev.kind == "resume"
            if (seenPairs.isEmpty()) {
                if (isResume && !ev.partial && ev.scope == "both") {
                    base = intArrayOf(1, 1)
                    states = HashMap()
                }
                continue
            }
            for (pr in seenPairs) {
                val cur = (states[pr.first] ?: base).copyOf()
                if (isResume) {
                    if (pr.second == "both" || pr.second == "dep") cur[0] = 1
                    if (pr.second == "both" || pr.second == "wd") cur[1] = 1
                } else {
                    if (pr.second == "both" || pr.second == "dep") cur[0] = 0
                    if (pr.second == "both" || pr.second == "wd") cur[1] = 0
                }
                states[pr.first] = cur
            }
            if (!isResume && NOTICE_MIGRATION_RE.containsMatchIn(ev.title)) {
                migEvents.add(Pair(ev.title, seenPairs.map { it.first }.distinct()))
            }
        }
        val migSyms = LinkedHashSet<String>()
        for (me in migEvents) {
            for (s in me.second) {
                val st = states[s] ?: base
                if (st[0] == 0 || st[1] == 0) migSyms.add(s.uppercase())
            }
        }
        return NoticeDw(base, states, migSyms)
    }

    // ---------- OKX 마이그레이션 공지 ----------
    private val OKX_MIG_RE = Regex("OKX to support (.+?)(?:\\s+crypto|\\s+token)?\\s+migration", RegexOption.IGNORE_CASE)
    private val OKX_MIG_DONE_RE = Regex("OKX (?:has )?completed (.+?)(?:\\s+crypto|\\s+token)?\\s+migration", RegexOption.IGNORE_CASE)

    private fun okxTickersFromSubject(subject: String?): List<String> {
        val out = ArrayList<String>()
        for (part in Regex("\\s+(?:to|and)\\s+|\\s*,\\s*").split(subject ?: "")) {
            val tok = part.trim().uppercase()
            if (Regex("^[A-Z0-9]{2,10}$").matches(tok) && !out.contains(tok) && !GP_STOP_SYMS.contains(tok)) out.add(tok)
        }
        return out
    }

    /** OKX 공지 페이지(JSON)들에서 진행 중인 crypto migration 종목을 뽑는다(완료 공지 또는 21일 경과 시 해제). */
    fun parseOkxMigrationSyms(pageJsons: List<String?>, nowSec: Long): Set<String> {
        data class It(val title: String, val ts: Double)
        val items = ArrayList<It>()
        for (pj in pageJsons) {
            if (pj.isNullOrBlank()) continue
            val root = try { MiniJson.parse(pj) } catch (e: Exception) { null } as? Map<*, *> ?: continue
            val data = root["data"] as? List<*> ?: continue
            val first = data.firstOrNull() as? Map<*, *> ?: continue
            val details = first["details"] as? List<*> ?: continue
            for (d in details) {
                val o = d as? Map<*, *> ?: continue
                val rawPt = o["pTime"]
                val pt = when (rawPt) {
                    is Number -> rawPt.toDouble()
                    is String -> rawPt.toDoubleOrNull() ?: 0.0
                    else -> 0.0
                } / 1000.0
                if (!(pt > 0)) continue
                items.add(It((o["title"] as? String) ?: "", pt))
            }
        }
        val done = HashSet<String>()
        for (it in items) {
            val m = OKX_MIG_DONE_RE.find(it.title) ?: continue
            done.addAll(okxTickersFromSubject(m.groupValues[1]))
        }
        val out = LinkedHashSet<String>()
        for (it in items.sortedBy { it.ts }) {
            val m = OKX_MIG_RE.find(it.title) ?: continue
            val syms = okxTickersFromSubject(m.groupValues[1])
            if (syms.isEmpty() || syms.any { done.contains(it) }) continue
            if (nowSec - it.ts > 21 * 86400L) continue
            out.addAll(syms)
        }
        return out
    }

    // ---------- 바이낸스 CMS 157 Maintenance Updates ----------
    data class BinCand(val id: Long, val title: String, val code: String, val kind: String)

    private val BN_TITLE_DATE_RE = Regex("(\\d{4})-(\\d{2})-(\\d{2})")
    private val BN_DT_RE = Regex("(\\d{4})-(\\d{2})-(\\d{2})[ T](\\d{2}):(\\d{2})\\s*\\(UTC\\)")
    private val BN_TAKE_RE = Regex("about\\s+(one|two|three|four|five|\\d+)\\s*(hour|minute)", RegexOption.IGNORE_CASE)
    private val BN_NUM = mapOf("one" to 1, "two" to 2, "three" to 3, "four" to 4, "five" to 5)
    private val BN_SKIP = listOf("completes", "completed", "cease", "ceasing", "discontinue", "delist", "selected networks")
    private val BN_UPGRADE_KEYS = listOf("network upgrade", "hard fork", "contract swap", "token swap", "network migration", "mainnet swap", "chain upgrade")

    fun binanceTitleSyms(title: String?): List<String> {
        val out = ArrayList<String>()
        for (m in Regex("\\(([A-Z0-9]{2,10})\\)").findAll(title ?: "")) {
            val s = m.groupValues[1].uppercase()
            if (!GP_STOP_SYMS.contains(s) && !out.contains(s)) out.add(s)
        }
        return out
    }

    /** CMS 157 목록(JSON)에서 오늘 전후(어제~모레 UTC) 일정인 점검·업그레이드 공지 후보만 추린다. */
    fun binanceMaintenanceCandidates(json: String?, nowSec: Long): List<BinCand> {
        val out = ArrayList<BinCand>()
        if (json.isNullOrBlank()) return out
        val root = try { MiniJson.parse(json) } catch (e: Exception) { null } as? Map<*, *> ?: return out
        val data = root["data"] as? Map<*, *> ?: return out
        val cats = data["catalogs"] as? List<*> ?: return out
        val cat = cats.firstOrNull() as? Map<*, *> ?: return out
        val articles = cat["articles"] as? List<*> ?: return out
        val today = Math.floorDiv(nowSec, 86400L)
        for (a in articles) {
            val o = a as? Map<*, *> ?: continue
            val title = ((o["title"] as? String) ?: "").trim()
            val code = (o["code"] as? String) ?: ""
            val rel = (o["releaseDate"] as? Number)?.toDouble()
            if (title.isEmpty() || code.isEmpty() || rel == null) continue
            val tl = title.lowercase()
            if (BN_SKIP.any { tl.contains(it) }) continue
            val kind = when {
                tl.contains("wallet maintenance") -> {
                    if (tl.contains("usdc withdrawals")) continue
                    "maintenance"
                }
                BN_UPGRADE_KEYS.any { tl.contains(it) } -> "upgrade"
                else -> continue
            }
            val dm = BN_TITLE_DATE_RE.find(title) ?: continue
            val yi = dm.groupValues[1].toIntOrNull() ?: continue
            val mi = dm.groupValues[2].toIntOrNull() ?: continue
            val di = dm.groupValues[3].toIntOrNull() ?: continue
            val ed = daysFromCivil(yi, mi, di)
            if (!(ed >= today - 1 && ed <= today + 2)) continue
            if (binanceTitleSyms(title).isEmpty()) continue
            val id = (o["id"] as? Number)?.toLong() ?: 0L
            out.add(BinCand(id, title, code, kind))
        }
        return out
    }

    private fun walkBinance(n: Any?, sb: StringBuilder) {
        when (n) {
            is List<*> -> for (c in n) walkBinance(c, sb)
            is Map<*, *> -> {
                if (n["node"] == "text") sb.append((n["text"] as? String) ?: "")
                (n["child"] as? List<*>)?.let { for (c in it) walkBinance(c, sb) }
                if (n["node"] == "element") {
                    val tag = n["tag"] as? String
                    if (tag == "p" || tag == "li" || tag == "tr" || tag == "h2" || tag == "h3" || tag == "h4" || tag == "div") sb.append("\n")
                }
            }
        }
    }

    private fun binanceDetailBodyText(detailJson: String): String? {
        val root = try { MiniJson.parse(detailJson) } catch (e: Exception) { null } as? Map<*, *> ?: return null
        val data = root["data"] as? Map<*, *> ?: return null
        var node: Any? = data["body"] ?: return ""
        if (node is String) {
            try { node = MiniJson.parse(node) } catch (e: Exception) { return noticeHtmlToText(node as? String) }
        }
        val sb = StringBuilder()
        walkBinance(node, sb)
        var t = sb.toString()
        t = t.replace("\u00a0", " ")
        t = Regex("[ \\t]+").replace(t, " ")
        t = Regex("\\n\\s*\\n+").replace(t, "\n")
        return t.trim()
    }

    /** 바이낸스 점검 상세(JSON)를 읽어 지금이 입출금 중단 창(start ~ start+소요+버퍼) 안인지 판정한다. */
    fun binanceDetailActive(title: String, detailJson: String?, nowSec: Long): Boolean {
        if (detailJson.isNullOrBlank()) return false
        val tl = title.lowercase()
        val kind = if (tl.contains("wallet maintenance")) "maintenance" else "upgrade"
        val dm = BN_TITLE_DATE_RE.find(title) ?: return false
        val bodyText = binanceDetailBodyText(detailJson) ?: return false
        val tm = BN_DT_RE.find(bodyText)
        var start: Long? = if (tm != null) utcTs(tm.groupValues[1], tm.groupValues[2], tm.groupValues[3], tm.groupValues[4], tm.groupValues[5]) else null
        if (start == null) start = utcTs(dm.groupValues[1], dm.groupValues[2], dm.groupValues[3], "0", "0")
        if (start == null) return false
        var dur = if (kind == "maintenance") 3600L else 6 * 3600L
        val mk = BN_TAKE_RE.find(bodyText)
        if (mk != null) {
            val nRaw = mk.groupValues[1].lowercase()
            val unit = mk.groupValues[2].lowercase()
            val nVal = BN_NUM[nRaw] ?: nRaw.toIntOrNull()
            if (nVal != null && nVal > 0) dur = (nVal * (if (unit == "hour") 3600L else 60L)).toLong()
        }
        val end = start + Math.max(dur, 1800L) + 3600L
        return start <= nowSec && nowSec <= end
    }

    // ---------- 가격 괴리(3배)·신원 확인·체인 갈림 ----------
    fun median(values: List<Double>): Double {
        if (values.isEmpty()) return 0.0
        val sv = values.sorted()
        val n = sv.size
        return if (n % 2 == 1) sv[n / 2] else (sv[n / 2 - 1] + sv[n / 2]) / 2.0
    }

    /** 중앙값 대비 ±3배 밖이거나 두 가격의 비율이 3배 초과/0.33 미만이면 이상 괴리로 본다. */
    fun priceDiverged(p1: Double, p2: Double, med: Double): Boolean {
        if (!(p1 > 0 && p2 > 0) || !(med > 0)) return false
        val hi = Math.max(p1, p2)
        val lo = Math.min(p1, p2)
        if (lo <= 0) return false
        val ratio = hi / lo
        val medOff = (p1 / med < 0.33 || p1 / med > 3.0 || p2 / med < 0.33 || p2 / med > 3.0)
        return ratio < 0.33 || ratio > 3.0 || medOff
    }

    /** 두 거래소가 같은 토큰임이 확인되는지(양쪽 컨트랙트 교집합, 컨트랙트가 없으면 체인 교집합). */
    fun isIdentityConfirmedSame(c1: Set<String>, c2: Set<String>, ch1: Set<String>, ch2: Set<String>): Boolean {
        if (c1.isNotEmpty() && c2.isNotEmpty()) return c1.intersect(c2).isNotEmpty()
        if (c1.isNotEmpty() || c2.isNotEmpty()) return false
        return ch1.isNotEmpty() && ch2.isNotEmpty() && ch1.intersect(ch2).isNotEmpty()
    }

    /** 체인을 아는 거래소 두 곳의 체인 집합이 서로 겹치지 않으면(체인 갈림) true. */
    fun isChainSplit(chainSets: List<Set<String>>): Boolean {
        val ne = chainSets.filter { it.isNotEmpty() }
        for (i in ne.indices) for (j in i + 1 until ne.size) {
            if (ne[i].intersect(ne[j]).isEmpty()) return true
        }
        return false
    }

    /** 엘뱅크 공통 후보를 '타 거래소 중앙값 대비 가격 괴리' 큰 순서로 정렬(assetConfigs 우선 조회용). */
    fun lbankProbePriority(lbank: Map<String, Double>, others: Map<String, Map<String, Double>>): List<String> {
        val scored = ArrayList<Pair<Double, String>>()
        for ((sym, lp) in lbank) {
            if (!(lp > 0)) continue
            val vals = ArrayList<Double>()
            for ((ex, m) in others) {
                if (ex == "lbank") continue
                val v = m[sym]
                if (v != null && v > 0) vals.add(v)
            }
            var ratio = 1.0
            if (vals.isNotEmpty()) {
                val sv = vals.sorted()
                val n = sv.size
                val med = if (n % 2 == 1) sv[n / 2] else (sv[n / 2 - 1] + sv[n / 2]) / 2.0
                if (med > 0) ratio = Math.max(lp, med) / Math.min(lp, med)
            }
            scored.add(Pair(-ratio, sym))
        }
        return scored.sortedWith(compareBy<Pair<Double, String>> { it.first }.thenBy { it.second }).map { it.second }
    }

    /** 아주 작은 범용 JSON 파서(오브젝트/배열/문자열/숫자/불리언/null). Gate 응답 파싱용. */
    internal object MiniJson {
        fun parse(s: String): Any? {
            val p = Parser(s)
            val v = p.value()
            p.ws()
            if (p.i != s.length) throw IllegalArgumentException("trailing data at ${p.i}")
            return v
        }
        private class Parser(val s: String) {
            var i = 0
            fun ws() { while (i < s.length && s[i].let { it == ' ' || it == '\n' || it == '\r' || it == '\t' }) i++ }
            fun value(): Any? {
                ws()
                if (i >= s.length) throw IllegalArgumentException("eof")
                return when (val c = s[i]) {
                    '{' -> obj()
                    '[' -> arr()
                    '"' -> str()
                    't' -> { expect("true"); true }
                    'f' -> { expect("false"); false }
                    'n' -> { expect("null"); null }
                    else -> if (c == '-' || c.isDigit()) num() else throw IllegalArgumentException("bad char $c at $i")
                }
            }
            fun expect(word: String) {
                if (!s.startsWith(word, i)) throw IllegalArgumentException("expected $word at $i")
                i += word.length
            }
            fun obj(): Map<String, Any?> {
                val m = LinkedHashMap<String, Any?>()
                i++ // {
                ws()
                if (i < s.length && s[i] == '}') { i++; return m }
                while (true) {
                    ws()
                    val k = str()
                    ws()
                    if (i >= s.length || s[i] != ':') throw IllegalArgumentException("expected : at $i")
                    i++
                    m[k] = value()
                    ws()
                    if (i >= s.length) throw IllegalArgumentException("eof in obj")
                    if (s[i] == ',') { i++; continue }
                    if (s[i] == '}') { i++; return m }
                    throw IllegalArgumentException("bad obj sep at $i")
                }
            }
            fun arr(): List<Any?> {
                val a = ArrayList<Any?>()
                i++ // [
                ws()
                if (i < s.length && s[i] == ']') { i++; return a }
                while (true) {
                    a.add(value())
                    ws()
                    if (i >= s.length) throw IllegalArgumentException("eof in arr")
                    if (s[i] == ',') { i++; continue }
                    if (s[i] == ']') { i++; return a }
                    throw IllegalArgumentException("bad arr sep at $i")
                }
            }
            fun str(): String {
                if (i >= s.length || s[i] != '"') throw IllegalArgumentException("expected quote at $i")
                i++
                val sb = StringBuilder()
                while (i < s.length) {
                    val c = s[i++]
                    when (c) {
                        '"' -> return sb.toString()
                        '\\' -> {
                            if (i >= s.length) throw IllegalArgumentException("eof in escape")
                            when (val e = s[i++]) {
                                '"' -> sb.append('"'); '\\' -> sb.append('\\'); '/' -> sb.append('/')
                                'b' -> sb.append('\b'); 'f' -> sb.append('\u000C'); 'n' -> sb.append('\n')
                                'r' -> sb.append('\r'); 't' -> sb.append('\t')
                                'u' -> {
                                    if (i + 4 > s.length) throw IllegalArgumentException("bad \\u")
                                    sb.append(s.substring(i, i + 4).toInt(16).toChar()); i += 4
                                }
                                else -> sb.append(e)
                            }
                        }
                        else -> sb.append(c)
                    }
                }
                throw IllegalArgumentException("unterminated string")
            }
            fun num(): Double {
                val st = i
                if (i < s.length && s[i] == '-') i++
                while (i < s.length && (s[i].isDigit() || s[i] == '.' || s[i] == 'e' || s[i] == 'E' || s[i] == '+' || s[i] == '-')) i++
                return s.substring(st, i).toDouble()
            }
        }
    }
}
