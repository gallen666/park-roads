(() => {
  'use strict';
  const cloud=window.location?.search && new URLSearchParams(window.location.search).get('cloud')==='1';
  const stores=cloud?window.ParkCloudEditing:window;
  if(!stores)return;
  const E = window.EcoEngine, criteria = window.EcoCriteria, library = window.ParkEvidenceLibrary;
  const $ = id => document.getElementById(id);
  if (!E || !Array.isArray(criteria) || !library) {
    $('load-error').hidden = false;
    $('load-error').textContent = '评估工作台加载未完成，请刷新页面。';
    return;
  }

  const draftPrefix = 'openflowone.eco-park.draft.v1:';
  const activeKey = 'openflowone.eco-park.active.v1';
  const transferKey = 'openflowone.park-evidence.scope-transfer.v1';
  const domainLabels = {all:'全部',...E.domains};
  const domainCriteria = Object.fromEntries(Object.keys(domainLabels).map(id =>
    [id, id === 'all' ? criteria : criteria.filter(c => c.domain === id)]));
  const statusOptions = [['','未填'],...Object.entries(E.labels).filter(([code])=>code !== 'blank')];
  const strength = [['','未评'],['low','低'],['medium','中'],['high','高']];
  let project = null, lastSaved = null, unsaved = false, activeDomain = 'management';
  let records = [], evidenceCallback = null, timer = 0, exportedDraft = null;

  function elem(tag, props={}, text) {
    const node = document.createElement(tag);
    for (const [key,value] of Object.entries(props)) {
      if (value !== undefined && value !== null) node.setAttribute(key,String(value));
    }
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function option(value,text) { return elem('option',{value},text); }
  function select(entries,value,props={}) {
    const node = elem('select',props);
    for (const [code,label] of entries) node.append(option(code,label));
    node.value = value || '';
    return node;
  }
  function labeled(title,control,wide=false) {
    const field = elem('label',wide?{class:'span-2'}:{});
    field.append(elem('span',{},title),control);
    return field;
  }
  function action(text,handler,props={}) {
    const node = elem('button',{type:'button',class:'small-button',...props},text);
    node.addEventListener('click',handler);
    return node;
  }
  function message(text) {
    clearTimeout(timer);
    $('announce').textContent = text;
    $('announce').hidden = false;
    timer = setTimeout(()=>{ $('announce').hidden = true; },5000);
  }
  function keyFor(park,period) { return draftPrefix + JSON.stringify([park,period]); }
  function currentKey() { return project ? keyFor(project.park,project.period) : ''; }
  function getStorage(key) { return stores.localStorage.getItem(key); }
  function checkedDraft(raw,key) {
    const data = JSON.parse(raw);
    if (!data || typeof data.park!=='string' || typeof data.period!=='string' ||
      typeof data.scope!=='string' || !data.rows || Array.isArray(data.rows) ||
      typeof data.rows!=='object' || !Array.isArray(data.tasks) || keyFor(data.park,data.period)!==key ||
      Object.values(data.rows).some(row=>!row || typeof row!=='object' || Array.isArray(row) ||
        (row.evidenceIds!==undefined&&!Array.isArray(row.evidenceIds))) ||
      data.tasks.some(task=>!task || typeof task.id!=='string' || !Array.isArray(task.reviews))) {
      throw Error('现有草稿格式无法读取。请保留原草稿，另选园区或期间。');
    }
    return data;
  }
  function refreshEvidence() {
    try { records = project ? library.list(project) : []; }
    catch (err) { records=[]; message(err.message); }
  }
  function refreshDrafts() {
    const picker = $('draft-picker');
    picker.replaceChildren(option('','选择园区与期间'));
    const keys=[];
    try {
      for (let i=0; i<stores.localStorage.length; i++) {
        const key = stores.localStorage.key(i);
        if (key?.startsWith(draftPrefix)) keys.push(key);
      }
    } catch { /* A session-only project can still export its work. */ }
    for (const key of keys.sort()) {
      try {
        const [park,period] = JSON.parse(key.slice(draftPrefix.length));
        picker.append(option(key,park+' · '+period));
      } catch { /* Skip keys that cannot identify a stored project. */ }
    }
    picker.value=currentKey();
    $('choose-draft').hidden=picker.options.length<2;
  }
  function storageStatus() {
    $('storage-state').textContent=unsaved ? '本次修改暂存在此页，离开前请导出报告。' : (cloud?'修改将自动保存到云端。':'草稿随填随存于当前浏览器。');
  }
  function rememberActive(key,forNewTabs) {
    try { stores.sessionStorage.setItem(activeKey,key); } catch { /* The current page remains usable. */ }
    if (forNewTabs) {
      try { stores.localStorage.setItem(activeKey,key); } catch { /* A new tab can choose the draft explicitly. */ }
    }
  }
  function openDraft(key,raw,selected=false) {
    const incoming=checkedDraft(raw,key);
    const editingScope=!selected && project && key===currentKey() &&
      ($('park-name').value!==project.park || $('park-period').value!==project.period || $('park-scope').value!==project.scope);
    project=incoming; lastSaved=raw; unsaved=false;
    if (selected) rememberActive(key,true);
    if (!editingScope) {
      $('park-name').value=project.park; $('park-period').value=project.period; $('park-scope').value=project.scope;
    }
    refreshPage();
  }
  function commit(change,{requireSaved=false}={}) {
    if (!project) return false;
    const key=currentKey();
    let stored;
    try { stored=getStorage(key); }
    catch { stored=lastSaved; }
    if (stored!==lastSaved) {
      if (unsaved) {
        message('其他窗口已更新此评估。请先导出本页未保存的记录，再刷新。');
        return false;
      }
      try {
        if (stored===null) throw Error('其他窗口已移除此评估，请刷新页面。');
        openDraft(key,stored);
        message('已载入其他窗口的更新，请在最新记录上重新填写。');
      } catch (err) { message(err.message); }
      return false;
    }
    const updated=requireSaved ? JSON.parse(JSON.stringify(project)) : project;
    try { change(updated); }
    catch (err) { message(err.message); return false; }
    const serialized=JSON.stringify(updated);
    try { stores.localStorage.setItem(key,serialized); project=updated; lastSaved=serialized; unsaved=false; }
    catch {
      if(requireSaved) {
        message('复评记录未保存。请检查本地存储后再试，填写内容已保留在当前标签。');
        return false;
      }
      unsaved=true;
    }
    storageStatus();
    return true;
  }
  function safelyLeave() {
    if (!unsaved || exportedDraft === JSON.stringify(project)) return true;
    message('本次修改暂存在此页，请先导出报告再切换评估。');
    return false;
  }
  function updateStart() {
    const same=!!project && $('park-name').value.trim()===project.park && $('park-period').value.trim()===project.period;
    $('save-context').textContent=same?'保存评估范围':'建立或打开评估';
  }
  $('context-form').addEventListener('submit', event=>{
    event.preventDefault();
    const park=$('park-name').value.trim(), period=$('park-period').value.trim(), scope=$('park-scope').value.trim();
    if (!park || !period || !scope) { message('请填写园区名称、评估期间和范围。'); return; }
    if(cloud && (park!==stores.scope.park || period!==stores.scope.period))return;
    const key=keyFor(park,period);
    if (project && key===currentKey()) {
      if (!commit(p=>{p.scope=scope;})) return;
    } else {
      if (!safelyLeave()) return;
      let raw=null;
      try { raw=getStorage(key); } catch { /* Establish a session-only draft. */ }
      if (raw!==null) {
        try { openDraft(key,raw,true); } catch(err) { message(err.message); return; }
      } else {
        project=E.createProject({park,period,scope});
        lastSaved=null; unsaved=false;
        if (!commit(()=>{})) return;
        rememberActive(key,true);
      }
    }
    refreshPage();
    if (unsaved) message('已打开临时评估。请在离开前导出报告。');
    else message('已打开 '+project.park+' · '+project.period);
    location.hash='assessment';
  });
  $('park-name').addEventListener('input',updateStart);
  $('park-period').addEventListener('input',updateStart);
  $('draft-picker').addEventListener('change',event=>{
    const key=event.target.value;
    if (!key || !safelyLeave()) { event.target.value=currentKey(); return; }
    try { openDraft(key,getStorage(key),true); } catch(err) { message(err.message); }
  });

  function percentage(rate) { return rate===null ? '—' : rate.toFixed(2)+'%'; }
  function summary(group,field='current') { return E.summarize(group,project?.rows||{},field,records); }
  function renderSummary() {
    const now=summary(criteria), future=summary(criteria,'target');
    $('summary-context').textContent=project ? project.park+' · '+project.period : '未打开评估';
    $('current-rate').textContent=percentage(now.rate); $('target-rate').textContent=percentage(future.rate);
    $('current-denominator').textContent=now.full+' / '+now.applicable+' 项适用';
    $('target-denominator').textContent=future.full+' / '+future.applicable+' 项适用';
    $('coverage').value=now.answered;
    $('progress-caption').textContent='已作答 '+now.answered+' / '+criteria.length+' 项';
    $('current-phase').textContent=now.phase;
    const comparison=E.compare(criteria,project?.rows||{},records);
    $('comparison').textContent=project ? comparison.comparable ?
      '目标与现状相差 '+comparison.points.toFixed(2)+' 个百分点。' :
      '目标已作答 '+future.answered+' 项。'+comparison.reason : '';
    const tbody=$('domain-results');tbody.replaceChildren();
    for (const id of [...Object.keys(E.domains),'all']) {
      const s=summary(domainCriteria[id]), tr=elem('tr');
      for(const value of [id==='all'?'园区总体':domainLabels[id],s.full+' / '+s.applicable,percentage(s.rate),s.blank,s.pending]) {
        tr.append(elem('td',{},value));
      }
      tbody.append(tr);
    }
    $('report-status').textContent=project ? '现状'+now.phase+'，未填或待补 '+now.blank+' 项，待确认 '+now.pending+' 项，不适用 '+now.na+' 项。' : '';
  }
  function renderDomains() {
    const bar=$('domains'); bar.replaceChildren();
    for(const [id,label] of Object.entries(domainLabels)) {
      const button=action(label,()=>{activeDomain=id;renderDomains();renderCriteria();},{
        class:'domain-button','data-domain':id,'aria-pressed':String(id===activeDomain)});
      button.append(elem('span',{},domainCriteria[id].length));
      bar.append(button);
    }
  }
  function statusFor(c) {
    const s=summary([c]);
    return ['full','partial','no','pending','na'].find(code=>s[code])||'blank';
  }
  function cardBadge(c,badge) {
    const status=statusFor(c);
    badge.className='badge '+status; badge.textContent=E.labels[status];
  }
  function renderCriteria() {
    const query=$('criterion-search').value.trim().toLocaleLowerCase();
    const filter=$('status-filter').value;
    const shown=domainCriteria[activeDomain].filter(c=>
      (filter==='all' || statusFor(c)===filter) &&
      (!query || [c.id,c.name,c.criterion,c.evidence].join(' ').toLocaleLowerCase().includes(query)));
    $('result-count').textContent=domainLabels[activeDomain]+' · '+shown.length+' 项';
    const list=$('criteria-list');
    const expanded=new Set([...list.querySelectorAll('.criterion[open]')].map(el=>el.dataset.id));
    list.replaceChildren();
    for(const c of shown) {
      const card=elem('details',{class:'criterion','data-id':c.id});
      const head=elem('summary',{class:'criterion-head'});
      const badge=elem('span');cardBadge(c,badge);
      head.append(elem('span',{class:'criterion-code'},c.id),elem('span',{class:'criterion-title'},c.name),
        elem('span',{class:'type'},c.kind==='prerequisite'?'先决条件':'绩效指标'),badge);
      card.append(head);
      const fill=()=>{
        if(card.open && !card.querySelector('.criterion-body')) card.append(criterionBody(c,badge));
        else if (!card.open && card.isConnected && filter!=='all' && statusFor(c)!==filter) renderCriteria();
      };
      card.addEventListener('toggle',fill);
      list.append(card);
      if(expanded.has(c.id)) { card.open=true;fill(); }
    }
    if (!shown.length) list.append(elem('p',{class:'empty'},'没有符合当前条件的基准。可更改状态筛选或搜索词。'));
  }
  $('criterion-search').addEventListener('input',renderCriteria);
  $('status-filter').addEventListener('change',renderCriteria);

  function availableLabel(item) {
    return (item.title || item.source)+(item.source && item.title!==item.source?' · '+item.source:'');
  }
  function showEvidenceDialog(onSave) {
    if(!project) return;
    const form=$('evidence-form');form.reset();evidenceCallback=onSave;
    $('evidence-error').hidden=true;$('evidence-scope').textContent=project.park+' · '+project.period;
    $('evidence-dialog').showModal();
  }
  $('cancel-evidence').addEventListener('click',()=>$('evidence-dialog').close());
  $('evidence-form').addEventListener('submit',event=>{
    event.preventDefault();
    try{
      const data=Object.fromEntries(new FormData(event.target));
      const rec=library.add(project,data);
      refreshEvidence();
      $('evidence-dialog').close();
      if(evidenceCallback) evidenceCallback(rec);
      renderSummary();
    }catch(err){$('evidence-error').hidden=false;$('evidence-error').textContent=err.message;}
  });
  function evidenceOptions(node,selected,placeholder) {
    node.replaceChildren(option('',placeholder));
    for (const item of records) {
      if (!selected.includes(item.id)) node.append(option(item.id,availableLabel(item)));
    }
  }
  function evidenceText(id) {
    const item=records.find(x=>x.id===id);
    return item ? availableLabel(item)+(item.observation?' · '+item.observation:'') : '缺少对应的证据记录 '+id;
  }
  function criterionBody(c,badge) {
    const body=elem('div',{class:'criterion-body'});
    const guide=elem('div',{class:'reference'});
    guide.append(elem('p',{class:'guide'},c.criterion),elem('p',{class:'fine'},'取证参考 · '+c.evidence));
    body.append(guide);
    if(!project) {const a=elem('a',{href:'#setup'},'建立评估后填写本项');body.append(a);return body;}
    const key=currentKey();
    const row=()=>project.rows[c.id]||{};
    function changeRow(fn) {
      if(key!==currentKey()) return false;
      if(!commit(p=>{p.rows[c.id] ||= {};fn(p.rows[c.id]);})) return false;
      cardBadge(c,badge);renderSummary();return true;
    }
    function inputField(prop,label,options={}) {
      let x;
      if(options.choices) x=select(options.choices,row()[prop],{'data-field':prop});
      else {
        x=elem(options.area?'textarea':'input',{'data-field':prop,type:options.area?undefined:options.type||'text',
          rows:options.area?'2':undefined,maxlength:options.area?1200:450,placeholder:options.hint});
        x.value=row()[prop]||'';
      }
      x.addEventListener(options.choices?'change':'input',()=>{
        if(!changeRow(r=>{r[prop]=x.value;}))return;
        if(options.after) options.after();
      });
      return labeled(label,x,options.wide);
    }
    const fields=elem('div',{class:'fields'});
    const curReason=inputField('naReason','现状不适用理由',{hint:'说明园区边界和排除依据'});
    const tarReason=inputField('targetNaReason','目标不适用理由',{hint:'说明目标期的排除依据'});
    const warning=elem('p',{class:'fine'});
    function syncHints() {
      curReason.hidden=row().current!=='na';tarReason.hidden=row().target!=='na';
      const s=summary([c]);
      warning.textContent=s.unsupported?'现状判断待补证据，当前计入未填。':row().current==='na'&&!row().naReason?.trim()?'补充不适用理由后才能从分母中扣除。':'';
      warning.hidden=!warning.textContent;
    }
    fields.append(inputField('current','当前状态',{choices:statusOptions,after:syncHints}),
      inputField('target','未来目标状态（选填）',{choices:statusOptions,after:syncHints}),
      curReason,tarReason,inputField('note','判断依据',{area:true,wide:true,hint:'记录统计期间、分子分母或机制运行情况'}));
    curReason.addEventListener('input',syncHints);tarReason.addEventListener('input',syncHints);
    body.append(fields,warning);syncHints();

    const evidence=elem('div',{class:'evidence-block'}), controls=elem('div',{class:'evidence-actions'});
    const picker=elem('select',{'data-action':'select-evidence'});
    const refs=elem('ul',{class:'ref-list'});
    function syncRefs(){
      const ids=row().evidenceIds||[];
      evidenceOptions(picker,ids,'选择同一园区、同期证据');
      refs.replaceChildren();
      for(const id of ids) {
        const li=elem('li');li.append(elem('span',{},evidenceText(id)),action('解除引用',()=>{
          if(changeRow(r=>{r.evidenceIds=(r.evidenceIds||[]).filter(i=>i!==id);})) {syncRefs();syncHints();}
        },{'aria-label':'解除引用 '+evidenceText(id)}));refs.append(li);
      }
    }
    function bind(id) {
      if(!records.some(x=>x.id===id))return;
      if(changeRow(r=>{r.evidenceIds=[...new Set([...(r.evidenceIds||[]),id])];})) {
        if(body.isConnected) {syncRefs();syncHints();}
        else renderCriteria();
        message('证据已关联到 '+c.id);
      }
    }
    picker.addEventListener('change',()=>bind(picker.value));
    picker.addEventListener('focus',()=>{refreshEvidence();syncRefs();});
    controls.append(labeled('引用共用证据',picker),action('登记新证据',()=>showEvidenceDialog(item=>bind(item.id)),{'data-action':'new-evidence'}));
    evidence.append(controls,refs);syncRefs();body.append(evidence);

    const opp=elem('details',{class:'opportunity'});
    opp.append(elem('summary',{},'改造机会与任务生成'));
    const opFields=elem('div',{class:'fields'});
    const selected=elem('input',{type:'checkbox','data-field':'selected'});
    selected.checked=!!row().selected;
    selected.addEventListener('change',()=>changeRow(r=>{r.selected=selected.checked;}));
    const selectLabel=elem('label',{class:'check'});selectLabel.append(selected,elem('span',{},'选为近期改造项目'));
    opFields.append(inputField('opportunity','改造项目',{wide:true,hint:'希望优先解决什么问题'}),
      inputField('feasibility','实施可行性',{choices:strength}),inputField('benefit','预期效益',{choices:strength}),
      inputField('interest','实施意愿',{choices:strength}),selectLabel,
      inputField('baseline','当前基线',{hint:'实际值、单位及期间'}),inputField('goal','整改目标',{hint:'预期达到的数值或条件'}),
      inputField('owner','责任人'),inputField('due','截止日期',{type:'date'}));
    const make=action('生成整改任务',()=>{
      let outcome;
      if(commit(p=>{outcome=E.makeTask(p,c);})) {
        renderTasks(outcome.task.id);
        message(outcome.created?'整改任务已生成。':'已定位到该项目的整改任务。');
        make.textContent='查看整改任务';
        location.hash='tasks';
      }
    },{class:'btn','data-action':'generate-task'});
    if(project.tasks.some(t=>t.criterionId===c.id)) make.textContent='查看整改任务';
    opp.append(opFields,make);body.append(opp);
    return body;
  }

  function localDate() {
    const d=new Date();
    return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
  }
  const pendingReviews = new Map();
  function renderTasks(openId) {
    const container=$('task-list');
    const focused=document.activeElement;
    const editing=focused?.form?.dataset.project===currentKey() && focused.name
      ? {task:focused.form.dataset.task, field:focused.name, start:focused.selectionStart, end:focused.selectionEnd} : null;
    const expanded=new Set([...container.querySelectorAll('details.task-card[open]')].map(card=>card.dataset.task));
    if(openId) expanded.add(openId);
    container.replaceChildren();
    const tasks=project?.tasks||[];
    $('task-total').textContent=tasks.length+' 项';
    if(!tasks.length){container.append(elem('p',{class:'empty'},'暂无整改任务。打开任一基准的“改造机会与任务生成”，选择项目并填写立项信息。'));return;}
    for(const task of tasks){
      const card=elem('details',{class:'task-card','data-task':task.id,'data-criterion':task.criterionId});
      card.open=expanded.has(task.id);
      const head=elem('summary',{class:'task-top'});
      head.append(elem('span',{class:'criterion-code'},task.criterionId),elem('span',{class:'task-name'},task.title),
        elem('span',{class:'badge '+task.status},E.taskLabels[task.status]));
      const body=elem('div',{class:'task-body'}), dl=elem('dl',{class:'task-meta'});
      for(const [name,val] of [['责任人',task.owner],['截止日期',task.due],['当前基线',task.baseline],['整改目标',task.goal]]) {
        dl.append(elem('dt',{},name),elem('dd',{},val));
      }
      body.append(dl);
      if(task.evidenceIds?.length) body.append(elem('p',{class:'fine'},'立项证据 · '+task.evidenceIds.map(evidenceText).join('；')));
      body.append(elem('h4',{},'复评记录'));
      if(task.reviews.length){
        const log=elem('ol',{class:'review-list'});
        for(const review of task.reviews){
          const li=elem('li');li.append(elem('time',{},review.date),document.createTextNode('　'+review.reviewer+' · '+E.taskLabels[review.status]),elem('p',{},review.actual));
          if(review.evidenceIds.length) li.append(elem('p',{class:'fine'},review.evidenceIds.map(evidenceText).join('；')));
          log.append(li);
        }
        body.append(log);
      } else body.append(elem('p',{class:'fine'},'尚无复评记录。'));
      body.append(reviewForm(task));
      card.append(head,body);container.append(card);
      if(editing?.task===task.id) {
        const control=card.querySelector('form').elements.namedItem(editing.field);
        if(control) {
          control.focus({preventScroll:true});
          if(editing.start!=null) control.setSelectionRange(editing.start,editing.end);
        }
      }
    }
  }
  function reviewForm(task) {
    const scopeKey=currentKey(), draftKey='openflowone.eco-park.review-input.v1:'+JSON.stringify([scopeKey,task.id,task.createdAt]);
    const draftStatus=elem('p',{class:'fine','aria-live':'polite'});
    if(!pendingReviews.has(draftKey)) {
      try {
        const saved=JSON.parse(stores.sessionStorage.getItem(draftKey));
        if(saved && typeof saved==='object' && !Array.isArray(saved)) pendingReviews.set(draftKey,saved);
      } catch { /* Other reviews and submitted records can still be opened. */ }
    }
    if(pendingReviews.has(draftKey)) draftStatus.textContent='复评草稿待保存。保存后计入正式报告。';
    const form=elem('form',{class:'review-form review-block','data-project':scopeKey,'data-task':task.id});
    function remember(field,value) {
      const draft=pendingReviews.get(draftKey) || {};
      draft[field]=value;
      pendingReviews.set(draftKey,draft);
      try {
        stores.sessionStorage.setItem(draftKey,JSON.stringify(draft));
        draftStatus.textContent='复评草稿待保存。保存后计入正式报告。';
      } catch {
        draftStatus.textContent='复评草稿暂存在当前页面，刷新前请保存复评记录。';
      }
    }
    function rememberInput(event) {
      if(event.target.name) remember(event.target.name,event.target.value);
    }
    form.addEventListener('input',rememberInput);
    form.addEventListener('change',rememberInput);
    const fields=elem('div',{class:'fields'});
    const date=elem('input',{name:'date',type:'date',required:''});date.value=localDate();
    const reviewer=elem('input',{name:'reviewer',type:'text',required:'',maxlength:180});
    const actual=elem('textarea',{name:'actual',rows:2,required:'',maxlength:1200,placeholder:'填写本期实测值、单位和复核结论'});
    const status=select(Object.entries(E.taskLabels),task.status,{name:'status'});
    const pick=elem('select',{name:'evidence'});
    function choices(retain=''){evidenceOptions(pick,[],'选择本次复评的证据');pick.value=retain;}
    choices();pick.addEventListener('focus',()=>{const old=pick.value;refreshEvidence();choices(old);});
    fields.append(labeled('复评日期',date),labeled('复核人',reviewer),labeled('实际结果',actual,true),
      labeled('任务状态',status),labeled('本次复评证据',pick));
    const controls=elem('div',{class:'action-line'});
    controls.append(elem('button',{class:'btn primary',type:'submit'},'保存复评记录'),
      action('登记复评证据',()=>showEvidenceDialog(item=>{
        remember('evidence',item.id);
        if(form.isConnected) choices(item.id);
        else if(currentKey()===scopeKey) renderTasks(task.id);
      }),{'data-action':'new-review-evidence'}));
    form.append(fields,controls,draftStatus);
    for(const [name,value] of Object.entries(pendingReviews.get(draftKey) || {})) {
      const field=form.elements.namedItem(name);
      if(field && typeof value==='string') field.value=value;
    }
    form.addEventListener('submit',event=>{
      event.preventDefault();
      const evidenceIds=pick.value ? [pick.value] : [];
      refreshEvidence();
      if(evidenceIds.some(id=>!records.some(r=>r.id===id))){message('所选证据已无法读取，请重新选择。');choices();return;}
      if(commit(p=>E.reviewTask(p.tasks.find(t=>t.id===task.id),{date:date.value,reviewer:reviewer.value,actual:actual.value,status:status.value,evidenceIds}),{requireSaved:true})){
        pendingReviews.delete(draftKey);
        try {stores.sessionStorage.removeItem(draftKey);} catch { /* Session storage may be unavailable. */ }
        renderTasks(task.id);message('复评记录已保存。');
      }
    });
    return form;
  }
  function refreshPage() {
    refreshEvidence();refreshDrafts();renderSummary();renderDomains();renderCriteria();renderTasks();storageStatus();
    $('active-name').textContent=project ? project.park+' · '+project.period : '建立园区评估';
    $('start').textContent=project?'继续填报 ↓':'开始评估 ↓';
    $('start').href=project?'#assessment':'#setup';
    $('project-prompt').hidden=!!project;
    $('export-report').disabled=!project;
    updateStart();
  }
  $('export-report').addEventListener('click',async()=>{
    if(!project)return;
    try{
      const audit=window.ParkCloudEditing ? await window.ParkCloudEditing.getAudit() : null;
      refreshEvidence();
      let output=E.report(project,criteria,records);
      if(audit)output=window.ParkReportAudit.appendix(output,audit,'eco');
      const uri=URL.createObjectURL(new Blob([output],{type:'text/html;charset=utf-8'}));
      const safeName=(project.park+'_'+project.period).replace(/[\\/:*?"<>|\u0000-\u001f]/g,'-').slice(0,120);
      const a=elem('a',{download:safeName+'_生态绩效评估报告.html',href:uri});
      document.body.append(a);a.click();a.remove();
      if(unsaved) exportedDraft=JSON.stringify(project);
      setTimeout(()=>URL.revokeObjectURL(uri),30000);message('评估报告已生成。');
    }catch(err){message('导出失败。'+err.message);}
  });
  for (const link of document.querySelectorAll('[data-scope-link]')) {
    link.addEventListener('click',()=>{
      try {
        stores.sessionStorage.removeItem(transferKey);
        if (project) stores.sessionStorage.setItem(transferKey,JSON.stringify({park:project.park,period:project.period}));
      } catch { /* Visitors can still choose a park on the destination page. */ }
    });
  }
  function activate() {
    let key=null,transfer=null;
    try {
      const text=stores.sessionStorage.getItem(transferKey);
      if(text) {stores.sessionStorage.removeItem(transferKey);transfer=JSON.parse(text);}
    }catch { /* Optional context from the standard page. */ }
    if(transfer && typeof transfer.park==='string' && typeof transfer.period==='string' &&
        transfer.park.trim() && transfer.period.trim()){
      const park=transfer.park.trim(), period=transfer.period.trim();
      key=keyFor(park,period);
      $('park-name').value=park;$('park-period').value=period;
    } else {
      try {key=stores.sessionStorage.getItem(activeKey);} catch { /* Local storage can supply the initial choice. */ }
      if(!key) try {key=getStorage(activeKey);} catch { /* Both storage areas are optional. */ }
    }
    if(key?.startsWith(draftPrefix)){
      try {
        const identity=JSON.parse(key.slice(draftPrefix.length));
        if(!Array.isArray(identity) || identity.length!==2 || identity.some(x=>typeof x!=='string' || !x.trim())) throw Error('请重新选择园区和评估期间。');
        const raw=getStorage(key);
        if(raw) {
          openDraft(key,raw);rememberActive(key,Boolean(transfer));return;
        }
        $('park-name').value=identity[0];$('park-period').value=identity[1];rememberActive(key,false);
      } catch(err){message(err.message);}
    }
    refreshPage();
  }
  window.addEventListener('storage',event=>{
    if(cloud)return;
    if(event.key?.startsWith(draftPrefix)) refreshDrafts();
    if(project && event.key===currentKey() && event.newValue!==lastSaved) {
      if(unsaved) {message('其他窗口更新了此评估。请先导出本页记录。');return;}
      if(!event.newValue){message('此草稿已在其他窗口移除，请刷新页面。');return;}
      try {openDraft(event.key,event.newValue);message('已载入其他窗口保存的评估。');}
      catch(err){message(err.message);}
    }
    if(project && event.key?.startsWith('openflowone.park-evidence.')) {
      refreshEvidence();renderSummary();
    }
  });
  // Returning via the Back button can revive a page from the browser's navigation cache.
  window.addEventListener('pageshow',event=>{
    if(!event.persisted || !project || unsaved)return;
    try { const raw=getStorage(currentKey()); if(raw){openDraft(currentKey(),raw);return;} } catch(err){message(err.message);}
    refreshEvidence();renderSummary();renderCriteria();
  });
  for(const a of document.querySelectorAll('.section-nav a')){
    a.addEventListener('click',()=>{
      for(const link of document.querySelectorAll('.section-nav a')) link.removeAttribute('aria-current');
      a.setAttribute('aria-current','location');
    });
  }
  activate();
  // Enable archive navigation after bindings and incoming scope restoration are complete.
  const scopeForm=$('context-form');
  for (const control of scopeForm.elements) control.disabled=false;
  scopeForm.removeAttribute('aria-busy');
  for (const link of document.querySelectorAll('[data-scope-link]')) link.removeAttribute('inert');
})();
