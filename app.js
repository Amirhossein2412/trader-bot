/* ══════════════════════════════════════════════════════
   TRADEBOT — app.js
   
   روش دریافت قیمت واقعی — سازگار با GitHub Pages:
   
   ۱. ابتدا CoinGecko را مستقیم امتحان می‌کند
   ۲. اگر CORS بلاک شد، از allorigins.win (پروکسی رایگان) استفاده می‌کند
   ۳. اگر هر دو شکست خورد، داده‌های پیش‌فرض نمایش می‌دهد
   
   برای راه‌اندازی روی GitHub Pages:
   - فایل‌ها را push کنید
   - Settings > Pages > Branch: main / root را فعال کنید
   - آدرس: https://username.github.io/repo-name
   ══════════════════════════════════════════════════════ */

const app = (() => {

  /* ─── تعریف بازارها ────────────────────────── */
  const CRYPTO = [
    { id:'bitcoin',          sym:'BTC',  ico:'₿',  full:'Bitcoin',   unit:'BTC'  },
    { id:'ethereum',         sym:'ETH',  ico:'Ξ',  full:'Ethereum',  unit:'ETH'  },
    { id:'binancecoin',      sym:'BNB',  ico:'🔶', full:'BNB',       unit:'BNB'  },
    { id:'solana',           sym:'SOL',  ico:'◎',  full:'Solana',    unit:'SOL'  },
    { id:'cardano',          sym:'ADA',  ico:'₳',  full:'Cardano',   unit:'ADA'  },
    { id:'dogecoin',         sym:'DOGE', ico:'🐕', full:'Dogecoin',  unit:'DOGE' },
    { id:'avalanche-2',      sym:'AVAX', ico:'🔺', full:'Avalanche', unit:'AVAX' },
    { id:'the-open-network', sym:'TON',  ico:'💎', full:'Toncoin',   unit:'TON'  },
  ];
  CRYPTO.forEach(c => c.pair = `${c.sym}/تومان`);

  const FIAT = [
    { id:'usd', sym:'USD', ico:'🇺🇸', full:'دلار آمریکا',  usdRate:1      },
    { id:'eur', sym:'EUR', ico:'🇪🇺', full:'یورو',          usdRate:1.09   },
    { id:'gbp', sym:'GBP', ico:'🇬🇧', full:'پوند انگلیس',  usdRate:1.27   },
    { id:'aed', sym:'AED', ico:'🇦🇪', full:'درهم امارات',  usdRate:0.272  },
    { id:'try', sym:'TRY', ico:'🇹🇷', full:'لیر ترکیه',    usdRate:0.031  },
  ];
  FIAT.forEach(f => { f.pair = `${f.sym}/تومان`; f.unit = 'تومان'; f.fiat = true; });

  /* ─── قیمت‌های پیش‌فرض (اگر API در دسترس نبود) ── */
  const DEFAULTS = {
    'bitcoin':          { price:65000,  chg:1.2,   h24:66000, l24:64000, vol:28e9,  cap:1.28e12, ath:73750 },
    'ethereum':         { price:3400,   chg:-0.5,  h24:3450,  l24:3350,  vol:14e9,  cap:4.1e11,  ath:4891  },
    'binancecoin':      { price:580,    chg:0.8,   h24:590,   l24:572,   vol:1.8e9, cap:8.4e10,  ath:686   },
    'solana':           { price:170,    chg:2.1,   h24:175,   l24:165,   vol:3.2e9, cap:7.8e10,  ath:260   },
    'cardano':          { price:0.65,   chg:-1.1,  h24:0.67,  l24:0.63,  vol:4e8,   cap:2.3e10,  ath:3.09  },
    'dogecoin':         { price:0.18,   chg:3.2,   h24:0.19,  l24:0.17,  vol:8e8,   cap:2.6e10,  ath:0.74  },
    'avalanche-2':      { price:42,     chg:1.5,   h24:43,    l24:41,    vol:4e8,   cap:1.7e10,  ath:145   },
    'the-open-network': { price:5.8,    chg:0.9,   h24:5.9,   l24:5.7,   vol:2e8,   cap:1.4e10,  ath:8.25  },
  };

  /* ─── وضعیت برنامه ─────────────────────────── */
  let USD_IRR      = 62000;
  let liveData     = {};
  let cur          = CRYPTO[0];
  let prices=[], candles=[], volumes=[], rsiH=[], macdH=[], macdSigH=[];
  let cBuf         = { o:0, h:-Infinity, l:Infinity, c:0, t:0 };
  const CTICKS     = 4, MAXP = 60;
  let buyCnt=0, sellCnt=0, lastSig='wait', lastAn=null;
  let sHi=-Infinity, sLo=Infinity;
  let chartType    = 'line';
  let refreshTimer = null, simTimer = null, refreshIv = 30000;

  /* ─── دریافت قیمت از API ───────────────────── */
  const CG_URL = () => {
    const ids = CRYPTO.map(c => c.id).join(',');
    return `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${ids}&order=market_cap_desc&per_page=20&page=1&sparkline=false&price_change_percentage=24h`;
  };

  // allorigins.win = پروکسی رایگان که هم CoinGecko CORS رو حل می‌کنه هم روی GitHub Pages کار می‌کنه
  const PROXY_URL = () => `https://api.allorigins.win/get?url=${encodeURIComponent(CG_URL())}`;
  const ER_URL    = 'https://open.er-api.com/v6/latest/USD';

  async function safeFetch(url, timeout = 10000) {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeout) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  async function fetchAll() {
    setBanner('loading', 'در حال دریافت قیمت‌های واقعی از CoinGecko...');
    setDot('yellow', 'در حال بروزرسانی...');

    // دریافت نرخ دلار/تومان
    try {
      const er = await safeFetch(ER_URL, 8000);
      if (er?.rates?.IRR) USD_IRR = er.rates.IRR / 10;
    } catch (_) { /* نرخ پیش‌فرض */ }

    // دریافت قیمت کریپتو: ابتدا مستقیم، بعد از پروکسی
    let coinData = null;

    try {
      // روش اول: مستقیم از CoinGecko
      coinData = await safeFetch(CG_URL(), 10000);
    } catch (_) {
      try {
        // روش دوم: از طریق allorigins.win (برای GitHub Pages)
        const proxied = await safeFetch(PROXY_URL(), 12000);
        coinData = JSON.parse(proxied.contents);
      } catch (err) {
        setBanner('error', `⚠️ خطا در دریافت قیمت: ${err.message} — داده قبلی نمایش داده می‌شود`);
        setDot('red', 'خطا — داده قبلی');
        updateMarket();
        return;
      }
    }

    if (Array.isArray(coinData)) {
      coinData.forEach(c => {
        liveData[c.id] = {
          price: c.current_price,
          chg:   c.price_change_percentage_24h || 0,
          h24:   c.high_24h,
          l24:   c.low_24h,
          vol:   c.total_volume,
          cap:   c.market_cap,
          ath:   c.ath,
        };
      });
    }

    refreshGridPrices();
    updateMarket();
    setBanner('ok', `✅ قیمت واقعی — CoinGecko — دلار: ${F.t(USD_IRR)} تومان`);
    setDot('green', 'آنلاین — داده واقعی');
    set('usdPill',    F.t(USD_IRR));
    set('lastUpTime', 'بروز: ' + timeNow());
    set('lastUp',     timeNow());
  }

  /* ─── ساخت لیست بازارها ────────────────────── */
  function buildGrids() {
    CRYPTO.forEach(c => { liveData[c.id] = { ...DEFAULTS[c.id] }; });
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
          <div class="mfull">${m.full}</div>
          <div class="mprice" id="mp-${m.id}">...</div>
        </div>
        <div class="mchg" id="mc-${m.id}">—</div>`;
      d.addEventListener('click', () => selectMkt(m, type));
      el.appendChild(d);
    });
  }

  function refreshGridPrices() {
    CRYPTO.forEach(m => {
      const d = liveData[m.id]; if (!d) return;
      const tp = d.price * USD_IRR, chg = d.chg || 0;
      set('mp-' + m.id, F.t(tp) + ' ت');
      const ce = el('mc-' + m.id);
      if (ce) { ce.textContent = (chg >= 0 ? '+' : '') + chg.toFixed(2) + '%'; ce.className = 'mchg ' + (chg >= 0 ? 'up' : 'down'); }
    });
    FIAT.forEach(m => { set('mp-' + m.id, F.t(USD_IRR * m.usdRate) + ' ت'); });
  }

  /* ─── تغییر تب ──────────────────────────────── */
  function switchTab(tab) {
    ['crypto','fiat','qty'].forEach(t => {
      el('tab-' + t)?.classList.remove('active','fiat-tab');
      el('panel-' + t)?.classList.remove('active');
    });
    el('tab-' + tab)?.classList.add('active');
    if (tab === 'fiat') el('tab-fiat')?.classList.add('fiat-tab');
    el('panel-' + tab)?.classList.add('active');
  }

  /* ─── انتخاب بازار ──────────────────────────── */
  function selectMkt(m, type) {
    document.querySelectorAll('.mitem').forEach(e => e.classList.remove('sel','fsel'));
    el('mi-' + m.id)?.classList.add(type === 'fiat' ? 'fsel' : 'sel');
    cur = m;
    set('symLbl',  m.sym);
    set('fullLbl', m.full);
    set('aIco',    m.ico);
    set('aPair',   m.pair);
    const isFiat = !!m.fiat;
    const clr    = isFiat ? 'var(--purple)' : 'var(--accent)';
    css('aPair',    { color: clr });
    css('aTypeLbl', { color: clr, background: isFiat ? 'rgba(179,136,255,.1)' : 'rgba(0,200,240,.1)' });
    set('aTypeLbl', isFiat ? 'ارز فیات' : 'رمزارز');
    resetState();
    updateMarket();
  }

  function resetState() {
    prices=[]; candles=[]; volumes=[]; rsiH=[]; macdH=[]; macdSigH=[];
    cBuf = { o:0, h:-Infinity, l:Infinity, c:0, t:0 };
    buyCnt=0; sellCnt=0; sHi=-Infinity; sLo=Infinity; lastSig='wait'; lastAn=null;
    set('sBuy','0'); set('sSell','0'); set('sLast','—');
    el('lList').innerHTML = '';
    el('qRes').classList.remove('show');
  }

  function getToman(m) {
    if (m.fiat) return USD_IRR * m.usdRate;
    return (liveData[m.id]?.price || 0) * USD_IRR;
  }

  /* ─── آپدیت نمودار و قیمت ──────────────────── */
  function updateMarket() {
    const d  = liveData[cur.id];
    const tp = getToman(cur);
    if (!tp) return;

    // نویز کوچک برای حرکت نرم نمودار بین آپدیت‌های واقعی
    const fp = prices.length > 0 ? tp * (1 + (Math.random() - .5) * .003) : tp;

    prices.push(fp);
    volumes.push(d?.vol || tp * 500);
    if (prices.length > MAXP) { prices.shift(); volumes.shift(); }

    // کندل استیک
    if (cBuf.t === 0) cBuf = { o:fp, h:fp, l:fp, c:fp, t:0 };
    cBuf.h = Math.max(cBuf.h, fp);
    cBuf.l = Math.min(cBuf.l, fp);
    cBuf.c = fp; cBuf.t++;
    if (cBuf.t >= CTICKS) {
      candles.push({ ...cBuf });
      if (candles.length > MAXP) candles.shift();
      cBuf = { o:fp, h:fp, l:fp, c:fp, t:0 };
    }

    const r  = RSI(prices);  rsiH.push(r);           if (rsiH.length     > MAXP) rsiH.shift();
    const mc = MACD(prices); macdH.push(mc);          if (macdH.length    > MAXP) macdH.shift();
    macdSigH.push(EMA(macdH, 9));                     if (macdSigH.length > MAXP) macdSigH.shift();

    const chg = d?.chg || 0;

    // نمایش قیمت
    if (cur.fiat) {
      el('priceUSD').textContent   = F.t(tp) + ' تومان';
      el('priceToman').textContent = '';
    } else {
      el('priceUSD').textContent   = '$' + F.usd(d?.price);
      el('priceToman').textContent = F.t(tp) + ' تومان';
    }

    const ce = el('pChg');
    ce.textContent = (chg >= 0 ? '▲ +' : '▼ ') + chg.toFixed(2) + '%';
    ce.className   = 'price-chg ' + (chg >= 0 ? 'up' : 'down');

    if (d && !cur.fiat) {
      set('hi24',    '$' + F.usd(d.h24));
      set('lo24',    '$' + F.usd(d.l24));
      set('vol24',   F.vol(d.vol));
      set('mCapLbl', F.vol(d.cap));
      set('athVal',  '$' + F.usd(d.ath));
      const cn = el('chg24Num');
      cn.textContent = (chg >= 0 ? '+' : '') + chg.toFixed(2) + '%';
      cn.style.color  = chg >= 0 ? 'var(--green)' : 'var(--red)';
    }

    sHi = Math.max(sHi, tp); sLo = Math.min(sLo, tp);
    set('sHi', F.t(sHi));
    set('sLo', F.t(sLo));

    if (prices.length >= 14) {
      const an = analyze(prices, r, mc, chg);
      lastAn = an;
      updateSignal(an, tp);
    }
    drawAll();
  }

  /* ─── اندیکاتورها ───────────────────────────── */
  function RSI(arr, p = 14) {
    if (arr.length < p + 1) return 50;
    let g = 0, l = 0;
    for (let i = arr.length - p; i < arr.length; i++) {
      const d = arr[i] - arr[i - 1];
      d > 0 ? g += d : l += Math.abs(d);
    }
    if (!l) return 100;
    return 100 - (100 / (1 + (g / p) / (l / p)));
  }

  function EMA(arr, p) {
    if (arr.length < p) return arr[arr.length - 1] || 0;
    const k = 2 / (p + 1);
    let e = arr.slice(0, p).reduce((a, b) => a + b, 0) / p;
    for (let i = p; i < arr.length; i++) e = arr[i] * k + e * (1 - k);
    return e;
  }

  function MACD(arr) { return EMA(arr, 12) - EMA(arr, 26); }

  function Bollinger(arr, p = 20) {
    if (arr.length < p) return { u:0, l:0, m:0 };
    const sl = arr.slice(-p), m = sl.reduce((a, b) => a + b, 0) / p;
    const sd = Math.sqrt(sl.reduce((a, b) => a + (b - m) ** 2, 0) / p);
    return { u: m + 2*sd, l: m - 2*sd, m };
  }

  /* ─── موتور سیگنال ──────────────────────────── */
  function analyze(arr, r, mc, chg24) {
    const b = Bollinger(arr), price = arr[arr.length - 1];
    const prevR = rsiH.length > 1 ? rsiH[rsiH.length - 2] : r;
    let sc = 0, reasons = [];

    if      (r < 30) { sc += 2;   reasons.push(`RSI اشباع فروش (${r.toFixed(1)})`); }
    else if (r < 40) { sc += 1;   reasons.push('RSI در سطح بازگشتی'); }
    else if (r > 70) { sc -= 2;   reasons.push(`RSI اشباع خرید (${r.toFixed(1)})`); }
    else if (r > 60) { sc -= 1;   reasons.push('RSI در سطح بالا'); }
    if (r > prevR && r < 45) sc += 0.5;
    if (r < prevR && r > 55) sc -= 0.5;

    mc > 0 ? (sc += 1, reasons.push('MACD مثبت')) : (sc -= 1, reasons.push('MACD منفی'));

    let bbp;
    if      (price < b.l) { sc += 1.5; reasons.push('زیر باند پایین بولینگر'); bbp = 'پایین'; }
    else if (price > b.u) { sc -= 1.5; reasons.push('بالای باند بولینگر');      bbp = 'بالا';  }
    else if (price > b.m) { reasons.push('بالای میانگین');  bbp = '↑وسط'; }
    else                  { reasons.push('پایین میانگین'); bbp = '↓وسط'; }

    if (chg24 < -5) { sc += 0.5; reasons.push('افت ۲۴h — فرصت خرید'); }
    if (chg24 >  8) { sc -= 0.5; reasons.push('رشد زیاد ۲۴h — احتیاط'); }

    const conf = Math.min(95, Math.max(20, 50 + Math.abs(sc) * 12));
    const sig  = sc >= 2.5 ? 'buy' : sc <= -2.5 ? 'sell' : 'wait';
    return { sig, r, mc, b, bbp, reasons, conf };
  }

  /* ─── آپدیت سیگنال در UI ────────────────────── */
  function updateSignal(an, tp) {
    el('sigBox').className = 'sig-box ' + an.sig;
    set('sigTxt',  an.sig === 'buy' ? 'خرید' : an.sig === 'sell' ? 'فروش' : 'صبر');
    set('sigWhy',  an.reasons.slice(0, 2).join(' | '));
    set('sigTime', timeNow());

    const cb = el('confBar');
    cb.style.width = an.conf + '%';
    cb.style.background =
      an.sig === 'buy'  ? 'linear-gradient(90deg,rgba(0,230,118,.3),var(--green))' :
      an.sig === 'sell' ? 'linear-gradient(90deg,rgba(255,61,113,.3),var(--red))'   :
                          'linear-gradient(90deg,var(--dim),var(--accent))';
    set('confPct', Math.round(an.conf));

    const rv = el('rsiNum');
    rv.textContent = an.r.toFixed(1);
    rv.style.color  = an.r < 30 ? 'var(--green)' : an.r > 70 ? 'var(--red)' : 'var(--accent)';

    const mv = el('macdNum');
    mv.textContent = an.mc.toFixed(2);
    mv.style.color  = an.mc > 0 ? 'var(--green)' : 'var(--red)';

    set('bbNum',    an.bbp);
    set('rsiLive',  an.r.toFixed(1));
    el('rsiLive').style.color = rv.style.color;

    const ml = el('macdLive');
    ml.textContent = an.mc.toFixed(2);
    ml.style.color  = mv.style.color;

    if (an.sig !== lastSig && an.sig !== 'wait') {
      const isBuy = an.sig === 'buy';
      isBuy ? buyCnt++ : sellCnt++;
      const sl = el('sLast');
      if (sl) { sl.textContent = (isBuy ? 'خرید' : 'فروش') + ' @ ' + F.t(tp) + 'ت'; sl.style.color = isBuy ? 'var(--green)' : 'var(--red)'; }
      set('sBuy', buyCnt); set('sSell', sellCnt);
      addLog(an.sig, tp, an.reasons[0], an.conf);
      lastSig = an.sig;
    } else if (an.sig === 'wait' && lastSig !== 'wait') {
      lastSig = 'wait';
    }
  }

  function addLog(type, tp, reason, conf) {
    const list = el('lList');
    const item = document.createElement('div');
    item.className = 'litem';
    item.innerHTML = `
      <span class="lico">${type === 'buy' ? '🟢' : '🔴'}</span>
      <div class="lcon">
        <div class="lact ${type}">${type === 'buy' ? 'خرید' : 'فروش'} — ${F.t(tp)} ت</div>
        <div class="ldet">${reason || ''} • اطمینان: ${Math.round(conf)}%</div>
      </div>
      <span class="ltm">${timeNow()}</span>`;
    list.prepend(item);
    while (list.children.length > 15) list.removeChild(list.lastChild);
  }

  /* ─── ماشین‌حساب مقدار ──────────────────────── */
  function calcQty() {
    const budget = parseFloat(el('budInp').value);
    if (!budget || budget <= 0) { alert('لطفاً بودجه را وارد کنید'); return; }
    const risk = parseFloat(el('riskInp').value) / 100;
    const sl   = parseFloat(el('slInp').value)   / 100;
    const unit = el('curInp').value;
    const tp   = getToman(cur);
    if (!tp) { alert('لطفاً منتظر دریافت قیمت بمانید'); return; }

    let budT = budget;
    if (unit === 'USD' || unit === 'USDT') budT = budget * USD_IRR;
    else if (unit === 'EUR')               budT = budget * USD_IRR * 1.09;

    const sig  = lastAn?.sig || 'wait';
    const conf = lastAn ? lastAn.conf / 100 : 0.5;
    const rA   = budT * risk, slA = tp * sl;
    const base = slA > 0 ? rA / slA : 0;
    const buyQ = base * conf, sellQ = base * (1 - conf * 0.3);
    const tpP  = tp * (1 + sl * 2), slP = tp * (1 - sl);
    const fq   = n => n >= 1000 ? n.toFixed(0).replace(/\B(?=(\d{3})+(?!\d))/g, ',') : n >= 1 ? n.toFixed(4) : n.toFixed(6);

    set('bQ', fq(buyQ));  set('bU', cur.unit);
    set('sQ', fq(sellQ)); set('sU', cur.unit);
    set('br1', F.t(budT)  + ' ت');
    set('br2', F.t(rA)    + ` ت (${(risk * 100).toFixed(0)}%)`);
    set('br3', F.t(tp)    + ' ت');
    set('br4', F.t(slP)   + ` ت (-${(sl * 100).toFixed(1)}%)`);
    set('br5', F.t(tpP)   + ` ت (+${(sl * 200).toFixed(1)}%)`);

    const adv = el('qAdv');
    if (sig === 'buy') {
      adv.className = 'qadv ba';
      adv.innerHTML = `🟢 <strong>سیگنال خرید!</strong><br>با اطمینان ${Math.round(conf * 100)}% پیشنهاد: <strong>${fq(buyQ)} ${cur.sym}</strong><br>قیمت: ${F.t(tp)}ت | حد ضرر: ${F.t(slP)}ت`;
    } else if (sig === 'sell') {
      adv.className = 'qadv sa';
      adv.innerHTML = `🔴 <strong>سیگنال فروش!</strong><br>پیشنهاد: <strong>${fq(sellQ)} ${cur.sym}</strong><br>هدف سود: ${F.t(tpP)}ت`;
    } else {
      adv.className = 'qadv wa';
      adv.innerHTML = `⏳ <strong>انتظار — سیگنال قوی نیست</strong><br>حداکثر <strong>${fq(buyQ * 0.5)} واحد</strong> با احتیاط وارد شوید`;
    }
    el('qRes').classList.add('show');
  }

  /* ─── رسم نمودارها ──────────────────────────── */
  function initCanvas(id) {
    const cv = document.getElementById(id), dpr = window.devicePixelRatio || 1;
    cv.width = cv.offsetWidth * dpr; cv.height = cv.offsetHeight * dpr;
    const cx = cv.getContext('2d'); cx.scale(dpr, dpr);
    return { cx, W: cv.offsetWidth, H: cv.offsetHeight };
  }

  function drawAll() { drawMain(); drawRSI(); drawMACD(); drawVol(); }

  function drawMain() {
    const { cx, W, H } = initCanvas('mainChart');
    cx.clearRect(0, 0, W, H);
    if (prices.length < 2) return;
    const p = { t:20, r:72, b:28, l:6 }, cw = W-p.l-p.r, ch = H-p.t-p.b;
    const mn = Math.min(...prices) * .9993, mx = Math.max(...prices) * 1.0007, rng = mx - mn || 1;
    const b = Bollinger(prices);
    const X = i => p.l + (i / (MAXP - 1)) * cw;
    const Y = v => p.t + ch - ((v - mn) / rng) * ch;

    // خطوط شبکه
    for (let i = 0; i < 4; i++) { cx.strokeStyle = 'rgba(17,32,64,.5)'; cx.lineWidth = 1; cx.beginPath(); cx.moveTo(p.l, p.t + ch/3*i); cx.lineTo(W-p.r, p.t + ch/3*i); cx.stroke(); }

    // بولینگر باند
    if (b.u && prices.length >= 20) {
      [b.u, b.l].forEach(v => {
        cx.beginPath(); cx.strokeStyle = 'rgba(0,200,240,.18)'; cx.lineWidth = 1;
        prices.forEach((_, i) => { i===0?cx.moveTo(X(i),Y(v)):cx.lineTo(X(i),Y(v)); });
        cx.stroke();
      });
      cx.beginPath();
      prices.forEach((_, i) => cx.lineTo(X(i), Y(b.u)));
      for (let i = prices.length - 1; i >= 0; i--) cx.lineTo(X(i), Y(b.l));
      cx.fillStyle = 'rgba(0,200,240,.04)'; cx.fill();
      cx.beginPath(); cx.strokeStyle = 'rgba(0,200,240,.2)'; cx.setLineDash([4,4]);
      prices.forEach((_, i) => { i===0?cx.moveTo(X(i),Y(b.m)):cx.lineTo(X(i),Y(b.m)); });
      cx.stroke(); cx.setLineDash([]);
    }

    // کندل استیک یا خطی
    if (chartType === 'candle' && candles.length > 1) {
      const sl = candles.slice(-MAXP), bw = Math.max(2, cw/MAXP*.65);
      sl.forEach((c, i) => {
        const x = X(i), oc = Y(c.o), cc = Y(c.c), hc = Y(c.h), lc = Y(c.l), bull = c.c >= c.o;
        cx.strokeStyle = bull ? 'var(--green)' : 'var(--red)'; cx.lineWidth = 1;
        cx.beginPath(); cx.moveTo(x, hc); cx.lineTo(x, lc); cx.stroke();
        cx.fillStyle = bull ? 'rgba(0,230,118,.85)' : 'rgba(255,61,113,.85)';
        cx.fillRect(x - bw/2, Math.min(oc, cc), bw, Math.abs(cc - oc) || 1);
      });
    } else {
      const g = cx.createLinearGradient(0, p.t, 0, H-p.b);
      g.addColorStop(0, 'rgba(0,200,240,.35)'); g.addColorStop(1, 'rgba(0,200,240,0)');
      cx.beginPath();
      prices.forEach((v, i) => { i===0?cx.moveTo(X(i),Y(v)):cx.lineTo(X(i),Y(v)); });
      cx.lineTo(X(prices.length-1), H-p.b); cx.lineTo(X(0), H-p.b);
      cx.closePath(); cx.fillStyle = g; cx.fill();
      cx.beginPath(); cx.strokeStyle = '#00c8f0'; cx.lineWidth = 2; cx.lineJoin = 'round';
      prices.forEach((v, i) => { i===0?cx.moveTo(X(i),Y(v)):cx.lineTo(X(i),Y(v)); });
      cx.stroke();
      // نقطه آخر
      const cy = Y(prices[prices.length - 1]), lx = X(prices.length - 1);
      cx.beginPath(); cx.arc(lx, cy, 4, 0, Math.PI*2); cx.fillStyle = '#00c8f0'; cx.fill();
      cx.beginPath(); cx.arc(lx, cy, 2, 0, Math.PI*2); cx.fillStyle = '#fff'; cx.fill();
    }

    // برچسب‌های محور Y
    cx.fillStyle = 'rgba(58,90,122,.9)'; cx.font = '9px Orbitron'; cx.textAlign = 'left';
    for (let i = 0; i <= 4; i++) {
      const v = mn + (rng / 4) * i;
      cx.fillText(F.t(v), W-p.r+4, Y(v)+3);
    }
  }

  function drawRSI() {
    const { cx, W, H } = initCanvas('rsiChart');
    cx.clearRect(0, 0, W, H);
    if (rsiH.length < 2) return;
    const p = { t:6, r:38, b:14, l:6 }, cw = W-p.l-p.r, ch = H-p.t-p.b;
    const X = i => p.l + (i / (MAXP - 1)) * cw;
    const Y = v => p.t + ch - (v / 100) * ch;

    cx.fillStyle = 'rgba(255,61,113,.06)'; cx.fillRect(p.l, Y(70), cw, Y(100) - Y(70));
    cx.fillStyle = 'rgba(0,230,118,.06)';  cx.fillRect(p.l, Y(30), cw, Y(0)   - Y(30));

    [70, 50, 30].forEach(v => {
      cx.beginPath(); cx.lineWidth = 1; cx.setLineDash([4,4]);
      cx.strokeStyle = v===70 ? 'rgba(255,61,113,.3)' : v===30 ? 'rgba(0,230,118,.3)' : 'rgba(58,90,122,.4)';
      cx.moveTo(p.l, Y(v)); cx.lineTo(W-p.r, Y(v)); cx.stroke(); cx.setLineDash([]);
      cx.fillStyle = 'rgba(58,90,122,.7)'; cx.font = '8px Orbitron'; cx.textAlign = 'left';
      cx.fillText(v, W-p.r+4, Y(v)+3);
    });

    for (let i = 1; i < rsiH.length; i++) {
      const v = rsiH[i], pv = rsiH[i-1];
      cx.beginPath(); cx.lineWidth = 1.5;
      cx.strokeStyle = v < 30 ? 'var(--green)' : v > 70 ? 'var(--red)' : 'var(--accent)';
      cx.moveTo(X(i-1), Y(pv)); cx.lineTo(X(i), Y(v)); cx.stroke();
    }
  }

  function drawMACD() {
    const { cx, W, H } = initCanvas('macdChart');
    cx.clearRect(0, 0, W, H);
    if (macdH.length < 2) return;
    const p = { t:6, r:48, b:14, l:6 }, cw = W-p.l-p.r, ch = H-p.t-p.b;
    const X    = i => p.l + (i / (MAXP - 1)) * cw;
    const aMax = Math.max(...macdH.map(Math.abs)) || 1;
    const zero = p.t + ch / 2;
    const Y    = v => zero - (v / (aMax * 2)) * ch;

    cx.beginPath(); cx.strokeStyle = 'rgba(58,90,122,.5)'; cx.lineWidth = 1; cx.setLineDash([4,4]);
    cx.moveTo(p.l, zero); cx.lineTo(W-p.r, zero); cx.stroke(); cx.setLineDash([]);

    const bw = Math.max(1.5, (cw / MAXP) * .55);
    macdH.forEach((v, i) => {
      cx.fillStyle = v >= 0 ? 'rgba(0,230,118,.55)' : 'rgba(255,61,113,.55)';
      const y = Y(v);
      cx.fillRect(X(i) - bw/2, Math.min(y, zero), bw, Math.abs(y - zero) || 1);
    });

    cx.beginPath(); cx.strokeStyle = 'var(--accent)'; cx.lineWidth = 1.5; cx.lineJoin = 'round';
    macdH.forEach((v, i) => { i===0?cx.moveTo(X(i),Y(v)):cx.lineTo(X(i),Y(v)); });
    cx.stroke();

    if (macdSigH.length >= 2) {
      cx.beginPath(); cx.strokeStyle = 'var(--yellow)'; cx.lineWidth = 1; cx.lineJoin = 'round';
      macdSigH.forEach((v, i) => { i===0?cx.moveTo(X(i),Y(v)):cx.lineTo(X(i),Y(v)); });
      cx.stroke();
    }

    const cv = macdH[macdH.length - 1];
    cx.fillStyle = cv >= 0 ? 'var(--green)' : 'var(--red)';
    cx.font = '9px Orbitron'; cx.textAlign = 'left';
    cx.fillText(cv.toFixed(1), W-p.r+4, Y(cv)+3);
  }

  function drawVol() {
    const { cx, W, H } = initCanvas('volChart');
    cx.clearRect(0, 0, W, H);
    if (volumes.length < 2) return;
    const p = { t:4, r:38, b:10, l:6 }, cw = W-p.l-p.r, ch = H-p.t-p.b;
    const X  = i => p.l + (i / (MAXP - 1)) * cw;
    const mx = Math.max(...volumes) || 1;
    const bw = Math.max(1.5, (cw / MAXP) * .65);
    volumes.forEach((v, i) => {
      const bh = (v / mx) * ch;
      cx.fillStyle = i > 0 && prices[i] >= prices[i-1] ? 'rgba(0,230,118,.5)' : 'rgba(255,61,113,.5)';
      cx.fillRect(X(i) - bw/2, p.t + ch - bh, bw, bh || 1);
    });
  }

  /* ─── فرمت‌کننده‌ها ─────────────────────────── */
  const F = {
    t(n) {
      if (!n && n !== 0) return '—';
      if (n >= 1e12) return (n/1e12).toFixed(2) + 'T';
      if (n >= 1e9)  return (n/1e9).toFixed(2)  + 'B';
      if (n >= 1e6)  return (n/1e6).toFixed(2)  + 'M';
      if (n >= 1000) return n.toFixed(0).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
      if (n >= 1)    return n.toFixed(2);
      return n.toFixed(5);
    },
    usd(p) {
      if (!p) return '—';
      if (p >= 1000) return p.toFixed(0).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
      if (p >= 1)    return p.toFixed(2);
      return p.toFixed(5);
    },
    vol(n) {
      if (!n) return '—';
      if (n >= 1e12) return (n/1e12).toFixed(1) + 'T';
      if (n >= 1e9)  return (n/1e9).toFixed(1)  + 'B';
      if (n >= 1e6)  return (n/1e6).toFixed(1)  + 'M';
      if (n >= 1000) return (n/1000).toFixed(1)  + 'K';
      return n.toFixed(0);
    }
  };

  /* ─── کمک‌کننده‌های DOM ─────────────────────── */
  const el  = id => document.getElementById(id);
  const set = (id, val) => { const e = el(id); if (e) e.textContent = val; };
  const css = (id, s)   => { const e = el(id); if (e) Object.assign(e.style, s); };
  const timeNow = () => new Date().toLocaleTimeString('fa-IR');

  function setBanner(type, msg) {
    el('apiBanner').className = 'api-banner ' + type;
    el('apiMsg').textContent  = msg;
  }
  function setDot(color, text) {
    el('liveDot').className = 'dot' + (color === 'green' ? '' : ' ' + color);
    set('liveTxt', text);
  }

  /* ─── تنظیمات عمومی ─────────────────────────── */
  function setChartType(v) { chartType = v; drawAll(); }

  function setRefreshInterval(v) {
    refreshIv = parseInt(v);
    clearInterval(refreshTimer);
    refreshTimer = setInterval(fetchAll, refreshIv);
  }

  /* ─── شروع برنامه ───────────────────────────── */
  function init() {
    buildGrids();
    el('calcBtn').addEventListener('click', calcQty);
    el('budInp').addEventListener('keydown', e => { if (e.key === 'Enter') calcQty(); });
    window.addEventListener('resize', drawAll);

    // دریافت اولیه داده واقعی
    fetchAll();
    refreshTimer = setInterval(fetchAll, refreshIv);

    // تیک هر ۴ ثانیه برای حرکت نرم نمودار بین آپدیت‌های واقعی
    simTimer = setInterval(() => {
      const d = liveData[cur.id];
      if (d && !cur.fiat) d.price *= (1 + (Math.random() - .5) * .003);
      updateMarket();
    }, 4000);
  }

  return { init, fetchAll, switchTab, setChartType, setRefreshInterval };

})();

document.addEventListener('DOMContentLoaded', () => app.init());
