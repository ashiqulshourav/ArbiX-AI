import { spotProductionLockReason } from "../sessions/spot-production-lock.js";

export const DEFAULT_API_HOST = "127.0.0.1";
export const MARKET_SYMBOLS_ENV = "ARBIX_MARKET_SYMBOLS";
export const READ_ONLY_PREVIEW_ENV = "ARBIX_READ_ONLY_PREVIEW";

export function terminalLaunchEnvironment(environment: NodeJS.ProcessEnv, fixturePreview: boolean): NodeJS.ProcessEnv {
  if (!fixturePreview) return environment;
  return { ...environment, [READ_ONLY_PREVIEW_ENV]: "1", ARBIX_SPOT_PAPER: "0",
    ARBIX_SPOT_PAPER_AUTOMATION: "0", ARBIX_FUTURES_PAPER: "0", ARBIX_FUTURES_PAPER_AUTOMATION: "0",
    ARBIX_BINANCE_CATALOGUE_PATH: undefined, ARBIX_MARKET_INTELLIGENCE_PUBLIC: "0", ARBIX_CONTINUOUS_PAPER: "0",
    ARBIX_CONTINUOUS_RESEARCH_DIR: undefined };
}

export function binanceAccountReadAllowed(environment: NodeJS.ProcessEnv, packaged: boolean): boolean {
  return !packaged && !readOnlyPreviewEnabled(environment) && !environment.ARBIX_GUARDED_SPOT_RESEARCH_DIR &&
    !environment.ARBIX_GUARDED_INTEGRATED_RESEARCH_DIR && !environment.ARBIX_RESEARCH_SHADOW_DIR &&
    environment.ARBIX_CONTINUOUS_RESEARCH_DIR === undefined && environment.ARBIX_CONTINUOUS_PAPER !== "1";
}

export function continuousPaperEnabled(environment: NodeJS.ProcessEnv, packaged: boolean): boolean {
  const value = environment.ARBIX_CONTINUOUS_PAPER ?? "0";
  if (value === "0") return false;
  if (value !== "1") throw new Error("ARBIX_CONTINUOUS_PAPER must be 0 or 1.");
  const automatedPaper = (environment.ARBIX_SPOT_PAPER === "1" && environment.ARBIX_SPOT_PAPER_AUTOMATION === "1") ||
    (environment.ARBIX_FUTURES_PAPER === "1" && environment.ARBIX_FUTURES_PAPER_AUTOMATION === "1");
  if (packaged || readOnlyPreviewEnabled(environment) || !automatedPaper || environment.ARBIX_BINANCE_ACCOUNT_READ_ONLY === "1" ||
      ["ARBIX_GUARDED_SPOT_RESEARCH_DIR", "ARBIX_GUARDED_INTEGRATED_RESEARCH_DIR", "ARBIX_RESEARCH_SHADOW_DIR",
        "ARBIX_RESEARCH_SHADOW_PREVIEW_DIR", "ARBIX_CONTINUOUS_RESEARCH_DIR"].some((key) => environment[key] !== undefined)) {
    throw new Error("Continuous paper is Development-only and requires an explicit approved-paper opt-in with no account reader or research profile.");
  }
  return true;
}

export function assertTerminalProductEnvironment(environment: NodeJS.ProcessEnv): void {
  if (environment.ARBIX_LIVE_TRADING !== undefined && environment.ARBIX_LIVE_TRADING !== "0") {
    throw new Error(spotProductionLockReason);
  }
  // Refuse retired settings before any ledger can be selected or opened.
  const retired = Object.keys(environment).find((key) => key.startsWith("ARBIX_PAPER_03_") ||
    ["ARBIX_DATABASE_PATH", "ARBIX_CAPITAL_ALLOCATIONS", "ARBIX_PAPER_WALLET_BASELINE", "ARBIX_SOAK_API_PORT"].includes(key) ||
    (["ARBIX_ENABLE_PAPER_AUTOMATION", "ARBIX_ENABLE_GATE_PUBLIC_SPOT"].includes(key) && environment[key] !== "0"));
  if (retired) throw new Error(`${retired} belongs to an archived configuration. Clear it before launching the Binance terminal.`);
}

export function readOnlyPreviewEnabled(environment: NodeJS.ProcessEnv): boolean {
  const value = environment[READ_ONLY_PREVIEW_ENV];
  if (value !== undefined && value !== "0" && value !== "1") {
    throw new Error(`${READ_ONLY_PREVIEW_ENV} must be 0 or 1.`);
  }
  return value === "1";
}

export function resolveMarketSymbols(value: string | undefined): string[] | undefined {
  if (value === undefined) return undefined;
  const symbols = value.split(",").map((symbol) => symbol.trim().toUpperCase());
  if (symbols.length > 15 || new Set(symbols).size !== symbols.length ||
      symbols.some((symbol) => !/^[A-Z0-9]{1,16}$/.test(symbol))) {
    throw new Error(`${MARKET_SYMBOLS_ENV} must contain 1–15 distinct comma-separated USDT base symbols.`);
  }
  return symbols;
}

export function resolveApiHost(host: string | undefined = process.env.API_HOST): string {
  if (host === undefined) return DEFAULT_API_HOST;
  if (host !== "127.0.0.1" && host !== "::1") {
    throw new Error("API_HOST must be set to the IPv4 or IPv6 loopback address.");
  }
  return host;
}
