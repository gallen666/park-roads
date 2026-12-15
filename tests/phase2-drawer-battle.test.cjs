const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const Book = require('../book-core.js');
const Bus = require('../workspace-bus.js');
const Studio = require('../sandbox-studio.js');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const html = read('index.html');
const scores = value => Object.fromEntries(Book.metricIds.map(id => [id, value]));
const link = (values, prefix = 'https://example.test/#sandbox?s=') =>
  prefix + encodeURIComponent(values.join(','));
const uniform = value => Book.metricIds.map(() => value);

function storage(initial = {}) {
  const entries = new Map(Object.entries(initial));
  return {
    get length() { return entries.size; },
    key: i => [...entries.keys()][i],
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
  };
}

test('drawer patches the matching workbench metric, preserves existing evidence and legacy keys', () => {
  const book = Bus.blankBook();
  book.metrics.gov_env.baseline = 24;
  book.metrics.gov_env.actual = 72;
  book.metrics.gov_env.targetReason = '既有协商记录';
  book.meta.decisionStatus = '已人工确认';
  const key = 'openflowone_book_20261018';
  const legacy = JSON.stringify(book);
  const local = storage({[key]: legacy});
  assert.equal(Studio.readIndicator('gov_env', local).baseline, 24);
  assert.equal(local.getItem(Bus.KEY), null, 'opening is read-only');

  const patch = {raw: '0 件', source: '<台账>', observedAt: '2026-12-15', owner: '核对人',
    method: '人工换算', quality: '已核验', target: 0, actual: 100};
  Studio.saveIndicator('gov_env', patch, local);
  const roundtrip = Bus.toBook(Bus.read(local));
  assert.deepEqual(roundtrip.metrics.gov_env, {...book.metrics.gov_env, ...patch, actual: 72});
  assert.equal(roundtrip.meta.decisionStatus, '待确认');
  assert.deepEqual(roundtrip.metrics.gov_inf, book.metrics.gov_inf);
  assert.equal(local.getItem(key), legacy);
  assert.deepEqual(Bus.read(local).sandboxValues, scores(null));

  Bus.update(workspace => {
    workspace.evidence.gov_env.source = '来自工作台的更新';
    return workspace;
  }, local);
  Studio.saveIndicator('gov_env', {target: null}, local);
  assert.equal(Studio.readIndicator('gov_env', local).source, '来自工作台的更新');
  assert.equal(Studio.readIndicator('gov_env', local).target, null);
  const saved = local.getItem(Bus.KEY);
  assert.throws(() => Studio.saveIndicator('gov_env', {quality: '演示'}, local), /待核验/);
  assert.throws(() => Studio.saveIndicator('gov_env', {target: 101}, local), /百分比/);
  assert.throws(() => Studio.saveIndicator('unknown', {}, local), /未知指标/);
  assert.equal(local.getItem(Bus.KEY), saved);
});

test('battle uses book DTSI and raw seven-party spread and identifies all and only declining subjects', () => {
  const a = scores(60), b = {...scores(60), gov_env: 30, a_appr: 65, c_acc: 59};
  const result = Studio.compare({values: a}, {values: b});
  assert.equal(result.A.total, Book.score(a).total);
  assert.equal(result.B.total, Book.score(b).total);
  assert.equal(result.A.gap, '0');
  assert.equal(result.B.gap, '16.125');
  assert.equal(result.changes.length, 7);
  assert.deepEqual(result.changes.filter(({harmed}) => harmed).map(({id}) => id), ['gov', 'com']);
  assert.equal(result.changes[0].delta, -13.32);
  assert.equal(result.changes[1].delta, 2.805);
  assert.equal(result.changes.find(({id}) => id === 'res').delta, 0);
  assert.throws(() => Studio.compare({values: {}}, {values: b}), /35 项/);
});

test('resource limits check budget, months and person-months, including zero and missing data', () => {
  const limits = {budget: 20, months: 4, staff: 0};
  const demandA = {budget: 20, months: 3, staff: 0};
  const demandB = {budget: null, months: 5, staff: 0};
  const result = Studio.compare({values: scores(50), demand: demandA}, {values: scores(50), demand: demandB}, limits);
  assert.equal(result.resourcesA.feasible, true);
  assert.equal(result.resourcesB.feasible, false);
  assert.deepEqual(result.resourcesB.rows.map(({feasible}) => feasible), [null, false, true]);
  assert.equal(Studio.checkResources(demandA, {}).feasible, null);
  assert.equal(Studio.checkResources({...demandA, months: -1}, limits).feasible, null);
});

test('consensus accepts current share links and query links and ranks the five largest ranges', () => {
  const first = uniform(25);
  const second = uniform(25);
  second.splice(0, 6, 30, 55, 45, 50, 35, 15);
  const result = Studio.consensus([link(first), link(second, 'https://example.test/?s=')].join('\n'));
  assert.equal(result.proposals.length, 2);
  assert.equal(result.proposals[0].gap, '0');
  assert.equal(result.proposals[0].total, Book.score(scores(25)).total);
  assert.deepEqual(result.top.map(({id, gap}) => [id, gap]), [1, 3, 2, 4, 5]
    .map((i, order) => [Book.metricIds[i], [30, 25, 20, 10, 10][order]]));
  assert.equal(result.mean.gov_inf, 40);
  assert.equal(Object.keys(result.mean).length, 35);
  assert.equal(result.summary.total, Book.score(result.mean).total);
  const demo = Studio.demoLinks('https://example.test/site/?other=1#workshop');
  assert.equal(new Set(demo).size, 7);
  assert.equal(Studio.consensus(demo.join('\n')).proposals.length, 7);
  assert.equal(Studio.parseProposal(link(uniform(0), 'file:///local/index.html#sandbox?s=')).gov_env, 0);
});

test('consensus rejects malformed links and missing, duplicate or invalid values as a batch', () => {
  const valid = link(uniform(50));
  const invalidLinks = [
    'no link', 'https://example.test/#sandbox', valid + '&s=1',
    link(uniform(0), 'ftp://example.test/?s='), link(uniform(50).slice(1)),
    ...['', '  ', 'Infinity', 'NaN', '-1', '101', '100.00000000000000001', '0x10'].map(value =>
      link([value, ...uniform(50).slice(1)])),
  ];
  for (const invalid of invalidLinks) {
    assert.throws(() => Studio.consensus(valid + '\n\n' + invalid), /第 3 行/, invalid);
  }
  assert.throws(() => Studio.consensus(valid), /2–7/);
  assert.throws(() => Studio.consensus(Array(8).fill(valid).join('\n')), /2–7/);
});

function fixture() {
  const elements = new Map();
  function element(id) {
    const handlers = new Map();
    const fields = new Map();
    return {
      id, value: '', hidden: true, dataset: {}, textContent: '', innerHTML: '',
      validity: {valid: true},
      elements: {namedItem(name) {
        if (!fields.has(name)) fields.set(name, {value: '', validity: {valid: true}});
        return fields.get(name);
      }},
      addEventListener: (type, handler) => handlers.set(type, handler),
      fire(type, props = {}) { handlers.get(type)?.({target: this, preventDefault() {}, ...props}); },
      focus() { this.focused = true; },
      setAttribute(name, value) { this[name] = value; },
      showModal() { this.open = true; },
      close() { this.open = false; },
    };
  }
  for (const [, id] of html.matchAll(/\bid="(studio-[\w-]+)"/g)) elements.set(id, element(id));
  const byId = id => elements.get(id);
  const document = element('document');
  const openers = [element('toolbar'), element('workshop')];
  const closer = element('close');
  closer.closest = () => byId('studio-consensus');
  document.getElementById = byId;
  document.querySelectorAll = selector => selector === '[data-studio-consensus]' ? openers : [closer];
  document.defaultView = element('window');
  return {document, byId, openers, closer};
}

test('browser bundle exports OpenFlowStudio and mounts usable drawer, battle and consensus controls', () => {
  const browser = vm.createContext({URL, URLSearchParams});
  browser.window = browser;
  const sources = [...html.matchAll(/<script src="((?:book-data|openflow-core|book-core|workspace-bus|sandbox-studio)\.js)"><\/script>/g)]
    .map(match => match[1]);
  assert.deepEqual(sources.slice(-2), ['workspace-bus.js', 'sandbox-studio.js']);
  for (const source of sources) vm.runInContext(read(source), browser);

  const {document, byId, openers, closer} = fixture();
  const local = storage();
  Bus.update(workspace => ({...workspace, limits: {budget: 20, months: 4, staff: 9}}), local);
  let current = scores(60), applied;
  browser.OpenFlowStudio.mount({
    document, storage: local, readValues: () => current, applyMean: values => { applied = values; },
    notify: message => assert.match(message, /已将 35 项/), shareBase: 'https://example.test/#workshop',
    presets: {A: {values: scores(45), label: 'M36'}, B: {values: scores(65), label: '飞轮'}},
  });

  const drawer = byId('studio-drawer');
  document.fire('click', {target: {closest: () => ({dataset: {studioEvidence: 'gov_env'}})}});
  assert.equal(drawer.open, true);
  assert.match(byId('studio-indicator').textContent, /数字经济发展环境/);
  const form = byId('studio-evidence-form');
  form.elements.namedItem('raw').value = '示例';
  form.elements.namedItem('target').value = '0';
  form.fire('submit');
  assert.equal(Bus.toBook(Bus.read(local)).metrics.gov_env.target, 0);
  assert.equal(Studio.readIndicator('gov_env', local).raw, '示例');

  byId('studio-battle-toggle').fire('click');
  assert.equal(byId('studio-battle').hidden, false);
  assert.equal(byId('studio-battle-toggle')['aria-expanded'], 'true');
  byId('studio-save-A').fire('click');
  current = scores(30);
  byId('studio-save-B').fire('click');
  const battleResults = byId('studio-battle-results');
  assert.match(battleResults.innerHTML, /studio-harmed[^>]*>\-30 · 受损方/);
  byId('studio-load-pair').fire('click');
  assert.match(byId('studio-battle-status').textContent, /M36.*飞轮/);
  const resources = byId('studio-resource-form');
  resources.elements.namedItem('A-budget').value = '25';
  resources.fire('input');
  assert.match(battleResults.innerHTML, /25 · 超限/);

  openers[0].fire('click');
  assert.equal(byId('studio-consensus').open, true);
  closer.fire('click');
  assert.equal(byId('studio-consensus').open, false);
  openers[1].fire('click');
  byId('studio-demo').fire('click');
  assert.match(byId('studio-consensus-results').innerHTML, /共识均值方案.*分歧最大 Top 5/);
  assert.equal(byId('studio-apply-mean').disabled, false);
  byId('studio-proposals').value += '\ninvalid';
  byId('studio-proposals').fire('input');
  byId('studio-consensus-form').fire('submit');
  assert.equal(byId('studio-apply-mean').disabled, true);
  assert.equal(byId('studio-consensus-results').innerHTML, '');
  byId('studio-demo').fire('click');
  byId('studio-apply-mean').fire('click');
  assert.equal(byId('studio-consensus').open, false);
  assert.equal(Object.keys(applied).length, 35);
});

test('page connects both evidence and both meeting entrances and keeps studio free of standard bands', () => {
  const studio = read('sandbox-studio.js');
  const workbench = read('book-workbench.js');
  assert.match(html, /id="sandbox_actions"[\s\S]*?id="studio-battle-toggle"[\s\S]*?data-studio-consensus/);
  assert.match(html, /<section id="workshop"[\s\S]*?data-studio-consensus/);
  assert.match(html, /function buildSandbox\(\)[\s\S]*?data-studio-evidence="\$\{idc.id\}"/);
  assert.match(html, /id="studio-detail-evidence" data-studio-evidence/);
  assert.match(html, /getElementById\('studio-detail-evidence'\)\.dataset\.studioEvidence = idc\.id/);
  assert.match(html, /<dialog id="studio-drawer"/);
  assert.match(html, /width:min\(420px,100%\)/);
  assert.match(html, /\.studio-drawer\{width:100%\}/);
  assert.match(html, /if\(document\.querySelector\('\.studio-dialog\[open\]'\)\) return;\s*if\(e\.key==='Escape'\)/);
  assert.match(html, /applyMean: loadWorkspaceScenario/);
  assert.match(html, /静态差额，非因果预测/);
  assert.equal((workbench.match(/function save\(/g) || []).length, 1);
  assert.match(workbench, /B\.update\(workspace => B\.fromBook\(project, workspace\)\)/);
  assert.doesNotMatch(studio, /PROFILES\.standard|gapBand|团标|L[1-5]|[六6]\s*档/);
  for (const id of ['studio-battle', 'studio-drawer', 'studio-consensus']) {
    const start = html.indexOf('id="' + id + '"');
    const end = html.indexOf(id === 'studio-battle' ? '</section>' : '</dialog>', start);
    assert.doesNotMatch(html.slice(start, end), /团标|L[1-5]|[六6]\s*档/);
  }
});
