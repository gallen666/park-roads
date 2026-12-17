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

test('全球项目和无截止日的厂商档案在官网及私有匹配采用相同来源和截止规则',async()=>{
  const {prepareFeed}=await import('../_trade-service/matching.mjs');
  const catalogue={...row,id:'sun',source:'Morningstar solar controllers',deadline:undefined,evidenceType:'manufacturer_catalogue',url:'https://www.morningstarcorp.com/products/sunlight/',country:'United States'};
  const tender={...row,id:'wb-test',source:'World Bank Project Procurement',side:'demand',country:'Mozambique',url:'https://projects.worldbank.org/en/projects-operations/procurement-detail/OP00487259'};
  const rows=[catalogue,tender,{...catalogue,id:'unsigned',evidenceType:undefined},{...catalogue,id:'wrong',side:'demand'},{...tender,id:'over',displayUntil:'2027-02-04T00:00:00Z'}];
  const f={updated,records:rows,sources:[{source:catalogue.source,status:'ok'},{source:tender.source,status:'ok'}]};
  const publicRows=translateFeed(f,clock);
  assert.deepEqual(publicRows.opportunities.map(x=>x.channel),['multilateral']);
  assert.deepEqual(publicRows.suppliers.map(x=>[x.id,x.evidenceKind]),[['sun','catalogue']]);
  assert.deepEqual(prepareFeed(f,clock).records.map(x=>x.id).sort(),['sun','wb-test']);
});

test('以已发布的提交读取同一快照，版本接口受限时仍可使用公开分支',async()=>{
  const {readInternational}=require('../procurement-services/markets/publishers.js');
  const sha='a'.repeat(40),current={records:[],sources:[],updated:'now'};
  const urls=[];
  const feed=await readInternational(async url=>{
    urls.push(url);
    if(url.includes('/git/ref/'))return {object:{sha}};
    assert.ok(url.endsWith('/'+sha+'/feed.json'));return current;
  });
  assert.equal(feed,current); assert.equal(urls.length,2);
  assert.equal(await readInternational(async url=>{
    if(url.includes('/git/ref/'))throw Error('rate limited');
    assert.ok(url.endsWith('/of-international-trade/feed.json'));return current;
  }),current);
});
