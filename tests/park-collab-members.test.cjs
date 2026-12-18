const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {database,service,bundle,credentials}=require('./park-cloud-fixture.cjs');

const primary={park:'青汐模拟园',period:'2026 Q4'};
const earlier={...primary,period:'2026 Q3'};
const confidential={park:'独立备用园',period:'2026 Q4'};
const lookup=(scope,spaceId)=>'archive?'+new URLSearchParams({...scope,...spaceId&&{spaceId}});
async function team() {
  const db=database(),api=service(db);
  const a=(await api('register','POST',credentials('发起人_Alpha'))).data;
  const b=(await api('register','POST',credentials('同事_Beta'))).data;
  const save=(token,b,revision,spaceId)=>api('archive','PUT',{bundle:b,revision,spaceId},token);
  const create=await save(a.token,await bundle(primary),0);
  assert.equal(create.status,200);
  const {spaceId}=create.data;
  const issue=role=>api('invitations','POST',{spaceId,username:b.user.username.toLowerCase(),role},a.token);
  const accept=(token,by=b)=>api('invitations/accept','POST',{token},by.token);
  const role=role=>api('members','PUT',{spaceId,userId:b.user.id,role},a.token);
  const drop=()=>api('members','DELETE',{spaceId,userId:b.user.id},a.token);
  const list=t=>api('archives?collab=1','GET',undefined,t);
  return {db,api,a,b,save,spaceId,issue,accept,role,drop,list};
}

test('旧档案迁移后，同园不同期间沿用一个园区标识，两个账号的同名园区分别保留',()=>{
  const db=new DatabaseSync(':memory:');
  try{
    const dir=path.join(__dirname,'../_park-cloud/migrations');
    db.exec(fs.readFileSync(path.join(dir,'0001_park_cloud.sql'),'utf8'));
    const account=db.prepare('INSERT INTO park_accounts VALUES(?,?,?,?,?,?)');
    for(const id of ['A','B'])account.run(id,id,id,'salt','verifier',1);
    const insert=db.prepare('INSERT INTO park_archives VALUES(?,?,?,?,?,?,?,?)');
    for(const [owner,p] of [['A',primary],['A',earlier],['B',primary]])insert.run(owner,p.park,p.period,4,'time','write','hash',97);
    db.exec(fs.readFileSync(path.join(dir,'0002_park_members.sql'),'utf8'));
    assert.equal(db.prepare('SELECT count(*) n FROM park_spaces').get().n,2);
    const ids=db.prepare('SELECT owner,id FROM park_spaces ORDER BY owner').all();
    assert.match(ids[0].id,/^[a-f0-9]{32}$/);assert.notEqual(ids[0].id,ids[1].id);
    insert.run('A',primary.park,'2027 Q1',1,'time','write','hash',20);
    assert.equal(db.prepare('SELECT id FROM park_spaces WHERE owner=?').get('A').id,ids[0].id);
    assert.equal(db.prepare('SELECT count(*) n FROM park_archives').get().n,4);
  } finally {db.close();}
});

test('定向邀约可在注册前签发，替换、撤回、超时及重复使用均不能建立成员身份',async()=>{
  const {db,api,a,b,spaceId,issue,accept}=await team();
  try{
    const old=await issue('editor'), next=await issue('viewer');
    assert.equal(old.status,200);assert.notEqual(old.data.token,next.data.token);
    assert.equal((await accept(old.data.token)).status,404);
    assert.equal((await accept(next.data.token,a)).status,404);
    assert.equal((await api('invitations','DELETE',{spaceId,inviteId:next.data.inviteId},a.token)).status,200);
    assert.equal((await accept(next.data.token)).status,404);
    const expired=await issue('editor');
    db.sqlite.prepare('UPDATE park_invitations SET expires_at=0 WHERE id=?').run(expired.data.inviteId);
    assert.equal((await accept(expired.data.token)).status,404);
    const good=await issue('viewer');
    assert.equal((await accept(good.data.token)).data.role,'viewer');
    assert.equal((await accept(good.data.token)).status,404);
    assert.equal((await issue('editor')).status,409);
    const invitation=await api('invitations','POST',{spaceId,username:'新同事Gamma',role:'editor'},a.token);
    const c=(await api('register','POST',credentials('新同事GAMMA'))).data;
    assert.equal((await accept(invitation.data.token,c)).data.role,'editor');
    assert.equal((await api('invitations','POST',{spaceId,username:'新同事Gamma',role:'admin'},b.token)).status,403);
    assert.equal((await api('invitations','POST',{spaceId,username:'其他同事',role:'admin'},a.token)).status,400);
    assert.equal((await api('members?spaceId='+spaceId,'GET',undefined,b.token)).status,403);
    const members=await api('members?spaceId='+spaceId,'GET',undefined,a.token);
    assert.equal(members.data.members.length,3);
    assert.equal(members.data.invitations.length,0);
  } finally {db.sqlite.close();}
});

test('按园区授予角色，换期沿用权限，匿名、其他园区和另一账号同名档案均保持独立',async()=>{
  const {db,api,a,b,spaceId,issue,accept,drop,role,save,list}=await team();
  try{
    const first=await bundle(primary,'同事写入的内容'), second=await bundle(earlier,'前期记录');
    const priv=await save(a.token,await bundle(confidential,'私有记录'),0);
    const twin=await save(b.token,await bundle(primary,'同名但独立'),0);
    assert.notEqual(twin.data.spaceId,spaceId);
    assert.equal((await api(lookup(primary,spaceId),'GET',undefined,b.token)).status,404);
    const invite=await issue('editor');await accept(invite.data.token);
    const rows=(await list(b.token)).data.archives;
    assert.equal(rows.length,2);
    assert.deepEqual(new Set(rows.map(r=>r.role)),new Set(['editor','admin']));
    assert.equal((await api('archives','GET',undefined,b.token)).data.archives.length,1);
    assert.equal((await api(lookup(confidential,priv.data.spaceId),'GET',undefined,b.token)).status,404);
    assert.equal((await api(lookup(confidential,spaceId),'GET',undefined,b.token)).status,404);
    assert.equal((await api('audit?spaceId='+priv.data.spaceId+'&period=2026%20Q4','GET',undefined,b.token)).status,404);
    assert.equal((await save(b.token,first,1,spaceId)).status,200);
    assert.equal((await save(b.token,second,0,spaceId)).data.role,'editor');
    assert.equal((await api(lookup(primary),'GET',undefined,a.token)).data.bundle.sha256,first.sha256);
    assert.notEqual((await api(lookup(primary),'GET',undefined,b.token)).data.bundle.sha256,first.sha256);
    assert.equal((await api('account','DELETE',{password:credentials('').password},a.token)).status,409);
    assert.equal((await role('viewer')).status,200);
    assert.equal((await api(lookup(earlier,spaceId),'GET',undefined,b.token)).data.role,'viewer');
    assert.equal((await save(b.token,first,2,spaceId)).status,403);
    assert.equal((await save(b.token,second,0,spaceId)).status,403);
    assert.equal((await api('members','PUT',{spaceId,userId:a.user.id,role:'editor'},b.token)).status,403);
    assert.equal((await drop()).status,200);
    assert.equal((await api(lookup(primary,spaceId),'GET',undefined,b.token)).status,404);
    assert.equal((await list(b.token)).data.archives.length,1);
    assert.equal((await api('account','DELETE',{password:credentials('').password},a.token)).status,200);
    assert.equal((await api(lookup(primary,twin.data.spaceId),'GET',undefined,b.token)).status,200);
  }finally{db.sqlite.close();}
});

test('服务端在真正写入时复查权限，读完旧版本后被降级或移除也无法改变归档',async()=>{
  const {db,api,a,b,spaceId,issue,accept,role,save}=await team();
  try{
    await accept((await issue('editor')).data.token);
    const revised=await bundle(primary,'尝试更新');
    const originalBatch=db.batch.bind(db);
    function interleave(sql) {
      db.batch=stmts=>{
        db.batch=originalBatch;
        db.sqlite.prepare(sql).run(spaceId,b.user.id);
        return originalBatch(stmts);
      };
    }
    interleave("UPDATE park_members SET role='viewer' WHERE space_id=? AND user_id=?");
    assert.equal((await save(b.token,revised,1,spaceId)).status,403);
    await role('editor');
    interleave('DELETE FROM park_members WHERE space_id=? AND user_id=?');
    assert.equal((await save(b.token,revised,1,spaceId)).status,404);
    const fallback=await api(lookup(primary),'GET',undefined,a.token);
    assert.equal(fallback.data.revision,1);assert.notEqual(fallback.data.bundle.sha256,revised.sha256);
  }finally{db.sqlite.close();}
});
