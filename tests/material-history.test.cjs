const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const site = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(site, name), 'utf8');
const catalog = read('material-history/index.html');

test('从首页进入 PDTMM 资料中心可找到专题、配套文档和证书样张', () => {
  assert.ok(read('index.html').includes('href="/material-history/">PDTMM 资料中心</a>'));
  assert.ok(catalog.includes('<h1>PDTMM 资料中心</h1>'));
  for (const url of ['/PDTMM-1.0.html', '/PDTMM-Training.html']) {
    assert.ok(catalog.includes('href="' + url + '"'));
  }
  const assets = fs.readdirSync(site).filter(name => name.endsWith('.docx') || /Certificate.*\.svg$/.test(name));
  assert.equal(assets.filter(name => name.endsWith('.docx')).length, 7);
  assert.equal(assets.filter(name => name.endsWith('.svg')).length, 7);
  for (const name of assets) assert.ok(catalog.includes('href="/' + name + '"'), name);
});

test('网站已撤下旧网页正文、版本索引和栏目入口', () => {
  for (const filename of ['material-history/versions', 'material-history/versions.json']) {
    assert.equal(fs.existsSync(path.join(site, filename)), false, filename);
  }
  for (const content of [catalog, read('index.html')]) {
    assert.doesNotMatch(content, /(?:href="[^"]*#versions"|id="versions"|历次网页正文|历史资料馆)/);
  }
});

test('原网址保留十章体系、五天课程及可预览的 L1 证书', () => {
  const model = read('PDTMM-1.0.html');
  for (let i = 1; i <= 10; i++) assert.ok(model.includes('id="part' + i + '"'));
  const training = read('PDTMM-Training.html');
  for (let i = 1; i <= 5; i++) assert.match(training, new RegExp('Day\\s*' + i + '\\b', 'i'));
  assert.equal(read('PDTMM-Certificate-L1.svg'), read('material-history/original/PDTMM-Certificate-L1.svg').replace('DTSI < 40', 'DTSI &lt; 40'));
});
