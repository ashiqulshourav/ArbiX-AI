import type { FuturesDataDiagnostic } from "@arbix/shared-types";
import { binancePublicCooldown, observeBinancePublicLimit } from "./binance-public-cooldown.js";

type Endpoint = FuturesDataDiagnostic["endpoint"] | "ticker/24hr" | "ticker/bookTicker";
type Failure = FuturesDataDiagnostic["failure"];

export class FuturesPublicError extends Error {
  constructor(readonly endpoint: Endpoint, readonly failure: Failure, readonly status?: number) {
    super(`Binance Futures ${endpoint}: ${failure}${status === undefined ? "" : ` (HTTP ${status})`}.`);
  }

  get recoverable(): boolean {
    return this.failure === "network" || this.failure === "timeout" || this.failure === "stale" ||
      this.failure === "upstream" && this.status !== undefined && this.status >= 500;
  }
}

export function futuresDiagnostic(error: FuturesPublicError, endpoint: FuturesDataDiagnostic["endpoint"], symbol: string, at = Date.now()):
  FuturesDataDiagnostic {
  return { endpoint, failure: error.failure, symbol, at, ...(error.status !== undefined && { status: error.status }) };
}

export function validateFuturesData<T>(endpoint: Endpoint, parse: () => T): T {
  try { return parse(); } catch (error) {
    if (error instanceof FuturesPublicError) throw error;
    throw new FuturesPublicError(endpoint, "invalid");
  }
}

export async function readFuturesPublic(request: typeof fetch, endpoint: Endpoint, params: Record<string, string>,
  signal: AbortSignal, maximum = endpoint === "exchangeInfo" ? 8_000_000 : 196_608): Promise<unknown> {
  const url = new URL(endpoint, "https://fapi.binance.com/fapi/v1/");
  url.search = new URLSearchParams(params).toString();
  const timeout = AbortSignal.timeout(3_500);
  try {
    signal.throwIfAborted();
    const cooldown = binancePublicCooldown(request, "usdm");
    if (cooldown) throw new FuturesPublicError(endpoint, "upstream", cooldown.status);
    const response = await request(url, { redirect: "error", signal: AbortSignal.any([signal, timeout]) });
    if (!response.ok) {
      observeBinancePublicLimit(request, "usdm", response);
      await response.body?.cancel().catch(() => {});
      throw new FuturesPublicError(endpoint, "upstream", response.status);
    }
    if (!response.body) throw new FuturesPublicError(endpoint, "invalid");
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let length = 0;
    let body = "";
    try {
      for (;;) {
        const part = await reader.read();
        if (part.done) break;
        length += part.value.byteLength;
        if (length > maximum) throw new FuturesPublicError(endpoint, "invalid");
        body += decoder.decode(part.value, { stream: true });
      }
      return validateFuturesData(endpoint, () => JSON.parse(body + decoder.decode()) as unknown);
    } finally { await reader.cancel().catch(() => {}); }
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof FuturesPublicError) throw error;
    throw new FuturesPublicError(endpoint, timeout.aborted ? "timeout" : "network");
  }
}
