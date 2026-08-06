import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateState, buildAuthorizeUrl, exchangeCodeForToken } from '../lib/spotifyAuth.js';

test('generateState returns unique non-empty hex strings', () => {
  const a = generateState();
  const b = generateState();
  assert.match(a, /^[0-9a-f]{32}$/);
  assert.notEqual(a, b);
});

test('buildAuthorizeUrl includes all required query params', () => {
  const url = new URL(buildAuthorizeUrl({
    clientId: 'client123',
    redirectUri: 'http://127.0.0.1:3000/callback',
    scope: 'user-top-read',
    state: 'state123',
  }));
  assert.equal(url.origin + url.pathname, 'https://accounts.spotify.com/authorize');
  assert.equal(url.searchParams.get('client_id'), 'client123');
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('redirect_uri'), 'http://127.0.0.1:3000/callback');
  assert.equal(url.searchParams.get('scope'), 'user-top-read');
  assert.equal(url.searchParams.get('state'), 'state123');
});

test('exchangeCodeForToken sends Basic auth header and form body, returns parsed JSON', async () => {
  let capturedUrl;
  let capturedOptions;
  const fetchImpl = async (url, options) => {
    capturedUrl = url;
    capturedOptions = options;
    return {
      ok: true,
      status: 200,
      json: async () => ({ access_token: 'tok123', token_type: 'Bearer', expires_in: 3600 }),
    };
  };

  const result = await exchangeCodeForToken({
    code: 'authcode',
    redirectUri: 'http://127.0.0.1:3000/callback',
    clientId: 'client123',
    clientSecret: 'secret456',
    fetchImpl,
  });

  assert.equal(capturedUrl, 'https://accounts.spotify.com/api/token');
  assert.equal(capturedOptions.method, 'POST');
  const expectedAuth = `Basic ${Buffer.from('client123:secret456').toString('base64')}`;
  assert.equal(capturedOptions.headers.Authorization, expectedAuth);
  assert.equal(capturedOptions.headers['Content-Type'], 'application/x-www-form-urlencoded');
  assert.equal(
    capturedOptions.body,
    'grant_type=authorization_code&code=authcode&redirect_uri=http%3A%2F%2F127.0.0.1%3A3000%2Fcallback',
  );
  assert.equal(result.access_token, 'tok123');
});

test('exchangeCodeForToken throws when Spotify responds with an error status', async () => {
  const fetchImpl = async () => ({ ok: false, status: 400, json: async () => ({}) });
  await assert.rejects(
    () => exchangeCodeForToken({
      code: 'bad',
      redirectUri: 'http://127.0.0.1:3000/callback',
      clientId: 'client123',
      clientSecret: 'secret456',
      fetchImpl,
    }),
    /Token exchange failed with status 400/,
  );
});
