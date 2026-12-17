(function(root,factory){
  const api=factory();
  if(typeof module==='object' && module.exports) module.exports=api;
  else root.ParkBackupSchema=api;
})(globalThis,function(){
  'use strict';
  const format='openflowone.park-archive', version=1, MAX_BYTES=32*1024*1024;
  const gid=/^G(?:[1-9]|[12][0-9]|3[0-5])$/, did=/^D[1-6]$/;
  const cid=/^C(?:1[2-79]|2[013-8]|3[0-9]|4[0-35689]|5[0-8]|6[0-35-9])$/;
  const evidenceId=/^EV-[0-9A-F]{16}(?:-[1-9]\d*)?$/;
  const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
  const criterionStates=['','full','partial','no','pending','na'];
  const taskStates=['open','in_progress','closed'];
  const rowStrings=['current','target','naReason','targetNaReason','note','opportunity','baseline','goal','owner','due','feasibility','benefit','interest'];
  const recordFields=['source','observation','evidenceId','observationFromEvidence'];
  const sceneStrings=['name','boundary','problem','owner','metric','unit','baselinePeriod','baseline','current','target','direction','context'];
  const refFields=['baseEvidenceIds','currentEvidenceIds','targetEvidenceIds'];
  const valid=(check,msg)=>{if(!check)throw Error('档案校验失败：'+msg+'。');};
  const obj=v=>v!==null && typeof v==='object' && !Array.isArray(v) && Object.getPrototypeOf(v)===Object.prototype;
  const text=v=>typeof v==='string';
  const filled=v=>text(v) && v.trim().length>0;
  const bool=v=>typeof v==='boolean';
  const arr=v=>Array.isArray(v);
  const sceneId=id=>text(id) && id.startsWith('SC-') && uuid.test(id.slice(3));
  const has=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
  const date=v=>text(v) && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v+'T00:00:00.000Z')) && new Date(v+'T00:00:00.000Z').toISOString().slice(0,10)===v;
  const timestamp=v=>text(v) && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString()===v;
  function shape(o,allowed,required=[]) {
    valid(obj(o) && Object.keys(o).every(k=>allowed.includes(k)) && required.every(k=>has(o,k)),'记录结构不符');
  }
  function unique(items,identify,label) {
    valid(Array.isArray(items),label+'应为列表');
    const ids=new Set();
    for(const item of items){
      const id=identify(item);valid(!ids.has(id),label+'含重复编号');ids.add(id);
    }
    return ids;
  }
  function scope(s) {
    shape(s,['park','period'],['park','period']);
    valid([s.park,s.period].every(v=>filled(v) && v===v.trim()),'园区或评估期间无效');
  }
  function standardRecord(r,allowScore=false) {
    shape(r,allowScore?[...recordFields,'score','basis']:recordFields);
    for(const [k,v] of Object.entries(r)){
      if(k==='observationFromEvidence')valid(bool(v),'团标凭证标记无效');
      else if(k==='evidenceId')valid(v==='' || text(v) && evidenceId.test(v),'团标凭证编号无效');
      else valid(text(v),'团标观测、分数或依据无效');
    }
  }
  function slotValue(slot,v) {
    valid(text(slot),'团标字段无效');
    const [id,field,...rest]=slot.split('.');
    valid(slot==='rubric' || gid.test(id) && ['score','basis','record'].includes(field) && !rest.length,'未知团标字段');
    if(v===null)return;
    if(field==='record')standardRecord(v);
    else valid(text(v),'团标字段值无效');
  }
  function fieldRevision(slot,entry,minimum) {
    shape(entry,['value','revision'],['value','revision']);
    valid(Number.isSafeInteger(entry.revision) && entry.revision>=minimum,'团标字段版本无效');
    slotValue(slot,entry.value);
  }
  function standard(standard,s) {
    if(standard===null)return;
    shape(standard,['base','revisions'],['base','revisions']);
    const b=standard.base;
    shape(b,['project','period','rubric','rows','evidenceVersion'],['project','period','rubric','rows']);
    valid(b.project===s.park && b.period===s.period && text(b.rubric) && obj(b.rows),'团标档案范围或内容不符');
    valid(!has(b,'evidenceVersion') || b.evidenceVersion===0 || b.evidenceVersion===1,'团标凭证版本无效');
    for(const [id,row] of Object.entries(b.rows)){valid(gid.test(id),'未知团标指标');standardRecord(row,true);}
    unique(standard.revisions,r=>{
      shape(r,['writer','fields'],['writer','fields']);
      valid(text(r.writer) && uuid.test(r.writer) && obj(r.fields),'团标修订标识无效');
      for(const [slot,entry] of Object.entries(r.fields))fieldRevision(slot,entry,1);
      return r.writer;
    },'团标修订');
  }
  function check(bundle) {
    shape(bundle,['format','version','exportedAt','scope','data','sha256'],['format','version','exportedAt','scope','data','sha256']);
    valid(bundle.format===format && bundle.version===version,'无法识别的档案类型或版本');
    valid(timestamp(bundle.exportedAt),'生成时间无效');
    valid(text(bundle.sha256) && /^[0-9a-f]{64}$/.test(bundle.sha256),'缺少有效的完整性校验值');
    scope(bundle.scope);
    const d=bundle.data, keys=['standard','eco','scenes','evidence','pending'];
    shape(d,keys,keys);standard(d.standard,bundle.scope);
    const evidence=unique(d.evidence,e=>{
      shape(e,['id','title','source','observation'],['id','title','source','observation']);
      valid(text(e.id) && evidenceId.test(e.id) && text(e.title) && filled(e.source) && text(e.observation),'凭证内容无效');return e.id;
    },'凭证');
    const warnings=[], missing=new Set();
    function refs(ids) {
      unique(ids,id=>{valid(text(id) && evidenceId.test(id),'凭证引用编号无效');if(!evidence.has(id))missing.add(id);return id;},'凭证引用');
    }
    function slotsRefs(slot,v) {if(slot.endsWith('.record') && v?.evidenceId)refs([v.evidenceId]);}
    if(d.standard) {
      for(const row of Object.values(d.standard.base.rows))if(row.evidenceId)refs([row.evidenceId]);
      for(const r of d.standard.revisions)for(const [k,e] of Object.entries(r.fields))slotsRefs(k,e.value);
    }
    const recovery=d.pending;
    const totals={standardRows:0,evidence:evidence.size,scenes:0,ecoRows:0,tasks:0,reviews:0,pending:0};
    if(d.standard) {
      const effective=new Map(Object.entries(d.standard.base.rows).map(([id,row])=>[id,{...row}]));
      const latest=new Map(), overlaps=new Set();
      for(const {writer,fields} of d.standard.revisions)for(const [slot,entry] of Object.entries(fields)){
        const prior=latest.get(slot);
        if(!prior || entry.revision>prior.revision){
          latest.set(slot,{...entry,writer});overlaps.delete(slot);
        }else if(entry.revision===prior.revision){
          if(JSON.stringify(entry.value)!==JSON.stringify(prior.value))overlaps.add(slot);
          if(writer>prior.writer)latest.set(slot,{...entry,writer});
        }
      }
      for(const [slot,{value}] of latest){
        if(slot==='rubric')continue;
        const [id,field]=slot.split('.'), row=effective.get(id)||{};
        if(field==='record'){
          for(const k of recordFields)delete row[k];
          Object.assign(row,value||{});
        }else row[field]=value;
        effective.set(id,row);
      }
      totals.standardRows=[...effective.values()].filter(row=>Object.values(row).some(v=>typeof v==='string' && v.trim())).length;
      if(overlaps.size)warnings.push('团标有 '+overlaps.size+' 个字段出现同版本的不同修订，已保留各份输入，需在团标自评中确认。');
    }
    const taskFields=['id','criterionId','title','baseline','goal','owner','due','evidenceIds','status','reviews','createdAt'];
    function assessment(project,criteria,taskPrefix) {
      valid(obj(project.rows),'指标集无效');
      for(const [id,row] of Object.entries(project.rows)){
        valid(criteria.test(id),'未知评估指标 '+id);shape(row,[...rowStrings,'selected','evidenceIds']);
        for(const k of rowStrings)if(has(row,k))valid(text(row[k]),'评估字段应为文字');
        for(const k of ['current','target'])if(has(row,k))valid(criterionStates.includes(row[k]),'未知评估状态');
        for(const k of ['feasibility','benefit','interest'])if(has(row,k))valid(['','high','medium','low'].includes(row[k]),'未知改造机会等级');
        if(has(row,'selected'))valid(bool(row.selected),'项目选择标记无效');
        if(has(row,'evidenceIds'))refs(row.evidenceIds);
      }
      unique(project.tasks,t=>{
        shape(t,taskFields,taskFields);
        valid(text(t.criterionId) && criteria.test(t.criterionId) && t.id===taskPrefix+'-'+t.criterionId,'整改任务归属不符');
        valid(['title','baseline','goal','owner'].every(k=>filled(t[k])) && date(t.due) && timestamp(t.createdAt) && taskStates.includes(t.status),'整改任务内容无效');
        refs(t.evidenceIds);valid(arr(t.reviews),'复评记录无效');
        let prior='';
        for(const r of t.reviews) {
          const fields=['date','reviewer','actual','status','evidenceIds'];shape(r,fields,fields);
          valid(date(r.date) && r.date>=prior && filled(r.reviewer) && filled(r.actual) && taskStates.includes(r.status),'复评内容或时间顺序不符');
          refs(r.evidenceIds);valid(r.status!=='closed' || r.evidenceIds.length>0,'已完成复评缺少验收证据');prior=r.date;
        }
        valid(t.status===(t.reviews.length?t.reviews[t.reviews.length-1].status:'open'),'任务状态与历次复评不符');
        totals.tasks++;totals.reviews+=t.reviews.length;return t.id;
      },'整改任务');
    }
    if(d.eco!==null){
      const fields=['park','period','scope','rows','tasks'];shape(d.eco,fields,fields);
      valid(d.eco.park===bundle.scope.park && d.eco.period===bundle.scope.period && text(d.eco.scope),'生态评估范围不符');
      assessment(d.eco,cid,'EIP');totals.ecoRows=Object.keys(d.eco.rows).length;
    }
    unique(d.scenes,s=>{
      const fields=['id',...sceneStrings,'stakeholders','standards','comparable',...refFields,'rows','tasks'];shape(s,fields,fields);
      valid(sceneId(s.id) && filled(s.name) && sceneStrings.every(k=>text(s[k])) && bool(s.comparable),'数字化场景内容无效');
      valid(['lower','higher'].includes(s.direction) && arr(s.stakeholders) && s.stakeholders.every(text) && arr(s.standards) && s.standards.every(id=>text(id)&&gid.test(id)),'数字化场景范围无效');
      refFields.forEach(f=>refs(s[f]));assessment(s,did,s.id);return s.id;
    },'数字化场景');totals.scenes=d.scenes.length;
    shape(recovery,['standard','eco','scenes'],['standard','eco','scenes']);
    if(recovery.standard!==null){
      valid(d.standard!==null,'团标恢复草稿缺少所属档案');
      shape(recovery.standard,['conflicts','unsaved'],['conflicts','unsaved']);
      for(const mode of ['conflicts','unsaved']){
        unique(recovery.standard[mode],pair=>{
          valid(arr(pair) && pair.length===2,'团标待核字段无效');
          const [slot,v]=pair;
          if(mode==='unsaved'){fieldRevision(slot,v,0);slotsRefs(slot,v.value);}
          else {slotValue(slot,v);slotsRefs(slot,v);}
          totals.pending++;return slot;
        },'团标待核字段');
      }
    }
    const reviewFields=['date','reviewer','actual','status'];
    function form(o,fields,reference) {
      shape(o,fields);
      for(const [k,v] of Object.entries(o)){
        if(k===reference && k==='evidenceIds')refs(v);
        else if(k===reference && v!=='')refs([v]);
        else valid(text(v),'待提交表单字段无效');
      }
      totals.pending++;
    }
    unique(recovery.eco,p=>{
      shape(p,['task','createdAt','values'],['task','createdAt','values']);
      const task=d.eco?.tasks.find(t=>t.id===p.task && t.createdAt===p.createdAt);
      valid(task,'生态复评草稿缺少所属任务');form(p.values,[...reviewFields,'evidence'],'evidence');return p.task;
    },'生态复评草稿');
    unique(recovery.scenes,p=>{
      const fields=['scene','type','task','values'];shape(p,fields,fields);
      const s=d.scenes.find(s=>s.id===p.scene);valid(s,'待提交表单缺少业务场景');
      if(p.type==='review'){
        valid(s.tasks.some(t=>t.id===p.task),'待提交复评缺少所属任务');form(p.values,[...reviewFields,'evidenceIds'],'evidenceIds');
      }else{
        valid(p.type==='evidence' && p.task==='','未知场景表单');form(p.values,['title','source','observation']);
      }
      return JSON.stringify([p.scene,p.type,p.task]);
    },'场景待提交表单');
    if(missing.size)warnings.push('有 '+missing.size+' 个被引用的凭证编号缺少原始索引，请核对证据目录。');
    if(totals.pending)warnings.push('含 '+totals.pending+' 项尚待确认或提交的输入，请在恢复后的当前标签继续办理。');
    return {counts:totals,warnings};
  }
  return {check,scope,format,version,MAX_BYTES};
});
