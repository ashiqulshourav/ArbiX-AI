import { cpus, freemem, totalmem } from "node:os";

export const minimumPaperMemoryBytes = 1.5 * 1024 ** 3;
export type HostTotals = { total: number; idle: number };
function hostTotals(): HostTotals {
  let total = 0, idle = 0;
  for (const { times } of cpus()) {
    idle += times.idle;
    total += times.user + times.nice + times.sys + times.idle + times.irq;
  }
  return { total, idle };
}

export function paperHostGate(clock = Date.now, memory = freemem, cpu = hostTotals) {
  let last = -Infinity, highSince: number | undefined, previous: HostTotals | undefined;
  let cpuPercent: number | null = null, availableBytes = 0;
  let reason: string | null = null;
  const check = () => {
    const now = clock();
    if (now - last < 1_000) return reason;
    const current = cpu();
    availableBytes = memory();
    const delta = previous ? current.total - previous.total : 0;
    cpuPercent = previous && delta > 0 ? (1 - (current.idle - previous.idle) / delta) * 100 : null;
    previous = current;
    last = now;
    highSince = cpuPercent !== null && cpuPercent > 85 ? highSince ?? now : undefined;
    reason = availableBytes < minimumPaperMemoryBytes ? "Available host RAM is below 1.5 GiB." :
      highSince !== undefined && now - highSince >= 10_000 ? "Sampled host CPU exceeded 85% for at least 10 seconds." : null;
    return reason;
  };
  return { check, snapshot() {
    check();
    const { rss, heapUsed, heapTotal, external, arrayBuffers } = process.memoryUsage();
    return { availableBytes, hostTotalBytes: totalmem(), cpuPercent, engineRssBytes: rss, observedAt: last,
      engineHeapUsedBytes: heapUsed, engineHeapTotalBytes: heapTotal, engineExternalBytes: external, engineArrayBufferBytes: arrayBuffers };
  } };
}
