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
