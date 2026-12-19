const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const contact = require('../site-contact.js');
const legacyPersonal = 'jitao.dai@163.com';
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');

const skipDirs = new Set(['.git', 'node_modules', 'tests']);
const textExt = new Set([
  '.html', '.js', '.cjs', '.mjs', '.css', '.md', '.txt', '.json', '.yml', '.yaml'
]);

function walkSiteFiles() {
  const files = [];
  function visit(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (skipDirs.has(entry.name) || entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (textExt.has(path.extname(entry.name).toLowerCase())) files.push(full);
    }
  }
  visit(root);
  return files;
}

test('site contact config is the public source of truth', () => {
  assert.equal(contact.publicEmail, 'contact@openflowone.hk');
  assert.ok(!Object.hasOwn(contact, 'systemSender'), 'system sender must stay disabled until owner approval');
  const source = read('site-contact.js');
  assert.match(source, /Cloudflare Email Routing/);
  assert.match(source, /163/);
  assert.match(source, /\/\/\s*systemSender:\s*'no-reply@openflowone\.hk'/);
  assert.doesNotMatch(source, /^\s*systemSender\s*:/m);
});

test('site pages and scripts do not hardcode the legacy personal mailbox', () => {
  const hits = [];
  for (const file of walkSiteFiles()) {
    const text = fs.readFileSync(file, 'utf8');
    if (!text.includes(legacyPersonal)) continue;
    hits.push(path.relative(root, file));
  }
  assert.deepEqual(hits, [], `legacy mailbox still present in: ${hits.join(', ')}`);
});

test('static contact surfaces stay consistent with the centralized public email', () => {
  const email = contact.publicEmail;
  const pages = [
    'contact/index.html',
    'privacy/index.html',
    '404.html',
    'material-history/index.html',
    'finance/index.html',
    'government-parks/index.html',
    'PDTMM-Training.html',
    'Park-ROADS-Radar.html',
    'Park-ROADS五系统产品架构.html',
    'index.html',
    'procurement-services/buy/index.html',
    'procurement-services/sell/index.html',
  ];
  for (const page of pages) {
    const html = read(page);
    assert.ok(html.includes(email), `${page} should mention ${email}`);
    assert.ok(!html.includes(legacyPersonal), `${page} must not keep ${legacyPersonal}`);
  }
});

test('dynamic contact scripts load or require the centralized config', () => {
  const buy = read('procurement-services/buy/buy.js');
  const sell = read('procurement-services/sell/sell.js');
  const diagnostic = read('procurement-services/diagnostic.js');
  const contactPage = read('contact/index.html');
  const notFound = read('404.html');
  const parkStandard = read('park-standard/index.html');

  assert.ok(buy.includes("require('../../site-contact.js')"));
  assert.ok(buy.includes('siteContact.publicEmail'));
  assert.ok(sell.includes('OpenFlowSiteContact.publicEmail'));
  assert.ok(diagnostic.includes("require('../site-contact.js')"));
  assert.ok(diagnostic.includes('siteContact.publicEmail'));
  assert.ok(diagnostic.includes('${recipient}'));

  for (const page of [contactPage, notFound, parkStandard]) {
    assert.ok(page.includes('/site-contact.js'));
    assert.ok(page.includes('OpenFlowSiteContact.publicEmail'));
  }
  assert.ok(read('procurement-services/buy/index.html').includes('/site-contact.js'));
  assert.ok(read('procurement-services/sell/index.html').includes('/site-contact.js'));
  assert.ok(read('procurement-services/project/index.html').includes('/site-contact.js'));
});
