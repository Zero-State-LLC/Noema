// RFC-0147 reference model for an isolated, healthy, OBSERVED_LIVE world.
// A and B move between two rooms. A second distinct participant completes
// quorum immediately, so no stable COLLECT state contains both slots.
type Status = "ACTIVE" | "PAUSED" | "INCIDENT";
type Player = "a" | "b";
type Control = "pause" | "incident" | "resume" | "close";
export type Event = Control | Player | "early" | "due" | "repeat" | "restart" | "denied" | "replay-a" | "replay-b";

export type Frame = Readonly<{
  status: Status;
  slot: "empty" | Player | "present";
  cycle: number;
  a: number;
  b: number;
}>;

export const start: Frame = { status: "ACTIVE", slot: "empty", cycle: 0, a: 0, b: 0 };

const controls: Record<Status, Partial<Record<Control, Status>>> = {
  ACTIVE: { pause: "PAUSED", incident: "INCIDENT" },
  PAUSED: { pause: "PAUSED", resume: "ACTIVE", incident: "INCIDENT" },
  INCIDENT: { incident: "INCIDENT", close: "ACTIVE" },
};

export function transition(state: Frame, event: Event): { next: Frame; result: string } {
  const stay = (result = "ok") => ({ next: state, result });
  const commit = (a: boolean, b: boolean) => ({
    next: { ...state, slot: "present" as const, cycle: state.cycle + 1, a: state.a + Number(a), b: state.b + Number(b) },
    result: "ok",
  });
  switch (event) {
    case "pause":
    case "incident":
    case "resume":
    case "close": {
      const status = controls[state.status][event];
      return status ? { next: { ...state, status }, result: "200" } : stay("409");
    }
    case "denied":
      return stay("403");
    case "a":
    case "b":
      if (state.status === "PAUSED") return stay("WORLD_PAUSED");
      if (state.status === "INCIDENT") return stay("WORLD_INCIDENT");
      if (state.slot === "present") return stay("PACE_LIMITED");
      if (state.slot === event) return stay("ACTION_SLOT_FILLED");
      if (state.slot === "empty") return { next: { ...state, slot: event }, result: "ok" };
      return commit(true, true);
    case "due":
      if (state.status === "INCIDENT" || state.slot === "empty") return stay();
      if (state.slot === "present") return { next: { ...state, slot: "empty" }, result: "ok" };
      return commit(state.slot === "a", state.slot === "b");
    case "restart":
    case "repeat":
    case "early":
    case "replay-a":
    case "replay-b":
      return stay();
  }
}
