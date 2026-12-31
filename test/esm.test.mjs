import { test } from 'node:test';
import assert from 'node:assert/strict';
import mongoSanitize, { sanitize, has } from 'mongo-express-sanitize';

test('ESM default and named imports', () => {
  assert.equal(typeof mongoSanitize(), 'function');
  assert.deepEqual(sanitize({ $a: 1, b: 2 }), { b: 2 });
  assert.equal(has({ 'a.b': 1 }, true), false);
});
