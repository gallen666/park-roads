const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const criteria = require('../eco-park/criteria.js');

const base = new URL(process.env.BASE_URL || process.env.BOOK_TEST_URL || 'http://127.0.0.1:8765');
const out = process.env.EIP_QA_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'eco-browser-'));
fs.mkdirSync(out, { recursive: true, mode: 0o700 });

const park = '青禾循环产业园（模拟）';
const period = '2025 年度（模拟）';
const scope = '虚构园区。园区公共设施及全部 20 家入驻企业，单家员工均不超过 250 人。';
const baselineSource = '模拟联合核查底稿 EIP-2025（C12—C69 逐条记录，附 W37 废水计量表）';
const observed = '模拟实测。数字水表覆盖全部污水设施；年度产生 100000 m³，达标处理 97000 m³，园内外回用 30000 m³。';
const reviewSource = '模拟整改验收单 W37-R1，第 2 页，含总表及回用交接记录';
const reviewTitle = '模拟再生水回用验收单 W37-R1';
const reviewed = '模拟验收期产生废水 100000 m³，计量回用 52000 m³，实测回用率 52%。';
const taskName = '模拟再生水管网接驳与交接计量改造';
const taskOwner = '模拟园区水务组';

const na = new Set([30, 48, 51, 52, 55]);
const currentPartial = new Set([13, 20, 25, 33, 37, 45, 56, 65]);
const currentNo = new Set([24, 38, 54, 62, 67]);
const currentPending = new Set([35, 57, 69]);
const futurePartial = new Set([20, 33, 56, 65]);
const futureNo = new Set([62, 67]);
const futurePending = new Set([35, 69]);

function state(row, future) {
  if (na.has(row)) return 'na';
  if ((future ? futurePartial : currentPartial).has(row)) return 'partial';
  if ((future ? futureNo : currentNo).has(row)) return 'no';
  if ((future ? futurePending : currentPending).has(row)) return 'pending';
  return 'full';
}

const observations = {
  C12:'运营机构授权涵盖规划、经营、管理与监测。', C13:'公共设施按期巡查，企业协作服务记录尚不完整。',
  C14:'三类绩效月报及泄漏、运输和防汛应急记录齐备。', C15:'已针对洪涝风险改善排水设施并完成验收。',
  C16:'适用条款清单、企业报送与公开记录齐备。', C17:'总规复审覆盖分区、缓冲带、交通和风险准入。',
  C19:'20/20 家已签署含管理及收费授权的入驻协议。', C20:'14/20 家企业满意，占 70%。',
  C21:'上下半年各发布一次三类绩效和风险报告。', C23:'环境体系运行记录、监测总表与企业辅导记录齐备。',
  C24:'缺少面向能耗排名前半企业的支持计划。', C25:'识别两处余热源，尚未完成供需调研。',
  C26:'回用中短期计划列明供水管线和接收企业。', C27:'排放源已建账，减排设施有运行记录。',
  C28:'河岸湿地影响及减缓措施已纳入园区计划。', C31:'公用设施及企业合计能耗的 92% 已计量。',
  C32:'同口径模拟全国年度占比 20%，园区为 24%。', C33:'完成短期强度目标，中长期数值尚待论证。',
  C34:'能耗与营业额底表、短中长期上限及行业参照齐备。', C35:'流域社区影响调查尚未完成。',
  C36:'年度 97000/100000 m³ 达标处理，按体积为 97%。', C37:'年度 30000/100000 m³ 合理回用，按体积为 30%。',
  C38:'企业产生固废 1000 吨，经核实再利用 120 吨，占 12%。', C39:'对全部 20 家核查有害物质记录和转移凭证。',
  C40:'总废弃物 1000 吨，填埋 320 吨，占 32%。', C41:'10000 m² 露天空地中本土生境占 600 m²。',
  C42:'12/20 家实施高于法规基准的减排策略。', C43:'3 家高污染企业中 1 家已完成风险分级。',
  C45:'已有社会事务联系人，质量标准管理职责尚待明确。', C46:'总规列入基础设施，现有设施均在运行。',
  C49:'模拟期 10 件投诉全部在 90 天内受理。', C50:'10 件投诉中 8 件已形成处理结果。',
  C53:'100 份员工有效答卷中，85 人对设施满意。', C54:'5 件安保问题中 1 件超过 30 天才完成处置。',
  C56:'100 名女性员工中 12 名获得技能支持，比例为 12%。', C57:'社区问卷有效率待复查。',
  C58:'一年 3 次外联，100 份社区问卷中 84 份认为有积极影响。', C60:'就业计划对应地方目标并列出岗位分类。',
  C61:'中小服务企业准入规定及对接记录齐备。', C62:'拟建服务设施尚无需求调查与商业计划。',
  C63:'投资与税收指标有目标、实绩及季度跟踪底表。', C65:'200 名员工中 110 人居于通勤范围，比例为 55%。',
  C66:'200 名职工中 70 人符合直接雇用与长期合同条件。', C67:'20 家中仅 3 家本地采购金额占比达 80%，企业占比 15%。',
  C68:'管理方采购 100 万元，其中 92 万元向本地企业支付。', C69:'五年占用数据仍缺一期核准。',
};
const naReason = '模拟入驻企业名册含 20 家企业，员工均不超过 250 人，本项适用企业数为零。';

async function openDetails(details) {
  if (!(await details.evaluate(node => node.open))) await details.locator(':scope > summary').click();
}

function criterionCard(page, id) {
  return page.locator('details.criterion[data-id="' + id + '"]');
}

function field(card, name) {
  return card.locator('[data-field="' + name + '"]');
}

async function chooseEvidence(select, labelPart) {
  await select.focus();
  const match = select.locator('option').filter({ hasText: labelPart });
  assert.equal(await match.count(), 1, '证据选择器中应能找到唯一记录：' + labelPart);
  const id = await match.getAttribute('value');
  assert.ok(/^EV-/.test(id));
  await select.selectOption(id);
  return id;
}

async function prepareStandardEvidence(page) {
  await page.goto(base.href, { waitUntil:'domcontentloaded' });
  await page.locator('a[href="/park-standard/#assessment"]:visible').first().click();
  await page.locator('#assessment-project').fill(park);
  await page.locator('#assessment-period').fill(period);
  await page.locator('#assessment-subject').selectOption('2');
  await page.locator('#G15-observation').fill(observed);
  await page.locator('#G15-source').fill(baselineSource);
  const tools = page.locator('fieldset').filter({has:page.locator('#G15-source')}).locator('details.ast-shared');
  await openDetails(tools);
  await tools.getByRole('button', {name:'登记本项证据'}).click();
  const id = (await tools.locator('.ast-shared-result').innerText()).match(/EV-[0-9A-F]+/);
  assert.ok(id, '登记后返回同园区证据编号');
  await page.locator('a[href="/eco-park/#setup"]:visible').last().click();
  return id[0];
}

async function enterAll(page, evidenceId) {
  await page.locator('#domains button[data-domain=all]').waitFor();
  assert.equal(await page.locator('#park-name').inputValue(), park);
  assert.equal(await page.locator('#park-period').inputValue(), period);
  await page.locator('#park-scope').fill(scope);
  await page.locator('#save-context').click();
  await page.locator('#domains button[data-domain=all]').click();
  assert.equal(await page.locator('details.criterion').count(), 51);
  for (const {id} of criteria) {
    const n = Number(id.slice(1)), card = criterionCard(page, id);
    await openDetails(card);
    const current = state(n,false), target = state(n,true);
    await field(card,'current').selectOption(current);
    await field(card,'target').selectOption(target);
    if (current === 'na') {
      await field(card,'naReason').fill(naReason);
      await field(card,'targetNaReason').fill(naReason);
    } else {
      assert.ok(observations[id], id);
      await field(card,'note').fill('虚构核查条目 '+id+'。'+observations[id]);
      assert.equal(await chooseEvidence(card.locator('select[data-action=select-evidence]'), baselineSource), evidenceId);
    }
    await card.locator(':scope > summary').click();
  }
  assert.equal(await page.locator('#current-rate').innerText(),'65.22%');
  assert.equal(await page.locator('#target-rate').innerText(),'82.61%');
  assert.match(await page.locator('#comparison').innerText(),/确认/);
  assert.doesNotMatch(await page.locator('#comparison').innerText(),/17\.39/);
}

async function generateAndReview(page) {
  const card = criterionCard(page,'C37');
  await openDetails(card);
  await openDetails(card.locator('details.opportunity'));
  await field(card,'opportunity').fill(taskName);
  for (const [key,value] of Object.entries({feasibility:'high',benefit:'high',interest:'high'})) {
    await field(card,key).selectOption(value);
  }
  await field(card,'selected').check();
  await field(card,'baseline').fill('虚构评估期废水回用率 30%，30000/100000 m³。');
  await field(card,'goal').fill('到 2026 年底达到至少 50%。');
  await field(card,'owner').fill(taskOwner);
  await field(card,'due').fill('2026-12-31');
  const generate = card.locator('[data-action=generate-task]');
  await generate.click();
  const tasks = page.locator('#tasks details.task-card');
  assert.equal(await tasks.count(),1);
  // Clicking the entry again, or returning to an already-generated item, must not create a duplicate task.
  if (await generate.isEnabled()) await generate.click();
  assert.equal(await tasks.count(),1);
  await openDetails(card);
  await card.locator('button[data-action=new-evidence]').click();
  const add = page.locator('#evidence-form');
  await add.locator('[name=title]').fill(reviewTitle);
  await add.locator('[name=source]').fill(reviewSource);
  await add.locator('[name=observation]').fill(reviewed);
  await add.getByRole('button',{name:'保存并引用证据'}).click();

  const task = page.locator('#tasks details.task-card[data-criterion=C37]');
  await openDetails(task);
  const form = task.locator('form.review-form');
  await form.locator('[name=date]').fill('2026-12-15');
  await form.locator('[name=reviewer]').fill('模拟复核组');
  await form.locator('[name=actual]').fill(reviewed);
  await form.locator('[name=status]').selectOption('closed');
  const reviewId = await chooseEvidence(form.locator('[name=evidence]'), reviewTitle);
  const secondTab = await page.context().newPage();
  try {
    await secondTab.goto(new URL('/eco-park/', base).href, {waitUntil:'domcontentloaded'});
    const otherCriterion = criterionCard(secondTab,'C13');
    await openDetails(otherCriterion);
    const note = field(otherCriterion,'note');
    const observedNote = await note.inputValue();
    await note.fill(observedNote+' 模拟并行复核。');
    await page.waitForFunction(()=>document.getElementById('announce').textContent.includes('其他窗口保存的评估'));
    assert.equal(await form.locator('[name=actual]').inputValue(),reviewed);
    assert.equal(await form.locator('[name=reviewer]').inputValue(),'模拟复核组');
    assert.equal(await form.locator('[name=date]').inputValue(),'2026-12-15');
    assert.equal(await form.locator('[name=status]').inputValue(),'closed');
    assert.equal(await form.locator('[name=evidence]').inputValue(),reviewId);
  } finally { await secondTab.close(); }
  await form.locator('button[type=submit]').click();
  assert.match(await task.innerText(),/已完成/);
  assert.equal(await form.locator('[name=actual]').inputValue(),'');
  assert.equal(await form.locator('[name=evidence]').inputValue(),'');
  assert.equal(await page.locator('#current-rate').innerText(),'65.22%');
  return reviewId;
}

async function verifyMobileAndReverse(page, reviewId) {
  await page.setViewportSize({width:390,height:844});
  await page.reload({waitUntil:'domcontentloaded'});
  assert.equal(await page.locator('#current-rate').innerText(),'65.22%');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth),'手机页面不应超出屏幕宽度');
  await page.locator('a[href="/park-standard/#assessment"]:visible').first().click();
  await page.locator('#assessment-subject').selectOption('2');
  const tools = page.locator('fieldset').filter({has:page.locator('#G12-source')}).locator('details.ast-shared');
  await openDetails(tools);
  assert.equal(await chooseEvidence(tools.locator('select'),reviewTitle),reviewId);
  await tools.getByRole('button',{name:'引用所选'}).click();
  assert.equal(await page.locator('#G12-source').inputValue(),reviewSource);
  assert.equal(await page.locator('#G12-observation').inputValue(),reviewed);
  await page.goto(base.href,{waitUntil:'domcontentloaded'});
  const primary = page.locator('a[href^="/park-upgrade/"]:visible');
  if (await primary.count()) await primary.first().click();
  await page.locator('a[href^="/eco-park/"]:visible').first().click();
  await page.locator('#domains button[data-domain=all]').waitFor();
  assert.equal(await page.locator('#target-rate').innerText(),'82.61%');
}

async function verifyExport(browser, page, baselineId, reviewId) {
  const downloadEvent = page.waitForEvent('download');
  await page.locator('#export-report').click();
  const download = await downloadEvent;
  const filename = path.join(out,path.basename(download.suggestedFilename()));
  assert.match(filename,/\.html?$/i);
  await download.saveAs(filename);
  const reader = await browser.newContext({javaScriptEnabled:false, offline:true, viewport:{width:1000,height:800}});
  try {
    const offlinePage = await reader.newPage();
    await offlinePage.goto(pathToFileURL(filename).href);
    const body = await offlinePage.locator('body').innerText();
    for (const text of [park,period,scope,taskName,taskOwner,reviewed,reviewSource,baselineSource,baselineId,reviewId,
       '65.22%','82.61%','已完成','模拟复核组','2026-12-31']) assert.ok(body.includes(text),'报告缺少 '+text);
    const summary = offlinePage.locator('table').first();
    const currentRow = await summary.locator('tbody tr').nth(0).locator('td').allTextContents();
    const targetRow = await summary.locator('tbody tr').nth(1).locator('td').allTextContents();
    assert.deepEqual(currentRow.slice(1), ['30','8','5','3','5','0','0','46','65.22%']);
    assert.deepEqual(targetRow.slice(1), ['38','4','2','2','5','0','0','46','82.61%']);
    const entries = await offlinePage.locator('table tbody tr td:first-child').allTextContents();
    const reportedIds = entries.map(text=>(text.match(/^(C\d+)\s/)||[])[1]).filter(Boolean);
    assert.deepEqual(reportedIds, criteria.map(c=>c.id));
    const reportRow = offlinePage.locator('tbody tr').filter({has:offlinePage.locator('td:first-child').filter({hasText:/^C37\s/})});
    assert.equal(await reportRow.locator('td').nth(2).innerText(),'部分满足／完全满足');
    const catalog = offlinePage.locator('table').filter({has:offlinePage.getByRole('columnheader',{name:'记录编号'})});
    const evidenceRef = async id => {
      const row = catalog.locator('tbody tr').filter({has:offlinePage.getByRole('cell',{name:id,exact:true})});
      assert.equal(await row.count(),1);
      return row.locator('td').first().innerText();
    };
    const initialRef = await evidenceRef(baselineId), reviewedRef = await evidenceRef(reviewId);
    assert.notEqual(initialRef,reviewedRef);
    const tasks = offlinePage.locator('article').filter({hasText:taskName});
    assert.equal(await tasks.count(),1);
    assert.ok((await tasks.innerText()).includes(reviewed));
    const founding = await tasks.locator('p').filter({hasText:'立项证据'}).innerText();
    assert.ok(founding.includes(initialRef));
    assert.equal(await tasks.locator('tbody tr td:last-child').innerText(),reviewedRef);
    assert.match(await offlinePage.locator('p').filter({hasText:'可比提升空间'}).innerText(),/确认/);
    assert.equal(await offlinePage.locator('script').count(),0);
    return filename;
  } finally { await reader.close(); }
}

(async()=>{
  const browser = await chromium.launch({headless:true,...(process.env.CHROME_EXECUTABLE ? {executablePath:process.env.CHROME_EXECUTABLE} : {})});
  try {
    const context = await browser.newContext({viewport:{width:1366,height:900},acceptDownloads:true,reducedMotion:'reduce'});
    const errors = [];
    const blockedWrites = [];
    await context.route('**/*',route=>{
      const request = route.request();
      if (!['GET','HEAD'].includes(request.method())) {
        blockedWrites.push(request.method()+' '+new URL(request.url()).pathname);
        return route.abort();
      }
      if (new URL(request.url()).origin !== base.origin) return route.abort();
      return route.continue();
    });
    const page = await context.newPage();
    page.on('pageerror',e=>{
      const detail = page.url()+'\n'+(e.stack || e.message);
      errors.push(detail); console.error(detail);
    });
    page.setDefaultTimeout(18000);
    const baselineId = await prepareStandardEvidence(page);
    console.log('已从园区自评登记测试证据，正在填报 51 项。');
    await enterAll(page, baselineId);
    console.log('已核对现状及目标结果，正在验收整改与复评。');
    const reviewId = await generateAndReview(page);
    assert.notEqual(baselineId,reviewId);
    await verifyMobileAndReverse(page,reviewId);
    const report = await verifyExport(browser,page,baselineId,reviewId);
    assert.deepEqual(errors,[]);
    assert.deepEqual(blockedWrites,[]);
    console.log(JSON.stringify({site:base.origin,park,criteria:51,current:'30/46 = 65.22%',target:'38/46 = 82.61%',
      pending:[3,2],task:'EIP-C37',reviewed,sharedEvidence:[baselineId,reviewId],report},null,2));
  } finally { await browser.close(); }
})().catch(e=>{ console.error(e); process.exitCode=1; });
