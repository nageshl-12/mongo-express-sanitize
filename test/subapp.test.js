'use strict';
// Regression tests: Express 5 re-parses req.query with the parser of whichever
// app is handling the request, so sub-apps must never see unsanitized operators.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoSanitize = require('..');
const { has } = mongoSanitize;

const E4 = require('express4');
const E5 = require('express');
const VERSIONS = [['4', E4], ['5', E5]];

async function get(app, path) {
  app.use((error, req, res, next) => res.status(500).json({ error: error.message }));
  const server = app.listen(0);
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`);
    return { status: res.status, body: await res.json() };
  } finally {
    server.close();
  }
}

function make(express, parser) {
  const app = express();
  if (parser !== undefined) app.set('query parser', parser);
  return app;
}

const sendQuery = (req, res) => res.json({ query: req.query, dirty: has(req.query) });
const ATTACKS = ['user[$ne]=x', 'user[$ne]=x&$where=1&a.b=2', '$where=1'];

for (const [parentName, parentExpress] of VERSIONS) {
  for (const [subName, subExpress] of VERSIONS) {
    for (const parentParser of ['simple', 'extended']) {
      for (const subParser of ['simple', 'extended']) {
        test(`Express ${parentName} (${parentParser}) -> Express ${subName} sub-app (${subParser})`, async () => {
          for (const attack of ATTACKS) {
            const app = make(parentExpress, parentParser);
            app.use(mongoSanitize());
            const sub = make(subExpress, subParser);
            sub.get('/', sendQuery);
            app.use('/sub', sub);

            const { status, body } = await get(app, `/sub?${attack}`);
            assert.equal(status, 200);
            assert.equal(body.dirty, false, `${attack} gave ${JSON.stringify(body.query)}`);
          }
        });
      }
    }
  }
}

test('Express 5: nested sub-apps and routers', async () => {
  const app = make(E5);
  app.use(mongoSanitize());
  const middle = make(E5);
  const router = E5.Router();
  const inner = make(E5, 'extended');
  inner.get('/', sendQuery);
  router.use('/in', inner);
  middle.use(router);
  app.use('/mid', middle);

  const { body } = await get(app, '/mid/in?user[$ne]=x');
  assert.deepEqual(body, { query: { user: {} }, dirty: false });
});

test('Express 5: the parent sees a clean query again after a sub-app calls next()', async () => {
  const app = make(E5, 'extended');
  app.use(mongoSanitize());
  const sub = make(E5);
  sub.use((req, res, next) => { req.query; next(); });
  app.use('/sub', sub);
  app.get('/sub', sendQuery);

  const { body } = await get(app, '/sub?user[$ne]=x');
  assert.deepEqual(body, { query: { user: {} }, dirty: false });
});

test('Express 5: custom and disabled query parsers in a sub-app', async () => {
  for (const [parser, expected] of [
    [(text) => ({ filter: { $where: text } }), { filter: {} }],
    [false, {}],
  ]) {
    const app = make(E5);
    app.use(mongoSanitize());
    const sub = make(E5, parser);
    sub.get('/', sendQuery);
    app.use('/sub', sub);
    const { body } = await get(app, '/sub?x=1');
    assert.deepEqual(body, { query: expected, dirty: false });
  }
});

test('Express 5: a URL rewritten after the sanitizer is still sanitized', async () => {
  const app = make(E5);
  app.use(mongoSanitize());
  app.use((req, res, next) => { req.url = '/?$where=1&ok=1'; next(); });
  app.get('/', sendQuery);
  const { body } = await get(app, '/?a=1');
  assert.deepEqual(body.query, { ok: '1' });
});

test('Express 5: options also apply when a sub-app re-parses', async () => {
  const app = make(E5);
  app.use(mongoSanitize({ replaceWith: '_' }));
  const sub = make(E5, 'extended');
  sub.get('/', sendQuery);
  app.use('/sub', sub);
  const { body } = await get(app, '/sub?user[$ne]=x');
  assert.deepEqual(body.query, { user: { _ne: 'x' } });
});

test('Express 5: stacked parent and sub-app sanitizers both apply', async () => {
  const app = make(E5);
  app.use(mongoSanitize({ allowDots: true }));
  const sub = make(E5, 'extended');
  sub.use(mongoSanitize());
  sub.get('/', sendQuery);
  app.use('/sub', sub);
  const { body } = await get(app, '/sub?user[$ne]=x&a.b=1');
  assert.deepEqual(body.query, { user: {} });
});

test('Express 5: onSanitize fires once, even if only the sub-app parse is dirty', async () => {
  for (const attack of ['user[$ne]=x', 'user[$ne]=x&$a=1']) {
    const calls = [];
    const app = make(E5);
    app.use(mongoSanitize({ onSanitize: ({ key }) => calls.push(key) }));
    const sub = make(E5, 'extended');
    sub.get('/', (req, res) => { req.query; req.query; res.json({}); });
    app.use('/sub', sub);
    await get(app, `/sub?${attack}`);
    assert.deepEqual(calls, ['query'], attack);
  }
});

test('Express 5: onSanitize can reject on a sub-app re-parse', async () => {
  const app = make(E5);
  app.use(mongoSanitize({ onSanitize: () => { throw new Error('rejected'); } }));
  const sub = make(E5, 'extended');
  sub.get('/', sendQuery);
  app.use('/sub', sub);
  assert.deepEqual(await get(app, '/sub?user[$ne]=x'), { status: 500, body: { error: 'rejected' } });
});

test('Express 5: dryRun reports on a sub-app re-parse without changing data', async () => {
  const calls = [];
  const app = make(E5);
  app.use(mongoSanitize({ dryRun: true, onSanitize: ({ key }) => calls.push(key) }));
  const sub = make(E5, 'extended');
  sub.get('/', sendQuery);
  app.use('/sub', sub);
  const { body } = await get(app, '/sub?user[$ne]=x');
  assert.deepEqual(body.query, { user: { $ne: 'x' } });
  assert.deepEqual(calls, ['query']);
});

// Behaviour of 2.0.0 that must not change.
test('Express 5: a cleaned query keeps later changes; a clean one behaves natively', async () => {
  for (const [path, expected] of [['/?$a=1&p=1', 'changed'], ['/?p=1', '1']]) {
    const app = make(E5);
    app.use(mongoSanitize());
    app.get('/', (req, res) => { req.query.p = 'changed'; res.json(req.query); });
    assert.equal((await get(app, path)).body.p, expected, path);
  }
});

test('Express 5: req.query can be assigned, including by a sub-app chain', async () => {
  const app = make(E5);
  app.use(mongoSanitize());
  app.use((req, res, next) => { req.query = { set: 'yes' }; next(); });
  const sub = make(E5, 'extended');
  sub.get('/', sendQuery);
  app.use('/sub', sub);
  const { body } = await get(app, '/sub?x=1');
  assert.deepEqual(body.query, { set: 'yes' });
});

test('Express 5: a sub-app uses its own parser even after the parent cleaned something', async () => {
  const app = make(E5);
  app.use(mongoSanitize());
  const sub = make(E5, 'extended');
  sub.get('/', sendQuery);
  app.use('/sub', sub);
  const { body } = await get(app, '/sub?user[$ne]=x&$a=1');
  assert.deepEqual(body, { query: { user: {} }, dirty: false });
});

test('Express 5: changes to a cleaned query survive a trip through a sub-app', async () => {
  const app = make(E5);
  app.use(mongoSanitize());
  app.use((req, res, next) => { req.query.added = 'yes'; next(); });
  const sub = make(E5, 'extended');
  sub.use((req, res, next) => { req.query; next(); });
  app.use('/sub', sub);
  app.get('/sub', sendQuery);
  const { body } = await get(app, '/sub?$a=1&p=1');
  assert.deepEqual(body.query, { p: '1', added: 'yes' });
});
