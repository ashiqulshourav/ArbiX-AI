import { expect, it, vi } from "vitest";
import { binancePublicCooldown, observeBinancePublicLimit } from "./binance-public-cooldown.js";
import { readFuturesPublic } from "./futures-public-data.js";

it("shares a Binance rate limit across public endpoints while respecting the longer Retry-After", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-31T12:00:00Z"));
  try {
    const at = Date.now();
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 429, headers: { "Retry-After": "600" } }))
      .mockResolvedValueOnce(Response.json({ markPrice: "12" }));
    const signal = new AbortController().signal;
    await expect(readFuturesPublic(request, "depth", {}, signal)).rejects.toMatchObject({ status: 429 });
    expect(binancePublicCooldown(request, "usdm")).toEqual({ until: at + 600_000, status: 429 });
    expect(binancePublicCooldown(request, "spot")).toBeUndefined();
    observeBinancePublicLimit(request, "spot", new Response(null, { status: 418 }));
    expect(binancePublicCooldown(request, "spot")?.until).toBe(at + 900_000);
    vi.setSystemTime(at + 599_999);
    await expect(readFuturesPublic(request, "premiumIndex", {}, signal)).rejects.toMatchObject({ status: 429 });
    expect(request).toHaveBeenCalledOnce();
    vi.setSystemTime(at + 600_000);
    await expect(readFuturesPublic(request, "premiumIndex", {}, signal)).resolves.toEqual({ markPrice: "12" });
    expect(request).toHaveBeenCalledTimes(2);
  } finally { vi.useRealTimers(); }
});
