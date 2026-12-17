const {test} = require('node:test');
const assert = require('node:assert/strict');
const {opportunities, sources, suppliers} = require('../procurement-services/markets/data.js');

test('项目有唯一编号、核验日期、原文和有含义的期限', () => {
  assert.equal(new Set(opportunities.map(item => item.id)).size, opportunities.length);
  assert.equal(new Set(opportunities.map(item => item.url)).size, opportunities.length);
  for (const item of opportunities) {
    assert.equal(new URL(item.url).protocol, 'https:');
    assert.ok(item.title && item.buyer && item.market && item.country && item.sector && item.description);
    assert.match(item.verified, /^\d{4}-\d\d-\d\d$/);
    assert.match(item.deadline, /^\d{4}-\d\d-\d\d$/);
    assert.ok(item.deadline >= item.verified);
    assert.ok(item.keywords.some(k => /[\u4e00-\u9fff]/.test(k)));
    assert.ok(['public','multilateral','commercial'].includes(item.channel));
    assert.ok(item.deadlineLabel);
    if (item.deadlineAt) assert.ok(item.deadlineAt.startsWith(item.deadline) && !Number.isNaN(Date.parse(item.deadlineAt)));
    if (item.channel === 'commercial') assert.equal(item.deadlineLabel, '合作信息有效至');
  }
});

test('买卖资源与实例明确区分，并覆盖企业合作、公共采购和国际组织', () => {
  assert.deepEqual(new Set(opportunities.map(item => item.channel)), new Set(['commercial','public','multilateral']));
  for (const kind of ['buy','sell']) {
    const records = sources.filter(s => s.kind === kind);
    assert.ok(new Set(records.map(s => s.market)).size >= 3);
    for (const s of records) assert.ok(s.name && s.type && s.description && s.url.startsWith('https://'));
  }
});

test('具名供方以独立原厂产品页为证，支持同规格多地区比对，价格与资格待询', () => {
  assert.equal(new Set(suppliers.map(s => s.id)).size, suppliers.length);
  assert.equal(new Set(suppliers.map(s => s.url)).size, suppliers.length);
  assert.ok(new Set(suppliers.map(s => s.market)).size >= 3);
  const equivalents = suppliers.filter(s => s.keywords.includes('6205'));
  assert.ok(new Set(equivalents.map(s => new URL(s.url).hostname)).size >= 2);
  assert.ok(suppliers.some(s => s.keywords.includes('茶叶') || s.keywords.includes('速溶咖啡')));
  for (const s of suppliers) {
    assert.ok(s.id && s.name && s.product && s.country && s.market);
    assert.equal(new URL(s.url).protocol, 'https:');
    assert.match(s.verified, /^\d{4}-\d\d-\d\d$/);
    assert.ok(Array.isArray(s.keywords) && s.keywords.length > 0);
    assert.match(s.description, /未询价/);
    assert.match(s.description, /资格待核/);
    assert.equal(Object.hasOwn(s, 'price'), false);
  }
});
