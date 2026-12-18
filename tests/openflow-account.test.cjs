const {test}=require('node:test');
const assert=require('node:assert/strict');
const {database,service}=require('./park-cloud-fixture.cjs');
test('统一注册与恢复码兼容原账号，更新密码吊销原会话，旧码只能使用一次',async()=>{
  const db=database(),call=service(db);
  try{
    const username='统一账号模拟',password='First-password-1234',newPassword='Second-password-2345';
    const created=await call('register','POST',{username,password,issueRecovery:true});
    assert.equal(created.status,201);assert.match(created.data.recoveryCode,/^[0-9a-f]{48}$/);
    const {token,recoveryCode,user}=created.data;
    const p=await call('account/profile','GET',undefined,token);assert.equal(p.data.user.id,user.id);assert.equal(p.data.recoveryEnabled,true);
    const stored=db.sqlite.prepare('SELECT recovery_digest FROM park_accounts').get().recovery_digest;
    assert.notEqual(stored,recoveryCode);
    const regen=await call('account/recovery','POST',{password},token);assert.equal(regen.status,200);
    assert.equal((await call('account/reset','POST',{username,recoveryCode,newPassword})).status,401);
    const reset=await call('account/reset','POST',{username,recoveryCode:regen.data.recoveryCode,newPassword});
    assert.equal(reset.status,200);assert.notEqual(reset.data.recoveryCode,regen.data.recoveryCode);
    assert.equal((await call('account/reset','POST',{username,recoveryCode:regen.data.recoveryCode,newPassword})).status,401);
    assert.equal((await call('me','GET',undefined,token)).status,401);
    assert.equal((await call('login','POST',{username,password})).status,401);
    const logged=await call('login','POST',{username,password:newPassword});assert.equal(logged.data.user.id,user.id);
    const change=await call('account/password','POST',{password:newPassword,newPassword:password},logged.data.token);
    assert.equal(change.status,200);assert.equal((await call('me','GET',undefined,logged.data.token)).status,401);
    const legacy=await call('register','POST',{username:'园区旧注册入口',password});
    assert.equal(legacy.data.recoveryCode,undefined);assert.equal((await call('account/profile','GET',undefined,legacy.data.token)).data.recoveryEnabled,false);
    assert.equal((await call('account/recovery','POST',{password},legacy.data.token)).status,200);
  }finally{db.sqlite.close();}
});
