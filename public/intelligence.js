window.VibeIntelligence=(()=>{
 const E=window.VibeEngine,clone=x=>JSON.parse(JSON.stringify(x)),mean=a=>a.reduce((s,v)=>s+v,0)/a.length;
 const valid=x=>typeof x==='number'&&Number.isFinite(x);const mid=q=>(q.bid+q.ask)/2;
 function ema(values,n){if(values.length<n)return null;let v=mean(values.slice(0,n));for(let i=n;i<values.length;i++)v=values[i]*2/(n+1)+v*(1-2/(n+1));return v;}
 function trend(bars){if(!Array.isArray(bars)||bars.length<60)return {direction:'unknown',label:'Insufficient closed candles',strength:'unavailable'};
  const c=bars.map(b=>b.close),last=c.at(-1),fast=ema(c,20),slow=ema(c,50),prior=ema(c.slice(0,-3),20),trs=[],plus=[],minus=[];
  for(let i=1;i<bars.length;i++){const b=bars[i],a=bars[i-1],up=b.high-a.high,dn=a.low-b.low;trs.push(Math.max(b.high-b.low,Math.abs(b.high-a.close),Math.abs(b.low-a.close)));plus.push(up>dn&&up>0?up:0);minus.push(dn>up&&dn>0?dn:0);}
  const smooth=(a,n)=>{let s=mean(a.slice(0,n)),out=[s];for(let i=n;i<a.length;i++){s=(s*(n-1)+a[i])/n;out.push(s);}return out;};
  const tr=smooth(trs,14),p=smooth(plus,14),m=smooth(minus,14);const dx=tr.map((v,i)=>{const a=100*p[i]/Math.max(v,1e-9),b=100*m[i]/Math.max(v,1e-9);return 100*Math.abs(a-b)/Math.max(a+b,1e-9);});const adx=smooth(dx,14).at(-1),atr=tr.at(-1),slope=(fast-prior)/Math.max(atr,1e-9);
  const direction=adx<18?'flat':last>fast&&fast>slow&&slope>.08?'up':last<fast&&fast<slow&&slope<-.08?'down':'flat';const strength=adx>=25?'strong':adx<18?'weak':'mixed';
  return {direction,label:direction==='up'?'Upward structure':direction==='down'?'Downward structure':'Range / mixed',strength,adx,atr,fast,slow,slope,last};
 }
 function realized(daily){if(!Array.isArray(daily)||daily.length<21)return null;const c=daily.slice(-21).map(x=>x.close),r=c.slice(1).map((v,i)=>Math.log(v/c[i])),avg=mean(r);return Math.sqrt(r.reduce((s,x)=>s+(x-avg)**2,0)/(r.length-1)*252)*100;}
 function context(s){const tr=trend(s.candles),daily=trend(s.daily),near=s.chain.filter(q=>Math.abs(q.strike-s.spot)<=s.spot*.005&&q.iv>0&&q.iv<=300),iv=near.length?mean(near.map(q=>q.iv)):null,rv=realized(s.daily),p=s.chain.filter(q=>q.type==='PE'&&q.delta<-.15&&q.delta>-.35&&q.iv>0),c=s.chain.filter(q=>q.type==='CE'&&q.delta>.15&&q.delta<.35&&q.iv>0);return {trend:tr,dailyTrend:daily,iv,realizedVol:rv,ivToRV:iv&&rv?iv/rv:null,skew:p.length&&c.length?mean(p.map(q=>q.iv))-mean(c.map(q=>q.iv)):null,vix:s.vix??null,ivPercentile:null};}
 function session(now=Date.now()){const d=new Date(now+330*60000),day=d.getUTCDay(),min=d.getUTCHours()*60+d.getUTCMinutes();return day!==0&&day!==6&&min>=555&&min<930;}
 function quality(s,now=Date.now()){
  const reasons=[];if(!s)return {actionable:false,reasons:['No snapshot.']};
  if(s.source!=='dhan')reasons.push('Synthetic demonstration; no current market recommendation.');
  if(s.source==='dhan'&&(!valid(s.chainReceivedAt)||now-s.chainReceivedAt>45000||s.chainReceivedAt-now>5000))reasons.push('Quote snapshot exceeds the 45-second receipt-age limit.');
  if(!session(now)&&s.source==='dhan')reasons.push('Outside the standard weekday cash session. Holidays and special sessions are not verified.');
  if(!s.lotVerified||!(s.lotSize>0))reasons.push('Contract size is not verified against the broker instrument master.');
  if(!s.candles||s.candles.length<60)reasons.push('Fewer than 60 completed hourly candles.');
  const latest=s.candles?.at(-1)?.time;if(valid(latest)&&s.source==='dhan'&&session(now)){const ist=new Date(now+330*60000),morning=ist.getUTCHours()<10||ist.getUTCHours()===10&&ist.getUTCMinutes()<15;const age=now-(latest+3600000);if(age>90*60000&&!morning)reasons.push('Hourly candle feed has not advanced; trend context is stale.');}
  if(!(s.dte>.5))reasons.push('Less than half a calendar day remains; new entries are blocked.');
  return {actionable:reasons.length===0,reasons,receiptAgeSeconds:valid(s.chainReceivedAt)?Math.max(0,(now-s.chainReceivedAt)/1000):null,exchangeAgeKnown:false};
 }
 function liquid(q,risk){return q&&valid(q.bid)&&valid(q.ask)&&q.bid>0&&q.ask>=q.bid&&q.bidQty>=risk.lotSize*(risk.lots||1)&&q.askQty>=risk.lotSize*(risk.lots||1)&&q.volume>0&&q.oi>=risk.minOI&&(q.ask-q.bid)/Math.max(mid(q),.01)*100<=risk.maxSpread&&q.iv>0&&q.iv<=300;}
 function tailBounds(p){const ks=[0,...p.legs.map(l=>l.strike)],values=ks.map(x=>E.expiryPnL(p,x)),call=p.legs.filter(l=>l.type==='CE').reduce((a,l)=>a+l.side*l.qty,0);return {worst:call<0?-Infinity:Math.min(...values),best:call>0?Infinity:Math.max(...values)};}
 function exposure(p,s){const out={delta:0,gamma:0,theta:0,vega:0};for(const l of p.legs){const q=s.chain.find(q=>q.type===l.type&&q.strike===l.strike),g=E.blackScholes(l.type,s.spot,l.strike,s.dte,q?.iv||p.iv,p.rate);for(const k of Object.keys(out))out[k]+=l.side*l.qty*p.lotSize*(valid(q?.[k])?q[k]:g[k]);}return out;}
 function scenario(p,s,move,shift,days,exitCost=false){const spot=Math.max(.01,s.spot*(1+move/100)),rem=Math.max(0,s.dte-days);let pnl=p.booked;for(const l of p.legs){const q=s.chain.find(q=>q.type===l.type&&q.strike===l.strike),iv=q?.iv||p.iv;const before=E.blackScholes(l.type,s.spot,l.strike,s.dte,iv,p.rate).price,after=E.blackScholes(l.type,spot,l.strike,rem,Math.max(.01,iv+shift),p.rate).price;const value=rem<1e-8?E.intrinsic(l.type,l.strike,spot):Math.max(0,l.mark+after-before);pnl+=l.side*(value-l.entry)*l.qty*p.lotSize;if(exitCost&&rem>0)pnl-=p.perOrder+p.slippage*l.qty*p.lotSize;}return pnl;}
 function assess(p,s,risk,ctx){const horizon=Math.min(risk.horizon,s.dte),em=s.spot*(ctx.iv||15)/100*Math.sqrt(Math.max(horizon,.25)/365),move=Math.max(.6,em/s.spot*100),points=[-2*move,-move,0,move,2*move],values=points.map(v=>scenario(p,s,v,0,horizon,true));const stresses=[scenario(p,s,-Math.max(2,2*move),5,horizon,true),scenario(p,s,Math.max(2,2*move),5,horizon,true),scenario(p,s,0,-5,horizon,true)];const bounds=tailBounds(p),g=exposure(p,s),meanScenario=mean(values),stressWorst=Math.min(...stresses),weights=ctx.trend.direction==='up'?[.05,.1,.2,.3,.35]:ctx.trend.direction==='down'?[.35,.3,.2,.1,.05]:[.1,.2,.4,.2,.1],weighted=values.reduce((a,v,i)=>a+v*weights[i],0),score=(.55*weighted+.3*Math.min(...values)+.15*stressWorst)/Math.max(risk.budget,1);return {...p,...bounds,greeks:g,points,values,stressWorst,meanScenario,score,budgetOK:valid(bounds.worst)&&bounds.worst>=-risk.budget,current:E.currentPnL(p),marginVerified:false};}
 function scan(s,input){const risk={budget:15000,lotSize:s.lotSize||1,lots:1,perOrder:35,slippage:.5,maxSpread:5,minOI:1000,horizon:1,eventRisk:true,...input};const ctx=context(s),data=quality(s),pool=[],rejected={liquidity:0,budget:0,event:0};
  const base={...clone(E.snapshot),underlying:s.symbol,expiry:s.expiry,dataSource:"manual",quoteTime:new Date(s.chainReceivedAt).toISOString(),spot:s.spot,dte:s.dte,lotSize:risk.lotSize,booked:0,iv:ctx.iv||15,perOrder:risk.perOrder,slippage:risk.slippage,rate:6,legs:[]};
  const strikes=[...new Set(s.chain.map(q=>q.strike))].sort((a,b)=>a-b);const step=strikes.slice(1).reduce((a,v,i)=>Math.min(a,v-strikes[i]),Infinity)||50,atm=strikes.reduce((a,x)=>Math.abs(x-s.spot)<Math.abs(a-s.spot)?x:a,strikes[0]);
  const quote=(type,strike)=>s.chain.find(q=>q.type===type&&q.strike===strike);
  const add=(name,family,direction,descs)=>{const qs=descs.map(([side,type,k])=>({q:quote(type,k),side}));if(qs.some(x=>!liquid(x.q,risk)||(x.side<0 && x.q.bid<=risk.slippage))){rejected.liquidity++;return;}if(risk.eventRisk&&family==='credit'){rejected.event++;return;}const p=clone(base);p.title=name;p.family=family;p.direction=direction;p.key=name;p.operations=[];for(const {q,side} of qs){p.booked-=risk.perOrder;const fill=Math.max(0,side===1?q.ask+risk.slippage:q.bid-risk.slippage);p.legs.push({id:q.id,side,type:q.type,strike:q.strike,qty:risk.lots,entry:fill,mark:mid(q)});}const evaluated=assess(p,s,risk,ctx);if(evaluated.best<=0||evaluated.worst>=0||!evaluated.budgetOK){rejected.budget++;return;}evaluated.fit=ctx.trend.direction===direction||direction==='flat'&&ctx.trend.direction==='flat';pool.push(evaluated);};
  if(strikes.length){for(const w of [2,4,6].map(v=>v*step)){
   add(`Bull call debit ${atm}/${atm+w}`,'debit','up',[[1,'CE',atm],[-1,'CE',atm+w]]);
   add(`Bear put debit ${atm}/${atm-w}`,'debit','down',[[1,'PE',atm],[-1,'PE',atm-w]]);
   add(`Bull put credit ${atm-step}/${atm-step-w}`,'credit','up',[[-1,'PE',atm-step],[1,'PE',atm-step-w]]);
   add(`Bear call credit ${atm+step}/${atm+step+w}`,'credit','down',[[-1,'CE',atm+step],[1,'CE',atm+step+w]]);
   const dist=Math.max(2,Math.round((ctx.iv||15)/100*s.spot*Math.sqrt(s.dte/365)/step));add(`Iron condor · ${w} point wings`,'credit','flat',[[1,'PE',atm-dist*step-w],[-1,'PE',atm-dist*step],[-1,'CE',atm+dist*step],[1,'CE',atm+dist*step+w]]);
  }add(`Long straddle ${atm}`,'volatility','any',[[1,'CE',atm],[1,'PE',atm]]);}
  if(strikes.length && input?.includeSingles) {
    add('Long call '+atm,'single','up',[[1,'CE',atm]]);
    add('Long put '+atm,'single','down',[[1,'PE',atm]]);
  }
  pool.sort((a,b)=>Number(b.fit)-Number(a.fit)||b.score-a.score);const eligible=pool.filter(p=>p.fit||p.direction==='any'&&ctx.ivToRV&&ctx.ivToRV<.8);let decision='Wait / no new trade';const reasons=[];
  if(!data.actionable)reasons.push(...data.reasons);else if(ctx.trend.direction==='unknown'||ctx.trend.strength==='mixed')reasons.push('Trend evidence is incomplete or mixed.');else if(!eligible.length)reasons.push('No regime-aligned candidate passes the risk and liquidity rules.');else if(eligible[0].score<=0)reasons.push('The leading candidate has a negative stress-weighted scenario score.');else{decision='Review leading candidate';reasons.push('A candidate passes the configured filters. Human review and margin checks remain required.');}
  return {context:ctx,quality:data,risk,candidates:pool,decision,reasons,rejected,eligibleCount:eligible.length,top:decision==='Review leading candidate'?eligible[0]:null,oneSigmaMove:ctx.iv?s.spot*ctx.iv/100*Math.sqrt(s.dte/365):null};
 }
 function defend(position,s,input={}){const ctx=context(s),risk={budget:position.lossBudget,lotSize:position.lotSize,lots:1,perOrder:position.perOrder,slippage:position.slippage,maxSpread:5,minOI:1000,horizon:1,...input},p=clone(position),problems=[];
  if(p.underlying!==s.symbol||p.expiry!==s.expiry)problems.push('Position underlying or expiry does not match this snapshot.');
  const currentQuotes=p.legs.map(l=>s.chain.find(q=>q.type===l.type&&q.strike===l.strike));if(currentQuotes.some((q,i)=>!q||!liquid(q,{...risk,lots:p.legs[i].qty,minOI:0})))problems.push('A held leg is missing a usable two-sided quote.');if(!s.lotVerified||s.lotSize!==p.lotSize)problems.push('Position lot size differs from the verified live contract size.');
  if(problems.length)return {blocked:problems,candidates:[],quality:quality(s)};
  p.spot=s.spot;p.dte=s.dte;p.iv=ctx.iv||p.iv;p.chain=s.chain.map(q=>({type:q.type,strike:q.strike,mark:mid(q)}));p.dataSource='imported';p.legs.forEach((l,i)=>l.mark=mid(currentQuotes[i]));
  const pool=[];function finish(q,title,operations){q.title=title;q.key=title;q.operations=operations;pool.push(assess(q,s,risk,ctx));}
  finish(clone(p),'Hold unchanged',[]);
  function close(q,l,count){const quote=currentQuotes[p.legs.findIndex(x=>x.id===l.id)],fill=Math.max(0,l.side===1?quote.bid-risk.slippage:quote.ask+risk.slippage);q.booked+=l.side*(fill-l.entry)*count*q.lotSize-risk.perOrder;const leg=q.legs.find(x=>x.id===l.id);leg.qty-=count;q.legs=q.legs.filter(x=>x.qty>0);return `Close ${count} × ${l.strike} ${l.type} at ${fill.toFixed(2)} (bid/ask + slippage)`;}
  const exit=clone(p),ops=p.legs.map(l=>close(exit,l,l.qty));finish(exit,'Exit all open legs',ops);
  for(const l of p.legs){for(const count of [...new Set([1,l.qty])]){const trim=clone(p),op=close(trim,l,count);if(E.hedgeStatus(trim).upside&&E.hedgeStatus(trim).downside)finish(trim,`Reduce ${count} × ${l.strike} ${l.type}`,[op]);}}
  const atm=[...new Set(s.chain.map(q=>q.strike))].sort((a,b)=>Math.abs(a-s.spot)-Math.abs(b-s.spot))[0];
  for(const type of ['CE','PE']){const targets=s.chain.filter(q=>q.type===type&&(type==='CE'?q.strike>=atm:q.strike<=atm)&&liquid(q,risk)).sort((a,b)=>Math.abs(a.strike-atm)-Math.abs(b.strike-atm)).slice(0,5);for(const q of targets){const hedge=clone(p);hedge.booked-=risk.perOrder;hedge.legs.push({id:'H'+q.id,side:1,type,strike:q.strike,qty:1,entry:q.ask+risk.slippage,mark:mid(q)});finish(hedge,`Buy 1 protective ${q.strike} ${type}`,[`Buy 1 × ${q.strike} ${type} at ${(q.ask+risk.slippage).toFixed(2)}`]);}}
  pool.sort((a,b)=>Number(b.budgetOK)-Number(a.budgetOK)||b.stressWorst-a.stressWorst);const hold=pool.find(x=>x.title==='Hold unchanged'),exitResult=pool.find(x=>x.title==='Exit all open legs'),unrealized=E.currentPnL(p),breach=unrealized< -risk.budget||hold.stressWorst< -risk.budget;
  return {blocked:[],candidates:pool,hold,exit:exitResult,current:unrealized,quality:quality(s),context:ctx,reviewNow:breach,label:breach?'Risk budget under pressure':'No configured budget breach',risk,position:p};
 }
 function demo(mode='up'){
  // Fully synthetic fixture. Dates are fixed to avoid presenting a moving demo as a market feed.
  const now=Date.parse('2026-11-26T10:00:00+05:30'),spot=25000,dte=5,step=50,iv=16,base=mode==='down'?27000:mode==='flat'?25000:23000;
  const candles=Array.from({length:140},(_,i)=>{const c=mode==='flat'?25000+35*Math.sin(i*.8):base+(mode==='down'?-1:1)*i*2000/139+12*Math.sin(i*.7);return {time:now-(140-i)*3600000,open:c-5,high:c+20,low:c-20,close:c,volume:100000};});const daily=Array.from({length:70},(_,i)=>{const c=24500+i*7+80*Math.sin(i*.8);return {time:now-(70-i)*86400000,open:c-8,high:c+80,low:c-80,close:c,volume:1000000};});const chain=[];
  for(let k=spot-1500;k<=spot+1500;k+=step)for(const type of ['CE','PE']){const g=E.blackScholes(type,spot,k,dte,iv,6),spread=Math.max(.2,g.price*.012);chain.push({id:`D-${k}-${type}`,type,strike:k,mark:g.price,bid:Math.max(.01,g.price-spread/2),ask:g.price+spread/2,bidQty:10000,askQty:10000,oi:100000,volume:50000,iv,delta:g.delta,gamma:g.gamma,theta:g.theta,vega:g.vega,lotSize:65});}
  return {symbol:'NIFTY',expiry:'2026-12-01',spot,dte,chain,lotSize:65,lotVerified:true,candles,daily,vix:15.8,source:'synthetic',chainReceivedAt:now,exchangeTimestamp:null,warnings:['All prices, candles, OI and VIX on this demonstration are synthetic.'],intervalMinutes:60};
 }
 return {trend,realized,context,quality,liquid,tailBounds,exposure,scenario,assess,scan,defend,demo,session};
})();
