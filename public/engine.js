window.VibeEngine=(function(){/*
 * Vibe Options Strategist — transparent, deterministic options payoff engine.
 * It is an educational simulation, not a live execution or pricing service.
 * Quotes and simulated premiums are explicitly distinguished.
 */
const fmtINR = n => (n < 0 ? '−' : n > 0 ? '+' : '') + '₹' + Math.round(Math.abs(n)).toLocaleString('en-IN');
const round = (n, p=2) => Number(n.toFixed(p));
function intrinsic(type, strike, spot) { return type === 'CE' ? Math.max(spot-strike,0) : Math.max(strike-spot,0); }
const snapshot = {
  spot: 25000, dte: 5, iv: 16, rate: 6, lotSize: 65,
  booked: 0, lossBudget: 15000, perOrder: 35, slippage: 0.5,
  name:'Practice · Nifty iron condor', underlying:'NIFTY', expiry:'2026-12-01', dataSource:'historical', quoteTime:'2026-11-26T10:00', strikeStep:50, chain:[], outlook:'flat', preserveHedges:true, allowAddedShorts:false, maxActions:1,
  legs: [
    {id:'L1',side:1,type:'PE',strike:24600,qty:1,entry:50,mark:46},
    {id:'L2',side:-1,type:'PE',strike:24800,qty:1,entry:95,mark:92},
    {id:'L3',side:-1,type:'CE',strike:25200,qty:1,entry:98,mark:116},
    {id:'L4',side:1,type:'CE',strike:25400,qty:1,entry:52,mark:58}
  ]
};
// Abramowitz and Stegun normal CDF approximation.
function normalCDF(x){ const z=Math.abs(x); const t=1/(1+0.2316419*z); const d=0.3989422804014327*Math.exp(-0.5*z*z); const c=1-d*t*(0.319381530+t*(-0.356563782+t*(1.781477937+t*(-1.821255978+t*1.330274429))));return x>=0?c:1-c; }
function blackScholes(type,spot,strike,dte,iv,rate=6){
  const T=Math.max(0,dte)/365, sigma=Math.max(0.0001,iv/100), r=rate/100;
  if(T<1e-10) return {price:intrinsic(type,strike,spot),delta:type==='CE'?(spot>strike?1:0):(spot<strike?-1:0),gamma:0,theta:0,vega:0};
  const root=Math.sqrt(T), d1=(Math.log(spot/strike)+(r+0.5*sigma*sigma)*T)/(sigma*root), d2=d1-sigma*root;
  const pdf=Math.exp(-0.5*d1*d1)/Math.sqrt(2*Math.PI), disc=Math.exp(-r*T);
  const call=spot*normalCDF(d1)-strike*disc*normalCDF(d2);
  const put=strike*disc*normalCDF(-d2)-spot*normalCDF(-d1);
  const thetaCall=(-spot*pdf*sigma/(2*root)-r*strike*disc*normalCDF(d2))/365;
  const thetaPut=(-spot*pdf*sigma/(2*root)+r*strike*disc*normalCDF(-d2))/365;
  return {price:Math.max(0,type==='CE'?call:put),delta:type==='CE'?normalCDF(d1):normalCDF(d1)-1,
    gamma:pdf/(spot*sigma*root), theta:type==='CE'?thetaCall:thetaPut,
    vega:spot*pdf*root/100}; // price change per 1 percentage-point IV move
}
function marketQuote(s,type,strike){
  const supplied=s.chain?.find(q=>q.type===type&&q.strike===strike);
  if(supplied)return {price:supplied.mark,source:'imported'};
  return {price:round(blackScholes(type,s.spot,strike,s.dte,s.iv,s.rate).price,2),source:'model'};
}
function currentPnL(s){return s.booked+s.legs.reduce((a,l)=>a+l.side*(l.mark-l.entry)*l.qty*s.lotSize,0);}
function expiryPnL(s,spot){return s.booked+s.legs.reduce((a,l)=>a+l.side*(intrinsic(l.type,l.strike,spot)-l.entry)*l.qty*s.lotSize,0);}
function greekExposure(s){
 const result={delta:0,gamma:0,theta:0,vega:0};
 for(const leg of s.legs){const g=blackScholes(leg.type,s.spot,leg.strike,s.dte,s.iv,s.rate);for(const k of Object.keys(result))result[k]+=leg.side*leg.qty*s.lotSize*g[k];}
 return result;
}
function hedgeStatus(s){
 const count=(type,side)=>s.legs.filter(l=>l.type===type&&l.side===side).reduce((a,l)=>a+l.qty,0);
 return {upside:count('CE',1)>=count('CE',-1),downside:count('PE',1)>=count('PE',-1)};
}
function worstCase(s){
 // Extrema of a piecewise linear expiry function occur at strikes, the floor at 0,
 // or at the high-side tail. The high-side tail may be unbounded if net calls < 0.
 const hedge=hedgeStatus(s), strikes=s.legs.map(l=>l.strike);
 if(!hedge.upside)return -Infinity;
 const points=[0,...strikes, Math.max(s.spot*1.3,...strikes,1)+1000];
 return Math.min(...points.map(p=>expiryPnL(s,p)));
}
function breakevens(s){
 const strikes=[0,...new Set(s.legs.map(l=>l.strike))].sort((a,b)=>a-b);
 const high=Math.max(s.spot*1.5,...strikes,1)+5000;
 const pts=[...strikes,high], result=[];
 for(let i=1;i<pts.length;i++){
  const [x1,x2]=[pts[i-1],pts[i]], [y1,y2]=[expiryPnL(s,x1),expiryPnL(s,x2)];
  if(Math.abs(y1)<0.01)result.push(x1);
  if(y1*y2<0)result.push(x1+(0-y1)*(x2-x1)/(y2-y1));
 }
 return [...new Set(result.map(v=>Math.round(v)))];
}
function riskRange(s){const strikes=s.legs.map(l=>l.strike);const min=Math.min(s.spot-800,...strikes)-150,max=Math.max(s.spot+800,...strikes)+150;return [Math.max(0,Math.floor(min/50)*50),Math.ceil(max/50)*50];}
const deepClone = s => ({...s,legs:s.legs.map(l=>({...l}))});
function closeLeg(s,id,qty){
 const l=s.legs.find(x=>x.id===id); if(!l || qty>l.qty)throw new Error('Invalid leg quantity');
 const exec=Math.max(0,l.mark-l.side*s.slippage);
 s.booked+=l.side*(exec-l.entry)*qty*s.lotSize-s.perOrder;
 l.qty-=qty; if(!l.qty)s.legs=s.legs.filter(x=>x.id!==id);
 return {type:'close',text:`Close ${qty} × ${l.strike} ${l.type} ${l.side===1?'buy':'sell'} leg`,quote:exec};
}
function addLeg(s,side,type,strike,qty){
 const quote=marketQuote(s,type,strike), mark=quote.price, exec=Math.max(0.01,mark+side*s.slippage);
 s.booked-=s.perOrder;
 s.legs.push({id:'N'+(s.legs.length+1)+'_'+strike+'_'+type+'_'+side,side,type,strike,qty,entry:exec,mark,source:quote.source});
 return {type:'add',text:`${side===1?'Buy':'Sell'} ${qty} × ${strike} ${type} @ ₹${round(exec)}`,quote:exec,source:quote.source};
}
function finish(s, title, tags, operations, key, family){return {...s,title,tags,operations,key,family};}
function applyPlan(s, actions, title, tags=[],family='adjust'){
 const cp=deepClone(s),ops=[];
 try{
  for(const action of actions){
   if(action.action==='close')ops.push(closeLeg(cp,action.id,action.qty));
   else if(action.action==='add')ops.push(addLeg(cp,action.side,action.type,action.strike,action.qty));
  }
  const key=actions.map(a=>JSON.stringify(a)).join('|');
  return finish(cp,title,tags,ops,key,family);
 }catch{return null;}
}
function signature(s){return s.legs.map(l=>`${l.side}/${l.type}/${l.strike}/${l.qty}/${l.entry}`).sort().join('|')+'@'+Math.round(s.booked);}
function enumeratePlans(s){
 const pool=[];const push=p=>{if(p)pool.push(p);};
 push(finish(deepClone(s),'Hold unchanged',['No orders'],[],'hold','hold'));
 const allClose=s.legs.map(l=>({action:'close',id:l.id,qty:l.qty}));
 push(applyPlan(s,allClose,'Exit entire position',['Stops further market exposure'], 'exit'));
 if(!s.legs.length)return pool;
 const shorts=s.legs.filter(l=>l.side===-1), longs=s.legs.filter(l=>l.side===1);
 const atoms=[];
 for(const l of shorts){
  for(const q of [...new Set([1,l.qty])]){
   const sideName=l.type==='CE'?'call':'put';
   atoms.push({name:`Reduce ${q} short ${l.strike} ${l.type}`,a:[{action:'close',id:l.id,qty:q}],tags:['Reduce '+sideName+' exposure'],family:'trim'});
   for(const shift of [1,2,3,4,5,6].map(n=>n*(s.strikeStep||50))){
    const target=l.strike+(l.type==='CE'?shift:-shift);
    if(target<=0)continue;
    atoms.push({name:`Roll ${q} ${l.strike} ${l.type} → ${target}`,a:[{action:'close',id:l.id,qty:q},{action:'add',side:-1,type:l.type,strike:target,qty:q}],tags:['Roll short '+sideName],family:'roll'});
   }
  }
 }
 const step=s.strikeStep||50;const ref=Math.round(s.spot/step)*step;
 for(const type of ['CE','PE'])for(const delta of [1,2,4,6].map(n=>n*step))for(const q of [1,2]){
  const strike=ref+(type==='CE'?delta:-delta);
  atoms.push({name:`Add ${q} protective ${strike} ${type}`,a:[{action:'add',side:1,type,strike,qty:q}],tags:['Additional hedge'],family:'hedge'});
 }
 // Allow long-leg reductions only if resulting portfolio remains covered.
 for(const l of longs) for(const q of [...new Set([1,l.qty])])atoms.push({name:`Close ${q} long ${l.strike} ${l.type}`,a:[{action:'close',id:l.id,qty:q}],tags:['Release long premium'],family:'trim'});
 if(s.allowAddedShorts){
  for(const type of ['CE','PE'])for(const dist of [2,4,6].map(n=>n*step))for(const width of [2,4].map(n=>n*step)){
   const strike=ref+(type==='CE'?dist:-dist), wing=strike+(type==='CE'?width:-width);
   atoms.push({name:`Add ${strike}/${wing} ${type} credit spread`,a:[{action:'add',side:-1,type,strike,qty:1},{action:'add',side:1,type,strike:wing,qty:1}],tags:['New credit spread','Extra short premium'],family:'spread'});
  }
 }
 // Every single-action candidate, and optional pairs of different atomic families.
 for(const at of atoms)push(applyPlan(s,at.a,at.name,at.tags,at.family));
 if(s.maxActions===2){
  for(let i=0;i<atoms.length;i++)for(let j=i+1;j<atoms.length;j++){
   const a=atoms[i],b=atoms[j];
   // Avoid conflicting instructions on the same old leg. No unbounded discovery.
   const closes=a.a.filter(x=>x.action==='close').map(x=>x.id), closeb=b.a.filter(x=>x.action==='close').map(x=>x.id);
   if(closes.some(x=>closeb.includes(x)))continue;
   if(a.family==='hedge'&&b.family==='hedge'&&a.name===b.name)continue;
   push(applyPlan(s,[...a.a,...b.a],`${a.name} + ${b.name}`,['Two-step repair'], 'combo'));
  }
 }
 const unique=new Map();for(const p of pool){const key=(['hold','exit'].includes(p.family)?p.family+':':'')+signature(p);if(!unique.has(key))unique.set(key,p);}
 return [...unique.values()].filter(p=>p.family==='exit'||p.family==='hold'||!s.preserveHedges||(hedgeStatus(p).upside&&hedgeStatus(p).downside));
}
function scenarioSpots(s,outlook){const x=s.spot,step=s.strikeStep||50;return (outlook==='up'?[0,2,4,7,10]:outlook==='down'?[0,-2,-4,-7,-10]:[-3,-1.5,0,1.5,3]).map(n=>Math.max(0,x+n*step));}
function evaluatePlan(p,baseline,outlook){
 const spots=scenarioSpots(baseline,outlook), values=spots.map(x=>expiryPnL(p,x)), worst=worstCase(p), baseValues=spots.map(x=>expiryPnL(baseline,x));
 const tailDown=expiryPnL(p,Math.max(0,baseline.spot*0.90)), tailUp=expiryPnL(p,baseline.spot*1.1);
 const charges=p.operations?.length??0;
 const avg=values.reduce((a,b)=>a+b,0)/values.length,
  avgBaseline=baseValues.reduce((a,b)=>a+b,0)/baseValues.length,
  minScenario=Math.min(...values);
 const maxLoss=Math.max(0,-worst),rescueGain=avg-avgBaseline;
 const scenarioScore=0.56*avg+0.28*minScenario+0.16*Math.min(tailUp,tailDown);
 return {...p,values,spots,worst,maxLoss,avg,minScenario,rescueGain,scenarioScore,charges,
  budgetOK:Number.isFinite(worst)&&maxLoss<=baseline.lossBudget,
  status:!Number.isFinite(worst)?'Unbounded upside risk':maxLoss>baseline.lossBudget?'Exceeds loss budget':'Within loss budget'};
}
function rankPlans(s){
 const plans=enumeratePlans(s).map(p=>evaluatePlan(p,s,s.outlook));
 const hold=plans.find(x=>x.family==='hold'),exit=plans.find(x=>x.family==='exit');
 let repairs=plans.filter(x=>x.family!=='hold'&&x.family!=='exit');
 // Prioritize budget-compliant strategies and improve scenario outcomes, penalize total worst-case tail.
 repairs.sort((a,b)=>Number(b.budgetOK)-Number(a.budgetOK)||(b.scenarioScore-a.scenarioScore));
 return {hold,exit,repairs,examined:plans.length,feasible:repairs.filter(x=>x.budgetOK).length};
}

return {blackScholes,normalCDF,intrinsic,snapshot,fmtINR,round,currentPnL,expiryPnL,greekExposure,hedgeStatus,breakevens,worstCase,riskRange,rankPlans,marketQuote};})();
