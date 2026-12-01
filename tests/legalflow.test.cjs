const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const read = file => readFileSync(path.join(__dirname, '..', file), 'utf8');

test('首页与经营系统导航可直接打开律序独立模块', () => {
  for (const file of ['index.html', 'management-os/index.html']) {
    const nav = read(file).match(/<nav\b[^>]*>[\s\S]*?<\/nav>/i)?.[0] ?? '';
    const link = nav.match(/<a\b[^>]*\bhref="\/legalflow\/"[^>]*>[^<]*律序[^<]*<\/a>/i);
    assert.ok(link, file);
    assert.doesNotMatch(link[0], /\bdata-go=/);
  }
});

test('律序公开模块提供成员登录和官网返回入口', () => {
  const page = read('legalflow/index.html');
  assert.match(page, /href="https:\/\/lvxu-legalflow\.yiledai\.chatgpt\.site\/join"/);
  assert.match(page, /href="\/"/);
});
