const assert = require('node:assert/strict');

const byId=(page,id)=>page.locator('#'+id);
const tab=(p,id)=>p.locator('[data-tab="'+id+'"]').click();
const setField=(p,key,value)=>p.locator('[data-field="'+key+'"]').fill(value);

async function openDetails(details) {
  if(!await details.evaluate(e=>e.open)) await details.locator(':scope > summary').click();
  return details;
}

function assessmentForms(fixture) {
  const {park, docs, groupScores, dtsi, digitalTask, ecoTask, waterReview,
    rubric='青汐模拟量表 v1，满分一百，逐项核对参照值。', sourcePrefix='青汐演练核查底稿 ',
    performance={baseline:'8',current:'6',target:'4',improvement:25},
    ecoC31='full', ecoRate='2.00%'}=fixture;
  async function addDocument(p,doc) {
    await tab(p,'evidence');
    for(const [i,k] of ['title','source','observation'].entries()) await byId(p,'up-e-'+k).fill(doc[i]);
    await byId(p,'up-e-add').click();
    const entry=p.locator('[data-evidence]').filter({hasText:doc[1]});
    const id=await entry.getAttribute('data-evidence'); assert.match(id,/^EV-[0-9A-F]+$/);return id;
  }
  async function fillScene(p) {
    await setField(p,'boundary','北区公共水务设备，受理到关闭');await setField(p,'owner','园区设施科（模拟）');
    const ids={};
    for(const k of ['base','current','target'])ids[k]=await addDocument(p,docs[k]);
    await tab(p,'impact');
    for(const [k,v] of Object.entries({metric:'同类工单办理用时中位数',unit:'小时',baselinePeriod:'2026 年第三季度（模拟）',baseline:performance.baseline,current:performance.current,target:performance.target}))await setField(p,k,v);
    await p.locator('[data-field=direction]').selectOption('lower');
    for(const [field,id] of Object.entries({baseEvidenceIds:ids.base,currentEvidenceIds:ids.current,targetEvidenceIds:ids.target}))
      await p.locator('[data-refs="'+field+'"] input[value="'+id+'"]').check();
    await p.locator('[data-field=comparable]').check(); assert.ok((await byId(p,'up-impact-result').innerText()).includes('改善 '+performance.improvement+'%'));
    await tab(p,'capability');
    const row=name=>p.locator('[data-row="'+name+'"]');
    for (const [key,status] of [['D2','full'],['D4','partial']]){
      await p.locator('[data-check="'+key+'"]').click();await row('current').selectOption(status);await row('target').selectOption('full');
      await row('note').fill(key==='D2'?'已按水务设备编号采集时间戳':'跨组签收仍有遗漏');
      await p.locator('[data-refs=evidenceIds] input[value="'+ids.current+'"]').check();
    }
    await row('selected').check();
    for(const [k,v] of Object.entries({opportunity:digitalTask,baseline:'当期 '+performance.current+' 小时',goal:'缩短至 '+performance.target+' 小时',owner:'设施科（模拟）',due:'2026-12-31'}))await row(k).fill(v);
    await byId(p,'up-generate').click();
    const task=p.locator('[data-task=D4]');
    await task.locator('[data-review=actual]').fill('一轮观察为 5 小时，保留进行中。');
    await task.locator('[data-review=date]').fill('2026-12-10');await task.locator('[data-review=reviewer]').fill('值班复核员（模拟）');
    await task.locator('[data-review=status]').selectOption('in_progress');
    await task.locator('[data-review-evidence="'+ids.current+'"]').check();await task.locator('[data-review-save]').click();
    assert.equal(await task.locator('.review-line').count(),1);
    return ids;
  }
  async function fillStandard(p,ids) {
    assert.equal(await byId(p,'assessment-project').inputValue(),park);
    await byId(p,'assessment-rubric').fill(rubric);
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
          await byId(p,id+'-source').fill(sourcePrefix+id);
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
  async function fillEco(p,ids) {
    await byId(p,'park-scope').fill('公共水务设施与入驻生产企业，数据均为虚构。');await byId(p,'save-context').click();
    await p.locator('#domains [data-domain=all]').click();
    for(const [id,state] of [['C30','na'],['C31',ecoC31],['C37','partial']]){
      const card=await ecoCard(p,id);
      await card.locator('[data-field=current]').selectOption(state);await card.locator('[data-field=target]').selectOption(state==='na'?'na':'full');
      if(state==='na'){
        for(const key of ['naReason','targetNaReason'])await card.locator('[data-field="'+key+'"]').fill('模拟名录内各企业均少于 250 人。');
      }else{
        await card.locator('[data-field=note]').fill(id==='C31'?'计量覆盖 95%':'本期回用 40%');
        const select=card.locator('[data-action=select-evidence]');await select.focus();await select.selectOption(ids.current);
      }
    }
    assert.equal(await byId(p,'current-rate').innerText(),ecoRate);
    const card=await ecoCard(p,'C37'), opportunity=await openDetails(card.locator('details.opportunity'));
    await opportunity.locator('[data-field=selected]').check();
    for(const [k,v] of Object.entries({opportunity:ecoTask,baseline:'回用率 40%',goal:'至少 50%',owner:'水务组（模拟）',due:'2026-12-31'}))await opportunity.locator('[data-field="'+k+'"]').fill(v);
    await opportunity.locator('[data-action=generate-task]').click();await recordEcoReview(p,waterReview,ids.current,false);
  }
  return {fillScene, fillStandard, fillEco, addDocument, recordEcoReview};
}
module.exports={assessmentForms};
