import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {makeServer} from '../server/local.mjs';

test('the local server serves the public tree and protects the broker connection',async t=>{
  const server=makeServer({},()=>{throw Error('No upstream calls expected');});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const base='http://127.0.0.1:'+server.address().port;
  const get=(path,headers={})=>fetch(base+path,{headers});
  const home=await get('/');
  assert.ok((await home.text()).includes('scanner.js'));
  for(const path of ['/server/desk.mjs','/.env','/.git/config','/package.json','/tests/local.test.mjs'])assert.equal((await get(path)).status,404);
  const path='/api/desk/status', headers={'X-Vibe-Local':'1'};
  assert.equal((await get(path)).status,403);
  assert.equal((await get(path,{...headers,origin:'https://another.example'})).status,403);
  const response=await get(path,headers);
  assert.equal(response.status,200);
  assert.equal((await response.json()).configured,false);
  assert.equal((await get('/api/desk/orders',headers)).status,404);
});
