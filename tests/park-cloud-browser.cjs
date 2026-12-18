const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const {assessmentForms}=require('./park-assessment-fixture.cjs');
const {verifySessionBoundaries}=require('./park-cloud-session-browser.cjs');
const {verifyGuestContinuity}=require('./park-cloud-continuity.cjs');

const site=new URL(process.env.BASE_URL || 'http://127.0.0.1:8765');
const dashboard=new URL('/park-cloud/',site).href;
const offlineReaders=new WeakMap();
const progress=message=>{if(process.env.CLOUD_QA_PROGRESS)console.log(new Date().toISOString(),message);};
const out=process.env.CLOUD_QA_OUT || fs.mkdtempSync(path.join(os.tmpdir(),'park-cloud-qa-'));
const period='2026 年第四季度（模拟）', secondary='松湾试点园（独立园区演练）';
const otherScene='松湾计量校核（本账号第二园区）', sameNameScene='澄江账号单独登记的同名档案';
const weights=[257,187,143,120,110,93,90];
const sampleId=crypto.randomBytes(8).toString('hex');
const secrets=[];
const accounts=['a','b'].map(suffix=>{
  const password=crypto.randomBytes(30).toString('base64url')+'!5a';
  secrets.push(password);
  return {username:'parkqa'+sampleId+suffix,password,registered:false};
});
const moduleSelectors={standard:'#assessment-project',upgrade:'#up-scope-form:not([aria-busy])',eco:'#context-form:not([aria-busy])'};
const labels={standard:'团标',upgrade:'数字化',eco:'生态'};
const frame=page=>page.frameLocator('#cloud-editor');
const byId=(page,id)=>page.locator('#'+id);
const digest=text=>crypto.createHash('sha256').update(text).digest('hex');
const launch=()=>chromium.launch({headless:true,...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{})});

function fixture(key,park,scoreOffset,performance,ecoC31,reviewPercent,finalPercent) {
  const groupScores=[60,65,70,75,80,85,90].map(x=>x+scoreOffset);
  const dtsi=groupScores.reduce((total,score,i)=>total+score*weights[i],0)/1000;
  const scene=key+'公共水务工单闭环',digitalTask=key+'整改派单留痕',ecoTask=key+'回用水计量整改';
  const waterReview=key+'阶段复评，回用水占比 '+reviewPercent+'%，整改继续。';
  const finalReview=key+'办结验收，总量 10000 m³，回用 '+finalPercent*100+' m³，占比 '+finalPercent+'%。';
  const docs={
    base:[key+'上期受理台账',key+'-Q3-90 模拟台账第 2 页','同类工单用时中位数 '+performance.baseline+' 小时。'],
    current:[key+'本期水务底表',key+'-Q4-W17 模拟班报第 3 页','本期工单用时 '+performance.current+' 小时；回用水阶段复评为 '+reviewPercent+'%。'],
    target:[key+'责任分解纪要',key+'-Q4-M03 模拟纪要第 1 页','目标为 '+performance.target+' 小时，回用占比至少 50%。'],
    accepted:[key+'整改验收记录',key+'-Q4-A31 模拟验收底稿第 6 页',finalReview]
  };
  return {key,park,period,scene,groupScores,dtsi,performance,ecoC31,ecoRate:ecoC31==='full'?'2.00%':'0.00%',digitalTask,ecoTask,waterReview,finalReview,reviewPercent,finalPercent,docs,rubric:key+'组模拟专用评分量表',sourcePrefix:key+'组模拟底稿 '};
}
const examples=[
  fixture('青汐','青汐智造产业园（云端演练）',0,{baseline:'8',current:'6',target:'4',improvement:25},'full',47,54),
  fixture('澄江','澄江配套产业园（云端演练）',-15,{baseline:'10',current:'7',target:'5',improvement:30},'partial',45,58)
];

async function device(browser) {
  const context=await browser.newContext({acceptDownloads:true,reducedMotion:'reduce'});
  assert.deepEqual(await context.storageState(),{cookies:[],origins:[]});
  const page=await context.newPage(),errors=[];
  page.setDefaultTimeout(60000);
  page.on('pageerror',err=>errors.push(err.message));
  const transfers=[];
  context.on('response',r=>{
    if(new URL(r.url()).pathname.endsWith('/v1/archive') && r.request().method()==='PUT')
      transfers.push(r.status());
  });
  await page.goto(dashboard,{waitUntil:'domcontentloaded'});
  return {page,context,errors,transfers};
}
async function authenticate(page,account,register=false) {
  const action=register?'register':'login';
  await byId(page,'cloud-username').fill(account.username);
  await byId(page,'cloud-password').fill(account.password);
  const receipt=page.waitForResponse(r=>r.request().method()==='POST' && new URL(r.url()).pathname.endsWith('/v1/'+action));
  await byId(page,'cloud-'+action).click();
  const response=await receipt;
  assert.ok(response.ok(),action+' HTTP '+response.status());
  const payload=await response.json();
  if(register) {
    account.registered=true;
    account.api=new URL(response.url());
    account.id=payload.user?.id;
  }
  if(payload.token)secrets.push(payload.token);
  await page.waitForFunction(name=>document.getElementById('cloud-account')?.textContent.includes(name),account.username);
}
async function logout(page) {
  await byId(page,'cloud-logout').click();
  await byId(page,'cloud-login').waitFor({state:'visible'});
  assert.equal(await page.locator('#cloud-editor:visible').count(),0);
}
async function saved(page) {
  await page.locator('#cloud-status[data-state="saved"]').waitFor({state:'attached',timeout:45000});
}
async function switchModule(page,module) {
  await byId(page,'cloud-'+module).click({noWaitAfter:true});
  const ed=frame(page);
  await ed.locator(moduleSelectors[module]).waitFor({state:'attached'});
  return ed;
}
const scopeButton=(page,park)=>page.locator('#cloud-list button[data-park="'+park+'"][data-period="'+period+'"]');
async function connectedScope(page,park) {
  await page.waitForFunction(name=>document.getElementById('cloud-active')?.textContent.includes(name),park);
  await frame(page).locator('#assessment-project').waitFor({state:'attached'});
  assert.equal(await frame(page).locator('#assessment-project').inputValue(),park);
  assert.equal(await frame(page).locator('#assessment-period').inputValue(),period);
}
async function returnToList(page) {
  if(await byId(page,'cloud-back').isVisible())await byId(page,'cloud-back').click();
  await byId(page,'cloud-dashboard').waitFor({state:'visible'});
}
async function createScope(page,park) {
  await returnToList(page);
  await byId(page,'cloud-park').fill(park);
  await byId(page,'cloud-period').fill(period);
  await byId(page,'cloud-create').click({noWaitAfter:true});
  await connectedScope(page,park);
}
async function selectScope(page,park) {
  await returnToList(page);
  await scopeButton(page,park).click({noWaitAfter:true});
  await connectedScope(page,park);
}
async function expectListed(page,parks) {
  await returnToList(page);
  if(!parks.length)await page.waitForFunction(()=>document.getElementById('cloud-list').textContent.includes('尚无云端档案'));
  await page.waitForFunction(count=>document.querySelectorAll('#cloud-list button[data-park]').length===count,parks.length);
  const seen=await page.locator('#cloud-list button[data-park]').evaluateAll(nodes=>nodes.map(n=>[n.dataset.park,n.dataset.period]));
  assert.deepEqual(seen.sort(),parks.map(p=>[p,period]).sort());
}
async function addScene(editor,title) {
  await byId(editor,'up-name').fill(title);
  await byId(editor,'up-add').click();
  assert.equal(await byId(editor,'up-scene-title').innerText(),title);
}
async function evidence(editor) {
  await editor.locator('[data-tab=evidence]').click();
  return editor.locator('[data-evidence]').evaluateAll(nodes=>nodes.map(el=>el.dataset.evidence).sort());
}
function normalizedReport(source,module) {
  const timestamp={standard:/(<dt>生成时间<\/dt><dd>)\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z(<\/dd>)/g,
    eco:/(<b>导出时间<\/b>　)\d{4}-\d\d-\d\d \d\d:\d\d:\d\d UTC(<\/p>)/g}[module];
  if(!timestamp)return source;
  assert.equal([...source.matchAll(timestamp)].length,1);
  return source.replace(timestamp,'$1[生成时间]$2');
}
async function report(page,browser,module,sample,stage,expect) {
  const editor=frame(page);
  const button=module==='standard'?editor.getByRole('button',{name:'导出自评报告',exact:true}):byId(editor,module==='eco'?'export-report':'up-export');
  const event=page.waitForEvent('download',{timeout:60000});
  await button.click({noWaitAfter:true,timeout:45000});
  const download=await event,filename=sample.key+'_'+stage+'_'+labels[module]+'.html',dest=path.join(out,filename);
  await download.saveAs(dest);
  assert.equal(await download.failure(),null);
  // Keep one independent, network-disabled reader in each Chrome process.
  // Opening a new renderer for every report is unnecessarily heavy on small machines.
  let p=offlineReaders.get(browser);
  if(!p) {
    const context=await browser.newContext({offline:true,javaScriptEnabled:false});
    p=await context.newPage();
    offlineReaders.set(browser,p);
  }
  {
    await p.goto(pathToFileURL(dest).href);
    const body=await p.locator('body').innerText();
    for(const value of [sample.park,period,...expect]) assert.ok(body.includes(String(value)),module+' 报告缺少 '+value);
    assert.equal(await p.locator('script').count(),0);
    if(module==='standard')assert.equal(await p.locator('h4').count(),35);
    if(module==='eco')assert.equal((await p.locator('td:first-child').allTextContents()).filter(x=>/^C\d+\s/.test(x)).length,51);
  }
  progress(filename+' 已离线核对');
  return {filename,sha256Normalized:digest(normalizedReport(fs.readFileSync(dest,'utf8'),module))};
}
async function seedArchive(page,browser,sample) {
  await createScope(page,sample.park);
  const forms=assessmentForms(sample), original={};
  let editor=await switchModule(page,'upgrade');
  await addScene(editor,sample.scene);
  const ids=await forms.fillScene(editor);
  await saved(page);
  original.upgrade=await report(page,browser,'upgrade',sample,'原机',[sample.digitalTask,'16.67%',sample.performance.improvement+'%',ids.current]);
  editor=await switchModule(page,'standard');
  await forms.fillStandard(editor,ids);await saved(page);
  original.standard=await report(page,browser,'standard',sample,'原机',['35 / 35 项',sample.dtsi,ids.current]);
  editor=await switchModule(page,'eco');
  await forms.fillEco(editor,ids);await saved(page);
  original.eco=await report(page,browser,'eco',sample,'原机',[sample.ecoRate,sample.ecoTask,sample.waterReview,ids.current]);
  return {ids,original};
}
async function otherScope(page,name,sceneTitle) {
  await createScope(page,name);
  const editor=await switchModule(page,'upgrade');
  await addScene(editor,sceneTitle);
  assert.deepEqual(await evidence(editor),[]);
  await saved(page);
}
async function readOtherScope(page,name,sceneTitle) {
  await selectScope(page,name);
  const editor=await switchModule(page,'upgrade');
  assert.equal(await byId(editor,'up-scene-title').innerText(),sceneTitle);
  assert.deepEqual(await evidence(editor),[]);
}
async function checkArchive(page,browser,sample,old) {
  await selectScope(page,sample.park);
  const actual={};
  let editor=frame(page);
  assert.equal(Number(await editor.locator('.ast-metrics dd').first().innerText()),sample.dtsi);
  await byId(editor,'assessment-subject').selectOption('2');
  assert.equal(await byId(editor,'G12-score').inputValue(),String(sample.groupScores[2]));
  assert.equal(await byId(editor,'G12-observation').inputValue(),sample.docs.current[2]);
  actual.standard=await report(page,browser,'standard',sample,'新机',[sample.dtsi,old.ids.current,sample.rubric]);
  editor=await switchModule(page,'upgrade');
  assert.equal(await byId(editor,'up-scene-title').innerText(),sample.scene);
  assert.deepEqual(await evidence(editor),Object.values(old.ids).sort());
  assert.equal(await byId(editor,'up-head-rate').innerText(),'16.67%');
  assert.equal(await byId(editor,'up-head-tasks').innerText(),'1');
  actual.upgrade=await report(page,browser,'upgrade',sample,'新机',[sample.performance.improvement+'%',sample.digitalTask,old.ids.current]);
  editor=await switchModule(page,'eco');
  assert.equal(await byId(editor,'current-rate').innerText(),sample.ecoRate);
  assert.equal(await editor.locator('[data-criterion=C37] .review-list li').count(),1);
  actual.eco=await report(page,browser,'eco',sample,'新机',[sample.ecoTask,sample.waterReview,old.ids.current]);
  for(const m of Object.keys(actual))assert.equal(actual[m].sha256Normalized,old.original[m].sha256Normalized,m+' 换机报告有差异');
  const forms=assessmentForms(sample);
  editor=await switchModule(page,'upgrade');
  const accepted=await forms.addDocument(editor,sample.docs.accepted);
  await saved(page);
  editor=await switchModule(page,'eco');
  await forms.recordEcoReview(editor,sample.finalReview,accepted,true);
  await saved(page);
  assert.equal(await editor.locator('[data-criterion=C37] .review-list li').count(),2);
  const final=await report(page,browser,'eco',sample,'办结',[sample.waterReview,sample.finalReview,'C37 · 已完成',old.ids.current,accepted]);
  return {actual,final,accepted};
}
async function recheckSavedReview(page,sample,accepted) {
  await selectScope(page,sample.park);
  let editor=await switchModule(page,'upgrade');
  assert.equal((await evidence(editor)).length,4);
  assert.ok((await evidence(editor)).includes(accepted));
  editor=await switchModule(page,'eco');
  const li=editor.locator('[data-criterion=C37] .review-list li');
  assert.equal(await li.count(),2);
  assert.ok((await li.allTextContents()).some(text=>text.includes(sample.finalReview)));
}
async function removeTestAccount(account) {
  if(!account.registered)return;
  const loginURL=new URL('login',account.api);
  const session=await fetch(loginURL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:account.username,password:account.password})});
  assert.ok(session.ok,'清理本次测试账号时重新登录失败 '+session.status);
  const {token,user}=await session.json();
  assert.equal(user.id,account.id);
  secrets.push(token);
  const deleted=await fetch(new URL('account',account.api),{method:'DELETE',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({password:account.password})});
  assert.ok(deleted.ok,'清理本次测试账号失败 '+deleted.status);
  account.deleted=true;
}
async function exercise() {
  const before=[],after=[];
  const source=await launch();
  try {
    const {page,errors,transfers}=await device(source);
    for(const [i,sample] of examples.entries()) {
      progress(sample.key+'原机注册与填报');await authenticate(page,accounts[i],true);
      await expectListed(page,[]);
      before.push(await seedArchive(page,source,sample));
      if(!i)await otherScope(page,secondary,otherScene);
      else await otherScope(page,examples[0].park,sameNameScene);
      await expectListed(page,[sample.park,i?examples[0].park:secondary]);
      await logout(page);
    }
    assert.deepEqual(errors,[]);assert.ok(transfers.length>=4 && transfers.every(status=>status>=200&&status<300),'主流程云存档请求失败');
  } finally {await source.close();}
  const restored=await launch();
  try {
    const {page,errors,transfers}=await device(restored);
    for(const [i,sample] of examples.entries()) {
      progress(sample.key+'新机登录云端');await authenticate(page,accounts[i]);
      await expectListed(page,[sample.park,i?examples[0].park:secondary]);
      if(i)await readOtherScope(page,examples[0].park,sameNameScene);
      else await readOtherScope(page,secondary,otherScene);
      after.push(await checkArchive(page,restored,sample,before[i]));
      await logout(page);
    }
    for(const [i,sample] of examples.entries()) {
      await authenticate(page,accounts[i]);
      await recheckSavedReview(page,sample,after[i].accepted);
      await logout(page);
    }
    assert.deepEqual(errors,[]);assert.ok(transfers.length>=4 && transfers.every(status=>status>=200 && status<300),'续填云存档请求失败');
    progress('离线会话检查');await verifySessionBoundaries(restored,site.origin,accounts[0]);
    progress('访客转存与保存冲突检查');await verifyGuestContinuity(restored,site.origin,accounts[1]);
  } finally {await restored.close();}
  return examples.map((sample,i)=>({
    park:sample.park,period,dtsi:sample.dtsi,groups:sample.groupScores,improvement:sample.performance.improvement,
    ecologicalRate:sample.ecoRate,applicableEcologicalCriteria:50,evidenceIds:before[i].ids,taskCount:2,
    originalReviewCount:2,addedEvidenceId:after[i].accepted,phasePercent:sample.reviewPercent,finalPercent:sample.finalPercent,
    reportsBefore:before[i].original,reportsAfter:after[i].actual,closedReport:after[i].final
  }));
}
async function run() {
  fs.mkdirSync(out,{recursive:true});
  let results,problem;
  try {results=await exercise();}catch(err){problem=err;}
  for(const account of accounts) {
    try {await removeTestAccount(account);}catch(err){problem=new Error((problem?problem.message+'；':'')+err.message);}
  }
  if(problem) {
    const remaining=accounts.filter(a=>a.registered && !a.deleted).map(a=>({username:a.username,id:a.id}));
    if(remaining.length)fs.writeFileSync(path.join(out,'待清理测试账号标识.json'),JSON.stringify(remaining),{mode:0o600});
    throw problem;
  }
  const file=path.join(out,'双账号云端验收结果.json');
  fs.writeFileSync(file,JSON.stringify({site:site.origin,verifiedAt:new Date().toISOString(),browserProcesses:2,initialStorage:'empty',dataTransfer:'cloud account login only',cases:results,alsoVerified:['同账号园区隔离','不同账号同名同期档案隔离','同一浏览器退出并切换账号','续填后重新登录读取复评','断网与退出时的会话边界','本机访客档案转入账号','断网重试和两端并发编辑冲突保护'],testAccountsRemoved:accounts.every(a=>a.deleted)},null,2)+'\n');
  console.log('PASS '+file);
}
run().catch(err=>{
  let message=err.stack || String(err);
  for(const value of secrets)if(value)message=message.split(value).join('[已隐藏]');
  console.error(message);process.exitCode=1;
});
