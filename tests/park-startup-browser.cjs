const { chromium }=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict');
const base=process.env.BASE_URL || 'http://127.0.0.1:8765';
const park='临川园（加载演练）', period='2026 年第三季度（模拟）';
const modules=[
  {route:'park-upgrade',form:'up-scope-form',keys:['up-park','up-period'],submit:'up-load',links:'data-transfer'},
  {route:'eco-park',form:'context-form',keys:['park-name','park-period','park-scope'],submit:'save-context',links:'data-scope-link'}
];

async function testStartup(browser,spec) {
  const ctx=await browser.newContext();
  try {
    const page=await ctx.newPage(),path='/'+spec.route+'/';
    let release,requested;
    const gate=new Promise(resolve=>{release=resolve;});
    const requestStarted=new Promise(resolve=>{requested=resolve;});
    await ctx.route('**'+path+'app.js',async route=>{
      requested();await gate;return route.continue();
    });
    await page.goto(new URL(path,base).href,{waitUntil:'commit'});
    await requestStarted;
    const form=page.locator('#'+spec.form);
    try {
      await form.waitFor();
      assert.equal(await form.getAttribute('aria-busy'),'true');
      for(const key of [...spec.keys,spec.submit])assert.ok(await page.locator('#'+key).isDisabled(),key);
      assert.equal(await page.locator('['+spec.links+']:not([inert])').count(),0);
    } finally {release();}
    await page.locator('#'+spec.form+':not([aria-busy])').waitFor();
    const values=[park,period,'南区设备机房'];
    for(const [i,key] of spec.keys.entries())await page.locator('#'+key).fill(values[i]);
    await page.locator('#'+spec.keys.at(-1)).press('Enter');
    assert.equal(new URL(page.url()).search,'');
    const target=page.locator('['+spec.links+'][href="/park-standard/#assessment"]:visible').first();
    assert.equal(await target.getAttribute('inert'),null);
    await target.click();
    assert.equal(await page.locator('#assessment-project').inputValue(),park);
    assert.equal(await page.locator('#assessment-period').inputValue(),period);
    console.log(spec.route+' · 脚本稍后载入、键盘提交、返回正确档案通过');
  } finally {await ctx.close();}
}
(async()=>{
  const browser=await chromium.launch({headless:true,...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{})});
  try {for(const spec of modules)await testStartup(browser,spec);}
  finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
