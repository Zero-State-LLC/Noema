import { describe, expect, it } from "vitest";

// The table is independent of the scheduler. Each row exercises restoration
// with no stored alarm, a normal refresh, verified exit and a failed head read.
const keep = { kind: "keep" };
const cancel = { kind: "cancel" };
const backoff = { kind: "backoff" };
const later = { kind: "set", at: 130 };
const next = { kind: "set", at: 101 };
const missing = { kind: "ensure", at: 101 };
const idle = [keep, cancel, cancel, backoff];
const future = [later, later, later, later];
const due = [next, missing, next, backoff];
const held = [keep, cancel, cancel, cancel];

const collect = (deadline: number | null, occupied: boolean) => ({
  phase: "COLLECT" as const,
  collect_deadline_ms: deadline,
  accepted: occupied ? [{ player_id: "player.a" }] : [],
});
const present = (deadline?: number) => ({
  phase: "PRESENT" as const,
  presentation_not_before_ms: deadline,
  accepted: [],
});

const cases = [
  { name: "absent tempo", clock: undefined, outcomes: idle },
  { name: "resolution with a stale deadline", clock: { ...collect(90, true), phase: "RESOLVE" }, outcomes: idle },
  { name: "untimed collection", clock: collect(null, true), outcomes: idle },
  { name: "future empty collection", clock: collect(130, false), outcomes: future },
  { name: "empty collection at deadline", clock: collect(100, false), outcomes: idle },
  { name: "expired empty collection", clock: collect(90, false), outcomes: idle },
  { name: "future admitted work", clock: collect(130, true), outcomes: future },
  { name: "admitted work at deadline", clock: collect(100, true), outcomes: due },
  { name: "overdue admitted work", clock: collect(90, true), outcomes: due },
  { name: "presentation with no deadline", clock: present(), outcomes: idle },
  { name: "future presentation", clock: present(130), outcomes: future },
  { name: "presentation at deadline", clock: present(100), outcomes: due },
  { name: "expired presentation", clock: present(90), outcomes: due },
] as const;

describe("tempo alarm transition table", () => {
  it.each(cases)("plans every lifecycle event for $name", async ({ clock, outcomes }) => {
    const { planTempoAlarm } = await import("../src/player-tempo");
    const before = structuredClone(clock);
    for (const status of ["ACTIVE", "PAUSED", "INCIDENT"] as const) {
      const events = ["restore", "refresh", "rearm", "retry"] as const;
      const plans = events.map(event => planTempoAlarm(clock, 100, event, status));
      expect(plans, status).toEqual(status === "INCIDENT" ? held : outcomes);
      expect(clock).toEqual(before);
    }
  });
});
