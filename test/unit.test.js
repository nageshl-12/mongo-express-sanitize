'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { sanitize, has } = require('..');

test('removes $ and dotted keys at any depth, including in arrays', () => {
  const input = { a: { $gt: '' }, list: [{ $where: '1' }], 'x.y': 1, ok: '$value.fine' };
  assert.deepEqual(sanitize(input), { a: {}, list: [{}], ok: '$value.fine' });
});

test('replaceWith renames every leading $ and every dot', () => {
  const out = sanitize({ $$a: 1, 'b.c.d': 2 }, { replaceWith: '_' });
  assert.deepEqual(out, { __a: 1, b_c_d: 2 });
});

test('a renamed key never overwrites an existing field', () => {
  assert.deepEqual(sanitize({ $role: 'admin', _role: 'user' }, { replaceWith: '_' }), { _role: 'user' });
});

test('cannot pollute prototypes', () => {
  const out = sanitize(JSON.parse('{"__proto__":{"admin":true},"$_proto__":{"b":1}}'), { replaceWith: '_' });
  assert.equal(Object.getPrototypeOf(out), Object.prototype);
  assert.deepEqual(Object.keys(out), []);
  assert.equal({}.admin, undefined);
});

test('allowDots keeps dots but still removes $', () => {
  assert.deepEqual(sanitize({ 'a.b': 1, $ne: 2 }, { allowDots: true }), { 'a.b': 1 });
});

test('dryRun and has() do not modify', () => {
  const input = { a: [{ $ne: 1 }] };
  sanitize(input, { dryRun: true });
  assert.equal(has(input), true);
  assert.deepEqual(input, { a: [{ $ne: 1 }] });
  assert.equal(has({ a: 1 }), false);
});

test('survives very deep nesting and cycles', () => {
  const root = {};
  let node = root;
  for (let i = 0; i < 100000; i++) node = node.n = {};
  node.$ne = 1;
  root.self = root;
  sanitize(root);
  assert.equal(has(root), false);
});

test('handles null-prototype objects and leaves buffers alone', () => {
  const obj = Object.assign(Object.create(null), { $a: 1, buf: Buffer.from('$') });
  sanitize(obj);
  assert.deepEqual(Object.keys(obj), ['buf']);
});

test('rejects an unsafe replaceWith', () => {
  for (const replaceWith of ['$', '.', 5]) {
    assert.throws(() => sanitize({}, { replaceWith }), TypeError);
  }
});
