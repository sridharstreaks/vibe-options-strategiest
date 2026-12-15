const { test } = require('node:test');
const assert = require('node:assert/strict');
global.window = {};
require('../public/engine.js');
require('../public/opening-engine.js');
const O = window.VibeOpening;
const E = window.VibeEngine;
const p = O.fixture;
const near = (x, y) => assert.ok(Math.abs(x - y) < 0.00001, `${x} vs ${y}`);
const quote = (longBid, shortAsk, middleBid = null) => ({ longBid, shortAsk, middleBid });

test('reconciles the reference P&L and uses the estimated effective debit once', () => {
  const a = O.analyze(p, p.refSpot);
  near(p.referencePnl, -3500);
  near(a.hold.worst, -5460);
  near(a.hold.best, 7540);
  near(E.expiryPnL(a.hold.position, 25984), 0);
  near(E.expiryPnL(a.hold.position, 26000), 1040);
});

test('six contiguous opening ranges, including the exact cutoffs and unlimited upper tail', () => {
  const b = O.bands(p);
  assert.deepEqual(b.map(x => x.lo), [0, 25470, 25730, 25900, 25984, 26100]);
  for (let i = 0; i < b.length; i++) {
    assert.equal(O.bandAt(p, b[i].lo).id, b[i].id);
    assert.equal(O.bandAt(p, b[i].spot).id, b[i].id);
    if (i) {
      assert.equal(b[i - 1].hi, b[i].lo);
      assert.equal(O.bandAt(p, b[i].lo - .001).id, b[i - 1].id);
    }
  }
  assert.equal(b.at(-1).hi, Infinity);
  assert.equal(O.bandAt(p, 80000).id, 'cap');
});

test('the default previews cover holding, rolling and exiting', () => {
  assert.deepEqual(O.bands(p).map(b => O.analyze(p, b.spot).choice), ['hold', 'close', 'narrow', 'hold', 'close', 'close']);
});

test('manual exit uses long bid less short ask, charges twice and has constant payoff', () => {
  const a = O.analyze(p, 25600, quote(40, 10));
  assert.equal(a.choice, 'close');
  near(a.close.netCredit, 30 * 65 - 70);
  const locked = -5460 + 30 * 65 - 70;
  near(a.close.best, locked);
  for (const expirySpot of [0, 25900, 25984, 26100, 100000]) near(E.expiryPnL(a.close.position, expirySpot), locked);
  assert.deepEqual(a.close.ticket.map(t => [t.action, t.strike, t.price]), [['Buy to close', 26100, 10], ['Sell to close', 25900, 40]]);
});

test('the short-call roll preserves the long call, credits the right two trades and lowers the cap', () => {
  const a = O.analyze(p, 25820, quote(65, 16, 33));
  assert.equal(a.choice, 'narrow');
  const netCredit = 17 * 65 - 70;
  near(a.narrow.worst, -5460 + netCredit);
  near(a.narrow.best, 100 * 65 - 5460 + netCredit);
  near(a.hold.best - a.narrow.best, 100 * 65 - netCredit);
  assert.deepEqual(a.narrow.ticket.map(t => [t.action, t.strike]), [['Buy to close', 26100], ['Sell to open', 26000]]);
  assert.deepEqual(a.narrow.position.legs.map(l => [l.side, l.strike, l.qty]), [[1, 25900, 1], [-1, 26000, 1]]);
});

test('the same spot changes action with quotes; a target applies after costs', () => {
  assert.equal(O.analyze(p, 25940, quote(110, 30)).choice, 'hold');
  assert.equal(O.analyze(p, 25940, quote(120, 30)).choice, 'close');
  assert.equal(O.analyze({ ...p, target: 500 }, 25940, quote(120, 30)).choice, 'hold');
  assert.equal(O.analyze(p, 25600, quote(1, .2)).choice, 'hold');
  assert.equal(O.analyze(p, 25600, quote(0, 9)).choice, 'hold');
});

test('missing roll bid, unfunded roll or unreachable recovery target never generates a roll ticket as rule choice', () => {
  const missing = O.analyze(p, 25820, quote(45, 12));
  assert.equal(missing.choice, 'hold');
  assert.equal(missing.narrow, null);
  assert.equal(O.analyze(p, 25820, quote(45, 12, 12.5)).choice, 'hold');
  assert.equal(O.analyze({ ...p, target: 5000 }, 25820, quote(45, 12, 25)).choice, 'hold');
});

test('invalid or impossible inputs are explicit and never replaced with simulated quotes', () => {
  for (const data of [quote(null, 10), quote(-1, 2), quote(30, 0), quote(300, 1), quote(65, 3, 130), quote(1, 2, NaN)]) {
    assert.throws(() => O.analyze(p, 25820, data));
  }
  assert.throws(() => O.analyze(p, 0));
});

test('other builder spreads reconcile booked P&L, quantities and expiries and skip nonexistent middle strikes', () => {
  const raw = { ...E.snapshot, booked: 650, spot: 25940, strikeStep: 50,
    legs: [{ type: 'CE', side: -1, strike: 26100, qty: 2, entry: 20, mark: 10 }, { type: 'CE', side: 1, strike: 25900, qty: 2, entry: 104, mark: 80 }] };
  const pos = O.fromPosition(raw), ans = O.analyze(pos, pos.refSpot, quote(80, 10));
  near(pos.effectiveDebit, 79);
  near(ans.units, 130);
  near(ans.close.worst, E.currentPnL(raw) - 2 * raw.perOrder);
  for (const spot of [10, 25900, 26020, 26200]) near(E.expiryPnL(ans.hold.position, spot), E.expiryPnL(raw, spot));
  const adjacent = { ...raw, legs: [{ ...raw.legs[0], strike: 25950 }, raw.legs[1]] };
  assert.equal(O.fromPosition(adjacent).middle, null);
  assert.equal(O.fromPosition({ ...raw, dte: 0 }), null);
  assert.equal(O.fromPosition({ ...raw, legs: [raw.legs[0]] }), null);
  assert.equal(O.fromPosition({ ...raw, legs: [raw.legs[0], { ...raw.legs[1], qty: 1 }] }), null);
});
