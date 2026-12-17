const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const criteria = require('../eco-park/criteria.js');

test('51 项均对应 2017 框架中文评估表的有效行，领域与类型逐组核对', () => {
  const groups = [
    ['management', 'prerequisite', [12, 13, 14, 15, 16, 17]],
    ['management', 'indicator', [19, 20, 21]],
    ['environment', 'prerequisite', [23, 24, 25, 26, 27, 28]],
    ['environment', 'indicator', [30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43]],
    ['social', 'prerequisite', [45, 46]],
    ['social', 'indicator', [48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58]],
    ['economy', 'prerequisite', [60, 61, 62, 63]],
    ['economy', 'indicator', [65, 66, 67, 68, 69]]
  ];
  const declared = groups.flatMap(([domain, kind, rows]) => rows.map(row => ['C' + row, domain, kind]));
  assert.deepEqual(criteria.map(({ id, domain, kind }) => [id, domain, kind]), declared);
  assert.equal(new Set(criteria.map(item => item.name)).size, 51);
  for (const item of criteria) {
    assert.ok(item.criterion && item.evidence, '缺少判断或证据提示 ' + item.id);
  }
});

test('高风险分母、双重条件和阈值边界保留在对应条款', () => {
  const byId = new Map(criteria.map(item => [item.id, item.criterion]));
  const checks = [
    ['C30', /超过 250 人.*至少 40%/],
    ['C31', /合计能耗.*至少 90%/],
    ['C36', /产生的工业废水.*至少 95%.*适用环境标准/],
    ['C37', /产生的工业废水.*至少 50%.*回用/],
    ['C40', /严格低于 50%/],
    ['C41', /露天空地面积.*至少 5%/],
    ['C49', /收到的投诉.*100%.*90 天内受理/],
    ['C54', /安全问题.*100%.*30 天/],
    ['C56', /女性员工总数.*至少 20%/],
    ['C58', /每年至少.*2 次.*至少 80%.*中文附件/],
    ['C66', /园内企业职工.*至少 25%.*直接雇用.*长期合同/],
    ['C67', /逐家.*采购金额.*80%.*企业家数.*全部入驻企业.*25%/],
    ['C68', /管理方自身.*采购总额.*至少 90%/],
    ['C69', /过去 5 年.*可供企业入驻空间.*平均占用率严格高于 50%/]
  ];
  for (const [id, rule] of checks) assert.match(byId.get(id), rule, id);
});

test('独立模块普通浏览器脚本与 CommonJS 共用同一份条目', () => {
  const window = {};
  const source = fs.readFileSync(path.join(__dirname, '../eco-park/criteria.js'), 'utf8');
  vm.runInNewContext(source, { window });
  assert.equal(JSON.stringify(window.EcoCriteria), JSON.stringify(criteria));
});
