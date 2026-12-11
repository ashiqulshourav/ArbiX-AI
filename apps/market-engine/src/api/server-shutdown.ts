export interface ShutdownRuntimeResult {
  readonly state: string;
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
    if (status.state !== "STOPPED") {
      failures.push(new Error(`Runtime shutdown ended in ${status.state}.`));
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
