export function formatOfflineDuration(
  lastSeenAt?: string | null,
  offlineDurationSec?: number | null,
  nowMs: number = Date.now(),
): string {
  let seconds: number | null = null;
  if (lastSeenAt) {
    const parsed = Date.parse(lastSeenAt);
    if (Number.isFinite(parsed)) {
      seconds = Math.max(0, Math.floor((nowMs - parsed) / 1000));
    }
  }
  if (seconds === null && typeof offlineDurationSec === 'number' && Number.isFinite(offlineDurationSec)) {
    seconds = Math.max(0, Math.floor(offlineDurationSec));
  }
  if (seconds === null) {
    return 'Offline · Never seen';
  }
  if (seconds < 60) {
    return 'Offline < 1m';
  }
  const mins = Math.floor(seconds / 60);
  if (mins < 60) {
    return `Offline for ${mins}m`;
  }
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours < 24) {
    return remMins > 0 ? `Offline for ${hours}h ${remMins}m` : `Offline for ${hours}h`;
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `Offline for ${days}d ${remHours}h` : `Offline for ${days}d`;
}
