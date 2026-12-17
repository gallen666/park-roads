const test = require('node:test'), assert=require('node:assert/strict');
const pkg=import('../scripts/refresh-trade-notices.mjs');
const now=new Date('2026-12-17T01:28:00Z');
const release={id:'123456-2026',ocid:'ocds-test-1',tag:['tender'],date:'2026-12-15T10:00:00Z',
 buyer:{name:'Public buyer'},tender:{title:'Chemical Dosing Equipment',status:'active',mainProcurementCategory:'goods',description:'<p>One unit</p>',
 classification:{scheme:'CPV',id:'123',description:'Pump units'},tenderPeriod:{endDate:'2026-12-18T16:00:00Z'}}};
test('保留官方详情、源数据、时间与有来源的产品词',async()=>{
 const {normalizeRelease}=await pkg, op=normalizeRelease(release,now);
 assert.equal(op.buyer,'Public buyer');assert.equal(op.url,'https://www.find-tender.service.gov.uk/Notice/123456-2026');
 assert.equal(op.sector,'Pump units');assert.ok(op.keywords.includes('加药设备'));assert.ok(op.keywords.includes('dosing'));
 assert.ok(!op.keywords.includes('水表'));assert.equal(op.verified,'2026-12-17');assert.equal(op.description,'One unit');
});
test('不完整、已截止、取消或缺少时区的公告不发布',async()=>{
 const {normalizeRelease,snapshot}=await pkg;
 for (const endDate of ['', '2026-12-17T01:27:59Z','2026-12-18']) assert.equal(normalizeRelease({...release,tender:{...release.tender,tenderPeriod:{endDate}}},now),null);
 assert.throws(()=>snapshot([release,{...release,id:'123457-2026',date:'2026-12-16',tender:{...release.tender,status:'cancelled'}}],now));
 assert.throws(()=>snapshot([],now));assert.throws(()=>snapshot([{}],now));
});
test('上游异常或异常分页均不输出新快照',async()=>{
 const {collect}=await pkg;
 await assert.rejects(collect(now,async()=>({ok:false,status:503})),/503/);
 await assert.rejects(collect(now,async()=>({ok:true,json:async()=>({unexpected:true})})),/结构/);
 await assert.rejects(collect(now,async()=>({ok:true,json:async()=>({releases:[release],links:{next:'https://example.com/'}})})),/翻页/);
});
test('正常采集按 OCID 折叠同项旧公告',async()=>{
 const {collect}=await pkg;
 const res=await collect(now,async()=>({ok:true,json:async()=>({releases:[release,{...release,id:'100000-2026',date:'2026-12-01'}]})}));
 assert.equal(res.opportunities.length,1);assert.equal(res.opportunities[0].reference,release.id);
});
