const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {pathToFileURL} = require('node:url');

const base = new URL('/eco-park/',process.env.BASE_URL || 'http://127.0.0.1:8765');
const out = process.env.EIP_QA_OUT || fs.mkdtempSync(path.join(os.tmpdir(),'eco-continuity-'));
fs.mkdirSync(out,{recursive:true});
const park = '澄江生态园（模拟）', otherPark = '泓泽工业园（模拟）';
const quarter = '2026 第三季度', nextQuarter = '2026 第四季度';
const currentSource = '澄江第三季核验凭证模拟件', nextSource = '澄江第四季核验凭证模拟件';
const draftResult = '第三季复测抽查 47 份，待主管核验。';

async function expand(locator) {
  if (!(await locator.evaluate(el=>el.open))) await locator.locator(':scope>summary').click();
  return locator;
}
async function criterion(page,id) {
  return expand(page.locator('details.criterion[data-id="'+id+'"]'));
}
async function enterScope(page,name,period,scope) {
  await page.locator('#park-name').fill(name);
  await page.locator('#park-period').fill(period);
  await page.locator('#park-scope').fill(scope);
  await page.locator('#save-context').click();
}
async function chooseDraft(page,label) {
  const choice=page.locator('#draft-picker option').filter({hasText:label});
  assert.equal(await choice.count(),1);
  await page.locator('#draft-picker').selectOption(await choice.getAttribute('value'));
}
async function evidence(card,page,source) {
  await card.locator('[data-action=new-evidence]').click();
  const form=page.locator('#evidence-form');
  await form.locator('[name=title]').fill(source);
  await form.locator('[name=source]').fill(source);
  await form.locator('[name=observation]').fill('模拟案例逐条复查。');
  await form.locator('button[type=submit]').click();
}
async function createTask(card,marker) {
  const opportunity=await expand(card.locator('details.opportunity'));
  await opportunity.locator('[data-field=selected]').check();
  const values={opportunity:marker,baseline:'模拟基线',goal:'模拟验收',owner:'模拟负责人',due:'2026-12-31'};
  for (const [key,value] of Object.entries(values)) await opportunity.locator('[data-field='+key+']').fill(value);
  await opportunity.locator('[data-action=generate-task]').click();
}
async function review(page) {
  const card=await expand(page.locator('details.task-card[data-criterion=C12]'));
  return card.locator('form.review-form');
}
async function exportText(page,browser,filename) {
  const event=page.waitForEvent('download');
  await page.locator('#export-report').click();
  const target=path.join(out,filename);
  await (await event).saveAs(target);
  const offline=await browser.newContext({javaScriptEnabled:false,offline:true});
  try {
    const readback=await offline.newPage();
    await readback.goto(pathToFileURL(target).href);
    return await readback.locator('body').innerText();
  } finally {await offline.close();}
}
(async()=>{
  const browser=await chromium.launch(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{});
  try {
    const ctx=await browser.newContext({acceptDownloads:true,reducedMotion:'reduce'});
    await ctx.route('**/*',route=>['GET','HEAD'].includes(route.request().method()) &&
      new URL(route.request().url()).origin===base.origin ? route.continue():route.abort());
    const a=await ctx.newPage(),b=await ctx.newPage(),c=await ctx.newPage();
    await a.goto(base.href);await enterScope(a,park,quarter,'第一批厂区面积核查');
    const entry=await criterion(a,'C12');await evidence(entry,a,currentSource);
    await entry.locator('[data-field=current]').selectOption('full');
    const excluded=await criterion(a,'C13');await excluded.locator('[data-field=current]').selectOption('na');
    await excluded.locator('[data-field=naReason]').fill('本模拟季项目边界不涉及此项。');
    await createTask(entry,'三季度抽查任务');const first=await review(a);
    await first.locator('[name=actual]').fill(draftResult);
    await first.locator('[name=reviewer]').fill('季度复核岗');
    await first.locator('[name=date]').fill('2026-09-29');
    await first.locator('[name=status]').selectOption('in_progress');
    const reviewEvidence=first.locator('[name=evidence]');
    const evidenceId=await reviewEvidence.locator('option').filter({hasText:currentSource}).getAttribute('value');
    await reviewEvidence.selectOption(evidenceId);

    // A concurrent write to the current assessment must not reset B's pending choice of a new period.
    await b.goto(base.href);
    await b.locator('#park-period').fill(nextQuarter);await b.locator('#park-scope').fill('第二批厂区');
    await entry.locator('[data-field=note]').fill('三季度的独立并行记录。');
    await b.waitForFunction(()=>document.querySelector('#announce').textContent.includes('其他窗口保存的评估'));
    assert.equal(await b.locator('#park-period').inputValue(),nextQuarter);
    assert.equal(await b.locator('#park-scope').inputValue(),'第二批厂区');
    await b.locator('#save-context').click();
    const bEntry=await criterion(b,'C12');await evidence(bEntry,b,nextSource);
    await bEntry.locator('[data-field=current]').selectOption('no');
    await createTask(bEntry,'四季度抽查任务');assert.equal(await (await review(b)).locator('[name=actual]').inputValue(),'');
    await c.goto(base.href);await enterScope(c,otherPark,quarter,'仅泓泽模拟设施');

    for (const [page,label,note] of [[a,park+' · '+quarter,'2.00%'],[b,park+' · '+nextQuarter,'0.00%'],[c,otherPark+' · '+quarter,'—']]) {
      await page.reload();
      assert.equal(await page.locator('#summary-context').innerText(),label);
      assert.equal(await page.locator('#current-rate').innerText(),note);
    }
    assert.equal(await c.locator('#task-total').innerText(),'0 项');
    const empty=await criterion(c,'C12');
    await empty.locator('[data-action=select-evidence]').waitFor();
    assert.equal(await empty.locator('[data-action=select-evidence] option').count(),1);

    await chooseDraft(a,park+' · '+nextQuarter);
    assert.equal(await (await review(a)).locator('[name=actual]').inputValue(),'');
    await chooseDraft(a,park+' · '+quarter);
    const resumed=await review(a);
    for(const [name,value] of Object.entries({actual:draftResult,reviewer:'季度复核岗',date:'2026-09-29',status:'in_progress',evidence:evidenceId}))
      assert.equal(await resumed.locator('[name='+name+']').inputValue(),value);
    // Inject a browser-only quota failure for the assessment key. The review must stay pending.
    await a.evaluate(()=>{
      const original=Storage.prototype.setItem;
      window.restoreAssessmentWrites=()=>{Storage.prototype.setItem=original;};
      Storage.prototype.setItem=function(key,value) {
        if(this===localStorage && key.startsWith('openflowone.eco-park.draft.')) throw new DOMException('本地存储空间不足','QuotaExceededError');
        return original.call(this,key,value);
      };
    });
    await resumed.locator('button[type=submit]').click();
    assert.equal(await resumed.locator('[name=actual]').inputValue(),draftResult);
    assert.match(await a.locator('#announce').innerText(),/未保存/);
    const before=await exportText(a,browser,'三季度未提交复评前.html');
    assert.ok(!before.includes(draftResult));
    await a.evaluate(()=>window.restoreAssessmentWrites());
    await resumed.locator('button[type=submit]').click();
    await a.reload();
    assert.equal(await (await review(a)).locator('[name=actual]').inputValue(),'');
    assert.equal(await a.locator('.review-list li').count(),1);
    const reviewed=await exportText(a,browser,'澄江三季度已提交复评.html');
    const other=await exportText(b,browser,'澄江四季度已填报.html');
    const blank=await exportText(c,browser,'泓泽三季度独立档案.html');
    for(const marker of [currentSource,draftResult,'2.00%','三季度抽查任务']) assert.ok(reviewed.includes(marker));
    for(const marker of [nextSource,'四季度抽查任务']) assert.ok(!reviewed.includes(marker));
    for(const marker of [nextSource,'0.00%','四季度抽查任务']) assert.ok(other.includes(marker));
    for(const marker of [currentSource,draftResult,'三季度抽查任务']) assert.ok(!other.includes(marker));
    for(const marker of [currentSource,nextSource,draftResult,'四季度抽查任务']) assert.ok(!blank.includes(marker));
    const partner=await ctx.newPage();
    await partner.goto(base.href);await chooseDraft(partner,park+' · '+quarter);
    const showing=await criterion(a,'C12');
    await showing.locator('[data-action=new-evidence]').click();
    const dialog=a.locator('#evidence-form');
    const added='三季度并行录入的复查底表';
    await dialog.locator('[name=source]').fill(added);
    await dialog.locator('[name=observation]').fill('扫描记录 9 笔');
    const parallel=await criterion(partner,'C13');
    await parallel.locator('[data-field=note]').fill('并行核对后确认边界。');
    await a.waitForFunction(()=>document.querySelector('#announce').textContent.includes('其他窗口保存的评估'));
    assert.equal(await dialog.locator('[name=observation]').inputValue(),'扫描记录 9 笔');
    await dialog.locator('button[type=submit]').click();
    assert.ok((await showing.locator('.ref-list').innerText()).includes(added));
    console.log('三份档案各自刷新、来回切换、跨标签编辑及四次离线导出均通过。三季度 1/50=2.00%，四季度 0/51=0.00%，另园无判断显示 —。');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
