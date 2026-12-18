const {readFileSync,readdirSync} = require('node:fs');
const {join} = require('node:path');
const {DatabaseSync} = require('node:sqlite');
const {createAPI} = require('../park-backup/archive.js');

function database() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys=ON;');
  const dir=join(__dirname,'../_park-cloud/migrations');
  for(const name of readdirSync(dir).filter(x=>x.endsWith('.sql')).sort())sqlite.exec(readFileSync(join(dir,name),'utf8'));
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
const credentials = username=>({username,password:'Only-for-this-unit-test-47389'});
module.exports={database,service,bundle,credentials};
