(() => {
  'use strict';
  const siteContact = (typeof module !== 'undefined' && module.exports)
    ? require('../../site-contact.js')
    : window.OpenFlowSiteContact;
  const recipient = siteContact.publicEmail;
  const trim = val => String(val ?? '').trim();
  const currency = val => trim(val).toUpperCase();
  const currencyOK = code => /^[A-Z]{3}$/.test(code);
  const number = val => {
    const raw = trim(val);
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : null;
  };
  const labels = { price:'供方单价', freight:'追加运保费', duty:'追加关税与税费', other:'其他追加费用' };
  const displayMoney = (n, code, places = 2) => code + ' ' + n.toLocaleString('zh-CN', {minimumFractionDigits:places,maximumFractionDigits:places});
  const isFilled = row => ['name','price','quoteCurrency','freight','duty','other','moq','arrival','terms','evidence','rate'].some(key => trim(row[key]));

  const normalize = text => trim(text).normalize('NFKC').toLowerCase();
  const areaAliases = {
    '亚洲':['亚洲','asia','日本','japan','中国','香港','印度','india','新加坡','越南','韩国','泰国','马来西亚','印度尼西亚','阿联酋','阿拉伯','沙特','中东','土耳其'],
    '欧洲':['欧洲','欧盟','europe','德国','germany','意大利','法国','荷兰','波兰','西班牙','英国','瑞士','奥地利','瑞典','丹麦','斯洛文尼亚'],
    '北美洲':['北美','north america','美国','加拿大','united states','canada','墨西哥'],
    '南美洲':['南美','巴西','brazil','阿根廷','秘鲁','智利','哥伦比亚'],
    '非洲':['非洲','africa','南非','肯尼亚','埃及','埃塞俄比亚','摩洛哥'],
    '大洋洲':['大洋洲','oceania','澳大利亚','澳洲','australia','新西兰']
  };
  function marketsFor(input) {
    const query=normalize(input);
    return Object.entries(areaAliases).filter(([,aliases])=>aliases.some(alias=>query.includes(alias))).map(([area])=>area);
  }
  function matchesProduct(input, supplier) {
    const query=normalize(input);
    if (!query) return false;
    const terms=[supplier.product,...(supplier.keywords || [])].map(normalize).filter(term=>term.length>1);
    const chunks=query.split(/[\s,，、;；/]+/).filter(t=>t.length>1);
    return terms.some(t=>query.includes(t) || chunks.some(chunk=>t.includes(chunk)));
  }
  function matchesMarket(input, supplier) {
    const query=normalize(input);
    if (!query || /全球|不限|worldwide|global/.test(query)) return true;
    const aliases = {
      '德国':['germany','deutschland'], '日本':['japan'],'法国':['france'],'意大利':['italy'],
      '中国':['china'],'印度':['india'],'美国':['united states','usa'],'加拿大':['canada'],
      '英国':['united kingdom'],'荷兰':['netherlands'],'丹麦':['denmark'],'巴西':['brazil'],
      '澳大利亚':['australia'],'南非':['south africa']
    };
    const marketAliases = {'欧洲':['europe','欧盟'],'亚洲':['asia'],'北美洲':['北美','north america'],'南美洲':['南美','south america'],'非洲':['africa'],'大洋洲':['oceania']};
    const countries=normalize(supplier.country).split(/[、，, /]+/).filter(Boolean);
    const terms=[supplier.market,...(marketAliases[supplier.market]||[]),...countries,...countries.flatMap(c=>aliases[c]||[])];
    return terms.some(word=>word && query.includes(normalize(word)));
  }
  function sourcingOptions(r, data) {
    const candidates=(data.suppliers||[]).filter(s=>matchesProduct(r.product,s) && matchesMarket(r.markets,s));
    const directories=(data.sources||[]).filter(s=>s.kind==='buy');
    const query=normalize(r.markets);
    if (!query || /全球|不限|worldwide|global/.test(query)) return {candidates,directories};
    const direct=directories.filter(s=>query.split(/[\s,，、;；/]+/).filter(q=>q.length>=2).some(q=>normalize(s.name).includes(q)));
    const regions=marketsFor(query);
    const regional=directories.filter(s=>regions.includes(s.market));
    return {candidates,directories:[...new Set([...direct,...regional])]};
  }

  function analyze(request, offer) {
    const qty = number(request.quantity);
    const to = currency(request.currency), from = currency(offer.quoteCurrency);
    const rate = currencyOK(from) && from === to ? 1 : number(offer.rate);
    const missing = [];
    if (!qty) missing.push('采购数量');
    if (!trim(request.unit)) missing.push('计量单位');
    if (!currencyOK(to)) missing.push('比价币种');
    if (!currencyOK(from)) missing.push('报价币种');
    if (!rate) missing.push('换算率');
    const costs = {};
    for (const key of Object.keys(labels)) {
      costs[key] = number(offer[key]);
      if (costs[key] === null) missing.push(labels[key]);
    }
    let total = null, unitCost = null;
    if (!missing.length) {
      const value = (qty * costs.price + costs.freight + costs.duty + costs.other) * rate;
      if (Number.isFinite(value) && value <= Number.MAX_SAFE_INTEGER / 100) {
        total = value;
        unitCost = value / qty;
      } else missing.push('可计算范围内的金额');
    }
    const issues = [];
    const moq = number(offer.moq);
    if (moq === null) issues.push('起订量待核实');
    else if (qty && qty < moq) issues.push('采购数量低于起订量');
    if (!trim(offer.arrival)) issues.push('到货日待确认');
    else if (request.deadline && offer.arrival > request.deadline) issues.push('晚于期望到货日');
    if (!trim(offer.terms)) issues.push('交付与付款条款待补');
    if (offer.evidence !== 'written') issues.push('书面报价待核实');
    const budget = number(request.budget);
    if (total !== null && budget !== null && total > budget + 1e-8) issues.push('超过采购总预算');
    return {total, unitCost, missing, issues};
  }

  function checklist(r, comparisons) {
    const lines = [];
    if (!trim(r.specs)) lines.push('补产品规格、可替代范围与验收标准，让不同供方按同一口径报价。');
    if (!trim(r.destination)) lines.push('补交付国家及收货地点，才能核算运输、保险和进口税费。');
    if (!number(r.quantity) || !trim(r.unit)) lines.push('确定首批数量及计量单位，再核对最低起订量。');
    if (!r.deadline) lines.push('给出可接受的到货时间，区分样件和批量交付。');
    if (!comparisons.length) lines.push('按产品规格征集书面报价，记录产地、报价有效期、交付条款、付款与售后责任。');
    else lines.push('按实际报价原件复核币种、有效期、运保与税费是否已含，再向候选供方核实条款。');
    return lines;
  }

  function demandLines(r, sample) {
    const lines = ['希望 OpenFlowOne 协助寻找货源、核实供方并取得可比较的书面报价。', '产品或型号　' + trim(r.product)];
    if (sample) lines.push('此需求来自演示样例，请先确认实际采购需求。');
    for (const [key, label] of [['specs','规格与验收要求'],['destination','交付地'],['markets','意向供应市场'],['deadline','期望到货日']]) {
      if (trim(r[key])) lines.push(label + '　' + trim(r[key]));
    }
    if (trim(r.quantity) || trim(r.unit)) lines.push('采购数量　' + (trim(r.quantity) || '待定') + ' ' + (trim(r.unit) || '（单位待定）'));
    if (Array.isArray(r.publicCandidates) && r.publicCandidates.length) {
      lines.push('已选择的公开供货线索（请核实在售、资质和报价）');
      r.publicCandidates.forEach(item=>lines.push(item.name + ' · ' + item.country + '　' + item.url));
    }
    return lines;
  }

  function draftText(r, offers, share, sample) {
    const lines = ['OpenFlowOne 全球采购服务团队，您好！','',...demandLines(r, sample)];
    if (share) {
      const base = currency(r.currency);
      if (number(r.budget) !== null) lines.push('采购总预算　' + displayMoney(number(r.budget), base));
      offers.forEach((item, i) => {
        lines.push('', '候选方案 ' + (i + 1) + '　' + (trim(item.name) || '未命名'));
        const quoted = currency(item.quoteCurrency);
        for (const [key, label] of Object.entries(labels)) {
          if (number(item[key]) !== null) lines.push(label + '　' + (quoted || '币种待定') + ' ' + trim(item[key]));
        }
        if (quoted && quoted !== base && number(item.rate)) lines.push('手填汇率　1 ' + quoted + ' = ' + trim(item.rate) + ' ' + base);
        if (trim(item.moq)) lines.push('最低订购量　' + trim(item.moq) + ' ' + (r.unit || ''));
        if (item.arrival) lines.push('预计到货日　' + item.arrival);
        if (item.terms) lines.push('交付与付款条款　' + item.terms);
      });
    }
    lines.push('', '请回复建议的工作范围、交付件与费用。下单与付款另行确认。');
    return lines.join('\n');
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { analyze, checklist, draftText, demandLines, sourcingOptions };
  if (typeof document === 'undefined') return;
  const $ = id => document.getElementById(id);
  const form = $('buy-form'), offersBox = $('offers'), results = $('results'), draft = $('draft-panel'), draftInput = $('draft-text');
  form.hidden = false;
  let sample = false;
  let brief = null;
  const valueMap = container => Object.fromEntries([...container.querySelectorAll('[name]')].map(el => [el.name, trim(el.value)]));
  const picked = new Map();
  const marketData = window.OpenFlowMarkets || {};
  const requestedSupplier = new URLSearchParams(location.search).get('supplier');
  const referral = $('supplier-referral');
  let referralHandled = false;
  let linkedSupplier = null;
  function resetReferral() {
    referralHandled = true;
    if (linkedSupplier) picked.delete(linkedSupplier.id);
    linkedSupplier = null;
    referral.hidden = true;
    referral.replaceChildren();
  }
  function loadSupplier() {
    if (!requestedSupplier || referralHandled) return;
    const all = [...(window.OpenFlowInternational?.suppliers || []),...(marketData.suppliers || [])];
    const row = all.find(item=>item.id===requestedSupplier);
    if (!row) {
      referral.hidden = false;
      referral.textContent = '当前清单尚未载入这条货源。你也可以自行填写产品并委托寻源。';
      return;
    }
    if (form.elements.product.value || picked.size) {
      resetReferral();
      return;
    }
    linkedSupplier = row;
    referralHandled = true;
    picked.set(row.id,row);
    form.elements.product.value = row.product.slice(0,form.elements.product.maxLength);
    form.elements.markets.value = row.country;
    const origin = make('a','查看货源原文');
    origin.href = row.url; origin.target = '_blank'; origin.rel = 'noopener noreferrer';
    const remove = make('button','移除这条货源');
    remove.type = 'button'; remove.className = 'quiet';
    remove.addEventListener('click',()=>{resetReferral();invalidate();refreshSources();});
    referral.hidden = false;
    referral.replaceChildren(make('h2','已带入的货源'),make('p',row.name+' · '+row.product),make('p','补充数量和交付地，生成的委托将附上这条原文。'),origin,remove);
  }
  const request = () => ({...valueMap($('request')),publicCandidates:[...picked.values()]});
  function refreshSources() {
    const r = request();
    const {candidates,directories} = sourcingOptions(r,{...marketData,suppliers:[...(marketData.suppliers||[]),...(window.OpenFlowInternational?.suppliers||[])]});
    const cards=$('supplier-cards'), directoryBox=$('source-directories');
    cards.replaceChildren(); directoryBox.replaceChildren();
    const status=$('source-status');
    status.textContent = !r.product ? '填写产品后查看对应货源。' : candidates.length ?
      '找到 ' + candidates.length + ' 条公开供货线索。' : '当前已收录的公开资料尚无匹配。可从下列市场目录继续，或生成委托请团队补充寻源。';
    if (!r.product) return;
    for (const item of candidates) {
      const card=make('article',''); card.className='supplier-card';
      card.append(make('p',item.country+' · '+item.market),make('h3',item.name),make('strong',item.product),make('p',item.description));
      const source=make('a','查看产品或合作原文'); source.href=item.url; source.target='_blank';source.rel='noopener noreferrer';
      const date=make('small','资料核对 '+item.verified+(item.deadline?' · 合作信息有效至 '+item.deadline:''));
      const actions=make('div','');actions.className='controls';
      const select=make('button',picked.has(item.id)?'移出寻源委托':'加入寻源委托');
      select.type='button';select.className='secondary';select.setAttribute('aria-pressed',String(picked.has(item.id)));
      select.addEventListener('click',()=>{
        if (picked.has(item.id)) {
          picked.delete(item.id);
          if (linkedSupplier?.id===item.id) resetReferral();
        } else picked.set(item.id,item);
        select.textContent=picked.has(item.id)?'移出寻源委托':'加入寻源委托';
        select.setAttribute('aria-pressed',String(picked.has(item.id)));
        invalidate();
        status.textContent=picked.size ? '本次委托将附上 '+picked.size+' 条已选公开线索。' : '已移除所选公开线索。';
      });
      const compare=make('button','在比较表中补报价');
      compare.type='button';compare.className='quiet';
      compare.addEventListener('click',()=>{
        let row=[...offersBox.children].find(el=>el.dataset.candidate===item.id && el.querySelector('[name=name]').value===item.name);
        if (!row) row=[...offersBox.children].find(el=>!isFilled(valueMap(el))) || addOffer();
        row.querySelector('[name=name]').value=item.name; row.dataset.candidate=item.id;
        $('quote-panel').open=true; invalidate();
        row.querySelector('[name=quoteCurrency]').focus();
      });
      actions.append(select,compare);card.append(source,date,actions); cards.append(card);
    }
    const sourceLinks=make('div','');sourceLinks.className='directory-links';
    for (const entry of directories) {
      const link=make('a',entry.name+' · '+entry.market);link.href=entry.url;link.target='_blank';link.rel='noopener noreferrer';sourceLinks.append(link);
    }
    if (directories.length) directoryBox.append(make('h3',r.markets?'关联市场目录':'可继续查找的供应市场目录'),sourceLinks);
    else {
      const link=make('a','查看已接入的各地区公开目录');link.href='../#markets';directoryBox.append(link);
    }
  }
  function rawOffers() {
    return [...offersBox.children].map(valueMap).filter(o => {
      // A same-currency rate shown by the UI alone does not make an offer.
      return isFilled({...o, rate:o.quoteCurrency ? o.rate : ''});
    });
  }
  function make(tag, content) {
    const el = document.createElement(tag);
    el.textContent = content;
    return el;
  }
  function invalidate() {
    brief = null;
    results.hidden = true;
    draft.hidden = true;
    draftInput.value = '';
    $('open-mail').removeAttribute('href');
    $('share-finance').checked = false;
    $('draft-status').textContent = '';
    $('status').textContent = '';
    document.dispatchEvent(new Event('trade:invalid'));
  }
  function syncRates() {
    const base = currency(form.elements.currency.value);
    for (const row of offersBox.children) {
      const quote = currency(row.querySelector('[name=quoteCurrency]').value);
      const field = row.querySelector('[name=rate]');
      const pair = quote + '/' + base;
      if (field.dataset.pair !== pair) field.value = '';
      field.disabled = currencyOK(base) && quote === base;
      if (field.disabled) field.value = '1';
      field.dataset.pair = pair;
      row.querySelector('[data-rate-hint]').textContent = '1 ' + (quote || '报价币种') + ' 合多少 ' + (base || '比价币种');
    }
  }
  function renumber() {
    [...offersBox.children].forEach((el, i) => {
      el.querySelector('[data-ordinal]').textContent = i + 1;
      el.querySelector('[data-remove]').setAttribute('aria-label','移除供应方案 ' + (i + 1));
    });
  }
  function addOffer(values = {}) {
    const fragment = $('offer-template').content.cloneNode(true);
    const row = fragment.querySelector('.offer');
    for (const [key, value] of Object.entries(values)) row.querySelector('[name="' + key + '"]').value = value;
    offersBox.append(fragment);
    row.querySelector('[data-remove]').addEventListener('click', () => {
      row.remove(); renumber(); invalidate(); $('add-offer').focus();
    });
    renumber();
    syncRates();
    if (values.rate && !row.querySelector('[name=rate]').disabled) row.querySelector('[name=rate]').value = values.rate;
    return row;
  }
  function loadExample() {
    resetReferral(); invalidate(); picked.clear(); sample = true;
    const fields = {product:'6205-2RS 工业轴承',specs:'25 × 52 × 15 mm，双面密封；须提供材质和尺寸检验记录。',quantity:'1000',unit:'件',destination:'中国苏州',markets:'德国、日本、瑞典',currency:'CNY',budget:'37000',deadline:''};
    for (const [key,value] of Object.entries(fields)) form.elements.namedItem(key).value = value;
    offersBox.replaceChildren();
    addOffer({name:'德国方案 A（示例）',quoteCurrency:'EUR',price:'3.6',rate:'7.8',freight:'220',duty:'220',other:'35',moq:'500',terms:'FCA；供方接受分批交货，待核付款条件',evidence:'estimate'});
    addOffer({name:'日本方案 B（示例）',quoteCurrency:'JPY',price:'560',rate:'0.05',freight:'35000',duty:'42000',other:'4000',moq:'1500',terms:'FCA；待核起订量与质保',evidence:'estimate'});
    $('quote-panel').open = true; $('example-state').hidden = false;
    refreshSources(); render();
  }
  function render() {
    if (!form.reportValidity()) return;
    const r = request(), offers = rawOffers(), base = currency(r.currency);
    const comparisons = offers.map(o => analyze(r,o));
    $('comparison').replaceChildren(); $('gaps').replaceChildren();
    $('result-product').textContent = (sample ? '演示假设 · ' : '') + r.product + '　/　' + (r.destination || '交付地待定');
    if (!offers.length) $('comparison').append(make('p','已生成寻源需求。收到报价后可回来比较，或将需求委托给 OpenFlowOne。'));
    offers.forEach((o,i) => {
      const calc = comparisons[i], row = document.createElement('div');
      row.className = 'result-row';
      row.append(make('b',o.name || '供应方案 ' + (i + 1)));
      row.append(make('p',calc.total === null ? '暂不能计价，待补' + calc.missing.join('、') + '。' :
        '本批预计到货成本 ' + displayMoney(calc.total,base) + '，每' + r.unit + ' ' + displayMoney(calc.unitCost,base,4) + '。'));
      row.append(make('p',calc.issues.length ? calc.issues.join(' · ') : '已录入书面报价与基本条款，可进入人工复核。'));
      $('comparison').append(row);
    });
    const comparable = comparisons.map((v,i)=>({...v,name:offers[i].name || '供应方案 '+(i+1)})).filter(v => v.total !== null && !v.issues.length);
    if (comparable.length >= 2) {
      comparable.sort((a,b) => a.total-b.total);
      const best = comparable.filter(v => v.total-comparable[0].total < .005);
      $('comparison').append(make('p','已具备比较条件的方案中，到货总成本最低的是' + best.map(v=>v.name).join('、') + '。请按相同规格复核报价原件。'));
    }
    checklist(r,comparisons).forEach(line=>$('gaps').append(make('li',line)));
    brief = {r, offers};
    draft.hidden = true;
    $('share-finance').checked = false;
    results.hidden = false;
    $('status').textContent = '已在本页生成采购清单。';
    document.dispatchEvent(new CustomEvent('trade:brief',{detail:{side:'buy',product:r.product,market:[r.destination,r.markets].filter(Boolean).join(' / ') || '待确认',summary:demandLines(r,sample).join('\n')}}));
    $('result-title').focus();
  }
  function refreshMail() {
    const subject = '买全球｜采购寻源委托｜' + brief.r.product;
    const body = draftInput.value;
    $('open-mail').href = 'mailto:' + recipient + '?subject=' + encodeURIComponent(subject) + (body.length > 1300 ? '' : '&body=' + encodeURIComponent(body));
    $('draft-status').textContent = body.length > 1300 ? '草稿较长，请先复制正文，再打开邮件应用粘贴。' : '';
  }
  form.addEventListener('input', e => {
    if (e.target.name === 'product') e.target.setCustomValidity('');
    if (e.target.name === 'product' || e.target.name === 'markets') {
      picked.clear();
      if (linkedSupplier) picked.set(linkedSupplier.id,linkedSupplier);
      else if (requestedSupplier) resetReferral();
      refreshSources();
    }
    if (e.target.name === 'quoteCurrency' || e.target.name === 'currency') syncRates();
    invalidate();
  });
  form.addEventListener('change', invalidate);
  form.addEventListener('submit', e => {
    e.preventDefault();
    const product = form.elements.product;
    product.setCustomValidity(trim(product.value) ? '' : '请输入要采购的产品。');
    render();
  });
  form.addEventListener('invalid', e => { if (offersBox.contains(e.target)) $('quote-panel').open = true; }, true);
  $('add-offer').addEventListener('click', () => {
    invalidate();
    addOffer().querySelector('input').focus();
  });
  form.addEventListener('reset', () => {
    sample = false; resetReferral(); picked.clear(); invalidate(); form.elements.product.setCustomValidity('');
    offersBox.replaceChildren(); $('quote-panel').open = false; $('example-state').hidden = true;
    addOffer(); addOffer(); queueMicrotask(refreshSources); form.elements.product.focus(); $('status').textContent = '已清空。';
  });
  $('load-example').addEventListener('click', () => { form.elements.product.setCustomValidity(''); loadExample(); });
  $('share-finance').addEventListener('change',()=>{draft.hidden=true; draftInput.value=''; $('open-mail').removeAttribute('href');});
  $('make-draft').addEventListener('click', () => {
    if (!brief) return;
    draftInput.value = draftText(brief.r,brief.offers,$('share-finance').checked,sample);
    draft.hidden = false; refreshMail(); draftInput.focus();
  });
  draftInput.addEventListener('input', refreshMail);
  $('copy-draft').addEventListener('click',async()=>{
    try { await navigator.clipboard.writeText(draftInput.value); $('draft-status').textContent='正文已复制。'; }
    catch { draftInput.focus(); draftInput.select(); $('draft-status').textContent='已选中正文，请使用设备的复制功能。'; }
  });
  document.addEventListener('trade:markets-updated',()=>{loadSupplier();refreshSources();});
  addOffer(); addOffer(); loadSupplier(); refreshSources();
})();
