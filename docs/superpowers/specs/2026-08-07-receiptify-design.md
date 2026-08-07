# Receiptify Clone — Design Spec

Date: 2026-08-07

## Summary

A web app that turns a user's Spo
tify top tracks into a receipt-styled
graphic. Node.js + Express backend, vanilla HTML/CSS/JS frontend (no
framework), ES modules throughout.

## Stack

- Backend: Node.js, Express, ES modules (`"type": "module"`)
- Session: `express-session`, default in-memory `MemoryStore` — acceptable
  for a local/single-instance app; no extra store dependency is introduced.
- Config: `dotenv`
- Frontend: static HTML/CSS/JS served from `public/`, no build step,
  no framework
- Font: Space Mono (receipt monospace look)

## Auth flow (Spotify OAuth 2.0, Authorization Code — not PKCE)

The backend holds the client secret; the access token never reaches the
browser, it lives only in the server-side session.

1. `GET /login` — generate a random `state`, store it in the session,
   redirect to `https://accounts.spotify.com/authorize` with `client_id`,
   `redirect_uri` (`http://127.0.0.1:3000/callback`), `scope=user-top-read`,
   and `state`.
2. `GET /callback` — verify the returned `state` matches the session's
   stored value (CSRF check); on mismatch, reject. Exchange `code` for
   tokens via `POST https://accounts.spotify.com/api/token` using HTTP
   Basic auth (`client_id:client_secret`). Store `access_token` in the
   session. Redirect to `/`.
3. No refresh-token handling. The refresh token (if returned) is not
   stored or used. When the access token expires (~1 hour) or Spotify
   returns 401 on any proxied call, the backend clears the session and
   responds 401; the frontend treats this as logged-out and falls back
   to the landing page. The user simply logs in again.
4. Missing `SPOTIFY_CLIENT_ID` or `SPOTIFY_CLIENT_SECRET` at startup →
   log a clear error message and `process.exit(1)`.

## Backend routes (`server.js`)

| Route | Behavior |
|---|---|
| `GET /login` | Redirect to Spotify authorize URL as above. |
| `GET /callback` | Verify state, exchange code for token, store in session, redirect to `/`. |
| `GET /api/session` | `{ authenticated: boolean }` based on session state. |
| `GET /api/me` | Proxy `GET /v1/me`, return `{ displayName }`. On 401 from Spotify, clear session and return 401. |
| `GET /api/me/top-tracks?time_range=&limit=` | Proxy `GET /v1/me/top/tracks`. `time_range` defaults to `medium_term` (validated against the three Spotify-allowed values, else default). `limit` defaults to 10, clamped to `[1, 50]` rather than erroring. Returns `[{ name, artists, durationMs }]`. On 401 from Spotify, clear session and return 401. |
| `POST /logout` | Destroy the session. |

Query params (`time_range`, `limit`) are kept as the extension point so a
frontend time-range toggle or a future `/api/me/top-artists` route can be
added without backend contract changes.

No route ever returns the raw access token to the client.

## Frontend behavior (`public/`)

- On load, `app.js` calls `GET /api/session` first.
- **Logged out**: landing view with a "Log in with Spotify" button
  (`<a href="/login">` styled as a button). Visible `:focus-visible`
  state. Animations (if any) respect `prefers-reduced-motion`.
- **Logged in**: fetch `/api/me` and `/api/me/top-tracks` in parallel.
  - Success, ≥1 track: render the receipt (see below).
  - Success, 0 tracks (new/empty account): render the receipt shell with
    a single line item reading "NO TRACKS YET — GO LISTEN TO SOME MUSIC",
    total `$0.00`, so the receipt aesthetic still holds.
  - Any fetch/API failure (network error, non-401 error, or a 401 that
    signals the session died): show a small inline message
    ("Something went wrong — try again.") with a retry action, in place
    of the receipt. A 401 additionally re-checks `/api/session` so the
    UI can fall back to the logged-out landing view.
- All track/artist name strings are rendered via `textContent` (or
  equivalently escaped) — never interpolated into innerHTML.

## Receipt visual design

- ~300px white "paper" card centered on a dark page background.
- Font: Space Mono throughout.
- Dashed `border-top` dividers between header / line items / total /
  footer sections.
- Numbered line items (`01`, `02`, …): track name in uppercase, artist
  name on the line below in a smaller/dimmer style, duration right-aligned
  in a price-like column formatted `M:SS`.
- `TOTAL` row summing all track durations (also `M:SS`), plus an item
  count line.
- Footer: "THANK YOU FOR LISTENING".
- CSS-only fake barcode (e.g. a row of `<div>`s of varying width, or a
  repeating `linear-gradient`) at the very bottom — no image asset.

## Files

- `server.js` — Express app, all routes above.
- `package.json` — deps: `express`, `express-session`, `dotenv`;
  `"type": "module"`; scripts: `start` = `node server.js`, `dev` =
  `node --watch server.js`.
- `public/index.html`
- `public/style.css`
- `public/app.js`
- `.env.example` — `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`,
  `SESSION_SECRET`, `PORT`
- `.gitignore` — `node_modules`, `.env`
- `README.md` — setup steps (creating a Spotify app, setting the redirect
  URI, filling in `.env`, running the dev server) and an explicit note
  that in Spotify Development Mode, only accounts added under **User
  Management** in the Spotify dashboard can log in.

## Out of scope

- Refresh-token handling / long-lived sessions.
- A time-range toggle UI or a top-artists route (backend is shaped to
  allow adding these later without contract changes, but neither is
  built now).
- Persistent session store (Redis, etc.) — in-memory is sufficient for
  local/single-instance use.
- Deployment configuration beyond local dev.
