/* Each tab writes its own field revisions. Concurrent changes to different fields never
   replace one another, and competing versions of a field can be explicitly reconciled. */
(function(root) {
  'use strict';
  const cloud=window.location?.search && new URLSearchParams(window.location.search).get('cloud')==='1';
  const stores=cloud?window.ParkCloudEditing:window;
  if(!stores)return;
  const prefix='openflowone.park-standard.scoped.v1:';
  const lastKey=prefix+'last';
  const writer=crypto.randomUUID();
  const key=(park,period)=>prefix+JSON.stringify([park,period]);
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  function parts(draft) {
    const fields={rubric:draft.rubric};
    for (const [id,row] of Object.entries(draft.rows)) {
      if (typeof row.score==='string' && row.score) fields[id+'.score']=row.score;
      if (typeof row.basis==='string' && row.basis) fields[id+'.basis']=row.basis;
      if (row.source || row.observation || row.evidenceId || typeof row.observationFromEvidence==='boolean')
        fields[id+'.record']={source:row.source||'',observation:row.observation||'',evidenceId:row.evidenceId||'',
          observationFromEvidence:row.observationFromEvidence};
    }
    return fields;
  }
  function apply(draft,slot,value) {
    if (slot==='rubric') {draft.rubric=value||'';return;}
    const [id,field]=slot.split('.');
    const row=draft.rows[id]||(draft.rows[id]={});
    if (field==='record') {
      for (const k of ['source','observation','evidenceId','observationFromEvidence']) delete row[k];
      Object.assign(row,value||{});
    } else row[field]=value||'';
  }
  function read(park,period) {
    const base=key(park,period),raw=stores.localStorage.getItem(base);
    const data=raw===null?{project:park,period,rubric:'',rows:{},evidenceVersion:1}:JSON.parse(raw);
    if(data.project!==park || data.period!==period || !data.rows || typeof data.rows!=='object' || Array.isArray(data.rows))
      throw Error('本档案无法读取。');
    const latest={}, overlaps={};
    const edits=base+':tab:';
    for(let i=0;i<stores.localStorage.length;i++){
      const name=stores.localStorage.key(i);
      if(!name?.startsWith(edits)) continue;
      const author=name.slice(edits.length), fields=JSON.parse(stores.localStorage.getItem(name));
      for(const [slot,entry] of Object.entries(fields)){
        if(slot!=='rubric' && !/^G([1-9]|[12]\d|3[0-5])\.(score|basis|record)$/.test(slot)) continue;
        if (!entry || !Number.isSafeInteger(entry.revision) || entry.revision<1) throw Error('字段版本无法读取。');
        const prior=latest[slot];
        if(!prior || entry.revision>prior.revision) {
          latest[slot]={...entry,author}; delete overlaps[slot];
        } else if(entry.revision===prior.revision) {
          if(!same(prior.value,entry.value)) {
            const variants=overlaps[slot] || [prior.value];
            if(!variants.some(v=>same(v,entry.value))) variants.push(entry.value);
            overlaps[slot]=variants;
          }
          if(author>prior.author)latest[slot]={...entry,author};
        }
      }
    }
    for(const [slot,entry] of Object.entries(latest)) apply(data,slot,entry.value);
    return {data,latest,overlaps};
  }
  function open(park,period,seed) {
    const base=key(park,period);
    if(stores.localStorage.getItem(base)===null) {
      // A blank archive never displaces a pre-existing migrated legacy record.
      stores.localStorage.setItem(base,JSON.stringify(seed||{project:park,period,rubric:'',rows:{},evidenceVersion:1}));
    }
    return read(park,period);
  }
  function save(draft,slot,value,version,force=false) {
    const {project:park,period}=draft, current=read(park,period);
    const revision=current.latest[slot]?.revision || 0;
    if (!force && (current.overlaps[slot] || revision!==version)) {
      if(!current.overlaps[slot] && same(value,parts(current.data)[slot]??null))return {current};
      return {current,conflict:true};
    }
    const authorKey=key(park,period)+':tab:'+writer;
    const fields=JSON.parse(stores.localStorage.getItem(authorKey)||'{}');
    fields[slot]={revision:revision+1,value};
    stores.localStorage.setItem(authorKey,JSON.stringify(fields));
    return {current:read(park,period)};
  }
  root.ParkStandardDrafts={prefix,lastKey,key,parts,same,apply,read,open,save};
})(window);
