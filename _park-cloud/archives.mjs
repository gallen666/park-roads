import archive from '../park-backup/archive.js';
import {ApiError, invalid, readBody} from './common.mjs';
import {accessForArchive, getSpace, getOwnSpace, readableSpace, writableSpace, actorRole, writeDenied, publicSpace} from './members.mjs';
import {buildAuditStatements} from './audit.mjs';

// Bound transient JSON, validation, and D1 serialization within a Worker's 128 MiB isolate.
const maxArchiveBytes = 8 * 1024 * 1024;
const perAccountBytes = 128 * 1024 * 1024;
const perAccountScopes = 200;
const chunkBytes = 1024 * 1024;
const notFound = () => new ApiError(404, 'archive_missing', '当前账号未找到这份园区及期间的档案。');
const quotaExceeded = () => new ApiError(413,'account_quota','该园区管理员的云端档案数量或容量已达上限。');

function checkScope(park, period) {
  if ([park,period].some(v => typeof v !== 'string' || !v.trim() || v !== v.trim() || v.length > 250 || /[\u0000-\u001f]/.test(v)))
    throw invalid('请填写完整的园区和期间，每项最多 250 个字符。');
}
export async function listArchives(db, actor, collaborative=false) {
  const visible=collaborative?readableSpace('?1'):'s.owner=?1';
  const rows=await db.prepare(`SELECT a.park,a.period,a.revision,a.updated_at AS updatedAt,s.id AS spaceId,
    ${actorRole('?1')} AS role,o.username AS ownerName
    FROM park_archives a JOIN park_spaces s ON s.owner=a.owner AND s.park=a.park
    JOIN park_accounts o ON o.id=s.owner WHERE ${visible}
    ORDER BY a.updated_at DESC,a.park,a.period,s.id`).bind(actor).all();
  return {archives:rows.results};
}

async function loadRevision(db,actor,scope,period) {
  const {results}=await db.prepare(`SELECT a.revision,a.updated_at AS updatedAt,a.digest,p.body,${actorRole('?1')} AS role
    FROM park_archives a JOIN park_archive_parts p USING(owner,park,period)
    JOIN park_spaces s ON s.owner=a.owner AND s.park=a.park
    WHERE s.id=?2 AND a.period=?3 AND ${readableSpace('?1')} ORDER BY p.seq`)
    .bind(actor,scope.spaceId,period).all();
  if(!results.length)return null;
  const {revision,updatedAt,digest,role}=results[0];
  return {revision,updatedAt,digest,role,bundle:JSON.parse(results.map(p=>p.body).join(''))};
}
export async function readArchive(db,actor,params) {
  const park=params.get('park'), period=params.get('period');
  checkScope(park,period);
  const scope=await accessForArchive(db,actor,park,params.get('spaceId'));
  const record=await loadRevision(db,actor,scope,period);
  if(!record)throw notFound();
  return {...publicSpace(scope),role:record.role,revision:record.revision,updatedAt:record.updatedAt,bundle:record.bundle};
}
export async function saveArchive(db,user,request) {
  const {revision,bundle,spaceId=null}=await readBody(request,maxArchiveBytes+512);
  if (!Number.isSafeInteger(revision) || revision<0 || !bundle || typeof bundle !== 'object')
    throw invalid('请提供档案和已加载的云端版本。');
  const {park, period} = bundle.scope || {};
  checkScope(park,period);
  const allowed=spaceId===null?null:await getSpace(db,user.id,spaceId);
  if(allowed && allowed.park!==park)throw notFound();
  if(allowed?.role==='viewer')throw writeDenied();
  const owner=allowed?.owner || user.id;
  const body = JSON.stringify(bundle);
  try {
    // Use the same format, field rules, evidence references and digest as manual restoration.
    await archive.parse(body);
  } catch {
    throw invalid('档案结构或完整性校验未通过，云端保留了原版本。');
  }
  const bytes = new TextEncoder().encode(body);
  if (bytes.byteLength>maxArchiveBytes) throw new ApiError(413, 'too_large', '单份云端档案上限为 8 MiB。');
  const updatedAt = new Date().toISOString(), write = crypto.randomUUID();
  const key = [owner,park,period];
  let before=null;
  if(revision>0) {
    const scope=allowed||await accessForArchive(db,user.id,park,null);
    const current=await loadRevision(db,user.id,scope,period);
    if(current?.role==='viewer')throw writeDenied();
    if(!current || current.revision!==revision) {
      if(current && current.digest===bundle.sha256)
        return {...publicSpace(scope),role:current.role,revision:current.revision,updatedAt:current.updatedAt};
      throw new ApiError(409,'revision_conflict','云端档案有更新，请先核对版本。');
    }
    before=current.bundle;
  }
  const space = '(SELECT COALESCE(SUM(bytes),0) FROM park_archives WHERE owner=?1)';
  // Role and revision are checked in the write statement, including a revocation after the read.
  const permitted=`((?10 IS NULL AND ?1=?11) OR EXISTS(SELECT 1 FROM park_spaces s
    WHERE s.id=?10 AND s.owner=?1 AND s.park=?2 AND ${writableSpace('?11')}))`;
  const header = revision===0
    ? db.prepare('INSERT INTO park_archives(owner,park,period,revision,updated_at,write_id,digest,bytes) '+
      'SELECT ?1,?2,?3,1,?4,?5,?6,?7 WHERE (SELECT COUNT(*) FROM park_archives WHERE owner=?1)<?8 '+
      'AND '+space+'+?7<=?9 AND '+permitted+' ON CONFLICT(owner,park,period) DO NOTHING')
      .bind(...key,updatedAt,write,bundle.sha256,bytes.length,perAccountScopes,perAccountBytes,spaceId,user.id)
    : db.prepare('UPDATE park_archives SET revision=revision+1,updated_at=?4,write_id=?5,digest=?6,bytes=?7 '+
      'WHERE owner=?1 AND park=?2 AND period=?3 AND revision=?8 AND '+space+'-bytes+?7<=?9 AND '+permitted)
      .bind(...key,updatedAt,write,bundle.sha256,bytes.length,revision,perAccountBytes,spaceId,user.id);
  const isThisWrite = 'EXISTS(SELECT 1 FROM park_archives WHERE owner=?1 AND park=?2 AND period=?3 AND write_id=?4)';
  const changes = [header, db.prepare('DELETE FROM park_archive_parts WHERE owner=?1 AND park=?2 AND period=?3 AND '+isThisWrite)
    .bind(...key,write)];
  // Each D1 row must fit within 2 MB. The streaming decoder keeps Unicode characters intact at boundaries.
  const decoder = new TextDecoder();
  for (let start=0,seq=0; start<bytes.length; start+=chunkBytes,seq++) {
    const end = Math.min(start+chunkBytes,bytes.length);
    const part = decoder.decode(bytes.subarray(start,end), {stream:end<bytes.length});
    changes.push(db.prepare('INSERT INTO park_archive_parts(owner,park,period,seq,body) '+
      'SELECT ?1,?2,?3,?5,?6 WHERE '+isThisWrite).bind(...key,write,seq,part));
  }
  // D1 executes a batch as one transaction. A stale header gates every chunk write.
  const audit=await buildAuditStatements(db,{owner,park,period,actor:user,before,bundle,revision:revision+1,updatedAt,writeId:write});
  const [saved]=await db.batch([...changes,...audit]);
  const scope=spaceId===null?await getOwnSpace(db,user.id,park):await accessForArchive(db,user.id,park,spaceId);
  if(!scope)throw quotaExceeded();
  if(scope.role==='viewer')throw writeDenied();
  const context=publicSpace(scope);
  if (saved.meta.changes) return {...context,revision:revision+1, updatedAt};
  const current = await db.prepare('SELECT revision,digest,updated_at FROM park_archives WHERE owner=? AND park=? AND period=?')
    .bind(...key).first();
  // If the response was lost, retrying the very same verified snapshot is idempotent.
  if (current?.digest===bundle.sha256) return {...context,revision:current.revision,updatedAt:current.updated_at};
  if ((current?.revision || 0) !== revision)
    throw new ApiError(409, 'revision_conflict', '云端档案有更新，请先核对版本。');
  throw quotaExceeded();
}
