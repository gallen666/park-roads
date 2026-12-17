const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {pathToFileURL} = require('node:url');

const base = new URL(process.env.BASE_URL || 'http://127.0.0.1:8765');
const site = new URL('/park-upgrade/',base).href;
const output = process.env.UPGRADE_QA_OUT || fs.mkdtempSync(path.join(os.tmpdir(),'upgrade-continuity-'));
const park='北栖运维园（模拟）', period='2026年第三季度', other='2026年第四季度';
const name='机房巡检（模拟）';
const source='模拟巡检台账 R-2026，第 17 页';
const actual='同口径实测 0.9 小时，机房温度正常（模拟）。';
const tab=(page,id)=>page.locator('[data-tab="'+id+'"]').click();
const review=(page,key)=>page.locator('[data-review="'+key+'"]');

async function selectScope(page,parkName,quarter) {
  await page.locator('#up-park').fill(parkName);
  await page.locator('#up-period').fill(quarter);
  await page.locator('#up-load').click();
}
async function createScene(page,title) {
  await page.locator('#up-name').fill(title);
  await page.locator('#up-add').click();
}
async function exportAndRead(page,browser,label) {
  const pending=page.waitForEvent('download');
  await page.locator('#up-export').click();
  const saved=await pending;
  fs.mkdirSync(output,{recursive:true});
  const filename=path.join(output,label+'_'+path.basename(saved.suggestedFilename()));
  await saved.saveAs(filename);
  const reader=await browser.newContext({offline:true,javaScriptEnabled:false});
  try {
    const file=await reader.newPage();
    await file.goto(pathToFileURL(filename).href);
    return await file.locator('body').innerText();
  } finally {await reader.close();}
}
async function createTask(page) {
  await tab(page,'capability');
  await page.locator('[data-row=opportunity]').fill('巡检时长复核（模拟）');
  await page.locator('[data-row=selected]').check();
  for(const [field,value] of Object.entries({owner:'模拟设备组',baseline:'1.1 小时',goal:'1 小时以内',due:'2026-12-31'})){
    await page.locator('[data-row="'+field+'"]').fill(value);
  }
  await page.locator('#up-generate').click();
}
(async()=>{
  const browser=await chromium.launch({headless:true,...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{})});
  try {
    const context=await browser.newContext({acceptDownloads:true,reducedMotion:'reduce'});
    const errors=[];
    context.on('page',p=>p.on('pageerror',err=>errors.push(err.message)));
    const page=await context.newPage();await page.goto(site);
    await selectScope(page,park,period);await createScene(page,name);
    await tab(page,'evidence');
    await page.locator('#up-e-title').fill('三季度巡检单（模拟）');
    await page.locator('#up-e-source').fill(source);
    await page.locator('#up-e-observation').fill('第17笔观测 0.9 小时');
    await tab(page,'scene');await tab(page,'evidence');
    assert.equal(await page.locator('#up-e-source').inputValue(),source);
    assert.equal(await page.locator('[data-evidence]').count(),0);
    const oldId=await page.locator('#up-scenes').inputValue();
    await createScene(page,'园务分派（模拟）');await tab(page,'evidence');
    assert.equal(await page.locator('#up-e-title').inputValue(),'');
    await page.locator('#up-scenes').selectOption(oldId);await tab(page,'evidence');
    assert.equal(await page.locator('#up-e-source').inputValue(),source);
    await selectScope(page,park,other);await createScene(page,name);await tab(page,'evidence');
    assert.equal(await page.locator('#up-e-source').inputValue(),'');
    await selectScope(page,park,period);await page.locator('#up-scenes').selectOption(oldId);await tab(page,'evidence');
    await page.reload();
    assert.equal(await page.locator('#up-e-observation').inputValue(),'第17笔观测 0.9 小时');
    await page.locator('#up-e-add').click();
    assert.equal(await page.locator('[data-evidence]').count(),1);
    await page.reload();assert.equal(await page.locator('#up-e-title').inputValue(),'');
    await createTask(page);
    const sample=page.locator('[data-review-evidence]');
    await review(page,'date').fill('2026-12-15');await review(page,'reviewer').fill('模拟复核组');
    await review(page,'actual').fill(actual);await review(page,'status').selectOption('closed');await sample.check();
    await tab(page,'capability');await tab(page,'tasks');assert.equal(await review(page,'actual').inputValue(),actual);
    const peer=await context.newPage();await peer.goto(site);await tab(peer,'scene');
    await review(page,'actual').focus();
    await review(page,'actual').evaluate(node=>node.setSelectionRange(3,6));
    const originalField=await review(page,'actual').elementHandle();
    await peer.locator('[data-field=owner]').fill('模拟并行负责人');
    await page.waitForFunction(node=>!node.isConnected,originalField);
    await originalField.dispose();
    assert.deepEqual(await review(page,'actual').evaluate(node=>[document.activeElement===node,node.selectionStart,node.selectionEnd]),[true,3,6]);
    assert.equal(await review(page,'actual').inputValue(),actual);
    await selectScope(peer,park,other);
    await page.reload();
    assert.equal(await page.locator('#up-period').inputValue(),period);assert.equal(await page.locator('#up-scenes').inputValue(),oldId);
    assert.equal(await review(page,'actual').inputValue(),actual);assert.equal(await review(page,'status').inputValue(),'closed');
    assert.equal(await sample.isChecked(),true);
    const before=await exportAndRead(page,browser,'提交前');
    assert.ok(before.includes('模拟并行负责人'));assert.ok(!before.includes(actual));
    if(['127.0.0.1','localhost'].includes(base.hostname)){
      await page.evaluate(()=>{
        const original=Storage.prototype.setItem;
        Storage.prototype.setItem=function(key,value){
          if(key.startsWith('openflowone.park-upgrade.scene.v1:'))throw Error('模拟存储空间不足');
          return original.call(this,key,value);
        };
      });
      await page.locator('[data-review-save]').click();
      assert.match(await page.locator('#up-message').innerText(),/复评未保存/);
      assert.equal(await page.locator('.review-line').count(),0);assert.equal(await review(page,'actual').inputValue(),actual);
      await page.reload();assert.equal(await review(page,'actual').inputValue(),actual);
    }
    await page.locator('[data-review-save]').click();assert.equal(await page.locator('.review-line').count(),1);
    assert.equal(await review(page,'actual').inputValue(),'');
    await page.reload();assert.equal(await page.locator('.review-line').count(),1);assert.equal(await review(page,'actual').inputValue(),'');
    const after=await exportAndRead(page,browser,'提交后');assert.ok(after.includes(actual));assert.ok(after.includes(source));assert.ok(after.includes('模拟并行负责人'));
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({site:base.origin,park,period,other,scene:name,submittedReviews:1,concurrentOwner:'模拟并行负责人',offlineReport:true}));
  } finally {await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
