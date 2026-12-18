/* One synthetic administrator and one colleague, each in an independent browser profile. */
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const {assessmentForms}=require('./park-assessment-fixture.cjs');

const base=new URL(process.env.BASE_URL||'http://127.0.0.1:56321').origin;
const out=process.env.TEAM_QA_OUT || fs.mkdtempSync(path.join(os.tmpdir(),'park-team-qa-'));
const random=crypto.randomBytes(7).toString('hex');
const accounts=['a','b'].map(suffix=>({username:'teamqa'+random+suffix,password:crypto.randomBytes(24).toString('base64url')+'!g6'}));
const [admin,editor]=accounts;
const park='明澜智造园（多人协作演练）',hidden='松浦材料园（隔离演练）',period='2026 年第四季度（模拟）';
const scene='公共水务工单协作（模拟）',digitalTask='派单交接签收整改',ecoTask='回用水计量协作整改';
const waterReview='阶段复评回用率 47%，继续整改。',closedReview='办结复评回用率 54%，达到目标。';
const names={base:['上期水务台账','模拟 Q3-04 第 2 页','工单中位数 8 小时。'],current:['本期水务底表','模拟 Q4-17 第 3 页','工单中位数 6 小时，阶段回用率 47%。'],target:['考核目标纪要','模拟 Q4-03 第 4 页','工单 4 小时，回用率至少 50%。'],accepted:['办结验收单','模拟 Q4-31 第 6 页',closedReview]};
const forms=assessmentForms({park,docs:names,groupScores:[60,65,70,75,80,85,90],dtsi:71.39,digitalTask,ecoTask,waterReview});
const steps=[],reports=[];
const step=msg=>{steps.push(msg);console.log(msg);};
const secrets=accounts.map(a=>a.password);
function safeMessage(error) {
  let msg=String(error?.stack||error);
  for(const value of secrets)if(value)msg=msg.split(value).join('[已遮盖]');
  return msg.replace(/#invite=[^\s"']+/g,'#invite=[已遮盖]').replace(/\b[a-f\d]{48,}\b/gi,'[已遮盖]');
}
const frame=p=>p.frameLocator('#cloud-editor');
const listed=(p,name)=>p.locator('#cloud-list button[data-park="'+name+'"][data-period="'+period+'"]');
function responseFor(page,method,route) {
  const pending=page.waitForResponse(r=>r.request().method()===method && new URL(r.url()).pathname==='/v1/'+route);
  // A UI action may time out before it sends its request. Ensure cleanup still runs.
  pending.catch(()=>{});return pending;
}
const saved=p=>p.locator('#cloud-status[data-state=saved]').waitFor({state:'attached',timeout:60000});
const hash=data=>crypto.createHash('sha256').update(data).digest('hex');

async function openDetails(node) {
  if(!await node.evaluate(el=>el.open))await node.locator(':scope > summary').click();
}
async function register(page,account) {
  await page.goto(base+'/account/?mode=register&next=park');
  await page.locator('#name').fill(account.username);
  await page.locator('#password').fill(account.password);await page.locator('#confirm').fill(account.password);
  const answer=responseFor(page,'POST','register');await page.locator('#submit').click();
  const resp=await answer;assert.ok(resp.ok(),'account register '+resp.status());
  const payload=await resp.json();assert.equal(payload.user.username,account.username);
  account.id=payload.user.id;account.token=payload.token;account.origin=new URL(resp.url()).origin;
  secrets.push(payload.token,payload.recoveryCode);await page.locator('#code-done').click({noWaitAfter:true});
  await page.locator('#cloud-dashboard').waitFor();
}
// Exercise the same public API as the workbench, with the authenticated browser session.
async function api(page,route,method='GET',body) {
  return page.evaluate(async ({route,method,body})=>{
    const session=JSON.parse(sessionStorage.getItem('openflowone.park-cloud.session.v1'));
    const headers={Authorization:'Bearer '+session.token,Accept:'application/json'};
    if(body)headers['Content-Type']='application/json';
    const res=await fetch(new URL('/v1/'+route,window.ParkCloudConfig.origin),{method,headers,body:body?JSON.stringify(body):undefined,cache:'no-store'});
    return {status:res.status,data:await res.json()};
  },{route,method,body});
}
async function dashboard(page) {
  if(await page.locator('#cloud-back').isVisible())await page.locator('#cloud-back').click();
  await page.locator('#cloud-dashboard').waitFor();
}
async function openScope(page,name,create=false) {
  await dashboard(page);
  if(create){
    await page.locator('#cloud-park').fill(name);await page.locator('#cloud-period').fill(period);await page.locator('#cloud-create').click({noWaitAfter:true});
  }else await listed(page,name).click({noWaitAfter:true});
  await page.waitForFunction(name=>document.getElementById('cloud-active')?.textContent.includes(name),name);
  assert.equal(await frame(page).locator('#assessment-project').inputValue(),name);
}
async function selectModule(page,module) {
  const selectors={standard:'#assessment-project',upgrade:'#up-scope-form:not([aria-busy])',eco:'#context-form:not([aria-busy])'};
  await page.locator('#cloud-'+module).click({noWaitAfter:true});const ed=frame(page);
  await ed.locator(selectors[module]).waitFor({state:'attached'});return ed;
}
async function archiveList(page) {
  const reply=await api(page,'archives?collab=1');assert.equal(reply.status,200);return reply.data.archives;
}
function archiveRoute(spaceId,name=park) {
  return 'archive?'+new URLSearchParams({spaceId,park:name,period});
}
async function audit(page,spaceId,revision) {
  const list=[];let before;
  do{
    const query=new URLSearchParams({spaceId,period,throughRevision:revision,limit:3});
    if(before)query.set('before',before);
    const reply=await api(page,'audit?'+query);assert.equal(reply.status,200);
    list.push(...reply.data.entries);before=reply.data.nextCursor;
  }while(before);
  assert.equal(new Set(list.map(x=>x.id)).size,list.length);return list;
}
async function exportReport(page,reader,module,filename,expected,auditEntries=[]) {
  const ed=await selectModule(page,module);
  const btn=module==='standard'?ed.getByRole('button',{name:'导出自评报告',exact:true}):ed.locator(module==='eco'?'#export-report':'#up-export');
  const event=page.waitForEvent('download',{timeout:60000});event.catch(()=>{});
  await btn.click({noWaitAfter:true});const download=await event,dest=path.join(out,filename);
  await download.saveAs(dest);assert.equal(await download.failure(),null);
  await reader.goto(pathToFileURL(dest).href);
  const body=await reader.locator('body').innerText();assert.equal(await reader.locator('script').count(),0);
  for(const fact of [park,period,...expected])assert.ok(body.includes(String(fact)),filename+' 缺少 '+fact);
  let auditText='';
  if(module==='standard')assert.equal(await reader.locator('h4').count(),35);
  else {
    assert.equal(await reader.locator('#park-audit h2').innerText(),'整改与复评操作记录');
    if(module==='eco')assert.equal((await reader.locator('td:first-child').allTextContents()).filter(t=>/^C\d+\s/.test(t)).length,51);
    const printed=await reader.locator('#park-audit [data-event-id]').evaluateAll(rows=>rows.map(r=>({id:Number(r.dataset.eventId),text:r.innerText})));
    assert.deepEqual(printed.map(x=>x.id).sort((a,b)=>a-b),auditEntries.map(x=>x.id).sort((a,b)=>a-b));
    for(const event of auditEntries){
      const row=printed.find(e=>e.id===event.id);
      assert.ok(row.text.includes(event.actorName) && row.text.includes(event.taskId),'导出行的操作账号和任务编号');
      if(event.kind==='review')assert.ok(row.text.includes('第 '+event.reviewNumber+' 次复评'),'复评顺序');
    }
    auditText=await reader.locator('#park-audit').innerText();
  }
  reports.push({filename,sha256:hash(fs.readFileSync(dest)),auditEventIds:auditEntries.map(e=>e.id)});
  return auditText;
}
async function removeOwnTest(account) {
  if(!account.id)return;
  const login=await fetch(account.origin+'/v1/login',{method:'POST',headers:{'Content-Type':'application/json',Origin:base},body:JSON.stringify({username:account.username,password:account.password})});
  assert.ok(login.ok,'cleanup login HTTP '+login.status);const auth=await login.json();
  assert.equal(auth.user.id,account.id);secrets.push(auth.token);
  const result=await fetch(account.origin+'/v1/account',{method:'DELETE',headers:{Authorization:'Bearer '+auth.token,'Content-Type':'application/json',Origin:base},body:JSON.stringify({password:account.password})});
  assert.ok(result.ok,'cleanup delete HTTP '+result.status);
  const retired=await fetch(account.origin+'/v1/me',{headers:{Authorization:'Bearer '+auth.token,Origin:base}});
  assert.equal(retired.status,401);account.cleaned=true;
}
async function run() {
  fs.mkdirSync(out,{recursive:true});
  const browser=await chromium.launch({headless:true,...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{})});
  const opened=await Promise.all([1,2].map(()=>browser.newContext({acceptDownloads:true,reducedMotion:'reduce'})));
  const [a,b]=await Promise.all(opened.map(c=>c.newPage()));
  const offline=await browser.newContext({offline:true,javaScriptEnabled:false}),reader=await offline.newPage();
  for(const page of [a,b])page.setDefaultTimeout(45000);
  const result={scope:{site:base,park,hidden,period,synthetic:true},steps,reports,actors:{admin:admin.username,colleague:editor.username}};
  let failure;
  try{
    await register(a,admin);await register(b,editor);step('两个独立浏览器配置从账号中心注册并进入工作台');
    await openScope(a,hidden,true);await openScope(a,park,true);
    const all=await archiveList(a);assert.equal(all.length,2);
    const privateSpace=all.find(x=>x.park===hidden).spaceId,spaceId=all.find(x=>x.park===park).spaceId;
    assert.notEqual(privateSpace,spaceId);
    assert.deepEqual(await archiveList(b),[]);
    const privateRoute=archiveRoute(privateSpace,hidden),sharedRoute=archiveRoute(spaceId);
    assert.equal((await api(b,privateRoute)).status,404);assert.equal((await api(b,sharedRoute)).status,404);
    await openDetails(a.locator('#team-members'));
    await a.locator('#team-invite-user').fill(editor.username);await a.locator('#team-invite-role').selectOption('editor');
    await a.locator('#team-invite-create').click();await a.locator('#team-invite-link').waitFor();
    const invite=await a.locator('#team-invite-link').inputValue();const code=new URLSearchParams(new URL(invite).hash.slice(1)).get('invite');
    assert.ok(code);secrets.push(invite,code);await b.goto(invite);
    await b.locator('#team-accept').waitFor();
    const accepted=responseFor(b,'POST','invitations/accept');await b.locator('#team-accept').click();assert.ok((await accepted).ok());
    await listed(b,park).waitFor();assert.equal(await listed(b,hidden).count(),0);
    assert.deepEqual((await archiveList(b)).map(x=>x.park),[park]);
    assert.equal((await api(b,privateRoute)).status,404);
    assert.equal((await api(b,'audit?'+new URLSearchParams({spaceId:privateSpace,period}))).status,404);
    await openScope(b,park);assert.equal(await b.locator('#cloud-role').getAttribute('data-role'),'editor');
    step('同事接受定向编辑邀请，仅看见共享园区；另一园区的档案和日志均返回 404');
    let ed=await selectModule(b,'upgrade');await ed.locator('#up-name').fill(scene);await ed.locator('#up-add').click();
    assert.equal(await ed.locator('#up-scene-title').innerText(),scene);
    const ids=await forms.fillScene(ed);await saved(b);step('编辑成员建立数字化场景、证据、整改及复评');
    ed=await selectModule(b,'standard');await forms.fillStandard(ed,ids);await saved(b);
    ed=await selectModule(b,'eco');await forms.fillEco(ed,ids);await saved(b);
    let data=await api(b,sharedRoute);assert.equal(data.status,200);const stageRevision=data.data.revision;
    const initial=await audit(b,spaceId,stageRevision);
    for(const module of ['upgrade','eco'])for(const kind of ['task','review'])
      assert.ok(initial.some(x=>x.module===module&&x.kind===kind&&x.actorName===editor.username&&x.actorId===editor.id));
    const stage=await exportReport(b,reader,'eco','01_编辑成员阶段生态报告.html',[ecoTask,waterReview,ids.current,'2.00%'],initial.filter(e=>e.module==='eco'));
    step('编辑完成 35 项团标评分和生态专项，并将初次复评及账号同阶段导出逐条核对');
    await openScope(a,park);ed=await selectModule(a,'upgrade');
    const acceptedId=await forms.addDocument(ed,names.accepted);await saved(a);
    ed=await selectModule(a,'eco');await forms.recordEcoReview(ed,closedReview,acceptedId,true);await saved(a);
    data=await api(a,sharedRoute);assert.equal(data.status,200);
    const finalRevision=data.data.revision;assert.ok(finalRevision>stageRevision);
    const final=await audit(a,spaceId,finalRevision),lastReview=final.find(x=>x.module==='eco'&&x.kind==='review'&&x.operation==='create'&&x.reviewNumber===2);
    assert.ok(lastReview && lastReview.actorName===admin.username&&lastReview.actorId===admin.id);
    assert.ok(final.some(x=>x.module==='eco'&&x.kind==='task'&&x.operation==='update'&&x.actorId===admin.id&&x.fields.includes('status')));
    const targetTask=lastReview.taskId;
    await openDetails(a.locator('#team-activity'));
    for(const participant of accounts)await a.locator('#team-events li[data-task="'+targetTask+'"][data-kind="review"][data-actor="'+participant.username+'"]').first().waitFor();
    const finalEco=final.filter(x=>x.module==='eco'),finalDigital=final.filter(x=>x.module==='upgrade');
    const approved=await exportReport(a,reader,'eco','02_管理员办结生态报告.html',[ecoTask,waterReview,closedReview,ids.current,acceptedId,'2.00%'],finalEco);
    assert.notEqual(approved,stage);step('管理员补充验收证据并办结第二次复评，页面和生态报告均可逐项区分两位操作人');
    await openDetails(a.locator('#team-members'));
    const member=a.locator('#team-members-list li[data-username="'+editor.username+'"]');
    await member.locator('select').selectOption('viewer');
    const changed=responseFor(a,'PUT','members');await member.locator('[data-action=save-role]').click();assert.ok((await changed).ok());
    const rejected=await api(b,'archive','PUT',{spaceId,revision:finalRevision,bundle:data.data.bundle});assert.equal(rejected.status,403);
    assert.equal((await api(a,sharedRoute)).data.revision,finalRevision);
    await b.goto(base+'/park-cloud/');await openScope(b,park);
    assert.equal(await b.locator('#cloud-role').getAttribute('data-role'),'viewer');
    ed=await selectModule(b,'standard');assert.ok(await ed.locator('#G1-score').isDisabled());
    await exportReport(b,reader,'standard','03_只读成员团标报告.html',['35 / 35 项','71.39',ids.current,names.current[2]]);
    ed=await selectModule(b,'upgrade');assert.ok(await ed.locator('#up-name').isDisabled());
    await exportReport(b,reader,'upgrade','04_只读成员数字化报告.html',[digitalTask,'25%',ids.current,'值班复核员（模拟）'],finalDigital);
    ed=await selectModule(b,'eco');assert.ok(await ed.locator('#park-scope').isDisabled());
    const viewerReport=await exportReport(b,reader,'eco','05_只读成员办结生态报告.html',[waterReview,closedReview,'2.00%',ids.current,acceptedId],finalEco);
    assert.equal(viewerReport,approved);
    step('只读成员三个模块均禁用填报，旧编辑会话服务端拒写 403；三份报告完成离线复核');
    a.once('dialog',d=>d.accept());
    const removed=responseFor(a,'DELETE','members');await member.locator('[data-action=remove]').click();assert.ok((await removed).ok());
    assert.deepEqual(await archiveList(b),[]);assert.equal((await api(b,privateRoute)).status,404);
    assert.equal((await api(b,sharedRoute)).status,404);assert.equal((await api(b,'audit?'+new URLSearchParams({spaceId,period}))).status,404);
    await b.goto(base+'/park-cloud/');await b.getByText('尚无云端档案。',{exact:false}).waitFor();
    assert.equal(await b.locator('#cloud-list [data-space-id]').count(),0);
    step('移除后，原会话在清单、档案和操作日志中均无法读取共享资料');
    Object.assign(result,{evidenceIds:{...ids,accepted:acceptedId},scores:{dtsi:71.39,digitalImprovement:'25%',ecoRate:'2.00%'},stageRevision,finalRevision,events:final});
    if(process.env.TEAM_SKIP_LIFECYCLE!=='1'){
      const {verifyAccountLifecycle}=require('./park-team-account-check.cjs');
      result.accountLifecycle=await verifyAccountLifecycle(browser,base,editor);
      step('账号恢复、会话管理通过账号中心验证');
    }else {assert.ok(base.includes('127.0.0.1')||base.includes('localhost'));result.accountLifecycle='本地分项验收';}
  }catch(err){failure=err;}
  finally{
    for(const account of [...accounts].reverse()) {
      try{await removeOwnTest(account);}catch(e){failure??=e;console.error('测试账号清理未完成',account.username,safeMessage(e));}
    }
    await browser.close();
    result.cleaned=accounts.filter(x=>x.cleaned).map(x=>x.username);
    result.passed=!failure;
    fs.writeFileSync(path.join(out,'双账号协作验收结果.json'),JSON.stringify(result,null,2)+'\n');
    if(failure)throw failure;
  }
  console.log('双账号协作验收通过 '+out);
}
run().catch(e=>{console.error(safeMessage(e));process.exitCode=1;});
