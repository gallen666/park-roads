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

test('首页首屏有可独立打开的律序快捷入口', () => {
  const page = read('index.html');
  const actions = page.match(/<div class="cta-row">([\s\S]*?)<\/div>/)?.[1] ?? '';
  assert.match(actions, /<a\b[^>]*href="\/legalflow\/"[^>]*>[^<]*律序[^<]*<\/a>/);
});

test('律序公开模块提供成员登录、律所邀请激活和官网返回入口', () => {
  const page = read('legalflow/index.html');
  assert.match(page, /href="https:\/\/law\.openflowone\.hk\/join"/);
  assert.match(page, /href="https:\/\/law\.openflowone\.hk\/join\?mode=activate"/);
  assert.match(page, /href="https:\/\/law\.openflowone\.hk\/privacy"/);
  const destinations = [...page.matchAll(/href="(https?:\/\/[^"]+)"/g)].map(match => new URL(match[1]));
  for (const destination of destinations) assert.equal(destination.origin, 'https://law.openflowone.hk');
  assert.match(page, /href="\/"/);
});

test('个人用户可从官网直接注册一次免费试用', () => {
  const page = read('legalflow/index.html');
  assert.match(page, /href="https:\/\/law\.openflowone\.hk\/join\?mode=register">免费注册试用<\/a>/);
  assert.match(page, /每个个人账号可免费试用一次，含 10 次 openflowone系统合同审查，自首次启用起 30 天内有效/);
  assert.doesNotMatch(page, /[¥￥]99|99\s*元|收银台|支付成功后|下单/);
});
