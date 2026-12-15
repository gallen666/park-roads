(function (root) {
  'use strict';
  const commonJS = typeof module === 'object' && module.exports;
  const S = commonJS ? require('./book-data.js') : root.BOOK_STAKES;
  const C = commonJS ? require('./book-core.js') : root.BookCore;
  const KEY = 'openflowone.park.workspace.v2';
  const BOOK_KEY = 'openflowone_book_20261018';
  const STANDARD_KEY = 'openflowone.park-standard.004.2026.draft.v1';
  const SURVEY_PREFIX = 'park_roads_survey_';
  const NEEDS_SCOPE = '诉求参考，仅供项目协商，不生成绩效分';
  const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const record = value => isRecord(value) ? value : {};
  const metricMap = fn => Object.fromEntries(C.metricIds.map(id => [id, fn(id)]));
  const stakeMap = fn => Object.fromEntries(S.map(({id}) => [id, fn(id)]));
  function blankBook() {
    return {
      schema: 1, weightVersion: C.VERSION,
      meta: {
        park: '', lead: '', baselineDate: '', reviewDate: '', goalAgreement: '',
        constraints: '', selectedAction: '', reviewer: '', decisionDate: '',
        decisionStatus: '待确认', decisionReason: '', nextReview: '',
      },
      limits: {budget: null, months: null, staff: null},
      needs: stakeMap(() => ({text: '', source: '', participants: '', date: '', conflicts: ''})),
      metrics: metricMap(() => ({
        baseline: null, target: null, actual: null,
        raw: '', source: '', observedAt: '', owner: '', method: '', quality: '待核验',
        due: '', targetReason: '', actualSource: '', actualDate: '', actualQuality: '待核验',
      })),
      actions: [], decisions: [],
    };
  }

  function copyStrings(target, source) {
    for (const key of Object.keys(target)) {
      if (typeof target[key] !== 'string') continue;
      const value = source?.[key];
      if (typeof value !== 'string' || value.length > 20000) throw Error('文本字段缺失或过长');
      target[key] = value;
    }
  }

  function copyResources(target, source, fields) {
    for (const key of fields) {
      const value = source?.[key];
      if (value !== null && !(Number.isFinite(value) && value >= 0)) {
        throw Error('资源数值必须为空或非负数字');
      }
      target[key] = value;
    }
  }

  function validateBook(input) {
    if (input?.schema !== 1 || input.weightVersion !== C.VERSION) {
      throw Error('档案版本不匹配，请保留原档案核对');
    }
    const result = blankBook();
    copyStrings(result.meta, input.meta);
    copyResources(result.limits, input.limits, Object.keys(result.limits));
    for (const {id} of S) copyStrings(result.needs[id], input.needs?.[id]);
    for (const id of C.metricIds) {
      const source = input.metrics?.[id];
      const metric = result.metrics[id];
      copyStrings(metric, source);
      for (const key of ['baseline', 'target', 'actual']) {
        const value = source?.[key];
        if (value !== null && !C.pct(value)) throw Error('指标百分比必须为空或0—100');
        metric[key] = value;
      }
    }
    if (!Array.isArray(input.actions) || input.actions.length > 100 ||
        !Array.isArray(input.decisions) || input.decisions.length > 500) {
      throw Error('方案或决定记录数量无效');
    }
    const ids = new Set();
    result.actions = input.actions.map(action => {
      const id = action?.id;
      if (typeof id !== 'string' || !/^[\w-]{1,80}$/.test(id) || ids.has(id)) {
        throw Error('方案编号无效或重复');
      }
      ids.add(id);
      const next = {
        id, name: '', owner: '', source: '', assumptions: '', risk: '', start: '', end: '',
        cost: null, months: null, staff: null, targets: {},
      };
      copyStrings(next, action);
      copyResources(next, action, ['cost', 'months', 'staff']);
      for (const metricId of C.metricIds) {
        const value = action.targets?.[metricId];
        if (value === undefined) continue;
        if (!C.pct(value)) throw Error('方案目标值无效');
        next.targets[metricId] = value;
      }
      return next;
    });
    result.decisions = input.decisions.map(decision => {
      const {at, reviewer, reason, snapshot} = record(decision);
      if ([at, reviewer, reason].some(value => typeof value !== 'string') ||
          !snapshot || typeof snapshot !== 'object') throw Error('决定记录格式无效');
      return {at, reviewer, reason, snapshot};
    });
    return result;
  }

  function create() {
    return fromBook(blankBook(), {
      schema: KEY,
      sandboxValues: metricMap(() => null),
      needsSummary: stakeMap(() => ({ scope: NEEDS_SCOPE, survey: null })),
      legacy: {},
    });
  }

  function toBook(workspace) {
    return validateBook({
      schema: 1, weightVersion: C.VERSION,
      meta: workspace.meta, limits: workspace.limits,
      needs: stakeMap(id => workspace.needsSummary[id].workbench),
      metrics: metricMap(id => {
        const {target, due, targetReason} = record(workspace.targets[id]);
        return {...workspace.evidence[id], target, due, targetReason};
      }),
      actions: workspace.actions, decisions: workspace.decisions,
    });
  }

  function fromBook(book, workspace = create()) {
    const {meta, needs, metrics, limits, actions, decisions} = validateBook(book);
    return {
      ...workspace,
      meta,
      needsSummary: stakeMap(id => ({
        scope: NEEDS_SCOPE, workbench: needs[id], survey: workspace.needsSummary[id]?.survey ?? null,
      })),
      evidence: metricMap(id => {
        const {target, due, targetReason, ...evidence} = metrics[id];
        return evidence;
      }),
      targets: metricMap(id => {
        const {target, due, targetReason} = metrics[id];
        return {target, due, targetReason};
      }),
      limits, actions, decisions,
    };
  }

  function validate(workspace) {
    if (workspace?.schema !== KEY) throw Error('统一本地档案版本不匹配');
    if (!['meta','sandboxValues','needsSummary','evidence','targets','limits','legacy']
      .every(key => isRecord(workspace[key]))) throw Error('统一本地档案字段缺失');
    const sandboxValues = metricMap(id => {
      const value = workspace.sandboxValues[id];
      if (value !== null && !C.pct(value)) throw Error('情景值必须为空或 0–100 的数字');
      return value;
    });
    const needsSummary = stakeMap(id => {
      const need = workspace.needsSummary[id];
      if (!isRecord(need) || !(need.survey === null || isRecord(need.survey))) {
        throw Error('需求摘要格式无效');
      }
      return { scope: NEEDS_SCOPE, workbench: need.workbench, survey: need.survey };
    });
    const legacy = Object.fromEntries(Object.entries(workspace.legacy).filter(([key]) =>
      key === BOOK_KEY || key === STANDARD_KEY || key.startsWith(SURVEY_PREFIX)));
    return fromBook(toBook({...workspace, needsSummary}), {
      schema: KEY, sandboxValues, needsSummary, legacy,
    });
  }

  function readLegacy(storage) {
    const keys = new Set([BOOK_KEY, STANDARD_KEY]);
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key?.startsWith(SURVEY_PREFIX)) keys.add(key);
    }
    const entries = [];
    for (const key of keys) {
      const raw = storage.getItem(key);
      if (raw === null) continue;
      // Keep malformed or future data in the archive, too.
      try { entries.push([key, JSON.parse(raw)]); }
      catch { entries.push([key, raw]); }
    }
    return Object.fromEntries(entries);
  }

  function fromLegacy(legacy) {
    let workspace = create();
    if (legacy[BOOK_KEY]) {
      try { workspace = fromBook(legacy[BOOK_KEY], workspace); }
      catch { /* The raw record stays in legacy even if it cannot populate the workbench. */ }
    }
    for (const {id} of S) {
      const answers = legacy[SURVEY_PREFIX + id];
      if (isRecord(answers)) {
        workspace.needsSummary[id].survey = {
          source: '平台需求问卷旧记录', answers, highPriority: '',
        };
      }
    }
    const scoring = record(legacy[SURVEY_PREFIX + 'scoring']);
    workspace.sandboxValues = metricMap(id => C.pct(scoring[id]) ? scoring[id] : null);
    // The standard's self-assessment retains its own indicator IDs and scoring rubric.
    workspace.legacy = legacy;
    return workspace;
  }

  function read(storage = root.localStorage) {
    const raw = storage.getItem(KEY);
    const legacy = readLegacy(storage);
    if (raw === null) return fromLegacy(legacy);
    const workspace = validate(JSON.parse(raw));
    workspace.legacy = {...legacy, ...workspace.legacy};
    return workspace;
  }

  function write(workspace, storage = root.localStorage) {
    const next = validate(workspace);
    storage.setItem(KEY, JSON.stringify(next));
    return next;
  }

  function update(change, storage = root.localStorage) {
    return write(change(read(storage)), storage);
  }

  function setSandboxValues(values, storage = root.localStorage) {
    return update(workspace => ({...workspace, sandboxValues: metricMap(id => values[id])}), storage);
  }

  function saveNeeds(id, survey, storage = root.localStorage) {
    if (!S.some(st => st.id === id) || !isRecord(survey)) throw Error('需求摘要格式无效');
    return update(workspace => {
      workspace.needsSummary[id].survey = survey;
      return workspace;
    }, storage);
  }

  const api = { KEY, NEEDS_SCOPE, create, read, write, update, validate,
    blankBook, validateBook, fromBook, toBook, setSandboxValues, saveNeeds };
  if (commonJS) module.exports = api;
  else root.OpenFlowBus = api;
})(typeof window !== 'undefined' ? window : globalThis);
