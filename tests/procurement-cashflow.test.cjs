const { test } = require('node:test');
const assert = require('node:assert/strict');
const { estimateCashflow } = require('../procurement-services/cashflow.js');
const values = {qty:'5',sale:'10',buy:'7',expenses:'1'};
const terms = {batches:'2',interval:'30',lead:'0',delay:'30'};
test('分批余数分配、末日余额与同日先付后收的峰值', () => {
  const calc = estimateCashflow(values, terms);
  assert.equal(calc.peak, 3600);
  assert.equal(calc.peakDay, 30);
  assert.deepEqual(calc.rows.map(x=>[x.day,x.out,x.incoming,x.close]),[[0,2200,0,-2200],[30,1400,3000,-600],[60,0,2000,1400]]);
  const earlier = estimateCashflow(values,{...terms,delay:'5'});
  assert.equal(earlier.peak,2200);
});
test('未填成本、批数大于数量、负账期均拒绝，零成本可以测算', () => {
  for(const changed of [{buy:''},{expenses:'1.234'},{qty:'0'}]) assert.ok(estimateCashflow({...values,...changed},terms).error);
  for(const changed of [{batches:'6'},{interval:'0'},{delay:'-1'}]) assert.ok(estimateCashflow(values,{...terms,...changed}).error);
  const zero=estimateCashflow({...values,buy:'0',expenses:'0'},{batches:'1',lead:'0',delay:'0'});
  assert.equal(zero.peak,0);
  assert.equal(zero.peakDay,null);
});
