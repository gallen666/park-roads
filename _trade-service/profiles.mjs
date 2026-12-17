import {prepareFeed,matchProfile} from './matching.mjs';

const international='https://raw.githubusercontent.com/gallen666/park-roads/of-international-trade/feed.json';
const unitedKingdom='https://raw.githubusercontent.com/gallen666/park-roads/of-global-notices/feed.json';
const profilePattern=/^OF-P-[A-F0-9]{16}$/;
const isoNow=()=>new Date().toISOString();
const day=86400000;
const fields={company:100,email:254,sells:400,buys:400,sellMarkets:240,buyMarkets:240,sellTerms:480,buyTerms:480,homeCountry:100};
function clean(input,max) {
  if(input===undefined)return '';
  if(typeof input!=='string')return null;
  const value=input.trim();
  return value.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)?null:value;
}
function profileInput(body) {
  if(!body || typeof body!=='object')return null;
  const values={};
  for(const [field,max] of Object.entries(fields)) {
    values[field]=clean(body[field],max);
    if(values[field]===null)return null;
  }
  return values.company && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email) && (values.sells||values.buys) ? values:null;
}
const profileFields='id,reference,company,email,sells,buys,sellMarkets,buyMarkets,sellTerms,buyTerms,homeCountry,active,isDemo,revision,created,updated';
function safeProfile(row) {
  if(!row)return null;
  const {id,...rest}=row;
  return {...rest,active:!!row.active,isDemo:!!row.isDemo};
}
export async function createProfile(req,env,json,readBody,origin,operator=false) {
  const body=await readBody(req), values=profileInput(body);
  if(!values||body.consent!==true||!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(body.key||'')||(!operator&&body.isDemo))return json({error:'请核对企业名称、邮箱、买卖产品及授权。'},400,origin);
  const isDemo=operator && body.isDemo===true ? 1:0;
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([values,isDemo])));
  const fingerprint=[...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,'0')).join('');
  const reference='OF-P-'+crypto.randomUUID().replaceAll('-','').slice(0,16).toUpperCase();
  await env.DB.prepare('INSERT INTO trade_profiles(reference,retry_key,fingerprint,company,email,sells,buys,sellMarkets,buyMarkets,sellTerms,buyTerms,homeCountry,isDemo) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(retry_key) DO NOTHING')
    .bind(reference,body.key,fingerprint,...Object.values(values),isDemo).run();
  const saved=await env.DB.prepare('SELECT reference,fingerprint FROM trade_profiles WHERE retry_key=?').bind(body.key).first();
  if(!saved || saved.fingerprint!==fingerprint)return json({error:'原提交内容已变化，请重新确认。'},409,origin);
  return json({reference:saved.reference},200,origin);
}
const runFields='id AS run,profiles,records,matches,as_of AS asOf,started AS startedAt,completed AS completedAt,status,error';
const lastRun=DB=>DB.prepare('SELECT '+runFields+' FROM match_runs ORDER BY id DESC LIMIT 1').first();
async function getFeed(url,fetcher) {
  const res=await fetcher(url,{redirect:'manual',signal:AbortSignal.timeout(22000),headers:{Accept:'application/json','User-Agent':'OpenFlowOne-Trade-Matching/1.0'}});
  if(res.status!==200)throw new Error('来源不可用。');
  const reader=res.body?.getReader();
  if(!reader)throw new Error('来源返回空响应。');
  const chunks=[];let size=0;
  for(;;) {
    const {value,done}=await reader.read();
    if(done)break;
    size+=value.byteLength;
    if(size>5000000){await reader.cancel();throw new Error('来源内容超出预期。');}
    chunks.push(value);
  }
  return JSON.parse(await new Blob(chunks).text());
}
async function loadRecords(fetcher,now) {
  const [global,uk]=await Promise.allSettled([getFeed(international,fetcher),getFeed(unitedKingdom,fetcher)]);
  if(global.status==='rejected')throw new Error('国际货源与买家数据暂时不可用。');
  const state=prepareFeed(global.value,now);
  const notes=[];
  if(state.partial)notes.push('部分国际来源更新不完整，已按可核实记录匹配。');
  try {
    if(uk.status==='rejected'||!Array.isArray(uk.value.opportunities))throw new Error('unavailable');
    const name='UK Find a Tender',seen=new Set(state.records.map(r=>r.id));
    const batch=prepareFeed({updated:uk.value.updated,sources:[{source:name,status:'ok'}],records:uk.value.opportunities.map(r=>({...r,side:'demand',source:name,verifiedAt:uk.value.updated}))},now);
    state.records.push(...batch.records.filter(r=>!seen.has(r.id)));
  } catch { notes.push('英国采购源暂缺新鲜数据，本轮跳过。'); }
  return {...state,notes};
}
const saveChoices='INSERT INTO match_choices(profile_id,opportunity) SELECT p.id,json_extract(j.value,\'$.opportunity\') FROM json_each(?) j JOIN trade_profiles p ON p.id=json_extract(j.value,\'$.profileId\') AND p.active=1 AND p.revision=json_extract(j.value,\'$.revision\') WHERE 1 ON CONFLICT(profile_id,opportunity) DO NOTHING';
const saveResults=`INSERT INTO matching_results(run_id,choice_id,profile_revision,score,expires_at,detail)
  SELECT ?,c.id,p.revision,json_extract(j.value,'$.detail.score'),json_extract(j.value,'$.detail.expiresAt'),json_extract(j.value,'$.detail')
  FROM json_each(?) j JOIN trade_profiles p ON p.id=json_extract(j.value,'$.profileId')
  JOIN match_choices c ON c.profile_id=p.id AND c.opportunity=json_extract(j.value,'$.opportunity')
  WHERE p.active=1 AND p.revision=json_extract(j.value,'$.revision')`;
async function saveRows(DB,run,rows) {
  if(!rows.length)return;
  const data='['+rows.join(',')+']';
  await DB.batch([DB.prepare(saveChoices).bind(data),DB.prepare(saveResults).bind(run,data)]);
}
export async function runMatches(env,fetcher=(url,options)=>globalThis.fetch(url,options)) {
  const DB=env.DB;
  const started=isoNow();
  const {id:run}=await DB.prepare('INSERT INTO match_runs(started) VALUES (?) RETURNING id').bind(started).first();
  try {
    const state=await loadRecords(fetcher,Date.parse(started));
    let profiles=0,cursor=0,pending=[],bytes=0;
    while(true) {
      const page=await DB.prepare('SELECT '+profileFields+' FROM trade_profiles WHERE active=1 AND id>? ORDER BY id LIMIT 100').bind(cursor).all();
      if(!page.results.length)break;
      for(const p of page.results){
        profiles++;
        for(const detail of matchProfile(p,state.records)){
          const item=JSON.stringify({profileId:p.id,revision:p.revision,opportunity:detail.opportunity,detail});
          if(bytes+item.length*3>150000 && pending.length){await saveRows(DB,run,pending);pending=[];bytes=0;}
          pending.push(item);bytes+=item.length*3;
        }
      }
      cursor=page.results.at(-1).id;
      if(page.results.length<100)break;
    }
    await saveRows(DB,run,pending);
    const row=await DB.prepare(`UPDATE match_runs SET status='success',completed=?,as_of=?,profiles=?,records=?,matches=(SELECT count(*) FROM matching_results WHERE run_id=?),error=? WHERE id=? RETURNING `+runFields)
      .bind(isoNow(),state.asOf,profiles,state.records.length,run,state.notes.join(' ')||null,run).first();
    return row;
  } catch {
    return DB.prepare("UPDATE match_runs SET status='failed',completed=?,error=? WHERE id=? RETURNING "+runFields)
      .bind(isoNow(),'本轮未能完成来源核对与匹配。仍有效的上轮结果暂时保留，请稍后再试。',run).first();
  }
}
function pageCursor(url) {
  const value=url.searchParams.get('before');
  if(value===null)return Number.MAX_SAFE_INTEGER;
  return /^\d{1,16}$/.test(value)&&Number.isSafeInteger(Number(value))&&Number(value)>0?Number(value):null;
}
async function listMatches(DB,url,json,before) {
  const profile=url.searchParams.get('profile')||'';
  if(profile&&!profilePattern.test(profile))return json({error:'无效的企业编号。'},400);
  const view=url.searchParams.get('view')||'current';
  if(!['current','following'].includes(view))return json({error:'无效的查看方式。'},400);
  const rows=view==='following'
    ? await DB.prepare(`SELECT c.id,p.reference AS profile,p.company,c.status,c.revision,coalesce(r.detail,w.detail) AS detail,
        CASE WHEN r.choice_id IS NULL THEN 'review' ELSE 'current' END AS availability,c.id AS cursor
      FROM match_watch w JOIN match_choices c ON c.id=w.choice_id AND c.status='following'
      JOIN trade_profiles p ON p.id=c.profile_id AND p.active=1
      LEFT JOIN matching_results r ON r.choice_id=c.id AND r.run_id=(SELECT max(id) FROM match_runs WHERE status='success')
        AND r.profile_revision=p.revision AND r.expires_at>?
      WHERE (?='' OR p.reference=?) AND c.id<? ORDER BY c.id DESC LIMIT 51`).bind(isoNow(),profile,profile,before).all()
    :await DB.prepare(`SELECT c.id,p.reference AS profile,p.company,c.status,c.revision,r.detail,'current' AS availability,r.score*1000000000000+c.id AS cursor
    FROM matching_results r JOIN match_choices c ON c.id=r.choice_id JOIN trade_profiles p ON p.id=c.profile_id
    WHERE r.run_id=(SELECT max(id) FROM match_runs WHERE status='success') AND p.active=1 AND p.revision=r.profile_revision
    AND r.expires_at>? AND (?='' OR p.reference=?) AND r.score*1000000000000+c.id<?
    ORDER BY r.score DESC,c.id DESC LIMIT 51`).bind(isoNow(),profile,profile,before).all();
  const visible=rows.results.slice(0,50);
  const last=await lastRun(DB);
  return json({items:visible.map(({detail,cursor,...row})=>({...JSON.parse(detail),...row})),next:rows.results.length>50?visible.at(-1).cursor:null,lastRun:last});
}
export async function adminMatching(req,env,url,json,readBody) {
  const path=url.pathname,DB=env.DB;
  const before=pageCursor(url);
  if(before===null)return json({error:'无效分页位置。'},400);
  if(path==='/team/profiles'){
    if(req.method==='POST')return createProfile(req,env,json,readBody,null,true);
    if(req.method==='GET'){
      const rows=await DB.prepare('SELECT '+profileFields+' FROM trade_profiles WHERE id<? ORDER BY id DESC LIMIT 51').bind(before).all();
      const page=rows.results.slice(0,50);
      return json({items:page.map(safeProfile),next:rows.results.length>50?page.at(-1).id:null});
    }
  }
  const profile=path.match(/^\/team\/profiles\/(OF-P-[A-F0-9]{16})$/);
  if(profile&&req.method==='PATCH'){
    const body=await readBody(req), values=profileInput(body);
    if(!values||typeof body.active!=='boolean'||!Number.isSafeInteger(body.revision)||body.revision<1)return json({error:'请核对档案内容和版本。'},400);
    const row=await DB.prepare(`UPDATE trade_profiles SET company=?,email=?,sells=?,buys=?,sellMarkets=?,buyMarkets=?,sellTerms=?,buyTerms=?,homeCountry=?,active=?,revision=revision+1,updated=strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE reference=? AND revision=? RETURNING `+profileFields).bind(...Object.values(values),body.active?1:0,profile[1],body.revision).first();
    return row?json(safeProfile(row)):json({error:'档案已变更，请刷新。'},409);
  }
  if(path==='/team/match-run'&&req.method==='POST'){
    const result=await runMatches(env);
    return json(result,result.status==='success'?200:503);
  }
  if(path==='/team/matches'&&req.method==='GET') return listMatches(DB,url,json,before);
  const match=path.match(/^\/team\/matches\/([1-9]\d{0,14})$/);
  if(match&&req.method==='PATCH'){
    const body=await readBody(req);
    if(!['new','following','dismissed'].includes(body?.status)||!Number.isSafeInteger(body?.revision)||body.revision<1)return json({error:'办理状态或版本无效。'},400);
    const row=await DB.prepare(`UPDATE match_choices SET status=?,revision=revision+1
      WHERE id=? AND revision=? AND (EXISTS(SELECT 1 FROM matching_results r JOIN trade_profiles p ON p.id=match_choices.profile_id WHERE r.choice_id=match_choices.id AND r.run_id=(SELECT max(id) FROM match_runs WHERE status='success') AND p.active=1 AND p.revision=r.profile_revision AND r.expires_at>?)
       OR (status='following' AND ?!='following' AND EXISTS(SELECT 1 FROM match_watch w JOIN trade_profiles p ON p.id=match_choices.profile_id AND p.active=1 WHERE w.choice_id=match_choices.id)))
      RETURNING id,status,revision`).bind(body.status,Number(match[1]),body.revision,isoNow(),body.status).first();
    return row?json(row):json({error:'记录已变化或过期，请刷新。'},409);
  }
  return json({error:'无此接口。'},404);
}
export async function maintainAndMatch(env, event) {
  const DB=env.DB;
  if (event?.cron==='50 3 * * *') {
    const last=await lastRun(DB);
    if(last?.status==='success'&&!last.error&&last.startedAt?.slice(0,10)===isoNow().slice(0,10))return;
  }
  await DB.prepare("DELETE FROM trade_requests WHERE created < strftime('%Y-%m-%dT%H:%M:%SZ','now','-365 days')").run();
  await DB.prepare("DELETE FROM trade_profiles WHERE updated < strftime('%Y-%m-%dT%H:%M:%SZ','now','-365 days')").run();
  await DB.prepare("DELETE FROM match_runs WHERE started<?").bind(new Date(Date.now()-7*day).toISOString()).run();
  await runMatches(env);
}
