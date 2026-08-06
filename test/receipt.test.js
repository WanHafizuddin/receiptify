import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatDuration, computeTotalMs } from '../public/receipt.js';

test('formatDuration formats milliseconds as M:SS', () => {
  assert.equal(formatDuration(0), '0:00');
  assert.equal(formatDuration(5000), '0:05');
  assert.equal(formatDuration(65000), '1:05');
  assert.equal(formatDuration(600000), '10:00');
});

test('formatDuration rounds to the nearest second', () => {
  assert.equal(formatDuration(59600), '1:00');
});

test('computeTotalMs sums durations across tracks', () => {
  const tracks = [{ durationMs: 100000 }, { durationMs: 200000 }, { durationMs: 50000 }];
  assert.equal(computeTotalMs(tracks), 350000);
});

test('computeTotalMs returns 0 for an empty list', () => {
  assert.equal(computeTotalMs([]), 0);
});
