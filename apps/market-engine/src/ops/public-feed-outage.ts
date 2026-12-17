export interface FeedOutage {
  sinceMs: number | null;
  outageMs: number;
  maxOutageMs: number;
}

export function trackFeedOutage(previous: FeedOutage, ready: boolean, observedAtMs: number): FeedOutage {
  const sinceMs = previous.sinceMs ?? (ready ? null : observedAtMs);
  const outageMs = sinceMs === null ? 0 : observedAtMs - sinceMs;
  return {
    sinceMs: ready ? null : sinceMs,
    outageMs,
    maxOutageMs: Math.max(previous.maxOutageMs, outageMs),
  };
}
