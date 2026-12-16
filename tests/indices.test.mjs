import {test} from 'node:test';
import assert from 'node:assert/strict';
import {tasks} from '../scripts/indices.mjs';
const indices=Object.fromEntries(['NIFTY','BANKNIFTY','SENSEX','MIDCPNIFTY','NIFTYNXT50','FINNIFTY','INDIAVIX'].map((s,i)=>[s,{id:i+1}]));
test('primary complements existing weekly archive and honours historical expiry cutoffs',()=>{
 const jobs=tasks(indices,'primary','2024-11-12','2024-11-24');
 assert.ok(!jobs.some(j=>j.key==='NIFTY'||j.key.startsWith('NIFTY_WEEK')||j.key==='INDIAVIX'));
 assert.ok(jobs.some(j=>j.key.startsWith('SENSEX_WEEK')&&j.body.exchangeSegment==='BSE_FNO'));
 assert.ok(jobs.some(j=>j.key.startsWith('BANKNIFTY_WEEK')));
 assert.ok(!jobs.some(j=>j.key.startsWith('BANKNIFTY_WEEK')&&j.body.toDate>'2024-11-13'));
});
test('research is separate with no invented weekly next 50 contracts',()=>{
 const jobs=tasks(indices,'research','2026-11-01','2026-12-16');
 assert.equal(jobs.filter(j=>!j.body.strike).length,6);
 assert.ok(!jobs.some(j=>j.key.includes('_WEEK_')));
 assert.equal(new Set(jobs.map(j=>j.key+j.body.fromDate)).size,jobs.length);
});
