/* Park membership and attributable activity for the authenticated workbench. */
window.ParkTeam = (() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const roleNames={admin:'园区管理员',editor:'可编辑',viewer:'只读'};
  const inviteKey='openflowone.park-cloud.pending-invite.v1';
  const names={title:'任务名称',owner:'责任人',due:'截止日期',status:'状态',baseline:'整改基线',goal:'验收目标',evidenceIds:'关联证据',date:'复评日期',reviewer:'填报的复核人',actual:'复评结果',criterionId:'指标',createdAt:'立项时间',id:'编号'};
  const operations={create:'新增',update:'修改',delete:'删除'};
  const text=(id,value)=>{$(id).textContent=value;};
  const element=(tag,value)=>{const node=document.createElement(tag);node.textContent=value;return node;};
  const date=value=>new Intl.DateTimeFormat('zh-CN',{dateStyle:'short',timeStyle:'medium'}).format(new Date(value));
  let app,query={},cursor=null,auditRun=0,peopleRun=0,invitation='';
  const active=doc=>doc && app.current()===doc;
  function takeInvite(input) {
    const value=String(input||'').trim();
    if(value.startsWith('https://')||value.startsWith('http://')) {
      const link=new URL(value);
      if(link.origin!==location.origin||link.pathname!=='/park-cloud/')return '';
      return new URLSearchParams(link.hash.slice(1)).get('invite')||'';
    }
    return value;
  }
  function pending(value) {
    invitation=value;
    try{if(value)sessionStorage.setItem(inviteKey,value);else sessionStorage.removeItem(inviteKey);}catch{}
    $('team-signin-invitation').hidden=!value;
    $('team-incoming').hidden=!(value&&app.current());
  }
  function captureInvite() {
    const params=new URLSearchParams(location.hash.slice(1)), incoming=params.get('invite');
    if(incoming!==null) {
      history.replaceState(null,'',location.pathname+location.search);
      pending(incoming.length<=256?incoming:'');
    } else {try{pending(sessionStorage.getItem(inviteKey)||'');}catch{}}
  }
  function close() {
    ++peopleRun;++auditRun;cursor=null;query={};$('team-incoming').hidden=true;
    for(const id of ['team-members','team-activity'])$(id).open=false;
    $('team-share').hidden=true;$('team-invite-link').value='';$('team-invite-user').value='';
    for(const id of ['team-members-list','team-pending','team-events'])$(id).replaceChildren();
    ['team-event-status','team-members-status','cloud-role','team-query','team-expiry'].forEach(id=>text(id,''));
  }
  function clearSession(clearPending=false) {
    close();$('team-new-space').replaceChildren(new Option('我管理的园区',''));
    $('team-invite-code').value='';$('team-join').open=false;text('team-accept-status','');
    if(clearPending)pending('');
  }
  function dashboard() {
    $('team-invite-code').value=invitation;
    $('team-join').open=!!invitation;
    $('team-new-space').replaceChildren(new Option('我管理的园区',''));
    if($('cloud-park').readOnly)$('cloud-park').value='';
    $('cloud-park').readOnly=false;
  }
  function spaces(rows) {
    const seen=new Set();
    for(const item of rows) {
      if(!item.spaceId||item.role==='viewer'||seen.has(item.spaceId))continue;
      seen.add(item.spaceId);
      const opt=new Option(item.park+' · '+roleNames[item.role]+' · '+item.ownerName,item.spaceId);
      opt.dataset.park=item.park;$('team-new-space').add(opt);
    }
  }
  function role(doc) {
    $('team-incoming').hidden=!invitation;
    $('cloud-role').dataset.role=doc.role;
    text('cloud-role',(roleNames[doc.role]||'')+(doc.ownerName?' · 管理员 '+doc.ownerName:''));
    $('team-members').hidden=doc.role!=='admin';
  }
  async function mutation(action,info,button) {
    const session=app.session(),doc=app.current();
    button.disabled=true;text(info,'');
    try {await action();}
    catch(e){if(app.session()===session && app.current()===doc)text(info,e.message);}
    finally{button.disabled=false;}
  }
  async function people(doc) {
    if(!active(doc)||doc.role!=='admin'||!$('team-members').open)return;
    const serial=++peopleRun;
    try{
      const data=await app.api('members?'+new URLSearchParams({spaceId:doc.spaceId}),{token:doc.token});
      if(!active(doc)||serial!==peopleRun)return;
      const members=$('team-members-list'),invites=$('team-pending');members.replaceChildren();invites.replaceChildren();
      for(const person of data.members) {
        const row=element('li','');row.className='team-member-row';row.dataset.username=person.username;
        row.append(element('strong',person.username));
        if(person.role==='admin'){row.append(element('span',roleNames.admin));}
        else {
          const choice=document.createElement('select');choice.setAttribute('aria-label',person.username+' 的权限');
          for(const k of ['editor','viewer'])choice.add(new Option(roleNames[k],k));
          choice.value=person.role;row.append(choice);
          for(const [act,label] of [['save-role','保存权限'],['remove','移除成员']]){
            const button=element('button',label);button.type='button';button.className='button quiet';button.dataset.action=act;
            button.addEventListener('click',()=>mutation(async()=>{
              if(!active(doc))return;
              if(act==='remove'&&!confirm('移除 '+person.username+' 对本园区全部期间的访问权限？'))return;
              await app.api('members',{method:act==='remove'?'DELETE':'PUT',token:doc.token,
                body:{spaceId:doc.spaceId,userId:person.userId,...(act==='remove'?{}:{role:choice.value})}});
              if(!active(doc))return;text('team-members-status',act==='remove'?'已移除成员。':'成员权限已更新。');await people(doc);
            },'team-members-status',button));row.append(button);
          }
        }
        members.append(row);
      }
      if(!data.invitations.length)invites.append(element('li','暂无待接受邀请。'));
      for(const invite of data.invitations) {
        const row=element('li',''),button=element('button','撤销邀请');
        row.append(element('strong',invite.username+' · '+roleNames[invite.role]),element('small','有效至 '+date(invite.expiresAt)));
        button.type='button';button.className='button quiet';button.addEventListener('click',()=>mutation(async()=>{
          if(!active(doc))return;
          await app.api('invitations',{method:'DELETE',token:doc.token,body:{spaceId:doc.spaceId,inviteId:invite.inviteId}});
          if(!active(doc))return;
          if($('team-share').dataset.invite===invite.inviteId){$('team-share').hidden=true;$('team-invite-link').value='';}
          text('team-members-status','邀请已撤销。');await people(doc);
        },'team-members-status',button));row.append(button);invites.append(row);
      }
    }catch(e){if(active(doc)&&serial===peopleRun){$('team-members-list').replaceChildren();$('team-pending').replaceChildren();text('team-members-status',e.message);}}
  }
  function auditRoute(doc,filters={},before=null,through=doc.revision,limit=30) {
    const args=new URLSearchParams({spaceId:doc.spaceId,period:doc.scope.period,limit});
    if(through!=null)args.set('throughRevision',through);
    for(const name of ['module','sceneId','taskId'])if(filters[name])args.set(name,filters[name]);
    if(before!==null)args.set('before',before);
    return 'audit?'+args;
  }
  async function activity(more=false) {
    const doc=app.current();if(!doc||!$('team-activity').open)return;
    const serial=++auditRun;
    if(!more){cursor=null;$('team-events').replaceChildren();}
    $('team-more').hidden=true;text('team-event-status','正在读取操作记录…');
    try{
      if(!more&&doc.saved!==doc.changed&&!await app.flush(doc))throw Error('本页有尚未保存的修改。请处理保存状态，再刷新操作记录。');
      if(!active(doc)||serial!==auditRun)return;
      const page=await app.api(auditRoute(doc,query,cursor,null),{token:doc.token});
      if(!active(doc)||serial!==auditRun)return;
      for(const item of page.entries){
        const li=element('li',''),isTask=item.kind==='task';
        li.dataset.task=item.taskId;li.dataset.kind=item.kind;li.dataset.actor=item.actorName;
        li.append(element('strong',(item.taskTitle||item.taskId)+' · '+operations[item.operation]+(isTask?'整改任务':'第 '+item.reviewNumber+' 条复评')));
        li.append(element('span','操作账号 '+item.actorName+' · '+date(item.at)));
        const fields=item.fields.map(k=>names[k]||k).join('、');
        const identity=document.createElement('details');identity.append(element('summary','账号标识'),element('small',item.actorId));
        li.append(element('small',(item.module==='eco'?'生态专项':'数字化场景 · '+item.sceneName)+' · '+item.taskId+(fields?' · '+fields:'')));
        li.append(identity);$('team-events').append(li);
      }
      cursor=page.nextCursor;$('team-more').hidden=cursor==null;
      text('team-event-status',$('team-events').childElementCount?'':'本期所选范围暂无操作记录。协作功能启用前的整改及复评保留原始填报内容。');
    }catch(e){if(active(doc)&&serial===auditRun)text('team-event-status',e.message);}
  }
  function showAudit(filters={}) {
    query=filters;text('team-query',filters.taskId?'当前任务　'+filters.taskId:'当前园区及期间');
    $('team-all-events').hidden=!filters.taskId;
    const panel=$('team-activity');if(panel.open)void activity();else panel.open=true;
    panel.scrollIntoView({block:'start'});
  }
  function init(hooks) {
    app=hooks;captureInvite();
    window.addEventListener('hashchange',()=>{
      if(!new URLSearchParams(location.hash.slice(1)).has('invite'))return;
      captureInvite();
      if(!invitation||!app.session())return;
      if(app.current()){$('team-incoming').scrollIntoView({block:'center'});return;}
      $('team-invite-code').value=invitation;$('team-join').open=true;$('team-accept').focus();
    });
    $('team-open-incoming').addEventListener('click',()=>{if(invitation&&app.current())$('cloud-back').click();});
    $('team-new-space').addEventListener('change',()=>{
      const opt=$('team-new-space').selectedOptions[0];
      $('cloud-park').readOnly=!!opt.value;$('cloud-park').value=opt.dataset.park||'';
    });
    $('team-accept-form').addEventListener('submit',e=>{
      e.preventDefault();const session=app.session(),button=$('team-accept');
      if(!session)return;
      void mutation(async()=>{
        const token=takeInvite($('team-invite-code').value);
        if(!token||token.length>256)throw Error('请粘贴完整的本平台邀请链接或邀请码。');
        const result=await app.api('invitations/accept',{method:'POST',token:session.token,body:{token}});
        if(app.session()!==session)return;
        pending('');$('team-invite-code').value='';if(app.current())return;await app.dashboard();
        if(app.session()===session)app.notice('已加入 '+result.park+'，权限为'+roleNames[result.role]+'。');
      },'team-accept-status',button);
    });
    $('team-members').addEventListener('toggle',()=>{const doc=app.current();if(doc&&$('team-members').open)void people(doc);});
    $('team-invite-form').addEventListener('submit',e=>{
      e.preventDefault();const doc=app.current(),button=$('team-invite-create');
      if(!doc||doc.role!=='admin')return;
      void mutation(async()=>{
        const username=$('team-invite-user').value.trim(),role=$('team-invite-role').value;
        const result=await app.api('invitations',{token:doc.token,method:'POST',body:{spaceId:doc.spaceId,username,role}});
        if(!active(doc))return;
        const link=new URL('/park-cloud/',location.origin);link.hash=new URLSearchParams({invite:result.token});
        $('team-invite-link').value=link.href;$('team-share').dataset.invite=result.inviteId;$('team-share').hidden=false;
        text('team-expiry',username+' · '+roleNames[role]+' · 有效至 '+date(result.expiresAt));
        await people(doc);
      },'team-members-status',button);
    });
    $('team-copy-link').addEventListener('click',async()=>{
      const input=$('team-invite-link');
      try {await navigator.clipboard.writeText(input.value);text('team-members-status','邀请链接已复制。');}
      catch{input.focus();input.select();text('team-members-status','已选中邀请链接，请复制后交给同事。');}
    });
    $('team-activity').addEventListener('toggle',()=>{if($('team-activity').open)void activity();});
    $('team-refresh-events').addEventListener('click',()=>activity());
    $('team-all-events').addEventListener('click',()=>showAudit());
    $('team-more').addEventListener('click',()=>activity(true));
  }
  return {init,close,clearSession,dashboard,spaces,role,auditRoute,showAudit};
})();
