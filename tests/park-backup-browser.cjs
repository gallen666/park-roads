const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const site = new URL(process.env.BASE_URL || 'http://127.0.0.1:8765');
const output = process.env.BACKUP_QA_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'park-backup-check-'));
const park = '青汐智造产业园（换机演练）', period = '2026 年第四季度（模拟）';
const otherPark = '岚塘测试园（独立档案）', otherScene = '独立园区专属场景';
const scene = '公共水务工单闭环', ecoTask = '校准回用水计量与交接', digitalTask = '建立派工签收回执';
const waterReview = '阶段验收：回用水占比 47%，仍低于 50% 目标。';
const finalReview = '最终验收：总量 10000 m³，回用 5400 m³，达到 54%。';
const groupScores = [60, 65, 70, 75, 80, 85, 90];
const weights = [257,187,143,120,110,93,90];
const dtsi = groupScores.reduce((sum,s,i) => sum + s*weights[i], 0)/1000;
const docs = {
  base:['上季度工单抽样底表','Q3-90 号模拟底表，第 2 页','前期同类水务工单用时中位数 8 小时。'],
  current:['本期水务运行底表','Q4-W17 号模拟台账，第 3–5 页','本季度同类工单中位 6 小时，设备有时间戳；能耗计量覆盖 95%，工业废水回用率 40%；阶段复评为 47%。'],
  target:['整改计划纪要','Q4-M03 号模拟目标纪要，第 1 页','批准工单时限目标 4 小时，废水回用率目标 50%。'],
  accepted:['下一轮验收记录','Q4-A31 号模拟验收台账，第 6 页',finalReview]
};
const launch = () => chromium.launch({headless:true,...(process.env.CHROME_EXECUTABLE ? {executablePath:process.env.CHROME_EXECUTABLE} : {})});
const go = (p,route) => p.goto(new URL(route,site).href,{waitUntil:'domcontentloaded'});
const byId = (p,id) => p.locator('#'+id);
const tab = (p,id) => p.locator('[data-tab="'+id+'"]').click();
const setField = (p,key,value) => p.locator('[data-field="'+key+'"]').fill(value);
async function followModule(p,link) {
  await link.click();
  await p.waitForLoadState('domcontentloaded');
  const ready={
    '/park-upgrade/':'#up-scope-form:not([aria-busy])',
    '/eco-park/':'#context-form:not([aria-busy])',
    '/park-standard/':'#assessment-project',
    '/park-backup/':'#restore-file:enabled'
  };
  await p.locator(ready[new URL(p.url()).pathname]).waitFor({state:'visible'});
}
const clickModule=(p,route)=>followModule(p,p.locator('a[href="'+route+'"]:visible').first());
const fileHash = data => crypto.createHash('sha256').update(data).digest('hex');

async function openComputer(browser) {
  // Each call belongs to a separately launched browser; never copy browser storage.
  const ctx=await browser.newContext({acceptDownloads:true,reducedMotion:'reduce'});
  const errors=[],writes=[];
  await ctx.route('**/*',route=>{
    const req=route.request();
    if(!['GET','HEAD'].includes(req.method())){writes.push(req.method()+' '+req.url());return route.abort();}
    return new URL(req.url()).origin===site.origin ? route.continue() : route.abort();
  });
  const p=await ctx.newPage(); p.setDefaultTimeout(12000);
  p.on('pageerror',e=>errors.push(e.message));
  return {p,errors,writes};
}
async function saveDownload(page,button,filename) {
  const event=page.waitForEvent('download');
  await button.click();
  const download=await event, dest=path.join(output,filename);
  await download.saveAs(dest);
  assert.equal(await download.failure(),null);
  return dest;
}
async function exportReport(page,browser,type,stage) {
  const selectors={digital:byId(page,'up-export'),standard:page.getByRole('button',{name:'导出自评报告',exact:true}),eco:byId(page,'export-report')};
  const file=await saveDownload(page,selectors[type],stage+'_'+type+'.html');
  const offline=await browser.newContext({offline:true,javaScriptEnabled:false});
  try {
    const doc=await offline.newPage();await doc.goto(pathToFileURL(file).href);
    const content=await doc.locator('body').innerText();
    assert.ok(content.includes(park) && content.includes(period));
    assert.equal(await doc.locator('script').count(),0);
    if(type==='standard') assert.equal(await doc.locator('h4').count(),35);
    if(type==='eco') assert.equal((await doc.locator('td:first-child').allTextContents()).filter(x=>/^C\d+\s/.test(x)).length,51);
    return content.replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/g,'[导出时间]')
      .replace(/\d{4}-\d\d-\d\d \d\d:\d\d:\d\d UTC/g,'[导出时间]');
  } finally {await offline.close();}
}
async function openDetails(details) {
  if(!await details.evaluate(e=>e.open)) await details.locator(':scope > summary').click();
  return details;
}
async function scopeScene(p,name,sceneName) {
  await go(p,'/park-upgrade/');await byId(p,'up-park').fill(name);await byId(p,'up-period').fill(period);
  await byId(p,'up-load').click();
  if(!sceneName)return;
  await byId(p,'up-name').fill(sceneName);await byId(p,'up-add').click();
  assert.equal(await byId(p,'up-scene-title').innerText(),sceneName);
}
async function addDocument(p,doc) {
  await tab(p,'evidence');
  for(const [i,k] of ['title','source','observation'].entries()) await byId(p,'up-e-'+k).fill(doc[i]);
  await byId(p,'up-e-add').click();
  const entry=p.locator('[data-evidence]').filter({hasText:doc[1]});
  const id=await entry.getAttribute('data-evidence'); assert.match(id,/^EV-[0-9A-F]+$/);return id;
}
async function seedScene(p) {
  await scopeScene(p,otherPark,otherScene);
  await scopeScene(p,park,scene);
  await setField(p,'boundary','北区公共水务设备，受理到关闭');await setField(p,'owner','园区设施科（模拟）');
  const ids={};
  for(const k of ['base','current','target'])ids[k]=await addDocument(p,docs[k]);
  await tab(p,'impact');
  for(const [k,v] of Object.entries({metric:'同类工单办理用时中位数',unit:'小时',baselinePeriod:'2026 年第三季度（模拟）',baseline:'8',current:'6',target:'4'}))await setField(p,k,v);
  await p.locator('[data-field=direction]').selectOption('lower');
  for(const [field,id] of Object.entries({baseEvidenceIds:ids.base,currentEvidenceIds:ids.current,targetEvidenceIds:ids.target}))
    await p.locator('[data-refs="'+field+'"] input[value="'+id+'"]').check();
  await p.locator('[data-field=comparable]').check(); assert.match(await byId(p,'up-impact-result').innerText(),/改善 25%/);
  await tab(p,'capability');
  const row=name=>p.locator('[data-row="'+name+'"]');
  for (const [key,status] of [['D2','full'],['D4','partial']]){
    await p.locator('[data-check="'+key+'"]').click();await row('current').selectOption(status);await row('target').selectOption('full');
    await row('note').fill(key==='D2'?'已按水务设备编号采集时间戳':'跨组签收仍有遗漏');
    await p.locator('[data-refs=evidenceIds] input[value="'+ids.current+'"]').check();
  }
  await row('selected').check();
  for(const [k,v] of Object.entries({opportunity:digitalTask,baseline:'当期 6 小时',goal:'缩短至 4 小时',owner:'设施科（模拟）',due:'2026-12-31'}))await row(k).fill(v);
  await byId(p,'up-generate').click();
  const task=p.locator('[data-task=D4]');
  await task.locator('[data-review=actual]').fill('一轮观察为 5 小时，保留进行中。');
  await task.locator('[data-review=date]').fill('2026-12-10');await task.locator('[data-review=reviewer]').fill('值班复核员（模拟）');
  await task.locator('[data-review=status]').selectOption('in_progress');
  await task.locator('[data-review-evidence="'+ids.current+'"]').check();await task.locator('[data-review-save]').click();
  assert.equal(await task.locator('.review-line').count(),1);
  return ids;
}
async function seedStandard(p,ids) {
  await clickModule(p,'/park-standard/#assessment');
  assert.equal(await byId(p,'assessment-project').inputValue(),park);
  await byId(p,'assessment-rubric').fill('青汐模拟量表 v1，满分一百，逐项核对参照值。');
  for(const [g,score] of groupScores.entries()) {
    await byId(p,'assessment-subject').selectOption(String(g));
    for(let j=1;j<=5;j++) {
      const id='G'+(5*g+j);await byId(p,id+'-score').fill(String(score));
      await byId(p,id+'-basis').fill('示范量表 '+id+' 的第 '+score+' 分核定档。');
      if(id==='G12'){
        const details=await openDetails(p.locator('fieldset').filter({has:byId(p,id+'-shared')}).locator('details.ast-shared'));
        await byId(p,id+'-shared').selectOption(ids.current);
        await details.getByRole('button',{name:'引用所选'}).click();
        assert.equal(await byId(p,id+'-observation').inputValue(),docs.current[2]);
      }else{
        await byId(p,id+'-source').fill('青汐演练核查底稿 '+id);
        await byId(p,id+'-observation').fill(id+' 模拟样本达成率 '+score+'%。');
      }
    }
  }
  assert.equal(Number(await p.locator('.ast-metrics dd').first().innerText()),dtsi);
}
async function ecoCard(p,id) {
  return openDetails(p.locator('details.criterion[data-id="'+id+'"]'));
}
async function recordEcoReview(p,actual,evidenceId,closed) {
  const task=await openDetails(p.locator('details.task-card[data-criterion=C37]'));
  const form=task.locator('form.review-form');
  await form.locator('[name=date]').fill(closed?'2026-12-18':'2026-12-11');
  await form.locator('[name=reviewer]').fill(closed?'复核乙（模拟）':'复核甲（模拟）');
  await form.locator('[name=actual]').fill(actual);
  await form.locator('[name=status]').selectOption(closed?'closed':'in_progress');
  await form.locator('[name=evidence]').focus();await form.locator('[name=evidence]').selectOption(evidenceId);
  await form.locator('button[type=submit]').click();
  assert.match(await task.locator('.review-list').innerText(),new RegExp(actual));
}
async function seedEco(p,ids) {
  await clickModule(p,'/eco-park/#setup');await byId(p,'park-scope').fill('公共水务设施与入驻生产企业，数据均为虚构。');await byId(p,'save-context').click();
  await p.locator('#domains [data-domain=all]').click();
  for(const [id,state] of [['C30','na'],['C31','full'],['C37','partial']]){
    const card=await ecoCard(p,id);
    await card.locator('[data-field=current]').selectOption(state);await card.locator('[data-field=target]').selectOption(state==='na'?'na':'full');
    if(state==='na'){
      for(const key of ['naReason','targetNaReason'])await card.locator('[data-field="'+key+'"]').fill('模拟名录内各企业均少于 250 人。');
    }else{
      await card.locator('[data-field=note]').fill(id==='C31'?'计量覆盖 95%':'本期回用 40%');
      const select=card.locator('[data-action=select-evidence]');await select.focus();await select.selectOption(ids.current);
    }
  }
  assert.equal(await byId(p,'current-rate').innerText(),'2.00%');
  const card=await ecoCard(p,'C37'), opportunity=await openDetails(card.locator('details.opportunity'));
  await opportunity.locator('[data-field=selected]').check();
  for(const [k,v] of Object.entries({opportunity:ecoTask,baseline:'回用率 40%',goal:'至少 50%',owner:'水务组（模拟）',due:'2026-12-31'}))await opportunity.locator('[data-field="'+k+'"]').fill(v);
  await opportunity.locator('[data-action=generate-task]').click();await recordEcoReview(p,waterReview,ids.current,false);
}
async function selectBackupScope(p,name) {
  await byId(p,'backup-scope').selectOption({label:name+' · '+period});
  await byId(p,'backup-stats').waitFor({state:'visible'});
}
async function waitState(p,expected) {
  await p.waitForFunction(wanted=>[wanted,'error'].includes(document.getElementById('restore-state').dataset.state),expected);
  const status=byId(p,'restore-state');
  assert.equal(await status.getAttribute('data-state'),expected,await status.innerText());
}
async function preview(p,file,state) {
  if(await byId(p,'restore-clear').isVisible())await byId(p,'restore-clear').click();
  await byId(p,'restore-file').setInputFiles(file);await waitState(p,state);
  assert.equal(await byId(p,'restore-scope').innerText(),park+' · '+period);
}
const openRestoredModule=(p,module)=>followModule(p,p.locator('#restore-links a[data-module="'+module+'"]'));
const readStats=(p,which)=>byId(p,which+'-stats').locator('dd').allTextContents();
const expectedCounts=['35','3','1','3','2','2','0'];
function contains(text,parts) {
  for(const part of parts)assert.ok(text.includes(part),'未找到 '+part);
}
function checkPackage(file,ids,more=[]) {
  const bytes=fs.readFileSync(file), raw=bytes.toString('utf8'), archive=JSON.parse(raw);
  assert.deepEqual(archive.scope,{park,period});assert.match(archive.sha256,/^[0-9a-f]{64}$/i);
  contains(raw,[scene,ecoTask,digitalTask,waterReview,...Object.values(ids),...more]);
  assert.ok(!raw.includes(otherPark)&&!raw.includes(otherScene),'出现与本园区无关的资料');
  return {filename:path.basename(file),bytes:bytes.length,sha256:fileHash(bytes)};
}
async function sourceWorkflow(browser) {
  const {p,errors,writes}=await openComputer(browser), before={};
  const ids=await seedScene(p);
  before.digital=await exportReport(p,browser,'digital','迁移前');contains(before.digital,[digitalTask,'16.67%',docs.current[0],ids.current]);
  await seedStandard(p,ids);
  before.standard=await exportReport(p,browser,'standard','迁移前');contains(before.standard,['35 / 35 项',String(dtsi),ids.current]);
  await seedEco(p,ids);
  before.eco=await exportReport(p,browser,'eco','迁移前');contains(before.eco,['2.00%','4.00%',ecoTask,waterReview,ids.current]);
  await clickModule(p,'/park-backup/');await selectBackupScope(p,park);
  assert.deepEqual(await readStats(p,'backup'),expectedCounts);
  const backup=await saveDownload(p,byId(p,'backup-export'),'青汐模拟园区_跨设备档案.json');
  const backupInfo=checkPackage(backup,ids);
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  return {ids,before,backup,backupInfo};
}
async function verifyRestoredReports(p,browser,fixture) {
  const {ids,before}=fixture, after={};
  await openRestoredModule(p,'upgrade');assert.equal(await byId(p,'up-scene-title').innerText(),scene);
  assert.equal(await byId(p,'up-head-rate').innerText(),'16.67%');assert.equal(await byId(p,'up-head-tasks').innerText(),'1');
  await tab(p,'evidence');
  const savedIds=await p.locator('[data-evidence]').evaluateAll(els=>els.map(el=>el.dataset.evidence).sort());
  assert.deepEqual(savedIds,Object.values(ids).sort());
  after.digital=await exportReport(p,browser,'digital','恢复后');
  await clickModule(p,'/park-standard/#assessment');assert.equal(await byId(p,'assessment-project').inputValue(),park);
  assert.equal(Number(await p.locator('.ast-metrics dd').first().innerText()),dtsi);
  await byId(p,'assessment-subject').selectOption('2');
  assert.equal(await byId(p,'G12-score').inputValue(),'70');
  assert.equal(await byId(p,'G12-observation').inputValue(),docs.current[2]);
  after.standard=await exportReport(p,browser,'standard','恢复后');
  await clickModule(p,'/eco-park/#setup');
  assert.equal(await byId(p,'current-rate').innerText(),'2.00%');assert.equal(await byId(p,'target-rate').innerText(),'4.00%');
  assert.equal(await p.locator('[data-criterion=C37] .review-list li').count(),1);
  after.eco=await exportReport(p,browser,'eco','恢复后');
  for(const key of Object.keys(before))assert.equal(after[key],before[key],key+' 报告正文在换机后有差异');
  return Object.fromEntries(Object.keys(before).map(key=>[key,{before:fileHash(before[key]),after:fileHash(after[key])}]));
}
async function exerciseConflict(p,fixture,id) {
  const {ids,backup,before}=fixture;
  await scopeScene(p,otherPark,otherScene);
  await clickModule(p,'/park-backup/');await selectBackupScope(p,otherPark);
  const otherBefore=await saveDownload(p,byId(p,'backup-export'),'独立园区_替换前.json');
  await preview(p,backup,'conflict');
  assert.ok(await byId(p,'restore-confirm').isDisabled());assert.ok(await byId(p,'restore-replace').isDisabled());
  const first=await saveDownload(p,byId(p,'restore-safe-download'),'青汐模拟园区_续填后安全副本.json');
  const safetyCopy=checkPackage(first,ids,[finalReview,id]);
  const editing=await p.context().newPage(), changedOwner='第二标签页追加的责任组（模拟）';
  try {
    await scopeScene(editing,park);await tab(editing,'scene');await setField(editing,'owner',changedOwner);
    await editing.reload();assert.equal(await editing.locator('[data-field=owner]').inputValue(),changedOwner);
    await byId(p,'restore-replace').click();
    await p.waitForFunction(()=>document.getElementById('restore-replace').disabled && document.getElementById('restore-state').textContent.includes('最新安全副本'));
    await waitState(p,'conflict');
  } finally {await editing.close();}
  const second=await saveDownload(p,byId(p,'restore-safe-download'),'青汐模拟园区_最新安全副本.json');
  const latestSafetyCopy=checkPackage(second,ids,[finalReview,id,changedOwner]);
  await byId(p,'restore-replace').click();await waitState(p,'restored');
  await openRestoredModule(p,'eco');
  assert.equal(await p.locator('[data-criterion=C37] .review-list li').count(),1);
  assert.equal(await exportReport(p,p.context().browser(),'eco','显式替换后'),before.eco);
  await clickModule(p,'/park-backup/');await selectBackupScope(p,otherPark);
  const otherAfter=await saveDownload(p,byId(p,'backup-export'),'独立园区_替换后.json');
  const dataFrom=file=>JSON.parse(fs.readFileSync(file,'utf8')).data;
  assert.deepEqual(dataFrom(otherAfter),dataFrom(otherBefore));assert.ok(JSON.stringify(dataFrom(otherAfter)).includes(otherScene));
  return {safetyCopy,latestSafetyCopy,staleReplacementRefused:true,otherParkDataUnchanged:true};
}
async function destinationWorkflow(browser,fixture) {
  const {p,errors,writes}=await openComputer(browser), {backup}=fixture;
  await go(p,'/park-backup/');
  const initialStorage=await p.evaluate(()=>({local:localStorage.length,session:sessionStorage.length}));
  assert.deepEqual(initialStorage,{local:0,session:0});
  assert.equal(await byId(p,'backup-scope').locator('option:not([value=""])').count(),0);
  await preview(p,backup,'ready');assert.deepEqual(await readStats(p,'restore'),expectedCounts);
  assert.equal(await p.evaluate(()=>localStorage.length),0,'确认恢复前不应写入档案');
  await byId(p,'restore-confirm').click();await waitState(p,'restored');
  await preview(p,backup,'identical');assert.ok(await byId(p,'restore-confirm').isDisabled());
  const reports=await verifyRestoredReports(p,browser,fixture);
  await clickModule(p,'/park-upgrade/');const accepted=await addDocument(p,docs.accepted);
  await clickModule(p,'/eco-park/#setup');await recordEcoReview(p,finalReview,accepted,true);
  assert.equal(await p.locator('[data-criterion=C37] .review-list li').count(),2);
  const followup=await exportReport(p,browser,'eco','续填后');
  contains(followup,[waterReview,finalReview,'C37 · 已完成',fixture.ids.current,accepted]);
  const conflict=await exerciseConflict(p,fixture,accepted);
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  return {initialStorage,reports,accepted,followupReportSha256:fileHash(followup),...conflict};
}
async function main() {
  fs.mkdirSync(output,{recursive:true});
  // Transfer only a downloaded JSON. The receiving computer runs a new Chrome process.
  const original=await launch();let fixture;
  try {fixture=await sourceWorkflow(original);} finally {await original.close();}
  const receiver=await launch();let restored;
  try {restored=await destinationWorkflow(receiver,fixture);} finally {await receiver.close();}
  const result={
    verifiedAt:new Date().toISOString(),site:site.origin,park,period,dtsi,groupScores,
    digitalImprovementPercent:25,digitalCapabilities:{full:1,applicable:6,percent:16.67},
    ecoCurrent:{full:1,applicable:50,all:51,percent:2},ecoTargetPercent:4,
    imported:{standardRows:35,ecoRows:3,scenes:1,evidence:3,tasks:2,reviews:2},
    evidenceIds:fixture.ids,backup:fixture.backupInfo,
    reportsCompared:'下载后用禁用脚本、离线的浏览器读取三份完整报告正文；仅统一生成时间。',
    destinationStateAfterFirstImport:'identical on second import',newEcoReview:finalReview,...restored
  };
  const dest=path.join(output,'迁移验收结果.json');fs.writeFileSync(dest,JSON.stringify(result,null,2)+'\n');
  console.log('PASS '+dest);
}
main().catch(error=>{console.error(error);process.exitCode=1;});
