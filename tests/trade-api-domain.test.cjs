const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');

function walk(dir, files = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, files);
    else files.push(full);
  }
  return files;
}

test('Global Trade Worker routes trade-api.openflowone.hk while workers.dev stays enabled', () => {
  const source = read('_trade-service/wrangler.jsonc').replace(/\/\/.*$/gm, '');
  const config = JSON.parse(source);
  assert.equal(config.workers_dev, true);
  assert.ok(Array.isArray(config.routes));
  assert.deepEqual(config.routes, [{
    pattern: 'trade-api.openflowone.hk',
    custom_domain: true
  }]);
});

test('procurement-services 使用集中配置的 trade-api 域名，不再硬编码 workers.dev', () => {
  const configSource = read('procurement-services/config.js');
  const sandbox = {
    location: { hostname: 'openflowone.hk' },
    window: {}
  };
  sandbox.window = sandbox;
  vm.runInNewContext(configSource, sandbox);
  assert.equal(sandbox.TradeServiceConfig.origin, 'https://trade-api.openflowone.hk');
  assert.ok(Object.isFrozen(sandbox.TradeServiceConfig));

  const local = { location: { hostname: 'localhost' }, window: {} };
  local.window = local;
  vm.runInNewContext(configSource, local);
  assert.match(local.TradeServiceConfig.origin, /^http:\/\/127\.0\.0\.1:\d+$/);

  const pages = [
    'procurement-services/buy/index.html',
    'procurement-services/sell/index.html',
    'procurement-services/profile/index.html'
  ];
  for (const page of pages) {
    assert.match(read(page), /src="(?:\.\.\/)?config\.js"/);
  }

  assert.match(read('procurement-services/intake.js'), /TradeServiceConfig\?\.origin/);
  assert.match(read('procurement-services/profile/profile.js'), /TradeServiceConfig\?\.origin/);
  assert.doesNotMatch(read('procurement-services/intake.js'), /workers\.dev/);
  assert.doesNotMatch(read('procurement-services/profile/profile.js'), /workers\.dev/);

  const scanned = walk(path.join(root, 'procurement-services'))
    .filter(file => /\.(html|js|css)$/.test(file))
    .map(file => path.relative(root, file));
  for (const relative of scanned) {
    assert.doesNotMatch(
      read(relative),
      /workers\.dev|openflowone-global-trade\.daiyile396/,
      relative + ' still hardcodes the workers.dev trade API host'
    );
  }
});
