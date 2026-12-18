const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createHash, randomBytes} = require('node:crypto');
const {database, service, credentials} = require('./park-cloud-fixture.cjs');

const random = () => randomBytes(32).toString('hex');
const sha256 = value => createHash('sha256').update(value).digest('hex');

async function setup(t) {
  const db = database();
  t.after(() => db.sqlite.close());
  const browser = service(db);
  const {default: worker} = await import('../_park-cloud/worker.mjs');
  async function server(path, body) {
    const req = new Request('https://issuer.example/v1/finance/' + path, {
      method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(body)
    });
    const result = await worker.fetch(req, {DB:db});
    assert.match(result.headers.get('cache-control'), /no-store/);
    return {status:result.status, data:await result.json()};
  }
  async function authorize(token) {
    const verifier = random();
    const result = await browser('finance/authorize', 'POST', {challenge:sha256(verifier)}, token);
    assert.equal(result.status, 200);
    assert.deepEqual(Object.keys(result.data), ['code']);
    assert.match(result.data.code, /^[a-f0-9]{64}$/);
    return {code:result.data.code, verifier};
  }
  return {db, browser, server, authorize};
}

test('财务授权需要有效会话和原始校验串，一次授权只有一次兑换成功', async t => {
  const {db, browser, server, authorize} = await setup(t);
  assert.equal((await browser('finance/authorize', 'POST', {challenge:random()})).status, 401);
  const {token, user} = (await browser('register','POST', credentials('模拟财务甲'))).data;
  assert.equal((await browser('finance/authorize','POST', {challenge:'bad'},token)).status, 400);
  const proof = await authorize(token);
  assert.equal((await browser('finance/exchange', 'POST', proof)).status, 403);
  assert.equal((await server('exchange',{...proof,verifier:random()})).status, 401);
  const replies = await Promise.all([server('exchange', proof), server('exchange', proof)]);
  assert.deepEqual(replies.map(r=>r.status).sort(), [200,401]);
  const result = replies.find(r=>r.status===200).data;
  assert.deepEqual(Object.keys(result).sort(), ['grant','user']);
  assert.deepEqual(result.user, user);
  assert.match(result.grant, /^[a-f0-9]{64}$/);
  const grant = result.grant;
  const saved = db.sqlite.prepare('SELECT * FROM finance_grants').get();
  assert.equal(saved.code_digest, sha256(proof.code));
  assert.equal(saved.grant_digest, sha256(grant));
  assert.equal(saved.session_hash, sha256(token));
  assert.ok(saved.expires_at <= Date.now() + 8 * 3600 * 1000);
  assert.deepEqual(await server('check', {grant}), {status:200, data:{user}});
  assert.equal((await browser('finance/check', 'POST', {grant})).status, 403);
  assert.equal((await browser('archives','GET',undefined,grant)).status, 401);
  assert.equal((await server('check', {grant:token})).status, 401);
  assert.equal((await server('check', {grant:proof.code})).status, 401);
  db.sqlite.exec('UPDATE finance_grants SET expires_at=0');
  assert.equal((await server('check', {grant})).status, 401);
  const expired = await authorize(token);
  assert.ok(db.sqlite.prepare('SELECT expires_at FROM finance_grants').get().expires_at <= Date.now() + 90000);
  db.sqlite.exec('UPDATE finance_grants SET expires_at=0');
  assert.equal((await server('exchange', expired)).status, 401);
});

test('财务授权隔离两个账号，退出、改密及销户撤销关联授权和待兑换的授权码', async t => {
  const {db, browser, server, authorize} = await setup(t);
  const alice = credentials('已有财务一');
  const bob = credentials('已有财务二');
  const a = (await browser('register','POST', alice)).data;
  const b = (await browser('register','POST', bob)).data;
  const a2 = (await browser('login','POST', alice)).data;
  const sessionGrant = async token => (await server('exchange', await authorize(token))).data.grant;
  const one = await sessionGrant(a.token);
  const two = await sessionGrant(a2.token);
  const other = await sessionGrant(b.token);
  const pending = await authorize(a.token);
  await browser('logout','POST', {}, a.token);
  assert.equal((await server('exchange', pending)).status, 401);
  assert.equal((await server('check', {grant:one})).status, 401);
  assert.deepEqual((await server('check', {grant:two})).data, {user:a.user});
  const change = await browser('account/password','POST', {password:alice.password, newPassword:random()},a2.token);
  assert.equal(change.status, 200);
  assert.equal((await server('check', {grant:two})).status, 401);
  assert.deepEqual((await server('check', {grant:other})).data, {user:b.user});
  const deleted = await browser('account','DELETE',{password:bob.password},b.token);
  assert.equal(deleted.status, 200);
  assert.equal((await server('check', {grant:other})).status, 401);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM finance_grants').get().n, 0);
});
