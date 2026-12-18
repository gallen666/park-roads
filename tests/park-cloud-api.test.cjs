const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {DatabaseSync} = require('node:sqlite');
const {createAPI} = require('../park-backup/archive.js');

function database() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys=ON;');
  sqlite.exec(readFileSync(join(__dirname,'../_park-cloud/migrations/0001_park_cloud.sql'),'utf8'));
  function prepare(sql) {
    const statement = sqlite.prepare(sql);
    // D1 numbered arguments map to SQLite ?NNN parameters. Node SQLite uses named values for these slots.
    const make = values => {
      const args = /\?\d/.test(sql) ? [Object.fromEntries(values.map((v,i)=>[String(i+1),v]))] : values;
      return {
        bind: (...list)=>make(list),
        first: ()=>statement.get(...args) || null,
        all: ()=>({results:statement.all(...args)}),
        run: ()=>({meta:{changes:statement.run(...args).changes}})
      };
    };
    return make([]);
  }
  return {sqlite,prepare,batch(statements) {
    sqlite.exec('BEGIN IMMEDIATE');
    try {const rows=statements.map(s=>s.run()); sqlite.exec('COMMIT');return rows;}
    catch (e) {sqlite.exec('ROLLBACK');throw e;}
  }};
}
function service(db) {
  return async (path, method='GET', data, token, extra={}) => {
    const {default:worker} = await import('../_park-cloud/worker.mjs');
    const headers = {'Content-Type':'application/json', Origin:'https://openflowone.hk', ...extra};
    if (token) headers.Authorization='Bearer '+token;
    const req = new Request('https://cloud.example/v1/'+path,{method,headers,body:data===undefined?undefined:JSON.stringify(data)});
    const res = await worker.fetch(req,{DB:db});
    return {status:res.status,data:res.status===204?undefined:await res.json(),headers:res.headers};
  };
}
async function bundle(scope, note='示例证据', suffix='1') {
  const key='openflowone.park-evidence.record.v1:'+JSON.stringify([scope.park,scope.period])+':EV-000000000000000'+suffix;
  const row=JSON.stringify({id:'EV-000000000000000'+suffix,title:'台账',source:'园内档案 01',observation:note});
  const store={length:1,key:()=>key,getItem:k=>k===key?row:null};
  return createAPI({localStorage:store,sessionStorage:{length:0},crypto:globalThis.crypto}).create(scope);
}
const scope = {park:'模拟制造园',period:'2026 年第四季度'};
const query = (s=scope)=>'archive?'+new URLSearchParams(s);
const credentials = username=>({username,password:'Only-for-this-unit-test-47389'});
test('云档案由会话确定所属账号，两个账号可使用同一个园区名及期间',async()=>{
  const db=database(),api=service(db);
  try {
    assert.equal((await api('archives')).status,401);
    const a=await api('register','POST',credentials('试填用户一'));
    const b=await api('register','POST',credentials('试填用户二'));
    assert.equal(a.status,201);assert.equal(b.status,201);
    const A=a.data.token, B=b.data.token;
    assert.equal((await api('me','GET',undefined,A)).data.user.id,a.data.user.id);
    assert.equal((await api('login','POST',{...credentials('试填用户一'),password:'Different1234567'})).status,401);
    assert.equal((await api('register','POST',credentials('试填用户一'))).status,409);
    const first=await bundle(scope), sibling=await bundle({...scope,period:'2026 Q3'});
    const save=(token,bundle,revision)=>api('archive','PUT',{bundle,revision},token);
    assert.equal((await save(A,first,0)).data.revision,1);
    assert.equal((await save(A,first,0)).data.revision,1);
    assert.equal((await save(A,sibling,0)).data.revision,1);
    assert.deepEqual((await api('archives','GET',undefined,B)).data.archives,[]);
    assert.equal((await api(query(),'GET',undefined,B)).status,404);
    const beta=await bundle(scope,'另一账号的证据');
    assert.equal((await save(B,beta,0)).data.revision,1);
    assert.deepEqual((await api(query(),'GET',undefined,A)).data.bundle,first);
    assert.deepEqual((await api(query(),'GET',undefined,B)).data.bundle,beta);
    // Valid revision on B can only update B's own row, even though the scope strings match.
    const revised = await bundle(scope,'一号新增的证据');
    assert.equal((await save(A,revised,1)).data.revision,2);
    assert.equal((await save(A,beta,1)).status,409);
    assert.equal((await api(query(),'GET',undefined,A)).data.bundle.sha256,revised.sha256);
    assert.deepEqual((await api(query(),'GET',undefined,B)).data.bundle,beta);
    assert.equal((await api('archives','GET',undefined,A)).data.archives.length,2);
    const otherBrowser=await api('login','POST',credentials('试填用户一'));
    assert.equal(otherBrowser.status,200);assert.notEqual(otherBrowser.data.token,A);
    assert.deepEqual((await api(query(),'GET',undefined,otherBrowser.data.token)).data.bundle,revised);
    const forged=structuredClone(revised);forged.data.evidence[0].observation='无效完整性';
    assert.equal((await save(A,forged,2)).status,400);
    assert.equal((await api(query(),'GET',undefined,A)).data.revision,2);
    assert.equal((await api('logout','POST',{},A)).status,200);
    assert.equal((await api('archives','GET',undefined,A)).status,401);
    assert.equal((await api('account','DELETE',{password:'WrongPassword000'},B)).status,401);
    assert.equal((await api('account','DELETE',{password:credentials('').password},B)).status,200);
    assert.equal((await api('me','GET',undefined,B)).status,401);
    const count=tab=>db.sqlite.prepare('SELECT count(*) n FROM '+tab).get().n;
    assert.equal(count('park_accounts'),1);assert.equal(count('park_archive_parts'),2);
    db.sqlite.exec('UPDATE park_sessions SET expires_at=0;');
    assert.equal((await api('me','GET',undefined,otherBrowser.data.token)).status,401);
  } finally {db.sqlite.close();}
});
test('云端归档跨过 D1 行上限，边界处中文完整，事务内错误会回滚所有变动',async()=>{
  const db=database(),api=service(db);
  try {
    const a=await api('register','POST',credentials('长文试填员'));
    assert.equal(a.status,201);
    const A=a.data.token, long='多字节𠮷巡检记录'.repeat(100000);
    const file=await bundle(scope,long);
    const save=(b,v)=>api('archive','PUT',{bundle:b,revision:v},A);
    assert.equal((await save(file,0)).status,200);
    assert.ok(db.sqlite.prepare('SELECT count(*) n FROM park_archive_parts').get().n>=3);
    assert.deepEqual((await api(query(),'GET',undefined,A)).data.bundle,file);
    db.sqlite.exec("CREATE TRIGGER fail_part BEFORE INSERT ON park_archive_parts WHEN NEW.seq=1 BEGIN SELECT RAISE(ABORT,'storage unavailable'); END;");
    const updated=await bundle(scope,long+'下一版');
    assert.equal((await save(updated,1)).status,503);
    const retained=await api(query(),'GET',undefined,A);
    assert.equal(retained.data.revision,1);assert.deepEqual(retained.data.bundle,file);
  } finally {db.sqlite.close();}
});
test('生产跨源、账号速率限制及凭证保管',async()=>{
  const db=database(),api=service(db);
  try {
    const foreign=await api('register','POST',credentials('测试身份'),null,{Origin:'http://localhost:8200'});
    assert.equal(foreign.status,403);assert.equal(foreign.headers.get('Access-Control-Allow-Origin'),null);
    const allowed=await api('login','OPTIONS',undefined,null);
    assert.equal(allowed.status,204);assert.equal(allowed.headers.get('Access-Control-Allow-Origin'),'https://openflowone.hk');
    const a=await api('register','POST',credentials('测试身份'));
    assert.equal(a.status,201);assert.equal(a.headers.get('Cache-Control'),'private, no-store');
    const account=db.sqlite.prepare('SELECT * FROM park_accounts').get(),s=db.sqlite.prepare('SELECT * FROM park_sessions').get();
    assert.ok(!Object.values(account).includes(credentials('').password));
    assert.notEqual(s.token_hash,a.data.token);assert.match(account.salt,/^[0-9a-f]{32}$/);
    const bad={username:'测试身份',password:'WrongPassword12345'};
    for(let i=0;i<12;i++) assert.equal((await api('login','POST',bad)).status,401);
    assert.equal((await api('login','POST',bad)).status,429);
  } finally {db.sqlite.close();}
});
test('无 Content-Length 的请求仍按流量限制大小并取消超大输入',async()=>{
  const {readBody}=await import('../_park-cloud/common.mjs');
  let chunks=0, cancelled=false;
  const stream=new ReadableStream({
    pull(controller) {chunks++;controller.enqueue(new Uint8Array(1024*1024));},
    cancel() {cancelled=true;}
  });
  const request=new Request('https://cloud.example/v1/archive',{
    method:'PUT',headers:{'Content-Type':'application/json'},body:stream,duplex:'half'
  });
  assert.equal(request.headers.get('Content-Length'),null);
  await assert.rejects(readBody(request,8*1024*1024+256), error=>error.status===413 && error.code==='too_large');
  assert.equal(cancelled,true);
  assert.ok(chunks<=10);
});
