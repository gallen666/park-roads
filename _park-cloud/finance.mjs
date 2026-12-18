import {ApiError, digest, hex, invalid, readBody} from './common.mjs';
import {allow, session} from './auth.mjs';

const valid = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const randomToken = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const expired = () => new ApiError(401, 'finance_expired', '财务授权已失效，请从财务工作台重新登录。');
const codeLifetime = 90_000;
const grantLifetime = 8 * 60 * 60 * 1000;

async function authorize(request, db) {
  const {user, key} = await session(db, request);
  const {challenge} = await readBody(request, 4096);
  if (!valid(challenge)) throw invalid('财务授权请求无效，请重新进入财务工作台。');
  await allow(db, request, 'finance', user.id);
  const code = randomToken();
  const now = Date.now();
  const [, issued] = await db.batch([
    db.prepare('DELETE FROM finance_grants WHERE expires_at<=?').bind(now),
    db.prepare(
      'INSERT INTO finance_grants(code_digest, session_hash, challenge, expires_at) ' +
      'SELECT ?, token_hash, ?, min(expires_at, ?) FROM park_sessions WHERE token_hash=? AND expires_at>?'
    ).bind(await digest(code), challenge, now + codeLifetime, key, now)
  ]);
  if (!issued.meta.changes) throw expired();
  return {code};
}

async function check(db, grant) {
  if (!valid(grant)) throw expired();
  const user = await db.prepare(
    'SELECT a.id, a.username FROM finance_grants f ' +
    'JOIN park_sessions s ON s.token_hash=f.session_hash JOIN park_accounts a ON a.id=s.owner ' +
    'WHERE f.grant_digest=?1 AND f.expires_at>?2 AND s.expires_at>?2'
  ).bind(await digest(grant), Date.now()).first();
  if (!user) throw expired();
  return {user};
}

async function exchange(db, {code, verifier}) {
  if (!valid(code) || !valid(verifier)) throw expired();
  const grant = randomToken();
  const now = Date.now();
  // Checking the proof and consuming the code in the same write prevents two
  // parallel redemptions from creating different grants for the same login.
  const claimed = await db.prepare(
    'UPDATE finance_grants SET grant_digest=?1, expires_at=?2 ' +
    'WHERE code_digest=?3 AND challenge=?4 AND grant_digest IS NULL AND expires_at>?5 ' +
    'AND EXISTS (SELECT 1 FROM park_sessions WHERE token_hash=finance_grants.session_hash AND expires_at>?5)'
  ).bind(await digest(grant), now + grantLifetime, await digest(code), await digest(verifier), now).run();
  if (!claimed.meta.changes) throw expired();
  const {user} = await check(db, grant);
  return {user, grant};
}

export async function financeRoute(request, db, path) {
  if (path === '/v1/finance/authorize') return authorize(request, db);
  // Browser clients only receive the short-lived code. The finance service
  // exchanges it and verifies the resulting grant from its own backend.
  if (request.headers.has('Origin')) throw new ApiError(403, 'origin_denied', '请通过财务工作台继续。');
  const body = await readBody(request, 4096);
  if (path === '/v1/finance/exchange') return exchange(db, body);
  if (path === '/v1/finance/check') return check(db, body.grant);
  throw new ApiError(404, 'not_found', '接口不存在。');
}
