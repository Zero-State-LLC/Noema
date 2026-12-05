import manifest from "./watch-asset-manifest.json" with { type: "json" };

export const residentIds = new Set(manifest.residents);
const districts = new Set(manifest.districts);

export function districtAsset(roomId, tier) {
  const slug = String(roomId).replace(/^room\./, "");
  return districts.has(slug) && (tier === "room" || tier === "overview")
    ? `/assets/world/${slug}-${tier}.glb?v=${tier === "room" ? manifest.roomVersion : manifest.overviewVersion}` : "";
}

export function residentAsset(id, tier) {
  return residentIds.has(id) && ["room", "overview", "inspection"].includes(tier)
    ? `/assets/residents/${id}/${tier}.glb?v=${manifest.version}` : "";
}

// Ambiguous public labels or repeated bindings never receive a canonical model.
export function currentResidents(agents) {
  const identities = new Map();
  const labels = new Map();
  for (const agent of agents || []) {
    if (!agent?.label || !agent.room_id || agent.active === false) continue;
    labels.set(agent.label, (labels.get(agent.label) || 0) + 1);
    if (!residentIds.has(agent.resident_id)) continue;
    const rows = identities.get(agent.resident_id) || [];
    rows.push(agent);
    identities.set(agent.resident_id, rows);
  }
  return new Map([...identities.values()]
    .filter(rows => rows.length === 1 && labels.get(rows[0].label) === 1)
    .map(([agent]) => [agent.label, agent]));
}

const tools = {
  review_charter: ["charter", "socket_tool_grip"],
  move_cargo: ["cargo", "socket_carry"],
  repair: ["spanner", "socket_tool_grip"],
  record_ledger: ["ledger", "socket_tool_grip"],
  address: ["resonator", "socket_tool_grip"],
  survey: ["telescope", "socket_tool_grip"],
};

export function propForClip(clip) {
  const prop = tools[clip];
  return Array.isArray(prop) ? { url: `/assets/props/${prop[0]}.glb?v=${manifest.version}`, socket: prop[1] } : null;
}

export function clipForEvent(event) {
  switch (event.verb) {
    case "repair":
      return event.resident_id === "rivet" ? "repair" : "";
    case "commit_supply": case "supply": case "deliver":
      return event.resident_id === "tallow" ? "move_cargo" : "";
    case "charter": case "found":
      return event.resident_id === "aphelia" ? "review_charter" : "";
    case "record":
      return event.resident_id === "vellum" ? "record_ledger" : "";
    case "speak": case "say": case "message":
      return event.resident_id === "cantor" ? "address" : "point";
    case "survey": case "look":
      return event.resident_id === "perigee" ? "survey" : "observe";
    case "inspect":
      return "observe";
    default:
      return "";
  }
}

// The first snapshot, room switch and reconnect establish a baseline. Only new
// positive public sequences can drive canonical actions.
export function roomEventCursor() {
  let roomId;
  let high = 0;
  let ready = false;
  let latestTime = 0;
  return (id, freshness, events, now) => {
    const eligible = events.filter(event => Number.isSafeInteger(event?.sequence) && event.sequence > 0);
    const next = Math.max(0, ...eligible.map(event => event.sequence));
    const live = freshness === "live";
    // Public posture records (e.g. INSPECT) can reuse the last world
    // sequence. Accept a strictly newer timestamp on that frontier only.
    // A baseline, a stale snapshot and an older sequence cannot trigger it.
    const continuing = ready && live && roomId === id;
    const seen = new Set();
    const fresh = [];
    let newest = roomId === id ? latestTime : 0;
    for (const event of eligible) {
      const at = event.occurred_at;
      if (!Number.isFinite(at) || at > now) continue;
      newest = Math.max(newest, at);
      const posture = event.kind === "posture" && event.resident_id &&
        event.sequence === high && latestTime > 0 && at > latestTime;
      if (!continuing || now - at > 15000 || !(event.sequence > high || posture)) continue;
      const key = JSON.stringify([event.sequence, at, event.resident_id, event.verb, event.target_label]);
      if (seen.has(key)) continue;
      seen.add(key);
      fresh.push(event);
    }
    latestTime = newest;
    high = roomId === id ? Math.max(high, next) : next;
    roomId = id;
    ready = live;
    return fresh.sort((a, b) => a.sequence - b.sequence || a.occurred_at - b.occurred_at);
  };
}
