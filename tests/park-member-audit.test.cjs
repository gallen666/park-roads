const test = require('node:test');
const assert = require('node:assert/strict');
const {database, service, credentials} = require('./park-cloud-fixture.cjs');
const {createAPI} = require('../park-backup/archive');
const eco = require('../eco-park/engine');
const upgrade = require('../park-upgrade/core');

const scope = {park:'云审计模拟园',period:'Q4'};
const rawScope = JSON.stringify([scope.park,scope.period]);
const projectRow = {selected:true,opportunity:'复核抄表',baseline:'四天',goal:'一天',owner:'设备组',due:'2026-12-28',evidenceIds:[]};
const review = (actual,status='in_progress') => ({date:'2026-12-20',actual,status,reviewer:'现场手填的复核人',evidenceIds:[]});
function demo() {
  const project=eco.createProject(scope), scene=upgrade.createScene('派单');
  project.rows.C37={...projectRow}; scene.rows.D4={...projectRow};
  eco.makeTask(project,{id:'C37'});upgrade.makeTask(scene,{id:'D4'});
  return {project,scene};
}
async function archive({project,scene}) {
  const entries = [
    ['openflowone.eco-park.draft.v1:'+rawScope,JSON.stringify(project)],
    ['openflowone.park-upgrade.scene.v1:'+rawScope+':'+scene.id,JSON.stringify(scene)]
  ];
  const map=new Map(entries);
  const localStorage={length:map.size,key:i=>entries[i]?.[0],getItem:key=>map.get(key)??null};
  return createAPI({localStorage,sessionStorage:{length:0},crypto:globalThis.crypto}).create(scope);
}
async function register(api,username) {
  const response=await api('register','POST',credentials(username));
  assert.equal(response.status,201);return response.data;
}
const auditPath=(spaceId,extra={})=>'audit?'+new URLSearchParams({spaceId,period:scope.period,...extra});

test('审计按登录账号记名，区分同日两条复评，并随园区和期间权限读取',async()=>{
  const db=database(), api=service(db);
  try {
    const a=await register(api,'模拟园区负责人'), b=await register(api,'模拟协作填报员'), outsider=await register(api,'模拟其他园区');
    const seed=demo(), first=await archive(seed);
    const save=(who,body)=>api('archive','PUT',body,who.token);
    const created=await save(a,{revision:0,bundle:first});
    assert.equal(created.status,200);
    const [{spaceId}]=(await api('archives','GET',undefined,a.token)).data.archives;
    db.sqlite.prepare('INSERT INTO park_members(space_id,user_id,role,joined_at) VALUES(?,?,?,?)').run(spaceId,b.user.id,'editor',Date.now());
    const trail=async(user,options={})=>(await api(auditPath(spaceId,options),'GET',undefined,user.token));
    assert.deepEqual((await trail(a)).data.entries.map(e=>[e.kind,e.operation,e.actorName]).sort(),
      [['task','create',a.user.username],['task','create',a.user.username]]);
    const task=seed.project.tasks[0];
    eco.reviewTask(task,review('读数 47%'));eco.reviewTask(task,review('读数 48%'));
    const fromEditor={bundle:await archive(seed),revision:1,spaceId};
    assert.equal((await save(b,fromEditor)).status,200);
    assert.equal((await save(b,fromEditor)).status,200);
    const entries=(await trail(a,{module:'eco'})).data.entries;
    assert.equal(entries.length,4);
    const rows=entries.filter(e=>e.kind==='review').reverse();
    assert.deepEqual(rows.map(e=>[e.reviewNumber,e.reviewDate,e.actorId,e.actorName,e.operation]),
      [1,2].map(i=>[i,'2026-12-20',b.user.id,b.user.username,'create']));
    assert.ok(rows.every(e=>e.at && e.taskCreatedAt===task.createdAt && e.taskId===task.id));
    assert.deepEqual(entries.find(e=>e.kind==='task' && e.operation==='update').fields,['status']);
    const page1=(await trail(b,{limit:'1'})).data;
    const page2=(await trail(b,{limit:'1',before:String(page1.nextCursor)})).data;
    assert.ok(page2.entries[0].id < page1.entries[0].id);
    assert.equal((await trail(a,{throughRevision:'1',kind:'review'})).data.entries.length,0);
    assert.equal((await trail(a,{period:'另一期间'})).data.entries.length,0);
    assert.equal((await trail(a,{module:'upgrade',sceneId:seed.scene.id})).data.entries.length,1);
    assert.equal((await trail(outsider)).status,404);
    db.sqlite.prepare("UPDATE park_members SET role='viewer' WHERE user_id=?").run(b.user.id);
    assert.deepEqual((await trail(b,{module:'eco',taskId:task.id})).data.entries,entries);
    task.goal='一天半';
    assert.equal((await save(b,{spaceId,bundle:await archive(seed),revision:2})).status,403);
    assert.equal((await trail(a,{module:'eco'})).data.entries.length,4);
    const dropped=await api('account','DELETE',{password:credentials('').password},b.token);
    assert.equal(dropped.status,200);
    assert.equal((await trail(a,{kind:'review'})).data.entries[0].actorName,b.user.username);
    assert.throws(()=>db.sqlite.exec('UPDATE park_audit_events SET actor_name=actor_name'),/immutable/);
    assert.throws(()=>db.sqlite.exec('DELETE FROM park_audit_events'),/immutable/);
    assert.equal((await api('account','DELETE',{password:credentials('').password},a.token)).status,200);
    assert.equal(db.sqlite.prepare('SELECT COUNT(*) n FROM park_audit_events').get().n,0);
  } finally {db.sqlite.close();}
});

test('业务记录与审计在同一事务，旧版本、回滚和等内容重试不会生成额外操作',async()=>{
  const db=database(), api=service(db);
  try {
    const a=await register(api,'模拟复核负责人'), seed=demo();
    const put=(version,bundle)=>api('archive','PUT',{revision:version,bundle},a.token);
    const first=await archive(seed);assert.equal((await put(0,first)).status,200);
    const count=()=>db.sqlite.prepare('SELECT count(*) n FROM park_audit_events').get().n;
    const task=seed.project.tasks[0];task.goal='两小时';
    const updated=await archive(seed);
    db.sqlite.exec("CREATE TRIGGER fail_test BEFORE INSERT ON park_audit_events BEGIN SELECT RAISE(ABORT,'test interruption'); END");
    assert.equal((await put(1,updated)).status,503);
    const afterFailure=(await api('archive?'+new URLSearchParams(scope),'GET',undefined,a.token)).data;
    assert.equal(afterFailure.revision,1);assert.deepEqual(afterFailure.bundle,first);assert.equal(count(),2);
    db.sqlite.exec('DROP TRIGGER fail_test');
    assert.equal((await put(1,updated)).status,200);assert.equal((await put(1,updated)).status,200);
    assert.equal(count(),3);
    task.owner='不同责任组';assert.equal((await put(1,await archive(seed))).status,409);
    assert.equal(count(),3);
    task.owner='设备组';seed.project.scope='指标边界说明';assert.equal((await put(2,await archive(seed))).status,200);
    assert.equal(count(),3);
  } finally {db.sqlite.close();}
});

test('已有任务只登记其本次实际修改，复评删除与顺序变动区分，同指标重建保留两条任务实例',async()=>{
  const db=database(), api=service(db);
  try {
    const a=await register(api,'模拟资料管理员'), seed=demo();
    const task=seed.project.tasks[0];
    eco.reviewTask(task,review('四十七'));eco.reviewTask(task,review('四十八'));eco.reviewTask(task,review('五十'));
    // An archive saved before the audit migration has content but no audit rows.
    const initial=await archive(seed), text=JSON.stringify(initial);
    db.sqlite.prepare('INSERT INTO park_archives VALUES(?,?,?,?,?,?,?,?)').run(a.user.id,scope.park,scope.period,7,new Date().toISOString(),'old-write',initial.sha256,Buffer.byteLength(text));
    db.sqlite.prepare('INSERT INTO park_archive_parts VALUES(?,?,?,?,?)').run(a.user.id,scope.park,scope.period,0,text);
    const [{spaceId}]=(await api('archives','GET',undefined,a.token)).data.archives;
    const trail=async()=> (await api(auditPath(spaceId,{module:'eco'}),'GET',undefined,a.token)).data.entries;
    assert.deepEqual(await trail(),[]);
    task.reviews.splice(1,1);
    let next=await archive(seed);
    assert.equal((await api('archive','PUT',{bundle:next,revision:7},a.token)).status,200);
    const diffs=await trail();
    assert.equal(diffs.length,2);
    assert.deepEqual(diffs.find(e=>e.operation==='update').fields,['position']);
    assert.equal(diffs.find(e=>e.operation==='delete').reviewNumber,2);
    task.reviews[0].actual='补录观测';
    assert.equal((await api('archive','PUT',{bundle:await archive(seed),revision:8},a.token)).status,200);
    assert.deepEqual((await trail())[0].fields,['actual']);
    const previousCreation=task.createdAt;
    task.createdAt='2026-12-28T00:00:00.000Z';
    assert.equal((await api('archive','PUT',{bundle:await archive(seed),revision:9},a.token)).status,200);
    const recreated=(await trail()).filter(e=>e.revision===10 && e.kind==='task');
    assert.deepEqual(recreated.map(e=>[e.operation,e.taskCreatedAt]),[['create',task.createdAt],['delete',previousCreation]]);
  } finally {db.sqlite.close();}
});
