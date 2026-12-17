(() => {
  'use strict';
  const marketOrder=['亚洲','欧洲','非洲','北美洲','南美洲','大洋洲','全球'];
  const displayOrder=['非洲','南美洲','亚洲','北美洲','大洋洲','欧洲','全球'];
  const channels={commercial:'企业采购与合作',multilateral:'国际项目采购',public:'公共采购'};
  const sectors=[
    ['食品与农产',/咖啡|茶叶|国宝茶|牛奶|调味|可可|水产|谷物|农产|食品原料|食品饮料|果蔬|冻干|coffee|rooibos|\btea\b|fruit|dairy|grains|poultry|chocolate|food products/i],
    ['机械与工业材料',/轴承|机床|镀锌|钢卷|机加工|车削|机械|数控|包装机|切片机|金属|铣削|泵|阀门|电机|制冷|冷库|工业设备|bearing|lathe|machin|steel|milling|ferrous|pump|galvani|compressor|cold room/i],
    ['能源、水务与工程',/光伏|电力|配电|发电|太阳能|供水|水表|水处理|泵站|道路|施工|建设|排水|电站|solar|photovoltaic|electri|pipeline|water meter|sanitation|irrigation|construction|infrastructure/i],
    ['日用、包装与办公',/包装|纸袋|纸巾|耗材|手提袋|办公椅|办公家具|印刷|餐饮用品|纺织|服装|package|packaging|paper bag|tissue|office (chair|furniture)|printing|textile/i],
    ['医疗与实验',/医疗|医用|临床|实验室|病理|医学|医药|hospital|medical|clinic|laborator|pharma/i],
    ['信息与服务',/信息系统|软件|通信|数据|咨询|培训|数字化|网络|通讯|software|telecom|digital|data |consulting|training/i]
  ];

  function available(row,clock=new Date()) {
    if (!/^https:\/\//.test(row.url||'') || !/^\d{4}-\d{2}-\d{2}$/.test(row.deadline||'')) return false;
    if(row.displayUntil && !(Date.parse(row.displayUntil)>clock.getTime())) return false;
    return row.deadlineAt ? Date.parse(row.deadlineAt)>clock.getTime() : row.deadline>=clock.toISOString().slice(0,10);
  }
  function merge(a,b,clock) {
    const seen=new Set();
    return [...a,...b].filter(row=>{
      if (!available(row,clock) || seen.has(row.url)) return false;
      seen.add(row.url);
      return true;
    });
  }
  function sectorFor(row) {
    const text=[row.title,row.product,row.sector,...(row.keywords||[])].join(' ');
    return sectors.find(([,pattern])=>pattern.test(text))?.[0] || '其他产品与服务';
  }
  function supplierRows(curated,live,clock) {
    const seen=new Set();
    return [...live,...curated].filter(row=>{
      if(!row.id || !row.product || !row.name || !/^https:\/\//.test(row.url) || !row.verified || seen.has(row.url)) return false;
      if(row.deadline && !available(row,clock)) return false;
      seen.add(row.url);
      return true;
    });
  }
  function groupByMarket(rows) {
    const groups=new Map();
    for(const row of rows) {
      if(!groups.has(row.market)) groups.set(row.market,[]);
      groups.get(row.market).push(row);
    }
    const markets=[...new Set([...displayOrder,...groups.keys()])].filter(m=>groups.has(m));
    const out=[];
    const width=Math.max(0,...Array.from(groups.values(),g=>g.length));
    for(let i=0;i<width;i++) for(const market of markets) {
      const row=groups.get(market)[i];
      if(row) out.push(row);
    }
    return out;
  }
  function buildBoard(base,international={},uk={},clock=new Date()) {
    const liveDemand=international.opportunities||[];
    // A curated version may have an older bookmark linked to the same official document.
    const existingByURL=new Map((base.opportunities||[]).map(row=>[row.url,row]));
    const latest=liveDemand.map(row=>{
      const existing=existingByURL.get(row.url);
      if(!existing) return row;
      return {...row,id:existing.id};
    });
    const demand=groupByMarket(merge(latest,[...(base.opportunities||[]),...(uk.opportunities||[])],clock));
    const supply=groupByMarket(supplierRows(base.suppliers||[],international.suppliers||[],clock));
    const rows=[];
    for(let i=0;i<Math.max(demand.length,supply.length);i++) {
      if(demand[i]) rows.push({...demand[i],side:'sell',industry:sectorFor(demand[i])});
      if(supply[i]) rows.push({...supply[i],side:'buy',industry:sectorFor(supply[i])});
    }
    return rows;
  }
  function matchesFilter(row,{direction,region,sector,query}) {
    if((direction && row.side!==direction) || (region && row.market!==region) || (sector && row.industry!==sector)) return false;
    const fields=[row.title,row.product,row.buyer,row.name,row.market,row.country,row.description,row.source,row.reference,row.industry,...(row.keywords||[])].join(' ').normalize('NFKC').toLowerCase();
    return (query||'').normalize('NFKC').toLowerCase().trim().split(/\s+/).every(w=>fields.includes(w));
  }
  function actionURL(row) {
    return row.side==='buy'?'buy/?supplier='+encodeURIComponent(row.id):'sell/?opportunity='+encodeURIComponent(row.id);
  }
  if (typeof module!=='undefined' && module.exports) module.exports={available,merge,buildBoard,matchesFilter,actionURL};
  if (typeof document==='undefined') return;

  const $=id=>document.getElementById(id);
  const base=window.OpenFlowMarkets||{opportunities:[],sources:[],suppliers:[]};
  const node=(tag,text,cls)=>{const el=document.createElement(tag);if(text)el.textContent=text;if(cls)el.className=cls;return el;};
  const link=(label,url,cls)=>{const el=node('a',label,cls);el.href=url;return el;};
  const directionFromURL=()=>new URLSearchParams(location.search).get('direction')||'';
  let direction=['buy','sell'].includes(directionFromURL())?directionFromURL():'';
  let limit=8, board=[];
  function options(el,values,order=marketOrder) {
    const selected=el.value;
    const items=[...new Set(values.filter(Boolean))].sort((a,b)=>{
      const pos=s=>order.includes(s)?order.indexOf(s):order.length;
      return pos(a)-pos(b)||a.localeCompare(b,'zh-CN');
    });
    while(el.options.length>1) el.remove(1);
    for(const s of items) el.add(new Option(s,s));
    if(items.includes(selected)) el.value=selected;
  }
  function projectCard(row) {
    const supply=row.side==='buy';
    const card=node('article',null,'project-card '+(supply?'supply':'demand'));
    const body=node('div',null,'project-body');
    const supplyType=row.evidenceType==='exporter_directory'?'出口商产品档案':(row.deadline?'供货合作':'厂家产品目录');
    const type=supply?supplyType:(channels[row.channel]||'采购需求');
    const top=node('div',null,'project-meta');
    top.append(node('span',supply?'货源':'买家需求','kind'),node('span',[row.country,type].filter(Boolean).join(' · ')));
    const title=node('h3',supply?row.product:row.title);
    const publisher=node('p',supply?row.name:row.buyer,'publisher');
    body.append(top,title,publisher,node('p',row.description,'record-text'));
    const dates=node('div',null,'project-dates');
    if(row.deadline) dates.append(node('span',(supply?'合作有效至':row.deadlineLabel||'原文截止')+' '+row.deadline));
    if(row.verified) dates.append(node('span','核对 '+row.verified));
    const foot=node('div',null,'project-foot'),actions=node('div',null,'project-actions');
    const origin=link('查看原文',row.url,'origin-link');
    origin.target='_blank';origin.rel='noopener noreferrer';
    actions.append(origin);
    if(row.dataUrl?.startsWith('https://www.find-tender.service.gov.uk/api/1.0/ocdsReleasePackages/')){
      const data=link('官方数据',row.dataUrl,'origin-link');
      data.target='_blank';data.rel='noopener noreferrer';actions.append(data);
    }
    actions.append(link(supply?'委托核实货源':'委托跟进需求',actionURL(row),'apply-link'));
    foot.append(dates,actions);card.append(body,foot);
    return card;
  }
  function showBoard(reset=false) {
    if(reset)limit=8;
    document.querySelectorAll('.direction-picker button').forEach(btn=>btn.setAttribute('aria-pressed',String(btn.dataset.direction===direction)));
    const onSide=board.filter(r=>!direction||r.side===direction);
    options($('op-region'),onSide.map(r=>r.market));
    options($('op-sector'),onSide.map(r=>r.industry),sectors.map(([name])=>name));
    const results=onSide.filter(r=>matchesFilter(r,{region:$('op-region').value,sector:$('op-sector').value,query:$('op-query').value}));
    const slot=$('op-list');slot.replaceChildren();
    $('op-count').textContent='筛选结果 '+results.length+' 条 · 买家需求 '+results.filter(r=>r.side==='sell').length+' 条 · 货源 '+results.filter(r=>r.side==='buy').length+' 条';
    for(const row of results.slice(0,limit)) slot.append(projectCard(row));
    if(!results.length) {
      const block=node('div',null,'empty');block.append(node('strong','没有找到符合这些条件的项目。'),node('p','可以放宽筛选，或带着产品规格委托团队另行寻找。'));
      const reset=node('button','清除筛选条件','more');reset.type='button';
      reset.addEventListener('click',()=>{$('op-query').value='';$('op-region').value='';$('op-sector').value='';setDirection('');});
      block.append(reset);slot.append(block);
    }
    $('op-more').hidden=results.length<=limit;
  }
  function updateBoard() {
    board=buildBoard(base,window.OpenFlowInternational||{},window.OpenFlowFeed||{});
    const countries=new Set(board.map(r=>r.country).filter(c=>c&&!['全球','多个国家和地区'].includes(c)));
    $('coverage').textContent=countries.size+' 个国家和地区 · '+board.length+' 条记录';
    showBoard();
  }
  function setDirection(value) {
    direction=['buy','sell'].includes(value)?value:'';
    const url=new URL(location.href);
    if(direction) url.searchParams.set('direction',direction); else url.searchParams.delete('direction');
    url.hash='opportunities';
    history.replaceState(null,'',url);
    showBoard(true);
  }
  function sourceList(){
    const slot=$('source-list');slot.replaceChildren();
    const filtered=(base.sources||[]).filter(s=>!$('source-kind').value||s.kind===$('source-kind').value);
    options($('source-region'),filtered.map(s=>s.market));
    const selected=filtered.filter(s=>!$('source-region').value||s.market===$('source-region').value);
    for(const s of selected){
      const card=node('article',null,'source');
      card.append(node('small',s.market+' · '+s.type),node('h3',s.name),node('p',s.description),link('打开来源',s.url));
      slot.append(card);
    }
    $('source-status').textContent='当前显示 '+selected.length+' 个公开来源。';
  }
  if(['#case','#diagnosis'].includes(location.hash)){location.replace('project/'+location.hash);return;}
  const openDirectory=()=>{if(location.hash==='#markets')document.querySelector('.directories').open=true;};
  openDirectory();
  window.addEventListener('hashchange',openDirectory);
  document.querySelector('a[href="#markets"]').addEventListener('click',()=>{document.querySelector('.directories').open=true;});
  document.querySelectorAll('[data-direction]').forEach(el=>el.addEventListener('click',e=>{
    e.preventDefault();setDirection(el.dataset.direction);
    if(el.tagName==='A') $('opportunities').scrollIntoView();
  }));
  for(const id of ['op-query','op-region','op-sector']) $(id).addEventListener(id==='op-query'?'input':'change',()=>showBoard(true));
  $('op-more').addEventListener('click',()=>{limit+=8;showBoard();});
  for(const id of ['source-kind','source-region']) $(id).addEventListener('change',sourceList);
  document.addEventListener('trade:markets-updated',updateBoard);
  updateBoard();sourceList();
})();
