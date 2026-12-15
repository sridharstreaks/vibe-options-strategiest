window.VibeWorkspace = (() => {
 const E=window.VibeEngine;
 const clone=x=>JSON.parse(JSON.stringify(x));
 function bounded(x,name,min,max,integer=false){const n=Number(x);if(x===''||x===null||typeof x==='boolean'||!Number.isFinite(n)||n<min||n>max||(integer&&!Number.isInteger(n)))throw Error(`${name} must be ${integer?'a whole number ':''}between ${min} and ${max}.`);return n;}
 function validate(input){
  if(!input||typeof input!=='object'||!Array.isArray(input.legs))throw Error('Expected a position with an array of legs.');
  if(input.legs.length>12)throw Error('Use at most 12 open legs per position.');
  const s=clone(E.snapshot);
  for(const [k,min,max,int] of [['spot',1,1e7],['dte',0,730],['iv',.01,300],['rate',0,50],['lotSize',1,100000,true],['booked',-1e10,1e10],['lossBudget',0,1e9],['perOrder',0,1e5],['slippage',0,1e5],['strikeStep',1,100000,true]])s[k]=bounded(input[k]??s[k],k,min,max,int);
  s.maxActions=input.maxActions===2?2:1;s.preserveHedges=input.preserveHedges!==false;s.allowAddedShorts=input.allowAddedShorts===true;
  s.outlook=['up','flat','down'].includes(input.outlook)?input.outlook:'flat';
  for(const k of ['name','underlying','expiry','quoteTime'])s[k]=String(input[k]??s[k]).slice(0,100);
  s.dataSource=['historical','manual','imported'].includes(input.dataSource)?input.dataSource:'manual';
  s.legs=input.legs.map((l,i)=>({id:'L'+i,side:bounded(l.side,'Side',-1,1,true),type:l.type,strike:bounded(l.strike,'Strike',1,1e7),qty:bounded(l.qty,'Lots',1,1000,true),entry:bounded(l.entry,'Entry',0,1e7),mark:bounded(l.mark,'Mark',0,1e7)}));
  if(s.legs.some(l=>![1,-1].includes(l.side)||!['CE','PE'].includes(l.type)))throw Error('Every leg requires Buy/Sell (1/-1) and CE/PE.');
  if(input.chain&&!Array.isArray(input.chain))throw Error('Quote chain must be an array.');
  if((input.chain||[]).length>1000)throw Error('Maximum 1,000 chain quotes.');
  s.chain=(input.chain||[]).map(q=>({type:q.type,strike:bounded(q.strike,'Quote strike',1,1e7),mark:bounded(q.mark,'Quote mark',0,1e7)}));
  if(s.chain.some(q=>!['CE','PE'].includes(q.type)))throw Error('Quote types must be CE/PE.');
  if(new Set(s.chain.map(q=>q.type+q.strike)).size!==s.chain.length)throw Error('Duplicate option-chain strikes.');
  return s;
 }
 function parseCSV(text){
  const rows=[];let row=[],field='',quoted=false;
  for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){field+='"';i++;}else quoted=!quoted;}else if(c===','&&!quoted){row.push(field.trim());field='';}else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&text[i+1]==='\n')i++;row.push(field.trim());if(row.some(Boolean))rows.push(row);row=[];field='';}else field+=c;}
  if(quoted)throw Error('Unclosed CSV quotation.');row.push(field.trim());if(row.some(Boolean))rows.push(row);
  if(rows.length<2)throw Error('CSV needs a header and at least one data row.');
  const header=rows.shift().map(h=>h.replace(/^\uFEFF/,'').toLowerCase());if(new Set(header).size!==header.length)throw Error('CSV has duplicate column names.');
  return rows.map((r,i)=>{if(r.length!==header.length)throw Error(`CSV row ${i+2} has the wrong number of columns.`);return Object.fromEntries(header.map((h,j)=>[h,r[j]]));});
 }
 function importCSV(text,current,kind){
  const rows=parseCSV(text);const need=kind==='chain'?['type','strike','mark']:['side','type','strike','qty','entry','mark'];
  if(need.some(k=>!(k in rows[0])))throw Error('Required CSV columns: '+need.join(', '));
  const expiries=[...new Set(rows.map(r=>r.expiry).filter(Boolean))];if(expiries.length>1)throw Error('Mixed expiries are unsupported. Import one expiry at a time.');
  if(expiries.length&&current.expiry&&expiries[0]!==current.expiry)throw Error('CSV expiry differs from the position. Set its expiry label first.');
  const symbols=[...new Set(rows.map(r=>r.underlying?.toUpperCase()).filter(Boolean))];if(symbols.length>1||(symbols.length&&symbols[0]!==current.underlying.toUpperCase()))throw Error('CSV must match the position underlying.');
  const s=clone(current);s.dataSource='imported';s.chain=[];
  if(kind==='chain')s.chain=rows.map(r=>({type:r.type.toUpperCase(),strike:r.strike,mark:r.mark}));
  else s.legs=rows.map((r,i)=>({id:'I'+i,type:r.type.toUpperCase(),side:['BUY','1'].includes(r.side.toUpperCase())?1:['SELL','-1'].includes(r.side.toUpperCase())?-1:0,strike:r.strike,qty:r.qty,entry:r.entry,mark:r.mark}));
  return validate(s);
 }
 function scenarioPnL(s,move=0,ivShift=0,days=0){
  const spot=Math.max(.01,s.spot*(1+move/100)),remaining=Math.max(0,s.dte-days);
  return s.booked+s.legs.reduce((sum,l)=>{
   const before=E.blackScholes(l.type,s.spot,l.strike,s.dte,s.iv,s.rate).price;
   const after=E.blackScholes(l.type,spot,l.strike,remaining,Math.max(.01,s.iv+ivShift),s.rate).price;
   const price=remaining===0?E.intrinsic(l.type,l.strike,spot):Math.max(0,l.mark+after-before);
   return sum+l.side*(price-l.entry)*l.qty*s.lotSize;
  },0);
 }
 return {clone,validate,parseCSV,importCSV,scenarioPnL};
})();
