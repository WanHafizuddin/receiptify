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

  app.set('trust proxy', 1);

app.use(session({
  secret: sessionSecret,
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'none', secure: true },
}));

  app.use(express.static(path.join(__dirname, 'public')));

  app.get('/login', (req, res) => {
    const state = generateState();
    req.session.oauthState = state;
    const url = buildAuthorizeUrl({ clientId, redirectUri, scope: 'user-top-read', state });
    res.redirect(url);
  });

  app.get('/callback', async (req, res) => {
    const { code, state, error } = req.query;
    console.log('[callback debug]', {
      sessionID: req.sessionID,
      hasCookieHeader: Boolean(req.headers.cookie),
      cookieHeaderPreview: req.headers.cookie ? req.headers.cookie.slice(0, 20) : null,
      sessionOauthState: req.session.oauthState,
      queryState: state,
    });
    if (!state || state !== req.session.oauthState) {
      res.status(400).send('State mismatch');
      return;
    }
    delete req.session.oauthState;
    if (error) {
      res.status(400).send(`Spotify authorization failed: ${error}`);
      return;
    }
    if (!code) {
      res.status(400).send('Missing authorization code');
      return;
    }
    try {
      const tokenData = await exchangeCodeForToken({ code, redirectUri, clientId, clientSecret, fetchImpl });
      req.session.regenerate((err) => {
        if (err) {
          console.error('Session regeneration failed:', err);
          res.status(500).send('Session error');
          return;
        }
        req.session.accessToken = tokenData.access_token;
        res.redirect('/');
      });
    } catch (err) {
      console.error('Token exchange failed:', err);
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
      console.error('Spotify request failed:', err);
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
      console.error('Spotify request failed:', err);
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
    redirectUri: process.env.REDIRECT_URI || `http://127.0.0.1:${port}/callback`,
    sessionSecret: process.env.SESSION_SECRET,
  });

  app.listen(port, () => {
    console.log(`Receiptify running at http://127.0.0.1:${port}`);
  });
}
