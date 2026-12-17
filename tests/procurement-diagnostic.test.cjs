const { test } = require('node:test');
const assert = require('node:assert/strict');
const { calculate, assess, requestBody } = require('../procurement-services/diagnostic.js');

const complete = { qty: '1000', sale: '120', buy: '88', expenses: '14000', margin: '10' };

test('missing costs remain unknown; explicit zero is a valid input', () => {
  const incomplete = calculate({ ...complete, expenses: '' });
  assert.equal(incomplete.profit, null);
  assert.equal(incomplete.ceiling, null);
  assert.deepEqual(incomplete.totalMissing, ['expenses']);
  const zero = calculate({ ...complete, buy: '0', expenses: '0', margin: '0' });
  assert.equal(zero.profit, 120000);
  assert.equal(zero.ceiling, 120);
});

test('sample profit, ceiling and rounding are computed for the whole quantity', () => {
  const result = calculate(complete);
  assert.equal(result.profit, 18000);
  assert.equal(result.rate, 15);
  assert.equal(result.ceiling, 94);
  assert.equal(calculate({ qty:'3', sale:'100', expenses:'1', margin:'0' }).ceiling, 99.66);
  assert.equal(calculate({ qty:'7', sale:'22.77', expenses:'0', margin:'0' }).ceiling, 22.77);
});

test('cost ceiling can be known before a supplier quotes, and each missing field stays independent', () => {
  const result = calculate({ ...complete, buy: '' });
  assert.equal(result.profit, null);
  assert.equal(result.ceiling, 94);
  assert.deepEqual(result.totalMissing, ['buy']);
  assert.equal(calculate({ ...complete, margin: '' }).profit, 18000);
  assert.equal(calculate({ ...complete, margin: '' }).ceiling, null);
  assert.equal(calculate({ ...complete, qty: '0' }).profit, null);
});

test('expensive or loss-making scenarios trigger cost review', () => {
  const data = { ...complete, expenses: '100000', buyer:'tender', evidence:'ready', supply:'written' };
  assert.ok(calculate(data).profit < 0);
  assert.match(assess(data, calculate(data)).next, /成本条件/);
});

test('a product on its own produces sourcing advice and a sourcing request', () => {
  const data = { product:'水表', market:'', buyer:'', evidence:'pending', supply:'none' };
  const outcome = assess(data, calculate(data));
  assert.match(outcome.next, /寻找匹配采购/);
  assert.ok(outcome.gaps.some(line => line.includes('地区')));
  assert.match(requestBody(data, false), /寻找采购机会/);
  assert.match(requestBody(data, false), /希望协助判断/);
});

test('outgoing drafts only carry product, market, and opportunity, never the internal numbers', () => {
  const data = { ...complete, product:'仪表', buyer:'甲方', market:'香港', sale:'72363', buy:'59781', expenses:'98463' };
  const draft = requestBody(data, true);
  assert.match(draft, /仪表/);
  assert.match(draft, /试用样例/);
  for (const value of [data.sale, data.buy, data.expenses]) assert.equal(draft.includes(value), false);
});

test('being ready still calls for human review', () => {
  const data = { ...complete, product:'仪表', buyer:'甲方', market:'香港', evidence:'ready', supply:'written' };
  assert.match(assess(data, calculate(data)).next, /负责人决定/);
});
