// UK Find a Tender publishes Open Contracting Data Standard releases under the Open Government Licence.
import { readFile, writeFile, rename } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const API = 'https://www.find-tender.service.gov.uk/api/1.0/ocdsReleasePackages';
const file = new URL('../procurement-services/markets/feed.js', import.meta.url);
const startMarker = '  const initial = ';
const endMarker = '; // end snapshot';
const cap = 40;
const sinceDays = 14;
const maxPages = 3;
const titles = {
  'chemical dosing equipment':['化学加药设备','加药设备'],
  'metal fabrication machinery':['金属加工机械','金属加工设备'],
  'red cell reagents':['红细胞试剂'],
  'office furniture':['办公家具'],
  'laboratory reagents':['实验室试剂'],
  'medical consumables':['医用耗材'],
  'portable computers':['便携式计算机','笔记本电脑'],
  'refrigeration equipment':['制冷设备'],
  'heat pumps':['热泵'],
  'solar panels':['太阳能板','光伏组件']
};
const stopWords = new Set(('supply supplies supplying provision providing services service equipment goods products contract contracts requirement requirements purchase procurement tender public notice framework delivery installation opportunity construction project works lot lots electronic competition mini portal please including award management organisational integrated systems system multi and with without form from following open tendering process access england scotland wales northern ireland council authority icb board the prj trust all new').split(' '));
function textContent(value) {
  return String(value??'').replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&nbsp;/g,' ').replace(/\s+/g,' ').trim();
}
function keywordList(title, classifications) {
  const labels = classifications.map(c=>textContent(c.description)).filter(Boolean);
  const original = [title,...labels].join(' ').toLowerCase();
  const words = original.match(/[a-z][a-z-]{3,}/g)||[];
  const tokens = words.filter(w=>!stopWords.has(w)).slice(0,30);
  const aliases = Object.entries(titles).filter(([phrase])=>original.includes(phrase)).flatMap(([,zh])=>zh);
  return [...new Set([...aliases,...labels.map(s=>s.toLowerCase()),...tokens])].slice(0,42);
}
export function normalizeRelease(release, now) {
  const r=release||{}, t=r.tender||{};
  const deadlineAt=t.tenderPeriod?.endDate;
  const title=textContent(t.title), buyer=textContent(r.buyer?.name);
  if (!/^\d{6}-\d{4}$/.test(r.id) || !r.ocid || t.status!=='active' || !title || !buyer || !deadlineAt || !/(?:Z|[+-]\d\d:\d\d)$/.test(deadlineAt) || !Number.isFinite(Date.parse(deadlineAt)) || Date.parse(deadlineAt)<=now.getTime()) return null;
  const classifications = [t.classification,...(t.items||[]).flatMap(v=>v.additionalClassifications||[])].filter(c=>c?.scheme==='CPV');
  const sector=textContent(t.classification?.description)||({goods:'货物',services:'服务',works:'工程'}[t.mainProcurementCategory])||'公共采购';
  const desc=textContent(t.description||'');
  return {
    id:'fts-'+r.id,title,buyer,country:'英国',market:'欧洲',channel:'public',sector,
    keywords:keywordList(title,classifications),deadline:deadlineAt.slice(0,10),deadlineAt,deadlineLabel:'原载递交截止',
    verified:now.toISOString().slice(0,10),source:'UK Find a Tender',published:r.date||'',reference:r.id,
    url:'https://www.find-tender.service.gov.uk/Notice/'+r.id,
    dataUrl:API+'/'+r.id,description:desc.length>220?desc.slice(0,219)+'…':desc
  };
}
export function snapshot(releases, now = new Date()) {
  if (!releases.length) throw new Error('英国官方没有返回记录，保留上一次快照。');
  const byCase=new Map();
  for (const r of releases) {
    if (typeof r?.ocid!=='string' || !Array.isArray(r.tag)) throw new Error('英国源记录结构异常，保留上一次快照。');
    const old=byCase.get(r.ocid);
    if (!old || String(r.date)>String(old.date) || (r.date===old.date && String(r.id)>String(old.id))) byCase.set(r.ocid,r);
  }
  const active=[...byCase.values()].map(r=>({op:normalizeRelease(r,now),goods:r.tender?.mainProcurementCategory==='goods'}))
    .filter(x=>x.op).sort((a,b)=>Number(b.goods)-Number(a.goods)||b.op.published.localeCompare(a.op.published)||a.op.id.localeCompare(b.op.id));
  if (!active.length) throw new Error('没有可核对的未来截止公告，保留旧快照并由展示端剔除过期项目。');
  return {updated:now.toISOString(),source:'UK Find a Tender',opportunities:active.slice(0,cap).map(x=>x.op)};
}
export async function collect(now=new Date(), request=fetch) {
  const first=new URL(API);first.searchParams.set('updatedFrom',new Date(now.getTime()-sinceDays*86400000).toISOString().replace(/\.\d{3}Z$/,'Z')); first.searchParams.set('stages','tender');first.searchParams.set('limit','100');
  let next=first.href;
  const records=[], seen=new Set();
  for (let page=0;next && page<maxPages;page++) {
    const url=new URL(next);
    if (url.origin!==first.origin || url.pathname!==first.pathname || seen.has(url.href)) throw new Error('英国官方翻页地址无效。');
    seen.add(url.href);
    const resp=await request(url,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(22000)});
    if (!resp.ok) throw new Error('英国官方返回 '+resp.status+'，保留之前的快照。');
    const data=await resp.json();
    if (!Array.isArray(data.releases)) throw new Error('英国源数据结构异常。');
    records.push(...data.releases);next=data.links?.next||null;
  }
  return snapshot(records,now);
}
export async function saveInline(payload,target=file) {
  const text=await readFile(target,'utf8');
  const start=text.indexOf(startMarker);
  const end=text.indexOf(endMarker,start);
  if(start<0||end<0) throw new Error('找不到快照模板。');
  const data=JSON.stringify(payload,null,2).replace(/</g,'\\u003c');
  const newText=text.slice(0,start)+startMarker+data+text.slice(end);
  const temp=new URL(target.href+'.tmp');
  await writeFile(temp,newText);await rename(temp,target);
}
async function main() {
  const result=await collect();
  const ix=process.argv.indexOf('--json');
  if(ix>=0){if(!process.argv[ix+1])throw new Error('--json 缺少输出位置');await writeFile(process.argv[ix+1],JSON.stringify(result)+'\n');}
  else await saveInline(result);
  console.log(result.source,result.updated,result.opportunities.length+' verified-date notices');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(err=>{console.error(err.message);process.exitCode=1;});
