import {plan,collect} from './archive.mjs';
import {instrumentMaster} from '../server/desk.mjs';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const start='2021-12-16', end='2026-12-16';
const pools={
 primary:[
  ['BANKNIFTY','MONTH',start,end],['BANKNIFTY','WEEK',start,'2024-11-14'],
  ['NIFTY','MONTH',start,end],['SENSEX','WEEK','2023-05-15',end],['SENSEX','MONTH','2023-05-15',end]
 ],
 research:[
  ['FINNIFTY','MONTH',start,end],['FINNIFTY','WEEK',start,'2024-11-20'],
  ['MIDCPNIFTY','MONTH','2022-01-24',end],['MIDCPNIFTY','WEEK','2022-01-24','2024-11-19'],
  ['NIFTYNXT50','MONTH','2024-04-24',end]
 ]
};
const day=86400000;
export function tasks(indices,tier,from,to){
 if(!Object.hasOwn(pools,tier)||from<start||to>end||from>=to||Date.parse(to)-Date.parse(from)>56*day)throw Error('Invalid batch');
 const jobs=[];
 for(const [symbol,flag,first,stop] of pools[tier]){
  const a=from>first?from:first,b=to<stop?to:stop;
  if(a>=b)continue;
  for(const job of plan(indices,a,b,3,flag,symbol)){
   if(!job.body.strike){
    if(flag==='WEEK'||symbol==='NIFTY'||job.key==='INDIAVIX')continue;
    job.body.toDate=new Date(Date.parse(job.body.toDate)-day).toISOString().slice(0,10);
   }
   jobs.push(job);
  }
 }
 return jobs.sort((a,b)=>a.body.fromDate.localeCompare(b.body.fromDate));
}
async function main(){
 const {indices}=await instrumentMaster();
 const jobs=tasks(indices,...process.argv.slice(2));
 const dir='private/indices';
 let streak=0;
 const result=await collect(jobs,dir,undefined,(n,key,date,status,rows)=>{
   if(n%100===0||n===jobs.length)console.log('Progress',n,jobs.length,key,date);
   streak=status.startsWith('gap Unavailable DH-905')?streak+1:0;
   if(streak>=150)throw Error('Repeated Dhan input failures. Review partial batch.');
 });
 const groups=new Map();
 for(const line of readFileSync(dir+'/coverage.csv','utf8').trim().split('\n').slice(1)){
  const [name,,,status,count,first,last,invalid,iv]=line.split(',');
  const key=name.replace(/_1_ATM[+-]?[0-9]?_/,'_');
  const g=groups.get(key)||{rows:0,invalid:0,missingIV:0,gaps:0,first:'',last:''};
  if(status.startsWith('gap'))g.gaps++;
  else{g.first=g.first||first;g.last=last;g.rows+=+count;g.invalid+=+invalid;g.missingIV+=+iv;}
  groups.set(key,g);
 }
 let total=0;
 for(const [key,g] of groups){
  console.log('Coverage',key,JSON.stringify(g));
  if(!g.rows)console.log('::warning::No observations for '+key);
  total+=g.rows;
 }
 console.log('Total rows',total,'gaps',result.gaps,'flags',result.flags);
 if(!total)throw Error('Empty batch');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error(e.message);process.exitCode=1;});
