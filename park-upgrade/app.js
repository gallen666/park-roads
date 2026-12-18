(() => {
  'use strict';
  const cloud=window.location?.search && new URLSearchParams(window.location.search).get('cloud')==='1';
  const stores=cloud?window.ParkCloudEditing:window;
  if(!stores)return;
  const core = window.UpgradeCore;
  const evidence = window.ParkEvidenceLibrary;
  const $ = id => document.getElementById(id);
  const trim = value => typeof value === 'string' ? value.trim() : '';
  const lastKey = 'openflowone.park-upgrade.last.v1';
  const transferKey = 'openflowone.park-evidence.scope-transfer.v1';
  const recordPrefix = 'openflowone.park-upgrade.scene.v1:';
  const fields = ['scene','impact','capability','tasks','evidence'];
  const statusNames = {open:'待整改',in_progress:'进行中',closed:'已完成'};
  const states = [['','待填'],['full','已证实'],['partial','部分落实'],['no','未落实'],['pending','待核'],['na','不适用']];
  const targetStates = states.map(([value,label])=>[value,value==='full'?'目标完全落实':label]);
  const priorities = [['','待评议'],['low','低'],['medium','中'],['high','高']];
  let scope = null, scene = null, activeTab = 'scene', activeCheck = 'D1';
  let lastRaw = null, unsaved = false, bank = [], bankError = '';
  const temporary = new Map();
  const sessionOnlyFallback = new Map();
  function formKey(type,taskId='') {
    return 'openflowone.park-upgrade.form.v1:'+JSON.stringify([scope.park,scope.period,scene.id,type,taskId]);
  }
  function formDraft(key) {
    if(sessionOnlyFallback.has(key)) return sessionOnlyFallback.get(key) || {};
    try {
      const value=JSON.parse(stores.sessionStorage.getItem(key));
      return value && typeof value==='object' && !Array.isArray(value) ? value : {};
    } catch { return {}; }
  }
  function saveForm(key,values) {
    try {
      if(values) stores.sessionStorage.setItem(key,JSON.stringify(values));
      else stores.sessionStorage.removeItem(key);
      sessionOnlyFallback.delete(key);
    } catch {
      sessionOnlyFallback.set(key,values);
      if(values) notice('表单草稿暂存在此页面，离开前请完成登记。',true);
    }
  }
  function element(tag, attrs={}, text) {
    const node=document.createElement(tag);
    for (const [k,v] of Object.entries(attrs)) node.setAttribute(k,v);
    if (text!==undefined) node.textContent=text;
    return node;
  }
  const para=(text,cls='hint')=>element('p',{class:cls},text);
  function action(text,fn,attrs={}) {
    const node=element('button',{type:'button',class:'btn',...attrs},text);
    node.addEventListener('click',fn); return node;
  }
  function notice(text,error=false) {
    const node=$('up-message'); node.hidden=!text; node.textContent=text;
    node.dataset.error=String(error);
  }
  if (!core || !evidence) { notice('工作台组件加载失败，请刷新页面。',true); return; }
  function area(s) { return recordPrefix+JSON.stringify([s.park,s.period])+':'; }
  function keyFor(s,id) {return area(s)+id;}
  function remember() {
    const context={...scope,id:scene?.id||''};
    try {stores.localStorage.setItem(lastKey,JSON.stringify(context));} catch { /* An explicit scope can still be entered. */ }
    try {stores.sessionStorage.setItem(lastKey,JSON.stringify({...context,tab:activeTab}));} catch { /* Current-page navigation remains usable. */ }
  }
  function parse(raw) {
    const data=JSON.parse(raw);
    const arrays=['tasks','stakeholders','standards','baseEvidenceIds','currentEvidenceIds','targetEvidenceIds'];
    if (!data || !trim(data.id) || !trim(data.name) || !data.rows || typeof data.rows!=='object' ||
        Array.isArray(data.rows) || arrays.some(key=>!Array.isArray(data[key]))) throw Error('草稿格式无法读取。');
    for(const row of Object.values(data.rows)) {
      if (!row || typeof row!=='object' || (row.evidenceIds && !Array.isArray(row.evidenceIds))) throw Error('能力记录无法读取。');
    }
    if(data.tasks.some(t=>!t || !Array.isArray(t.reviews))) throw Error('整改任务无法读取。');
    return data;
  }
  function draftList(s) {
    const entries=new Map(), ns=area(s);
    let rejected=0;
    try {
      for(let i=0;i<stores.localStorage.length;i++) {
        const key=stores.localStorage.key(i);
        if (!key?.startsWith(ns)) continue;
        const raw=stores.localStorage.getItem(key);
        if (!raw) continue;
        try {
          const item=parse(raw);
          if (key!==keyFor(s,item.id)) throw Error('草稿标识不匹配。');
          entries.set(item.id,item);
        } catch { rejected++; }
      }
    } catch (err) { notice('本机草稿读取受限。'+err.message,true); }
    if(rejected) notice('本园区本期有 '+rejected+' 份场景草稿读取失败。其余草稿可继续使用。',true);
    for (const [key,entry] of temporary) if (key.startsWith(ns)) entries.set(entry.scene.id,entry.scene);
    return [...entries.values()].sort((a,b)=>a.name.localeCompare(b.name,'zh-CN'));
  }
  function persist(candidate=scene) {
    if (!scope || !scene) return false;
    const key=keyFor(scope,scene.id);
    try {
      if (stores.localStorage.getItem(key)!==lastRaw) {
        if(candidate!==scene && !unsaved) {
          currentList(scene.id);
          notice('其他标签页已更新场景。复评草稿已保留，请核对最新记录后保存。',true);
          return false;
        }
        throw Error('另一标签页已更新本场景');
      }
      const raw=JSON.stringify(candidate);
      stores.localStorage.setItem(key,raw); scene=candidate; lastRaw=raw; temporary.delete(key);
      unsaved=false; $('up-save').textContent='已保存在本浏览器'; $('up-save').dataset.ok='true'; delete $('up-save').dataset.error;
      return true;
    } catch(err) {
      if(candidate!==scene) {
        notice('复评未保存，表单输入已保留。'+err.message,true);return false;
      }
      temporary.set(key,{scene,raw:lastRaw}); unsaved=true;
      $('up-save').textContent='尚未保存，请先导出报告'; $('up-save').dataset.error='true'; delete $('up-save').dataset.ok;
      notice('本次修改暂存在此页面。'+err.message+'。请导出场景报告留存。',true);return false;
    }
  }
  function loadBank() {
    bank=[]; bankError='';
    if (!scope) return;
    try {bank=evidence.list(scope);} catch(err) {bankError=err.message;}
  }
  function currentSummary() { return core.capability(scene,bank,'current'); }
  function pct(n) { return n===null || n===undefined ? '—' : Number(n.toFixed(2))+'%'; }
  function drawSummary() {
    if (!scene) {
      $('up-head-rate').textContent='—'; $('up-head-tasks').textContent='—';
      $('up-head-count').textContent='尚未选择场景'; $('up-head-closed').textContent='尚未选择场景';
      $('up-head-metric').textContent='创建场景后查看实绩比较。'; return;
    }
    const s=currentSummary(), impact=core.impact(scene,bank);
    $('up-head-rate').textContent=pct(s.rate); $('up-head-count').textContent=s.full+' 项已证实 / '+s.applicable+' 项适用';
    $('up-head-tasks').textContent=String(scene.tasks.length); $('up-head-closed').textContent=scene.tasks.filter(t=>t.status==='closed').length+' 项已完成';
    $('up-head-metric').textContent=impact.status+' · '+(scene.metric||'待定义业务指标');
    const result=$('up-impact-result'); if(result) result.textContent=impact.detail;
    const progress=$('up-cap-result'); if(progress) {
      const target=core.capability(scene,bank,'target');
      progress.textContent='现状 '+pct(s.rate)+'（'+s.full+'/'+s.applicable+'） · '+s.phase+' · '+s.blank+' 项待补、'+s.pending+' 项待确认；目标 '+pct(target.rate)+'（'+target.full+'/'+target.applicable+'）。';
    }
  }
  function edited() {persist(); drawSummary();}
  function listOptions(list) {
    const picker=$('up-scenes');
    picker.replaceChildren(element('option',{value:''},list.length?'选择业务场景':'暂无场景，请创建'));
    for (const item of list) picker.append(element('option',{value:item.id},item.name));
    return picker;
  }
  function currentList(preferred='') {
    const list=draftList(scope), picker=listOptions(list);
    const next=list.find(s=>s.id===preferred)||list[0]||null;
    if (next) {
      scene=next;
      const key=keyFor(scope,next.id);
      try {lastRaw=temporary.has(key)?temporary.get(key).raw:stores.localStorage.getItem(key);} catch {lastRaw=null;}
      picker.value=scene.id;
    } else { scene=null;lastRaw=null; }
    unsaved=Boolean(scene && temporary.has(keyFor(scope,scene.id)));
    $('up-save').textContent=unsaved?'当前草稿暂存于页面':'当前浏览器';
    $('up-save').dataset.error=String(unsaved); delete $('up-save').dataset.ok;
    remember(); draw();
  }
  function openScope(s,preferred='',tab='scene') {
    if(cloud && (trim(s.park)!==stores.scope.park || trim(s.period)!==stores.scope.period))return;
    scope={park:trim(s.park),period:trim(s.period)};
    $('up-park').value=scope.park; $('up-period').value=scope.period;
    $('up-manager').hidden=false; $('up-scope-label').textContent='已打开 '+scope.park+' · '+scope.period;
    activeCheck='D1';activeTab=fields.includes(tab)?tab:'scene';loadBank();currentList(preferred);
  }
  function safeSwitch() {
    if (!unsaved) return true;
    notice('当前场景还有未保存的更改，先导出场景报告后再切换。',true);return false;
  }
  $('up-scope-form').addEventListener('submit',event=>{
    event.preventDefault(); if(!safeSwitch()) return;
    const chosen={park:trim($('up-park').value),period:trim($('up-period').value)};
    if (!chosen.park || !chosen.period) {notice('请填写园区名称与评估期间。',true);return;}
    notice('');openScope(chosen);
  });
  $('up-create-form').addEventListener('submit',event=>{
    event.preventDefault();if(!scope || !safeSwitch())return;
    const name=trim($('up-name').value);
    if (!name) {notice('请输入业务场景名称。',true);return;}
    const list=draftList(scope);
    if(list.some(s=>s.name===name)) {notice('本园区本期已有同名场景，可在列表中打开。',true);return;}
    scene=core.createScene(name);lastRaw=null;unsaved=false;activeTab='scene';activeCheck='D1';notice('');
    persist();const selectedId=scene.id;
    if(!unsaved) currentList(selectedId); else {
      $('up-scenes').append(element('option',{value:selectedId},name));$('up-scenes').value=selectedId;draw();
    }
    $('up-name').value='';$('up-work').scrollIntoView({block:'start'});
  });
  $('up-scenes').addEventListener('change',()=>{
    if (!safeSwitch()) { $('up-scenes').value=scene?.id||''; return; }
    notice('');activeTab='scene';activeCheck='D1';currentList($('up-scenes').value);
  });
  $('up-export').addEventListener('click',async()=>{
    if (!scene) return;
    try{
      const currentScene=scene.id;
      const audit=window.ParkCloudEditing ? await window.ParkCloudEditing.getAudit() : null;
      if(scene?.id!==currentScene)throw Error('场景已切换，请重新导出。');
      loadBank();if(bankError) throw Error(bankError);
      let report=core.report(scope,scene,bank);
      if(audit)report=window.ParkReportAudit.appendix(report,audit,'upgrade',scene.id);
      const file=new Blob([report],{type:'text/html;charset=utf-8'});
      const href=URL.createObjectURL(file), filename=(scope.park+'_'+scope.period+'_'+scene.name+'_数字化转型升级评估.html').replace(/[\\/:*?"<>|]/g,'_');
      const a=element('a',{href,download:filename});document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(href),30000);
      notice('已生成场景报告，可离线打开或打印。');
      if (unsaved) {unsaved=false;$('up-save').textContent='已导出，本机草稿尚未保存';}
    }catch(err){notice(err.message,true);}
  });
  function go(tab) {if(!fields.includes(tab))return;activeTab=tab;remember();notice('');loadBank();draw();}
  document.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>go(b.dataset.tab)));
  document.querySelectorAll('[data-transfer]').forEach(link=>link.addEventListener('click',()=>{
    try {stores.sessionStorage.removeItem(transferKey);if(scope)stores.sessionStorage.setItem(transferKey,JSON.stringify(scope));}catch{}
  }));
  function caption(host,title,intro) {
    host.append(element('h2',{},title),para(intro,'section-intro'));
  }
  function control(host,label,key,record,opts={}) {
    const box=element('label',{class:'field'+(opts.wide?' wide':'')});box.append(element('span',{},label));
    const node=element(opts.options?'select':opts.long?'textarea':'input',{[opts.attr||'data-field']:key});
    if (opts.options) {
      for(const [value,title] of opts.options) node.append(element('option',{value},title));
    } else if (opts.long) node.rows=2;
    else { node.type=opts.type||'text'; if(node.type==='number') node.step='any'; }
    if(opts.hint)node.placeholder=opts.hint;
    node.value=record[key]??'';
    node.addEventListener(opts.options?'change':'input',()=>{
      record[key]=node.value;edited(); if(opts.refresh) draw();
    });
    box.append(node);host.append(box);return node;
  }
  function toggle(host,label,attr,id,value,onChange) {
    const box=element('label',{class:'check'}),input=element('input',{type:'checkbox',[attr]:id,value:id});
    input.checked=value; input.addEventListener('change',()=>onChange(input.checked));
    box.append(input,element('span',{},label));host.append(box);return input;
  }
  function setMember(record,field,id,checked) {
    const values=new Set(record[field]||[]); if(checked) values.add(id);else values.delete(id);
    record[field]=[...values];
  }
  function refs(host,title,record,field,save=true) {
    const box=element('fieldset',{class:'evidence-group','data-refs':field});box.append(element('legend',{},title));
    if(bankError)box.append(para(bankError));
    if(!bank.length)box.append(para('本园区本期尚无可选凭证。可在“共用证据”登记。','fine'));
    for(const item of bank) toggle(box,item.title+' · '+item.id,save?'data-ref':'data-review-evidence',item.id,(record[field]||[]).includes(item.id),checked=>{
      setMember(record,field,item.id,checked); if(save)edited();
    });
    host.append(box);
  }
  function grid(host) {const g=element('div',{class:'form-grid'});host.append(g);return g;}
  function fold(host,title) {
    const d=element('details',{class:'fold'});d.append(element('summary',{},title));host.append(d);return d;
  }
  function renderScene(host) {
    caption(host,'业务场景','说明具体业务、统计边界和承担改造责任的主体。');
    const g=grid(host);
    control(g,'业务范围与边界','boundary',scene,{long:true,hint:'例如 工单受理到办结，覆盖 3 栋厂房'});
    control(g,'要解决的转型问题','problem',scene,{long:true,hint:'记录能在实绩中验证的问题'});
    control(g,'牵头部门或责任人','owner',scene,{hint:'例如 企业服务中心'});
    host.append(element('h3',{},'关联主体'));
    const stakes=element('div',{class:'checks'});host.append(stakes);
    for(const name of core.stakeholders) toggle(stakes,name,'data-stake',name,scene.stakeholders.includes(name),checked=>{setMember(scene,'stakeholders',name,checked);edited();});
    const choose=fold(host,'关联园区标准指标（可选）');
    const metrics=element('div',{class:'metric-options'});choose.append(metrics);
    for(const item of core.standardIndicators) toggle(metrics,item.id+' · '+item.name,'data-standard',item.id,scene.standards.includes(item.id),checked=>{setMember(scene,'standards',item.id,checked);edited();});
    host.append(action('填写实绩比较 →',()=>go('impact')));
  }
  function renderImpact(host) {
    caption(host,'实绩与目标','用同一个业务指标对照基线、当期实际和目标；三类数字分别关联其凭证。');
    const g=grid(host);
    control(g,'指标定义','metric',scene,{hint:'例如 工单自受理到办结的平均时长'});
    control(g,'计量单位','unit',scene,{hint:'例如 小时／件'});
    control(g,'基线期间','baselinePeriod',scene,{hint:'例如 2025 年第四季度'});
    control(g,'改善方向','direction',scene,{options:[['lower','越低越好'],['higher','越高越好']]});
    control(g,'基线值','baseline',scene,{type:'number'});control(g,'当期实绩','current',scene,{type:'number'});
    control(g,'目标值','target',scene,{type:'number'});
    const comparable=element('div',{class:'subpanel'});
    toggle(comparable,'已核对范围、周期、单位及统计口径可比','data-field','comparable',Boolean(scene.comparable),checked=>{scene.comparable=checked;edited();});
    host.append(comparable);control(g,'外部影响与可比性说明','context',scene,{long:true,hint:'记录业务量、外包范围、季节等变化'});
    const evidenceGrid=grid(host);
    refs(evidenceGrid,'基线凭证',scene,'baseEvidenceIds');refs(evidenceGrid,'当期业务台账',scene,'currentEvidenceIds');refs(evidenceGrid,'目标依据',scene,'targetEvidenceIds');
    const callout=element('div',{class:'statusbox'});callout.append(element('h3',{},'改善结果'),para(core.impact(scene,bank).detail));callout.lastChild.id='up-impact-result';host.append(callout);
    host.append(action('评估六项能力 →',()=>go('capability')));
  }
  function generate() {
    if (!scene) return;
    const chosen=core.checkpoints.filter(c=>scene.rows[c.id]?.selected);
    if (!chosen.length) {notice('请在能力评估中选择至少一项改造机会。',true);return;}
    const next=JSON.parse(JSON.stringify(scene));let created=0;
    for(const c of chosen) {
      try {if(core.makeTask(next,c).created) created++;}
      catch(err) {notice(c.name+'：'+err.message,true);return;}
    }
    scene.tasks=next.tasks;go('tasks');edited();
    if(!unsaved) notice(created?'已生成 '+created+' 项整改任务。':'所选改造机会均已生成整改任务。');
  }
  function renderCapability(host) {
    caption(host,'六项数字化能力','逐项核对现状、依据及目标状态；对计划改进的缺口填写行动安排。');
    const bar=element('div',{class:'check-nav','aria-label':'能力条目'});
    host.append(bar);
    const c=core.checkpoints.find(x=>x.id===activeCheck)||core.checkpoints[0];
    for(const item of core.checkpoints) bar.append(action(item.id+' '+item.name,()=>{
      activeCheck=item.id;notice('');draw();
    },{'data-check':item.id,'aria-current':item.id===c.id?'step':'false'}));
    const row=scene.rows[c.id]||(scene.rows[c.id]={});
    const sheet=element('div',{class:'subpanel','data-check-detail':c.id});host.append(sheet);
    sheet.append(element('h3',{},c.id+' · '+c.name),para(c.criterion),para('取证参考 · '+c.evidence,'fine'));
    const g=grid(sheet), rowOpts={attr:'data-row'};
    control(g,'当前状态','current',row,{...rowOpts,options:states,refresh:true});
    control(g,'目标状态','target',row,{...rowOpts,options:targetStates,refresh:true});
    if(row.current==='na') control(g,'现状不适用理由','naReason',row,{...rowOpts,long:true});
    if(row.target==='na') control(g,'目标不适用理由','targetNaReason',row,{...rowOpts,long:true});
    control(g,'判断依据与记录','note',row,{...rowOpts,long:true,wide:true});
    refs(sheet,'本项佐证',row,'evidenceIds');
    const project=element('div',{class:'subpanel'});host.append(project);
    project.append(element('h3',{},'改造机会与选择'));
    const plan=grid(project);
    control(plan,'改造项目名称','opportunity',row,rowOpts);
    for(const [field,label] of [['feasibility','实施可行性'],['benefit','预期效益'],['interest','实施意愿']]) {
      control(plan,label,field,row,{...rowOpts,options:priorities});
    }
    toggle(project,'选择这项改造机会并生成整改任务','data-row','selected',Boolean(row.selected),checked=>{row.selected=checked;edited();draw();});
    if (row.selected) {
      const pg=grid(project);
      control(pg,'负责人','owner',row,rowOpts);
      control(pg,'整改基线','baseline',row,rowOpts);
      control(pg,'验收目标','goal',row,rowOpts);
      control(pg,'整改期限','due',row,{...rowOpts,type:'date'});
    }
    const selected=core.checkpoints.filter(item=>scene.rows[item.id]?.selected).length;
    host.append(action('生成所选整改任务（'+selected+'）',generate,{id:'up-generate',class:'btn primary'}));
    const summary=element('div',{class:'statusbox'});summary.append(element('h3',{},'场景能力覆盖率'),para(''));summary.lastChild.id='up-cap-result';host.append(summary);
  }
  function today() {
    const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
  }
  function reviewInput(host,key,label,value,type,options) {
    const box=element('label',{class:'field'});box.append(element('span',{},label));
    const n=element(options?'select':type==='textarea'?'textarea':'input',{'data-review':key});
    if(options) for(const [v,title] of options) n.append(element('option',{value:v},title));
    else if(type!=='textarea') n.type=type||'text';
    n.value=value??'';box.append(n);host.append(box);return n;
  }
  function renderTasks(host) {
    caption(host,'整改任务与复评','填写中的复评保存在本标签页。点击“保存复评记录”后纳入场景报告。');
    if(!scene.tasks.length) {host.append(para('本场景尚无整改任务。'),action('选择改造机会',()=>go('capability')));return;}
    for(const task of scene.tasks) {
      const card=element('article',{class:'task-card','data-task':task.criterionId});
      card.append(element('h3',{},task.title),para(task.criterionId+' · '+statusNames[task.status]+' · '+task.owner+' · '+task.due,'fine'),
        para('整改基线　'+task.baseline),para('验收目标　'+task.goal));
      const chosen=(task.evidenceIds||[]).map(id=>bank.find(x=>x.id===id)?.title||id);
      if(chosen.length)card.append(para('立项凭证　'+chosen.join('、'),'fine'));
      for(const r of task.reviews||[]) {
        const prior=element('div',{class:'review-line'});
        prior.append(element('small',{},r.date+' · '+r.reviewer+' · '+statusNames[r.status]),para(r.actual));
        card.append(prior);
      }
      const form=element('details',{class:'fold'});form.open=true;form.append(element('summary',{},'登记复评'));
      const rg=grid(form), key=formKey('review',task.id), draft=formDraft(key);
      const date=reviewInput(rg,'date','复评日期',draft.date??today(),'date');
      const reviewer=reviewInput(rg,'reviewer','复核人',draft.reviewer??'','text');
      const actual=reviewInput(rg,'actual','实际结果与单位',draft.actual??'','textarea');
      const status=reviewInput(rg,'status','任务状态',draft.status??(task.status==='closed'?'closed':'in_progress'),'',Object.entries(statusNames));
      const record={evidenceIds:Array.isArray(draft.evidenceIds)?draft.evidenceIds.slice():[]};
      function rememberReview(event) {
        const node=event.target;
        if(node.dataset.review) draft[node.dataset.review]=node.value;
        else if(node.hasAttribute('data-review-evidence')) {
          draft.evidenceIds=[...form.querySelectorAll('[data-review-evidence]:checked')].map(input=>input.value);
        } else return;
        saveForm(key,draft);
      }
      form.addEventListener('input',rememberReview);
      form.addEventListener('change',rememberReview);
      refs(form,'本次验收凭证',record,'evidenceIds',false);
      form.append(action('保存复评记录',()=>{
        const validated=record.evidenceIds.filter(id=>bank.some(item=>item.id===id));
        try {
          const candidate=JSON.parse(JSON.stringify(scene));
          core.reviewTask(candidate.tasks.find(t=>t.id===task.id),{date:date.value,reviewer:reviewer.value,actual:actual.value,status:status.value,evidenceIds:validated});
          if(!persist(candidate)) return;
          saveForm(key,null);draw();notice('已记录本次复评。');
        }catch(err){notice(err.message,true);}
      },{'data-review-save':task.criterionId}));
      card.append(form);host.append(card);
    }
  }
  function renderEvidence(host) {
    caption(host,'共用证据','登记原件的来源位置、原始观测与台账编号。同园区同期间的场景、自评和绿色专项可引用同一条记录。');
    if(bankError)host.append(para(bankError));
    const form=element('form',{class:'subpanel'});
    const g=grid(form);
    const controls={}, key=formKey('evidence'), draft=formDraft(key);
    for(const [field,title,placeholder,long] of [
      ['title','凭证名称','例如 业务办理时长月报',false],['source','证据出处','文件名、日期、页码或记录号',false],['observation','原始观测','数值、单位、记录范围与期间',true]
    ]) {
      const l=element('label',{class:'field'+(long?' wide':'')});l.append(element('span',{},title));
      const n=element(long?'textarea':'input',{id:'up-e-'+field,placeholder});if(!long)n.type='text';if(field==='source')n.required=true;
      n.value=draft[field]??'';
      n.addEventListener('input',()=>{draft[field]=n.value;saveForm(key,draft);});
      controls[field]=n;l.append(n);g.append(l);
    }
    form.append(element('button',{type:'submit',class:'btn primary',id:'up-e-add'},'登记共用证据'));
    form.addEventListener('submit',evt=>{
      evt.preventDefault();
      try {const saved=evidence.add(scope,{title:controls.title.value,source:controls.source.value,observation:controls.observation.value});
        saveForm(key,null);loadBank();draw();notice('已登记 '+saved.title+' · '+saved.id+'。可在实绩或能力条目中引用。');
      }catch(err){notice(err.message,true);}
    });
    host.append(form,element('h3',{},'本园区本期凭证（'+bank.length+'）'));
    if(!bank.length)host.append(para('尚无凭证。先填写证据出处，或在园区标准自评中登记。'));
    for(const item of bank) {
      const d=element('div',{class:'evidence-item','data-evidence':item.id});d.append(element('h3',{},item.title),para(item.source),element('small',{},item.id));
      if(item.observation)d.append(para(item.observation,'fine'));host.append(d);
    }
  }
  const renderers={scene:renderScene,impact:renderImpact,capability:renderCapability,tasks:renderTasks,evidence:renderEvidence};
  function preservingFormFocus(update) {
    const field=document.activeElement, card=field?.closest('[data-task]');
    const attr=['data-review','data-review-evidence'].find(a=>field?.hasAttribute(a));
    let selector='';
    if(card && attr) selector='[data-task="'+CSS.escape(card.dataset.task)+'"] ['+attr+'="'+CSS.escape(field.getAttribute(attr))+'"]';
    else if(field?.id.startsWith('up-e-')) selector='#'+CSS.escape(field.id);
    const start=selector?field.selectionStart:null, end=selector?field.selectionEnd:null;
    update();
    const restored=selector && document.querySelector(selector);
    if(restored) {
      restored.focus({preventScroll:true});
      if(start!=null) restored.setSelectionRange(start,end);
    }
  }
  function draw() {
    $('up-work').hidden=!scene;const host=$('up-body');host.replaceChildren();
    if(scene) {
      $('up-scene-title').textContent=scene.name;
      document.querySelectorAll('[data-tab]').forEach(n=>n.setAttribute('aria-current',n.dataset.tab===activeTab?'page':'false'));
      renderers[activeTab](host);
    }
    drawSummary();
  }
  window.addEventListener('beforeunload',e=>{if(unsaved || [...sessionOnlyFallback.values()].some(Boolean)){e.preventDefault();e.returnValue='';}});
  window.addEventListener('storage',e=>{
    if(cloud)return;
    if(!scope || unsaved)return;
    if(e.key?.startsWith(recordPrefix) || e.key===null) {
      if(e.key && !e.key.startsWith(area(scope))) return;
      if(e.key && scene && e.key!==keyFor(scope,scene.id)) {
        listOptions(draftList(scope)).value=scene.id;
      } else {
        preservingFormFocus(()=>currentList(scene?.id));
      }
      return;
    }
    if(e.key?.startsWith('openflowone.park-evidence.record.v1:'+JSON.stringify([scope.park,scope.period])+':')) {
      loadBank();
      preservingFormFocus(draw);
    }
  });
  let start=null;
  try {
    const raw=stores.sessionStorage.getItem(transferKey);stores.sessionStorage.removeItem(transferKey);
    if(raw)start=JSON.parse(raw);
  }catch{}
  let previous;
  try {previous=JSON.parse(stores.sessionStorage.getItem(lastKey));}catch{}
  if(start && previous && trim(start.park)===trim(previous.park) && trim(start.period)===trim(previous.period)) {
    start={...start,id:previous.id};
  }
  if(!start) start=previous;
  if(!start) {try {start=JSON.parse(stores.localStorage.getItem(lastKey));}catch{}}
  if(trim(start?.park) && trim(start?.period)) openScope(start,typeof start.id==='string'?start.id:'',start.tab);
  else $('up-save').textContent='当前浏览器';
  // Enable archive navigation after bindings and incoming scope restoration are complete.
  const scopeForm=$('up-scope-form');
  for (const control of scopeForm.elements) control.disabled=false;
  scopeForm.removeAttribute('aria-busy');
  for (const link of document.querySelectorAll('[data-transfer]')) link.removeAttribute('inert');
})();
