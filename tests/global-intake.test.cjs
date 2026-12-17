const test = require('node:test');
const assert = require('node:assert/strict');
const {DatabaseSync} = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const {available,merge} = require('../procurement-services/trade.js');

test('只显示未到期的原始公告，重复来源只出现一次', () => {
  const now = new Date('2026-12-17T12:00:00Z');
  const row = {url:'https://example.org/order',deadline:'2026-12-17'};
  assert.ok(available(row,now));
  assert.equal(available({...row,deadlineAt:'2026-12-17T11:00:00Z'},now),false);
  assert.deepEqual(merge([row],[row,{...row,deadline:'2026-01-01'}],now),[row]);
});

test('买卖受理、重复确认、经营查看与并发状态变更', async () => {
  const worker=(await import('../_trade-service/worker.mjs')).default;
  const db = new DatabaseSync(':memory:');
  db.exec(fs.readFileSync(path.join(__dirname,'../_trade-service/schema.sql'),'utf8'));
  const DB={prepare(sql){return {bind(...args){const s=db.prepare(sql);return {run:()=>s.run(...args),all:()=>({results:s.all(...args)}),first:()=>s.get(...args)};}};}};
  const env={DB,TRADE_TEAM_KEY:'test-only',INTAKE_LIMIT:{limit:()=>({success:true})}};
  const base='https://example.invalid';
  const publicReq=(data)=>new Request(base+'/v1/requests',{method:'POST',headers:{Origin:'https://openflowone.hk','Content-Type':'application/json'},body:JSON.stringify(data)});
  const headers={Authorization:'Bearer test-only','Content-Type':'application/json'};
  const input={key:crypto.randomUUID(),consent:true,company:'测试企业',email:'qa@example.invalid',product:'轴承',market:'德国',summary:'询问规格和交期',side:'buy'};
  assert.equal((await worker.fetch(publicReq({...input,consent:false}),env)).status,400);
  const first=await (await worker.fetch(publicReq(input),env)).json();
  assert.match(first.reference,/^OF-B-[A-F0-9]{16}$/);
  assert.deepEqual(await (await worker.fetch(publicReq(input),env)).json(),first);
  assert.equal((await worker.fetch(publicReq({...input,market:'日本'}),env)).status,409);
  assert.equal((await worker.fetch(new Request(base+'/team/requests'),env)).status,401);
  const other=await (await worker.fetch(publicReq({...input,key:crypto.randomUUID(),side:'sell'}),env)).json();
  assert.match(other.reference,/^OF-S-/);
  const list=await (await worker.fetch(new Request(base+'/team/requests',{headers}),env)).json();
  assert.equal(list.items.length,2);
  const change=()=>new Request(base+'/team/requests/'+first.reference,{method:'PATCH',headers,body:JSON.stringify({revision:1,status:'active'})});
  assert.equal((await worker.fetch(change(),env)).status,200);
  assert.equal((await worker.fetch(change(),env)).status,409);
  db.close();
});
