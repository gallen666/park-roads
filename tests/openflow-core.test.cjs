const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const core = require('../openflow-core.js');
const BookCore = require('../book-core.js');
const bookStakes = require('../book-data.js');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

function loadParkStandard() {
  const context = vm.createContext({});
  context.window = context;
  const html = read('park-standard/index.html');
  const dependency = html.match(/<script src="(\.\.\/openflow-core\.js)"><\/script>/);
  assert.ok(dependency, 'ParkStandard loads the local shared core');
  const coreScript = path.join('park-standard', dependency[1]);
  vm.runInContext(read(coreScript), context);
  assert.ok(html.includes('<script src="./indicators.js"></script>'));
  vm.runInContext(read('park-standard/indicators.js'), context);
  const source = html.match(/<script>(\/\* T\/YSZJJ 004—2026,[\s\S]*?)<\/script>/);
  assert.ok(source, 'ParkStandard calculator script is present');
  assert.ok(dependency.index < source.index, 'The core loads before the calculator');
  vm.runInContext(source[1], context);
  return context.ParkStandard;
}

const standard = loadParkStandard();
const standardIds = standard.groups.flatMap(group => group.indicators.map(item => item.id));
const scores = (ids, getValue) => Object.fromEntries(ids.map((id, i) => [id, getValue(i)]));
const constant = (ids, value) => scores(ids, () => value);

function bookCases() {
  const consistent = [4, 4, 2, 2, 1, 1, 1];
  const cyclic = Array.from({ length: 7 }, () => Array(7).fill(1));
  for (const [i, j] of [[0, 1], [1, 2], [2, 0]]) {
    cyclic[i][j] = 9;
    cyclic[j][i] = 1 / 9;
  }
  const answers = Array(21).fill(1);
  const metrics = Object.fromEntries(BookCore.metricIds.map((id, i) => [id, {
    baseline: i * 2.7, target: 60, actual: 50,
    source: '原始记录', observedAt: '2026-10-18', owner: '负责人', method: '复核', raw: '数据',
    quality: '已核验', actualSource: '实测记录', actualDate: '2026-10-19', actualQuality: '已核验',
  }]));
  const project = { metrics, limits: { budget: 10, months: 12, staff: 20 } };
  return {
    api: Object.keys(BookCore),
    metricIds: BookCore.metricIds,
    ...Object.fromEntries([0, 50, 100].map(n => ['uniform ' + n, BookCore.score(constant(BookCore.metricIds, n))])),
    varied: BookCore.score(scores(BookCore.metricIds, i => i * 2.7)),
    partial: BookCore.score({
      ...constant(BookCore.metricIds, 50),
      gov_env: undefined, a_appr: '50', o_sat: NaN, b_dx: -1, r_xfer: 101,
      t_skl: null,
    }),
    empty: BookCore.score(),
    bands: [44.999, 45, 59.999, 60, undefined, '50', -1, 101].map(BookCore.band),
    valid: [0, 50, 100, null, undefined, '', '50', NaN, Infinity, -1, 101].map(BookCore.pct),
    ahpConsistent: BookCore.ahp(consistent.map(a => consistent.map(b => a / b))),
    ahpInconsistent: BookCore.ahp(cyclic),
    ahpAnswers: [BookCore.completeAHP(answers), BookCore.completeAHP(answers.slice(1)),
      ...[0, -1, '1', 10].map(v => BookCore.completeAHP([v, ...answers.slice(1)]))],
    evaluate: BookCore.evaluate(project),
    action: BookCore.actionEvaluation(project, { targets: { gov_tal: 60, c_acc: 40 }, cost: 9, months: 12, staff: 18 }),
  };
}

function standardCases() {
  const varied = scores(standardIds, i => (i * 27 / 10).toFixed(2));
  const gapInputs = [0, 9.999, 10, 14.999, 15, 19.999, 20, 24.999, 25, 34.999, 35, 100];
  const comparisons = [[50, 55], [55.001, 50], ['50', '55.00000000000000000001'],
    ['55.00000000000000000000', '50'], ['.01', '+5.02e0'], ['', 50], [0, 101]];
  return {
    api: Object.keys(standard),
    ...Object.fromEntries([0, 50, 100].map(n => ['uniform ' + n, standard.evaluate(constant(standardIds, n))])),
    varied: standard.evaluate(varied),
    partial: standard.evaluate({
      ...constant(standardIds, 50), G1: undefined, G6: '  ', G11: Infinity,
      G16: '100.000000000000000001', G21: '-1', G26: false, G31: null,
    }),
    empty: standard.evaluate(),
    levels: ['39.999', '40', '49.999', '50', '59.999', '60', '69.999', '70',
      '39.99999999999999999999'].map(n => {
      const { dtsiExact, level } = standard.evaluate(constant(standardIds, n));
      return { input: n, dtsiExact, level };
    }),
    gaps: gapInputs.map(n => {
      const { gap, gapBand } = standard.evaluate(scores(standardIds, i => i < 5 ? n : 0));
      return { input: n, gap, gapBand };
    }),
    comparisons: comparisons.map(([a, b]) => [standard.compareScores(a, b), standard.needsReview(a, b)]),
    valid: [0, 50, 100, '+5e1', '.5', '1.', ' ', null, false, '0x10',
      '-0', '1e-325', '100.000000000000000001'].map(standard.isValidScore),
  };
}

// Golden JSON recorded from both original engines before the shared core was introduced.
const bookGolden = {
  "api": [
    "VERSION",
    "metricIds",
    "pct",
    "score",
    "band",
    "ahp",
    "completeAHP",
    "valuesOf",
    "evaluate",
    "actionEvaluation",
  ],
  "metricIds": [
    "gov_env",
    "gov_inf",
    "gov_tal",
    "gov_eco",
    "gov_inn",
    "a_appr",
    "a_brnd",
    "a_roi",
    "a_cost",
    "a_lease",
    "o_sat",
    "o_eff",
    "o_inn",
    "o_net",
    "o_cov",
    "b_dx",
    "b_mk",
    "b_inn",
    "b_cust",
    "b_skl",
    "r_xfer",
    "r_iur",
    "r_aca",
    "r_inn",
    "r_tal",
    "t_skl",
    "t_use",
    "t_sat",
    "t_inn",
    "t_dev",
    "c_acc",
    "c_qol",
    "c_eng",
    "c_inc",
    "c_saf",
  ],
  "uniform 0": {
    "groups": {"gov":0,"asset":0,"ops":0,"biz":0,"res":0,"tal":0,"com":0},
    "missing": [],
    "total": 0,
    "weightVersion": "book-20261018",
  },
  "uniform 50": {
    "groups": {
      "gov": 50,
      "asset": 50.00000000000001,
      "ops": 50,
      "biz": 50.00000000000001,
      "res": 50,
      "tal": 50.00000000000001,
      "com": 50,
    },
    "missing": [],
    "total": 50,
    "weightVersion": "book-20261018",
  },
  "uniform 100": {
    "groups": {
      "gov": 100,
      "asset": 100.00000000000001,
      "ops": 100,
      "biz": 100.00000000000001,
      "res": 100,
      "tal": 100.00000000000001,
      "com": 100,
    },
    "missing": [],
    "total": 100,
    "weightVersion": "book-20261018",
  },
  "varied": {
    "groups": {
      "gov": 2.8944000000000005,
      "asset": 16.329600000000003,
      "ops": 29.9943,
      "biz": 44.2071,
      "res": 56.686499999999995,
      "tal": 69.9165,
      "com": 83.3976,
    },
    "missing": [],
    "total": 33.6350664,
    "weightVersion": "book-20261018",
  },
  "partial": {
    "groups": {"gov":null,"asset":null,"ops":null,"biz":null,"res":null,"tal":null,"com":50},
    "missing": ["gov_env","a_appr","o_sat","b_dx","r_xfer","t_skl"],
    "total": null,
    "weightVersion": "book-20261018",
  },
  "empty": {
    "groups": {"gov":null,"asset":null,"ops":null,"biz":null,"res":null,"tal":null,"com":null},
    "missing": [
      "gov_env",
      "gov_inf",
      "gov_tal",
      "gov_eco",
      "gov_inn",
      "a_appr",
      "a_brnd",
      "a_roi",
      "a_cost",
      "a_lease",
      "o_sat",
      "o_eff",
      "o_inn",
      "o_net",
      "o_cov",
      "b_dx",
      "b_mk",
      "b_inn",
      "b_cust",
      "b_skl",
      "r_xfer",
      "r_iur",
      "r_aca",
      "r_inn",
      "r_tal",
      "t_skl",
      "t_use",
      "t_sat",
      "t_inn",
      "t_dev",
      "c_acc",
      "c_qol",
      "c_eng",
      "c_inc",
      "c_saf",
    ],
    "total": null,
    "weightVersion": "book-20261018",
  },
  "bands": ["低于45%分析区间","45%至不足60%分析区间","45%至不足60%分析区间","60%及以上分析区间","待补数据","待补数据","待补数据","待补数据"],
  "valid": [true,true,true,false,false,false,false,false,false,false,false],
  "ahpConsistent": {
    "weights": [
      0.26666666666666666,
      0.26666666666666666,
      0.13333333333333333,
      0.13333333333333333,
      0.06666666666666667,
      0.06666666666666667,
      0.06666666666666667,
    ],
    "lambdaMax": 6.999999999999999,
    "CI": 0,
    "RI": 1.32,
    "CR": 0,
    "consistent": true,
  },
  "ahpInconsistent": {
    "weights": [
      0.21912617867473724,
      0.21912617867473724,
      0.21912617867473724,
      0.08565536599394707,
      0.08565536599394707,
      0.08565536599394707,
      0.08565536599394707,
    ],
    "lambdaMax": 11.674691811727422,
    "CI": 0.7791153019545703,
    "RI": 1.32,
    "CR": 0.5902388651170988,
    "consistent": false,
  },
  "ahpAnswers": [true,false,false,false,false,false],
  "evaluate": {
    "baseline": {
      "groups": {
        "gov": 2.8944000000000005,
        "asset": 16.329600000000003,
        "ops": 29.9943,
        "biz": 44.2071,
        "res": 56.686499999999995,
        "tal": 69.9165,
        "com": 83.3976,
      },
      "missing": [],
      "total": 33.6350664,
      "weightVersion": "book-20261018",
    },
    "target": {
      "groups": {
        "gov": 60,
        "asset": 60,
        "ops": 60,
        "biz": 60,
        "res": 60,
        "tal": 60,
        "com": 60.00000000000001,
      },
      "missing": [],
      "total": 60,
      "weightVersion": "book-20261018",
    },
    "actual": {
      "groups": {
        "gov": 50,
        "asset": 50.00000000000001,
        "ops": 50,
        "biz": 50.00000000000001,
        "res": 50,
        "tal": 50.00000000000001,
        "com": 50,
      },
      "missing": [],
      "total": 50,
      "weightVersion": "book-20261018",
    },
    "evidenceMissing": [],
    "actualMissing": [],
    "measurementStatus": "换算细则待作者确认；仅为已输入百分比的加权核算",
    "modelStatus": "X-Flow方程与参数待确认，正式动态模拟未启用",
    "gradeStatus": "五级评价阈值待确认，未评级",
  },
  "action": {
    "feasible": true,
    "after": {
      "groups": {
        "gov": 11.193599999999998,
        "asset": 16.329600000000003,
        "ops": 29.9943,
        "biz": 44.2071,
        "res": 56.686499999999995,
        "tal": 69.9165,
        "com": 62.774600000000014,
      },
      "missing": [],
      "total": 33.9118908,
      "weightVersion": "book-20261018",
    },
    "delta": 0.2768244000000024,
    "groupChanges": {
      "gov": 8.299199999999997,
      "asset": 0,
      "ops": 0,
      "biz": 0,
      "res": 0,
      "tal": 0,
      "com": -20.622999999999983,
    },
    "scope": "人工目标假设的静态差额，不是因果预测或投入产出率",
  },
};
const standardGolden = {
  "api": ["groups","stages","levels","gapBands","evaluate","isValidScore","needsReview","compareScores"],
  "uniform 0": {
    "complete": true,
    "filled": 35,
    "missing": [],
    "invalid": [],
    "subjects": [
      {"id":"X1","name":"地方政府","score":0},
      {"id":"X2","name":"资产持有方","score":0},
      {"id":"X3","name":"园区运营方","score":0},
      {"id":"X4","name":"入驻企业","score":0},
      {"id":"X5","name":"科研院所","score":0},
      {"id":"X6","name":"入驻企业员工","score":0},
      {"id":"X7","name":"周边居民","score":0},
    ],
    "dtsi": 0,
    "dtsiExact": "0",
    "level": {"min":0,"code":"L1","name":"起步级"},
    "gap": 0,
    "gapBand": {"min":0,"name":"极高","action":"维持现有协同安排，整理可供其他园区参考的做法。"},
  },
  "uniform 50": {
    "complete": true,
    "filled": 35,
    "missing": [],
    "invalid": [],
    "subjects": [
      {"id":"X1","name":"地方政府","score":50},
      {"id":"X2","name":"资产持有方","score":50},
      {"id":"X3","name":"园区运营方","score":50},
      {"id":"X4","name":"入驻企业","score":50},
      {"id":"X5","name":"科研院所","score":50},
      {"id":"X6","name":"入驻企业员工","score":50},
      {"id":"X7","name":"周边居民","score":50},
    ],
    "dtsi": 50,
    "dtsiExact": "50",
    "level": {"min":50,"code":"L3","name":"跃升级"},
    "gap": 0,
    "gapBand": {"min":0,"name":"极高","action":"维持现有协同安排，整理可供其他园区参考的做法。"},
  },
  "uniform 100": {
    "complete": true,
    "filled": 35,
    "missing": [],
    "invalid": [],
    "subjects": [
      {"id":"X1","name":"地方政府","score":100},
      {"id":"X2","name":"资产持有方","score":100},
      {"id":"X3","name":"园区运营方","score":100},
      {"id":"X4","name":"入驻企业","score":100},
      {"id":"X5","name":"科研院所","score":100},
      {"id":"X6","name":"入驻企业员工","score":100},
      {"id":"X7","name":"周边居民","score":100},
    ],
    "dtsi": 100,
    "dtsiExact": "100",
    "level": {"min":70,"code":"L5","name":"引领级"},
    "gap": 0,
    "gapBand": {"min":0,"name":"极高","action":"维持现有协同安排，整理可供其他园区参考的做法。"},
  },
  "varied": {
    "complete": true,
    "filled": 35,
    "missing": [],
    "invalid": [],
    "subjects": [
      {"id":"X1","name":"地方政府","score":2.8944},
      {"id":"X2","name":"资产持有方","score":16.3296},
      {"id":"X3","name":"园区运营方","score":29.9943},
      {"id":"X4","name":"入驻企业","score":44.2071},
      {"id":"X5","name":"科研院所","score":56.6865},
      {"id":"X6","name":"入驻企业员工","score":69.9165},
      {"id":"X7","name":"周边居民","score":83.3976},
    ],
    "dtsi": 33.6350664,
    "dtsiExact": "33.6350664",
    "level": {"min":0,"code":"L1","name":"起步级"},
    "gap": 80.5032,
    "gapBand": {"min":35,"name":"严重","action":"重新审视顶层设计，重设目标、责任和推进机制。"},
  },
  "partial": {
    "complete": false,
    "filled": 28,
    "missing": ["G1","G6","G31"],
    "invalid": ["G11","G16","G21","G26"],
    "subjects": [
      {"id":"X1","name":"地方政府","score":null},
      {"id":"X2","name":"资产持有方","score":null},
      {"id":"X3","name":"园区运营方","score":null},
      {"id":"X4","name":"入驻企业","score":null},
      {"id":"X5","name":"科研院所","score":null},
      {"id":"X6","name":"入驻企业员工","score":null},
      {"id":"X7","name":"周边居民","score":null},
    ],
    "dtsi": null,
    "dtsiExact": null,
    "level": null,
    "gap": null,
    "gapBand": null,
  },
  "empty": {
    "complete": false,
    "filled": 0,
    "missing": [
      "G1",
      "G2",
      "G3",
      "G4",
      "G5",
      "G6",
      "G7",
      "G8",
      "G9",
      "G10",
      "G11",
      "G12",
      "G13",
      "G14",
      "G15",
      "G16",
      "G17",
      "G18",
      "G19",
      "G20",
      "G21",
      "G22",
      "G23",
      "G24",
      "G25",
      "G26",
      "G27",
      "G28",
      "G29",
      "G30",
      "G31",
      "G32",
      "G33",
      "G34",
      "G35",
    ],
    "invalid": [],
    "subjects": [
      {"id":"X1","name":"地方政府","score":null},
      {"id":"X2","name":"资产持有方","score":null},
      {"id":"X3","name":"园区运营方","score":null},
      {"id":"X4","name":"入驻企业","score":null},
      {"id":"X5","name":"科研院所","score":null},
      {"id":"X6","name":"入驻企业员工","score":null},
      {"id":"X7","name":"周边居民","score":null},
    ],
    "dtsi": null,
    "dtsiExact": null,
    "level": null,
    "gap": null,
    "gapBand": null,
  },
  "levels": [
    {"input":"39.999","dtsiExact":"39.999","level":{"min":0,"code":"L1","name":"起步级"}},
    {"input":"40","dtsiExact":"40","level":{"min":40,"code":"L2","name":"转型级"}},
    {"input":"49.999","dtsiExact":"49.999","level":{"min":40,"code":"L2","name":"转型级"}},
    {"input":"50","dtsiExact":"50","level":{"min":50,"code":"L3","name":"跃升级"}},
    {"input":"59.999","dtsiExact":"59.999","level":{"min":50,"code":"L3","name":"跃升级"}},
    {"input":"60","dtsiExact":"60","level":{"min":60,"code":"L4","name":"卓越级"}},
    {"input":"69.999","dtsiExact":"69.999","level":{"min":60,"code":"L4","name":"卓越级"}},
    {"input":"70","dtsiExact":"70","level":{"min":70,"code":"L5","name":"引领级"}},
    {
      "input": "39.99999999999999999999",
      "dtsiExact": "39.99999999999999999999",
      "level": {"min":0,"code":"L1","name":"起步级"},
    },
  ],
  "gaps": [
    {"input":0,"gap":0,"gapBand":{"min":0,"name":"极高","action":"维持现有协同安排，整理可供其他园区参考的做法。"}},
    {"input":9.999,"gap":9.999,"gapBand":{"min":0,"name":"极高","action":"维持现有协同安排，整理可供其他园区参考的做法。"}},
    {"input":10,"gap":10,"gapBand":{"min":10,"name":"高","action":"选定薄弱项持续监测，并验证局部改进效果。"}},
    {"input":14.999,"gap":14.999,"gapBand":{"min":10,"name":"高","action":"选定薄弱项持续监测，并验证局部改进效果。"}},
    {"input":15,"gap":15,"gapBand":{"min":15,"name":"中","action":"由各主体分别提出行动，下一季度核查进展。"}},
    {"input":19.999,"gap":19.999,"gapBand":{"min":15,"name":"中","action":"由各主体分别提出行动，下一季度核查进展。"}},
    {"input":20,"gap":20,"gapBand":{"min":20,"name":"较低","action":"调整预算或服务资源配置，优先支持落后主体。"}},
    {"input":24.999,"gap":24.999,"gapBand":{"min":20,"name":"较低","action":"调整预算或服务资源配置，优先支持落后主体。"}},
    {"input":25,"gap":25,"gapBand":{"min":25,"name":"低","action":"启动跨主体的系统性转型，统筹关联任务。"}},
    {"input":34.999,"gap":34.999,"gapBand":{"min":25,"name":"低","action":"启动跨主体的系统性转型，统筹关联任务。"}},
    {"input":35,"gap":35,"gapBand":{"min":35,"name":"严重","action":"重新审视顶层设计，重设目标、责任和推进机制。"}},
    {"input":100,"gap":100,"gapBand":{"min":35,"name":"严重","action":"重新审视顶层设计，重设目标、责任和推进机制。"}},
  ],
  "comparisons": [
    [{"difference":"5","needsReview":false},false],
    [{"difference":"5.001","needsReview":true},true],
    [{"difference":"5.00000000000000000001","needsReview":true},true],
    [{"difference":"5","needsReview":false},false],
    [{"difference":"5.01","needsReview":true},true],
    [null,null],
    [null,null],
  ],
  "valid": [true,true,true,true,true,true,false,false,false,false,false,false,false],
};

function assertGolden(actual, golden) {
  assert.deepEqual(Object.keys(actual), Object.keys(golden));
  for (const [name, value] of Object.entries(actual)) {
    assert.equal(JSON.stringify(value), JSON.stringify(golden[name]), name);
  }
}

test('book API and numerical results match the original golden snapshot byte for byte', () => {
  assertGolden(bookCases(), bookGolden);
});

test('ParkStandard API and numerical results match the original golden snapshot byte for byte', () => {
  assertGolden(standardCases(), standardGolden);
});

test('book and standard published weights have zero differences across all 42 positions', () => {
  const bookWeights = bookStakes.map(group => [group.stakeWeight, ...group.indicators.map(item => item.w)]);
  const standardWeights = Array.from(standard.groups, group =>
    [group.weight, ...group.indicators.map(item => item.weight)]);
  assert.equal(JSON.stringify(standardWeights), JSON.stringify(bookWeights));
  for (const value of [bookWeights, standardWeights]) {
    assert.equal(value.length, 7);
    assert.ok(value.every(group => group.length === 6));
  }
});


test('shared two-layer weighting preserves decimal precision through both layers', () => {
  const groups = [
    { id: 'a', weight: 0.7, indicators: [{ id: 'x', weight: 0.25 }, { id: 'y', weight: 0.75 }] },
    { id: 'b', weight: 0.3, indicators: [{ id: 'z', weight: 1 }] },
  ];
  const result = core.weightedScores(groups, { x: '0.10000000000000000004', y: '0.3', z: '0.2' });
  assert.equal(result.complete, true);
  assert.deepEqual(result.subjects[0].score, { units: 2500000000000000000100n, places: 22 });
  assert.deepEqual(result.total, { units: 23500000000000000000700n, places: 23 });
});

test('shared spread returns only the exact gap and the high and low subjects', () => {
  const subjects = [
    { id: 'a', score: '50' },
    { id: 'b', score: '55.00000000000000000001' },
    { id: 'c', score: '55.00000000000000000001' },
    ...['d', 'e', 'f', 'g'].map(id => ({ id, score: 51 })),
  ];
  assert.deepEqual(core.spread(subjects), {
    gap: '5.00000000000000000001', high: subjects[1], low: subjects[0],
  });
  assert.equal(core.spread(subjects.slice(1)), null);
  assert.equal(core.spread([{ ...subjects[0], score: null }, ...subjects.slice(1)]), null);
  assert.deepEqual(core.compareScores(subjects[0].score, subjects[1].score), {
    difference: '5.00000000000000000001', needsReview: true,
  });
});

test('only the standard profile exposes maturity levels and gap bands', () => {
  assert.deepEqual(Object.keys(core.PROFILES), ['book', 'standard']);
  assert.deepEqual(Object.keys(core.PROFILES.book), ['pct', 'band', 'scoring', 'ahp', 'completeAHP']);
  assert.deepEqual(core.PROFILES.standard.levels.map(level => level.min), [0, 40, 50, 60, 70]);
  assert.deepEqual(core.PROFILES.standard.gapBands.map(band => band.min), [0, 10, 15, 20, 25, 35]);
  const result = standard.evaluate(scores(standardIds, i => i < 5 ? '9.99999999999999999999' : 0));
  assert.equal(result.gap, 10);
  assert.equal(result.gapBand.min, 0);
});

test('homepage lists the actual questionnaire lengths and retains the retired route redirect', () => {
  const html = read('index.html');
  const needsStart = html.indexOf('const SURVEY_NEEDS =');
  const listEnd = html.indexOf('const STAKE_WEIGHTS_STD =', needsStart);
  const surveys = vm.runInNewContext(html.slice(needsStart, listEnd) +
    '\nSURVEY_LIST.filter(({ type }) => type === "needs").map(({ id, count }) => [SURVEY_NEEDS[id].questions.length, count]);');
  const counts = [35, 33, 40, 29, 32, 30, 34];
  assert.deepEqual(Array.from(surveys, row => Array.from(row)),
    counts.map(count => [count, count + ' 题（平台节选，未核验完整原问卷）']));
  assert.doesNotMatch(html, /id="empower"|SEQUOIA_PAGES|10 题（平台节选/);
  const goStart = html.indexOf('function go(id){');
  const goEnd = html.indexOf("\ndocument.querySelectorAll('[data-go]')", goStart);
  const redirects = [];
  vm.runInNewContext(html.slice(goStart, goEnd) + "\ngo('empower');", {
    location: { assign: destination => redirects.push(destination) },
  });
  assert.deepEqual(redirects, ['/empower/']);
});

test('both book pages load the browser global before the book adapter', () => {
  for (const file of ['index.html', 'book-workbench.html']) {
    const context = vm.createContext({});
    context.window = context;
    const dependencies = read(file).matchAll(/<script src="((?:book-data|openflow-core|book-core)\.js)"><\/script>/g);
    for (const [, source] of dependencies) vm.runInContext(read(source), context);
    assert.equal(context.BookCore.VERSION, 'book-20261018', file);
    const result = context.BookCore.score(constant(BookCore.metricIds, 50));
    assert.equal(JSON.stringify(result), JSON.stringify(bookGolden['uniform 50']), file);
  }
});
