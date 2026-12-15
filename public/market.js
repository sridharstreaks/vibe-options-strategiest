'use strict';

window.Market = (() => {
  const I = window.VibeIntelligence;
  const E = window.VibeEngine;
  const names = {
    NIFTY: 'Nifty 50', BANKNIFTY: 'Bank Nifty', FINNIFTY: 'Fin Nifty',
    MIDCPNIFTY: 'Midcap Select', NIFTYNXT50: 'Nifty Next 50', SENSEX: 'Sensex'
  };
  const rules = { budget: 15000, lots: 1, perOrder: 35, slippage: .5, minOI: 1000,
    maxSpread: 5, horizon: 1, event: 'unknown', includeSingles: true };
  const finite = Number.isFinite;
  const day = 86400000;

  function indicators(bars) {
    const base = I.trend(bars);
    if (base.direction === 'unknown') return { ...base, line: [], sign: 0, rsi: null };
    let gain = 0, loss = 0, atr = 0, upper = 0, lower = 0, sign = -1;
    const line = [];
    for (let i = 1; i < bars.length; i++) {
      const b = bars[i], prev = bars[i - 1].close;
      const change = b.close - prev;
      const tr = Math.max(b.high - b.low, Math.abs(b.high - prev), Math.abs(b.low - prev));
      const wilder = (value, next, period) => i <= period ? value + next / period : (value * (period - 1) + next) / period;
      gain = wilder(gain, Math.max(change, 0), 14);
      loss = wilder(loss, Math.max(-change, 0), 14);
      atr = wilder(atr, tr, 10);
      if (i < 10) continue;
      const mid = (b.high + b.low) / 2;
      const u = mid + 3 * atr, l = mid - 3 * atr;
      upper = i === 10 || u < upper || prev > upper ? u : upper;
      lower = i === 10 || l > lower || prev < lower ? l : lower;
      if (sign < 0 && b.close > upper) sign = 1;
      else if (sign > 0 && b.close < lower) sign = -1;
      line.push({ i, sign, value: sign > 0 ? lower : upper });
    }
    const rsi = gain + loss === 0 ? 50 : 100 * gain / (gain + loss);
    return { ...base, rsi, sign, line, stop: line.at(-1).value };
  }

  function regime(hour, fast) {
    if (hour.rsi == null || fast.rsi == null) return 'missing';
    if (hour.adx < 18 && fast.adx < 22 && hour.rsi >= 40 && hour.rsi <= 60 && fast.rsi >= 35 && fast.rsi <= 65) return 'flat';
    if (hour.adx < 22 || hour.sign !== fast.sign) return 'mixed';
    if (hour.direction === 'up' && hour.sign > 0 && hour.rsi >= 53 && fast.rsi >= 50) return 'up';
    if (hour.direction === 'down' && hour.sign < 0 && hour.rsi <= 47 && fast.rsi <= 50) return 'down';
    return 'mixed';
  }

  function normalize(raw, source = 'import') {
    if (!['dhan', 'import', 'synthetic'].includes(source) || !raw || !Object.hasOwn(names, raw.symbol)) throw Error('Choose a supported index snapshot.');
    if (source === 'dhan' && !raw.lotSize) throw Error('Unable to verify the contract size. Refresh the instrument master and retry.');
    const expiry = Date.parse(raw.expiry + 'T15:30:00+05:30');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw.expiry) || !finite(expiry) || new Date(expiry).toISOString().slice(0, 10) !== raw.expiry ||
        !finite(raw.chainReceivedAt) || raw.chainReceivedAt < 1e12 || raw.chainReceivedAt > 4e12 ||
        !finite(raw.spot) || raw.spot <= 0 || raw.spot > 1e7 || !Number.isInteger(raw.lotSize) || raw.lotSize < 1 || raw.lotSize > 100000) {
      throw Error('Check the expiry, timestamp in milliseconds, spot and contract size.');
    }
    const bars = key => {
      const rows = raw[key] ?? [];
      if (!Array.isArray(rows) || rows.length > 10000) throw Error('Invalid candle series.');
      return rows.map((bar, i) => {
        const { time, open, high, low, close } = bar;
        if (![time, open, high, low, close].every(finite) || time < 1e11 || time > raw.chainReceivedAt ||
            (i && time <= rows[i - 1].time) || low <= 0 || high < Math.max(open, close) || low > Math.min(open, close)) {
          throw Error('Check candle order, time and OHLC values in ' + key + '.');
        }
        return { time, open, high, low, close };
      }).filter(b => b.time + (key === 'daily' ? day : key === 'candles' ? 3600000 : 900000) <= raw.chainReceivedAt);
    };
    if (!Array.isArray(raw.chain) || !raw.chain.length || raw.chain.length > 4000) throw Error('Include between 1 and 4,000 option quotes.');
    const keys = new Set();
    const chain = raw.chain.map(q => {
      const id = q.type + '-' + q.strike;
      if (!['CE', 'PE'].includes(q.type) || !finite(q.strike) || q.strike <= 0 || q.strike > 1e7 || keys.has(id) ||
        (q.lotSize != null && q.lotSize !== raw.lotSize) || (q.expiry && q.expiry !== raw.expiry) ||
        (q.symbol && q.symbol !== raw.symbol)) throw Error('Check duplicate strikes, index, expiry and lot sizes.');
      keys.add(id);
      const row = { id, type: q.type, strike: q.strike, lotSize: raw.lotSize };
      for (const k of ['bid', 'ask', 'bidQty', 'askQty', 'oi', 'volume', 'iv', 'delta', 'gamma', 'theta', 'vega']) {
        if (q[k] != null && (!finite(q[k]) || Math.abs(q[k]) > 1e13)) throw Error('Invalid option field ' + k);
        row[k] = q[k] ?? null;
      }
      return row;
    });
    return {
      source, symbol: raw.symbol, expiry: raw.expiry, spot: raw.spot, lotSize: raw.lotSize,
      lotVerified: raw.lotVerified === true, chainReceivedAt: raw.chainReceivedAt,
      dte: Math.max(0, (expiry - raw.chainReceivedAt) / day), chain,
      candles: bars('candles'), fastCandles: bars('fastCandles'), daily: bars('daily'),
      vix: finite(raw.vix) && raw.vix > 0 ? raw.vix : null
    };
  }

  function familyFor(mode, ratio, event) {
    if (event === 'major' || !finite(ratio)) return null;
    if (mode === 'flat') return ratio >= 1.15 && event === 'clear' ? 'condor' : null;
    if (!['up', 'down'].includes(mode)) return null;
    if (ratio < .85) return 'single';
    if (ratio >= 1.15 && event === 'clear') return 'credit';
    return 'debit';
  }

  function breakpoints(p) {
    const points = [0, ...new Set(p.legs.map(l => l.strike))].sort((a,b) => a - b);
    const roots = [];
    for (const [i, x] of points.entries()) {
      const a = E.expiryPnL(p,x);
      if (Math.abs(a) < 1e-6) roots.push(x);
      if (i === 0) continue;
      const y = points[i - 1], b = E.expiryPnL(p,y);
      if (a * b < 0) roots.push(y + (x - y) * b / (b - a));
    }
    const end = points.at(-1);
    const slope = p.legs.filter(l => l.type === 'CE').reduce((sum,l) => sum + l.side * l.qty * p.lotSize,0);
    if (slope && E.expiryPnL(p, end) * slope < 0) roots.push(end - E.expiryPnL(p, end) / slope);
    return roots.sort((a,b) => a - b);
  }

  function analyze(s, input = {}, now = Date.now()) {
    const r = { ...rules, ...input };
    const hour = indicators(s.candles), fast = indicators(s.fastCandles);
    const mode = regime(hour, fast);
    const scan = I.scan(s, { ...r, eventRisk: r.event !== 'clear', lotSize: s.lotSize });
    const ctx = scan.context;
    const strategy = familyFor(mode, ctx.ivToRV, r.event);
    const reasons = [];
    if (s.source === 'dhan') {
      reasons.push(...I.quality(s, now).reasons);
      if (r.event === 'unknown') reasons.push('Review scheduled events for this expiry to finish the live screen.');
      const lastFast = s.fastCandles.at(-1)?.time;
      if (!lastFast || now - lastFast > 32 * 60000) reasons.push('Wait for a recent, completed 15-minute candle.');
      if (!s.candles.length || now - s.candles.at(-1).time > 130 * 60000) reasons.push('Wait for a completed hourly bar from this session.');
      if (!s.daily.length || now - s.daily.at(-1).time > 7 * day) reasons.push('Daily history needs refreshing.');
    } else if (s.dte <= .5) reasons.push('Less than half a day remains. Try the next listed expiry.');
    if (s.dte > 90) reasons.push('Choose an expiry within 90 days for this positional screen.');
    if (r.event === 'major') reasons.push('Event risk is elevated. Reassess after the event.');
    if (mode === 'missing') reasons.push('Load at least 60 closed bars on both the hourly and 15-minute timeframes.');
    if (mode === 'mixed') reasons.push('Trend, momentum and the 15-minute confirmation disagree. Check again after the next closed bar.');
    if (!finite(ctx.ivToRV)) reasons.push('Supply valid near-ATM IV and at least 21 daily closes with measurable variation.');
    if (mode === 'flat' && !strategy && r.event !== 'major') {
      reasons.push(r.event !== 'clear' ? 'A range trade requires a reviewed event calendar.' : 'A range trade requires IV at least 1.15× realised volatility.');
    }
    const plans = scan.candidates.map(plan => {
      const family = plan.direction === 'flat' ? 'condor' : plan.family;
      const aligned = plan.direction === mode && family === strategy;
      const premium = plan.legs.reduce((total,l) => total + l.entry * l.qty * l.side * s.lotSize,0);
      const why = plan.direction === 'any' ? 'No independent volatility catalyst' :
        plan.direction !== mode ? 'Different market direction' : !aligned ? 'Different volatility or event rule' :
        reasons.length ? 'Data or risk rule blocks entry' : 'Matches the screen';
      return { ...plan, family, aligned, premium, why, breakevens: breakpoints(plan) };
    });
    // Prefer lower worst-case loss, then better modeled stress P&L, within the chosen structure.
    plans.sort((a,b) => Number(b.aligned) - Number(a.aligned) || b.worst - a.worst || b.stressWorst - a.stressWorst);
    const best = plans.find(p => p.aligned);
    if (!best && !reasons.length) reasons.push('No matching strikes passed the lot depth, spread, open interest and loss checks.');

    return { s, r, hour, fast, mode, ctx, strategy, plans, reasons, rejected: scan.rejected,
      top: reasons.length ? null : best, move: scan.oneSigmaMove, simulation: s.source !== 'dhan' };
  }

  function fixture(symbol, override) {
    const [spot, step, size, initial] = {
      NIFTY: [25000,50,65,'up'], BANKNIFTY: [55000,100,30,'down'], FINNIFTY: [26500,50,60,'flat'],
      MIDCPNIFTY: [13000,25,120,'mixed'], NIFTYNXT50: [68000,100,25,'up'], SENSEX: [82000,100,20,'down']
    }[symbol];
    const mode = override || initial;
    const stamp = Date.parse('2026-09-03T14:15:00+05:30');
    const expiry = '2026-09-08', dte = (Date.parse(expiry + 'T15:30:00+05:30') - stamp) / day;
    const iv = mode === 'flat' ? 21 : symbol === 'NIFTYNXT50' ? 10 : symbol === 'BANKNIFTY' ? 22 : 15;
    function candles(minutes, count) {
      const sign = mode === 'down' || (mode === 'mixed' && minutes === 15) ? -1 : 1;
      const times = [];
      for (let t = stamp - minutes * 60000; times.length < count; t -= (minutes === 1440 ? day : 900000)) {
        const local = new Date(t + 330 * 60000);
        if ([0,6].includes(local.getUTCDay())) continue;
        const m = local.getUTCHours() * 60 + local.getUTCMinutes();
        if (minutes !== 1440 && (m < 555 || m + minutes > 930 || (m - 555) % minutes)) continue;
        times.unshift(t);
      }
      const value = i => {
        if (minutes === 1440) return spot * (1 + .0135 * Math.sin(i * .98));
        const offset = i - count + 1;
        const wave = .0015 * Math.sin(offset * .78) + .00052 * Math.sin(offset * 1.75);
        const drift = mode === 'flat' ? 0 : sign * .00062 * offset;
        return spot * (1 + (drift + wave) * (minutes === 15 ? .55 : 1));
      };
      return times.map((time,i) => {
        const close = value(i), open = value(i - 1);
        const wick = spot * (.00036 + .00026 * (1 + Math.sin(i * 2.75)));
        return { time, open, close, high: Math.max(open, close) + wick, low: Math.min(open, close) - wick };
      });
    }
    const chain = [];
    for (let j = -40; j <= 40; j++) for (const type of ['CE','PE']) {
      const strike = spot + j * step, g = E.blackScholes(type, spot, strike, dte, iv, 6);
      const half = Math.max(.1, g.price * .004);
      chain.push({ type, strike, bid: Math.max(0, g.price - half), ask: g.price + half, bidQty: size * 25, askQty: size * 25,
        volume: 45000, oi: 75000, iv, delta: g.delta, gamma: g.gamma, theta: g.theta, vega: g.vega });
    }
    return normalize({ symbol, expiry, spot, chain, lotSize: size, lotVerified: false, chainReceivedAt: stamp,
      candles: candles(60,120), fastCandles: candles(15,120), daily: candles(1440,70), vix: 15.6 }, 'synthetic');
  }
  function manualCheck(x) {
    const wait = reason => 'WAIT · ' + reason;
    if(x.event !== 'clear') return wait('Review scheduled risks and avoid major events.');
    if(!['up','down','mixed'].includes(x.structure) ||
       ![x.hour,x.fast].every(v=>['up','down'].includes(v)) ||
       ![x.adx,x.rsi,x.fastAdx,x.fastRsi].every(v=>finite(v)&&v>=0&&v<=100) ||
       ![x.iv,x.rv].every(v=>finite(v)&&v>0&&v<=300)) return wait('Check the chart and volatility inputs.');
    const mode=regime({direction:x.structure,adx:x.adx,rsi:x.rsi,sign:x.hour==='up'?1:-1},
                      {adx:x.fastAdx,rsi:x.fastRsi,sign:x.fast==='up'?1:-1});
    if(mode==='mixed') return wait('Direction, momentum or trend strength is inconclusive.');
    const ratio=x.iv/x.rv;
    const family=familyFor(mode,ratio,x.event);
    if(!family) return wait('Range with insufficient implied volatility premium.');
    const up=mode==='up';
    const title={single:up?'Long call':'Long put',debit:up?'Bull call spread':'Bear put spread',
      credit:up?'Bull put spread':'Bear call spread',condor:'Iron condor'}[family];
    return title+' · '+({up:'Bullish',down:'Bearish',flat:'Range'})[mode]+' · IV / RV '+ratio.toFixed(2)+'×';
  }
  return { manualCheck, names, rules, indicators, regime, normalize, familyFor, analyze, fixture, breakpoints };
})();
