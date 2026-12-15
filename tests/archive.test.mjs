import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {plan,inspect,collect} from '../scripts/archive.mjs';
const indices={NIFTY:{id:13},INDIAVIX:{id:21}};
const jobs=plan(indices,'2025-01-01','2025-01-30');
const leg={timestamp:[1735790400],open:[80],close:[81],low:[78],high:[89],iv:[14],oi:[100],volume:[12],spot:[24000],strike:[24000]};
test('weekly jobs split time, prioritize ATM and separate CE and PE',()=>{
  assert.equal(jobs.length,32);
  assert.equal(jobs[16].body.fromDate,jobs[0].body.toDate);
  assert.equal(jobs.at(-1).body.toDate,'2025-01-30');
  assert.equal(jobs[2].body.strike,'ATM');
  assert.equal(jobs[3].body.drvOptionType,'PUT');
  assert.equal(jobs[2].body.expiryFlag,'WEEK');
  assert.equal(plan(indices,'2025-01-01','2025-01-02',10).length,44);
  assert.throws(()=>plan(indices,'2025-01-01','2025-01-02',10,'WEEK','../'));
});
test('no substitution for missing legs, incomplete arrays or bad timestamps',()=>{
  assert.equal(inspect(jobs[0],leg).rows,1);
  assert.equal(inspect(jobs[2],{data:{ce:leg,pe:null}}).missingIV,0);
  assert.throws(()=>inspect(jobs[3],{data:{ce:leg,pe:null}}));
  for(const change of [{iv:[]},{strike:[0]},{timestamp:[10]}])
    assert.throws(()=>inspect(jobs[2],{data:{ce:{...leg,...change}}}));
  assert.equal(inspect(jobs[2],{ce:{...leg,iv:[0]}}).missingIV,1);
});
test('resume reuses intact gzip data, repairs corruption and reports gaps',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'archive-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  let count=0;
  const run=()=>collect(jobs.slice(0,2),dir,async()=>++count%2?leg:null,()=>{});
  assert.equal((await run()).gaps,1);
  assert.match(readFileSync(join(dir,'coverage.csv'),'utf8'),/gap No candles/);
  const saved=join(dir,readdirSync(dir).find(x=>x.endsWith('.gz')));
  let calls=0;
  const resume=()=>collect([jobs[0]],dir,async()=>{calls++;return leg;},()=>{});
  await resume();assert.equal(calls,0);
  writeFileSync(saved,'broken');
  await resume();assert.equal(calls,1);
});
