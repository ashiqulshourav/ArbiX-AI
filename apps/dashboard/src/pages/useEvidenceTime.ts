import { useEffect, useState } from "react";

export function useEvidenceTime(rows?: readonly { expiresAt?: number }[]) {
  const [, refresh] = useState(0);
  const now = Date.now();
  const next = rows?.reduce((deadline, row) => row.expiresAt !== undefined && row.expiresAt > now
    ? Math.min(deadline, row.expiresAt) : deadline, Infinity) ?? Infinity;
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const timer = window.setTimeout(() => refresh((value) => value + 1), Math.max(0, next - Date.now()));
    return () => window.clearTimeout(timer);
  }, [next]);
  return now;
}
