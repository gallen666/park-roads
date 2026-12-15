(function () {
  'use strict';

  const engine = window.OpenFlowCalibration;
  const byId = id => document.getElementById(id);
  const json = value => JSON.stringify(value, null, 2);
  const readJSON = id => JSON.parse(byId(id).value);
  const status = byId('dictionary-status');
  const forms = ['prototype', 'indicator', 'plan'];

  function listItem(container, text) {
    const item = document.createElement('li');
    item.textContent = text;
    container.append(item);
  }

  function bindForm(formId, outputId, calculate) {
    const message = byId(formId + '-result');
    const output = byId(outputId);
    byId(formId).addEventListener('input', () => {
      message.textContent = '';
      output.hidden = true;
    });
    byId(formId).addEventListener('submit', event => {
      event.preventDefault();
      try {
        message.textContent = calculate(output);
        output.hidden = false;
      } catch (error) {
        output.hidden = true;
        message.textContent = '输入校验未通过。' + error.message;
      }
    });
  }

  function mount(dict) {
    const { xflowFullModel: full, xflowPrototype: prototype, indicators, planA } = dict;
    const counts = byId('structure-counts');
    for (const [label, entries] of [
      ['状态槽位', full.states], ['流量槽位', full.flows], ['辅助槽位', full.auxiliaries], ['参数槽位', full.parameters]
    ]) {
      const part = document.createElement('div');
      const title = document.createElement('dt');
      const count = document.createElement('dd');
      title.textContent = label;
      count.textContent = entries.length;
      part.append(title, count);
      counts.append(part);
    }
    const groups = ['literature', 'case_calibration', 'expert_judgment', 'sensitivity_assumption'];
    const groupCounts = groups.map(group => full.parameters.filter(parameter => parameter.group === group).length);
    byId('parameter-groups').textContent = '参数来源分组依次为文献引用、案例校准、专家标定和假设敏感性分析（' + groupCounts.join(' / ') + '）。';

    const roleNames = Object.fromEntries(indicators.map(entry => [entry.roleId, entry.roleName]));
    const emptyRoles = Object.fromEntries(prototype.roles.map(role => [role, null]));
    byId('m0').value = json(emptyRoles);
    byId('prototype-config').value = json({
      targets: emptyRoles,
      targetGain: null,
      targetLoss: null,
      feedback: Object.fromEntries(prototype.edges.map(({ id }) => [id, { strength: null, delayMonths: null }]))
    });
    for (const edge of prototype.edges) {
      listItem(byId('feedback-edges'), `${roleNames[edge.from]} → ${roleNames[edge.to]} · ${edge.sign > 0 ? '正向' : '负向'} · ${edge.mechanism}`);
    }
    listItem(byId('feedback-edges'), prototype.assumptions);
    listItem(byId('feedback-edges'), prototype.feedbackDriver);
    bindForm('prototype', 'trajectory', output => {
      const result = engine.simulatePrototype(readJSON('m0'), readJSON('prototype-config'));
      output.querySelector('pre').textContent = json(result);
      return `共同时间点上的最大绝对差为 ${result.maxAbsDiff.toPrecision(5)} 个百分点。`;
    });

    const selector = byId('indicator-id');
    for (const spec of indicators) {
      const option = document.createElement('option');
      option.value = spec.id;
      option.textContent = `${spec.roleName} · ${spec.name}`;
      selector.append(option);
    }
    const currentSpec = () => indicators.find(spec => spec.id === selector.value);
    const inputTemplates = {
      R1: { numerator: null, denominator: null },
      R2: { numerator: null, denominator: null },
      R3: { numerator: null, denominator: null },
      R4: { kind: 'performance', mean: null },
      R5: { components: {} },
      R6: { numerator: null, denominator: null }
    };
    function showSpec() {
      const spec = currentSpec();
      byId('indicator-definition').textContent = `三级权重 ${spec.weight} · ${spec.observation} ${spec.observationNotes}`;
      byId('rule-definition').textContent = `${spec.ruleType} · ${dict.rules[spec.ruleType]} 已签认配置使用状态 signed_off。`;
      byId('indicator-spec').value = json({ anchors: spec.anchors, subWeights: spec.subWeights });
      byId('indicator-input').value = json(inputTemplates[spec.ruleType]);
      byId('boundary-examples').textContent = json(spec.boundaryExamples);
      byId('indicator-result').textContent = '';
      byId('conversion').hidden = true;
    }
    selector.addEventListener('change', showSpec);
    showSpec();
    bindForm('indicator', 'conversion', output => {
      const { anchors, subWeights } = readJSON('indicator-spec');
      const normalized = engine.convertIndicator({ ...currentSpec(), anchors, subWeights }, readJSON('indicator-input'));
      output.textContent = json(normalized);
      return normalized.outOfBounds ? '原值超出锚点范围。' : '换算完成。';
    });

    byId('plan-reference').textContent = `书稿分析参照 ${planA.referenceBounds.join('% / ')}%。逐条检查参考界移动 ±1、±2 个百分点。`;
    for (const statement of Object.values(planA.bottomLines)) listItem(byId('bottom-lines'), statement);
    for (const [key, text] of Object.entries(planA.minimumSafeguards)) {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.id = key;
      label.append(input, ' ' + text);
      byId('safeguards').append(label);
    }
    bindForm('plan', 'plan-checks', output => {
      const result = engine.validatePlanA({
        value: byId('plan-value').valueAsNumber,
        bottomLines: Object.fromEntries(Object.keys(planA.bottomLines).map(key => [key, !byId('confirm-bottom-lines').checked])),
        minimumSafeguards: Object.fromEntries(Object.keys(planA.minimumSafeguards).map(key => [key, byId(key).checked]))
      });
      output.textContent = json(result);
      if (result.passesResearchChecks) return '研究检查通过，参考界比较稳定。';
      const conditions = [...result.failedBottomLines, ...result.failedSafeguards]
        .map(key => planA.bottomLines[key] ?? planA.minimumSafeguards[key]);
      if (!result.stable) conditions.push('参考界比较在扰动下发生变化。');
      return conditions.join(' ');
    });

    status.className = 'hash';
    status.textContent = `字典已核验 · ${dict.bookWeightVersion} · SHA-256 ${dict.contentSha256}`;
    for (const id of forms) byId(id).querySelector('fieldset').disabled = false;
  }

  async function initialize() {
    try {
      const response = await fetch('calibration-dictionary-v1.json');
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const dict = await response.json();
      await engine.verifyDictionaryIntegrity(dict);
      mount(dict);
    } catch (error) {
      status.textContent = '字典核验未完成，试算入口保持关闭。' + error.message;
    }
  }

  initialize();
})();
