(() => {
  'use strict';
  const api=window.ParkBackup;
  const $=id=>document.getElementById(id);
  const transferKey='openflowone.park-evidence.scope-transfer.v1';
  const maxFileBytes=api?.MAX_BYTES ?? 32*1024*1024;
  const groups=[
    ['standardRows','团标填报项'],['ecoRows','生态填报项'],['scenes','数字化场景'],
    ['evidence','共用证据'],['tasks','整改任务'],['reviews','复评记录'],['pending','待提交或待核']
  ];
  const stats=(element,counts)=>{
    const children=groups.map(([key,label])=>{
      const row=document.createElement('div'),name=document.createElement('dt'),value=document.createElement('dd');
      name.textContent=label;
      value.textContent=String(counts[key]);
      row.append(name,value);
      return row;
    });
    element.replaceChildren(...children);
    element.hidden=false;
  };
  function showWarnings(element,items=[]) {
    element.replaceChildren(...items.map(message=>{
      const li=document.createElement('li');
      li.textContent=String(message);
      return li;
    }));
    element.hidden=!items.length;
  }
  const messageOf=error=>error instanceof Error?error.message:'无法处理该档案，请重新选择文件。';
  const scopeKey=scope=>scope?JSON.stringify([scope.park,scope.period]):'';
  const scopeText=scope=>scope.park+' · '+scope.period;
  function consumeScope() {
    try {
      const raw=sessionStorage.getItem(transferKey);
      sessionStorage.removeItem(transferKey);
      const scope=JSON.parse(raw);
      if(scope && typeof scope.park==='string' && typeof scope.period==='string')return scope;
    } catch { /* The picker still lists all saved scopes. */ }
    return null;
  }
  if(!api) {
    $('page-error').hidden=false;
    $('page-error').textContent='备份组件未能载入，请刷新页面后再试。';
    return;
  }

  let scopes=new Map(),selectionRevision=0;
  const selectedScope=()=>scopes.get($('backup-scope').value);
  async function showSelection() {
    const revision=++selectionRevision,scope=selectedScope();
    $('backup-export').disabled=true;
    $('backup-state').textContent='';
    $('backup-stats').hidden=true;
    showWarnings($('backup-warnings'));
    if(!scope)return;
    $('backup-note').textContent='正在读取档案内容…';
    try {
      const bundle=await api.create(scope);
      if(revision!==selectionRevision)return;
      const preview=api.inspect(bundle);
      stats($('backup-stats'),preview.counts);
      showWarnings($('backup-warnings'),preview.warnings);
      $('backup-note').textContent='';
      $('backup-export').disabled=false;
    } catch(error) {
      if(revision===selectionRevision)$('backup-note').textContent=messageOf(error);
    }
  }
  function refreshScopes(preferred=selectedScope()) {
    ++selectionRevision;
    const picker=$('backup-scope');
    $('backup-export').disabled=true;
    $('backup-stats').hidden=true;
    $('backup-state').textContent='';
    showWarnings($('backup-warnings'));
    scopes=new Map();
    picker.replaceChildren(new Option('选择园区与评估期间',''));
    try {
      for(const scope of api.listScopes()) {
        const key=scopeKey(scope);
        scopes.set(key,scope);
        picker.add(new Option(scopeText(scope),key));
      }
      const matching=scopes.has(scopeKey(preferred));
      if(matching)picker.value=scopeKey(preferred);
      else if(!preferred && scopes.size===1)picker.selectedIndex=1;
      picker.disabled=!scopes.size;
      if(!scopes.size)$('backup-note').textContent='当前浏览器还没有已保存的园区档案。已有备份可直接在本页恢复。';
      else if(preferred && !matching)$('backup-note').textContent=scopeText(preferred)+' 在本机暂无可备份资料。可以另选档案或恢复文件。';
      else $('backup-note').textContent=picker.value?'':'请选择需要备份的园区与期间。';
      if(picker.value)void showSelection();
    } catch(error) {
      picker.disabled=true;
      $('backup-note').textContent='读取本机档案失败。'+messageOf(error);
    }
  }
  function filenamePart(value) {
    const cleaned=String(value).replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_');
    const encoder=new TextEncoder();
    let length=0,part='';
    for(const char of cleaned) {
      length+=encoder.encode(char).length;
      if(length>80)break;
      part+=char;
    }
    return part;
  }
  function download(bundle,safety=false) {
    const file=new Blob([JSON.stringify(bundle)],{type:'application/json;charset=utf-8'});
    if(file.size>maxFileBytes)throw Error('档案超过 32 MiB 文件上限。');
    const link=document.createElement('a'),{park,period}=bundle.scope;
    const stamp=new Date().toISOString().replace(/[-:]/g,'').split('.')[0]+'Z';
    link.download=[filenamePart(park),filenamePart(period),safety?'恢复前安全副本':'园区档案备份',stamp].join('_')+'.json';
    const url=URL.createObjectURL(file);
    try {
      link.href=url;document.body.append(link);link.click();
    } finally {
      link.remove();window.setTimeout(()=>URL.revokeObjectURL(url),30000);
    }
    return link.download;
  }
  $('backup-scope').addEventListener('change',showSelection);
  $('backup-export').addEventListener('click',async()=>{
    const scope=selectedScope(), revision=selectionRevision;
    if(!scope)return;
    $('backup-export').disabled=true;
    try {
      const bundle=await api.create(scope);
      if(revision!==selectionRevision)return;
      const name=download(bundle);
      $('backup-state').textContent='已生成 '+name+'。请在浏览器的下载记录中确认文件。';
    } catch(error) {
      if(revision===selectionRevision)$('backup-state').textContent='备份失败。'+messageOf(error);
    } finally {
      if(revision===selectionRevision)$('backup-export').disabled=false;
    }
  });

  let bundle=null,safetyCopy=null,activeScope=null,readRevision=0,busy=false;
  function state(name,text) {
    const node=$('restore-state');
    node.dataset.state=name;
    node.textContent=text;
  }
  function showState(result) {
    const mode=result.status;
    activeScope=(mode==='restored'||mode==='identical')?result.scope:null;
    $('restore-links').hidden=!activeScope;
    $('restore-conflict').hidden=mode!=='conflict';
    $('restore-safe-download').disabled=false;
    $('restore-replace').disabled=!safetyCopy;
    $('restore-confirm').hidden=mode!=='new';
    $('restore-confirm').disabled=mode!=='new';
    $('restore-clear').hidden=false;
    const texts={
      new:['ready','备份校验通过，确认后将把这份档案写入本浏览器。'],
      identical:['identical','本机已有相同内容，可直接继续填写。'],
      conflict:['conflict','本机在同一园区、同一期间已有不同内容。'],
      restored:['restored','已恢复到本浏览器。可打开下方工作台继续填写。']
    };
    state(...texts[mode]);
  }
  function clearPreview() {
    bundle=null;safetyCopy=null;activeScope=null;
    $('restore-preview').hidden=true;
    $('restore-links').hidden=true;
    $('restore-conflict').hidden=true;
    $('restore-replace').disabled=true;
    $('restore-confirm').hidden=true;
    $('restore-confirm').disabled=true;
    $('restore-clear').hidden=true;
    state('idle','');
  }
  function formatTime(iso) {
    const date=new Date(iso);
    return new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',timeZoneName:'short'}).format(date);
  }
  function showPreview(info) {
    $('restore-preview').hidden=false;
    $('restore-scope').textContent=scopeText(info.scope);
    $('restore-date').textContent='备份时间　'+formatTime(bundle.exportedAt);
    stats($('restore-stats'),info.counts);
    showWarnings($('restore-warnings'),info.warnings);
    showState(info);
  }
  $('restore-clear').addEventListener('click',()=>{
    if(busy)return;
    ++readRevision;
    $('restore-file').value='';
    clearPreview();
    $('restore-file').focus();
  });
  $('restore-file').addEventListener('change',async()=>{
    const revision=++readRevision,file=$('restore-file').files[0];
    clearPreview();
    if(!file)return;
    $('restore-clear').hidden=false;
    state('reading','正在校验文件…');
    try {
      if(file.size>maxFileBytes)throw Error('文件超过 32 MiB。请选择本工具生成的 JSON 备份文件。');
      const parsed=await api.parse(await file.text());
      if(revision!==readRevision)return;
      const info=api.inspect(parsed);
      bundle=parsed;
      showPreview(info);
    } catch(error) {
      if(revision===readRevision){
        clearPreview();$('restore-clear').hidden=false;
        state('error',messageOf(error));
      }
    }
  });
  function setBusy(value) {
    busy=value;
    $('restore-file').disabled=value;
    $('restore-clear').disabled=value;
    $('restore-safe-download').disabled=value;
    $('restore-confirm').disabled=value || !bundle || $('restore-state').dataset.state!=='ready';
    $('restore-replace').disabled=value || !safetyCopy;
  }
  $('restore-safe-download').addEventListener('click',async()=>{
    if(!bundle || busy)return;
    safetyCopy=null;setBusy(true);
    try {
      const current=await api.create(bundle.scope);
      const info=api.inspect(bundle);
      if(info.status!=='conflict'){showPreview(info);return;}
      const name=download(current,true);
      safetyCopy=current;
      state('conflict','已生成 '+name+'。请确认安全副本已保存后，再选择替换。');
    } catch(error) {
      state('conflict','无法生成安全副本。'+messageOf(error));
    } finally {setBusy(false);}
  });
  async function apply(replace) {
    if(!bundle || busy || (replace && !safetyCopy))return;
    setBusy(true);
    try {
      const current=api.inspect(bundle);
      if(current.status==='identical' || (!replace && current.status==='conflict')){
        safetyCopy=null;showPreview(current);return;
      }
      const result=await api.restore(bundle,replace?{replace:safetyCopy}:undefined);
      safetyCopy=null;
      showState(result);
      refreshScopes(result.scope);
    } catch(error) {
      safetyCopy=null;
      let current=null;
      try {current=api.inspect(bundle);} catch { /* Display the original restore error. */ }
      if(current?.status==='conflict') {
        showPreview(current);
        state('conflict',messageOf(error)+' 请重新核对本机档案并下载最新安全副本。');
      } else if(current?.status==='identical')showPreview(current);
      else {
        // A failed write can be retried by selecting the original file again.
        clearPreview();$('restore-clear').hidden=false;
        $('restore-file').value='';
        state('error','恢复失败。'+messageOf(error)+' 处理后可重新选择文件。');
      }
    } finally {setBusy(false);}
  }
  $('restore-confirm').addEventListener('click',()=>void apply(false));
  $('restore-replace').addEventListener('click',()=>void apply(true));
  for(const link of $('restore-links').querySelectorAll('a')) {
    link.addEventListener('click',event=>{
      if(!activeScope){event.preventDefault();return;}
      try {sessionStorage.setItem(transferKey,JSON.stringify(activeScope));}
      catch {
        event.preventDefault();
        state('error','本浏览器无法传递档案范围。请从官网进入工作台，手动打开 '+scopeText(activeScope)+'。');
      }
    });
  }
  $('restore-file').disabled=false;
  refreshScopes(consumeScope());
  window.addEventListener('pageshow',event=>{
    if(!event.persisted)return;
    refreshScopes(consumeScope() || selectedScope());
    if(bundle) {
      safetyCopy=null;
      try {showPreview(api.inspect(bundle));}catch(error){clearPreview();state('error',messageOf(error));}
    }
  });
})();
