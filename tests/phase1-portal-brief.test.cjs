const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const home = read('index.html');
const standard = read('park-standard/index.html');
const BookCore = require('../book-core.js');
const PortalBrief = require('../portal-brief.js');

const uniform = value => Object.fromEntries(BookCore.metricIds.map(id => [id, value]));
const baseline = uniform(50);
const scenario = { ...baseline, gov_env: 75, c_acc: 40 };

test('三层导览位于原首屏与功能卡之间，入口和移动布局齐全', () => {
  const area = home.match(/<section class="home-layers" id="home-layers"[\s\S]*?<\/section>/)[0];
  assert.ok(home.indexOf(area) > home.indexOf('class="hero-stats"'));
  assert.ok(home.indexOf(area) < home.indexOf('class="feature-grid"'));
  const cards = area.match(/<article class="home-layer">[\s\S]*?<\/article>/g);
  assert.equal(cards.length, 3);
  const links = cards.map(card => [...card.matchAll(/href="([^"]+)"/g)].map(([, href]) => href));
  assert.deepEqual(links, [
    ['/park-standard/', '/park-upgrade/', '/eco-park/', 'book-workbench.html'],
    ['/government-parks/?source=home-layers', '/contact/?intent=review&amp;source=homepage'],
    ['/management-os/?source=home-layers', '/legalflow/', '/finance/', '/procurement-services/', '/growth-os/'],
  ]);
  assert.match(cards[0], /宏观园区共治[\s\S]*data-go="sandbox">政策沙盘/);
  assert.match(cards[1], /中观政府与城市问责/);
  assert.match(cards[2], /微观企业经营交付/);
  assert.match(home, /\.home-layer-grid\{[^}]*repeat\(3,minmax\(0,1fr\)\)/);
  assert.match(home, /@media \(max-width: 900px\)\{[^@]*\.home-layer-grid\{grid-template-columns:1fr\}/);
  assert.equal((home.match(/href="\/government-parks\/"/g) || []).length, 1);
});

test('七方极差保留十进制原值，基线和均衡预设无尾差', () => {
  for (const values of [uniform(0), baseline, uniform(75), uniform(100)]) {
    assert.equal(PortalBrief.bookSpread(values).gap, '0');
  }
  const { gap, high, low } = PortalBrief.bookSpread(scenario);
  assert.equal(gap, '16.13');
  assert.equal(high.name, '地方政府');
  assert.equal(low.name, '周边居民');
  assert.equal(PortalBrief.bookSpread({ ...baseline, gov_env: 50.01 }).gap, '0.00444');
});

test('沙盘随重算刷新极差，团标分级留在标准页', () => {
  const hud = home.slice(home.indexOf('<div class="dtsi-headline">'), home.indexOf('<!-- En-ROADS Kaya'));
  assert.match(hud, /七方极差[\s\S]*id="spread_gap"[\s\S]*id="spread_extremes"/);
  assert.match(hud, /href="\/park-standard\/">书稿情景核算 · 团标分级见标准页/);
  assert.doesNotMatch(hud, /T\/YSZJJ|\bL[1-5]\b|较低|差距过大/);
  assert.match(standard, /本页采用团标 <b>T\/YSZJJ 004—2026<\/b> 实施口径。书稿研究口径以 45% \/ 60%[\s\S]*href="\/#sandbox"[\s\S]*href="\/book-workbench.html"/);

  const update = home.slice(home.indexOf('function rerun(){'), home.indexOf('  // 更新主体卡'));
  const elements = new Map();
  const context = vm.createContext({
    document: { getElementById(id) {
      if (!elements.has(id)) elements.set(id, {});
      return elements.get(id);
    } },
    isPublishedReport: () => false,
    STAKES: require('../book-data.js'),
    state: baseline,
    computeStakeScore: (values, stake) => BookCore.score(values).groups[stake.id],
    PortalBrief,
  });
  vm.runInContext(update + '}\nrerun();', context);
  assert.equal(elements.get('spread_gap').textContent, '0');
  assert.equal(elements.get('spread_extremes').textContent, '七方并列最高与最低');
  context.state = scenario;
  vm.runInContext('rerun();', context);
  assert.equal(elements.get('spread_gap').textContent, '16.13');
  assert.equal(elements.get('spread_extremes').textContent, '最高 地方政府 · 最低 周边居民');
});

test('A4 简报使用当前书稿核算，图表和打印样式自包含', () => {
  const html = PortalBrief.buildA4BriefHTML(scenario, baseline);
  assert.match(html, /@page\s*\{\s*size:\s*A4/);
  assert.match(html, /@media print\s*\{[\s\S]*\.controls \{ display: none; \}/);
  assert.match(html, /书稿研究口径 · book-20261018（情景演示，非评级认证）/);
  assert.doesNotMatch(html, /T\/YSZJJ|\bL[1-5]\b|<script\b|<link\b|\b(?:src|href)=|https?:\/\/|@import/);
  assert.match(html, /<svg[\s\S]*<\/svg>/);
  assert.equal((html.match(/<rect data-stake=/g) || []).length, 7);
  const [contributions, changes] = [...html.matchAll(/<tbody>([\s\S]*?)<\/tbody>/g)].map(([, body]) => body);
  assert.equal((contributions.match(/<tr>/g) || []).length, 7);
  assert.match(contributions, /地方政府<\/th><td>25\.7%<\/td><td>61\.10<\/td><td>15\.70/);
  assert.match(html, /<b>52\.40%<\/b>[\s\S]*50\.00% · 差值 \+2\.40 个百分点/);
  assert.match(html, /45% \/ 60% 分析参照 · 45%至不足60%分析区间/);
  assert.match(html, /16\.13 分<\/b><span>最高 地方政府 · 最低 周边居民/);
  assert.match(changes, /数字经济发展环境指数[\s\S]*50\.00 → 75\.00[\s\S]*\+2\.853[\s\S]*数字化服务接入度指数/);
  assert.match(PortalBrief.buildA4BriefHTML(baseline, baseline), /当前 35 项输入与演示基线一致/);
  assert.match(PortalBrief.buildA4BriefHTML(uniform(20), baseline), /低于45%分析区间/);
  assert.match(PortalBrief.buildA4BriefHTML(uniform(75), baseline), /60%及以上分析区间/);
});

test('沙盘与洞察工具栏从当前情景打开同一打印预览', () => {
  const toolbar = home.match(/id="sandbox_actions"[\s\S]*?<\/div>/)[0];
  const insight = home.match(/<section id="insight"[\s\S]*?<\/section>/)[0];
  for (const area of [toolbar, insight]) assert.match(area, /role="toolbar"[\s\S]*data-a4-brief>A4 一页纸简报/);

  const start = home.indexOf("for(const button of document.querySelectorAll('[data-a4-brief]'))");
  const end = home.indexOf("document.addEventListener('DOMContentLoaded'", start);
  const handlers = [];
  const documents = [];
  let print;
  let printed = 0;
  const preview = {
    document: {
      open() {}, close() {},
      write(html) { documents.push(html); },
      getElementById(id) {
        assert.equal(id, 'print-brief');
        return { addEventListener(event, callback) { assert.equal(event, 'click'); print = callback; } };
      },
    },
    print() { printed++; },
  };
  const context = vm.createContext({
    document: { querySelectorAll: () => Array.from({ length: 2 }, () => ({
      addEventListener(event, handler) { assert.equal(event, 'click'); handlers.push(handler); },
    })) },
    window: { open: () => preview },
    state: baseline, baseline, PortalBrief,
  });
  vm.runInContext(home.slice(start, end), context);
  handlers[0]();
  context.state = scenario;
  handlers[1]();
  assert.match(documents[0], /当前 35 项输入与演示基线一致/);
  assert.match(documents[1], /16\.13 分/);
  assert.equal(preview.opener, null);
  print();
  assert.equal(printed, 1);
});
