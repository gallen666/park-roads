const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const core = require('../park-upgrade/core');
const registry = require('../park-standard/indicators');

const evidence = ['base','now','plan','verification'].map(id => ({
  id, title: id, source: '模拟台账', observation: '复核记录'
}));
function assessment(overrides = {}) {
  return Object.assign(core.createScene('模拟工单'), {
    metric:'报修时长中位数', unit:'小时', baselinePeriod:'第三季度', comparable:true,
    baseline:20, current:'12', target:'10', baseEvidenceIds:['base'],
    currentEvidenceIds:['now'], targetEvidenceIds:['plan']
  }, overrides);
}

test('六项场景能力与 35 个园区指标独立，引用权威指标编号与名称', () => {
  assert.equal(core.checkpoints.length,6);
  assert.equal(new Set(core.checkpoints.map(c => c.id)).size,6);
  assert.deepEqual(core.stakeholders,registry.map(group => group.name));
  assert.equal(core.stakeholders.length,7);
  assert.equal(core.standardIndicators.length,35);
  assert.equal(core.standardIndicators.find(g=>g.id==='G12').name,'数字化运营效率提升率');
  const s=assessment();
  core.checkpoints.forEach((c,i) => {
    s.rows[c.id]={current:['full','full','full','full','partial','pending'][i],target:'full',evidenceIds:['now']};
  });
  assert.equal(core.capability(s,evidence).rate.toFixed(2),'66.67');
  assert.equal(core.capability(s,evidence,'target').rate,100);
  assert.equal(core.capability(s,[]).rate,null);
  assert.equal(core.capability(s,evidence.slice(0,1)).blank,5);
  assert.match(core.report({park:'示例园',period:'本期'},s,evidence),/66\.67%/);
});

test('两期可比实绩、正负方向和目标依据分别核验', () => {
  for(const [changes,expected] of [
    [{},['已改善',8,40,2,false]],
    [{unit:'%', direction:'higher',baseline:60,current:75,target:70},['已改善',15,25,0,true]],
    [{baseline:20,current:22},['已退步',-2,-10,12,false]],
    [{baseline:'0',current:2,target:1,direction:'higher'},['已改善',2,null,0,true]],
    [{baseline:-1,current:0,target:1,direction:'higher'},['已改善',1,null,1,false]],
    [{current:'20',target:'20'},['持平',0,0,0,true]],
    [{targetEvidenceIds:['different-park']},['已改善',8,40,null,null]],
    [{target:''},['已改善',8,40,null,null]],
  ]) {
    const r=core.impact(assessment(changes),evidence);
    assert.deepEqual([r.status,r.improvement,r.percent,r.gap,r.achieved],expected);
  }
  assert.match(core.impact(assessment({unit:'%',direction:'higher',baseline:60,current:75}),evidence).detail,/15 个百分点/);
  for (const invalid of [{baseline:''},{baseline:' '},{current:Infinity},{current:'x'},
    {current:null},{currentEvidenceIds:['different-project']},{baseEvidenceIds:[]},{metric:''},{unit:''},{baselinePeriod:''},
    {baseline:'-1'+'0'.repeat(308),current:'1'+'0'.repeat(308)},{direction:'unknown'}]) {
    assert.equal(core.impact(assessment(invalid),evidence).improvement,null);
  }
  assert.equal(core.impact(assessment({comparable:false}),evidence).status,'待确认可比性');
});

test('合法科学计数法可复算，极小的非零改善和目标差额在工作台与报告中清楚可见', () => {
  const scene=assessment({baseline:'4e1',current:'4.000001E+1',target:'40.00002',unit:'％',direction:'higher'});
  const result=core.impact(scene,evidence);
  assert.equal(result.status,'已改善');
  assert.ok(result.improvement>0 && result.gap>0 && result.achieved===false);
  for (const detail of [result.detail,core.report({park:'模拟',period:'当期'},scene,evidence)]) {
    assert.match(detail,/改善 0\.00001 个百分点/);
    assert.match(detail,/相对基线改善 0\.000025%/);
    assert.match(detail,/距目标还差 0\.00001 个百分点/);
  }
  const tiny=core.impact(assessment({baseline:'0e100',current:'2e-200',target:'3e-200',direction:'higher'}),evidence);
  assert.match(tiny.detail,/改善 2E-200 小时/);
  assert.match(tiny.detail,/距目标还差 1E-200 小时/);
  assert.equal(core.impact(assessment({baseline:'4E+1',current:'4.0e1',target:40}),evidence).status,'持平');
  for (const input of ['1e','0x28','1e309','1e-9999','Infinity']) {
    assert.equal(core.impact(assessment({baseline:input}),evidence).improvement,null);
  }
  const overflow=core.impact(assessment({baseline:'1e-308',current:'1e308',direction:'higher'}),evidence);
  assert.equal(overflow.percent,null);
  assert.match(overflow.detail,/相对变化率超出可计算范围/);
});

test('按场景生成任务、冻结立项底稿并保留具名复评，报告只含所引用的凭据', () => {
  const c=core.checkpoints[3], a=assessment(), b=assessment();
  const row={current:'partial',target:'full',selected:true,opportunity:'<派工>',baseline:'12 小时',
    goal:'≤10 小时',owner:'值班长',due:'2027-03-31',evidenceIds:['now']};
  a.rows[c.id]={...row};b.rows[c.id]={...row};
  const first=core.makeTask(a,c);
  assert.notEqual(core.makeTask(b,c).task.id,first.task.id);
  assert.equal(core.makeTask(a,c).created,false);
  a.rows[c.id].goal='新目标';
  assert.equal(first.task.goal,'≤10 小时');
  assert.throws(()=>core.reviewTask(first.task,{reviewer:'复核员',date:'2027-03-26',actual:'9 小时',status:'closed'}),/证据/);
  core.reviewTask(first.task,{reviewer:'复核员',date:'2027-03-26',actual:'9 小时',status:'closed',evidenceIds:['verification']});
  const html=core.report({park:'园区',period:'第四季度'},a,[...evidence,{id:'unlinked',title:'无关保密材料'}]);
  assert.match(html,/&lt;派工&gt;/);assert.match(html,/9 小时/);assert.match(html,/verification/);
  assert.doesNotMatch(html,/无关保密材料|<派工>|<script/);
});

test('指南提供 17 字段和横版底稿，展示从生态到数字化业务的转换示例', () => {
  const html=readFileSync(require.resolve('../park-upgrade/guide.html'),'utf8');
  const dictionary=html.split('id="field-list"')[1].split('<tbody>')[1].split('</tbody>')[0];
  assert.equal((dictionary.match(/<tr>/g)||[]).length,17);
  const heading=html.split('class="matrix"')[1].split('</thead>')[0];
  assert.equal((heading.match(/<th>/g)||[]).length,17);
  for(const item of ['C37','C31','C49','15 个百分点','66.67%','40%']) assert.ok(html.includes(item));
});
