import {countryNames} from './country-names.mjs';
const DAY = 86400000;
const MAX_AGE = 72 * 3600000;
const world = new Set(['','全球','不限','不限市场','世界','世界各地','all','global','worldwide','all countries','all markets','world','international','any']);
const stop = new Set(('产品 商品 供应 设备 机械 产品设备 零件 零部件 部件 机加工 加工 原材料 材料 采购 服务 食品 包装 工业 金属 配件 通用 制造 生产 贸易 技术 出口 进口 machine machines machinery equipment product products component components parts service services manufacturing industrial metal supplier supply tools international precision packaging food production engineering materials europe china technology commercial machine cnc oem odm').split(' '));
const normal = value => String(value ?? '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ');
const split = value => String(value??'').split(/[,，、;；|/\n]+/).map(normal).filter(Boolean);
const regions = {
  '欧洲 europe': 'AL AD AT BY BE BA BG HR CY CZ DK EE FI FR DE GR HU IS IE IT XK LV LI LT LU MT MD MC ME NL MK NO PL PT RO SM RS SK SI ES SE CH TR UA GB VA',
  '欧盟 eu european_union':'AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE',
  '亚洲 asia':'AF AM AZ BH BD BT BN KH CN GE HK IN ID IR IQ IL JP JO KZ KW KG LA LB MO MY MV MN MM NP KP OM PK PS PH QA SA SG KR LK SY TW TJ TH TL TM AE UZ VN YE',
  '东南亚 southeast_asia':'BN KH ID LA MY MM PH SG TH TL VN',
  '北美 北美洲 north_america':'US MX CA',
  '南美 南美洲 south_america':'AR BO BR CL CO EC GY PY PE SR UY VE',
  '非洲 africa':'DZ AO BJ BW BF BI CV CM CF TD KM CG CD DJ EG GQ ER SZ ET GA GM GH GN GW CI KE LS LR LY MG MW ML MR MU MA MZ NA NE NG RW ST SN SC SL SO ZA SS SD TZ TG TN UG ZM ZW',
  '大洋洲 oceania':'AU NZ FJ KI MH FM NR PW PG WS SB TO TV VU',
  '中东 middle_east':'BH EG IR IQ IL JO KW LB OM PS QA SA SY TR AE YE'
};
const countryIds = new Map([['uk','GB'],['usa','US'],['united states of america','US'],['prc','CN'],['中国大陆','CN'],['mainland china','CN'],['中国香港','HK'],['香港','HK'],['hong kong','HK'],['macau','MO'],['macao','MO'],['中国澳门','MO'],['香港特别行政区','HK'],['turkey','TR'],['republic of korea','KR'],['czech republic','CZ']]);
for(const line of countryNames.split('\n')) {
  const [code,zh,en]=line.split('|');
  for(const name of [code,zh,en]) countryIds.set(normal(name),code);
}
const regionIds=new Map();
for(const [names,codes] of Object.entries(regions)) for(const name of names.split(' ')) regionIds.set(name.replaceAll('_',' '),new Set(codes.split(' ')));
function geography(choices, actual) {
  const markets = Array.isArray(choices) ? choices.flatMap(split) : split(choices);
  if (!markets.length || markets.some(name=>world.has(name))) return true;
  const name=normal(actual),code=countryIds.get(name);
  return !!name && markets.some(target=>target===name || (code && (countryIds.get(target)===code || regionIds.get(target)?.has(code))));
}
const officialSites = new Map([
  ['EEN Business Request',['een.ec.europa.eu','/partnering-opportunities/']],
  ['EEN Business Offer',['een.ec.europa.eu','/partnering-opportunities/']],
  ['HK GLD e-Tender Box',['pcms2.gld.gov.hk','/iprod/']],
  ['CanadaBuys',['canadabuys.canada.ca','/en/tender-opportunities/tender-notice/']],
  ['UK Find a Tender',['www.find-tender.service.gov.uk','/Notice/']]
]);
function officialURL(record) {
  const endpoint=officialSites.get(record.source);
  if(!endpoint) return false;
  let link;
  try { link=new URL(record.url); } catch { return false; }
  return link.protocol==='https:' && !link.username && !link.password && !link.port &&
    link.hostname===endpoint[0] && link.pathname.startsWith(endpoint[1]);
}
const synonyms = [
 ['彩涂镀锌钢卷','预涂镀锌钢卷','彩钢卷','ppgi','pre-painted galvanized steel coil','prepainted galvanized steel coil','pre painted galvanised steel coil'],
 ['真空包装机','真空包装设备','vacuum packaging machine','vacuum packing machine','vacuum packer','vacuum packaging equipment'],
 ['数控机加工件','精密机加工件','cnc 精密机加工件','cnc加工件','cnc machined parts','cnc machining','cnc precision machining','precision machined components'],
 ['工业轴承','滚珠轴承','深沟球轴承','ball bearing','ball bearings','deep groove ball bearing'],
 ['商用冷库','冷库安装','壁装冷库','cold room','cold storage room'],
 ['丁腈手套','nitrile gloves','nitrile glove'],['办公椅','office chairs','office chair'],['水表','water meter','water meters'],
 ['纸袋','paper bags','paper bag'],['纸巾','tissue paper','paper tissues'],['焙炒咖啡','roasted coffee','coffee beans','咖啡豆']
];
function useful(term) {
  if(!term || stop.has(term)) return false;
  if(term==='ppgi')return true;
  if(/[\u3400-\u9fff]/.test(term)) return term.length>=2;
  return term.length>=4 && (term.includes(' ')||term.length>=5||/\d/.test(term));
}
function contains(haystack, term) {
  if(!useful(term))return false;
  if(/[\u3400-\u9fff]/.test(term)) return haystack.includes(term);
  const words=normal(haystack).replace(/[^\p{L}\p{N}]+/gu,' ');
  return (' '+words+' ').includes(' '+term.replace(/[^\p{L}\p{N}]+/gu,' ')+' ');
}
function activeUntil(record,aggregateUpdated,now) {
  const verified=Date.parse(record.verifiedAt||'');
  if(!Number.isFinite(verified)||verified>now+300000) return null;
  let expiration=Math.min(verified+MAX_AGE,aggregateUpdated+MAX_AGE);
  if(record.deadlineAt || record.deadline) {
    const endOfDay=record.source==='CanadaBuys'?0:DAY;
    const bound=record.deadlineAt ? Date.parse(record.deadlineAt) : (/^\d{4}-\d\d-\d\d$/.test(record.deadline)? Date.parse(record.deadline+'T00:00:00Z')+endOfDay:NaN);
    if(!Number.isFinite(bound)) return null;
    expiration=Math.min(expiration,bound);
  }
  return expiration>now?new Date(expiration).toISOString():null;
}
export function prepareFeed(feed,now=Date.now()) {
  const updated=Date.parse(feed?.updated||'');
  if (!Number.isFinite(updated)||updated>now+300000||updated+MAX_AGE<=now||!Array.isArray(feed?.records)||!Array.isArray(feed.sources)||!feed.sources.length) throw new Error('来源格式或更新时间无效。');
  const confirmed=new Set(feed.sources.filter(s=>['ok','success','partial'].includes(s.status)).map(s=>s.source));
  if(!confirmed.size) throw new Error('来源暂未成功更新。');
  const records=[], seen=new Set();
  for (const item of feed.records) {
    if (!item||!confirmed.has(item.source)||!['demand','supply'].includes(item.side)||!item.id||!item.country||!item.title||!item.url||!item.description||!item.source)continue;
    if(!officialURL(item) || seen.has(item.id))continue;
    if((item.source==='EEN Business Offer')!==(item.side==='supply'))continue;
    const expiresAt=activeUntil(item,updated,now);
    if(!expiresAt)continue;
    seen.add(item.id);
    const keys=Array.isArray(item.keywords)?item.keywords.map(normal).filter(useful):[];
    records.push({...item,keys,expiresAt,evidence:normal(item.title+' '+(item.reviewedTitleZh||'')+' '+item.description+' '+keys.join(' • '))});
  }
  return {records,asOf:new Date(updated).toISOString(),partial:feed.sources.some(s=>s.status!=='ok'&&s.status!=='success')};
}
export function matchProfile(profile, records) {
  const matches=[];
  for(const r of records) {
    const sell=r.side==='demand', direction=sell?'sell':'buy';
    const products=split(sell?profile.sells:profile.buys), markets=sell?profile.sellMarkets:profile.buyMarkets;
    if(!products.length || !geography(markets,r.country) || !geography(r.targetCountries,profile.homeCountry) || !geography(r.targetRegion,profile.homeCountry))continue;
    const hits=new Set(), translatedHits=new Set();
    const translatedTitle=normal(r.titleZh);
    for(const product of products) {
      if (contains(r.evidence,product)) hits.add(product);
      if(translatedTitle && contains(translatedTitle,product))translatedHits.add(product);
      for(const key of r.keys) if(contains(product,key))hits.add(key);
      for(const group of synonyms) if(group.some(s=>contains(product,s))&&group.some(s=>contains(r.evidence,s))) hits.add(group[0]);
    }
    if(!hits.size && !translatedHits.size) continue;
    const translationOnly=!hits.size;
    const labels=[...new Set([...hits,...translatedHits])].slice(0,4);
    const score=Math.min(99,80+(labels.length>1?4:0)+(labels.some(hit=>contains(normal(r.title),hit))?8:0)+(markets && !world.has(normal(markets))?3:0));
    const reasons=[sell?'对方发布了采购或合作需求，方向与企业可售产品一致。':'对方发布了供货或制造能力，方向与企业采购需求一致。','产品依据：'+labels.join('、'),'发布方市场：'+r.country+(markets?'；档案范围：'+markets:'；企业未限定市场。')];
    if(translationOnly)reasons.push('仅由标题的机器翻译命中，请对照官方原文复核产品含义。');
    const checks=sell?['核对买方身份、技术规格、数量、准入、截止时间及收款条件。']:['索取型号、样品、书面报价，核实产能、交期、运费、税费及付款条件。'];
    const terms=sell?profile.sellTerms:profile.buyTerms;
    if(terms) checks.push('企业条件待逐项核实：'+terms);
    matches.push({opportunity:r.id,reference:r.reference||r.id,direction,title:r.title,...(r.reviewedTitleZh?{reviewedTitleZh:r.reviewedTitleZh}:{}),...(r.titleZh?{titleZh:r.titleZh}:{}),country:r.country,source:r.source,url:r.url,description:r.description,deadline:r.deadline||'',score,reasons,checks,checkedAt:r.verifiedAt,expiresAt:r.expiresAt});
  }
  return matches.sort((a,b)=>b.score-a.score || a.opportunity.localeCompare(b.opportunity));
}
