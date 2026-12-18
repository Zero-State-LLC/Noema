import { appendCommittedEvent } from "./world-actions/events";
import type { CommandResult } from "./types";
import type { WorldRuntime } from "./world-actions/runtime";

// The annex/1 study has its own two local receipts. Neither is a hosted
// event-catalog/0.2 event. The settlement transports reject them on egress.
const localTypes = ["SITE_SURVEYED", "ROOM_COMMISSIONED"] as const;
type FrontierReceipt = (typeof localTypes)[number];

export function isFrontierReceipt(type: string | undefined): type is FrontierReceipt {
  return localTypes.some(name => name === type);
}

export function hasLocalFrontier(w: WorldRuntime): boolean {
  return w.frontier_version !== undefined || w.annex !== undefined ||
    !!w.unsettled?.some(item => isFrontierReceipt(item.event_type));
}

export function recordFrontierReceipt(
  w: Pick<WorldRuntime, "world_id" | "frontier_version" | "sequence">,
  events: NonNullable<CommandResult["events"]>,
  type: FrontierReceipt,
  payload: Record<string, unknown>,
) {
  if (w.world_id !== "test.hosted-canonical.ewm-cutover" ||
      w.frontier_version !== "annex/1" || !isFrontierReceipt(type)) {
    throw new Error("Local annex receipt outside the admitted study");
  }
  return { ...appendCommittedEvent(w, events, type, payload) };
}
