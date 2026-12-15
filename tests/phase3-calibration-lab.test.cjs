const assert = require('node:assert/strict');
const { createHash, webcrypto } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const Engine = require('../calibration-lab/calibration-engine.js');
const dictionary = require('../calibration-lab/calibration-dictionary-v1.json');
const book = require('../book-data.js');
const { xflowPrototype, planA } = dictionary;
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

function sorted(value) {
  if (Array.isArray(value)) return value.map(sorted);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, sorted(value[key])]));
}

function signedDictionary(updated) {
  const { contentSha256, ...payload } = updated;
  return {
    ...payload,
    contentSha256: createHash('sha256').update(JSON.stringify(sorted(payload)), 'utf8').digest('hex')
  };
}

function config(target = 50) {
  return {
    targets: Object.fromEntries(xflowPrototype.roles.map(role => [role, target])),
    targetGain: 0,
    targetLoss: 0,
    feedback: Object.fromEntries(xflowPrototype.edges.map(edge => [edge.id, { strength: 0, delayMonths: 0 }]))
  };
}

function planInput(value) {
  return {
    value,
    bottomLines: Object.fromEntries(Object.keys(planA.bottomLines).map(key => [key, false])),
    minimumSafeguards: Object.fromEntries(Object.keys(planA.minimumSafeguards).map(key => [key, true]))
  };
}

const m0 = { gov: 80, asset: 70, ops: 30, biz: 20, res: 60, tal: 10, com: 40 };

test('portable dictionary hash covers the content, ignores key ordering and rejects changes', async () => {
  assert.equal(signedDictionary(dictionary).contentSha256, dictionary.contentSha256);
  assert.equal(await Engine.verifyDictionaryIntegrity(sorted(dictionary)), true);
  const changed = structuredClone(dictionary);
  changed.indicators[0].name += '修改';
  await assert.rejects(Engine.verifyDictionaryIntegrity(changed), /SHA-256/);
  changed.contentSha256 = null;
  await assert.rejects(Engine.verifyDictionaryIntegrity(changed), /SHA-256/);
  await assert.rejects(Engine.verifyDictionaryIntegrity({ ...dictionary, bookWeightVersion: 'wrong' }), /version/);
});

test('full-model counts, source group counts and empty slots are enforced even after rehashing', async () => {
  const full = dictionary.xflowFullModel;
  assert.deepEqual([full.states.length, full.flows.length, full.auxiliaries.length, full.parameters.length], [47, 63, 112, 45]);
  for (const [group, expected] of Object.entries({ literature: 12, case_calibration: 18, expert_judgment: 10, sensitivity_assumption: 5 })) {
    assert.equal(full.parameters.filter(slot => slot.group === group).length, expected);
  }
  for (const slot of full.parameters) {
    assert.equal(slot.value, null);
    assert.equal(slot.status, 'pending_calibration');
  }
  for (const field of ['states', 'flows', 'auxiliaries', 'parameters']) {
    const wrongCount = structuredClone(dictionary);
    wrongCount.xflowFullModel[field].pop();
    await assert.rejects(Engine.verifyDictionaryIntegrity(signedDictionary(wrongCount)), /slots/);
  }

  const mutations = [
    [bad => { bad.xflowFullModel.parameters[0].value = 0; }, /must remain null/],
    [bad => { bad.xflowFullModel.parameters[0].uncertainty95 = [0, 1]; }, /must remain null/],
    [bad => { bad.xflowFullModel.parameters[0].default = 1; }, /exactly these fields/],
    [bad => { bad.xflowFullModel.parameters[0].group = 'expert_judgment'; }, /Parameter group/],
    [bad => { bad.xflowFullModel.states[0].initialValue = 50; }, /unverified variable/],
    [bad => { bad.xflowFullModel.flows[0].name = 'Fabricated'; }, /unverified variable/],
    [bad => { bad.xflowFullModel.auxiliaries[1].slotId = 'A-001'; }, /slot ID/],
    [bad => { bad.indicators[0].subWeights = [0.5, 0.5]; }, /pending/],
    [bad => { bad.indicators[0].anchors.L = 0; }, /pending/],
    [bad => { bad.xflowPrototype.isFullModel = true; }, /structure/],
    [bad => { bad.xflowPrototype.edges.at(-1).sign = 1; }, /structure/],
    [bad => { bad.planA.activeLevels = []; }, /reference-only/],
    [bad => { delete bad.planA.bottomLines.missingFilledWith50; }, /safeguards/]
  ];
  for (const [change, pattern] of mutations) {
    const bad = structuredClone(dictionary);
    change(bad);
    await assert.rejects(Engine.verifyDictionaryIntegrity(signedDictionary(bad)), pattern);
  }
});

test('all 35 indicator names and weights exactly match the book; every fixture is executable', () => {
  const actual = dictionary.indicators.map(({ id, name, roleId, roleName, roleWeight, weight }) =>
    [id, name, roleId, roleName, roleWeight, weight]);
  const expected = book.flatMap(stake => stake.indicators.map(item =>
    [item.id, item.name, stake.id, stake.name, stake.stakeWeight, item.w]));
  assert.deepEqual(actual, expected);
  assert.deepEqual([...new Set(dictionary.indicators.map(item => item.ruleType))].sort(), ['R1', 'R2', 'R3', 'R4', 'R5', 'R6']);
  for (const spec of dictionary.indicators) {
    assert.deepEqual(spec.anchors, { L: null, U: null, status: 'pending_calibration' });
    assert.equal(spec.subWeights, null);
    assert.ok(spec.observation.length > 0 && spec.observationNotes.length > 0);
    const { synthetic, testSpec, cases } = spec.boundaryExamples;
    assert.equal(synthetic, true);
    const approved = { ...spec, ...testSpec };
    assert.throws(() => Engine.convertIndicator(spec, cases[0].input), /signed-off anchors/);
    for (const fixture of cases) {
      const run = () => Engine.convertIndicator({ ...approved, ...fixture.specOverride }, fixture.input);
      if (fixture.expected.error) {
        assert.throws(run, TypeError, `${spec.id} ${fixture.label}`);
      } else {
        const result = run();
        assert.ok(Math.abs(result.rawValue - fixture.expected.rawValue) < 1e-10);
        assert.equal(result.boundary, fixture.expected.boundary);
        assert.equal(result.outOfBounds, fixture.expected.boundary !== 'within');
      }
    }
  }
});

test('conversions implement direction, denominators, approved anchors, and explicit composite weights', () => {
  const getSpec = rule => {
    const spec = dictionary.indicators.find(item => item.ruleType === rule);
    return { ...spec, ...spec.boundaryExamples.testSpec };
  };
  const score = (ruleType, input, override = {}) =>
    Engine.convertIndicator({ ...getSpec(ruleType), ...override }, input);
  assert.equal(score('R1', { numerator: 1, denominator: 4 }).normalized, 25);
  assert.throws(() => score('R1', { numerator: 1, denominator: -4 }), /positive/);
  assert.throws(() => score('R1', { numerator: null, denominator: 4 }), /finite number/);
  assert.throws(() => score('R1', { numerator: '0', denominator: 4 }), /finite number/);
  assert.deepEqual(score('R2', { value: 25 }), { rawValue: 25, normalized: -25, outOfBounds: true, boundary: 'above' });
  assert.deepEqual(score('R2', { value: -5 }), { rawValue: -5, normalized: 125, outOfBounds: true, boundary: 'below' });
  assert.equal(score('R2', { value: 5 }, { direction: 'positive' }).normalized, 25);
  assert.throws(() => score('R2', { value: 5 }, { anchors: { L: 5, U: 5, status: 'signed_off' } }), /L/);
  assert.equal(score('R3', { numerator: 4, denominator: 2 }).normalized, 40);
  assert.equal(score('R4', { mean: 1, kind: 'performance' }).normalized, 25);
  assert.throws(() => score('R4', { mean: 1, kind: 'preference' }), /preference/);
  assert.equal(score('R5', { components: { a: 0, b: 100 } }).normalized, 70);
  assert.throws(() => score('R5', { components: { a: 10 } }), /exactly these fields/);
  assert.throws(() => score('R5', { components: { a: 10, b: 90 } }, {
    subWeights: { status: 'signed_off', weights: { a: 0.3, b: 0.3 } }
  }), /sum to 1/);
  assert.throws(() => score('R5', { components: { a: 10, b: 90 } }, {
    subWeights: { status: 'pending_calibration', weights: { a: 0.5, b: 0.5 } }
  }), /signed-off subweights/);
  assert.equal(score('R6', { numerator: -1, denominator: 5 }).normalized, 0);
  assert.equal(score('R6', { numerator: 6, denominator: 5 }).normalized, 100);
  assert.equal(score('R6', { numerator: 10, denominator: 5 }).outOfBounds, true);
  assert.throws(() => score('R6', { numerator: 10, denominator: 0 }), /positive/);
});

test('prototype rejects each missing or invalid initial observation without filling it', () => {
  for (const role of xflowPrototype.roles) {
    for (const value of [undefined, null, '', '50', -1, 101, NaN, Infinity]) {
      const invalid = { ...m0, [role]: value };
      if (value === undefined) delete invalid[role];
      assert.throws(() => Engine.simulatePrototype(invalid, config()), /M0/);
    }
  }
  assert.throws(() => Engine.simulatePrototype({ ...m0, extra: 0 }, config()), /Observed M0/);
  assert.throws(() => Engine.simulatePrototype(m0), /assumptions/);
  const scenario = config();
  scenario.feedback.policy_operations.delayMonths = 0.125;
  assert.throws(() => Engine.simulatePrototype(m0, scenario), /multiple of 0.25/);
});

test('prototype compares all seven states on aligned times, preserves endpoints, and uses both feedback signs', () => {
  const extremes = { ...m0, gov: 0, asset: 100 };
  const flat = Engine.simulatePrototype(extremes, config());
  assert.equal(flat.maxAbsDiff, 0);
  for (const track of [flat.primary, flat.comparison]) {
    assert.deepEqual(track.trajectory[0], { month: 0, states: extremes });
    assert.deepEqual(track.trajectory.at(-1).states, extremes);
  }

  const scenario = config(55);
  scenario.targetGain = 0.05;
  scenario.targetLoss = 0.05;
  for (const edge of xflowPrototype.edges) scenario.feedback[edge.id] = { strength: 5, delayMonths: 0.25 };
  const result = Engine.simulatePrototype(m0, scenario);
  assert.equal(result.isFullModel, false);
  assert.equal(result.months, 36);
  assert.equal(result.primary.dt, 0.25);
  assert.equal(result.comparison.dt, 0.125);
  assert.equal(result.primary.trajectory.length, 145);
  assert.equal(result.comparison.trajectory.length, 289);
  assert.deepEqual(result.primary.trajectory[0].states, m0);
  assert.equal(result.primary.trajectory.at(-1).month, 36);
  assert.equal(result.comparison.trajectory.at(-1).month, 36);

  const withoutFeedback = config(55);
  withoutFeedback.targetGain = scenario.targetGain;
  withoutFeedback.targetLoss = scenario.targetLoss;
  const baseline = Engine.simulatePrototype(m0, withoutFeedback).primary.trajectory[1];
  const first = result.primary.trajectory[1];
  assert.ok(first.states.tal > baseline.states.tal);
  assert.ok(first.outflows.ops > baseline.outflows.ops);
  assert.ok(first.outflows.biz > baseline.outflows.biz);
  assert.equal(first.feedback.policy_operations.rate, 4);
  assert.equal(first.feedback.recruitment_congestion.rate, 2);
  assert.equal(first.feedback.compliance_burden.rate, 3);
  assert.equal(result.primary.trajectory[2].feedback.policy_operations.rate, 4);
  assert.notEqual(result.primary.trajectory[3].feedback.policy_operations.rate, 4);
  const noCongestion = Engine.simulatePrototype({ ...m0, asset: 0 }, scenario);
  assert.equal(noCongestion.primary.trajectory[1].feedback.recruitment_congestion.rate, 0);

  let expectedDiff = 0;
  for (const [i, point] of result.primary.trajectory.entries()) {
    for (const role of xflowPrototype.roles) {
      expectedDiff = Math.max(expectedDiff, Math.abs(point.states[role] - result.comparison.trajectory[i * 2].states[role]));
    }
  }
  assert.equal(result.maxAbsDiff, expectedDiff);
  assert.ok(result.maxAbsDiff > 0);
  for (const track of [result.primary, result.comparison]) {
    assert.ok(track.trajectory.every(point => Object.values(point.states).every(value => value >= 0 && value <= 100)));
  }
  assert.doesNotMatch(JSON.stringify(result), /rating|certif|\bL[1-5]\b/i);
});

test('Plan A enforces all three D05 bottom lines and each minimum safeguard', () => {
  assert.deepEqual(planA.bottomLines, {
    missingFilledWith50: '缺失不补50。',
    preferenceUsedAsPerformance: '不将需求偏好折成绩效。',
    certificationRequested: '未具备证据与独立复核前不作认证。'
  });
  assert.equal(Engine.validatePlanA(planInput(50)).passesResearchChecks, true);
  for (const key of Object.keys(planA.bottomLines)) {
    for (const invalid of [undefined, true, 'false']) {
      const input = planInput(50);
      input.bottomLines[key] = invalid;
      const result = Engine.validatePlanA(input);
      assert.deepEqual(result.failedBottomLines, [key]);
      assert.equal(result.passesResearchChecks, false);
      assert.equal(result.certificationIssued, false);
    }
  }
  for (const key of Object.keys(planA.minimumSafeguards)) {
    const input = planInput(95);
    delete input.minimumSafeguards[key];
    const result = Engine.validatePlanA(input);
    assert.deepEqual(result.failedSafeguards, [key]);
    assert.equal(result.passesResearchChecks, false);
    assert.equal(result.certificationIssued, false);
  }
  assert.throws(() => Engine.validatePlanA(planInput(null)), /finite number/);
});

test('reference-only Plan A tests all ±1/±2 perturbations against unrounded input', () => {
  assert.deepEqual(planA.referenceBounds, [45, 60]);
  assert.equal(planA.activeLevels, null);
  for (const reference of planA.referenceBounds) {
    for (const value of [reference - 2, reference - 0.001, reference, reference + 1.999]) {
      const result = Engine.validatePlanA(planInput(value));
      const check = result.referenceChecks.find(item => item.reference === reference);
      assert.equal(result.stable, false);
      assert.equal(result.passesResearchChecks, false);
      assert.equal(check.meetsReference, value >= reference);
      assert.deepEqual(check.trials.map(item => item.delta), [-2, -1, 1, 2]);
      assert.deepEqual(check.trials.map(item => item.meetsReference), [-2, -1, 1, 2].map(delta => value >= reference + delta));
      assert.doesNotMatch(JSON.stringify(result), /\bL[1-5]\b|"(?:level|rating)"/i);
    }
    assert.equal(Engine.validatePlanA(planInput(reference - 2.001)).stable, true);
    assert.equal(Engine.validatePlanA(planInput(reference + 2)).stable, true);
  }
});

test('browser export verifies the same dictionary using Web Crypto', async () => {
  const window = { crypto: webcrypto };
  vm.runInNewContext(read('calibration-lab/calibration-engine.js'), { window, TextEncoder });
  assert.equal(await window.OpenFlowCalibration.verifyDictionaryIntegrity(dictionary), true);
  assert.deepEqual(Object.keys(window.OpenFlowCalibration), Object.keys(Engine));
});

test('lab is an isolated noindex page with local assets and only the book design entry', () => {
  const directory = path.join(__dirname, '../calibration-lab');
  const lab = fs.readdirSync(directory).map(name => read('calibration-lab/' + name));
  const html = read('calibration-lab/index.html');
  assert.match(html, /<meta name="robots" content="noindex,nofollow">/);
  assert.match(html, /class="notice">研究草稿 · 非预测 · 非评级/);
  assert.match(html, /position:\s*sticky/);
  assert.match(html, /src="calibration-engine\.js"/);
  assert.match(html, /src="calibration-lab\.js"/);
  assert.match(html, /href="calibration-dictionary-v1\.json"/);
  assert.doesNotMatch(lab.join('\n'), /book-core\.js|openflow-core\.js|\bL[1-5]\b|(?:src|href)=["'](?:https?:)?\/\//i);
  assert.match(read('book-design.html'), /href="calibration-lab\/"/);
  assert.doesNotMatch(read('index.html'), /calibration-lab/);
  const { planA: _, ...otherData } = dictionary;
  assert.doesNotMatch(JSON.stringify(otherData), /referenceBounds|activeLevels|45%|60%/);
  assert.doesNotMatch(read('book-core.js'), /calibration-lab|calibration-dictionary/);
  assert.doesNotMatch(read('openflow-core.js'), /calibration-lab|calibration-dictionary/);
  assert.match(read('scripts/verify_site.py'), /"calibration-lab\/calibration-engine\.js"/);
});

test('page keeps forms locked on a bad hash and connects all three calculations on a verified dictionary', async () => {
  function element(tag) {
    return {
      tag, children: [], listeners: {}, value: '', checked: false, disabled: true, hidden: true,
      append(...children) {
        this.children.push(...children);
        if (children[0]?.tag === 'option' && this.value === '') this.value = children[0].value;
      },
      querySelector(selector) {
        return (this.nodes ??= {})[selector] ??= element(selector);
      },
      addEventListener(type, fn) { this.listeners[type] = fn; }
    };
  }

  async function load(dict) {
    const html = read('calibration-lab/index.html');
    const nodes = new Map([...html.matchAll(/ id="([^"]+)"/g)].map(([, id]) => [id, element(id)]));
    const dynamicNode = root => root.children.flatMap(child =>
      typeof child === 'object' ? [child, ...dynamicNode(child)] : []);
    const document = {
      getElementById: id => nodes.get(id) ?? dynamicNode(nodes.get('safeguards')).find(node => node.id === id),
      createElement: tag => element(tag)
    };
    vm.runInNewContext(read('calibration-lab/calibration-lab.js'), {
      document, window: { OpenFlowCalibration: Engine, document },
      fetch: async resource => {
        assert.equal(resource, 'calibration-dictionary-v1.json');
        return { ok: true, json: async () => dict };
      }
    });
    await new Promise(resolve => setImmediate(resolve));
    return document.getElementById;
  }

  const invalid = await load({ ...dictionary, contentSha256: '0'.repeat(64) });
  assert.match(invalid('dictionary-status').textContent, /试算入口保持关闭/);
  for (const id of ['prototype', 'indicator', 'plan']) {
    assert.equal(invalid(id).querySelector('fieldset').disabled, true);
  }

  const ui = await load(dictionary);
  const submit = id => ui(id).listeners.submit({ preventDefault() {} });
  assert.match(ui('dictionary-status').textContent, new RegExp(dictionary.contentSha256));
  for (const id of ['prototype', 'indicator', 'plan']) {
    assert.equal(ui(id).querySelector('fieldset').disabled, false);
  }
  submit('prototype');
  assert.match(ui('prototype-result').textContent, /未通过/);
  ui('m0').value = JSON.stringify(m0);
  ui('prototype-config').value = JSON.stringify(config());
  submit('prototype');
  assert.equal(JSON.parse(ui('trajectory').querySelector('pre').textContent).maxAbsDiff, 0);

  const indicator = dictionary.indicators.find(spec => spec.ruleType === 'R1');
  ui('indicator-id').value = indicator.id;
  ui('indicator-id').listeners.change();
  ui('indicator-spec').value = JSON.stringify(indicator.boundaryExamples.testSpec);
  ui('indicator-input').value = JSON.stringify({ numerator: 1, denominator: 4 });
  submit('indicator');
  assert.equal(JSON.parse(ui('conversion').textContent).normalized, 25);

  ui('plan-value').valueAsNumber = 45;
  ui('confirm-bottom-lines').checked = true;
  for (const key of Object.keys(planA.minimumSafeguards)) ui(key).checked = true;
  submit('plan');
  assert.equal(JSON.parse(ui('plan-checks').textContent).stable, false);
  ui('plan-value').valueAsNumber = 52;
  submit('plan');
  assert.equal(JSON.parse(ui('plan-checks').textContent).passesResearchChecks, true);
});
