(() => {
  'use strict';
  const regionOrder=['全球','亚洲','欧洲','非洲','北美洲','南美洲','大洋洲'];
  const channels={commercial:'企业合作',multilateral:'国际组织采购',public:'公共采购'};
  function available(row,clock=new Date()) {
    if (!/^https:\/\//.test(row.url||'') || !/^\d{4}-\d{2}-\d{2}$/.test(row.deadline||'')) return false;
    return row.deadlineAt ? Date.parse(row.deadlineAt)>clock.getTime() : row.deadline>=clock.toISOString().slice(0,10);
  }
  function merge(a,b,clock) {
    const seen=new Set();
    return [...a,...b].filter(row=>{
      if (!available(row,clock) || seen.has(row.url)) return false;
      seen.add(row.url);return true;
    });
  }
  if (typeof module!=='undefined' && module.exports) module.exports={available,merge};
  if (typeof document==='undefined') return;
  const $=id=>document.getElementById(id);
  const base=window.OpenFlowMarkets||{opportunities:[],sources:[]};
  let limit=6;
  const node=(tag,t,cls)=>{const el=document.createElement(tag);if(t!==null)el.textContent=t;if(cls)el.className=cls;return el;};
  const link=(label,url)=>{const a=node('a',label);a.href=url;return a;};
  function opts(el,regions){
    const initial=el.value;
    while(el.options.length>1) el.remove(1);
    for(const region of [...new Set(regions)].sort((a,b)=>regionOrder.indexOf(a)-regionOrder.indexOf(b)))el.add(new Option(region,region));
    if(regions.includes(initial))el.value=initial;
  }
  function searchOp(reset=false) {
    if(reset)limit=6;
    const feed=window.OpenFlowFeed||{};
    const international=window.OpenFlowInternational;
    const all=merge(base.opportunities,[...(international?.opportunities||[]),...(feed.opportunities||[])]);
    opts($('op-region'),all.map(row=>row.market));
    const words=$('op-query').value.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    const rows=all.filter(row=>{
      const fields=[row.title,row.buyer,row.market,row.country,row.description,row.sector,...(row.keywords||[])].join(' ').toLocaleLowerCase();
      return (!$('op-region').value||row.market===$('op-region').value) && words.every(w=>fields.includes(w));
    });
    const slot=$('op-list');slot.replaceChildren();
    const date=feed.updated?String(feed.updated).slice(0,10):'';
    $('op-count').textContent='当前筛选 '+rows.length+' 条。跨市场机会逐条核对来源'+(date?'，英国采购数据最近刷新于 '+date:'')+(international?'，国际数据最近刷新于 '+international.updated.slice(0,10):'，国际数据暂用精选记录')+'。有效期及补遗以原文为准。';
    for(const row of rows.slice(0,limit)){
      const article=node('article',null,'op'),copy=node('div'),actions=node('p',null,'policy');
      copy.append(node('span',[row.country||row.market,channels[row.channel]||'采购公告',row.sector].filter(Boolean).join(' · '),'meta'),node('h3',row.title),node('p',row.buyer),node('p',row.description));
      actions.append(link('查看原始来源',row.url));
      if(row.dataUrl?.startsWith('https://www.find-tender.service.gov.uk/api/1.0/ocdsReleasePackages/'))actions.append(link('官方数据原文',row.dataUrl));
      actions.append(link('按此机会申请','sell/?opportunity='+encodeURIComponent(row.id)));
      copy.append(actions); const deadline=node('p',null,'dates');deadline.append(node('span',row.deadlineLabel||'公告截止'),node('br'),node('strong',row.deadline));
      article.append(copy,deadline);slot.append(article);
    }
    if(!rows.length){const p=node('p','本次筛选没有相符的公开记录。仍可按产品委托寻找买家或合作渠道。','empty');p.append(link('提交寻单需求','sell/'));slot.append(p);}
    $('op-more').hidden=rows.length<=limit;
  }
  function sourceList(){
    const source=$('source-list');source.replaceChildren();
    const filtered=base.sources.filter(row=>!$('source-kind').value||row.kind===$('source-kind').value);
    opts($('source-region'),filtered.map(row=>row.market));
    const selected=filtered.filter(row=>!$('source-region').value||row.market===$('source-region').value);
    for(const row of selected){
      const card=node('article',null,'source');card.append(node('small',row.market+' · '+row.type),node('h3',row.name),node('p',row.description),link('打开来源',row.url));source.append(card);
    }
    $('source-status').textContent='当前显示 '+selected.length+' 个公开来源。企业也可在买卖委托中填写其他国家和地区。';
  }
  // Preserve earlier bookmarks that pointed directly into the project calculator.
  if(['#case','#diagnosis'].includes(location.hash)){location.replace('project/'+location.hash);return;}
  for(const id of ['op-query','op-region']) $(id).addEventListener(id==='op-query'?'input':'change',()=>searchOp(true));
  $('op-more').addEventListener('click',()=>{limit+=8;searchOp();});
  for(const id of ['source-kind','source-region']) $(id).addEventListener('change',sourceList);
  document.addEventListener('trade:markets-updated',()=>searchOp());
  searchOp();sourceList();
})();
