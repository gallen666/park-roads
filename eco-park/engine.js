(function (root, factory) {
  const engine = factory();
  if (typeof module === 'object' && module.exports) module.exports = engine;
  else root.EcoEngine = engine;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const domains = { management: '园区管理', environment: '环境绩效', social: '社会绩效', economy: '经济绩效' };
  const labels = { full: '完全满足', partial: '部分满足', no: '不满足', pending: '待确认', na: '不适用', blank: '未填或待补' };
  const taskLabels = { open: '待整改', in_progress: '进行中', closed: '已完成' };
  const levels = {low:'低',medium:'中',high:'高'};
  const text = value => typeof value === 'string' ? value.trim() : '';
  const ids = values => Array.isArray(values) ? [...new Set(values.map(text).filter(Boolean))] : [];
  const dateValid = date => /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    Number.isFinite(Date.parse(date+'T00:00:00Z')) && new Date(date+'T00:00:00Z').toISOString().slice(0,10) === date;
  const isJudgment = status => ['full','partial','no'].includes(status);

  function createProject({park = '', period = '', scope = ''} = {}) {
    return {park:text(park), period:text(period), scope:text(scope), rows:{}, tasks:[]};
  }

  function classification(row, field, validIds) {
    const raw = row[field];
    if (!Object.hasOwn(labels, raw) || raw === 'blank') return 'blank';
    if (raw === 'na' && !text(row[field === 'current' ? 'naReason' : 'targetNaReason'])) return 'blank';
    if (field === 'current' && isJudgment(raw) && !ids(row.evidenceIds).some(id => !validIds || validIds.has(id))) return 'blank';
    return raw;
  }

  function summarize(criteria, rows = {}, field = 'current', evidenceList) {
    const validIds = evidenceList ? new Set(evidenceList.map(item => item.id)) : null;
    const s = {total:criteria.length, full:0, partial:0, no:0, pending:0, na:0, blank:0, unsupported:0};
    for (const {id} of criteria) {
      const row = rows[id] || {};
      const code = classification(row, field, validIds);
      s[code]++;
      if (field === 'current' && code === 'blank' && isJudgment(row[field])) s.unsupported++;
    }
    s.applicable = s.total - s.na;
    s.answered = s.total - s.blank;
    s.rate = s.applicable && s.full+s.partial+s.no > 0 ? 100*s.full/s.applicable : null;
    if (!s.answered) s.phase = s.unsupported ? '待补证据' : '待填报';
    else if (!s.applicable) s.phase = '无适用项';
    else if (s.blank) s.phase = '阶段结果';
    else if (s.pending) s.phase = '待确认';
    else s.phase = '填报完成';
    return s;
  }

  function compare(criteria, rows = {}, evidenceList) {
    const current = summarize(criteria,rows,'current',evidenceList);
    const target = summarize(criteria,rows,'target',evidenceList);
    if (current.rate === null || target.rate === null || current.blank || target.blank || current.pending || target.pending)
      return {comparable:false, points:null, reason:'完整填报并确认两期的适用项后计算差额。'};
    if (criteria.some(({id}) => (rows[id].current === 'na') !== (rows[id].target === 'na')))
      return {comparable:false, points:null, reason:'两期适用条款不同，请先核对逐项范围。'};
    return {comparable:true, points:target.rate-current.rate, reason:''};
  }

  function makeTask(project, criterion) {
    const existing = project.tasks.find(t => t.criterionId === criterion.id);
    if (existing) return {task:existing,created:false};
    const row = project.rows[criterion.id] || {};
    if (!row.selected) throw new Error('请先选中这项改造机会。');
    const fields = {opportunity:'改造项目',baseline:'基线',goal:'目标',owner:'责任人',due:'截止日期'};
    const missing = Object.keys(fields).filter(k=>!text(row[k])).map(k=>fields[k]);
    if (missing.length) throw new Error('请补充'+missing.join('、')+'。');
    if (!dateValid(row.due)) throw new Error('请输入有效的截止日期。');
    const task = {id:'EIP-'+criterion.id,criterionId:criterion.id,title:text(row.opportunity),
      baseline:text(row.baseline),goal:text(row.goal),owner:text(row.owner),due:text(row.due),
      evidenceIds:ids(row.evidenceIds),status:'open',reviews:[],createdAt:new Date().toISOString()};
    project.tasks.push(task);
    return {task,created:true};
  }

  function reviewTask(task, entry) {
    const status = entry.status;
    const date = text(entry.date), reviewer = text(entry.reviewer), actual = text(entry.actual);
    const evidenceIds = ids(entry.evidenceIds);
    if (!dateValid(date) || !reviewer || !actual || !Object.hasOwn(taskLabels,status))
      throw new Error('请填写有效复评日期、复核人、实际结果和任务状态。');
    if (status === 'closed' && !evidenceIds.length) throw new Error('请关联验收证据后再完成任务。');
    if (task.reviews.length && date < task.reviews[task.reviews.length-1].date) throw new Error('复评日期不能早于上一次记录。');
    const review = {date,reviewer,actual,status,evidenceIds};
    task.reviews.push(review);
    task.status=status;
    return review;
  }

  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[ch]);
  const pct = value => value == null ? '—' : value.toFixed(2)+'%';
  const paragraph = (name,value) => '<p><b>'+esc(name)+'</b>　'+esc(value || '待填')+'</p>';
  const table = (headers, values) => '<table><thead><tr>'+headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+
    values.map(row=>'<tr>'+row.map(cell=>'<td>'+esc(cell)+'</td>').join('')+'</tr>').join('')+'</tbody></table>';

  function report(project, criteria, evidenceList = []) {
    const rows = project.rows, domainNames = Object.entries(domains);
    const referenced = new Set();
    Object.values(rows).forEach(r=>ids(r.evidenceIds).forEach(id=>referenced.add(id)));
    project.tasks.forEach(t=>{
      ids(t.evidenceIds).forEach(id=>referenced.add(id));
      t.reviews.forEach(r=>ids(r.evidenceIds).forEach(id=>referenced.add(id)));
    });
    const evidence = evidenceList.filter(item=>referenced.has(item.id));
    const evidenceNames = new Map(evidence.map((item,index)=>[item.id,'凭证 '+(index+1)]));
    const refs = list => ids(list).map(id=>evidenceNames.get(id)||'缺失引用 '+id).join('、');
    const set = new Set(evidenceNames.keys());
    const now = summarize(criteria,rows,'current',evidence), future = summarize(criteria,rows,'target',evidence);
    const difference = compare(criteria,rows,evidence);
    const title = '生态产业园评估与整改报告';
    const comparison = difference.comparable ? difference.points.toFixed(2)+' 个百分点（目标减现状）' : difference.reason;
    let body = '<header><small>OpenFlowOne · 园区生态绩效评估与整改方法</small><h1>'+title+'</h1></header>'+
      paragraph('园区',project.park)+paragraph('评估期间',project.period)+paragraph('评估边界',project.scope)+
      paragraph('导出时间',new Date().toISOString().replace('T',' ').slice(0,19)+' UTC')+
      '<h2>评估结果</h2>'+paragraph('现状',now.phase)+paragraph('目标',future.phase)+
      '<p>完全满足率＝完全满足项数 ÷（全部基准数 − 有理由的不适用项数）。部分满足、待确认和未填项均留在分母。现状的实质判断须有同一园区、同期证据。尚无实质判断或没有适用项时以“—”表示。</p>';
    const summaryRow = (label,s)=>[label,s.full,s.partial,s.no,s.pending,s.na,s.blank,s.unsupported,s.applicable,pct(s.rate)];
    body += table(['范围','完全','部分','不满足','待确认','不适用','未填／待补','其中缺证','适用数','完全满足率'],
      [summaryRow('总体现状',now),summaryRow('总体目标',future),...domainNames.map(([id,name])=>summaryRow(name+'现状',summarize(criteria.filter(c=>c.domain===id),rows,'current',evidence)))]);
    body+=paragraph('可比提升空间',comparison)+'<h2>逐项判断</h2>';
    const stateText = (row,field)=>{
      const code = classification(row,field,set);
      if (code==='blank' && Object.hasOwn(labels,row[field]) && row[field]!=='blank')
        return labels[row[field]]+'（待补'+(row[field]==='na'?'理由':'证据')+'，暂列未填）';
      return labels[code];
    };
    for (const [domain,name] of domainNames) {
      body+='<h3>'+esc(name)+'</h3>'+table(['条款／类型','判定要求','现状／目标','判断记录与证据','改造机会'],
        criteria.filter(c=>c.domain===domain).map(c=>{
          const r=rows[c.id]||{};
          const notes=[r.note,r.current==='na' && '现状不适用理由：'+(r.naReason||'待补'),r.target==='na' && '目标不适用理由：'+(r.targetNaReason||'待补'),refs(r.evidenceIds)].filter(Boolean).join('\n');
          const selection=r.opportunity ? [r.opportunity,r.selected?'已选':'待选',levels[r.feasibility] && '可行性 '+levels[r.feasibility],levels[r.benefit] && '效益 '+levels[r.benefit],levels[r.interest] && '意愿 '+levels[r.interest]].filter(Boolean).join(' · ') : '—';
          return [c.id+' '+c.name+'\n'+(c.kind==='prerequisite'?'先决条件':'绩效指标'),c.criterion,stateText(r,'current')+'／'+stateText(r,'target'),notes||'—',selection];
        }));
    }
    body+='<h2>整改任务与复评</h2>';
    if (!project.tasks.length) body+='<p>本次共 0 项整改任务。</p>';
    for (const t of project.tasks) {
      body+='<article><h3>'+esc(t.id)+'　'+esc(t.title)+'</h3>'+paragraph('关联条款与状态',t.criterionId+' · '+(taskLabels[t.status]||'待复核'))+
        paragraph('基线',t.baseline)+paragraph('目标',t.goal)+paragraph('负责人及期限',t.owner+' · '+t.due)+paragraph('立项证据',refs(t.evidenceIds)||'尚未关联');
      body+= t.reviews.length ? table(['复评日期','复核人','实际结果','状态','本次证据'],
        t.reviews.map(r=>[r.date,r.reviewer,r.actual,taskLabels[r.status],refs(r.evidenceIds)||'—'])) : '<p>尚无复评记录。</p>';
      body+='</article>';
    }
    body+='<h2>关联证据目录</h2>'+table(['引用','证据名称','证据出处','原始观测','记录编号'],evidence.map(item=>[evidenceNames.get(item.id),item.title,item.source,item.observation,item.id]));
    body+='<h2>方法与基准来源</h2><p>OpenFlowOne 的工作流程涵盖范围界定、共享取证、逐项判断与整改复评。生态基准参照 UNIDO、世界银行集团与 GIZ 的 2017 年国际框架及 UNIDO 2019 年 4 月 V2 评估工具。数字化园区自评独立核算。</p><p><a href="https://hub.unido.org/eco-industrial-parks-tools">UNIDO 生态产业园工具目录</a> · <a href="https://documents.worldbank.org/en/publication/documents-reports/documentdetail/429091513840815462">2017 年国际框架</a></p>';
    return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(project.park)+' · '+title+'</title><style>'+
      'body{max-width:1050px;margin:32px auto;padding:0 18px;font:15px/1.65 system-ui,sans-serif;color:#183344}h1,h2,h3{color:#104d59}h2{border-bottom:2px solid #92c3bc;margin-top:2em}p{margin:.45em 0;white-space:pre-wrap;overflow-wrap:anywhere}table{width:100%;border-collapse:collapse;margin:12px 0;table-layout:fixed}td,th{padding:7px;text-align:left;vertical-align:top;border:1px solid #b7cbd0;overflow-wrap:anywhere;white-space:pre-line}th{background:#e7f2f1}a{color:#115e67}@media(max-width:600px){body{margin:16px auto;padding:0 9px}td,th{padding:3px;font-size:11px}}@media print{@page{size:A4 landscape;margin:12mm}body{max-width:none;margin:0;font-size:10pt}tr{break-inside:avoid}thead{display:table-header-group}h2,h3{break-after:avoid}}'+
      '</style></head><body>'+body+'</body></html>';
  }
  return {createProject,summarize,compare,makeTask,reviewTask,report,domains,labels,taskLabels};
});
