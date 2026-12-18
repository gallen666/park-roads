import {invalid} from './common.mjs';
import {getSpace, readableSpace} from './members.mjs';

const taskFields = ['title','baseline','goal','owner','due','evidenceIds','status'];
const reviewFields = ['date','reviewer','actual','status','evidenceIds'];
const same = (a,b) => a===b || Array.isArray(a) && Array.isArray(b) && a.length===b.length && a.every((v,i)=>v===b[i]);

// Labels aid identification. The signed-in account, timestamp and scope are always server values.
const label = text => {
  if (!text) return '';
  if (text.length<=160) return text;
  // Avoid splitting a surrogate pair while limiting the repeated display label.
  return text.slice(0,159).replace(/[\uD800-\uDBFF]$/,'')+'…';
};
function tasks(bundle) {
  const rows = new Map();
  function add(module, sceneId, sceneName, task) {
    // Recreating a task for the same indicator starts a distinct task instance.
    const key=JSON.stringify([module,sceneId,task.id,task.createdAt]);
    rows.set(key,{module,sceneId,sceneName:label(sceneName),task});
  }
  for (const task of bundle?.data.eco?.tasks || []) add('eco','','',task);
  for (const scene of bundle?.data.scenes || [])
    for (const task of scene.tasks) add('upgrade',scene.id,scene.name,task);
  return rows;
}
function changed(before,after,fields) {
  if (!before || !after) return fields;
  return fields.filter(key => !same(before[key],after[key]));
}
function operation(before,after) {
  if (!before) return 'create';
  if (!after) return 'delete';
  return 'update';
}
function event(task,kind,op,fields,extra={}) {
  const t=task.task;
  return {module:task.module,sceneId:task.sceneId,taskId:t.id,kind,operation:op,
    detail:{sceneName:task.sceneName,taskTitle:label(t.title),taskCreatedAt:t.createdAt,
      reviewNumber:null,previousReviewNumber:null,reviewDate:null,fields,...extra}};
}
function reviewEvent(row,oldReview,newReview,oldPosition,newPosition) {
  const fields=changed(oldReview,newReview,reviewFields);
  if (oldReview && newReview && oldPosition!==newPosition) fields.push('position');
  return event(row,'review',operation(oldReview,newReview),fields,{
    reviewNumber:newPosition??oldPosition,previousReviewNumber:oldPosition,
    reviewDate:(newReview??oldReview).date
  });
}
function reviewKey(review) {
  // Older assessment formats identify reviews by order; object key order is not identity.
  return JSON.stringify(reviewFields.map(key => review[key]));
}
function* reviews(row,before,after) {
  let prefix=0;
  while (prefix<before.length && prefix<after.length &&
    reviewFields.every(key=>same(before[prefix][key],after[prefix][key]))) prefix++;
  // Most writes append a review or edit something outside the review list.
  if (prefix===before.length || prefix===after.length) {
    for (let i=prefix;i<before.length;i++) yield reviewEvent(row,before[i],null,i+1,null);
    for (let i=prefix;i<after.length;i++) yield reviewEvent(row,null,after[i],null,i+1);
    return;
  }
  // For replacements, reserve exact matching records before comparing changed rows.
  // This preserves the meaning of unchanged observations if a preceding row is removed.
  const oldByContent=new Map(), matched=new Set(), oldForNew=new Map();
  for (let i=prefix;i<before.length;i++) {
    const key=reviewKey(before[i]);
    if (!oldByContent.has(key)) oldByContent.set(key,{positions:[],next:0});
    oldByContent.get(key).positions.push(i);
  }
  for (let i=prefix;i<after.length;i++) {
    const bucket=oldByContent.get(reviewKey(after[i]));
    if (bucket && bucket.next<bucket.positions.length) {
      const old=bucket.positions[bucket.next++];
      oldForNew.set(i,old); matched.add(old);
    }
  }
  // Unmatched records at the same ordinal describe edits to that row of the archive.
  for (let i=prefix;i<after.length;i++) {
    if (!oldForNew.has(i) && i<before.length && !matched.has(i)) {
      oldForNew.set(i,i); matched.add(i);
    }
    const old=oldForNew.get(i);
    if (old===undefined) yield reviewEvent(row,null,after[i],null,i+1);
    else {
      const change=reviewEvent(row,before[old],after[i],old+1,i+1);
      if (change.detail.fields.length) yield change;
    }
  }
  for (let i=prefix;i<before.length;i++)
    if (!matched.has(i)) yield reviewEvent(row,before[i],null,i+1,null);
}
function* changes(previous,bundle) {
  const prior=tasks(previous), next=tasks(bundle);
  for (const key of new Set([...prior.keys(),...next.keys()])) {
    const a=prior.get(key), b=next.get(key), row=b||a;
    const fields=changed(a?.task,b?.task,taskFields);
    if (fields.length) yield event(row,'task',operation(a,b),fields);
    yield* reviews(row,a?.task.reviews||[],b?.task.reviews||[]);
  }
}

// Use SQLite JSON rows to avoid a separate D1 statement per review in bulk imports.
export function buildAuditStatements(db, {owner,park,period,actor,revision,writeId,updatedAt,before,bundle}) {
  const statements=[];
  let records=[], chars=0, offset=0;
  function appendChunk() {
    if (!records.length) return;
    const sql = 'INSERT INTO park_audit_events(owner,park,period,revision,event_number,at,actor_id,actor_name,module,scene_id,task_id,kind,operation,detail) '+
      "SELECT ?1,?2,?3,?4,?10+e.key,?5,?6,?7,e.value->>'module',e.value->>'sceneId',e.value->>'taskId',e.value->>'kind',e.value->>'operation',e.value->'detail' "+
      'FROM json_each(?8) e WHERE EXISTS(SELECT 1 FROM park_archives '+
      'WHERE owner=?1 AND park=?2 AND period=?3 AND revision=?4 AND write_id=?9) '+
      'ON CONFLICT(owner,park,period,revision,event_number) DO NOTHING';
    statements.push(db.prepare(sql).bind(owner,park,period,revision,updatedAt,actor.id,actor.username,'['+records.join(',')+']',writeId,offset));
    offset+=records.length; records=[]; chars=0;
  }
  for (const record of changes(before,bundle)) {
    const text=JSON.stringify(record);
    if (chars+text.length>240000) appendChunk();
    records.push(text);chars+=text.length+1;
  }
  appendChunk();
  return statements;
}

function numberParam(params,key,fallback,max=Number.MAX_SAFE_INTEGER) {
  if (!params.has(key)) return fallback;
  const raw=params.get(key), n=Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(n) || n<1 || n>max) throw invalid('操作记录分页或版本无效。');
  return n;
}
export async function listAudit(db,user,params) {
  const space=await getSpace(db,user.id,params.get('spaceId'));
  const period=params.get('period');
  if (!period || period.trim()!==period || period.length>250 || /[\u0000-\u001f]/.test(period))
    throw invalid('请选择园区的评估期间。');
  const limit=numberParam(params,'limit',30,100);
  const before=numberParam(params,'before',null), through=numberParam(params,'throughRevision',null);
  const args=[space.spaceId,period,user.id], conditions=['s.id=?1','e.period=?2',readableSpace('?3')];
  function filter(column,operator,value) {
    if (value!==null) conditions.push(column+operator+'?'+args.push(value));
  }
  filter('e.id','<',before); filter('e.revision','<=',through);
  const module=params.get('module'), kind=params.get('kind');
  if (module!==null && !['eco','upgrade'].includes(module) || kind!==null && !['task','review'].includes(kind))
    throw invalid('操作记录类型无效。');
  filter('e.module','=',module);filter('e.kind','=',kind);
  filter('e.scene_id','=',params.get('sceneId'));filter('e.task_id','=',params.get('taskId'));
  const sql='SELECT e.id,e.revision,e.at,e.actor_id AS actorId,e.actor_name AS actorName,e.module,'+
    'e.scene_id AS sceneId,e.task_id AS taskId,e.kind,e.operation,e.detail FROM park_audit_events e '+
    'JOIN park_spaces s ON s.owner=e.owner AND s.park=e.park WHERE '+conditions.join(' AND ')+
    ' ORDER BY e.id DESC LIMIT ?'+args.push(limit+1);
  const {results}=await db.prepare(sql).bind(...args).all();
  const entries=results.slice(0,limit).map(({detail,...rest})=>({...rest,...JSON.parse(detail)}));
  return {entries,nextCursor:results.length>limit?entries.at(-1).id:null};
}
