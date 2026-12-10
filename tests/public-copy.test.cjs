const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');

function* pageSources(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || ['tests','docs','node_modules'].includes(entry.name)) continue;
    const filename = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* pageSources(filename);
    else if (/\.(?:html|js)$/.test(entry.name)) yield filename;
  }
}

test('客户页面和动态文案直接介绍可用服务', () => {
  const retiredCopy = /历史|歷史|旧版|舊版|旧公开经营接口|历史拟价|首期早鸟|当年拟议|上一版|旧方案|旧报价|文献档案|原有内容保持不变|30万[–—-]60万元/;
  for (const filename of pageSources(root)) {
    const copy = fs.readFileSync(filename, 'utf8')
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/[^\n]*/gm, '');
    assert.doesNotMatch(copy, retiredCopy, path.relative(root, filename));
  }
});

test('资料中心有独立地址并兼容已有书签', () => {
  const entry = fs.readFileSync(path.join(root, 'material-history/index.html'), 'utf8');
  assert.ok(entry.includes("location.replace('/pdtmm/' + location.search + location.hash)"));
  assert.ok(entry.includes('href="/pdtmm/"'));
  assert.ok(fs.existsSync(path.join(root, 'pdtmm/index.html')));
});
