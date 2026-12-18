/* Account data lives in one authenticated editor in memory. Guest storage remains separate. */
(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const team=window.ParkTeam;
  const sessionKey='openflowone.park-cloud.session.v1';
  const revokedPrefix='openflowone.park-cloud.signed-out.';
  const revocations=typeof BroadcastChannel==='function'?new BroadcastChannel('openflowone.park-cloud.logout.v1'):null;
  const transferKey='openflowone.park-evidence.scope-transfer.v1';
  const modules={standard:'/park-standard/?cloud=1#assessment',upgrade:'/park-upgrade/?cloud=1#project',eco:'/eco-park/?cloud=1#setup'};
  const paths=Object.fromEntries(Object.entries(modules).map(([id,route])=>[new URL(route,location.origin).pathname,id]));
  const benign=new Set([transferKey,'openflowone.park-standard.scoped.v1:last','openflowone.park-upgrade.last.v1','openflowone.eco-park.active.v1']);
  let session=null, current=null, busy=false, checking=null, hiddenAt=0;
  const notice=text=>{$('cloud-notice').textContent=text;};
  const scopeText=s=>s.park+' · '+s.period;
  const stamp=time=>new Intl.DateTimeFormat('zh-CN',{dateStyle:'short',timeStyle:'medium'}).format(new Date(time));
  const isCurrent=doc=>current===doc && doc.owner===session?.user.id;
  function lock(value) {
    $('main').classList.toggle('cloud-locked',value);
    $('cloud-lock-panel').hidden=!value;
  }
  function revoked(id){
    try{return !!id && localStorage.getItem(revokedPrefix+id)!==null;}catch{return false;}
  }
  function announceLogout(id) {
    // Opaque UI session IDs only. No password, token, account name or assessment is shared.
    try{
      for(const key of Object.keys(localStorage).filter(k=>k.startsWith(revokedPrefix))) {
        if(Number(localStorage.getItem(key))<Date.now()-8*86400000)localStorage.removeItem(key);
      }
      localStorage.setItem(revokedPrefix+id,String(Date.now()));
    }catch{}
    revocations?.postMessage(id);
  }
  function signedOut(id){
    if(!id || session?.id!==id)return;
    team.clearSession(true);showLogin();notice('该登录会话已退出。');
  }
  if(revocations)revocations.onmessage=event=>signedOut(event.data);
  window.addEventListener('storage',event=>{if(event.key?.startsWith(revokedPrefix)&&event.newValue)signedOut(event.key.slice(revokedPrefix.length));});
  function signal(doc,state,message) {
    if(!isCurrent(doc))return;
    doc.state=state;
    $('cloud-reauth').hidden=!doc.expired;
    const status=$('cloud-status');
    status.dataset.state=state;status.textContent=message;
    $('cloud-recovery').hidden=!['conflict','error'].includes(state);
    $('cloud-retry').hidden=state==='conflict';
    $('cloud-latest').hidden=state!=='conflict';
  }
  function expire(doc) {
    if(!isCurrent(doc))return;
    doc.expired=true;clearTimeout(doc.delay);lock(true);
    signal(doc,'error','登录已过期。输入当前账号的密码后，可继续填写并保存。');
  }
  function remember(value) {
    try {
      if(value) sessionStorage.setItem(sessionKey,JSON.stringify(value));
      else sessionStorage.removeItem(sessionKey);
    } catch { /* Sessions still work in memory until this tab closes. */ }
  }
  async function api(route,{token=session?.token,method='GET',body}={}) {
    const origin=window.ParkCloudConfig?.origin;
    if(!origin)throw Error('云服务地址尚未配置。');
    const headers={Accept:'application/json'};
    if(token)headers.Authorization='Bearer '+token;
    if(body!==undefined)headers['Content-Type']='application/json';
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);
    try {
      const response=await fetch(new URL('/v1/'+route,origin),{method,headers,body:body===undefined?undefined:JSON.stringify(body),cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:controller.signal});
      let data;
      try{data=await response.json();}catch{throw Error('云服务返回了无法读取的应答。');}
      if(!response.ok){
        const message=data.message||data.error?.message||(typeof data.error==='string'?data.error:'云端请求未完成');
        const error=new Error(message);error.status=response.status;
        if(response.status===401&&token&&token===session?.token&&route!=='me'){
          if(current){expire(current);void verify();}else showLogin();
        }
        throw error;
      }
      return data;
    } catch(error) {
      if(error instanceof TypeError||error.name==='AbortError')throw Error('暂时无法连接云端，请检查网络后重试。');
      throw error;
    } finally {clearTimeout(timer);}
  }
  const routeFor=(scope,spaceId)=>'archive?'+new URLSearchParams({park:scope.park,period:scope.period,...(spaceId?{spaceId}:{})});
  async function dropAccess(doc) {
    if(!isCurrent(doc))return;
    await dashboard();
    if(session?.user.id===doc.owner)notice('当前园区的访问权限已变更，请查阅可访问的档案。');
  }
  async function access(doc) {
    if(!isCurrent(doc))return false;
    try {
      const result=await api('space?'+new URLSearchParams({spaceId:doc.spaceId}),{token:doc.token});
      if(!isCurrent(doc))return false;
      if(result.role===doc.role)return true;
      doc.role=result.role;
      if(doc.frame)doc.frame.inert=true;
      clearTimeout(doc.delay);doc.saved=doc.changed;doc.outgoing=null;doc.blocked=true;
      try{await open(doc.scope,false,doc.spaceId);}
      catch{await dropAccess(doc);return false;}
      notice('成员权限已更新，已重新打开云端保存的档案。');
      return false;
    }catch(error){
      if(error.status===403||error.status===404){await dropAccess(doc);return false;}
      throw error;
    }
  }
  function memoryStore(change) {
    const records=new Map();
    return {
      get length(){return records.size;},
      key(i){return Array.from(records.keys())[i]??null;},
      getItem(key){return records.get(String(key))??null;},
      setItem(key,value){
        key=String(key);value=String(value);
        if(records.get(key)===value)return;
        records.set(key,value);if(!benign.has(key))change();
      },
      removeItem(key){key=String(key);if(records.delete(key)&&!benign.has(key))change();}
    };
  }
  function makeDocument(scope,revision,updatedAt,meta={}) {
    const doc={scope,spaceId:meta.spaceId,role:meta.role||'admin',ownerName:meta.ownerName||session.user.username,owner:session.user.id,token:session.token,revision,updatedAt,changed:0,saved:0,delay:0,running:null,outgoing:null,failures:0,state:'idle',module:null,frame:null};
    const changed=()=>{
      if(!isCurrent(doc)||doc.role==='viewer'||doc.blocked)return;
      ++doc.changed;
      if(doc.state==='conflict'||doc.expired)return;
      signal(doc,'dirty','正在等待保存…');schedule(doc,500);
    };
    doc.localStorage=memoryStore(changed);doc.sessionStorage=memoryStore(changed);
    doc.backup=window.ParkBackup.createAPI(doc);
    return doc;
  }
  function schedule(doc,delay) {
    clearTimeout(doc.delay);
    if(isCurrent(doc)&&doc.state!=='conflict')doc.delay=setTimeout(()=>{void flush(doc);},delay);
  }
  async function transmit(doc) {
    while(isCurrent(doc) && !doc.blocked && doc.saved<doc.changed) {
      signal(doc,'saving','正在保存到云端…');
      const attempt=doc.outgoing || {serial:doc.changed,revision:doc.revision,bundle:await doc.backup.create(doc.scope)};
      if(!isCurrent(doc)||doc.blocked||doc.expired||doc.role==='viewer')return false;
      doc.outgoing=attempt;
      let accepted;
      try {
        accepted=await api('archive',{method:'PUT',token:doc.token,body:{spaceId:doc.spaceId,revision:attempt.revision,bundle:attempt.bundle}});
      }catch(error){
        if(error.status===403 || error.status===404){
          if(!await access(doc))return false;
          throw error;
        }
        if(error.status!==409)throw error;
        // A connection may have failed after the server committed the previous request.
        const remote=await api(routeFor(doc.scope,doc.spaceId),{token:doc.token});
        if(remote.bundle?.sha256!==attempt.bundle.sha256) {
          signal(doc,'conflict','此档案已在另一处更新。可先下载本页修改，再打开云端版本核对。');return false;
        }
        accepted=remote;
      }
      doc.revision=accepted.revision;doc.updatedAt=accepted.updatedAt;
      doc.saved=attempt.serial;doc.failures=0;doc.outgoing=null;
    }
    if(!isCurrent(doc))return false;
    signal(doc,'saved','云端已保存 · '+stamp(doc.updatedAt));
    return true;
  }
  function flush(doc) {
    if(!isCurrent(doc)||doc.state==='conflict'||doc.expired||doc.blocked) return Promise.resolve(false);
    if(doc.role==='viewer')return Promise.resolve(true);
    clearTimeout(doc.delay);
    if(doc.running)return doc.running;
    doc.running=transmit(doc).catch(error=>{
      if(!isCurrent(doc))return false;
      if(error.status===401)expire(doc);
      if(error.status && error.status!==429 && error.status<500 && error.status!==401)doc.outgoing=null;
      signal(doc,'error',error.status===401?'登录已过期，本页修改已保留。重新验证当前账号即可继续保存。':'尚未保存。'+error.message);
      if(!error.status || error.status===429 || error.status>=500)schedule(doc,Math.min(60000,2000*2**Math.min(doc.failures++,5)));
      return false;
    }).finally(()=>{doc.running=null;});
    return doc.running;
  }
  function closeEditor() {
    if(current){clearTimeout(current.delay);clearInterval(current.accessTimer);} team.close();
    current=null;$('cloud-frame-host').replaceChildren();$('cloud-working').hidden=true;
  }
  function showLogin() {
    lock(false);closeEditor();team.clearSession();window.ParkCloudAdopt?.clear();session=null;remember(null);$('cloud-username').value='';
    $('cloud-account').textContent='';$('cloud-list').replaceChildren();
    $('cloud-active').textContent='';$('cloud-status').textContent='';
    $('cloud-dashboard').hidden=true;$('cloud-identity').hidden=true;
    $('cloud-auth').hidden=false;$('cloud-password').value='';$('cloud-reauth-password').value='';
    $('cloud-park').value='';$('cloud-period').value='';
  }
  function showIdentity() {
    $('cloud-account').textContent=session.user.username;
    $('cloud-identity').hidden=false;$('cloud-auth').hidden=true;
  }
  let listRevision=0;
  async function dashboard() {
    closeEditor();showIdentity();team.dashboard();const viewer=session, revision=++listRevision;
    $('cloud-dashboard').hidden=false;notice('');$('cloud-list').textContent='正在读取档案…';
    window.ParkCloudAdopt?.refresh({userId:viewer.user.id,pushNew:bundle=>{
      if(session!==viewer||current)throw Error('请重新登录并选择要转入的档案。');
      return api('archive',{method:'PUT',token:viewer.token,body:{revision:0,bundle}});
    },onSaved:()=>session===viewer&&!current?dashboard():null});
    try {
      const {archives}=await api('archives?collab=1',{token:viewer.token});
      if(viewer!==session||current||revision!==listRevision)return;
      team.spaces(archives);const list=$('cloud-list');list.replaceChildren();
      if(!archives.length){list.textContent='尚无云端档案。填写园区名称和期间即可开始。';return;}
      for(const entry of archives){
        const button=document.createElement('button'),title=document.createElement('strong'),date=document.createElement('small');
        button.type='button';button.dataset.park=entry.park;button.dataset.period=entry.period;
        button.dataset.spaceId=entry.spaceId;button.dataset.role=entry.role;
        const role={admin:'管理员',editor:'可编辑',viewer:'只读'}[entry.role];
        title.textContent=scopeText(entry);date.textContent=(role||'')+' · 管理员 '+entry.ownerName+' · 上次保存 '+stamp(entry.updatedAt);
        button.append(title,date);
        button.addEventListener('click',()=>run(()=>open({park:entry.park,period:entry.period},false,entry.spaceId)));
        list.append(button);
      }
    }catch(error){
      if(viewer!==session||revision!==listRevision||current)return;
      $('cloud-list').textContent='';
      if(error.status===401)showLogin();
      notice(error.message);
    }
  }
  function run(fn) {
    if(busy)return;
    busy=true;
    for(const id of ['cloud-login','cloud-register','cloud-create','cloud-refresh','cloud-logout','cloud-back'])$(id).disabled=true;
    return Promise.resolve().then(fn).catch(error=>notice(error.message)).finally(()=>{
      busy=false;
      for(const id of ['cloud-login','cloud-register','cloud-create','cloud-refresh','cloud-logout','cloud-back'])$(id).disabled=false;
    });
  }
  function mount(doc,id) {
    if(!isCurrent(doc))return;
    doc.sessionStorage.setItem(transferKey,JSON.stringify(doc.scope));
    const frame=document.createElement('iframe');
    frame.id='cloud-editor';frame.title=$('cloud-'+id).textContent+'填报区';
    frame.referrerPolicy='no-referrer';frame.src=modules[id];doc.module=id;doc.frame=frame;
    $('cloud-frame-host').replaceChildren(frame);
    for(const btn of document.querySelectorAll('.modules button'))btn.setAttribute('aria-current',btn.dataset.module===id?'page':'false');
  }
  async function switchModule(id) {
    const doc=current;
    if(!doc || !modules[id] || id===doc.module)return;
    if(!await access(doc)||!await flush(doc))return;
    mount(doc,id);
  }
  async function exportAudit(doc,child) {
    if(!isCurrent(doc)||doc.frame?.contentWindow!==child)throw Error('请在当前档案工作台导出报告。');
    if(!await access(doc)||!await flush(doc))throw Error('请先确认当前访问权限和保存状态，再导出报告。');
    const revision=doc.revision,serial=doc.changed,entries=[];
    let cursor=null;
    do{
      const page=await memberRequest(team.auditRoute(doc,{},cursor,revision,100),{token:doc.token});
      if(!isCurrent(doc)||doc.frame?.contentWindow!==child||doc.changed!==serial||doc.revision!==revision)
        throw Error('档案在导出期间发生变化，请重新导出。');
      entries.push(...page.entries);
      cursor=page.nextCursor;
    }while(cursor!==null);
    return {entries,revision,spaceId:doc.spaceId,scope:{...doc.scope}};
  }
  // The editor passes its own WindowProxy, never a supplied account or park identifier.
  window.ParkCloudFrame=Object.freeze({connect(child) {
    const doc=current;
    if(!doc||!isCurrent(doc)||child!==doc.frame?.contentWindow||child.location.origin!==location.origin||
      paths[child.location.pathname]!==doc.module||!child.location.search.includes('cloud=1'))return null;
    return Object.freeze({localStorage:doc.localStorage,sessionStorage:doc.sessionStorage,scope:Object.freeze({...doc.scope}),role:doc.role,
      getAudit:()=>exportAudit(doc,child),
      showAudit:filter=>{if(isCurrent(doc)&&doc.frame.contentWindow===child)team.showAudit(filter);},
      go:id=>{if(isCurrent(doc))return run(()=>switchModule(id));}});
  }});
  async function open(scope,fresh=false,spaceId=null) {
    const viewer=session;
    if(!viewer)return;
    notice(fresh?'正在建立云端档案…':'正在读取云端档案…');
    let doc;
    if(fresh) {
      doc=makeDocument(scope,0,null,{spaceId});
      const key=JSON.stringify([scope.park,scope.period]);
      doc.localStorage.setItem('openflowone.park-standard.scoped.v1:'+key,JSON.stringify({project:scope.park,period:scope.period,rubric:'',rows:{},evidenceVersion:1}));
      const bundle=await doc.backup.create(scope);
      const accepted=await api('archive',{token:viewer.token,method:'PUT',body:{...(spaceId?{spaceId}:{}),bundle,revision:0}});
      doc.spaceId=accepted.spaceId;doc.role=accepted.role;doc.ownerName=accepted.ownerName||viewer.user.username;
      doc.revision=accepted.revision;doc.updatedAt=accepted.updatedAt;
    }else{
      const remote=await api(routeFor(scope,spaceId),{token:viewer.token});
      if(session!==viewer)return;
      if(remote.bundle?.scope?.park!==scope.park||remote.bundle?.scope?.period!==scope.period)throw Error('返回的档案与所选园区或期间不一致。');
      doc=makeDocument(scope,remote.revision,remote.updatedAt,remote);
      await doc.backup.restore(remote.bundle);
    }
    if(session!==viewer)return;
    closeEditor();current=doc;window.ParkCloudAdopt?.clear();
    $('cloud-dashboard').hidden=true;$('cloud-working').hidden=false;$('cloud-active').textContent=scopeText(scope);
    team.role(doc);
    notice('');signal(doc,'saved',(doc.role==='viewer'?'只读 · 云端保存时间 ':'云端已保存 · ')+stamp(doc.updatedAt));mount(doc,'standard');
    doc.accessTimer=setInterval(()=>{if(!document.hidden&&!doc.expired&&!doc.checkingAccess&&!busy) {
      doc.checkingAccess=true;access(doc).catch(()=>{}).finally(()=>{doc.checkingAccess=false;});
    }},20000);
  }
  $('cloud-auth-form').addEventListener('submit',event=>{
    event.preventDefault();const registering=event.submitter?.id==='cloud-register';
    void run(async()=>{
      notice(registering?'正在建立账号…':'正在登录…');
      const username=$('cloud-username').value.trim(),password=$('cloud-password').value;
      const response=await api(registering?'register':'login',{token:null,method:'POST',body:{username,password}});
      session={user:response.user,token:response.token,id:crypto.randomUUID()};
      remember(session);$('cloud-password').value='';$('cloud-reauth-password').value='';await dashboard();
    });
  });
  $('cloud-create-form').addEventListener('submit',event=>{
    event.preventDefault();const scope={park:$('cloud-park').value.trim(),period:$('cloud-period').value.trim()};
    if(!scope.park||!scope.period){notice('请填写园区名称与评估期间。');return;}
    run(()=>open(scope,true,$('team-new-space').value||null));
  });
  $('cloud-refresh').addEventListener('click',()=>run(dashboard));
  $('cloud-back').addEventListener('click',()=>run(async()=>{if(current&&await flush(current))await dashboard();}));
  for(const btn of document.querySelectorAll('.modules button'))btn.addEventListener('click',()=>run(()=>switchModule(btn.dataset.module)));
  $('cloud-retry').addEventListener('click',()=>{if(current)void flush(current);});
  $('cloud-latest').addEventListener('click',()=>run(async()=>{
    if(!current||!confirm('放弃本页尚未同步的修改，打开云端最新档案？'))return;
    await open(current.scope,false,current.spaceId);
  }));
  $('cloud-copy').addEventListener('click',()=>run(async()=>{
    const doc=current;if(!doc||!await access(doc))return;
    const bundle=await doc.backup.create(doc.scope);
    const url=URL.createObjectURL(new Blob([JSON.stringify(bundle)],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download='园区云档案_本页副本_'+new Date().toISOString().slice(0,10)+'.json';
    document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
  }));
  $('cloud-reauth').addEventListener('submit',event=>{
    event.preventDefault();
    run(async()=>{
      const doc=current;if(!doc?.expired)return;
      const password=$('cloud-reauth-password').value;
      const result=await api('login',{token:null,method:'POST',body:{username:session.user.username,password}});
      if(!isCurrent(doc) || result.user.id!==doc.owner)throw Error('请使用该档案所属账号重新登录。');
      session={user:result.user,token:result.token,id:crypto.randomUUID()};doc.token=result.token;doc.expired=false;
      $('cloud-reauth-password').value='';remember(session);notice('');
      await verify();
    });
  });
  $('cloud-logout').addEventListener('click',()=>run(async()=>{
    const viewer=session,doc=current;if(!viewer)return;
    if(doc?.frame)doc.frame.inert=true;
    try {
      if(doc && doc.saved!==doc.changed && !await flush(doc) &&
         !confirm('本页尚有未保存的修改，仍要退出吗？可先取消并下载本页备份。'))return;
      announceLogout(viewer.id);team.clearSession(true);showLogin();notice('已退出本设备，正在注销云端会话…');
      try{await api('logout',{method:'POST',token:viewer.token});notice('已退出账号。');}
      catch(error){notice(error.status===401?'已退出账号。':'本设备已退出。网络未能确认云端会话撤销。');}
    }finally{if(isCurrent(doc||{}))doc.frame.inert=false;}
  }));
  window.addEventListener('beforeunload',event=>{
    if(current&&current.changed!==current.saved){event.preventDefault();event.returnValue='';}
  });
  async function verify() {
    const viewer=session;if(!viewer)return;
    if(revoked(viewer.id)){signedOut(viewer.id);return;}
    if(checking?.viewer===viewer)return checking.promise;
    lock(true);notice('正在验证登录会话…');
    const promise=(async()=>{
      try {
        const me=await api('me',{token:viewer.token});
        if(session!==viewer)return;
        if(revoked(viewer.id) || me.user.id!==viewer.user.id){signedOut(viewer.id);return;}
        if(current&&!await access(current)){lock(false);return;}
        lock(false);notice('');if(current)await flush(current);
      }catch(error){
        if(session!==viewer)return;
        if(error.status===401){
          if(current)expire(current);
          else showLogin();
        }
        notice(error.message);
      }
    })().finally(()=>{if(checking?.viewer===viewer)checking=null;});
    checking={viewer,promise};return promise;
  }
  $('cloud-unlock').addEventListener('click',()=>void verify());
  window.addEventListener('online',()=>{if($('main').classList.contains('cloud-locked'))void verify();else if(current)void flush(current);});
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){hiddenAt=Date.now();if(current)void flush(current);}
    else if(session && (revoked(session.id)||hiddenAt && Date.now()-hiddenAt>30000))void verify();
  });
  window.addEventListener('pagehide',event=>{if(event.persisted&&session)lock(true);});
  window.addEventListener('pageshow',event=>{if(event.persisted&&session)void verify();});
  async function memberRequest(route,options) {
    const doc=current;
    try{return await api(route,options);}
    catch(error){
      if(doc&&isCurrent(doc)&&(error.status===403||error.status===404))await access(doc);
      throw error;
    }
  }
  team.init({api:memberRequest,flush,current:()=>current,session:()=>session,dashboard,notice});
  (async()=>{
    try{
      const old=JSON.parse(sessionStorage.getItem(sessionKey));
      if(old?.token&&!revoked(old.id)){const me=await api('me',{token:old.token});
        if(!revoked(old.id)){session={user:me.user,token:old.token,id:old.id||crypto.randomUUID()};remember(session);await dashboard();return;}}
    }catch(error){if(error.status!==401 && error.message)notice(error.message);}
    showLogin();if($('cloud-notice').textContent==='正在连接云档案…')notice('');
  })();
})();
