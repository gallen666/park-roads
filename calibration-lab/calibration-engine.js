(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(async (payload) => require('node:crypto').createHash('sha256').update(payload, 'utf8').digest('hex'));
  } else {
    root.OpenFlowCalibration = factory(async (payload) => {
      const digest = await root.crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload));
      return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    });
  }
})(typeof window === 'undefined' ? globalThis : window, function (sha256) {
  'use strict';

  const roles = ['gov', 'asset', 'ops', 'biz', 'res', 'tal', 'com'];
  const months = 36;
  const step = 0.25;
  const fineStep = 0.125;
  const edges = [
    { id: 'policy_operations', from: 'gov', to: 'ops', sign: 1 },
    { id: 'policy_adoption', from: 'gov', to: 'biz', sign: 1 },
    { id: 'adoption_performance', from: 'biz', to: 'asset', sign: 1 },
    { id: 'skills_innovation', from: 'tal', to: 'res', sign: 1 },
    { id: 'innovation_demand', from: 'res', to: 'biz', sign: 1 },
    { id: 'demand_skills', from: 'biz', to: 'tal', sign: 1 },
    { id: 'participation_response', from: 'com', to: 'gov', sign: 1 },
    { id: 'recruitment_congestion', from: 'asset', capacity: 'ops', to: 'ops', sign: -1 },
    { id: 'compliance_burden', from: 'gov', capacity: 'biz', to: 'biz', sign: -1 }
  ];
  const referenceBounds = [45, 60];
  const perturbations = [-2, -1, 1, 2];
  const bottomLines = ['missingFilledWith50', 'preferenceUsedAsPerformance', 'certificationRequested'];
  const safeguards = [
    'dataComplete', 'evidenceVerified', 'residentRightsProtected', 'employeeRightsProtected',
    'privacyAndSafetyProtected', 'independentlyReviewed', 'conflictsDisclosed'
  ];
  const parameterGroups = { literature: 12, case_calibration: 18, expert_judgment: 10, sensitivity_assumption: 5 };
  const ruleTypes = ['R1', 'R2', 'R3', 'R4', 'R5', 'R6'];

  function insist(condition, message) {
    if (!condition) throw new TypeError(message);
  }

  function record(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function number(value, label, min = -Infinity, max = Infinity) {
    insist(Number.isFinite(value) && value >= min && value <= max, `${label} needs a finite number in [${min}, ${max}]`);
    return value;
  }

  function exactKeys(value, keys, label) {
    insist(record(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key)),
      `${label} requires exactly these fields: ${keys.join(', ')}`);
  }

  // Canonical JSON: sort object keys recursively by UTF-16 code units, keep array order,
  // use JSON.stringify scalar encoding, emit UTF-8 with no whitespace or trailing newline.
  function canonicalJSON(value) {
    if (Array.isArray(value)) return '[' + value.map(canonicalJSON).join(',') + ']';
    if (record(value)) {
      return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonicalJSON(value[key])).join(',') + '}';
    }
    insist(value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value),
      'Dictionary contains a non-JSON value');
    return JSON.stringify(value);
  }

  function checkSlots(entries, count, prefix, keys, label) {
    insist(Array.isArray(entries) && entries.length === count, `${label} must contain ${count} slots`);
    for (const [index, slot] of entries.entries()) {
      exactKeys(slot, keys, label);
      insist(slot.slotId === `${prefix}-${String(index + 1).padStart(3, '0')}`, `${label} slot ID mismatch`);
    }
  }

  async function verifyDictionaryIntegrity(dict) {
    insist(record(dict), 'Dictionary is required');
    const { contentSha256, ...payload } = dict;
    insist(payload.schemaVersion === 'calibration-dictionary-v1' && payload.bookWeightVersion === 'book-20261018',
      'Unsupported dictionary or book weight version');
    insist(typeof contentSha256 === 'string' && /^[a-f0-9]{64}$/.test(contentSha256) &&
      await sha256(canonicalJSON(payload)) === contentSha256, 'Dictionary SHA-256 mismatch');

    const { xflowFullModel: model, xflowPrototype: prototype, indicators, planA } = payload;
    insist(record(model) && model.mappingStatus === 'awaiting_itemized_source' && model.calibrationEnabled === false,
      'Full model mapping must remain pending');
    const variableKeys = ['slotId', 'name', 'symbol', 'module', 'unit', 'definition', 'equation', 'status'];
    for (const [key, count, prefix, details] of [
      ['states', 47, 'S', ['initialValue', 'range']], ['flows', 63, 'F', ['dependencies']],
      ['auxiliaries', 112, 'A', ['dependencies']]
    ]) {
      const keys = [...variableKeys, ...details];
      checkSlots(model[key], count, prefix, keys, key);
      insist(model[key].every(slot => slot.status === 'pending_source_mapping' &&
        keys.filter(field => field !== 'slotId' && field !== 'status').every(field => slot[field] === null)),
      `${key} contains an unverified variable mapping`);
    }
    checkSlots(model.parameters, 45, 'P',
      ['slotId', 'group', 'name', 'symbol', 'unit', 'source', 'value', 'uncertainty95', 'status'], 'parameters');
    insist(model.parameters.every(slot => Object.hasOwn(parameterGroups, slot.group) &&
      slot.status === 'pending_calibration' && ['name', 'symbol', 'unit', 'source', 'value', 'uncertainty95']
        .every(field => slot[field] === null)), 'Uncalibrated parameter slots must remain null');
    for (const [group, count] of Object.entries(parameterGroups)) {
      insist(model.parameters.filter(slot => slot.group === group).length === count, `Parameter group ${group} must contain ${count} slots`);
    }

    insist(record(prototype) && prototype.isFullModel === false && prototype.months === months &&
      canonicalJSON(prototype.roles) === canonicalJSON(roles) &&
      canonicalJSON(prototype.timeSteps) === canonicalJSON([step, fineStep]) &&
      canonicalJSON(prototype.edges.map(({ id, from, to, sign, capacity }) =>
        ({ id, from, to, sign, ...(capacity === undefined ? {} : { capacity }) }))) === canonicalJSON(edges),
    'Prototype structure mismatch');
    insist(Array.isArray(indicators) && indicators.length === 35 && new Set(indicators.map(entry => entry.id)).size === 35 &&
      indicators.every(entry => roles.includes(entry.roleId) && ruleTypes.includes(entry.ruleType) &&
        canonicalJSON(entry.anchors) === canonicalJSON({ L: null, U: null, status: 'pending_calibration' }) &&
        entry.subWeights === null), 'Indicator calibration slots must remain pending');
    insist(planA?.activeLevels === null &&
      canonicalJSON(planA.referenceBounds) === canonicalJSON(referenceBounds) &&
      canonicalJSON(planA.perturbations) === canonicalJSON(perturbations) &&
      canonicalJSON(Object.keys(planA.bottomLines).sort()) === canonicalJSON([...bottomLines].sort()) &&
      canonicalJSON(Object.keys(planA.minimumSafeguards).sort()) === canonicalJSON([...safeguards].sort()),
    'Plan A must retain its reference-only lock and safeguards');
    return true;
  }

  function simulatePrototype(m0, cfg) {
    exactKeys(m0, roles, 'Observed M0');
    for (const role of roles) number(m0[role], `M0.${role}`, 0, 100);
    exactKeys(cfg, ['targets', 'targetGain', 'targetLoss', 'feedback'], 'Prototype assumptions');
    exactKeys(cfg.targets, roles, 'Targets');
    for (const role of roles) number(cfg.targets[role], `targets.${role}`, 0, 100);
    number(cfg.targetGain, 'targetGain', 0, 4);
    number(cfg.targetLoss, 'targetLoss', 0, 4);
    exactKeys(cfg.feedback, edges.map(edge => edge.id), 'Feedback assumptions');
    for (const { id } of edges) {
      const setting = cfg.feedback[id];
      exactKeys(setting, ['strength', 'delayMonths'], id);
      number(setting.strength, `${id}.strength`, 0, 400);
      number(setting.delayMonths, `${id}.delayMonths`, 0, months);
      insist(Number.isInteger(setting.delayMonths / step), `${id}.delayMonths must be a multiple of 0.25`);
    }

    function integrate(dt) {
      const trajectory = [{ month: 0, states: { ...m0 } }];
      for (let i = 0; i < months / dt; i++) {
        const { states } = trajectory[i];
        const inflows = {};
        const outflows = {};
        const next = {};
        const feedback = {};
        for (const role of roles) {
          inflows[role] = cfg.targetGain * Math.max(0, cfg.targets[role] - states[role]);
          outflows[role] = cfg.targetLoss * Math.max(0, states[role] - cfg.targets[role]);
        }
        for (const edge of edges) {
          const { strength, delayMonths } = cfg.feedback[edge.id];
          const lagged = trajectory[Math.max(0, i - delayMonths / dt)].states;
          const source = lagged[edge.from];
          const driver = edge.capacity ? Math.max(0, source - lagged[edge.capacity]) / 100 : source / 100;
          const rate = strength * driver;
          feedback[edge.id] = { driver, rate };
          if (edge.sign === 1) inflows[edge.to] += rate;
          else outflows[edge.to] += rate;
        }
        for (const role of roles) {
          const gain = dt * inflows[role] / 100;
          const loss = dt * outflows[role] / 100;
          const remaining = 1 - (gain + loss);
          insist(remaining >= 0, `Euler step exceeds the bounded update for ${role} at month ${i * dt}`);
          const state = states[role];
          next[role] = state <= 50
            ? remaining * state + gain * 100
            : 100 - (remaining * (100 - state) + loss * 100);
        }
        trajectory.push({ month: (i + 1) * dt, states: next, inflows, outflows, feedback });
      }
      return { dt, trajectory };
    }

    const primary = integrate(step);
    const comparison = integrate(fineStep);
    let maxAbsDiff = 0;
    for (const [i, point] of primary.trajectory.entries()) {
      for (const role of roles) {
        maxAbsDiff = Math.max(maxAbsDiff, Math.abs(point.states[role] - comparison.trajectory[i * 2].states[role]));
      }
    }
    return { isFullModel: false, months, primary, comparison, maxAbsDiff };
  }

  function ratio(input) {
    const denominator = number(input.denominator, 'denominator');
    insist(denominator > 0, 'denominator must be positive');
    return number(number(input.numerator, 'numerator') / denominator, 'ratio');
  }

  function composite(spec, input) {
    const declaration = spec.subWeights;
    insist(declaration?.status === 'signed_off' && record(declaration.weights), 'R5 requires signed-off subweights');
    const entries = Object.entries(declaration.weights);
    insist(entries.length >= 2, 'R5 requires at least two declared components');
    exactKeys(input.components, entries.map(([id]) => id), 'R5 components');
    let weightSum = 0;
    let weighted = 0;
    for (const [id, weight] of entries) {
      number(weight, `Weight ${id}`, Number.MIN_VALUE, 1);
      weightSum += weight;
      weighted += weight * number(input.components[id], `Component ${id}`, 0, 100);
    }
    insist(Math.abs(weightSum - 1) <= 1e-12, 'R5 subweights must sum to 1');
    return Math.min(100, weighted / weightSum);
  }

  function convertIndicator(spec, input) {
    insist(record(spec) && ruleTypes.includes(spec.ruleType) && record(input), 'Indicator spec and observation are required');
    const { ruleType, anchors } = spec;
    insist(ruleType !== 'R4' || input.kind === 'performance', 'R4 requires a performance scale and rejects preference responses');
    insist(anchors?.status === 'signed_off', 'Indicator requires signed-off anchors');
    const L = number(anchors.L, 'L');
    const U = number(anchors.U, 'U');
    const span = number(U - L, 'U − L', Number.MIN_VALUE);
    if (ruleType === 'R1' || ruleType === 'R5') {
      insist(L === 0 && U === 100, `${ruleType} requires the signed-off 0–100 domain`);
    }
    insist(spec.direction === 'positive' || (ruleType === 'R2' && spec.direction === 'negative'), 'Unsupported indicator direction');

    let rawValue;
    switch (ruleType) {
      case 'R1': rawValue = 100 * ratio(input); break;
      case 'R2': rawValue = Object.hasOwn(input, 'value') ? number(input.value, 'value') : 100 * ratio(input); break;
      case 'R3':
        number(input.numerator, 'count or intensity numerator', 0);
        rawValue = ratio(input);
        break;
      case 'R4': rawValue = number(input.mean, 'scale mean'); break;
      case 'R5': rawValue = composite(spec, input); break;
      case 'R6': rawValue = 100 * ratio(input); break;
    }
    number(rawValue, 'raw observation');
    const normalized = number(100 * ((spec.direction === 'negative' ? U - rawValue : rawValue - L) / span), 'normalized value');
    const boundary = rawValue < L ? 'below' : rawValue > U ? 'above' : 'within';
    return { rawValue, normalized, outOfBounds: boundary !== 'within', boundary };
  }

  function validatePlanA(input) {
    insist(record(input), 'Plan A input is required');
    const value = number(input.value, 'Reference comparison value', 0, 100);
    const failedBottomLines = bottomLines.filter(key => input.bottomLines?.[key] !== false);
    const failedSafeguards = safeguards.filter(key => input.minimumSafeguards?.[key] !== true);
    const referenceChecks = referenceBounds.map(reference => {
      const meetsReference = value >= reference;
      const trials = perturbations.map(delta => ({
        delta, perturbedReference: reference + delta, meetsReference: value >= reference + delta
      }));
      return { reference, meetsReference, stable: trials.every(trial => trial.meetsReference === meetsReference), trials };
    });
    const stable = referenceChecks.every(check => check.stable);
    return {
      passesResearchChecks: !failedBottomLines.length && !failedSafeguards.length && stable,
      failedBottomLines, failedSafeguards, stable, referenceChecks, certificationIssued: false
    };
  }

  return Object.freeze({ verifyDictionaryIntegrity, simulatePrototype, convertIndicator, validatePlanA });
});
