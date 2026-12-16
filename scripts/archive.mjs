import {mkdirSync,readFileSync,existsSync,writeFileSync,renameSync,appendFileSync} from 'node:fs';
import {gzipSync,gunzipSync} from 'node:zlib';
import {setTimeout as pause} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {instrumentMaster,unwrap} from '../server/desk.mjs';

const day=86400000, root='private/dhan', fields=['open','high','low','close','iv','volume','strike','oi','spot'];
const ist=ms=>new Date(ms+19800000).toISOString().slice(0,10);
const date=ms=>new Date(ms).toISOString().slice(0,10);
const number=x=>Number.isFinite(x)&&x>0;
export function plan(indices,start,end,width=3,flag='WEEK',symbol='NIFTY'){
  if(!['NIFTY','BANKNIFTY','FINNIFTY','MIDCPNIFTY','NIFTYNXT50','SENSEX'].includes(symbol) ||
    !number(indices[symbol]?.id)||!['WEEK','MONTH'].includes(flag)||![0,3,10].includes(width)||
    !Number.isFinite(Date.parse(start))||!Number.isFinite(Date.parse(end))||start>=end)throw Error('Invalid index, window or archive selection.');
  const jobs=[];
  for(let t=Date.parse(start);t<Date.parse(end);t+=28*day){
    const range={fromDate:date(t),toDate:date(Math.min(t+28*day,Date.parse(end)))};
    for(const key of [symbol,'INDIAVIX']){
      if(!number(indices[key]?.id))continue;
      jobs.push({key,path:'charts/intraday',body:{securityId:String(indices[key].id),exchangeSegment:'IDX_I',instrument:'INDEX',interval:'1',oi:false,...range}});
    }
    // The rolling endpoint returned both date boundaries. Longer spans hit DH-905.
    for(let at=t;at<Date.parse(range.toDate);at+=2*day){
      const optionRange={fromDate:date(at),toDate:date(Math.min(at+day,Date.parse(range.toDate)-day))};
      for(let i=0;i<=2*width;i++){
      const strike=i===0?'ATM':'ATM'+(i%2?'+':'-')+Math.ceil(i/2);
      for(const side of ['CALL','PUT']) jobs.push({key:[symbol,flag,1,strike,side].join('_'),path:'charts/rollingoption',
        body:{securityId:indices[symbol].id,exchangeSegment:symbol==='SENSEX'?'BSE_FNO':'NSE_FNO',instrument:'OPTIDX',
          interval:'1',expiryFlag:flag,expiryCode:1,strike,drvOptionType:side,requiredData:fields,...optionRange}});
      }
    }
  }
  return jobs;
}

export function inspect(job,raw){
  const b=job.body, data=unwrap(raw);
  const leg=b.drvOptionType?data?.[b.drvOptionType==='CALL'?'ce':'pe']:data;
  const times=leg?.timestamp;
  if(!Array.isArray(times)||!times.length)throw Error('No candles');
  const n=times.length;
  for(const key of b.requiredData||fields.slice(0,4)){
    if(!Array.isArray(leg[key])||leg[key].length!==n)throw Error('Missing or misaligned '+key);
  }
  let invalid=0,missingIV=0;
  for(let i=0;i<n;i++){
    const t=times[i];
    if(!Number.isInteger(t)||t<1e9||t>5e9||(i&&t<=times[i-1]))throw Error('Invalid candle times');
    if(!['open','high','low','close'].every(k=>number(leg[k][i]))||
      leg.low[i]>Math.min(leg.close[i],leg.open[i])||leg.high[i]<Math.max(leg.close[i],leg.open[i])||
      (b.strike&&(!number(leg.strike[i])||!number(leg.spot[i]))))invalid++;
    if(b.strike&&!number(leg.iv[i]))missingIV++;
  }
  const first=ist(times[0]*1000),last=ist(times.at(-1)*1000);
  if(first<b.fromDate||last>b.toDate||invalid===n)throw Error('Unusable dates or prices');
  return {rows:n,first,last,invalid,missingIV};
}

let lastRequest=0;
async function request(path,body){
  for(let attempt=0;attempt<4;attempt++){
    await pause(Math.max(0,lastRequest+(process.env.ARCHIVE_SLOW==='yes'?1200:600)-Date.now()));
    lastRequest=Date.now();
    let response;
    try{response=await fetch('https://api.dhan.co/v2/'+path,{method:'POST',redirect:'error',
      headers:{'Content-Type':'application/json',...(path==='charts/rollingoption'?{}:{'client-id':process.env.DHAN_CLIENT_ID}),'access-token':process.env.DHAN_ACCESS_TOKEN},
      body:JSON.stringify(body),signal:AbortSignal.timeout(60000)});}
    catch{
      if(attempt===3)throw Error('Market data connection interrupted. Resume later.');
      await pause(2000*2**attempt);continue;
    }
    const raw=await response.json().catch(()=>null);
    const code=String(raw?.errorCode??raw?.data?.code??raw?.code??'').replace(/[^A-Z0-9-]/gi,'').slice(0,12);
    if(response.status===429||response.status>=500||['DH-904','805'].includes(code)){
      await pause(4000*2**attempt);continue;
    }
    if([401,403].includes(response.status)||['806','807','808','809','810','DH-901','DH-902'].includes(code))
      throw Error('Check Dhan token and Data API subscription. HTTP '+response.status+' '+code);
    if(!response.ok||!raw||raw.errorCode||/failure|failed|error/i.test(raw.status||'')){
      if(['DH-905','DH-907','DH-908'].includes(code))throw new Gap('Unavailable '+code);
      throw Error('Dhan request failed. HTTP '+response.status+' '+code);
    }
    return raw;
  }
  throw Error('Rate limit or service unavailable. Resume later.');
}
class Gap extends Error {}
function save(path,obj){
  writeFileSync(path+'.part',gzipSync(JSON.stringify(obj)),{mode:0o600});
  renameSync(path+'.part',path);
}
export async function collect(jobs,dir,fetchData=request,log=console.log){
  mkdirSync(dir,{recursive:true});
  const report=dir+'/coverage.csv';
  writeFileSync(report,'dataset,from,to,status,rows,first,last,invalid,missingIV\n');
  let gaps=0,done=0,flags=0,calls=0;
  for(const j of jobs){
    const {fromDate,toDate}=j.body, file=dir+'/'+j.key+'_'+fromDate+'_'+toDate+'.json.gz';
    let summary,status='saved';
    try{
      if(existsSync(file)){
        try{
          const cached=JSON.parse(gunzipSync(readFileSync(file)));
          if(JSON.stringify(cached.job)===JSON.stringify(j)){
            summary=inspect(j,cached.raw);status='cached';
          }
        } catch { /* Re-fetch broken chunks. */ }
      }
      if(!summary){
        if(++calls>4000)throw Error('Batch limit reached. Resume after your data request quota resets.');
        const raw=await fetchData(j.path,j.body);
        try{summary=inspect(j,raw);}catch(e){throw new Gap(e.message);}
        save(file,{job:j,receivedAt:new Date().toISOString(),raw});
      }
      if(summary.invalid||summary.missingIV)flags++;
    }catch(e){
      if(!(e instanceof Gap))throw e;
      gaps++;status='gap '+e.message;
    }
    appendFileSync(report,[j.key,fromDate,toDate,status,...(summary?Object.values(summary):['','','','',''])].join(',')+'\n');
    log(++done+'/'+jobs.length,j.key,fromDate,status,summary?.rows??0);
  }
  return {done,gaps,flags};
}

async function main(){
  const [mode='probe',symbol='NIFTY',flag='WEEK']=process.argv.slice(2);
  if(!['probe','core','wide','chain'].includes(mode))throw Error('Use probe, core, wide or chain.');
  if(!process.env.DHAN_CLIENT_ID||!process.env.DHAN_ACCESS_TOKEN)throw Error('Fill in .env on this computer first.');
  const {indices}=await instrumentMaster();
  const today=ist(Date.now());
  const id=indices[symbol]?.id;
  if(!number(id)||symbol==='INDIAVIX')throw Error('Index not resolved in Dhan master.');
  mkdirSync(root,{recursive:true});
  if(mode==='chain'){
    const payload={UnderlyingScrip:id,UnderlyingSeg:'IDX_I'};
    const expiries=unwrap(await request('optionchain/expirylist',payload));
    if(!Array.isArray(expiries))throw Error('No expiry list');
    const expiry=expiries.filter(x=>/^\d{4}-\d{2}-\d{2}$/.test(x)&&x+'T15:30:00'>new Date(Date.now()+19800000).toISOString().slice(0,19)).sort()[0];
    if(!expiry)throw Error('No upcoming expiry');
    await pause(3200);
    const raw=await request('optionchain',{...payload,Expiry:expiry});
    const rows=Object.values(unwrap(raw)?.oc??{}).flatMap(x=>[x.ce,x.pe]).filter(Boolean);
    if(!rows.length)throw Error('Empty chain');
    const greeks=rows.filter(x=>['delta','gamma','theta','vega'].every(k=>Number.isFinite(x.greeks?.[k]))).length;
    save(root+'/'+symbol+'_'+expiry+'_'+Date.now()+'.json.gz',{symbol,expiry,receivedAt:new Date().toISOString(),raw});
    console.log('Expiry',expiry,'legs',rows.length,'with four numeric Greeks',greeks,'(verify quote freshness)');
    return;
  }
  const probe=mode==='probe', anchor=root+'/end.txt';
  if(!probe&&!existsSync(anchor))writeFileSync(anchor,today,{flag:'wx'});
  let last=Date.parse(today)-day;
  while(![2,3,4,5].includes(new Date(last).getUTCDay()))last-=day;
  const end=probe?date(last+day):readFileSync(anchor,'utf8').trim();
  const start=probe?date(Date.parse(end)-2*day):date(Date.parse(end)-1824*day);
  if(!indices.INDIAVIX)console.warn('India VIX missing from master. VIX will be skipped.');
  const jobs=plan(indices,start,end,probe?0:mode==='core'?3:10,flag,symbol);
  const dir=root+'/'+(probe?'probe':'history');
  console.log(jobs.length,'chunks planned. Keep this window open. Resume with the same command.');
  const result=await collect(jobs,dir);
  console.log(result,'See',dir+'/coverage.csv for this run.');
  if(result.gaps||result.flags||!indices.INDIAVIX)process.exitCode=2;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
  main().catch(e=>{console.error(e.message);process.exitCode=1;});
