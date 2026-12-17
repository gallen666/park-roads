(function(root,factory) {
  if(typeof module==='object' && module.exports) module.exports=factory(root,require('./validate.js'),require('../park-evidence.js'));
  else root.ParkBackup=factory(root,root.ParkBackupSchema,root.ParkEvidenceLibrary);
})(globalThis,function(root,schema,library) {
  'use strict';
  const STD='openflowone.park-standard.scoped.v1:', LEGACY='openflowone.park-standard.004.2026.draft.v1';
  const ECO='openflowone.eco-park.draft.v1:', ECO_FORM='openflowone.eco-park.review-input.v1:';
  const SCENE='openflowone.park-upgrade.scene.v1:', FORM='openflowone.park-upgrade.form.v1:';
  const EVID='openflowone.park-evidence.record.v1:';
  const tuple=s=>JSON.stringify([s.park,s.period]);
  const empty=()=>({standard:null,eco:null,scenes:[],evidence:[],pending:{standard:null,eco:[],scenes:[]}});
  const blankBase=s=>({project:s.park,period:s.period,rubric:'',rows:{},evidenceVersion:1});
  const changed=()=>Error('此园区及期间的本机档案已存在差异。请重新预览并先备份当前档案。');
  const order=(a,b)=>a<b?-1:a>b?1:0;
  function canonical(value) {
    if(value===null || typeof value!=='object')return JSON.stringify(value);
    if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
    return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}';
  }
  const equal=(a,b)=>canonical(a)===canonical(b);
  function decode(raw) {
    try {return JSON.parse(raw);} catch {throw Error('本机档案记录无法读取，请保留当前资料。');}
  }
  function readTuple(value) {try{return JSON.parse(value);}catch{return null;}}
  function scopeAt(key,prefix) {
    if(!key.startsWith(prefix))return;
    const match=/^(\["(?:\\.|[^"\\])*","(?:\\.|[^"\\])*"\])(?=$|:)/.exec(key.slice(prefix.length));
    if(!match)return;
    const pair=readTuple(match[1]);
    if(pair)return {park:pair[0],period:pair[1]};
  }
  function keys(store) {
    const result=[];
    for(let i=0;i<store.length;i++){const k=store.key(i);if(k!==null)result.push(k);}
    return result;
  }
  function legacyScope(value) {
    if(typeof value?.project==='string' && typeof value?.period==='string' && value.project.trim() && value.period.trim())
      return {park:value.project.trim(),period:value.period.trim()};
  }
  function migrateLegacy(data,legacy,scope) {
    const base={...legacy,project:scope.park,period:scope.period};
    // Run the existing evidence-ID algorithm against an in-memory copy; preview/export are read-only.
    if(base.evidenceVersion!==1) {
      const ns=EVID+tuple(scope)+':';
      const records=new Map(data.evidence.map(e=>[ns+e.id,JSON.stringify(e)]));
      const virtual={getItem:k=>records.get(k)??null,setItem:(k,v)=>records.set(k,v)};
      for(const row of Object.values(base.rows || {}))if(typeof row?.source==='string' && row.source.trim())
        row.evidenceId=library.add(scope,{source:row.source,observation:row.observation},virtual).id;
      data.evidence=Array.from(records.values(),decode);base.evidenceVersion=1;
    }
    return base;
  }
  function createAPI(env=root) {
    const stores=()=>({local:env.localStorage,session:env.sessionStorage});
    function listScopes() {
      const {local}=stores(), found=new Map();
      function add(s) {if(s){schema.scope(s);found.set(tuple(s),s);}}
      for(const k of keys(local)) {
        if(k===LEGACY)add(legacyScope(readTuple(local.getItem(k))));
        for(const prefix of [STD,ECO,SCENE,EVID])add(scopeAt(k,prefix));
      }
      return Array.from(found.values()).sort((a,b)=>a.park.localeCompare(b.park,'zh-CN') || a.period.localeCompare(b.period,'zh-CN'));
    }
    function collect(scope) {
      schema.scope(scope);
      const data=empty(), storage=stores(), prior={local:new Map(),session:new Map()};
      const group=tuple(scope), base=STD+group, eco=ECO+group;
      const ns=EVID+group+':', scenes=SCENE+group+':', revisions=base+':tab:';
      const std={base:null,revisions:[]};
      let legacy=null;
      function read(type,k) {
        const raw=storage[type].getItem(k);
        if(raw===null)throw changed();
        const value=decode(raw);
        if(value===null || typeof value!=='object' || Array.isArray(value))throw Error('本机档案记录的结构不完整，请保留当前资料。');
        prior[type].set(k,raw);return value;
      }
      for(const k of keys(storage.local)) {
        if(k===LEGACY) {
          const raw=storage.local.getItem(k), value=readTuple(raw), s=legacyScope(value);
          if(s && tuple(s)===group){prior.local.set(k,raw);legacy=value;}
        } else if(k===base)std.base=read('local',k);
        else if(k.startsWith(revisions))std.revisions.push({writer:k.slice(revisions.length),fields:read('local',k)});
        else if(k===eco)data.eco=read('local',k);
        else if(k.startsWith(ns) || k.startsWith(scenes)){
          const isEvidence=k.startsWith(ns), entry=read('local',k);
          if(entry?.id!==k.slice((isEvidence?ns:scenes).length))throw Error('档案编号与本机记录不符。');
          (isEvidence?data.evidence:data.scenes).push(entry);
        }
      }
      if(!std.base && legacy)std.base=migrateLegacy(data,legacy,scope);
      for(const k of keys(storage.session)){
        if(k===base+':recovery')data.pending.standard=read('session',k);
        else if(k.startsWith(FORM)){
          const p=readTuple(k.slice(FORM.length));
          if(Array.isArray(p) && p[0]===scope.park && p[1]===scope.period){
            if(p.length!==5)throw Error('场景草稿编号无法读取。');
            data.pending.scenes.push({scene:p[2],type:p[3],task:p[4],values:read('session',k)});
          }
        }else if(k.startsWith(ECO_FORM)){
          const p=readTuple(k.slice(ECO_FORM.length));
          if(Array.isArray(p) && p[0]===eco){
            if(p.length!==3)throw Error('生态复评草稿编号无法读取。');
            data.pending.eco.push({task:p[1],createdAt:p[2],values:read('session',k)});
          }
        }
      }
      if(std.base || std.revisions.length || data.pending.standard){
        std.base=std.base || blankBase(scope); data.standard=std;
      }
      std.revisions.sort((a,b)=>order(a.writer,b.writer));
      for(const list of [data.evidence,data.scenes])list.sort((a,b)=>order(a.id,b.id));
      data.pending.eco.sort((a,b)=>order(a.task,b.task));
      const formId=p=>JSON.stringify([p.scene,p.type,p.task]);
      data.pending.scenes.sort((a,b)=>order(formId(a),formId(b)));
      return {data,prior,storage};
    }
    function envelope(scope,data) {
      return {format:schema.format,version:schema.version,exportedAt:new Date().toISOString(),scope:{...scope},data,sha256:'0'.repeat(64)};
    }
    function hasContent(data) {return data.standard!==null || data.eco!==null || data.evidence.length>0 || data.scenes.length>0;}
    async function checksum(bundle) {
      const {sha256,...signed}=bundle;
      const bytes=new TextEncoder().encode(canonical(signed));
      if(bytes.byteLength>schema.MAX_BYTES)throw Error('档案超过 32 MiB，请缩小单份档案后再试。');
      const result=await (env.crypto || root.crypto).subtle.digest('SHA-256',bytes);
      return Array.from(new Uint8Array(result),byte=>byte.toString(16).padStart(2,'0')).join('');
    }
    async function create(scope){
      const {data}=collect(scope);
      const bundle=envelope(scope,data);
      schema.check(bundle);
      if(!hasContent(data))throw Error('未找到此园区及期间的评估记录。');
      bundle.sha256=await checksum(bundle);
      return bundle;
    }
    async function parse(raw){
      if(typeof raw!=='string' || raw.length>schema.MAX_BYTES || new TextEncoder().encode(raw).byteLength>schema.MAX_BYTES)
        throw Error('请选择不超过 32 MiB 的 JSON 档案。');
      let bundle;
      try{bundle=JSON.parse(raw);}catch{throw Error('文件不是可读取的 JSON 档案。');}
      schema.check(bundle);
      if(!hasContent(bundle.data))throw Error('此文件未包含园区档案。');
      if(await checksum(bundle)!==bundle.sha256)throw Error('档案完整性校验失败，文件内容或校验值发生了变化。');
      return bundle;
    }
    function preview(bundle,current) {
      const info=schema.check(bundle);
      schema.check(envelope(bundle.scope,current));
      const status=!hasContent(current)?'new':equal(current,bundle.data)?'identical':'conflict';
      return {scope:{...bundle.scope},...info,status};
    }
    function inspect(bundle) {
      schema.check(bundle);
      return preview(bundle,collect(bundle.scope).data);
    }
    function nativeRecords(bundle) {
      const {scope,data}=bundle, group=tuple(scope), base=STD+group, eco=ECO+group;
      const local=new Map(), session=new Map();
      if(data.standard){
        local.set(base,data.standard.base);
        for(const row of data.standard.revisions)local.set(base+':tab:'+row.writer,row.fields);
      }
      if(data.eco)local.set(eco,data.eco);
      for(const e of data.evidence)local.set(EVID+group+':'+e.id,e);
      for(const s of data.scenes)local.set(SCENE+group+':'+s.id,s);
      if(data.pending.standard)session.set(base+':recovery',data.pending.standard);
      for(const p of data.pending.eco)session.set(ECO_FORM+JSON.stringify([eco,p.task,p.createdAt]),p.values);
      for(const p of data.pending.scenes)session.set(FORM+JSON.stringify([scope.park,scope.period,p.scene,p.type,p.task]),p.values);
      return {local,session};
    }
    function apply(bundle,replace) {
      const {data,prior,storage}=collect(bundle.scope), info=preview(bundle,data);
      if(info.status==='identical')return info;
      if(replace && (!equal(replace.scope,bundle.scope) || !equal(replace.data,data)))throw changed();
      if(info.status==='conflict' && !replace)throw changed();
      const records=nativeRecords(bundle), changes=[];
      for(const type of ['local','session']){
        for(const k of new Set([...prior[type].keys(),...records[type].keys()])){
          const before=prior[type].get(k)??null, after=records[type].has(k)?JSON.stringify(records[type].get(k)):null;
          if(before===after || before!==null && after!==null && equal(decode(before),decode(after)))continue;
          changes.push({store:storage[type],k,before,after});
        }
      }
      const applied=[];
      function write(store,k,value){if(value===null)store.removeItem(k);else store.setItem(k,value);}
      try{
        // Release obsolete space before allocating replacement records. All writes here are synchronous.
        changes.sort((a,b)=>(a.after||'').length-(a.before||'').length-((b.after||'').length-(b.before||'').length));
        for(const op of changes){
          if(op.store.getItem(op.k)!==op.before)throw changed();
          write(op.store,op.k,op.after);applied.push(op);
        }
        if(!equal(collect(bundle.scope).data,bundle.data))throw changed();
      }catch(error){
        let rollbackComplete=true;
        for(const op of applied.reverse()){
          try{
            if(op.store.getItem(op.k)!==op.after){rollbackComplete=false;continue;}
            write(op.store,op.k,op.before);
          }catch{rollbackComplete=false;}
        }
        if(!rollbackComplete)throw Error('存储状态发生变化，未能完整撤回。请保留两份备份，重新核对本机档案。');
        if(error.message===changed().message)throw error;
        throw Error('恢复未完成，本次写入已撤回。请检查浏览器存储空间和设置。');
      }
      return {...info,status:'restored'};
    }
    async function restore(input,options={}) {
      // Freeze caller-owned values before the asynchronous digest and lock acquisition.
      const bundle=await parse(JSON.stringify(input));
      const replacement=options.replace?await parse(JSON.stringify(options.replace)):null;
      const run=()=>apply(bundle,replacement);
      if(env.navigator?.locks?.request)return env.navigator.locks.request('openflowone.park-backup:'+tuple(bundle.scope),run);
      return run();
    }
    return {MAX_BYTES:schema.MAX_BYTES,listScopes,create,parse,inspect,restore};
  }
  return {...createAPI(),createAPI};
});
