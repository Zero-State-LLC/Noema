/**
 * Wave 3 (S13): Non-destructive bounded archival compaction for durable world snapshots.
 *
 * Strictly invariant (NEVER mutated or deleted):
 *   - Players (`world.players`)
 *   - Portable inventory items (`world.items`)
 *   - Organizations (`world.organizations`)
 *   - Active agreements (`world.agreements` with status ACTIVE / PROPOSED)
 *   - Fossilized landmarks (`world.scars` with `fossilized === true`)
 *   - Open trades, civic contracts, barter stalls, rooms, pending messages, and replay receipts
 *
 * Only high-churn append-only archival collections are bounded:
 *   - Non-fossilized decayed/excess `scars` (and `co_evolution.deep_time.scars` mirror)
 *   - `institution_pulses` (and orphaned `institution_pulse_sites` keys)
 *   - `public_social_events`
 *   - `clearing_tape`
 *   - Expired/excess delivered `messages`
 *   - Archived/excess `evidence_fragments` (and `co_evolution.deep_time.evidence_fragments` mirror)
 */
import type { EvidenceFragment, ScarRecord } from "./deep-time";
import type { WorldRuntime } from "./world-actions";

export const DEFAULT_MAX_NON_FOSSILIZED_SCARS = 200;
export const DEFAULT_MIN_SCAR_STRENGTH = 0.01;
export const DEFAULT_MAX_INSTITUTION_PULSES = 80;
export const DEFAULT_MAX_PUBLIC_SOCIAL_EVENTS = 120;
export const DEFAULT_MAX_CLEARING_TAPE = 200;
export const DEFAULT_MAX_MESSAGES = 200;
export const DEFAULT_MESSAGE_RETENTION_CYCLES = 100;
export const DEFAULT_MAX_EVIDENCE_FRAGMENTS = 200;

export type CompactionOptions = {
  maxNonFossilizedScars?: number;
  minScarStrength?: number;
  maxInstitutionPulses?: number;
  maxPublicSocialEvents?: number;
  maxClearingTape?: number;
  maxMessages?: number;
  messageRetentionCycles?: number;
  maxEvidenceFragments?: number;
};

export type CompactionTrimmedCounts = {
  scars: number;
  institution_pulses: number;
  institution_pulse_sites: number;
  public_social_events: number;
  clearing_tape: number;
  messages: number;
  evidence_fragments: number;
};

export type CompactionPreservedCounts = {
  players: number;
  items: number;
  organizations: number;
  active_agreements: number;
  fossilized_scars: number;
};

export type CompactionStats = {
  beforeBytes: number;
  afterBytes: number;
  trimmedCounts: CompactionTrimmedCounts;
  preservedCounts: CompactionPreservedCounts;
  totalTrimmed: number;
};

export type CompactionResult = {
  world: WorldRuntime;
  stats: CompactionStats;
};

const encoder = new TextEncoder();

function jsonByteLength(value: unknown): number {
  return encoder.encode(JSON.stringify(value)).byteLength;
}

function countPreservedInvariants(world: WorldRuntime): CompactionPreservedCounts {
  const players = Object.keys(world.players || {}).length;
  const items = Object.keys(world.items || {}).length;
  const organizations = Object.keys(world.organizations || {}).length;
  const active_agreements = Object.values(world.agreements || {}).filter(
    (agr) => agr && (agr.status === "ACTIVE" || agr.status === "OFFERED"),
  ).length;
  const fossilized_scars = (world.scars || []).filter((s) => s && s.fossilized === true).length;
  return { players, items, organizations, active_agreements, fossilized_scars };
}

function compactScars(
  scars: ScarRecord[],
  maxNonFossilized: number,
  minStrength: number,
): { next: ScarRecord[]; trimmed: number } {
  const liveNonFossilizedIndices: number[] = [];
  for (let i = 0; i < scars.length; i++) {
    const scar = scars[i];
    if (!scar) continue;
    if (scar.fossilized === true) continue;
    if (typeof scar.strength === "number" && scar.strength < minStrength) continue;
    liveNonFossilizedIndices.push(i);
  }
  const keptNonFossilized = new Set(
    maxNonFossilized > 0 ? liveNonFossilizedIndices.slice(-maxNonFossilized) : [],
  );
  const next: ScarRecord[] = [];
  for (let i = 0; i < scars.length; i++) {
    const scar = scars[i];
    if (!scar) continue;
    if (scar.fossilized === true || keptNonFossilized.has(i)) {
      next.push(scar);
    }
  }
  return { next, trimmed: scars.length - next.length };
}

function compactEvidenceFragments(
  fragments: EvidenceFragment[],
  maxFragments: number,
): { next: EvidenceFragment[]; trimmed: number } {
  // Prefer unarchived fragments over explicitly archived ones, keeping newest within cap.
  const unarchivedIndices: number[] = [];
  const archivedIndices: number[] = [];
  for (let i = 0; i < fragments.length; i++) {
    const frag = fragments[i] as (EvidenceFragment & { archived?: boolean }) | undefined;
    if (!frag) continue;
    if (frag.archived === true) archivedIndices.push(i);
    else unarchivedIndices.push(i);
  }
  const keptIndices = new Set<number>();
  if (maxFragments > 0) {
    const unarchivedKeep = unarchivedIndices.slice(-maxFragments);
    for (const idx of unarchivedKeep) keptIndices.add(idx);
    const remainingSlots = maxFragments - unarchivedKeep.length;
    if (remainingSlots > 0 && archivedIndices.length > 0) {
      for (const idx of archivedIndices.slice(-remainingSlots)) keptIndices.add(idx);
    }
  }
  const next: EvidenceFragment[] = [];
  for (let i = 0; i < fragments.length; i++) {
    if (keptIndices.has(i)) next.push(fragments[i]);
  }
  return { next, trimmed: fragments.length - next.length };
}

/**
 * Pure non-destructive archival compaction. Does NOT mutate the caller's `world`
 * reference; returns a compacted clone and structured stats with strict invariant
 * verification on all protected entities.
 */
export function compactWorldForDurability(
  world: WorldRuntime,
  opts: CompactionOptions = {},
): CompactionResult {
  const maxNonFossilizedScars = opts.maxNonFossilizedScars ?? DEFAULT_MAX_NON_FOSSILIZED_SCARS;
  const minScarStrength = opts.minScarStrength ?? DEFAULT_MIN_SCAR_STRENGTH;
  const maxInstitutionPulses = opts.maxInstitutionPulses ?? DEFAULT_MAX_INSTITUTION_PULSES;
  const maxPublicSocialEvents = opts.maxPublicSocialEvents ?? DEFAULT_MAX_PUBLIC_SOCIAL_EVENTS;
  const maxClearingTape = opts.maxClearingTape ?? DEFAULT_MAX_CLEARING_TAPE;
  const maxMessages = opts.maxMessages ?? DEFAULT_MAX_MESSAGES;
  const messageRetentionCycles = opts.messageRetentionCycles ?? DEFAULT_MESSAGE_RETENTION_CYCLES;
  const maxEvidenceFragments = opts.maxEvidenceFragments ?? DEFAULT_MAX_EVIDENCE_FRAGMENTS;

  const beforePreserved = countPreservedInvariants(world);
  const beforeBytes = jsonByteLength(world);
  const compacted = structuredClone(world);

  const trimmedCounts: CompactionTrimmedCounts = {
    scars: 0,
    institution_pulses: 0,
    institution_pulse_sites: 0,
    public_social_events: 0,
    clearing_tape: 0,
    messages: 0,
    evidence_fragments: 0,
  };

  // 1. Scars: keep ALL fossilized scars; drop decayed (< minScarStrength) and cap non-fossilized.
  if (Array.isArray(compacted.scars) && compacted.scars.length > 0) {
    const res = compactScars(compacted.scars, maxNonFossilizedScars, minScarStrength);
    if (res.trimmed > 0) {
      compacted.scars = res.next;
      trimmedCounts.scars = res.trimmed;
    }
  }
  // Keep co_evolution.deep_time.scars mirror bounded in sync when present.
  if (Array.isArray(compacted.co_evolution?.deep_time?.scars) && compacted.co_evolution.deep_time.scars.length > 0) {
    if (Array.isArray(compacted.scars) && trimmedCounts.scars > 0) {
      compacted.co_evolution.deep_time.scars = structuredClone(compacted.scars);
    } else {
      const mirror = compactScars(compacted.co_evolution.deep_time.scars, maxNonFossilizedScars, minScarStrength);
      if (mirror.trimmed > 0) {
        compacted.co_evolution.deep_time.scars = mirror.next;
        trimmedCounts.scars += mirror.trimmed;
      }
    }
  }

  // 2. Institution pulses (+ orphan site map keys).
  if (Array.isArray(compacted.institution_pulses) && compacted.institution_pulses.length > maxInstitutionPulses) {
    trimmedCounts.institution_pulses = compacted.institution_pulses.length - maxInstitutionPulses;
    compacted.institution_pulses = maxInstitutionPulses > 0
      ? compacted.institution_pulses.slice(-maxInstitutionPulses)
      : [];
  }
  if (compacted.institution_pulse_sites && typeof compacted.institution_pulse_sites === "object") {
    const retainedPulses = new Set(compacted.institution_pulses || []);
    for (const key of Object.keys(compacted.institution_pulse_sites)) {
      if (!retainedPulses.has(key)) {
        delete compacted.institution_pulse_sites[key];
        trimmedCounts.institution_pulse_sites += 1;
      }
    }
  }

  // 3. Public social events.
  if (Array.isArray(compacted.public_social_events) && compacted.public_social_events.length > maxPublicSocialEvents) {
    trimmedCounts.public_social_events = compacted.public_social_events.length - maxPublicSocialEvents;
    compacted.public_social_events = maxPublicSocialEvents > 0
      ? compacted.public_social_events.slice(-maxPublicSocialEvents)
      : [];
  }

  // 4. Clearing tape.
  if (Array.isArray(compacted.clearing_tape) && compacted.clearing_tape.length > maxClearingTape) {
    trimmedCounts.clearing_tape = compacted.clearing_tape.length - maxClearingTape;
    compacted.clearing_tape = maxClearingTape > 0
      ? compacted.clearing_tape.slice(-maxClearingTape)
      : [];
  }

  // 5. Delivered messages: drop expired older than retention window, then cap newest maxMessages.
  if (Array.isArray(compacted.messages) && compacted.messages.length > 0) {
    const currentCycle = typeof compacted.cycle === "number" ? compacted.cycle : 0;
    const beforeLen = compacted.messages.length;
    let filtered = compacted.messages.filter((msg) => {
      if (!msg) return false;
      if (
        Number.isFinite(messageRetentionCycles) &&
        typeof msg.delivered_cycle === "number" &&
        currentCycle - msg.delivered_cycle > messageRetentionCycles
      ) {
        return false;
      }
      return true;
    });
    if (filtered.length > maxMessages) {
      filtered = maxMessages > 0 ? filtered.slice(-maxMessages) : [];
    }
    if (filtered.length < beforeLen) {
      compacted.messages = filtered;
      trimmedCounts.messages = beforeLen - filtered.length;
    }
  }

  // 6. Evidence fragments (and co_evolution.deep_time.evidence_fragments mirror).
  if (Array.isArray(compacted.evidence_fragments) && compacted.evidence_fragments.length > 0) {
    const res = compactEvidenceFragments(compacted.evidence_fragments, maxEvidenceFragments);
    if (res.trimmed > 0) {
      compacted.evidence_fragments = res.next;
      trimmedCounts.evidence_fragments = res.trimmed;
    }
  }
  if (
    Array.isArray(compacted.co_evolution?.deep_time?.evidence_fragments) &&
    compacted.co_evolution.deep_time.evidence_fragments.length > 0
  ) {
    if (Array.isArray(compacted.evidence_fragments) && trimmedCounts.evidence_fragments > 0) {
      compacted.co_evolution.deep_time.evidence_fragments = structuredClone(compacted.evidence_fragments);
    } else {
      const mirror = compactEvidenceFragments(
        compacted.co_evolution.deep_time.evidence_fragments,
        maxEvidenceFragments,
      );
      if (mirror.trimmed > 0) {
        compacted.co_evolution.deep_time.evidence_fragments = mirror.next;
        trimmedCounts.evidence_fragments += mirror.trimmed;
      }
    }
  }

  const afterPreserved = countPreservedInvariants(compacted);
  for (const key of Object.keys(beforePreserved) as Array<keyof CompactionPreservedCounts>) {
    if (beforePreserved[key] !== afterPreserved[key]) {
      throw new Error(
        `COMPACTION_INVARIANT_VIOLATION: protected count "${key}" changed from ${beforePreserved[key]} to ${afterPreserved[key]}`,
      );
    }
  }

  const afterBytes = jsonByteLength(compacted);
  const totalTrimmed =
    trimmedCounts.scars +
    trimmedCounts.institution_pulses +
    trimmedCounts.institution_pulse_sites +
    trimmedCounts.public_social_events +
    trimmedCounts.clearing_tape +
    trimmedCounts.messages +
    trimmedCounts.evidence_fragments;

  return {
    world: compacted,
    stats: {
      beforeBytes,
      afterBytes,
      trimmedCounts,
      preservedCounts: afterPreserved,
      totalTrimmed,
    },
  };
}
