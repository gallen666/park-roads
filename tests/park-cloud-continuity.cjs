// Guest adoption, concurrent writers and interrupted network on the signed-in workbench.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const site = process.env.BASE_URL || 'http://127.0.0.1:56321';
const url = path => new URL(path,site).href;
const park = '嘉禾示范园（本机接续演练）', period = '2026年第三季度';
const username = 'parkcheck' + crypto.randomBytes(8).toString('hex');
const password = crypto.randomBytes(32).toString('base64url');
const score = p => p.frameLocator('#cloud-editor').locator('#G1-score');
const state = (p,value) => p.locator('#cloud-status[data-state="'+value+'"]').waitFor({timeout:30000});
async function signIn(page,create) {
  await page.goto(url('/park-cloud/'));
  await page.locator('#cloud-username').fill(username);
  await page.locator('#cloud-password').fill(password);
  await page.locator(create?'#cloud-register':'#cloud-login').click();
  await page.locator('#cloud-dashboard').waitFor();
}
const listed = p => p.locator('#cloud-list button').filter({hasText:park});
async function start() {
  const browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE});
  const original=await browser.newContext(), other=await browser.newContext();
  original.setDefaultTimeout(60000);other.setDefaultTimeout(60000);
  const a=await original.newPage(), b=await other.newPage();
  let registered=false;
  try {
    await a.goto(url('/park-standard/#assessment'));
    await a.locator('#assessment-project').fill(park);
    await a.locator('#assessment-period').fill(period);
    if(await a.locator('#assessment-open').isVisible())await a.locator('#assessment-open').click();
    await a.locator('#G1-score').fill('83');
    await a.locator('#G1-source').fill('虚构月报 12 页');
    await a.locator('#G1-basis').fill('每次核查一分');
    const guest=await a.evaluate(()=>Object.entries(localStorage));
    await signIn(a,true);registered=true;
    await a.locator('#cloud-list').getByText('尚无云端档案',{exact:false}).waitFor();
    await a.locator('#cloud-adopt summary').click();
    await a.locator('#cloud-adopt-scope').selectOption({label:park+' · '+period});
    await a.locator('#cloud-adopt-submit').click();
    await listed(a).waitFor();
    assert.deepEqual(await a.evaluate(()=>Object.entries(localStorage)),guest);
    await listed(a).click();assert.equal(await score(a).inputValue(),'83');
    assert.equal(await a.frameLocator('#cloud-editor').locator('#G1-source').inputValue(),'虚构月报 12 页');
    await signIn(b,false);await listed(b).click();assert.equal(await score(b).inputValue(),'83');
    await other.setOffline(true);
    await score(b).fill('85');await state(b,'error');
    await other.setOffline(false);await state(b,'saved');
    await score(a).fill('87');await state(a,'conflict');
    assert.equal(await score(a).inputValue(),'87');
    a.once('dialog', dialog=>dialog.accept());
    await a.locator('#cloud-latest').click({noWaitAfter:true});
    await a.waitForFunction(()=>document.querySelector('#cloud-editor')?.contentDocument?.querySelector('#G1-score')?.value==='85');
    await a.locator('#cloud-back').click();
    await a.locator('#cloud-adopt summary').click();
    await a.locator('#cloud-adopt-scope').selectOption({label:park+' · '+period});
    await a.locator('#cloud-adopt-submit').click();
    await a.locator('#cloud-adopt').getByText('账号中已存在这个园区及期间。',{exact:false}).waitFor();
    await listed(a).click();assert.equal(await score(a).inputValue(),'85');
    await a.locator('#cloud-logout').click();
    await a.locator('#cloud-auth').waitFor();
    await a.goto(url('/park-standard/#assessment'));
    assert.equal(await a.locator('#G1-score').inputValue(),'83');
    console.log('PASS 访客原稿保留，免文件转存成功；断网后保存自动恢复；两处编辑冲突未覆盖；重复转存未覆盖。');
  } finally {
    try {
      if(registered) {
        await other.setOffline(false);
        const c=await original.newPage();await c.goto(url('/park-cloud/'));
        const code=await c.evaluate(async({username,password})=>{
          const base=window.ParkCloudConfig.origin;
          const auth=await fetch(base+'/v1/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password})});
          if(!auth.ok)return auth.status;
          const {token}=await auth.json();
          const deleted=await fetch(base+'/v1/account',{method:'DELETE',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({password})});
          return deleted.status;
        },{username,password});
        assert.equal(code,200,'删除本次模拟账号失败');
      }
    } finally {await browser.close();}
  }
}
start().catch(error=>{console.error(String(error.stack||error).replaceAll(password,'[redacted]'));process.exitCode=1;});
