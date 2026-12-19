const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const site = path.resolve(__dirname, '..');
const { publicEmail } = require('../site-contact.js');
const read = name => fs.readFileSync(path.join(site, name), 'utf8');
const catalog = read('material-history/index.html');

test('从首页进入 PDTMM 资料中心可找到专题、配套文档和证书样张', () => {
  assert.ok(read('index.html').includes('href="/material-history/">PDTMM 资料中心</a>'));
  assert.ok(catalog.includes('<h1>PDTMM 资料中心</h1>'));
  for (const url of ['/PDTMM-1.0.html', '/PDTMM-Training.html']) {
    assert.ok(catalog.includes('href="' + url + '"'));
  }
  const requests = [...catalog.matchAll(/<a class="request-link" href="([^"]+)" aria-label="致信索取《([^》]+)》">致信索取<\/a>/g)];
  assert.equal(requests.length, 14, '七份文档和七种证书');
  assert.equal(new Set(requests.map(match => match[2])).size, 14);
  for (const [, href, title] of requests) {
    const email = new URL(href.replaceAll('&amp;', '&'));
    assert.equal(email.protocol, 'mailto:');
    assert.equal(email.pathname, publicEmail);
    assert.equal(email.searchParams.get('subject'), '资料索取｜' + title);
    assert.ok(email.searchParams.get('body').includes(title));
  }
  assert.doesNotMatch(catalog, /(?:href|src)="[^"]*\.(?:docx|svg)"/i);
  assert.doesNotMatch(catalog, /\sdownload(?:\s|=|>)/i);
});

test('网站已撤下旧网页正文、版本索引和栏目入口', () => {
  for (const filename of ['material-history/versions', 'material-history/versions.json']) {
    assert.equal(fs.existsSync(path.join(site, filename)), false, filename);
  }
  for (const content of [catalog, read('index.html')]) {
    assert.doesNotMatch(content, /(?:href="[^"]*#versions"|id="versions"|历次网页正文|历史资料馆)/);
  }
});

test('原网址保留十章体系和五天课程，并提供培训材料索取入口', () => {
  const model = read('PDTMM-1.0.html');
  for (let i = 1; i <= 10; i++) assert.ok(model.includes('id="part' + i + '"'));
  const training = read('PDTMM-Training.html');
  assert.doesNotMatch(training, /2026\s*年?\s*(?:首期|开班)|早鸟优惠|招生限\s*30\s*人/);
  for (let i = 1; i <= 5; i++) assert.match(training, new RegExp('Day\\s*' + i + '\\b', 'i'));
  const panel = training.match(/<h2>完整资料 · 致信索取<\/h2>([\s\S]*?)<!-- 师资 -->/)[1];
  const links = [...panel.matchAll(/<a [^>]*href="([^"]+)"[^>]*>/g)];
  assert.deepEqual(links.map(link => {
    const draft = new URL(link[1].replaceAll('&amp;', '&'));
    assert.equal(draft.protocol, 'mailto:');
    assert.equal(draft.pathname, publicEmail);
    return draft.searchParams.get('subject');
  }), ['PDTMM 认证师培训课程大纲', 'PDTMM 认证师培训手册', 'CPA-PDTMM 评估师证书样张', 'PDTMM 1.0 标准介绍'].map(name => '资料索取｜' + name));
  assert.doesNotMatch(panel, /报名咨询|openflowone\.com|招生限|早鸟/);
  for (const page of [training, model, read('Park-ROADS-Radar.html'), read('Park-ROADS五系统产品架构.html')]) {
    assert.doesNotMatch(page, /(?:href|src)="[^"]*\.(?:docx|svg)"/i);
  }
});

test('发布目录不包含可直接取走的资料附件', () => {
  const material = /\.(?:docx?|xlsx?|pptx?|pdf|csv|zip|epub)$|certificate.*\.svg$/i;
  function check(folder) {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || ['node_modules', 'tests'].includes(entry.name)) continue;
      const filename = path.join(folder, entry.name);
      if (entry.isDirectory()) check(filename);
      else assert.ok(!material.test(entry.name), path.relative(site, filename));
    }
  }
  check(site);
});
