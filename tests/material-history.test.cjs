const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const site = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(site, name), 'utf8');
const versions = JSON.parse(read('material-history/versions.json')).versions;
const catalog = read('material-history/index.html');

test('从首页进入历史资料馆可找到全部撤下文件及每份阅读版本', () => {
  assert.match(read('index.html'), /href="\/material-history\/"/);
  const assets = fs.readdirSync(site).filter(name => name.endsWith('.docx') || /Certificate.*\.svg$/.test(name));
  assert.equal(assets.filter(name => name.endsWith('.docx')).length, 7);
  assert.equal(assets.filter(name => name.endsWith('.svg')).length, 7);
  for (const name of assets) assert.ok(catalog.includes('href="/' + name + '"'), name);
  assert.ok(versions.length >= 64);
  assert.equal(new Set(versions.map(row => row.url)).size, versions.length);
  for (const row of versions) {
    assert.ok(catalog.includes('href="' + row.url + '"'), row.url);
    const html = read(row.url);
    assert.ok(html.includes(row.replaced) && html.includes(row.commit.slice(0, 7)), row.url);
    assert.doesNotMatch(html, /<(?:script|iframe|form|object|embed)\b/i);
    assert.match(html, /form-action 'none'/);
  }
});

test('原网址保留十章体系、五天课程及可预览的 L1 证书', () => {
  const model = read('PDTMM-1.0.html');
  for (let i = 1; i <= 10; i++) assert.ok(model.includes('id="part' + i + '"'));
  const training = read('PDTMM-Training.html');
  for (let i = 1; i <= 5; i++) assert.match(training, new RegExp('Day\\s*' + i + '\\b', 'i'));
  assert.equal(read('PDTMM-Certificate-L1.svg'), read('material-history/original/PDTMM-Certificate-L1.svg').replace('DTSI < 40', 'DTSI &lt; 40'));
});
