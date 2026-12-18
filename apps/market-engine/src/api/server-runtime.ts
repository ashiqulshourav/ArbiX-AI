import { loadCapitalAllocationConfigFromEnvironment } from "../config/capital-allocation-config.js";
import { loadPaperWalletBaselineFromEnvironment } from "../config/paper-wallet-baseline-config.js";
import { DATABASE_PATH_ENV, EngineDatabase } from "../persistence/database.js";
import { ExecutionPersistenceRepository } from "../persistence/execution-persistence-repository.js";
import type { InitialWalletBalances } from "../portfolio/virtual-wallet.js";
import { MarketEngineRuntime } from "../runtime/market-engine-runtime.js";

export function createApiRuntime(environment: NodeJS.ProcessEnv = process.env) {
  const capital = loadCapitalAllocationConfigFromEnvironment(environment);
  let initialBalances: InitialWalletBalances | undefined;
  let engineDatabase: EngineDatabase | undefined;
  let executionPersistence: ExecutionPersistenceRepository | undefined;
  let persistenceStartupError: string | undefined;

  try {
    initialBalances = loadPaperWalletBaselineFromEnvironment(environment);
    engineDatabase = new EngineDatabase({ path: environment[DATABASE_PATH_ENV] });
    executionPersistence = new ExecutionPersistenceRepository(engineDatabase);
  } catch (error) {
    persistenceStartupError = error instanceof Error ? error.message : String(error);
  }

  try {
    const runtime = new MarketEngineRuntime({
      initialBalances,
      capital,
      executionPersistence,
      persistenceStartupError,
      enableGatePublicSpot: environment.ARBIX_ENABLE_GATE_PUBLIC_SPOT === "1",
    });
    return { runtime, engineDatabase };
  } catch (error) {
    engineDatabase?.close();
    throw error;
  }
}
