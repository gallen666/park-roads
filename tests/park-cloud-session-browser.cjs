const assert = require('node:assert/strict');

// These checks reuse one of the two synthetic acceptance accounts before it is removed.
async function verifySessionBoundaries(browser, base, account) {
  const context=await browser.newContext({viewport:{width:390,height:810}});
  const page=await context.newPage(), other=await context.newPage();
  const route=new URL('/park-cloud/',base).href;
  const park='登录会话恢复演练园区',period='换机复核';
  const login=async tab=>{
    await tab.goto(route);
    await tab.locator('#cloud-username').fill(account.username);
    await tab.locator('#cloud-password').fill(account.password);
    await tab.locator('#cloud-login').click();
    await tab.locator('#cloud-dashboard:visible').waitFor();
  };
  const state=(tab,value)=>tab.locator('#cloud-status[data-state='+value+']').waitFor({timeout:25000});
  const select=async tab=>{
    await tab.locator('#cloud-list button').filter({hasText:park}).click();
    await tab.frameLocator('#cloud-editor').locator('#G1-score').waitFor();
  };
  try {
    await login(page);
    await page.locator('#cloud-park').fill(park);
    await page.locator('#cloud-period').fill(period);
    await page.locator('#cloud-create').click();
    const field=page.frameLocator('#cloud-editor').locator('#G1-score');
    await field.fill('71');await state(page,'saved');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await context.setOffline(true);
    await field.fill('73');await state(page,'error');
    // Exercise the same lifecycle event a browser fires when restoring from its back/forward cache.
    await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
    await page.locator('#cloud-lock-panel:visible').waitFor();
    assert.ok(await page.locator('#cloud-editor').isHidden());
    await context.setOffline(false);
    if(await page.locator('#cloud-lock-panel').isVisible())await page.locator('#cloud-unlock').click();
    await state(page,'saved');await page.locator('#cloud-editor:visible').waitFor();
    assert.equal(await field.inputValue(),'73');
    await login(other);
    const duplicatePromise=context.waitForEvent('page');
    await page.evaluate(url=>{window.open(url,'_blank');},route);
    const duplicate=await duplicatePromise;
    await duplicate.locator('#cloud-dashboard:visible').waitFor();
    await select(duplicate);
    assert.equal(await duplicate.frameLocator('#cloud-editor').locator('#G1-score').inputValue(),'73');
    const sessionId=tab=>tab.evaluate(()=>JSON.parse(sessionStorage.getItem('openflowone.park-cloud.session.v1')).id);
    assert.equal(await sessionId(page),await sessionId(duplicate));
    assert.notEqual(await sessionId(other),await sessionId(duplicate));
    await context.setOffline(true);
    await page.locator('#cloud-logout').click();
    await page.locator('#cloud-auth:visible').waitFor();
    await duplicate.locator('#cloud-auth:visible').waitFor();
    await page.waitForFunction(()=>document.getElementById('cloud-notice').textContent.includes('未能确认'));
    for(const tab of [page,duplicate]){
      assert.equal(await tab.locator('#cloud-editor').count(),0);
      assert.equal(await tab.evaluate(()=>sessionStorage.getItem('openflowone.park-cloud.session.v1')),null);
    }
    assert.ok(await other.locator('#cloud-dashboard').isVisible());
    await context.setOffline(false);
    await other.locator('#cloud-refresh').click();
    await select(other);
    assert.equal(await other.frameLocator('#cloud-editor').locator('#G1-score').inputValue(),'73');
    await other.locator('#cloud-logout').click();
    await other.locator('#cloud-auth:visible').waitFor();
    return {offlineLogout:true,duplicateCleared:true,independentSessionRetained:true,
      offlinePageRestoreLocked:true,unsavedInputRetained:true,mobileWidth:390};
  }finally{await context.close();}
}
module.exports={verifySessionBoundaries};
