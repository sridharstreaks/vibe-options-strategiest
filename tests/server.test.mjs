import {test} from 'node:test';import assert from 'node:assert/strict';import {handleDesk as endpoint,normalizeChain,normalizeCandles,selectPositions,splitCSV} from '../server/desk.mjs';
const handleDesk=(request,environment,fetcher)=>endpoint(request,environment,fetcher,true);
const req=(path,options={})=>new Request('https://vibe.test/api/desk/'+path,options);const identity={};const env={DHAN_CLIENT_ID:'test-client',DHAN_ACCESS_TOKEN:'test-only'};
const master={contracts:new Map([['1',{lot:65,expiry:'2026-12-01',symbol:'NIFTY'}]])};const chain={data:{last_price:25000,oc:{'25000.000000':{ce:{security_id:1,last_price:123,top_bid_price:122,top_ask_price:124,top_bid_quantity:650,top_ask_quantity:650,implied_volatility:15,oi:5000,volume:10000,greeks:{delta:.5}}}}}};
test('Status discloses readiness but never secrets',async()=>{const r=await handleDesk(req('status'),env,()=>{throw Error('No network expected');});const text=await r.text();assert.ok(!text.includes('test-only'));assert.ok(!text.includes('test-client'));assert.equal(JSON.parse(text).configured,true);});
test('Broker routes require verified loopback context', async()=>{
 assert.equal((await endpoint(req('snapshot'),env)).status,403);
});
test('No order endpoints, broker mutation or arbitrary proxy is available',async()=>{let network=false;const fetcher=()=>{network=true;throw Error('Unexpected');};for(const path of ['orders','proxy?url=https://evil.test','positions/convert'])assert.equal((await handleDesk(req(path,{headers:identity}),env,fetcher)).status,404);assert.equal((await handleDesk(req('positions',{method:'DELETE',headers:identity}),env,fetcher)).status,405);assert.equal(network,false);});
test('AI requires same origin and configured key/model',async()=>{const res=await handleDesk(req('explain',{method:'POST',headers:{...identity,origin:'https://evil.test'},body:'{}'}),env);assert.equal(res.status,403);const res2=await handleDesk(req('explain',{method:'POST',headers:{...identity,origin:'https://vibe.test'},body:'{}'}),env);assert.equal(res2.status,503);});
test('Option payload normalization verifies expiry and contract size',()=>{const s=normalizeChain(chain,master,'NIFTY','2026-12-01',123);assert.equal(s.chain[0].bid,122);assert.equal(s.chain[0].delta,.5);assert.equal(s.lotVerified,true);assert.equal(s.exchangeTimestamp,null);assert.equal(normalizeChain(chain,master,'NIFTY','2026-12-08').lotVerified,false);});
test('Incomplete current candle is excluded',()=>{const raw={open:[1,2],high:[2,3],low:[1,2],close:[1.5,2.5],timestamp:[1000,4600]};assert.equal(normalizeCandles(raw,60,5000*1000).length,1);});
test('Positions require matching expiry, identity and divisible lot quantities',()=>{const snapshot={...normalizeChain(chain,master,'NIFTY','2026-12-01'),expiry:'2026-12-01'};const p={securityId:'1',netQty:65,drvOptionType:'CALL',drvExpiryDate:'2026-12-01',costPrice:100,realizedProfit:500};const legs=selectPositions([p],snapshot);assert.equal(legs[0].qty,1);assert.equal(legs[0].entry,100);assert.throws(()=>selectPositions([{...p,netQty:1}],snapshot));assert.equal(selectPositions([{...p,drvExpiryDate:'2026-12-08'}],snapshot).length,0);});
test('CSV handles quoted commas without treating rows as code',()=>{assert.deepEqual(splitCSV('1,"NIFTY, 50",3'),['1','NIFTY, 50','3']);});
test('Full read-only snapshot assembles master, chain, completed candles and VIX',async()=>{
 const now=Date.now(),csv='SEM_SMST_SECURITY_ID,SEM_INSTRUMENT_NAME,SM_SYMBOL_NAME,SEM_LOT_UNITS,SEM_EXPIRY_DATE\n13,INDEX,NIFTY,1,\n21,INDEX,INDIA VIX,1,\n1,OPTIDX,NIFTY,65,2026-12-01\n';
 const candles={open:[25000],high:[25020],low:[24980],close:[25010],volume:[100],timestamp:[Math.floor(now/1000)-86400]};let paths=[];
 const fetcher=async(url,options)=>{paths.push(url);if(url.includes('scrip-master'))return new Response(csv);if(url.endsWith('/optionchain'))return Response.json(chain);if(url.includes('charts/'))return Response.json(candles);if(url.endsWith('/marketfeed/ltp'))return Response.json({data:{IDX_I:{21:{last_price:16}}},status:'success'});throw Error('Unexpected path');};
 const r=await handleDesk(req('snapshot?symbol=NIFTY&expiry=2026-12-01',{headers:identity}),env,fetcher),s=await r.json();assert.equal(r.status,200);assert.equal(s.lotVerified,true);assert.equal(s.vix,16);assert.equal(s.source,'dhan');assert.equal(s.candles.length,1);assert.ok(paths.every(p=>!p.includes('/orders')));
});
test('a chain without security IDs resolves only exact unique master contracts',()=>{
  const q=structuredClone(chain);
  delete q.data.oc['25000.000000'].ce.security_id;
  const byStrike=new Map([['NIFTY/2026-12-01/25000/CE',{id:'17',symbol:'NIFTY',type:'CE',strike:25000,lot:65,expiry:'2026-12-01'}]]);
  const got=normalizeChain(q,{...master,byStrike},'NIFTY','2026-12-01');
  assert.equal(got.lotVerified,true);
  assert.equal(got.chain[0].id,'17');
  assert.equal(normalizeChain(q,{...master,byStrike},'FINNIFTY','2026-12-01').lotVerified,false);
  assert.equal(normalizeChain(q,{...master,byStrike},'NIFTY','2026-12-08').lotVerified,false);
});
