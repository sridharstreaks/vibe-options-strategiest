const { test } = require('node:test');
const assert = require('node:assert/strict');
global.window = {};
for (const file of ['engine','intelligence','market']) require('../public/'+file+'.js');
const M = window.Market;
const E = window.VibeEngine;
const sample = () => M.fixture('NIFTY');
const clear = { event:'clear' };
const broker = () => ({...sample(), source:'dhan', lotVerified:true});

test('six indices demonstrate distinct rule paths and no-trade behavior', () => {
  const expected = {
    NIFTY:['up','debit'], BANKNIFTY:['down','credit'], FINNIFTY:['flat','condor'],
    MIDCPNIFTY:['mixed',null], NIFTYNXT50:['up','single'], SENSEX:['down','debit']
  };
  for (const [key,[mode,family]] of Object.entries(expected)) {
    const result=M.analyze(M.fixture(key),clear);
    assert.equal(result.mode,mode);
    assert.equal(result.top?.family??null,family);
    assert.ok(result.simulation);
    if (result.top) assert.equal(result.top.underlying,key);
  }
});
test('closed bars, event clearance and fresh receipts are required on the live path',()=>{
  const s=broker(), now=s.chainReceivedAt;
  assert.ok(M.analyze(s,clear,now).top);
  assert.equal(M.analyze(s,{},now).top,null);
  assert.equal(M.analyze(s,clear,now+45001).top,null);
  for(const patch of [{lotVerified:false},{fastCandles:[]},{daily:[]},{candles:[]},
    {chainReceivedAt:now+10000},{dte:.25},{dte:95},{fastCandles:s.fastCandles.slice(0,-3)}]) {
    assert.equal(M.analyze({...s,...patch},clear,now).top,null);
  }
});
test('unknown events block credit, and a major event blocks the screen',()=>{
  assert.equal(M.analyze(M.fixture('FINNIFTY')).top,null);
  assert.equal(M.analyze(sample(),{event:'major'}).top,null);
  assert.ok(M.analyze(sample(),{event:'major'}).plans.every(p=>p.family!=='credit' && p.family!=='condor'));
});
test('bid/ask quantity must cover the entire requested position',()=>{
  const s=sample();
  for (const q of s.chain) q.askQty=q.bidQty=s.lotSize;
  assert.ok(M.analyze(s,clear).top);
  assert.equal(M.analyze(s,{...clear,lots:2}).plans.length,0);
});
test('liquidity and loss budget fail closed',()=>{
  const s=sample();
  assert.equal(M.analyze(s,{...clear,budget:1}).top,null);
  for (const patch of [{bid:0},{volume:0},{askQty:null},{iv:null},{oi:0},{bid:100,ask:90}]) {
    const chain=s.chain.map(q=>({...q,...patch}));
    assert.equal(M.analyze({...s,chain},clear).top,null);
  }
});
test('source labels in imported files cannot upgrade replay to broker data',()=>{
  const s=broker();
  const imported=M.normalize({...s,dte:77});
  assert.equal(imported.source,'import');
  assert.ok(M.analyze(imported,clear).simulation);
  assert.equal(imported.dte,s.dte);
  assert.equal(M.normalize({...s,chainReceivedAt:s.chainReceivedAt-1}).fastCandles.length,s.fastCandles.length-1);
});
test('invalid candles, expiry, symbols and mixed contracts are rejected',()=>{
  const s=sample();
  for(const patch of [{symbol:'ZZ'},{expiry:'2026-02-31'},{spot:NaN},{chain:[s.chain[0],s.chain[0]]},
    {chain:[{...s.chain[0],lotSize:99}]},{chain:[{...s.chain[0],symbol:'SENSEX'}]},
    {candles:[s.candles[1],s.candles[0]]},{candles:[{...s.candles[0],low:1e6}]}]){
    assert.throws(()=>M.normalize({...s,...patch}));
  }
});
test('every break-even crosses zero with all estimated entry costs included',()=>{
  for (const symbol of Object.keys(M.names)){
    const a=M.analyze(M.fixture(symbol),clear);
    for(const p of a.plans){
      assert.ok(p.worst>=-a.r.budget&&p.best>0);
      assert.equal(p.booked,-a.r.perOrder*p.legs.length);
      assert.ok(p.breakevens.length>0);
      for(const x of p.breakevens)assert.ok(Math.abs(E.expiryPnL(p,x))<1e-5);
    }
  }
});
test('a rising market can yield a call, debit spread or hedged credit spread',()=>{
  const s=sample();
  for(const [iv,family] of [[10,'single'],[15,'debit'],[23,'credit']]){
    const chain=s.chain.map(q=>({...q,iv}));
    assert.equal(M.analyze({...s,chain},clear).top?.family,family);
  }
});

test('manual screen uses supplied data only and requires event clearance',()=>{
  const x={hour:'up',fast:'up',structure:'up',adx:25,fastAdx:25,rsi:60,fastRsi:60,iv:15,rv:15,event:'clear'};
  assert.match(M.manualCheck(x),/^Bull call spread/);
  for(const change of [{event:'major'},{event:'unknown'},{rv:0},{fast:'down'},{adx:null},{iv:undefined}])
    assert.match(M.manualCheck({...x,...change}),/^WAIT/);
  assert.match(M.manualCheck({...x,adx:10,fastAdx:10,iv:20}),/^Iron condor/);
});
