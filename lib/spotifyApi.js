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
