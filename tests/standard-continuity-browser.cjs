const { chromium }=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
const {mkdirSync,mkdtempSync}=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {pathToFileURL}=require('node:url');

const site=process.env.BASE_URL||'http://127.0.0.1:8765';
const dir=process.env.STANDARD_QA_OUT||mkdtempSync(path.join(os.tmpdir(),'park-standard-'));
mkdirSync(dir,{recursive:true});
const park='柏湾产研园（连续自检）', other='遥川物流园（连续自检）';
const first='2026 Q1（模拟）',second='2026 Q2（模拟）';
const url=new URL('/park-standard/#assessment',site).href;
const $=(page,id)=>page.locator('#'+id);
const field=(page,id,value)=>$(page,id).fill(value);
async function switchTo(page,p,t){
  await field(page,'assessment-project',p);await field(page,'assessment-period',t);
  await $(page,'assessment-open').click();
}
async function out(page,browser,label,expected){
 const download=page.waitForEvent('download');
 await page.getByRole('button',{name:'导出填报草稿'}).click();
 const file=path.join(dir,label+'.html');await(await download).saveAs(file);
 const offline=await browser.newContext({offline:true,javaScriptEnabled:false});
 try {
  const reader=await offline.newPage();await reader.goto(pathToFileURL(file).href);
  const text=await reader.locator('body').innerText();
  for(const s of expected)assert.ok(text.includes(s),s+' in '+label);
  assert.equal(await reader.locator('h4').count(),35);
 }finally{await offline.close();}
}
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{})});
 try{
  const ctx=await browser.newContext({acceptDownloads:true});
  const a=await ctx.newPage(), b=await ctx.newPage();
  const errors=[];
  for(const page of [a,b])page.on('pageerror',e=>errors.push(e.message));
  await a.goto(url);await field(a,'assessment-project',park);await field(a,'assessment-period',first);
  await field(a,'G1-score','11');await b.goto(url);
  assert.equal(await $(b,'assessment-period').inputValue(),first);
  await field(a,'G1-score','24');await field(b,'G2-score','73');
  await b.reload();assert.equal(await $(b,'G1-score').inputValue(),'24');assert.equal(await $(b,'G2-score').inputValue(),'73');
  await a.reload();assert.equal(await $(a,'G2-score').inputValue(),'73');
  // With one tab still editing G1, make the other change to G1 explicit.
  await field(a,'G1-score','31');await b.waitForFunction(()=>document.querySelector('#G1-score').value==='31');
  await field(b,'G1-score','54');
  await a.waitForFunction(()=>document.querySelector('#assessment-conflicts').textContent.includes('31'));
  await a.getByRole('button',{name:'采用　54',exact:true}).click();
  await a.reload();assert.equal(await $(a,'G1-score').inputValue(),'54');assert.equal(await $(a,'G2-score').inputValue(),'73');
  await field(a,'G1-observation','甲园一季独立观测');
  // New scope fields are staged until the operator opens the archive.
  await field(a,'assessment-period',second);
  assert.ok(await $(a,'G1-score').isDisabled());
  await $(a,'assessment-open').click();assert.equal(await $(a,'G1-score').inputValue(),'');
  await field(a,'G1-observation','甲园二季独立观测');await field(a,'G1-score','67');
  await b.reload();assert.equal(await $(b,'assessment-period').inputValue(),first);
  assert.equal(await $(b,'G1-observation').inputValue(),'甲园一季独立观测');
  await switchTo(a,other,second);assert.equal(await $(a,'G1-observation').inputValue(),'');
  await field(a,'G1-observation','乙园二季独立观测');await field(a,'G1-score','82');
  await switchTo(a,park,first);assert.equal(await $(a,'G1-score').inputValue(),'54');
  await out(a,browser,'柏湾一季团标自评草稿',[park,first,'甲园一季独立观测']);
  await switchTo(a,park,second);assert.equal(await $(a,'G1-score').inputValue(),'67');
  await out(a,browser,'柏湾二季团标自评草稿',[park,second,'甲园二季独立观测']);
  await switchTo(a,other,second);assert.equal(await $(a,'G1-score').inputValue(),'82');
  await out(a,browser,'遥川二季团标自评草稿',[other,second,'乙园二季独立观测']);
  await a.getByRole('button',{name:'查看虚构样例'}).click();
  await field(a,'G1-observation','只属于教学样例');await a.getByRole('button',{name:'返回我的草稿'}).click();
  assert.equal(await $(a,'G1-observation').inputValue(),'乙园二季独立观测');
  // Transfer out to the digital module, pick an earlier scope there, and return.
  await a.locator('a[href="/park-upgrade/"]:visible').last().click();
  await field(a,'up-park',park);await field(a,'up-period',first);await $(a,'up-load').click();
  await a.locator('a[href="/park-standard/#assessment"]:visible').first().click();
  assert.equal(await $(a,'assessment-period').inputValue(),first);
  assert.equal(await $(a,'G1-observation').inputValue(),'甲园一季独立观测');
  // Seed the exact pre-upgrade single-draft shape in a clean origin profile.
  const legacy=await browser.newContext(),l=await legacy.newPage();
  await l.goto(new URL('/',site).href);
  await l.evaluate(({park,first})=>localStorage.setItem('openflowone.park-standard.004.2026.draft.v1',JSON.stringify({
    project:park,period:first,rubric:'模拟旧量表',rows:{G1:{score:'39',observation:'旧版观测',source:'旧台账甲',basis:'模拟依据'}}})),{park,first});
  await l.goto(url);assert.equal(await $(l,'G1-score').inputValue(),'39');
  await switchTo(l,other,second);assert.equal(await $(l,'G1-score').inputValue(),'');
  await switchTo(l,park,first);assert.equal(await $(l,'G1-source').inputValue(),'旧台账甲');assert.equal(await $(l,'G1-score').inputValue(),'39');
  const full=await browser.newContext({acceptDownloads:true}),f=await full.newPage();
  await f.goto(new URL('/',site).href);
  await f.evaluate(({park,first})=>{
    const rows={};
    for(let i=1;i<=35;i++)rows['G'+i]={score:'60',observation:'模拟值60',source:'模拟来源 G'+i,basis:'每单位一分'};
    localStorage.setItem('openflowone.park-standard.004.2026.draft.v1',JSON.stringify({project:park,period:first,rubric:'完整旧量表',rows}));
  },{park,first});
  await f.goto(url);await f.getByRole('button',{name:'导出自评报告'}).waitFor();
  const g=await full.newPage();await g.goto(url);
  await field(f,'G1-score','47');await g.waitForFunction(()=>document.querySelector('#G1-score').value==='47');
  await field(g,'G1-score','56');await f.waitForFunction(()=>document.querySelector('#assessment-conflicts').textContent.includes('47'));
  assert.equal(await f.getByRole('button',{name:'导出自评报告'}).count(),0);
  await out(f,browser,'35项齐备但有分歧的待核草稿',['并发修改待核对','本页含尚待核对的并发修改',park]);
  await f.getByRole('button',{name:'采用　56',exact:true}).click();
  await f.getByRole('button',{name:'导出自评报告'}).waitFor();
  if(['127.0.0.1','localhost'].includes(new URL(url).hostname)){
    // Simulate quota exhaustion in this isolated local context without filling the user's storage.
    await f.evaluate(()=>{
      const prior=Storage.prototype.setItem;
      Storage.prototype.setItem=function(k,v){
        if(this===localStorage && k.includes(':tab:') && window.failDraftWrites)throw new DOMException('quota','QuotaExceededError');
        return prior.call(this,k,v);
      };
      window.failDraftWrites=true;
    });
    await field(f,'G3-score','76');await field(f,'G4-basis','待恢复的第二字段');
    assert.equal(await $(f,'G3-score').inputValue(),'76');
    assert.equal(await $(f,'G4-basis').inputValue(),'待恢复的第二字段');
    await $(f,'assessment-retry').waitFor();
    await out(f,browser,'存储受限时的待保存草稿',['本页字段尚未写入本机档案','待恢复的第二字段','76']);
    await f.evaluate(()=>{window.failDraftWrites=false;});
    await $(f,'assessment-retry').click();
    await g.reload();
    assert.equal(await $(g,'G3-score').inputValue(),'76');
    assert.equal(await $(g,'G4-basis').inputValue(),'待恢复的第二字段');
  }
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({differentFields:[54,73],sameFieldResolved:54,secondQuarter:67,otherPark:82,legacyScore:39,fullConflictDraft:true,quotaRetriedLocally:['127.0.0.1','localhost'].includes(new URL(url).hostname)}));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
