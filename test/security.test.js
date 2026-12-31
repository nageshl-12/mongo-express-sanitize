'use strict';
// Regression tests for the issues found in the 2.0.0 audit.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoSanitize = require('..');
const { sanitize, has } = mongoSanitize;

const VERSIONS = [['Express 4', require('express4')], ['Express 5', require('express')]];
const tick = () => new Promise((resolve) => setImmediate(resolve));

async function warningsDuring(run) {
  const warnings = [];
  const listen = (w) => { if (w.name === 'MongoSanitizeWarning') warnings.push(w.message); };
  process.on('warning', listen);
  try {
    await run();
    await tick();
  } finally {
    process.off('warning', listen);
  }
  return warnings;
}

async function request(express, setup, path = '/', init) {
  const app = express();
  app.set('query parser', 'extended');
  setup(app);
  app.use((error, req, res, next) =>
    res.status(500).json({ error: error.message, body: req.body ?? null, query: req.query, header: req.headers.$h ?? null }));
  const server = app.listen(0);
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, init);
    return { status: res.status, body: await res.json() };
  } finally {
    server.close();
  }
}

const dirtyPost = {
  method: 'POST',
  headers: { 'content-type': 'application/json', $h: '1' },
  body: '{"a":{"$ne":1}}',
};

test('has() accepts the boolean allowDots of express-mongo-sanitize', () => {
  const input = { 'a.b': 1 };
  assert.equal(has(input, true), false);
  assert.equal(has(input, false), true);
  assert.equal(has(input, { allowDots: true }), false);
  assert.equal(has(input, {}), true);
  assert.equal(has(input, null), true);
  assert.equal(has({ $a: 1 }, true), true);
});

test('replaceWith null or false removes keys instead of throwing', () => {
  for (const replaceWith of [null, false]) {
    assert.deepEqual(sanitize({ $a: 1, b: 2 }, { replaceWith }), { b: 2 });
    assert.doesNotThrow(() => mongoSanitize({ replaceWith }));
  }
});

test('renaming never produces constructor, prototype or __proto__', () => {
  for (const [key, replaceWith] of [['$onstructor', 'c'], ['$rototype', 'p'], ['c.nstructor', 'o'], ['$_proto__', '_']]) {
    const out = sanitize({ [key]: { x: 1 }, ok: 1 }, { replaceWith });
    assert.deepEqual(Object.keys(out), ['ok'], key);
    assert.equal(Object.getPrototypeOf(out), Object.prototype);
  }
});

test('values under removed keys are not modified', () => {
  const shared = { 'a.b': 1 };
  sanitize({ $x: shared });
  assert.deepEqual(shared, { 'a.b': 1 });
  // ...but the same object reachable through a kept key is still cleaned.
  const out = sanitize({ $x: shared, keep: shared });
  assert.deepEqual(out, { keep: {} });
});

test('unknown targets warn, and custom targets still work', async () => {
  const known = await warningsDuring(() => mongoSanitize({ targets: ['body', 'cookies', 'signedCookies'] }));
  assert.deepEqual(known, []);
  let middleware;
  const unknown = await warningsDuring(() => { middleware = mongoSanitize({ targets: ['files'] }); });
  assert.equal(unknown.length, 1);
  assert.match(unknown[0], /files/);
  const req = { files: { $a: 1 } };
  middleware(req, {}, () => {});
  assert.deepEqual(req.files, {});
});

for (const [name, express] of VERSIONS) {
  test(`${name}: a rejecting async onSanitize warns and does not crash`, async () => {
    const warnings = await warningsDuring(async () => {
      const { status } = await request(express, (app) => {
        app.use(mongoSanitize({ onSanitize: async () => { throw new Error('logger down'); } }));
        app.get('/', (req, res) => res.json({}));
      }, '/?$a=1');
      assert.equal(status, 200);
    });
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /logger down/);
  });

  test(`${name}: a throwing onSanitize never leaves input uncleaned for error handlers`, async () => {
    const calls = [];
    const { status, body } = await request(express, (app) => {
      app.use(express.json());
      app.use(mongoSanitize({
        onSanitize: ({ key }) => { calls.push(key); throw new Error('rejected'); },
      }));
    }, '/?$where=1&q[$ne]=2', dirtyPost);
    assert.equal(status, 500);
    assert.deepEqual(body, { error: 'rejected', body: { a: {} }, query: { q: {} }, header: null });
    assert.deepEqual(calls, ['body']);
  });

  test(`${name}: cookies targets, allowDots and route params`, async () => {
    const { body } = await request(express, (app) => {
      app.use((req, res, next) => {
        req.cookies = { 'connect.sid': 's', $c: 1 };
        req.signedCookies = { u: { $ne: 1 } };
        next();
      });
      app.use(mongoSanitize({ targets: ['cookies', 'signedCookies'], allowDots: true }));
      app.get('/u/:id', mongoSanitize({ targets: ['params'] }), (req, res) =>
        res.json({ c: req.cookies, s: req.signedCookies, params: req.params }));
    }, '/u/$ne');
    // Route params are string values, not keys, so they are left as they are.
    assert.deepEqual(body, { c: { 'connect.sid': 's' }, s: { u: {} }, params: { id: '$ne' } });
  });
}

test('option validation', () => {
  assert.throws(() => mongoSanitize({ targets: 'query' }), TypeError);
  assert.throws(() => mongoSanitize({ onSanitize: 'log' }), TypeError);
  assert.throws(() => mongoSanitize({ replaceWith: '$' }), TypeError);
});

test('random payloads are always clean afterwards', () => {
  let seed = 42;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const parts = ['a', 'b', '$', '.', '_', '__proto__', 'constructor'];
  const value = (depth) => {
    if (depth > 4 || random(3) === 0) return random(100);
    if (random(4) === 0) return Array.from({ length: random(4) }, () => value(depth + 1));
    const out = {};
    for (let i = random(5); i > 0; i--) {
      const key = Array.from({ length: 1 + random(3) }, () => parts[random(parts.length)]).join('');
      Object.defineProperty(out, key, { value: value(depth + 1), enumerable: true, writable: true, configurable: true });
    }
    return out;
  };
  const optionSets = [{}, { allowDots: true }, { replaceWith: '_' }, { replaceWith: 'c', allowDots: true }];
  for (let i = 0; i < 2000; i++) {
    const options = optionSets[i % optionSets.length];
    const out = sanitize(value(0), options);
    assert.equal(has(out, options), false, `seed case ${i}`);
    assert.equal({}.a, undefined);
  }
});
