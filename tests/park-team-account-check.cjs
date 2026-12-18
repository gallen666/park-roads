const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');

async function verifyAccountLifecycle(browser,base,account) {
  const ctx=await browser.newContext(), p=await ctx.newPage();
  const who=account.username, original=account.password, altered=randomBytes(30).toString('base64url');
  const url=new URL('/account/',base).href;
  const field=(id,value)=>p.locator('#'+id).fill(value);
  const login=async password=>{
    await p.locator('[data-mode=login]').click();
    await field('name',who);await field('password',password);await p.locator('#submit').click();
    await p.locator('#profile:visible').waitFor();assert.equal(await p.locator('#account-name').innerText(),who);
  };
  try {
    await p.goto(url);await login(original);
    // Keep an independent live session in this sandbox to verify server-side revocation.
    const previous=await p.evaluate(()=>JSON.parse(sessionStorage.getItem('openflowone.park-cloud.session.v1')).token);
    await p.locator('#security summary').click();
    await p.locator('#operation').selectOption('password');
    await field('current',original);await field('new-password',altered);await field('new-confirm',altered);
    await p.locator('#security-submit').click();await p.locator('#code-box:visible').waitFor();
    account.password=altered;
    const code=await p.locator('#code').innerText();
    assert.match(code,/^[0-9a-f-]{55}$/);
    const status=await p.evaluate(async token=>(await fetch(window.ParkCloudConfig.origin+'/v1/me',{headers:{Authorization:'Bearer '+token}})).status,previous);
    assert.equal(status,401);
    await p.locator('#code-done').click();await p.locator('[data-mode=reset]').click();
    await field('name',who);await field('reset-code',code);await field('password',original);await field('confirm',original);await p.locator('#submit').click();
    await p.locator('#code-box:visible').waitFor();account.password=original;
    const nextCode=await p.locator('#code').innerText();assert.notEqual(nextCode,code);
    await p.locator('#code-done').click();await login(original);
    await p.locator('#enter').click();await p.locator('#cloud-dashboard:visible').waitFor();
    const sameUser=await p.locator('#cloud-account').innerText();assert.ok(sameUser.includes(who));
    return {passwordChanged:true,previousSessionRevoked:true,oneTimeCodeRotated:true,parkSessionReused:true};
  } finally {await ctx.close();}
}
module.exports={verifyAccountLifecycle};
