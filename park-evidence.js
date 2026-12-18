(function (root) {
  'use strict';

  // One immutable browser record per source revision. Different tabs may add records independently.
  const prefix = 'openflowone.park-evidence.record.v1:';
  const standardKey = 'openflowone.park-standard.004.2026.draft.v1';
  const text = value => typeof value === 'string' ? value.trim() : '';
  function namespace(scope) {
    const park = text(scope?.park), period = text(scope?.period);
    return park && period ? prefix + JSON.stringify([park, period]) + ':' : '';
  }
  function fingerprint(value) {
    // FNV-1a provides a short printable ID; an existing different payload is checked below.
    let hash = 14695981039346656037n;
    for (let i = 0; i < value.length; i++) {
      hash = BigInt.asUintN(64, (hash ^ BigInt(value.charCodeAt(i))) * 1099511628211n);
    }
    return 'EV-' + hash.toString(16).toUpperCase().padStart(16, '0');
  }
  function browserStore(storage) {
    try { if (storage) return storage;
      if (root.location?.search && new URLSearchParams(root.location.search).get('cloud')==='1')
        return root.ParkCloudEditing.localStorage;
      return root.localStorage; }
    catch { throw Error('浏览器未开放共用证据存储。'); }
  }
  function readRecord(store, key, id) {
    const raw = store.getItem(key);
    if (raw === null) return null;
    let entry;
    try { entry = JSON.parse(raw); }
    catch { throw Error('共用证据记录无法读取，请核对本机资料。'); }
    if (!entry || entry.id !== id || typeof entry.title !== 'string' ||
        !text(entry.source) || typeof entry.observation !== 'string') {
      throw Error('共用证据记录无法读取，请核对本机资料。');
    }
    return entry;
  }
  function add(scope, values, storage) {
    const ns = namespace(scope);
    if (!ns) throw Error('请先填写园区名称和评估期间。');
    const source = text(values?.source), title = text(values?.title) || source, observation = text(values?.observation);
    if (!source) throw Error('请填写证据出处，例如文件名和页码或台账记录号。');
    const store = browserStore(storage);
    const base = fingerprint(ns + JSON.stringify([title, source, observation]));
    for (let suffix = 0; ; suffix++) {
      const id = suffix ? base + '-' + suffix : base;
      const key = ns + id;
      const prior = readRecord(store,key,id);
      if (prior) {
        if (prior.title === title && prior.source === source && prior.observation === observation) return prior;
        continue;
      }
      const entry = {id, title, source, observation};
      try { store.setItem(key,JSON.stringify(entry)); }
      catch { throw Error('共用证据未能保存。请检查本浏览器的存储空间和设置。'); }
      return entry;
    }
  }
  function importEarlierDraft(scope, store) {
    let draft;
    try { draft = JSON.parse(store.getItem(standardKey)); }
    catch { return; } // A damaged older self-assessment does not hide this library’s valid records.
    if (!draft || draft.evidenceVersion === 1 || !draft.rows ||
        namespace({park:draft.project,period:draft.period}) !== namespace(scope)) return;
    for (const [metric, row] of Object.entries(draft.rows)) {
      if (!/^G([1-9]|[12]\d|3[0-5])$/.test(metric) || !text(row?.source)) continue;
      add(scope,{source:row.source,observation:row.observation},store);
    }
  }
  function list(scope, storage) {
    const ns = namespace(scope);
    if (!ns) return [];
    const store = browserStore(storage);
    importEarlierDraft(scope,store);
    const entries = [];
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i);
      if (!key?.startsWith(ns)) continue;
      const item = readRecord(store,key,key.slice(ns.length));
      if (item) entries.push(item);
    }
    return entries.sort((a,b)=>a.title.localeCompare(b.title,'zh-CN') || a.id.localeCompare(b.id));
  }
  function get(scope, id, storage) {
    const ns = namespace(scope);
    if (!ns || !/^EV-[0-9A-F]{16}(?:-\d+)?$/.test(id || '')) return null;
    return readRecord(browserStore(storage),ns+id,id);
  }
  const api = {list,get,add};
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ParkEvidenceLibrary = api;
})(typeof window === 'object' ? window : globalThis);
