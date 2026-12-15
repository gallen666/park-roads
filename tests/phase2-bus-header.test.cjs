const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const Bus = require('../workspace-bus.js');
const Book = require('../book-core.js');

const bookKey = 'openflowone_book_20261018';
const standardKey = 'openflowone.park-standard.004.2026.draft.v1';
const surveyKey = 'park_roads_survey_gov';
const read = file => readFileSync(join(__dirname, '..', file), 'utf8');
const scores = value => Object.fromEntries(Book.metricIds.map(id => [id, value]));

function storage(initial = {}) {
  const entries = new Map(Object.entries(initial));
  return {
    entries,
    get length() { return entries.size; },
    key: index => [...entries.keys()][index],
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
  };
}

test('workspace has 35 indicators, seven need records, and lossless project round trips', () => {
  const local = storage();
  const empty = Bus.read(local);
  assert.equal(empty.schema, 'openflowone.park.workspace.v2');
  assert.equal(empty.schema, Bus.KEY);
  assert.deepEqual(empty.sandboxValues, scores(null));
  assert.equal(Object.keys(empty.needsSummary).length, 7);
  assert.equal(Object.keys(empty.evidence).length, 35);
  assert.equal(Object.keys(empty.targets).length, 35);
  const project = Bus.toBook(empty);
  project.meta.park = '测试园区';
  project.metrics.gov_env = {...project.metrics.gov_env, raw: '0 件', source: '清单', owner: '核对人',
    observedAt: '2026-12-15', method: '人工输入', quality: '已核验',
    baseline: 0, target: 100, targetReason: '测试目标', due: '2027-01-01', actual: 15.75};
  project.limits.budget = 0;
  project.actions = [{id:'plan-1', name:'方案', owner:'', source:'', assumptions:'', risk:'', start:'',
    end:'', cost:0, months:null, staff:null, targets:{gov_env:0}}];
  project.decisions = [{at:'2026-12-15', reviewer:'复核人', reason:'保留快照', snapshot:{baseline:0}}];
  Bus.update(workspace => Bus.fromBook(project, workspace), local);
  Bus.setSandboxValues({...scores(61.5), gov_env:0}, local);
  const saved = Bus.read(local);
  assert.deepEqual(Bus.toBook(saved), project);
  assert.equal(saved.evidence.gov_env.actual, 15.75);
  assert.equal(saved.targets.gov_env.target, 100);
  assert.equal(saved.sandboxValues.gov_env, 0);
  assert.equal(saved.sandboxValues.gov_inf, 61.5);
  const prior = local.getItem(Bus.KEY);
  assert.throws(() => Bus.setSandboxValues(scores('60'), local), /情景值/);
  assert.equal(local.getItem(Bus.KEY), prior);
});

test('reads all three legacy sources together, keeping the exact legacy storage entries', () => {
  const book = Bus.blankBook();
  book.meta.park = '旧书稿项目';
  book.needs.gov.text = '政策兑现';
  book.metrics.gov_env.baseline = 0;
  book.extra = {unmapped: ['保留']};
  const draft = {project:'旧自评项目', period:'第四季度', rubric:'本地旧量表',
    rows:{gov_env:{score:'99', observation:'原始材料', source:'文件', basis:'旧量表'}}};
  const old = {
    [bookKey]: ' '+JSON.stringify(book),
    [surveyKey]: '{"0":0,"1":3}',
    park_roads_survey_scoring: '{"gov_env":81}',
    park_roads_survey_ahp: '{"0":1}',
    park_roads_survey_com: '旧内容损坏',
    [standardKey]: JSON.stringify(draft)+' ',
  };
  const local = storage(old);
  const view = Bus.read(local);
  assert.deepEqual(Object.fromEntries(local.entries), old, 'reading did not write a migration key');
  assert.equal(view.meta.park, book.meta.park);
  assert.equal(view.needsSummary.gov.workbench.text, '政策兑现');
  assert.deepEqual(view.needsSummary.gov.survey.answers, {0:0,1:3});
  assert.deepEqual(view.legacy[bookKey], book);
  assert.deepEqual(view.legacy[standardKey], draft);
  assert.deepEqual(view.legacy.park_roads_survey_ahp, {0:1});
  assert.equal(view.legacy.park_roads_survey_com, old.park_roads_survey_com);
  assert.equal(view.evidence.gov_env.baseline, 0);
  assert.equal(view.sandboxValues.gov_env, 81);
  Bus.setSandboxValues(scores(35), local);
  Bus.saveNeeds('gov', {source:'问卷', answers:[{optionIndex:3}], highPriority:'优先改善政策兑现'}, local);
  assert.deepEqual(Object.fromEntries([...local.entries].filter(([key]) => key !== Bus.KEY)), old);
  assert.deepEqual(Bus.read(local).legacy[standardKey], draft);
});

test('needs references and legacy standard inputs cannot populate book or sandbox performance', () => {
  const local = storage({
    [surveyKey]: '{"0":100,"gov_env":100}',
    [standardKey]: '{"rows":{"gov_env":{"score":"100"}}}',
  });
  const before = Bus.read(local);
  const saved = Bus.saveNeeds('gov', {answers:{gov_env:100}, highPriority:'100% 优先',
    scope:'其他', sandboxValues:scores(100)}, local);
  assert.equal(saved.needsSummary.gov.scope, Bus.NEEDS_SCOPE);
  assert.deepEqual(saved.sandboxValues, scores(null));
  assert.deepEqual(Book.evaluate(Bus.toBook(saved)), Book.evaluate(Bus.toBook(before)));
  assert.equal(Book.evaluate(Bus.toBook(saved)).baseline.total, null);
  assert.throws(() => Bus.saveNeeds('scoring', {}, local));
});

test('browser bus dependency order and sticky-header offset are wired into both entry paths', () => {
  const html = read('index.html');
  for (const page of [html, read('book-workbench.html')]) {
    const ctx = vm.createContext({});
    ctx.window = ctx;
    const scripts = page.matchAll(/<script src="((?:book-data|openflow-core|book-core|workspace-bus)\.js)"><\/script>/g);
    for (const [, source] of scripts) vm.runInContext(read(source), ctx);
    assert.equal(ctx.OpenFlowBus.create().schema, Bus.KEY);
  }
  assert.match(html, /\.topbar\{[^}]*position:sticky;top:0[^}]*display:grid/);
  assert.match(html, /\.topbar nav\{[^}]*overflow-x:auto/);
  assert.match(html, /\.section,\.scen-lib,\.top-strip,\.dtsi-headline\{scroll-margin-top:calc\(var\(--topbar-h\)/);
  assert.match(html, /new ResizeObserver\(syncTopbarHeight\)\.observe\(topbar\)/);
  assert.match(html, /getBoundingClientRect\(\)\.height/);
  assert.match(html, /scrollTo\(\{top:0,behavior:'instant'\}\)/);
  assert.match(html, /loadFromURL\(fragment\)/);
  const result = html.slice(html.indexOf('function showNeedsResult('), html.indexOf('function renderScoring('));
  assert.match(result, /if\(complete\)/);
  assert.match(result, /OpenFlowBus\.saveNeeds\(s\.id/);
  assert.doesNotMatch(result, /state\[|applyState\(|BookCore\.score\(/);
});
