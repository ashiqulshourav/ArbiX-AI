type Level = "debug" | "info" | "warn" | "error";

const rank: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export function createLogger(minLevel: Level = "info") {
  return {
    log(level: Level, message: string, details?: unknown) {
      if (rank[level] < rank[minLevel]) return;
      const suffix = details === undefined ? "" : ` ${JSON.stringify(details)}`;
      console.log(`${new Date().toISOString()} [${level.toUpperCase()}] ${message}${suffix}`);
    },
    debug(message: string, details?: unknown) { this.log("debug", message, details); },
    info(message: string, details?: unknown) { this.log("info", message, details); },
    warn(message: string, details?: unknown) { this.log("warn", message, details); },
    error(message: string, details?: unknown) { this.log("error", message, details); },
  };
}
