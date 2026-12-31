'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoSanitize = require('..');

async function call(express, options, path, init) {
  const app = express();
  app.set('query parser', 'extended');
  app.use(express.json(), express.urlencoded({ extended: true }));
  app.use(mongoSanitize(options));
  app.all('/', (req, res) => {
    req.query; // read twice: Express 5 re-parses unless pinned
    res.json({ body: req.body ?? null, query: req.query, header: req.headers.$bad ?? null });
  });
  const server = app.listen(0);
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, init);
    assert.equal(res.status, 200);
    return await res.json();
  } finally {
    server.close();
  }
}

for (const [name, express] of [['Express 4', require('express4')], ['Express 5', require('express')]]) {
  const post = (type, body) => ({ method: 'POST', headers: { 'content-type': type, $bad: '1' }, body });

  test(`${name}: cleans JSON body, query and headers`, async () => {
    const seen = [];
    const out = await call(
      express,
      { onSanitize: ({ key }) => seen.push(key) },
      '/?user[$ne]=x&ok=1',
      post('application/json', '{"password":{"$ne":null}}'),
    );
    assert.deepEqual(out, { body: { password: {} }, query: { user: {}, ok: '1' }, header: null });
    assert.deepEqual(seen.sort(), ['body', 'headers', 'query']);
  });

  test(`${name}: cleans urlencoded bodies`, async () => {
    const out = await call(express, {}, '/', post('application/x-www-form-urlencoded', 'a[$gt]=1'));
    assert.deepEqual(out.body, { a: {} });
  });

  test(`${name}: dryRun reports but keeps data`, async () => {
    const seen = [];
    const out = await call(express, { dryRun: true, onSanitize: ({ key }) => seen.push(key) }, '/?$where=1');
    assert.deepEqual(out.query, { $where: '1' });
    assert.deepEqual(seen, ['query']);
  });

  test(`${name}: replaceWith applies to the query`, async () => {
    const out = await call(express, { replaceWith: '_' }, '/?$where=1');
    assert.deepEqual(out.query, { _where: '1' });
  });
}
