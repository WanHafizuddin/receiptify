import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateConfig } from '../lib/config.js';

test('validateConfig reports all required vars missing', () => {
  const result = validateConfig({});
  assert.equal(result.valid, false);
  assert.deepEqual(result.missing, ['SPOTIFY_CLIENT_ID', 'SPOTIFY_CLIENT_SECRET', 'SESSION_SECRET']);
});

test('validateConfig reports a single missing var', () => {
  const result = validateConfig({ SPOTIFY_CLIENT_ID: 'abc', SESSION_SECRET: 'shh' });
  assert.equal(result.valid, false);
  assert.deepEqual(result.missing, ['SPOTIFY_CLIENT_SECRET']);
});

test('validateConfig passes when all required vars are present', () => {
  const result = validateConfig({ SPOTIFY_CLIENT_ID: 'abc', SPOTIFY_CLIENT_SECRET: 'xyz', SESSION_SECRET: 'shh' });
  assert.equal(result.valid, true);
  assert.deepEqual(result.missing, []);
});
