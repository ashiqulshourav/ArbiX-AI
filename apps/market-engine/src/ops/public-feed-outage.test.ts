import { describe, expect, it } from "vitest";
import { trackFeedOutage, type FeedOutage } from "./public-feed-outage.js";

const initial: FeedOutage = { sinceMs: null, outageMs: 0, maxOutageMs: 0 };

describe("public soak outage accounting", () => {
  it("ends an outage on a fresh poll and keeps the measured maximum", () => {
    const firstMiss = trackFeedOutage(initial, false, 1_000);
    const recovered = trackFeedOutage(firstMiss, true, 3_183);

    expect(recovered).toEqual({ sinceMs: null, outageMs: 2_183, maxOutageMs: 2_183 });
    expect(trackFeedOutage(recovered, true, 4_200)).toEqual({
      sinceMs: null,
      outageMs: 0,
      maxOutageMs: 2_183,
    });
  });

  it("includes the terminal outage in the maximum before recovery or teardown", () => {
    const recovered = trackFeedOutage(trackFeedOutage(initial, false, 10), true, 2_193);
    const firstMiss = trackFeedOutage(recovered, false, 10_000);
    const terminal = trackFeedOutage(firstMiss, false, 70_688);

    expect(terminal).toEqual({ sinceMs: 10_000, outageMs: 60_688, maxOutageMs: 60_688 });
  });
});
