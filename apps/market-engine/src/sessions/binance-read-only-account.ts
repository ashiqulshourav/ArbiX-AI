import { createSecretKey } from "node:crypto";
import { isIP } from "node:net";
import { Decimal } from "decimal.js";
import type { BinanceAccountBracket, BinanceAccountCommission, BinanceAccountSnapshot, BinanceConnectivityDiagnostic,
  BinanceFuturesFee, BinanceReadOnlyAccountView, TerminalProduct } from "@arbix/shared-types";
import { BinanceAccountReadError, binanceReadOnlyRest, label, quantity, record, rows, walletRows } from "./binance-private-rest.js";

const enabledVariable = "ARBIX_BINANCE_ACCOUNT_READ_ONLY";
const keyVariable = "ARBIX_BINANCE_READ_ONLY_API_KEY";
const secretVariable = "ARBIX_BINANCE_READ_ONLY_API_SECRET";
const symbolPattern = /^[A-Z0-9]{1,24}USDT$/;
const contractPattern = /^[\p{L}\p{N}][\p{L}\p{N}_-]{0,63}$/u;
const ttlMs = 60_000;
const cooldownMs = 15_000;
const egressEndpoint = "https://api64.ipify.org?format=json";
const egressTimeoutMs = 2_500;
const egressLimit = 1024;
const connectivityWarning = "Possible Binance API key, credential, permission or IP allowlist mismatch. Compare this public egress IP with the IP allowlist for the dedicated read-only key in Binance API Management. Confirm the key has reading permission only, with trading, transfer and withdrawal permissions off. ArbiX never changes Binance permissions or IP restrictions automatically.";
type Reader = ReturnType<typeof binanceReadOnlyRest>;
type Current = { at: number; snapshot: BinanceAccountSnapshot; issue: string | null };

/** Take process-local credentials before other launch configuration reads the environment. */
export function takeBinanceReadOnlyAccount(environment: NodeJS.ProcessEnv, allowed: boolean, dispatch: typeof fetch = fetch,
  now = Date.now, egressFetch: typeof fetch = fetch) {
  const mode = environment[enabledVariable];
  const apiKey = environment[keyVariable];
  const secret = environment[secretVariable];
  delete environment[keyVariable];
  delete environment[secretVariable];
  if (!allowed) return new BinanceReadOnlyAccount(undefined, "Binance account access is unavailable in this launch profile.", now, egressFetch);
  if (mode !== undefined && mode !== "0" && mode !== "1") return new BinanceReadOnlyAccount(undefined, "Invalid read-only account opt-in.", now, egressFetch);
  if (mode !== "1") return new BinanceReadOnlyAccount(undefined, "Binance read-only account access is off.", now, egressFetch);
  if (environment.ARBIX_SPOT_PAPER_AUTOMATION === "1" || environment.ARBIX_FUTURES_PAPER_AUTOMATION === "1") {
    throw new Error("Binance read-only account access requires both paper automation flags off.");
  }
  if (!apiKey || !/^[\w-]{16,128}$/.test(apiKey) || !secret || !/^[A-Za-z0-9_+/=-]{16,128}$/.test(secret)) {
    return new BinanceReadOnlyAccount(undefined, "Local Binance read-only HMAC credentials are missing or invalid.", now, egressFetch);
  }
  const bytes = Buffer.from(secret, "utf8");
  const signingKey = createSecretKey(bytes);
  bytes.fill(0);
  const reader = binanceReadOnlyRest({ async resolve(reference, _product, signal) {
    signal.throwIfAborted();
    if (reference !== "vault:binance-account-read-only") throw new Error("Account credential reference is unavailable.");
    return { apiKey, signingKey };
  } }, dispatch, now);
  return new BinanceReadOnlyAccount(reader, "Refresh to verify the Binance API key permissions.", now, egressFetch);
}

function readOnlyPermissions(input: unknown): boolean {
  const permissions = record(input);
  const requiredDenied = ["enableWithdrawals", "enableInternalTransfer", "permitsUniversalTransfer", "enableMargin",
    "enableFutures", "enableVanillaOptions", "enableSpotAndMarginTrading"];
  return permissions.enableReading === true && requiredDenied.every((field) => permissions[field] === false) &&
    Object.entries(permissions).every(([key, value]) => {
      if (key === "enableReading" || key === "ipRestrict" || key === "enableFixReadOnly") return typeof value === "boolean";
      if (key === "createTime" || key === "tradingAuthorityExpirationTime") return Number.isSafeInteger(value);
      return value === false;
    });
}

function rate(input: unknown): string {
  const value = quantity(input, true);
  if (value.abs().gt(1)) throw new Error("Invalid Binance account rate.");
  return value.toFixed();
}

function commissionRow(input: unknown): BinanceAccountCommission["standard"] {
  const row = record(input);
  return { maker: rate(row.maker), taker: rate(row.taker), buyer: row.buyer === undefined ? null : rate(row.buyer),
    seller: row.seller === undefined ? null : rate(row.seller) };
}

function spotCommission(input: unknown, symbol: string): BinanceAccountCommission {
  const row = record(input);
  if (row.symbol !== symbol) throw new Error("Spot commission scope mismatch.");
  const discount = record(row.discount);
  const fraction = quantity(discount.discount);
  if (typeof discount.enabledForAccount !== "boolean" || typeof discount.enabledForSymbol !== "boolean" || fraction.gt(1)) {
    throw new Error("Invalid Spot account discount.");
  }
  return { symbol, standard: commissionRow(row.standardCommission), special: commissionRow(row.specialCommission), tax: commissionRow(row.taxCommission),
    discount: { enabledForAccount: discount.enabledForAccount, enabledForSymbol: discount.enabledForSymbol,
      asset: label(discount.discountAsset), rate: fraction.toFixed() } };
}

function optional<T>(parse: () => T): T | null { try { return parse(); } catch { return null; } }

async function readEgressJson(stream: ReadableStream<Uint8Array>, signal: AbortSignal): Promise<unknown> {
  const reader = stream.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let body = "";
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > egressLimit) throw new Error("Public egress IP response exceeded the response limit.");
      body += decoder.decode(chunk.value, { stream: true });
    }
    signal.throwIfAborted();
    return JSON.parse(body + decoder.decode()) as unknown;
  } finally { await reader.cancel().catch(() => {}); }
}

function accountFailure(error: unknown, invalid: string) {
  return error instanceof BinanceAccountReadError ? error.message : invalid;
}

function spotAsset(value: unknown): string {
  if (typeof value !== "string" || !/^[\p{L}\p{N}][\p{L}\p{M}\p{N}]{0,23}$/u.test(value)) {
    throw new Error("Invalid Spot balance asset identity.");
  }
  return value;
}

function futureBracket(input: unknown, symbol: string): BinanceAccountBracket {
  const entries = Array.isArray(input) ? rows(input) : [record(input)];
  if (entries.length !== 1 || entries[0]?.symbol !== symbol) throw new Error("Futures bracket scope mismatch.");
  const row = entries[0];
  const brackets = rows(row.brackets);
  if (brackets.length === 0 || brackets.length > 64) throw new Error("Invalid Futures bracket count.");
  const decimal = (input: unknown): Decimal => {
    if (typeof input === "number" && (!Number.isFinite(input) || Math.abs(input) > Number.MAX_SAFE_INTEGER)) throw new Error("Invalid numeric bracket.");
    return quantity(String(input));
  };
  const coefficient = row.notionalCoef === undefined ? null : decimal(row.notionalCoef);
  if (coefficient?.lte(0)) throw new Error("Invalid Futures bracket coefficient.");
  let priorCap = new Decimal(0);
  const tiers = brackets.map((tier, index) => {
    const floor = decimal(tier.notionalFloor), cap = decimal(tier.notionalCap), ratio = decimal(tier.maintMarginRatio);
    const leverage = tier.initialLeverage;
    if (tier.bracket !== index + 1 || typeof leverage !== "number" || !Number.isSafeInteger(leverage) || leverage < 1 ||
        !floor.eq(priorCap) || cap.lte(floor) || ratio.gte(1)) throw new Error("Invalid Futures leverage tier.");
    priorCap = cap;
    return { bracket: index + 1, maxInitialLeverage: leverage, floor: floor.toFixed(), cap: cap.toFixed(),
      maintenanceRatio: ratio.toFixed(), cumulative: decimal(tier.cum).toFixed() };
  });
  return { symbol, notionalCoefficient: coefficient?.toFixed() ?? null, tiers };
}

function spotSnapshot(input: unknown): Extract<BinanceAccountSnapshot, { product: "spot" }> {
  const row = record(input);
  if (row.accountType !== "SPOT") throw new Error("Unexpected Binance Spot account type.");
  const source = rows(row.balances);
  const assets = walletRows(row, "spot", spotAsset).map(({ asset, available, total }, index) => ({ asset, available, total,
    locked: quantity(source[index]!.locked).toFixed() }));
  const standard = optional(() => commissionRow(row.commissionRates));
  const notes = standard ? [] : [row.commissionRates === undefined ?
    "Binance omitted Spot account-default commission rates." : "Spot account-default commission fields failed validation."];
  return { product: "spot", assets, availableUsdt: assets.find(({ asset }) => asset === "USDT")?.available ?? null,
    commission: standard && { symbol: null, standard, special: null, tax: null, discount: null }, notes };
}

function futuresSnapshot(input: unknown): Extract<BinanceAccountSnapshot, { product: "usdm" }> {
  const row = record(input);
  const assets = optional(() => {
    const seen = new Set<string>();
    return rows(row.assets).map((balance) => {
      const asset = label(balance.asset);
      if (seen.has(asset)) throw new Error("Duplicate Binance Futures asset.");
      seen.add(asset);
      return { asset, available: quantity(balance.availableBalance, true).toFixed(), total: quantity(balance.walletBalance, true).toFixed(),
        initialMargin: quantity(balance.initialMargin).toFixed() };
    });
  });
  const seen = new Set<string>();
  type Position = Extract<BinanceAccountSnapshot, { product: "usdm" }>["positions"][number];
  const positions = rows(row.positions).flatMap<Position>((position) => {
    const { positionSide, symbol } = position;
    const positionAmount = quantity(position.positionAmt, true);
    if (typeof symbol !== "string" || !contractPattern.test(symbol) ||
        (positionSide !== "BOTH" && positionSide !== "LONG" && positionSide !== "SHORT") ||
        positionSide === "LONG" && positionAmount.lt(0) || positionSide === "SHORT" && positionAmount.gt(0)) {
      throw new Error("Invalid Binance Futures position identity.");
    }
    const key = `${symbol}:${positionSide}`;
    if (seen.has(key)) throw new Error("Duplicate Binance Futures position.");
    seen.add(key);
    return positionAmount.isZero() ? [] : [{ symbol, positionSide, positionAmount: positionAmount.toFixed(),
      notional: quantity(position.notional, true).toFixed(), initialMargin: quantity(position.initialMargin).toFixed(),
      maintenanceMargin: quantity(position.maintMargin).toFixed(), isolatedWallet: quantity(position.isolatedWallet, true).toFixed(),
      unrealizedPnl: quantity(position.unrealizedProfit, true).toFixed() }];
  });
  return { product: "usdm", marginMode: "unknown", walletBalance: quantity(row.totalWalletBalance, true).toFixed(),
    availableMargin: quantity(row.availableBalance, true).toFixed(), marginBalance: quantity(row.totalMarginBalance, true).toFixed(),
    initialMargin: quantity(row.totalInitialMargin).toFixed(), maintenanceMargin: quantity(row.totalMaintMargin).toFixed(),
    openOrderInitialMargin: quantity(row.totalOpenOrderInitialMargin).toFixed(), unrealizedPnl: quantity(row.totalUnrealizedProfit, true).toFixed(),
    assets, positions, bracket: null, availableUsdt: null, commission: null, notes: [] };
}

export class BinanceReadOnlyAccount {
  private readonly current = new Map<TerminalProduct, Current>();
  private readonly issues = new Map<TerminalProduct, string>();
  private readonly shutdown = new AbortController();
  private nextRefresh = 0;
  private nextDiagnostic = 0;
  private pending?: Promise<void>;
  private diagnostic?: Promise<void>;
  private permissionIssue: string | null = null;
  private connectivity: BinanceConnectivityDiagnostic | null = null;

  constructor(private readonly read?: Reader, private readonly initial = "Binance read-only account access is off.",
    private readonly now = Date.now, private readonly egressFetch: typeof fetch = fetch) {}

  view(product: TerminalProduct): BinanceReadOnlyAccountView {
    const data = this.current.get(product);
    const elapsed = data ? this.now() - data.at : Infinity;
    const fresh = data !== undefined && elapsed >= 0 && elapsed < ttlMs && !data.issue;
    return { product, refreshEnabled: !!this.read && !this.shutdown.signal.aborted, executionEligible: false,
      state: fresh ? "fresh" : data ? "stale" : "unavailable", snapshot: data?.snapshot ?? null,
      connectivity: this.connectivity,
      observedAt: data?.at ?? null, expiresAt: data ? data.at + ttlMs : null,
      reason: fresh ? null : this.permissionIssue ?? data?.issue ?? this.issues.get(product) ??
        (data ? "Binance account snapshot expired. Refresh before validating an allocation." : this.initial) };
  }

  availableUsdt(product: TerminalProduct): string | null {
    if (this.pending) return null;
    const view = this.view(product);
    return view.state === "fresh" ? view.snapshot?.availableUsdt ?? null : null;
  }

  futuresFee(symbol: string, now: number): BinanceFuturesFee | null {
    const data = this.current.get("usdm");
    const commission = data?.snapshot.commission;
    if (this.pending || !this.read || this.shutdown.signal.aborted || !data || data.issue ||
        now < data.at || now >= data.at + ttlMs || commission?.symbol !== symbol) return null;
    return { symbol, kind: "account-verified", version: "binance-usdm-commission-v1",
      source: "Binance USDⓈ-M /fapi/v1/commissionRate", maker: commission.standard.maker,
      taker: commission.standard.taker, expiresAt: data.at + ttlMs };
  }

  async refresh(product: TerminalProduct, symbol?: string): Promise<BinanceReadOnlyAccountView> {
    if (!this.read || this.shutdown.signal.aborted) throw new Error(this.initial);
    if (symbol !== undefined && !symbolPattern.test(symbol)) throw new Error("Enter a Binance USDT symbol such as BTCUSDT.");
    if (this.pending) throw new Error("A Binance account refresh is already in progress. Wait for it to finish.");
    if (this.diagnostic) throw new Error("A Binance connectivity check is in progress. Wait for it to finish.");
    const wait = Math.ceil((this.nextRefresh - this.now()) / 1000);
    if (wait > 0) throw new Error(`Local account cooldown. Wait ${wait} seconds before refreshing either product.`);
    this.nextRefresh = this.now() + cooldownMs;
    this.pending = this.retrieve(product, symbol);
    try { await this.pending; return this.view(product); }
    finally { this.pending = undefined; }
  }

  async diagnose(product: TerminalProduct): Promise<BinanceReadOnlyAccountView> {
    if (!this.read) throw new Error(this.initial);
    if (this.shutdown.signal.aborted) throw new Error("Binance account access is closed.");
    if (this.diagnostic) throw new Error("A Binance connectivity check is already in progress. Wait for it to finish.");
    if (this.pending) throw new Error("A Binance account refresh is in progress. Wait for it to finish.");
    const wait = Math.ceil((this.nextDiagnostic - this.now()) / 1000);
    if (wait > 0) throw new Error(`Local connectivity cooldown. Wait ${wait} seconds before checking the public egress IP again.`);
    this.diagnostic = this.detectEgress("operator");
    try { await this.diagnostic; return this.view(product); }
    finally { this.diagnostic = undefined; }
  }

  private async detectEgress(trigger: BinanceConnectivityDiagnostic["trigger"]): Promise<void> {
    const checkedAt = this.now();
    this.nextDiagnostic = Math.max(this.nextDiagnostic, checkedAt + cooldownMs);
    let egressIp: string | null = null;
    let issue: string | null = null;
    const signal = AbortSignal.any([this.shutdown.signal, AbortSignal.timeout(egressTimeoutMs)]);
    try {
      const response = await this.egressFetch(egressEndpoint, { method: "GET", redirect: "error", signal,
        headers: { Accept: "application/json" } });
      if (!response.ok || !response.body) {
        await response.body?.cancel().catch(() => {});
        const status = Number.isInteger(response.status) && response.status >= 100 && response.status <= 599 ? response.status : 0;
        throw new Error(status > 0 ? `Public egress IP lookup returned HTTP ${status}.` : "Public egress IP lookup returned an invalid response.");
      }
      let value: unknown;
      try { value = await readEgressJson(response.body, signal); }
      catch {
        if (signal.aborted) throw new Error("Public egress IP lookup timed out or was cancelled.");
        throw new Error("Public egress IP response was unreadable or exceeded the response limit.");
      }
      if (!value || typeof value !== "object" || Array.isArray(value) || typeof (value as Record<string, unknown>).ip !== "string") {
        throw new Error("Public egress IP response did not contain an IP address.");
      }
      const candidate = (value as Record<string, unknown>).ip as string;
      if (candidate.length > 45 || !/^[0-9a-fA-F:.]+$/.test(candidate) || !isIP(candidate)) {
        throw new Error("Public egress IP response was not a valid IP address.");
      }
      egressIp = candidate;
    } catch (error) {
      if (this.shutdown.signal.aborted) return;
      egressIp = null;
      issue = error instanceof Error && error.message.startsWith("Public egress IP ")
        ? error.message : signal.aborted ? "Public egress IP lookup timed out or was cancelled." : "Public egress IP lookup could not be sent.";
    }
    if (this.shutdown.signal.aborted) return;
    this.connectivity = { trigger, egressIp, checkedAt, issue, warning: connectivityWarning };
  }

  private async retrieve(product: TerminalProduct, symbol?: string): Promise<void> {
    const signal = AbortSignal.any([this.shutdown.signal, AbortSignal.timeout(16_000)]);
    let rateLimited = false;
    let egressRejected = false;
    const applyBackoff = (error: unknown) => {
      if (error instanceof BinanceAccountReadError && error.code === -2015) egressRejected = true;
      if (error instanceof BinanceAccountReadError && error.backoffMs > 0) {
        this.nextRefresh = Math.max(this.nextRefresh, this.now() + error.backoffMs);
        rateLimited = true;
      }
    };
    try {
      try {
        const permissions = await this.read!("spot", "/sapi/v1/account/apiRestrictions", signal);
        if (!readOnlyPermissions(permissions)) throw new Error("Permissions do not meet the read-only requirement.");
      } catch (error) {
        applyBackoff(error);
        this.current.clear();
        this.permissionIssue = `The API key could not be verified as read-only. Permission check: ${accountFailure(error,
          "The response did not confirm reading-only permissions. Check Binance API Management and keep all write permissions off.")}`;
        return;
      }
      this.permissionIssue = null;
      const notes: string[] = [];
      const attempt = async <T>(request: () => Promise<T>, unavailable?: string): Promise<T | null> => {
        if (rateLimited) {
          if (unavailable) notes.push(`${unavailable} Lookup skipped after Binance rate limited this refresh.`);
          return null;
        }
        try { return await request(); } catch (error) {
          applyBackoff(error);
          if (unavailable) notes.push(`${unavailable} ${accountFailure(error, "Response failed validation.")}`);
          return null;
        }
      };
      try {
        const raw = await this.read!(product, product === "spot" ? "/api/v3/account" : "/fapi/v3/account", signal);
        const at = this.now();
        const snapshot = product === "spot" ? spotSnapshot(raw) : futuresSnapshot(raw);
        notes.push(...snapshot.notes);
        if (snapshot.product === "spot" && symbol) {
          const fees = await attempt(async () => spotCommission(await this.read!("spot", "/api/v3/account/commission", signal, symbol), symbol),
            "Symbol commission unavailable. Account rates are shown only if Binance supplied them.");
          if (fees) snapshot.commission = fees;
        }
        if (snapshot.product === "usdm") {
          const account = record(raw);
          const mode = typeof account.multiAssetsMargin === "boolean" ? account.multiAssetsMargin :
            await attempt(async () => record(await this.read!("usdm", "/fapi/v1/multiAssetsMargin", signal)).multiAssetsMargin,
              "Futures margin mode unavailable.");
          snapshot.marginMode = mode === true ? "multi-asset" : mode === false ? "single-asset" : "unknown";
          if (mode === false) {
            const assets = rows(account.assets);
            const usdt = assets.filter((row) => row.asset === "USDT");
            if (usdt.length === 1) {
              const spendable = Decimal.min(quantity(usdt[0]!.availableBalance, true), quantity(snapshot.availableMargin, true));
              snapshot.availableUsdt = spendable.gte(0) ? spendable.toFixed() : null;
            }
          }
          if (snapshot.availableUsdt === null) notes.push("A separate available USDT allocation could not be verified for this margin mode or balance.");
          if (symbol) {
            snapshot.commission = await attempt(async () => {
              const fee = record(await this.read!("usdm", "/fapi/v1/commissionRate", signal, symbol));
              if (fee.symbol !== symbol) throw new Error("Futures fee scope mismatch.");
              return { symbol, standard: commissionRow({ maker: fee.makerCommissionRate, taker: fee.takerCommissionRate }),
                special: null, tax: null, discount: null };
            }, "Futures symbol commission unavailable.");
            snapshot.bracket = await attempt(async () => futureBracket(await this.read!("usdm", "/fapi/v1/leverageBracket", signal, symbol), symbol),
              "Futures symbol leverage brackets unavailable.");
          } else {
            notes.push("Select a USDⓈ-M contract on the Futures page to read symbol commission and leverage brackets.");
          }
        }
        // Optional reads can time out without invalidating a successful account snapshot.
        this.shutdown.signal.throwIfAborted();
        this.current.set(product, { at, snapshot: { ...snapshot, notes }, issue: null });
        this.issues.delete(product);
      } catch (error) {
        if (this.shutdown.signal.aborted) return;
        applyBackoff(error);
        const name = product === "spot" ? "Spot" : "USDⓈ-M";
        const issue = `Binance ${name} account read failed after the read-only permission check passed. ${accountFailure(error,
          "The returned account balances or position fields failed validation.")}`;
        const previous = this.current.get(product);
        if (previous) this.current.set(product, { ...previous, issue });
        this.issues.set(product, issue);
      }
    } finally {
      if (egressRejected && !this.shutdown.signal.aborted) await this.detectEgress("binance-2015");
    }
  }

  async close() {
    this.shutdown.abort();
    await Promise.allSettled([this.pending, this.diagnostic]);
    this.current.clear();
    this.issues.clear();
    this.connectivity = null;
  }
}
