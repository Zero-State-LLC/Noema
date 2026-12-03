/**
 * STUDY export field policy (ADR-014 / #362): explicit ALLOWLIST of exportable fields.
 *
 * A key is exported only when it is named in `STUDY_EXPORT_ALLOWED_FIELDS` (or is an
 * entity id inside one of the id-keyed containers) and is not forbidden. Unknown keys
 * are dropped by the assembler and rejected by the independent verifier. New world
 * state or event fields are therefore excluded from STUDY exports until they are
 * reviewed and added here.
 *
 * Forbidden keys always win over the allowlist: exact names, plus normalized
 * (case, `_`, `-`, space insensitive) aliases for private cognition and credentials.
 */

/** Exact forbidden key names (normalized: trimmed, lower-case). */
export const FORBIDDEN_STUDY_KEYS = new Set<string>([
  "access_token",
  "device_code",
  "email",
  "owner_email",
  "operator_owner_id",
  "raw_owner_id",
  "supabase_owner_id",
  "prompt_text",
  "private_cognition",
  "cognition",
  "secret",
  "api_key",
  "ip",
  "admin_token",
  "resume_token",
  // Additional private inbox, session, credential, and genesis secret fields
  "private_inbox",
  "inbox_messages",
  "pending_messages",
  "messages",
  "seen_idempotency",
  "unsettled",
  "token_hash",
  "connect_code",
  "review_token_hash",
  "controlling_session_id",
  "session_id",
  "authorization",
  "refresh_token",
  "password",
  "client_secret",
  "service_role_key",
  "supabase_service_role_key",
  "world_seed",
  "story_seed_ids",
  // Private-cognition aliases and generic credential keys
  "prompt",
  "system_prompt",
  "plan",
  "plans",
  "thought",
  "thoughts",
  "inner_monologue",
  "monologue",
  "reasoning",
  "scratchpad",
  "chain_of_thought",
  "reflection",
  "token",
  "id_token",
  "bearer",
  "jwt",
  "cookie",
  "credentials",
  "private_key",
]);

/** Process-local keys stripped silently (named in the redaction summary, never exported). */
export const PROCESS_LOCAL_STUDY_KEYS = new Set<string>(["last_seen_ms"]);

/** Compact (lower-case, separators removed) fragments that mark a key forbidden anywhere. */
const FORBIDDEN_KEY_FRAGMENTS = [
  "token",
  "secret",
  "password",
  "passwd",
  "cognition",
  "monologue",
  "prompt",
  "thought",
  "credential",
  "apikey",
  "privatekey",
  "bearer",
  "cookie",
  "scratchpad",
  "chainofthought",
];

/** Reviewed allowlisted names that legitimately contain a forbidden fragment. */
const FRAGMENT_EXEMPT_COMPACT_KEYS = new Set<string>(["protocoltokens", "recognition"]);

function compactKey(key: string): string {
  return key.toLowerCase().replace(/[\s_\-.]+/g, "");
}

const FORBIDDEN_COMPACT_KEYS = new Set<string>(Array.from(FORBIDDEN_STUDY_KEYS, compactKey));

/**
 * Safe in-world public entity/item ownership id pattern (`player.*` / `org.*`).
 * Explicitly excludes emails, raw UUIDs, and arbitrary auth-principal strings.
 */
export const SAFE_IN_WORLD_OWNER_ID_RE = /^(?:player|org)\.[a-z0-9._-]+$/i;
const UUID_SUBSTRING_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/** True only when `value` is a safe in-world public `player.*` / `org.*` identifier. */
export function isSafeInWorldOwnerId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    SAFE_IN_WORLD_OWNER_ID_RE.test(value) &&
    !UUID_SUBSTRING_RE.test(value)
  );
}

/** True when the key (any casing/separator style) is a forbidden private or credential field. */
export function isForbiddenStudyKey(key: string): boolean {
  const normalized = key.trim().toLowerCase();
  if (FORBIDDEN_STUDY_KEYS.has(normalized)) return true;
  const compact = compactKey(key);
  if (FORBIDDEN_COMPACT_KEYS.has(compact)) return true;
  if (FRAGMENT_EXEMPT_COMPACT_KEYS.has(compact)) return false;
  return FORBIDDEN_KEY_FRAGMENTS.some((frag) => compact.includes(frag));
}

/** Exportable field names (exact, case-sensitive). Reviewed list; see header. */
export const STUDY_EXPORT_ALLOWED_FIELDS: ReadonlySet<string> = new Set<string>([
  "RIG_SLOT", "TOOL_SLOT", "WEAPON_SLOT", "accepted", "accepted_by", "access_exit_ids",
  "access_restriction", "access_restrictions", "access_room_ids", "accessors", "acting_for",
  "action", "action_id", "action_priority", "activated_at", "active_norms",
  "active_participant_ids", "actor", "actor_id", "actor_kind", "affordances", "agent_id",
  "agreement", "agreement_id", "agreement_reason", "agreement_type", "agreements", "amount",
  "applies_to", "appointment", "archetype", "archetype_id", "archive_claim",
  "archive_subject_entity_id", "archives", "ask_asset", "ask_summary", "at", "at_ms",
  "attention", "attester_id", "attractor_id", "author_player_id", "authority_profile",
  "authorized_by", "authorizer", "available", "basin", "board", "board_lines", "breach_id", "breach_type",
  "broken_by", "budgets", "bulk", "by", "by_cycle", "candidate_id", "cannot", "capability",
  "cascading_risk", "catalog_id", "category", "cause", "caution", "channel", "channel_lines",
  "charter", "claim", "claim_id", "claims", "class", "class_activations", "clause_id",
  "clause_index", "clear", "clearing_tape", "closed_cycle", "co_evolution", "co_owner_2_id",
  "co_owner_3_id", "co_owner_4_id", "co_owner_5_id", "co_owner_id", "code",
  "collect_deadline_ms", "commemorated_ref", "commitment_progress", "completed",
  "compositionality", "compute", "concurring", "condition", "condition_after",
  "condition_before", "conduct_toward", "config_frozen", "consents", "consequence",
  "container_entity_id", "contest_form", "contest_id", "contest_veterancy", "contests",
  "contract_id", "contracts", "contributors", "controller_id", "controller_type",
  "convert_mode", "cost_paid", "cost_payer_id", "count", "counterparties", "counterparty_id", "created_cycle",
  "creator_id", "crime_detections", "crime_residues", "culture", "culture_lines", "cycle",
  "cycle0_digest", "cycle_born", "cycle_committed", "cycles", "danger", "danger_at",
  "danger_memory", "decay_rate", "deceptive_memory", "decided_by", "decided_cycle", "decision",
  "declared_cycle", "declarer_id", "declarer_stake_spent", "deep_time", "defender_acting_for",
  "defender_id", "defender_stake", "defender_stake_spent", "defense_support_millipoints",
  "delayed", "deliver_at_cycle", "delivered_cycle", "derived_from", "description",
  "designated_by", "designated_cycle", "dest", "dest_room_id", "detail", "details",
  "detected_cycle", "detection_id", "detection_method", "direction", "disabled_until_cycle",
  "discovery", "discovery_lines", "display_name", "disruption_id", "do_digest", "domain",
  "draw", "drift_alerts", "duration_cycles", "edges", "effect_class", "emergency_scope_id",
  "emergency_scopes", "emergency_status", "emergency_templates", "end_cycle", "energy",
  "energy_delta", "enforcement", "entered", "entities", "entity_id", "entity_type",
  "entry_room_id", "epistemic", "equip_ops_count", "equip_ops_cycle", "equip_slot",
  "equipment", "equipped_bulk", "equipped_slot", "established_cycle", "event_id", "event_type",
  "events", "evidence", "evidence_fragments", "evidence_refs", "exit_id", "exits",
  "expires_cycle", "extent", "failure", "fidelity", "field", "fills_remaining", "flags", "focus",
  "focus_lines", "forbidden_contest_forms", "forged_cycle", "formed_cycle", "fossilized",
  "fragment_id", "fragments", "from", "from_class", "from_id", "fulfilled_by",
  "fulfilled_cycle", "fulfillment_ledger", "genesis_evolutions", "genesis_id", "genesis_seeds",
  "governance_decision", "governance_decisions", "governance_rule", "governance_rule_id",
  "governance_target", "grade", "grounding", "handle", "harvest_count", "harvest_pressure",
  "harvestable", "hidden", "historical_context", "history", "hits", "holder_handle",
  "holder_id", "holder_player_id", "holders", "image_score", "in_progress", "in_world",
  "influence", "influence_applied", "influence_delta", "influence_delta_by_party",
  "infra_type", "infrastructure_failure", "inherited", "inherited_lines",
  "initial_beliefs", "inspect_restricted_until", "inspects", "institution_id",
  "institution_memory", "institution_notice", "institution_pulse_sites", "institution_pulses",
  "inventory", "invited_player_ids", "issued_by", "item_id", "item_ids", "items",
  "jurisdiction", "kind", "label", "last_accepted_snapshot", "last_by_class", "last_cycle",
  "last_evo_cycle", "last_hit_cycle", "last_listing_id", "last_observed_cycle",
  "last_quarantine_cycle", "last_ratchet", "last_recharge_cycle", "last_refine_cycle",
  "last_repair_cycle", "last_repair_handle", "last_report", "last_steward_cycle",
  "last_used_sequence", "last_work_cycle", "latent_progress", "ledger", "leg", "lifecycle_status", "line", "lineage_id", "lines",
  "listing_id", "listing_kind", "listings", "local_clearing_tape", "location", "location_name",
  "lore_attractors", "lore_seeds", "lot_grades", "lot_lines", "lot_origins", "machine", "makeshift",
  "material", "material_lots", "max_condition", "max_fills", "max_spend", "max_stock",
  "mechanism", "member_id", "members", "message_id", "min_condition", "min_quality", "mode",
  "mode_audit", "my_role", "name", "norm_ratchets", "notable_history", "notice_lines",
  "object_set", "objects", "observation", "observation_digests", "observation_id",
  "offer_asset", "offer_summary", "offered", "offered_by", "offered_grades", "offered_origins",
  "office_id", "office_kind", "office_lines", "office_precedence", "office_status", "offices",
  "ok", "on_deadlock", "on_expiry", "on_vacancy", "open_contracts", "open_listings",
  "operation", "operations", "operator_close", "org_create_influence", "org_id", "org_name",
  "organizations", "origin_claim_id", "origin_class", "origin_room_id", "originator_ref",
  "outcome", "outcome_reason", "owner_id", "parent_kind", "parent_transmission_id",
  "party_ids", "path_dependence_index", "path_dependence_strength", "payload", "penalty",
  "phase", "phase_close", "phase_open", "place", "player_id", "player_tempo",
  "player_tempo_mode", "player_tempo_policy_version", "players", "players_here",
  "policy_version", "posted_cycle", "poster_id", "practice", "practice_lines", "predicate",
  "preferential_trade", "presentation_not_before_ms", "pressure", "preview_after",
  "prior_cycle", "prior_ledger_sequence", "producer_id", "profile", "profile_id", "properties",
  "proposer_id", "protocol", "protocol_strength", "protocol_tokens", "protocol_version",
  "provenance", "public_activity", "public_focus_lines", "public_notice",
  "public_practice_lines", "public_pulses", "public_social_events", "published",
  "published_by", "published_cycle", "quality", "quality_bonus", "quorum", "ready_cycle",
  "reason", "received_cycle", "recipe_id", "recipient_id", "recipient_ref", "recognition",
  "reconstruction_confidence", "reconstruction_id", "reconstruction_kind",
  "reconstruction_lines", "reconstruction_status", "reconstruction_visibility",
  "reconstructions", "refined_material", "regen_mod", "regen_rate", "release_commitments", "repair_cycles",
  "repair_ids", "repairable", "repairs", "report_lines", "reputation_summary", "requested",
  "requires", "requires_track", "reserved", "residue_id", "resolution_digest", "resolved",
  "resolved_by", "resource", "resource_commitments", "resource_scarcity", "resources",
  "restriction_id", "retired_cycle", "reversal_cost", "revision", "revoked_cycle",
  "reward_amount", "reward_resource", "role", "room_id", "room_name", "rooms", "rule_id",
  "rumor", "rumor_lines", "salvage_overflow", "salvage_storage", "sanctioned", "sanctioned_by",
  "sanctioned_cycle", "scar", "scar_id", "scar_vector", "scars", "schedule_activations",
  "scope", "scope_id", "scopes", "score_millipoints", "second_order", "seed_stream_id",
  "self_image", "self_second_order", "sender_id", "sender_ref", "sensor_entity_id",
  "sent_cycle", "sequence", "service_id", "services", "set", "settled", "settled_at",
  "settlement_failed", "settlement_health", "settlement_id", "settlement_ok", "severity",
  "shop_listings", "shout", "shout_lines", "signaling_quality", "signaling_style",
  "signaling_styles", "signatories", "sites", "situation", "slot", "social_memory_lines",
  "source_entity_id", "source_event_id", "source_event_ids", "source_id", "source_office_id",
  "source_profiles", "spent", "spoil_lines", "stake", "stall_id", "stalls", "start_cycle",
  "state", "status", "steward_id", "steward_office_id", "stock_amount", "stock_resource",
  "storage", "strain", "strength", "subject_entity_id", "subject_id", "subject_ref",
  "succession", "succession_from", "succession_to", "successors", "superseded_by",
  "supersedes_reconstruction_id", "surface", "swap_id", "tags", "target", "target_condition",
  "target_count", "target_entity_id", "target_id", "target_item_archetype", "target_label",
  "target_material", "target_ref", "template_id", "terms", "text", "text_redacted",
  "threshold", "threshold_mp", "to", "to_id", "to_room_id", "to_room_name", "traces", "track",
  "tracks", "trade_at", "trade_id", "trade_memory", "trade_notice", "trade_notice_lines",
  "trades", "trajectory_digest", "transfer_id", "transmission_id", "transmissions", "treasury",
  "type", "unclaimed", "unclaimed_lines", "unlocked_affordances", "unlocked_by", "unset",
  "until_cycle", "upgrade_tier", "verb", "victim_id", "visibility", "wait_until_cycle",
  "weight", "witness_ids", "world_cycle", "world_id", "world_kind", "world_name",
]);

/**
 * Contractual allowlist of public free-text event and state fields (#1027).
 *
 * These fields carry public human/agent-authored free text (public BOARD/SHOUT/NOTICE
 * messages, governance/agreement reasons, room/entity descriptions) and are explicitly
 * permitted in STUDY exports. Value-level PII/credential scrubbing (emails, Bearer/API
 * tokens, JWTs, PEM private keys, raw secret assignments) runs across every allowlisted
 * string value — including these fields — replacing matched substrings with `[REDACTED]`.
 */
export const STUDY_EXPORT_FREE_TEXT_FIELDS: ReadonlySet<string> = new Set<string>([
  "text",
  "reason",
  "description",
]);

/**
 * Fields whose object value is keyed by entity id (room id, player id, resource name, ...).
 * The child keys are data, not field names; the child values are still policy-checked.
 */
export const STUDY_EXPORT_ID_KEYED_FIELDS: ReadonlySet<string> = new Set<string>([
  "agreements", "archives", "at", "claims", "commitment_progress", "conduct_toward", "contests", "contracts", "danger",
  "danger_at", "defender_stake", "edges", "harvest_pressure", "holders", "influence_delta_by_party", "initial_beliefs",
  "inspects", "institution_pulse_sites", "items", "last_used_sequence", "members",
  "norm_ratchets", "observation_digests", "offered", "offices", "organizations", "players",
  "protocol_strength", "protocol_tokens", "recognition", "reconstructions", "regen_mod",
  "requested", "requires", "reserved", "rooms", "severity", "signaling_styles", "sites", "stake", "stalls",
  "tracks", "trade_at", "trades", "trajectory_digest",
]);

export type StudyKeyDecision = "allow" | "forbidden" | "unknown";

/** Decide whether a field-name key may be exported. */
export function classifyStudyFieldKey(key: string): StudyKeyDecision {
  if (isForbiddenStudyKey(key)) return "forbidden";
  return STUDY_EXPORT_ALLOWED_FIELDS.has(key) ? "allow" : "unknown";
}
