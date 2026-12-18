import {ApiError, invalid, readBody, digest, hex} from './common.mjs';

const unavailable = () => new ApiError(404,'space_missing','此园区不存在或当前账号无权访问。');
const adminRequired = () => new ApiError(403,'admin_required','仅园区管理员可管理成员和邀请。');
export const writeDenied = () => new ApiError(403,'read_only','当前角色仅可查看和导出。');
const invitationMissing = () => new ApiError(404,'invite_unavailable','邀请不适用于此账号，或已使用、撤回或到期。');
const spaceFormat = /^[a-f0-9]{32}$/;
const memberRole = value => {
  if (value!=='editor' && value!=='viewer') throw invalid('请选择可编辑或仅查看权限。');
  return value;
};
// SQL helpers use trusted parameter placeholders and the park_spaces alias s.
export const readableSpace = actor => `(s.owner=${actor} OR EXISTS(SELECT 1 FROM park_members m WHERE m.space_id=s.id AND m.user_id=${actor}))`;
export const writableSpace = actor => `(s.owner=${actor} OR EXISTS(SELECT 1 FROM park_members m WHERE m.space_id=s.id AND m.user_id=${actor} AND m.role='editor'))`;
const actorRole = actor => `CASE WHEN s.owner=${actor} THEN 'admin' ELSE (SELECT m.role FROM park_members m WHERE m.space_id=s.id AND m.user_id=${actor}) END`;
const publicSpace = ({spaceId,park,ownerName,role}) => ({spaceId,park,ownerName,role});
const columns = `s.id AS spaceId,s.owner,s.park,o.username AS ownerName,${actorRole('?1')} AS role`;
export async function getSpace(db, actor, spaceId) {
  if(typeof spaceId!=='string' || !spaceFormat.test(spaceId))throw unavailable();
  const space=await db.prepare(`SELECT ${columns} FROM park_spaces s JOIN park_accounts o ON o.id=s.owner WHERE s.id=?2 AND ${readableSpace('?1')}`).bind(actor,spaceId).first();
  if(!space)throw unavailable();
  return space;
}
export async function getOwnSpace(db, actor, park) {
  return db.prepare(`SELECT ${columns} FROM park_spaces s JOIN park_accounts o ON o.id=s.owner WHERE s.owner=?1 AND s.park=?2`).bind(actor,park).first();
}
export async function accessForArchive(db, actor, park, spaceId) {
  const s=spaceId==null?await getOwnSpace(db,actor,park):await getSpace(db,actor,spaceId);
  if(!s || s.park!==park)throw unavailable();
  return s;
}
async function admin(db,actor,spaceId) {
  const space=await getSpace(db,actor,spaceId);
  if(space.role!=='admin')throw adminRequired();
  return space;
}
async function listMembers(db,actor,spaceId) {
  const space=await admin(db,actor,spaceId);
  const {results:peers}=await db.prepare('SELECT m.user_id AS userId,a.username,m.role FROM park_members m JOIN park_accounts a ON a.id=m.user_id WHERE m.space_id=? ORDER BY a.login').bind(spaceId).all();
  const {results:pending}=await db.prepare('SELECT id AS inviteId,target_name AS username,role,expires_at AS expiresAt FROM park_invitations WHERE space_id=? AND expires_at>? ORDER BY expires_at DESC').bind(spaceId,Date.now()).all();
  return {members:[{userId:actor,username:space.ownerName,role:'admin'},...peers],invitations:pending.map(p=>({...p,expiresAt:new Date(p.expiresAt).toISOString()}))};
}
async function invite(db,user,body) {
  const {spaceId}=body;
  await admin(db,user.id,spaceId);
  const username=typeof body.username==='string'?body.username.normalize('NFKC').trim():'';
  if(!/^[\p{L}\p{N}._@+\-]{3,64}$/u.test(username))throw invalid('请填写受邀同事的完整用户名。');
  const login=username.toLowerCase(), role=memberRole(body.role);
  if(login===user.username.toLowerCase())throw invalid('管理员已在园区中。');
  const id=crypto.randomUUID(), token=hex(crypto.getRandomValues(new Uint8Array(32)));
  const hash=await digest(token), now=Date.now(), expires=now+7*86400000;
  // A reissued invitation replaces the previous token. The target can register after issuance.
  const query=db.prepare(
    'INSERT INTO park_invitations(id,token_hash,space_id,target_login,target_name,target_id,role,expires_at) '+
    'SELECT ?1,?2,s.id,?3,?4,a.id,?5,?6 FROM park_spaces s LEFT JOIN park_accounts a ON a.login=?3 '+
    'WHERE s.id=?7 AND s.owner=?8 AND NOT EXISTS(SELECT 1 FROM park_members m WHERE m.space_id=s.id AND m.user_id=a.id) '+
    'AND ((SELECT COUNT(*) FROM park_invitations i WHERE i.space_id=s.id)<200 OR EXISTS(SELECT 1 FROM park_invitations i WHERE i.space_id=s.id AND i.target_login=?3)) '+
    'ON CONFLICT(space_id,target_login) DO UPDATE SET id=excluded.id,token_hash=excluded.token_hash,target_name=excluded.target_name,target_id=excluded.target_id,role=excluded.role,expires_at=excluded.expires_at'
  ).bind(id,hash,login,username,role,expires,spaceId,user.id);
  const [,sent]=await db.batch([db.prepare('DELETE FROM park_invitations WHERE expires_at<=?').bind(now),query]);
  if(!sent.meta.changes)throw new ApiError(409,'invite_unavailable','该账号已是成员，或待接受邀请已达上限。');
  return {inviteId:id,token,expiresAt:new Date(expires).toISOString()};
}
async function accept(db,user,body) {
  if(typeof body.token!=='string'||!/^[a-f0-9]{64}$/.test(body.token))throw invitationMissing();
  const hash=await digest(body.token), username=user.username.toLowerCase();
  const invitation=await db.prepare(
    'SELECT i.id,i.space_id AS spaceId,i.role,s.park,a.username AS ownerName FROM park_invitations i JOIN park_spaces s ON s.id=i.space_id JOIN park_accounts a ON a.id=s.owner '+
    'WHERE i.token_hash=? AND i.target_login=? AND (i.target_id IS NULL OR i.target_id=?) AND i.expires_at>?'
  ).bind(hash,username,user.id,Date.now()).first();
  if(!invitation)throw invitationMissing();
  const at=Date.now();
  const [granted]=await db.batch([
    db.prepare('INSERT INTO park_members(space_id,user_id,role,joined_at) SELECT space_id,?1,role,?2 FROM park_invitations '+
      'WHERE id=?3 AND token_hash=?4 AND expires_at>?2 AND target_login=?5 AND (target_id IS NULL OR target_id=?1) '+
      'ON CONFLICT(space_id,user_id) DO NOTHING').bind(user.id,at,invitation.id,hash,username),
    db.prepare('DELETE FROM park_invitations WHERE id=? AND token_hash=? AND target_login=? AND (target_id IS NULL OR target_id=?)')
      .bind(invitation.id,hash,username,user.id)
  ]);
  if(!granted.meta.changes)throw invitationMissing();
  return publicSpace(invitation);
}
async function changeMember(db,user,body,remove) {
  await admin(db,user.id,body.spaceId);
  if(typeof body.userId!=='string'||!body.userId.length||body.userId===user.id)throw invalid('请选择一名受邀同事。');
  const statement=remove?db.prepare('DELETE FROM park_members WHERE space_id=? AND user_id=?').bind(body.spaceId,body.userId)
    :db.prepare('UPDATE park_members SET role=? WHERE space_id=? AND user_id=?').bind(memberRole(body.role),body.spaceId,body.userId);
  const result=await statement.run();
  if(!result.meta.changes)throw new ApiError(404,'member_missing','该园区没有这名成员。');
  return {ok:true};
}
export async function memberRoute(db,user,request,url) {
  const route=request.method+' '+url.pathname;
  switch(route){
    case 'GET /v1/space':return publicSpace(await getSpace(db,user.id,url.searchParams.get('spaceId')));
    case 'GET /v1/members':return listMembers(db,user.id,url.searchParams.get('spaceId'));
    case 'POST /v1/invitations':return invite(db,user,await readBody(request,4096));
    case 'POST /v1/invitations/accept':return accept(db,user,await readBody(request,4096));
    case 'PUT /v1/members':case 'DELETE /v1/members':return changeMember(db,user,await readBody(request,4096),request.method==='DELETE');
    case 'DELETE /v1/invitations': {
      const {spaceId,inviteId}=await readBody(request,4096);
      await admin(db,user.id,spaceId);
      if(typeof inviteId!=='string')throw invalid('请选择待撤回的邀请。');
      const result=await db.prepare('DELETE FROM park_invitations WHERE space_id=? AND id=?').bind(spaceId,inviteId).run();
      if(!result.meta.changes)throw invitationMissing();
      return {ok:true};
    }
    default:return null;
  }
}
export {actorRole,publicSpace};
