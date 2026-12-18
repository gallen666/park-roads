(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const sessionKey='openflowone.park-cloud.session.v1', revPrefix='openflowone.park-cloud.signed-out.';
  const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('openflowone.park-cloud.logout.v1'):null;
  const query=new URLSearchParams(location.search), toPark=query.get('next')==='park';
  const financeOrigin=['localhost','127.0.0.1'].includes(location.hostname)
    ? 'http://127.0.0.1:56324' : 'https://finance.openflowone.hk';
  const financeRequest=query.get('next')==='finance';
  const challenge=query.get('challenge'), state=query.get('state');
  const canAuthorize=financeRequest && window.self===window.top &&
    [challenge,state].every(value=>/^[0-9a-f]{64}$/.test(value));
  $('finance-entry').href=financeOrigin+'/finance-login?mode=openflow';
  $('finance-entry').hidden=canAuthorize;
  $('enter').hidden=canAuthorize;
  if(financeRequest)$('main').querySelector('h1').textContent='登录财务管理审查';
  const modes={
    login:['登录 OpenFlowOne','已有园区账号可直接登录。','登录'],
    register:['注册 OpenFlowOne 账号','用户名为 3–64 个字母、汉字、数字或 . _ @ + -。密码为 12–128 个字符。','创建账号'],
    reset:['用恢复码找回密码','输入用户名和保存的一次性恢复码。成功后其他设备将需要重新登录。','重设密码']
  };
  let mode='login', viewer=null, busy=false, portable=true;
  const notice=text=>{$('status').textContent=text;};
  const wipe=()=>{for(const id of ['password','confirm','reset-code','current','new-password','new-confirm'])$(id).value='';};
  function formMode(value) {
    mode=Object.hasOwn(modes,value)?value:'login';
    const [title,info,action]=modes[mode];
    $('access-title').textContent=title;$('access-help').textContent=info;$('submit').textContent=action;
    $('confirm-row').hidden=mode==='login';$('confirm').required=mode!=='login';
    $('key-row').hidden=mode!=='reset';$('reset-code').required=mode==='reset';
    $('password-label').textContent=mode==='reset'?'新密码':'密码';
    $('password').autocomplete=mode==='login'?'current-password':'new-password';
    for(const b of document.querySelectorAll('[data-mode]'))b.setAttribute('aria-current',b.dataset.mode===mode?'page':'false');
    wipe();
  }
  function forget() {
    viewer=null;try {sessionStorage.removeItem(sessionKey);}catch {}
    $('profile').hidden=true;$('access').hidden=false;$('account-name').textContent='';$('account-info').textContent='';
    $('code').textContent='';$('code-box').hidden=true;$('security').open=false;
    wipe();
  }
  function localLogout() {
    const id=viewer?.id;
    forget();
    if(id) {
      try {localStorage.setItem(revPrefix+id,String(Date.now()));} catch {}
      channel?.postMessage(id);
    }
  }
  function peerLogout(id) {if(id&&viewer?.id===id){forget();notice('当前会话已退出。');}}
  if(channel)channel.onmessage=e=>peerLogout(e.data);
  window.addEventListener('storage',e=>{if(e.key?.startsWith(revPrefix)&&e.newValue)peerLogout(e.key.slice(revPrefix.length));});
  async function request(route,body,token=viewer?.token) {
    const headers={Accept:'application/json'};
    if(token)headers.Authorization='Bearer '+token;
    if(body)headers['Content-Type']='application/json';
    const resp=await fetch(new URL('/v1/'+route,window.ParkCloudConfig.origin),{
      method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined,
      cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(22000)
    });
    const result=await resp.json();
    if(!resp.ok)throw Object.assign(Error(result.error||'请求未完成。'),{status:resp.status});
    return result;
  }
  async function profile() {
    const mine=viewer;
    const data=await request('account/profile',undefined,mine.token);
    if(mine!==viewer)return;
    $('access').hidden=true;$('profile').hidden=false;
    $('account-name').textContent=data.user.username;
    $('finance-confirm').hidden=!canAuthorize || !$('code-box').hidden;
    if (financeRequest && !canAuthorize) {
      $('account-info').textContent='授权请求不完整，请通过下方财务入口重新发起。';
      return;
    }
    $('account-info').textContent='注册于 '+new Intl.DateTimeFormat('zh-CN',{dateStyle:'long'}).format(new Date(data.createdAt))
      +' · '+(data.recoveryEnabled?'已设置恢复码':'尚未设置恢复码，可在下方安全设置中生成');
  }
  function showCode(code) {
    $('code').textContent=code.match(/.{1,6}/g).join('-');$('code-box').hidden=false;
    $('code-box').scrollIntoView({block:'nearest'});
  }
  async function action(operation) {
    if(busy)return;
    busy=true;
    const buttons=[...document.querySelectorAll('button')];for(const b of buttons)b.disabled=true;
    try {await operation();}
    catch(e){notice(e.status?e.message:'暂时无法完成请求。请检查网络后再试。');}
    finally {busy=false;for(const b of buttons)b.disabled=false;}
  }
  for(const b of document.querySelectorAll('[data-mode]'))b.addEventListener('click',()=>{formMode(b.dataset.mode);notice('');});
  $('access-form').addEventListener('submit',e=>{
    e.preventDefault();
    void action(async()=>{
      const username=$('name').value.trim(),password=$('password').value;
      if(mode!=='login' && password!==$('confirm').value){notice('两次输入的密码不一致。');return;}
      if(mode==='reset') {
        const data=await request('account/reset',{username,newPassword:password,recoveryCode:$('reset-code').value},null);
        forget();formMode('login');showCode(data.recoveryCode);notice('已重设密码。请保存新恢复码，再使用新密码登录。');return;
      }
      const registering=mode==='register';
      const data=await request(registering?'register':'login',{username,password,...(registering?{issueRecovery:true}:{})},null);
      viewer={user:data.user,token:data.token,id:crypto.randomUUID()};
      try {sessionStorage.setItem(sessionKey,JSON.stringify(viewer));portable=true;}catch {portable=false;}
      wipe();
      $('access').hidden=true;
      if(data.recoveryCode)showCode(data.recoveryCode);
      await profile();
      if(!portable){notice('已登录本页。请启用本站会话存储，以便进入园区工作台。');return;}
      if(!registering && toPark){location.assign('/park-cloud/');return;}
      notice(registering?'账号已创建。':'已登录。');
    });
  });
  $('operation').addEventListener('change',()=>{
    const change=$('operation').value==='password';
    $('change-row').hidden=!change;$('new-password').required=change;$('new-confirm').required=change;
  });
  $('security-form').addEventListener('submit',e=>{
    e.preventDefault();
    void action(async()=>{
      const op=$('operation').value, mine=viewer;
      const body={password:$('current').value};
      if(op==='password'){
        body.newPassword=$('new-password').value;
        if(body.newPassword!==$('new-confirm').value){notice('两次输入的新密码不一致。');return;}
      }
      const data=await request('account/'+op,body,mine.token);
      if(viewer!==mine)return;
      if(op==='password'){localLogout();formMode('login');notice('密码已修改，请保存新恢复码并重新登录。');}
      else {wipe();notice('恢复码已更新。');}
      showCode(data.recoveryCode);
      if(viewer)await profile();
    });
  });
  $('code-done').addEventListener('click',()=>{
    $('code-box').hidden=true;
    $('code').textContent='';
    if(viewer && portable && toPark)location.assign('/park-cloud/');
    if(viewer && canAuthorize)$('finance-confirm').hidden=false;
  });
  $('finance-authorize').addEventListener('click',()=>void action(async()=>{
    if(!viewer || !canAuthorize || !$('code-box').hidden)return;
    const mine=viewer;
    try {
      const {code}=await request('finance/authorize',{challenge},mine.token);
      if(mine!==viewer || revokedSession(mine.id))return;
      const callback=new URL('/finance-login',financeOrigin);
      const view=query.get('view');
      callback.searchParams.set('mode','callback');
      callback.searchParams.set('view',['research','cash'].includes(view)?view:'ledger');
      callback.hash=new URLSearchParams({code,state});
      location.replace(callback.href);
    } catch(e) {
      if(e.status!==401)throw e;
      forget();
      formMode('login');
      notice('登录已过期，请重新登录后确认。');
    }
  }));
  function revokedSession(id) {
    try {return !!id && !!localStorage.getItem(revPrefix+id);} catch {return false;}
  }
  $('logout').addEventListener('click',()=>void action(async()=>{
    const token=viewer.token;localLogout();formMode('login');notice('已退出本设备。');
    try {await request('logout',{},token);}catch(e){if(e.status!==401)notice('已退出本设备，网络未能确认服务端会话已注销。');}
  }));
  window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
  window.addEventListener('pagehide',()=>{wipe();$('code-box').hidden=true;$('code').textContent='';});
  (async()=>{
    formMode(query.get('mode'));try {viewer=JSON.parse(sessionStorage.getItem(sessionKey));}catch {}
    if(viewer?.token){
      try {
        if(revokedSession(viewer.id)){forget();notice('请登录。');return;}
        await profile();notice('');return;
      }catch(e){if(e.status!==401){notice('暂时无法核验当前会话，请重新连接后刷新页面。');return;}}
    }
    forget();notice('');
  })();
})();
