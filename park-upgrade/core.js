(function (root, factory) {
  if (typeof module === 'object' && module.exports)
    module.exports = factory(require('../eco-park/engine'), require('../park-standard/indicators'));
  else root.UpgradeCore = factory(root.EcoEngine,root.ParkStandardGroups);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (workflow, groups) {
  'use strict';
  const checkpoints = [
    ['D1','对象与责任','流程有明确起止、业务对象、受影响主体、负责人及异常处理责任。','流程图、责任分工、服务清单及对象编码。'],
    ['D2','数据采集','从业务源头记录关键事实，可按编号追溯时间、单位和缺测，并能抽样对账。','同一对象的原始单据、系统记录与抽查记录。'],
    ['D3','线上办理','真实业务从受理到办结持续留痕，能查到积压、退回及线下例外。','连续一段时间的工单、系统日志及例外台账。'],
    ['D4','跨岗协同','上下游岗位按约定交接同一事项，能追查责任、退单原因和处置时间。','跨岗签收、工单流转、抽样访谈与异常处置记录。'],
    ['D5','结果计量','用同口径的基线和当期记录复算业务指标，交代样本、缺测和其他影响因素。','两期业务底表、指标定义、计算过程及受益方核对。'],
    ['D6','复盘与推广','复评结果进入下一轮决策，有结项、调整或扩大应用的依据、负责人和范围。','复评会议记录、验收材料、后续任务或推广决定。']
  ].map(([id,name,criterion,evidence])=>({id,name,criterion,evidence}));
  const stakeholders=groups.map(g=>g.name);
  const standardIndicators=groups.flatMap(g=>g.indicators.map(({id,name})=>({id,name})));
  const statuses={full:'已证实',partial:'部分落实',no:'未落实',pending:'待核',na:'不适用',blank:'未填／待补'};
  const levels={low:'低',medium:'中',high:'高'};
  const taskLabels=workflow.taskLabels;
  const str=v=>typeof v==='string' ? v.trim() : '';
  const plainFormat=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:4,useGrouping:false});
  const smallFormat=new Intl.NumberFormat('zh-CN',{maximumSignificantDigits:4,useGrouping:false});
  const scientificFormat=new Intl.NumberFormat('zh-CN',{notation:'scientific',maximumSignificantDigits:4});
  function fmt(n) {
    const magnitude=Math.abs(n);
    if (magnitude===0) return '0';
    if (magnitude<1e-7 || magnitude>=1e21) return scientificFormat.format(n);
    if (magnitude<0.0001) return smallFormat.format(n);
    return plainFormat.format(n);
  }
  const list=v=>Array.isArray(v) ? v : [];
  function number(v) {
    if (typeof v==='number') return Number.isFinite(v)?v:null;
    const match=/^[+-]?(\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.exec(str(v));
    if (!match) return null;
    const n=Number(v);
    if (!Number.isFinite(n) || (n===0 && /[1-9]/.test(match[1]))) return null;
    return n;
  }
  function createScene(name) {
    const id='SC-'+globalThis.crypto.randomUUID();
    return {id,name:str(name),boundary:'',stakeholders:[],standards:[],problem:'',owner:'',metric:'',unit:'',
      baselinePeriod:'',baseline:'',current:'',target:'',direction:'lower',comparable:false,context:'',
      baseEvidenceIds:[],currentEvidenceIds:[],targetEvidenceIds:[],rows:{},tasks:[]};
  }
  function capability(scene,evidenceList,field='current') {
    return workflow.summarize(checkpoints,scene.rows,field,evidenceList);
  }
  function impact(scene,evidenceList=[]) {
    const result={status:'待核验',detail:'',improvement:null,percent:null,gap:null,achieved:null};
    const byId=new Set(evidenceList.map(e=>e.id));
    const hasEvidence=ids=>list(ids).some(id=>byId.has(id));
    const base=number(scene.baseline), current=number(scene.current), target=number(scene.target);
    const missing=[];
    if (!str(scene.metric)) missing.push('指标定义');
    if (!str(scene.unit)) missing.push('计量单位');
    if (!str(scene.baselinePeriod)) missing.push('基线期间');
    if (!['lower','higher'].includes(scene.direction)) missing.push('改善方向');
    if (base===null || current===null) missing.push('有效的基线值和当期值');
    if (!hasEvidence(scene.baseEvidenceIds) || !hasEvidence(scene.currentEvidenceIds)) missing.push('基线与当期凭据');
    if (missing.length) { result.detail='请补充'+missing.join('、')+'。';return result; }
    if (scene.comparable!==true) {
      result.status='待确认可比性';result.detail='先核对两期对象、统计规则与样本边界，再确认可比性。';return result;
    }
    const sign=scene.direction==='higher'?1:-1;
    const change=current===base ? 0 : (current-base)*sign;
    if (!Number.isFinite(change)) { result.detail='输入的数值超出可计算范围。';return result; }
    result.improvement=change;
    result.percent=base>0 && Number.isFinite(change/base*100) ? change/base*100 : null;
    result.status=change>0?'已改善':change<0?'已退步':'持平';
    const unit=/^(%|％|百分比)$/.test(str(scene.unit))?'个百分点':str(scene.unit);
    const pieces=[change===0?'与基线持平':(change>0?'较基线改善 ':'较基线退步 ')+fmt(Math.abs(change))+' '+unit];
    if (result.percent!==null) pieces.push('相对基线'+(change<0?'退步':'改善')+' '+fmt(Math.abs(result.percent))+'%');
    else pieces.push(base>0?'相对变化率超出可计算范围':'相对变化率无适用的正基线');
    if (target!==null && hasEvidence(scene.targetEvidenceIds)) {
      const gap=(target-current)*sign;
      if (Number.isFinite(gap)) {
        result.gap=Math.max(0,gap);result.achieved=gap<=0;
        pieces.push(result.achieved?'已达到所填目标':'距目标还差 '+fmt(result.gap)+' '+unit);
      }
    } else pieces.push('目标差额待补目标值或目标依据');
    result.detail=pieces.join('，')+'。';return result;
  }
  function makeTask(scene,c) {
    const result=workflow.makeTask(scene,c);
    if (result.created) result.task.id=scene.id+'-'+c.id;
    return result;
  }
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
  const para=(k,v)=>'<p><b>'+esc(k)+'</b>　'+esc(v===''||v==null?'待填':v)+'</p>';
  const table=(headers,rows)=>'<table><thead><tr>'+headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
  function report(project,scene,evidenceList=[]) {
    const result=impact(scene,evidenceList), current=capability(scene,evidenceList), target=capability(scene,evidenceList,'target');
    const rows=scene.rows, tasks=scene.tasks;
    const linked=new Set([...list(scene.baseEvidenceIds),...list(scene.currentEvidenceIds),...list(scene.targetEvidenceIds)]);
    for(const row of Object.values(rows)) list(row.evidenceIds).forEach(id=>linked.add(id));
    for(const t of tasks) {
      list(t.evidenceIds).forEach(id=>linked.add(id));
      for(const r of t.reviews) list(r.evidenceIds).forEach(id=>linked.add(id));
    }
    const ev=evidenceList.filter(item=>linked.has(item.id));
    const evNames=new Map(ev.map((item,i)=>[item.id,'凭证 '+(i+1)]));
    const refs=ids=>list(ids).map(id=>evNames.get(id)||'缺失引用 '+id).join('、')||'—';
    const title='数字化转型升级评估报告';
    let body='<header><small>OpenFlowOne · 园区业务场景评估</small><h1>'+title+'</h1></header>'+
      para('园区与评估期间',project.park+' · '+project.period)+para('业务场景',scene.name)+para('业务边界',scene.boundary)+
      para('受影响主体',list(scene.stakeholders).join('、'))+para('关联团标指标',list(scene.standards).map(id=>{const g=standardIndicators.find(g=>g.id===id);return g?id+' '+g.name:id;}).join('、')||'未关联')+
      para('业务问题',scene.problem)+para('场景负责人',scene.owner)+'<h2>业务成效核验</h2>'+para('指标定义',scene.metric)+para('单位和改善方向',(scene.unit||'待填')+' · '+(scene.direction==='higher'?'越高越好':'越低越好'))+
      table(['期间／用途','填写值','依据'],[['基线 · '+(scene.baselinePeriod||'待填'),scene.baseline,refs(scene.baseEvidenceIds)],['当期 · '+project.period,scene.current,refs(scene.currentEvidenceIds)],['目标',scene.target,refs(scene.targetEvidenceIds)]])+
      para('核验结论',result.status+'。'+result.detail)+para('可比性、样本及其他影响',scene.context)+
      '<h2>场景数字化能力</h2><p>覆盖率＝已证实项数 ÷ 有效适用项数。现状以当期可追溯证据为据。它描述本场景六项检查的完成情况，园区 DTSI 在团标自评中独立计算。</p>';
    body+=table(['状态与期间','已证实／目标完全落实','部分','未落实','待核','不适用','未填或待补','适用','覆盖率'],
      [['现状',current],['目标',target]].map(([name,s])=>[name+' · '+s.phase,s.full,s.partial,s.no,s.pending,s.na,s.blank,s.applicable,s.rate==null?'—':Number(s.rate.toFixed(2))+'%']));
    body+=table(['能力与判定要求','现状／目标','判断与依据','升级机会与选择'],checkpoints.map(c=>{
      const r=rows[c.id]||{};
      const one=workflow.summarize([c],rows,'current',ev);
      const targetOne=workflow.summarize([c],rows,'target',ev);
      const show=(field,summary)=>summary.blank && r[field] ? (statuses[r[field]]||'待核')+'（待补证据或理由）':(statuses[r[field]]||'未填');
      const opportunity=r.opportunity?[r.opportunity,r.selected?'已选':'待选',r.feasibility&&'可行性 '+(levels[r.feasibility]||r.feasibility),r.benefit&&'效益 '+(levels[r.benefit]||r.benefit),r.interest&&'意愿 '+(levels[r.interest]||r.interest)].filter(Boolean).join(' · '):'—';
      return [c.id+' '+c.name+'\n'+c.criterion,show('current',one)+'／'+show('target',targetOne),[r.note,r.current==='na'&&r.naReason,r.target==='na'&&r.targetNaReason,refs(r.evidenceIds)].filter(Boolean).join('\n'),opportunity];
    }));
    body+='<h2>整改任务与历次复评</h2>';
    if(!tasks.length)body+='<p>本场景共 0 项任务。</p>';
    for(const t of tasks) {
      body+='<article><h3>'+esc(t.title)+'</h3>'+para('能力项与状态',t.criterionId+' · '+taskLabels[t.status])+
        para('立项基线',t.baseline)+para('验收目标',t.goal)+para('负责人及期限',t.owner+' · '+t.due)+para('立项证据',refs(t.evidenceIds));
      body+=t.reviews.length?table(['复评日','复核人','实际结果','决定','验证证据'],t.reviews.map(r=>[r.date,r.reviewer,r.actual,taskLabels[r.status],refs(r.evidenceIds)])):'<p>尚无复评记录。</p>';
      body+='</article>';
    }
    body+='<h2>共享证据索引</h2>'+table(['引用','名称','来源与定位','原始观测','证据编号'],ev.map(item=>[evNames.get(item.id),item.title,item.source,item.observation,item.id]));
    body+=para('方法依据','OpenFlowOne 以场景为单位核查业务变化、可比实绩、任务与复评；园区整体数字化自评采用 T/YSZJJ 004—2026。绿色低碳专题另对照 2017 年生态产业园国际框架。')+
      '<p><a href="https://openflowone.hk/park-upgrade/guide.html">OpenFlowOne 使用说明</a> · <a href="https://openflowone.hk/park-standard/">园区标准自评</a></p>';
    return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(scene.name)+' · '+title+'</title><style>body{max-width:1000px;margin:30px auto;padding:0 16px;font:15px/1.65 system-ui,sans-serif;color:#193341}h1,h2,h3{color:#104d60}h2{margin-top:1.8em;border-bottom:2px solid #aac6ca}p{white-space:pre-line;overflow-wrap:anywhere}table{border-collapse:collapse;width:100%;table-layout:fixed}td,th{text-align:left;border:1px solid #bacbd1;padding:7px;vertical-align:top;white-space:pre-line;overflow-wrap:anywhere}th{background:#e4f0ef}a{color:#14556a}@media print{@page{size:A4 landscape;margin:12mm}body{margin:0;max-width:none;font-size:10pt}tr{break-inside:avoid}h2,h3{break-after:avoid}}</style><body>'+body+'</body></html>';
  }
  return {checkpoints,stakeholders,standardIndicators,statuses,createScene,capability,impact,makeTask,reviewTask:workflow.reviewTask,report};
});
