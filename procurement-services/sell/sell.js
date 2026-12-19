(() => {
  'use strict';
  const channels = {all:'所有买家渠道',commercial:'商业买家与经销 / OEM',multilateral:'国际机构与发展项目',public:'政府及公共事业采购'};
  const channelTasks = {
    commercial:'先按产品用途确定进口商、经销商或采购部门，核实对方公司、分销能力、样品要求及账期，再决定是否寄样或报价。',
    multilateral:'按项目交付地查阅国际机构原始需求，核对供应商注册、技术规格、投标币种、交货条件及截止时区。',
    public:'查阅买方最新公告和标包，核对当地投标准入、技术证明、数量、投标主体及截止时区。'
  };
  const marketGroups = [
    ['全球','worldwide','global','不限','不限市场','全部地区','所有市场'],
    ['欧洲','欧洲市场','europe'], ['亚洲','亚洲市场','asia'], ['非洲','非洲市场','africa'],
    ['拉丁美洲','拉美','latin america'], ['南美洲','南美','south america'], ['北美洲','北美','north america'],
    ['大洋洲','oceania'], ['中东','middle east'], ['东南亚','southeast asia'],
    ['欧盟','european union','eu'], ['埃塞俄比亚','埃塞','ethiopia'], ['斯洛文尼亚','slovenia'],
    ['巴西','brazil','brasil'],['德国','germany','deutschland'],['美国','usa','united states'],
    ['英国','united kingdom','uk'],['中国香港','香港','hong kong'],['肯尼亚','kenya'],
    ['澳大利亚','澳洲','australia'],['加拿大','canada'],['日本','japan'],['印度','india']
  ];
  function normalize(value) { return String(value ?? '').normalize('NFKC').toLowerCase().trim(); }
  function parts(value) { return normalize(value).split(/[、,，;/；|\n]+/).map(word => word.trim()).filter(Boolean); }
  function aliases(word) { return marketGroups.find(group => group.includes(word)) || [word]; }
  function matchesMarket(op, input) {
    const targets = parts(input);
    if (!targets.length || targets.some(t => aliases(t)[0] === '全球')) return true;
    const region = [op.market,op.country,...(Array.isArray(op.regions)?op.regions:[])].flatMap(parts);
    return targets.some(t => aliases(t).some(alt => region.some(v => v === alt || (alt.length > 2 && v.includes(alt)))));
  }
  function keywordsFound(op, product, specs) {
    const terms = parts(product).flatMap(x=>[x,...x.split(/\s+/)]).filter(x => x.length >= 2);
    const raw = normalize(product + ' ' + (specs || ''));
    const title = normalize(op.title);
    const machinery = /(?:机|设备|生产线)$/.test(normalize(product));
    const keys = Array.isArray(op.keywords) ? op.keywords.map(normalize).filter(x => x.length >= 2) : [];
    const matched = keys.filter(k => {
      if (/^[a-z0-9 -]+$/.test(k)) return (' ' + raw.replace(/[^a-z0-9]+/g,' ') + ' ').includes(' ' + k.replace(/[- ]+/g,' ') + ' ');
      if (machinery && !/(机|设备|生产线|械|machine|equipment)/i.test(k + ' ' + op.sector + ' ' + title)) return false;
      return raw.includes(k);
    });
    const titleHits = terms.filter(t => title.includes(t));
    // A capability such as CE is shared by many unrelated products. Require a product hit.
    const productHits = [...keys,...titleHits].some(key => normalize(product).includes(key) || terms.some(t => key === t));
    return productHits ? [...new Set([...matched,...titleHits])] : [];
  }
  function isoDay(date) {
    const p = new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Hong_Kong'}).formatToParts(date);
    const value = type => p.find(v=>v.type===type).value;
    return value('year')+'-'+value('month')+'-'+value('day');
  }
  function currentOpportunity(op, today, time) {
    if (!op.id || !op.buyer || !/^https:\/\//i.test(String(op.url)) || !/^\d{4}-\d{2}-\d{2}$/.test(op.deadline)) return false;
    if(op.displayUntil && !(Date.parse(op.displayUntil)>time)) return false;
    return op.deadlineAt ? Number.isFinite(Date.parse(op.deadlineAt)) && Date.parse(op.deadlineAt) > time : op.deadline >= today;
  }
  function shortlist(ops, profile, today = isoDay(new Date()), time = Date.now()) {
    const accepted = [];
    for (const op of ops) {
      if (!currentOpportunity(op,today,time)) continue;
      if (profile.channel !== 'all' && op.channel !== profile.channel) continue;
      if (!matchesMarket(op,profile.market)) continue;
      const hits = keywordsFound(op,profile.product,profile.specs);
      if (hits.length) accepted.push({op,hits,today:op.deadline===today});
    }
    return accepted.sort((a,b)=>b.hits.length-a.hits.length || a.op.deadline.localeCompare(b.op.deadline));
  }
  function combinedOpportunities(curated,feed) {
    const unique=new Map();
    for (const row of [...(curated||[]),...(feed||[])]) if (row.url && !unique.has(row.url)) unique.set(row.url,row);
    return [...unique.values()];
  }
  function actionPlan(p) {
    const steps = p.inquiry ? ['优先核对你带来的询盘或项目，确认买方主体、数量、规格与回复期限。'] : [];
    const keys = p.channel === 'all' ? ['commercial','multilateral','public'] : [p.channel];
    for (const key of keys) if (channelTasks[key]) steps.push(channelTasks[key]);
    const gaps = [];
    if (!p.market) gaps.push('确定首批可交付、可售后的国家或地区，再缩小开发范围。');
    if (!p.specs) gaps.push('补充产品规格、用途及型号，准备可发给买方的目录页。');
    if (!p.certs) gaps.push('列出产品已有证书、适用市场和到期日，逐项对照目标买方要求。');
    if (!p.capacity || !p.delivery) gaps.push('确认每月可供数量、单位、首批交期与售后覆盖。');
    if (!p.payment) gaps.push('明确可接受的收款条件，再核对运输、汇率、交易信用和资金占用。');
    if (!gaps.length) gaps.push('资料已填写，仍需用买方现行规格、资质文件和书面商业条件逐项复核。');
    return {steps,gaps};
  }
  function brief(p, selected, includeDetails) {
    const lines = ['希望 OpenFlowOne 协助开发海外订单并提供服务范围和报价。','产品 / 服务　'+p.product,'目标市场　'+(p.market||'全球，待共同确定首选市场'),'买家渠道　'+channels[p.channel]];
    if (p.inquiry) lines.push('已有询盘 / 项目　'+p.inquiry);
    for (const op of selected) lines.push('请核对的机会　'+op.title+'（'+op.buyer+'）\n'+op.url);
    if (includeDetails) {
      const fields = {specs:'产品规格',certs:'证书与证明',capacity:'可供数量及周期',delivery:'交付与售后',payment:'收款条件'};
      for (const [key,label] of Object.entries(fields)) if (p[key]) lines.push(label+'　'+p[key]);
    }
    return lines.join('\n');
  }
  if (typeof module !== 'undefined' && module.exports) module.exports={matchesMarket,keywordsFound,shortlist,actionPlan,brief,isoDay,combinedOpportunities,currentOpportunity};
  if (typeof document === 'undefined') return;
  const $ = id=>document.getElementById(id);
  const form=$('sales-form'), result=$('result'), board=$('opportunities'), selected=new Map();
  let current=null, direct=null, directInfo=null, skipDirect=false;
  const records=()=>combinedOpportunities(window.OpenFlowMarkets?.opportunities,[...(window.OpenFlowInternational?.opportunities || []),...(window.OpenFlowFeed?.opportunities || [])]);
  function inputs() { return Object.fromEntries([...new FormData(form)].map(([k,v])=>[k,String(v).trim()])); }
  function item(tag,content,className) {
    const n=document.createElement(tag);
    n.textContent=content;
    if(className) n.className=className;
    return n;
  }
  function lists(id,items) { $(id).replaceChildren(...items.map(t=>item('li',t))); }
  function hideDraft() { $('draft-box').hidden=true; $('draft').value=''; }
  function updateIntake() {
    hideDraft();
    if(current) document.dispatchEvent(new CustomEvent('trade:brief',{detail:{side:'sell',product:current.product,market:current.market||'全球',summary:brief(current,[...selected.values()],$('detail-consent').checked)}}));
  }
  function clearDirect() {
    direct=null; skipDirect=true;
    if (directInfo) directInfo.remove();
    directInfo=null;
  }
  function invalidate() {
    current=null; selected.clear();
    result.hidden=true;
    $('detail-consent').checked=false;
    hideDraft();
    document.dispatchEvent(new Event('trade:invalid'));
  }
  function renderOpps(rows, available) {
    board.replaceChildren();
    if (!rows.length) {
      const panel=item('div','','empty');
      panel.append(item('strong',available?'当前收录的记录中没有同时匹配的机会。':'当前未载入公开机会清单。'),item('p','仍可按产品和目标市场提交买家开发需求；也可以到市场入口按关键词继续查找。'));
      const link=item('a','浏览市场入口'); link.href='../#markets'; panel.append(link); board.append(panel); return;
    }
    for (const row of rows) {
      const op=row.op, card=item('article','','op-card');
      card.append(item('p',op.country+' · '+(channels[op.channel]||op.market),'meta'),item('h4',op.title),item('p','买方或发布方　'+op.buyer));
      if(op.description)card.append(item('p',op.description));
      card.append(item('p','命中　'+row.hits.slice(0,4).join('、')+'　·　'+(op.deadlineLabel||'原载截止')+' '+op.deadline+(row.today?'（今日，请立即核对当地时间）':''),'meta'));
      const original=item('a','查看公开原文'); original.href=op.url; original.target='_blank'; original.rel='noopener noreferrer';
      const use=item('button','将此机会加入需求','text-button'); use.type='button'; use.setAttribute('aria-pressed',String(selected.has(op.id))); if (selected.has(op.id)) use.textContent='已加入 · 可移除';
      use.addEventListener('click',()=>{
        const adding=!selected.has(op.id);
        if(adding)selected.set(op.id,op); else selected.delete(op.id);
        use.setAttribute('aria-pressed',String(adding)); use.textContent=adding?'已加入 · 可移除':'将此机会加入需求';
        $('status').textContent=adding?'已将该机会加入本次服务需求。':'已从本次服务需求移除该机会。';
        updateIntake();
      });
      card.append(original);
      if (op.dataUrl && op.url.startsWith('https://www.find-tender.service.gov.uk/Notice/') && op.dataUrl.startsWith('https://www.find-tender.service.gov.uk/api/1.0/ocdsReleasePackages/')) {
        const dataLink=item('a','官方数据原文'); dataLink.href=op.dataUrl; dataLink.target='_blank'; dataLink.rel='noopener noreferrer'; card.append(dataLink);
      }
      card.append(use); board.append(card);
    }
  }
  function render() {
    const p=inputs(); if (!p.product) {form.elements.product.setCustomValidity('请输入可出口的产品或服务。');form.reportValidity();return;}
    current=p;selected.clear();
    $('detail-consent').checked=false;
    const ops=records();
    const rows=shortlist(ops,p);
    if (direct && currentOpportunity(direct,isoDay(new Date()),Date.now()) && p.inquiry===direct.title+' · '+direct.buyer) selected.set(direct.id,direct);
    $('summary').textContent=[p.product,p.market||'全球市场',channels[p.channel]].join('　/　');
    const plan=actionPlan(p); lists('next',plan.steps);lists('gaps',plan.gaps);renderOpps(rows,Array.isArray(ops));
    result.hidden=false;updateIntake();$('result-title').focus();
    $('status').textContent='买家开发单已生成。';
  }
  form.addEventListener('submit',e=>{e.preventDefault();render();});
  form.addEventListener('input',event=>{if (event.target===form.elements.inquiry)clearDirect();form.elements.product.setCustomValidity('');invalidate();$('status').textContent='';});
  form.addEventListener('change',invalidate);
  form.addEventListener('reset',()=>{clearDirect();invalidate();form.elements.product.setCustomValidity('');form.querySelector('details').open=false;$('status').textContent='产品资料已清空。';});
  $('example').addEventListener('click',()=>{
    clearDirect();invalidate();
    const example={product:'食品包装机',market:'斯洛文尼亚',channel:'commercial',specs:'食品级真空包装设备，可提供技术参数表。',certs:'',capacity:'',delivery:'',payment:'',inquiry:''};
    for (const [k,v] of Object.entries(example)) form.elements.namedItem(k).value=v;
    form.elements.product.setCustomValidity('');render();
    $('status').textContent='示例产品已载入。供货能力和资质需由实际申请企业确认。';
  });
  $('detail-consent').addEventListener('change',updateIntake);
  $('make-draft').addEventListener('click',()=>{
    if(!current)return;
    $('draft').value=brief(current,[...selected.values()],$('detail-consent').checked);
    $('draft-box').hidden=false;$('draft').focus();
  });
  $('email').addEventListener('click',()=>{
    if(!current||!$('draft').value.trim())return;
    const subject='全球销售服务需求｜'+current.product;
    window.location.href='mailto:'+window.OpenFlowSiteContact.publicEmail+'?subject='+encodeURIComponent(subject)+'&body='+encodeURIComponent($('draft').value);
  });
  $('copy').addEventListener('click',async()=>{
    const t=$('draft');
    try { await navigator.clipboard.writeText(t.value); $('status').textContent='销售需求已复制。'; }
    catch {t.focus();t.select();$('status').textContent='已选中需求，请使用设备的复制功能。';}
  });
  function loadDirect() {
    const id = new URLSearchParams(window.location.search).get('opportunity');
    if (!id || current || direct || skipDirect) return;
    const op = records().find(row=>row.id===id);
    if (!op || !currentOpportunity(op,isoDay(new Date()),Date.now())) { $('status').textContent='该公开记录暂不可用，仍可从自己的产品开始。'; return; }
    if (form.elements.product.value || form.elements.inquiry.value) return;
    direct=op;
    form.elements.market.value=op.country || op.market || '';
    form.elements.channel.value=Object.hasOwn(channels,op.channel)?op.channel:'all';
    form.elements.inquiry.value=op.title+' · '+op.buyer;
    form.querySelector('details').open=true;
    $('status').textContent='已带入公开机会，补充你的实际产品即可生成开发单。';
    const info=item('p','已选择机会　'+op.title+' · '+op.buyer+'。请填写你的实际产品。','result-summary');
    const link=item('a','查阅原文'); link.href=op.url; link.target='_blank'; link.rel='noopener noreferrer'; info.append(' ',link);
    form.before(info);directInfo=info;
  }
  loadDirect();
  document.addEventListener('trade:markets-updated',()=>{
    loadDirect();
    if(current) {
      let removed=false;
      for(const [id,op] of selected) if(!currentOpportunity(op,isoDay(new Date()),Date.now())) {selected.delete(id);removed=true;}
      if(removed)updateIntake();
      renderOpps(shortlist(records(),current),true);
    }
  });
})();
