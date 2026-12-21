/* 트래블룰 아비트라지 — 안드로이드 앱 내장 백엔드 (Flask app.py 포팅)
 * 거래소 공개 시세·오더북·입출금/네트워크 API 만 사용한다. (개인 키/시크릿 없음)
 * 모든 HTTP 요청은 네이티브 AndroidHttp 브리지(OkHttp)를 통해 CORS 없이 수행한다.
 */
(function () {
  "use strict";

  const EXCHANGES = {
    upbit: {
      name: "업비트", region: "KR", currency: "KRW", fee_pct: 0.05,
      travel_rule: "VerifyVASP",
      peers: ["bithumb", "korbit", "coinone", "binance", "okx", "bitget", "gateio", "lbank"],
    },
    bithumb: {
      name: "빗썸", region: "KR", currency: "KRW", fee_pct: 0.04,
      travel_rule: "CODE",
      peers: ["upbit", "korbit", "coinone", "binance", "okx", "bitget", "gateio", "lbank"],
    },
    korbit: {
      name: "코빗", region: "KR", currency: "KRW", fee_pct: 0.07,
      travel_rule: "CODE",
      peers: ["upbit", "bithumb", "coinone", "binance", "okx", "bitget", "gateio", "lbank"],
    },
    coinone: {
      name: "코인원", region: "KR", currency: "KRW", fee_pct: 0.20,
      travel_rule: "CODE",
      peers: ["upbit", "bithumb", "korbit", "binance", "okx", "bitget", "gateio", "lbank"],
    },
    binance: { name: "바이낸스", region: "GLOBAL", currency: "USDT", fee_pct: 0.10, travel_rule: "트래블룰 연동", verified_dw: false },
    okx: { name: "OKX", region: "GLOBAL", currency: "USDT", fee_pct: 0.10, travel_rule: "CODE / 계정주확인", verified_dw: false },
    bitget: { name: "비트겟", region: "GLOBAL", currency: "USDT", fee_pct: 0.10, travel_rule: "CODE / 계정주확인", verified_dw: true },
    gateio: { name: "게이트", region: "GLOBAL", currency: "USDT", fee_pct: 0.10, travel_rule: "CODE / 계정주확인", verified_dw: true },
    lbank: { name: "엘뱅크", region: "GLOBAL", currency: "USDT", fee_pct: 0.10, travel_rule: "CODE(빗썸·코빗) / 업비트 100만 미만", verified_dw: false },
    bingx: { name: "빙엑스", region: "GLOBAL", currency: "USDT", fee_pct: 0.10, travel_rule: "비연동 해외", verified_dw: false, extra: true },
    xt: { name: "XT", region: "GLOBAL", currency: "USDT", fee_pct: 0.20, travel_rule: "비연동 해외", verified_dw: true, extra: true },
  };

  const NETWORK_HINTS = {
    XRP: ["XRP Ledger", "~5초", 500],
    TRX: ["TRC-20", "~1분", 400],
    SOL: ["Solana", "~30초", 800],
    XLM: ["Stellar", "~5초", 100],
    EOS: ["EOS", "~5초", 100],
    ALGO: ["Algorand", "~5초", 100],
    HBAR: ["Hedera", "~5초", 200],
    TON: ["TON", "~15초", 500],
    SUI: ["Sui", "~10초", 500],
    APT: ["Aptos", "~10초", 500],
    NEAR: ["NEAR", "~10초", 500],
    ATOM: ["Cosmos", "~15초", 500],
    SEI: ["Sei", "~5초", 300],
    INJ: ["Injective", "~10초", 500],
    TIA: ["Celestia", "~15초", 500],
    ARB: ["Arbitrum", "~30초", 500],
    OP: ["Optimism", "~30초", 500],
    POL: ["Polygon", "~1분", 400],
    MATIC: ["Polygon", "~1분", 400],
    AVAX: ["Avalanche C", "~30초", 800],
    ADA: ["Cardano", "~2분", 800],
    DOT: ["Polkadot", "~1분", 800],
    VET: ["VeChain", "~30초", 500],
    IOTA: ["IOTA", "~15초", 300],
    BCH: ["Bitcoin Cash", "~10분", 1000],
    LTC: ["Litecoin", "~5분", 800],
    DOGE: ["Dogecoin", "~5분", 500],
    BONK: ["Solana", "~30초", 800],
    WIF: ["Solana", "~30초", 800],
    JUP: ["Solana", "~30초", 800],
    PYTH: ["Solana", "~30초", 800],
    PENGU: ["Solana", "~30초", 800],
    TRUMP: ["Solana", "~30초", 800],
    USDT: ["TRC-20 / Arbitrum", "~1분", 1400],
    USDC: ["Solana / Arbitrum", "~30초", 1000],
    ETH: ["ERC-20", "~3분", 5000],
    LINK: ["ERC-20", "~3분", 4000],
    AAVE: ["ERC-20", "~3분", 4000],
    UNI: ["ERC-20", "~3분", 4000],
    PEPE: ["ERC-20", "~3분", 4000],
    SHIB: ["ERC-20", "~3분", 4000],
    ONDO: ["ERC-20", "~3분", 4000],
    ENA: ["ERC-20", "~3분", 4000],
    WLD: ["Optimism / ERC-20", "~1분", 1000],
    BTC: ["Bitcoin", "~20분", 15000],
  };

  const CHAIN_SPEED_RULES = [
    [["XRP", "XRPL"], ["XRP Ledger", "~5초", 500]],
    [["XLM", "STELLAR"], ["Stellar", "~5초", 100]],
    [["EOS"], ["EOS", "~5초", 100]],
    [["ALGO", "ALGORAND"], ["Algorand", "~5초", 100]],
    [["HBAR", "HEDERA"], ["Hedera", "~5초", 200]],
    [["SEI"], ["Sei", "~5초", 300]],
    [["KAIA", "KLAY", "KLAYTN"], ["Kaia", "~5초", 200]],
    [["SUI"], ["Sui", "~10초", 500]],
    [["APT", "APTOS"], ["Aptos", "~10초", 500]],
    [["NEAR"], ["NEAR", "~10초", 500]],
    [["INJ", "INJECTIVE"], ["Injective", "~10초", 500]],
    [["TON"], ["TON", "~15초", 500]],
    [["ATOM", "COSMOS", "OSMO", "TIA", "CELESTIA", "AKT", "KAVA", "CRO"], ["Cosmos계열", "~15초", 500]],
    [["SOL", "SOLANA"], ["Solana", "~30초", 800]],
    [["ARB", "ARBITRUM", "ARBONE"], ["Arbitrum", "~30초", 500]],
    [["BASE"], ["Base", "~30초", 500]],
    [["OP", "OPTIMISM"], ["Optimism", "~30초", 500]],
    [["AVAX", "AVALANCHE"], ["Avalanche C", "~30초", 800]],
    [["TRC20", "TRX", "TRON"], ["TRC-20", "~1분", 400]],
    [["BEP20", "BSC", "BNB"], ["BEP-20", "~1분", 500]],
    [["MATIC", "POLYGON", "POL"], ["Polygon", "~1분", 400]],
    [["DOT", "POLKADOT", "KSM"], ["Polkadot", "~1분", 800]],
    [["ADA", "CARDANO"], ["Cardano", "~2분", 800]],
    [["ERC20", "ETH", "ETHEREUM"], ["ERC-20", "~3분", 4000]],
    [["DOGE", "DOGECOIN"], ["Dogecoin", "~5분", 500]],
    [["LTC", "LITECOIN"], ["Litecoin", "~5분", 800]],
    [["BCH", "BITCOINCASH"], ["Bitcoin Cash", "~10분", 1000]],
    [["BTC", "BITCOIN"], ["Bitcoin", "~20분", 15000]],
  ];

  const CHAIN_CACHE = {}; // sym -> [chain name strings]

  function inferNetworkHint(sym) {
    if (Object.prototype.hasOwnProperty.call(NETWORK_HINTS, sym)) return NETWORK_HINTS[sym].slice();
    const chainNames = CHAIN_CACHE[sym] || [];
    const upperChains = chainNames.map((c) => String(c || "").toUpperCase().replace(/[-_\s]/g, "")).filter(Boolean);
    for (const [keys, val] of CHAIN_SPEED_RULES) {
      for (const uc of upperChains) {
        if (keys.some((k) => uc.includes(k))) return val.slice();
      }
    }
    if (chainNames.length) return [chainNames[0], "~1~2분", 500];
    return [sym + " 메인넷", "~1~3분", 500];
  }

  // ---------- small utils ----------
  const toNum = (v) => {
    if (v === null || v === undefined || v === "" || v === false) return 0;
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };
  const round2 = (x) => Math.round(x * 100) / 100;
  function firstTruthy() {
    for (let i = 0; i < arguments.length; i++) if (arguments[i]) return arguments[i];
    return arguments[arguments.length - 1];
  }
  const errMsg = (e) => String(e && e.message ? e.message : e);
  const isTrueStr = (v) => String(v === undefined || v === null ? "" : v).toLowerCase() === "true";

  function setsIntersect(a, b) {
    for (const x of a) if (b.has(x)) return true;
    return false;
  }
  function mapHasAny(m) {
    if (!m || !m.size) return false;
    for (const v of m.values()) {
      if (v === null || v === undefined) continue;
      if (typeof v === "object" && typeof v.size === "number") { if (v.size) return true; }
      else if (typeof v === "object" && Object.keys(v).length) return true;
      else return true;
    }
    return false;
  }
  function pad2(n) { return n < 10 ? "0" + n : "" + n; }
  function hhmmss(d) { d = d || new Date(); return pad2(d.getHours()) + ":" + pad2(d.getMinutes()) + ":" + pad2(d.getSeconds()); }
  function fmtSeenAt(d) { d = d || new Date(); return pad2(d.getMonth() + 1) + "/" + pad2(d.getDate()) + " " + hhmmss(d); }
  function utf8Len(s) {
    let n = 0;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (c < 0x80) n += 1;
      else if (c < 0x800) n += 2;
      else if (c >= 0xd800 && c <= 0xdbff) { n += 4; i++; }
      else n += 3;
    }
    return n;
  }
  function filterObjKeys(obj, keep) {
    const out = {};
    for (const [k, v] of Object.entries(obj || {})) if (keep.has(k)) out[k] = v;
    return out;
  }

  // Run fn over items with a concurrency limit. Never rejects; returns [{ok, value|error}].
  function pmap(items, limit, fn) {
    return new Promise((resolve) => {
      const out = new Array(items.length);
      let idx = 0, active = 0, done = 0;
      if (!items.length) { resolve(out); return; }
      const launch = () => {
        while (active < limit && idx < items.length) {
          const i = idx++;
          active++;
          Promise.resolve().then(() => fn(items[i], i)).then(
            (v) => { out[i] = { ok: true, value: v }; },
            (e) => { out[i] = { ok: false, error: e }; }
          ).then(() => {
            active--; done++;
            if (done === items.length) resolve(out); else launch();
          });
        }
      };
      launch();
    });
  }

  // ---------- HTTP layer ----------
  let httpSeq = 1;
  const httpPending = new Map();
  let TextDecoderRef = null;
  try { if (typeof TextDecoder !== "undefined") TextDecoderRef = TextDecoder; } catch (e) {}

  function b64ToText(b64) {
    if (!b64) return "";
    const bin = atob(b64);
    const len = bin.length;
    if (TextDecoderRef) {
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
      return new TextDecoderRef("utf-8").decode(bytes);
    }
    let out = "", i = 0;
    while (i < len) {
      const c = bin.charCodeAt(i++);
      if (c < 0x80) out += String.fromCharCode(c);
      else if (c < 0xe0) { const c2 = bin.charCodeAt(i++); out += String.fromCharCode(((c & 0x1f) << 6) | (c2 & 0x3f)); }
      else if (c < 0xf0) { const c2 = bin.charCodeAt(i++), c3 = bin.charCodeAt(i++); out += String.fromCharCode(((c & 0x0f) << 12) | ((c2 & 0x3f) << 6) | (c3 & 0x3f)); }
      else { const c2 = bin.charCodeAt(i++), c3 = bin.charCodeAt(i++), c4 = bin.charCodeAt(i++); let cp = ((c & 0x07) << 18) | ((c2 & 0x3f) << 12) | ((c3 & 0x3f) << 6) | (c4 & 0x3f); cp -= 0x10000; out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff)); }
    }
    return out;
  }

  function httpText(url, timeoutMs) {
    timeoutMs = timeoutMs || 6000;
    if (typeof window !== "undefined" && window.__arbTestHttp) {
      // 테스트 하네스 전용 (실제 앱에서는 사용하지 않음)
      return Promise.resolve().then(() => window.__arbTestHttp(url, timeoutMs));
    }
    return new Promise((resolve, reject) => {
      const id = httpSeq++;
      const timer = setTimeout(() => {
        if (httpPending.has(id)) {
          httpPending.delete(id);
          reject(new Error("timeout"));
        }
      }, timeoutMs + 4000);
      httpPending.set(id, { resolve, reject, timer });
      try {
        if (!window.AndroidHttp || typeof window.AndroidHttp.request !== "function") throw new Error("native http bridge missing");
        window.AndroidHttp.request(id, String(url), timeoutMs);
      } catch (e) {
        clearTimeout(timer);
        httpPending.delete(id);
        reject(e);
      }
    });
  }

  // 네이티브(HttpBridge.kt)에서 evaluateJavascript 로 호출됨
  window.__arbHttpResolve = function (id, status, b64) {
    const p = httpPending.get(id);
    if (!p) return;
    httpPending.delete(id);
    clearTimeout(p.timer);
    if (!status) { p.reject(new Error("network error")); return; }
    try {
      p.resolve({ status: status, text: b64ToText(b64) });
    } catch (e) {
      p.reject(e);
    }
  };

  async function httpJson(url, timeoutMs, raiseOnHttp) {
    const res = await httpText(url, timeoutMs);
    if (raiseOnHttp && res.status >= 400) throw new Error("HTTP " + res.status);
    return JSON.parse(res.text);
  }
  async function httpSoftJson(url, timeoutMs) {
    try {
      const res = await httpText(url, timeoutMs);
      if (res.status < 400) return JSON.parse(res.text);
    } catch (e) {}
    return null;
  }

  // ---------- exchange market snapshots ----------
  async function getUpbit() {
    const tickers = await httpJson("https://api.upbit.com/v1/ticker/all?quote_currencies=KRW", 5000, true);
    const markets = (tickers || []).map((x) => x.market);
    const chunks = [];
    for (let i = 0; i < markets.length; i += 100) chunks.push(markets.slice(i, i + 100));
    const obMap = {};
    const statusMap = {};
    const [obRes, stRes] = await Promise.all([
      pmap(chunks, 5, async (chunk) => {
        const r = await httpText("https://api.upbit.com/v1/orderbook?markets=" + chunk.join(","), 4000);
        if (r.status < 400) { try { return JSON.parse(r.text); } catch (e) { return []; } }
        return [];
      }),
      (async () => {
        try {
          const r = await httpText("https://ccx.upbit.com/api/v1/status/wallet", 4000);
          if (r.status < 400) return JSON.parse(r.text);
        } catch (e) {}
        return [];
      })(),
    ]);
    for (const res of obRes) {
      if (!res.ok || !Array.isArray(res.value)) continue;
      for (const unitRow of res.value) {
        const mkt = String((unitRow && unitRow.market) || "").replace("KRW-", "").toUpperCase();
        const units = (unitRow && unitRow.orderbook_units) || [];
        if (units.length) {
          const ask = toNum(units[0].ask_price);
          const bid = toNum(units[0].bid_price);
          if (ask > 0 && bid > 0) obMap[mkt] = [ask, bid];
        }
      }
    }
    if (Array.isArray(stRes)) {
      for (const item of stRes) {
        const cur = String((item && item.currency) || "").toUpperCase();
        const st = (item && item.wallet_state) || "";
        let d = (statusMap[cur] || [0, 0])[0];
        let w = (statusMap[cur] || [0, 0])[1];
        if (st === "working" || st === "deposit_only") d = 1;
        if (st === "working" || st === "withdraw_only") w = 1;
        statusMap[cur] = [d, w];
      }
    }
    const out = {};
    for (const x of tickers || []) {
      const sym = String((x && x.market) || "").replace("KRW-", "").toUpperCase();
      const p = toNum(x.trade_price);
      const v = toNum(x.acc_trade_price_24h);
      if (p > 0) {
        const ob = obMap[sym] || [p, p];
        const st = statusMap[sym] || [1, 1];
        out[sym] = [ob[0], ob[1], round2(v / 1e8), st[0], st[1]];
      }
    }
    return out;
  }

  async function getBithumb() {
    const [tr, obr, sr] = await Promise.allSettled([
      httpJson("https://api.bithumb.com/public/ticker/ALL_KRW", 5000, true),
      httpSoftJson("https://api.bithumb.com/public/orderbook/ALL_KRW?count=1", 5000),
      httpSoftJson("https://api.bithumb.com/public/assetsstatus/ALL", 4000),
    ]);
    if (tr.status === "rejected") throw tr.reason;
    const data = (tr.value || {}).data || {};
    const obMap = {};
    const statusMap = {};
    const obJson = obr.status === "fulfilled" ? obr.value : null;
    if (obJson && obJson.data && typeof obJson.data === "object") {
      for (const [cur, item] of Object.entries(obJson.data)) {
        if (!item || typeof item !== "object") continue;
        const asks = item.asks || [];
        const bids = item.bids || [];
        if (asks.length && bids.length) {
          const ask = toNum(asks[0].price);
          const bid = toNum(bids[0].price);
          if (ask > 0 && bid > 0) obMap[cur.toUpperCase()] = [ask, bid];
        }
      }
    }
    const stJson = sr.status === "fulfilled" ? sr.value : null;
    if (stJson && stJson.data && typeof stJson.data === "object" && !Array.isArray(stJson.data)) {
      for (const [cur, item] of Object.entries(stJson.data)) {
        if (!item || typeof item !== "object") continue;
        statusMap[cur.toUpperCase()] = [item.deposit_status === 1 ? 1 : 0, item.withdrawal_status === 1 ? 1 : 0];
      }
    }
    const out = {};
    for (const [sym, x] of Object.entries(data)) {
      if (sym === "date" || !x || typeof x !== "object") continue;
      const symU = sym.toUpperCase();
      const p = toNum(x.closing_price);
      const v = toNum(x.acc_trade_value_24H);
      if (p > 0) {
        const ob = obMap[symU] || [p, p];
        const st = statusMap[symU] || [1, 1];
        out[symU] = [ob[0], ob[1], round2(v / 1e8), st[0], st[1]];
      }
    }
    return out;
  }

  async function getKorbit() {
    const [tr, cr] = await Promise.allSettled([
      httpJson("https://api.korbit.co.kr/v2/tickers", 5000, true),
      httpSoftJson("https://api.korbit.co.kr/v2/currencies", 4000),
    ]);
    if (tr.status === "rejected") throw tr.reason;
    const statusMap = {};
    const feeMap = {};
    const curJson = cr.status === "fulfilled" ? cr.value : null;
    if (curJson) {
      for (const item of curJson.data || []) {
        const cur = String(item.name || "").toUpperCase();
        const nets = item.networkList || [];
        const d = nets.some((n) => n && n.depositStatus === "launched") ? 1 : 0;
        const w = nets.some((n) => n && n.withdrawalStatus === "launched") ? 1 : 0;
        const fees = [];
        for (const n of nets) {
          if (n && n.withdrawalStatus === "launched" && n.withdrawalTxFee !== null && n.withdrawalTxFee !== undefined && n.withdrawalTxFee !== "") {
            const fv = Number(n.withdrawalTxFee);
            if (Number.isFinite(fv)) fees.push(fv);
          }
        }
        if (cur) {
          statusMap[cur] = [d, w];
          if (fees.length) feeMap[cur] = Math.min.apply(null, fees);
          const cnames = nets.map((n) => n && n.name).filter(Boolean);
          if (cnames.length) (CHAIN_CACHE[cur] = CHAIN_CACHE[cur] || []).push.apply(CHAIN_CACHE[cur], cnames);
        }
      }
    }
    const out = {};
    for (const x of (tr.value && tr.value.data) || []) {
      const s = x.symbol || "";
      if (!s.endsWith("_krw")) continue;
      const sym = s.split("_krw").join("").toUpperCase();
      const p = toNum(x.close);
      const ask = toNum(firstTruthy(x.bestAskPrice, p, 0));
      const bid = toNum(firstTruthy(x.bestBidPrice, p, 0));
      const v = toNum(x.quoteVolume);
      if (ask > 0 && bid > 0) {
        const st = statusMap[sym] || [1, 1];
        const row = [ask, bid, round2(v / 1e8), st[0], st[1]];
        if (feeMap[sym] !== undefined) row.push(feeMap[sym]);
        out[sym] = row;
      }
    }
    return out;
  }

  async function getCoinone() {
    const [tr, cr] = await Promise.allSettled([
      httpJson("https://api.coinone.co.kr/public/v2/ticker_new/KRW", 5000, true),
      httpSoftJson("https://api.coinone.co.kr/public/v2/currencies", 4000),
    ]);
    if (tr.status === "rejected") throw tr.reason;
    const statusMap = {};
    const feeMap = {};
    const curJson = cr.status === "fulfilled" ? cr.value : null;
    if (curJson) {
      for (const item of curJson.currencies || []) {
        const cur = String(item.symbol || "").toUpperCase();
        if (!cur) continue;
        statusMap[cur] = [item.deposit_status === "normal" ? 1 : 0, item.withdraw_status === "normal" ? 1 : 0];
        if (item.withdrawal_fee !== null && item.withdrawal_fee !== undefined && item.withdrawal_fee !== "") {
          const fv = Number(item.withdrawal_fee);
          if (Number.isFinite(fv)) feeMap[cur] = fv;
        }
      }
    }
    const out = {};
    for (const x of (tr.value && tr.value.tickers) || []) {
      const sym = String(x.target_currency || "").toUpperCase();
      if (!sym) continue;
      const p = toNum(x.last);
      const bestAsks = x.best_asks || [];
      const bestBids = x.best_bids || [];
      const ask = bestAsks.length ? toNum(firstTruthy(bestAsks[0].price, p, 0)) : p;
      const bid = bestBids.length ? toNum(firstTruthy(bestBids[0].price, p, 0)) : p;
      const v = toNum(x.quote_volume);
      if (ask > 0 && bid > 0) {
        const st = statusMap[sym] || [1, 1];
        const row = [ask, bid, round2(v / 1e8), st[0], st[1]];
        if (feeMap[sym] !== undefined) row.push(feeMap[sym]);
        out[sym] = row;
      }
    }
    return out;
  }

  async function getOkx() {
    const j = await httpJson("https://www.okx.com/api/v5/market/tickers?instType=SPOT", 5000, true);
    const out = { USDT: [1.0, 1.0, 99999.0, 1, 1] };
    for (const x of (j && j.data) || []) {
      const inst = x.instId || "";
      if (!inst.endsWith("-USDT")) continue;
      const sym = inst.split("-USDT").join("").toUpperCase();
      const p = toNum(x.last);
      const ask = toNum(firstTruthy(x.askPx, p, 0));
      const bid = toNum(firstTruthy(x.bidPx, p, 0));
      const v = toNum(x.volCcy24h);
      if (ask > 0 && bid > 0) out[sym] = [ask, bid, round2(v / 1e5), 1, 1];
    }
    return out;
  }

  async function getBitget() {
    const [tr, cr] = await Promise.allSettled([
      httpJson("https://api.bitget.com/api/v2/spot/market/tickers", 5000, true),
      httpSoftJson("https://api.bitget.com/api/v2/spot/public/coins", 4000),
    ]);
    if (tr.status === "rejected") throw tr.reason;
    const statusMap = {};
    const feeMap = {};
    const curJson = cr.status === "fulfilled" ? cr.value : null;
    if (curJson) {
      for (const item of curJson.data || []) {
        const cur = String(item.coin || "").toUpperCase();
        const chains = item.chains || [];
        const d = chains.some((c) => c && isTrueStr(c.rechargeable)) ? 1 : 0;
        const w = chains.some((c) => c && isTrueStr(c.withdrawable)) ? 1 : 0;
        const fees = [];
        for (const c of chains) {
          if (!c) continue;
          const wd = isTrueStr(c.withdrawable);
          if (wd && c.withdrawFee !== null && c.withdrawFee !== undefined && c.withdrawFee !== "") {
            const fv = Number(c.withdrawFee);
            if (Number.isFinite(fv)) fees.push(fv);
          }
        }
        if (cur) {
          statusMap[cur] = [d, w];
          if (fees.length) feeMap[cur] = Math.min.apply(null, fees);
          const cn = chains.map((c) => c && c.chain).filter(Boolean);
          if (cn.length) (CHAIN_CACHE[cur] = CHAIN_CACHE[cur] || []).push.apply(CHAIN_CACHE[cur], cn);
        }
      }
    }
    const out = { USDT: [1.0, 1.0, 99999.0].concat(statusMap.USDT || [1, 1]) };
    for (const x of (tr.value && tr.value.data) || []) {
      const s = x.symbol || "";
      if (!s.endsWith("USDT")) continue;
      const sym = s.split("USDT").join("").toUpperCase();
      const p = toNum(x.lastPr);
      const ask = toNum(firstTruthy(x.askPr, p, 0));
      const bid = toNum(firstTruthy(x.bidPr, p, 0));
      const v = toNum(x.usdtVolume);
      if (ask > 0 && bid > 0) {
        const st = statusMap[sym] || [1, 1];
        const row = [ask, bid, round2(v / 1e5), st[0], st[1]];
        if (feeMap[sym] !== undefined) row.push(feeMap[sym]);
        out[sym] = row;
      }
    }
    return out;
  }

  async function getGateio() {
    const [tr, cr] = await Promise.allSettled([
      httpJson("https://api.gateio.ws/api/v4/spot/tickers", 5000, true),
      httpSoftJson("https://api.gateio.ws/api/v4/spot/currencies", 4000),
    ]);
    if (tr.status === "rejected") throw tr.reason;
    const statusMap = {};
    const curJson = cr.status === "fulfilled" ? cr.value : null;
    if (Array.isArray(curJson)) {
      for (const item of curJson) {
        const cur = String(item.currency || "").toUpperCase();
        let d, w;
        if (item.delisted || item.trade_disabled) { d = 0; w = 0; }
        else { d = item.deposit_disabled ? 0 : 1; w = item.withdraw_disabled ? 0 : 1; }
        if (cur) statusMap[cur] = [d, w];
      }
    }
    const out = { USDT: [1.0, 1.0, 99999.0].concat(statusMap.USDT || [1, 1]) };
    for (const x of tr.value || []) {
      const cp = x.currency_pair || "";
      if (!cp.endsWith("_USDT")) continue;
      const sym = cp.split("_USDT").join("").toUpperCase();
      const p = toNum(x.last);
      const ask = toNum(firstTruthy(x.lowest_ask, p, 0));
      const bid = toNum(firstTruthy(x.highest_bid, p, 0));
      const v = toNum(x.quote_volume);
      if (ask > 0 && bid > 0) {
        const st = statusMap[sym] || [1, 1];
        out[sym] = [ask, bid, round2(v / 1e5), st[0], st[1]];
      }
    }
    return out;
  }

  async function getLbank() {
    const [tr, sr] = await Promise.allSettled([
      httpJson("https://api.lbkex.com/v2/ticker/24hr.do?symbol=all", 5000, true),
      httpSoftJson("https://api.lbkex.com/v2/withdrawConfigs.do", 4000),
    ]);
    if (tr.status === "rejected") throw tr.reason;
    const withdrawMap = {};
    const feeMap = {};
    const sJson = sr.status === "fulfilled" ? sr.value : null;
    if (sJson) {
      for (const item of sJson.data || []) {
        const cur = String(item.assetCode || "").toUpperCase();
        if (!cur) continue;
        const w = item.canWithDraw ? 1 : 0;
        withdrawMap[cur] = Math.max(withdrawMap[cur] || 0, w);
        if (w && item.fee !== null && item.fee !== undefined && item.fee !== "") {
          const fv = Number(item.fee);
          if (Number.isFinite(fv)) feeMap[cur] = cur in feeMap ? Math.min(feeMap[cur], fv) : fv;
        }
        if (item.chain) (CHAIN_CACHE[cur] = CHAIN_CACHE[cur] || []).push(item.chain);
      }
    }
    const out = { USDT: [1.0, 1.0, 99999.0, 1, withdrawMap.USDT !== undefined ? withdrawMap.USDT : 1] };
    for (const x of (tr.value && tr.value.data) || []) {
      const s = x.symbol || "";
      if (!s.endsWith("_usdt")) continue;
      const sym = s.slice(0, -5).toUpperCase();
      const tk = x.ticker || {};
      const p = toNum(tk.latest);
      const v = toNum(tk.turnover);
      if (p > 0) {
        const w = withdrawMap[sym] !== undefined ? withdrawMap[sym] : 1;
        const row = [p, p, round2(v / 1e5), 1, w];
        if (feeMap[sym] !== undefined) row.push(feeMap[sym]);
        out[sym] = row;
      }
    }
    return out;
  }

  async function getBingx() {
    const j = await httpJson("https://open-api.bingx.com/openApi/spot/v1/ticker/24hr", 5000, true);
    const out = { USDT: [1.0, 1.0, 99999.0, 1, 1] };
    for (const x of (j && j.data) || []) {
      const s = x.symbol || "";
      if (!s.endsWith("-USDT")) continue;
      const sym = s.slice(0, -5).toUpperCase();
      const p = toNum(x.lastPrice);
      const ask = toNum(firstTruthy(x.askPrice, p, 0));
      const bid = toNum(firstTruthy(x.bidPrice, p, 0));
      const v = toNum(x.quoteVolume);
      if (ask > 0 && bid > 0) out[sym] = [ask, bid, round2(v / 1e5), 1, 1];
    }
    return out;
  }

  async function getXt() {
    const [tr, vr, sr] = await Promise.allSettled([
      httpJson("https://sapi.xt.com/v4/public/ticker/book", 5000, true),
      httpSoftJson("https://sapi.xt.com/v4/public/ticker/24h", 5000),
      httpSoftJson("https://sapi.xt.com/v4/public/wallet/support/currency", 4000),
    ]);
    if (tr.status === "rejected") throw tr.reason;
    const volMap = {};
    const vJson = vr.status === "fulfilled" ? vr.value : null;
    if (vJson) {
      for (const x of vJson.result || []) {
        const s = x.s || "";
        if (s.endsWith("_usdt")) volMap[s] = toNum(x.v);
      }
    }
    const statusMap = {};
    const feeMap = {};
    const sJson = sr.status === "fulfilled" ? sr.value : null;
    if (sJson) {
      for (const item of sJson.result || []) {
        const cur = String(item.currency || "").toUpperCase();
        const chains = item.supportChains || [];
        const d = chains.some((c) => c && c.depositEnabled) ? 1 : 0;
        const w = chains.some((c) => c && c.withdrawEnabled) ? 1 : 0;
        const fees = [];
        for (const c of chains) {
          if (!c) continue;
          if (c.withdrawEnabled && String(c.withdrawFeeCurrency || "").toUpperCase() === cur && c.withdrawFeeAmount !== null && c.withdrawFeeAmount !== undefined) {
            const fv = Number(c.withdrawFeeAmount);
            if (Number.isFinite(fv)) fees.push(fv);
          }
        }
        if (cur) {
          statusMap[cur] = [d, w];
          if (fees.length) feeMap[cur] = Math.min.apply(null, fees);
          const cn = chains.map((c) => c && c.chain).filter(Boolean);
          if (cn.length) (CHAIN_CACHE[cur] = CHAIN_CACHE[cur] || []).push.apply(CHAIN_CACHE[cur], cn);
        }
      }
    }
    const out = { USDT: [1.0, 1.0, 99999.0].concat(statusMap.USDT || [1, 1]) };
    for (const x of (tr.value && tr.value.result) || []) {
      const s = x.s || "";
      if (!s.endsWith("_usdt")) continue;
      const sym = s.slice(0, -5).toUpperCase();
      const ask = toNum(x.ap);
      const bid = toNum(x.bp);
      const v = volMap[s] !== undefined ? volMap[s] : 0;
      if (ask > 0 && bid > 0) {
        const st = statusMap[sym] || [1, 1];
        const row = [ask, bid, round2(v / 1e5), st[0], st[1]];
        if (feeMap[sym] !== undefined) row.push(feeMap[sym]);
        out[sym] = row;
      }
    }
    return out;
  }

  async function getBinance() {
    const [br, vr] = await Promise.allSettled([
      httpJson("https://data-api.binance.vision/api/v3/ticker/bookTicker", 5000, true),
      httpSoftJson("https://data-api.binance.vision/api/v3/ticker/24hr", 5000),
    ]);
    if (br.status === "rejected") throw br.reason;
    const volMap = {};
    const vJson = vr.status === "fulfilled" ? vr.value : null;
    if (Array.isArray(vJson)) {
      for (const x of vJson) {
        const s = x.symbol || "";
        if (s.endsWith("USDT")) volMap[s] = toNum(x.quoteVolume);
      }
    }
    const out = { USDT: [1.0, 1.0, 99999.0, 1, 1] };
    for (const x of br.value || []) {
      const s = x.symbol || "";
      if (!s.endsWith("USDT")) continue;
      const sym = s.slice(0, -4).toUpperCase();
      const ask = toNum(x.askPrice);
      const bid = toNum(x.bidPrice);
      const v = volMap[s] !== undefined ? volMap[s] : 0;
      if (ask > 0 && bid > 0) out[sym] = [ask, bid, round2(v / 1e5), 1, 1];
    }
    return out;
  }

  async function getFx() {
    const j = await httpJson("https://open.er-api.com/v6/latest/USD", 4000, true);
    return toNum(j && j.rates && j.rates.KRW);
  }

  // ---------- token identity (contracts / names / CMC ids / chains) ----------
  const IDENTITY_CACHE = { ts: 0, contracts: null, names: null, cmc: null, chains: null };
  const CMC_PLATFORM_CACHE = new Map();

  const CMC_SLUGS = {
    upbit: "upbit", bithumb: "bithumb", korbit: "korbit", coinone: "coinone",
    binance: "binance", okx: "okx", bitget: "bitget", gateio: "gate",
    lbank: "lbank", bingx: "bingx", xt: "xt",
  };

  // 2026-12 CBK 마이그레이션 반영 (거래소 공지 기준)
  const EXCHANGE_CONTRACT_OVERRIDES = {
    "upbit|CBK": ["0x61fc6ffff56d7bcfd0a1eb865ebdc4ddd1cf2bbc"],
    "bithumb|CBK": ["0x61fc6ffff56d7bcfd0a1eb865ebdc4ddd1cf2bbc"],
  };

  function S() { return new Set(Array.prototype.slice.call(arguments)); }
  const KNOWN_ALIASES = {
    "0G": S("0g", "zerogravity"),
    ADA: S("ada", "cardano"),
    BNB: S("bnb", "binance", "binancecoin", "binancechainnative"),
    XRP: S("xrp", "ripple"),
    TRX: S("trx", "tron"),
    TON: S("ton", "toncoin", "theopennetwork"),
    POL: S("pol", "polygon", "matic"),
    MATIC: S("matic", "polygon"),
    USDT: S("usdt", "tether"),
    USDC: S("usdc", "usdcoin"),
    ALGO: S("algo", "algorand"),
    AVAX: S("avax", "avalanche"),
    ATOM: S("atom", "cosmos"),
    DOT: S("dot", "polkadot"),
    LINK: S("link", "chainlink"),
    XLM: S("xlm", "lumen", "stellar", "stellarlumens"),
    VET: S("vet", "vechain"),
    FIL: S("fil", "filecoin"),
    ICP: S("icp", "internetcomputer"),
    NEAR: S("near", "nearprotocol"),
    EOS: S("eos"),
    XTZ: S("xtz", "tezos"),
    AAVE: S("aave"),
    MKR: S("mkr", "maker"),
    SNX: S("snx", "synthetix"),
    COMP: S("comp", "compound"),
    YFI: S("yfi", "yearn"),
    CRV: S("crv", "curve", "curvedao"),
    UNI: S("uni", "uniswap"),
    SUSHI: S("sushi", "sushiswap"),
    "1INCH": S("1inch"),
    GRT: S("grt", "thegraph", "graph"),
    ENJ: S("enj", "enjin"),
    MANA: S("mana", "decentraland"),
    SAND: S("sand", "thesandbox", "sandbox"),
    AXS: S("axs", "axieinfinity"),
    CHZ: S("chz", "chiliz"),
    FLOW: S("flow"),
    THETA: S("theta"),
    EGLD: S("egld", "multiversx", "elrond"),
    HBAR: S("hbar", "hedera", "hederahashgraph"),
    FTM: S("ftm", "fantom"),
    KAVA: S("kava"),
    ZIL: S("zil", "zilliqa"),
    ONT: S("ont", "ontology"),
    QTUM: S("qtum"),
    ICX: S("icx", "icon"),
    WAVES: S("waves"),
    ZEC: S("zec", "zcash"),
    DASH: S("dash"),
    ETC: S("etc", "ethereumclassic"),
    BCH: S("bch", "bitcoincash"),
    BSV: S("bsv", "bitcoinsv"),
    LTC: S("ltc", "litecoin"),
    DOGE: S("doge", "dogecoin"),
    SHIB: S("shib", "shibainu"),
    BTT: S("btt", "bittorrent"),
    GLM: S("glm", "golem"),
    ZRX: S("zrx", "0x"),
    KNC: S("knc", "kyber", "kybernetwork"),
    STORJ: S("storj"),
    ANKR: S("ankr"),
    CKB: S("ckb", "nervos"),
    STX: S("stx", "stacks"),
    IMX: S("imx", "immutable", "immutablex"),
    APT: S("apt", "aptos"),
    SUI: S("sui"),
    ARB: S("arb", "arbitrum"),
    OP: S("op", "optimism"),
    SEI: S("sei"),
    TIA: S("tia", "celestia"),
    INJ: S("inj", "injective"),
    STG: S("stg", "stargate"),
    FET: S("fet", "fetch", "fetchai", "artificialsuperintelligencealliance"),
    AGIX: S("agix", "singularitynet"),
    RNDR: S("rndr", "render"),
    RENDER: S("render", "rndr"),
    CRO: S("cro", "cronos", "cryptocom"),
    EIGEN: S("eigen", "eigencloud", "eigenlayer"),
    ETHW: S("ethw", "ethereumpow", "ethpow"),
    NS: S("ns", "suinameservice", "suins"),
    RAD: S("rad", "radworks", "radicle"),
    STRAX: S("strax", "xertra", "stratis"),
    SUPER: S("super", "superverse", "superfarm"),
    WNCG: S("wncg", "wrappedncg", "ninechronicles"),
  };

  function cleanContract(addr) {
    let a = String(addr === null || addr === undefined ? "" : addr).trim();
    if (!a) return null;
    let al = a.toLowerCase();
    if (al.endsWith("_bak")) { a = a.slice(0, -4); al = al.slice(0, -4); }
    if (al === "0x0000000000000000000000000000000000000000" || al === "0x0" || al === "native" || al === "main") return null;
    if (/^0x[0-9a-f]{40}$/.test(al)) return al;
    if (/^0x[0-9a-f]{64}(::[a-z0-9_]+::[a-z0-9_]+)?$/.test(al)) return al;
    if (/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(a)) return a;
    if (/^(?:EQ|UQ)[A-Za-z0-9_-]{46}$/.test(a)) return a;
    if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a)) return a;
    return null;
  }

  const NORM_CHAIN_MAP = (function () {
    const groups = [
      ["ETH", ["ETH", "ERC20", "ETHEREUM", "ETHEREUMMAINNET"]],
      ["BSC", ["BSC", "BEP20", "BNB", "BNBSMARTCHAIN", "BSCMAINNET"]],
      ["TRX", ["TRX", "TRC20", "TRON"]],
      ["ARB", ["ARB", "ARBITRUM", "ARBITRUMONE", "ARBONE", "ARBETH", "ARBEVM"]],
      ["OP", ["OP", "OPTIMISM", "OPETH", "OPMAINNET"]],
      ["BASE", ["BASE", "BASEETH", "BASEMAINNET", "BASEEVM"]],
      ["POL", ["POL", "MATIC", "POLYGON", "POLYGONPOS", "MATICMAINNET"]],
      ["SOL", ["SOL", "SOLANA", "SPL"]],
      ["AVAX", ["AVAX", "AVAXC", "AVAXCCHAIN", "AVAXXCHAIN", "AVALANCHE", "AVALANCHEC", "AVALANCHECCHAIN", "CCHAIN"]],
      ["SUI", ["SUI", "SUIMAINNET"]],
      ["APT", ["APT", "APTOS"]],
      ["TON", ["TON", "THEOPENNETWORK"]],
      ["KAIA", ["KAIA", "KLAY", "KLAYTN"]],
      ["NEAR", ["NEAR", "NEARPROTOCOL"]],
      ["ATOM", ["ATOM", "COSMOS", "COSMOSHUB"]],
      ["XRP", ["XRP", "XRPL", "RIPPLE", "XRPLEDGER"]],
      ["XLM", ["XLM", "STELLAR", "STELLARLUMEN", "STELLARNETWO"]],
      ["BTC", ["BTC", "BITCOIN", "BTCSEGWIT", "LIGHTNINGNET"]],
      ["LTC", ["LTC", "LITECOIN"]],
      ["DOGE", ["DOGE", "DOGECOIN"]],
      ["BCH", ["BCH", "BITCOINCASH", "BCHN"]],
      ["BSV", ["BSV", "BCHSV"]],
      ["ADA", ["ADA", "CARDANO"]],
      ["DOT", ["DOT", "POLKADOT", "POLKADOTASSE", "DOTASSETHUBP", "ASSETHUBPOLK"]],
      ["STRK", ["STARKNET", "STRK", "STRKETH"]],
      ["ZK", ["ZK", "ZKETH", "ZKSYNC", "ZKSYNCERA", "ZKSERA", "ZKS20", "ERA"]],
      ["LINEA", ["LINEA", "LINEAETH"]],
      ["SCROLL", ["SCROLL", "SCROLLETH"]],
      ["TAIKO", ["TAIKO", "TAIKOETH"]],
      ["MANTLE", ["MANTLE", "MNT"]],
      ["SONIC", ["SONIC", "S"]],
      ["BERA", ["BERA", "BERACHAIN"]],
      ["HYPE", ["HYPEREVM", "HYPE", "HYPEEVM"]],
      ["INJ", ["INJ", "INJECTIVE"]],
      ["TIA", ["TIA", "CELESTIA"]],
      ["POLYX", ["POLYX", "POLYMESH"]],
      ["SOMI", ["SOMI", "SOMNIA"]],
      ["KAT", ["KAT", "KATANA"]],
      ["ALLO", ["ALLO", "ALLORA"]],
      ["TAO", ["TAO", "BITTENSOR"]],
      ["VET", ["VET", "VECHAIN"]],
      ["XTZ", ["XTZ", "TEZOS"]],
      ["CSPR", ["CSPR", "CASPER"]],
      ["FIL", ["FIL", "FILECOIN"]],
      ["THETA", ["THETA", "THETATOKEN"]],
      ["EGLD", ["EGLD", "ELRONDEGOLD"]],
      ["ETC", ["ETC", "ETHEREUMCLAS"]],
      ["ALGO", ["ALGO", "ALGORAND"]],
      ["AKT", ["AKT", "AKASH"]],
      ["ICP", ["ICP", "INTERNETCOMP"]],
      ["NEO", ["NEO", "NEO3", "NEON3"]],
      ["ONT", ["ONT", "ONTOLOGY"]],
      ["BOB", ["BOB", "GOBOB"]],
      ["POKT", ["POKT", "POKTSHANNON"]],
      ["PROS", ["PROS", "PHAROS", "PHAROSMAINNE"]],
      ["STRAX", ["STRAX", "STRATISEVM"]],
      ["STX", ["STX", "STACKS"]],
      ["PEAQ", ["PEAQ", "PEAQEVM"]],
      ["MERL", ["MERL", "MERLBTC", "MERLIN"]],
      ["MTL", ["MTL", "MTLETH", "METALL2"]],
      ["STABLE", ["STABLE", "STABLEUSDT"]],
      ["MEGA", ["MEGA", "MEGAETH"]],
      ["CC", ["CANTON", "CANTONNETWOR", "CC"]],
      ["A", ["A", "VAULTA", "EOS"]],
      ["BABY", ["BABY", "BABYLON"]],
      ["FRAX", ["FRAX", "FRAXTAL"]],
      ["HPP", ["HPP", "HPPMAINET"]],
      ["RITUAL", ["RITUAL", "RITUALCHAIN"]],
      ["SCROLL", ["SCR"]],
    ];
    const m = {};
    for (const [canon, aliases] of groups) for (const a of aliases) m[a] = canon;
    return m;
  })();

  function normChain(raw) {
    const s = String(raw === null || raw === undefined ? "" : raw).toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!s) return null;
    if (Object.prototype.hasOwnProperty.call(NORM_CHAIN_MAP, s)) return NORM_CHAIN_MAP[s];
    return s.slice(0, 12);
  }

  function normTokName(s) {
    s = String(s === null || s === undefined ? "" : s).toLowerCase().replace(/\([^)]*\)/g, "");
    for (const w of ["token", "coin", "protocol", "network", "finance", "chain", "the", " "]) {
      s = s.split(w).join("");
    }
    return s.replace(/[^a-z0-9]/g, "");
  }

  function normTokWords(s) {
    s = String(s === null || s === undefined ? "" : s).toLowerCase().replace(/\([^)]*\)/g, " ");
    const words = s.match(/[a-z0-9]+/g) || [];
    const stop = new Set(["token", "coin", "protocol", "network", "finance", "chain", "the", "inc", "corp", "corporation", "plc", "etf", "dao", "ai"]);
    const out = new Set();
    for (const w of words) if (w.length >= 3 && !stop.has(w)) out.add(w);
    return out;
  }

  async function getTokenIdentities() {
    const now = Date.now() / 1000;
    if (now - IDENTITY_CACHE.ts < 3600 && IDENTITY_CACHE.contracts && (mapHasAny(IDENTITY_CACHE.contracts) || mapHasAny(IDENTITY_CACHE.names) || mapHasAny(IDENTITY_CACHE.cmc))) {
      return [IDENTITY_CACHE.contracts, IDENTITY_CACHE.names, IDENTITY_CACHE.cmc, IDENTITY_CACHE.chains];
    }
    const contracts = new Map();
    const names = new Map();
    const cmc = new Map();
    const chains = new Map();

    const addChain = (exKey, sym, rawChain, depOk, wdOk, conf) => {
      if (depOk === undefined) depOk = true;
      if (wdOk === undefined) wdOk = true;
      const nc = normChain(rawChain);
      if (!nc) return;
      const key = exKey + "|" + sym;
      let entry = chains.get(key);
      if (!entry) { entry = { dep: new Set(), wd: new Set(), conf: {} }; chains.set(key, entry); }
      if (depOk) entry.dep.add(nc);
      if (wdOk) entry.wd.add(nc);
      if (conf !== null && conf !== undefined) {
        const cv = parseInt(conf, 10);
        if (Number.isFinite(cv) && cv >= 0) entry.conf[nc] = cv;
      }
    };

    const loadUpbit = async () => {
      const arr = await httpJson("https://api.upbit.com/v1/market/all", 4000, false);
      for (const m of arr || []) {
        if (String(m.market || "").startsWith("KRW-")) names.set("upbit|" + m.market.split("-")[1], m.english_name || "");
      }
    };
    const loadBithumb = async () => {
      const arr = await httpJson("https://api.bithumb.com/v1/market/all", 4000, false);
      for (const m of arr || []) {
        if (String(m.market || "").startsWith("KRW-")) names.set("bithumb|" + m.market.split("-")[1], m.english_name || "");
      }
    };
    const loadBithumbChains = async () => {
      const j = await httpJson("https://api.bithumb.com/public/assetsstatus/multichain/ALL", 4000, false);
      for (const c of (j && j.data) || []) {
        const sym = String(c.currency || "").toUpperCase();
        if (sym && c.net_type) addChain("bithumb", sym, c.net_type, c.deposit_status === 1, c.withdrawal_status === 1);
      }
    };
    const loadKorbit = async () => {
      const j = await httpJson("https://api.korbit.co.kr/v2/currencies", 4000, false);
      for (const c of (j && j.data) || []) {
        const sym = String(c.name || "").toUpperCase();
        if (!sym) continue;
        if (c.fullName) names.set("korbit|" + sym, c.fullName);
        const cs = new Set();
        for (const ch of c.networkList || []) {
          const ca = cleanContract(ch.contractAddress);
          if (ca) cs.add(ca);
          addChain("korbit", sym, ch.name || ch.fullName, ch.depositStatus === "launched", ch.withdrawalStatus === "launched", ch.confirmationCount);
        }
        if (cs.size) contracts.set("korbit|" + sym, cs);
      }
    };
    const loadCoinone = async () => {
      const j = await httpJson("https://api.coinone.co.kr/public/v2/currencies", 4000, false);
      for (const c of (j && j.currencies) || []) {
        const sym = String(c.symbol || "").toUpperCase();
        names.set("coinone|" + sym, c.name || "");
        const dc = c.deposit_confirm_count;
        if (dc !== null && dc !== undefined) {
          const cv = parseInt(dc, 10);
          if (Number.isFinite(cv) && cv >= 0) {
            const key = "coinone|" + sym;
            let entry = chains.get(key);
            if (!entry) { entry = { dep: new Set(), wd: new Set(), conf: {} }; chains.set(key, entry); }
            entry.conf.DEFAULT = cv;
          }
        }
      }
    };
    const loadBitget = async () => {
      const j = await httpJson("https://api.bitget.com/api/v2/spot/public/coins", 4000, false);
      for (const c of (j && j.data) || []) {
        const sym = String(c.coin || "").toUpperCase();
        if (!sym) continue;
        const cs = new Set();
        for (const ch of c.chains || []) {
          const ca = cleanContract(ch.contractAddress);
          if (ca) cs.add(ca);
          addChain("bitget", sym, ch.chain, isTrueStr(ch.rechargeable), isTrueStr(ch.withdrawable), ch.depositConfirm);
        }
        if (cs.size) contracts.set("bitget|" + sym, cs);
      }
    };
    const loadGate = async () => {
      const arr = await httpJson("https://api.gateio.ws/api/v4/spot/currencies", 4000, false);
      for (const c of arr || []) {
        const sym = String(c.currency || "").toUpperCase();
        if (c.name) names.set("gateio|" + sym, c.name);
        const cs = new Set();
        for (const ch of c.chains || []) {
          const ca = cleanContract(ch.addr);
          if (ca) cs.add(ca);
          addChain("gateio", sym, ch.name, !ch.deposit_disabled, !ch.withdraw_disabled);
        }
        if (cs.size) contracts.set("gateio|" + sym, cs);
      }
    };
    const loadXt = async () => {
      const j = await httpJson("https://sapi.xt.com/v4/public/wallet/support/currency", 4000, false);
      for (const c of (j && j.result) || []) {
        const sym = String(c.currency || "").toUpperCase();
        if (!sym) continue;
        const cs = new Set();
        for (const ch of c.supportChains || []) {
          const ca = cleanContract(ch.contract);
          if (ca) cs.add(ca);
          addChain("xt", sym, ch.chain, ch.depositEnabled === undefined ? true : Boolean(ch.depositEnabled), ch.withdrawEnabled === undefined ? true : Boolean(ch.withdrawEnabled), ch.depositConfirmations);
        }
        if (cs.size) contracts.set("xt|" + sym, cs);
      }
    };
    const loadCmc = async (exKey, slug) => {
      for (const start of [1, 1001]) {
        const r = await httpJson("https://api.coinmarketcap.com/data-api/v3/exchange/market-pairs/latest?slug=" + slug + "&category=spot&start=" + start + "&limit=1000", 6000, false);
        const ps = ((r && r.data) || {}).marketPairs || [];
        for (const p of ps) {
          const mp = p.marketPair || "";
          if (mp.includes("/")) {
            const sym = mp.split("/")[0].toUpperCase();
            const cid = p.baseCurrencyId;
            const cname = p.baseCurrencyName;
            if (sym && cid) {
              const k = exKey + "|" + sym;
              let s = cmc.get(k);
              if (!s) { s = new Set(); cmc.set(k, s); }
              s.add(parseInt(cid, 10));
            }
            if (sym && cname && !names.has(exKey + "|" + sym)) names.set(exKey + "|" + sym, cname);
          }
        }
        if (ps.length < 1000) break;
      }
    };

    const tasks = [loadUpbit, loadBithumb, loadBithumbChains, loadKorbit, loadCoinone, loadBitget, loadGate, loadXt];
    for (const [k, slug] of Object.entries(CMC_SLUGS)) tasks.push(() => loadCmc(k, slug));
    await pmap(tasks, 20, (fn) => fn());

    IDENTITY_CACHE.ts = now;
    IDENTITY_CACHE.contracts = contracts;
    IDENTITY_CACHE.names = names;
    IDENTITY_CACHE.cmc = cmc;
    IDENTITY_CACHE.chains = chains;
    return [contracts, names, cmc, chains];
  }

  async function fetchCmcPlatforms(cid) {
    if (CMC_PLATFORM_CACHE.has(cid)) return CMC_PLATFORM_CACHE.get(cid);
    const cs = new Set();
    try {
      const r = await httpJson("https://api.coinmarketcap.com/data-api/v3/cryptocurrency/detail?id=" + cid, 3000, false);
      for (const pl of ((r && r.data) || {}).platforms || []) {
        const ca = cleanContract(pl.contractAddress);
        if (ca) cs.add(ca);
      }
    } catch (e) {}
    CMC_PLATFORM_CACHE.set(cid, cs);
    return cs;
  }

  async function computeBlockedPairs(sharedSyms) {
    const ids = await getTokenIdentities();
    const contracts = ids[0], names = ids[1], cmc = ids[2], chains = ids[3];
    const exKeys = Object.keys(EXCHANGES);
    const blocked = {};

    const needCids = new Set();
    for (const sym of sharedSyms) {
      const cidsWithNoC = new Set();
      let hasAnyC = false;
      for (const e of exKeys) {
        const cset = contracts.get(e + "|" + sym);
        if (cset && cset.size) hasAnyC = true;
        const idset = cmc.get(e + "|" + sym);
        if (!(cset && cset.size) && idset) for (const cid of idset) cidsWithNoC.add(cid);
      }
      if (hasAnyC) for (const cid of cidsWithNoC) needCids.add(cid);
    }
    const missing = [];
    for (const cid of needCids) if (!CMC_PLATFORM_CACHE.has(cid)) missing.push(cid);
    if (missing.length) await pmap(missing.slice(0, 40), 8, (cid) => fetchCmcPlatforms(cid));

    const krSet = new Set(["upbit", "bithumb", "coinone", "korbit"]);

    for (const sym of sharedSyms) {
      const sl = String(sym).toLowerCase().replace(/[^a-z0-9]/g, "");
      const effC = {};
      for (const e of exKeys) {
        const ov = EXCHANGE_CONTRACT_OVERRIDES[e + "|" + sym];
        effC[e] = new Set(ov ? ov : contracts.get(e + "|" + sym) || []);
      }
      for (const e of exKeys) {
        if (EXCHANGE_CONTRACT_OVERRIDES[e + "|" + sym]) continue;
        const idset = cmc.get(e + "|" + sym);
        if (!idset) continue;
        for (const cid of idset) {
          const pset = CMC_PLATFORM_CACHE.get(cid);
          if (pset) for (const c of pset) effC[e].add(c);
        }
      }
      // CMC ID 같은 거래소끼리 컨트랙트 전파 (오버라이드 제외)
      const byCid = new Map();
      for (const e of exKeys) {
        if (EXCHANGE_CONTRACT_OVERRIDES[e + "|" + sym]) continue;
        const idset = cmc.get(e + "|" + sym);
        if (!idset) continue;
        for (const cid of idset) {
          if (!byCid.has(cid)) byCid.set(cid, []);
          byCid.get(cid).push(e);
        }
      }
      for (const grp of byCid.values()) {
        const merged = new Set();
        for (const e of grp) for (const c of effC[e]) merged.add(c);
        if (merged.size) for (const e of grp) if (!effC[e].size) effC[e] = new Set(merged);
      }
      // 같은 토큰 이름끼리 컨트랙트 전파 (오버라이드 제외)
      const byName = new Map();
      for (const e of exKeys) {
        if (EXCHANGE_CONTRACT_OVERRIDES[e + "|" + sym]) continue;
        const raw = names.get(e + "|" + sym);
        const n = raw ? normTokName(raw) : "";
        if (n && n !== sl) {
          if (!byName.has(n)) byName.set(n, []);
          byName.get(n).push(e);
        }
      }
      for (const grp of byName.values()) {
        const merged = new Set();
        for (const e of grp) for (const c of effC[e]) merged.add(c);
        if (merged.size) for (const e of grp) if (!effC[e].size) effC[e] = new Set(merged);
      }

      const krKnown = new Set();
      for (const ke of ["bithumb", "korbit"]) {
        const kch = chains.get(ke + "|" + sym);
        if (kch) {
          for (const c of kch.dep) krKnown.add(c);
          for (const c of kch.wd) krKnown.add(c);
        }
      }

      const pairs = [];
      for (let i = 0; i < exKeys.length; i++) {
        for (let j = i + 1; j < exKeys.length; j++) {
          const e1 = exKeys[i], e2 = exKeys[j];
          const id1 = cmc.get(e1 + "|" + sym), id2 = cmc.get(e2 + "|" + sym);
          if (id1 && id1.size && id2 && id2.size && !setsIntersect(id1, id2)) { pairs.push(e1 + "|" + e2); continue; }
          const c1 = effC[e1], c2 = effC[e2];
          if (c1.size && c2.size && !setsIntersect(c1, c2)) { pairs.push(e1 + "|" + e2); continue; }
          if (krKnown.size) {
            const chE1 = chains.get(e1 + "|" + sym);
            const chE2 = chains.get(e2 + "|" + sym);
            const ch1Any = !!(chE1 && (chE1.dep.size || chE1.wd.size));
            const ch2Any = !!(chE2 && (chE2.dep.size || chE2.wd.size));
            const e1IsKrNochain = (e1 === "upbit" || e1 === "coinone") && !ch1Any;
            const e2IsKrNochain = (e2 === "upbit" || e2 === "coinone") && !ch2Any;
            if (e1IsKrNochain && !krSet.has(e2)) {
              const s2 = new Set();
              if (chE2) { for (const c of chE2.dep) s2.add(c); for (const c of chE2.wd) s2.add(c); }
              if (s2.size && !setsIntersect(krKnown, s2)) { pairs.push(e1 + "|" + e2); continue; }
            }
            if (e2IsKrNochain && !krSet.has(e1)) {
              const s1 = new Set();
              if (chE1) { for (const c of chE1.dep) s1.add(c); for (const c of chE1.wd) s1.add(c); }
              if (s1.size && !setsIntersect(krKnown, s1)) { pairs.push(e1 + "|" + e2); continue; }
            }
          }
          const raw1 = names.get(e1 + "|" + sym), raw2 = names.get(e2 + "|" + sym);
          if (raw1 && raw2) {
            const n1 = normTokName(raw1), n2 = normTokName(raw2);
            if (n1 && n2 && n1 !== sl && n2 !== sl) {
              const aliases = KNOWN_ALIASES[sym];
              const bothAlias = !!(aliases && aliases.has(n1) && aliases.has(n2));
              if (!bothAlias) {
                if (!n1.includes(n2) && !n2.includes(n1)) {
                  const w1 = normTokWords(raw1), w2 = normTokWords(raw2);
                  if (!setsIntersect(w1, w2)) pairs.push(e1 + "|" + e2);
                }
              }
            }
          }
        }
      }
      if (pairs.length) blocked[sym] = pairs;
    }
    return [blocked, chains];
  }

  // ---------- snapshot + cache ----------
  const SNAPSHOT_V = 13;
  const SNAP_STORAGE_KEY = "arb_snapshot_cache_v13";
  let cacheSnap = null; // {ts: ms, data}
  let inflightSnap = null;

  function readCache(maxAgeSec) {
    if (cacheSnap && cacheSnap.data && cacheSnap.data.v === SNAPSHOT_V && (Date.now() - cacheSnap.ts) < maxAgeSec * 1000) return cacheSnap.data;
    return null;
  }
  function writeCache(payload) {
    cacheSnap = { ts: Date.now(), data: payload };
    try { localStorage.setItem(SNAP_STORAGE_KEY, JSON.stringify({ ts: cacheSnap.ts, data: payload })); } catch (e) {}
  }
  function initCacheFromStorage() {
    try {
      const raw = localStorage.getItem(SNAP_STORAGE_KEY);
      if (raw) {
        const j = JSON.parse(raw);
        if (j && j.data && j.data.v === SNAPSHOT_V) cacheSnap = { ts: j.ts || 0, data: j.data };
      }
    } catch (e) {}
  }

  async function doFetchMarketSnapshot() {
    const fetchers = [
      ["upbit", getUpbit], ["bithumb", getBithumb], ["korbit", getKorbit], ["coinone", getCoinone],
      ["binance", getBinance], ["okx", getOkx], ["bitget", getBitget], ["gateio", getGateio],
      ["lbank", getLbank], ["bingx", getBingx], ["xt", getXt], ["fx", getFx],
    ];
    const raw = {};
    const errors = {};
    const results = await pmap(fetchers, 13, (f) => f[1]());
    fetchers.forEach((f, i) => {
      const r = results[i];
      if (r.ok) raw[f[0]] = r.value;
      else errors[f[0]] = errMsg(r.error);
    });
    let fx = 1340.0;
    if (raw.fx !== undefined) { fx = raw.fx; delete raw.fx; }
    if (!(typeof fx === "number" && Number.isFinite(fx) && fx > 0)) fx = 1340.0;

    const krSyms = new Set();
    for (const krEx of ["upbit", "bithumb", "korbit", "coinone"]) {
      for (const [sym, val] of Object.entries(raw[krEx] || {})) {
        if (val[2] >= 0.3) krSyms.add(sym);
      }
    }
    const symCounts = {};
    for (const d of Object.values(raw)) {
      for (const sym of Object.keys(d || {})) {
        if (krSyms.has(sym)) symCounts[sym] = (symCounts[sym] || 0) + 1;
      }
    }
    const sharedSyms = new Set(Object.keys(symCounts).filter((s) => symCounts[s] >= 2));
    const filtered = {};
    for (const [exName, d] of Object.entries(raw)) {
      filtered[exName] = filterObjKeys(d, sharedSyms);
    }
    const netHints = {};
    for (const sym of sharedSyms) netHints[sym] = inferNetworkHint(sym);

    const bp = await computeBlockedPairs(sharedSyms);
    const blockedPairs = bp[0], rawChains = bp[1];
    const exChains = {};
    for (const sym of sharedSyms) {
      const perEx = {};
      for (const exK of Object.keys(EXCHANGES)) {
        const ch = rawChains.get(exK + "|" + sym);
        if (ch && (ch.dep.size || ch.wd.size || Object.keys(ch.conf || {}).length)) {
          const item = { dep: Array.from(ch.dep).sort(), wd: Array.from(ch.wd).sort() };
          if (ch.conf && Object.keys(ch.conf).length) item.conf = Object.assign({}, ch.conf);
          perEx[exK] = item;
        }
      }
      if (Object.keys(perEx).length) exChains[sym] = perEx;
    }

    const snapshot = {
      v: SNAPSHOT_V,
      fx: round2(fx),
      markets: filtered,
      network_hints: netHints,
      blocked_pairs: blockedPairs,
      ex_chains: exChains,
      coin_count: sharedSyms.size,
      errors: errors,
    };
    if (Object.keys(filtered).length) writeCache(snapshot);
    return snapshot;
  }

  function fetchMarketSnapshot() {
    if (inflightSnap) return inflightSnap;
    inflightSnap = doFetchMarketSnapshot().finally(() => { inflightSnap = null; });
    return inflightSnap;
  }

  // ---------- API endpoints ----------
  async function apiLoad() {
    let cached = readCache(25);
    if (cached === null || cached.v !== SNAPSHOT_V) cached = await fetchMarketSnapshot();
    const mkts = cached.markets || {};
    const hints = cached.network_hints || NETWORK_HINTS;
    const blockedPairs = cached.blocked_pairs || {};
    const exChains = cached.ex_chains || {};
    const payload = {
      exchanges: EXCHANGES,
      network_hints: hints,
      blocked_pairs: blockedPairs,
      ex_chains: exChains,
      fx: cached.fx,
      markets: mkts,
      coin_count: cached.coin_count || 0,
      errors: cached.errors || {},
    };
    if (utf8Len(JSON.stringify(payload)) > 58000) {
      const scores = {};
      for (const exD of Object.values(mkts)) {
        for (const [sym, val] of Object.entries(exD)) scores[sym] = Math.max(scores[sym] || 0, val[2]);
      }
      const topSyms = new Set(Object.entries(scores).sort((a, b) => b[1] - a[1]).slice(0, 90).map((x) => x[0]));
      payload.markets = {};
      for (const [ex, d] of Object.entries(mkts)) payload.markets[ex] = filterObjKeys(d, topSyms);
      payload.network_hints = filterObjKeys(hints, topSyms);
      payload.ex_chains = filterObjKeys(exChains, topSyms);
      if (utf8Len(JSON.stringify(payload)) > 58000) payload.ex_chains = {};
    }
    return payload;
  }

  async function apiPrices() {
    const snap = await fetchMarketSnapshot();
    return {
      ok: true,
      fx: snap.fx,
      markets: snap.markets,
      network_hints: snap.network_hints || NETWORK_HINTS,
      blocked_pairs: snap.blocked_pairs || {},
      coin_count: snap.coin_count || 0,
      errors: snap.errors || {},
      fetched_at: hhmmss(),
    };
  }

  async function apiChains() {
    let cached = readCache(180);
    if (cached === null || cached.v !== SNAPSHOT_V) cached = await fetchMarketSnapshot();
    return { ok: true, ex_chains: cached.ex_chains || {} };
  }

  // symbol -> coinmarketcap id (for coin logo fallback)
  function apiIconMap() {
    const out = {};
    const cmc = IDENTITY_CACHE.cmc;
    if (cmc && typeof cmc.forEach === "function") {
      const order = ["upbit", "bithumb", "korbit", "coinone", "binance", "okx", "bitget", "gateio", "lbank", "bingx", "xt"];
      const votes = {};
      cmc.forEach((ids, key) => {
        const k = String(key);
        const i = k.indexOf("|");
        if (i < 0 || !ids) return;
        const ex = k.slice(0, i);
        const sym = k.slice(i + 1);
        if (!sym) return;
        const prio = order.indexOf(ex) >= 0 ? order.indexOf(ex) : 99;
        ids.forEach((id) => {
          const cid = parseInt(id, 10);
          if (!Number.isFinite(cid)) return;
          const k2 = sym + "|" + cid;
          const v = votes[k2] || { sym: sym, cid: cid, n: 0, p: 99 };
          v.n += 1;
          if (prio < v.p) v.p = prio;
          votes[k2] = v;
        });
      });
      const best = {};
      Object.keys(votes).forEach((k2) => {
        const v = votes[k2];
        const cur = best[v.sym];
        if (!cur || v.n > cur.n || (v.n === cur.n && (v.p < cur.p || (v.p === cur.p && v.cid < cur.cid)))) {
          best[v.sym] = v;
        }
      });
      Object.keys(best).forEach((sym) => { out[sym] = best[sym].cid; });
    }
    return { ok: true, map: out };
  }

  // ---------- orderbooks ----------
  async function fetchOneOrderbook(ex, sym) {
    const s = String(sym).toUpperCase();
    let asks = [], bids = [];
    const DEPTH = 30;
    if (ex === "upbit") {
      const j = await httpJson("https://api.upbit.com/v1/orderbook?markets=KRW-" + s, 5000, true);
      const units = (((j && j[0]) || {}).orderbook_units || []).slice(0, DEPTH);
      asks = units.map((u) => [toNum(u.ask_price), toNum(u.ask_size)]);
      bids = units.map((u) => [toNum(u.bid_price), toNum(u.bid_size)]);
    } else if (ex === "bithumb") {
      const j = await httpJson("https://api.bithumb.com/public/orderbook/" + s + "_KRW?count=" + DEPTH, 5000, true);
      const d = (j && j.data) || {};
      asks = (d.asks || []).slice(0, DEPTH).map((x) => [toNum(x.price), toNum(x.quantity)]);
      bids = (d.bids || []).slice(0, DEPTH).map((x) => [toNum(x.price), toNum(x.quantity)]);
    } else if (ex === "korbit") {
      const j = await httpJson("https://api.korbit.co.kr/v2/orderbook?symbol=" + s.toLowerCase() + "_krw", 5000, true);
      const d = (j && j.data) || {};
      asks = (d.asks || []).slice(0, DEPTH).map((x) => [toNum(x.price), toNum(x.qty)]);
      bids = (d.bids || []).slice(0, DEPTH).map((x) => [toNum(x.price), toNum(x.qty)]);
    } else if (ex === "coinone") {
      const j = await httpJson("https://api.coinone.co.kr/public/v2/orderbook/KRW/" + s + "?size=15", 5000, true);
      const d = j || {};
      asks = (d.asks || []).slice(0, DEPTH).map((x) => [toNum(x.price), toNum(x.qty)]);
      bids = (d.bids || []).slice(0, DEPTH).map((x) => [toNum(x.price), toNum(x.qty)]);
    } else if (ex === "binance") {
      const j = await httpJson("https://data-api.binance.vision/api/v3/depth?symbol=" + s + "USDT&limit=50", 5000, true);
      const d = j || {};
      asks = (d.asks || []).slice(0, DEPTH).map((x) => [toNum(x[0]), toNum(x[1])]);
      bids = (d.bids || []).slice(0, DEPTH).map((x) => [toNum(x[0]), toNum(x[1])]);
    } else if (ex === "okx") {
      const j = await httpJson("https://www.okx.com/api/v5/market/books?instId=" + s + "-USDT&sz=" + DEPTH, 5000, true);
      const d = ((j && j.data) || [{}])[0] || {};
      asks = (d.asks || []).slice(0, DEPTH).map((x) => [toNum(x[0]), toNum(x[1])]);
      bids = (d.bids || []).slice(0, DEPTH).map((x) => [toNum(x[0]), toNum(x[1])]);
    } else if (ex === "bitget") {
      const j = await httpJson("https://api.bitget.com/api/v2/spot/market/orderbook?symbol=" + s + "USDT&type=step0&limit=50", 5000, true);
      const d = (j && j.data) || {};
      asks = (d.asks || []).slice(0, DEPTH).map((x) => [toNum(x[0]), toNum(x[1])]);
      bids = (d.bids || []).slice(0, DEPTH).map((x) => [toNum(x[0]), toNum(x[1])]);
    } else if (ex === "gateio") {
      const j = await httpJson("https://api.gateio.ws/api/v4/spot/order_book?currency_pair=" + s + "_USDT&limit=" + DEPTH, 5000, true);
      const d = j || {};
      asks = (d.asks || []).slice(0, DEPTH).map((x) => [toNum(x[0]), toNum(x[1])]);
      bids = (d.bids || []).slice(0, DEPTH).map((x) => [toNum(x[0]), toNum(x[1])]);
    } else if (ex === "lbank") {
      const j = await httpJson("https://api.lbkex.com/v2/depth.do?symbol=" + s.toLowerCase() + "_usdt&size=" + DEPTH, 5000, true);
      const d = (j && j.data) || {};
      asks = (d.asks || []).slice(0, DEPTH).map((x) => [toNum(x[0]), toNum(x[1])]);
      bids = (d.bids || []).slice(0, DEPTH).map((x) => [toNum(x[0]), toNum(x[1])]);
    } else if (ex === "bingx") {
      const j = await httpJson("https://open-api.bingx.com/openApi/spot/v1/market/depth?symbol=" + s + "-USDT&limit=" + DEPTH, 5000, true);
      const d = (j && j.data) || {};
      asks = (d.asks || []).slice(0, DEPTH).map((x) => [toNum(x[0]), toNum(x[1])]);
      bids = (d.bids || []).slice(0, DEPTH).map((x) => [toNum(x[0]), toNum(x[1])]);
    } else if (ex === "xt") {
      const j = await httpJson("https://sapi.xt.com/v4/public/depth?symbol=" + s.toLowerCase() + "_usdt&limit=" + DEPTH, 5000, true);
      const d = (j && j.result) || {};
      asks = (d.asks || []).slice(0, DEPTH).map((x) => [toNum(x[0]), toNum(x[1])]);
      bids = (d.bids || []).slice(0, DEPTH).map((x) => [toNum(x[0]), toNum(x[1])]);
    }
    asks.sort((a, b) => a[0] - b[0]);
    bids.sort((a, b) => b[0] - a[0]);
    return { asks: asks, bids: bids };
  }

  const OB_CACHE = new Map(); // "ex|sym" -> {ts, data}

  function fetchOneOrderbookCached(ex, sym, maxAgeMs) {
    if (maxAgeMs === undefined) maxAgeMs = 8000;
    const key = ex + "|" + sym;
    const now = Date.now();
    const hit = OB_CACHE.get(key);
    if (hit && now - hit.ts < maxAgeMs) return Promise.resolve(hit.data);
    return fetchOneOrderbook(ex, sym).then((data) => {
      OB_CACHE.set(key, { ts: now, data: data });
      return data;
    });
  }

  async function apiOrderbook(pathParams) {
    const sym = String(pathParams.get("sym") || "").trim().toUpperCase();
    const buyEx = String(pathParams.get("buy") || "").trim().toLowerCase();
    const sellEx = String(pathParams.get("sell") || "").trim().toLowerCase();
    if (!sym || !EXCHANGES[buyEx] || !EXCHANGES[sellEx]) return { __status: 400, __body: { ok: false, error: "invalid params" } };
    const res = {};
    const errors = {};
    const [b, s] = await Promise.allSettled([fetchOneOrderbook(buyEx, sym), fetchOneOrderbook(sellEx, sym)]);
    if (b.status === "fulfilled") res.buy = b.value;
    else { res.buy = { asks: [], bids: [] }; errors.buy = errMsg(b.reason); }
    if (s.status === "fulfilled") res.sell = s.value;
    else { res.sell = { asks: [], bids: [] }; errors.sell = errMsg(s.reason); }
    return { ok: true, sym: sym, buy_ex: buyEx, sell_ex: sellEx, buy: res.buy, sell: res.sell, errors: errors, fetched_at: hhmmss() };
  }

  async function apiDepthBatch(body) {
    const pairs = ((body && body.pairs) || []).slice(0, 24);
    const needed = new Map();
    const validPairs = [];
    for (const p of pairs) {
      const sym = String((p && p.sym) || "").trim().toUpperCase();
      const buyEx = String((p && p.buy) || "").trim().toLowerCase();
      const sellEx = String((p && p.sell) || "").trim().toLowerCase();
      if (sym && EXCHANGES[buyEx] && EXCHANGES[sellEx]) {
        validPairs.push([sym, buyEx, sellEx]);
        needed.set(buyEx + "|" + sym, [buyEx, sym]);
        needed.set(sellEx + "|" + sym, [sellEx, sym]);
      }
    }
    const fetched = new Map();
    if (needed.size) {
      const entries = Array.from(needed.entries());
      await pmap(entries, 12, async (entry) => {
        const k = entry[0];
        const ex = entry[1][0];
        const sym = entry[1][1];
        const p = fetchOneOrderbookCached(ex, sym);
        p.catch(() => {});
        let timer = null;
        try {
          const data = await Promise.race([
            p,
            new Promise((_, rej) => { timer = setTimeout(() => rej(new Error("timeout")), 4000); }),
          ]);
          fetched.set(k, data);
        } catch (e) {
          fetched.set(k, { asks: [], bids: [] });
        } finally {
          if (timer) clearTimeout(timer);
        }
      });
    }
    const books = {};
    for (const [sym, buyEx, sellEx] of validPairs) {
      books[sym + "|" + buyEx + "|" + sellEx] = {
        buy: fetched.get(buyEx + "|" + sym) || { asks: [], bids: [] },
        sell: fetched.get(sellEx + "|" + sym) || { asks: [], bids: [] },
      };
    }
    return { ok: true, books: books };
  }

  // ---------- 30k+ records (sqlite -> localStorage) ----------
  const LOGS_KEY = "arb_logs_30k";
  const LOGS_SEQ_KEY = "arb_logs_30k_seq";
  let logsMem = null;
  let logSeq = 0;

  function loadLogs() {
    if (logsMem) return logsMem;
    try {
      const j = JSON.parse(localStorage.getItem(LOGS_KEY) || "[]");
      logsMem = Array.isArray(j) ? j : [];
    } catch (e) { logsMem = []; }
    try { logSeq = Number(localStorage.getItem(LOGS_SEQ_KEY) || "0") || 0; } catch (e) { logSeq = 0; }
    for (const r of logsMem) if (Number(r.id) > logSeq) logSeq = Number(r.id);
    return logsMem;
  }
  function saveLogs() {
    try { localStorage.setItem(LOGS_KEY, JSON.stringify(logsMem || [])); } catch (e) {}
    try { localStorage.setItem(LOGS_SEQ_KEY, String(logSeq)); } catch (e) {}
  }

  function apiLogs30k() {
    const rows = loadLogs().slice().sort((a, b) => b.ts - a.ts).slice(0, 100);
    const cachedSnap = readCache(3600) || {};
    const bpMap = cachedSnap.blocked_pairs || {};
    const filtered = [];
    const badIds = new Set();
    for (const d of rows) {
      const bp = bpMap[d.sym] || [];
      if (bp.includes(d.buy_ex + "|" + d.sell_ex) || bp.includes(d.sell_ex + "|" + d.buy_ex)) badIds.add(d.id);
      else filtered.push(d);
    }
    if (badIds.size) {
      logsMem = loadLogs().filter((x) => !badIds.has(x.id));
      saveLogs();
    }
    return { ok: true, logs: filtered };
  }

  function apiLog30k(body) {
    const items = (body && body.items) || [];
    if (!items.length) return { ok: true, saved: 0 };
    const cachedSnap = readCache(3600) || {};
    const bpMap = cachedSnap.blocked_pairs || {};
    const logs = loadLogs();
    const nowTs = Date.now() / 1000;
    const nowStr = fmtSeenAt(new Date());
    let saved = 0;
    for (const it of items.slice(0, 20)) {
      const sym = String((it && it.sym) || "").trim().toUpperCase();
      const buyEx = String((it && it.buy_ex) || "").trim().toLowerCase();
      const sellEx = String((it && it.sell_ex) || "").trim().toLowerCase();
      const netProfit = Math.trunc(Number((it && it.net_profit_krw) || 0) || 0);
      if (!sym || !EXCHANGES[buyEx] || !EXCHANGES[sellEx] || netProfit < 30000) continue;
      const bp = bpMap[sym] || [];
      if (bp.includes(buyEx + "|" + sellEx) || bp.includes(sellEx + "|" + buyEx)) continue;
      const pairKey = sym + "|" + buyEx + "|" + sellEx;
      let prev = null;
      for (const r of logs) {
        if (r.pair_key === pairKey && (!prev || r.ts > prev.ts)) prev = r;
      }
      if (prev && (nowTs - prev.ts) < 600) {
        if (netProfit > prev.net_profit_krw) {
          prev.amount_krw = Math.trunc(Number(it.amount_krw) || 0);
          prev.buy_krw = Math.trunc(Number(it.buy_krw) || 0);
          prev.sell_krw = Math.trunc(Number(it.sell_krw) || 0);
          prev.qty = Number(it.qty) || 0;
          prev.net_profit_krw = netProfit;
          prev.net_roi_pct = Number(it.net_roi_pct) || 0;
          prev.seen_at = nowStr;
          prev.ts = nowTs;
          saved++;
        }
      } else {
        logSeq++;
        logs.push({
          id: logSeq,
          pair_key: pairKey,
          sym: sym,
          buy_ex: buyEx,
          sell_ex: sellEx,
          amount_krw: Math.trunc(Number(it.amount_krw) || 0),
          buy_krw: Math.trunc(Number(it.buy_krw) || 0),
          sell_krw: Math.trunc(Number(it.sell_krw) || 0),
          qty: Number(it.qty) || 0,
          net_profit_krw: netProfit,
          net_roi_pct: Number(it.net_roi_pct) || 0,
          seen_at: nowStr,
          ts: nowTs,
        });
        saved++;
      }
    }
    logs.sort((a, b) => b.ts - a.ts);
    if (logs.length > 100) logs.length = 100;
    logsMem = logs;
    saveLogs();
    return { ok: true, saved: saved, total: logs.length };
  }

  function apiLogsClear() {
    loadLogs();
    logsMem = [];
    saveLogs();
    return { ok: true };
  }

  function apiLogsDelete(body) {
    let logId = 0;
    try { logId = Math.trunc(Number((body && body.id) || 0) || 0); } catch (e) { logId = 0; }
    if (logId <= 0) return { __status: 400, __body: { ok: false, error: "invalid id" } };
    logsMem = loadLogs().filter((x) => Number(x.id) !== logId);
    saveLogs();
    return { ok: true };
  }

  // ---------- local fetch router (index.html 의 fetch("api/..") 를 앱 내부에서 처리) ----------
  function parseLocalUrl(url) {
    let u = String(url);
    const hi = u.indexOf("#");
    if (hi >= 0) u = u.slice(0, hi);
    let query = "";
    const qi = u.indexOf("?");
    if (qi >= 0) { query = u.slice(qi + 1); u = u.slice(0, qi); }
    const path = u.replace(/^https?:\/\/[^/]+/i, "").replace(/^\/+/, "");
    const params = new Map();
    for (const part of query.split("&")) {
      if (!part) continue;
      const i = part.indexOf("=");
      const k = i >= 0 ? part.slice(0, i) : part;
      const v = i >= 0 ? part.slice(i + 1) : "";
      let dk, dv;
      try { dk = decodeURIComponent(k.replace(/\+/g, " ")); dv = decodeURIComponent(v.replace(/\+/g, " ")); } catch (e) { dk = k; dv = v; }
      params.set(dk, dv);
    }
    return { path: path, params: params };
  }

  function makeResponse(status, payload) {
    const text = JSON.stringify(payload);
    return {
      ok: status >= 200 && status < 300,
      status: status,
      json: function () { return Promise.resolve(JSON.parse(text)); },
      text: function () { return Promise.resolve(text); },
    };
  }

  async function handleLocalApi(url, init) {
    const parsed = parseLocalUrl(url);
    const path = parsed.path;
    const method = String((init && init.method) || "GET").toUpperCase();
    let body = null;
    if (init && init.body) {
      try { body = typeof init.body === "string" ? JSON.parse(init.body) : init.body; } catch (e) { body = null; }
    }
    let data;
    if (path === "api/load") data = await apiLoad();
    else if (path === "api/prices") data = await apiPrices();
    else if (path === "api/chains") data = await apiChains();
    else if (path === "api/icon_map") data = apiIconMap();
    else if (path === "api/orderbook") data = await apiOrderbook(parsed.params);
    else if (path === "api/depth_batch") data = await apiDepthBatch(body);
    else if (path === "api/logs_30k") data = apiLogs30k();
    else if (path === "api/log_30k") data = apiLog30k(body);
    else if (path === "api/logs_30k_clear") data = apiLogsClear();
    else if (path === "api/logs_30k_delete") data = apiLogsDelete(body);
    else return makeResponse(404, { ok: false, error: "not found" });
    if (data && data.__status) return makeResponse(data.__status, data.__body);
    return makeResponse(200, data);
  }

  const nativeFetch = typeof window !== "undefined" && window.fetch ? window.fetch.bind(window) : null;

  window.fetch = function (input, init) {
    const url = typeof input === "string" ? input : (input && input.url ? input.url : String(input));
    if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) {
      return handleLocalApi(url, init);
    }
    if (nativeFetch) return nativeFetch(input, init);
    return Promise.reject(new Error("fetch unavailable"));
  };

  // index.html 이 첫 렌더링에 쓰는 거래소 메타(정적) — 시세는 api/prices 로 갱신된다.
  window.initialData = {
    exchanges: EXCHANGES,
    network_hints: {},
    blocked_pairs: {},
    ex_chains: {},
    fx: 1340,
    markets: {},
    coin_count: 0,
    errors: {},
  };

  initCacheFromStorage();

  window.__arbBackend = {
    EXCHANGES: EXCHANGES,
    NETWORK_HINTS: NETWORK_HINTS,
    apiLoad: apiLoad,
    apiPrices: apiPrices,
    apiChains: apiChains,
    apiIconMap: apiIconMap,
    apiOrderbook: apiOrderbook,
    apiDepthBatch: apiDepthBatch,
    apiLogs30k: apiLogs30k,
    apiLog30k: apiLog30k,
    apiLogsClear: apiLogsClear,
    apiLogsDelete: apiLogsDelete,
    fetchOneOrderbook: fetchOneOrderbook,
    readCache: readCache,
    clearMemoryCache: function () { cacheSnap = null; inflightSnap = null; OB_CACHE.clear(); IDENTITY_CACHE.ts = 0; },
  };
})();
