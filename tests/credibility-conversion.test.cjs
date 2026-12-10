const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');

test('主站移除占位身份与激进商业预测', () => {
  const home = read('index.html');
  for (const forbidden of [
    '某大学',
    'Dr. Jitao Dai',
    'University DBA',
    '5 年营收路径 ¥9.3 亿',
    '估值 ¥32 亿',
    '5 年累计 ¥9.3 亿',
    'A 轮 ¥1 亿'
  ]) assert.ok(!home.includes(forbidden), `主站不应包含：${forbidden}`);
  assert.ok(home.includes('OpenFlowOne · 太能控股有限公司'));
  assert.ok(home.includes('href="/government-parks/"'));
  assert.ok(home.includes('href="/pdtmm/"'));
});

test('行业研究和园区服务入口可查阅方法及申请资料', () => {
  const radar = read('Park-ROADS-Radar.html');
  const architecture = read('Park-ROADS五系统产品架构.html');
  for (const page of [radar, architecture]) assert.ok(page.includes('noindex,nofollow'));
  assert.ok(radar.includes('<h1>园区数字化同行研究</h1>'));
  assert.ok(architecture.includes('<h1>园区数字化服务流程</h1>'));
  for (const page of [radar, architecture]) assert.match(page, /href="mailto:jitao\.dai@163\.com\?subject=/);
});

test('联系页生成可追踪邮件且不在网站保存输入', () => {
  const contact = read('contact/index.html');
  assert.ok(contact.includes('<form'));
  assert.ok(contact.includes('jitao.dai@163.com'));
  assert.ok(contact.includes('OF1-${type.toUpperCase()}-${date}-${code}'));
  assert.ok(contact.includes('navigator.clipboard.writeText'));
  assert.ok(contact.includes('window.location.href = mailto'));
  assert.ok(contact.includes("new Set(['review','materials','enterprise'])"));
  assert.ok(!contact.includes('fetch('));
  assert.ok(!contact.includes('localStorage'));
  assert.ok(!contact.includes('sessionStorage'));
  assert.ok(!contact.includes('document.cookie'));
});

test('联系页与隐私说明形成完整降级路径', () => {
  const contact = read('contact/index.html');
  const privacy = read('privacy/index.html');
  assert.ok(contact.includes('再次打开邮件应用'));
  assert.ok(contact.includes('复制申请内容'));
  assert.ok(contact.includes('href="/privacy/"'));
  assert.ok(privacy.includes('联系页不会把你填写的内容上传到 OpenFlowOne 网站服务器'));
  assert.ok(privacy.includes('一般不超过12个月'));
  assert.ok(privacy.includes('正式试点开始前'));
});
