import {ApiError, invalid, readBody, hex, digest} from './common.mjs';
import {allow, fieldPassword, matches, newRecoveryCode, passwordHash, session} from './auth.mjs';

const rejected = () => new ApiError(401,'verification_failed','身份资料校验未通过。');
const changed = () => new ApiError(409,'credentials_changed','账号安全资料已更新，请重新验证。');
async function currentPassword(db,id,password) {
  if (!fieldPassword(password)) throw rejected();
  const row = await db.prepare('SELECT id,salt,verifier,recovery_digest FROM park_accounts WHERE id=?').bind(id).first();
  if (!row || !matches(await passwordHash(password,row.salt),row.verifier)) throw rejected();
  return row;
}

async function replacePassword(db,row,newPassword,proof) {
  if (!fieldPassword(newPassword)) throw invalid('新密码需为 12 至 128 个字符。');
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  const verifier = await passwordHash(newPassword,salt);
  const recoveryCode = newRecoveryCode();
  const proofColumn = proof==='recovery' ? 'recovery_digest' : 'verifier';
  // The new salt identifies this exact credential rotation within the transaction.
  const [updated] = await db.batch([
    db.prepare('UPDATE park_accounts SET salt=?, verifier=?, recovery_digest=? WHERE id=? AND '+proofColumn+'=?')
      .bind(salt,verifier,await digest(recoveryCode),row.id,row[proofColumn]),
    db.prepare('DELETE FROM park_sessions WHERE owner=?1 AND EXISTS (SELECT 1 FROM park_accounts WHERE id=?1 AND salt=?2)')
      .bind(row.id,salt)
  ]);
  if (!updated.meta.changes) throw changed();
  return {ok:true,recoveryCode};
}

export async function accountRoute(request,db,path) {
  if(request.method==='POST' && path==='/v1/account/reset') {
    const body=await readBody(request,4096);
    const login=typeof body.username==='string' ? body.username.normalize('NFKC').trim().toLowerCase() : '';
    const code=typeof body.recoveryCode==='string' ? body.recoveryCode.replace(/[\s-]/g,'').toLowerCase() : '';
    await allow(db,request,'recovery',login);
    if(!login || login.length>128 || !/^[0-9a-f]{48}$/.test(code)) throw rejected();
    const row=await db.prepare('SELECT id,recovery_digest FROM park_accounts WHERE login=? AND recovery_digest=?')
      .bind(login,await digest(code)).first();
    if(!row) throw rejected();
    return replacePassword(db,row,body.newPassword,'recovery');
  }
  const {user}=await session(db,request);
  if(request.method==='GET' && path==='/v1/account/profile') {
    const row=await db.prepare('SELECT created_at,recovery_digest IS NOT NULL AS recoveryEnabled FROM park_accounts WHERE id=?')
      .bind(user.id).first();
    return {user,createdAt:new Date(row.created_at).toISOString(),recoveryEnabled:!!row.recoveryEnabled};
  }
  if(request.method==='POST' && ['/v1/account/recovery','/v1/account/password'].includes(path)) {
    const body=await readBody(request,4096);
    await allow(db,request,'recovery',user.id);
    const row=await currentPassword(db,user.id,body.password);
    if(path==='/v1/account/password')return replacePassword(db,row,body.newPassword,'password');
    const recoveryCode=newRecoveryCode();
    const result=await db.prepare('UPDATE park_accounts SET recovery_digest=? WHERE id=? AND verifier=? AND recovery_digest IS ?')
      .bind(await digest(recoveryCode),user.id,row.verifier,row.recovery_digest).run();
    if(!result.meta.changes)throw changed();
    return {ok:true,recoveryCode};
  }
  throw new ApiError(404,'not_found','账号操作不存在。');
}
