import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeTimeRange,
  clampLimit,
  mapTopTracksResponse,
  fetchMe,
  fetchTopTracks,
  SpotifyAuthError,
} from '../lib/spotifyApi.js';

test('normalizeTimeRange accepts valid values and defaults invalid ones', () => {
  assert.equal(normalizeTimeRange('short_term'), 'short_term');
  assert.equal(normalizeTimeRange('long_term'), 'long_term');
  assert.equal(normalizeTimeRange('bogus'), 'medium_term');
  assert.equal(normalizeTimeRange(undefined), 'medium_term');
});

test('clampLimit clamps to [1, 50] and defaults invalid input to 10', () => {
  assert.equal(clampLimit('5'), 5);
  assert.equal(clampLimit('0'), 1);
  assert.equal(clampLimit('999'), 50);
  assert.equal(clampLimit('not-a-number'), 10);
  assert.equal(clampLimit(undefined), 10);
});

test('mapTopTracksResponse maps Spotify items to the app shape', () => {
  const json = {
    items: [
      { name: 'Song A', duration_ms: 180000, artists: [{ name: 'Artist One' }] },
      { name: 'Song B', duration_ms: 200000, artists: [{ name: 'Artist Two' }, { name: 'Artist Three' }] },
    ],
  };
  assert.deepEqual(mapTopTracksResponse(json), [
    { name: 'Song A', artists: ['Artist One'], durationMs: 180000 },
    { name: 'Song B', artists: ['Artist Two', 'Artist Three'], durationMs: 200000 },
  ]);
});

test('mapTopTracksResponse returns an empty array when items is missing', () => {
  assert.deepEqual(mapTopTracksResponse({}), []);
});

test('fetchMe returns displayName from Spotify /v1/me', async () => {
  const fetchImpl = async (url, options) => {
    assert.equal(url, 'https://api.spotify.com/v1/me');
    assert.equal(options.headers.Authorization, 'Bearer tok123');
    return { ok: true, status: 200, json: async () => ({ display_name: 'Jane Doe' }) };
  };
  const result = await fetchMe({ accessToken: 'tok123', fetchImpl });
  assert.deepEqual(result, { displayName: 'Jane Doe' });
});

test('fetchMe throws SpotifyAuthError on 401', async () => {
  const fetchImpl = async () => ({ ok: false, status: 401, json: async () => ({}) });
  await assert.rejects(
    () => fetchMe({ accessToken: 'expired', fetchImpl }),
    SpotifyAuthError,
  );
});

test('fetchTopTracks builds the request URL from time_range and limit, and maps the response', async () => {
  let capturedUrl;
  const fetchImpl = async (url) => {
    capturedUrl = url;
    return {
      ok: true,
      status: 200,
      json: async () => ({ items: [{ name: 'Song A', duration_ms: 100000, artists: [{ name: 'Artist' }] }] }),
    };
  };
  const result = await fetchTopTracks({ accessToken: 'tok', timeRange: 'short_term', limit: '5', fetchImpl });
  assert.equal(capturedUrl, 'https://api.spotify.com/v1/me/top/tracks?time_range=short_term&limit=5');
  assert.deepEqual(result, [{ name: 'Song A', artists: ['Artist'], durationMs: 100000 }]);
});

test('fetchTopTracks throws SpotifyAuthError on 401', async () => {
  const fetchImpl = async () => ({ ok: false, status: 401, json: async () => ({}) });
  await assert.rejects(
    () => fetchTopTracks({ accessToken: 'expired', timeRange: 'medium_term', limit: '10', fetchImpl }),
    SpotifyAuthError,
  );
});
