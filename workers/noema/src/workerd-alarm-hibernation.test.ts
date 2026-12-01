import { describe, expect, it } from "vitest";
import { loadPlayerTempoCatalog, nextTempoAlarmAt } from "./player-tempo";

describe("Pure tempo catalog and JSON attachment checks (#777, not platform proof)", () => {
  it("loads player tempo catalog and returns null alarm when tempo state is absent", () => {
    const catalog = loadPlayerTempoCatalog();
    expect(catalog.ok).toBe(true);
    expect(nextTempoAlarmAt(undefined, 1_700_000_000_000)).toBeNull();
  });

  it("round-trips attachment-shaped JSON without exercising a WebSocket", () => {
    const attachment = {
      role: "watch",
      world_id: "test.hosted-canonical.hibernation",
      subscribed_since_seq: 42,
      connected_at_ms: 1_700_000_000_000,
    };
    const roundTripped = JSON.parse(JSON.stringify(attachment)) as typeof attachment;
    expect(roundTripped).toEqual(attachment);
  });
});
