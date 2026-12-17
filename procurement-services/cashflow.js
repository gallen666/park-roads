(() => {
  'use strict';

  function whole(value, min, max) {
    const n = Number(value);
    return String(value ?? '').trim() !== '' && Number.isSafeInteger(n) && n >= min && n <= max;
  }

  // Day zero is the first shipment. The buyer pays after delivery and the supplier is paid in full before delivery.
  function estimateCashflow(values, terms) {
    if (!whole(values.qty, 1, 10000000)) return {error: '请先在初诊的报价试算中填写有效的供货数量。'};
    const money = ['sale', 'buy', 'expenses'].map(key => {
      const raw = String(values[key] ?? '').trim();
      return /^\d+(\.\d{1,2})?$/.test(raw) && Number.isSafeInteger(Math.round(Number(raw) * 100)) ? Math.round(Number(raw) * 100) : null;
    });
    if (money.includes(null) || money[0] <= 0) return {error: '请先补齐销售单价、进货单价和其他项目成本，再重新生成初诊单。'};
    const [sale, buy, expenses] = money;
    const qty = Number(values.qty);
    if (!whole(terms.batches, 1, Math.min(6, qty))) return {error:'送货批数请填 1 至 6，且不能多于供货数量。'};
    const batches = Number(terms.batches);
    if ((batches > 1 && !whole(terms.interval, 1, 365)) || !whole(terms.lead, 0, 365) || !whole(terms.delay, 0, 730)) {
      return {error:'请核对天数。多批送货至少间隔 1 天，预付提前期为 0 至 365 天，回款账期为 0 至 730 天。'};
    }
    if (!Number.isSafeInteger(qty * sale + qty * buy + expenses)) return {error:'输入金额过大，请缩小测算范围。'};
    const interval = batches > 1 ? Number(terms.interval) : 0;
    const buckets = new Map();
    function add(day, out, incoming, label) {
      if (!buckets.has(day)) buckets.set(day, {day, out:0, incoming:0, labels:[]});
      const row = buckets.get(day);
      row.out += out;
      row.incoming += incoming;
      row.labels.push(label);
    }
    for (let i = 0; i < batches; i++) {
      const units = Math.floor(qty / batches) + (i < qty % batches ? 1 : 0);
      const shipment = i * interval;
      add(shipment - Number(terms.lead), units * buy, 0, '第' + (i + 1) + '批付货款');
      add(shipment + Number(terms.delay), 0, units * sale, '第' + (i + 1) + '批收款');
    }
    if (expenses) add(-Number(terms.lead), expenses, 0, '其他项目成本');
    const rows = [...buckets.values()].sort((a,b) => a.day - b.day);
    let balance = 0, peak = 0, peakDay = null;
    for (const row of rows) {
      balance -= row.out;
      if (-balance > peak) { peak = -balance; peakDay = row.day; }
      balance += row.incoming;
      row.close = balance;
    }
    return {peak, peakDay, rows};
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = {estimateCashflow};
  if (typeof document === 'undefined') return;
  const panel = document.getElementById('cashflow-app');
  if (!panel) return;
  panel.innerHTML = `<details class="funding-box"><summary>按分批交付和账期估算垫资</summary>
    <p>首批交货记为第 0 天。把数量尽量平均分到各批，按每批全额付货款、全额收回货款估算。</p>
    <form class="funding-form"><div class="funding-fields">
      <label>送货批数<input name="batches" type="number" min="1" max="6" step="1" required value="1"></label>
      <label>每批间隔（天）<input name="interval" type="number" min="1" max="365" step="1" value="30" required></label>
      <label>交货前几天付货款<input name="lead" type="number" min="0" max="365" step="1" required value="0"></label>
      <label>交货后几天收款<input name="delay" type="number" min="0" max="730" step="1" required value="30"></label>
    </div><p>按期全额收付、初始项目资金为零。同一天先付后收，其他项目成本在首笔付款日一次计入。质保扣款、分段订金和实际验收延期需另按合同排款。</p>
    <button type="submit">计算峰值垫资</button></form>
    <div class="funding-result" aria-live="polite" aria-atomic="true"></div>
  </details>`;
  const form = panel.querySelector('form'), result = panel.querySelector('.funding-result');
  let values;
  function updateInterval() {
    const one = Number(form.elements.batches.value) === 1;
    form.elements.interval.disabled = one;
    form.elements.interval.required = !one;
  }
  document.addEventListener('procurement-diagnosed', event => {
    const fresh = !values || values.product !== event.detail.values.product || values.buyer !== event.detail.values.buyer;
    values = event.detail.values;
    if (fresh) {
      form.reset();
      if (event.detail.isExample) form.elements.batches.value = '3';
      panel.querySelector('details').open = false;
    }
    updateInterval();
    result.replaceChildren();
    panel.hidden = false;
  });
  document.addEventListener('procurement-invalidated', () => {
    panel.hidden = true;
    result.replaceChildren();
  });
  form.addEventListener('input', () => { updateInterval(); result.replaceChildren(); });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const calc = estimateCashflow(values, Object.fromEntries(new FormData(form)));
    result.replaceChildren();
    if (calc.error) { result.textContent = calc.error; return; }
    const money = cents => new Intl.NumberFormat('zh-HK', {style:'currency',currency:values.currency,currencyDisplay:'code'}).format(cents / 100);
    const day = n => n < 0 ? '首批前 ' + -n + ' 天' : n === 0 ? '首批交货日' : '首批后 ' + n + ' 天';
    const heading = document.createElement('strong');
    heading.textContent = '峰值垫资　' + money(calc.peak);
    const timing = document.createElement('p');
    timing.textContent = calc.peakDay === null ? '此情景下没有资金缺口。' : '首次达到峰值的时点为' + day(calc.peakDay) + '。';
    const table = document.createElement('table');
    table.innerHTML = '<caption>逐次收付款（金额单位为所选币种）</caption><thead><tr><th scope="col">时点及事项</th><th scope="col">支出</th><th scope="col">回款</th><th scope="col">日末余额</th></tr></thead>';
    const body = table.createTBody();
    for (const row of calc.rows) {
      const tr = body.insertRow();
      for (const label of [day(row.day) + ' · ' + row.labels.join('、'), money(row.out), money(row.incoming), money(row.close)]) tr.insertCell().textContent = label;
    }
    const viewport = document.createElement('div');
    viewport.className = 'funding-table'; viewport.tabIndex=0; viewport.setAttribute('role','region'); viewport.setAttribute('aria-label','逐次收付款，可横向滚动'); viewport.append(table);
    result.append(heading, timing, viewport);
  });
})();
