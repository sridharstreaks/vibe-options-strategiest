'use strict';

window.VibeOpening = (() => {
  const engine = window.VibeEngine;
  const fixture = Object.freeze({
    symbol: 'NIFTY', expiry: '2026-12-01', lower: 25900, upper: 26100, middle: 26000,
    lots: 1, lotSize: 65, refSpot: 25600, referencePnl: -3500,
    effectiveDebit: 84, days: 30.25 / 24, iv: 16, rate: 6,
    perOrder: 35, target: 0, example: true
  });

  function fromPosition(p) {
    if (!p || !p.expiry || p.legs.length !== 2 || p.legs.some(l => l.type !== 'CE')) return null;
    const long = p.legs.find(l => l.side === 1);
    const short = p.legs.find(l => l.side === -1);
    if (!long || !short || long.strike >= short.strike || long.qty !== short.qty || p.dte <= 0) return null;
    const midpoint = Math.round((long.strike + short.strike) / (2 * p.strikeStep)) * p.strikeStep;
    const units = long.qty * p.lotSize;
    return {
      symbol: p.underlying, expiry: p.expiry, lower: long.strike, upper: short.strike,
      middle: midpoint > long.strike && midpoint < short.strike ? midpoint : null,
      lots: long.qty, lotSize: p.lotSize, refSpot: p.spot, referencePnl: engine.currentPnL(p),
      effectiveDebit: long.entry - short.entry - p.booked / units,
      days: p.dte, iv: p.iv, rate: p.rate, perOrder: p.perOrder, target: 0, example: false
    };
  }

  function bands(p) {
    // The half-percent band is a display convention for moves around the reference spot.
    const width = p.upper - p.lower;
    const grid = p.refSpot >= 10000 ? 5 : p.refSpot >= 1000 ? 1 : .05;
    const snap = x => Math.round(x / grid) * grid;
    const out = [];
    let lo = 0;
    function add(id, title, hi, preferred) {
      if (hi <= lo) return;
      let spot = preferred > lo && preferred < hi ? preferred : (lo + hi) / 2;
      if (Number.isFinite(hi) && spot !== p.refSpot && snap(spot) > lo && snap(spot) < hi) spot = snap(spot);
      out.push({ id, title, lo, hi, spot: Number(spot.toFixed(4)) });
      lo = hi;
    }
    add('down', 'Gap down', Math.min(p.lower, snap(p.refSpot * .995)), snap(p.refSpot * .99));
    add('flat', 'Flat open', Math.min(p.lower, snap(p.refSpot * 1.005)), p.refSpot);
    add('rebound', 'Rebound below long call', p.lower);
    const be = p.lower + p.effectiveDebit;
    if (be > p.lower && be < p.upper) {
      add('inside', 'Between long call and breakeven', be);
      add('upper', 'Between breakeven and short call', p.upper);
    } else {
      add('inside', 'Between the strikes', p.upper);
    }
    add('cap', 'At or above short call', Infinity, p.upper + width / 2);
    return out;
  }

  function bandAt(p, spot) {
    return bands(p).find(b => spot >= b.lo && spot < b.hi);
  }

  function modelQuotes(p, spot) {
    const premium = strike => engine.blackScholes('CE', spot, strike, p.days, p.iv, p.rate).price;
    // One half-point either side is a scenario assumption, not an observed book.
    const bid = k => Number((Math.max(0, Math.floor((premium(k) - .5) * 20) / 20)).toFixed(2));
    const ask = k => Number((Math.ceil((premium(k) + .5) * 20) / 20).toFixed(2));
    return { longBid: bid(p.lower), shortAsk: ask(p.upper), middleBid: p.middle === null ? null : bid(p.middle) };
  }

  function validateQuotes(p, quotes) {
    const { longBid, shortAsk, middleBid } = quotes;
    if (!Number.isFinite(longBid) || longBid < 0 || !Number.isFinite(shortAsk) || shortAsk <= 0) {
      throw Error('Enter a nonnegative long-call bid and a positive short-call ask from the same snapshot.');
    }
    if (middleBid != null && (!Number.isFinite(middleBid) || middleBid < 0)) {
      throw Error('Enter a nonnegative replacement-call bid or leave it empty.');
    }
    if (longBid - shortAsk > p.upper - p.lower + .00001 ||
        (p.middle !== null && middleBid != null && middleBid - shortAsk > p.upper - p.middle + .00001)) {
      throw Error('The quoted credit exceeds the distance between strikes. Check the strikes, sides and timestamp.');
    }
  }

  function analyze(p, spot, quotes) {
    if (!Number.isFinite(spot) || spot <= 0) throw Error('Opening spot must be positive.');
    const q = quotes || modelQuotes(p, spot);
    validateQuotes(p, q);
    const units = p.lots * p.lotSize;
    const fee = 2 * p.perOrder;
    const openCash = -p.effectiveDebit * units;
    const leg = (strike, side) => ({ type: 'CE', strike, side, qty: p.lots, entry: 0 });
    const plan = (id, title, booked, legs, ticket, netCredit) => {
      const position = { booked, lotSize: p.lotSize, legs };
      return { id, title, position, ticket, netCredit,
        worst: engine.expiryPnL(position, 0), best: engine.expiryPnL(position, p.upper) };
    };
    const buyBack = { action: 'Buy to close', strike: p.upper, price: q.shortAsk };
    const hold = plan('hold', 'Hold both calls', openCash, [leg(p.lower, 1), leg(p.upper, -1)], [], 0);
    const exitCredit = (q.longBid - q.shortAsk) * units - fee;
    const close = plan('close', 'Close the spread', openCash + exitCredit, [], [
      buyBack, { action: 'Sell to close', strike: p.lower, price: q.longBid }
    ], exitCredit);
    const canPriceRoll = p.middle !== null && q.middleBid != null;
    const rollCredit = canPriceRoll ? (q.middleBid - q.shortAsk) * units - fee : null;
    const narrow = canPriceRoll ? plan('narrow', 'Roll the short call down', openCash + rollCredit,
      [leg(p.lower, 1), leg(p.middle, -1)], [
        buyBack, { action: 'Sell to open', strike: p.middle, price: q.middleBid }
      ], rollCredit) : null;

    const band = bandAt(p, spot);
    let choice = 'hold', reason;
    const salvage = q.longBid > 0 && exitCredit > .000001;
    const fundedRoll = narrow && narrow.netCredit > .000001 && narrow.best + .000001 >= p.target;
    if (salvage && close.worst + .000001 >= p.target) {
      choice = 'close';
      reason = 'The two closing prices recover the chosen P&L target after the cost allowance.';
    } else if (band.id === 'down' || band.id === 'flat') {
      if (salvage) {
        choice = 'close';
        reason = 'On a weak or flat open, the rule banks the remaining premium while the long call is out of the money.';
      } else {
        reason = 'Closing at these prices recovers nothing after costs. Keep both calls and check the next two-sided quote.';
      }
    } else if (band.id === 'rebound') {
      if (fundedRoll) {
        choice = 'narrow';
        reason = 'The roll credit reduces the maximum loss. The narrower spread still has enough upside to reach the recovery target.';
      } else if (!canPriceRoll && p.middle !== null) {
        reason = 'The rebound rule needs the replacement-call bid. Keep both calls until that price is available.';
      } else {
        reason = 'A narrower spread fails the net-credit or recovery-target test. Keep the original upside.';
      }
    } else {
      reason = 'The quoted exit is below the recovery target. Keep the capped spread and recheck the two closing prices.';
    }
    return { hold, close, narrow, choice, reason, quotes: q, units, fee, band, spot };
  }

  return { fixture, fromPosition, bands, bandAt, modelQuotes, validateQuotes, analyze };
})();
