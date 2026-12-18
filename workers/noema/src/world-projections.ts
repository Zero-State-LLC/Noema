import { guest as fieldGuest } from "./field-profile";
import { publicEmergencyPulseRoom, WATCH_EMERGENCY_PULSE } from "./emergency";
import type { DigestEvent } from "./operator-digests";
import { inferActorKind } from "./ops";
import type { WatchSourceEvent } from "./watch-live";
import type { WorldRuntime } from "./world-actions";

export function locateInstitutionWatchPulse(
  world: WorldRuntime,
  text: string,
): string | { text: string; room_id: string } {
  const stored = world.institution_pulse_sites?.[text];
  const live =
    text === WATCH_EMERGENCY_PULSE
      ? publicEmergencyPulseRoom(
          world.organizations,
          world.cycle,
          world.rooms,
          Object.entries(world.players || {}).map(([player_id, p]) => ({
            player_id,
            room_id: p.room_id,
          })),
        )
      : undefined;
  const room_id = stored || live;
  return room_id ? { text, room_id } : text;
}

// An acceptance alone is not evidence that both transfers committed.
// Use only the ordered digest window. A truncated page or pending queue
// may under-report completion but cannot turn an acceptance into settlement.
function completeTrade(rows: DigestEvent[], index: number): boolean {
  const accepted = rows[index];
  const requested = rows[index + 1];
  const offered = rows[index + 2];
  const id = accepted?.payload?.trade_id;
  const buyer = accepted?.payload?.accepted_by;
  const seller = requested?.payload?.to_id;
  return accepted?.event_type === "TRADE_ACCEPTED" &&
    typeof id === "string" && id.length > 0 &&
    typeof buyer === "string" && buyer.length > 0 &&
    typeof seller === "string" && seller.length > 0 && seller !== buyer &&
    requested?.event_type === "RESOURCE_TRANSFER" && offered?.event_type === "RESOURCE_TRANSFER" &&
    requested.sequence === accepted.sequence + 1 && offered.sequence === accepted.sequence + 2 &&
    requested.cycle === accepted.cycle && offered.cycle === accepted.cycle &&
    requested.payload?.leg === "requested" && offered.payload?.leg === "offered" &&
    requested.payload.trade_id === id && offered.payload.trade_id === id &&
    requested.payload.from_id === buyer && offered.payload.from_id === seller && offered.payload.to_id === buyer;
}

export function toWatchSourceEvents(
  world: Pick<WorldRuntime, "messages" | "players"> & Partial<Pick<WorldRuntime, "unsettled" | "world_id" | "relay_version">>,
  windowEvents: DigestEvent[],
  fieldView = false,
): WatchSourceEvent[] {
  if (fieldView) {
    windowEvents = windowEvents.filter(event => {
      // Non-quorum waits repeat a sequence. They are observations, not
      // advancing event evidence for the public generator meter.
      if (event.event_id.startsWith("evt.obs.") ||
          ["MESSAGE", "MESSAGE_DELIVERED"].includes(event.event_type)) return false;
      if (event.player_id === fieldGuest.player_id || event.payload?.player_id === fieldGuest.player_id ||
          event.payload?.actor_id === fieldGuest.player_id) {
        return event.event_type === "ENTITY_UPDATE" && event.payload?.operation === "RECHARGE";
      }
      if (!["MOVE", "AGENT_ENTERED_WORLD", "AGENT_LEFT_WORLD"].includes(event.event_type)) return true;
      const id = event.payload?.player_id;
      return typeof id === "string" && world.players[id]?.controller_type === "agent";
    });
  }
  // Remove both halves before attribution, room notices and history paging.
  // Redacting only text would still connect a participant to a private order.
  const relayView = world.world_id === "test.hosted-canonical.ewm-cutover" &&
    world.relay_version === "relay/1";
  if (relayView) {
    windowEvents = windowEvents.filter(e =>
      !["MESSAGE", "MESSAGE_DELIVERED"].includes(String(e.event_type).toUpperCase()));
  }
  const msgById = new Map<string, { sender_id?: string; recipient_id?: string; text?: string }>();
  for (const m of relayView ? [] : world.messages || []) {
    if (m && typeof m.message_id === "string" && m.message_id) {
      msgById.set(m.message_id, {
        sender_id: m.sender_id,
        recipient_id: m.recipient_id,
        text: m.text,
      });
    }
  }
  for (const ev of windowEvents) {
    if (String(ev.event_type || "").toUpperCase() === "MESSAGE" && typeof ev.payload?.message_id === "string") {
      const mid = ev.payload.message_id;
      if (!msgById.has(mid)) {
        msgById.set(mid, {
          sender_id: typeof ev.payload.sender_id === "string" ? ev.payload.sender_id : ev.player_id,
          recipient_id: typeof ev.payload.recipient_id === "string"
            ? ev.payload.recipient_id
            : typeof ev.payload.to_player_id === "string"
              ? ev.payload.to_player_id
              : undefined,
          text: typeof ev.payload.text === "string" ? ev.payload.text : undefined,
        });
      }
    }
  }
  return windowEvents.map((ev, index) => {
    if (fieldView && ev.event_type === "ENTITY_UPDATE" && ev.payload?.operation === "RECHARGE") {
      // Only the aggregate meter consumes this evidence. Never attach a handle.
      return {event_type:ev.event_type, sequence:ev.sequence, cycle:ev.cycle, at:ev.at,
        payload:ev.payload, player_id:ev.player_id};
    }
    const playerRec = ev.player_id ? world.players[ev.player_id] : undefined;
    const evType = String(ev.event_type || "").toUpperCase();
    let payload = ev.payload;
    if (evType === "MESSAGE_DELIVERED" || evType === "MESSAGE") {
      const mid = typeof ev.payload?.message_id === "string" ? ev.payload.message_id : undefined;
      const known = mid ? msgById.get(mid) : undefined;
      const recipientId =
        (typeof ev.payload?.to_player_id === "string" && ev.payload.to_player_id) ||
        (typeof ev.payload?.recipient_id === "string" && ev.payload.recipient_id) ||
        known?.recipient_id;
      const senderId =
        (typeof ev.payload?.sender_id === "string" && ev.payload.sender_id) ||
        known?.sender_id ||
        ev.player_id;
      const text =
        (typeof ev.payload?.text === "string" ? ev.payload.text : undefined) ?? known?.text;
      payload = {
        ...(ev.payload || {}),
        ...(senderId ? { sender_id: senderId } : {}),
        ...(recipientId ? { to_player_id: recipientId, recipient_id: recipientId } : {}),
        ...(typeof text === "string" ? { text } : {}),
      };
    }
    return {
      ...(evType === "TRADE_ACCEPTED" && world.unsettled?.length === 0 && completeTrade(windowEvents, index)
        ? { trade_settled: true } : {}),
      event_type: ev.event_type,
      sequence: ev.sequence,
      cycle: ev.cycle,
      handle: ev.handle || playerRec?.handle,
      player_id: ev.player_id,
      actor_kind: inferActorKind(
        ev.player_id || "",
        playerRec?.actor_kind,
        playerRec?.controller_type,
      ),
      at: ev.at,
      payload,
    };
  });
}

export function resolveDigestEventPlayerId(
  world: Pick<WorldRuntime, "players"> | null,
  ev: { event_type: string; payload?: Record<string, unknown> },
  fallbackPlayerId: string,
): string | undefined {
  const p = ev.payload || {};
  const strPlayer = (v: unknown): string | undefined =>
    typeof v === "string" && v.startsWith("player.") ? v : undefined;
  for (const key of [
    "player_id",
    "actor_id",
    "accepted_by",
    "proposer_id",
    "rejected_by",
    "cancelled_by",
    "declarer_id",
    "sender_id",
    "attester_id",
    "broken_by",
    "founder_id",
    "creator_id",
    "agent_id",
  ]) {
    const hit = strPlayer(p[key]);
    if (hit) return hit;
  }
  if (String(ev.event_type || "").toUpperCase() === "RESOURCE_TRANSFER") {
    if (p.kind === "harvest") {
      const harvester = strPlayer(p.to_id);
      if (harvester) return harvester;
    }
    const fromPlayer = strPlayer(p.from_id);
    if (fromPlayer) return fromPlayer;
    const toPlayer = strPlayer(p.to_id);
    if (toPlayer) return toPlayer;
  }
  if (typeof p.last_repair_handle === "string" && p.last_repair_handle.trim()) {
    const targetHandle = p.last_repair_handle.trim();
    for (const [id, rec] of Object.entries(world?.players || {})) {
      if (rec.handle === targetHandle) return id;
    }
  }
  if (fallbackPlayerId === "player.system-tempo") return undefined;
  return fallbackPlayerId || undefined;
}
