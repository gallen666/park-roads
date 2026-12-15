(function (root) {
  'use strict';

  const power10 = places => 10n ** BigInt(places);

  function readScore(value) {
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    const raw = String(value).trim();
    if (raw.length > 350 || !raw.length) return null;
    const match = /^\+?(\d+|\d*\.\d+|\d+\.)(?:e([+-]?\d+))?$/i.exec(raw);
    if (!match) return null;
    const exponent = Number(match[2] || 0);
    if (Math.abs(exponent) > 324) return null;

    const [whole, fraction = ''] = match[1].split('.');
    let units = BigInt(whole + fraction);
    let places = fraction.length - exponent;
    if (places < 0) {
      units *= power10(-places);
      places = 0;
    }
    return units <= 100n * power10(places) ? { units, places } : null;
  }

  function rescale(decimal, places) {
    return decimal.units * power10(places - decimal.places);
  }

  function exactText({ units, places }) {
    const text = units.toString().padStart(places + 1, '0');
    if (!places) return text;
    const fraction = text.slice(-places).replace(/0+$/, '');
    return text.slice(0, -places) + (fraction ? '.' + fraction : '');
  }

  function decimalSum(entries) {
    const products = entries.map(([score, weight]) => {
      const factor = readScore(weight);
      return { units: score.units * factor.units, places: score.places + factor.places };
    });
    const places = Math.max(0, ...products.map(product => product.places));
    const units = products.reduce((sum, product) => sum + rescale(product, places), 0n);
    return { units, places };
  }

  function weigh(groups, scores, parse, weightedSum, isMissing) {
    const missing = [];
    const invalid = [];
    const subjects = groups.map(group => {
      const entries = group.indicators.map(({ id, weight }) => {
        const raw = scores?.[id];
        const value = parse(raw);
        if (value === null) (isMissing(raw) ? missing : invalid).push(id);
        return [value, weight];
      });
      const score = entries.every(([value]) => value !== null) ? weightedSum(entries) : null;
      return { id: group.id, name: group.name, score };
    });
    const complete = missing.length === 0 && invalid.length === 0;
    const total = complete ? weightedSum(subjects.map(({ score }, i) => [score, groups[i].weight])) : null;
    return { complete, missing, invalid, subjects, total };
  }

  // Exact results are decimal pairs: units × 10 ** -places.
  function weightedScores(groups, scores) {
    return weigh(groups, scores, readScore, decimalSum,
      value => value == null || (typeof value === 'string' && !value.trim()));
  }

  function measureSpread(subjects) {
    if (!Array.isArray(subjects) || subjects.length !== 7) return null;
    const scores = subjects.map(({ score }) => (
      typeof score?.units === 'bigint' ? score : readScore(score)
    ));
    if (scores.includes(null)) return null;
    const places = Math.max(...scores.map(score => score.places));
    const values = scores.map(score => rescale(score, places));
    let high = 0;
    let low = 0;
    for (let i = 1; i < values.length; i++) {
      if (values[i] > values[high]) high = i;
      if (values[i] < values[low]) low = i;
    }
    return {
      gap: { units: values[high] - values[low], places },
      high: subjects[high],
      low: subjects[low],
    };
  }

  // Keep the first subject at each extreme when scores are tied.
  function spread(subjects) {
    const result = measureSpread(subjects);
    return result && { ...result, gap: exactText(result.gap) };
  }

  function compareScores(self, thirdParty) {
    const a = readScore(self);
    const b = readScore(thirdParty);
    if (!a || !b) return null;
    const places = Math.max(a.places, b.places);
    const difference = rescale(a, places) - rescale(b, places);
    const absolute = difference >= 0n ? difference : -difference;
    return {
      difference: exactText({ units: absolute, places }),
      needsReview: absolute > 5n * power10(places),
    };
  }

  const book = (() => {
    const pct = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100;

    function band(value) {
      if (!pct(value)) return '待补数据';
      if (value < 45) return '低于45%分析区间';
      if (value < 60) return '45%至不足60%分析区间';
      return '60%及以上分析区间';
    }

    function scoring(groups) {
      // Preserve the book API's original IEEE 754 result and summation order.
      const parse = value => pct(value) ? value : null;
      const sum = entries => entries.reduce((total, [value, weight]) => total + value * weight, 0);
      return values => weigh(groups, values, parse, sum, () => true);
    }

    function completeAHP(answers) {
      return Array.from({ length: 21 }, (_, i) => answers?.[i])
        .every(value => Number.isInteger(value) && value !== 0 && value !== -1 && Math.abs(value) <= 9);
    }

    function ahp(matrix) {
      const n = matrix.length;
      if (n !== 7 || matrix.some((row, i) => row.length !== n ||
        row.some((value, j) => !Number.isFinite(value) || value <= 0 ||
          Math.abs(value * matrix[j]?.[i] - 1) > 1e-8 || (i === j && Math.abs(value - 1) > 1e-8)))) {
        throw Error('需要完整、正值互反的7×7判断矩阵');
      }

      const multiply = weights => matrix.map(row =>
        row.reduce((sum, value, j) => sum + value * weights[j], 0));
      let weights = Array(n).fill(1 / n);
      let converged = false;
      for (let k = 0; k < 10000; k++) {
        const product = multiply(weights);
        const sum = product.reduce((a, b) => a + b, 0);
        const next = product.map(value => value / sum);
        converged = Math.max(...next.map((value, i) => Math.abs(value - weights[i]))) < 1e-13;
        weights = next;
        if (converged) break;
      }
      if (!converged) throw Error('特征向量未收敛，请复核矩阵');
      const lambdaMax = multiply(weights).reduce((sum, value, i) => sum + value / weights[i], 0) / n;
      const CI = Math.max(0, (lambdaMax - n) / (n - 1));
      const RI = 1.32;
      const CR = CI / RI;
      return { weights, lambdaMax, CI, RI, CR, consistent: CR < 0.1 };
    }

    return Object.freeze({ pct, band, scoring, ahp, completeAHP });
  })();

  const standard = (() => {
    const levels = [
      { min: 0, code: 'L1', name: '起步级' },
      { min: 40, code: 'L2', name: '转型级' },
      { min: 50, code: 'L3', name: '跃升级' },
      { min: 60, code: 'L4', name: '卓越级' },
      { min: 70, code: 'L5', name: '引领级' },
    ];
    const gapBands = [
      { min: 0, name: '极高', action: '维持现有协同安排，整理可供其他园区参考的做法。' },
      { min: 10, name: '高', action: '选定薄弱项持续监测，并验证局部改进效果。' },
      { min: 15, name: '中', action: '由各主体分别提出行动，下一季度核查进展。' },
      { min: 20, name: '较低', action: '调整预算或服务资源配置，优先支持落后主体。' },
      { min: 25, name: '低', action: '启动跨主体的系统性转型，统筹关联任务。' },
      { min: 35, name: '严重', action: '重新审视顶层设计，重设目标、责任和推进机制。' },
    ];

    function bandFor({ units, places }, bands) {
      const unit = power10(places);
      return [...bands].reverse().find(band => units >= BigInt(band.min) * unit);
    }

    function evaluate(groups, scores) {
      const { complete, missing, invalid, subjects, total } = weightedScores(groups, scores);
      const result = {
        complete, filled: groups.reduce((count, group) => count + group.indicators.length, 0)
          - missing.length - invalid.length,
        missing, invalid,
        subjects: subjects.map(subject => ({
          ...subject, score: subject.score === null ? null : Number(exactText(subject.score)),
        })),
        dtsi: null, dtsiExact: null, level: null, gap: null, gapBand: null,
      };
      if (!complete) return result;

      const { gap } = measureSpread(subjects);
      result.dtsiExact = exactText(total);
      result.dtsi = Number(result.dtsiExact);
      result.level = bandFor(total, levels);
      result.gap = Number(exactText(gap));
      result.gapBand = bandFor(gap, gapBands);
      return result;
    }

    return Object.freeze({
      levels, gapBands, evaluate,
      isValidScore: value => readScore(value) !== null,
      needsReview: (self, thirdParty) => compareScores(self, thirdParty)?.needsReview ?? null,
      compareScores,
    });
  })();

  const api = { weightedScores, spread, compareScores, PROFILES: Object.freeze({ book, standard }) };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.OpenFlowCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
