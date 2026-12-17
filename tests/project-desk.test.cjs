const test = require('node:test');
const assert = require('node:assert/strict');
const {buildBoard,matchesFilter,actionURL} = require('../procurement-services/trade.js');
const clock = new Date('2026-12-17T12:00:00Z');
const verified = '2026-12-17';
const date = {verified,deadline:'2026-12-18'};
const buyer={id:'old-project',url:'https://example.org/project',buyer:'某采购方',title:'太阳能系统',market:'非洲',country:'肯尼亚',...date};
const supplier={id:'new-catalogue',name:'某制造商',product:'冻干咖啡',market:'南美洲',country:'巴西',url:'https://example.org/coffee',verified};

test('双向大厅按正式原文去重，保留销售入口兼容编号与动态来源信息',()=>{
  const updated={...buyer,id:'live-project',description:'新的公告信息'};
  const rows=buildBoard({opportunities:[buyer],suppliers:[]},{opportunities:[updated],suppliers:[supplier]}, {},clock);
  assert.equal(rows.length,2);
  assert.equal(actionURL(rows[0]),'sell/?opportunity=old-project');
  assert.equal(rows[0].description,'新的公告信息');
  assert.equal(actionURL(rows[1]),'buy/?supplier=new-catalogue');
  assert.equal(rows[1].industry,'食品与农产');
  assert.ok(matchesFilter(rows[1],{query:'巴西 咖啡',direction:'buy',sector:'食品与农产'}));
  assert.equal(matchesFilter(rows[1],{direction:'sell'}),false);
});

test('双向检索保留无到期日的原厂目录，剔除已到期供货机会和非 HTTPS 来源',()=>{
  const closed={...supplier,url:'https://example.org/offer',deadline:'2026-12-17',deadlineAt:'2026-12-17T01:00:00Z'};
  const rows=buildBoard({opportunities:[],suppliers:[{...supplier,url:'javascript:1'}]},{suppliers:[supplier,closed]},{},clock);
  assert.deepEqual(rows.map(r=>r.id),['new-catalogue']);
});
