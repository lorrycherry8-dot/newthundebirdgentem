import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scryptSync, timingSafeEqual } from 'node:crypto';

test('scrypt password verification validates matching secret and rejects changes', () => {
  const salt = 'demo-unique-salt';
  const stored = scryptSync('example-long-test-password', salt, 64);
  const verify = value => timingSafeEqual(scryptSync(value, salt, 64), stored);
  assert.equal(verify('example-long-test-password'), true);
  assert.equal(verify('wrong-example-long-test-password'), false);
});
