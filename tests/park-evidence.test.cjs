const test = require('node:test');
const assert = require('node:assert/strict');
const library = require('../park-evidence.js');
const scope = {park:'云桥园',period:'2026 Q4'};
const standardKey = 'openflowone.park-standard.004.2026.draft.v1';
function storage() {
  const map=new Map();
  return {get length(){return map.size;},key:i=>[...map.keys()][i]??null,getItem:key=>map.get(key)??null,
    setItem:(key,value)=>map.set(key,value), map};
}

test('共用证据按园区、期间和内容识别，重复登记沿用编号，修订可追溯',()=>{
  const store=storage(), raw={source:' 水表 E-19 ',observation:'3 万立方米'};
  const first=library.add(scope,raw,store);
  assert.equal(first.title,'水表 E-19');
  assert.deepEqual(library.add({park:' 云桥园 ',period:'2026 Q4 '},raw,store),first);
  const revised=library.add(scope,{...raw,observation:'4 万立方米'},store);
  assert.notEqual(first.id,revised.id);
  assert.equal(library.list(scope,store).length,2);
  assert.deepEqual(library.get(scope,first.id,store),first);
  for(const other of [{...scope,park:'云桥'}, {...scope,period:'2025 Q4'}, {park:'云桥园,2026',period:'Q4'}]) {
    assert.equal(library.get(other,first.id,store),null);
    assert.deepEqual(library.list(other,store),[]);
    assert.notEqual(library.add(other,raw,store).id,first.id);
  }
  assert.throws(()=>library.add({park:'',period:'xx'},raw,store),/园区名称/);
  assert.throws(()=>library.add(scope,{source:' '},store),/证据出处/);
  assert.deepEqual(library.list({park:'',period:'x'},store),[]);
});

test('旧自评来源仅在匹配范围纳入，并跨模块重复读取和更换草稿后保留',()=>{
  const store=storage(), old={project:scope.park,period:scope.period,rubric:'v1',rows:{G1:{source:'水表 X',observation:'12 吨'},G2:{source:' 水表 X ',observation:'12 吨'},G3:{source:''},G35:{source:'年报 Z'},G36:{source:'无效指标'}}};
  store.setItem(standardKey,JSON.stringify(old));
  assert.equal(library.list({...scope,park:'其他园'},store).length,0);
  const list=library.list(scope,store);
  assert.deepEqual(list.map(r=>r.source).sort(),['年报 Z','水表 X'].sort());
  assert.deepEqual(library.list(scope,store),list);
  assert.deepEqual(JSON.parse(store.getItem(standardKey)),old);
  store.setItem(standardKey,JSON.stringify({...old,project:'其他园',evidenceVersion:1}));
  assert.deepEqual(library.list(scope,store),list);
  assert.deepEqual(library.list({...scope,park:'其他园'},store),[]);
  store.setItem(standardKey,'{');
  assert.deepEqual(library.list(scope,store),list);
});

test('存储故障可见且不会覆盖已有证据',()=>{
  const store=storage();
  const row=library.add(scope,{title:'仪表',source:'e-1'},store);
  store.setItem([...store.map.keys()][0],'null');
  assert.throws(()=>library.get(scope,row.id,store),/无法读取/);
  assert.throws(()=>library.add(scope,{title:'仪表',source:'e-1'},store),/无法读取/);
  store.setItem=()=>{throw new Error('quota');};
  assert.throws(()=>library.add(scope,{source:'e-2'},store),/未能保存/);
});
