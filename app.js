/* ══════════════════════════════════════════════════════
   TRADEBOT — app.js (Nobitex Real-Time Edition)
   بروزرسانی هر ۳ ثانیه - مستقیم از بازار ایران
   ══════════════════════════════════════════════════════ */

const app = (() => {

  const CRYPTO = [
    { id:'btc-irt',  sym:'BTC',  ico:'₿',  full:'Bitcoin',   unit:'BTC'  },
    { id:'eth-irt',  sym:'ETH',  ico:'Ξ',  full:'Ethereum',  unit:'ETH'  },
    { id:'bnb-irt',  sym:'BNB',  ico:'🔶', full:'BNB',       unit:'BNB'  },
    { id:'sol-irt',  sym:'SOL',  ico:'◎',  full:'Solana',    unit:'SOL'  },
    { id:'ada-irt',  sym:'ADA',  ico:'₳',  full:'Cardano',   unit:'ADA'  },
    { id:'doge-irt', sym:'DOGE', ico:'🐕', full:'Dogecoin',  unit:'DOGE' },
    { id:'avax-irt', sym:'AVAX', ico:'🔺', full:'Avalanche', unit:'AVAX' },
    { id:'ton-irt',  sym:'TON',  ico:'💎', full:'Toncoin',   unit:'TON'  },
  ];
  CRYPTO.forEach(c => c.pair = `${c.sym}/IRT`);

  const FIAT = [
    { id:'usdt-irt', sym:'USDT', ico:'💵', full:'تتر (دلار بازار)', usdRate: 1 },
    { id:'eur-irt',  sym:'EUR',  ico:'🇪🇺', full:'یورو',        usdRate: 1.08 },
    { id:'gbp-irt',  sym:'GBP',  ico:'🇬🇧', full:'پوند انگلیس',  usdRate: 1.27 },
    { id:'aed-irt',  sym:'AED',  ico:'🇦🇪', full:'درهم امارات',  usdRate: 0.272 },
    { id:'try-irt',  sym:'TRY',  ico:'🇹🇷', full:'لیر ترکیه',    usdRate: 0.031 },
  ];
  FIAT.forEach(f => { f.pair = `${f.sym}/تومان`; f.unit = 'تومان'; f.fiat = true; });

  let USDT_PRICE   = 60000; 
  let liveData     = {};
  let cur          = CRYPTO[0];
  let prices=[], candles=[], volumes=[], rsiH=[], macdH=[], macdSigH=[];
  let cBuf         = { o:0, h:-Infinity, l:Infinity, c:0, t:0 };
  const CTICKS     = 1, MAXP = 60; // در حالت ۳ ثانیه، هر تیک یک کندل کوچک می‌سازد
  let lastSig='wait', lastAn=null;
  let chartType    = 'line';
  let refreshTimer = null, refreshIv = 3000; 

  // استفاده از API نوبیتکس
  const NOBITEX_URL = 'https://api.nobitex.ir/market/stats';

  async function fetchAll() {
    setDot('yellow', 'در حال آپدیت...');
    try {
      // لیست ارزهای مورد نیاز برای ریکوئست
      const srcList = "btc,eth,bnb,sol,ada,doge,avax,ton,usdt";
      const res = await fetch(NOBITEX_URL, {
         method: 'POST',
         body: JSON.stringify({ srcCurrency: srcList, dstCurrency: "irt" }),
         headers: { 'Content-Type': 'application/json' }
      });
      
      const data = await res.json();
      
      if (data.status === 'ok' && data.stats) {
        // نوبیتکس قیمت را به ریال می‌دهد، تبدیل به تومان (/10)
        if (data.stats['usdt-irt']) {
          USDT_PRICE = parseFloat(data.stats['usdt-irt'].latest) / 10;
        }

        Object.keys(data.stats).forEach(pair => {
          const d = data.stats[pair];
          liveData[pair] = {
            price: parseFloat(d.latest) / 10,
            chg:   parseFloat(d.dayChange),
            h24:   parseFloat(d.dayHigh) / 10,
            l24:   parseFloat(d.dayLow) / 10,
            vol:   parseFloat(d.volumeSrc),
            isNobitex: true
          };
        });

        // محاسبه ارزهای فیات بر اساس تتر
        FIAT.forEach(f => {
          if (f.id !== 'usdt-irt') {
             liveData[f.id] = { price: USDT_PRICE * f.usdRate, chg: liveData['usdt-irt']?.chg || 0 };
          }
        });

        refreshGridPrices();
        updateMarket(); // رسم نمودار با داده واقعی
        setBanner('ok', `✅ متصل به نوبیتکس — آخرین بروزرسانی: ${timeNow()}`);
        setDot('green', 'زنده (۳ ثانیه)');
        set('usdPill',    F.t(USDT_PRICE));
        set('lastUp',     timeNow());
      }
    } catch (err) {
      console.error(err);
      setDot('red', 'خطای شبکه');
    }
  }

  function buildGrids() {
    mkGrid('cgrid', CRYPTO, 'crypto');
    mkGrid('fgrid', FIAT,   'fiat');
  }

  function mkGrid(elId, list, type) {
    const el = document.getElementById(elId);
    list.forEach(m => {
      const d = document.createElement('div');
      d.className = 'mitem' + (m === CRYPTO[0] ? ' sel' : '');
      d.id = 'mi-' + m.id;
      d.innerHTML = `
        <div class="mico">${m.ico}</div>
        <div class="minfo">
          <div class="mname">${m.pair}</div>
          <div class="mprice" id="mp-${m.id}">...</div>
        </div>
        <div class="mchg" id="mc-${m.id}">—</div>`;
      d.addEventListener('click', () => selectMkt(m, type));
      el.appendChild(d);
    });
  }

  function refreshGridPrices() {
    [...CRYPTO, ...FIAT].forEach(m => {
      const d = liveData[m.id]; if (!d) return;
      set('mp-' + m.id, F.t(d.price) + ' ت');
      const ce = document.getElementById('mc-' + m.id);
      if (ce) { ce.textContent = (d.chg >= 0 ? '+' : '') + d.chg.toFixed(2) + '%'; ce.className = 'mchg ' + (d.chg >= 0 ? 'up' : 'down'); }
    });
  }

  function switchTab(tab) {
    ['crypto','fiat'].forEach(t => {
      document.getElementById('tab-' + t)?.classList.remove('active');
      document.getElementById('panel-' + t)?.classList.remove('active');
    });
    document.getElementById('tab-' + tab).classList.add('active');
    document.getElementById('panel-' + tab).classList.add('active');
  }

  function selectMkt(m, type) {
    document.querySelectorAll('.mitem').forEach(e => e.classList.remove('sel','fsel'));
    document.getElementById('mi-' + m.id)?.classList.add('sel');
    cur = m;
    set('aIco', m.ico);
    set('aPair', m.pair);
    set('aTypeLbl', m.fiat ? 'ارز فیات' : 'رمزارز');
    resetState();
    updateMarket();
  }

  function resetState() {
    prices=[]; candles=[]; volumes=[]; rsiH=[]; macdH=[]; macdSigH=[];
    cBuf = { o:0, h:-Infinity, l:Infinity, c:0, t:0 };
    lastSig='wait';
    document.getElementById('lList').innerHTML = '';
  }

  function updateMarket() {
    const d = liveData[cur.id];
    if (!d || !d.price) return;
    const tp = d.price;

    // ثبت در تاریخچه برای نمودار
    prices.push(tp);
    volumes.push(d.vol || tp * 0.1);
    if (prices.length > MAXP) { prices.shift(); volumes.shift(); }

    // مدیریت کندل‌ها
    if (cBuf.t === 0) cBuf = { o:tp, h:tp, l:tp, c:tp, t:0 };
    cBuf.h = Math.max(cBuf.h, tp);
    cBuf.l = Math.min(cBuf.l, tp);
    cBuf.c = tp; cBuf.t++;
    
    if (cBuf.t >= CTICKS) {
      candles.push({ ...cBuf });
      if (candles.length > MAXP) candles.shift();
      cBuf = { o:tp, h:tp, l:tp, c:tp, t:0 };
    }

    // آپدیت UI اصلی
    set('priceUSD', F.t(tp) + ' تومان');
    set('priceToman', cur.fiat ? '' : `~$${F.usd(tp / USDT_PRICE)}`);
    
    const ce = document.getElementById('pChg');
    ce.textContent = (d.chg >= 0 ? '▲ +' : '▼ ') + d.chg.toFixed(2) + '%';
    ce.className   = 'price-chg ' + (d.chg >= 0 ? 'up' : 'down');

    set('volLive', F.vol(d.vol || 0));

    if (!cur.fiat) {
      set('hi24', F.t(d.h24) + ' ت');
      set('lo24', F.t(d.l24) + ' ت');
      set('vol24', F.vol(d.vol) + ' ' + cur.sym);
      set('chg24Num', (d.chg >= 0 ? '+' : '') + d.chg.toFixed(2) + '%');
    }

    // تحلیل تکنیکال واقعی
    const r = RSI(prices); rsiH.push(r); if (rsiH.length > MAXP) rsiH.shift();
    const mc = MACD(prices); macdH.push(mc); if (macdH.length > MAXP) macdH.shift();

    if (prices.length >= 5) {
      const an = analyze(prices, r, mc);
      updateSignal(an, tp);
    }
    
    drawAll();
  }

  /* ─── ابزارهای تحلیل تکنیکال ─── */
  function RSI(arr, p = 14) {
    if (arr.length < p + 1) return 50;
    let g = 0, l = 0;
    for (let i = arr.length - p; i < arr.length; i++) {
      const d = arr[i] - arr[i - 1];
      d > 0 ? g += d : l += Math.abs(d);
    }
    return 100 - (100 / (1 + (g / p) / (l / p || 1)));
  }

  function EMA(arr, p) {
    if (arr.length < p) return arr[arr.length - 1] || 0;
    const k = 2 / (p + 1);
    let e = arr.slice(0, p).reduce((a, b) => a + b, 0) / p;
    for (let i = p; i < arr.length; i++) e = arr[i] * k + e * (1 - k);
    return e;
  }

  function MACD(arr) { return EMA(arr, 12) - EMA(arr, 26); }

  function analyze(arr, r, mc) {
    let sc = 0, reasons = [];
    if (r < 35) { sc += 2; reasons.push('اشباع فروش'); }
    if (r > 65) { sc -= 2; reasons.push('اشباع خرید'); }
    if (mc > 0) { sc += 1; reasons.push('روند صعودی'); }
    if (mc < 0) { sc -= 1; reasons.push('روند نزولی'); }
    
    const sig = sc >= 1.5 ? 'buy' : sc <= -1.5 ? 'sell' : 'wait';
    const conf = Math.min(95, 40 + Math.abs(sc) * 15);
    return { sig, r, mc, reasons, conf };
  }

  function updateSignal(an, tp) {
    const sb = document.getElementById('sigBox');
    sb.className = 'sig-box ' + an.sig;
    set('sigTxt', an.sig === 'buy' ? 'سیگنال خرید' : an.sig === 'sell' ? 'سیگنال فروش' : 'در انتظار');
    set('sigWhy', an.reasons[0] || 'نوسان عادی بازار');
    set('sigTime', timeNow());
    set('confPct', Math.round(an.conf));
    document.getElementById('confBar').style.width = an.conf + '%';
    
    set('rsiNum', an.r.toFixed(1));
    set('macdNum', an.mc.toFixed(2));
    set('rsiLive', an.r.toFixed(0));
    set('macdLive', an.mc.toFixed(1));

    if (an.sig !== lastSig && an.sig !== 'wait') {
      addLog(an.sig, tp, an.reasons[0], an.conf);
      lastSig = an.sig;
    }
  }

  function addLog(type, tp, reason, conf) {
    const list = document.getElementById('lList');
    const item = document.createElement('div');
    item.className = 'litem';
    item.innerHTML = `<span>${type==='buy'?'🟢':'🔴'}</span><div><b>${type==='buy'?'خرید':'فروش'}</b> در ${F.t(tp)}ت <br><small>${reason} (${Math.round(conf)}%)</small></div><span class="ltm">${timeNow()}</span>`;
    list.prepend(item);
  }

  /* ─── ماشین حساب ─── */
  function calcQty() {
    const budget = parseFloat(document.getElementById('budInp').value) || 0;
    const risk = parseFloat(document.getElementById('riskInp').value) / 100;
    const sl = parseFloat(document.getElementById('slInp').value) / 100;
    const tp = liveData[cur.id]?.price || 0;
    
    if (!tp) return;
    const budIRT = document.getElementById('curInp').value === 'USDT' ? budget * USDT_PRICE : budget;
    
    const riskAmount = budIRT * risk;
    const qty = riskAmount / (tp * sl);
    
    set('bQ', F.vol(qty));
    set('bU', cur.sym);
    set('br1', F.t(budIRT));
    set('br2', F.t(riskAmount));
    set('br3', F.t(tp));
    set('br4', F.t(tp * (1 - sl)));
    set('br5', F.t(tp * (1 + sl * 2)));
    document.getElementById('qRes').classList.add('show');
  }

  /* ─── رسم نمودار ─── */
  function initCanvas(id) {
    const cv = document.getElementById(id), dpr = window.devicePixelRatio || 1;
    cv.width = cv.offsetWidth * dpr; cv.height = cv.offsetHeight * dpr;
    const cx = cv.getContext('2d'); cx.scale(dpr, dpr);
    return { cx, W: cv.offsetWidth, H: cv.offsetHeight };
  }

  function drawAll() {
    drawMain();
    drawSimple('rsiChart', rsiH, 0, 100, '#00c8f0');
    drawSimple('macdChart', macdH, -2, 2, '#ffd740');
    drawVol();
  }

  function drawMain() {
    const { cx, W, H } = initCanvas('mainChart');
    if (prices.length < 2) return;
    const p = { t:20, r:60, b:20, l:10 }, cw = W-p.l-p.r, ch = H-p.t-p.b;
    const mn = Math.min(...prices)*0.999, mx = Math.max(...prices)*1.001, rng = mx-mn;
    const X = i => p.l + (i / (MAXP-1)) * cw;
    const Y = v => p.t + ch - ((v-mn)/rng) * ch;

    if (chartType === 'candle' && candles.length > 1) {
      candles.forEach((c, i) => {
        const x = X(i), bull = c.c >= c.o;
        cx.strokeStyle = bull ? '#00e676' : '#ff3d71';
        cx.beginPath(); cx.moveTo(x, Y(c.h)); cx.lineTo(x, Y(c.l)); cx.stroke();
        cx.fillStyle = bull ? '#00e676' : '#ff3d71';
        cx.fillRect(x-2, Y(Math.max(c.o, c.c)), 4, Math.abs(Y(c.o)-Y(c.c))||1);
      });
    } else {
      cx.beginPath(); cx.strokeStyle = '#00c8f0'; cx.lineWidth = 2;
      prices.forEach((v, i) => i===0 ? cx.moveTo(X(i), Y(v)) : cx.lineTo(X(i), Y(v)));
      cx.stroke();
    }
  }

  function drawSimple(id, data, min, max, color) {
    const { cx, W, H } = initCanvas(id);
    if (data.length < 2) return;
    const X = i => (i / (MAXP-1)) * W;
    const Y = v => H - ((v - Math.min(...data)) / (Math.max(...data) - Math.min(...data) || 1)) * H;
    cx.beginPath(); cx.strokeStyle = color; cx.moveTo(0, Y(data[0]));
    data.forEach((v, i) => cx.lineTo(X(i), Y(v)));
    cx.stroke();
  }

  function drawVol() {
    const { cx, W, H } = initCanvas('volChart');
    const mx = Math.max(...volumes) || 1;
    volumes.forEach((v, i) => {
      const bh = (v/mx) * H;
      cx.fillStyle = 'rgba(58, 90, 122, 0.5)';
      cx.fillRect((i/MAXP)*W, H-bh, (W/MAXP)*0.8, bh);
    });
  }

  const F = {
    t: n => n ? n.toFixed(0).replace(/\B(?=(\d{3})+(?!\d))/g, ',') : '0',
    usd: n => n ? n.toFixed(2) : '0',
    vol: n => n >= 1e6 ? (n/1e6).toFixed(1)+'M' : n >= 1e3 ? (n/1e3).toFixed(1)+'K' : n.toFixed(1)
  };

  const set = (id, val) => { const e = document.getElementById(id); if (e) e.textContent = val; };
  const timeNow = () => new Date().toLocaleTimeString('fa-IR');
  const setBanner = (type, msg) => { const b = document.getElementById('apiBanner'); b.className = 'api-banner ' + type; set('apiMsg', msg); };
  const setDot = (clr, txt) => { document.getElementById('liveDot').className = 'dot ' + clr; set('liveTxt', txt); };

  return {
    init: () => {
      buildGrids();
      fetchAll();
      refreshTimer = setInterval(fetchAll, refreshIv);
      document.getElementById('calcBtn').onclick = calcQty;
      window.onresize = drawAll;
    },
    fetchAll,
    switchTab,
    setChartType: t => { chartType = t; drawAll(); },
    setRefreshInterval: v => {
      refreshIv = parseInt(v);
      clearInterval(refreshTimer);
      refreshTimer = setInterval(fetchAll, refreshIv);
      setDot('green', `بروزرسانی: ${v/1000} ثانیه`);
    }
  };
})();

document.addEventListener('DOMContentLoaded', app.init);
