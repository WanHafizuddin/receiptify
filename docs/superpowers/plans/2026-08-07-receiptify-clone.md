# Receiptify Clone Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a Node/Express + vanilla JS web app that logs a user into Spotify, fetches their top tracks, and renders them as a thermal-receipt-styled graphic.

**Architecture:** A single Express app (`server.js`) exports `createApp(deps)` for testability and only calls `app.listen()` when run directly. Business logic that talks to Spotify or does pure formatting lives in small, dependency-injected modules under `lib/` and `public/receipt.js`, so it can be unit-tested with Node's built-in test runner without a live Spotify account. The static frontend (`public/`) is plain HTML/CSS/JS with no build step; `app.js` does DOM wiring only and imports the pure formatting helpers from `receipt.js`.

**Tech Stack:** Node.js (v20+) ES modules, Express, express-session, dotenv. Testing uses Node's built-in `node:test` + `node:assert/strict` and the global `fetch`/`Headers` APIs — no test framework or mocking library is added as a dependency.

## Global Constraints

- Runtime dependencies are exactly: `express`, `express-session`, `dotenv`. No other npm packages (production or dev) are added — tests use Node's built-in `node:test`.
- `package.json` has `"type": "module"`; all files use ES module `import`/`export` syntax.
- Auth is Authorization Code flow (NOT PKCE) — the backend holds the client secret and the access token never reaches the browser.
- Scope requested: `user-top-read`. CSRF is prevented via a `state` param stored in the session and verified on `/callback`.
- Redirect URI is `http://127.0.0.1:<PORT>/callback` (PORT defaults to 3000, matching the spec's literal `http://127.0.0.1:3000/callback`).
- No refresh-token handling: on a 401 from Spotify, the backend destroys the session and returns 401; the frontend treats this as logged-out.
- `SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET` missing at boot → clear `console.error` + `process.exit(1)`.
- `time_range` defaults to `medium_term` (must be one of `short_term` / `medium_term` / `long_term`, else default); `limit` defaults to 10, clamped to `[1, 50]` (never errors on bad input).
- `/api/me/top-tracks` returns `[{ name, artists, durationMs }]` where `artists` is an array of artist name strings.
- All track/artist strings are rendered via DOM `textContent`/`createTextNode`, never `innerHTML` with interpolated data.
- Frontend must respect `prefers-reduced-motion` and give the login button (and any other interactive control) a visible `:focus-visible` state.
- Env vars (via `dotenv`): `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, `SESSION_SECRET`, `PORT`.
- Files required by the spec: `server.js`, `package.json`, `public/index.html`, `public/style.css`, `public/app.js`, `.env.example`, `.gitignore`, `README.md`. This plan additionally introduces `lib/` (server-side helper modules) and `public/receipt.js` (pure frontend formatting helpers) plus `test/` for unit/integration tests — internal structure in service of the required files, not a deviation from them.
- README must state: in Spotify Development Mode, only accounts added under **User Management** in the Spotify dashboard can log in.

---

### Task 1: Project scaffolding

**Files:**
- Create: `package.json`
- Create: `.gitignore`
- Create: `.env.example`

**Interfaces:**
- Produces: an installable Node project (`npm install` succeeds) with `start`, `dev`, and `test` scripts that later tasks rely on.

- [ ] **Step 1: Create `package.json`**

```json
{
  "name": "receiptify",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "start": "node server.js",
    "dev": "node --watch server.js",
    "test": "node --test"
  },
  "dependencies": {
    "dotenv": "^16.4.5",
    "express": "^4.19.2",
    "express-session": "^1.18.0"
  }
}
```

- [ ] **Step 2: Create `.gitignore`**

```
node_modules
.env
```

- [ ] **Step 3: Create `.env.example`**

```
SPOTIFY_CLIENT_ID=
SPOTIFY_CLIENT_SECRET=
SESSION_SECRET=
PORT=3000
```

- [ ] **Step 4: Install dependencies and verify**

Run: `npm install`
Expected: completes with no errors, creates `node_modules/` and `package-lock.json`.

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json .gitignore .env.example
git commit -m "chore: scaffold project"
```

---

### Task 2: Config validation (`lib/config.js`)

**Files:**
- Create: `lib/config.js`
- Test: `test/config.test.js`

**Interfaces:**
- Produces: `validateConfig(env: object) -> { valid: boolean, missing: string[] }`. Used by `server.js`'s entry-point block (Task 7) to decide whether to `process.exit(1)`.

- [ ] **Step 1: Write the failing tests**

Create `test/config.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateConfig } from '../lib/config.js';

test('validateConfig reports both vars missing', () => {
  const result = validateConfig({});
  assert.equal(result.valid, false);
  assert.deepEqual(result.missing, ['SPOTIFY_CLIENT_ID', 'SPOTIFY_CLIENT_SECRET']);
});

test('validateConfig reports a single missing var', () => {
  const result = validateConfig({ SPOTIFY_CLIENT_ID: 'abc' });
  assert.equal(result.valid, false);
  assert.deepEqual(result.missing, ['SPOTIFY_CLIENT_SECRET']);
});

test('validateConfig passes when both vars are present', () => {
  const result = validateConfig({ SPOTIFY_CLIENT_ID: 'abc', SPOTIFY_CLIENT_SECRET: 'xyz' });
  assert.equal(result.valid, true);
  assert.deepEqual(result.missing, []);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test test/config.test.js`
Expected: FAIL — `lib/config.js` does not exist.

- [ ] **Step 3: Implement `lib/config.js`**

```js
const REQUIRED_VARS = ['SPOTIFY_CLIENT_ID', 'SPOTIFY_CLIENT_SECRET'];

export function validateConfig(env) {
  const missing = REQUIRED_VARS.filter((key) => !env[key]);
  return { valid: missing.length === 0, missing };
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test test/config.test.js`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add lib/config.js test/config.test.js
git commit -m "feat: add config validation"
```

---

### Task 3: Spotify auth helpers (`lib/spotifyAuth.js`)

**Files:**
- Create: `lib/spotifyAuth.js`
- Test: `test/spotifyAuth.test.js`

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces:
  - `generateState() -> string` (32-char hex)
  - `buildAuthorizeUrl({ clientId, redirectUri, scope, state }) -> string` (full authorize URL)
  - `exchangeCodeForToken({ code, redirectUri, clientId, clientSecret, fetchImpl }) -> Promise<{ access_token: string, ... }>`, throws on non-ok response.
  - These are consumed by `server.js` in Task 7.

- [ ] **Step 1: Write the failing tests**

Create `test/spotifyAuth.test.js`:

```js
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test test/spotifyAuth.test.js`
Expected: FAIL — `lib/spotifyAuth.js` does not exist.

- [ ] **Step 3: Implement `lib/spotifyAuth.js`**

```js
import crypto from 'node:crypto';

export function generateState() {
  return crypto.randomBytes(16).toString('hex');
}

export function buildAuthorizeUrl({ clientId, redirectUri, scope, state }) {
  const url = new URL('https://accounts.spotify.com/authorize');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('scope', scope);
  url.searchParams.set('state', state);
  return url.toString();
}

export async function exchangeCodeForToken({ code, redirectUri, clientId, clientSecret, fetchImpl }) {
  const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
  });
  const res = await fetchImpl('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basicAuth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
  });
  if (!res.ok) {
    throw new Error(`Token exchange failed with status ${res.status}`);
  }
  return res.json();
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test test/spotifyAuth.test.js`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add lib/spotifyAuth.js test/spotifyAuth.test.js
git commit -m "feat: add spotify auth helpers"
```

---

### Task 4: Spotify API helpers (`lib/spotifyApi.js`)

**Files:**
- Create: `lib/spotifyApi.js`
- Test: `test/spotifyApi.test.js`

**Interfaces:**
- Consumes: nothing from earlier tasks (independent of `lib/spotifyAuth.js`).
- Produces:
  - `class SpotifyAuthError extends Error` — thrown on a 401 from Spotify.
  - `normalizeTimeRange(value) -> 'short_term' | 'medium_term' | 'long_term'`
  - `clampLimit(value) -> number` (integer in `[1, 50]`, defaults to 10)
  - `mapTopTracksResponse(json) -> Array<{ name, artists: string[], durationMs }>`
  - `fetchMe({ accessToken, fetchImpl }) -> Promise<{ displayName }>`
  - `fetchTopTracks({ accessToken, timeRange, limit, fetchImpl }) -> Promise<Array<{ name, artists, durationMs }>>`
  - These are consumed by `server.js` in Task 7.

- [ ] **Step 1: Write the failing tests**

Create `test/spotifyApi.test.js`:

```js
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test test/spotifyApi.test.js`
Expected: FAIL — `lib/spotifyApi.js` does not exist.

- [ ] **Step 3: Implement `lib/spotifyApi.js`**

```js
export class SpotifyAuthError extends Error {}

const ALLOWED_TIME_RANGES = ['short_term', 'medium_term', 'long_term'];

export function normalizeTimeRange(value) {
  return ALLOWED_TIME_RANGES.includes(value) ? value : 'medium_term';
}

export function clampLimit(value) {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n)) return 10;
  return Math.min(50, Math.max(1, n));
}

export function mapTopTracksResponse(json) {
  const items = Array.isArray(json.items) ? json.items : [];
  return items.map((item) => ({
    name: item.name,
    artists: item.artists.map((a) => a.name),
    durationMs: item.duration_ms,
  }));
}

async function spotifyGet(url, accessToken, fetchImpl) {
  const res = await fetchImpl(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 401) {
    throw new SpotifyAuthError('Spotify access token invalid or expired');
  }
  if (!res.ok) {
    throw new Error(`Spotify request failed with status ${res.status}`);
  }
  return res.json();
}

export async function fetchMe({ accessToken, fetchImpl }) {
  const json = await spotifyGet('https://api.spotify.com/v1/me', accessToken, fetchImpl);
  return { displayName: json.display_name };
}

export async function fetchTopTracks({ accessToken, timeRange, limit, fetchImpl }) {
  const range = normalizeTimeRange(timeRange);
  const cappedLimit = clampLimit(limit);
  const url = `https://api.spotify.com/v1/me/top/tracks?time_range=${range}&limit=${cappedLimit}`;
  const json = await spotifyGet(url, accessToken, fetchImpl);
  return mapTopTracksResponse(json);
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test test/spotifyApi.test.js`
Expected: PASS (8 tests).

- [ ] **Step 5: Commit**

```bash
git add lib/spotifyApi.js test/spotifyApi.test.js
git commit -m "feat: add spotify api helpers"
```

---

### Task 5: Receipt formatting helpers (`public/receipt.js`)

**Files:**
- Create: `public/receipt.js`
- Test: `test/receipt.test.js`

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces:
  - `formatDuration(ms: number) -> string` (e.g. `65000 -> "1:05"`)
  - `computeTotalMs(tracks: Array<{ durationMs: number }>) -> number`
  - Consumed by `public/app.js` in Task 9 (imported directly as a browser ES module) and importable as-is from Node for testing since it has no DOM dependency.

- [ ] **Step 1: Write the failing tests**

Create `test/receipt.test.js`:

```js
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test test/receipt.test.js`
Expected: FAIL — `public/receipt.js` does not exist.

- [ ] **Step 3: Implement `public/receipt.js`**

```js
export function formatDuration(ms) {
  const totalSeconds = Math.round(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function computeTotalMs(tracks) {
  return tracks.reduce((sum, t) => sum + t.durationMs, 0);
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test test/receipt.test.js`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add public/receipt.js test/receipt.test.js
git commit -m "feat: add receipt formatting helpers"
```

---

### Task 6: Express server and routes (`server.js`)

**Files:**
- Create: `server.js`
- Test: `test/helpers/http.js`
- Test: `test/server.test.js`

**Interfaces:**
- Consumes:
  - `lib/spotifyAuth.js`: `generateState`, `buildAuthorizeUrl`, `exchangeCodeForToken`
  - `lib/spotifyApi.js`: `fetchMe`, `fetchTopTracks`, `SpotifyAuthError`
  - `lib/config.js`: `validateConfig`
- Produces: `createApp({ clientId, clientSecret, redirectUri, sessionSecret, fetchImpl = fetch }) -> express.Application`, plus a `node server.js` entry point that reads env vars, validates them, and calls `app.listen(port)`. Serves `public/` as static files. This is the final integration point — no later task depends on its internals.

- [ ] **Step 1: Write the test HTTP cookie helper**

Create `test/helpers/http.js`:

```js
export function extractCookie(res) {
  const setCookie = res.headers.getSetCookie();
  if (setCookie.length === 0) return null;
  return setCookie.map((c) => c.split(';')[0]).join('; ');
}
```

- [ ] **Step 2: Write the failing server tests**

Create `test/server.test.js`:

```js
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
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `node --test test/server.test.js`
Expected: FAIL — `server.js` does not exist.

- [ ] **Step 4: Implement `server.js`**

```js
import 'dotenv/config';
import express from 'express';
import session from 'express-session';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateState, buildAuthorizeUrl, exchangeCodeForToken } from './lib/spotifyAuth.js';
import { fetchMe, fetchTopTracks, SpotifyAuthError } from './lib/spotifyApi.js';
import { validateConfig } from './lib/config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createApp({ clientId, clientSecret, redirectUri, sessionSecret, fetchImpl = fetch }) {
  const app = express();

  app.use(session({
    secret: sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: 'lax' },
  }));

  app.use(express.static(path.join(__dirname, 'public')));

  app.get('/login', (req, res) => {
    const state = generateState();
    req.session.oauthState = state;
    const url = buildAuthorizeUrl({ clientId, redirectUri, scope: 'user-top-read', state });
    res.redirect(url);
  });

  app.get('/callback', async (req, res) => {
    const { code, state } = req.query;
    if (!state || state !== req.session.oauthState) {
      res.status(400).send('State mismatch');
      return;
    }
    delete req.session.oauthState;
    try {
      const tokenData = await exchangeCodeForToken({ code, redirectUri, clientId, clientSecret, fetchImpl });
      req.session.accessToken = tokenData.access_token;
      res.redirect('/');
    } catch {
      res.status(400).send('Token exchange failed');
    }
  });

  app.get('/api/session', (req, res) => {
    res.json({ authenticated: Boolean(req.session.accessToken) });
  });

  app.get('/api/me', async (req, res) => {
    if (!req.session.accessToken) {
      res.status(401).json({ error: 'not authenticated' });
      return;
    }
    try {
      const me = await fetchMe({ accessToken: req.session.accessToken, fetchImpl });
      res.json(me);
    } catch (err) {
      if (err instanceof SpotifyAuthError) {
        req.session.destroy(() => {
          res.status(401).json({ error: 'session expired' });
        });
        return;
      }
      res.status(502).json({ error: 'spotify request failed' });
    }
  });

  app.get('/api/me/top-tracks', async (req, res) => {
    if (!req.session.accessToken) {
      res.status(401).json({ error: 'not authenticated' });
      return;
    }
    try {
      const tracks = await fetchTopTracks({
        accessToken: req.session.accessToken,
        timeRange: req.query.time_range,
        limit: req.query.limit,
        fetchImpl,
      });
      res.json(tracks);
    } catch (err) {
      if (err instanceof SpotifyAuthError) {
        req.session.destroy(() => {
          res.status(401).json({ error: 'session expired' });
        });
        return;
      }
      res.status(502).json({ error: 'spotify request failed' });
    }
  });

  app.post('/logout', (req, res) => {
    req.session.destroy(() => {
      res.status(204).end();
    });
  });

  return app;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);

if (isMain) {
  const { valid, missing } = validateConfig(process.env);
  if (!valid) {
    console.error(
      `Missing required environment variable(s): ${missing.join(', ')}. Copy .env.example to .env and fill in your Spotify app credentials.`,
    );
    process.exit(1);
  }

  const port = process.env.PORT || 3000;
  const app = createApp({
    clientId: process.env.SPOTIFY_CLIENT_ID,
    clientSecret: process.env.SPOTIFY_CLIENT_SECRET,
    redirectUri: `http://127.0.0.1:${port}/callback`,
    sessionSecret: process.env.SESSION_SECRET,
  });

  app.listen(port, () => {
    console.log(`Receiptify running at http://127.0.0.1:${port}`);
  });
}
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `node --test test/server.test.js`
Expected: PASS (7 tests).

- [ ] **Step 6: Run the full test suite**

Run: `npm test`
Expected: PASS — all tests across `test/config.test.js`, `test/spotifyAuth.test.js`, `test/spotifyApi.test.js`, `test/receipt.test.js`, `test/server.test.js`.

- [ ] **Step 7: Commit**

```bash
git add server.js test/helpers/http.js test/server.test.js
git commit -m "feat: add express server and routes"
```

---

### Task 7: Frontend markup and styles

**Files:**
- Create: `public/index.html`
- Create: `public/style.css`

**Interfaces:**
- Consumes: nothing (structure only; `app.js` from Task 9 attaches behavior to `#app`).
- Produces: the DOM container `#app` that `app.js` renders into, and CSS classes (`landing`, `login-button`, `error-state`, `retry-button`, `receipt`, `receipt-header`, `line-items`, `line-item`, `line-item-row`, `item-number`, `item-name`, `item-price`, `item-artist`, `receipt-total`, `total-row`, `thank-you`, `barcode`, `status`) that Task 9's `app.js` relies on by exact name.

- [ ] **Step 1: Create `public/index.html`**

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Receiptify</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Space+Mono:wght@400;700&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="/style.css" />
</head>
<body>
  <main id="app">
    <p class="status">Loading&hellip;</p>
  </main>
  <script type="module" src="/app.js"></script>
</body>
</html>
```

- [ ] **Step 2: Create `public/style.css`**

```css
:root {
  color-scheme: light dark;
}

* {
  box-sizing: border-box;
}

body {
  margin: 0;
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #1a1a1a;
  font-family: 'Space Mono', 'Courier New', monospace;
  padding: 2rem 1rem;
}

#app {
  width: 100%;
  display: flex;
  justify-content: center;
}

.status {
  color: #eee;
  font-size: 1rem;
}

.landing {
  text-align: center;
  color: #eee;
  max-width: 320px;
}

.landing h1 {
  font-size: 1.75rem;
  letter-spacing: 0.05em;
  margin-bottom: 0.5rem;
}

.landing p {
  color: #aaa;
  margin-bottom: 1.5rem;
}

.login-button {
  display: inline-block;
  background: #1db954;
  color: #000;
  text-decoration: none;
  font-weight: 700;
  padding: 0.75rem 1.5rem;
  border-radius: 999px;
  font-family: inherit;
}

.login-button:focus-visible {
  outline: 3px solid #fff;
  outline-offset: 3px;
}

.error-state {
  text-align: center;
  color: #eee;
}

.retry-button {
  margin-top: 1rem;
  background: transparent;
  border: 1px solid #eee;
  color: #eee;
  padding: 0.5rem 1.25rem;
  font-family: inherit;
  font-size: 0.9rem;
  cursor: pointer;
}

.retry-button:focus-visible {
  outline: 3px solid #fff;
  outline-offset: 3px;
}

.receipt {
  width: 300px;
  background: #fdfdf8;
  color: #222;
  padding: 1.5rem 1.25rem;
  box-shadow: 0 10px 40px rgba(0, 0, 0, 0.4);
}

.receipt-header {
  text-align: center;
  border-bottom: 1px dashed #999;
  padding-bottom: 1rem;
  margin-bottom: 1rem;
}

.receipt-header h1 {
  font-size: 1.25rem;
  letter-spacing: 0.1em;
  margin: 0 0 0.5rem;
}

.receipt-header p {
  font-size: 0.75rem;
  margin: 0;
}

.line-items {
  list-style: none;
  margin: 0 0 1rem;
  padding: 0;
  border-bottom: 1px dashed #999;
}

.line-item {
  padding: 0.5rem 0;
  font-size: 0.8rem;
}

.line-item-row {
  display: flex;
  gap: 0.5rem;
  align-items: baseline;
}

.item-number {
  color: #888;
  flex: 0 0 auto;
}

.item-name {
  flex: 1 1 auto;
  overflow-wrap: break-word;
}

.item-price {
  flex: 0 0 auto;
}

.item-artist {
  color: #777;
  font-size: 0.7rem;
  padding-left: 1.5rem;
}

.line-item.empty {
  text-align: center;
  color: #777;
}

.receipt-total {
  margin-bottom: 1rem;
}

.total-row {
  display: flex;
  justify-content: space-between;
  font-size: 0.85rem;
  padding: 0.15rem 0;
}

.total-row:last-child {
  font-weight: 700;
  border-top: 1px dashed #999;
  margin-top: 0.25rem;
  padding-top: 0.5rem;
}

.thank-you {
  text-align: center;
  font-size: 0.8rem;
  letter-spacing: 0.05em;
  margin: 0 0 1rem;
}

.barcode {
  height: 40px;
  background: repeating-linear-gradient(
    90deg,
    #222 0px,
    #222 2px,
    transparent 2px,
    transparent 5px,
    #222 5px,
    #222 6px,
    transparent 6px,
    transparent 10px
  );
}

@media (prefers-reduced-motion: no-preference) {
  .receipt {
    animation: receipt-in 0.3s ease-out;
  }
}

@keyframes receipt-in {
  from {
    opacity: 0;
    transform: translateY(-8px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}
```

- [ ] **Step 3: Verify manually**

Run: `node -e "require('node:fs').accessSync('public/index.html'); require('node:fs').accessSync('public/style.css'); console.log('ok')"`
Expected: prints `ok` (files exist; full visual verification happens in Task 10 once `app.js` exists).

- [ ] **Step 4: Commit**

```bash
git add public/index.html public/style.css
git commit -m "feat: add frontend markup and receipt styles"
```

---

### Task 8: Frontend logic (`public/app.js`)

**Files:**
- Create: `public/app.js`

**Interfaces:**
- Consumes:
  - `public/receipt.js`: `formatDuration`, `computeTotalMs`
  - Backend endpoints from Task 6: `GET /api/session`, `GET /api/me`, `GET /api/me/top-tracks`
  - CSS classes from Task 7 (listed there)
- Produces: DOM rendering into `#app`; no other file depends on this one.

- [ ] **Step 1: Implement `public/app.js`**

```js
import { formatDuration, computeTotalMs } from './receipt.js';

const app = document.getElementById('app');

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'className') node.className = value;
    else node.setAttribute(key, value);
  }
  for (const child of children) {
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

function renderLoggedOut() {
  app.replaceChildren(
    el('div', { className: 'landing' }, [
      el('h1', {}, ['Receiptify']),
      el('p', {}, ['Turn your Spotify top tracks into a receipt.']),
      el('a', { className: 'login-button', href: '/login' }, ['Log in with Spotify']),
    ]),
  );
}

function renderError() {
  const retryButton = el('button', { className: 'retry-button', type: 'button' }, ['Retry']);
  retryButton.addEventListener('click', () => {
    init();
  });
  app.replaceChildren(
    el('div', { className: 'error-state' }, [
      el('p', {}, ['Something went wrong — try again.']),
      retryButton,
    ]),
  );
}

function buildLineItem(track, index) {
  const num = String(index + 1).padStart(2, '0');
  return el('li', { className: 'line-item' }, [
    el('div', { className: 'line-item-row' }, [
      el('span', { className: 'item-number' }, [num]),
      el('span', { className: 'item-name' }, [track.name.toUpperCase()]),
      el('span', { className: 'item-price' }, [formatDuration(track.durationMs)]),
    ]),
    el('div', { className: 'item-artist' }, [track.artists.join(', ')]),
  ]);
}

function renderReceipt({ displayName, tracks }) {
  const items = tracks.length > 0
    ? tracks.map(buildLineItem)
    : [el('li', { className: 'line-item empty' }, ['NO TRACKS YET — GO LISTEN TO SOME MUSIC'])];

  const totalMs = computeTotalMs(tracks);

  app.replaceChildren(
    el('div', { className: 'receipt' }, [
      el('div', { className: 'receipt-header' }, [
        el('h1', {}, ['RECEIPTIFY']),
        el('p', {}, [displayName ? `FOR: ${displayName.toUpperCase()}` : '']),
      ]),
      el('ul', { className: 'line-items' }, items),
      el('div', { className: 'receipt-total' }, [
        el('div', { className: 'total-row' }, [el('span', {}, ['ITEMS']), el('span', {}, [String(tracks.length)])]),
        el('div', { className: 'total-row' }, [el('span', {}, ['TOTAL']), el('span', {}, [formatDuration(totalMs)])]),
      ]),
      el('p', { className: 'thank-you' }, ['THANK YOU FOR LISTENING']),
      el('div', { className: 'barcode', 'aria-hidden': 'true' }, []),
    ]),
  );
}

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) {
    const error = new Error(`Request to ${url} failed with ${res.status}`);
    error.status = res.status;
    throw error;
  }
  return res.json();
}

async function init() {
  app.replaceChildren(el('p', { className: 'status' }, ['Loading…']));
  try {
    const session = await fetchJson('/api/session');
    if (!session.authenticated) {
      renderLoggedOut();
      return;
    }
    const [me, tracks] = await Promise.all([fetchJson('/api/me'), fetchJson('/api/me/top-tracks')]);
    renderReceipt({ displayName: me.displayName, tracks });
  } catch (err) {
    if (err.status === 401) {
      renderLoggedOut();
      return;
    }
    renderError();
  }
}

init();
```

- [ ] **Step 2: Verify syntax**

Run: `node --check public/app.js`
Expected: no output (syntax valid). Note: this only checks syntax — `document`/`fetch` are browser globals and are not exercised by this check.

- [ ] **Step 3: Commit**

```bash
git add public/app.js
git commit -m "feat: add frontend rendering logic"
```

---

### Task 9: README

**Files:**
- Create: `README.md`

**Interfaces:**
- Consumes: nothing (documentation only).

- [ ] **Step 1: Write `README.md`**

```markdown
# Receiptify Clone

Turns your Spotify top tracks into a receipt-styled graphic.

## Setup

1. **Create a Spotify app**
   - Go to the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) and create an app.
   - In the app's settings, add `http://127.0.0.1:3000/callback` as a Redirect URI.
   - Copy the **Client ID** and **Client Secret**.

2. **Configure environment variables**

   Copy `.env.example` to `.env` and fill in:

   ```
   SPOTIFY_CLIENT_ID=your_client_id
   SPOTIFY_CLIENT_SECRET=your_client_secret
   SESSION_SECRET=any_random_string
   PORT=3000
   ```

3. **Install and run**

   ```bash
   npm install
   npm run dev
   ```

   Then open `http://127.0.0.1:3000`.

## Important: Spotify Development Mode

New Spotify apps start in **Development Mode**, which restricts login to
accounts you've explicitly allow-listed. In the Spotify Developer Dashboard,
go to your app → **Settings** → **User Management**, and add the email of
every Spotify account that should be able to log in (including your own).
Accounts not on this list will get an access-denied error from Spotify,
even with correct credentials.

## Scripts

- `npm start` — run the server
- `npm run dev` — run the server with auto-restart on file changes
- `npm test` — run the test suite
```

- [ ] **Step 2: Commit**

```bash
git add README.md
git commit -m "docs: add setup README"
```

---

### Task 10: End-to-end manual verification

This task cannot be automated — it requires a real Spotify Developer app and a real Spotify account, which the plan's automated tests intentionally avoid depending on (Task 6's tests inject a fake `fetchImpl` instead). This is a manual QA pass, not a unit test.

**Files:** none (verification only).

- [ ] **Step 1: Run the full automated suite one more time**

Run: `npm test`
Expected: all tests pass.

- [ ] **Step 2: Set up real credentials**

Follow `README.md`: create a Spotify app, add `http://127.0.0.1:3000/callback` as its Redirect URI, add your own Spotify account under **User Management**, and fill in `.env`.

- [ ] **Step 3: Start the app**

Run: `npm run dev`
Expected: console prints `Receiptify running at http://127.0.0.1:3000`.

- [ ] **Step 4: Verify the logged-out state**

Open `http://127.0.0.1:3000` in a browser.
Expected: landing page with "Log in with Spotify" button; tabbing to it shows a visible focus outline.

- [ ] **Step 5: Verify the login flow**

Click "Log in with Spotify", authorize the app on Spotify's consent screen.
Expected: redirected back to `http://127.0.0.1:3000`, receipt renders with your real top tracks — uppercase names, artist below each, `M:SS` durations, a `TOTAL` row, item count, "THANK YOU FOR LISTENING", and a barcode pattern at the bottom.

- [ ] **Step 6: Verify logout**

Trigger `POST /logout` (e.g. via browser devtools console: `fetch('/logout', { method: 'POST' }).then(() => location.reload())`).
Expected: back to the logged-out landing page.

- [ ] **Step 7: Verify the empty-state and error-state paths**

For the empty state: log in with a Spotify account that has no listening history, or temporarily stub `/api/me/top-tracks` to return `[]`, and confirm the "NO TRACKS YET — GO LISTEN TO SOME MUSIC" line renders with `$0.00`-equivalent `0:00` total.
For the error state: temporarily stop the server mid-session or block the `/api/me/top-tracks` request in devtools, reload, and confirm the "Something went wrong — try again." message and Retry button appear and that clicking Retry re-attempts the fetch.

- [ ] **Step 8: Note results**

If any step fails, file it as a follow-up — do not silently patch around it without re-running the full suite.
