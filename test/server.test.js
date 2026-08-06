import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server.js';
import { extractCookie } from './helpers/http.js';

async function startTestServer(fetchImpl) {
  const app = createApp({
    clientId: 'test-client-id',
    clientSecret: 'test-client-secret',
    redirectUri: 'http://127.0.0.1:3000/callback',
    sessionSecret: 'test-session-secret',
    fetchImpl,
  });
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

function unexpectedFetch() {
  return async () => { throw new Error('fetch should not be called'); };
}

async function authenticatedCookie(baseUrl) {
  const loginRes = await fetch(`${baseUrl}/login`, { redirect: 'manual' });
  const cookie = extractCookie(loginRes);
  const state = new URL(loginRes.headers.get('location')).searchParams.get('state');
  const callbackRes = await fetch(`${baseUrl}/callback?code=authcode&state=${state}`, {
    redirect: 'manual',
    headers: { cookie },
  });
  return extractCookie(callbackRes) || cookie;
}

test('GET /api/session returns authenticated:false for a fresh session', async () => {
  const { server, baseUrl } = await startTestServer(unexpectedFetch());
  try {
    const res = await fetch(`${baseUrl}/api/session`);
    assert.deepEqual(await res.json(), { authenticated: false });
  } finally {
    server.close();
  }
});

test('GET /login redirects to the Spotify authorize URL with a state param and sets a session cookie', async () => {
  const { server, baseUrl } = await startTestServer(unexpectedFetch());
  try {
    const res = await fetch(`${baseUrl}/login`, { redirect: 'manual' });
    assert.equal(res.status, 302);
    const location = new URL(res.headers.get('location'));
    assert.equal(location.origin + location.pathname, 'https://accounts.spotify.com/authorize');
    assert.equal(location.searchParams.get('client_id'), 'test-client-id');
    assert.equal(location.searchParams.get('scope'), 'user-top-read');
    assert.ok(location.searchParams.get('state'));
    assert.ok(extractCookie(res));
  } finally {
    server.close();
  }
});

test('GET /callback rejects a mismatched state', async () => {
  const { server, baseUrl } = await startTestServer(unexpectedFetch());
  try {
    const res = await fetch(`${baseUrl}/callback?code=abc&state=wrong`, { redirect: 'manual' });
    assert.equal(res.status, 400);
  } finally {
    server.close();
  }
});

test('full login -> callback -> session -> logout flow', async () => {
  const fetchImpl = async (url) => {
    assert.equal(url, 'https://accounts.spotify.com/api/token');
    return {
      ok: true,
      status: 200,
      json: async () => ({ access_token: 'tok123', token_type: 'Bearer', expires_in: 3600 }),
    };
  };
  const { server, baseUrl } = await startTestServer(fetchImpl);
  try {
    const cookie = await authenticatedCookie(baseUrl);

    const sessionRes = await fetch(`${baseUrl}/api/session`, { headers: { cookie } });
    assert.deepEqual(await sessionRes.json(), { authenticated: true });

    const logoutRes = await fetch(`${baseUrl}/logout`, { method: 'POST', headers: { cookie } });
    assert.equal(logoutRes.status, 204);

    const sessionAfterLogout = await fetch(`${baseUrl}/api/session`, { headers: { cookie } });
    assert.deepEqual(await sessionAfterLogout.json(), { authenticated: false });
  } finally {
    server.close();
  }
});

test('GET /api/me and /api/me/top-tracks return 401 when not authenticated', async () => {
  const { server, baseUrl } = await startTestServer(unexpectedFetch());
  try {
    const meRes = await fetch(`${baseUrl}/api/me`);
    assert.equal(meRes.status, 401);
    const tracksRes = await fetch(`${baseUrl}/api/me/top-tracks`);
    assert.equal(tracksRes.status, 401);
  } finally {
    server.close();
  }
});

test('GET /api/me/top-tracks proxies Spotify, applies defaults, and clamps limit', async () => {
  let capturedUrl;
  const fetchImpl = async (url) => {
    if (url === 'https://accounts.spotify.com/api/token') {
      return { ok: true, status: 200, json: async () => ({ access_token: 'tok123' }) };
    }
    capturedUrl = url;
    return {
      ok: true,
      status: 200,
      json: async () => ({ items: [{ name: 'Song A', duration_ms: 100000, artists: [{ name: 'Artist' }] }] }),
    };
  };
  const { server, baseUrl } = await startTestServer(fetchImpl);
  try {
    const cookie = await authenticatedCookie(baseUrl);
    const res = await fetch(`${baseUrl}/api/me/top-tracks?limit=999`, { headers: { cookie } });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), [{ name: 'Song A', artists: ['Artist'], durationMs: 100000 }]);
    assert.equal(capturedUrl, 'https://api.spotify.com/v1/me/top/tracks?time_range=medium_term&limit=50');
  } finally {
    server.close();
  }
});

test('a 401 from Spotify clears the session and the route responds 401', async () => {
  const fetchImpl = async (url) => {
    if (url === 'https://accounts.spotify.com/api/token') {
      return { ok: true, status: 200, json: async () => ({ access_token: 'tok123' }) };
    }
    return { ok: false, status: 401, json: async () => ({}) };
  };
  const { server, baseUrl } = await startTestServer(fetchImpl);
  try {
    const cookie = await authenticatedCookie(baseUrl);
    const res = await fetch(`${baseUrl}/api/me`, { headers: { cookie } });
    assert.equal(res.status, 401);
    const sessionRes = await fetch(`${baseUrl}/api/session`, { headers: { cookie } });
    assert.deepEqual(await sessionRes.json(), { authenticated: false });
  } finally {
    server.close();
  }
});
