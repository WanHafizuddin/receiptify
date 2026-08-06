export function formatDuration(ms) {
  const totalSeconds = Math.round(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function computeTotalMs(tracks) {
  return tracks.reduce((sum, t) => sum + t.durationMs, 0);
}
