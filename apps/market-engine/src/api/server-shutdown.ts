export interface ShutdownRuntimeResult {
  readonly state: string;
  readonly reason?: string | null;
  readonly activeExecutionCount?: number;
  readonly unresolvedExecutionCount?: number;
}

export function createServerShutdown(
  stopRuntime: () => Promise<ShutdownRuntimeResult>,
  closeServer: () => Promise<unknown>,
): () => Promise<ServerShutdownResult> {
  let task: Promise<ServerShutdownResult> | undefined;
  return () => task ??= finalizeServerShutdown(stopRuntime, closeServer);
}

export interface ServerShutdownResult {
  readonly exitCode: 0 | 1;
  readonly failures: unknown[];
}

export async function finalizeServerShutdown(
  stopRuntime: () => Promise<ShutdownRuntimeResult>,
  closeServer: () => Promise<unknown>,
): Promise<ServerShutdownResult> {
  const failures: unknown[] = [];

  try {
    const status = await stopRuntime();
    if (status.state !== "STOPPED" || status.activeExecutionCount || status.unresolvedExecutionCount) {
      const detail = status.reason ? `: ${status.reason}` : ".";
      const exposure = status.activeExecutionCount || status.unresolvedExecutionCount
        ? ` Active cycles: ${status.activeExecutionCount ?? 0}. Unresolved cycles: ${status.unresolvedExecutionCount ?? 0}.`
        : "";
      failures.push(new Error(`Runtime shutdown ended in ${status.state}${detail}${exposure}`));
    }
  } catch (error) {
    failures.push(error);
  }

  try {
    await closeServer();
  } catch (error) {
    failures.push(error);
  }

  return {
    exitCode: failures.length === 0 ? 0 : 1,
    failures,
  };
}
