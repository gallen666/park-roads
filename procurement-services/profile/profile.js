(() => {
  'use strict';
  const origin = window.TradeServiceConfig?.origin;
  if (!origin) return;
  const endpoint = origin + '/v1/profiles';
  const form = document.querySelector('#profile-form');
  const receipt = document.querySelector('#profile-receipt');
  const status = document.querySelector('#profile-status');
  const fields = ['company','email','homeCountry','sells','buys','sellMarkets','buyMarkets','sellTerms','buyTerms'];
  let retryKey;
  let pending = false;
  form.addEventListener('input', event => {
    if (event.target !== form.elements.consent) {
      retryKey = null;
      form.elements.consent.checked = false;
      status.textContent = '';
    }
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (pending || !form.reportValidity()) return;
    const data = Object.fromEntries(fields.map(field => [field, form.elements[field].value.trim()]));
    if (!data.sells && !data.buys) {
      status.textContent = '请填写你供应的产品，或需要采购的产品。';
      form.elements.sells.focus();
      return;
    }
    if (!data.company) { form.elements.company.focus(); status.textContent='请填写企业名称。'; return; }
    data.consent = form.elements.consent.checked;
    data.key = retryKey ||= crypto.randomUUID();
    pending = true;
    for (const control of form.elements) control.disabled = true;
    status.textContent = '正在登记企业供需档案…';
    try {
      const response = await fetch(endpoint, {
        method:'POST', credentials:'omit', headers:{'Content-Type':'application/json'},
        body:JSON.stringify(data), signal:AbortSignal.timeout(18000)
      });
      const result = await response.json();
      if (!response.ok || !/^OF-P-[0-9A-F]{16}$/.test(result.reference || '')) {
        if (response.status === 409) retryKey = null;
        throw new Error(result.error || '未取得档案编号，请重试。');
      }
      document.querySelector('#receipt-number').textContent = result.reference;
      status.textContent = '';
      form.hidden = true;
      receipt.hidden = false;
      receipt.focus();
    } catch (error) {
      const network = error instanceof TypeError || error.name === 'TimeoutError' || error instanceof SyntaxError;
      status.textContent = network ? '未确认登记结果，请检查网络后重试。同一份档案可以安全重试。' : error.message;
    } finally {
      for (const control of form.elements) control.disabled = false;
      pending = false;
    }
  });
})();
