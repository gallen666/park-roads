import {ApiError, invalid, unauthorized, readBody, hex, fromHex, digest} from './common.mjs';

const week = 7 * 24 * 3600 * 1000;
const limits = {
  register: {ip:12, minutes:60},
  login: {ip:90, account:12, minutes:15},
  delete: {ip:30, account:6, minutes:15}
};
const denied = () => new ApiError(401, 'invalid_credentials', '账号或密码不正确。');
const fieldPassword = password => typeof password === 'string' && password.length >= 12 && password.length <= 128;
function credentials(body) {
  const username = typeof body.username === 'string' ? body.username.normalize('NFKC').trim() : '';
  if (!/^[\p{L}\p{N}._@+\-]{3,64}$/u.test(username) || !fieldPassword(body.password))
    throw invalid('用户名需为 3 至 64 个字符，密码需为 12 至 128 个字符。');
  return {username, login:username.toLowerCase(), password:body.password};
}
async function passwordHash(password, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({name:'PBKDF2', hash:'SHA-512', salt:fromHex(salt), iterations:100000}, key, 256);
  return hex(bits);
}
function matches(left, right) {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
}
async function allow(db, request, kind, login) {
  const now = Date.now(), {ip, account, minutes} = limits[kind];
  // CF-Connecting-IP is provided by the edge; do not use forwarded client-supplied addresses.
  const addr = request.headers.get('CF-Connecting-IP') || 'local';
  const buckets = [[kind + '/ip/' + addr, ip]];
  if (account) buckets.push([kind + '/account-ip/' + login + '/' + addr, account]);
  const writes = [];
  for (const [key, maximum] of buckets) {
    const id = await digest(key);
    writes.push(db.prepare(
      'INSERT INTO park_auth_limits(bucket,used,expires_at) VALUES(?1,1,?2) ' +
      'ON CONFLICT(bucket) DO UPDATE SET ' +
      'used=CASE WHEN expires_at<=?3 THEN 1 ELSE used+1 END, ' +
      'expires_at=CASE WHEN expires_at<=?3 THEN excluded.expires_at ELSE expires_at END ' +
      'WHERE used<?4 OR expires_at<=?3'
    ).bind(id, now+minutes*60000, now, maximum));
  }
  const result = await db.batch([
    ...writes, db.prepare('DELETE FROM park_auth_limits WHERE expires_at<=?').bind(now),
    db.prepare('DELETE FROM park_sessions WHERE expires_at<=?').bind(now)
  ]);
  if (result.slice(0,writes.length).some(row => !row.meta.changes))
    throw new ApiError(429, 'rate_limited', '尝试次数较多，请稍后再试。');
}
export async function session(db, request) {
  const auth = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get('Authorization') || '');
  if (!auth) throw unauthorized();
  const key = await digest(auth[1]);
  const user = await db.prepare(
    'SELECT a.id,a.username FROM park_sessions AS s JOIN park_accounts AS a ON a.id=s.owner ' +
    'WHERE s.token_hash=? AND s.expires_at>?'
  ).bind(key, Date.now()).first();
  if (!user) throw unauthorized();
  return {user, key};
}
export async function authenticate(db, request, registering) {
  const {username, login, password} = credentials(await readBody(request, 4096));
  await allow(db, request, registering?'register':'login', login);
  const token = hex(crypto.getRandomValues(new Uint8Array(32))), key = await digest(token);
  const now = Date.now(), expires = now + week;
  let user;
  if (registering) {
    user = {id:crypto.randomUUID(), username};
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    const verifier = await passwordHash(password, salt);
    const [insert] = await db.batch([
      db.prepare('INSERT INTO park_accounts(id,login,username,salt,verifier,created_at) VALUES(?,?,?,?,?,?) '+
        'ON CONFLICT(login) DO NOTHING').bind(user.id,login,username,salt,verifier,now),
      db.prepare('INSERT INTO park_sessions(token_hash,owner,expires_at) SELECT ?,id,? FROM park_accounts WHERE id=?')
        .bind(key,expires,user.id)
    ]);
    if (!insert.meta.changes) throw new ApiError(409, 'account_exists', '这个用户名已被使用，请登录或更换用户名。');
  } else {
    const row = await db.prepare('SELECT id,username,salt,verifier FROM park_accounts WHERE login=?').bind(login).first();
    const hash = await passwordHash(password, row?.salt || '693c679b7c0d2a4bf4a9d12f46d31c10');
    if (!row || !matches(hash,row.verifier)) throw denied();
    user = {id:row.id, username:row.username};
    await db.prepare('INSERT INTO park_sessions(token_hash,owner,expires_at) VALUES(?,?,?)').bind(key,user.id,expires).run();
  }
  return {user,token,expiresAt:new Date(expires).toISOString()};
}
export async function deleteAccount(db, request, user) {
  const {password} = await readBody(request,4096);
  if (!fieldPassword(password)) throw denied();
  await allow(db,request,'delete',user.id);
  const row = await db.prepare('SELECT salt,verifier FROM park_accounts WHERE id=?').bind(user.id).first();
  if (!row || !matches(await passwordHash(password,row.salt),row.verifier)) throw denied();
  await db.prepare('DELETE FROM park_accounts WHERE id=?').bind(user.id).run();
  return {ok:true};
}
