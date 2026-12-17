const test=require('node:test');
const assert=require('node:assert/strict');
const {shortlist,matchesMarket,keywordsFound,actionPlan,brief,isoDay}=require('../procurement-services/sell/sell.js');
const product={product:'食品包装机',market:'斯洛文尼亚',channel:'commercial',specs:'食品级真空设备',certs:'证书内容测试',delivery:'交货条件测试',capacity:'产能数据测试',payment:'账期条件测试',inquiry:''};
const op={id:'demo-01',title:'寻找食品包装机',market:'欧洲',country:'斯洛文尼亚',channel:'commercial',buyer:'测试采购方',keywords:['包装机','食品包装机','packaging machine'],deadline:'2027-12-02',url:'https://example.org/test'};
test('按地区、国家和渠道筛选，出处链接和截止日均需有效',()=>{
 const ops=[op,{...op,id:'expired',deadline:'2026-12-15'},{...op,id:'other',market:'亚洲',country:'印度'},{...op,id:'wrong-channel',channel:'public'},{...op,id:'no-source',url:'javascript:void(0)'},{...op,id:'deadline-unknown',deadline:null}];
 assert.deepEqual(shortlist(ops,product,'2026-12-17').map(x=>x.op.id),['demo-01']);
 assert.equal(shortlist([op],{...product,market:'欧洲',channel:'all'},'2027-12-02')[0].today,true);
 assert.equal(shortlist([op],{...product,market:'非洲'},'2026-12-17').length,0);
 assert.equal(matchesMarket(op,'拉美、Slovenia'),true);
 assert.equal(matchesMarket(op,'GLOBAL'),true);
});
test('仅证书近似或碰巧位于同一市场，不生成产品匹配',()=>{
 assert.deepEqual(keywordsFound({...op,keywords:['工业传感器','CE']},'牛皮纸袋','CE'),[]);
 assert.ok(keywordsFound(op,'Packaging Machine','').length);
});
test('资料不足和已有商业询盘都能形成下一步',()=>{
 const empty={product:'咖啡',channel:'commercial',market:'',inquiry:''};
 assert.ok(actionPlan(empty).steps.some(v=>v.includes('经销商')));
 assert.ok(actionPlan(empty).gaps.some(v=>v.includes('地区')));
 assert.ok(actionPlan({...product,inquiry:'RFQ-123'}).steps[0].includes('询盘'));
});
test('只把已选公告和获准附带的资料放入需求',()=>{
 const basic=brief({...product,inquiry:'目标酒店有新询盘'},[op],false);
 for (const f of ['certs','delivery','capacity','payment']) assert.ok(!basic.includes(product[f]));
 assert.ok(basic.includes(op.url)); assert.ok(basic.includes('目标酒店有新询盘'));
 const plus=brief(product,[],true); assert.ok(plus.includes(product.certs));assert.ok(!plus.includes(op.url));
});
test('在香港时区跨日判断截止日期',()=>{
 assert.equal(isoDay(new Date('2026-12-16T17:00:00Z')),'2026-12-17');
});
test('有精确时区时按时间退出；两个来源按官方链接去重',()=>{
 const {currentOpportunity,combinedOpportunities}=require('../procurement-services/sell/sell.js');
 const cutoff={...op,deadline:'2026-12-17',deadlineAt:'2026-12-17T12:00:00+03:00'};
 assert.equal(currentOpportunity(cutoff,'2026-12-17',Date.parse('2026-12-17T08:59:59Z')),true);
 assert.equal(currentOpportunity(cutoff,'2026-12-17',Date.parse('2026-12-17T09:00:00Z')),false);
 assert.equal(combinedOpportunities([op],[{...op,id:'also'}]).length,1);
});
test('食品包装耗材与食品包装机械分开匹配',()=>{
 const supplies={...op,title:'纸巾与餐饮包装制造商',sector:'日用耗材',keywords:['食品包装','纸巾']};
 assert.equal(shortlist([supplies],product,'2026-12-17').length,0);
});
