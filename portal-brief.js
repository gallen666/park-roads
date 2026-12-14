(function (root) {
  'use strict';

  const inNode = typeof module !== 'undefined' && module.exports;
  const stakes = inNode ? require('./book-data.js') : root.BOOK_STAKES;
  const OpenFlowCore = inNode ? require('./openflow-core.js') : root.OpenFlowCore;
  const BookCore = inNode ? require('./book-core.js') : root.BookCore;
  const groups = stakes.map(({ id, name, stakeWeight, indicators }) => ({
    id, name, weight: stakeWeight,
    indicators: indicators.map(({ id, w }) => ({ id, weight: w })),
  }));

  function bookSpread(values) {
    // Compare exact decimals so binary floating-point noise does not split ties.
    const { subjects } = OpenFlowCore.weightedScores(groups, values);
    return OpenFlowCore.spread(subjects);
  }

  function signed(value, places) {
    const number = Number(value.toFixed(places));
    return (number > 0 ? '+' : '') + number.toFixed(places);
  }

  function buildA4BriefHTML(values, baseline) {
    const current = BookCore.score(values);
    const reference = BookCore.score(baseline);
    const { gap, high, low } = bookSpread(values);
    const extremes = gap === '0' ? '七方并列最高与最低' : `最高 ${high.name} · 最低 ${low.name}`;
    const bars = stakes.map(({ id, short }, index) => {
      const score = current.groups[id];
      const x = 72 + index * 86;
      const height = score * 1.15;
      const y = 140 - height;
      return `<rect data-stake="${id}" x="${x - 18}" y="${y}" width="36" height="${height}" rx="2" fill="#12678b"/>
        <text x="${x}" y="${y - 6}" text-anchor="middle">${score.toFixed(1)}</text>
        <text x="${x}" y="160" text-anchor="middle">${short}</text>`;
    }).join('');
    const rows = stakes.map(({ id, name, stakeWeight }) => {
      const score = current.groups[id];
      return `<tr><th scope="row">${name}</th><td>${(stakeWeight * 100).toFixed(1)}%</td><td>${score.toFixed(2)}</td><td>${(stakeWeight * score).toFixed(2)}</td></tr>`;
    }).join('');
    const changes = stakes.flatMap(({ short, stakeWeight, indicators }) =>
      indicators.map(({ id, name, w }) => ({
        name: `${short} · ${name}`, before: baseline[id], after: values[id],
        impact: (values[id] - baseline[id]) * w * stakeWeight,
      }))
    ).filter(({ before, after }) => before !== after)
      .sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact))
      .slice(0, 3);
    const changeRows = changes.map(({ name, before, after, impact }) =>
      `<tr><th scope="row">${name}</th><td>${before.toFixed(2)} → ${after.toFixed(2)}</td><td>${signed(impact, 3)}</td></tr>`
    ).join('');
    return `<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Park-ROADS · A4 一页纸简报</title>
<style>
  @page { size: A4; margin: 12mm; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #eef2f6; color: #16283a; font: 10.5pt/1.4 system-ui, "PingFang SC", "Microsoft YaHei", sans-serif; }
  .controls, main { max-width: 186mm; margin: 14px auto; }
  .controls { display: flex; justify-content: flex-end; padding-inline: 12px; }
  button { background: #12678b; color: white; padding: 8px 15px; border: 0; border-radius: 5px; font: inherit; cursor: pointer; }
  main { background: white; padding: 8mm; }
  header { border-top: 2.5pt solid #12678b; padding-top: 3mm; }
  h1 { margin: 0 0 1mm; font-size: 23pt; }
  h2 { margin: 0 0 1mm; color: #234e67; font-size: 12pt; }
  p { margin: 0; }
  section, footer { margin-top: 4mm; break-inside: avoid; }
  .scope, footer { color: #45586a; font-size: 9pt; }
  .summary { display: grid; grid-template-columns: 1fr 1fr; gap: 4mm; border-block: 1px solid #b9cbd7; padding: 2.5mm 0; }
  .summary b { display: block; font-size: 16pt; overflow-wrap: anywhere; }
  .summary span { display: block; font-size: 9pt; }
  .chart { display: block; width: 100%; height: auto; color: #16283a; font-size: 12px; }
  table { border-collapse: collapse; width: 100%; font-size: 9.5pt; font-variant-numeric: tabular-nums; }
  th, td { padding: 1mm 0; border-bottom: 1px solid #d5dfe5; text-align: right; }
  th:first-child { text-align: left; }
  tbody th { font-weight: 500; }
  @media (max-width: 480px) {
    main { padding: 4mm; }
  }
  @media print {
    body { background: white; }
    .controls { display: none; }
    main { margin: 0; padding: 0; max-width: none; }
    .chart { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
  }
</style>
<body>
<div class="controls"><button id="print-brief" type="button">打印 / 保存为 PDF</button></div>
<main>
  <header>
    <h1>Park-ROADS 园区情景简报</h1>
    <p class="scope">书稿研究口径 · ${BookCore.VERSION}（情景演示，非评级认证）</p>
  </header>
  <section class="summary" aria-label="情景摘要">
    <div><h2>当前情景 DTSI</h2><b>${current.total.toFixed(2)}%</b>
      <span>演示基线 ${reference.total.toFixed(2)}% · 差值 ${signed(current.total - reference.total, 2)} 个百分点</span>
      <span>45% / 60% 分析参照 · ${BookCore.band(current.total)}</span></div>
    <div><h2>七方极差（最高 − 最低）</h2><b>${gap} 分</b><span>${extremes}</span></div>
  </section>
  <section>
    <h2>七方主体当前得分（0–100 分）</h2>
    <svg class="chart" viewBox="0 0 640 166" role="img" aria-label="七方主体得分柱状图，具体得分见下表" fill="currentColor">
      <path d="M34 25H624 M34 82.5H624 M34 140H624" fill="none" stroke="#b9cbd7"/>
      <text x="3" y="29">100</text><text x="10" y="86.5">50</text><text x="17" y="144">0</text>
      ${bars}
    </svg>
  </section>
  <section>
    <h2>七方加权贡献</h2>
    <table aria-label="七方主体贡献">
      <thead><tr><th scope="col">主体</th><th scope="col">权重</th><th scope="col">得分（分）</th><th scope="col">DTSI 贡献（百分点）</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </section>
  <section>
    <h2>较演示基线的关键变动指标</h2>
    ${changes.length ? `<table aria-label="按 DTSI 贡献变化绝对值取前三项">
      <thead><tr><th scope="col">主体与指标</th><th scope="col">基线 → 当前（分）</th><th scope="col">DTSI 变化（百分点）</th></tr></thead>
      <tbody>${changeRows}</tbody></table>` : '<p>当前 35 项输入与演示基线一致。</p>'}
  </section>
  <footer>按当前 35 项情景输入与书稿权重作静态核算。45% 与 60% 用于研究分析。情景输入及结果仅供讨论，不能作为实测、预测或认证依据。</footer>
</main>
</body>
</html>`;
  }

  const api = { bookSpread, buildA4BriefHTML };
  if (inNode) module.exports = api;
  else root.PortalBrief = api;
})(typeof window !== 'undefined' ? window : globalThis);
