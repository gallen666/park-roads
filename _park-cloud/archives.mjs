import archive from '../park-backup/archive.js';
import {ApiError, invalid, readBody} from './common.mjs';

// Bound transient JSON, validation, and D1 serialization within a Worker's 128 MiB isolate.
const maxArchiveBytes = 8 * 1024 * 1024;
const perAccountBytes = 128 * 1024 * 1024;
const perAccountScopes = 200;
const chunkBytes = 1024 * 1024;
const notFound = () => new ApiError(404, 'archive_missing', '该账号尚未保存此园区及期间的档案。');

function checkScope(park, period) {
  if ([park,period].some(v => typeof v !== 'string' || !v.trim() || v !== v.trim() || v.length > 250 || /[\u0000-\u001f]/.test(v)))
    throw invalid('请填写完整的园区和期间，每项最多 250 个字符。');
}
export async function listArchives(db, owner) {
  const rows = await db.prepare('SELECT park,period,revision,updated_at AS updatedAt FROM park_archives WHERE owner=? ' +
    'ORDER BY updated_at DESC,park,period').bind(owner).all();
  return {archives:rows.results};
}
export async function readArchive(db, owner, params) {
  const park = params.get('park'), period = params.get('period');
  checkScope(park,period);
  // A single SQLite snapshot includes all parts and revision from the same committed save.
  const {results} = await db.prepare(
    'SELECT a.revision,a.updated_at,p.body FROM park_archives a JOIN park_archive_parts p USING(owner,park,period) ' +
    'WHERE a.owner=? AND a.park=? AND a.period=? ORDER BY p.seq'
  ).bind(owner,park,period).all();
  if (!results.length) throw notFound();
  return {revision:results[0].revision, updatedAt:results[0].updated_at, bundle:JSON.parse(results.map(p => p.body).join(''))};
}
export async function saveArchive(db, owner, request) {
  const {revision, bundle} = await readBody(request, maxArchiveBytes+256);
  if (!Number.isSafeInteger(revision) || revision<0 || !bundle || typeof bundle !== 'object')
    throw invalid('请提供档案和已加载的云端版本。');
  const {park, period} = bundle.scope || {};
  checkScope(park,period);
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
  const space = '(SELECT COALESCE(SUM(bytes),0) FROM park_archives WHERE owner=?1)';
  const header = revision===0
    ? db.prepare('INSERT INTO park_archives(owner,park,period,revision,updated_at,write_id,digest,bytes) '+
      'SELECT ?1,?2,?3,1,?4,?5,?6,?7 WHERE (SELECT COUNT(*) FROM park_archives WHERE owner=?1)<?8 '+
      'AND '+space+'+?7<=?9 ON CONFLICT(owner,park,period) DO NOTHING')
      .bind(...key,updatedAt,write,bundle.sha256,bytes.length,perAccountScopes,perAccountBytes)
    : db.prepare('UPDATE park_archives SET revision=revision+1,updated_at=?4,write_id=?5,digest=?6,bytes=?7 '+
      'WHERE owner=?1 AND park=?2 AND period=?3 AND revision=?8 AND '+space+'-bytes+?7<=?9')
      .bind(...key,updatedAt,write,bundle.sha256,bytes.length,revision,perAccountBytes);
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
  const [saved] = await db.batch(changes);
  if (saved.meta.changes) return {revision:revision+1, updatedAt};
  const current = await db.prepare('SELECT revision,digest,updated_at FROM park_archives WHERE owner=? AND park=? AND period=?')
    .bind(...key).first();
  // If the response was lost, retrying the very same verified snapshot is idempotent.
  if (current?.digest===bundle.sha256) return {revision:current.revision,updatedAt:current.updated_at};
  if ((current?.revision || 0) !== revision)
    throw new ApiError(409, 'revision_conflict', '云端档案有更新，请先核对版本。');
  throw new ApiError(413, 'account_quota', '该账号已达到云端档案数量或容量上限。');
}
