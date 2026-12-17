const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {DatabaseSync}=require('node:sqlite');

const company={consent:true,company:'园区包装设备演练',email:'sample@example.invalid',sells:'食品真空包装机',buys:'精密机加工件',sellMarkets:'欧洲',buyMarkets:'欧洲',homeCountry:'中国',sellTerms:'质保另议',buyTerms:'需要样件'};
const url='https://example.invalid';
const now=new Date();
const date=offset=>new Date(now.valueOf()+offset*86400000).toISOString();
const demand={id:'d1',side:'demand',country:'Slovenia',targetCountries:['All countries'],title:'Vacuum packaging machine sought',description:'A cooperative needs vacuum packaging equipment',url:'https://een.ec.europa.eu/partnering-opportunities/d1',source:'EEN Business Request',keywords:['真空包装机','vacuum packaging machine'],deadline:date(7).slice(0,10),verifiedAt:date(0)};
const supply={...demand,id:'s1',source:'EEN Business Offer',side:'supply',country:'Ukraine',url:'https://een.ec.europa.eu/partnering-opportunities/s1',title:'CNC precision machining available',description:'Contract production of metal components',keywords:['精密机加工件']};
const pack=(records=[demand,supply])=>({updated:date(0),sources:[{source:'EEN Business Request',status:'ok'},{source:'EEN Business Offer',status:'ok'}],records});
function context(){
  const db=new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  db.exec(fs.readFileSync(path.join(__dirname,'../_trade-service/schema.sql'),'utf8'));
  function prepare(sql,args=[]) {
    return {bind:(...values)=>prepare(sql,values),run:()=>db.prepare(sql).run(...args),all:()=>({results:db.prepare(sql).all(...args)}),first:()=>db.prepare(sql).get(...args)};
  }
  const DB={prepare,batch:async q=>{db.exec('BEGIN');try{const res=q.map(p=>p.run());db.exec('COMMIT');return res;}catch(e){db.exec('ROLLBACK');throw e;}}};
  const env={DB,TRADE_TEAM_KEY:'test',INTAKE_LIMIT:{limit:()=>({success:true})}};
  return {db,env};
}
const jsonResponse=x=>new Response(JSON.stringify(x),{headers:{'content-type':'application/json'}});
const fetchFeed=records=>async addr=>addr.includes('of-international-trade')?jsonResponse(pack(records)):jsonResponse({updated:date(0),source:'UK Find a Tender',opportunities:[]});
function publicReq(body) {
  return new Request(url+'/v1/profiles',{method:'POST',headers:{Origin:'https://openflowone.hk','Content-Type':'application/json'},body:JSON.stringify(body)});
}
function privateReq(path,method='GET',body) {
  return new Request(url+'/team/'+path,{method,headers:{Authorization:'Bearer test','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
}

test('入园企业同时买卖、市场和合作对象约束、数据核验与期限逐项生效',async()=>{
  const {prepareFeed,matchProfile}=await import('../_trade-service/matching.mjs');
  const records=[demand,supply,{...demand,id:'expired',deadlineAt:date(-1)},{...demand,id:'unverified',verifiedAt:undefined},
    {...demand,id:'wrong-market',country:'Canada'},{...demand,id:'EU-only',targetCountries:['European Union']},{...supply,id:'other-side',side:'demand'},
    {...demand,id:'generic',title:'Other industrial equipment',description:'machinery',keywords:['设备','machine']},{...supply,id:'invalid',url:'http://example.invalid'}];
  const parsed=prepareFeed(pack(records),now.valueOf());
  const matches=matchProfile(company,parsed.records);
  assert.deepEqual(matches.map(m=>[m.opportunity,m.direction]).sort(),[['d1','sell'],['s1','buy']]);
  assert.ok(matches[0].reasons.length>=2);
  assert.ok(matches.every(m=>m.checks.length===2));
  assert.ok(!matchProfile({...company,buyMarkets:'日本',sellMarkets:'香港'},parsed.records).length);
  const coil={...demand,title:'Pre-painted galvanized steel coil (PPGI) required',description:'Steel for fencing',keywords:['镀锌钢卷']};
  for(const sells of ['彩涂镀锌钢卷','PPGI','预涂镀锌钢卷']) {
    assert.equal(matchProfile({...company,sells},prepareFeed(pack([coil]),now.valueOf()).records).length,1);
    assert.equal(matchProfile({...company,sells},prepareFeed(pack([{...coil,targetRegion:'Europe'}]),now.valueOf()).records).length,0);
  }
  const translated={...demand,id:'mt',title:'Other product',description:'Commodity for delivery',keywords:[],titleZh:'高温热泵'};
  const translatedMatch=matchProfile({...company,sells:'高温热泵'},prepareFeed(pack([translated]),now.valueOf()).records);
  assert.equal(translatedMatch[0].title,'Other product');
  assert.match(translatedMatch[0].reasons.at(-1),/机器翻译/);
  assert.equal(prepareFeed(pack([{...demand,url:'https://een.ec.europa.eu.other.example/partnering-opportunities/d1'}]),now.valueOf()).records.length,0);
  assert.throws(()=>prepareFeed({...pack(),updated:date(-10)},now.valueOf()));
  assert.throws(()=>prepareFeed({...pack(),sources:[{source:'EEN Business Request',status:'error'}]},now.valueOf()));
  assert.equal(prepareFeed(pack([{...demand,verifiedAt:date(-4)}]),now.valueOf()).records.length,0);
  assert.equal(matchProfile({...company,homeCountry:''},prepareFeed(pack([{...demand,targetCountries:['China']}]),now.valueOf()).records).length,0);
});
test('公开档案仅可提交，凭据不允许提权，重试一致且同钥变更会冲突',async()=>{
  const worker=(await import('../_trade-service/worker.mjs')).default;
  const {db,env}=context();
  const key=crypto.randomUUID(),data={...company,key};
  const send=body=>worker.fetch(publicReq(body),env);
  assert.equal((await send({...data,consent:false})).status,400);
  assert.equal((await send({...data,isDemo:true})).status,400);
  assert.equal((await send({...data,sells:'',buys:''})).status,400);
  assert.equal((await worker.fetch(new Request(url+'/team/profiles'),env)).status,401);
  assert.equal((await worker.fetch(new Request(url+'/v1/profiles',{headers:{Origin:'https://openflowone.hk'}}),env)).status,405);
  const receipt=await (await send(data)).json();
  assert.match(receipt.reference,/^OF-P-[A-F0-9]{16}$/);
  assert.deepEqual(await(await send(data)).json(),receipt);
  assert.equal((await send({...data,sells:'不同'})).status,409);
  const list=await(await worker.fetch(privateReq('profiles'),env)).json();
  assert.equal(list.items.length,1);
  assert.equal(list.items[0].isDemo,false);
  assert.equal(list.items[0].active,true);
  assert.equal(list.items[0].retry_key,undefined);
  const demo=await(await worker.fetch(privateReq('profiles','POST',{...company,key:crypto.randomUUID(),isDemo:true}),env)).json();
  assert.match(demo.reference,/^OF-P-/);
  db.close();
});
test('每日快照同时提供买卖、保留人工选择、排除消失的机会，失败后读取上轮新鲜快照',async()=>{
  const worker=(await import('../_trade-service/worker.mjs')).default;
  const {runMatches}=await import('../_trade-service/profiles.mjs');
  const {db,env}=context();
  const request=(p,m,b)=>worker.fetch(privateReq(p,m,b),env);
  const profile=(await (await request('profiles','POST',{...company,key:crypto.randomUUID(),isDemo:true})).json()).reference;
  const run=records=>runMatches(env,fetchFeed(records));
  const fetchRows=async()=>await(await request('matches?profile='+profile)).json();
  let first=await run([demand,supply]);
  assert.equal(first.status,'success');assert.equal(first.profiles,1);assert.equal(first.matches,2);assert.equal(first.records,2);
  let rows=(await fetchRows()).items;
  const sell=rows.find(x=>x.direction==='sell'),buy=rows.find(x=>x.direction==='buy');
  const choose=()=>request('matches/'+sell.id,'PATCH',{status:'dismissed',revision:sell.revision});
  assert.equal((await choose()).status,200);
  assert.equal((await choose()).status,409);
  await run([demand,supply]);
  rows=(await fetchRows()).items;
  assert.deepEqual(rows.find(x=>x.id===sell.id).status,'dismissed');
  await run([supply]);
  assert.deepEqual((await fetchRows()).items.map(x=>x.id),[buy.id]);
  const broken=await runMatches(env,async()=>{throw new Error('offline');});
  assert.equal(broken.status,'failed');
  const fallback=await fetchRows();
  assert.equal(fallback.lastRun.status,'failed');
  assert.equal(fallback.items[0].id,buy.id);
  await run([supply,demand]);
  assert.equal((await fetchRows()).items.find(x=>x.id===sell.id).status,'dismissed');
  db.prepare('UPDATE matching_results SET expires_at=?').run(date(-1));
  assert.equal((await fetchRows()).items.length,0);
  assert.equal((await request('matches/'+buy.id,'PATCH',{status:'following',revision:1})).status,409);
  await run([supply,demand]);
  assert.equal((await request('matches/'+buy.id,'PATCH',{status:'following',revision:1})).status,200);
  const tracked=async()=>await(await request('matches?view=following&profile='+profile)).json();
  assert.equal((await tracked()).items[0].availability,'current');
  await run([demand]);
  assert.ok(!(await fetchRows()).items.find(i=>i.id===buy.id));
  assert.equal((await tracked()).items[0].availability,'review');
  // Older daily snapshots may be collected while a manually followed item remains retrievable.
  db.exec("DELETE FROM match_runs WHERE id<(SELECT max(id) FROM match_runs)");
  assert.equal((await tracked()).items[0].url,buy.url);
  assert.equal((await request('matches/'+buy.id,'PATCH',{status:'dismissed',revision:2})).status,200);
  assert.equal((await tracked()).items.length,0);
  const update=()=>request('profiles/'+profile,'PATCH',{...company,active:false,revision:1});
  assert.equal((await update()).status,200);
  assert.equal((await update()).status,409);
  assert.equal((await fetchRows()).items.length,0);
  db.prepare('DELETE FROM trade_profiles').run();
  assert.equal(db.prepare('SELECT count(*) n FROM match_choices').get().n,0);
  assert.equal(db.prepare('SELECT count(*) n FROM matching_results').get().n,0);
  db.close();
});
