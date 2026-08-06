const REQUIRED_VARS = ['SPOTIFY_CLIENT_ID', 'SPOTIFY_CLIENT_SECRET', 'SESSION_SECRET'];

export function validateConfig(env) {
  const missing = REQUIRED_VARS.filter((key) => !env[key]);
  return { valid: missing.length === 0, missing };
}
