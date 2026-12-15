'use strict';
window.Scanner = (() => {
  const M = window.Market;
  const E = window.VibeEngine;
  const I = window.VibeIntelligence;
  const local = ['127.0.0.1', 'localhost'].includes(location.hostname);
  const labels = { up: 'Bullish', down: 'Bearish', flat: 'Range', mixed: 'Mixed', missing: 'Incomplete' };
  const data = { synthetic: {}, import: {}, dhan: {} };
  for (const symbol of Object.keys(M.names)) data.synthetic[symbol] = M.fixture(symbol);
  const ui = {
    source: 'synthetic', symbol: 'NIFTY', frame: '1h', rules: { ...M.rules },
    picked: '', cursor: null, busy: false, expiries: {}, eventChecks: {}, demoModes: {},
    timer: null, refresh: false, error: '', showAll: false
  };
  const toneFor = mode => ({ up:'up', down:'down', flat:'range' }[mode] || 'neutral');
  const display = (x,d=1) => Number.isFinite(x) ? x.toLocaleString('en-IN',{maximumFractionDigits:d}) : '—';
  const cash = x => x === Infinity ? 'Uncapped' : !Number.isFinite(x) ? '—' :
    (x < 0 ? '−' : '') + '₹' + display(Math.abs(x),0);
  const profit = x => x > 0 && Number.isFinite(x) ? '+' + cash(x) : cash(x);
  const paint = x => x < 0 ? 'neg' : x > 0 ? 'pos' : '';
  const dateText = (time,format) => new Intl.DateTimeFormat('en-IN', {timeZone:'Asia/Kolkata',...format}).format(new Date(time));
  const dateLabel = expiry => dateText(expiry+'T12:00:00Z',{day:'numeric',month:'short',year:'numeric'});
  const timestamp = t => dateText(t,{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})+' IST';
  const snap = () => data[ui.source][ui.symbol];
  const button = (id,label,kind='') => `<button type="button" class="btn ${kind}" data-scan="${id}">${label}</button>`;
  const eventKey = s => [s.source,s.symbol,s.expiry,new Date(s.chainReceivedAt+19800000).toISOString().slice(0,10)].join('/');
  function getRules(s) {
    return {...ui.rules, event:ui.eventChecks[eventKey(s)] || (s.source==='synthetic' ? 'clear' : 'unknown')};
  }
  function current() {
    const s = snap();
    if (!s) return {};
    const a = M.analyze(s, getRules(s));
    const plan = a.plans.find(p=>p.key===ui.picked) || a.top;
    return {s,a,plan};
  }
  function reset() {
    ui.cursor = null;
    ui.picked = '';
    ui.showAll = false;
  }
  function redraw() { if (page === 'scan') render(); }
  function nameOf(p) {
    if (p.family==='condor') return 'Iron condor';
    if (p.family==='single') return p.direction==='up'?'Long call':'Long put';
    if (p.family==='volatility') return 'Long straddle';
    if (p.family==='credit') return p.direction==='up'?'Bull put spread':'Bear call spread';
    return p.direction==='up'?'Bull call spread':'Bear put spread';
  }
  function spark(s) {
    const values = s.candles.slice(-32).map(b=>b.close);
    if (!values.length) return '';
    const lo = Math.min(...values), span = Math.max(.01,Math.max(...values)-lo);
    const path = values.map((c,i)=>(i?'L':'M')+(i*84/Math.max(1,values.length-1)).toFixed(1)+','+(25-(c-lo)*21/span).toFixed(1)).join(' ');
    return `<svg viewBox="0 0 84 29" aria-hidden="true"><path d="${path} L84,29 L0,29Z" fill="currentColor" opacity=".07"/><path d="${path}" stroke="currentColor" fill="none" stroke-width="1.6"/></svg>`;
  }
  function tape(selected) {
    return `<div class="sc-tape" aria-label="Index market conditions">${Object.entries(M.names).map(([key,name])=>{
      const s=data[ui.source][key];
      const reading = key===ui.symbol ? selected : s && M.analyze(s,getRules(s));
      const mode = reading?.mode || 'missing';
      const match = reading?.top ? nameOf(reading.top) : 'Wait';
      const old=s?.source==='dhan' && Date.now()-s.chainReceivedAt>45000;
      return `<button class="sc-index ${toneFor(old?'missing':mode)}" data-market="${key}" aria-pressed="${ui.symbol===key}" ${ui.busy?'disabled':''}>
        <span>${name}</span><strong>${s?display(s.spot,2):'—'}</strong>
        <div><span>${old?'Stale':s?labels[mode]:'No data'}</span>${s?spark(s):''}</div><small>${!s?'Load index':old?'Refresh':match}</small></button>`;
    }).join('')}</div>`;
  }
  function candleChart(a) {
    const hourly=ui.frame==='1h';
    const series=hourly?a.s.candles:a.s.fastCandles;
    const info=hourly?a.hour:a.fast;
    const bars=series.slice(-54);
    if (bars.length<2) return '<div class="sc-placeholder">Load completed candles for this timeframe.</div>';
    const start=series.length-bars.length;
    const st=info.line.filter(x=>x.i>=start);
    const vals=[...bars.flatMap(b=>[b.high,b.low]),...st.map(t=>t.value)];
    const lo=Math.min(...vals),hi=Math.max(...vals),pad=Math.max(.1,(hi-lo)*.09);
    const x=i=>10+530*(i+.5)/bars.length;
    const y=v=>12+192*(hi+pad-v)/(hi-lo+2*pad);
    const grid=Array.from({length:5},(_,i)=>{
      const val=lo+(hi-lo)*i/4;
      return `<line x1="6" x2="545" y1="${y(val)}" y2="${y(val)}" stroke="#26333c" stroke-dasharray="3 4"/><text x="614" y="${y(val)+4}" text-anchor="end">${display(val,0)}</text>`;
    }).join('');
    const bodies=bars.map((b,i)=>{
      const color=b.close>=b.open?'#5ed5ac':'#f28b87';
      return `<g><title>${timestamp(b.time)} · O ${display(b.open)} H ${display(b.high)} L ${display(b.low)} C ${display(b.close)}</title><path d="M${x(i)} ${y(b.high)} V${y(b.low)}" stroke="${color}"/><rect x="${x(i)-3}" y="${Math.min(y(b.open),y(b.close))}" width="6" height="${Math.max(1.2,Math.abs(y(b.open)-y(b.close)))}" fill="${color}" rx=".7"/></g>`;
    }).join('');
    const trail=st.map((t,i)=>i&&st[i-1].sign===t.sign?`<path d="M${x(t.i-start-1)} ${y(st[i-1].value)} H${x(t.i-start)} V${y(t.value)}" stroke="${t.sign>0?'#99b7fa':'#f2b778'}" stroke-width="1.8" fill="none"/>`:'').join('');
    const times=[0,.33,.66,1].map((f,i)=>{
      const j=Math.round(f*(bars.length-1));
      return `<text x="${x(j)}" y="226" text-anchor="${i===0?'start':i===3?'end':'middle'}">${dateText(bars[j].time,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hour12:false})}</text>`;
    }).join('');
    return `<svg viewBox="0 0 620 232" class="sc-candles" role="img" aria-label="Last ${bars.length} closed ${ui.frame} candles and Supertrend">${grid}${trail}${bodies}${times}</svg>`;
  }
  function marketPanel(a) {
    const s=a.s, frame=ui.frame==='1h'?a.hour:a.fast;
    const trend=frame.sign ? frame.sign>0?'Up':'Down':'—';
    const simple=(title,val,note)=>`<div><span>${title}</span><strong>${val}</strong><small>${note}</small></div>`;
    return `<section class="sc-panel sc-market"><div class="sc-row"><div><h2>${M.names[s.symbol]} <span class="sc-badge ${toneFor(a.mode)}">${labels[a.mode]}</span></h2><p>Spot ${display(s.spot,2)} · ${s.source==='synthetic'?'Simulated series':timestamp(s.chainReceivedAt)}</p></div><div class="sc-tabs">${['15m','1h'].map(t=>`<button data-timeframe="${t}" aria-pressed="${ui.frame===t}">${t}</button>`).join('')}</div></div>
      ${candleChart(a)}
      <div class="sc-signals">${simple('Supertrend',trend,frame.stop?display(frame.stop)+' · 10, 3':'Need more bars')}${simple('RSI · 14',display(frame.rsi),'Momentum')}${simple('ADX · 14',display(frame.adx),'Trend strength')}${simple('India VIX',display(s.vix),'Market context')}</div>
      <div class="sc-vol"><div><span>ATM IV</span><b>${display(a.ctx.iv)}%</b></div><div><span>20D realised</span><b>${display(a.ctx.realizedVol)}%</b></div><div><span>IV / realised</span><b>${display(a.ctx.ivToRV,2)}×</b></div><div><span>1σ to expiry</span><b>±${display(a.move,0)} pts</b></div></div></section>`;
  }
  function explanation(a,plan) {
    if (plan.key!==a.top?.key) return !a.top ? 'The screen is on hold. This comparison uses the selected snapshot.' : plan.why+'. Compare its risk with the first match.';
    const trend=a.mode==='flat'?'Both timeframes show a range':(a.mode==='up'?'Bullish':'Bearish')+' hourly trend with 15-minute confirmation';
    const why={credit:'Rich premiums favour testing a hedged credit spread.',single:'Lower IV favours testing a single long option.',debit:'The short leg reduces the premium paid and caps the payoff.',condor:'Rich premiums and a reviewed event calendar allow a hedged range trade.'};
    return trend+'. '+why[plan.family];
  }
  function payoff(a,p) {
    const s=a.s,span=Math.max(s.spot*.016,(a.move||0)*1.45,...p.legs.map(l=>Math.abs(l.strike-s.spot)*1.25),...p.breakevens.map(b=>Math.abs(b-s.spot)*1.15));
    const lo=Math.max(0,s.spot-span),hi=s.spot+span;
    const nodes=[lo,...p.legs.map(l=>l.strike),...p.breakevens,hi].sort((x,y)=>x-y);
    const values=nodes.map(b=>E.expiryPnL(p,b));
    const low=Math.min(0,...values),high=Math.max(0,...values);
    const x=v=>10+374*(v-lo)/(hi-lo),y=v=>9+88*(high-v)/Math.max(.01,high-low);
    const line=nodes.map((v,i)=>(i?'L':'M')+x(v)+','+y(values[i])).join(' ');
    const cursor=Math.min(hi,Math.max(lo,ui.cursor??s.spot));
    const base=y(0);
    const value=E.expiryPnL(p,cursor);
    return `<div class="sc-row sc-spot"><span>Expiry payoff</span><strong id="sc-out" class="${paint(value)}">${display(cursor,0)} · ${profit(value)}</strong></div>
      <svg viewBox="0 0 394 120" class="sc-payoff" role="img" aria-label="${nameOf(p)} expiration profit and loss">
      <defs><clipPath id="gain"><rect width="394" height="${base}"/></clipPath><clipPath id="loss"><rect y="${base}" width="394" height="${110-base}"/></clipPath></defs>
      <path d="M10 ${base} H384" stroke="#52616d" stroke-dasharray="3 3"/>
      ${[['gain','#63d9b1'],['loss','#f39094']].map(([id,color])=>`<g clip-path="url(#${id})"><path d="${line} L384 ${base} L10 ${base}Z" fill="${color}" opacity=".12"/><path d="${line}" stroke="${color}" stroke-width="2.4" fill="none"/></g>`).join('')}
      <path id="sc-pin" d="M${x(cursor)} 4 V101" stroke="#b6c6d4" stroke-dasharray="4 3"/>
      <text x="9" y="116">${display(lo,0)}</text><text x="197" y="116" text-anchor="middle">${display((lo+hi)/2,0)}</text><text x="385" y="116" text-anchor="end">${display(hi,0)}</text></svg>
      <input id="sc-slider" type="range" min="${lo}" max="${hi}" value="${cursor}" step="any" aria-label="Underlying settlement level">`;
  }
  function ticket(a,p) {
    if (!p) return `<section class="sc-panel sc-ticket"><div class="sc-caption">Entry decision</div><h2>Wait · no new trade</h2>${a.reasons.map(r=>`<p>${esc(r)}</p>`).join('')}<div class="sc-wait"><b>Flat position</b><strong>₹0</strong><p>No premium, market exposure or new orders.</p></div>${button('rules','Review risk filters')}${button('method','How matching works','subtle')}</section>`;
    const main = a.top?.key===p.key;
    const caption = !a.top?'Wait · comparison only':!main?'Alternative':a.simulation?'Paper match':'Candidate for review';
    const units = a.r.lots*a.s.lotSize;
    const legRows=p.legs.slice().sort((l,r)=>r.side-l.side).map(l=>`<div class="sc-leg"><b class="${l.side>0?'pos':'neg'}">${l.side>0?'BUY':'SELL'}</b><strong>${display(l.strike)} ${l.type}</strong><span>${units} units</span><b>₹${display(l.entry,2)}</b></div>`).join('');
    return `<section class="sc-panel sc-ticket"><div class="sc-row"><span class="sc-caption">${caption}</span>${main?button('method','Why this?','subtle small'):button('reset','Back to decision','subtle small')}</div>
      <h2>${nameOf(p)}</h2><p>${explanation(a,p)}</p>
      <div class="sc-contract">${dateLabel(a.s.expiry)} · ${a.r.lots} lot${a.r.lots===1?'':'s'} · ${display(a.s.dte,2)} days left</div>${legRows}
      <div class="sc-totals"><div><span>Max loss</span><b class="neg">${cash(-p.worst)}</b></div><div><span>Max gain</span><b class="pos">${cash(p.best)}</b></div><div><span>Break-even</span><b>${p.breakevens.map(v=>display(v,1)).join(' / ')||'—'}</b></div></div>
      ${payoff(a,p)}<div class="sc-actions">${button('details','View trade plan','primary')}${button('record','Save analysis')}</div></section>`;
  }
  function compare(a,plan) {
    const list=ui.showAll?a.plans:a.plans.slice(0,5);
    return `<section class="sc-panel sc-compare"><div class="sc-row"><h2>Strategy comparison</h2>${button('rules','Risk filters','small')}</div>
      <p>Budget ${cash(a.r.budget)} · ${a.r.lots} lot(s) · ${a.plans.length} priced · ${a.rejected.liquidity} liquidity exclusions · ${a.rejected.budget} risk or payoff exclusions · ${a.rejected.event} event exclusions</p>
      <div class="table-wrap"><table><thead><tr><th>Strategy</th><th>Strikes</th><th>Maximum loss</th><th>Maximum gain</th><th>Stress P&L</th><th>Screen</th></tr></thead><tbody>
      ${list.map(p=>`<tr class="${p.key===plan?.key?'sc-selected':''}"><td><button data-candidate="${esc(p.key)}">${nameOf(p)}</button></td><td>${p.legs.map(l=>display(l.strike,1)).join(' / ')}</td><td>${cash(-p.worst)}</td><td>${cash(p.best)}</td><td class="${paint(p.stressWorst)}">${profit(p.stressWorst)}</td><td>${p.key===a.top?.key?'First match':!a.top?'Wait':p.why}</td></tr>`).join('')}
      <tr><td>No new trade</td><td>—</td><td>₹0</td><td>₹0</td><td>₹0</td><td>Baseline</td></tr></tbody></table></div>
      ${a.plans.length>5?button('all',ui.showAll?'Show fewer':'Show all '+a.plans.length+' structures','small subtle'):''}
      <p>Entry fills include slippage and a per-order allowance in P&L. Settlement charges and broker margin are excluded. Stress P&L uses three model shocks.</p></section>`;
  }
  function renderBoard() {
    const {s,a,plan}=current();
    const demo=ui.source==='synthetic', broker=ui.source==='dhan';
    const src=demo?'Simulation':broker?'Local Dhan':'Imported replay';
    const choices=ui.expiries[ui.symbol]||[];
    const mode=ui.demoModes[ui.symbol]||'default';
    return `<div class="scanner">
      <div class="sc-row sc-head"><div><h1>Market scanner</h1><p>${demo?'Simulated markets for testing the rules':broker?'Read-only broker snapshots · local session':'Historical snapshot · paper analysis'}</p></div>
      <div class="sc-actions">${button('manual','Manual check')}${button('data',src+' · Data source')}${button('rules','Risk settings','primary')}</div></div>
      ${tape(a)}<div class="sc-row sc-tools"><div class="sc-actions">
      ${demo?`<label>Scenario <select id="sc-demo">${Object.entries({default:'Index example',up:'Bullish',down:'Bearish',flat:'Range',mixed:'Conflicting signals'}).map(([k,t])=>`<option value="${k}" ${k===mode?'selected':''}>${t}</option>`).join('')}</select></label>`:''}
      ${broker&&choices.length?`<label>Expiry <select id="sc-expiry" ${ui.busy?'disabled':''}>${choices.map(t=>`<option value="${t}" ${t===s?.expiry?'selected':''}>${dateLabel(t)}</option>`).join('')}</select></label>`:''}
      ${s?`<label>Events <select id="sc-event">${Object.entries({unknown:'Unchecked',clear:'Reviewed · clear',major:'Major event'}).map(([k,t])=>`<option value="${k}" ${getRules(s).event===k?'selected':''}>${t}</option>`).join('')}</select></label>`:''}
      </div><div class="sc-actions">${broker?`<button class="btn small" data-scan="live" ${ui.busy?'disabled':''}>${ui.busy?'Fetching…':'Refresh index'}</button>${s?button('auto',ui.refresh?'Pause refresh':'Every 30s','small'):''}`:''}
      ${s?button('export','Export snapshot','small subtle'):''}${button('import','Import JSON','small')}</div></div>
      ${ui.error?`<div class="error-box" role="alert">${esc(ui.error)}</div>`:''}
      ${s?`${broker?`<div class="sc-age">Received ${timestamp(s.chainReceivedAt)} · ${Math.max(0,Math.round((Date.now()-s.chainReceivedAt)/1000))}s ago · Individual exchange quote ages unavailable</div>`:''}
      <div class="sc-grid">${marketPanel(a)}${ticket(a,plan)}</div>${compare(a,plan)}`:
      `<section class="sc-panel"><h2>${M.names[ui.symbol]} · Wait for data</h2><p>${broker?'Fetch this index and choose a listed expiry.':'Import a market snapshot for this index or explore the simulated examples.'}</p>${button('data','Choose data source')}</section>`}
      <div class="sc-bottom">${button('method','How strategies are matched','small subtle')}<span>Rule-based research · ${demo?'Illustrative contracts and premiums':broker?'Verify fills and market holidays':'Replay only'}</span></div></div>`;
  }
  const closeBtn=()=>btn('Close','close-modal','subtle');
  function manualDialog() {
    const choice=(key,label,items)=>`<label>${label}<select name="${key}" required><option value="">Select…</option>${items.map(([v,t])=>`<option value="${v}">${t}</option>`).join('')}</select></label>`;
    const number=(key,label,max=100)=>`<label>${label}<input name="${key}" type="number" min="${max===100?0:0.01}" max="${max}" step="any" required></label>`;
    const signs=[['up','Bullish'],['down','Bearish']];
    openModal(`<h2>${M.names[ui.symbol]} · Manual check</h2>
      <p>Use closed candles and one expiry. No example values are used. Check the hourly close against EMA 20 and EMA 50, in that order. Choose mixed if the stack or EMA 20 slope disagrees.</p>
      <form id="manual-check" autocomplete="off">
      <div class="manual-grid">
      ${choice('structure','1h price / EMA 20 / 50',[['up','Descending values · rising EMA'],['down','Ascending values · falling EMA'],['mixed','Mixed or flat']])}
      ${choice('event','Scheduled events',[['unknown','Unchecked'],['major','Major event'],['clear','Reviewed · clear']])}
      ${choice('hour','1h SuperTrend (10, 3)',signs)}${choice('fast','15m SuperTrend (10, 3)',signs)}
      ${number('adx','1h ADX (14)')}${number('fastAdx','15m ADX (14)')}
      ${number('rsi','1h RSI (14)')}${number('fastRsi','15m RSI (14)')}
      ${number('iv','Near-ATM IV (%)',300)}${number('rv','20-day annualised RV (%)',300)}
      </div><p>Use historical volatility for RV. If any reading is unavailable, wait.</p>
      <button class="btn primary" type="submit">Check strategy family</button>
      <h3 class="mt" aria-live="polite" id="manual-match"></h3></form>
      <p>Research only. This simplified check cannot validate quotes, strikes, expiry or loss limits. Model real premiums in Position builder before comparing risks. Closing returns to the previous data source.</p>${closeBtn()}`);
    const form=$('manual-check');
    form.oninput=()=>{$('manual-match').textContent='';};
    form.onsubmit=e=>{
      e.preventDefault();
      const x=Object.fromEntries(new FormData(form));
      for(const field of form.querySelectorAll('input')) x[field.name]=field.valueAsNumber;
      $('manual-match').textContent=M.manualCheck(x);
    };
  }
  function dataDialog() {
    openModal(`<h2>Choose market data</h2>
      <p>Simulations cover six indices. A JSON snapshot can replay real quotes and completed candles locally in this browser.</p>
      <div class="actions">${button('sample','Use simulation')}${button('import','Import snapshot','primary')}${button('example','Get example JSON')}</div>
      <h3 class="mt">Dhan · local server</h3><p>${local?'Set DHAN_CLIENT_ID and DHAN_ACCESS_TOKEN in your local .env file, restart the server, then connect.':'GitHub Pages serves static files. Run npm start on your computer with Dhan credentials in .env and open the local address. Export a snapshot there to review it here.'}</p>
      ${local?button('live','Fetch '+M.names[ui.symbol],'primary'):''}
      <p>Portfolio imports and optional AI review are available in the local Position defense desk. Keep broker tokens out of uploaded files.</p>${closeBtn()}`);
  }
  function method() {
    openModal(`<h2>How the screen chooses</h2>
      <p>The hourly chart sets direction using EMA 20/50, ADX ≥ 22, RSI ≥ 53 or ≤ 47 and Supertrend (10, 3). The last closed 15-minute bar must agree on Supertrend and the RSI side of 50. A weak ADX on both timeframes with neutral RSI qualifies as a range. Other combinations give Wait.</p>
      <div class="table-wrap"><table><thead><tr><th>Condition</th><th>Structure to test</th></tr></thead><tbody>
      <tr><td>Trend · IV/RV below 0.85</td><td>Long call or put</td></tr>
      <tr><td>Trend · 0.85 to below 1.15</td><td>Bull call or bear put debit spread</td></tr>
      <tr><td>Trend · 1.15 or more, clear events</td><td>Bull put or bear call credit spread</td></tr>
      <tr><td>Range · 1.15 or more, clear events</td><td>Iron condor</td></tr>
      <tr><td>Mixed, major event or no qualifying legs</td><td>Wait</td></tr></tbody></table></div>
      <p>IV is the mean valid IV within 0.5% of spot. RV is annualised volatility of 20 daily log returns. These horizons differ. The cutoffs are editable in market.js and have no established trading edge. India VIX is context. Greeks describe exposure after the structure is chosen.</p>
      <p>Among matching structures, the screen minimises maximum expiry loss, then prefers better stress P&L. It never ranks by forecast profit. Each leg needs the full quantity on both sides, volume, open interest and a sufficiently narrow spread.</p>
      <p>For live data, check the event calendar first. Review after a trend flip, at the next opening gap or when the next expiry becomes necessary. Confirm margin, charges and executable quotes independently.</p>
      <div class="actions">${closeBtn()}</div>`);
  }
  function riskDialog() {
    const fields=[['budget','Loss limit per position (₹)',1,1e8,1],['lots','Lots',1,100,1],['perOrder','Cost per order (₹)',0,1e5,'any'],['slippage','Slippage per unit (₹)',0,1000,'any'],['maxSpread','Maximum spread (%)',.01,100,'any'],['minOI','Minimum open interest',0,1e10,1],['horizon','Stress horizon (days)',.25,30,'any']];
    openModal(`<form id="sc-risk"><h2>Scanner risk settings</h2><p>These limits apply to new positions across indices. Entry costs count toward the maximum expiry loss.</p><div class="fields two">${fields.map(([k,t,min,max,step])=>`<div class="field"><label for="sc-${k}">${t}</label><input type="number" id="sc-${k}" name="${k}" value="${ui.rules[k]}" min="${min}" max="${max}" step="${step}" required></div>`).join('')}</div><div class="actions mt"><button type="submit" class="btn primary">Apply filters</button>${button('defaults','Restore defaults')}${closeBtn()}</div></form>`);
  }
  function details(a,p) {
    const g=p.greeks;
    const at=Math.min(a.s.dte,a.r.horizon);
    const shock=Math.max(2,2*p.points[3]);
    const scenarios=[[-shock,5],[-1,0],[0,0],[1,0],[shock,5],[0,-5]];
    const conditions=a.mode==='flat'?'Recheck on a break outside either short strike or a confirmed directional trend.':
      'Recheck when the hourly Supertrend flips or 15-minute confirmation fails.';
    openModal(`<h2>${nameOf(p)} · ${M.names[a.s.symbol]}</h2>
      <p>${a.top?.key===p.key?(a.simulation?'Paper match':'Broker snapshot for review'):'Comparison only'} · ${dateLabel(a.s.expiry)} · ${a.r.lots} lot(s) · ${a.s.lotSize} units per lot</p>
      ${p.legs.slice().sort((x,y)=>y.side-x.side).map(l=>`<div class="mini-line"><strong class="${l.side>0?'pos':'neg'}">${l.side>0?'Buy':'Sell'} ${l.qty} × ${display(l.strike)} ${l.type}</strong><span>₹${display(l.entry,2)} / unit</span></div>`).join('')}
      <p>Net ${p.premium>=0?'debit':'credit'} ${cash(Math.abs(p.premium))} before ${cash(-p.booked)} entry fees. Maximum loss ${cash(-p.worst)}. Maximum gain ${cash(p.best)}. Break-even ${p.breakevens.map(x=>display(x,2)).join(' / ')||'—'}.</p>
      <h3>Position Greeks</h3><p>Delta ${display(g.delta,2)} · Gamma ${display(g.gamma,4)} · Theta ${profit(g.theta)} per day · Vega ${profit(g.vega)} per IV point</p>
      <h3>Gap and volatility checks</h3><div class="table-wrap"><table><thead><tr><th>Spot shock</th><th>IV shift</th><th>${display(at,2)}d P&L</th><th>Expiry P&L</th></tr></thead><tbody>${scenarios.map(([move,iv])=>{
        const v=I.scenario(p,a.s,move,iv,at,true);
        const expiry=E.expiryPnL(p,a.s.spot*(1+move/100));
        return `<tr><td>${display(move,2)}%</td><td>${iv} pp</td><td class="${paint(v)}">${profit(v)}</td><td class="${paint(expiry)}">${profit(expiry)}</td></tr>`;
      }).join('')}</tbody></table></div>
      <p>${conditions} Reassess at the next open and before expiry. The scenario model uses per-strike IV, 6% interest, zero dividends and estimated exit costs before expiry. Position Greeks use supplied values with model fallback.</p>
      <div class="actions">${a.top?.key===p.key?button('paper','Open paper position','primary'):''}${button('record','Save analysis')}${closeBtn()}</div>`);
  }
  async function request(path) {
    if (!local) throw Error('Use npm start for Dhan access.');
    const res=await fetch('./api/desk/'+path,{headers:{'X-Vibe-Local':'1'},cache:'no-store',signal:AbortSignal.timeout(60000)});
    if (!res.headers.get('content-type')?.includes('application/json')) throw Error('Run this project with npm start for broker data.');
    const result=await res.json();
    if(!res.ok) throw Error(result.error || 'Broker request failed.');
    return result;
  }
  let generation=0;
  async function fetchIndex(expiry) {
    if (ui.busy) return;
    const key=ui.symbol;
    const seq=++generation;
    ui.source='dhan';
    ui.busy=true;
    ui.error='';
    reset();
    delete data.dhan[key];
    redraw();
    try {
      const base='snapshot?symbol='+encodeURIComponent(key);
      if (!expiry) {
        const result=await request(base);
        if(seq!==generation) return;
        const dates=result.expiries.filter(x=>/^\d{4}-\d{2}-\d{2}$/.test(x)&&Date.parse(x+'T15:30:00+05:30')>Date.now()).sort();
        ui.expiries[key]=dates;
        expiry=dates.find(x=>Date.parse(x+'T15:30:00+05:30')-Date.now()>43200000) || dates[0];
      }
      if (!expiry) throw Error('No future listed expiry was returned for this index.');
      const record=await request(base+'&expiry='+encodeURIComponent(expiry));
      if(seq!==generation) return;
      if(record.symbol!==key||record.expiry!==expiry) throw Error('Snapshot and selected contract differ.');
      data.dhan[key]=M.normalize(record,'dhan');
    } catch(e) {
      if(seq!==generation) return;
      ui.refresh=false;
      ui.error=e.message;
    } finally {
      if(seq===generation){ui.busy=false;redraw();}
    }
  }
  function switchSource(value) {
    generation++;
    ui.source=value;
    ui.busy=false;
    ui.error='';
    ui.refresh=false;
    reset();
  }
  function importFile() {
    const input=document.createElement('input');
    input.type='file';
    input.accept='.json';
    input.onchange=async()=>{
      const file=input.files[0];
      if(!file) return;
      try {
        if(file.size>8e6) throw Error('Use a snapshot smaller than 8 MB.');
        const json=JSON.parse(await file.text());
        const rows=Array.isArray(json)?json:[json];
        if(!rows.length||rows.length>6) throw Error('Import up to six indices per file.');
        const normalized=rows.map(row=>M.normalize(row,'import'));
        if(new Set(normalized.map(s=>s.symbol)).size!==rows.length) throw Error('Use one expiry per index in this file.');
        switchSource('import');
        data.import={};
        for(const s of normalized) {
          data.import[s.symbol]=s;
          delete ui.eventChecks[eventKey(s)];
        }
        ui.symbol=normalized[0].symbol;
        redraw();
      } catch(e) { toast('Snapshot import failed. '+e.message,true); }
    };
    input.click();
  }
  function paperPosition(a,p) {
    const strikes=[...new Set(a.s.chain.map(q=>q.strike))].sort((x,y)=>x-y);
    const step=strikes.slice(1).reduce((min,k,i)=>Math.min(min,k-strikes[i]),Infinity);
    return W.validate({...p,underlying:a.s.symbol,name:'Paper · '+nameOf(p),expiry:a.s.expiry,
      quoteTime:timestamp(a.s.chainReceivedAt),dataSource:'imported',lossBudget:a.r.budget,
      strikeStep:Number.isInteger(step)&&step>0?step:1,
      chain:a.s.chain.filter(q=>q.bid>0&&q.ask>=q.bid).slice(0,1000).map(q=>({type:q.type,strike:q.strike,mark:(q.bid+q.ask)/2}))});
  }
  function saveAnalysis(a,p) {
    if(journal.length>=300) throw Error('Export and clear older decisions first.');
    const position=paperPosition(a,p);
    const entry={id:crypto.randomUUID(),time:new Date().toISOString(),kind:'Market scanner',position,
      title:M.names[a.s.symbol]+' · '+nameOf(p),note:[a.s.source,timestamp(a.s.chainReceivedAt),labels[a.mode],a.top?.key===p.key?'Screen match':'Comparison only','Max loss '+cash(-p.worst)].join(' · '),
      evidence:{version:1,source:a.s.source,received:a.s.chainReceivedAt,rules:a.r,mode:a.mode,iv:a.ctx.iv,rv:a.ctx.realizedVol,
        hour:{adx:a.hour.adx,rsi:a.hour.rsi,supertrend:a.hour.sign},fast:{adx:a.fast.adx,rsi:a.fast.rsi,supertrend:a.fast.sign},
        decision:a.top?.title||'Wait',reasons:a.reasons,worst:p.worst,stress:p.stressWorst,greeks:p.greeks}};
    journal.push(entry);
    persist();
    if(storageOK) toast('Saved in Decision journal.');
  }
  document.addEventListener('submit',e=>{
    if(e.target.id!=='sc-risk')return;
    e.preventDefault();
    for(const [k,v] of new FormData(e.target)) ui.rules[k]=Number(v);
    $('modal').close();
    reset();
    redraw();
  });
  document.addEventListener('input',e=>{
    if(e.target.id!=='sc-slider')return;
    const {plan}=current();
    if(!plan){redraw();return;}
    const x=ui.cursor=Number(e.target.value), v=E.expiryPnL(plan,x);
    $('sc-out').className=paint(v);
    $('sc-out').textContent=display(x,0)+' · '+profit(v);
    $('sc-pin').setAttribute('d','M'+(10+374*(x-Number(e.target.min))/(Number(e.target.max)-Number(e.target.min)))+' 4 V101');
  });
  document.addEventListener('change',e=>{
    const {id,value}=e.target;
    if(id==='sc-demo') {
      ui.demoModes[ui.symbol]=value;
      data.synthetic[ui.symbol]=M.fixture(ui.symbol,value==='default'?null:value);
    } else if(id==='sc-expiry') {fetchIndex(value);return;}
    else if(id==='sc-event') ui.eventChecks[eventKey(snap())]=value;
    else return;
    reset();
    redraw();
  });
  document.addEventListener('click',e=>{
    const el=e.target.closest('[data-market],[data-scan],[data-timeframe],[data-candidate]');
    if(!el)return;
    const {market,scan,timeframe,candidate}=el.dataset;
    if(market){
      ui.symbol=market;ui.error='';ui.refresh=false;reset();
      if(ui.source==='dhan'&&!snap())return void fetchIndex();
      redraw();return;
    }
    if(timeframe){ui.frame=timeframe;redraw();return;}
    if(candidate){ui.picked=candidate;ui.cursor=null;redraw();document.querySelector('.sc-ticket')?.scrollIntoView({block:'nearest'});return;}
    const {s,a,plan}=current();
    if($('modal').open)$('modal').close();
    try {
      switch(scan) {
        case 'manual':return manualDialog();
        case 'data':return dataDialog();
        case 'sample':switchSource('synthetic');break;
        case 'live':return void fetchIndex(ui.source==='dhan'?s?.expiry:undefined);
        case 'auto':ui.refresh=!ui.refresh;if(ui.refresh)return void fetchIndex(s?.expiry);break;
        case 'export':return download(s.symbol+'.snapshot.json',s);
        case 'example':return download('example.snapshot.json',M.fixture('NIFTY'));
        case 'import':return importFile();
        case 'rules':return riskDialog();
        case 'defaults':ui.rules={...M.rules};reset();break;
        case 'method':return method();
        case 'details':if(plan)return details(a,plan);break;
        case 'paper':
          if(!plan||a.top?.key!==plan.key)throw Error('Refresh the analysis before opening a paper position.');
          pendingImport={kind:'position',value:paperPosition(a,plan)};
          return confirmAction('Open paper position?','This will replace the position builder with the simulated fills and entry fees. Save the working position first if needed.','import');
        case 'record':if(plan)return saveAnalysis(a,plan);break;
        case 'reset':reset();break;
        case 'all':ui.showAll=!ui.showAll;break;
      }
      redraw();
    }catch(error){toast(error.message,true);}
  });
  let lastFetch=0;
  function afterRender(pageName) {
    clearInterval(ui.timer);
    if(pageName!=='scan'){ui.refresh=false;return;}
    if(ui.source!=='dhan'||ui.busy)return;
    const s=snap();
    if(!s)return;
    if(lastFetch<s.chainReceivedAt)lastFetch=s.chainReceivedAt;
    const active=I.quality(s).actionable;
    const staleCount=()=>Object.values(data.dhan).filter(item=>Date.now()-item.chainReceivedAt>45000).length;
    const staleAtRender=staleCount();
    const previousAge=Date.now()-s.chainReceivedAt;
    ui.timer=setInterval(()=>{
      const age=Date.now()-s.chainReceivedAt;
      if(ui.refresh&&!document.hidden&&!$('modal').open&&Date.now()-lastFetch>=30000){
        lastFetch=Date.now();fetchIndex(s.expiry);return;
      }
      if(staleCount()!==staleAtRender||(previousAge<=45000&&age>45000)||I.quality(s).actionable!==active){
        if($('modal').querySelector('[data-scan=paper]') && $('modal').open){$('modal').close();toast('The snapshot changed. Review the refreshed decision.',true);}
        reset();redraw();return;
      }
      const label=document.querySelector('.sc-age');
      if(label)label.textContent='Received '+timestamp(s.chainReceivedAt)+' · '+Math.max(0,Math.round(age/1000))+'s ago · Individual exchange quote ages unavailable';
    },1000);
  }
  return {render:renderBoard,afterRender};
})();
