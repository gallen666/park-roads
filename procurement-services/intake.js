(() => {
  'use strict';
  const host = document.getElementById('trade-intake');
  if (!host) return;
  const origin = window.TradeServiceConfig?.origin;
  if (!origin) return;
  const endpoint = origin + '/v1/requests';
  host.innerHTML = `<section class="trade-intake-card" hidden aria-labelledby="intake-title"><h3 id="intake-title">交给 OpenFlowOne 跟进</h3>
  <p>核对下方资料后提交。提交成功会取得受理编号，服务团队可按所留邮箱回复。询价、报价、下单或递标另行确认。</p>
  <form class="trade-intake-form"><div class="trade-intake-contact">
    <label>企业名称<input name="company" autocomplete="organization" maxlength="100" required></label>
    <label>业务联系邮箱<input name="email" type="email" autocomplete="email" maxlength="254" required></label></div>
    <label>拟提交的产品或服务<input name="product" maxlength="250" required></label>
    <label>拟提交的市场<input name="market" maxlength="350" required></label>
    <label>给服务团队的需求摘要<textarea name="summary" rows="5" maxlength="3200" required></textarea></label>
    <p>请只保留办理本次需求所需的信息。原始比价表、利润和底价默认不随申请提交。</p>
    <label class="trade-consent"><input name="consent" type="checkbox" required>我同意把上方资料交给 OpenFlowOne 处理本次需求，并已阅读<a href="/privacy/#global-trade" target="_blank" rel="noopener">资料使用说明</a>。</label>
    <button type="submit">确认提交给 OpenFlowOne</button></form>
    <p class="trade-submit-status" role="status" aria-live="polite"></p></section>`;
  const section=host.querySelector('section'),form=host.querySelector('form'),status=host.querySelector('[role=status]'),button=form.querySelector('button');
  let side='', key='', previous='', sequence=0, pending=false;
  function enable() { button.disabled=false; button.textContent='确认提交给 OpenFlowOne'; pending=false; }
  document.addEventListener('trade:brief',event=>{
    const b=event.detail;
    if (!['buy','sell'].includes(b?.side)) return;
    section.hidden=false;
    const content=JSON.stringify([b.side,b.product,b.market,b.summary]);
    if (content===previous) return;
    previous=content; side=b.side; key=''; sequence++;enable();
    for (const field of ['product','market','summary']) form.elements[field].value=String(b[field] || (field==='market'?'希望协助选择市场':''));
    form.elements.consent.checked=false;status.textContent='';form.hidden=false;
  });
  document.addEventListener('trade:invalid',()=>{previous=''; key='';sequence++;enable();section.hidden=true;form.elements.consent.checked=false;});
  form.addEventListener('input',event=>{if(event.target.name!=='consent'){key='';form.elements.consent.checked=false;}});
  form.addEventListener('submit',async e=>{
    e.preventDefault();
    if(pending||!form.reportValidity()) return;
    for(const k of ['company','email','product','market','summary']) {
      if(!form.elements[k].value.trim()){status.textContent='请补全拟提交的资料。';form.elements[k].focus();return;}
    }
    const submitted={side, key:key ||= crypto.randomUUID(),consent:form.elements.consent.checked};
    for (const k of ['company','email','product','market','summary']) submitted[k]=form.elements[k].value.trim();
    const attempt=++sequence;
    pending=true;button.disabled=true;button.textContent='正在提交…';status.textContent='正在向 OpenFlowOne 申请受理。';
    const lock=Array.from(form.elements).filter(el=>el!==button);
    lock.forEach(el=>el.readOnly=true);
    try {
      const response=await fetch(endpoint,{method:'POST',credentials:'omit',headers:{'Content-Type':'application/json'},body:JSON.stringify(submitted),signal:AbortSignal.timeout(18000)});
      const data=await response.json();
      if(attempt!==sequence) return;
      if(!response.ok || !/^OF-[BS]-[0-9A-F]{16}$/.test(data.reference||'')) {
        if(response.status===409) key='';
        throw new Error(data.error || '未取得受理编号，请重试。');
      }
      form.hidden=true;status.textContent='已受理。你的业务编号为 '+data.reference+'。请保存编号，便于后续联系和核对。';
    } catch(err) {
      if(attempt===sequence) status.textContent='未取得受理回执。'+(err instanceof TypeError || err.name==='TimeoutError' ? '请检查网络后重试，同一申请可安全重试。':err.message);
    } finally {
      lock.forEach(el=>el.readOnly=false);
      if(attempt===sequence) enable();
    }
  });
})();
