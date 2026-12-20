import { describe, expect, it, vi } from "vitest";
import { createServerShutdown, finalizeServerShutdown } from "./server-shutdown.js";

describe("finalizeServerShutdown", () => {
  it("returns a non-zero exit code for failed runtime shutdown and still closes the server", async () => {
    const closeServer = vi.fn().mockResolvedValue(undefined);
    const result = await finalizeServerShutdown(
      async () => ({ state: "ERROR" }),
      closeServer,
    );

    expect(result.exitCode).toBe(1);
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0]).toMatchObject({ message: "Runtime shutdown ended in ERROR." });
    expect(closeServer).toHaveBeenCalledOnce();
  });

  it("still closes the server when runtime shutdown rejects", async () => {
    const closeServer = vi.fn().mockResolvedValue(undefined);
    const stopRuntime = vi.fn().mockRejectedValue(new Error("adapter stop failure"));

    const result = await finalizeServerShutdown(stopRuntime, closeServer);

    expect(result.exitCode).toBe(1);
    expect(result.failures[0]).toMatchObject({ message: "adapter stop failure" });
    expect(closeServer).toHaveBeenCalledOnce();
  });

  it("returns zero only when runtime and API server both shut down successfully", async () => {
    const result = await finalizeServerShutdown(
      async () => ({ state: "STOPPED" }),
      async () => undefined,
    );

    expect(result).toEqual({ exitCode: 0, failures: [] });
  });

  it("rejects a stopped result that still reports active or unresolved exposure", async () => {
    const closeServer = vi.fn();
    const result = await finalizeServerShutdown(async () => ({ state: "STOPPED", unresolvedExecutionCount: 1 }), closeServer);
    expect(result.exitCode).toBe(1);
    expect(result.failures[0]).toMatchObject({ message: expect.stringContaining("Unresolved cycles: 1.") });
    expect(closeServer).toHaveBeenCalledOnce();
  });

  it("does not confirm shutdown if closing the server or database fails", async () => {
    const result = await finalizeServerShutdown(
      async () => ({ state: "STOPPED" }),
      async () => { throw new Error("SQLite close failed"); },
    );
    expect(result.exitCode).toBe(1);
    expect(result.failures[0]).toMatchObject({ message: "SQLite close failed" });
  });

  it("shares one shutdown across repeated signals and retains the exposure diagnostic", async () => {
    const stopRuntime = vi.fn().mockResolvedValue({
      state: "ERROR", reason: "Paper exposure is still unresolved.", activeExecutionCount: 0, unresolvedExecutionCount: 1,
    });
    const closeServer = vi.fn().mockResolvedValue(undefined);
    const shutdown = createServerShutdown(stopRuntime, closeServer);
    const first = shutdown();
    expect(shutdown()).toBe(first);
    const result = await first;
    expect(result.exitCode).toBe(1);
    expect(result.failures[0]).toMatchObject({ message: expect.stringContaining("Paper exposure is still unresolved.") });
    expect(result.failures[0]).toMatchObject({ message: expect.stringContaining("Unresolved cycles: 1.") });
    expect(shutdown()).toBe(first);
    expect(stopRuntime).toHaveBeenCalledOnce();
    expect(closeServer).toHaveBeenCalledOnce();
  });
});
