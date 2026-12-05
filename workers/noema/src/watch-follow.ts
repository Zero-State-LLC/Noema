/** Client-only bounded views of ADR-0012 public evidence. Never fetches or retains a ledger. */
export function publicFollowModel(data: any, label = ""): { roomId: string; agents: any[]; events: any[]; available: boolean } {
  const available = data?.projection === "public" && !["stale", "incident", "unavailable"].includes(data?.freshness);
  const empty = { roomId: "", agents: [], events: [], available };
  if (!available) return empty;
  // Fail closed rather than truncate away a conflicting label outside the budget.
  if (!Array.isArray(data.rooms) || data.rooms.length > 256 || !Array.isArray(data.agents) || data.agents.length > 128) return empty;
  const rooms = data.rooms.filter((r: any) => r && r.hidden !== true && (!Array.isArray(r.tags) || r.tags.length <= 64) && (!Array.isArray(r.public_player_labels) || r.public_player_labels.length <= 128) && !(Array.isArray(r.tags) && r.tags.some((t: any) => ["hidden", "secret", "unpublished"].includes(String(t).toLowerCase()))));
  const roster = data.agents;
  const labels = new Map<string, number>();
  const sites = new Map<string, number>();
  const homes = new Map<string, { count: number; roomId: string }>();
  for (const a of roster) if (typeof a?.label === "string") labels.set(a.label, (labels.get(a.label) || 0) + 1);
  for (const r of rooms) {
    if (typeof r.room_id !== "string" || !r.room_id) continue;
    sites.set(r.room_id, (sites.get(r.room_id) || 0) + 1);
    for (const label of Array.isArray(r.public_player_labels) ? new Set<string>(r.public_player_labels) : []) {
      const old = homes.get(label);
      homes.set(label, { count: (old?.count || 0) + 1, roomId: r.room_id });
    }
  }
  // Bound system residents appear in public occupants but not the Player census.
  // Require unique corroboration by both identity and label across public rooms.
  const occupants: any[] = [];
  for (const r of rooms) {
    if (!Array.isArray(r.occupants)) continue;
    if (r.occupants.length > 128) return empty;
    for (const o of r.occupants) if (o?.resident_id) occupants.push({ room: r.room_id, id: o.resident_id, label: o.label });
  }
  const agents = roster.filter((a: any) => {
    if (!a || typeof a.label !== "string" || !a.label.trim() || a.label.trim() !== a.label || a.label.length > 64) return false;
    const home = homes.get(a.label);
    if (labels.get(a.label) !== 1 || sites.get(a.room_id) !== 1) return false;
    if (home) return home.count === 1 && home.roomId === a.room_id;
    if (a.public_activity !== true || a.active !== true || typeof a.resident_id !== "string" || !a.resident_id) return false;
    if (roster.filter((row: any) => row?.resident_id === a.resident_id).length !== 1) return false;
    const matches = occupants.filter(o => o.label === a.label || o.id === a.resident_id);
    return matches.length === 1 && matches[0].label === a.label && matches[0].id === a.resident_id && matches[0].room === a.room_id;
  });
  const actor = agents.find((a: any) => a.label === label);
  if (label && !actor) return { ...empty, agents };
  const seen = new Set<number>();
  const events = (Array.isArray(data.recent_events) ? data.recent_events.slice(0, 64) : [])
    .filter((e: any) => {
      if (!e || (label && e.actor_label !== label) || !Number.isSafeInteger(e.sequence) || e.sequence < 0 || typeof e.line !== "string" || !e.line.trim()) return false;
      if (["LOOK", "MESSAGE", "PRIVATE_MESSAGE", "INVENTORY", "TRADE_PRIVATE"].includes(String(e.event_type || "").toUpperCase())) return false;
      if (e.hidden === true || (e.visibility && e.visibility !== "public") || (e.room_id && !rooms.some((r: any) => r.room_id === e.room_id))) return false;
      if (seen.has(e.sequence)) return false;
      seen.add(e.sequence);
      return true;
    }).sort((a: any, b: any) => b.sequence - a.sequence).slice(0, 8);
  return { roomId: actor?.room_id || "", agents, events, available };
}

export function watchProgress(previous: any, data: any, now: number): any {
  const world = typeof data?.world_id === "string" ? data.world_id : "";
  const sameWorld = !!world && previous?.world === world;
  const prior = sameWorld || !world ? previous : null;
  const held = { world: prior?.world || world, cycle: prior?.cycle, sequence: prior?.sequence,
    refreshedAt: now, progressAt: prior?.progressAt ?? null, unchanged: false, uncertain: true };
  if (["stale", "incident", "unavailable"].includes(data?.freshness)) return held;
  const valid = !!world && Number.isSafeInteger(data?.cycle) && data.cycle >= 0 && Number.isSafeInteger(data?.sequence) && data.sequence >= 0;
  if (!valid) return held;
  const hasHead = sameWorld && Number.isSafeInteger(previous?.cycle) && Number.isSafeInteger(previous?.sequence);
  // Keep the last comparable high-water pair. Regressed or incomparable reads
  // cannot lower it and turn a later catch-up into newly observed progress.
  if (hasHead && (data.cycle < previous.cycle || data.sequence < previous.sequence)) return held;
  const advanced = hasHead && data.sequence > previous.sequence;
  return { world, cycle: data.cycle, sequence: data.sequence, refreshedAt: now,
    progressAt: advanced ? now : hasHead ? previous.progressAt : null,
    unchanged: !!hasHead && data.cycle === previous.cycle && data.sequence === previous.sequence, uncertain: false };
}

// System residents have public occupants but never consume a Player slot.
export function unnamedPlayers(room: any): number {
  const labels = Array.isArray(room?.public_player_labels) ? room.public_player_labels : [];
  return Math.max(0, Number(room?.players_present || 0) - new Set(labels).size);
}

export function watchFollowInlineSource(): string {
  return [publicFollowModel, watchProgress, unnamedPlayers].map((fn) => fn.toString()).join("\n");
}
