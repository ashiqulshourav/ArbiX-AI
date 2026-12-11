import { describe, expect, it, vi } from "vitest";
import { finalizeServerShutdown } from "./server-shutdown.js";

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
});
