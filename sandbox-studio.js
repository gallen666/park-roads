(function (root) {
  'use strict';

  const commonJS = typeof module === 'object' && module.exports;
  const stakes = commonJS ? require('./book-data.js') : root.BOOK_STAKES;
  const Book = commonJS ? require('./book-core.js') : root.BookCore;
  const Core = commonJS ? require('./openflow-core.js') : root.OpenFlowCore;
  const Bus = commonJS ? require('./workspace-bus.js') : root.OpenFlowBus;
  const groups = stakes.map(({id, name, stakeWeight, indicators}) => ({
    id, name, weight: stakeWeight,
    indicators: indicators.map(({id, w}) => ({id, weight: w})),
  }));
  const metrics = stakes.flatMap(({short, indicators}) => indicators.map(({id, name}) => ({
    id, name: short + ' · ' + name,
  })));
  const evidenceFields = ['raw', 'source', 'observedAt', 'owner', 'method', 'quality'];
  const qualities = ['待核验', '已核验'];
  const resources = [
    {id: 'budget', name: '预算（万元）'},
    {id: 'months', name: '周期（月）'},
    {id: 'staff', name: '人力（人月）'},
  ];

  function readIndicator(id, storage) {
    if (!Book.metricIds.includes(id)) throw Error('未知指标');
    const workspace = Bus.read(storage);
    return {...workspace.evidence[id], target: workspace.targets[id].target};
  }

  function saveIndicator(id, patch, storage) {
    if (!Book.metricIds.includes(id)) throw Error('未知指标');
    if (Object.hasOwn(patch, 'quality') && !qualities.includes(patch.quality)) {
      throw Error('请选择待核验或已核验');
    }
    return Bus.update(workspace => {
      const evidence = workspace.evidence[id];
      const target = workspace.targets[id];
      const before = {...evidence, target: target.target};
      for (const field of evidenceFields) {
        if (Object.hasOwn(patch, field)) evidence[field] = patch[field];
      }
      if (Object.hasOwn(patch, 'target')) target.target = patch.target;
      if (workspace.meta.decisionStatus === '已人工确认' &&
          [...evidenceFields, 'target'].some(field => Object.hasOwn(patch, field) && before[field] !== patch[field])) {
        workspace.meta.decisionStatus = '待确认';
      }
      return workspace;
    }, storage);
  }

  function snapshot(values) {
    if (!Book.metricIds.every(id => Book.pct(values?.[id]))) throw Error('须提供完整的 35 项 0–100 情景值');
    return Object.fromEntries(Book.metricIds.map(id => [id, values[id]]));
  }

  function summarize(values) {
    const scores = snapshot(values);
    const {subjects} = Core.weightedScores(groups, scores);
    const {total, groups: groupScores} = Book.score(scores);
    return {total, gap: Core.spread(subjects).gap, subjects, groupScores};
  }

  function difference(a, b) {
    const places = Math.max(a.places, b.places);
    const units = b.units * 10n ** BigInt(places - b.places) - a.units * 10n ** BigInt(places - a.places);
    return {delta: Number(units + 'e-' + places), harmed: units < 0n};
  }

  function checkResources(demand = {}, limits = {}) {
    const known = value => Number.isFinite(value) && value >= 0;
    const rows = resources.map(({id, name}) => {
      const required = known(demand[id]) ? demand[id] : null;
      const limit = known(limits[id]) ? limits[id] : null;
      const feasible = required === null || limit === null ? null : required <= limit;
      return {id, name, required, limit, feasible};
    });
    const exceedsLimit = rows.some(row => row.feasible === false);
    const fullyKnown = rows.every(row => row.feasible !== null);
    return {rows, feasible: exceedsLimit ? false : fullyKnown ? true : null};
  }

  function compare(a, b, limits = {}) {
    const A = summarize(a.values);
    const B = summarize(b.values);
    return {
      A, B,
      changes: A.subjects.map(({id, name, score}, index) => ({
        id, name, ...difference(score, B.subjects[index].score),
      })),
      resourcesA: checkResources(a.demand, limits),
      resourcesB: checkResources(b.demand, limits),
    };
  }

  function parseProposal(link) {
    let url;
    try { url = new URL(link); }
    catch { throw Error('请输入完整的分享链接'); }
    if (!['http:', 'https:', 'file:'].includes(url.protocol)) throw Error('分享链接协议无效');
    const params = url.searchParams.getAll('s');
    if (url.hash.startsWith('#sandbox?')) params.push(...new URLSearchParams(url.hash.slice(9)).getAll('s'));
    if (params.length !== 1) throw Error('须包含一个情景参数 s');
    const parts = params[0].split(',');
    if (parts.length !== Book.metricIds.length) throw Error('须提供完整的 35 项 0–100 情景值');
    const entries = Book.metricIds.map((id, i) => [id, parts[i]]);
    if (!Core.weightedScores(groups, Object.fromEntries(entries)).complete) {
      throw Error('须提供完整的 35 项 0–100 情景值');
    }
    return Object.fromEntries(entries.map(([id, value]) => [id, Number(value)]));
  }

  function consensus(input) {
    const lines = input.split(/\r?\n/).map((link, i) => ({link: link.trim(), line: i + 1})).filter(({link}) => link);
    if (lines.length < 2 || lines.length > 7) throw Error('请粘贴 2–7 条分享链接，每行一条');
    const proposals = lines.map(({link, line}) => {
      try { return parseProposal(link); }
      catch (error) { throw Error('第 ' + line + ' 行：' + error.message); }
    });
    const rows = metrics.map(metric => {
      const values = proposals.map(proposal => proposal[metric.id]);
      const min = Math.min(...values);
      const max = Math.max(...values);
      return {...metric, min, max, gap: max - min, mean: values.reduce((sum, n) => sum + n, 0) / values.length};
    });
    const mean = Object.fromEntries(rows.map(({id, mean}) => [id, mean]));
    return {
      proposals: proposals.map(summarize),
      top: rows.slice().sort((a, b) => b.gap - a.gap).slice(0, 5),
      rows, mean, summary: summarize(mean),
    };
  }

  function demoLinks(base) {
    const url = new URL(base);
    url.search = '';
    return stakes.map((role, index) => {
      const priorities = new Set(role.indicators.map(({id}) => id));
      const values = Book.metricIds.map(id => priorities.has(id) ? 85 - index : 48 + index);
      url.hash = 'sandbox?s=' + encodeURIComponent(values.join(','));
      return url.href;
    });
  }

  const format = value => value === null ? '待补' : Number(value.toPrecision(6)).toString();
  const formatGap = value => value === null ? '待补' : Number(Number(value).toFixed(2)).toString();
  const signed = value => (value > 0 ? '+' : '') + format(value);
  const status = feasible => feasible === null ? '待补' : feasible ? '上限内' : '超限';
  const number = value => value === '' ? null : Number(value);
  const table = (headers, rows) => '<table><thead><tr>' +
    headers.map(header => '<th scope="col">' + header + '</th>').join('') +
    '</tr></thead><tbody>' + rows.join('') + '</tbody></table>';

  function mount({document: doc, readValues, presets, applyMean, notify, storage, shareBase}) {
    const byId = id => doc.getElementById(id);
    const drawer = byId('studio-drawer');
    const drawerForm = byId('studio-evidence-form');
    const drawerStatus = byId('studio-evidence-status');
    const drawerFields = [...evidenceFields, 'target'];
    const drawerValues = () => Object.fromEntries(drawerFields.map(field => {
      const value = drawerForm.elements.namedItem(field).value;
      return [field, field === 'target' ? number(value) : value];
    }));
    let indicatorId, openedValues;
    doc.addEventListener('click', event => {
      const trigger = event.target.closest('[data-studio-evidence]');
      if (!trigger) return;
      try {
        indicatorId = trigger.dataset.studioEvidence;
        const record = readIndicator(indicatorId, storage);
        byId('studio-indicator').textContent = metrics.find(({id}) => id === indicatorId).name;
        for (const field of drawerFields) drawerForm.elements.namedItem(field).value = record[field] ?? '';
        if (!qualities.includes(record.quality)) drawerForm.elements.namedItem('quality').value = '待核验';
        openedValues = drawerValues();
        drawerStatus.textContent = '';
        drawer.showModal();
      } catch (error) { notify('读取证据台账失败：' + error.message); }
    });
    drawerForm.addEventListener('submit', event => {
      event.preventDefault();
      const values = drawerValues();
      const patch = Object.fromEntries(drawerFields.filter(field => values[field] !== openedValues[field])
        .map(field => [field, values[field]]));
      if (!Object.keys(patch).length) {
        drawerStatus.textContent = '没有需要保存的修改';
        return;
      }
      try {
        saveIndicator(indicatorId, patch, storage);
        openedValues = values;
        drawerStatus.textContent = '已保存到本地项目档案';
      } catch (error) { drawerStatus.textContent = '保存失败：' + error.message; }
    });

    const battle = byId('studio-battle');
    const battleButton = byId('studio-battle-toggle');
    const battleResults = byId('studio-battle-results');
    const resourceForm = byId('studio-resource-form');
    const battleStatus = byId('studio-battle-status');
    const plans = {A: null, B: null};
    function refreshBattle() {
      let limits = {};
      battleStatus.textContent = '方案 A：' + (plans.A?.label ?? '待保存') + ' · 方案 B：' + (plans.B?.label ?? '待保存');
      try { limits = Bus.read(storage).limits; }
      catch (error) { battleStatus.textContent += '。读取工作台上限失败：' + error.message; }
      if (!plans.A || !plans.B) return;
      const demand = plan => Object.fromEntries(resources.map(({id}) => {
        const input = resourceForm.elements.namedItem(plan + '-' + id);
        return [id, input.validity.valid ? number(input.value) : null];
      }));
      const result = compare({values: plans.A.values, demand: demand('A')},
        {values: plans.B.values, demand: demand('B')}, limits);
      battleResults.innerHTML = table(['情景核算', '方案 A', '方案 B', 'B−A（百分点）'], [
        '<tr><th scope="row">总 DTSI</th><td>' + format(result.A.total) + '%</td><td>' + format(result.B.total) + '%</td><td></td></tr>',
        '<tr><th scope="row">七方极差原值（百分点）</th><td>' + result.A.gap + '</td><td>' + result.B.gap + '</td><td></td></tr>',
        ...result.changes.map(({id, name, delta, harmed}) =>
          '<tr><th scope="row">' + name + '</th><td>' + format(result.A.groupScores[id]) +
          '%</td><td>' + format(result.B.groupScores[id]) +
          '%</td><td' + (harmed ? ' class="studio-harmed"' : '') + '>' + signed(delta) + (harmed ? ' · 受损方' : '') + '</td></tr>'),
      ]) + table(['资源核对', '工作台上限', '方案 A', '方案 B'],
        result.resourcesA.rows.map((row, i) => {
          const other = result.resourcesB.rows[i];
          return '<tr><th scope="row">' + row.name + '</th><td>' + format(row.limit) + '</td><td>' +
            format(row.required) + ' · ' + status(row.feasible) + '</td><td>' +
            format(other.required) + ' · ' + status(other.feasible) + '</td></tr>';
        }).concat('<tr><th scope="row">可行性</th><td></td><td>' + status(result.resourcesA.feasible) +
          '</td><td>' + status(result.resourcesB.feasible) + '</td></tr>'));
    }
    battleButton.addEventListener('click', () => {
      battle.hidden = !battle.hidden;
      battleButton.setAttribute('aria-expanded', String(!battle.hidden));
      if (!battle.hidden) {
        refreshBattle();
        byId('studio-battle-heading').focus();
      }
    });
    function savePlan(slot, values, label) {
      plans[slot] = {values: snapshot(values), label};
      for (const {id} of resources) resourceForm.elements.namedItem(slot + '-' + id).value = '';
      byId('studio-resources-' + slot).disabled = false;
    }
    for (const slot of ['A', 'B']) {
      byId('studio-save-' + slot).addEventListener('click', () => {
        savePlan(slot, readValues(), '当前滑杆快照');
        refreshBattle();
      });
    }
    byId('studio-load-pair').addEventListener('click', () => {
      savePlan('A', presets.A.values, presets.A.label);
      savePlan('B', presets.B.values, presets.B.label);
      refreshBattle();
    });
    resourceForm.addEventListener('submit', event => event.preventDefault());
    resourceForm.addEventListener('input', refreshBattle);
    doc.defaultView.addEventListener('storage', event => {
      if ((event.key === Bus.KEY || event.key === null) && !battle.hidden) refreshBattle();
    });

    const meeting = byId('studio-consensus');
    const links = byId('studio-proposals');
    const meetingForm = byId('studio-consensus-form');
    const meetingStatus = byId('studio-consensus-status');
    const meetingResults = byId('studio-consensus-results');
    const apply = byId('studio-apply-mean');
    let pendingMean;
    function clearConsensus() {
      pendingMean = null;
      apply.disabled = true;
      meetingResults.innerHTML = '';
      meetingStatus.textContent = '';
    }
    function calculateConsensus(demo = false) {
      clearConsensus();
      try {
        const result = consensus(links.value);
        meetingResults.innerHTML = table(['提案', '总 DTSI', '七方极差原值（百分点）'],
          [...result.proposals.map((proposal, i) => ({
            ...proposal, label: demo ? stakes[i].name : '提案 ' + (i + 1),
          })), {...result.summary, label: '共识均值方案'}].map(({label, total, gap}) =>
            '<tr><th scope="row">' + label + '</th><td>' + format(total) + '%</td><td>' + formatGap(gap) + '</td></tr>')) +
          '<h3>分歧最大 Top 5 指标</h3>' + table(['指标', '最低', '最高', '提案极差（百分点）'],
            result.top.map(({name, min, max, gap}) =>
              '<tr><th scope="row">' + name + '</th><td>' + format(min) + '%</td><td>' + format(max) +
              '%</td><td>' + format(gap) + '</td></tr>')) +
          '<details><summary>查看共识均值方案的 35 项指标</summary>' +
          table(['指标', '均值'], result.rows.map(({name, mean}) =>
            '<tr><th scope="row">' + name + '</th><td>' + format(mean) + '%</td></tr>')) + '</details>';
        pendingMean = result.mean;
        apply.disabled = false;
        meetingStatus.textContent = '已汇总 ' + result.proposals.length + ' 条提案';
      } catch (error) { meetingStatus.textContent = error.message; }
    }
    for (const button of doc.querySelectorAll('[data-studio-consensus]')) {
      button.addEventListener('click', () => meeting.showModal());
    }
    for (const button of doc.querySelectorAll('[data-studio-close]')) {
      button.addEventListener('click', () => button.closest('dialog').close());
    }
    meetingForm.addEventListener('submit', event => {
      event.preventDefault();
      calculateConsensus();
    });
    links.addEventListener('input', clearConsensus);
    byId('studio-demo').addEventListener('click', () => {
      links.value = demoLinks(shareBase).join('\n');
      calculateConsensus(true);
    });
    apply.addEventListener('click', () => {
      if (!pendingMean) return;
      try {
        meeting.close();
        applyMean(pendingMean);
        notify('已将 35 项共识均值应用到沙盘');
      } catch (error) {
        meeting.showModal();
        meetingStatus.textContent = error.message;
      }
    });
  }

  const api = {readIndicator, saveIndicator, compare, checkResources, parseProposal, consensus, demoLinks, mount};
  if (commonJS) module.exports = api;
  else root.OpenFlowStudio = api;
})(typeof window !== 'undefined' ? window : globalThis);
