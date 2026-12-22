import { OpportunityRecorder } from "../arbitrage/opportunity-recorder.js";
import { CAPITAL_ALLOCATIONS_ENV, loadCapitalAllocationConfigFromEnvironment } from "../config/capital-allocation-config.js";
import { PAPER_WALLET_BASELINE_ENV, loadPaperWalletBaselineFromEnvironment } from "../config/paper-wallet-baseline-config.js";
import { loadSpotFeeConfig } from "../config/spot-fee-config.js";
import { createPaper03Profile, resolvePaper03Selection } from "../ops/paper03-profile.js";
import { DATABASE_PATH_ENV, EngineDatabase } from "../persistence/database.js";
import { ExecutionPersistenceRepository } from "../persistence/execution-persistence-repository.js";
import type { InitialWalletBalances } from "../portfolio/virtual-wallet.js";
import { MarketEngineRuntime } from "../runtime/market-engine-runtime.js";
import { MARKET_SYMBOLS_ENV, PAPER_AUTOMATION_ENV, readOnlyPreviewEnabled, resolveMarketSymbols } from "./server-config.js";

export function createApiRuntime(environment: NodeJS.ProcessEnv = process.env) {
  const readOnlyPreview = readOnlyPreviewEnabled(environment);
  const selection = resolvePaper03Selection(environment);
  const databasePath = environment[DATABASE_PATH_ENV];
  if (readOnlyPreview) {
    if (selection) throw new Error("Read-only preview cannot be combined with a PAPER-03 trial profile.");
    if (!databasePath?.trim() || databasePath.trim() === ":memory:") {
      throw new Error(`Read-only preview requires an explicit file-backed ${DATABASE_PATH_ENV}.`);
    }
  }
  if (selection && (!databasePath?.trim() || databasePath === ":memory:" ||
      environment[CAPITAL_ALLOCATIONS_ENV] !== undefined || environment[PAPER_WALLET_BASELINE_ENV] !== undefined)) {
    throw new Error(`PAPER-03 requires an explicit file-backed ${DATABASE_PATH_ENV} and owns its isolated trial allocations and wallet baseline.`);
  }
  const capital = loadCapitalAllocationConfigFromEnvironment(environment);
  const spotFees = loadSpotFeeConfig(environment);
  const paper03 = selection && createPaper03Profile(selection.reference, capital.maximumSafetyCapitalLimit, selection.symbol, selection.funding);
  const symbols = paper03 ? undefined : resolveMarketSymbols(environment[MARKET_SYMBOLS_ENV]);
  let initialBalances: InitialWalletBalances | undefined;
  let engineDatabase: EngineDatabase | undefined;
  let executionPersistence: ExecutionPersistenceRepository | undefined;
  let persistenceStartupError: string | undefined;

  try {
    initialBalances = paper03?.initialBalances ?? loadPaperWalletBaselineFromEnvironment(environment);
    engineDatabase = new EngineDatabase({ path: databasePath });
    executionPersistence = new ExecutionPersistenceRepository(engineDatabase);
  } catch (error) {
    persistenceStartupError = error instanceof Error ? error.message : String(error);
  }

  try {
    const runtime = new MarketEngineRuntime({
      initialBalances,
      capital: paper03?.capital ?? capital,
      symbols,
      paper03,
      spotFees,
      readOnlyPreview,
      enablePaperAutomation: environment[PAPER_AUTOMATION_ENV] === "1",
      executionPersistence,
      opportunityRecorder: executionPersistence && engineDatabase ? new OpportunityRecorder(engineDatabase) : undefined,
      persistenceStartupError,
      enableGatePublicSpot: !paper03 && environment.ARBIX_ENABLE_GATE_PUBLIC_SPOT === "1",
    });
    return { runtime, engineDatabase };
  } catch (error) {
    engineDatabase?.close();
    throw error;
  }
}
