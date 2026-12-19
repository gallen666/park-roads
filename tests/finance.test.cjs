const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { publicEmail } = require('../site-contact.js');
const read = file => readFileSync(path.join(__dirname, '..', file), 'utf8');

test('finance workspace is visible in the homepage navigation and hero', () => {
  const home = read('index.html');
  const nav = home.match(/<nav\b[^>]*>[\s\S]*?<\/nav>/)[0];
  const hero = home.match(/<div class="cta-row">([\s\S]*?)<\/div>/)[1];
  for (const area of [nav, hero, read('management-os/index.html')])
    assert.match(area, /<a\b[^>]*href="\/finance\/"[^>]*>[^<]*财务管理审查<\/a>/);
});

test('finance public entry points target its branded login, registration and workspace', () => {
  const page = read('finance/index.html');
  const links = [...page.matchAll(/href="(https?:\/\/[^"]+)"/g)].map(m => new URL(m[1]));
  assert.ok(links.every(link=>link.origin === 'https://finance.openflowone.hk'));
  assert.deepEqual(new Set(links.map(link=>link.pathname+link.search)),new Set(['/finance','/finance?view=research','/finance?view=cash','/finance-login','/finance-login?mode=register']));
  assert.match(page, /<h2 id="cash-title">盈利质量与现金流<\/h2>[\s\S]*?href="https:\/\/finance\.openflowone\.hk\/finance\?view=cash">打开盈利质量底稿<\/a>/);
  assert.match(page,/每行一条分录/);
  assert.match(page,/主动调用 DeepSeek/);
});

test('each finance sample has a material-specific email request', () => {
  const page = read('finance/index.html');
  const links = [...page.matchAll(/href="(mailto:[^"]+)"/g)]
    .map(([, href]) => new URL(href.replaceAll('&amp;','&')));
  assert.equal(links.length, 2);
  for (const material of ['凭证明细示例（CSV）', '科目发生额示例（CSV）']) {
    const link = links.find(item => item.searchParams.get('subject') === '资料索取｜' + material);
    assert.ok(link, material);
    assert.equal(link.pathname, publicEmail);
    assert.ok(link.searchParams.get('body').includes(material));
  }
  assert.doesNotMatch(page, /href="[^"]*\.csv"|<a\b[^>]*\bdownload\b/i);
});

test('the public example tables reproduce both displayed 200 CNY differences', () => {
  const page = read('finance/index.html');
  const examples = [...page.matchAll(/<tbody>([\s\S]*?)<\/tbody>/g)].map(([, body]) =>
    [...body.matchAll(/<tr>(.*?)<\/tr>/g)].map(([, row]) =>
      [...row.matchAll(/<(td|th)\b[^>]*>([^<]*)<\/\1>/g)].map(([, , cell]) => cell)
    )
  );
  const [ledger, controls] = examples;
  const amount = text => Number(text.replaceAll(',',''));
  const voucherDiff = ledger.reduce((sum, [, , debit, credit]) => sum + amount(debit) - amount(credit), 0);
  const bank = ledger.find(([, account]) => account === '银行存款');
  const entry = controls.find(([source]) => source === '凭证明细');
  const control = controls.find(([source]) => source === '科目发生额表');
  assert.equal(entry[1], bank[0]);
  assert.equal(amount(entry[2]), amount(bank[3]));
  const controlDiff = amount(control[2]) - amount(entry[2]);
  const displayed = [...page.matchAll(/<p class="amount">([\d,.]+) <small>元<\/small>/g)].map(([, value]) => amount(value));
  assert.deepEqual([voucherDiff, controlDiff], [200, 200]);
  assert.deepEqual(displayed, [voucherDiff, controlDiff]);
});
