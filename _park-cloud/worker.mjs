import {ApiError} from './common.mjs';
import {authenticate, deleteAccount, session} from './auth.mjs';
import {memberRoute} from './members.mjs';
import {listAudit} from './audit.mjs';
import {accountRoute} from './account.mjs';
import {financeRoute} from './finance.mjs';
import {listArchives, readArchive, saveArchive} from './archives.mjs';

const origins = new Set(['https://openflowone.hk','https://www.openflowone.hk']);
function allowedOrigin(origin, env) {
  if (origins.has(origin)) return true;
  return env.ENVIRONMENT === 'development' && /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(origin);
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    const headers = new Headers({
      'Content-Type':'application/json; charset=utf-8',
      'Cache-Control':'private, no-store',
      'X-Content-Type-Options':'nosniff',
      'Referrer-Policy':'no-referrer',
      'Vary':'Origin'
    });
    const reply = (data,status=200) => new Response(JSON.stringify(data),{status,headers});
    if (origin && !allowedOrigin(origin,env)) return reply({code:'origin_denied',error:'访问来源不受支持。'},403);
    if (origin) headers.set('Access-Control-Allow-Origin',origin);
    if (request.method==='OPTIONS') {
      headers.set('Access-Control-Allow-Methods','GET, POST, PUT, DELETE, OPTIONS');
      headers.set('Access-Control-Allow-Headers','Authorization, Content-Type');
      headers.set('Access-Control-Max-Age','600');
      return new Response(null,{status:204,headers});
    }
    try {
      const url = new URL(request.url), route = request.method+' '+url.pathname;
      const db = env.DB;
      if (route==='GET /v1/health') {
        await db.prepare('SELECT id FROM park_accounts LIMIT 1').first();
        return reply({ok:true,version:1});
      }
      if (route==='POST /v1/register' || route==='POST /v1/login') {
        const creating = url.pathname.endsWith('/register');
        return reply(await authenticate(db,request,creating),creating?201:200);
      }
      if(url.pathname.startsWith('/v1/account/'))return reply(await accountRoute(request,db,url.pathname));
      if (request.method === 'POST' && url.pathname.startsWith('/v1/finance/')) {
        return reply(await financeRoute(request, db, url.pathname));
      }
      const {user,key} = await session(db,request);
      const memberResult=await memberRoute(db,user,request,url);
      if(memberResult!==null)return reply(memberResult);
      switch (route) {
        case 'GET /v1/me': return reply({user});
        case 'POST /v1/logout':
          await db.prepare('DELETE FROM park_sessions WHERE token_hash=? AND owner=?').bind(key,user.id).run();
          return reply({ok:true});
        case 'DELETE /v1/account': return reply(await deleteAccount(db,request,user));
        case 'GET /v1/audit': return reply(await listAudit(db,user,url.searchParams));
        case 'GET /v1/archives': return reply(await listArchives(db,user.id,url.searchParams.get('collab')==='1'));
        case 'GET /v1/archive': return reply(await readArchive(db,user.id,url.searchParams));
        case 'PUT /v1/archive': return reply(await saveArchive(db,user,request));
        default: return reply({code:'not_found',error:'接口不存在。'},404);
      }
    } catch (error) {
      if (error instanceof ApiError) return reply({code:error.code,error:error.message},error.status);
      // Do not place credentials, archive contents, or bound SQL in logs and responses.
      return reply({code:'service_unavailable',error:'云端暂时未完成请求，请稍后重试。'},503);
    }
  }
};
