const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto').webcrypto;
const {createAPI}=require('../park-backup/archive');
const library=require('../park-evidence');
const eco=require('../eco-park/engine');
const criteria=require('../eco-park/criteria');
const upgrade=require('../park-upgrade/core');

class Store {
  records=new Map();
  get length(){return this.records.size;}
  key(n){return [...this.records.keys()][n]??null;}
  getItem(k){return this.records.get(k)??null;}
  setItem(k,v){if(this.reject?.(k))throw Error('存储已满');this.records.set(k,String(v));}
  removeItem(k){this.records.delete(k);}
}
function device(){
  const localStorage=new Store(),sessionStorage=new Store();
  return {localStorage,sessionStorage,api:createAPI({localStorage,sessionStorage,crypto})};
}
const scope={park:'模拟园区 [甲] "设施":',period:'2026年第4季度'}, other={...scope,period:'2027年第1季度'};
const group=s=>JSON.stringify([s.park,s.period]);
const std=s=>'openflowone.park-standard.scoped.v1:'+group(s);
const ecoKey=s=>'openflowone.eco-park.draft.v1:'+group(s);
const leg='openflowone.park-standard.004.2026.draft.v1';
const write=(store,k,v)=>store.setItem(k,JSON.stringify(v));
const snapshot=d=>[d.localStorage,d.sessionStorage].map(s=>[...s.records].sort(([a],[b])=>a.localeCompare(b)));

function seed(d,s=scope){
  const {localStorage:l,sessionStorage:h}=d;
  const evidence=library.add(s,{source:'机房台账 第7页',observation:'工单5小时',title:'模拟验收'},l);
  const base={project:s.park,period:s.period,rubric:'模拟口径',rows:{G1:{score:'80'}},evidenceVersion:1};
  write(l,std(s),base);
  const writer=crypto.randomUUID();
  write(l,std(s)+':tab:'+writer,{'G1.record':{value:{source:evidence.source,observation:evidence.observation,evidenceId:evidence.id},revision:1}});
  write(h,std(s)+':recovery',{conflicts:[],unsaved:[['G1.basis',{value:'正在复核',revision:0}]]});
  const row={selected:true,current:'full',target:'full',opportunity:'人工复核',baseline:'6小时',goal:'4小时',owner:'王工',due:'2026-12-31',evidenceIds:[evidence.id]};
  const p=eco.createProject(s);p.rows.C37={...row};
  const t=eco.makeTask(p,criteria.find(c=>c.id==='C37')).task;
  const review={actual:'中位值5小时',reviewer:'陈工',status:'in_progress',date:'2026-12-06',evidenceIds:[evidence.id]};
  eco.reviewTask(t,review);write(l,ecoKey(s),p);
  write(h,'openflowone.eco-park.review-input.v1:'+JSON.stringify([ecoKey(s),t.id,t.createdAt]),{actual:'第二次复评草稿'});
  const scene=upgrade.createScene('工单流转');scene.rows.D2={...row};scene.standards=['G1'];
  const task=upgrade.makeTask(scene,upgrade.checkpoints[1]).task;upgrade.reviewTask(task,review);
  write(l,'openflowone.park-upgrade.scene.v1:'+group(s)+':'+scene.id,scene);
  write(h,'openflowone.park-upgrade.form.v1:'+JSON.stringify([s.park,s.period,scene.id,'evidence','']),{title:'待登记的台账'});
  return {scene,evidence,writer};
}

test('单个园区期间迁移后评估、共用证据、两类任务和待提交输入均可在原引擎使用',async()=>{
  const a=device(),b=device();
  seed(a);seed(a,other);a.localStorage.setItem('login','unrelated-secret');
  b.localStorage.setItem('site-theme','other-value');
  assert.deepEqual(a.api.listScopes(),[scope,other]);
  const pack=await a.api.create(scope), json=JSON.stringify(pack);
  assert.ok(!json.includes('unrelated-secret') && !json.includes(other.period));
  const parsed=await b.api.parse(json);
  assert.deepEqual(b.api.inspect(parsed).counts,{standardRows:1,evidence:1,scenes:1,ecoRows:1,tasks:2,reviews:2,pending:3});
  assert.equal(b.api.inspect(parsed).status,'new');
  assert.equal((await b.api.restore(parsed)).status,'restored');
  const recovered=await b.api.create(scope);
  assert.deepEqual(recovered.data,pack.data);
  assert.deepEqual(eco.summarize(criteria,pack.data.eco.rows,'current',pack.data.evidence),eco.summarize(criteria,recovered.data.eco.rows,'current',recovered.data.evidence));
  assert.equal(upgrade.report(scope,recovered.data.scenes[0],recovered.data.evidence),upgrade.report(scope,pack.data.scenes[0],pack.data.evidence));
  assert.equal(library.list(scope,b.localStorage)[0].source,'机房台账 第7页');
  const before=snapshot(b);
  assert.equal((await b.api.restore(pack)).status,'identical');assert.deepEqual(snapshot(b),before);
});

test('已有同期间差异须用实际安全副本授权，变更后旧授权失效，其他期间照常保留',async()=>{
  const a=device(),b=device();seed(a);
  const first=await a.api.create(scope);
  await b.api.restore(first);seed(b,other);
  const excluded=await b.api.create(other);
  const changedEco=JSON.parse(a.localStorage.getItem(ecoKey(scope)));changedEco.scope='新边界';write(a.localStorage,ecoKey(scope),changedEco);
  const incoming=await a.api.create(scope), safety=await b.api.create(scope);
  assert.equal(b.api.inspect(incoming).status,'conflict');
  await assert.rejects(b.api.restore(incoming),/差异/);
  const change=JSON.parse(b.localStorage.getItem(std(scope)));change.rubric='本机刚修改';write(b.localStorage,std(scope),change);
  const before=snapshot(b);
  await assert.rejects(b.api.restore(incoming,{replace:safety}),/差异/);
  await assert.rejects(b.api.restore(incoming,{replace:excluded}),/差异/);
  assert.deepEqual(snapshot(b),before);
  const newSafety=await b.api.create(scope);
  assert.equal((await b.api.restore(incoming,{replace:newSafety})).status,'restored');
  assert.deepEqual((await b.api.create(scope)).data,incoming.data);
  assert.deepEqual((await b.api.create(other)).data,excluded.data);
});

test('坏文件、伪造版本、越界的存储数据和属性均不会导入',async()=>{
  const a=device(),b=device();seed(a);
  const good=await a.api.create(scope);
  const raw=JSON.stringify(good);
  await assert.rejects(b.api.parse(raw.replace('机房台账','不明台账')),/完整性/);
  for(const change of [
    x=>x.version++, x=>{x.scope.park+='/其他';},x=>{x.data.scenes[0].tasks[0].criterionId='其他';},
    x=>{x.data.eco.rows.C999={};},x=>{x.data.storage={'login':'日常业务'};},
    x=>{x.data.eco.rows.C37.evidenceIds=['x'];},
    x=>Object.defineProperty(x.data.standard.base.rows,'__proto__',{value:{},enumerable:true})
  ]){
    const input=JSON.parse(raw);change(input);
    await assert.rejects(b.api.restore(input),/校验失败/);
    assert.deepEqual(b.api.listScopes(),[]);
  }
});

test('存储失败撤回所有改变，显式替换前的资料可以原样再备份',async()=>{
  const a=device(),b=device();seed(a);
  const input=await a.api.create(scope);
  seed(b);const safety=await b.api.create(scope),before=snapshot(b);
  // The replacement first deletes old scoped keys, then this storage failure occurs while allocating a new scene.
  const failingId=input.data.scenes[0].id;b.localStorage.reject=k=>k.endsWith(failingId);
  await assert.rejects(b.api.restore(input,{replace:safety}),/已撤回/);
  assert.deepEqual(snapshot(b),before);
  assert.deepEqual((await b.api.create(scope)).data,safety.data);
  delete b.localStorage.reject;assert.equal((await b.api.restore(input,{replace:safety})).status,'restored');
});

test('老版单草稿可以只读迁移，重建共享凭证并在另一台设备继续团标自评',async()=>{
  const a=device(),b=device(), row={score:'70',source:'原台账 p3',observation:'6小时'};
  write(a.localStorage,leg,{project:scope.park,period:scope.period,rubric:'原量表',rows:{G1:row}});
  const before=snapshot(a);
  assert.deepEqual(a.api.listScopes(),[scope]);
  const pack=await a.api.create(scope);
  assert.deepEqual(snapshot(a),before);
  assert.equal(pack.data.standard.base.rows.G1.evidenceId,pack.data.evidence[0].id);
  assert.equal(pack.data.standard.base.evidenceVersion,1);
  write(b.localStorage,leg,{project:other.park,period:other.period,rows:{},rubric:''});
  const otherLegacy=b.localStorage.getItem(leg);
  await b.api.restore(pack);assert.equal(b.localStorage.getItem(leg),otherLegacy);
  assert.equal(library.list(scope,b.localStorage)[0].source,row.source);
  assert.deepEqual((await b.api.create(scope)).data,pack.data);
});

test('全部 51 项生态指标以及35个团标指标均可备份',async()=>{
  const d=device();
  const p=eco.createProject(scope);
  for(const c of criteria)p.rows[c.id]={current:'pending',target:'full'};
  write(d.localStorage,ecoKey(scope),p);
  const rows=Object.fromEntries(Array.from({length:35},(_,i)=>['G'+(i+1),{score:String(i)}]));
  write(d.localStorage,std(scope),{project:scope.park,period:scope.period,rows,rubric:''});
  const pack=await d.api.create(scope);
  assert.equal(d.api.inspect(pack).counts.ecoRows,51);assert.equal(d.api.inspect(pack).counts.standardRows,35);
});

test('同版本作者冲突随档保留，清空后的字段不计为已填指标',async()=>{
  const a=device(),b=device();seed(a);
  const fields={'G1.score':{value:null,revision:2},'G1.record':{value:null,revision:3}};
  write(a.localStorage,std(scope)+':tab:'+crypto.randomUUID(),{...fields,rubric:{value:'口径甲',revision:2}});
  write(a.localStorage,std(scope)+':tab:'+crypto.randomUUID(),{rubric:{value:'口径乙',revision:2}});
  const bundle=await a.api.create(scope);
  assert.equal(a.api.inspect(bundle).counts.standardRows,0);
  assert.match(a.api.inspect(bundle).warnings.join(''),/不同修订/);
  await b.api.restore(bundle);
  assert.deepEqual((await b.api.create(scope)).data.standard,bundle.data.standard);
});

test('损坏本机记录应中止预览与恢复',async()=>{
  const a=device(),b=device();seed(a);
  const bundle=await a.api.create(scope);
  b.localStorage.setItem(ecoKey(scope),'null');
  assert.throws(()=>b.api.inspect(bundle),/结构不完整/);
  await assert.rejects(b.api.restore(bundle),/结构不完整/);
  assert.equal(b.localStorage.getItem(ecoKey(scope)),'null');
});
