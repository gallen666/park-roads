import {createProfile,adminMatching,maintainAndMatch} from './profiles.mjs';
const origins = new Set(['https://openflowone.hk','https://www.openflowone.hk']);
const statuses = ['new','active','closed'];
const encoder = new TextEncoder();

function json(data, status=200, origin) {
  const headers = {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin'};
  if (origins.has(origin)) Object.assign(headers, {'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'Content-Type','Access-Control-Allow-Methods':'POST, OPTIONS'});
  return new Response(data === null ? null : JSON.stringify(data), {status,headers});
}
async function readBody(req) {
  if (req.headers.get('content-type')?.split(';')[0].trim() !== 'application/json' || !req.body) return null;
  const reader=req.body.getReader(),parts=[];
  let length=0;
  while (true) {
    const {done,value}=await reader.read();
    if (done) break;
    length+=value.byteLength;
    if (length>18000) {await reader.cancel();return null;}
    parts.push(value);
  }
  try { const input=JSON.parse(await new Blob(parts).text());return input && typeof input==='object' && !Array.isArray(input) ? input : null; } catch {return null;}
}
export function normalize(body) {
  if (!body || body.consent!==true || !['buy','sell'].includes(body.side) || !/^[a-f0-9-]{36}$/i.test(body.key || '')) return null;
  const data={side:body.side};
  for (const [key,max] of Object.entries({company:100,email:254,product:250,market:350,summary:3200})) {
    if (typeof body[key]!=='string') return null;
    const value=body[key].trim();
    if (!value || value.length>max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)) return null;
    data[key]=value;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) return null;
  return data;
}
async function submit(req,env,origin,profile=false) {
  if (!origins.has(origin)) return json({error:'来源不符。'},403);
  if (req.method==='OPTIONS') return json(null,204,origin);
  if (req.method!=='POST') return json({error:'仅接受提交。'},405,origin);
  const limited=await env.INTAKE_LIMIT.limit({key:req.headers.get('CF-Connecting-IP') || 'unknown'});
  if (!limited.success) return json({error:'该网络提交较频繁，请稍后再试。'},429,origin);
  if(profile)return createProfile(req,env,json,readBody,origin);
  const body=await readBody(req), data=normalize(body);
  if (!data) return json({error:'请核对企业、联系邮箱、产品和需求摘要，并确认授权。'},400,origin);
  const fingerprint=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(JSON.stringify(data)))),b=>b.toString(16).padStart(2,'0')).join('');
  const reference='OF-'+(data.side==='buy'?'B':'S')+'-'+crypto.randomUUID().replaceAll('-','').slice(0,16).toUpperCase();
  await env.DB.prepare('INSERT INTO trade_requests(reference,retry_key,fingerprint,side,company,email,product,market,summary) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(retry_key) DO NOTHING')
    .bind(reference,body.key,fingerprint,data.side,data.company,data.email,data.product,data.market,data.summary).run();
  const saved=await env.DB.prepare('SELECT reference,fingerprint FROM trade_requests WHERE retry_key=?').bind(body.key).first();
  if (!saved || saved.fingerprint!==fingerprint) return json({error:'请求已变化，请重新确认。'},409,origin);
  return json({reference:saved.reference},200,origin);
}
async function admin(req,env,url) {
  const provided=req.headers.get('Authorization');
  if (!env.TRADE_TEAM_KEY || !provided || provided!=='Bearer '+env.TRADE_TEAM_KEY) return json({error:'需要经营工作台身份。'},401);
  if(url.pathname==='/team/requests' && req.method==='GET') {
    const cursor=url.searchParams.get('before');
    if(cursor!==null && !/^[1-9]\d{0,14}$/.test(cursor)) return json({error:'无效分页位置。'},400);
    const rows=await env.DB.prepare('SELECT id,reference,side,company,email,product,market,summary,status,revision,created,updated FROM trade_requests WHERE id < ? ORDER BY id DESC LIMIT 51').bind(cursor===null?Number.MAX_SAFE_INTEGER:Number(cursor)).all();
    const items=rows.results.slice(0,50);
    return json({items,next:rows.results.length>50?items.at(-1).id:null});
  }
  const match=url.pathname.match(/^\/team\/requests\/(OF-[BS]-[A-F0-9]{16})$/);
  if (match && req.method==='PATCH') {
    const body=await readBody(req);
    if (!body || !statuses.includes(body.status) || !Number.isSafeInteger(body.revision)||body.revision<1) return json({error:'状态或版本无效。'},400);
    const row=await env.DB.prepare("UPDATE trade_requests SET status=?,revision=revision+1,updated=strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE reference=? AND revision=? RETURNING reference,status,revision").bind(body.status,match[1],body.revision).first();
    return row?json(row):json({error:'记录已更新，请刷新。'},409);
  }
  return adminMatching(req,env,url,json,readBody);
}
export default {
  async fetch(req,env) {
    const url=new URL(req.url), origin=req.headers.get('Origin');
    try {
      if (url.pathname==='/v1/profiles') return await submit(req,env,origin,true);
      if (url.pathname==='/v1/requests') return await submit(req,env,origin);
      if (url.pathname.startsWith('/team/')) return await admin(req,env,url);
      return json({error:'无此接口。'},404);
    } catch {return json({error:'暂时无法受理，请稍后重试。'},503,origin);}
  },
  async scheduled(event,env) { await maintainAndMatch(env,event); }
};
