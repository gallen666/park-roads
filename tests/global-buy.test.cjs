const { test } = require('node:test');
const assert = require('node:assert/strict');
const { analyze, draftText, demandLines, checklist } = require('../procurement-services/buy/buy.js');

const request = {product:'轴承',quantity:'1000',unit:'件',currency:'CNY',destination:'中国苏州',specs:'双面密封',markets:'意向市场',budget:'37000',deadline:'2027-05-20'};
const de = {name:'德国方案',quoteCurrency:'EUR',price:'3.6',rate:'7.8',freight:'220',duty:'220',other:'35',moq:'500',arrival:'2027-05-18',terms:'FCA 交付',evidence:'written'};

test('供方追加费用采用报价币种，整批金额只换算一次', () => {
  const r=analyze(request,de);
  assert.equal(r.total,31785);
  assert.equal(r.unitCost,31.785);
  assert.deepEqual(r.missing,[]);
  assert.deepEqual(r.issues,[]);
});

test('第二方案报价更便宜但不满足最低数量、日期、书面证据时标缺口', () => {
  const jp = { ...de,quoteCurrency:'JPY',price:'560',rate:'.05',freight:'35000',duty:'42000',other:'4000',moq:'1500',arrival:'2027-05-21',evidence:'estimate' };
  const result = analyze(request,jp);
  assert.equal(result.total,32050);
  assert.ok(result.issues.includes('采购数量低于起订量'));
  assert.ok(result.issues.includes('晚于期望到货日'));
  assert.ok(result.issues.includes('书面报价待核实'));
});

test('同币汇率固定为1，空费用与明确的零不同，报价不到时仍能整理需求', () => {
  const quote={...de,quoteCurrency:'cny',rate:'91',duty:'0',other:'0'};
  assert.equal(analyze(request,quote).total,3820);
  for(const key of ['price','freight','duty','other']){
    const missing=analyze(request,{...quote,[key]:''});
    assert.equal(missing.total,null);assert.ok(missing.missing.length>0);
  }
  assert.equal(analyze(request,{...de,rate:''}).total,null);
  assert.equal(analyze({...request,quantity:''},de).total,null);
  assert.equal(analyze({...request,unit:''},de).total,null);
  assert.ok(checklist({product:'轴承'},[]).some(s=>s.includes('书面报价')));
});

test('报价和预算可为真零，换算率须正数，不合理量级不能输出', () => {
  assert.equal(analyze({...request,budget:'0'},{...de,price:'0',freight:'0',duty:'0',other:'0'}).total,0);
  assert.ok(analyze({...request,budget:'0'},de).issues.includes('超过采购总预算'));
  for(const rate of ['0','-1','abc']) assert.equal(analyze(request,{...de,rate}).total,null);
  assert.equal(analyze({...request,quantity:'1e35'},de).total,null);
});

test('正式委托摘要与默认邮件不含供方、汇率、总预算或付款条件；示例明确标注',()=>{
  const internal={...de,name:'内部候选XYZ',terms:'内部付款条款Secret',rate:'7.9019'};
  const safe=draftText(request,[internal],false,true);
  const brief = demandLines(request,true).join('\n');
  for(const output of [safe,brief]){
    for(const value of ['37,000',internal.name,internal.terms,internal.rate]) assert.ok(!output.includes(value));
    assert.ok(output.includes('双面密封'));assert.ok(output.includes('演示样例'));
  }
  const allowed = draftText(request,[internal],true,false);
  for(const value of ['37,000',internal.name,internal.terms,internal.rate]) assert.ok(allowed.includes(value));
});

test('产品匹配支持型号片段、英语货源国与独立的地区范围；无匹配仍给目录',()=>{
  const {sourcingOptions}=require('../procurement-services/buy/buy.js');
  const suppliers=[{id:'de',country:'德国',market:'欧洲',product:'深沟球轴承',keywords:['6205','轴承','ball bearing']},{id:'jp',country:'日本',market:'亚洲',product:'精密轴承',keywords:['轴承','6205']}];
  const sources=[{name:'JETRO 日本',market:'亚洲',kind:'buy'},{name:'欧洲供方目录',market:'欧洲',kind:'buy'},{name:'德国公告',market:'欧洲',kind:'sell'}];
  const data={suppliers,sources};
  assert.deepEqual(sourcingOptions({product:'6205-2RS 工业轴承',markets:'德国、日本'},data).candidates.map(x=>x.id),['de','jp']);
  assert.deepEqual(sourcingOptions({product:'6205',markets:'japan'},data).candidates.map(x=>x.id),['jp']);
  assert.deepEqual(sourcingOptions({product:'轴承',markets:'欧洲'},data).candidates.map(x=>x.id),['de']);
  const missing=sourcingOptions({product:'玻璃瓶',markets:'欧洲'},data);
  assert.deepEqual(missing.candidates,[]);assert.deepEqual(missing.directories,[sources[1]]);
});

test('用户主动选择的公开线索可进入委托，其他私人候选默认不随资料发送',()=>{
  const chosen={name:'示例公开企业',country:'德国',url:'https://example.org/product'};
  const selected=demandLines({...request,publicCandidates:[chosen]},false).join('\n');
  assert.ok(selected.includes(chosen.name));assert.ok(selected.includes(chosen.url));
  assert.ok(!demandLines(request,false).join('\n').includes(chosen.name));
});
