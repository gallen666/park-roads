const test = require('node:test');
const assert = require('node:assert/strict');
const {translateFeed} = require('../procurement-services/markets/international.js');

const updated='2027-02-04T02:00:00Z';
const clock=Date.parse(updated)+1000;
const row={id:'een-bo',reference:'BO1',title:'Precision parts',description:'CNC machining for industrial parts.',keywords:['CNC'],country:'Ukraine',source:'EEN Business Offer',side:'supply',verifiedAt:updated,deadline:'2027-11-01',url:'https://een.ec.europa.eu/partnering-opportunities/precision-parts'};

test('公开端按业务方向显示供需；企业输入无需离开浏览器即可搜索公开来源',()=>{
  const demand={...row,side:'demand',source:'EEN Business Request',id:'een-br',reference:'BR1',country:'Slovenia'};
  const result=translateFeed({updated,records:[row,demand]},clock);
  assert.equal(result.suppliers.length,1);
  assert.equal(result.suppliers[0].country,'乌克兰');
  assert.equal(result.opportunities.length,1);
  assert.equal(result.opportunities[0].market,'欧洲');
  assert.equal(result.opportunities[0].channel,'commercial');
});

test('未识别出处、错误方向、过期记录和失效快照退出公开推荐',()=>{
  const invalid=[{...row,side:'demand'},{...row,source:'unknown'},{...row,url:'https://example.org/partnering-opportunities/a'},{...row,deadline:'2027-01-01'},{...row,deadlineAt:'2027-02-04T01:59:00Z'},{...row,verifiedAt:'2027-01-01'}];
  assert.deepEqual(translateFeed({updated,records:invalid},clock).suppliers,[]);
  assert.equal(translateFeed({updated,records:[row]},clock+3*86400000),null);
});
