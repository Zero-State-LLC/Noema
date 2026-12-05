/** Public character vocabulary. These tokens contain no Controller or Player identifiers. */
export const RESIDENT_IDS = ["aphelia", "tallow", "rivet", "vellum", "cantor", "perigee"] as const;
export type WatchResidentId = (typeof RESIDENT_IDS)[number];

export type WatchResidentBinding = {
  id: WatchResidentId;
  enabled: boolean;
  /** Events already committed when the binding was activated cannot acquire attribution. */
  after_sequence: number;
};

export function isWatchResidentId(value: unknown): value is WatchResidentId {
  return RESIDENT_IDS.some((id) => id === value);
}

/** Maintainers and fixtures may have public actions without being cast residents. */
export function isResidentAgent(playerId: string, player: { controller_type?: string; handle?: string }): boolean {
  const reserved = /^(?:player\.)?(?:reach-maint|tester|system-)/i;
  return player.controller_type === "agent" && !reserved.test(playerId) && !reserved.test(player.handle ?? "");
}
