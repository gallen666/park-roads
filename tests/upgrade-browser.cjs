const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const site = new URL(process.env.BASE_URL || process.env.BOOK_TEST_URL || 'http://127.0.0.1:8765');
const out = process.env.UPGRADE_QA_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'upgrade-browser-'));
fs.mkdirSync(out, {recursive:true,mode:0o700});

const park='溪湾智造产业园（模拟）';
const period='2026 年第四季度（模拟）';
const scene='公共设施维修派工（模拟）';
const taskName='接入外包维修回执与超时升级（模拟）';
const owner='模拟园区运维组';
const evidence={
  base: {title:'维修工单基线（模拟）',source:'模拟工单 A-101，第 3 页，改善前 60 份报修单',observation:'统一按报修至修复的小时数统计，基线中位数 20 小时。'},
  current:{title:'数字工单当期台账（模拟）',source:'模拟工单 A-202，改善后 60 份工单、岗位流程及月度复盘附表',observation:'中位用时 12 小时。附表逐项记录设备编码、线上流转、外包签收缺口，以及下一轮复盘计划。'},
  target:{title:'维修时限目标（模拟）',source:'模拟园区季度服务承诺 A-303，第 1 页',observation:'维修中位用时目标 10 小时。'},
  review:{title:'维修二次实绩与验收（模拟）',source:'模拟复评台账 A-404，第 2 页，60 份回执',observation:'二次复评中位用时 9.5 小时，满足 10 小时目标。'}
};
const assessments=[
  ['D1','partial','现场工单已定义，外包商完成回执仅在部分场景接入。'],
  ['D2','full','试点工单的设备、时间与责任人可逐项回溯。'],
  ['D3','full','已连续两期使用线上工单，积压与线下例外均可导出。'],
  ['D4','no','外包交接仍依赖电话，没有签收或转派台账。'],
  ['D5','pending','缺测工单与无效回执的处理规则尚待责任方复核。'],
  ['D6','full','月度复盘会已确认改造责任人、时限与下一轮验证办法。']
];

const tab=(page,id)=>page.locator('[data-tab="'+id+'"]').click();
const key=(page,id)=>page.locator('[data-field="'+id+'"]');
async function visit(page,url) {
  const response=await page.goto(url,{waitUntil:'domcontentloaded'});
  assert.ok(response?.ok(), '入口响应成功 '+url);
}
async function homeToUpgrade(page){
  await visit(page,site.href);
  await page.locator('a[href="/park-upgrade/"]:visible').first().click();
  await page.waitForLoadState('domcontentloaded');
  assert.ok((await page.locator('h1').innerText()).includes('升级评估工具'));
  assert.ok(new URL(page.url()).pathname.endsWith('/park-upgrade/'));
}
async function addEvidence(page,e){
  await tab(page,'evidence');
  await page.locator('#up-e-title').fill(e.title);
  await page.locator('#up-e-source').fill(e.source);
  await page.locator('#up-e-observation').fill(e.observation);
  await page.locator('#up-e-add').click();
  assert.ok((await page.locator('#up-body').innerText()).includes(e.source));
}
async function useReference(root,field,e){
  const input=root.locator('fieldset[data-refs="'+field+'"] label').filter({hasText:e.title}).locator('input');
  assert.equal(await input.count(),1,field+' 的凭证选项');
  const id=await input.getAttribute('value');
  await input.check();
  assert.match(id,/^EV-/);return id;
}
async function scope(page,p){
  await page.locator('#up-park').fill(p);
  await page.locator('#up-period').fill(period);
  await page.locator('#up-load').click();
}
async function reportFile(browser,page,refs){
  const downloadEvent=page.waitForEvent('download');
  await page.locator('#up-export').click();
  const download=await downloadEvent;
  const filename=path.join(out,path.basename(download.suggestedFilename()));
  assert.match(filename,/\.html?$/i);
  await download.saveAs(filename);
  const reader=await browser.newContext({javaScriptEnabled:false,offline:true});
  try{
    const offline=await reader.newPage();
    await offline.goto(pathToFileURL(filename).href);
    const body=await offline.locator('body').innerText();
    for (const needle of [park,period,scene,taskName,owner,'20','12','10','9.5','50%','40%','距目标还差 2 小时','已完成','模拟复评负责人',
      ...Object.values(evidence).map(e=>e.source),...refs,...assessments.map(x=>x[0])]){
      assert.ok(body.includes(needle),'离线报告遗漏 '+needle);
    }
    const tables=offline.locator('table');
    const cap=tables.filter({has:offline.getByRole('columnheader',{name:'覆盖率',exact:true})});
    assert.match(body,/可行性 高/);
    assert.match(body,/效益 中/);
    assert.match(body,/意愿 高/);
    const current=await cap.locator('tbody tr').nth(0).locator('td').allTextContents();
    assert.deepEqual(current.slice(1),['3','1','1','1','0','0','6','50%']);
    const target=await cap.locator('tbody tr').nth(1).locator('td').allTextContents();
    assert.deepEqual(target.slice(1),['6','0','0','0','0','0','6','100%']);
    const findings=tables.filter({has:offline.getByRole('columnheader',{name:'能力与判定要求'})});
    assert.deepEqual((await findings.locator('tbody tr td:first-child').allTextContents()).map(x=>x.slice(0,2)),assessments.map(x=>x[0]));
    const measurements=tables.filter({has:offline.getByRole('columnheader',{name:'填写值'})});
    assert.deepEqual(await measurements.locator('tbody tr td:nth-child(2)').allTextContents(),['20','12','10']);
    const index=tables.filter({has:offline.getByRole('columnheader',{name:'证据编号'})});
    assert.equal(await index.locator('tbody tr').count(),4);
    const indexRef=async id=>index.getByRole('row').filter({has:offline.getByRole('cell',{name:id,exact:true})}).locator('td').first().innerText();
    const task=offline.locator('article').filter({has:offline.getByRole('heading',{name:taskName,exact:true})});
    assert.equal(await task.count(),1);
    const history=task.locator('tbody tr');
    assert.deepEqual(await history.locator('td:nth-child(4)').allTextContents(),['进行中','已完成']);
    assert.deepEqual(await history.locator('td:nth-child(5)').allTextContents(),[await indexRef(refs[1]),await indexRef(refs[3])]);
    assert.equal(await offline.locator('script').count(),0);
    return filename;
  }finally{await reader.close();}
}

async function fillScene(page) {
  await scope(page,park);
  await page.locator('#up-name').fill(scene);
  await page.locator('#up-add').click();
  assert.equal(await page.locator('#up-scene-title').innerText(),scene);
  await key(page,'boundary').fill('园区 A 区配电与给排水设备，从报修受理到确认修复，覆盖 3 栋厂房与 2 个服务班组。');
  await key(page,'problem').fill('工单跨岗位流转没有统一回执，夜班报修未能及时升级。');
  await key(page,'owner').fill(owner);
  await page.locator('input[data-stake]').nth(2).check();
  await page.locator('details').filter({has:page.locator('[data-standard]')}).locator('summary').click();
  assert.equal(await page.locator('[data-standard]').count(),35);
  await page.locator('[data-standard="G12"]').check();
}
async function compareOutput(page) {
  await tab(page,'impact');
  const details={metric:'有效工单自受理至修复的中位小时数',unit:'小时',baselinePeriod:'2026 年第三季度（模拟）',baseline:'20',current:'12',target:'10',
    context:'两期均取连续 60 份同类工单，排除提前撤销工单；均用设备时钟，以回访确认修复为终点。'};
  for (const [name,value] of Object.entries(details)) await key(page,name).fill(value);
  await key(page,'direction').selectOption('lower');
  assert.match(await page.locator('#up-impact-result').innerText(),/基线与当期凭据/);
  const baseId=await useReference(page,'baseEvidenceIds',evidence.base);
  const currentId=await useReference(page,'currentEvidenceIds',evidence.current);
  const targetId=await useReference(page,'targetEvidenceIds',evidence.target);
  assert.match(await page.locator('#up-impact-result').innerText(),/可比性/);
  await key(page,'comparable').check();
  const result=await page.locator('#up-impact-result').innerText();
  for (const expected of ['改善 8 小时','改善 40%','距目标还差 2 小时']) assert.ok(result.includes(expected),result);
  assert.equal(new Set([baseId,currentId,targetId]).size,3);
  return [baseId,currentId,targetId];
}
async function doAssessment(page) {
  await tab(page,'capability');
  const field=name=>page.locator('[data-row="'+name+'"]');
  assert.equal(await page.locator('[data-check]').count(),6);
  for(const [id,current,note] of assessments) {
    await page.locator('[data-check="'+id+'"]').click();
    await field('current').selectOption(current);
    await field('target').selectOption('full');
    await field('note').fill(note);
    if(current==='pending')continue;
    await useReference(page,'evidenceIds',evidence.current);
  }
  assert.equal(await page.locator('#up-head-rate').innerText(),'50%');
  assert.ok((await page.locator('#up-cap-result').innerText()).includes('100%'));
  await page.locator('[data-check="D1"]').click();
  return field;
}
async function remediate(page,initialRefs) {
  const field=await doAssessment(page);
  for (const [name,value] of [['feasibility','high'],['benefit','medium'],['interest','high']]) {
    await field(name).selectOption(value);
  }
  await field('selected').check();
  await page.locator('#up-generate').click();
  assert.match(await page.locator('#up-message').innerText(),/补充/);
  for (const [k,v] of Object.entries({opportunity:taskName,baseline:'当期中位用时 12 小时，外包商交接缺少统一回执。',goal:'外包班组签收全部有回执，中位用时降至 10 小时以内。',owner,due:'2026-12-31'}))
    await field(k).fill(v);
  await page.locator('#up-generate').click();
  const task=page.locator('[data-task="D1"]');
  assert.equal(await page.locator('[data-task]').count(),1);
  assert.ok((await task.innerText()).includes(taskName));
  await tab(page,'capability');
  await page.locator('#up-generate').click();
  assert.equal(await page.locator('[data-task]').count(),1);
  const setReview=(k)=>task.locator('[data-review="'+k+'"]');
  const reviewer='模拟复评负责人';
  await setReview('reviewer').fill(reviewer);
  await setReview('date').fill('2026-12-08');
  await setReview('actual').fill('一期试运行仍为 12 小时，纳入外包回执后的第二轮复核尚待完成。');
  await setReview('status').selectOption('in_progress');
  await task.locator('[data-review-evidence="'+initialRefs[1]+'"]').check();
  await task.locator('[data-review-save]').click();
  assert.equal(await task.locator('.review-line').count(),1);
  await addEvidence(page,evidence.review);
  await tab(page,'tasks');
  await setReview('reviewer').fill(reviewer);
  await setReview('date').fill('2026-12-16');
  await setReview('actual').fill('第二轮同口径实绩 9.5 小时，全部外包回执可查，达到整改目标。');
  await setReview('status').selectOption('closed');
  await task.locator('[data-review-save]').click();
  assert.match(await page.locator('#up-message').innerText(),/证据/);
  assert.equal(await task.locator('.review-line').count(),1);
  const reviewId=await useReference(task,'evidenceIds',evidence.review);
  await task.locator('[data-review-save]').click();
  assert.equal(await task.locator('.review-line').count(),2);
  assert.equal(await page.locator('#up-head-closed').innerText(),'1 项已完成');
  await page.reload({waitUntil:'domcontentloaded'});
  assert.equal(await page.locator('#up-scene-title').innerText(),scene);
  assert.equal(await page.locator('#up-head-rate').innerText(),'50%');
  assert.equal(await page.locator('#up-head-closed').innerText(),'1 项已完成');
  return reviewId;
}
async function sharedEvidence(page,id,priorId) {
  await page.locator('a[href="/park-standard/#assessment"]:visible').last().click();
  await page.locator('#assessment-subject').waitFor();
  assert.equal(await page.locator('#assessment-project').inputValue(),park);
  assert.equal(await page.locator('#assessment-period').inputValue(),period);
  await page.locator('#assessment-subject').selectOption('2');
  const picker=page.locator('fieldset').filter({has:page.locator('#G12-shared')}).locator('details.ast-shared');
  await picker.locator('summary').click();
  await picker.locator('select').selectOption(id);
  await picker.getByRole('button',{name:'引用所选'}).click();
  assert.equal(await page.locator('#G12-source').inputValue(),evidence.review.source);
  assert.equal(await page.locator('#G12-observation').inputValue(),evidence.review.observation);
  await picker.locator('select').selectOption(priorId);
  await picker.getByRole('button',{name:'引用所选'}).click();
  assert.equal(await page.locator('#G12-source').inputValue(),evidence.base.source);
  assert.equal(await page.locator('#G12-observation').inputValue(),evidence.base.observation);
  const manual = '本指标只核算两栋厂房的抽样值。';
  await page.locator('#G12-observation').fill(manual);
  await page.reload(); await page.locator('#assessment-subject').selectOption('2');
  await picker.locator('summary').click();
  await picker.locator('select').selectOption(id);
  await picker.getByRole('button',{name:'引用所选'}).click();
  assert.equal(await page.locator('#G12-observation').inputValue(),manual);
  assert.match(await picker.locator('[aria-live]').innerText(),/保留/);
  assert.ok((await picker.locator('[data-linked-observation]').innerText()).includes(evidence.review.observation));
  const pendingDraft=page.waitForEvent('download');
  await page.getByRole('button',{name:'导出填报草稿'}).click();
  const draftMarkup=fs.readFileSync(await (await pendingDraft).path(),'utf8');
  assert.ok(draftMarkup.includes('本指标填报的观测') && draftMarkup.includes(manual));
  assert.ok(draftMarkup.includes('所引凭证原始观测') && draftMarkup.includes(evidence.review.observation));
  await homeToUpgrade(page);
  assert.equal(await page.locator('#up-park').inputValue(),park);
  await page.locator('a[href="/eco-park/#setup"]:visible').first().click();
  await page.locator('#domains button[data-domain=all]').waitFor();
  assert.equal(await page.locator('#park-name').inputValue(),park);
  assert.equal(await page.locator('#park-period').inputValue(),period);
  await page.locator('#park-scope').fill('虚构设备运维场景，3 栋厂房、2 个班组。');
  await page.locator('#save-context').click();
  await page.locator('a[href="/park-upgrade/"]:visible').first().click();
  await page.locator('#up-scenes').waitFor();
  assert.equal(await page.locator('#up-scene-title').innerText(),scene);
}
async function scopeIsolation(page) {
  const other=park+'乙';
  await scope(page,other);
  assert.equal(await page.locator('#up-scenes option').count(),1);
  assert.equal(await page.locator('#up-work').isVisible(),false);
  await page.locator('#up-name').fill(scene+'乙');
  await page.locator('#up-add').click();
  await tab(page,'evidence');
  assert.equal(await page.locator('[data-evidence]').count(),0);
  await scope(page,park);
  assert.equal(await page.locator('#up-scene-title').innerText(),scene);
  assert.equal(await page.locator('#up-head-rate').innerText(),'50%');
}
async function noOverflow(page) {
  const width=await page.evaluate(()=>({body:document.documentElement.scrollWidth,viewport:innerWidth}));
  assert.ok(width.body<=width.viewport+1, page.url()+' 水平溢出 '+JSON.stringify(width));
}
async function mobileGuide(page) {
  await page.setViewportSize({width:390,height:844});
  await noOverflow(page);
  for(const step of ['impact','capability','tasks','evidence']) {
    await tab(page,step); await noOverflow(page);
  }
  await page.locator('a[href="./guide.html"]:visible').first().click();
  assert.equal(new URL(page.url()).pathname,'/park-upgrade/guide.html');
  assert.match(await page.title(),/使用说明/);
  assert.match(await page.locator('main h1').innerText(),/数字化转型升级评估工具/);
  await noOverflow(page);
  await page.getByRole('link',{name:'17 个填报字段'}).click();
  const fields=page.locator('#field-list');
  const labels=await fields.locator('tbody tr td:first-child').allTextContents();
  assert.deepEqual(labels.map(label=>Number.parseInt(label,10)),Array.from({length:17},(_,i)=>i+1));
  await page.getByText('查看横向 17 列底稿示例',{exact:true}).click();
  const matrix=page.locator('#worksheet details table');
  assert.equal(await matrix.locator('thead th').count(),17);
  assert.equal(await matrix.locator('tbody td').count(),17);
  const scroll=page.locator('#worksheet details .scroll');
  assert.ok(await scroll.evaluate(node=>{node.scrollLeft=node.scrollWidth;return node.scrollLeft>100;}));
  await noOverflow(page);
  await homeToUpgrade(page);
}
(async()=>{
  const browser=await chromium.launch({headless:true,...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{})});
  try {
    const context=await browser.newContext({viewport:{width:1366,height:900},acceptDownloads:true,reducedMotion:'reduce'});
    const errors=[],blockedWrites=[];
    await context.route('**/*',route=>{
      const req=route.request();
      if(!['GET','HEAD'].includes(req.method())){blockedWrites.push(req.method()+' '+new URL(req.url()).pathname);return route.abort();}
      if(new URL(req.url()).origin!==site.origin) return route.abort();
      return route.continue();
    });
    const page=await context.newPage();
    page.setDefaultTimeout(12000);
    page.on('pageerror',err=>errors.push(err.message));
    await homeToUpgrade(page);
    await fillScene(page);
    for (const e of [evidence.base,evidence.current,evidence.target]) await addEvidence(page,e);
    const refs=await compareOutput(page);
    refs.push(await remediate(page,refs));
    assert.equal(new Set(refs).size,4);
    const report=await reportFile(browser,page,refs);
    console.log('已回读离线报告，六项能力、三类指标凭证与历次复评对应正确。');
    await sharedEvidence(page,refs[3],refs[0]);
    await scopeIsolation(page);
    await mobileGuide(page);
    assert.deepEqual(errors,[]);assert.deepEqual(blockedWrites,[]);
    console.log(JSON.stringify({site:site.origin,park,period,scene,capability:'3/6 = 50%',goalCapability:'6/6 = 100%',baseline:20,current:12,target:10,
      improvement:'8 小时，40%',gap:'2 小时',finalActual:'9.5 小时',taskReviews:2,sharedEvidence:refs,report,guideFields:17,mobile:390},null,2));
  } finally {await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
