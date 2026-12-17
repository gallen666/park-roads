/* T/YSZJJ 004—2026 Annex A. Shared by the standard and scene assessments. */
(function(root){
  'use strict';
  const groups = [
    { id: 'X1', name: '地方政府', weight: 0.257, indicators: [
      { id: 'G1', name: '数字经济发展环境指数', weight: 0.444 },
      { id: 'G2', name: '数字基础设施建设指数', weight: 0.249 },
      { id: 'G3', name: '人才吸引和培养指数', weight: 0.152 },
      { id: 'G4', name: '数字经济生态体系指数', weight: 0.101 },
      { id: 'G5', name: '创新与技术企业比例', weight: 0.054 },
    ] },
    { id: 'X2', name: '资产持有方', weight: 0.187, indicators: [
      { id: 'G6', name: '资产增值率', weight: 0.561 },
      { id: 'G7', name: '品牌影响力指标', weight: 0.122 },
      { id: 'G8', name: '投资回报率', weight: 0.117 },
      { id: 'G9', name: '维护和运营成本比', weight: 0.108 },
      { id: 'G10', name: '租赁率和租金水平', weight: 0.092 },
    ] },
    { id: 'X3', name: '园区运营方', weight: 0.143, indicators: [
      { id: 'G11', name: '数字化服务满意度', weight: 0.420 },
      { id: 'G12', name: '数字化运营效率提升率', weight: 0.267 },
      { id: 'G13', name: '数字化服务创新指数', weight: 0.160 },
      { id: 'G14', name: '合作伙伴网络密度', weight: 0.090 },
      { id: 'G15', name: '数字化应用覆盖率', weight: 0.063 },
    ] },
    { id: 'X4', name: '入驻企业', weight: 0.120, indicators: [
      { id: 'G16', name: '数字化转型程度', weight: 0.377 },
      { id: 'G17', name: '市场竞争力指数', weight: 0.221 },
      { id: 'G18', name: '数字化技术创新产出率', weight: 0.153 },
      { id: 'G19', name: '客户体验满意度', weight: 0.150 },
      { id: 'G20', name: '员工数字化技能提升率', weight: 0.099 },
    ] },
    { id: 'X5', name: '科研院所', weight: 0.110, indicators: [
      { id: 'G21', name: '科研成果转化率', weight: 0.484 },
      { id: 'G22', name: '产学研合作项目数量', weight: 0.221 },
      { id: 'G23', name: '学术影响力指数', weight: 0.156 },
      { id: 'G24', name: '数字化技术创新率', weight: 0.094 },
      { id: 'G25', name: '人才培养贡献率', weight: 0.045 },
    ] },
    { id: 'X6', name: '入驻企业员工', weight: 0.093, indicators: [
      { id: 'G26', name: '技能提升与适应性', weight: 0.521 },
      { id: 'G27', name: '数字化工具使用熟练度', weight: 0.238 },
      { id: 'G28', name: '工作满意度与效率提升', weight: 0.114 },
      { id: 'G29', name: '数字化创新参与度指数', weight: 0.079 },
      { id: 'G30', name: '职业发展机会感知指数', weight: 0.048 },
    ] },
    { id: 'X7', name: '周边居民', weight: 0.090, indicators: [
      { id: 'G31', name: '数字化服务接入度指数', weight: 0.503 },
      { id: 'G32', name: '生活质量提升指数', weight: 0.254 },
      { id: 'G33', name: '社区互动与参与度指数', weight: 0.137 },
      { id: 'G34', name: '社会包容度指数', weight: 0.064 },
      { id: 'G35', name: '公共安全度指数', weight: 0.042 },
    ] },
  ];
  if (typeof module === 'object' && module.exports) module.exports = groups;
  else root.ParkStandardGroups = groups;
})(typeof globalThis !== 'undefined' ? globalThis : this);
