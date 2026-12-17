const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../eco-park/engine');
const criteria = require('../eco-park/criteria');
const evidence = [{id:'water',title:'水量台账',source:'虚构档案 A',observation:'回用率 30%'}];

function rowsFrom(current,target) {
  return Object.fromEntries(criteria.map((c,i) => [c.id,{
    current:current[i],target:target[i],note:'本期判断',evidenceIds:['water'],naReason:'本期无此业务',targetNaReason:'同一范围'
  }]));
}
function counts(f,p,n,q,a) {
  return [[f,'full'],[p,'partial'],[n,'no'],[q,'pending'],[a,'na']].flatMap(([count,label])=>Array(count).fill(label));
}

test('五种状态独立计数，目标与实绩区分；过渡结果保留未知项在分母',()=>{
  const rows=rowsFrom(counts(30,8,5,3,5),counts(38,4,2,2,5));
  const current=E.summarize(criteria,rows,'current',evidence);
  const future=E.summarize(criteria,rows,'target',evidence);
  assert.deepEqual([current.full,current.partial,current.no,current.pending,current.na,current.blank,current.applicable,current.answered],[30,8,5,3,5,0,46,51]);
  assert.equal(current.rate.toFixed(2),'65.22');
  assert.equal(future.rate.toFixed(2),'82.61');
  assert.equal(current.phase,'待确认');
  assert.equal(E.compare(criteria,rows,evidence).comparable,false);
  rows.C12.evidenceIds=['another-period'];
  const partial=E.summarize(criteria,rows,'current',evidence);
  assert.deepEqual([partial.full,partial.blank,partial.unsupported,partial.applicable],[29,1,1,46]);
  assert.equal(partial.phase,'阶段结果');
});

test('未填、全不适用、全待确认、真实零达标、错误状态以及无理由的排除',()=>{
  const repeat=s=>Array(51).fill(s);
  const blank=E.summarize(criteria,{});
  assert.equal(blank.rate,null);
  assert.equal(blank.blank,51);
  for(const [status,phase] of [['na','无适用项'],['pending','待确认']]){
    const result=E.summarize(criteria,rowsFrom(repeat(status),[]),'current',evidence);
    assert.equal(result.rate,null);assert.equal(result.phase,phase);
  }
  const zero=E.summarize(criteria,rowsFrom(repeat('no'),[]),'current',evidence);
  assert.equal(zero.rate,0);assert.equal(zero.phase,'填报完成');
  const some={C12:{current:'na',target:'na'},C13:{current:'yes'},C14:{current:'full',evidenceIds:[]}};
  const both=E.summarize(criteria,some,'current',evidence);
  assert.deepEqual([both.blank,both.unsupported,both.na,both.applicable,both.rate],[51,1,0,51,null]);
  assert.equal(E.summarize(criteria,some,'target',evidence).na,0);
});

test('总分母相同但适用条目不同不作提升对比',()=>{
  const rows=rowsFrom(counts(35,6,5,0,5),counts(40,4,2,0,5));
  assert.equal(E.compare(criteria,rows,evidence).points.toFixed(2),'10.87');
  [rows.C12.target,rows.C69.target]=[rows.C69.target,rows.C12.target];
  assert.equal(E.compare(criteria,rows,evidence).comparable,false);
});

test('选中的项目单次生成，保留立项快照和历次验收，结项需要证据',()=>{
  const p=E.createProject({park:'模拟',period:'2026'}), c=criteria.find(c=>c.id==='C37');
  p.rows[c.id]={opportunity:'建设回用支线'};
  assert.throws(()=>E.makeTask(p,c),/选中/);
  const row=p.rows[c.id];row.selected=true;assert.throws(()=>E.makeTask(p,c),/基线/);
  Object.assign(row,{baseline:'30%',goal:'50%',owner:'运营方',due:'2027-02-30',evidenceIds:['water']});
  assert.throws(()=>E.makeTask(p,c),/日期/);row.due='2027-03-31';
  const {task,created}=E.makeTask(p,c);assert.equal(created,true);
  assert.equal(E.makeTask(p,c).created,false);assert.equal(p.tasks.length,1);
  row.goal='55%';assert.equal(task.goal,'50%');assert.equal(task.criterionId,'C37');
  const form={date:'2027-03-13',reviewer:'模拟复核员',actual:'48%',status:'in_progress',evidenceIds:['water']};
  E.reviewTask(task,form);assert.equal(task.reviews.length,1);
  assert.throws(()=>E.reviewTask(task,{...form,status:'closed',evidenceIds:[]}),/证据/);
  E.reviewTask(task,{...form,date:'2027-03-31',status:'closed',actual:'52%'});
  assert.equal(task.reviews.length,2);assert.equal(task.status,'closed');
  assert.throws(()=>E.reviewTask(task,{...form,date:'2027-02-20'}),/早于/);
});

test('离线报告包含全部准则、证据引用和当前计数，安全输出用户填写的文本',()=>{
  const p=E.createProject({park:'<script>模拟</script>',period:'2026',scope:'园区边界'});
  p.rows=rowsFrom(counts(30,8,5,3,5),counts(38,4,2,2,5));
  const html=E.report(p,criteria,[...evidence,{id:'unused',source:'无关证据请勿导出'}]);
  for(const c of criteria) assert.ok(html.includes(c.id+' '+c.name));
  assert.match(html,/65\.22%/);assert.match(html,/82\.61%/);
  assert.ok(html.includes('虚构档案 A'));assert.ok(!html.includes('无关证据请勿导出'));
  assert.ok(html.includes('&lt;script&gt;模拟&lt;/script&gt;'));assert.ok(!html.includes('<script>'));
});
