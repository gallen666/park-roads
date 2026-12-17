(() => {
  'use strict';

  const feedUrl = 'https://raw.githubusercontent.com/gallen666/park-roads/of-international-trade/feed.json';
  const day = 86400000;
  const regions = {
    '欧洲':'AL AD AM AT AZ BE BA BG HR CY CZ DK EE FI FR GE DE GR HU IS IE IT LV LI LT LU MT MD MC ME NL MK NO PL PT RO RS SK SI ES SE CH TR UA GB',
    '亚洲':'BH BD BT BN KH CN HK IN ID IL JP JO KZ KW KG LA LB MO MY MN NP OM PK PS PH QA SA SG KR LK TW TJ TH TM AE UZ VN',
    '非洲':'DZ AO BJ BW BF BI CM CV CF TD KM CG CD CI DJ EG GQ ER SZ ET GA GM GH GN GW KE LS LR LY MG MW ML MR MU MA MZ NA NE NG RW ST SN SC SL SO ZA SS SD TZ TG TN UG ZM ZW',
    '北美洲':'AG BS BB BZ CA CR CU DM DO SV GD GT HT HN JM MX NI PA KN LC VC TT US',
    '南美洲':'AR BO BR CL CO EC GY PY PE SR UY VE', '大洋洲':'AU FJ NZ PG WS SB TO VU'
  };
  const countries = new Map();
  const en = new Intl.DisplayNames(['en'],{type:'region'});
  const zh = new Intl.DisplayNames(['zh-CN'],{type:'region'});
  for (const [region,list] of Object.entries(regions)) {
    for (const code of list.split(' ')) countries.set(en.of(code), {country:zh.of(code),market:region});
  }
  countries.set('Hong Kong',{country:'中国香港',market:'亚洲'});
  const routes = {
    'EEN Business Request':['een.ec.europa.eu','/partnering-opportunities/','demand'],
    'EEN Business Offer':['een.ec.europa.eu','/partnering-opportunities/','supply'],
    'HK GLD e-Tender Box':['pcms2.gld.gov.hk','/iprod/','demand'],
    'CanadaBuys':['canadabuys.canada.ca','/en/tender-opportunities/tender-notice/','demand']
  };

  function translateFeed(feed,now=Date.now()) {
    const fresh = value => {
      const age = now-Date.parse(value);
      return Number.isFinite(age) && age >= -300000 && age <= 2*day;
    };
    if (!fresh(feed?.updated) || !Array.isArray(feed.records) || feed.records.length>5000) return null;
    const opportunities=[],suppliers=[];
    for (const row of feed.records) {
      const route = Object.hasOwn(routes,row?.source) && routes[row.source];
      if (!route || route[2]!==row.side || !fresh(row.verifiedAt)) continue;
      if (![row.id,row.title,row.description,row.country,row.reference].every(v=>typeof v==='string' && v.trim())) continue;
      if (!/^\d{4}-\d\d-\d\d$/.test(row.deadline) || row.deadline<new Date(now).toISOString().slice(0,10)) continue;
      if (row.deadlineAt && !(Date.parse(row.deadlineAt)>now)) continue;
      let url;
      try { url=new URL(row.url); } catch { continue; }
      if (url.protocol!=='https:' || url.host!==route[0] || !url.pathname.startsWith(route[1]) || url.username || url.password) continue;
      const geography=countries.get(row.country)||{country:row.country,market:'其他市场'};
      const keywords=Array.isArray(row.keywords)?row.keywords.filter(s=>typeof s==='string'):[];
      const translated = row.reviewedTitleZh || row.titleZh;
      const title = typeof translated==='string' && translated.trim()
        ? (row.reviewedTitleZh ? translated : '［机译］'+translated) : row.title;
      keywords.push(row.title);
      const details={...geography,id:row.id,url:row.url,description:row.description,keywords,verified:row.verifiedAt.slice(0,10),deadline:row.deadline};
      const een=route[0]==='een.ec.europa.eu';
      const party=typeof row.party==='string' && row.party ? row.party : row.source+' · '+row.reference;
      if (row.side==='supply') {
        suppliers.push({...details,name:party,product:title});
      } else {
        opportunities.push({...details,title,buyer:party,channel:een?'commercial':'public',sector:row.source,deadlineAt:row.deadlineAt,deadlineLabel:een?'合作信息有效至':'原载递交截止'});
      }
    }
    return {updated:feed.updated,opportunities,suppliers};
  }

  if (typeof module!=='undefined' && module.exports) module.exports={translateFeed};
  if (typeof document==='undefined') return;
  async function refresh() {
    try {
      const response=await fetch(feedUrl,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(9000)});
      if (!response.ok) return;
      const next=translateFeed(await response.json());
      if (!next) return;
      window.OpenFlowInternational=next;
      document.dispatchEvent(new Event('trade:markets-updated'));
    } catch { /* The checked-in market listings remain available independently. */ }
  }
  refresh();
})();
