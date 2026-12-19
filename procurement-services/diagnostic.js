(() => {
  'use strict';

  const siteContact = (typeof module !== 'undefined' && module.exports)
    ? require('../site-contact.js')
    : window.OpenFlowSiteContact;
  const recipient = siteContact.publicEmail;
  const financeLabels = {
    qty: '预计供货数量', sale: '预计销售单价', buy: '预计进货单价',
    expenses: '其他项目成本合计', margin: '目标利润率'
  };
  const example = {
    product: 'DN15 水表', market: '中国香港', buyer: '香港水务署 · WSDT26B004',
    evidence: 'pending', supply: 'candidate', currency: 'HKD',
    qty: '1000', sale: '120', buy: '88', expenses: '14000', margin: '10'
  };

  function calculate(values) {
    const numbers = {};
    for (const key of Object.keys(financeLabels)) {
      const raw = String(values[key] ?? '').trim();
      const num = Number(raw);
      numbers[key] = raw !== '' && Number.isFinite(num) && num >= 0 ? num : null;
    }
    const { qty, sale, buy, expenses, margin } = numbers;
    if (qty !== null && (!Number.isInteger(qty) || qty < 1)) numbers.qty = null;
    if (sale === 0) numbers.sale = null;
    if (margin !== null && margin >= 100) numbers.margin = null;

    const totalMissing = ['qty', 'sale', 'buy', 'expenses'].filter(key => numbers[key] === null);
    const ceilingMissing = ['qty', 'sale', 'expenses', 'margin'].filter(key => numbers[key] === null);
    const cents = value => Math.round(value * 100);
    let profit = null, rate = null, ceiling = null;
    if (!totalMissing.length) {
      const salesCents = qty * cents(sale);
      profit = (salesCents - qty * cents(buy) - cents(expenses)) / 100;
      rate = profit * 10000 / salesCents;
    }
    if (!ceilingMissing.length) {
      const allowedCents = qty * cents(sale) * (1 - Math.round(margin * 100) / 10000) - cents(expenses);
      // The ceiling must be a tenderable price in cents, rounded down.
      ceiling = Math.floor(allowedCents / qty + 1e-8) / 100;
    }
    return { profit, rate, ceiling, totalMissing, ceilingMissing };
  }

  function assess(values, result) {
    const gaps = [];
    if (!values.market) gaps.push('先列能交付和提供售后的地区，缩小寻标范围。');
    if (!values.buyer) gaps.push('按产品用途、型号与可供地区查找采购公告，记录买方、标号和截止日。');
    if (values.evidence === 'pending') gaps.push('取得完整采购文件，把主体资格、型号和证明逐条对应到原文。');
    if (values.evidence === 'gap') gaps.push('列出尚缺的准入文件、补齐责任人和最晚日期。');
    if (values.supply === 'none') gaps.push('确定候选货源，核实型号、每批产能、交期和质保。');
    if (values.supply === 'candidate') gaps.push('向候选供方取得有效书面报价，以及分批供货、付款和质保条件。');
    if (!gaps.length) gaps.push('保留所述资质和供货凭据，交经办人复核公告版本、有效期和批次安排。');

    let next = values.buyer ? '先补齐已知缺口，再决定是否进入备标。' : '先为这款产品寻找匹配采购，取得具体公告后再核资格、算报价。';
    if (result.ceiling !== null && (result.ceiling < 0 || (values.buy !== '' && Number(values.buy) > result.ceiling))) {
      next = '当前成本条件达不到目标利润，先调整报价或供货条件，再投入备标。';
    } else if (result.profit !== null && result.profit < 0) {
      next = '按所填成本预计亏损，先复核采购价及交付成本。';
    } else if (values.buyer && values.evidence === 'ready' && values.supply === 'written') {
      next = result.ceilingMissing.length || result.totalMissing.length
        ? '补齐试算数字并核对逐批收付款，再由负责人评估是否投入备标。'
        : '可以安排人工核标和逐批现金流复核，由负责人决定是否备标。';
    }
    return { gaps, next };
  }

  function requestBody(values, isExample) {
    return [
      'OpenFlowOne 企业采购服务团队，您好！', '',
      values.buyer ? '我希望了解这个项目的核标与供货协调服务。' : '我希望为以下产品寻找采购机会，请协助确定合适的买方、市场和采购公告。',
      '产品或型号　' + values.product, '目标市场　' + (values.market || '希望协助判断'),
      '买方或公告　' + (values.buyer || '待确定'),
      ...(isExample ? ['以上内容从试用样例载入，请先与我确认实际需求。'] : []),
      '', '请回复本邮件，说明需要准备的资料、可交付的工作及报价方式。'
    ].join('\n');
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { calculate, assess, requestBody };
  if (typeof document === 'undefined') return;
  const app = document.getElementById('diagnostic-app');
  if (!app) return;
  app.classList.add('diagnostic');
  app.innerHTML = `
    <form class="diagnostic-form" autocomplete="off">
      <div class="diagnostic-toolbar">
        <p>填一个产品就可以开始。试算只在本页进行，刷新后需重新填写。</p>
        <button class="diagnostic-linkbtn" type="button" data-action="example">载入水表示例</button>
      </div>
      <fieldset><legend>项目情况</legend>
        <div class="diagnostic-grid">
          <label>产品或型号 <span>必填</span><input name="product" required maxlength="100" placeholder="例如 DN15 饮用水表"></label>
          <label>目标市场 <span>选填</span><input name="market" maxlength="80" placeholder="例如 中国香港"></label>
          <label class="diagnostic-wide">买方、标号或公开公告 <span>选填</span><input name="buyer" maxlength="240" placeholder="已有采购线索时填写"></label>
          <label>投标资格与证明<select name="evidence"><option value="pending">尚待对照公告</option><option value="gap">已核对，有文件待补</option><option value="ready">已逐项核对并备齐</option></select></label>
          <label>货源准备情况<select name="supply"><option value="none">正在寻找货源</option><option value="candidate">已有候选供方</option><option value="written">已有书面报价和供货条件</option></select></label>
        </div>
      </fieldset>
      <details class="diagnostic-finance"><summary>加入报价和成本试算 <span>选填</span></summary>
        <p>请统一币种、计量单位及税费口径。其他成本按整单填写，包含物流、检测、项目人工、融资和售后。确定没有这笔成本时可填 0。</p>
        <div class="diagnostic-grid">
          <label>试算币种<select name="currency"><option value="HKD">港元 HKD</option><option value="CNY">人民币 CNY</option><option value="USD">美元 USD</option></select></label>
          <label>预计供货数量<input type="number" inputmode="numeric" name="qty" min="1" max="10000000" step="1"></label>
          <label>预计销售单价<input type="number" inputmode="decimal" name="sale" min="0.01" max="1000000" step="0.01"></label>
          <label>预计进货单价<input type="number" inputmode="decimal" name="buy" min="0" max="1000000" step="0.01"></label>
          <label>其他项目成本合计<input type="number" inputmode="decimal" name="expenses" min="0" max="10000000000" step="0.01"></label>
          <label>目标利润率（占销售额 %）<input type="number" inputmode="decimal" name="margin" min="0" max="99.99" step="0.01"></label>
        </div>
      </details>
      <div class="diagnostic-actions"><button class="diagnostic-primary" type="submit">生成初诊单</button><button class="diagnostic-quiet" type="reset">清空重填</button></div>
    </form>
    <p class="diagnostic-status" role="status" aria-live="polite"></p>
    <section class="diagnostic-result" aria-labelledby="of-diagnostic-result" hidden>
      <h3 id="of-diagnostic-result" tabindex="-1">项目初诊单</h3>
      <p class="diagnostic-ident"></p><p class="diagnostic-next"></p>
      <h4>资料核对</h4><ul class="diagnostic-gaps"></ul>
      <h4>报价试算</h4><div class="diagnostic-metrics"></div>
      <p class="diagnostic-footnote">试算按预计销售额扣除货款和所填项目成本。分批交付、资金占用和税费须按合同复核。</p>
      <button type="button" class="diagnostic-secondary" data-action="draft">预览服务申请邮件</button>
      <div class="diagnostic-draft" hidden>
        <h4 tabindex="-1">给 OpenFlowOne 的邮件草稿</h4>
        <p>收件人　${recipient}。草稿带入产品、市场和采购线索，成本及利润数字留在本页。</p>
        <textarea readonly aria-label="申请邮件主题和正文" rows="9"></textarea>
        <div class="diagnostic-actions"><a class="diagnostic-primary" data-action="mail">打开邮件应用</a><button class="diagnostic-quiet" type="button" data-action="copy">复制草稿</button></div>
        <p class="diagnostic-copy-status" role="status"></p>
      </div>
    </section>`;

  const form = app.querySelector('form');
  const resultPanel = app.querySelector('.diagnostic-result');
  const draft = app.querySelector('.diagnostic-draft');
  const notice = app.querySelector('.diagnostic-status');
  let isExample = false;

  function values() {
    return Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, String(value).trim()]));
  }
  function hideResult() {
    if (!resultPanel.hidden) notice.textContent = '输入已更改，请重新生成初诊单。';
    app.dispatchEvent(new CustomEvent('procurement-invalidated', {bubbles: true}));
    resultPanel.hidden = true;
    draft.hidden = true;
    draft.querySelector('[data-action="mail"]').removeAttribute('href');
    draft.querySelector('textarea').value = '';
    app.querySelector('.diagnostic-copy-status').textContent = '';
  }
  function lineList(parent, lines, tag) {
    parent.replaceChildren(...lines.map(line => {
      const node = document.createElement(tag);
      node.textContent = line;
      return node;
    }));
  }
  function render() {
    const data = values();
    const calc = calculate(data);
    const { gaps, next } = assess(data, calc);
    const money = value => new Intl.NumberFormat('zh-HK', {style: 'currency', currency: data.currency, currencyDisplay: 'code', minimumFractionDigits: 2}).format(value);
    const missing = fields => '待补' + fields.map(k => financeLabels[k]).join('、');
    const rows = [
      ['预计项目利润', calc.profit === null ? missing(calc.totalMissing) : money(calc.profit) + '（占销售额 ' + calc.rate.toFixed(1) + '%）'],
      ['最高进货单价', calc.ceiling === null ? missing(calc.ceilingMissing) : calc.ceiling < 0 ? '其他成本已超限，暂无可行进价' : money(calc.ceiling) + ' / 单位']
    ];
    app.querySelector('.diagnostic-ident').textContent = [isExample && '演示假设', data.product, data.market, data.buyer].filter(Boolean).join('　/　');
    app.querySelector('.diagnostic-next').textContent = next;
    lineList(app.querySelector('.diagnostic-gaps'), gaps, 'li');
    const metrics = app.querySelector('.diagnostic-metrics');
    metrics.replaceChildren(...rows.map(([title, value]) => {
      const tile = document.createElement('div');
      const label = document.createElement('span');
      const number = document.createElement('strong');
      label.textContent = title;
      number.textContent = value;
      tile.append(label, number);
      return tile;
    }));
    draft.hidden = true;
    resultPanel.hidden = false;
    notice.textContent = isExample ? '已载入水表示例。数量、价格和成本均为演示假设。' : '已在本页生成初诊单。';
    resultPanel.querySelector('h3').focus();
    app.dispatchEvent(new CustomEvent('procurement-diagnosed', {bubbles: true, detail: {values: data, isExample}}));
  }
  function loadExample() {
    for (const [key, value] of Object.entries(example)) form.elements.namedItem(key).value = value;
    form.querySelector('details').open = true;
    for (const input of form.querySelectorAll('input[required]')) input.setCustomValidity('');
    isExample = true;
    render();
  }
  form.addEventListener('input', event => {
    if (event.target.matches('input[required]')) event.target.setCustomValidity('');
    hideResult();
  });
  form.addEventListener('change', hideResult);
  form.addEventListener('invalid', event => {
    if (event.target.closest('details')) form.querySelector('details').open = true;
  }, true);
  form.addEventListener('submit', event => {
    event.preventDefault();
    for (const input of form.querySelectorAll('input[required]')) {
      input.setCustomValidity(input.value.trim() ? '' : '请填写这项内容。');
    }
    if (form.reportValidity()) render();
  });
  form.addEventListener('reset', () => {
    isExample = false;
    hideResult();
    for (const input of form.querySelectorAll('input[required]')) input.setCustomValidity('');
    form.querySelector('details').open = false;
    notice.textContent = '已清空。';
    form.elements.namedItem('product').focus();
  });
  app.querySelector('[data-action="example"]').addEventListener('click', loadExample);
  for (const control of document.querySelectorAll('[data-diagnostic-example]')) {
    control.addEventListener('click', event => {
      event.preventDefault();
      loadExample();
    });
  }
  app.querySelector('[data-action="draft"]').addEventListener('click', () => {
    const data = values();
    const subject = '企业采购服务初诊申请｜' + data.product;
    const body = requestBody(data, isExample);
    draft.querySelector('textarea').value = '主题　' + subject + '\n\n' + body;
    draft.querySelector('[data-action="mail"]').href = 'mailto:' + recipient + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
    app.querySelector('.diagnostic-copy-status').textContent = '';
    draft.hidden = false;
    draft.querySelector('h4').focus();
  });
  app.querySelector('[data-action="copy"]').addEventListener('click', async () => {
    const preview = draft.querySelector('textarea');
    const status = app.querySelector('.diagnostic-copy-status');
    try {
      await navigator.clipboard.writeText(preview.value);
      status.textContent = '草稿已复制。';
    } catch {
      preview.focus();
      preview.select();
      status.textContent = '草稿已选中，请使用设备的复制功能。';
    }
  });
})();
