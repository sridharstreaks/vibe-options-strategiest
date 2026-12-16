import {instrumentMaster} from '../server/desk.mjs';
import {plan,collect} from './archive.mjs';
import {readFileSync} from 'node:fs';
const [start,end]=process.argv.slice(2);
const day=86400000;
for(const value of [start,end]){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||new Date(value).toISOString().slice(0,10)!==value)throw Error('Invalid date');
}
if(end<=start||Date.parse(end)-Date.parse(start)>100*day)throw Error('Use 1 to 100 days per batch');
const {indices}=await instrumentMaster();
if(!indices.INDIAVIX)throw Error('India VIX missing from master');
const jobs=plan(indices,start,end,3);
for(const job of jobs){
  if(!job.body.strike)job.body.toDate=new Date(Date.parse(job.body.toDate)-day).toISOString().slice(0,10);
}
let total=0;
const dir='private/backfill';
const result=await collect(jobs,dir,undefined,(n,k,from,status,rows)=>{
  total+=rows;
  if(n===jobs.length||n%50===0||jobs.length<=20)console.log('Progress',n,jobs.length,k,from,status,rows);
});
const groups=new Map();
for(const line of readFileSync(dir+'/coverage.csv','utf8').trim().split('\n').slice(1)){
  const [name,,,status,count,first,last,invalid,iv]=line.split(',');
  const key=name.endsWith('_CALL')?'CALL':name.endsWith('_PUT')?'PUT':name;
  const g=groups.get(key)||{rows:0,invalid:0,missingIV:0,gaps:0,first:'',last:''};
  if(status.startsWith('gap'))g.gaps++;
  else{
    g.first=g.first||first;g.last=last;g.rows+=+count;g.invalid+=+invalid;g.missingIV+=+iv;
  }
  groups.set(key,g);
}
for(const [key,stats] of groups)console.log('Coverage',key,JSON.stringify(stats));
console.log('Total rows',total,'gaps',result.gaps,'flags',result.flags);
if(!total||groups.size!==4||[...groups.values()].some(g=>!g.rows))throw Error('Missing a dataset, inspect saved partial coverage');
if(result.gaps||result.flags)console.log('::warning::Check gaps, holidays and quality flags in the encrypted coverage report.');
