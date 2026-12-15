'use strict';

window.VibeOpeningUI = (() => {
  const O = window.VibeOpening;
  const E = window.VibeEngine;
  const v = { source: 'example', spot: null, cursor: null, compare: null, manual: null, lastManual: null, settings: {}, positionKey: '' };
  const number = (x, digits = 2) => x.toLocaleString('en-IN', { maximumFractionDigits: digits });
  const pnl = (x, digits = 0) => (x < -.000001 ? '−' : x > .000001 ? '+' : '') + '₹' + Math.abs(x).toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const rupees = x => '₹' + number(x);
  const date = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s + 'T12:00:00Z'))
    ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date(s + 'T12:00:00Z')) : s;
  const actionNames = { close: 'Close spread', hold: 'Hold both', narrow: 'Roll short down' };
  const safe = value => String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const signedClass = x => x < -.00001 ? 'neg' : x > .00001 ? 'pos' : '';

  function resetScenario() {
    v.spot = null;
    v.cursor = null;
    v.compare = null;
    v.manual = null;
  }

  function position() {
    const builder = v.source === 'builder' ? O.fromPosition(state) : null;
    const base = builder || O.fixture;
    const key = JSON.stringify(base);
    if (key !== v.positionKey) {
      resetScenario();
      v.lastManual = null;
      v.positionKey = key;
      v.settings = {};
      if (base.example) {
        try {
          const saved = JSON.parse(localStorage.getItem('vos-opening-practice-v1'));
          if (saved && validSettings(saved)) {
            for (const key of ['effectiveDebit', 'perOrder', 'target', 'days', 'iv']) v.settings[key] = saved[key];
            v.settings.basisEntered = saved.basisEntered === true;
          }
        } catch {}
      }
    }
    return { ...base, ...v.settings };
  }

  function validSettings(s) {
    return [['effectiveDebit', -100000, 100000], ['perOrder', 0, 100000], ['target', 0, 1000000000],
      ['days', .001, 730], ['iv', .01, 300]].every(([key, min, max]) => Number.isFinite(s[key]) && s[key] >= min && s[key] <= max);
  }

  function current() {
    const p = position();
    const spot = v.spot ?? p.refSpot;
    const a = O.analyze(p, spot, v.manual?.quotes);
    const selected = a[v.compare] || a[a.choice];
    return { p, a, selected };
  }

  function range(b) {
    if (b.lo === 0) return 'Below ' + number(b.hi);
    if (!Number.isFinite(b.hi)) return number(b.lo) + ' and above';
    return number(b.lo) + ' to <' + number(b.hi);
  }

  function geometry(p, a, selected) {
    const width = p.upper - p.lower;
    const lo = Math.max(0, Math.min(p.lower - width * .72, p.refSpot - width * .22, a.spot - width * .12));
    const hi = Math.max(p.upper + width * .72, p.refSpot + width * .22, a.spot + width * .12);
    const nodes = [...new Set([lo, p.lower, p.middle, p.upper, hi].filter(x => x !== null && x >= lo && x <= hi))].sort((x, y) => x - y);
    const vals = [0, a.hold.best, a.hold.worst, selected.best, selected.worst];
    const floor = Math.min(...vals), ceiling = Math.max(...vals), padding = Math.max(1, (ceiling - floor) * .16);
    return { lo, hi, nodes, floor: floor - padding, ceiling: ceiling + padding };
  }

  function plot(p, a, selected, cursor, small = false) {
    const g = geometry(p, a, selected);
    const w = small ? 84 : 620, h = small ? 32 : 230;
    const left = small ? 1 : 66, right = small ? 1 : 19, top = small ? 2 : 13, bottom = small ? 2 : 36;
    const sx = x => left + (x - g.lo) / (g.hi - g.lo) * (w - left - right);
    const sy = y => top + (g.ceiling - y) / (g.ceiling - g.floor) * (h - top - bottom);
    const path = plan => g.nodes.map((x, i) => (i ? 'L' : 'M') + sx(x).toFixed(2) + ',' + sy(E.expiryPnL(plan.position, x)).toFixed(2)).join(' ');
    const line = (x1, y1, x2, y2, style) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" ${style}/>`;
    const text = (x, y, label, anchor = 'middle') => `<text x="${x}" y="${y}" text-anchor="${anchor}" fill="#a1b3c1" font-size="12">${label}</text>`;
    const xTicks = [g.lo, p.lower, p.upper, g.hi].filter((x, i, arr) => i === 0 || sx(x) - sx(arr[i - 1]) > 49);
    const ticks = [Math.min(a.hold.worst, selected.worst, 0), 0, Math.max(a.hold.best, selected.best, 0)];
    const yTicks = [...new Set(ticks)].filter((y, i, arr) => y === 0 || arr.every(z => z === y || z !== 0 || Math.abs(sy(z) - sy(y)) > 16));
    const grid = small ? '' : yTicks.map(y => line(left, sy(y), w - right, sy(y), `stroke="${y === 0 ? '#637484' : '#34414f'}" stroke-dasharray="${y === 0 ? '0' : '3 5'}"`) + text(left - 9, sy(y) + 4, number(Math.round(y)), 'end')).join('') +
      xTicks.map(x => text(sx(x), h - 9, number(Math.round(x)), x === g.hi ? 'end' : x === g.lo ? 'start' : 'middle')).join('');
    const marker = !small && cursor != null ? line(sx(cursor), top, sx(cursor), h - bottom, 'stroke="#8a9bac" stroke-dasharray="3 4"') +
      `<circle cx="${sx(cursor)}" cy="${sy(E.expiryPnL(selected.position, cursor))}" r="4.5" fill="#baadff" stroke="#101820" stroke-width="1.5"/>` : '';
    return `<svg viewBox="0 0 ${w} ${h}" ${small ? 'aria-hidden="true"' : `role="img" aria-label="Expiry P&L in rupees against the settlement level. Original spread and ${safe(selected.title)}." data-opening-plot`}>
      ${grid}<path d="${path(selected)}" fill="none" stroke="#b5a6ff" stroke-width="${small ? 2.2 : 3.6}" stroke-linejoin="round"/>
      <path d="${path(a.hold)}" fill="none" stroke="#7ed2c2" stroke-width="${small ? 1.5 : 2.3}" stroke-dasharray="${small ? '3 2' : '7 5'}" stroke-linejoin="round"/>${marker}</svg>`;
  }

  function outcomeList(p, a) {
    return `<section class="panel op-outcomes"><div class="op-box-heading"><h2>Opening outcomes</h2><p>Select a price range to see its order ticket.</p></div><div class="op-list">${O.bands(p).map(b => {
      const active = b.id === a.band.id;
      const sample = active ? a : O.analyze(p, b.spot);
      return `<button class="op-outcome ${active ? 'op-active' : ''}" data-opening-band="${b.id}" aria-pressed="${active}"><span class="op-outcome-copy"><strong>${b.title}</strong><span>${safe(range(b))}</span><b>${actionNames[sample.choice]} at ${number(sample.spot)}</b></span><span class="op-spark">${plot(p, sample, sample[sample.choice], null, true)}</span></button>`;
    }).join('')}</div><p class="op-footnote">Selecting a range loads model prices. Enter opening quotes to see the action at an observed price.</p></section>`;
  }

  function ticket(p, a, selected) {
    const isChoice = selected.id === a.choice;
    const why = isChoice ? a.reason : selected.id === 'hold' ? `Keep the original ${number(p.upper - p.lower)}-point spread through expiry.` : selected.id === 'close' ? 'Closing both legs fixes the result at the assumed fills.' : 'Keeping the lower call and moving the short call exchanges some upside for the roll cash flow.';
    const quantity = `${number(p.lots)} ${p.lots === 1 ? 'lot' : 'lots'} · ${number(a.units)} units`;
    const actionRows = selected.ticket.length ? selected.ticket.map(t => `<div class="op-order"><span class="op-side ${t.action.startsWith('Buy') ? 'op-buy' : 'op-sell'}">${t.action}</span><strong>${number(t.strike)} CE</strong><span class="op-qty">${quantity}</span><span class="op-price">${rupees(t.price)}</span></div>`).join('') :
      `<div class="op-no-order"><strong>No order</strong><span>Keep long ${number(p.lower)} CE and short ${number(p.upper)} CE, ${quantity} each.</span></div>`;
    const legKept = selected.id === 'narrow' ? `<div class="op-kept">Keep the long ${number(p.lower)} CE · ${quantity}.</div>` : '';
    const goalPoints = Math.ceil((p.effectiveDebit + (p.target + a.fee) / a.units) * 20 - 1e-9) / 20;
    const threshold = `For a ${pnl(p.target)} exit, ${number(p.lower)} bid less ${number(p.upper)} ask must reach <strong>${goalPoints.toFixed(2)} pts</strong> on a 0.05-point grid.`;
    const net = selected.id === 'hold' ? '' : `<div class="op-ticket-net"><span>Net ${selected.netCredit < 0 ? 'debit' : 'credit'} after ${rupees(a.fee)} in assumed costs</span><strong>${rupees(Math.abs(selected.netCredit))}</strong></div>`;
    return `<section class="panel op-ticket"><div class="op-ticket-top"><span class="op-eyebrow">${isChoice ? 'Rule action' : 'Alternative'} · ${safe(p.symbol)} ${number(a.spot)}</span><button class="op-text-btn" data-opening="assumptions">Edit rule inputs</button></div><h2>${selected.title}</h2><p class="op-reason">${why}</p><div class="op-ticket-expiry">${safe(date(p.expiry))} expiry · ${v.manual ? 'Manually entered opening prices' : 'Model opening prices'}</div>${actionRows}${legKept}${net}<p class="op-trigger">${threshold}</p></section>`;
  }

  function graphBody(p, a, selected) {
    const g = geometry(p, a, selected);
    const cursor = Math.max(g.lo, Math.min(g.hi, v.cursor ?? a.spot));
    const before = E.expiryPnL(a.hold.position, cursor), after = E.expiryPnL(selected.position, cursor);
    return `<div class="op-plot">${plot(p, a, selected, cursor)}</div><div class="op-slider"><label for="opening-cursor">Settlement level <strong>${number(cursor)}</strong></label><input id="opening-cursor" aria-label="Expiry settlement level" type="range" min="${g.lo}" max="${g.hi}" step="any" value="${cursor}"></div>
      <div class="op-readout"><div><span>Before</span><strong class="${signedClass(before)}">${pnl(before)}</strong></div><div><span>After</span><strong class="${signedClass(after)}">${pnl(after)}</strong></div><div><span>Difference</span><strong class="${signedClass(after - before)}">${pnl(after - before)}</strong></div></div>`;
  }

  function graphPanel(p, a, selected) {
    return `<section class="panel op-graph"><div class="op-box-heading"><h2>Before and after at expiry</h2><p>${safe(date(p.expiry))} settlement · total P&L in rupees</p></div><div class="op-compare" role="group" aria-label="Compare a different action">${['hold', 'narrow', 'close'].map(id => `<button data-opening-compare="${id}" aria-pressed="${id === selected.id}" ${!a[id] || (id === 'close' && a.quotes.longBid === 0) || (id === 'narrow' && a.quotes.middleBid === 0) ? 'disabled title="A positive sell bid is required"' : ''}>${actionNames[id]}</button>`).join('')}</div>
      <div class="op-legend"><span><i></i>Before · original spread</span><span><i></i>After · ${actionNames[selected.id].toLowerCase()}</span></div><div id="opening-graph-body">${graphBody(p, a, selected)}</div>
      <table class="op-bounds"><thead><tr><th>Expiry outcome</th><th>Before</th><th>After</th></tr></thead><tbody>${[['Worst result', 'worst'], ['Best result', 'best']].map(([name, key]) => `<tr><th>${name}</th><td class="${signedClass(a.hold[key])}">${pnl(a.hold[key])}</td><td class="${signedClass(selected[key])}">${pnl(selected[key])}</td></tr>`).join('')}</tbody></table><p class="op-footnote">${selected.id === 'hold' ? 'Holding leaves the two payoff lines on top of each other. ' : ''}Expiry uses intrinsic value. Future settlement charges are excluded.</p></section>`;
  }

  function renderPage() {
    const { p, a, selected } = current();
    const builder = O.fromPosition(state);
    const be = p.lower + p.effectiveDebit;
    const strategy = `<b>Long ${number(p.lower)} CE</b><span class="op-divider">/</span><b>Short ${number(p.upper)} CE</b>`;
    const referenceLabel = p.example ? 'Practice P&L' : 'Entered position P&L';
    const basisLabel = p.example && !v.settings.basisEntered ? 'practice debit' : 'entered basis';
    return `<div class="op-page"><section class="op-position" aria-label="Position under review"><div class="op-position-name"><span>${safe(p.symbol)} · ${safe(date(p.expiry))} expiry · ${number(a.units)} units</span><div>${strategy}</div></div><div><span>Reference spot</span><strong>${number(p.refSpot)}</strong></div><div><span>${referenceLabel}</span><strong class="${signedClass(p.referencePnl)}">${pnl(p.referencePnl, 2)}</strong></div><div><span>Expiry breakeven · ${basisLabel}</span><strong>${be > p.lower && be < p.upper ? number(be) : 'See expiry bounds'}</strong></div></section>
      <div class="op-toolbar"><form id="opening-model"><label for="opening-spot">Test an opening spot</label><input id="opening-spot" name="spot" type="number" min="0.01" max="10000000" step="any" required value="${a.spot}"><button class="btn small" type="submit">Preview</button></form><div class="op-valuation"><span>Exit at this open</span> <strong class="${signedClass(a.close.worst)}">${a.quotes.longBid > 0 ? pnl(a.close.worst) : 'No sell bid'}</strong></div><div class="op-mode" role="status"><span class="op-dot ${v.manual ? 'manual' : ''}"></span>${v.manual ? 'Entered quotes · ' + safe(v.manual.time) + ' IST' : 'Model preview · illustrative premiums'}${!v.manual && v.lastManual ? '<button class="op-text-btn" data-opening="resume">Restore my quotes</button>' : ''}</div></div>
      <div class="op-layout">${outcomeList(p, a)}<div class="op-detail">${ticket(p, a, selected)}${graphPanel(p, a, selected)}</div></div>
      <details class="panel op-method"><summary>Position data and decision rules</summary><div><p>${p.example ? 'The practice spread uses an illustrative 84-point debit.' : 'This same-expiry call spread uses the two legs and realised P&L in Position builder.'} Effective debit equals the net entry premium less realised P&L per unit.</p><p>The rule seeks to preserve saleable premium on weak or flat openings and close once the entered recovery target is available after costs. On a rebound below the long strike it tests a funded roll to ${p.middle ? number(p.middle) : 'an intermediate strike'} while retaining a path to the target. Otherwise it holds. Flat spans approximately ±0.5% around the reference spot. These thresholds are planning assumptions.</p><p>Model quotes use Black–Scholes, ${number(p.iv)}% IV, ${number(p.rate)}% annual rate, zero dividend yield, ${number(p.days, 3)} calendar days remaining and a half-point bid/ask offset on each side. Manual quotes replace the model for one opening spot. Each two-leg change includes ${rupees(2 * p.perOrder)} in assumed charges.</p><p><a href="https://www.optionseducation.org/strategies/all-strategies/bull-call-spread-debit-call-spread" target="_blank" rel="noopener">Bull call spread payoff reference</a></p><div class="op-method-actions"><button class="btn small" data-opening="assumptions">Edit assumptions</button>${v.source === 'builder' ? '<button class="btn small" data-opening="example">Use practice spread</button>' : builder ? '<button class="btn small" data-opening="builder">Use my builder spread</button>' : '<button class="btn small" data-page="position">Open position builder</button>'}</div></div></details></div>`;
  }

  function field(id, label, value, attr = '', help = '') {
    return `<div class="field"><label for="op-${id}">${label}</label><input id="op-${id}" name="${id}" type="number" step="any" ${attr} value="${value ?? ''}">${help ? `<small>${help}</small>` : ''}</div>`;
  }

  function editor(kind) {
    const { p, a } = current();
    const manual = kind === 'quotes';
    const q = v.manual?.quotes || {};
    const caption = manual ? 'Use bid and ask prices with enough quantity for the full spread, captured at the same time.' : 'These inputs set the cost basis, the recovery rule and the illustrative opening premiums.';
    const inputs = manual ?
      field('spot', `Opening ${safe(p.symbol)} spot`, a.spot, 'min="0.01" max="10000000" required') +
      `<div class="field"><label for="op-time">${p.example ? '30 Nov quote time (IST)' : 'Quote date and time (IST)'}</label><input id="op-time" name="time" type="${p.example ? 'time' : 'datetime-local'}" value="${safe(v.manual?.inputTime || '')}" required></div>` +
      field('longBid', `${number(p.lower)} CE · sell bid`, q.longBid, 'min="0" max="10000000" required') +
      field('shortAsk', `${number(p.upper)} CE · buy ask`, q.shortAsk, 'min="0.01" max="10000000" required') +
      (p.middle === null ? '' : field('middleBid', `${number(p.middle)} CE · sell bid (optional)`, q.middleBid, 'min="0" max="10000000"', 'Needed to price a roll of the short call.')) :
      field('effectiveDebit', 'Effective entry debit (pts)', p.effectiveDebit, 'min="-100000" max="100000" required', `Net debit paid less realised P&L ÷ ${number(a.units)}.${p.example ? ' The practice debit is 84 pts.' : ''}`) +
      field('target', 'Recovery target P&L (₹)', p.target, 'min="0" max="1000000000" required', 'The rule closes when the quoted net exit reaches this amount.') +
      field('perOrder', 'All-in cost allowance per order (₹)', p.perOrder, 'min="0" max="100000" required', 'Each exit or roll has two orders. Include expected charges.') +
      field('iv', 'Model implied volatility (%)', p.iv, 'min="0.01" max="300" required') +
      field('days', 'Model days to expiry at opening', Number(p.days.toFixed(6)), 'min="0.001" max="730" required');
    openModal(`<form id="opening-editor" data-kind="${kind}"><h2>${manual ? 'Enter opening quotes' : 'Edit planning assumptions'}</h2><p>${caption}</p><div class="fields two op-form-fields">${inputs}</div><p class="error-box" id="op-input-error" role="alert" hidden></p><div class="actions"><button type="submit" class="btn primary">${manual ? 'Use these quotes' : 'Apply assumptions'}</button><button type="button" class="btn subtle" data-action="close-modal">Cancel</button></div></form>`);
  }

  document.addEventListener('submit', event => {
    const form = event.target;
    if (!['opening-model', 'opening-editor'].includes(form.id)) return;
    event.preventDefault();
    const formData = new FormData(form);
    const val = k => formData.get(k) === null || String(formData.get(k)).trim() === '' ? null : Number(formData.get(k));
    const p = position();
    try {
      if (form.id === 'opening-model') {
        const spot = val('spot');
        O.analyze(p, spot);
        resetScenario();
        v.spot = spot;
      } else if (form.dataset.kind === 'quotes') {
        const spot = val('spot');
        const quotes = { longBid: val('longBid'), shortAsk: val('shortAsk'), middleBid: val('middleBid') };
        O.analyze(p, spot, quotes);
        const inputTime = String(formData.get('time'));
        const time = p.example ? '30 Nov ' + inputTime : inputTime.replace('T', ' ');
        resetScenario();
        v.spot = spot;
        v.manual = { quotes, inputTime, time, spot };
        v.lastManual = v.manual;
      } else {
        const s = Object.fromEntries(['effectiveDebit', 'perOrder', 'target', 'days', 'iv'].map(k => [k, val(k)]));
        if (!validSettings(s)) throw Error('Check the numeric limits shown for each input.');
        s.basisEntered = Boolean(v.settings.basisEntered || s.effectiveDebit !== O.fixture.effectiveDebit);
        v.settings = s;
        v.compare = null;
        if (p.example) { try { localStorage.setItem('vos-opening-practice-v1', JSON.stringify(s)); } catch {} }
      }
      if (form.id === 'opening-editor') document.getElementById('modal').close();
      render();
    } catch (e) {
      const error = document.getElementById('op-input-error');
      if (error) { error.hidden = false; error.textContent = e.message; } else toast(e.message, true);
    }
  });

  function updateCursor(x) {
    const { p, a, selected } = current();
    const g = geometry(p, a, selected);
    v.cursor = Math.max(g.lo, Math.min(g.hi, x));
    const body = document.getElementById('opening-graph-body');
    body.querySelector('.op-plot').innerHTML = plot(p, a, selected, v.cursor);
    body.querySelector('#opening-cursor').value = v.cursor;
    body.querySelector('label strong').textContent = number(v.cursor);
    const before = E.expiryPnL(a.hold.position, v.cursor), after = E.expiryPnL(selected.position, v.cursor);
    body.querySelectorAll('.op-readout strong').forEach((el, i) => {
      const value = [before, after, after - before][i];
      el.textContent = pnl(value);
      el.className = signedClass(value);
    });
  }

  document.addEventListener('input', event => {
    if (event.target.id === 'opening-cursor') updateCursor(Number(event.target.value));
  });
  document.addEventListener('click', event => {
    const target = event.target.closest('[data-opening], [data-opening-band], [data-opening-compare], [data-opening-plot]');
    if (!target) return;
    if (target.dataset.opening === 'quotes' || target.dataset.opening === 'assumptions') return editor(target.dataset.opening);
    if (target.dataset.opening === 'builder' || target.dataset.opening === 'example') {
      v.source = target.dataset.opening;
      v.positionKey = '';
    } else if (target.dataset.opening === 'resume' && v.lastManual) {
      resetScenario();
      v.manual = v.lastManual;
      v.spot = v.manual.spot;
    } else if (target.dataset.openingBand) {
      const band = O.bands(position()).find(b => b.id === target.dataset.openingBand);
      if (!band) return;
      resetScenario();
      v.spot = band.spot;
    } else if (target.dataset.openingCompare) {
      v.compare = target.dataset.openingCompare;
    } else if (target.hasAttribute('data-opening-plot')) {
      const { p, a, selected } = current();
      const g = geometry(p, a, selected);
      const matrix = target.getScreenCTM();
      if (!matrix) return;
      const point = target.createSVGPoint();
      point.x = event.clientX;
      point.y = event.clientY;
      const svgX = point.matrixTransform(matrix.inverse()).x;
      updateCursor(g.lo + (svgX - 66) / (620 - 66 - 19) * (g.hi - g.lo));
      return;
    }
    render();
  });

  return { render: renderPage, isExample: () => position().example };
})();
