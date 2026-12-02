const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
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
  for (const name of ['sample-ledger.csv','sample-totals.csv']) assert.ok(page.includes('download href="./'+name+'"'));
  assert.match(page,/每行一条分录/);
  assert.match(page,/主动调用 DeepSeek/);
});

test('the downloadable ledger and control totals reproduce both displayed 200 CNY differences', () => {
  const csv = file => read('finance/'+file).trim().split(/\r?\n/).map(line=>line.split(','));
  const [columns,...ledger] = csv('sample-ledger.csv');
  const [controlColumns,...totals] = csv('sample-totals.csv');
  assert.deepEqual(columns,['日期','凭证号','科目','借方','贷方','摘要']);
  assert.deepEqual(controlColumns,['科目','借方','贷方']);
  assert.equal(ledger[0][1],ledger[1][1]);
  const difference=ledger.reduce((sum,row)=>sum+Number(row[3])-Number(row[4]),0);
  assert.equal(difference,200);
  const bank = ledger.find(row=>row[2]==='银行存款'), control = totals.find(row=>row[0]==='银行存款');
  assert.equal(Number(control[2])-Number(bank[4]),200);
  const page=read('finance/index.html');
  assert.equal(page.split('200.00 <small>元</small>').length-1,2);
});
