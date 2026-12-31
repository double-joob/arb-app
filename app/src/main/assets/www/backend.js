/* 트래블룰 아비트라지 — 안드로이드 앱 내장 백엔드 (Flask app.py 포팅)
 * 거래소 공개 시세·오더북·입출금/네트워크 API 만 사용한다. (개인 키/시크릿 없음)
 * 모든 HTTP 요청은 네이티브 AndroidHttp 브리지(OkHttp)를 통해 CORS 없이 수행한다.
 *
 * 2026-12-31 갱신: 고팍스(방향별 호가·호가 스캔 캐시), 해외↔해외 USDT 표시용 원본 필드,
 * 해외 전용 알트 스캔(/api/global_only_arbs, 주식·ETF 토큰 132종 제외), 김프 코인대여 배지
 * (/api/lending_coins, 6시간 캐시·정적 폴백), 기록 6시간 자동 삭제·즐겨찾기 고정(/api/log_pin),
 * depth_batch 40쌍·우선순위·5초 마감.
 */
(function () {
  "use strict";

  const EXCHANGES = {
    upbit: {
      name: "업비트", region: "KR", currency: "KRW", fee_pct: 0.05,
      travel_rule: "VerifyVASP", dw_check: "api",
      peers: ["bithumb", "korbit", "coinone", "gopax", "binance", "okx", "bitget", "gateio", "lbank"],
    },
    bithumb: {
      name: "빗썸", region: "KR", currency: "KRW", fee_pct: 0.04,
      travel_rule: "CODE", dw_check: "api",
      peers: ["upbit", "korbit", "coinone", "gopax", "binance", "okx", "bitget", "gateio", "lbank"],
    },
    korbit: {
      name: "코빗", region: "KR", currency: "KRW", fee_pct: 0.07,
      travel_rule: "CODE", dw_check: "api",
      peers: ["upbit", "bithumb", "coinone", "gopax", "binance", "okx", "bitget", "gateio", "lbank"],
    },
    coinone: {
      name: "코인원", region: "KR", currency: "KRW", fee_pct: 0.20,
      travel_rule: "CODE", dw_check: "api",
      peers: ["upbit", "bithumb", "korbit", "gopax", "binance", "okx", "bitget", "gateio", "lbank"],
    },
    gopax: {
      name: "고팍스", region: "KR", currency: "KRW", fee_pct: 0.20,
      travel_rule: "VerifyVASP", dw_check: "notice",
      peers: ["upbit", "bithumb", "korbit", "coinone", "binance", "okx", "bitget", "gateio"],
      verified_dw: false,
    },
    binance: { name: "바이낸스", region: "GLOBAL", currency: "USDT", fee_pct: 0.10, travel_rule: "트래블룰 연동", verified_dw: false, dw_check: "notice" },
    okx: { name: "OKX", region: "GLOBAL", currency: "USDT", fee_pct: 0.10, travel_rule: "CODE / 계정주확인", verified_dw: false, dw_check: "notice" },
    bitget: { name: "비트겟", region: "GLOBAL", currency: "USDT", fee_pct: 0.10, travel_rule: "CODE / 계정주확인", verified_dw: true, dw_check: "api" },
    gateio: { name: "게이트", region: "GLOBAL", currency: "USDT", fee_pct: 0.10, travel_rule: "CODE / 계정주확인", verified_dw: true, dw_check: "api" },
    lbank: { name: "엘뱅크", region: "GLOBAL", currency: "USDT", fee_pct: 0.10, travel_rule: "CODE(빗썸·코빗) / 업비트 100만 미만", verified_dw: false, dw_check: "asset" },
    bingx: { name: "빙엑스", region: "GLOBAL", currency: "USDT", fee_pct: 0.10, travel_rule: "비연동 해외", verified_dw: false, dw_check: "none", extra: true },
    xt: { name: "XT", region: "GLOBAL", currency: "USDT", fee_pct: 0.20, travel_rule: "비연동 해외", verified_dw: true, dw_check: "api", extra: true },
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
  const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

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
  function fmtStamp(d) { d = d || new Date(); return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) + " " + pad2(d.getHours()) + ":" + pad2(d.getMinutes()); }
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
  function readJsonLS(key) {
    try {
      const raw = localStorage.getItem(key);
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    return null;
  }
  function writeJsonLS(key, obj) {
    try { localStorage.setItem(key, JSON.stringify(obj)); } catch (e) {}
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

  // 메서드·헤더·본문 지원 (POST: 코빗 렌딩, 헤더: 빗썸·코인원 렌딩 등)
  function httpReqEx(method, url, headers, body, timeoutMs) {
    timeoutMs = timeoutMs || 6000;
    if (typeof window !== "undefined" && window.__arbTestHttpEx) {
      return Promise.resolve().then(() => window.__arbTestHttpEx(method, url, headers, body, timeoutMs));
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
        if (!window.AndroidHttp || typeof window.AndroidHttp.requestEx !== "function") throw new Error("native http bridge (ex) missing");
        window.AndroidHttp.requestEx(id, String(method || "GET"), String(url), JSON.stringify(headers || {}), body === null || body === undefined ? "" : String(body), timeoutMs);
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
  async function httpJsonEx(method, url, headers, body, timeoutMs, raiseOnHttp) {
    const res = await httpReqEx(method, url, headers, body, timeoutMs);
    if (raiseOnHttp && res.status >= 400) throw new Error("HTTP " + res.status);
    return JSON.parse(res.text);
  }
  async function httpSoftJsonEx(method, url, headers, body, timeoutMs) {
    try {
      const res = await httpReqEx(method, url, headers, body, timeoutMs);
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

  // ---------- 고팍스 (활성 KRW 쌍 /book 스캔 + 메타·호가 캐시) ----------
  const GOPAX_META_TTL = 300;
  const GOPAX_BOOK_CACHE_TTL = 15;
  const GOPAX_BOOK_SCAN_WORKERS = 2;
  const GOPAX_BOOK_SCAN_BUDGET = 1.2;
  const GOPAX_BOOK_SCAN_COLD_BUDGET = 2.0;
  const GOPAX_BOOK_SCAN_TIMEOUT = 1.2;
  const GOPAX_BOOK_MAX_AGE = 600;
  const GOPAX_META_KEY = "arb_gopax_meta_v1";
  const GOPAX_BOOK_KEY = "arb_gopax_book_v1";

  async function fetchGopaxMeta() {
    const [rt, rs, ra] = await Promise.allSettled([
      httpJson("https://api.gopax.co.kr/trading-pairs", 5000, true),
      httpSoftJson("https://api.gopax.co.kr/trading-pairs/stats", 5000),
      httpSoftJson("https://api.gopax.co.kr/assets", 4000),
    ]);
    if (rt.status === "rejected") throw rt.reason;
    const vol_map = {};
    const sJson = rs.status === "fulfilled" ? rs.value : null;
    if (Array.isArray(sJson)) {
      for (const x of sJson) {
        const nm = String((x && x.name) || "").toUpperCase();
        if (!nm.endsWith("-KRW")) continue;
        const sym = nm.slice(0, -4);
        const p = toNum(x.close);
        const bv = toNum(x.volume);
        if (p > 0 && bv > 0) vol_map[sym] = round2((bv * p) / 1e8);
      }
    }
    const fee_map = {};
    const net_map = {};
    const aJson = ra.status === "fulfilled" ? ra.value : null;
    if (Array.isArray(aJson)) {
      for (const a of aJson) {
        const cur = String((a && a.id) || "").toUpperCase();
        if (!cur) continue;
        if (a.withdrawalFee !== null && a.withdrawalFee !== undefined && a.withdrawalFee !== "") {
          const fv = Number(a.withdrawalFee);
          if (Number.isFinite(fv)) fee_map[cur] = fv;
        }
        if (a.networkName) (net_map[cur] = net_map[cur] || []).push(a.networkName);
      }
    }
    const krw_syms = [];
    for (const x of rt.value || []) {
      if (String((x && x.quoteAsset) || "").toUpperCase() !== "KRW") continue;
      const sym = String((x && x.baseAsset) || "").toUpperCase();
      if (sym && !krw_syms.includes(sym)) krw_syms.push(sym);
    }
    return { krw: krw_syms, vol: vol_map, fee: fee_map, net: net_map };
  }

  async function gopaxScanBooks(syms, budget) {
    const out = {};
    if (!syms || !syms.length) return out;
    if (budget === undefined) budget = GOPAX_BOOK_SCAN_BUDGET;
    const deadline = Date.now() + budget * 1000;
    const one = async (sym) => {
      for (let attempt = 0; attempt < 2; attempt++) {
        if (Date.now() >= deadline) return null;
        try {
          const res = await httpText("https://api.gopax.co.kr/trading-pairs/" + encodeURIComponent(sym) + "-KRW/book", GOPAX_BOOK_SCAN_TIMEOUT * 1000);
          if (res.status === 429) { await sleep(250); continue; }
          if (res.status >= 400) return null;
          const d = JSON.parse(res.text) || {};
          const asks = [];
          const bids = [];
          for (const x of d.ask || []) {
            if (!Array.isArray(x) || x.length < 3) continue;
            const p = toNum(x[1]), q = toNum(x[2]);
            if (p > 0 && q > 0) asks.push(p);
          }
          for (const x of d.bid || []) {
            if (!Array.isArray(x) || x.length < 3) continue;
            const p = toNum(x[1]), q = toNum(x[2]);
            if (p > 0 && q > 0) bids.push(p);
          }
          return [asks.length ? Math.min.apply(null, asks) : 0, bids.length ? Math.max.apply(null, bids) : 0];
        } catch (e) {
          if (Date.now() >= deadline) return null;
          await sleep(150);
        }
      }
      return null;
    };
    const results = await pmap(syms, GOPAX_BOOK_SCAN_WORKERS, async (sym) => {
      if (Date.now() >= deadline) return null;
      try { return await one(sym); } catch (e) { return null; }
    });
    syms.forEach((sym, i) => {
      const r = results[i];
      if (r && r.ok && r.value !== null && r.value !== undefined) out[sym] = r.value;
    });
    return out;
  }

  async function getGopax() {
    const now = Date.now() / 1000;
    const metaCache = readJsonLS(GOPAX_META_KEY);
    let meta = metaCache && metaCache.data ? metaCache.data : null;
    const metaTs = metaCache && metaCache.ts ? Number(metaCache.ts) : 0;
    if (!meta || (now - metaTs) >= GOPAX_META_TTL) {
      try {
        const fresh = await fetchGopaxMeta();
        writeJsonLS(GOPAX_META_KEY, { ts: now, data: fresh });
        meta = fresh;
      } catch (e) {
        if (!meta) throw e;
      }
    }
    for (const [sym, nets] of Object.entries(meta.net || {})) {
      const arr = CHAIN_CACHE[sym] = CHAIN_CACHE[sym] || [];
      for (const n of nets || []) arr.push(n);
    }
    const krw_syms = meta.krw || [];
    const vol_map = meta.vol || {};
    const fee_map = meta.fee || {};

    const bc = readJsonLS(GOPAX_BOOK_KEY);
    const cache = (bc && bc.data && bc.data.books) ? bc.data : { books: {}, at: {} };
    const books = cache.books || (cache.books = {});
    const at = cache.at || (cache.at = {});
    const krwSet = new Set(krw_syms);
    for (const k of Object.keys(books)) if (!krwSet.has(k)) { delete books[k]; delete at[k]; }
    const now2 = Date.now() / 1000;
    const stale = krw_syms.filter((s) => (now2 - Number(at[s] || 0)) >= GOPAX_BOOK_CACHE_TTL);
    if (stale.length) {
      stale.sort((a, b) => Number(at[a] || 0) - Number(at[b] || 0));
      const validNow = krw_syms.filter((s) => (now2 - Number(at[s] || 0)) <= GOPAX_BOOK_MAX_AGE).length;
      const budget = validNow * 2 < krw_syms.length ? GOPAX_BOOK_SCAN_COLD_BUDGET : GOPAX_BOOK_SCAN_BUDGET;
      const scanned = await gopaxScanBooks(stale, budget);
      const doneAt = Date.now() / 1000;
      let any = false;
      for (const [sym, val] of Object.entries(scanned)) { books[sym] = val; at[sym] = doneAt; any = true; }
      if (any) writeJsonLS(GOPAX_BOOK_KEY, { ts: doneAt, data: { books, at } });
    }
    // 공지 기반 입출금 중단·재개 상태(실시간 지갑 API가 아니라 보조 필터, 7분 캐시)
    const dw = await fetchGopaxDwFromNotices();
    const dwStates = dw.states || {};
    const dwBase = dw.base || [1, 1];

    const out = {};
    const now3 = Date.now() / 1000;
    for (const sym of krw_syms) {
      const bk = books[sym];
      if (!bk || bk.length < 2) continue;
      if ((now3 - Number(at[sym] || 0)) > GOPAX_BOOK_MAX_AGE) continue;
      const ask = toNum(bk[0]);
      const bid = toNum(bk[1]);
      if (ask <= 0 && bid <= 0) continue;
      const vol = toNum(vol_map[sym] || 0);
      const st = dwStates[sym] || dwBase;
      let depOk = parseInt(st[0], 10), wdOk = parseInt(st[1], 10);
      if (!Number.isFinite(depOk)) depOk = 1;
      if (!Number.isFinite(wdOk)) wdOk = 1;
      const row = [ask, bid, vol, depOk, wdOk];
      if (fee_map[sym] !== undefined) row.push(fee_map[sym]);
      out[sym] = row;
    }
    return out;
  }

  async function getOkx() {
    const j = await httpJson("https://www.okx.com/api/v5/market/tickers?instType=SPOT", 5000, true);
    // 공지 기반 입출금 중단(마이그레이션 등) 보조 필터, 7분 캐시
    const dw = await fetchOkxDwFromNotices();
    const dwStates = dw.states || {};
    const dwBase = dw.base || [1, 1];
    const ust = dwStates.USDT || dwBase;
    let ustD = parseInt(ust[0], 10), ustW = parseInt(ust[1], 10);
    if (!Number.isFinite(ustD)) ustD = 1;
    if (!Number.isFinite(ustW)) ustW = 1;
    const out = { USDT: [1.0, 1.0, 99999.0, ustD, ustW] };
    for (const x of (j && j.data) || []) {
      const inst = x.instId || "";
      if (!inst.endsWith("-USDT")) continue;
      const sym = inst.split("-USDT").join("").toUpperCase();
      const p = toNum(x.last);
      const ask = toNum(firstTruthy(x.askPx, p, 0));
      const bid = toNum(firstTruthy(x.bidPx, p, 0));
      const v = toNum(x.volCcy24h);
      if (ask > 0 && bid > 0) {
        const st = dwStates[sym] || dwBase;
        let d = parseInt(st[0], 10), w = parseInt(st[1], 10);
        if (!Number.isFinite(d)) d = 1;
        if (!Number.isFinite(w)) w = 1;
        out[sym] = [ask, bid, round2(v / 1e5), d, w];
      }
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
      httpSoftJson("https://api.lbkex.com/v2/withdrawConfigs.do?_=" + Date.now(), 4000),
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
    // 공지 기반 입출금 중단(지갑 점검·네트워크 업그레이드 진행 중인 건만) 보조 필터, 7분 캐시
    const dw = await fetchBinanceDwFromNotices();
    const dwStates = dw.states || {};
    const dwBase = dw.base || [1, 1];
    const ust = dwStates.USDT || dwBase;
    let ustD = parseInt(ust[0], 10), ustW = parseInt(ust[1], 10);
    if (!Number.isFinite(ustD)) ustD = 1;
    if (!Number.isFinite(ustW)) ustW = 1;
    const out = { USDT: [1.0, 1.0, 99999.0, ustD, ustW] };
    for (const x of br.value || []) {
      const s = x.symbol || "";
      if (!s.endsWith("USDT")) continue;
      const sym = s.slice(0, -4).toUpperCase();
      const ask = toNum(x.askPrice);
      const bid = toNum(x.bidPrice);
      const v = volMap[s] !== undefined ? volMap[s] : 0;
      if (ask > 0 && bid > 0) {
        const st = dwStates[sym] || dwBase;
        let d = parseInt(st[0], 10), w = parseInt(st[1], 10);
        if (!Number.isFinite(d)) d = 1;
        if (!Number.isFinite(w)) w = 1;
        out[sym] = [ask, bid, round2(v / 1e5), d, w];
      }
    }
    return out;
  }

  async function getFx() {
    const j = await httpJson("https://open.er-api.com/v6/latest/USD", 4000, true);
    return toNum(j && j.rates && j.rates.KRW);
  }

  // ============================================================================
  // 공지 기반 입출금 중단·재개 보조 필터 (고팍스 · 바이낸스 · OKX) — app.py 포팅
  // ----------------------------------------------------------------------------
  // 고팍스·바이낸스·OKX 공개 시세 API에는 실시간 입출금(dep_ok/wd_ok) 상태가 없다.
  // 공식 공지의 중단/재개 내용을 시간순으로 재생해 코인별 dep_ok·wd_ok에 반영한다.
  // 결과는 localStorage 에 7분간 캐시한다.
  // ============================================================================
  const NOTICE_CACHE_TTL = 420; // 7분
  const NOTICE_CACHE_PREFIX = "arb_dw_notice_v1_";
  const NOTICE_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
  const noticeMem = {}; // key -> parsed object (ok/ts 포함)

  function noticeCacheRead(key) {
    const mem = noticeMem[key];
    if (mem && mem.data && mem.ts) return { data: mem.data, ts: mem.ts };
    const j = readJsonLS(NOTICE_CACHE_PREFIX + key);
    if (j && j.data && typeof j.data === "object" && j.ts) {
      noticeMem[key] = { ts: Number(j.ts) || 0, data: j.data };
      return { data: j.data, ts: Number(j.ts) || 0 };
    }
    return { data: null, ts: 0 };
  }
  function noticeCacheWrite(key, data, tsSec) {
    noticeMem[key] = { ts: tsSec, data: data };
    writeJsonLS(NOTICE_CACHE_PREFIX + key, { ts: tsSec, data: data });
  }

  function decodeEntities(t) {
    return String(t || "")
      .replace(/&(nbsp|amp|lt|gt|quot|#39|apos);/g, (m, e) => ({ nbsp: " ", amp: "&", lt: "<", gt: ">", quot: "\"", "#39": "'", apos: "'" }[e]))
      .replace(/&#x([0-9a-fA-F]+);/g, (m, h) => { try { return String.fromCodePoint(parseInt(h, 16)); } catch (e) { return ""; } })
      .replace(/&#(\d+);/g, (m, d) => { try { return String.fromCodePoint(parseInt(d, 10)); } catch (e) { return ""; } });
  }

  function noticeHtmlToText(h) {
    h = String(h || "");
    h = h.replace(/<(br|\/p|\/div|\/li|\/tr|\/h[1-6])[^>]*>/gi, "\n");
    let t = h.replace(/<[^>]+>/g, "");
    t = decodeEntities(t);
    t = t.replace(/\u00a0/g, " ");
    t = t.replace(/[ \t]+/g, " ");
    t = t.replace(/\n\s*\n+/g, "\n");
    return t.trim();
  }

  function stdTsUtc(y, mo, d, hh, mm) {
    const Y = parseInt(y, 10), M = parseInt(mo, 10), D = parseInt(d, 10);
    const H = hh === undefined || hh === null ? 0 : parseInt(hh, 10);
    const Mi = mm === undefined || mm === null ? 0 : parseInt(mm, 10);
    if (!(Y && M && D)) return null;
    const ts = Date.UTC(Y, M - 1, D, H, Mi, 0) / 1000;
    return Number.isFinite(ts) ? ts : null;
  }

  // ---------- 고팍스 (https://api.gopax.co.kr/notices) ----------
  const GOPAX_DW_NOTICE_PAGES = 4;
  const GOPAX_NOTICES_URL = "https://api.gopax.co.kr/notices?limit=20&page=";
  const GP_TITLE_TAG_RE = /^\s*\[[^\]]{1,12}\]\s*/;
  const GP_PAREN_RE = /\(([A-Z][A-Z0-9\-]{0,11})\)/g;
  const GP_STOP_SYMS = new Set([
    "KRW", "KST", "UTC", "API", "FAQ", "ERC", "ERC20", "ERC-20", "TRC20", "TRC-20",
    "BEP20", "BEP-20", "KIP20", "SEP20", "NFT", "ETF", "APP", "PC", "IOS", "GAS", "TVL"
  ]);
  const GP_BARE_LIST_RE = /^[A-Z0-9]{1,10}(?:\s*[,·/]\s*[A-Z0-9]{1,10}){1,}$/;
  const GP_HALT_LABEL_RE = /(입출금\s*중단|입금\s*중단|출금\s*중단|중단\s*대상|대상\s*가상자산|거래유의\s*지정\s*종목|거래유의\s*지정\s*자산|거래지원\s*종료\s*자산|거래\s*종료\s*자산|중단\s*자산|중단\s*가상자산|유의촉구\s*가상자산)\s*[:：]?\s*(.*)$/;
  const GP_RESUME_LABEL_RE = /(입출금\s*재개\s*대상|입금\s*재개\s*대상|출금\s*재개\s*대상|재개\s*대상\s*가상자산|서비스\s*재개\s*대상\s*가상자산|재개\s*대상)\s*[:：]?\s*(.*)$/;

  // 고팍스 공지 2649 <일부 가상자산 입출금 서비스 재개 안내>(2026-12-28)의 재개 대상 표(이미지)를
  // 직접 확인해 옮겨 적은 정적 매핑. 여기 없는 자산은 기존 중단 상태(0,0)를 유지한다.
  const GOPAX_NOTICE_STATIC = {
    2649: {
      both: ("ETH REQ SNT ZRX ELF GLM KNC GNO BAT CRO HOT ENJ OGN HUNT CTC LINK UNI EL AAVE SUSHI " +
        "CRV YFI COMP UMA 1INCH BNT BOBA MANA CRTS USDC SAND ORBS METIS MVL QNT MOC TOKAMAK " +
        "F RAVE ORDER SPACE RIVER IN BSB GWEI POL XRUN APEPE MTHT BTC XRP DOGE IOST HP XPLA XEC").split(" "),
      wd: "CVC AIN TAVA EDUM FANC LOCUS DODO EGGT TRIX SKY CRETA LFIT CRMC SOLO".split(" "),
      dep: ("BCH XLM VELO A QTUM SOL GMT ROA SOON DUCKY UP MEA ADA KAIA MBX AVAX TTC CLE NUMI " +
        "APT SUI TRX USDT GRAM SEI EDU HPP WOORI ONE STOC DEGEN ELSA").split(" "),
      none: "ADD BLACK BSV CHL EOSDAC EOX ETHF ETHW EXFI FLR HBD HIVE HORUS IQ LUNA2 OGV AWNEX PAXB GATE HBAR".split(" "),
    },
  };

  function gpExtractSyms(text) {
    const out = [];
    const s = String(text || "");
    GP_PAREN_RE.lastIndex = 0;
    let m;
    while ((m = GP_PAREN_RE.exec(s)) !== null) {
      const sym = String(m[1] || "").trim().toUpperCase();
      if (sym && !GP_STOP_SYMS.has(sym) && out.indexOf(sym) < 0) out.push(sym);
    }
    if (out.length) return out;
    const t = s.trim().replace(/\.+$/, "");
    if (GP_BARE_LIST_RE.test(t)) {
      for (const tokRaw of t.split(/\s*[,·/]\s*/)) {
        const tok = tokRaw.trim().toUpperCase();
        if (tok && !GP_STOP_SYMS.has(tok) && /^[A-Z][A-Z0-9]{0,9}$/.test(tok) && out.indexOf(tok) < 0) out.push(tok);
      }
    }
    return out;
  }

  function gpTitleScope(t) {
    if (String(t || "").indexOf("입출금") >= 0) return "both";
    const d = String(t || "").indexOf("입금") >= 0;
    const w = String(t || "").indexOf("출금") >= 0;
    if (d && w) return "both";
    if (d) return "dep";
    if (w) return "wd";
    return null;
  }

  function gpClassifyNotice(n) {
    const raw = String((n && n.title) || "").trim();
    const t = raw.replace(GP_TITLE_TAG_RE, "").trim();
    const nid = n && n.id;
    const date = String((n && n.createdAt) || "").slice(0, 16);
    if (/\((완료|취소|연기)\)\s*$/.test(t)) return null;
    if (t.indexOf("정리매매") >= 0) return null;
    for (const k of ["원화", "KRW", "실명계좌", "전북은행", "VAN사", "AWS 회선"]) if (t.indexOf(k) >= 0) return null;
    const body = noticeHtmlToText((n && n.content) || "");
    const lines = body.split("\n").map((x) => x.trim()).filter((x) => x.length > 0);

    // 1) 재개 안내
    if (t.indexOf("재개") >= 0 && gpTitleScope(t)) {
      const scope = gpTitleScope(t);
      const partial = t.indexOf("일부") >= 0;
      const pairs = [];
      for (const ln of lines) {
        const m = GP_RESUME_LABEL_RE.exec(ln);
        if (m) for (const s of gpExtractSyms(m[2])) pairs.push([s, scope]);
      }
      for (const s of gpExtractSyms(t)) pairs.push([s, scope]);
      return { id: nid, date: date, title: raw, kind: "resume", scope: scope, partial: partial, pairs: pairs };
    }
    // 2) 거래유의 종목 지정
    if (t.indexOf("거래유의 종목 지정") >= 0) {
      const pairs = [];
      for (const ln of lines) {
        const m = GP_HALT_LABEL_RE.exec(ln);
        if (m) for (const s of gpExtractSyms(m[2])) pairs.push([s, "dep"]);
      }
      for (const s of gpExtractSyms(t)) pairs.push([s, "dep"]);
      return { id: nid, date: date, title: raw, kind: "halt", scope: "dep", pairs: pairs };
    }
    // 3) 거래유의 종목 해제
    if (t.indexOf("거래유의") >= 0 && t.indexOf("해제") >= 0) {
      const pairs = gpExtractSyms(t).map((s) => [s, "dep"]);
      return { id: nid, date: date, title: raw, kind: "resume", scope: "dep", pairs: pairs };
    }
    // 4) 중단 안내
    if (t.indexOf("중단") >= 0 && gpTitleScope(t)) {
      const scope = gpTitleScope(t);
      const globalHalt = ["전체", "일부 서비스", "이용자 자산 보호"].some((k) => t.indexOf(k) >= 0);
      const pairs = [];
      for (const ln of lines) {
        const m = GP_HALT_LABEL_RE.exec(ln);
        if (m) {
          const lbl = m[1], rest = m[2];
          const ls = gpTitleScope(lbl) || scope;
          for (const s of gpExtractSyms(rest)) pairs.push([s, ls]);
        }
      }
      for (const s of gpExtractSyms(t)) pairs.push([s, scope]);
      return { id: nid, date: date, title: raw, kind: "halt", scope: scope, global: globalHalt, pairs: pairs };
    }
    // 5) 거래지원 종료
    if ((t.indexOf("거래지원 종료") >= 0 || t.indexOf("지원 종료") >= 0 || t.indexOf("거래 종료") >= 0) && t.indexOf("종료 안내") >= 0) {
      const scope = gpTitleScope(t) || "dep";
      const pairs = [];
      for (const ln of lines) {
        const m = GP_HALT_LABEL_RE.exec(ln);
        if (m) for (const s of gpExtractSyms(m[2])) pairs.push([s, scope]);
      }
      for (const s of gpExtractSyms(t)) pairs.push([s, scope]);
      return { id: nid, date: date, title: raw, kind: "halt", scope: scope, pairs: pairs };
    }
    return null;
  }

  function parseGopaxDwNotices(notices) {
    let base = [1, 1];
    let states = {};
    let src = {};
    const events = [];
    const warnings = [];
    const ordered = (notices || []).slice().sort((a, b) => {
      const ca = String((a && a.createdAt) || ""), cb = String((b && b.createdAt) || "");
      if (ca !== cb) return ca < cb ? -1 : 1;
      return Number((a && a.id) || 0) - Number((b && b.id) || 0);
    });
    for (const n of ordered) {
      let ev = null;
      try { ev = gpClassifyNotice(n); } catch (e) { continue; }
      if (!ev) continue;
      const info = { id: ev.id, date: ev.date, title: ev.title, kind: ev.kind, scope: ev.scope };
      if (ev.kind === "halt" && ev.global) {
        base = [0, 0]; states = {}; src = {};
        info.action = "global_halt";
        events.push(info);
        continue;
      }
      if (ev.kind === "resume" && ev.partial) {
        const st = GOPAX_NOTICE_STATIC[ev.id];
        if (st) {
          base = [0, 0]; states = {}; src = {};
          const stamp = { id: ev.id, title: ev.title, date: ev.date };
          for (const s of st.both) { states[s] = [1, 1]; src[s] = Object.assign({}, stamp); }
          for (const s of st.wd) { states[s] = [0, 1]; src[s] = Object.assign({}, stamp); }
          for (const s of st.dep) { states[s] = [1, 0]; src[s] = Object.assign({}, stamp); }
          for (const s of st.none) { states[s] = [0, 0]; src[s] = Object.assign({}, stamp); }
          info.action = "partial_resume_2649";
          info.n = Object.keys(states).length;
          events.push(info);
        } else {
          warnings.push("partial resume without parseable list: notice " + ev.id);
        }
        continue;
      }
      const seenPairs = [];
      for (const pr of (ev.pairs || [])) {
        const s = pr[0], sc = pr[1];
        if (!s) continue;
        if (!seenPairs.some((x) => x[0] === s && x[1] === sc)) seenPairs.push([s, sc]);
      }
      const isResume = ev.kind === "resume";
      if (!seenPairs.length) {
        if (isResume && !ev.partial && ev.scope === "both") {
          base = [1, 1]; states = {}; src = {};
          info.action = "global_resume";
          events.push(info);
        }
        continue;
      }
      for (const pr of seenPairs) {
        const s = pr[0], sc = pr[1];
        const cur = states[s] ? states[s].slice() : base.slice();
        if (isResume) {
          if (sc === "both" || sc === "dep") cur[0] = 1;
          if (sc === "both" || sc === "wd") cur[1] = 1;
        } else {
          if (sc === "both" || sc === "dep") cur[0] = 0;
          if (sc === "both" || sc === "wd") cur[1] = 0;
        }
        states[s] = cur;
        src[s] = { id: ev.id, title: ev.title, date: ev.date };
      }
      info.action = isResume ? "resume" : "halt";
      info.n = seenPairs.length;
      info.syms = seenPairs.map((x) => x[0]).slice(0, 80);
      events.push(info);
    }
    return {
      base: base,
      states: states,
      src: src,
      events: events.slice(-25),
      warnings: warnings,
      notices: { count: (notices || []).length },
    };
  }

  let gopaxDwInflight = null;
  async function fetchGopaxDwFromNotices() {
    const now = Date.now() / 1000;
    const cached = noticeCacheRead("gopax");
    if (cached.data && cached.data.states && typeof cached.data.states === "object" && (now - cached.ts) < NOTICE_CACHE_TTL) return cached.data;
    if (gopaxDwInflight) { try { return await gopaxDwInflight; } catch (e) {} }
    const run = (async () => {
      const pages = await Promise.all(
        Array.from({ length: GOPAX_DW_NOTICE_PAGES }, (_, i) => httpSoftJson(GOPAX_NOTICES_URL + i, 6000))
      );
      const seen = new Set();
      const notices = [];
      for (const arr of pages) {
        for (const n of (arr || [])) {
          const nid = n && n.id;
          if (nid === undefined || nid === null || seen.has(nid)) continue;
          seen.add(nid);
          notices.push(n);
        }
      }
      if (!notices.length) throw new Error("empty gopax notices");
      const parsed = parseGopaxDwNotices(notices);
      parsed.ok = true;
      parsed.ts = now;
      const newest = notices.slice().sort((a, b) => {
        const ca = String(a.createdAt || ""), cb = String(b.createdAt || "");
        if (ca !== cb) return ca < cb ? 1 : -1;
        return Number(b.id || 0) - Number(a.id || 0);
      });
      parsed.notices = { count: notices.length, newest: newest[0] ? newest[0].id : null, oldest: newest[newest.length - 1] ? newest[newest.length - 1].id : null };
      noticeCacheWrite("gopax", parsed, now);
      return parsed;
    })();
    gopaxDwInflight = run;
    try {
      return await run;
    } catch (e) {
      if (cached.data && cached.data.states && typeof cached.data.states === "object") {
        const out = Object.assign({}, cached.data);
        out.stale_error = errMsg(e).slice(0, 120);
        return out;
      }
      return { ok: false, base: [1, 1], states: {}, src: {}, events: [], warnings: [errMsg(e).slice(0, 120)] };
    } finally {
      gopaxDwInflight = null;
    }
  }

  // ---------- 바이낸스 (CMS 공지 catalogId=157 Maintenance Updates) ----------
  const BINANCE_MAINT_PAGES = 2;
  const BINANCE_MAINT_URL = (pageNo) => "https://www.binance.com/bapi/composite/v1/public/cms/article/list/query?type=1&pageNo=" + pageNo + "&pageSize=50&catalogId=157";
  const BINANCE_DETAIL_URL = (code) => "https://www.binance.com/bapi/composite/v1/public/cms/article/detail/query?articleCode=" + code;
  const BINANCE_TITLE_DATE_RE = /(\d{4})-(\d{2})-(\d{2})/;
  const BINANCE_DT_RE = /(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})\s*\(UTC\)/;
  const BINANCE_TAKE_RE = /about\s+(one|two|three|four|five|\d+)\s*(hour|minute)/i;
  const BINANCE_NUM = { one: 1, two: 2, three: 3, four: 4, five: 5 };

  function binanceBodyText(node) {
    const out = [];
    if (typeof node === "string") {
      try { node = JSON.parse(node); } catch (e) { return noticeHtmlToText(node); }
    }
    const walk = (n) => {
      if (Array.isArray(n)) { for (const c of n) walk(c); return; }
      if (n && typeof n === "object") {
        if (n.node === "text") out.push(n.text || "");
        for (const c of (n.child || [])) walk(c);
        if (n.node === "element" && ["p", "li", "tr", "h2", "h3", "h4", "div"].indexOf(n.tag) >= 0) out.push("\n");
      }
    };
    walk(node);
    let t = out.join("");
    t = t.replace(/\u00a0/g, " ").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n");
    return t.trim();
  }

  async function binanceDetailText(code) {
    const res = await httpReqEx("GET", BINANCE_DETAIL_URL(code), { "clienttype": "web", "lang": "en" }, "", 6000);
    if (!res.status || res.status >= 400) throw new Error("HTTP " + res.status);
    const j = JSON.parse(res.text) || {};
    return binanceBodyText(((j.data || {}).body) || "");
  }

  function binanceTitleSyms(title) {
    const out = [];
    const re = /\(([A-Z0-9]{2,10})\)/g;
    let m;
    while ((m = re.exec(title || "")) !== null) {
      const s = String(m[1]).toUpperCase();
      if (!GP_STOP_SYMS.has(s) && out.indexOf(s) < 0) out.push(s);
    }
    return out;
  }

  async function parseBinanceDw(articles, nowArg) {
    const now = nowArg === undefined || nowArg === null ? Date.now() / 1000 : nowArg;
    const today = Math.floor(now / 86400);
    const states = {}, src = {}, events = [], checked = [];
    for (const a of (articles || [])) {
      const title = String((a && a.title) || "").trim();
      const tl = title.toLowerCase();
      const code = a && a.code;
      const relMs = a && a.releaseDate;
      if (!title || !code || typeof relMs !== "number") continue;
      if (["completes", "completed", "cease", "ceasing", "discontinue", "delist", "selected networks"].some((k) => tl.indexOf(k) >= 0)) continue;
      let kind;
      if (tl.indexOf("wallet maintenance") >= 0) {
        if (tl.indexOf("usdc withdrawals") >= 0) continue;
        kind = "maintenance";
      } else if (["network upgrade", "hard fork", "contract swap", "token swap", "network migration", "mainnet swap", "chain upgrade"].some((k) => tl.indexOf(k) >= 0)) {
        kind = "upgrade";
      } else continue;
      const dm = BINANCE_TITLE_DATE_RE.exec(title);
      if (!dm) continue;
      const ed = Math.floor(Date.UTC(parseInt(dm[1], 10), parseInt(dm[2], 10) - 1, parseInt(dm[3], 10)) / 86400000);
      if (!(today - 1 <= ed && ed <= today + 2)) continue;
      const syms = binanceTitleSyms(title);
      if (!syms.length) continue;
      checked.push({ id: a.id, title: title });
      let body;
      try { body = await binanceDetailText(code); } catch (e) { continue; }
      const tm = BINANCE_DT_RE.exec(body);
      let start = tm ? stdTsUtc(tm[1], tm[2], tm[3], tm[4], tm[5]) : null;
      if (start === null) start = stdTsUtc(dm[1], dm[2], dm[3], 0, 0);
      if (start === null) continue;
      let dur = kind === "maintenance" ? 3600 : 6 * 3600;
      const mk = BINANCE_TAKE_RE.exec(body);
      if (mk) {
        const nRaw = mk[1].toLowerCase(), unit = mk[2].toLowerCase();
        const nVal = BINANCE_NUM[nRaw] || (/^\d+$/.test(nRaw) ? parseInt(nRaw, 10) : null);
        if (nVal) dur = nVal * (unit === "hour" ? 3600 : 60);
      }
      const end = start + Math.max(dur, 1800) + 3600;
      if (!(start <= now && now <= end)) continue;
      for (const sym of syms) {
        states[sym] = [0, 0];
        src[sym] = { id: a.id, title: title, start: start, end: end, kind: kind };
      }
      events.push({ id: a.id, title: title, kind: kind, syms: syms, start: start, end: end });
    }
    return { base: [1, 1], states: states, src: src, events: events, checked: checked };
  }

  let binanceDwInflight = null;
  async function fetchBinanceDwFromNotices() {
    const now = Date.now() / 1000;
    const cached = noticeCacheRead("binance");
    if (cached.data && cached.data.states && typeof cached.data.states === "object" && (now - cached.ts) < NOTICE_CACHE_TTL) return cached.data;
    if (binanceDwInflight) { try { return await binanceDwInflight; } catch (e) {} }
    const page = async (i) => {
      const res = await httpReqEx("GET", BINANCE_MAINT_URL(i), { "clienttype": "web", "lang": "en" }, "", 6000);
      if (!res.status || res.status >= 400) throw new Error("HTTP " + res.status);
      const j = JSON.parse(res.text) || {};
      const cats = ((j.data || {}).catalogs) || [];
      return (cats && cats[0] && cats[0].articles) || [];
    };
    const run = (async () => {
      const arrs = await Promise.all(Array.from({ length: BINANCE_MAINT_PAGES }, (_, i) => page(i + 1).catch(() => [])));
      const articles = [];
      for (const arr of arrs) for (const a of arr) articles.push(a);
      if (!articles.length) throw new Error("empty binance maintenance articles");
      const parsed = await parseBinanceDw(articles, now);
      parsed.ok = true;
      parsed.ts = now;
      parsed.notices = { count: articles.length, newest: articles[0] ? articles[0].id : null };
      noticeCacheWrite("binance", parsed, now);
      return parsed;
    })();
    binanceDwInflight = run;
    try {
      return await run;
    } catch (e) {
      if (cached.data && cached.data.states && typeof cached.data.states === "object") {
        const out = Object.assign({}, cached.data);
        out.stale_error = errMsg(e).slice(0, 120);
        return out;
      }
      return { ok: false, base: [1, 1], states: {}, src: {}, events: [], warnings: [errMsg(e).slice(0, 120)] };
    } finally {
      binanceDwInflight = null;
    }
  }

  // ---------- OKX (https://www.okx.com/api/v5/support/announcements) ----------
  const OKX_ANN_PAGES = 3;
  const OKX_ANN_URL = (pageNo) => "https://www.okx.com/api/v5/support/announcements?page=" + pageNo;
  const OKX_MIGRATION_ACTIVE_DAYS = 21;
  const OKX_MIG_RE = /OKX to support (.+?)(?:\s+crypto|\s+token)?\s+migration/i;
  const OKX_MIG_DONE_RE = /OKX (?:has )?completed (.+?)(?:\s+crypto|\s+token)?\s+migration/i;
  const OKX_SUSP_RE = /suspended at (\d{1,2}):(\d{2})\s*UTC,?\s*on\s+([A-Za-z]+ \d{1,2}, \d{4})/i;
  const OKX_SUSP_RE2 = /on\s+([A-Za-z]+ \d{1,2}, \d{4}),?\s*(?:at\s+)?(\d{1,2}):(\d{2})\s*UTC/i;
  const MONTH_NAMES = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };

  function parseMonthDayYear(s) {
    const m = String(s || "").trim().match(/^([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})$/);
    if (!m) return null;
    const mo = MONTH_NAMES[m[1].toLowerCase()];
    if (!mo) return null;
    return [parseInt(m[3], 10), mo, parseInt(m[2], 10)];
  }

  function okxTickersFromSubject(subject) {
    const out = [];
    for (const part of String(subject || "").split(/\s+(?:to|and)\s+|\s*,\s*/)) {
      const tok = part.trim().toUpperCase();
      if (/^[A-Z0-9]{2,10}$/.test(tok) && out.indexOf(tok) < 0 && !GP_STOP_SYMS.has(tok)) out.push(tok);
    }
    return out;
  }

  async function okxPageText(url) {
    if (!url) return "";
    try {
      const r = await httpText(url, 6000);
      if (!r.status || r.status >= 400) return "";
      let t = String(r.text || "");
      t = t.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, " ");
      t = t.replace(/<[^>]+>/g, " ");
      t = t.replace(/&nbsp;/g, " ");
      t = t.replace(/\s+/g, " ");
      return t;
    } catch (e) {
      return "";
    }
  }

  async function parseOkxDw(announcements, nowArg) {
    const now = nowArg === undefined || nowArg === null ? Date.now() / 1000 : nowArg;
    const items = [];
    for (const a of (announcements || [])) {
      const pt = parseFloat(a && a.pTime) / 1000.0;
      if (!(pt > 0) || !Number.isFinite(pt)) continue;
      items.push({ title: (a && a.title) || "", url: (a && a.url) || "", ts: pt, type: (a && a.annType) || "" });
    }
    const done = new Set();
    for (const it of items) {
      const m = OKX_MIG_DONE_RE.exec(it.title);
      if (m) for (const tok of okxTickersFromSubject(m[1])) done.add(tok);
    }
    const states = {}, src = {}, events = [], checked = [];
    for (const it of items.slice().sort((a, b) => a.ts - b.ts)) {
      const m = OKX_MIG_RE.exec(it.title);
      if (!m) continue;
      const syms = okxTickersFromSubject(m[1]);
      if (!syms.length || syms.some((s) => done.has(s))) continue;
      const age = now - it.ts;
      if (age > OKX_MIGRATION_ACTIVE_DAYS * 86400) continue;
      checked.push({ title: it.title, ts: it.ts });
      const text = it.url ? await okxPageText(it.url) : "";
      let start = null;
      if (text) {
        let sm = OKX_SUSP_RE.exec(text);
        if (sm) {
          const d = parseMonthDayYear(sm[3]);
          if (d) start = stdTsUtc(d[0], d[1], d[2], sm[1], sm[2]);
        }
        if (start === null) {
          const sm2 = OKX_SUSP_RE2.exec(text);
          if (sm2) {
            const d = parseMonthDayYear(sm2[1]);
            if (d) start = stdTsUtc(d[0], d[1], d[2], sm2[2], sm2[3]);
          }
        }
      }
      if (start === null) start = it.ts;
      const end = start + OKX_MIGRATION_ACTIVE_DAYS * 86400;
      if (!(start <= now && now <= end)) continue;
      for (const sym of syms) {
        states[sym] = [0, 0];
        src[sym] = { title: it.title, start: start, end: end };
      }
      events.push({ title: it.title, syms: syms, start: start, end: end, url: it.url });
    }
    return { base: [1, 1], states: states, src: src, events: events, checked: checked };
  }

  let okxDwInflight = null;
  async function fetchOkxDwFromNotices() {
    const now = Date.now() / 1000;
    const cached = noticeCacheRead("okx");
    if (cached.data && cached.data.states && typeof cached.data.states === "object" && (now - cached.ts) < NOTICE_CACHE_TTL) return cached.data;
    if (okxDwInflight) { try { return await okxDwInflight; } catch (e) {} }
    const page = async (i) => {
      const j = await httpJson(OKX_ANN_URL(i), 6000, true);
      const d = (j && j.data) || [];
      return (d[0] && d[0].details) || [];
    };
    const run = (async () => {
      const arrs = await Promise.all(Array.from({ length: OKX_ANN_PAGES }, (_, i) => page(i + 1).catch(() => [])));
      const items = [];
      for (const arr of arrs) for (const a of arr) items.push(a);
      if (!items.length) throw new Error("empty okx announcements");
      const parsed = await parseOkxDw(items, now);
      parsed.ok = true;
      parsed.ts = now;
      const newest = items.slice().sort((a, b) => Number(b.pTime || 0) - Number(a.pTime || 0))[0];
      parsed.notices = { count: items.length, newest: newest ? newest.title : null };
      noticeCacheWrite("okx", parsed, now);
      return parsed;
    })();
    okxDwInflight = run;
    try {
      return await run;
    } catch (e) {
      if (cached.data && cached.data.states && typeof cached.data.states === "object") {
        const out = Object.assign({}, cached.data);
        out.stale_error = errMsg(e).slice(0, 120);
        return out;
      }
      return { ok: false, base: [1, 1], states: {}, src: {}, events: [], warnings: [errMsg(e).slice(0, 120)] };
    } finally {
      okxDwInflight = null;
    }
  }

  const NOTICE_MIGRATION_RE = /스왑|네트워크\s*(?:변경|전환)|마이그레이션|리브랜딩|토큰\s*전환|컨트랙트\s*(?:변경|이전)|체인\s*변경|network\s+(?:upgrade|migration|transition)|contract\s+swap|token\s+swap|migration/i;

  async function collectNoticeMigrationSyms() {
    const syms = new Set();
    try {
      const odw = await fetchOkxDwFromNotices();
      for (const s of Object.keys(odw.states || {})) {
        const st = odw.states[s];
        try { if (parseInt(st[0], 10) === 0 || parseInt(st[1], 10) === 0) syms.add(String(s).toUpperCase()); } catch (e) {}
      }
    } catch (e) {}
    try {
      const bdw = await fetchBinanceDwFromNotices();
      const bsrc = bdw.src || {};
      for (const s of Object.keys(bdw.states || {})) {
        if ((bsrc[s] || {}).kind === "upgrade") syms.add(String(s).toUpperCase());
      }
    } catch (e) {}
    try {
      const gdw = await fetchGopaxDwFromNotices();
      const gstates = gdw.states || {};
      const gbase = gdw.base || [1, 1];
      for (const ev of (gdw.events || [])) {
        if (ev.kind !== "halt") continue;
        if (!NOTICE_MIGRATION_RE.test(ev.title || "")) continue;
        for (const s of (ev.syms || [])) {
          const st = gstates[s] || gbase;
          try { if (parseInt(st[0], 10) === 0 || parseInt(st[1], 10) === 0) syms.add(String(s).toUpperCase()); } catch (e) {}
        }
      }
    } catch (e) {}
    return syms;
  }

  // ============================================================================
  // 엘뱅크 assetConfigs.do 건별 체인·컨트랙트·입출금 검증 (6시간 캐시) — app.py 포팅
  // ============================================================================
  const LBANK_ASSET_TTL = 6 * 3600;
  const LBANK_ASSET_KEY = "arb_lbank_asset_v1";
  const LBANK_ASSET_URL = "https://api.lbkex.com/v2/assetConfigs.do";
  const LBANK_ASSET_BATCH = 24;
  const LBANK_ASSET_BUDGET = 2.8;
  const LBANK_ASSET_WORKERS = 8;
  const LBANK_ASSET_ROUTE_MAX = 8;
  const lbankAssetMem = { loaded: false, entries: {} };
  const LBANK_CHAIN_ALIASES = {
    KATAN: "KAT", MERLINCHAIN: "MERL", NERVOS: "CKB", ASSETHUBPOLKADOT: "DOT", CONFLUX: "CFX",
    IOTEX: "IOTX", ELROND: "EGLD", RELAY: "ENJ", HYPERLIQUID: "HYPE", INITIA: "INIT",
    CRONOS: "CRO", FLARE: "FLR", ZILLIQA: "ZIL", ZILLIQA2: "ZIL", FANTOM: "FTM",
    CHILIZ: "CHZ", ETHERLINK: "XTZEVM",
  };

  function lbankNormChain(raw) {
    const s = String(raw === null || raw === undefined ? "" : raw).replace(/\([^)]*\)/g, " ").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    if (Object.prototype.hasOwnProperty.call(LBANK_CHAIN_ALIASES, s)) return LBANK_CHAIN_ALIASES[s];
    return goNormChain(raw);
  }

  function parseLbankAssetChains(payload) {
    const out = {};
    for (const item of ((payload && payload.data) || [])) {
      if (!item || typeof item !== "object") continue;
      const nc = lbankNormChain(item.chainName);
      if (!nc) continue;
      const ct = cleanContract(item.contractInfo);
      const dep = Boolean(item.canDeposit);
      const wd = Boolean(item.canDraw);
      const prev = out[nc];
      if (prev) {
        prev.dep = Boolean(prev.dep || dep);
        prev.wd = Boolean(prev.wd || wd);
        if (!prev.ct && ct) prev.ct = ct;
      } else {
        out[nc] = { dep: dep, wd: wd, ct: ct };
      }
    }
    return out;
  }

  function lbankAssetEntries() {
    if (lbankAssetMem.loaded) return lbankAssetMem.entries;
    let entries = {};
    const j = readJsonLS(LBANK_ASSET_KEY);
    if (j && j.entries && typeof j.entries === "object") entries = j.entries;
    lbankAssetMem.entries = entries;
    lbankAssetMem.loaded = true;
    return entries;
  }

  function lbankAssetSave(entries) {
    const now = Date.now() / 1000;
    const pruned = {};
    for (const k of Object.keys(entries || {})) {
      const v = entries[k];
      if (!v || typeof v !== "object") continue;
      if (now - Number(v.ts || 0) > 7 * 24 * 3600) continue;
      pruned[k] = v;
    }
    writeJsonLS(LBANK_ASSET_KEY, { v: 1, ts: now, entries: pruned });
    lbankAssetMem.entries = pruned;
    lbankAssetMem.loaded = true;
  }

  async function fetchLbankAssetConfig(sym, timeoutMs) {
    sym = String(sym || "").trim().toUpperCase();
    if (!sym) return null;
    const entries = lbankAssetEntries();
    const ent = entries[sym];
    if (ent && typeof ent === "object" && ent.chains && (Date.now() / 1000 - Number(ent.ts || 0)) < LBANK_ASSET_TTL) return ent;
    try {
      const r = await httpText(LBANK_ASSET_URL + "?assetCode=" + sym.toLowerCase() + "&_=" + Date.now(), timeoutMs || 3500);
      if (!r.status || r.status >= 400) return (ent && typeof ent === "object") ? ent : null;
      const j = JSON.parse(r.text) || {};
      if (String(j.result === undefined || j.result === null ? "" : j.result).toLowerCase() !== "true") return (ent && typeof ent === "object") ? ent : null;
      const chains = parseLbankAssetChains(j);
      if (!Object.keys(chains).length) return (ent && typeof ent === "object") ? ent : null;
      return { ts: Date.now() / 1000, chains: chains };
    } catch (e) {
      return (ent && typeof ent === "object") ? ent : null;
    }
  }

  async function lbankFetchAssetsBatch(syms, maxNew, budget, workers) {
    maxNew = maxNew === undefined || maxNew === null ? LBANK_ASSET_BATCH : maxNew;
    budget = budget === undefined || budget === null ? LBANK_ASSET_BUDGET : budget;
    workers = workers === undefined || workers === null ? LBANK_ASSET_WORKERS : workers;
    const now = Date.now() / 1000;
    const entries = lbankAssetEntries();
    const result = {};
    const toFetch = [];
    const seen = new Set();
    for (const symRaw of (syms || [])) {
      const s = String(symRaw || "").trim().toUpperCase();
      if (!s || seen.has(s)) continue;
      seen.add(s);
      const ent = entries[s];
      if (ent && typeof ent === "object" && ent.chains && (now - Number(ent.ts || 0)) < LBANK_ASSET_TTL) result[s] = ent;
      else if (toFetch.length < maxNew) toFetch.push(s);
    }
    if (toFetch.length) {
      let changed = false;
      await new Promise((resolve) => {
        let idx = 0, active = 0, finished = false;
        const finish = () => { if (!finished) { finished = true; resolve(); } };
        const timer = setTimeout(finish, Math.max(100, budget * 1000));
        const launch = () => {
          while (active < Math.max(1, Math.min(workers, toFetch.length)) && idx < toFetch.length) {
            const s = toFetch[idx++];
            active++;
            Promise.resolve().then(() => fetchLbankAssetConfig(s)).then((ent) => {
              if (ent && ent.chains) { entries[s] = ent; result[s] = ent; changed = true; }
            }, () => {}).then(() => {
              active--;
              if (idx >= toFetch.length && active === 0) { clearTimeout(timer); finish(); }
              else launch();
            });
          }
        };
        launch();
      });
      if (changed) {
        try { lbankAssetSave(entries); } catch (e) {}
      }
    }
    return result;
  }

  function lbankProbePriority(sharedSyms, raw, usdtKrw) {
    const lb = raw.lbank || {};
    const scored = [];
    const mid = (row) => {
      const a = toNum(row && row[0]), b = toNum(row && row[1]);
      if (a > 0 && b > 0) return (a + b) / 2.0;
      return a || b;
    };
    for (const sym of sharedSyms) {
      const row = lb[sym];
      if (!row) continue;
      const lp = mid(row);
      if (lp <= 0) continue;
      const lpKrw = lp * usdtKrw;
      const vals = [];
      for (const [ex, d] of Object.entries(raw)) {
        if (ex === "lbank" || ex === "fx") continue;
        const r2 = (d || {})[sym];
        if (!r2) continue;
        let p2 = mid(r2);
        if (p2 <= 0) continue;
        if ((EXCHANGES[ex] || {}).region === "GLOBAL") p2 *= usdtKrw;
        vals.push(p2);
      }
      let ratio = 1.0;
      if (vals.length) {
        vals.sort((a, b) => a - b);
        const n = vals.length;
        const med = n % 2 ? vals[(n - 1) / 2] : (vals[n / 2 - 1] + vals[n / 2]) / 2.0;
        ratio = (lpKrw > 0 && med > 0) ? Math.max(lpKrw, med) / Math.min(lpKrw, med) : 1.0;
      }
      scored.push([ratio, sym]);
    }
    scored.sort((a, b) => (b[0] - a[0]) || (a[1] < b[1] ? -1 : (a[1] > b[1] ? 1 : 0)));
    return scored.map((x) => x[1]);
  }

  // ---------- token identity (contracts / names / CMC ids / chains) ----------
  const IDENTITY_CACHE = { ts: 0, contracts: null, names: null, cmc: null, chains: null };
  const CMC_PLATFORM_CACHE = new Map();

  const CMC_SLUGS = {
    upbit: "upbit", bithumb: "bithumb", korbit: "korbit", coinone: "coinone", gopax: "gopax",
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
      ["BSC", ["BSC", "BEP20", "BNB", "BNBSMARTCHAIN", "BSCMAINNET", "BNBSMARTCHAINBEP20", "BINANCECOIN"]],
      ["TRX", ["TRX", "TRC20", "TRON"]],
      ["ARB", ["ARB", "ARBITRUM", "ARBITRUMONE", "ARBONE", "ARBETH", "ARBEVM"]],
      ["OP", ["OP", "OPTIMISM", "OPETH", "OPMAINNET"]],
      ["BASE", ["BASE", "BASEETH", "BASEMAINNET", "BASEEVM"]],
      ["POL", ["POL", "MATIC", "POLYGON", "POLYGONPOS", "MATICMAINNET"]],
      ["SOL", ["SOL", "SOLANA", "SPL"]],
      ["AVAX", ["AVAX", "AVAXC", "AVAXCCHAIN", "AVAXXCHAIN", "AVALANCHE", "AVALANCHEC", "AVALANCHECCHAIN", "CCHAIN"]],
      ["SUI", ["SUI", "SUIMAINNET"]],
      ["APT", ["APT", "APTOS"]],
      ["TON", ["TON", "THEOPENNETWORK", "THEOPENNETWORKTON"]],
      ["KAIA", ["KAIA", "KLAY", "KLAYTN"]],
      ["NEAR", ["NEAR", "NEARPROTOCOL"]],
      ["ATOM", ["ATOM", "COSMOS", "COSMOSHUB"]],
      ["XRP", ["XRP", "XRPL", "RIPPLE", "XRPLEDGER"]],
      ["XLM", ["XLM", "STELLAR", "STELLARLUMEN", "STELLARLUMENS", "STELLARNETWO", "STELLARNETWORK"]],
      ["BTC", ["BTC", "BITCOIN", "BTCSEGWIT", "LIGHTNINGNET"]],
      ["LTC", ["LTC", "LITECOIN"]],
      ["DOGE", ["DOGE", "DOGECOIN"]],
      ["BCH", ["BCH", "BITCOINCASH", "BCHN"]],
      ["BSV", ["BSV", "BCHSV", "BITCOINSV"]],
      ["ADA", ["ADA", "CARDANO"]],
      ["DOT", ["DOT", "POLKADOT", "POLKADOTASSE", "DOTASSETHUBP", "ASSETHUBPOLK"]],
      ["STRK", ["STARKNET", "STRK", "STRKETH"]],
      ["ZK", ["ZK", "ZKETH", "ZKSYNC", "ZKSYNCERA", "ZKSERA", "ZKS20", "ERA"]],
      ["LINEA", ["LINEA", "LINEAETH"]],
      ["SCROLL", ["SCROLL", "SCROLLETH", "SCR"]],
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
      ["ETHW", ["ETHW", "ETHEREUMPOW", "ETHPOW"]],
      ["HBAR", ["HBAR", "HEDERA"]],
      ["ZEC", ["ZEC", "ZCASH"]],
      ["XEC", ["XEC", "ECASH"]],
      ["SGB", ["SGB", "SONGBIRD"]],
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
    const loadGopax = async () => {
      const arr = await httpJson("https://api.gopax.co.kr/assets", 4000, false);
      for (const a of arr || []) {
        const sym = String(a.id || "").toUpperCase();
        if (!sym || sym === "KRW") continue;
        if (a.englishName) names.set("gopax|" + sym, a.englishName);
        const net = a.networkName;
        if (net) {
          addChain("gopax", sym, net);
          (CHAIN_CACHE[sym] = CHAIN_CACHE[sym] || []).push(net);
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

    const tasks = [loadUpbit, loadBithumb, loadBithumbChains, loadKorbit, loadCoinone, loadGopax, loadBitget, loadGate, loadXt];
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

  function identityConfirmedSame(e1, e2, sym, obsC, chains) {
    const c1 = obsC[e1] || new Set();
    const c2 = obsC[e2] || new Set();
    if (c1.size && c2.size) return setsIntersect(c1, c2);
    if (c1.size || c2.size) return false;
    const ch1 = chains.get(e1 + "|" + sym);
    const ch2 = chains.get(e2 + "|" + sym);
    const s1 = new Set(), s2 = new Set();
    if (ch1) { for (const c of ch1.dep) s1.add(c); for (const c of ch1.wd) s1.add(c); }
    if (ch2) { for (const c of ch2.dep) s2.add(c); for (const c of ch2.wd) s2.add(c); }
    return Boolean(s1.size && s2.size && setsIntersect(s1, s2));
  }

  async function computeBlockedPairs(sharedSyms, present, prices, noticeMigrationSyms) {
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

      // '실제 관측된' 컨트랙트(CMC ID·토큰명 전파 같은 추론 제외).
      // 가격 괴리 차단과 공지 크로스체크의 '동일 체인+컨트랙트 확인'은 이 값으로만 판단한다.
      const obsC = {};
      for (const e of exKeys) {
        const ov = EXCHANGE_CONTRACT_OVERRIDES[e + "|" + sym];
        obsC[e] = new Set(ov ? ov : contracts.get(e + "|" + sym) || []);
      }

      const krKnown = new Set();
      for (const ke of ["bithumb", "korbit"]) {
        const kch = chains.get(ke + "|" + sym);
        if (kch) {
          for (const c of kch.dep) krKnown.add(c);
          for (const c of kch.wd) krKnown.add(c);
        }
      }

      // 거래소별로 '실제 관측된' 체인 집합(입금·출금 지원 네트워크). 비어 있으면 체인 정보가 없는 것.
      const chainSets = {};
      for (const e of exKeys) {
        const chE = chains.get(e + "|" + sym);
        const st = new Set();
        if (chE) { for (const c of chE.dep) st.add(c); for (const c of chE.wd) st.add(c); }
        chainSets[e] = st;
      }
      // 체인 갈림 코인: 체인을 아는 거래소 두 곳의 체인 집합이 서로 겹치지 않는 쌍이 있는 종목
      // (예: CTC — korbit은 CTC 메인넷, gopax·bitget·gateio는 ETH ERC-20).
      // 엘뱅크는 종목별 assetConfigs에서 체인을 얻으므로 blanket 판정에서 뺀다.
      const knownChainEx = exKeys.filter((e) => chainSets[e].size && e !== "lbank");
      let chainSplit = false;
      for (let i = 0; i < knownChainEx.length && !chainSplit; i++) {
        for (let j = i + 1; j < knownChainEx.length; j++) {
          if (!setsIntersect(chainSets[knownChainEx[i]], chainSets[knownChainEx[j]])) { chainSplit = true; break; }
        }
      }
      const presentSyms = present ? (present.get(sym) || new Set()) : null;

      const pairs = [];
      const hasPair = (pk) => pairs.indexOf(pk) >= 0;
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
          if (chainSplit) {
            // 체인 갈림 코인은 어느 한쪽이라도 체인 정보가 없거나, 둘 다 알아도 서로 겹치는 체인이 없으면 매칭을 막는다.
            const s1 = chainSets[e1], s2 = chainSets[e2];
            if (!s1.size || !s2.size || !setsIntersect(s1, s2)) {
              if (!presentSyms || (presentSyms.has(e1) && presentSyms.has(e2))) { pairs.push(e1 + "|" + e2); continue; }
            }
          } else {
            // 갈림 판정이 없는 종목이라도 두 거래소 모두 체인이 확인됐고 서로 겹치지 않으면 그 쌍은 차단한다.
            const s1 = chainSets[e1], s2 = chainSets[e2];
            if (s1.size && s2.size && !setsIntersect(s1, s2)) {
              if (!presentSyms || (presentSyms.has(e1) && presentSyms.has(e2))) { pairs.push(e1 + "|" + e2); continue; }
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

      // ---- 가격 괴리 규칙(12개 거래소 공통): 중앙값 대비 3배 이상 + 체인·컨트랙트 일치 미확인 ----
      if (prices) {
        const pmap = prices[sym] || {};
        const pv = [];
        for (const e of exKeys) {
          const p = Number(pmap[e]);
          if (pmap[e] !== undefined && Number.isFinite(p) && p > 0) pv.push([e, p]);
        }
        if (pv.length >= 2) {
          const svals = pv.map((x) => x[1]).sort((a, b) => a - b);
          const nPv = svals.length;
          const med = nPv % 2 ? svals[(nPv - 1) / 2] : (svals[nPv / 2 - 1] + svals[nPv / 2]) / 2.0;
          if (med > 0) {
            for (let i = 0; i < pv.length; i++) {
              for (let j = i + 1; j < pv.length; j++) {
                const e1 = pv[i][0], p1 = pv[i][1];
                const e2 = pv[j][0], p2 = pv[j][1];
                const hi = p1 >= p2 ? p1 : p2;
                const lo = p1 >= p2 ? p2 : p1;
                if (lo <= 0) continue;
                const ratio = hi / lo;
                const medOff = (p1 / med < 0.33 || p1 / med > 3.0 || p2 / med < 0.33 || p2 / med > 3.0);
                if (!(ratio < 0.33 || ratio > 3.0 || medOff)) continue;
                const c1 = obsC[e1] || new Set(), c2 = obsC[e2] || new Set();
                if (c1.size && c2.size && setsIntersect(c1, c2)) continue;
                const pk = e1 + "|" + e2;
                if (!hasPair(pk)) pairs.push(pk);
              }
            }
          }
        }
      }

      // ---- 공지 크로스체크: 스왑·네트워크 전환·마이그레이션·입출금 중단 종목 ----
      if (noticeMigrationSyms && noticeMigrationSyms.has(sym)) {
        const pres = presentSyms || new Set(exKeys);
        for (let i = 0; i < exKeys.length; i++) {
          for (let j = i + 1; j < exKeys.length; j++) {
            const e1 = exKeys[i], e2 = exKeys[j];
            if (!pres.has(e1) || !pres.has(e2)) continue;
            if (identityConfirmedSame(e1, e2, sym, obsC, chains)) continue;
            const pk = e1 + "|" + e2;
            if (!hasPair(pk)) pairs.push(pk);
          }
        }
      }

      if (pairs.length) blocked[sym] = pairs;
    }
    return [blocked, chains];
  }

  // ---------- snapshot + cache ----------
  const SNAPSHOT_V = 15;
  const SNAP_STORAGE_KEY = "arb_snapshot_cache_v15";
  let cacheSnap = null; // {ts: ms, data}
  let inflightSnap = null;

  function readCache(maxAgeSec) {
    if (cacheSnap && cacheSnap.data && cacheSnap.data.v === SNAPSHOT_V && (Date.now() - cacheSnap.ts) < maxAgeSec * 1000) return cacheSnap.data;
    return null;
  }
  function readRawSnapshot() {
    if (cacheSnap && cacheSnap.data && cacheSnap.data.v === SNAPSHOT_V) return cacheSnap.data;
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
      ["upbit", getUpbit], ["bithumb", getBithumb], ["korbit", getKorbit], ["coinone", getCoinone], ["gopax", getGopax],
      ["binance", getBinance], ["okx", getOkx], ["bitget", getBitget], ["gateio", getGateio],
      ["lbank", getLbank], ["bingx", getBingx], ["xt", getXt], ["fx", getFx],
    ];
    const raw = {};
    const errors = {};
    const results = await pmap(fetchers, 15, (f) => f[1]());
    fetchers.forEach((f, i) => {
      const r = results[i];
      if (r.ok) raw[f[0]] = r.value;
      else errors[f[0]] = errMsg(r.error);
    });
    let fx = 1340.0;
    if (raw.fx !== undefined) { fx = raw.fx; delete raw.fx; }
    if (!(typeof fx === "number" && Number.isFinite(fx) && fx > 0)) fx = 1340.0;

    const krSyms = new Set();
    for (const krEx of ["upbit", "bithumb", "korbit", "coinone", "gopax"]) {
      for (const [sym, val] of Object.entries(raw[krEx] || {})) {
        // 고팍스는 거래 재개 초기라 거래대금이 0이어도 실제 호가가 있으면 원화 거래 종목으로 본다
        if (val[2] >= 0.3 || (krEx === "gopax" && (val[0] > 0 || val[1] > 0))) krSyms.add(sym);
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

    // 체인 갈림 차단은 두 거래소 모두 실제 시세가 있는 쌍만 기록한다(payload 절약)
    const presentEx = new Map();
    for (const [exName, d] of Object.entries(raw)) {
      if (exName === "fx") continue;
      for (const sym of Object.keys(d || {})) {
        if (!presentEx.has(sym)) presentEx.set(sym, new Set());
        presentEx.get(sym).add(exName);
      }
    }

    // ---- 엘뱅크 종목별 체인·컨트랙트·입출금 상태 검증(assetConfigs.do, 6시간 캐시) ----
    let usdtKrw = 0;
    try {
      const upRow = ((raw.upbit || {}).USDT);
      if (upRow && toNum(upRow[0]) > 0) usdtKrw = toNum(upRow[0]);
    } catch (e) { usdtKrw = 0; }
    if (!(usdtKrw > 0)) { try { usdtKrw = toNum(fx) || 1340.0; } catch (e) { usdtKrw = 1340.0; } }
    if (!(usdtKrw > 0)) usdtKrw = 1340.0;
    let lbCfg = {};
    try {
      const lbPriority = lbankProbePriority(sharedSyms, raw, usdtKrw);
      if (lbPriority.length) lbCfg = await lbankFetchAssetsBatch(lbPriority);
    } catch (e) { lbCfg = {}; }
    const lbankVerified = [];
    if (Object.keys(lbCfg).length) {
      try {
        const ids = await getTokenIdentities();
        const contracts = ids[0], chains = ids[3];
        for (const [sym, ent] of Object.entries(lbCfg)) {
          const chs = (ent || {}).chains || {};
          const ckeys = Object.keys(chs);
          if (!ckeys.length) continue;
          const depSet = [], wdSet = [], cts = [];
          for (const c of ckeys) {
            const v = chs[c] || {};
            if (v.dep) depSet.push(c);
            if (v.wd) wdSet.push(c);
            if (v.ct) cts.push(v.ct);
          }
          const ck = "lbank|" + sym;
          if (cts.length) {
            let cs = contracts.get(ck);
            if (!cs) { cs = new Set(); contracts.set(ck, cs); }
            for (const ct of cts) cs.add(ct);
          }
          let ce = chains.get(ck);
          if (!ce) { ce = { dep: new Set(), wd: new Set(), conf: {} }; chains.set(ck, ce); }
          for (const c of depSet) ce.dep.add(c);
          for (const c of wdSet) ce.wd.add(c);
          const row = ((filtered.lbank || {})[sym]);
          if (row && row.length >= 5) {
            row[3] = depSet.length ? 1 : 0;
            row[4] = wdSet.length ? 1 : 0;
          }
          lbankVerified.push(sym);
        }
      } catch (e) {}
    }

    // ---- 가격 괴리 규칙용 거래소별 대표가(KRW, 매수·매도 호가 중간값) ----
    const priceMap = {};
    for (const sym of sharedSyms) {
      const per = {};
      for (const exK of Object.keys(EXCHANGES)) {
        const row = ((filtered[exK] || {})[sym]);
        if (!row) continue;
        const a = toNum(row[0]), b = toNum(row[1]);
        const p0 = (a > 0 && b > 0) ? (a + b) / 2.0 : (a || b);
        if (p0 <= 0) continue;
        per[exK] = (EXCHANGES[exK].region === "GLOBAL") ? p0 * usdtKrw : p0;
      }
      if (Object.keys(per).length >= 2) priceMap[sym] = per;
    }

    // ---- 공지 크로스체크: 스왑·네트워크 전환·마이그레이션·입출금 중단 종목 ----
    let noticeMigrationSyms = new Set();
    try { noticeMigrationSyms = await collectNoticeMigrationSyms(); } catch (e) { noticeMigrationSyms = new Set(); }

    const bp = await computeBlockedPairs(sharedSyms, presentEx, priceMap, noticeMigrationSyms);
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
      lbank_verified: lbankVerified.slice().sort(),
      coin_count: sharedSyms.size,
      errors: errors,
      fetched_at: hhmmss(),
      fetched_ts: Date.now() / 1000,
    };
    if (Object.keys(filtered).length) writeCache(snapshot);
    return snapshot;
  }

  function fetchMarketSnapshot() {
    if (inflightSnap) return inflightSnap;
    inflightSnap = doFetchMarketSnapshot().finally(() => { inflightSnap = null; });
    return inflightSnap;
  }

  // ---------- 국내 거래소 코인대여(렌딩) 지원 종목 ----------
  const LENDING_TTL = 6 * 3600;
  const LENDING_CACHE_KEY = "arb_lending_cache_v1";
  const BITHUMB_CODE_MAP_KEY = "arb_bithumb_code_map_v1";
  const LENDING_STATIC = {
    upbit: {
      name: "업비트", service: "코인빌리기", has_service: true,
      basis: "공식 공지 기준 (2026-09-18)",
      source_url: "https://www.upbit.com/service_center/notice?id=1444446265",
      detail: "공지 2026-04-09 개편 25종 + 2026-09-18 6종(ENA·IN·JTO·NEAR·SAHARA·WLD) 추가 기준 · 공개 API 없음(로그인 필요)",
      symbols: [
        "ADA", "ALGO", "AVAX", "BCH", "BTC", "DOGE", "ETC", "ETH", "FIL", "HBAR",
        "LINK", "MNT", "ONDO", "PEPE", "SAND", "SEI", "SHIB", "SOL", "SUI", "TRX",
        "USDC", "USDT", "VIRTUAL", "XLM", "XRP", "ENA", "IN", "JTO", "NEAR", "SAHARA", "WLD",
      ],
    },
    bithumb: {
      name: "빗썸", service: "코인대여(렌딩플러스)", has_service: true,
      basis: "공식 페이지 확인 (2026-12-30)",
      source_url: "https://www.bithumb.com/react/lending-plus/intro",
      detail: "2026-12-30 공식 페이지에서 확인한 목록 · 실시간 API 조회 전이거나 실패했을 때 사용",
      symbols: [
        "BTC", "ETH", "ETC", "XRP", "BCH", "TRX", "ADA", "LINK", "UNI", "AAVE",
        "SHIB", "POL", "XLM", "KAIA", "ALGO", "DOGE", "BNB", "SOL", "ENS", "AVAX",
        "HBAR", "ARB", "SUI", "WLD", "SEI", "PEPE", "MNT", "USDT", "USDC", "ONDO",
        "NEAR", "ENA", "VIRTUAL", "PENGU", "TRUMP",
      ],
    },
    korbit: {
      name: "코빗(디지털엑스)", service: "코인 렌딩", has_service: true,
      basis: "공식 페이지 확인 (2026-12-30)",
      source_url: "https://digitalx.miraeasset.com/service/lending",
      detail: "2026-12-30 공식 페이지에서 확인한 목록 · 실시간 API 조회 전이거나 실패했을 때 사용",
      symbols: [
        "USDT", "USDC", "BTC", "XRP", "ETH", "DOGE", "SOL", "ADA", "TRX", "SUI",
        "BNB", "PAXG", "KAIA", "PCI", "PEPE", "SHIB", "AAVE", "ALGO", "LINK", "XLM", "BCH",
      ],
    },
    coinone: {
      name: "코인원", service: "코인빌리기", has_service: true,
      basis: "공식 페이지 확인 (2026-12-30)",
      source_url: "https://coinone.co.kr/service/coin-borrowing",
      detail: "2026-12-30 공식 페이지에서 확인한 목록 · 실시간 API 조회 전이거나 실패했을 때 사용",
      symbols: ["BTC", "ETH", "XRP", "USDT", "DOGE", "SOL"],
    },
    gopax: {
      name: "고팍스", service: "없음", has_service: false,
      basis: "2026-12-30 사이트 확인",
      source_url: "https://www.gopax.co.kr/",
      detail: "고팍스는 코인대여(렌딩) 서비스를 운영하지 않음",
      symbols: [],
    },
  };
  const LENDING_LIVE_EX = ["bithumb", "korbit", "coinone"];
  const LENDING_LIVE_DETAIL = {
    bithumb: "빗썸 코인대여 공개 API(available-coins)",
    korbit: "디지털엑스 코인 렌딩 공개 API(getCurrencyPolicies)",
    coinone: "코인원 코인빌리기 공개 API(lending/symbols)",
  };
  const BITHUMB_CODE_MAP_TTL = 7 * 24 * 3600;

  function lendingStaticEntry(ex, note) {
    const base = LENDING_STATIC[ex];
    const has = Boolean(base.has_service);
    const symbols = (base.symbols || []).slice();
    const entry = {
      name: base.name,
      service: base.service,
      has_service: has,
      status: has ? "ok" : "none",
      symbols: symbols,
      count: symbols.length,
      source: !has ? "site" : (ex === "upbit" ? "notice" : "static"),
      basis: base.basis,
      source_url: base.source_url,
      detail: base.detail,
    };
    if (note) entry.detail = note + " · " + entry.detail;
    return entry;
  }

  function buildLendingStaticAll() {
    const out = {};
    for (const ex of Object.keys(LENDING_STATIC)) out[ex] = lendingStaticEntry(ex);
    return out;
  }

  async function lendingFetchCoinone() {
    const headers = { Origin: "https://coinone.co.kr", Referer: "https://coinone.co.kr/" };
    const j = await httpJsonEx("GET", "https://api-gateway.coinone.co.kr/exchange/v1/lending/symbols", headers, "", 5000, true);
    const syms = ((j || {}).body || {}).symbols || [];
    const out = [];
    for (const s of syms) {
      const u = String(s || "").toUpperCase().trim();
      if (u && !out.includes(u)) out.push(u);
    }
    if (!out.length) throw new Error("empty coinone lending symbols");
    return out;
  }

  async function lendingFetchKorbit() {
    const url = "https://porto.korbit.co.kr/lending/v1/getCurrencyPolicies";
    const headers = {
      "Content-Type": "application/json",
      Origin: "https://digitalx.miraeasset.com",
      Referer: "https://digitalx.miraeasset.com/",
    };
    let cursor = "";
    const policies = [];
    for (let i = 0; i < 8; i++) {
      const body = cursor ? JSON.stringify({ page: { cursor: cursor } }) : "{}";
      const j = (await httpJsonEx("POST", url, headers, body, 5000, true)) || {};
      for (const p of j.policies || []) policies.push(p);
      const nxt = String(((j.page || {}).cursor) || "");
      if (!nxt || nxt === cursor) break;
      cursor = nxt;
    }
    const out = [];
    for (const p of policies) {
      if (!p || !p.canBeLoan) continue;
      const s = String(p.currency || "").toUpperCase().trim();
      if (s && !out.includes(s)) out.push(s);
    }
    if (!out.length) throw new Error("empty korbit lending currencies");
    return out;
  }

  async function lendingFetchBithumb() {
    const headers = { Origin: "https://www.bithumb.com", Referer: "https://www.bithumb.com/" };
    const j = await httpJsonEx("GET", "https://gw.bithumb.com/exchange/v1/lending/downturn/available-coins", headers, "", 5000, true);
    const codes = (((j || {}).data) || {}).lendAvailableCoins || [];
    if (!codes.length) throw new Error("empty bithumb lending coins");
    const now = Date.now() / 1000;
    const cachedMap = readJsonLS(BITHUMB_CODE_MAP_KEY);
    let code_map = {};
    let mapFresh = false;
    if (cachedMap && cachedMap.map && typeof cachedMap.map === "object") {
      code_map = cachedMap.map;
      mapFresh = (now - Number(cachedMap.ts || 0)) < BITHUMB_CODE_MAP_TTL;
    }
    if (!Object.keys(code_map).length || !mapFresh) {
      try {
        const ri = await httpJsonEx("GET", "https://gw.bithumb.com/exchange/v1/comn/intro", headers, "", 6000, true);
        const coinList = (((ri || {}).data) || {}).coinList || [];
        const fresh = {};
        for (const c of coinList) {
          const ct = String((c || {}).coinType || "").trim();
          const cs = String((c || {}).coinSymbol || "").toUpperCase().trim();
          if (ct && cs) fresh[ct] = cs;
        }
        if (Object.keys(fresh).length) {
          code_map = fresh;
          writeJsonLS(BITHUMB_CODE_MAP_KEY, { ts: now, map: fresh });
        }
      } catch (e) {}
    }
    if (!Object.keys(code_map).length) throw new Error("bithumb coin code map unavailable");
    const out = [];
    for (const c of codes) {
      const s = code_map[String(c)];
      if (s && !out.includes(s)) out.push(s);
    }
    if (!out.length) throw new Error("bithumb lending symbols unmapped");
    return out;
  }

  let lendingInflight = null;
  async function getLendingInfo(allowFetch, force) {
    const now = Date.now() / 1000;
    const cachedRaw = readJsonLS(LENDING_CACHE_KEY);
    const cached = (cachedRaw && cachedRaw.exchanges && typeof cachedRaw.exchanges === "object") ? cachedRaw : null;
    if (cached) {
      const age = now - Number(cached.ts || 0);
      if (!force && age < LENDING_TTL) return [cached.exchanges, Number(cached.ts || 0)];
    }
    if (!allowFetch) {
      if (cached) return [cached.exchanges, Number(cached.ts || 0)];
      return [buildLendingStaticAll(), 0];
    }
    if (lendingInflight && !force) return lendingInflight;
    const task = (async () => {
      const c2 = readJsonLS(LENDING_CACHE_KEY);
      if (!force && c2 && c2.exchanges && (Date.now() / 1000 - Number(c2.ts || 0)) < LENDING_TTL) {
        return [c2.exchanges, Number(c2.ts || 0)];
      }
      const prev = (cached && cached.exchanges) ? cached.exchanges : {};
      const results = {};
      results.upbit = lendingStaticEntry("upbit");
      results.gopax = lendingStaticEntry("gopax");
      const liveRes = await pmap(LENDING_LIVE_EX, 3, async (ex) => {
        if (ex === "bithumb") return lendingFetchBithumb();
        if (ex === "korbit") return lendingFetchKorbit();
        if (ex === "coinone") return lendingFetchCoinone();
        throw new Error("no live source");
      });
      const vals = {};
      LENDING_LIVE_EX.forEach((ex, i) => {
        const r = liveRes[i];
        vals[ex] = r.ok ? r.value : r.error;
      });
      const stamp = fmtStamp(new Date());
      for (const ex of LENDING_LIVE_EX) {
        const base = LENDING_STATIC[ex];
        const val = vals[ex];
        const pe = prev && typeof prev[ex] === "object" ? prev[ex] : null;
        if (Array.isArray(val) && val.length) {
          results[ex] = {
            name: base.name, service: base.service, has_service: true,
            status: "ok", symbols: val, count: val.length,
            source: "live", basis: "실시간 API (" + stamp + ")",
            source_url: base.source_url,
            detail: (LENDING_LIVE_DETAIL[ex] || "공개 API") + " · 6시간 캐시",
          };
        } else if (pe && pe.status === "ok" && pe.symbols && pe.symbols.length) {
          results[ex] = Object.assign({}, pe, { source: "cache", detail: "실시간 API 갱신 실패 · 직전 조회 목록 사용" });
        } else {
          results[ex] = lendingStaticEntry(ex);
        }
      }
      const ordered = {};
      for (const ex of ["upbit", "bithumb", "korbit", "coinone", "gopax"]) if (results[ex]) ordered[ex] = results[ex];
      const ts = Date.now() / 1000;
      writeJsonLS(LENDING_CACHE_KEY, { ts: ts, exchanges: ordered });
      return [ordered, ts];
    })();
    lendingInflight = task;
    try { return await task; } finally { if (lendingInflight === task) lendingInflight = null; }
  }

  async function apiLendingCoins() {
    const res = await getLendingInfo(true, false);
    const exchanges = res[0], ts = res[1];
    return {
      ok: true,
      ts: ts,
      fetched_at: ts ? hhmmss(new Date(ts * 1000)) : "",
      ttl_sec: LENDING_TTL,
      exchanges: exchanges,
    };
  }

  // ---------- API endpoints ----------
  async function apiLoad() {
    let cached = readCache(25);
    if (cached === null || cached.v !== SNAPSHOT_V) cached = await fetchMarketSnapshot();
    const mkts = cached.markets || {};
    const hints = cached.network_hints || NETWORK_HINTS;
    const blockedPairs = cached.blocked_pairs || {};
    const exChains = cached.ex_chains || {};
    const lendingRes = await getLendingInfo(false, false);
    const payload = {
      exchanges: EXCHANGES,
      network_hints: hints,
      blocked_pairs: blockedPairs,
      ex_chains: exChains,
      lbank_verified: cached.lbank_verified || [],
      lending: lendingRes[0],
      fx: cached.fx,
      markets: mkts,
      coin_count: cached.coin_count || 0,
      errors: cached.errors || {},
      fetched_at: cached.fetched_at || "",
      fetched_ts: cached.fetched_ts || 0,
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
    const lendingRes = await getLendingInfo(false, false);
    return {
      ok: true,
      fx: snap.fx,
      markets: snap.markets,
      network_hints: snap.network_hints || NETWORK_HINTS,
      blocked_pairs: snap.blocked_pairs || {},
      lbank_verified: snap.lbank_verified || [],
      lending: lendingRes[0],
      coin_count: snap.coin_count || 0,
      errors: snap.errors || {},
      fetched_at: snap.fetched_at || hhmmss(),
      fetched_ts: snap.fetched_ts || 0,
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
      const order = ["upbit", "bithumb", "korbit", "coinone", "gopax", "binance", "okx", "bitget", "gateio", "lbank", "bingx", "xt"];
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
    } else if (ex === "gopax") {
      // 고팍스는 동시 연결 3개부터 429를 주므로 호출부에서 동시 2개로 제한하고, 여기서도 429만 한 번 더 시도한다.
      let d = {};
      for (let attempt = 0; attempt < 2; attempt++) {
        const res = await httpText("https://api.gopax.co.kr/trading-pairs/" + s + "-KRW/book", 4000);
        if (res.status === 429 && attempt === 0) { await sleep(200); continue; }
        if (res.status >= 400) throw new Error("HTTP " + res.status);
        d = JSON.parse(res.text) || {};
        break;
      }
      // 호가 배열 형식: [주문ID, 가격, 수량, 타임스탬프(ms)]
      asks = (d.ask || []).filter((x) => Array.isArray(x) && x.length >= 3 && toNum(x[1]) > 0 && toNum(x[2]) > 0).map((x) => [toNum(x[1]), toNum(x[2])]);
      bids = (d.bid || []).filter((x) => Array.isArray(x) && x.length >= 3 && toNum(x[1]) > 0 && toNum(x[2]) > 0).map((x) => [toNum(x[1]), toNum(x[2])]);
      // 고팍스는 한쪽 호가만 있어도 그대로 반환한다(매수=asks, 매도=bids 방향별 계산).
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
    return { asks: asks.slice(0, DEPTH), bids: bids.slice(0, DEPTH) };
  }

  // 고팍스 호가창 동시 호출 2개 제한 세마포어
  let gopaxSemActive = 0;
  const gopaxSemQueue = [];
  function gopaxSemAcquire() {
    if (gopaxSemActive < 2) { gopaxSemActive++; return Promise.resolve(); }
    return new Promise((resolve) => gopaxSemQueue.push(resolve));
  }
  function gopaxSemRelease() {
    const next = gopaxSemQueue.shift();
    if (next) next(); else gopaxSemActive = Math.max(0, gopaxSemActive - 1);
  }

  const OB_CACHE = new Map(); // "ex|sym" -> {ts, data}

  function fetchOneOrderbookCached(ex, sym, maxAgeMs) {
    if (maxAgeMs === undefined) maxAgeMs = 8000;
    const key = ex + "|" + sym;
    const now = Date.now();
    const hit = OB_CACHE.get(key);
    if (hit && now - hit.ts < maxAgeMs) return Promise.resolve(hit.data);
    const run = async () => {
      let data;
      if (ex === "gopax") {
        await gopaxSemAcquire();
        try { data = await fetchOneOrderbook(ex, sym); } finally { gopaxSemRelease(); }
      } else {
        data = await fetchOneOrderbook(ex, sym);
      }
      OB_CACHE.set(key, { ts: Date.now(), data: data });
      return data;
    };
    return run();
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

  const BOOK_PRIORITY = {
    gopax: 0, lbank: 1, gateio: 2, binance: 3, upbit: 4, xt: 5,
    bithumb: 6, korbit: 7, bingx: 8, bitget: 9, coinone: 10, okx: 11,
  };

  async function apiDepthBatch(body) {
    const pairs = ((body && body.pairs) || []).slice(0, 40);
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
      const entries = Array.from(needed.entries()).sort((a, b) => {
        const pa = Object.prototype.hasOwnProperty.call(BOOK_PRIORITY, a[1][0]) ? BOOK_PRIORITY[a[1][0]] : 99;
        const pb = Object.prototype.hasOwnProperty.call(BOOK_PRIORITY, b[1][0]) ? BOOK_PRIORITY[b[1][0]] : 99;
        if (pa !== pb) return pa - pb;
        return a[1][1] < b[1][1] ? -1 : (a[1][1] > b[1][1] ? 1 : 0);
      });
      // 엘뱅크가 낀 경로의 종목 체인·컨트랙트를 호가 조회와 병렬로 데운다(6시간 캐시)
      const lbankSyms = Array.from(new Set(entries.filter((e) => e[1][0] === "lbank").map((e) => e[1][1]))).sort();
      const lbPromise = lbankSyms.length ? lbankFetchAssetsBatch(lbankSyms, LBANK_ASSET_ROUTE_MAX, 1.5, 8).catch(() => null) : null;
      const deadline = Date.now() + 5000;
      const results = await pmap(entries, 20, async (entry) => {
        const ex = entry[1][0];
        const sym = entry[1][1];
        const rem = deadline - Date.now();
        if (rem <= 0) return null;
        const p = fetchOneOrderbookCached(ex, sym);
        p.catch(() => {});
        let timer = null;
        try {
          const data = await Promise.race([
            p,
            new Promise((_, rej) => { timer = setTimeout(() => rej(new Error("timeout")), rem); }),
          ]);
          return data;
        } catch (e) {
          return { asks: [], bids: [] };
        } finally {
          if (timer) clearTimeout(timer);
        }
      });
      if (lbPromise) { try { await lbPromise; } catch (e) {} }
      entries.forEach((entry, i) => {
        const r = results[i];
        fetched.set(entry[0], (r && r.ok && r.value) ? r.value : { asks: [], bids: [] });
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

  // ======================= 🌍 해외 전용(글로벌↔글로벌) 알트 아비트라지 =======================
  // 기존 472종(국내 상장 공통 코인) 스냅샷과 분리된 별도 경로.
  // 해외 5개 거래소(바이낸스·OKX·비트겟·게이트·엘뱅크)의 전체 USDT 현물 교집합(>=2곳) 중
  // 국내 미상장(기존 스냅샷 외) 알트를 실제 오더북으로 검증해 돌려준다.
  const GLOBAL_ONLY_EXCHANGES = ["binance", "okx", "bitget", "gateio", "lbank"];
  const GLOBAL_ONLY_SCAN_TTL = 45;
  const GLOBAL_ONLY_RESULT_TTL = 30;
  const GLOBAL_ONLY_DEFAULT_TOP = 24;
  const GLOBAL_ONLY_BOOK_BUDGET = 2.4;
  const GLOBAL_ONLY_SCAN_BUDGET = 2.5;
  const STOCK_TOKEN_NAME_RE = /tokeni[sz]ed|bstocks|xstock|\(reality\)|pre-?ipo/i;
  const STOCK_TOKEN_TAGS = new Set(["stocks", "gstocks", "xstocks"]);

  function isStockToken(sym, names, tags) {
    for (const t of tags || []) if (STOCK_TOKEN_TAGS.has(String(t || "").trim().toLowerCase())) return true;
    for (const n of names || []) { if (n && STOCK_TOKEN_NAME_RE.test(String(n))) return true; }
    return false;
  }

  const GO_CHAIN_ALIAS = {
    TONCOIN: "TON", CCHAIN: "AVAX", POLYGON: "POL", ADACARDANO: "ADA", ARBITRUMONE: "ARB",
    BASE: "BASE", BASEMAINNET: "BASE", OPBNB: "OPBNB", LUNC: "TERRA", LUNCCLASSIC: "TERRA",
    TERRACLASSIC: "TERRA", TERRA2: "TERRA", MGO: "MANGO", MANGO: "MANGO",
  };
  function goNormChain(raw) {
    let s = String(raw || "").replace(/\([^)]*\)/g, " ").replace(/\[[^\]]*\]/g, " ").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    if (!s) return null;
    if (Object.prototype.hasOwnProperty.call(GO_CHAIN_ALIAS, s)) return GO_CHAIN_ALIAS[s];
    if (s === "ERC20") return "ETH";
    if (s === "TRC20") return "TRX";
    if (s === "BEP20") return "BSC";
    return normChain(s);
  }
  function goPickFee(fees) {
    const vals = [];
    for (const x of fees) if (x !== null && x !== undefined && Number.isFinite(Number(x))) vals.push(Number(x));
    return vals.length ? Math.min.apply(null, vals) : null;
  }

  async function goFetchBinance() {
    const [rb, rv, rn] = await Promise.allSettled([
      httpJson("https://data-api.binance.vision/api/v3/ticker/bookTicker", 6000, true),
      httpSoftJson("https://data-api.binance.vision/api/v3/ticker/24hr", 6000),
      httpSoftJson("https://www.binance.com/bapi/capital/v1/public/capital/getNetworkCoinAll", 6000),
    ]);
    if (rb.status === "rejected") throw rb.reason;
    const vol_map = {};
    const vJson = rv.status === "fulfilled" ? rv.value : null;
    if (Array.isArray(vJson)) {
      for (const x of vJson) {
        const s = x.symbol || "";
        if (s.endsWith("USDT")) { try { vol_map[s] = toNum(x.quoteVolume); } catch (e) {} }
      }
    }
    const net_map = {};
    const nJson = rn.status === "fulfilled" ? rn.value : null;
    if (nJson && Array.isArray(nJson.data)) {
      for (const c of nJson.data) {
        const coin = String(c.coin || "").toUpperCase();
        if (!coin) continue;
        const chains = {};
        let depAny = false, wdAny = false;
        const fees = [];
        for (const ch of c.networkList || []) {
          const nc = goNormChain(ch.network || ch.networkDisplay);
          if (!nc || nc === "FIATMONEY") continue;
          let dep = Boolean(ch.depositEnable) && !Boolean(ch.depositHideEnable);
          let wd = Boolean(ch.withdrawEnable) && !Boolean(ch.withdrawHideEnable);
          let fee = null;
          if (ch.withdrawFee !== null && ch.withdrawFee !== undefined && ch.withdrawFee !== "") {
            const fv = Number(ch.withdrawFee);
            if (Number.isFinite(fv)) fee = fv;
          }
          let contract = cleanContract(ch.contractAddress);
          const prev = chains[nc];
          if (prev) {
            dep = dep || prev[0];
            wd = wd || prev[1];
            fee = goPickFee([prev[2], fee]);
            contract = prev[3] || contract;
          }
          chains[nc] = [dep, wd, fee, contract];
          depAny = depAny || dep;
          wdAny = wdAny || wd;
          if (wd && fee !== null) fees.push(fee);
        }
        if (Object.keys(chains).length) {
          net_map[coin] = { dep: depAny, wd: wdAny, fee: goPickFee(fees), chains: chains, name: c.name || null };
        }
      }
    }
    const out = {};
    for (const x of rb.value || []) {
      const s = x.symbol || "";
      if (!s.endsWith("USDT") || s.length <= 4) continue;
      const sym = s.slice(0, -4).toUpperCase();
      const ask = toNum(x.askPrice);
      const bid = toNum(x.bidPrice);
      if (!(ask > 0 && bid > 0)) continue;
      const meta = net_map[sym];
      let dep, wd, fee, chains, name, depKnown, wdKnown;
      if (meta) { dep = meta.dep; wd = meta.wd; fee = meta.fee; chains = meta.chains; name = meta.name; depKnown = true; wdKnown = true; }
      else { dep = null; wd = null; fee = null; chains = {}; name = null; depKnown = false; wdKnown = false; }
      out[sym] = { ask: ask, bid: bid, vol: round2((vol_map[s] || 0) / 1e5), dep: dep, wd: wd, depKnown: depKnown, wdKnown: wdKnown, fee: fee, chains: chains, name: name };
    }
    return out;
  }

  async function goFetchOkx() {
    const j = await httpJson("https://www.okx.com/api/v5/market/tickers?instType=SPOT", 6000, true);
    const out = {};
    for (const x of (j && j.data) || []) {
      const inst = x.instId || "";
      if (!inst.endsWith("-USDT") || inst.length <= 5) continue;
      const sym = inst.slice(0, -5).toUpperCase();
      const p = toNum(x.last);
      const ask = toNum(firstTruthy(x.askPx, p, 0));
      const bid = toNum(firstTruthy(x.bidPx, p, 0));
      if (!(ask > 0 && bid > 0)) continue;
      out[sym] = { ask: ask, bid: bid, vol: round2(toNum(x.volCcy24h) / 1e5), dep: null, wd: null, depKnown: false, wdKnown: false, fee: null, chains: {}, name: null };
    }
    return out;
  }

  async function goFetchBitget() {
    const [rt, rs] = await Promise.allSettled([
      httpJson("https://api.bitget.com/api/v2/spot/market/tickers", 6000, true),
      httpSoftJson("https://api.bitget.com/api/v2/spot/public/coins", 6000),
    ]);
    if (rt.status === "rejected") throw rt.reason;
    const status_map = {};
    const sJson = rs.status === "fulfilled" ? rs.value : null;
    if (sJson && Array.isArray(sJson.data)) {
      for (const c of sJson.data) {
        const sym = String(c.coin || "").toUpperCase();
        if (!sym) continue;
        const chains = {};
        let depAny = false, wdAny = false;
        const fees = [];
        for (const ch of c.chains || []) {
          const nc = goNormChain(ch.chain);
          if (!nc) continue;
          let dep = isTrueStr(ch.rechargeable);
          let wd = isTrueStr(ch.withdrawable);
          let fee = null;
          if (ch.withdrawFee !== null && ch.withdrawFee !== undefined && ch.withdrawFee !== "") {
            const fv = Number(ch.withdrawFee);
            if (Number.isFinite(fv)) fee = fv;
          }
          let contract = cleanContract(ch.contractAddress);
          const prev = chains[nc];
          if (prev) {
            dep = dep || prev[0];
            wd = wd || prev[1];
            fee = goPickFee([prev[2], fee]);
            contract = prev[3] || contract;
          }
          chains[nc] = [dep, wd, fee, contract];
          depAny = depAny || dep;
          wdAny = wdAny || wd;
          if (wd && fee !== null) fees.push(fee);
        }
        if (Object.keys(chains).length) {
          status_map[sym] = { dep: depAny, wd: wdAny, fee: goPickFee(fees), chains: chains, name: null };
        }
      }
    }
    const out = {};
    for (const x of (rt.value && rt.value.data) || []) {
      const s = x.symbol || "";
      if (!s.endsWith("USDT") || s.length <= 4) continue;
      const sym = s.slice(0, -4).toUpperCase();
      const p = toNum(x.lastPr);
      const ask = toNum(firstTruthy(x.askPr, p, 0));
      const bid = toNum(firstTruthy(x.bidPr, p, 0));
      if (!(ask > 0 && bid > 0)) continue;
      const meta = status_map[sym];
      let dep, wd, fee, chains, depKnown, wdKnown;
      if (meta) { dep = meta.dep; wd = meta.wd; fee = meta.fee; chains = meta.chains; depKnown = true; wdKnown = true; }
      else { dep = null; wd = null; fee = null; chains = {}; depKnown = false; wdKnown = false; }
      out[sym] = { ask: ask, bid: bid, vol: round2(toNum(x.usdtVolume) / 1e5), dep: dep, wd: wd, depKnown: depKnown, wdKnown: wdKnown, fee: fee, chains: chains, name: null };
    }
    return out;
  }

  async function goFetchGateio() {
    const [rt, rs] = await Promise.allSettled([
      httpJson("https://api.gateio.ws/api/v4/spot/tickers", 6000, true),
      httpSoftJson("https://api.gateio.ws/api/v4/spot/currencies", 6000),
    ]);
    if (rt.status === "rejected") throw rt.reason;
    const status_map = {};
    const sJson = rs.status === "fulfilled" ? rs.value : null;
    if (Array.isArray(sJson)) {
      for (const c of sJson) {
        const sym = String(c.currency || "").toUpperCase();
        if (!sym) continue;
        const delisted = Boolean(c.delisted || c.trade_disabled);
        const chains = {};
        let depAny = false, wdAny = false;
        for (const ch of c.chains || []) {
          const nc = goNormChain(ch.name);
          if (!nc) continue;
          let dep = !delisted && !Boolean(ch.deposit_disabled);
          let wd = !delisted && !Boolean(ch.withdraw_disabled);
          let contract = cleanContract(ch.addr);
          const prev = chains[nc];
          if (prev) {
            dep = dep || prev[0];
            wd = wd || prev[1];
            contract = prev[3] || contract;
          }
          chains[nc] = [dep, wd, null, contract];
          depAny = depAny || dep;
          wdAny = wdAny || wd;
        }
        const hasFlags = (c.deposit_disabled !== null && c.deposit_disabled !== undefined) || (c.withdraw_disabled !== null && c.withdraw_disabled !== undefined);
        if (!Object.keys(chains).length && hasFlags) {
          depAny = !delisted && !Boolean(c.deposit_disabled);
          wdAny = !delisted && !Boolean(c.withdraw_disabled);
        }
        const cats = (c.category || []).filter((t) => t).map((t) => String(t).trim().toLowerCase());
        if (Object.keys(chains).length || hasFlags || cats.length) {
          status_map[sym] = { dep: Boolean(depAny), wd: Boolean(wdAny), fee: null, chains: chains, name: c.name || null, tags: cats };
        }
      }
    }
    const out = {};
    for (const x of rt.value || []) {
      const cp = x.currency_pair || "";
      if (!cp.endsWith("_USDT") || cp.length <= 5) continue;
      const sym = cp.slice(0, -5).toUpperCase();
      const p = toNum(x.last);
      const ask = toNum(firstTruthy(x.lowest_ask, p, 0));
      const bid = toNum(firstTruthy(x.highest_bid, p, 0));
      if (!(ask > 0 && bid > 0)) continue;
      const meta = status_map[sym];
      let dep, wd, chains, name, tags, depKnown, wdKnown;
      if (meta) { dep = meta.dep; wd = meta.wd; chains = meta.chains; name = meta.name; tags = meta.tags || []; depKnown = true; wdKnown = true; }
      else { dep = null; wd = null; chains = {}; name = null; tags = []; depKnown = false; wdKnown = false; }
      out[sym] = { ask: ask, bid: bid, vol: round2(toNum(x.quote_volume) / 1e5), dep: dep, wd: wd, depKnown: depKnown, wdKnown: wdKnown, fee: null, chains: chains, name: name, tags: tags };
    }
    return out;
  }

  async function goFetchLbank() {
    const ts = Date.now();
    const [rt, rs] = await Promise.allSettled([
      httpJson("https://api.lbkex.com/v2/ticker/24hr.do?symbol=all&_=" + ts, 7000, true),
      httpSoftJson("https://api.lbkex.com/v2/withdrawConfigs.do?_=" + ts, 7000),
    ]);
    if (rt.status === "rejected") throw rt.reason;
    const status_map = {};
    const sJson = rs.status === "fulfilled" ? rs.value : null;
    if (sJson && Array.isArray(sJson.data)) {
      for (const item of sJson.data || []) {
        const sym = String(item.assetCode || "").toUpperCase();
        if (!sym) continue;
        if (!status_map[sym]) status_map[sym] = { chains: {}, has_entry: true };
        const ent = status_map[sym];
        const nc = goNormChain(item.chain);
        if (!nc) continue;
        let wd = Boolean(item.canWithDraw);
        let fee = null;
        if (item.fee !== null && item.fee !== undefined && item.fee !== "") {
          const fv = Number(item.fee);
          if (Number.isFinite(fv)) fee = fv;
        }
        const prev = ent.chains[nc];
        if (prev) {
          wd = wd || prev[0];
          fee = goPickFee([prev[1], fee]);
        }
        ent.chains[nc] = [wd, fee];
      }
    }
    const out = {};
    for (const x of (rt.value && rt.value.data) || []) {
      const s = x.symbol || "";
      if (!s.endsWith("_usdt") || s.length <= 5) continue;
      const sym = s.slice(0, -5).toUpperCase();
      const tk = x.ticker || {};
      const p = toNum(tk.latest);
      const v = toNum(tk.turnover);
      if (p <= 0) continue;
      const meta = status_map[sym];
      let chains, dep, wd, fee, depKnown, wdKnown;
      if (meta && meta.has_entry) {
        chains = {};
        let wdAny = false;
        const fees = [];
        for (const [nc, arr] of Object.entries(meta.chains)) {
          const w = arr[0], f = arr[1];
          chains[nc] = [null, w, f, null];
          wdAny = wdAny || w;
          if (w && f !== null) fees.push(f);
        }
        dep = null; wd = wdAny; depKnown = false; wdKnown = true;
        fee = goPickFee(fees);
      } else {
        chains = {}; dep = null; wd = null; fee = null; depKnown = false; wdKnown = false;
      }
      out[sym] = { ask: p, bid: p, vol: round2(v / 1e5), dep: dep, wd: wd, depKnown: depKnown, wdKnown: wdKnown, fee: fee, chains: chains, name: null };
    }
    return out;
  }

  async function goFetchAllMarkets() {
    const fns = { binance: goFetchBinance, okx: goFetchOkx, bitget: goFetchBitget, gateio: goFetchGateio, lbank: goFetchLbank };
    const keys = Object.keys(fns);
    const out = {};
    const errors = {};
    // 전체 대기 시간 제한: 느린 거래소 하나가 요청 전체를 끌지 않게 2.5초 마감(끝난 거래소는 그대로 사용)
    await new Promise((resolve) => {
      let done = 0, finished = false;
      const finish = () => { if (!finished) { finished = true; resolve(); } };
      const timer = setTimeout(finish, GLOBAL_ONLY_SCAN_BUDGET * 1000);
      keys.forEach((k) => {
        Promise.resolve().then(() => fns[k]()).then(
          (v) => { out[k] = v || {}; },
          (e) => { out[k] = {}; errors[k] = errMsg(e).slice(0, 140); }
        ).then(() => {
          done++;
          if (done === keys.length) { clearTimeout(timer); finish(); }
        });
      });
    });
    for (const k of keys) {
      if (!Object.prototype.hasOwnProperty.call(out, k)) { out[k] = {}; errors[k] = "timeout"; }
    }
    return [out, errors];
  }

  let goScanCache = null; // {ts(ms), data}
  let goResultCache = null; // {ts(ms), sig, payload}

  async function goBuildScan() {
    const t0 = Date.now();
    const res = await goFetchAllMarkets();
    const mkts = res[0], errors = res[1];
    const counts = {};
    for (const exk of GLOBAL_ONLY_EXCHANGES) {
      for (const [sym, m] of Object.entries(mkts[exk] || {})) {
        if (toNum(m.ask) > 0 && toNum(m.bid) > 0) counts[sym] = (counts[sym] || 0) + 1;
      }
    }
    const common = new Set(Object.keys(counts).filter((s) => counts[s] >= 2));
    const slim = {};
    for (const exk of GLOBAL_ONLY_EXCHANGES) {
      slim[exk] = {};
      for (const [sym, m] of Object.entries(mkts[exk] || {})) if (common.has(sym)) slim[exk][sym] = m;
    }
    const payload = {
      v: 2,
      ts: Date.now() / 1000,
      fetched_at: hhmmss(),
      markets: slim,
      counts: {},
      common_count: common.size,
      errors: errors,
      elapsed_ms: Date.now() - t0,
    };
    for (const exk of GLOBAL_ONLY_EXCHANGES) payload.counts[exk] = Object.keys(mkts[exk] || {}).length;
    const anyVal = GLOBAL_ONLY_EXCHANGES.some((k) => Object.keys(slim[k] || {}).length > 0);
    if (anyVal && Object.keys(errors).length === 0) goScanCache = { ts: Date.now(), data: payload };
    return payload;
  }

  async function goGetScan(force) {
    const now = Date.now();
    if (!force && goScanCache && goScanCache.data && goScanCache.data.v === 2 && (now - goScanCache.ts) < GLOBAL_ONLY_SCAN_TTL * 1000) {
      const mk = goScanCache.data.markets || {};
      if (Object.values(mk).some((d) => Object.keys(d || {}).length > 0)) return [goScanCache.data, true];
    }
    return [await goBuildScan(), false];
  }

  function goLoadIdentitiesFast() {
    if (IDENTITY_CACHE.contracts && IDENTITY_CACHE.names && IDENTITY_CACHE.cmc && IDENTITY_CACHE.chains) {
      return [IDENTITY_CACHE.contracts, IDENTITY_CACHE.names, IDENTITY_CACHE.cmc, IDENTITY_CACHE.chains];
    }
    return [new Map(), new Map(), new Map(), new Map()];
  }

  function goHint(sym, buyM, sellM) {
    if (Object.prototype.hasOwnProperty.call(NETWORK_HINTS, sym)) return NETWORK_HINTS[sym].slice();
    const chainNames = [];
    for (const src of [buyM.chains || {}, sellM.chains || {}]) for (const k of Object.keys(src)) chainNames.push(k);
    const upper = chainNames.filter((c) => c).map((c) => String(c).toUpperCase().replace(/[^A-Z0-9]/g, ""));
    for (const [keys, val] of CHAIN_SPEED_RULES) {
      for (const uc of upper) {
        if (keys.some((k) => uc.includes(k))) return val.slice();
      }
    }
    if (upper.length) return [upper[0], "~1~3분", 500];
    return [sym + " 네트워크", "~1~3분", 500];
  }

  function goNameConflict(sym, n1Raw, n2Raw) {
    if (!n1Raw || !n2Raw) return false;
    const sl = String(sym).toLowerCase().replace(/[^a-z0-9]/g, "");
    const n1 = normTokName(n1Raw);
    const n2 = normTokName(n2Raw);
    if (!n1 || !n2) return false;
    if (n1 === sl || n2 === sl) return false;
    const aliases = KNOWN_ALIASES[sym];
    if (aliases && aliases.has(n1) && aliases.has(n2)) return false;
    if (n1.includes(n2) || n2.includes(n1)) return false;
    const w1 = normTokWords(n1Raw), w2 = normTokWords(n2Raw);
    if (setsIntersect(w1, w2)) return false;
    return true;
  }

  function goCheckIdentity(it, scan, contracts, names, cmc, idChains) {
    const sym = it.sym;
    const buyEx = it.buy_ex, sellEx = it.sell_ex;
    const bm = ((scan.markets || {})[buyEx] || {})[sym] || {};
    const sm = ((scan.markets || {})[sellEx] || {})[sym] || {};

    const side = (exk, m) => {
      const chains = {};
      for (const [nc, arr] of Object.entries(m.chains || {})) {
        try {
          const dep = arr[0] === null || arr[0] === undefined ? null : Boolean(arr[0]);
          const wd = arr[1] === null || arr[1] === undefined ? null : Boolean(arr[1]);
          const caddr = arr.length > 3 ? arr[3] : null;
          chains[nc] = { dep: dep, wd: wd, contract: caddr };
        } catch (e) { continue; }
      }
      const idc = idChains.get(exk + "|" + sym);
      if (idc) {
        for (const nc of idc.wd || []) if (!chains[nc]) chains[nc] = { dep: false, wd: true, contract: null };
        for (const nc of idc.dep || []) if (!chains[nc]) chains[nc] = { dep: true, wd: false, contract: null };
      }
      const cs = new Set();
      for (const ent of Object.values(chains)) if (ent.contract) cs.add(ent.contract);
      for (const c of contracts.get(exk + "|" + sym) || []) if (c) cs.add(c);
      return [chains, cs];
    };

    const bs = side(buyEx, bm), ss = side(sellEx, sm);
    const bChains = bs[0], bContracts = bs[1], sChains = ss[0], sContracts = ss[1];

    const c1 = new Set(cmc.get(buyEx + "|" + sym) || []);
    const c2 = new Set(cmc.get(sellEx + "|" + sym) || []);
    const cmcMatch = setsIntersect(c1, c2);
    const cmcConflict = Boolean(c1.size && c2.size && !cmcMatch);
    const contractMatch = setsIntersect(bContracts, sContracts);
    const contractConflict = Boolean(bContracts.size && sContracts.size && !contractMatch);

    const n1 = names.get(buyEx + "|" + sym) || bm.name;
    const n2 = names.get(sellEx + "|" + sym) || sm.name;
    const nameMatch = Boolean(n1 && n2 && !goNameConflict(sym, n1, n2));
    const nameConflict = goNameConflict(sym, n1, n2);

    let evidence = "";
    if (cmcMatch) evidence = "CMC ID 일치";
    else if (contractMatch) evidence = "컨트랙트 일치";
    else if (nameMatch) evidence = "토큰명 일치";

    if (cmcConflict) return { ok: false, kind: "identity", reason: "동명이인(CMC ID 불일치)" };
    if (contractConflict) return { ok: false, kind: "identity", reason: "컨트랙트 불일치(다른 토큰)" };
    if (nameConflict && !(cmcMatch || contractMatch)) return { ok: false, kind: "identity", reason: "토큰 이름 불일치(동명이인)" };

    const buyWdKnown = Boolean(bm.wdKnown);
    const sellDepKnown = Boolean(sm.depKnown);
    const buyWd = new Set();
    for (const [nc, ent] of Object.entries(bChains)) if (buyWdKnown ? ent.wd === true : true) buyWd.add(nc);
    const sellDep = new Set();
    for (const [nc, ent] of Object.entries(sChains)) if (sellDepKnown ? ent.dep === true : true) sellDep.add(nc);

    if (buyWdKnown && sellDepKnown) {
      if (buyWd.size && sellDep.size) {
        const common = Array.from(buyWd).filter((x) => sellDep.has(x)).sort();
        if (!common.length) return { ok: false, kind: "network", reason: "공통 입출금 네트워크 없음" };
        return { ok: true, kind: null, reason: "", net_status: "confirmed", common_nets: common, network_warn: "", identity_evidence: evidence };
      }
      return { ok: true, kind: null, reason: "", net_status: "unconfirmed", common_nets: [], network_warn: "네트워크·컨트랙트 미확인", identity_evidence: evidence };
    }
    const common = (buyWd.size && sellDep.size) ? Array.from(buyWd).filter((x) => sellDep.has(x)).sort() : [];
    const unknown = [];
    if (!buyWdKnown) unknown.push(EXCHANGES[buyEx].name + " 출금");
    if (!sellDepKnown) unknown.push(EXCHANGES[sellEx].name + " 입금");
    let warn;
    if (common.length) warn = "네트워크 " + common.slice(0, 2).join("/") + "는 겹치나 " + unknown.join("·") + " 가능 상태 미확인";
    else warn = "네트워크·컨트랙트 미확인";
    return { ok: true, kind: null, reason: "", net_status: "unconfirmed", common_nets: common, network_warn: warn, identity_evidence: evidence };
  }

  function goMatchDepth(it, buyBook, sellBook, amount, usdtAsk, usdtBid) {
    const buyEx = it.buy_ex, sellEx = it.sell_ex;
    const feeBuy = toNum(EXCHANGES[buyEx].fee_pct || 0.10) / 100.0;
    const feeSell = toNum(EXCHANGES[sellEx].fee_pct || 0.10) / 100.0;
    const asks = [];
    for (const row of (buyBook.asks || []).slice(0, 30)) {
      const p = toNum(row[0]), q = toNum(row[1]);
      const pk = p * usdtAsk;
      if (pk > 0 && q > 0) asks.push([pk, q, p]);
    }
    const bids = [];
    for (const row of (sellBook.bids || []).slice(0, 30)) {
      const p = toNum(row[0]), q = toNum(row[1]);
      const pk = p * usdtBid;
      if (pk > 0 && q > 0) bids.push([pk, q, p]);
    }
    if (!asks.length || !bids.length) return null;
    asks.sort((a, b) => a[0] - b[0]);
    bids.sort((a, b) => b[0] - a[0]);
    let i = 0, j = 0;
    let remA = asks[0][1];
    let remB = bids[0][1];
    let remBudget = Math.max(0, toNum(amount));
    let totalQty = 0, totalBuy = 0, totalSell = 0, totalFee = 0;
    let totalBuyUsdt = 0, totalSellUsdt = 0, totalFeeUsdt = 0;
    let maxAi = -1, maxBi = -1;
    while (i < asks.length && j < bids.length && remBudget > 1) {
      const askK = asks[i][0], bidK = bids[j][0];
      const askU = asks[i][2], bidU = bids[j][2];
      const effBuy = askK * (1 + feeBuy);
      const effSell = bidK * (1 - feeSell);
      if (effSell <= effBuy) break;
      const dq = Math.min(remA, remB, remBudget / askK);
      if (dq <= 1e-12) break;
      totalQty += dq;
      totalBuy += dq * askK;
      totalSell += dq * bidK;
      totalFee += dq * (askK * feeBuy + bidK * feeSell);
      totalBuyUsdt += dq * askU;
      totalSellUsdt += dq * bidU;
      totalFeeUsdt += dq * (askU * feeBuy + bidU * feeSell);
      maxAi = i; maxBi = j;
      remA -= dq;
      remB -= dq;
      remBudget -= dq * askK;
      if (remA <= 1e-12) { i++; remA = i < asks.length ? asks[i][1] : 0; }
      if (remB <= 1e-12) { j++; remB = j < bids.length ? bids[j][1] : 0; }
    }
    if (totalQty <= 0 || maxAi < 0 || maxBi < 0) return null;
    const wdFeeCoin = it.wd_fee_coin;
    let fixedWd, fixedWdUsdt;
    if (wdFeeCoin !== null && wdFeeCoin !== undefined) {
      fixedWd = Math.round(toNum(wdFeeCoin) * asks[0][0]);
      fixedWdUsdt = toNum(wdFeeCoin) * asks[0][2];
    } else {
      const hint = it.hint || [];
      fixedWd = Math.round(hint.length > 2 ? toNum(hint[2]) : 500);
      fixedWdUsdt = usdtAsk > 0 ? (fixedWd / usdtAsk) : 0;
    }
    const netProfit = Math.round(totalSell - totalBuy - totalFee - fixedWd);
    if (netProfit <= 0) return null;
    const netProfitUsdt = totalSellUsdt - totalBuyUsdt - totalFeeUsdt - fixedWdUsdt;
    const netRoi = totalBuy > 0 ? (netProfit / totalBuy) * 100.0 : 0;
    return {
      noBook: false,
      totalQty: totalQty,
      totalBuyKrw: totalBuy,
      totalSellKrw: totalSell,
      fixedWdKrw: fixedWd,
      netProfitKrw: netProfit,
      netRoiPct: netRoi,
      isFullCap: totalBuy >= amount * 0.995,
      maxMatchedAskIdx: maxAi,
      maxMatchedBidIdx: maxBi,
      ticksBuy: maxAi + 1,
      ticksSell: maxBi + 1,
      maxBuyRaw: asks[maxAi][2],
      maxBuyKrw: asks[maxAi][0],
      minSellRaw: bids[maxBi][2],
      minSellKrw: bids[maxBi][0],
      totalBuyUsdt: round8(totalBuyUsdt),
      totalSellUsdt: round8(totalSellUsdt),
      feeUsdt: round8(totalFeeUsdt),
      fixedWdUsdt: round8(fixedWdUsdt),
      netProfitUsdt: round8(netProfitUsdt),
    };
  }

  function round8(x) { return Math.round(x * 1e8) / 1e8; }

  async function goBuildResult(scan, amount, outlierPct, topN, usdtAsk, usdtBid) {
    const t0 = Date.now();
    const markets = scan.markets || {};
    const exs = GLOBAL_ONLY_EXCHANGES;
    const snap = readRawSnapshot();
    const krSyms = new Set();
    if (snap) {
      for (const d of Object.values(snap.markets || {})) {
        if (d && typeof d === "object") for (const k of Object.keys(d)) krSyms.add(k);
      }
    }
    const allSyms = new Set();
    for (const exk of exs) for (const k of Object.keys(markets[exk] || {})) allSyms.add(k);

    const ids = goLoadIdentitiesFast();
    const contracts = ids[0], names = ids[1], cmc = ids[2], idChains = ids[3];
    let goLbankEntries = {};
    try { goLbankEntries = lbankAssetEntries(); } catch (e) { goLbankEntries = {}; }

    let krExcluded = 0;
    let globalOnlySyms = 0;
    let stockExcluded = 0;
    const stockExcludedSyms = [];
    let prefilterPairs = 0;
    let outlierExcluded = 0;
    let statusExcluded = 0;
    let priceAnomalyExcluded = 0;
    const itemsEst = [];
    for (const sym of allSyms) {
      if (krSyms.has(sym)) { krExcluded++; continue; }
      const rows = {};
      for (const exk of exs) if (markets[exk] && markets[exk][sym]) rows[exk] = markets[exk][sym];
      const rowKeys = Object.keys(rows);
      if (rowKeys.length < 2) continue;
      const symNames = [];
      const symTags = [];
      for (const exk of rowKeys) {
        const m = rows[exk];
        if (m.name) symNames.push(m.name);
        const idnName = names.get(exk + "|" + sym);
        if (idnName) symNames.push(idnName);
        if (m.tags) for (const tg of m.tags) symTags.push(tg);
      }
      if (isStockToken(sym, symNames, symTags)) {
        stockExcluded++;
        stockExcludedSyms.push(sym);
        continue;
      }
      globalOnlySyms++;
      // 가격 괴리 규칙(전 거래소 공통): 중앙값 대비 3배 이상 차이 나는데 같은 컨트랙트 확인이 없는 쌍은 스킵
      const mids = {};
      for (const exk of rowKeys) {
        const m0 = rows[exk];
        const a0 = toNum(m0.ask), b0 = toNum(m0.bid);
        const p0 = (a0 > 0 && b0 > 0) ? (a0 + b0) / 2.0 : (a0 || b0);
        if (p0 > 0) mids[exk] = p0;
      }
      let symMed = 0;
      if (Object.keys(mids).length >= 2) {
        const sv = Object.values(mids).sort((a, b) => a - b);
        const nSv = sv.length;
        symMed = nSv % 2 ? sv[(nSv - 1) / 2] : (sv[nSv / 2 - 1] + sv[nSv / 2]) / 2.0;
      }
      const rowContracts = {};
      for (const exk of rowKeys) {
        const m0 = rows[exk];
        const cs0 = new Set();
        for (const arr of Object.values(m0.chains || {})) {
          try { if (arr && arr.length > 3 && arr[3]) cs0.add(arr[3]); } catch (e) {}
        }
        for (const c0 of (contracts.get(exk + "|" + sym) || [])) if (c0) cs0.add(c0);
        rowContracts[exk] = cs0;
      }
      if (rows.lbank) {
        const lent = goLbankEntries[sym];
        if (lent && lent.chains) {
          for (const lv of Object.values(lent.chains)) if (lv && lv.ct) rowContracts.lbank.add(lv.ct);
        }
      }
      for (const buyEx of rowKeys) {
        const bm = rows[buyEx];
        for (const sellEx of rowKeys) {
          if (buyEx === sellEx) continue;
          const sm = rows[sellEx];
          const ask = toNum(bm.ask);
          const bid = toNum(sm.bid);
          if (ask <= 0 || bid <= 0) continue;
          if (symMed > 0 && mids[buyEx] > 0 && mids[sellEx] > 0) {
            const p1 = mids[buyEx], p2 = mids[sellEx];
            const hi = p1 >= p2 ? p1 : p2, lo = p1 >= p2 ? p2 : p1;
            if (lo > 0) {
              const ratio = hi / lo;
              const medOff = (p1 / symMed < 0.33 || p1 / symMed > 3.0 || p2 / symMed < 0.33 || p2 / symMed > 3.0);
              if (ratio < 0.33 || ratio > 3.0 || medOff) {
                const cb = rowContracts[buyEx] || new Set(), cs2 = rowContracts[sellEx] || new Set();
                if (!(cb.size && cs2.size && setsIntersect(cb, cs2))) { priceAnomalyExcluded++; continue; }
              }
            }
          }
          if (bm.wdKnown && bm.wd === false) { statusExcluded++; continue; }
          if (sm.depKnown && sm.dep === false) { statusExcluded++; continue; }
          const buyKrw = ask * usdtAsk;
          const sellKrw = bid * usdtBid;
          if (sellKrw <= buyKrw) continue;
          const gross = ((sellKrw - buyKrw) / buyKrw) * 100.0;
          if (outlierPct && outlierPct > 0 && gross >= outlierPct) { outlierExcluded++; continue; }
          const hint = goHint(sym, bm, sm);
          const feeCoin = bm.fee;
          let wdKrw, wdSrc;
          if (feeCoin !== null && feeCoin !== undefined) {
            wdKrw = Math.round(toNum(feeCoin) * buyKrw);
            wdSrc = "api";
          } else {
            wdKrw = hint.length > 2 ? toNum(hint[2]) : 500;
            wdSrc = "estimate";
          }
          const wdPct = amount > 0 ? (wdKrw / amount) * 100.0 : 0;
          const buyFee = toNum(EXCHANGES[buyEx].fee_pct || 0.10);
          const sellFee = toNum(EXCHANGES[sellEx].fee_pct || 0.10);
          const netPct = gross - buyFee - sellFee - wdPct;
          if (netPct <= 0.005) continue;
          const netKrw = Math.round((amount * netPct) / 100.0);
          if (netKrw <= 0) continue;
          prefilterPairs++;
          itemsEst.push({
            sym: sym, buy_ex: buyEx, sell_ex: sellEx,
            buy_ask: ask, sell_bid: bid,
            buy_krw: buyKrw, sell_krw: sellKrw,
            buy_vol: toNum(bm.vol), sell_vol: toNum(sm.vol),
            min_vol: Math.min(toNum(bm.vol), toNum(sm.vol)),
            gross_pct: gross, net_pct_est: netPct,
            est_net_krw: netKrw,
            buy_fee_pct: buyFee, sell_fee_pct: sellFee,
            wd_fee_coin: (feeCoin !== null && feeCoin !== undefined) ? toNum(feeCoin) : null,
            wd_fee_krw: wdKrw, wd_fee_source: wdSrc,
            hint: hint,
            buy_dep: bm.dep, buy_dep_known: Boolean(bm.depKnown),
            buy_wd: bm.wd, buy_wd_known: Boolean(bm.wdKnown),
            sell_dep: sm.dep, sell_dep_known: Boolean(sm.depKnown),
            sell_wd: sm.wd, sell_wd_known: Boolean(sm.wdKnown),
          });
        }
      }
    }

    itemsEst.sort((a, b) => (b.est_net_krw - a.est_net_krw) || (b.net_pct_est - a.net_pct_est));
    const cap = Math.max(1, Math.min(30, Math.trunc(topN)));
    const top = [];
    const pairCnt = {};
    const symCnt = {};
    for (const it of itemsEst) {
      const pk = it.buy_ex + "|" + it.sell_ex;
      if ((pairCnt[pk] || 0) >= 3 || (symCnt[it.sym] || 0) >= 2) continue;
      top.push(it);
      pairCnt[pk] = (pairCnt[pk] || 0) + 1;
      symCnt[it.sym] = (symCnt[it.sym] || 0) + 1;
      if (top.length >= cap) break;
    }
    if (top.length < cap) {
      const picked = new Set(top);
      for (const it of itemsEst) {
        if (picked.has(it)) continue;
        top.push(it);
        if (top.length >= cap) break;
      }
    }

    let identityBlocked = 0, networkBlocked = 0;
    const blockedReasons = {};
    const checked = [];
    for (const it of top) {
      const chk = goCheckIdentity(it, scan, contracts, names, cmc, idChains);
      if (!chk.ok) {
        if (chk.kind === "identity") identityBlocked++; else networkBlocked++;
        const rsn = chk.reason || "blocked";
        blockedReasons[rsn] = (blockedReasons[rsn] || 0) + 1;
        continue;
      }
      it.net_status = chk.net_status || "unconfirmed";
      it.common_nets = chk.common_nets || [];
      it.network_warn = chk.network_warn || "";
      it.identity_evidence = chk.identity_evidence || "";
      checked.push(it);
    }

    const needed = new Map();
    for (const it of checked) {
      needed.set(it.buy_ex + "|" + it.sym, [it.buy_ex, it.sym]);
      needed.set(it.sell_ex + "|" + it.sym, [it.sell_ex, it.sym]);
    }
    const books = new Map();
    if (needed.size) {
      const entries = Array.from(needed.entries()).sort((a, b) => {
        const pa = Object.prototype.hasOwnProperty.call(BOOK_PRIORITY, a[1][0]) ? BOOK_PRIORITY[a[1][0]] : 99;
        const pb = Object.prototype.hasOwnProperty.call(BOOK_PRIORITY, b[1][0]) ? BOOK_PRIORITY[b[1][0]] : 99;
        if (pa !== pb) return pa - pb;
        return a[1][1] < b[1][1] ? -1 : (a[1][1] > b[1][1] ? 1 : 0);
      });
      const deadline = Date.now() + GLOBAL_ONLY_BOOK_BUDGET * 1000;
      const results = await pmap(entries, 20, async (entry) => {
        const rem = deadline - Date.now();
        if (rem <= 0) return null;
        const p = fetchOneOrderbook(entry[1][0], entry[1][1]);
        p.catch(() => {});
        let timer = null;
        try {
          const data = await Promise.race([p, new Promise((_, rej) => { timer = setTimeout(() => rej(new Error("timeout")), rem); })]);
          return data;
        } catch (e) {
          return { asks: [], bids: [] };
        } finally {
          if (timer) clearTimeout(timer);
        }
      });
      entries.forEach((entry, i) => {
        const r = results[i];
        books.set(entry[0], (r && r.ok && r.value) ? r.value : { asks: [], bids: [] });
      });
    }

    const outItems = [];
    for (const it0 of checked) {
      const it = Object.assign({}, it0);
      const bb = books.get(it.buy_ex + "|" + it.sym) || {};
      const sb = books.get(it.sell_ex + "|" + it.sym) || {};
      if (!(bb.asks && bb.asks.length) || !(sb.bids && sb.bids.length)) continue;
      const m = goMatchDepth(it, bb, sb, amount, usdtAsk, usdtBid);
      if (!m) continue;
      it.wd_fee_krw = m.fixedWdKrw;
      it.matched = m;
      it.wd_fee_usdt = m.fixedWdUsdt;
      it.buy_usdt = it.buy_ask;
      it.sell_usdt = it.sell_bid;
      it.buy_price_usdt = m.maxBuyRaw;
      it.sell_price_usdt = m.minSellRaw;
      it.net_profit_usdt = m.netProfitUsdt;
      it.buy_amount_usdt = m.totalBuyUsdt;
      it.sell_amount_usdt = m.totalSellUsdt;
      it.fee_usdt = m.feeUsdt;
      it.buy_krw = Math.round(it.buy_krw * 1e4) / 1e4;
      it.sell_krw = Math.round(it.sell_krw * 1e4) / 1e4;
      it.gross_pct = Math.round(it.gross_pct * 1e4) / 1e4;
      it.net_pct_est = Math.round(it.net_pct_est * 1e4) / 1e4;
      outItems.push(it);
    }
    outItems.sort((a, b) => (b.matched.netProfitKrw - a.matched.netProfitKrw) || (b.matched.netRoiPct - a.matched.netRoiPct));

    const stats = {
      exchanges: scan.counts || {},
      common_count: scan.common_count || 0,
      kr_syms_excluded: krExcluded,
      global_only_syms: globalOnlySyms,
      stock_excluded: stockExcluded,
      stock_excluded_syms: stockExcludedSyms.sort(),
      prefilter_pairs: prefilterPairs,
      outlier_excluded: outlierExcluded,
      status_excluded: statusExcluded,
      price_anomaly_excluded: priceAnomalyExcluded,
      top_checked: top.length,
      identity_blocked: identityBlocked,
      network_blocked: networkBlocked,
      blocked_reasons: blockedReasons,
      identity_passed: checked.length,
      books_requested: needed.size,
      books_fetched: Array.from(books.values()).filter((b) => (b.asks && b.asks.length) || (b.bids && b.bids.length)).length,
      positive_count: outItems.length,
      elapsed_ms: Date.now() - t0,
      errors: scan.errors || {},
    };
    return [outItems, stats];
  }

  async function apiGlobalOnlyArbs(params) {
    const tStart = Date.now();
    let amount = toNum(params.get("amount_krw") || 1000000) || 1000000;
    amount = Math.max(100000, Math.min(amount, 1e11));
    let outlier = params.get("outlier") !== null && params.get("outlier") !== undefined && params.get("outlier") !== "" ? Number(params.get("outlier")) : 15;
    if (!Number.isFinite(outlier)) outlier = 15;
    if (outlier <= 0 || outlier > 30) outlier = 30;
    let topN = parseInt(params.get("top") || GLOBAL_ONLY_DEFAULT_TOP, 10);
    if (!Number.isFinite(topN)) topN = GLOBAL_ONLY_DEFAULT_TOP;
    topN = Math.max(10, Math.min(30, topN));

    const snap = readRawSnapshot();
    let upRow = null;
    let fx = 0;
    if (snap) {
      upRow = ((snap.markets || {}).upbit || {}).USDT || null;
      fx = toNum(snap.fx || 0);
    }
    const upAsk = (upRow && upRow.length > 1 && upRow[0]) ? toNum(upRow[0]) : 0;
    const upBid = (upRow && upRow.length > 1 && upRow[1]) ? toNum(upRow[1]) : 0;
    let usdtAsk = params.get("usdt_ask") ? toNum(params.get("usdt_ask")) : (upAsk || fx || 1340.0);
    let usdtBid = params.get("usdt_bid") ? toNum(params.get("usdt_bid")) : (upBid || fx || 1340.0);
    if (!(usdtAsk > 0)) usdtAsk = 1340.0;
    if (!(usdtBid > 0)) usdtBid = usdtAsk;

    const sig = Math.round(amount) + "|" + outlier + "|" + topN + "|" + usdtAsk.toFixed(2) + "|" + usdtBid.toFixed(2);
    if (goResultCache && goResultCache.sig === sig && (Date.now() - goResultCache.ts) < GLOBAL_ONLY_RESULT_TTL * 1000) {
      return { ok: true, cached: true, server_ms: Date.now() - tStart, __payload: goResultCache.payload };
    }

    const scanRes = await goGetScan(false);
    const scan = scanRes[0], scanCached = scanRes[1];
    if (!Object.values(scan.markets || {}).some((d) => Object.keys(d || {}).length > 0)) {
      return { __status: 502, __body: { ok: false, error: "해외 5개 거래소 시세를 불러오지 못했습니다.", errors: scan.errors || {}, stats: { elapsed_ms: Date.now() - tStart } } };
    }
    const br = await goBuildResult(scan, amount, outlier, topN, usdtAsk, usdtBid);
    const items = br[0], stats = br[1];
    stats.scan_cached = Boolean(scanCached);
    stats.scan_elapsed_ms = scan.elapsed_ms || 0;
    stats.server_ms = Date.now() - tStart;
    const payload = {
      sig: sig,
      fetched_at: scan.fetched_at || hhmmss(),
      ts: Date.now() / 1000,
      params: { amount_krw: Math.round(amount), outlier_pct: outlier, top: topN, usdt_ask: round2(usdtAsk), usdt_bid: round2(usdtBid) },
      stats: stats,
      items: items,
    };
    goResultCache = { ts: Date.now(), sig: sig, payload: payload };
    return { ok: true, cached: false, server_ms: Date.now() - tStart, __payload: payload };
  }

  // ---------- 기록 (기존 30k+ sqlite -> localStorage, 6시간 자동 삭제·즐겨찾기 고정) ----------
  const LOGS_KEY = "arb_logs_30k";
  const LOGS_SEQ_KEY = "arb_logs_30k_seq";
  const LOG_KEEP_LIMIT = 300;
  const LOG_MERGE_COOLDOWN_SEC = 600;
  const LOG_TTL_SEC = 6 * 3600;
  let logsMem = null;
  let logSeq = 0;

  function loadLogs() {
    if (logsMem) return logsMem;
    try {
      const j = JSON.parse(localStorage.getItem(LOGS_KEY) || "[]");
      logsMem = Array.isArray(j) ? j : [];
    } catch (e) { logsMem = []; }
    for (const r of logsMem) {
      if (r.pinned === undefined) r.pinned = 0;
      if (r.buy_avg_krw === undefined) r.buy_avg_krw = 0;
      if (r.sell_avg_krw === undefined) r.sell_avg_krw = 0;
    }
    try { logSeq = Number(localStorage.getItem(LOGS_SEQ_KEY) || "0") || 0; } catch (e) { logSeq = 0; }
    for (const r of logsMem) if (Number(r.id) > logSeq) logSeq = Number(r.id);
    return logsMem;
  }
  function saveLogs() {
    try { localStorage.setItem(LOGS_KEY, JSON.stringify(logsMem || [])); } catch (e) {}
    try { localStorage.setItem(LOGS_SEQ_KEY, String(logSeq)); } catch (e) {}
  }

  function apiLogs30k() {
    const nowTs = Date.now() / 1000;
    let logs = loadLogs();
    const before = logs.length;
    logs = logs.filter((x) => !((Number(x.pinned || 0) === 0) && Number(x.ts) <= nowTs - LOG_TTL_SEC));
    logsMem = logs;
    const cachedSnap = readCache(3600) || {};
    const bpMap = cachedSnap.blocked_pairs || {};
    const filtered = [];
    const badIds = new Set();
    const sorted = logs.slice().sort((a, b) => Number(b.ts) - Number(a.ts));
    for (const d of sorted) {
      const bp = bpMap[d.sym] || [];
      if (bp.includes(d.buy_ex + "|" + d.sell_ex) || bp.includes(d.sell_ex + "|" + d.buy_ex)) badIds.add(d.id);
      else filtered.push({
        id: d.id, pair_key: d.pair_key, sym: d.sym, buy_ex: d.buy_ex, sell_ex: d.sell_ex,
        amount_krw: d.amount_krw, buy_krw: d.buy_krw, sell_krw: d.sell_krw,
        buy_avg_krw: Number(d.buy_avg_krw || 0), sell_avg_krw: Number(d.sell_avg_krw || 0),
        qty: d.qty, net_profit_krw: d.net_profit_krw, net_roi_pct: d.net_roi_pct,
        seen_at: d.seen_at, ts: d.ts, pinned: Number(d.pinned || 0),
      });
    }
    if (badIds.size) logsMem = logsMem.filter((x) => !badIds.has(x.id));
    if (logsMem.length !== before || badIds.size) saveLogs();
    return { ok: true, logs: filtered };
  }

  function apiLog30k(body) {
    const items = (body && body.items) || [];
    if (!items.length) return { ok: true, saved: 0, updated: 0 };
    const cachedSnap = readCache(3600) || {};
    const bpMap = cachedSnap.blocked_pairs || {};
    const nowTs = Date.now() / 1000;
    const nowStr = fmtSeenAt(new Date());
    let logs = loadLogs();
    logs = logs.filter((x) => !((Number(x.pinned || 0) === 0) && Number(x.ts) <= nowTs - LOG_TTL_SEC));
    logsMem = logs;
    let saved = 0, updated = 0;
    for (const it of items.slice(0, 60)) {
      const sym = String((it && it.sym) || "").trim().toUpperCase();
      const buyEx = String((it && it.buy_ex) || "").trim().toLowerCase();
      const sellEx = String((it && it.sell_ex) || "").trim().toLowerCase();
      const netProfit = Math.round(Number((it && it.net_profit_krw) || 0));
      if (!Number.isFinite(netProfit)) continue;
      if (!sym || !EXCHANGES[buyEx] || !EXCHANGES[sellEx] || netProfit <= 0) continue;
      const bp = bpMap[sym] || [];
      if (bp.includes(buyEx + "|" + sellEx) || bp.includes(sellEx + "|" + buyEx)) continue;
      const amount_krw = Math.trunc(Number(it.amount_krw) || 0);
      const buy_krw = Math.trunc(Number(it.buy_krw) || 0);
      const sell_krw = Math.trunc(Number(it.sell_krw) || 0);
      const qty = toNum(it.qty);
      const net_roi_pct = toNum(it.net_roi_pct);
      let buy_avg = toNum(it.buy_avg_krw);
      let sell_avg = toNum(it.sell_avg_krw);
      if (!(buy_avg > 0) && qty > 0) buy_avg = buy_krw / qty;
      if (!(sell_avg > 0) && qty > 0) sell_avg = sell_krw / qty;
      const pairKey = sym + "|" + buyEx + "|" + sellEx;
      let prev = null;
      for (const r of logs) if (r.pair_key === pairKey && (!prev || Number(r.ts) > Number(prev.ts))) prev = r;
      if (prev && (nowTs - Number(prev.ts)) < LOG_MERGE_COOLDOWN_SEC) {
        if (netProfit > Number(prev.net_profit_krw)) {
          prev.amount_krw = amount_krw; prev.buy_krw = buy_krw; prev.sell_krw = sell_krw;
          prev.buy_avg_krw = buy_avg; prev.sell_avg_krw = sell_avg; prev.qty = qty;
          prev.net_profit_krw = netProfit; prev.net_roi_pct = net_roi_pct;
          prev.seen_at = nowStr; prev.ts = nowTs;
          saved++; updated++;
        }
      } else {
        logSeq++;
        logs.push({
          id: logSeq, pair_key: pairKey, sym: sym, buy_ex: buyEx, sell_ex: sellEx,
          amount_krw: amount_krw, buy_krw: buy_krw, sell_krw: sell_krw,
          buy_avg_krw: buy_avg, sell_avg_krw: sell_avg, qty: qty,
          net_profit_krw: netProfit, net_roi_pct: net_roi_pct,
          seen_at: nowStr, ts: nowTs, pinned: 0,
        });
        saved++;
      }
    }
    const pinned = logs.filter((x) => Number(x.pinned || 0) === 1);
    const nonPinned = logs.filter((x) => Number(x.pinned || 0) !== 1)
      .sort((a, b) => Number(b.ts) - Number(a.ts))
      .slice(0, LOG_KEEP_LIMIT);
    logsMem = pinned.concat(nonPinned);
    saveLogs();
    return { ok: true, saved: saved, updated: updated, total: logsMem.length };
  }

  function apiLogPin(body) {
    let logId = 0;
    try { logId = Math.trunc(Number((body && body.id) || 0)); } catch (e) { logId = 0; }
    if (logId <= 0) return { __status: 400, __body: { ok: false, error: "invalid id" } };
    const logs = loadLogs();
    const row = logs.find((x) => Number(x.id) === logId);
    if (!row) return { __status: 404, __body: { ok: false, error: "not found" } };
    let newPinned;
    if (body && body.pinned !== undefined && body.pinned !== null) newPinned = Number(body.pinned) ? 1 : 0;
    else newPinned = Number(row.pinned || 0) ? 0 : 1;
    row.pinned = newPinned;
    saveLogs();
    return { ok: true, id: logId, pinned: newPinned };
  }

  function apiLogsClear() {
    loadLogs();
    logsMem = [];
    saveLogs();
    return { ok: true };
  }

  function apiLogsDelete(body) {
    let logId = 0;
    try { logId = Math.trunc(Number((body && body.id) || 0)); } catch (e) { logId = 0; }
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
    let body = null;
    if (init && init.body) {
      try { body = typeof init.body === "string" ? JSON.parse(init.body) : init.body; } catch (e) { body = null; }
    }
    let data;
    if (path === "api/load") data = await apiLoad();
    else if (path === "api/prices") data = await apiPrices();
    else if (path === "api/chains") data = await apiChains();
    else if (path === "api/lending_coins") data = await apiLendingCoins();
    else if (path === "api/icon_map") data = apiIconMap();
    else if (path === "api/orderbook") data = await apiOrderbook(parsed.params);
    else if (path === "api/depth_batch") data = await apiDepthBatch(body);
    else if (path === "api/global_only_arbs") {
      data = await apiGlobalOnlyArbs(parsed.params);
      if (data && data.__payload) {
        const merged = Object.assign({ ok: true, cached: data.cached, server_ms: data.server_ms }, data.__payload);
        return makeResponse(200, merged);
      }
    }
    else if (path === "api/logs_30k") data = apiLogs30k();
    else if (path === "api/log_30k") data = apiLog30k(body);
    else if (path === "api/log_pin") data = apiLogPin(body);
    else if (path === "api/logs_30k_clear") data = apiLogsClear();
    else if (path === "api/logs_30k_delete") data = apiLogsDelete(body);
    else if (path === "api/cache_clear") {
      cacheSnap = null; inflightSnap = null; OB_CACHE.clear(); IDENTITY_CACHE.ts = 0;
      goScanCache = null; goResultCache = null; lendingInflight = null;
      for (const k of Object.keys(noticeMem)) delete noticeMem[k];
      lbankAssetMem.loaded = false; lbankAssetMem.entries = {};
      data = { ok: true, cleared: 0 };
    }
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
    lbank_verified: [],
    lending: buildLendingStaticAll(),
    fx: 1340,
    markets: {},
    coin_count: 0,
    errors: {},
    fetched_at: "",
    fetched_ts: 0,
  };

  initCacheFromStorage();

  window.__arbBackend = {
    EXCHANGES: EXCHANGES,
    NETWORK_HINTS: NETWORK_HINTS,
    apiLoad: apiLoad,
    apiPrices: apiPrices,
    apiChains: apiChains,
    apiLendingCoins: apiLendingCoins,
    apiIconMap: apiIconMap,
    apiOrderbook: apiOrderbook,
    apiDepthBatch: apiDepthBatch,
    apiGlobalOnlyArbs: apiGlobalOnlyArbs,
    apiLogs30k: apiLogs30k,
    apiLog30k: apiLog30k,
    apiLogPin: apiLogPin,
    apiLogsClear: apiLogsClear,
    apiLogsDelete: apiLogsDelete,
    fetchOneOrderbook: fetchOneOrderbook,
    readCache: readCache,
    clearMemoryCache: function () { cacheSnap = null; inflightSnap = null; OB_CACHE.clear(); IDENTITY_CACHE.ts = 0; goScanCache = null; goResultCache = null; for (const k of Object.keys(noticeMem)) delete noticeMem[k]; lbankAssetMem.loaded = false; lbankAssetMem.entries = {}; },
  };
})();
